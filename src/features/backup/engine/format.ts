import { z } from 'zod';
import { MAX_ATTACHMENT_BYTES, MAX_BACKUP_FILE_BYTES } from '@/core/contracts';
import { CodedError } from '@/core/result';

/** BACKUP_FORMAT.md, format versions 1 and 2. Writers write FORMAT_VERSION (2). */
export const FORMAT_VERSION = 2;
export const MAGIC = Uint8Array.of(0x4c, 0x53, 0x42, 0x4b);
export const FIXED_PREFIX_BYTES = 12;
export const CHUNK_OVERHEAD = 17;
export const DEFAULT_CHUNK = 65_536;
export const EXTENSION = '.notelybak';

export const LIMITS = {
  fileBytes: MAX_BACKUP_FILE_BYTES,
  attachmentBytes: MAX_ATTACHMENT_BYTES,
  headerBytes: 16_384,
  chunkMin: 4_096,
  chunkMax: 1_048_576,
  lineBytes: 4 * 1024 * 1024,
  totalRows: 2_000_000,
  ops: { min: 2, max: 10, createMax: 6 },
  mem: { min: 64 * 1024 * 1024, max: 256 * 1024 * 1024, createMax: 128 * 1024 * 1024 },
} as const;

const base64Of = (bytes: number) =>
  z
    .string()
    .regex(/^[A-Za-z0-9+/]+={0,2}$/)
    .refine((s) => s.length === 4 * Math.ceil(bytes / 3) && fromBase64(s).length === bytes);

const HeaderSchema = z
  .strictObject({
    app: z.literal('notely'),
    appVersion: z.string().min(1).max(40),
    cipher: z.strictObject({
      alg: z.literal('xchacha20poly1305-secretstream'),
      chunkPlainBytes: z.number().int().min(LIMITS.chunkMin).max(LIMITS.chunkMax),
      streamHeaderB64: base64Of(24),
    }),
    createdAtUtcMs: z.number().int().nonnegative(),
    formatVersion: z.union([z.literal(1), z.literal(2)]),
    kdf: z.strictObject({
      alg: z.literal('argon2id13'),
      // Bounds are checked separately so an attack on them gets its own error code.
      memlimitBytes: z.number(),
      opslimit: z.number(),
      saltB64: base64Of(16),
    }),
    payload: z.strictObject({
      compression: z.literal('none'),
      encoding: z.union([z.literal('ndjson-utf8'), z.literal('ndjson-bin-v2')]),
    }),
    schemaVersion: z.number().int().min(1),
  })
  .refine((h) =>
    h.formatVersion === 1 ? h.payload.encoding === 'ndjson-utf8' : h.payload.encoding === 'ndjson-bin-v2',
  );
export type Header = z.infer<typeof HeaderSchema>;

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
export function toBase64(b: Uint8Array): string {
  let out = '';
  for (let i = 0; i < b.length; i += 3) {
    const n = ((b[i] ?? 0) << 16) | ((b[i + 1] ?? 0) << 8) | (b[i + 2] ?? 0);
    const chars = [n >> 18, (n >> 12) & 63, (n >> 6) & 63, n & 63].map((x) => ALPHABET[x]);
    out += chars.slice(0, Math.min(4, b.length - i + 1)).join('');
  }
  return out.padEnd(4 * Math.ceil(b.length / 3), '=');
}
export function fromBase64(s: string): Uint8Array {
  const clean = s.replace(/=+$/, '');
  const out = new Uint8Array(Math.floor((clean.length * 3) / 4));
  let bits = 0;
  let acc = 0;
  let at = 0;
  for (const c of clean) {
    acc = ((acc << 6) | ALPHABET.indexOf(c)) & 0xffffff;
    bits += 6;
    if (bits >= 8) out[at++] = (acc >> (bits -= 8)) & 0xff;
  }
  return out;
}

const sorted = (v: unknown): unknown =>
  v && typeof v === 'object'
    ? Object.fromEntries(
        Object.entries(v)
          .sort(([a], [b]) => (a < b ? -1 : 1))
          .map(([k, x]) => [k, sorted(x)]),
      )
    : v;

export const uint32 = (n: number): Uint8Array =>
  Uint8Array.of((n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255);
export const readUint32 = (b: Uint8Array, at = 0): number =>
  new DataView(b.buffer, b.byteOffset, b.byteLength).getUint32(at);

export function uint64BE(n: number): Uint8Array {
  const out = new Uint8Array(8);
  const hi = Math.floor(n / 0x100000000);
  const lo = n >>> 0;
  const view = new DataView(out.buffer);
  view.setUint32(0, hi, false);
  view.setUint32(4, lo, false);
  return out;
}

export function readUint64BE(b: Uint8Array, at = 0): number {
  const view = new DataView(b.buffer, b.byteOffset + at, 8);
  const hi = view.getUint32(0, false);
  const lo = view.getUint32(4, false);
  return hi * 0x100000000 + lo;
}

export function concat(...parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

export function encodePrefix(header: Header): Uint8Array {
  const json = new TextEncoder().encode(JSON.stringify(sorted(header)));
  return concat(MAGIC, Uint8Array.of(0, header.formatVersion, 0, 0), uint32(json.length), json);
}

export function readFixedPrefix(b: Uint8Array): { headerBytes: number } {
  const magicOk = MAGIC.every((x, i) => b[i] === x);
  if (!magicOk) throw new CodedError('NOT_A_BACKUP');
  if (b.length < FIXED_PREFIX_BYTES) throw new CodedError('TRUNCATED');
  const version = ((b[4] ?? 0) << 8) | (b[5] ?? 0);
  if (version > FORMAT_VERSION) throw new CodedError('UNSUPPORTED_FORMAT_VERSION');
  const headerBytes = readUint32(b, 8);
  if (version < 1 || b[6] !== 0 || b[7] !== 0 || headerBytes < 1 || headerBytes > LIMITS.headerBytes)
    throw new CodedError('NOT_A_BACKUP');
  return { headerBytes };
}

/** All checks that must pass before any key derivation (section 6). */
export function decodeHeader(json: Uint8Array, appSchemaVersion: number): Header {
  let raw: unknown;
  try {
    raw = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(json));
  } catch {
    throw new CodedError('NOT_A_BACKUP');
  }
  const r = HeaderSchema.safeParse(raw);
  if (!r.success) throw new CodedError('NOT_A_BACKUP');
  const { opslimit: ops, memlimitBytes: mem } = r.data.kdf;
  const inRange = (n: number, b: { min: number; max: number }) =>
    Number.isInteger(n) && n >= b.min && n <= b.max;
  if (!inRange(ops, LIMITS.ops) || !inRange(mem, LIMITS.mem))
    throw new CodedError('KDF_PARAMS_OUT_OF_BOUNDS');
  if (r.data.schemaVersion > appSchemaVersion) throw new CodedError('SCHEMA_NEWER_THAN_APP');
  return r.data;
}

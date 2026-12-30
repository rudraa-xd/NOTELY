import { z } from 'zod';
import type { BackupSummary, CancelToken, Progress } from '@/core/contracts';
import type { SqlRow } from '@/core/db/client';
import { CodedError } from '@/core/result';
import { createSha256, type Sha256Hasher } from '@/features/notes/data/sha256';
import {
  CHUNK_OVERHEAD,
  concat,
  decodeHeader,
  FIXED_PREFIX_BYTES,
  fromBase64,
  LIMITS,
  readFixedPrefix,
  readUint32,
  readUint64BE,
  type Header,
} from './format';
import type { ByteReader, CryptoPort, EngineFiles } from './ports';
import type { SchemaHistory } from './row-schemas';

const count = z.number().int().min(0).max(LIMITS.totalRows);
const ManifestV1Schema = z.strictObject({
  t: z.literal('manifest'),
  formatVersion: z.literal(1),
  schemaVersion: z.number().int(),
  createdAtUtcMs: z.number().int(),
  tables: z.record(z.string(), z.strictObject({ rows: count })),
});
const ManifestV2Schema = z.strictObject({
  t: z.literal('manifest'),
  formatVersion: z.literal(2),
  schemaVersion: z.number().int(),
  createdAtUtcMs: z.number().int(),
  tables: z.record(z.string(), z.strictObject({ rows: count })),
  attachments: z.strictObject({
    count: z.number().int().min(0).max(LIMITS.totalRows),
    totalBytes: z.number().int().min(0),
  }),
});
const RowSchema = z.strictObject({ t: z.literal('row'), table: z.string(), d: z.unknown() });
const EndSchema = z.strictObject({ t: z.literal('end'), rows: count });

const ATT_FRAME_HEADER_BYTES = 78; // 2 ("AT") + 36 (UUID) + 8 (uint64) + 32 (sha256)
const ATT_END_BYTES = 4; // "AEND"

export interface ExpectedAttachmentMeta {
  id: string;
  noteId: string;
  mimeType: string;
  byteSize: number;
  sha256: string;
}

export interface OpenedArchive {
  header: Header;
  prefix: Uint8Array;
  reader: ByteReader;
  size: number;
}

/** Steps 1–2 of the reader algorithm that need no passphrase. The caller closes `reader`. */
export async function openArchive(
  files: EngineFiles,
  path: string,
  appSchemaVersion: number,
): Promise<OpenedArchive> {
  if (!files.exists(path)) throw new CodedError('FILE_UNREADABLE');
  const size = files.size(path);
  if (size > LIMITS.fileBytes) throw new CodedError('NOT_A_BACKUP');
  let reader: ByteReader;
  try {
    reader = files.openRead(path);
  } catch (e) {
    throw new CodedError('FILE_UNREADABLE', e);
  }
  try {
    const fixed = await reader.read(FIXED_PREFIX_BYTES);
    const { headerBytes } = readFixedPrefix(fixed);
    const json = await reader.read(headerBytes);
    if (json.length < headerBytes) throw new CodedError('TRUNCATED');
    return { header: decodeHeader(json, appSchemaVersion), prefix: concat(fixed, json), reader, size };
  } catch (e) {
    reader.close();
    throw e;
  }
}

export interface ReadArchiveInput {
  archive: OpenedArchive;
  key: Uint8Array;
  crypto: CryptoPort;
  history: SchemaHistory;
  /** Receives rows of the archive's own schemaVersion, already validated. */
  onRow?: (table: string, row: SqlRow) => void | Promise<void>;
  onAttachmentStart?: (att: ExpectedAttachmentMeta) => void | Promise<void>;
  onAttachmentChunk?: (att: ExpectedAttachmentMeta, chunk: Uint8Array) => void | Promise<void>;
  onAttachmentEnd?: (att: ExpectedAttachmentMeta) => void | Promise<void>;
  onProgress?: ((p: Progress) => void) | undefined;
  cancel?: CancelToken | undefined;
}

export async function readArchive(a: ReadArchiveInput): Promise<BackupSummary> {
  const { header, prefix, reader, size } = a.archive;
  const definition = a.history.definitions[header.schemaVersion];
  if (!definition) throw new CodedError('MALFORMED_RECORD');
  const parser = createStreamParser(header, definition.tables, a);

  const state = a.crypto.streamInitPull(a.key, fromBase64(header.cipher.streamHeaderB64));
  const maxCipher = header.cipher.chunkPlainBytes + CHUNK_OVERHEAD;
  let position = prefix.length;
  for (let first = true; ; first = false) {
    if (a.cancel?.cancelled) throw new CodedError('CANCELLED');
    const lengthBytes = await reader.read(4);
    if (lengthBytes.length < 4) throw new CodedError('TRUNCATED');
    const length = readUint32(lengthBytes);
    if (length < CHUNK_OVERHEAD || length > maxCipher) throw new CodedError('MALFORMED_RECORD');
    const sealed = await reader.read(length);
    if (sealed.length < length) throw new CodedError('TRUNCATED');
    const opened = a.crypto.streamPull(state, sealed, first ? prefix : null);
    if (!opened) throw new CodedError('AUTH_FAILED');
    if (opened.tag === 'other') throw new CodedError('MALFORMED_RECORD');
    try {
      await parser.push(opened.chunk);
    } finally {
      a.crypto.wipe(opened.chunk);
    }
    position += 4 + length;
    a.onProgress?.({ phase: 'reading', done: position, total: size });
    if (opened.tag === 'final') break;
  }
  if ((await reader.read(1)).length > 0) throw new CodedError('MALFORMED_RECORD');
  return { ...parser.finish(), appVersion: header.appVersion };
}

type TableDefinition = { name: string; row: z.ZodType };

function createStreamParser(
  header: Header,
  tables: readonly TableDefinition[],
  callbacks: Pick<ReadArchiveInput, 'onRow' | 'onAttachmentStart' | 'onAttachmentChunk' | 'onAttachmentEnd'>,
) {
  const decoder = new TextDecoder('utf-8', { fatal: true });
  const ascii = new TextDecoder('ascii');
  const malformed = () => new CodedError('MALFORMED_RECORD');

  let phase: 'ndjson' | 'att_header' | 'att_bytes' | 'att_end' | 'done' = 'ndjson';
  let pending: Uint8Array[] = [];
  let pendingBytes = 0;
  let payloadBytes = 0;
  let expected: Record<string, number> | null = null;
  let expectedAttSummary: { count: number; totalBytes: number } | null = null;
  const expectedAttachments: ExpectedAttachmentMeta[] = [];
  let seen: Record<string, number> = {};
  let tableIndex = 0;

  let binBuf: Uint8Array = new Uint8Array(0);
  let attIndex = 0;
  let attRemaining = 0;
  let attSha: Sha256Hasher | null = null;
  let currentAtt: ExpectedAttachmentMeta | null = null;
  let totalAttBytesRead = 0;

  async function processLine(bytes: Uint8Array) {
    let json: unknown;
    try {
      json = JSON.parse(decoder.decode(bytes));
    } catch {
      throw malformed();
    }
    if (!expected) {
      const m =
        header.formatVersion === 1 ? ManifestV1Schema.safeParse(json) : ManifestV2Schema.safeParse(json);
      if (!m.success) throw malformed();
      const names = Object.keys(m.data.tables);
      if (
        m.data.schemaVersion !== header.schemaVersion ||
        m.data.createdAtUtcMs !== header.createdAtUtcMs ||
        names.length !== tables.length ||
        names.some((n, i) => n !== tables[i]?.name)
      )
        throw malformed();
      expected = Object.fromEntries(Object.entries(m.data.tables).map(([k, v]) => [k, v.rows]));
      if (Object.values(expected).reduce((x, y) => x + y, 0) > LIMITS.totalRows) throw malformed();
      seen = Object.fromEntries(names.map((n) => [n, 0]));
      if (m.data.formatVersion === 2) {
        expectedAttSummary = m.data.attachments;
      }
      return;
    }

    const r = RowSchema.safeParse(json);
    if (r.success) {
      const index = tables.findIndex((t) => t.name === r.data.table);
      const table = tables[index];
      if (!table || index < tableIndex) throw malformed();
      tableIndex = index;
      const row = table.row.safeParse(r.data.d);
      if (!row.success) throw malformed();
      const n = (seen[table.name] ?? 0) + 1;
      if (n > (expected[table.name] ?? 0)) throw new CodedError('COUNT_MISMATCH');
      seen[table.name] = n;
      const rowObj = row.data as SqlRow;
      if (table.name === 'note_attachments') {
        expectedAttachments.push({
          id: rowObj.id as string,
          noteId: rowObj.note_id as string,
          mimeType: rowObj.mime_type as string,
          byteSize: rowObj.byte_size as number,
          sha256: rowObj.sha256 as string,
        });
      }
      await callbacks.onRow?.(table.name, rowObj);
      return;
    }

    const end = EndSchema.safeParse(json);
    if (!end.success) throw malformed();
    const total = Object.values(seen).reduce((x, y) => x + y, 0);
    if (end.data.rows !== total || tables.some((t) => seen[t.name] !== expected?.[t.name]))
      throw new CodedError('COUNT_MISMATCH');

    if (header.formatVersion === 1) {
      phase = 'done';
      return;
    }
    if (
      !expectedAttSummary ||
      expectedAttSummary.count !== expectedAttachments.length ||
      expectedAttSummary.totalBytes !== expectedAttachments.reduce((acc, x) => acc + x.byteSize, 0)
    ) {
      throw new CodedError('COUNT_MISMATCH');
    }
    expectedAttachments.sort((x, y) => (x.id < y.id ? -1 : x.id > y.id ? 1 : 0));
    phase = expectedAttachments.length > 0 ? 'att_header' : 'att_end';
  }

  return {
    async push(chunk: Uint8Array) {
      payloadBytes += chunk.length;
      let at = 0;

      while (at < chunk.length) {
        if (phase === 'done') throw malformed();

        if (phase === 'ndjson') {
          const nl = chunk.indexOf(10, at);
          const part = chunk.slice(at, nl === -1 ? chunk.length : nl);
          pendingBytes += part.length;
          if (pendingBytes > LIMITS.lineBytes) throw malformed();
          if (part.length) pending.push(part);
          if (nl === -1) return;
          const lineBytes = pending.length === 1 ? (pending[0] as Uint8Array) : concat(...pending);
          pending = [];
          pendingBytes = 0;
          at = nl + 1;
          await processLine(lineBytes);
          continue;
        }

        if (phase === 'att_header') {
          const need = ATT_FRAME_HEADER_BYTES - binBuf.length;
          const take = Math.min(need, chunk.length - at);
          binBuf = concat(binBuf, chunk.subarray(at, at + take));
          at += take;
          if (binBuf.length < ATT_FRAME_HEADER_BYTES) continue;

          if (binBuf[0] !== 0x41 || binBuf[1] !== 0x54) throw malformed();
          const frameId = ascii.decode(binBuf.subarray(2, 38));
          const frameSize = readUint64BE(binBuf, 38);
          const frameSha = Array.from(binBuf.subarray(46, 78), (b) => b.toString(16).padStart(2, '0')).join(
            '',
          );
          binBuf = new Uint8Array(0);

          const exp = expectedAttachments[attIndex];
          if (
            !exp ||
            exp.id !== frameId ||
            frameSize <= 0 ||
            frameSize > LIMITS.attachmentBytes ||
            frameSize !== exp.byteSize ||
            frameSha !== exp.sha256
          ) {
            throw malformed();
          }
          currentAtt = exp;
          attRemaining = exp.byteSize;
          attSha = createSha256();
          await callbacks.onAttachmentStart?.(exp);
          phase = 'att_bytes';
          continue;
        }

        if (phase === 'att_bytes') {
          const att = currentAtt!;
          const take = Math.min(attRemaining, chunk.length - at);
          const slice = chunk.subarray(at, at + take);
          at += take;
          attRemaining -= take;
          totalAttBytesRead += take;
          attSha!.update(slice);
          await callbacks.onAttachmentChunk?.(att, slice);
          if (attRemaining === 0) {
            if (attSha!.digestHex() !== att.sha256) throw new CodedError('ATTACHMENT_CORRUPT');
            await callbacks.onAttachmentEnd?.(att);
            currentAtt = null;
            attSha = null;
            attIndex++;
            phase = attIndex < expectedAttachments.length ? 'att_header' : 'att_end';
          }
          continue;
        }

        if (phase === 'att_end') {
          const need = ATT_END_BYTES - binBuf.length;
          const take = Math.min(need, chunk.length - at);
          binBuf = concat(binBuf, chunk.subarray(at, at + take));
          at += take;
          if (binBuf.length < ATT_END_BYTES) continue;
          if (binBuf[0] !== 0x41 || binBuf[1] !== 0x45 || binBuf[2] !== 0x4e || binBuf[3] !== 0x44) {
            throw malformed();
          }
          binBuf = new Uint8Array(0);
          phase = 'done';
        }
      }
    },
    finish() {
      if (pendingBytes > 0 || binBuf.length > 0 || phase !== 'done') throw malformed();
      return {
        createdAt: header.createdAtUtcMs,
        schemaVersion: header.schemaVersion,
        formatVersion: header.formatVersion,
        rowCounts: seen,
        payloadBytes,
        ...(header.formatVersion === 2
          ? { attachmentCount: expectedAttachments.length, attachmentBytes: totalAttBytesRead }
          : {}),
      };
    },
  };
}

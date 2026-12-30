import fs from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { SqlRow } from '@/core/db/client';
import { SCHEMA_VERSION } from '@/core/db/migrate';
import { CodedError } from '@/core/result';
import { concat, encodePrefix, fromBase64, readUint32, toBase64, uint32, type Header } from '../format';
import { calibrate } from '../kdf';
import type { CryptoPort } from '../ports';
import { openArchive, readArchive } from '../reader';
import { SCHEMA_HISTORY, upcast, type SchemaHistory } from '../row-schemas';
import { estimateStorage } from '../storage-estimate';
import { createNodeFiles, createReferenceCrypto } from '../testing/node-ports';

const files = createNodeFiles();
const dir = fs.mkdtempSync(join(tmpdir(), 'notely-fmt-'));
const file = join(dir, 'x.notelybak');
const KEY = new Uint8Array(32).fill(9);
let crypto: CryptoPort;
beforeAll(async () => void (crypto = await createReferenceCrypto()));
afterAll(() => fs.rmSync(dir, { recursive: true }));

const NAMES = SCHEMA_HISTORY.definitions[1]!.tables.map((t) => t.name);
const TAG = { id: '01a2a505-9a7b-7690-8acc-2198ccb32064', name: 'x', created_at: 1 };
const manifest = (counts: Record<string, number>, over = {}) => ({
  t: 'manifest',
  formatVersion: 1,
  schemaVersion: 1,
  createdAtUtcMs: 5,
  tables: Object.fromEntries(NAMES.map((n) => [n, { rows: counts[n] ?? 0 }])),
  ...over,
});
const row = (table: string, d: unknown) => ({ t: 'row', table, d });
const GOOD = [manifest({ tags: 1 }), row('tags', TAG), { t: 'end', rows: 1 }];
const ndjson = (records: unknown[]) =>
  records.map((r) => (typeof r === 'string' ? r : JSON.stringify(r)) + '\n').join('');

/** Builds a correctly sealed archive around arbitrary contents: what a hostile author could make. */
function build(payload: string, o: { header?: (h: Header) => unknown; chunk?: number } = {}) {
  const { state, header } = crypto.streamInitPush(KEY);
  const base: Header = {
    app: 'notely',
    appVersion: '0.1.0',
    cipher: {
      alg: 'xchacha20poly1305-secretstream',
      chunkPlainBytes: 4096,
      streamHeaderB64: toBase64(header),
    },
    createdAtUtcMs: 5,
    formatVersion: 1,
    kdf: {
      alg: 'argon2id13',
      memlimitBytes: 64 * 1024 * 1024,
      opslimit: 2,
      saltB64: toBase64(new Uint8Array(16)),
    },
    payload: { compression: 'none', encoding: 'ndjson-utf8' },
    schemaVersion: 1,
  };
  const prefix = encodePrefix((o.header?.(base) ?? base) as Header);
  const plain = new TextEncoder().encode(payload);
  const size = o.chunk ?? 100;
  const chunks: Uint8Array[] = [];
  for (let at = 0; at === 0 || at < plain.length; at += size)
    chunks.push(
      crypto.streamPush(
        state,
        plain.subarray(at, at + size),
        at === 0 ? prefix : null,
        at + size >= plain.length,
      ),
    );
  return { prefix, chunks, bytes: concat(prefix, ...chunks.flatMap((c) => [uint32(c.length), c])) };
}
async function read(bytes: Uint8Array, history: SchemaHistory = SCHEMA_HISTORY, appSchema = 1) {
  fs.writeFileSync(file, bytes);
  const rows: [string, SqlRow][] = [];
  try {
    const archive = await openArchive(files, file, appSchema);
    try {
      const summary = await readArchive({
        archive,
        key: KEY,
        crypto,
        history,
        onRow: (t, r) => {
          rows.push([t, r]);
        },
      });
      return { code: 'OK', rows, summary };
    } finally {
      archive.reader.close();
    }
  } catch (e) {
    if (!(e instanceof CodedError)) throw e;
    return { code: e.code as string, rows };
  }
}
const codeOf = async (records: unknown[]) => (await read(build(ndjson(records)).bytes)).code;

test('a well-formed archive reads back, with lines spanning chunks', async () => {
  const r = await read(build(ndjson(GOOD)).bytes);
  expect(r.code).toBe('OK');
  expect(r.rows).toEqual([['tags', TAG]]);
  expect(r.summary).toMatchObject({ createdAt: 5, appVersion: '0.1.0', schemaVersion: 1 });
});

test('B-06 any flipped bit is rejected', async () => {
  const { bytes } = build(ndjson(GOOD));
  for (let i = 0; i < bytes.length; i++) {
    const bad = bytes.slice();
    bad[i]! ^= 1 << (i % 8);
    const r = await read(bad);
    expect({ i, ok: r.code === 'OK' }).toEqual({ i, ok: false });
  }
});

test('B-06 reordered, duplicated and dropped chunks are rejected', async () => {
  const { prefix, chunks } = build(ndjson(GOOD));
  expect(chunks.length).toBeGreaterThan(3);
  const join2 = (c: Uint8Array[]) => concat(prefix, ...c.flatMap((x) => [uint32(x.length), x]));
  const [a, b, c, ...rest] = chunks as [Uint8Array, Uint8Array, Uint8Array, ...Uint8Array[]];
  for (const order of [
    [b, a, c, ...rest],
    [a, c, b, ...rest],
    [a, a, b, c, ...rest],
    [a, c, ...rest],
    [b, c, ...rest],
  ])
    expect((await read(join2(order))).code).toBe('AUTH_FAILED');
});

test('B-07 truncation anywhere and trailing bytes are rejected', async () => {
  const { bytes, prefix } = build(ndjson(GOOD));
  for (let n = 0; n < bytes.length; n++) {
    const { code } = await read(bytes.slice(0, n));
    expect({ n, code }).toEqual({ n, code: n < 4 ? 'NOT_A_BACKUP' : 'TRUNCATED' });
  }
  expect(readUint32(bytes, 8)).toBe(prefix.length - 12);
  expect((await read(concat(bytes, Uint8Array.of(0)))).code).toBe('MALFORMED_RECORD');
});

test('B-08 hostile headers are refused before any key derivation', async () => {
  const header = async (f: (h: Header) => unknown) =>
    (await read(build(ndjson(GOOD), { header: f }).bytes)).code;
  const kdf = (over: object) => (h: Header) => ({ ...h, kdf: { ...h.kdf, ...over } });
  for (const over of [
    { opslimit: 1 },
    { opslimit: 11 },
    { opslimit: 0 },
    { opslimit: -1 },
    { opslimit: 2.5 },
    { memlimitBytes: 2 ** 40 },
    { memlimitBytes: 1024 },
    { memlimitBytes: -5 },
  ])
    expect(await header(kdf(over))).toBe('KDF_PARAMS_OUT_OF_BOUNDS');
  expect(await header(kdf({ alg: 'argon2i13' }))).toBe('NOT_A_BACKUP');
  expect(await header(kdf({ saltB64: 'AAAA' }))).toBe('NOT_A_BACKUP');
  expect(await header((h) => ({ ...h, extra: 1 }))).toBe('NOT_A_BACKUP');
  expect(await header((h) => ({ ...h, cipher: { ...h.cipher, chunkPlainBytes: 2 ** 30 } }))).toBe(
    'NOT_A_BACKUP',
  );
  expect(await header((h) => ({ ...h, schemaVersion: 2 }))).toBe('SCHEMA_NEWER_THAN_APP');
  const { bytes } = build(ndjson(GOOD));
  const patch = (at: number, ...v: number[]) => {
    const b = bytes.slice();
    b.set(v, at);
    return b;
  };
  expect((await read(patch(4, 0, 3))).code).toBe('UNSUPPORTED_FORMAT_VERSION');
  expect((await read(patch(6, 1))).code).toBe('NOT_A_BACKUP');
  expect((await read(patch(8, 255, 255, 255, 255))).code).toBe('NOT_A_BACKUP');
  expect((await read(new TextEncoder().encode('SQLite format 3 and more'))).code).toBe('NOT_A_BACKUP');
});

test('B-08 hostile contents inside a valid envelope are refused', async () => {
  const [m, r, end] = GOOD;
  expect(await codeOf(GOOD)).toBe('OK');
  const cases: [string, unknown[], string][] = [
    ['no manifest', [r, end], 'MALFORMED_RECORD'],
    ['no end', [m, r], 'MALFORMED_RECORD'],
    ['records after end', [m, r, end, r], 'MALFORMED_RECORD'],
    ['two manifests', [m, m, r, end], 'MALFORMED_RECORD'],
    ['too many rows', [m, r, r, end], 'COUNT_MISMATCH'],
    ['too few rows', [m, { t: 'end', rows: 0 }], 'COUNT_MISMATCH'],
    ['wrong total', [m, r, { t: 'end', rows: 2 }], 'COUNT_MISMATCH'],
    ['unknown table', [m, row('sqlite_master', {}), end], 'MALFORMED_RECORD'],
    [
      'device-only table',
      [m, row('device_state', { key: 'x', value_json: '1', updated_at: 1 }), end],
      'MALFORMED_RECORD',
    ],
    ['unknown column', [m, row('tags', { ...TAG, evil: 1 }), end], 'MALFORMED_RECORD'],
    ['missing column', [m, row('tags', { id: TAG.id }), end], 'MALFORMED_RECORD'],
    ['wrong type', [m, row('tags', { ...TAG, name: { deep: 1 } }), end], 'MALFORMED_RECORD'],
    ['deep nesting', [m, `${'['.repeat(100_000)}${']'.repeat(100_000)}`, end], 'MALFORMED_RECORD'],
    ['not JSON', [m, '{oops', end], 'MALFORMED_RECORD'],
    ['huge count', [manifest({ tags: 3_000_000 }), r, end], 'MALFORMED_RECORD'],
    ['extra table', [manifest({ tags: 1 }, { tables: { evil: { rows: 1 } } }), r, end], 'MALFORMED_RECORD'],
    ['other schema', [manifest({ tags: 1 }, { schemaVersion: 2 }), r, end], 'MALFORMED_RECORD'],
    ['other time', [manifest({ tags: 1 }, { createdAtUtcMs: 6 }), r, end], 'MALFORMED_RECORD'],
  ];
  for (const [name, records, want] of cases) expect([name, await codeOf(records)]).toEqual([name, want]);
  const pref = (key: string, value_json: string) => [
    manifest({ preferences: 1 }),
    row('preferences', { key, value_json, updated_at: 1 }),
    end,
  ];
  expect(await codeOf(pref('theme.mode', '"dark"'))).toBe('OK');
  expect(await codeOf(pref('theme.mode', '"neon"'))).toBe('MALFORMED_RECORD');
  expect(await codeOf(pref('backup.lastVerifiedAt', '1'))).toBe('MALFORMED_RECORD');
  expect(
    await codeOf([
      manifest({ tags: 1, notes: 0, folders: 1 }),
      r,
      row('folders', { ...TAG, updated_at: 1 }),
      end,
    ]),
  ).toBe('MALFORMED_RECORD');
  expect((await read(build(`"${'x'.repeat(4 * 1024 * 1024 + 1)}"\n`, { chunk: 4096 }).bytes)).code).toBe(
    'MALFORMED_RECORD',
  );
});

test('B-11 an older schemaVersion is validated by its own schema and upcast', async () => {
  // This file is written as schema 1 although the app is at 2, which adds habit_archive_periods.
  const { rows, code } = await read(build(ndjson(GOOD)).bytes, SCHEMA_HISTORY, 2);
  expect(code).toBe('OK');
  expect(rows.flatMap(([t, r]) => upcast(SCHEMA_HISTORY, 1, 2, t, r))).toEqual([{ table: 'tags', row: TAG }]);
  expect(SCHEMA_HISTORY.definitions[1]?.tables.map((t) => t.name)).not.toContain('habit_archive_periods');
  // Every older version must have a definition and a step to the next one.
  for (let v = 1; v < SCHEMA_VERSION; v++) {
    expect(SCHEMA_HISTORY.definitions[v]).toBeDefined();
    expect(SCHEMA_HISTORY.upcasters[v]).toBeDefined();
  }
  expect(() => upcast(SCHEMA_HISTORY, SCHEMA_VERSION, SCHEMA_VERSION + 1, 'tags', TAG)).toThrow(
    'missing upcaster',
  );
});

test('base64 matches the platform for every length', () => {
  for (let n = 0; n < 50; n++) {
    const b = Uint8Array.from({ length: n }, (_, i) => (i * 37 + n) & 255);
    expect(toBase64(b)).toBe(Buffer.from(b).toString('base64'));
    expect([...fromBase64(toBase64(b))]).toEqual([...b]);
  }
});

test('KDF calibration stays inside the creation bounds', async () => {
  const MIB = 1024 * 1024;
  const at = async (msPerPass: number) => {
    let t = 0;
    const fake: CryptoPort = {
      ...crypto,
      deriveKey: async (_p, _s, ops) => ((t += msPerPass * ops), new Uint8Array(32)),
    };
    return calibrate(fake, () => t);
  };
  expect(await at(1)).toEqual({ opslimit: 6, memlimitBytes: 128 * MIB });
  expect(await at(100)).toEqual({ opslimit: 3, memlimitBytes: 128 * MIB });
  expect(await at(300)).toEqual({ opslimit: 2, memlimitBytes: 64 * MIB });
  expect(await at(5000)).toEqual({ opslimit: 2, memlimitBytes: 64 * MIB });
});

test('storage estimate follows BACKUP_RESTORE.md section 7', () => {
  const MIB = 1024 * 1024;
  const e = estimateStorage({
    archiveBytes: 100 * MIB,
    liveBytes: 50 * MIB,
    includeRecoveryBackup: false,
    availableBytes: 0,
  });
  expect(e.requiredBytes).toBe(160 * MIB + 16 * MIB + 32 * MIB);
  const withRecovery = estimateStorage({
    archiveBytes: 1000 * MIB,
    liveBytes: 500 * MIB,
    includeRecoveryBackup: true,
    availableBytes: 1e13,
  });
  expect(withRecovery.sufficient).toBe(true);
  expect(withRecovery.requiredBytes).toBe(2260 * MIB + 226 * MIB);
});

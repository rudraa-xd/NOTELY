import type { BackupSummary, CancelToken, Progress } from '@/core/contracts';
import { EXPORTED_TABLES } from '@/core/db/backup-registry';
import type { SqlConnection, SqlValue } from '@/core/db/client';
import { CodedError } from '@/core/result';
import { DEFAULT_CHUNK, encodePrefix, FORMAT_VERSION, toBase64, uint32, type Header } from './format';
import type { ByteWriter, CryptoPort } from './ports';

/** Notes can be 200k characters each, so pages stay small enough to bound memory. */
const PAGE: Record<string, number> = { notes: 20 };
const DEFAULT_PAGE = 500;

export interface WriteArchiveInput {
  /** A dedicated connection: the whole export is one read transaction on it. */
  snapshot: SqlConnection;
  out: ByteWriter;
  crypto: CryptoPort;
  key: Uint8Array;
  salt: Uint8Array;
  kdf: { opslimit: number; memlimitBytes: number };
  schemaVersion: number;
  appVersion: string;
  createdAt: number;
  onProgress?: ((p: Progress) => void) | undefined;
  cancel?: CancelToken | undefined;
}

export async function writeArchive(a: WriteArchiveInput): Promise<BackupSummary> {
  const { state, header: streamHeader } = a.crypto.streamInitPush(a.key);
  const header: Header = {
    app: 'notely',
    appVersion: a.appVersion,
    cipher: {
      alg: 'xchacha20poly1305-secretstream',
      chunkPlainBytes: DEFAULT_CHUNK,
      streamHeaderB64: toBase64(streamHeader),
    },
    createdAtUtcMs: a.createdAt,
    formatVersion: FORMAT_VERSION,
    kdf: { alg: 'argon2id13', ...a.kdf, saltB64: toBase64(a.salt) },
    payload: { compression: 'none', encoding: 'ndjson-utf8' },
    schemaVersion: a.schemaVersion,
  };
  const prefix = encodePrefix(header);
  await a.out.write(prefix);

  const encoder = new TextEncoder();
  const buffer = new Uint8Array(DEFAULT_CHUNK);
  let used = 0;
  let payloadBytes = 0;
  let first = true;

  async function seal(final: boolean) {
    if (a.cancel?.cancelled) throw new CodedError('CANCELLED');
    const sealed = a.crypto.streamPush(state, buffer.subarray(0, used), first ? prefix : null, final);
    first = false;
    used = 0;
    await a.out.write(uint32(sealed.length));
    await a.out.write(sealed);
  }
  async function line(record: unknown) {
    const bytes = encoder.encode(`${JSON.stringify(record)}\n`);
    payloadBytes += bytes.length;
    for (let at = 0; at < bytes.length;) {
      // Seal only once more data is known to follow: the last chunk has to carry FINAL.
      if (used === buffer.length) await seal(false);
      const take = Math.min(buffer.length - used, bytes.length - at);
      buffer.set(bytes.subarray(at, at + take), used);
      used += take;
      at += take;
    }
  }

  a.snapshot.exec('BEGIN');
  try {
    const rowCounts: Record<string, number> = {};
    for (const t of EXPORTED_TABLES)
      rowCounts[t.name] = a.snapshot.get<{ n: number }>(`SELECT count(*) AS n FROM ${t.name}`)?.n ?? 0;
    const total = Object.values(rowCounts).reduce((x, y) => x + y, 0);

    await line({
      t: 'manifest',
      formatVersion: FORMAT_VERSION,
      schemaVersion: a.schemaVersion,
      createdAtUtcMs: a.createdAt,
      tables: Object.fromEntries(Object.entries(rowCounts).map(([k, rows]) => [k, { rows }])),
    });
    let done = 0;
    for (const t of EXPORTED_TABLES) {
      const keys = t.key.join(', ');
      const page = PAGE[t.name] ?? DEFAULT_PAGE;
      const after = `WHERE (${keys}) > (${t.key.map(() => '?').join(', ')})`;
      let last: SqlValue[] | null = null;
      for (;;) {
        const rows: SqlValue[][] = a.snapshot.raw(
          `SELECT ${t.columns.join(', ')} FROM ${t.name} ${last ? after : ''} ORDER BY ${keys} LIMIT ${page}`,
          last ?? [],
        );
        for (const r of rows)
          await line({ t: 'row', table: t.name, d: Object.fromEntries(t.columns.map((c, i) => [c, r[i]])) });
        done += rows.length;
        a.onProgress?.({ phase: 'encrypting', done, total });
        const tail = rows.at(-1);
        if (!tail || rows.length < page) break;
        last = t.key.map((k) => tail[t.columns.indexOf(k)] ?? null);
      }
    }
    await line({ t: 'end', rows: total });
    await seal(true);
    return {
      createdAt: a.createdAt,
      appVersion: a.appVersion,
      schemaVersion: a.schemaVersion,
      formatVersion: FORMAT_VERSION,
      rowCounts,
      payloadBytes,
    };
  } finally {
    a.snapshot.exec('ROLLBACK');
    a.crypto.wipe(buffer);
  }
}

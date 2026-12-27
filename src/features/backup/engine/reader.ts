import { z } from 'zod';
import type { BackupSummary, CancelToken, Progress } from '@/core/contracts';
import type { SqlRow } from '@/core/db/client';
import { CodedError } from '@/core/result';
import {
  CHUNK_OVERHEAD,
  concat,
  decodeHeader,
  FIXED_PREFIX_BYTES,
  FORMAT_VERSION,
  fromBase64,
  LIMITS,
  readFixedPrefix,
  readUint32,
  type Header,
} from './format';
import type { ByteReader, CryptoPort, EngineFiles } from './ports';
import type { SchemaHistory } from './row-schemas';

const count = z.number().int().min(0).max(LIMITS.totalRows);
const ManifestSchema = z.strictObject({
  t: z.literal('manifest'),
  formatVersion: z.literal(FORMAT_VERSION),
  schemaVersion: z.number().int(),
  createdAtUtcMs: z.number().int(),
  tables: z.record(z.string(), z.strictObject({ rows: count })),
});
const RowSchema = z.strictObject({ t: z.literal('row'), table: z.string(), d: z.unknown() });
const EndSchema = z.strictObject({ t: z.literal('end'), rows: count });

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
  onRow?: (table: string, row: SqlRow) => void;
  onProgress?: ((p: Progress) => void) | undefined;
  cancel?: CancelToken | undefined;
}

export async function readArchive(a: ReadArchiveInput): Promise<BackupSummary> {
  const { header, prefix, reader, size } = a.archive;
  const definition = a.history.definitions[header.schemaVersion];
  if (!definition) throw new CodedError('MALFORMED_RECORD');
  const parser = createRecordParser(header, definition.tables, a.onRow);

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
    parser.push(opened.chunk);
    a.crypto.wipe(opened.chunk);
    position += 4 + length;
    a.onProgress?.({ phase: 'reading', done: position, total: size });
    if (opened.tag === 'final') break;
  }
  if ((await reader.read(1)).length > 0) throw new CodedError('MALFORMED_RECORD');
  return { ...parser.finish(), appVersion: header.appVersion };
}

type TableDefinition = { name: string; row: z.ZodType };

function createRecordParser(
  header: Header,
  tables: readonly TableDefinition[],
  onRow: ReadArchiveInput['onRow'],
) {
  const decoder = new TextDecoder('utf-8', { fatal: true });
  const malformed = () => new CodedError('MALFORMED_RECORD');
  let pending: Uint8Array[] = [];
  let pendingBytes = 0;
  let payloadBytes = 0;
  let expected: Record<string, number> | null = null;
  let seen: Record<string, number> = {};
  let tableIndex = 0;
  let ended = false;

  function record(bytes: Uint8Array) {
    let json: unknown;
    try {
      // JSON.parse bounds its own recursion; the strict flat schemas below reject any nesting.
      json = JSON.parse(decoder.decode(bytes));
    } catch {
      throw malformed();
    }
    if (ended) throw malformed();
    if (!expected) {
      const m = ManifestSchema.safeParse(json);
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
      onRow?.(table.name, row.data as SqlRow);
      return;
    }
    const end = EndSchema.safeParse(json);
    if (!end.success) throw malformed();
    const total = Object.values(seen).reduce((x, y) => x + y, 0);
    if (end.data.rows !== total || tables.some((t) => seen[t.name] !== expected?.[t.name]))
      throw new CodedError('COUNT_MISMATCH');
    ended = true;
  }

  return {
    push(chunk: Uint8Array) {
      payloadBytes += chunk.length;
      let start = 0;
      for (;;) {
        const nl = chunk.indexOf(10, start);
        const part = chunk.slice(start, nl === -1 ? chunk.length : nl);
        pendingBytes += part.length;
        if (pendingBytes > LIMITS.lineBytes) throw malformed();
        if (part.length) pending.push(part);
        if (nl === -1) return;
        record(pending.length === 1 ? (pending[0] as Uint8Array) : concat(...pending));
        pending = [];
        pendingBytes = 0;
        start = nl + 1;
      }
    },
    finish() {
      if (pendingBytes > 0 || !ended) throw malformed();
      return {
        createdAt: header.createdAtUtcMs,
        schemaVersion: header.schemaVersion,
        formatVersion: header.formatVersion,
        rowCounts: seen,
        payloadBytes,
      };
    },
  };
}

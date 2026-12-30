import type { SqlConnection, SqlRow, SqlValue } from '@/core/db/client';
import { EXPORTED_TABLES } from '@/core/db/backup-registry';
import { migrate, readSchemaVersion, SCHEMA_VERSION } from '@/core/db/migrate';
import { CodedError } from '@/core/result';
import type { EngineFiles } from './ports';

const BATCH = 500;

export const countRows = (conn: SqlConnection, tables: readonly { name: string }[]): Record<string, number> =>
  Object.fromEntries(
    tables.map((t) => [t.name, conn.get<{ n: number }>(`SELECT count(*) AS n FROM ${t.name}`)?.n ?? 0]),
  );

/** Cheap structural checks first, then the two full scans. */
export function databaseIsSound(conn: SqlConnection): boolean {
  return (
    readSchemaVersion(conn) === SCHEMA_VERSION &&
    conn.get<{ integrity_check: string }>('PRAGMA integrity_check')?.integrity_check === 'ok' &&
    conn.all('PRAGMA foreign_key_check').length === 0
  );
}

/** Every `note_attachments` row must have its encrypted file present in `attachmentsDir`. */
export function attachmentsIntact(
  conn: SqlConnection,
  attachmentsDir: string,
  files: Pick<EngineFiles, 'exists'>,
): boolean {
  const rows = conn.all<{ id: string }>('SELECT id FROM note_attachments');
  for (const r of rows) {
    if (!files.exists(`${attachmentsDir}/${r.id}.enc`)) return false;
  }
  return true;
}

/** Full check of a database that is not in use. Anything that stops it from opening counts as unhealthy. */
export function fileIsHealthy(
  open: (path: string) => SqlConnection,
  path: string,
  attachmentsDir?: string,
  files?: Pick<EngineFiles, 'exists'>,
): boolean {
  try {
    const conn = open(path);
    try {
      const sound =
        databaseIsSound(conn) &&
        (!attachmentsDir || !files || attachmentsIntact(conn, attachmentsDir, files));
      conn.get('PRAGMA wal_checkpoint(TRUNCATE)');
      return sound;
    } finally {
      conn.close();
    }
  } catch {
    return false;
  }
}

/** ADR-016: raw prepared statements and batched transactions into a disposable database. */
export function createStagingImporter(conn: SqlConnection) {
  migrate(conn);
  const statements = new Map<
    string,
    { columns: readonly string[]; insert: ReturnType<SqlConnection['prepare']> }
  >();
  let inBatch = 0;

  const flush = () => {
    if (inBatch > 0) conn.exec('COMMIT');
    inBatch = 0;
  };
  return {
    insert(table: string, row: SqlRow) {
      let s = statements.get(table);
      if (!s) {
        const spec = EXPORTED_TABLES.find((t) => t.name === table);
        if (!spec) throw new CodedError('MALFORMED_RECORD');
        const marks = spec.columns.map(() => '?').join(', ');
        s = {
          columns: spec.columns,
          insert: conn.prepare(`INSERT INTO ${spec.name} (${spec.columns.join(', ')}) VALUES (${marks})`),
        };
        statements.set(table, s);
      }
      if (inBatch === 0) conn.exec('BEGIN IMMEDIATE');
      inBatch++;
      try {
        s.insert.run(s.columns.map((c) => row[c] as SqlValue));
      } catch (e) {
        // Constraint violations come from the archive; a full disk or an I/O error does not.
        const text = String((e as Error)?.message ?? e);
        if (/constraint|datatype/i.test(text)) throw new CodedError('MALFORMED_RECORD');
        throw new CodedError(/full|space/i.test(text) ? 'INSUFFICIENT_STORAGE' : 'DB_UNAVAILABLE', e);
      }
      if (inBatch >= BATCH) flush();
    },
    flush,
    dispose() {
      for (const s of statements.values()) s.insert.finalize();
      statements.clear();
    },
  };
}

/** Device-only rows always come from this device, never from an archive (ADR-011). */
export function carryDeviceState(from: SqlConnection, to: SqlConnection): void {
  const rows = from.raw('SELECT key, value_json, updated_at FROM device_state');
  to.exec('DELETE FROM device_state');
  for (const r of rows) to.run('INSERT INTO device_state (key, value_json, updated_at) VALUES (?, ?, ?)', r);
}

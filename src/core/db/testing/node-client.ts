import { DatabaseSync } from 'node:sqlite';
import type { SqlConnection, SqlRow, SqlValue } from '../client';
import { applyConnectionPragmas, migrate } from '../migrate';

/** Test-only adapter. node:sqlite has no SQLCipher; encryption itself is verified on device. */
export function openNodeConnection(path = ':memory:', cipherVersion: string | null = null): SqlConnection {
  const db = new DatabaseSync(path);
  const isCipherPragma = (sql: string) => /^\s*PRAGMA\s+cipher_version/i.test(sql);
  const plain = (r: unknown) => ({ ...(r as SqlRow) });
  return {
    exec: (sql) => db.exec(sql),
    run: (sql, params = []) => {
      const r = db.prepare(sql).run(...params);
      return { changes: Number(r.changes), lastInsertRowId: Number(r.lastInsertRowid) };
    },
    all: <T>(sql: string, params: readonly SqlValue[] = []) =>
      db
        .prepare(sql)
        .all(...params)
        .map(plain) as T[],
    raw: (sql, params = []) => {
      const s = db.prepare(sql);
      s.setReturnArrays(true);
      return s.all(...params) as unknown as SqlValue[][];
    },
    get: <T>(sql: string, params: readonly SqlValue[] = []) => {
      if (isCipherPragma(sql)) return (cipherVersion ? { cipher_version: cipherVersion } : null) as T | null;
      const r = db.prepare(sql).get(...params);
      return r ? (plain(r) as T) : null;
    },
    prepare: (sql) => {
      const s = db.prepare(sql);
      return { run: (params) => void s.run(...params), finalize: () => undefined };
    },
    close: () => db.close(),
  };
}

export function openMigrated(path = ':memory:'): SqlConnection {
  const conn = openNodeConnection(path);
  try {
    applyConnectionPragmas(conn);
    migrate(conn);
    return conn;
  } catch (e) {
    conn.close();
    throw e;
  }
}

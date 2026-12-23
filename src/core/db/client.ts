import type { SQLiteDatabase } from 'expo-sqlite';
import { drizzle, type ExpoSQLiteDatabase } from 'drizzle-orm/expo-sqlite/driver';

export type SqlValue = string | number | null;
export type SqlRow = Record<string, SqlValue>;

/**
 * Minimal synchronous connection. Implemented over expo-sqlite on device and node:sqlite in tests,
 * so repositories, migrations and the backup engine run the same code in both places.
 */
export interface SqlConnection {
  exec(sql: string): void;
  run(sql: string, params?: readonly SqlValue[]): { changes: number; lastInsertRowId: number };
  all<T = SqlRow>(sql: string, params?: readonly SqlValue[]): T[];
  /** Rows as arrays, in SELECT order. */
  raw(sql: string, params?: readonly SqlValue[]): SqlValue[][];
  get<T = SqlRow>(sql: string, params?: readonly SqlValue[]): T | null;
  /** Prepared statement for bulk inserts; call `finalize` when done. */
  prepare(sql: string): { run(params: readonly SqlValue[]): void; finalize(): void };
  close(): void;
}

export type Orm = ExpoSQLiteDatabase;

/** Statements are run eagerly and released at once: Drizzle's driver itself never finalizes them. */
export function createOrm(conn: SqlConnection): Orm {
  const client = {
    prepareSync: (sql: string) => ({
      executeSync(params: SqlValue[]) {
        if (/^\s*(select|with|pragma)|\breturning\b/i.test(sql)) {
          const rows = conn.all(sql, params);
          return { changes: 0, lastInsertRowId: 0, getAllSync: () => rows, getFirstSync: () => rows[0] };
        }
        return { ...conn.run(sql, params), getAllSync: () => [], getFirstSync: () => undefined };
      },
      executeForRawResultSync(params: SqlValue[]) {
        const rows = conn.raw(sql, params);
        return { getAllSync: () => rows, getFirstSync: () => rows[0] };
      },
    }),
  };
  return drizzle(client as unknown as SQLiteDatabase);
}

export function transaction<T>(conn: SqlConnection, work: () => T): T {
  conn.exec('BEGIN IMMEDIATE');
  try {
    const value = work();
    conn.exec('COMMIT');
    return value;
  } catch (e) {
    conn.exec('ROLLBACK');
    throw e;
  }
}

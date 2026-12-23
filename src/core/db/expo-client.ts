import { openDatabaseSync, type SQLiteDatabase } from 'expo-sqlite';
import type { SqlConnection, SqlValue } from './client';

/** Opens the file without keying it: only DbGate may turn a raw connection into a usable one. */
export function openExpoConnection(directory: string, name: string): SqlConnection {
  const db: SQLiteDatabase = openDatabaseSync(name, { useNewConnection: true }, directory);
  const withStatement = <T>(sql: string, use: (s: ReturnType<SQLiteDatabase['prepareSync']>) => T): T => {
    const s = db.prepareSync(sql);
    try {
      return use(s);
    } finally {
      s.finalizeSync();
    }
  };
  return {
    exec: (sql) => db.execSync(sql),
    run: (sql, params = []) =>
      withStatement(sql, (s) => {
        const r = s.executeSync([...params]);
        return { changes: r.changes, lastInsertRowId: r.lastInsertRowId };
      }),
    all: <T>(sql: string, params: readonly SqlValue[] = []) =>
      withStatement(sql, (s) => s.executeSync<T>([...params]).getAllSync()),
    raw: (sql, params = []) =>
      withStatement(sql, (s) => s.executeForRawResultSync([...params]).getAllSync() as SqlValue[][]),
    get: <T>(sql: string, params: readonly SqlValue[] = []) =>
      withStatement(sql, (s) => s.executeSync<T>([...params]).getFirstSync()),
    prepare: (sql) => {
      const s = db.prepareSync(sql);
      return { run: (params) => void s.executeSync([...params]), finalize: () => s.finalizeSync() };
    },
    close: () => db.closeSync(),
  };
}

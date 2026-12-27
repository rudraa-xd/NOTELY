import { transaction, type SqlConnection } from './client';
import { migrations as bundled } from './migrations';

export type Migration = { version: number; statements: readonly string[] };

export const SCHEMA_VERSION = bundled.length;

export const readSchemaVersion = (conn: SqlConnection): number =>
  conn.get<{ user_version: number }>('PRAGMA user_version')?.user_version ?? 0;

export function applyConnectionPragmas(conn: SqlConnection): void {
  conn.exec('PRAGMA temp_store = MEMORY');
  conn.get('PRAGMA journal_mode = WAL');
  conn.exec('PRAGMA synchronous = NORMAL');
  conn.exec('PRAGMA foreign_keys = ON');
}

/**
 * Forward-only. `user_version` is part of the database header, so each step and its version number
 * commit or roll back together.
 */
export function migrate(conn: SqlConnection, steps: readonly Migration[] = bundled): void {
  const current = readSchemaVersion(conn);
  if (current > steps.length) throw new Error('SCHEMA_NEWER_THAN_APP');
  for (const step of steps.slice(current))
    transaction(conn, () => {
      for (const s of step.statements) conn.exec(s);
      conn.exec(`PRAGMA user_version = ${step.version}`);
    });
}

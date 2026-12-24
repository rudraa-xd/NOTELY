import type { DbGate, DbGateState } from '@/core/contracts';
import type { Logger } from '@/core/logger';
import type { RandomBytes } from '@/core/ids';
import { attempt } from '@/core/result';
import type { SqlConnection } from './client';
import { applyConnectionPragmas, migrate, type Migration } from './migrate';

export interface DbFiles {
  exists(path: string): boolean;
  readHead(path: string, bytes: number): Uint8Array;
  /** Removes the database and its -wal/-shm/-journal companions. */
  deleteDatabase(path: string): void;
}
export interface DbKeyStore {
  read(): Promise<string | null>;
  write(hexKey: string): Promise<void>;
  remove(): Promise<void>;
}
export interface DbGateDeps {
  livePath: string;
  files: DbFiles;
  keys: DbKeyStore;
  open(path: string): SqlConnection;
  randomBytes: RandomBytes;
  logger: Logger;
  backupAvailable: boolean;
  migrations?: readonly Migration[];
}

type BlockedReason = Extract<DbGateState, { status: 'blocked' }>['reason'];

export class GateBlocked extends Error {
  constructor(readonly reason: BlockedReason) {
    super(reason);
  }
}

const PLAINTEXT_HEADER = 'SQLite format 3';
const toHex = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');

/** ADR-010 open sequence. Throws GateBlocked and never returns an unencrypted connection. */
export function openEncrypted(
  deps: Pick<DbGateDeps, 'files' | 'open'>,
  path: string,
  hexKey: string,
): SqlConnection {
  if (!/^[0-9a-f]{64}$/.test(hexKey)) throw new GateBlocked('KEY_MISSING');
  if (deps.files.exists(path)) {
    const head = String.fromCharCode(...deps.files.readHead(path, PLAINTEXT_HEADER.length));
    if (head === PLAINTEXT_HEADER) throw new GateBlocked('PLAINTEXT_DB_REFUSED');
  }
  const conn = deps.open(path);
  try {
    if (!conn.get<{ cipher_version?: string }>('PRAGMA cipher_version')?.cipher_version)
      throw new GateBlocked('ENCRYPTION_UNAVAILABLE');
    conn.exec(`PRAGMA key = "x'${hexKey}'"`);
    try {
      conn.get('SELECT count(*) FROM sqlite_master');
    } catch {
      throw new GateBlocked('KEY_MISSING');
    }
    applyConnectionPragmas(conn);
    return conn;
  } catch (e) {
    conn.close();
    throw e;
  }
}

export interface DbGateInternal extends DbGate {
  /** The live connection, or null while blocked. Data layer only. */
  connection(): SqlConnection | null;
  key(): string | null;
  /** Reads the stored key without ever creating one. */
  loadKey(): Promise<string | null>;
  close(): void;
}

export function createDbGate(deps: DbGateDeps): DbGateInternal {
  let conn: SqlConnection | null = null;
  let key: string | null = null;

  const close = () => {
    conn?.close();
    conn = null;
  };

  async function resolveKey(): Promise<string> {
    const stored = await deps.keys.read();
    if (stored) return stored;
    // Never mint a new key while a database exists: that would strand the user's data.
    if (deps.files.exists(deps.livePath)) {
      const head = String.fromCharCode(...deps.files.readHead(deps.livePath, PLAINTEXT_HEADER.length));
      throw new GateBlocked(head === PLAINTEXT_HEADER ? 'PLAINTEXT_DB_REFUSED' : 'KEY_MISSING');
    }
    const fresh = toHex(deps.randomBytes(32));
    await deps.keys.write(fresh);
    if ((await deps.keys.read()) !== fresh) throw new GateBlocked('UNKNOWN');
    return fresh;
  }

  return {
    connection: () => conn,
    key: () => key,
    async loadKey() {
      key = await deps.keys.read();
      return key;
    },
    close,
    async open() {
      close();
      try {
        key = await resolveKey();
        const opened = openEncrypted(deps, deps.livePath, key);
        try {
          migrate(opened, deps.migrations);
        } catch {
          opened.close();
          throw new GateBlocked('MIGRATION_FAILED');
        }
        conn = opened;
        return { status: 'ready' };
      } catch (e) {
        const reason = e instanceof GateBlocked ? e.reason : 'UNKNOWN';
        deps.logger.event(`DB_GATE_${reason}` as Uppercase<string>);
        const recoverable = reason === 'PLAINTEXT_DB_REFUSED' || reason === 'KEY_MISSING';
        return {
          status: 'blocked',
          reason,
          canRestoreFromBackup: recoverable && deps.backupAvailable,
          canEraseAndStartFresh: recoverable,
        };
      }
    },
    eraseAllData: () =>
      attempt(async () => {
        close();
        deps.files.deleteDatabase(deps.livePath);
        await deps.keys.remove();
        key = null;
      }),
  };
}

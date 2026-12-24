import type {
  BackupService,
  CancelToken,
  DbGateState,
  Progress,
  StagedRestore,
  TimeService,
} from '@/core/contracts';
import { CONTENT_TABLES, EXPORTED_TABLES } from '@/core/db/backup-registry';
import type { SqlConnection } from '@/core/db/client';
import { SCHEMA_VERSION } from '@/core/db/migrate';
import { attempt, CodedError } from '@/core/result';
import { formatInstant } from '@/core/time';
import { EXTENSION, fromBase64 } from './format';
import { calibrate, deriveKey, validatePassphrase, type KdfParams } from './kdf';
import type { CryptoPort, EngineFiles } from './ports';
import { openArchive, readArchive, type OpenedArchive } from './reader';
import { clearJournal, writeJournal, type Journal, type RestorePaths } from './restore-journal';
import { promoteRollback } from './restore-recovery';
import { SCHEMA_HISTORY, upcast, type SchemaHistory } from './row-schemas';
import {
  carryDeviceState,
  countRows,
  createStagingImporter,
  databaseIsSound,
  fileIsHealthy,
} from './staging';
import { estimateStorage } from './storage-estimate';
import { writeArchive } from './writer';

export interface BackupServiceDeps {
  /** Null until a library is approved (ADR-003). Every crypto operation then reports CRYPTO_UNAVAILABLE. */
  crypto: CryptoPort | null;
  files: EngineFiles;
  paths: RestorePaths;
  cacheDir: string;
  time: TimeService;
  appVersion: string;
  newId: () => string;
  /** Opens an encrypted database file with the device key (fail closed). */
  openDatabase(path: string): SqlConnection;
  live: {
    connection(): SqlConnection | null;
    close(): void;
    open(): Promise<DbGateState>;
  };
  /** Called on the restored database once it is confirmed. */
  onRestored(at: number): void;
  history?: SchemaHistory;
}

export function createBackupService(deps: BackupServiceDeps): BackupService {
  const { files, paths, time } = deps;
  const history = deps.history ?? SCHEMA_HISTORY;
  let kdf: KdfParams | null = null;
  let plan: { id: string; createdAt: number } | null = null;

  const requireCrypto = (): CryptoPort => {
    if (!deps.crypto) throw new CodedError('CRYPTO_UNAVAILABLE');
    return deps.crypto;
  };
  const requireLive = (): SqlConnection => {
    const c = deps.live.connection();
    if (!c) throw new CodedError('DB_UNAVAILABLE');
    return c;
  };
  const requirePassphrase = (p: string) => {
    const r = validatePassphrase(p);
    if (!r.ok) throw new CodedError(r.error.code);
  };
  const liveBytes = () => {
    const c = requireLive();
    const pages = c.get<{ page_count: number }>('PRAGMA page_count')?.page_count ?? 0;
    return pages * (c.get<{ page_size: number }>('PRAGMA page_size')?.page_size ?? 4096);
  };
  const estimate = (path: string, includeRecoveryBackup: boolean) =>
    estimateStorage({
      archiveBytes: files.size(path),
      liveBytes: liveBytes(),
      includeRecoveryBackup,
      availableBytes: files.freeBytes(),
    });
  const journal = (state: Journal['state'], p: { id: string; createdAt: number }) =>
    writeJournal(files, paths, { v: 1, planId: p.id, state, createdAt: p.createdAt });

  function dropStaging() {
    files.removeDatabase(paths.staging);
    clearJournal(files, paths);
    plan = null;
  }

  async function withArchiveKey<T>(
    path: string,
    passphrase: string,
    onProgress: ((p: Progress) => void) | undefined,
    use: (archive: OpenedArchive, key: Uint8Array, crypto: CryptoPort) => Promise<T>,
  ): Promise<T> {
    const crypto = requireCrypto();
    const archive = await openArchive(files, path, SCHEMA_VERSION);
    try {
      if (archive.size === archive.prefix.length) throw new CodedError('TRUNCATED');
      onProgress?.({ phase: 'deriving-key', done: 0, total: null });
      const key = await deriveKey(
        crypto,
        passphrase,
        fromBase64(archive.header.kdf.saltB64),
        archive.header.kdf,
      );
      try {
        return await use(archive, key, crypto);
      } finally {
        crypto.wipe(key);
      }
    } finally {
      archive.reader.close();
    }
  }

  async function stage(
    cachePath: string,
    passphrase: string,
    onProgress?: (p: Progress) => void,
    cancel?: CancelToken,
  ): Promise<StagedRestore> {
    requireCrypto();
    const live = requireLive();
    const storage = estimate(cachePath, false);
    if (!storage.sufficient) throw new CodedError('INSUFFICIENT_STORAGE');
    dropStaging();
    const current = { id: deps.newId(), createdAt: time.now() };
    journal('STAGING', current);
    files.ensureDir(paths.stagingDir);
    try {
      const staging = deps.openDatabase(paths.staging);
      try {
        const importer = createStagingImporter(staging);
        try {
          const summary = await withArchiveKey(cachePath, passphrase, onProgress, (archive, key, crypto) =>
            readArchive({
              archive,
              key,
              crypto,
              history,
              onProgress,
              cancel,
              onRow: (table, row) => {
                for (const r of upcast(history, archive.header.schemaVersion, SCHEMA_VERSION, table, row))
                  importer.insert(r.table, r.row);
              },
            }),
          );
          importer.flush();
          onProgress?.({ phase: 'checking', done: 0, total: null });
          if (!databaseIsSound(staging)) throw new CodedError('INTEGRITY_CHECK_FAILED');
          const restored = countRows(staging, EXPORTED_TABLES);
          if (summary.schemaVersion === SCHEMA_VERSION)
            for (const [t, n] of Object.entries(summary.rowCounts))
              if (restored[t] !== n) throw new CodedError('COUNT_MISMATCH');
          const willDelete = countRows(live, EXPORTED_TABLES);
          journal('STAGED', current);
          plan = current;
          return {
            planId: current.id,
            summary,
            willDelete,
            willRestore: restored,
            storage,
            liveDataIsEmpty: CONTENT_TABLES.every((t) => willDelete[t.name] === 0),
          };
        } finally {
          importer.dispose();
        }
      } finally {
        staging.close();
      }
    } catch (e) {
      dropStaging();
      throw e;
    }
  }

  async function activate(planId: string): Promise<{ restoredAt: number }> {
    if (!plan || plan.id !== planId || !files.exists(paths.staging)) throw new CodedError('NOT_FOUND');
    const current = plan;
    const live = requireLive();

    // Done now rather than while staging: a recovery backup may have updated these rows since.
    const staging = deps.openDatabase(paths.staging);
    try {
      carryDeviceState(live, staging);
      staging.get('PRAGMA wal_checkpoint(TRUNCATE)');
    } finally {
      staging.close();
    }
    let swapped = false;
    try {
      // Before the journal says so: during ACTIVATING a rollback copy always means "the old data".
      files.ensureDir(paths.rollbackDir);
      files.removeDatabase(paths.rollback);
      journal('ACTIVATING', current);
      live.get('PRAGMA wal_checkpoint(TRUNCATE)');
      deps.live.close();
      if (files.exists(`${paths.live}-wal`) && files.size(`${paths.live}-wal`) > 0)
        throw new CodedError('RESTORE_ACTIVATION_FAILED');
      files.move(paths.live, paths.rollback);
      swapped = true;
      files.move(paths.staging, paths.live);
      journal('ACTIVATED_UNCONFIRMED', current);
      const state = await deps.live.open();
      const opened = deps.live.connection();
      if (state.status !== 'ready' || !opened || !databaseIsSound(opened))
        throw new CodedError('RESTORE_ACTIVATION_FAILED');
      const restoredAt = time.now();
      deps.onRestored(restoredAt);
      journal('CONFIRMED', current);
      files.removeDatabase(paths.rollback);
      dropStaging();
      return { restoredAt };
    } catch (e) {
      deps.live.close();
      if (swapped && files.exists(paths.rollback)) {
        const isHealthy = async (path: string) => fileIsHealthy(deps.openDatabase, path);
        if (!(await promoteRollback({ files, paths, isHealthy }))) {
          // Keep every file and the journal: opening now could create an empty database in their place.
          plan = null;
          throw new CodedError('RESTORE_ACTIVATION_FAILED', e);
        }
      }
      dropStaging();
      const state = await deps.live.open();
      throw new CodedError(state.status === 'ready' ? 'RESTORE_ROLLED_BACK' : 'RESTORE_ACTIVATION_FAILED', e);
    }
  }

  return {
    validatePassphrase,
    createBackup: ({ passphrase, onProgress, cancel }) =>
      attempt(async () => {
        const crypto = requireCrypto();
        requirePassphrase(passphrase);
        requireLive();
        const createdAt = time.now();
        const suggestedFileName = `notely-backup-${formatInstant(createdAt, 'yyyyMMdd-HHmm')}${EXTENSION}`;
        const cachePath = `${deps.cacheDir}/${suggestedFileName}`;
        const partial = `${cachePath}.partial`;
        files.ensureDir(deps.cacheDir);
        onProgress?.({ phase: 'deriving-key', done: 0, total: null });
        kdf ??= await calibrate(crypto, () => time.now());
        const salt = crypto.randomBytes(16);
        const key = await deriveKey(crypto, passphrase, salt, kdf);
        try {
          const snapshot = deps.openDatabase(paths.live);
          try {
            const out = files.create(partial);
            let summary;
            try {
              summary = await writeArchive({
                snapshot,
                out,
                crypto,
                key,
                salt,
                kdf,
                schemaVersion: SCHEMA_VERSION,
                appVersion: deps.appVersion,
                createdAt,
                onProgress,
                cancel,
              });
            } finally {
              out.close();
            }
            files.remove(cachePath);
            files.move(partial, cachePath);
            return { cachePath, suggestedFileName, sizeBytes: files.size(cachePath), summary };
          } finally {
            snapshot.close();
          }
        } catch (e) {
          files.remove(partial);
          throw e;
        } finally {
          crypto.wipe(key);
        }
      }),
    inspect: ({ cachePath }) =>
      attempt(async () => {
        const { header, reader } = await openArchive(files, cachePath, SCHEMA_VERSION);
        reader.close();
        return {
          formatVersion: header.formatVersion,
          schemaVersion: header.schemaVersion,
          createdAt: header.createdAtUtcMs,
          appVersion: header.appVersion,
          untrusted: true as const,
        };
      }),
    verify: ({ cachePath, passphrase, onProgress }) =>
      attempt(() =>
        withArchiveKey(cachePath, passphrase, onProgress, (archive, key, crypto) =>
          readArchive({ archive, key, crypto, history, onProgress }),
        ),
      ),
    estimateRestoreStorage: ({ cachePath, includeRecoveryBackup }) =>
      attempt(() => {
        if (!files.exists(cachePath)) throw new CodedError('FILE_UNREADABLE');
        return estimate(cachePath, includeRecoveryBackup);
      }),
    stageRestore: (a) => attempt(() => stage(a.cachePath, a.passphrase, a.onProgress, a.cancel)),
    activateRestore: ({ planId }) => attempt(() => activate(planId)),
    discardStaged: ({ planId }) =>
      attempt(() => {
        if (plan && plan.id !== planId) throw new CodedError('NOT_FOUND');
        dropStaging();
      }),
    discardCacheFiles: () =>
      attempt(() => {
        for (const f of files.list(deps.cacheDir)) files.remove(f);
      }),
  };
}

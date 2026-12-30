import type {
  AttachmentMime,
  BackupService,
  CancelToken,
  DbGateState,
  Progress,
  StagedRestore,
  TimeService,
} from '@/core/contracts';
import { CONTENT_TABLES, EXPORTED_TABLES } from '@/core/db/backup-registry';
import type { SqlConnection } from '@/core/db/client';
import type { DbKeyStore } from '@/core/db/db-gate';
import { SCHEMA_VERSION } from '@/core/db/migrate';
import { attempt, CodedError } from '@/core/result';
import { formatInstant } from '@/core/time';
import { attachmentAd, createAttachmentStore } from '@/features/notes/data/attachment-store';
import { createSha256, type Sha256Hasher } from '@/features/notes/data/sha256';
import { DEFAULT_CHUNK, EXTENSION, fromBase64, toBase64, uint32 } from './format';
import { calibrate, deriveKey, validatePassphrase, type KdfParams } from './kdf';
import type { ByteWriter, CryptoPort, EngineFiles } from './ports';
import { openArchive, readArchive, type OpenedArchive } from './reader';
import { clearJournal, writeJournal, type Journal, type RestorePaths } from './restore-journal';
import { promoteRollback } from './restore-recovery';
import { SCHEMA_HISTORY, upcast, type SchemaHistory } from './row-schemas';
import {
  attachmentsIntact,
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
  attachmentKeys?: DbKeyStore;
  history?: SchemaHistory;
}

const missingKeyStore: DbKeyStore = {
  read: async () => null,
  write: async () => {
    throw new CodedError('ATTACHMENT_KEY_MISSING');
  },
  remove: async () => undefined,
};

export function createBackupService(deps: BackupServiceDeps): BackupService {
  const { files, paths, time } = deps;
  const history = deps.history ?? SCHEMA_HISTORY;
  const attKeys = deps.attachmentKeys ?? missingKeyStore;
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
  const liveAttachmentBytes = () =>
    createAttachmentStore({
      crypto: deps.crypto,
      files,
      keys: attKeys,
      dir: paths.liveAttachments,
    }).totalEncryptedBytes();

  const estimate = (path: string, includeRecoveryBackup: boolean) =>
    estimateStorage({
      archiveBytes: files.size(path),
      liveBytes: liveBytes(),
      liveAttachmentBytes: liveAttachmentBytes(),
      includeRecoveryBackup,
      availableBytes: files.freeBytes(),
    });
  const journal = (state: Journal['state'], p: { id: string; createdAt: number }) =>
    writeJournal(files, paths, { v: 1, planId: p.id, state, createdAt: p.createdAt });

  function dropStaging() {
    files.removeDatabase(paths.staging);
    files.removeDir(paths.stagingAttachments);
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
    files.ensureDir(paths.stagingAttachments);

    const stagingAttStore = createAttachmentStore({
      crypto: deps.crypto,
      files,
      keys: attKeys,
      dir: paths.stagingAttachments,
    });
    const reEncryptedHeaders = new Map<string, string>();

    let openStream: {
      id: string;
      noteId: string;
      mimeType: AttachmentMime;
      expectedSize: number;
      expectedSha256: string;
      writer: ByteWriter;
      partial: string;
      target: string;
      state: unknown;
      headerB64: string;
      buf: Uint8Array;
      used: number;
      first: boolean;
      written: number;
      sha: Sha256Hasher;
      ad: Uint8Array;
    } | null = null;
    let attKey: Uint8Array | null = null;
    const crypto = requireCrypto();

    const closeOpenStream = (wipePartial: boolean) => {
      if (!openStream) return;
      try {
        openStream.writer.close();
      } catch {
        // ignore
      }
      if (wipePartial) {
        files.remove(openStream.partial);
        files.remove(openStream.target);
      }
      crypto.wipe(openStream.buf);
      openStream = null;
    };

    try {
      const staging = deps.openDatabase(paths.staging);
      try {
        const importer = createStagingImporter(staging);
        try {
          const summary = await withArchiveKey(cachePath, passphrase, onProgress, (archive, key, cr) =>
            readArchive({
              archive,
              key,
              crypto: cr,
              history,
              onProgress,
              cancel,
              onRow: (table, row) => {
                for (const r of upcast(history, archive.header.schemaVersion, SCHEMA_VERSION, table, row))
                  importer.insert(r.table, r.row);
              },
              onAttachmentStart: async (att) => {
                attKey ??= await stagingAttStore.resolveKey(
                  stagingAttStore.hasAnyEncryptedFiles() ||
                    (live.get<{ n: number }>('SELECT count(*) AS n FROM note_attachments')?.n ?? 0) > 0,
                );
                const partial = stagingAttStore.partialPath(att.id);
                const target = stagingAttStore.encPath(att.id);
                const writer = files.create(partial);
                const { state, header } = cr.streamInitPush(attKey);
                openStream = {
                  id: att.id,
                  noteId: att.noteId,
                  mimeType: att.mimeType as AttachmentMime,
                  expectedSize: att.byteSize,
                  expectedSha256: att.sha256,
                  writer,
                  partial,
                  target,
                  state,
                  headerB64: toBase64(header),
                  buf: new Uint8Array(DEFAULT_CHUNK),
                  used: 0,
                  first: true,
                  written: 0,
                  sha: createSha256(),
                  ad: attachmentAd(att.id, att.noteId, att.mimeType as AttachmentMime),
                };
              },
              onAttachmentChunk: async (_att, chunk) => {
                const s = openStream;
                if (!s) throw new CodedError('MALFORMED_RECORD');
                s.written += chunk.length;
                if (s.written > s.expectedSize) throw new CodedError('ATTACHMENT_CORRUPT');
                s.sha.update(chunk);
                for (let at = 0; at < chunk.length;) {
                  if (s.used === s.buf.length) {
                    const sealed = cr.streamPush(s.state, s.buf, s.first ? s.ad : null, false);
                    s.first = false;
                    s.used = 0;
                    await s.writer.write(uint32(sealed.length));
                    await s.writer.write(sealed);
                  }
                  const take = Math.min(s.buf.length - s.used, chunk.length - at);
                  s.buf.set(chunk.subarray(at, at + take), s.used);
                  s.used += take;
                  at += take;
                }
              },
              onAttachmentEnd: async () => {
                const s = openStream;
                if (!s) throw new CodedError('MALFORMED_RECORD');
                if (s.written !== s.expectedSize || s.sha.digestHex() !== s.expectedSha256) {
                  throw new CodedError('ATTACHMENT_CORRUPT');
                }
                const sealed = cr.streamPush(s.state, s.buf.subarray(0, s.used), s.first ? s.ad : null, true);
                s.first = false;
                s.used = 0;
                await s.writer.write(uint32(sealed.length));
                await s.writer.write(sealed);
                s.writer.close();
                files.remove(s.target);
                files.move(s.partial, s.target);
                reEncryptedHeaders.set(s.id, s.headerB64);
                cr.wipe(s.buf);
                openStream = null;
              },
            }),
          );
          importer.flush();

          if (reEncryptedHeaders.size > 0) {
            staging.exec('BEGIN IMMEDIATE');
            try {
              for (const [id, headerB64] of reEncryptedHeaders) {
                staging.run('UPDATE note_attachments SET stream_header_b64 = ? WHERE id = ?', [
                  headerB64,
                  id,
                ]);
              }
              staging.exec('COMMIT');
            } catch (e) {
              staging.exec('ROLLBACK');
              throw e;
            }
          }

          onProgress?.({ phase: 'checking', done: 0, total: null });
          if (!databaseIsSound(staging) || !attachmentsIntact(staging, paths.stagingAttachments, files)) {
            throw new CodedError('INTEGRITY_CHECK_FAILED');
          }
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
          closeOpenStream(true);
          if (attKey) crypto.wipe(attKey);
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
      files.removeDir(paths.rollbackAttachments);
      journal('ACTIVATING', current);
      live.get('PRAGMA wal_checkpoint(TRUNCATE)');
      deps.live.close();
      if (files.exists(`${paths.live}-wal`) && files.size(`${paths.live}-wal`) > 0)
        throw new CodedError('RESTORE_ACTIVATION_FAILED');
      files.move(paths.live, paths.rollback);
      swapped = true;
      files.moveDir(paths.liveAttachments, paths.rollbackAttachments);
      files.move(paths.staging, paths.live);
      files.moveDir(paths.stagingAttachments, paths.liveAttachments);
      journal('ACTIVATED_UNCONFIRMED', current);
      const state = await deps.live.open();
      const opened = deps.live.connection();
      if (
        state.status !== 'ready' ||
        !opened ||
        !databaseIsSound(opened) ||
        !attachmentsIntact(opened, paths.liveAttachments, files)
      )
        throw new CodedError('RESTORE_ACTIVATION_FAILED');
      const restoredAt = time.now();
      deps.onRestored(restoredAt);
      journal('CONFIRMED', current);
      files.removeDatabase(paths.rollback);
      files.removeDir(paths.rollbackAttachments);
      dropStaging();
      return { restoredAt };
    } catch (e) {
      deps.live.close();
      if (swapped && files.exists(paths.rollback)) {
        const isHealthy = async (path: string, attDir: string) =>
          fileIsHealthy(deps.openDatabase, path, attDir, files);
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
        await crypto.ensureVerified();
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
        const attStore = createAttachmentStore({
          crypto,
          files,
          keys: attKeys,
          dir: paths.liveAttachments,
        });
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
                readAttachment: (att, onChunk) =>
                  attStore.decryptToChunks({
                    id: att.id,
                    noteId: att.noteId,
                    mimeType: att.mimeType,
                    streamHeaderB64: att.streamHeaderB64,
                    expectedSize: att.byteSize,
                    expectedSha256: att.sha256,
                    onChunk,
                  }),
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

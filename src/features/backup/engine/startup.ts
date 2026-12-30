import type { DbGateState } from '@/core/contracts';
import type { SqlConnection } from '@/core/db/client';
import type { DbGateInternal, DbKeyStore } from '@/core/db/db-gate';
import type { Logger } from '@/core/logger';
import type { EngineFiles } from './ports';
import { clearJournal, type RestorePaths } from './restore-journal';
import { recoverRestore } from './restore-recovery';
import { fileIsHealthy } from './staging';

export interface StartupDeps {
  files: EngineFiles;
  paths: RestorePaths;
  gate: DbGateInternal;
  /** Opens and migrates any database file with the key the gate holds (fail closed). */
  openWithDeviceKey(path: string): SqlConnection;
  backupAvailable: boolean;
  logger: Logger;
  discardCacheFiles(): Promise<unknown>;
  cancelReminders(): Promise<unknown>;
  onReady(): Promise<unknown>;
  attachmentKeys?: DbKeyStore;
  onEraseExtra?: () => void;
}

/** ARCHITECTURE.md section 4: restore recovery, then the gate, then reminders. */
export function createStartup(deps: StartupDeps) {
  const { files, paths, gate } = deps;

  async function isHealthy(path: string, attachmentsDir: string): Promise<boolean> {
    try {
      if (!(await gate.loadKey())) return false;
    } catch {
      return false;
    }
    return fileIsHealthy(deps.openWithDeviceKey, path, attachmentsDir, files);
  }
  async function open(): Promise<DbGateState> {
    const state = await gate.open();
    if (state.status === 'ready') await deps.onReady();
    return state;
  }

  return {
    async start(): Promise<DbGateState> {
      gate.close();
      const outcome = await recoverRestore({ files, paths, isHealthy });
      if (outcome !== 'none')
        deps.logger.event(`RESTORE_${outcome.replace(/-/g, '_').toUpperCase()}` as Uppercase<string>);
      await deps.discardCacheFiles();
      // The gate must not run now: with no live file it would create an empty database.
      if (outcome === 'blocked')
        return {
          status: 'blocked',
          reason: 'RESTORE_RECOVERY_FAILED',
          canRestoreFromBackup: deps.backupAvailable,
          canEraseAndStartFresh: true,
        };
      return open();
    },
    async eraseAllData(): Promise<DbGateState> {
      if (gate.connection()) await deps.cancelReminders();
      await deps.discardCacheFiles();
      deps.onEraseExtra?.();
      // Copies first: after a kill in between, the live database can still be opened or erased.
      for (const copy of [paths.staging, paths.rollback, paths.failed]) files.removeDatabase(copy);
      for (const dir of [
        paths.stagingAttachments,
        paths.rollbackAttachments,
        paths.failedAttachments,
        paths.liveAttachments,
      ]) {
        files.removeDir(dir);
      }
      await deps.attachmentKeys?.remove();
      clearJournal(files, paths);
      const erased = await gate.eraseAllData({ confirmed: true });
      if (!erased.ok)
        return {
          status: 'blocked',
          reason: 'UNKNOWN',
          canRestoreFromBackup: false,
          canEraseAndStartFresh: true,
        };
      return open();
    },
  };
}

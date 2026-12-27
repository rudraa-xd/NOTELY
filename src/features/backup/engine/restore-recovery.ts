import type { EngineFiles } from './ports';
import { clearJournal, readJournal, type Journal, type RestorePaths } from './restore-journal';

/** Opens a database file with the device key, checks it fully, and closes it. Never throws. */
export type HealthCheck = (path: string) => Promise<boolean>;

export interface RestoreRecoveryDeps {
  files: EngineFiles;
  paths: RestorePaths;
  isHealthy: HealthCheck;
}

/** `blocked`: no copy could be opened. Every file is still in place, so a later launch can try again. */
export type RecoveryOutcome = 'none' | 'discarded-staging' | 'rolled-back' | 'confirmed' | 'blocked';

/** Moves the live database out of the way without deleting it. Safe to repeat after a kill. */
function setLiveAside(files: EngineFiles, p: RestorePaths): void {
  if (files.exists(p.live)) {
    files.ensureDir(p.failedDir);
    files.removeDatabase(p.failed);
    files.move(p.live, p.failed);
  }
  // Companions follow the main file. Left behind, they would be replayed into the promoted copy.
  for (const suffix of ['-wal', '-journal'])
    if (files.exists(p.live + suffix)) files.move(p.live + suffix, p.failed + suffix);
  files.removeDatabase(p.live);
}

/**
 * Puts the old data back, but only after proving that it opens. The replaced live copy is deleted
 * once the old data has passed the same check in its final place. False: nothing usable was found.
 */
export async function promoteRollback({ files, paths: p, isHealthy }: RestoreRecoveryDeps): Promise<boolean> {
  if (!(await isHealthy(p.rollback))) return false;
  const wal = `${p.rollback}-wal`;
  if (files.exists(wal) && files.size(wal) > 0) return false;
  setLiveAside(files, p);
  files.move(p.rollback, p.live);
  files.removeDatabase(p.rollback);
  if (!(await isHealthy(p.live))) return false;
  files.removeDatabase(p.failed);
  return true;
}

/** Outcome when the live database is the one to keep. */
const KEPT: Record<Journal['state'] | 'NONE', RecoveryOutcome> = {
  NONE: 'none',
  STAGING: 'discarded-staging',
  STAGED: 'discarded-staging',
  ACTIVATING: 'discarded-staging',
  ACTIVATED_UNCONFIRMED: 'confirmed',
  CONFIRMED: 'confirmed',
};

/** BACKUP_RESTORE.md section 6. Runs at startup, before the database is opened. Safe to re-run. */
export async function recoverRestore(deps: RestoreRecoveryDeps): Promise<RecoveryOutcome> {
  const { files, paths: p, isHealthy } = deps;
  const state = readJournal(files, p)?.state ?? 'NONE';
  const finish = (outcome: RecoveryOutcome): RecoveryOutcome => {
    files.removeDatabase(p.rollback);
    files.removeDatabase(p.failed);
    files.removeDatabase(p.staging);
    clearJournal(files, p);
    return outcome;
  };
  const liveIsHealthy = async () => files.exists(p.live) && (await isHealthy(p.live));

  if (!files.exists(p.rollback)) {
    // No swap was under way, so the live file is the only copy and DbGate judges it.
    if (!files.exists(p.failed)) return finish(KEPT[state]);
    // Killed after the old data was put back and before it was confirmed.
    return (await liveIsHealthy()) ? finish('rolled-back') : 'blocked';
  }
  // During ACTIVATING the live file, if any, is the new data that was never confirmed.
  if (state !== 'ACTIVATING' && (await liveIsHealthy())) return finish(KEPT[state]);
  if (await promoteRollback(deps)) return finish('rolled-back');
  if (state === 'ACTIVATING' && (await liveIsHealthy())) return finish('confirmed');
  return 'blocked';
}

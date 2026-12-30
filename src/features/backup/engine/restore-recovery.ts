import type { EngineFiles } from './ports';
import { clearJournal, readJournal, type Journal, type RestorePaths } from './restore-journal';

/** Opens a database file with the device key and checks DB + attachments integrity. Never throws. */
export type HealthCheck = (path: string, attachmentsDir: string) => Promise<boolean>;

export interface RestoreRecoveryDeps {
  files: EngineFiles;
  paths: RestorePaths;
  isHealthy: HealthCheck;
}

/** `blocked`: no copy could be opened. Every file is still in place, so a later launch can try again. */
export type RecoveryOutcome = 'none' | 'discarded-staging' | 'rolled-back' | 'confirmed' | 'blocked';

/** Moves the live database and attachments out of the way without deleting them. Safe to repeat after a kill. */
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
  if (files.exists(p.liveAttachments)) {
    files.ensureDir(p.failedDir);
    files.moveDir(p.liveAttachments, p.failedAttachments);
  } else {
    files.removeDir(p.failedAttachments);
  }
}

/**
 * Puts the old data (DB + attachments) back, but only after proving that it opens. The replaced
 * live copy is deleted once the old data has passed the same check in its final place.
 */
export async function promoteRollback({ files, paths: p, isHealthy }: RestoreRecoveryDeps): Promise<boolean> {
  // Crash between moving `live -> rollback` and `liveAttachments -> rollbackAttachments` leaves the
  // old attachments still sitting in `liveAttachments`; finish moving them before checking health.
  if (!files.exists(p.rollbackAttachments) && !files.exists(p.live) && files.exists(p.liveAttachments)) {
    files.ensureDir(p.rollbackDir);
    files.moveDir(p.liveAttachments, p.rollbackAttachments);
  }
  if (!(await isHealthy(p.rollback, p.rollbackAttachments))) return false;
  const wal = `${p.rollback}-wal`;
  if (files.exists(wal) && files.size(wal) > 0) return false;
  setLiveAside(files, p);
  files.move(p.rollback, p.live);
  files.removeDatabase(p.rollback);
  if (files.exists(p.rollbackAttachments)) {
    files.moveDir(p.rollbackAttachments, p.liveAttachments);
  } else {
    files.removeDir(p.liveAttachments);
  }
  if (!(await isHealthy(p.live, p.liveAttachments))) return false;
  files.removeDatabase(p.failed);
  files.removeDir(p.failedAttachments);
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
    files.removeDir(p.rollbackAttachments);
    files.removeDatabase(p.failed);
    files.removeDir(p.failedAttachments);
    files.removeDatabase(p.staging);
    files.removeDir(p.stagingAttachments);
    clearJournal(files, p);
    return outcome;
  };
  const liveIsHealthy = async () => files.exists(p.live) && (await isHealthy(p.live, p.liveAttachments));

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

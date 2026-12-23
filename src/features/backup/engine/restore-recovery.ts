import type { EngineFiles } from './ports';
import { clearJournal, readJournal, type RestorePaths } from './restore-journal';

export interface RestoreRecoveryDeps {
  files: EngineFiles;
  paths: RestorePaths;
  /** Opens the live database with the device key, checks it fully, and closes it again. */
  liveIsHealthy(): Promise<boolean>;
}

export type RecoveryOutcome = 'none' | 'discarded-staging' | 'rolled-back' | 'confirmed';

export function rollBack(files: EngineFiles, p: RestorePaths): void {
  files.removeDatabase(p.live);
  files.move(p.rollback, p.live);
}

/** BACKUP_RESTORE.md section 6. Runs at startup, before the database is opened. Safe to re-run. */
export async function recoverRestore({
  files,
  paths: p,
  liveIsHealthy,
}: RestoreRecoveryDeps): Promise<RecoveryOutcome> {
  const journal = readJournal(files, p);
  const finish = (outcome: RecoveryOutcome): RecoveryOutcome => {
    files.removeDatabase(p.staging);
    clearJournal(files, p);
    return outcome;
  };

  if (!journal) {
    if (files.exists(p.rollback)) {
      if (!files.exists(p.live)) {
        rollBack(files, p);
        return finish('rolled-back');
      }
      if (await liveIsHealthy()) files.removeDatabase(p.rollback);
    }
    return finish('none');
  }
  switch (journal.state) {
    case 'STAGING':
    case 'STAGED':
      return finish('discarded-staging');
    case 'ACTIVATING':
      if (!files.exists(p.rollback)) return finish('discarded-staging');
      rollBack(files, p);
      return finish('rolled-back');
    case 'ACTIVATED_UNCONFIRMED':
      if ((await liveIsHealthy()) || !files.exists(p.rollback)) {
        files.removeDatabase(p.rollback);
        return finish('confirmed');
      }
      rollBack(files, p);
      return finish('rolled-back');
    case 'CONFIRMED':
      files.removeDatabase(p.rollback);
      return finish('confirmed');
  }
}

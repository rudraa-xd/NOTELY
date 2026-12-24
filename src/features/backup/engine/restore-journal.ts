import { z } from 'zod';
import type { EngineFiles } from './ports';

export interface RestorePaths {
  live: string;
  restoreDir: string;
  stagingDir: string;
  staging: string;
  rollbackDir: string;
  rollback: string;
  /** A live copy that failed its check, kept until the copy that replaced it is confirmed. */
  failedDir: string;
  failed: string;
  journal: string;
}
export const restorePaths = (live: string, restoreDir: string): RestorePaths => ({
  live,
  restoreDir,
  stagingDir: `${restoreDir}/staging`,
  staging: `${restoreDir}/staging/app.db`,
  rollbackDir: `${restoreDir}/rollback`,
  rollback: `${restoreDir}/rollback/app.db`,
  failedDir: `${restoreDir}/failed`,
  failed: `${restoreDir}/failed/app.db`,
  journal: `${restoreDir}/journal.json`,
});

const JournalSchema = z.strictObject({
  v: z.literal(1),
  planId: z.string(),
  state: z.enum(['STAGING', 'STAGED', 'ACTIVATING', 'ACTIVATED_UNCONFIRMED', 'CONFIRMED']),
  createdAt: z.number(),
});
export type Journal = z.infer<typeof JournalSchema>;

const temp = (p: RestorePaths) => `${p.journal}.tmp`;

export function writeJournal(files: EngineFiles, p: RestorePaths, j: Journal): void {
  files.ensureDir(p.restoreDir);
  files.writeText(temp(p), JSON.stringify(j));
  files.move(temp(p), p.journal);
}

/**
 * Replacing the journal is "delete, then rename" on Android, so a kill in between leaves only the
 * finished temp file. It is the newer of the two and is used when the journal itself is missing.
 */
export function readJournal(files: EngineFiles, p: RestorePaths): Journal | null {
  for (const path of [p.journal, temp(p)]) {
    if (!files.exists(path)) continue;
    try {
      return JournalSchema.parse(JSON.parse(files.readText(path)));
    } catch {
      // A half-written temp file means the state change never happened.
    }
  }
  return null;
}

export function clearJournal(files: EngineFiles, p: RestorePaths): void {
  files.remove(temp(p));
  files.remove(p.journal);
}

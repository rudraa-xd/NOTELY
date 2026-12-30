import fs from 'node:fs';
import { randomBytes } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Result } from '@/core/contracts';
import { createIdFactory } from '@/core/ids';
import { createPreferences } from '@/core/preferences';
import { atLocalHour, createTimeService } from '@/core/time';
import type { CryptoPort } from '@/features/backup/engine/ports';
import { createNodeFiles } from '@/features/backup/engine/testing/node-ports';
import { createHabitService } from '@/features/habits/data/habit-service';
import { createAttachmentService, type PdfOpener } from '@/features/notes/data/attachment-service';
import { createAttachmentStore } from '@/features/notes/data/attachment-store';
import {
  createFolderRepository,
  createNoteRepository,
  createTagRepository,
} from '@/features/notes/data/note-repositories';
import { createPlannerService } from '@/features/planner/data/planner-service';
import { createStatsService } from '@/features/stats/data/stats-service';
import { createTaskService } from '@/features/tasks/data/task-service';
import { createOrm, type SqlConnection } from '../client';
import type { DbKeyStore } from '../db-gate';
import type { ServiceContext } from '../service-context';
import { openMigrated } from './node-client';

/** Every service over an in-memory database and a clock the test controls. Wed 2026-03-11, 09:00. */
export function createFixture(
  conn: SqlConnection = openMigrated(),
  startDate = '2026-03-11',
  opts?: {
    crypto?: CryptoPort | null;
    attachmentsDir?: string;
    attachmentKeys?: DbKeyStore;
    pdfOpener?: PdfOpener | null;
    freeBytes?: () => number;
  },
) {
  const clock = { ms: atLocalHour(startDate, 9), nowMs: () => clock.ms };
  const time = createTimeService(clock);
  const ctx: ServiceContext = {
    conn,
    orm: createOrm(conn),
    time,
    newId: createIdFactory((n) => new Uint8Array(randomBytes(n)), clock.nowMs),
  };
  const preferences = createPreferences(conn, time);
  const habits = createHabitService(ctx);
  const ownedTmpDir = opts?.attachmentsDir ? null : fs.mkdtempSync(join(tmpdir(), 'notely-att-'));
  const attachmentsDir = opts?.attachmentsDir ?? join(ownedTmpDir!, 'attachments');
  let memAttKey: string | null = null;
  const attachmentKeys: DbKeyStore = opts?.attachmentKeys ?? {
    read: async () => memAttKey,
    write: async (hex) => void (memAttKey = hex),
    remove: async () => void (memAttKey = null),
  };
  const files = createNodeFiles({ ...(opts?.freeBytes ? { freeBytes: opts.freeBytes } : {}) });
  const attachmentStore = createAttachmentStore({
    crypto: opts?.crypto ?? null,
    files,
    keys: attachmentKeys,
    dir: attachmentsDir,
  });
  const attachments = createAttachmentService({
    ctx,
    store: attachmentStore,
    sourceFiles: files,
    pdfOpener: opts?.pdfOpener ?? null,
  });
  const notes = createNoteRepository(ctx, {
    onAttachmentsDeleted: (ids) => {
      for (const id of ids) attachmentStore.removeFiles(id);
    },
  });

  return {
    conn,
    clock,
    time,
    newId: ctx.newId,
    preferences,
    habits,
    tasks: createTaskService(ctx),
    notes,
    attachments,
    attachmentStore,
    attachmentKeys,
    attachmentsDir,
    folders: createFolderRepository(ctx),
    tags: createTagRepository(ctx),
    planner: createPlannerService(ctx),
    stats: createStatsService({ ...ctx, habits, preferences: preferences.store }),
    goTo(date: string, hour = 9) {
      clock.ms = atLocalHour(date, hour);
    },
    cleanupAttachments() {
      if (ownedTmpDir) fs.rmSync(ownedTmpDir, { recursive: true, force: true });
    },
  };
}
export type Fixture = ReturnType<typeof createFixture>;

export async function value<T, E>(r: Result<T, E> | Promise<Result<T, E>>): Promise<T> {
  const x = await r;
  if (!x.ok) throw new Error(`expected ok, got ${JSON.stringify(x.error)}`);
  return x.value;
}
export async function code<T>(r: Result<T> | Promise<Result<T>>): Promise<string> {
  const x = await r;
  return x.ok ? 'OK' : x.error.code;
}

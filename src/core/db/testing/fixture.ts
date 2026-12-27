import { randomBytes } from 'node:crypto';
import type { Result } from '@/core/contracts';
import { createIdFactory } from '@/core/ids';
import { createPreferences } from '@/core/preferences';
import { atLocalHour, createTimeService } from '@/core/time';
import { createHabitService } from '@/features/habits/data/habit-service';
import {
  createFolderRepository,
  createNoteRepository,
  createTagRepository,
} from '@/features/notes/data/note-repositories';
import { createPlannerService } from '@/features/planner/data/planner-service';
import { createStatsService } from '@/features/stats/data/stats-service';
import { createTaskService } from '@/features/tasks/data/task-service';
import { createOrm, type SqlConnection } from '../client';
import type { ServiceContext } from '../service-context';
import { openMigrated } from './node-client';

/** Every service over an in-memory database and a clock the test controls. Wed 2026-03-11, 09:00. */
export function createFixture(conn: SqlConnection = openMigrated(), startDate = '2026-03-11') {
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
  return {
    conn,
    clock,
    time,
    newId: ctx.newId,
    preferences,
    habits,
    tasks: createTaskService(ctx),
    notes: createNoteRepository(ctx),
    folders: createFolderRepository(ctx),
    tags: createTagRepository(ctx),
    planner: createPlannerService(ctx),
    stats: createStatsService({ ...ctx, habits, preferences: preferences.store }),
    goTo(date: string, hour = 9) {
      clock.ms = atLocalHour(date, hour);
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

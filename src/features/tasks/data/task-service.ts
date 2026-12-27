import { and, asc, desc, eq, isNotNull, isNull, lt, or, sql } from 'drizzle-orm';
import { z } from 'zod';
import { IdSchema, LocalDateSchema, PrioritySchema, type Task, type TaskService } from '@/core/contracts';
import { tasks } from '@/core/db/schema';
import type { ServiceContext } from '@/core/db/service-context';
import { attempt, CodedError, parse } from '@/core/result';

const TaskInputSchema = z.strictObject({
  title: z.string().trim().min(1).max(200),
  details: z.string().max(10_000).nullable().exactOptional(),
  priority: PrioritySchema.exactOptional(),
  dueDate: LocalDateSchema.nullable().exactOptional(),
});
const FilterSchema = z.strictObject({
  completed: z.boolean().exactOptional(),
  dueOn: LocalDateSchema.exactOptional(),
  dueBefore: LocalDateSchema.exactOptional(),
  priority: PrioritySchema.exactOptional(),
});

export function createTaskService({ orm, time, newId }: ServiceContext): TaskService {
  const toTask = (r: typeof tasks.$inferSelect): Task => ({ ...r, priority: r.priority as Task['priority'] });

  function find(id: string): Task {
    const row = orm
      .select()
      .from(tasks)
      .where(eq(tasks.id, parse(IdSchema, id)))
      .get();
    if (!row) throw new CodedError('NOT_FOUND');
    return toTask(row);
  }
  /** Open first, then by due date with undated last, then priority. */
  const order = [
    sql`${tasks.completedAt} IS NOT NULL`,
    sql`${tasks.dueDate} IS NULL`,
    asc(tasks.dueDate),
    desc(tasks.priority),
    asc(tasks.createdAt),
    asc(tasks.id),
  ];

  return {
    create: (input) =>
      attempt(() => {
        const i = parse(TaskInputSchema, input);
        const now = time.now();
        const id = newId();
        orm
          .insert(tasks)
          .values({
            id,
            title: i.title,
            details: i.details ?? null,
            priority: i.priority ?? 1,
            dueDate: i.dueDate ?? null,
            createdAt: now,
            updatedAt: now,
          })
          .run();
        return find(id);
      }),
    update: (id, patch) =>
      attempt(() => {
        find(id);
        const p = parse(TaskInputSchema.partial(), patch);
        orm
          .update(tasks)
          .set({ ...p, updatedAt: time.now() })
          .where(eq(tasks.id, id))
          .run();
        return find(id);
      }),
    setCompleted: (id, completed) =>
      attempt(() => {
        const existing = find(id);
        // Idempotent: completing twice must not move the original completion day.
        if ((existing.completedAt !== null) === completed) return existing;
        const now = time.now();
        orm
          .update(tasks)
          .set({
            completedAt: completed ? now : null,
            completedDate: completed ? time.today() : null,
            updatedAt: now,
          })
          .where(eq(tasks.id, id))
          .run();
        return find(id);
      }),
    delete: (id) =>
      attempt(() => {
        find(id);
        orm.delete(tasks).where(eq(tasks.id, id)).run();
      }),
    get: (id) => attempt(() => find(id)),
    list: (filter = {}) =>
      attempt(() => {
        const f = parse(FilterSchema, filter);
        return orm
          .select()
          .from(tasks)
          .where(
            and(
              f.completed === undefined
                ? undefined
                : f.completed
                  ? isNotNull(tasks.completedAt)
                  : isNull(tasks.completedAt),
              f.dueOn ? eq(tasks.dueDate, f.dueOn) : undefined,
              f.dueBefore ? lt(tasks.dueDate, f.dueBefore) : undefined,
              f.priority === undefined ? undefined : eq(tasks.priority, f.priority),
            ),
          )
          .orderBy(...order)
          .all()
          .map(toTask);
      }),
    listToday: () =>
      attempt(() => {
        const today = time.today();
        const rows = orm
          .select()
          .from(tasks)
          .where(or(eq(tasks.dueDate, today), and(lt(tasks.dueDate, today), isNull(tasks.completedAt))))
          .orderBy(...order)
          .all()
          .map(toTask);
        return {
          dueToday: rows.filter((t) => t.dueDate === today),
          overdue: rows.filter((t) => t.dueDate !== today),
        };
      }),
  };
}

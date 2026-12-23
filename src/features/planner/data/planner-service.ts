import { and, asc, eq, gte, isNull, lte, or } from 'drizzle-orm';
import { z } from 'zod';
import {
  DateRangeSchema,
  IdSchema,
  LocalDateSchema,
  WeekdayMaskSchema,
  type PlannerItem,
  type PlannerOccurrence,
  type PlannerRecurrence,
  type PlannerService,
} from '@/core/contracts';
import { plannerCompletions, plannerExceptions, plannerItems } from '@/core/db/schema';
import type { ServiceContext } from '@/core/db/service-context';
import { attempt, CodedError, parse } from '@/core/result';
import { eachDay, occursOn } from '@/core/time';

const RecurrenceSchema = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('none'), oneOffDate: LocalDateSchema }),
  z
    .strictObject({
      type: z.literal('weekly'),
      weekdays: WeekdayMaskSchema,
      intervalWeeks: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4)]),
      anchorDate: LocalDateSchema,
      endDate: LocalDateSchema.nullable(),
    })
    .refine((r) => r.endDate === null || r.endDate >= r.anchorDate),
]);
const PlannerInputSchema = z.strictObject({
  kind: z.enum(['activity', 'task']),
  title: z.string().trim().min(1).max(200),
  details: z.string().max(10_000).nullable().exactOptional(),
  startMinute: z.number().int().min(0).max(1439).nullable().exactOptional(),
  durationMinutes: z.number().int().min(1).max(1440).nullable().exactOptional(),
  recurrence: RecurrenceSchema,
});

type Row = typeof plannerItems.$inferSelect;

function toItem(r: Row): PlannerItem {
  // The table's CHECK constraint guarantees which of these columns are set for each recurrence type.
  const recurrence =
    r.recurrence === 'none'
      ? { type: 'none', oneOffDate: r.oneOffDate }
      : {
          type: 'weekly',
          weekdays: r.weekdays,
          intervalWeeks: r.intervalWeeks,
          anchorDate: r.anchorDate,
          endDate: r.endDate,
        };
  return {
    id: r.id,
    kind: r.kind,
    title: r.title,
    details: r.details,
    startMinute: r.startMinute,
    durationMinutes: r.durationMinutes,
    recurrence: recurrence as PlannerRecurrence,
    createdAt: r.createdAt,
    updatedAt: r.updatedAt,
  };
}

function recurrenceColumns(r: PlannerRecurrence) {
  return r.type === 'none'
    ? {
        recurrence: 'none' as const,
        oneOffDate: r.oneOffDate,
        weekdays: null,
        intervalWeeks: null,
        anchorDate: null,
        endDate: null,
      }
    : {
        recurrence: 'weekly' as const,
        oneOffDate: null,
        weekdays: r.weekdays,
        intervalWeeks: r.intervalWeeks,
        anchorDate: r.anchorDate,
        endDate: r.endDate,
      };
}

export function createPlannerService({ orm, time, newId }: ServiceContext): PlannerService {
  function find(id: string): PlannerItem {
    const row = orm
      .select()
      .from(plannerItems)
      .where(eq(plannerItems.id, parse(IdSchema, id)))
      .get();
    if (!row) throw new CodedError('NOT_FOUND');
    return toItem(row);
  }
  const occurrence = (
    table: typeof plannerCompletions | typeof plannerExceptions,
    id: string,
    date: string,
  ) => and(eq(table.itemId, id), eq(table.localDate, date));

  return {
    create: (input) =>
      attempt(() => {
        const i = parse(PlannerInputSchema, input);
        const now = time.now();
        const id = newId();
        orm
          .insert(plannerItems)
          .values({
            id,
            kind: i.kind,
            title: i.title,
            details: i.details ?? null,
            startMinute: i.startMinute ?? null,
            durationMinutes: i.durationMinutes ?? null,
            ...recurrenceColumns(i.recurrence),
            createdAt: now,
            updatedAt: now,
          })
          .run();
        return find(id);
      }),
    update: (id, patch) =>
      attempt(() => {
        find(id);
        const { recurrence, ...p } = parse(PlannerInputSchema.partial(), patch);
        orm
          .update(plannerItems)
          .set({ ...p, ...(recurrence ? recurrenceColumns(recurrence) : {}), updatedAt: time.now() })
          .where(eq(plannerItems.id, id))
          .run();
        return find(id);
      }),
    endRecurrence: (id, endDate) =>
      attempt(() => {
        const { recurrence } = find(id);
        parse(LocalDateSchema, endDate);
        if (recurrence.type !== 'weekly' || endDate < recurrence.anchorDate)
          throw new CodedError('VALIDATION_FAILED');
        orm.update(plannerItems).set({ endDate, updatedAt: time.now() }).where(eq(plannerItems.id, id)).run();
      }),
    delete: (id) =>
      attempt(() => {
        find(id);
        orm.delete(plannerItems).where(eq(plannerItems.id, id)).run();
      }),
    skipOccurrence: (id, date, skipped) =>
      attempt(() => {
        const item = find(id);
        parse(LocalDateSchema, date);
        if (!skipped) {
          orm
            .delete(plannerExceptions)
            .where(occurrence(plannerExceptions, id, date))
            .run();
          return;
        }
        if (!occursOn(item.recurrence, date)) throw new CodedError('VALIDATION_FAILED');
        // A completed occurrence is history; it has to be un-completed before it can be skipped.
        if (
          orm
            .select()
            .from(plannerCompletions)
            .where(occurrence(plannerCompletions, id, date))
            .get()
        )
          throw new CodedError('CONFLICT');
        orm.insert(plannerExceptions).values({ itemId: id, localDate: date }).onConflictDoNothing().run();
      }),
    setOccurrenceCompleted: (id, date, completed) =>
      attempt(() => {
        const item = find(id);
        parse(LocalDateSchema, date);
        if (!completed) {
          orm
            .delete(plannerCompletions)
            .where(occurrence(plannerCompletions, id, date))
            .run();
          return;
        }
        const skipped = orm
          .select()
          .from(plannerExceptions)
          .where(occurrence(plannerExceptions, id, date))
          .get();
        if (skipped || !occursOn(item.recurrence, date)) throw new CodedError('VALIDATION_FAILED');
        orm
          .insert(plannerCompletions)
          .values({ itemId: id, localDate: date, completedAt: time.now() })
          .onConflictDoNothing()
          .run();
      }),
    getRange: (from, to) =>
      attempt(() => {
        parse(DateRangeSchema, { from, to });
        const inRange = (t: typeof plannerCompletions | typeof plannerExceptions) =>
          and(gte(t.localDate, from), lte(t.localDate, to));
        const completions = orm.select().from(plannerCompletions).where(inRange(plannerCompletions)).all();
        const exceptions = orm.select().from(plannerExceptions).where(inRange(plannerExceptions)).all();
        const done = new Set(completions.map((c) => `${c.itemId} ${c.localDate}`));
        const skipped = new Set(exceptions.map((c) => `${c.itemId} ${c.localDate}`));

        const items = new Map<string, PlannerItem>();
        for (const r of orm
          .select()
          .from(plannerItems)
          .where(
            or(
              and(gte(plannerItems.oneOffDate, from), lte(plannerItems.oneOffDate, to)),
              and(
                eq(plannerItems.recurrence, 'weekly'),
                lte(plannerItems.anchorDate, to),
                or(isNull(plannerItems.endDate), gte(plannerItems.endDate, from)),
              ),
            ),
          )
          .orderBy(asc(plannerItems.createdAt), asc(plannerItems.id))
          .all())
          items.set(r.id, toItem(r));

        const out: PlannerOccurrence[] = [];
        const days = eachDay(from, to);
        for (const item of items.values())
          for (const date of days) {
            const k = `${item.id} ${date}`;
            if (occursOn(item.recurrence, date) && !skipped.has(k))
              out.push({ item, date, completed: done.delete(k) });
          }
        // Completions left over belong to a schedule that was edited later. They still happened.
        for (const c of completions)
          if (done.has(`${c.itemId} ${c.localDate}`))
            out.push({ item: items.get(c.itemId) ?? find(c.itemId), date: c.localDate, completed: true });

        const minute = (o: PlannerOccurrence) => o.item.startMinute ?? -1;
        return out.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : minute(a) - minute(b)));
      }),
  };
}

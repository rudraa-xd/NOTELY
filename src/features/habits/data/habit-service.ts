import { and, asc, eq, gt, gte, inArray, lte, sql } from 'drizzle-orm';
import { z } from 'zod';
import {
  DateRangeSchema,
  IdSchema,
  LocalDateSchema,
  WeekdayMaskSchema,
  type Habit,
  type HabitScheduleVersion,
  type HabitService,
  type LocalDate,
} from '@/core/contracts';
import { transaction } from '@/core/db/client';
import { habitCheckins, habits, habitScheduleVersions } from '@/core/db/schema';
import type { ServiceContext } from '@/core/db/service-context';
import { attempt, CodedError, parse } from '@/core/result';
import { computeStreaks, type HabitDayState } from '@/core/streaks';
import { eachDay, weekdayIndex } from '@/core/time';

const name = z.string().trim().min(1).max(80);
const description = z.string().max(2_000).nullable().exactOptional();
const HabitInputSchema = z.strictObject({
  name,
  description,
  weekdays: WeekdayMaskSchema,
  startDate: LocalDateSchema.exactOptional(),
});
const HabitPatchSchema = z.strictObject({ name: name.exactOptional(), description });

/** `versions` must be ascending by effectiveFrom. */
function scheduledOn(
  h: Habit,
  versions: readonly HabitScheduleVersion[],
  d: LocalDate,
  weekday: number,
): boolean {
  if (d < h.startDate || (h.archivedOn !== null && d >= h.archivedOn)) return false;
  const inForce = versions.findLast((v) => v.effectiveFrom <= d);
  return inForce !== undefined && (inForce.weekdays & (1 << weekday)) !== 0;
}

export function createHabitService({ conn, orm, time, newId }: ServiceContext): HabitService {
  function find(id: string): Habit {
    const row = orm
      .select()
      .from(habits)
      .where(eq(habits.id, parse(IdSchema, id)))
      .get();
    if (!row) throw new CodedError('NOT_FOUND');
    return row;
  }

  function groupBy<T extends { habitId: string }>(rows: readonly T[]): Map<string, T[]> {
    const m = new Map<string, T[]>();
    for (const r of rows) {
      const list = m.get(r.habitId);
      if (list) list.push(r);
      else m.set(r.habitId, [r]);
    }
    return m;
  }

  let calendar: { date: LocalDate; weekday: number }[] = [];
  /** Covers at least first..to. Kept between calls because date arithmetic dominates long histories. */
  function calendarFor(first: LocalDate, to: LocalDate) {
    const known = calendar[0]?.date;
    const last = calendar.at(-1)?.date;
    if (known === undefined || last === undefined || first < known || to > last)
      calendar = eachDay(
        known !== undefined && known < first ? known : first,
        last !== undefined && last > to ? last : to,
      ).map((date) => ({ date, weekday: weekdayIndex(date) }));
    return calendar;
  }

  function loadDays(
    list: readonly Habit[],
    from: LocalDate | null,
    to: LocalDate,
  ): Map<string, HabitDayState[]> {
    const ids = list.map((h) => h.id);
    if (!ids.length) return new Map();
    const versions = groupBy(
      orm
        .select()
        .from(habitScheduleVersions)
        .where(inArray(habitScheduleVersions.habitId, ids))
        .orderBy(asc(habitScheduleVersions.effectiveFrom))
        .all(),
    );
    // One packed row per habit: years of check-ins are slow to carry out of SQLite row by row.
    const checkins = new Map(
      orm
        .select({
          habitId: habitCheckins.habitId,
          dates: sql<string>`group_concat(${habitCheckins.localDate})`,
        })
        .from(habitCheckins)
        .where(
          and(
            inArray(habitCheckins.habitId, ids),
            from ? gte(habitCheckins.localDate, from) : undefined,
            lte(habitCheckins.localDate, to),
          ),
        )
        .groupBy(habitCheckins.habitId)
        .all()
        .map((r) => [r.habitId, r.dates.split(',')]),
    );
    const first = from ?? list.reduce((min, h) => (h.startDate < min ? h.startDate : min), to);
    const days = calendarFor(first, to);
    return new Map(
      list.map((h) => {
        const checked = new Set(checkins.get(h.id));
        const v = versions.get(h.id) ?? [];
        const start = from ?? h.startDate;
        const states = days
          .filter((d) => d.date >= start && d.date <= to)
          .map(({ date, weekday }) => ({
            date,
            scheduled: scheduledOn(h, v, date, weekday),
            checked: checked.has(date),
          }));
        return [h.id, states];
      }),
    );
  }

  return {
    create: (input) =>
      attempt(() => {
        const i = parse(HabitInputSchema, input);
        const now = time.now();
        const id = newId();
        const startDate = i.startDate ?? time.today();
        transaction(conn, () => {
          orm
            .insert(habits)
            .values({
              id,
              name: i.name,
              description: i.description ?? null,
              startDate,
              createdAt: now,
              updatedAt: now,
            })
            .run();
          orm
            .insert(habitScheduleVersions)
            .values({ habitId: id, effectiveFrom: startDate, weekdays: i.weekdays })
            .run();
        });
        return find(id);
      }),
    update: (id, patch) =>
      attempt(() => {
        find(id);
        const p = parse(HabitPatchSchema, patch);
        orm
          .update(habits)
          .set({ ...p, updatedAt: time.now() })
          .where(eq(habits.id, id))
          .run();
        return find(id);
      }),
    changeSchedule: (id, weekdays, effectiveFrom) =>
      attempt(() => {
        const h = find(id);
        parse(WeekdayMaskSchema, weekdays);
        parse(LocalDateSchema, effectiveFrom);
        // A change can only apply from today on; what was expected on past days is history.
        if (effectiveFrom < time.today() || effectiveFrom < h.startDate)
          throw new CodedError('VALIDATION_FAILED');
        transaction(conn, () => {
          orm
            .delete(habitScheduleVersions)
            .where(
              and(
                eq(habitScheduleVersions.habitId, id),
                gt(habitScheduleVersions.effectiveFrom, effectiveFrom),
              ),
            )
            .run();
          orm
            .insert(habitScheduleVersions)
            .values({ habitId: id, effectiveFrom, weekdays })
            .onConflictDoUpdate({
              target: [habitScheduleVersions.habitId, habitScheduleVersions.effectiveFrom],
              set: { weekdays },
            })
            .run();
          orm.update(habits).set({ updatedAt: time.now() }).where(eq(habits.id, id)).run();
        });
      }),
    setArchived: (id, archived) =>
      attempt(() => {
        const h = find(id);
        if ((h.archivedOn !== null) === archived) return h;
        orm
          .update(habits)
          .set({ archivedOn: archived ? time.today() : null, updatedAt: time.now() })
          .where(eq(habits.id, id))
          .run();
        return find(id);
      }),
    deleteWithHistory: (id) =>
      attempt(() => {
        find(id);
        orm.delete(habits).where(eq(habits.id, id)).run();
      }),
    setCheckin: (id, date, checked) =>
      attempt(() => {
        const h = find(id);
        parse(LocalDateSchema, date);
        if (!checked) {
          orm
            .delete(habitCheckins)
            .where(and(eq(habitCheckins.habitId, id), eq(habitCheckins.localDate, date)))
            .run();
          return;
        }
        if (date > time.today() || date < h.startDate || (h.archivedOn !== null && date >= h.archivedOn))
          throw new CodedError('VALIDATION_FAILED');
        orm
          .insert(habitCheckins)
          .values({ habitId: id, localDate: date, checkedAt: time.now() })
          .onConflictDoNothing()
          .run();
      }),
    listForDate: (date, opts) =>
      attempt(() => {
        parse(LocalDateSchema, date);
        const today = time.today();
        const list = orm
          .select()
          .from(habits)
          .orderBy(asc(habits.createdAt), asc(habits.id))
          .all()
          .filter((h) => opts?.includeArchived || h.archivedOn === null || date < h.archivedOn);
        const history = loadDays(list, null, today > date ? today : date);
        return list.map((habit) => {
          const days = history.get(habit.id) ?? [];
          const day = days.find((d) => d.date === date);
          return {
            habit,
            scheduled: day?.scheduled ?? false,
            checked: day?.checked ?? false,
            currentStreak: computeStreaks(days, today).current,
          };
        });
      }),
    getHistory: (id, range) =>
      attempt(() => {
        const h = find(id);
        const { from, to } = parse(DateRangeSchema, range);
        return loadDays([h], from, to).get(id) ?? [];
      }),
  };
}

import { and, asc, count, gte, lte } from 'drizzle-orm';
import {
  DateRangeSchema,
  IdSchema,
  LocalDateSchema,
  type Consistency,
  type HabitService,
  type LocalDate,
  type PreferenceStore,
  type Result,
  type StatsService,
} from '@/core/contracts';
import { habitCheckins, habits as habitsTable, plannerCompletions, tasks } from '@/core/db/schema';
import type { ServiceContext } from '@/core/db/service-context';
import { attempt, CodedError, parse } from '@/core/result';
import { computeStreaks } from '@/core/streaks';
import { addDays, eachDay, monthEnd, monthStart, startOfWeek } from '@/core/time';

interface StatsDeps extends Pick<ServiceContext, 'orm' | 'time'> {
  habits: Pick<HabitService, 'getHistory'>;
  preferences: Pick<PreferenceStore, 'get'>;
}

function unwrap<T>(r: Result<T>): T {
  if (!r.ok) throw new CodedError(r.error.code, r.error.cause);
  return r.value;
}
const ratio = (scheduled: number, done: number): Consistency => ({
  scheduled,
  done,
  ratio: scheduled === 0 ? null : done / scheduled,
});

/** Everything here is derived from stored records on demand; no statistic is ever persisted. */
export function createStatsService({ orm, time, habits, preferences }: StatsDeps): StatsService {
  const allHabits = () =>
    orm
      .select({ id: habitsTable.id, startDate: habitsTable.startDate })
      .from(habitsTable)
      .orderBy(asc(habitsTable.createdAt), asc(habitsTable.id))
      .all();

  async function scheduledDays(from: LocalDate, to: LocalDate, habitId?: string) {
    const end = to < time.today() ? to : time.today();
    if (from > end) return [];
    const ids = habitId ? [parse(IdSchema, habitId)] : allHabits().map((h) => h.id);
    const days = await Promise.all(
      ids.map(async (id) => unwrap(await habits.getHistory(id, { from, to: end }))),
    );
    return days.flat().filter((d) => d.scheduled);
  }

  return {
    dailyCompletion: (range) =>
      attempt(() => {
        const { from, to } = parse(DateRangeSchema, range);
        const byDay = (rows: { date: string | null; n: number }[]) => new Map(rows.map((r) => [r.date, r.n]));
        const t = byDay(
          orm
            .select({ date: tasks.completedDate, n: count() })
            .from(tasks)
            .where(and(gte(tasks.completedDate, from), lte(tasks.completedDate, to)))
            .groupBy(tasks.completedDate)
            .all(),
        );
        const p = byDay(
          orm
            .select({ date: plannerCompletions.localDate, n: count() })
            .from(plannerCompletions)
            .where(and(gte(plannerCompletions.localDate, from), lte(plannerCompletions.localDate, to)))
            .groupBy(plannerCompletions.localDate)
            .all(),
        );
        const h = byDay(
          orm
            .select({ date: habitCheckins.localDate, n: count() })
            .from(habitCheckins)
            .where(and(gte(habitCheckins.localDate, from), lte(habitCheckins.localDate, to)))
            .groupBy(habitCheckins.localDate)
            .all(),
        );
        return eachDay(from, to).map((date) => ({
          date,
          tasks: t.get(date) ?? 0,
          planner: p.get(date) ?? 0,
          habits: h.get(date) ?? 0,
        }));
      }),
    habitConsistency: (range, by, habitId) =>
      attempt(async () => {
        const { from, to } = parse(DateRangeSchema, range);
        const weekStart = unwrap(await preferences.get('week.startDay'));
        const days = await scheduledDays(from, to, habitId);
        const out = [];
        for (let cursor = from; cursor <= to;) {
          const start = by === 'week' ? startOfWeek(cursor, weekStart) : monthStart(cursor);
          const end = by === 'week' ? addDays(start, 6) : monthEnd(cursor);
          const inBucket = days.filter((d) => d.date >= start && d.date <= end);
          out.push({
            bucket: { start, end },
            ...ratio(inBucket.length, inBucket.filter((d) => d.checked).length),
          });
          cursor = addDays(end, 1);
        }
        return out;
      }),
    habitStreaks: () =>
      attempt(async () => {
        const today = time.today();
        return Promise.all(
          allHabits().map(async (habit) => {
            const days =
              habit.startDate > today
                ? []
                : unwrap(await habits.getHistory(habit.id, { from: habit.startDate, to: today }));
            return { habitId: habit.id, ...computeStreaks(days, today) };
          }),
        );
      }),
    weeklyProgress: (weekOf) =>
      attempt(async () => {
        parse(LocalDateSchema, weekOf);
        const start = startOfWeek(weekOf, unwrap(await preferences.get('week.startDay')));
        const days = await scheduledDays(start, addDays(start, 6));
        return ratio(days.length, days.filter((d) => d.checked).length);
      }),
  };
}

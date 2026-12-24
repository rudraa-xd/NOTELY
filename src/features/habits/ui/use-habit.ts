import type { Habit } from '@/core/contracts';
import { useQuery, useServices, useToday } from '@/core/services';
import { addDays, weekdayIndex } from '@/core/time';

/** A habit and the schedule in force from today on, read from the coming seven days. */
export function useHabit(id: string | undefined) {
  const { habits } = useServices();
  const today = useToday();
  return useQuery<{ habit: Habit; currentStreak: number; weekdays: number } | null>(async () => {
    if (!id) return { ok: true, value: null };
    const all = await habits.listForDate(today, { includeArchived: true });
    if (!all.ok) return all;
    const day = all.value.find((d) => d.habit.id === id);
    if (!day) return { ok: false, error: { code: 'NOT_FOUND', message: '' } };
    const { habit } = day;
    // An archived habit has no coming days, and one starting later has none yet.
    const last = habit.archivedOn ? addDays(habit.archivedOn, -1) : null;
    const from = last ? addDays(last, -6) : habit.startDate > today ? habit.startDate : today;
    const week = await habits.getHistory(id, { from, to: addDays(from, 6) });
    if (!week.ok) return week;
    const weekdays = week.value.reduce((m, d) => (d.scheduled ? m | (1 << weekdayIndex(d.date)) : m), 0);
    return { ok: true, value: { habit, currentStreak: day.currentStreak, weekdays } };
  }, [id, today]);
}

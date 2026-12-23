import type { LocalDate } from '@/core/contracts';

export interface HabitDayState {
  date: LocalDate;
  scheduled: boolean;
  checked: boolean;
}

/** SCHEMA.md section 4. `days` is ascending and ends today; an unchecked today does not break a streak. */
export function computeStreaks(
  days: readonly HabitDayState[],
  today: LocalDate,
): { current: number; longest: number } {
  let run = 0;
  let longest = 0;
  for (const d of days) {
    if (!d.scheduled || d.date > today) continue;
    if (d.checked) longest = Math.max(longest, ++run);
    else if (d.date !== today) run = 0;
  }
  return { current: run, longest };
}

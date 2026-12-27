// Each function has its own entry point: Metro does not tree-shake, so 'date-fns' would bundle all of it.
import { addDays as addCalendarDays } from 'date-fns/addDays';
import { addMonths } from 'date-fns/addMonths';
import { differenceInCalendarDays } from 'date-fns/differenceInCalendarDays';
import { endOfMonth } from 'date-fns/endOfMonth';
import { format } from 'date-fns/format';
import { parse as parseDate } from 'date-fns/parse';
import type { EpochMs, LocalDate, PlannerRecurrence, TimeService, WeekStart } from '@/core/contracts';

export interface Clock {
  nowMs(): EpochMs;
}
export const systemClock: Clock = { nowMs: () => Date.now() };

/** Noon keeps calendar math away from DST gaps, which occur around midnight in some zones. */
const toDate = (d: LocalDate): Date => {
  const [y, m, day] = d.split('-').map(Number) as [number, number, number];
  const date = new Date(2000, 0, 1, 12);
  date.setFullYear(y, m - 1, day);
  return date;
};
const pad = (n: number, width: number) => String(n).padStart(width, '0');
/** By hand because history queries call it thousands of times and `format` is slow on Hermes. */
const fromDate = (d: Date): LocalDate =>
  `${pad(d.getFullYear(), 4)}-${pad(d.getMonth() + 1, 2)}-${pad(d.getDate(), 2)}`;

const START_INDEX: Record<WeekStart, number> = { mon: 0, sat: 5, sun: 6 };

/** Monday = 0 … Sunday = 6, matching the bit order of WeekdayMask. */
export const weekdayIndex = (d: LocalDate): number => (toDate(d).getDay() + 6) % 7;
export const addDays = (d: LocalDate, n: number): LocalDate => fromDate(addCalendarDays(toDate(d), n));
export const daysBetween = (a: LocalDate, b: LocalDate): number =>
  differenceInCalendarDays(toDate(b), toDate(a));
export const startOfWeek = (d: LocalDate, start: WeekStart): LocalDate =>
  addDays(d, -((weekdayIndex(d) - START_INDEX[start] + 7) % 7));
export const monthStart = (d: LocalDate): LocalDate => `${d.slice(0, 7)}-01`;
export const monthEnd = (d: LocalDate): LocalDate => fromDate(endOfMonth(toDate(d)));
export const addMonthsToDate = (d: LocalDate, n: number): LocalDate => fromDate(addMonths(toDate(d), n));
export const isScheduled = (mask: number, d: LocalDate): boolean => (mask & (1 << weekdayIndex(d))) !== 0;

export function eachDay(from: LocalDate, to: LocalDate): LocalDate[] {
  const out: LocalDate[] = [];
  const cursor = toDate(from);
  for (let d = from; d <= to; d = fromDate(cursor)) {
    out.push(d);
    cursor.setDate(cursor.getDate() + 1);
  }
  return out;
}

/** Interval counting always uses ISO Monday weeks, whatever the display week start is (DATABASE.md). */
export function occursOn(rule: PlannerRecurrence, d: LocalDate): boolean {
  if (rule.type === 'none') return rule.oneOffDate === d;
  if (d < rule.anchorDate || (rule.endDate !== null && d > rule.endDate)) return false;
  if (!isScheduled(rule.weekdays, d)) return false;
  const weeks = daysBetween(startOfWeek(rule.anchorDate, 'mon'), startOfWeek(d, 'mon')) / 7;
  return weeks % rule.intervalWeeks === 0;
}

export const toLocalDate = (t: EpochMs): LocalDate => fromDate(new Date(t));

/** Local wall-clock hour on a calendar day, as an instant. */
export function atLocalHour(d: LocalDate, hour: number): EpochMs {
  const x = toDate(d);
  x.setHours(hour, 0, 0, 0);
  return x.getTime();
}
/** Same local time of day, n calendar days or months later (so DST does not shift it). */
export const addDaysToInstant = (t: EpochMs, n: number): EpochMs => addCalendarDays(t, n).getTime();
export const addMonthsToInstant = (t: EpochMs, n: number): EpochMs => addMonths(t, n).getTime();

export const formatLocalDate = (d: LocalDate, pattern: string): string => format(toDate(d), pattern);
export const formatInstant = (t: EpochMs, pattern: string): string => format(new Date(t), pattern);
export const formatMinuteOfDay = (m: number): string =>
  `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;

/** Accepts only a real calendar date written YYYY-MM-DD. */
export function parseLocalDate(s: string): LocalDate | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
  const d = parseDate(s, 'yyyy-MM-dd', new Date(2000, 0, 1, 12));
  return Number.isNaN(d.getTime()) ? null : fromDate(d) === s ? s : null;
}

export function createTimeService(clock: Clock = systemClock): TimeService {
  return {
    now: () => clock.nowMs(),
    today: () => toLocalDate(clock.nowMs()),
    toLocalDate,
    addDays,
    startOfWeek,
    weekDates: (d, start) => {
      const first = startOfWeek(d, start);
      return Array.from({ length: 7 }, (_, i) => addDays(first, i));
    },
    isScheduled,
    occursOn,
  };
}

import type { PlannerRecurrence } from '@/core/contracts';
import {
  addDays,
  addDaysToInstant,
  addMonthsToInstant,
  atLocalHour,
  createTimeService,
  daysBetween,
  eachDay,
  formatMinuteOfDay,
  isScheduled,
  monthEnd,
  occursOn,
  parseLocalDate,
  startOfWeek,
  toLocalDate,
  weekdayIndex,
} from '..';

const weekly = (over: Partial<Extract<PlannerRecurrence, { type: 'weekly' }>> = {}): PlannerRecurrence => ({
  type: 'weekly',
  weekdays: 1,
  intervalWeeks: 1,
  anchorDate: '2026-01-05',
  endDate: null,
  ...over,
});

test('calendar math crosses month, year, leap and DST boundaries', () => {
  expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
  expect(addDays('2028-02-28', 1)).toBe('2028-02-29');
  expect(addDays('2026-03-07', 2)).toBe('2026-03-09'); // US spring forward
  expect(addDays('2026-11-02', -2)).toBe('2026-10-31'); // US fall back
  expect(daysBetween('2026-03-01', '2026-04-01')).toBe(31);
  expect(daysBetween('2026-01-01', '2027-01-01')).toBe(365);
  expect(eachDay('2026-02-27', '2026-03-02')).toEqual([
    '2026-02-27',
    '2026-02-28',
    '2026-03-01',
    '2026-03-02',
  ]);
  expect(monthEnd('2026-02-10')).toBe('2026-02-28');
});

test('every day of 400 days follows the previous one', () => {
  const days = eachDay('2026-01-01', '2027-02-04');
  expect(days).toHaveLength(400);
  expect(new Set(days).size).toBe(400);
  days.forEach((d, i) => expect(weekdayIndex(d)).toBe((3 + i) % 7)); // 2026-01-01 is a Thursday
});

test('week start preference', () => {
  expect(startOfWeek('2026-03-11', 'mon')).toBe('2026-03-09');
  expect(startOfWeek('2026-03-11', 'sun')).toBe('2026-03-08');
  expect(startOfWeek('2026-03-11', 'sat')).toBe('2026-03-07');
  expect(startOfWeek('2026-03-08', 'sun')).toBe('2026-03-08');
  expect(startOfWeek('2027-01-01', 'mon')).toBe('2026-12-28');
  const t = createTimeService({ nowMs: () => atLocalHour('2026-03-11', 23) });
  expect(t.today()).toBe('2026-03-11');
  expect(t.weekDates(t.today(), 'mon')).toHaveLength(7);
});

test('weekday mask is Monday = bit 0 … Sunday = bit 6', () => {
  expect(isScheduled(1, '2026-03-09')).toBe(true);
  expect(isScheduled(64, '2026-03-15')).toBe(true);
  expect(isScheduled(64, '2026-03-14')).toBe(false);
});

test('one-off and weekly occurrence rules', () => {
  expect(occursOn({ type: 'none', oneOffDate: '2026-03-11' }, '2026-03-11')).toBe(true);
  expect(occursOn({ type: 'none', oneOffDate: '2026-03-11' }, '2026-03-12')).toBe(false);
  expect(occursOn(weekly(), '2026-01-12')).toBe(true);
  expect(occursOn(weekly(), '2025-12-29')).toBe(false);
  expect(occursOn(weekly({ endDate: '2026-01-12' }), '2026-01-12')).toBe(true);
  expect(occursOn(weekly({ endDate: '2026-01-12' }), '2026-01-19')).toBe(false);
});

test.each([1, 2, 3, 4] as const)('interval of %i weeks holds across DST and year change', (intervalWeeks) => {
  // Anchor midweek: the interval counts ISO weeks, so Monday of the anchor's own week is before the anchor.
  const rule = weekly({ intervalWeeks, weekdays: 0b1000001, anchorDate: '2026-01-07' });
  const hits = eachDay('2026-01-01', '2027-03-31').filter((d) => occursOn(rule, d));
  expect(hits[0]).toBe('2026-01-11');
  const sundays = hits.filter((d) => weekdayIndex(d) === 6);
  sundays.slice(1).forEach((d, i) => expect(daysBetween(sundays[i] as string, d)).toBe(7 * intervalWeeks));
});

test('instants keep local wall-clock time across DST and clamp month ends', () => {
  const at = atLocalHour('2026-03-01', 10);
  expect(addDaysToInstant(at, 14)).toBe(atLocalHour('2026-03-15', 10));
  expect(toLocalDate(addMonthsToInstant(atLocalHour('2026-01-31', 10), 1))).toBe('2026-02-28');
});

test('date text parsing accepts only real dates', () => {
  expect(parseLocalDate('2026-02-28')).toBe('2026-02-28');
  for (const bad of ['2026-02-30', '2026-2-3', '', 'tomorrow', '2026-13-01'])
    expect(parseLocalDate(bad)).toBeNull();
  expect(formatMinuteOfDay(545)).toBe('09:05');
});

import { code, createFixture, value } from '@/core/db/testing/fixture';
import { addDays } from '@/core/time';

const DAILY = 127;
const MON_WED_FRI = 0b0010101;

test('create stores the first schedule version', async () => {
  const f = createFixture();
  const h = await value(f.habits.create({ name: 'Read', weekdays: DAILY }));
  expect(h.startDate).toBe('2026-03-11');
  expect(f.conn.all('SELECT * FROM habit_schedule_versions')).toEqual([
    { habit_id: h.id, effective_from: '2026-03-11', weekdays: 127 },
  ]);
  expect(await code(f.habits.create({ name: 'x', weekdays: 0 }))).toBe('VALIDATION_FAILED');
  expect((await value(f.habits.update(h.id, { name: 'Read more' }))).name).toBe('Read more');
});

test('check-in is idempotent, undoable and bounded', async () => {
  const f = createFixture();
  const h = await value(f.habits.create({ name: 'Read', weekdays: DAILY }));
  await value(f.habits.setCheckin(h.id, '2026-03-11', true));
  await value(f.habits.setCheckin(h.id, '2026-03-11', true));
  expect(f.conn.all('SELECT local_date FROM habit_checkins')).toEqual([{ local_date: '2026-03-11' }]);
  expect(await code(f.habits.setCheckin(h.id, '2026-03-12', true))).toBe('VALIDATION_FAILED');
  expect(await code(f.habits.setCheckin(h.id, '2026-03-10', true))).toBe('VALIDATION_FAILED');
  await value(f.habits.setCheckin(h.id, '2026-03-11', false));
  expect(f.conn.all('SELECT * FROM habit_checkins')).toEqual([]);
});

test('streak skips unscheduled days, forgives today, and breaks on a miss', async () => {
  const f = createFixture();
  f.goTo('2026-03-02');
  const h = await value(f.habits.create({ name: 'Gym', weekdays: MON_WED_FRI }));
  const streak = async () => (await value(f.habits.listForDate(f.time.today())))[0]?.currentStreak;
  for (const d of ['2026-03-02', '2026-03-04', '2026-03-06']) {
    f.goTo(d);
    await value(f.habits.setCheckin(h.id, d, true));
  }
  expect(await streak()).toBe(3);
  f.goTo('2026-03-08');
  expect(await streak()).toBe(3);
  f.goTo('2026-03-09'); // scheduled, not done yet
  expect(await streak()).toBe(3);
  f.goTo('2026-03-10'); // Monday was missed
  expect(await streak()).toBe(0);
});

test('changing the schedule never rewrites what past days expected', async () => {
  const f = createFixture();
  f.goTo('2026-03-02');
  const h = await value(f.habits.create({ name: 'Gym', weekdays: DAILY }));
  const range = { from: '2026-03-02', to: '2026-03-08' };
  f.goTo('2026-03-09');
  const before = await value(f.habits.getHistory(h.id, range));
  expect(await code(f.habits.changeSchedule(h.id, 1, '2026-03-05'))).toBe('VALIDATION_FAILED');
  await value(f.habits.changeSchedule(h.id, MON_WED_FRI, '2026-03-20'));
  await value(f.habits.changeSchedule(h.id, 1, '2026-03-09'));
  await value(f.habits.changeSchedule(h.id, 2, '2026-03-09')); // same-day correction
  expect(await value(f.habits.getHistory(h.id, range))).toEqual(before);
  const after = await value(f.habits.getHistory(h.id, { from: '2026-03-09', to: '2026-03-22' }));
  expect(after.filter((d) => d.scheduled).map((d) => d.date)).toEqual(['2026-03-10', '2026-03-17']);
});

test('week, month and year rollover change no stored data', async () => {
  const f = createFixture();
  f.goTo('2026-12-20');
  const h = await value(f.habits.create({ name: 'Walk', weekdays: DAILY }));
  for (let d = '2026-12-20'; d <= '2027-01-03'; d = addDays(d, 1)) {
    f.goTo(d);
    await value(f.habits.setCheckin(h.id, d, true));
  }
  const dump = () => f.conn.all('SELECT * FROM habit_checkins ORDER BY local_date');
  const before = dump();
  f.goTo('2027-02-01');
  await value(f.habits.listForDate('2027-02-01'));
  await value(f.stats.weeklyProgress('2027-02-01'));
  expect(dump()).toEqual(before);
  expect(before).toHaveLength(15);
});

test('archive keeps history and stops expectations; delete erases both', async () => {
  const f = createFixture();
  const h = await value(f.habits.create({ name: 'Read', weekdays: DAILY }));
  await value(f.habits.setCheckin(h.id, '2026-03-11', true));
  f.goTo('2026-03-13');
  await value(f.habits.setArchived(h.id, true));
  expect(await value(f.habits.listForDate('2026-03-13'))).toEqual([]);
  expect(await value(f.habits.listForDate('2026-03-13', { includeArchived: true }))).toHaveLength(1);
  expect(await code(f.habits.setCheckin(h.id, '2026-03-13', true))).toBe('VALIDATION_FAILED');
  const days = await value(f.habits.getHistory(h.id, { from: '2026-03-11', to: '2026-03-14' }));
  expect(days.map((d) => [d.scheduled, d.checked])).toEqual([
    [true, true],
    [true, false],
    [false, false],
    [false, false],
  ]);
  expect((await value(f.habits.setArchived(h.id, false))).archivedOn).toBeNull();
  await value(f.habits.deleteWithHistory(h.id));
  for (const t of ['habits', 'habit_checkins', 'habit_schedule_versions', 'habit_archive_periods'])
    expect(f.conn.all(`SELECT * FROM ${t}`)).toEqual([]);
});

/** Daily habit from Monday 2 March; done on the 2nd and 3rd, missed on the 4th, archived 5th to 9th. */
async function archivedForAWhile() {
  const f = createFixture();
  f.goTo('2026-03-02');
  const h = await value(f.habits.create({ name: 'Read', weekdays: DAILY }));
  await value(f.habits.setCheckin(h.id, '2026-03-02', true));
  f.goTo('2026-03-03');
  await value(f.habits.setCheckin(h.id, '2026-03-03', true));
  f.goTo('2026-03-05');
  const before = await value(f.habits.getHistory(h.id, { from: '2026-03-02', to: '2026-03-04' }));
  await value(f.habits.setArchived(h.id, true));
  f.goTo('2026-03-10');
  await value(f.habits.setArchived(h.id, false));
  return { f, h, before };
}
const scheduledDates = (days: { date: string; scheduled: boolean }[]) =>
  days.filter((d) => d.scheduled).map((d) => d.date);

test('days spent archived stay out of the history after the habit is brought back', async () => {
  const { f, h, before } = await archivedForAWhile();
  expect(before.map((d) => [d.scheduled, d.checked])).toEqual([
    [true, true],
    [true, true],
    [true, false],
  ]);
  expect(await value(f.habits.getHistory(h.id, { from: '2026-03-02', to: '2026-03-04' }))).toEqual(before);

  f.goTo('2026-03-12');
  const after = await value(f.habits.getHistory(h.id, { from: '2026-03-05', to: '2026-03-12' }));
  expect(scheduledDates(after)).toEqual(['2026-03-10', '2026-03-11', '2026-03-12']);
  expect(after.filter((d) => d.archived).map((d) => d.date)).toEqual([
    '2026-03-05',
    '2026-03-06',
    '2026-03-07',
    '2026-03-08',
    '2026-03-09',
  ]);
  expect(await code(f.habits.setCheckin(h.id, '2026-03-07', true))).toBe('VALIDATION_FAILED');
  expect(await value(f.habits.listForDate('2026-03-07'))).toEqual([]);
  expect(await value(f.habits.listForDate('2026-03-07', { includeArchived: true }))).toMatchObject([
    { archived: true, scheduled: false },
  ]);
  expect(await value(f.habits.listForDate('2026-03-10'))).toMatchObject([
    { archived: false, scheduled: true },
  ]);
});

test('streaks and consistency pass over an archive period', async () => {
  const f = createFixture();
  f.goTo('2026-03-02');
  const h = await value(f.habits.create({ name: 'Read', weekdays: DAILY }));
  await value(f.habits.setCheckin(h.id, '2026-03-02', true));
  f.goTo('2026-03-03');
  await value(f.habits.setArchived(h.id, true));
  f.goTo('2026-03-08');
  await value(f.habits.setArchived(h.id, false));
  await value(f.habits.setCheckin(h.id, '2026-03-08', true));
  expect(await value(f.stats.habitStreaks())).toEqual([{ habitId: h.id, current: 2, longest: 2 }]);
  expect(await value(f.stats.weeklyProgress('2026-03-08'))).toEqual({ scheduled: 2, done: 2, ratio: 1 });
});

test('several archive periods are all kept, and a same-day change of mind leaves no trace', async () => {
  const f = createFixture();
  f.goTo('2026-03-02');
  const h = await value(f.habits.create({ name: 'Read', weekdays: DAILY }));
  const archive = async (date: string, on: boolean) => {
    f.goTo(date);
    await value(f.habits.setArchived(h.id, on));
  };
  await archive('2026-03-03', true);
  await archive('2026-03-03', false);
  expect(f.conn.all('SELECT * FROM habit_archive_periods')).toEqual([]);
  await archive('2026-03-04', true);
  await archive('2026-03-06', false);
  await archive('2026-03-06', true);
  await archive('2026-03-08', false);
  await archive('2026-03-10', true);
  const days = await value(f.habits.getHistory(h.id, { from: '2026-03-02', to: '2026-03-12' }));
  expect(scheduledDates(days)).toEqual(['2026-03-02', '2026-03-03', '2026-03-08', '2026-03-09']);

  // The clock went back, for example after a flight. The longer period wins.
  await archive('2026-03-12', false);
  await archive('2026-03-10', true);
  await archive('2026-03-11', false);
  f.goTo('2026-03-12');
  const again = await value(f.habits.getHistory(h.id, { from: '2026-03-09', to: '2026-03-12' }));
  expect(scheduledDates(again)).toEqual(['2026-03-09', '2026-03-12']);
});

test('a day already done when the habit is archived keeps counting', async () => {
  const f = createFixture();
  const h = await value(f.habits.create({ name: 'Read', weekdays: DAILY }));
  await value(f.habits.setCheckin(h.id, '2026-03-11', true));
  const state = async () => [
    await value(f.habits.getHistory(h.id, { from: '2026-03-11', to: '2026-03-11' })),
    await value(f.stats.habitStreaks()),
  ];
  const [[day], streaks] = (await state()) as [object[], object[]];
  expect(streaks).toEqual([{ habitId: h.id, current: 1, longest: 1 }]);
  await value(f.habits.setArchived(h.id, true));
  expect(await state()).toEqual([[{ ...day, archived: true }], streaks]);
  f.goTo('2026-03-15');
  await value(f.habits.setArchived(h.id, false));
  expect(await state()).toEqual([[{ ...day, archived: true }], streaks]);
});

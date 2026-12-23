import { code, createFixture, value } from '@/core/db/testing/fixture';

const weekly = (over = {}) => ({
  type: 'weekly' as const,
  weekdays: 0b0000101,
  intervalWeeks: 1 as const,
  anchorDate: '2026-03-02',
  endDate: null,
  ...over,
});

test('one-off and recurring items appear in order, untimed first', async () => {
  const { planner } = createFixture();
  await value(planner.create({ kind: 'activity', title: 'Gym', startMinute: 1080, recurrence: weekly() }));
  await value(
    planner.create({
      kind: 'task',
      title: 'Dentist',
      startMinute: 540,
      recurrence: { type: 'none', oneOffDate: '2026-03-11' },
    }),
  );
  await value(
    planner.create({ kind: 'task', title: 'Bins', recurrence: { type: 'none', oneOffDate: '2026-03-11' } }),
  );
  const r = await value(planner.getRange('2026-03-09', '2026-03-15'));
  expect(r.map((o) => `${o.date} ${o.item.title}`)).toEqual([
    '2026-03-09 Gym',
    '2026-03-11 Bins',
    '2026-03-11 Dentist',
    '2026-03-11 Gym',
  ]);
});

test('complete, un-complete and skip a single occurrence', async () => {
  const { planner } = createFixture();
  const i = await value(planner.create({ kind: 'task', title: 'x', recurrence: weekly() }));
  await value(planner.setOccurrenceCompleted(i.id, '2026-03-09', true));
  await value(planner.setOccurrenceCompleted(i.id, '2026-03-09', true));
  await value(planner.skipOccurrence(i.id, '2026-03-11', true));
  const week = async () =>
    (await value(planner.getRange('2026-03-09', '2026-03-15'))).map((o) => [o.date, o.completed]);
  expect(await week()).toEqual([['2026-03-09', true]]);
  expect(await code(planner.skipOccurrence(i.id, '2026-03-09', true))).toBe('CONFLICT');
  expect(await code(planner.setOccurrenceCompleted(i.id, '2026-03-11', true))).toBe('VALIDATION_FAILED');
  expect(await code(planner.setOccurrenceCompleted(i.id, '2026-03-10', true))).toBe('VALIDATION_FAILED');
  expect(await code(planner.skipOccurrence(i.id, '2026-03-10', true))).toBe('VALIDATION_FAILED');
  await value(planner.skipOccurrence(i.id, '2026-03-11', false));
  await value(planner.setOccurrenceCompleted(i.id, '2026-03-09', false));
  expect(await week()).toEqual([
    ['2026-03-09', false],
    ['2026-03-11', false],
  ]);
});

test('ending or editing a recurrence keeps completed history', async () => {
  const { planner } = createFixture();
  const i = await value(planner.create({ kind: 'task', title: 'x', recurrence: weekly() }));
  await value(planner.setOccurrenceCompleted(i.id, '2026-03-04', true));
  await value(planner.endRecurrence(i.id, '2026-03-09'));
  const dates = async () => (await value(planner.getRange('2026-03-01', '2026-03-31'))).map((o) => o.date);
  expect(await dates()).toEqual(['2026-03-02', '2026-03-04', '2026-03-09']);
  // Moved to Tuesdays from the 10th: the completed Wednesday still shows.
  await value(planner.update(i.id, { recurrence: weekly({ weekdays: 2, anchorDate: '2026-03-10' }) }));
  expect((await dates()).slice(0, 2)).toEqual(['2026-03-04', '2026-03-10']);
  await value(planner.update(i.id, { recurrence: { type: 'none', oneOffDate: '2026-05-01' }, title: 'y' }));
  expect(await dates()).toEqual(['2026-03-04']);
  expect(await code(planner.endRecurrence(i.id, '2026-05-01'))).toBe('VALIDATION_FAILED');
});

test('changing the display week start never moves occurrences', async () => {
  const f = createFixture();
  await value(
    f.planner.create({
      kind: 'task',
      title: 'x',
      recurrence: weekly({ weekdays: 0b1000001, intervalWeeks: 2 }),
    }),
  );
  const read = async () => (await value(f.planner.getRange('2026-03-01', '2026-06-30'))).map((o) => o.date);
  const before = await read();
  await value(f.preferences.store.set('week.startDay', 'sun'));
  expect(await read()).toEqual(before);
  expect(before.slice(0, 4)).toEqual(['2026-03-02', '2026-03-08', '2026-03-16', '2026-03-22']);
});

test('delete cascades; invalid input is refused', async () => {
  const f = createFixture();
  const i = await value(f.planner.create({ kind: 'task', title: 'x', recurrence: weekly() }));
  await value(f.planner.setOccurrenceCompleted(i.id, '2026-03-02', true));
  await value(f.planner.skipOccurrence(i.id, '2026-03-04', true));
  await value(f.planner.delete(i.id));
  for (const t of ['planner_items', 'planner_completions', 'planner_exceptions'])
    expect(f.conn.all(`SELECT * FROM ${t}`)).toEqual([]);
  expect(
    await code(f.planner.create({ kind: 'task', title: 'x', recurrence: weekly({ endDate: '2026-03-01' }) })),
  ).toBe('VALIDATION_FAILED');
  expect(
    await code(f.planner.create({ kind: 'task', title: 'x', startMinute: 1440, recurrence: weekly() })),
  ).toBe('VALIDATION_FAILED');
  expect(await code(f.planner.getRange('2026-03-02', '2026-03-01'))).toBe('VALIDATION_FAILED');
});

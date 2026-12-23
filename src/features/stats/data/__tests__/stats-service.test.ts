import { code, createFixture, value } from '@/core/db/testing/fixture';

async function seeded() {
  const f = createFixture();
  f.goTo('2026-02-23'); // Monday
  const h = await value(f.habits.create({ name: 'Daily', weekdays: 127 }));
  f.clock.ms += 1; // habits list in creation order, so they need distinct timestamps
  const g = await value(f.habits.create({ name: 'Mondays', weekdays: 1 }));
  for (const d of ['2026-02-23', '2026-02-24', '2026-02-25', '2026-03-09', '2026-03-10']) {
    f.goTo(d);
    await value(f.habits.setCheckin(h.id, d, true));
  }
  await value(f.habits.setCheckin(g.id, '2026-03-09', true));
  f.goTo('2026-03-11');
  return { f, h, g };
}

test('daily completion counts tasks, planner and habits by stored day', async () => {
  const { f } = await seeded();
  const t = await value(f.tasks.create({ title: 'x', dueDate: '2026-03-01' }));
  await value(f.tasks.setCompleted(t.id, true));
  const p = await value(
    f.planner.create({ kind: 'task', title: 'p', recurrence: { type: 'none', oneOffDate: '2026-03-10' } }),
  );
  await value(f.planner.setOccurrenceCompleted(p.id, '2026-03-10', true));
  expect(await value(f.stats.dailyCompletion({ from: '2026-03-09', to: '2026-03-11' }))).toEqual([
    { date: '2026-03-09', tasks: 0, planner: 0, habits: 2 },
    { date: '2026-03-10', tasks: 0, planner: 1, habits: 1 },
    { date: '2026-03-11', tasks: 1, planner: 0, habits: 0 },
  ]);
});

test('weekly consistency matches hand-computed values and stops at today', async () => {
  const { f, h } = await seeded();
  const weeks = await value(f.stats.habitConsistency({ from: '2026-02-16', to: '2026-03-22' }, 'week', h.id));
  expect(weeks.map((w) => [w.bucket.start, w.done, w.scheduled])).toEqual([
    ['2026-02-16', 0, 0],
    ['2026-02-23', 3, 7],
    ['2026-03-02', 0, 7],
    ['2026-03-09', 2, 3],
    ['2026-03-16', 0, 0],
  ]);
  expect(weeks[0]?.ratio).toBeNull();
  expect(weeks[1]?.ratio).toBeCloseTo(3 / 7);
  // Both habits this week: Daily 2 of 3, Mondays 1 of 1.
  expect(await value(f.stats.weeklyProgress('2026-03-11'))).toEqual({ scheduled: 4, done: 3, ratio: 0.75 });
});

test('monthly buckets and week-start preference', async () => {
  const { f, h } = await seeded();
  const months = await value(
    f.stats.habitConsistency({ from: '2026-02-01', to: '2026-03-31' }, 'month', h.id),
  );
  expect(months.map((m) => [m.bucket.start, m.bucket.end, m.done, m.scheduled])).toEqual([
    ['2026-02-01', '2026-02-28', 3, 6],
    ['2026-03-01', '2026-03-31', 2, 11],
  ]);
  await value(f.preferences.store.set('week.startDay', 'sun'));
  const weeks = await value(f.stats.habitConsistency({ from: '2026-03-08', to: '2026-03-11' }, 'week', h.id));
  expect(weeks.map((w) => [w.bucket.start, w.done, w.scheduled])).toEqual([['2026-03-08', 2, 4]]);
});

test('streaks: current and longest over full history', async () => {
  const { f, h, g } = await seeded();
  expect(await value(f.stats.habitStreaks())).toEqual([
    { habitId: h.id, current: 2, longest: 3 },
    { habitId: g.id, current: 1, longest: 1 },
  ]);
});

test('empty database and invalid range', async () => {
  const f = createFixture();
  expect(await value(f.stats.weeklyProgress('2026-03-11'))).toEqual({ scheduled: 0, done: 0, ratio: null });
  expect(await value(f.stats.habitStreaks())).toEqual([]);
  expect(await code(f.stats.dailyCompletion({ from: '2026-03-02', to: '2026-03-01' }))).toBe(
    'VALIDATION_FAILED',
  );
});

test('days that have not happened yet are never counted', async () => {
  const { f, h } = await seeded();
  const past = await value(f.stats.habitConsistency({ from: '2026-03-09', to: '2026-03-10' }, 'week', h.id));
  expect(past).toHaveLength(1);
  const future = await value(
    f.stats.habitConsistency({ from: '2026-04-06', to: '2026-04-12' }, 'week', h.id),
  );
  expect(future).toMatchObject([{ scheduled: 0, done: 0, ratio: null }]);
});

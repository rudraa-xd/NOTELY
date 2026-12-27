import { code, createFixture, value } from '@/core/db/testing/fixture';

test('create, update, get and delete', async () => {
  const { tasks } = createFixture();
  const t = await value(tasks.create({ title: '  Buy milk ' }));
  expect(t).toMatchObject({ title: 'Buy milk', priority: 1, dueDate: null, completedAt: null });
  expect(await value(tasks.update(t.id, { priority: 2, dueDate: '2026-03-12' }))).toMatchObject({
    title: 'Buy milk',
    priority: 2,
    dueDate: '2026-03-12',
  });
  expect((await value(tasks.update(t.id, { dueDate: null }))).dueDate).toBeNull();
  await value(tasks.delete(t.id));
  expect(await code(tasks.get(t.id))).toBe('NOT_FOUND');
  expect(await code(tasks.delete(t.id))).toBe('NOT_FOUND');
});

test('rejects invalid input', async () => {
  const { tasks } = createFixture();
  for (const bad of [
    { title: '  ' },
    { title: 'x'.repeat(201) },
    { title: 'x', dueDate: '2026-02-30' },
    { title: 'x', priority: 3 as 2 },
    { title: 'x', extra: 1 } as never,
  ])
    expect(await code(tasks.create(bad))).toBe('VALIDATION_FAILED');
  expect(await code(tasks.get('nope'))).toBe('VALIDATION_FAILED');
});

test('completion records the local day once and can be undone', async () => {
  const f = createFixture();
  const t = await value(f.tasks.create({ title: 'x' }));
  f.goTo('2026-03-11', 23);
  expect(await value(f.tasks.setCompleted(t.id, true))).toMatchObject({ completedDate: '2026-03-11' });
  f.goTo('2026-03-13');
  expect(await value(f.tasks.setCompleted(t.id, true))).toMatchObject({ completedDate: '2026-03-11' });
  expect(await value(f.tasks.setCompleted(t.id, false))).toMatchObject({
    completedAt: null,
    completedDate: null,
  });
});

test('B-28 Today: due today in any state, overdue only while open, never undated', async () => {
  const { tasks } = createFixture();
  const add = async (title: string, dueDate: string | null, done = false) => {
    const t = await value(tasks.create({ title, dueDate }));
    if (done) await value(tasks.setCompleted(t.id, true));
  };
  await add('today open', '2026-03-11');
  await add('today done', '2026-03-11', true);
  await add('late open', '2026-03-10');
  await add('late done', '2026-03-10', true);
  await add('tomorrow', '2026-03-12');
  await add('undated', null);
  const r = await value(tasks.listToday());
  expect(r.dueToday.map((t) => t.title)).toEqual(['today open', 'today done']);
  expect(r.overdue.map((t) => t.title)).toEqual(['late open']);
});

test('filters and ordering', async () => {
  const { tasks } = createFixture();
  await value(tasks.create({ title: 'undated' }));
  await value(tasks.create({ title: 'later', dueDate: '2026-04-01' }));
  await value(tasks.create({ title: 'soon low', dueDate: '2026-03-12', priority: 0 }));
  await value(tasks.create({ title: 'soon high', dueDate: '2026-03-12', priority: 2 }));
  const done = await value(tasks.create({ title: 'done' }));
  await value(tasks.setCompleted(done.id, true));
  const titles = async (f?: Parameters<typeof tasks.list>[0]) =>
    (await value(tasks.list(f))).map((t) => t.title);
  expect(await titles()).toEqual(['soon high', 'soon low', 'later', 'undated', 'done']);
  expect(await titles({ completed: true })).toEqual(['done']);
  expect(await titles({ completed: false, dueBefore: '2026-04-01' })).toEqual(['soon high', 'soon low']);
  expect(await titles({ dueOn: '2026-04-01' })).toEqual(['later']);
  expect(await titles({ priority: 0 })).toEqual(['soon low']);
});

import { code, createFixture, value } from '@/core/db/testing/fixture';

test('create, edit, tag, pin, archive and delete', async () => {
  const f = createFixture();
  const [a, b] = [await value(f.tags.create('work')), await value(f.tags.create('home'))];
  const folder = await value(f.folders.create('Ideas'));
  const n = await value(
    f.notes.create({ title: 'T', body: '# Hi', folderId: folder.id, tagIds: [a.id, a.id] }),
  );
  expect(n).toMatchObject({ isPinned: false, archivedAt: null, tagIds: [a.id] });
  f.clock.ms += 1000;
  const edited = await value(f.notes.update(n.id, { body: 'new', tagIds: [b.id] }));
  expect(edited).toMatchObject({ title: 'T', body: 'new', tagIds: [b.id], folderId: folder.id });
  expect(edited.updatedAt).toBeGreaterThan(n.updatedAt);
  await value(f.notes.setPinned(n.id, true));
  await value(f.notes.setArchived(n.id, true));
  expect(await value(f.notes.list({}))).toEqual([]);
  expect(await value(f.notes.list({ archived: true }))).toHaveLength(1);
  expect((await value(f.notes.get(n.id))).updatedAt).toBe(edited.updatedAt);
  await value(f.notes.delete(n.id));
  expect(f.conn.all('SELECT * FROM note_tags')).toEqual([]);
});

test('list filters, pins first, previews only', async () => {
  const f = createFixture();
  const folder = await value(f.folders.create('F'));
  const tag = await value(f.tags.create('t'));
  const make = async (title: string, over = {}) => {
    f.clock.ms += 1000;
    return value(f.notes.create({ title, body: 'b'.repeat(500), ...over }));
  };
  const old = await make('old', { folderId: folder.id });
  await make('tagged', { tagIds: [tag.id] });
  await make('new');
  await value(f.notes.setPinned(old.id, true));
  const titles = async (q: Parameters<typeof f.notes.list>[0]) =>
    (await value(f.notes.list(q))).map((n) => n.title);
  expect(await titles({})).toEqual(['old', 'new', 'tagged']);
  expect(await titles({ folderId: folder.id })).toEqual(['old']);
  expect(await titles({ folderId: null })).toEqual(['new', 'tagged']);
  expect(await titles({ folderId: 'any', tagId: tag.id })).toEqual(['tagged']);
  expect(await titles({ limit: 1, offset: 1 })).toEqual(['new']);
  const [first] = await value(f.notes.list({}));
  expect(first?.preview).toHaveLength(200);
  expect(first).not.toHaveProperty('body');
});

test('search matches title and body and treats wildcards literally', async () => {
  const f = createFixture();
  await value(f.notes.create({ title: 'Groceries', body: 'milk 100% fat' }));
  await value(f.notes.create({ title: 'Log', body: 'snake_case \\ path' }));
  const hits = async (s: string) => (await value(f.notes.search(s))).map((n) => n.title);
  expect(await hits('MILK')).toEqual(['Groceries']);
  expect(await hits('grocer')).toEqual(['Groceries']);
  expect(await hits('100%')).toEqual(['Groceries']);
  expect(await hits('1%f')).toEqual([]);
  expect(await hits('e_c')).toEqual(['Log']);
  expect(await hits('\\')).toEqual(['Log']);
  expect(await hits('  ')).toEqual([]);
});

test('search finds archived notes after the active ones, within the same limit', async () => {
  const f = createFixture();
  const old = await value(f.notes.create({ title: 'Trip 2024' }));
  await value(f.notes.setArchived(old.id, true));
  await value(f.notes.setPinned(old.id, true));
  f.clock.ms += 1;
  await value(f.notes.create({ title: 'Trip 2025' }));
  const found = async (limit?: number) =>
    (await value(f.notes.search('trip', limit ? { limit } : {}))).map((n) => [
      n.title,
      n.archivedAt !== null,
    ]);
  expect(await found()).toEqual([
    ['Trip 2025', false],
    ['Trip 2024', true],
  ]);
  expect(await found(1)).toEqual([['Trip 2025', false]]);
});

test('deleting a folder keeps notes; deleting a tag keeps notes; names are unique ignoring case', async () => {
  const f = createFixture();
  const folder = await value(f.folders.create('Work'));
  const tag = await value(f.tags.create('Urgent'));
  const n = await value(f.notes.create({ title: 'x', folderId: folder.id, tagIds: [tag.id] }));
  expect(await code(f.folders.create('WORK'))).toBe('CONFLICT');
  expect(await code(f.tags.create('urgent'))).toBe('CONFLICT');
  expect((await value(f.folders.rename(folder.id, 'Job'))).name).toBe('Job');
  expect((await value(f.tags.rename(tag.id, 'Now'))).name).toBe('Now');
  await value(f.folders.delete(folder.id));
  await value(f.tags.delete(tag.id));
  expect(await value(f.notes.get(n.id))).toMatchObject({ folderId: null, tagIds: [] });
  expect(await value(f.folders.list())).toEqual([]);
  expect(await value(f.tags.list())).toEqual([]);
});

test('limits, bad references and more than 500 listed notes', async () => {
  const f = createFixture();
  expect(await code(f.notes.create({ title: 'x'.repeat(201) }))).toBe('VALIDATION_FAILED');
  expect(await code(f.notes.create({ body: 'x'.repeat(200_001) }))).toBe('VALIDATION_FAILED');
  expect((await value(f.notes.create({ body: 'x'.repeat(200_000) }))).body).toHaveLength(200_000);
  expect(await code(f.notes.create({ folderId: f.newId() }))).toBe('CONSTRAINT_VIOLATION');
  expect(await code(f.notes.create({ title: 'half', tagIds: [f.newId()] }))).toBe('CONSTRAINT_VIOLATION');
  expect(await value(f.notes.search('half'))).toEqual([]); // the failed create left nothing behind
  const tag = await value(f.tags.create('t'));
  for (let i = 0; i < 1100; i++) await f.notes.create({ title: `n${i}`, tagIds: [tag.id] });
  const all = await value(f.notes.list({ tagId: tag.id, limit: 5000 }));
  expect(all).toHaveLength(1100);
  expect(all.every((n) => n.tagIds.length === 1)).toBe(true);
});

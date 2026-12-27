import { userEvent } from '@testing-library/react-native';
import { router } from 'expo-router';
import { createTestApp, screen, show, waitFor, type TestApp } from '@/testing/app';
import { NoteEditor } from '../note-editor';
import { NotesScreen, useNotesFilter } from '../notes-screen';

let app: TestApp;
beforeEach(async () => {
  app = await createTestApp();
  useNotesFilter.setState({ folderId: 'any', tagId: null, archived: false });
});
afterEach(() => app.destroy());
const stored = async () => app.value(app.notes.list({ archived: false }));

test('writing saves by itself, once, and leaving at once loses nothing', async () => {
  const user = userEvent.setup();
  const view = await show(app, <NoteEditor />);
  await user.type(screen.getByLabelText('Note text'), 'Milk and eggs');
  await waitFor(async () => expect(await stored()).toHaveLength(1));
  await user.type(screen.getByLabelText('Title'), 'Shopping');
  await view.unmount(); // before the save delay has passed
  await waitFor(async () => expect((await stored())[0]?.title).toBe('Shopping'));
  const [note] = await stored();
  expect(await stored()).toHaveLength(1);
  expect(await app.value(app.notes.get(note?.id ?? ''))).toMatchObject({ body: 'Milk and eggs' });
});

test('opening and closing an empty note stores nothing', async () => {
  const user = userEvent.setup();
  const view = await show(app, <NoteEditor />);
  await user.type(screen.getByLabelText('Title'), '   ');
  await view.unmount();
  await new Promise((r) => setTimeout(r, 20));
  expect(await stored()).toEqual([]);
});

test('deleting asks first, and unsaved typing does not bring the note back', async () => {
  const user = userEvent.setup();
  const note = await app.value(app.notes.create({ title: 'Old', body: '- [ ] step' }));
  const view = await show(app, <NoteEditor id={note.id} />);
  await user.press(await screen.findByRole('checkbox', { name: 'step' }));
  await user.press(screen.getByRole('button', { name: 'Note options' }));
  await user.press(await screen.findByRole('button', { name: 'Delete note' }));
  expect(await stored()).toHaveLength(1);
  await user.press(await screen.findByRole('button', { name: 'Delete note' }));
  await waitFor(() => expect(router.back).toHaveBeenCalled());
  await view.unmount();
  expect(await stored()).toEqual([]);
});

test('tags and folders narrow the list, and search looks inside the text', async () => {
  const user = userEvent.setup();
  const folder = await app.value(app.folders.create('Work'));
  await app.value(app.notes.create({ title: 'Report', body: 'quarterly', folderId: folder.id }));
  await app.value(app.notes.create({ title: 'Garden', body: 'tomatoes' }));
  await show(app, <NotesScreen />);
  expect(await screen.findByText('Garden')).toBeOnTheScreen();
  await user.press(screen.getByRole('button', { name: 'Folder Work' }));
  await waitFor(() => expect(screen.queryByText('Garden')).toBeNull());
  expect(screen.getByText('Report')).toBeOnTheScreen();
  await user.press(screen.getByRole('button', { name: 'All' }));
  await user.type(screen.getByLabelText('Search notes'), 'TOMATO');
  await waitFor(() => expect(screen.queryByText('Report')).toBeNull());
  expect(screen.getByText('Garden')).toBeOnTheScreen();
});

test('the editor says when the note has been saved', async () => {
  const user = userEvent.setup();
  await show(app, <NoteEditor />);
  expect(screen.queryByText('Saved')).toBeNull();
  await user.type(screen.getByLabelText('Note text'), 'milk');
  expect(await screen.findByText('Saved', undefined, { timeout: 3000 })).toBeOnTheScreen();
});

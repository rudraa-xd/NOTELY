import fs from 'node:fs';
import { join } from 'node:path';
import { fireEvent, userEvent } from '@testing-library/react-native';
import { router } from 'expo-router';
import { parseNoteSegments } from '@/core/contracts';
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

const MINI_PNG = Buffer.from(
  '89504e470d0a1a0a0000000d4948445200000002000000030806000000f42d401e0000000a49444154789c63000100000500010d0a2db40000000049454e44ae426082',
  'hex',
);
const MINI_PDF = Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF\n', 'utf8');

test('inserts image and PDF at cursor, preserves order in reading mode, removes middle media cleanly', async () => {
  const user = userEvent.setup();
  const imgPath = join(app.shared, 'photo.png');
  const pdfPath = join(app.shared, 'manual.pdf');
  fs.writeFileSync(imgPath, MINI_PNG);
  fs.writeFileSync(pdfPath, MINI_PDF);

  const view = await show(app, <NoteEditor />);
  await user.type(screen.getByLabelText('Title'), 'Rich Page');
  const bodyInput = screen.getByLabelText('Note text');
  await user.type(bodyInput, 'AlphaOmega');
  expect(await screen.findByText('Saved', undefined, { timeout: 3000 })).toBeOnTheScreen();
  fireEvent(bodyInput, 'selectionChange', { nativeEvent: { selection: { start: 5, end: 5 } } });

  // Insert PNG between Alpha and Omega
  app.picker.attachmentImage = { path: imgPath, name: 'photo.png', mimeType: 'image/png' };
  await user.press(screen.getByRole('button', { name: 'Add attachment' }));
  await user.press(await screen.findByRole('button', { name: 'Image (JPG, PNG, WebP)' }));
  expect(await screen.findByText('photo.png', undefined, { timeout: 5000 })).toBeOnTheScreen();
  await waitFor(() => expect(screen.queryByText('Loading image…')).toBeNull(), { timeout: 5000 });
  await waitFor(() => expect(screen.queryByText('Importing…')).toBeNull(), { timeout: 5000 });

  // Type inside second markdown segment ("Omega") and insert PDF before Omega
  const seg2 = screen.getByLabelText('Note text section 3');
  await user.type(seg2, 'Middle');
  expect(await screen.findByText('Saved', undefined, { timeout: 3000 })).toBeOnTheScreen();
  const seg2Val = String(seg2.props.value ?? '');
  const splitAt = seg2Val.indexOf('Omega');
  fireEvent(seg2, 'selectionChange', { nativeEvent: { selection: { start: splitAt, end: splitAt } } });

  app.picker.attachmentPdf = { path: pdfPath, name: 'manual.pdf', mimeType: 'application/pdf' };
  await user.press(screen.getByRole('button', { name: 'Add attachment' }));
  await user.press(await screen.findByRole('button', { name: 'PDF document' }));
  expect(await screen.findByText('manual.pdf', undefined, { timeout: 5000 })).toBeOnTheScreen();
  await waitFor(() => expect(screen.queryByText('Importing…')).toBeNull(), { timeout: 5000 });

  // Switch to Preview / reading mode and verify no raw markers leak and PDF opens on tap
  await user.press(screen.getByRole('button', { name: 'Read note' }));
  expect(await screen.findByText('photo.png', undefined, { timeout: 5000 })).toBeOnTheScreen();
  await waitFor(() => expect(screen.queryByText('Loading image…')).toBeNull(), { timeout: 5000 });
  expect(screen.getByText('manual.pdf')).toBeOnTheScreen();
  expect(screen.queryByText(/::notely-att\[/)).toBeNull();
  await user.press(screen.getByRole('button', { name: 'Open PDF manual.pdf' }));
  expect(app.pdfOpener.openPdf).toHaveBeenCalledTimes(1);

  // Switch back to Edit, remove the image, and verify PDF + surrounding text stay intact
  await user.press(screen.getByRole('button', { name: 'Edit note' }));
  await user.press(await screen.findByRole('button', { name: 'Remove photo.png' }));
  await waitFor(() => expect(screen.queryByText('photo.png')).toBeNull(), { timeout: 5000 });
  expect(screen.getByText('manual.pdf')).toBeOnTheScreen();

  // Reopen note from DB and verify exact persisted order
  const [saved] = await stored();
  expect(saved).toBeTruthy();
  const full = await app.value(app.notes.get(saved!.id));
  expect(parseNoteSegments(full.body).map((s) => s.type)).toEqual(['markdown', 'attachment', 'markdown']);
  expect(full.body).toContain('Alpha');
  expect(full.body).toContain('Middle');
  expect(full.body).toContain('Omega');

  await view.unmount();
  await show(app, <NoteEditor id={saved!.id} />);
  expect(await screen.findByText('manual.pdf', undefined, { timeout: 5000 })).toBeOnTheScreen();
  expect(screen.queryByText(/::notely-att\[/)).toBeNull();
}, 30_000);

test('legacy Markdown notes stay readable without errors', async () => {
  const user = userEvent.setup();
  const legacy = await app.value(
    app.notes.create({ title: 'Legacy', body: '# Heading\n\nPlain **bold** text\n- [ ] task' }),
  );
  await show(app, <NoteEditor id={legacy.id} />);
  expect(await screen.findByText('Heading', undefined, { timeout: 5000 })).toBeOnTheScreen();
  await user.press(screen.getByRole('button', { name: 'Edit note' }));
  expect(screen.getByLabelText('Note text').props.value).toContain('Plain **bold** text');
}, 20_000);

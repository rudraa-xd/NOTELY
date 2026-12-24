import fs from 'node:fs';
import { join } from 'node:path';
import { userEvent } from '@testing-library/react-native';
import { createTestApp, PASSPHRASE, screen, show, waitFor, type TestApp } from '@/testing/app';
import { BackupScreen } from '../backup-screen';
import { COPY } from '../copy';
import { CreateBackupScreen } from '../create-screen';
import { RestoreScreen } from '../restore-screen';
import { VerifyScreen } from '../verify-screen';

let app: TestApp;
beforeEach(async () => void (app = await createTestApp()));
afterEach(() => app.destroy());
const status = () => app.value(app.services.deviceStatus.getBackupStatus());
const button = (name: string) => screen.getByRole('button', { name });
const slow = { timeout: 15_000 };

/** A file holding one task called `title`, made by the same engine. */
async function backupHolding(title: string) {
  const other = await createTestApp();
  await other.value(other.tasks.create({ title }));
  const made = await other.value(other.services.backup.createBackup({ passphrase: PASSPHRASE }));
  const path = join(app.shared, `${title}.notelybak`);
  fs.copyFileSync(made.cachePath, path);
  other.destroy();
  return path;
}
const titles = async () => (await app.value(app.tasks.list())).map((t) => t.title);

test('B-23 passphrase: 11 characters or a mismatch cannot start a backup, 12 matching ones can', async () => {
  const user = userEvent.setup();
  await show(app, <CreateBackupScreen />);
  const start = () => button('Create and choose where to save');
  expect(screen.getByText(COPY.passphraseLoss)).toBeOnTheScreen();
  await user.paste(screen.getByLabelText('Passphrase'), 'elevenchars');
  await user.paste(screen.getByLabelText('Repeat passphrase'), 'elevenchars');
  expect(screen.getByText('Use at least 12 characters.')).toBeOnTheScreen();
  expect(start()).toBeDisabled();
  await user.clear(screen.getByLabelText('Passphrase'));
  await user.paste(screen.getByLabelText('Passphrase'), 'twelve chars');
  expect(screen.getByText('The passphrases do not match.')).toBeOnTheScreen();
  expect(start()).toBeDisabled();
  await user.clear(screen.getByLabelText('Repeat passphrase'));
  await user.paste(screen.getByLabelText('Repeat passphrase'), 'twelve chars');
  expect(start()).toBeEnabled();
});

test('B-22 a backup is only called verified after it was read back', async () => {
  const user = userEvent.setup();
  await show(app, <CreateBackupScreen />);
  await user.paste(screen.getByLabelText('Passphrase'), PASSPHRASE);
  await user.paste(screen.getByLabelText('Repeat passphrase'), PASSPHRASE);
  await user.press(button('Create and choose where to save'));
  expect(
    await screen.findByText(/^Backup saved\. Last verified: 11 Mar 2026 at 09:00/, {}, slow),
  ).toBeOnTheScreen();
  expect(screen.getByText(/may have been moved or deleted since/)).toBeOnTheScreen();
  expect(await status()).toMatchObject({ lastExportAt: app.clock.ms, lastVerifiedAt: app.clock.ms });
  expect(fs.readdirSync(app.shared)).toEqual(['notely-backup-20260311-0900.notelybak']);
}, 20_000);

test('B-22 cancelling the location picker records nothing', async () => {
  const user = userEvent.setup();
  app.picker.destination = false;
  await show(app, <CreateBackupScreen />);
  await user.paste(screen.getByLabelText('Passphrase'), PASSPHRASE);
  await user.paste(screen.getByLabelText('Repeat passphrase'), PASSPHRASE);
  await user.press(button('Create and choose where to save'));
  expect(await screen.findByText('Cancelled. No backup was saved.', {}, slow)).toBeOnTheScreen();
  expect(await status()).toMatchObject({ lastExportAt: null, lastVerifiedAt: null });
}, 20_000);

test('B-27 verifying a file shows the result and changes neither the status nor reminders', async () => {
  const user = userEvent.setup();
  app.picker.source = await backupHolding('Elsewhere');
  await app.value(app.services.preferences.set('backup.reminder', { mode: 'weekly' }));
  const before = await status();
  const due = (await app.value(app.services.reminders.getState())).nextDueAt;
  app.notifier.schedule.mockClear();
  await show(app, <VerifyScreen />);
  await user.press(button('Choose a file'));
  await user.paste(await screen.findByLabelText('Passphrase'), 'not the passphrase');
  await user.press(button('Verify'));
  expect(await screen.findByText(/Wrong passphrase, or the file was modified/, {}, slow)).toBeOnTheScreen();
  await user.clear(screen.getByLabelText('Passphrase'));
  await user.paste(screen.getByLabelText('Passphrase'), PASSPHRASE);
  await user.press(button('Verify'));
  expect(await screen.findByText('This file was read and authenticated.', {}, slow)).toBeOnTheScreen();
  expect(screen.getByText('Contains 1 task.')).toBeOnTheScreen();
  expect(await status()).toEqual(before);
  expect((await app.value(app.services.reminders.getState())).nextDueAt).toBe(due);
  expect(app.notifier.schedule).not.toHaveBeenCalled();
}, 30_000);

test('B-14 replacing existing data needs the offer declined twice and the typed word', async () => {
  const user = userEvent.setup();
  await app.value(app.tasks.create({ title: 'Mine' }));
  app.picker.source = await backupHolding('Theirs');
  await show(app, <RestoreScreen />);
  await user.press(button('Choose a file'));
  await user.paste(await screen.findByLabelText('Passphrase'), PASSPHRASE);
  await user.press(button('Check this backup'));
  expect(await screen.findByText(COPY.replace, {}, slow)).toBeOnTheScreen();
  expect(button('Back up current data first')).toBeEnabled();
  expect(await titles()).toEqual(['Mine']);

  await user.press(button('Continue without a backup'));
  const [, inDialog] = screen.getAllByRole('button', { name: 'Continue without a backup' });
  await user.press(inDialog ?? button('Continue without a backup'));
  const replace = () => button('Replace all data');
  expect(replace()).toBeDisabled();
  await user.type(screen.getByLabelText(/Type REPLACE/), 'replace it');
  expect(replace()).toBeDisabled();
  await user.clear(screen.getByLabelText(/Type REPLACE/));
  await user.type(screen.getByLabelText(/Type REPLACE/), 'REPLACE');
  expect(await titles()).toEqual(['Mine']);
  await user.press(replace());
  expect(await screen.findByText('Your data was restored from the backup.', {}, slow)).toBeOnTheScreen();
  expect(await titles()).toEqual(['Theirs']);
}, 30_000);

test('leaving the review screen keeps the current data', async () => {
  const user = userEvent.setup();
  await app.value(app.tasks.create({ title: 'Mine' }));
  app.picker.source = await backupHolding('Theirs');
  const view = await show(app, <RestoreScreen />);
  await user.press(button('Choose a file'));
  await user.paste(await screen.findByLabelText('Passphrase'), PASSPHRASE);
  await user.press(button('Check this backup'));
  await user.press(await screen.findByRole('button', { name: 'Cancel restore' }, slow));
  await view.unmount();
  expect(await titles()).toEqual(['Mine']);
  await waitFor(() => expect(fs.existsSync(app.device.paths.staging)).toBe(false));
}, 30_000);

test('reminders ask for permission only when turned on, and say when they are blocked', async () => {
  const user = userEvent.setup();
  app.notifier.permission.mockResolvedValue('denied');
  app.notifier.request.mockResolvedValue('denied');
  await show(app, <BackupScreen />);
  await waitFor(() => expect(button('Create backup')).toBeEnabled());
  expect(app.notifier.request).not.toHaveBeenCalled();
  await user.press(button('Remind me: Weekly'));
  await waitFor(() => expect(app.notifier.request).toHaveBeenCalledTimes(1));
  expect(await screen.findByText(/only the banner inside the app will remind you/)).toBeOnTheScreen();
  expect(await app.value(app.services.preferences.get('backup.reminder'))).toEqual({ mode: 'weekly' });
});

test('without encryption support, backup is switched off and never offered in plain form', async () => {
  app.destroy();
  app = await createTestApp({ crypto: false });
  await show(app, <BackupScreen />);
  expect(await screen.findByText(COPY.unavailable)).toBeOnTheScreen();
  for (const name of ['Create backup', 'Verify a backup file', 'Restore from backup'])
    expect(button(name)).toBeDisabled();
});

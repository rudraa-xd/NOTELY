import { userEvent } from '@testing-library/react-native';
import { createTestApp, screen, show, waitFor, type TestApp } from '@/testing/app';
import { BlockedScreen } from '../blocked-screen';
import { SettingsScreen } from '../settings-screen';

let app: TestApp;
beforeEach(async () => void (app = await createTestApp()));
afterEach(() => app.destroy());

test('theme and week start are saved', async () => {
  const user = userEvent.setup();
  await show(app, <SettingsScreen onErase={jest.fn()} />);
  await user.press(screen.getByRole('radio', { name: 'Theme: Dark' }));
  await user.press(screen.getByRole('radio', { name: 'Week starts on: Sunday' }));
  await waitFor(async () =>
    expect(await app.value(app.services.preferences.get('week.startDay'))).toBe('sun'),
  );
  expect(await app.value(app.services.preferences.get('theme.mode'))).toBe('dark');
});

test('erasing needs the typed word', async () => {
  const user = userEvent.setup();
  const erase = jest.fn(async () => undefined);
  await show(app, <SettingsScreen onErase={erase} />);
  await user.press(screen.getByRole('button', { name: 'Erase all data' }));
  expect(screen.getByRole('button', { name: 'Erase everything' })).toBeDisabled();
  await user.type(screen.getByLabelText(/Type ERASE/), 'ERASE');
  await user.press(screen.getByRole('button', { name: 'Erase everything' }));
  expect(erase).toHaveBeenCalledTimes(1);
});

test('the blocked screen never offers erasing when the gate forbids it', async () => {
  const user = userEvent.setup();
  const retry = jest.fn();
  await show(
    app,
    <BlockedScreen
      state={{
        status: 'blocked',
        reason: 'ENCRYPTION_UNAVAILABLE',
        canRestoreFromBackup: false,
        canEraseAndStartFresh: false,
      }}
      onRetry={retry}
      onErase={jest.fn()}
    />,
  );
  expect(screen.getByText(/the app has stopped to protect your data/)).toBeOnTheScreen();
  expect(screen.queryByRole('button', { name: 'Erase and start fresh' })).toBeNull();
  await user.press(screen.getByRole('button', { name: 'Try again' }));
  expect(retry).toHaveBeenCalled();
});

test('after a failed restore recovery the screen says nothing was deleted and offers both ways on', async () => {
  const user = userEvent.setup();
  const erase = jest.fn();
  await show(
    app,
    <BlockedScreen
      state={{
        status: 'blocked',
        reason: 'RESTORE_RECOVERY_FAILED',
        canRestoreFromBackup: true,
        canEraseAndStartFresh: true,
      }}
      onRetry={jest.fn()}
      onErase={erase}
    />,
  );
  expect(screen.getByText(/Nothing was deleted/)).toBeOnTheScreen();
  expect(screen.getByText(/To use a backup file, start fresh first/)).toBeOnTheScreen();
  expect(screen.getByRole('button', { name: 'Try again' })).toBeOnTheScreen();
  await user.press(screen.getByRole('button', { name: 'Erase and start fresh' }));
  expect(screen.getByRole('button', { name: 'Erase everything' })).toBeDisabled();
  expect(erase).not.toHaveBeenCalled();
});

import { userEvent } from '@testing-library/react-native';
import { router } from 'expo-router';
import { createTestApp, screen, show, waitFor, type TestApp } from '@/testing/app';
import { HabitEditor } from '../habit-editor';
import { HabitsScreen } from '../habits-screen';

let app: TestApp;
beforeEach(async () => void (app = await createTestApp()));
afterEach(() => app.destroy());

test('a habit is created for chosen weekdays', async () => {
  const user = userEvent.setup();
  await show(app, <HabitEditor />);
  await user.type(screen.getByLabelText('Name'), 'Stretch');
  await user.press(screen.getByRole('button', { name: 'Weekdays' }));
  await user.press(screen.getByRole('button', { name: 'Save' }));
  await waitFor(() => expect(router.back).toHaveBeenCalled());
  const wed = await app.value(app.habits.listForDate('2026-03-11'));
  const sat = await app.value(app.habits.listForDate('2026-03-14'));
  expect(wed).toMatchObject([{ habit: { name: 'Stretch' }, scheduled: true }]);
  expect(sat).toMatchObject([{ scheduled: false }]);
});

test('checking in and taking it back', async () => {
  const user = userEvent.setup();
  await app.value(app.habits.create({ name: 'Read', weekdays: 127 }));
  await show(app, <HabitsScreen />);
  const box = () => screen.getByRole('checkbox', { name: /Read/ });
  await user.press(await screen.findByRole('checkbox', { name: /Read/ }));
  await waitFor(() => expect(box()).toBeChecked());
  expect((await app.value(app.habits.listForDate('2026-03-11')))[0]?.checked).toBe(true);
  await user.press(box());
  await waitFor(() => expect(box()).not.toBeChecked());
});

test('a habit row shows the last seven days and follows a check-in', async () => {
  const user = userEvent.setup();
  await app.value(app.habits.create({ name: 'Read', weekdays: 127 }));
  await show(app, <HabitsScreen />);
  expect(await screen.findByLabelText('Last 7 days: 0 of 1 done')).toBeOnTheScreen();
  await user.press(screen.getByRole('checkbox', { name: /Read/ }));
  expect(await screen.findByLabelText('Last 7 days: 1 of 1 done')).toBeOnTheScreen();
});

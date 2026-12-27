import { userEvent } from '@testing-library/react-native';
import { router } from 'expo-router';
import { createTestApp, screen, show, waitFor, type TestApp } from '@/testing/app';
import { TaskEditor } from '../task-editor';
import { TasksScreen } from '../tasks-screen';

let app: TestApp;
beforeEach(async () => void (app = await createTestApp()));
afterEach(() => app.destroy());

test('a task is created from the form with its due date', async () => {
  const user = userEvent.setup();
  await show(app, <TaskEditor dueDate="2026-03-11" />);
  expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
  await user.type(screen.getByLabelText('Title'), '  Call the bank ');
  await user.press(screen.getByRole('radio', { name: 'Priority: High' }));
  await user.press(screen.getByRole('button', { name: 'Save' }));
  await waitFor(() => expect(router.back).toHaveBeenCalled());
  expect(await app.value(app.tasks.list())).toMatchObject([
    { title: 'Call the bank', priority: 2, dueDate: '2026-03-11', completedAt: null },
  ]);
});

test('completing a task from the list saves it', async () => {
  const user = userEvent.setup();
  await app.value(app.tasks.create({ title: 'Water plants', dueDate: '2026-03-10' }));
  await show(app, <TasksScreen />);
  const box = await screen.findByRole('checkbox', { name: /Water plants/ });
  await user.press(box);
  await waitFor(async () => expect((await app.value(app.tasks.list()))[0]?.completedAt).not.toBeNull());
});

test('a failed load says so and can be tried again', async () => {
  const user = userEvent.setup();
  await app.value(app.tasks.create({ title: 'Water plants' }));
  jest
    .spyOn(app.tasks, 'list')
    .mockResolvedValueOnce({ ok: false, error: { code: 'DB_UNAVAILABLE', message: 'closed' } });
  await show(app, <TasksScreen />);
  const retry = await screen.findByRole('button', { name: 'Try again' });
  expect(screen.queryByText('No open tasks')).toBeNull();
  await user.press(retry);
  expect(await screen.findByRole('checkbox', { name: /Water plants/ })).toBeOnTheScreen();
  expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
});

test('a task row names only unusual priorities', async () => {
  await app.value(app.tasks.create({ title: 'Ordinary', priority: 1 }));
  await app.value(app.tasks.create({ title: 'Urgent', priority: 2 }));
  await app.value(app.tasks.create({ title: 'Someday', priority: 0 }));
  await show(app, <TasksScreen />);
  expect(await screen.findByText('High priority')).toBeOnTheScreen();
  expect(screen.getByText('Low priority')).toBeOnTheScreen();
  expect(screen.queryByText('Medium priority')).toBeNull();
});

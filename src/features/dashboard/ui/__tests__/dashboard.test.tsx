import { userEvent } from '@testing-library/react-native';
import { SearchScreen } from '@/features/search/ui/search-screen';
import { StatsScreen } from '@/features/stats/ui/stats-screen';
import { createTestApp, refreshData, screen, show, waitFor, type TestApp } from '@/testing/app';
import { DashboardScreen } from '../dashboard-screen';

let app: TestApp;
beforeEach(async () => void (app = await createTestApp()));
afterEach(() => app.destroy());

async function seed() {
  await app.value(app.tasks.create({ title: 'Late one', dueDate: '2026-03-09' }));
  await app.value(app.tasks.create({ title: 'Due now', dueDate: '2026-03-11' }));
  await app.value(app.tasks.create({ title: 'No date' }));
  await app.value(app.habits.create({ name: 'Read', weekdays: 127 }));
  await app.value(
    app.planner.create({
      kind: 'activity',
      title: 'Gym',
      recurrence: { type: 'none', oneOffDate: '2026-03-11' },
    }),
  );
  await app.value(app.notes.create({ title: 'Reading list' }));
}

test('FR-1 today shows overdue and due tasks, habits and plans, but not undated tasks', async () => {
  const user = userEvent.setup();
  await seed();
  await show(app, <DashboardScreen />);
  for (const t of ['Late one', 'Due now', 'Read', 'Gym'])
    expect(await screen.findByText(t)).toBeOnTheScreen();
  expect(screen.queryByText('No date')).toBeNull();
  expect(screen.queryByText(/Backup is overdue/)).toBeNull();
  await user.press(screen.getByRole('checkbox', { name: /Read/ }));
  expect(await screen.findByText('1 of 1 done')).toBeOnTheScreen();
});

test('an empty day says so once instead of once per section', async () => {
  await show(app, <DashboardScreen />);
  expect(await screen.findByText('Nothing due, planned or scheduled today.')).toBeOnTheScreen();
  for (const t of ['Tasks', 'Habits', 'Planner'])
    expect(screen.queryByRole('header', { name: t })).toBeNull();
});

test('after midnight the new day appears on the next refresh', async () => {
  await seed();
  await show(app, <DashboardScreen />);
  expect(await screen.findByText('Wednesday, 11 March')).toBeOnTheScreen();
  app.goTo('2026-03-12');
  refreshData();
  expect(await screen.findByText('Thursday, 12 March')).toBeOnTheScreen();
  await waitFor(() => expect(screen.queryByText('Gym')).toBeNull());
});

test('the backup banner appears once the reminder interval has passed', async () => {
  await app.value(app.services.preferences.set('backup.reminder', { mode: 'weekly' }));
  app.goTo('2026-03-19');
  await show(app, <DashboardScreen />);
  expect(await screen.findByText('Backup is overdue. You have not verified a backup yet.')).toBeOnTheScreen();
});

test('search covers notes, tasks, habits and plans', async () => {
  const user = userEvent.setup();
  await seed();
  await show(app, <SearchScreen />);
  await user.type(screen.getByLabelText('Search everything'), 'read');
  expect(await screen.findByText('Reading list')).toBeOnTheScreen();
  expect(screen.getByText('Read')).toBeOnTheScreen();
  expect(screen.queryByText('Gym')).toBeNull();

  const [note] = await app.value(app.notes.search('Reading list'));
  await app.value(app.notes.setArchived(note?.id ?? '', true));
  await user.clear(screen.getByLabelText('Search everything'));
  await user.type(screen.getByLabelText('Search everything'), 'reading l');
  expect(await screen.findByText(/^Archived · /)).toBeOnTheScreen();
  expect(screen.getByText('Reading list')).toBeOnTheScreen();

  await user.clear(screen.getByLabelText('Search everything'));
  await user.type(screen.getByLabelText('Search everything'), 'xyzzy');
  expect(await screen.findByText('Nothing found')).toBeOnTheScreen();
});

test('statistics show totals, consistency and streaks', async () => {
  await seed();
  const [day] = await app.value(app.habits.listForDate('2026-03-11'));
  await app.value(app.habits.setCheckin(day?.habit.id ?? '', '2026-03-11', true));
  await show(app, <StatsScreen />);
  expect(await screen.findByText('Tasks: 0 · Habits: 1 · Planner: 0')).toBeOnTheScreen();
  expect(await screen.findAllByText('100% (1 of 1)')).toHaveLength(2);
  expect(await screen.findByText('Current 1 · Longest 1')).toBeOnTheScreen();
});

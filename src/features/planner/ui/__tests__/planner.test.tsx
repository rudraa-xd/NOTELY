import { userEvent, within } from '@testing-library/react-native';
import { router } from 'expo-router';
import { createTestApp, screen, show, waitFor, type TestApp } from '@/testing/app';
import { PlannerEditor } from '../planner-editor';
import { PlannerScreen } from '../planner-screen';

let app: TestApp;
beforeEach(async () => void (app = await createTestApp()));
afterEach(() => app.destroy());
const range = () => app.value(app.planner.getRange('2026-03-09', '2026-03-22'));

test('a weekly item is created, starting on its own weekday', async () => {
  const user = userEvent.setup();
  await show(app, <PlannerEditor date="2026-03-12" />);
  await user.type(screen.getByLabelText('Title'), 'Swim');
  await user.press(screen.getByRole('switch', { name: 'Repeats' }));
  await user.press(screen.getByRole('button', { name: 'Save' }));
  await waitFor(() => expect(router.back).toHaveBeenCalled());
  expect((await range()).map((o) => o.date)).toEqual(['2026-03-12', '2026-03-19']);
});

test('completing and skipping touch only the chosen day', async () => {
  const user = userEvent.setup();
  await app.value(
    app.planner.create({
      kind: 'activity',
      title: 'Walk',
      recurrence: {
        type: 'weekly',
        weekdays: 0b0000110,
        intervalWeeks: 1,
        anchorDate: '2026-03-09',
        endDate: null,
      },
    }),
  );
  const days = (await range()).map((o) => o.date);
  await show(app, <PlannerScreen />);
  const [first] = await screen.findAllByRole('checkbox', { name: /Walk/ });
  if (!first) throw new Error('no rows');
  await user.press(first);
  await waitFor(async () => expect((await range()).filter((o) => o.completed)).toHaveLength(1));
  const second = screen.getAllByRole('button', { name: /^Walk/ })[1];
  if (!second) throw new Error('one row only');
  await user.press(second);
  await user.press(await screen.findByRole('button', { name: 'Skip this day' }));
  await waitFor(async () =>
    expect((await range()).map((o) => o.date)).toEqual(days.filter((_, i) => i !== 1)),
  );
  expect(within(screen.root!).queryByText('Skip this day')).toBeNull();
});

import { render, screen, userEvent } from '@testing-library/react-native';
import TabsLayout from '../../app/(tabs)/_layout';
import { isSideways, swipeTarget } from '../tab-bar';

const NAMES = ['index', 'tasks', 'notes', 'habits', 'planner'];
const mockNavigate = jest.fn();
const mockEmit = jest.fn((_event: unknown) => ({ defaultPrevented: false }));

// Only the router is faked: it hands the layout's own tab bar the state the real navigator would.
jest.mock('expo-router/js-tabs', () => {
  const Tabs = ({ tabBar }: { tabBar: (props: object) => unknown }) =>
    tabBar({
      state: { index: 0, routes: NAMES.map((name) => ({ key: name, name })) },
      emitter: { emit: (e: unknown) => mockEmit(e) },
      navigateToTab: (key: string) => mockNavigate(key),
    });
  Tabs.Screen = () => null;
  return { Tabs };
});

test('the tab bar marks the current tab, and a press goes to another one', async () => {
  const user = userEvent.setup();
  await render(<TabsLayout />);
  expect(screen.getByRole('tab', { name: 'Today' })).toBeSelected();
  expect(screen.getByRole('tab', { name: 'Notes' })).not.toBeSelected();

  await user.press(screen.getByRole('tab', { name: 'Today' }));
  expect(mockNavigate).not.toHaveBeenCalled();

  await user.press(screen.getByRole('tab', { name: 'Notes' }));
  expect(mockEmit).toHaveBeenLastCalledWith({ type: 'tabPress', target: 'notes', canPreventDefault: true });
  expect(mockNavigate).toHaveBeenCalledWith('notes');
});

test('a swipe opens the neighbouring tab, and a scroll or a small nudge does not', () => {
  expect(isSideways(-80, 10)).toBe(true);
  expect(isSideways(40, 60)).toBe(false);
  expect(swipeTarget(1, -80, 5)).toBe(2);
  expect(swipeTarget(1, 80, 5)).toBe(0);
  expect(swipeTarget(1, 30, 5)).toBe(1);
  expect(swipeTarget(0, 80, 5)).toBe(0);
  expect(swipeTarget(4, -80, 5)).toBe(4);
});

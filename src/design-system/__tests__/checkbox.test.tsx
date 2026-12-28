import { act, render, screen, userEvent } from '@testing-library/react-native';
import { Checkbox } from '../controls';
import { ThemeProvider } from '../theme';

test('a box ticks before the write finishes, and goes back if the write fails', async () => {
  const user = userEvent.setup();
  let finish: (r: { ok: boolean }) => void = () => {};
  await render(
    <ThemeProvider mode="light">
      <Checkbox label="Done" checked={false} onChange={() => new Promise((r) => (finish = r))} />
    </ThemeProvider>,
  );
  await user.press(screen.getByRole('checkbox'));
  expect(screen.getByRole('checkbox')).toBeChecked();
  await act(async () => finish({ ok: false }));
  expect(screen.getByRole('checkbox')).not.toBeChecked();
});

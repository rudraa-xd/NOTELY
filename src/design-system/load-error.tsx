import { Button } from './controls';
import { Banner } from './layout';

/** Shown when reading fails, so a failed load never looks like an empty list. */
export function LoadError({ onRetry }: { onRetry: () => void }) {
  return (
    <Banner
      tone="danger"
      text="Could not load this. Nothing was changed."
      action={<Button kind="ghost" title="Try again" onPress={onRetry} />}
    />
  );
}

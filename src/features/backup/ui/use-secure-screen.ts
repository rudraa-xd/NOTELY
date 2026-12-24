import { requireOptionalNativeModule } from 'expo';
import { useEffect } from 'react';

const native = requireOptionalNativeModule<{ setSecure(secure: boolean): Promise<void> }>(
  'NotelySecureWindow',
);
let users = 0;

/** Keeps this screen out of screenshots, recordings and the recent-apps preview while it is open. */
export function useSecureScreen(): void {
  useEffect(() => {
    if (users++ === 0) void native?.setSecure(true);
    return () => {
      if (--users === 0) void native?.setSecure(false).catch(() => undefined);
    };
  }, []);
}

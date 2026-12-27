import { createContext } from 'react';

/** Erasing replaces the database under the whole app, so the root layout owns it. */
export const EraseContext = createContext<() => Promise<void>>(async () => undefined);

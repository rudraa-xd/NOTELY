type Metric = number | boolean;

/** Codes and counters only (SECURITY.md section 7): the types refuse free text and user content. */
export interface Logger {
  event(code: Uppercase<string>, metrics?: Record<string, Metric>): void;
}

export function createLogger(enabled: boolean): Logger {
  return {
    event(code, metrics) {
      if (enabled) console.info(`[notely] ${code}`, metrics ?? {});
    },
  };
}

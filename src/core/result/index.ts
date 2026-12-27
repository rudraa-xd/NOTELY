import type { z } from 'zod';
import type { AppError, Result } from '@/core/contracts';

export const ok = <T>(value: T): { ok: true; value: T } => ({ ok: true, value });
export const err = (
  code: AppError['code'],
  message: string = code,
  cause?: unknown,
): { ok: false; error: AppError } => ({
  ok: false,
  error: cause === undefined ? { code, message } : { code, message, cause },
});

/** Internal control flow for services and the backup engine; converted to a Result at the boundary. */
export class CodedError extends Error {
  constructor(
    readonly code: AppError['code'],
    cause?: unknown,
  ) {
    super(code, { cause });
    this.name = 'CodedError';
  }
}

function classify(e: unknown): AppError {
  if (e instanceof CodedError) return { code: e.code, message: e.code, cause: e.cause };
  const seen = [e, (e as { cause?: unknown } | null)?.cause].map((x) => String((x as Error)?.message ?? x));
  const text = seen.join(' ');
  if (/UNIQUE constraint/i.test(text)) return { code: 'CONFLICT', message: 'CONFLICT', cause: e };
  if (/constraint/i.test(text))
    return { code: 'CONSTRAINT_VIOLATION', message: 'CONSTRAINT_VIOLATION', cause: e };
  return { code: 'DB_UNAVAILABLE', message: 'DB_UNAVAILABLE', cause: e };
}

/** Runs service work and guarantees nothing is thrown across the contract boundary. */
export async function attempt<T>(work: () => T | Promise<T>): Promise<Result<T>> {
  try {
    return ok(await work());
  } catch (e) {
    return { ok: false, error: classify(e) };
  }
}

/** Zod's message can echo user input, so only the code crosses the boundary. */
export function parse<S extends z.ZodType>(schema: S, v: unknown): z.output<S> {
  const r = schema.safeParse(v);
  if (!r.success) throw new CodedError('VALIDATION_FAILED');
  return r.data;
}

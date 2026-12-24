import { z } from 'zod';
import { attempt, CodedError, parse } from '..';

test('nothing is thrown across the boundary and messages carry codes only', async () => {
  const secret = 'my private note';
  const failures = await Promise.all([
    attempt(() => {
      throw new Error(`UNIQUE constraint failed: ${secret}`);
    }),
    attempt(() => {
      throw new Error('CHECK constraint failed');
    }),
    attempt(() => {
      throw new Error('disk I/O error');
    }),
    attempt(() => parse(z.number(), secret)),
    attempt(async () => Promise.reject(new CodedError('NOT_FOUND'))),
  ]);
  expect(failures.map((f) => (f.ok ? 'OK' : f.error.code))).toEqual([
    'CONFLICT',
    'CONSTRAINT_VIOLATION',
    'DB_UNAVAILABLE',
    'VALIDATION_FAILED',
    'NOT_FOUND',
  ]);
  failures.forEach((f) => expect(f.ok ? '' : f.error.message).not.toContain(secret));
});

import { randomBytes } from 'node:crypto';
import { IdSchema } from '@/core/contracts';
import { createIdFactory } from '..';

test('UUIDv7: canonical, unique and ordered by time', () => {
  let now = 1_770_000_000_000;
  const newId = createIdFactory(
    (n) => new Uint8Array(randomBytes(n)),
    () => now++,
  );
  const ids = Array.from({ length: 2000 }, newId);
  expect(ids.every((i) => IdSchema.safeParse(i).success && i[14] === '7')).toBe(true);
  expect(new Set(ids).size).toBe(2000);
  expect([...ids].sort()).toEqual(ids);
});

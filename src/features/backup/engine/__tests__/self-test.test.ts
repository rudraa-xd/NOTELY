import { deriveKey } from '../kdf';
import type { CryptoPort } from '../ports';
import { passesKnownAnswers, withSelfTest } from '../self-test';
import { createReferenceCrypto } from '../testing/node-ports';

let real: CryptoPort;
beforeAll(async () => void (real = await createReferenceCrypto()));

test('B-04 reference libsodium matches the stored vectors', async () => {
  expect(await passesKnownAnswers(real)).toBe(true);
});

test.each<[string, (c: CryptoPort) => Partial<CryptoPort>]>([
  ['wrong KDF output', () => ({ deriveKey: async () => new Uint8Array(32) })],
  ['associated data ignored', (c) => ({ streamPull: (s, x) => c.streamPull(s, x, null) })],
  ['final tag dropped', (c) => ({ streamPush: (s, x, ad) => c.streamPush(s, x, ad, false) })],
  ['constant random numbers', () => ({ randomBytes: (n) => new Uint8Array(n) })],
  [
    'no authentication',
    (c) => ({ streamPull: (s, x, ad) => c.streamPull(s, x, ad) ?? { chunk: x, tag: 'message' } }),
  ],
])('a binding with %s is refused before any crypto operation runs', async (_name, broken) => {
  const c = withSelfTest({ ...real, ...broken(real) });
  // Synchronous stream/random primitives must refuse to run before verification succeeds.
  expect(() => c.randomBytes(16)).toThrow('CRYPTO_UNAVAILABLE');
  expect(() => c.streamInitPush(new Uint8Array(32))).toThrow('CRYPTO_UNAVAILABLE');
  await expect(c.ensureVerified()).rejects.toMatchObject({ code: 'CRYPTO_UNAVAILABLE' });
  await expect(
    deriveKey(c, 'x'.repeat(12), new Uint8Array(16), { opslimit: 2, memlimitBytes: 8192 }),
  ).rejects.toMatchObject({ code: 'CRYPTO_UNAVAILABLE' });
  expect(() => c.randomBytes(16)).toThrow('CRYPTO_UNAVAILABLE');
  expect(() => c.streamInitPush(new Uint8Array(32))).toThrow('CRYPTO_UNAVAILABLE');
  expect(() => c.streamInitPull(new Uint8Array(32), new Uint8Array(24))).toThrow('CRYPTO_UNAVAILABLE');
});

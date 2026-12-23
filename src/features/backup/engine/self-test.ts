import { CodedError } from '@/core/result';
import type { CryptoPort } from './ports';

const bytes = (hex: string) => Uint8Array.from(hex.match(/../g) ?? [], (h) => parseInt(h, 16));
const text = (s: string) => new TextEncoder().encode(s);
const same = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((x, i) => x === b[i]);

/** Produced by official libsodium 1.0.22 on Node. Small Argon2id memory keeps the test in milliseconds. */
const VECTOR = {
  key: bytes('9c687cd656e9456f96bf3faa7fda5623ec5761ee524b89737b66b1923c4c707e'),
  header: bytes('c2173da83926a43109e53b606bcc93dbeab523d4800e720e'),
  first: bytes('4b4c35745452430b0bb8befbdbb667c6cb4f2ea0a4a5'),
  last: bytes('944d3be63d5a27eb94b3ee6f8d799ae1893505b9ff'),
};

/** TESTING.md B-04: does this binding produce exactly what reference libsodium produces? */
export async function passesKnownAnswers(c: CryptoPort): Promise<boolean> {
  const salt = Uint8Array.from({ length: 16 }, (_, i) => i);
  if (!same(await c.deriveKey(text('notely known answer'), salt, 2, 8 * 1024 * 1024), VECTOR.key))
    return false;
  const pull = c.streamInitPull(VECTOR.key.slice(), VECTOR.header);
  const a = c.streamPull(pull, VECTOR.first, text('prefix'));
  const b = c.streamPull(pull, VECTOR.last, null);
  if (!a || a.tag !== 'message' || !same(a.chunk, text('first'))) return false;
  if (!b || b.tag !== 'final' || !same(b.chunk, text('last'))) return false;

  const tampered = VECTOR.first.slice();
  tampered[3] = (tampered[3] ?? 0) ^ 1;
  if (c.streamPull(c.streamInitPull(VECTOR.key.slice(), VECTOR.header), tampered, text('prefix')))
    return false;

  const push = c.streamInitPush(VECTOR.key.slice());
  const sealed = c.streamPush(push.state, text('round trip'), null, true);
  const back = c.streamPull(c.streamInitPull(VECTOR.key.slice(), push.header), sealed, null);
  return (
    back?.tag === 'final' &&
    same(back.chunk, text('round trip')) &&
    !same(c.randomBytes(16), c.randomBytes(16))
  );
}

/** Every backup operation starts by deriving a key, so nothing runs on a binding that fails its vectors. */
export function withSelfTest(c: CryptoPort): CryptoPort {
  let passed: Promise<boolean> | null = null;
  return {
    ...c,
    async deriveKey(...args) {
      passed ??= passesKnownAnswers(c).catch(() => false);
      if (!(await passed)) throw new CodedError('CRYPTO_UNAVAILABLE');
      return c.deriveKey(...args);
    },
  };
}

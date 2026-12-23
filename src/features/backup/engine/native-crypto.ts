import { requireOptionalNativeModule } from 'expo';
import type { CryptoPort } from './ports';
import { withSelfTest } from './self-test';

interface NativeStream {
  readonly header: Uint8Array;
  push(chunk: Uint8Array, ad: Uint8Array | null, final: boolean): Uint8Array;
  /** Tag byte followed by the plaintext, or null when authentication fails. */
  pull(cipher: Uint8Array, ad: Uint8Array | null): Uint8Array | null;
  close(): void;
}
interface NativeSodium {
  version(): string;
  randomBytes(n: number): Uint8Array;
  deriveKey(passphrase: Uint8Array, salt: Uint8Array, ops: number, mem: number): Promise<Uint8Array>;
  openPush(key: Uint8Array): NativeStream;
  openPull(key: Uint8Array, header: Uint8Array): NativeStream;
}

const PINNED_VERSION = '1.0.22';
const TAG_MESSAGE = 0;
const TAG_FINAL = 3;

/** ADR-020: official libsodium through modules/notely-sodium. Null when this build does not contain it. */
export function createNativeCrypto(): CryptoPort | null {
  const native = requireOptionalNativeModule<NativeSodium>('NotelySodium');
  if (!native || native.version() !== PINNED_VERSION) return null;
  return withSelfTest({
    randomBytes: (n) => native.randomBytes(n),
    deriveKey: (pass, salt, ops, mem) => native.deriveKey(pass, salt, ops, mem),
    streamInitPush: (key) => {
      const state = native.openPush(key);
      return { state, header: state.header };
    },
    streamPush: (state, chunk, ad, final) => {
      const stream = state as NativeStream;
      const sealed = stream.push(chunk, ad, final);
      if (final) stream.close();
      return sealed;
    },
    streamInitPull: (key, header) => native.openPull(key, header),
    streamPull: (state, ciphertext, ad) => {
      const stream = state as NativeStream;
      const opened = stream.pull(ciphertext, ad);
      if (!opened) {
        stream.close();
        return null;
      }
      const tag = opened[0];
      if (tag === TAG_FINAL) stream.close();
      return {
        chunk: opened.subarray(1),
        tag: tag === TAG_FINAL ? 'final' : tag === TAG_MESSAGE ? 'message' : 'other',
      };
    },
    wipe: (b) => void b.fill(0),
  });
}

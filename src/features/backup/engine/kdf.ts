import { CodedError, err, ok } from '@/core/result';
import type { Result } from '@/core/contracts';
import { LIMITS } from './format';
import type { CryptoPort } from './ports';

export const MIN_PASSPHRASE = 12;
export interface KdfParams {
  opslimit: number;
  memlimitBytes: number;
}

const normalize = (p: string) => p.normalize('NFKC');

export function validatePassphrase(p: string): Result<void> {
  return [...normalize(p)].length >= MIN_PASSPHRASE ? ok(undefined) : err('PASSPHRASE_TOO_SHORT');
}

export async function deriveKey(
  crypto: CryptoPort,
  passphrase: string,
  salt: Uint8Array,
  p: KdfParams,
): Promise<Uint8Array> {
  const bytes = new TextEncoder().encode(normalize(passphrase));
  try {
    return await crypto.deriveKey(bytes, salt, p.opslimit, p.memlimitBytes);
  } catch (e) {
    if (e instanceof CodedError) throw e;
    throw new CodedError('KDF_RESOURCE_FAILURE', e);
  } finally {
    crypto.wipe(bytes);
  }
}

/** ADR-004: aim for 0.5–1.0 s on this device, inside the creation floor and ceiling. */
export async function calibrate(crypto: CryptoPort, now: () => number): Promise<KdfParams> {
  const floor: KdfParams = { opslimit: LIMITS.ops.min, memlimitBytes: LIMITS.mem.min };
  const start = now();
  await deriveKey(crypto, 'calibration only', new Uint8Array(16), floor);
  const perPass = Math.max(1, now() - start) / floor.opslimit;
  // Argon2id cost is linear in passes and in memory. Prefer memory, which hurts attackers more.
  const memlimitBytes = perPass * 2 * LIMITS.ops.min <= 1000 ? LIMITS.mem.createMax : LIMITS.mem.min;
  const cost = perPass * (memlimitBytes / LIMITS.mem.min);
  const wanted = Math.floor(750 / cost);
  return { memlimitBytes, opslimit: Math.min(LIMITS.ops.createMax, Math.max(LIMITS.ops.min, wanted)) };
}

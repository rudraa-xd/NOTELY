import { v7 } from 'uuid';
import type { Id } from '@/core/contracts';

export type RandomBytes = (n: number) => Uint8Array;

/** ADR-012: UUIDv7 everywhere. Randomness and time are injected so tests stay deterministic. */
export function createIdFactory(randomBytes: RandomBytes, now: () => number): () => Id {
  return () => v7({ random: randomBytes(16), msecs: now() });
}

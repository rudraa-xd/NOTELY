/** ADR-003: the only way the engine reaches cryptography. Implemented over an approved library only. */
export interface CryptoPort {
  /** Runs and caches the known-answer self-test; rejects with CRYPTO_UNAVAILABLE if broken. */
  ensureVerified(): Promise<void>;
  randomBytes(n: number): Uint8Array;
  /** Argon2id (argon2id13), 32-byte output. Throws when memory or time limits cannot be met. */
  deriveKey(
    passphraseUtf8: Uint8Array,
    salt: Uint8Array,
    opslimit: number,
    memlimitBytes: number,
  ): Promise<Uint8Array>;
  streamInitPush(key: Uint8Array): { state: unknown; header: Uint8Array };
  streamPush(state: unknown, chunk: Uint8Array, ad: Uint8Array | null, final: boolean): Uint8Array;
  streamInitPull(key: Uint8Array, header: Uint8Array): unknown;
  /** Returns null when authentication fails. */
  streamPull(
    state: unknown,
    ciphertext: Uint8Array,
    ad: Uint8Array | null,
  ): { chunk: Uint8Array; tag: 'message' | 'final' | 'other' } | null;
  wipe(buffer: Uint8Array): void;
}

export interface ByteReader {
  read(length: number): Promise<Uint8Array>;
  close(): void;
}
export interface ByteWriter {
  write(bytes: Uint8Array): Promise<void>;
  close(): void;
}

/** App-private storage. `move` is an atomic rename when the destination does not exist. */
export interface EngineFiles {
  exists(path: string): boolean;
  size(path: string): number;
  openRead(path: string): ByteReader;
  create(path: string): ByteWriter;
  move(from: string, to: string): void;
  moveDir(from: string, to: string): void;
  remove(path: string): void;
  removeDir(dir: string): void;
  /** Removes the database and its -wal/-shm/-journal companions. */
  removeDatabase(path: string): void;
  list(dir: string): string[];
  ensureDir(dir: string): void;
  readText(path: string): string;
  writeText(path: string, text: string): void;
  freeBytes(): number;
}

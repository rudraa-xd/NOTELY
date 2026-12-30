import fs from 'node:fs';
import { dirname } from 'node:path';
import sodium from 'libsodium-wrappers-sumo';
import type { CryptoPort, EngineFiles } from '../ports';
import { withSelfTest } from '../self-test';

/** Official libsodium (WASM build), dev-only. The app never bundles this file. */
export async function createReferenceCrypto(): Promise<CryptoPort> {
  await sodium.ready;
  const s = sodium;
  const wrapped = withSelfTest({
    randomBytes: (n) => s.randombytes_buf(n),
    deriveKey: async (pass, salt, ops, mem) =>
      s.crypto_pwhash(32, pass, salt, ops, mem, s.crypto_pwhash_ALG_ARGON2ID13),
    streamInitPush: (key) => s.crypto_secretstream_xchacha20poly1305_init_push(key),
    streamPush: (state, chunk, ad, final) =>
      s.crypto_secretstream_xchacha20poly1305_push(
        state as never,
        chunk,
        ad,
        final
          ? s.crypto_secretstream_xchacha20poly1305_TAG_FINAL
          : s.crypto_secretstream_xchacha20poly1305_TAG_MESSAGE,
      ),
    streamInitPull: (key, header) => s.crypto_secretstream_xchacha20poly1305_init_pull(header, key),
    streamPull: (state, cipher, ad) => {
      const r = s.crypto_secretstream_xchacha20poly1305_pull(state as never, cipher, ad);
      if (!r) return null;
      const tag =
        r.tag === s.crypto_secretstream_xchacha20poly1305_TAG_FINAL
          ? 'final'
          : r.tag === s.crypto_secretstream_xchacha20poly1305_TAG_MESSAGE
            ? 'message'
            : 'other';
      return { chunk: r.message, tag };
    },
    wipe: (b) => s.memzero(b),
  });
  await wrapped.ensureVerified();
  return wrapped;
}

/** `beforeOp` runs before every mutation, so tests can kill the process at any point. */
export function createNodeFiles(
  o: { beforeOp?: (op: string) => void; freeBytes?: () => number } = {},
): EngineFiles {
  const op = (name: string) => o.beforeOp?.(name);
  const rm = (p: string) => fs.rmSync(p, { force: true });
  return {
    exists: fs.existsSync,
    size: (p) => fs.statSync(p).size,
    openRead: (p) => {
      const fd = fs.openSync(p, 'r');
      return {
        read: async (n) => {
          const b = new Uint8Array(n);
          return b.subarray(0, fs.readSync(fd, b, 0, n, null));
        },
        close: () => fs.closeSync(fd),
      };
    },
    create: (p) => {
      op(`create ${p}`);
      const fd = fs.openSync(p, 'w');
      return {
        write: async (b) => {
          op(`write ${p}`);
          fs.writeSync(fd, b);
        },
        close: () => fs.closeSync(fd),
      };
    },
    move: (from, to) => {
      op(`move ${to}`);
      // Same two steps as Android's overwrite: delete the destination, then rename.
      if (fs.existsSync(to)) {
        rm(to);
        op(`rename ${to}`);
      }
      fs.renameSync(from, to);
    },
    moveDir: (from, to) => {
      op(`moveDir ${to}`);
      if (fs.existsSync(to)) {
        fs.rmSync(to, { recursive: true, force: true });
        op(`renameDir ${to}`);
      }
      if (!fs.existsSync(from)) return;
      fs.mkdirSync(dirname(to), { recursive: true });
      fs.renameSync(from, to);
    },
    remove: (p) => {
      op(`remove ${p}`);
      rm(p);
    },
    removeDir: (d) => {
      op(`removeDir ${d}`);
      fs.rmSync(d, { recursive: true, force: true });
    },
    removeDatabase: (p) => {
      op(`removeDatabase ${p}`);
      for (const suffix of ['', '-wal', '-shm', '-journal']) rm(p + suffix);
    },
    list: (d) => (fs.existsSync(d) ? fs.readdirSync(d).map((f) => `${d}/${f}`) : []),
    ensureDir: (d) => void fs.mkdirSync(d, { recursive: true }),
    readText: (p) => fs.readFileSync(p, 'utf8'),
    writeText: (p, t) => {
      op(`writeText ${p}`);
      fs.mkdirSync(dirname(p), { recursive: true });
      fs.writeFileSync(p, t);
    },
    freeBytes: o.freeBytes ?? (() => 10 ** 12),
  };
}

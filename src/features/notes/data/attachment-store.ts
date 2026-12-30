import {
  MAX_ATTACHMENT_BYTES,
  type AttachmentMime,
  type CancelToken,
  type Id,
  type Progress,
} from '@/core/contracts';
import type { DbKeyStore } from '@/core/db/db-gate';
import { CodedError } from '@/core/result';
import {
  CHUNK_OVERHEAD,
  DEFAULT_CHUNK,
  fromBase64,
  readUint32,
  toBase64,
  uint32,
} from '@/features/backup/engine/format';
import type { ByteReader, CryptoPort, EngineFiles } from '@/features/backup/engine/ports';
import { createSha256 } from './sha256';

const KEY_HEX_RE = /^[0-9a-f]{64}$/;
const toHex = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
const fromHex = (h: string) => Uint8Array.from(h.match(/../g) ?? [], (x) => parseInt(x, 16));

export const attachmentAd = (attachmentId: Id, noteId: Id, mimeType: AttachmentMime): Uint8Array =>
  new TextEncoder().encode(`notely-att-v1|${attachmentId}|${noteId}|${mimeType}`);

export interface AttachmentStoreDeps {
  crypto: CryptoPort | null;
  files: EngineFiles;
  keys: DbKeyStore;
  dir: string;
}

export interface EncryptedAttachmentMeta {
  byteSize: number;
  sha256: string;
  streamHeaderB64: string;
}

export interface AttachmentStore {
  dir: string;
  encPath(id: Id): string;
  partialPath(id: Id): string;
  hasAnyEncryptedFiles(): boolean;
  /** Returns hex key only after CryptoPort self-test passes. Never creates over existing attachments. */
  resolveKey(hasExistingAttachments: boolean): Promise<Uint8Array>;
  requireExistingKey(): Promise<Uint8Array>;
  encryptFromReader(a: {
    id: Id;
    noteId: Id;
    mimeType: AttachmentMime;
    reader: ByteReader;
    totalBytes: number;
    hasExistingAttachments: boolean;
    onProgress?: ((p: Progress) => void) | undefined;
    cancel?: CancelToken | undefined;
  }): Promise<EncryptedAttachmentMeta>;
  encryptFromChunks(a: {
    id: Id;
    noteId: Id;
    mimeType: AttachmentMime;
    expectedSize: number;
    expectedSha256: string;
    hasExistingAttachments: boolean;
    chunks: AsyncIterable<Uint8Array>;
  }): Promise<EncryptedAttachmentMeta>;
  decryptToChunks(a: {
    id: Id;
    noteId: Id;
    mimeType: AttachmentMime;
    streamHeaderB64: string;
    expectedSize: number;
    expectedSha256: string;
    onChunk: (chunk: Uint8Array) => void | Promise<void>;
  }): Promise<void>;
  removeFiles(id: Id): void;
  sweepOrphans(knownIds: Set<string>): number;
  totalEncryptedBytes(): number;
  wipeAll(removeKey: boolean): Promise<void>;
}

export function createAttachmentStore(deps: AttachmentStoreDeps): AttachmentStore {
  const { files, keys, dir } = deps;
  const encPath = (id: Id) => `${dir}/${id}.enc`;
  const partialPath = (id: Id) => `${dir}/${id}.enc.partial`;

  async function requireCrypto(): Promise<CryptoPort> {
    if (!deps.crypto) throw new CodedError('CRYPTO_UNAVAILABLE');
    await deps.crypto.ensureVerified();
    return deps.crypto;
  }

  function hasAnyEncryptedFiles(): boolean {
    return files.list(dir).some((p) => p.endsWith('.enc'));
  }

  async function resolveKey(hasExistingAttachments: boolean): Promise<Uint8Array> {
    const crypto = await requireCrypto();
    const stored = await keys.read();
    if (stored) {
      if (!KEY_HEX_RE.test(stored)) throw new CodedError('ATTACHMENT_KEY_MISSING');
      return fromHex(stored);
    }
    if (hasExistingAttachments || hasAnyEncryptedFiles()) {
      throw new CodedError('ATTACHMENT_KEY_MISSING');
    }
    const raw = crypto.randomBytes(32);
    const hex = toHex(raw);
    try {
      await keys.write(hex);
      if ((await keys.read()) !== hex) throw new CodedError('ATTACHMENT_KEY_MISSING');
      return raw;
    } catch (e) {
      crypto.wipe(raw);
      throw e instanceof CodedError ? e : new CodedError('ATTACHMENT_KEY_MISSING', e);
    }
  }

  async function requireExistingKey(): Promise<Uint8Array> {
    await requireCrypto();
    const stored = await keys.read();
    if (!stored || !KEY_HEX_RE.test(stored)) throw new CodedError('ATTACHMENT_KEY_MISSING');
    return fromHex(stored);
  }

  async function encryptChunks(a: {
    id: Id;
    noteId: Id;
    mimeType: AttachmentMime;
    key: Uint8Array;
    crypto: CryptoPort;
    targetPath: string;
    nextChunk: () => Promise<Uint8Array>;
    totalBytes: number | null;
    onProgress?: ((p: Progress) => void) | undefined;
    cancel?: CancelToken | undefined;
  }): Promise<EncryptedAttachmentMeta> {
    files.ensureDir(dir);
    const out = files.create(a.targetPath);
    const { state, header } = a.crypto.streamInitPush(a.key);
    const ad = attachmentAd(a.id, a.noteId, a.mimeType);
    const sha = createSha256();
    let byteSize = 0;
    let first = true;

    try {
      let pending = await a.nextChunk();
      for (;;) {
        if (a.cancel?.cancelled) throw new CodedError('CANCELLED');
        if (pending.length === 0) {
          if (byteSize === 0) throw new CodedError('VALIDATION_FAILED');
          break;
        }
        const next = await a.nextChunk();
        const isFinal = next.length === 0;
        byteSize += pending.length;
        if (byteSize > MAX_ATTACHMENT_BYTES) throw new CodedError('ATTACHMENT_TOO_LARGE');
        sha.update(pending);
        const sealed = a.crypto.streamPush(state, pending, first ? ad : null, isFinal);
        first = false;
        await out.write(uint32(sealed.length));
        await out.write(sealed);
        a.onProgress?.({ phase: 'encrypting', done: byteSize, total: a.totalBytes });
        if (isFinal) break;
        pending = next;
      }
      return { byteSize, sha256: sha.digestHex(), streamHeaderB64: toBase64(header) };
    } finally {
      out.close();
    }
  }

  return {
    dir,
    encPath,
    partialPath,
    hasAnyEncryptedFiles,
    resolveKey,
    requireExistingKey,
    async encryptFromReader(a) {
      const crypto = await requireCrypto();
      if (a.totalBytes <= 0) throw new CodedError('VALIDATION_FAILED');
      if (a.totalBytes > MAX_ATTACHMENT_BYTES) throw new CodedError('ATTACHMENT_TOO_LARGE');
      const key = await resolveKey(a.hasExistingAttachments);
      const partial = partialPath(a.id);
      const target = encPath(a.id);
      try {
        const meta = await encryptChunks({
          id: a.id,
          noteId: a.noteId,
          mimeType: a.mimeType,
          key,
          crypto,
          targetPath: partial,
          nextChunk: () => a.reader.read(DEFAULT_CHUNK),
          totalBytes: a.totalBytes,
          onProgress: a.onProgress,
          cancel: a.cancel,
        });
        files.remove(target);
        files.move(partial, target);
        return meta;
      } catch (e) {
        files.remove(partial);
        files.remove(target);
        throw e;
      } finally {
        crypto.wipe(key);
      }
    },
    async encryptFromChunks(a) {
      const crypto = await requireCrypto();
      if (a.expectedSize <= 0 || a.expectedSize > MAX_ATTACHMENT_BYTES) {
        throw new CodedError('MALFORMED_RECORD');
      }
      const key = await resolveKey(a.hasExistingAttachments);
      const partial = partialPath(a.id);
      const target = encPath(a.id);
      const it = a.chunks[Symbol.asyncIterator]();
      let buf = new Uint8Array(0);
      const nextChunk = async (): Promise<Uint8Array> => {
        while (buf.length < DEFAULT_CHUNK) {
          const step = await it.next();
          if (step.done) break;
          if (step.value.length === 0) continue;
          const merged = new Uint8Array(buf.length + step.value.length);
          merged.set(buf, 0);
          merged.set(step.value, buf.length);
          buf = merged;
        }
        if (buf.length === 0) return new Uint8Array(0);
        const take = Math.min(DEFAULT_CHUNK, buf.length);
        const out = buf.subarray(0, take);
        buf = buf.subarray(take);
        return out;
      };
      try {
        const meta = await encryptChunks({
          id: a.id,
          noteId: a.noteId,
          mimeType: a.mimeType,
          key,
          crypto,
          targetPath: partial,
          nextChunk,
          totalBytes: a.expectedSize,
        });
        if (meta.byteSize !== a.expectedSize || meta.sha256 !== a.expectedSha256) {
          throw new CodedError('ATTACHMENT_CORRUPT');
        }
        files.remove(target);
        files.move(partial, target);
        return meta;
      } catch (e) {
        files.remove(partial);
        files.remove(target);
        throw e;
      } finally {
        crypto.wipe(key);
      }
    },
    async decryptToChunks(a) {
      const crypto = await requireCrypto();
      const path = encPath(a.id);
      if (!files.exists(path)) throw new CodedError('ATTACHMENT_MISSING');
      const key = await requireExistingKey();
      const reader = files.openRead(path);
      try {
        const header = fromBase64(a.streamHeaderB64);
        if (header.length !== 24) throw new CodedError('ATTACHMENT_CORRUPT');
        const state = crypto.streamInitPull(key, header);
        const ad = attachmentAd(a.id, a.noteId, a.mimeType);
        const sha = createSha256();
        let total = 0;
        let sawFinal = false;

        for (let first = true; ; first = false) {
          const lenBytes = await reader.read(4);
          if (lenBytes.length === 0) break;
          if (lenBytes.length < 4) throw new CodedError('ATTACHMENT_CORRUPT');
          const len = readUint32(lenBytes);
          if (len < CHUNK_OVERHEAD || len > DEFAULT_CHUNK + CHUNK_OVERHEAD) {
            throw new CodedError('ATTACHMENT_CORRUPT');
          }
          const sealed = await reader.read(len);
          if (sealed.length < len) throw new CodedError('ATTACHMENT_CORRUPT');
          const opened = crypto.streamPull(state, sealed, first ? ad : null);
          if (!opened || opened.tag === 'other') throw new CodedError('ATTACHMENT_CORRUPT');
          try {
            total += opened.chunk.length;
            if (total > MAX_ATTACHMENT_BYTES) throw new CodedError('ATTACHMENT_CORRUPT');
            sha.update(opened.chunk);
            await a.onChunk(opened.chunk);
          } finally {
            crypto.wipe(opened.chunk);
          }
          if (opened.tag === 'final') {
            sawFinal = true;
            break;
          }
        }
        if (!sawFinal || (await reader.read(1)).length > 0) throw new CodedError('ATTACHMENT_CORRUPT');
        if (total !== a.expectedSize || sha.digestHex() !== a.expectedSha256) {
          throw new CodedError('ATTACHMENT_CORRUPT');
        }
      } finally {
        reader.close();
        crypto.wipe(key);
      }
    },
    removeFiles(id) {
      files.remove(partialPath(id));
      files.remove(encPath(id));
    },
    sweepOrphans(knownIds) {
      let removed = 0;
      for (const path of files.list(dir)) {
        const name = path.split('/').pop() ?? '';
        if (name.endsWith('.partial')) {
          files.remove(path);
          removed++;
          continue;
        }
        if (name.endsWith('.enc')) {
          const id = name.slice(0, -4);
          if (!knownIds.has(id)) {
            files.remove(path);
            removed++;
          }
        }
      }
      return removed;
    },
    totalEncryptedBytes() {
      let total = 0;
      for (const path of files.list(dir)) {
        if (path.endsWith('.enc')) total += files.size(path);
      }
      return total;
    },
    async wipeAll(removeKey) {
      for (const path of files.list(dir)) files.remove(path);
      if (removeKey) await keys.remove();
    },
  };
}

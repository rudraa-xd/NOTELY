import * as DocumentPicker from 'expo-document-picker';
import { Directory, File, FileMode, Paths } from 'expo-file-system';
import type { BackupFileGateway, FileError, FileGatewayError, Result } from '@/core/contracts';

const BLOCK = 1024 * 1024;
const MIME = 'application/octet-stream';
const MESSAGES: Record<FileError, string> = {
  USER_CANCELLED: 'No location was chosen.',
  PERMISSION_DENIED: 'Android did not allow access to that location.',
  WRITE_FAILED: 'The file could not be saved there.',
  READ_FAILED: 'The file could not be read.',
  DESTINATION_UNAVAILABLE: 'That location is no longer available.',
  SIZE_MISMATCH: 'The saved file is incomplete.',
  FILE_TOO_LARGE: 'This file is larger than 25 MB.',
};
const fail = (code: FileError): { ok: false; error: FileGatewayError } => ({
  ok: false,
  error: { code, message: MESSAGES[code] },
});
const isCancel = (e: unknown) => /cancel/i.test(String(e));

/** Copies block by block, so a large archive never sits in memory. */
async function copy(from: File, to: File, side: { failed: FileError }): Promise<number> {
  side.failed = 'READ_FAILED';
  const source = from.open(FileMode.ReadOnly);
  try {
    side.failed = 'WRITE_FAILED';
    const target = to.open(FileMode.WriteOnly);
    try {
      for (let total = 0; ;) {
        side.failed = 'READ_FAILED';
        const block = await source.readBytes(BLOCK);
        if (block.length === 0) return total;
        side.failed = 'WRITE_FAILED';
        await target.writeBytes(block);
        total += block.length;
      }
    } finally {
      target.close();
    }
  } finally {
    source.close();
  }
}
function discard(f: File) {
  try {
    if (f.exists) f.delete();
  } catch {
    // Best effort: the caller already reports the failure that matters.
  }
}

/** Moves bytes between app-private cache and a place the user picked. Never looks inside the file. */
export function createFileGateway(
  cacheDir: Directory = new Directory(Paths.cache, 'backup'),
): BackupFileGateway {
  const inCache = (name: string) => {
    cacheDir.create({ intermediates: true, idempotent: true });
    const f = new File(cacheDir, name);
    f.create({ overwrite: true });
    return f;
  };
  async function intoCache(uri: string, name: string): Promise<Result<File, FileGatewayError>> {
    const side: { failed: FileError } = { failed: 'READ_FAILED' };
    let target: File | null = null;
    try {
      target = inCache(name);
      const source = new File(uri);
      const bytes = await copy(source, target, side);
      if (bytes === 0) throw new Error('empty');
      return { ok: true, value: target };
    } catch {
      if (target) discard(target);
      return fail(side.failed);
    }
  }
  const toPath = (f: File) => decodeURIComponent(f.uri.replace(/^file:\/\//, ''));

  return {
    async chooseDestination(suggestedName) {
      try {
        const folder = await Directory.pickDirectoryAsync();
        const target = folder.createFile(suggestedName, MIME);
        return { ok: true, value: { displayName: target.name, opaqueUri: target.uri } };
      } catch (e) {
        return fail(isCancel(e) ? 'USER_CANCELLED' : 'PERMISSION_DENIED');
      }
    },
    async copyCacheFileToDestination(cachePath, dest) {
      const source = new File(`file://${cachePath}`);
      const target = new File(dest.opaqueUri);
      const side: { failed: FileError } = { failed: 'DESTINATION_UNAVAILABLE' };
      try {
        if (!target.exists) return fail('DESTINATION_UNAVAILABLE');
        const bytesWritten = await copy(source, target, side);
        if (bytesWritten !== source.size || target.size !== source.size) {
          discard(target);
          return fail('SIZE_MISMATCH');
        }
        return { ok: true, value: { bytesWritten } };
      } catch {
        discard(target);
        return fail(side.failed);
      }
    },
    async chooseSourceFile() {
      try {
        const picked = await DocumentPicker.getDocumentAsync({ copyToCacheDirectory: false });
        const asset = picked.canceled ? undefined : picked.assets[0];
        if (!asset) return fail('USER_CANCELLED');
        const r = await intoCache(asset.uri, 'incoming.notelybak');
        return r.ok
          ? {
              ok: true,
              value: { cachePath: toPath(r.value), displayName: asset.name, sizeBytes: r.value.size },
            }
          : r;
      } catch (e) {
        return fail(isCancel(e) ? 'USER_CANCELLED' : 'READ_FAILED');
      }
    },
    async readBackFromDestination(dest) {
      const r = await intoCache(dest.opaqueUri, 'readback.notelybak');
      return r.ok ? { ok: true, value: { cachePath: toPath(r.value) } } : r;
    },
    async deleteCacheFile(cachePath) {
      try {
        const f = new File(`file://${cachePath}`);
        if (f.exists) f.delete();
        return { ok: true, value: undefined };
      } catch {
        return fail('WRITE_FAILED');
      }
    },
  };
}

import * as DocumentPicker from 'expo-document-picker';
import { Directory, File, FileMode, Paths } from 'expo-file-system';
import {
  MAX_ATTACHMENT_BYTES,
  type FileError,
  type FileGatewayError,
  type NoteAttachmentGateway,
  type PickedAttachmentFile,
  type Result,
} from '@/core/contracts';

const BLOCK = 1024 * 1024;
const MESSAGES: Record<FileError, string> = {
  USER_CANCELLED: 'No file was chosen.',
  PERMISSION_DENIED: 'Android did not allow access to that file.',
  WRITE_FAILED: 'The file could not be copied.',
  READ_FAILED: 'The file could not be read.',
  DESTINATION_UNAVAILABLE: 'That location is no longer available.',
  SIZE_MISMATCH: 'The copied file is incomplete.',
  FILE_TOO_LARGE: 'Files must be 25 MB or smaller.',
};

const fail = (code: FileError): { ok: false; error: FileGatewayError } => ({
  ok: false,
  error: { code, message: MESSAGES[code] },
});
const isCancel = (e: unknown) => /cancel/i.test(String(e));

function discard(f: File) {
  try {
    if (f.exists) f.delete();
  } catch {
    // Best-effort cache cleanup
  }
}

export function createAttachmentGateway(
  cacheDir: Directory = new Directory(Paths.cache, 'attachments'),
): NoteAttachmentGateway {
  let seq = 0;

  async function pick(types: string[]): Promise<Result<PickedAttachmentFile, FileGatewayError>> {
    try {
      const picked = await DocumentPicker.getDocumentAsync({
        type: types,
        copyToCacheDirectory: false,
        multiple: false,
      });
      const asset = picked.canceled ? undefined : picked.assets[0];
      if (!asset) return fail('USER_CANCELLED');
      if (asset.size !== undefined && asset.size > MAX_ATTACHMENT_BYTES) {
        return fail('FILE_TOO_LARGE');
      }

      cacheDir.create({ intermediates: true, idempotent: true });
      const target = new File(cacheDir, `picked-${++seq}.tmp`);
      target.create({ overwrite: true });
      const source = new File(asset.uri);

      try {
        const reader = source.open(FileMode.ReadOnly);
        try {
          const writer = target.open(FileMode.WriteOnly);
          try {
            let total = 0;
            for (;;) {
              const block = await reader.readBytes(BLOCK);
              if (block.length === 0) break;
              total += block.length;
              if (total > MAX_ATTACHMENT_BYTES) {
                throw new Error('FILE_TOO_LARGE');
              }
              await writer.writeBytes(block);
            }
            if (total === 0) return fail('READ_FAILED');
            return {
              ok: true,
              value: {
                cachePath: decodeURIComponent(target.uri.replace(/^file:\/\//, '')),
                displayName: asset.name,
                mimeType: asset.mimeType ?? null,
                byteSize: total,
              },
            };
          } finally {
            writer.close();
          }
        } finally {
          reader.close();
        }
      } catch (err) {
        discard(target);
        if (err instanceof Error && err.message === 'FILE_TOO_LARGE') return fail('FILE_TOO_LARGE');
        return fail('READ_FAILED');
      }
    } catch (e) {
      return fail(isCancel(e) ? 'USER_CANCELLED' : 'READ_FAILED');
    }
  }

  return {
    pickImage: () => pick(['image/jpeg', 'image/png', 'image/webp']),
    pickPdf: () => pick(['application/pdf']),
    async deletePickedCacheFile(cachePath) {
      try {
        const f = new File(cachePath.startsWith('file://') ? cachePath : `file://${cachePath}`);
        if (f.exists) f.delete();
      } catch {
        // Best-effort cleanup
      }
    },
  };
}

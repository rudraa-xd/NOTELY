import { requireOptionalNativeModule } from 'expo';
import type { AppErrorCode } from '@/core/contracts';
import { CodedError } from '@/core/result';
import type { PdfOpener } from '@/features/notes/data/attachment-service';

interface OpenResult {
  ok: boolean;
  code?: AppErrorCode;
}
interface NativeOpenPdfParams {
  encPath: string;
  keyHex: string;
  streamHeaderB64: string;
  attachmentId: string;
  noteId: string;
  mimeType: string;
  sha256: string;
  byteSize: number;
  fileName: string;
}
interface NativePdfViewer {
  openPdf(params: NativeOpenPdfParams): Promise<OpenResult>;
  revokeAll(): void;
}

const toHex = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');

export function createNativePdfOpener(): (PdfOpener & { revokeAll(): void }) | null {
  const native = requireOptionalNativeModule<NativePdfViewer>('NotelyPdfViewer');
  if (!native) return null;
  return {
    async openPdf(a) {
      const res = await native.openPdf({
        encPath: a.encPath,
        keyHex: toHex(a.key),
        streamHeaderB64: a.streamHeaderB64,
        attachmentId: a.attachmentId,
        noteId: a.noteId,
        mimeType: a.mimeType,
        sha256: a.sha256,
        byteSize: a.byteSize,
        fileName: a.fileName,
      });
      if (!res.ok) throw new CodedError(res.code ?? 'NO_VIEWER_APP');
    },
    revokeAll: () => native.revokeAll(),
  };
}

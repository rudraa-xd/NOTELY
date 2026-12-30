import type { AttachmentKind, AttachmentMime } from '@/core/contracts';
import { CodedError } from '@/core/result';

export interface SniffedAttachment {
  kind: AttachmentKind;
  mimeType: AttachmentMime;
  fileName: string;
}

const MIME_TO_EXT: Record<AttachmentMime, readonly string[]> = {
  'image/jpeg': ['.jpg', '.jpeg'],
  'image/png': ['.png'],
  'image/webp': ['.webp'],
  'application/pdf': ['.pdf'],
};

const DEFAULT_NAME: Record<AttachmentMime, string> = {
  'image/jpeg': 'image.jpg',
  'image/png': 'image.png',
  'image/webp': 'image.webp',
  'application/pdf': 'document.pdf',
};

function normalizeDeclaredMime(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const clean = raw.split(';')[0]?.trim().toLowerCase() ?? '';
  if (!clean || clean === 'application/octet-stream') return null;
  if (clean === 'image/jpg') return 'image/jpeg';
  return clean;
}

export function sniffMimeFromMagic(head: Uint8Array): AttachmentMime | null {
  if (head.length >= 3 && head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff) {
    return 'image/jpeg';
  }
  if (
    head.length >= 8 &&
    head[0] === 0x89 &&
    head[1] === 0x50 &&
    head[2] === 0x4e &&
    head[3] === 0x47 &&
    head[4] === 0x0d &&
    head[5] === 0x0a &&
    head[6] === 0x1a &&
    head[7] === 0x0a
  ) {
    return 'image/png';
  }
  if (
    head.length >= 12 &&
    head[0] === 0x52 &&
    head[1] === 0x49 &&
    head[2] === 0x46 &&
    head[3] === 0x46 &&
    head[8] === 0x57 &&
    head[9] === 0x45 &&
    head[10] === 0x42 &&
    head[11] === 0x50
  ) {
    return 'image/webp';
  }
  if (
    head.length >= 5 &&
    head[0] === 0x25 &&
    head[1] === 0x50 &&
    head[2] === 0x44 &&
    head[3] === 0x46 &&
    head[4] === 0x2d
  ) {
    return 'application/pdf';
  }
  return null;
}

export function sanitizeAttachmentFileName(raw: string, mimeType: AttachmentMime): string {
  const base = raw
    .split(/[\\/]/)
    .pop()!
    // Strip control chars, path dots, and reserved characters.
    .replace(/[\x00-\x1f\x7f<>:"|?*]/g, '')
    .replace(/\.{2,}/g, '.')
    .trim()
    .replace(/^\.+|\.+$/g, '');
  const validExts = MIME_TO_EXT[mimeType];
  const lower = base.toLowerCase();
  const hasValidExt = validExts.some((ext) => lower.endsWith(ext));
  const fallbackExt = validExts[0]!;
  let name = base || DEFAULT_NAME[mimeType];
  if (!hasValidExt) {
    const dot = name.lastIndexOf('.');
    const stem = dot > 0 ? name.slice(0, dot) : name;
    name = `${stem || (mimeType === 'application/pdf' ? 'document' : 'image')}${fallbackExt}`;
  }
  if (name.length > 255) {
    const ext = validExts.find((e) => name.toLowerCase().endsWith(e)) ?? fallbackExt;
    name = `${name.slice(0, 255 - ext.length)}${ext}`;
  }
  return name;
}

export function validateAttachmentHeader(
  head: Uint8Array,
  suggestedName: string,
  declaredMime?: string | null,
): SniffedAttachment {
  const mimeType = sniffMimeFromMagic(head);
  if (!mimeType) throw new CodedError('UNSUPPORTED_FILE_TYPE');

  const declared = normalizeDeclaredMime(declaredMime);
  if (declared && declared !== mimeType) throw new CodedError('UNSUPPORTED_FILE_TYPE');

  const trimmedName = suggestedName.trim();
  const dot = trimmedName.lastIndexOf('.');
  if (dot > 0) {
    const ext = trimmedName.slice(dot).toLowerCase();
    const knownExts = ['.jpg', '.jpeg', '.png', '.webp', '.pdf'];
    if (knownExts.includes(ext) && !MIME_TO_EXT[mimeType].includes(ext)) {
      throw new CodedError('UNSUPPORTED_FILE_TYPE');
    }
  }

  return {
    kind: mimeType === 'application/pdf' ? 'pdf' : 'image',
    mimeType,
    fileName: sanitizeAttachmentFileName(trimmedName, mimeType),
  };
}

/** Parses width/height from the leading header bytes of PNG, JPEG, or WebP without decoding pixels. */
export function parseImageDimensions(
  head: Uint8Array,
  mimeType: AttachmentMime,
): { width: number; height: number } | null {
  if (mimeType === 'image/png' && head.length >= 24) {
    const view = new DataView(head.buffer, head.byteOffset, head.byteLength);
    const w = view.getUint32(16, false);
    const h = view.getUint32(20, false);
    return w > 0 && h > 0 ? { width: w, height: h } : null;
  }
  if (mimeType === 'image/webp' && head.length >= 30) {
    const tag = String.fromCharCode(head[12]!, head[13]!, head[14]!, head[15]!);
    const view = new DataView(head.buffer, head.byteOffset, head.byteLength);
    if (tag === 'VP8 ' && head.length >= 30) {
      const w = view.getUint16(26, true) & 0x3fff;
      const h = view.getUint16(28, true) & 0x3fff;
      return w > 0 && h > 0 ? { width: w, height: h } : null;
    }
    if (tag === 'VP8L' && head.length >= 25) {
      const bits = view.getUint32(21, true);
      const w = (bits & 0x3fff) + 1;
      const h = ((bits >> 14) & 0x3fff) + 1;
      return w > 0 && h > 0 ? { width: w, height: h } : null;
    }
    if (tag === 'VP8X' && head.length >= 30) {
      const w = (head[24]! | (head[25]! << 8) | (head[26]! << 16)) + 1;
      const h = (head[27]! | (head[28]! << 8) | (head[29]! << 16)) + 1;
      return w > 0 && h > 0 ? { width: w, height: h } : null;
    }
  }
  if (mimeType === 'image/jpeg' && head.length >= 4) {
    let at = 2;
    while (at + 3 < head.length) {
      if (head[at] !== 0xff) break;
      const marker = head[at + 1]!;
      if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
        at += 2;
        continue;
      }
      if (marker === 0xd9 || marker === 0xda) break;
      const len = (head[at + 2]! << 8) | head[at + 3]!;
      if (len < 2 || at + 2 + len > head.length) break;
      if (
        (marker >= 0xc0 && marker <= 0xc3) ||
        (marker >= 0xc5 && marker <= 0xc7) ||
        (marker >= 0xc9 && marker <= 0xcb) ||
        (marker >= 0xcd && marker <= 0xcf)
      ) {
        if (at + 8 < head.length) {
          const h = (head[at + 5]! << 8) | head[at + 6]!;
          const w = (head[at + 7]! << 8) | head[at + 8]!;
          return w > 0 && h > 0 ? { width: w, height: h } : null;
        }
        break;
      }
      at += 2 + len;
    }
  }
  return null;
}

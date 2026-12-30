import { createHash } from 'node:crypto';
import fs from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  MAX_ATTACHMENT_BYTES,
  MAX_ATTACHMENTS_PER_NOTE,
  formatAttachmentToken,
  parseNoteSegments,
  serializeNoteSegments,
} from '@/core/contracts';
import { code, createFixture, value } from '@/core/db/testing/fixture';
import type { PdfOpener } from '@/features/notes/data/attachment-service';
import { createSha256 } from '@/features/notes/data/sha256';
import { plainPreview } from '@/features/notes/ui/markdown';
import type { CryptoPort } from '@/features/backup/engine/ports';
import { withSelfTest } from '@/features/backup/engine/self-test';
import { createReferenceCrypto } from '@/features/backup/engine/testing/node-ports';

const MINI_PNG = Buffer.from(
  '89504e470d0a1a0a0000000d4948445200000002000000030806000000f42d401e0000000a49444154789c63000100000500010d0a2db40000000049454e44ae426082',
  'hex',
);
const MINI_JPG = Buffer.concat([
  Buffer.from('ffd8ffe000104a46494600010101004800480000', 'hex'),
  Buffer.from('ffc0000b08000a001401011100', 'hex'), // SOF0 height=10 width=20
  Buffer.from('ffd9', 'hex'),
]);
const MINI_WEBP = (() => {
  const b = Buffer.alloc(30);
  b.write('RIFF', 0, 'ascii');
  b.writeUInt32LE(22, 4);
  b.write('WEBP', 8, 'ascii');
  b.write('VP8X', 12, 'ascii');
  b.writeUInt32LE(10, 16);
  // canvas width - 1 = 15 (16 px), height - 1 = 11 (12 px)
  b.writeUIntLE(15, 24, 3);
  b.writeUIntLE(11, 27, 3);
  return b;
})();
const MINI_PDF = Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF\n', 'utf8');

let crypto: CryptoPort;
let workDir: string;
const cleanups: (() => void)[] = [];

beforeAll(async () => {
  crypto = await createReferenceCrypto();
});
beforeEach(() => {
  workDir = fs.mkdtempSync(join(tmpdir(), 'notely-att-test-'));
});
afterEach(() => {
  while (cleanups.length) cleanups.pop()?.();
  fs.rmSync(workDir, { recursive: true, force: true });
});

function writeTemp(name: string, data: Buffer): string {
  const p = join(workDir, name);
  fs.writeFileSync(p, data);
  return p;
}

function fixture(over?: {
  crypto?: CryptoPort | null;
  pdfOpener?: PdfOpener | null;
  freeBytes?: () => number;
}) {
  const f = createFixture(undefined, '2026-03-11', {
    crypto: over?.crypto === undefined ? crypto : over.crypto,
    pdfOpener: over?.pdfOpener ?? null,
    ...(over?.freeBytes ? { freeBytes: over.freeBytes } : {}),
  });
  cleanups.push(() => f.cleanupAttachments());
  return f;
}

test('streaming SHA-256 matches node:crypto across empty, sub-block, boundary, and multi-block inputs', () => {
  for (const size of [0, 1, 55, 63, 64, 65, 130, 70_000]) {
    const input = new Uint8Array(size);
    for (let i = 0; i < size; i++) input[i] = (i * 31 + 7) & 255;
    const expected = createHash('sha256').update(input).digest('hex');
    const h = createSha256();
    for (let at = 0; at < input.length; at += 17) {
      h.update(input.subarray(at, Math.min(at + 17, input.length)));
    }
    expect(h.digestHex()).toBe(expected);
  }
});

test('imports PNG, JPG, WebP, and PDF encrypted at rest and decodes exact bytes & dimensions', async () => {
  const openPdf = jest.fn(async () => undefined);
  const f = fixture({ pdfOpener: { openPdf } });

  const pngRes = await value(
    f.attachments.importPickedFile({
      noteId: null,
      draft: { title: 'Media', bodyBefore: 'Para 1', bodyAfter: 'Para 2' },
      sourcePath: writeTemp('one.png', MINI_PNG),
      suggestedFileName: '../bad/folder/one?.png',
      declaredMimeType: 'image/png',
    }),
  );
  expect(pngRes.attachment).toMatchObject({
    kind: 'image',
    mimeType: 'image/png',
    fileName: 'one.png',
    byteSize: MINI_PNG.length,
    width: 2,
    height: 3,
  });

  const encBytes = fs.readFileSync(f.attachmentStore.encPath(pngRes.attachment.id));
  expect(encBytes.includes(Buffer.from('PNG'))).toBe(false);
  expect(encBytes.includes(Buffer.from('IHDR'))).toBe(false);

  const uri = await value(f.attachments.readImageDataUri(pngRes.attachment.id));
  expect(uri.startsWith('data:image/png;base64,')).toBe(true);
  const decoded = Buffer.from(uri.slice('data:image/png;base64,'.length), 'base64');
  expect(decoded.equals(MINI_PNG)).toBe(true);

  const jpgRes = await value(
    f.attachments.importPickedFile({
      noteId: pngRes.note.id,
      draft: { bodyBefore: `${pngRes.note.body}`, bodyAfter: 'Para 3' },
      sourcePath: writeTemp('pic.jpg', MINI_JPG),
      suggestedFileName: 'pic.jpg',
      declaredMimeType: 'image/jpeg',
    }),
  );
  expect(jpgRes.attachment).toMatchObject({ kind: 'image', mimeType: 'image/jpeg', width: 20, height: 10 });
  const jpgUri = await value(f.attachments.readImageDataUri(jpgRes.attachment.id));
  expect(Buffer.from(jpgUri.split(',')[1]!, 'base64').equals(MINI_JPG)).toBe(true);

  const webpRes = await value(
    f.attachments.importPickedFile({
      noteId: pngRes.note.id,
      draft: { bodyBefore: jpgRes.note.body, bodyAfter: 'Para 4' },
      sourcePath: writeTemp('img.webp', MINI_WEBP),
      suggestedFileName: 'img.webp',
      declaredMimeType: 'image/webp',
    }),
  );
  expect(webpRes.attachment).toMatchObject({ kind: 'image', mimeType: 'image/webp', width: 16, height: 12 });

  const pdfRes = await value(
    f.attachments.importPickedFile({
      noteId: pngRes.note.id,
      draft: { bodyBefore: webpRes.note.body, bodyAfter: 'End' },
      sourcePath: writeTemp('doc.pdf', MINI_PDF),
      suggestedFileName: 'spec.pdf',
      declaredMimeType: 'application/pdf',
    }),
  );
  expect(pdfRes.attachment).toMatchObject({ kind: 'pdf', mimeType: 'application/pdf', fileName: 'spec.pdf' });
  const pdfEnc = fs.readFileSync(f.attachmentStore.encPath(pdfRes.attachment.id));
  expect(pdfEnc.includes(Buffer.from('%PDF'))).toBe(false);

  await value(f.attachments.openPdf(pdfRes.attachment.id));
  expect(openPdf).toHaveBeenCalledWith(
    expect.objectContaining({ attachmentId: pdfRes.attachment.id, mimeType: 'application/pdf' }),
  );
  expect(plainPreview(pdfRes.note.body)).not.toContain('::notely-att');
  expect(parseNoteSegments(pdfRes.note.body).filter((s) => s.type === 'attachment')).toHaveLength(4);
});

test('rejects invalid magic bytes, MIME mismatch, oversized files, and >50 attachments', async () => {
  const f = fixture();
  const exe = writeTemp('bad.png', Buffer.from('MZfake-executable-bytes'));
  expect(
    await code(
      f.attachments.importPickedFile({
        noteId: null,
        sourcePath: exe,
        suggestedFileName: 'bad.png',
        declaredMimeType: 'image/png',
      }),
    ),
  ).toBe('UNSUPPORTED_FILE_TYPE');

  const pngAsPdf = writeTemp('mismatch.pdf', MINI_PNG);
  expect(
    await code(
      f.attachments.importPickedFile({
        noteId: null,
        sourcePath: pngAsPdf,
        suggestedFileName: 'mismatch.pdf',
        declaredMimeType: 'application/pdf',
      }),
    ),
  ).toBe('UNSUPPORTED_FILE_TYPE');

  const hugePath = writeTemp('huge.pdf', MINI_PDF);
  const fBig = createFixture(undefined, '2026-03-11', {
    crypto,
  });
  cleanups.push(() => fBig.cleanupAttachments());
  // Check exact oversize constant via sparse file on OS
  fs.truncateSync(hugePath, MAX_ATTACHMENT_BYTES + 1);
  expect(
    await code(
      f.attachments.importPickedFile({
        noteId: null,
        sourcePath: hugePath,
        suggestedFileName: 'huge.pdf',
        declaredMimeType: 'application/pdf',
      }),
    ),
  ).toBe('ATTACHMENT_TOO_LARGE');

  const note = await value(f.notes.create({ title: 'Cap', body: '' }));
  const src = writeTemp('dot.png', MINI_PNG);
  for (let i = 0; i < MAX_ATTACHMENTS_PER_NOTE; i++) {
    await value(
      f.attachments.importPickedFile({
        noteId: note.id,
        sourcePath: src,
        suggestedFileName: `p${i}.png`,
        declaredMimeType: 'image/png',
      }),
    );
  }
  expect(
    await code(
      f.attachments.importPickedFile({
        noteId: note.id,
        sourcePath: src,
        suggestedFileName: 'overflow.png',
        declaredMimeType: 'image/png',
      }),
    ),
  ).toBe('VALIDATION_FAILED');
});

test('tampered, missing, unavailable key, and unavailable crypto fail closed', async () => {
  const f = fixture();
  const imported = await value(
    f.attachments.importPickedFile({
      noteId: null,
      sourcePath: writeTemp('a.png', MINI_PNG),
      suggestedFileName: 'a.png',
      declaredMimeType: 'image/png',
    }),
  );

  // Flip ciphertext byte
  const encPath = f.attachmentStore.encPath(imported.attachment.id);
  const raw = fs.readFileSync(encPath);
  raw[raw.length - 1] = (raw[raw.length - 1]! ^ 0xff) & 0xff;
  fs.writeFileSync(encPath, raw);
  expect(await code(f.attachments.readImageDataUri(imported.attachment.id))).toBe('ATTACHMENT_CORRUPT');

  // Remove encrypted file
  fs.rmSync(encPath);
  expect(await code(f.attachments.readImageDataUri(imported.attachment.id))).toBe('ATTACHMENT_MISSING');

  // Missing key
  const f2 = fixture();
  const imp2 = await value(
    f2.attachments.importPickedFile({
      noteId: null,
      sourcePath: writeTemp('b.png', MINI_PNG),
      suggestedFileName: 'b.png',
      declaredMimeType: 'image/png',
    }),
  );
  await f2.attachmentKeys.remove();
  expect(await code(f2.attachments.readImageDataUri(imp2.attachment.id))).toBe('ATTACHMENT_KEY_MISSING');

  // No crypto
  const noCrypto = fixture({ crypto: null });
  expect(
    await code(
      noCrypto.attachments.importPickedFile({
        noteId: null,
        sourcePath: writeTemp('c.png', MINI_PNG),
        suggestedFileName: 'c.png',
        declaredMimeType: 'image/png',
      }),
    ),
  ).toBe('CRYPTO_UNAVAILABLE');

  // Broken crypto self-test fails closed
  const brokenCrypto: CryptoPort = withSelfTest({
    ...crypto,
    streamPush: () => new Uint8Array([1, 2, 3]),
  });
  const broken = fixture({ crypto: brokenCrypto });
  expect(
    await code(
      broken.attachments.importPickedFile({
        noteId: null,
        sourcePath: writeTemp('d.png', MINI_PNG),
        suggestedFileName: 'd.png',
        declaredMimeType: 'image/png',
      }),
    ),
  ).toBe('CRYPTO_UNAVAILABLE');
});

test('interrupted import, orphan sweep, deletion cascade, and token reconciliation stay consistent', async () => {
  const f = fixture();
  const orig = await value(f.notes.create({ title: 'Keep', body: 'Top' }));

  // Cancelled import leaves DB and files clean
  expect(
    await code(
      f.attachments.importPickedFile({
        noteId: orig.id,
        draft: { bodyBefore: 'Top', bodyAfter: 'Bottom' },
        sourcePath: writeTemp('cancel.png', MINI_PNG),
        suggestedFileName: 'cancel.png',
        declaredMimeType: 'image/png',
        cancel: { cancelled: true },
      }),
    ),
  ).toBe('CANCELLED');
  expect((await value(f.notes.get(orig.id))).body).toBe('Top');
  expect(await value(f.attachments.listForNote(orig.id))).toEqual([]);
  expect(fs.existsSync(f.attachmentsDir) ? fs.readdirSync(f.attachmentsDir) : []).toEqual([]);

  // Add 2 attachments then remove the first via removeFromNote
  const first = await value(
    f.attachments.importPickedFile({
      noteId: orig.id,
      draft: { bodyBefore: 'Top', bodyAfter: 'Middle' },
      sourcePath: writeTemp('1.png', MINI_PNG),
      suggestedFileName: '1.png',
      declaredMimeType: 'image/png',
    }),
  );
  const second = await value(
    f.attachments.importPickedFile({
      noteId: orig.id,
      draft: { bodyBefore: first.note.body, bodyAfter: 'Bottom' },
      sourcePath: writeTemp('2.pdf', MINI_PDF),
      suggestedFileName: '2.pdf',
      declaredMimeType: 'application/pdf',
    }),
  );

  // Unknown or duplicate tokens cannot sneak into notes.update
  const fakeId = f.newId();
  expect(await code(f.notes.update(orig.id, { body: formatAttachmentToken(fakeId) }))).toBe(
    'VALIDATION_FAILED',
  );
  expect(
    await code(
      f.notes.update(orig.id, {
        body: `${formatAttachmentToken(first.attachment.id)}\n${formatAttachmentToken(first.attachment.id)}`,
      }),
    ),
  ).toBe('VALIDATION_FAILED');

  // Escaped user text is safe and not treated as token
  const escapedBody = serializeNoteSegments(parseNoteSegments(`${second.note.body}\n::notely-att[fake]`));
  expect(escapedBody).toContain('\\::notely-att[fake]');

  // Remove first attachment, keep second and surrounding text
  const segs = parseNoteSegments(second.note.body);
  const withoutFirst = serializeNoteSegments(segs.slice(2));
  const afterRemove = await value(f.attachments.removeFromNote(orig.id, first.attachment.id, withoutFirst));
  expect(afterRemove.body).toContain('Middle');
  expect(afterRemove.body).toContain(second.token);
  expect(afterRemove.body).not.toContain(first.token);
  expect(fs.existsSync(f.attachmentStore.encPath(first.attachment.id))).toBe(false);
  expect(fs.existsSync(f.attachmentStore.encPath(second.attachment.id))).toBe(true);

  // Search ignores token UUIDs
  expect(await value(f.notes.search(second.attachment.id))).toEqual([]);
  expect(await value(f.notes.search('Bottom'))).toHaveLength(1);

  // Orphan files are swept cleanly
  fs.writeFileSync(join(f.attachmentsDir, 'stray.enc'), 'junk');
  fs.writeFileSync(join(f.attachmentsDir, 'half.enc.partial'), 'junk');
  expect(await value(f.attachments.sweepOrphans())).toEqual({ removedFiles: 2 });
  expect(fs.existsSync(f.attachmentStore.encPath(second.attachment.id))).toBe(true);

  // Deleting note deletes DB metadata AND encrypted attachment files
  await value(f.notes.delete(orig.id));
  expect(fs.existsSync(f.attachmentStore.encPath(second.attachment.id))).toBe(false);
});

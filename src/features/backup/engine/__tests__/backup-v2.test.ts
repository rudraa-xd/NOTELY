import fs from 'node:fs';
import { join } from 'node:path';
import { parseNoteSegments } from '@/core/contracts';
import { createDbGate } from '@/core/db/db-gate';
import { code, value } from '@/core/db/testing/fixture';
import { openMigrated, openNodeConnection } from '@/core/db/testing/node-client';
import { createLogger } from '@/core/logger';
import { FORMAT_VERSION, LIMITS } from '../format';
import type { CryptoPort } from '../ports';
import { restorePaths } from '../restore-journal';
import { createStartup } from '../startup';
import { createDevice, dump, PASSPHRASE, populate } from '../testing/harness';
import { createNodeFiles, createReferenceCrypto } from '../testing/node-ports';

const MINI_PNG = Buffer.from(
  '89504e470d0a1a0a0000000d4948445200000002000000030806000000f42d401e0000000a49444154789c63000100000500010d0a2db40000000049454e44ae426082',
  'hex',
);
const MINI_PDF = Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF\n', 'utf8');

let crypto: CryptoPort;
const devices: ReturnType<typeof createDevice>[] = [];
const device = () => {
  const d = createDevice(crypto);
  devices.push(d);
  return d;
};

beforeAll(async () => {
  const real = await createReferenceCrypto();
  const cache = new Map<string, Uint8Array>();
  crypto = {
    ...real,
    deriveKey: async (p, s, o, m) => {
      const k = [Buffer.from(p).toString('hex'), Buffer.from(s).toString('hex'), o, m].join();
      const key = cache.get(k) ?? (await real.deriveKey(p, s, 2, 64 * 1024 * 1024));
      cache.set(k, key.slice());
      return key.slice();
    },
  };
});
afterEach(() => devices.splice(0).forEach((d) => d.destroy()));

test('v2 archive exports mixed ordered image+PDF notes onto a new device with fresh attachment key', async () => {
  const srcDev = device();
  const src = await srcDev.launch();
  const tmpPng = join(srcDev.cacheDir, 'img.png');
  const tmpPdf = join(srcDev.cacheDir, 'doc.pdf');
  fs.mkdirSync(srcDev.cacheDir, { recursive: true });
  fs.writeFileSync(tmpPng, MINI_PNG);
  fs.writeFileSync(tmpPdf, MINI_PDF);

  const imgStep = await value(
    src.app().attachments.importPickedFile({
      noteId: null,
      draft: { title: 'Ordered', bodyBefore: 'Para 1', bodyAfter: 'Para 2' },
      sourcePath: tmpPng,
      suggestedFileName: 'img.png',
      declaredMimeType: 'image/png',
    }),
  );
  const pdfStep = await value(
    src.app().attachments.importPickedFile({
      noteId: imgStep.note.id,
      draft: { bodyBefore: imgStep.note.body, bodyAfter: 'Para 3' },
      sourcePath: tmpPdf,
      suggestedFileName: 'doc.pdf',
      declaredMimeType: 'application/pdf',
    }),
  );
  const srcUri = await value(src.app().attachments.readImageDataUri(imgStep.attachment.id));
  const srcHeaderImg = src
    .conn()
    .get<{ stream_header_b64: string }>('SELECT stream_header_b64 FROM note_attachments WHERE id = ?', [
      imgStep.attachment.id,
    ])?.stream_header_b64;

  const backup = await value(src.service.createBackup({ passphrase: PASSPHRASE }));
  expect(backup.summary.formatVersion).toBe(FORMAT_VERSION);
  expect(backup.summary.attachmentCount).toBe(2);
  expect(backup.summary.attachmentBytes).toBe(MINI_PNG.length + MINI_PDF.length);

  // No plaintext image/PDF magic inside archive
  const archiveBytes = fs.readFileSync(backup.cachePath);
  expect(archiveBytes.includes(Buffer.from('IHDR'))).toBe(false);
  expect(archiveBytes.includes(Buffer.from('%PDF-1.4'))).toBe(false);

  // Restore on a brand new device (distinct attachments.key.v1)
  const dstDev = device();
  const dst = await dstDev.launch();
  fs.mkdirSync(dstDev.cacheDir, { recursive: true });
  const incoming = join(dstDev.cacheDir, 'in.notelybak');
  fs.copyFileSync(backup.cachePath, incoming);

  const staged = await value(dst.service.stageRestore({ cachePath: incoming, passphrase: PASSPHRASE }));
  expect(staged.summary.attachmentCount).toBe(2);
  await value(dst.service.activateRestore({ planId: staged.planId }));

  const restoredNote = await value(dst.app().notes.get(imgStep.note.id));
  expect(restoredNote.body).toBe(pdfStep.note.body);
  expect(parseNoteSegments(restoredNote.body).map((s) => s.type)).toEqual([
    'markdown',
    'attachment',
    'markdown',
    'attachment',
    'markdown',
  ]);
  expect(await value(dst.app().attachments.readImageDataUri(imgStep.attachment.id))).toBe(srcUri);
  expect(fs.existsSync(`${dstDev.paths.liveAttachments}/${pdfStep.attachment.id}.enc`)).toBe(true);

  const dstHeaderImg = dst
    .conn()
    .get<{ stream_header_b64: string }>('SELECT stream_header_b64 FROM note_attachments WHERE id = ?', [
      imgStep.attachment.id,
    ])?.stream_header_b64;
  expect(dstHeaderImg).not.toBe(srcHeaderImg);
});

test('missing or corrupted source attachment during backup export aborts cleanly without leaving partial archive', async () => {
  const dev = device();
  const app = await dev.launch();
  fs.mkdirSync(dev.cacheDir, { recursive: true });
  const tmpPng = join(dev.cacheDir, 'img.png');
  fs.writeFileSync(tmpPng, MINI_PNG);
  const res = await value(
    app.app().attachments.importPickedFile({
      noteId: null,
      sourcePath: tmpPng,
      suggestedFileName: 'img.png',
      declaredMimeType: 'image/png',
    }),
  );
  fs.rmSync(tmpPng);
  // Corrupt the encrypted attachment on disk
  const encPath = `${dev.paths.liveAttachments}/${res.attachment.id}.enc`;
  const raw = fs.readFileSync(encPath);
  raw[raw.length - 1] = (raw[raw.length - 1]! ^ 0xff) & 0xff;
  fs.writeFileSync(encPath, raw);

  expect(await code(app.service.createBackup({ passphrase: PASSPHRASE }))).toBe('ATTACHMENT_CORRUPT');
  expect(fs.readdirSync(dev.cacheDir)).toEqual([]);
});

test('format-v1 archive restores into schema v3 with zero attachments', async () => {
  const fixturePath = join(process.cwd(), 'tests', 'fixtures', 'backup', 'android-f1-s1.notelybak');
  const dev = device();
  const app = await dev.launch();
  fs.mkdirSync(dev.cacheDir, { recursive: true });
  const cachePath = join(dev.cacheDir, 'v1.notelybak');
  fs.copyFileSync(fixturePath, cachePath);

  const v1Passphrase = 'correct horse battery';
  const info = await value(app.service.inspect({ cachePath }));
  expect(info.formatVersion).toBe(1);
  const staged = await value(app.service.stageRestore({ cachePath, passphrase: v1Passphrase }));
  expect(staged.summary.formatVersion).toBe(1);
  expect(staged.willRestore.note_attachments).toBe(0);
  await value(app.service.activateRestore({ planId: staged.planId }));
  expect(dump(app.conn()).note_attachments).toEqual([]);
});

test('storage estimate includes attachment bytes and 512 MiB limit constant is enforced', async () => {
  const dev = device();
  const app = await dev.launch();
  await populate(app.app());
  fs.mkdirSync(dev.cacheDir, { recursive: true });
  const tmpPdf = join(dev.cacheDir, 'doc.pdf');
  fs.writeFileSync(tmpPdf, MINI_PDF);
  await value(
    app.app().attachments.importPickedFile({
      noteId: null,
      sourcePath: tmpPdf,
      suggestedFileName: 'doc.pdf',
      declaredMimeType: 'application/pdf',
    }),
  );
  const backup = await value(app.service.createBackup({ passphrase: PASSPHRASE }));
  dev.kill();

  const tinyFree = await dev.launch({ freeBytes: () => 5000 });
  const est = await value(
    tinyFree.service.estimateRestoreStorage({ cachePath: backup.cachePath, includeRecoveryBackup: false }),
  );
  expect(est.sufficient).toBe(false);
  expect(est.requiredBytes).toBeGreaterThan(MINI_PDF.length);
  expect(LIMITS.fileBytes).toBe(512 * 1024 * 1024);
});

test('eraseAllData removes DB, DB key, attachments directory, and attachment key', async () => {
  const dev = device();
  const paths = restorePaths(join(dev.root, 'gate.db'), join(dev.root, 'restore'), join(dev.root, 'att'));
  fs.mkdirSync(paths.liveAttachments, { recursive: true });
  fs.writeFileSync(join(paths.liveAttachments, 'one.enc'), 'cipher');
  let dbKey: string | null = null;
  let attKey: string | null = 'b'.repeat(64);
  let revoked = false;
  const files = createNodeFiles();
  const gate = createDbGate({
    livePath: paths.live,
    files: {
      exists: fs.existsSync,
      readHead: (p, n) => new Uint8Array(fs.readFileSync(p).subarray(0, n)),
      deleteDatabase: (p) => fs.rmSync(p, { force: true }),
    },
    keys: {
      read: async () => dbKey,
      write: async (k) => void (dbKey = k),
      remove: async () => void (dbKey = null),
    },
    open: (p) => openNodeConnection(p, 'fake-cipher'),
    randomBytes: (n) => new Uint8Array(n).fill(5),
    logger: createLogger(false),
    backupAvailable: true,
  });
  const startup = createStartup({
    files,
    paths,
    gate,
    openWithDeviceKey: (p) => openMigrated(p),
    backupAvailable: true,
    logger: createLogger(false),
    attachmentKeys: {
      read: async () => attKey,
      write: async (k) => void (attKey = k),
      remove: async () => void (attKey = null),
    },
    onEraseExtra: () => void (revoked = true),
    discardCacheFiles: async () => undefined,
    cancelReminders: async () => undefined,
    onReady: async () => undefined,
  });

  expect(await startup.start()).toEqual({ status: 'ready' });
  expect(fs.existsSync(paths.liveAttachments)).toBe(true);
  expect(await startup.eraseAllData()).toEqual({ status: 'ready' });
  expect(revoked).toBe(true);
  expect(attKey).toBeNull();
  expect(fs.existsSync(join(paths.liveAttachments, 'one.enc'))).toBe(false);
  expect(dbKey).not.toBeNull(); // re-created fresh key during restart after erase
  gate.close();
});

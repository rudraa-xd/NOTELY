import fs from 'node:fs';
import { join } from 'node:path';
import { code, value } from '@/core/db/testing/fixture';
import type { CryptoPort } from '../ports';
import { createDevice, dump, PASSPHRASE, populate } from '../testing/harness';
import { createReferenceCrypto } from '../testing/node-ports';

let crypto: CryptoPort;
const devices: ReturnType<typeof createDevice>[] = [];
const device = (c: CryptoPort | null = crypto) => {
  const d = createDevice(c);
  devices.push(d);
  return d;
};
beforeAll(async () => {
  const real = await createReferenceCrypto();
  // Argon2id at the real floor (64 MiB) is slow in WASM; the same inputs always give the same key.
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

const MINI_PNG = Buffer.from(
  '89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000a49444154789c63000100000500010d0a2db40000000049454e44ae426082',
  'hex',
);
const normalizeDump = (d: Record<string, unknown[]>) => ({
  ...d,
  note_attachments: (d.note_attachments ?? []).map((r) => ({
    ...(r as Record<string, unknown>),
    stream_header_b64: '<header>',
  })),
});

async function exported() {
  const a = device();
  const app = await a.launch();
  await populate(app.app());
  const notesList = await value(app.app().notes.list({}));
  const firstNote = notesList[0]!;
  const pngPath = join(a.cacheDir, 'sample.png');
  fs.mkdirSync(a.cacheDir, { recursive: true });
  fs.writeFileSync(pngPath, MINI_PNG);
  const imported = await value(
    app.app().attachments.importPickedFile({
      noteId: firstNote.id,
      draft: { bodyBefore: 'before', bodyAfter: 'after' },
      sourcePath: pngPath,
      suggestedFileName: 'sample.png',
      declaredMimeType: 'image/png',
    }),
  );
  fs.rmSync(pngPath, { force: true });
  const backup = await value(app.service.createBackup({ passphrase: PASSPHRASE }));
  return { a, app, backup, data: dump(app.conn()), attachmentId: imported.attachment.id };
}
const receive = (d: ReturnType<typeof createDevice>, from: string) => {
  fs.mkdirSync(d.cacheDir, { recursive: true });
  const to = `${d.cacheDir}/incoming.notelybak`;
  fs.copyFileSync(from, to);
  return to;
};

test('B-02/B-13 round trip onto a new device is lossless and keeps device-only rows', async () => {
  const { backup, data, app, attachmentId } = await exported();
  const origUri = await value(app.app().attachments.readImageDataUri(attachmentId));
  expect(backup.suggestedFileName).toBe('notely-backup-20260311-0900.notelybak');
  expect(Object.values(data).every((rows) => rows.length > 0)).toBe(true);
  expect(await value(app.service.verify({ cachePath: backup.cachePath, passphrase: PASSPHRASE }))).toEqual(
    backup.summary,
  );

  const b = device();
  const target = await b.launch();
  target.app().preferences.ensureFirstRun();
  await value(target.app().preferences.deviceStatus.recordExport(77));
  const cachePath = receive(b, backup.cachePath);
  expect(await value(target.service.inspect({ cachePath }))).toMatchObject({
    schemaVersion: 3,
    untrusted: true,
  });
  const staged = await value(target.service.stageRestore({ cachePath, passphrase: PASSPHRASE }));
  expect(staged.liveDataIsEmpty).toBe(true);
  expect(staged.willRestore).toEqual(backup.summary.rowCounts);
  expect(dump(target.conn()).tasks).toEqual([]); // still untouched
  await value(target.service.activateRestore({ planId: staged.planId }));
  expect(normalizeDump(dump(target.conn()))).toEqual(normalizeDump(data));
  expect(await value(target.app().attachments.readImageDataUri(attachmentId))).toBe(origUri);
  const status = await value(target.app().preferences.deviceStatus.getBackupStatus());
  expect(status).toMatchObject({ lastExportAt: 77, lastVerifiedAt: null });
  expect(status.lastRestoreAt).not.toBeNull();
  expect(fs.existsSync(b.paths.rollback)).toBe(false);
  expect(fs.existsSync(b.paths.journal)).toBe(false);
});

test('B-15 a recovery backup brings back what a restore replaced', async () => {
  const { backup } = await exported();
  const b = device();
  const target = await b.launch();
  await populate(target.app(), 'B');
  const mine = dump(target.conn());
  const recovery = await value(target.service.createBackup({ passphrase: 'another passphrase' }));
  const keep = receive(b, recovery.cachePath);
  for (const [cachePath, passphrase] of [
    [backup.cachePath, PASSPHRASE],
    [keep, 'another passphrase'],
  ] as const) {
    const staged = await value(target.service.stageRestore({ cachePath, passphrase }));
    expect(staged.liveDataIsEmpty).toBe(false);
    await value(target.service.activateRestore({ planId: staged.planId }));
  }
  expect(dump(target.conn())).toEqual(mine);
});

test('B-05 wrong passphrase: AUTH_FAILED, no staging, live data unchanged', async () => {
  const { app, backup, data, a } = await exported();
  const args = { cachePath: backup.cachePath, passphrase: 'wrong wrong wrong' };
  expect(await code(app.service.verify(args))).toBe('AUTH_FAILED');
  expect(await code(app.service.stageRestore(args))).toBe('AUTH_FAILED');
  expect(fs.existsSync(a.paths.staging)).toBe(false);
  expect(fs.existsSync(a.paths.journal)).toBe(false);
  expect(dump(app.conn())).toEqual(data);
});

test('passphrase is NFKC-normalized', async () => {
  const { app } = await exported();
  const b = await value(app.service.createBackup({ passphrase: 'ﬁnal ﬁnal ﬁnal' }));
  expect(await code(app.service.verify({ cachePath: b.cachePath, passphrase: 'final final final' }))).toBe(
    'OK',
  );
});

test('B-23 passphrase length is counted in characters', async () => {
  const { service } = await device().launch();
  expect(service.validatePassphrase('a'.repeat(11)).ok).toBe(false);
  expect(service.validatePassphrase('a'.repeat(12)).ok).toBe(true);
  expect(service.validatePassphrase('🎉'.repeat(11)).ok).toBe(false);
  expect(service.validatePassphrase('x'.repeat(1024)).ok).toBe(true);
  expect(await code(service.createBackup({ passphrase: 'short' }))).toBe('PASSPHRASE_TOO_SHORT');
});

test('no plaintext reaches the archive', async () => {
  const { backup } = await exported();
  const bytes = fs.readFileSync(backup.cachePath);
  for (const s of ['hunter2', 'Note A', 'Habit A', PASSPHRASE])
    expect(bytes.includes(Buffer.from(s))).toBe(false);
});

test('B-24 cancel leaves nothing behind', async () => {
  const { app, backup, a } = await exported();
  fs.rmSync(backup.cachePath);
  expect(await code(app.service.createBackup({ passphrase: PASSPHRASE, cancel: { cancelled: true } }))).toBe(
    'CANCELLED',
  );
  expect(fs.readdirSync(a.cacheDir)).toEqual([]);
  const again = await value(app.service.createBackup({ passphrase: PASSPHRASE }));
  expect(
    await code(
      app.service.stageRestore({
        cachePath: again.cachePath,
        passphrase: PASSPHRASE,
        cancel: { cancelled: true },
      }),
    ),
  ).toBe('CANCELLED');
  expect(fs.existsSync(a.paths.staging)).toBe(false);
});

test('B-12 insufficient storage is refused before any work', async () => {
  const { a, backup } = await exported();
  a.kill();
  const low = await a.launch({ freeBytes: () => 1024 });
  const args = { cachePath: backup.cachePath, passphrase: PASSPHRASE };
  expect(await code(low.service.stageRestore(args))).toBe('INSUFFICIENT_STORAGE');
  expect(
    await value(low.service.estimateRestoreStorage({ ...args, includeRecoveryBackup: true })),
  ).toMatchObject({
    sufficient: false,
    availableBytes: 1024,
  });
  expect(fs.existsSync(a.paths.staging)).toBe(false);
});

test('without an approved library every crypto operation is refused, and the app keeps working', async () => {
  const { backup } = await exported();
  const d = device(null);
  const { service, app } = await d.launch();
  const args = { cachePath: receive(d, backup.cachePath), passphrase: PASSPHRASE };
  expect(await code(service.createBackup(args))).toBe('CRYPTO_UNAVAILABLE');
  expect(await code(service.verify(args))).toBe('CRYPTO_UNAVAILABLE');
  expect(await code(service.stageRestore(args))).toBe('CRYPTO_UNAVAILABLE');
  await populate(app());
});

test('activation needs the current plan; a discarded plan is gone', async () => {
  const { app, backup } = await exported();
  const staged = await value(
    app.service.stageRestore({ cachePath: backup.cachePath, passphrase: PASSPHRASE }),
  );
  expect(await code(app.service.activateRestore({ planId: 'other' }))).toBe('NOT_FOUND');
  await value(app.service.discardStaged({ planId: staged.planId }));
  expect(await code(app.service.activateRestore({ planId: staged.planId }))).toBe('NOT_FOUND');
  await value(app.service.discardCacheFiles());
  expect(await code(app.service.inspect({ cachePath: backup.cachePath }))).toBe('FILE_UNREADABLE');
});

test('B-10 a failed health check rolls back to the old data', async () => {
  const { backup } = await exported();
  const b = device();
  const first = await b.launch();
  await populate(first.app(), 'B');
  const mine = dump(first.conn());
  b.kill();
  const target = await b.launch({
    onRestored: () => {
      throw new Error('health check failed');
    },
  });
  const staged = await value(
    target.service.stageRestore({ cachePath: backup.cachePath, passphrase: PASSPHRASE }),
  );
  expect(await code(target.service.activateRestore({ planId: staged.planId }))).toBe('RESTORE_ROLLED_BACK');
  expect(dump(target.conn())).toEqual(mine);
  expect(fs.existsSync(b.paths.rollback)).toBe(false);
});

test('B-09/B-10 killed at any file operation, the next launch has all old or all new data', async () => {
  const { backup, data } = await exported();
  const outcomes = new Set<string>();
  let killAt = 1;
  for (let finished = false; !finished; killAt++) {
    const b = device();
    const setup = await b.launch();
    await populate(setup.app(), 'B');
    const mine = dump(setup.conn());
    b.kill();

    let ops = 0;
    let dead = false;
    const run = await b.launch({
      beforeOp: () => {
        if (dead || ++ops === killAt) {
          dead = true; // a dead process does nothing more, including its own cleanup
          throw new Error('killed');
        }
      },
    });
    await run.service.createBackup({ passphrase: PASSPHRASE });
    const staged = await run.service.stageRestore({ cachePath: backup.cachePath, passphrase: PASSPHRASE });
    if (staged.ok) await run.service.activateRestore({ planId: staged.value.planId });
    finished = !dead;
    b.kill();

    const next = await b.launch();
    const after = normalizeDump(dump(next.conn()));
    const isOld = JSON.stringify(after) === JSON.stringify(normalizeDump(mine));
    const isNew = JSON.stringify(after) === JSON.stringify(normalizeDump(data));
    expect({ killAt, consistent: isOld !== isNew }).toEqual({ killAt, consistent: true });
    if (isNew) {
      const atts = next.conn().all<{ id: string }>('SELECT id FROM note_attachments');
      for (const att of atts) await value(next.app().attachments.readImageDataUri(att.id));
    }
    outcomes.add(`${next.recovery}:${isOld ? 'old' : 'new'}`);
    for (const p of [
      b.paths.staging,
      b.paths.rollback,
      b.paths.failed,
      b.paths.journal,
      `${b.paths.journal}.tmp`,
    ])
      expect({ killAt, p, left: fs.existsSync(p) }).toEqual({ killAt, p, left: false });
    await value(next.service.discardCacheFiles());
    expect(fs.existsSync(b.cacheDir) ? fs.readdirSync(b.cacheDir) : []).toEqual([]);
    b.destroy();
  }
  expect(killAt).toBeGreaterThan(25);
  expect([...outcomes].sort()).toEqual(
    expect.arrayContaining([
      'confirmed:new',
      'discarded-staging:old',
      'none:new',
      'none:old',
      'rolled-back:old',
    ]),
  );
}, 60_000);

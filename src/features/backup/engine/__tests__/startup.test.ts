import fs from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createDbGate, openEncrypted } from '@/core/db/db-gate';
import { migrate } from '@/core/db/migrate';
import { createFixture, value } from '@/core/db/testing/fixture';
import { openMigrated, openNodeConnection } from '@/core/db/testing/node-client';
import { createLogger } from '@/core/logger';
import { restorePaths } from '../restore-journal';
import { createStartup } from '../startup';
import { createNodeFiles } from '../testing/node-ports';

/**
 * The real startup path of the app: recovery, then the real DbGate. Only the cipher is simulated,
 * because node:sqlite has none; SQLCipher itself is checked on Android.
 */
const KEY = 'ab'.repeat(32);
let root: string;
beforeEach(() => void (root = fs.mkdtempSync(join(tmpdir(), 'notely-start-'))));
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

function phone(key: string | null = KEY) {
  const paths = restorePaths(join(root, 'app.db'), join(root, 'restore'));
  const store = { key, broken: false };
  const events: string[] = [];
  const dbFiles = {
    exists: fs.existsSync,
    // Encrypted files have no readable header.
    readHead: (_p: string, n: number) => new Uint8Array(n),
    deleteDatabase: createNodeFiles().removeDatabase,
  };
  function launch(beforeOp?: (op: string) => void) {
    const open = (p: string) => openNodeConnection(p, 'simulated');
    const gate = createDbGate({
      livePath: paths.live,
      files: dbFiles,
      keys: {
        read: async () => {
          if (store.broken) throw new Error('key store is locked');
          return store.key;
        },
        write: async (k) => void (store.key = k),
        remove: async () => void (store.key = null),
      },
      open,
      randomBytes: (n) => new Uint8Array(n).fill(7),
      logger: createLogger(false),
      backupAvailable: true,
    });
    const app = createStartup({
      files: createNodeFiles(beforeOp ? { beforeOp } : {}),
      paths,
      gate,
      openWithDeviceKey: (p) => {
        const c = openEncrypted({ files: dbFiles, open }, p, gate.key() ?? '');
        try {
          migrate(c);
          return c;
        } catch (e) {
          c.close();
          throw e;
        }
      },
      backupAvailable: true,
      logger: { ...createLogger(false), event: (e: string) => void events.push(e) },
      discardCacheFiles: async () => undefined,
      cancelReminders: async () => undefined,
      onReady: async () => undefined,
    });
    return { app, gate };
  }
  return { paths, store, events, launch };
}

async function write(path: string, title: string) {
  fs.mkdirSync(join(path, '..'), { recursive: true });
  const conn = openMigrated(path);
  await value(createFixture(conn).tasks.create({ title }));
  conn.get('PRAGMA wal_checkpoint(TRUNCATE)');
  conn.close();
}
/** Overwrites everything after the first page, so the file opens and only the full check notices. */
function damage(path: string, how: 'unreadable' | 'unsound') {
  const bytes = fs.readFileSync(path);
  fs.writeFileSync(path, how === 'unreadable' ? bytes.fill(0x5a) : bytes.fill(0x5a, 4096));
}
const titles = (gate: ReturnType<ReturnType<typeof phone>['launch']>['gate']) =>
  gate
    .connection()
    ?.all<{ title: string }>('SELECT title FROM tasks')
    .map((r) => r.title);

test.each(['unreadable', 'unsound'] as const)(
  'no journal, %s live database and a good rollback copy: the next launch has the old data',
  async (how) => {
    const p = phone();
    await write(p.paths.live, 'new');
    await write(p.paths.rollback, 'old');
    damage(p.paths.live, how);
    // The damaged file also left companions. They must not reach the copy that replaces it.
    fs.writeFileSync(`${p.paths.live}-journal`, 'leftover');

    const first = p.launch();
    expect(await first.app.start()).toEqual({ status: 'ready' });
    expect(titles(first.gate)).toEqual(['old']);
    expect(p.events).toEqual(['RESTORE_ROLLED_BACK']);
    first.gate.close();

    const second = p.launch();
    expect(await second.app.start()).toEqual({ status: 'ready' });
    expect(titles(second.gate)).toEqual(['old']);
    second.gate.close();
    for (const f of [p.paths.rollback, p.paths.failed, p.paths.journal]) expect(fs.existsSync(f)).toBe(false);
  },
);

test('killed at any file operation during that recovery, a later launch still has the old data', async () => {
  let killAt = 1;
  for (let finished = false; !finished; killAt++) {
    fs.rmSync(root, { recursive: true, force: true });
    const p = phone();
    await write(p.paths.live, 'new');
    await write(p.paths.rollback, 'old');
    damage(p.paths.live, 'unreadable');
    fs.writeFileSync(`${p.paths.live}-wal`, 'leftover');
    let ops = 0;
    let dead = false;
    const run = p.launch(() => {
      if (dead || ++ops === killAt) {
        dead = true;
        throw new Error('killed');
      }
    });
    await run.app.start().catch(() => undefined);
    run.gate.close();
    finished = !dead;
    const next = p.launch();
    expect({ killAt, state: await next.app.start() }).toEqual({ killAt, state: { status: 'ready' } });
    expect({ killAt, titles: titles(next.gate) }).toEqual({ killAt, titles: ['old'] });
    next.gate.close();
    expect(fs.existsSync(p.paths.failed)).toBe(false);
  }
  expect(killAt).toBeGreaterThan(6);
}, 60_000);

test('neither copy opens: blocked, nothing deleted or created, and a later launch can still recover', async () => {
  const p = phone();
  await write(p.paths.live, 'new');
  await write(p.paths.rollback, 'old');
  const good = fs.readFileSync(p.paths.rollback);
  damage(p.paths.live, 'unreadable');
  damage(p.paths.rollback, 'unreadable');
  const before = [p.paths.live, p.paths.rollback].map((f) => fs.readFileSync(f));
  const run = p.launch();
  for (let i = 0; i < 2; i++)
    expect(await run.app.start()).toEqual({
      status: 'blocked',
      reason: 'RESTORE_RECOVERY_FAILED',
      canRestoreFromBackup: true,
      canEraseAndStartFresh: true,
    });
  expect(run.gate.connection()).toBeNull();
  expect([p.paths.live, p.paths.rollback].map((f) => fs.readFileSync(f))).toEqual(before);

  fs.writeFileSync(p.paths.rollback, good); // whatever stopped it from opening is gone
  expect(await run.app.start()).toEqual({ status: 'ready' });
  expect(titles(run.gate)).toEqual(['old']);
  run.gate.close();
});

test('without a readable key nothing is replaced, and no key or empty database is made', async () => {
  const p = phone();
  await write(p.paths.rollback, 'old'); // killed right after the live file was moved away
  p.store.broken = true;
  expect(await p.launch().app.start()).toMatchObject({ reason: 'RESTORE_RECOVERY_FAILED' });
  p.store.broken = false;
  p.store.key = null;
  expect(await p.launch().app.start()).toMatchObject({ reason: 'RESTORE_RECOVERY_FAILED' });
  expect(p.store.key).toBeNull();
  expect(fs.existsSync(p.paths.live)).toBe(false);

  p.store.key = KEY;
  const run = p.launch();
  expect(await run.app.start()).toEqual({ status: 'ready' });
  expect(titles(run.gate)).toEqual(['old']);
  run.gate.close();
});

test('erasing from the blocked state removes every copy and starts empty', async () => {
  const p = phone();
  for (const f of [p.paths.live, p.paths.rollback, p.paths.failed, p.paths.staging]) {
    await write(f, 'x');
    damage(f, 'unreadable');
  }
  const run = p.launch();
  expect(await run.app.start()).toMatchObject({ status: 'blocked' });
  expect(await run.app.eraseAllData()).toEqual({ status: 'ready' });
  expect(titles(run.gate)).toEqual([]);
  for (const f of [p.paths.rollback, p.paths.failed, p.paths.staging]) expect(fs.existsSync(f)).toBe(false);
  run.gate.close();
});

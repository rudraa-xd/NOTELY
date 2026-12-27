import fs from 'node:fs';
import { code, createFixture, value } from '@/core/db/testing/fixture';
import { openMigrated } from '@/core/db/testing/node-client';
import type { CryptoPort } from '../ports';
import { createStagingImporter } from '../staging';
import { createDevice, dump, PASSPHRASE, populate } from '../testing/harness';
import { createReferenceCrypto } from '../testing/node-ports';

/** What happens when the phone, not the file, is the problem. */
let crypto: CryptoPort;
beforeAll(async () => void (crypto = await createReferenceCrypto()));
const devices: ReturnType<typeof createDevice>[] = [];
const device = () => {
  const d = createDevice(crypto);
  devices.push(d);
  return d;
};
afterEach(() => devices.splice(0).forEach((d) => d.destroy()));

const TAG = { id: '0190a0a0-0000-7000-8000-000000000001', name: 'a', created_at: 1, updated_at: 1 };
const insertError = (conn: ReturnType<typeof openMigrated>, table: string, rows: object[]) => {
  const importer = createStagingImporter(conn);
  try {
    for (const r of rows) importer.insert(table, r as never);
    return 'OK';
  } catch (e) {
    return (e as { code: string }).code;
  }
};

test('staging tells a bad file from a bad phone', async () => {
  const tag = await value(createFixture().tags.create('a'));
  const columns = Object.keys(TAG).filter((c) => c !== 'updated_at' || 'updatedAt' in tag);
  const row = Object.fromEntries(columns.map((c) => [c, TAG[c as keyof typeof TAG]]));
  expect(insertError(openMigrated(), 'tags', [row])).toBe('OK');
  expect(insertError(openMigrated(), 'tags', [row, row])).toBe('MALFORMED_RECORD'); // same id twice
  expect(insertError(openMigrated(), 'device_state', [row])).toBe('MALFORMED_RECORD');

  const full = openMigrated();
  const pages = full.get<{ page_count: number }>('PRAGMA page_count')?.page_count;
  full.exec(`PRAGMA max_page_count = ${pages}`);
  const big = Array.from({ length: 2000 }, (_, i) => ({
    ...row,
    id: `${TAG.id.slice(0, -4)}${String(i).padStart(4, '0')}`,
    name: `${i} ${'x'.repeat(30)}`,
  }));
  expect(insertError(full, 'tags', big)).toBe('INSUFFICIENT_STORAGE');
});

type Launched = Awaited<ReturnType<ReturnType<typeof createDevice>['launch']>>;
type Overrides = Parameters<ReturnType<typeof createDevice>['launch']>[0];
async function readyToActivate(
  over: (running: { d: ReturnType<typeof createDevice>; app: Launched }) => Overrides = () => ({}),
) {
  const from = await device().launch();
  await populate(from.app());
  const backup = await value(from.service.createBackup({ passphrase: PASSPHRASE }));
  const d = device();
  const setup = await d.launch();
  await populate(setup.app(), 'B');
  const mine = dump(setup.conn());
  d.kill();
  const running = { d, app: setup };
  const app = (running.app = await d.launch(over(running)));
  const staged = await value(
    app.service.stageRestore({ cachePath: backup.cachePath, passphrase: PASSPHRASE }),
  );
  return { d, app, staged, mine };
}

test('if neither database opens after the swap, the error says so and the old data is back on disk', async () => {
  let blocked = false;
  const { d, app, staged, mine } = await readyToActivate((running) => ({
    live: {
      connection: () => (blocked ? null : running.app.conn()),
      close: () => running.d.kill(),
      open: async () => {
        blocked = true;
        return {
          status: 'blocked',
          reason: 'UNKNOWN',
          canRestoreFromBackup: false,
          canEraseAndStartFresh: false,
        };
      },
    },
  }));
  expect(await code(app.service.activateRestore({ planId: staged.planId }))).toBe(
    'RESTORE_ACTIVATION_FAILED',
  );
  d.kill();
  expect(dump((await d.launch()).conn())).toEqual(mine);
});

test('if both copies are damaged after the swap, both are kept and nothing new is created', async () => {
  const { d, app, staged } = await readyToActivate((running) => ({
    live: {
      connection: () => running.app.conn(),
      close: () => running.d.kill(),
      open: async () => {
        for (const f of [running.d.paths.live, running.d.paths.rollback])
          fs.writeFileSync(f, fs.readFileSync(f).fill(0x5a));
        throw new Error('damaged');
      },
    },
  }));
  expect(await code(app.service.activateRestore({ planId: staged.planId }))).toBe(
    'RESTORE_ACTIVATION_FAILED',
  );
  for (const f of [d.paths.live, d.paths.rollback, d.paths.journal]) expect(fs.existsSync(f)).toBe(true);
});

test('unsaved write-ahead data stops the swap instead of being lost', async () => {
  const { d, app, staged, mine } = await readyToActivate((running) => ({
    live: {
      connection: () => running.app.conn(),
      close: () => {
        running.d.kill();
        fs.writeFileSync(`${running.d.paths.live}-wal`, 'x');
      },
      open: async () => ({ status: 'ready' }),
    },
  }));
  expect(await code(app.service.activateRestore({ planId: staged.planId }))).toBe('RESTORE_ROLLED_BACK');
  fs.rmSync(`${d.paths.live}-wal`);
  expect(dump((await d.launch()).conn())).toEqual(mine);
});

test('missing files, foreign plans and a closed database are refused by name', async () => {
  const { d, app, staged } = await readyToActivate();
  const cachePath = `${d.cacheDir}/nowhere`;
  expect(await code(app.service.estimateRestoreStorage({ cachePath, includeRecoveryBackup: true }))).toBe(
    'FILE_UNREADABLE',
  );
  expect(await code(app.service.discardStaged({ planId: 'other' }))).toBe('NOT_FOUND');
  expect(fs.existsSync(d.paths.staging)).toBe(true);
  await value(app.service.discardStaged({ planId: staged.planId }));

  const closed = await d.launch({
    live: { connection: () => null, close: () => undefined, open: async () => ({ status: 'ready' }) },
  });
  expect(await code(closed.service.createBackup({ passphrase: PASSPHRASE }))).toBe('DB_UNAVAILABLE');
});

test('a file that stops right after its header is reported as incomplete', async () => {
  const { app } = { app: await device().launch() };
  const made = await value(app.service.createBackup({ passphrase: PASSPHRASE }));
  const bytes = fs.readFileSync(made.cachePath);
  fs.writeFileSync(made.cachePath, bytes.subarray(0, 12 + bytes.readUInt32BE(8)));
  expect(await code(app.service.verify({ cachePath: made.cachePath, passphrase: PASSPHRASE }))).toBe(
    'TRUNCATED',
  );
});

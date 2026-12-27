import type { BackupFileGateway, BackupService, Result } from '@/core/contracts';
import { createFixture, value } from '@/core/db/testing/fixture';
import { createExportFlow } from '../export-flow';
import { createReminderScheduler } from '../reminder-scheduler';

const good =
  <T>(v: T) =>
  async (): Promise<Result<T, never>> => ({ ok: true, value: v });
const bad = (code: string) => async () => ({ ok: false as const, error: { code, message: '' } as never });

async function setup(files: Partial<BackupFileGateway> = {}, backup: Partial<BackupService> = {}) {
  const f = createFixture();
  f.preferences.ensureFirstRun();
  await value(f.preferences.store.set('backup.reminder', { mode: 'weekly' }));
  const deleted: string[] = [];
  const reminders = createReminderScheduler({
    preferences: f.preferences.store,
    deviceStatus: f.preferences.deviceStatus,
    time: f.time,
    backupAvailable: true,
    notifier: {
      permission: async () => 'granted',
      request: async () => 'granted',
      schedule: async (at) => String(at),
      cancel: async () => undefined,
    },
  });
  await value(reminders.reconcile());
  f.goTo('2026-03-20');
  const flow = createExportFlow({
    backup: {
      createBackup: good({ cachePath: '/c/a', suggestedFileName: 'a', sizeBytes: 1, summary: {} }),
      verify: good({}),
      ...backup,
    } as unknown as BackupService,
    files: {
      chooseDestination: good({ displayName: 'a (1)', opaqueUri: 'content://x' }),
      copyCacheFileToDestination: good({ bytesWritten: 1 }),
      readBackFromDestination: good({ cachePath: '/c/back' }),
      deleteCacheFile: async (p: string) => (deleted.push(p), { ok: true, value: undefined }),
      ...files,
    } as BackupFileGateway,
    deviceStatus: f.preferences.deviceStatus,
    reminders,
    time: f.time,
  });
  const snapshot = async () => ({
    status: await value(f.preferences.deviceStatus.getBackupStatus()),
    state: await value(reminders.getState()),
    ids: await value(f.preferences.store.get('notifications.scheduledIds')),
  });
  return { f, run: () => flow.run({ passphrase: 'x' }), snapshot, deleted };
}

test('a verified export records both times and moves the reminder', async () => {
  const { f, run, snapshot, deleted } = await setup();
  expect(await run()).toEqual({ status: 'verified', fileName: 'a (1)', at: f.clock.ms });
  const s = await snapshot();
  expect(s.status).toMatchObject({
    lastExportAt: f.clock.ms,
    lastVerifiedAt: f.clock.ms,
    lastVerifiedFileName: 'a (1)',
  });
  expect(s.state).toMatchObject({ overdue: false, unverifiedExport: false });
  expect(deleted).toEqual(['/c/back', '/c/a']);
});

test.each([
  ['read-back fails', { readBackFromDestination: bad('READ_FAILED') }, {}],
  ['the copy does not authenticate', {}, { verify: bad('AUTH_FAILED') }],
])('B-26 %s: saved but not verified, reminder unchanged', async (_name, files, backup) => {
  const { f, run, snapshot } = await setup(files as never, backup as never);
  const before = await snapshot();
  expect(before.state.overdue).toBe(true);
  expect(await run()).toMatchObject({ status: 'unverified' });
  const after = await snapshot();
  expect(after.status).toEqual({ ...before.status, lastExportAt: f.clock.ms });
  expect(after.state).toEqual({ ...before.state, unverifiedExport: true });
});

test.each([
  ['cancelled', { chooseDestination: bad('USER_CANCELLED') }, {}],
  ['failed', { copyCacheFileToDestination: bad('SIZE_MISMATCH') }, {}],
  ['failed', { chooseDestination: bad('PERMISSION_DENIED') }, {}],
  ['cancelled', {}, { createBackup: bad('CANCELLED') }],
  ['failed', {}, { createBackup: bad('CRYPTO_UNAVAILABLE') }],
])('%s export changes no timestamps', async (status, files, backup) => {
  const { run, snapshot } = await setup(files as never, backup as never);
  const before = await snapshot();
  expect(await run()).toMatchObject({ status });
  expect(await snapshot()).toEqual(before);
});

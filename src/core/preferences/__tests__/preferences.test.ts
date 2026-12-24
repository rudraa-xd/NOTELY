import type { PreferenceKey } from '@/core/contracts';
import { code, createFixture, value } from '@/core/db/testing/fixture';

test('portable keys go to preferences, device keys to device_state', async () => {
  const f = createFixture();
  const { store, deviceStatus } = f.preferences;
  expect(await value(store.get('week.startDay'))).toBe('mon');
  await value(store.set('week.startDay', 'sun'));
  await value(store.set('backup.reminder', { mode: 'custom', customDays: 10 }));
  await value(deviceStatus.recordExport(5));
  expect(f.conn.all('SELECT key FROM preferences ORDER BY key')).toEqual([
    { key: 'backup.reminder' },
    { key: 'week.startDay' },
  ]);
  expect(f.conn.all('SELECT key FROM device_state')).toEqual([{ key: 'backup.lastExportAt' }]);
});

test('rejects unknown keys and invalid values; corrupt values fall back to the default', async () => {
  const { store } = createFixture().preferences;
  expect(await code(store.set('nope' as PreferenceKey, 'x' as never))).toBe('VALIDATION_FAILED');
  expect(await code(store.set('backup.reminder', { mode: 'custom' }))).toBe('VALIDATION_FAILED');
  expect(await code(store.set('backup.reminder', { mode: 'custom', customDays: 366 }))).toBe(
    'VALIDATION_FAILED',
  );
  const f = createFixture();
  f.conn.run("INSERT INTO preferences VALUES ('theme.mode', '{bad', 1), ('week.startDay', '\"fri\"', 1)");
  expect(await value(f.preferences.store.get('theme.mode'))).toBe('system');
  expect(await value(f.preferences.store.get('week.startDay'))).toBe('mon');
});

test('first run is recorded once, export and verification separately, and subscribers are told', async () => {
  const f = createFixture();
  f.preferences.ensureFirstRun();
  const first = f.clock.ms;
  f.goTo('2026-04-01');
  f.preferences.ensureFirstRun();
  let calls = 0;
  const off = f.preferences.store.subscribe('backup.lastVerifiedAt', () => calls++);
  await value(f.preferences.deviceStatus.recordExport(100));
  expect(await value(f.preferences.deviceStatus.getBackupStatus())).toEqual({
    lastExportAt: 100,
    lastVerifiedAt: null,
    lastVerifiedFileName: null,
    firstRunAt: first,
    lastRestoreAt: null,
  });
  await value(f.preferences.deviceStatus.recordVerified(120, 'b.notelybak'));
  off();
  await value(f.preferences.deviceStatus.recordVerified(130, null));
  expect(calls).toBe(1);
});

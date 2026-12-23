import type { ReminderConfig } from '@/core/contracts';
import { createFixture, value } from '@/core/db/testing/fixture';
import { atLocalHour } from '@/core/time';
import { computeReminder, notificationTime } from '../reminder-math';
import { createReminderScheduler, type NotificationPermission } from '../reminder-scheduler';

const status = (o: object = {}) => ({
  lastExportAt: null,
  lastVerifiedAt: null,
  lastVerifiedFileName: null,
  firstRunAt: atLocalHour('2026-01-31', 9),
  lastRestoreAt: null,
  ...o,
});

test.each<[ReminderConfig, string | null]>([
  [{ mode: 'off' }, null],
  [{ mode: 'weekly' }, '2026-02-07'],
  [{ mode: 'biweekly' }, '2026-02-14'],
  [{ mode: 'monthly' }, '2026-02-28'], // month end clamps
  [{ mode: 'custom', customDays: 1 }, '2026-02-01'],
  [{ mode: 'custom', customDays: 365 }, '2027-01-31'],
])('B-21 %j counts from first run when nothing was verified', (config, due) => {
  const at = due ? atLocalHour(due, 9) : null; // same wall-clock time, so DST does not shift it
  expect(computeReminder(config, status(), 0)).toMatchObject({ nextDueAt: at, overdue: false });
  if (at === null) return;
  expect(computeReminder(config, status(), at - 1).overdue).toBe(false);
  expect(computeReminder(config, status(), at)).toMatchObject({ overdue: true, reason: 'never_verified' });
});

test('B-21/B-26 an export alone never moves the schedule; a verified backup does', () => {
  const config: ReminderConfig = { mode: 'weekly' };
  const now = atLocalHour('2026-02-20', 9);
  const before = computeReminder(config, status(), now);
  expect(computeReminder(config, status({ lastExportAt: now }), now)).toEqual({
    ...before,
    unverifiedExport: true,
  });
  expect(computeReminder(config, status({ lastExportAt: now - 5, lastVerifiedAt: now }), now)).toMatchObject({
    overdue: false,
    unverifiedExport: false,
    nextDueAt: atLocalHour('2026-02-27', 9),
  });
  const old = status({ lastVerifiedAt: atLocalHour('2026-02-01', 9) });
  expect(computeReminder(config, old, now).reason).toBe('interval_elapsed');
});

test('notifies about 10:00 on the due day, or the next day when that has passed', () => {
  const due = atLocalHour('2026-02-07', 15);
  expect(notificationTime(null, 0)).toBeNull();
  expect(notificationTime(due, atLocalHour('2026-02-01', 9))).toBe(atLocalHour('2026-02-07', 10));
  expect(notificationTime(due, atLocalHour('2026-02-07', 11))).toBe(atLocalHour('2026-02-08', 10));
  expect(notificationTime(due, atLocalHour('2026-02-20', 9))).toBe(atLocalHour('2026-02-21', 10));
});

function setup(permission: NotificationPermission = 'granted', backupAvailable = true) {
  const f = createFixture();
  f.preferences.ensureFirstRun();
  const scheduled = new Map<string, number>();
  let n = 0;
  const scheduler = createReminderScheduler({
    preferences: f.preferences.store,
    deviceStatus: f.preferences.deviceStatus,
    time: f.time,
    backupAvailable,
    notifier: {
      permission: async () => permission,
      request: async () => (permission === 'granted' ? 'granted' : 'denied'),
      schedule: async (at) => {
        scheduled.set(`n${++n}`, at);
        return `n${n}`;
      },
      cancel: async (id) => void scheduled.delete(id),
    },
  });
  return { f, scheduler, scheduled };
}

test('reconcile keeps exactly one notification, even when calls overlap', async () => {
  const { f, scheduler, scheduled } = setup();
  await value(f.preferences.store.set('backup.reminder', { mode: 'weekly' }));
  await Promise.all([scheduler.reconcile(), scheduler.reconcile(), scheduler.reconcile()]);
  expect([...scheduled.values()]).toEqual([atLocalHour('2026-03-18', 10)]);
  await value(f.preferences.deviceStatus.recordExport(f.clock.ms + 1));
  await value(scheduler.reconcile());
  expect([...scheduled.values()]).toEqual([atLocalHour('2026-03-18', 10)]);
  f.goTo('2026-03-15');
  await value(f.preferences.deviceStatus.recordVerified(f.clock.ms, 'x'));
  await value(scheduler.reconcile());
  expect([...scheduled.values()]).toEqual([atLocalHour('2026-03-22', 10)]);
  await value(f.preferences.store.set('backup.reminder', { mode: 'off' }));
  await value(scheduler.reconcile());
  expect(scheduled.size).toBe(0);
});

test('denied permission schedules nothing but the overdue state still works', async () => {
  const { f, scheduler, scheduled } = setup('denied');
  await value(f.preferences.store.set('backup.reminder', { mode: 'weekly' }));
  f.goTo('2026-04-01');
  expect(await value(scheduler.requestPermission())).toBe('denied');
  expect(await value(scheduler.reconcile())).toMatchObject({ overdue: true, permission: 'denied' });
  expect(scheduled.size).toBe(0);
});

test('no reminders while backup is unavailable, whatever a restored preference says', async () => {
  const { f, scheduler, scheduled } = setup('granted', false);
  await value(f.preferences.store.set('backup.reminder', { mode: 'weekly' }));
  f.goTo('2026-04-01');
  expect(await value(scheduler.reconcile())).toMatchObject({ overdue: false, nextDueAt: null });
  expect(scheduled.size).toBe(0);
});

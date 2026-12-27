import type {
  BackupReminderState,
  DeviceStatus,
  PreferenceStore,
  ReminderScheduler,
  TimeService,
} from '@/core/contracts';
import type { Result } from '@/core/contracts';
import { attempt, CodedError } from '@/core/result';
import { computeReminder, notificationTime } from './reminder-math';

export type NotificationPermission = 'unknown' | 'granted' | 'denied';

/** The operating system's local notifications. No remote push exists in this app. */
export interface Notifier {
  permission(): Promise<NotificationPermission>;
  request(): Promise<'granted' | 'denied'>;
  schedule(at: number): Promise<string>;
  cancel(id: string): Promise<void>;
}
export interface ReminderSchedulerDeps {
  preferences: PreferenceStore;
  deviceStatus: DeviceStatus;
  notifier: Notifier;
  time: TimeService;
  /** Without backup support there is nothing to remind about. */
  backupAvailable: boolean;
}

export function createReminderScheduler(deps: ReminderSchedulerDeps): ReminderScheduler {
  const { preferences, deviceStatus, notifier, time } = deps;
  let queue: Promise<unknown> = Promise.resolve();
  /** Runs one at a time: two overlapping reconciles could each leave a notification behind. */
  const exclusive = <T>(work: () => Promise<T>): Promise<T> => {
    const next = queue.then(work, work);
    queue = next.catch(() => undefined);
    return next;
  };

  async function readState(): Promise<BackupReminderState> {
    const config = deps.backupAvailable
      ? unwrap(await preferences.get('backup.reminder'))
      : ({ mode: 'off' } as const);
    const status = unwrap(await deviceStatus.getBackupStatus());
    return { ...computeReminder(config, status, time.now()), permission: await notifier.permission() };
  }
  async function cancelScheduled() {
    const ids = unwrap(await preferences.get('notifications.scheduledIds'));
    if (ids.length === 0) return;
    for (const id of ids) await notifier.cancel(id);
    unwrap(await preferences.set('notifications.scheduledIds', []));
  }

  return {
    requestPermission: () =>
      attempt(async () => {
        const answer = await notifier.request();
        unwrap(await preferences.set('notifications.permission', answer));
        return answer;
      }),
    getState: () => attempt(readState),
    cancelAll: () => attempt(() => exclusive(cancelScheduled)),
    reconcile: () =>
      attempt(() =>
        exclusive(async () => {
          await cancelScheduled();
          const state = await readState();
          const at = notificationTime(state.nextDueAt, time.now());
          if (at !== null && state.permission === 'granted')
            unwrap(await preferences.set('notifications.scheduledIds', [await notifier.schedule(at)]));
          return state;
        }),
      ),
  };
}

function unwrap<T>(r: Result<T>): T {
  if (!r.ok) throw new CodedError(r.error.code, r.error.cause);
  return r.value;
}

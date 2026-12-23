import type { BackupReminderState, BackupStatus, EpochMs, ReminderConfig } from '@/core/contracts';
import { addDays, addDaysToInstant, addMonthsToInstant, atLocalHour, toLocalDate } from '@/core/time';

const NOTIFY_HOUR = 10;

/** PD-2: counted from the last verified backup, or from the first run. Never from the last export. */
export function computeReminder(
  config: ReminderConfig,
  status: BackupStatus,
  now: EpochMs,
): Omit<BackupReminderState, 'permission'> {
  const unverifiedExport =
    status.lastExportAt !== null &&
    (status.lastVerifiedAt === null || status.lastVerifiedAt < status.lastExportAt);
  const base = status.lastVerifiedAt ?? status.firstRunAt;
  const nextDueAt = nextDue(config, base);
  const overdue = nextDueAt !== null && now >= nextDueAt;
  return {
    configured: config,
    overdue,
    nextDueAt,
    unverifiedExport,
    ...(overdue
      ? {
          reason:
            status.lastVerifiedAt === null ? ('never_verified' as const) : ('interval_elapsed' as const),
        }
      : {}),
  };
}

function nextDue(config: ReminderConfig, base: EpochMs): EpochMs | null {
  switch (config.mode) {
    case 'off':
      return null;
    case 'weekly':
      return addDaysToInstant(base, 7);
    case 'biweekly':
      return addDaysToInstant(base, 14);
    case 'monthly':
      return addMonthsToInstant(base, 1);
    case 'custom':
      return addDaysToInstant(base, config.customDays ?? 30);
  }
}

/** About 10:00 on the due day; when that has passed, one nudge about 10:00 the next day. */
export function notificationTime(nextDueAt: EpochMs | null, now: EpochMs): EpochMs | null {
  if (nextDueAt === null) return null;
  const onDueDay = atLocalHour(toLocalDate(nextDueAt), NOTIFY_HOUR);
  return onDueDay > now ? onDueDay : atLocalHour(addDays(toLocalDate(now), 1), NOTIFY_HOUR);
}

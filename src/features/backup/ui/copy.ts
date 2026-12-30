import { formatInstant } from '@/core/time';

/** BACKUP_RESTORE.md section 9. These sentences are fixed; never soften or strengthen them. */
export const COPY = {
  offline:
    'Choose a location on this device or on a drive you control. This app never uploads backups. Cloud-synced folders may upload the file through another app.',
  passphraseLoss:
    'If you lose this passphrase, this backup cannot be recovered. No one can reset it, including the developers.',
  replace:
    'Restoring replaces ALL current data on this device with the data in this backup. This cannot be undone unless you back up your current data first.',
  androidBackup: 'Android cloud backup is turned off for this app. Make your own backups.',
  reminders: 'Reminders are local notifications. Android may delay them.',
  exportUnverified: 'Last export could not be verified. Create the backup again.',
  unavailable:
    'Encrypted backup is not available in this build, so backups cannot be created or restored. The app will not save an unencrypted backup instead.',
} as const;

export const formatWhen = (t: number) => formatInstant(t, "d MMM yyyy 'at' HH:mm");
export const describeOverdue = (lastVerifiedAt: number | null) =>
  lastVerifiedAt === null
    ? 'You have not verified a backup yet.'
    : `Your last verified backup was ${formatWhen(lastVerifiedAt)}.`;
export const describeVerified = (at: number | null, name: string | null) =>
  at === null
    ? 'Not verified.'
    : `Last verified: ${formatWhen(at)}${name ? ` (file: ${name})` : ''}. This only means that file could be read at that time; it may have been moved or deleted since.`;
export const describeExport = (at: number | null) =>
  at === null ? 'No backup saved yet.' : `Last backup saved: ${formatWhen(at)}.`;

export const formatBytes = (n: number): string =>
  n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`;

const PHASES: Record<string, string> = {
  'deriving-key': 'Preparing the encryption key…',
  encrypting: 'Encrypting your data…',
  saving: 'Saving the file…',
  verifying: 'Checking the saved file…',
  reading: 'Reading the backup…',
  checking: 'Checking the data…',
};
export const describePhase = (phase: string) => PHASES[phase] ?? 'Working…';

export const COUNTED: { table: string; one: string; many: string }[] = [
  { table: 'notes', one: 'note', many: 'notes' },
  { table: 'note_attachments', one: 'attachment', many: 'attachments' },
  { table: 'folders', one: 'folder', many: 'folders' },
  { table: 'tags', one: 'tag', many: 'tags' },
  { table: 'tasks', one: 'task', many: 'tasks' },
  { table: 'habits', one: 'habit', many: 'habits' },
  { table: 'habit_checkins', one: 'habit check-in', many: 'habit check-ins' },
  { table: 'planner_items', one: 'planner item', many: 'planner items' },
];
export const describeCounts = (counts: Record<string, number>): string =>
  COUNTED.filter((c) => (counts[c.table] ?? 0) > 0)
    .map((c) => `${counts[c.table]} ${counts[c.table] === 1 ? c.one : c.many}`)
    .join(', ') || 'nothing';

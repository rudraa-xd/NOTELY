import { z } from 'zod';
import { EpochMsSchema } from './primitives';

const nullableMs = EpochMsSchema.nullable();

export const ReminderConfigSchema = z
  .strictObject({
    mode: z.enum(['off', 'weekly', 'biweekly', 'monthly', 'custom']),
    customDays: z.number().int().min(1).max(365).exactOptional(),
  })
  .refine((r) => r.mode !== 'custom' || r.customDays !== undefined);

/** SCHEMA.md section 3. `portable` keys are exported in backups; the rest never leave the device. */
export const PREFERENCE_REGISTRY = {
  'theme.mode': { schema: z.enum(['system', 'light', 'dark']), default: 'system', portable: true },
  'week.startDay': { schema: z.enum(['mon', 'sun', 'sat']), default: 'mon', portable: true },
  'backup.reminder': { schema: ReminderConfigSchema, default: { mode: 'off' }, portable: true },
  'backup.lastExportAt': { schema: nullableMs, default: null, portable: false },
  'backup.lastVerifiedAt': { schema: nullableMs, default: null, portable: false },
  'backup.lastVerifiedFileName': { schema: z.string().nullable(), default: null, portable: false },
  'backup.lastRestoreAt': { schema: nullableMs, default: null, portable: false },
  'app.firstRunAt': { schema: EpochMsSchema, default: 0, portable: false },
  'notifications.permission': {
    schema: z.enum(['unknown', 'granted', 'denied']),
    default: 'unknown',
    portable: false,
  },
  'notifications.scheduledIds': { schema: z.array(z.string()), default: [], portable: false },
} as const satisfies Record<string, { schema: z.ZodType; default: unknown; portable: boolean }>;

export type PreferenceKey = keyof typeof PREFERENCE_REGISTRY;
export type PreferenceValue<K extends PreferenceKey> = z.infer<(typeof PREFERENCE_REGISTRY)[K]['schema']>;

export const isPreferenceKey = (k: string): k is PreferenceKey => Object.hasOwn(PREFERENCE_REGISTRY, k);

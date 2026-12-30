import { z } from 'zod';
import {
  AttachmentKindSchema,
  AttachmentMimeSchema,
  EpochMsSchema,
  IdSchema,
  isPreferenceKey,
  LocalDateSchema,
  MAX_ATTACHMENT_BYTES,
  PREFERENCE_REGISTRY,
  PrioritySchema,
  Sha256HexSchema,
  WeekdayMaskSchema,
} from '@/core/contracts';
import { EXPORTED_TABLES, isPortablePreference } from '@/core/db/backup-registry';
import type { SqlRow } from '@/core/db/client';

const flag = z.union([z.literal(0), z.literal(1)]);
const at = EpochMsSchema;
const text = z.string();
const stamps = { created_at: at, updated_at: at };

function validPreference(p: { key: string; value_json: string }): boolean {
  if (!isPreferenceKey(p.key) || !isPortablePreference(p.key)) return false;
  try {
    return PREFERENCE_REGISTRY[p.key].schema.safeParse(JSON.parse(p.value_json)).success;
  } catch {
    return false;
  }
}

/** Strict schema per exported table for schemaVersion 1, in archive order. SQL CHECKs enforce cross-column rules. */
const V1: Record<string, z.ZodType> = {
  folders: z.strictObject({ id: IdSchema, name: text.min(1).max(80), ...stamps }),
  tags: z.strictObject({ id: IdSchema, name: text.min(1).max(40), created_at: at }),
  notes: z.strictObject({
    id: IdSchema,
    folder_id: IdSchema.nullable(),
    title: text.max(200),
    body: text.max(200_000),
    is_pinned: flag,
    archived_at: at.nullable(),
    ...stamps,
  }),
  note_tags: z.strictObject({ note_id: IdSchema, tag_id: IdSchema }),
  tasks: z.strictObject({
    id: IdSchema,
    title: text.min(1).max(200),
    details: text.nullable(),
    priority: PrioritySchema,
    due_date: LocalDateSchema.nullable(),
    completed_at: at.nullable(),
    completed_date: LocalDateSchema.nullable(),
    ...stamps,
  }),
  habits: z.strictObject({
    id: IdSchema,
    name: text.min(1).max(80),
    description: text.nullable(),
    start_date: LocalDateSchema,
    archived_on: LocalDateSchema.nullable(),
    ...stamps,
  }),
  habit_schedule_versions: z.strictObject({
    habit_id: IdSchema,
    effective_from: LocalDateSchema,
    weekdays: WeekdayMaskSchema,
  }),
  habit_checkins: z.strictObject({ habit_id: IdSchema, local_date: LocalDateSchema, checked_at: at }),
  planner_items: z.strictObject({
    id: IdSchema,
    kind: z.enum(['activity', 'task']),
    title: text.min(1).max(200),
    details: text.nullable(),
    start_minute: z.number().int().min(0).max(1439).nullable(),
    duration_minutes: z.number().int().min(1).max(1440).nullable(),
    recurrence: z.enum(['none', 'weekly']),
    one_off_date: LocalDateSchema.nullable(),
    weekdays: WeekdayMaskSchema.nullable(),
    interval_weeks: z.number().int().min(1).max(4).nullable(),
    anchor_date: LocalDateSchema.nullable(),
    end_date: LocalDateSchema.nullable(),
    ...stamps,
  }),
  planner_completions: z.strictObject({ item_id: IdSchema, local_date: LocalDateSchema, completed_at: at }),
  planner_exceptions: z.strictObject({ item_id: IdSchema, local_date: LocalDateSchema }),
  preferences: z.strictObject({ key: text, value_json: text, updated_at: at }).refine(validPreference),
};

/** schemaVersion 2 adds finished archive periods, stored between the schedule and the check-ins. */
const V2: Record<string, z.ZodType> = {
  ...V1,
  habit_archive_periods: z.strictObject({
    habit_id: IdSchema,
    archived_from: LocalDateSchema,
    archived_until: LocalDateSchema,
  }),
};

/** schemaVersion 3 adds note_attachments after notes. */
const V3: Record<string, z.ZodType> = {
  ...V2,
  note_attachments: z
    .strictObject({
      id: IdSchema,
      note_id: IdSchema,
      kind: AttachmentKindSchema,
      mime_type: AttachmentMimeSchema,
      file_name: text.min(1).max(255),
      byte_size: z.number().int().min(1).max(MAX_ATTACHMENT_BYTES),
      sha256: Sha256HexSchema,
      stream_header_b64: text.length(32),
      width: z.number().int().positive().nullable(),
      height: z.number().int().positive().nullable(),
      created_at: at,
    })
    .refine(
      (r) =>
        (r.kind === 'image' && r.mime_type !== 'application/pdf') ||
        (r.kind === 'pdf' && r.mime_type === 'application/pdf'),
    )
    .refine((r) => (r.width === null && r.height === null) || (r.width !== null && r.height !== null)),
};

export interface SchemaDefinition {
  /** Exported tables in archive order, each with its strict row schema. */
  tables: readonly { name: string; row: z.ZodType }[];
}
/** Turns one row of version N into rows of version N + 1. */
export type Upcaster = (table: string, row: SqlRow) => { table: string; row: SqlRow }[];

export interface SchemaHistory {
  definitions: Record<number, SchemaDefinition>;
  upcasters: Record<number, Upcaster>;
}

const TABLES_V2 = [
  'folders',
  'tags',
  'notes',
  'note_tags',
  'tasks',
  'habits',
  'habit_schedule_versions',
  'habit_archive_periods',
  'habit_checkins',
  'planner_items',
  'planner_completions',
  'planner_exceptions',
  'preferences',
] as const;

/** Every released schemaVersion stays here for good, with an upcaster to the next one (ADR-016). */
export const SCHEMA_HISTORY: SchemaHistory = {
  definitions: {
    1: { tables: Object.entries(V1).map(([name, row]) => ({ name, row })) },
    2: { tables: TABLES_V2.map((name) => ({ name, row: V2[name] as z.ZodType })) },
    3: { tables: EXPORTED_TABLES.map((t) => ({ name: t.name, row: V3[t.name] as z.ZodType })) },
  },
  upcasters: {
    // Version 1 kept no finished archive periods, so there is nothing to convert.
    1: (table, row) => [{ table, row }],
    // Version 2 kept no attachments, so existing rows map 1:1.
    2: (table, row) => [{ table, row }],
  },
};

export function upcast(
  history: SchemaHistory,
  from: number,
  to: number,
  table: string,
  row: SqlRow,
): { table: string; row: SqlRow }[] {
  let rows = [{ table, row }];
  for (let v = from; v < to; v++) {
    const step = history.upcasters[v];
    if (!step) throw new Error(`missing upcaster ${v}`);
    rows = rows.flatMap((r) => step(r.table, r.row));
  }
  return rows;
}

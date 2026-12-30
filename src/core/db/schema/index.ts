import { sql } from 'drizzle-orm';
import { check, index, integer, primaryKey, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';

const id = () => text('id').primaryKey();
const createdAt = () => integer('created_at').notNull();
const updatedAt = () => integer('updated_at').notNull();

export const folders = sqliteTable(
  'folders',
  { id: id(), name: text('name').notNull(), createdAt: createdAt(), updatedAt: updatedAt() },
  (t) => [
    uniqueIndex('uq_folders_name').on(sql`${t.name} COLLATE NOCASE`),
    check('ck_folders_name', sql`length(${t.name}) BETWEEN 1 AND 80`),
  ],
);

export const notes = sqliteTable(
  'notes',
  {
    id: id(),
    folderId: text('folder_id').references(() => folders.id, { onDelete: 'set null' }),
    title: text('title').notNull().default(''),
    body: text('body').notNull().default(''),
    isPinned: integer('is_pinned', { mode: 'boolean' }).notNull().default(false),
    archivedAt: integer('archived_at'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index('idx_notes_list').on(t.archivedAt, sql`${t.isPinned} DESC`, sql`${t.updatedAt} DESC`),
    index('idx_notes_folder').on(t.folderId, t.archivedAt, sql`${t.updatedAt} DESC`),
    check('ck_notes_title', sql`length(${t.title}) <= 200`),
    check('ck_notes_pinned', sql`${t.isPinned} IN (0, 1)`),
  ],
);

export const noteAttachments = sqliteTable(
  'note_attachments',
  {
    id: id(),
    noteId: text('note_id')
      .notNull()
      .references(() => notes.id, { onDelete: 'cascade' }),
    kind: text('kind', { enum: ['image', 'pdf'] }).notNull(),
    mimeType: text('mime_type', {
      enum: ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'],
    }).notNull(),
    fileName: text('file_name').notNull(),
    byteSize: integer('byte_size').notNull(),
    sha256: text('sha256').notNull(),
    streamHeaderB64: text('stream_header_b64').notNull(),
    width: integer('width'),
    height: integer('height'),
    createdAt: createdAt(),
  },
  (t) => [
    index('idx_note_attachments_note').on(t.noteId, t.createdAt),
    check('ck_att_kind', sql`${t.kind} IN ('image', 'pdf')`),
    check('ck_att_mime', sql`${t.mimeType} IN ('image/jpeg', 'image/png', 'image/webp', 'application/pdf')`),
    check(
      'ck_att_kind_mime',
      sql`(${t.kind} = 'image' AND ${t.mimeType} IN ('image/jpeg', 'image/png', 'image/webp')) OR (${t.kind} = 'pdf' AND ${t.mimeType} = 'application/pdf')`,
    ),
    check('ck_att_name', sql`length(${t.fileName}) BETWEEN 1 AND 255`),
    check('ck_att_size', sql`${t.byteSize} BETWEEN 1 AND 26214400`),
    check('ck_att_sha256', sql`length(${t.sha256}) = 64`),
    check('ck_att_header', sql`length(${t.streamHeaderB64}) = 32`),
    check(
      'ck_att_dims',
      sql`(${t.width} IS NULL AND ${t.height} IS NULL) OR (${t.width} > 0 AND ${t.height} > 0)`,
    ),
  ],
);

export const tags = sqliteTable(
  'tags',
  { id: id(), name: text('name').notNull(), createdAt: createdAt() },
  (t) => [
    uniqueIndex('uq_tags_name').on(sql`${t.name} COLLATE NOCASE`),
    check('ck_tags_name', sql`length(${t.name}) BETWEEN 1 AND 40`),
  ],
);

export const noteTags = sqliteTable(
  'note_tags',
  {
    noteId: text('note_id')
      .notNull()
      .references(() => notes.id, { onDelete: 'cascade' }),
    tagId: text('tag_id')
      .notNull()
      .references(() => tags.id, { onDelete: 'cascade' }),
  },
  (t) => [primaryKey({ columns: [t.noteId, t.tagId] }), index('idx_note_tags_tag').on(t.tagId)],
);

export const tasks = sqliteTable(
  'tasks',
  {
    id: id(),
    title: text('title').notNull(),
    details: text('details'),
    priority: integer('priority').notNull().default(1),
    dueDate: text('due_date'),
    completedAt: integer('completed_at'),
    completedDate: text('completed_date'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index('idx_tasks_due').on(t.dueDate),
    index('idx_tasks_completed_date').on(t.completedDate),
    index('idx_tasks_open').on(t.completedAt, t.dueDate),
    check('ck_tasks_title', sql`length(${t.title}) BETWEEN 1 AND 200`),
    check('ck_tasks_priority', sql`${t.priority} IN (0, 1, 2)`),
    check('ck_tasks_completed', sql`(${t.completedAt} IS NULL) = (${t.completedDate} IS NULL)`),
  ],
);

export const habits = sqliteTable(
  'habits',
  {
    id: id(),
    name: text('name').notNull(),
    description: text('description'),
    startDate: text('start_date').notNull(),
    archivedOn: text('archived_on'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [check('ck_habits_name', sql`length(${t.name}) BETWEEN 1 AND 80`)],
);

export const habitScheduleVersions = sqliteTable(
  'habit_schedule_versions',
  {
    habitId: text('habit_id')
      .notNull()
      .references(() => habits.id, { onDelete: 'cascade' }),
    effectiveFrom: text('effective_from').notNull(),
    weekdays: integer('weekdays').notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.habitId, t.effectiveFrom] }),
    check('ck_schedule_weekdays', sql`${t.weekdays} BETWEEN 1 AND 127`),
  ],
);

/** Finished archive periods, `archivedUntil` excluded. An open one is `habits.archivedOn`. */
export const habitArchivePeriods = sqliteTable(
  'habit_archive_periods',
  {
    habitId: text('habit_id')
      .notNull()
      .references(() => habits.id, { onDelete: 'cascade' }),
    archivedFrom: text('archived_from').notNull(),
    archivedUntil: text('archived_until').notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.habitId, t.archivedFrom] }),
    check('ck_archive_period', sql`${t.archivedUntil} > ${t.archivedFrom}`),
  ],
);

export const habitCheckins = sqliteTable(
  'habit_checkins',
  {
    habitId: text('habit_id')
      .notNull()
      .references(() => habits.id, { onDelete: 'cascade' }),
    localDate: text('local_date').notNull(),
    checkedAt: integer('checked_at').notNull(),
  },
  (t) => [primaryKey({ columns: [t.habitId, t.localDate] }), index('idx_checkins_date').on(t.localDate)],
);

export const plannerItems = sqliteTable(
  'planner_items',
  {
    id: id(),
    kind: text('kind', { enum: ['activity', 'task'] }).notNull(),
    title: text('title').notNull(),
    details: text('details'),
    startMinute: integer('start_minute'),
    durationMinutes: integer('duration_minutes'),
    recurrence: text('recurrence', { enum: ['none', 'weekly'] }).notNull(),
    oneOffDate: text('one_off_date'),
    weekdays: integer('weekdays'),
    intervalWeeks: integer('interval_weeks'),
    anchorDate: text('anchor_date'),
    endDate: text('end_date'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index('idx_planner_one_off').on(t.oneOffDate),
    index('idx_planner_recurring').on(t.recurrence, t.anchorDate, t.endDate),
    check('ck_planner_kind', sql`${t.kind} IN ('activity', 'task')`),
    check('ck_planner_title', sql`length(${t.title}) BETWEEN 1 AND 200`),
    check('ck_planner_start', sql`${t.startMinute} IS NULL OR ${t.startMinute} BETWEEN 0 AND 1439`),
    check(
      'ck_planner_duration',
      sql`${t.durationMinutes} IS NULL OR ${t.durationMinutes} BETWEEN 1 AND 1440`,
    ),
    check('ck_planner_weekdays', sql`${t.weekdays} IS NULL OR ${t.weekdays} BETWEEN 1 AND 127`),
    check('ck_planner_interval', sql`${t.intervalWeeks} IS NULL OR ${t.intervalWeeks} BETWEEN 1 AND 4`),
    check(
      'ck_planner_recurrence',
      sql`(${t.recurrence} = 'none' AND ${t.oneOffDate} IS NOT NULL AND ${t.weekdays} IS NULL AND ${t.intervalWeeks} IS NULL AND ${t.anchorDate} IS NULL AND ${t.endDate} IS NULL) OR (${t.recurrence} = 'weekly' AND ${t.oneOffDate} IS NULL AND ${t.weekdays} IS NOT NULL AND ${t.intervalWeeks} IS NOT NULL AND ${t.anchorDate} IS NOT NULL)`,
    ),
  ],
);

export const plannerCompletions = sqliteTable(
  'planner_completions',
  {
    itemId: text('item_id')
      .notNull()
      .references(() => plannerItems.id, { onDelete: 'cascade' }),
    localDate: text('local_date').notNull(),
    completedAt: integer('completed_at').notNull(),
  },
  (t) => [primaryKey({ columns: [t.itemId, t.localDate] }), index('idx_pcomp_date').on(t.localDate)],
);

export const plannerExceptions = sqliteTable(
  'planner_exceptions',
  {
    itemId: text('item_id')
      .notNull()
      .references(() => plannerItems.id, { onDelete: 'cascade' }),
    localDate: text('local_date').notNull(),
  },
  (t) => [primaryKey({ columns: [t.itemId, t.localDate] })],
);

export const preferences = sqliteTable('preferences', {
  key: text('key').primaryKey(),
  valueJson: text('value_json').notNull(),
  updatedAt: updatedAt(),
});

export const deviceState = sqliteTable('device_state', {
  key: text('key').primaryKey(),
  valueJson: text('value_json').notNull(),
  updatedAt: updatedAt(),
});

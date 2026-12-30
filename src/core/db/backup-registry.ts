import { isPreferenceKey, PREFERENCE_REGISTRY } from '@/core/contracts';

type ExportedTable = { name: string; class: 'exported'; columns: readonly string[]; key: readonly string[] };
type DeviceOnlyTable = { name: string; class: 'device-only'; columns: readonly string[] };

const exported = (name: string, columns: string, key = 'id'): ExportedTable => ({
  name,
  class: 'exported',
  columns: columns.split(' '),
  key: key.split(' '),
});

/**
 * ADR-011. Every table and column must be listed here (test B-01). Exported tables are in dependency
 * order, parents first; `key` is the primary key, which fixes the row order inside an archive.
 */
export const BACKUP_TABLE_REGISTRY: readonly (ExportedTable | DeviceOnlyTable)[] = [
  exported('folders', 'id name created_at updated_at'),
  exported('tags', 'id name created_at'),
  exported('notes', 'id folder_id title body is_pinned archived_at created_at updated_at'),
  exported(
    'note_attachments',
    'id note_id kind mime_type file_name byte_size sha256 stream_header_b64 width height created_at',
  ),
  exported('note_tags', 'note_id tag_id', 'note_id tag_id'),
  exported('tasks', 'id title details priority due_date completed_at completed_date created_at updated_at'),
  exported('habits', 'id name description start_date archived_on created_at updated_at'),
  exported('habit_schedule_versions', 'habit_id effective_from weekdays', 'habit_id effective_from'),
  exported('habit_archive_periods', 'habit_id archived_from archived_until', 'habit_id archived_from'),
  exported('habit_checkins', 'habit_id local_date checked_at', 'habit_id local_date'),
  exported(
    'planner_items',
    'id kind title details start_minute duration_minutes recurrence one_off_date weekdays interval_weeks anchor_date end_date created_at updated_at',
  ),
  exported('planner_completions', 'item_id local_date completed_at', 'item_id local_date'),
  exported('planner_exceptions', 'item_id local_date', 'item_id local_date'),
  exported('preferences', 'key value_json updated_at', 'key'),
  { name: 'device_state', class: 'device-only', columns: ['key', 'value_json', 'updated_at'] },
];

export const EXPORTED_TABLES = BACKUP_TABLE_REGISTRY.filter(
  (t): t is ExportedTable => t.class === 'exported',
);

/** User content only: portable preferences alone do not make a database "non-empty". */
export const CONTENT_TABLES = EXPORTED_TABLES.filter((t) => t.name !== 'preferences');

export const isPortablePreference = (key: string): boolean =>
  isPreferenceKey(key) && PREFERENCE_REGISTRY[key].portable;

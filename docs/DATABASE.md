# DATABASE.md

> Owner: A · Schema changes are authored by A and need Dev B's approval (`contract/` PR) · Schema version: **3** · Updated: 2026-12-31 · Types: [SCHEMA.md](SCHEMA.md)

## 1. Engine and conventions
SQLite via `expo-sqlite`, SQLCipher-encrypted ([ADR-010](DECISIONS.md#adr-010)), Drizzle schema in `src/core/db/schema/`. Per connection: `PRAGMA foreign_keys = ON; PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL` (finalized in S-2). Primary keys are `TEXT` `Id`. Instants `INTEGER` epoch ms UTC (`*_at`). Calendar days `TEXT` `YYYY-MM-DD` (`*_date`, `*_on`). Booleans `INTEGER` 0/1. Table and column names use `snake_case`; TypeScript entity properties use camelCase and repositories map between them ([SCHEMA.md §2](SCHEMA.md#2-entities-and-table-mapping)). All text is UTF-8. No BLOB columns in v1.

## 2. Table index
| Table | Class | Purpose |
|---|---|---|
| `folders` | exported | flat note folders |
| `notes` | exported | Markdown notes (`body` may contain validated standalone `::notely-att[<uuid>]` lines) |
| `note_attachments` | exported | encrypted note image/PDF attachment metadata |
| `tags` | exported | tag names |
| `note_tags` | exported | note↔tag join |
| `tasks` | exported | one-off tasks |
| `habits` | exported | habit definitions |
| `habit_schedule_versions` | exported | effective-dated weekday schedules |
| `habit_archive_periods` | exported | one row per finished archive period of a habit |
| `habit_checkins` | exported | one row per habit per completed day |
| `planner_items` | exported | one-off/recurring planner activities and tasks |
| `planner_completions` | exported | completed occurrences (history) |
| `planner_exceptions` | exported | skipped occurrences |
| `preferences` | exported | portable preferences (registry-controlled keys) |
| `device_state` | device-only | device status: backup status, first run, notification and lock state |
Not tables of the app model: Drizzle's migration bookkeeping table (device-only, never exported).
Export order = dependency order: `folders, tags, notes, note_attachments, note_tags, tasks, habits, habit_schedule_versions, habit_archive_periods, habit_checkins, planner_items, planner_completions, planner_exceptions, preferences`.

## 3. Tables
### folders
`id` PK · `name` TEXT NOT NULL CHECK length 1..80 · `created_at` · `updated_at`. UNIQUE(`name` COLLATE NOCASE).
### notes
`id` PK · `folder_id` TEXT NULL → folders(id) **ON DELETE SET NULL** · `title` TEXT NOT NULL DEFAULT '' (≤200) · `body` TEXT NOT NULL DEFAULT '' (Markdown with standalone `::notely-att[<uuid>]` markers, ≤200,000 chars, enforced in service) · `is_pinned` INTEGER NOT NULL DEFAULT 0 CHECK IN (0,1) · `archived_at` INTEGER NULL · `created_at` · `updated_at`.
Indexes: `idx_notes_list (archived_at, is_pinned DESC, updated_at DESC)`, `idx_notes_folder (folder_id, archived_at, updated_at DESC)`.
### note_attachments (schema version 3)
`id` PK · `note_id` TEXT NOT NULL → notes(id) **ON DELETE CASCADE** · `kind` TEXT NOT NULL CHECK IN ('image','pdf') · `mime_type` TEXT NOT NULL CHECK IN ('image/jpeg','image/png','image/webp','application/pdf') · `file_name` TEXT NOT NULL · `byte_size` INTEGER NOT NULL CHECK (> 0 AND ≤ 26214400) · `sha256` TEXT NOT NULL · `stream_header_b64` TEXT NOT NULL · `width` INTEGER NULL · `height` INTEGER NULL · `created_at` INTEGER NOT NULL.
Index: `idx_note_attachments_note (note_id, created_at ASC, id ASC)`.
Encrypted bytes are stored off-DB in app-private `attachments/<id>.enc` (libsodium `secretstream` under `attachments.key.v1`).
### tags / note_tags
`tags`: `id` PK · `name` TEXT NOT NULL (1..40) UNIQUE COLLATE NOCASE · `created_at`.
`note_tags`: `note_id` → notes **CASCADE** · `tag_id` → tags **CASCADE** · PK(`note_id`,`tag_id`) · index `idx_note_tags_tag (tag_id)`.
### tasks
`id` PK · `title` TEXT NOT NULL (1..200) · `details` TEXT NULL · `priority` INTEGER NOT NULL DEFAULT 1 CHECK IN (0,1,2) (0 low,1 medium,2 high) · `due_date` TEXT NULL · `completed_at` INTEGER NULL · `completed_date` TEXT NULL · `created_at` · `updated_at`.
CHECK: `(completed_at IS NULL) = (completed_date IS NULL)`.
Indexes: `idx_tasks_due (due_date)`, `idx_tasks_completed_date (completed_date)`, `idx_tasks_open (completed_at, due_date)`.
### habits
`id` PK · `name` TEXT NOT NULL (1..80) · `description` TEXT NULL · `start_date` TEXT NOT NULL · `archived_on` TEXT NULL · `created_at` · `updated_at`.
### habit_schedule_versions
`habit_id` → habits **CASCADE** · `effective_from` TEXT NOT NULL · `weekdays` INTEGER NOT NULL CHECK BETWEEN 1 AND 127 (Mon=bit0 … Sun=bit6) · PK(`habit_id`,`effective_from`). The schedule in force on date *d* = row with greatest `effective_from ≤ d`. Creating a habit inserts the first row with `effective_from = start_date`.
### habit_archive_periods (schema version 2)
`habit_id` → habits **CASCADE** · `archived_from` TEXT NOT NULL · `archived_until` TEXT NOT NULL, excluded, CHECK `archived_until > archived_from` · PK(`habit_id`,`archived_from`). Finished archive periods only; an open one is `habits.archived_on` ([ADR-025](DECISIONS.md#adr-025)).
### habit_checkins
`habit_id` → habits **CASCADE** · `local_date` TEXT NOT NULL · `checked_at` INTEGER NOT NULL · PK(`habit_id`,`local_date`) · index `idx_checkins_date (local_date)`. Unchecking deletes the row.
### planner_items
`id` PK · `kind` TEXT NOT NULL CHECK IN ('activity','task') · `title` (1..200) · `details` NULL · `start_minute` INTEGER NULL CHECK 0..1439 · `duration_minutes` INTEGER NULL CHECK 1..1440 · `recurrence` TEXT NOT NULL CHECK IN ('none','weekly') · `one_off_date` TEXT NULL · `weekdays` INTEGER NULL (1..127) · `interval_weeks` INTEGER NULL (1..4) · `anchor_date` TEXT NULL · `end_date` TEXT NULL · `created_at` · `updated_at`.
CHECK: recurrence='none' ⇒ `one_off_date` NOT NULL and `weekdays, interval_weeks, anchor_date` NULL; recurrence='weekly' ⇒ `one_off_date` NULL and `weekdays, interval_weeks, anchor_date` NOT NULL. Occurrence rule: date *d* occurs iff `anchor_date ≤ d`, (`end_date` is NULL or `d ≤ end_date`), the weekday bit of *d* is set, and the number of whole ISO (Monday-based) weeks between the week containing `anchor_date` and the week containing *d* is divisible by `interval_weeks`. **Occurrence math always uses ISO Monday weeks, independent of the display week-start preference**, so changing week start never moves occurrences.
Indexes: `idx_planner_one_off (one_off_date)`, `idx_planner_recurring (recurrence, anchor_date, end_date)`.
### planner_completions / planner_exceptions
Both: `item_id` → planner_items **CASCADE** · `local_date` TEXT NOT NULL · PK(`item_id`,`local_date`). `planner_completions` adds `completed_at` INTEGER NOT NULL and index `idx_pcomp_date (local_date)`.
### preferences
`key` TEXT PK · `value_json` TEXT NOT NULL · `updated_at` INTEGER NOT NULL. Only keys marked `portable` in the preference registry are written here.
### device_state (device-only)
`key` TEXT PK · `value_json` TEXT NOT NULL · `updated_at` INTEGER NOT NULL. Keys: `backup.lastExportAt`, `backup.lastVerifiedAt`, `backup.lastVerifiedFileName`, `backup.lastRestoreAt`, `app.firstRunAt`, `notifications.permission`, `notifications.scheduledIds`, `security.appLock` (reserved, unused in MVP).

## 4. Deletion semantics
| Action | Effect |
|---|---|
| Delete folder | notes keep, `folder_id` → NULL |
| Delete note | removes note, its `note_tags`, its `note_attachments` rows (CASCADE), and encrypted `attachments/<id>.enc` files (confirmation in UI) |
| Delete tag | removes `note_tags` rows only |
| Archive note | sets `archived_at`; reversible |
| Delete task | hard delete; its completion disappears from statistics (UI warns) |
| Archive habit (default) | sets `archived_on`; history and schedule kept; stats stop at that date |
| Bring a habit back | stores the finished period in `habit_archive_periods`, clears `archived_on`; those days never count as scheduled |
| Delete habit | hard delete incl. check-ins, schedule versions and archive periods (UI warns "history will be erased") |
| End recurring planner item (default) | sets `end_date`; history kept |
| Delete planner item | cascades completions and exceptions (UI warns) |
| Week rollover | **no data changes ever** |
| Erase all data | explicit destructive flow: close DB, delete DB file, DB key, `attachments/` files, `attachments.key.v1`, and restore directories, then re-run startup |

## 5. Migrations
Drizzle-generated SQL migrations in `src/core/db/migrations/`, applied at startup in order inside a transaction. `schemaVersion` = number of the latest applied migration (1 = initial schema, 2 = `habit_archive_periods`, 3 = `note_attachments`), kept in SQLite's `PRAGMA user_version`; there is no bookkeeping table. Rules: forward-only; never edit an applied migration; migrations are deterministic and offline; every migration PR must (1) update this file and SCHEMA.md, (2) update the backup registry, (3) add an **upcaster** and fixture if an exported table changes ([ADR-016](DECISIONS.md#adr-016)), (4) pass the migration test from the previous fixture.

## 6. Integrity checks
After restore activation and on demand in Settings → Data: `PRAGMA integrity_check`, `PRAGMA foreign_key_check`, schema version equals app's.

## 7. Backup coverage
`BACKUP_TABLE_REGISTRY` (A) lists every table with class and column list; a test enumerates `sqlite_master` and fails on any unclassified table or unlisted column ([TESTING.md §5](TESTING.md#5-backup-test-matrix)). Format mapping: [BACKUP_FORMAT.md §4](BACKUP_FORMAT.md#4-payload-records).

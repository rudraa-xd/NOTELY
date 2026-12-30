# SCHEMA.md — Canonical data model and contracts

> Owner: A (types mirrored in `src/core/contracts/` by A in the IO capacity) · Schema version **3** · Backup format version **2** · Updated: 2026-12-31. Table DDL details: [DATABASE.md](DATABASE.md). If this file and DATABASE.md disagree, fix both in one PR.

## 1. Primitive types
```ts
type Id = string;          // canonical lowercase hyphenated UUID (v7 if ADR-012 confirms, else v4); only core/ids.newId() creates
type EpochMs = number;     // integer UTC milliseconds
type LocalDate = string;   // 'YYYY-MM-DD', device-local calendar day captured at write time
type WeekdayMask = number; // 1..127, Mon=bit0 ... Sun=bit6
type Priority = 0 | 1 | 2; // low, medium, high
```
Zod schemas (`IdSchema`, `LocalDateSchema` with calendar validity check, `WeekdayMaskSchema`) live in `src/core/contracts/primitives.ts`.

## 2. Entities and table mapping
| Entity | Table | | Entity | Table |
|---|---|---|---|---|
| `Folder` | `folders` | | `HabitScheduleVersion` | `habit_schedule_versions` |
| `Note` | `notes` (+ `note_tags` for `tagIds`) | | `HabitCheckin` | `habit_checkins` |
| `NoteAttachment` | `note_attachments` | | `PlannerItem` | `planner_items` |
| `Tag` | `tags` | | `PlannerCompletion` | `planner_completions` |
| `Task` | `tasks` | | `PlannerException` | `planner_exceptions` |
| `Habit` | `habits` | | | |
`habit_archive_periods` has no entity of its own: services read it to decide whether a day is archived.
Preferences: `preferences` (portable) and `device_state` (device-only), see §3.

**Naming rule (normative):** TypeScript entity properties use **camelCase** (`createdAt`, `folderId`, `dueDate`). SQLite table and column names use **snake_case** (`created_at`, `folder_id`, `due_date`; tables are plural snake_case, e.g. `habit_checkins`). **Repositories (Dev A) are the only place that maps between the two** (the Drizzle schema declares the TS property name and the SQL column name together). Contracts, services' public types and the UI see camelCase only; DATABASE.md, SQL and backup archive rows see snake_case only. Preference keys such as `backup.lastVerifiedAt` are dotted string keys and follow neither convention.
```ts
interface Folder { id: Id; name: string; createdAt: EpochMs; updatedAt: EpochMs }
interface Note { id: Id; folderId: Id | null; title: string; body: string; isPinned: boolean;
                 archivedAt: EpochMs | null; createdAt: EpochMs; updatedAt: EpochMs; tagIds: Id[] }
type AttachmentKind = 'image' | 'pdf';
type AttachmentMime = 'image/jpeg' | 'image/png' | 'image/webp' | 'application/pdf';
interface NoteAttachment { id: Id; noteId: Id; kind: AttachmentKind; mimeType: AttachmentMime;
                           fileName: string; byteSize: number; sha256: string;
                           width: number | null; height: number | null; createdAt: EpochMs }
interface Tag { id: Id; name: string; createdAt: EpochMs }
interface Task { id: Id; title: string; details: string | null; priority: Priority; dueDate: LocalDate | null;
                 completedAt: EpochMs | null; completedDate: LocalDate | null; createdAt: EpochMs; updatedAt: EpochMs }
interface Habit { id: Id; name: string; description: string | null; startDate: LocalDate; archivedOn: LocalDate | null;
                  createdAt: EpochMs; updatedAt: EpochMs }
interface HabitScheduleVersion { habitId: Id; effectiveFrom: LocalDate; weekdays: WeekdayMask }
interface HabitCheckin { habitId: Id; localDate: LocalDate; checkedAt: EpochMs }
type PlannerKind = 'activity' | 'task';
type PlannerRecurrence =
  | { type: 'none'; oneOffDate: LocalDate }
  | { type: 'weekly'; weekdays: WeekdayMask; intervalWeeks: 1 | 2 | 3 | 4; anchorDate: LocalDate; endDate: LocalDate | null };
interface PlannerItem { id: Id; kind: PlannerKind; title: string; details: string | null; startMinute: number | null;
                        durationMinutes: number | null; recurrence: PlannerRecurrence; createdAt: EpochMs; updatedAt: EpochMs }
interface PlannerCompletion { itemId: Id; localDate: LocalDate; completedAt: EpochMs }
interface PlannerException { itemId: Id; localDate: LocalDate }
```
(`end_date` for a `none` item is not applicable. In the DB, `recurrence='none'` rows store `one_off_date`; weekly rows store `weekdays, interval_weeks, anchor_date, end_date`.)

## 3. Preferences (registry in `src/core/contracts/preferences.ts`, owner IO)
| Key | Type | Default | Portable (exported) |
|---|---|---|---|
| `theme.mode` | `'system'\|'light'\|'dark'` | `'system'` | yes |
| `week.startDay` | `'mon'\|'sun'\|'sat'` | `'mon'` | yes |
| `backup.reminder` | `{mode:'off'\|'weekly'\|'biweekly'\|'monthly'\|'custom'; customDays?: number /*1..365*/}` | `{mode:'off'}` | yes |
| `backup.lastExportAt` | `EpochMs\|null` | null | **no** (device_state); reporting only, not a reminder reference |
| `backup.lastVerifiedAt` | `EpochMs\|null` | null | **no** — also the reminder reference (PD-2) |
| `backup.lastVerifiedFileName` | `string\|null` | null | **no** |
| `backup.lastRestoreAt` | `EpochMs\|null` | null | **no** |
| `app.firstRunAt` | `EpochMs` | set on first run | **no** |
| `notifications.permission` | `'unknown'\|'granted'\|'denied'` | `'unknown'` | **no** |
| `notifications.scheduledIds` | `string[]` | `[]` | **no** |
New keys must be added here and in the registry with an explicit `portable` flag; a test fails on unregistered keys.

## 4. Derived rules
Single definitions; none of these values is stored.
- **Scheduled day (habit):** habit *h* is scheduled on *d* iff `startDate ≤ d`, *d* is not archived (or was checked in before archiving), and the weekday bit of *d* is set in the schedule version in force on *d*.
- **Archived day (habit):** *d* is archived iff `archivedOn ≤ d` or *d* lies in a row of `habit_archive_periods` (`archived_from ≤ d < archived_until`). An archived day is not scheduled, cannot be checked in and neither extends nor breaks a streak. The one exception is a day that was already checked in when the habit was archived: it stays scheduled and done.
- **Habit streak (current):** count of consecutive scheduled days, going backwards from today, that have a check-in. Today's scheduled day, if not yet checked, does not break the streak (it is skipped) until the day ends. Longest streak is computed over the full history.
- **Consistency (range):** `doneScheduledDays / scheduledDays` for days in `[max(range.start, startDate), min(range.end, today)]`, archived days left out unless already done; defined as `null` when `scheduledDays = 0`.
- **Weekly/monthly consistency:** same formula bucketed by weeks (display week-start preference) or calendar months.
- **Daily completion count:** tasks with `completedDate = d` + planner completions at `d` + habit check-ins at `d`.
- **Planner occurrence:** rule in [DATABASE.md §3 planner_items](DATABASE.md#planner_items), minus `planner_exceptions`, with completion = row in `planner_completions`.
- **Task "Today" list (product decision PD-1, [PRD.md §8](PRD.md#8-product-decisions)):** `dueToday` = tasks with `dueDate = today` (open or completed); `overdue` = tasks with `dueDate < today` that are **not completed**. **Undated tasks do not appear automatically.** No new column or table supports this in the MVP.

## 5. Backup payload mapping
Every exported table above maps 1:1 to row records in the archive using DB column names (snake_case) and the same value types ([BACKUP_FORMAT.md §4](BACKUP_FORMAT.md#4-payload-records)). `Note.tagIds` is not serialized; `note_tags` rows are. `note_attachments.stream_header_b64` is re-created from a fresh per-file secretstream header when attachments are re-encrypted during restore on the destination device.

## 6. Error codes (shared `AppErrorCode`, owner IO)
`VALIDATION_FAILED · NOT_FOUND · CONFLICT · CONSTRAINT_VIOLATION · DB_UNAVAILABLE · DB_ENCRYPTION_UNAVAILABLE · DB_KEY_MISSING · DB_PLAINTEXT_REFUSED · MIGRATION_FAILED · CANCELLED · UNSUPPORTED_FILE_TYPE · ATTACHMENT_TOO_LARGE · ATTACHMENT_CORRUPT · ATTACHMENT_MISSING · ATTACHMENT_KEY_MISSING · NO_VIEWER_APP · ANDROID_VERSION_UNSUPPORTED` plus backup codes in [API-CONTRACTS.md §C-9](API-CONTRACTS.md#c-9).

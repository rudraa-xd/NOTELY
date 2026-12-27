# PRD.md — Product Requirements

> Owner: A (IO) · Status: Draft for IO approval · Updated: 2026-12-16 · Glossary: [PROJECT-REFERENCE.md](PROJECT-REFERENCE.md#glossary)

## 1. Goals
Personal, fast, private productivity workspace on Android that works fully offline; low RAM/battery/storage; no accounts; data survives phone loss through a **user-controlled encrypted backup**.

## 2. Non-goals (MVP)
Cloud sync, accounts, collaboration, password vault, advanced rich text, partial/merge restore, background cloud upload, iOS, widgets, attachments/images in notes, nested folders, subtasks.

## 3. MVP definition ("Today's MVP")
Tested Android app with local encrypted persistence; tasks, habits, notes, dashboard, basic weekly planner; statistics basics; **full encrypted backup + replace-all restore with local reminders**. Phase 4 completes backup; Phases 2–3 progressively register tables.

## 4. Feature requirements (acceptance = observable behavior)
**FR-1 Dashboard** — Shows today's tasks (due today + overdue open; undated tasks do not appear — PD-1), today's scheduled habits with one-tap check-in, today's planner items, weekly progress, quick actions (new task/note/check-in). Acceptance: cold open shows today without navigation; check-in updates immediately and persists.
**FR-2 Tasks** — Create/read/update/delete; priority low/medium/high; optional due date; complete/uncomplete; "Today" checklist view (rule: [PD-1](#8-product-decisions)). Acceptance: completion stores completion date; deleting asks confirmation.
**FR-3 Notes** — CRUD; flat folders; tags; search (title/body, archived notes included, see PD-3); pin; archive; Markdown basic formatting. Acceptance: search returns matches in <300 ms for 5,000 notes on a mid-range device (target).
**FR-4 Habits** — Weekly schedule (weekday set); daily check-in; streaks; consistency history; changing the schedule never rewrites past expectations; archive keeps history, and days spent archived never count as scheduled or missed, also after the habit is brought back.
**FR-5 Planner** — Week view; one-off and weekly-recurring activities/tasks (interval 1–4 weeks, optional end date); skip single occurrence; complete occurrence; history preserved after rollover.
**FR-6 Statistics** — Daily completion counts, weekly and monthly habit consistency, per-habit streaks, derived from stored records.
**FR-7 Privacy (design only in MVP)** — Hidden/locked notes and app lock designed (SECURITY.md), not implemented. Notes never advertised as secure storage.
**FR-8 Settings** — Theme (system/light/dark), week start, Backup & Restore, data management (erase all with confirmation).
**FR-9 Backup & Restore (first-class)** —
  - FR-9.1 One full manual backup of all `exported` tables (notes incl. any text users typed, folders, tags, tasks, habits + schedule versions + check-ins, planner items + completions + exceptions, portable preferences).
  - FR-9.2 Versioned, portable, encrypted archive; restorable after reinstall/format/new compatible device.
  - FR-9.3 Separate user passphrase (≥12 chars, entered twice); never stored; keys/passphrase never in archive.
  - FR-9.4 Save/open through the Android system document picker; no upload, no cloud API; UI tells the user to choose a **local** destination for a strictly offline backup.
  - FR-9.5 Restore validates archive, version, integrity, schema, storage **before** touching data; replace-all only; explicit destructive warning; optional protected recovery backup; failures leave existing data intact.
  - FR-9.6 Reminders: off / weekly / every 2 weeks / monthly / custom days (1–365); local notifications only; in-app overdue state; respects notification permission and OS scheduling limits. The interval is counted from the **last successfully verified backup** (`lastVerifiedAt`, else first run), see PD-2.
  - FR-9.7 Status: *last successful export* (copy to destination succeeded) and *last verified* (read-back authenticated) are separate; never claims the file still exists. An export that fails verification is reported as "not verified" and does not count for reminders. "Verify a backup file" lets the user re-select a file and authenticate it; it reports the result but does not change the last-verified time (PD-2).
  - FR-9.8 Clear, permanent warning that a lost passphrase makes the backup unrecoverable.
  - FR-9.9 Device-specific security material (DB key, app-lock/biometric state, notification IDs) is never exported and is re-initialized safely after restore.
**FR-10 Data-integrity** — Every user-visible persistent change is durable after the write call resolves; no silent data loss on rollover, upgrade or failed restore.

## 5. Non-functional requirements
- **Offline:** zero network calls at runtime; release manifest audited ([SECURITY.md §11](SECURITY.md#11-network-and-permissions)).
- **Performance (targets, verified on a low-end AVD + one real device):** cold start to dashboard ≤ 2.5 s mid-range; list screens scroll without sustained jank; no timers/polling when backgrounded.
- **Footprint:** minimal dependencies; release APK size and idle RAM recorded each phase exit (no hard cap in MVP).
- **Reliability:** migrations are forward-only, tested from fixtures; backup/restore round-trip is lossless.
- **Accessibility:** 48 dp targets, font scaling, contrast per [DESIGN.md](DESIGN.md).
- **Maintainability:** strict TypeScript, feature isolation, documented contracts.

## 6. User-facing risks to communicate
Lost passphrase = lost backup · Android system backup is off, so factory reset without a manual backup loses data · Backup file location is the user's responsibility · Restore replaces current data.

## 7. Out of scope but extensible
Locked notes, FTS search, merge restore, iOS — architecture leaves seams ([ARCHITECTURE.md](ARCHITECTURE.md)) but no speculative code.

## 8. Product decisions
- **PD-1 Today list (approved MVP rule):** the Today view shows (a) tasks whose due date is **today** (open or completed, so completed ones show as checked) and (b) **overdue open** tasks (due date before today, not completed). **Undated tasks never appear in Today automatically**; they are reachable in the Tasks list (filter "No date"). No pin/"today" flag or other database feature is added for this in the MVP; changing the rule needs approval and an ADR. Implemented by `TaskService.listToday` ([C-3](API-CONTRACTS.md#c-3)); defined once in [SCHEMA.md §4](SCHEMA.md#4-derived-rules).
- **PD-2 Backup reminders (approved 2026-12-16):** reminder interval and the overdue state count from `lastVerifiedAt`, falling back to `app.firstRunAt` — never from `lastExportAt`. `lastExportAt` is kept only to report that copying to the destination succeeded. Only the read-back verification of the file just exported writes `lastVerifiedAt` ([ADR-008](DECISIONS.md#adr-008), [BACKUP_RESTORE.md §8](BACKUP_RESTORE.md#8-reminders-and-overdue-state)).
- **PD-3 Search and archived notes (2026-12-24, in review):** search finds archived notes as well as active ones. Active matches come first, archived ones follow with the word "Archived" in the row, and both share one result limit, so an archived note never pushes out an active one. The normal note list still hides archived notes. Implemented by `NoteRepository.search` ([C-5](API-CONTRACTS.md#c-5)).

# CHANGELOG

Format: [Keep a Changelog](https://keepachangelog.com). Newest first. Every merged PR adds a line under *Unreleased*. Implementation history only; decisions go in [docs/DECISIONS.md](docs/DECISIONS.md).

## [Unreleased]
### Changed
- The Notes and Tasks lists use less memory while scrolling. Added instructions for a smaller ARM64-only build; the universal build is unchanged ([docs/PERFORMANCE.md](docs/PERFORMANCE.md)).
- New brand identity: black, gray and orange in both themes, with an orange launcher icon and splash screen.
- Quiet delete buttons use the destructive color.

### Fixed
- A screen that cannot load its data says so and offers "Try again", instead of looking empty.
- An empty planner day takes one line, so today stays in view.
- Erase all data is a red button in its own section.
- Chips, text fields and calendar days have a touch target of at least 48 dp.
- An empty Today view says so once. Statistics opens from Today, no longer also from Settings.
- Habit rows show the last seven days. Task rows name only low and high priority.
- The note editor shows "Saving…" or "Saved", and labels its heading and preview controls.
- Empty task, note and streak lists offer a button. The daily chart has a caption, weekdays and counts.
- The backup screen is shorter; the destination guidance appears when saving.

## First complete build (not released)
### Added (first complete build, 2026-12-24)
- App: Today dashboard, tasks, notes (Markdown, folders, tags, pin, archive, autosave), habits (weekly schedules, streaks, history), weekly planner with repeats, statistics, search, settings, erase all.
- Encrypted storage: SQLCipher behind a fail-closed gate, key in the Android Keystore, migration v1, blocked screens for a missing key or unreadable database.
- Encrypted backup and restore: format v1, create, save, read back and verify; standalone verify; replace-all restore through an encrypted staging database with journal and rollback; recovery backup; local reminders.
- `modules/notely-sodium` over official libsodium 1.0.22 (ADR-020) and `modules/notely-secure-window` (ADR-022).
- Scripts: `verify`, `test:tz`, `check:native`, `audit:manifest`, `db:generate`.
### Changed
- Light colours for success, warning and low priority darkened to reach 4.5:1 contrast (DESIGN).
- ADR-012 final (UUIDv7); ADR-020 to ADR-023 added.
### Fixed (review of pull request 1, 2026-12-24)
- Restore recovery: a copy is checked before it replaces another, a damaged live database is set aside until the old data is confirmed, and the app reports `RESTORE_RECOVERY_FAILED` instead of staying blocked or creating an empty database (ADR-024). Erase all also removes leftover restore copies.
- Habits: days spent archived never count as missed after the habit is brought back, and a day done just before archiving keeps counting. New table `habit_archive_periods`, database and backup schema version 2, upcaster and Android fixture (ADR-025).
### Changed (review of pull request 1)
- Search finds archived notes and labels them (PD-3).
- `test:tz` runs every zone with its own cache and names a test file that does not load.
- ADR-020 is Proposed again, because rudraa-xd's recorded review requested changes. ADR-021 states the limits of the one-off exception.
### Fixed (clean-clone check)
- Release builds that include 32-bit ARM never finished, because the NDK 27.1 compiler runs out of control on one libsodium file with full debug information. libsodium is now built with `-g1`.
### Added
- Phone test checklist, UI polish plan and third-party notices for the shipped encryption code.
### Build record
- 2026-12-25, macOS (arm64), Node 24.14.1, JDK 17, commit `c20b0e2`: clean clone, `npm ci`, `expo-doctor` 20/20, clean prebuild, `npm run verify` 182/182, `test:tz` 155/155 in three zones, release APK for four ABIs (debug key), manifest and native configuration audits passed.
- 2026-12-25, macOS (arm64), working copy: `npm run verify` 182/182, `test:tz` 155/155 in three zones, `expo-doctor` 20/20, arm64 release APK (debug key) built and manifest audit passed.
- 2026-12-24, macOS (arm64), Node 24.14.1, JDK 17: clean clone, `npm ci`, `expo-doctor` 20/20, prebuild identical to the working copy, `npm run verify` 153/153, release APK built and manifest audit passed.
### Changed (docs revision 2, 2026-12-16)
- Roles: exactly two developers; IO is a responsibility of Dev A; two-person review rule (BRAIN, AGENTS, COLLABORATION, HANDOFF, CODEOWNERS, PR/issue templates, TASKS, DECISIONS ADR-014).
- Backup reminders now count from `lastVerifiedAt ?? firstRunAt`; `lastExportAt` kept for reporting; added `unverifiedExport` to `BackupReminderState`; tests B-21, B-26, B-27 (API-CONTRACTS, BACKUP_RESTORE, ROADMAP, TESTING, PRD, ADR-008/009).
- SCHEMA: explicit camelCase (TypeScript) vs snake_case (SQLite) rule, repositories map (test B-29).
- Today list rule documented as product decision PD-1 (test B-28).
- ADR-012 (conditional), 013, 015 (conditional), 016, 017, 018, 019 accepted; ADR-016/017 details and ADR-015 reproducibility check added.
### Added
- Phase 0 documentation package (README, AGENTS, BRAIN, PRD, ARCHITECTURE, TECH_STACK, DATABASE, SCHEMA, DESIGN, SECURITY, ROADMAP, COLLABORATION, API-CONTRACTS, TESTING, DECISIONS, PROJECT-REFERENCE, BACKUP_FORMAT, BACKUP_RESTORE, GitHub templates). No source code yet.

## Version scheme
Pre-release `0.x.y` until Phase 5 exit; `1.0.0` = first public GitHub release. Backup `formatVersion` and database `schemaVersion` are independent of the app version ([BACKUP_FORMAT.md](docs/BACKUP_FORMAT.md#9-versioning)).

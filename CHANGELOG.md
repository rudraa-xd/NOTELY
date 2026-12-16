# CHANGELOG

Format: [Keep a Changelog](https://keepachangelog.com). Newest first. Every merged PR adds a line under *Unreleased*. Implementation history only; decisions go in [docs/DECISIONS.md](docs/DECISIONS.md).

## [Unreleased]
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

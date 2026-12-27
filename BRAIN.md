# BRAIN.md — Project Memory (read first)

> Owner: Dev A (IO) · Status: first complete build in review · Updated: 2026-12-24
> Keep this file under ~150 lines. Details live in the linked docs. If this file and a detail doc disagree, **DECISIONS.md wins**, then the detail doc, then this file; fix the disagreement in the same PR.

## Identity
**Notely** (working title) — Android-first, offline-first personal productivity workspace (tasks, habits, notes, planner, statistics) inspired by Notion but deliberately small. Two developers, one GitHub repo, all development local (Windows laptops, ADR-002; pull request 1 was built on a Mac as a one-off, ADR-021 Proposed). Not a Notion clone. App name is TBD (IO decides before Phase 5).

## Roles (exactly two developers)
- **Dev A** (also **IO**, the Integration Owner responsibility): database, schema, migrations, persistence, task/habit/recurrence/statistics engines, backup engine, serializers, cryptography integration; **plus** shared contracts, config, dependencies, docs consistency, PR integration and final approvals.
- **Dev B**: UI, navigation, design system, notes presentation, dashboard, planner/statistics presentation, backup screens, document-picker integration, local reminder UI + scheduling.
- **Review rule:** nobody approves their own PR. Dev A/IO's PRs are reviewed and approved by Dev B; Dev B's PRs are reviewed, approved and integrated by Dev A/IO. IO is a hat, not a third person.
Ownership by path: [docs/COLLABORATION.md](docs/COLLABORATION.md#3-file-ownership).

## Invariants (never violate without a new ADR, approved per the review rule)
1. No backend, account, telemetry, ads, third-party AI, cloud API or network call in normal operation. Release build must not declare `INTERNET` unless an ADR justifies it.
2. Android is the MVP target; code stays platform-neutral where free (no iOS work now).
3. Stack baseline: Expo SDK 58 stable, React Native 0.88, TypeScript strict, Expo Router, Expo SQLite, Drizzle, Zustand, Zod, date-fns, Jest. Exact versions are pinned only after verification ([docs/TECH_STACK.md](docs/TECH_STACK.md)).
4. Development builds only. **No Expo Go, no EAS, no Expo Snack, no cloud IDEs/builds.** Everything builds locally with Gradle.
5. Application database is SQLCipher-encrypted and **fails closed**: if `PRAGMA cipher_version` is empty or the file is plaintext, the app refuses to open data. ([ADR-010](docs/DECISIONS.md#adr-010))
6. One ID format everywhere (`Id`, UUIDv7; ADR-012). Never mix.
7. Dates: instants are `EpochMs` (UTC); calendar days are `LocalDate` (`YYYY-MM-DD`) stored at write time and never recomputed. Only `core/time` touches clocks, zones, week start. ([ADR-013](docs/DECISIONS.md#adr-013))
8. History is never erased by week rollover. Statistics are derived from persisted records; streaks are not stored.
9. Every persistent table is classified `exported` or `device-only` in the backup registry and covered by round-trip tests ([ADR-011](docs/DECISIONS.md#adr-011)).
10. Backup = one full encrypted archive protected by a user passphrase (min 12 chars). Argon2id + XChaCha20-Poly1305 (libsodium secretstream) through `modules/notely-sodium` only ([ADR-003](docs/DECISIONS.md#adr-003), [ADR-020](docs/DECISIONS.md#adr-020)). Never substitute another library or write custom crypto.
11. Lost passphrase = unrecoverable backup. No recovery mechanism exists; never imply one.
12. Restore is **replace-all only**, through an encrypted staging database; live DB untouched until staging is validated and activation succeeds; no plaintext temp files. ([docs/BACKUP_RESTORE.md](docs/BACKUP_RESTORE.md))
13. Device-only material never leaves the device: DB key, biometric/app-lock state, notification IDs, `device_state` table.
14. Dev B never implements serialization or cryptography; Dev A never implements UI.
15. Android system backup (cloud + device transfer) is disabled with explicit rules ([ADR-006](docs/DECISIONS.md#adr-006)).
16. Notes are not a password vault. Hiding a note is not security. Vault is out of MVP.

## Current state (update every PR that changes it)
- **2026-12-24: P0 to P4 are built, P5 is partly done**, all on `claude/full-product-build` and in review. Nothing is merged. Task status: [TASKS.md](TASKS.md).
- S-1 failed, so backup cryptography uses the in-app module over official libsodium (ADR-020, Proposed until Dev A approves it). S-2 to S-5 passed on an emulator. A clean clone built on macOS. S-6 itself, on both Windows laptops, has not run.
- Verified on one emulator only (Android 17 image `android-37.1`, arm64, 2 GB RAM). No physical phone and no older Android version yet.
- rudraa-xd reviewed pull request 1 on 2026-12-24 and requested changes. The answers are ADR-024, ADR-025 (database schema version 2) and archived notes in search.
- Next: a second review, the release blockers and the release decisions listed in [docs/HANDOFF.md](docs/HANDOFF.md).

## Where to look
| Need | Doc |
|---|---|
| What & why | [docs/PRD.md](docs/PRD.md) |
| Layers, modules, flows | [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) |
| Tables, indexes, migrations | [docs/DATABASE.md](docs/DATABASE.md) · types: [docs/SCHEMA.md](docs/SCHEMA.md) |
| Service interfaces | [docs/API-CONTRACTS.md](docs/API-CONTRACTS.md) |
| Backup format / flows | [docs/BACKUP_FORMAT.md](docs/BACKUP_FORMAT.md) · [docs/BACKUP_RESTORE.md](docs/BACKUP_RESTORE.md) |
| Threats & mitigations | [docs/SECURITY.md](docs/SECURITY.md) |
| Phases, owners, exit criteria | [docs/ROADMAP.md](docs/ROADMAP.md) · [TASKS.md](TASKS.md) |
| Git, ownership, reviews | [docs/COLLABORATION.md](docs/COLLABORATION.md) |
| Tests | [docs/TESTING.md](docs/TESTING.md) |
| UI rules | [docs/DESIGN.md](docs/DESIGN.md) |
| Stack, Windows setup | [docs/TECH_STACK.md](docs/TECH_STACK.md) |
| Conventions, glossary | [docs/PROJECT-REFERENCE.md](docs/PROJECT-REFERENCE.md) |
| Why we decided X | [docs/DECISIONS.md](docs/DECISIONS.md) |
| Who starts what now | [docs/HANDOFF.md](docs/HANDOFF.md) |

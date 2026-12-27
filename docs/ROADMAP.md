# ROADMAP.md — Six phases, milestones, ownership

> Owner: A (IO) · Updated: 2026-12-16 · Checklist and status: [../TASKS.md](../TASKS.md) · Paths/owners: [COLLABORATION.md §3](COLLABORATION.md#3-file-ownership) · Test detail: [TESTING.md](TESTING.md)
> **IO is Dev A's integration responsibility (no third person); every PR is approved by the other developer** ([COLLABORATION.md §1](COLLABORATION.md#1-roles-two-people)).
> **2026-12-24:** the phases were built in order on one branch before review (ADR-021). Exit conditions that need a person, Windows or a phone are open in TASKS.md.
> Rule: a phase starts only when the previous phase's **exit conditions** are met and recorded in CHANGELOG.md. Backup coverage is cumulative: every table added in a phase ships with serializer registration and round-trip tests in that phase.

## Dependency overview
`Phase 0 (contracts + spikes)` → `Phase 1 (foundation)` → `Phase 2 (tasks/habits/notes/dashboard)` → `Phase 3 (planner/recurrence/stats)` → `Phase 4 (backup engine + UI, settings, privacy design)` → `Phase 5 (integration, security review, release)`.
Parallelism inside a phase is allowed only after the relevant contract is merged.

<a id="phase-0"></a>
## Phase 0 — Architecture, contracts, documentation, spikes
- **Ownership:** A in the IO capacity (docs, contracts, approvals; B reviews); A (S-1, S-2, S-5); B (S-3, S-4); A+B (S-6). S-1 through S-6 are mandatory verification tasks.
- **Prerequisites:** architecture approved (docs revision 2, 2026-12-16).
- **Files owned:** `docs/**`, root `*.md`, `.github/**` (IO); spike reports appended to DECISIONS.md/TECH_STACK.md by the spike owner via PR to IO.
- **Inputs:** requirements + amendments + local-first environment requirement.
- **Outputs:** approved docs; contract revision 1 frozen ([API-CONTRACTS.md](API-CONTRACTS.md)); pinned dependency versions; spike reports; ADR-003/004/010/012 finalized.
- **Spikes (throwaway projects in a scratch folder outside the repo; no change to repo dependencies without IO approval):**
  | ID | Owner | Question | Pass criteria |
  |---|---|---|---|
  | S-1 | A | Is `react-native-libsodium` usable? | Identity/publisher/repo verified; license acceptable (record); maintained (recent releases, issues triaged); works with Expo SDK 58 / RN 0.88 / New Architecture in a **local Windows Android dev build**; provides Argon2id `crypto_pwhash`, secretstream init/push/pull with associated data + tags, CSPRNG, memory wipe; known-answer vectors match a reference libsodium on Node; calibrated KDF timings on low-end AVD + real device. **Fail ⇒ stop, report to IO, new ADR; no silent alternative.** |
  | S-2 | A | SQLCipher + `expo-sqlite` + Drizzle + key storage | `useSQLCipher` plugin builds locally; `PRAGMA cipher_version` non-empty; keyed open works; plain `sqlite3` cannot open file; Drizzle migrations + transactions work; secure-store key survives app restart; raw-SQL importer path works; WAL/rename behavior for staging swap verified; Node-side test adapter chosen (`node:sqlite`/other) |
  | S-3 | B | File access | System document picker save and open of a ≥100 MB file without loading it into JS memory; cache copy and deletion; size verification; behavior on user cancel and destination revoked |
  | S-4 | B | Local notifications | Schedule/cancel approximate local notification; Android 13 permission flow; survives reboot per library behavior; **merged release manifest permission list recorded** and compared with the allowlist ([SECURITY.md §11](SECURITY.md#11-network-and-permissions)) |
  | S-5 | A | ID library | UUIDv7 generation with maintained, license-compatible implementation, secure RNG on Hermes, sortable, no network; else choose UUIDv4 and record |
  | S-6 | A+B | Clean-clone local build | On **each** laptop: fresh clone → `npm ci` → prebuild → local Gradle debug build → runs on emulator and physical device → tests pass. Steps in [TECH_STACK.md §5](TECH_STACK.md#5-build-commands) |
- **Acceptance criteria:** all docs cross-reference-valid; all spikes pass or have IO-approved ADR outcomes; versions pinned from `expo install`/`expo-doctor` evidence.
- **Tests:** spike scripts and reports; doc link check.
- **Integration dependencies:** none beyond IO approval.
- **Exit conditions:** Dev A/IO completes P0-02…P0-10 with Dev B's review; Dev B approves contract revision 1; ADR-012 updated with the S-5 outcome (UUIDv7 or UUIDv4).

## Phase 1 — Foundation
- **Ownership:** IO scaffolds (P1-01); A: DB, security gate, time/ids/result/preferences, Android backup config; B: design system, navigation, settings shell.
- **Prerequisites:** Phase 0 exit.
- **Files owned:** A: `src/core/{db,time,ids,result,preferences,logger}/**`, `android-config/**`, `tests/fixtures/**`. B: `src/design-system/**`, `src/app/**`, `src/features/*/ui/**` shells, `assets/**`. IO: config, `src/core/contracts/**`, `scripts/**`.
- **Inputs:** contracts C-1…C-2, C-8, C-12; DATABASE.md v1; DESIGN.md tokens.
- **Outputs:** buildable dev build; encrypted DB opening through DbGate; migrations v1 (all tables); backup registry with coverage test (all tables classified, serializers not yet needed); preference registry; `core/time` with tests; backup-exclusion config verified on merged manifest; design tokens + base components; navigation shell with placeholder screens; blocked-state screen for DbGate.
- **Acceptance criteria:** app boots offline on emulator and device from clean clone on both laptops; `cipher_version` fail-closed tests pass; plaintext DB refused; manifest audit script passes; dark/light theme toggles; no network permission in release manifest; **native-config reproducibility** (ADR-015): deleting `android/` and re-running prebuild yields the same merged manifest and build on both laptops, with all native configuration coming from `app.config.ts` and `android-config/` plugins.
- **Tests:** unit (time, ids, result, registry), DB tests via Node adapter, device smoke for DbGate, manifest audit, lint boundaries.
- **Integration dependencies:** B's blocked screen consumes `DbGateState`; IO's scaffold precedes both.
- **Exit conditions:** P1-07 passed on both machines; `npm run verify` green; CHANGELOG updated.

## Phase 2 — Tasks, habits, notes, dashboard
- **Ownership:** A: TaskService, HabitService (+schedule versions, check-ins), Note/Folder/Tag repositories, serializers for their tables. B: Tasks UI, Habits UI, Notes experience (editor, folders, tags, search, pin, archive), Dashboard, stores.
- **Prerequisites:** Phase 1 exit; contracts C-3, C-4, C-5 merged.
- **Files owned:** A: `src/features/{tasks,habits,notes}/data/**`, `src/features/backup/engine/serializers/**` entries for these tables. B: `src/features/{tasks,habits,notes,dashboard}/ui/**`.
- **Inputs:** SCHEMA.md derived rules; DESIGN.md components.
- **Outputs:** working CRUD offline; habit streaks and check-ins; note search; dashboard "today" view.
- **Acceptance criteria:** FR-1…FR-4 in PRD met; habit schedule change preserves history; deletion semantics match DATABASE.md §4; notes search meets the FR-3 benchmark (≤ 300 ms at 5,000 notes; ADR-017); round-trip serializer test (export→import into empty DB→deep-equal) passes for tasks, habits (+versions, check-ins), notes, folders, tags, note_tags.
- **Tests:** service unit tests with fake clock; repository tests; UI component tests; round-trip tests.
- **Integration dependencies:** B's dashboard uses TaskService/HabitService only through contracts.
- **Exit conditions:** P2-09 review; coverage targets ([TESTING.md §3](TESTING.md#3-coverage-targets)) met.

## Phase 3 — Planner, recurrence, history, statistics
- **Ownership:** A: recurrence engine, PlannerService, StatsService, serializers for planner tables. B: planner UI, statistics UI, dashboard weekly progress.
- **Prerequisites:** Phase 2 exit; contracts C-6, C-7 merged.
- **Files owned:** A: `src/features/{planner,stats}/data/**`; B: `src/features/{planner,stats}/ui/**`.
- **Outputs:** weekly planner with one-off/weekly recurrence, skip/complete occurrence, end recurrence; statistics from persisted records.
- **Acceptance criteria:** FR-5, FR-6 met; changing week-start preference does not move occurrences or alter history; rollover across week/month/year and DST boundaries keeps all history; stats equal hand-computed fixtures; planner tables round-trip.
- **Tests:** recurrence property/boundary tests (DST, year change, interval 1–4, end dates), stats fixtures, rollover integration test with fake clock, round-trip.
- **Exit conditions:** P3-06 passed; no open contract changes.

## Phase 4 — Privacy design, settings, Backup & Restore
- **Ownership:** A: backup engine (`backup/engine/**`), RestoreRecovery, upcasters, tests, finalized privacy design docs; B: backup screens, gateway implementation, reminder scheduler, settings UI (theme, week start, data management).
- **Prerequisites:** Phase 3 exit; S-1 passed with ADR-003/004 final; contracts C-9, C-10, C-11 merged.
- **Files owned:** A: `src/features/backup/engine/**`, `tests/fixtures/backup/**`; B: `src/features/backup/{platform,ui}/**`, `src/features/settings/ui/**`.
- **Outputs:** full encrypted backup, verify, replace-all restore with staging/journal/recovery, recovery-backup option, reminders + overdue state, status fields, privacy design ADR (app lock, hidden/locked notes).
- **Acceptance criteria:** FR-7…FR-9 met; every item in [TESTING.md §5](TESTING.md#5-backup-test-matrix) passes; export→wipe→reinstall→restore on a second emulator reproduces all data; UI copy complies with BACKUP_RESTORE.md §9; reminders and the overdue state count from `lastVerifiedAt ?? firstRunAt` and a failed read-back verification never moves them (tests B-21, B-26, B-27); no plaintext temp files; manifest audit still passes with notifications.
- **Tests:** crypto known-answer, tamper, wrong passphrase, truncation, reordering, interrupted export/restore (fault injection at every journal state), old-version migration fixtures, insufficient storage, new-device restore, reminder computation, permission-denied path.
- **Integration dependencies:** B calls only C-9/C-10/C-11; A never touches UI or SAF. Reminder computation lives in B's `ReminderScheduler` (C-11) and reads `DeviceStatus` (C-8).
- **Exit conditions:** P4-09 review signed by A, B, IO.

## Phase 5 — Integration, optimization, security review, release readiness
- **Ownership:** A+B jointly for fixes in own paths; IO for audit, licensing, docs, release.
- **Prerequisites:** Phase 4 exit.
- **Outputs:** regression pass, performance/RAM/battery measurements recorded, security checklist ([SECURITY.md §12](SECURITY.md#12-review-checklist-phase-5-and-for-every-pr-touching-security-paths)) completed, dependency/license audit, LICENSE chosen, app name decided, signed release APK built **locally** on both laptops from a clean clone, README finalized with known limitations (OEM backup behavior, passphrase loss).
- **Acceptance criteria:** all test suites green; no open P0/P1 bugs; release manifest audit passes; clean-clone release build reproduces on both machines; docs consistent (validator run).
- **Exit conditions:** IO tags `v1.0.0` on GitHub (source release; APK attached manually if desired).

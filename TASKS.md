# TASKS.md — Milestone checklist

> Update status in the PR that completes the task. **IO = Dev A's integration responsibility (not a third person); every PR is approved by the other developer** ([docs/COLLABORATION.md](docs/COLLABORATION.md#1-roles-two-people)). Status: `[ ]` todo · `[~]` in progress · `[x]` done · `[!]` blocked. Owners: A, B, IO. Task detail and acceptance criteria: [docs/ROADMAP.md](docs/ROADMAP.md).

> **Status 2026-12-25** (branch `claude/full-product-build`, nothing merged). `[x]` means built, covered by automated tests and used on an Android emulator. `[~]` means the work is done but a human review, a Windows laptop, a physical phone or an older Android version is still needed. Details: [docs/HANDOFF.md](docs/HANDOFF.md).

## Release blockers
None of these is done. Details: [docs/HANDOFF.md](docs/HANDOFF.md#release-blockers-all-open).

Personal-use MVP:
- [!] Dev A's decision on ADR-020 (pull request 1 was merged on 2026-12-27; the ADRs are still Proposed)
- [!] Phone checklist results ([docs/DEVICE_CHECKLIST.md](docs/DEVICE_CHECKLIST.md)): phone use reported, steps not recorded

Public release:
- [!] Tests on Android 11, 12 and 13, with the backup-manager test (B-19)
- [!] S-6 on both Windows laptops
- [!] Production signing key and a release build signed with it
- [!] App name, license, version 1.0.0

## Phase 0 — Architecture, contracts, documentation, spikes
- [x] P0-01 (IO) Documentation package generated; architecture approved 2026-12-16 (docs revision 2)
- [~] P0-02 (IO; Dev B reviews) Dev B reviews revision 2; assign GitHub handles in `.github/CODEOWNERS`; create repo; protect `main` per COLLABORATION §1
- [~] P0-03 (A+B) **S-6** clean-clone Windows setup verified on both laptops (toolchain per TECH_STACK.md §2)
- [x] P0-04 (A) **S-1** crypto binding spike (`react-native-libsodium` candidate) → **failed**, replaced by the in-app module in ADR-020
- [~] P0-05 (A) **S-2** SQLCipher + expo-sqlite + Drizzle + SecureStore key spike on emulator and device
- [~] P0-06 (B) **S-3** file access spike (save/open via system document picker, large file, cache handling)
- [~] P0-07 (B) **S-4** notifications spike (local scheduling, merged manifest permission audit)
- [x] P0-08 (A) **S-5** ID library spike (UUIDv7 vs UUIDv4) → ADR-012 final
- [x] P0-09 (IO; Dev B reviews) Pin exact dependency versions from spike results → TECH_STACK.md §3
- [~] P0-10 (IO; Dev B approves) Contract revision 1 frozen in `docs/API-CONTRACTS.md`

## Phase 1 — Foundation (A: DB/security; B: design system/navigation)
- [x] P1-01 (IO; Dev B reviews) Project scaffold, config, lint/format/test setup, `npm run verify`
- [x] P1-02 (A) DbGate (fail-closed SQLCipher), migrations v1, backup table registry + coverage test harness
- [x] P1-03 (A) `core/time`, `core/ids`, `core/result`, `core/preferences`
- [x] P1-04 (A) Android system-backup exclusion config + manifest audit script
- [x] P1-05 (B) Design system tokens + base components
- [x] P1-06 (B) Navigation shell (tabs + stacks), empty screens, settings shell
- [~] P1-07 (A+B) Foundation integration test on both machines (clean clone → dev build → boots → DB opens)

## Phase 2 — Tasks, habits, notes, dashboard
- [x] P2-01 (A) TaskService + tests · [x] P2-02 (A) HabitService (+schedule versions, check-ins) + tests
- [x] P2-03 (A) NoteRepository/Folder/Tag + tests · [x] P2-04 (A) serializers for Phase 2 tables + round-trip
- [x] P2-05 (B) Tasks UI · [x] P2-06 (B) Habits UI · [x] P2-07 (B) Notes UI · [x] P2-08 (B) Dashboard
- [~] P2-09 (A+B) Integration + exit review

## Phase 3 — Planner, recurrence, history, statistics
- [x] P3-01 (A) Recurrence engine + PlannerService + tests · [x] P3-02 (A) StatsService + tests
- [x] P3-03 (A) serializers for planner tables · [x] P3-04 (B) Planner UI · [x] P3-05 (B) Statistics UI
- [~] P3-06 (A+B) Rollover/history integration tests + exit review

## Phase 4 — Privacy design, settings, Backup & Restore
- [x] P4-01 (A) Backup engine: format writer/reader, CryptoPort, KDF calibration, streaming
- [x] P4-02 (A) Staging restore, journal, recovery, upcasters, storage estimator
- [~] P4-03 (A) Tamper/interruption/migration/storage test suite
- [x] P4-04 (B) Backup & Restore screens, passphrase UX, warnings, progress
- [x] P4-05 (B) BackupFileGateway implementation (document picker/SAF) 
- [x] P4-06 (B) Reminder settings + ReminderScheduler + overdue state
- [x] P4-07 (B) Settings UI (theme, week start, data management)
- [~] P4-08 (A, IO hat) App lock + hidden/locked note **design** finalized (SECURITY.md, ADRs); no implementation
- [~] P4-09 (A+B) New-device restore end-to-end test, exit review

## Phase 5 — Integration, optimization, security review, release
- [~] P5-01 (A+B) Full regression + performance pass · [~] P5-02 (A) Security review checklist (SECURITY.md §12)
- [ ] P5-03 (IO) Dependency/license audit (evidence in SECURITY.md §13), LICENSE choice, app name, release APK signing (local)
- [~] P5-04 (A+B) Clean-clone release build on both laptops · [~] P5-05 (IO) README/docs final, tag `v1.0.0`

## Post-MVP backlog (not scheduled)
Locked/hidden notes implementation · app lock implementation · FTS5 note search · partial backups · merge-restore · iOS.

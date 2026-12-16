# HANDOFF.md — Implementation handoff (migration-free start)

> Owner: Dev A (IO) · Updated: 2026-12-16 · "Migration-free" = no released data exists; schema v1 and backup format v1 are baselines, no legacy migration is written. The migration framework, upcasters and tests are still built.
> There are exactly **two developers**. Dev A also holds the Integration Owner (IO) responsibility. Nobody approves their own PR: Dev A/IO's PRs are approved by Dev B; Dev B's PRs are approved and integrated by Dev A/IO ([COLLABORATION.md §1](COLLABORATION.md#1-roles-two-people)).
> Architecture is approved (docs revision 2). **No implementation starts until Phase 0 setup and spikes are done.** Then follow this order.

## Developer A (also IO)
**IO duties first**
1. Dev B reviews docs revision 2 (P0-02). Replace `@dev-a` / `@dev-b` in `.github/CODEOWNERS`, create the GitHub repo, enable branch protection exactly as in COLLABORATION §1 (including administrators).
2. Coordinate S-6 on both laptops; collect spike reports S-1…S-5; pin versions (P0-09, Dev B reviews the PR); freeze contract revision 1 (P0-10, Dev B approves).
3. After Phase 0 exit: scaffold the project (P1-01); you alone change `package.json`, lockfile, `app.config.ts`, `src/core/contracts/`, with Dev B approving each PR.
4. Keep BRAIN.md current state, TASKS.md and CHANGELOG.md accurate; re-run the doc validation (links, ADR/contract refs, table lists) before each release.

**Developer A engineering duties**
1. S-1 crypto binding → report; **if it fails, stop and tell Dev B and record it in the spike report — no substitute is chosen without a new ADR**. S-2 SQLCipher/Drizzle/key storage. S-5 ID library (UUIDv7 if it passes, else UUIDv4).
2. Phase 1: DbGate (fail-closed), migrations v1 for all tables, backup table registry + coverage test, `core/time|ids|result|preferences|logger`, Android backup-exclusion config + manifest audit.
3. Phases 2–3: services/engines with tests; register serializers and round-trip tests for every table in the same PR.
4. Phase 4: backup engine, staging restore, journal/recovery, upcasters, full test matrix ([TESTING.md §5](TESTING.md#5-backup-test-matrix)).
5. Never implement screens; never edit B's paths.

## Developer B
1. Review docs revision 2 and every A/IO PR (you are the required approver). S-3 file access and S-4 notifications/manifest spikes → reports. S-6 on your laptop.
2. Phase 1: design tokens and base components, navigation shell, settings shell, DbGate blocked-state screen.
3. Phases 2–3: all feature screens, stores, dashboard, planner and statistics UI, consuming only the contracts.
4. Phase 4: Backup & Restore screens, `BackupFileGateway` implementation, `ReminderScheduler` (reminders count from the last **verified** backup), reminder preferences, copy per [BACKUP_RESTORE.md §9](BACKUP_RESTORE.md#9-ui-copy-rules).
5. Never implement serialization, cryptography or database access.

## Both
Feature branches + PRs, `npm run verify` before every PR, paste the agent session starter ([COLLABORATION.md §6](COLLABORATION.md#6-agent-session-starter-paste-at-the-beginning-of-every-antigravity-agent-session)), report changed files/decisions/tests/blockers/next steps. Phase 0 spikes S-1…S-6 remain mandatory.

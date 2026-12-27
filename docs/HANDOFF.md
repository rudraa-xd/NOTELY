# HANDOFF.md — Where the build stands

> Updated: 2026-12-27 · Branch `claude/full-product-build` · Task status: [../TASKS.md](../TASKS.md) · Test evidence: [TESTING.md §8](TESTING.md#8-results)

## State
rudraa-xd merged [pull request 1](https://github.com/rudraa-xd/NOTELY/pull/1) into `main` on 2026-12-27 as one squashed commit, `9c5316b`, with the same files as `45b5a1e`. The individual commits are kept only on `claude/full-product-build`, so **do not delete that branch**. The app is **not ready for a public release**.

- **ADR-020 to ADR-025 stay Proposed.** The merge and the AI-assisted recommendation on the pull request are not a recorded decision.
- **Phone use:** a comment on the pull request (2026-12-27, AI-assisted, on rudraa-xd's account) reports that rudraa-xd confirmed the app was run on an iQOO Neo 10R and on Vasu's phone. Which [checklist](DEVICE_CHECKLIST.md) steps passed is not recorded.
- **UI polish:** the items in [UI_POLISH.md](UI_POLISH.md) are merged (pull requests 2 to 6). No further features are planned.
- **Brand refresh:** colors, type, radii, launcher icon and splash screen (`feat/ui-brand-refresh`). The current test app below predates it.
- **Current test app:** `main` at `35df400`, checked on 2026-12-27 from a fresh clone: verify 187/187, `test:tz` 155/155 in three zones, `expo-doctor` 20/20, four-ABI release build and both audits pass. On the emulator (arm64), offline: installed over the `c20b0e2` app with data kept, 30-day chart, backup created and verified, wrong passphrase refused, restore. Schema version is unchanged (2).

## Answers to the review of 2026-12-24
| Request | Result |
|---|---|
| Startup could stay blocked with a good rollback copy on disk | Fixed ([ADR-024](DECISIONS.md#adr-024)). Startup tests run the real recovery and the real DbGate, with a kill at every file operation |
| Archiving a habit and bringing it back made days look missed | Fixed ([ADR-025](DECISIONS.md#adr-025)), database schema version 2 with an upgrade from 1 |
| Make the one-off workflow exception explicit | ADR-002, ADR-020, ADR-021, COLLABORATION, AGENTS and BRAIN now agree. ADR-020 to ADR-025 are all **Proposed** until rudraa-xd approves them |
| Archived notes in search | Search finds them and labels them (PRD PD-3) |
| `npm audit` details | Advisory IDs, paths and a check of the shipped bundle in [SECURITY.md §13](SECURITY.md#13-dependency-risk-policy) |
| Intermittent time-zone failure | Investigated, **cause not found**, see Known gaps |

**Checks on the final code (macOS, 2026-12-25):** `npm run verify` 182 of 182 tests in 28 suites; `npm run test:tz` 155 of 155 in each of three zones; `expo-doctor` 20/20; local release build (arm64, debug key), manifest audit and native configuration check pass. On the emulator: upgrade from schema 1, habit archive and return, damaged live database with a good rollback copy, both copies damaged, app killed between the two file moves of a restore, and backup files of schema 1 and 2 restored.

## Clean-clone check (macOS, 2026-12-25)
The commit tested is `c20b0e2`. The commits after it change documentation only, and were not rebuilt.

Each run used a fresh `git clone` from GitHub.

| Step | `0257fd0` | `c20b0e2` (new clone) |
|---|---|---|
| `npm ci` | pass | pass |
| `npm run verify` | 182 of 182, 28 suites | 182 of 182, 28 suites |
| `npm run test:tz` | 155 of 155 in each of three zones | 155 of 155 in each of three zones |
| `npx expo-doctor` | 20/20 | 20/20 |
| `expo prebuild --platform android --clean` | pass, same files as the working copy | pass |
| `gradlew clean assembleRelease --no-build-cache`, all four ABIs | **did not finish**, stopped by hand | pass in 128 s, 103 MB, debug key |
| `audit:manifest`, `check:native` | not reached | pass, no `INTERNET` permission |

- **What was wrong at `0257fd0`:** clang 18 from NDK 27.1 never finishes libsodium's `keccak1600_ref.c` for `armeabi-v7a` with full debug information, and takes more than 7 GB of memory. Earlier release builds were arm64 only, so this was not seen. `c20b0e2` builds libsodium with line tables only (`-g1`). The libsodium source is unchanged, and that file has the same machine code with `-g1` as with no debug information.
- **On the emulator (Android 17, arm64) with the APK from `c20b0e2`:**
  - Schema 1 to 2: data made with the previous build was kept after an in-place upgrade, and a habit archived before the upgrade shows its archived days correctly after it.
  - Backups: a new schema 2 backup was created and read back; the schema 1 and schema 2 fixture files were both restored; a wrong passphrase was refused.
  - SQLCipher: the live database file has no SQLite header or readable content, and `sqlite3` refuses it. This was read through a debuggable variant from the same clone, with identical native libraries and JavaScript.
  - No crash entries.
- **Not covered:** the `armeabi-v7a`, `x86` and `x86_64` libraries were built but never run.

## Release blockers (all open)
**For the personal-use MVP** (Vasu's decision, 2026-12-27):
1. **rudraa-xd's decision on ADR-020** and the other proposed ADRs.
2. **The checklist** in [DEVICE_CHECKLIST.md](DEVICE_CHECKLIST.md): the app has reportedly been run on phones, but wrong-passphrase, restore and interrupted-restore results are not recorded.

**For a public release** (not blocking personal use, none done):
- Android 11, 12 and 13, with the backup-manager test (B-19). **Untested**: only an Android 17 emulator has been used.
- S-6 on both Windows laptops. **Untested**: only one Mac has built the app.
- 32-bit ARM, x86 and x86_64 builds have never been run.
- Production signing key, kept outside the repository. The current APK is debug-signed.
- App name, project license, complete dependency license list, version 1.0.0.

## Public repository check (2026-12-27)
- The repository is **already public**.
- No keys, tokens, passwords or signing files found by a pattern search of all 17 commits on all branches, or by file name. No dedicated secret scanner was run.
- Test backup files hold invented data; their passphrase is a documented test value.
- Commit author lines carry a developer's personal email address. History is not rewritten; future commits can use a GitHub noreply address.
- `.gitignore` covers build output, APKs, keystores, keys and `.env` files.
- libsodium: the committed archive matches the pinned SHA-256 and its minisign signature verifies with the author's public key.
- **No project license**, so others may read the code but have no permission to reuse it. Encryption notices are in [THIRD-PARTY-NOTICES.md](../THIRD-PARTY-NOTICES.md).

## Known gaps
- Branch coverage is below the 90% target in `backup/engine` (85%) and `core/time` (88%). Line coverage is 92% and 100%.
- **Time-zone run that failed once (2026-12-24).** What is known: the New York run ended with an error although all 125 tests it counted passed, and the suite had 127. So no test failed. A test file with two tests did not load, and `contrast.test.ts` is the only file with exactly two. `npm run verify` was running at the same time, and the output that names the file was not kept. It did not come back in 16 more overlapping runs, 7 of them with an empty cache and 6 right after source files were rewritten. The script now gives each zone its own cache, runs every zone and names a file that does not load. If it returns, start with `node_modules/.cache/test-tz/<zone>/report.json`.
- Habits that were brought back from the archive under schema version 1 have already lost those dates. Version 1 was never released.
- The 50,000-row restore was measured before these fixes and not repeated.
- A completed planner occurrence must be reopened before it can be skipped.
- With 50,000 check-ins (20 habits over 7 years) Statistics takes about 2.5 seconds to fill on the emulator.

## Start here as a developer
README for setup, then `npm run verify`. Data code is in `features/*/data`, screens in `features/*/ui`, and `src/core/db/compose.ts` joins them. Screen tests run against the real services through `src/testing/app.tsx`.

---

# Original handoff (2026-12-16, kept for the ownership plan)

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

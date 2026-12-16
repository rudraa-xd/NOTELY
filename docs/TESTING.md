# TESTING.md — Test strategy and acceptance criteria

> Owner: A (IO); A and B own tests in their paths · Updated: 2026-12-16 · Local execution only; no cloud device farms or CI dependency ([ADR-019](DECISIONS.md#adr-019)).

## 1. Strategy
| Level | Tooling (pins in [TECH_STACK.md](TECH_STACK.md)) | What |
|---|---|---|
| Unit | Jest (+ `jest-expo` if approved) | pure logic: `core/time`, recurrence, streaks, stats, serializers, upcasters, reminder computation, Zod schemas |
| Data | Jest with a Node SQLite adapter behind `DbClient` (chosen in S-2) | migrations, repositories, constraints, deletion semantics, registry coverage, importer |
| Crypto | Jest with reference libsodium on Node (dev-only) behind `CryptoPort` + **on-device known-answer test** in debug builds | format round-trip, known-answer vectors, tamper cases |
| Component | React Native Testing Library (if approved) | design-system and screens against mocked contracts |
| Device/manual | Local emulators (Android 11, 12, 13+, one low-end AVD) + a physical device | SQLCipher gate, manifest, backups rules, picker, notifications, interruptions, performance |
Time is always injected (`Clock`); no test depends on the real clock or time zone (tests also run with `TZ` set to a DST-observing zone and to `Asia/Kolkata`).

## 2. Commands (PowerShell; exact scripts defined in P1-01)
`npm run typecheck` · `npm run lint` · `npm test` · `npm run verify` (all three, mandatory before every PR) · `npm run audit:manifest` (after a release build) · `npm run test:device-checklist` is a manual checklist in this file, not an automated command.

<a id="3-coverage-targets"></a>
## 3. Coverage targets
Lines/branches ≥ 90% for `core/time`, recurrence, stats, habit streaks, `backup/engine` (format, crypto adapter, importer, journal); ≥ 80% services/repositories; UI: critical flows covered, no numeric target. Targets are reviewed at each phase exit.

## 4. Acceptance criteria by feature
Each PRD requirement ([PRD.md](PRD.md)) has: at least one automated test for logic, one manual device check for UI flow, and the phase acceptance criteria in [ROADMAP.md](ROADMAP.md). Cross-cutting: dates (DST, year change, week-start change, timezone change), deletion semantics (DATABASE.md §4), rollover never erases history, no network permission in release, offline behavior with airplane mode and **no network at all**.

<a id="5-backup-test-matrix"></a>
## 5. Backup test matrix
| # | Test | Level | Pass condition |
|---|---|---|---|
| B-01 | **Coverage:** every table/column in `sqlite_master` is classified in `BACKUP_TABLE_REGISTRY`; preferences keys registered | Data | fails on any unclassified table, column or pref key |
| B-02 | **Round trip:** populated DB → backup → restore into empty DB → deep-equal on all exported tables; device-only rows unchanged | Data+Crypto | identical rows; FK/integrity checks pass |
| B-03 | Round trip with large data (≥ 50k notes/rows) and a notes with 200k chars; memory stays bounded | Device | completes; no OOM; progress reported |
| B-04 | **Known-answer vectors:** native binding output equals reference libsodium | Device | all vectors match |
| B-05 | **Wrong passphrase** | Crypto | `AUTH_FAILED`, staging absent, live DB unchanged |
| B-06 | **Tampering:** flip a bit in magic/version/header/KDF param/salt/stream header/each chunk/length field; reorder, duplicate, drop chunks | Crypto | rejected (`AUTH_FAILED`/`MALFORMED`/`NOT_A_BACKUP`), never partially applied |
| B-07 | **Truncation** at every structural boundary and mid-chunk; trailing bytes after FINAL | Crypto | `TRUNCATED`/`MALFORMED_RECORD` |
| B-08 | **Malicious bounds:** huge `memlimit/opslimit`, 0, negative, oversized header/line/chunk length/rows, unknown table/column, count mismatch | Crypto | rejected **before** KDF work where applicable; no crash; no large allocation |
| B-09 | **Interrupted export:** kill app during encryption, during copy, before rename | Device | no `lastExportAt` change; `.partial` removed next launch; destination partial deleted best effort |
| B-10 | **Interrupted restore:** fault injection/kill at each journal state (`STAGING`, `STAGED`, `ACTIVATING` before/after each rename, `ACTIVATED_UNCONFIRMED`) | Data+Device | after next launch the DB equals either the full old data or the full new data, never a mix; leftovers cleaned |
| B-11 | **Old-version migration:** fixture archives for every released `schemaVersion` (synthetic v0 until v2 exists) restore and upcast | Data | equals expected snapshot; newer schema refused |
| B-12 | **Insufficient storage:** mocked free space below estimate; real low-storage emulator run | Data+Device | `INSUFFICIENT_STORAGE` before staging; mid-staging out-of-space ⇒ abort, live intact |
| B-13 | **New-device restore:** export on emulator A, fresh install on emulator B (or wipe + reinstall), restore | Device | all data present; new DB key generated; no key material from archive; reminders rescheduled |
| B-14 | **Existing data:** restore onto non-empty DB without confirmation path | Component | impossible; typed `REPLACE` required; recovery-backup offer shown |
| B-15 | **Recovery backup** then restore then restore the recovery backup | Device | original data recovered |
| B-16 | **No plaintext temp files:** after B-02/B-13, scan app-private storage for note text | Device | none found in files other than the encrypted DB |
| B-17 | **SQLCipher fail-closed:** simulate empty `cipher_version`; place plaintext DB at path; remove key | Data+Device | blocked states per DbGate; no data access; no new DB over unreadable one |
| B-18 | **Plain SQLite cannot open** production DB file | Device | open fails ("not a database") |
| B-19 | **Android backup exclusion:** merged manifest attrs + rules; backup-manager run on API 30/31/33+ emulators | Device | app data absent from backup; recorded in PR |
| B-20 | **Permissions audit:** release APK merged permissions vs allowlist | Script | pass; no `INTERNET` |
| B-21 | **Reminders:** interval math (weekly/biweekly/monthly/custom/off) from `lastVerifiedAt ?? firstRunAt`; never-verified base = `firstRunAt`; DST/month-end; overdue state with permission denied; reschedule after verified export/restore | Unit+Device | matches BACKUP_RESTORE.md §8 |
| B-26 | **Failed verification does not count:** export succeeds (copy ok) but read-back verification fails (corrupt copy / destination removed) | Unit+Device | `lastExportAt` set, `lastVerifiedAt` unchanged, `nextDueAt`/overdue unchanged, `unverifiedExport = true`, notification schedule not moved |
| B-27 | **Standalone verify does not move reminders:** run "Verify a backup file" on an old archive | Unit+Component | result shown; `lastVerifiedAt` and reminder state unchanged |
| B-28 | **Today list (PD-1):** tasks due today (open and completed) and overdue open tasks appear; undated tasks and overdue completed tasks do not | Unit | exact sets match |
| B-29 | **Naming mapping:** every repository maps camelCase ⇄ snake_case; a round trip never leaks snake_case into contract types or camelCase into SQL/archive rows | Unit | schema-driven test passes |
| B-30 | **Notes search benchmark (ADR-017):** 5,000 notes, `NoteRepository.search` | Device | ≤ 300 ms on mid-range device; result recorded for low-end AVD |
| B-22 | **Status semantics:** `lastExportAt` vs `lastVerifiedAt`; UI never states file exists; verify of a moved/deleted file fails gracefully | Component+Device | copy complies with BACKUP_RESTORE.md §9 |
| B-23 | **Passphrase rules:** length 11 rejected, 12 accepted, unicode normalization, paste works, mismatch on confirm rejected | Component | as stated |
| B-24 | **Cancel** during export/stage | Device | clean state, no timestamps change |
| B-25 | **Logs:** logcat during B-02/B-05/B-13 contains no content, keys, passphrases, paths | Device | clean |
Fixtures: [BACKUP_FORMAT.md §10](BACKUP_FORMAT.md#10-fixtures).

## 6. Clean-clone build test (both laptops, each phase exit)
**Native-config reproducibility (ADR-015):** delete `android/`, re-run prebuild, confirm the merged manifest and Gradle config are identical to the previous generation, `git status` shows nothing tracked under `android/`, and every native setting traces to `app.config.ts` or `android-config/`. A hand edit under `android/` is a defect.
Fresh clone in a new short path → follow [TECH_STACK.md §5](TECH_STACK.md#5-build-commands) exactly → debug build runs on emulator + physical device → `npm run verify` green → (Phase 5) release APK built locally. Record machine, Node/JDK versions, date in CHANGELOG.

## 7. Defect policy
P0 data loss/security → blocks phase exit; P1 broken core flow → blocks release; others tracked in issues. Every fixed data/security bug gets a regression test.

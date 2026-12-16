# DECISIONS.md — Architecture Decision Records

> Owner: Dev A (IO) · Updated: 2026-12-16 · Records are append-only: to change a decision, add a new ADR that supersedes it (status `Superseded by ADR-xxx`). Agents must not override an `Accepted` ADR. Status values: **Accepted** (approved by Dev A/IO and, for A-authored changes, reviewed and approved by Dev B under the [two-person review rule](COLLABORATION.md#1-roles-two-people)), **Proposed** (needs approval or spike evidence), **Superseded**.

| ID | Title | Status |
|---|---|---|
| ADR-001 | Expo SDK 58 baseline, development builds only | Accepted |
| ADR-002 | Local-first Windows development, no cloud tooling | Accepted |
| ADR-003 | Backup cryptography: Argon2id + XChaCha20-Poly1305 (libsodium secretstream) | Accepted (direction) · library **unapproved** pending S-1 |
| ADR-004 | Bounded, versioned, calibrated KDF parameters | Accepted (numbers finalized after S-1) |
| ADR-005 | Backup passphrase policy | Accepted |
| ADR-006 | Android system backup disabled with explicit rules | Accepted |
| ADR-007 | Restore: replace-all via staging database | Accepted |
| ADR-008 | `lastExportAt` vs `lastVerifiedAt` | Accepted |
| ADR-009 | Local notifications only, approximate scheduling | Accepted |
| ADR-010 | SQLCipher, fail-closed, key lifecycle | Accepted (packages pending S-2) |
| ADR-011 | Device-only material and backup table classification | Accepted |
| ADR-012 | Canonical ID format: UUIDv7 if verified, else UUIDv4 | Accepted (conditional: UUIDv7 if S-5 passes, otherwise UUIDv4) |
| ADR-013 | Date/time model | Accepted (incl. documented timezone limitations) |
| ADR-014 | Ownership split and persistence contract | Accepted (amended 2026-12-16: IO is a responsibility of Dev A) |
| ADR-015 | Continuous Native Generation: `android/` not committed | Accepted (condition: all native configuration reproducible via app config and local plugins) |
| ADR-016 | Importer uses raw SQL + row upcasters, not the ORM | Accepted |
| ADR-017 | Notes: Markdown text, flat folders, `LIKE` search | Accepted (with the FR-3 performance benchmark) |
| ADR-018 | App lock and hidden/locked notes deferred; no password vault in MVP | Accepted |
| ADR-019 | No CI dependency; local `npm run verify` is the gate | Accepted |

<a id="adr-001"></a>
## ADR-001 Expo SDK 58 baseline, development builds only
- **Context:** SDK 58 released 2026-10-15 (React Native 0.88); SDK 59 is pre-release. Native modules (SQLCipher, libsodium) are unavailable in Expo Go.
- **Decision:** SDK 58 stable is the compatibility baseline. Exact package versions are pinned only after `npx expo install` + `npx expo-doctor` verification (P0-09). Locally built development builds; no Expo Go dependency.
- **Alternatives:** SDK 59 pre-release (unstable); Expo Go (cannot run SQLCipher).
- **Consequences:** Every spike runs on a dev build. Upgrading SDK requires a new ADR.

<a id="adr-002"></a>
## ADR-002 Local-first Windows development
- **Decision:** Node, npm, Git, JDK, Android Studio/SDK, emulators and physical devices on each laptop; Antigravity Pro IDE; local Gradle for debug and release APKs. GitHub is source control/review/docs only. EAS Build/Update, Snack, browser/cloud workspaces are prohibited as dependencies. Package registries are used only at setup.
- **Alternatives:** EAS Build (cloud dependency, rejected); CI-built APKs (rejected, ADR-019).
- **Consequences:** Both machines must build from a clean clone (S-6). Setup lives in README.md and TECH_STACK.md.

<a id="adr-003"></a>
## ADR-003 Backup cryptography
- **Decision (direction):** KDF **Argon2id**; AEAD **XChaCha20-Poly1305** via **libsodium `crypto_secretstream_xchacha20poly1305`** (chunked, ordered, truncation-detecting with FINAL tag). All access via `CryptoPort` ([API-CONTRACTS.md](API-CONTRACTS.md#c-9)).
- **Library status:** `react-native-libsodium` is an **unapproved candidate**. Spike S-1 must verify: exact package identity (publisher, repository), license, maintenance activity, RN 0.88/Expo SDK 58/New Architecture compatibility, Android native build on Windows, and API availability (`crypto_pwhash` Argon2id, secretstream init/push/pull with associated data and tags, CSPRNG, memory zeroing).
- **If S-1 fails:** work stops, IO is informed, and a **new ADR** selects any alternative. Agents never silently choose another library or implement primitives.
- **Alternatives considered (not approved):** AES-256-GCM chunking with scrypt (nonce management burden, no stream ordering), Web Crypto (no Argon2id), custom code (forbidden).
- **Consequences:** `CryptoPort` allows Node-side tests with a reference libsodium and known-answer tests on device ([TESTING.md](TESTING.md#5-backup-test-matrix)).

<a id="adr-004"></a>
## ADR-004 KDF parameters
- **Decision:** Parameters (`opslimit`, `memlimitBytes`, salt 16 bytes) are stored in the header. Creation: calibrate on device to ~0.5–1.0 s within floor/ceiling. Import: hard bounds before any derivation (see [BACKUP_FORMAT.md §6](BACKUP_FORMAT.md#6-limits-and-bounds)). Proposed numbers (floor ops≥2, mem≥64 MiB; creation ceiling mem≤128 MiB; import ceiling ops≤10, mem≤256 MiB) are **finalized after S-1 measurements on a low-end emulator profile and a real device**.
- **Rationale:** Malicious archives cannot force unbounded memory/time; an archive made on a strong phone stays restorable on a weak one.

<a id="adr-005"></a>
## ADR-005 Passphrase policy
- Minimum 12 characters, no maximum below 1024; entered twice on create; paste and password-manager autofill allowed; NFKC-normalized UTF-8 before KDF; permanent-loss warning shown before first backup and on every create screen; no hint, no recovery, no escrow. Strength meter is advisory only (no dependency added without approval).

<a id="adr-006"></a>
## ADR-006 Android system backup disabled
- `android:allowBackup="false"`, plus explicit `android:dataExtractionRules` (Android 12+: exclude cloud-backup and device-transfer) and `android:fullBackupContent` (≤ Android 11) excluding all domains. Implemented via a local config plugin in `android-config/`. Verified on Android 11, 12, 13+ emulators and the merged production manifest; OEM transfer tools (Smart Switch, etc.) documented as an unverifiable residual risk in [SECURITY.md](SECURITY.md#8-android-backup-behavior).

<a id="adr-007"></a>
## ADR-007 Restore: replace-all via staging
- Only mode in MVP. Staging database is SQLCipher-encrypted with the device DB key; live DB untouched until staging validated; activation by file rename with a journal; no plaintext temp files; optional protected recovery backup; destructive confirmation. Details: [BACKUP_RESTORE.md](BACKUP_RESTORE.md). Merge/partial restore deferred.

<a id="adr-008"></a>
## ADR-008 Backup status fields
- `backup.lastExportAt` = a complete archive was written and copied to the user-selected destination. `backup.lastVerifiedAt` = that exact selected file was read back, authenticated and decrypted successfully at that time. Neither claims the file still exists. UI copy rules in [BACKUP_RESTORE.md §9](BACKUP_RESTORE.md#9-ui-copy-rules). Both are device-only. **Reminder reference (amended 2026-12-16):** reminders and the overdue state count from `lastVerifiedAt`, falling back to `app.firstRunAt` — **not** from `lastExportAt`. An export whose read-back verification failed never counts as the last good backup. `lastExportAt` is preserved separately only to report that copying to the destination succeeded. `lastVerifiedAt` is written only by the read-back verification of the file just exported; verifying some other file later ("Verify a backup file") reports its result but does not change `lastVerifiedAt`, so verifying an old archive cannot silence reminders.

<a id="adr-009"></a>
## ADR-009 Local notifications only
- `expo-notifications` for local scheduled reminders; no push tokens, no remote push, no server. Approximate (inexact) scheduling; `SCHEDULE_EXACT_ALARM` is not requested. Reminders count from `lastVerifiedAt ?? firstRunAt` ([ADR-008](#adr-008)). Reschedule on launch, interval change, successful export (verified or not), restore. Final merged manifest is audited against an **allowlist** (permissions needed by local functionality are kept; unexplained ones are removed or justified).

<a id="adr-010"></a>
## ADR-010 SQLCipher and key lifecycle
- SQLCipher via the `expo-sqlite` config plugin option (`useSQLCipher`), verified in S-2. Startup order: open connection → `PRAGMA cipher_version` must return a non-empty value → `PRAGMA key = "x'<hex>'"` (first keyed statement) → verify with `SELECT count(*) FROM sqlite_master` → apply PRAGMAs. Plaintext SQLite file header ⇒ refuse. Key: 32 random bytes from a CSPRNG, stored in the Android-Keystore-backed secure store (candidate `expo-secure-store`, S-2), never hardcoded, never logged, never exported. Missing key with existing DB ⇒ blocked state (restore or explicit erase); never silently create a new DB over an unreadable one. Details: [SECURITY.md §6](SECURITY.md#6-database-encryption-and-key-lifecycle).

<a id="adr-011"></a>
## ADR-011 Device-only material and backup classification
- Every table is `exported` or `device-only` in `BACKUP_TABLE_REGISTRY`; a test fails if a table is unclassified. Device-only: DB key, app-lock/biometric state, notification IDs/permission state, `device_state` table, `backup.lastExportAt`, `backup.lastVerifiedAt`. After restore: device-only rows are retained from the live DB; reminders are rescheduled.

<a id="adr-012"></a>
## ADR-012 Canonical ID format
- **Approved 2026-12-16, conditional:** UUIDv7 if S-5 passes, otherwise UUIDv4; this ADR is updated with the outcome when S-5 completes.
- One type `Id` (lowercase hyphenated 36-char UUID string, `TEXT` PK). **UUIDv7** if S-5 finds a maintained, license-compatible implementation that works on Hermes with a secure RNG; otherwise **UUIDv4**. Generated only by `core/ids.newId()`. No integer or other ID formats. The choice is recorded here when S-5 completes; until then code uses `newId()` only.

<a id="adr-013"></a>
## ADR-013 Date/time model
- **Approved 2026-12-16**, including the stated time-zone limitation (travel across zones can duplicate or skip a calendar day).
- Instants: `EpochMs` UTC integers. Calendar days: `LocalDate` `YYYY-MM-DD` captured in the device time zone at write time and stored; never recomputed from timestamps. Week start is a portable preference (`week.startDay`, default Monday); week boundaries are derived at query time, so changing it never alters stored data. `Clock` is injected; only `core/time` reads the system clock. Habit/planner schedules use weekday bitmasks (Mon=bit0…Sun=bit6) with effective-dated versions for habits. Known limit: travelling across zones can make a calendar day appear twice or be skipped; documented, not solved.

<a id="adr-014"></a>
## ADR-014 Ownership and persistence contract
- Dev A owns schema, migrations, all persistence, services/engines, backup engine, serializers, crypto. Dev B owns all screens, navigation, design system, Zustand stores, hooks, backup screens, document-picker integration, reminder scheduling. Dev B consumes A's contracts and never reads or writes the database directly.
- **Amendment 2026-12-16:** there are exactly two developers. The Integration Owner (IO) is a responsibility held by Dev A (not a third person): `src/core/contracts/**`, root config, `package.json`, docs consistency, PR integration. Nobody approves their own PR: Dev A/IO's PRs are approved by Dev B; Dev B's PRs are approved and integrated by Dev A/IO ([COLLABORATION.md §1](COLLABORATION.md#1-roles-two-people)).

<a id="adr-015"></a>
## ADR-015 Continuous Native Generation
- **Approved 2026-12-16 on condition that all native configuration is reproducible through `app.config.ts` and local config plugins under `android-config/`.** Hand edits under `android/` are defects. Verified by the native-config reproducibility check ([TESTING.md §6](TESTING.md#6-clean-clone-build-test-both-laptops-each-phase-exit)).
- `android/` is generated by `npx expo prebuild --platform android` and is **not committed**; native customization is done in `app.config.ts` and local config plugins under `android-config/`. Guarantees identical builds from a clean clone. Alternative (committing `android/`) is rejected unless a plugin cannot express a needed change (new ADR).

<a id="adr-016"></a>
## ADR-016 Importer design
- The restore importer streams rows into staging using **raw SQL with prepared statements**, **strict per-`schemaVersion` Zod validation of every record**, and **transactions** (batched inserts; any failure discards the disposable staging DB). ORM overhead and ORM transaction semantics are avoided. Archives from older `schemaVersion` are upgraded row-by-row by versioned **upcasters** (`upcast_vN_to_vN+1`). Every migration that changes an exported table must ship an upcaster, a fixture archive and **upcaster tests** (old fixture → expected current-schema rows). Archives with a newer `schemaVersion` than the app are refused.

<a id="adr-017"></a>
## ADR-017 Notes model
- Body stored as Markdown text (basic formatting only: headings, bold/italic, lists, checkboxes, links); no rich-text engine. Folders are flat (no nesting). Search is `LIKE` over title/body behind `NoteRepository.search`; FTS5 is a post-MVP swap. Body cap 200,000 characters. **Benchmark gate (existing target, PRD FR-3):** `NoteRepository.search` returns in ≤ 300 ms with 5,000 notes on a mid-range device, also recorded on the low-end AVD; measured at Phase 2 and Phase 5 exits. If missed, an FTS5 swap requires a new ADR.

<a id="adr-018"></a>
## ADR-018 App lock and locked notes
- **Approved 2026-12-16:** app lock, hidden notes and individually locked notes remain deferred; no password vault in MVP. MVP ships none of them. Phase 4 finalizes the design (SECURITY.md §9–10) and ADRs; implementation is post-MVP. Hiding is never described as security. No password vault.

<a id="adr-019"></a>
## ADR-019 No CI dependency
- **Approved 2026-12-16:** no CI dependency for MVP; local verification remains mandatory. The PR gate is the local `npm run verify` (typecheck + lint + unit tests), attested in the PR template. An optional GitHub Actions lint/test workflow may be added later only with Dev A/IO approval (reviewed by Dev B) and must never build or ship the app.

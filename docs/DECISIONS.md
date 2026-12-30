# DECISIONS.md — Architecture Decision Records

> Owner: Dev A (IO) · Updated: 2026-12-16 · Records are append-only: to change a decision, add a new ADR that supersedes it (status `Superseded by ADR-xxx`). Agents must not override an `Accepted` ADR. Status values: **Accepted** (approved by Dev A/IO and, for A-authored changes, reviewed and approved by Dev B under the [two-person review rule](COLLABORATION.md#1-roles-two-people)), **Proposed** (needs approval or spike evidence), **Superseded**.

| ID | Title | Status |
|---|---|---|
| ADR-001 | Expo SDK 58 baseline, development builds only | Accepted |
| ADR-002 | Local-first Windows development, no cloud tooling | Accepted |
| ADR-003 | Backup cryptography: Argon2id + XChaCha20-Poly1305 (libsodium secretstream) | Accepted (direction) · `react-native-libsodium` **rejected** by S-1, replaced by [ADR-020](#adr-020) |
| ADR-004 | Bounded, versioned, calibrated KDF parameters | Accepted |
| ADR-005 | Backup passphrase policy | Accepted |
| ADR-006 | Android system backup disabled with explicit rules | Accepted |
| ADR-007 | Restore: replace-all via staging database | Accepted |
| ADR-008 | `lastExportAt` vs `lastVerifiedAt` | Accepted |
| ADR-009 | Local notifications only, approximate scheduling | Accepted |
| ADR-010 | SQLCipher, fail-closed, key lifecycle | Accepted (S-2 passed on the emulator 2026-12-24) |
| ADR-011 | Device-only material and backup table classification | Accepted |
| ADR-012 | Canonical ID format: UUIDv7 if verified, else UUIDv4 | Accepted (S-5 passed 2026-12-24: **UUIDv7**) |
| ADR-013 | Date/time model | Accepted (incl. documented timezone limitations) |
| ADR-014 | Ownership split and persistence contract | Accepted (amended 2026-12-16: IO is a responsibility of Dev A) |
| ADR-015 | Continuous Native Generation: `android/` not committed | Accepted (condition: all native configuration reproducible via app config and local plugins) |
| ADR-016 | Importer uses raw SQL + row upcasters, not the ORM | Accepted |
| ADR-017 | Notes: Markdown text, flat folders, `LIKE` search | Accepted (with the FR-3 performance benchmark) |
| ADR-018 | App lock and hidden/locked notes deferred; no password vault in MVP | Accepted |
| ADR-019 | No CI dependency; local `npm run verify` is the gate | Accepted |
| ADR-020 | In-app native module over official libsodium | Proposed (approved by Vasu; rudraa-xd's review of 2026-12-24 requested changes, no approval on record) |
| ADR-021 | One build branch, macOS as a build machine: one-off for pull request 1 | Proposed (Dev A has not accepted it) |
| ADR-022 | In-app `FLAG_SECURE` module instead of `expo-screen-capture` | Proposed (Dev A has not accepted it) |
| ADR-023 | Locked notes and app lock: design | Proposed (design only, nothing implemented) |
| ADR-024 | Restore recovery keeps every copy until one is proven | Proposed (answer to the review of pull request 1) |
| ADR-025 | Habit archive periods, schema version 2 | Proposed (answer to the review of pull request 1) |
| ADR-026 | Rich Notes & Attachments: ordered blocks, encrypted local storage, and backup format v2 | Proposed (Milestone 1 architecture proposal, awaiting Dev B review) |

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
- **Note (2026-12-24):** this ADR stays in force. The first complete build was made on one Mac as a one-off, described and limited in [ADR-021](#adr-021).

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
- **Outcome (S-5, 2026-12-24):** UUIDv7 from `uuid` 14 with random bytes from `expo-crypto`, checked on Hermes.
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

<a id="adr-020"></a>
## ADR-020 In-app native module over official libsodium
- **Status:** Proposed. Vasu (Dev B) approved it on 2026-12-24. The independent review on record is rudraa-xd's (Dev A) on [pull request 1](https://github.com/rudraa-xd/NOTELY/pull/1), also 2026-12-24, and it **requested changes**. It did not approve this ADR. Vasu's report that rudraa-xd agrees is not an approval. The status changes to Accepted only when rudraa-xd approves it in a review.
- **Context (S-1 result: failed):** `react-native-libsodium` 1.7.0 has no `crypto_secretstream` in its native Android code. The function exists only in its WebAssembly fallback, and Hermes has no WebAssembly. Also rejected: `@ammarahmed/react-native-sodium` 2.0.0-alpha.3 (alpha; secretstream only inside its own file helper), `@more-tech/react-native-libsodium` 1.5.6 (no secretstream found), `react-native-sodium-jsi` (AGPL).
- **Decision:** `modules/notely-sodium`, a small local Expo module, calls official libsodium directly. The design in [ADR-003](#adr-003) and [BACKUP_FORMAT.md](BACKUP_FORMAT.md) is unchanged: Argon2id and secretstream, both from libsodium. The module contains no cryptography of its own.
- **Source:** the libsodium 1.0.22 release tarball (ISC license) is committed with its minisign signature. The signature was checked against the author's public key. CMake refuses to build unless the SHA-256 is `adbdd8f16149e81ac6078a03aca6fc03b592b89ef7b5ed83841c086191be3349`.
- **Fail closed:** before the first key derivation the app must reproduce stored known-answer vectors made with the reference libsodium. If the module is missing, reports another version or fails the vectors, backup and restore are switched off (`CRYPTO_UNAVAILABLE`). There is no other cipher and no plaintext export.
- **Consequences:** the project maintains about 250 lines of C and Kotlin. A libsodium update means a new tarball, signature check, hash and vectors, in a reviewed PR.

<a id="adr-021"></a>
## ADR-021 One build branch, macOS as a build machine
- **Status:** Proposed. Dev A has not accepted it.
- **Context:** Vasu asked for the complete app (P0 to P5) to be built autonomously on one branch, `claude/full-product-build`, on a Mac. [ADR-002](#adr-002) describes Windows laptops, and [ADR-014](#adr-014) splits the work by owner.
- **Decision for this build only:** all paths change in one pull request to `main`. Nothing is merged without human review. Local builds only, as before. macOS with JDK 17 is recorded as a working build machine next to Windows ([TECH_STACK.md §2](TECH_STACK.md)).
- **Limits of the exception:** it covers pull request 1 and fixes made on that branch in answer to its review, and nothing else. It does not change who approves: Vasu cannot approve this pull request, an AI agent's work does not count as a review, and only Dev A's approval allows a merge. It does not relax any security, contract or schema rule. Path ownership, one task per pull request and the Windows baseline of ADR-002 apply again from the next pull request.
- **If Dev A rejects it:** the branch is not merged as one piece. It is split by owner into separate pull requests.
- **Unresolved:** S-6 has not been run on either Windows laptop, and it stays a release blocker.

<a id="adr-022"></a>
## ADR-022 In-app `FLAG_SECURE` module
- **Status:** Proposed. Dev A has not accepted it.
- **Context:** `expo-screen-capture` was the candidate for passphrase and restore screens. On Android 14+ it registers a screenshot detector at start-up, and the app crashed without `DETECT_SCREEN_CAPTURE`. It also declares `READ_MEDIA_IMAGES`. Neither is on the allowlist in [SECURITY.md §11](SECURITY.md#11-network-and-permissions).
- **Decision:** `modules/notely-secure-window` sets and clears the one window flag. No dependency and no permission.

<a id="adr-023"></a>
## ADR-023 Locked notes and app lock: design
- **Status:** Proposed. Design only; [ADR-018](#adr-018) still defers the implementation.
- **App lock:** a gate in front of the interface using the Android device credential or biometrics. The state lives in `device_state` and is never exported. It does not add encryption, and the text in the app must say so.
- **Locked notes, key source:** option 1 of [SECURITY.md §10](SECURITY.md#10-hidden-and-locked-notes--design-only-adr-018), a passphrase. A random 32-byte vault key encrypts each locked note through `CryptoPort`. The vault key itself is stored encrypted under an Argon2id key derived from the passphrase.
- **Backup behaviour:** ciphertext, the wrapped vault key and its salt are exported as they are. A new device needs the same passphrase, and a backup never contains the text of a locked note. Option 2 (a Keystore key) was not chosen because its key cannot leave the device, so a restored backup could never be opened.
- **Costs:** a forgotten passphrase loses those notes. Locked notes are left out of search and previews. It needs a schema change with a migration and an upcaster.
- **Before implementation:** per-note encryption needs an AEAD call that `CryptoPort` does not have yet, and its own review.

<a id="adr-024"></a>
## ADR-024 Restore recovery keeps every copy until one is proven
- **Status:** Proposed, in answer to the review of pull request 1.
- **Context:** with no journal, a live database that did not open and a rollback copy present, startup kept the broken file and stayed blocked for good. Other paths deleted the live file before anyone knew whether the rollback copy opened.
- **Decision:** a copy is promoted only after it opens with the device key and passes the full check. The live file it replaces moves to `restore/failed/` and is deleted only once the promoted copy passes the same check in place. If no copy passes, nothing is deleted, moved or created, and the app reports the new blocked reason `RESTORE_RECOVERY_FAILED` with "Try again" and "Erase and start fresh". Table: [BACKUP_RESTORE.md §6](BACKUP_RESTORE.md#6-interruption-recovery).
- **Consequences:** `DbGateState` gains one reason. The check runs twice during a rollback. Checking a copy can fold its own write-ahead log into it, as SQLite always does when it closes a database.

<a id="adr-025"></a>
## ADR-025 Habit archive periods, schema version 2
- **Status:** Proposed, in answer to the review of pull request 1.
- **Context:** `habits.archived_on` was the only archive boundary. Bringing a habit back cleared it, and the archived days then counted as missed.
- **Decision:** the exported table `habit_archive_periods` stores each finished period (`archived_until` excluded). `archived_on` still marks an open one. A day inside any period is not scheduled, cannot be checked in and does not touch a streak, except that a day already checked in when the habit was archived keeps counting. Archiving and bringing back on the same day stores nothing.
- **Consequences:** migration 2, backup `schemaVersion` 2 and an upcaster from 1. The backup format version stays 1. Periods that version 1 had already cleared cannot be recovered. Version 1 was never released.
- **Alternative:** a schedule version with no weekdays. Rejected: it would hide the difference between "archived" and "not scheduled" and would need a changed CHECK on existing data.

<a id="adr-026"></a>
## ADR-026 Rich Notes & Attachments: ordered blocks, encrypted local storage, and backup format v2
- **Status:** Proposed (Milestone 1 design; awaiting Dev B review under [COLLABORATION.md §1](COLLABORATION.md#1-roles-two-people)).
- **Context:** Notely Notes must support Markdown text interleaved with inline images (`JPG`, `JPEG`, `PNG`, `WebP`) and `PDF` documents in exact user-authored order, stored offline and encrypted at rest, with full backup/restore support. SQLCipher does not encrypt separate files on disk, `withSelfTest` currently gates `deriveKey()` only, and backup `formatVersion = 1` restricts payloads to NDJSON lines ≤ 4 MiB with no BLOBs.
- **Proposed Decision:**
  - **Ordered content:** Keep `notes.body` as canonical UTF-8 Markdown with reserved standalone block tokens (`::notely-att[<uuid>]`) paired with an exported `note_attachments` table (schema version 3). UI edits ordered `NoteSegment[]` (`markdown` | `attachment`) so raw tokens are never edited in `<TextInput>`, while `NoteRepository` enforces token-to-row ownership and cleanup.
  - **At-rest encryption:** Encrypt attachment files (`attachments/<id>.enc`) in 64 KiB chunks using `NotelySodium` (`libsodium 1.0.22` `crypto_secretstream_xchacha20poly1305`), keyed by a dedicated device-only 32-byte key in `expo-secure-store` (`attachments.key.v1`), with chunk-0 AD binding `(attachmentId, noteId, mimeType)` and plaintext SHA-256 verification. Extend `withSelfTest` to gate all `CryptoPort` operations before attachment encryption/decryption.
  - **Media access:** Render images via memory-only decrypted `data:` URIs (no plaintext temp files). Open PDFs via a non-exported Android `ContentProvider` (`android:exported="false"`, `grantUriPermissions="true"`) streaming decrypted bytes without plaintext disk files (subject to device PDF-viewer compatibility verification).
  - **Backup & Restore:** Introduce `formatVersion = 2` (retaining v1 restore support) streaming NDJSON rows followed by length-prefixed binary attachment frames inside the same `secretstream` archive. Extend `RestoreRecovery` and storage estimates so `app.db` and `attachments/` stage, swap, roll back, and erase atomically together.
- **Unresolved before implementation:** Confirm PDF viewer pipe vs. seekable proxy-FD compatibility on Android, finalize per-attachment size cap and `formatVersion = 2` archive ceiling, and confirm image memory/thumbnail strategy. Full design: [RICH_NOTES_ATTACHMENTS_DESIGN.md](RICH_NOTES_ATTACHMENTS_DESIGN.md).

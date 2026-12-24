# SECURITY.md — Threat model, privacy boundaries, mitigations

> Owner: A (content) · approved by B · Updated: 2026-12-16. This project makes **no claim of zero vulnerabilities**. Everything here is a design target verified by the review checklist (§12) and tests ([TESTING.md](TESTING.md)).

## 1. Scope and non-goals
In scope: confidentiality and integrity of user data at rest on the device and in backup files; privacy (no data leaves the device); safe handling of untrusted backup files.
Out of scope for MVP: password vault, locked-note implementation, app-lock implementation, defense against a rooted/compromised OS, malware with accessibility or screen-capture rights, hardware attacks, keyloggers capturing the passphrase, memory forensics on a running unlocked app.

## 2. Assets
User content (notes — which may contain anything the user types, including passwords — tasks, habits, history) · SQLCipher DB key · backup passphrase (user's memory/password manager only) · backup files · device-only status/lock state.

## 3. Threat model
| # | Threat / actor | Mitigation | Residual risk |
|---|---|---|---|
| T1 | Lost/stolen phone, attacker reads app storage (e.g. via adb on a debuggable/unlocked device, forensic imaging) | SQLCipher DB; key in Keystore-backed storage; release build not debuggable | Unlocked phone + running app shows data; rooted device can extract key at runtime |
| T2 | Other apps on device | Android app sandbox; no exported components beyond launcher; no ContentProvider sharing; backups disabled | OS-level compromise |
| T3 | Attacker obtains a backup file | Argon2id + XChaCha20-Poly1305; no key in file; user passphrase ≥12 chars | Weak/guessed passphrase (offline guessing cost bounded by KDF params); metadata in header is visible (§5) |
| T4 | Malicious or corrupted backup file supplied to restore | Pre-validation bounds, strict schemas, AEAD authentication, staging DB, atomic activation, rollback | Bugs in parser/library; mitigated by tests and fuzz-style fixtures |
| T5 | Cloud/transfer backup leaks data | `allowBackup=false` + explicit extraction rules (§8) | OEM transfer tools (unverifiable) |
| T6 | Passphrase loss | Clear warnings; no recovery mechanism exists | Permanent data loss of that backup |
| T7 | Supply-chain attack via npm dependency | Minimal deps, exact pins, lockfile, review of install scripts, `npm audit`, no unreviewed upgrades (§13) | Zero-day or malicious maintainer |
| T8 | Data exfiltration by the app itself/dependencies | No `INTERNET` permission in release; manifest audit; no analytics SDKs | Dependencies calling OS APIs without network |
| T9 | Shoulder surfing / screenshots / recents thumbnail | `FLAG_SECURE` on passphrase and (future) locked screens (§7) | Notes screens are capturable in MVP (documented) |
| T10 | Clipboard leakage | No automatic copying; copy only on explicit user action (§7) | Other apps may read clipboard on older Android |
| T11 | Wrong database build opens/creates plaintext DB | Fail-closed DbGate; plaintext header refusal; native-config check script (§6) | — |
| T12 | Interrupted restore corrupts data | Staging + journal + rollback ([BACKUP_RESTORE.md §6](BACKUP_RESTORE.md#6-interruption-recovery)) | Storage hardware failure |

## 4. Principles
Fail closed · no custom cryptography · minimal data surface · least privilege (permissions allowlist) · defaults private (no logging of content) · explicit user consent for destructive actions · never overstate security in UI.

## 5. Backup encryption and key management
Design: [BACKUP_FORMAT.md](BACKUP_FORMAT.md). Key = Argon2id(passphrase, salt) — **ephemeral**: derived per operation, wiped after use, never stored or logged. Header (app version, schema version, creation time, KDF parameters, salt, stream header) is **authenticated but visible**; document this to users as non-secret metadata. A wrong passphrase and a modified file are indistinguishable by design. Backup passphrase and DB key are unrelated secrets; the archive never contains the DB key or any device-bound secret. JS-string passphrase cannot be zeroed; keep it in memory only for the operation and drop references afterward (residual risk accepted). Library selection and parameters are subject to S-1 ([ADR-003](DECISIONS.md#adr-003), [ADR-004](DECISIONS.md#adr-004)). **Recovery limitation:** no passphrase reset, no escrow, no hint; a lost passphrase makes that backup unrecoverable, and UI must say so.

## 6. Database encryption and key lifecycle
- **Mechanism:** SQLCipher through the `expo-sqlite` plugin option ([ADR-010](DECISIONS.md#adr-010)); candidate `expo-secure-store` for the key (S-2).
- **Generation:** first launch, 32 random bytes from a CSPRNG (source decided in S-2), hex-encoded raw key form `x'…'`; stored under a versioned alias; never hardcoded, never in source, never in logs, never in analytics (none exist), never exported.
- **Open sequence (fail closed):** (1) if DB file exists and begins with the plaintext SQLite header ⇒ **refuse** (`DB_PLAINTEXT_REFUSED`); (2) open connection; (3) `PRAGMA cipher_version` — empty/absent ⇒ `DB_ENCRYPTION_UNAVAILABLE`, stop; (4) `PRAGMA key`; (5) `SELECT count(*) FROM sqlite_master` must succeed (wrong key ⇒ `DB_KEY_MISSING`/blocked); (6) PRAGMAs, migrations.
- **Key missing but DB present** (app data partially cleared, keystore reset): blocked state; options: restore from backup or explicit "erase and start fresh". Never auto-create a new DB over an unreadable one.
- **Rotation:** not in MVP; alias versioning (`db.key.v1`) and `PRAGMA rekey` reserved for later.
- **Erase all:** delete DB files and the key (cryptographic erasure of any flash remnants), then restart gate.
- **Restore:** staging DB uses the same device key; the key is never read from, or written to, an archive. After restore onto a new device, the device already has its own key.
- **Verification:** tests prove (a) app aborts when `cipher_version` is empty (simulated), (b) a plain `sqlite3` reader cannot open the production DB file, (c) a plaintext DB placed at the path is refused ([TESTING.md §5](TESTING.md#5-backup-test-matrix)). A build-time script verifies the native config enables SQLCipher for release.

## 7. Logs, clipboard, screenshots, exports
- **Logs:** `core/logger` logs error codes and non-sensitive counters only; no note text, titles, passphrases, keys, file names of backups, or URIs. Release builds strip debug logging. Reviewed in PRs touching error paths; grep-based check in `npm run verify`.
- **Clipboard:** no automatic copy anywhere; no pasting into logs. Passphrase fields allow paste (password managers) and set autofill hints appropriately. Clipboard auto-clear is not available/controllable in MVP; documented.
- **Screenshots/recents:** `FLAG_SECURE` (`modules/notely-secure-window`, [ADR-022](DECISIONS.md#adr-022)) on passphrase and restore screens; extended to locked notes when implemented. Ordinary notes are not protected in MVP.
- **Exported files:** the only export is the encrypted `.notelybak`; no plaintext export in MVP; cache copies of archives are deleted after use; the user is told that the destination is outside the app's protection.
- **Temp files:** no plaintext temp files by design (staging DB is encrypted; plaintext only in memory).

## 8. Android backup behavior
- Manifest: `android:allowBackup="false"`, `android:dataExtractionRules="@xml/data_extraction_rules"` (Android 12+: `<cloud-backup>` and `<device-transfer>` exclude all domains), `android:fullBackupContent="@xml/backup_rules"` (Android ≤11, exclude all). Provided by a local config plugin in `android-config/` ([ADR-006](DECISIONS.md#adr-006), [ADR-015](DECISIONS.md#adr-015)).
- **Verification (Phase 1, repeated Phase 5):** inspect the merged release manifest (`apkanalyzer manifest print` / merged manifest report) on the built APK; exercise Android 11, 12 and 13+ emulators using the platform backup manager tooling (`adb shell bmgr`, `dumpsys backup`) and confirm app data is not included; record results in the PR.
- **Limitations:** OEM migration tools (e.g. phone-switch apps) and non-AOSP behavior may not honor manifest rules in all cases; this cannot be fully verified and is stated to users in the README. Because the DB key never leaves Keystore, even a copied DB file would be unreadable on another device.
- **Consequence for users:** reinstall/factory reset loses data unless a manual backup exists ([BACKUP_RESTORE.md §2](BACKUP_RESTORE.md#2-what-the-user-is-told-offline-backup)).

## 9. App lock — design only (ADR-018)
Goal: gate UI access with device credential/biometrics (candidate `expo-local-authentication`, to be verified). Design constraints: lock state device-only (`device_state`, key `security.appLock`), never exported; lock is a UI gate and **not** a replacement for DB encryption; auto-lock timeout; background snapshot protection via `FLAG_SECURE`; failure/lockout behavior defined by the OS prompt; biometrics never used as an encryption secret without a Keystore-backed, auth-bound key; no custom credential storage. Implementation post-MVP.

## 10. Hidden and locked notes — design only (ADR-018)
- **Hidden** = list-visibility flag only. UI must never describe it as secure.
- **Locked** = content encrypted per note with an authenticated cipher via the approved `CryptoPort`; plaintext never stored; excluded from search previews and notifications; screenshots blocked while visible.
- **Key source (proposed in [ADR-023](DECISIONS.md#adr-023): option 1).** Option 1: per-note/vault passphrase (Argon2id) — portable across devices and backup-friendly. Option 2: Keystore-gated, auth-bound vault key — stronger device binding but **not portable**, so restoring to a new device would require a decrypted-in-archive export or key re-entry. Locked notes would be exported as ciphertext with their wrapped key. No password vault in MVP.

## 11. Network and permissions
- Zero network calls at runtime. No analytics, crash reporters, remote config, fonts, images or push tokens.
- Release manifest **allowlist** (confirmed by S-4 audit): `POST_NOTIFICATIONS` (Android 13+), `RECEIVE_BOOT_COMPLETED` and `VIBRATE`/`WAKE_LOCK` only if required by the local notification library. No `INTERNET`, `ACCESS_NETWORK_STATE`, storage permissions (SAF needs none), exact-alarm, location, contacts, camera, microphone. Debug/dev-client builds may declare `INTERNET` through the debug manifest only (Metro).
- `scripts/audit-manifest` (IO) extracts merged permissions from the built release APK and fails on anything outside the allowlist; an addition needs an ADR. Permissions needed by local functionality are kept — the audit is allowlist review, not blind removal.
- Also review: exported components, `usesCleartextTraffic` (must be irrelevant/false), `debuggable=false`, deep link schemes.

## 12. Review checklist (Phase 5, and for every PR touching security paths)
Reviewed on 2026-12-24 by the AI agent that wrote the code, on one emulator. A human review is still required.
- [x] Release manifest allowlist passes; `debuggable=false`; backups disabled and rules present (the backup-manager run on Android 11 to 13 is open)
- [x] `cipher_version` fail-closed test, plaintext-refusal test, key never logged
- [x] Backup: round-trip, tamper, wrong passphrase, truncation, reorder, oversize params, interruption tests pass
- [x] No plaintext temp files (inspect app-private storage after export/restore on emulator)
- [x] No content in logs (grep + manual run with logcat open)
- [x] `npm audit` reviewed: 29 findings from 6 advisories, all in build and test tools and none in the shipped app, not fixed ([§13](#13-dependency-risk-policy)); one production install script (`@parcel/watcher`, build tooling); lockfile committed; production licenses are MIT, ISC, BSD, Apache-2.0, MPL-2.0 (only `lightningcss`, a bundler tool) and similar permissive ones. The full legal check belongs to the license choice
- [x] No secrets in repo (scan), no signing keys committed
- [x] UI copy complies with [BACKUP_RESTORE.md §9](BACKUP_RESTORE.md#9-ui-copy-rules)
- [x] Known limitations listed in README

## 13. Dependency risk policy
Every dependency is justified in [TECH_STACK.md](TECH_STACK.md) (purpose, license, maintenance, alternative). Exact versions pinned; upgrades only via IO-approved PR with changelog review. Native modules and cryptography packages get extra scrutiny (publisher identity, repository activity, release cadence, open security issues). `npm ci` from the lockfile everywhere. No `postinstall` scripts from unreviewed packages. Prefer Expo-maintained modules where equivalent.

**`npm audit` on 2026-12-24** (full tree: 24 moderate and 5 high; `--omit=dev`: 20 moderate). Every finding goes back to these six advisories:
| Advisory | Package | How it gets in | Severity |
|---|---|---|---|
| [GHSA-g3hv-75wg-m249](https://github.com/advisories/GHSA-g3hv-75wg-m249) denial of service through a pattern | `minimatch` 10.2.6 and 9.0.9 | `expo → @expo/fingerprint`; `jest → … → test-exclude` | moderate |
| [GHSA-c859-jr93-m5j4](https://github.com/advisories/GHSA-c859-jr93-m5j4) `escape()` matches the wrong text | same | same | moderate |
| [GHSA-3g3m-2fjr-6pw4](https://github.com/advisories/GHSA-3g3m-2fjr-6pw4) cancelling does not stop a file search | `glob` 10.5.0 | `babel-jest → babel-plugin-istanbul → test-exclude` | moderate |
| [GHSA-qxr8-q827-836c](https://github.com/advisories/GHSA-qxr8-q827-836c) `ignore` patterns have no size limit | `glob` 13.0.7 | `jest → @jest/reporters`, `jest-config`, `jest-runtime` | moderate |
| [GHSA-67mh-4wv8-2f99](https://github.com/advisories/GHSA-67mh-4wv8-2f99) development server answers any website | `esbuild` ≤ 0.24.2 | `drizzle-kit → @esbuild-kit/esm-loader → @esbuild-kit/core-utils` | moderate |
| [GHSA-wp8c-jm64-5g84](https://github.com/advisories/GHSA-wp8c-jm64-5g84) denial of service in the parser | `parse5` | `jest-expo → jest-environment-jsdom → jsdom` | high |

- **Development only?** `jest`, `babel-jest`, `jest-expo` and `drizzle-kit` are `devDependencies`. npm still lists Jest under `--omit=dev` because `expo-router` names `@testing-library/react-native` as an optional peer. `@expo/fingerprint` is the only one that comes through a production dependency (`expo`), and it is a build-time tool.
- **In the shipped app?** No. The production bundle was built with its source map: 1,936 files from 60 packages. `glob`, `minimatch`, `test-exclude`, `@expo/fingerprint`, `esbuild`, `parse5`, `jsdom`, Jest and `drizzle-kit` are not among them.
- **Reachable during development?** The patterns come from this repository's own configuration, not from outside. `drizzle-kit generate` starts no server, and the jsdom environment is not used by this project's tests.
- **Why not fixed:** npm offers only major downgrades (`expo` 52, `jest-expo` 47, `drizzle-kit` 0.18, `jest` 30.4). Look again at each dependency update.

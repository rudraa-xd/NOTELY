# BACKUP_RESTORE.md — Backup & Restore flows

> Owner: A (engine, recovery) + B (screens, gateway, reminders); the other developer approves changes · Updated: 2026-12-16 · Format: [BACKUP_FORMAT.md](BACKUP_FORMAT.md) · Contracts: [API-CONTRACTS.md C-9…C-11](API-CONTRACTS.md#c-9) · Decisions: [ADR-003…009](DECISIONS.md)

## 1. Principles
Strictly offline · user-chosen local destination · separate passphrase · validate everything before touching data · live DB intact until a validated replacement is activated · no plaintext temp files (staging DB is SQLCipher-encrypted) · no recovery for a lost passphrase · never claim a file still exists.

## 2. What the user is told (offline backup)
The app never uploads anything. The user chooses where the file goes through the Android system file picker. For a strictly offline backup, choose internal storage, an SD card, or a USB drive — and then copy it off the phone. If a cloud-synced folder is chosen, *that other app* may upload the (encrypted) file; this app cannot prevent that. Android system cloud backup of this app is disabled by design ([ADR-006](DECISIONS.md#adr-006)), so **a factory reset without your own backup file loses all data.**

## 3. Create backup flow
| # | Step | Owner |
|---|---|---|
| 1 | Open Settings → Backup & Restore → "Create backup"; show offline explanation (§2) and permanent-loss warning | B |
| 2 | Enter passphrase twice (paste allowed, ≥12 chars); `validatePassphrase` | B calls A |
| 3 | `createBackup` → encrypted file in app cache with progress; cancel allowed | A |
| 4 | `chooseDestination` (system document picker) → `copyCacheFileToDestination`; gateway verifies byte size | B |
| 5 | `readBackFromDestination` → `verify` with the passphrase still in memory | B + A |
| 6 | On copy success: `DeviceStatus.recordExport(now)` (reporting only). On read-back verify success: `recordVerified(now, fileName)` — **only this moves the reminder reference** | B calls A |
| 7 | `ReminderScheduler.reconcile()`; delete cache files; clear passphrase from state | B |
Failure handling: cancel or copy failure ⇒ **no timestamps change**, cache cleaned, partial destination file deleted best-effort, message shown. Copy ok but verify fails ⇒ `lastExportAt` set, `lastVerifiedAt` **unchanged** (so the failed file does not count as the last good backup and the reminder schedule/overdue state do not move), `unverifiedExport = true`, UI says the file could not be verified and suggests creating it again.

## 4. Restore flow
| # | State | Action | Failure ⇒ |
|---|---|---|---|
| 1 | Choose file | `chooseSourceFile` copies to cache | stop, live data untouched |
| 2 | Inspect | `inspect`: magic, version, bounds; show created date, app/schema version (marked **unverified until decrypted**) | `NOT_A_BACKUP`, `UNSUPPORTED_FORMAT_VERSION`, `SCHEMA_NEWER_THAN_APP`, `KDF_PARAMS_OUT_OF_BOUNDS` |
| 3 | Storage | `estimateRestoreStorage` (§7) before any heavy work | `INSUFFICIENT_STORAGE` with sizes |
| 4 | Passphrase | user enters once | — |
| 5 | Stage | `stageRestore`: derive key, authenticate, stream records, validate, upcast, insert into **encrypted staging DB** (`restore/staging/app.db`) and re-encrypt any binary attachments with the destination device's `attachments.key.v1` into `restore/staging/attachments/`; then `integrity_check`, `foreign_key_check`, row/attachment counts vs manifest, schema == app | any error ⇒ delete staging, live data untouched |
| 6 | Review | show what will be restored vs what will be deleted (counts, backup date) | cancel ⇒ `discardStaged` |
| 7 | Recovery backup | if live data not empty: offer "Back up current data first" (runs §3 with a passphrase the user chooses). Skipping requires an extra explicit confirmation | — |
| 8 | Confirm | destructive dialog (§9). Non-empty live data ⇒ user types `REPLACE`; empty live data ⇒ simple confirm | cancel ⇒ `discardStaged` |
| 9 | Activate | `activateRestore` (rename-swap, §6) | `RESTORE_ROLLED_BACK`; old data intact |
| 10 | Finish | health check passed ⇒ delete rollback + journal + cache; reschedule reminders; app reloads from the new DB; set `lastRestoreAt` | — |
Existing-data policy: replace-all only. Nothing is merged and nothing is silently overwritten: step 8 is mandatory whenever live data is non-empty. Duplicates cannot arise (staging starts empty); a duplicate key or constraint violation inside the archive aborts staging with `MALFORMED_RECORD`/`INTEGRITY_CHECK_FAILED`.
Device-only rows (`device_state`) are carried over from the live DB into staging before activation; they are not taken from the archive. The staging DB uses the same device DB key as the live DB, so no re-keying is needed at swap. App-lock/biometric material is never imported; on a new device the user sets it up fresh.

## 5. Migrations during restore
`schemaVersion` < app's: rows are upcast in memory by the versioned upcasters before insert ([ADR-016](DECISIONS.md#adr-016)). `schemaVersion` > app's: refuse (`SCHEMA_NEWER_THAN_APP`, "update the app"). Every released schemaVersion keeps a fixture and a passing upcast test.

## 6. Interruption recovery
Files (app-private): live `SQLite/app.db` and `attachments/`; `restore/staging/{app.db,attachments/}`; `restore/rollback/{app.db,attachments/}`; `restore/failed/{app.db,attachments/}` (a live copy that failed its check); `restore/journal.json` (`{v, planId, state, createdAt}`, written atomically via temp+rename, **no secrets**). Both `app.db` and `attachments/` are swapped together during activation and rolled back together if activation or recovery fails. All DB and attachment files remain SQLCipher/secretstream-encrypted; plaintext exists only in memory.
**Activation (A):** (1) remove any old `rollback/`, journal `ACTIVATING` → (2) close live DB, confirm WAL checkpointed, no `-wal/-shm` → (3) rename live → `rollback/` → (4) rename staging → live path → (5) journal `ACTIVATED_UNCONFIRMED` → (6) reopen via DbGate and run health check (cipher_version, key, `integrity_check`, `foreign_key_check`, schema == app) → pass: delete rollback, journal `CONFIRMED` then remove → fail: put the old data back as below, reopen it, return `RESTORE_ROLLED_BACK`; if the old copy does not pass either, keep every file and the journal and return `RESTORE_ACTIVATION_FAILED`.
**Startup recovery (`RestoreRecovery`, runs before DbGate, [ADR-024](DECISIONS.md#adr-024)):** "healthy" means the file opens with the device key, migrates, and passes `integrity_check`, `foreign_key_check` and the schema check.
| Found | Action |
|---|---|
| no rollback copy, no failed copy | no swap was under way: delete staging and journal; DbGate judges the live DB |
| rollback copy, live DB healthy, journal not `ACTIVATING` | keep the live DB, delete the rollback copy |
| rollback copy, and live DB missing, unhealthy or (`ACTIVATING`) never confirmed | **put the old data back**, if the rollback copy is healthy |
| `ACTIVATING`, rollback copy unhealthy, live DB healthy | keep the live DB: it is the complete new data |
| failed copy but no rollback copy | killed while putting the old data back: finish if the live DB is healthy |
| no healthy copy | **blocked** (`RESTORE_RECOVERY_FAILED`): keep every file and the journal, do not run DbGate, create nothing. The next launch or "Try again" starts over |

**Putting the old data back:** (1) check the rollback copy where it is → (2) move the live DB and its companions to `failed/` → (3) rename rollback → live → (4) check it again in place → (5) delete `failed/`. A kill at any step is finished by the next launch. The same steps run when activation fails while the app is open. "Erase and start fresh" also deletes staging, rollback, failed and journal.

Cleanup deletes files; the DB key remains the cryptographic protection for remnants on flash storage (secure overwrite cannot be guaranteed on flash). Cache sweep on every launch removes `cache/backup/*` older than the current operation.

## 7. Storage calculation (no unconditional 2×)
```
stagingBytes   = ceil(archiveBytes * stagingFactor)        // stagingFactor default 1.6, calibrated in S-2 from fixtures
walBytes       = ceil(0.10 * stagingBytes)
recoveryBytes  = includeRecoveryBackup ? currentLiveLogicalBytes : 0   // temporary cache file for the recovery backup
marginBytes    = max(32 MiB, ceil(0.10 * (stagingBytes + walBytes + recoveryBytes)))
requiredBytes  = stagingBytes + walBytes + recoveryBytes + marginBytes
available      = free space reported by the platform file API
sufficient     = available >= requiredBytes
```
The archive copy already exists in cache when the estimate runs, and the rollback file is a rename of the live DB, so neither is double-counted. The final destination volume (user's picker choice) is checked by the gateway during copy; failure is reported as `DESTINATION_WRITE_FAILED`/`SIZE_MISMATCH`. The estimate is conservative but not a guarantee; unexpected out-of-space during staging ⇒ abort, delete staging, live data untouched.

## 8. Reminders and overdue state
Preference `backup.reminder`: `off | weekly (7 d) | biweekly (14 d) | monthly (calendar month) | custom (1–365 d)`.
`base = lastVerifiedAt ?? firstRunAt` (**not** `lastExportAt`); `nextDueAt = base + interval`; `overdue = reminder ≠ off && now ≥ nextDueAt`. `lastExportAt` is preserved separately only to report that a copy to the destination succeeded. A standalone "Verify a backup file" run reports its result but does **not** write `lastVerifiedAt` (so verifying an old archive cannot silence reminders). If `unverifiedExport` is true the Backup screen shows "Last export could not be verified" in addition to any overdue banner. Overdue is computed in-app (banner on dashboard and Backup screen) and works even when notification permission is denied.
Notifications: one local, **approximate** one-shot notification (around 10:00 local on the due day) via `ReminderScheduler.reconcile()`; if already overdue, one nudge the next day around 10:00; no repeating triggers, no exact alarms. Permission requested only when the user enables a reminder (Android 13+ `POST_NOTIFICATIONS`); denied ⇒ explain that only the in-app banner will appear. OS may delay or drop notifications (battery optimization, OEM task killers); documented limitation. Reconcile on launch, interval change, every export attempt that reached the destination (verified or not — the schedule only moves when verification succeeded), restore, boot-completed handling by the notification library. Scheduled notification IDs are device-only and never exported.

## 9. UI copy rules
- **Never** write "your backup is safe/available/up to date". Allowed: "Last backup saved: {date}." and "Last verified: {date} (file: {name}). This only means that file could be read at that time; it may have been moved or deleted since." If never verified: "Not verified."
- Reminder/overdue text counts from the last **verified** backup: "Your last verified backup was {date}." or, if none, "You have not verified a backup yet." If the latest export failed verification: "Last export could not be verified. Create the backup again."
- Passphrase warning (create screens): "If you lose this passphrase, this backup cannot be recovered. No one can reset it, including the developers."
- Offline guidance (destination step): "Choose a location on this device or on a drive you control. This app never uploads backups. Cloud-synced folders may upload the file through another app."
- Auth failure: "Wrong passphrase, or the file was modified or damaged."
- Newer version: "This backup was made by a newer version of the app. Update the app and try again."
- Destructive confirmation: "Restoring replaces ALL current data on this device with the data in this backup. This cannot be undone unless you back up your current data first."
- Android system backup note in Settings: "Android cloud backup is turned off for this app. Make your own backups."
- Reminders: "Reminders are local notifications. Android may delay them."
- Blocked/DbGate texts live in DESIGN.md §9.

## 10. Responsibility matrix
| Concern | A | B | IO |
|---|---|---|---|
| Archive format, serialization, crypto, KDF calibration | ✔ | | approve |
| Staging restore, journal, recovery, storage estimator, upcasters | ✔ | | approve |
| Screens, passphrase UX, warnings, progress, copy | | ✔ | copy review |
| Document picker/SAF gateway, cache files | | ✔ | |
| Reminder preferences UI, `ReminderScheduler`, permission flow | | ✔ | |
| `DeviceStatus` persistence | ✔ | | |
| Contracts C-9…C-11, CryptoPort selection | | | ✔ |
B must never implement serialization or cryptography; A must never implement screens.

## 11. Failure matrix (summary)
| Event | Result |
|---|---|
| Wrong passphrase / tampered / reordered chunk | `AUTH_FAILED`, nothing written |
| Truncated file | `TRUNCATED`, nothing written |
| Oversized KDF params / lines / counts | rejected before work |
| Storage insufficient | `INSUFFICIENT_STORAGE`, nothing written |
| App killed during export | `.partial` in cache removed at next launch; timestamps unchanged |
| App killed during staging | staging removed at next launch; live intact |
| App killed during activation | recovery per §6; user data = old data or confirmed new data, never a mix |
| Crypto library unavailable | `CRYPTO_UNAVAILABLE`; backup/restore disabled, app otherwise usable |
| SQLCipher unavailable | `DB_ENCRYPTION_UNAVAILABLE`; app blocked (fail closed) |
Test coverage: [TESTING.md §5](TESTING.md#5-backup-test-matrix).

## 12. New-device restore
Install app (dev build/APK) → first launch creates empty encrypted DB with a fresh device DB key → Settings → Restore → pick `.notelybak` → follow §4. Empty live data ⇒ simple confirmation. Device-specific security (app lock, biometrics, notification permission) is set up fresh on the new device.

# ARCHITECTURE.md

> Owner: A (IO); B reviews · Updated: 2026-12-24 · Decisions: [DECISIONS.md](DECISIONS.md)

## 1. Principles
Feature-based modules · strict layer boundaries · one source of truth per concern (time, IDs, schema, preferences) · fail closed on security · no speculative abstraction · pure, testable business logic · offline by construction.

## 2. Layers (dependency direction ↓ only)
```
src/app (routes, B)            thin: render feature screens
   ↓
features/*/ui (B)              screens, components, Zustand stores, hooks
   ↓ (calls interfaces from src/core/contracts only)
features/*/data (A)            services/engines + repositories (implement contracts)
   ↓
core/db (A)  core/time  core/ids  core/result  core/preferences  core/logger
   ↓
expo-sqlite (SQLCipher) · native platform
```
Rules: UI never imports `core/db` or `features/*/data` internals — only `core/contracts` types and the service instances injected through a composition root (`src/core/db/compose.ts`, A, exports ready-made services). `features/*/data` never imports React or UI. `core/*` never imports `features/*`. Features do not import each other's internals; cross-feature reads go through contracts (e.g. dashboard uses `TaskService`, `HabitService`, `PlannerService`). Enforced by lint (`no-restricted-imports` or an approved boundaries plugin, decided in P1-01).

## 3. Repository tree (owners in brackets; final)
```
/
├─ README.md BRAIN.md AGENTS.md TASKS.md CHANGELOG.md        [IO]
├─ docs/                                                      [IO; see COLLABORATION §3]
├─ .github/                                                   [IO]
├─ android-config/            backup rules XML, config plugin [A]
├─ assets/                    icons, splash (no network assets)[B]
├─ modules/                   local native modules: notely-sodium, notely-secure-window [A]
├─ scripts/                   verify, manifest audit, native-config check [IO]
├─ tests/fixtures/backup/     fixture archives per schemaVersion [A]
├─ app.config.ts  package.json  package-lock.json  tsconfig.json  eslint/prettier/jest config  [IO]
└─ src/
   ├─ app/                    Expo Router routes (thin)        [B]
   ├─ design-system/          tokens, base components          [B]
   ├─ core/
   │  ├─ contracts/           shared interfaces + Zod schemas  [IO]
   │  ├─ db/                  client, DbGate, schema/, migrations/, backup registry, compose.ts [A]
   │  ├─ time/                Clock, TimeService, week math    [A]
   │  ├─ ids/                 newId(), Id type                 [A]
   │  ├─ result/              Result<T,E>, error codes         [A]
   │  ├─ preferences/         PreferenceRegistry impl          [A]
   │  ├─ streaks/             streak calculation               [A]
   │  ├─ services/            React access to the composed services [B]
   │  └─ logger/              code-only logger                 [A]
   ├─ testing/                app harness for screen tests     [B]
   └─ features/
      ├─ tasks/     data/ [A]   ui/ [B]
      ├─ habits/    data/ [A]   ui/ [B]
      ├─ notes/     data/ [A]   ui/ [B]      (persistence A, experience B)
      ├─ planner/   data/ [A]   ui/ [B]
      ├─ stats/     data/ [A]   ui/ [B]
      ├─ dashboard/ ui/   [B]
      ├─ settings/  ui/   [B]
      └─ backup/    engine/ [A]  platform/ [B]  ui/ [B]
```
Tests are colocated in `__tests__/` and follow the owner of the folder. No `shared/` or `utils/` dumping ground: a helper lives in the lowest module that needs it; if two features need it, IO decides where it goes. Privacy features (app lock, locked notes) have **no folders** until implemented (ADR-018).
`backup/engine` = format, crypto adapter, streaming, serializers, staging restore, journal, upcasters. `backup/platform` = `BackupFileGateway` implementation (document picker / SAF), `ReminderScheduler` (notifications). `backup/ui` = screens and flows.

## 4. Startup sequence (one place, ordered)
1. `RestoreRecovery.run()` (A) — inspects restore journal, rolls back/cleans per [BACKUP_RESTORE.md §6](BACKUP_RESTORE.md#6-interruption-recovery) **before** the DB opens.
2. `DbGate.open()` (A) — SQLCipher verification, key, PRAGMAs ([SECURITY.md §6](SECURITY.md#6-database-encryption-and-key-lifecycle)). Failure ⇒ blocking error screen (B renders the `DbGateState`), no data access.
3. Migrations (forward-only) then post-restore health check if a restore is pending confirmation.
4. Compose services, load portable preferences, reconcile reminders (`ReminderScheduler.reconcile()`).
5. Render navigation.

## 5. Time (single source of truth)
`core/time` exposes `Clock`, `TimeService`: `now(): EpochMs`, `today(): LocalDate`, `toLocalDate(EpochMs): LocalDate`, `startOfWeek(date, weekStart)`, `weekDates`, `isScheduled(weekdayMask, date)`, `recurrenceOccurs(rule, date)`, `addDays`. Calendar math operates on `LocalDate` components (DST-safe), never on elapsed milliseconds. All services receive `TimeService` by injection; tests use a fake clock. Habit completion is `habit_checkins`; planner completion is `planner_completions`; task completion is `tasks.completed_at/completed_date`. See [SCHEMA.md §4](SCHEMA.md#4-derived-rules).

## 6. Data flow examples
- **Check in a habit:** UI tap → store action → `HabitService.setCheckin(habitId, today, true)` → repository inserts `habit_checkins` row (PK prevents duplicates) → returns `Result` → store refreshes dashboard selectors.
- **Create backup:** UI collects passphrase → `BackupService.createBackup` (A) reads exported tables in registry order, streams NDJSON through secretstream into `cache/backup/*.notelybak.partial`, renames → UI calls `BackupFileGateway.copyToDestination` (B) → UI calls `BackupService.verifyBackup` on the copied file → on success `DeviceStatus.recordExport/recordVerified` → `ReminderScheduler.reconcile()`.
- **Restore:** see [BACKUP_RESTORE.md §4](BACKUP_RESTORE.md#4-restore-flow).

## 7. State management
Zustand stores live in `features/*/ui/store` (B), hold UI state and cached query results only; persistence truth is the database. No store writes to storage directly.

## 8. Errors and logging
Services return `Result<T, AppError>` (no thrown errors across contracts). `AppError.code` is a stable string union. Logger records codes and non-sensitive metrics only; production build strips debug logs. No user content in logs ([SECURITY.md §7](SECURITY.md#7-logs-clipboard-screenshots-exports)).

## 9. Performance/battery rules
No polling or background tasks except OS-scheduled local notifications; queries are indexed ([DATABASE.md](DATABASE.md)); lists are virtualized; large operations (backup/restore) run chunked with progress and cancellation; no animation libraries beyond what the platform offers without approval.

## 10. Extensibility seams (no code until needed)
`CryptoPort` (swap library via ADR) · `NoteRepository.search` (FTS) · `BackupFileGateway` (other platforms) · upcasters (schema evolution) · `PreferenceRegistry` (new settings) · registry-driven serializers (new tables).

# API-CONTRACTS.md — Service interfaces and UI-to-service contracts

> **Contract revision: 1 (draft, amended 2026-12-16; frozen at P0-10)** · Owner: A (IO) · Implementations: Dev A unless noted · Consumers: Dev B · Updated: 2026-12-16
> The TypeScript in `src/core/contracts/` must match this file exactly. Changes require a `contract/` PR approved by the other developer (Dev B for A/IO-authored changes, Dev A/IO for B-authored changes); bump the revision and note it in CHANGELOG.md. Types referenced (`Id`, `LocalDate`, `EpochMs`, entities) are defined in [SCHEMA.md](SCHEMA.md).

<a id="c-1"></a>
## C-1 Conventions
```ts
type Result<T, E = AppError> = { ok: true; value: T } | { ok: false; error: E };
interface AppError { code: AppErrorCode | BackupErrorCode; /* codes: SCHEMA.md §6 and C-9 */ message: string /* safe, no user data */; cause?: unknown }
type Unsubscribe = () => void;
interface Progress { phase: string; done: number; total: number | null }  // total null = unknown
interface CancelToken { readonly cancelled: boolean }
```
All service methods are `async`, return `Result`, never throw across the boundary, validate input with Zod, and perform writes atomically. UI never receives raw DB rows.

<a id="c-2"></a>
## C-2 TimeService (A)
```ts
interface TimeService {
  now(): EpochMs;                       today(): LocalDate;
  toLocalDate(t: EpochMs): LocalDate;   addDays(d: LocalDate, n: number): LocalDate;
  startOfWeek(d: LocalDate, start: 'mon'|'sun'|'sat'): LocalDate;
  weekDates(d: LocalDate, start: 'mon'|'sun'|'sat'): LocalDate[];   // 7 dates
  isScheduled(mask: WeekdayMask, d: LocalDate): boolean;
  occursOn(rule: PlannerRecurrence, d: LocalDate): boolean;
}
```

<a id="c-3"></a>
## C-3 TaskService (A)
```ts
interface TaskInput { title: string; details?: string | null; priority?: Priority; dueDate?: LocalDate | null }
interface TaskService {
  create(i: TaskInput): Promise<Result<Task>>;
  update(id: Id, patch: Partial<TaskInput>): Promise<Result<Task>>;
  setCompleted(id: Id, completed: boolean): Promise<Result<Task>>;   // sets/clears completedAt + completedDate (today)
  delete(id: Id): Promise<Result<void>>;
  get(id: Id): Promise<Result<Task>>;
  list(f?: { completed?: boolean; dueOn?: LocalDate; dueBefore?: LocalDate; priority?: Priority }): Promise<Result<Task[]>>;
  // PD-1: dueToday = dueDate === today (open or completed); overdue = dueDate < today AND not completed. Undated tasks are never returned.
  listToday(): Promise<Result<{ dueToday: Task[]; overdue: Task[] }>>;
}
```

<a id="c-4"></a>
## C-4 HabitService (A)
```ts
interface HabitInput { name: string; description?: string | null; weekdays: WeekdayMask; startDate?: LocalDate }
interface HabitDay { habit: Habit; scheduled: boolean; checked: boolean; archived: boolean /* on this date */; currentStreak: number }
interface HabitService {
  create(i: HabitInput): Promise<Result<Habit>>;
  update(id: Id, patch: { name?: string; description?: string | null }): Promise<Result<Habit>>;
  changeSchedule(id: Id, weekdays: WeekdayMask, effectiveFrom: LocalDate): Promise<Result<void>>; // never rewrites earlier versions
  setArchived(id: Id, archived: boolean): Promise<Result<Habit>>;                 // bringing back keeps the finished period
  deleteWithHistory(id: Id): Promise<Result<void>>;
  setCheckin(id: Id, date: LocalDate, checked: boolean): Promise<Result<void>>;   // idempotent
  listForDate(date: LocalDate, opts?: { includeArchived?: boolean }): Promise<Result<HabitDay[]>>;
  getHistory(id: Id, range: { from: LocalDate; to: LocalDate }): Promise<Result<{ date: LocalDate; scheduled: boolean; checked: boolean; archived: boolean }[]>>;
}
```

<a id="c-5"></a>
## C-5 Notes: NoteRepository, FolderRepository, TagRepository (A persists; B owns the experience)
```ts
interface NoteInput { title?: string; body?: string; folderId?: Id | null; tagIds?: Id[] }
interface NoteQuery { folderId?: Id | null | 'any'; tagId?: Id; archived?: boolean; text?: string; limit?: number; offset?: number }
type NoteSummary = Omit<Note, 'body'> & { preview: string /* first 200 chars */ };
interface NoteRepository {
  create(i: NoteInput): Promise<Result<Note>>;
  update(id: Id, patch: NoteInput): Promise<Result<Note>>;
  get(id: Id): Promise<Result<Note>>;
  list(q: NoteQuery): Promise<Result<NoteSummary[]>>;  // NoteSummary = Note without body + 200-char preview
  search(text: string, opts?: { limit?: number }): Promise<Result<NoteSummary[]>>;  // active matches first, then archived ones (PD-3)
  setPinned(id: Id, pinned: boolean): Promise<Result<void>>;
  setArchived(id: Id, archived: boolean): Promise<Result<void>>;
  delete(id: Id): Promise<Result<void>>;
}
interface FolderRepository { create(name: string): Promise<Result<Folder>>; rename(id: Id, name: string): Promise<Result<Folder>>;
  delete(id: Id): Promise<Result<void>>; list(): Promise<Result<Folder[]>> }
interface TagRepository { create(name: string): Promise<Result<Tag>>; rename(id: Id, name: string): Promise<Result<Tag>>;
  delete(id: Id): Promise<Result<void>>; list(): Promise<Result<Tag[]>> }
```
Dev B must not duplicate storage (no AsyncStorage/files for notes).

<a id="c-5a"></a>
## C-5a AttachmentService & NoteAttachmentGateway (Rich Notes & Attachments)
```ts
interface AttachmentService {
  importPickedFile(input: ImportAttachmentInput): Promise<Result<ImportedAttachmentResult>>;
  listForNote(noteId: Id): Promise<Result<NoteAttachment[]>>;
  readImageDataUri(attachmentId: Id): Promise<Result<string>>;
  openPdf(attachmentId: Id): Promise<Result<void>>;
  removeFromNote(noteId: Id, attachmentId: Id, nextBody: string): Promise<Result<Note>>;
  sweepOrphans(): Promise<Result<{ removedFiles: number }>>;
}
interface NoteAttachmentGateway {
  pickImage(): Promise<Result<PickedAttachmentFile, FileGatewayError>>;
  pickPdf(): Promise<Result<PickedAttachmentFile, FileGatewayError>>;
  deletePickedCacheFile(cachePath: string): Promise<void>;
}
```
Full contract types live in `src/core/contracts/services.ts` and `src/core/contracts/note-content.ts`.

<a id="c-6"></a>
## C-6 PlannerService (A)
```ts
interface PlannerItemInput { kind: PlannerKind; title: string; details?: string | null; startMinute?: number | null;
  durationMinutes?: number | null; recurrence: PlannerRecurrence }
interface PlannerOccurrence { item: PlannerItem; date: LocalDate; completed: boolean }
interface PlannerService {
  create(i: PlannerItemInput): Promise<Result<PlannerItem>>;
  update(id: Id, patch: Partial<PlannerItemInput>): Promise<Result<PlannerItem>>;
  endRecurrence(id: Id, endDate: LocalDate): Promise<Result<void>>;
  delete(id: Id): Promise<Result<void>>;
  skipOccurrence(id: Id, date: LocalDate, skipped: boolean): Promise<Result<void>>;
  setOccurrenceCompleted(id: Id, date: LocalDate, completed: boolean): Promise<Result<void>>;
  getRange(from: LocalDate, to: LocalDate): Promise<Result<PlannerOccurrence[]>>;   // sorted by date, startMinute
}
```

<a id="c-7"></a>
## C-7 StatsService (A)
```ts
type Bucket = { start: LocalDate; end: LocalDate };
interface StatsService {
  dailyCompletion(range: { from: LocalDate; to: LocalDate }): Promise<Result<{ date: LocalDate; tasks: number; planner: number; habits: number }[]>>;
  habitConsistency(range: { from: LocalDate; to: LocalDate }, by: 'week' | 'month', habitId?: Id): Promise<Result<{ bucket: Bucket; scheduled: number; done: number; ratio: number | null }[]>>;
  habitStreaks(): Promise<Result<{ habitId: Id; current: number; longest: number }[]>>;
  weeklyProgress(weekOf: LocalDate): Promise<Result<{ scheduled: number; done: number; ratio: number | null }>>; // dashboard
}
```

<a id="c-8"></a>
## C-8 Preferences and device status (A implements; keys owned by IO)
```ts
interface PreferenceStore {
  get<K extends PreferenceKey>(k: K): Promise<Result<PreferenceValue<K>>>;
  set<K extends PreferenceKey>(k: K, v: PreferenceValue<K>): Promise<Result<void>>;
  subscribe(k: PreferenceKey, cb: () => void): Unsubscribe;
}
interface DeviceStatus {           // backed by device_state; never exported
  getBackupStatus(): Promise<Result<{ lastExportAt: EpochMs | null; lastVerifiedAt: EpochMs | null; lastVerifiedFileName: string | null; firstRunAt: EpochMs; lastRestoreAt: EpochMs | null }>>;
  recordExport(at: EpochMs): Promise<Result<void>>;      // copy to destination succeeded; reporting only, NOT a reminder reference
  recordVerified(at: EpochMs, fileName: string | null): Promise<Result<void>>;  // ONLY after read-back verification of the file just exported; the reminder reference (PD-2)
}
```
`PreferenceKey` / `PreferenceValue<K>` are derived from the registry in `src/core/contracts/preferences.ts` ([SCHEMA.md §3](SCHEMA.md#3-preferences-registry-in-srccorecontractspreferencests-owner-io)). `PreferenceStore.set` rejects unregistered keys; portable keys persist in `preferences`, device-only keys in `device_state`.

<a id="c-9"></a>
## C-9 BackupService (A) and CryptoPort (A, internal)
```ts
type BackupErrorCode =
  | 'FILE_UNREADABLE' | 'NOT_A_BACKUP' | 'UNSUPPORTED_FORMAT_VERSION' | 'SCHEMA_NEWER_THAN_APP'
  | 'KDF_PARAMS_OUT_OF_BOUNDS' | 'KDF_RESOURCE_FAILURE' | 'AUTH_FAILED' /* wrong passphrase OR modified file */
  | 'TRUNCATED' | 'MALFORMED_RECORD' | 'COUNT_MISMATCH' | 'INTEGRITY_CHECK_FAILED'
  | 'INSUFFICIENT_STORAGE' | 'CRYPTO_UNAVAILABLE' | 'DB_ENCRYPTION_UNAVAILABLE' | 'PASSPHRASE_TOO_SHORT'
  | 'RESTORE_ACTIVATION_FAILED' | 'RESTORE_ROLLED_BACK' | 'CANCELLED';

interface BackupSummary { createdAt: EpochMs; appVersion: string; schemaVersion: number; formatVersion: number;
  rowCounts: Record<string, number>; payloadBytes: number; attachmentCount?: number; attachmentBytes?: number }
interface CreatedBackup { cachePath: string; suggestedFileName: string; sizeBytes: number; summary: BackupSummary }
interface StagedRestore { planId: string; summary: BackupSummary; willDelete: Record<string, number> /*current rows*/;
  willRestore: Record<string, number>; storage: StorageEstimate; liveDataIsEmpty: boolean }
interface StorageEstimate { requiredBytes: number; availableBytes: number; sufficient: boolean }

interface BackupService {
  validatePassphrase(p: string): Result<void>;                                   // length>=12, NFKC
  createBackup(a: { passphrase: string; onProgress?: (p: Progress) => void; cancel?: CancelToken }): Promise<Result<CreatedBackup>>;
  inspect(a: { cachePath: string }): Promise<Result<{ formatVersion: number; schemaVersion: number; createdAt: EpochMs; appVersion: string; untrusted: true }>>;
  verify(a: { cachePath: string; passphrase: string; onProgress?: (p: Progress) => void }): Promise<Result<BackupSummary>>;  // authenticates + decrypts fully, writes nothing
  estimateRestoreStorage(a: { cachePath: string; includeRecoveryBackup: boolean }): Promise<Result<StorageEstimate>>;
  stageRestore(a: { cachePath: string; passphrase: string; onProgress?: (p: Progress) => void; cancel?: CancelToken }): Promise<Result<StagedRestore>>;
  activateRestore(a: { planId: string }): Promise<Result<{ restoredAt: EpochMs }>>;   // rename-swap + health check; rolls back on failure
  discardStaged(a: { planId: string }): Promise<Result<void>>;
  discardCacheFiles(): Promise<Result<void>>;
}
```
`CryptoPort` (not visible to B): `randomBytes(n)`, `deriveKey(passphraseUtf8, salt, opslimit, memlimit)`, `streamInitPush(key) → {state, header}`, `streamPush(state, chunk, ad, final)`, `streamInitPull(key, header)`, `streamPull(state, ciphertext, ad) → {chunk, tag}`, `wipe(buf)`. Implemented over the approved library only after S-1 ([ADR-003](DECISIONS.md#adr-003)). Passphrase handling limits (JS strings are immutable and cannot be zeroed) are documented in SECURITY.md.
**Recovery backup:** UI calls `createBackup` again (same service) before `activateRestore`, with a passphrase chosen by the user, and saves it through `BackupFileGateway`.

<a id="c-10"></a>
## C-10 BackupFileGateway (interface: IO; implementation: Dev B in `backup/platform`)
```ts
interface FileGatewayError { code: FileError; message: string }   // safe text only
interface DestinationHandle { displayName: string; opaqueUri: string }     // opaque to A
type FileError = 'USER_CANCELLED' | 'PERMISSION_DENIED' | 'WRITE_FAILED' | 'READ_FAILED' | 'DESTINATION_UNAVAILABLE' | 'SIZE_MISMATCH' | 'FILE_TOO_LARGE';
interface BackupFileGateway {
  chooseDestination(suggestedName: string): Promise<Result<DestinationHandle, FileGatewayError>>;   // system document picker; local destination guidance shown by UI
  copyCacheFileToDestination(cachePath: string, dest: DestinationHandle): Promise<Result<{ bytesWritten: number }, FileGatewayError>>;  // verifies size; deletes partial on failure
  chooseSourceFile(): Promise<Result<{ cachePath: string; displayName: string; sizeBytes: number }, FileGatewayError>>;  // copies selected file into app cache
  readBackFromDestination(dest: DestinationHandle): Promise<Result<{ cachePath: string }, FileGatewayError>>;  // for post-export verification
  deleteCacheFile(cachePath: string): Promise<Result<void, FileGatewayError>>;
}
```
Gateway moves bytes only. It never parses, encrypts, or inspects archive content, and never uploads.

<a id="c-11"></a>
## C-11 ReminderScheduler (Dev B, `backup/platform`)
```ts
type ReminderConfig = PreferenceValue<'backup.reminder'>;
interface BackupReminderState { configured: ReminderConfig; permission: 'unknown'|'granted'|'denied'; overdue: boolean; nextDueAt: EpochMs | null; reason?: 'never_verified' | 'interval_elapsed';
  unverifiedExport: boolean /* lastExportAt exists and is newer than lastVerifiedAt (or lastVerifiedAt is null): UI shows "last export not verified" */ }
interface ReminderScheduler {
  requestPermission(): Promise<Result<'granted'|'denied'>>;
  reconcile(): Promise<Result<BackupReminderState>>;     // cancels stale, schedules one approximate local notification from (lastVerifiedAt ?? firstRunAt) + interval
  getState(): Promise<Result<BackupReminderState>>;      // base = lastVerifiedAt ?? firstRunAt; pure computation for the in-app overdue banner (works with permission denied)
  cancelAll(): Promise<Result<void>>;
}
```
Called on launch, on interval change, after `DeviceStatus.recordExport`, after restore. No remote push, no push tokens.

<a id="c-12"></a>
## C-12 DbGate (A)
```ts
type DbGateState =
  | { status: 'ready' }
  | { status: 'blocked'; reason: 'ENCRYPTION_UNAVAILABLE' | 'PLAINTEXT_DB_REFUSED' | 'KEY_MISSING' | 'MIGRATION_FAILED' | 'RESTORE_RECOVERY_FAILED' | 'UNKNOWN'; canRestoreFromBackup: boolean; canEraseAndStartFresh: boolean };
interface DbGate { open(): Promise<DbGateState>; eraseAllData(a: { confirmed: true }): Promise<Result<void>> }
```
B renders blocked states with fixed copy from DESIGN.md/BACKUP_RESTORE.md; it never opens the database.

<a id="c-13"></a>
## C-13 Contract change process
1. Open `contract_change` issue → 2. `contract/<name>` branch by IO (or delegated author) → 3. both developers comment → 4. IO merges, bumps revision → 5. implementers update code and tests in follow-up PRs. Parallel work starts only after the contract is merged.

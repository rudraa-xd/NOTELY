import type {
  Folder,
  Habit,
  Note,
  NoteAttachment,
  PlannerItem,
  PlannerKind,
  PlannerRecurrence,
  Tag,
  Task,
} from './entities';
import type { PreferenceKey, PreferenceValue } from './preferences';
import type { EpochMs, Id, LocalDate, Priority, WeekdayMask, WeekStart } from './primitives';
import type { CancelToken, Progress, Result, Unsubscribe } from './result';

// C-2
export interface TimeService {
  now(): EpochMs;
  today(): LocalDate;
  toLocalDate(t: EpochMs): LocalDate;
  addDays(d: LocalDate, n: number): LocalDate;
  startOfWeek(d: LocalDate, start: WeekStart): LocalDate;
  weekDates(d: LocalDate, start: WeekStart): LocalDate[];
  isScheduled(mask: WeekdayMask, d: LocalDate): boolean;
  occursOn(rule: PlannerRecurrence, d: LocalDate): boolean;
}

// C-3
export interface TaskInput {
  title: string;
  details?: string | null;
  priority?: Priority;
  dueDate?: LocalDate | null;
}
export interface TaskService {
  create(i: TaskInput): Promise<Result<Task>>;
  update(id: Id, patch: Partial<TaskInput>): Promise<Result<Task>>;
  setCompleted(id: Id, completed: boolean): Promise<Result<Task>>;
  delete(id: Id): Promise<Result<void>>;
  get(id: Id): Promise<Result<Task>>;
  list(f?: {
    completed?: boolean;
    dueOn?: LocalDate;
    dueBefore?: LocalDate;
    priority?: Priority;
  }): Promise<Result<Task[]>>;
  /** PD-1: undated tasks are never returned. */
  listToday(): Promise<Result<{ dueToday: Task[]; overdue: Task[] }>>;
}

// C-4
export interface HabitInput {
  name: string;
  description?: string | null;
  weekdays: WeekdayMask;
  startDate?: LocalDate;
}
export interface HabitDay {
  habit: Habit;
  scheduled: boolean;
  checked: boolean;
  /** The habit is or was archived on this date. */
  archived: boolean;
  currentStreak: number;
}
export interface HabitService {
  create(i: HabitInput): Promise<Result<Habit>>;
  update(id: Id, patch: { name?: string; description?: string | null }): Promise<Result<Habit>>;
  /** Never rewrites earlier versions. */
  changeSchedule(id: Id, weekdays: WeekdayMask, effectiveFrom: LocalDate): Promise<Result<void>>;
  setArchived(id: Id, archived: boolean): Promise<Result<Habit>>;
  deleteWithHistory(id: Id): Promise<Result<void>>;
  setCheckin(id: Id, date: LocalDate, checked: boolean): Promise<Result<void>>;
  listForDate(date: LocalDate, opts?: { includeArchived?: boolean }): Promise<Result<HabitDay[]>>;
  getHistory(
    id: Id,
    range: { from: LocalDate; to: LocalDate },
  ): Promise<Result<{ date: LocalDate; scheduled: boolean; checked: boolean; archived: boolean }[]>>;
}

// C-5
export interface NoteInput {
  title?: string;
  body?: string;
  folderId?: Id | null;
  tagIds?: Id[];
}
export interface NoteQuery {
  folderId?: Id | null | 'any';
  tagId?: Id;
  archived?: boolean;
  text?: string;
  limit?: number;
  offset?: number;
}
export type NoteSummary = Omit<Note, 'body'> & { preview: string };
export interface NoteRepository {
  create(i: NoteInput): Promise<Result<Note>>;
  update(id: Id, patch: NoteInput): Promise<Result<Note>>;
  get(id: Id): Promise<Result<Note>>;
  list(q: NoteQuery): Promise<Result<NoteSummary[]>>;
  search(text: string, opts?: { limit?: number }): Promise<Result<NoteSummary[]>>;
  setPinned(id: Id, pinned: boolean): Promise<Result<void>>;
  setArchived(id: Id, archived: boolean): Promise<Result<void>>;
  delete(id: Id): Promise<Result<void>>;
}
export interface FolderRepository {
  create(name: string): Promise<Result<Folder>>;
  rename(id: Id, name: string): Promise<Result<Folder>>;
  delete(id: Id): Promise<Result<void>>;
  list(): Promise<Result<Folder[]>>;
}
export interface TagRepository {
  create(name: string): Promise<Result<Tag>>;
  rename(id: Id, name: string): Promise<Result<Tag>>;
  delete(id: Id): Promise<Result<void>>;
  list(): Promise<Result<Tag[]>>;
}

// C-5a Rich Notes & Attachments
export interface ImportAttachmentInput {
  noteId: Id | null;
  draft?: {
    title?: string;
    bodyBefore: string;
    bodyAfter: string;
    folderId?: Id | null;
    tagIds?: Id[];
  };
  sourcePath: string;
  suggestedFileName: string;
  declaredMimeType?: string | null;
  onProgress?: (p: Progress) => void;
  cancel?: CancelToken;
}
export interface ImportedAttachmentResult {
  note: Note;
  attachment: NoteAttachment;
  token: string;
}
export interface AttachmentService {
  importPickedFile(input: ImportAttachmentInput): Promise<Result<ImportedAttachmentResult>>;
  listForNote(noteId: Id): Promise<Result<NoteAttachment[]>>;
  readImageDataUri(attachmentId: Id): Promise<Result<string>>;
  openPdf(attachmentId: Id): Promise<Result<void>>;
  removeFromNote(noteId: Id, attachmentId: Id, nextBody: string): Promise<Result<Note>>;
  sweepOrphans(): Promise<Result<{ removedFiles: number }>>;
}
export interface PickedAttachmentFile {
  cachePath: string;
  displayName: string;
  mimeType: string | null;
  byteSize: number;
}
export interface NoteAttachmentGateway {
  pickImage(): Promise<Result<PickedAttachmentFile, FileGatewayError>>;
  pickPdf(): Promise<Result<PickedAttachmentFile, FileGatewayError>>;
  deletePickedCacheFile(cachePath: string): Promise<void>;
}

// C-6
export interface PlannerItemInput {
  kind: PlannerKind;
  title: string;
  details?: string | null;
  startMinute?: number | null;
  durationMinutes?: number | null;
  recurrence: PlannerRecurrence;
}
export interface PlannerOccurrence {
  item: PlannerItem;
  date: LocalDate;
  completed: boolean;
}
export interface PlannerService {
  create(i: PlannerItemInput): Promise<Result<PlannerItem>>;
  update(id: Id, patch: Partial<PlannerItemInput>): Promise<Result<PlannerItem>>;
  endRecurrence(id: Id, endDate: LocalDate): Promise<Result<void>>;
  delete(id: Id): Promise<Result<void>>;
  skipOccurrence(id: Id, date: LocalDate, skipped: boolean): Promise<Result<void>>;
  setOccurrenceCompleted(id: Id, date: LocalDate, completed: boolean): Promise<Result<void>>;
  getRange(from: LocalDate, to: LocalDate): Promise<Result<PlannerOccurrence[]>>;
}

// C-7
export type Bucket = { start: LocalDate; end: LocalDate };
export interface Consistency {
  scheduled: number;
  done: number;
  ratio: number | null;
}
export interface StatsService {
  dailyCompletion(range: {
    from: LocalDate;
    to: LocalDate;
  }): Promise<Result<{ date: LocalDate; tasks: number; planner: number; habits: number }[]>>;
  habitConsistency(
    range: { from: LocalDate; to: LocalDate },
    by: 'week' | 'month',
    habitId?: Id,
  ): Promise<Result<({ bucket: Bucket } & Consistency)[]>>;
  habitStreaks(): Promise<Result<{ habitId: Id; current: number; longest: number }[]>>;
  weeklyProgress(weekOf: LocalDate): Promise<Result<Consistency>>;
}

// C-8
export interface PreferenceStore {
  get<K extends PreferenceKey>(k: K): Promise<Result<PreferenceValue<K>>>;
  set<K extends PreferenceKey>(k: K, v: PreferenceValue<K>): Promise<Result<void>>;
  subscribe(k: PreferenceKey, cb: () => void): Unsubscribe;
}
export interface BackupStatus {
  lastExportAt: EpochMs | null;
  lastVerifiedAt: EpochMs | null;
  lastVerifiedFileName: string | null;
  firstRunAt: EpochMs;
  lastRestoreAt: EpochMs | null;
}
export interface DeviceStatus {
  getBackupStatus(): Promise<Result<BackupStatus>>;
  recordExport(at: EpochMs): Promise<Result<void>>;
  recordVerified(at: EpochMs, fileName: string | null): Promise<Result<void>>;
}

// C-9
export interface BackupSummary {
  createdAt: EpochMs;
  appVersion: string;
  schemaVersion: number;
  formatVersion: number;
  rowCounts: Record<string, number>;
  payloadBytes: number;
  attachmentCount?: number;
  attachmentBytes?: number;
}
export interface CreatedBackup {
  cachePath: string;
  suggestedFileName: string;
  sizeBytes: number;
  summary: BackupSummary;
}
export interface StorageEstimate {
  requiredBytes: number;
  availableBytes: number;
  sufficient: boolean;
}
export interface StagedRestore {
  planId: string;
  summary: BackupSummary;
  willDelete: Record<string, number>;
  willRestore: Record<string, number>;
  storage: StorageEstimate;
  liveDataIsEmpty: boolean;
}
export interface BackupInspection {
  formatVersion: number;
  schemaVersion: number;
  createdAt: EpochMs;
  appVersion: string;
  untrusted: true;
}
export interface BackupService {
  validatePassphrase(p: string): Result<void>;
  createBackup(a: {
    passphrase: string;
    onProgress?: (p: Progress) => void;
    cancel?: CancelToken;
  }): Promise<Result<CreatedBackup>>;
  inspect(a: { cachePath: string }): Promise<Result<BackupInspection>>;
  verify(a: {
    cachePath: string;
    passphrase: string;
    onProgress?: (p: Progress) => void;
  }): Promise<Result<BackupSummary>>;
  estimateRestoreStorage(a: {
    cachePath: string;
    includeRecoveryBackup: boolean;
  }): Promise<Result<StorageEstimate>>;
  stageRestore(a: {
    cachePath: string;
    passphrase: string;
    onProgress?: (p: Progress) => void;
    cancel?: CancelToken;
  }): Promise<Result<StagedRestore>>;
  activateRestore(a: { planId: string }): Promise<Result<{ restoredAt: EpochMs }>>;
  discardStaged(a: { planId: string }): Promise<Result<void>>;
  discardCacheFiles(): Promise<Result<void>>;
}

// C-10
export type FileError =
  | 'USER_CANCELLED'
  | 'PERMISSION_DENIED'
  | 'WRITE_FAILED'
  | 'READ_FAILED'
  | 'DESTINATION_UNAVAILABLE'
  | 'SIZE_MISMATCH'
  | 'FILE_TOO_LARGE';
export interface FileGatewayError {
  code: FileError;
  message: string;
}
export interface DestinationHandle {
  displayName: string;
  opaqueUri: string;
}
export interface BackupFileGateway {
  chooseDestination(suggestedName: string): Promise<Result<DestinationHandle, FileGatewayError>>;
  copyCacheFileToDestination(
    cachePath: string,
    dest: DestinationHandle,
  ): Promise<Result<{ bytesWritten: number }, FileGatewayError>>;
  chooseSourceFile(): Promise<
    Result<{ cachePath: string; displayName: string; sizeBytes: number }, FileGatewayError>
  >;
  readBackFromDestination(dest: DestinationHandle): Promise<Result<{ cachePath: string }, FileGatewayError>>;
  deleteCacheFile(cachePath: string): Promise<Result<void, FileGatewayError>>;
}

// C-11
export type ReminderConfig = PreferenceValue<'backup.reminder'>;
export interface BackupReminderState {
  configured: ReminderConfig;
  permission: 'unknown' | 'granted' | 'denied';
  overdue: boolean;
  nextDueAt: EpochMs | null;
  reason?: 'never_verified' | 'interval_elapsed';
  unverifiedExport: boolean;
}
export interface ReminderScheduler {
  requestPermission(): Promise<Result<'granted' | 'denied'>>;
  reconcile(): Promise<Result<BackupReminderState>>;
  getState(): Promise<Result<BackupReminderState>>;
  cancelAll(): Promise<Result<void>>;
}

// C-12
export type DbGateState =
  | { status: 'ready' }
  | {
      status: 'blocked';
      reason:
        | 'ENCRYPTION_UNAVAILABLE'
        | 'PLAINTEXT_DB_REFUSED'
        | 'KEY_MISSING'
        | 'MIGRATION_FAILED'
        | 'RESTORE_RECOVERY_FAILED'
        | 'UNKNOWN';
      canRestoreFromBackup: boolean;
      canEraseAndStartFresh: boolean;
    };
export interface DbGate {
  open(): Promise<DbGateState>;
  eraseAllData(a: { confirmed: true }): Promise<Result<void>>;
}

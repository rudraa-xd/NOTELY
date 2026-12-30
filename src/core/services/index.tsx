import { useIsFocused } from 'expo-router';
import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { create } from 'zustand';
import type {
  AppError,
  AttachmentService,
  BackupFileGateway,
  BackupService,
  CancelToken,
  DeviceStatus,
  FileGatewayError,
  FolderRepository,
  HabitService,
  LocalDate,
  NoteAttachmentGateway,
  NoteRepository,
  PlannerService,
  PreferenceKey,
  PreferenceStore,
  PreferenceValue,
  Progress,
  ReminderScheduler,
  Result,
  StatsService,
  TagRepository,
  TaskService,
  TimeService,
} from '@/core/contracts';
import { PREFERENCE_REGISTRY } from '@/core/contracts';

export type ExportOutcome =
  | { status: 'verified'; fileName: string; at: number }
  /** Saved, but the copy could not be read back. Never counts as the last good backup. */
  | { status: 'unverified'; fileName: string; at: number; error: AppError | FileGatewayError }
  | { status: 'cancelled' }
  | { status: 'failed'; error: AppError | FileGatewayError };
export type ExportBackup = (a: {
  passphrase: string;
  onProgress?: (p: Progress) => void;
  cancel?: CancelToken;
}) => Promise<ExportOutcome>;

/** Everything a screen may use. Built by src/core/db/compose.ts, replaced by fakes in tests. */
export interface AppServices {
  time: TimeService;
  preferences: PreferenceStore;
  deviceStatus: DeviceStatus;
  tasks: TaskService;
  habits: HabitService;
  notes: NoteRepository;
  attachments: AttachmentService;
  noteAttachmentFiles: NoteAttachmentGateway;
  folders: FolderRepository;
  tags: TagRepository;
  planner: PlannerService;
  stats: StatsService;
  backup: BackupService;
  backupAvailable: boolean;
  backupFiles: BackupFileGateway;
  exportBackup: ExportBackup;
  reminders: ReminderScheduler;
  appVersion: string;
}

const Context = createContext<AppServices | null>(null);
export const ServicesProvider = Context.Provider;
export function useServices(): AppServices {
  const s = useContext(Context);
  if (!s) throw new Error('ServicesProvider is missing');
  return s;
}

/** Bumped after every write, so whatever is on screen reads the database again. */
export const useDataVersion = create<{ version: number; bump: () => void }>((set) => ({
  version: 0,
  bump: () => set((s) => ({ version: s.version + 1 })),
}));
export const refreshData = () => useDataVersion.getState().bump();

export interface Query<T> {
  data: T | undefined;
  error: AppError | undefined;
}
/** Reads through a service; re-reads when data or `deps` change. Hidden screens wait until shown again. */
export function useQuery<T>(load: () => Promise<Result<T>>, deps: readonly unknown[]): Query<T> {
  const version = useDataVersion((s) => s.version);
  const focused = useIsFocused();
  const [state, setState] = useState<Query<T>>({ data: undefined, error: undefined });
  const latest = useRef(load);
  latest.current = load;
  useEffect(() => {
    if (!focused) return;
    let current = true;
    void latest.current().then((r) => {
      if (current)
        setState((s) => (r.ok ? { data: r.value, error: undefined } : { data: s.data, error: r.error }));
    });
    return () => {
      current = false;
    };
    // The caller lists what `load` depends on.
  }, [version, focused, ...deps]);
  return state;
}

export const useMessages = create<{
  message: { text: string; key: number } | null;
  show: (text: string) => void;
  clear: () => void;
}>((set) => ({
  message: null,
  show: (text) => set((s) => ({ message: { text, key: (s.message?.key ?? 0) + 1 } })),
  clear: () => set({ message: null }),
}));

/** Fixed wording per error code. Raw messages never reach the screen (DESIGN.md section 7). */
export function describeError(e: { code: string }): string {
  return COPY[e.code] ?? 'Something went wrong. Nothing was changed.';
}
const COPY: Record<string, string> = {
  VALIDATION_FAILED: 'Please check what you entered.',
  NOT_FOUND: 'This item no longer exists.',
  CONFLICT: 'That change conflicts with something already recorded.',
  CONSTRAINT_VIOLATION: 'That name is already in use.',
  DB_UNAVAILABLE: 'Your data could not be opened. Close the app and open it again.',
  AUTH_FAILED: 'Wrong passphrase, or the file was modified or damaged.',
  SCHEMA_NEWER_THAN_APP: 'This backup was made by a newer version of the app. Update the app and try again.',
  UNSUPPORTED_FORMAT_VERSION:
    'This backup was made by a newer version of the app. Update the app and try again.',
  NOT_A_BACKUP: 'This file is not a Notely backup.',
  KDF_PARAMS_OUT_OF_BOUNDS: 'This file is not a valid Notely backup.',
  TRUNCATED: 'This backup file is incomplete.',
  MALFORMED_RECORD: 'This backup file is damaged.',
  COUNT_MISMATCH: 'This backup file is damaged.',
  INTEGRITY_CHECK_FAILED: 'The backup did not pass its checks. Your data was not changed.',
  INSUFFICIENT_STORAGE: 'There is not enough free space on this device.',
  KDF_RESOURCE_FAILURE: 'This device does not have enough free memory. Close other apps and try again.',
  CRYPTO_UNAVAILABLE: 'Encrypted backup is not available in this build.',
  PASSPHRASE_TOO_SHORT: 'Use at least 12 characters.',
  RESTORE_ROLLED_BACK: 'The restore did not finish. Your previous data is back in place.',
  RESTORE_ACTIVATION_FAILED: 'The restore did not finish. Close the app and open it again.',
  FILE_UNREADABLE: 'The file could not be read.',
  PERMISSION_DENIED: 'Android did not allow access to that location. Choose another folder.',
  WRITE_FAILED: 'The file could not be saved there. Choose another folder.',
  READ_FAILED: 'The file could not be read.',
  DESTINATION_UNAVAILABLE: 'That location is no longer available.',
  SIZE_MISMATCH: 'The saved file is incomplete. Create the backup again.',
  FILE_TOO_LARGE: 'This file is larger than 25 MB.',
  UNSUPPORTED_FILE_TYPE: 'Choose a JPG, PNG, WebP image or a PDF document.',
  ATTACHMENT_TOO_LARGE: 'Files must be 25 MB or smaller.',
  ATTACHMENT_CORRUPT: 'This attachment is damaged and cannot be opened.',
  ATTACHMENT_MISSING: 'This attachment file is missing from this device.',
  ATTACHMENT_KEY_MISSING: 'Attachment encryption key is unavailable on this device.',
  NO_VIEWER_APP: 'No app on this device can open PDF documents.',
  ANDROID_VERSION_UNSUPPORTED: 'Opening encrypted PDFs securely requires Android 8.0 or later.',
};

/** Runs a write, refreshes what is on screen, and reports failures. Resolves to the value or undefined. */
export function useAction() {
  const show = useMessages((s) => s.show);
  return useCallback(
    async <T,>(work: Promise<Result<T>>): Promise<{ ok: true; value: T } | { ok: false }> => {
      const r = await work;
      refreshData();
      if (r.ok) return r;
      show(describeError(r.error));
      return { ok: false };
    },
    [show],
  );
}

/** Re-read with the data, so crossing midnight shows up as soon as anything refreshes. */
export function useToday(): LocalDate {
  useDataVersion((s) => s.version);
  return useServices().time.today();
}

export function usePreference<K extends PreferenceKey>(key: K): PreferenceValue<K> {
  const { preferences } = useServices();
  const [value, setValue] = useState(PREFERENCE_REGISTRY[key].default as PreferenceValue<K>);
  const version = useDataVersion((s) => s.version);
  useEffect(() => {
    let current = true;
    const read = () =>
      void preferences.get(key).then((r) => {
        if (current && r.ok) setValue(r.value);
      });
    read();
    const stop = preferences.subscribe(key, read);
    return () => {
      current = false;
      stop();
    };
  }, [key, preferences, version]);
  return value;
}

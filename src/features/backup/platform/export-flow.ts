import type {
  AppError,
  BackupFileGateway,
  BackupService,
  CancelToken,
  DeviceStatus,
  FileGatewayError,
  Progress,
  ReminderScheduler,
  TimeService,
} from '@/core/contracts';

export type ExportOutcome =
  | { status: 'verified'; fileName: string; at: number }
  /** Saved, but the copy could not be read back. Never counts as the last good backup. */
  | { status: 'unverified'; fileName: string; at: number; error: AppError | FileGatewayError }
  | { status: 'cancelled' }
  | { status: 'failed'; error: AppError | FileGatewayError };

export interface ExportFlow {
  run(a: {
    passphrase: string;
    onProgress?: (p: Progress) => void;
    cancel?: CancelToken;
  }): Promise<ExportOutcome>;
}

/** BACKUP_RESTORE.md section 3, steps 3 to 7. The only code that records an export or a verification. */
export function createExportFlow(deps: {
  backup: BackupService;
  files: BackupFileGateway;
  deviceStatus: DeviceStatus;
  reminders: ReminderScheduler;
  time: TimeService;
}): ExportFlow {
  const { backup, files, deviceStatus, reminders, time } = deps;
  return {
    async run({ passphrase, onProgress, cancel }) {
      const created = await backup.createBackup({
        passphrase,
        ...(onProgress ? { onProgress } : {}),
        ...(cancel ? { cancel } : {}),
      });
      if (!created.ok)
        return created.error.code === 'CANCELLED'
          ? { status: 'cancelled' }
          : { status: 'failed', error: created.error };
      const { cachePath, suggestedFileName } = created.value;
      try {
        const dest = await files.chooseDestination(suggestedFileName);
        if (!dest.ok)
          return dest.error.code === 'USER_CANCELLED'
            ? { status: 'cancelled' }
            : { status: 'failed', error: dest.error };
        const fileName = dest.value.displayName;
        onProgress?.({ phase: 'saving', done: 0, total: null });
        const copied = await files.copyCacheFileToDestination(cachePath, dest.value);
        if (!copied.ok) return { status: 'failed', error: copied.error };

        const exportedAt = time.now();
        const recorded = await deviceStatus.recordExport(exportedAt);
        onProgress?.({ phase: 'verifying', done: 0, total: null });
        const back = await files.readBackFromDestination(dest.value);
        const verified = back.ok
          ? await backup.verify({
              cachePath: back.value.cachePath,
              passphrase,
              ...(onProgress ? { onProgress } : {}),
            })
          : back;
        if (back.ok) await files.deleteCacheFile(back.value.cachePath);

        let outcome: ExportOutcome;
        if (!verified.ok) outcome = { status: 'unverified', fileName, at: exportedAt, error: verified.error };
        else {
          const at = time.now();
          const saved = await deviceStatus.recordVerified(at, fileName);
          const problem = !recorded.ok ? recorded : saved;
          outcome = problem.ok
            ? { status: 'verified', fileName, at }
            : { status: 'unverified', fileName, at: exportedAt, error: problem.error };
        }
        await reminders.reconcile();
        return outcome;
      } finally {
        await files.deleteCacheFile(cachePath);
      }
    },
  };
}

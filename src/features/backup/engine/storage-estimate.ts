import type { StorageEstimate } from '@/core/contracts';

/** Staging database bytes per archive byte; checked against real fixtures in storage-estimate.test.ts. */
export const STAGING_FACTOR = 1.6;
const MIB = 1024 * 1024;

/** BACKUP_RESTORE.md section 7. */
export function estimateStorage(a: {
  archiveBytes: number;
  liveBytes: number;
  includeRecoveryBackup: boolean;
  availableBytes: number;
}): StorageEstimate {
  const staging = Math.ceil(a.archiveBytes * STAGING_FACTOR);
  const wal = Math.ceil(0.1 * staging);
  const recovery = a.includeRecoveryBackup ? a.liveBytes : 0;
  const margin = Math.max(32 * MIB, Math.ceil(0.1 * (staging + wal + recovery)));
  const requiredBytes = staging + wal + recovery + margin;
  return {
    requiredBytes,
    availableBytes: a.availableBytes,
    sufficient: a.availableBytes >= requiredBytes,
  };
}

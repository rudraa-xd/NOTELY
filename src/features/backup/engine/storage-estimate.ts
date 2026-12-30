import type { StorageEstimate } from '@/core/contracts';

/** Staging database bytes per archive byte; checked against real fixtures in storage-estimate.test.ts. */
export const STAGING_FACTOR = 1.6;
const MIB = 1024 * 1024;

/** BACKUP_RESTORE.md section 7, extended for attachment files staged 1:1 alongside the DB. */
export function estimateStorage(a: {
  archiveBytes: number;
  liveBytes: number;
  attachmentBytes?: number;
  liveAttachmentBytes?: number;
  includeRecoveryBackup: boolean;
  availableBytes: number;
}): StorageEstimate {
  const attBytes = Math.min(a.archiveBytes, Math.max(0, a.attachmentBytes ?? 0));
  const dbArchiveBytes = Math.max(0, a.archiveBytes - attBytes);
  const stagingDb = Math.ceil(dbArchiveBytes * STAGING_FACTOR);
  const wal = Math.ceil(0.1 * stagingDb);
  const stagingTotal = stagingDb + wal + attBytes;
  const recovery = a.includeRecoveryBackup ? a.liveBytes + (a.liveAttachmentBytes ?? 0) : 0;
  const margin = Math.max(32 * MIB, Math.ceil(0.1 * (stagingTotal + recovery)));
  const requiredBytes = stagingTotal + recovery + margin;
  return {
    requiredBytes,
    availableBytes: a.availableBytes,
    sufficient: a.availableBytes >= requiredBytes,
  };
}

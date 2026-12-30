export type AppErrorCode =
  | 'VALIDATION_FAILED'
  | 'NOT_FOUND'
  | 'CONFLICT'
  | 'CONSTRAINT_VIOLATION'
  | 'DB_UNAVAILABLE'
  | 'DB_ENCRYPTION_UNAVAILABLE'
  | 'DB_KEY_MISSING'
  | 'DB_PLAINTEXT_REFUSED'
  | 'MIGRATION_FAILED'
  | 'UNSUPPORTED_FILE_TYPE'
  | 'ATTACHMENT_TOO_LARGE'
  | 'ATTACHMENT_CORRUPT'
  | 'ATTACHMENT_MISSING'
  | 'ATTACHMENT_KEY_MISSING'
  | 'NO_VIEWER_APP'
  | 'ANDROID_VERSION_UNSUPPORTED'
  | 'CANCELLED';

export type BackupErrorCode =
  | 'FILE_UNREADABLE'
  | 'NOT_A_BACKUP'
  | 'UNSUPPORTED_FORMAT_VERSION'
  | 'SCHEMA_NEWER_THAN_APP'
  | 'KDF_PARAMS_OUT_OF_BOUNDS'
  | 'KDF_RESOURCE_FAILURE'
  | 'AUTH_FAILED'
  | 'TRUNCATED'
  | 'MALFORMED_RECORD'
  | 'COUNT_MISMATCH'
  | 'INTEGRITY_CHECK_FAILED'
  | 'INSUFFICIENT_STORAGE'
  | 'CRYPTO_UNAVAILABLE'
  | 'DB_ENCRYPTION_UNAVAILABLE'
  | 'PASSPHRASE_TOO_SHORT'
  | 'RESTORE_ACTIVATION_FAILED'
  | 'RESTORE_ROLLED_BACK'
  | 'CANCELLED';

export interface AppError {
  code: AppErrorCode | BackupErrorCode;
  /** Safe text only: never user data. */
  message: string;
  cause?: unknown;
}

export type Result<T, E = AppError> = { ok: true; value: T } | { ok: false; error: E };
export type Unsubscribe = () => void;
export interface Progress {
  phase: string;
  done: number;
  total: number | null;
}
export interface CancelToken {
  readonly cancelled: boolean;
}

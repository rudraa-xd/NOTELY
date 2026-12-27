import {
  isPreferenceKey,
  PREFERENCE_REGISTRY,
  type BackupStatus,
  type DeviceStatus,
  type PreferenceKey,
  type PreferenceStore,
  type PreferenceValue,
  type TimeService,
} from '@/core/contracts';
import type { SqlConnection } from '@/core/db/client';
import { attempt, CodedError, parse } from '@/core/result';

export interface PreferencesInternal {
  store: PreferenceStore;
  deviceStatus: DeviceStatus;
  /** Records the first run once; a no-op afterwards. */
  ensureFirstRun(): void;
}

export function createPreferences(conn: SqlConnection, time: TimeService): PreferencesInternal {
  const listeners = new Map<PreferenceKey, Set<() => void>>();
  const tableFor = (k: PreferenceKey) => (PREFERENCE_REGISTRY[k].portable ? 'preferences' : 'device_state');

  function read<K extends PreferenceKey>(k: K): PreferenceValue<K> {
    if (!isPreferenceKey(k)) throw new CodedError('VALIDATION_FAILED');
    const entry = PREFERENCE_REGISTRY[k];
    const row = conn.get<{ value_json: string }>(`SELECT value_json FROM ${tableFor(k)} WHERE key = ?`, [k]);
    if (!row) return entry.default as PreferenceValue<K>;
    let stored: unknown;
    try {
      stored = JSON.parse(row.value_json);
    } catch {
      return entry.default as PreferenceValue<K>;
    }
    const r = entry.schema.safeParse(stored);
    return (r.success ? r.data : entry.default) as PreferenceValue<K>;
  }

  function write<K extends PreferenceKey>(k: K, v: PreferenceValue<K>): void {
    if (!isPreferenceKey(k)) throw new CodedError('VALIDATION_FAILED');
    const value = parse(PREFERENCE_REGISTRY[k].schema, v);
    conn.run(
      `INSERT INTO ${tableFor(k)} (key, value_json, updated_at) VALUES (?, ?, ?)
       ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at`,
      [k, JSON.stringify(value), time.now()],
    );
    listeners.get(k)?.forEach((cb) => cb());
  }

  return {
    store: {
      get: (k) => attempt(() => read(k)),
      set: (k, v) => attempt(() => write(k, v)),
      subscribe(k, cb) {
        const set = listeners.get(k) ?? new Set();
        listeners.set(k, set.add(cb));
        return () => set.delete(cb);
      },
    },
    deviceStatus: {
      getBackupStatus: () =>
        attempt((): BackupStatus => ({
          lastExportAt: read('backup.lastExportAt'),
          lastVerifiedAt: read('backup.lastVerifiedAt'),
          lastVerifiedFileName: read('backup.lastVerifiedFileName'),
          firstRunAt: read('app.firstRunAt'),
          lastRestoreAt: read('backup.lastRestoreAt'),
        })),
      recordExport: (at) => attempt(() => write('backup.lastExportAt', at)),
      recordVerified: (at, fileName) =>
        attempt(() => {
          write('backup.lastVerifiedFileName', fileName);
          write('backup.lastVerifiedAt', at);
        }),
    },
    ensureFirstRun() {
      if (read('app.firstRunAt') === 0) write('app.firstRunAt', time.now());
    },
  };
}

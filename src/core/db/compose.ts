import Constants from 'expo-constants';
import * as Crypto from 'expo-crypto';
import { Paths } from 'expo-file-system';
import { defaultDatabaseDirectory } from 'expo-sqlite';
import type { DbGateState } from '@/core/contracts';
import { createIdFactory } from '@/core/ids';
import { createLogger } from '@/core/logger';
import { createPreferences } from '@/core/preferences';
import type { AppServices } from '@/core/services';
import { createTimeService } from '@/core/time';
import { createBackupService } from '@/features/backup/engine/backup-service';
import { expoEngineFiles } from '@/features/backup/engine/expo-files';
import { createNativeCrypto } from '@/features/backup/engine/native-crypto';
import { restorePaths } from '@/features/backup/engine/restore-journal';
import { recoverRestore } from '@/features/backup/engine/restore-recovery';
import { databaseIsSound } from '@/features/backup/engine/staging';
import { createExportFlow } from '@/features/backup/platform/export-flow';
import { expoNotifier } from '@/features/backup/platform/expo-notifier';
import { createFileGateway } from '@/features/backup/platform/file-gateway';
import { createReminderScheduler } from '@/features/backup/platform/reminder-scheduler';
import { createHabitService } from '@/features/habits/data/habit-service';
import {
  createFolderRepository,
  createNoteRepository,
  createTagRepository,
} from '@/features/notes/data/note-repositories';
import { createPlannerService } from '@/features/planner/data/planner-service';
import { createStatsService } from '@/features/stats/data/stats-service';
import { createTaskService } from '@/features/tasks/data/task-service';
import { createOrm, type SqlConnection } from './client';
import { createDbGate, openEncrypted } from './db-gate';
import { openExpoConnection } from './expo-client';
import { expoDbFiles, expoKeyStore } from './expo-platform';
import { createLiveConnection } from './live-connection';
import { migrate } from './migrate';

export interface AppRuntime {
  /** ARCHITECTURE.md section 4: restore recovery, then the gate, then reminders. */
  start(): Promise<DbGateState>;
  eraseAllData(): Promise<DbGateState>;
  services: AppServices;
}

const strip = (p: string) => p.replace(/^file:\/\//, '').replace(/\/$/, '');

/** The composition root: the only place that knows every implementation. */
export function createApp(): AppRuntime {
  const logger = createLogger(__DEV__);
  const directory = strip(String(defaultDatabaseDirectory));
  const livePath = `${directory}/app.db`;
  const paths = restorePaths(livePath, `${strip(Paths.document.uri)}/restore`);
  const crypto = createNativeCrypto();
  const time = createTimeService();
  const randomBytes = (n: number) => Crypto.getRandomBytes(n);

  const openRaw = (path: string): SqlConnection => {
    const cut = path.lastIndexOf('/');
    return openExpoConnection(path.slice(0, cut), path.slice(cut + 1));
  };
  const gate = createDbGate({
    livePath,
    files: expoDbFiles,
    keys: expoKeyStore,
    open: openRaw,
    randomBytes,
    logger,
    backupAvailable: crypto !== null,
  });
  const openWithDeviceKey = (path: string): SqlConnection => {
    const conn = openEncrypted({ files: expoDbFiles, open: openRaw }, path, gate.key() ?? '');
    try {
      migrate(conn);
      return conn;
    } catch (e) {
      conn.close();
      throw e;
    }
  };

  const conn = createLiveConnection(gate.connection);
  const ctx = { conn, orm: createOrm(conn), time, newId: createIdFactory(randomBytes, time.now) };
  const { store, deviceStatus, ensureFirstRun } = createPreferences(conn, time);
  const habits = createHabitService(ctx);
  const files = createFileGateway();
  const reminders = createReminderScheduler({
    preferences: store,
    deviceStatus,
    notifier: expoNotifier,
    time,
    backupAvailable: crypto !== null,
  });
  const backup = createBackupService({
    crypto,
    files: expoEngineFiles,
    paths,
    cacheDir: `${strip(Paths.cache.uri)}/backup`,
    time,
    appVersion: Constants.expoConfig?.version ?? '0.0.0',
    newId: ctx.newId,
    openDatabase: openWithDeviceKey,
    live: { connection: gate.connection, close: gate.close, open: gate.open },
    onRestored: (at) =>
      void conn.run(
        `INSERT INTO device_state (key, value_json, updated_at) VALUES ('backup.lastRestoreAt', ?, ?)
         ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at`,
        [JSON.stringify(at), at],
      ),
  });

  async function open(): Promise<DbGateState> {
    const state = await gate.open();
    if (state.status === 'ready') {
      ensureFirstRun();
      await reminders.reconcile();
    }
    return state;
  }

  return {
    services: {
      time,
      preferences: store,
      deviceStatus,
      tasks: createTaskService(ctx),
      habits,
      notes: createNoteRepository(ctx),
      folders: createFolderRepository(ctx),
      tags: createTagRepository(ctx),
      planner: createPlannerService(ctx),
      stats: createStatsService({ ...ctx, habits, preferences: store }),
      backup,
      backupAvailable: crypto !== null,
      backupFiles: files,
      exportBackup: createExportFlow({ backup, files, deviceStatus, reminders, time }).run,
      reminders,
      appVersion: Constants.expoConfig?.version ?? '',
    },
    async start() {
      const outcome = await recoverRestore({
        files: expoEngineFiles,
        paths,
        liveIsHealthy: async () => {
          const ready = (await gate.open()).status === 'ready';
          const c = gate.connection();
          const healthy = ready && c !== null && databaseIsSound(c);
          gate.close();
          return healthy;
        },
      });
      if (outcome !== 'none')
        logger.event(`RESTORE_${outcome.replace(/-/g, '_').toUpperCase()}` as Uppercase<string>);
      await backup.discardCacheFiles();
      return open();
    },
    async eraseAllData() {
      if (gate.connection()) await reminders.cancelAll();
      await backup.discardCacheFiles();
      const erased = await gate.eraseAllData({ confirmed: true });
      if (!erased.ok)
        return {
          status: 'blocked',
          reason: 'UNKNOWN',
          canRestoreFromBackup: false,
          canEraseAndStartFresh: true,
        };
      return open();
    },
  };
}

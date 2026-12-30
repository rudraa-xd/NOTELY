import fs from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { DbGateState } from '@/core/contracts';
import { EXPORTED_TABLES } from '@/core/db/backup-registry';
import type { SqlConnection } from '@/core/db/client';
import type { DbKeyStore } from '@/core/db/db-gate';
import { createFixture, value, type Fixture } from '@/core/db/testing/fixture';
import { openMigrated } from '@/core/db/testing/node-client';
import { createBackupService, type BackupServiceDeps } from '../backup-service';
import type { CryptoPort } from '../ports';
import { recoverRestore } from '../restore-recovery';
import { restorePaths } from '../restore-journal';
import { fileIsHealthy } from '../staging';
import { createNodeFiles } from './node-ports';

export const PASSPHRASE = 'test-only passphrase';

/** One simulated device: a data directory that survives `launch()`, like app storage survives a kill. */
export function createDevice(crypto: CryptoPort | null) {
  const root = fs.mkdtempSync(join(tmpdir(), 'notely-dev-'));
  const paths = restorePaths(join(root, 'app.db'), join(root, 'restore'));
  const cacheDir = join(root, 'cache');
  let storedAttKey: string | null = null;
  const attachmentKeys: DbKeyStore = {
    read: async () => storedAttKey,
    write: async (hex) => void (storedAttKey = hex),
    remove: async () => void (storedAttKey = null),
  };
  const openConnections = new Set<SqlConnection>();
  const open = (p: string): SqlConnection => {
    const c = openMigrated(p);
    const close = c.close;
    c.close = () => {
      if (openConnections.delete(c)) close();
    };
    openConnections.add(c);
    return c;
  };

  async function launch(
    o: { beforeOp?: (op: string) => void; freeBytes?: () => number } & Partial<BackupServiceDeps> = {},
  ) {
    const { beforeOp, freeBytes, ...over } = o;
    const recovery = await recoverRestore({
      files: createNodeFiles(),
      paths,
      isHealthy: async (path, attDir) => fileIsHealthy(open, path, attDir, createNodeFiles()),
    });
    let conn: SqlConnection | null = open(paths.live);
    let app: Fixture = createFixture(conn, '2026-03-11', {
      crypto,
      attachmentsDir: paths.liveAttachments,
      attachmentKeys,
    });
    const service = createBackupService({
      crypto,
      files: createNodeFiles({ ...(beforeOp ? { beforeOp } : {}), ...(freeBytes ? { freeBytes } : {}) }),
      paths,
      cacheDir,
      time: app.time,
      appVersion: '0.1.0',
      newId: app.newId,
      openDatabase: open,
      attachmentKeys,
      live: {
        connection: () => conn,
        close: () => {
          conn?.close();
          conn = null;
        },
        open: async (): Promise<DbGateState> => {
          conn = open(paths.live);
          app = createFixture(conn, '2026-03-11', {
            crypto,
            attachmentsDir: paths.liveAttachments,
            attachmentKeys,
          });
          return { status: 'ready' };
        },
      },
      onRestored: (at) =>
        conn?.run("INSERT OR REPLACE INTO device_state VALUES ('backup.lastRestoreAt', ?, ?)", [
          String(at),
          at,
        ]),
      ...over,
    });
    return { service, recovery, attachmentKeys, app: () => app, conn: () => conn as SqlConnection };
  }
  return {
    root,
    paths,
    cacheDir,
    launch,
    /** The OS killed the process: connections vanish, files stay as they are. */
    kill: () => [...openConnections].forEach((c) => c.close()),
    destroy() {
      this.kill();
      fs.rmSync(root, { recursive: true, force: true });
    },
  };
}

export const dump = (c: SqlConnection): Record<string, unknown[]> =>
  Object.fromEntries(
    EXPORTED_TABLES.map((t) => [t.name, c.all(`SELECT * FROM ${t.name} ORDER BY ${t.key.join(', ')}`)]),
  );

/** At least one row in every exported table, with awkward text. */
export async function populate(f: Fixture, label = 'A') {
  const folder = await value(f.folders.create(`Folder ${label}`));
  const tag = await value(f.tags.create(`tag ${label}`));
  await value(
    f.notes.create({
      title: `Note ${label} "quoted" 日本語 🎉`,
      body: `line1\nline2\u2028 \\ \u0000 ${label} hunter2`,
      folderId: folder.id,
      tagIds: [tag.id],
    }),
  );
  const archived = await value(f.notes.create({ title: 'archived' }));
  await value(f.notes.setArchived(archived.id, true));
  await value(f.notes.setPinned(archived.id, true));
  const t = await value(
    f.tasks.create({ title: `Task ${label}`, details: 'd', priority: 2, dueDate: '2026-03-11' }),
  );
  await value(f.tasks.setCompleted(t.id, true));
  await value(f.tasks.create({ title: 'open' }));
  const h = await value(f.habits.create({ name: `Habit ${label}`, weekdays: 127 }));
  await value(f.habits.changeSchedule(h.id, 5, '2026-03-20'));
  await value(f.habits.setCheckin(h.id, '2026-03-11', true));
  const paused = await value(f.habits.create({ name: `Paused ${label}`, weekdays: 127 }));
  const start = f.time.today();
  await value(f.habits.setArchived(paused.id, true));
  f.goTo('2026-03-13');
  await value(f.habits.setArchived(paused.id, false));
  f.goTo(start);
  const p = await value(
    f.planner.create({
      kind: 'task',
      title: `Plan ${label}`,
      startMinute: 600,
      durationMinutes: 30,
      recurrence: {
        type: 'weekly',
        weekdays: 127,
        intervalWeeks: 2,
        anchorDate: '2026-03-09',
        endDate: '2026-12-31',
      },
    }),
  );
  await value(f.planner.setOccurrenceCompleted(p.id, '2026-03-10', true));
  await value(f.planner.skipOccurrence(p.id, '2026-03-12', true));
  await value(
    f.planner.create({
      kind: 'activity',
      title: 'once',
      recurrence: { type: 'none', oneOffDate: '2026-03-15' },
    }),
  );
  await value(f.preferences.store.set('week.startDay', 'sun'));
  await value(f.preferences.store.set('backup.reminder', { mode: 'custom', customDays: 9 }));
}

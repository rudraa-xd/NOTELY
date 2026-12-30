import { mkdtempSync, existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PREFERENCE_REGISTRY } from '@/core/contracts';
import { createLogger } from '@/core/logger';
import { BACKUP_TABLE_REGISTRY, EXPORTED_TABLES } from '../backup-registry';
import { createDbGate, type DbGateDeps } from '../db-gate';
import { migrate, readSchemaVersion, SCHEMA_VERSION } from '../migrate';
import { migrations } from '../migrations';
import { createFixture, value } from '../testing/fixture';
import { openMigrated, openNodeConnection } from '../testing/node-client';

const tableNames = (c: ReturnType<typeof openMigrated>) =>
  c
    .all<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'")
    .map((r) => r.name);

describe('B-01 backup coverage', () => {
  const conn = openMigrated();
  test('every table and column is classified, and nothing extra is listed', () => {
    expect([...BACKUP_TABLE_REGISTRY.map((t) => t.name)].sort()).toEqual(tableNames(conn).sort());
    for (const t of BACKUP_TABLE_REGISTRY) {
      const info = conn.all<{ name: string; pk: number }>(`PRAGMA table_info(${t.name})`);
      expect(info.map((c) => c.name)).toEqual(t.columns);
      if (t.class === 'exported')
        expect(
          info
            .filter((c) => c.pk > 0)
            .sort((a, b) => a.pk - b.pk)
            .map((c) => c.name),
        ).toEqual(t.key);
    }
  });
  test('parents are exported before their children', () => {
    const order = EXPORTED_TABLES.map((t) => t.name);
    for (const t of order)
      for (const fk of conn.all<{ table: string }>(`PRAGMA foreign_key_list(${t})`))
        expect(order.indexOf(fk.table)).toBeLessThan(order.indexOf(t));
  });
  test('every preference declares whether it is portable', () => {
    for (const p of Object.values(PREFERENCE_REGISTRY)) expect(typeof p.portable).toBe('boolean');
  });
});

describe('migrations', () => {
  test('are numbered, idempotent and versioned', () => {
    expect(migrations.map((m) => m.version)).toEqual(migrations.map((_, i) => i + 1));
    const conn = openMigrated();
    migrate(conn);
    expect(readSchemaVersion(conn)).toBe(SCHEMA_VERSION);
  });
  test('a failing step rolls back completely and keeps the data', async () => {
    const f = createFixture();
    await value(f.tasks.create({ title: 'keep me' }));
    const bad = { version: SCHEMA_VERSION + 1, statements: ['CREATE TABLE half (a)', 'NOT SQL'] };
    expect(() => migrate(f.conn, [...migrations, bad])).toThrow();
    expect(tableNames(f.conn)).not.toContain('half');
    expect(readSchemaVersion(f.conn)).toBe(SCHEMA_VERSION);
    expect(await value(f.tasks.list())).toHaveLength(1);
  });
  test('version 1 data survives the upgrade to version 2, open archive included', async () => {
    const conn = openNodeConnection();
    migrate(conn, migrations.slice(0, 1));
    conn.exec(`INSERT INTO habits VALUES ('0190a0a0-0000-7000-8000-000000000001', 'Read', NULL, '2026-03-02', '2026-03-05', 1, 1);
      INSERT INTO habit_schedule_versions VALUES ('0190a0a0-0000-7000-8000-000000000001', '2026-03-02', 127)`);
    migrate(conn);
    expect(readSchemaVersion(conn)).toBe(3);
    const f = createFixture(conn, '2026-03-09');
    const [h] = await value(f.habits.listForDate('2026-03-09', { includeArchived: true }));
    expect(h).toMatchObject({ archived: true, habit: { archivedOn: '2026-03-05' } });
    await value(f.habits.setArchived(h!.habit.id, false));
    expect(conn.all('SELECT archived_from, archived_until FROM habit_archive_periods')).toEqual([
      { archived_from: '2026-03-05', archived_until: '2026-03-09' },
    ]);
  });
  test('refuses a database newer than the app', () => {
    const conn = openMigrated();
    conn.exec('PRAGMA user_version = 99');
    expect(() => migrate(conn)).toThrow('SCHEMA_NEWER_THAN_APP');
  });
});

describe('B-17 DbGate fails closed', () => {
  let dir: string;
  let stored: string | null;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'notely-'));
    stored = null;
  });
  afterEach(() => rmSync(dir, { recursive: true }));

  const gate = (over: Partial<DbGateDeps> = {}) =>
    createDbGate({
      livePath: join(dir, 'app.db'),
      files: {
        exists: existsSync,
        readHead: (p, n) => new Uint8Array(readFileSync(p).subarray(0, n)),
        deleteDatabase: (p) => rmSync(p, { force: true }),
      },
      keys: {
        read: async () => stored,
        write: async (k) => void (stored = k),
        remove: async () => void (stored = null),
      },
      open: (p) => openNodeConnection(p, 'fake-cipher'),
      randomBytes: (n) => new Uint8Array(n).fill(7),
      logger: createLogger(false),
      backupAvailable: false,
      ...over,
    });

  test('first launch creates a key and a migrated database', async () => {
    const g = gate();
    expect(await g.open()).toEqual({ status: 'ready' });
    expect(stored).toMatch(/^[0-9a-f]{64}$/);
    expect(readSchemaVersion(g.connection()!)).toBe(SCHEMA_VERSION);
    g.close();
  });
  test('no cipher_version: blocked, no erase offered, no connection', async () => {
    const g = gate({ open: (p) => openNodeConnection(p, null) });
    expect(await g.open()).toMatchObject({
      status: 'blocked',
      reason: 'ENCRYPTION_UNAVAILABLE',
      canEraseAndStartFresh: false,
    });
    expect(g.connection()).toBeNull();
  });
  test.each([
    ['with a key', 'a'.repeat(64)],
    ['without a key', null],
  ])('plaintext database is refused and untouched %s', async (_, key) => {
    const p = join(dir, 'app.db');
    const c = openNodeConnection(p);
    c.exec('CREATE TABLE t (a)');
    c.close();
    const before = readFileSync(p);
    stored = key;
    expect(await gate().open()).toMatchObject({ status: 'blocked', reason: 'PLAINTEXT_DB_REFUSED' });
    expect(readFileSync(p).equals(before)).toBe(true);
  });
  test('missing key never replaces an existing database', async () => {
    const p = join(dir, 'app.db');
    writeFileSync(p, 'encrypted bytes');
    expect(await gate().open()).toMatchObject({ reason: 'KEY_MISSING', canEraseAndStartFresh: true });
    expect(readFileSync(p, 'utf8')).toBe('encrypted bytes');
    expect(stored).toBeNull();
  });
  test('unreadable database (wrong key) is blocked', async () => {
    writeFileSync(join(dir, 'app.db'), 'x'.repeat(8192));
    stored = 'b'.repeat(64);
    expect(await gate().open()).toMatchObject({ reason: 'KEY_MISSING' });
  });
  test('failed migration and failing key store are blocked', async () => {
    expect(await gate({ migrations: [{ version: 1, statements: ['NOPE'] }] }).open()).toMatchObject({
      reason: 'MIGRATION_FAILED',
      canEraseAndStartFresh: false,
    });
    const broken = {
      read: async () => Promise.reject(new Error('x')),
      write: async () => {},
      remove: async () => {},
    };
    expect(await gate({ keys: broken }).open()).toMatchObject({ reason: 'UNKNOWN' });
  });
  test('erase removes the database and the key, then a fresh start works', async () => {
    const g = gate();
    await g.open();
    const firstKey = g.key();
    await value(g.eraseAllData({ confirmed: true }));
    expect(existsSync(join(dir, 'app.db'))).toBe(false);
    expect(stored).toBeNull();
    expect(firstKey).not.toBeNull();
    expect(await g.open()).toEqual({ status: 'ready' });
    g.close();
  });
});

test('B-29 services speak camelCase and SQL speaks snake_case', async () => {
  const f = createFixture();
  const entities = [
    await value(f.tasks.create({ title: 't' })),
    await value(f.notes.create({ title: 'n' })),
    await value(f.folders.create('f')),
    await value(f.tags.create('g')),
    await value(f.habits.create({ name: 'h', weekdays: 127 })),
    await value(
      f.planner.create({ kind: 'task', title: 'p', recurrence: { type: 'none', oneOffDate: '2026-03-11' } }),
    ),
  ];
  for (const e of entities) for (const k of Object.keys(e)) expect(k).toMatch(/^[a-z][a-zA-Z0-9]*$/);
  for (const t of BACKUP_TABLE_REGISTRY)
    for (const c of t.columns) expect(c).toMatch(/^[a-z][a-z0-9]*(_[a-z0-9]+)*$/);
});

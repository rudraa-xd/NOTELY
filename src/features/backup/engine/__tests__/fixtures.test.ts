import fs from 'node:fs';
import { join } from 'node:path';
import { addDays } from '@/core/time';
import { code, value } from '@/core/db/testing/fixture';
import { createDevice, dump, PASSPHRASE } from '../testing/harness';
import { createReferenceCrypto } from '../testing/node-ports';

const fixture = (name: string) => join(__dirname, '../../../../../tests/fixtures/backup', name);
const FIXTURE = fixture('android-f1-s1.notelybak');
const FIXTURE_PASSPHRASE = 'correct horse battery';
const devices: ReturnType<typeof createDevice>[] = [];
afterEach(() => devices.splice(0).forEach((d) => d.destroy()));

async function open(bytes: Uint8Array) {
  const d = createDevice(await createReferenceCrypto());
  devices.push(d);
  const app = await d.launch();
  fs.mkdirSync(d.cacheDir, { recursive: true });
  const cachePath = join(d.cacheDir, 'incoming.notelybak');
  fs.writeFileSync(cachePath, bytes);
  return { app, cachePath, d };
}

test('B-04/B-08 a file written by native libsodium on Android restores through the reference one', async () => {
  const { app, cachePath } = await open(fs.readFileSync(FIXTURE));
  const staged = await value(app.service.stageRestore({ cachePath, passphrase: FIXTURE_PASSPHRASE }));
  await value(app.service.activateRestore({ planId: staged.planId }));
  const data = dump(app.conn());
  expect(data.tasks).toMatchObject([{ title: 'Buy oat milk' }]);
  expect(data.habits).toMatchObject([{ name: 'Read a book' }]);
  expect(data.planner_items).toMatchObject([{ title: 'Gym' }]);
  expect(data.habit_archive_periods).toEqual([]); // schema 1 had none
  expect(data.notes).toMatchObject([{ body: 'Trip ideas\n- [x] book train\nsome **bold** text' }]);
});

test('B-08 a schema 2 file made on Android keeps its archive period', async () => {
  const { app, cachePath } = await open(fs.readFileSync(fixture('android-f1-s2.notelybak')));
  const staged = await value(app.service.stageRestore({ cachePath, passphrase: FIXTURE_PASSPHRASE }));
  await value(app.service.activateRestore({ planId: staged.planId }));
  const data = dump(app.conn());
  expect(data.habits).toMatchObject([{ name: 'Morning walk', archived_on: null }]);
  expect(data.habit_archive_periods).toMatchObject([
    { archived_from: '2026-12-24', archived_until: '2026-12-28' },
  ]);
  expect(data.notes).toMatchObject([{ title: 'Old packing list', archived_at: expect.any(Number) }]);
});

test('damaged copies of the fixture are refused', async () => {
  const good = fs.readFileSync(FIXTURE);
  const flipped = (at: number) => {
    const b = new Uint8Array(good);
    b[at] = (b[at] ?? 0) ^ 1;
    return b;
  };
  // Header length sits in bytes 8 to 11, and the JSON header starts at byte 12.
  const headerEnd = 12 + good.readUInt32BE(8);
  const refusal = async (bytes: Uint8Array) => {
    const { app, cachePath } = await open(bytes);
    return code(app.service.verify({ cachePath, passphrase: FIXTURE_PASSPHRASE }));
  };
  // A changed character in the salt still parses, so only authentication can catch it.
  const salt = good.indexOf('"saltB64":"') + 13;
  expect(await refusal(flipped(salt))).toBe('AUTH_FAILED');
  expect(await refusal(flipped(headerEnd - 1))).toBe('NOT_A_BACKUP');
  expect(await refusal(flipped(headerEnd + 40))).toBe('AUTH_FAILED');
  expect(await refusal(flipped(good.length - 1))).toBe('AUTH_FAILED');
  expect(await refusal(good.subarray(0, good.length - 1))).toBe('TRUNCATED');
});

/** Set NOTELY_LARGE_OUT to keep the file, for example to restore it on a phone. */
test('B-03 5,000 notes, 50,000 check-ins and a note of 200,000 characters round-trip', async () => {
  const a = createDevice(await createReferenceCrypto());
  devices.push(a);
  const from = await a.launch();
  const f = from.app();
  const words = 'river stone paper lamp window garden train coffee music letter mountain sugar'.split(' ');
  const conn = from.conn();
  conn.exec('BEGIN');
  const folder = await value(f.folders.create('Archive box'));
  for (let i = 0; i < 5000; i++) {
    const text = Array.from({ length: 180 }, (_, n) => words[(i * 7 + n * n) % words.length]).join(' ');
    conn.run(
      `INSERT INTO notes (id, title, body, folder_id, is_pinned, archived_at, created_at, updated_at)
       VALUES (?, ?, ?, ?, 0, NULL, ?, ?)`,
      [f.newId(), `Note number ${i}`, i === 4321 ? `${text} zanzibar` : text, folder.id, 1000 + i, 1000 + i],
    );
  }
  conn.exec('COMMIT');
  await value(f.notes.create({ title: 'Longest', body: 'long text '.repeat(20_000) }));
  for (let h = 0; h < 20; h++) {
    const habit = await value(
      f.habits.create({ name: `Habit ${h}`, weekdays: 127, startDate: '2019-05-06' }),
    );
    conn.exec('BEGIN');
    for (let d = 0; d < 2500; d++)
      conn.run('INSERT INTO habit_checkins (habit_id, local_date, checked_at) VALUES (?, ?, ?)', [
        habit.id,
        addDays('2019-05-06', d),
        1000 + d,
      ]);
    conn.exec('COMMIT');
  }
  const made = await value(from.service.createBackup({ passphrase: PASSPHRASE }));
  expect(fs.statSync(made.cachePath).size).toBeGreaterThan(5 * 1024 * 1024);
  if (process.env.NOTELY_LARGE_OUT) fs.copyFileSync(made.cachePath, process.env.NOTELY_LARGE_OUT);

  const { app, cachePath } = await open(fs.readFileSync(made.cachePath));
  const staged = await value(app.service.stageRestore({ cachePath, passphrase: PASSPHRASE }));
  await value(app.service.activateRestore({ planId: staged.planId }));
  expect(made.summary.rowCounts).toMatchObject({ notes: 5001, habit_checkins: 50_000 });
  expect(dump(app.conn())).toEqual(dump(conn));
}, 60_000);

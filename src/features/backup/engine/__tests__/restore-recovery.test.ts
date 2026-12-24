import fs from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { restorePaths } from '../restore-journal';
import { recoverRestore } from '../restore-recovery';
import { createNodeFiles } from '../testing/node-ports';

let root: string;
beforeEach(() => void (root = fs.mkdtempSync(join(tmpdir(), 'notely-rec-'))));
afterEach(() => fs.rmSync(root, { recursive: true }));

const read = (p: string) => (fs.existsSync(p) ? fs.readFileSync(p, 'utf8') : null);

/**
 * Startup states, including those a plain kill cannot produce, such as a lost journal or a damaged
 * database. A copy whose text starts with "bad" does not open.
 */
test.each([
  // journal, live, rollback, failed => outcome, then live, rollback and failed afterwards
  [null, 'new', null, null, 'none', 'new', null, null],
  [null, 'bad', null, null, 'none', 'bad', null, null], // no swap: the gate reports it
  [null, null, 'old', null, 'rolled-back', 'old', null, null],
  [null, 'new', 'old', null, 'none', 'new', null, null],
  [null, 'bad new', 'old', null, 'rolled-back', 'old', null, null],
  [null, 'bad new', 'bad old', null, 'blocked', 'bad new', 'bad old', null],
  [null, null, 'bad old', null, 'blocked', null, 'bad old', null],
  [null, null, 'old', 'bad new', 'rolled-back', 'old', null, null], // killed between the two moves
  [null, 'old', null, 'bad new', 'rolled-back', 'old', null, null], // killed before confirming
  [null, 'bad old', null, 'bad new', 'blocked', 'bad old', null, 'bad new'],
  ['STAGED', 'old', null, null, 'discarded-staging', 'old', null, null],
  ['ACTIVATING', 'old', null, null, 'discarded-staging', 'old', null, null],
  ['ACTIVATING', 'new', 'old', null, 'rolled-back', 'old', null, null],
  ['ACTIVATING', 'new', 'bad old', null, 'confirmed', 'new', null, null],
  ['ACTIVATING', 'bad new', 'bad old', null, 'blocked', 'bad new', 'bad old', null],
  ['ACTIVATED_UNCONFIRMED', 'new', 'old', null, 'confirmed', 'new', null, null],
  ['ACTIVATED_UNCONFIRMED', 'bad new', 'old', null, 'rolled-back', 'old', null, null],
  ['ACTIVATED_UNCONFIRMED', 'bad new', 'bad old', null, 'blocked', 'bad new', 'bad old', null],
  ['CONFIRMED', 'new', 'old', null, 'confirmed', 'new', null, null],
  ['CONFIRMED', 'bad new', 'old', null, 'rolled-back', 'old', null, null],
] as const)(
  'journal %s, live %s, rollback %s, failed %s => %s',
  async (state, live, rollback, failed, outcome, liveAfter, rollbackAfter, failedAfter) => {
    const paths = restorePaths(join(root, 'app.db'), join(root, 'restore'));
    const put = (p: string, text: string | null) => {
      if (text === null) return;
      fs.mkdirSync(join(p, '..'), { recursive: true });
      fs.writeFileSync(p, text);
    };
    put(paths.live, live);
    put(paths.rollback, rollback);
    put(paths.failed, failed);
    put(paths.journal, state && JSON.stringify({ v: 1, planId: 'p', state, createdAt: 1 }));
    const deps = {
      files: createNodeFiles(),
      paths,
      isHealthy: async (p: string) => read(p)?.startsWith('bad') === false,
    };
    // A second launch must reach the same files, whatever the first one did.
    for (const _launch of [1, 2]) {
      const got = await recoverRestore(deps);
      if (_launch === 1 || outcome === 'blocked') expect(got).toBe(outcome);
      expect([read(paths.live), read(paths.rollback), read(paths.failed)]).toEqual([
        liveAfter,
        rollbackAfter,
        failedAfter,
      ]);
      // While blocked the journal stays, because a later launch still needs it.
      expect(fs.existsSync(paths.journal)).toBe(outcome === 'blocked' && state !== null);
    }
  },
);

test('a rollback copy with unsaved write-ahead data is not promoted', async () => {
  const paths = restorePaths(join(root, 'app.db'), join(root, 'restore'));
  fs.mkdirSync(paths.rollbackDir, { recursive: true });
  fs.writeFileSync(paths.live, 'bad');
  fs.writeFileSync(paths.rollback, 'old');
  fs.writeFileSync(`${paths.rollback}-wal`, 'x');
  const isHealthy = async (p: string) => p === paths.rollback;
  expect(await recoverRestore({ files: createNodeFiles(), paths, isHealthy })).toBe('blocked');
  expect([read(paths.live), read(paths.rollback), read(`${paths.rollback}-wal`)]).toEqual([
    'bad',
    'old',
    'x',
  ]);
});

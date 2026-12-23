import fs from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { restorePaths } from '../restore-journal';
import { recoverRestore } from '../restore-recovery';
import { createNodeFiles } from '../testing/node-ports';

let root: string;
beforeEach(() => void (root = fs.mkdtempSync(join(tmpdir(), 'notely-rec-'))));
afterEach(() => fs.rmSync(root, { recursive: true }));

/** Startup states that a plain kill cannot produce, such as a lost journal or a damaged new database. */
test.each([
  // journal, live, rollback, healthy => outcome, live content afterwards, rollback kept
  [null, null, 'old', true, 'rolled-back', 'old', false],
  [null, 'new', 'old', true, 'none', 'new', false],
  [null, 'new', 'old', false, 'none', 'new', true], // keep the only good copy for a later launch
  ['ACTIVATING', 'new', 'old', true, 'rolled-back', 'old', false],
  ['ACTIVATED_UNCONFIRMED', 'new', 'old', false, 'rolled-back', 'old', false],
  ['ACTIVATED_UNCONFIRMED', 'new', null, false, 'confirmed', 'new', false],
  ['CONFIRMED', 'new', 'old', true, 'confirmed', 'new', false],
] as const)(
  'journal %s, live %s, rollback %s, healthy %s',
  async (state, live, rollback, healthy, outcome, left, kept) => {
    const paths = restorePaths(join(root, 'app.db'), join(root, 'restore'));
    const put = (p: string, text: string) => {
      fs.mkdirSync(join(p, '..'), { recursive: true });
      fs.writeFileSync(p, text);
    };
    if (live) put(paths.live, live);
    if (rollback) put(paths.rollback, rollback);
    if (state) put(paths.journal, JSON.stringify({ v: 1, planId: 'p', state, createdAt: 1 }));
    const deps = { files: createNodeFiles(), paths, liveIsHealthy: async () => healthy };
    expect(await recoverRestore(deps)).toBe(outcome);
    expect(fs.readFileSync(paths.live, 'utf8')).toBe(left);
    expect(fs.existsSync(paths.rollback)).toBe(kept);
    expect(fs.existsSync(paths.journal)).toBe(false);
  },
);

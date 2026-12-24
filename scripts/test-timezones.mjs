// TESTING.md section 1: the suite must pass in a DST-observing zone and in Asia/Kolkata.
import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, rmSync } from 'node:fs';

const failed = [];
for (const TZ of ['America/New_York', 'Asia/Kolkata', 'America/Santiago']) {
  console.log(`\n== TZ=${TZ}`);
  // Each zone has its own cache and report: another Jest run at the same time cannot interfere, and
  // a test file that does not even load is named instead of only lowering the number of tests.
  const dir = `node_modules/.cache/test-tz/${TZ.replace('/', '-')}`;
  const report = `${dir}/report.json`;
  mkdirSync(dir, { recursive: true });
  rmSync(report, { force: true });
  const r = spawnSync(
    process.execPath,
    [
      '--disable-warning=ExperimentalWarning',
      'node_modules/jest/bin/jest.js',
      '--selectProjects=data',
      `--cacheDirectory=${dir}/cache`,
      '--json',
      `--outputFile=${report}`,
    ],
    { stdio: ['ignore', 'ignore', 'inherit'], env: { ...process.env, TZ } },
  );
  if (r.status === 0) continue;
  failed.push(TZ);
  try {
    for (const f of JSON.parse(readFileSync(report, 'utf8')).testResults)
      if (f.status !== 'passed') console.error(`FAILED in ${TZ}: ${f.name}\n${f.message}`);
  } catch {
    console.error(`Jest wrote no report in ${TZ}: status ${r.status}, signal ${r.signal}`);
  }
}
if (failed.length) {
  console.error(`\nFailed zones: ${failed.join(', ')}. Reports stay in node_modules/.cache/test-tz.`);
  process.exit(1);
}

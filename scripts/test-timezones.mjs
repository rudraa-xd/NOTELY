// TESTING.md section 1: the suite must pass in a DST-observing zone and in Asia/Kolkata.
import { spawnSync } from 'node:child_process';

for (const TZ of ['America/New_York', 'Asia/Kolkata', 'America/Santiago']) {
  console.log(`\n== TZ=${TZ}`);
  const r = spawnSync(process.execPath, ['node_modules/jest/bin/jest.js', '--selectProjects', 'data'], {
    stdio: 'inherit',
    env: { ...process.env, TZ },
  });
  if (r.status !== 0) process.exit(r.status ?? 1);
}

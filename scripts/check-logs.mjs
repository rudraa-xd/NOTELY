// SECURITY.md section 7: logging goes through core/logger only, which accepts codes and counters.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const walk = (d) =>
  readdirSync(d, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? walk(join(d, e.name)) : [join(d, e.name)],
  );
const bad = [];
for (const f of walk('src')) {
  if (!/\.tsx?$/.test(f) || f.includes('__tests__')) continue;
  const text = readFileSync(f, 'utf8');
  if (/\bconsole\./.test(text) && !f.replaceAll('\\', '/').startsWith('src/core/logger/'))
    bad.push(`${f}: console`);
  if (/from ['"](https?:|@react-native-async-storage)/.test(text)) bad.push(`${f}: forbidden import`);
}
if (bad.length) {
  console.error(bad.join('\n'));
  process.exit(1);
}

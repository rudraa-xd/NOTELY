// Fails if the generated Android project would ship without SQLCipher or with system backup enabled.
import { existsSync, readFileSync } from 'node:fs';

const problems = [];
const read = (f) => (existsSync(f) ? readFileSync(f, 'utf8') : (problems.push(`missing ${f}`), ''));
if (!/^expo\.sqlite\.useSQLCipher=true$/m.test(read('android/gradle.properties')))
  problems.push('expo.sqlite.useSQLCipher is not true in android/gradle.properties');
const manifest = read('android/app/src/main/AndroidManifest.xml');
for (const want of ['android:allowBackup="false"', '@xml/backup_rules', '@xml/data_extraction_rules'])
  if (!manifest.includes(want)) problems.push(`main manifest lacks ${want}`);
for (const f of ['backup_rules', 'data_extraction_rules']) read(`android/app/src/main/res/xml/${f}.xml`);
if (problems.length) {
  console.error(problems.join('\n'));
  process.exit(1);
}
console.log('Native configuration OK: SQLCipher on, system backup off.');

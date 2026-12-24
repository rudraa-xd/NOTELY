// SECURITY.md section 11: checks the merged manifest of a built release APK against the allowlist.
// Usage: npm run audit:manifest [-- path/to/app.apk]
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

const APP_ID = 'app.notely.workspace';
const ALLOWED = new Set([
  'android.permission.POST_NOTIFICATIONS',
  'android.permission.RECEIVE_BOOT_COMPLETED',
  'android.permission.VIBRATE',
  'android.permission.WAKE_LOCK',
  // Declared and held only by this app; keeps androidx dynamic receivers private.
  `${APP_ID}.DYNAMIC_RECEIVER_NOT_EXPORTED_PERMISSION`,
]);

const apk = process.argv[2] ?? 'android/app/build/outputs/apk/release/app-release.apk';
if (!existsSync(apk)) throw new Error(`No APK at ${apk}. Build the release first.`);
const sdk =
  process.env.ANDROID_HOME ??
  (process.platform === 'win32'
    ? join(process.env.LOCALAPPDATA ?? '', 'Android/Sdk')
    : join(homedir(), 'Library/Android/sdk'));
const tools = readdirSync(join(sdk, 'build-tools')).sort((a, b) =>
  a.localeCompare(b, 'en', { numeric: true }),
);
const aapt = join(sdk, 'build-tools', tools.at(-1), process.platform === 'win32' ? 'aapt2.exe' : 'aapt2');
const run = (...a) => execFileSync(aapt, ['dump', ...a, apk], { encoding: 'utf8', maxBuffer: 1 << 26 });

const problems = [];
const permissions = [...run('permissions').matchAll(/uses-permission(?:-sdk-23)?: name='([^']+)'/g)].map(
  (m) => m[1],
);
for (const p of permissions) if (!ALLOWED.has(p)) problems.push(`permission outside the allowlist: ${p}`);

const tree = run('xmltree', '--file', 'AndroidManifest.xml');
const attr = (name) => tree.match(new RegExp(`android:${name}\\([^)]*\\)=(.*)`))?.[1]?.trim();
if (attr('allowBackup') !== 'false') problems.push(`allowBackup is ${attr('allowBackup')}`);
if (attr('debuggable') === 'true') problems.push('debuggable is true');
if (attr('usesCleartextTraffic') === 'true') problems.push('usesCleartextTraffic is true');
if (!attr('dataExtractionRules')) problems.push('dataExtractionRules is missing');
if (!attr('fullBackupContent')) problems.push('fullBackupContent is missing');

/** Components other apps can reach. Anything new here needs a review. */
const exported = [];
let component = null;
for (const line of tree.split('\n')) {
  const e = line.match(/E: (\S+)/);
  if (e)
    component = ['activity', 'activity-alias', 'service', 'receiver', 'provider'].includes(e[1])
      ? { type: e[1] }
      : component;
  if (!component) continue;
  const n = line.match(/android:name\([^)]*\)="([^"]+)"/);
  if (n && !component.name) component.name = n[1];
  const perm = line.match(/android:permission\([^)]*\)="([^"]+)"/);
  if (perm) component.permission = perm[1];
  if (/android:exported\([^)]*\)=true/.test(line)) exported.push(component);
}
console.log('Permissions:', permissions.join(', ') || '(none)');
console.log('Exported components:');
for (const c of exported)
  console.log(`  ${c.type} ${c.name}${c.permission ? ` [guarded by ${c.permission}]` : ''}`);
for (const c of exported)
  if (c.name !== `${APP_ID}.MainActivity` && !c.permission)
    problems.push(`unguarded exported ${c.type}: ${c.name}`);

if (problems.length) {
  console.error(`\nFAILED\n${problems.join('\n')}`);
  process.exit(1);
}
console.log('\nManifest audit passed.');

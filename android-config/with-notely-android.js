const fs = require('fs');
const path = require('path');
const { withAndroidManifest, withDangerousMod } = require('expo/config-plugins');

const DEBUG_MANIFEST = `<manifest xmlns:android="http://schemas.android.com/apk/res/android"
    xmlns:tools="http://schemas.android.com/tools">
    <!-- Metro only. The release manifest must never declare INTERNET (SECURITY.md section 11). -->
    <uses-permission android:name="android.permission.INTERNET" tools:node="replace" />
    <uses-permission android:name="android.permission.SYSTEM_ALERT_WINDOW" tools:node="replace" />
    <application android:usesCleartextTraffic="true" tools:targetApi="28" tools:ignore="GoogleAppIndexingWarning" tools:replace="android:usesCleartextTraffic" />
</manifest>
`;

/** ADR-006 (system backup off, explicit rules) and SECURITY.md section 11 (no network in release). */
module.exports = function withNotelyAndroid(config) {
  config = withAndroidManifest(config, (c) => {
    const app = c.modResults.manifest.application[0];
    Object.assign(app.$, {
      'android:allowBackup': 'false',
      'android:fullBackupContent': '@xml/backup_rules',
      'android:dataExtractionRules': '@xml/data_extraction_rules',
      'android:usesCleartextTraffic': 'false',
    });
    c.modResults.manifest.$['xmlns:tools'] = 'http://schemas.android.com/tools';
    app.$['tools:replace'] =
      'android:allowBackup,android:fullBackupContent,android:dataExtractionRules,android:usesCleartextTraffic';
    return c;
  });
  return withDangerousMod(config, [
    'android',
    (c) => {
      const src = path.join(c.modRequest.platformProjectRoot, 'app/src');
      const xml = path.join(src, 'main/res/xml');
      fs.mkdirSync(xml, { recursive: true });
      for (const f of ['backup_rules.xml', 'data_extraction_rules.xml'])
        fs.copyFileSync(path.join(__dirname, 'res', f), path.join(xml, f));
      for (const variant of ['debug', 'debugOptimized']) {
        fs.mkdirSync(path.join(src, variant), { recursive: true });
        fs.writeFileSync(path.join(src, variant, 'AndroidManifest.xml'), DEBUG_MANIFEST);
      }
      return c;
    },
  ]);
};

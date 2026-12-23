import type { ExpoConfig } from 'expo/config';

/** Merged in by libraries but not needed offline. The release audit fails if any reappears. */
const blockedPermissions = [
  'android.permission.INTERNET',
  'android.permission.ACCESS_NETWORK_STATE',
  'android.permission.ACCESS_WIFI_STATE',
  'android.permission.READ_EXTERNAL_STORAGE',
  'android.permission.WRITE_EXTERNAL_STORAGE',
  'android.permission.SYSTEM_ALERT_WINDOW',
  'android.permission.SCHEDULE_EXACT_ALARM',
  'android.permission.USE_EXACT_ALARM',
  'android.permission.USE_BIOMETRIC',
  'android.permission.USE_FINGERPRINT',
  'android.permission.DETECT_SCREEN_CAPTURE',
  'com.google.android.c2dm.permission.RECEIVE',
];

const config: ExpoConfig = {
  name: 'Notely',
  slug: 'notely',
  version: '0.1.0',
  scheme: 'notely',
  orientation: 'default',
  userInterfaceStyle: 'automatic',
  icon: './assets/icon.png',
  platforms: ['android'],
  android: {
    package: 'app.notely.workspace',
    versionCode: 1,
    allowBackup: false,
    blockedPermissions,
    adaptiveIcon: {
      backgroundColor: '#2F5BEA',
      foregroundImage: './assets/adaptive-icon.png',
      monochromeImage: './assets/adaptive-icon.png',
    },
  },
  plugins: [
    'expo-router',
    ['expo-sqlite', { useSQLCipher: true, enableFTS: false }],
    ['expo-secure-store', { configureAndroidBackup: false }],
    ['expo-notifications', { color: '#2F5BEA' }],
    [
      'expo-splash-screen',
      {
        image: './assets/splash-icon.png',
        imageWidth: 96,
        backgroundColor: '#FFFFFF',
        dark: { backgroundColor: '#0E0F11', image: './assets/splash-icon.png' },
      },
    ],
    './android-config/with-notely-android.js',
  ],
  experiments: { typedRoutes: false },
};

export default config;

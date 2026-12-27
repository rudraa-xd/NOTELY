# PERFORMANCE.md — Size, memory and background work

> Measured 2026-12-27 on macOS. Device: one emulator (`android-37.1`, arm64, 2 GB RAM, software graphics), release builds signed with the debug key. **No physical phone and no battery measurement.** Baseline: `17136d7`.

## 1. Personal ARM64 build
The universal APK carries the native libraries four times. For one 64-bit ARM phone build only that ABI. The same `reactNativeArchitectures` property drives React Native, Expo modules and `notely-sodium`.

```bash
npx expo prebuild --platform android --clean
cd android && ./gradlew assembleRelease -PreactNativeArchitectures=arm64-v8a \
  -Pexpo.gif.enabled=false -Pexpo.webp.enabled=false \
  -Pandroid.enableShrinkResourcesInReleaseBuilds=true
```

On Windows use `.\gradlew.bat` with the same flags on one line. Output: `android/app/build/outputs/apk/release/app-release.apk`. The three extra flags drop the GIF and animated-image libraries the app does not use (0.85 MB) and unused library resources (0.82 MB). The universal build (`./gradlew assembleRelease`) is unchanged and remains the one to hand to others. `./gradlew bundleRelease` also works and needs no cloud service.

## 2. Size
| | Before | After |
|---|---|---|
| Universal APK | 103.2 MB | 102.9 MB |
| ARM64 APK | 34.0 MB | 31.9 MB |
| JavaScript (Hermes) bundle | 3.61 MB | 3.25 MB |
| App bundle (AAB) | 76.1 MB | 76.0 MB |
| ARM64 phone download from the AAB (`bundletool get-size`) | 14.3 MB | 14.2 MB |

In the 31.9 MB ARM64 APK the largest parts are React Native, SQLCipher's `libcrypto`, the JavaScript bundle and Hermes. Native libraries are stored uncompressed (`useLegacyPackaging=false`), so they load without being unpacked on the phone; compressing them would shrink the file and grow the installed app.

## 3. Memory and speed
Data set: 5,001 notes, 20 habits, 50,000 check-ins (`NOTELY_LARGE_OUT=<file> npx jest fixtures -t B-03`, passphrase in the test harness). Memory is total PSS from `dumpsys meminfo`; cold start is the median `TotalTime` of ten `am start -W` runs (time to the first frame).

| | Before | After |
|---|---|---|
| Cold start, with data | 218 ms | 211 ms |
| Idle, empty / with data | 72 / 91 MB | 71 / 90 MB |
| After visiting all tabs and statistics | 134 MB | 133 MB |
| After 25 swipes through notes | 184 MB | 170 MB |
| After 30 editor open and close cycles | 167 MB | 158 MB |
| Restore peak / create and verify peak | 224 / 257 MB | 224 / 267 MB |
| Scrolling notes, slow frames | 0.3% | 0.1% |

Single runs; differences of about 10 MB or 10 ms are within the noise. Memory levels off across repeated editor cycles, so no leak was seen. Backup memory is mostly the Argon2id work area, which is deliberate and unchanged. A `windowSize` of 7 saved no more memory than 11 in repeated scroll runs, so 11 is used.

## 4. Idle and background
No polling, timers, services, scheduled jobs or wake locks were found. The only scheduled item is one alarm when backup reminders are switched on. CPU over 60 s: 0.3 to 0.7 s idle in the foreground (noisy between runs), under 0.05 s in the background. Nothing was changed here.

## 5. Not measured
Battery drain, a physical phone, the notes search time on a release build, and navigation timing beyond the frame statistics above.

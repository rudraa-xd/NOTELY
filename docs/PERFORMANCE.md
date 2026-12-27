# PERFORMANCE.md — Size, list memory and background work

> Measured 2026-12-27 and 28 on macOS. **Emulator only** (`android-37.1`, arm64, 2 GB RAM, software graphics), release builds signed with the debug key. **Nothing was run on a physical phone, and battery drain was not measured.** "Before" is `main` at `17136d7`.

## 1. Release builds
Universal APK, for wide device compatibility (default, unchanged):

```bash
npx expo prebuild --platform android --clean
cd android && ./gradlew assembleRelease
```

ARM64-only APK, for a personal 64-bit ARM phone:

```bash
npx expo prebuild --platform android --clean
cd android && ./gradlew assembleRelease -PreactNativeArchitectures=arm64-v8a \
  -Pexpo.gif.enabled=false -Pexpo.webp.enabled=false \
  -Pandroid.enableShrinkResourcesInReleaseBuilds=true
```

On Windows use `.\gradlew.bat` with the same flags on one line. Output: `android/app/build/outputs/apk/release/app-release.apk`. It does not install on 32-bit or x86 devices.

- `reactNativeArchitectures` filters React Native, Expo modules and `notely-sodium`: in a clean build every native compile task ran for `arm64-v8a` only, and the APK holds only `lib/arm64-v8a`, including `libnotely_sodium.so`.
- The other three flags drop two image libraries for GIF and animated WebP, which the app does not show, and unused library resources. They are passed on the command line; no committed configuration changes.
- Resource shrinking was checked on the Android 17 emulator only. Android 11 and older were not tried.

`./gradlew bundleRelease` also works locally.

## 2. Size
No code in this change affects size. The ARM64 figures come from the build command.

| Build | Size |
|---|---|
| Universal APK (four ABIs) | 103.2 MB, same before and after |
| ARM64 APK, ABI property only | 34.0 MB |
| ARM64 APK, with the three extra flags | 32.3 MB |
| App bundle (AAB) | 76.1 MB, same before and after |
| Estimated ARM64 download from the AAB (`bundletool get-size`) | 14.3 MB, same before and after |

## 3. List memory
The code change is `windowSize={11}` on the Notes and Tasks lists (the React Native default is 21).

Data set: 5,001 notes, 3,000 open tasks, 20 habits, 50,000 check-ins. Forty swipes down each list, three rounds alternating between the two ARM64 builds. Memory is total PSS from `dumpsys meminfo`.

| | Before | After |
|---|---|---|
| Notes: memory after scrolling | 534 to 545 MB | 513 to 520 MB |
| Notes: growth while scrolling | 105 to 116 MB | 84 to 91 MB |
| Tasks: memory after scrolling | 689 to 696 MB | 541 to 545 MB |
| Tasks: growth while scrolling | 238 to 247 MB | 95 to 99 MB |
| Slow frames, Notes | 1.3 to 8.3% | 0.2 to 2.8% |
| Slow frames, Tasks | 0.2 to 0.4% | 0.1 to 0.2% |

Frame figures vary too much to claim smoother scrolling; they show no regression.

One full pass of the same data set through each build:

| | Before | After |
|---|---|---|
| Cold start to first frame, median of ten | 249 ms | 245 ms |
| Idle | 450 MB | 443 MB |
| After all tabs and statistics | 546 MB | 516 MB |
| After 30 editor open and close cycles | 587 MB | 574 MB |
| Restore peak | 229 MB | 226 MB |
| Backup create and verify peak | 615 MB | 591 MB |

Differences of a few tens of MB or ms between single runs are within noise. Restore runs on an empty app; the other rows include the memory in section 4.

## 4. Known limit: many overdue tasks
The high idle figure comes from this data set: about 1,500 of its tasks are overdue, and Today lists every overdue task without virtualization. This was so before and is not changed here.

## 5. Background work
No polling, repeating timers, services, scheduled jobs or wake locks were found. The one scheduled item is an alarm when backup reminders are on. Over 60 s the app used under 1 s of CPU idle in the foreground and under 0.2 s in the background, in both builds. No battery claim follows from this.

## 6. Not measured
Battery drain, any physical phone, notes search time on a release build, screen transition time.

## 7. Method
The notes and habits come from the large backup test (`NOTELY_LARGE_OUT=<file> npx jest fixtures -t B-03`, passphrase in the test harness), restored on the emulator. The 3,000 tasks were added to that test in a scratch copy and are not committed.

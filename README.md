# Notely (working title)

Lightweight, **offline-first** personal productivity workspace for Android, inspired by Notion but intentionally small: tasks, habits, notes, weekly planner, statistics, and a first-class **encrypted manual backup & restore**. No account, no backend, no cloud sync, no telemetry, no ads, no third-party AI.

> **Status: first complete build, in review.** It runs on an Android emulator. It has not been tested on a physical phone and there is no signed release yet. What is left: [docs/HANDOFF.md](docs/HANDOFF.md) · progress: [TASKS.md](TASKS.md). Encryption licenses: [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md).

## Features (MVP)
Dashboard · Tasks · Notes (folders, tags, search, pin, archive, Markdown basics) · Habits (weekly schedules, streaks, history) · Planner (weekly, recurring) · Statistics · Settings · **Backup & Restore** (passphrase-encrypted `.notelybak` file saved where *you* choose; local reminders counted from your last *verified* backup; replace-all restore). Details: [docs/PRD.md](docs/PRD.md).

## Privacy and security in one minute
- Works fully offline; no network calls at runtime; release build must not request internet access.
- App data is stored in an SQLCipher-encrypted database and the app **refuses to open data if encryption is unavailable**.
- Backups use a passphrase you choose (min 12 characters) with Argon2id + XChaCha20-Poly1305 from official libsodium ([ADR-020](docs/DECISIONS.md#adr-020)). **If you lose the passphrase the backup cannot be recovered.**
- Android cloud backup is disabled on purpose: **without your own backup file, a reinstall or factory reset loses your data.**
- Notes are not a password vault; hidden notes are not secure. Full model: [docs/SECURITY.md](docs/SECURITY.md). No claim of zero vulnerabilities is made.

## Known limitations
- A lost backup passphrase cannot be recovered by anyone.
- Phone-switching apps from some manufacturers may ignore Android's backup exclusion.
- Reminders are approximate; Android decides the exact moment.
- Notes are not a password vault, and nothing is hidden from someone using your unlocked phone.
- Crossing time zones can repeat or skip a calendar day for habits.
- Android only.

## Stack
Expo SDK 58 (React Native 0.88), TypeScript, Expo Router, Expo SQLite (SQLCipher), Drizzle ORM, Zustand, Zod, date-fns, Jest. Exact versions: [docs/TECH_STACK.md](docs/TECH_STACK.md).

## Local development (everything runs on your computer)
No Expo Go, no EAS, no Expo Snack, no cloud IDE or hosted build. GitHub is used only for source control and review. Packages are downloaded from registries during setup; the finished app never needs internet.

**One-time setup on Windows** (versions to install are recorded in [docs/TECH_STACK.md §2](docs/TECH_STACK.md#2-local-toolchain) — do not guess them):
1. Enable virtualization + Windows Hypervisor Platform; enable long paths; use a short path such as `C:\dev\ls`.
2. Install Git, a Node version manager (`fnm`/`nvm-windows`) + the recorded Node, the recorded JDK, Android Studio.
3. Android Studio → SDK Manager (SDK Platform, Build-Tools, cmdline-tools, Platform-Tools, Emulator, NDK as recorded) and Device Manager → create AVDs (Pixel-class x86_64, 4 GB RAM; plus a 2 GB low-end AVD).
4. Set `ANDROID_HOME` and `JAVA_HOME`, add `platform-tools` and `emulator` to Path, open a new PowerShell, verify `node -v`, `java -version`, `adb version`, `emulator -list-avds`.

**On macOS:** install the recorded Node, `brew install openjdk@17` and Android Studio, then set `JAVA_HOME` to `/opt/homebrew/opt/openjdk@17/libexec/openjdk.jdk/Contents/Home` and `ANDROID_HOME` to `~/Library/Android/sdk`.

**Build and run from a clean clone** (tested on macOS; not yet on Windows):
```powershell
git clone <repo-url> C:\dev\ls ; cd C:\dev\ls
npm ci
npx expo-doctor
npx expo prebuild --platform android --clean   # android/ is generated, never committed
npx expo run:android                           # local Gradle dev build → emulator or USB device
npm run verify                                 # typecheck + lint + tests (required before every PR)
```
Later sessions: `npx expo start --dev-client` (add `adb reverse tcp:8081 tcp:8081` if needed). Local release APK: `cd android; .\gradlew.bat assembleRelease`, then `npm run audit:manifest`. Until a release key is set up outside the repo, that APK carries the debug signature and must not be published. Troubleshooting table: [docs/TECH_STACK.md §7](docs/TECH_STACK.md#7-troubleshooting).
Emulator guidance: use x86_64 images; API 30, 31/32 and 33+ for backup-rule tests; a physical device for biometrics, notifications and performance.

## Team workflow
Two developers: Dev A (data/engines/backup; also holds the Integration Owner responsibility) and Dev B (UI/platform). Feature branches and PRs; nobody approves their own PR (A's PRs are approved by B, B's by A); no direct commits to `main`: [docs/COLLABORATION.md](docs/COLLABORATION.md). AI agents must follow [AGENTS.md](AGENTS.md).

## Documentation map
[BRAIN](BRAIN.md) · [AGENTS](AGENTS.md) · [TASKS](TASKS.md) · [CHANGELOG](CHANGELOG.md) · [PRD](docs/PRD.md) · [ARCHITECTURE](docs/ARCHITECTURE.md) · [TECH_STACK](docs/TECH_STACK.md) · [DATABASE](docs/DATABASE.md) · [SCHEMA](docs/SCHEMA.md) · [DESIGN](docs/DESIGN.md) · [SECURITY](docs/SECURITY.md) · [ROADMAP](docs/ROADMAP.md) · [COLLABORATION](docs/COLLABORATION.md) · [API-CONTRACTS](docs/API-CONTRACTS.md) · [TESTING](docs/TESTING.md) · [DECISIONS](docs/DECISIONS.md) · [PROJECT-REFERENCE](docs/PROJECT-REFERENCE.md) · [HANDOFF](docs/HANDOFF.md) · [BACKUP_FORMAT](docs/BACKUP_FORMAT.md) · [BACKUP_RESTORE](docs/BACKUP_RESTORE.md)

## License
To be chosen by the Integration Owner in Phase 5 (must be compatible with all dependency licenses).

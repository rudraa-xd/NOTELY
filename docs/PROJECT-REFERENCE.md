# PROJECT-REFERENCE.md — Development guide and conventions

> Owner: A (IO) · Updated: 2026-12-16. This file complements, and never restates, the detail docs. If something is defined elsewhere it is linked.

## 1. Orientation
Start: [../README.md](../README.md) → [../BRAIN.md](../BRAIN.md) → [../TASKS.md](../TASKS.md). Requirements [PRD.md](PRD.md) · layers [ARCHITECTURE.md](ARCHITECTURE.md) · data [DATABASE.md](DATABASE.md)/[SCHEMA.md](SCHEMA.md) · interfaces [API-CONTRACTS.md](API-CONTRACTS.md) · backup [BACKUP_FORMAT.md](BACKUP_FORMAT.md)/[BACKUP_RESTORE.md](BACKUP_RESTORE.md) · security [SECURITY.md](SECURITY.md) · process [COLLABORATION.md](COLLABORATION.md)/[ROADMAP.md](ROADMAP.md)/[TESTING.md](TESTING.md) · environment [TECH_STACK.md](TECH_STACK.md) · UI [DESIGN.md](DESIGN.md) · why [DECISIONS.md](DECISIONS.md).

<a id="glossary"></a>
## 2. Glossary
| Term | Meaning |
|---|---|
| Dev A / Dev B / IO | Developer A / Developer B / Integration Owner — IO is a responsibility held by Dev A (two developers only; nobody approves their own PR) |
| Exported vs device-only | table classification for backups ([ADR-011](DECISIONS.md#adr-011)) |
| `Id`, `EpochMs`, `LocalDate`, `WeekdayMask` | primitives in [SCHEMA.md §1](SCHEMA.md#1-primitive-types) |
| Task | one-off item with optional due date (`tasks`) |
| Planner item | scheduled activity or recurring chore (`planner_items`); kind `activity` or `task` |
| Check-in | a `habit_checkins` row = habit done on a local day |
| Occurrence | a planner item on a specific date (derived) |
| Archive (note/habit) | hidden from active lists, data retained |
| Hidden / Locked note | post-MVP: list visibility flag / encrypted note (design only) |
| Backup archive / `.notelybak` | encrypted file, [BACKUP_FORMAT.md](BACKUP_FORMAT.md) |
| Export / Verify / Restore | write archive / authenticate+decrypt an archive / replace-all from archive |
| `lastExportAt` / `lastVerifiedAt` | [ADR-008](DECISIONS.md#adr-008); reminders count from `lastVerifiedAt` |
| Staging DB | encrypted temporary DB built during restore |
| Recovery backup | optional backup of current data made right before restore |
| DbGate | fail-closed database opener ([API-CONTRACTS.md C-12](API-CONTRACTS.md#c-12)) |
| Spike (S-n) | time-boxed verification task in Phase 0 |
| CNG | Continuous Native Generation (`android/` generated, not committed) |
| Dev build | locally built Android app with native modules (not Expo Go) |

## 3. Code conventions
- TypeScript: `strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, no `any` (use `unknown` + Zod), no non-null `!` without a comment.
- Files: `kebab-case.ts`; components `PascalCase.tsx`; one exported public surface per folder via `index.ts` for services only; default exports only for route files.
- Boundaries: see [ARCHITECTURE.md §2](ARCHITECTURE.md#2-layers-dependency-direction--only). Services return `Result`; validation at boundaries with Zod; no `Date`/clock access outside `core/time`; no ID generation outside `core/ids`.
- SQL: parameterized only; schema in Drizzle; importer raw SQL ([ADR-016](DECISIONS.md#adr-016)).
- Logging: `core/logger` codes only ([SECURITY.md §7](SECURITY.md#7-logs-clipboard-screenshots-exports)).
- Errors surface as `AppError.code`; UI maps codes to fixed copy.
- Comments explain why, not what. No dead code or speculative hooks.

## 4. Checklists
**Add a table or column (Dev A, `contract/` PR):** DATABASE.md · SCHEMA.md · Drizzle schema + migration · `BACKUP_TABLE_REGISTRY` + class · serializer + upcaster + fixture · BACKUP_FORMAT.md §4 list (if exported) · round-trip test · CHANGELOG.
**Add a service method:** API-CONTRACTS.md + `src/core/contracts` (IO) → implementation + tests (A) → UI usage (B).
**Add a preference:** SCHEMA.md §3 + registry with `portable` flag (IO) → UI (B).
**Add a dependency:** acceptance form in PR → IO approval → TECH_STACK.md row → lockfile by IO.
**Add a screen:** route in `src/app` (B) → feature UI → design-system components only.
**Change a decision:** new ADR superseding the old; IO approval.

## 5. Definition of done
Acceptance criteria met · tests added and `npm run verify` green · docs updated (this includes BRAIN.md current state, TASKS.md, CHANGELOG.md) · no unrelated changes · ownership respected · agent report provided ([AGENTS.md §3](../AGENTS.md)).

## 6. Command cheat sheet (PowerShell; scripts created in P1-01)
`npm ci` · `npm run verify` · `npm test -- <pattern>` · `npx expo-doctor` · `npx expo prebuild --platform android --clean` · `npx expo run:android` · `npx expo start --dev-client` · `adb devices` · `adb reverse tcp:8081 tcp:8081` · `adb logcat` (never share logs containing user data). Full list: [TECH_STACK.md §5](TECH_STACK.md#5-build-commands).

## 7. Known limitations (to repeat in README at release)
No recovery for lost backup passphrase · OEM device-transfer tools may ignore backup exclusions · notification timing is approximate and OS-dependent · notes are not a vault, hidden notes are not secure · time-zone travel can duplicate/skip a calendar day for habits · search leaves out archived notes · Android only.

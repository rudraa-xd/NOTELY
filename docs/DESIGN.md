# DESIGN.md — Design principles, tokens, components

> Owner: B (authors) · reviewed and approved by A (IO) · Updated: 2026-12-16. All values are tokens in `src/design-system/tokens.ts`; screens never hardcode colors, sizes or fonts. Contrast values must be checked with a contrast tool during P1-05.

## 1. Principles
Calm and fast · low power (no heavy animation libraries, no continuous animations, dark theme friendly to OLED) · offline always (no remote assets/fonts; system font) · one primary action per screen · destructive actions are explicit and never one tap · honest security language (no "secure" for hidden notes; no "backup is safe") · thumb-reachable controls.

## 2. Color tokens (semantic; light / dark)
| Token | Light | Dark | Use |
|---|---|---|---|
| `bg` | #FFFFFF | #0E0F11 | screen background |
| `surface` | #F4F5F7 | #17181B | cards, sheets |
| `surfaceAlt` | #E9EBEF | #202226 | inputs, chips |
| `text` | #14161A | #ECEEF1 | primary text |
| `textMuted` | #565C66 | #A3A9B3 | secondary text |
| `border` | #D5D9E0 | #2C2F35 | dividers |
| `primary` | #2F5BEA | #7C9BFF | primary actions |
| `onPrimary` | #FFFFFF | #0E0F11 | text on primary |
| `success` | #177A41 | #4CC38A | completed, streak |
| `warning` | #9A5B00 | #F0B34A | overdue backup, caution |
| `danger` | #C62828 | #FF6B6B | destructive |
| `priorityLow/Med/High` | #4F5EB5/#9A5B00/#C62828 | #9FA8DA/#F0B34A/#FF6B6B | task priority (always with text/icon, never color alone) |
Targets: text/background contrast ≥ 4.5:1, large text/icons ≥ 3:1. Checked by `src/design-system/__tests__/contrast.test.ts`. The first light values for `success` (#1E8E4E), `warning` (#B26A00) and `priorityLow` (#5C6BC0) were below 4.5:1 on some surfaces and were darkened on 2026-12-24.

## 3. Spacing, shape, elevation
4-pt scale: `s0=0, s1=4, s2=8, s3=12, s4=16, s5=24, s6=32, s7=48`. Radii: `sm=6, md=12, lg=20, pill=999`. Minimum touch target 48 × 48 dp. Elevation: borders instead of shadows by default.

## 4. Typography (system font stack only)
| Token | Size/Line | Weight |
|---|---|---|
| `display` | 28/34 | 700 |
| `title` | 22/28 | 600 |
| `heading` | 18/24 | 600 |
| `body` | 16/24 | 400 |
| `bodySmall` | 14/20 | 400 |
| `caption` | 12/16 | 400 |
Respect system font scaling up to 200% without clipping; no custom font files in MVP.

## 5. Components (design-system, B)
`Screen`, `AppBar`, `Text`, `Button` (primary/secondary/danger/ghost), `IconButton`, `TextField` (with secure-entry + paste support), `Checkbox`, `Switch`, `SegmentedControl`, `Chip`, `ListItem`, `Card`, `ProgressBar`, `WeekStrip`, `HabitCheckRow`, `EmptyState`, `BottomSheet`, `Dialog`, `DestructiveConfirmDialog` (supports typed confirmation), `Banner` (info/warning/danger), `Snackbar`. Icons from a locally bundled set (no remote). Components are presentational: props in, callbacks out; no data access.

## 6. Navigation
Bottom tabs: **Today** (dashboard), **Tasks**, **Notes**, **Habits**, **Planner**; Statistics and Settings reachable from Today and a header action. Stack screens for editors and Backup & Restore. Back always returns to the prior context; no hidden gestures required.

## 7. Interaction rules
Optimistic UI only for check-ins/toggles with rollback on error; every list has an empty state; loading states for any operation > 300 ms; long operations (backup/restore) show progress, allow cancel where safe, and keep the screen awake only while running; error messages use plain language and map `AppError.code` to fixed copy (no raw messages).

## 8. Accessibility
Labels for all controls, 48 dp targets, state not conveyed by color alone, supports TalkBack navigation order, reduced motion respected, focus management in dialogs.

## 9. Fixed copy for blocking states and backup screens
| Situation | Copy |
|---|---|
| `ENCRYPTION_UNAVAILABLE` | "Secure storage is not available in this build, so the app has stopped to protect your data. Reinstall the official build." |
| `PLAINTEXT_DB_REFUSED` | "An unencrypted database was found. The app will not open it. Restore from a backup or erase and start fresh." |
| `KEY_MISSING` | "This device no longer has the key for the stored data. Restore from a backup, or erase and start fresh." |
| `MIGRATION_FAILED` | "The data could not be upgraded. Your data was not changed. Please update the app or restore from a backup." |
| `RESTORE_RECOVERY_FAILED` | "A restore did not finish, and Notely could not open the data from before or after it. Nothing was deleted. Try again, or restart your phone." |
Backup and restore wording is normative in [BACKUP_RESTORE.md §9](BACKUP_RESTORE.md#9-ui-copy-rules).

## 10. Backup screens (B)
**Backup & Restore home:** status block (last backup saved / last verified, never "safe"), overdue `Banner`, buttons Create backup · Verify a backup file · Restore from backup, Reminder settings (interval picker, permission state), Android-backup-off note. **Create:** offline guidance → passphrase ×2 with permanent-loss warning (`FLAG_SECURE` if approved) → progress → destination picker → result. **Restore:** pick file → inspect summary → storage check → passphrase → staging progress → review (restore vs delete counts) → recovery-backup offer → typed confirmation → progress → result.

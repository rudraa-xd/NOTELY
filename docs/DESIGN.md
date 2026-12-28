# DESIGN.md — Design principles, tokens, components

> Owner: B (authors) · reviewed and approved by A (IO) · Updated: 2026-12-16. All values are tokens in `src/design-system/tokens.ts`; screens never hardcode colors, sizes or fonts. Contrast values must be checked with a contrast tool during P1-05.

## 1. Principles

Calm and fast · low power (no heavy animation libraries, no continuous animations, dark theme friendly to OLED) · offline always (no remote assets/fonts; system font) · one primary action per screen · destructive actions are explicit and never one tap · honest security language (no "secure" for hidden notes; no "backup is safe") · thumb-reachable controls.

## 2. Brand and color tokens

Approved brand values (`brand` in `tokens.ts`):

| Name          | Value   |
| ------------- | ------- |
| Brand orange  | #E85002 |
| Primary black | #000000 |
| Light gray    | #A7A7A7 |
| White         | #F9F9F9 |
| Gray          | #646464 |
| Dark gray     | #333333 |

Logo ("Tick N"): an N whose last stroke rises like a tick, brand orange, round caps. It sits on black in the launcher icon and alone on the screen background in the splash. Source geometry, 108 × 108: `M26 80V34L56 76L84 26`, stroke 13.

Brand gradient: #000000 → #C10801 → #F16001 → #D9C3AB. It appears once, as the short rule under the date on Today (`BrandAccent`). Never on cards or buttons, never behind text.

### Visual direction: dark liquid glass

Translucent layers over still pools of orange and red light, with a bright rim on each upper edge. The light sits behind every screen, because glass over plain black looks flat. There is no blur. Orange marks only the selected state and the main action. The light theme uses the same layers in white.

- One recipe, `glass(colors)` in `tokens.ts`, for cards, panels, chips, secondary buttons, the tab bar and segmented tracks. Dialogs and bottom sheets are solid (`elevated`) with the same border and sheen, so text never sits over a scrim.
- No blur, images or looping animation. Rows in lists stay plain; a section gets one `Panel`, and the Notes and Tasks lists have none.

The identity is dark-first: the dark theme is the reference and the light theme is designed alongside it. The theme still follows the system setting unless the user picks one.

| Token                     | Light                       | Dark                        | Use                                                                         |
| ------------------------- | --------------------------- | --------------------------- | --------------------------------------------------------------------------- |
| `bg`                      | #F9F9F9                     | #000000                     | screen background                                                           |
| `surfaceAlt`              | #E6E6E6                     | #222222                     | inputs, chips, tracks                                                       |
| `elevated`                | #F9F9F9                     | #111111                     | dialogs and sheets                                                          |
| `glass` / `glassBorder`   | white 72% / black 9%        | white 8% / white 14%        | glass surfaces and their edge                                               |
| `highlight`               | white 90%                   | white 6%                    | sheen on a surface's top edge                                               |
| `rim`                     | white                       | white 28%                   | brighter top border of a surface                                            |
| `bar`                     | white 95%                   | near-black 94%              | the floating tab bar, which rows scroll under                               |
| `glow` / `glowDeep`       | orange 16% / red 9%         | orange 20% / red 22%        | the still light behind every screen                                         |
| `accentGlass`             | orange 13%                  | orange 24%                  | capsule behind the selected tab or segment                                  |
| `text`                    | #000000                     | #F9F9F9                     | primary text                                                                |
| `textMuted`               | #646464                     | #A7A7A7                     | secondary text                                                              |
| `border`                  | #A7A7A7                     | #646464                     | borders, dividers                                                           |
| `primary`                 | #E85002                     | #E85002                     | primary buttons, FAB, selected chips and days, checkboxes, progress, charts |
| `onPrimary`               | #000000                     | #000000                     | text on orange (white on orange is only 3.6:1)                              |
| `primaryText`             | #B23D00                     | #FF7A33                     | orange used as text: active tab, selected segment, quiet buttons            |
| `success`                 | #1B6E3C                     | #5FD08A                     | success messages                                                            |
| `warning`                 | #755500                     | #F2C94C                     | overdue backup, caution                                                     |
| `danger`                  | #C10801                     | #FF7A7A                     | destructive and error text, borders, quiet delete buttons                   |
| `dangerFill` / `onDanger` | #C10801 / #F9F9F9           | same                        | filled destructive buttons                                                  |
| `inverse` / `onInverse`   | #333333 / #F9F9F9           | #F9F9F9 / #000000           | snackbar                                                                    |
| `priorityLow/Med/High`    | #646464 / #755500 / #C10801 | #A7A7A7 / #F2C94C / #FF7A7A | task priority (always with text or icon, never color alone)                 |

`surfaceAlt`, `primaryText` and the semantic colors are tints or shades chosen for contrast. Targets: text ≥ 4.5:1 on every surface, indicators ≥ 3:1. Checked by `src/design-system/__tests__/contrast.test.ts`, including text on glass over the glow and the sheen.

## 3. Spacing, shape, elevation

4-pt scale: `s0=0, s1=4, s2=8, s3=12, s4=16, s5=24, s6=32, s7=48`. Radii: `sm=6, md=12, lg=20, xl=28, pill=999`. Minimum touch target 48 × 48 dp. Elevation: borders instead of shadows by default; only the FAB casts a soft orange shadow.

## 4. Typography (system font stack only)

| Token                                                                                 | Size/Line | Weight |
| ------------------------------------------------------------------------------------- | --------- | ------ |
| `display`                                                                             | 30/36     | 700    |
| `title`                                                                               | 22/28     | 600    |
| `heading`                                                                             | 18/24     | 600    |
| `body`                                                                                | 16/24     | 400    |
| `bodySmall`                                                                           | 14/20     | 400    |
| `caption`                                                                             | 12/16     | 400    |
| Respect system font scaling up to 200% without clipping; no custom font files in MVP. |

## 5. Components (design-system, B)

`Screen`, `AppBar`, `Text`, `Button` (primary/secondary/danger/ghost/dangerQuiet), `BrandAccent`, `IconButton`, `TextField` (with secure-entry + paste support), `Checkbox`, `Switch`, `SegmentedControl`, `Chip`, `ListItem`, `Card`, `ProgressBar`, `WeekStrip`, `HabitCheckRow`, `EmptyState`, `BottomSheet`, `Dialog`, `DestructiveConfirmDialog` (supports typed confirmation), `Banner` (info/warning/danger), `Snackbar`, `Panel`, `GlassTabBar`, `PressableScale`. Icons from a locally bundled set (no remote). Components are presentational: props in, callbacks out; no data access.

## 6. Navigation

A floating glass tab bar that content scrolls under; its capsule stretches and slides to the selected tab, and the screens shift. Swiping across a tab screen opens its neighbour, and dragging along the bar carries the capsule. It hides while the keyboard is open. Tabs: **Today** (dashboard), **Tasks**, **Notes**, **Habits**, **Planner**; Statistics and Settings reachable from Today and a header action. Stack screens for editors and Backup & Restore. Back always returns to the prior context; no hidden gestures required.

## 7. Interaction rules

Optimistic UI only for check-ins/toggles with rollback on error; every list has an empty state; loading states for any operation > 300 ms; long operations (backup/restore) show progress, allow cancel where safe, and keep the screen awake only while running; error messages use plain language and map `AppError.code` to fixed copy (no raw messages).

**Motion:** the tab capsule and segment thumb slide to the new choice, stretching on the way and never passing the ends. Tab screens shift. Buttons, chips, cards and the FAB shrink slightly while pressed. It runs on the native driver only when touched. Motion is quick: a tab change takes about a tenth of a second, opening a screen a fifth, popups and sheets 140 ms, checkboxes tick before the write finishes, and a flick scrolls farther than the Android default. With reduced motion nothing moves, and a press dims the control.

## 8. Accessibility

Labels for all controls, 48 dp targets, state not conveyed by color alone, supports TalkBack navigation order, reduced motion respected, focus management in dialogs.

## 9. Fixed copy for blocking states and backup screens

| Situation                                                                                             | Copy                                                                                                                                           |
| ----------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| `ENCRYPTION_UNAVAILABLE`                                                                              | "Secure storage is not available in this build, so the app has stopped to protect your data. Reinstall the official build."                    |
| `PLAINTEXT_DB_REFUSED`                                                                                | "An unencrypted database was found. The app will not open it. Restore from a backup or erase and start fresh."                                 |
| `KEY_MISSING`                                                                                         | "This device no longer has the key for the stored data. Restore from a backup, or erase and start fresh."                                      |
| `MIGRATION_FAILED`                                                                                    | "The data could not be upgraded. Your data was not changed. Please update the app or restore from a backup."                                   |
| `RESTORE_RECOVERY_FAILED`                                                                             | "A restore did not finish, and Notely could not open the data from before or after it. Nothing was deleted. Try again, or restart your phone." |
| Backup and restore wording is normative in [BACKUP_RESTORE.md §9](BACKUP_RESTORE.md#9-ui-copy-rules). |

## 10. Backup screens (B)

**Backup & Restore home:** status block (last backup saved / last verified, never "safe"), overdue `Banner`, buttons Create backup · Verify a backup file · Restore from backup, Reminder settings (interval picker, permission state), Android-backup-off note. **Create:** offline guidance → passphrase ×2 with permanent-loss warning (`FLAG_SECURE` if approved) → progress → destination picker → result. **Restore:** pick file → inspect summary → storage check → passphrase → staging progress → review (restore vs delete counts) → recovery-backup offer → typed confirmation → progress → result.

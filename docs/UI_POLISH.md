# UI polish plan (built, last items in review)

> Based on emulator screenshots at normal and 1.5 text size and in dark theme (Android 17, 2026-12-27), and on a look at the code. No new features and no architecture changes. Do it on a new branch from `main` after pull request 1 is decided.

## First: things that get in the way
1. *(Done)* **Load and error states.** List screens read only `data` from `useQuery`, so a failed load has no message. Show a short message with "Try again".
2. *(Done)* **Planner.** Seven "Nothing planned" blocks push today below the fold. Collapse empty days to one line and open the week at today.
3. *(Done)* **Erase all data** looks like an ordinary link. Give it the danger colour and space from the rows above.
4. *(Done; TalkBack not yet listened to)* **Accessibility pass.** Run TalkBack over the five tabs, the note editor and restore. Check the names of the editor toolbar buttons and the week strips, and that touch targets are at least 48 dp.

## Second: screen by screen
5. *(Done)* **Dashboard and navigation.** Tighten the empty Today view (three "nothing" lines), and keep one way into Statistics and Settings each.
6. *(Done)* **Task and habit rows.** Show a priority label only when it is not Medium, and keep the amber colour for overdue or high priority. Give habit rows a small view of the week.
7. *(In review)* **Notes editor.** Label the heading button "H" instead of "#", make the read/edit switch clearer, and show that the note is saved.
8. *(In review)* **Empty states.** Use one pattern: icon, one sentence, one button. Habits has a button; Tasks and Notes only say where to tap.
9. *(In review)* **Statistics.** Add weekday labels and a value to the chart, and say what the bars count.

## Last: finish
10. *(Checked, no change needed)* **Spacing and type.** One vertical rhythm for headings, rows and cards, using the existing tokens; check the week strip's small labels.
11. *(In review)* **Backup screen.** Shorten the explanatory text and keep the reminder choices on tidy rows at large text sizes.

Each step: its own small pull request, screen tests updated, checked on the phone at normal and large text in both themes.

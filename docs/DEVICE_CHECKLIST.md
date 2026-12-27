# Phone test: iQOO Neo 10R (Android 16)

> For the personal-use MVP. Nothing here has been run on a physical phone yet. Use made-up data until every step passes.

## Before you start
- **App file:** build it from this branch (`npx expo prebuild --platform android --clean`, then `gradlew assembleRelease -PreactNativeArchitectures=arm64-v8a` in `android/`), or take the APK built from commit `c20b0e2`.
- **It is signed with the public debug key.** Install only a file you built or got directly from the other developer. Moving to a real key later means uninstalling first, which deletes the data, so make a backup before that.
- Android asks you to allow installs from the app you open the file with.
- Keep a note of the test passphrase (at least 12 characters). A lost passphrase cannot be recovered.

## Install and offline use
- [ ] 1. Fresh install. The app opens on Today with no data and no blocked screen.
- [ ] 2. Turn on airplane mode and leave it on for steps 3 to 7.
- [ ] 3. Tasks: add one with a date and priority, edit it, complete it.
- [ ] 4. Notes: write one with a heading and a checklist, add it to a folder, search for it, archive it, search again. It shows as "Archived".
- [ ] 5. Habits: add one, check it in, open its history, archive it and bring it back.
- [ ] 6. Planner: add an item today and a weekly one, complete today's, move to next week.
- [ ] 7. Swipe the app away from recent apps, then restart the phone. Everything is still there.

## Backup and restore (Settings, Backup and restore)
- [ ] 8. **Create backup**, save it in the Documents folder. The app says it was saved and verified.
- [ ] 9. **Verify a backup file** with that file. It passes.
- [ ] 10. **Wrong passphrase:** verify and then restore with a wrong one. Both are refused and your data is unchanged.
- [ ] 11. **Wrong file:** choose a photo. It is refused and your data is unchanged.
- [ ] 12. Add a task called "after backup". Restore the file from step 8. The task is gone and the rest is as before.
- [ ] 13. **Interrupted restore:** add another marker task, start a restore, and as soon as you tap **Replace all data** swipe the app away. Open it again. You see either all the old data (marker present) or all the backup (marker gone), never a mix or an empty app. Try a few times.
- [ ] 14. **Reinstall:** uninstall, install again, restore the file from Documents. Everything from step 8 is back.

## Phone behaviour
- [ ] 15. Set the backup reminder to Weekly and allow notifications. Move the phone's date 8 days ahead, wait, and check the reminder arrives. Then set the date back to automatic. Note whether battery saving delayed it.
- [ ] 16. Large font size and dark theme: every screen stays readable and every button reachable.

**Not testable on a normal phone:** a damaged database file after a restore. It is covered by automated tests and was tried on the emulator ([TESTING.md §8](TESTING.md#8-results)).

**If something fails,** write down the step number, what you saw and the time. Do not erase the data or reinstall first.

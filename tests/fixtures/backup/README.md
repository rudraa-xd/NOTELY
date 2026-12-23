# Backup fixtures

| File | Made by | Passphrase (test only) |
| --- | --- | --- |
| `android-f1-s1.notelybak` | The Android app (native libsodium 1.0.22) on an emulator, format 1, schema 1 | `correct horse battery` |

Contents are invented. `fixtures.test.ts` opens each file with the reference libsodium, so a file written today must stay readable. It also derives the damaged variants (flipped header bit, flipped chunk bit, truncated) from the same bytes. Never replace a fixture: add a new one when the format or schema version changes.

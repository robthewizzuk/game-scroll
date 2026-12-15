# Cloud saves and recovery

The six game save methods are unchanged. A successful `api.save()` accepts the change into the current session. Local persistence and cloud confirmation can finish later. The credits panel and **Settings → Game saves** show warnings and a retry button. The phone-only slot stays on the device.

## What can replace the cloud copy

1. The app signs in and asks for a game-scoped account fingerprint. An older Android bridge could resolve conflicts during a read, so the app requires this fingerprint before even opening the slot. A local profile binds to one account in `gs_cloud` before the first provider read. This protects the binding across a failed read and a restart. The native bridge checks the active player again for score and trophy submissions. Switching back to the original account allows a retry. Profiles made before account binding have no historical account identifier, so the first verified sign-in establishes it.
2. The native bridge reports an explicitly missing slot or the full set of matching copies. A nil result, a failed copy, invalid UTF-8, an incomplete response or an older bridge cannot authorize a write. The app validates all copies before merging any of them. Unknown sections, incompatible schemas, corrupt entries and unreadable local records block replacement.
3. Before the first asynchronous operation, the app records the local edit counters. A same-schema turn changed during sign-in or a read survives a remote clock running ahead. Newly arrived higher schemas remain protected. The wallet combines counters by device. Each registered section supplies a snapshot and an idempotent merge. Sections can also supply `validate(value)` and `mark()` to check a whole incoming collection and preserve newer local edits.
4. The app serializes the merged progress and measures the complete UTF-8 payload. The bridge reopens the slot, checks the signed-in account and compares the set of SHA-256 content digests with the revision supplied by the app. Changes require another read. A manual conflict resolution uses the merged bytes. No conflict is resolved during a read.
5. The app keeps one write in flight. Only the sent revision can be acknowledged. Later edits stay pending. The last receipt persists the account fingerprint, revision, byte count and time outside the save. Reading back the exact current bytes also confirms them when the provider reports no pending upload. Failure leaves the previous receipt intact. Resume and explicit retry start with another complete read.

`services.sync` exposes status, pending work, the measured bytes when available, last confirmed byte count and time, and a coarse error reason. `services.on` notifies the host and `services.retry()` starts a fresh check. No account fingerprint, provider error text or receipt is exposed through `gs`.

If the connection returns while a bridge call is pending, the app remembers the event.
It retries once if that call fails or leaves an offline upload queued. A successful
response or a blocked account needs no extra network request.

## Platform details

The wallet keeps the earliest positive award time for each trophy. Cloud snapshots order the wallet and game index keys consistently across devices. A different order of play alone cannot cause a fresh upload on every resume. Key order inside a game's own save stays intact.

The app reads back the local wallet, ratings, player profile and brain data after a write. A missing or different value leaves the edit pending for retry. The same check protects the account binding before a provider read and the receipt before displaying confirmation. If an incoming counter or timestamp has reached JavaScript's last safe integer, the app preserves the record and refuses any increment that would make it unreadable on restart.

Loading a save can upgrade its schema and revision. The upgrade keeps the previous move’s timestamp. A clear wins when the schema and timestamp match. Opening an old board during sign-in therefore cannot undo a newer move or a simultaneous reset already saved with that schema on another device.

The wallet checks for changes in the same browser profile before awarding credits, spending a boost or preparing a cloud snapshot. Ratings, saved brains and the player profile also refresh before edits and uploads. This protects a stale tab once the browser has made the previous write visible. Simultaneous purchases and rewards in independent windows can still race. Early ratings without a timestamp are treated as older than dated ratings.

A page can link its profile to the first platform account. Each later edit and upload
checks the installation and account again, including after an interrupted read. If
another window has replaced either one, reopen the app to use the current profile.
See [recovering an isolated phone save](save-reliability.md#overlapping-tabs).

Game slots use [a single index publisher and temporary records](save-reliability.md#overlapping-tabs) when the browser supports Web Locks. Cloud snapshots include those temporary turns. An unreadable record or a different account binding stops upload and leaves the original intact.

- On Android, only [SNAPSHOT_NOT_FOUND](https://developers.google.com/android/reference/com/google/android/gms/games/GamesClientStatusCodes) establishes absence. [Manual conflict merging](https://developer.android.com/games/pgs/android/saved-games#modify-saved-games) writes new resolution contents. A successful [commitAndClose](https://developers.google.com/android/reference/com/google/android/gms/games/SnapshotsClient) may still be local. While [hasChangePending](https://developers.google.com/android/reference/com/google/android/gms/games/snapshot/SnapshotMetadata) is true, the app reports a queued upload and retains the previous confirmed receipt.
- On iOS the app checks both the [persistent Game Center identifier](https://developer.apple.com/documentation/gamekit/protecting-the-player-s-privacy-using-scoped-identifiers) and the [iCloud Documents token](https://developer.apple.com/documentation/foundation/filemanager/ubiquityidentitytoken). The token stays in Application Support. [GameKit can discover more conflicts during resolution](https://developer.apple.com/documentation/gamekit/gklocalplayer/resolveconflictingsavedgames%28_%3Awith%3Acompletionhandler%3A%29), so the bridge rechecks the merged result.
- Confirmation reflects the platform response. A second device may still be waiting for replication. Neither bridge provides an atomic cross-device compare-and-swap. A concurrent edit after the final read can still generate a platform conflict.

## Checks

Run `node scripts/kit-test.mjs cloud saves save-journal`. These tests use local fixtures for failure, malformed copies, quota, account changes, time skew, overlap, offline commits and retry. They need no service credentials.

After a bundled build, run `node scripts/cloud-saves.cjs`. It checks the wallet and Settings with a synthetic native bridge, including a retry that finishes after the player has switched panels and recovery from a local quota error. Four browser launches share one temporary profile to check account changes and persistence of a cleared save. A second tab checks shared credits, boosts and game brains after missing storage notifications. After an erase, the old tab must refuse edits and the new account receives only its own progress.

Run `node scripts/save-browser.cjs` for real IndexedDB and Web Storage restarts, interrupted writes, migration and stale tabs. Both browser checks use Chromium by default. Add `--webkit` to run the same checks in Playwright’s desktop WebKit with a fresh disposable profile.

For saved board positions and the next player after reopening, run `node scripts/board-save.cjs --built` after a bundled build. Chromium sends complete touch sequences. With `--webkit`, the check taps a Tower Four peg, uses a mouse drag for Carrom and dispatches a pointer cancellation before releasing each interrupted gesture. If Nuri ends the round on her reply, the check verifies the winning score and cleared slot through restart, then resumes a fixed saved flick to check the return of the player’s turn.

With the Android toolchain set up, run `cd android && ./gradlew :game-services:testDebugUnitTest`. The JVM tests exercise the native save handler with the real Play Games task and conflict types, synthetic snapshots and no signed-in player. They cover missing saves versus network errors, corrupt copies, account rotation, stale revisions, deferred upload, failed writes and a second conflict during resolution.

Before enabling native sync in a distribution build, verify [store setup](game-services.md) and run a two-device test for each platform. Start with an existing save, go offline on one phone, make different moves on both and reconnect. Include a local turn during sign-in, suspension during upload, a fresh process, an account switch and a conflicting older game version. Check that the newer turn, credits and device-specific counters survive, the other account remains untouched, and a queued commit eventually changes to confirmed.

# Save reliability

Games keep the six synchronous methods on `api`. A successful `save(data)` or
`saveLocal(data)` means the game can load that value immediately in this session.
The app separately tracks when storage commits and when the platform confirms a cloud save.

## For game makers

* Call `load(fallback)` and `loadLocal(fallback)` in `make` or `reset` before writing.
  The card starts its IndexedDB read early. A call while the read is still running pauses
  setup until the app can run it again. During play, an early load returns its fallback,
  a write returns false and a clear leaves the slot alone.
* New writes accept JSON up to 8,192 UTF-8 bytes in the cloud-backed slot and 524,288 bytes
  in the phone-only slot. Both limits apply before compression. An older save that fit
  the previous character limit can still load. `gs.missions.WorldSave` measures the same
  bytes and retries rejected changes on its next save attempt.
* A game changing its format declares `save.version` and returns the upgraded data from
  `save.migrate(data, from)` or `save.migrateLocal(data, from)`. Each callback gets a copy.
  Load verifies the returned JSON and size before replacing the previous record. A missing,
  throwing, asynchronous or invalid migration leaves the original protected against later
  autosaves and clears. A newer game can retry the migration.
* A game reading a newer schema sees the fallback. That game cannot overwrite or delete
  the newer record, even when the record represents a deletion.

## For the app

Use [the host module](../src/saves.js) to read `saveStatus(game)`. Its `save` and `local` fields
report storage on this device. Omit the game for the most urgent state across each store.
`onSaveStatus(listener)` follows aggregate changes and returns an unsubscribe function.
Use `services.sync` for platform acknowledgement and `progress.storage` for the wallet.

| State | Meaning |
| --- | --- |
| empty | No stored record is known. |
| loading | The phone-only slot is being read. |
| durable | Storage committed the latest value or deletion. |
| rejected | Invalid or oversized game data was refused. The previous record is unchanged. |
| pending | The latest accepted change is waiting for a successful write. |
| blocked | A record is protected, storage is unavailable or a read needs recovery. |

The `rejected` flag also remains visible when another slot needs a retry. The host keeps
no copy of invalid input. A new valid edit or a successful clear dismisses its warning.
Retrying storage cannot repair it.

`await retrySaves()` retries local writes and reads and returns the aggregate state. The
app also retries on visibility changes and when leaving the page. A pending turn lives
in memory until local storage or cloud sync succeeds. Closing the process before either
succeeds can lose that turn. The last successful local write remains readable after restart.

A partial or damaged local save index or temporary record bars replacement and cloud upload until recovery.
Intact slots still load. If IndexedDB cannot open, the game can play using a session-only
slot. After recovery an existing disk record wins. A temporary value can be committed only
to a confirmed empty slot. The write transaction checks the exact previous record, including
compressed bytes and any new metadata. A change blocks the write until a fresh read.
Phone-only writes request [strict IndexedDB durability](https://developer.mozilla.org/en-US/docs/Web/API/IDBDatabase/transaction).
Older WebViews can use their default durability. Only successful transaction completion
confirms the new record. An aborted write stays pending, even if its put request succeeded.
Compressed phone saves are decoded in chunks.
Invalid UTF-8 or data expanding past the slot limit blocks replacement and leaves the
original record in place. Older records retain their previous character allowance.

## Conflict rules

Both slots keep the schema, timestamp, revision and anonymous writer on writes and deletions.
Cloud merges prefer the higher schema of the last **player edit**, then the later timestamp.
An automatic upgrade preserves the original time and records the original schema in `from`,
including across repeated upgrades and restarts. This lets a later version 1 move replace a
position that was only read in version 2. Once the player makes a version 2 move or clears
the slot, version 1 cannot replace it. Missing schemas still mean version 1.
The app packs even short automatic upgrades using the existing compressed format.
Older readers keep packed records intact when saving a different game, preserving `from`.
The same readers strip the version from ordinary deletions. For format 2 and later,
the app therefore writes a compressed JSON `null` with an explicit `cleared: true`
marker. Current readers return the game's fallback and still distinguish `save(null)`.
An older app running the same version of the game sees `null`, so handle that as a fresh
start. A game still on the earlier version sees a protected newer save. Previously
written versioned deletions using `gone: true` remain readable.

At the same edit schema and time, a deletion wins. Remaining ties use the higher stored
format version, revision, writer and JSON text in that order. A same-schema player edit
made during a cloud read moves past the incoming timestamp and revision, even when the remote
clock is ahead. This includes new turns and clears from another tab on this
installation, whether written straight to the index or staged.

## Overlapping tabs

[Web Storage](https://html.spec.whatwg.org/multipage/webstorage.html) has no shared read-modify-write lock.
In browsers with [Web Locks](https://developer.mozilla.org/en-US/docs/Web/API/LockManager/request),
one visible tab publishes the ordinary `gs_saves` index. Its usual save remains one synchronous write.
A tab waiting for the lock stores each changed game in a temporary, uniquely keyed record.
Readers include these records immediately. A new turn can replace earlier temporary records
for that game only after the replacement is read back intact.

The publisher merges temporary records on notifications, handoff and retry. It checks the
published bytes before removing only the records it saw unchanged. Hiding, freezing or leaving
the page releases the lock. A final handler can still store a turn, even if no publisher
remains until the next launch. Records bound to a different platform account stay protected.
Clearing site data removes the index and temporary records. Each page remembers its
confirmed installation and first linked account. A change blocks stale edits, retries
and cloud uploads even when the page missed a storage notification. Reopen the app
to use the current profile. A temporary read failure remains retryable.

If only Web Storage is cleared, IndexedDB can survive. New phone-only saves record the
installation that wrote them. A different installation leaves those rows intact and
unavailable. Restore the original browser profile or app data, including Web Storage
and IndexedDB, and reopen the app to recover them. Older rows without an explicit
installation remain readable. Their writer field alone cannot establish ownership.

Older app builds see the published index. Where locks are missing or denied, writes use
the previous direct path. Tabs still compare known slots with the index and repair older
or missing records on retry, but overlapping writers on that path can still race.

## Board games

Tower Four and Carrom keep their original IDs. Format 2 stores the next side in `t`
(0 for the player, 1 for the opponent). Format 1 saved only on the player's turn.
Both games validate that earlier format during migration and accept its missing turn
field on older readers. On the current host, an older game copy reading format 2 gets
its fallback and cannot replace or clear the position.

Older hosts omitted the schema on every deletion, including after an update to the game.
On those hosts, both games save `{complete: true}` in format 2 after a win, loss or draw.
Their position readers start a fresh board for that value. Hosts that advertise
`api.clearSave.versioned` keep the schema on a normal deletion. Both paths protect a
newer position. An old deletion without a schema is still treated as version 1.

* Tower Four commits a bead before its drop animation. If the player has one more
  bead than Quill on return, Quill moves once. The board rejects floating beads,
  impossible counts and a turn that disagrees with those counts. A winning tap
  credits the win before clearing the slot, even if the player leaves mid-animation.
* Carrom records a committed flick and its starting positions, then the settled board
  and next side. Cancelling a pull writes nothing. Returning mid-shot replays the flick
  from launch. The starting positions and aim are preserved. Paths can vary with frame timing.

## Regression checks

Run `node scripts/kit-test.mjs saves save-journal world-save missions cloud-sync` for version guards,
migration failures, UTF-8 boundaries, quota errors, malformed data and cloud conflicts.
With Playwright Chromium available, run `node scripts/save-browser.cjs` to exercise real
IndexedDB, private-mode fallback, simultaneous tabs, retry on resume and process restarts.
The same fixture supports Playwright WebKit with `--webkit`.
It creates and removes a temporary profile and needs no app server or cloud credentials.

Run `node scripts/board-save.cjs` with Playwright Chromium for both games. It makes
legal touchscreen moves and cancels gestures on the live feed, restarts Chromium with
the same temporary profile, then compares the recovered boards, turns and write counts.
It also exercises a quota failure, recovery, invalid turns, a stale tab and a winning tap.
After `npm run build:bundled`, add `--built` to run against the bundled app.
The default software renderer draws at reduced resolution. Use `CHANNEL=chrome` with
an installed Chrome to check the same inputs at the game's normal resolution.

For a release check, build the game files with `node scripts/build-games.mjs <games>` and
run `node scripts/legacy-board.cjs <older-unsigned-stream-build> <games>`. It routes the old
app's requests to the local game files and checks completion, reload and future-version protection.

# Edit an Echo Loop room

Run `npm run dev`, open the local address on that computer with `?only=echo-loop`, then choose
**Edit room** in the tweak panel. The pilot edits the first tutorial room in
[echo-loop.js](../src/games/echo-loop.js). Its only stored data is the nine strings already in that game.

## Try one edit

1. Choose **Spawn** and tap the empty tile immediately left of the starting P. The previous spawn becomes floor.
2. Check the dashed gold path to plate `a`. The solid green path is the player's route to exit `E` once the plate opens door `A`.
3. Choose **Preview** or drag the time slider. This shows the second loop with the player waiting at spawn until the echo reaches the plate. The preview rounds travel time up to a full simulation tick per tile. It uses the speed and loop duration saved in the source file.
4. Choose **Save to file**. Vite reloads the game. Play the room and check the resulting diff. Moving the spawn left changes just one row. If another editor saved anything in the game meanwhile, your draft stays visible. Use **Discard & reload** to read their version.
5. Close the editor to play, then reopen it on the same page. To reverse the change, choose **Undo**, then **Save to file**. The page remembers up to 80 edits at the last successful save. Closing drops unsaved changes. Reloading the file or opening a different revision clears this history.

Drag **Wall** or **Floor** to paint. **Carve path** opens a continuous four-way corridor through walls and keeps each marked tile. The corridor becomes floor in the room. The game finds its route at play time. **Plate**, **Exit** and **Spawn** move a unique mark. **Door** can paint several gates controlled by the same plate. Use arrow keys within the grid, Space or Enter to paint, and Ctrl or Cmd + Z to undo. Hold Shift as well to redo.

The first tutorial teaches a single echo. Keep the border sealed, one P, E and a, and at least one A. The echo must be able to reach the plate with doors shut. The exit must require a door and be reachable once it opens. The preview checks that waiting at spawn and then walking fits within one loop. This is a conservative timing estimate. Test the final room with touch.

## What gets written

The [dev handler](../scripts/lib/room-server.mjs) serves a fixed local file on loopback. The
[syntax check](../scripts/lib/room-source.mjs) verifies the game ID, dimensions, tick rate and one
`/* @gs-room echo-loop/intro */` marker immediately before the first literal in `ROOMS`. Changes
replace only the text inside individual quoted rows. The file revision covers every byte, including
comments. Repeated saves of identical rows perform no write. A real edit changes the source hash, so
a daily ghost or replay from another revision cannot be applied to the edited puzzle.

An older copy of Echo Loop without the marker remains read-only. To opt in, put
`/* @gs-room echo-loop/intro */` directly before the opening bracket of the first room
inside `ROOMS`, then run `node scripts/room-preview.mjs`. Other rooms stay untouched.

## Checks

- `node scripts/room-preview.mjs` prints the room, path lengths and loop timing without writing.
- `node scripts/kit-test.mjs room-editor` checks paths, source edits, stale revisions, file handling and the CLI.
- `node scripts/room-test.mjs` runs Chromium on an isolated Vite fixture. It edits a temporary copy, saves, verifies unchanged saves and a conflict, and solves the edited room in normal and daily mode through the replay runner. Add `--shots /tmp/rooms` for desktop and narrow-screen captures. The live tweak panel refuses automated writes.
- `node scripts/room-workflow.mjs --pairs=12` compares text and grid edits with the real Vite file watcher in a disposable project. Optional `--older=/path/to/previous/echo-loop.js` checks marker placement, editing and undo on an earlier unmarked version in memory. An older file is never executed or written.
- `node scripts/check.mjs echo-loop` checks the real game before sharing it.

## One-tile comparison

Move `P` one tile left in the first room, from `#.P.....a.#` to `#P......a.#`.
With both editors open and the target known, each path takes three edit actions.
In text, select `.P`, type `P.` and save. In the grid, choose **Spawn**, select the
adjacent tile and save. Both produce the same one-line diff.

These are automated timings from a Mac with an Apple M5, Node 26.10.0 and Chromium
159.0.8154.6. The script alternated the two paths for 12 pairs after one warm-up
per path. Text uses direct string replacement and a file write. The grid uses its
buttons and the local Vite save handler. Timing starts at the programmatic edit,
excludes human search, typing and decision time, and includes hot reload. The common
check verifies the exact file, card revision and spawn, solves the room in normal
and daily modes and replays both at 30 Hz.

| Method | Median to live update | Median to passing check | Observed range to pass | Passed |
|---|---:|---:|---:|---:|
| Text | 99.4 ms | 185.4 ms | 166.7–622.4 ms | 12/12 |
| Grid | 100.4 ms | 185.2 ms | 172.6–476.3 ms | 12/12 |

Two earlier 12-pair trials had median check times of 148.5 and 185.9 ms for text
and 148.0 and 193.3 ms for the grid. The timings show no consistent speed advantage.
The useful difference was when an error surfaced. We deliberately opened a path
around the gate once per method. The text edit reached disk and failed the common
check. The grid showed the bypass and disabled Save before writing anything.

An independent 390 × 844 browser profile repeated the edit with touch, started the
game, reopened the editor and saved an undo. Both cards updated and every byte,
including comments, returned to its original value. Three unchanged submissions
left the file timestamp and inode alone. Two clients submitting different edits to
the same room revision got one success and one conflict. A separate stale draft survived
an outside comment edit and could be reapplied after reload. These are browser
checks. A second human maker has yet to assess discoverability.

The marker and undo checks also passed on the unmarked Echo Loop sources from
`origin/main` at `309503f4` and the earlier working branch at `b80f894e`.

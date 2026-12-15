# Reproduce a play

A maker can export the first round's taps, compare runs at several display rates and see the first tick where a gameplay observation changed. Games still use one file and their usual callbacks. These commands need Playwright with Chromium, as does [watch](testing.md).

## Run the pilot routes

```sh
node scripts/replay.mjs
node scripts/replay.mjs echo-loop --out /tmp/room.json
node scripts/replay.mjs --in /tmp/room.json --hz 30,60,120
node scripts/watch.mjs echo-loop --record --out /tmp/plays
node scripts/replay.mjs --in /tmp/plays/echo-loop.replay.json --json
```

The first command checks four games. Echo Loop walks to the plate, rewinds, lets an echo hold the door open and leaves the room. Tile Isles holds a tile and finishes two turns on a 3D board. Block Fit clears a row and Merge Drop merges two fruit. Both check the lifetime of a shared [timed recipe](kits/things.md). Each starts with an empty save. A run at 60 Hz is checked at 30 and 120 Hz by default. The paint counts are simulated display schedules. Use [Frame Lab](frame-lab.md) for actual frame times.

Edit the x coordinate of the first `down` in a copy of `room.json` to 40. The next check should exit with code 1 and print the first mismatch at tick 0 with the expected and actual observations. A different source hash, shared engine revision, input version or random algorithm stops the check before play.

To establish a new baseline after an intentional code change, pass the old run to `--plan` after extracting only its inputs, seed, clock and dimensions. The plain input plan below holds one pointer on the plate for two ticks. Tick numbers start at zero. A variable update clock uses `"rate":0` and a `dts` array of positive durations in seconds.

```json
{"seed":1,"rate":60,"ticks":130,"inputs":[[0,"down",136,56,0],[2,"up",136,56,0]]}
```

```sh
node scripts/replay.mjs echo-loop --plan /tmp/plan.json --out /tmp/check.json
```

## Try a knob change on a recorded case

Download a case from the Studio inspector or use the room recording above. Run it unchanged first. For the second run give each knob its full folder and key. Repeat `--set` to try several values together.

```sh
node scripts/replay.mjs --in /tmp/room.json --hz 60
node scripts/replay.mjs --in /tmp/room.json --hz 60 --set Feel.speed=80 --json
```

Echo Loop starts at 52 pixels per second. At 80 the player reaches x = 41.333 on the first tick instead of x = 40.867. The second command exits with code 1 and reports tick 0, the expected state and the changed state. A matching run exits with code 0. The game file and recording stay unchanged. The [MCP server](ai-makers.md#the-game-scroll-mcp-server) offers the same check with `replay_case` and arguments `{"file":"/tmp/room.json","hz":60,"set":["Feel.speed=80"]}`.

A recorded case includes the starting knob values and edits in order. A pinned knob uses the supplied value from setup through the final tick, even if the original recording moved that slider. Other knobs still follow the recording. Each game instance has its own copy, so the feed, editor and running inspector keep their settings. An older case without knob values starts with the game's defaults.

An input plan may include `"knobs":{"Feel.speed":52}` and `"knobChanges":[[120,0,{"Feel.speed":70}]]`. Each edit gives the tick, the number of that tick's inputs already processed and the new values. A zero places the edit before any input on that tick. The runner accepts numbers within declared ranges, checkboxes, declared list choices and hex colours. It excludes free text and callback buttons. A case can include up to 128 knobs and 4,096 edits with a combined edit limit of 256 KiB.

## Choose observations

A game can return a read-only `inspect()` and list the fields safe to copy to a local recording. Keep the list to simulation state. Numbers, booleans, null and short numeric arrays work. A fresh copy of each array goes into the check.

```js
return {
  replayFields: ['room', 'x', 'y', 'solved'],
  inspect() { return { room, x: player.x, y: player.y, solved }; },
  // reset, update, draw and the existing input callbacks
};
```

The runner compares the score, wins, round endings, these fields and any named action flags at every tick. It stores unchanged observations once. For movement with small expected differences, round coordinates to a meaningful resolution in `inspect()`. A game without observations still checks its score, win and end conditions and any named actions. Avoid exact position checks for non-repeatable physics.

Watch builds a fresh regression run from the first round's controls at the game's original settings, before applying any changed knobs. In MCP pass `{"id":"echo-loop","record":true}` to `play_and_watch`, then pass the returned file to `replay_case`. Echo Loop also checks the live run. Other games may have a saved start, time-limited opponents or their own asynchronous events, so treat an unverified live round as the source of the input plan only. Generated recordings never contain a player's saves. Edit the plan or capture another fresh start to investigate a mismatch.

For a recording use an integer seed from 0 to 4,294,967,295. Watch declines sensor and location recordings before it opens the game. You can still use ordinary watch to exercise a game's touch fallback. In Studio a hot reload ends a recording of the previous code. A changed sensor declaration or an active daily route returns the card to Ready.

## What a checked run contains

- The game ID and source SHA-256, a shared engine revision, input format version and game-unit size. Older streamed catalogues have a separate `file:` hash identity. A downloaded module and an original source file with different identities cannot be interchanged.
- A seed for mulberry32 and separate streams for setup, simulation and drawing. The bundled maker and CLI initialise each supported one-file game in a fresh module scope. A recording can resize without moving the live game. The runner sets game time only inside synchronous callbacks. Recording and playback read `inspect()` on that same clock after each tick, without consuming gameplay randomness. Tabletop tween continuations can finish between ticks. Gameplay randomness after an `await` needs an explicit seeded generator. Unusual modules without a copy factory and wall-clock search budgets can still vary.
- An update rate or actual update durations, ordered game-unit presses, moves, releases and cancellations, and the arrow, space, Enter and Escape buttons. Pointer slots are reassigned from zero. Action comparisons use the context and four button flags, held, pressed, released and cancelled. They omit device IDs, analog axes, free text, locations and sensor samples.
- Up to 18,000 ticks, 60,000 inputs and 2 MiB of observations. The CLI and Studio limit a complete file to 5 MiB. A fresh in-memory API holds both save slots and the adaptive player model and cannot publish scores. AR is disabled on a synthetic tabletop.

For an in-game replay without the maker tools use [gs.replay](kits/replay.md). `Recorder.data` remains readable, and `Recorder.compact()` removes empty input lists and repeated fixed durations. Keep custom callbacks in the original in-game format. The compact reader dispatches only game input methods.

## Daily route in Echo Loop

Choose **Daily route** before Play. Each local calendar day selects one room. The clock starts on the first press, pauses with the game and includes rewinds. Finish the room and retry to race the cyan runner. It follows the best verified route on this device. Only the purple echoes can hold plates down. Choose **Play normal game** to return to the full game.

The route works offline once the game and challenge module are available. A candidate best runs again with a blank API and the same inputs and fixed steps. Only a matching finish can replace the local best. A card change, reset or date change can interrupt verification. A locked or full store leaves the previous best in place. No credit, leaderboard entry or ordinary win is awarded.

The separate local record contains a day, room, game source hash, rules version, finish tick and a path of up to 4,096 ASCII bytes. Each game version and rules version has its own key. Only the latest day with a verified best is kept under each key. Recorded inputs and live checks never leave memory. The normal game save and cloud documents stay untouched.

For a similar one-file game, set `tick: 60`, declare `dailyRoute: { rules: 1, rooms: 8 }`, expose `x`, `y`, `room` and `solved` in `replayFields` and implement `challenge({ room, ghost, best })` after reset. The room is zero-based. The ghost and previous best in seconds are optional. Keep the route playable without them. Report `solved: true` in the final active update before calling `api.over()`. Increment `rules` if the challenge changes.

Run `node scripts/daily-ghost.cjs` to play the real card, test offline retry and return to ordinary scoring. Add `--built` to run against a bundled build. Run `node scripts/kit-test.mjs daily-ghost replay replay-session` for mismatched rules, changed source, rollover, storage failure, reset and interrupted verification.

Run `node scripts/hot-replay.cjs` for the Studio reload checks. The fixture changes a temporary copy of Echo Loop and exercises Vite updates without touching the game's source.

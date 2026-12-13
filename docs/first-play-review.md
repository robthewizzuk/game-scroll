# First play review

Run the review against a bundled build with Playwright available. Use an empty output directory.
The browser session is local. Keep the captures out of the game bundle.

```sh
npm run build:bundled
PROMPTS=1 CHANNEL=chrome node scripts/catalogue-review.cjs /tmp/game-scroll-review
node scripts/catalogue-report.mjs /tmp/game-scroll-review > /tmp/game-scroll-review.html
```

The first command after the build can also take game ids after the directory to repeat a subset.
Inspect failed rows even when the runner exits with a failure. The report expects one JSON row for
each game. Open it locally, select a review filter and compare the two captures per card. Check that
any wait has an instruction, each action can start on the first valid touch, and the instruction
leaves the target visible. Try holds and swipes separately. A fixed tap cannot play every game.

## Checking slow starts

Run the same selection again in a separate directory to preserve outliers. Pass the second directory
to the report to see both runs. Each new 3D sample records the preceding game, renderer, start phases
and longest frame in each phase when available. Set `STRICT_LOAD=1` to fail the catalogue check if
any start reaches five seconds. This measures Play to the playing state, before the screenshot delay.

For the three larger games, check input as well. These tests start on a settled card, tap Play, wait
for the playing state, then send a touchscreen tap. They fail if the first draw following that touch
takes five seconds or longer from Play. Use a hardware-accelerated browser for comparable timings.

```sh
CHANNEL=chrome node scripts/first-touch.cjs
CHANNEL=chrome node scripts/first-touch.cjs --switch
CHANNEL=chrome node scripts/first-touch.cjs --webgl
```

## 13 December 2026

All 258 games reached play without logged browser errors in the follow-up scan. The slowest were
Solis Bay (3.880 s), Long Shadow (2.554 s) and Parcel Dash (2.023 s). Chalk Ridge reached play
in 1.210 s after the fix for a tree losing its vertex attributes during a WebGPU build.

An earlier Solis Bay switch took 17.192 s without a phase log. A separate direct switch from Parcel
Dash took 15.057 s to draw after touch, with a 10.290 s frame before the first simulation step.
That stall did not repeat under CPU profiling. After reducing temporary allocations and duplicate
work in character setup, the same sequence took 3.857, 3.770 and 3.974 s. Keep testing this path.
A slow cast transfer is a separate failure mode. Delaying the first four chunks of the larger head
by 340 ms each took 8.439 s before the timeout fix and 4.922 s afterwards.

These runs used desktop Chrome with a mobile viewport and locally served files. They do not
establish a worst-case bound or native phone performance.

The two pairs flagged for similarity deserve different treatment.

- Keep Word Ladder and Word Wheel. Changing a letter to reach a target and tracing a chain through
  the wheel require distinct decisions. Check that the first screenshot shows that difference.
- Compare Blitz Bits and Blitz Bits 2 in a retention test. Their short challenges share the same
  structure. The sequel adds sensor actions, so compare its touch fallback with the original before
  considering a merger. Preserve both games and their saves during the comparison.

Review replayability with repeat rounds and voluntary returns. A direct save call is only evidence
of stored state. Check for varied decisions on retries, readable graphics during movement and a clear
reason to return before making a retirement decision.

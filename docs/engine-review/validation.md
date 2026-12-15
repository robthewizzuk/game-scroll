# How to decide whether to ship a change

[Recommendations](README.md) · [Measured baseline](evidence.md) · [Existing checks](../testing.md)

The following is a proposed test and rollout plan. The [review results](evidence.md#checks-and-coverage) distinguish what was run. Use the six-second first-touch rule immediately. Calibrate any new thresholds against real phones before making them release gates.

## The next test should be a streamed first move

1. Use a release-like signed test catalogue and identical game hashes. Compare main, the working branch, then a single candidate flag at a time. Run physical devices sequentially with the same screen brightness, charge conditions, starting thermal state, network profile and route. Interleave build order. Record the OS, WebView, backend, quality tier and frame cap actually selected.
2. Start with a low-memory Android on WebGL, a mid-range Android, a recent WebGPU-capable Android and the oldest supported and a recent iPhone on their real WebViews. Include a high-refresh device. Force WebGL on a WebGPU-capable device for a separate fallback check. Never assume a backend from the model name alone.
3. Separate cold install, cached relaunch, immediate Play, settled preview, Play after switching from another 3D game, a swipe away mid-load and a return while offline. Include constrained data and denied sensors. Avoid pooling warm and cold numbers.
4. First do five paired runs per high-risk case. For a release candidate, use at least 30 comparable samples for each critical device/route combination. Show every miss, sample count, median, p95 and maximum. With small samples, treat the tail as a signal to repeat. Run a 15-minute mixed feed loop and compare first and last thirds for memory, heat and frame pacing.
5. Keep the current `first-touch` measurement. Add Play → first recognisable frame, input enabled, first accepted action, first game state change, and next draw. Separate the player’s think time from engine delay. Send one input as soon as the app claims readiness, plus a distinct deliberate input during load to test rejection or a documented buffer. A changing title screen does not qualify as a move.

Use [Frame Lab](../frame-lab.md), [starts](../../src/starts.js), [hitches](../../src/hitches.js), [round-start](../../scripts/round-start.cjs) and [second-start](../../scripts/second-start.cjs) first. Give each request, worker and GPU upload the same Play ID and compute the longest chain of waits without adding overlapping intervals. [User Timing measures](https://developer.mozilla.org/en-US/docs/Web/API/Performance/measure) can mark app events and [Android system traces](https://developer.android.com/topic/performance/tracing) can separate scheduler delays from JS and rendering. For iOS, correlate the app trace with device profiling. Do not label a JavaScript draw callback as physical input-to-photon latency.

### Representative fixtures

| Game or flow | Action that proves it worked | Additional condition |
|---|---|---|
| Cold feed with a slow neighbour | Hold card six while card one loads. Card one becomes playable and card two can be reached before six finishes. | Test arrivals out of order, a failure on card one, a shared link, a filter change and fast swipes. Retain ranking and avoid blank or duplicate cards. |
| Ant Trail, Arrow Maze | Draw a connected path or rotate a legal tile. | Preserve fine touch, clarity and score clearance. A simple card must avoid 3D and inference startup. |
| Bumper Bowl | Drag and observe steering and movement. | Light loader, WebGL fallback and repeated returns. |
| Bunker Breakout | Exercise movement and a second simultaneous control. | Check both thumbs, pad fallback and no held input after pause. |
| Solis Bay | Move with the left stick, turn with a right drag and reach the first interaction. | First-view characters, geometry and collisions are ready. Count optional work discarded after a swipe. |
| Parcel Dash | Drive the van and reach a delivery. | Verify route, traffic and the first clock change. |
| Long Shadow | Use Deploy, enter the mission and change view. | Verify progression rather than accepting a responsive menu as gameplay. |
| Carrom and Tower Four | Cancel a pull, then make a legal move and restart. | No accidental commitment or double turn. The last saved turn and active side survive restart. |
| Echo Loop | Replay a route through an echo and pressure plate. | Check actor position and door state at the same ticks after changing display rate or effects. |
| Tilt Maze, a camera game, Beat Crypt | Complete a touch-only route with permission denied, then test the supported device path. | No retained camera, mic or motion subscription after exit. Verify music pause, resume and calibration separately. |
| Square and sculpt fixtures | Match the same camera poses and numeric inputs on both revisions. | Keep current exactness and performance assertions. Attribute cost by pass and check rendered appearance. |

## What to accept

| Dimension | Proposed decision rule |
|---|---|
| Phone performance | Keep every existing gated run below 6,000 ms and show fewer real-device delays on affected routes. Publish 30/60/120 Hz frame budgets of 33.3/16.7/8.3 ms only where the game targets those rates. Compare missed frames, longest stall, transfer bytes, main-thread work, peak resident memory, GPU resource counts and power/heat trends. Measure the chosen cap, including half-rate modes. |
| Lifetime | After 50 automated card changes and deliberate interruption at each loading phase, released owners have zero live sensor subscriptions, outstanding callbacks able to publish, and exclusively owned native handles. Idle caches settle within explicit budgets. Track retained bytes after warm-up separately from valid resident shared objects. |
| Game quality | Check a state change, score, progression, save and restore. Compare matched image captures on WebGL and WebGPU at each quality tier. No missing cues, score overlap, invisible collision or lost first input. Make exceptions visible in reports. |
| Maker productivity | Time the same three tasks with and without a tool. Remap a control, reproduce a missed action and edit a room. Record time to a passing check, changed lines, mistakes and manual steps. Keep the tool only if a second maker can repeat the workflow with one game file. |
| Compatibility | Every current game loads with its existing import. Any incompatible update is hidden or served an approved compatible version before execution. An older game cannot overwrite or clear newer progress. No silent downgrade of catalogue verification. |

## Minimum contracts to implement

**Manifest.** Derive import paths, `gs` and `api` use, change locations and sensor names at build time. Reconcile the results with [game reach](../../scripts/lib/game-reach.mjs#L93) and the example finder. Retain the existing `needs` fields. If a feature changes behaviour while keeping the same name, give it a separate capability understood by the reader. Introduce the reader before publishing dependent content. A metadata field ignored by older builds cannot protect them. Test the old reader against an unknown required feature and against a working fallback. If it cannot enforce the distinction, continue serving a previous compatible entry to that cohort.

**Save.** Keep the synchronous API and distinguish an accepted update from durable local storage and successful cloud sync. Persist a record revision, writer tie-break and schema on writes and tombstones. Compare both arrival orders and duplicate merges. Retain a recoverable prior record until a migration is verified. Report the aggregate encoded cloud size before syncing. Protect unread local slots and failed migrations too. Test data loss by re-opening a separate process or browser profile, beyond a same-session read. Verify that a failed cloud read never causes an automatic replacement and that explicit resets stay scoped to the intended account.

**Replay.** A proposed recording includes game ID and content hash, engine capability revision, seed algorithm, separate random streams, fixed tick or recorded `dt`, input mapping version, action sequence and optional state checks. Isolate storage, clock and adaptive model state during playback. Exclude sensor recordings, free-text input, location, identifiers and real saves by default. Use exact state checks only in repeatable simulations. For other games, use checkpoints, tolerance-bounded movement or sampled ghosts. On a mismatch show the earliest divergent step and both states.

**Rollout.** Give each new optimisation a reversible switch and a reason when disabled. For a public extension follow the [engine checklist](../engine-work.md#adding-to-gs) for types, guides, tests, lazy groups, licence notices and CI selection. Run new APIs in a template and at least one existing game in a separate change. Preserve a verified previous game and a readable save if the new engine path is turned off.

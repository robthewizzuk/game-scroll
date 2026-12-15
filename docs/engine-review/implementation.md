# Implementation and rollout

15 December 2026 · [Original priorities](README.md) · [Engine comparisons](comparison.md) · [System and package inventory](systems.md) · [Lighting trials](../phone-lighting.md)

The original review compared `origin/main` at `309503f4` with `codex/solis-startup` at
`b80f894e` and the two game files already in the working tree. This page records the subsequent
implementation. The measurement tables in the original review describe the earlier code.
The review and measurements included 259 games. This branch tracks 258. The extra game
in the test checkout was an unchanged copy of Vesperfall from main. Each game still lives
in one JS file with the same `gs` import.

## Release risks first

- **Progress.** A successful synchronous save accepts the change in this session. The host exposes
  local durability and cloud acknowledgement separately. A failed write keeps the last durable
  value. Limits count UTF-8 bytes. Versioned deletes, read-before-write, pending edits during
  sign-in and newer unrecognised schemas have [local](../save-reliability.md) and
  [provider](../cloud-sync.md) checks. Carrom can replay a shot interrupted by shutdown. A
  completed turn restores its settled state. Tower Four restores the correct side to play.
  The native changes need an app update and live platform testing.
- **First card.** The feed can display and play its first game independently of a slow later
  request. If the first download fails after a reconnect, signed and legacy readers
  retry once. A later check can restore an empty feed even if the listing is unchanged.
  All six cases passed in `node scripts/share-link.mjs --only=reconnect`.
  Work has an owner so a player can
  change cards during setup. The [first-play checks](../first-play.md) follow touch input
  through a simulation change and a draw. The agreed limit is now strictly under six seconds.
- **Delivery.** [Build-time analysis](../manifest-analysis.md) derives kit, API and sensor
  needs from syntax. The older readers and the current reader loaded all 259 definitions
  from each of three catalogue versions. That matrix checks requirements and module
  evaluation. Run actual play tests too. An old host can still treat a cancelled touch
  as a release. The web build filters cast data using eligible games, including Board.
- **Signing.** The checked-in deployment choice remains `legacy`. A release build must
  declare its mode. Selecting `signed` requires a public key and the matching signed feed.
  The local tests use disposable keys. [Signing and rotation](../catalogue-signing.md)
  and [Play Games configuration](../game-services.md) are separate release checks.
- **Existing failures.** The sculpt maths now uses a stable angle calculation across JS
  engines. The Square crowd stays inside its original triangle limit. The branch also
  includes the AR floor harness fix from main.

## Time to the first playable draw

[All 90 measurements](starts-implementation.csv) include five launches for each game,
renderer and revision. Each used a fresh desktop Chrome process with hardware graphics,
an iPhone 13 viewport at pixel ratio 1, bundled games and immediate Play. The clock stops
on the first game draw after touchscreen input. GPU driver caches can survive process
restarts. These are development measurements on a Mac. Physical phones remain untested.

| Game and renderer | Main median | Starting branch median | Implementation median | Slowest implementation run |
| --- | ---: | ---: | ---: | ---: |
| Solis Bay, WebGPU | 10.783 s | 8.229 s | 5.585 s | 6.149 s |
| Solis Bay, WebGL | 8.195 s | 5.937 s | 3.990 s | 4.404 s |
| Long Shadow, WebGPU | 4.645 s | 4.098 s | 3.925 s | 4.481 s |
| Long Shadow, WebGL | 3.352 s | 3.214 s | 3.267 s | 4.124 s |
| Parcel Dash, WebGPU | 5.204 s | 4.637 s | 4.002 s | 4.555 s |
| Parcel Dash, WebGL | 4.043 s | 3.368 s | 3.042 s | 3.233 s |

At the current six-second cutoff, 20 of 30 starts passed on main, 23 on the starting
branch and 29 with the changes. Solis Bay on WebGPU missed once. The small Long Shadow
WebGL difference is within the run-to-run variation. The comparison predates the final
cache and shader queue fixes. After those fixes a separate WebGPU journey run reached
the first draw in 4.903 s, 4.015 s and 3.654 s respectively for Solis Bay, Long Shadow
and Parcel Dash, including checks for travel, switching regions and delivery.

## What a maker can use

| Priority | First implementation | Try it or check it |
| --- | --- | --- |
| 1 | First card, a measured opening scene and cancellable optional work | [Solis Bay, Long Shadow and Parcel Dash](../first-play.md) |
| 2 | Card, round and region ownership. Workers, sensors, navigation objects, Yoga nodes and GPU scene resources release with their owners. | [Lifetime guide](../resource-lifetime.md), `scripts/card-lifetime.cjs` and `scripts/scene-memory.cjs` |
| 3 | Named controls, exclusive pointers, context switching and cancellation | [Carrom and Bunker Breakout](../action-maps.md), `scripts/action-maps.cjs` |
| 4 | Inputs, seeds, game and engine versions, clock and tick observations. The CLI and MCP locate the first difference. | [Echo Loop, Tile Isles, Block Fit and Merge Drop](../replay.md) |
| 5 | Pause, tick forward, inspect jobs, contacts and controls, try a knob change and export a reproduction | [Studio](../studio.md), `scripts/inspector.cjs` and `scripts/hot-replay.cjs` |
| 6 | Light, View and World loader experiment. A shared disk budget limits rebuildable caches and leaves space for saves. | [Build switch and pressure test](../loading-groups.md). Splitting is opt-in pending phone results. |
| 7 | Semantic controls, focus, large text, translation and direction-aware layouts | [Mancala and Word Ladder](../accessible-hud.md), `scripts/hud.cjs` |
| 8 | Scoped signals, recipes and teardown. Block Fit and Merge Drop share a timed effect with separate state. | [Things](../kits/things.md) and `scripts/replay.mjs` |
| 9 | Edit a grid, carve a path, move a spawn and preview the plate and exit before saving a marked literal | [Echo Loop room editor](../room-editor.md) and `scripts/room-test.mjs` |
| 10 | A shared cue track, reversible mix, captions and camera guides. Mancala uses the cue and caption path. | [Timing and interruption](../animation-cues.md), `scripts/sound-test.cjs` |
| 11 | Bound optional path, perception and distant visual work by relevance, with queues and decisions visible in the inspector | [AI kit](../kits/ai.md), `scripts/kit-tests/actor-budget.mjs`. Game rules and nearby movement stay on the simulation clock. |
| 12 | A local daily route and compatible best-run ghost. Normal scores remain separate. | [Echo Loop](../replay.md#daily-route-in-echo-loop) and `scripts/daily-ghost.cjs --built` |

## Rendering and memory

The [lighting guide](../phone-lighting.md) shows when each approach works and how to
reproduce the comparisons. The individual games opt into the effect they need.

| Change | Where it helps |
| --- | --- |
| Reworked screen-space global illumination (SSGI) | Door Committee uses five samples per low-resolution cell after the first draw. Camera cuts start with ten. Coverage, geometry and motion guide reuse across the picture and between frames. |
| Light stored on surfaces | Fixed panels exchange light over a compact table of visible connections. A camera move alone requires no light solve. Both graphics backends can use it. |
| Light from a simulation | Lava Gate uses the liquid already tracked by the game to light the banks. This avoids reading pixels back from the GPU. |
| Limited traced light | The phone setting for the optional grid uses up to 48 probes with 32 rays each per update. Fixed scenes can stop tracing and keep the result. Whole-scene tracing stays off by default on phones. |
| Smaller rendering costs | Soft shadow samples share a loop. Dry weather, dry sand and vehicles outside the camera can skip unused work. Vehicles still cast shadows. |
| Cast, crowds and textures | Opening scenes can reuse street triangles, share figure data and store skin weights more compactly. Repeated textures share a compressed image and release it with their last user. The host can drop spare baked pictures under memory pressure. |

## Package decisions

Keep the current renderer and physics adapters. The one-file contract depends heavily on them,
and the measured problems were in loading, ownership and repeated work. Use the existing build
parser for compatibility checks. Keep the existing layout and navigation libraries with explicit
disposal. The [system review](systems.md) lists the alternatives for each area.

- `isosurface` is now a test reference for the adapted typed-array implementation.
  Its attribution stays in the app. Run `npm run licences`.
- The mesh subdivision import uses the package's ESM source at a pinned version.
  [Mesh fixtures](../../scripts/kit-tests/subdivide.mjs) compare positions against the former path.
- The app no longer needs a separate `@capacitor/motion` dependency. The old module used
  browser events on these platforms. The engine already consumes those events directly.
  The tour can check event and permission availability without starting a sensor.
- In a temporary Chromium profile, a pilot of `idb` 8.0.4 on the distant-tree picture
  cache gave the same readback on a page and a worker. Both readers saw the previous
  three pictures after a real quota failure on a replacement. The wrapper saved about
  230 bytes of adapter source, needed a raw connection for shared eviction and added
  about 1.4 KiB gzip for the full minified ESM export. Six rebuildable asset caches now
  share the [native adapter](../../src/kit/cache-store.js). A stalled open or read falls
  back to rebuilding. A Chrome run with stalled opens still reached play in all three games.
- A separate `fast-check` 4.11.0 run with seed 465872 passed 12,000 three-record
  merge cases, 6,000 UTF-8 size boundaries and 12,000 sequences of version changes,
  saves, deletes, refused storage writes and snapshot reloads. No new dependency
  ships. The browser tests separately cover real IndexedDB restarts and quota errors.

## Before distribution

1. Repeat [the device matrix](validation.md) on supported Android and iOS WebViews. Include
   memory pressure, backgrounding, offline return, screen readers and real permissions.
   Browser viewport emulation only tests the requested layout and code path.
2. Exercise progress against two signed-in devices, conflicts, account switches and network
   loss with the actual services. Confirm product credentials and leaderboard mappings.
3. Apply the reporting database migration before its Worker and release the corresponding
   clients last. Check the [reporting notes](../crash-reports.md). Keep older clients working.
4. For signed distribution verify the live signed catalogue before shipping the reader.
   Keep the loader switch reversible. Avoid promoting a hardware default based on desktop timing.

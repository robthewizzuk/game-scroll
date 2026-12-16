# From the first card to a move

A card should show up as soon as it can be played. A game with a large world should start
with the controls, collision and first view ready. One file still defines the game. Streaming
and the bundled test build exercise the same host, with different sources for game code.

## Follow a start

Open [Frame Lab](frame-lab.md), start the game and make a move. Look for the Play line and
the exported `starts` array. The host keeps the last 30 attempts in memory. Each has its
own sequence number, game ID, backend when known, timing marks and the gate state. The trace
itself contains no pointer coordinates, sensor values, saves or player IDs.

| Marks | What they tell you |
| --- | --- |
| `requested`, `code`, `promoted`, `kits`, `evaluated` | File read or download, promotion to foreground work, loading required kit exports and evaluating the module. A bundle or a cached file can skip stages. |
| `card`, `shown` | The host has the card and can show its preview. |
| `play`, `making`, `made` | The player pressed Play. Construction includes allocating the renderer if needed, preparing resources and any retries. |
| `covered` | First draw behind the loading screen. A visible shader can still be in the queue. |
| `surfaces` to `textured`, `shaderWait` to `shaders` | Texture and shader waits. The intervals can overlap construction and drawing. Adding their times together overcounts the delay. |
| `settled`, `ready`, `draw` | The gate decision, acceptance of play input and a draw after release. Inspect the gate for outstanding work or a timeout. |
| `input`, `afterUpdate`, `afterInput` | First accepted input, following simulation step and draw. The pause between `ready` and `input` belongs to the player. |
| `left` | The card was abandoned. Late asynchronous work must leave its trace alone. |

The first Play on a WebGPU card records `gate.queue` when it uses the deferred shader
queue. `serialMs` measures the wait behind other renderer work. `buildMs` measures
elapsed time preparing the queued draws. `yieldMs` measures time given back to the
browser, `capacityMs` time waiting for a pipeline slot, and `tailMs` the final wait
for submitted pipelines. These intervals fall within the opening frames and can
overlap the texture wait. Frame Lab also shows jobs built, pipelines requested and
the peak number in flight. The export splits out pipelines requested directly by
frames and reports any work already pending at the start. The figures measure
application waits. They cannot identify which shader occupied the driver.

The host records when the game handles an input. The [first-move test](../scripts/lib/first-move.cjs)
checks what changed inside the game. It drives the touch path, checks that input under the
cover is ignored and verifies the resulting observation. The [journey](../scripts/lib/first-journey.cjs)
goes further. In Solis Bay it reaches a ride, in Long Shadow it gets past Deploy and into the
mission, and in Parcel Dash it drives to a delivery and checks the score.

## What runs when

- The streamed feed gives the first card its own request. Later cards can arrive out of order.
  Queueing neighbours does not put them between the first file and the first visible game.
  A switch cancels further preparation for the old visit, including on a quick return to the same game.
  Game downloads and waits for kits each use a 20-second limit. A shared link releases
  the first slot after 10 seconds and can continue loading for up to two minutes.
  A short feed wraps as games scroll above the current card.
- A sleeping 3D card shows a preview. Reusable recipes can start on a settled card with bundled
  cast data. The speculative path checks Data Saver, connection, visibility and memory pressure
  before and after imports. Device creation and first-play reads wait for the player's tap.
- On Play a progressive game can prepare characters and other world data while the device starts.
  Each interrupted pass has a fresh game instance. Shared recipes can survive a retry,
  while a partially constructed game, a physics world and a scene belong to their owners.
  Workers can finish material details while the first covered frames compile the shaders.
  The model, cast and general workers announce when their scripts load. If no reply comes
  within 1.8 seconds, the app falls back to the same builders on the main thread. Once a
  worker starts, each dispatched job gets time appropriate to its work.
- A failed WebGPU start settles on WebGL. The adapter probes have 1.8 seconds each and
  renderer initialisation has 3 seconds. A late renderer is disposed. These limits apply
  to creating the device, separate from compiling the scene's visible shaders.
- Cached material images have a shared 900 ms decode budget. Missing layers are painted
  from their recipes. Under serious memory pressure the app skips that warm-up and the
  two Solis Bay leads can use hair strips even on WebGPU, through restarts of that card.
  A later visit can restore the full hair.
- Solis Bay can read about 210 KiB of bundled triangle indices for its six street figures
  on Play. WebGL and WebGPU reuse the same vertices and build the poses as usual. The card
  never waits for this file. It simplifies locally on a slow or invalid read, with a different
  cast or in development. After Play, Data Saver allows cast files already installed with
  the native app. It still prevents speculative reads and cast downloads on the web.
- A covered frame that has queued visible draws can wait for the queue to drain. A skipped
  redraw never counts as a stable frame. The normal first-start checks still require five draws,
  three timely gaps, textures and visible shaders. The test rejects a timeout or unfinished work.
- In Solis Bay the initial port, its collision, cast and vehicles are available at the start.
  Distant marina details can wait for the player to approach. `--regions` also leaves the card
  during loading, returns and checks the deferred area.

## Reproduce

Run these from the repository. Use a real graphics adapter for timings.

```sh
npm run build:bundled
CHANNEL=chrome node scripts/first-preview.cjs
CHANNEL=chrome node scripts/first-touch.cjs --immediate --journey --webgpu
CHANNEL=chrome node scripts/first-touch.cjs --immediate --journey --webgl
CHANNEL=chrome node scripts/first-touch.cjs --immediate --exercise --regions solis-bay
CHANNEL=chrome node scripts/first-touch.cjs --journey --switch
CHANNEL=chrome node scripts/catalogue-test.mjs --journey
```

The six-second check measures Play to the first game draw following a real touch. `--immediate`
taps the visible button without the default 550 ms preview wait. `--switch` reuses the same
browser for successive games. Without it the script starts a fresh browser per game.
`--repeat=5` repeats the requested route. `--cpu=2` slows browser CPU work and leaves the
graphics driver unchanged. Use the signed local catalogue for delayed downloads, invalid
entries and offline return. The first-touch script itself requires a bundled build.

## Memory after a swipe

Use `CHANNEL=chrome node scripts/scene-memory.cjs --webgpu --handles --laps=3` and repeat
with `--webgl`. The test deliberately collects garbage between laps. It checks whether the
host can let go of a scene and reports JS heap, backing stores and live graphics handles
separately. The handle counts include the shared renderer. They are not device memory
measurements. [Ownership and cleanup](resource-lifetime.md) explains cancellation.

On 16 December 2026, the ten-card route in local Chrome gave the following backing store
readings in MiB. Growth is the difference between the first and last laps, before the warning.

| Build | Laps | First | Last | Growth | After memory warning |
| --- | ---: | ---: | ---: | ---: | ---: |
| WebGL on `62d38c5c` | 4 | 279.10 | 376.27 | 97.17 | 295.51 |
| WebGL with prop and tree cleanup | 4 | 245.20 | 246.10 | 0.90 | 165.27 |
| WebGPU with sprite cleanup | 3 | 271.10 | 272.42 | 1.32 | 192.49 |

All three runs released every HD view. On WebGL, geometry bindings and shadow materials
can still retain large arrays without keeping the view itself. A prop first drawn before
its private instance list exists can leave bindings under two geometry IDs. Check both,
including when another active card uses the original geometry. Long Shadow's cutout
material also needs to release the shadow pass's reference to the tree atlas.

Run the full route to catch these cases. The short route only exercises Solis Bay and a
2D card. Repeat on real WebViews without forced collection for launch and memory decisions.

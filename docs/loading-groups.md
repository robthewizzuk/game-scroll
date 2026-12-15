# Loading 3D games and budgeting disk caches

## Build switch

The default build still loads 3D together through [gs-3d.js](../src/gs-3d.js).
Use `VITE_3D_SPLIT=1 npm run build` to test the three smaller imports. Omit the
flag to build the combined path. No catalogue change or game edit is required.

The [part list](../src/gs-3d-parts.js) keeps the same order and public names in
both builds. [The loader](../src/gamescroll.js) selects the union of the groups
named by [the game's requirements](manifest-analysis.md). The app still checks
the individual members after loading, and `StillLoading` covers synchronous
access to a part that has yet to arrive.

| Group | Parts | Extra work |
| --- | --- | --- |
| [Light](../src/gs-light.js) | `toon` and `bricks` | Request the Console renderer only when `toon` is named |
| [View](../src/gs-view.js) | `hd`, `ar`, `physics3d`, `tabletop` and `THREE` | Use the shared renderer |
| [World](../src/gs-world.js) | The other 18 3D parts | Wait for the mesh simplifier and register saved model reads for Play |

The app loads GPU code as each group arrives. Device creation and the first
Play reads still follow `GPU_AT_PLAY`. A player can already have a device when
a World game registers another read. Keep this case when testing transitions.
The PR `share-link` job plays the short mixed feed on both builds.

## Reproduction

Run the checks from the repository root with Playwright available.

```sh
node scripts/kit-test.mjs three-groups pick-games cache-budget
node scripts/three-groups.mjs
CHANNEL=chrome node scripts/three-groups.mjs --all
CHANNEL=chrome node scripts/three-groups.mjs --webgpu --all
node scripts/cache-pressure.mjs
```

The browser check builds each variant into its own temporary directory and
uses a separate loopback games host. Both builds play Stack → Bumper Bowl →
Carrom → Neon Drift → Bumper Bowl → Stack. The test restarts the page on
Carrom with the games host unavailable and verifies the cached file. With
`--all` it also starts a fresh browser for every game with 3D requirements on
the split build. Pass game IDs instead of `--all` for a smaller cold sample.
The test checks group readiness, a touch the game accepts, a subsequent draw
and page errors. WebGPU runs require an available adapter. A bricks-only game
can run without creating a GPU device.

The size check follows the static import graph in Vite’s manifest, counts each
output once and excludes entry JS. In the development trial, additional JS was
about 4.71 MB combined, 1.85 MB Light, 1.92 MB View and 4.68 MB World plus View.
The browser’s `bytes` field includes entry JS and additional requests made by
that page. Neither number measures GPU memory. The observed catalogue had 22
Light games, 36 View, eight World plus View and 193 without 3D requirements.

On 15 December 2026 all 66 cold games passed the split check on desktop Chrome
with WebGL forced and again with WebGPU available. In the latter run 63 games
created a WebGPU device. Build Rush, Kit Hunt and Pile Builder needed only
`bricks`. Both build variants also passed the mixed run and offline return
on each path. These trials exercised the loader before cache integration.

Keep the split opt-in pending cold and warm phone runs with identical first
cards. Compare time to the first accepted input and draw, bytes, peak memory
and heavy-game transitions on both graphics paths. Record the first-card
loading policy and which neighbours were allowed to preload. Desktop timings
from concurrent test runs cannot establish the phone gain.

## Persistent cache budget

The [cache adapter](../src/kit/cache-store.js) bounds each database open and read
to 1.2 seconds for the five stores below and the separate material bake cache.
If an open stalls, the adapter pauses new attempts for ten seconds and closes any
connection that arrives late. A missed read lets the game rebuild the asset.
Saves, catalogue signatures and game files have separate handling.

[cache-budget.js](../src/kit/cache-budget.js) controls only rebuildable data in
the following existing IndexedDB stores. Their limits are proportions of the
same total so that different workers can apply them independently.

| Data | Database | Largest share |
| --- | --- | ---: |
| People | `gs-people` | 256 MiB |
| Detail | `gs-detail` | 192 MiB |
| Sound renders | `gs-sounds` | 48 MiB |
| Sculpted shapes | `gs-sculpts` | 32 MiB |
| Impostor pictures | `gs-impostors` | 32 MiB |

On a valid storage estimate the total is the smallest of 560 MiB, half the
quota after a 32 MiB save reserve, and remaining space after that reserve.
A nonpositive result stops new writes. Pressure trims the affected store,
oldest first, in its own transaction. On roomy devices people keep their
single deferred trim after a burst of writes. Stores that see no write keep
their existing contents until touched. RAM limits are independent.

For distant trees the renderer keeps a spare copy of each baked picture.
On normal memory it can keep up to 32 MiB. Under pressure it retains the
most recently used 8 MiB at level 1 and drops all spare copies at levels
2 and 3. This leaves the active scene's textures intact. The first Play
reads only keys for the current code version and skips this read entirely
when memory is tight. Old builds' pixels are removed by key range.

Estimates are hints. The 32 MiB is headroom in the admission calculation.
It cannot guarantee space for a save or protect against browser eviction.
If an estimate is unavailable, the fallback ceiling is 280 MiB or the last
known lower ceiling. The helper accounts for pending writes and for commits
during a new estimate in the same execution context. A quota error pauses
writes there for ten seconds and requests a smaller trim in that cache.

The browser stress test uses a temporary profile, concurrent connections,
a simulated tight estimate and a real Chromium quota override after restart.
It verifies the saved turn in both player slots again after the failed write.
This helper never opens another database, deletes progress, changes the
offline game cache or changes the Settings action.

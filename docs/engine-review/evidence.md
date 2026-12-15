# Code and test evidence

[Recommendations](README.md) · [Engine comparisons](comparison.md) · [System decisions](systems.md) · [Build experiments](experiments.md)

Reviewed on 15 December 2026. This is a snapshot. Line references in the review point to the named revision or to the working branch where code differs.

## Which code was compared

| Label | Revision | Contents |
|---|---|---|
| Main | `origin/main` at `309503f4b424ef003c18d6c8cb237931872219b5` | Fetched upstream main, including the Vesperfall campaign and Bunker Breakout changes. Local `main` at `41792ef1` was 30 commits behind. |
| Work | `codex/solis-startup` at `b80f894edfb790d85a1b7d86e6cebb11f4592387` plus the two working game files | The local modified `bunker-breakout.js` and untracked `vesperfall.js` matched upstream exactly. Existing local review notes and fix logs were left alone. |
| Experiments | Separate disposable copies of main | Variations for web packaging, chunk loading and encoding only. None were applied to either runtime. |

The two commit tips differ in 40 files, including two games. The **tested game directories matched byte for byte** after including the working files. This is a comparison of two engine versions against the same games. A checkout of the branch commit alone lacks that parity. The tips have diverged with 17 commits unique to main and five unique to the branch, so a tip-to-tip diff is more useful here than a list of new commits.

| Area | Already on main | Current work and integration advice |
|---|---|---|
| First play | Three games set `progressiveStart`. Cast, opening style, visible-first work and street preparation already exist. Solis Bay already describes initial props and vehicles. | [main.js](../../src/main.js#L366) starts extra prop, ride and tree work around Play under memory guards. Reuse this preparation and measure which results are actually used. |
| World and models | Shared city, crowd, human, vehicle and procedural model code. | 18 kit JS files differ. Traffic planning moves to the worker, opening vehicles can be reused and character assembly and vegetation work change. See [city-cars](../../src/kit/city-cars.js), [human](../../src/kit/models/human.js), [solid-cards](../../src/kit/models/solid-cards.js) and [crowd](../../src/kit/crowd.js). |
| GPU and timing | Separate WebGL and WebGPU paths, preparation and shader caches, first-touch test. | [nowait](../../src/kit/nowait.js) and [texts](../../src/kit/texts.js) change reuse. The [branch harness](../../scripts/first-touch.cjs) adds immediate start, CPU slowdown and game selection. Keep the common harness during integration. |
| Integration | Main includes a later independent AR floor and anchor check. | Preserve main’s `scripts/ar-floor.cjs` ordering fix when reconciling. Keep game work separate from engine changes. Root dependency declarations and lockfile are identical. |

The code was inspected in isolated copies made from Git archives, using installed dependencies and a separate build cache. Main and work each produced a bundled build and a production streamed build. Node 26.10.0 with V8 14.6.202.34 on macOS arm64, npm 11.19.1 and Playwright 1.65.1 were used. Playwright was supplied separately as in the project's browser CI setup. No live service, signing secret or physical device was required. The [platform review](platforms.md) adds offline service fixtures and source checks. Native releases, installed desktop builds, remote services and end-to-end Cloudflare integration were untested.

## Why the first card can wait for the sixth

**Shared by both revisions.** With an empty streamed feed at the default memory setting, [pickDefs](../../src/main.js#L910) seeks six cards. On a cold cache it queues those six and starts prefetching the first eight. [remote.load](../../src/remote.js#L233) requests game code and the required engine groups together. [addBatch](../../src/main.js#L1081) waits for all six promises before retrying. It can then create six slides and prefetch eight more. Repeated requests for the same game share the pending promise.

I ran the actual `pickDefs` and `addBatch` functions from each revision with a fixed 20-game order, empty cache, no reranking, independent deferred promises per game and simple slide stubs. The first pass requested eight distinct games. Resolving 1–5, 7 and 8 and allowing the event loop to run left **zero slides**. Resolving game 6 produced six slides, activated game 1 and raised the distinct requests to 14. No clock or network speed was simulated. A refresh, filter change or other external trigger could change this sequence.

To test how often the dependency matters in a mixed feed, [diagnostics.mjs](diagnostics.mjs) ran the real [rankQueue](../../src/recommend.js) with the catalogue in manifest order and `gs.math.rng` seeds 1–10,000. Each used all 259 games, the all-games filter, empty history, no ratings, aggregate stats or learning, and no device exclusions. Counts below are queue prefixes requiring 3D by the emitted `needs`. Each row includes the preceding positions.

| Prefix of the same 10,000 queues | Any current 3D group | Would need World in the split | First game needs no 3D, a later one does |
|---|---:|---:|---:|
| First card | 2,559 | 343 | 0 |
| First two | 4,482 | 640 | 1,923 |
| First six, initial wait | 8,360 | 1,763 | 5,801 |
| First eight, initial requests | 9,086 | 2,272 | 6,527 |
| First 14, after first batch | 9,853 | 3,613 | 7,294 |

These are simulated requests, without timing, cache residency or user traffic. They show why the [per-game byte reductions](experiments.md#2-load-a-smaller-3d-group-first) cannot be applied to an entire session. A later card can still request World. A first-card change could help even with the current module layout.

**Trial.** Keep the ranked order. Present the first eligible game once ready, honour a shared link, then prepare the next card and fill the existing window when idle. Separate fetching a small game file from initialising its engine modules. Deduplicate shared loads, cancel only after the last user leaves and preserve bounded failure fallback. Compare time to card one, Play to first action, empty swipes, bytes, heat and memory. Keep the current policy if first play merely trades delay for a stalled next swipe.

## Startup measurements

**Play to return from the first game draw after a touch**, milliseconds. Each cell is the median of three launches. Lower is better. Full observations, touch times and phase records are in [starts.csv](starts.csv).

| Scenario | Solis Bay, main → work | Long Shadow, main → work | Parcel Dash, main → work |
|---|---:|---:|---:|
| WebGPU, 550 ms on card | 8,234 → 6,051 | 3,651 → 3,467 | 3,718 → 3,202 |
| WebGPU, immediate | 8,669 → 7,212 | 3,700 → 3,581 | 4,592 → 3,923 |
| WebGPU, same browser sequence | 6,617 → 4,749 | 3,743 → 3,350 | 3,211 → 2,717 |
| WebGL, 550 ms on card | 5,866 → 4,918 | 2,831 → 2,888 | 2,475 → 2,213 |

* The original threshold (now [six seconds](../first-play-review.md#checking-slow-starts)) rejected a result at or above 5,000 ms. Main missed **13/36**, including all 12 Solis launches and one Long Shadow WebGL outlier at 14,305 ms. Work missed **7/36**, all Solis. Its three settled WebGPU launches were 5,584–6,083 ms, its three immediate launches were 7,103–7,611 ms, and one WebGL launch took 5,104 ms. Eleven of twelve medians improved. The 57 ms Long Shadow WebGL change is inconclusive.
* Median settled Solis time fell 26.5%. Looking only at the harness phase labels, the median total for `first frames` fell from 3,856 to 762 ms and waiting for shaders from 2,050 to 1,000 ms. `making…` rose from 1,283 to 2,200 ms and waiting for textures from 717 to 1,883 ms. Independent phase medians do not sum to total elapsed time. Profile the new waits and overlap before attributing improvement to a particular change.
* All 72 observations used the requested backend, with zero recorded page errors. The maximum interval from the delivered touch to the next draw was 1,768 ms on main and 164 ms on work. This is a different measurement from the entire Play wait.

**Limits.** Desktop Chrome with GPU enabled, iPhone 13 viewport emulation, DPR 1, no CPU slowdown. The same branch harness ran against both bundled builds. Fresh browsers except in sequence mode, where Long Shadow was first, then Parcel Dash, then Solis. Run order alternated between builds. Browser timing can include other workstation load. Bundled mode preloads differently from a streamed app and browser automation affects warm-up. The test waits for play before sending a touchscreen tap. It cannot show an early tap being swallowed, a meaningful action, physical display latency, radio cost or heat on a phone. Three samples per case warrant investigation. They are too few for a stable percentile or a causal claim.

## Checks and coverage

| Check | Main | Work | Interpretation |
|---|---|---|---|
| Build games and production and bundled app | Pass | Pass | Same 259 game files, 2,456,507 bytes summed over emitted game modules. |
| `types-check`, `licences`, `check-changed --verify` | Pass | Pass | 110 typed names, 74 external runtime packages in 67 notices, workflow selection table matches. |
| Game lint and game types | Pass | Pass | Zero lint flags, 29 advisory hints. All 259 pass the `gs` misuse check and its 14 negative fixtures work. The check deliberately separates 115 game-local type notes. |
| `catalogue-test` | Pass | Pass | Temporary key, signed listing of 259 games, altered file and catalogue, wrong key, older version and allowed-host checks. This does not prove a release requires signing. |
| `stream-smoke --jobs 2` | 259/259 | 259/259 | Local streamed build with short random input under Chromium. A playability or performance claim requires deeper tests. |
| `web-test` | Pass | Pass | Web filtering, restricted links, Board fallback, Phone and QA checks. |
| Recommendations | Pass | Pass | All 13 existing ranking checks passed, including the offline run with Vite WebSockets disabled. |
| [Service probes](platforms.md#offline-service-results) | Same observations | Same observations | SQLite in memory, 12 migrations, site and client stubs. Reproduced duplicate reporting, dropped in-flight frame counts and concurrent local model prompts. |
| `kit-test -- --jobs 4 --times` | 194/195 | 195/196 | The sole failure is the same `sculpt-core` bit-exact assertion. |
| `first-touch` | 23/36 below 5 s | 29/36 below 5 s | Threshold failures are preserved in the data. |
| `app-test.cjs` | Outside this paired run | 309 checks passed, one failed | The square crowd triangle threshold failed. See below. |

### Crowd rendering check on work

The additional full browser run exited with one failure. In the [square scene assertion](../../scripts/app-test.cjs#L801), WebGL draw calls went from 94 to 62 (34.0% lower) and triangles from 180,665 to 132,500 (26.7% lower). The call criterion passes. The triangle ratio of 0.733 exceeds the required ratio of less than 0.70. Skeleton and crowd runs collected 18 and 21 frames respectively. Both reported 12 fps on this test setup. This was one working-tree browser run, with no matched main browser result.

I then ran [the same scene](../../src/detail-scenes.js#L285) in Node on **both** snapshots with the project’s [no-canvas shim](../../scripts/studio/lib/no-canvas.mjs), a stub view, real model and crowd code, identical random seed and the same camera. Size 0.1, 30 members, tier 2, 70° field of view, 240 × 320, 45 warmup positions followed by 20 at the start, then 91 samples from 0 to 1.5 seconds inclusive. The pose texture hash, per-level geometry counts, visible mesh index/position counts and per-frame Crowd counters agreed at all sampled points. On both versions the crowd alone averaged 10 members submitted, 15.1 draws and 102,855 triangles.

That isolates CPU-side work. It omits actual GPU rendering, full-scene culling and shadow passes. Treat the browser failure as open. Re-run both versions on the same camera timestamps and quality tier, report each pass and compare the pictures. Keep the separate real-time frame test and the current threshold while investigating. Avoid attributing the miss to the branch based on this one run.

### How much the tools already catch

Of 29 advisory lint messages, 14 concern smoothed text in pixel styles, six hand-made particles, five unspecified soundtracks and one each knobs, font choice, shake and first-tap handling. These are review leads. The [game type checker](../../scripts/game-types.mjs#L67) compares diagnostics against a permissive control pass. The [declaration file](../../src/gamescroll.d.ts) contains 1,865 occurrences of `Loose`, an alias for `any`, in work. An exported-name check cannot establish the shape of each options object. Prioritise precise types for new lifecycle, input, save and loading options. Ratchet existing coverage with real examples and intentional failures before tightening the whole catalogue.

### Shared numeric test failure

[sculpt-core.mjs line 32](../../scripts/kit-tests/sculpt-core.mjs#L32) compares the C/Wasm implementation with JavaScript. Splitting the assertion into operations with the same seed 12345 and 300,000 iterations isolated 31 unequal `atan2` results, maximum absolute difference 4.44 × 10⁻¹⁶. The corresponding `hypot` and `lumps` counts were zero. For example, inputs 10609.509128104968 and 49510.01265651526 returned 0.21109759523282262 in Wasm and 0.21109759523282265 in this JS runtime. Running the downstream mesh comparisons separately on main passed.

The same kit assertion also failed with 31 differences under Node 24.22.3 on this machine. I separately evaluated [the local arctangent polynomial](../../src/kit/models/sculpt-core.c#L57) on all 264,466 pairs of non-zero inputs from the seeded run. Separate rounding of the final multiplication and addition reproduced Wasm. Using Python’s `math.fma` at that step reproduced all the Node 26 results, including the 31 discrepancies. That is evidence for a rounding explanation. It does not establish the exact instructions in each JS binary. [ECMAScript defines approximated results for atan2](https://tc39.es/ecma262/multipage/numbers-and-dates.html#sec-math.atan2).

Treat this as a shared exactness failure. Keep the [bit-exact mesh requirement](../engine-traps.md#the-sculptors-webassembly) and the original failure visible. Use a common versioned reference for JS and Wasm wherever equality matters. Pin the execution environment for fixtures and run the existing [maths probe](../../.github/workflows/maths-probe.yml) on supported engines. If cache identity depends on the math, include the implementation version in the key. Pinning the Node major alone is insufficient.

## How much of the API is used

[kit-usage.csv](kit-usage.csv) includes every public name, loading group, decision, next step and the matching game IDs. The catalogue contains 87 Phone, 53 Pocket, 34 Advance, 22 Color, 19 Console, 17 Next Gen, 16 AR and 11 Board games across 63,601 source lines.

| Loading group | Public names | Games with a direct reference | Names with zero direct references |
|---|---:|---:|---:|
| Core | 59 | 259 | 19 |
| 3D | 25 | 66 | 6 |
| AI | 1 | 3 | 0 |
| Action | 13 | 3 | 4 |
| Play | 7 | 7 | 3 |
| Sketch | 1 | 1 | 0 |
| Icons | 1 | 22 | 0 |
| Smart | 3 | 1 | 2 |

Counts are distinct game files per name. A game can use several groups. Core denotes an available namespace, even when its implementation internally lazy-loads a library. The syntax scan recognises ordinary member reads and destructuring. It is a static sample of the checked-in catalogue. Indirect kit-to-kit use, the shell, runtime choices, external streamed versions and use frequency are outside it. For example, tabletop uses dice internally and the shell handles controllers. Do not remove a public name solely because its count is zero.

* 34 names have zero direct uses, 26 have one and 16 have two. Widely shared hooks include `tweak` in 258 games, `device` in 252, `sound` in 246, `effects` in 206 and `rounds` in 145.
* 31 definitions request `tick: 60` and 23 of these reference `Math.random`. Across all games 221 reference it. A random call can be cosmetic. Only `echo-loop` directly uses `gs.replay`, for a Ghost. Fixed updates alone provide no replay guarantee.
* 155 reference a `fillText` member, 86 include an arrow key literal, 39 reference `api.scoreArea`, 23 use `gs.controls` and three use `gs.prefs`. A manual check is needed to determine accessibility.
* 37 have sensor metadata, with 31 motion, 16 camera, seven microphone and one steps entry, overlapping. Twenty reference `api.save` directly including every Board game. Two carry save-version metadata, Critter Quest and Vesperfall. Wrappers can save for additional games.

## Reproduced edge cases

[diagnostics.mjs](diagnostics.mjs) is a read-only review tool. It exercises actual game modules and kit adapters against in-memory fixtures. Both snapshots produced identical findings.

| Area | Reproduction and result | What should pass next |
|---|---|---|
| Catalogue discovery | Compare [gsNeeds](../../src/game-modules.js#L22) and the emitted manifest with the syntax tree of every source file. The seven differences are listed below. | Verify required and optional features against current and previous client schemas. No changes from comments, aliases or formatting. |
| Full storage | Save turn 1, make the storage stub throw a quota error on `gs_saves`, save turn 2. `save` returns true and `load` sees 2, persisted data still contains 1. | Distinguish accepted in RAM, persisted locally and synced. Keep pending state and restore after restart. |
| Older writer | Save a v2 record, open via v1. A v1 write returns false but `clearSave()` removes the v2 record. `clearLocal()` also removed the newer value in the phone-only slot’s memory test. IndexedDB itself was outside that test. | Guard deletion and overwrites in both slots. Require a deliberate user reset to discard newer progress. |
| Cloud read fails | [Service fixture](service-probes.mjs) reports sign-in success, then rejects the load. The JS adapter requests a save anyway. | Distinguish an empty slot from a failed read. Preserve both copies until the state is known. |
| Cloud merge | Merge two different values stamped 100, then reverse their order under another ID. Results are 1 and 2 respectively. | Both arrival orders converge, including delete, restore, duplicate and skew fixtures. |
| Limit units | A JSON value with 4,000 `界` characters occupies 4,008 UTF-16 code units and 12,008 UTF-8 bytes. The 8,192 check accepts it. | Specify the unit, preserve old reads and separately account for the final packed cloud payload. |
| Navigation | Retain five [NavMesh3D](../../src/kit/nav3d.js#L81) objects. The first is marked destroyed when the fifth is created. The other four stay live after owner release. | Evict only unreferenced entries. Release crowds and queries before their maps. |
| UI | Make a [Yoga panel](../../src/kit/ui.js#L39) in `ownedBy`, call `release(owner)`. The tree remains until `free()` is called explicitly. | Releasing an owner frees its remaining UI tree exactly once. |

The last two are isolated lifetime tests. They do not establish that a current game is leaking. No game in this sample directly referenced `gs.nav3d` or `gs.ui`.

### The seven catalogue differences

| Games | Missing or extra requirement |
|---|---|
| `auction-snipe`, `sevens-cards`, `till-rush` | Missing `art` from root destructuring. The first uses `face`, `item` and `name`, the second `face` and `name`, the third `face`. |
| `card-lanes`, `sling-smash` | Missing destructured `tweak`. |
| `long-shadow` | Extra `characters.Reactions` from a comment. |
| `tavern-dice` | Extra `physics3d` from a comment. |

The trial parser passed seven focused fixtures. It ignored redundant namespace-only entries when a required member already implied them. All detected names resolved against the current full API, with no observed change to special API features or inferred sensors. This explains a compatibility risk on older clients. There was no demonstrated crash. The review walker is intentionally limited, especially around mutation, arbitrary aliases, computed properties and optional access. A shipping parser needs explicit rules for those cases.

## Repeating the checks

Use isolated copies with the matching lockfile, installed dependencies, and the repository’s [browser prerequisites](../../.github/actions/browser/action.yml). For the game set used here, take the two game files from the recorded main tip when reconstructing work. Keep the branch version of `scripts/first-touch.cjs` in each comparison copy. The following commands describe the checks and their order. The build and test commands write ordinary generated output in those copies.

```sh
npm run types-check
npm run licences
node scripts/check-changed.mjs --verify
node scripts/game-lint.mjs --hints
node scripts/game-types.mjs --all
node scripts/game-types.mjs --self-test
node scripts/build-games.mjs
node docs/engine-review/diagnostics.mjs
node docs/engine-review/service-probes.mjs
node scripts/recommend.mjs
node scripts/game-services.mjs --csv
npm run kit-test -- --jobs 4 --times
npm run catalogue-test
node scripts/stream-smoke.mjs --jobs 2
node scripts/web-test.mjs
npm run build -- --mode production --manifest --outDir stream
npm run build:bundled
CHANNEL=chrome node scripts/first-touch.cjs
CHANNEL=chrome node scripts/first-touch.cjs --immediate
CHANNEL=chrome node scripts/first-touch.cjs --switch
CHANNEL=chrome node scripts/first-touch.cjs --webgl
```

Repeat the last four three times per snapshot, saving stdout separately even on failure. Run each review probe as its own process. Copy the probes into a test checkout that predates them or use absolute paths when both copies share the same installed libraries. They read the source under the current working directory. The service probe uses Node’s built-in SQLite and substitutes fake browser globals for its own process. Expected diagnostics include rejected older saves, a duplicate Capacitor registration for the fake provider and a synthetic failed cloud read. For the additional working app check, run `node scripts/app-test.cjs` as described in [testing](../testing.md).

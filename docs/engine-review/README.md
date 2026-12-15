# Game Scroll engine review

[Implementation and rollout](implementation.md) tracks what changed after this baseline, which
games exercise each feature and what still needs device or service testing.

15 December 2026 · [Main vs current work](evidence.md) · [Godot, Unreal and Unity](comparison.md) · [Frameworks and custom code](systems.md) · [Build experiments](experiments.md)

**Keep one-file games, the `gs` API and streamed delivery.** Put the next engine effort into reliable first play, durable saves, shared controls, reproducible playtests and tools that show makers what happened. The largest justified internal change is to give each card explicit control over the work and resources it needs.

The 259-game catalogue already has 110 public names, including physics, animation, replay, procedural worlds, navigation, AI, audio and live tuning. Of those names, 76 are referenced directly by at most two games. Indirect use and compatibility still matter. Making the existing features work together should help more games than adding another broad collection of genre kits.

**Let a ready first card appear while the rest of the feed loads.** In an [isolated test](evidence.md#why-the-first-card-can-wait-for-the-sixth), holding back only card six left the feed empty. In 10,000 neutral simulated feeds, 5,801 began with a game that needed no 3D group but had one among the next five. The startup branch tackles a separate wait that happens after Play.

## What the branch changes

The comparison uses fetched `origin/main` at `309503f4` and `codex/solis-startup` at `b80f894e` with the working Bunker Breakout and Vesperfall files. Those files match main, leaving **the same 259 games on both sides**. The local `main` branch was older. These [results and limitations](evidence.md#startup-measurements) matter when deciding which work to carry forward.

| Question | Finding | Decision |
|---|---|---|
| Does the startup work help? | In 72 desktop Chrome starts, the number at or above five seconds fell from 13/36 on main to 7/36 on work. Settled WebGPU Solis Bay median improved from 8.23 s to 6.05 s. Immediate starts still took 7.21 s at the median. | Keep the direction. All seven remaining misses were Solis. Profile construction and texture readiness before spending more time on shader work. |
| Does all of 3D have to load together? | An isolated main build split the 25-name group. 58 of 66 games with 3D needs fit lighter groups, cutting their extra static WebGL JS by 59–61%. The heavy path barely changed. | Pilot the split for lighter games. Pursue a separate critical-path fix for Solis. |
| Is the web package carrying avoidable weight? | Filtering opening characters for excluded games cut a web build from 120.75 to 52.79 MB. Web tests passed. | Land a target-aware build rule and a size check. These are deployment bytes. |
| Is the baseline green? | Both passed 259/259 streamed smoke cases, browser web checks and signed test catalogues. Both failed the same exact maths assertion. Work’s additional app run passed 309 checks and missed the crowd triangle target. | Keep these failures open. Neither establishes a new branch regression. Validate on real Android and iOS devices before promoting performance changes. |

## First release gates

These changes protect existing games while feature work proceeds.

1. **Verify release signing and compatibility.** Both local production configurations selected the unsigned path. Signed tests use a temporary key. Verify the packaged release, cached offline start and rollback using a newer signed listing. Replace regex feature discovery with a build-time syntax scan. Five games had missing requirements and two had false requirements. Keep the previous-client names list and declare behavioural changes explicitly. [Release checks](systems.md#release-checks-for-streamed-games)
2. **Protect saved turns.** A simulated storage failure returned `true` while the previous turn stayed in storage. An older client could clear a newer save it could not overwrite. A fake provider received a write request after a failed cloud read. Surface durable and pending status separately, guard clears and distinguish failed reads from empty slots. All 11 Board games call `api.save`. [Reproductions](evidence.md#reproduced-edge-cases) · [Cloud and Play Games checks](platforms.md#what-to-change-before-relying-on-release-data)
3. **Resolve baseline failures without relaxing tests.** Retain the branch’s faster preparation, preserve main’s AR floor test fix and compare the crowd scene at identical camera positions and quality. Give the sculptor a stable numeric reference across engines. [Test evidence](evidence.md#checks-and-coverage)

## Ranked core features

Phone performance, game quality and maker productivity have equal weight. First play and cleanup lead because they affect the whole feed. Shared controls come before replay so that a test can record what the player meant to do. Replay in turn lets a maker compare changes from the same starting point. The smaller 3D groups rank sixth because the setup benefits a subset of games and the phone gains still need testing.

Effort is relative. **Small** fits an existing adapter, **medium** spans a few systems and **large** changes a shared runtime contract or needs staged migration.

| Rank | Addition | First usable version and success test | Effort |
|---:|---|---|---|
| 1 | **First card and first playable scene** | Present card one independently. Load the first playable area, collision and controls before Play completes. Trace download, queue, construction, textures, shaders and first action in Frame Lab. Test a slow neighbour and immediate Play in Solis Bay, Long Shadow and Parcel Dash. | Large |
| 2 | **Card, round and region ownership** | Pass an explicit owner through workers and resource requests. Cancel abandoned work, discard late results and release the last reference. Fix navigation maps and Yoga disposal first. Verify overlapping cards, five held maps and repeated resets. | Large |
| 3 | **Action maps with explicit cancellation** | Bind touch, keys, pad and optional motion to the same actions. Separate menu, game and pause contexts. Start with Carrom and Bunker Breakout. An interrupted pull must never commit a turn. Two thumbs, handedness and touch-only play must work. | Medium |
| 4 | **Record a play as a regression test** | Extend Ghost, Recorder, fixed ticks and seeded watch. Record actions, clock, build, seed streams and optional state checks. Replay Echo Loop and one Board game at different display rates. Report the first divergent tick. | Medium |
| 5 | **Maker inspector and time controls** | Join Studio, Frame Lab, debug drawing and `gs.tweak`. Pause, advance one tick, inspect input ownership, body contacts, scene state and active jobs, change a knob and replay. Export a small failing case to the existing CLI and MCP. | Medium |
| 6 | **Smaller loading groups and shared cache accounting** | Trial Light, View and World groups. Keep a separate budget for rebuildable data with save headroom. Test a 2D → Console → Board → Next Gen → 2D scroll, cache pressure and offline return. | Large |
| 7 | **Accessible HUD and localised text** | Label interactive regions with role, name, value and action. Offer score-safe layout, scalable text, focus order and direction-aware wrapping. Pilot a Board game and a word game with screen readers, long strings and touch. | Medium |
| 8 | **Reusable object and scene recipes** | Build small local factories on `Things`, `Node` and `Scenes`. Add scoped signals and automatic unsubscription. Reuse one recipe in two games with independent state, teardown and replay. Keep a plain function valid. | Medium |
| 9 | **Visual level and path tools** | Extend the existing save-to-file workflow with a grid, path, spawn and trigger preview. Round-trip one Echo Loop room or Critter Quest map into a marked JS literal. Preserve comments and make repeated saves produce no diff. | Medium |
| 10 | **Animation markers, camera and sound cues** | Share timed markers across sprite events, pose clips and cutscenes. Add reversible mixer settings, captions and camera framing guides. Test skip, loop, pause and reduced motion without duplicate cues. | Medium |
| 11 | **AI and world budgets** | Schedule perception, path queries and distant actors by relevance. Inspect decisions, routes and time spent. Keep nearby simulation and game rules stable when lowering detail. | Medium |
| 12 | **Versioned challenge and ghost runs** | After reliable replay, add an optional local daily route and best-run ghost. Match game hash and rules version. Start offline. Reassess shared challenges only after the local experience proves useful. | Small after replay |

## First implementation sequence

| Order | Deliverable | Evidence needed to move on |
|---|---|---|
| A. Small isolated changes | Add failed-save fixtures and version guards, release signing assertion, manifest comparison in reporting mode and target-aware web packaging. Triage the two test failures in their own changes. | Reproducers cover each bug, previous games and saves remain usable, filtered web output retains Board play and native keeps the intended cast. |
| B. One complete start | Let the first card appear before a slow neighbour. On the startup branch, give Solis’s initial scene an explicit list of essential and optional work, one owner and a traced gameplay action. | Meet the current six-second test, verify the first move, and show that swiping away stops optional work. Preserve the next swipe and the fallback until device checks pass. |
| C. One complete maker workflow | Implement cancel-aware controls, a seeded recording and an inspector with automated replay on two different game styles. | The same fix can be reproduced by a maker and CI without extra game files. Existing game callbacks still work. |
| D. Expand on evidence | Pilot the loader split, cache helper and semantic HUD. Move on to factories and editing only as real games adopt them. | No extra base-path work for an ordinary 2D card, measured benefit on lighter games and unchanged saved progress. |

**Defer** a wholesale engine swap, a mandatory ECS, a second physics engine, a general visual scripting language and real-time multiplayer infrastructure. Revisit each against a named game, measured constraint and migration path for old clients. The [system review](systems.md) gives the package alternatives and reasons for each decision.

## How to use the supporting material

* [Feature comparison](comparison.md) links each of 27 areas to the corresponding Godot, Unreal and Unity documentation.
* [System decisions](systems.md) covers framework choices, creative tools and custom runtime code. [Build experiments](experiments.md) gives the loader, web, codec and module results.
* [Native and service review](platforms.md) covers all 11 local bridges, desktop, game services, sharing, reporting and the [offline Worker checks](service-probes.mjs).
* [Validation plan](validation.md) defines the mobile test matrix, replay contract, old-client rollout and proposed acceptance tests.
* [Evidence and commands](evidence.md), [diagnostic script](diagnostics.mjs) and [72 raw starts](starts.csv) make the findings inspectable.
* [All 110 public parts](kit-usage.csv) · [97 package declarations](packages.csv) · [481 shared JS files](source-map.csv). The CSV files can be sorted by system, usage, dependency, decision or change from main where applicable.

This baseline predates the code changes. See [implementation and rollout](implementation.md)
for what the engine now provides, the pilot games and the checks still needed before distribution.

# Testing Game Scroll quickly

How to check a change without waiting longer than you need to. Written for people and AI tools
(Claude Code, Codex, Gemini CLI...) working in this repo. The times below were measured on a
4-CPU cloud machine (2026-11-09), about what the GitHub PR check gets.

## First

- `npm ci` before anything else in a fresh checkout, and again after pulling a change to
  `package-lock.json`. A stale `node_modules` (say three 0.186 where the lock says 0.187) gives
  errors that look like real bugs.
- Most browser checks play the **built** app (`dist/`). Run `npm run build:bundled` (about 2 s) after
  every change and before them, or you test the old code. `budget.cjs`, `look-compare.cjs` and
  `perf-bench.cjs --profile` run the dev server instead and need no build.

## Before you push: what the PR check would run

`npm run check-changed` reads what you changed (against `origin/main`, committed or not) and runs what the PR check
would: the quick steps of its `check` job, the kit test parts that reach your changes, and the whole game check for
each game you changed. Then it names the slower jobs the PR check will also run for those files (the 3D looks, the
upscalers, the app test, the sample of games...). One line a step on a pass; on a failure, the end of that step's
output and the command to run it again.

| Run | What it does |
| --- | --- |
| `npm run check-changed` | the quick part here (1 to 2 min, plus 30 s to 3 min for each changed game), then the names of the slower jobs |
| `npm run check-changed -- --plan` | runs nothing: what would run here, and each slower job's commands |
| `npm run check-changed -- --only app` | also runs one slower job here (`--only app,talk` for several, `--slow` for all of them: many minutes) |
| `npm run check-changed -- --since <ref>` | compares with another commit or branch |

Which files turn each slower job on is one table, in `scripts/check-changed.mjs`; the workflow's `plan` job asks the
same file, so the two cannot disagree. A new slower check gets a row there (`PARTS`: its files; `SLOW`: what it runs)
and a job in `.github/workflows/game-pr-check.yml` with `if: needs.plan.outputs.<part> == 'true'`; the `check` job's
"table matches this workflow" step fails when one has it and the other has not.

## Which check for which change

| You changed | Run | Time |
| --- | --- | --- |
| One game file, all at once | `node scripts/check.mjs <id>`: lint, types, unique, the streamed build, smoke, streamed, fold, sweep (3D games), the playtest bot and the lazy tricks, the play checks side by side, with one report (each problem's line in the game's own file, the code on it and what to do; a crash while playing is traced back through the build's source maps). then the speed report (`budget.cjs`, alone so nothing else slows it; `--no-speed` leaves it out). `--quick` only the code checks, `--json` for tools | about 40 s to 1 min (3D longer); `--quick` 2 s |
| Touch play, music, sensors and release on exit | `node scripts/touch-fallback.cjs` runs a locally signed stream with simulated permissions. Append `simple` for Ant Trail, Arrow Maze and Bumper Bowl, `tilt` for Tilt Maze, `garden` for Bubble Garden or `beat` for Beat Crypt. The optional `goals` run reaches both Beat Crypt and Bubble Garden goals using timed touches. Use `CHANNEL=chrome` for installed Chrome. Check real touch, prompts, sound latency and native AR on devices too. | about 1 min with a warm build cache |
| Kit guides (`docs/kits/`, after changing `src/gamescroll.d.ts`, a kit's docs, or adding a part of `gs`) | `node scripts/kit-guides.mjs` remakes the pages' lower halves and the index; `--check` (the PR check) fails only for a part with no page or an index out of step; `npm run kit <name>` prints one page as it is now | about 2 s |
| What a game looks and plays like, before and after a change | `npm run watch <id> [knob=value knob*factor ...]`: plays it with seeded taps and saves a strip of frames with the score over time, rounds and frame times; with knob changes, before and after from the same start (the file is not changed); `--seconds`, `--frames`, `--taps`, `--json` | about 20 s a play |
| A game's knobs (its `gs.tweak('Feel', ...)` numbers) | `node scripts/knobs.mjs <id>` lists them; `node scripts/knobs.mjs <id> speed=140 jump*1.2` changes them in the file (only those numbers) | instant |
| How real games use a part of gs | `node scripts/examples.mjs <name>` (`Feel.coin`, `gs.physics`, `Ready`, any text): the shortest games that use it with the lines, its declaration in `src/gamescroll.d.ts` and its place in `docs/maker-kit.md`; `--kits` counts the games using each kit | under a second |
| One game file | `node scripts/game-lint.mjs <id>` (it also gives kit hints: advice, never a failure), `node scripts/game-types.mjs <id>`, `npm run games`, then `node scripts/smoke.cjs <id>` and `node scripts/stream-smoke.mjs <id>` | under 20 s |
| How games use `gs` (a kit, method, option or definition field that doesn't exist) | `npm run game-types` (every game against `src/gamescroll.d.ts`; `-- --self-test` checks the check, `-- --all` also lists what it leaves alone) | about a second |
| Does a game play differently from the others? | `node scripts/unique.mjs <id>` (its three nearest games and what they share; no ids: the closest pairs of all; `--since origin/main...HEAD`: the games a branch adds or changes; `--self-test`). A near-copy (new names on the same code) fails; a near-twin (plays and reads like another) is a warning | 4 s |
| A 3D game (Console, Next Gen, AR, Board) | add `node scripts/sweep.cjs <id>` | 20 s to 2 min |
| A game's speed | `npm run speed <id>` (`node scripts/budget.cjs <id>`): the speed report, see [Speed report](#speed-report) | about 25 s |
| A phone's frame lab recording | `node scripts/budget.cjs --lab <report.html or summary.txt>` (`-` reads pasted text): the same advice from what the phone measured | instant |
| Can the goal be reached? | `node scripts/playtest.cjs <id> [--budget 20] [--strict]`: a bot plays faster than real time and tries to win (see below) | about 20 s a game |
| Can it be won without playing? | `node scripts/lazy-check.cjs <id>`: the lazy tricks (doing nothing, holding the middle, mashing one spot, circles, swiping back and forth) played faster than real time; fails if one wins or the game scores left alone, warns past half the goal (see below) | about 10 to 30 s a game |
| Layout, cards, folding | `node scripts/fold.cjs [id ...]` | about 12 s |
| Feed swiping | `node scripts/feed-jank.cjs [swipes] [--filter nextgen]` (compare before and after, not with a phone) | about a minute |
| The feed jumping back, or doing 3D work mid-swipe | `node scripts/feed-snapback.cjs [swipes] [--filter nextgen] [--cpu 4]`: finger flicks down the feed, each touch carrying its own time; counts swipes that sprang back or didn't move on, and the Next Gen live frames and loading passes that began while the feed was moving. `RESIZE=0` adds a resize after each flick (`BARS=40`: a real one), `DIRECT=1` puts the 3D canvas on the cards as the phone apps do | about a minute |
| The 3D feed after playing (resting cards, kept shaders) | `node scripts/feed-rest.cjs [--played a,b] [--made]`: a first launch plays a few Next Gen games, a second on the same profile flicks and rests through the Next Gen feed (resting on), and says which frames came late while a swipe moved, whether the main thread or the graphics process held them, and what ran. On a phone, the QA report's "FEED HITCHES ON THIS PHONE" (`src/hitches.js`) says the same | about 4 minutes |
| Shared game links, or how the feed starts (`src/share.js`, `openShared` and `playNow` in `src/main.js`, the catalogue in `src/remote.js`) | `node scripts/share-link.mjs [id]`: opens the streamed web app from a shared link on quick, slow and stale connections (builds what it needs) | about 30 s |
| The web version (`src/web.js`, Next Gen and AR games out of the feed and "get the app" in the menu with its note that the builds are betas, board games without AR, the QA panel on the logo and in My games with a visitor's own numbers only, `.github/workflows/web-pages.yml`) | `npm run web-test`: builds the web version and opens it as a visitor would | about 40 s |
| The QA panel and the report it copies (`src/qa.js`): this player's own plays and this phone's frame times, nobody else's numbers, and no fetch of them | `node scripts/app-test.cjs qa` after `npm run build:bundled`; the web version's panel is in `npm run web-test` | 10 s |
| Shared links' pages and `play.game-scroll.com` on its own (`workers/hearts/src/sharepage.js`, `share()` in `workers/hearts/src/index.js`) | `cd workers/hearts && npm test`: the buttons (the browser version first; the app first for a Next Gen or AR game), the link-preview tags, the bare address going to the web feed | about 40 s |
| A game's link-preview picture (`scripts/og-images.cjs`, made when the website is built: `.github/workflows/site.yml`) | `npm run og <id ...> -- --sheet og.png`: plays those games and writes `dist-og/<id>.jpg` (1200 x 630) and one sheet of them to look at; with no ids, every game | about 4 s a 2D game, 10 s or more a 3D one |
| The Mac and Windows app (`desktop/`, `src/desktop.js`, the computer branches in `src/kit/speed.js` and `src/kit/hd3d.js`) | `npm ci --prefix desktop`, then `npm run desktop:test` (Linux: `xvfb-run -a`): the app's address, what the page can reach, the computer's speed class, a 2D and a Next Gen game, `gamescroll://` links ([docs/desktop.md](desktop.md)) | about 40 s |
| A kit in `src/kit/` | `npm run kit-test -- --changed` (only the parts that reach the files you changed; `npm run kit-test fluid city` runs parts by name, `npm run kit-test` all of them: see [Kit tests](#kit-tests)), then smoke the games that use it (`node scripts/pick-games.mjs` names the best few per style) | a few seconds to 1 min + games |
| Kits that find each other (`src/kit/links.js`, and the `link` option and the lookups in the kits that use it: `outdoors`, `marks`, `sky`, `water`, `sea`, `cloth`, `gas`, `fluid`, `combat`, `structure`, `reactions`, `foley`, `sound` Ears, `camera`, `city`, `physics`, `physics3d`, `models/trees`, `vehicles`, `craft`, `gadgets`, `destruction`, `regions`, `soft`, `tiles`, `ai`, `senses`, `tactics`, `movers`) | `npm run kit-test` (one set a card, what is given wins, false is none, one wind through cloth, rain, smoke, the sea, sand and particles, weather on water, Foley finding it all, a blast felt by everything, shots, the camera rig), then `node scripts/links.cjs out.png` and again with `--webgpu`: one yard as a game makes it over the same yard with `link: false` on everything, and what each row measured | 90 s + 1 min each |
| Physics through the kits (`src/kit/physics.js`, `physics2d.js`, `physics3d.js`, and the `world` of `vehicles`, `craft`, `gadgets`, `combat`, `destruction`, `structure`, `arena`, `props`, `city`, `voxels`, `cloth`, `soft`, `flow`, `fluid`, `gas`) | `npm run kit-test` (riders, karts and craft that are solid, a floor that is a true plane, grapples, shots, lobs and barrels, shatter and slice, props, voxels, cloth, dents, rivers; 2D walkers, tile maps, cars, jelly and water; and "no kit is its own physics engine": the simple 2D world's names and numbers, a swept shape, the arena ball's predicted path against the real ball, 3D ropes and sheets over bodies), then `node scripts/rapier.cjs film.png [acts=kart,props,shatter,car,cloth,voxels,blast,city] [cols=6] [cell=300x220] [--webgpu]`: a row a kit doing something in one World3D, a picture every so often along it, and what happened in numbers (the same on both backends: the physics doesn't depend on the drawing). The cloth act is drawn every frame, as on WebGPU the cloth takes its steps when the view draws | 3 s for the tests, then about 2 min a film |
| How a 3D round starts: the loading screen after Play (`getReady` in `src/main.js`, `src/kit/getready.js`, what the 3D kit says it is still waiting for) | `node scripts/app-test.cjs ready` after a build, then `node scripts/round-start.cjs [id ...] [--webgpu]` (see "Play on a 3D game" below) | 1 min, then about 10 s a game |
| What happens when the graphics chip is lost (`lostGPU` in `src/kit/gpu.js`, `mendStep` in `src/main.js`, a view's `newRenderer()`) | `node scripts/gpu-loss.cjs [id ...] [--how cdp\|destroy] [--times n] [--when round\|gate\|feed] [--shots dir]` after a build: crashes the browser's graphics process in a round and checks it pauses, comes back on WebGPU, draws as before and is reported (see docs/webgpu-move.md, When the device is lost) | about 40 s a game |
| What the app does around a game (screen kept on, finer touch, even pixels and the LCD look, the one-line soundtrack, the phone-only save), the font library, and the 2D looks (materials, slabs, water, stickers, sketch pen, ink, icons) | `node scripts/app-test.cjs [awake\|touch\|pixels\|music\|saves\|fonts\|looks\|tour\|loading\|ready]` after a build (`npm run app-test` does both; `SHOTS=<folder>` saves a picture of every font and look) | about a minute |
| Sound (`src/sfx.js`, `src/kit/sound.js`, `acoustics.js`, `instruments.js`, `foley.js`, `radio.js`) | `npm run sound-test [sounds\|band\|clock\|level\|cap\|foley\|speech\|radio]`: renders the sound off screen and measures it (every ready-made sound is heard and none is too loud, the limiter holds, instrument sets are as loud as each other, the music clock keeps the beat through a frozen frame, a sound behind a wall comes out quieter and duller and a room rings by itself, only 32 sounds play at once with the quietest giving way, and the world's own sounds: a knock and a step on every material, a box dropped in a physics world, what is underfoot, a car going up through the gears, and the car radio: a song through the car speakers, muffled from the pavement, the dial's hiss, a DJ's break) | about 2 min |
| A starter template (`scripts/templates/`) | `npm run new zz-try --style <style>`, then lint, types and smoke it like any game, and delete it | under 30 s |
| The 3D look (hd3d, toon3d, post effects, a three.js update) | `node scripts/look-compare.cjs save base` **before** the change, `check base` after; add `--webgpu` to check the WebGPU path | about 16 s each |
| The AR kit (`ar3d.js`, `ar-floor.js`, `ar-room.js`, `native-ar.js`) or a native AR plugin | `npm run kit-test` (rooms played through the floor search, depth pictures and room light through the room maths), then `node scripts/ar-floor.cjs [word] [--shots dir] [--webgpu]`: Bin Flick and AR Lab against a pretend native AR phone ([ar-3d.md](ar-3d.md), Testing). Then AR Lab on a real phone | about 4 min |
| Leaves as solid shapes (`src/kit/models/solid-cards.js`, the leaves of `trees.js` and `plants.js`, `lkGrow` in `looks.js` and `leafGrow` in `hd3d-gpu.js`) | `npm run kit-test solid-leaves` (a traced disc, cut cards and their numbers, stalks, the way out, the colour carried out), then `node scripts/solid-leaves.cjs sheet.png [kinds=oak,palm,ivy] [views=near,mid,far] [cell=300x300] [levels=off] [--webgpu]`: a row a kind, cut-out cards beside solid shapes near and further off, the leaf triangles drawn in each view and the view's triangles under 4 pixels (`levels=off`: no coarser levels where they're small, to compare), and on WebGL how many leaf pixels each way shades with a chip's early depth test (`nogrow`: no growing when small; `cardsgeo`: the solid look on the cards); then `node scripts/look-compare.cjs check base` on both backends (trees, city) | 2 s, then about 2 min |
| Creatures (`gs.models.creature`: `src/kit/models/creature*.js`) | `npm run kit-test` and `npm run kit-browser` (every animal's bones, poses, speeds and sculpt), then `node scripts/creatures.cjs sheet.png [like=dog,cat] [seed=3] [cols=walk@.25:side,fly:three] [lod=1] [bones] [--webgpu]`: a sheet with one row an animal and one column a pose, to look at; `PICK=creatures node scripts/look-compare.cjs` for the look | about 20 s, then 2 s an animal |
| People who react (`src/kit/reactions.js`, `src/kit/ragdoll.js`, `World3D.ragdoll`) | `npm run kit-test` (the ragdoll's limits and muscles; a nudge, a shove, falls from each side, limp, a trip, a blast, bracing, a wall, a ledge, acted falls, a mover), then `node scripts/reactions.cjs film.png [who=human\|person\|figure] [acts=shove,fallBack,runTrip] [view=side\|three\|front\|back] [cols=10] [phys=0] [--webgpu]`: a row for each thing that happens to a person, a picture every so often along it, to look at, and what happened when (`ALLWARN=1` with `dbg=6 joints=armL,foreL` prints joint angles) | 2 s, then about 15 s an act |
| Cover in 3D and shooting from a car (`src/kit/cover3d.js`, `DriveBy` in `src/kit/combat.js`), swimming (`src/kit/swim.js`), weapons (`src/kit/arsenal.js`, `src/kit/models/weapons.js`, `src/kit/impacts.js`), and poses of any kind (`src/kit/poses.js`) | `npm run kit-test` (cover found from a World3D, snapping, sliding, running to the next, peeking, blind fire, a squad in 3D; the windows a seat shoots through; the arsenal, pouch, loadout and pickups, a rifle in both hands, cases that land; swimming in a pool: wade, tread, dive, breath, climb out), then `node scripts/pose-sheet.cjs sheet.png poses=coverHighL,coverLowL+blindOver,sit+carAimL [who=human\|person\|figure] [views=three,front,side,top] [prop=wall\|low\|seat\|water] [--webgpu]`: a picture of each pose from each side, to look at; a weapon held: `poses=idle+aim~rifle:aim,idle~bat:ready` (`~kind:how`); hits on each surface, a muzzle flash and spent cases (`src/kit/impacts.js`): `page=impacts [surfaces=metal,stone,glass] [t=.06]` | 2 s, then about 2 s a picture |
| Buildings that come apart (`src/kit/structure.js`, `buildingPieces` in `src/kit/models/buildings.js`) | `npm run kit-test` (the cut into pieces for every style, hits and blasts, what holds what, a big bomb, physics, reset, your own boxes), then `node scripts/structure.cjs film.png [style=brick\|plaster\|concrete\|stone\|timber] [acts=shell,corner,upstairs,roof,shots,ball,big,level] [size=8x6x2] [view=three\|front\|side\|back\|top\|in] [cols=8] [phys=0] [dust=0] [--webgpu]`: a row for each thing done to a building, a picture every so often along it, to look at, and how many pieces broke, fell and landed, what still stands and what a frame cost | 3 s, then about 12 s an act |
| Water you can disturb (`src/kit/water.js`: `gs.outdoors.Water`) | `npm run kit-test` (the same waves as before, calm water doing no work, rings, the square that follows the centre, splashes, watched things and wakes, shallows and shore foam, under the surface, rain, your own material), then `node scripts/water.cjs film.png [acts=pebble,rock,drop,boat,swim,rain,shore,wade,under] [cols=8] [cell=300x210] [cells=128] [reach=24] [waves=.6] [view=top\|near] [from= to=] [--webgpu]`: a film strip, a row for each thing that happens to the water, and what a frame of `water.update()` cost. Look at it on WebGL and with `--webgpu` |
| Weather that changes the world (`src/kit/cover.js`, `Weather` in `src/kit/sky.js`, `AIR_WET` in `src/kit/hd3d.js`, `gpuWet` in `src/kit/hd3d-gpu.js`) | `npm run kit-test` (the map of what the sky can see: filling, following, finding changes, meshes; rain soaking in, pooling and drying; snow settling and melting; roofs keeping it off; no level as before), then `node scripts/weather.cjs film.png [views=yard,porch,in,roof,top,pond] [cols=8] [cell=300x210] [story=rain,dry,snow,melt] [secs=8] [phys] [cover=0] [hold=snow:.9] [--webgpu]`: one story of weather along the film, a row a camera, over a house with a porch and an open door, a lean-to, a yard, trees and a pond; it prints what `weather.update()` cost, how long the map took and the most pictures any one material reads at once (phones allow 16). Film it on WebGL and with `--webgpu` and compare: puddles and snow lie in the same places on both. `npm run kit-browser` has three checks on a floor half under a roof. |
| Ground that takes marks (`src/kit/marks.js`: `gs.outdoors.Marks`; the meadow's `LK_PART` in `src/kit/looks.js` and `gpuLooks.meadow` in `src/kit/hd3d-gpu.js`) | `npm run kit-test` (a print's dent, rim and pictures; sheets that meet; tracks that join up; what is remembered; snow, mud and sand by the weather; filling, washing and blowing out; watched feet, paws, wheels and belts; the land's own triangles; grass that parts and mends), then `node scripts/marks.cjs film.png [views=mud,sand,grass,lawn,top,low,close,wide] [cols=6] [cell=420x300] [story=snow,fresh,rain,wet,dry] [secs=8] [hold=snow:.9] [who=people,dog,jeep,tank] [off] [cellsize=.025] [reach=10] [prof] [--webgpu]`: one story of weather along the film, a row a camera, over a field of sand, grass and bare earth with two people, a dog and a jeep going round it; it prints what `marks.update()` cost (`prof`: each part of it), how many marks are kept and how many tiles are drawn. `off` is the same film with no Marks, to compare. Film it on WebGL and with `--webgpu` | 55 s for the tests, then about 40 s a film |
| Smoke and fire that flow (`src/kit/gas.js`, `src/kit/gas-gpu.js`: `gs.gas`; `gasStage` in `src/kit/hd3d-gpu-fx.js`) | `npm run kit-test` (smoke that climbs and goes round a ball, a closed room, solid things, wind, a fan, fire, a jet, an explosion, dust, resizing, the answers copied back, seeds), then `node scripts/gas.cjs film.png [acts=camp,room,blast,wind,ball,torch,dust] [cols=6] [cell=300x380] [cells=20000] [klass=top\|mid\|low] [--webgpu]`: a row for each thing smoke and fire do, a picture every so often along it, to judge by eye how it rises, curls, spreads and is lit; it prints what the gas ran on, how many cells it had and what `gas.update()` cost. Film it without `--webgpu` (the JavaScript version, soft puffs) and with (the lit volume: on a build machine's software chip, so keep `cells` small), one film at a time, and don't edit `src/` while one runs (the page reloads). Then `PICK=gpu-gas node scripts/look-compare.cjs save <dir> --webgpu` (the two versions cell for cell) | 1 min 10 s for the tests, then about 20 s an act |
| A dungeon (`src/kit/dungeon.js`: the map dressed and its rules; `src/kit/dungeon3d.js`: `gs.dungeon.Dungeon`) | `npm run kit-test` (maps dressed from seeds, the key before its door, levers that open the gate, traps, plates, secrets, saves), then `node scripts/dungeon.cjs sheet.png [views=start,door,lever,gate,chest,trap,secret,top,map] [seed=3] [size=40x30] [--webgpu]`: each camera before and after everything is opened | 3 s, about a minute |
| A town (`src/kit/town.js`: `gs.town`; `src/kit/town3d.js`: `gs.city.Town`; `cottage`, `timberframe`, `keep` in `src/kit/models/buildings.js`, `src/kit/models/castle.js`) | `npm run kit-test` (the clock, plans from seeds, folk by the clock, shops, the night), then `node scripts/town.cjs sheet.png [kind=village\|castle] [views=square,street,cottage,inn,gate,keep,high,map] [times=10,21.5] [--webgpu]` | 3 s, about a minute |
| A city (`src/kit/city.js`: `gs.city`; rooms behind the windows `city-rooms.js` and its twin `city-gpu.js`, real and parked cars `city-cars.js`, street dressing `city-dress.js`) | `npm run kit-test` (the plan, routes, rays and collisions), then `node scripts/city.cjs sheet.png [views=street,close,shop,corner,cars,folk,high,far,up,parked,roofs] [times=17.2,21.5] [style=oldtown] [old] [off=rooms,dress,fleet,crowd,parked] [--webgpu]`: the city drawn from each camera at each time of day (`cars` and `folk` look at the nearest car and person once the frames have run, `up` up a front, `parked` along a row of parked cars), with the draws, triangles, cars and people of each; `old` draws it as it was (windows painted on, boxes for cars and people, no dressing); look at it on both backends, then play `parcel-dash` (smoke, budget) | about 1.5 min a sheet |
| Cliffs, caves and overhangs (`src/kit/land-rock.js`, `Land.rocks()` and its answers in `src/kit/outdoors.js`, the `rock` job in `src/kit/job-worker.js`) | `npm run kit-test` (the rock as numbers: pieces that meet, hidden rock left out, overhangs, the same seed the same rock; a cave's floor and roof, an arch, a hollow, rays, a walk in at a cave's mouth; then on a Land: the squares a cave takes, marks, physics, `flatten()`, `rocks(false)`), then `node scripts/rocks.cjs out.png [views=wide,cliff,mouth,inside,arch,under,edge,top] [cols=4] [cell=480x340] [off] [rockcell=.4] [seed=3] [snow] [time=15.5] [nomeadow] [flat] [look] [--webgpu]`: a picture from each camera of a valley with a cliff, a cave through a spur, an arch and a shelf of rock, people standing about for scale; it prints how many triangles the rock is, in how many pieces, and how long it took. `off` is the land as a height map alone, `flat` the bare shapes with no beds or joints, `snow` with snow lying (on the ledges, not in the cave), `look` with `looks.rock` over it. Take it on WebGL and with `--webgpu` and compare. A change to how long it takes: `node scripts/load-time.cjs <a game that uses it> --passes` says whether the numbers still go to a worker | 55 s for the tests, then about 30 s a sheet |
| Fur and hair (`gs.models.fur`: `src/kit/models/fur.js`, and its use in `creature.js` and `human.js`) | `npm run kit-test` (the strand pictures, the shell: lengths, thin things, edges, a crown; the layers; thinning with distance; a cat, a horse's mane, a pig without) and `npm run kit-browser` (a furry cat and a bearded person drawn in a Next Gen view, a coat put away far off), then `node scripts/creatures.cjs sheet.png like=dog,cat,person:long:f,person:short:beard:grey cols=idle:face,idle:nape cell=480x480 [layers=10] [fur=0] [fur=auto] [time] [--webgpu]` to look at it: a row can be a person (`person:` then a hair style and any of `f`, `beard`, `moustache`, `hat`, `grey`, `fair`, `red`, `black`; a person row asks for strands on the hair of the head too, `combed` leaves it the combed shape people have unasked), `time` prints how long a frame takes | 2 s for the tests' part, then about 3 s a row (10 s with `--webgpu`) |
| People (`gs.models.human`: `src/kit/models/human*.js`, `field.js`; skin's light in `sss()` of `src/kit/hd3d-gpu.js`) | `npm run kit-test` (the skeleton, the sculpted pieces, the live face, strides, the real look: a face from a seed, its folds and its broader jaw, and for skin and eyes: how thin a sheet, a rim and a block measure, only the ears of a head thin, an eye's rings and cornea) and `npm run kit-browser` (no close-up triangle with its grain smeared, thin flesh at the ears only, the skin and eye materials, the face's paint and the hair's combed strands made in code, clothes' seams and stitching: some of every cloth near a line, no close-up triangle counting more stitches than it is long), then `PICK=humans node scripts/look-compare.cjs check base` on WebGL and with `--webgpu`, and smoke a game with people in it (`long-shadow`). Look at a face close up on both backends before believing it: ears against the sun, the eye's highlight; for faces, `node scripts/face-lab.cjs sheet.png [look=real] [who=0,5] [cols=sun:face,lamp:face,indoor:front] [wrap=4] [--webgpu]` (twelve people of different ages, builds and skin, a column for each light and view; `noao`, `noshadow`, `nocontact` take the person out of the ambient occlusion, its own shadow or the contact shadows, to find where a dark patch comes from; `strands` puts strands on the hair of the head too; `ref` adds a row with a real head scan under the same lights, to judge faces against a real one: fetch `LeePerrySmith.glb` and its pictures from three.js's examples into `scripts/face-lab/ref/`, never committed); `node scripts/head-fit.mjs sheet.png [age=35] [fem] [part=nose|mouth|jaw|eyes|brow] [fit=off]` lays the same scan over our real-look head by its eyes, ears and skull and draws both in plaster, their outlines, slices and differences in depth part by part (red: ours stands out, blue: sunk in), and `solve=1` works the fit out again and writes it into `src/kit/models/human-fit.js` (after a change to the head's shapes; `colour=out.json` writes the scan's points with their colour places for measuring skin colour); the fits of each sex and heritage come the same way from GNM Head (Google's head model learned from scans, Apache 2.0): fetch `gnm_head.npz` and `identity_decoder_model.h5` into `scripts/face-lab/ref/gnm/` (links at the top of the script), run `python3 scripts/face-lab/gnm-heads.py` (numpy and h5py) for its heads of men and women of four broad groups, then for each `node scripts/head-fit.mjs sheet.png scan=gnm/f-black-0 fem solve=1 kin=f:african` (`gnm/m-white-0` with `kin=m:european`, `asian` with `east-asian`, `middle-eastern` the same; `scan=` alone draws the sheet against that head, `heritage=african` with our head fitted to it), again after a change to the head's shapes; in the face lab `kin=off` fits every head to the one scan, as before heritage; GNM faces (every real face; `gnm: false` the sculpted one): `npm run kit-test` (a face from a seed, sex and class; grown old; no bubble behind the lips, no pocket by the neck, lips that part along their line), `python3 scripts/face-lab/gnm-pack.py` (after `gnm-heads.py`'s fetch) packs GNM's mean head, its 32 main ways to vary and its marks into `src/kit/models/human-gnm-data.js` and `human-gnm-marks.js`, and in the face lab every real-look person has a GNM face (`gnmface=off`: the older sculpted ones, for comparing) (`gnm=f-white-0,m-black-1` adds rows of GNM Head's own heads, from `gnm-heads.py`'s files), views `lips`, `lipside` and `eye` look at the mouth from the front and the side and at an eye, and `zoom=2` / `dy=.01` come closer and aim higher; `node scripts/skin-fit.mjs [show=out.png] [write]` measures the scan's colour picture part by part (how much redder, bluer and more speckled each part of the face is than its plain skin, the photo's own light left out) and `write` puts it into `src/kit/models/human-fit.js` (needs python3 with PIL); in the face lab, views `brow`, `eyesfront` and `mouthfront` are closer still, `hairline` looks at the hairline and the hair over the brow and `back` at the back of the head (a real face's hair strips: no hard edge round the face or at the nape, no strips standing out as stripes), and `taa` draws with the smoothing over frames the games have (fine hairs as they look in play); and clothes from half a metre (seams, stitching along straps and pockets, no stitching where none was asked for) | 1 min + pictures |
| A material that reads more pictures (a new map on a kit's material, a new picture every lit material reads: a light's, the sky's, the air's) | `node scripts/detail-test.cjs --page pictures --webgpu`: WebGPU lets a fragment shader read 16 pictures, and three leaves a mesh out when its shader asks for more. The page turns on what a game can at once (a sky with clouds and air, a sun in two maps, lamps with shadows and a picture sign, rain, a decal) round a real person, a clean one and stone with depth, counts what each shader reads, and fails if one is refused or the skin has none to spare | 5 min |
| Vehicles made in code (`gs.models.vehicle`: `src/kit/models/vehicles.js`, `vehicle-*.js`) | `npm run kit-test` (the shape tools: skins closed and facing out, rounded corners, slots, belts, wheels; every plan's size, wheels and points; rolling, steering, a tank's tracks and turret, a train round a curve, a goods train's wagons, loads and colours, a fused train (`fuse: true`) and a working engine (`polished: false`), propellers; a car on `gs.physics3d` springs) and `npm run kit-browser` (all 31 with their recipe materials, a goods train with its boards and riveted plate, a car on springs, one drawn in a Next Gen view, the fused goods train drawing the same picture as the loose one), then `node scripts/vehicles.cjs sheet.png [show=car:saloon,car:jeep,tank,train:steam-van_6b3024-open_coal-guard] [views=front,side,back,top,move] [cell=360x230] [finish=worn] [wear=1] [lit] [seed=3] [time=15] [axles=3] [offroad] [colour=#a22] [detail=.5] [deflectors] [load=coal] [fuse] [dull] [zoom=2] [at=-3] [--webgpu]`: a row a vehicle, a column a camera (the last one caught moving: wheels steered, turret round, propellers a blur, a train on a curve), to look at (a train is its engine and wagons joined by `-`, a wagon's own colour and load after `_`; `zoom` and `at` come closer to a point along it; `fuse` is `fuse: true` and `dull` is `polished: false`); it prints each one's triangles, draws, size and how long it took to make. Look at it on WebGL and with `--webgpu` | about 20 s, then 1 s a vehicle (2 s with `--webgpu`) |
| Next Gen / AR / Board / Console on WebGPU | `node scripts/gpu-games.cjs [id ...]` | about 25 s a game (Console: 12 s) |
| Still scenery in render bundles (`src/kit/still.js`, `pushCells` in `scene-list.js`, `stillFrame` in hd3d.js) | `npm run kit-test` (joining, leaving with a reason, coming back, areas culled whole), then `node scripts/detail-test.cjs --page bundles --webgpu [--shots dir]`: a yard moved, hidden, recoloured, given new materials and textures, cut short, emptied, filled, lit and moved far from the centre, then the town, village and street, each the same picture with bundles as with every thing drawn by itself (`--q "scenes="` leaves the engine scenes out) | about 4 min |
| Picture memory on WebGPU (depth-only shadow maps: `SHADOW_DEPTH` in hd3d-gpu.js, `HD.shadowColour`; a sun's map in 16-bit depth: `SHADOW_16`, `HD.shadow16`, then `--page shadows --webgpu` as well; the effect steps' pictures in 4 bytes a pixel: `hdrPic`, `HD.hdrSmall`; effect steps sharing pictures: `sharePictures`, `HD.shareTargets`) | `node scripts/detail-test.cjs --page memory --webgpu [--shots dir]` (`--q "scene=town&fx=dof,mb,vol&w=1080&h=2340"`): every picture the view holds by what it is for and when in the frame it is used, which could share, and the view as before its savings against now: less memory, a sun's shadow map and the bloom's pictures of half the bytes and the same picture (`swap`, `was=`, `now=` for one switch at a time) | about 2 min |
| Cluster detail (`src/kit/detail*.js`, `autoDetail` in hd3d.js) | `node scripts/detail-test.cjs` and again with `--webgpu` (`--shots dir` saves the pictures), then `--page everything` both ways: copies, two materials, a cut-out, a moving rock, a morphing rock, a skinned tentacle and a person mid-stride, whole against cluster detail near and far, following moves and poses (`--bench` for triangles and time). `node scripts/detail-survey.cjs [id ...]` lists each game's triangles and why a big mesh is not taken | about 40 s each |
| Real surface detail (`src/kit/relief*.js`, `gs.models.relief`) | `npm run kit-test` (the builder), then `node scripts/detail-test.cjs --page relief` and again with `--webgpu`: a roof, a brick house and a trunk flat against relief, near and far | about a minute each |
| Hiding what is behind other things (`src/kit/occlusion.js`, `src/kit/occlude.js`, `occludeStep` in hd3d.js, the depth meters) | `npm run kit-test` (the depth picture carried over camera moves, 60 random places: nothing seen is ever hidden), then `node scripts/detail-test.cjs --page occlude` and again with `--webgpu`: a street walked, driven and flown over, every frame drawn twice (hidden things left out, then all of it) and compared, with a gate that opens, a balloon rising from behind a bridge, glass, a fence, a swaying tree, cluster detail and copies. `--q tier=1` draws with one sample a pixel, where the two pictures must match to the pixel (with several, the software renderer lets a far triangle's sample through a wall in the whole picture now and then: up to 2 pixels a frame are let by). `--bench` gives triangles, draws and code time with it off and on; `--q trace` a line a frame, `--q "trace&dump=5,20"` those frames' depth pictures as text | about 1.5 min each |
| Shadows (`shadowLights`, `splitShadowsGL`, `sun()` and its steps in hd3d.js, the light a `Sky` places in sky.js, `shadowOps` in hd3d-gpu.js, `src/kit/shadow-tiles.js`) | `npm run kit-test` (the tiles' bookkeeping against a model), then `node scripts/detail-test.cjs --page shadows` and again with `--webgpu`: a village walked with the sun's map in tiles and with every shadow whole, every frame the same picture to a pixel or two, on WebGL the shadow maps themselves read back and compared texel by texel (only stray texels on edges may differ, never four together: that would be a tile not drawn again), and what was drawn; on WebGPU also the passes that write the map and its kept copy (one between the sun's steps, four at most on a step: `HD.shadowOne`; `--q "one=0"` walks it a pass for each step, as before, and says the passes a frame to compare), and a sun's map asked for another size (a view stepping its quality) is that size on the chip with its kept copy, with nothing refused (`--q "only=resize"` runs that alone, half a minute). `--bench` for the numbers. Its header lists `?verify`, `?verify=map`, `?verify=top` and `?control` for finding a frame that went wrong. Then `node scripts/shadow-check.cjs <id> [--gpu]` on a few games, and `node scripts/app-test.cjs scenes` (the town's third run) |
| Night lights (`src/kit/lamps.js`, `src/kit/lamps-gpu.js`: `lampLights`, `placeLamps`, `neon`, `sign` in hd3d.js) | `npm run kit-test` (the light shapes, a WebGL pool that never shrinks and makes spot lights only when one is wanted, tube and sign lights, shadow slots for the nearest lamps, a few drawn a frame, none drawn again while nothing moved), then `node scripts/lights.cjs sheet.png [acts=street,car,room,neon,shapes] [cell=360x480] [tier=2] [frames=6] [move] [solo=sign\|tubes] [--webgpu]`: a picture a scene (lamps on posts casting people's shadows, a car's dipped headlights on a wall, light through a window and a blind, neon and a sign over a wet street, every light shape side by side), with what the shadows cost. Look at it on WebGL and with `--webgpu`: on WebGL only the few lamps with a spot light show a shape. Then `node scripts/app-test.cjs scenes` (the night street) | 1 min 10 s for the tests, then about 20 s a scene (a minute with `--webgpu`) |
| Finer sun shadows (`src/kit/sunmask.js`, `src/kit/sunmask-gpu.js`: `v.contactShadows`, `v.farShadows`, crowd capsules; WebGPU) | `npm run kit-test` (people and animals as capsules, their shadows behind them and none beside or on themselves, the grid of squares they fall across, the map of heights' tiles), then `node scripts/finer.cjs sheet.png [acts=contact,face,far,crowd] [cell=360x300] [tier=3] [frames=8] [people=120] --webgpu`: each scene with the sun's shadow maps alone and with the sun mask (cups and fingers on a table, a face close up, towers far past the sun map's box, a crowd from above), with the frame time to the chip's last pixel, the mask's CPU time and what the sun map drew. `node scripts/finer.cjs sheet.png scene=shade [at=3,8,13,18] --webgpu` draws the tour's shade scene along its walk (`scene=embers` the works yard; the scene is run on between pictures, a frame each tenth of a second, or `step=.0333` for a frame each thirtieth, which smoke on the graphics chip needs to build up as it does on a phone). Then `node scripts/app-test.cjs scenes` | 1 min 10 s for the tests, then about a minute a sheet |
| Crowds (`src/kit/crowd.js`, `crowd-gpu.js`, `gs.props.Crowd`) | `npm run kit-test` (the rows against the figures' own skeletons, who is sent and how finely, strides, blends, rays), then `node scripts/detail-test.cjs --page crowd` and again with `--webgpu`: people and a dog posed by their own skeletons against the same as members of a crowd at each level (the people posed as `bake()` in crowd.js poses the rows, in the crowd's own materials and at their own shapes: the page's `pin` and `asCrowd`, to keep in step with `bake` and `mat` when a crowd learns to leave out something new), a field of 300, and on WebGPU how each member moved since the last frame; `--bench` for draws and time against skeletons | about 1 min each |
| Detail levels that fade (`src/kit/lod-fade.js`, `lod-fade-gpu.js`, `fadeOn` in hd3d.js, the fading lists in `gpuProps` and `props-gpu.js`, the `lod` setters of `human.js` and `creature.js`) | `npm run kit-test` (the shares, shadows, turning round, waiting for shaders, copies into the fading lists), then `node scripts/detail-test.cjs --page fades` and again with `--webgpu`: a person and a dog half way through a change (one level or the other at each pixel, no holes, about half of each), its end against a plain switch, turned round, and things that switch at once; on WebGPU copies whose level's distance is pulled in, picked on the CPU and on the chip. `--shots dir` saves a quarter, half and three quarters of the way | a second, then about 3 min each |
| People's shadow bodies (`gs.models.human` shadowBody, `HD.shadowBody`, `BODY_LAYER` in scene-list.js and the shadow passes that take it) | `node scripts/detail-test.cjs --page shadow-body [--webgpu]`: twelve people at each level under a low sun and a spot light, each level's own shadow against the body's (nearly the same picture, fewer triangles and draws in the maps), close up, the body never in the picture, twenty frames walking, layers, rays and `shadows: false`. `--bench` (`--q "n=40"`) for shadow triangles, draws and chip time each way at each level | about 3 min |
| Reflections and the numbers effects are tuned to (`reflStage` and `SSR_SETTINGS` in hd3d-gpu-fx.js, `regenSettings` in hd3d-gpu-trace.js) | `node scripts/detail-test.cjs --page traced --webgpu` (screen-space against ray traced), then `node scripts/tune.cjs --effect ssr --check` (or `regen`): the effect as it is against the ray traced truth, scene by scene (yard, polished, hall). `node scripts/tune.cjs --effect ssr` searches its numbers against that truth (CMA-ES; a round about 25 min on a 4-core machine, `--resume` goes on; the truth is worked out once a scene into `.tune/refs`, `--fresh` after a change to the scene or the traced reflections) | 15 min a check, hours a search |
| People posed once a frame on the chip (`src/kit/skin-gpu.js`, `HD.gpuSkin`, the motion picture's matrices kept by the frame) | `node scripts/detail-test.cjs --page skin --webgpu`: a line of people (a real-look one with wet eyes and hair strips) and a dog at each level of detail and close up, posed in each pass against posed once (the same picture, and drawn by shaders that read the pool), twenty frames walking, motion of a walker and a post of six materials moved 30 cm, nobody posed out of every view, off and on, taken out and put back; without `--webgpu` the pool is never made. `--bench` (`--q "n=300"`) for code, chip and draws both ways; the engine test square (frame lab) has the same as a run of its own | about 2 min on WebGPU |
| Detail levels for copies (`autoCopies` in hd3d.js, `buildLevels`, `gpuProps` in hd3d-gpu.js, `src/kit/props.js`) | `npm run kit-test` (the levels, `props.move`, which copies are sent), then `node scripts/detail-test.cjs --page copies` and again with `--webgpu`: a field of rocks and posts whole against levels from three cameras, a zoom, a hidden and a moved copy, and on WebGPU that only changed copies go to the chip. `--bench --q "forest=20000"` (add `&cpucull` on WebGPU for copies picked on the CPU, `HD.gpuCull` off) gives triangles, draws, list time and KB sent a frame | about 40 s each |
| Smaller meshes (`src/kit/slim.js`, `slim-core.js`, and where they are used: people, creatures, fur, crowds, fused trains, buildings, city blocks, real surface detail) | `npm run kit-test` (the number work: normals, bone weights, grid places, what is left alone), then `node scripts/detail-test.cjs --page slim` and again with `--webgpu`: two people, a furred dog, a fused train, a brick house with real surface detail and a crowd, made with plain floats and then kept small: six pictures compared, the bytes counted in memory and on the chip, the kinds of list, rays and sizes checked (`--q both=plain` or `both=small` draws the same thing twice, to see what differs between two runs anyway). `node scripts/mesh-memory.cjs [id ...] [--webgpu] --json before.json` before a change and `--vs before.json` after gives a game's mesh memory by list, by kind and by mesh | about 2 min each |
| Ray traced reflections (`src/kit/hd3d-gpu-trace.js`, `trace-scene.js`, `trace-build.js`, `traceLights` in hd3d.js) | `npm run kit-test` (blocks, looks, what goes in, and the traced copy's lists walked the way the shader walks them, against three's own ray caster, through moves, hides, additions and bigger lists, and the still things' parts: one part made again and sent alone, the top tree's moving side sent alone, parts emptied, merged and the lists packed again), `node scripts/studio.mjs compare trace` (a drive through a streaming city in node: time making blocks, MB sent to the chip, how long a new chunk is missing from reflections, main against here), then `node scripts/detail-test.cjs --page traced --webgpu [--shots dir]`: a yard whose floor must show a bar above the screen and whose chrome ball must show a wall behind the camera, a box moved, copies found on the screen, a glow changed and a thing added, against screen-space reflections, which can show none of it. `--bench` walks the engine test scenes' hall three ways | a second, then about 2 min |
| Every lamp lighting the scene (`src/kit/hd3d-gpu-lamps.js`: the lamp list and grid, traced hits lit by a picked lamp, the ReSTIR lamp stage; `lampShare` etc. in lamps.js, `traceLights` in hd3d.js, `HD.manyLamps`, `HD.lampPixels`) | `node scripts/detail-test.cjs --page lamps --webgpu [--shots dir]`: a street at night with 98 lamps, more than the pool lights: the far lamps light the street, a pillar throws the shadow of a lamp the pool lights without one while the street round it keeps its light, a crate's lamp with an atlas shadow is left as it was, the picture holds still, headlights driving on make no shader, a chrome ball's off-screen reflection is lit, and the traced copy itself (`HD.traceShow`) is lit by the far lamps and shadowed by the pillar; the chip's time with and without (`lamps` part). A night city before/after: `node scripts/city.cjs out.png --webgpu views=street,corner,high times=21.5 frames=60 klass=top hd=traced:true` against the same with `,manyLamps:false,lampPixels:false` | about 4 min |
| Traced bounce light (`src/kit/hd3d-gpu-bounce.js`, `v.liveBounce = 'traced'`) and its rays sorted by their way (`SORT`) | `node scripts/detail-test.cjs --page bounce --webgpu`: a white room lit by its sunlit floor and coloured walls, the sun going in, a grid that follows the camera, no materials built again, and the rays sorted by their way finding exactly what they find laid out a probe's side by side (with the rays' pass timed both ways). Two of its checks (the ceiling's wobble, the walls' tint) failed on main too on 2026-12-01. `node scripts/studio.mjs trace --warps`: the bounce rays in a city walked as a chip walks them, how busy a group of 32 or 64 is either way | about 4 min; 2 s |
| Ray Regeneration (`regenStage` in `src/kit/hd3d-gpu-trace.js`, `HD.regen`) | `node scripts/detail-test.cjs --page regen --webgpu [--shots dir]`: a yard with a mirror floor, a little rough one and a rough one, two metal balls and thin bright poles, drawn with the rays laid over the picture as they were, regenerated, and regenerated from half the rays, each held against the truth (a ray for every pixel, every frame added to the ones before: `HD.regenRef`) with the camera still, at a walk and moving fast, and then a box that jumps aside with the camera still; fails if regenerating is further from the truth than the pass as it was, with all the rays or half, if it has more specks than the pass as it was (the error less its own 3 x 3 average), if a still picture doesn't settle, or if the box's old reflection is still there ten frames on. `--q probe=regen` saves each frame of the moving camera alone, in a minute (`probe=ref`, `was`, `fewer`: the other ways; with `&poses=36` the walk, `&hold=90` ninety more frames at the last place, `&wait=90&at=1&poses=1` a still picture at the last place with no move before it; several options go in one `--q`, joined by `&`); `--q probe=jump` runs the jumping box alone and saves its first frames; `--q "probe=truth&wait=400"` saves the truth at the moving camera's last place, to hold a probe's last frame against; `--q probe=polished` is a check of its own (3 min): floors only a little rougher than a mirror (0.075, 0.1, 0.15) under glowing balls, at a walk against the truth and then standing still; fails if they are grainier or further from the truth than the pass as it was, or shimmer standing still. To look at what a phone's tour showed: `--page hall-walk --webgpu --shots dir` walks the engine test Hall itself frame by frame at a phone's pace (options at the top of `scripts/detail-test/hall-walk.html`; a phone's chip lands a surface's roughness a hair higher than a build machine's, `rough=.075` there) | about 15 min |
| The world's centre moving with the camera (`src/kit/origin.js`, `pose-origin.js`, `originOn` and `originOff` in hd3d.js, `World3D.centre()`) | `node scripts/kit-test.mjs origin pose-origin props props-merge ground-relief` checks the centre's steps, physics, lamps, close-up poses, GPU inputs and the comparison itself. Run `node scripts/detail-test.cjs --page origin` and repeat with `--webgpu`. Each pose must settle and match after the centre moves 768, −512 m. A walker 20 km away must stay steady. Use `--q at=x,z` for another offset, `--q modes=all` for all modes, `--q scenes=forest,lane,faces,ground,opencity` for a subset, or `--shots dir` for each scene's worst pair and the difference. The report includes the actual backend and extra frames spent waiting for shaders and detail. | seconds, then about 8 min each |
| Lots of particles (`gs.hd.GPUParticles` in `src/kit/hd3d.js`, its WebGPU step `src/kit/particles-gpu.js`: bursts, pulls, flows) | `node scripts/detail-test.cjs --page particles` and again with `--webgpu` (`--shots dir` saves a portal and a flow to look at): a burst left alone, pulled in, pushed out, out of a pull's reach, taken, swirled, carried by a flow inside its box and not outside it, the flow sampled again; the first burst is asked for before the view has drawn (it must still start); on WebGPU, pulls and a flow added mid-run build no shader, and the positions are read back from the chip | about 30 s each |
| Decals in the lamps' grid (`HDView.decal` in `src/kit/hd3d.js`, `src/kit/decals-gpu.js`, the lamps' loop in `src/kit/lamps-gpu.js`, `HD.gridDecals`) | `node scripts/detail-test.cjs --page decals --webgpu [--shots dir]`: marks on a floor, a wall and a thin panel as grid decals against the same marks as meshes (they must look alike), switched to meshes and back, the panel's back and a thing with `material.decals = false` left alone, a lamp's light between 60 marks as it was, no more draws with 60 marks and no shader when marks come and go, a mark's life, past 16 pictures the rest as meshes; then without `--webgpu` (every decal a mesh, as before) and `node scripts/look-compare.cjs check <dir> --webgpu` against main | about 2 min, then 15 min |
| Signs that light with their own picture (`gs.hd.sign(..., { picture: true })` and `g.paint()` in `src/kit/hd3d.js`, `picture` on `placeLamps` spots in `src/kit/lamps.js`, the rect lamps' picture in `src/kit/lamps-gpu.js`, the shared atlas in `src/kit/decals-gpu.js`) | `node scripts/detail-test.cjs --page signs --webgpu [--shots dir]`: a screen half red and half blue in a dark room over a shiny floor: each half lights the walls and floor on its own side, the shiny floor mirrors the two halves and a rough one blurs them together, a white picture lights as the plain sign did, painted again (green) its light follows with no shader made; then without `--webgpu` (the light takes the picture's average colour) | about a minute each |
| Heavy effects spread over frames (`src/kit/hd3d-gpu-spread.js`, the `spr()` parts of `GpuChain.build` in hd3d-gpu.js) | `node scripts/detail-test.cjs --page spread --webgpu [--shots dir]`: a room with ambient occlusion, volumetric light and bounce light drawn with every sample and spread over frames: held still (and the picture must stop changing), while the camera moves and a crate slides, with the camera still while the crate slides back, the frame after a cut (which must keep nothing from before it), and the beams switched from the sun to a lamp (nothing of the sun's may linger); `--q only=ao` (or `vol`, `bounce`) spreads one alone. Then `node scripts/look-compare.cjs check <main's save> --webgpu`, and on a phone the frame lab's Spread button | about 45 s |
| Ambient occlusion on the light that bounces only (`aoInShading` and `GpuChain.aoScene` in `src/kit/hd3d-gpu.js`, `HD.aoBack`, `HD.aoDirect`) | `node scripts/detail-test.cjs --page aoback --webgpu [--shots dir]`: a sunlit and a shaded corner with the occlusion on the whole picture against in the shading: sunlit places it darkened are lighter and none darker, shaded corners keep it, a still picture stops changing, the frame after a cut takes none and the next ones have it, a moving camera reads it in the right places, and the scene's materials are not built again when the chain is (a quality step); then `node scripts/shader-hold.cjs --webgpu` and `node scripts/look-compare.cjs check <dir> --webgpu` against main | about a minute, then a minute and 15 min |
| The physical sky and marched clouds on WebGPU (`src/kit/atmosphere.js`, `src/kit/hd3d-gpu-sky.js`, the sky parts of `skyDome`, `airNodes` and `gpuSunLight` in hd3d-gpu.js) | `node scripts/detail-test.cjs --page sky --webgpu [--shots dir] [--q w=360&h=480]`: a field under a physical sky with clouds at noon, late afternoon and sunset, drawn as before (`HD.atmosphere` and `HD.clouds` false) and now: blue overhead at noon, the low sky warmer towards a setting sun than away from it, clouds that vary the sky and shade the field at some of nine places, that settle held still, keep their place as the camera turns and are the same clouds a frame after a cut and in a card's picture, a storm with the game's own cloud colours that stays dark, and the two switches off drawing as before; without `--webgpu` it checks WebGL draws as before. Look at the pictures too (`--shots`): the sky is judged by eye. Then `node scripts/look-compare.cjs check <main's save> --webgpu` (scenes with a physical sky or clouds change on purpose) | about 3 min |
| A camera like a real lens (`src/kit/lens.js`, `src/kit/hd3d-gpu-lens.js`, `lensStep` in hd3d.js, the DOF pass's lens mode) | `node scripts/detail-test.cjs --page lens --webgpu [--shots dir]` and again without `--webgpu`: a striped post in focus and a checker wall 30 m off, the blur of lamps against the circle of confusion worked out by hand (radius within a fifth), discs evenly lit and smaller with six blades, a near post that spills over what is behind it and goes soft when focused far, autofocus on the post and then the wall, a focus pull that eases in time, sunny sixteen drawing as the game set it and f/8 two stops brighter, the shutter's motion blur, a card's picture the same, `v.lens = null` drawing as before, and iso 'auto' lifting a night less than all the way. Then `node scripts/look-compare.cjs check <main's save> --webgpu` (nothing changes without a lens) | about 2 min each |
| Shaders built mid-round (hd3d `holdNew`, `buildAhead`, `shadowAhead`, `compileGPU`, `forPass`, `gridRoom`; `KitLighting`, `shadowOps` and the passes' `contextNode` in hd3d-gpu.js; `freeUnbuilt` and what the renderers are made with in gpu.js: three's builds take some of it, such as whether there is a depth picture, from the renderer where its frames take it from the picture drawn into) | `node scripts/shader-hold.cjs` and again with `--webgpu`: on WebGPU it fails if a pipeline or a shader's text is made in the middle of a frame for a thing switched on, turned to or added, or for the scene's things after a view's first frame, or for a thing that was hidden while the scene's lights changed, or for a thing of a look already drawn that takes shadows where that one does not (`shaderKey`), or if the chip refuses a pipeline after a thing's shape was freed while its shader was still being built (`freeUnbuilt` in gpu.js), or if the effects chain's passes write their shaders again in the frames after the chain is built again (a quality step; NodeMaterial's `contextNode` and GTAO's setup in hd3d-gpu.js) | about a minute each |
| No frame waits for a shader on WebGPU (`src/kit/nowait.js`; `HD.noWait`; its `begin`/`end` around the view's frame in hd3d.js `drawGPU`) | `node scripts/no-wait.cjs`: with the kit's builds ahead off, a thing added and a thing switched on are left out of their frames and built in the background (no shader text and no pipeline made in a frame), each shows a few frames later, a light added is built in its frame as three does (the scene never goes), no pipeline is refused, and once all is built the picture is the one drawn without it. Then `shader-hold.cjs --webgpu` and `look-compare.cjs check <dir> --webgpu` against main | about two minutes |
| Shader text the same from launch to launch (`sameText` in gpu.js: the order of the shared camera and light values) | `node scripts/no-wait.cjs` and `look-compare.cjs check <dir> --webgpu` against main (a wrong order draws garbage); for the text itself, dump `createShaderModule` codes from two fresh browsers on one game and compare | about two minutes |
| Shaders a round made, made ahead next time (`src/kit/pipes.js`) | `npm run build:bundled && node scripts/shader-replay.cjs [ids] [--runs 3] [--secs 20]`: plays each game in two or more launches of the browser on one profile, with the same taps; the first notes the pipelines made in play, the later ones must make them ahead (under the card and the loading screen) and three's asks must find them. It fails if a game noted pipelines and the last run made none of them ahead. The software chip's pipelines take far longer than a phone's, so read the counts, not the milliseconds | about a minute a game |
| The phone and driver steering list (`src/steer-list.js`, `src/steer.js`, `src/kit/steering.js`) | `node scripts/steer.mjs` (the PR check runs it): every rule's fields, knobs, patterns and version ranges, and the matching itself; `--try platform=android chip="Adreno (TM) 830" engine="Chrome 142"` says which rules a device with those facts gets and what they set, `--file x.json` checks a rule being drafted. `cd workers/hearts && node test.mjs` checks the report's rules (docs/crash-reports.md, Chips and phones to steer) | 1 s |
| Where the engine's own code time goes, and what a frame built (any of hd3d.js's per-frame work) | `node scripts/scene-probe.cjs --webgpu --q "scene=village&mode=off&frames=120" --top 30` flies one run of an engine test scene under a CPU profile and lists the functions by time a frame; `--long 80 --prep` lists the frames that made a shader, pipeline, texture or buffer and for which mesh; `&keys` and `&grid` in `--q` say why a shader's text was written twice. Read code time and counts only: the software renderer says nothing about a phone's chip | 2 to 4 min a run, one or two at a time |
| The close-up look of `gs.models.material()` on WebGPU (`hd3d-gpu.js` `recipeTwin`, `hd3d.js` `swapTwins`) | `node scripts/close-up.cjs [--shots dir] [--only uvs\|scatter\|solid]`: a floor the camera stands on is never hidden while its close-up shader comes in, its far end is as steady as the painted textures when the picture moves by part of a pixel, and a panel at the camera is sharper than them with its pattern in the same place | about 40 s |
| The upscalers (SGSR 1 and 2, `hd3d-gpu.js` `sgsr2Gpu`, `sgsr2.js`) | `node scripts/upscale-compare.cjs [--webgpu] [--scale 1.8] [--tier 2] [--warm 80]`: error and flicker against the scene drawn at twice the size; fails if SGSR 2 is worse than a plain stretch, our changes to it worse than Qualcomm's shader as it was, or (WebGPU, on its textured scene) the sharper textures under SGSR 2 not clearly closer than without. `--scenes textured` runs only those; `--modes sgsr2-x0100011` sets GSSR's FSR 3.1 switches by digit (`__hd.sgsrFsr`, docs/nextgen-3d.md), and the printed `thin` and `moving` columns are the error and flicker on thin things and on what moved; the moving light (`lamp-moves`) is printed, not checked against the shader as it was; `pane-moves` slides a see-through pane across in front of the fence (GSSR knows it only by the see-through mask: the scene's pass writes it on WebGPU, `sgsr2.js` `SeePass` draws it on WebGL), and where `sgsr2-plain` is among the modes fails if GSSR is more than 8% further from the true picture where the pane moved than Qualcomm's shader with the same mask (`pane-moves` runs it by default, on WebGL and WebGPU); `smoke-drifts` drifts three faint discs across (a part cover: what shows through must stay as steady as beside them) and `rain-falls` drops thin streaks marked whole (`userData.reactive`: they come from the new frame or are averaged away, which shows as flicker under the reference's); `--shots dir` saves each mode's last frame, the reference's (`.full`) and, where something moves, the pixels the moving score is taken over (`.moving`); `size-step-still` and `size-step-camera` make the 3D a tenth smaller at the first scored frame (GSSR's history must carry on: no further from the true picture than `still`), and `cut-swap`, `cut-jump` and `flash` change the scene, the camera or the sun at that frame with no `v.cut()` (GSSR's cut check must call the cut at that frame, call none in any other run, and leave the frames after clearly closer than with the check off, `sgsr2-x010001110`); `sgsr2-learned` and `aa-learned` draw GSSR with its learned blend (which games no longer use, Rob 2026-11-23), and the comparison fails if it is clearly further from the true picture than the hand-written one or shimmers more where nothing moves (`--net w.json` tries a trained net; `scripts/gssr-train.cjs` and `gssr-train.py` make one, docs/nextgen-3d.md); the PR check runs it with `--webgpu`, and without for the WebGL shader in `sgsr2.js` | about 5 min a part, 6 min |
| GSSR's cut check on real scenes (`sgsr2.js` "The cut check", `S2_CUT`, `CUT_GAP`, `CUT_SPEND`; anything that changes how much of a frame is new: motion vectors, the history, the finishing pass) | `node scripts/detail-test.cjs --page cuts [--webgpu]`: five engine test scenes flown at 30 steps a second with the check read every frame; fails if a cut is called on any ordinary frame or ordinary frames do not read far under the line (a cut where the camera comes out through something that filled the screen, as through the forest's firs, is right: the page tells those by the picture itself, the frame before mostly one flat colour and the frame after not). `--q "scenes=coast&rate=60&from=17&seconds=19"` looks at one stretch, and `--shots dir` saves the frame that read most and the one before | about 6 min each |
| Engine speed (CPU per frame) | `node scripts/perf-bench.cjs [id ...] --json before.json` before, `--vs before.json` after (see below) | about 15 s a game per backend |
| Shared code that is slow, makes garbage or stalls in many games (any of `src/kit`, `src/main.js`, `src/perf.js`...) | `node scripts/kit-hot.cjs --era 2d\|pocket\|console\|nextgen\|ar\|board\|3d\|all [--gpu] [--secs 5] [--jobs 3] [--json before.json]` (`--vs before.json` after): plays every game of a style under a CPU profile and an allocation sampler and adds up, over all of them, each engine function's own time, the time under it, the memory it allocates, and the long busy stretches with the function under them. A function a little slow in fifty games outranks one game's own slow code. Hitches are only worth reading with `--jobs 1` or 2: several browsers on four cores stall each other. For 3D games add `--warm 10`: without it most of what is measured is the first round's shaders being built. Two things it misreads: it counts one full garbage collection a game as if the game had caused it (the allocation sampler makes one as it starts), and one long stall in a library function is usually the build machine, not the function | 2D: about 15 min for the 86 phone games; Next Gen with `--gpu`: about 10 min |
| What one kit's own update costs in code time (no browser, no graphics chip) | `node scripts/kit-bench.mjs [name ...] --json before.json` before, `--vs before.json` after: steps a small set-up of each kit that runs on the CPU (wind, cloth, rain, snow, a pond, marks, smoke and liquid as slow phones run them, a wall that comes apart, physics and its rays, a person's rig and face, particles, a 2D crowd, effects, bullets, sand) and prints microseconds a frame | about 1 min |
| What a 3D game asks of the chip in the middle of a round (shaders, pipelines, texture uploads) | `node scripts/round-probe.cjs [id ...] [--secs 15]`: starts each round the real way (Play, through the loading screen), plays it, and lists shader text written, pipelines made in a frame, textures uploaded and made, with the kit or game function that asked. WebGPU. No ids: every Next Gen game; name Console, AR and Board games to probe them too (a Console game is watched on its own renderer). An upload that takes long here is the main thread waiting on the chip's process | about a minute a game |
| Loading (how long a game's making holds the main thread; `src/kit/slices.js`, `jobs.js`, the builders that pause) | `npm run kit-test` and `npm run kit-browser` (the workers' answers against the same work done on the spot), then `node scripts/load-time.cjs [id ...] --json before.json` before, `--vs before.json` after (see below) | about 5 s a game |
| What is kept on the phone between launches (people's pieces and faces `gs-people`, creatures `gs-creatures`, baked light `gs-light`, recipe textures `gs-bakes`, cluster detail `gs-detail`; their keys, their version numbers, what they keep and throw away; `sculptVersions` in `vite.config.js`) | `npm run kit-test` (a build's number for the sculptors changes only with their own files; what is kept by size; things a skeleton carries left out of the bake), then after a build `node scripts/second-start.cjs [id ...] [--webgpu]`: each game played twice on one browser profile, what each launch made against what it found kept, and it fails when the second launch sculpts, paints, traces or bakes anything again (see below) | about 2 minutes a game |
| Shader text kept between starts (`src/kit/texts.js`, WebGPU: three's WGSL builder wrapped in `keepTexts`, the fingerprint, what the kit says a shader is written from in `TEXTS.also`, `codeVersion` in `vite.config.js`), a new three.js, a new kind of node or material in a kit | `npm run kit-test texts` (the store's rules on a made-up builder, the build's code version, and that `TEXTS.proved` is the three.js installed), then after a build `node scripts/texts-check.cjs [id ...] [--all]`: each game started three times on one browser profile; the second start writes every kept text afresh and compares it (one difference fails), the third uses them (see below) | a second; then about 12 minutes a game |
| Half precision in the kit's own WebGPU passes (`src/kit/half.js` `halfFn`: SGSR 2's upscale and sharp reads, smoke and fire, the grade) | `node scripts/half-check.mjs`: each half function compiled on its own by naga (the WebGPU shader checker Firefox uses), in half and in full; the build machine's WebGPU has no half precision, so this is the only compile the half versions get before a phone (needs `cargo install naga-cli`; that part skips without); then, in the test browser, the start-up check (`halfCheck`) that draws in full any function a phone's chip won't compile, with no error reported. Then the full-precision pictures: `node scripts/upscale-compare.cjs --webgpu --modes sgsr2` (scores as before), `node scripts/look-compare.cjs check <main's save> --webgpu`, and `node scripts/framelab-test.cjs` for the switch | half a minute; then minutes each |
| Subgroups in the kit's own WebGPU compute passes (`src/kit/subgroups.js` `claim`, `addUp`: GPU culling's lists) | `node scripts/detail-test.cjs --page cull --webgpu` (the same pictures and lists with `HD.subgroups` off and on; the test browser's chip has subgroups of 4), then `node scripts/framelab-test.cjs` for the frame lab's Subgroups check | about 40 s, then about 3 min |
| Reversed depth on WebGPU (`REVERSED` in `src/kit/gpu.js`, `src/kit/depth-gpu.js`; any shader that reads a depth picture by hand, writes depth itself or compares against a shadow map, and CPU code that turns a distance into a depth) | `node scripts/detail-test.cjs --page depth --webgpu`: walls a metre apart at 500 m, 3 km and 8 km and cards 2 mm apart at arm's length show only the front one, a view drawn with the upscaler on whose camera is never changed keeps a near card in front of the wall behind it (the camera's projection is turned before the frame, not inside it), and `toScreen()` means what it did; again with `--q depth=forward` (depth as before: the far walls fight, which shows the page can tell) and without `--webgpu`. Then the pages of whatever reads depth (`shadows`, `occlude`, `cull`, `lens`, `spread`, `traced`, `aoback`), and the look scenes saved with `Q=depth=forward` and checked without it. | about 30 s, then minutes each |
| The 3D canvas opaque to the page (`canvasShows` in `src/kit/gpu.js`, `HD.opaque`; anything that shows the page or a camera picture through the 3D canvas, or sets `clearBg`) | `node scripts/detail-test.cjs --page canvas --webgpu`: a filled view on an opaque canvas against a blended one (the same picture, nothing see-through either way), a change of size, a see-through view as AR's (blended for its frames, what is behind shows), and opaque again after it, on one device throughout. |
| A frame's passes sent to the chip together (`src/kit/submit.js`, `HD.oneSubmit`; anything that calls WebGPU's queue itself, or reads the canvas straight after drawing) | `node scripts/detail-test.cjs --page submit --webgpu`: the rules on the kit's own device with plain WebGPU (an upload to, a read back of or the freeing of a buffer or picture that a held pass uses, reached by a copy, a bind group, a vertex buffer or a render bundle, sends the held passes first; anything else sends nothing; what is left goes when the code ends), then a scene walked both ways: the same picture every frame in a quarter of the sends or fewer, the scene's pass sent as soon as it is encoded, and with `HD.submitEarly` off one send at the end. `node scripts/gpu-overlap.cjs` measures why the early sends are there: whether the chip starts on a pass when it is sent or when the code ends. `node scripts/gpu-calls.cjs --q "scene=town&mode=on&frames=30&tier=2" --why` counts the sends a frame and names what asked for each early one (`&set=oneSubmit:false` for three's own way). Then the look check and `gpu-games.cjs` as in the next row | 1 min |
| What goes to the chip for things that move (`sendChanged` and `oneWrite` in `src/kit/gpu.js`, `HD.sendChanged`, `HD.oneWrite`; `frameWide` in `src/kit/hd3d-gpu.js`; anything that marks a list `DynamicDrawUsage`, adds a uniform every material reads, or updates three.js) | `node scripts/detail-test.cjs --page uploads --webgpu`: a sheet and 1,500 copies marked as rewritten often send nothing while they don't change, once when they do, and the change shows (with `HD.sendChanged = false` they go every frame, three's way); a box that moves sends its numbers in fewer calls than with `HD.oneWrite = false`, with the same picture; thicker haze reaches every thing in the first frame and adds no write for each thing drawn. `node scripts/gpu-calls.cjs --q "scene=street&frames=60&seconds=1&tier=2" --uploads --uniforms [--who]` lists the buffers and the uniforms written most in an engine test scene (`seconds=1&frames=60` is a real frame's step; the default flies 30 s in 40 frames, and every list changes each frame). A uniform high in that list whose value is the same for every thing belongs in three's per-render group (`.setGroup(renderGroup)`, or `frameWide()` for one of hd3d.js's `AIR`). Then `node scripts/look-compare.cjs save base --webgpu` before and `check base --webgpu` after (in the same folder both times: 3D text draws with other fonts in a git worktree) | 1 min, 40 s a scene |
| What a frame asks of WebGPU (`src/kit/gpu.js` and anything that adds a pass, a picture, an upload or a compute step: the screen's own picture with no depth beside it, `SCREEN_DEPTH`; Console's passes in 8 bits with their samples thrown away, `CONSOLE_8BIT`, `MSAA_KEEP` in `toon3d-gpu.js`; the posed people's list kept within the device's limits, `SKIN_MOST` in `skin-gpu.js`; a shadow map slid whole cleared first, `SHIFT_CLEAR` in hd3d-gpu.js; a kit's compute passes of a frame sent as one list) | `node scripts/gpu-calls.cjs --q "scene=town&mode=on&frames=30&tier=2" --passes [--who] [--uploads]` before and after: passes, submits, uploads, draws and picture bytes a frame, and each pass's pictures with their format and whether they are loaded or cleared, kept or thrown away (`--who`: the kit code that asked for each). `npm run build:bundled && node scripts/gpu-calls.cjs --game <id> --passes` does the same for a real game, Console ones too. Counts are the same on any chip; what they cost on a phone is the frame lab's to say. Then `node scripts/look-compare.cjs save base --webgpu` before and `check base --webgpu` after, `node scripts/gpu-games.cjs <a few ids>`, and `node scripts/detail-test.cjs --page skin --webgpu` (its last checks: a pool with no room leaves a newcomer posed in its own shaders, everybody drawn, and takes it in once there is room) | 35 s a scene, 5 min for the look |
| The frame lab (`src/framelab.js`), CPU by part (`src/kit/prof.js`), effects that step down by their cost (hd3d.js `FXS`, `pickEffect`) | `npm run kit-test` (time by part, the effect picked), then `node scripts/framelab-test.cjs [2d-id] [3d-id] [--shots dir] [--report file.html]` (also: the chip's time by effect, effects drawn smaller with no shader built, memory) | a second, then about 3 min |
| The memory guard (`src/kit/memory.js`, `plugins/power-state`) | `npm run kit-test` (levels from the phone's readings and warnings, up at once and down after a calm spell), `node scripts/prune.cjs` (the feed keeps fewer cards while memory is short, and builds back up), `node scripts/app-test.cjs reports` (a crash report says "(memory was low)"). On a phone: the frame lab's memory line, and its api `memory(2)` | a second, about a minute, about a minute |
| Heat planned ahead, performance hints, power and OLED dimming (`src/kit/heat.js`, `src/kit/perfhint.js`, `src/kit/power.js`, `plugins/power-state`, hd3d.js `FINAL_EFFECTS` `oled`) | `npm run kit-test` (the heat model fitted from noisy made-up readings, the tier it holds, stepping down before warm and holding while full quality would still heat the phone; watts from a battery's readings), `node scripts/framelab-test.cjs` (the lab with its power lines), the frame lab's A/B "OLED dimming off vs on" on a Next Gen game (WebGL and WebGPU). On a phone: the frame lab's power and heat plan lines on battery, and the phone test tour's `PowerState.battery` | a second, about 3 min |
| How a game really runs (pacing, hitch causes, upscaler) | the frame lab on a phone: QA panel › Frame lab, Rec, Report ([frame-lab.md](frame-lab.md)) | |
| Every 3D game and every native plugin on a real phone | the phone test tour: QA panel › Phone test tour (see below) | about 25 min for the 56 3D games |
| What the engine's detail systems gain on a real phone's graphics chip | the tour's engine test scenes: QA panel › Phone test tour › Engine test scenes (see below) | about 21 min |
| What ray traced reflections cost on a real phone's graphics chip | the hall alone: QA panel › Phone test tour › Ray tracing only (see below) | about 4 min |
| What hair strands cost on a real phone's graphics chip | the hair alone: QA panel › Phone test tour › Hair only (see below) | about 2 min |
| What each part of GSSR (the upscaler) costs on a real phone's graphics chip | two scenes seven ways: QA panel › Phone test tour › GSSR upscaling (see below) | about 7 min |
| The tour itself (`src/tour.js`, `src/detail-tour.js`, the guest in `src/main.js`) | `node scripts/app-test.cjs tour scenes` (`tour`: the guest, the report and the sheet; `scenes`: the engine test scenes) | about 4 min |
| Everything (before a big engine PR) | `node scripts/smoke.cjs` (all 162 games) | about 3.5 min |

The PR check (`.github/workflows/game-pr-check.yml`) runs the node checks (`npm run games`, the store
apps' web build, `licences`, `types-check`, `game-types`, the starter templates, the `kit-test` parts that reach the
changed files (`--since`), `brains`, `recommend`, `site`), the uniqueness check on the changed games (`unique.mjs --since`),
and then smoke, streamed, fold, sweep, Tiny Brains, the AI playtester and budget on the changed games. When shared code
changes it also plays a sample of engine-heavy games: from each style the 3 that use the most of `gs`, of the games
the change reaches (`pick-games.mjs --changed`, `scripts/lib/game-reach.mjs`: a game reaches a kit file through the
parts of `gs` it names and what they import; a 3D game also makes `models` and `props` ready; the app, a package or a
test script reaches every game). The sample gets smoke, fold and sweep, and the streamed test only when the streamed
way itself changed (`src/remote.js`, `gamescroll.js`, the chunks, `build-games.mjs`...: "stream" in
`check-changed.mjs`). The games are dealt out to jobs of about 6 minutes by how long each takes (`pick-games.mjs
--deal auto`: Long Shadow and the swept Console games count for most). The planner uses up to 16 jobs and includes extra time for changed games, particularly the Next Gen and Board sweeps.
The slower checks run only when their parts change, each on a machine of its own:
`app-test.cjs -scenes -scenes-alone` and `sound-test.cjs` ("app"), `app-test.cjs scenes` and `app-test.cjs scenes-alone` on two machines ("app-scenes"), `close-up.cjs`, the dust
look and the bloom looks ("looks-3d"), `gpu-loss.cjs` ("gpu-recovery"), shader replay and text checks ("gpu-cache"),
`upscale-compare.cjs` in three WebGPU parts and the WebGL one ("sgsr"), `share-link.mjs`, the guards' mutation
check, and `ar-floor.cjs` when the AR kit changes.

**Keeping it quick.** GitHub runs about 20 jobs at once for the whole repository, shared by every open pull
request, so time on a machine is what everyone waits for. The "plan" job works out once which parts a pull
request changed, and a job with nothing to check is skipped before it takes a machine. Before adding a check:
give it an answer in "plan"'s "Which slower checks have something to check" step (or reuse one) and an `if:`
on that answer; keep any one job under about 8 minutes on GitHub (split by part or scene, as `app-test.cjs` and
`upscale-compare.cjs` are: `--scenes =name` is one scene alone); and use `.github/actions/browser` for Node and
the browser (its Playwright version is pinned there: move it on in a pull request of its own, as a new browser
can move the picture checks' numbers). GitHub's machines are about 1.8 times slower than the cloud machine
these times were measured on. The maths probe (`math-probe.cjs`, a warning only) runs after merging
(`maths-probe.yml`). Pull requests build the Android app ("Google Play", the release build) only when they
change what Gradle builds (`android/`, `plugins/`, the packages, the NPU files); the debug APK is built on
main, or by hand with "Run workflow".

## Kit tests

`npm run kit-test` checks the kits in Node, with no browser. Each part is a file in `scripts/kit-tests/` (one kit, or one
thing a kit does: `fluid`, `city-gps`, `models-face`), run in its own Node, several at once.

| Run | What it does | Time (4 CPUs) |
| --- | --- | --- |
| `npm run kit-test` | every part; one line when all pass (the PR check runs this) | about 50 s |
| `npm run kit-test fluid city` | the named parts (a name, or the start of one: `models` runs every `models-*` part), with their own lines | seconds; `fluid` 33 s, `models-face` 27 s |
| `npm run kit-test -- --changed` | the parts that reach a file changed since `origin/main` or not yet committed, followed through imports (`--since <ref>` for another base) | seconds to a minute |
| `npm run kit-test -- --list` | the parts' names (with `--changed`: the ones it would run) | instant |

`-v` prints every part's lines, `--times` the slowest parts, `--jobs N` sets how many run at once. A failure prints the
part, the failed check's message and its line in the part's own file, and how to run that part again.

A new check goes in the part for its kit, or in a new file in `scripts/kit-tests/` (it is found by itself, nothing to
register). A part starts with `import assert from 'node:assert/strict';` and loads what it needs itself (2D physics:
`await loadPhysics()`; the mesh simplifier: `await thinReady`; a kit that asks for a page: the `globalThis.window ??=`
line the `fluid` part starts with), since no part can lean on what another loaded. Don't assert how long a game of
chance lasts, and test anything with a time limit against a clock the test moves itself.

## The AI playtester: can a player reach the goal?

`node scripts/playtest.cjs <id>` (after `npm run build:bundled`; `npm run playtest -- <id>` does both)
plays the game with a bot that really tries to win, not one that mashes taps. It runs the game much
faster than real time with a seeded `Math.random`, so a replay is exact, and every quarter second of
game time it tries a few taps, holds, drags and keys (and doing nothing), plays each a little further
in two ways (random moves after, and nothing after), and keeps the best. It prints whether the goal
was reached and after how much game time.

The flags are signals, not verdicts: a bot that can't sort a puzzle doesn't mean people can't.
`goal-not-reached`, `goal-in-under-5s` and `random-taps-win` show as warnings on the PR. It fails on
errors and on `goal-with-no-input` (the goal reached without touching the game); `--strict` also fails
on a goal it never reached. A game on a fixed tick (`tick: 60`) is played on that tick.

The bot swipes like a thumb (quick straight flicks in the four directions) as well as tapping,
holding and dragging, and while it plays, `performance.now()` and `Date.now()` follow game time, so
holds, double taps and swipe speeds in `gs.controls` read the same as on a phone. It can't solve
puzzles, so on a **thinking game** (a tag with Puzzle, Word, Logic, Memory, Strategy, Cards, Match,
Merge, Sort, Maze, Trivia...) "goal not reached" is a note, not a warning, and `--strict` ignores it.

## Lazy tricks: can it be won without playing?

`node scripts/lazy-check.cjs <id>` (after `npm run build:bundled`; `check.mjs` and the PR check run it)
plays one round with each trick a player who doesn't want to play tries first: **idle** (no input at all),
**hold the middle** (one finger down for the whole round), **mash one spot** (a tap every 0.14 s on the
middle, low down and high up; the best of the three counts), **circles** (a finger going round the middle
once a second) and **swipe back and forth** (left to right and back across the middle). Like the playtester
it runs much faster than real time with a seeded `Math.random`. It fails a game that one of them wins (reaches
the goal) or that scores while left alone, and warns when one gets past half the goal: a player will find
it. The fix is in the rules, not the goal: a miss or a wrong tap should cost something (a life, time, points),
so points come from timing, aim or choices rather than from any touch.

**Emoji in the test browser.** Emoji show on phones, but a test machine without a colour emoji font
draws them as empty boxes. On Debian or Ubuntu, `sudo apt-get install fonts-noto-color-emoji` fixes
it; `smoke.cjs` says when the font is missing. Drawing icons yourself works everywhere too.

## Running many games at once

Every check that plays games in a browser (`smoke.cjs`, `stream-smoke.mjs`, `fold.cjs`, `sweep.cjs`,
`playtest.cjs`, `lazy-check.cjs`, `brain-check.mjs`, `budget.cjs`, `watch.mjs`) serves the app on a port the
system picks (`scripts/lib/serve.cjs`), so checks run side by side: in one checkout (`check.mjs` does), or
in several git worktrees at once. `PORT=4190` asks for a port of your own.

`smoke.cjs`, `stream-smoke.mjs`, `fold.cjs` and `sweep.cjs` play several games side by side, one
browser each (`scripts/lib/pool.cjs`). The default is one browser per CPU (up to 6) for the 2D-heavy
checks and half the CPUs for `sweep.cjs`, whose 3D draws in software. Change it with `--jobs n` or
`JOBS=n`; use `--jobs 1` when you want the output in order or the machine is busy with something
else. Results print as each game finishes, so they can come out in a different order.

| Check (cloud machine, 4 CPUs) | Before | Now |
| --- | --- | --- |
| `smoke.cjs`, all 162 games | 12 min 3 s | 3 min 18 s |
| `stream-smoke.mjs`, all 162 games | 5 min 14 s | 1 min 38 s |
| `sweep.cjs` Bunker Breakout, Parcel Dash, Suit Ops (now Canopy Run), Long Shadow | 12 min 37 s | 2 min 51 s |
| `npm run kit-test` | 63 s | 3 s |

`budget.cjs` stays one game at a time on purpose: it measures time, and games running beside it
would make it look slower than it is.

## Speed report

Making a game run well on phones is the maker's job, so `npm run speed <id>` (and the `speed` step of
`npm run check`) says how a game does and what to change. It plays the game for at least 12 s on a CPU slowed
four times (about a mid-range phone). After five warm-up updates it aims for 30 samples in 2D
(up to 40 s) and 60 in software-rendered 3D (up to 90 s). Fewer than 30 fails either check.
For p95, at least 95% of samples must fit the budget. The report includes

- **headroom**: the slow frames (95th percentile) against the budget for its style, how much is left, the
  99th percentile and frames over twice the budget (hitches). Over the budget fails, here and in the PR check.
- **slowest lines** in the game's own file, from the profiler's line ticks, with their functions.
- **garbage**: MB made a second, split by who made it (`scripts/lib/speed-garbage.cjs`): the game's own lines,
  with the functions that make most; the engine inside the game's calls (the kit and its libraries, under
  `v.render()` or a kit's `update()`), with the kit call it is made under and the game's function that calls it;
  and the rest (sound, the app, the browser). Over 4 MB a second inside the game's calls is a warning: on a
  phone it means collections, which show as hitches. The warning says whose it is: `garbage` when most is the
  game's own lines (reuse arrays there), `engine garbage` when most is made by the engine (reusing arrays in the
  game will not lower it: ask the kit for less, and the rest is the engine's to fix, in its own pull request).
- **memory** growth over the play (a steady climb fails as a leak).
- **3D** (Console, Next Gen, AR, Board): draw calls and triangles a frame (average and most), shaders,
  pictures and meshes, which phone classes it fits (low 150 draws / 150k triangles, mid 300 / 400k, top
  600 / 1M: estimates from the engine's own scenes and test phones, a guide rather than a rule; Console
  games are held to low, the others to mid), and any shader built after the first 1.5 s of play, by
  material type (each one is a hitch on a phone).

Each warning comes with what to do (`scripts/lib/speed-advice.cjs`, shared with the frame lab reader).
`--json` adds a `SPEED_JSON {...}` line per game for tools. Draw calls, triangles and shaders are counted
the same here as on a phone; times are not (the software 3D here is slow in its own ways), so for the
graphics chip use a frame lab recording from a real phone: `node scripts/budget.cjs --lab <file>` reads
its Report file or Copy text and gives the same advice (game CPU against the beat, the chip, draws and
triangles against the budgets, hitches by cause, heat, memory).

## Why 3D tests are slow, and what to do about it

The test browser has no graphics chip: WebGL and WebGPU are drawn in software (SwiftShader). One Next
Gen frame takes a third to most of a second there, and copying it onto the card (what tests do, as
`__hd.direct` is off under a test browser) waits for all of it. So:

- In a test that checks logic (errors, rules, layout), draw less 3D, not less game: `sweep.cjs`
  draws Next Gen and AR every 20th step at the odd sizes (at a small size: `__hd.scale = .3`,
  `__hd.upscale = false`) and every 10th at the game's own size. `--full` puts the old way back
  (every 5th step at full size) when you are chasing a drawing bug.
- `__hd.force = 0..3` pins a quality tier, `__hd.scale` the 3D size, `__hd.upscale` turns SGSR off;
  set them only for what a test is about, and put them back (`null`, `true`) after.
- Frame rates on SwiftShader say nothing about phones. Compare CPU numbers (update, `HD.info.cpu`,
  draw calls) before and after on the **same** machine, never against a phone.
- `gl.finish()` does not wait in Chrome, and `readPixels` on a multisampled target throws, so GPU
  time per pass can't be measured this way here. GPU cost needs a real phone.
- Wait for a game's lazy parts before you time or draw it: loop until `!__gs.active.loading`.

## The phone test tour: every 3D game and every plugin, on the phone in your hand

The checks above run in a desktop browser on a build machine. They can't say how a 3D game runs on a
phone's graphics chip, whether it stutters once the phone is warm, or whether a native plugin still
answers after an update. The tour does, with one button:

1. On the phone, tap the **GAME SCROLL** logo for the QA panel, then **Phone test tour**.
2. Choose what to play (the 3D games, only Next Gen and AR, or every game) and for how long (10, 20 or
   30 seconds each). Next Gen games are played in full screen, the way they are played and the most
   work for the phone; untick the box to time them on their card. The sheet says how long the whole
   tour will take. Press **Start** and leave the phone on a table with the screen on. AR games may ask
   for the camera the first time.
3. When it ends (or you press **Stop** on the bar at the top) it shows one report. **Copy report** and
   paste it into chat. The last report is kept: open the tour again and press **Last report**.

What it does (`src/tour.js`):

- **Plugins.** Each native plugin is asked one harmless question with a 4 second limit: Device, App,
  Haptics, KeepAwake, Geolocation (only its permission state), Filesystem, Share, TextToSpeech,
  PowerState (and on Android its battery reading: current, voltage, temperature), AppHealth (Android: why the app last closed), ScreenRate, PhoneSensors (which sensors, and where sound is going), RichHaptics,
  NativeAR, NPU, PhoneAI (the model, and speech), GameServices (whether the player is signed in
  already) and SpeechAudio (the phone writes three words of speech to sound, unheard: the answer says
  how many samples a second, how long it is and how many word marks came with it, which is what shaped
  voices in `gs.sound.say` need). None of them shows a prompt, turns a sensor on or changes a setting. The report lists
  `ok` with the answer, `FAIL` (an error, or no answer in time) and `MISSING` (not in this build of
  the app), problems first. The web version has no plugins and says so.
- **Games.** Each game is shown through the real feed, loaded, started and played by a bot: two
  thumbs that tap, hold, swipe, drag and work a thumb-stick, sent to the game's canvas as pointer
  events, so they travel the way a finger's do. A round that ends is started again until the seconds
  are up. The app's own frame loop times every frame (the same numbers the stutter reports use), so
  frame pacing and the screen's rate are the real thing. Sound and vibration are
  off while it runs unless you tick the box.
- **The report.** The phone (model, system, screen, refresh rate, graphics chip, WebGPU, class), the
  battery and heat before and after, the settings that change speed, the plugins, then one line per
  game, problems first:

  ```
  SLOW      canyon-ace (Canyon Ace) · Next Gen · loaded in 2.4 s · round ready in 0.9 s · 47 of 60 fps · worst 1% 31 fps · longest 58 ms · slow 6% · freezes 0 · game code 4.1 ms · WebGPU, quality 2/1, full screen · 2 rounds, best 14 · phone warm
  ```

  `round ready in` is how long the loading screen was up between Play and the first round starting
  (3D games only: see "Play on a 3D game" below), `47 of 60 fps` is real frames drawn against the rate
  the game aims for on this phone, `worst 1%` the frame rate of the slowest hundredth of frames,
  `slow` the share of frames over one and a half times their budget, `freezes` frames of 70 ms or
  longer (those as a round started are counted apart: that is the level being built, not play), and
  `game code` the game's own `update` and `draw` per frame. `120 of 184 shaders from kept text,
  2.1 s building them` (WebGPU) says how many of the game's shader builds took their text from an earlier start in
  place of having three.js write it again (`src/kit/texts.js`: none on the first start after an install or an
  update), and how long three's builds held the main thread in all. The word at the start is `ok`, `SLOW`
  (under 85% of the rate it aims for), `STUTTER` (3 or more freezes in play, or 1 frame in 20 slow),
  `ERROR` (the game threw; the message and place follow), `NO LOAD` (not ready in 40 s, it failed to
  start, or it is a streamed game not on the phone yet with no connection) or `NO FRAMES`.

**The bot is a guest.** Nothing it does is kept: games get saves and Tiny Brains that go nowhere
(reads still see the player's own), and a round pays no credits, sets no best, sends no leaderboard
score or play stats, uses up no boosts and doesn't reset an idle game's time away. Location games
get the stand-in place, so nothing asks where you are. Frame timings and errors do count, in the QA
panel and the anonymous stutter reports: they are real ones from a real phone. The quality tier a
3D game settles on is kept too, as it is after any play.

The bot only pokes at a game; it doesn't try to win (that is `scripts/playtest.cjs`), so `best 0` is
normal. Later games run on a warmer phone than earlier ones: the report says so on each line, and a
second tour in the other order (or of only the slow games) tells heat from a slow game.

In a test browser, `__gs.tour({ ids, seconds })` runs it and `(await __gs.tourKit()).reportText(result)`
makes the report; `node scripts/app-test.cjs tour` checks the guest, the bot, the frame sums, the
plugin check (against a stand-in app) and the sheet.

### The engine test scenes: what the detail systems are worth on a phone

The Next Gen engine's detail systems (cluster detail, detail for copies, real surface detail, hiding
what is behind other things, shadows in tiles, crowds, ray traced reflections, smaller meshes) are checked by `scripts/detail-test.cjs` on a build machine's software renderer (ground that takes marks by `scripts/marks.cjs`, smoke and fire by `scripts/gas.cjs`). That can count triangles
and compare pictures; it can't say what a phone's graphics chip gains. The tour can:

1. QA panel, **Phone test tour**, and under **Play** choose **Engine test scenes**. Pick the seconds
   for each run and press **Start**.
2. Twenty-five scenes made in code (`src/detail-scenes.js`) are each flown through with one system off
   and then on (`src/detail-tour.js`): a **valley** of about 1.9 million triangles (cluster detail), a
   **forest** of 20,000 firs and 2,000 rocks (detail levels for copies; on WebGPU it is flown twice over,
   with the chip picking the copies and then the CPU, `HD.gpuCull` off), a **village** of twelve houses
   (their bricks, slates and planks as real triangles, made as a game now gets them by itself) and a **town** of 25 houses with 400 statues, urns, rocks and
   crates round them, walked through by lanes that end at houses (hiding what is behind other things; the report says
   how many things it left out a frame and how long finding them took. It is kept at work all through that run, where
   in a game it would rest wherever it saves next to nothing). The town is then walked a third time with the sun's
   shadow map drawn whole, as it used to be, and the report sets that against the run before it, whose map is kept
   in tiles ("shadows in tiles against shadows drawn whole"); every run of the town says how many triangles and
   draws its shadow maps took a frame. A **square** of 300 people and dogs walking, running and
   standing is walked through with a skeleton each and then as one crowd (`gs.props.Crowd`); each run says
   how long posing them took a frame. Then a **field** of sand, grass and bare earth with eight people, a
   dog, a jeep and a tank going round it, as snow lies, thaws to wet earth and dries (the weather goes
   round every 18 seconds): once leaving no trace, then with their prints, tracks and parted grass
   (`gs.outdoors.Marks`); that run says how many marks are kept, how many tiles of them are drawn and how
   long making them took a frame. And a **yard** with a camp fire under a beam, a smoking chimney, a
   burning drum and an explosion every seven seconds, in a wind that swings round (`gs.gas`): once with
   no smoke or fire, then as the smaller version (the gas worked out in JavaScript, drawn as soft puffs)
   and, on WebGPU, a third time as the gas on the graphics chip, drawn as a lit volume; each run says how
   many cells the gas has, how wide one is and how long the kit's own code took a frame. Then a walk
   along the foot of a **cliff**, in at a cave under a spur, out the other side and under an arch: once
   on the height map alone (the walk goes over the spur), then with the rock on it (`land.rocks()`);
   that run says how many triangles the rock is, in how many pieces, and how long its numbers took. Then a **lane**: a walk
   down a rutted lane between fields, a wood and a rocky knoll in a low sun, once with the ground flat (its bumps only painted)
   and then with real bumps round the camera (`src/kit/ground-relief.js`); that run says how many rings and triangles they are. Last, a polished **hall** of 24 pillars and figures (half a million
   triangles, with banners and lanterns over the camera's head, glowing orbs and chrome balls moving
   through it and a mirror at each end) is walked four times on WebGPU: with no reflections, with
   reflections worked out from the screen, ray traced with the rays laid over the picture as they were
   before Ray Regeneration (`__hd.regen = false`), and ray traced as games get it
   (`src/kit/hd3d-gpu-trace.js`). The report sets screen reflections against none, ray traced against
   screen and `Ray Regeneration against ray traced without it`, and says what the traced copy of the
   hall holds, how long it took to make and how much memory it takes on the chip. The ray traced run is
   forced on for the test, and says so on a phone that would not trace by itself; on WebGL the hall is
   walked twice, without the ray traced run. Last of all a **parade**: eight people, each their own, a
   dog, a horse and a goods train walked along close up, their points kept as plain floats and then kept
   small (`src/kit/slim.js`); each run says how many bytes they took in memory and on the graphics chip
   (the pictures are the same, so the frame rates say whether a phone's chip minds the smaller lists).
   Then a **line-up**: eight people along a line, one walking a ring, one turning quickly on the spot, one
   kneeling and turning, one dropping to a crouch and up, one holding a rifle, one talking, one walking to
   and fro with stops and one standing with a pack on, posed as drawn and then with what makes people move
   and look alive (steps that are really taken, momentum and follow-through, a live face, hands that hold);
   each run says how long the posing took a frame, and the second how many steps were taken.
   Then **faces**: four people (a young woman, an older heavy man, a young man with dark skin, a woman of
   fifty), each in turn filling the screen as the camera drifts round them in a low sun, in the clean look
   and then the real one (`look: 'real'`); the frame rates say what a real face costs close up.
   And a **street**: a walk along the pavement of a made-up downtown (`gs.city`), at golden hour and, after
   ten seconds, at night: once as the city was (windows painted on, cars and people of boxes), then with
   rooms behind every window (`src/kit/city-rooms.js`), real cars (`src/kit/city-cars.js`: the nearest few
   whole, the rest as simpler copies), cars parked along the kerbs, sculpted people on the pavements (a
   `gs.props.Crowd`) and the street dressed (`src/kit/city-dress.js`: ledges, balconies, shop signs, kerbs,
   drains, corner name signs, bins); each run says how long the city's own code took a frame, the second
   how many cars were drawn whole, how many were parked and how many people in how many draws.
   Then a **night** street: a walk down a wet pavement under lamps on posts, cars going by with their
   headlights on, people walking, two neon tubes and a lit sign; once with every lamp a plain round light,
   then with the nearest lamps and headlights casting shadows from one shared atlas (each slot drawn again
   only when something it sees moved), headlights in a dipped beam's shape and the neon and sign lighting the
   road from their length (`src/kit/lamps.js`); the second run says how many lights were lit, how many had a
   shadow and how many shadow slots were drawn a frame.
   And **cars**: a kerb of parked cars walked past at arm's length in a low sun, once as cars were (dark glass
   with nothing behind it, plain paint), then with seats, dashboards and door cards behind see-through glass,
   paint with flakes, road grime and rain beading (`src/kit/models/vehicle-looks.js`), and one car hit early on:
   a dent with scraped paint, a side window that breaks and drops its glass on the road, a crazed windscreen
   and a broken lamp (`src/kit/models/vehicle-damage.js`); each run says how many triangles a car is, the
   second what the hit car took.
   And the **ground**: a drive at 9 metres a second down the streets of a made-up old town at midday, once on
   the tiled ground pictures the city had (they repeat every few metres) past bare walls, then on the ground
   painted round the camera (`src/kit/ground-paint.js`): patches, cracks and tar lines in the asphalt, slabs
   laid in a bond with a cracked one here and there, gum and stains, oil under parked cars and skid marks before
   stop lines, painted into two pictures that follow the camera a strip at a time and read in place of the
   tiles, with posters, made-up tags, damp streaks and grime on the street walls (`src/kit/city-walls.js`); the
   second run says how many strips were painted, how many texels a frame on average and how many things the
   walls wear.
   Then **shade**: sat at a café table looking at the cups, then up and out across a square full of people
   and rising over it to look at towers and hills far off, under a low sun; once with the sun's shadow maps
   alone, then with the sun mask (`src/kit/sunmask.js`, `sunmask-gpu.js`; WebGPU): short rays in the depth
   picture for the cups, shadows past the sun map's box for the far towers, and the crowd's far members as
   capsules, out of the sun's map. Each run says what the shadow maps took a frame (fewer triangles in the
   second, as the far people leave them), and the second how many capsules there were; on WebGL both runs
   draw the same and the second says so.
   Then the **skyline**: the view from the tallest roof of a made-up downtown, turning slowly round as dusk turns to
   night, once with the city stopping at its last street, then going on to the horizon (`src/kit/city-far.js`): a
   made-up city of stand-ins in its own colours (blocks of 90 m, then 180 m, then 360 m, thinning out into the
   country by 6 km) with its windows lit at night, its street lights one batch of dots and land with hills out to
   10 km; the second run says how many stand-ins and far lamps there are and how many triangles in how many draws.
   Then a **coast** in the rain, followed behind a jeep that goes along the coast road and back along the
   sand above the surf, past a hut with a window and a rowing boat offshore: with the plain water
   (`gs.outdoors.Water`), with the open sea and its shore (`gs.outdoors.Sea`: the swell, breakers, the
   swash and wet sand, and on WebGPU the FFT's fine waves and the see-through water), then with the rain
   that runs onto the lens and is thrown off the jeep's tyres; each run says how long the water and the
   rain took a frame.
   Last, **embers**: a works yard at dusk with a fire in a drum, a grinder throwing sparks, a turret firing
   bursts, a blast every few seconds that leaves a cloud, a vent's smoke and the drum's; once with effects that light nothing,
   then with fire, sparks, shots and blasts handing short-lived lights to the lamps (`v.flash`, `src/kit/lamps.js`),
   the vent's smoke lit by the lamps near it and, on WebGPU, the smoke of the drum and the blasts (gs.gas) shading the sun's light
   (`gasSunAt` in `sunmask-gpu.js`). The second run says how many flashes were lit a frame, and on WebGPU in
   how many frames the smoke's shadow was drawn.
   Then a **grove**: a walk round a mixed wood (oaks, ashes, aspens, bushes, palms, ferns, banana and taro
   plants, flowers) and a cottage with ivy over it, once with the leaves as cut-out cards (`alphaTest`) and
   then as solid shapes cut to their pictures (`src/kit/models/solid-cards.js`, `HD.solidLeaves`): many times
   the triangles, but a chip's early depth test kept on and no see-through pixels shaded. Each run says how
   many triangles the wood is and how many of them leaves; the frame rates say which a chip wants.
   About 21 minutes at 20 seconds a run on WebGPU (43 runs), longer the
   first time: the systems build what they need in the background, which the report times, and keep it
   on the phone.
3. The report, to copy and paste into chat, has the phone, the picture (WebGPU or WebGL, the quality,
   the size the 3D was drawn and shown at) and for each scene:

   ```
   VALLEY · cluster detail · 1,915,460 triangles in 55 meshes · made in 1.4 s
     every triangle             58 fps · worst 1% 44 fps · longest 31 ms · chip 15.2 ms · code 1.1 ms · 1,583,930 triangles in 212 draws
     cluster detail             120 fps · worst 1% 97 fps · longest 12 ms · chip 4.0 ms · code 1.3 ms · 47,604 triangles in 140 draws · ready in 21.4 s · 37 meshes drawn in clusters · cluster tables 15.3 MB
     = cluster detail against every triangle: 2.1 times the frame rate · 3.8 times less chip time · 33 times fewer triangles
   ```

   (Those numbers are made up to show the shape: nobody has run it on a phone yet.) `chip` is the
   graphics chip's own time for a frame, where the phone tells it (WebGPU with timestamps), followed in
   brackets by where it went, biggest first (`chip 15.2 ms (scene 6.1, upscale 2.4, AO 2.3, bloom 1.6,
   shadows 1.2, finishing 1.0, to screen 0.6)`: the game's own things, the passes that make the full-size
   picture, the soft shading in corners, the glow, the shadow maps, the pass that lays the shading and glow
   on the small picture and grades it, the last pass onto the screen); `code` is
   the time the engine's code took to draw a frame; `ready in` is how long the system took to build
   what it needs.

   Under `PICTURE`, on WebGPU, a `WEBGPU` line says what the device says of itself: the chip's maker and
   family as the browser names them, whether the chip times its own passes (`chip times no: this chip
   does not offer them` means `chip time not told` in every run is the phone's doing, not a fault), half
   floats, subgroups, how many lists a pixel shader may read (ray tracing needs 4), and any graphics chip
   lost during the tour, with the browser's reason and what drew afterwards. A run with frames of 70 ms
   or more counts them and says what held each up: `12 freezes of 70 ms or more (9 with the code done in
   8.2 ms: the chip, or the phone; 3 in the engine's code, most in shadow maps)`. "In the engine's code"
   means its own time for that frame was half the frame or more; "in other code" is a script the browser
   saw run that long; the rest came late with the code done early, which is the graphics chip or the
   phone itself. A run in which the graphics chip was lost says so in capitals and is not compared.

   A phone's chip doesn't run at one speed: it slows down as it gets hot, and when the code holds the
   frames up it clocks down to fill the time (on Rob's Fold, 2026-11-13, the bloom and the upscale, which
   do the same work in every run, each took from one to four times as long from one run to the next, and
   always kept to the same share of each other). So where the chip says where its time went, the `=`
   line also gives the **chip work**: the frame's chip time measured against the passes that do the same
   work in every run (finishing, upscale, bloom, to screen), which takes the phone's own slowing down out,
   and says so when the chip ran more than 15% slower or faster in one of the two runs. Go by the chip
   work where it and the chip time disagree.

How the runs are kept comparable: the feed is emptied and the scenes draw on a canvas of their own
over the app, with the 3D canvas under it as on a game's card; quality is pinned to the tier the
phone's class starts on, at full resolution, so neither run can trade sharpness for speed; frame
generation is off, so every frame timed is a real one; before a run is timed its builds are waited
for and the whole flight is flown once quickly, so its shaders are built; and each run flies the same
path by the clock. A frame rate can't go above the screen's rate, so where both runs keep it, the chip
time is what tells them apart. The valley's "every triangle" run also turns the older whole-mesh
levels off (`HD.autoLod`), which would otherwise arrive part-way through it.

In a test browser, `__gs.tour({ scenes: true, seconds, size, only })` runs them (`size: .1` for small
scenes, `only: ['valley']` for one); `node scripts/app-test.cjs scenes` flies small ones and checks the
counts, the stage, and that the feed comes back as it was; `node scripts/app-test.cjs scenes-alone` flies one scene alone on a
bigger screen, ray tracing alone, the hair alone and GSSR's runs. A new detail system gets a scene in
`src/detail-scenes.js`: `[key, name, what it tries, make]`, where `make({ gs, HD, size, gpu })` gives
`{ v, holds, modes: [{ key, name, enter(draw) }], path(t, cam), tell(), dispose() }`.

### Hair alone on a phone

Under **Play**, **Hair only** flies just the **hair** scene (not one of the full tour's scenes): four people with
grown hair (long, a bob, a man's short hair and beard, a bun) close up in the sun, with no strands (the hair's
sculpted body alone), then a quarter, half and all of each head's strands (`HD.strandShare`, the most a head draws),
about 2 minutes at 20 seconds a run. Read `= all the strands against none` (and the quarter and half lines) for
what the strands cost the phone's chip; `STRANDS` in `src/kit/models/human.js` gives each quality tier its share.
Its header says `engine test scenes, hair`; `__gs.tour({ scenes: true, hair: true })` in tests.

### Ray tracing alone on a phone

Under **Play**, **Ray tracing only** flies just the **hall**, the same way and with the same report as
in the engine test scenes (its header says `engine test scenes, ray tracing`): with no reflections, with
reflections worked out from the screen and ray traced without and with Ray Regeneration, then from the
screen and ray traced again drawn on a 60 a second beat as the app draws a 3D game on a phone (`at 60`), then
ray traced two cheaper ways at 60 (`screen first`: `HD.traceScreen`; `lighter Regeneration`: `HD.regenLite` 2),
about 4 minutes at 20 seconds a run in place of the full tour's 15. Read `= ray traced against from the screen`
for what tracing costs, `= Ray Regeneration against ray traced without it` for what the regenerating
costs or saves, `= ray traced against from the screen, both at 60 as games are` for whether tracing holds a
game's 60 and the freezes a game would have (uncapped, a chip asked for frames faster than it makes them falls
behind with frames waiting, and the longest frame comes out at about four of the chip's frames: Rob's Fold,
2026-11-23), `= screen first against ray traced` and `= lighter Ray Regeneration against ray traced` for whether
either saves enough on the phone's chip to be worth its small loss (the build machine can't tell: see `docs/nextgen-3d.md`), and the `reflections` part of each run's chip time for the reflection passes themselves. The
ray traced runs trace as a phone would if it traced by itself (`HD.tracePhones`): half the rays of a
computer and a copy of 100,000 triangles. On WebGL the hall is
walked twice, without the ray traced run, and the report says ray tracing needs WebGPU. In a test
browser: `__gs.tour({ scenes: true, traced: true, seconds, size })`.

### GSSR's parts on a phone

Under **Play**, **GSSR upscaling** flies the **forest** and the **town** with their systems on, five times
each (`GSSR_RUNS` in `src/detail-tour.js`; the header says `engine test scenes, GSSR`): GSSR as games have it,
then with one part off at a time (the history read plainly, no flicker hold), Qualcomm's SGSR 2 as it was, and no
GSSR (the small picture stretched). A part that is off is left out of the shaders (`sgsr2.js` `s2Shape`), so a
run's time is what the frame would cost without it. About 5 minutes at 20 seconds a run.

Each run's chip time lists `upscale` with GSSR's own steps in square brackets (`HD.info.gpuSteps`): `motion`
(where each small pixel was last frame, at the 3D's size), `flicker hold` (the brightness of the last frames,
at the 3D's size) and `blend` (the full-size pass). Do not compare the runs' milliseconds: a phone's chip runs
slower when it has less to do (see the traps page, "The chip's times on a phone"). Read the two lines under
each scene instead. `= GSSR's work` is each run's GSSR passes against the finishing pass and the bloom, which
do the same work in every run, so the chip's speed drops out. `= of GSSR as games have it` says what each part
comes to as a share of that: the sharp history read, the flicker hold, and what Qualcomm's shader alone would be.
What each part buys in the picture is `scripts/upscale-compare.cjs` (the same switches:
`--modes sgsr2,sgsr2-x000001101,sgsr2-x000000111,sgsr2-plain`, the digits after `-x` being `FSR_X`'s in `sgsr2.js`;
`sgsr2-learned` is the learned blend games no longer use, `--net` a network of your own). In a test browser:
`__gs.tour({ scenes: true, gssr: true, seconds, size, only })`.

A driver that will not take the ray tracing can take the whole WebGPU device down with it (the first
Mali report, a Pixel 10a, 2026-11-14: the device was lost four times in the ray traced run and the 3D
ended on WebGL). The ray traced run then reads `THE GRAPHICS CHIP WAS LOST once in this run (...)` and
`NOT ray traced by the end`, and the 3D kit has switched ray tracing off (`src/kit/trace-guard.js`):
for the rest of the session whoever asks, and by itself until the app is updated. The tour still tries
it once after each start of the app, so a later build can be checked on the same phone.
`node scripts/gpu-loss.cjs --when traced` checks all of that on the build machine.

## Measuring engine speed: perf-bench

```bash
npm run build:bundled
node scripts/perf-bench.cjs --json /tmp/before.json          # every Next Gen game, WebGL then WebGPU
# ...change the engine, build again...
node scripts/perf-bench.cjs --vs /tmp/before.json            # prints the change per game
node scripts/perf-bench.cjs long-shadow --gpu --profile      # the slowest functions, with file and line
```

It plays each game at the top tier (Rob's Galaxy Z Fold 8 is a top-class phone) with random taps and
prints the game's `update()` time, the 3D frame's CPU time (`HD.info.cpu`), draw calls, triangles,
load time and memory kept. The numbers move by 10 to 20% between runs on a shared machine, so trust
bigger changes, or run it twice.

To see whether WebGPU builds shaders during play (a hitch each time), hook
`renderer.debug.onNodeBuilderCreated` on `webgpu().r` (from `src/kit/gpu.js`, importable in the dev
server) and count the calls per second.

## Measuring loading: load-time

```bash
npm run build:bundled
node scripts/load-time.cjs --json /tmp/before.json           # every 3D game, a fresh page each
# ...change the engine, build again...
node scripts/load-time.cjs --vs /tmp/before.json             # prints "(was N)" beside each number
node scripts/load-time.cjs gloomwick-hall --passes           # each pass of one game's making
CPU=4 node scripts/load-time.cjs living-chess                # on a 4 times slower processor
OUT=/tmp/dist-before node scripts/load-time.cjs              # another build (vite build --outDir)
```

A game is made a little each frame while its card says "Loading…" (`src/kit/slices.js`), each pass
on a fresh copy of the game's file, with the heavy number work in background workers
(`src/kit/jobs.js`). For each game this prints `worst` (the longest single run of `make()` +
`reset()` on the main thread: what a player scrolling past feels), `total` (all passes added up),
the number of passes, the jobs the workers did and when the card became playable. It times one card
on a fresh page: the first time a player meets the game. `--passes` shows, for each pass, how much
of it was the game's own code (and kit work nobody keeps, such as a texture the game painted): that
part is run again every pass, so a game with more than 30 ms of it is "made in one go" from there.
The numbers move 10 to 20% between runs, and first-frame costs (shader builds, texture uploads,
drawing) are not in them: `perf-bench.cjs` and `shader-hold.cjs` measure those.

## Cold launch to the first touch response

```sh
npm run build:bundled
CHANNEL=chrome node scripts/first-touch.cjs
CHANNEL=chrome node scripts/first-touch.cjs --immediate solis-bay
CHANNEL=chrome node scripts/first-touch.cjs --cpu=2 solis-bay
CHANNEL=chrome node scripts/first-touch.cjs --immediate --exercise --switch
CHANNEL=chrome node scripts/first-touch.cjs --immediate --journey --webgl
CHANNEL=chrome node scripts/first-touch.cjs --regions --exercise solis-bay
CHANNEL=chrome node scripts/catalogue-test.mjs --journey
```

The default opens a fresh browser per game and taps Play after 550 ms on the card.
`--immediate` taps as soon as the button is available. `--cpu=2` runs Chrome with a
twofold CPU slowdown. `OUT` selects another build directory. Times in milliseconds
start at the Play click and end at the first draw after an actual touch in play.
A draw at or above 5000 ms fails the check in every mode. These are browser measurements
and exclude app startup and the initial game download.

`--exercise` sends a tap while loading, checks that it stays out of play, and then measures
the first accepted tap. It checks the character, district, ground, motion and view turn in
Solis Bay, Deploy and movement of the view in Long Shadow, and the van, route and clock in
Parcel Dash. The report includes required work and the pending shader count **at the gate**,
before the player's first movement can reveal another object. `--switch` keeps one browser
and switches games. `--journey` continues through boarding the car and delivering the first
parcel. It reads the game's observations and controls the stick through touch. No saved state,
clock or game coordinates are written by the driver.

`--regions` interrupts two starts and tests a request for the marina, cancellation, a return
and disposal of the scenery and collision bodies. It drives the region request directly.
`catalogue-test.mjs --journey` adds the interaction checks to a locally signed stream. Its
report includes load order and the actual streamed source hashes. Run the timing check
separately, since the catalogue test also exercises signing and failure cases.

## What a second launch makes again: second-start

```bash
npm run build:bundled
node scripts/second-start.cjs                        # Long Shadow and Solis Bay, each played twice on one browser profile
node scripts/second-start.cjs long-shadow --webgpu   # one game, on WebGPU (in software: several minutes)
node scripts/second-start.cjs solis-bay --runs 3 --prof /tmp/second   # three launches, and where the last one's main thread went
OUT=/tmp/dist-before node scripts/second-start.cjs   # another build
```

What takes long to make is kept on the phone (IndexedDB) and read back at the next launch: people's sculpted
pieces and painted faces, creatures, baked light, recipe textures, cluster detail. `load-time.cjs` and
`round-start.cjs` open a fresh page each time, so they never see whether that works. This one plays the same game
launch after launch on one profile and prints, for each launch, Play to the round, how long the making held the
main thread, and what was **made** (jobs handed to the workers by kind, light probes and lightmap texels traced)
against what is kept. The first launch makes everything; a later one should make nothing, and the script fails
when the last one does. Two things have made a kept thing useless without any check noticing: a key that is not
the same at the next launch (things a soldier carries stood a little differently each time, and were part of the
baked light's key), and a version number that changed with every build (it was a hash of minified code).
Sounds are not kept: a game's sounds are rendered again each launch, behind the textures in the workers' line
(`LOW` in `src/kit/jobs.js`), and nothing waits for them.

The seconds are a software renderer's: it takes the processor from the workers, so sculpting and baking read
several times longer than on a phone, and drawing calls (`drawImage`, `readPixels`, `getProgramInfoLog`) fill
the profile. Compare launches and counts, and the main thread's own time in the engine's files.

## Shader text kept between starts: texts-check

```bash
npm run build:bundled
node scripts/texts-check.cjs                      # Long Shadow and Solis Bay, each started four times on one browser profile
node scripts/texts-check.cjs --all --json t.json  # every Next Gen game (hours here: the "Shader texts" workflow runs every 3D game on GitHub)
node scripts/texts-check.cjs --eras board,ar --part 1/4   # every game of those kinds, a quarter of them
PICK=materials,humans,city node scripts/look-compare.cjs save /tmp/base --webgpu
TEXTS=1 PICK=materials,humans,city node scripts/look-compare.cjs check /tmp/base --webgpu   # the same scenes drawn from kept texts
node scripts/texts-check.cjs solis-bay --shots /tmp/texts   # and a picture of the round with kept texts beside one without
```

On WebGPU three.js writes each shader's text in JavaScript at every start. `src/kit/texts.js` keeps the text and
what three registered while writing it (which uniform, picture and vertex list fills which slot), under a
fingerprint of everything the text is written from, and at the next start puts both back through three's own
functions in place of the checking and the writing (the file's first comment says how). The danger is a
fingerprint that misses something a text depends on: the wrong text would then be drawn with no error. So:

- **Launch 1** keeps what a replay can stand for (`kept`; `unfit` are the builds where three makes a uniform
  while it writes, which are built as before every time).
- **Launch 2** runs with `TEXTS.verify`: no kept text is used; each one met again is written afresh by three and
  compared, text and registrations. **One difference fails the check**, and the line names the material and
  the object. Fix the fingerprint (`print` and what it calls) or what the kit tells it (`TEXTS.also`); never
  the check.
- **Launch 3** uses them: the round must start, with no error from the chip or the page, the store still on,
  and a kept text used for at least `--least` (60%) of the builds.
- **Launch 4** turns the first kept text away as one that did not fit (`TEXTS.spoil`), as the slots guard would:
  the store must switch itself off and that shader be built by three after all on the same builder (`again` 1),
  with no error from three or the chip. Without this a turned-away replay draws its object with three's
  plain grey material until the next start.

The pull request check runs it on one small game (`gpu-cache`, when a 3D kit file changes). The **Shader
texts** workflow (`.github/workflows/shader-texts.yml`) runs every Next Gen, Board and AR game in six
parts, when `texts.js` or the check changes and from "Run workflow" on any branch: run it before
`TEXTS.proved` moves to a new three.js, and before a release that changed a lot of the 3D kits.

In the app one kept text in `TEXTS.audit` (20) is checked the same way on the phone itself, on another twentieth
each start, and one difference throws every kept text away and leaves the store off until the next update
(`textStats().off` says why; so does the phone tour's report). The store is also off on the dev server (no code
version to key by), and on any three.js other than `TEXTS.proved`: after an update of three, read
`NodeBuilder.build` and `WGSLNodeBuilder.buildCode` again for anything new that happens between the stages, run
the Shader texts workflow on the branch, then move `TEXTS.proved` (the kit test fails until then, with these words).

## Play on a 3D game: the loading screen before a round

A Next Gen, AR or Board card in the feed is a picture until Play (`sleep()` in `src/main.js`; the picture
is the last round's final frame, kept by `src/covers.js`): nothing of the game is made, drawn or built
in the feed, and the 3D device is made on the first Play. Play does not start the round at once. The app
puts a loading screen over the card, makes the game (taking most of each frame), runs the game's `reset()`, draws the round's first frames under the cover (`draw()`
with no `update()`), runs the round's first `update()` there too, once, and starts the round when the
3D kit has nothing left on its way (shaders being built, things hidden until theirs are; for up to 4 s
also cluster detail, shaders built ahead and, on WebGPU, textures still being packed for the chip) and a few
frames in a row came on time (`getReady` in `src/main.js`; `src/kit/getready.js` is what the app and
the kits share). A card that has been through it once is quick the next time, so "Play again" usually
shows no loading screen at all. A 2D game still starts the instant Play is pressed.

In tests, `__gs.only(id)` makes its cards' games at once, as every card was made before, and
`__gs.start()` starts the round this instant, as it always has, so every existing script times what it
timed before; `__gs.only(id, one, true)` leaves the card asleep, as a player meets it. `__gs.play()` is the real tap: it goes through the loading screen.
`__gs.active.starting` is set while a card gets ready (`phase`: `load`, `warm`, `hold`),
`__gs.active.readyMs` is how long the last one took, and `__gs.waits()` is what the kits are still
waiting for (`{ hard, soft, what }`).

```bash
npm run build:bundled
node scripts/app-test.cjs ready                  # the rules: cover up at once, one reset, one hidden update, nothing hidden at the start
node scripts/app-test.cjs asleep                 # the card is a picture until Play, the round's last frame is its next picture
node scripts/round-start.cjs --asleep            # as a player meets it: the game made on Play, so "ready" includes making it
node scripts/round-start.cjs                     # every Next Gen, AR and Board game: Play to the round, and its first frames
node scripts/round-start.cjs parcel-dash --now   # the old way, to compare: the round starts on the tap
node scripts/round-start.cjs --webgpu --jobs 3   # the WebGPU path, in software
```

`round-start.cjs` prints one line a game: how long it took to get ready, the frames drawn under the
cover (the longest of them is the building that used to land in the round), and the round's first
five frames beside its usual one. `HIDDEN n` means the round started with things still waiting for
their shaders, `LONG` that its first frames were more than 2.2 times the usual one, `(later n)` only
that something the game made mid-round was hidden for a moment while its shader built. With `--now`
the same games show what the loading screen saves: Parcel Dash's first frame is about 2 s in software
instead of a normal one.

## Pictures: proving a change doesn't change the look

- `look-compare.cjs` draws fixed, seeded scenes (Next Gen at every tier, Console) and fails on a
  visible difference. Save before the change, check after, on WebGL and with `--webgpu`.
  (Saving the "before" from a second git worktree whose `node_modules` is a link to the first one: the dev
  server won't serve the fonts through the link, so `fx-text` differs for that reason alone.)
  `PICK=recipes,wear` draws just those scenes (about 10 s; `beams` draws beams-sun, beams-lamp and motion-blur); `Q=dbg` (with `ALLWARN=1`) logs what the
  renderer holds (and how many textures are packed) every 3 s and says when the graphics queue stops
  answering; `Q=nopack` draws code-made textures uncompressed on WebGPU; `Q=hdr` turns on HDR output (as on an HDR
  phone screen; the saved pictures clip it to white). `PICK=gpu-hdr Q=hdr ... --webgpu` reads the canvas back as half
  floats and draws where the picture goes past white and how far, as the view had it before 11-23 and now; it fails
  past 2x the light or if nothing goes past white.
- Bloom and lens flare (`src/kit/bloom.js`): `PICK=bloom node scripts/look-compare.cjs save <dir>` (and with
  `--webgpu`) draws a white wall, a lamp, a big bright band and a flare at its strongest, each without and with
  the effect, and fails if the wall glows, the lamp does not, the band's glow reaches an eighth of the picture
  away, or a ghost is more than a faint blob. The line it prints has the numbers; the PR check runs both.
- Real liquids (`gs.fluid`): `PICK=gpu-fluid node scripts/look-compare.cjs save <dir> --webgpu` runs a dam
  break round a cup with a tap, a ball, a blast and a drain on the graphics chip, with the JavaScript
  version beside it, and fails if the two part by more than a hundredth of a cell or liquid is lost;
  without `--webgpu` it draws the JavaScript version. `npm run kit-test` has the liquid's rules.
  `PICK=gpu-grains` does the same for snow, sand and mud: a foot pressed into each and lifted, sand poured
  into a pile, the foot in above and the print it left below; it fails if snow or mud keep no print.
- Smoke and fire (`gs.gas`): `PICK=gpu-gas node scripts/look-compare.cjs save <dir> --webgpu` burns a fire and
  a smoke maker under a ball on the graphics chip with the JavaScript version beside it, given the same grid
  and the same steps, and fails if their cells part by more than a hundredth of the smoke or the answers
  copied back (where the fire is, how smoky the box is) are not the other's; then a closed room with ground,
  a wall, wind, a fan, a tube, a turning box, an explosion and a puff, held to the same rule. Without
  `--webgpu` it draws the JavaScript version. `npm run kit-test` has the gas's rules.
- GPU culling of `gs.props`: `PICK=gpu-cull-cpu,gpu-cull node scripts/look-compare.cjs save <dir> --webgpu`
  draws the same forest culled on the CPU and on the GPU (`Q=n=6000` sets the number of trees). The two
  pictures should match, and each line gives the CPU time per frame and the time spent building the lists.
  Occlusion culling on the chip: `node scripts/detail-test.cjs --page cull --webgpu [--shots dir]` walks along a
  wall with 2,500 posts behind it and a low sun from the side, each frame drawn with the hidden posts left out and
  drawn whole (the same picture, shadows of the hidden posts included), the counts read back from the chip,
  subgroups off and on, and a post carried out from behind the wall (about 40 s). `--page occlude --webgpu
  --q cull` runs the street with every `gs.props` kind picked on the chip.
- Known noise (2026-11-10): the test machine's software WebGPU (SwiftShader) sometimes hangs its queue,
  with no error, partway through a full `--webgpu` run (seen after the live bounce light scenes), and
  every scene after that shows the same frozen picture. If a run of CHANGED lines all differ by 30+,
  run the check again or `PICK` the scenes that failed.
- `gpu-games.cjs --shots dir` saves each game's first moments on both backends; games move a little
  by their own randomness, so it's a guide, not a test.
- `shots.cjs` / `shots3d.cjs` take screenshots at phone and fold sizes for looking at.
- `photoreal.cjs <dir> [pick=room,still,street,cars] [w=960] [h=720] --webgpu` draws scenes set up to match kinds of
  real photo (a room with a low sun through its window, a still life by a window, the test tour's Street and Cars) at
  ultra, to lay beside the photos and judge how photo-like the engine is. A look, not a check. `no=bounce,room` turns
  pieces off; `si=` and `ss=` are the still life's sun strength and shadow box.

## Habits that save time

What has gone wrong before in the test scripts and pages (ports, waiting, runs that share the machine, checks that
fail by chance) is in [engine-traps.md](engine-traps.md#tests-and-checks).

- Test the games you changed, not all of them; for engine changes, `node scripts/pick-games.mjs 3 --changed <files>`
  gives the few per style that use the most of `gs`, of the games your files reach.
- Run long checks in the background and read their log when they finish, rather than waiting on them.
- One check at a time when you are timing something; parallel checks slow each other down.
- The `--webgpu` pages of `detail-test.cjs`, `shader-hold.cjs` and `look-compare.cjs` are not in the PR check (software
  WebGPU is too slow for it): run the rows above that cover what you changed, and `shader-hold.cjs --webgpu` after
  anything that touches how shaders are built or what a renderer is made with.
- A test page that waits for something built in the background (a twin's shader, a relief) draws a frame a refresh
  (`await nextFrame()`) until a time limit, never from a timer for a count of turns. The browser holds a refresh back
  while the chip is behind; frames from a timer pile up ahead of the software chip (minutes of them with a frame's
  passes sent together, `src/kit/submit.js`), and what is built on the chip comes back after all of them.
- Known noise (2026-11-09): `gpu-games.cjs` can log WebGPU `struct OutputType {}` errors when it plays
  several games in one page. The WebGPU thread is fixing it; check whether a failure is that before
  chasing it.
- The cloud machine can't reach `api.game-scroll.com`; the failed requests in logs are expected.

# Working on the engine

For any change outside `src/games/`: a kit, `gs`, the app, a check. (Making or fixing a game:
[making-a-game.md](making-a-game.md).) Shared code ships inside the app, so it goes in its own PR, apart from games.

## Where things are

| What | Where |
| --- | --- |
| What games get (`gs`) and which parts load on first use | `src/gamescroll.js`, [3D loading groups and disk budgets](loading-groups.md), [streamed requirements](manifest-analysis.md) |
| The kits | `src/kit/`: one file a kit, or a family (`hd3d*.js` Next Gen view, `hd3d-gpu*.js` its WebGPU side, `city*.js`, `models/`) |
| How kits find each other | `src/kit/links.js` |
| Types of all of `gs` | `src/gamescroll.d.ts` |
| The app (feed, cards, settings, saves) | `src/main.js` and the other files in `src/` |
| Checks and tools | `scripts/` (kit tests: one file a kit in `scripts/kit-tests/`) |
| The studio: dev tools that show and measure what the engine makes (people's fit, torture sheets, clips, before/after, review) | `scripts/studio/`, `node scripts/studio.mjs`, [studio.md](studio.md) |
| Visual room editing and path previews | [Room editor](room-editor.md), `src/room-editor.js`, `scripts/lib/room-source.mjs` |
| Measuring WebGPU sky and cloud lighting | [Procedural clouds](procedural-clouds.md), `scripts/detail-test/cloud-cost.html` |
| The PR check, and which job runs for which file | `.github/workflows/game-pr-check.yml`, table in `scripts/check-changed.mjs` |
| A page for each kit; the long guide; testing | `docs/kits/`, `docs/maker-kit.md`, `docs/testing.md` |
| Phone and desktop shells, native plugins, the api | `android/`, `ios/`, `desktop/`, `plugins/`, `workers/` |

## Read a map, not the file

Some files are far too big to read whole (`npm run map -- --big` lists them: the types, `hd3d.js`, `hd3d-gpu.js`,
`city.js`, the maker kit, `docs/testing.md`). Ask for an outline, then read only the lines you need:

```bash
npm run map src/kit/hd3d.js              # classes, functions and big constants with their line ranges
npm run map src/kit/hd3d.js shadow       # everything named like "shadow", with what is inside it
npm run map docs/testing.md              # a Markdown file's headings
npm run kit hd                           # a kit's page: what to know, its types with line numbers, examples
node scripts/examples.mjs Physics.rope   # the shortest games using a part, its types, its place in the maker kit
```

## The loop

```bash
npm run kit-test -- --changed    # the kit test parts that reach what you changed (seconds); a name runs one: npm run kit-test city
npm run check-changed            # what the PR check's fast job would run for your changes, then the names of the slower jobs
npm run check-changed -- --only guards    # one of those slower jobs here, when your change is the kind it guards
CHANNEL=chrome node scripts/check.mjs solis-bay  # installed Chrome, up to two 3D checks at once
CHANNEL=chrome node scripts/perf-bench.cjs --tier 1 --warm 2 solis-bay  # after build:bundled
CHANNEL=chrome node scripts/vesperfall.cjs       # touch, travel and respawns
CHANNEL=chrome node scripts/long-shadow.cjs      # campaign continuation, failures and retries
```

A change to how people look or move goes through the studio's loop before Rob sees it: fit numbers, the torture sheet before and
after, clips for motion, a fresh-eyes review ([studio.md](studio.md#working-on-people-the-loop)).

All of the kit tests take about a minute (`npm run kit-test`), and a pass prints one line. Re-run only what failed
while you fix it. Which check fits which change: the table in [testing.md](testing.md) (`npm run map docs/testing.md`).
A change to a picture is proved with `scripts/look-compare.cjs` (same section), a change to speed with
`scripts/perf-bench.cjs`. Use the same browser, quality tier and warm-up for both runs.
`--tier auto` follows the device, `--tier 0` to `--tier 3` pin quality (default 3).
The bench times Play from card selection through startup, then measures the game using seeded gestures.
Use `scripts/first-touch.cjs` for Play to the first frame after input.

## Adding to `gs`

A new kit, method or option is done when all of these are:

1. The code in `src/kit/`, reached from `src/gamescroll.js` (or its chunk file; a part that loads on first use
   also goes in `GROUPS`, or `src/gs-3d-parts.js` for 3D, and in the lazy list of [making-a-game.md](making-a-game.md)).
2. Its types in `src/gamescroll.d.ts` (`npm run types-check`).
3. Its page: `node scripts/kit-guides.mjs --new <kit>` starts one, you write what to know in the top half, then
   `node scripts/kit-guides.mjs` remakes the rest and the index. The long form goes in `docs/maker-kit.md`.
4. A check: a part in `scripts/kit-tests/` (a new file is found by itself).
5. A new package: also in `src/licences.js` (`npm run licences`), same PR.
6. A new slower check in the PR workflow: also a row in `scripts/check-changed.mjs` (`--verify` fails until it has one).

## Rules for engine code

- **Use the best free library** for a job before writing our own, and keep it behind `gs`: games import only `gamescroll.js`.
- **Kits give answers, games decide.** A kit says what was hit, when, where to aim; the look, the UI and the rules
  stay each game's. No game's style inside a kit.
- **Everything is made in code.** No image, texture, model, font or sound files for games.
- **3D is built for WebGPU with a WebGL fallback.** three's standard materials and TSL nodes, no patching of shader
  text. A change to the 3D look is checked on both, with pictures.
- **Kits find each other** through `links.js`: a new kit that needs the wind, the world or the weather finds it,
  and what a game passes wins.
- **Phones first.** A feature has a cost on a low phone: measure it, and give it a tier or a way off.
- **Never weaken a check to get green.** Fix the cause, or show the failure is chance (how: the traps page).

## Traps

[engine-traps.md](engine-traps.md) lists what has gone wrong before, by part: WebGPU and three.js, reversed depth,
what is sent to the chip, Rapier, test pages and ports, checks that fail by chance. Read the part you are about
to touch before you start, and add what you find.

## First play in large 3D games

The Vite build runs `scripts/opening-cast.mjs` to generate compressed copies of the same
procedural meshes and paints the workers make. Vite emits the current set from
`node_modules/.vite/gs-cast`. A missing or unreadable piece falls back to the regular worker.
The three games share about 30 MiB of compressed files. Check the size before adding another cast.

`progressiveStart` opts into preparing the first simulation step and visible shaders while
texture workers finish. Use it with `warmVisibleFirst` on the view. `openingStyle` lets a
settled card start reusable city materials in slices. Test with a bundled production build,
a fresh browser profile and hardware acceleration. Time Play through the first draw after
a real input, check movement, and check that Deploy takes Long Shadow into the mission.

For a repeatable route see [Cold launch to the first touch response](testing.md#cold-launch-to-the-first-touch-response).
The app keeps the last 30 local play traces. Frame Lab shows the active attempt and can export them.
The timestamps share one clock and can overlap. A covered draw records work under the loading
screen. `ready` means input is enabled. `input`, `afterUpdate` and `afterInput` mark delivery
to the game, a following simulation step and a following draw. A handler accepting a touch
alone cannot prove that the game did something with it. Use the exercise and journey checks
for game state. The draw callback also precedes display on the physical screen.

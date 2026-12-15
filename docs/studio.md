# The studio: Game Scroll's dev tools

One home for the tools that show and measure what the engine makes, so a change is judged the same way every time and
before Rob sees it. Everything runs with one command, `node scripts/studio.mjs <tool>`, and lives in `scripts/studio/`. It started
with people (lifelike characters are where checks missed the most); each new tool goes in the same place, in the same
shape (below).

```bash
node scripts/studio.mjs                                   # the tools, one line each
node scripts/studio.mjs inspect echo-loop                 # inspect a card, record and check a run
node scripts/studio.mjs leads                             # check the three leads for clothing intersections in five poses
node scripts/studio.mjs leads --sheet                     # render Mako, Nadia and Wren in four views on WebGL
node scripts/studio.mjs fit                               # people's clothes, hands and things held, measured (node, ~30 s)
node scripts/studio.mjs people --quick                 # the people torture sheet: 3 people x 13 views (WebGPU, ~4 min here)
node scripts/studio.mjs people --flaws                 # each flaw fit finds, drawn and ringed
node scripts/studio.mjs clip stop,walkaway street=37      # people moving, as GIF + MP4
node scripts/studio.mjs compare people street=33 cams=seat,hem   # main against your change, one over the other
node scripts/studio.mjs review <sheet.png> [clips...]     # the brief for a fresh-eyes reviewer
node scripts/studio.mjs scene hall modes=none,traced     # an engine test scene filmed, its modes side by side
node scripts/studio.mjs game sling-smash --webgpu        # a game played with seeded taps, filmed, with its numbers
node scripts/studio.mjs compare scene square              # main against your change, for scenes and games too
node scripts/studio.mjs trace                             # the ray tracer's level kept up to date in a city drive (node, 20 s)
node scripts/studio.mjs trace --warps                     # its bounce rays walked as a chip's groups of 32 or 64 walk them, side by side against sorted
```

Output goes to `scripts/studio/out/` (never committed) unless `--out <dir>` says otherwise. Each tool's options are at
the top of its file.

## Inspect a game and keep a failing case

Run `node scripts/studio.mjs inspect echo-loop` or press F4 while playing in `npm run dev`.
The inspector opens on the current card. P pauses, period steps exactly one tick, and the bracket
keys change speed. A game without a fixed clock steps by 1/60 s. The panel links to Frame Lab,
the debug overlay, hitboxes and Echo Loop's [room editor](room-editor.md). Fold it to reach the
game on a narrow screen. Close with F4.

**Record run** starts a separate game at its design resolution with a seed and a blank player.
Tap, step and inspect the scene. Change a knob and step again. **Replay** checks each tick with
the changes you made at that point. **Try edits** applies your new values from the start and shows
the first difference. **Export** downloads the original timeline including edits made before its
last tick. If a check differs, **Export failure** keeps just the prefix through the first difference,
the edits under test and the original expectation. It reproduces the same failure from one file.
While recording, Tab reaches only the recording controls. Enter on a section heading
opens or closes it without recording a game input. The inspector reads the recording's
clock and [silent mixer](animation-cues.md#temporary-game-mix). **Exit run** or Escape
discards the test player and returns focus to **Record run**. F4 closes the inspector.
The live game uses your usual saves, so switch to Record run before trying a move you
want to discard.

```bash
node scripts/replay.mjs --in echo-loop-1-7.json
node scripts/replay.mjs --in echo-loop-1-7.json --set Feel.speed=90
```

The [replay guide](replay.md) covers the MCP tool `replay_case`, compatible builds and the
numeric fields to check. The recording omits the inspector's free-form text, contact data and
worker details. Games that require sensors or location can be inspected live.

**Input owners** lists the card's active pointers, key sources and named actions. **Body contacts**
samples up to 96 moving bodies and 32 contacts per world. **Actor decisions** shows the paths and
queues reported by actor budgets. **Worker jobs** covers the app's shared worker pools, including
other cards. Test with `node scripts/inspector.cjs --dev` or a bundled build.

## Working on people: the loop

A change to how people look or move (`src/kit/models/human*.js`, `poses.js`, `carried.js`, `follow.js`, the cloth and
hair in `hd3d-gpu.js`, `city-life.js`) is not done until it has been through this:

1. **Fit first** (seconds): `node scripts/studio.mjs fit` before and after. `node scripts/studio.mjs compare fit` says which flaws went and
   which came. `node scripts/studio.mjs fit --budget` is the ratchet the kit test runs: nothing may get worse than
   `scripts/studio/fit-budget.json`; when a fix makes numbers better, `--budget --update` and commit the file.
2. **The torture sheet** of the people your change reaches: `node scripts/studio.mjs compare people street=... cams=...` for a
   quick before/after of the views that matter, then `node scripts/studio.mjs people` (all 8, ~12 min here, or on GitHub: below)
   before you open the PR. Look at every cell, not only the one you changed: the seat, the back hem from below, the
   hand in the pocket, the tote by the thigh and the hair's ends are where flaws hid for weeks.
3. **Clips** for anything that moves: `node scripts/studio.mjs clip <preset>`; stills cannot show a sway, a pop or a slide.
4. **Fresh eyes**: `node scripts/studio.mjs review <sheet> <clips>` writes a brief; give it, with the pictures and nothing else, to
   a new subagent (the Agent tool) and fix what it finds. Don't tell the reviewer what you changed or hoped for.
5. **Show Rob** the before/after board and a clip, with what the reviewer found and what you fixed. Add anything he catches
   that the tools missed to "What Rob has caught" below, and if a check could have caught it, add the check.

## Working on 3D scenes and games

- **A change to how the engine draws** (a detail system, light, shadow, material, sky, the city): `compare scene <the scene
  that shows it>` films it on main and here side by side; `scene <key> modes=off,on` shows what the system is worth. The
  pixel-exact proof that nothing else moved is still `look-compare.cjs` (docs/testing.md, "Pictures").
- **A change to a game** (or a kit a game uses): `game <id>` films a round with its numbers; `compare game <id>` plays the same
  taps on main and here. `npm run watch <id> knob*1.2` stays the quick way to try a knob.
- Give the films to a fresh reviewer the same way (`review`), and show Rob a film, not only stills.

One thread owns the shared person body at a time (the coordinator says which); others build on its merged PRs.

## The tools

| Tool | What it does | Where |
| --- | --- | --- |
| `fit` | Builds each person of the cast in node (no browser: ~4 s a plain face), poses them in 13 scenes (standing, walking, sitting, crouching, hands in pockets, a phone, a cup, a tote, a shopping bag, arms crossed) on the CPU as the chip would, and measures the drawn mesh: patches of one garment showing through another, inner clothes poking out of outer ones in a pose, things held off the hand or through the body, a pocket hand lying on the cloth, hems standing out over what is under them | `scripts/studio/fit.mjs` |
| `people` | Draws people by a fixed plan: the torture sheet (the cast in rows, 13 views in columns: front, back, side, seat, back hem from below, waist from the side, seat sitting, hand in pocket, tote in hand, cup in hand, hair's ends, face, bust in sun), or `--flaws` (fit's findings, ringed), with `--refs <dir>` real photos over the columns | `scripts/studio/people.mjs` |
| `clip` | Films a person moving as games move them: walk away, walk by, stop, turn, tote, pocket, sit, alive (breath, fidgets, blinks), eyes | `scripts/studio/clip.mjs` |
| `compare` | Runs `people`, `clip`, `fit`, `scene`, `game` or `trace` on a base (default `origin/main`) and here with the same arguments; the base is a git worktree in the temp folder with today's studio tools copied in | `scripts/studio/compare.mjs` |
| `review` | Writes the brief for a reviewer who has not seen the work | `scripts/studio/review.mjs` |
| `scene` | Flies one of the engine test scenes (`src/detail-scenes.js`: valley, forest, town, square, hall, street, night, opencity...) along its own path and films it as GIF + MP4 (or stills at given seconds), in one mode or several side by side (what a detail system is worth: `modes=off,on`). About 2 s a frame on software WebGPU | `scripts/studio/scene.mjs` |
| `trace` | Drives through a city that builds the chunks ahead and lets go of the ones behind, with traffic and parked cars pushed out, and keeps the ray tracer's level (`hd3d-gpu-trace.js`) up to date as a page would, in node: how long its blocks took to make, what went to the graphics chip (as three sends it), how long a new chunk was missing from reflections, the tracer's own time a frame. `compare trace` for main against here | `scripts/studio/trace.mjs` |
| `game` | Plays a game in the app at phone size with seeded taps and films it in real time (Playwright's video, cropped to the card) as GIF + MP4, with score over time, rounds and frame times. `--webgpu` for the Next Gen look | `scripts/studio/game.mjs` |

Under them:

- **The stage** (`scripts/studio/stage/index.html`): the one page that draws people for every tool, from a plan (a cast,
  then shots: a person, a pose, a gesture, things in the hands, a camera, a light, one frame or a clip). Cameras are named
  for places on the body (`seat`, `hem`, `hemside`, `pocketL`, `carryR`, `hairends`...) or aimed at a point with a ring on it.
  A new view for everyone is one line in its `CAMS`.
- **`lib/page.mjs`**: a dev server on a free port with its own optimiser cache, Chromium on WebGL or WebGPU, the page's errors,
  its `window.result`. Two studio runs at once no longer meet (two vite servers sharing `node_modules/.vite` had hung).
- **`lib/stage.mjs`**: runs a plan, saves the sheet, turns clips into GIF and MP4 (ffmpeg; without it, the frames as PNGs);
  `stack()` lays clips side by side.
- **`lib/board.mjs`**: lays pictures out on one board with labels (before/after, references over a sheet, review packs).
- **`lib/no-canvas.mjs`**: lets kits that paint their pictures run in node (the paint is thrown away), so geometry can be
  measured without a browser.
- `human({ slotsOut: true })` keeps each point's garment by name on `person.userData.slots` for the fit checks.

## On GitHub

Long runs go on GitHub from a pushed branch (Rob's rule). The **Studio** workflow (`.github/workflows/studio.yml`, run by
hand: Actions › Studio › Run workflow, or `gh api repos/robthewizzuk/game-scroll/actions/workflows/studio.yml/dispatches -f ref=<branch> -f inputs[args]="people"`)
runs any studio command on a branch and keeps what it made as the run's artifact (`studio-out`) for 14 days.

## Adding a tool

A tool is one file `scripts/studio/<name>.mjs` that runs on its own (`node scripts/studio/<name>.mjs ...`) and exports what
other tools may reuse. It says what it does and its options in its top comment, writes to `scripts/studio/out/<name>/` unless
`--out` is given, and gets a line in `TOOLS` in `scripts/studio.mjs` and in the table above. Pictures come from the stage (a
plan) or a page opened with `lib/page.mjs`, never a new copy of the browser start-up. A check worth running on every PR goes
in `scripts/kit-tests/` as well, small and fast, like `studio-fit.mjs`.

## Reading fit's numbers

- *X showing through Y at Z, a patch N cm across standing*: a piece of garment X cut off from the rest of it and bordered all
  round by Y, as the sculpt made it (jeans through a T-shirt at the seat). Real, whatever the pose.
- *X through Y at Z, N points, up to M mm*: in that scene, points of X that Y covered when standing have come out through Y.
- *the tote is N cm off the right hand*: the nearest point of the thing to the hand's skin. A held thing touches the hand.
- *the tote and the body go N mm into each other at the thigh*: either way round (the bag into the leg, or the leg into the bag).
- *the left hand is only N% in its pocket*: the share of the hand's points under the cloth of the legs.
- *the jacket's hem stands N cm off the body at the back*: how far the garment just above where it ends stands out past the
  surface just below. A bomber's rib hem blouses out by design; a leather jacket's back should not.
- It cannot see what the chip adds after posing (WebGPU cloth creases, hair strands) or colour and light: that is what the
  sheet is for. Plain faces (`look: 'clean'`) are used for speed; the clothes are the same (`--real` for real faces).

## What Rob has caught

What Rob saw at a glance that the work's own checks had missed. Look for each of these first, in every sheet; when he
catches something new, add it here (the review brief reads this list).

- A tote floating off the hand and lying across the thigh; a hand meant to be in a pocket lying on top of the jeans (11-30).
- Jeans poking through a top at the seat; a jacket's back hem sticking out like a ledge (11-30).
- A dark line where long hair thins into its strands; long hair ending in a lighter band (11-30).
- Bodies stiff: arms held out, fingers spread, everyone standing the same way (11-30).
- People that read as mannequins: even skin, faces older or plastic, eyes painted on (11-30, 12-01).
- Faces judged only against our own earlier renders looked "better" each round while staying wrong: always compare with a
  real scan or photo in the same sheet (11-13).
- Beards that read as a solid block or a felt mask (11-13).
- Every street person with blue eyes (a seeded colour read from the wrong place) (12-01).

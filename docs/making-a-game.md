# Making a game: the file, the styles, the checks

What an AI tool (or a person) needs before writing a game, after the steps and rules in [AGENTS.md](../AGENTS.md).
The human guide is [CONTRIBUTING.md](../CONTRIBUTING.md); each part of `gs` has a short page in
[docs/kits/](kits/README.md) (the long reference is [maker-kit.md](maker-kit.md)).

## A game file

```js
import gs from '../gamescroll.js';
const { sounds } = gs.sound, { haptic } = gs.device, { Feel } = gs.effects, { clamp, rnd } = gs.util;

const W = 360, H = 640;

function make(api) {
  const feel = new Feel();
  let things, score, t;
  return {
    reset() { things = []; score = 0; t = 0; feel.clear(); },   // ALL round state here
    update(dt) {                                               // dt in seconds
      feel.update(dt); if (feel.frozen) return;
      t += dt;
      // ...move things, spawn, check for game over: api.over()
    },
    draw(c) {                                                  // draw the whole frame, W x H units
      c.fillStyle = '#123'; c.fillRect(0, 0, W, H);
      feel.begin(c); /* the world */ feel.end(c, W, H);
      // HUD
    },
    down(x, y, id) { /* already in game units */ score++; api.score(score); feel.coin(x, y); },
    move(x, y, pressed, id) {},
    up(x, y, id) {},
    key(k, isDown) {},                                         // optional: desktop keys and controllers
    // with tick: 60 in the definition, update(dt) gets exactly 1/60 and draw(c, alpha) how far between ticks
  };
}

export default {
  id: 'my-game',                  // = the file name
  title: 'My Game',
  tag: 'Casual · Reflex',         // '<Style> · <Genre>'
  retro: false,                   // style fields: see "Styles" below
  w: W, h: H,
  goal: 30,
  hint: 'Tap the ... before they ... Miss three and it is over.',
  creator: 'Your Name',
  make,
};
```

`api`: `score(n)`, `over()`, `win()`, `has(itemId)`, `away()` (seconds since it last ran), `scoreArea()` (where the app's score badge sits: keep HUDs out of it), `save(data)` / `load(fallback)` / `clearSave()`
(8 KB JSON, follows the player to a new phone; changing its shape? add `save: { version, migrate(data, from) }` to the definition), `saveLocal(data)` / `loadLocal(fallback)` / `clearLocal()` (512 KB JSON that stays on this phone,
for a built world or recorded runs; call `loadLocal` in `make()` or `reset()`), `ahead(id)` (where a finger is heading by the next frame, or null), `location()` / `watchLocation(cb)` (needs `location: 'coarse'` or `'precise'` in the
definition).
Optional definition fields: `tick: 60` (fixed tick), `music: 'chase'` (a soundtrack in one line: the app plays an original tune under each round that follows the action; a whole song with verses, choruses and a bridge; moods `happy`, `calm`, `tense`, `spooky`, `heroic`, `sad`, `silly`, `chase`, `puzzle`, `dreamy`, `groovy`, `epic`, `mystery`; `{ mood, style: 'bossa' }` picks the genre),
`touch: 'fine'` (`move()` gets every reading of the finger, several a frame: drawing and tracing games), `lcd: true` (pixel styles: an old handheld screen's grid and ghosting), `maxW` / `maxH` (fluid size), `reward`, `shop`.
Optional game methods: `snapshot()` / `restore(data)` (keep a round across hot reload), `fx(dt)` (effects behind the game-over screen), `resize(w, h)`
(fluid games with `maxW`, `maxH`), `debug(c)`, `pause()`, `resume()`.
Next Gen, AR and Board: on a phone a 3D game is locked at 60 frames a second; `fps: 30` in the definition locks a heavy
one at 30 instead, and a game the phone can't hold at 60 is stepped down to 30 by itself and stays there (low phones
always play 3D at 30). Call `view.cut()` after a camera jump.

The app draws the start and game-over screens and the score. The game only draws play.
On a Next Gen, AR or Board game, the card in the feed is only a picture (the game's last round on this phone, or a
cover): its `make()` runs after Play. Play shows a loading screen: the app makes the game, runs `reset()`, draws the
round's first frames and runs its first `update()` under it, and starts the round once the shaders for all of that are
built. So make what a round needs in `make()`, `reset()` or its first `update()`, not a few frames in.

## Styles

| Style | Fields | Tag | Size | Use |
| --- | --- | --- | --- | --- |
| Phone (Casual) | `retro: false` | `Casual ·` | 360 × 640 | any colours, smooth |
| Dot matrix (Pocket) | `retro: true, pal: 'moss'` | `Pocket ·` | 160 × 160 | exactly 4 shades: `gs.palettes.PAL[pal]` |
| Color (Pocket) | `retro: true, era: 'color', pal: 'lemon'` | `Color ·` | 160 × 160..192 | `gs.palettes.C16` |
| Advance (Pocket) | `retro: true, era: 'advance', pal: 'grape'` | `Advance ·` | 176 × 176 | rich pixel colours, sprites |
| Classic Console (3D) | `retro: true, era: 'console', pal: 'grape'` | `Console ·` | 192 × 160 | `gs.toon` cel-shaded 3D |
| Next Gen (HD 3D) | `retro: true, era: 'nextgen', pal: 'grape'` | `Next Gen ·` | 300 × 300 | `gs.hd` PBR, shadows, bloom |
| AR · 3D | `retro: true, era: 'ar', pal: 'grape'` | `AR ·` | 300 × 460 | `gs.ar` camera + gyro |
| Board (3D + AR) | `retro: true, era: 'board', pal: 'grape'` | `Board ·` | 300 × 460 | `gs.tabletop`: a board on a table in 3D, or on your floor in AR |

Pixel styles (Pocket, Color, Advance): use `new Feel({ pixel: true })`, whole-pixel positions and
`gs.pixel` for text and sprites. 3D: copy the matching template; docs are `docs/console-3d.md`,
`docs/nextgen-3d.md`, `docs/ar-3d.md`, `docs/board-games.md`.

## What's on `gs` (use it rather than writing your own)

[docs/kits/README.md](kits/README.md) has one line for each part of `gs`, and each part has a short guide: what it
is, what to know, its types, the maker kit's examples and the shortest real games that use it. Read the index, then
the pages of the parts you use (`npm run kit <name>` prints one as it is now; `node scripts/examples.mjs <name>` finds
every game using a part).

**Kits find each other.** What a game makes in `make()` and `reset()` finds the rest of what it made, with nothing passed: one `Wind` blows the grass, trees, rain, `Cloth`, smoke, particles and the `Sea`'s swell; `Weather` rains on every `Water`; a `World3D` is found by `Explosives`, `Shots` (`shots.update(dt)`), `Cloth`, `Structure`, `Reactions`, `Foley`, `Ears`, `CameraRig`, `Kart`, `Plane`, `Boat`, `Hover`, `Grapple`, `shatter`/`slice` and `Regions` (a 2D `Physics` by `Car`, `Soft`, `Liquid` and the movers; a 3D `Soft` finds the `World3D`); a `TileMap`, `NavGrid`, `Noises` and `CoverMap` are found by movers, `Senses`, hunting agents and `Squad`; a 3D blast is felt by structures, smoke, liquid, water made with `ripples`, people who react and soft ground; `Foley` finds the ears, world, marks, weather and land. What you pass wins, `false` is none (`wind: false`), `link: false` keeps a kit to itself. Links are things the world does; who is hurt and what scores stay the game's (`docs/maker-kit.md`, "Kits that find each other").

**Lazy parts** (physics, physics3d, nav3d, fx3d, vision, Tone, `sound.instrument`, `api.loadLocal`, `tabletop.Chess`, `Table.dice()`, `story.Story`, `look2d.Screen`, `look2d.Batch`, `words.Words`, `trivia.Quiz`, `ui.UI`, `juice.Timeline`, `hear.Sounds`, `doodle.Doodle`, `fonts.use`): create them in `make()` or `reset()`, never
later. The app shows "Loading…" and remakes the game once the library is in.
A big 3D game is also made a little each frame under its loading screen after Play (the kit's builders stop the pass, each pass on a fresh copy of the game's file, and heavy number work goes to background workers), so `make()` and `reset()` may run several times
before the first round: build the world there, and keep once-only things (a save, a sound) out of them.
The 3D parts (`toon`, `hd`, `ar`, `bricks`, `physics3d`, `fx3d`, `camera`, `nav3d`, `characters`, `level3d`, `sky`, `poses`, `destruction`, `props`, `outdoors`, `city`, `models`, `voxels`, `fluid`, `gas`, `tabletop`, `regions`, `dungeon`, `mounts`, `THREE`)
and `ai`, plus the action kits (`combat`, `tactics`, `climb`, `missions`, `cutscene`, `prompts`, `stealth`, `gadgets`, `campaign`, `arena`, `magic`, `companions`) and play kits (`craft`, `soft`, `cards`, `dice`, `words`, `trivia`, `ui`) and smarts (`hear`, `doodle`, `phoneai`) and looks (`sketch`, `icons`), also load on first use, so the app opens fast. The app loads the ones a game uses before it
runs, so read them as usual (`const { HDView } = gs.hd` at the top of the file is fine).

**Sensors are worked out for you.** The build reads which camera, mic and motion parts a game uses and
the card says so before Play (and iPhones ask for motion access on the Play tap). Don't add a field.

**Types:** `src/gamescroll.d.ts` describes all of `gs` and the game definition, so editors autocomplete.
Add `/** @type {import('../gamescroll.js').GameDef} */` above `export default` to check the definition.

## The checks

For a quick edit, run `node scripts/check.mjs <id> --quick`. If Chrome is installed, try
`CHANNEL=chrome node scripts/check.mjs <id>` for the full 3D pass on the local GPU.
This runs two browser checks at a time and leaves the speed test until the end.
`CHANNEL=chrome npm run watch <id>` uses the same browser. Without `CHANNEL` the usual
Playwright checks still run. Compare timings from the same browser and graphics backend.

Check it, and fix whatever fails: `node scripts/check.mjs <id>` runs all of the checks below in about
30 s and prints one report: each problem with the line in your file (a crash while playing is traced
back to your source line), the code on it and what to do (`--quick`: only the code checks, 2 s; `--no-speed`: without
the speed report; `--json` for tools). The checks one by one:
```bash
node scripts/game-lint.mjs <id>          # forbidden code (network, storage, eval...); also kit hints (advice, not failures),
                                         # such as letters the 3×5 pixel font hasn't got
node scripts/game-types.mjs <id>         # gs used the way its types describe (no kit, method, option or field that doesn't exist)
node scripts/unique.mjs <id>             # the three nearest games and why; a near-copy fails, a near-twin is a warning to act on
npm run games                             # builds streamed files; fails on bad imports or a missing gs part
npm run build:bundled && node scripts/smoke.cjs <id>   # plays it with random input; fails on any error
node scripts/stream-smoke.mjs <id>        # plays it streamed, the way the store apps run it
node scripts/fold.cjs <id>                # survives folding / unfolding the screen
```
For Console, Next Gen and Board games also run `node scripts/sweep.cjs <id>`. `node scripts/playtest.cjs <id>`
has a bot try to reach the goal (warnings only). `node scripts/lazy-check.cjs <id>` plays the lazy tricks (doing
nothing, holding the middle, mashing one spot, circles, swiping back and forth): one that wins fails. `npm run speed <id>` (`node scripts/budget.cjs <id>`) is the speed
report, last in the check: frame time on a slowed CPU against the budget (over it fails, here and in the PR check), the
slowest lines in your file, garbage made a second and whose it is (your own lines, or the engine inside your calls), memory growth, and for 3D games draw calls, triangles and
shaders built mid-play against low, mid and top phones, each with what to do. Making a game run well on phones is
the maker's job: fix its warnings too. A frame lab recording from a phone (its Report file or Copy text) gets the
same advice: `node scripts/budget.cjs --lab <file>`.
Which check fits which change, and how to keep testing fast (`--jobs`, software 3D): [docs/testing.md](testing.md).

## Common mistakes

- Wiring the kits to each other by hand (the same `wind`, `world` or `weather` passed to each): made in `make()` or `reset()`, they find each other. Pass one only to choose a different one, or `false` for none.
- Making the kits decide the look: kits give answers (hits, timings, where to aim or look); your game draws and sets the rules.

- Round state set in `make()` instead of `reset()`, so "Play again" doesn't start clean.
- A round that starts moving (or scoring) before the player touches it: wait with `gs.rounds.Ready`.
- A HUD drawn under the app's score badge (top centre): keep it out of `api.scoreArea()`.
- Using `Date.now()` or `setTimeout` for game timing: use `dt` and `gs.math.Timers` (they pause with the game).
- Starting music in `reset()` (it also runs while the card waits in the feed): start it in `update()`, or put `music: '<mood>'` in the definition and the app plays and stops it.
- Timing with `performance.now()` in `update()`, or a hand-made fixed step: use `dt`, and `tick: 60` in the definition for the same game on every phone.
- Particles, screen shake, a thumbstick or "wait for the first tap" written by hand: `Feel`, `gs.controls.Stick` and `gs.rounds.Ready` do them (`game-lint` hints at these).
- Drawing in screen pixels: always draw in `w` × `h` game units; input is already converted.
- Forgetting a touch fallback for tilt, mic, voice, camera, face or motion.
- Pocket games with more than 4 shades, or smooth (non-integer) positions in pixel styles.
- A `goal` nobody can reach, or a game that scores with no input.

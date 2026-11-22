# Game Scroll: instructions for AI coding tools

Game Scroll is a phone app where you scroll a feed of quick mini games, like a short-video feed
but every card is playable. Each game is **one file in `src/games/`**. These instructions are for
AI tools (Claude Code, Codex, Gemini CLI, Copilot, Cursor...) helping someone make or fix a game.
The human-facing guide is [CONTRIBUTING.md](CONTRIBUTING.md); each part of `gs` has a short page in
[docs/kits/](docs/kits/README.md) (the long reference is [docs/maker-kit.md](docs/maker-kit.md)).

Two kinds of work, each with one page to read before you start:

- **Making or fixing a game** (a file in `src/games/`): the steps and rules below, then
  [docs/making-a-game.md](docs/making-a-game.md): a game file and `api`, the styles, the parts of `gs` that load on
  first use, the checks one by one and the common mistakes.
- **Anything else** (a kit in `src/kit/`, `gs`, the app, a check): [docs/engine-work.md](docs/engine-work.md): where
  things are, how to read a big file by its map, the quick test loop, what a new part of `gs` needs, the engine's rules.

## Making a game: the steps

1. Pick an idea that plays differently from the games already in `src/games/` (look at their
   `title`, `tag` and `hint`) and from `docs/game-ideas.md`. A new mechanic, not a reskin.
2. Start from a template: `npm run new <id> --style <phone|pocket|color|advance|console|nextgen|ar|board>`.
   It writes `src/games/<id>.js`, a small working game. Then change it into the new game.
3. Write the game (rules below). Use `gs` for everything shared. Keep the numbers that set how it feels in the
   template's knobs block (`gs.tweak('Feel', { ... })`): a change asked for in words ("slower", "floatier")
   is then one number, and [docs/feel-words.md](docs/feel-words.md) says which. Before using a part of `gs`, read its
   page in [docs/kits/](docs/kits/README.md) (`npm run kit physics`). To see how a part is used in a real game,
   `node scripts/examples.mjs <name>` (`rope`, `Physics.rope`, `Feel.coin`, `gs.physics`): the shortest games
   that use it with the lines, plus its declaration in `src/gamescroll.d.ts` and its place in `docs/maker-kit.md`.
4. Check it, and fix whatever fails: `node scripts/check.mjs <id>` runs every check (about 30 s for a 2D game, longer
   for 3D) and prints one report: each problem with the line in your file, the code on it and what to do (`--quick`:
   only the code checks, 2 s). The speed report comes last: making a game run well on phones is the maker's job, so
   fix its warnings too. The checks one by one, and the extra ones for 3D games: [docs/making-a-game.md](docs/making-a-game.md#the-checks).
5. Look at it, and at each change asked for: `npm run watch <id>` plays it with taps and saves a strip of frames with
   the score over time, rounds and frame times; `npm run watch <id> gravity*0.8` plays before and after a knob change
   from the same start (the file is not changed). The Game Scroll MCP server (`scripts/mcp.mjs`, set up by `.mcp.json`)
   gives AI tools all of these as tools: [docs/ai-makers.md](docs/ai-makers.md#the-game-scroll-mcp-server).
6. Only change files in `src/games/` (and optionally tick the idea in `docs/game-ideas.md`). Shared
   code (`src/kit/`, `src/gamescroll.js`, `src/main.js`...) ships inside the app: change it only when
   asked to, in a separate PR.
7. **Adding a dependency** (a package in `package.json` `dependencies`, only for shared code): add it
   to `src/licences.js` in the same PR so it shows under Settings › Licence › Open-source parts.
   `npm run licences` checks this, and the PR check fails until it's listed.

## The rules (a game that breaks one won't be merged)

- **Original.** Genres and mechanics are fine; recreating a specific existing game (its name,
  characters, art, music, levels or look, even renamed) is not. Invent names and characters.
- **One file, drawn in code.** No image, font, sound or data files. Draw on the canvas; make sounds
  with `gs.sound`.
- **Only `gs`.** The one import is `import gs from '../gamescroll.js'`. No other imports, no
  `fetch`, `XMLHttpRequest`, `WebSocket`, `localStorage`, `indexedDB`, `eval`, `new Function`,
  `import()`, `window.open`, Capacitor or `navigator.geolocation`. Save with `api.save()`, find the
  player with `api.location()`.
- **Touch first.** Fully playable with touch alone. Sensors (tilt, mic, camera, face, motion moves)
  need a touch fallback.
- **Quick.** One sentence of hint explains it; a round lasts about 20 seconds to 3 minutes (a Board game
  may run longer, and then saves after every turn with `api.save()` so it can be picked up again).
- **Family friendly.** Cartoon action is fine; no gore, hate, real-money gambling.
- `goal` is required: the score that counts as a win (a decent player reaches it in about a minute).

## A game in short

- `src/games/<id>.js` has `export default { id, title, tag, retro, w, h, goal, hint, creator, make }`; `make(api)`
  returns `{ reset, update(dt), draw(c), down, move, up, key? }`. All round state goes in `reset()`. The app draws
  the start and game-over screens and the score; the game draws only play, in `w` × `h` game units.
- Take what you need from `gs` at the top: `const { Feel } = gs.effects, { clamp, rnd } = gs.util;`. Use the kit
  rather than writing your own particles, shake, thumbstick, physics or "wait for the first tap" (`gs.rounds.Ready`).
- Time comes from `dt` (and `gs.math.Timers`), never `Date.now()`, `performance.now()` or `setTimeout`.
- Parts that load on first use (physics, 3D, vision, `Tone`...) are made in `make()` or `reset()`, never later.
- The full file, every `api` call, the eight styles and the common mistakes: [docs/making-a-game.md](docs/making-a-game.md).

## What's on `gs` (use it rather than writing your own)

One line for each part is in [docs/kits/README.md](docs/kits/README.md), and each part has a short guide there: read
the index, then the pages of the parts you use (`npm run kit <name>` prints one; `node scripts/examples.mjs <name>`
finds every game using a part). The parts:

<!-- kit names: made by node scripts/kit-guides.mjs from the docs/kits pages -->
`sound`, `device`, `util`, `math`, `palettes`, `juice`, `effects`, `controls`, `pad`, `moves`, `pixel`, `gfx`,
`physics`, `vision`, `geo`, `real`, `fonts`, `things`, `rounds`, `pacing`, `aim`, `senses`, `prefs`, `tick`, `solve`,
`camera2d`, `tiles`, `movers`, `anim`, `story`, `replay`, `look2d`, `tweak`, `brains`, `board`, `battle`, `stats`,
`rpg`, `gen`, `drag`, `idle`, `history`, `items`, `town`, `adventure`, `hex`, `rts`, `fight`, `bullets`, `sand`,
`flow`, `art`, `sports`, `party`, `rhythm`, `strokes`, `vehicles`, `paths`, `bones`, `level3d`, `sky`, `combat`,
`tactics`, `climb`, `missions`, `cutscene`, `prompts`, `stealth`, `gadgets`, `campaign`, `arena`, `magic`,
`monsters`, `companions`, `poses`, `destruction`, `props`, `outdoors`, `city`, `models`, `voxels`, `fluid`, `gas`,
`regions`, `dungeon`, `mounts`, `craft`, `soft`, `cards`, `dice`, `words`, `trivia`, `ui`, `hear`, `doodle`,
`phoneai`, `sketch`, `icons`, `toon`, `hd`, `ar`, `bricks`, `physics3d`, `fx3d`, `tabletop`, `camera`, `nav3d`,
`characters`, `ai`
<!-- end of kit names -->

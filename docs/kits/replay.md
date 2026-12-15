# gs.replay

Ghosts to race, and whole rounds recorded and played back.

`gs.replay`: `Ghost` (record a run, `pack()` for `api.save`, race it), `Recorder` / `Replayer` (whole rounds).

Call `rec.event('down', x, y, id)` on input, then `rec.frame(dt)` once per update. A
`new Replayer(rec.compact())` replays presses, moves, releases, cancellations and keys
without storing empty input lists. Existing `rec.data` runs and custom callbacks still work.
Keep gameplay randomness on `rec.rng` and use a separate generator for decorations.

To compare two runs of one game, see [Reproduce a play](../replay.md). The maker tools
can check selected numbers from `inspect()` and show the first different tick.

<!-- made below: node scripts/kit-guides.mjs remakes everything under this line from src/gamescroll.d.ts, docs/maker-kit.md and src/games; edit those, or the part above -->

## What's in it

From `src/gamescroll.d.ts` (`ReplayPart`), where every option and field is described.

- `Ghost: typeof Ghost`
  - `constructor(o?: { every?: number })`
  - `time: number`
  - `readonly length: number`
  - `record(dt: number, ...values: number[]): this`
  - `at(t: number): { x: number; y: number; v: number[]; done: boolean } | null`
  - `pack(maxBytes?: number, precision?: number): string` A short string for api.save().
  - `static unpack(s: string): Ghost`
- `Recorder: new (o?: { seed?: number; max?: number }) => { seed: number; rng: Rng; readonly time: number; readonly data: { seed: number; frames: Loose[] }; compact(): Re…`
- `Replayer: new (data: { seed: number; frames: Loose[] } | ReplayTimeline) => { rng: Rng; readonly done: boolean; step(game: Partial<Game>): number }`

## From the maker kit

From [Animation, dialogue and replays](../maker-kit.md#animation-dialogue-and-replays):

`gs.replay.Ghost` records a few numbers over time (`record(dt, x, y, angle)`), plays them back
smoothly (`at(t)`) and packs to about 1 KB (`pack()`, `Ghost.unpack()`) to keep with `api.save()`:
race your best run. `Recorder` / `Replayer` replay a whole round exactly, if the game takes its
random numbers from `rec.rng`.

## In real games

1 game uses it (`node scripts/examples.mjs gs.replay` lists them). The shortest:

`src/games/echo-loop.js` (Echo Loop, Advance · Time loop, 288 lines):

```js
const { Feel } = gs.effects, { Ready } = gs.rounds, { text, sprite } = gs.pixel, { sounds, sfx } = gs.sound;
const { haptic } = gs.device, { TileMap } = gs.tiles, { Ghost } = gs.replay, { clamp } = gs.util, { mix } = gs.tick;
// …
    p = { x: start.x, y: start.y, w: 10, h: 10, was: [start.x, start.y], face: 1, step: 0, safe: [start.x, start.y] };
    goal = null; rec = new Ghost({ every: 1 / 30 }); loopT = 0; pressed = ''; wpKey = ''; wpCache = null; goalReach = true;
// …
  function endLoop() {
    rec.record(0, p.x, p.y);
// …
      }
      rec.record(dt, p.x, p.y);
```

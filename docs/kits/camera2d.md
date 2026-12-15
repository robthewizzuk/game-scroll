# gs.camera2d

A 2D camera: follow with a dead zone, look-ahead, zoom, level bounds, parallax layers.

Use [`FrameGuide`](../animation-cues.md) to keep subjects clear of the app score badge and thumbs.
It proposes a centre and zoom for a 2D camera and checks screen projections from any camera.

`gs.camera2d.Camera2D`: follow with a dead zone, look-ahead, zoom, level bounds, `layer()` parallax, `toWorld()`.

<!-- made below: node scripts/kit-guides.mjs remakes everything under this line from src/gamescroll.d.ts, docs/maker-kit.md and src/games; edit those, or the part above -->

## What's in it

From `src/gamescroll.d.ts` (`Camera2dPart`), where every option and field is described.

- `Camera2D: typeof Camera2D`
  - `constructor(w: number, h: number, o?: { deadzone?: [number, number]; lag?: number; lead?: number; zoom?: number; bounds?: [number, number, number, number] | null; pixe…`
  - `x: number` The world point at the centre of the screen.
  - `y: number`
  - `zoom: number`
  - `deadzone: [number, number]`
  - `lag: number`
  - `lead: number`
  - `bounds: [number, number, number, number] | null`
  - `readonly view: { x: number; y: number; w: number; h: number }`
  - `update(dt: number, target?: { x: number; y: number; vx?: number; vy?: number }): this`
  - `snap(x: number, y: number): this`
  - `zoomIn(z: number, sec?: number): this`
  - `begin(c: Ctx): this`
  - `end(c: Ctx): this`
  - `layer(c: Ctx, f: number, draw: (c: Ctx) => void, o?: { repeat?: [number, number] | null }): this` A background layer moving at factor f of the camera (0 fixed, 1 with the world).
  - `toWorld(sx: number, sy: number): XY`
  - `toScreen(wx: number, wy: number): XY`
  - `sees(x: number, y: number, w?: number, h?: number, margin?: number): boolean`
  - `offset(f?: number): [number, number]`
- `FrameGuide: typeof FrameGuide` A reusable composition guide for any game-space camera.
  - `constructor(w: number, h: number, options?: FrameGuideOptions)`
  - `readonly safe: HudBox` Largest clear rectangle below the score and outside thumb controls, in screen units.
  - `layout(w: number, h: number, options?: FrameGuideOptions): this`
  - `contains(subject: FrameSubject): boolean`
  - `frame(subjects: FrameSubject[], options?: { minZoom?: number; maxZoom?: number }): (XY & { zoom: number; fits: boolean }) | null` Camera2D centre and zoom for world subjects.
  - `draw(c: Ctx, subjects?: FrameSubject[]): void` A debug overlay for the safe box, controls and projected subjects.

## From the maker kit

From [2D cameras, tile levels and movement](../maker-kit.md#2d-cameras-tile-levels-and-movement):

`const { Camera2D } = gs.camera2d, { TileMap } = gs.tiles, { Platformer, TopDown } = gs.movers;`
Write a level as text: `TileMap.fromText(LEVEL, { size: 16 })`. `#` is a wall, `-` a one-way platform
(jump up through it, `input.down` drops through), `/` and `\` are slopes, `.` is empty and any other
letter is a mark you read with `map.find('P')` (each gives `x`, `y` at the tile's centre) and then
`map.clear('P')`. Your own tile kinds go in `legend`. `map.move(box, dx, dy)` moves a box (centre
`x`, `y`, size `w`, `h`) and says what it hit; `map.ray` and `map.sees` are lines of sight and
`map.walkable()` feeds `gs.ai.NavGrid`. `map.draw(c, (c, ch, x, y, size) => ..., cam)` calls your
drawing for each tile on screen.

`Platformer` moves through a map with the tricks that make jumping feel right: coyote time, a jump
buffer, letting go early for a short hop, wall slide and wall jump (`wall: true`), air jumps. Its
`state` ('idle', 'run', 'jump', 'fall', 'wall'), `jumped`, `landed` and `impact` drive your animation
and effects. `TopDown` is eight-way walking that slides along walls.

`Camera2D(W, H, { bounds: [0, 0, map.w, map.h], deadzone: [60, 80], lag: .12, lead: .2 })`:
`cam.update(dt, hero)`, then draw the world between `cam.begin(c)` and `cam.end(c)`; `cam.layer(c,
.3, drawHills, { repeat: [W, 0] })` for parallax; taps go through `cam.toWorld(x, y)`.

For [framing guides](animation-cues.md), make `new gs.camera2d.FrameGuide(W, H, { score: api.scoreArea(), thumbs })`.
Its `safe` rectangle stays below the score badge and clear of the controls. Use `guide.frame(subjects)`
to plan a 2D shot and `guide.draw(c, projected)` to check it.

## In real games

1 game uses it (`node scripts/examples.mjs gs.camera2d` lists them). The shortest:

`src/games/critter-quest.js` (Critter Quest, Advance · RPG, 1293 lines):

```js
const { rng, makeNoise } = gs.math;
const { Camera2D } = gs.camera2d;
// …
    trackI = ['seals', 'log', 'pup'].find(q => quests.active(q)) || 'seals';
    mode = 'walk'; cam.snap(hero.x, hero.y);
// …
  function tapWorld(sx, sy) {
    const w = cam.toWorld(sx, sy), tx = Math.floor(w.x / T), ty = Math.floor(w.y / T), n = thingAt(tx, ty);
// …
      hero = new TopDown({ x: 12 * T + 8, y: 53 * T + 8, w: 9, h: 7, speed: K.walk, accel: 900, stop: 1400 }); hero.dir = { x: 0, y: -1 };
      cam = new Camera2D(W, H, { pixel: true, bounds: [0, 0, WW, WH], lag: .12, deadzone: [10, 8] }); cam.snap(hero.x, hero.y);
// …
    },
    resize(w, h) { W = w; H = h; if (cam) { const x = cam.x, y = cam.y; cam = new Camera2D(W, H, { pixel: true, bounds: [0, 0, WW, WH], lag: .12, dead
// …
      tryWalkInto(dt);
      cam.update(dt, hero);
// …
    c.fillStyle = '#183018'; c.fillRect(0, 0, W, H);
    cam.begin(c); feel.begin(c);
// …
    drawAmbient(c, v);
    feel.end(c, W, H); cam.end(c);
```

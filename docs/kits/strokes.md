# gs.strokes

Drawn shapes: smoothed finger lines, a shape recogniser, lines into physics.

`gs.strokes` (`Stroke`, `Shapes` recogniser, `toPhysics`)

<!-- made below: node scripts/kit-guides.mjs remakes everything under this line from src/gamescroll.d.ts, docs/maker-kit.md and src/games; edit those, or the part above -->

## What's in it

From `src/gamescroll.d.ts` (`StrokesPart`), where every option and field is described.

- `SHAPES: readonly string[]`
- `Stroke: new (o?: { smooth?: number; gap?: number }) => Stroke`
  - `points: Pt[]`
  - `length: number`
  - `readonly first: Pt`
  - `readonly last: Pt`
  - `readonly closed: boolean`
  - `readonly turns: number`
  - `readonly bounds: { x: number; y: number; w: number; h: number; cx: number; cy: number }`
  - `add(x: number, y: number): Stroke`
  - `simplify(tolerance?: number): Pt[]`
  - `resample(n?: number): Pt[]`
  - `draw(c: Ctx, o?: { width?: number; color?: string; cap?: CanvasLineCap }): void`
- `Shapes: new (names?: readonly string[], o?: { n?: number; sure?: number }) => { add(name: string, points: Pt[]): Loose; match(points: Pt[], o?: { min?: number }): { na…`
- `toPhysics(phys: Loose, points: Pt[], o?: { thick?: number; fixed?: boolean; [k: string]: Loose }): Loose`
- `pathLength(p: Pt[]): number`
- `bounds(p: Pt[]): { x: number; y: number; w: number; h: number; cx: number; cy: number }`
- `resample(p: Pt[], n?: number): Pt[]`
- `simplify(p: Pt[], tol?: number): Pt[]`

## From the maker kit

From [Sketchy shapes and ink](../maker-kit.md#sketchy-shapes-and-ink):

- With `gs.strokes` (`Stroke`, `Shapes`, `toPhysics`) the same points can be recognised as a shape or
  turned into ground; this kit only makes the line look inked.

From [Game kits](../maker-kit.md#game-kits):

**Drawn shapes** (`gs.strokes`): `Stroke` records a smoothed finger line. `Shapes` recognises circle,
line, triangle, square, check, caret, zigzag, heart, star, spiral, wave, cross, or shapes you add as
points, drawn any size and either way round. `match()` gives `{ name, score, sure }`. `toPhysics()`
turns a drawn line into a `gs.physics` ramp or a falling object.

From [Hearing, doodles and the phone's AI](../maker-kit.md#hearing-doodles-and-the-phones-ai):

Measured on the dataset's own pictures of drawings it never saw: 76 in 100 are named right among
all 200, 89 in 100 are in its first three guesses, and 96 in 100 are right when the game asks it to
choose among five. So pass `among` with the few things your game cares about, and take the top guess
only when its `sure` is high. Animals that look alike as doodles are the hard ones (dog, bear, bird,
frog, raccoon and tiger are right a third to a half of the time among all 200): don't put two of
those in one `among`. Drawn from strokes, the way a game does it, on 2,100 real drawings of 14 things
(nine of them look-alike animals): 60 in 100 right among all 200, 80 in its first three, 95 among
five. The model is about 440 KB and is only fetched by a game that uses it. For plain shapes,
`gs.strokes` `Shapes` needs no model.

## In real games

4 games use it (`node scripts/examples.mjs gs.strokes` lists them). The shortest:

`src/games/mirror-draw.js` (Mirror Draw, Color · Brain, 125 lines):

```js
const { sfx, notes } = gs.sound;
const { Stroke } = gs.strokes;
// …
    pts.push([x0 + sh[sh.length - 1][0] * s, y0 + sh[sh.length - 1][1] * s]);
    hit = new Array(pts.length).fill(false); stroke = new Stroke({ smooth: 0, gap: 1 }); off = 0; pen = null; last = null; next = 0; finger = null;
// …
      c.fillStyle = C16[2]; const [sx, sy] = pts[0]; c.fillRect(Math.round(sx) - 2, Math.round(sy) - 2, 5, 5);
      stroke.draw(c, { width: 1, color: C16[8] });
// …
      if (Math.hypot(p0[0] - pts[0][0], p0[1] - pts[0][1]) > K.hitRadius * 2) { haptic('tick'); return; }   // must start on red
      finger = id ?? 0; pen = p0; last = pen; stroke.add(pen[0], pen[1]); advance(pen[0], pen[1]);
// …
      if (on && Math.random() < .3) sfx(800 + next * 3, .02, 'square', .015);
      stroke.add(pen[0], pen[1]);
```

`src/games/lasso-loop.js` (Lasso Loop, Advance · Ranch, 126 lines):

```js
const { clamp, rnd } = gs.util;
const { Stroke } = gs.strokes;
// …
    },
    down(x, y) { held = true; stroke = new Stroke().add(x, y); spinT0 = t; spin = 0; },
```

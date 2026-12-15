# gs.util

Small helpers: clamp, rnd, pix, disc, hash, fmt, letter, flick speed.

`gs.util`: `clamp`, `rnd`, `pix`, `disc`, `hash`, `fmt`, `letter(i)` ('A' + i), `flickTracker`.

<!-- made below: node scripts/kit-guides.mjs remakes everything under this line from src/gamescroll.d.ts, docs/maker-kit.md and src/games; edit those, or the part above -->

## What's in it

From `src/gamescroll.d.ts` (`UtilPart`), where every option and field is described.

- `clamp(v: number, a: number, b: number): number`
- `rnd(a: number, b: number): number`
- `pix(c: Ctx, map: string[], x: number, y: number, col: Record<string, string>): void` Draws a tiny pixel map: each char keys into col, '.' is clear.
- `disc(c: Ctx, x: number, y: number, r: number): void`
- `hash(str: string): number`
- `fmt(n: number): string`
- `flickTracker(): Loose`
- `letter(i: number, o?: { lower?: boolean }): string` The i-th letter: letter(0) is 'A' (wraps after 'Z'); { lower: true } for lower case.

## In real games

188 games use it (`node scripts/examples.mjs gs.util` lists them). The shortest:

`src/games/untangle.js` (Untangle, Casual · Puzzle, 61 lines):

```js
const { haptic } = gs.device;
const { rnd } = gs.util;
// …
  function build() {
    const sol = Array.from({ length: n }, () => ({ x: rnd(PAD, W - PAD), y: rnd(TOP, BOT) }));
// …
    for (const [i, j] of cand) { if (edges.length >= n * 1.6) break; if (edges.some(([a, b]) => a !== i && a !== j && b !== i && b !== j && cross(sol[
    do { pts = Array.from({ length: n }, (_, i) => { const a = i / n * Math.PI * 2 + rnd(-.2, .2); return { x: W / 2 + Math.cos(a) * 130, y: (TOP + BO
```

`src/games/steady-hand.js` (Steady Hand, Casual · Motion, 67 lines):

```js
const { tilt, calibrateTilt, want, haptic } = gs.device;
const { clamp, rnd } = gs.util;
// …
      t += dt; R = Math.max(K.radius, 150 - t * 1.2); gt -= dt;
      if (gt <= 0) { gt = rnd(.8, 2.2); const a = rnd(0, 6.28), f = 100 + t * K.wind; gust = { x: Math.cos(a) * f, y: Math.sin(a) * f }; haptic('tick'
// …
      const tl = tilt(); let ax = 0, ay = 0;
      if (drag && drag.cur) { ax = clamp((drag.cur.x - drag.x) / 60, -1, 1); ay = clamp((drag.cur.y - drag.y) / 60, -1, 1); }
```

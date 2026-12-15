# gs.palettes

The fixed colour sets of the pixel styles (PAL, SHELL, C16).

`gs.palettes`: `PAL`, `SHELL`, `C16`.

<!-- made below: node scripts/kit-guides.mjs remakes everything under this line from src/gamescroll.d.ts, docs/maker-kit.md and src/games; edit those, or the part above -->

## What's in it

From `src/gamescroll.d.ts` (`PalettesPart`), where every option and field is described.

- `PAL: Record<string, string[]>`
- `SHELL: Loose`
- `C16: string[]`

## In real games

74 games use it (`node scripts/examples.mjs gs.palettes` lists them). The shortest:

`src/games/colour-flood.js` (Colour Flood, Pocket · Puzzle, 53 lines):

```js
const { haptic } = gs.device;
const { PAL } = gs.palettes;
// …
// Fill the whole board within the move limit.
const R = PAL.mint, W = 160, H = 160, N = 10, CS = 12, OX = 20, OY = 16, K = 4;
```

`src/games/ice-slide.js` (Ice Slide, Pocket · Puzzle, 73 lines):

```js
const { haptic } = gs.device;
const { PAL } = gs.palettes;
// …
// On ice you can't stop until you hit a rock. Swipe to slide, and come to rest on the flag. Fewer moves score more.
const R = PAL.ice, W = 160, H = 160, N = 9, CS = 14, OX = (W - N * CS) / 2, OY = 22, D = [[1, 0], [-1, 0], [0, 1], [0, -1]];
```

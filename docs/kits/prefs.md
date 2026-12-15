# gs.prefs

The player's Reduce motion setting (read only), to scale your own big effects.

`gs.prefs` (read only): the player's Reduce motion setting, `reduceMotion`, `motion`. Shake, flash and camera kicks already follow it; scale your own big effects by

`gs.prefs.motion`.

<!-- made below: node scripts/kit-guides.mjs remakes everything under this line from src/gamescroll.d.ts, docs/maker-kit.md and src/games; edit those, or the part above -->

## What's in it

From `src/gamescroll.d.ts` (`PrefsPart`), where every option and field is described.

- `readonly reduceMotion: boolean`
- `readonly motion: number` 1 normally, smaller with Reduce motion: scale your own shakes and flashes by it.

## In real games

3 games use it (`node scripts/examples.mjs gs.prefs` lists them). The shortest:

`src/games/haptic-morse.js` (Buzz Code, Casual · Haptics, 79 lines):

```js
      // hand / phone icon
      c.save(); c.translate(W / 2, 170); const shake = playing > 0 && feel ? Math.sin(t * 90) * 3 * gs.prefs.motion : 0; c.translate(shake, 0);
```

`src/games/tag-team.js` (Tag Team, Bricks · Runner, 148 lines):

```js
  function hurt(txt) { if (inv > 0) return; hp--; inv = 1.4; haptic('heavy'); sfx(140, .3, 'sawtooth', .05, -60); msg = { txt, l: 1 }; if (hp <= 0) {
  function burst(x, y, col, n = 10) { const m = Math.round(n * (gs.prefs?.motion ?? 1)); for (let i = 0; i < m; i++) parts.push({ x, y, vx: rnd(-60, 6
```

# gs.effects

Feel: coin, hit, boom, jump and more as particles, shake, sound and haptics in one call.

`gs.effects.Feel`: `coin`, `hit`, `boom`, `hurt`, `jump`, `land`, `shoot`, `powerup`, `combo`, `score`, `win`, `lose`, `click`: particles + shake + sound + haptics in one call.

<!-- made below: node scripts/kit-guides.mjs remakes everything under this line from src/gamescroll.d.ts, docs/maker-kit.md and src/games; edit those, or the part above -->

## What's in it

From `src/gamescroll.d.ts`, where every option and field is described.

- `effects: { Feel: typeof Feel }`

## From the maker kit

From [Maker kit](../maker-kit.md#maker-kit):

Games use all of it through one import, `gs`:

```js
import gs from '../gamescroll.js';
const { sounds } = gs.sound, { haptic } = gs.device, { Feel } = gs.effects;
```

From [Starter templates](../maker-kit.md#starter-templates):

Every template starts the way a finished game does, so a new game has these from its first line:
a **fixed tick** (`tick: 60`: the same game on every phone, drawn between ticks with `gs.tick.mix`),
**Ready** (`gs.rounds.Ready`: nothing moves or scores until the first tap), **Feel**
(`gs.effects.Feel`: particles, shake, sound and a buzz in one call, following the player's settings),
a **soundtrack in one line** (`music: 'happy'` in the definition) and a HUD that keeps out of the
app's score badge.

From [Effects](../maker-kit.md#effects):

`const { Feel } = gs.effects;` The sight, sound and buzz of common moments in one call.

```js
const feel = new Feel();                 // new Feel({ pixel: true }) for pixel styles
reset()    { feel.clear(); }
update(dt) { feel.update(dt); if (feel.frozen) return; }
draw(c)    { feel.begin(c); /* the world */ feel.end(c, W, H); }
feel.coin(x, y); feel.hit(x, y, { power: .8 }); feel.boom(x, y, { size: 1.5 }); feel.hurt(x, y);
feel.jump(x, y); feel.land(x, y, speed); feel.shoot(x, y); feel.powerup(x, y); feel.combo(n, x, y);
feel.score(x, y, 50); feel.win(x, y); feel.lose(); feel.click(); feel.play(zzfxNumbers);
```

`feel.juice` is the Juice underneath, for your own particles and tweens. `feel.end()` undoes the shake
(a canvas `restore()`) but keeps the text settings you set while drawing the world (`textAlign`,
`textBaseline`, `font`), so a HUD drawn after it doesn't need to set them again.

## In real games

206 games use it (`node scripts/examples.mjs gs.effects` lists them). The shortest:

`src/games/colour-flood.js` (Colour Flood, Pocket · Puzzle, 53 lines):

```js
const { PAL } = gs.palettes;
const { Feel } = gs.effects;
// …
function make(api) {
  const feel = new Feel({ pixel: true, sound: false, buzz: false });   // the game has its own sounds and buzzes
// …
  return {
    reset() { score = 0; boards = 0; t = 0; feel.clear(); build(); },
    update(dt) { feel.update(dt); t += dt; if (win) { win += dt; if (win > .6) { boards++; build(); } } },
    fx(dt) { feel.update(dt); },
// …
      c.fillStyle = R[3]; c.fillRect(0, 0, W, H);
      feel.begin(c);
// …
      for (let col = 0; col < K; col++) { const X = 20 + col * 32, Y = 140; c.fillStyle = R[0]; c.fillRect(X - 1, Y - 1, 26, 18); c.fillStyle = R[col]
      feel.end(c, W, H);
// …
      const before = mineSize; g = apply(g, col); moves++; refresh(); const after = mineSize; score += after - before; api.score(score); haptic(after
      if (after === N * N) { win = .001; score += (limit - moves) * 20 + KN.winBonus; api.score(score); haptic('success'); sfx(880, .3, 'square', .05,
```

`src/games/untangle.js` (Untangle, Casual · Puzzle, 61 lines):

```js
const { rnd } = gs.util;
const { Feel } = gs.effects;
// …
  const ready = new Ready({ eat: false });   // the round starts on the first touch
  const feel = new Feel({ sound: false, buzz: false });   // the game has its own sounds and buzzes
// …
    resize(w) { const dx = (w - W) / 2; W = w; if (pts) for (const p of pts) p.x = Math.max(14, Math.min(W - 14, p.x + dx)); },   // the web stays in
    reset() { n = 6; time = K.seconds; score = 0; t = 0; drag = null; ready.reset(); feel.clear(); build(); },
// …
    update(dt) {
      feel.update(dt); t += dt; if (ready.playing && !solvedT) time -= dt;   // the clock waits for the first drag
      if (time <= 0) { haptic('warning'); feel.juice.shake(5); return api.over(); }
      if (solvedT) { solvedT += dt; if (solvedT > .7) { score++; api.score(score); time += 20; feel.juice.pop(W / 2, 130, '+20s', { color: '#3ddc97',
// …
    },
    fx(dt) { feel.update(dt); },
// …
      c.fillStyle = '#10161f'; c.fillRect(0, 0, W, H);
      feel.begin(c);
```

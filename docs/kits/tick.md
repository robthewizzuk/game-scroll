# gs.tick

The fixed 60 Hz tick: how far between ticks a frame is, and smooth mixing for drawing.

`gs.tick` (games with `tick: 60`): `alpha` (also `draw(c, alpha)`), `mix(before, now)`, `turn`, `rate`, `count`; Physics `sx`/`sy`/`sangle`, `World3D({ smooth: true })`.

**Slow motion is one clock, for every game** (with or without a tick). `gs.tick.slow(.25, { for: 2 })` slows the
world to a quarter for two real seconds, eased in over `in` (.15 s) and out over `out` (.3 s); it returns
`{ end(), on }`, and the round's end clears it. The app hands `update(dt)` real time times `gs.tick.scale`, so
everything moved with that dt slows together: physics (smaller steps, not fewer), fights (`gs.fight` counts its
frames in dt), people, particles, rain, cars, timers. The sound follows: effects started in slow motion play lower
and longer and the mix is dulled (not the music's notes or voices; `sound: false` keeps it as it is).

- What should keep up with the player (the camera, aim, a menu, a HUD timer that counts real seconds) uses
  `gs.tick.real`, this update's seconds before slowing. `gs.tick.world` is world seconds this round.
- A hit-stop for the whole world: `gs.tick.slow(0, { for: .05, in: 0, out: 0 })` holds three ticks.
- Several slows at once: the slowest wins; `gs.tick.unslow()` ends them all at once.
- The ticks stay 60 a second, each with less world time: the same input replays the same slow motion.
- Kits: `onScale(fn)` in `src/kit/tick.js` hears the scale change (sound.js uses it); the playtester steps through
  `clockStep(card, h)` as the app does.

<!-- made below: node scripts/kit-guides.mjs remakes everything under this line from src/gamescroll.d.ts, docs/maker-kit.md and src/games; edit those, or the part above -->

## What's in it

From `src/gamescroll.d.ts` (`TickPart`), where every option and field is described.

- `readonly rate: number` Ticks per second for the game being played; 0 when it runs one update per frame.
- `readonly on: boolean`
- `readonly dt: number`
- `readonly alpha: number` How far the frame being drawn is between the last two ticks (0..1; 1 when off).
- `readonly count: number` Ticks since the round started.
- `mix(before: number, now: number, alpha?: number): number`
- `turn(before: number, now: number, alpha?: number): number`
- `readonly scale: number` How fast the game's world runs now: 1 normally, less in slow motion (0 holds it still).
- `readonly real: number` This update's real seconds, before slowing: for what keeps up with the player in slow motion (the camera, aim, a menu).
- `readonly world: number` World seconds since the round started (slowed with the world).
- `readonly slowed: boolean` True while any slow is on.
- `slow(k?: number, o?: { for?: number; in?: number; out?: number; sound?: boolean }): { end(): void; readonly on: boolean }` One clock for slow motion: slows the game's world to `k` of its speed (0..1; 0 a hit-stop) for `for` real seconds (default Infinity: until end()), eased in over `in` (.15) and out over `out` (.3).
- `unslow(): void` Back to full speed at once, every slow ended.

## From the maker kit

From [Starter templates](../maker-kit.md#starter-templates):

Every template starts the way a finished game does, so a new game has these from its first line:
a **fixed tick** (`tick: 60`: the same game on every phone, drawn between ticks with `gs.tick.mix`),
**Ready** (`gs.rounds.Ready`: nothing moves or scores until the first tap), **Feel**
(`gs.effects.Feel`: particles, shake, sound and a buzz in one call, following the player's settings),
a **soundtrack in one line** (`music: 'happy'` in the definition) and a HUD that keeps out of the
app's score badge.

From [Fixed game tick](../maker-kit.md#fixed-game-tick):

The frame then shows a moment between two ticks: `draw(c, alpha)` gets how far along it is (0..1; always
1 without a tick), also on `gs.tick.alpha`. Keep where things were before the update and draw
`gs.tick.mix(before, now)` (and `gs.tick.turn` for angles) so motion stays smooth on 90 and 120 Hz screens.
The kits do it for you where they can: `gs.physics` things have `sx`, `sy`, `sangle` (and `phys.path()`
uses them), and `new World3D({ smooth: true })` moves its meshes between ticks just before each frame
(aim the camera in `draw()` from the meshes then, so they agree). `gs.tick.rate`, `.on`, `.dt` and
`.count` (ticks this round) are there too. Physics worlds take exactly one step per tick, so a round
is the same on every phone.

**Slow motion** is one clock the app keeps for every game: `gs.tick.slow(.25, { for: 2 })` slows the world to a
quarter for two real seconds (eased in over `in`, .15 s, and out over `out`, .3 s; it returns `{ end(), on }`).
`update(dt)` then gets real time times `gs.tick.scale`, so everything moved with dt slows together, physics, fights,
people, particles and rain with it, and the effects' sound drops lower and duller (`sound: false` keeps it). What must
keep up with the player (the camera, aim, a menu) uses `gs.tick.real`. A hit-stop for the whole world is
`gs.tick.slow(0, { for: .05, in: 0, out: 0 })`. The ticks stay 60 a second with less world time each, so a replay
slows exactly as it did; the round's end, or `gs.tick.unslow()`, puts it back.

## In real games

8 games use it (`node scripts/examples.mjs gs.tick` lists them). The shortest:

`src/games/rain-herder.js` (Rain Herder, Casual · Weather, 232 lines):

```js
const { Feel } = gs.effects, { Ready } = gs.rounds, { sounds } = gs.sound, { haptic } = gs.device;
const { clamp, rnd, flickTracker } = gs.util, { mix } = gs.tick;
// …
      for (const cl of clouds) if (cl.rain) {
        const r = rad(cl.size), x0 = mix(cl.px, cl.x), y0 = mix(cl.py, cl.y) + r * .4, span = SOIL - y0;
// …
      for (const cl of clouds) {
        const r = rad(cl.size), x = mix(cl.px, cl.x), y = mix(cl.py, cl.y) + Math.sin(cl.bob * 2) * 2, s = 1 + cl.squash * .25 * Math.sin(cl.squash *
```

`src/games/mud-pie-duel.js` (Mud Pie Duel, Casual · Duel, 282 lines):

```js
const { Feel } = gs.effects, { Ready } = gs.rounds, { Brain } = gs.brains, { icon } = gs.icons, { font, use } = gs.fonts;
const { sounds } = gs.sound, { clamp, rnd } = gs.util, { mix } = gs.tick;
// …
      // each pie: where it is over the ground (its shadow) and how high above it
      const at = p => { const u = Math.min(1, mix(p.pt, p.t) / p.T); return [p.x0 + (p.x1 - p.x0) * u, p.y0 + (p.y1 - p.y0) * u, p.hand * (1 - u) + p.
// …
      c.globalAlpha = 1;
      drawBramble(c, mix(prx, rx), RY);
// …
      for (const p of pies) { const [x, y, lift] = at(p); pie(c, x, y - lift * sc(y), 11 * sc(y) * (1 + lift / 600)); }
      drawKid(c, mix(ppx, px), PY);
```

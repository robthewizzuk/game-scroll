# gs.rounds

Ready (wait for the first tap), Scenes with fades, Levels.

`gs.rounds`: `Ready` (wait for the first tap: `if (!ready.update(dt)) return;`, `if (ready.go()) return;` in `down`), `Scenes({ name: { enter, update, draw } }, start)` with `go(name, { fade })`, `cover`, `after()`; `Levels(list)`.

**Make the first gesture count.** After Play, begin immediately if the player can safely watch the opening.
When a clock or hazard should wait, use `new Ready({ eat: false, text: 'Drag to steer' })` and call
`ready.go()` on the first valid action. Draw the prompt until that gesture. Reserve a consumed tap for a
deliberate cue such as starting a rhythm count or requesting microphone access. Keep that instruction visible.

## Scene recipes

A scene can be the usual object or a synchronous factory called on every entry. The factory receives
the data from `go` and a function for registering cleanup. [Signals](things.md) listeners
added by the factory, entry, update, draw or input callbacks are removed on exit, including at the
midpoint of a fade. Use `scenes.clear()` to leave and cancel pending transitions.

```js
const events = new gs.things.Signals();
const scenes = new gs.rounds.Scenes({
  intro: {},
  play({ target }) {
    let count = 0;
    events.on('found', () => { count++; });
    return { update(dt, s) { if (count >= target) s.go('intro'); } };
  },
}, 'intro');
scenes.go('play', { data: { target: 3 } });
```

Create the scene manager in `reset()` for automatic round cleanup. A recipe can also
create its own `Things` list or `Node` tree for the current scene.

<!-- made below: node scripts/kit-guides.mjs remakes everything under this line from src/gamescroll.d.ts, docs/maker-kit.md and src/games; edit those, or the part above -->

## What's in it

From `src/gamescroll.d.ts` (`RoundsPart`), where every option and field is described.

- `Scenes: new (scenes: Record<string, Scene | Recipe<Loose, Scene>>, start: string, o?: { fade?: number }) => { name: string; readonly scene: Scene; is(...names: string[…`
- `Ready: new (o?: { eat?: boolean; text?: string }) => { waiting: boolean; readonly playing: boolean; t: number; since: number; eat: boolean; text: string; reset(): Loos…` Waits for the first touch or key before the round starts: `if (!ready.update(dt)) return;` in update, `if (ready.go()) return;` in down.
- `Levels: new <T>(list: T[], o?: { loop?: boolean; start?: number }) => { readonly now: T; readonly number: number; readonly last: boolean; index: number; next(): Loose;…`

## From the maker kit

From [Starter templates](../maker-kit.md#starter-templates):

Every template starts the way a finished game does, so a new game has these from its first line:
a **fixed tick** (`tick: 60`: the same game on every phone, drawn between ticks with `gs.tick.mix`),
**Ready** (`gs.rounds.Ready`: nothing moves or scores until the first tap), **Feel**
(`gs.effects.Feel`: particles, shake, sound and a buzz in one call, following the player's settings),
a **soundtrack in one line** (`music: 'happy'` in the definition) and a HUD that keeps out of the
app's score badge.

From [Rounds and scenes](../maker-kit.md#rounds-and-scenes):

**Waiting for the first touch.** After Play, the round starts at once; a game where things fall,
score or end on their own should wait for the player's first tap, or it scores with no input (the
PR check's bot notices). `Ready` is that wait in one object:

```js
const ready = new gs.rounds.Ready();            // in make(); { eat: false } lets the first tap also act
reset()      { ready.reset(); ... }
update(dt)   { if (!ready.update(dt)) return; ...the game... }
down(x, y)   { if (ready.go()) return; ... }    // the starting tap does nothing else
key(k, down) { if (down && ready.go()) return; ... }
draw(c)      { ...the game...; ready.draw(c, W, H); }   // a pulsing "Tap to start" (or draw your own)
```

`ready.waiting`, `ready.t` (seconds waited, for an idle animation), `ready.since` (seconds playing).
`ready.draw(c, W, H, { text, x, y, color, size, pixel: true })`: pixel styles blink gs.pixel text in
a palette colour you pass. Call `ready.go()` from a tilt or a shout to start the same way.

`const { Scenes, Levels } = gs.rounds;` The parts of a round (intro, play, clear, boss) as scenes
with their own update and draw, and timed changes between them that you draw your own way.

```js
reset() {
  levels = new Levels(LEVELS, { loop: true });
  scenes = new Scenes({
    intro: { enter() { build(levels.now); }, update(dt, s) { if (s.time > 1.2) s.go('play', { fade: .4 }); } },
    play:  { update(dt, s) { step(dt); if (cleared()) s.go('clear'); }, draw: drawWorld },
    clear: { enter() { feel.win(); }, update(dt, s) { if (s.time > 1.5) { levels.next(); s.go('intro', { fade: .6 }); } } },
  }, 'intro');
}
update(dt) { scenes.update(dt); }
draw(c) { scenes.draw(c); if (scenes.changing) { c.fillStyle = `rgba(0,0,0,${scenes.cover})`; c.fillRect(0, 0, W, H); } }
```

- `go(name, { fade, data })`, `after(sec, name)`, `is(name)`, `time`, `prev`, `data`, `changing`,
  `progress` (0 → 1) and `cover` (0 → 1 → 0) for your own fade, wipe or iris. `input('down', x, y)` passes taps on.
- `Levels(list, { loop })`: `now`, `index`, `number`, `lap` (repeats, to make them harder), `next()`, `last`.

## In real games

145 games use it (`node scripts/examples.mjs gs.rounds` lists them). The shortest:

`src/games/untangle.js` (Untangle, Casual · Puzzle, 61 lines):

```js
import gs from '../gamescroll.js';
const { Ready } = gs.rounds;
// …
  let W = 360;   // wide screens: more room to spread the dots out
  const ready = new Ready({ eat: false });   // the round starts on the first touch
// …
    resize(w) { const dx = (w - W) / 2; W = w; if (pts) for (const p of pts) p.x = Math.max(14, Math.min(W - 14, p.x + dx)); },   // the web stays in
    reset() { n = 6; time = K.seconds; score = 0; t = 0; drag = null; ready.reset(); feel.clear(); build(); },
// …
    },
    down(x, y) { if (solvedT) return; let best = -1, bd = 34; pts.forEach((p, k) => { const d = Math.hypot(p.x - x, p.y - y); if (d < bd) { bd = d; be
```

`src/games/steady-hand.js` (Steady Hand, Casual · Motion, 67 lines):

```js
const { Feel } = gs.effects;
const { Ready } = gs.rounds;
// …
  const feel = new Feel({ sound: false, buzz: false });   // the game has its own sounds and buzzes
  const ready = new Ready({ eat: false, text: 'Touch to balance' });                // no wind and no points until the first touch
// …
    resize(w) { const dx = (w - W) / 2; W = w; CX = W / 2; if (b) b.x += dx; for (const p of trail || []) p.x += dx; },
    reset() { calibrateTilt(); b = { x: CX, y: CY, vx: 0, vy: 0 }; R = 150; gust = { x: 0, y: 0 }; gt = 1.5; score = 0; t = 0; drag = null; mult = 1;
// …
    update(dt) {
      feel.update(dt); if (!ready.update(dt)) return;
// …
      feel.end(c, W, H);
      ready.draw(c, W, H, { y: 550 });
// …
    },
    down(x, y) { ready.go(); drag = { x, y, cur: { x, y } }; },
    key(k, d) { if (d) ready.go(); },
```

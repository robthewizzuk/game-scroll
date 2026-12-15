# gs.controls

On-screen thumbsticks and buttons, taps, holds, swipes, two-finger gestures, keys and named actions.

Use [ActionMap](../action-maps.md) to share an action between touch, keys, a controller and optional motion.
Sample it once in `update(dt)`. Keep `cancel(id)` separate from `up` for any drag, hold or charge that commits
on release. An interruption must leave the player free to try again.

For a keyboard change, try [remapping a move in Bunker Breakout](../action-maps.md#remap-a-move).
When replacing a binding during play, pass `{ onReset: dropDraft }` to the map to clear any custom
aim line or drag alongside the controls.

For the left-handed setting, pass `{ handed: true }` to `twoThumb`, then check `pad.mirrored` when drawing
your hints. Existing games keep their original layout.

`gs.controls` includes `ActionMap`, `Stick`, `Button`, `Gestures` (tap, doubleTap, hold, swipe), `TwoFingers` (pinch, twist, pan), `twoThumb(W, H)`, `Keys` and `route()`.

On a games handheld (a ROG Ally, a Steam Deck: the desktop app in Steam's games mode) `Stick` and `Button` aren't drawn:
it has real sticks and buttons, which reach the game through `key()`, so a game with on-screen controls should take keys
too. They show again for a few seconds after a touch, and work under a finger all the while. `onScreen()` says whether
they are drawn now, for a game that draws its own controls.

<!-- made below: node scripts/kit-guides.mjs remakes everything under this line from src/gamescroll.d.ts, docs/maker-kit.md and src/games; edit those, or the part above -->

## What's in it

From `src/gamescroll.d.ts` (`ControlsPart`), where every option and field is described.

- `ActionMap: new (bindings?: Record<string, ActionBinding>, options?: { context?: string; onReset?: () => void }) => ActionMap` Bind inputs to named actions.
  - `readonly context: string`
  - `setContext(name: string): void`
  - `bind(name: string, binding: ActionBinding): this`
  - `down(x: number, y: number, id?: number): boolean`
  - `move(x: number, y: number, pressed: boolean, id?: number): boolean`
  - `up(x: number, y: number, id?: number): boolean`
  - `key(key: string, down: boolean): boolean`
  - `claim(name: string, id?: number): boolean` Capture a custom hit area or drag.
  - `setAxis(id: number, x: number, y: number): boolean`
  - `cancel(id?: number): void`
  - `reset(): void`
  - `update(dt: number, pad?: PadState | null, motion?: Record<string, boolean | number | XY> | null): void`
  - `read(name: string): Readonly<ActionState>`
  - `held(name: string): boolean`
  - `pressed(name: string): boolean`
  - `released(name: string): boolean`
  - `cancelled(name: string): boolean`
  - `snapshot(): { context: string; actions: Record<string, ActionState> }`
- `Stick: new (o?: { x?: number; y?: number; r?: number; floating?: boolean; zone?: number[]; dead?: number; axis?: 'both' | 'x' | 'y'; color?: string }) => Control & { x…` Virtual thumbstick: x, y (-1..1), mag, angle, active; r its reach (change it as the screen changes); cx, cy where its ring is (where the finger landed, for a floating one) and kx, ky its knob, for a game that draws…
  - `wants(x: number, y: number): boolean`
  - `release(): void`
  - `cancel(id?: number): void`
  - `down(x: number, y: number, id?: number): boolean`
  - `move(x: number, y: number, pressed: boolean, id?: number): boolean`
  - `up(x: number, y: number, id?: number): boolean`
  - `draw(c: Ctx, o?: Loose): void`
- `Button: new (o?: { x?: number; y?: number; r?: number; label?: string; zone?: number[]; color?: string }) => Control & { isDown: boolean; readonly heldFor: number; pre…` Round button: isDown, pressed() once per press, released(), heldFor.
- `Gestures: new (o?: Loose) => Loose` Tap, double tap, hold and swipe.
- `TwoFingers: new (o?: { zone?: number[]; one?: Loose; minScale?: number; minTurn?: number; pinch?: (scale: number, x: number, y: number) => void; twist?: (angle: number…` Pinch, twist and two-finger pan (one-finger touches go to `one`).
- `Keys: new () => { key(k: string, isDown: boolean): void; held(k: string): boolean; axis(): XY; clear(): void; cancel(id?: number): void }` Keyboard state: keys.held('ArrowLeft'), keys.axis().
- `route(...controls: Loose[]): { down: Game['down']; move: Game['move']; up: Game['up']; cancel(id?: number): void; release(): void }` Hands each finger to the first control that wants it.
- `twoThumb(W: number, H: number, o?: { right?: 'stick' | string[]; r?: number; handed?: boolean }): Loose` Left stick plus a right stick (right: 'stick') or named buttons (right: ['A', 'B']).
- `leftHanded(): boolean` Whether the player prefers action buttons on the left.
- `onScreen(): boolean` Whether on-screen sticks and buttons are drawn now: always on a phone; on a games handheld (a ROG Ally: real controls, played through key()) only for a few seconds after a touch.

## From the maker kit

From [Controls](../maker-kit.md#controls):

`const { Stick, Button, Gestures, route, twoThumb, Keys } = gs.controls;`

Every control takes `down(x, y, id)`, `move(x, y, pressed, id)`, `up(x, y, id)`, just like your game,
so you can pass input straight through. Fingers are tracked by id, so two thumbs work together.

Use [`ActionMap`](action-maps.md) to name the action behind each input. Bind a stick or button, keys,
a controller or a motion signal, then call `actions.update(dt, gs.pad.pad())` once per game tick.
Read `actions.pressed('jump')` for a tap or `actions.read('walk').x` for an axis. Return `actions`
on the game so checks can sample it. Use `actions.setContext('menu')` when the same controls change jobs.
For a [remap](action-maps.md#remap-a-move), `actions.bind(name, binding)` replaces the whole binding.
If the game also tracks an unfinished drag, pass `{ onReset: dropDraft }` to the constructor. The map
calls it synchronously on a binding replacement, context change or reset.

An interrupted touch calls `cancel(id)` instead of `up`. On pause, blur or exit, `cancel()` drops all inputs.
Clear any charge or pending move here, without firing it. Call `actions.cancel(id)` and `actions.reset()`
from your game's cancellation and reset handlers. A `twoThumb` layout can opt into the left-handed setting
with `{ handed: true }`. Base your hints on `pad.mirrored` and call `pad.layout(w, h)` after a resize.

```js
// one stick that appears wherever the thumb lands
const stick = new Stick({ r: 30, floating: true, zone: [0, 0, W, H] });
down: (x, y, id) => stick.down(x, y, id), move: (x, y, p, id) => stick.move(x, y, p, id), up: (x, y, id) => stick.up(x, y, id),
update(dt) { player.x += stick.x * speed * dt; player.y += stick.y * speed * dt; },
draw(c) { /* ... */ stick.draw(c); },

// the standard two-thumb layout: move on the left, aim stick or buttons on the right
const pad = twoThumb(W, H, { right: 'stick' });      // or { right: ['A', 'B'] }
pad.left.x, pad.right.angle, pad.buttons.A.pressed()  // resize(w, h) { pad.layout(w, h); }

// tap / double-tap / hold / swipe, the same feel in every game
const g = new Gestures({ tap(x, y) {}, doubleTap(x, y) {}, hold(x, y) {}, holdEnd(x, y, secs) {}, swipe(dir, vx, vy) {} });
update() { g.update(); }   // needed for hold
```

- `Stick`: `x`, `y` (-1..1, with a dead zone), `mag`, `angle`, `active`. Options `r`, `floating`,
  `zone: [x, y, w, h]`, `dead`, `axis: 'x'` (a slider). `place(x, y, zone)` moves it on resize.
- `Button`: `isDown`, `pressed()` (once per press), `released()`, `heldFor` (seconds).
- `route(a, b, c, fallback)` gives each finger to the first control that wants it. A function at the
  end gets everything else as `fn(type, x, y, id)`.
- `Keys` remembers held keys for desktop: `key: (k, d) => keys.key(k, d)`, then `keys.axis()` for
  arrows / WASD, `keys.held(' ')`.
- Call `release()` on controls in `reset()`, so a finger held at game over doesn't stick.
- Draw sticks and buttons faintly, and keep them off the important part of the screen.

From [Game kits](../maker-kit.md#game-kits):

**Fighting games** (`gs.fight`): `Reader({ window, buffer })` gets `feed(stickX, stickY, { P, K }, dt,
facing)` each frame (a `gs.controls.Stick` on touch) and keeps the last moments: `did('236P')` for
motions in numpad notation (forward follows `facing`), `special(moves)` for the first move whose
`input` was done, `take('P')` for a press up to `buffer` seconds old. `Fighter(moves, { x, facing, hurt
})`: moves are `{ start, active, recover }` in 60ths of a second with `hit` boxes `[x, y, w, h]` from the
feet (facing right), `stun`, `blockStun`, `stop`, `low`/`high`, `cancel: [names]` (once it has hit);
`start(name)`, `update(dt)`, `phase`. `clash(a, b)` checks a's hit boxes against b's hurt boxes once per
move, sets stun, block stun (b.blocking, b.blockLow) and hit stop, and returns `{ move, blocked, x, y }`.

From [Feel, sound, touch and 2D animation (round 9)](../maker-kit.md#feel-sound-touch-and-2d-animation-round-9):

**Two fingers** (`gs.controls.TwoFingers`): pinch, twist and two-finger drag, with your one-finger
`Gestures` still working through `one:`. Callbacks get the change since last time (`pinch(scale, x, y)`,
`twist(angle, x, y)`, `pan(dx, dy)`), or read `scale`, `angle`, `x`, `y` and `active`. When the second
finger lands the one-finger gesture is dropped, so a pinch never ends in a stray tap.

## In real games

23 games use it (`node scripts/examples.mjs gs.controls` lists them). The shortest:

`src/games/laser-dodge.js` (Laser Dodge, Pocket · Dodge, 98 lines):

```js
import gs from '../gamescroll.js';
const { Feel } = gs.effects; const { Ready } = gs.rounds; const { Keys } = gs.controls;
// …
  const ready = new Ready({ eat: false });                              // no beam until the first touch
  const keys = new Keys();
// …
  return {
    reset() { p = { x: W / 2, y: H * .7 }; beams = []; score = 0; lives = 3; t = 0; inv = 1; last = null; nextBeam = 1; keys.clear(); newChip(); feel.
// …
      t += dt; inv = Math.max(0, inv - dt);
      const ax = keys.axis();
// …
    up() { last = null; },
    key(k, d) { if (d) ready.go(); keys.key(k, d); },
```

`src/games/tilt-maze.js` (Tilt Maze, Casual · Motion, 98 lines):

```js
  const ready = new Ready({ eat: false, text: 'Touch to start' });                // the clock waits for the first touch
  const keys = new gs.controls.Keys();
// …
    resize(w) { const dx = (w - W) / 2; W = w; OX = (W - C * CS) / 2; if (ball) { ball.x += dx; hole.x += dx; } },
    reset() { calibrateTilt(); keys.clear(); score = 0; time = 30; t = 0; drag = null; dead = 0; lastWall = 0; feel.clear(); ready.reset(); next(); },
// …
      t += dt; time -= dt; if (time <= 0) { time = 0; haptic('error'); sfx(140, .4, 'triangle', .05, -50); feel.juice.shake(6); return api.over(); }
      const tl = tilt(), axis = keys.axis(); let ax = 0, ay = 0;
// …
    down(x, y) { ready.go(); drag = { x, y, cur: null }; },
    key(k, d) { keys.key(k, d); if (d) ready.go(); },
```

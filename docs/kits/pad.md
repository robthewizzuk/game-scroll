# gs.pad

Game controllers: analog sticks, triggers, buttons, rumble.

`gs.pad`: `pad()` (analog sticks, triggers, `pressed('a')`), `pads()`, `rumble()`. Pads also arrive as keys.

<!-- made below: node scripts/kit-guides.mjs remakes everything under this line from src/gamescroll.d.ts, docs/maker-kit.md and src/games; edit those, or the part above -->

## What's in it

From `src/gamescroll.d.ts` (`PadPart`), where every option and field is described.

- `pad(i?: number): PadState | null`
- `pads(): PadState[]`
- `rumble(strength?: number, ms?: number, i?: number): void`
- `padConnected(): boolean`

## From the maker kit

From [Controls](../maker-kit.md#controls):

Use [`ActionMap`](action-maps.md) to name the action behind each input. Bind a stick or button, keys,
a controller or a motion signal, then call `actions.update(dt, gs.pad.pad())` once per game tick.
Read `actions.pressed('jump')` for a tap or `actions.read('walk').x` for an axis. Return `actions`
on the game so checks can sample it. Use `actions.setContext('menu')` when the same controls change jobs.
For a [remap](action-maps.md#remap-a-move), `actions.bind(name, binding)` replaces the whole binding.
If the game also tracks an unfinished drag, pass `{ onReset: dropDraft }` to the constructor. The map
calls it synchronously on a binding replacement, context change or reset.

From [Game controllers](../maker-kit.md#game-controllers):

By default, the D-pad and left stick send arrow keys. An active `leftStick` binding on the game's
[action map](action-maps.md) takes the stick directly. The D-pad keeps sending arrows.
A sends Space, B sends `x`, X sends `z`, Y sends `c` and Start pauses. In the feed, A plays and
up / down move between games. You can also read the analogue values directly.

```js
const { pad, pads, rumble } = gs.pad;
const p = pad();                         // null with no controller
if (p) { ship.vx = p.x * 200; if (p.pressed('a')) fire(); if (p.rt > .5) boost(); }
rumble(.6, 200);
```

## In real games

2 games use it (`node scripts/examples.mjs gs.pad` lists them). The shortest:

`src/games/carrom.js` (Carrom, Board · Flick, 321 lines):

```js
    if (!ready) return;
    const pad = gs.pad.pad();
// …
    if (!pull && actions.held('flick')) {
      pull = { controls: pad?.held('a') ? 'pad' : 'keys', angle: 0, ax: 0, az: -1, power: .1 };
```

`src/games/bunker-breakout.js` (Bunker Breakout, Next Gen · Shooter, 1209 lines):

```js
      actions?.setContext(state === 'play' && !pl.dead ? 'game' : 'menu');
      actions?.update(dt, gs.pad.pad());
```

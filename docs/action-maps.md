# Named actions and interrupted touches

A game can use raw input, the controls in [gs.controls](kits/controls.md), or a mix. An `ActionMap`
names a move once. It combines inputs while keeping each finger on the control it first chose. A press
and release between ticks still reach the next `update`. The action stays held while any source holds it.

## A two-thumb example

In `make(api)`, bind each visible control once. Send events through the map and draw the controls as usual.

```js
const pad = gs.controls.twoThumb(W, H, { right: ['A'], handed: true });
const actions = new gs.controls.ActionMap({
  walk: {
    touch: pad.left, pad: 'leftStick',
    keys: { left: ['a', 'ArrowLeft'], right: ['d', 'ArrowRight'], up: 'w', down: 's' },
  },
  jump: { touch: pad.buttons.A, keys: ' ', pad: 'a', motion: 'shake' },
  confirm: { context: 'menu', keys: ['Enter', ' '], pad: 'a' },
});
return {
  actions,
  reset() { actions.setContext('game'); actions.reset(); resetPlayer(); },
  resize(w, h) {
    if (W !== w || H !== h) actions.reset();
    W = w; H = h; pad.layout(w, h);
  },
  down(x, y, id) { return actions.down(x, y, id); },
  move(x, y, pressed, id) { actions.move(x, y, pressed, id); },
  up(x, y, id) { return actions.up(x, y, id); },
  cancel(id) { actions.cancel(id); },
  key(k, down) { return actions.key(k, down); },
  update(dt) {
    actions.update(dt, gs.pad.pad());
    const walk = actions.read('walk');
    movePlayer(walk.x, walk.y, dt);
    if (actions.pressed('jump')) jump();
  },
  draw(c) { drawWorld(c); pad.draw(c); },
};
```

- Each binding defaults to the `game` context. Set `context` to a name, an array of names or `'*'`.
  Use `actions.setContext('menu')` when opening a menu. A change of context or replacing a binding with
  `actions.bind(name, options)` clears held inputs. A key repeat or a trigger held through the change
  cannot accept a menu item. Let the controller return to neutral before pressing again.
- Supply a [controller reading](kits/pad.md) as the second argument. Choose `leftStick`, `rightStick`,
  `lt`, `rt` or a button such as `a`. The strongest input on each axis wins, clamped to −1 through 1.
  With a `leftStick` binding active on the returned map, the host leaves that analogue stick to the
  game. The physical D-pad still sends arrow keys. A held stick needs to return to neutral before it
  can navigate a new menu. Other games keep the usual left-stick arrows.
- For motion, pass a third argument such as `{ shake, tilt: { x, y } }` using signals the game already
  has permission to read. A boolean is a press, a number a horizontal axis and an object a pair of axes.
  The map never turns on sensors. Keep touch playable with all sensors off.
- Draw side-specific hints based on `pad.mirrored`. The role named `pad.left` still moves the player
  when physically on the right. Hand-drawn controls can read `gs.controls.leftHanded()`.

## Remap a move

Try changing **walk forward** from W to I in [Bunker Breakout](../src/games/bunker-breakout.js).

1. Run `npm run dev`, open its local address with `?only=bunker-breakout` and press Play.
2. Find `walkKeys` in that game. In `up: ['w', 'ArrowUp']`, change just `'w'` to `'i'` and save.
   Keep ArrowUp for keyboards and controllers. The game reads this same line on hosts without
   `ActionMap`. Leave the movement calculation and touch control alone.
3. On the refreshed card, press I, release, then press W. I should walk forward, release should stop,
   and W should do nothing. ArrowUp and dragging the movement thumb upwards should still walk.
   Run `node scripts/check.mjs bunker-breakout --quick` to check the file. Undo that one character
   and save to restore the original layout.

For an in-game settings screen, keep the original binding beside the map. A replacement takes the
**whole binding**. This example reuses the two-thumb pad above and keeps ArrowUp available.

```js
let preview = null;
function dropDraft() { preview = null; }
const walk = { touch: pad.left, pad: 'leftStick', keys: { up: ['w', 'ArrowUp'], down: 's' } };
const actions = new gs.controls.ActionMap({ walk }, { onReset: dropDraft });
function changeForward(key) {
  actions.bind('walk', { ...walk, keys: { ...walk.keys, up: [key, 'ArrowUp'] } });
}
```

Here `dropDraft` is a game function that clears any custom preview or drag. Omit it if the map owns
all the gesture state. It runs synchronously on `reset()`, a change of context or replacing a binding.
Keep it free of calls back into the map. No release is delivered to finish an interrupted move.
An in-game remap lasts for that map's lifetime. Save a player preference explicitly if it should persist.

### Repeat the one-file check

With W restored, run `node scripts/action-workflow.mjs --pairs=12`. It copies the game into a
temporary one-game project and uses the normal Vite file watcher. It leaves the checkout untouched.
The comparison uses the Bunker file from local `main` at `41792ef1` and the working copy, both on the
current engine. A shallow clone that lacks the original Git object can use `--current-only`.
Add `--webkit` to run the same check in Playwright's desktop WebKit.

In the original, find `keys.has('w')` next to ArrowUp in the movement code. With named actions,
find `walkKeys.up` in the bindings. With either file open, the edit takes the same three steps.
Select `w`, type `i` and save. Each changes one line in the game file. The check also makes the
same deliberate mistake in both versions by changing ArrowUp instead of W. Both checks caught it.
The new binding passed with `ActionMap` turned off, and undo restored the original keys.

The clock starts at the programmatic edit. It includes the file write, Vite reload, a check of the
card revision and the forward movement of the actual player. W, I and ArrowUp each get one update
held and one after release. The script verifies direction and stopping. It excludes finding the
code, typing and waiting for a frame to reach a display.

| Bunker file | Median reload | Median to passing check | Range to pass | Passed |
|---|---:|---:|---:|---:|
| Original on main | 358.6 ms | 379.0 ms | 169.4–1,184.4 ms | 12/12 |
| Current with named actions | 393.9 ms | 420.5 ms | 201.9–648.5 ms | 12/12 |

These automatic checks used Node 26.10.0 and Chromium 159.0.8154.6 on a Mac. The order alternated
over 12 pairs after a warm-up of each file. Both games rebuilt their 3D scene under variable machine
load. An earlier run before the direction check gave the opposite ordering. These results support
repeatability. They do not establish a speed advantage or measure human editing time. The practical
benefit is one place to change keys for both modern and legacy controls.

The workflow also holds a pointer, W and I through the edit. A repeated I must stay ignored until
release, then a new press must move the player. After the timed runs we separated the controller
sticks and checked the current file again in Chromium and desktop WebKit. Both passed, including
uppercase and lowercase letter bindings with the action map disabled.

Use the live check for letter keys. The [replay format](replay.md) deliberately omits typed letters,
physical key codes and analogue signals. It can compare named action flags. For a reproducible
keyboard recording, use the arrows, Space, Enter or Escape where the game receives them.

## Release and interruption

Only a normal `up` should finish a move. On lost capture or pointer cancellation, the host calls
`cancel(id)`. On blur, pause, exit and a live code reload it calls `cancel()`. A game returning its
action map also gets `cancel()` when its logical dimensions change. Drop the relevant draft or aim line here.
The host also clears built-in controls owned by the current card. Returning `false` from an ignored
`down` or `key` tells the host the input did nothing.

For a custom hit area, use `actions.claim('pull', id)` on a successful hit, `actions.setAxis(id, x, y)`
for its logical direction and strength, and `actions.up(x, y, id)` on release. Forward `cancel(id)` to
`actions.cancel(id)`, then clear that finger's preview. Preserve the other thumb. If a table also
tracks the pointer, `table.cancel(id)` drops the table gesture without activating anything.

Read `held`, `pressed`, `released`, `cancelled`, `seconds`, `x` and `y` from `actions.read(name)`.
A cancelled action never reports a release for the interruption. Each edge lasts one update.
`actions.snapshot()` copies the active context and logical actions without device identifiers.
Take snapshots on demand for checks. During play, `read` returns a reusable state object.

## Examples and checks

[Carrom](../src/games/carrom.js) keeps direct striker picking and adds controller and key aim.
Hold Space or A to charge, aim with left or right, then release. X on a keyboard or B on a controller
cancels the charge. [Bunker Breakout](../src/games/bunker-breakout.js) keeps its one-thumb option
and swaps movement and look in left-handed mode. Both use `const { ActionMap = null } = gs.controls`
in `make` so the catalogue sees an optional feature. Older clients keep touch controls. Only hosts with the
new lifecycle can deliver explicit interruption events.

Find the pilot bindings with `node scripts/examples.mjs ActionMap`. Run
`node scripts/kit-test.mjs controls play-input` for state, ownership and alternate bindings. After a bundled
build, `node scripts/action-maps.cjs` exercises the canvas with simultaneous touches, a lost pointer,
a late release, releasing Shift before W, a repeated key after blur, mid-drag and mid-charge remapping, a viewport rotation,
pause, card switch and a Settings change. A simulated standard controller cancels a Carrom charge,
strafes right while turning left in Bunker, pauses, resumes with both sticks held and disconnects.
Add `--webkit` to exercise the same pilots in Playwright’s desktop WebKit.
Both browsers deliver trusted taps. Chromium also sends two browser touches across the centre line
and cancels them together. WebKit uses a mouse for the held drag. Both use synthetic pointer events
for targeted lost capture, individual cancellation and deliberately late releases.
These checks leave physical phone rotation and touch hardware for device testing.

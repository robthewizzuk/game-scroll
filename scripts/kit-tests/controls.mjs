// node scripts/kit-test.mjs controls
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { inspectGame } from '../lib/game-source.mjs';
import { ActionMap, Button, Stick, Gestures, TwoFingers, Keys, route, twoThumb, leftHanded } from '../../src/kit/controls.js';
import { cancelControls, setLeftHanded } from '../../src/kit/control-owner.js';
import { ownedBy, ownedRound, releasePass } from '../../src/kit/cleanup.js';

for (const id of ['carrom', 'bunker-breakout']) {
  const source = readFileSync(new URL('../../src/games/' + id + '.js', import.meta.url), 'utf8');
  const required = inspectGame(source).needs['gamescroll.js'];
  assert.ok(required.includes('controls'));
  assert.equal(required.some(n => ['controls.ActionMap', 'controls.leftHanded'].includes(n)), false, id + ' stays visible to older clients');
}

const store = new Map();
Object.defineProperty(globalThis, 'localStorage', { value: {
  getItem: key => store.get(key) ?? null, setItem: (key, data) => store.set(key, data),
} });
const dt = 1 / 60;
const card = {}, other = {};
const a = ownedBy(card, () => new Stick({ x: 25, y: 50, r: 20 }));
const b = ownedRound(card, () => new Button({ x: 100, y: 50, r: 20 }));
const c = ownedBy(other, () => new Button({ x: 100, y: 50, r: 20 }));
const keys = ownedBy(card, () => new Keys());
const events = [];
const r = ownedBy(card, () => route(a, b, (...args) => events.push(args)));
assert.ok(r.down(25, 50, 0) && r.down(100, 50, 1));
assert.equal(r.down(25, 50, 1), false);
r.move(100, 50, true, 0);
r.move(25, 50, true, 1);
assert.equal(a.x, 1);
assert.equal(b.isDown, true);
c.down(100, 50, 1); keys.key('W', true);
cancelControls(card, 1);
assert.equal(a.x, 1);
assert.equal(b.isDown, false);
assert.equal(b.pressed(), false);
assert.equal(b.released(), false);
assert.equal(r.up(100, 50, 1), false);
assert.equal(c.isDown, true, 'same pointer on another card stays live');
assert.equal(keys.held('w'), true);
r.down(900, 900, 4);
cancelControls(card);
assert.equal(a.active, false);
assert.equal(keys.held('w'), false);
assert.deepEqual(events.map(e => e[0]), ['down'], 'no fallback release on interruption');
releasePass(card); b.down(100, 50, 1);
cancelControls(card);
assert.equal(b.isDown, true, 'the host no longer sees an old pass');

let committed = 0;
const finish = () => committed++;
const one = new Gestures({ tap: finish, doubleTap: finish, swipe: finish, holdEnd: finish });
const two = new TwoFingers({ one, end: finish });
two.down(0, 0, 0); two.cancel(1); two.cancel(0); two.up(0, 0, 0);
two.down(0, 0, 0); two.down(10, 0, 1); two.cancel(1); two.up(0, 0, 0);
assert.equal(two.active, false);
assert.equal(committed, 0);
one.down(1, 1, 1); one.up(1, 1, 1);
assert.equal(committed, 1, 'a new gesture still works after interruption');

setLeftHanded(true);
assert.equal(leftHanded(), true);
assert.equal(store.get('gs_left_handed'), 'true');
const classic = twoThumb(300, 400, { right: ['A'] });
const swapped = twoThumb(300, 400, { right: ['A'], handed: true });
assert.ok(classic.buttons.A.x > 150 && swapped.buttons.A.x < 150);
assert.ok(swapped.down(240, 320, 3));
swapped.move(290, 320, true, 3);
assert.ok(swapped.left.x > 0, 'mirrored roles keep natural axis direction');
assert.ok(swapped.down(swapped.buttons.A.x, swapped.buttons.A.y, 8));
swapped.cancel(8);
assert.ok(swapped.left.active && !swapped.buttons.A.isDown);
setLeftHanded(false); swapped.layout(300, 400);
assert.ok(!swapped.left.active && swapped.buttons.A.x > 150);

const stick = new Stick({ x: 25, y: 50, r: 20 }), button = new Button({ x: 100, y: 50, r: 20 });
const actions = ownedBy(card, () => new ActionMap({
  walk: { touch: stick, keys: { left: ['a', 'ArrowLeft'], right: 'd' }, pad: 'leftStick' },
  jump: { touch: button, keys: ' ', pad: 'a', motion: 'shake' },
  aim: { pad: 'rightStick', motion: 'tilt' },
  pull: {},
  start: { context: 'menu', keys: ' ', pad: 'a' },
  back: { context: ['menu', 'pause'], keys: 'x' },
}));
const physical = { x: 0, y: 0, rx: 0, ry: 0, held: name => name === 'a' && physical.a };
actions.update(dt, physical);
assert.ok(actions.down(25, 50, 10));
assert.ok(actions.down(100, 50, 11));
assert.equal(actions.claim('pull', 10), false);
actions.move(120, 50, true, 10);
actions.update(dt, physical);
assert.equal(actions.read('walk').x, 1);
assert.equal(actions.read('jump').x, 0, 'no button position in logical axes');
assert.ok(actions.pressed('walk') && actions.pressed('jump') && actions.held('jump'));
assert.equal(actions.read('jump').seconds, dt);
const copy = actions.snapshot();
cancelControls(card, 10);
actions.update(dt, physical);
assert.ok(actions.cancelled('walk') && !actions.released('walk'));
assert.equal(actions.read('walk').x, 0);
assert.equal(actions.read('jump').seconds, 2 * dt);
assert.equal(copy.actions.walk.x, 1, 'a snapshot keeps its own values');
assert.ok(!('start' in copy.actions));
assert.deepEqual(JSON.parse(JSON.stringify(copy)), copy);
actions.key(' ', true); physical.a = true; actions.up(100, 50, 11); actions.update(dt, physical);
assert.equal(actions.held('jump'), true);
assert.ok(!actions.pressed('jump') && !actions.released('jump'), 'another source still holds the same action');
actions.key(' ', false); actions.update(dt, physical);
assert.ok(actions.held('jump'));
physical.a = false; actions.update(dt, physical);
assert.ok(actions.released('jump'));
actions.update(dt, physical);
assert.equal(actions.released('jump'), false);

actions.key('A', true); actions.key('a', true); actions.key('d', true); actions.update(dt, physical);
assert.ok(actions.pressed('walk') && actions.read('walk').x === 0);
actions.key('d', false); actions.update(dt, physical);
assert.ok(!actions.pressed('walk') && actions.read('walk').x === -1);
actions.key('a', false); actions.update(dt, physical);
actions.key(' ', true); actions.key(' ', false); actions.update(dt, physical);
assert.ok(actions.pressed('jump') && actions.released('jump') && !actions.held('jump'), 'tap between ticks');
actions.update(dt, physical, { shake: true, tilt: { x: -.25, y: 2 } });
assert.ok(actions.pressed('jump') && actions.read('aim').x === -.25 && actions.read('aim').y === 1);
actions.update(dt, physical, {});
assert.ok(actions.released('jump'));
physical.rx = -.7; actions.update(dt, physical);
assert.equal(actions.read('aim').x, -.7);
actions.update(dt, null);
assert.ok(actions.cancelled('aim') && !actions.released('aim'), 'disconnect interrupts a held axis');

assert.ok(actions.claim('pull', 5));
assert.ok(actions.setAxis(5, .75, -.1));
actions.update(dt); assert.equal(actions.read('pull').x, .75);
actions.cancel(5); actions.update(dt);
assert.equal(actions.up(10, 20, 5), false);
assert.ok(actions.cancelled('pull') && !actions.released('pull'));
actions.claim('pull', 6); actions.cancel(6); actions.update(dt);
assert.ok(actions.cancelled('pull') && !actions.pressed('pull'));
actions.key(' ', true); physical.a = true; actions.update(dt, physical);
actions.setContext('menu'); actions.update(dt, physical);
assert.ok(!actions.held('jump') && !actions.pressed('start'), 'held pad cannot confirm the menu on entry');
assert.equal(actions.key(' ', true), false, 'keyboard repeat cannot confirm the menu on entry');
actions.key(' ', false);
assert.equal(actions.claim('pull', 10), false);
physical.a = false; actions.update(dt, physical);
physical.a = true; actions.update(dt, physical);
assert.ok(actions.pressed('start'));
actions.setContext('pause');
assert.equal(actions.key(' ', true), false);
assert.ok(actions.key('x', true));
actions.update(dt); assert.ok(actions.pressed('back'));
actions.bind('back', { context: 'pause', keys: 'q' });
assert.equal(actions.key('x', true), false);
assert.ok(actions.key('q', true));
actions.update(dt); assert.ok(actions.pressed('back'));
actions.cancel(); actions.update(dt);
assert.ok(actions.cancelled('back') && !actions.released('back'));
actions.key('q', true); actions.setContext('menu'); actions.setContext('pause');
assert.equal(actions.key('q', true), false, 'repeat stays suppressed across several contexts');
actions.cancel();
assert.ok(actions.key('q', true), 'host blur may swallow the original key-up');
let resets = 0, draft = false;
const custom = new ActionMap({ pull: { keys: 'q', pad: 'a', motion: 'shake' } }, {
  onReset() { resets++; draft = false; },
});
assert.equal(resets, 0);
assert.ok(custom.claim('pull', 1));
draft = true;
custom.key('q', true);
physical.a = true;
custom.update(dt, physical, { shake: true });
custom.bind('pull', { keys: ['q', 'i'], pad: 'a', motion: 'shake' });
assert.equal(draft, false, 'discard custom state immediately on replacement');
assert.equal(custom.setAxis(1, .8, 0), false);
assert.equal(custom.up(0, 0, 1), false);
assert.equal(custom.key('q', true), false, 'a repeated key stays blocked even if still in the binding');
custom.update(dt, physical, { shake: true });
assert.ok(!custom.held('pull') && !custom.released('pull'));
physical.a = false;
custom.key('q', false);
custom.update(dt, physical, { shake: false });
assert.ok(custom.key('q', true));
custom.update(dt, physical, { shake: false });
assert.ok(custom.pressed('pull'));
custom.setContext('menu'); custom.setContext('menu');
assert.equal(resets, 2, 'only an actual context change clears a draft');
custom.reset();
assert.equal(resets, 3);

// Combine the host's real key synthesis with a map that reads both sticks.
// Steering with one thumb must not reverse the other thumb's turn.
globalThis.window = new EventTarget();
globalThis.addEventListener = window.addEventListener.bind(window);
const gp = { connected: true, index: 0, id: 'Test pad', axes: [0, 0, 0, 0],
  buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })) };
Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { getGamepads: () => gp.connected ? [gp] : [] } });
const { pollPads, pad: controller } = await import('../../src/kit/gamepad.js');
window.dispatchEvent(new Event('gamepadconnected'));
const dual = new ActionMap({
  walk: { pad: 'leftStick', keys: { up: 'ArrowUp', down: 'ArrowDown' } },
  turn: { pad: 'rightStick', keys: { left: 'ArrowLeft', right: 'ArrowRight' } },
});
const poll = map => {
  const sent = [];
  pollPads((_, key, down) => { sent.push([key, down]); map?.key(key, down); }, null, map);
  map?.update(dt, controller());
  return sent;
};
poll(dual);
gp.axes = [.9, -.7, -.8, 0];
assert.deepEqual(poll(dual), []);
assert.ok(dual.read('walk').x > .8 && dual.read('walk').y > -.8 && dual.read('walk').y < -.6);
assert.ok(dual.read('turn').x < -.7);
gp.buttons[15].pressed = true;
assert.deepEqual(poll(dual), [['ArrowRight', true]], 'the real D-pad is independent');
gp.buttons[15].pressed = false;
assert.deepEqual(poll(dual), [['ArrowRight', false]]);
dual.cancel();
assert.deepEqual(poll(dual), []);
assert.ok(!dual.held('walk') && !dual.held('turn'), 'blur needs a return to neutral');
dual.setContext('menu');
assert.deepEqual(poll(dual), [], 'a deflected stick cannot choose a menu item');
gp.axes.fill(0); poll(dual);
gp.axes[0] = .9;
assert.deepEqual(poll(dual), [['ArrowRight', true]], 'a fresh menu movement still sends arrows');
dual.setContext('game');
assert.deepEqual(poll(dual), [['ArrowRight', false]], 'direct controls release a previous virtual arrow');
assert.ok(!dual.held('turn') && !dual.held('walk'));
gp.connected = false; poll(dual);
gp.connected = true;
assert.deepEqual(poll(null), [['ArrowRight', true]], 'legacy input survives a device change');
gp.axes.fill(0);
assert.deepEqual(poll(null), [['ArrowRight', false]]);
console.log('controls: card ownership, two thumbs, handedness, gesture cancellation, contexts, remapping, combined sources and logical snapshots ok');

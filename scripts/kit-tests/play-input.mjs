import assert from 'node:assert/strict';
import { playInput } from '../../src/play-input.js';
import { playPressed, finishStart } from '../../src/first-play.js';
import { gameVersion, versionGame } from '../../src/game-version.js';
import { ownedBy, release } from '../../src/kit/cleanup.js';
import { trackControl } from '../../src/kit/control-owner.js';

const events = [], tape = [], freed = [], controls = [];
const card = {
  state: 'ready', def: { id: 'demo' }, ahead: new Map(),
  canvas: { releasePointerCapture: id => freed.push(id) },
  replay: { event: (...args) => tape.push(args) },
  game: {
    down: (x, y, id) => { events.push(['down', id]); return x > 0; },
    move: (x, y, pressed, id) => events.push(['move', pressed, id]),
    up: (x, y, id) => events.push(['up', id]),
    cancel: id => events.push(['cancel', id]),
    key: (k, down) => events.push(['key', k, down]),
  },
};
const input = playInput(card);
const control = { cancel: id => controls.push(id) };
ownedBy(card, () => trackControl(control));
const attempt = playPressed(card);
input.down(1, 2, 0);
input.key('W', true);
assert.deepEqual(events, [], 'input while loading must be discarded');
card.state = 'playing';
finishStart(card, 'canvas');
input.down(0, 2, 0);
assert.equal(attempt.input, undefined, 'game rejected the first touch');
input.down(2, 2, 1);
assert.equal(attempt.input, 'pointer');
input.down(2, 2, 1);
card.ahead.set(1, [2, 1]);
input.cancel(1);
input.cancel(1); // pointercancel followed by lostpointercapture
input.move(3, 3, true, 1);
input.up(4, 3, 1);
assert.equal(card.ahead.size, 0);
assert.deepEqual([...input.pointers], [0]);
input.move(3, 3, true, 0);
input.up(4, 3, 0);
input.cancel(0); // released normally
assert.deepEqual(events, [['down', 0], ['down', 1], ['cancel', 1], ['move', true, 0], ['up', 0]]);
assert.deepEqual(freed, [1, 0]);
assert.deepEqual(controls, [1]);
assert.deepEqual(tape.map(e => e[0]), events.map(e => e[0]), 'replay must exclude dropped events');

events.length = 0;
const keyboard = (type, key, code, repeat = false) => input.keyboardLabel({ type, key, code, repeat, isTrusted: true });
input.key(keyboard('keydown', 'W', 'KeyW'), true);
assert.equal(keyboard('keydown', 'w', 'KeyW', true), 'W', 'repeat uses the label captured on press');
assert.equal(input.keyboardLabel({ type: 'keyup', key: 'w', code: 'KeyW', isTrusted: false }), 'w');
assert.equal(keyboard('keyup', 'w', ''), 'w', 'unnamed hardware retains the event label');
input.key(keyboard('keyup', 'w', 'KeyW'), false);
assert.deepEqual(events, [['key', 'W', true], ['key', 'W', false]]);
assert.equal(input.keys.size, 0);
assert.ok(!JSON.stringify(tape).includes('KeyW'), 'physical codes never enter the replay');
keyboard('keydown', 'Shift', 'ShiftLeft'); keyboard('keydown', 'Shift', 'ShiftRight');
assert.equal(keyboard('keyup', 'Shift', 'ShiftLeft'), null);
assert.equal(keyboard('keyup', 'Shift', 'ShiftRight'), 'Shift');
events.length = 0;
input.key('ArrowDown', true, 'pad');
input.key('ArrowDown', true);
input.key('ArrowDown', false, 'pad');
assert.equal(input.keys.size, 1);
input.key('ArrowDown', false);
input.key('ArrowDown', false);
assert.deepEqual(events, [['key', 'ArrowDown', true], ['key', 'ArrowDown', false]]);
input.down(2, 1, 7);
input.key(' ', true);
keyboard('keydown', '!', 'Digit1');
card.paused = true;
input.cancel();
assert.equal(keyboard('keyup', '1', 'Digit1'), '1', 'no label survives a cancelled press');
assert.deepEqual(events.at(-1), ['cancel', undefined], 'no commit on pause');
assert.equal(input.keys.size + input.pointers.size, 0);
card.paused = false;
input.up(3, 2, 7);
input.key(' ', false);
assert.equal(events.length, 5, 'stale releases after resume');
delete card.game.cancel;
let releases = 0;
card.game.key = (_, down) => {
  if (!down) { releases++; input.cancel(); } // legacy handler ends the round
};
input.key(' ', true);
input.cancel();
assert.equal(releases, 1);
release(card);
const old = versionGame({ make() {} }, 'a'.repeat(64));
const newer = versionGame({ make() {} }, 'b'.repeat(64));
assert.equal(gameVersion({ ...old }), 'a'.repeat(64));
assert.equal(gameVersion(newer), 'b'.repeat(64));
assert.equal(gameVersion(versionGame({ make() {} }, null, 'abcd')), 'file:abcd');
assert.equal(gameVersion({}), '');

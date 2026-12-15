import assert from 'node:assert/strict';
import { ownedBy, release, onRelease } from '../../src/kit/cleanup.js';
import { knobs, tweak, setKnobs } from '../../src/kit/tweak.js';

globalThis.window = globalThis;
globalThis.addEventListener ||= () => {};
const { runReplay, captureInputs } = await import('../../src/replay-session.js');
const hash = 'a'.repeat(64), ctx = {};
const spec = { speed: [2, 1, 9], hard: false, mode: ['a', 'a', 'b'], tint: '#abc', notes: 'secret', fire() {} };
const speed = n => ({ 'Feel.speed': n });
let disposed = 0, freed = 0;
const def = {
  id: 'tunable', w: 180, h: 320, tick: 60,
  make(api) {
    onRelease(() => freed++);
    const k = tweak('Feel', spec);
    let x, random, other;
    return {
      reset() { x = k.speed; random = Math.random(); other = tweak('Feel', spec); },
      down() { x += 10 * k.speed; },
      up() { x += 100 * k.speed; },
      update() { x += other.speed; random += Math.random(); api.score(x); },
      replayFields: ['x', 'random'],
      inspect() { return { x, random, notes: k.notes }; },
      draw() { Math.random(); },
      dispose() { disposed++; },
    };
  },
};
const card = { def };
const playing = ownedBy(card, () => tweak('Feel', spec));
setKnobs(def.id, speed(7));
const live = knobs(def.id);
let late;
const draws = [];
const captured = await runReplay(def, { hash, ctx, ticks: 1, seed: 9, knobs: speed(3), onDraw: (_, i) => draws.push(i),
  async drive(session) {
    late = session;
    const { game, update, draw, setKnobs, knobs } = session;
    assert.equal(game.inspect().x, 3);
    assert.equal(knobs()[0].value, 3);
    const recording = captureInputs({ seed: 9, checks: true, knobs });
    assert.throws(() => setKnobs({ ...speed(9), 'Feel.unknown': 1 }), /knob/);
    assert.equal(knobs()[0].value, 3);
    assert.throws(() => update([['dispose']]), /frame/);
    assert.throws(() => update([], .3), /fixed/);
    for (const n of [3, 4, 5]) {
      setKnobs(speed(n));
      const taps = [['down', 1, 2, 0], ['up', 1, 2, 0]];
      for (const e of taps) recording.event(...e);
      const dt = update(taps);
      await Promise.resolve();
      recording.frame(dt, game, session.score);
      draw();
    }
    assert.equal(session.score, 3 + 111 * 12);
    assert.equal(session.over || session.won, false);
    setKnobs(speed(8)); recording.event('down', 1, 2, 0); // No update yet.
    return recording.data();
  },
});
assert.equal(disposed, 1); assert.equal(freed, 1);
assert.throws(late.draw, { name: 'AbortError' }); assert.throws(late.update, { name: 'AbortError' });
assert.deepEqual(draws, [0, 1, 2, 3]);
assert.deepEqual(captured.knobs, { ...speed(3), 'Feel.hard': false, 'Feel.mode': 'a', 'Feel.tint': '#abc' });
assert.deepEqual(captured.knobChanges, [[1, 0, speed(4)], [2, 0, speed(5)]]);
assert.ok(!/notes|secret|fire/.test(JSON.stringify(captured)));
const recorded = await runReplay(def, { hash, ctx, ...captured });
assert.equal(recorded.ok, true);
const tape = structuredClone(recorded.tape), opts = { hash, ctx, tape };
const matched = await runReplay(def, { ...opts, hz: 120 });
assert.equal(matched.ok, true);
assert.deepEqual(matched.tape, tape);
const diff = await runReplay(def, { ...opts, overrides: speed(3) });
assert.equal(diff.ok, false);
assert.equal(diff.tick, 1); assert.equal(diff.expected.score - diff.actual.score, 111);
assert.deepEqual(tape, recorded.tape);
const before = await runReplay(def, { ...opts, overrides: speed(4) });
assert.equal(before.tick, 0); assert.equal(before.actual.score - before.expected.score, 112);
const compatible = await runReplay(def, { ...opts, overrides: { 'Feel.mode': 'b' } });
assert.equal(compatible.ok, true); assert.equal(compatible.tape.knobs['Feel.mode'], 'b');
assert.equal((await runReplay(def, { ...opts, tape: compatible.tape })).ok, true);
const base = await runReplay(def, { hash, ctx, ticks: 2 });
assert.equal(base.tape.knobs['Feel.speed'], 2);
delete base.tape.knobs; delete base.tape.knobChanges;
assert.equal((await runReplay(def, { hash, ctx, tape: base.tape })).ok, true);

// Interleaved knob changes are tied to the number of events already delivered in the tick.
let state = speed(2);
const interleaved = captureInputs({ knobs: () => state });
state = speed(3); interleaved.event('down', 2, 2, 999);
state = speed(4); interleaved.event('up', 2, 2, 999);
state = speed(5); interleaved.frame(1 / 60);
const first = await runReplay(def, { hash, ctx, ...interleaved.data() });
assert.equal(first.final.score, 2 + 30 + 400 + 5);
const pinned = await runReplay(def, { hash, ctx, ...interleaved.data(), overrides: speed(7) });
assert.equal(pinned.final.score, 7 + 70 + 700 + 7);
assert.deepEqual(pinned.tape.knobChanges, []);
assert.equal((await runReplay(def, { hash, ctx, tape: pinned.tape })).ok, true);

for (const overrides of [
  speed(NaN), speed(true), speed(-1), speed(100), speed('5'), { speed: 1 }, { 'Feel.notes': 'x' },
  { 'Feel.__proto__': 1 }, { 'Feel.constructor': 2 }, { 'Feel.mode': 'unknown' }, { 'Feel.tint': '#xyz' },
  Object.fromEntries(Array.from({ length: 129 }, (_, i) => ['Feel.x' + i, 0])),
]) await assert.rejects(runReplay(def, { ...opts, overrides }), /knob/);
for (const knobChanges of [
  [[0, 3, speed(3)]], [[1, -1, speed(1)]], [[1, 0, {}]], [[3, 0, speed(2)]],
  [[1, 1, speed(4)], [1, 1, speed(2)]], [[2, 0, speed(4)], [1, 0, speed(2)]],
  [[0, 0, { 'Feel.notes': 'secret' }]], [[0, 0, speed(200)]], Array(4097).fill(null),
]) await assert.rejects(runReplay(def, { ...opts, tape: { ...tape, knobChanges } }), /knob/);
const bad = captureInputs({ knobs() { throw Error('picker'); } });
bad.frame(.1); assert.throws(bad.data, /limits/);
const options = ['🌈'.repeat(32), '⚽'.repeat(32)];
let choice = 0;
const long = captureInputs({ knobs: () => [{ folder: 'Feel', key: 'theme',
  from: options[0], choices: options, value: options[choice] }] });
for (let i = 0; i < 2400; i++) { choice ^= 1; long.frame(1 / 60); }
assert.throws(long.data, /limits/, 'edit budget counts encoded bytes');
assert.deepEqual(knobs(def.id), live);
assert.equal(playing.speed, 7);
const leave = new AbortController();
let cardSession;
const waiting = runReplay(def, { hash, ctx, ticks: 1, signal: leave.signal, drive(s) { cardSession = s; return new Promise(() => {}); } });
const count = freed;
leave.abort();
await assert.rejects(waiting, { name: 'AbortError' });
assert.equal(freed, count + 1);
assert.throws(cardSession.update, { name: 'AbortError' });
assert.throws(() => cardSession.setKnobs(speed(2)), { name: 'AbortError' });
release(card);
console.log('replay knobs and interactive game lifetime ok');

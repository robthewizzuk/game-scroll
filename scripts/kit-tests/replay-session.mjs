import assert from 'node:assert/strict';
import { tick, beforeDraw, runTicks } from '../../src/kit/tick.js';
import { ActionMap } from '../../src/kit/actions.js';
import { isolatedApi } from '../../src/play-isolation.js';
import { ownOnDraw } from '../../src/kit/cleanup.js';
import { versionGame } from '../../src/game-version.js';

globalThis.window = globalThis;
globalThis.addEventListener ||= () => {};
let writes = 0;
Object.defineProperty(globalThis, 'localStorage', { value: { getItem: () => null, setItem() { writes++; } } });
const { runReplay, captureInputs } = await import('../../src/replay-session.js');
const { replayText } = await import('../../src/replay-tape.js');
const { inspectCard } = await import('../../src/inspect-state.js');

const card = {}, hash = 'c'.repeat(64), ctx = {};
runTicks(card, 60, 1 / 30, () => {});
const saved = [tick.count, tick.world, tick.alpha, Math.random, performance.now, Date.now];
const isolated = isolatedApi(300, {});
const slot = { x: [1] };
assert.equal(isolated.saveLocal(slot), true); slot.x[0] = 2;
assert.deepEqual(isolated.loadLocal(), { x: [1] });
assert.equal(isolated.load('empty'), 'empty');
assert.equal(isolated.save('🔥'.repeat(2500)), false);
isolated.brains.player.write('skill', 3, 1);
assert.deepEqual(isolatedApi(300, {}).brains.player.read(), {});
assert.equal((await isolated.location()).real, false);
let calls = 0;
const game = {
  id: 'test', w: 100, h: 100, tick: 60,
  make(api) {
    if (!calls++) throw Object.assign(Error('Loading'), { kitLoading: Promise.resolve() });
    assert.equal(api.load('none'), 'none'); assert.equal(api.loadLocal('none'), 'none');
    assert.equal(api.brains.load('X'), null); assert.deepEqual(api.brains.player.read(), {});
    api.save({ untouched: true }); api.saveLocal({ untouched: true }); api.brains.save('X', 'learned');
    api.brains.player.write('skill', .6, 1);
    let x = 0, r, t;
    const actions = new ActionMap({ pick: {} });
    return {
      reset() { r = Math.random(); },
      down(px, y, id) { x += px; actions.claim('pick', id); },
      key(k, down) { if (down && k === 'ArrowRight') x++; },
      cancel(id) { actions.cancel(id); },
      update(dt) {
        actions.update(dt);
        x += Math.random();
        t = performance.now();
        if (tick.count === 4) tick.slow(.5, { for: 1 });
        api.score(tick.count);
      },
      draw() { for (let i = 0; i < 10; i++) Math.random(); },
      actions,
      replayFields: ['x', 'r', 'time', 'world'],
      inspect() { return { x, r, time: t, world: tick.world, private: 'do not store', id: 834627 }; },
    };
  },
};
const input = captureInputs({ seed: 15 });
input.event('key', 'q', true); input.event('key', 'some notes', true);
input.frame(1 / 60);
input.event('down', 3, 4, 78891); input.event('down', 6, 7, 10323);
input.frame(1 / 60);
input.event('move', 5, 5, true, 78891); input.event('cancel', 78891);
input.frame(1 / 60);
input.event('cancel'); input.event('up', 5, 4, 10323);
input.event('key', 'ArrowRight', true, 'pad:123');
for (let i = 0; i < 9; i++) input.frame(1 / 60);
const plan = input.data();
assert.deepEqual(plan.inputs, [[1, 'down', 3, 4, 0], [1, 'down', 6, 7, 1], [2, 'move', 5, 5, true, 0], [2, 'cancel', 0], [3, 'cancel'], [3, 'key', 'ArrowRight', true]]);
const recorded = await runReplay(game, { ...plan, hash, ctx, hz: 30 });
assert.equal(recorded.tick, 11); assert.equal(recorded.draws, 7);
const { tape } = recorded;
assert.equal(tape.checks[1][1].actions.flags.pick, 3);
assert.equal(tape.checks[2][1].actions.flags.pick, 8);
assert.equal(tape.checks[11][1].simulation.time, 1000 + (11 / 60) * 1000);
assert.equal(tape.checks[0][1].simulation.world, 1 / 60, 'inspection reads the replay clock');
assert.ok(tape.checks[11][1].simulation.world > .1);
assert.ok(tape.checks[11][1].simulation.world < .20);
assert.ok(!/private|notes|834627|pad:123|78891|10323|learned|untouched/.test(JSON.stringify(tape)));
const playback = await runReplay(game, { hash, ctx, hz: 120, tape: structuredClone(tape) });
assert.equal(playback.ok, true); assert.equal(playback.draws, 25);
assert.deepEqual(playback.tape, tape);
const altered = structuredClone(tape); altered.inputs[0][2]++;
const mismatch = await runReplay(game, { hash, ctx, tape: altered });
assert.equal(mismatch.ok, false); assert.equal(mismatch.tick, 1);
assert.equal(mismatch.actual.simulation.x, mismatch.expected.simulation.x + 1);
for (const [key, value] of Object.entries({
  hash: '0'.repeat(64), engine: 'wrong', game: 'other', format: 0, algorithm: 'x', streams: {}, inputVersion: 100,
  rate: 30, dts: [0], checks: [], ticks: 999999, width: 65536,
  inputs: [[0, 'dispose']],
})) await assert.rejects(runReplay(game, { hash, ctx, tape: { ...tape, [key]: value } }), /replay/i);
for (const inputs of [[[0, 'key', 'a', true]], [[0, 'down', 1, 1, 1090]], [[1, 'cancel'], [0, 'cancel']], [[0, 'constructor']]])
  await assert.rejects(runReplay(game, { hash, ctx, tape: { ...tape, inputs } }), /replay/i);
for (const forbidden of [
  { notes: 'do not echo text' }, { won: 'yes' }, { simulation: { id: 'player' } },
  { simulation: { nested: { more: 123 } } }, { simulation: { ball: Array(129).fill(0) } },
  { actions: { context: 'play', flags: { pick: 16 } } },
]) await assert.rejects(runReplay(game, { hash, ctx, tape: { ...tape, checks: [[0, { score: 0, ...forbidden }]] } }), /check/);
const sample = { x: Array(128).fill(123456789) };
const oversized = Array.from({ length: 1800 }, (_, i) => [i, { score: i, simulation: sample }]);
await assert.rejects(runReplay(game, { hash, ctx, ticks: oversized.length, checks: oversized }), /2 MiB/);
assert.deepEqual(JSON.parse(replayText(tape)),tape);
assert.throws(() => replayText({ units: '⚽'.repeat(1800000) }), /5 MiB/);
for (const device of [{uses:['motion']},{location:'precise'}])
  await assert.rejects(runReplay({ ...game, ...device }, { hash, ctx, tape }), /device/);
const broken = { ...game, make() { return { reset() {}, update() { throw Error('test crash'); } }; } };
await assert.rejects(runReplay(broken, { hash, ticks: 2, hz: 0 }), /test crash/);
const variable = { ...game, tick: undefined, make() { let x = 0; return {
  reset() {}, update(dt) { x += dt; }, inspect() { return { x }; }, replayFields: ['x'],
}; } };
const v = await runReplay(variable, { hash, ticks: 2, rate: 0, dts: [.1, .2], hz: 0 });
assert.deepEqual(v.final.simulation, { x: .1 + .2 });
const live = captureInputs({ checks: true });
live.frame(.1, { replayFields: ['x'], inspect: () => ({ x: .1 }) }, 0);
live.frame(.2, { replayFields: ['x'], inspect: () => ({ x: 1 }) }, 0);
assert.equal((await runReplay(variable, { hash, hz: 0, ...live.data() })).tick, 1);
const interrupted = new AbortController();
await assert.rejects(runReplay(game, { hash, ctx, ticks: 3, signal: interrupted.signal, onTick() { interrupted.abort(); } }), { name: 'AbortError' });
const leaving = new AbortController();
let finish, attempts = 0;
const shared = new Promise(resolve => { finish = resolve; });
const stalled = { ...game, make() { attempts++; throw { kitLoading: shared }; } };
const waiting = runReplay(stalled, { hash, ticks: 1, hz: 0, signal: leaving.signal });
leaving.abort();
assert.equal(await Promise.race([waiting.catch(e => e.name), new Promise(resolve => setImmediate(resolve))]), 'AbortError');
finish('another card');
assert.equal(await shared, 'another card');
assert.equal(attempts, 1);

// A reset can discover a missing kit after it already created resources.
// Close that game once before retrying, and give the next one a new clock.
const disposed = [];
let setups = 0;
const lazyReset = { ...game, make() {
  const pass = ++setups;
  return {
    reset() {
      if (pass === 1) {
        tick.slow(.1, { in: 0 });
        throw { kitLoading: Promise.resolve() };
      }
      assert.deepEqual(disposed, pass === 2 ? [1] : [1, 2]);
      assert.equal(tick.slowed, false);
    },
    update() {},
    dispose() { disposed.push(pass); },
    replayFields: ['n', 'world', 'time'],
    inspect() { return { n: tick.count, world: tick.world, time: performance.now() }; },
  };
} };
const captured = await runReplay(lazyReset, { hash, ticks: 1, hz: 0, drive(player) {
  const capture = captureInputs({ checks: true });
  for (let i = 0; i < 3; i++) player.captureFrame(capture, player.update());
  const scene = inspectCard(player.owner, player.sample).scene;
  assert.deepEqual({ ...scene }, { n: 3, world: .05, time: 1050 }, 'Studio reads the recording clock');
  assert.equal(player.sample(() => Math.random()), player.sample(() => Math.random()));
  assert.equal(tick.count, saved[0], 'Studio leaves the live clock alone');
  return capture.data();
} });
assert.deepEqual(disposed, [1, 2]);
assert.deepEqual(captured.checks[2][1].simulation, { n: 3, world: 3 / 60, time: 1050 });
assert.equal((await runReplay(lazyReset, { hash, hz: 0, ...captured })).ok, true);
assert.deepEqual(disposed, [1, 2, 3]);
let freed = 0;
const view = { free() { freed++; } };
await runReplay({ ...game, make() { return {
  reset() {}, update() {}, draw() { ownOnDraw(view); },
}; } }, { hash, ctx, ticks: 4 });
assert.equal(freed, 1, 'a view first seen during replay drawing follows the replay owner');
const slowStart = { ...game, make() { return {
  reset() {}, draw() {}, down() { tick.slow(.5, { in: 0 }); }, update() {},
  replayFields: ['world'], inspect() { return { world: tick.world }; },
}; } };
const start = await runReplay(slowStart, { hash, ctx, ticks: 1, inputs: [[0, 'down', 2, 3, 0]] });
assert.equal(start.final.simulation.world, 1 / 120);
assert.equal((await runReplay(slowStart, { hash, hz: 0, tape: start.tape })).ok, true,
  'the first input sees the same clock with or without a display');

// A maker's copy owns its top-level width, random setup and other module
// locals. Replaying a portrait case cannot move the live wide game.
function fresh() {
  let width = 100, n = 0;
  const choice = Math.random();
  return { id: 'fresh', w: 100, h: 140, make() { return {
    reset() {}, update() { n++; }, resize(w) { width = w; },
    replayFields: ['width', 'n', 'choice'], inspect() { return { width, n, choice }; },
  }; } };
}
const original = versionGame(fresh(), hash, null, fresh);
const wide = original.make();
wide.resize(700); wide.update();
const portrait = await runReplay(original, { ticks: 3, hz: 0 });
assert.equal(portrait.final.simulation.width, 100);
assert.equal(portrait.final.simulation.n, 3);
assert.equal((await runReplay({ ...original }, { tape: portrait.tape, hz: 0 })).ok, true);
assert.equal(wide.inspect().width, 700);
assert.equal(wide.inspect().n, 1);
await assert.rejects(runReplay(original, { hash: 'e'.repeat(64), ticks: 1, hz: 0 }), /hash/);

// Finishing or awarding a win one tick early is a mismatch even when the
// score never moves and the game has no custom observations.
const outcome = (winAt, overAt) => ({ id: 'outcome', w: 100, h: 100, make(api) {
  let i = 0;
  return { reset() {}, update() { if (i === winAt) api.win(); if (i === overAt) api.over(); i++; } };
} });
const checks = await runReplay(outcome(2, 4), { ticks: 5, hz: 0, hash });
assert.deepEqual(checks.tape.checks, [
  [0, { score: 0 }], [2, { score: 0, won: true }], [4, { score: 0, won: true, over: true }],
]);
for (const [winAt, overAt, at] of [[1, 4, 1], [2, 3, 3], [2, 5, 4]]) {
  const result = await runReplay(outcome(winAt, overAt), { tape: checks.tape, hz: 0, hash });
  assert.equal(result.ok, false);
  assert.equal(result.tick, at);
  assert.notDeepEqual(result.expected, result.actual);
}
const goal = { ...original, make(api) { return { reset() {}, update() { api.score(1); api.score(NaN); } }; }, goal: 1 };
assert.deepEqual((await runReplay(goal, { ticks: 1, hz: 0, hash })).final, { score: 1, won: true });
assert.equal(writes, 0);
beforeDraw(card, 60);
assert.deepEqual([tick.count, tick.world, tick.alpha, Math.random, performance.now, Date.now], saved);
console.log('replay session ok');

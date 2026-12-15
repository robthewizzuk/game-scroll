import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { inspectGame } from '../lib/game-source.mjs';
import { Things, Node, Signals, timed } from '../../src/kit/things.js';
import { Scenes } from '../../src/kit/rounds.js';
import { Recorder, Replayer } from '../../src/kit/replay.js';
import { ownedBy, ownedRound, release, roundLifetime } from '../../src/kit/cleanup.js';

for (const id of ['block-fit', 'merge-drop']) {
  const source = readFileSync(new URL('../../src/games/' + id + '.js', import.meta.url), 'utf8');
  const { needs, optional } = inspectGame(source);
  assert.ok(needs['gamescroll.js'].includes('things.Things'));
  assert.ok(optional.includes('gs.things.timed') && !needs['gamescroll.js'].includes('things.timed'), 'old clients can load ' + id);
}

const events = new Signals(), a = {}, b = {};
const makeWorld = owner => ownedBy(owner, () => ownedRound(owner, () => new Things()));
let closed = 0;
const actor = ({ x = 0 } = {}, cleanup) => {
  const body = { x, history: [] };
  events.on('step', n => { body.x += n; body.history.push(body.x); });
  cleanup(() => closed++);
  return body;
};
const left = makeWorld(a), right = makeWorld(b);
const one = left.spawn(actor, { x: 2 }, 'player'), two = right.spawn(actor, { x: 6 }, 'player');
events.emit('step', 3);
assert.deepEqual(one.history, [5]); assert.deepEqual(two.history, [9]);
left.kill(one); left.kill(one); left.sweep();
assert.equal(left.count(), 0); assert.equal(left.pool.size, 0, 'no closures in the reuse pool');
events.emit('step', 2);
assert.deepEqual(one.history, [5]); assert.deepEqual(two.history, [9, 11]);
assert.equal(closed, 1);
assert.equal(roundLifetime(a).drops.size, 1, 'only the main round detach callback remains');
for (let i = 0; i < 200; i++) {
  left.spawn(actor); left.clear();
  assert.equal(roundLifetime(a).drops.size, 1);
}
assert.equal(closed, 201);
assert.throws(() => left.spawn((data, cleanup) => {
  cleanup(() => closed++); events.on('step', () => assert.fail('partial instance still live')); throw Error('bad factory');
}), /bad factory/);
assert.throws(() => left.spawn(() => null), /fresh object/);
assert.throws(() => left.spawn(async () => { throw Error('bad async factory'); }), /synchronously/);
assert.throws(() => left.spawn(() => two), /already in use/);
assert.equal(closed, 202);
const last = left.spawn(actor);
makeWorld(a);
events.emit('step', 1);
assert.equal(last.x, 0); assert.equal(two.x, 12);
assert.throws(() => left.spawn(actor), /released/);
release(a); release(b);
events.emit('step', 10);
assert.equal(two.x, 12); assert.equal(closed, 204);

const order = [];
let stop;
events.on('ordered', () => { order.push(1); stop(); });
stop = events.on('ordered', () => order.push(2));
events.emit('ordered'); events.clear('ordered'); events.emit('ordered');
assert.deepEqual(order, [1], 'removed handlers cannot run later in the same dispatch');

// A callback can install a listener long after the factory returned.
const later = [], late = name => events.on('later', () => later.push(name));
const objects = new Things();
const moving = objects.spawn(() => ({ update() { late('object'); } }));
objects.update(.1);
const changing = new Scenes({
  redirect: { enter(s) { s.go('active'); } },
  active: () => ({
    update() { late('update'); }, draw() { late('draw'); },
    down() { late('input'); return true; },
    up(x, s) { s.go('end'); },
  }),
  end: {},
}, 'redirect');
assert.equal(changing.name, 'active', 'a standalone entry can redirect');
changing.update(.1); changing.draw(null);
assert.equal(changing.input('down', 1), true);
events.emit('later');
assert.deepEqual(later, ['object', 'update', 'draw', 'input']);
objects.kill(moving);
changing.input('up', 2);
assert.equal(changing.name, 'end');
later.length = 0; events.emit('later');
assert.deepEqual(later, [], 'input, update and draw listeners end with their instance');
objects.spawn(() => ({ update(dt, list) { list.clear(); } }));
objects.spawn(() => ({ update() { assert.fail('updated an object after clear'); } }));
objects.update(.1);
const cancelled = {}, early = makeWorld(cancelled);
assert.throws(() => early.spawn(() => { release(cancelled); return {}; }), /released/);
assert.equal(early.count(), 0);

const owner = {};
const root = ownedRound(owner, () => new Node({ x: 10 }));
const indexed = root.spawn(() => { late('node'); return {}; });
objects.add(indexed, 'lookup'); objects.clear(); events.emit('later');
assert.deepEqual(later, ['node'], 'adding a tree node to a lookup list does not transfer ownership');
root.remove(indexed);
assert.throws(() => root.spawn(() => {
  late('broken');
  return { update() { throw Error('bad transform'); } };
}), /bad transform/);
assert.equal(root.children.length, 0);
events.emit('later');
assert.deepEqual(later, ['node']);
const arm = root.spawn(() => ({ x: 4 }));
const other = root.add(new Node({ x: 5 }));
const marker = arm.spawn(({ x }) => {
  const child = new Node({ x, history: [] });
  events.on('step', n => { child.x += n; child.history.push(child.x); });
  return child;
}, { x: 1 });
assert.equal(marker.wx, 15);
marker.attach(other);
root.remove(arm);
events.emit('step', 3);
assert.deepEqual(marker.history, [3], 'a reparented node keeps its subscriptions');
root.remove(other);
events.emit('step', 4);
assert.deepEqual(marker.history, [3], 'removing the subtree releases its listeners');
assert.throws(() => root.add(root), /itself/);
assert.throws(() => root.spawn(() => {
  new Node().spawn(() => {
    events.on('partial', () => assert.fail('unfinished nested node still subscribed'));
    return new Node();
  });
  throw Error('unfinished tree');
}), /unfinished tree/);
events.emit('partial');
release(owner);

const flow = [];
const specs = {
  intro: { enter() { events.on('tap', () => flow.push('intro')); } },
  play({ n }, cleanup) {
    cleanup(() => flow.push('cleanup'));
    let value = n;
    events.on('tap', () => flow.push(++value));
    return { exit() { flow.push('exit'); } };
  },
};
const game = new Scenes(specs, 'intro');
events.emit('tap');
game.go('play', { data: { n: 1 }, fade: 1 });
game.update(.4); events.emit('tap');
game.update(.2); events.emit('tap');
game.go('play', { data: { n: 10 } }); events.emit('tap');
game.after(.1, 'intro'); game.clear(); game.update(1); events.emit('tap');
assert.deepEqual(flow, ['intro', 'intro', 2, 'exit', 'cleanup', 11, 'exit', 'cleanup']);
const fail = new Scenes({ broken: { enter() { events.on('tap', () => assert.fail('failed entry')); throw Error('bad scene'); } } });
assert.throws(() => fail.go('broken'), /bad scene/);
assert.throws(() => new Scenes({ bad: async () => {
  events.on('tap', () => assert.fail('asynchronous scene left a subscription'));
  throw Error('bad async scene');
} }, 'bad'), /synchronously/);
await new Promise(resolve => setImmediate(resolve));
events.emit('tap');

// Play the same recipe in two rounds from a compact recording. No per-instance state is shared.
const flash = timed(.35), tape = new Recorder({ seed: 7 });
for (let i = 0; i < 35; i++) { if (i === 1 || i === 8) tape.event('down', i, 10, 0); tape.frame(1 / 60); }
function run() {
  const list = new Things(), play = new Replayer(tape.compact()), history = [];
  const target = {
    down(x, y) { list.spawn(flash, { x, y }, 'spark'); },
    update(dt) { list.update(dt); history.push(list.list.map(t => [t.x, t.life])); },
  };
  while (!play.done) play.step(target);
  return history;
}
const first = run();
assert.equal(first[10].length, 2); assert.equal(first.at(-1).length, 0);
assert.notEqual(first[10][0][1], first[10][1][1]);
assert.deepEqual(first, run());
console.log('recipes, scoped signals, replay and teardown ok');

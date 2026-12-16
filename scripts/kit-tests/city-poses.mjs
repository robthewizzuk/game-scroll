// node scripts/kit-test.mjs city-poses
import assert from 'node:assert/strict';
import { Group, PerspectiveCamera } from 'three';
import { City, People, Traffic, layout } from '../../src/kit/city.js';
import { fullStep } from '../../src/kit/city-life.js';
import { HDView } from '../../src/kit/hd3d.js';
import { rng } from '../../src/kit/math.js';
import { person } from '../../src/kit/poses.js';
import { actorSnapshots } from '../../src/kit/actor-inspect.js';
import { ownedRound, release } from '../../src/kit/cleanup.js';
import { PROF, take } from '../../src/kit/prof.js';

const dt = 1 / 60;
const plan = layout({ seed: 7, blocks: 5, style: 'downtown' });
function twin() {
  const body = person({ hair: null });
  body.face.look = () => {};
  const rig = body.rig, update = rig.update;
  rig.samples = [];
  rig.update = function (elapsed, options) {
    this.samples.push(elapsed);
    return update.call(this, elapsed, options);
  };
  return body;
}
function street(farPoses, max = 20) {
  const cam = new PerspectiveCamera(62, 9 / 16, .3, 175);
  cam.position.y = 1; cam.updateMatrixWorld();
  const view = {
    cam, fit: HDView.prototype.fit, render: HDView.prototype.render,
    resumeResources() {}, draw3d() {}, // stop at the renderer boundary
  };
  const city = {
    seed: 7, view, plan, group: new Group(), focus: { x: 14, z: 0 }, hy: () => 0, ground: () => 0, glow: null,
    opts: { crowd: true, brollies: false, farPoses },
    sharedCrowd: {
      folk: [{ twin }], sizes: [1], kinds: [{ plan: { walk: {}, idle: {} } }],
      add(o) { return o; }, remove() {},
    },
  };
  const people = city.people = new People(city, 20);
  people.fullMax = max; people.radius = 500; people.spread = 500;
  const card = {};
  function reset() {
    ownedRound(card, () => people.reset(city.focus));
    people.pickT = 0;
    // Close to camera, visible, near player, on phone, hurrying, changing direction,
    // then eligible walkers behind and well outside the narrower portrait frame.
    const positions = [[1, 1], [0, -14], [14, 0], [0, 14], [1, 14], [2, 14], [-2, 14], [-12, -8]];
    people.list.forEach((p, i) => {
      const [x, z] = positions[i] || [(i - 14) / 2, 14];
      Object.assign(p, { x, z, h: 1 });
    });
    people.list[3].act = { move: 'phone' };
    people.list[4].panic = 1;
    people.list[5].free = { x: 0, z: 0 };
  }
  reset();
  return { city, view, people, card, reset };
}

function tick({ people }, seconds = dt) {
  for (const p of people.list) { p.x += .01; p.heading += .01; }
  fullStep(people, seconds);
}
function rules({ people }) {
  return [...people.fulls].map(p => {
    const { body, react, speed, rigTick, rigDt } = p.full;
    return [p.id, body.position.toArray(), body.rotation.y, speed, rigTick, rigDt, react.t, react.state, react.u.x, react.u.z];
  });
}
const elapsed = f => f.body.rig.samples.reduce((a, b) => a + b, 0);

// One detailed passer-by on a phone. The closest person is behind the
// camera, the next is off to the side and the third is in the picture.
{
  const s = street(true, 1), { city, people, view } = s;
  city.opts.lean = true;
  const [behind, side, front] = people.list;
  Object.assign(behind, { x: 0, z: 2 });
  Object.assign(side, { x: 4, z: 0 });
  Object.assign(front, { x: 0, z: -5 });
  tick(s);
  assert.equal(people.fulls.size, 1);
  assert.ok(front.full && !behind.full && !side.full);
  assert.equal(people.members[0].hide, false, 'the other walkers remain in the crowd');
  front.z = -15;
  view.cam.lookAt(0, 1, 10); view.cam.updateMatrixWorld();
  people.pickT = 0;
  tick(s);
  assert.ok(behind.full && !front.full, 'after turning, the new foreground walker gets the slot');
  release(s.card);
}

const normal = street(false), test = street(true), phone = street(true, 3);
const { card, city, view, people } = test;
assert.ok(!normal.people._poses && !phone.people._poses);
assert.equal(actorSnapshots(phone.card).length, 0);
for (let i = 0; i < 6; i++) tick(phone);
assert.ok(!phone.view._cityPoses);

PROF.on = true;
for (let i = 1; i <= 4; i++) {
  tick(normal); tick(test);
  assert.deepEqual(rules(test), rules(normal), 'movement and reactions on the original ticks');
  if (i < 4) assert.ok(!view._cityPoses, 'never defer the first pose');
}
PROF.on = false;
const spans = {}; take(spans);
assert.ok('AI jobs' in spans);
const [group] = actorSnapshots(card);
assert.equal(group.name, 'Street poses');
assert.deepEqual([group.tick, group.counts.distant, group.counts.distantQueue], [4, 1, 13]);
const waiting = group.agents.filter(a => a.pending.includes('distant')).map(a => a.id);
assert.deepEqual(waiting.sort((a, b) => a - b), people.list.slice(7).map(p => p.id));
const compare = i => {
  const a = normal.people.list[i].full.body.rig, b = people.list[i].full.body.rig;
  assert.deepEqual(b.samples, a.samples, 'same pose times for person ' + i);
  assert.deepEqual(b.parts.legL.rotation.toArray(), a.parts.legL.rotation.toArray());
};
for (let i = 0; i < 7; i++) compare(i);

// The game sets its final camera in draw after updating its city. Fit the wider
// screen and cut round without manually refreshing the camera's world matrix.
assert.ok(people.list[7].full.poseDt);
view.render(null, 1600, 900);
compare(7);
assert.ok(people.list[8].full.poseDt);
view.cam.lookAt(0, 1, 10);
view.draw3d = () => {
  for (let i = 8; i < 20; i++) compare(i);
};
view.render(null, 900, 1600);
assert.equal(view._cityPoses.size, 0);
assert.deepEqual(rules(test), rules(normal), 'a camera cut never updates reactions twice');
view.cam.lookAt(0, 1, -10); view.cam.updateMatrixWorld();
for (let i = 0; i < 32; i++) {
  tick(normal); tick(test);
  assert.deepEqual(rules(test), rules(normal));
  for (const [j, p] of people.list.entries()) {
    assert.ok(p.full.poseDt <= 2 * dt, 'at most one deferred sample');
    assert.ok(Math.abs(elapsed(p.full) + p.full.poseDt - elapsed(normal.people.list[j].full)) < 1e-9);
  }
}
assert.ok(people.list[8].full.body.rig.samples.length < normal.people.list[8].full.body.rig.samples.length);

// No cross-card observer, leaked view check, retained jobs, or duplicate
// inspector groups when the same city starts another round.
assert.equal(view._cityPoses.size, 1);
test.reset();
assert.equal(view._cityPoses.size, 0);
assert.deepEqual(actorSnapshots(card).map(g => g.tick), [0]);
for (let i = 0; i < 4; i++) tick(test);
const changing = people.list[8];
assert.ok(changing.full.poseDt);
changing.act = { move: 'phone' };
tick(test); tick(test);
assert.equal(changing.full.move, 'phone');
assert.equal(changing.full.body.rig.samples.at(-1), 2 * dt, 'a new action never inherits time from the deferred walk');
test.reset();
for (let i = 0; i < 3; i++) tick(test);
people.list[6].full.body.rig.update = () => { throw Error('interrupted pose'); };
assert.throws(() => tick(test), /interrupted pose/);
assert.equal(people._poses.queue.length, 0);
assert.ok(!people._poses.budget.running);
test.reset();
for (let i = 0; i < 4; i++) tick(test);
City.prototype.dispose.call(city);
assert.equal(view._cityPoses.size, 0);
assert.deepEqual(actorSnapshots(card), []);
for (const c of [normal.card, phone.card, card]) release(c);

// Parcel's street seed, starting lane, population and chase camera. Drive a
// repeatable straight section with the real pedestrian update and no traffic.
function parcel(enabled) {
  const s = street(enabled), { city, card, people } = s;
  Object.setPrototypeOf(city, City.prototype);
  city.cars = Object.assign(Object.create(Traffic.prototype), { plan, list: [], sideK: 1, city });
  const start = city.spot('street', { near: { x: 0, z: 0 }, max: 60, rnd: rng(11) });
  city.collide = () => false;
  Object.assign(people, { max: Math.round(360 * .65), radius: 75, spread: 32, nextId: 0 });
  ownedRound(card, () => people.reset(start));
  const samples = new Set();
  function drive(i) {
    const { x, z, heading } = start, dx = Math.sin(heading), dz = Math.cos(heading);
    const cam = city.view.cam, time = i * dt, distance = Math.sin(time * .225) * 49;
    const at = city.focus = { x: x + dx * distance, z: z + dz * distance };
    cam.position.set(at.x - dx * 8.4, 4.15, at.z - dz * 8.4);
    cam.lookAt(at.x + dx * 6, 1.2, at.z + dz * 6); cam.updateMatrixWorld();
    city.t = time; people.update(dt, at, time);
    city.view.render(null, 900, 1600);
    for (const p of people.fulls) samples.add(p.full.body.rig.samples);
  }
  return { ...s, drive, count: () => [...samples].reduce((n, a) => n + a.length, 0) };
}
const before = parcel(false), after = parcel(true);
for (let i = 0; i < 120; i++) {
  before.drive(i); after.drive(i);
  assert.deepEqual(rules(after), rules(before));
}
assert.ok(after.count() > 0 && after.count() < before.count(), 'the seeded city actually saves rig work');
assert.equal(after.people.R(), before.people.R(), 'same next city draw from the seeded random stream');
release(after.card); release(before.card);
assert.ok(!after.view._cityPoses?.size);

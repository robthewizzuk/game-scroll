// node scripts/kit-test.mjs actor-budget
import assert from 'node:assert/strict';
import { ActorBudget, Crowd, NavGrid } from '../../src/kit/ai.js';
import { Clock, Folk, plan } from '../../src/kit/town.js';
import { actorSnapshots } from '../../src/kit/actor-inspect.js';
import { ownedBy, ownedRound, release, releasePass } from '../../src/kit/cleanup.js';

const dt = 1 / 60;
const group = n => Array.from({ length: n }, (_, id) => ({ id }));

// A queue of simultaneous requests. The closer few get first choice without starving the others.
// Reversing the iteration order every frame must not change the work or the decisions.
function run(reverse, thin) {
  const list = group(80), paths = [], perceptions = [], shown = [], close = [], last = new Map();
  const card = {}, budget = ownedRound(card, () => new ActorBudget({ paths: 3, perception: 7, distant: 5, every: 6 }));
  const jobs = {
    near: a => a.id >= 74,
    perceive(a) { perceptions.push(a.id); return 'look'; },
    path(a) { paths.push(a.id); return [{ x: a.id, y: 0 }, { x: 0, y: 1 }]; },
    show(a, elapsed) {
      assert.ok(Math.abs(elapsed - dt * (budget.tick - (last.get(a.id) || 0))) < 1e-9);
      last.set(a.id, budget.tick);
      (a.id >= 74 ? close : shown).push(a.id);
    },
  };
  for (let i = 0; i < 120; i++) {
    if (reverse) list.reverse();
    if (thin && i === 10) budget.detail(0);
    if (thin && i === 100) budget.detail(2, 20);
    const n = shown.length;
    budget.update(dt, list, jobs);
    const [snapshot] = actorSnapshots(card), { counts } = snapshot;
    assert.equal(snapshot.agents.length, 48);
    assert.deepEqual([counts.near, counts.far], [6, 74]);
    assert.deepEqual([counts.paths, counts.pathQueue, counts.perception, counts.perceptionQueue], [3, 77, 7, 73]);
    assert.equal(counts.distant, shown.length - n);
    assert.ok(counts.distant <= (thin && i >= 10 ? i >= 100 ? 2 : 0 : 5));
    assert.equal(close.length, (i + 1) * 6);
    assert.equal(paths.length, (i + 1) * 3);
    assert.equal(perceptions.length, (i + 1) * 7);
    if (i === 0) assert.deepEqual(paths, [74, 75, 76]);
    if (i === 35) { assert.equal(new Set(paths).size, 80); assert.equal(new Set(perceptions).size, 80); }
  }
  release(card);
  return { paths, perceptions, shown, close };
}
const full = run(false, false), thin = run(false, true);
assert.deepEqual(run(true, false).paths, full.paths);
assert.deepEqual(thin.paths, full.paths);
assert.deepEqual(thin.perceptions, full.perceptions);
assert.deepEqual(thin.close, full.close);
assert.ok(thin.shown.length < full.shown.length * .25);

// A queued request reads today's goal and is cancelled automatically if it is withdrawn.
// The inspector keeps plain route points only. Releasing a pass or resetting isolates cards.
{
  const card = {}, other = {}, list = group(4), called = [];
  const b = ownedRound(card, () => new ActorBudget({ paths: 1, name: 'Couriers' }));
  const route = group(17).map(({ id }) => ({ x: id, y: 10, private: 'never copy' }));
  let goal = 1;
  const jobs = {
    near: a => a.id === 3, wantsPath: a => a.id !== goal,
    path: a => { called.push([a.id, goal]); return { route, decision: 'deliver' }; },
  };
  b.update(dt, list, jobs);
  const [snap] = actorSnapshots(card);
  assert.equal(snap.name, 'Couriers');
  assert.equal(snap.agents[3].decision, 'deliver');
  assert.ok(snap.ms >= 0 && snap.ms >= snap.agents[3].ms);
  assert.equal(snap.agents[3].route.length, 12);
  assert.deepEqual(snap.agents[3].route[0], { x: 0, y: 10 });
  assert.deepEqual(snap.agents[0].pending, ['path']);
  route[0].x = snap.agents[3].route[0].x = 99;
  assert.equal(actorSnapshots(card)[0].agents[3].route[0].x, 0);
  goal = 0;
  b.update(dt, [list[1], list[2]], jobs);
  assert.deepEqual(called, [[3, 1], [2, 0]]);
  b.update(0, list, jobs);
  assert.equal(b.tick, 2);
  assert.equal(b.rows.size, 2);
  assert.ok([...b.rows.values()].every(r => !r.actor));
  assert.deepEqual(actorSnapshots(other), []);
  ownedRound(card, () => {});
  assert.deepEqual(actorSnapshots(card), []);
  const active = ownedBy(card, () => new ActorBudget());
  assert.ok(active.trace);
  releasePass(card);
  assert.deepEqual(actorSnapshots(card), []);
  release(card);
}

// The Crowd integration caps actual Yuka grid calls while continuing every agent's steering.
{
  const card = {}, nav = new NavGrid(20, 12, 10, (x, y) => x === 9 && y < 10, { link: false });
  const goal = { x: 185, y: 5 }, path = nav.path.bind(nav);
  let n = 0, seen = 0;
  nav.path = (...args) => { n++; return path(...args); };
  const crowd = ownedBy(card, () => new Crowd({
    link: false, budget: new ActorBudget({ paths: 2, perception: 3 }),
    near: a => a.id > 20, perceive: () => { seen++; return 'check parcel'; },
  }));
  const front = crowd.add(5, 5, { speed: 30 }).arrive({ x: 70, y: 5 });
  for (let i = 0; i < 24; i++) crowd.add(5, i * 4 + 5).hunt(goal, nav);
  const ref = new Crowd({ link: false }), same = ref.add(5, 5, { speed: 30 }).arrive({ x: 70, y: 5 });
  for (let i = 0; i < 12; i++) {
    crowd.update(dt); ref.update(dt);
    assert.equal(front.x, same.x);
    assert.equal(n, (i + 1) * 2);
    assert.equal(seen, (i + 1) * 3);
  }
  const [snap] = actorSnapshots(card);
  assert.equal(snap.counts.pathQueue, 0);
  assert.equal(snap.agents.filter(a => a.decision === 'follow').length >= 2, true, 'both paths this tick');
  assert.ok(snap.agents.some(a => a.decision === 'follow' && a.lastJob?.decision === 'check parcel'),
    'the most recent perception is distinct from active steering');
  assert.deepEqual(snap.agents[1].route, [{ x: 95, y: 105 }, goal], 'the live waypoints go around the wall and omit the start');
  crowd.clear();
  nav.set(18, 0, true);
  crowd.add(5, 5).hunt(goal, nav);
  crowd.update(dt);
  const [blocked] = actorSnapshots(card)[0].agents;
  assert.equal(blocked.blocked, 'goal blocked');
  assert.equal(blocked.fallback, 'direct');
  release(card);
  assert.deepEqual(actorSnapshots(card), []);

  // Legacy crowds remain uncapped. The old route and movement contract still holds.
  nav.set(18, 0, false); n = 0;
  const regular = ownedRound(card, () => new Crowd({ link: false }));
  for (let i = 0; i < 12; i++) regular.add(5, 5).hunt(goal, nav);
  regular.update(dt);
  assert.equal(n, 12);
  assert.equal(actorSnapshots(card)[0].counts.paths, 12);
  assert.ok(actorSnapshots(card)[0].agents[0].route.length);
  release(card);
}

// A report can explain a decision even when this job has no route to offer.
{
  const card = {}, budget = ownedRound(card, () => new ActorBudget());
  const result = { decision: 'wait', blocked: 'busy', fallback: 'hide' };
  budget.update(dt, [{ id: 2 }], { perceive: () => result });
  const read = () => actorSnapshots(card)[0].agents[0];
  const { decision, blocked, fallback } = read();
  assert.deepEqual({ decision, blocked, fallback }, result);
  budget.update(dt, [{ id: 2 }], { show: () => ({ blocked: '', fallback: '' }) });
  assert.equal(read().blocked, '');
  assert.equal(read().fallback, '');
  budget.update(dt, [{ id: 2 }], { perceive: () => [[7, 3], [11, 19]] });
  assert.deepEqual(read().route, [{ x: 7, y: 3 }, { x: 11, y: 19 }]);
  release(card);
}

// Stopping or changing steering doesn't rewind the last reported job.
{
  const card = {}, nav = new NavGrid(20, 12, 10, () => false, { link: false });
  const crowd = ownedBy(card, () => new Crowd({ link: false, budget: new ActorBudget() }));
  const a = crowd.add(5, 5).hunt({ x: 185, y: 5 }, nav);
  const read = () => actorSnapshots(card)[0].agents[0];
  assert.equal(read().lastJob, null, 'the actor is present even before the first job');
  assert.equal(read().near, null, 'reading it must not sample a proximity callback');
  crowd.update(dt);
  assert.equal(read().decision, 'follow');
  assert.ok(read().route.length);
  a.stop();
  crowd.update(dt);
  assert.equal(read().decision, '');
  assert.deepEqual(read().route, []);
  assert.equal(read().lastJob?.decision, 'follow');
  assert.equal(read().lastJob?.tick, 1);
  a.seek({ x: 4, y: 12 });
  assert.equal(read().decision, 'seek');
  nav.set(18, 0, true);
  a.hunt({ x: 185, y: 5 }, nav);
  crowd.update(dt);
  assert.equal(read().blocked, 'goal blocked');
  a.stop();
  assert.equal(read().blocked, '');
  assert.equal(read().fallback, '');
  assert.equal(read().lastJob?.fallback, 'direct');
  crowd.remove(a);
  assert.equal(read(), undefined);
  release(card);
}

// Compare an entire village from dawn to night while changing visual detail.
// Positions, schedules, conversations, visibility, saves and events remain identical.
{
  const village = plan({ seed: 33, houses: 12 }), card = {};
  const clock = new Clock({ hour: 5, speed: .32, link: false });
  const crowd = { add: o => ({ ...o }) }, events = [[], []], ground = [0, 0];
  const make = (i, budget) => new Folk(village, {
    count: 80, speed: 6, clock, link: false, crowd, budget, near: p => p.id < 4,
    ground: (x, z) => { ground[i]++; return x + z; },
  }).on('arrive', p => events[i].push(['arrive', p.id, clock.time])).on('slot', p => events[i].push(['slot', p.id, clock.time]));
  const budget = ownedRound(card, () => new ActorBudget({ distant: 6, every: 4 }));
  const full = make(0), cheap = make(1, budget);
  const state = p => [p.id, p.x, p.z, p.turn, p.moving, p.doing, p.inside, p.held];
  for (let i = 0; i < 1200; i++) {
    if (i === 150) budget.detail(0);
    if (i === 400) budget.detail(4, 12);
    if (i === 340) for (const f of [full, cheap]) f.hold(f.people[7], 2, { x: 4, z: 6 });
    clock.update(.05); full.update(.05); cheap.update(.05);
    for (let j = 0; j < cheap.people.length; j++) {
      const p = cheap.people[j], q = full.people[j];
      if (i % 30 === 0) assert.deepEqual(state(p), state(q));
      assert.equal(p.member.hide, q.member.hide);
      if (j < 4 || p.held > 0) assert.deepEqual(p.member, q.member);
    }
  }
  assert.deepEqual(events[0], events[1]);
  assert.ok(events[0].length > 100);
  assert.deepEqual(full.pack(), cheap.pack());
  assert.ok(ground[1] < ground[0] * .2, ground);
  assert.ok(actorSnapshots(card)[0].agents[1].decision);
  release(card);
}

{
  assert.throws(() => new ActorBudget({ paths: NaN }), /limits/);
  const b = new ActorBudget();
  assert.throws(() => b.detail(1, 0), /limits/);
  assert.throws(() => b.update(dt, [{ id: 1 }, { id: 1 }]), /Duplicate/);
  assert.throws(() => b.update(dt, [{}]), /stable/);
  assert.throws(() => b.update(dt, group(1), { perceive() { throw Error('callback'); } }), /callback/);
  assert.ok([...b.rows.values()].every(r => !r.actor));
  b.clear().update(dt, group(1));
  assert.equal(b.tick, 1);
}
console.log('Actor budgets, fair scheduling, stable routes and nearby town rules passed');

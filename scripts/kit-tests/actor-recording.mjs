import assert from 'node:assert/strict';

// The host clock can advance in a callback while the replay clock stands
// still. Control both independently to avoid relying on timer resolution.
globalThis.window = globalThis;
globalThis.addEventListener ||= () => {};
Object.defineProperty(globalThis, 'localStorage', { value: { getItem: () => null, setItem() {} } });
let elapsed = 0;
const host = () => elapsed;
Object.defineProperty(performance, 'now', { configurable: true, value: host });
const { ActorBudget, Crowd } = await import('../../src/kit/ai.js');
const { actorSnapshots } = await import('../../src/kit/actor-inspect.js');
const { runReplay } = await import('../../src/replay-session.js');
const times = [];
const def = {
  id: 'timed-actors', w: 100, h: 100, tick: 60,
  make() {
    const jobs = new ActorBudget(), crowd = new Crowd({ link: false });
    const agent = crowd.add(5, 5);
    agent.tick = () => { elapsed += 2; };
    return {
      reset() {}, draw() {},
      update(dt) {
        times.push(performance.now());
        jobs.update(dt, [{ id: 1 }], { perceive() { elapsed += 3; return 'look'; } });
        crowd.update(dt);
        times.push(performance.now());
      },
    };
  },
};
const [budget, crowd] = await runReplay(def, {
  hash: 'c'.repeat(64), seed: 13, ticks: 2, inputs: [], hz: 0, ctx: {},
  drive(run) { run.update(); return actorSnapshots(run.owner); },
});
assert.equal(times.length, 2);
assert.equal(times[0], times[1], 'game time stays fixed during a single replay step');
assert.equal(performance.now, host);
assert.equal(budget.ms, 3);
assert.equal(budget.agents[0].ms, 3);
assert.equal(crowd.ms, 2);

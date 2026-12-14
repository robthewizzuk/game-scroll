// One isolated worker pool. Feed preparation and Play load separate copies of the recipes.
import assert from 'node:assert/strict';

const queued = [];
globalThis.Worker = class {
  postMessage({ id, kind, data }) {
    queued.push(() => {
      assert.equal(kind, 'vehicle');
      if (data.kind === 'bike') return this.onmessage({ data: { id, error: 'failed plan' } });
      const r = plannedArrays(data);
      r.plan.size.length = 7.77; // identify the worker's answer
      this.onmessage({ data: { id, r } });
    });
  }
  terminate() {}
};
const { vehicle } = await import('../../src/kit/models/vehicles.js');
const { plannedArrays } = await import('../../src/kit/models/vehicle-plan.js');
const { stats } = await import('../../src/kit/jobs.js');
const rides = [['car', { style: 'sports', inside: true }], ['bike', { style: 'sport' }]];
vehicle.prepare([rides[0]]);
vehicle.prepare([rides[1]]);
vehicle.prepare(structuredClone(rides));
assert.equal(stats.started, 2, 'all distinct plans started together, even with one worker');
while (queued.length) queued.shift()();
await new Promise(resolve => setImmediate(resolve));
const car = vehicle(...rides[0]), bike = vehicle(...rides[1]);
assert.equal(car.size.length, 7.77, 'the prepared plan reached the scene');
assert.equal(bike.wheels.length, 2, 'a rejected plan falls back to a local build');
vehicle.prepare(rides);
assert.equal(stats.started, 2, 'a replay uses both finished models');

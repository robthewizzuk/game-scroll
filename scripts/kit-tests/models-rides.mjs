// One isolated worker pool. Feed preparation and Play load separate copies of the recipes.
import assert from 'node:assert/strict';

const queued = [];
globalThis.Worker = class {
  postMessage({ id, kind, data }) {
    queued.push(() => {
      assert.equal(kind, 'vehicle');
      if (data.kind === 'bike' || data.opts.style === 'van') return this.onmessage({ data: { id, error: 'failed plan' } });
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
assert.equal(vehicle.prepare([rides[0]]), undefined);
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

const { Wanted } = await import('../../src/kit/city-police.js');
const { PATROL, prepareTraffic } = await import('../../src/kit/city-cars.js');
const before = stats.started;
Wanted.prepareVehicles({ air: false, water: false });
assert.equal(stats.started - before, 1, 'only plan the car when air and water are off');
Wanted.prepareVehicles({ water: false });
assert.equal(stats.started - before, 2, 'air adds only the helicopter');
Wanted.prepareVehicles();
Wanted.prepareVehicles();
assert.equal(stats.started - before, 4, 'both boats planned once across retries');
while (queued.length) queued.shift()();
await new Promise(resolve => setImmediate(resolve));
for (const recipe of [PATROL.car, PATROL.helicopter, ...PATROL.boats]) {
  assert.equal(vehicle(...recipe).size.length, 7.77, 'each patrol model consumes its worker plan');
}

// A street builder must wait before entering carKit, where nested builders
// cannot pause and would redo every pending worker plan on the main thread.
const prior = stats.started, gate = prepareTraffic(['beach']);
const rejoin = prepareTraffic(['beach', 'downtown']);
assert.ok(gate && rejoin);
assert.equal(stats.started - prior, 6, 'one plan per distinct traffic model');
let ready = false;
gate.then(() => { ready = true; });
queued.shift()();
await new Promise(resolve => setImmediate(resolve));
assert.equal(ready, false, 'the whole fleet must arrive');
while (queued.length) queued.shift()();
await Promise.all([gate, rejoin]);
assert.equal(prepareTraffic(['beach']), null, 'failed plans are settled too');
assert.equal(stats.started - prior, 6);
const street = style => vehicle('car', { style, seed: 3, colour: '#ffffff', finish: 'gloss' });
assert.equal(street('saloon').size.length, 7.77);
assert.notEqual(street('van').size.length, 7.77, 'the failed plan builds locally');

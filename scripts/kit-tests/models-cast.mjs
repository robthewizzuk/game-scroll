// Isolated worker queue test. Only the cache keys matter here, no scene or GPU.
import assert from 'node:assert/strict';

const posted = [], pending = [];
let automatic = false;
globalThis.Worker = class {
  postMessage({ id, job }) {
    posted.push(job.kind);
    const finish = () => this.onmessage({ data: { id, p: {} } });
    if (automatic) queueMicrotask(finish);
    else pending.push(finish);
  }
  terminate() {}
};
const { human, prepareCast } = await import('../../src/kit/models/human.js');
const list = [{ look: 'clean', seed: 12 }, { look: 'real', hairStyle: 'long', seed: 17 }];
await prepareCast(list, () => true, true);
assert.equal(posted.length, 0, 'early cache reads never start workers on a cache miss');
let active = false;
await prepareCast(list, () => active);
assert.equal(posted.length, 0, 'no work for a card already swiped away');
active = true;
const first = prepareCast(list, () => active);
await new Promise(resolve => setImmediate(resolve));
const initial = posted.length;
assert.ok(initial > 0 && initial <= 2, 'at most two background jobs at once');
assert.equal(posted[0], 'head', 'the grown hair starts before the trunks');
pending.shift()();
await new Promise(resolve => setImmediate(resolve));
assert.equal(posted.length, initial + 1, 'a free lane immediately picks up another job');
assert.equal(pending.length, initial, 'the refill stays within the background limit');
active = false;
pending.splice(0).forEach(done => done());
await first;
assert.equal(posted.length, initial + 1, 'a swipe stops further dispatch');

active = true;
const second = prepareCast(list, () => active);
await new Promise(resolve => setImmediate(resolve));
assert.ok(pending.length > 0, 'the rest is still needed');
active = false;
const play = human.ready(list);
automatic = true;
pending.splice(0).forEach(done => done());
await Promise.all([second, play]);
human.need(list);
const total = posted.length;
await human.clear();
posted.length = 0;
await human.ready(list);
assert.equal(posted[0], 'head', 'Play also starts the longest job first');
assert.equal(posted.length, total, 'Play shared the jobs in flight without rebuilding them');
console.log('opening cast stops on swipe and shares model work with Play');

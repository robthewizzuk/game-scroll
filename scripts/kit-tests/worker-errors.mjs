import assert from 'node:assert/strict';

// The sculpt prefetch should settle without trying to build a real actor
// when one request cannot be cloned and another response cannot be read.
let sends = 0, broken;
globalThis.Worker = class {
  postMessage({ id }) {
    if (++sends === 1) throw new Error('could not send');
    if (sends === 2) {
      broken = this;
      return queueMicrotask(() => this.onmessageerror());
    }
    queueMicrotask(() => this.onmessage({ data: { id, p: {} } }));
  }
  terminate() { this.stopped = true; }
};
const { prepareCast } = await import('../../src/kit/models/human.js');
await prepareCast([{ seed: 12 }], () => true);
assert(sends >= 2);
assert(broken.stopped);
assert.equal(broken.onmessageerror, null);

// Exercise the real worker handler. The calculation succeeds, but sending
// the result fails. The loading card still needs a plain reply with its id.
const replies = [];
globalThis.self = {
  postMessage(msg, transfer) {
    if (msg.id === 1 && transfer?.length) throw new Error('could not transfer');
    replies.push(msg);
  },
};
await import('../../src/kit/job-worker.js');
assert.deepEqual(replies.shift(), { ready: true });
const data = { hd: new Uint8ClampedArray(16), rd: new Uint8ClampedArray(16), size: 2, strength: 1 };
await self.onmessage({ data: { id: 1, kind: 'surface', data } });
assert.deepEqual(replies.shift(), { id: 1, error: 'could not transfer' });
await self.onmessage({ data: { id: 2, kind: 'surface', data } });
const good = replies.shift();
assert.equal(good.id, 2);
assert.equal(good.r.nf.length, 12);
self.onmessageerror();
assert.match(replies.shift().error, /worker/);
console.log('workers: transfer failures settle surface and cast requests, the next job can finish');

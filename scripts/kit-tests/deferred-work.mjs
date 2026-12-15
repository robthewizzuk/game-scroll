import assert from 'node:assert/strict';
import { pool, jobBudget, currentJobOptions, withJobOptions } from '../../src/kit/jobs.js';
import * as slices from '../../src/kit/slices.js';

// A result can come in while another worker pool needs the same byte
// budget. Pumping the just-freed worker mustn't starve the visible card.
const native = globalThis.Worker;
globalThis.Worker = function () {};
for (const cancel of [false, true]) {
  const order = [], completions = [], budget = jobBudget(2, 100);
  const lane = () => pool(() => ({
    postMessage({ id, kind }) {
      order.push(kind);
      completions.push(() => this.onmessage({ data: { id, r: kind } }));
    },
  }), () => 1, 1, budget);
  const props = lane(), pictures = lane(), controller = new AbortController();
  const optional = { priority: 'optional', bytes: 90 };
  const first = props.run('near', {}, [], optional);
  const last = props.run('far', {}, [], optional);
  const ready = pictures.run('visible', {}, [], { signal: controller.signal, bytes: 90 });
  if (cancel) controller.abort();
  assert.deepEqual(order, ['near']);
  completions.shift()();
  assert.equal(await first, 'near');
  if (cancel) await assert.rejects(ready, { name: 'AbortError' });
  else {
    assert.deepEqual(order, ['near', 'visible']);
    completions.shift()();
    assert.equal(await ready, 'visible');
  }
  assert.equal(order.at(-1), 'far');
  completions.shift()();
  assert.equal(await last, 'far');
  assert.equal(budget.bytes, 0);
  assert.equal(budget.active, 0);
}
globalThis.Worker = native;

// Each time the event loop gets control the nominal frame budget has
// elapsed. Still make progress, starting with the newly visible card.
const frames = [], order = [], card = {};
const saved = { requestAnimationFrame: globalThis.requestAnimationFrame, performance: globalThis.performance };
let t = 0;
globalThis.requestAnimationFrame = fn => frames.push(fn);
globalThis.performance = { now: () => (t += 10) };
try {
  slices.begin(card);
  const read = () => order.push(currentJobOptions().priority || 'required');
  withJobOptions({ priority: 'optional' }, () => slices.later(slices.after(read)));
  slices.later(slices.after(read));
  const wait = slices.end(card, true);
  assert.equal(frames.length, 1);
  frames.shift()(); await Promise.resolve();
  assert.deepEqual(order, ['required']);
  frames.shift()(); await wait;
  assert.deepEqual(order, ['required', 'optional']);
  assert.equal(frames.length, 0);
} finally { Object.assign(globalThis, saved); }
console.log('workers: cpu and byte pressure, optional cancellation and required surfaces first');

import assert from 'node:assert/strict';
import { STEER } from '../../src/kit/steering.js';
import { jobBudget, pool, watchStart } from '../../src/kit/jobs.js';

// bootGame asks gpuWait again after each load. Even a persistent failure
// must allow the second pass to make the game on WebGL.
const warnings = [], warn = console.warn;
const globals = { setTimeout, clearTimeout, Worker: globalThis.Worker }, ready = STEER.ready;
const gpuProperty = Object.getOwnPropertyDescriptor(globalThis.navigator ??= {}, 'gpu');
console.warn = (...args) => warnings.push(args);
try {
  const gpu = await import('../../src/kit/gpu.js');
  STEER.ready = Promise.reject(new Error('refused'));
  await gpu.gpuWait();
  assert.equal(warnings.length, 1);
  assert.equal(gpu.gpuWait(), null);
  assert.equal(gpu.gpuPending(), false);
  assert.equal(gpu.webgpu(), null);
  STEER.ready = Promise.resolve();

  // Tick only the adapter timeout, then answer after the fallback.
  const timers = new Map();
  globalThis.setTimeout = (fn, ms) => { timers.set(fn, ms); return fn; };
  globalThis.clearTimeout = fn => timers.delete(fn);
  function tick(ms) {
    const found = [...timers].filter(([, delay]) => delay === ms);
    assert(found.length, 'expected a timeout at ' + ms);
    for (const [fn] of found) if (timers.delete(fn)) fn();
  }
  const hung = await import('../../src/kit/gpu.js?stuck');
  let answer;
  Object.defineProperty(navigator, 'gpu', { configurable: true, value: { requestAdapter: () => new Promise(r => { answer = r; }) } });
  const opening = hung.gpuWait();
  await new Promise(r => setImmediate(r));
  tick(1800);
  await opening;
  answer({});
  assert.equal(await hung.hasWebGPU(), false);
  assert.equal(hung.gpuWait(), null);
  assert.equal(hung.gpuPending(), false);

  // A silent worker gets no error event. Its lost request can hold up a
  // different pool and every make retry, including after a swipe.
  globalThis.Worker = class {
    addEventListener(event, fn) { if (event === 'message') this.started = fn; }
    postMessage() { this.sent = true; }
    terminate() { this.stopped = true; }
  };
  const stuck = new Worker();
  const heads = pool(() => watchStart(stuck), () => 1);
  const sculpt = heads.run('head', {});
  tick(1800);
  await assert.rejects(sculpt, /worker/);
  assert(stuck.stopped);
  assert(![...timers.values()].includes(7500), 'a lost module does not wait for the model read');

  const worker = new Worker(), next = new Worker(), budget = jobBudget(1, 100);
  const a = pool(() => watchStart(worker), () => 1, 10, budget);
  const b = pool(() => next, () => 1, 10, budget);
  const first = a.run('vehicle', {}, [], { bytes: 90 });
  const queued = a.run('surface', {});
  const other = b.run('recipe', {}, [], { bytes: 20 });
  assert(worker.sent && !next.sent);
  const late = worker.onmessage;
  worker.started();
  worker.onmessage({ data: { ready: true } });
  assert(![...timers.values()].includes(1800), 'the first reply ends the startup timer');
  assert.equal(budget.active, 1, 'a worker greeting does not complete work');
  tick(3500);
  await Promise.all([assert.rejects(first, /worker/), assert.rejects(queued, /worker/)]);
  assert(worker.stopped && next.sent);
  assert.equal(a.stats.workers, 0);
  late({ data: { id: 1, r: 'stale' } });
  next.onmessage({ data: { id: 1, r: 'ready' } });
  assert.equal(await other, 'ready');
  assert.equal(budget.active, 0);
  assert.equal(budget.bytes, 0);
  assert(![...timers.values()].includes(3500), 'success clears the watchdog before worker reuse');

  // One slow recipe must not make a whole loading card repaint on the
  // main thread. Drain on the remaining worker before trying full width.
  const live = [], slots = jobBudget(2, 100);
  const recipes = pool(() => {
    const w = new Worker();
    live.push(w);
    return w;
  }, () => 2, 10, slots);
  const batch = Array.from({ length: 40 }, () => recipes.run('recipe', {}, [], { bytes: 50 }));
  const done = Promise.allSettled(batch);
  const [expire] = [...timers].find(([, ms]) => ms === 3500);
  timers.delete(expire); expire();
  assert(live[0].stopped && recipes.canRun());
  assert.equal(slots.bytes, 50);
  for (let id = 2; id <= 40; ++id) live[1].onmessage({ data: { id, r: id } });
  assert.equal(live.length, 2);
  const results = await done;
  assert.equal(results[0].status, 'rejected');
  assert(results.slice(1).every((r, i) => r.value === i + 2));
  assert.equal(slots.active, 0);
  assert.equal(slots.bytes, 0);
  tick(10);
  const silent = Promise.allSettled([recipes.run('recipe'), recipes.run('recipe'), recipes.run('recipe')]);
  assert.equal(live.length, 4);
  tick(3500);
  assert((await silent).every(r => r.status === 'rejected'));
  assert.equal(recipes.canRun(), false);
  assert.equal(slots.active, 0);
} finally {
  console.warn = warn;
  STEER.ready = ready;
  Object.assign(globalThis, globals);
  if (gpuProperty) Object.defineProperty(navigator, 'gpu', gpuProperty);
  else delete navigator.gpu;
}

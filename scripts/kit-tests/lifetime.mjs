// The root card owns ongoing requests. The interrupted make pass, previous round and optional
// work each have a shorter lifetime. Exercise them with two cards sharing a real slices.need().
import assert from 'node:assert/strict';
import { lifetime, currentLifetime, currentOwner, ownedBy, ownedRound, own, onRelease, releasePass, release } from '../../src/kit/cleanup.js';
import { jobBudget, pool, currentJobOptions, withJobOptions } from '../../src/kit/jobs.js';
import * as slices from '../../src/kit/slices.js';

const card = {}, root = lifetime(card), log = [];
const track = who => onRelease(() => log.push(who));
let pass, abandoned, child;
ownedBy(card, () => {
  pass = currentLifetime();
  track('pass');
  ownedRound(card, () => {
    abandoned = currentLifetime();
    child = abandoned.child();
    child.onRelease(() => log.push('child'));
    track('round');
    assert.equal(currentOwner(), card);
  });
  assert.equal(currentLifetime(), pass);
});
const publish = child.guard(() => log.push('late'));
releasePass(card);
assert.equal(root.alive, true);
assert.equal(lifetime(card), root);
assert.equal(child.signal.aborted, true);
assert(!pass.alive && !abandoned.alive);
publish();
assert.deepEqual(log, ['round', 'child', 'pass']);
const retained = { free: () => log.push('retained') };
for (let n = 0; n < 50; n++) ownedRound(card, () => {
  if (!n) own(retained);   // an existing world first made in reset()
  track('reset');
});
assert.equal(log.filter(x => x === 'reset').length, 49);
assert(!log.includes('retained'));
assert.throws(() => ownedRound(card, () => { track('partial'); throw Error('again'); }), /again/);
assert.equal(log.at(-1), 'partial');
assert.equal(currentOwner(), null);
assert.equal(currentLifetime(), null);
release(card); release(card);
assert.equal(log.filter(x => x === 'reset').length, 50);
assert.equal(log.filter(x => x === 'retained').length, 1);
assert(!root.alive && lifetime(card) !== root);

const previous = globalThis.Worker;
globalThis.Worker = function () {};
function fake(max = 1, budget) {
  const workers = [];
  const jobs = pool(() => {
    const w = { postMessage(msg) { this.msg = msg; }, terminate() { this.stopped = true; },
      answer(r) { this.onmessage({ data: { id: this.msg.id, r } }); } };
    workers.push(w);
    return w;
  }, () => max, 100, budget);
  return { workers, jobs };
}
function request(card, key, launch) {
  slices.begin(card, 5, false, 1e6);
  try { slices.need('example', key, launch); }
  catch (e) { assert.ok(e.kitLoading); return e.kitLoading; }
  finally { slices.end(card, false); }
  assert.fail('expected a pending worker request');
}
const a = {}, b = {}, { jobs, workers } = fake();
const launch = () => jobs.run('map', 'level');
const first = request(a, 'same', launch), second = request(b, 'same', launch);
assert.equal(jobs.stats.started, 1);
releasePass(b); release(a);
await first;
assert(!workers[0].stopped);
workers[0].answer(42);
await second;
slices.begin(b);
assert.equal(slices.need('example', 'same', launch), 42);
slices.end(b, true);
assert.equal(jobs.stats.started, 1);
const late = request(b, 'late', launch), oldMessage = workers[0].onmessage;
const old = workers[0].msg;
slices.forget(b);
await late;
assert(workers[0].stopped);
assert.equal(jobs.stats.cancelled, 1);
const next = request(b, 'late', launch);
oldMessage({ data: { id: old.id, r: 'stale' } });
workers[1].answer('fresh');
await next;
slices.begin(b);
assert.equal(slices.need('example', 'late', launch), 'fresh');
slices.end(b, true);
release(b);

// Shared budget across unlike worker pools. Cancelling queued work must not transfer its
// buffer or terminate the active worker. An oversized job may run alone.
const budget = jobBudget(2, 100), x = fake(2, budget), y = fake(2, budget);
const running = x.jobs.run('paint', {}, [new ArrayBuffer(80)]);
const optional = lifetime().child(), buffer = new ArrayBuffer(30);
const queued = withJobOptions({ signal: optional.signal, priority: 'optional' }, () => y.jobs.run('other', {}, [buffer]));
assert.equal(currentJobOptions().signal, undefined);
assert.equal(y.workers.length, 0);
optional.release();
await assert.rejects(queued, { name: 'AbortError' });
assert.equal(buffer.byteLength, 30);
const slow = y.jobs.run('work', {}, [], { bytes: 101 });
assert.equal(y.workers.length, 0);
x.workers[0].answer('ok');
assert.equal(await running, 'ok');
assert.equal(budget.bytes, 101);
assert.equal(y.workers.length, 1);
y.workers[0].answer('done');
assert.equal(await slow, 'done');
assert.equal(budget.active, 0);
assert.equal(budget.bytes, 0);
assert.equal(y.jobs.stats.cancelled, 1);

// A browser can fail while receiving transferable data. No request gets a
// normal reply in that case, yet another pool may already be waiting on it.
const one = jobBudget(1, 30), broken = fake(1, one), otherPool = fake(1, one);
const blocking = broken.jobs.run('recipe', {}, [new ArrayBuffer(25)]);
const queuedJob = broken.jobs.run('surface', {});
const dependent = otherPool.jobs.run('other', {}, [], { priority: 'optional' });
const receiver = broken.workers[0];
const stale = receiver.onmessageerror;
assert.equal(typeof stale, 'function');
receiver.onmessage({ data: { started: true } });
assert(!receiver.stopped, 'progress notices are not replies');
stale();
await Promise.all([assert.rejects(blocking, /worker/), assert.rejects(queuedJob, /worker/)]);
assert(receiver.stopped);
assert.equal(receiver.onmessageerror, null);
stale(); // A second queued event must not release a later job's slot.
assert.equal(broken.jobs.stats.workers, 0);
assert.equal(broken.jobs.stats.failed, 2);
assert.equal(one.active, 1);
assert.equal(one.bytes, 0);
otherPool.workers[0].answer('ready');
assert.equal(await dependent, 'ready');
assert.equal(one.active, 0);
globalThis.Worker = previous;
console.log('lifetimes: pass retry, 50 rounds, overlap, cancellation, stale replies and shared worker limits ok');

// Re-reading a previously cached group cannot resurrect an entry from a released piece.
{
  const { linksFor } = await import('../../src/kit/links.js');
  const card = {}, view = {}, kept = {};
  const links = ownedBy(card, () => linksFor(view).join('water', kept));
  for (let i = 0; i < 50; i++) {
    const piece = lifetime(card).child(), item = {};
    piece.run(() => linksFor(view).join('water', item));
    assert.deepEqual(links.all('water'), [kept, item]);
    piece.release();
    assert.deepEqual(links.all('water'), [kept]);
  }
  release(card);
  assert.deepEqual(links.all('water'), []);
  assert.notEqual(linksFor(view), links);
}

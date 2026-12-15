// No fake save or storage database here. scripts/cache-pressure.mjs exercises the actual IndexedDB stores.
import assert from 'node:assert/strict';
import { CACHE_BYTES, SAVE_RESERVE, cacheBudget, cachePut } from '../../src/kit/cache-budget.js';

const MiB = 1048576, all = Object.values(CACHE_BYTES).reduce((sum, cap) => sum + cap, 0);
const wide = { quota: 4 * 1024 * MiB, usage: 10 * MiB };
const tight = { quota: SAVE_RESERVE + 4000, usage: 3000 };
const deferred = () => { let give; const promise = new Promise(resolve => { give = resolve; }); return { promise, give }; };
const test = estimate => cacheBudget({ estimate, now: () => 10, timeout: 1000 });

// Cross-worker shares add up even when everyone writes against the same estimate.
for (const sample of [wide, tight, { quota: SAVE_RESERVE, usage: 1 }, { quota: 5, usage: 6 }]) {
  let granted = 0;
  for (const owner of Object.keys(CACHE_BYTES)) {
    const b = test(() => sample), claim = await b.reserve(owner, 1);
    assert.ok(claim.limit <= CACHE_BYTES[owner]);
    if (sample === wide) assert.equal(claim.limit, CACHE_BYTES[owner]);
    granted += claim.limit;
  }
  assert.ok(granted <= Math.max(0, sample.quota - sample.usage - SAVE_RESERVE));
}

{
  const wait = deferred();
  let calls = 0;
  const b = test(() => { calls++; return wait.promise; });
  const requests = Array.from({ length: 16 }, () => b.reserve('people', 100));
  wait.give(tight);
  const claims = await Promise.all(requests);
  assert.equal(calls, 1, 'one estimate per burst');
  assert.equal(claims.filter(c => c.finish).length, 10, 'later requests cannot spend the pending ones again');
  assert.equal(b.stats().pending, 1000);
  claims[3].finish(false);
  claims[3].finish(false);
  assert.equal(b.stats().available, 100, 'single release, even if abort and error both fire');
  claims[0].finish(true);
  assert.equal(b.stats().available, 100, 'committed bytes are still spent');
  assert.equal((await b.reserve('people', 101)).finish, undefined);
  assert.ok((await b.reserve('people', 100)).finish);
}

{
  const a = deferred(), z = deferred(), samples = [a, z];
  const b = test(() => samples.shift().promise);
  const old = b.refresh(), next = b.refresh(), r = b.reserve('detail', 500);
  z.give(tight);
  await next;
  a.give(wide);
  await old;
  assert.equal((await r).finish, undefined, 'an older answer cannot reopen room after pressure');
  assert.equal(b.stats().available, 1000);
}

{
  const a = deferred();
  let samples = [tight, a.promise, wide];
  const b = test(() => samples.shift());
  const pending = await b.reserve('detail', 300);
  const another = await b.reserve('sounds', 60);
  const read = b.refresh();
  pending.finish(true);
  a.give(tight);
  await read;
  assert.equal(b.stats().available, 640, 'a write that completed during sampling is still charged');
  const reading = b.refresh();
  another.finish(false, true);
  await reading;
  assert.equal(b.stats().blocked, true, 'quota error invalidates in-flight estimates');
  assert.equal(await b.reserve('sculpts', 1), null);
}

for (const bad of [null, undefined, {}, { quota: NaN, usage: 1 }, { quota: -1, usage: 0 }, { quota: 5000, usage: -1 }, { quota: Infinity, usage: 0 }, { quota: 5000, usage: '0' }]) {
  let current = tight;
  const b = test(() => current);
  await b.refresh();
  current = bad;
  await b.refresh();
  assert.equal(b.stats().available, 1000);
  assert.equal((await b.reserve('people', 500)).finish, undefined);
}
{
  const missing = test(() => { throw Error('denied'); });
  const hung = cacheBudget({ estimate: () => new Promise(() => {}), timeout: 1 });
  for (const b of [missing, hung]) {
    assert.ok((await b.reserve('impostors', 1024)).finish);
    assert.equal(b.stats().total, all / 2, 'bounded fallback with no estimate');
    assert.equal(await b.reserve('saves', 1024), null);
    assert.equal(await b.reserve('detail', NaN), null);
  }
  const saves = { name: 'gs-local', transaction: () => assert.fail('a cache cannot open a transaction on saves') };
  assert.equal(await cachePut(saves, 'sounds', 'k', null, 1), false);
}

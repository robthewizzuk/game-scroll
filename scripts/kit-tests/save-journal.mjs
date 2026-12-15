// node scripts/kit-test.mjs save-journal
// Deterministically pause the writer and drop storage events. Browser coverage in
// scripts/save-browser.cjs also exercises the actual Web Locks implementation.
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { setImmediate as tick } from 'node:timers/promises';

const KEY = 'gs_saves', PREFIX = 'gs_save_wait_';
const data = new Map(), writes = [], requests = [];
let drop = '', full = '', readError = '';
Object.defineProperty(globalThis, 'localStorage', { value: {
  get length() { return data.size; },
  key: i => [...data.keys()][i] ?? null,
  getItem(key) {
    if (readError && key.startsWith(readError)) throw Error('unreadable');
    return data.get(key) ?? null;
  },
  setItem(key, value) {
    writes.push(key);
    if (drop && key.startsWith(drop)) return;
    if (full && key.startsWith(full)) throw Error('quota');
    data.set(key, String(value));
  },
  removeItem(key) { data.delete(key); },
} });
const disk = () => JSON.parse(data.get(KEY) || '{}');
const journals = () => [...data.keys()].filter(k => k.startsWith(PREFIX));
const { progress } = await import('../../src/kit/progress.js');
const locks = {
  request(name, options, grant) {
    assert.equal(name, KEY);
    return new Promise((resolve, reject) => {
      const req = { grant() { resolve(grant({ name })); } };
      requests.push(req);
      options.signal.addEventListener('abort', () => { req.aborted = true; reject(Error('cancelled')); });
    });
  },
};
let seq = 0;
async function tab(api = locks) {
  const events = new EventTarget(), doc = new EventTarget();
  globalThis.window = { navigator: { locks: api } };
  globalThis.document = doc;
  globalThis.addEventListener = events.addEventListener.bind(events);
  const app = await import('../../src/saves.js?tab' + ++seq);
  return { ...app, events, doc };
}

const a = await tab();
requests.shift().grant();
const first = a.savesFor('one');
assert.ok(first.save(0));
assert.equal(disk().one.d, 0);
const b = await tab(), second = b.savesFor('two');
writes.length = 0;
// Start encoding in one tab, then let a different tab finish a different game
// before the first tab can publish its stale view of the whole save index.
assert.ok(first.save({ toJSON() { assert.ok(second.save(2)); return 1; } }));
await a.retrySaves();
assert.equal(disk().one.d, 1);
assert.equal(disk().two?.d, 2, 'an overlapping commit must not erase a different game');
assert.equal(journals().length, 0);
writes.length = 0;
assert.ok(first.save(3));
assert.deepEqual(writes, [KEY], 'the visible owner writes one ordinary index');

// A run of quick edits in the other tab needs at most one pending row for this game.
for (let i = 4; i < 24; i++) assert.ok(second.save(i));
assert.equal(journals().length, 1);
assert.equal(disk().two.d, 2);
assert.equal(second.load(), 23);
assert.equal(JSON.parse(progress.serialize()).saves.two.d, 23);
const previous = journals()[0];
for (const fail of ['drop', 'quota']) {
  if (fail === 'drop') drop = PREFIX;
  else full = PREFIX;
  assert.ok(second.save(24));
  assert.equal(b.saveStatus('two').save, 'pending');
  assert.deepEqual(journals(), [previous], 'keep the prior durable row until the replacement is verified');
  drop = full = '';
}
await b.retrySaves();
assert.equal(journals().length, 1);
assert.equal(b.saveStatus('two').save, 'durable');
for (const fail of ['drop', 'quota']) {
  if (fail === 'drop') drop = KEY;
  else full = KEY;
  await a.retrySaves();
  assert.equal(disk().two.d, 2);
  assert.equal(journals().length, 1, 'failed or silently dropped publication leaves recovery data');
  drop = full = '';
}
await a.retrySaves();
assert.equal(disk().two.d, 24);
assert.equal(journals().length, 0);

// A deletion with the same timestamp wins a concurrent save, in both orders.
const clock = Date.now;
try {
  const other = b.savesFor('one');
  Date.now = () => clock() + 86400000;
  for (const [saving, clearing] of [[first, other], [other, first]]) {
    const t = Date.now() + 1000;
    Date.now = () => t;
    assert.ok(saving.save({ toJSON() { clearing.clearSave(); return 'stale'; } }));
    await a.retrySaves();
    assert.equal(disk().one.gone, true);
    assert.equal(other.load('cleared'), 'cleared');
    assert.ok(first.save('next round'));
  }
} finally { Date.now = clock; }

// Wrong binding and bad rows cannot be uploaded, published or discarded.
data.set('gs_cloud', '{"account":"original"}');
second.save(25);
const held = journals()[0], before = data.get(KEY), valid = data.get(held);
data.set('gs_cloud', '{"account":"different"}');
for (const account of ['{"account":"different"}', null]) {
  if (account === null) data.delete('gs_cloud');
  await a.retrySaves();
  assert.equal(a.saveStatus().save, 'blocked');
  assert.throws(() => progress.serialize());
  assert.equal(data.get(KEY), before);
  assert.equal(data.get(held), valid);
}
data.set('gs_cloud', '{"account":"original"}');
for (const bad of ['{', '{}', JSON.stringify({ ...JSON.parse(valid), future: true }), JSON.stringify({ ...JSON.parse(valid), data: { t: 1 } })]) {
  data.set(held, bad);
  await a.retrySaves();
  assert.equal(a.saveStatus().save, 'blocked');
  assert.throws(() => progress.serialize());
  assert.equal(data.get(KEY), before);
  assert.equal(data.get(held), bad);
}
data.set(held, valid);
readError = PREFIX;
await a.retrySaves();
assert.equal(data.get(KEY), before);
assert.equal(data.get(held), valid);
readError = '';
await a.retrySaves();
assert.equal(disk().two.d, 25);
assert.equal(journals().length, 0);

// Stop the holder first. A final game handler can run after its pagehide.
a.events.dispatchEvent(new Event('pagehide'));
first.save(99);
assert.equal(journals().length, 1);
requests.shift().grant();
assert.equal(disk().one.d, 99);
assert.equal(journals().length, 0);
const c = await tab();
c.doc.dispatchEvent(new Event('freeze'));
const stale = requests.shift();
assert.ok(stale.aborted);
stale.grant();
await tick();
c.savesFor('one').save(100);
assert.equal(disk().one.d, 99, 'aborted requests cannot become a second publisher');
assert.equal(journals().length, 1);
b.doc.dispatchEvent(new Event('freeze'));
c.doc.dispatchEvent(new Event('resume'));
requests.shift().grant();
assert.equal(disk().one.d, 100);
assert.equal(journals().length, 0);

// A change made in another window still counts as a player edit during
// sign-in. A format migration made in that window must not count as a turn.
const future = Date.now() + 86400000;
assert.ok(b.savesFor('board').save(98));
await c.retrySaves();
const beforeRead = progress.mark();
b.savesFor('live').save('player');
const upgraded = b.savesFor({ id: 'board', save: { version: 2, migrate: n => ({ n }) } });
assert.deepEqual(upgraded.load(), { n: 98 });
progress.merge({ saves: {
  live: { t: future, d: 'other' },
  board: { t: future, v: 2, gone: true },
} }, beforeRead);
assert.equal(disk().live.d, 'player');
assert.ok(disk().live.t > future);
assert.equal(disk().board.cleared, true);
assert.equal(upgraded.load('empty'), 'empty');
assert.equal(journals().length, 0);

// The writer receives a read-only upgrade from another tab while a newer
// turn in the original schema is already on its way from the cloud.
assert.ok(c.savesFor('legacy').save(1));
const oldRead = progress.mark();
const migrated = b.savesFor({ id: 'legacy', save: { version: 2, migrate: n => ({ n }) } });
assert.deepEqual(migrated.load(), { n: 1 });
assert.equal(JSON.parse(data.get(journals()[0])).data.from, 1);
await c.retrySaves();
assert.equal(disk().legacy.from, 1);
assert.equal(progress.valid(JSON.parse(progress.serialize())), true);
progress.merge({ saves: { legacy: { t: future, d: 2 } } }, oldRead);
assert.deepEqual(migrated.load(), { n: 2 });
await c.retrySaves();
assert.equal(disk().legacy.t, future);
assert.equal(disk().legacy.from, 1);
assert.ok(migrated.save({ n: 3 }));
await c.retrySaves();
assert.equal(disk().legacy.from, undefined);
progress.merge({ saves: { legacy: { t: future + 100, gone: true } } });
assert.deepEqual(migrated.load(), { n: 3 }, 'a genuine v2 move stays protected after journal publication');
assert.equal(journals().length, 0);

// Reverse the two roles. The publisher can play directly into the main
// index while this tab awaits a cloud read. No storage event is required.
const reader = await tab();
const live = c.savesFor('direct'), reset = c.savesFor('reset'), untouched = c.savesFor('before');
live.save('before'); reset.save(1); untouched.save(1);
const directMark = progress.mark();
live.save('latest'); reset.clearSave();
const directUpgrade = c.savesFor({ id: 'before', save: { version: 2, migrate: n => ({ n }) } });
assert.deepEqual(directUpgrade.load(), { n: 1 });
progress.merge({ saves: {
  direct: { t: future, d: 'remote' }, reset: { t: future, d: 'remote' }, before: { t: future, d: 2 },
} }, directMark);
await c.retrySaves();
assert.equal(live.load(), 'latest', 'the publisher played during a delayed cloud read');
assert.equal(reset.load('cleared'), 'cleared');
assert.ok(disk().direct.t > future && disk().reset.t > future);
assert.equal(untouched.load(), 2, 'a format-only upgrade is not a move');
// A turn already committed before a fresh read must obey normal conflict order.
live.save('before next read');
const nextRead = progress.mark();
progress.merge({ saves: { direct: { t: future + 100, d: 'remote' } } }, nextRead);
await c.retrySaves();
assert.equal(live.load(), 'remote');
reader.doc.dispatchEvent(new Event('freeze'));
assert.equal(journals().length, 0);

// A suspended tab can miss the erase event and wake after a fresh install
// has already written its first turn. Its old records must stay erased.
second.save(26);
assert.equal(journals().length, 1);
data.clear();
data.set('gs_device', JSON.stringify('another-device-id'));
const fresh = { first: { t: 8, v: 1, d: 'fresh' } };
data.set(KEY, JSON.stringify(fresh));
await b.retrySaves();
await c.retrySaves();
assert.equal(second.load('new'), 'new');
assert.deepEqual(disk(), fresh);
assert.equal(journals().length, 0);
data.clear();
await c.retrySaves();
assert.deepEqual(disk(), {});
assert.equal(journals().length, 0);

// A fresh page after erasure has a fresh progress module and writer. The
// previous page must not recreate the device or publish any old turns.
assert.equal(second.save(27), false);
assert.equal(data.has('gs_device'), false);
const freshPage = registerHooks({
  resolve(specifier, context, next) {
    const result = next(specifier, context);
    if (/\/(save-record|save-journal|save-local|progress)\.js$/.test(result.url)) return { ...result, url: result.url + '?fresh' };
    return result;
  },
});
for (const api of [null, { request() { throw Error('denied'); } }, { request() { return Promise.reject(Error('denied')); } }]) {
  const fallback = await tab(api);
  await tick();
  assert.ok(fallback.savesFor('offline').save(7));
  assert.equal(disk().offline.d, 7);
  assert.equal(journals().length, 0);
}
freshPage.deregister();
console.log('save journal: independent writes, clear ties, retries, verified cleanup, account protection, handoff, erase and Web Lock fallback ok');

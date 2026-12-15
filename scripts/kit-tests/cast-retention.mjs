// Synthetic sizes exercise the policy without allocating a phone's worth of hair.
import assert from 'node:assert/strict';
import { lifetime, release, releasePass, ownedBy } from '../../src/kit/cleanup.js';
import { castRetention } from '../../src/kit/models/cast-retention.js';

let level = 0;
const mb = 1024 * 1024;
const pieces = new Map(), loading = new Map();
const cache = castRetention(pieces, loading, p => p * mb, () => level);
const a = {}, b = {}, put = (key, p) => pieces.set(key, { p, t: pieces.size });
ownedBy(a, () => {});
for (let i = 0; i < 8; i++) cache.reserve(lifetime(a), 'shared');
cache.reserve(lifetime(b), 'shared');
for (const [k, size] of [['old', 40], ['new', 30], ['tiny', 1], ['shared', 90]]) {
  cache.reserve(lifetime(a), k);
  put(k, size);
}
put('external', 2);
releasePass(a);
cache.trim();
assert.equal(pieces.size, 5, 'the next make pass needs every piece');
release(a);
assert(!cache.inUse('old'));
assert(!pieces.has('old') && pieces.has('new') && pieces.has('tiny'), 'byte limit, most recent pieces first');
assert(cache.inUse('shared') && pieces.has('shared'));
level = 1; cache.trim();
assert.deepEqual([...pieces.keys()], ['tiny', 'shared', 'external']);
level = 3; cache.trim();
assert.deepEqual([...pieces.keys()], ['shared', 'external']);
release(b);
assert.deepEqual([...pieces.keys()], ['external'], 'standalone human.ready() retains the original tool contract');

for (const adopted of [true, false]) {
  const first = lifetime(), second = lifetime(), key = 'asset-' + adopted;
  let done;
  const ready = new Promise(resolve => { done = resolve; });
  loading.set(key, ready);
  cache.reserve(first, key);
  first.release();
  if (adopted) cache.reserve(second, key);
  put(key, 60);
  loading.delete(key);
  done(); await ready;
  assert.equal(pieces.has(key), adopted, 'an early departure cannot evict a later card’s work');
  second.release();
  assert(!pieces.has(key));
}

level = 0;
const layers = castRetention(pieces, loading, p => p * mb, () => level, p => p === 85 && 8);
const card = lifetime();
layers.reserve(card, 'lead');
put('lead', 85);
card.release();
assert(!pieces.has('lead'));
assert.equal(pieces.get('lead:body').p, 8);
layers.reserve(lifetime(a), 'lead:body');
level = 2; layers.trim();
assert(pieces.has('lead:body'));
release(a);
assert(!pieces.has('lead:body'));

// A WebGL read that found the full entry in IndexedDB settles after departure.
const gone = lifetime();
layers.reserve(gone, 'other');
layers.reserve(gone, 'other:body');
const pending = Promise.resolve();
loading.set('other:body', pending);
gone.release();
put('other', 85);
loading.delete('other:body');
await pending;
assert(!pieces.has('other'), 'release the late full entry too');

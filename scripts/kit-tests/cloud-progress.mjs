// node scripts/kit-test.mjs cloud-progress
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';

const data = new Map([['gs_progress', '{'], ['section', '[]']]);
let full = false, brokenKey = '', dropped = '';
Object.defineProperty(globalThis, 'localStorage', { value: {
  get length() { return data.size; },
  key: i => [...data.keys()][i] ?? null,
  getItem(key) { if (brokenKey === key) throw Error('Unreadable'); return data.get(key) ?? null; },
  setItem(key, value) { if (full) throw Error('Quota'); if (key !== dropped) data.set(key, value); },
} });
const { progress, localSection } = await import('../../src/kit/progress.js');
assert.equal(progress.storage, 'blocked');
progress.win('local');
assert.equal(data.get('gs_progress'), '{', 'leave unread data alone');
assert.throws(() => progress.serialize());
const prior = { v: 1, updated: 1, bests: {}, trophies: {}, by: {
  old: { earned: 20, spent: 0, wins: { before: 1 }, plays: {}, bought: {}, used: {} },
} };
data.set('gs_progress', JSON.stringify(prior));
progress.retry();
assert.equal(progress.totalWins(), 2);
assert.equal(progress.credits, 40);
assert.equal(progress.storage, 'durable');

const section = localSection('section', {}, x => Object.values(x).every(Number.isFinite), x => Object.assign(section.value, x));
progress.section('extra', section);
section.value.next = 3;
section.save(section.value);
assert.equal(progress.storage, 'blocked');
assert.equal(data.get('section'), '[]');
assert.throws(() => progress.serialize());
data.set('section', '{"other":7}');
full = true;
progress.retry();
assert.equal(progress.storage, 'pending');
assert.equal(data.get('section'), '{"other":7}');
progress.win('local');
assert.equal(progress.credits, 50);
full = false;
progress.retry();
assert.equal(progress.storage, 'durable');
assert.deepEqual(JSON.parse(data.get('section')), { other: 7, next: 3 });
// A write can return normally without the new bytes being visible. The old record must
// remain readable while the new edit stays in memory for retry.
for (const key of ['gs_progress', 'section']) {
  const previous = data.get(key);
  dropped = key;
  if (key === 'gs_progress') progress.score('retry', 9);
  else section.save(Object.assign(section.value, { more: 2 }));
  assert.equal(data.get(key), previous);
  assert.equal(progress.storage, 'pending', key + ' needs confirmation');
  dropped = '';
  progress.retry();
  assert.equal(progress.storage, 'durable');
  assert.notEqual(data.get(key), previous);
}
assert.equal(progress.valid(JSON.parse(progress.serialize())), true);
assert.equal(progress.valid({ ...prior, extra: { n: null } }), false);
assert.equal(progress.valid({ ...prior, bests: { n: Infinity } }), false);
assert.equal(progress.valid({ ...prior, by: { old: { ...prior.by.old, spent: -1 } } }), false);
assert.equal(progress.valid({ ...prior, unknown: {} }), false);

// A bad score used to be stored as null, making every other game's progress unreadable too.
assert.equal(progress.score('good', 8.25), true);
const original = data.get('gs_progress');
for (const bad of [NaN, Infinity, -Infinity, '10', null, undefined, 3n]) assert.equal(progress.score('bad', bad), false);
for (const id of ['constructor', '__proto__', '']) {
  assert.equal(progress.score(id, 1), false);
  progress.played(id); progress.win(id); progress.grant(id);
  assert.equal(progress.best(id), 0); assert.equal(progress.wins(id), 0); assert.equal(progress.hasTrophy(id), false);
}
assert.equal(data.get('gs_progress'), original);
data.delete('gs_progress_migrated');
data.set('gs_best_bad', 'Infinity');
data.set('gs_best_constructor', '100');
data.set('gs_best_good', '5');
data.set('gs_best_late', '17.75');
brokenKey = 'gs_best_late';
await import('../../src/kit/progress.js?partial');
assert.equal(data.get('gs_progress_migrated'), undefined, 'an incomplete import must be retried');
brokenKey = ''; full = true;
const { progress: pending } = await import('../../src/kit/progress.js?pending');
assert.equal(pending.storage, 'pending');
assert.equal(data.get('gs_progress'), original);
full = false; pending.retry();
assert.equal(pending.storage, 'durable');
const { progress: reopened } = await import('../../src/kit/progress.js?reopened');
assert.equal(reopened.storage, 'durable');
assert.equal(reopened.credits, 50);
assert.deepEqual(reopened.state.bests, { good: 8.25, late: 17.75, retry: 9 });
assert.ok(reopened.valid(JSON.parse(reopened.serialize())));
assert.equal(data.get('gs_progress_migrated'), 'true');

// Exercise the real save sections without launching a renderer or a network client.
const stubs = new Map([
  ['hearts.js', "export const HEARTS_URL = '', apiPost = () => { throw Error('Unexpected post') }"],
  ['perf.js', 'export const perf = {}'],
  ['steer.js', 'export const steerState = {}'],
].map(([name, source]) => [new URL('../../src/' + name, import.meta.url).href, source]));
const hook = registerHooks({
  load(url, context, next) {
    return stubs.has(url) ? { format: 'module', source: stubs.get(url), shortCircuit: true } : next(url, context);
  },
});
// The first QA database (b4be4cf9) predated rating timestamps. The next version
// retained those rows in gs_qa and could put them in the cloud unchanged.
data.set('gs_qa', JSON.stringify({ legacy: { r: -1, plays: 4, secs: 50 } }));
const { brainsFor, playerProfile } = await import('../../src/brainstore.js');
const { logRound, setRating, rating, stats } = await import('../../src/qa.js');
hook.deregister();
assert.equal(progress.storage, 'durable');
assert.deepEqual(stats('legacy'), { r: -1, t: 0, plays: 4, secs: 50 });
const firstRatings = { ...prior, ratings: { older: { r: 1, plays: 3, secs: 32 }, legacy: { r: 1, plays: 2, secs: 70 } } };
assert.ok(progress.valid(firstRatings));
for (const invalid of [{ r: -1, plays: 0 }, { r: -1, plays: 0, secs: 0, t: null }, { r: 1, plays: 1, secs: 1, extra: 1 }])
  assert.equal(progress.valid({ ...prior, ratings: { older: invalid } }), false);
setRating('legacy', 0);
progress.merge(firstRatings, progress.mark());
assert.deepEqual(stats('older'), { r: 1, t: 0, plays: 3, secs: 32 });
assert.equal(rating('legacy'), 0, 'a later reset has priority over a legacy rating');
assert.equal(stats('legacy').secs, 70);
setRating('older', -1);
assert.ok(stats('older').t > 0);
assert.equal(JSON.parse(data.get('gs_qa')).older.r, -1);
const game = brainsFor('test');
assert.ok(game.save('level', 'weights'));
assert.ok(playerProfile.write('jump', 1.25, 2));
logRound('test', 1500); setRating('test', 1);
const previous = progress.serialize();
for (const bad of ['constructor', 'toString', '__proto__', '', null, 42]) {
  assert.equal(game.load(bad), null);
  assert.equal(game.save(bad, 'new'), false);
  assert.equal(brainsFor(bad).save('valid', 'new'), false);
  assert.equal(playerProfile.write(bad, 0, 0), false);
  setRating(bad, 1); logRound(bad, 500);
}
for (const bad of [NaN, Infinity, '5', null, 4n]) {
  assert.equal(playerProfile.write('jump', bad, 2), false);
  setRating('test', bad); logRound('test', bad);
}
assert.equal(progress.serialize(), previous, 'invalid names or numbers cannot corrupt the next cloud snapshot');
assert.equal(game.load('level'), 'weights');
assert.equal(playerProfile.read().jump.v, 1.25);
assert.equal(rating('test'), 1);
assert.equal(stats('test').secs, 2);
assert.ok(progress.valid(JSON.parse(previous)));

// A newer app version or an older suspended tab can change a section after
// startup. Preserve the newly visible rows during the next local edit.
const later = Date.now() + 1000;
data.set('gs_qa', JSON.stringify({ ...JSON.parse(data.get('gs_qa')), test: { t: later, r: 0, plays: 7, secs: 40 } }));
data.set('gs_brains', JSON.stringify({ test: { t: later, b: { level: 'weights', second: 'memo' } } }));
data.set('gs_player', JSON.stringify({ t: later, k: { ...playerProfile.read(), aim: { v: 4, n: 8 } } }));
setRating('test', -1);
logRound('test', 1000);
assert.equal(stats('test').plays, 8);
assert.equal(stats('test').secs, 41);
assert.ok(stats('test').t > later);
assert.ok(game.save('level', 'next'));
assert.ok(playerProfile.write('jump', 1.5, 3));
assert.equal(JSON.parse(data.get('gs_brains')).test.b.second, 'memo');
assert.equal(JSON.parse(data.get('gs_player')).k.aim.v, 4);
assert.equal(JSON.parse(data.get('gs_qa')).test.r, -1);

for (const [key, edit] of [['gs_qa', () => setRating('test', 0)],
  ['gs_brains', () => game.save('level', 'offline')], ['gs_player', () => playerProfile.write('jump', 2, 4)]]) {
  const previous = data.get(key);
  data.set(key, '{"future":null}');
  edit();
  assert.equal(data.get(key), '{"future":null}', 'newer or unreadable data must survive');
  assert.equal(progress.storage, 'blocked');
  assert.throws(() => progress.serialize());
  data.set(key, previous);
  progress.retry();
  assert.equal(progress.storage, 'durable');
}
assert.equal(rating('test'), 0);
assert.equal(game.load('level'), 'offline');
assert.equal(playerProfile.read().jump.v, 2);
brokenKey = 'gs_qa';
assert.throws(() => progress.serialize(), 'a failed read during upload must stop replacement');
brokenKey = '';
// A replacement made by another tab while the key was unreadable must
// beat our earlier rating. Only after-failure edits should be rebased.
const repaired = JSON.parse(data.get('gs_qa'));
repaired.test = { ...repaired.test, r: 1, t: repaired.test.t + 100 };
data.set('gs_qa', JSON.stringify(repaired));
progress.retry();
assert.equal(rating('test'), 1, 'preserve edits made by another tab during a read interruption');
assert.ok(progress.valid(JSON.parse(progress.serialize())));
brokenKey = 'gs_qa';
setRating('test', -1);
brokenKey = '';
repaired.test.t += 10000;
data.set('gs_qa', JSON.stringify(repaired));
progress.retry();
assert.equal(rating('test'), -1, 'a new edit during a failed read survives a fast clock');
assert.ok(stats('test').t > repaired.test.t);

// A final safe timestamp is readable. A subsequent edit or a clock-skew rebase
// must never write an unsafe integer and spoil the whole section on restart.
const limit = Number.MAX_SAFE_INTEGER;
const lateClock = { ...prior, ratings: { capped: { t: limit, r: 1, plays: 0, secs: 0 } },
  player: { t: limit, k: {} }, brains: { capped: { t: limit, b: { level: 'existing' } } } };
assert.ok(progress.valid(lateClock));
const beforeLate = progress.mark();
setRating('capped', -1);
assert.throws(() => progress.merge(lateClock, beforeLate), 'an exhausted remote clock cannot be advanced');
assert.ok(progress.valid(JSON.parse(progress.serialize())));
progress.merge(lateClock, progress.mark());
const beforeEdit = progress.serialize();
assert.equal(brainsFor('capped').save('level', 'new'), false);
assert.equal(playerProfile.write('jump', 2, 4), false);
setRating('capped', -1);
assert.equal(progress.serialize(), beforeEdit);

// Two phones make progress independently. The same events must converge on
// identical cloud bytes, or each phone uploads its own key order every resume.
const device = wins => ({ earned: 10, spent: 0, wins, plays: {}, bought: {}, used: {} });
const a = { v: 1, updated: 7, trophies: { first: 500 }, bests: { red: 4 },
  by: { shared: device({ red: 1 }), a: device({}) } };
const b = { v: 1, updated: 9, trophies: { second: 200, first: 100 }, bests: { blue: 9 },
  by: { b: device({}), shared: device({ blue: 1 }) } };
async function from(name, local, remote, ids) {
  data.set('gs_progress', JSON.stringify(local));
  const { progress: p } = await import('../../src/kit/progress.js?' + name);
  const saves = Object.fromEntries(ids.map(id => [id, { t: 1, d: { z: 1, a: 2 } }]));
  p.section('saves', { snapshot: () => saves });
  p.merge(remote, p.mark());
  const first = p.serialize();
  p.merge(remote, p.mark());
  assert.equal(p.serialize(), first, 'duplicates do not change the cloud payload');
  assert.deepEqual(Object.keys(JSON.parse(first).saves.red.d), ['z', 'a'], 'the game controls its payload order');
  return first;
}
const left = await from('left', a, b, ['red', 'blue']), right = await from('right', b, a, ['blue', 'red']);
assert.equal(left, right, 'the same progress serializes identically on either device');
assert.equal(JSON.parse(right).trophies.first, 100, 'the first time the trophy was earned survives');

// Two windows share a device counter but may start before either window wins.
// A stale wallet must learn about the last committed turn before awarding or spending.
data.delete('gs_progress');
const { progress: one } = await import('../../src/kit/progress.js?tab1');
const { progress: two } = await import('../../src/kit/progress.js?tab2');
one.win('red');
two.win('blue');
assert.deepEqual(one.win('blue'), { first: false, paid: 10 }, 'a stale window cannot award another first win');
assert.equal(one.credits, 50);
const boost = { id: 'boost', kind: 'boost', price: 5 };
assert.equal(one.buy('red', boost), true);
assert.equal(two.use('red', boost), true);
assert.equal(one.use('red', boost), false, 'a consumed boost cannot be spent twice');
one.score('red', 20);
two.score('blue', 30);
assert.deepEqual(JSON.parse(one.serialize()).bests, { red: 20, blue: 30 });
const { progress: again } = await import('../../src/kit/progress.js?tabs-restarted');
assert.equal(again.credits, 45);
assert.equal(again.totalWins(), 3);
assert.equal(again.owned('red', boost), 0);

// A stale client may encounter a newer wallet format while the app is open.
const priorWallet = data.get('gs_progress');
data.set('gs_progress', '{"v":2}');
one.win('red');
assert.equal(one.storage, 'blocked');
assert.throws(() => one.serialize());
assert.equal(data.get('gs_progress'), '{"v":2}');
data.set('gs_progress', priorWallet);
one.retry();
assert.equal(one.storage, 'durable');
assert.equal(one.credits, 55, 'the offline win joins the repaired wallet');
assert.equal(one.totalWins(), 4);
const id = JSON.parse(data.get('gs_device'));
const last = { ...prior, by: { ...prior.by, [id]: { earned: limit, spent: limit, wins: { red: limit },
  plays: { red: limit }, bought: {}, used: {} } } };
data.set('gs_progress', JSON.stringify(last));
const { progress: capped } = await import('../../src/kit/progress.js?limit');
const priorBytes = capped.serialize();
capped.played('red');
assert.equal(capped.win('red', 0).paid, 0);
assert.equal(capped.win('blue', 10).paid, 0);
assert.equal(capped.buy('red', boost), false);
assert.equal(capped.serialize(), priorBytes, 'failed counter increments cannot corrupt the next launch');
assert.deepEqual(JSON.parse(data.get('gs_progress')), last);
console.log('cloud progress: protected local wallet and sections, recovery after corrupt reads and quota, safe score import ok');

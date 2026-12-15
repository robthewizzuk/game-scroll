// Stand in for a parked window. Storage events never arrive, even after an
// erase and launch into a different, fully working platform account.
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';

const data = new Map();
let blocked, full;
globalThis.document = new EventTarget();
Object.defineProperty(globalThis, 'localStorage', { value: {
  get length() { return data.size; },
  key: i => [...data.keys()][i] ?? null,
  getItem(key) { if (key === blocked) throw Error('unavailable'); return data.get(key) ?? null; },
  setItem(key, value) { if (key === full) throw Error('quota'); data.set(key, String(value)); },
  removeItem(key) { data.delete(key); },
} });
const put = (key, value) => data.set(key, JSON.stringify(value));
const blank = { v: 1, updated: 1, by: {}, trophies: {}, bests: { fresh: 7 } };
const original = 'original-profile-123';
put('gs_device', original);
put('gs_progress', blank);
blocked = 'gs_device';
const { progress: recovering } = await import('../../src/kit/progress.js?blocked');
assert.equal(recovering.storage, 'blocked');
assert.equal(JSON.parse(data.get('gs_device')), original, 'a failed device read must not replace the identity');
assert.equal(recovering.best('fresh'), 0, 'do not import an unconfirmed profile');
recovering.win('during');
blocked = null;
recovering.retry();
assert.equal(recovering.storage, 'durable');
assert.equal(recovering.best('fresh'), 7);
assert.equal(recovering.wins('during'), 1);
data.clear();
full = 'gs_device';
const { progress: first } = await import('../../src/kit/progress.js?quota');
assert.equal(first.storage, 'blocked');
first.win('offline');
assert.equal(data.has('gs_progress'), false);
full = null;
first.retry();
assert.equal(first.storage, 'durable');
assert.equal(first.wins('offline'), 1);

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
const { progress, writeProgress } = await import('../../src/kit/progress.js');
const { createCloudSync } = await import('../../src/kit/cloud-sync.js');
const { savesFor, retrySaves } = await import('../../src/saves.js');
const { brainsFor, playerProfile } = await import('../../src/brainstore.js');
const { setRating, logRound } = await import('../../src/qa.js');
hook.deregister();
const turn = savesFor('earlier');
assert.ok(turn.save('old turn'));
progress.win('earlier');
assert.ok(playerProfile.write('oldprofile', .9, 1));
assert.ok(brainsFor('earlier').save('oldbrain', 'old'));
setRating('earlier', 1);
put('gs_cloud', { account: 'original' });
assert.throws(() => writeProgress('gs_cloud', '{"account":"racing-link"}'), { reason: 'account' });
assert.equal(JSON.parse(data.get('gs_cloud')).account, 'original', 'a competing first link must not overwrite this binding');
assert.equal(progress.score('initial-link', 9), true, 'the first account binding is valid');
put('gs_cloud', { account: 'original', ack: { revision: 'same-user', bytes: 320, at: 12 } });
assert.equal(progress.score('same-user', 5), true);
const stable = new Map(data);
let reads = 0, saves = 0;
const provider = {
  async signIn() { return { signedIn: true, account: 'another' }; },
  async loadGame() { reads++; return { account: 'another', state: 'empty', count: 0, all: [], revision: 'empty' }; },
  async saveGame({ data }) { saves++; return { account: 'another', acknowledged: true, revision: 'rev', bytes: Buffer.byteLength(data) }; },
};
async function rejectStale() {
  const before = new Map(data);
  assert.equal(progress.storage, 'blocked');
  progress.played('fresh');
  assert.equal(progress.win('fresh').paid, 0);
  assert.equal(progress.score('fresh', 20), false);
  assert.equal(playerProfile.write('newprofile', .5, 1), false);
  assert.equal(brainsFor('fresh').save('newbrain', 'new'), false);
  setRating('fresh', -1); logRound('fresh', 500);
  assert.equal(turn.save('new'), false);
  turn.clearSave();
  progress.retry(); await retrySaves();
  assert.throws(() => progress.serialize());
  assert.throws(() => progress.merge(blank));
  const cloud = createCloudSync(provider, () => {}, () => {});
  await cloud.retry();
  assert.equal(cloud.status.error, 'account');
  assert.equal(cloud.connected, false);
  assert.equal(reads + saves, 0, 'never use a different provider even when it would work');
  assert.deepEqual(data, before);
}
put('gs_cloud', { account: 'another' });
await rejectStale();
data.delete('gs_cloud');
await rejectStale();
data.set('gs_cloud', stable.get('gs_cloud'));
assert.equal(progress.storage, 'durable');
assert.equal(turn.load(), 'old turn');
// The provider account alone is insufficient: the same player can erase
// this installation while its successful read is still outstanding.
const delayed = createCloudSync({
  async signIn() { return { signedIn: true, account: 'original' }; },
  async loadGame() {
    put('gs_device', 'new-installation-0123');
    return { account: 'original', state: 'loaded', count: 1, all: [JSON.stringify(blank)], revision: 'remote' };
  },
  async saveGame() { saves++; },
}, () => {}, () => {});
await delayed.retry();
assert.equal(delayed.status.error, 'account');
assert.equal(progress.best('fresh'), 0);
assert.equal(saves, 0);
assert.equal(data.get('gs_progress'), stable.get('gs_progress'));
data.clear();
await rejectStale();
put('gs_device', 'fresh-profile-987654');
put('gs_progress', blank);
put('gs_cloud', { account: 'another' });
await rejectStale();
const { progress: relaunched } = await import('../../src/kit/progress.js?new');
assert.equal(relaunched.credits, 0);
assert.equal(relaunched.best('fresh'), 7);
assert.equal(relaunched.win('fresh').paid, 20);

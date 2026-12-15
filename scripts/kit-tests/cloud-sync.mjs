// node scripts/kit-test.mjs cloud-sync
import assert from 'node:assert/strict';
import { Capacitor } from '@capacitor/core';

// Real progress and slot code, synthetic Capacitor provider. No service credentials or network.
const data = new Map();
let quotaKey = null, dropKey = null;
Object.defineProperty(globalThis, 'localStorage', { value: {
  getItem: key => data.get(key) ?? null,
  setItem(key, value) { if (key === quotaKey) throw Error('quota'); if (key !== dropKey) data.set(key, value); },
} });
globalThis.document = new EventTarget();
const events = new EventTarget();
globalThis.addEventListener = events.addEventListener.bind(events);
const hide = hidden => { document.hidden = hidden; document.dispatchEvent(new Event('visibilitychange')); };
const tick = () => new Promise(done => setImmediate(done));
const deferred = () => { let resolve; const promise = new Promise(r => { resolve = r; }); return { promise, resolve }; };

const account = 'test-a';
let auth = { signedIn: true, account }, read = () => { throw Error('offline'); };
let write = request => ack(request), busy = 0, peak = 0;
const calls = [], saves = [], boards = [];
const provider = {
  async signIn() { calls.push('signIn'); return auth; },
  async loadGame(input) { calls.push('load'); return read(input); },
  async unlockAchievement(input) { boards.push(input); },
  async submitScore(input) { boards.push(input); },
  async saveGame(input) {
    calls.push('save'); saves.push(input); peak = Math.max(peak, ++busy);
    try { return await write(input); } finally { busy--; }
  },
};
Capacitor.PluginHeaders = [{ name: 'GameServices', methods: Object.keys(provider).map(name => ({ name, rtype: 'promise' })) }];
Capacitor.nativePromise = (_, method, args) => provider[method](args);
Capacitor.isNativePlatform = () => true;
Capacitor.getPlatform = () => 'android';
const { ANDROID } = await import('../../src/kit/platform-ids.js');
ANDROID.achievements.test = 'synthetic-achievement';
ANDROID.leaderboards['total-wins'] = 'synthetic-board';
const { progress } = await import('../../src/kit/progress.js');
const { savesFor } = await import('../../src/saves.js');
const { services } = await import('../../src/kit/services.js');
const turn = savesFor('turn');
const ack = ({ data }) => ({ account, acknowledged: true, revision: 'ack-' + saves.length, bytes: Buffer.byteLength(data) });
const loaded = (...all) => ({ account, state: 'loaded', revision: 'read', count: all.length, all });
const missing = { account, state: 'empty', revision: 'empty', count: 0, all: [] };
const copy = (fields = {}) => JSON.stringify({ v: 1, updated: 1, by: {}, trophies: {}, bests: {}, ...fields });
const older = copy({ bests: { old: 123 } });
const changes = [];
services.on(() => changes.push(services.sync));

// An older Android plugin resolves conflicts on read. Never even call loadGame on that bridge.
auth = { signedIn: true };
await services.init([]);
assert.deepEqual(calls, ['signIn']);
assert.equal(services.sync.error, 'bridge');
auth = { signedIn: true, account };
quotaKey = 'gs_cloud';
await services.retry();
assert.equal(services.sync.error, 'local', 'cannot bind account');
assert.deepEqual(calls, ['signIn', 'signIn']);
quotaKey = null;
dropKey = 'gs_cloud';
await services.retry();
assert.equal(services.sync.error, 'local', 'cannot confirm account binding');
assert.equal(calls.at(-1), 'signIn', 'never call the provider for an unconfirmed profile');
dropKey = null;
// Original regression: the failed read on launch must not cause a save, even after more edits or hide.
await services.retry();
assert.deepEqual(calls.slice(-2), ['signIn', 'load']);
assert.equal(services.sync.error, 'read');
assert.equal(services.sync.pending, true);
progress.win('turn'); hide(true); await tick();
assert.equal(saves.length, 0);
document.hidden = false;
assert.equal(JSON.parse(data.get('gs_cloud')).account, account);
auth = { signedIn: true, account: 'other' };
await services.retry();
assert.equal(services.sync.error, 'account', 'a failed first read cannot unbind the local profile');
assert.equal(calls.at(-1), 'signIn');
auth = { signedIn: true, account };

// Partial reads, old bridge shapes, an invalid conflict copy or an unknown field must all fail closed.
for (const result of [
  null, {}, { all: [] }, { ...missing, all: [older] }, { ...missing, data: older }, { ...missing, pending: true },
  { ...loaded(older), pending: 'unknown' }, { ...loaded(older), all: Array(1) },
  { ...loaded(older), count: 2 }, { ...loaded(older), revision: '' }, { ...loaded(older), account: 'other' },
  loaded(older, ''), loaded(older, '{'), loaded(older, 'null'), loaded(older, '{}'),
  loaded(older, copy({ v: 2 })), loaded(older, copy({ future: {} })),
  loaded(older, copy({ by: { other: { earned: 3 } } })), loaded(older, copy({ bests: { x: '4' } })),
  loaded(older, copy({ saves: { broken: { t: 1, z: '!!!' } } })),
  loaded(older, copy({ by: JSON.parse('{"__proto__":{}}') })),
]) {
  read = () => result;
  await services.retry();
  assert.equal(services.sync.state, 'blocked');
  assert.equal(progress.best('old'), 0, 'never merge a subset');
  assert.equal(saves.length, 0, 'never replace an unreadable slot');
}
read = () => missing;
await services.retry();
assert.equal(saves.length, 1);
assert.equal(saves[0].revision, 'empty');
assert.equal(services.sync.pending, false);
assert.equal(services.sync.state, 'synced');
assert.equal(JSON.parse(data.get('gs_cloud')).ack.revision, 'ack-1');
await services.unlock('test');
await services.reportRun({});
assert.ok(boards.some(x => x.leaderboardId === 'synthetic-board'));
assert.ok(boards.some(x => x.id === 'synthetic-achievement'));
assert.ok(boards.every(x => x.account === account));

// Local edits during a delayed read survive, even if a different device's clock is ahead.
const loading = deferred();
read = () => loading.promise;
hide(false); await tick();
assert.equal(services.sync.state, 'loading');
data.set('gs_saves', JSON.stringify({ oldBoard: { t: 10, d: 2 } }));
const board = savesFor({ id: 'oldBoard', save: { version: 2, migrate: turn => ({ turn }) } });
assert.deepEqual(board.load(), { turn: 2 });
turn.save({ text: '♛ local' });
progress.win('turn');
const cleared = { t: 500, v: 2, r: 9, w: 'other', gone: true };
loading.resolve(loaded(older, copy({ bests: { new: 999 }, saves: { oldBoard: cleared, turn: { t: Date.now() + 60000, d: { text: 'remote' } } } })));
await tick();
assert.equal(saves.length, 2);
assert.equal(services.sync.state, 'synced');
const merged = JSON.parse(saves.at(-1).data);
assert.deepEqual(merged.bests, { old: 123, new: 999 });
assert.deepEqual(merged.saves.turn.d, { text: '♛ local' });
assert.equal(board.load(), null);
const { cleared: deleted, z, ...stamp } = merged.saves.oldBoard;
assert.ok(deleted === true && z);
assert.deepEqual({ ...stamp, gone: true }, cleared, 'a migration is not a new turn');
assert.equal(progress.totalWins(), 2);
assert.equal(services.sync.acknowledgedBytes, Buffer.byteLength(saves.at(-1).data));
assert.ok(services.sync.acknowledgedBytes > saves.at(-1).data.length);
assert.ok(changes.some(s => s.state === 'saving' && s.pending && s.bytes === services.sync.acknowledgedBytes));

// A paused write and repeated background notifications must never start a second overlapping write.
const paused = deferred();
write = async request => { await paused.promise; return ack(request); };
progress.score('turn', 5);
assert.equal(services.sync.state, 'pending');
hide(true); await tick();
assert.equal(saves.length, 3);
assert.equal(saves[2].revision, 'ack-2');
turn.save({ text: 'edit during write' }); progress.score('turn', 7);
hide(true); await tick();
assert.equal(saves.length, 3);
paused.resolve(); await tick();
assert.equal(peak, 1);
assert.equal(saves.length, 4);
assert.equal(saves[3].revision, 'ack-3');
assert.deepEqual(JSON.parse(saves.at(-1).data).saves.turn.d, { text: 'edit during write' });
assert.equal(JSON.parse(saves.at(-1).data).bests.turn, 7);
assert.equal(services.sync.pending, false);
document.hidden = false;
read = () => loaded(saves.at(-1).data);
await services.retry();
assert.equal(saves.length, 4, 'identical bytes need no replacement');

// Wrong account, corrupt receipt, unreadable local index and a failed section merge all bar uploads.
auth = { signedIn: true, account: 'test-b' };
const n = calls.length;
await services.retry();
assert.deepEqual(calls.slice(n), ['signIn']);
assert.equal(services.sync.error, 'account');
const reports = boards.length;
await services.unlock('test');
await services.reportRun({});
assert.equal(boards.length, reports, 'never send progress to a different account');
auth = { signedIn: true, account };
const receipt = data.get('gs_cloud'), slots = data.get('gs_saves');
read = () => {
  data.set('gs_cloud', JSON.stringify({ account: 'another' }));
  return loaded(copy({ bests: { wrongBinding: 12 } }));
};
await services.retry();
assert.equal(services.sync.error, 'account');
assert.equal(progress.best('wrongBinding'), 0, 'recheck local ownership before merging');
assert.equal(saves.length, 4);
data.set('gs_cloud', '{');
await services.retry();
assert.equal(services.sync.error, 'local');
data.set('gs_cloud', receipt);
data.set('gs_saves', '{');
read = () => loaded(copy({ bests: { dangerous: 99 } }));
await services.retry();
assert.equal(services.sync.error, 'local');
assert.equal(progress.best('dangerous'), 0);
data.set('gs_saves', slots);
progress.section('custom', { snapshot: () => ({}), merge() { throw Error('merge failed'); } });
read = () => loaded(copy({ custom: {} }));
await services.retry();
assert.equal(services.sync.error, 'local');
assert.equal(saves.length, 4);
progress.section('custom', { snapshot: () => ({}), merge() {} });

// A rejected, partial or wrong-account ack leaves the last good receipt intact. Each retry rereads.
read = () => loaded(older);
for (const result of [null, {}, { acknowledged: true }, { account: 'other' }, { bytes: 1 }, { revision: '' }, { pending: 'true' }]) {
  const before = calls.length;
  write = request => result === null ? Promise.reject(Error('failed')) : Object.keys(result).length && !result.acknowledged ? { ...ack(request), ...result } : result;
  await services.retry();
  assert.deepEqual(calls.slice(before), ['signIn', 'load', 'save']);
  assert.equal(services.sync.state, result?.account === 'other' ? 'blocked' : 'failed');
  assert.equal(services.sync.pending, true);
  assert.equal(data.get('gs_cloud'), receipt);
}
write = ack;
dropKey = 'gs_cloud';
await services.retry();
assert.equal(services.sync.error, 'local', 'an unconfirmed receipt needs retry');
assert.equal(services.sync.pending, true);
assert.equal(data.get('gs_cloud'), receipt);
dropKey = null;
hide(false); await tick();
assert.equal(services.sync.state, 'synced');
assert.equal(services.sync.pending, false);
assert.equal(JSON.parse(data.get('gs_cloud')).ack.revision, 'ack-' + saves.length);
const confirmed = data.get('gs_cloud');
progress.score('turn', 10);
write = request => ({ ...ack(request), pending: true, acknowledged: false });
await services.retry();
assert.equal(services.sync.state, 'queued');
assert.equal(services.sync.pending, true);
assert.equal(data.get('gs_cloud'), confirmed, 'a Play Games offline commit cannot confirm the upload');
read = () => ({ ...loaded(saves.at(-1).data), pending: true });
await services.retry();
assert.equal(services.sync.state, 'queued');
assert.equal(data.get('gs_cloud'), confirmed);
read = () => loaded(saves.at(-1).data);
events.dispatchEvent(new Event('online')); await tick();
assert.equal(services.sync.state, 'synced');
assert.equal(services.sync.pending, false);
// A fresh coordinator still sees the local binding. A Game Center account change during
// a read invalidates the result even if that late response echoes the old account.
const { createCloudSync } = await import('../../src/kit/cloud-sync.js');
const fresh = createCloudSync(provider, () => {}, () => {});
auth = { signedIn: true, account: 'test-b' };
const attempts = saves.length;
await fresh.retry();
assert.equal(fresh.status.error, 'account');
auth = { signedIn: true, account };
const late = deferred();
read = () => late.promise;
const waiting = fresh.retry();
await tick();
auth = { signedIn: true, account: 'test-b' };
fresh.accountChanged();
late.resolve(loaded(copy({ bests: { wrong: 77 } })));
await waiting;
assert.equal(progress.best('wrong'), 0);
assert.equal(fresh.status.error, 'account');
assert.equal(saves.length, attempts);
console.log('cloud sync: failed/partial reads, account binding and rotation, conflicts, clock skew, UTF-8, single writer, explicit acknowledgements, resume ok');

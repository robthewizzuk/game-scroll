// Node only. Load the real production reporters against isolated storage
// and a deferred fetch stub. There is no browser, network or native plugin.
import assert from 'node:assert/strict';
import { createServer } from 'vite';
import { fileURLToPath } from 'node:url';
import { relative, sep } from 'node:path';

const origin = 'https://report-tests.invalid';
const game = 'arrow-maze', requests = [], data = new Map(), blocked = new Set();
const statsKey = 'gs_stats_pending', perfKey = 'gs_perf_pending';
const dropped = new Set();
let unreadable = '';
const read = k => JSON.parse(data.get(k) || 'null');
const write = (k, value) => data.set(k, JSON.stringify(value));
Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
  getItem(k) { if (k === unreadable) throw Error('private mode'); return data.get(k) ?? null; },
  setItem(k, v) { if (blocked.has(k)) throw Error('quota'); if (!dropped.has(k)) data.set(k, v); },
  removeItem: k => data.delete(k),
} });
process.env.VITE_HEARTS_URL = origin;
globalThis.fetch = (url, options) => {
  const { body, signal, keepalive } = options;
  const deferred = Promise.withResolvers();
  requests.push({ body, signal, keepalive, url, ...deferred });
  return deferred.promise;
};
const root = fileURLToPath(new URL('../../', import.meta.url));
const path = file => '/' + relative(root, fileURLToPath(file)).split(sep).join('/');
let vite, perf, stats, listeners;
function listen(type, fn) { (listeners[type] ||= []).push(fn); }
const emit = (type, event) => { for (const fn of listeners[type] || []) fn(event); };
async function reload() {
  await vite?.close();
  vite = await createServer({
    root, mode: 'production', configFile: false, envFile: false, appType: 'custom', logLevel: 'error',
    server: { middlewareMode: true, ws: false, hmr: false, watch: null },
    optimizeDeps: { noDiscovery: true, include: [] },
  });
  listeners = {};
  Object.assign(globalThis, {
    innerWidth: 400, innerHeight: 840, gsDesktop: { os: 'linux' },
    addEventListener: listen, document: { visibilityState: 'visible', addEventListener: listen }, setInterval: () => 0,
  });
  ({ perf } = await vite.ssrLoadModule(path(new URL('../../src/perf.js', import.meta.url))));
  ({ playstats: stats } = await vite.ssrLoadModule(path(new URL('../../src/playstats.js', import.meta.url))));
  await Promise.resolve();
}
function send(reporter, background = false) {
  const count = requests.length, done = reporter.flush(background);
  assert.equal(requests.length, count + 1);
  const r = requests.at(-1), body = JSON.parse(r.body);
  assert.equal(r.url, origin + (reporter === perf ? '/perf' : '/stats'));
  assert.match(body.batch, /^[0-9a-f]{32}$/);
  assert.ok(Buffer.byteLength(r.body) <= (reporter === perf ? 12000 : 8000));
  return {
    ...r, body,
    reply(status = 200) {
      if (status === 0) r.reject(Error('reply lost'));
      else r.resolve({ status, ok: status < 300 });
      return done;
    },
  };
}
async function quiet() {
  const n = requests.length;
  const done = Promise.all([perf.flush(), stats.flush()]);
  assert.equal(requests.length, n);
  await done;
}
function frames(t, dt) {
  perf.started(game); perf.frame(game, t, 2); perf.frame(game, t + dt, 5);
}

try {
  await reload();
  const v = 'abcd1234';
  perf.versionOf = () => v;
  Object.assign(perf.power, { thermal: 2, heat: 2 });
  perf.started(game);
  await quiet(); // An early flush must not lose the round before its first measured frame.
  perf.frame(game, 1000, 4); perf.frame(game, 1120, 8);
  perf.error('same');
  stats.started(game); stats.round(game, 20000);
  const p = send(perf), s = send(stats);
  assert.equal(p.body.info.platform, 'linux');
  assert.equal(p.body.games[game].r, 1);
  assert.equal(p.body.games[game].hh, 120);
  assert.equal(p.body.errors[0].n, 1);
  assert.equal(s.body.games[game].s, 20);
  assert.notEqual(p.body.batch, s.body.batch);
  assert.equal(read(statsKey).$retry.batch, s.body.batch);
  assert.equal(read(perfKey).$retry.batch, p.body.batch);
  assert.ok(!data.get(perfKey).includes(p.body.device), 'no extra persisted copy of the rate-limit id');
  Object.assign(perf.power, { heat: 1 });
  perf.frame(game, 1136, 2); perf.frame(game, 1158, 7);
  perf.error('same'); perf.error('same'); stats.started(game);
  await quiet(); // Both POSTs still active.
  await p.reply(); await s.reply();
  assert.equal(perf.local(game).f, 3);
  assert.equal(perf.local(game).x, 120);
  const fresh = perf.waiting.games[game + '|phone|' + v];
  assert.deepEqual([fresh.f, fresh.ms, fresh.w, fresh.x, fresh.hw, fresh.hh, fresh.r], [2, 38, 9, 22, 38, 0, 0]);
  assert.equal(perf.waiting.errors[0].n, 2);
  assert.equal(read(statsKey)[game].p, 1);

  // Lose both replies and rotate the screen. Retry the identical bodies even
  // after a reload. Keep the new game version and its independent maximum.
  const lost = send(perf, true), lostStats = send(stats, true);
  assert.ok(lost.keepalive && lostStats.keepalive);
  assert.notEqual(lost.body.batch, p.body.batch);
  assert.equal(lost.body.games[game].x, 22);
  globalThis.innerWidth = 700; emit('resize');
  perf.versionOf = () => '1234abcd'; frames(2000, 75); perf.error('new'); stats.started(game);
  document.visibilityState = 'hidden'; emit('visibilitychange');
  await lost.reply(0); await lostStats.reply(0);
  await reload();
  for (const status of [408, 425, 429, 503, 200]) {
    const a = send(perf), b = send(stats);
    assert.deepEqual(a.body, lost.body);
    assert.deepEqual(b.body, lostStats.body);
    await a.reply(status); await b.reply(status);
  }
  const next = send(perf), nextStats = send(stats);
  assert.equal(next.body.info.form, 'wide');
  assert.equal(next.body.games[game].v, '1234abcd');
  assert.equal(next.body.games[game].x, 75);
  assert.deepEqual(next.body.errors.map(e => e.msg), ['new']);
  assert.equal(nextStats.body.games[game].p, 1);
  assert.notEqual(next.body.batch, lost.body.batch);
  await next.reply(400); await nextStats.reply(409); await quiet();

  // Simulate quota failures, a user opting out and an old POST resolving
  // only after new reports have begun. Keep this phone's local frame history.
  frames(3000, 30); stats.started(game);
  blocked.add(perfKey); blocked.add(statsKey);
  await quiet(); blocked.clear();
  const before = send(perf), earlier = send(stats);
  assert.equal(before.body.games[game].f, 1);
  stats.enabled = false;
  assert.ok(earlier.signal.aborted && before.signal.aborted);
  assert.deepEqual(read(statsKey), {});
  assert.deepEqual(read(perfKey), { games: {}, errors: [] });
  const oldLocal = perf.local(game).f;
  frames(4000, 90); perf.error('private'); stats.shown(game); stats.started(game);
  assert.equal(perf.local(game).f, oldLocal + 1);
  assert.equal(read('gs_perf_open'), null);
  await quiet();
  // Backgrounding ends a view but not an ongoing round.
  stats.left(); stats.shown(game);
  stats.enabled = true; stats.round(game, 60000); await quiet();
  frames(5000, 18); stats.started(game);
  const after = send(perf), later = send(stats);
  await earlier.reply(); await before.reply();
  assert.equal(read(statsKey).$retry.batch, later.body.batch);
  assert.equal(read(perfKey).$retry.batch, after.body.batch);
  assert.deepEqual(after.body.errors, []);
  assert.equal(after.body.games[game].x, 18);
  assert.deepEqual(later.body.games[game], { p: 1, v: 0, s: 0, k: 0 });
  await after.reply(); await later.reply(); await quiet();

  // Opting out from another window also clears a queued retry. No late
  // result from the native plugin may enqueue a pre-opt-out crash.
  perf.error('earlier'); stats.started(game);
  await send(perf).reply(0); await send(stats).reply(0);
  const late = perf.lastTime({ game, app: perf.info().app, at: Date.now() + 10 });
  for (const off of [true, false]) {
    write('gs_stats_off', off);
    emit('storage', { key: 'gs_stats_off', newValue: JSON.stringify(off) });
  }
  await late; await quiet();

  // Suspended tabs can miss the opt-out event. A flush after resume must
  // recheck permission before sending or restoring an earlier queue.
  frames(5300, 31); stats.started(game);
  await send(perf).reply(0); await send(stats).reply(0);
  write('gs_stats_off', true);
  await quiet();
  assert.equal(stats.enabled, false);
  assert.deepEqual(read(statsKey), {});
  assert.deepEqual(read(perfKey), { games: {}, errors: [] });
  stats.enabled = true;
  await quiet();

  // No network activity until the choice can be read and each immutable
  // retry can be read back verbatim, including hosts that drop a write.
  frames(5400, 28); stats.started(game);
  unreadable = 'gs_stats_off';
  await quiet();
  unreadable = '';
  dropped.add(statsKey); dropped.add(perfKey);
  await quiet();
  dropped.clear();
  const resumed = send(perf), playedOnce = send(stats);
  assert.equal(resumed.body.games[game].x, 28);
  assert.equal(playedOnce.body.games[game].p, 1);
  await resumed.reply(); await playedOnce.reply(); await quiet();

  // If the OS could not return any data at startup, and provides it only
  // after a marker was already reported, the old exit still counts once.
  write('gs_perf_exit', 0);
  const marker = { game, app: perf.info().app, at: Date.now() - 3000 };
  await perf.lastTime(marker, null);
  await perf.lastTime(null, { known: true, exits: [{ at: marker.at + 1000, reason: 3, importance: 100 }] });
  assert.equal(perf.waiting.errors.length, 1);
  assert.equal(perf.waiting.errors[0].n, 1);
  await send(perf).reply();

  // A fallback and a late native reason describe the same exit. A memory
  // exit and an app update are distinct. Repeated timestamps count once.
  const t = Date.now() + 100000, app = perf.info().app, was = { app, game, playing: true, at: t };
  const memory = { at: t + 5000, importance: 100, reason: 3, what: 'lmk: 1234 kB' };
  const update = { at: t + 6000, importance: 100, reason: 16 };
  const health = { known: true, exits: [update, memory, { ...memory }] };
  await perf.lastTime(was, health); await perf.lastTime(was, health); await perf.lastTime(was, null);
  assert.equal(perf.waiting.errors.length, 1);
  assert.match(perf.waiting.errors[0].msg, /ran out of memory/);
  assert.equal(perf.waiting.errors[0].n, 1);
  assert.equal(read('gs_perf_exit'), update.at);
  await send(perf).reply();
  write('gs_perf_build', 'old');
  await perf.lastTime({ ...was, app: 'old' }, { known: true, exits: [{ ...memory, at: t + 7000 }] });
  await quiet();

  // A long offline run can carry more than one minute's limits. Keep the
  // remainder and split UTF-8 heavy errors under the Worker's byte cap.
  for (let i = 0; i < 61; i++) stats.started(game);
  const cap = send(stats); assert.equal(cap.body.games[game].p, 60); await cap.reply();
  const rest = send(stats); assert.equal(rest.body.games[game].p, 1); await rest.reply();
  perf.versionOf = () => 'abcdeffedcba1234';
  for (let i = 0; i < 40; i++) {
    const id = ('g' + i).padEnd(64, 'a');
    perf.started(id); perf.frame(id, 1000, 1); perf.frame(id, 1020, 1);
  }
  for (let i = 0; i < 10; i++) perf.error('雪'.repeat(155) + i);
  let n = 0, errors = 0;
  for (let i = 0; i < 2; i++) {
    const split = send(perf);
    n += Object.keys(split.body.games).length;
    errors += split.body.errors.length;
    await split.reply();
  }
  assert.deepEqual([n, errors], [40, 10]);
  await quiet();

  // Old clients stored bare counters. Migrate them in place, keeping the
  // current rows and dropping an expired POST rather than giving it a new key.
  document.visibilityState = 'hidden'; emit('visibilitychange');
  const obsolete = { at: Date.now() - 86400001, batch: '0'.repeat(32),
    data: { info: { form: 'phone' }, games: { old: { p: 1, f: 20 } }, errors: [] } };
  const backlog = Object.fromEntries(Array.from({ length: 650 }, (_, i) => ['id-' + i, { v: 1, p: 0, k: 1, s: 0 }]));
  write(statsKey, { ...backlog, $retry: obsolete });
  write(perfKey, { games: { 'stack|phone|': { r: 1, f: 4, ms: 64, w: 12, sl: 0, h: 0, x: 16 } }, errors: [], $retry: obsolete });
  await reload();
  const migrated = send(perf), played = send(stats);
  assert.notEqual(migrated.body.batch, obsolete.batch);
  assert.deepEqual(Object.keys(migrated.body.games), ['stack']);
  assert.equal(migrated.body.games.stack.f, 4);
  assert.equal(Object.keys(played.body.games).length, 60);
  assert.equal(Object.keys(played.body.games)[0], 'id-10');
  assert.ok(!('old' in played.body.games));
  await migrated.reply(); await played.reply();
  assert.equal(Object.keys(read(statsKey)).length, 580);

  // A damaged diagnostic row must not stop the feed or the next round.
  // Keep unrelated usable legacy counters, and never post the failed row.
  write(statsKey, { [game]: null, good: { v: 2, p: 2, k: 0, s: 12 } });
  write('gs_stats_global', { updated: 12 });
  write('gs_perf_local', { [game]: 'broken' });
  write(perfKey, { games: { [game + '|wide|']: 'broken', 'good|phone|': { r: 1, f: 2, ms: 40, w: 8, sl: 0, h: 0, x: 20 } }, errors: [null] });
  await reload();
  assert.equal(stats.global(game), null);
  globalThis.innerWidth = 700; emit('resize');
  stats.started(game); frames(9000, 17); perf.error('new issue');
  const recovered = send(stats);
  assert.equal(recovered.body.games.good.p, 2);
  assert.equal(recovered.body.games[game].p, 1);
  await recovered.reply();
  const good = send(perf);
  assert.equal(good.body.games.good.f, 2);
  assert.equal(good.body.errors[0].msg, 'new issue');
  await good.reply();
  const measured = send(perf);
  assert.equal(measured.body.games[game].f, 1);
  await measured.reply();
  await quiet();
  stats.enabled = false;
  await reload();
  assert.equal(stats.enabled, false);
  await quiet();

  // A slow foreground renderer can take longer than the whole one-second
  // memory tour. The tour sees the stall, but never a pause or background gap.
  const observed = [];
  perf.tap = { frame: (id, dt) => observed.push([id, dt]) };
  frames(1000, 1250);
  perf.gap();
  perf.frame(game, 5000, 2);
  document.visibilityState = 'hidden'; emit('visibilitychange');
  document.visibilityState = 'visible'; emit('visibilitychange');
  perf.frame(game, 9000, 3);
  perf.frame(game, 9016, 1);
  perf.tap = null;
  assert.deepEqual(observed, [[game, 1250], [game, 16]]);
} finally {
  await vite?.close();
}

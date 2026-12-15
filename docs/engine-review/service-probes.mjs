// Offline diagnostics for the 15 December 2026 review. Run in a separate Node process
// from a checkout root with dependencies installed and dist-games/manifest.json built.
// Uses an in-memory database and fake providers. No dev server port or remote service.
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createServer } from 'vite';

const local = file => import(pathToFileURL(resolve(file)));
const worker = file => local('workers/hearts/src/' + file + '.js');
const game = 'arrow-maze', now = 1900000000000, day = 86400000;

// Only the statement operations exercised below. This does not emulate D1 or Cloudflare networking.
function adapter(sql) {
  return {
    prepare(query) {
      const statement = sql.prepare(query);
      let args = [];
      return {
        bind(...values) {
          args = /\?\d/.test(query)
            ? [Object.fromEntries(values.map((value, i) => ['?' + (i + 1), value]))] : values;
          return this;
        },
        run: () => statement.run(...args),
        first: () => statement.get(...args) ?? null,
        all: () => ({ results: statement.all(...args) }),
      };
    },
    batch(list) {
      sql.exec('BEGIN');
      try {
        const result = list.map(item => item.run());
        sql.exec('COMMIT');
        return result;
      } catch (error) {
        sql.exec('ROLLBACK');
        throw error;
      }
    },
  };
}

async function storage(sql) {
  const folder = 'workers/hearts/migrations/';
  const migrations = readdirSync(folder).filter(f => f.endsWith('.sql')).sort();
  for (const file of migrations) sql.exec(readFileSync(folder + file, 'utf8'));
  console.log('Applied migrations', migrations.length);
  const db = adapter(sql);
  const { cleanBatch, saveBatch, totals } = await worker('stats');
  const rows = cleanBatch({ [game]: { v: 1, p: 1, k: 0, s: 20 } }, new Set([game]));
  for (let count = 1; count <= 2; count++) {
    await saveBatch(db, rows, now);
    console.log('Stats after copies of the same batch', count, (await totals(db, now)).games[game]);
  }

  const { saveScore, board } = await worker('scores');
  for (const [id, points] of [['first', 30], ['second', 40], ['first', 30], ['first', 20]]) {
    await saveScore(db, game, id, points, now);
  }
  for (const period of ['day', 'all']) {
    const b = await board(db, game, period, 'first', now);
    assert.deepEqual([b.me.score, b.me.rank, b.of], [30, 2, 2]);
  }
  assert.equal((await board(db, game, 'day', 'first', now + day)).of, 0);
  console.log('Score storage, best score and daily rollover passed');

  const { pack, unpack, cleanBrain, saveBrain, sharedBrain } = await worker('brains');
  const shape = '1x1', name = 'test';
  async function save(id, value, steps, at) {
    const item = { name, shape, steps, w: pack(shape, [value, 0]) };
    assert.equal(cleanBrain(item), null);
    await saveBrain(db, game, 'player' + id, item, at);
  }
  for (const [i, value] of [1, 1, 1, 4, -4].entries()) await save(i, value, 1000, now);
  const model = await sharedBrain(db, game, name, shape, now);
  assert.equal(model.from, 5);
  assert.ok(Math.abs(unpack(model.w).w[0] - 1) < .001);
  await save(1, 2, 5000, now + 1000);
  await save(1, 1, 900, now + 2000);
  console.log('Steps after saving 5000 then 900', sql.prepare("SELECT steps FROM brains WHERE device='player1'").get().steps);

  const { kept } = await worker('kept');
  let calls = 0;
  for (const dt of [0, 100, 999, 1000]) await kept(db, 'test', 1, () => String(++calls), now + dt);
  assert.equal(calls, 2);
  const { cleanPerf, savePerf, maintain } = await worker('perf');
  for (const platform of ['android', 'ios', 'mac', 'windows', 'linux', 'web']) {
    const batch = cleanPerf({
      info: { platform, model: 'fixture', form: 'phone', app: 'test' },
      games: { [game]: { r: 1, f: 200, ms: 3112, w: 2000, h: 1, x: 88, sl: 2 } },
    }, new Set([game]), now);
    console.log('Reported platform', platform, 'stored as', batch.info.platform);
    await savePerf(db, batch, now);
  }
  const frames = () => sql.prepare('SELECT SUM(frames) f FROM perf_builds').get().f;
  assert.equal(frames(), 1200);
  await maintain(db, now + day);
  assert.equal(frames(), 1200);
  console.log('Snapshot expiry and performance rollup passed');
}

async function links() {
  const { sharePage, shareGame, idFromPath } = await worker('sharepage');
  const { default: site } = await local('workers/site/src/index.js');
  const { games } = JSON.parse(readFileSync('dist-games/manifest.json', 'utf8'));
  let web = 0;
  for (const g of games) {
    const webUrl = 'https://example.invalid/demo/';
    const html = sharePage(shareGame(g), { webUrl });
    const allowed = !['ar', 'nextgen'].includes(g.meta.era);
    assert.equal(idFromPath('/' + g.id), g.id);
    assert.equal(html.includes(webUrl + '?g=' + g.id), allowed, g.id);
    assert.ok(html.includes('gamescroll://game/' + g.id));
    web += Number(allowed);
  }
  console.log('App links', games.length, 'web play links', web);
  const ASSETS = { fetch: async request => new URL(request.url).pathname === '/img/og.png'
    ? new Response('fixture', { headers: { 'Content-Type': 'image/png' } }) : new Response('missing', { status: 404 }) };
  for (const [host, path, status] of [['www.example.invalid', '/info', 301],
    ['example.invalid', '/og/new-game.jpg', 200], ['example.invalid', '/missing', 404]]) {
    const response = await site.fetch(new Request('https://' + host + path), { ASSETS });
    assert.equal(response.status, status);
    if (status === 200) assert.equal(await response.text(), 'fixture');
  }
  console.log('Redirect, preview fallback and missing resource passed');
}

async function modelTest() {
  const { PhoneAI } = await local('src/kit/phoneai.js');
  let active = 0, peak = 0;
  globalThis.window = { LanguageModel: {
    availability: async () => 'available',
    create: async () => ({
      async prompt() {
        peak = Math.max(++active, peak);
        await new Promise(done => setImmediate(done));
        active--;
        return 'Ready';
      },
    }),
  } };
  const model = new PhoneAI({ timeout: .1 });
  await model.ready();
  const results = await Promise.all(['one', 'two'].map(p => model.ask(p, { fallback: 'wait' })));
  console.log('Concurrent synthetic prompts', { results, peak });
  delete globalThis.window;
}

// Substitute a failed native read in this process only. The mock contains no account data.
async function cloudRead() {
  const { Capacitor, registerPlugin } = await import('@capacitor/core');
  const original = Capacitor.isNativePlatform;
  const calls = [];
  registerPlugin('GameServices', { web: {
    async signIn() { calls.push('signIn'); return { signedIn: true }; },
    async loadGame() { calls.push('load rejected'); throw Error('Synthetic unavailable cloud slot'); },
    async saveGame() { calls.push('save requested'); },
  } });
  try {
    Capacitor.isNativePlatform = () => true;
    const { services } = await local('src/kit/services.js');
    await services.init([]);
    assert.ok(calls.includes('load rejected'));
    console.log('Synthetic sign-in and failed read', calls);
  } finally {
    Capacitor.isNativePlatform = original;
  }
}

async function client() {
  const mem = new Map(), requests = [];
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
    getItem: k => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, v), removeItem: k => mem.delete(k),
  } });
  process.env.VITE_HEARTS_URL = 'https://example.invalid';
  globalThis.fetch = (url, init) => {
    assert.ok(url.startsWith('https://example.invalid/'));
    const deferred = Promise.withResolvers();
    requests.push({ body: JSON.parse(init.body), ...deferred });
    return deferred.promise;
  };
  const vite = await createServer({
    configFile: false, envFile: false, mode: 'production', appType: 'custom', logLevel: 'error',
    server: { middlewareMode: true, ws: false, hmr: false, watch: null },
    optimizeDeps: { noDiscovery: true, include: [] },
  });
  try {
    Object.assign(globalThis, {
      innerWidth: 400, innerHeight: 800, gsDesktop: { os: 'linux', device: null },
      addEventListener() {}, document: { addEventListener() {} }, setInterval: () => 0,
    });
    const { perf } = await vite.ssrLoadModule('/src/perf.js');
    const { playstats } = await vite.ssrLoadModule('/src/playstats.js');
    perf.started(game);
    perf.frame(game, 1000, 5);
    perf.frame(game, 1016, 5);
    const sending = perf.flush(), first = requests.at(-1);
    assert.equal(first.body.games[game].f, 1);
    perf.frame(game, 1032, 5);
    perf.frame(game, 1116, 10);
    first.resolve({ status: 200, ok: true });
    await sending;
    console.log('Frames after acknowledgement', {
      linuxAs: first.body.info.platform, sent: first.body.games[game].f,
      local: perf.local(game).f, pending: Object.values(perf.waiting.games)[0]?.f ?? 0,
    });
    playstats.started(game);
    const attempt = playstats.flush(), batch = requests.at(-1);
    batch.reject(Error('Simulated lost response'));
    await attempt;
    const retry = playstats.flush(), again = requests.at(-1);
    assert.notEqual(batch, again);
    console.log('Repeated identical request', JSON.stringify(batch.body) === JSON.stringify(again.body));
    playstats.started(game);
    again.resolve({ status: 200, ok: true });
    await retry;
    const next = playstats.flush(), remaining = requests.at(-1);
    assert.notEqual(remaining, again);
    assert.equal(remaining.body.games[game].p, 1);
    remaining.resolve({ status: 200, ok: true });
    await next;
    console.log('New play retained during acknowledgement');
  } finally {
    await vite.close();
  }
}

const sql = new DatabaseSync(':memory:');
try { await storage(sql); } finally { sql.close(); }
await links();
await modelTest();
await client();
await cloudRead();

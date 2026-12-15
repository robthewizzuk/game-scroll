// node scripts/legacy-board.cjs <previous unsigned stream build> <output of scripts/build-games.mjs>
// Exercise the actual old clear/save code with new single-file games, entirely on loopback.
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const { chromium, devices } = require('playwright');
const { preview } = require('./lib/serve.cjs');

const [reader, games] = process.argv.slice(2);
if (!reader || !games) throw Error('Pass a previous stream build and a games directory');
const listing = JSON.parse(readFileSync(resolve(games, 'manifest.json'), 'utf8'));
const positions = {
  'tower-four': { c: '2220000000001110' + '0'.repeat(48), t: 0 },
  // Queen and two pale discs pocketed. Restoring this position finishes the round.
  carrom: { m: [0, 0, [99, 0], [0, 57], 0, [-49, 28], [-49, 86],
    [-49, -28], [-99, 0], [0, -57], [-49, -86], [49, -28], [49, -86]], q: 0, t: 0 },
};

async function check(browser, url, id, future) {
  const p = await browser.newPage({ ...devices['iPhone 13'], deviceScaleFactor: 1, serviceWorkers: 'block' });
  const game = listing.games.find(g => g.id === id), errors = [];
  assert.match(game.file, /^games\/[a-z0-9-]+\.[0-9a-f]{12}\.js$/);
  const code = readFileSync(resolve(games, game.file), 'utf8');
  assert.deepEqual(game.needs['@api'], ['save', 'load', 'clearSave']);
  p.setDefaultTimeout(60000);
  p.on('pageerror', e => errors.push(e.message));
  let downloads = 0;
  await p.route('**/*', route => {
    const u = new URL(route.request().url());
    const headers = { 'Access-Control-Allow-Origin': '*' };
    if (u.pathname === '/manifest.json') return route.fulfill({ headers, json: { ...listing, games: [game] } });
    if (u.pathname === '/' + game.file) {
      downloads++;
      return route.fulfill({ headers, contentType: 'text/javascript', body: code });
    }
    if (u.origin === new URL(url).origin || ['blob:', 'data:'].includes(u.protocol)) return route.continue();
    return route.abort();
  });
  await p.addInitScript(({ id, position }) => {
    Object.defineProperty(navigator, 'gpu', { value: undefined });
    if (!localStorage.gs_saves) localStorage.gs_saves = JSON.stringify({ [id]: { t: 10, v: 2, d: position } });
  }, { id, position: positions[id] });
  const open = async () => {
    await p.goto(url + '?only=' + id);
    await p.waitForFunction(id => window.__gs?.GAMES.some(g => g.id === id), id);
    await p.evaluate(async id => {
      if (!await __gs.remote.load(id)) throw Error('Legacy reader declined the streamed game');
      __gs.only(id, true);
    }, id);
    await p.waitForFunction(id => window.__gs?.active?.def.id === id && !__gs.active.loading && __gs.active.game.inspect, id);
    assert.equal(await p.evaluate(() => __gs.active.api.clearSave.versioned), undefined, 'requires an older engine');
  };
  try {
    await open();
    await p.evaluate(({ id, future }) => {
      __gs.start();
      // A different phone synced after Play, while this winning move was in progress.
      if (future) __gs.progress.merge({ saves: { [id]: { v: 3, t: 999, d: { newer: true } } } });
    }, { id, future });
    if (id === 'tower-four') {
      const point = await p.evaluate(async () => {
        const { default: gs } = await __gs.gs(), table = gs.tabletop.Table.prototype, draw = table.draw;
        return new Promise((resolve, reject) => {
          const timeout = setTimeout(() => reject(Error('No Tower Four draw')), 15000);
          table.draw = function (...args) {
            table.draw = draw; clearTimeout(timeout); draw.apply(this, args);
            const [x, y] = this.toScreen({ x: 1.98, y: .4, z: 1.98 });
            const { canvas, w, h } = __gs.active, r = canvas.getBoundingClientRect();
            resolve([r.x + x * r.width / w, r.y + y * r.height / h]);
          };
        });
      });
      await p.touchscreen.tap(...point);
    }
    await p.waitForFunction(() => __gs.active.state === 'over');
    const row = await p.evaluate(id => JSON.parse(localStorage.gs_saves)[id], id);
    assert.equal(row.v, future ? 3 : 2);
    assert.deepEqual(row.d, future ? { newer: true } : { complete: true });
    assert.ok(downloads > 0);
    await open();
    const state = await p.evaluate(() => __gs.active.game.inspect());
    assert.equal(state.ready, true);
    assert.ok(id === 'tower-four' ? state.cells.every(n => n === 0) : state.discs.every(Boolean));
    assert.deepEqual(await p.evaluate(id => JSON.parse(localStorage.gs_saves)[id], id), row);
    assert.deepEqual(errors, []);
    console.log('PASS', id, future ? 'newer save protected' : 'v2 completion kept through reload');
  } finally { await p.context().close(); }
}

(async () => {
  const { server, url } = await preview({ configFile: false, build: { outDir: resolve(reader) }, preview: { host: '127.0.0.1' } });
  let browser;
  try {
    browser = await chromium.launch({ channel: process.env.CHANNEL || undefined, args: ['--enable-unsafe-swiftshader'] });
    for (const id of Object.keys(positions)) for (const future of [false, true]) await check(browser, url, id, future);
  } finally { await browser?.close(); await server.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });

// Opens the web app from a shared game link (?g=<id>, what "Play in your browser" on a
// play.game-scroll.com page opens) the way a visitor's browser does: games streamed from a games
// host, over a slow or quick connection, on a first visit or with an old catalogue saved from an
// earlier one. The shared game must be the first card, be the one being played when Play is tapped,
// and a link to a game that has been taken down must still land in the feed.
//   node scripts/share-link.mjs [id] [--cpu 6] [--only=text] [--keep]      (about 40 s; no build needed first)
//   --cpu n slows the browser n times, like a busy test machine: the checks must not depend on speed.
import { execFileSync } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdtempSync, readFileSync, existsSync, statSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, sep } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium, devices } = require('playwright');
const argv = process.argv.slice(2), CPU = argv.includes('--cpu') ? +argv.splice(argv.indexOf('--cpu'), 2)[1] || 1 : 1;
const ID = argv.find(a => !a.startsWith('--')) || 'ant-trail';
const ROOT = resolve(import.meta.dirname, '..'), tmp = mkdtempSync(join(tmpdir(), 'gs-share-'));
const GAMES = join(tmp, 'games-host'), APP = join(tmp, 'app');

const inside = (root, url) => {
  const f = resolve(root, '.' + decodeURIComponent(url.split('?')[0]));
  return f.startsWith(root + sep) && existsSync(f) && statSync(f).isFile() ? f : null;
};
const TYPES = { js: 'text/javascript', css: 'text/css', html: 'text/html', json: 'application/json', svg: 'image/svg+xml', woff2: 'font/woff2', woff: 'font/woff', png: 'image/png', wasm: 'application/wasm' };
const serve = (root, port, cors, under = '/') => createServer((req, res) => {
  const url = req.url.startsWith(under) ? '/' + req.url.slice(under.length) : null;
  const f = url && inside(root, url.split('?')[0] === '/' ? '/index.html' : url);
  res.writeHead(f ? 200 : 404, { ...(cors ? { 'Access-Control-Allow-Origin': '*' } : {}), 'Content-Type': (f && TYPES[f.split('.').pop()]) || 'application/octet-stream' });
  res.end(f ? readFileSync(f) : '');
}).listen(port, '127.0.0.1');
const host = serve(GAMES, 0, true), app = serve(APP, 0, false, '/game-scroll/');
await Promise.all([host, app].map(s => new Promise(r => s.listening ? r() : s.once('listening', r))));
const HOST = 'http://127.0.0.1:' + host.address().port;
const SITE = 'http://127.0.0.1:' + app.address().port + '/game-scroll/';   // a sub-path, like GitHub Pages
execFileSync('node', ['scripts/build-games.mjs', GAMES], { cwd: ROOT, stdio: 'inherit' });
execFileSync('npx', ['vite', 'build', '--outDir', APP, '--emptyOutDir', '--logLevel', 'error'], { cwd: ROOT, stdio: 'inherit',
  env: { ...process.env, VITE_GAMES_URL: HOST, VITE_CATALOGUE_KEY: '', VITE_HEARTS_URL: '' } });

const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
const sleep = ms => new Promise(r => setTimeout(r, ms));

// One visitor: their own browser storage, and their own connection to the games host.
//   net.catalogue / net.game / net.shared: ms before the catalogue, a game file, the shared game's file arrives
//   net.hold: the shared game's file doesn't arrive until v.release() (so a check never races the clock)
//   net.without: an id the catalogue doesn't list (and is older);  net.broken: the shared game's file is a 404
//   v.others: how many other games' files have been sent
async function visitor() {
  const ctx = await browser.newContext({ ...devices['iPhone 13'], deviceScaleFactor: 1 });
  const v = { ctx, net: {}, errs: [], others: 0, requests: [], held: 0, listings: 0 };
  const held = new Promise(r => { v.release = r; });
  await ctx.route(HOST + '/**', async route => {
    const path = new URL(route.request().url()).pathname, n = v.net;
    const mine = path.startsWith(`/games/${ID}.`);
    try {
      if (path === '/manifest.json') {
        v.listings++;
        if (n.holdHost) await held;
        if (n.noListing) return await route.abort('internetdisconnected');
        await sleep(n.catalogue || 0);
        if (!n.without && !n.order && !n.malformed && !n.legacy) return await route.continue();
        const r = await route.fetch(), m = await r.json();
        if (n.order) m.games = n.order.map(id => m.games.find(g => g.id === id));
        if (n.kit) m.games[0].needs['gamescroll.js'].push(n.kit);
        m.games = m.games.filter(g => g.id !== n.without); m.built = (+m.built || 0) - 60000;
        if (n.legacy) for (const g of m.games) { delete g.sha256; delete g.sourceHash; }
        if (n.malformed) { m.games = [null]; m.built += 120000; }
        return await route.fulfill({ response: r, json: m });
      }
      await sleep(mine && n.shared != null ? n.shared : n.game || 0);
      const id = path.split('/').pop().split('.')[0];
      v.requests.push(id);
      if (n.holdHost || (mine && n.hold) || id === n.holdId) { v.held++; await held; }
      if (n.brokenAll || (mine && n.broken) || id === n.brokenId) return await route.fulfill({ status: 404, headers: { 'Access-Control-Allow-Origin': '*' }, body: '' });
      await route.continue();
      if (!mine) v.others++;
    } catch (_) { /* the page closed while a file was on its way */ }
  });
  // every note the page shows, as it shows it: a note fades after 3.5 s, and a busy test machine can be
  // slower than that between the note and the look at it
  await ctx.addInitScript(() => {
    const requests = window.__gameRequests = [], get = window.fetch;
    window.fetch = function (url, opts) {
      if (String(url).includes('/games/')) {
        const rec = { id: String(url).split('/').at(-1).split('.')[0], priority: opts?.priority, aborted: false };
        requests.push(rec);
        opts?.signal?.addEventListener('abort', () => rec.aborted = true);
      }
      return get.apply(this, arguments);
    };
    const said = window.__toasts = [];
    new MutationObserver(() => {
      const t = document.querySelector('.qa-toast.on')?.textContent;
      if (t && t !== said.at(-1)) said.push(t);
    }).observe(document, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['class'] });
  });
  v.p = await ctx.newPage();
  v.p.on('pageerror', e => v.errs.push(e.message));
  if (CPU > 1) await (await ctx.newCDPSession(v.p)).send('Emulation.setCPUThrottlingRate', { rate: CPU });
  return v;
}
const feedUp = p => p.waitForFunction(() => window.__gs && __gs.active && !document.querySelector('#feed .feed-msg'), null, { timeout: 60000 });
const until = async (ok, ms) => { const t = Date.now(); while (!ok() && Date.now() - t < ms) await sleep(50); };
const cardCount = p => p.evaluate(() => document.querySelectorAll('#feed .slide').length);
const playing = (p, id) => p.waitForFunction(id => __gs.active && __gs.active.state === 'playing' && (!id || __gs.active.def.id === id), id || '', { timeout: 20000 });
// A card whose game is still being made says "Loading…" and takes no notice of Play (a 3D game is made a
// little each frame), and which game a feed puts first is drawn at random: wait for it before tapping Play.
const made = async p => {
  try { await p.waitForFunction(() => __gs.active && !__gs.active.loading, null, { timeout: 60000 }); }
  catch (_) { throw new Error(`${(await look(p)).active} was still loading after a minute`); }
};
const look = p => p.evaluate(() => {
  const feed = document.getElementById('feed'), cards = [...feed.querySelectorAll('.slide')], top = feed.getBoundingClientRect().top;
  const shown = cards.find(c => Math.abs(c.getBoundingClientRect().top - top) < 40), toast = document.querySelector('.qa-toast.on');
  return { active: __gs.active ? __gs.active.def.id : null, title: __gs.active ? __gs.active.def.title : null, state: __gs.active ? __gs.active.state : null,
    shown: shown ? shown.getAttribute('aria-label') : null, at: cards.indexOf(shown), first: cards[0] ? cards[0].getAttribute('aria-label') : null,
    cards: cards.map(c => c.getAttribute('aria-label')), toast: toast ? toast.textContent : '', toasts: (window.__toasts || []).join(' | '), query: location.search };
});
const catalogue = JSON.parse(readFileSync(join(GAMES, 'manifest.json'), 'utf8')).games;
const title = id => catalogue.find(g => g.id === id)?.meta?.title;
const TITLE = title(ID);
if (!TITLE) { console.error(`No game "${ID}" in src/games/`); process.exit(1); }

// The shared game is the first card (or, in a feed already in use, the card on screen), the current
// one, not there a second time further down, and Play starts it.
// (force: the Play button pulses, so the test browser would wait for ever for it to hold still)
async function landed(v, { first = true } = {}) {
  const r = await look(v.p), bad = [];
  if (r.active !== ID) bad.push(`the current game is ${r.active}, not ${ID}`);
  if (r.shown !== TITLE) bad.push(`"${r.shown}" is on screen, not "${TITLE}"`);
  if (first && r.first !== TITLE) bad.push(`the first card is "${r.first}"`);
  const copies = r.cards.slice(Math.max(0, r.at)).filter(t => t === TITLE).length;
  if (!bad.length && copies !== 1) bad.push(`"${TITLE}" is in the feed ${copies} times from the card on screen down`);
  if (r.query.includes('g=')) bad.push('?g= is still in the address (a reload would jump back)');
  if (!bad.length) await made(v.p).catch(e => bad.push(e.message));
  if (!bad.length) {
    await v.p.locator('#feed .slide').nth(r.at).locator('.overlay button.play').click({ force: true, timeout: 10000 }).catch(e => bad.push('no Play button to tap: ' + String(e.message).split('\n')[0]));
    await playing(v.p, ID).catch(() => bad.push('Play did not start the shared game'));
  }
  return bad;
}

// Neutral first visit, no stats and adjacent genres differ. Give the weighted shuffle
// equal draws until it has picked the first batch, then restore real randomness.
const order = ['ant-trail','arrow-maze','stack','bee-keeper','clock-set','bumper-bowl','till-rush','water-rocket','hex-merge'];
async function cold(v, net) {
  v.net = { order, ...net };
  await v.p.addInitScript(saveData => {
    if (saveData) Object.defineProperty(navigator, 'connection', { value: { saveData: true } });
    const rand = Math.random, get = window.fetch;
    Math.random = () => 0.5;
    window.fetch = function (url, ...args) {
      if (String(url).includes('/games/')) { Math.random = rand; window.fetch = get; }
      return get.call(this, url, ...args);
    };
  }, !!net.saveData);
  await v.p.goto(SITE);
  await until(() => v.held, 8000 * CPU);
  if (!v.held) throw new Error('No download held. Got ' + v.requests.join(', '));
}
const tests = {
  async 'cold feed: reconnect during a pending first request retries once if that request fails'(v) {
    const id = order[2];
    v.net = { holdHost: true, noListing: true };
    await v.p.goto(SITE + '?g=' + id);
    await until(() => v.listings === 1, 5000 * CPU);
    await v.p.evaluate(() => {
      dispatchEvent(new Event('online'));
      dispatchEvent(new Event('online'));
      document.dispatchEvent(new Event('visibilitychange'));
    });
    v.net = { order };
    v.release();
    await v.p.waitForFunction(id => window.__gs?.active?.def.id === id, id, { timeout: 5000 * CPU });
    const r = await look(v.p);
    return v.listings === 2 && r.first === title(id) && !r.query.includes('g=') && v.requests.filter(g => g === id).length === 1
      ? [] : ['missed or repeated the recovery: ' + v.listings + ' listings, ' + r.cards + ' ' + v.requests];
  },
  async 'cold feed: reconnect before a shared file fails retries the same game once'(v) {
    const id = order[2];
    v.net = { order: [id], holdId: id, brokenId: id };
    await v.p.goto(SITE + '?g=' + id);
    await until(() => v.held, 5000 * CPU);
    if (!v.held) return ['the old request never started'];
    v.net = { order: [id] };
    await v.p.evaluate(() => {
      dispatchEvent(new Event('online'));
      dispatchEvent(new Event('online'));
      return __gs.remote.refresh(); // join the identical listing before failing the old file
    });
    v.release();
    await v.p.waitForFunction(id => window.__gs?.active?.def.id === id, id, { timeout: 5000 * CPU });
    const r = await look(v.p);
    return v.listings === 2 && v.requests.length === 2 && r.cards.length === 1 && !/Couldn’t load/.test(r.toasts)
      ? [] : ['missed or repeated the recovery: ' + v.listings + ' listings, ' + r.cards + ' ' + v.requests];
  },
  async 'cold feed: reconnect without an online event restores a failed file on an unchanged listing'(v) {
    const id = order[0];
    v.net = { order: [id], brokenId: id };
    await v.p.goto(SITE);
    await v.p.locator('.feed-msg.offline button').waitFor({ timeout: 5000 * CPU });
    v.net = { order: [id] };
    await v.p.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await v.p.waitForFunction(id => window.__gs?.active?.def.id === id, id, { timeout: 5000 * CPU });
    return v.listings === 2 && v.requests.length === 2 ? [] : ['unexpected requests: ' + v.requests];
  },
  async 'cold feed: reconnect without an online event boots on the next catalogue interval'(v) {
    const id = order[2];
    v.net = { noListing: true };
    await v.p.addInitScript(() => {
      const interval = window.setInterval;
      window.setInterval = function (fn, ms) {
        if (ms === 300000) window.checkCatalogue = fn;
        return interval.apply(this, arguments);
      };
    });
    await v.p.goto(SITE + '?g=' + id);
    await v.p.locator('.feed-msg.offline button').waitFor({ timeout: 5000 * CPU });
    v.net = { order };
    await v.p.evaluate(() => window.checkCatalogue());
    await v.p.waitForFunction(id => window.__gs?.active?.def.id === id, id, { timeout: 5000 * CPU });
    const r = await look(v.p);
    return v.listings === 2 && r.first === title(id) && !r.query.includes('g=')
      ? [] : ['interval missed the first launch: ' + v.listings + ' listings, ' + r.cards];
  },
  async 'cold feed: reconnect after an offline first launch opens the original link once'(v) {
    const id = order[2];
    v.net = { order, catalogue: 80 };
    await v.p.addInitScript(() => {
      window.connected = false;
      Object.defineProperty(navigator, 'onLine', { get: () => window.connected });
    });
    await v.p.goto(SITE + '?g=' + id);
    await v.p.locator('.feed-msg.offline button').waitFor();
    if (v.listings || v.requests.length) return ['tried to reach a host while disconnected'];
    await v.p.evaluate(() => {
      window.connected = true;
      dispatchEvent(new Event('online'));
      dispatchEvent(new Event('online'));
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await v.p.waitForFunction(id => window.__gs?.active?.def.id === id, id, { timeout: 5000 * CPU });
    const r = await look(v.p);
    return v.listings === 1 && r.first === title(id) && !r.query.includes('g=') && v.requests.filter(g => g === id).length === 1
      ? [] : ['duplicate boot or missing shared game: ' + v.listings + ' listings, ' + r.cards + ' ' + v.requests];
  },
  async 'return visit: a stalled host starts a cached game even when Wi-Fi says online'(v) {
    const id = order[2];
    v.net = { order };
    await v.p.goto(SITE + '?only=' + id); await feedUp(v.p);
    await v.p.waitForFunction(() => __gs.remote.cacheInfo().games === 1);
    // The index claims a different, absent game. Check the actual local files.
    await v.p.evaluate(file => {
      localStorage.gs_cache_index = JSON.stringify({ [file]: [Date.now(), 100] });
    }, catalogue.find(g => g.id === order[0]).file);
    await v.p.addInitScript(() => {
      Object.defineProperty(navigator, 'onLine', { value: true });
      Object.defineProperty(navigator, 'connection', { value: { saveData: true } });
      Math.random = () => .5;
    });
    v.requests.length = v.listings = 0;
    v.net.holdHost = true;
    await v.p.goto(SITE);
    await v.p.waitForFunction(id => window.__gs?.active?.def.id === id, id, { timeout: 5000 * CPU });
    await until(() => v.held, 5000 * CPU);
    const r = await look(v.p);
    if (v.listings !== 1 || v.requests.length !== 1 || v.requests[0] !== order[0] || r.first !== title(id))
      return ['stalled host: ' + r.cards + ' ' + v.requests];
    v.release();
    await v.p.waitForFunction(() => document.querySelectorAll('#feed .slide').length === 2);
    const next = await look(v.p);
    return next.active === id && next.cards[1] === title(order[0]) ? [] : ['late listing changed the first card or order: ' + next.cards];
  },
  async 'cold feed: a held sixth game delays neither the first nor the next card'(v) {
    await cold(v, { holdId: order[5] });
    const p = v.p;
    await p.waitForFunction(() => window.__gs?.active && document.querySelectorAll('#feed .slide').length >= 2, null,
      { timeout: 5000 * CPU }).catch(() => {});
    const r = await look(p), bad = [];
    if (r.active !== order[0] || r.cards[1] !== title(order[1])) return ['card one or two blocked or out of order: ' + r.cards];
    if (r.cards.some((t, i) => t !== title(order[i]))) bad.push('a completed download jumped the queue: ' + r.cards);
    const loaded = await p.evaluate(() => __gs.remote.status().loaded);
    if (loaded.some(id => order.indexOf(id) >= 5)) bad.push('evaluated games beyond the held card: ' + loaded);
    await sleep(550);
    if (v.requests.length > 6) bad.push('requested more than the first window: ' + v.requests);
    await p.locator('#feed .slide').first().locator('.nextbtn').click({ force: true });
    await p.waitForFunction(id => __gs.active?.def.id === id, order[1], { timeout: 5000 * CPU });
    v.release();
    await p.waitForFunction(() => document.querySelectorAll('#feed .slide').length >= 6);
    const after = await look(p);
    if (after.cards.slice(0, 6).some((t, i) => t !== title(order[i]))) bad.push('order after release: ' + after.cards);
    if (v.held !== 1 || new Set(v.requests).size !== v.requests.length) bad.push('repeated download: ' + v.requests);
    return bad;
  },
  async 'cold feed: unavailable first game falls through without waiting on sixth'(v) {
    await cold(v, { holdId: order[5], brokenId: order[0] });
    await v.p.waitForFunction(() => window.__gs?.active, null, { timeout: 5000 * CPU });
    const r = await look(v.p);
    return r.active === v.net.order[1] ? [] : ['expected next playable game, got ' + r.active];
  },
  async 'cold feed: a single working card stays single, then a recovered short feed wraps'(v) {
    const p = v.p, [first, second] = order;
    await cold(v, { order: [first, second], brokenId: first, holdId: second });
    v.release(); await feedUp(p);
    await sleep(800 * CPU);
    const r = await look(p);
    if (r.active !== second || r.cards.length !== 1) return ['repeated fallback card: ' + r.cards];
    v.net.brokenId = null;
    await p.evaluate(() => __gs.remote.refresh());
    for (const id of [first, second]) {
      await p.evaluate(() => __gs.active.el.querySelector('.nextbtn').click());
      await p.waitForFunction(id => __gs.active?.def.id === id, id, { timeout: 5000 * CPU });
    }
    return [];
  },
  async 'cold feed: an unresolved kit cannot hold up a verified fallback game'(v) {
    const p = v.p, [first, second] = order;
    let kit;
    await p.clock.install();
    await p.route('**/assets/icons-*.js', r => { v.held++; kit = r; });
    await cold(v, { order: [first, second], kit: 'icons' });
    await p.waitForFunction(() => __gs.remote.cacheInfo().games === 2);
    if (await cardCount(p)) return ['a game overtook the pending kit before the deadline'];
    await p.clock.fastForward(21000);
    await p.waitForFunction(id => __gs.active?.def.id === id, second, { timeout: 5000 * CPU });
    await kit.continue();
    const ok = await p.evaluate(async id => !__gs.remote.version(id) && (await __gs.remote.load(id))?.id === id, first);
    const r = await look(p);
    return ok && r.active === second && v.requests.length === 2 ? [] : ['late kit disrupted the feed or lost the cached game'];
  },
  async 'cold feed: Play works before card two arrives, one Next survives the delay'(v) {
    await cold(v, { holdId: order[1] });
    const p = v.p;
    await p.waitForFunction(id => window.__gs?.active?.def.id === id, order[0], { timeout: 5000 * CPU });
    await made(p);
    await p.locator('#feed .slide .overlay button.play').first().click({ force: true });
    await playing(p, order[0]);
    if (await cardCount(p) !== 1) return ['a later card overtook the held second game'];
    await sleep(550);
    await p.evaluate(() => document.querySelector('#feed .slide .nextbtn').click());
    v.release();
    await p.waitForFunction(id => __gs.active?.def.id === id, order[1], { timeout: 5000 * CPU });
    return [];
  },
  async 'cold feed: Next from the game-over screen survives a held second card'(v) {
    const p = v.p;
    await cold(v, { holdId: order[1] });
    await feedUp(p); await made(p);
    await p.locator('#feed .slide .overlay button.play').first().click({ force: true });
    await playing(p, order[0]);
    await p.evaluate(() => __gs.active.api.over());
    await p.waitForFunction(() => __gs.active.state === 'over' && !__gs.active.overlay.hidden);
    await p.locator('#feed .slide .nextbtn').first().click({ force: true });
    v.release();
    await p.waitForFunction(id => __gs.active?.def.id === id, order[1], { timeout: 5000 * CPU });
    return [];
  },
  async 'cold feed: late first download cannot repopulate a changed filter'(v) {
    await cold(v, { holdId: order[0] });
    await v.p.evaluate(id => __gs.only(id, true), order[2]);
    await v.p.waitForFunction(id => __gs.active?.def.id === id, order[2], { timeout: 5000 * CPU });
    v.release(); await sleep(800);
    const r = await look(v.p);
    const clean = await v.p.evaluate(id => window.__gameRequests.some(q => q.id === id && q.aborted) &&
      !__gs.remote.status().loaded.includes(id) && __gs.remote.has(id), order[0]);
    if (!clean) return ['the abandoned first request was evaluated or treated as a download failure'];
    return r.active === order[2] && r.cards.length === 1 ? [] : ['stale card after filter: ' + r.cards];
  },
  async 'cold feed: releasing a filter preserves another user of the same request'(v) {
    await cold(v, { holdId: order[0] });
    await v.p.evaluate(([head,,other]) => {
      window.__direct = __gs.remote.load(head);
      __gs.only(other, true);
    }, order);
    await v.p.waitForFunction(id => __gs.active?.def.id === id, order[2], { timeout: 5000 * CPU });
    v.release();
    const ok = await v.p.evaluate(async id => (await window.__direct)?.id === id &&
      !window.__gameRequests.some(r => r.id === id && r.aborted), order[0]);
    return ok && v.requests.filter(id => id === order[0]).length === 1 ? [] : ['shared request cancelled or duplicated'];
  },
  async 'cold feed: saveData permits the first and one upcoming game, then advances on Next'(v) {
    await cold(v, { holdId: order[1], saveData: true });
    await feedUp(v.p); v.release();
    await v.p.waitForFunction(() => document.querySelectorAll('#feed .slide').length >= 2);
    await sleep(750 * CPU);
    if (await cardCount(v.p) !== 2 || v.requests.length !== 2) return ['metered lookahead overfilled: ' + v.requests];
    await v.p.locator('#feed .slide').first().locator('.nextbtn').click({ force: true });
    await v.p.waitForFunction(id => __gs.active?.def.id === id && document.querySelectorAll('#feed .slide').length >= 3, order[1]);
    return v.requests.length === 3 && new Set(v.requests).size === 3 ? [] : ['metered Next: ' + v.requests];
  },
  async 'cold feed: permanent download failure settles instead of spinning'(v) {
    v.net = { order: order.slice(0, 2), brokenAll: true };
    // A slow failure can outlast the previous game's cooldown. Simulate that
    // without making CI actually wait for two 20-second network failures.
    await v.p.addInitScript(() => {
      const now = Date.now, fetch = window.fetch;
      let offset = 0;
      Date.now = () => now() + offset;
      window.fetch = async function (...args) {
        const r = await fetch.apply(this, args);
        if (!r.ok && String(args[0]).includes('/games/')) offset += 21000;
        return r;
      };
    });
    await v.p.goto(SITE);
    await v.p.locator('#feed .feed-msg.offline button').waitFor({ timeout: 6000 * CPU });
    const count = v.requests.length;
    await sleep(500);
    if (count > 3 || count !== v.requests.length) return ['failed requests repeated: ' + v.requests];
    v.net.brokenAll = false;
    await v.p.locator('#feed .feed-msg button').click({ force: true });
    await feedUp(v.p);
    return [];
  },
  async 'legacy feed: bad speculative bytes can be retried on demand, malformed list ignored'(v) {
    v.net = { brokenId: order[3] };
    await v.p.goto(SITE + '?only=' + order[2]); await feedUp(v.p);
    const failed = v.p.waitForResponse(r => r.url().includes('/games/' + order[3] + '.') && r.status() === 404);
    await v.p.evaluate(id => __gs.remote.prefetch([{ id }]), order[3]);
    await failed;
    await v.p.evaluate(() => new Promise(ok => requestAnimationFrame(() => requestAnimationFrame(ok))));
    await v.p.evaluate(id => __gs.remote.prefetch([{ id }]), order[3]);
    await sleep(200);
    if (v.requests.filter(id => id === order[3]).length !== 1) return ['repeated a failed lookahead request'];
    v.net = {};
    if (!await v.p.evaluate(async id => await __gs.remote.refresh() && !!await __gs.remote.load(id), order[3])) return ['failed prefetch poisoned the next requested load'];
    v.net = { malformed: true };
    const kept = await v.p.evaluate(async () => {
      const before = localStorage.gs_manifest, size = __gs.remote.status().games;
      return !await __gs.remote.refresh() && before === localStorage.gs_manifest && size === __gs.remote.status().games;
    });
    return kept ? [] : ['malformed list displaced the usable one'];
  },
  async 'legacy feed: withdrawn requests leave no cached bytes or definition'(v) {
    const id = order[3], game = catalogue.find(g => g.id === id);
    v.net = { holdId: id };
    await v.p.goto(SITE + '?only=' + order[2]); await feedUp(v.p);
    await v.p.evaluate(id => { window.__pending = __gs.remote.load(id); }, id);
    await until(() => v.held, 5000 * CPU);
    if (!v.held) return ['download never started'];
    v.net = { without: id };
    const removed = await v.p.evaluate(async id => await __gs.remote.refresh() && !__gs.remote.listed(id), id);
    v.release();
    const clean = await v.p.evaluate(async ({ id, file }) => !await window.__pending &&
      !__gs.remote.status().loaded.includes(id) && window.__gameRequests.some(q => q.id === id && q.aborted) &&
      !Object.hasOwn(JSON.parse(localStorage.gs_cache_index || '{}'), file), game);
    return removed && clean ? [] : ['a withdrawn game finished loading'];
  },
  async 'legacy feed: corrupt local bytes and index are repaired from the host'(v) {
    const game = catalogue.find(g => g.id === order[2]);
    v.net = { legacy: true }; // older listings only had the file's 12-digit hash
    await v.p.route(SITE + 'fixture', r => r.fulfill({ contentType: 'text/html', body: '<!doctype html>' }));
    await v.p.goto(SITE + 'fixture');
    await v.p.evaluate(({ file, id }) => new Promise((resolve, reject) => {
      localStorage.gs_cache_index = JSON.stringify({ [file]: null });
      const r = indexedDB.open('gs_games', 1);
      r.onerror = () => reject(r.error);
      r.onupgradeneeded = () => r.result.createObjectStore('files');
      r.onsuccess = () => {
        const t = r.result.transaction('files', 'readwrite');
        t.objectStore('files').put('module.exports.default={id:' + JSON.stringify(id) + ',title:"Wrong copy",make(){}}', file);
        t.oncomplete = () => { r.result.close(); resolve(); };
        t.onabort = () => reject(t.error);
      };
    }), game);
    await v.p.goto(SITE + '?only=' + game.id); await feedUp(v.p);
    await v.p.waitForFunction(() => __gs.remote.status().cache.games === 1);
    return (await look(v.p)).shown === game.meta.title && v.requests.includes(game.id) ? [] : ['played wrong cached version'];
  },
  async 'legacy feed: a blocked game database allows streaming without claiming a cached copy'(v) {
    await v.p.addInitScript(() => {
      const open = IDBFactory.prototype.open;
      IDBFactory.prototype.open = function (name) {
        if (name !== 'gs_games') return open.apply(this, arguments);
        const request = {};
        queueMicrotask(() => request.onblocked?.());
        return request;
      };
    });
    await v.p.goto(SITE + '?only=' + order[2]); await feedUp(v.p);
    const st = await v.p.evaluate(() => __gs.remote.status());
    return st.loaded.includes(order[2]) && !st.cache.games ? [] : ['failed cache write was counted as an offline game'];
  },
  async 'legacy feed: a stalled cache open cannot keep the first game loading'(v) {
    await v.p.addInitScript(() => {
      const open = IDBFactory.prototype.open;
      IDBFactory.prototype.open = function (name) {
        if (name !== 'gs_games') return open.apply(this, arguments);
        return window.pendingOpen = { result: { close() { window.closedCache = true; } } };
      };
    });
    await v.p.goto(SITE + '?only=' + order[2]);
    await v.p.waitForFunction(() => window.__gs?.active, null, { timeout: 5000 * CPU });
    const clean = await v.p.evaluate(() => {
      window.pendingOpen.onsuccess();
      return window.closedCache && !__gs.remote.cacheInfo().games;
    });
    return clean && v.requests.includes(order[2]) ? [] : ['late cache open leaked a handle or claimed offline bytes'];
  },
  async 'legacy feed: a stalled cache read falls back to the verified game on the host'(v) {
    await v.p.addInitScript(() => {
      const transaction = IDBDatabase.prototype.transaction;
      IDBDatabase.prototype.transaction = function (name, mode) {
        if (this.name !== 'gs_games' || mode !== 'readonly') return transaction.apply(this, arguments);
        return { objectStore: () => ({ get: () => ({}) }), abort() { window.cancelledRead = true; } };
      };
    });
    await v.p.goto(SITE + '?only=' + order[2]);
    await v.p.waitForFunction(() => window.__gs?.active, null, { timeout: 5000 * CPU });
    const clean = await v.p.evaluate(() => window.cancelledRead && !__gs.remote.cacheInfo().games);
    return clean && v.requests.includes(order[2]) ? [] : ['stalled cache read never aborted'];
  },
  async 'legacy feed: disconnected startup finds the one cached game, then reconnects in place'(v) {
    const id = order[2];
    v.net = { order: [order[0], order[1], order[3], id] };
    await v.p.goto(SITE + '?only=' + id); await feedUp(v.p);
    await v.p.waitForFunction(() => __gs.remote.cacheInfo().games === 1);
    await v.p.evaluate(() => localStorage.removeItem('gs_cache_index'));
    await v.p.addInitScript(() => {
      window.connected = false;
      Object.defineProperty(navigator, 'onLine', { get: () => window.connected });
      Math.random = () => .5;
    });
    v.requests.length = v.listings = 0;
    await v.p.goto(SITE); await feedUp(v.p);
    await sleep(900);
    const r = await look(v.p);
    if (r.active !== id || r.cards.length !== 1 || v.requests.length || v.listings)
      return ['offline feed ' + r.cards + ' requested ' + v.requests + ' and ' + v.listings + ' listings'];
    await v.p.evaluate(() => { window.connected = true; dispatchEvent(new Event('online')); });
    await v.p.waitForFunction(() => document.querySelectorAll('#feed .slide').length > 1);
    return (await look(v.p)).active === id && v.requests.length ? [] : ['reconnect interrupted the current game'];
  },
  async 'first visit: a late response cannot replace a newer launch link'(v) {
    v.net = { holdId: order[0] };
    await v.p.goto(SITE + '?g=' + order[0]);
    await until(() => v.held, 5000 * CPU);
    if (!v.held) return ['first link was never requested'];
    await v.p.evaluate(id => __gs.shared(id), order[2]);
    await v.p.waitForFunction(id => __gs.active?.def.id === id, order[2]);
    v.release(); await sleep(600);
    const r = await look(v.p);
    const cancelled = await v.p.evaluate(id => window.__gameRequests.some(q => q.id === id && q.aborted), order[0]);
    return cancelled && r.active === order[2] && r.shown === title(order[2]) && !/Couldn’t load/.test(r.toasts)
      ? [] : ['superseded link stole focus or reported an error: ' + r.cards + ' ' + r.toasts];
  },
  async 'first visit: the shared game arrives before the others'(v) {
    v.net = { game: 400, shared: 20 };
    await v.p.goto(SITE + '?g=' + ID); await feedUp(v.p);
    return landed(v);
  },
  async 'first visit: the shared game arrives after the others'(v) {
    v.net = { game: 40, hold: true };
    await v.p.goto(SITE + '?g=' + ID);
    await until(() => v.others >= 5, 20000); await sleep(600 * CPU);   // the others are in: the feed waits rather than showing one of them first
    const early = await cardCount(v.p);
    const high = await v.p.evaluate(() => window.__gameRequests.filter(r => r.priority === 'high').map(r => r.id));
    v.release(); await feedUp(v.p);
    return [...(high.length !== 1 || high[0] !== ID ? ['shared game did not own the foreground request: ' + high] : []),
      ...(v.others < 5 ? ['the other games never downloaded'] : []), ...(early ? [`${early} other cards showed before the shared game arrived`] : []), ...await landed(v)];
  },
  async 'return visit: everything already on the phone (a page that loads at once)'(v) {
    await v.p.goto(SITE); await feedUp(v.p); await sleep(800);
    await v.p.goto(SITE + '?g=' + ID); await feedUp(v.p); await sleep(700);
    return landed(v);
  },
  async 'return visit: the saved catalogue is older than the game, and the fresh one is slow'(v) {
    v.net = { without: ID };
    await v.p.goto(SITE); await feedUp(v.p); await sleep(500);
    v.net = { catalogue: 1500, game: 60 };
    await v.p.goto(SITE + '?g=' + ID); await feedUp(v.p);
    return landed(v);
  },
  async 'a resize after it opens (fold, rotate, address bar) keeps the shared game'(v) {
    v.net = { game: 100 };
    await v.p.goto(SITE + '?g=' + ID); await feedUp(v.p);
    await v.p.setViewportSize({ width: 700, height: 800 }); await sleep(900);
    return landed(v);
  },
  async 'a link to a game that has been taken down opens the feed and says so'(v) {
    v.net = { without: ID, game: 60 };
    await v.p.goto(SITE + '?g=' + ID);
    await v.p.waitForFunction(() => window.__toasts?.length, null, { timeout: 15000 }).catch(() => {});
    const said = (await look(v.p)).toasts;   // (every note shown: it fades after a few seconds)
    await feedUp(v.p);
    const r = await look(v.p), bad = [];
    if (!r.active || !r.cards.length) bad.push('the feed is empty');
    if (r.cards.includes(TITLE)) bad.push('the game that was taken down is in the feed');
    if (!/isn’t in Game Scroll any more/.test(said)) bad.push(`no note that the game has gone (the note says "${said}")`);
    if (r.query.includes('g=')) bad.push('?g= is still in the address');
    return bad;
  },
  async 'a shared game that will not download opens the feed and says so'(v) {
    v.net = { broken: true, game: 60 };
    await v.p.goto(SITE + '?g=' + ID);
    await v.p.waitForFunction(() => window.__toasts?.length, null, { timeout: 15000 }).catch(() => {});
    const said = (await look(v.p)).toasts;
    await feedUp(v.p);
    const r = await look(v.p), bad = [];
    if (!r.active || !r.cards.length) bad.push('the feed is empty');
    if (!/Couldn’t load/.test(said)) bad.push(`no note that it could not load (the note says "${said}")`);
    return bad;
  },
  async 'a very slow shared game stops holding the feed up, then takes first place'(v) {
    v.net = { game: 40, hold: true };
    await v.p.goto(SITE + '?g=' + ID);
    await v.p.waitForFunction(() => window.__gs && document.querySelector('#feed .feed-msg'), null, { timeout: 30000 });
    await sleep(7000);
    const bad = [];
    if (await cardCount(v.p)) bad.push('the feed did not wait for the shared game');
    await feedUp(v.p);   // 10 s in: the usual games
    if ((await look(v.p)).active === ID) bad.push('the shared game was there before its file arrived');
    v.release();
    await v.p.waitForFunction(id => __gs.active && __gs.active.def.id === id, ID, { timeout: 20000 }).catch(() => {});
    return [...bad, ...await landed(v)];
  },
  async 'a very slow shared game does not interrupt a round already being played'(v) {
    v.net = { game: 40, hold: true };
    await v.p.goto(SITE + '?g=' + ID);
    await feedUp(v.p);   // 10 s in: the usual games
    await made(v.p);
    await v.p.locator('#feed .slide').first().locator('.overlay button.play').click({ force: true });
    await playing(v.p);
    const round = (await look(v.p)).active;
    v.release();
    await v.p.waitForFunction(() => document.querySelector('.qa-toast.on'), null, { timeout: 20000 }).catch(() => {});
    const r = await look(v.p), bad = [];
    if (r.active !== round || r.state !== 'playing' && r.state !== 'over') bad.push(`the round of ${round} was interrupted (now ${r.active}, ${r.state})`);
    if (r.cards[1] !== TITLE) bad.push(`the shared game is not the next card (the cards are ${r.cards.slice(0, 3).join(', ')})`);
    if (r.cards.filter(t => t === TITLE).length !== 1) bad.push(`"${TITLE}" is in the feed ${r.cards.filter(t => t === TITLE).length} times`);
    if (!/is ready/.test(r.toast)) bad.push(`no note that the shared game is next (the note says "${r.toast}")`);
    return bad;
  },
  async 'a very slow catalogue finding a new shared game leaves the fallback round running'(v) {
    const starter = order.find(id => id !== ID);
    v.net = { order, without: ID };
    await v.p.goto(SITE + '?only=' + starter); await feedUp(v.p);
    await v.p.waitForFunction(() => __gs.remote.cacheInfo().games === 1);
    v.net = { order: [ID, ...order.filter(id => id !== ID)], holdHost: true };
    await v.p.goto(SITE + '?g=' + ID);
    await feedUp(v.p); await made(v.p);
    await v.p.locator('#feed .slide').first().locator('.overlay button.play').click({ force: true });
    await playing(v.p, starter);
    await v.p.evaluate(() => { window.savedRound = __gs.active.attempt; });
    v.release();
    await v.p.waitForFunction(id => document.querySelectorAll('#feed .slide')[1]?._s?.def.id === id, ID);
    await v.p.evaluate(() => new Promise(ok => requestAnimationFrame(() => requestAnimationFrame(ok))));
    const r = await look(v.p);
    return r.active === starter && r.state === 'playing' && r.cards.filter(t => t === TITLE).length === 1 &&
      await v.p.evaluate(() => window.savedRound === __gs.active.attempt)
      ? [] : ['late catalogue interrupted the round or duplicated the link: ' + r.active + ', ' + r.state + ', ' + r.cards];
  },
  async 'a link opened while the app is in use goes to the shared game, even just after a resize'(v) {
    await v.p.goto(SITE); await feedUp(v.p);
    await sleep(700);   // (the page was resized as it loaded, and for half a second after that the feed ignores a swipe's news)
    await v.p.locator('#feed .slide').first().locator('.nextbtn').click({ force: true });
    await v.p.waitForFunction(() => document.getElementById('feed').scrollTop > 100 && __gs.active && __gs.active.el !== document.querySelector('#feed .slide'), null, { timeout: 20000 });
    await sleep(600);
    await v.p.setViewportSize({ width: 400, height: 820 }); await sleep(120);   // scroll news is ignored for a moment now
    await v.p.evaluate(id => __gs.shared(id), ID);
    await v.p.waitForFunction(id => __gs.active && __gs.active.def.id === id, ID, { timeout: 20000 }).catch(() => {});
    await sleep(700);
    return landed(v, { first: false });
  },
  async 'a link to a game that is already waiting further down the feed moves it up (no second copy)'(v) {
    await v.p.goto(SITE); await feedUp(v.p);
    await v.p.waitForFunction(() => document.querySelectorAll('#feed .slide').length >= 4, null, { timeout: 30000 });
    // whichever game is three cards down: a link to it arrives
    const below = await v.p.evaluate(() => { const c = document.querySelectorAll('#feed .slide')[3].getAttribute('aria-label'); return __gs.GAMES.find(g => g.title === c).id; });
    await made(v.p);
    await v.p.locator('#feed .slide').first().locator('.overlay button.play').click({ force: true });
    await playing(v.p);
    await v.p.evaluate(id => __gs.shared(id), below);
    await v.p.waitForFunction(id => __gs.active && __gs.active.def.id === id, below, { timeout: 20000 }).catch(() => {});
    await sleep(500);
    const r = await look(v.p), title = r.title, n = r.cards.filter(t => t === title).length, bad = [];
    if (r.active !== below) bad.push(`the current game is ${r.active}, not ${below}`);
    if (r.shown !== title || r.at !== 1) bad.push(`"${r.shown}" is on screen at card ${r.at + 1}, not "${title}" at card 2`);
    if (n !== 1) bad.push(`"${title}" is in the feed ${n} times`);
    return bad;
  },
};

const only = argv.find(a => a.startsWith('--only='))?.slice(7);
let failed = 0;
const run = async name => {
  const v = await visitor();
  let bad;
  try { bad = await tests[name](v); } catch (e) { bad = [String(e.message).split('\n')[0]]; }
  v.release();
  bad.push(...v.errs.map(e => 'page error: ' + e));
  await v.ctx.close();
  if (bad.length) failed++;
  console.log(`${bad.length ? 'FAIL' : 'PASS'} ${name}${bad.map(b => '\n   ' + b).join('')}`);
};
const names = Object.keys(tests).filter(n => !only || n.includes(only));
// The tests that wait out the 10 s hold run beside the rest.
const slow = names.filter(n => n.startsWith('a very slow')), quick = names.filter(n => !slow.includes(n));
await Promise.all([...slow.map(run), (async () => { for (const n of quick) await run(n); })()]);
await browser.close(); host.close(); app.close();
if (!argv.includes('--keep')) rmSync(tmp, { recursive: true, force: true });
console.log(`${names.length - failed}/${names.length} shared-link checks passed (shared game: ${ID})`);
process.exit(failed ? 1 : 0);

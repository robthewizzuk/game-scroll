// node scripts/cache-pressure.mjs
// Use an isolated browser profile. All fixtures, both player slots and the simulated
// quota live on the test origin. Reload between stages to rule out RAM-only hits.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { dev } from './lib/serve.cjs';

const { chromium } = createRequire(import.meta.url)('playwright');
const { server, url } = await dev({ mode: 'bundled', server: { hmr: false, watch: null, host: '127.0.0.1' } });
const profile = mkdtempSync(join(tmpdir(), 'gs-pressure-'));
let browser, page;
try {
  const errors = [];
  async function launch() {
    await browser?.close();
    browser = await chromium.launchPersistentContext(profile);
    page = await browser.newPage();
    page.on('pageerror', e => errors.push(e.message));
    await page.route(url + 'cache-pressure', route => route.fulfill({ contentType: 'text/html', body: '<!doctype html>' }));
  }
  await launch();
  async function open(room) {
    await page.goto(url + 'cache-pressure');
    return page.evaluate(async room => {
      const { SAVE_RESERVE, cacheBudgetStats, cachePut } = await import('/src/kit/cache-budget.js');
      Object.defineProperty(navigator.storage, 'estimate', { value: () => Promise.resolve({ quota: SAVE_RESERVE + room, usage: 0 }) });
      const { savesFor, localSavesFor, _localFlushed } = await import('/src/saves.js');
      const game = { id: 'test-turn' }, cloud = savesFor(game), local = localSavesFor(game);
      await _localFlushed();
      const sound = await import('/src/kit/sound-store.js');
      const shape = await import('/src/kit/models/sculpt-store.js');
      const pics = await import('/src/kit/impostor-store.js');
      sound.SOUNDS.v = pics.IMPOSTORS.v = 'test';
      shape.stampForTests('test');
      await Promise.all([shape.warm(), pics.warmImpostors()]);
      // People and detail fixtures carry byte arrays only. Use the same stores as
      // their production code so multiple independent connections compete for space.
      const connect = (kind, name) => new Promise((resolve, reject) => {
        const request = indexedDB.open('gs-' + kind, 1);
        request.onupgradeneeded = () => {
          request.result.createObjectStore(name);
          request.result.createObjectStore('when');
        };
        request.onerror = () => reject(request.error);
        request.onsuccess = () => resolve(request.result);
      });
      const detail = await connect('detail', 'builds'), people = await connect('people', 'pieces');
      const get = (db, name, key) => new Promise((resolve, reject) => {
        const store = db.transaction(name).objectStore(name);
        const r = key == null ? store.getAll() : store.get(key);
        r.onsuccess = () => resolve(r.result);
        r.onerror = () => reject(r.error);
      });
      window.ctx = { sound, shape, pics, detail, people, get, connect, cachePut, cacheBudgetStats, local, cloud, _localFlushed };
      return [cloud.load()?.turn, local.loadLocal()?.turn];
    }, room);
  }

  const MB = 1048576;
  await open(2 * MB);
  const result = await page.evaluate(async () => {
    const { detail, people, get, connect, cachePut, sound, shape, pics, local, cloud, _localFlushed } = ctx;
    const jobs = [], more = await connect('detail', 'builds');
    for (let i = 0; i < 35; i++) {
      const block = new Uint8Array(20 * 1024).fill(i);
      jobs.push(cachePut(i % 2 ? detail : more, 'detail', 'd' + i, block, block.byteLength));
      jobs.push(cachePut(people, 'people', 'p' + i, block, block.byteLength));
      if (!(i % 5)) await Promise.all(jobs);
    }
    await Promise.all(jobs);
    more.close();
    const carried = new Uint8Array(8000).fill(7);
    await cachePut(detail, 'detail', 'transfer', carried, carried.length, { background: true });
    structuredClone(carried, { transfer: [carried.buffer] });
    const stored = await get(detail, 'builds', 'transfer');
    await sound.keepSound('test|first', [new Float32Array(14000).fill(.25)]);
    await sound.keepSound('test|last', [new Float32Array(14000).fill(.75)]);
    const arrays = { P: new Float32Array(3000), N: new Float32Array(3000), U: new Float32Array(2000), I: new Uint16Array(3000) };
    await shape.put('a', arrays);
    await shape.put('b', arrays);
    pics.keepImpostor('test:sign', new Uint8Array(1000).fill(3));
    const saved = [cloud.save({ turn: 12 }), local.saveLocal({ turn: 12, notes: 'a'.repeat(240000) })];
    await _localFlushed();
    const used = async (db, store) => {
      const rows = await get(db, store), meta = await get(db, 'when');
      if (rows.length !== meta.length) throw Error('mismatched metadata');
      return rows.reduce((s, r) => s + r.byteLength, 0);
    };
    return { detail: await used(detail, 'builds'), people: await used(people, 'pieces'), saved, moved: stored?.[0], detached: carried.byteLength, shapes: shape.kept() };
  });
  assert.deepEqual(result.saved, [true, true]);
  assert.ok(result.detail > 0 && result.detail <= MB * 192 / 560);
  assert.ok(result.people > 0 && result.people <= MB * 256 / 560);
  assert.equal(result.moved, 7);
  assert.equal(result.detached, 0);
  assert.equal(result.shapes.shapes, 1);
  assert.deepEqual(await open(0), [12, 12]);
  const pressure = await page.evaluate(async () => {
    const { detail, people, get, cachePut, sound, shape, pics, cloud, local, _localFlushed } = ctx;
    const kept = [!!await sound.keptSound('test|first'), (await sound.keptSound('test|last'))?.[0][0],
      !!await shape.get('b'), pics.keptImpostor('test:sign', 1000)?.[0]];
    await sound.keepSound('test|blocked', [new Float32Array(16)]);
    await shape.put('blocked', { P: new Float32Array(9), N: new Float32Array(9), U: new Float32Array(6), I: new Uint16Array(3) });
    const blocked = await cachePut(detail, 'detail', 'new', new Uint8Array(16), 16);
    await cachePut(people, 'people', 'new', new Uint8Array(16), 16);
    const saved = [cloud.save({ turn: 13 }), local.saveLocal({ turn: 13 })];
    await _localFlushed();
    return { kept, saved, blocked, remaining: [(await get(detail, 'builds')).length, (await get(people, 'pieces')).length,
      shape.kept().shapes, !!await sound.keptSound('test|blocked')] };
  });
  assert.deepEqual(pressure.kept, [false, .75, true, 3]);
  assert.deepEqual(pressure.remaining, [0, 0, 0, false]);
  assert.equal(pressure.blocked, false);
  assert.deepEqual(pressure.saved, [true, true]);
  assert.deepEqual(await open(1024 * MB), [13, 13]);
  // A new build shouldn't copy stale pixels into JS at Play. Put old versions
  // on both sides of the current one in IndexedDB's string ordering.
  await page.evaluate(async () => {
    const db = await ctx.connect('impostors', 'pics');
    await new Promise((resolve, reject) => {
      const t = db.transaction('pics', 'readwrite');
      t.oncomplete = resolve; t.onabort = () => reject(t.error);
      for (const v of ['tes', 'test2', 'text']) {
        const key = v + ':other';
        t.objectStore('pics').put({ key, v, t: 0, px: new Uint8Array(262144) }, key);
      }
    });
    db.close();
  });
  assert.deepEqual(await open(1024 * MB), [13, 13]);
  const pictures = await page.evaluate(async () => {
    const db = await ctx.connect('impostors', 'pics');
    const keys = (await ctx.get(db, 'pics')).map(e => e.key);
    db.close();
    const get = () => ctx.pics.keptImpostor('test:sign', 1000)?.[0] ?? null;
    const pixel = get();
    (await import('/src/kit/memory.js')).forceMemory(2);
    return [keys, pixel, get()];
  });
  assert.deepEqual(pictures, [['test:sign'], 3, null]);

  // Chromium may cache a previous grant for an open database. Restart before
  // imposing a real quota and giving the cache an over-optimistic estimate.
  await launch();
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Storage.overrideQuotaForOrigin', { origin: new URL(url).origin, quotaSize: 3 * MB });
  assert.deepEqual(await open(1024 * MB), [13, 13]);
  const storage = await cdp.send('Storage.getUsageAndQuota', { origin: new URL(url).origin });
  assert.equal(storage.overrideActive, true);
  const quota = await page.evaluate(async () => {
    const { cachePut, people, get, cacheBudgetStats } = ctx;
    const value = new Uint8Array(8 * 1048576);
    for (let i = 0; i < value.length; i += 65536) crypto.getRandomValues(value.subarray(i, i + 65536));
    const wrote = await cachePut(people, 'people', 'too-big', value, value.byteLength);
    const { pending, blocked } = cacheBudgetStats();
    return { wrote, count: (await get(people, 'pieces')).length, pending, blocked };
  });
  assert.deepEqual(quota, { wrote: false, count: 0, pending: 0, blocked: true });
  await cdp.send('Storage.overrideQuotaForOrigin', { origin: new URL(url).origin });
  assert.deepEqual(await open(2 * MB), [13, 13]);
  // A browser can silently stall opens without ever raising blocked or error.
  // Only rebuildable assets may lose this race. Their saved entries must survive.
  await page.goto(url + 'cache-pressure');
  const stalled = await page.evaluate(async () => {
    const sound = await import('/src/kit/sound-store.js');
    const shape = await import('/src/kit/models/sculpt-store.js');
    const pics = await import('/src/kit/impostor-store.js');
    const bakes = await import('/src/kit/models/cache.js');
    sound.SOUNDS.v = pics.IMPOSTORS.v = 'test';
    shape.stampForTests('test');
    const requests = [];
    indexedDB.open = name => { requests.push(name); return {}; };
    const ready = Promise.all([shape.warm(), pics.warmImpostors(), bakes.warm(), sound.keptSound('test')]);
    const finished = await Promise.race([ready, new Promise(resolve => setTimeout(resolve, 4000))]);
    return { requests: requests.sort(), miss: finished?.[3] === null };
  });
  assert.deepEqual(stalled, { requests: ['gs-bakes', 'gs-impostors', 'gs-sculpts', 'gs-sounds'], miss: true });
  assert.deepEqual(await open(2 * MB), [13, 13]);
  assert.deepEqual(errors, []);
  console.log('Cache pressure, worker transfer, LRU, version cleanup, stalled opens, real quota failure and both saved turns after reload passed');
} finally {
  await browser?.close();
  rmSync(profile, { recursive: true, force: true });
  await server.close();
}

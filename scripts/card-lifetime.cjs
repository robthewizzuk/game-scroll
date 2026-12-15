// Run real feed replacements, with controlled pending work that would
// otherwise finish too quickly to exercise cancellation on every machine.
// node scripts/card-lifetime.cjs
const assert = require('node:assert/strict');
const { mkdtempSync, rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { chromium, devices } = require('playwright');
const { dev } = require('./lib/serve.cjs');

async function failedTransfer() {
  const { pool, jobBudget } = await import('/src/kit/jobs.js');
  const { begin, end, after, later } = await import('/src/kit/slices.js');
  const budget = jobBudget(1);
  const jobs = pool(() => new Worker('/scripts/kit-browser/failed-transfer.js', { type: 'module' }), () => 1, 20, budget);
  function surface() {
    const hd = new Uint8ClampedArray(16), rd = new Uint8ClampedArray(16);
    return jobs.run('surface', { hd, rd, size: 2, strength: 1 }, [hd.buffer, rd.buffer]);
  }
  const card = {};
  let fallback = false, size = 0, timeout;
  begin(card);
  later(after(surface).catch(() => { fallback = true; }));
  later(after(surface).then(result => { size = result.nf.length; }));
  const wait = end(card, true);
  try {
    await Promise.race([wait, new Promise((_, reject) => {
      timeout = setTimeout(() => reject(Error('Surface transfer did not settle')), 30000);
    })]);
  } finally { clearTimeout(timeout); }
  return { fallback, size, failed: jobs.stats.failed, active: budget.active, bytes: budget.bytes };
}

// A finger starting on a card that leaves the feed may never deliver its
// release to the page. Exercise the real feed queue, including another
// finger that still belongs to the surrounding app.
async function interruptedTouches() {
  const delay = ms => new Promise(done => setTimeout(done, ms));
  const touch = (el, pointerId, type = 'pointerdown') => el.dispatchEvent(
    new PointerEvent(type, { pointerId, pointerType: 'touch', bubbles: true, cancelable: true }));
  async function quiet(why) {
    const run = __gs.texts.TEXTS.quiet();
    let timer;
    try {
      await Promise.race([run, new Promise((_, reject) => {
        timer = setTimeout(() => reject(Error('Feed still held after ' + why)), 5000);
      })]);
    } finally { clearTimeout(timer); }
  }
  await quiet('boot');
  __gs.start();
  const first = __gs.active;
  touch(first.canvas, 191);
  if (!first.input.pointers.has(191)) throw Error('No real gesture to interrupt');
  touch(document.body, 192);
  __gs.only('arrow-maze', true);
  if (!first.dropped || first.input.pointers.size) throw Error('Dropped card kept its gesture');
  let ran = false;
  __gs.texts.TEXTS.quiet().then(() => { ran = true; });
  await delay(700);
  if (ran) throw Error('Dropping one card released an unrelated finger');
  touch(document.body, 192, 'pointerup');
  await quiet('dropping a touched card');
  for (const type of ['lostpointercapture', 'pointercancel', 'blur', 'visibilitychange']) {
    const el = __gs.active.canvas;
    touch(el, 193);
    if (type === 'blur') window.dispatchEvent(new Event(type));
    else if (type === 'visibilitychange') {
      Object.defineProperty(document, 'hidden', { configurable: true, value: true });
      document.dispatchEvent(new Event(type));
      delete document.hidden;
      document.dispatchEvent(new Event(type));
    } else touch(el, 193, type);
    await quiet(type);
  }
  // Fullscreen remembers a slide of its own. Rebuilding the feed can
  // retire it directly, without ever going through a round's game over.
  __gs.only('solis-bay', true, true);
  const full = __gs.active;
  full.el.querySelector('.fsbtn').click();
  if (!document.body.classList.contains('fullscreen')) throw Error('Expected a fullscreen card');
  __gs.only('ant-trail', true);
  if (!full.dropped || document.body.classList.contains('fullscreen')) throw Error('Dropped fullscreen card still attached');
}

async function changeCards() {
  const { lifetime, ownedBy, own, roundLifetime } = await import('/src/kit/cleanup.js');
  const { need, begin, end, passes } = await import('/src/kit/slices.js');
  const { pool, jobBudget, currentJobOptions } = await import('/src/kit/jobs.js');
  const { light } = await import('/src/kit/sensors.js');
  const { loadUI, UI } = await import('/src/kit/ui.js');
  await loadUI();
  const ids = ['ant-trail', 'arrow-maze', 'block-fit', 'echo-loop'];
  const report = { changes: 0, rounds: 0, released: 0, freed: 0, cancelled: 0, workers: 0, published: 0 };
  const frame = () => new Promise(resolve => requestAnimationFrame(resolve));
  const check = (ok, what) => { if (!ok) throw Error('Card ' + report.changes + ' (' + __gs.active?.def.id + ') ' + what); };
  async function ready(id) {
    const start = performance.now();
    while (!__gs.active || __gs.active.def.id !== id || __gs.active.loading || !roundLifetime(__gs.active)) {
      check(!__gs.active?.failed && performance.now() - start < 20000, 'did not finish loading ' + id);
      await frame();
    }
    return __gs.active;
  }
  const budget = jobBudget(1);
  let onStart;
  const workers = pool(() => {
    const w = new Worker('/scripts/kit-browser/held-job.js', { type: 'module' });
    w.addEventListener('message', e => { if (e.data.started) onStart(); });
    return w;
  }, () => 1, 20, budget);
  __gs.only(ids[0], true);
  let previous;
  for (let i = 0; i < 50; i++) {
    const card = await ready(ids[i % ids.length]);
    if (i % 2 === 0) {
      __gs.start();
      check(card.state === 'playing', 'Play did not enter a round');
      report.rounds++;
    }
    const root = lifetime(card), round = roundLifetime(card), part = round.child();
    check(root.alive && round.alive && part.alive, 'owner was already released');
    const native = { freed: false, free() { this.freed = true; report.freed++; } };
    ownedBy(card, () => own(native));
    const panel = round.run(() => new UI(180, 320, { children: [{ id: 'move', w: 50, h: 30 }] }));
    check(panel.root && panel.list.length === 2, 'Yoga panel was not created');
    root.onRelease(() => report.released++);
    const late = part.guard(() => report.published++);
    // Simulate the OS delivering a reading from the previous subscription.
    check(!light(), 'previous sensor value leaked');
    const sensor = window.fixture.light;
    check(sensor && window.fixture.active === 1, 'expected one sensor subscription');
    sensor.read(i + 1); previous?.read(9000);
    check(light()?.lux === i + 1, 'a stale sensor reading won');
    previous = sensor;

    // Join a sliced request and hold the answer until after a replacement.
    let resolve, waiter, signal;
    const pending = new Promise(done => { resolve = done; });
    begin(card);
    try {
      need('fixture', 'held', () => { signal = currentJobOptions().signal; return pending; });
    } catch (e) { if (!e.kitLoading) throw e; waiter = e.kitLoading; }
    finally { end(card, false); }
    check(waiter && signal && !signal.aborted, 'did not subscribe to the held result');

    let work;
    if (i % 5 === 0) {
      const start = new Promise(resolve => { onStart = resolve; });
      const job = () => workers.run('held', null, [], { signal: part.signal })
        .then(() => 'published', e => e.name);
      work = Promise.all([job(), job()]);
      let timer;
      const late = new Promise((_, reject) => { timer = setTimeout(() => reject(Error('Worker did not start')), 8000); });
      try { await Promise.race([start, late]); } finally { clearTimeout(timer); }
      check(budget.active === 1 && workers.stats.workers === 1, 'worker limit exceeded');
      report.workers++;
    }
    __gs.only(ids[(i + 1) % ids.length], true);
    report.changes++;
    check(card.dropped && !card.el.isConnected && !root.alive && !round.alive && part.signal.aborted, 'owner survived replacement');
    check(!panel.root && !panel.list.length, 'Yoga tree survived replacement');
    check(!window.fixture.active && signal.aborted && !passes(card), 'subscription survived replacement');
    check(native.freed && report.released === report.changes && report.freed === report.changes, 'resource not released exactly once');
    resolve('too late');
    await waiter; late();
    if (work) {
      check((await work).every(e => e === 'AbortError'), 'an abandoned job returned an answer');
      check(!budget.active && !workers.stats.workers, 'worker or slot leaked');
    }
    check(!report.published, 'a late callback published');
  }
  await ready(ids[50 % ids.length]);
  report.cancelled = workers.stats.cancelled;
  return report;
}

(async () => {
  const cacheDir = mkdtempSync(join(tmpdir(), 'gs-card-life-'));
  let browser, server;
  try {
    const app = await dev({ cacheDir, mode: 'bundled', server: { hmr: false, watch: null } });
    server = app.server;
    browser = await chromium.launch({ headless: true });
    const page = await browser.newPage({ ...devices['iPhone 13'], deviceScaleFactor: 1 });
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.addInitScript(() => {
      window.fixture = { active: 0 };
      class Light extends EventTarget {
        start() { window.fixture.light = this; window.fixture.active++; }
        stop() { window.fixture.active--; }
        read(value) { this.illuminance = value; this.dispatchEvent(new Event('reading')); }
      }
      Object.defineProperty(window, 'AmbientLightSensor', { value: Light, configurable: true });
    });
    await page.goto(app.url + '?only=ant-trail');
    await page.waitForFunction(() => window.__gs, null, { timeout: 90000 });
    const transfer = await page.evaluate(failedTransfer);
    assert.deepEqual(transfer, { fallback: true, size: 12, failed: 1, active: 0, bytes: 0 });
    await page.evaluate(interruptedTouches);
    const result = await page.evaluate(changeCards);
    assert.deepEqual(errors, []);
    assert.deepEqual(result, { changes: 50, rounds: 25, released: 50, freed: 50, cancelled: 20, workers: 10, published: 0 });
    console.log('Card lifetime passed', result, transfer);
  } finally {
    await browser?.close(); await server?.close();
    rmSync(cacheDir, { recursive: true, force: true });
  }
})().catch(e => { console.error(e.message); process.exitCode = 1; });

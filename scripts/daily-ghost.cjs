// A real room, a reload of its local best while offline and a return to normal play.
// Run directly against src, or pass --built after a bundled build.
const assert = require('node:assert/strict');
const { mkdtempSync, rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { chromium, devices } = require('playwright');
const { dev, preview } = require('./lib/serve.cjs');

(async () => {
  const cacheDir = mkdtempSync(join(tmpdir(), 'gs-daily-'));
  const dest = process.argv.indexOf('--shots');
  const { server, url } = process.argv.includes('--built') ? await preview()
    : await dev({ mode: 'bundled', cacheDir, server: { hmr: false, ws: false, watch: null } });
  const browser = await chromium.launch();
  try {
    const context = await browser.newContext({ ...devices['iPhone 13'], deviceScaleFactor: 1, timezoneId: 'Europe/London' });
    const page = await context.newPage(), errors = [];
    page.on('pageerror', e => errors.push(e.message));
    // This local day selects the introductory plate room. Keep the clock running.
    await page.clock.install({ time: new Date('2026-12-13T12:00:00Z') });
    const shot = async name => {
      if (dest >= 0) await page.screenshot({ path: join(process.argv[dest + 1], name + '.png') });
    };
    const wallet = () => page.evaluate(() => {
      const p = __gs.progress;
      return { state: p.state, credits: p.credits, wins: p.totalWins(), best: p.best('echo-loop'),
        stored: localStorage.getItem('gs_progress'), daily: localStorage.getItem('gs_daily') };
    });
    const result = () => page.evaluate(async () => {
      const s = __gs.active;
      return { status: await s.replay.settled(), rank: s.rank, score: s.score, paid: s.paid, newBest: s.newBest,
        trophies: s.trophies, keys: Object.keys(localStorage).filter(k => k.startsWith('gs_daily_ghost/')) };
    });
    const tap = async (x, y) => {
      const p = await page.evaluate(([x, y]) => {
        const { canvas, w, h } = __gs.active, r = canvas.getBoundingClientRect();
        return [r.left + r.width * x / w, r.top + r.height * y / h];
      }, [x, y]);
      await page.touchscreen.tap(...p);
    };
    const play = async name => {
      // The primary Play button pulses continuously. Touch the centre of the visible button.
      const button = page.getByRole('button', { name, exact: true });
      await button.waitFor({ state: 'visible' });
      const box = await button.boundingBox();
      await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
      await page.waitForFunction(() => __gs.active.input.live());
      assert.equal(await page.evaluate(() => __gs.active.scoreEl.hidden === !!__gs.active.daily), true,
        'route timer replaces the ordinary score only for the daily round');
    };
    const solve = async (holdPlate = false) => {
      await tap(136, 56);
      await page.waitForFunction(() => __gs.active.game.inspect().x > 135);
      if (holdPlate) await page.waitForFunction(() => __gs.active.replay.status().seconds >= 2.45);
      await tap(151, 167);
      await page.waitForFunction(() => {
        const s = __gs.active.game.inspect();
        return s.echoes === 1 && !s.doors[0];
      });
      await tap(88, 120);
      await page.waitForFunction(() => {
        const s = __gs.active.game.inspect();
        return s.echoes === 1 && s.plates[0] && s.doors[0] && s.x < 120;
      });
      await page.waitForFunction(() => __gs.active.game.inspect().solved);
    };
    const waitOver = () => page.waitForFunction(() => {
      const s = __gs.active;
      return s.state === 'over' && Date.now() - s.overAt > 600 && !s.overlay.hidden;
    });
    await page.goto(url);
    await page.waitForFunction(() => window.__gs, null, { timeout: 90000 });
    await page.addStyleTag({ content: '.lil-gui { display:none !important }' }); // The dev sliders overlap the plate.
    await page.evaluate(() => __gs.only('echo-loop', true));
    await page.waitForFunction(() => __gs.active?.def.id === 'echo-loop' && !__gs.active.loading);
    const before = await wallet();
    await shot('ready');
    await play('Daily route');
    assert.equal(await page.evaluate(() => __gs.active.replay.status().room), 1);
    await solve(true); await waitOver();
    const first = await result();
    assert.equal(first.status.state, 'best', JSON.stringify(first));
    assert.ok(first.status.seconds > 3 && first.status.seconds === first.status.best);
    assert.equal(first.keys.length, 1);
    assert.deepEqual([first.rank, first.score, first.paid, first.newBest, first.trophies], [null, 0, 0, false, []]);
    assert.deepEqual(await wallet(), before, 'a local route cannot pay or alter normal progress');
    await shot('finish');
    await context.setOffline(true);
    await play('Retry daily');
    assert.equal(await page.evaluate(() => __gs.active.replay.status().best), first.status.best);
    // Start the clock while staying still. The ghost alone must not touch a plate.
    await tap(40, 56);
    await page.waitForFunction(() => __gs.active.replay.status().seconds > 2);
    assert.deepEqual(await page.evaluate(() => __gs.active.game.inspect().plates), [0]);
    await shot('ghost');
    await solve(); await waitOver();
    const second = await result();
    assert.equal(second.status.state, 'finished');
    assert.equal(second.status.best, first.status.best);
    assert.deepEqual(await wallet(), before);
    await play('Play normal game');
    assert.deepEqual(await page.evaluate(() => [__gs.active.daily, __gs.active.replay]), [false, null]);
    await solve();
    assert.equal(await page.evaluate(() => __gs.active.score), 20);
    assert.notDeepEqual((await wallet()).state, before.state, 'ordinary play counts again');
    assert.deepEqual(errors, []);
    console.log('PASS Daily route, checked local best, offline retry, ghost cannot hold plates, normal play restored');
  } finally {
    await browser.close();
    await server.close();
    rmSync(cacheDir, { recursive: true, force: true });
  }
})().catch(e => { console.error(e); process.exitCode = 1; });

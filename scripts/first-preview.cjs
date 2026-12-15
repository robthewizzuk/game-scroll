// npm run build:bundled && node scripts/first-preview.cjs
// The normal automation build leaves the one-second rest timer off.
// Enable it here so it cannot undo the early preview's Data Saver check.
const assert = require('node:assert/strict');
const { chromium, devices } = require('playwright');
const { preview } = require('./lib/serve.cjs');

(async () => {
  const { server, url } = await preview(process.env.OUT ? { build: { outDir: process.env.OUT } } : {});
  let b;
  try {
    b = await chromium.launch({ channel: process.env.CHANNEL || undefined });
    for (const mode of ['saver', 'slow-2g', '3g', 'changed', 'pressure', 'fast']) {
      const page = await b.newPage({ ...devices['iPhone 13'], deviceScaleFactor: 1 });
      await page.addInitScript(() => {
        Object.defineProperty(navigator, 'connection', {
          value: { saveData: true, effectiveType: '4g', addEventListener() {} },
        });
      });
      const errors = [], casts = [];
      page.on('pageerror', e => errors.push(e.message));
      page.on('request', r => { if (/\/cast-.*\.bin$/.test(r.url())) casts.push(r.url()); });
      await page.goto(url);
      await page.waitForFunction(() => window.__gs);
      await page.evaluate(() => __gs.only('ant-trail', true, true));
      await page.waitForFunction(() => __gs.active?.def.id === 'ant-trail');
      await page.evaluate(mode => {
        const net = navigator.connection;
        net.saveData = mode === 'saver';
        if (mode.endsWith('g')) net.effectiveType = mode;
        if (mode === 'pressure') __gs.memory(3);
        Object.assign(__gs.rest, { on: true, ms: 410 });
        __gs.only('solis-bay', true, true);
      }, mode);
      await page.waitForFunction(() => __gs.active?.def.id === 'solis-bay');
      if (mode === 'changed') await page.evaluate(() => { navigator.connection.saveData = true; });
      if (mode === 'fast') {
        await page.waitForFunction(() => __gs.active.rested === 'warm');
        await page.waitForFunction(() => __gs.active.opening?.alive);
        await page.waitForTimeout(450);
      } else await page.waitForTimeout(900);
      const sample = await page.evaluate(() => {
        const s = __gs.active;
        return { id: s.def.id, asleep: s.asleep, rested: s.rested || '', made: !!s.justMade };
      });
      console.log(mode, sample, casts.length, 'cast requests');
      assert.deepEqual(errors, []);
      assert.deepEqual(sample, { id: 'solis-bay', asleep: true, rested: mode === 'fast' ? 'warm' : '', made: false });
      if (mode === 'fast') assert(casts.length > 0, 'fast link reads local pieces');
      else assert.equal(casts.length, 0, mode + ' must avoid speculative loads');
      await page.close();
    }
  } finally { await b?.close(); await server.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });

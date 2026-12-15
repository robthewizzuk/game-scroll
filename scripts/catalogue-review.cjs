// npm run build:bundled && node scripts/catalogue-review.cjs /tmp/review [id ...]
// Starts taking at least 6 s are flagged in the console. Set STRICT_LOAD=1 to fail
// the run on them too. Keep repeats in a second directory for a paired report.
// A short, reproducible first-play sample. Keep images outside the app.
const limit = require('./lib/start-limit.cjs');
const { chromium, devices } = require('playwright');
const fs = require('node:fs'), path = require('node:path');
const [dir, ...ids] = process.argv.slice(2);
if (!dir) throw Error('Give an output directory');
fs.mkdirSync(dir, { recursive: true });
(async () => {
  const { server, url } = await require('./lib/serve.cjs').preview();
  let browser, page, errors, previous = null;
  async function open() {
    await page?.close();
    previous = null;
    page = await browser.newPage({ ...devices['iPhone 13'], deviceScaleFactor: 1 });
    page.on('pageerror', e => errors.push(e.message));
    page.on('console', m => { if (m.type() === 'error' && !m.text().startsWith('Failed to load resource')) errors.push(m.text().slice(0, 250)); });
    await page.goto(url);
    await page.waitForFunction(() => window.__gs);
  }
  try {
    browser = await chromium.launch({ channel: process.env.CHANNEL || undefined, args: ['--enable-gpu'] });
    errors = []; await open();
    const games = await page.evaluate(() => __gs.GAMES.map(({ id, title, era, goal, hint }) => ({ id, title, era, goal, hint })));
    if (ids.some(id => !games.some(g => g.id === id))) throw Error('Unknown game id');
    let i = 0, slow = 0;
    for (const game of games) {
      if (ids.length && !ids.includes(game.id)) continue;
      errors = [];
      if (i++ && (i % 20 === 0 || page.isClosed())) await open();
      const row = { ...game, errors, previous };
      previous = game.id;
      try {
        await page.evaluate(id => __gs.only(id, true, true), game.id);
        await page.waitForTimeout(180);
        await page.evaluate(() => { window.t0 = performance.now(); __gs.play(); });
        await page.waitForFunction(() => __gs.active.failed || __gs.active.state === 'playing', null, { timeout: 45000 });
        const rect = await page.evaluate(() => {
          if (__gs.active.failed) throw Error('Start failed');
          const ms = Math.round(performance.now() - t0);
          const { canvas, startLog } = __gs.active;
          return { ...canvas.getBoundingClientRect().toJSON(), ms, startLog };
        });
        // Keep the start log even if the touch or screenshot later fails.
        const log = rect.startLog;
        row.ms = rect.ms;
        if (log) Object.assign(row, { backend: log.backend, engineMs: log.ms, parts: log.parts });
        if (row.ms >= limit) {
          slow++;
          const longest = row.parts?.slice().sort((a, b) => b[1] - a[1])[0];
          console.warn('SLOW', game.id, row.ms + ' ms', row.previous ? 'after ' + row.previous : 'fresh page',
            longest ? longest[0] + ' ' + longest[1] + ' ms' : 'no phase timings');
        }
        // Let the existing loading cover fade out before judging prompts.
        if (process.env.PROMPTS && rect.ms > 150) await page.waitForTimeout(300);
        if (process.env.PROMPTS) await page.screenshot({ path: path.join(dir, game.id + '-start.jpg'), quality: 80 });
        await page.touchscreen.tap(rect.x + rect.width * .48, rect.y + rect.height * .66);
        await page.waitForTimeout(220);
        Object.assign(row, await page.evaluate(() => ({ state: __gs.active.state, score: __gs.active.score, failed: !!__gs.active.failed })));
        await page.screenshot({ path: path.join(dir, game.id + '.jpg'), quality: 80 });
      } catch (e) { errors.push(e.message); await page.close().catch(() => {}); }
      fs.writeFileSync(path.join(dir, game.id + '.json'), JSON.stringify(row));
      console.log(game.id, row.ms, errors[0] || row.state);
      if (errors.length || row.failed || !(game.goal > 0)) process.exitCode = 1;
    }
    console.log(`${slow} of ${i} games took ${limit / 1000} s or longer to start`);
    if (slow && process.env.STRICT_LOAD === '1') process.exitCode = 1;
  } finally { await browser?.close(); await server.close(); }
})();

// npm run build:bundled && CHANNEL=chrome node scripts/first-touch.cjs [--webgl] [--switch] [--immediate] [--cpu=2] [id ...]
// Measure from the Play click through the first draw after an actual touch.
// Default: fresh browser per game. --switch keeps the previous game in the feed history.
const { chromium, devices } = require('playwright');
const { preview } = require('./lib/serve.cjs');
const switching = process.argv.includes('--switch'), gl = process.argv.includes('--webgl');
const immediate = process.argv.includes('--immediate');
const rate = Number(process.argv.find(arg => arg.startsWith('--cpu='))?.slice(6) ?? 1);
if (!Number.isFinite(rate) || rate < 1) throw Error('--cpu requires a slowdown factor of 1 or greater');
const requested = process.argv.slice(2).filter(arg => !arg.startsWith('--'));
const games = requested.length ? requested : switching ? ['long-shadow', 'parcel-dash', 'solis-bay'] : ['solis-bay', 'long-shadow', 'parcel-dash'];

async function play(page, id) {
  await page.evaluate(id => __gs.only(id, true, true), id);
  if (!immediate) await page.waitForTimeout(550);
  const button = page.locator('#feed .slide .overlay button.play:visible');
  const point = await button.evaluate(el => {
    window.sample = {};
    el.addEventListener('click', () => {
      const start = performance.now(), s = __gs.active;
      const elapsed = () => Math.round(performance.now() - start);
      function poll() {
        if (s.failed) return;
        if (s.state !== 'playing') return requestAnimationFrame(poll);
        sample.ready = elapsed();
        sample.backend = __gs.gl3d().backend;
        const { down, draw } = s.game;
        s.game.down = function(...args) {
          sample.touch ??= elapsed();
          return down.apply(this, args);
        };
        s.game.draw = function(...args) {
          const result = draw.apply(this, args);
          if (sample.touch != null) sample.draw ??= elapsed();
          return result;
        };
      }
      requestAnimationFrame(poll);
    }, { once: true, capture: true });
    // The button pulses continuously. Tap its centre as a player would.
    const rect = el.getBoundingClientRect();
    return [rect.x + rect.width / 2, rect.y + rect.height / 2];
  });
  await page.touchscreen.tap(...point);
  await page.waitForFunction(() => sample.ready || __gs.active.failed);
  if (await page.evaluate(() => !!__gs.active.failed)) throw Error('Game failed to start');
  const [x, y] = id === 'long-shadow' ? [278, 506] : [73, 483];
  await page.touchscreen.tap(x, y);
  await page.waitForFunction(() => sample.draw, null, { timeout: 3500 });
  return page.evaluate(() => ({ ...sample, parts: __gs.active.startLog?.parts }));
}

(async () => {
  const { server, url } = await preview(process.env.OUT ? { build: { outDir: process.env.OUT } } : {});
  let browser, page;
  const errors = [];
  try {
    for (const id of games) {
      try {
        if (!page) {
          browser = await chromium.launch({ channel: process.env.CHANNEL || undefined, args: ['--enable-gpu'] });
          page = await browser.newPage({ ...devices['iPhone 13'], deviceScaleFactor: 1 });
          page.on('pageerror', e => errors.push(e.message));
          if (rate > 1) {
            const session = await page.context().newCDPSession(page);
            await session.send('Emulation.setCPUThrottlingRate', { rate });
          }
          await page.goto(url);
          await page.waitForFunction(() => window.__gs);
          if (gl) {
            await page.waitForFunction(() => window.__gpu);
            await page.evaluate(() => __gpu.pick('webgl'));
          }
        }
        const data = await play(page, id);
        console.log(JSON.stringify({ id, immediate, rate, ...data, errors }));
        if (data.draw >= 5000 || errors.length || (gl && data.backend !== 'webgl')) process.exitCode = 1;
      } catch (e) {
        console.error(id, e.message, errors);
        process.exitCode = 1;
        if (switching) break;
      } finally {
        errors.length = 0;
        if (!switching) { await browser?.close(); page = browser = null; }
      }
    }
  } finally { await browser?.close(); await server.close(); }
})();

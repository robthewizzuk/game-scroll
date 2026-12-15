// npm run build:bundled && CHANNEL=chrome node scripts/first-touch.cjs [--webgl] [--switch] [--immediate] [--cpu=2] [id ...]
// Measure from the Play click through the first draw after an actual touch.
// Default: fresh browser per game. --switch keeps the previous game in the feed history.
// --regions also exercises abandoned work and the deferred marina.
// --exercise also checks the first move through touch events and a game observation.
// --journey continues into Solis Bay's first ride and Parcel Dash's first delivery.
// --repeat=5 runs independent sessions. Keep the same order with --switch.
// --webgpu fails if the browser used the fallback.
const limit = require('./lib/start-limit.cjs');
const { chromium, devices } = require('playwright');
const { play, leaveOpening } = require('./lib/first-move.cjs');
const { preview } = require('./lib/serve.cjs');
const switching = process.argv.includes('--switch'), gl = process.argv.includes('--webgl');
const required = gl ? 'webgl' : process.argv.includes('--webgpu') ? 'webgpu' : null;
if (gl && process.argv.includes('--webgpu')) throw Error('Choose one backend per run');
const repeat = Number(process.argv.find(arg => arg.startsWith('--repeat='))?.slice(9) ?? 1);
if (!Number.isSafeInteger(repeat) || repeat < 1) throw Error('--repeat needs a positive whole number');
const immediate = process.argv.includes('--immediate');
const journey = process.argv.includes('--journey');
const exercise = journey || process.argv.includes('--exercise');
const rate = Number(process.argv.find(arg => arg.startsWith('--cpu='))?.slice(6) ?? 1);
if (!Number.isFinite(rate) || rate < 1) throw Error('--cpu requires a slowdown factor of 1 or greater');
const requested = process.argv.slice(2).filter(arg => !arg.startsWith('--'));
const games = requested.length ? requested : switching ? ['long-shadow', 'parcel-dash', 'solis-bay'] : ['solis-bay', 'long-shadow', 'parcel-dash'];
const samples = new Map();
function summary() {
  for (const [name, runs] of samples) {
    const times = runs.filter(x => Number.isFinite(x)).sort((a,b) => a-b);
    const n = times.length, middle = n >> 1;
    console.log('first touch', name, JSON.stringify({
      attempts:runs.length, failed:runs.length - n, overBudget:times.filter(t=>t>=limit).length,
      median:n ? (times[middle] + times[(n-1)>>1]) / 2 : null, p95:times[Math.ceil(.95*n) - 1], max:times.at(-1),
    }));
  }
}

(async () => {
  const { server, url } = await preview(process.env.OUT ? { build: { outDir: process.env.OUT } } : {});
  let browser, page;
  const errors = [];
  try {
    for (let run = 0; run < repeat; run++) {
      const start = switching ? 0 : run % games.length;
      for (const id of games.slice(start).concat(games.slice(0, start))) {
        let backend = required || 'unknown', result = null;
        try {
          if (!page) {
            browser = await chromium.launch({ channel: process.env.CHANNEL || undefined, args: ['--enable-gpu'] });
            page = await browser.newPage({ ...devices['iPhone 13'], deviceScaleFactor: 1 });
            page.on('pageerror', e => errors.push(e.message));
            page.on('console', m => {
              if (errors.length < 8 && /GPUValidationError|Invalid CommandBuffer|Shader Error|uncaptured error|Device was lost/i.test(m.text())) errors.push(m.text().slice(0,240));
            });
            if (rate > 1) {
              const session = await page.context().newCDPSession(page);
              await session.send('Emulation.setCPUThrottlingRate', { rate });
            }
            await page.goto(url);
            await page.waitForFunction(() => window.__gs);
            if (gl) {
              // The first random card may be 2D. Pick before the view
              // module is loaded so a WebGL run still includes its load.
              await page.evaluate(async () => {
                if (__gs.setGpuPick) return __gs.setGpuPick('webgl');
                if (!window.__gpu) await (await __gs.gs()).loadParts(['hd']);
                __gpu.pick('webgl');
              });
            }
          }
          const regions = process.argv.includes('--regions');
          if (regions && id === 'solis-bay') await leaveOpening(page);
          const data = await play(page, id, { immediate, exercise, journey, regions });
          backend = data.backend;
          if (required && backend !== required) errors.push('Expected ' + required + ', got ' + backend);
          if (!errors.length) result = data.draw;
          console.log(JSON.stringify({ id, run:run+1, immediate, rate, ...data, errors }));
          if (!Number.isFinite(result) || result >= limit) process.exitCode = 1;
        } catch (e) {
          const state = await page?.evaluate(() => {
            const s = window.__gs?.active;
            return { card:s?.def.id, state:s?.state, loading:s?.loading, phase:s?.starting?.phase,
              failed:!!s?.failed, game:s?.game?.inspect?.()?.state, sample:window.sample, timing:s?.attempt?.timing, gate:s?.attempt?.gate };
          }).catch(() => null);
          console.error(id, e.stack || e.message, errors, JSON.stringify(state));
          process.exitCode = 1;
          if (switching) break;
        } finally {
          const name = id + ' ' + backend;
          if (!samples.has(name)) samples.set(name, []);
          samples.get(name).push(result);
          errors.length = 0;
          if (!switching) { await browser?.close(); page = browser = null; }
        }
      }
      if (switching) { await browser?.close(); page = browser = null; }
    }
    if (repeat > 1) summary();
  } finally { await browser?.close(); await server.close(); }
})();

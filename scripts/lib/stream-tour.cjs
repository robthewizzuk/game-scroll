// Drive the existing guest phone tour against the throwaway signed catalogue.
// This changes cards through the feed. Separate swiping tests cover inertia.
// Keep all three windows in the same process and avoid forcing a collection.
const assert = require('node:assert/strict');
const { devices } = require('playwright');

const loop = [
  'arrow-maze', 'bumper-bowl', 'carrom', 'door-committee', 'lava-gate',
  'echo-loop', 'solis-bay', 'long-shadow', 'parcel-dash', 'ant-trail',
];
const sum = (xs, key) => xs.reduce((n, x) => n + x[key], 0);
const windowStats = rows => {
  const frames = sum(rows, 'frames');
  return {
    cards: rows.length, frames, seconds: Math.round(sum(rows,'played')),
    slowPct: +(100 * rows.reduce((n,x)=>n + x.slow*x.frames,0) / Math.max(1,frames)).toFixed(2),
    freezes: sum(rows, 'freezes'), worstMs: Math.round(Math.max(...rows.map(x=>x.worst))),
    cpuMs: +(rows.reduce((n,x)=>n + x.work*x.frames,0) / Math.max(1,frames)).toFixed(2),
  };
};

async function streamTour(browser, site, catalogue, short) {
  const page = await browser.newPage({ ...devices['iPhone 13'], deviceScaleFactor: 1 });
  const errors = [], session = await page.context().newCDPSession(page);
  const rounds = short ? 1 : 9, seconds = short ? 1 : 10;
  const ids = Array.from({length:rounds}, () => loop).flat();
  const versions = Object.fromEntries(catalogue.games.map(g=>[g.id,g.sourceHash]));
  const samples = [];
  const started = Date.now();
  let current = '';
  page.on('crash', () => console.error('Browser crashed during', current));
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => {
    if (/GPUValidationError|Invalid CommandBuffer|Shader Error|Device was lost|Uncaught/i.test(m.text())) errors.push(m.text().slice(0,180));
  });
  try {
    await page.exposeFunction('tourStep', (i, id) => {
      current = (i + 1) + '/' + ids.length + ' ' + id;
      console.log('tour step', current, Math.round((Date.now()-started)/1000) + 's');
    });
    await page.exposeFunction('sampleLoop', async sample => {
      const [heap, dom] = await Promise.all([session.send('Runtime.getHeapUsage'), session.send('Memory.getDOMCounters')]);
      const row = { ...sample, heapMB: Math.round(heap.usedSize/1048576),
        buffersMB: Math.round((heap.backingStorageSize || 0)/1048576), ...dom };
      samples.push(row);
      if (sample.id === loop.at(-1) || process.env.TOUR_DETAIL) console.log('tour memory', JSON.stringify(row));
    });
    await page.goto(site);
    await page.waitForFunction(ids=>ids.every(id=>window.__gs?.GAMES.some(g=>g.id===id)),loop);
    const report = await page.evaluate(async ({ids, seconds}) => {
      const pending = [];
      let i = 0, taken = false;
      const t = await __gs.tour({ ids, seconds, plugins:false,
        onStep(s) {
          i = s.i; taken = false;
          pending.push(window.tourStep(i, s.game.id));
        },
        onPlay({id, played}) {
          if (taken || played < seconds * .8) return;
          taken = true;
          const { backend, programs, textures, geometries } = __gs.gl3d();
          pending.push(window.sampleLoop({ i, id, source:__gs.gameVersion(__gs.active.def),
            level:__gs.memory().level, backend, programs, textures, geometries }));
        },
      });
      await Promise.all(pending);
      return t;
    }, {ids, seconds});
    console.log('tour platform', JSON.stringify({ browser: browser.version(), seconds: report.took,
      before:report.powerBefore, after:report.powerAfter }));
    for (let i=0; i<ids.length; i+=loop.length*3) {
      const rows = report.games.slice(i,i+loop.length*3);
      const windowSamples = samples.filter(s=>s.i >= i && s.i < i + rows.length);
      const peak = key => Math.max(0, ...windowSamples.map(s=>s[key] ?? 0));
      console.log('tour window', i, JSON.stringify({ ...windowStats(rows),
        maxHeapMB:peak('heapMB'), maxBuffersMB:peak('buffersMB'), maxTextures:peak('textures'),
        maxPrograms:peak('programs'), maxGeometries:peak('geometries') }));
      for (const id of loop) {
        const data = rows.filter(r=>r.id===id);
        if (!data.length) continue;
        console.log('tour game', i, id, JSON.stringify({ ...windowStats(data),
          target:data.map(r=>r.target), fps:data.map(r=>Math.round(r.fps)),
          tier:data.map(r=>r.tier), draws:data.map(r=>r.draws),
          errors:data.flatMap(r=>r.errors), notes:data.map(r=>r.note).filter(Boolean) }));
      }
    }
    assert.deepEqual(errors, []);
    assert.deepEqual(report.games.map(g=>g.id), ids);
    for (const r of report.games) {
      assert(r.loaded && r.frames && r.touches && Object.values(r.touches).some(n=>n>0)
        && r.played >= seconds*.95 && !r.errors.length, JSON.stringify(r));
    }
    assert.equal(samples.length, ids.length);
    for (const row of samples) {
      assert.equal(row.id, ids[row.i]);
      assert.equal(row.source, versions[row.id]);
    }
  } finally { await session.detach().catch(()=>{}); await page.context().close(); }
}
module.exports = { streamTour };

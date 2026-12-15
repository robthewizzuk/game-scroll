// After build:bundled, run CHANNEL=chrome node scripts/scene-memory.cjs
// with --webgl or --webgpu. Optional --laps=3, --short and --handles.
// An isolated browser tours actual cards. Forced GC tests reachability,
// not how eagerly a particular phone reclaims memory or GPU allocations.
const assert = require('node:assert/strict');
const { chromium, devices } = require('playwright');
const { preview } = require('./lib/serve.cjs');

const args = process.argv.slice(2);
const laps = Number(args.find(s => s.startsWith('--laps='))?.slice(7) || 2);
assert(Number.isInteger(laps) && laps >= 2 && laps <= 30);
const gpu = args.includes('--webgpu'), handles = args.includes('--handles');
assert(!(gpu && args.includes('--webgl')), 'Choose one renderer per run');
const cards = args.includes('--short') ? ['solis-bay', 'ant-trail'] :
  ['arrow-maze', 'bumper-bowl', 'carrom', 'door-committee', 'lava-gate', 'echo-loop',
    'solis-bay', 'long-shadow', 'parcel-dash', 'ant-trail'];
const mib = bytes => +(bytes / 1048576).toFixed(2);
const check = async () => {
  const { url, server } = await preview({ build: { outDir: process.env.OUT || 'dist' }, preview: { port: 0 } });
  let browser;
  try {
    const native = process.env.CHANNEL || process.platform === 'darwin';
    const flags = native ? ['--enable-gpu'] : gpu ?
      ['--enable-unsafe-webgpu', '--use-webgpu-adapter=swiftshader', '--use-angle=vulkan', '--enable-features=Vulkan'] :
      ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'];
    browser = await chromium.launch({ channel: process.env.CHANNEL, args: flags });
    const p = await browser.newPage({ ...devices['iPhone 13'], deviceScaleFactor: 1 });
    const errors = [];
    p.on('pageerror', e => errors.push(e.message));
    p.on('console', c => {
      if (c.text().startsWith('[memory]')) console.log(c.text());
      if (/GPUValidationError|Invalid CommandBuffer|Shader Error|uncaptured|Uncaught|\[cleanup\]/i.test(c.text()))
        errors.push(c.text().slice(0, 300));
    });
    // Optional weak handles count actual JS wrappers. Renderers' cumulative
    // allocation counters can include objects the browser has already freed.
    if (handles) await p.addInitScript(() => {
      window.gpuObjects = {};
      for (const [proto, names] of [
        [globalThis.GPUDevice?.prototype, ['createTexture', 'createBuffer']],
        [globalThis.WebGL2RenderingContext?.prototype, ['createTexture', 'createBuffer', 'createVertexArray']],
      ]) {
        for (const name of names) if (proto?.[name]) {
          const fn = proto[name], refs = window.gpuObjects[proto.constructor.name + '.' + name] = [];
          proto[name] = function (...args) {
            const obj = fn.apply(this, args);
            if (obj) refs.push(new WeakRef(obj));
            return obj;
          };
        }
      }
    });
    await p.goto(url);
    await p.waitForFunction(() => window.__gs);
    await p.evaluate(gpu => {
      __gs.setGpuPick(gpu ? 'webgpu' : 'webgl');
      __gs.only('ant-trail', true);
      window.departed = [];
      window.snapshot = () => {
        const remaining = window.departed.map(({ id, ref }) => {
          const view = ref.deref();
          return view && { id, retired: !!view._retiring };
        }).filter(Boolean);
        const alive = {};
        for (const [name, refs] of Object.entries(window.gpuObjects || {})) {
          window.gpuObjects[name] = refs.filter(ref => ref.deref());
          alive[name] = window.gpuObjects[name].length;
        }
        const pool = window.lastPool?.deref(), r = window.lastRenderer?.deref();
        return { visited: window.departed.length, remaining,
          poolMiB: pool?.info.poolMB, draws: r?._objects?._renderObjects?.size, alive };
      };
    }, gpu);
    const cdp = await p.context().newCDPSession(p);
    const measure = async label => {
      await cdp.send('HeapProfiler.collectGarbage');
      const { usedSize, backingStorageSize } = await cdp.send('Runtime.getHeapUsage');
      const row = { label, heapMiB: mib(usedSize), backingMiB: mib(backingStorageSize), ...await p.evaluate(() => window.snapshot()) };
      console.log(JSON.stringify(row));
      return row;
    };
    const samples = [];
    for (let lap = 1; lap <= laps; lap++) {
      const result = await p.evaluate(async ids => {
        const views = new WeakSet(), backends = {};
        let started = performance.now(), seen = '';
        const watchdog = setInterval(() => {
          const card = __gs.active, st = card?.starting;
          if (!card || performance.now() - started < 10000) return;
          console.log('[memory] slow card ' + JSON.stringify({ game:card.def.id, state:card.state, phase:st?.phase, frames:st?.frames,
            note:st?.what || card.what, waits:__gs.waits?.(), queue:window.__nowait?.queue?.(), jobs:__gs.jobs }));
        }, 5000);
        const tour = await __gs.tour({ ids, seconds: 1, plugins: false,
          onStep() { started = performance.now(); },
          onPlay({ id }) {
            if (id !== seen) { seen = id; console.log('[memory] ' + id + ' playing in ' + Math.round(performance.now() - started) + ' ms'); }
            const view = window.__hdView, r = view?._drawR;
            if (!r || views.has(view)) return;
            views.add(view); backends[id] = r.gsBackend;
            window.departed.push({ id, ref: new WeakRef(view) });
            window.lastRenderer = new WeakRef(r);
            if (view._skinPool) window.lastPool = new WeakRef(view._skinPool);
          },
        }).finally(() => clearInterval(watchdog));
        return { backends, results: tour.games.map(g => ({ id:g.id, loaded:g.loaded, frames:g.frames, errors:g.errors, note:g.note })) };
      }, cards);
      assert.deepEqual(result.results.map(r => r.id), cards);
      for (const r of result.results) assert(r.loaded && r.frames && !r.errors.length && !r.note, JSON.stringify(r));
      for (const id of ['solis-bay', 'long-shadow', 'parcel-dash'].filter(id => cards.includes(id)))
        assert.equal(result.backends[id], gpu ? 'webgpu' : 'webgl', id + ': expected renderer');
      await p.waitForTimeout(1200);
      const row = await measure('lap ' + lap);
      assert(row.visited >= lap, 'No 3D card observed');
      samples.push(row);
    }
    await p.evaluate(() => { __gs.memory(3); __gs.only('ant-trail', true); });
    await p.waitForTimeout(2500);
    const final = await measure('after memory warning');
    assert.deepEqual(errors.slice(0, 5), []);
    assert.deepEqual(final.remaining, [], 'A departed view is still reachable');
    const growth = samples.at(-1).backingMiB - samples[0].backingMiB;
    assert(growth < 24, 'Retained backing stores grew by ' + growth.toFixed(2) + ' MiB after the first lap');
    if (final.poolMiB != null) assert(final.poolMiB <= 16, 'Skeletal animation kept its peak buffers');
    console.log(`ok  ${cards.length * laps} plays, ${final.visited} HD views released, ${growth.toFixed(2)} MiB backing change`);
  } finally { await browser?.close(); await server.close(); }
};
check().catch(e => { console.error(e); process.exitCode = 1; });

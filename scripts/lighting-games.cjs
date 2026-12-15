// npm run build:bundled && CHANNEL=chrome node scripts/lighting-games.cjs [--webgl] [--shots DIR]
// Exercise real card startup, then measure the rendered scene from a
// stationary game. Compare the same game with the effect on, off and on.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium, devices } = require('playwright');
const { preview } = require('./lib/serve.cjs');
const gl = process.argv.includes('--webgl');
const dir = process.argv.includes('--shots') && process.argv[process.argv.indexOf('--shots') + 1];
const backend = gl ? 'webgl' : 'webgpu';

(async () => {
  const { server, url } = await preview(process.env.OUT ? { build: { outDir: process.env.OUT } } : {});
  let browser;
  try {
    browser = await chromium.launch({ channel: process.env.CHANNEL || undefined, args: ['--enable-gpu'] });
    for (const id of process.argv.includes('--lava') ? ['lava-gate'] : ['door-committee', 'lava-gate']) {
      const p = await browser.newPage({ ...devices['iPhone 13'], deviceScaleFactor: 1 });
      const errors = [];
      p.on('pageerror', e => errors.push(e.message));
      p.on('console', msg => {
        if (/GPUValidationError|uncaptured|invalid (command|render)|failed to build|invalid .*pipeline|shader error|is incompatible/i.test(msg.text())) errors.push(msg.text().slice(0, 350));
      });
      p.setDefaultTimeout(90000);
      await p.goto(url);
      await p.waitForFunction(() => window.__gs);
      await p.evaluate(async ({ backend, id }) => {
        const kit = await __gs.gs();
        await kit.loadParts(['hd']);
        __gpu.pick(backend);
        if (backend === 'webgpu' && !await __gpu.ready()) throw Error('WebGPU unavailable');
        __gs.only(id, true);
      }, { backend, id });
      await p.waitForFunction(id => window.__hd && __gs.active?.def.id === id && !__gs.active.loading, id);
      await p.evaluate(() => {
        __hd.force = 2; __hd.still = false; __hd.traced = false;
        __hd.grain = 0;
        __gs.debug(true);
      });
      // Play pulses. Its centre always remains inside the button.
      const point = await p.locator('#feed .slide .overlay button.play:visible').evaluate(el => {
        const r = el.getBoundingClientRect();
        return [r.x + r.width / 2, r.y + r.height / 2];
      });
      await p.touchscreen.tap(...point);
      await p.waitForFunction(() => __gs.active.failed || (__gs.active.state === 'playing' && window.__hdView));
      if (id === 'lava-gate') {
        const hit = await p.evaluate(() => {
          const r = __gs.active.canvas.getBoundingClientRect();
          return [r.x+r.width/2, r.y+r.height/2];
        });
        await p.touchscreen.tap(...hit);
        await p.waitForFunction(() => __hdView._surfaceLight?.flow?.fluid?.amount() > 1.25);
        await p.waitForFunction(() => __hdView._surfaceLight.info.uploads >= 12);
      } else await p.waitForTimeout(800);
      await p.keyboard.press('p');
      const live = await p.evaluate(() => {
        const b = __hd.info;
        return { failed: !!__gs.active.failed, mode: window.__hdView?.liveBounce, surface:b.surfaceLight,
          volume: __hdView._surfaceLight?.flow?.fluid.amount(),
          backend: b.backend, trace: !!b.trace?.on, screen: b.ssgi || null, upscale: b.upscaled };
      });
      console.log(id, live);
      assert.equal(live.failed, false);
      assert(!live.trace && (live.mode || live.surface), 'the phone path needs no tracing');
      assert.equal(live.backend, backend);
      assert.equal(!!live.screen, !gl && id==='door-committee', 'screen bounce only on WebGPU');
      if (id === 'lava-gate') assert(live.surface?.bytes <= 1280 && live.surface.builds === 1);
      const result = await p.evaluate(async () => {
        const v = __hdView, spec = v.liveBounce, render = v.render.bind(v), surface = v._surfaceLight;
        // Isolate this canvas. Alternating between the live and test
        // aspect ratios would invalidate reprojection every frame.
        v.render = () => {};
        __hd.hold = false; __hd.noWait = false;
        const c = document.createElement('canvas'); c.width = 288; c.height = 480;
        const ctx = c.getContext('2d', { willReadFrequently: true });
        if (v.film) v.film.grain = 0;
        const pictures = {};
        const take = async (name, mode) => {
          v.liveBounce = mode;
          if (surface) surface.strength = name === 'off' ? 0 : 1;
          v.cut();
          for (let i = 0; i < 55; i++) {
            await new Promise(r => requestAnimationFrame(r));
            render(ctx, c.width, c.height);
          }
          pictures[name] = c.toDataURL();
          const data = ctx.getImageData(0, 0, c.width, c.height).data;
          const lum = new Uint8Array(c.width * c.height);
          for (let j = 0; j < lum.length; j++) lum[j] = (data[j*4] + data[j*4+1] + data[j*4+2]) / 3;
          return lum;
        };
        const a = await take('on', spec), b = await take('off', null), d = await take('again', spec);
        const diff = (x, y) => {
          let s = 0, n = 0;
          for (let i = 0; i < x.length; i++) { s += Math.abs(x[i] - y[i]); if (x[i] > y[i] + 2) n++; }
          return { mean: +(s / x.length).toFixed(3), lifted: n };
        };
        const avg = x => x.reduce((s, v) => s + v) / x.length;
        // Replacing the level at the same camera pose still invalidates
        // the previous room's screen light, blur and temporal upscaling.
        if (spec) {
          const game = __gs.active.game;
          if (v._cut) throw Error('camera did not settle');
          game.restore({ ...game.snapshot(), room: 'level' });
          if (game.snapshot().room !== 'level' || !v._cut) throw Error('new room kept the old frame history');
          render(ctx, c.width, c.height);
          if (v._cut) throw Error('camera cut not consumed');
        }
        return { pictures, delta: diff(a, b), repeat: diff(a, d), means: [avg(a), avg(b), avg(d)] };
      });
      const { pictures, ...metrics } = result;
      console.log(id, metrics, errors);
      if (dir) {
        fs.mkdirSync(dir, { recursive: true });
        for (const [label, pic] of Object.entries(pictures)) fs.writeFileSync(path.join(dir, [id, backend, label].join('-') + '.png'), Buffer.from(pic.split(',')[1], 'base64'));
      }
      assert(metrics.means.every(m => m > 6 && m < 226), 'each picture has light without clipping');
      assert(gl && !live.surface ? metrics.delta.mean < 1 : metrics.delta.lifted > 200 && metrics.delta.mean > metrics.repeat.mean, 'bounce light reaches visible pixels on the supported paths');
      assert.deepEqual(errors, []);
      await p.close();
    }
  } finally { await browser?.close(); await server.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });

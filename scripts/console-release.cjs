// CHANNEL=chrome node scripts/console-release.cjs [--webgpu]
// Two cards can paint in one animation frame. Exercise a real pair of
// renderers with isolated canvases, no game downloads or player state.
const assert = require('node:assert/strict');
const { mkdtempSync, rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join, dirname } = require('node:path');
const { chromium } = require('playwright');

async function check(gpu) {
  const { createServer } = await import('vite');
  const cacheDir = mkdtempSync(join(tmpdir(), 'gs-console-'));
  let server, browser;
  try {
    server = await createServer({ server: { host: '127.0.0.1', port: 0, hmr: false }, cacheDir, mode: 'bundled', logLevel: 'error' });
    await server.listen();
    const origin = 'http://127.0.0.1:' + server.httpServer.address().port;
    // macOS headless SwiftShader reports an adapter but cannot present even
    // a bare canvas clear. Use Metal there. Linux CI uses its Vulkan ICD.
    const native = process.env.CHANNEL || (gpu && process.platform === 'darwin');
    browser = await chromium.launch(native ? { channel: process.env.CHANNEL, args: ['--enable-gpu'] } : gpu ? {
      args: ['--enable-unsafe-webgpu', '--use-webgpu-adapter=swiftshader', '--use-angle=vulkan', '--enable-features=Vulkan'],
      env: { ...process.env, VK_ICD_FILENAMES: join(dirname(chromium.executablePath()), 'vk_swiftshader_icd.json') },
    } : { args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
    const page = await browser.newPage(), errors = [];
    await page.route('**/*', route => {
      const url = new URL(route.request().url());
      if (url.origin !== origin) return route.abort();
      if (url.pathname === '/console.html') return route.fulfill({ contentType: 'text/html', body: '<canvas width="160" height="160"></canvas>' });
      return route.continue();
    });
    page.on('pageerror', e => errors.push(e.message));
    page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
    await page.goto(origin + '/console.html');
    const rows = await page.evaluate(async gpu => {
      const { View, part, G, TOON } = await import('/src/kit/toon3d.js');
      const { ownedBy, release, drawGame } = await import('/src/kit/cleanup.js');
      const { setGpuPick, prepareConsoleGPU } = await import('/src/kit/gpu.js');
      const c = document.querySelector('canvas').getContext('2d', { willReadFrequently: true });
      if (gpu && !await prepareConsoleGPU()) throw Error('Console WebGPU unavailable');
      const rows = [];
      for (const mode of gpu ? ['webgl', 'webgpu'] : ['webgl']) {
        setGpuPick(mode);
        function make(bg) {
          const card = {};
          const view = ownedBy(card, () => new View({ bg }).board(160, 160));
          view.add(part(G.box, '#ff0077', { s: 44, y: 23 }));
          card.game = { view, draw(ctx) {
            view.frame().fan([[15, 15], [85, 20], [15, 96]], '#ff0011', .5);
            view.render(ctx);
          } };
          return card;
        }
        const a = make('#e01020'), b = make('#1060ff'), twin = { game: a.game };
        function draw(card, expected = mode) {
          drawGame(card, c, 0);
          if (TOON.backend !== expected) throw Error('Unexpected Console backend ' + TOON.backend);
          return c.canvas.toDataURL();
        }
        await new Promise(requestAnimationFrame);
        const red = draw(a), blue = draw(b);
        const shadow = a.game.view.sun.shadow.map;
        let freed = 0;
        shadow.addEventListener('dispose', () => freed++);
        await new Promise(requestAnimationFrame);
        const reversed = draw(b) === blue && draw(twin) === red;
        release(a);
        const held = freed === 0;
        if (gpu) {
          // The same view can use a different renderer before it retires.
          const other = mode === 'webgpu' ? 'webgl' : 'webgpu';
          setGpuPick(other); draw(twin, other);
          const second = twin.game.view.sun.shadow.map;
          if (second === shadow) throw Error('Shared a shadow map across renderers');
          second.addEventListener('dispose', () => freed++);
          setGpuPick(mode);
        }
        release(twin); release(b);
        const next = { game: twin.game }, match = draw(next) === red;
        const fresh = next.game.view.sun.shadow.map;
        release(next);
        rows.push({ mode, distinct: red !== blue, reversed, held, freed, match, fresh: !!fresh && fresh !== shadow });
      }
      return rows;
    }, gpu);
    assert.deepEqual(errors, []);
    for (const row of rows) {
      assert.deepEqual(row, { mode: row.mode, distinct: true, reversed: true, held: true, freed: gpu ? 2 : 1, match: true, fresh: true });
      console.log(row.mode, 'same-frame cards, shadow release and identical picture on reuse ok');
    }
  } finally {
    await browser?.close();
    await server?.close();
    rmSync(cacheDir, { force: true, recursive: true });
  }
}
check(process.argv.includes('--webgpu')).catch(e => { console.error(e); process.exitCode = 1; });

// node scripts/three-groups.mjs [--all] [--webgpu] [id ...]
// CHANNEL=chrome node scripts/three-groups.mjs --clouds
// A streamed app, a separate loopback-only games host, a fresh browser per cold
// game and a mixed run that reuses the same page. No release server or key.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { resolve, join } from 'node:path';
import { PARTS_3D } from '../src/gs-3d-parts.js';
import { preview } from './lib/serve.cjs';
import { prepareCloudScene, compareCloudScene } from './lib/cloud-scenes.mjs';

const { chromium, devices } = createRequire(import.meta.url)('playwright');
const args = process.argv.slice(2), clouds = args.includes('--clouds'), gpu = clouds || args.includes('--webgpu'), all = args.includes('--all');
const root = resolve(import.meta.dirname, '..'), work = mkdtempSync(join(tmpdir(), 'gs-groups-'));
const catalogue = join(work, 'host');
const groupNames = [...new Set(Object.values(PARTS_3D))].sort();
const parts = g => g.needs?.['gamescroll.js'] || [];
const groups = g => new Set(parts(g).map(path => PARTS_3D[path.split('.')[0]]).filter(Boolean));
const readJSON = f => JSON.parse(readFileSync(f, 'utf8'));
const node = (args, env = {}) => execFileSync(process.execPath, args, { cwd: root, env: { ...process.env, ...env }, stdio: 'inherit' });

function build(host, split) {
  const app = join(work, split ? 'split' : 'combined');
  node(['node_modules/vite/bin/vite.js', 'build', '--manifest', '--outDir', app, '--emptyOutDir', '--logLevel', 'error'], {
    VITE_GAMES_URL: host, VITE_CATALOGUE_KEY: '', GS_CATALOGUE_MODE: 'legacy', VITE_HEARTS_URL: '', VITE_WEB: '0', VITE_3D_SPLIT: split ? '1' : '0',
  });
  const manifest = readJSON(join(app, '.vite/manifest.json'));
  const graph = (key, seen = new Set()) => {
    const m = manifest[key];
    assert.ok(m, 'missing build root ' + key);
    if (!seen.has(m.file)) {
      seen.add(m.file);
      for (const k of m.imports || []) graph(k, seen);
    }
    return seen;
  };
  const entry = graph('index.html');
  const bytes = files => [...files].reduce((n, f) => n + readFileSync(join(app, f)).length, 0);
  const more = (...names) => {
    const files = new Set();
    for (const n of names) graph('src/gs-' + n + '.js', files);
    for (const file of entry) files.delete(file);
    return bytes(files);
  };
  for (const name of [...groupNames, '3d']) {
    const chunk = manifest['src/gs-' + name + '.js'];
    assert.equal(!!chunk, split === (name !== '3d'), name + ' should be in only one build');
    if (chunk) assert.ok(!entry.has(chunk.file), name + ' must stay lazy');
  }
  return { app, entry: bytes(entry), more };
}

async function exercise(url, host, games, ids, split, repeat) {
  const browser = await chromium.launch({
    channel: process.env.CHANNEL || undefined,
    args: gpu ? ['--enable-unsafe-webgpu'] : process.env.CHANNEL ? ['--enable-gpu'] : ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'],
  });
  try {
    const page = await browser.newPage({ ...devices['iPhone 13'], deviceScaleFactor: 1 });
    if (clouds && !repeat) await page.route('**/*', route => {
      const u = new URL(route.request().url());
      return ['127.0.0.1', 'localhost'].includes(u.hostname) || ['blob:', 'data:'].includes(u.protocol) ? route.continue() : route.abort();
    });
    if (clouds && !repeat) await page.addInitScript(prepareCloudScene);
    await page.addInitScript(gpu => {
      performance.setResourceTimingBufferSize(1000);
      // No physical haptics on the test phone. An early buzz would log a browser
      // policy error before an automated touch can activate the document.
      Object.defineProperty(navigator, 'vibrate', { value: undefined });
      if (!gpu) Object.defineProperty(navigator, 'gpu', { value: undefined });
    }, gpu);
    const errors = [], wanted = new Set(), pulled = [];
    page.on('pageerror', e => errors.push(e.message));
    page.on('console', m => {
      if ((m.type() === 'error' && !m.text().startsWith('Failed to load resource')) || /^\[games\]/.test(m.text())) errors.push(m.text().slice(0, 260));
    });
    page.on('request', r => { if (r.url().startsWith(host + '/games/')) pulled.push(r.url().slice(host.length + 1)); });
    const visit = async (id, reload = false, offline = false) => {
      const g = games.get(id);
      assert.ok(g, id);
      if (reload) {
        wanted.clear();
        await page.goto(url + '?only=' + id);
      } else await page.evaluate(id => __gs.only(id, true, true), id);
      for (const group of groups(g)) for (const name of split ? [group] : groupNames) wanted.add(name);
      await page.waitForFunction(id => window.__gs?.active?.def?.id === id, id, { timeout: 90000 });
      const play = await page.locator('#feed .slide .overlay button.play:visible').evaluate(el => {
        const r = el.getBoundingClientRect();
        return [r.x + r.width / 2, r.y + r.height / 2];
      });
      await page.touchscreen.tap(...play);
      await page.waitForFunction(() => __gs.active?.failed || __gs.playTraces().at(-1)?.timing.draw != null, null, { timeout: 180000 });
      const rect = await page.evaluate(() => {
        const a = __gs.active;
        if (a.failed) throw Error('card failed ' + a.def.id);
        const r = a.canvas.getBoundingClientRect();
        return { x: r.left, y: r.top, w: r.width, h: r.height };
      });
      // Several Board games accept touches only near a legal move. Try the
      // lower baseline, then controls on either side, until the game takes one.
      for (const [x, y] of [[.5, .5], [.5, .68], [.5, .61], [.5, .74], [.18, .84], [.84, .84], [.5, .56]]) {
        await page.touchscreen.tap(rect.x + x * rect.w, rect.y + y * rect.h);
        if (await page.evaluate(() => __gs.playTraces().at(-1).timing.input != null)) break;
      }
      assert.ok(await page.evaluate(() => __gs.playTraces().at(-1).timing.input != null), id + ' accepted a touch');
      await page.waitForFunction(() => __gs.playTraces().at(-1)?.timing.afterInput != null, null, { timeout: 20000 });
      const result = await page.evaluate(async ({ needs, groups }) => {
        const m = await __gs.gs(), a = __gs.active, t = __gs.playTraces().at(-1).timing;
        const loaded = [...new Set(Object.keys(groups).filter(p => m.partsReady([p])).map(p => groups[p]))].sort();
        const js = performance.getEntriesByType('resource').filter(e => e.name.endsWith('.js') && e.name.startsWith(location.origin + '/'));
        return {
          id: a.def.id, ready: m.partsReady(needs) && m.offers(needs), loaded, cached: !!t.cache, device: __gs.gpuMade(),
          bytes: js.reduce((sum, e) => sum + e.decodedBodySize, 0), kitsMs: t.promoted == null ? null : Math.round(t.kits - t.promoted),
          playMs: Math.round(t.ready - t.play), inputMs: Math.round(t.afterInput - t.input),
        };
      }, { needs: parts(g), groups: PARTS_3D });
      assert.equal(result.id, id);
      assert.equal(result.ready, true, id);
      assert.deepEqual(result.loaded, [...wanted].sort(), id + ' loaded groups');
      if (offline) assert.equal(result.cached, true, id + ' must use its saved file');
      if (!gpu) assert.equal(result.device, false);
      if (gpu && parts(g).some(path => /^(hd|toon|tabletop|ar)(\.|$)/.test(path))) assert.equal(result.device, true, id + ' expected WebGPU');
      if (clouds && !repeat) {
        await page.waitForFunction(() => !!window.__hdView?._sky?.gpu?.clouds);
        console.log('Cloud comparison', JSON.stringify(await page.evaluate(compareCloudScene)));
      }
      assert.deepEqual(errors, [], id);
      console.log(split ? 'split' : 'combined', offline ? 'offline' : reload ? 'cold' : 'same page', JSON.stringify(result));
    };
    for (const [i, id] of ids.entries()) await visit(id, i === 0);
    assert.deepEqual([...new Set(pulled)].sort(), [...new Set(ids.map(id => games.get(id).file))].sort(), 'only selected games download');
    if (repeat) {
      await page.waitForFunction(n => __gs.remote.cacheInfo().games >= n, new Set(ids).size);
      pulled.length = 0;
      // Only the games host is unavailable. The app itself is local, as on the phone.
      await page.route(host + '/**', r => r.abort('internetdisconnected'));
      await visit('carrom', true, true);
      assert.deepEqual(pulled, []);
    }
  } finally { await browser.close(); }
}

const files = new Map();
const server = createServer((req, res) => {
  const file = files.get(req.url);
  res.writeHead(file ? 200 : 404, { 'Access-Control-Allow-Origin': '*', 'Content-Type': req.url.endsWith('.json') ? 'application/json' : 'text/javascript' });
  res.end(file);
});
try {
  node(['scripts/build-games.mjs', catalogue]);
  const manifest = readJSON(join(catalogue, 'manifest.json'));
  const games = new Map(manifest.games.map(g => [g.id, g]));
  for (const file of ['manifest.json', ...manifest.games.map(g => g.file)]) files.set('/' + file, readFileSync(join(catalogue, file)));
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const host = 'http://127.0.0.1:' + server.address().port;
  const combined = build(host, false), split = build(host, true);
  const sizes = { combined: combined.more('3d'), light: split.more('light'), view: split.more('view'), worldView: split.more('world', 'view'), all: split.more(...groupNames), entryDelta: split.entry - combined.entry };
  console.log('Extra JS from static imports (bytes)', sizes);
  assert.ok(sizes.light < sizes.combined * .5 && sizes.view < sizes.combined * .5);
  assert.ok(sizes.all < sizes.combined * 1.02 && sizes.entryDelta < 4096);

  const ids = clouds ? ['chalk-ridge', 'solis-bay'] : all ? manifest.games.filter(g => groups(g).size).map(g => g.id) : args.filter(a => !a.startsWith('--'));
  const failed = [];
  for (const built of [combined, split]) {
    const { server: app, url } = await preview({ configFile: false, build: { outDir: built.app }, preview: { host: '127.0.0.1' } });
    try {
      await exercise(url, host, games, ['stack', 'bumper-bowl', 'carrom', 'neon-drift', 'bumper-bowl', 'stack'], built === split, true);
      if (built === split) for (const id of ids) {
        try { await exercise(url, host, games, [id], true, false); }
        catch (e) { failed.push(id); console.error('FAILED', id, e); }
      }
    } finally { await app.close(); }
  }
  assert.deepEqual(failed, [], 'cold loads failed');
} finally {
  server.close();
  rmSync(work, { recursive: true, force: true });
}

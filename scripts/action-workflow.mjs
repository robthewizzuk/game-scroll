// node scripts/action-workflow.mjs [--pairs=3] [--current-only] [--webkit]
// Apply the same W → I edit to two versions of the same game under the current
// Vite maker workflow. All file writes and Vite caches live in a disposable project.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, sep } from 'node:path';
import { isWebKit, launch } from './lib/check-browser.cjs';
import { dev } from './lib/serve.cjs';
import makeConfig from '../vite.config.js';

const root = resolve(import.meta.dirname, '..');
const pairs = Number(process.argv.find(a => a.startsWith('--pairs='))?.slice(8) ?? 3);
assert.ok(Number.isSafeInteger(pairs) && pairs > 0, 'Use a positive number of pairs');
const digest = src => createHash('sha256').update(src).digest('hex');
const relative = 'src/games/bunker-breakout.js', real = join(root, relative);
const current = readFileSync(real, 'utf8');
const variants = { actions: { src: current, match: "up: ['w', 'ArrowUp']" } };
if (!process.argv.includes('--current-only')) {
  // Pinned to local main at review time (41792ef1). Never execute an arbitrary file supplied via CLI.
  const blob = 'fff18d7e301b2269862128998444144e55d34285';
  const src = execFileSync('git', ['cat-file', 'blob', blob], { cwd: root, encoding: 'utf8' });
  variants.main = { src, match: "keys.has('ArrowUp') || keys.has('w')" };
}
const edit = ({ src, match }, mistake = false) => {
  assert.equal(src.split(match).length, 2, 'expect exactly one forward binding');
  const replacement = mistake ? match.replace('ArrowUp', 'i') : match.replace("'w'", "'i'");
  const target = src.replace(match, replacement);
  const before = src.split('\n'), after = target.split('\n');
  assert.equal(before.filter((s, i) => s !== after[i]).length, 1);
  return target;
};
const folder = realpathSync(mkdtempSync(join(tmpdir(), 'gs-remap-')));
const file = join(folder, relative), cwd = process.cwd();
const trace = (...v) => { if (process.env.TRACE) console.log(...v); };
let browser, server;
try {
  const games = join(root, 'src/games');
  cpSync(join(root, 'src'), join(folder, 'src'), { recursive: true, filter: path => !path.startsWith(games + sep) || path === real });
  for (const name of ['package.json', 'index.html', 'public']) cpSync(join(root, name), join(folder, name), { recursive: true });
  symlinkSync(join(root, 'node_modules'), join(folder, 'node_modules'), 'junction');
  process.chdir(folder);
  process.env.VITE_GAMES_URL = process.env.VITE_HEARTS_URL = process.env.VITE_CATALOGUE_KEY = '';
  const config = makeConfig({ mode: 'bundled', command: 'serve' });
  const instance = await dev({ ...config, root: folder, configFile: false, mode: 'bundled',
    cacheDir: join(folder, 'vite-cache'), optimizeDeps: { entries: ['index.html'] }, server: {
      host: '127.0.0.1', port: 0, fs: { allow: [folder, join(root, 'node_modules')] },
    } });
  server = instance.server;
  browser = await launch(['--enable-unsafe-swiftshader']);
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true, serviceWorkers: 'block' });
  const errors = [];
  await page.route('**/*', r => r.request().url().startsWith(instance.url) ? r.continue() : r.abort());
  page.on('pageerror', e => { errors.push(e.message); trace('ERROR', e.message); });
  page.on('console', m => { if (m.type() === 'error') { trace(m.text()); if (m.text().includes('[hot]')) errors.push(m.text()); } });
  page.setDefaultTimeout(60000);
  trace('opening');
  await page.goto(instance.url + '?only=bunker-breakout');
  await page.waitForFunction(() => window.__gs);
  await page.evaluate(() => __gs.only('bunker-breakout', true));
  await page.waitForFunction(() => !__gs.active.loading && __gs.active.game?.dbg?.pl);
  await page.evaluate(() => {
    window.card = __gs.active;
    // Keep the same input projection while limiting software-rendering cost.
    if (window.__hd) Object.assign(__hd, { scale: .45, upscale: false });
    __gs.start();
  });
  await page.waitForFunction(() => card.input.live());
  trace('live');
  const swap = async text => {
    writeFileSync(file, text);
    await page.waitForFunction(hash => __gs.active === card && __gs.gameVersion(card.def) === hash &&
      card.input.live() && card.game.dbg?.pl, digest(text), { polling: 10, timeout: 20000 });
    assert.equal(readFileSync(file, 'utf8'), text);
    assert.deepEqual(errors, []);
  };
  // Exercise the real key listeners and compare displacement along the player's
  // heading over one fixed-length update. No human typing time included.
  const verify = async (mapped, hasActions) => {
    const result = await page.evaluate(() => {
      const { game, input } = card, pl = game.dbg.pl;
      const step = () => {
        const { x, z, a } = pl;
        game.update(1 / 60);
        const distance = Math.hypot(pl.x - x, pl.z - z);
        const forward = (x - pl.x) * Math.sin(a) + (z - pl.z) * Math.cos(a);
        if (a !== pl.a || Math.abs(distance - forward) > 1e-6) throw Error('unexpected turn or direction');
        return distance > .01;
      };
      const sample = key => {
        dispatchEvent(new KeyboardEvent('keydown', { key }));
        const moves = step();
        dispatchEvent(new KeyboardEvent('keyup', { key }));
        if (step() || input.keys.size) throw Error('stuck after ' + key);
        return moves;
      };
      return [sample('w'), sample('i'), sample('ArrowUp'), !!game.actions];
    });
    assert.deepEqual(result, [!mapped, mapped, true, hasActions], 'W / I / ArrowUp / actions');
  };
  const samples = Object.fromEntries(Object.keys(variants).map(method => [method, []]));
  for (let pair = -1; pair < pairs; pair++) {
    const order = Object.keys(variants);
    for (const method of pair % 2 ? order : order.reverse()) {
      const variant = variants[method], hasActions = method === 'actions';
      if (readFileSync(file, 'utf8') !== variant.src) await swap(variant.src);
      await verify(false, hasActions);
      const start = performance.now();
      await swap(edit(variant));
      const live = performance.now();
      await verify(true, hasActions);
      const done = performance.now();
      trace(pair, method, Math.round(live - start), Math.round(done - start));
      if (pair >= 0) samples[method].push({ reloadMs: live - start, checkedMs: done - start });
    }
  }
  for (const [method, values] of Object.entries(samples)) {
    const summary = { browser: browser.version(), method, pairs, changedLines: 1 };
    for (const field of ['reloadMs', 'checkedMs']) {
      const sorted = values.map(v => v[field]).sort((a, b) => a - b);
      const median = (sorted[Math.floor((pairs - 1) / 2)] + sorted[Math.floor(pairs / 2)]) / 2;
      summary[field] = { median: +median.toFixed(1), min: +sorted[0].toFixed(1), max: +sorted.at(-1).toFixed(1) };
    }
    console.log(JSON.stringify(summary));
  }
  for (const [method, variant] of Object.entries(variants)) {
    await swap(edit(variant, true));
    await assert.rejects(verify(true, method === 'actions'), /W \/ I \/ ArrowUp/);
  }
  const fallback = edit(variants.actions).replace('const { ActionMap = null } = gs.controls;', 'const ActionMap = null;');
  await swap(fallback); await verify(true, false);
  // Letter bindings are case insensitive on both paths.
  await swap(fallback.replace("up: ['i'", "up: ['I'")); await verify(true, false);
  await swap(current);
  // Repeating a physical key through the save used to re-arm movement in
  // the replacement game. Keep the old map to detect any committed release.
  await page.addStyleTag({ content: '.lil-gui { display:none !important }' });
  const point = await page.evaluate(() => {
    const r = card.canvas.getBoundingClientRect();
    window.old = card.game.actions;
    return { x: r.left + r.width * .75, y: r.top + r.height * .6 };
  });
  const cdp = isWebKit ? null : await page.context().newCDPSession(page);
  if (cdp) await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [point] });
  else { await page.mouse.move(point.x, point.y); await page.mouse.down(); }
  await page.keyboard.down('w');
  await page.keyboard.down('i');
  assert.ok(await page.evaluate(() => old.held('walk') && old.held('look') && card.input.pointers.size === 1));
  await swap(edit(variants.actions));
  await page.keyboard.down('i'); // OS key repeat
  assert.deepEqual(await page.evaluate(() => [
    old.held('walk'), old.held('look'), old.released('walk'), old.released('look'),
    card.game.actions.held('walk'), card.input.keys.size, card.input.pointers.size,
  ]), [false, false, false, false, false, 0, 0]);
  if (cdp) await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  else await page.mouse.up();
  await page.keyboard.up('w');
  await page.keyboard.up('i');
  const start = await page.evaluate(() => card.game.inspect());
  await page.keyboard.down('i');
  await page.waitForFunction(start => {
    const p = card.game.inspect();
    return card.game.actions.held('walk') && Math.hypot(p.x - start.x, p.z - start.z) > .01;
  }, start);
  await page.keyboard.up('i');
  await verify(true, true);
  await swap(current); await verify(false, true);
  assert.deepEqual(errors, []);
  console.log('PASS mistaken key caught, legacy fallback, held key and pointer through hot swap, fresh press and undo');
} finally {
  await browser?.close();
  await server?.close();
  process.chdir(cwd);
  rmSync(folder, { recursive: true, force: true });
}

// node scripts/room-workflow.mjs [--pairs=8] [--older=/path/to/previous/echo-loop.js]
// Machine timings for the same two-character edit. A temporary one-game project
// runs the normal Vite watcher, game reload and local save middleware. No checkout writes.
import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, readFileSync, realpathSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve, sep } from 'node:path';
import { verifyIntro } from './lib/room-player.mjs';
import { writeKnobs } from './lib/knobs.mjs';
import { editRoom, readRoom, revision } from './lib/room-source.mjs';
import { dev } from './lib/serve.cjs';
import makeConfig from '../vite.config.js';

const { chromium } = createRequire(import.meta.url)('playwright');
const root = resolve(import.meta.dirname, '..');
const args = process.argv.slice(2);
const pairs = Number(args.find(a => a.startsWith('--pairs='))?.slice(8) ?? 8);
assert.ok(Number.isSafeInteger(pairs) && pairs > 0, 'Use a positive number of pairs');
const line = '#.P.....a.#', moved = '#P......a.#';
const template = ['###########', '#.........#', line, '#.........#', '#####A#####',
  '#.........#', '#....E....#', '#.........#', '###########'];
const body = ({ id, room, revision }, rows) => ({ id, room, revision, rows });

// An older unmarked game is read-only until a maker explicitly marks it.
// Parse optional older files as text only. Never run them or write them back.
for (const opt of args.filter(a => a.startsWith('--older='))) {
  const old = readFileSync(opt.slice(8), 'utf8');
  assert.throws(() => readRoom(old), /room marker/);
  const marked = old.replace(/(const ROOMS\s*=\s*\[\s*)(?=\[)/, '$1/* @gs-room echo-loop/intro */ ');
  const data = readRoom(marked);
  const result = editRoom(marked, body(data, data.rows.map(row => row.replace(line, moved))));
  assert.deepEqual(result.changed, [3]);
  assert.equal(editRoom(result.src, body(result.data, data.rows)).src, marked);
  console.log('Older game passed marker, edit and exact undo checks for ' + opt.slice(8));
}

const folder = realpathSync(mkdtempSync(join(tmpdir(), 'gs-room-flow-')));
const games = join(root, 'src/games'), script = 'src/games/echo-loop.js';
const real = join(root, script), file = join(folder, script), cwd = process.cwd();
let browser, server;
try {
  cpSync(join(root, 'src'), join(folder, 'src'), { recursive: true, filter: path => !path.startsWith(games + sep) || path === real });
  for (const name of ['package.json', 'index.html', 'public']) cpSync(join(root, name), join(folder, name), { recursive: true });
  symlinkSync(join(root, 'node_modules'), join(folder, 'node_modules'), 'junction');
  const read = () => readFileSync(file, 'utf8');
  const tuned = writeKnobs(read(), { 'Feel.speed': 52, 'Feel.loopSecs': 8 }).src;
  const baseline = editRoom(tuned, body(readRoom(tuned), template)).src;
  const original = baseline.replace(/(['"])#\.P\.{5}a\.#\1/, row => '/* 🍇 */ ' + row + ' /* spawn */');
  assert.ok(original.includes('/* 🍇 */'));
  const target = original.replace(line, moved);
  const before = original.split('\n'), after = target.split('\n');
  assert.equal(before.filter((s, i) => s !== after[i]).length, 1);
  writeFileSync(file, original);
  process.chdir(folder);
  process.env.VITE_GAMES_URL = process.env.VITE_HEARTS_URL = process.env.VITE_CATALOGUE_KEY = '';
  const config = makeConfig({ mode: 'bundled', command: 'serve' });
  const instance = await dev({ ...config, root: folder, configFile: false, mode: 'bundled',
    cacheDir: join(folder, 'vite-cache'), optimizeDeps: { entries: ['index.html'] }, server: {
      host: '127.0.0.1', port: 0, fs: { allow: [folder, join(root, 'node_modules')] },
    } });
  server = instance.server;
  const url = instance.url;
  browser = await chromium.launch();
  const errors = [];
  async function open(viewport, hasTouch = false) {
    const page = await browser.newPage({ viewport, hasTouch, serviceWorkers: 'block' });
    await page.route('**/*', r => r.request().url().startsWith(url) ? r.continue() : r.abort());
    page.on('pageerror', e => errors.push(e.message));
    page.on('console', m => { if (m.type() === 'error' && m.text().includes('[hot]')) errors.push(m.text()); });
    page.setDefaultTimeout(30000);
    await page.goto(url + '?only=echo-loop');
    await page.waitForFunction(() => window.__gs?.active?.game?.inspect);
    await page.evaluate(async () => {
      const { mountRoomEditor } = await import('/src/room-editor.js');
      window.card = __gs.active;
      const send = async body => {
        const r = await fetch('/__gs/room', { method: body ? 'POST' : 'GET',
          headers: { 'x-gs-editor': 'room', 'content-type': 'application/json' }, body: JSON.stringify(body) });
        const data = await r.json();
        if (!r.ok) throw Error(data.error);
        return data;
      };
      window.showRoomFixture = () => { window.editor = mountRoomEditor(send); };
      window.showRoomFixture();
    });
    await page.locator('dialog.gs-room .room-state').filter({ hasText: 'Up to date' }).waitFor();
    return page;
  }
  const page = await open({ width: 1200, height: 850 });
  const dialog = page.locator('dialog.gs-room'), state = dialog.locator('.room-state');
  const action = name => dialog.locator('[data-action="' + name + '"]');
  const wait = text => state.filter({ hasText: text }).waitFor();
  const ready = async text => {
    await page.waitForFunction(hash => window.__gs?.active === window.card && __gs.gameVersion(card.def) === hash,
      revision(text), { polling: 5, timeout: 6000 });
    assert.equal(read(), text, 'only the intended characters may change');
  };
  const swap = async text => { writeFileSync(file, text); await ready(text); };
  const edit = async (tool, tile, save) => page.evaluate(({ tool, tile, save }) => {
    // Keyboard-equivalent button activations avoid timing mouse motion and
    // automation waits between commands. Pointer coverage is in room-test.
    editor.querySelector('[data-tool="' + tool + '"]').click();
    editor.querySelectorAll('.room-grid button')[tile].click();
    if (save) editor.querySelector('[data-action=save]').click();
  }, { tool, tile, save });
  const saveUndo = async text => {
    await action('undo').click();
    await action('save').click();
    await wait('Saved to file');
    await ready(text);
  };

  // Start with the file and editor both open and the target row known.
  // Use a direct substring replacement to exclude search and typing time.
  const samples = { text: [], grid: [] };
  for (let pair = -1; pair < pairs; pair++) {
    for (const way of pair % 2 ? ['grid', 'text'] : ['text', 'grid']) {
      await ready(original);
      const start = performance.now();
      if (way === 'text') writeFileSync(file, original.replace(line, moved));
      else await edit('P', 23, true);
      await ready(target);
      const swapped = performance.now();
      await verifyIntro(page, true);
      const done = performance.now();
      if (pair >= 0) samples[way].push({ reloadMs: swapped - start, checkedMs: done - start });
      if (way === 'text') await swap(original);
      else {
        await wait('Saved to file');
        await saveUndo(original);
      }
    }
  }
  for (const [method, values] of Object.entries(samples)) {
    const summary = { method, pairs };
    for (const field of ['reloadMs', 'checkedMs']) {
      const sorted = values.map(v => v[field]).sort((a, b) => a - b);
      const median = (sorted[Math.floor((pairs - 1) / 2)] + sorted[Math.floor(pairs / 2)]) / 2;
      summary[field] = { median: +median.toFixed(1), min: +sorted[0].toFixed(1), max: +sorted.at(-1).toFixed(1) };
    }
    console.log(JSON.stringify(summary));
  }

  // Inject the same mistake once per path. Text can commit a bypass,
  // while the editor checks it before allowing a write.
  const bypass = original.replace('#####A#####', '####.A#####');
  await swap(bypass);
  await assert.rejects(verifyIntro(page, true), /bypasses/);
  await swap(original);
  await edit('.', 48);
  assert.match(await dialog.locator('.room-check').textContent(), /bypasses/);
  assert.ok(await action('save').isDisabled());
  assert.equal(read(), original);
  await action('undo').click();

  // A comment saved by someone else reloads the game but leaves our draft
  // on screen. Reapply the edit and undo without losing their comment.
  const theirs = original + '\n// Another maker\n';
  await edit('P', 23);
  await swap(theirs);
  await action('save').click(); await wait('changed on disk');
  assert.equal(read(), theirs);
  assert.equal(await dialog.locator('.room-grid button').nth(23).getAttribute('data-mark'), 'P');
  await action('reload').click(); await wait('Up to date');
  assert.ok(await action('undo').isDisabled());
  await edit('P', 23, true); await wait('Saved to file');
  await ready(theirs.replace(line, moved));
  await saveUndo(theirs);

  // Repeat the documented steps with touch from an independent profile.
  // Both live cards must pick up the same edit and its exact inverse.
  const other = await open({ width: 390, height: 844 }, true);
  const panel = other.locator('dialog.gs-room');
  const saveOther = async text => {
    await panel.locator('[data-action=save]').tap();
    await panel.locator('.room-state').filter({ hasText: 'Saved to file' }).waitFor();
    await ready(text);
    await other.waitForFunction(hash => __gs.active === window.card && __gs.gameVersion(card.def) === hash, revision(text));
  };
  await panel.locator('[data-tool=P]').tap();
  await panel.locator('.room-grid button').nth(23).tap();
  await saveOther(theirs.replace(line, moved));
  await verifyIntro(other, true);
  await panel.locator('[data-action=close]').tap();
  await panel.waitFor({ state: 'detached' });
  // PRESS START pulses continuously. Tap its centre after a hit test.
  const { x, y } = await other.locator('.overlay button.play').first().evaluate(button => {
    const r = button.getBoundingClientRect(), x = r.x + r.width / 2, y = r.y + r.height / 2;
    if (!button.contains(document.elementFromPoint(x, y))) throw Error('Play button covered');
    return { x, y };
  });
  await other.touchscreen.tap(x, y);
  await other.waitForFunction(() => __gs.active.state === 'playing');
  await other.evaluate(() => window.showRoomFixture());
  await panel.locator('.room-state').filter({ hasText: 'Up to date' }).waitFor();
  await panel.locator('[data-action=undo]').tap();
  await saveOther(theirs);
  await other.context().close();

  // Two concurrent editors start on the same revision. Only one can win.
  await action('close').click(); await dialog.waitFor({ state: 'detached' });
  const head = readRoom(theirs);
  const post = rows => fetch(url + '__gs/room', { method: 'POST',
    headers: { origin: new URL(url).origin, 'x-gs-editor': 'room', 'content-type': 'application/json' },
    body: JSON.stringify(body(head, rows)) });
  const stat = statSync(file);
  for (let i = 0; i < 3; i++) assert.deepEqual((await (await post(head.rows)).json()).changed, []);
  assert.equal(statSync(file).ino, stat.ino);
  assert.equal(statSync(file).mtimeMs, stat.mtimeMs);
  const changes = [moved, '#..P....a.#'];
  const writes = await Promise.all(changes.map(s => post(head.rows.map(r => r.replace(line, s)))));
  assert.deepEqual(writes.map(r => r.status).sort(), [200, 409]);
  await ready(theirs.replace(line, changes[writes.findIndex(r => r.ok)]));
  await page.evaluate(() => window.showRoomFixture()); await wait('Up to date');
  assert.ok(await action('undo').isDisabled() && await action('redo').isDisabled());
  assert.deepEqual(errors, []);
  console.log('One changed line, exact undo with comments, 3 unchanged saves, 1 injected bypass per method, conflict recovery, second touch profile and simultaneous writers passed.');
} finally {
  await browser?.close();
  await server?.close();
  process.chdir(cwd);
  rmSync(folder, { recursive: true, force: true });
}

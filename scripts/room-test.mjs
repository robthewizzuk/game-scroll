// NODE_PATH=/path/to/playwright/node_modules node scripts/room-test.mjs [--shots /tmp/rooms]
// The actual Vite config is disabled. The only write handler points at a throwaway project.
// Run the edited copy through the real game, normal play, daily mode and the replay verifier.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { roomMiddleware } from './lib/room-server.mjs';
import { verifyIntro } from './lib/room-player.mjs';
import { editRoom, readRoom } from './lib/room-source.mjs';
import { writeKnobs } from './lib/knobs.mjs';
import { dev } from './lib/serve.cjs';

const { chromium } = createRequire(import.meta.url)('playwright');
const root = resolve(import.meta.dirname, '..'), game = join(root, 'src/games/echo-loop.js');
const folder = realpathSync(mkdtempSync(join(tmpdir(), 'gs-room-test-')));
const file = join(folder, 'src/games/echo-loop.js'), args = process.argv.slice(2);
const shots = args.includes('--shots') && args[args.indexOf('--shots') + 1];
let browser, server;

try {
  mkdirSync(join(folder, 'src/games'), { recursive: true });
  const tuned = writeKnobs(readFileSync(game, 'utf8'), { 'Feel.speed': 52, 'Feel.loopSecs': 8 }).src;
  const { id, room, revision } = readRoom(tuned);
  const rows = ['###########', '#.........#', '#.P.....a.#', '#.........#', '#####A#####', '#.........#', '#....E....#', '#.........#', '###########'];
  const src = editRoom(tuned, { id, room, revision, rows }).src;
  writeFileSync(file, src);
  const instance = await dev({
    root, configFile: false, mode: 'bundled', cacheDir: join(folder, 'vite'), optimizeDeps: { entries: [] },
    server: { host: '127.0.0.1', watch: null, hmr: false },
    plugins: [{
      name: 'room-test',
      enforce: 'pre',
      load(key) { if (key.startsWith(game + '?fixture')) return readFileSync(file, 'utf8'); },
      configureServer(s) {
        s.middlewares.use('/__gs/room', roomMiddleware(folder));
        s.middlewares.use('/room-test', (_req, res) => {
          res.setHeader('content-type', 'text/html');
          res.end(`<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1">
            <script type="module">
              import { ownedBy } from '/src/kit/cleanup.js';
              import { show, tweak } from '/src/kit/tweak.js';
              const card = { def: { id: 'echo-loop', title: 'Echo Loop' } };
              ownedBy(card, () => tweak('Feel', { speed: 52 }));
              show(card);
              window.fixture = async () => {
                const { mountRoomEditor } = await import('/src/room-editor.js');
                mountRoomEditor(async body => {
                  const r = await fetch('/__gs/room', { method: body ? 'POST' : 'GET', headers: { 'x-gs-editor': 'room', 'content-type': 'application/json' }, body: JSON.stringify(body) });
                  const data = await r.json();
                  if (!r.ok) throw Error(data.error);
                  return data;
                });
              };
            </script>`);
        });
      },
    }],
  });
  server = instance.server;
  const url = instance.url;
  browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1152, height: 820 }, hasTouch: true });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.setDefaultTimeout(10000);
  await page.goto(url + 'room-test');
  await page.getByText('Edit room', { exact: true }).click();
  const dialog = page.locator('dialog.gs-room'), state = dialog.locator('.room-state');
  const act = name => dialog.locator('[data-action="' + name + '"]');
  const tool = name => dialog.locator('[data-tool="' + name + '"]');
  const tile = (x, y) => dialog.locator('.room-grid button').nth(y * 11 + x);
  const wait = text => state.filter({ hasText: text }).waitFor();
  await wait('Up to date');
  await tile(1, 1).click();
  await act('save').click();
  await wait('Automated browsers cannot save');
  assert.equal(readFileSync(file, 'utf8'), src);
  await act('close').click();
  await dialog.waitFor({ state: 'detached' });

  await page.evaluate(() => window.fixture());
  await wait('Up to date');
  if (shots) {
    mkdirSync(shots, { recursive: true });
    await page.screenshot({ path: join(shots, 'desktop.png') });
  }
  await act('play').click();
  await page.waitForFunction(() => document.querySelector('.room-line input').valueAsNumber > .05);
  await act('play').click();
  await dialog.locator('input').press('End');
  assert.equal(await dialog.locator('[data-route=gate]').textContent(), 'Door open');
  await tile(1, 1).focus();
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Space');
  assert.equal(await tile(2, 1).getAttribute('data-mark'), '#');
  await page.keyboard.press('Control+z');
  assert.equal(await tile(2, 1).getAttribute('data-mark'), '.');
  await tool('path').click();
  const a = await tile(2, 4).boundingBox(), b = await tile(6, 4).boundingBox();
  await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2);
  await page.mouse.down();
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 12 });
  await page.mouse.up();
  assert.match(await dialog.locator('.room-check').textContent(), /bypasses/);
  assert.ok(await act('save').isDisabled());
  await act('undo').click();
  await act('redo').click();
  assert.ok(await act('save').isDisabled());
  await act('undo').click();
  await tool('P').tap(); await tile(1, 2).tap();
  await tool('a').click(); await tile(7, 2).click();
  await tool('A').click(); await tile(6, 4).click();
  await tool('#').click(); await tile(5, 4).click();
  await tool('E').click(); await tile(6, 6).click();
  await page.setViewportSize({ width: 390, height: 844 });
  assert.ok(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth && el.getBoundingClientRect().width <= innerWidth));
  if (shots) await page.screenshot({ path: join(shots, 'mobile.png') });
  await act('save').click();
  await wait('Saved to file');
  const saved = readFileSync(file, 'utf8'), data = readRoom(saved);
  assert.equal(data.rows[2], '#P.....a..#');
  assert.equal(data.rows[4], '######A####');
  assert.equal(data.rows[6], '#.....E...#');
  assert.ok(await act('save').isDisabled());
  // A discarded draft stays discarded. A maker can still undo the last
  // saved edit after closing the editor to play the room.
  await tool('#').click(); await tile(2, 1).click();
  await act('close').click(); await dialog.waitFor({ state: 'detached' });
  await page.evaluate(() => window.fixture()); await wait('Up to date');
  assert.equal(await tile(2, 1).getAttribute('data-mark'), '.');
  await act('undo').click(); await act('save').click(); await wait('Saved to file');
  assert.equal(readFileSync(file, 'utf8'), saved.replace('#.....E...#', '#....E....#'));
  await act('redo').click(); await act('save').click(); await wait('Saved to file');
  assert.equal(readFileSync(file, 'utf8'), saved);

  const post = (body, origin = new URL(url).origin, path = '') => fetch(url + '__gs/room' + path, {
    method: 'POST', headers: { 'content-type': 'application/json', 'x-gs-editor': 'room', origin }, body: JSON.stringify(body),
  });
  const request = { id, room, revision: data.revision, rows: data.rows };
  const before = statSync(file);
  for (let i = 0; i < 3; i++) assert.deepEqual((await (await post(request)).json()).changed, []);
  assert.equal(statSync(file).ino, before.ino); assert.equal(statSync(file).mtimeMs, before.mtimeMs);
  assert.equal((await post(request, 'https://example.org')).status, 403);
  assert.equal((await post(request, undefined, '?file=other.js')).status, 404);
  assert.equal((await post({ ...request, id: '../other' })).status, 400);
  assert.equal((await post({ ...request, rows: ['x'.repeat(5000)] })).status, 413);
  await tool('.').click(); await tile(3, 4).click(); await act('undo').click();
  await tool('#').click(); await tile(2, 1).click();
  writeFileSync(file, saved + '\n// Separate edit\n');
  await act('save').click(); await wait('changed on disk');
  assert.equal(readFileSync(file, 'utf8'), saved + '\n// Separate edit\n');
  assert.equal(await tile(2, 1).getAttribute('data-mark'), '#');
  await act('reload').click(); await wait('Up to date');
  assert.equal(await tile(2, 1).getAttribute('data-mark'), '.');
  assert.ok(await act('undo').isDisabled() && await act('redo').isDisabled());
  await act('close').click();

  await verifyIntro(page);
  assert.deepEqual(errors, []);
  console.log('Room editor desktop, phone layout, Vite file writes, conflict, normal play, daily route and replay passed');
} finally {
  await browser?.close();
  await server?.close();
  rmSync(folder, { recursive: true, force: true });
}

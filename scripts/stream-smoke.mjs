// Plays every game (or the ids given) the way the store apps run them: streamed from a games host and
// run by src/remote.js (strict mode, with the names in SHADOWED hidden), not built into the app as in
// scripts/smoke.cjs. Fails if any game won't load or throws.  Usage: node scripts/stream-smoke.mjs [id ...] [--jobs n]
import { execFileSync } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdtempSync, readFileSync, existsSync, statSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, sep } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { launchChromium, devices } = require('./lib/check-browser.cjs');
const { jobs, pool } = require('./lib/pool.cjs');
const argv = process.argv.slice(2), n = jobs(argv);
const ROOT = resolve(import.meta.dirname, '..'), tmp = mkdtempSync(join(tmpdir(), 'gs-stream-'));
const GAMES = join(tmp, 'games-host'), APP = join(tmp, 'app');
process.once('exit', () => rmSync(tmp, { recursive: true, force: true }));

const inside = (root, url) => {
  const f = resolve(root, '.' + decodeURIComponent(url.split('?')[0]));
  return f.startsWith(root + sep) && existsSync(f) && statSync(f).isFile() ? f : null;
};
const TYPES = { js: 'text/javascript', css: 'text/css', html: 'text/html', json: 'application/json', svg: 'image/svg+xml', woff2: 'font/woff2', woff: 'font/woff', png: 'image/png', wasm: 'application/wasm' };
const serve = (root, port, cors) => createServer((req, res) => {
  const f = inside(root, req.url === '/' ? '/index.html' : req.url);
  res.writeHead(f ? 200 : 404, { ...(cors ? { 'Access-Control-Allow-Origin': '*' } : {}), 'Content-Type': (f && TYPES[f.split('.').pop()]) || 'application/octet-stream' });
  res.end(f ? readFileSync(f) : '');
}).listen(port, '127.0.0.1');
// on ports the system picks (free ones), so two runs side by side, in other worktrees too, don't load each
// other's games: the app is built knowing where its games host is
const host = serve(GAMES, 0, true), app = serve(APP, 0, false);
await Promise.all([host, app].map(s => new Promise(r => s.listening ? r() : s.once('listening', r))));
const HOST = 'http://127.0.0.1:' + host.address().port, APP_URL = 'http://127.0.0.1:' + app.address().port + '/';
execFileSync('node', ['scripts/build-games.mjs', GAMES], { cwd: ROOT, stdio: 'inherit' });
// Derive the coverage from the writer. If the reader hides a game for a
// missing capability, using its list would quietly remove the failing case.
const expected = new Map(JSON.parse(readFileSync(join(GAMES, 'manifest.json'), 'utf8')).games.map(g => [g.id, g]));
const ids = argv.length ? argv : [...expected.keys()];
if (!ids.length) throw Error('No games published in manifest');
execFileSync('npx', ['vite', 'build', '--outDir', APP, '--emptyOutDir', '--logLevel', 'error'], { cwd: ROOT, stdio: 'inherit',
  env: { ...process.env, VITE_GAMES_URL: HOST, VITE_CATALOGUE_KEY: '', VITE_HEARTS_URL: '' } });

// one browser per worker (each with its own GPU process)
const open = async () => {
  const b = await launchChromium(['--use-gl=swiftshader', '--enable-unsafe-swiftshader']);
  const p = await (await b.newContext({ ...devices['iPhone 13'], deviceScaleFactor: 1 })).newPage();
  const w = { b, p, errs: [] };
  p.on('pageerror', e => w.errs.push(e.message));
  p.on('console', m => { if (m.type() === 'error' && !/^Failed to load resource/.test(m.text())) w.errs.push(m.text()); if (m.type() === 'warning' && /^\[games\]/.test(m.text())) w.errs.push(m.text()); });
  await p.goto(APP_URL);
  await p.waitForFunction(() => window.__gs && (__gs.GAMES.length || document.querySelector('.feed-msg.offline')), null, { timeout: 60000 });
  return w;
};
let failed = 0;
// (measured 2026-11: the biggest 3D game loads in 33 s alone on a 4-core test machine and in 93 s with four browsers
// loading at once, and GitHub's machines are slower still; a game that never loads still fails, 90 s later than before)
const LOAD_MS = 180000;
await pool(ids, n, open, async (w, id) => {
  const { p, errs } = w;
  try {
  const game = expected.get(id);
  if (!game) throw Error('missing from manifest');
  if (!await p.evaluate(id => __gs.remote.listed(id), id)) throw Error('reader skipped the published game');
  if (!await p.evaluate(id => __gs.remote.load(id).then(d => !!d), id)) throw Error('game failed to load');
  await p.evaluate(id => __gs.only(id), id);
  // (a game that builds a lot the first time it loads, such as sculpted people, takes a few seconds alone and
  // far longer when several browsers share a test machine's few cores: it gets the time the other tests give)
  await p.waitForFunction(id => __gs.active?.def.id === id && !__gs.active.loading, id, { timeout: LOAD_MS });
  if (!await p.evaluate(({ id, hash, source }) => __gs.remote.version(id) === hash && __gs.gameVersion(__gs.active.def) === source,
    { id, hash: game.hash, source: game.sourceHash })) throw Error('wrong game version on the active card');
  const r = await p.evaluate(() => { const c = __gs.active.canvas.getBoundingClientRect(); return { x: c.x, y: c.y, w: c.width, h: c.height }; });
  const t0 = Date.now();
  let started = false;
  while (Date.now() - t0 < 1500) {
    const playing = await p.evaluate(id => {
      const s = __gs.active;
      if (s?.def.id !== id || s.failed) throw Error('lost the active card');
      if (s.state !== 'playing') __gs.start();
      return s.state === 'playing';
    }, id);
    if (playing) started = true;
    await p.mouse.move(r.x + Math.random() * r.w, r.y + Math.random() * r.h); await p.mouse.down();
    await p.mouse.move(r.x + Math.random() * r.w, r.y + Math.random() * r.h, { steps: 3 });
    await p.waitForTimeout(Math.random() * 120); await p.mouse.up();
  }
  if (!started) throw Error('never reached play');
  } catch (e) { errs.push(String(e.message).split('\n')[0]); }
  if (errs.length) failed++;
  console.log(`${errs.length ? 'FAIL' : 'PASS'} ${id}${errs.length ? '\n   ' + errs.join('\n   ') : ''}`);
  w.errs = [];
}, w => w.b.close());
host.close(); app.close();
console.log(`${ids.length - failed}/${ids.length} games ran streamed`);
process.exit(failed ? 1 : 0);

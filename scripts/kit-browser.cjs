// Checks the game kits that need a real browser (WebGL, audio, wasm): npm run kit-browser.
// Needs the face, hand and sound recognition files (npm run ml): it fetches them first when they are missing.
const { chromium } = require('playwright');
const { existsSync, statSync, mkdtempSync, rmSync } = require('node:fs'), { join } = require('node:path'), { execFileSync } = require('node:child_process');
(async () => {
  const { ML_VERSION, ML_FILES } = await import('../src/kit/vision-files.js'), dir = join(__dirname, '..', 'ml-cache', ML_VERSION);
  if (ML_FILES.some(f => !existsSync(join(dir, f.name)) || statSync(join(dir, f.name)).size < 1000)) {
    console.log("the models' files are missing: fetching them (npm run ml)");
    try { execFileSync(process.execPath, [join(__dirname, 'fetch-ml.mjs')], { stdio: 'inherit' }); }
    catch (e) { console.log("couldn't fetch them, so the model checks are left out: " + e.message); }
  }
  const vite = await import('vite');
  // A second Vite process (watch, Studio or a parallel renderer) can otherwise
  // replace a chunk in the middle of these tests' first dynamic imports.
  const cacheDir = mkdtempSync(join(__dirname, '..', 'node_modules', '.vite-kit-'));
  process.on('exit', () => rmSync(cacheDir, { recursive: true, force: true }));
  const server = await vite.createServer({ cacheDir, server: { port: 0, hmr: false, watch: null }, mode: 'bundled', logLevel: 'error' }); await server.listen();
  // The macOS headless SwiftShader adapter accepts the device request but
  // returns an invalid canvas texture even on a bare clear. Exercise Metal.
  const native = process.env.CHANNEL || process.platform === 'darwin';
  const gpu = native ? ['--enable-gpu'] : ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--enable-unsafe-webgpu'];
  const b = await chromium.launch({ channel: process.env.CHANNEL, args: ['--autoplay-policy=no-user-gesture-required', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', ...gpu] });
  const p = await b.newPage(); const errs = [];
  p.on('pageerror', e => errs.push(e.message)); p.on('console', m => { if (m.type() === 'error') errs.push(m.text() + ' ' + m.location().url); });
  await p.goto('http://localhost:' + server.httpServer.address().port + '/scripts/kit-browser/' + (process.env.KIT_QUERY || ''));
  await p.waitForFunction(() => window.result, null, { timeout: 400000 }).catch(() => {});
  const r = await p.evaluate(() => window.result || ['FAIL no result']);
  console.log(r.join('\n')); if (errs.length) console.log('page errors:\n  ' + errs.join('\n  '));
  await b.close(); await server.close();
  process.exit(r.some(l => l.startsWith('FAIL')) ? 1 : 0);
})();

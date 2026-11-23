// Draws the photoreal test scenes (scripts/photoreal/index.html) with the engine's best settings and saves each as a PNG,
// to lay beside real photos and judge the gaps by eye.
//   node scripts/photoreal.cjs <dir> [pick=room,still,street,cars] [w=960] [h=720] [tier=3] [t=4] [frames=24] [taa] [--webgpu]
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path');
(async () => {
  const argv = process.argv.slice(2), gpu = argv.includes('--webgpu'), [dir, ...q] = argv.filter(a => !a.startsWith('--'));
  if (!dir) { console.log('usage: photoreal.cjs <dir> [pick=room,still,street,cars] [w=960] [h=720] [tier=3] [--webgpu]'); process.exit(2); }
  const vite = await import('vite'), port = +(process.env.PORT || 4191);
  const server = await vite.createServer({ server: { port, hmr: false, watch: null }, mode: 'bundled', logLevel: 'error' }); await server.listen();
  const icd = path.join(path.dirname(chromium.executablePath()), 'vk_swiftshader_icd.json');
  const b = await chromium.launch(gpu
    ? { args: ['--enable-unsafe-webgpu', '--use-webgpu-adapter=swiftshader', '--use-angle=vulkan', '--enable-features=Vulkan'], env: { ...process.env, VK_ICD_FILENAMES: icd } }
    : { args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] }), p = await b.newPage();
  const errs = []; p.on('pageerror', e => errs.push(e.message)); p.on('console', m => { if (m.type() === 'error' || process.env.ALLWARN) console.log('page:', m.text().slice(0, 400)); });
  await p.goto(`http://localhost:${port}/scripts/photoreal/?${gpu ? 'gpu&' : ''}${q.join('&')}`); await p.waitForFunction(() => window.result, null, { timeout: 3600000 });
  const res = await p.evaluate(() => window.result);
  await b.close(); await server.close();
  for (const l of res.info || []) console.log(l);
  if (res.error || errs.length) { console.log('FAIL', res.error || errs.join('\n')); process.exit(1); }
  fs.mkdirSync(dir, { recursive: true });
  for (const [n, url] of Object.entries(res.out)) { const f = path.join(dir, n + (gpu ? '-webgpu' : '-webgl') + '.png'); fs.writeFileSync(f, Buffer.from(url.split(',')[1], 'base64')); console.log('saved', f); }
  process.exit(0);
})();

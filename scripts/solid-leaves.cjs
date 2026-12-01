// Leaves as cut-outs and as solid shapes, side by side (scripts/solid-leaves/index.html; the kit: src/kit/models/solid-cards.js):
// a sheet with a row for each tree or plant, and for each one its leaf triangles, how long the solid shapes took to make, and
// in each view the leaf pixels drawn in all against those seen (what a phone's chip shades without and with its early depth
// test) and the frame time on this machine's software renderer (WebGL only for the pixel counts).
//   node scripts/solid-leaves.cjs <out.png> [kinds=oak,palm,...] [views=near,mid] [cell=300x300] [--webgpu] [--json out.json]
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path');
(async () => {
  const argv = process.argv.slice(2), gpu = argv.includes('--webgpu'), ji = argv.indexOf('--json'), json = ji >= 0 ? argv[ji + 1] : null;
  const [out, ...q] = argv.filter((a, i) => !a.startsWith('--') && (ji < 0 || i !== ji + 1));
  if (!out) { console.log('usage: solid-leaves.cjs <out.png> [kinds=...] [views=near,mid] [cell=300x300] [--webgpu] [--json out.json]'); process.exit(2); }
  const vite = await import('vite'), port = +(process.env.PORT || 4197);
  const server = await vite.createServer({ server: { port }, mode: 'bundled', logLevel: 'error' }); await server.listen();
  const icd = path.join(path.dirname(chromium.executablePath()), 'vk_swiftshader_icd.json');
  const b = await chromium.launch(gpu
    ? { args: ['--enable-unsafe-webgpu', '--use-webgpu-adapter=swiftshader', '--use-angle=vulkan', '--enable-features=Vulkan'], env: { ...process.env, VK_ICD_FILENAMES: icd } }
    : { args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] }), p = await b.newPage();
  const errs = []; p.on('pageerror', e => errs.push(e.message)); p.on('console', m => { if (m.type() === 'error' || process.env.ALLWARN) console.log('page:', m.text().slice(0, 400)); });
  await p.goto(`http://localhost:${port}/scripts/solid-leaves/?${gpu ? 'gpu&' : ''}${q.join('&')}`); await p.waitForFunction(() => window.result, null, { timeout: 1800000 });
  const res = await p.evaluate(() => window.result);
  await b.close(); await server.close();
  if (res.error || errs.length) { console.log('FAIL', res.error || errs.join('\n')); process.exit(1); }
  fs.mkdirSync(path.dirname(path.resolve(out)), { recursive: true });
  fs.writeFileSync(out, Buffer.from(res.sheet.split(',')[1], 'base64'));
  if (json) fs.writeFileSync(json, JSON.stringify(res.rows, null, 1));
  for (const l of res.info) console.log(l);
  console.log('saved', out, '(' + res.backend + ')');
  process.exit(0);
})();

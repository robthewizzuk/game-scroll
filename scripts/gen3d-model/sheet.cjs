// Draws gs.models.generate to look over (scripts/gen3d-model/sheet/index.html): a cell for each prompt or test drawing,
// three quarters from the front in a Next Gen view, labelled with what the network picked, and prints each one's
// triangles, meshes and how long it took. `plain` adds under each one that went to a builder (prop, vehicle...) the
// builder's own thing with its own materials, to compare.
//   node scripts/gen3d-model/sheet.cjs <out.png> [prompts=wooden crate|police car|...] [sketch=sword,star,tree,squiggle,vase,blob,heart,bottle] [mode=freeform] [shape=round|puffy|flat] [choices] [seed=3] [cols=6] [cell=300x260] [plain] [zoom=3] [review] [per=25] [keep] [metrics] [--webgpu]
//   SHEET_PROFILE=<file.cpuprofile>: where the page's time went (open it in Chrome's DevTools, Performance)
//   review: the review camera (see sheet/index.html); per=25: pages of 25 as <out>-01.jpg...; with SHEET_JSON=<file>, each cell's numbers; open: doors and lids swung open (gs.models.bring)
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path');
(async () => {
  const argv = process.argv.slice(2), gpu = argv.includes('--webgpu'), [out, ...q] = argv.filter(a => !a.startsWith('--'));
  if (!out) { console.log('usage: sheet.cjs <out.png> [prompts=a|b|c] [sketch=sword,star,tree,squiggle,vase,blob,heart,bottle] [mode=freeform] [shape=round|puffy|flat] [choices] [seed=3] [cols=6] [cell=300x260] [plain] [zoom=3] [--webgpu]'); process.exit(1); }
  const vite = await import('vite'), port = +(process.env.PORT || 4193);
  const server = await vite.createServer({ server: { port }, mode: 'bundled', logLevel: 'error' }); await server.listen();
  const icd = path.join(path.dirname(chromium.executablePath()), 'vk_swiftshader_icd.json');
  const b = await chromium.launch(gpu
    ? { args: ['--enable-unsafe-webgpu', '--use-webgpu-adapter=swiftshader', '--use-angle=vulkan', '--enable-features=Vulkan'], env: { ...process.env, VK_ICD_FILENAMES: icd } }
    : { args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] }), p = await b.newPage();
  const errs = []; p.on('pageerror', e => errs.push(e.message)); p.on('console', m => { if (m.type() === 'error' || process.env.ALLWARN) console.log('page:', m.text().slice(0, 400)); });
  const prof = process.env.SHEET_PROFILE, cdp = prof && await p.context().newCDPSession(p);   // (SHEET_PROFILE=<file>: where the page's time went, as a .cpuprofile)
  if (cdp) { await cdp.send('Profiler.enable'); await cdp.send('Profiler.setSamplingInterval', { interval: 250 }); await cdp.send('Profiler.start'); }
  await p.goto(`http://localhost:${port}/scripts/gen3d-model/sheet/?${gpu ? 'gpu&' : ''}${q.map(a => encodeURI(a).replace(/#/g, '%23')).join('&')}`); await p.waitForFunction(() => window.result, null, { timeout: 900000 });
  const res = await p.evaluate(() => window.result);
  if (cdp) fs.writeFileSync(prof, JSON.stringify((await cdp.send('Profiler.stop')).profile));
  await b.close(); await server.close();
  if (res.error || errs.length) { console.log('FAIL', res.error || errs.join('\n')); process.exit(1); }
  fs.mkdirSync(path.dirname(path.resolve(out)), { recursive: true });
  if (res.sheet) fs.writeFileSync(out, Buffer.from(res.sheet.split(',')[1], 'base64'));
  (res.pages || []).forEach((pg, i) => fs.writeFileSync(out.replace(/\.\w+$/, '') + '-' + String(i + 1).padStart(2, '0') + '.jpg', Buffer.from(pg.split(',')[1], 'base64')));   // (&per)
  for (const l of res.info) console.log(l);
  if (process.env.SHEET_JSON) fs.writeFileSync(process.env.SHEET_JSON, JSON.stringify({ cells: res.cells, cw: res.cw, ch: res.ch, cols: res.cols, backend: res.backend }, null, 1));   // (look-check.cjs reads it)
  console.log('saved', out, '(' + res.backend + ')');
  process.exit(0);
})();

// Generated things in play (scripts/gen3d-model/play/index.html): a field of copies of one generated thing through
// gs.props, a few dropped as bodies shaped and weighed by gs.models.solid, and their gs.models.icon pictures; saves the
// picture and prints the draws, triangles, frame times, weights and how long each took to make.
//   node scripts/gen3d-model/play.cjs <out.png> [prompts=wooden crate|golden pistol|...] [copies=400] [--webgpu]
//   node scripts/gen3d-model/play.cjs --kept [prompts=mushroom|...]: two launches on one browser profile; fails when the
//     second sculpts again what the first kept (gs.models.sculpt's store)
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path');
(async () => {
  const argv = process.argv.slice(2), gpu = argv.includes('--webgpu');
  if (argv.includes('--kept')) return kept(argv.filter(a => !a.startsWith('--')));
  const [out, ...q] = argv.filter(a => !a.startsWith('--'));
  if (!out) { console.log('usage: play.cjs <out.png> [prompts=a|b|c] [copies=400] [--webgpu]'); process.exit(1); }
  const vite = await import('vite'), port = +(process.env.PORT || 4194);
  const server = await vite.createServer({ server: { port }, mode: 'bundled', logLevel: 'error' }); await server.listen();
  const icd = path.join(path.dirname(chromium.executablePath()), 'vk_swiftshader_icd.json');
  const b = await chromium.launch(gpu
    ? { args: ['--enable-unsafe-webgpu', '--use-webgpu-adapter=swiftshader', '--use-angle=vulkan', '--enable-features=Vulkan'], env: { ...process.env, VK_ICD_FILENAMES: icd } }
    : { args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] }), p = await b.newPage();
  const errs = []; p.on('pageerror', e => errs.push(e.message)); p.on('console', m => { if (m.type() === 'error') console.log('page:', m.text().slice(0, 400)); });
  await p.goto(`http://localhost:${port}/scripts/gen3d-model/play/?${gpu ? 'gpu&' : ''}${q.map(a => encodeURI(a)).join('&')}`);
  await p.waitForFunction(() => window.result, null, { timeout: 15 * 60000 });
  const res = await p.evaluate(() => window.result);
  await b.close(); await server.close();
  if (res.error || errs.length) { console.log('FAIL', res.error || errs.join('\n')); process.exit(1); }
  fs.mkdirSync(path.dirname(path.resolve(out)), { recursive: true });
  fs.writeFileSync(out, Buffer.from(res.sheet.split(',')[1], 'base64'));
  for (const l of res.lines) console.log(l);
  console.log('saved', out, '(' + res.backend + ')');
  process.exit(0);
})();

async function kept(q) {
  const vite = await import('vite'), os = require('os'), port = +(process.env.PORT || 4195);
  const server = await vite.createServer({ server: { port }, mode: 'bundled', logLevel: 'error' }); await server.listen();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-kept-')), runs = [];
  for (let k = 1; k <= 2; k++) {
    const ctx = await chromium.launchPersistentContext(dir, { args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] }), p = ctx.pages()[0] || await ctx.newPage();
    await p.goto(`http://localhost:${port}/scripts/gen3d-model/kept/?${q.map(a => encodeURI(a)).join('&')}`);
    await p.waitForFunction(() => window.result, null, { timeout: 10 * 60000 });
    const r = await p.evaluate(() => window.result); await ctx.close(); runs.push(r);
    if (r.error) { console.log('FAIL', r.error); process.exit(1); }
    console.log(`launch ${k}: kept before ${r.before.shapes} shapes (${(r.before.bytes / 1e6).toFixed(1)} MB), sculpted ${r.sculpted} in workers, made in ${r.ms.join(', ')} ms; kept after ${r.after.shapes} (${(r.after.bytes / 1e6).toFixed(1)} MB)`);
  }
  await server.close(); fs.rmSync(dir, { recursive: true, force: true });
  const bad = runs[1].sculpted > 0 || !(runs[0].after.shapes > 0);
  console.log(bad ? 'FAIL the second launch sculpted again what the first should have kept' : 'ok   the second launch sculpted nothing: it was all kept');
  process.exit(bad ? 1 : 0);
}

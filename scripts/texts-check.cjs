// The shader texts kept between starts (src/kit/texts.js, WebGPU): are they the texts three writes, and are they used?
// Each game is started four times on one browser profile, as a phone keeps the app's storage between launches:
//   1. nothing kept: every shader is written by three, and the ones a replay can stand for are kept;
//   2. every kept text that is met again is NOT used but written afresh and compared (TEXTS.verify): the same text
//      and the same registrations, or the fingerprint missed something the text is written from. One difference fails.
//   3. the kept texts are used: the round starts, nothing throws, the graphics chip refuses nothing, the store has
//      not switched itself off, and at least --least of the builds (60%) took a kept text.
//   4. the first kept text used is turned away as one that does not fit (TEXTS.spoil): the store switches itself off,
//      that shader is built by three after all, on the same builder, and the round starts with nothing refused.
// Usage: npm run build:bundled && node scripts/texts-check.cjs [ids...] [--least 0.6] [--json file] [--shots dir]
//   no ids: long-shadow and solis-bay; --all: every Next Gen game; --eras nextgen,board,ar: every game of those kinds
//   (one with no shader of the Next Gen WebGPU renderer, drawn with WebGL here or a Classic Console game, is passed over);
//   --part 2/8: the second eighth of them (the workflow's machines take a part each)
//   --shots dir: a picture of each game's first frames of play on launch 3 beside one with the store off (to look at:
//                a round is not the same twice, so they are not compared by number; scripts/look-compare.cjs
//                TEXTS=1 compares the still scenes)
// Env: OUT=<folder> another build, PORT another port (4197).
// The headless browser draws WebGPU in software: a game takes minutes to start. The counts are what this checks.
const { chromium } = require('playwright');
const path = require('path'), fs = require('fs'), os = require('os');
(async () => {
  const args = process.argv.slice(2), opt = n => { const i = args.indexOf(n); return i >= 0 ? args.splice(i, 2)[1] : null; }, flag = n => { const i = args.indexOf(n); if (i >= 0) args.splice(i, 1); return i >= 0; };
  const least = +(opt('--least') || .6), json = opt('--json'), shots = opt('--shots'), all = flag('--all'), eras = (opt('--eras') || (all ? 'nextgen' : '')).split(',').filter(Boolean), every = eras.length > 0, part = opt('--part'), port = +(process.env.PORT || 4197);
  let ids = args.filter(a => !a.startsWith('--'));
  const server = await (await import('vite')).preview({ preview: { port, strictPort: true }, ...(process.env.OUT ? { build: { outDir: path.resolve(process.env.OUT) } } : {}) });
  const icd = path.join(path.dirname(chromium.executablePath()), 'vk_swiftshader_icd.json');
  if (shots) fs.mkdirSync(shots, { recursive: true });
  const out = []; let bad = 0;
  const launch = async (dir, id, mode, shot) => {
    const ctx = await chromium.launchPersistentContext(dir, {
      args: ['--enable-unsafe-webgpu', '--use-webgpu-adapter=swiftshader', '--use-angle=vulkan', '--enable-features=Vulkan'], env: { ...process.env, VK_ICD_FILENAMES: icd },
      viewport: { width: 390, height: 664 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true,
    });
    const p = ctx.pages()[0] || await ctx.newPage(), errs = [];
    // Compare the same graphics settings on each launch. A slow verification
    // run can save a different tier for the next round, which correctly needs
    // different shaders. Reset only the adaptive settings in this test profile.
    // The shader and pipeline stores, and all replay assertions, stay live.
    await p.addInitScript(() => {
      if (location.protocol !== 'http:') return;
      localStorage.removeItem('gs_speed');
      localStorage.removeItem('gs_speed_hh');
    });
    p.on('pageerror', e => errs.push(e.message));
    p.on('console', m => { if (m.type() === 'error' || /Kept shader text|WGSL|validation/i.test(m.text())) errs.push(m.text()); });
    try {
      await p.goto(`http://localhost:${port}/`); await p.waitForFunction(() => window.__gs, null, { timeout: 60000 });
      if (every && !ids.length) ids = await p.evaluate(eras => __gs.GAMES.filter(g => eras.includes(g.era)).map(g => g.id), eras);
      await p.evaluate(async mode => {
        const T = __gs.texts.TEXTS; T.audit = 0; T.verify = mode === 'verify'; T.on = mode !== 'off'; T.spoil = mode === 'spoil' ? 1 : 0;
        while (!window.__gpu) await new Promise(r => setTimeout(r, 50)); window.__gpu.pick('webgpu'); await window.__gpu.ready();
      }, mode);
      if (!id) return null;
      await p.evaluate(id => __gs.only(id, true, true), id);
      await p.waitForFunction(() => __gs.active && !__gs.active.loading, null, { timeout: 300000 });
      await p.waitForTimeout(500);
      await p.evaluate(() => { window.__playAt = performance.now(); window.__roundAt = 0; const f = t => { const s = __gs.active; if (s.state === 'playing' && !s.starting) window.__roundAt = t; else requestAnimationFrame(f); }; requestAnimationFrame(f); __gs.play(); });
      await p.waitForFunction(() => window.__roundAt > 0, null, { timeout: 1500000, polling: 250 });
      await p.waitForTimeout(3000);
      if (shot) await p.screenshot({ path: shot });
      const r = await p.evaluate(async () => { await __gs.texts.save(); await __gs.pipes.save(); return { ...__gs.texts.stats(), round: window.__roundAt - window.__playAt, backend: window.__hd?.info?.backend }; });
      r.errs = [...new Set(errs)];
      return r;
    } finally { await ctx.close(); }
  };
  if (every && !ids.length) { const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-texts-')); await launch(dir, null, 'on'); fs.rmSync(dir, { recursive: true, force: true }); }
  if (every && !ids.length) { console.log(`texts-check: no game of ${eras.join(', ')}`); process.exit(1); }
  if (!ids.length) ids = ['long-shadow', 'solis-bay'];
  if (part) { const [i, n] = part.split('/').map(Number); ids = ids.sort().filter((_, k) => k % n === i - 1); console.log(`part ${i} of ${n}: ${ids.join(', ')}`); }
  for (const id of ids) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-texts-'));
    try {
      const a = await launch(dir, id, 'on');
      // (a game that draws with WebGL here builds no WGSL: nothing to keep. Asked for by name, that is a failure)
      if (!a.builds && !a.off && every) { console.log(`${id}: no shader of the Next Gen WebGPU renderer (drawn with ${a.backend || 'WebGL'} here): nothing to keep`); out.push({ id, a }); fs.rmSync(dir, { recursive: true, force: true }); continue; }
      const b = await launch(dir, id, 'verify'), c = await launch(dir, id, 'on', shots && path.join(shots, id + '-kept.png'));
      const d = await launch(dir, id, 'spoil');
      if (shots) { const d2 = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-texts-')); await launch(d2, id, 'off', path.join(shots, id + '-off.png')); fs.rmSync(d2, { recursive: true, force: true }); }
      const share = c.builds ? c.hits / c.builds : 0, why = [];
      if (!a.builds) why.push(`no shader built on WebGPU (drawn with ${a.backend || 'WebGL'})`);
      if (a.off || b.off || c.off) why.push('the store is off: ' + (a.off || b.off || c.off));
      if (!a.kept) why.push('launch 1 kept nothing');
      if (b.wrong) why.push(`${b.wrong} of ${b.audits} kept texts were not what three wrote the second time: ${b.why.slice(0, 6).join('; ')}`);
      if (!b.audits) why.push('launch 2 met none of the kept texts again');
      if (share < least) why.push(`launch 3 used a kept text for ${c.hits} of ${c.builds} builds (${Math.round(share * 100)}%, under ${Math.round(least * 100)}%)`);
      if (c.hits && (d.again !== 1 || !/spoiled for a test/.test(d.off))) why.push(`launch 4: a kept text turned away was not built by three after all (${d.again} built again, the store says "${d.off}")`);
      for (const e of d.errs) if (/validation|WGSL|TSL:/i.test(e)) why.push('launch 4 said: ' + e.slice(0, 200));
      for (const r of [a, b, c]) for (const e of r.errs) if (/Kept shader text|validation|WGSL|TSL:/i.test(e)) why.push('said: ' + e.slice(0, 200));
      console.log(`${id}: launch 1 wrote ${a.builds} shaders and kept ${a.kept} (${a.unfit} fit no replay); launch 2 wrote ${b.audits} kept ones again: ${b.wrong} differ, ${b.misses} not found; launch 3 used ${c.hits} kept texts for ${c.builds} builds (${c.early} skipped the checking too), wrote ${c.misses}; launch 4 turned one away and three built it (${d.builds} builds, ${d.hits} from kept text before it)`);
      console.log(`   Play to round ${[a, b, c].map(r => (r.round / 1000).toFixed(0) + ' s').join(', ')} (software drawing: not a phone's seconds) · builds held the main thread ${a.ms}, ${b.ms}, ${c.ms} ms (${d.ms} in launch 4, where the store is off from the first kept text on): fingerprints ${a.printMs}, ${b.printMs}, ${c.printMs}, noting what a build leaves ${a.keepMs}, ${b.keepMs}, ${c.keepMs}, putting kept texts back ${a.backMs}, ${b.backMs}, ${c.backMs}`);
      if (a.unfits.length) console.log('   Fit no replay because: ' + a.unfits.slice(0, 8).join(' · ').slice(0, 400));
      for (const e of [...new Set([...a.errs, ...b.errs, ...c.errs])].slice(0, 5)) console.log('   ! ' + e.slice(0, 220));
      out.push({ id, a, b, c, d });
      if (why.length) { bad++; console.log(`FAIL ${id}: ${[...new Set(why)].join(' · ')}`); }
    } catch (e) { bad++; console.log(`FAIL ${id}: ${String(e.message).split('\n')[0]}`); }
    fs.rmSync(dir, { recursive: true, force: true });
  }
  server.httpServer.close();
  if (json) fs.writeFileSync(json, JSON.stringify(out, null, 1));
  console.log(bad ? `texts-check: ${bad} failed` : `texts-check: ${ids.join(', ')} ok (every kept text is the text three writes, and they are used)`);
  process.exit(bad ? 1 : 0);
})();

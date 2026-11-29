const { chromium } = require('playwright');
(async () => {
  const list = process.argv[2].split('|');
  const vite = await import('vite'), port = 4198;
  const server = await vite.createServer({ server: { port, hmr: false }, mode: 'bundled', logLevel: 'error' }); await server.listen();
  const b = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] }), p = await b.newPage();
  p.on('pageerror', e => console.log('ERR', e.message));
  await p.goto(`http://localhost:${port}/scripts/gen3d-model/speed/`); await p.waitForFunction(() => window.ready, null, { timeout: 120000 });
  await p.evaluate(() => window.prepare(false));
  let seed = 7000;
  for (const q of list) {
    const r = await p.evaluate(async ([q, seed]) => {
      const S = await import('/src/kit/slices.js'), gs = (await import('/src/gamescroll.js')).default;
      const passes = []; S.LOG.length = 0; S.onPass(x => passes.push(x));
      const fr = []; let last = performance.now(), on = true; const tick = () => { const t = performance.now(); fr.push(t - last); last = t; if (on) requestAnimationFrame(tick); };
      await new Promise(r => requestAnimationFrame(r)); requestAnimationFrame(tick);
      const t0 = performance.now(); await gs.models.generate.make(q, { seed }); const ms = performance.now() - t0; on = false; S.onPass(null);
      return { ms, longest: Math.max(0, ...fr), builds: S.LOG.slice(), passes: passes.map(x => [Math.round(x.ms), Math.round(x.own), x.built, x.off ? 'OFF' : '', x.made ? 'made' : ''].join(' ')) };
    }, [q, seed++]);
    console.log(`${q.padEnd(30)} builds>4ms: ${r.builds.join(', ')}\n  `, ` ${r.ms.toFixed(0)} ms, longest frame ${r.longest.toFixed(0)}; passes ${r.passes.length}: ${r.passes.filter(s => +s.split(' ')[0] > 12).join(' | ')}`);
  }
  await b.close(); await server.close();
})();

// for each prompt: generate.make() under a CPU profile; the longest frames and what ran in them (inclusive time by function, kit files only)
const { chromium } = require('playwright'); const fs = require('fs');
(async () => {
  const list = process.argv[2].split('|'), top = +(process.argv[3] || 3);
  const vite = await import('vite'), port = 4197;
  const server = await vite.createServer({ root: '/home/user/game-scroll', server: { port, hmr: false }, mode: 'bundled', logLevel: 'error' }); await server.listen();
  const b = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] }), p = await b.newPage();
  p.on('pageerror', e => console.log('ERR', e.message));
  await p.goto(`http://localhost:${port}/scripts/gen3d-model/speed/`); await p.waitForFunction(() => window.ready, null, { timeout: 120000 });
  await p.evaluate(() => window.prepare(false));
  await p.evaluate(() => { window.mk = async (q, seed) => { const fr = []; let last = performance.now(), on = true; const tick = () => { const t = performance.now(); fr.push([last, t]); last = t; if (on) requestAnimationFrame(tick); }; await new Promise(r => requestAnimationFrame(r)); requestAnimationFrame(tick); await (await import('/src/gamescroll.js')).default.models.generate.make(q, { seed }); on = false; await new Promise(r => requestAnimationFrame(r)); return fr; }; });
  const cdp = await p.context().newCDPSession(p);
  let seed = 5000;
  for (const q of list) {
    await cdp.send('Profiler.enable'); await cdp.send('Profiler.setSamplingInterval', { interval: 100 }); await cdp.send('Profiler.start');
    const t0 = await p.evaluate(() => performance.now());
    const fr = await p.evaluate(([q, s]) => window.mk(q, s), [q, seed++]);
    const { profile } = await cdp.send('Profiler.stop');
    const byId = new Map(profile.nodes.map(x => [x.id, x])), parent = new Map(); profile.nodes.forEach(n => (n.children || []).forEach(c => parent.set(c, n.id)));
    // sample times (ms, page clock): profile start ~ t0
    let t = profile.startTime; const ts = profile.timeDeltas.map(d => (t += d));
    const off = t0 - profile.startTime / 1000;
    const long = fr.map(([a, b2]) => [a, b2, b2 - a]).sort((x, y) => y[2] - x[2]).slice(0, top);
    console.log(`\n${q}: ${fr.length} frames, longest ${long.map(l => l[2].toFixed(0)).join(', ')} ms`);
    for (const [a, b2, d] of long) {
      const inc = new Map(); let n = 0;
      profile.samples.forEach((id, i) => { const tm = ts[i] / 1000 + off; if (tm < a || tm > b2) return; n++; const seen = new Set(); let x = id; while (x) { const f = byId.get(x).callFrame; const file = f.url.split('/').pop().replace(/\?.*/, ''); if (/\/src\//.test(f.url) && !seen.has(f.functionName + file)) { seen.add(f.functionName + file); const k = `${f.functionName || '(anon)'} ${file}:${f.lineNumber + 1}`; inc.set(k, (inc.get(k) || 0) + 1); } x = parent.get(x); } });
      console.log(`  frame ${d.toFixed(0)} ms (${n} samples):`);
      for (const [k, c] of [...inc].sort((x, y) => y[1] - x[1]).slice(0, 14)) console.log(`    ${(c * 0.1).toFixed(1).padStart(6)} ms  ${k}`);
      const self = new Map(); profile.samples.forEach((id, i) => { const tm = ts[i] / 1000 + off; if (tm < a || tm > b2) return; const f = byId.get(id).callFrame; const k = `${f.functionName || '(anon)'} ${f.url.split('/').pop().replace(/\?.*/, '')}:${f.lineNumber + 1}`; self.set(k, (self.get(k) || 0) + 1); });
      console.log('   self:', [...self].sort((x, y) => y[1] - x[1]).slice(0, 8).map(([k, c]) => `${(c * 0.1).toFixed(1)} ${k}`).join(' | '));
    }
  }
  await b.close(); await server.close();
})();

// How long gs.models.generate takes, in Chrome (scripts/gen3d-model/speed/index.html): for each prompt, made fresh with
// generate.make() on a new seed (what a player waits for, and the longest frame meanwhile), then asked again with generate()
// on the same seed (what one more costs a game). Nothing is drawn. With --vs, each thing's digest (its points, colours and
// materials, bit for bit) is checked against the base's too: a change meant only to be quicker must make the same things.
//   node scripts/gen3d-model/speed.cjs "an elephant|a mug with a dragon on it|a snowy ramen" [--reps 5] [--json out.json] [--vs base.json]
//     [--cold] (nothing made before the first prompt: a game's first thing) [--gap 5] (seconds between things made fresh: a player's pause, the workers let go meanwhile) [--profile fresh|warm out.cpuprofile] (where the time went, while making fresh or asking again; the slowest functions are printed)
const { chromium } = require('playwright');
const fs = require('fs');
(async () => {
  const argv = process.argv.slice(2), opt = (k, n = 1) => { const i = argv.indexOf(k); return i >= 0 ? argv.splice(i, n + 1).slice(1) : null; };
  const reps = +(opt('--reps')?.[0] || 5), gap = +(opt('--gap')?.[0] || 0), cold = !!opt('--cold', 0), json = opt('--json')?.[0], vs = opt('--vs')?.[0], prof = opt('--profile', 2);
  const list = (argv[0] || 'an elephant|a horse|a mug with a dragon on it|a shield with a lion on it|a snowy ramen|a market stall|a voxel car|a house|a car|an apple').split('|').filter(Boolean);
  const vite = await import('vite'), port = +(process.env.PORT || 4195);
  const server = await vite.createServer({ server: { port, hmr: false }, mode: 'bundled', logLevel: 'error' }); await server.listen();
  const b = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] }), p = await b.newPage();
  const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.goto(`http://localhost:${port}/scripts/gen3d-model/speed/`); await p.waitForFunction(() => window.ready, null, { timeout: 120000 });
  await p.evaluate(c => window.prepare(c), cold);
  const cdp = prof && await p.context().newCDPSession(p), start = async which => { if (cdp && prof[0] === which) { await cdp.send('Profiler.enable'); await cdp.send('Profiler.setSamplingInterval', { interval: 200 }); await cdp.send('Profiler.start'); } };
  const stop = async which => { if (!cdp || prof[0] !== which) return; const { profile } = await cdp.send('Profiler.stop'); fs.writeFileSync(prof[1], JSON.stringify(profile)); top(profile); };
  await start('fresh'); const fresh = await p.evaluate(([l, g]) => window.fresh(l, 1000, g), [list, gap]); await stop('fresh');
  await start('warm'); const warm = await p.evaluate(([l, r]) => window.warm(l, r), [list, reps]); await stop('warm');
  await b.close(); await server.close();
  if (errs.length) { console.log('FAIL', errs.join('\n')); process.exit(1); }
  const base = vs ? JSON.parse(fs.readFileSync(vs, 'utf8')) : null, was = (k, p2) => base?.[k]?.find(r => r.p === p2);
  const ch = (a, w) => (w ? ` (${w.toFixed(0)})` : '');
  console.log('prompt'.padEnd(34), 'fresh ms (was)'.padStart(16), 'longest frame'.padStart(16), 'again ms (was)'.padStart(16), base ? '  made' : '');
  let differ = 0;
  for (let i = 0; i < list.length; i++) {
    const f = fresh[i], w = warm[i], fw = was('fresh', f.p), ww = was('warm', w.p);
    // (the same as the base's, fresh and again; and asked again, the same as made fresh)
    const same = !base || !fw?.digest ? (f.digest === w.digest ? '' : '  again differs') : f.digest === fw.digest && w.digest === ww?.digest ? '  same' : '  DIFFERS';
    if (same.trim() && same !== '  same') differ++;
    console.log(f.p.padEnd(34), (f.ms.toFixed(0) + ch(f.ms, fw?.ms)).padStart(16), (f.longest.toFixed(0) + ch(f.longest, fw?.longest)).padStart(16), (w.ms.toFixed(1) + (ww ? ` (${ww.ms.toFixed(1)})` : '')).padStart(16), same);
  }
  const sum = a => a.reduce((s, r) => s + r.ms, 0);
  console.log('total'.padEnd(34), (sum(fresh).toFixed(0) + (base ? ` (${sum(base.fresh).toFixed(0)})` : '')).padStart(16), ''.padStart(16), (sum(warm).toFixed(1) + (base ? ` (${sum(base.warm).toFixed(1)})` : '')).padStart(16));
  if (json) fs.writeFileSync(json, JSON.stringify({ fresh, warm }, null, 1));
  if (differ) console.log(`${differ} made differently`);
  process.exit(differ ? 2 : 0);
})();
// the functions that took the most time themselves, by name and line
function top(profile, n = 25) {
  const self = new Map(), byId = new Map(profile.nodes.map(x => [x.id, x]));
  profile.samples.forEach((id, i) => { const f = byId.get(id).callFrame, k = `${f.functionName || '(anon)'} ${f.url.split('/').pop().replace(/\?.*/, '')}:${f.lineNumber + 1}`; self.set(k, (self.get(k) || 0) + (profile.timeDeltas[i] || 0)); });
  const all = [...self.values()].reduce((a, b) => a + b, 0);
  for (const [k, t] of [...self].sort((a, b) => b[1] - a[1]).slice(0, n)) console.log(`${(t / 1000).toFixed(0).padStart(7)} ms ${(100 * t / all).toFixed(1).padStart(5)}%  ${k}`);
}

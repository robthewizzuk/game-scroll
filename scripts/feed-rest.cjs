// The feed of 3D games the way a player meets it after playing some of them: a first launch plays a few Next Gen games
// (so their shader texts, pipelines, pictures and start logs are kept on this "phone"), then a second launch on the
// same profile scrolls the Next Gen feed with finger flicks, some quick and some resting on a card (resting readies
// it: src/main.js REST), and reports the main thread's long frames while the feed moves and what ran in them.
// Usage: npm run build:bundled && node scripts/feed-rest.cjs [--played frost-line,gravity-grip] [--swipes 14] [--made]
//   --made   every rest makes the game (as on a phone whose last making of it held no frame over 50 ms)
//   --cpu n  slower main thread (4)            --keep dir   keep the profile in dir (and skip the first launch if it is there)
// Env: PORT (4197), V=1 lists each swipe, OUT=<folder> scrolls another build (one made before a change, say).
// The headless browser draws 3D in software (swiftshader): compare runs before and after a change, never with a phone.
const { chromium } = require('playwright');
const path = require('path'), fs = require('fs'), os = require('os');
(async () => {
  const args = process.argv.slice(2), opt = n => { const i = args.indexOf(n); return i >= 0 ? args.splice(i, 2)[1] : null; }, flag = n => { const i = args.indexOf(n); if (i >= 0) args.splice(i, 1); return i >= 0; };
  const played = (opt('--played') || 'frost-line,gravity-grip,canyon-ace').split(',').filter(Boolean), N = +(opt('--swipes') || 14), CPU = +(opt('--cpu') || 4);
  const made = flag('--made'), keep = opt('--keep'), port = +(process.env.PORT || 4197);
  const server = await (await import('vite')).preview({ preview: { port, strictPort: true }, ...(process.env.OUT ? { build: { outDir: path.resolve(process.env.OUT) } } : {}) });
  const icd = path.join(path.dirname(chromium.executablePath()), 'vk_swiftshader_icd.json');
  const dir = keep ? path.resolve(keep) : fs.mkdtempSync(path.join(os.tmpdir(), 'gs-feed-rest-'));
  const fresh = !keep || !fs.existsSync(path.join(dir, 'Default'));
  const launch = () => chromium.launchPersistentContext(dir, {
    args: ['--enable-unsafe-webgpu', '--use-webgpu-adapter=swiftshader', '--use-angle=vulkan', '--enable-features=Vulkan'], env: { ...process.env, VK_ICD_FILENAMES: icd },
    viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true,
  });
  const open = async ctx => {
    const p = ctx.pages()[0] || await ctx.newPage();
    p.on('pageerror', e => console.log('   ! ' + e.message.slice(0, 200)));
    await p.goto(`http://localhost:${port}/`); await p.waitForFunction(() => window.__gs, null, { timeout: 60000 });
    return p;   // (WebGPU is the app's own pick: the device is made when the app makes it, as on a phone)
  };
  if (fresh) {
    // launch 1: play each game a round's worth (over PIPES.playedMs), so what a round makes is noted and kept
    const ctx = await launch(), p = await open(ctx);
    for (const id of played) {
      const t = Date.now();
      await p.evaluate(id => __gs.only(id, true, true), id);
      await p.waitForFunction(() => __gs.active && !__gs.active.loading, null, { timeout: 300000 });
      await p.evaluate(() => __gs.play());
      await p.waitForFunction(() => { const s = __gs.active; return s.state === 'playing' && !s.starting; }, null, { timeout: 600000, polling: 200 }).catch(() => {});
      // a few taps through the round, then a little over PIPES.playedMs of it
      for (let k = 0; k < 11; k++) { await p.mouse.click(195, 400 + (k % 3) * 60); await p.waitForTimeout(2000); }
      await p.evaluate(async () => { await __gs.texts.save(); });
      console.log(`played ${id}: ${((Date.now() - t) / 1000).toFixed(0)} s, ${await p.evaluate(() => JSON.stringify(__gs.starts().slice(-1)[0]?.parts?.filter(x => x[1] > 200).map(x => x[0] + ' ' + x[1])))}`);
    }
    await p.evaluate(id => __gs.only(id, true, true), played[0]); await p.waitForTimeout(3000);   // (the last game's card goes: its pipelines are written down)
    console.log('kept: ' + await p.evaluate(async () => { await __gs.texts.save(); await __gs.pipes.save?.(); const out = []; for (const d of await indexedDB.databases()) { const db = await new Promise(r => { const q = indexedDB.open(d.name); q.onsuccess = () => r(q.result); q.onerror = () => r(null); }); for (const s of db ? [...db.objectStoreNames] : []) { const n = await new Promise(r => { const q = db.transaction(s).objectStore(s).count(); q.onsuccess = () => r(q.result); q.onerror = () => r(0); }); if (n) out.push(d.name + ' ' + n); } db?.close(); } return out.join(', '); }));
    await ctx.close();
  }
  // launch 2: the Next Gen feed, resting on some cards
  const ctx = await launch(), p = await open(ctx), cdp = await ctx.newCDPSession(p);
  await p.evaluate(made => {
    window.__lt = []; window.__loaf = []; window.__gap = []; { let last = 0; const f = t => { if (last && t - last > 50) window.__gap.push([last, t - last]); last = t; requestAnimationFrame(f); }; requestAnimationFrame(f); }
    try { new PerformanceObserver(l => { for (const e of l.getEntries()) window.__lt.push([e.startTime, e.duration]); }).observe({ type: 'longtask' }); } catch (_) {}
    try { new PerformanceObserver(l => { for (const e of l.getEntries()) window.__loaf.push([e.startTime, e.duration, (e.scripts || []).map(s => [Math.round(s.duration), s.invoker, s.sourceFunctionName])]); }).observe({ type: 'long-animation-frame' }); } catch (_) {}
    __gs.rest.on = true; if (made) __gs.rest.long = 1e9;
    const o = document.querySelector('[data-f="nextgen"]'); o && o.click();
  }, made);
  await p.waitForTimeout(4000);
  await cdp.send('Profiler.enable'); await cdp.send('Profiler.setSamplingInterval', { interval: 250 });
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: CPU });
  await p.evaluate(() => { window.__lt.length = 0; window.__loaf.length = 0; window.__gap.length = 0; });
  await cdp.send('Profiler.start');
  const t0 = await p.evaluate(() => performance.now()), marks = [];
  // quick flicks and rests in a fixed order: a rest of 2.5 s lets the card ready itself (REST.ms 1 s)
  const GAPS = [700, 2600, 700, 700, 3200, 900, 2600, 600, 600, 3000, 800, 2600, 700, 2800];
  for (let i = 0; i < N; i++) {
    const at = await p.evaluate(() => performance.now()), id = await p.evaluate(() => __gs.active?.def.id), rested = await p.evaluate(() => __gs.active?.rested || '');
    const T = (type, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x: 360, y }] });
    await T('touchStart', 760); for (let k = 1; k <= 6; k++) { await p.waitForTimeout(20); await T('touchMove', 760 - k * 85); } await T('touchEnd');
    marks.push([at, id, rested]);
    await p.waitForTimeout(GAPS[i % GAPS.length]);
  }
  const t1 = await p.evaluate(() => performance.now());
  const { profile } = await cdp.send('Profiler.stop');
  const lt = (await p.evaluate(() => window.__lt)).filter(([s]) => s >= t0 && s <= t1), loaf = (await p.evaluate(() => window.__loaf)).filter(([s]) => s >= t0 && s <= t1);
  const gaps = (await p.evaluate(() => window.__gap)).filter(([s]) => s >= t0 && s <= t1);
  const W = 700;   // a swipe is felt for its first 700 ms
  const inSwipe = s => marks.find(([m]) => s >= m - 50 && s <= m + W);
  if (process.env.V) for (let i = 0; i < marks.length; i++) { const [m, id, r] = marks[i]; let b = 0; for (const [s, d] of lt) b += Math.max(0, Math.min(s + d, m + W) - Math.max(s, m)); console.log(`  swipe ${i}: from ${id}${r ? ' (rested: ' + r + ')' : ''} blocked ${b.toFixed(0)} ms`); }
  const mid = lt.filter(([s, d]) => inSwipe(s) || inSwipe(s + d));
  console.log(`${N} swipes on the Next Gen feed (${made ? 'rest makes the game' : 'rest as the phone decides'}), ${CPU}x slower CPU: ${lt.length} long tasks, ${lt.reduce((a, x) => a + x[1], 0).toFixed(0)} ms; while a swipe moved: ${mid.length}, ${mid.reduce((a, x) => a + x[1], 0).toFixed(0)} ms, worst ${Math.max(0, ...mid.map(x => x[1])).toFixed(0)} ms`);
  // frames the screen did not get (the main thread, or the graphics process the page and the feed draw with, busy)
  const midGaps = gaps.filter(([s, d]) => inSwipe(s) || inSwipe(s + d));
  console.log(`frames late over 50 ms: ${gaps.length} (${gaps.reduce((a, x) => a + x[1], 0).toFixed(0)} ms); while a swipe moved: ${midGaps.length}, worst ${Math.max(0, ...midGaps.map(x => x[1])).toFixed(0)} ms`);
  for (const [s, d] of midGaps.sort((a, b) => b[1] - a[1]).slice(0, 8)) { const sw = inSwipe(s) || inSwipe(s + d), busy = lt.some(([ls, ld]) => ls < s + d && ls + ld > s); console.log(`  late ${d.toFixed(0)} ms, ${(s - sw[0]).toFixed(0)} ms into the swipe from ${sw[1]}${sw[2] ? ' (rested: ' + sw[2] + ')' : ''}${busy ? '' : ' (main thread free: the graphics process)'}`); }
  // what each of the worst stalls while a swipe moved was doing (profile samples lined up with the page clock)
  const byId = new Map(profile.nodes.map(n => [n.id, n])), parent = new Map();
  for (const n of profile.nodes) for (const c of n.children || []) parent.set(c, n.id);
  const samT = []; { let t = profile.startTime; for (const d of profile.timeDeltas) { t += d; samT.push(t / 1000); } }
  const off = t0 - samT[0];
  const pathOf = id => { const out = []; let n = id; while (n != null) { const cf = byId.get(n).callFrame; out.push(`${cf.functionName || '(anon)'} ${cf.url.split('/').pop().replace(/-[\w-]{8}\.js$/, '')}:${cf.lineNumber + 1}`); n = parent.get(n); } return out; };
  for (const [s, d] of mid.sort((a, b) => b[1] - a[1]).slice(0, 8)) {
    const m = new Map(); profile.samples.forEach((id, i) => { const at = samT[i] + off; if (at >= s && at <= s + d) for (const k of new Set(pathOf(id))) m.set(k, (m.get(k) || 0) + (profile.timeDeltas[i + 1] || 0) / 1000); });
    const sw = inSwipe(s) || inSwipe(s + d);
    console.log(`stall ${d.toFixed(0)} ms, ${(s - sw[0]).toFixed(0)} ms into the swipe from ${sw[1]}${sw[2] ? ' (rested: ' + sw[2] + ')' : ''}:`);
    for (const [k, t] of [...m].filter(([n]) => !/^\((root|program|idle|garbage collector)\)/.test(n)).sort((a, b) => b[1] - a[1]).slice(0, 12)) console.log(`    ${t.toFixed(0).padStart(5)} ms  ${k}`);
    const lf = loaf.find(([ls, ld]) => ls <= s + 5 && ls + ld >= s + d - 5); if (lf) console.log('    frame scripts: ' + lf[2].filter(x => x[0] > 5).map(x => `${x[0]} ms ${x[1]}${x[2] ? ' (' + x[2] + ')' : ''}`).join(' | '));
  }
  const end = await p.evaluate(() => ({ device: __gs.gpuMade(), hitches: __gs.hitches?.().length ?? null }));
  console.log(`graphics device made while browsing: ${end.device ? 'yes' : 'no'} · late feed frames kept by the app: ${end.hitches ?? 'n/a'}`);
  await ctx.close(); if (!keep) fs.rmSync(dir, { recursive: true, force: true });
  server.httpServer.close(); process.exit(0);
})();

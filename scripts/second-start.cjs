// What a game makes again the second time it is started. The same game is played launch after launch on one
// browser profile (as a phone keeps the app's storage between launches), and each launch says what it had to make
// against what it found kept: people's pieces sculpted, faces painted, light traced, textures baked, detail built;
// with Play -> round and how long its making held the main thread. A launch after the first should make none of
// them again: the script fails when the last one does.
// Usage: npm run build:bundled && node scripts/second-start.cjs [ids...] [--webgpu] [--runs 2] [--prof file] [--json file]
//   no ids: long-shadow and solis-bay        --runs n   launches of each game (2)
//   --prof file   a CPU profile of the last launch's main thread (file-<id>.cpuprofile: open it in Chrome's
//                 Performance panel, or the list of its heaviest functions printed here)
// Env: OUT=<folder> measures another build (one made before a change, say), PORT another port (4196).
// CHANNEL=chrome opts into the installed browser's GPU. The default headless browser draws in software, so the
// seconds here are several times a phone's and move between runs, so compare the launches of one run and the
// counts (what was made again), and the main thread's own time before and after a change; not seconds with a phone.
const { chromium } = require('playwright');
const { localGPU } = require('./lib/check-browser.cjs');
const path = require('path'), fs = require('fs'), os = require('os');
(async () => {
  const args = process.argv.slice(2), opt = n => { const i = args.indexOf(n); return i >= 0 ? args.splice(i, 2)[1] : null; }, flag = n => { const i = args.indexOf(n); if (i >= 0) args.splice(i, 1); return i >= 0; };
  const gpu = flag('--webgpu'), runs = Math.max(1, +(opt('--runs') || 2)), prof = opt('--prof'), json = opt('--json'), port = +(process.env.PORT || 4196);
  const ids = args.filter(a => !a.startsWith('--')); if (!ids.length) ids.push('long-shadow', 'solis-bay');
  const server = await (await import('vite')).preview({ preview: { port, strictPort: true }, ...(process.env.OUT ? { build: { outDir: path.resolve(process.env.OUT) } } : {}) });
  const icd = path.join(path.dirname(chromium.executablePath()), 'vk_swiftshader_icd.json');
  const all = []; let bad = 0;
  for (const id of ids) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-second-'));
    for (let k = 1; k <= runs; k++) {
      const ctx = await chromium.launchPersistentContext(dir, {
        ...localGPU({
          args: gpu ? ['--enable-unsafe-webgpu', '--use-webgpu-adapter=swiftshader', '--use-angle=vulkan', '--enable-features=Vulkan'] : [],
          env: gpu ? { ...process.env, VK_ICD_FILENAMES: icd } : process.env,
        }),
        viewport: { width: 390, height: 664 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true,
      });
      const p = ctx.pages()[0] || await ctx.newPage(), errs = [];
      p.on('pageerror', e => errs.push(e.message));
      // every job handed to a worker: which worker, and what kind
      await p.addInitScript(() => {
        const W = window.Worker, J = window.__jobsSeen = [];
        window.Worker = function (url, o) { const w = new W(url, o), name = String(url).split('/').pop().replace(/-[\w-]{8}\.js.*$/, '').replace(/\.js.*$/, ''), post = w.postMessage.bind(w); w.postMessage = (m, t) => { J.push([name, String(m && (m.kind || m.job?.kind || m.op) || '?')]); return post(m, t); }; return w; };
        window.Worker.prototype = W.prototype;
      });
      try {
        await p.goto(`http://localhost:${port}/`); await p.waitForFunction(() => window.__gs, null, { timeout: 60000 });
        if (gpu) await p.evaluate(async () => { while (!window.__gpu) await new Promise(r => setTimeout(r, 50)); window.__gpu.pick('webgpu'); await window.__gpu.ready(); });
        else if (process.env.CHANNEL) await p.evaluate(() => __gs.setGpuPick('webgl'));
        await p.evaluate(id => __gs.only(id, true, true), id);   // (asleep: the game is made on Play, as a player meets it)
        await p.waitForFunction(() => __gs.active && !__gs.active.loading, null, { timeout: 300000 });
        await p.waitForTimeout(1000);
        const cdp = prof && k === runs ? await ctx.newCDPSession(p) : null;
        if (cdp) { await cdp.send('Profiler.enable'); await cdp.send('Profiler.setSamplingInterval', { interval: 250 }); await cdp.send('Profiler.start'); }
        await p.evaluate(() => { window.__jobsSeen.length = 0; window.__playAt = performance.now(); window.__roundAt = 0; const f = t => { const s = __gs.active; if (s.state === 'playing' && !s.starting) window.__roundAt = t; else requestAnimationFrame(f); }; requestAnimationFrame(f); __gs.play(); });
        await p.waitForFunction(() => window.__roundAt > 0, null, { timeout: 900000, polling: 100 });
        let top = null;
        if (cdp) {
          const { profile } = await cdp.send('Profiler.stop'), file = prof.replace(/(\.cpuprofile)?$/, `-${id}.cpuprofile`); fs.writeFileSync(file, JSON.stringify(profile));
          const self = new Map(), idx = new Map(profile.nodes.map(n => [n.id, n]));
          for (let i = 0; i < profile.samples.length; i++) { const cf = idx.get(profile.samples[i]).callFrame, key = (cf.functionName || '(anon)') + ' ' + (cf.url || '').split('/').pop().replace(/-[\w-]{8}\.js$/, '') + ':' + cf.lineNumber; self.set(key, (self.get(key) || 0) + (profile.timeDeltas[i] || 0) / 1000); }
          top = [...self].sort((a, b) => b[1] - a[1]).slice(0, 25).map(([k, v]) => [k, Math.round(v)]);
        }
        // the light goes on being traced a little after the round starts; what is made is saved a moment after it is made
        await p.waitForFunction(() => { const B = window.__hdView?._baked; return !B || B.firstDone && !B.busy; }, null, { timeout: 600000, polling: 500 }).catch(() => {});
        await p.waitForTimeout(4000);
        const r = await p.evaluate(async id => {
          const kept = {};
          try { for (const d of await indexedDB.databases()) { const db = await new Promise(res => { const rq = indexedDB.open(d.name); rq.onsuccess = () => res(rq.result); rq.onerror = () => res(null); }); if (!db) continue; const s = db.objectStoreNames[0]; kept[d.name] = await new Promise(res => { try { const rq = db.transaction(s).objectStore(s).count(); rq.onsuccess = () => res(rq.result); rq.onerror = () => res(-1); } catch (e) { res(-1); } }); db.close(); } } catch (e) {}
          const jobs = {}; for (const [w, kind] of window.__jobsSeen) jobs[w + ':' + kind] = (jobs[w + ':' + kind] || 0) + 1;
          const B = window.__hdView?._baked?.progress, passes = (__gs.passes || []).filter(x => x.id === id);
          return { start: __gs.starts?.().slice(-1)[0] || null, round: window.__roundAt - window.__playAt, main: passes.reduce((a, x) => a + x.ms, 0), worst: Math.max(0, ...passes.map(x => x.ms)), jobs, kept, light: B ? { probes: B.probes, texels: B.texels } : null, backend: window.__hd?.info?.backend };
        }, id);
        const n = re => Object.entries(r.jobs).reduce((a, [key, c]) => a + (re.test(key) ? c : 0), 0);
        const made = { 'pieces of people sculpted': n(/^human-worker:(?!paint|shared)/), 'faces painted': n(/^human-worker:paint/), 'shared pictures painted': n(/^human-worker:shared/), 'creatures sculpted': n(/^creature-worker:/), 'textures baked': n(/^job-worker:recipe/), 'detail built': n(/^detail-worker:build/), 'light probes traced': r.light?.probes || 0, 'lightmap texels traced': r.light?.texels || 0 };
        const again = Object.entries(made).filter(e => e[1] > 0);
        console.log(`${id} ${r.backend || (gpu ? 'webgpu' : 'webgl')} launch ${k}: Play to round ${(r.round / 1000).toFixed(1)} s, making held the main thread ${(r.main / 1000).toFixed(1)} s (longest ${(r.worst / 1000).toFixed(1)} s)`);
        console.log(`   made: ${again.map(e => e[1] + ' ' + e[0]).join(', ') || 'nothing (all of it was kept)'} · sounds asked of the workers ${n(/^job-worker:sound/)} (kept in gs-sounds) · kept on the phone: ${Object.entries(r.kept).filter(e => e[1] > 0).map(e => e[0] + ' ' + e[1]).join(', ') || 'nothing'}`);
        if (r.start) console.log('   where the wait went: ' + r.start.parts.filter(p => p[1] >= 50).map(([k, ms, n, most]) => `${k} ${(ms / 1000).toFixed(1)} s (${n} frame${n === 1 ? '' : 's'}, longest ${(most / 1000).toFixed(1)} s)`).join(' · '));
        if (top) { console.log('   the main thread\'s own time (ms), heaviest first:'); for (const e of top) console.log('      ' + String(e[1]).padStart(6) + '  ' + e[0]); }
        for (const e of [...new Set(errs)].slice(0, 4)) console.log('   ! ' + e.slice(0, 200));
        all.push({ id, launch: k, gpu, ...r, made });
        if (k === runs && runs > 1 && again.length) { bad++; console.log(`FAIL ${id}: launch ${k} made again what an earlier launch should have kept: ${again.map(e => e[1] + ' ' + e[0]).join(', ')}`); }
      } catch (e) { bad++; console.log(`FAIL ${id} launch ${k}: ${String(e.message).split('\n')[0]}`); for (const x of [...new Set(errs)].slice(0, 4)) console.log('   ! ' + x.slice(0, 300)); }
      await ctx.close();
    }
    fs.rmSync(dir, { recursive: true, force: true });
  }
  server.httpServer.close();
  if (json) fs.writeFileSync(json, JSON.stringify(all, null, 1));
  console.log(bad ? `second-start: ${bad} failed` : `second-start: ${ids.join(', ')} ok (a later launch made nothing again)`);
  process.exit(bad ? 1 : 0);
})();

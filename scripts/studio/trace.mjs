// The ray tracer's level under a streaming city (studio tool "trace"): the traced copy that ray traced reflections and
// traced bounce light send their rays through (src/kit/hd3d-gpu-trace.js, trace-scene.js, trace-build.js), kept up to
// date while a drive through a city adds the chunks ahead and lets go of the ones behind, cars move and parked cars are
// pushed into the traffic. It runs in node (no browser, no graphics chip: the blocks are made on this thread, where a
// page makes them in two workers) and says what keeping the copy up to date costs:
//   - how long the blocks took to make again (each time, and in all), and how much of the level was made again;
//   - what was sent to the graphics chip (as three sends it: the parts of a list marked, or all of it);
//   - how long a chunk that came into view was missing from the reflections;
//   - the triangles the copy holds, and its parts.
//
//   node scripts/studio.mjs trace                       a 20 s drive, the table
//   node scripts/studio.mjs trace secs=40 chunks=10    a longer drive through a bigger city (chunks: a side of the grid)
//   node scripts/studio.mjs trace --json               the numbers as JSON
//   node scripts/studio.mjs compare trace              main against here
import { fileURLToPath } from 'node:url';

const T = await import('three');
const { Tracer } = await import('../../src/kit/hd3d-gpu-trace.js');
const { traceReady } = await import('../../src/kit/trace-build.js');
const { rng } = await import('../../src/kit/math.js');

/** One drive. Returns its numbers. */
export async function drive({ secs = 20, chunks = 8, budget = 3e5, seed = 5 } = {}) {
  await traceReady;
  const R = rng(seed), scene = new T.Scene(), CH = 180, SPEED = 16, NEAR = 420, FAR = 520;
  const mat = c => new T.MeshStandardMaterial({ color: c }), mats = ['#8a7a6a', '#6a7a8a', '#9a8a70', '#505860'].map(mat), pave = mat('#777'), carM = mat('#c03020');
  const ground = new T.Mesh(new T.PlaneGeometry(CH * chunks * 1.5, CH * chunks * 1.5, 8, 8).rotateX(-Math.PI / 2), mat('#556'));
  ground.position.set(CH * chunks / 2, 0, 0); scene.add(ground);
  // a chunk: its buildings merged by material (a few meshes of thousands of triangles each, as gs.city makes them) and its pavement
  const chunkAt = (i, j) => {
    const g = new T.Group(), parts = mats.map(() => []);
    for (let b = 0; b < 14; b++) {
      const w = 14 + R() * 20, d = 14 + R() * 20, h = 8 + R() * 50, box = new T.BoxGeometry(w, h, d, 6, 10, 6);
      box.translate(R() * (CH - 40) + 20 - CH / 2, h / 2, R() * (CH - 40) + 20 - CH / 2); parts[b % mats.length].push(box);
    }
    parts.forEach((list, k) => { if (!list.length) return; const m = new T.Mesh(merge(list), mats[k]); g.add(m); });
    g.add(new T.Mesh(new T.PlaneGeometry(CH, CH, 4, 4).rotateX(-Math.PI / 2).translate(0, .15, 0), pave));
    g.position.set(i * CH, 0, (j - chunks / 2) * CH); return g;
  };
  const merge = list => {
    let nv = 0, ni = 0; for (const b of list) { nv += b.attributes.position.count; ni += b.index.count; }
    const P = new Float32Array(nv * 3), N = new Float32Array(nv * 3), I = new Uint32Array(ni); let v = 0, k = 0;
    for (const b of list) { P.set(b.attributes.position.array, v * 3); N.set(b.attributes.normal.array, v * 3); for (const x of b.index.array) I[k++] = x + v; v += b.attributes.position.count; }
    const g = new T.BufferGeometry(); g.setAttribute('position', new T.BufferAttribute(P, 3)); g.setAttribute('normal', new T.BufferAttribute(N, 3)); g.setIndex(new T.BufferAttribute(I, 1)); return g;
  };
  const carG = new T.BoxGeometry(1.9, 1.4, 4.4, 4, 3, 6), cars = [], parked = [];
  for (let i = 0; i < 24; i++) { const c = new T.Mesh(carG, carM); c.userData.moves = true; c.userData.lane = (i % 4 - 1.5) * 4; c.userData.v = 8 + R() * 10; c.position.set(R() * CH * chunks, .7, c.userData.lane); scene.add(c); cars.push(c); }
  for (let i = 0; i < 30; i++) { const c = new T.Mesh(carG, carM); c.position.set(i * CH * chunks / 30, .7, 10 + (i % 2) * 2); scene.add(c); parked.push(c); }
  const tr = new Tracer(null, scene, { budget });
  // three's sending, as a render would do it: a list marked since the last one goes whole, or only the parts marked
  const seenVer = new WeakMap(); let sentFrame = 0;
  const render = () => {
    sentFrame = 0; const A = tr.A; if (!A) return;
    for (const k in A) { const a = A[k]; if (seenVer.get(a) === a.version) continue; seenVer.set(a, a.version); sentFrame += a.updateRanges.length ? a.updateRanges.reduce((n, r) => n + r.count * a.array.BYTES_PER_ELEMENT, 0) : a.array.byteLength; a.clearUpdateRanges(); }
  };
  // the time spent putting new blocks on the lists (on the page's own thread), and making them (in workers on a page)
  let installMs = 0, installMax = 0; const inst = tr.install.bind(tr); tr.install = (...a) => { const t = performance.now(); try { return inst(...a); } finally { const d = performance.now() - t; installMs += d; installMax = Math.max(installMax, d); } };
  const builds = []; let lastB = 0;
  const live = new Map(), wait = [];   // chunk key -> group; chunks waiting to be traced: { g, at }
  const out = { frames: 0, sent: 0, sentMax: 0, missing: [], frameMs: [], chunksIn: 0, chunksOut: 0, pushed: 0 };
  const t0 = performance.now(), dt = 1 / 60;
  for (let f = 0, t = 0; t < secs; f++, t += dt) {
    const x = t * SPEED;
    // the city: one chunk a frame at most comes in (nearest first), one a frame goes
    if (f % 4 === 0) {
      let best = null, bd = Infinity;
      for (let i = 0; i < chunks; i++) for (let j = 0; j < chunks; j++) { const k = i + ',' + j, d = Math.hypot(i * CH - x, (j - chunks / 2) * CH); if (!live.has(k) && d < NEAR && d < bd) { bd = d; best = [i, j, k]; } }
      if (best) { const g = chunkAt(best[0], best[1]); scene.add(g); live.set(best[2], g); wait.push({ g, at: f }); out.chunksIn++; }
      for (const [k, g] of live) { const [i, j] = k.split(',').map(Number); if (Math.hypot(i * CH - x, (j - chunks / 2) * CH) > FAR) { g.removeFromParent(); live.delete(k); out.chunksOut++; break; } }
    }
    for (const c of cars) { c.position.x += c.userData.v * dt; if (c.position.x > CH * chunks) c.position.x = 0; }
    // now and then a parked car is pushed out into the road
    if (f % 90 === 45 && parked.length) { const c = parked.shift(); c.position.z -= 3; out.pushed++; }
    scene.updateMatrixWorld();
    const a = performance.now(); tr.frame(a, () => null); out.frameMs.push(performance.now() - a);
    await new Promise(r => setImmediate(r));
    render(); out.sent += sentFrame; out.sentMax = Math.max(out.sentMax, sentFrame);
    if (tr.info.builds !== lastB) { lastB = tr.info.builds; builds.push({ ms: tr.info.ms, made: tr.info.made ?? null, kb: tr.info.kb ?? null }); }
    for (let i = wait.length - 1; i >= 0; i--) { const w = wait[i], ms = w.g.children; if (!w.g.parent) { wait.splice(i, 1); continue; } if (ms.every(m => m.userData.gsTraced)) { out.missing.push(f - w.at); wait.splice(i, 1); } }
    out.frames++;
    // (paced to 60 frames a second, as a page is: the wait between makes of the still things goes by the clock)
    const due = t0 + (f + 1) * 1000 / 60, now = performance.now(); if (due > now) await new Promise(r => setTimeout(r, due - now));
  }
  for (const w of wait) out.missing.push(out.frames - w.at);
  const sum = a => a.reduce((n, v) => n + v, 0), pct = (a, p) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.min(s.length - 1, Math.floor(s.length * p))] : 0; };
  const r = {
    secs, frames: out.frames, chunksIn: out.chunksIn, chunksOut: out.chunksOut, pushed: out.pushed,
    builds: builds.length, buildMs: Math.round(sum(builds.map(b => b.ms))), buildMax: Math.max(0, ...builds.map(b => b.ms)), buildMedian: pct(builds.map(b => b.ms), .5),
    installMs: Math.round(installMs), installMax: +installMax.toFixed(1),
    sentMB: +(out.sent / 1048576).toFixed(1), sentMaxMB: +(out.sentMax / 1048576).toFixed(2),
    missingFrames: { median: pct(out.missing, .5), p90: pct(out.missing, .9), max: Math.max(0, ...out.missing) },
    frameMs: { median: +pct(out.frameMs, .5).toFixed(2), p99: +pct(out.frameMs, .99).toFixed(2) },
    tris: tr.info.tris, was: tr.info.was, things: tr.info.things, movers: tr.info.movers, parts: tr.info.parts ?? 1, mb: tr.info.mb, lists: tr.info.lists, packs: tr.info.packs ?? null,
  };
  tr.dispose();
  return r;
}

export function table(r) {
  return [
    `a ${r.secs} s drive: ${r.chunksIn} chunks came into view and ${r.chunksOut} went, ${r.pushed} parked cars pushed into the road`,
    `level made again ${r.builds} times: ${r.buildMs} ms in all (median ${r.buildMedian} ms, longest ${r.buildMax} ms; a page makes them in workers)`,
    `new blocks onto the lists: ${r.installMs} ms in all on the page's own thread, longest ${r.installMax} ms`,
    `sent to the graphics chip: ${r.sentMB} MB in all, at most ${r.sentMaxMB} MB in one frame`,
    `a chunk missing from reflections after it came into view: median ${r.missingFrames.median} frames, 90% within ${r.missingFrames.p90}, longest ${r.missingFrames.max}`,
    `the tracer's own frame: median ${r.frameMs.median} ms, 99% within ${r.frameMs.p99} ms`,
    `at the end: ${r.tris} triangles (${r.was} before simplifying) of ${r.things} things, ${r.movers} moving, in ${r.parts} part(s); ${r.mb} MB on the chip; lists made ${r.lists} times${r.packs != null ? `, packed again ${r.packs} times` : ''}`,
  ].join('\n');
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const argv = process.argv.slice(2), kv = Object.fromEntries(argv.filter(a => a.includes('=')).map(a => a.split('=')));
  const r = await drive({ secs: +(kv.secs || 20), chunks: +(kv.chunks || 8), budget: +(kv.budget || 3e5), seed: +(kv.seed || 5) });
  console.log(argv.includes('--json') ? JSON.stringify(r) : table(r));
  process.exit(0);
}

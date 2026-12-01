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
//   node scripts/studio.mjs trace --warps             the traced bounce light's rays in the city, walked as the chip walks
//                                                     them: how much of each group of 32 or 64 a ray's walk keeps busy,
//                                                     with the rays laid out a probe's side by side and sorted by their way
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

/**
 * The bounce light's rays (hd3d-gpu-bounce.js) from a grid of probes in the drive's city, each walked through the
 * tracer's lists as the shader walks them, counting the boxes and triangles it tests. A chip runs pixels in groups (a
 * warp: 32, or 64 on some), each group as long as its longest walk; so a group's cost is its longest walk times its
 * size, and the share of that the walks fill is how busy the group was. Laid out as a probe's rays side by side (as
 * before) and sorted by their way (8 x 8 squares of one way from 64 probes), for groups of 8 x 4 and 8 x 8 pixels.
 */
export async function warps({ chunks = 6, seed = 5, rays = 64, batch = 96, spacing = 4, res = [16, 6, 16] } = {}) {
  await traceReady;
  const R0 = rng(seed), scene = new T.Scene(), CH = 180, mats = ['#8a7a6a', '#6a7a8a', '#9a8a70'].map(c => new T.MeshStandardMaterial({ color: c }));
  scene.add(new T.Mesh(new T.PlaneGeometry(CH * chunks, CH * chunks, 8, 8).rotateX(-Math.PI / 2), mats[0]));
  for (let k = 0; k < chunks * chunks * 14; k++) { const w = 14 + R0() * 20, d = 14 + R0() * 20, h = 8 + R0() * 50, m = new T.Mesh(new T.BoxGeometry(w, h, d, 6, 10, 6), mats[k % 3]); m.position.set((R0() - .5) * CH * chunks, h / 2, (R0() - .5) * CH * chunks); scene.add(m); }
  scene.updateMatrixWorld();
  const tr = new Tracer(null, scene, { budget: 3e5 });
  for (let i = 0; i < 600 && !(tr.info.builds && !tr.info.busy); i++) { tr.frame(performance.now() + 1e6, () => null); await new Promise(r => setTimeout(r, 1)); }
  const N = tr.A.nodes.array, F = tr.F.nodes, I = tr.A.index.array, A = tr.F.attrs, TU = tr.A.tf.array, TF = tr.F.tf;
  // a walk, counting its steps (boxes tested and triangles tested): the shader's, here
  const walk = (ro, rd) => {
    let best = 1e9, steps = 0;
    const box = (w, o, d) => { steps++; let t0 = 0, t1 = best; for (let a = 0; a < 3; a++) { const lo = (F[w + a] - o[a]) / d[a], hi = (F[w + 3 + a] - o[a]) / d[a]; t0 = Math.max(t0, Math.min(lo, hi)); t1 = Math.min(t1, Math.max(lo, hi)); } return t0 <= t1; };
    const tri = (i, o, d) => {
      steps++; const a = I[i * 3] * 8, b = I[i * 3 + 1] * 8, c = I[i * 3 + 2] * 8, e1 = [A[b] - A[a], A[b + 1] - A[a + 1], A[b + 2] - A[a + 2]], e2 = [A[c] - A[a], A[c + 1] - A[a + 1], A[c + 2] - A[a + 2]];
      const px = d[1] * e2[2] - d[2] * e2[1], py = d[2] * e2[0] - d[0] * e2[2], pz = d[0] * e2[1] - d[1] * e2[0], det = e1[0] * px + e1[1] * py + e1[2] * pz; if (Math.abs(det) < 1e-12) return;
      const tx = o[0] - A[a], ty = o[1] - A[a + 1], tz = o[2] - A[a + 2], u = (tx * px + ty * py + tz * pz) / det; if (u < 0 || u > 1) return;
      const qx = ty * e1[2] - tz * e1[1], qy = tz * e1[0] - tx * e1[2], qz = tx * e1[1] - ty * e1[0], v = (d[0] * qx + d[1] * qy + d[2] * qz) / det; if (v < 0 || u + v > 1) return;
      const t = (e2[0] * qx + e2[1] * qy + e2[2] * qz) / det; if (t > 1e-6 && t < best) best = t;
    };
    const block = (root, o, d) => { const st = [root]; while (st.length) { const n = st.pop(), w = n * 16, x = N[w + 13]; if (x >>> 16 === 0xFFFF) { for (let i = N[w + 12]; i < N[w + 12] + (x & 0xFFFF); i++) tri(i, o, d); continue; } if (box(w, o, d)) st.push(n + 1); if (box(w + 6, o, d)) st.push(n + N[w + 12]); } };
    const st = [0];
    while (st.length) { const n = st.pop(), w = n * 16, x = N[w + 13]; if (x >>> 24 === 0xFF) { const t = (x & 0xFFFFFF) * 36; if (!TU[t + 32]) continue; const m = TF.subarray(t + 16, t + 32); block(N[w + 12], [m[0] * ro[0] + m[4] * ro[1] + m[8] * ro[2] + m[12], m[1] * ro[0] + m[5] * ro[1] + m[9] * ro[2] + m[13], m[2] * ro[0] + m[6] * ro[1] + m[10] * ro[2] + m[14]], [m[0] * rd[0] + m[4] * rd[1] + m[8] * rd[2], m[1] * rd[0] + m[5] * rd[1] + m[9] * rd[2], m[2] * rd[0] + m[6] * rd[1] + m[10] * rd[2]]); continue; } if (box(w, ro, rd)) st.push(n + 1); if (box(w + 6, ro, rd)) st.push(n + N[w + 12]); }
    return steps;
  };
  // the probes' rays as hd3d-gpu-bounce.js sends them: fib(i) from the middle of each probe's cell, a batch at a time
  const [nx, ny, nz] = res, G = 2.399963, dir = i => { const z = 1 - (2 * i + 1) / rays, s2 = Math.sqrt(Math.max(0, 1 - z * z)), a = i * G; return [s2 * Math.cos(a), z, s2 * Math.sin(a)]; };
  const at = p => [(p % nx - nx / 2 + .5) * spacing, (Math.floor(p / (nx * nz)) + .5) * spacing, (Math.floor(p / nx) % nz - nz / 2 + .5) * spacing];
  const sw = rays / 8, sortedRay = (x, y) => { const n = ((y >> 3) * sw + (x >> 3)) * 64 + (y & 7) * 8 + (x & 7); return [Math.floor(n / batch), n % batch]; };
  const out = {}, total = nx * ny * nz;
  for (const [name, layout] of [['side by side', (x, y) => [x, y]], ['sorted by way', sortedRay]]) {
    const r = {};
    for (const [gw, gh] of [[8, 4], [8, 8]]) {
      let work = 0, cost = 0;
      for (let start = 0; start < total; start += batch * 4) {
        const cnt = new Float64Array(rays * batch);
        for (let y = 0; y < batch; y++) for (let x = 0; x < rays; x++) { const [i, b] = layout(x, y); cnt[y * rays + x] = walk(at((start + b) % total), dir(i)); }
        for (let ty = 0; ty < batch; ty += gh) for (let tx = 0; tx < rays; tx += gw) { let mx = 0, s3 = 0; for (let y = ty; y < ty + gh; y++) for (let x = tx; x < tx + gw; x++) { const v = cnt[y * rays + x]; s3 += v; if (v > mx) mx = v; } work += s3; cost += mx * gw * gh; }
      }
      r[`groups of ${gw * gh}`] = { busy: +(work / cost).toFixed(3), cost };
    }
    out[name] = r;
  }
  out.gain = Object.fromEntries(Object.keys(out['side by side']).map(k => [k, +(out['side by side'][k].cost / out['sorted by way'][k].cost).toFixed(2)]));
  out.level = { tris: tr.info.tris, parts: tr.info.parts };
  tr.dispose();
  return out;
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
  if (argv.includes('--warps')) { const w = await warps({ spacing: +(kv.spacing || 4) }); console.log(argv.includes('--json') ? JSON.stringify(w) : JSON.stringify(w, null, 1)); process.exit(0); }
  const r = await drive({ secs: +(kv.secs || 20), chunks: +(kv.chunks || 8), budget: +(kv.budget || 3e5), seed: +(kv.seed || 5) });
  console.log(argv.includes('--json') ? JSON.stringify(r) : table(r));
  process.exit(0);
}

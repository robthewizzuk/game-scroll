// Engine test scenes, for the phone test tour (src/tour.js; QA panel › Phone test tour › Engine test
// scenes). The Next Gen engine's detail systems (cluster detail, detail for copies, real surface detail,
// hiding what is behind other things, shadows in tiles, crowds, ground that takes marks, smoke and fire that flow, land with cliffs and caves, ray traced reflections, smaller meshes, people that move, people close up) are checked on a build machine's software renderer, which can count triangles and compare pictures but
// says nothing about a phone's graphics chip. This flies through a heavy scene for each (src/detail-scenes.js)
// with the system off and then on, on the phone in your hand, and gives one report to copy.
//
// How a run is made comparable:
//  - The feed is emptied and the scenes draw on a canvas of their own over the app, with the 3D canvas
//    under it as on a game's card, so the picture takes the same road to the screen as a game's.
//  - Quality is pinned (the tier this class of phone starts on, full resolution), so neither run can
//    trade sharpness for speed.
//  - Before a run is timed, whatever the system has to build is waited for (and its time is told), and
//    the whole flight is flown once quickly so its shaders are built.
//  - Each run flies the same path by the clock, so a slow run and a fast one see the same things. Time
//    spent in another app is left out of the clock; a slow frame, however long, is a frame.
//
// Ray tracing alone (runScenes({ traced: true }); the tour's "Ray tracing only" choice) flies just the hall: no
// reflections, reflections from the screen and ray traced, so a phone can time ray tracing in a few minutes.
//
// GSSR alone (runScenes({ gssr: true }); the tour's "GSSR upscaling" choice) flies two scenes with their systems on,
// once for each of GSSR's parts switched off in turn (GSSR_RUNS), and tells what each part costs the chip.
import gs, { loadParts } from './gamescroll.js';
import { ownedBy, release } from './kit/cleanup.js';
import { power } from './kit/power.js';
import { screenHz, phoneClass, evenRate } from './kit/speed.js';
import { webgpu, gpuFacts, gpuLosses, gpuWait } from './kit/gpu.js';
import { PROF, take, builtSince } from './kit/prof.js';
import { SCENES } from './detail-scenes.js';
import { summarise, phone, powerNow, head, guestApi } from './tour.js';

const frame = () => new Promise(r => requestAnimationFrame(r));
const mean = a => a.length ? a.reduce((s, v) => s + v, 0) / a.length : 0;
const num = n => Math.round(n).toLocaleString('en-GB');
const FEW = 4, LONGEST = 4;   // a run times at least FEW frames, flying on to LONGEST times its seconds for them (see fly())
const secs = ms => ms < 950 ? `${Math.round(ms)} ms` : `${(ms / 1000).toFixed(1)} s`;
const TIER = ['low', 'medium', 'high', 'ultra'], STOP = {};   // STOP: thrown out of a build's wait when Stop is pressed
const FREEZE_MS = 70;   // (a freeze: the line src/perf.js and the tour draw)
// the scripts that held a frame up, as the browser tells them (long animation frames; where it does not, none are told)
const loafs = [];
let loafSeen = null;
function watchLoafs() {
  if (loafSeen || typeof PerformanceObserver !== 'function') return;
  try { loafSeen = new PerformanceObserver(l => { for (const e of l.getEntries()) { loafs.push(e); if (loafs.length > 80) loafs.shift(); } }); loafSeen.observe({ type: 'long-animation-frame', buffered: false }); } catch (_) { loafSeen = null; }
}
// the longest script the browser saw run between two times, in ms (0: none told)
function scriptIn(t0, t1) {
  let ms = 0;
  for (const e of loafs) if (e.startTime + e.duration >= t0 && e.startTime <= t1) for (const sc of e.scripts || []) ms = Math.max(ms, sc.duration || 0);
  return ms;
}
// the scenes ray tracing is set against reflections from the screen and none in (the tour's "Ray tracing only")
const TRACE_SCENES = ['hall'];
// the hair alone, its strands at each share a tier draws (the tour's "Hair only"): not one of the engine test scenes
const HAIR_SCENES = ['hair'];
// (scenes that prove one thing, flown by name only: node scripts/scene-probe.cjs --q "scene=stick&mode=side")
const PROOF_SCENES = ['stick'];
// The scenes GSSR is timed in: thin leaves, and houses with shadows (Rob's Fold, 2026-11-22: the upscale 5.3 of the
// forest's 12.6 ms and 6.4 of the town's 15.6).
const GSSR_SCENES = ['forest', 'town'];
// GSSR's runs: the 3D kit's switches for each (put back after; a part switched off is left out of the shaders, not
// multiplied by nothing: sgsr2.js s2Shape). The first is what games have (the hand-written blend: the learned one
// was dropped, Rob 2026-11-23), and each of the next two differs from it by one part. sgsrFsr's digits: sgsr2.js FSR_X.
const GSSR_RUNS = [
  { key: 'games', name: 'GSSR as games have it', hd: {} },
  { key: 'plainread', name: 'or history read plainly', hd: { sgsrFsr: [0, 0, 0, 0, 0, 1, 1, 0] } },
  { key: 'noflicker', name: 'or no flicker hold', hd: { sgsrFsr: [0, 0, 0, 0, 0, 0, 0, 1] } },
  { key: 'qualcomm', name: 'Qualcomm\'s SGSR 2', hd: { sgsrTune: false } },
  { key: 'off', name: 'no GSSR, stretched', hd: { upscale: false } },
];
const GSSR_HD = ['gssrNet', 'sgsrFsr', 'sgsrTune', 'upscale'];
/**
 * Runs the scenes. driver: the feed (src/main.js). Options: seconds (of flight for each run, 20), size
 * (1: the full scenes; the app's own check runs small ones), only (scene keys), traced (only the ray tracing scenes,
 * TRACE_SCENES, unless only says), hair (only the hair scene, HAIR_SCENES: not in the full tour), gssr (GSSR's runs, GSSR_RUNS, in place of each system off and on; GSSR_SCENES
 * unless only says), onStep({ i, n, game: { title }, what })
 * and onPlay({ played }) for a progress display, signal ({ stop: true } ends it).
 * Gives the result, with its report as .text.
 */
export async function runScenes(driver, { seconds = 20, size = 1, only = null, onStep = null, onPlay = null, signal = {}, traced = false, gssr = false, hair = false } = {}) {
  gssr = !!gssr; hair = !!hair && !gssr; traced = !!traced && !gssr && !hair;
  const t0 = Date.now(), list = SCENES.filter(s => only ? only.includes(s[0]) : gssr ? GSSR_SCENES.includes(s[0]) : hair ? HAIR_SCENES.includes(s[0]) : traced ? TRACE_SCENES.includes(s[0]) : !HAIR_SCENES.includes(s[0]) && !PROOF_SCENES.includes(s[0])), stopped = () => !!signal.stop;
  const out = { kind: 'scenes', traced, gssr, hair, at: new Date().toISOString(), seconds, size, asked: list.length, scenes: [], stopped: false };
  out.phone = await phone(); out.powerBefore = powerNow();
  await loadParts(['hd', 'props', 'models', 'poses', 'outdoors', 'sky', 'gas', 'city', 'fx3d', 'THREE']);
  // (the app starts WebGPU on the first Play of a 3D game, not as the 3D parts load: main.js GPU_AT_PLAY. A tour run
  // before any 3D game was played drew every scene with WebGL, with no chip times: Rob's Fold, 2026-11-22, GSSR's runs)
  await gpuWait();
  const { HD } = await import('./kit/hd3d.js');
  // the stage: a canvas over the whole app, as a card's is over its 3D picture
  const stage = document.createElement('div'); stage.className = 'tour-stage';
  const canvas = document.createElement('canvas'); stage.appendChild(canvas); document.body.appendChild(stage);
  const ctx = canvas.getContext('2d');
  let W = 1, H = 1, sized = false;
  const resized = () => { sized = false; };
  const fit = () => {
    const w = Math.max(1, stage.clientWidth), h = Math.max(1, stage.clientHeight), k = Math.min(2.5, devicePixelRatio || 1), pw = Math.round(w * k), ph = Math.round(h * k);
    if (canvas.width !== pw || canvas.height !== ph) { canvas.width = pw; canvas.height = ph; }
    W = w; H = h; ctx.setTransform(k, 0, 0, k, 0, 0); sized = true;
  };
  const was = { force: HD.force, hd: Object.fromEntries(GSSR_HD.map(k => [k, HD[k]])), auto: HD.autoRelief };
  const hdBack = () => { for (const k of GSSR_HD) HD[k] = was.hd[k]; };
  let S = null, hid = false, lossN = gpuLosses().n;   // (lossN: the graphics chips lost before the tour, gpu.js)
  const hide = () => { if (document.visibilityState !== 'visible') hid = true; };   // the phone went to another app (see fly())
  const draw = () => { if (stopped()) throw STOP; if (!sized) fit(); S.v.render(ctx, W, H); return frame(); };
  // one timed run along the path
  // (rate: drawn on that beat as the app draws a game, main.js: a frame due every 1/rate s, a refresh between two left
  // undrawn; none: at every refresh the screen gives)
  const fly = async (rate = 0) => {
    const step = rate ? 1000 / evenRate(screenHz(), rate) : 0, rf = 1000 / screenHz();
    const dts = [], cpu = [], tris = [], calls = [], chip = [], by = {}, steps = {}, budget = step || rf;
    let nextAt = 0;
    const beat = async () => { if (step) for (let n = performance.now(); ; n = await frame()) if (n >= nextAt - .4 * rf) { nextAt = n - nextAt > step ? n + step : nextAt + step; break; } return draw(); };
    // each freeze put down to what held it: the 3D kit's own code (and the part most of it went in), other code (a script the
    // browser saw run long), or neither, the code done long before the frame came: the chip, or the phone
    const frz = { n: 0, kit: 0, other: 0, chip: 0, built: 0, parts: {}, done: 0 }, one = {}, began = HD.info.backend;
    let last = 0, seen = null, away = 0;
    HD.info.gpuMs = null; hid = false;
    // the engine's code by part (prof.js), for each frame timed: on for the run, as it was afterwards
    const codeBy = {}, profWas = PROF.on; let codeN = 0; PROF.on = true; take();
    const start = performance.now();
    try { for (;;) {
      const t = (performance.now() - start - away) / 1000;
      // (a run too slow for FEW frames in its time, a build machine drawing in software, flies on to LONGEST times it)
      if (t >= seconds && (dts.length >= FEW || t >= seconds * LONGEST) || stopped()) break;
      S.path(t, S.v.cam); const now = await beat();
      const I = HD.info;
      if (last) {
        const dt = now - last;
        // The phone went to another app: that gap is nobody's frame. It is told by the page having been hidden,
        // not by how long the gap was: a frame that takes over half a second is a slow frame, and where every
        // frame did (a build machine drawing a big picture) the clock stood still and the run never ended.
        let counted = false;
        if (hid || document.visibilityState !== 'visible') away += dt;
        else {
          dts.push(dt);
          cpu.push(I.cpu); tris.push(I.tris); calls.push(I.calls);
          for (const k in one) one[k] = 0; take(one); for (const k in one) codeBy[k] = (codeBy[k] || 0) + one[k]; codeN++; counted = true;
          if (dt >= FREEZE_MS) {
            frz.n++; if (builtSince(last).length) frz.built++;
            if (I.cpu >= dt * .5) { frz.kit++; let big = '', ms = 0; for (const k in one) if (k.startsWith('3D') && one[k] > ms) { ms = one[k]; big = k; } if (big) frz.parts[big] = (frz.parts[big] || 0) + 1; }
            else if (scriptIn(last, now) >= dt * .5) frz.other++;
            else { frz.chip++; frz.done += I.cpu; }
          }
          if (I.gpuMs != null && I.gpuMs !== seen && t > .5) { chip.push(seen = I.gpuMs); for (const k in I.gpuParts || {}) by[k] = (by[k] || 0) + I.gpuParts[k]; for (const k in I.gpuSteps || {}) steps[k] = (steps[k] || 0) + I.gpuSteps[k]; }
        }
        if (!counted) take();   // (the code's time is a timed frame's: one not timed counts for nothing)
      } else take();
      hid = false; last = now; onPlay?.({ played: t });
    } } finally { PROF.on = profWas; take(); }
    const I = HD.info;
    for (const k in by) by[k] /= chip.length;
    for (const k in steps) steps[k] /= chip.length;
    for (const k in codeBy) codeBy[k] /= codeN || 1;
    const res = { ...summarise(dts, cpu, budget), frz, began, chip: chip.length ? mean(chip) : null, chipBy: chip.length ? by : null, chipSteps: chip.length ? steps : null, codeBy: codeN ? codeBy : null, tris: mean(tris), calls: mean(calls), backend: I.backend, why: I.webgl || '', rw: I.rw, rh: I.rh, ow: I.ow, oh: I.oh, upscaled: I.upscaled, heat: power.heat };
    return res;
  };
  try {
    HD.force = phoneClass() === 'low' ? 1 : 2; out.tier = HD.force;
    HD.autoRelief = false;   // (each scene sets one system against itself: surfaces made by themselves would be built in the background of every run; the village turns it on for its own)
    document.body.classList.add('touring'); addEventListener('resize', resized); document.addEventListener('visibilitychange', hide);
    driver.begin(guestApi); driver.clear();
    const gpu = !!webgpu(), top = phoneClass() === 'top';
    out.gpu = gpuFacts(); watchLoafs(); lossN = gpuLosses().n;
    if (traced && !gpu) out.note = 'Ray tracing needs WebGPU, and this phone draws the 3D with WebGL here, so the hall was walked with no reflections and with reflections from the screen only.';
    const runsOf = key => gssr ? GSSR_RUNS.length : key === 'hair' ? 4 : key === 'forest' && gpu ? 4 : key === 'town' || key === 'coast' || ((key === 'yard' || key === 'hall' || key === 'square') && gpu) ? 3 : 2, runs = list.reduce((n, s) => n + runsOf(s[0]), 0);
    let done = 0;
    for (const [key, name, what, make] of list) {
      if (stopped()) break;
      const res = { key, name, what, modes: [], error: '' }, token = {}, first = done;
      out.scenes.push(res);
      const say = (mode, doing) => onStep?.({ i: Math.min(done, runs - 1), n: runs, game: { title: mode ? `${name} · ${mode}` : name }, what: doing });
      try {
        say('', 'making the scene'); await frame(); await frame();   // (the bar says so before the long step)
        const tb = performance.now();
        S = ownedBy(token, () => make({ gs, HD, size, gpu, top, held: traced }));
        res.made = performance.now() - tb; res.holds = S.holds; res.pairs = gssr ? null : S.pairs || null; res.gssr = gssr;
        // GSSR's runs: the scene with its system on (its last mode, got ready once), then each run's switches. The
        // picture chain is built again by itself where a switch changes its shaders, in the frames flown before timing.
        let sys = null;
        const modes = gssr ? GSSR_RUNS.map(g => ({ key: g.key, name: g.name, enter: async d => {
          const e = sys ? {} : (sys = S.modes[S.modes.length - 1], await sys.enter(d) || {});
          hdBack(); Object.assign(HD, g.hd);
          return { build: e.build ?? null, note: e.note };
        } })) : S.modes.filter(m => !m.proof || only);   // (a mode that proves one thing is flown by name: scene-probe, or only)
        for (const m of modes) {
          if (stopped()) break;
          say(m.name, 'getting ready');
          const lost0 = gpuLosses().n;   // (a graphics chip lost from here on is this run's: gpu.js)
          const e = await m.enter(draw) || {};
          // the whole flight once, quickly, so every shader it needs is built before it is timed
          for (let i = 0; i < 45 && !stopped(); i++) { S.path(seconds * i / 45, S.v.cam); await draw(); }
          S.path(0, S.v.cam); for (let i = 0; i < 20 && !stopped(); i++) await draw();
          if (stopped()) break;
          say(m.name, '0 s');
          const run = await fly(m.rate || 0);
          // (a graphics chip lost in the run, and its new one still on its way: waited for and drawn on, so what the run says last is how it ended)
          if (gpuLosses().n > lost0) { for (const t1 = performance.now(); gpuLosses().mending && performance.now() - t1 < 20000 && !stopped();) await frame(); for (let i = 0; i < 8 && !stopped(); i++) { S.path(seconds, S.v.cam); await draw(); } }
          const L = gpuLosses(), lost = L.n - lost0;
          res.modes.push({ key: m.key, name: m.name, rate: m.rate || 0, build: e.build ?? null, made: e.made ?? null, note: e.note || '', tell: S.tell() || '', uncounted: !!S.uncounted?.(), lost, lostLast: lost ? L.last : null, ...run });
          done++;
        }
      } catch (e) { if (e !== STOP) { res.error = String(e?.stack || e?.message || e).split('\n').slice(0, 2).join(' '); console.error('engine test scene', key, e); } }
      finally { if (gssr) hdBack(); try { S?.dispose(); } catch (e) { console.warn('engine test scene', key, e); } release(token); S = null; done = first + runsOf(key); }
      await new Promise(r => setTimeout(r, 300));   // a breath between scenes: the last one's memory is let go
    }
  } finally {
    HD.force = was.force; HD.autoRelief = was.auto; if (gssr) hdBack(); removeEventListener('resize', resized); document.removeEventListener('visibilitychange', hide); stage.remove(); document.body.classList.remove('touring'); driver.end();
    out.stopped = stopped(); out.took = Math.round((Date.now() - t0) / 1000); out.powerAfter = powerNow();
    out.gpuOff = !!HD.info.gpuOff; out.traceOff = HD.info.traceOff || ''; { const L = gpuLosses(), n = L.n - lossN; out.losses = { n, last: n > 0 ? L.last : null }; }
  }
  out.text = scenesText(out);
  return out;
}
/* ---------- the report ---------- */
// how two numbers stand to each other, in words: k times `up` when a is the bigger, `down` when b is, `same` within 5%
const times = (a, b, up, down, same) => { if (!(a > 0 && b > 0)) return ''; const k = a / b, n = v => v.toFixed(v < 10 ? 1 : 0); return Math.abs(k - 1) < .05 ? same : k > 1 ? `${n(k)} times ${up}` : `${n(1 / k)} times ${down}`; };
// the chip's time by pass, biggest first: " (scene 6.1, AO 2.3, upscale 1.6, bloom 1.4, shadows 1.2, rest 0.8)"
const PASS = { scene: 'scene', shadows: 'shadows', ao: 'AO', bloom: 'bloom', finish: 'finishing', upscale: 'upscale', effects: 'effects', show: 'to screen', compute: 'compute' };
// The passes that do the same work in every run of a scene, whatever its system does: finishing the small picture, the
// upscale, the bloom and the last pass onto the screen (a fixed number of pixels each). A phone's chip runs at very
// different speeds from one run to the next (slower as it gets hot, and slower again while it waits on the code), and
// these slow down with it, so the chip's time for a frame measured against them is the frame's work at one speed.
// (Rob's Fold, 2026-11-13: bloom and the upscale kept to the same share of each other in all 27 runs while both took
// from one to four times as long.)
const STEADY = ['finish', 'upscale', 'bloom', 'show'];
/** How many of these passes' worth of time a frame took (null where the chip's time by pass is not told). */
export function chipWork(m) {
  if (m?.chip == null || !m.chipBy) return null;
  let s = 0; for (const k of STEADY) s += m.chipBy[k] || 0;
  return s > .2 ? m.chip / s : null;
}
// (steps: the steps inside a pass where the 3D kit names them, HD.info.gpuSteps: GSSR's, "upscale 5.3 [blend 4.1, motion 0.7, flicker hold 0.5]")
const STEP = { motion: 'motion', flicker: 'flicker hold', blend: 'blend', cut: 'cut check' };
function chipBy(by, steps = null) {
  if (!by) return '';
  const all = Object.entries(by).filter(([, v]) => v >= .05).sort((a, b) => b[1] - a[1]);
  const inside = k => { const st = Object.entries(steps || {}).filter(([n, v]) => n.startsWith(k + ':') && v >= .05).sort((a, b) => b[1] - a[1]); return st.length ? ` [${st.map(([n, v]) => `${STEP[n.slice(k.length + 1)] || n.slice(k.length + 1)} ${v.toFixed(1)}`).join(', ')}]` : ''; };
  return all.length ? ` (${all.map(([k, v]) => `${PASS[k] || k} ${v.toFixed(1)}${inside(k)}`).join(', ')})` : '';
}
/**
 * GSSR's work in a run: its passes' time against the finishing pass and the bloom, which do the same work in every one
 * of GSSR's runs (the small picture's pixels), so the speed the chip happened to run at drops out. null where the
 * chip's time by pass is not told, or the run had no GSSR.
 */
export function gssrWork(m) {
  const by = m?.chipBy, base = by ? (by.finish || 0) + (by.bloom || 0) : 0;
  return by?.upscale > 0 && base > .2 ? by.upscale / base : null;
}
// GSSR's runs of a scene, set against each other: each run's work, and what each part comes to of GSSR as games have it
function gssrLines(s) {
  const fair = m => m?.frames && !m.lost && !(m.began && m.backend !== m.began), of = k => { const m = s.modes.find(x => x.key === k); return fair(m) ? gssrWork(m) : null; };
  const runs = s.modes.filter(m => m.key !== 'off').map(m => [m.name, fair(m) ? gssrWork(m) : null]).filter(([, w]) => w != null);
  if (!runs.length) return s.modes.some(m => m.frames) ? ['  = GSSR\'s parts: not compared (this phone does not tell the chip\'s time by pass; the frame rates above are what is left to go by)'] : [];
  const lines = [`  = GSSR's work (its passes against finishing and bloom): ${runs.map(([n, w]) => `${n} ${w.toFixed(2)}`).join(' · ')}`];
  const g = of('games'), pct = v => `${Math.round(100 * v / g)}%`, bits = [];
  if (g) {
    for (const [k, name] of [['plainread', 'the sharp history read'], ['noflicker', 'the flicker hold']]) { const w = of(k); if (w) bits.push(`${name} ${pct(g - w)}`); }
    const q = of('qualcomm'); if (q) bits.push(`Qualcomm's SGSR 2 as it was would be ${pct(q)}`);
  }
  if (bits.length) lines.push(`  = of GSSR as games have it: ${bits.join(' · ')}`);
  return lines;
}
// the 3D kit's code by part, biggest first: " (scene pass 9.1, shadow maps 7.2, the rest 3.1, passes 1.2, detail 0.4)"
// (prof.js spans: '3D render' is the view's render, its own time what no part of it took)
function codeBy(by) {
  if (!by) return '';
  const all = Object.entries(by).filter(([k, v]) => k.startsWith('3D') && v >= .05).map(([k, v]) => [k === '3D render' ? 'the rest' : k.replace(/^3D: /, ''), v]).sort((a, b) => b[1] - a[1]);
  return all.length ? ` (${all.slice(0, 7).map(([k, v]) => `${k} ${v.toFixed(1)}`).join(', ')})` : '';
}
// a run's freezes and what held each: "14 freezes of 70 ms or more (12 with the code done in 9.1 ms: the chip, or the phone; 2 in the engine's code, most in shadow maps)"
function freezesSay(f) {
  const bits = [];
  if (f.chip) bits.push(`${f.chip} with the code done in ${(f.done / f.chip).toFixed(1)} ms: the chip, or the phone`);
  if (f.kit) { const big = Object.entries(f.parts).sort((a, b) => b[1] - a[1])[0]; bits.push(`${f.kit} in the engine's code${big ? `, most in ${big[0] === '3D render' ? 'the rest' : big[0].replace(/^3D: /, '')}` : ''}`); }
  if (f.other) bits.push(`${f.other} in other code`);
  if (f.built) bits.push(`shaders were built in ${f.built}`);
  return `${f.n} freeze${f.n === 1 ? '' : 's'} of ${FREEZE_MS} ms or more (${bits.join('; ')})`;
}
// a graphics chip lost during a run (gpu.js lostGPU): how often, what the browser said, and what drew afterwards
function lostSay(m) {
  const l = m.lostLast || {};
  return `THE GRAPHICS CHIP WAS LOST ${m.lost === 1 ? 'once' : m.lost + ' times'} in this run (${l.reason || 'unknown'}${l.message ? `: "${l.message}"` : ''}), ${m.backend === 'webgpu' ? 'and a new one was made' : 'and the 3D went to WebGL'}: its numbers are not a fair run`;
}
function modeLine(m) {
  const parts = [`${Math.round(m.fps)} fps`, `worst 1% ${Math.round(m.low)} fps`, `longest ${Math.round(m.worst)} ms`, m.chip != null ? `chip ${m.chip.toFixed(1)} ms${chipBy(m.chipBy, m.chipSteps)}` : 'chip time not told', `code ${m.work.toFixed(1)} ms${codeBy(m.codeBy)}`, m.uncounted ? `${num(m.calls)} draws (the chip picks the copies, so their triangles are not counted)` : `${num(m.tris)} triangles in ${num(m.calls)} draws`];
  if (m.build != null) parts.push(`ready in ${secs(m.build)}`);
  if (m.note) parts.push(m.note);
  if (m.tell) parts.push(m.tell);
  if (m.frz?.n) parts.push(freezesSay(m.frz));
  if (m.lost) parts.push(lostSay(m)); else if (m.began && m.backend !== m.began) parts.push(`drawn with ${m.backend === 'webgpu' ? 'WebGPU' : 'WebGL'} by the end`);
  if (m.heat) parts.push(m.heat > 1 ? 'phone hot' : 'phone warm');
  return `  ${m.name.padEnd(26)} ${parts.join(' · ')}`;
}
export function sceneLines(s, hz) {
  const lines = [`\n${s.name.toUpperCase()} · ${s.what}${s.holds ? ' · ' + s.holds : ''}${s.made != null ? ` · made in ${secs(s.made)}` : ''}`];
  if (s.error) lines.push(`  ERROR     ${s.error}`);
  for (const m of s.modes) lines.push(m.frames ? modeLine(m) : `  ${m.name.padEnd(26)} no frames timed`);
  if (s.gssr) return lines.concat(gssrLines(s));
  const of = k => s.modes.find(m => m.key === k);
  for (const [ka, kb, words] of s.pairs || [[s.modes[0]?.key, s.modes[1]?.key]]) {
    const a = of(ka), b = of(kb);
    if (!(a?.frames && b?.frames)) continue;
    // (a run that lost the graphics chip, or ended on the other way of drawing, is not that system's run: nothing to compare)
    const broke = [a, b].find(m => m.lost || (m.began && m.backend !== m.began)) || (a.backend !== b.backend ? b : null);
    if (broke) { lines.push(`  = ${words || `${b.name} against ${a.name}`}: not compared (${broke.lost ? 'the graphics chip was lost' : `the 3D was drawn with ${broke.backend === 'webgpu' ? 'WebGPU' : 'WebGL'} by the end`} in the run "${broke.name}")`); continue; }
    const cap = a.rate && a.rate === b.rate ? Math.min(a.rate, hz) : hz, capped = Math.min(a.fps, b.fps) > cap * .95;
    const say = [capped ? (cap < hz ? `both keep ${cap} fps` : `both keep the screen's ${hz} Hz`) : times(b.fps, a.fps, 'the frame rate', 'slower', 'the same frame rate')];
    if (a.chip != null && b.chip != null) {
      say.push(times(a.chip, b.chip, 'less chip time', 'more chip time', 'the same chip time'));
      // the same at one speed of the chip: what the system itself costs or saves, with the phone's slowing down taken out
      const wa = chipWork(a), wb = chipWork(b), sa = wa && a.chip / wa, sb = wb && b.chip / wb;
      if (wa && wb) say.push(times(wa, wb, 'less chip work', 'more chip work', 'the same chip work') + (Math.abs(sb / sa - 1) > .15 ? ` (the chip ran ${times(sb, sa, 'slower', 'faster', '')} in this run: go by the work)` : ''));
    } else if (capped) say.push('this phone does not tell the chip\'s time, so the triangles are what is left to go by');
    if (!a.uncounted && !b.uncounted) say.push(times(a.tris, b.tris, 'fewer triangles', 'more triangles', 'the same triangles'));
    lines.push(`  = ${words || `${b.name} against ${a.name}`}: ${say.filter(Boolean).join(' · ')}`);
  }
  return lines;
}
// what the WebGPU device says of itself (gpu.js gpuFacts), why the chip's times are not told where they are not, the
// graphics chips lost in the tour, and ray tracing switched off after losing one (trace-guard.js)
export function gpuLine(t) {
  const g = t.gpu, yes = v => v ? 'yes' : 'no', L = t.losses, l = L?.last;
  const parts = [`WEBGPU: ${[g.vendor, g.arch].filter(Boolean).join(' ') || 'the chip gives no name'}`,
    `chip times ${!g.timing ? 'no: this chip does not offer them (timestamp-query)' : t.gpuOff ? 'no: left alone, they did not fit the frames (over twice a frame\'s own time)' : 'yes'}`,
    `half floats ${yes(g.f16)}`, `subgroups ${yes(g.subgroups)}`, `${g.fragLists} lists in a pixel shader (ray tracing needs 4)`, `${g.pixelBytes} bytes a pixel`];
  if (g.compat) parts.push('compatibility mode');
  if (L?.n) parts.push(`graphics chip lost ${L.n === 1 ? 'once' : L.n + ' times'} in this tour${l ? ` (the last: ${l.reason || 'unknown'}${l.message ? `: "${l.message}"` : ''}, ${l.backend === 'webgpu' ? `a new one in ${secs(l.ms)}` : l.backend === 'webgl' ? 'WebGL from then on' : l.backend === 'none' ? 'no 3D until the app starts again' : 'a new one on its way'})` : ''}`);
  if (t.traceOff === 'lost') parts.push('ray tracing lost the graphics chip, so it is off until the app starts again, and by itself until the app is updated');
  else if (t.traceOff === 'before') parts.push('ray tracing lost the graphics chip in an earlier run of this build, so games keep to reflections from the screen (this test still tries it)');
  return parts.join(' · ');
}
/** The scenes' result as the text to copy. */
export function scenesText(t) {
  const m0 = t.scenes.flatMap(s => s.modes).find(m => m.frames), hz = t.phone.hz;
  const lines = head(t, t.gssr ? 'engine test scenes, GSSR' : t.hair ? 'engine test scenes, hair' : t.traced ? 'engine test scenes, ray tracing' : 'engine test scenes', t.stopped ? ` · STOPPED after ${t.scenes.length} of ${t.asked} scenes` : '');
  lines.push(m0 ? `PICTURE: ${m0.backend === 'webgpu' ? 'WebGPU' : 'WebGL' + (m0.why ? ` (${m0.why})` : '')} · quality ${TIER[t.tier] || t.tier}, pinned · 3D drawn at ${m0.rw} x ${m0.rh}, shown at ${m0.ow} x ${m0.oh}${m0.upscaled ? ` (${m0.upscaled === 'sgsr2' ? 'GSSR' : 'SGSR 1'})` : ''} · ${t.seconds} s a run${t.size !== 1 ? ` · scenes at ${t.size} of full size` : ''}`
    : 'PICTURE: no frames were timed');
  if (t.gpu) lines.push(gpuLine(t));
  if (t.note) lines.push(t.note);
  for (const s of t.scenes) lines.push(...sceneLines(s, hz));
  if (t.gssr) lines.push('\nGSSR is the engine\'s upscaler: the 3D is drawn small and GSSR makes the full-size picture from it and the frames before. Each scene is flown through the same way five times with its systems on, at a pinned quality: GSSR as games have it, then with one part off at a time (the history read plainly, no flicker hold), Qualcomm\'s SGSR 2 as it was before our changes, and no GSSR (the small picture stretched, which is what the frame costs without it). In a run\'s brackets, upscale is GSSR\'s passes, and in square brackets its steps: motion (where each small pixel was last frame), flicker hold (the brightness of the last frames), cut check (whether the history still fits the new frame) and blend (the full-size pass). GSSR\'s work: those passes\' time against finishing and bloom, which do the same work in every run, so a run in which the phone\'s chip ran slower or faster is compared at the same speed. The last line says what each part comes to as a share of GSSR as games have it. A part that is off is left out of the shaders, so its share is what leaving it out would save.');
  lines.push('\n' + (t.gssr ? '' : 'Each scene is flown through the same way with the system off, then on, at a pinned quality, so the runs can be compared. ') + 'A frame rate cannot go above the screen\'s rate' + (t.traced ? '; a run at 60 is drawn on a 60 a second beat, as the app draws a 3D game on a phone, and its freezes are the ones a game would have' : '') + '. chip: the graphics chip\'s time for a frame, where the phone tells it (WebGPU), and in brackets where it went: scene is the game\'s own things, shadows the shadow maps, AO the soft shading in corners, bloom the glow, finishing the pass that lays those on and grades the small picture, upscale the passes that make the full-size picture from it, reflections the passes that find what shiny things reflect (on the screen, or by sending rays through a copy of the scene), effects the other passes, to screen the last one. chip work: the chip\'s time measured against the passes that do the same work in every run (finishing, upscale, bloom, to screen), so a run in which the phone\'s chip slowed down (hot, or waiting on the code) is compared at the same speed; go by it where the two disagree. freezes: frames that took 70 ms or more, and what held each up: the engine\'s code (its own time for that frame was half the frame or more; with the part most went in), other code (a script the browser saw run that long), or neither: the code was done early and the frame came late all the same, which is the graphics chip or the phone itself. code: the time the engine\'s own code took to draw a frame, and in brackets where it went: scene pass is three\'s work on the game\'s things (finding what is in view, sorting, setting up each draw), shadow maps the same for the shadows, passes the full-screen passes after the scene, the rest the 3D kit\'s own steps that are not named. ready in: how long the system took to build what it needs (kept on the phone afterwards, so a second tour has it at once).');
  return lines.join('\n');
}

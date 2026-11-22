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
//    trade sharpness for speed. Frame generation is off: every frame timed is a real one.
//  - Before a run is timed, whatever the system has to build is waited for (and its time is told), and
//    the whole flight is flown once quickly so its shaders are built.
//  - Each run flies the same path by the clock, so a slow run and a fast one see the same things. Time
//    spent in another app is left out of the clock; a slow frame, however long, is a frame.
//
// Ray tracing alone (runScenes({ traced: true }); the tour's "Ray tracing only" choice) flies just the hall: no
// reflections, reflections from the screen and ray traced, so a phone can time ray tracing in a few minutes.
//
// Frame generation (runScenes({ framegen: true }); the tour's "Frame generation" choice) flies a few of the
// scenes with their system on, five ways: as many frames drawn as this class of phone draws a Next Gen game
// (60 a second on a top phone), 30 drawn and nothing made, and 30 drawn with the frames between made (30 → 60,
// what a phone's Auto does where a game can't hold 60): blended as before (the old order: the last real frame
// shown first and the made frame behind its own real frame on the chip), blended as now (the made frame first,
// on the real frame's refresh) and ahead. Each is paced as the app paces a game (src/main.js frame(): a real
// frame on a steady beat, and on the refreshes between, what speed.between shows), the screen is asked for the
// rate a game drawn that way would get, and frame generation is forced on or off for the run whatever Settings
// say. The report counts the pictures that reached a refresh, how many of them were drawn, the chip's time for
// each drawn frame with the frames made after it, each made frame's own time by step (HD.fgParts), and, from
// when the chip finished each picture's work (HD.fgDone), how many were ready for the next refresh and how
// evenly they could have reached the screen: so it says what a made frame costs, where, whether it comes in
// time, and whether frame generation pays.
import gs, { loadParts } from './gamescroll.js';
import { ownedBy, release } from './kit/cleanup.js';
import { power } from './kit/power.js';
import { speed, fpsFor, screenHz, phoneClass, onScreen } from './kit/speed.js';
import { screen as display } from './kit/screenrate.js';
import { webgpu, gpuFacts, gpuLosses } from './kit/gpu.js';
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
// the scenes frame generation is flown through: houses and shadows, people walking, thin leaves, smoke and fire
const FG_SCENES = ['town', 'square', 'forest', 'yard'];
// the scenes ray tracing is set against reflections from the screen and none in (the tour's "Ray tracing only")
const TRACE_SCENES = ['hall'];
// frame generation's five runs (a stand-in game definition each: fps its beat; hd: the 3D kit's switches for the
// run, put back after). The runs with frames made are 30 → 60, the one way a phone's Auto makes frames (Rob,
// 2026-11-15: 60 without frame generation, 30 with it where a game can't hold 60); until 2026-11-22 they were
// half the screen's rate with the rest made, 60 → 120 on a top phone, which no game there is given, and ran as
// 30 → 60 only when the phone happened to be warm. 'before' is blend in the old order (pace 'early'), 'blend' as
// games have it now (pace 'lead': hd3d-gpu.js GpuChain.realFrame).
function fgRuns() {
  return [
    { key: 'every', name: 'as many as it can', def: { frameGen: false } },   // (named by its beat once run: 60 drawn on a top phone)
    { key: 'half', name: '30 drawn, none made', def: { fps: 30, frameGen: false } },
    { key: 'before', name: '30 + 30 blended before', def: { fps: 30 }, force: 'blend', hd: { fgPace: 'early' } },
    { key: 'blend', name: '30 drawn, 30 blended', def: { fps: 30 }, force: 'blend', hd: { fgPace: 'lead' } },
    { key: 'ahead', name: '30 drawn, 30 ahead', def: { fps: 30 }, force: 'ahead' },
  ];
}
const FG_HD = ['fgPace', 'fgQuick', 'fgDrop', 'fgParts'];

/**
 * Runs the scenes. driver: the feed (src/main.js). Options: seconds (of flight for each run, 20), size
 * (1: the full scenes; the app's own check runs small ones), only (scene keys), traced (only the ray tracing scenes,
 * TRACE_SCENES, unless only says), onStep({ i, n, game: { title }, what })
 * and onPlay({ played }) for a progress display, signal ({ stop: true } ends it). framegen: frame generation's
 * runs instead of each system off and on (FG_SCENES unless only says); alternate: in those, every other refresh
 * is one between real frames, whatever the clock says (a test browser, whose frames come too slowly for a beat).
 * Gives the result, with its report as .text.
 */
export async function runScenes(driver, { seconds = 20, size = 1, only = null, onStep = null, onPlay = null, signal = {}, traced = false, framegen = false, alternate = false } = {}) {
  traced = !!traced && !framegen;
  const t0 = Date.now(), list = SCENES.filter(s => only ? only.includes(s[0]) : framegen ? FG_SCENES.includes(s[0]) : !traced || TRACE_SCENES.includes(s[0])), stopped = () => !!signal.stop;
  const out = { kind: 'scenes', framegen: !!framegen, traced, at: new Date().toISOString(), seconds, size, asked: list.length, scenes: [], stopped: false };
  out.phone = await phone(); out.powerBefore = powerNow();
  await loadParts(['hd', 'props', 'models', 'poses', 'outdoors', 'sky', 'gas', 'city', 'fx3d', 'THREE']);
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
  const was = { force: HD.force, fg: speed.forceFrameGen, hd: Object.fromEntries(FG_HD.map(k => [k, HD[k]])) };
  const hdBack = () => { for (const k of FG_HD) HD[k] = was.hd[k]; };
  let S = null, hid = false, lossN = gpuLosses().n;   // (lossN: the graphics chips lost before the tour, gpu.js)
  const hide = () => { if (document.visibilityState !== 'visible') hid = true; };   // the phone went to another app (see fly())
  const draw = () => { if (stopped()) throw STOP; if (!sized) fit(); S.v.render(ctx, W, H); return frame(); };
  // a refresh paced as the app paces a game (src/main.js frame()): a real frame when the game's beat is due, else
  // the moment frame generation has for it (speed.between: a made frame, the newest real one, or nothing new)
  const beat = async (pace, t) => {
    const now = await frame(); if (stopped()) throw STOP;
    const rf = 1000 / screenHz(), step = 1000 / fpsFor(pace.def);
    if (pace.alternate ? pace.n++ % 2 === 1 : pace.next && now < pace.next - .4 * rf) {
      const b = speed.between, k = b ? b(pace.alternate || now + 1.4 * rf >= pace.next, pace.alternate ? null : now) : false;
      return { now, real: false, pic: !!k };
    }
    pace.next = pace.next && now - pace.next <= step ? pace.next + step : now + step;
    speed.between = null;   // (the 3D kit sets it again while this frame draws)
    S.path(t, S.v.cam); if (!sized) fit(); S.v.render(ctx, W, H);
    // (pace lead with the chip behind: the made frame due on this refresh was not made, and the screen keeps what it showed)
    return { now, real: true, pic: !HD.info.fgHeld };
  };
  // one timed run along the path (pace: frame generation's runs, see beat())
  const fly = async (pace = null) => {
    const dts = [], cpu = [], tris = [], calls = [], chip = [], by = {}, gaps = [], made = [], real = [], easy = [], paces = {}, budget = 1000 / screenHz();
    // each freeze put down to what held it: the 3D kit's own code (and the part most of it went in), other code (a script the
    // browser saw run long), or neither, the code done long before the frame came: the chip, or the phone
    const frz = { n: 0, kit: 0, other: 0, chip: 0, built: 0, parts: {}, done: 0 }, one = {}, began = HD.info.backend;
    let last = 0, seen = null, away = 0, lastPic = 0, drawn = 0;
    // (frame generation's runs: every refresh's time, and each picture's work as the chip finishes it)
    const stamps = [], marks = [], doneWas = HD.fgDone; if (pace) HD.fgDone = m => { if (marks.length < 20000) marks.push(m); };
    HD.info.gpuMs = HD.info.madeMs = HD.info.fgEasy = null; hid = false;
    const drops0 = HD.info.fgDrops || 0;
    // the engine's code by part (prof.js), for each frame timed: on for the run, as it was afterwards
    const codeBy = {}, profWas = PROF.on; let codeN = 0; PROF.on = true; take();
    const start = performance.now();
    try { for (;;) {
      const t = (performance.now() - start - away) / 1000;
      // (a run too slow for FEW frames in its time, a build machine drawing in software, flies on to LONGEST times it)
      if (t >= seconds && (dts.length >= FEW || t >= seconds * LONGEST) || stopped()) break;
      let now, isReal = true, pic = true, counted = false;
      if (pace) ({ now, real: isReal, pic } = await beat(pace, t));
      else { S.path(t, S.v.cam); now = await draw(); }
      if (pace && stamps.length < 20000) stamps.push(now);
      const I = HD.info;
      if (last) {
        const dt = now - last;
        // The phone went to another app: that gap is nobody's frame. It is told by the page having been hidden,
        // not by how long the gap was: a frame that takes over half a second is a slow frame, and where every
        // frame did (a build machine drawing a big picture) the clock stood still and the run never ended.
        if (hid || document.visibilityState !== 'visible') { away += dt; lastPic = 0; }
        else {
          dts.push(dt);
          if (isReal) {
            drawn++; cpu.push(I.cpu); tris.push(I.tris); calls.push(I.calls); if (I.fgPace) paces[I.fgPace] = (paces[I.fgPace] || 0) + 1;
            for (const k in one) one[k] = 0; take(one); for (const k in one) codeBy[k] = (codeBy[k] || 0) + one[k]; codeN++; counted = true;
            if (dt >= FREEZE_MS && !pace) {
              frz.n++; if (builtSince(last).length) frz.built++;
              if (I.cpu >= dt * .5) { frz.kit++; let big = '', ms = 0; for (const k in one) if (k.startsWith('3D') && one[k] > ms) { ms = one[k]; big = k; } if (big) frz.parts[big] = (frz.parts[big] || 0) + 1; }
              else if (scriptIn(last, now) >= dt * .5) frz.other++;
              else { frz.chip++; frz.done += I.cpu; }
            }
            if (I.gpuMs != null && I.gpuMs !== seen && t > .5) {
              chip.push(seen = I.gpuMs); for (const k in I.gpuParts || {}) by[k] = (by[k] || 0) + I.gpuParts[k];
              if (I.gpuReal != null) real.push(I.gpuReal); if (I.madeMs != null) made.push(I.madeMs); if (I.fgEasy != null) easy.push(I.fgEasy);
            }
          }
          if (pic && lastPic) gaps.push(now - lastPic);
        }
      }
      if (pic) lastPic = now;
      if (!counted) take();   // (as the code's time is a drawn frame's: a made frame's, or one not timed, counts for nothing)
      hid = false; last = now; onPlay?.({ played: t });
    } } finally { PROF.on = profWas; take(); HD.fgDone = doneWas; }
    const I = HD.info;
    for (const k in by) by[k] /= chip.length;
    for (const k in codeBy) codeBy[k] /= codeN || 1;
    const res = { ...summarise(dts, cpu, budget), frz: pace ? null : frz, began, chip: chip.length ? mean(chip) : null, chipBy: chip.length ? by : null, codeBy: codeN ? codeBy : null, tris: mean(tris), calls: mean(calls), backend: I.backend, why: I.webgl || '', rw: I.rw, rh: I.rh, ow: I.ow, oh: I.oh, upscaled: I.upscaled, heat: power.heat };
    // frame generation's runs: the frame rate is of the pictures that reached a refresh (drawn or made), and how
    // many of them were drawn; the refreshes the page got a second (fewer than the screen's when the phone held
    // them back); the code's time is each drawn frame's
    if (pace) {
      const secs = dts.reduce((a, b) => a + b, 0) / 1000, p = summarise(gaps, [], budget);
      // (and a made frame's own chip time, a real frame's without the made ones, how blend was paced, how many made
      // frames were dropped with the chip behind, and the share of tiles that took the quick way)
      const pc = Object.entries(paces).sort((a, b) => b[1] - a[1])[0]?.[0] || null;
      // (and when the pictures could have reached the screen, by when the chip finished each: onScreen; null where the chip doesn't say)
      const os = marks.length > 8 ? onScreen(marks, stamps, budget) : null, osp = os?.gaps.length > 8 ? summarise(os.gaps, [], budget) : null;
      Object.assign(res, { fps: p.fps, low: p.low, worst: p.worst, slow: p.slow, freezes: p.freezes, pictures: gaps.length, drawn, drawnFps: secs > 0 ? drawn / secs : 0, refreshes: secs > 0 ? dts.length / secs : 0, work: mean(cpu), hz: screenHz(), how: HD.info.framegen || false,
        madeMs: made.length ? mean(made) : null, realMs: real.length ? mean(real) : null, pace: pc, dropped: (HD.info.fgDrops || 0) - drops0, easy: easy.length ? mean(easy) : null,
        screen: osp ? { fps: osp.fps, low: osp.low, n: os.n, ok: os.ok, unsure: os.unsure } : null });
    }
    return res;
  };
  try {
    HD.force = phoneClass() === 'low' ? 1 : 2; out.tier = HD.force;
    document.body.classList.add('touring'); addEventListener('resize', resized); document.addEventListener('visibilitychange', hide);
    driver.begin(guestApi); driver.clear();
    const gpu = !!webgpu(), top = phoneClass() === 'top';
    out.gpu = gpuFacts(); watchLoafs(); lossN = gpuLosses().n;
    // frame generation: WebGPU only; its runs for the screen's fastest rate (what a game asks for while it makes frames)
    const fgTop = Math.max(display.top || 0, screenHz()), fg = framegen && gpu ? fgRuns() : null;
    if (framegen) { out.fgTop = fgTop; if (!gpu) out.note = 'Frame generation needs WebGPU, and this phone draws the 3D with WebGL here, so there was nothing to time.'; }
    if (traced && !gpu) out.note = 'Ray tracing needs WebGPU, and this phone draws the 3D with WebGL here, so the hall was walked with no reflections and with reflections from the screen only.';
    const runsOf = key => fg ? fg.length : key === 'forest' && gpu ? 4 : key === 'town' || key === 'coast' || ((key === 'yard' || key === 'hall' || key === 'square') && gpu) ? 3 : 2, runs = framegen && !gpu ? 0 : list.reduce((n, s) => n + runsOf(s[0]), 0);
    let done = 0;
    for (const [key, name, what, make] of list) {
      if (stopped() || (framegen && !fg)) break;
      const res = { key, name, what, modes: [], error: '' }, token = {}, first = done;
      out.scenes.push(res);
      const say = (mode, doing) => onStep?.({ i: Math.min(done, runs - 1), n: runs, game: { title: mode ? `${name} · ${mode}` : name }, what: doing });
      try {
        say('', 'making the scene'); await frame(); await frame();   // (the bar says so before the long step)
        const tb = performance.now();
        S = ownedBy(token, () => make({ gs, HD, size, gpu, top }));
        res.made = performance.now() - tb; res.holds = S.holds; res.pairs = fg ? null : S.pairs || null;
        // frame generation's runs: the scene with its system on (its last mode), drawn as a game would be five ways
        let sys = null;
        const modes = fg ? fg.map(f => ({ key: f.key, name: f.name, enter: async d => {
          const e = sys ? {} : (sys = S.modes[S.modes.length - 1], await sys.enter(d) || {});
          // a game drawn this way: its beat, frame generation forced on or off, and the screen asked for its rate
          const def = { id: `engine-scene-${key}`, title: name, retro: true, era: 'nextgen', ...f.def };
          speed.game = speed.standIn = def; speed.forceFrameGen = f.force || null; speed.between = null;
          hdBack(); Object.assign(HD, { fgParts: true }, f.hd || {});   // (each step of a made frame timed on its own)
          return { build: null, note: e.note, pace: { def, alternate: alternate && !!f.def.fps, n: 0, next: 0 }, name: () => f.key === 'every' ? `${Math.round(fpsFor(def))} drawn, none made` : f.name };
        } })) : S.modes;
        for (const m of modes) {
          if (stopped()) break;
          say(m.name, 'getting ready');
          const lost0 = gpuLosses().n;   // (a graphics chip lost from here on is this run's: gpu.js)
          const e = await m.enter(draw) || {};
          // the whole flight once, quickly, so every shader it needs is built before it is timed (with the
          // refreshes between real frames too, where frames are made, and then paced, while the screen changes rate)
          for (let i = 0; i < 45 && !stopped(); i++) { S.path(seconds * i / 45, S.v.cam); await draw(); if (e.pace) speed.between?.(true, null); }
          S.path(0, S.v.cam); for (let i = 0; i < 20 && !stopped(); i++) if (e.pace) await beat(e.pace, 0); else await draw();
          if (stopped()) break;
          say(m.name, '0 s');
          const run = await fly(e.pace);
          // (a graphics chip lost in the run, and its new one still on its way: waited for and drawn on, so what the run says last is how it ended)
          if (gpuLosses().n > lost0) { for (const t1 = performance.now(); gpuLosses().mending && performance.now() - t1 < 20000 && !stopped();) await frame(); for (let i = 0; i < 8 && !stopped(); i++) { S.path(seconds, S.v.cam); await draw(); } }
          const L = gpuLosses(), lost = L.n - lost0;
          res.modes.push({ key: m.key, name: e.name?.() || m.name, build: e.build ?? null, note: e.note || '', tell: S.tell() || '', uncounted: !!S.uncounted?.(), lost, lostLast: lost ? L.last : null, ...run });
          done++;
        }
      } catch (e) { if (e !== STOP) { res.error = String(e?.stack || e?.message || e).split('\n').slice(0, 2).join(' '); console.error('engine test scene', key, e); } }
      finally { if (fg) { speed.game = speed.standIn = speed.between = null; speed.forceFrameGen = was.fg; hdBack(); } try { S?.dispose(); } catch (e) { console.warn('engine test scene', key, e); } release(token); S = null; done = first + runsOf(key); }
      await new Promise(r => setTimeout(r, 300));   // a breath between scenes: the last one's memory is let go
    }
  } finally {
    HD.force = was.force; if (framegen) { speed.game = speed.standIn = speed.between = null; speed.forceFrameGen = was.fg; hdBack(); } removeEventListener('resize', resized); document.removeEventListener('visibilitychange', hide); stage.remove(); document.body.classList.remove('touring'); driver.end();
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
const PASS = { scene: 'scene', shadows: 'shadows', ao: 'AO', bloom: 'bloom', finish: 'finishing', upscale: 'upscale', effects: 'effects', show: 'to screen', compute: 'compute', fg: 'made frames' };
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
// frame generation's steps (framegen.js make() with parts on): moving each pixel along its motion, the optical
// flow and tile sort (once a pair), the picture put together, the holes filled, the newest frame kept for the next pair
const FG_STEP = { 'fg:moving': 'moving', 'fg:motion': 'motion', 'fg:picture': 'picture', 'fg:holes': 'holes', 'fg:keep': 'keeping' };
const isFg = k => k === 'fg' || k in FG_STEP;
// frame generation's passes as one ('made frames'), for the chip's time by pass
function fgFold(by) {
  if (!by) return by;
  const out = {}; for (const [k, v] of Object.entries(by)) { const at = isFg(k) ? 'fg' : k; out[at] = (out[at] || 0) + v; }
  return out;
}
// a made frame's chip time and where it went: " · a made frame 7.3 ms (picture 2.5, moving 2.1, holes 1.5, motion 0.9, keeping 0.3)"
function madeBy(m) {
  if (m.madeMs == null) return '';
  const by = m.chipBy || {}, steps = Object.entries(by).filter(([k]) => k in FG_STEP), sum = steps.reduce((a, [, v]) => a + v, 0), k = sum > 0 ? m.madeMs / sum : 0;
  const list = steps.map(([n, v]) => [FG_STEP[n], v * k]).filter(([, v]) => v >= .05).sort((a, b) => b[1] - a[1]);
  return ` · a made frame ${m.madeMs.toFixed(1)} ms${list.length ? ` (${list.map(([n, v]) => `${n} ${v.toFixed(1)}`).join(', ')})` : ''}`;
}
function chipBy(by) {
  if (!by) return '';
  const all = Object.entries(by).filter(([, v]) => v >= .05).sort((a, b) => b[1] - a[1]);
  return all.length ? ` (${all.map(([k, v]) => `${PASS[k] || k} ${v.toFixed(1)}`).join(', ')})` : '';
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
  const parts = [`${Math.round(m.fps)} fps`, `worst 1% ${Math.round(m.low)} fps`, `longest ${Math.round(m.worst)} ms`, m.chip != null ? `chip ${m.chip.toFixed(1)} ms${chipBy(m.chipBy)}` : 'chip time not told', `code ${m.work.toFixed(1)} ms${codeBy(m.codeBy)}`, m.uncounted ? `${num(m.calls)} draws (the chip picks the copies, so their triangles are not counted)` : `${num(m.tris)} triangles in ${num(m.calls)} draws`];
  if (m.build != null) parts.push(`ready in ${secs(m.build)}`);
  if (m.note) parts.push(m.note);
  if (m.tell) parts.push(m.tell);
  if (m.frz?.n) parts.push(freezesSay(m.frz));
  if (m.lost) parts.push(lostSay(m)); else if (m.began && m.backend !== m.began) parts.push(`drawn with ${m.backend === 'webgpu' ? 'WebGPU' : 'WebGL'} by the end`);
  if (m.heat) parts.push(m.heat > 1 ? 'phone hot' : 'phone warm');
  return `  ${m.name.padEnd(26)} ${parts.join(' · ')}`;
}
// a frame generation run: the pictures that reached a refresh a second (and how many were drawn), the chip's time
// for each drawn frame with the frames made after it, the 3D's size and the screen's rate as the run ended
function fgLine(m) {
  const made = m.fps - m.drawnFps > .5;
  const parts = [`${Math.round(m.fps)} pictures a second${made ? ` (${Math.round(m.drawnFps)} drawn)` : ''}`, `worst 1% ${Math.round(m.low)}`, `longest ${Math.round(m.worst)} ms`,
    m.chip != null ? `chip ${m.chip.toFixed(1)} ms a drawn frame${chipBy(fgFold(m.chipBy))}${madeBy(m)}` : 'chip time not told'];
  // how blend was paced: each made frame on a refresh of its own, or on the real frame's; made frames dropped with the chip behind; tiles the quick way
  if (m.how === 'blend' && m.pace) parts.push(m.pace === 'first' ? 'each frame on a refresh of its own' : m.pace === 'lead' ? 'the made frame first, each real frame given two refreshes (30 → 60)' : m.pace === 'early' ? 'the made frame behind its real frame, each real frame given two refreshes (30 → 60, the old order)' : 'the made frame on the real one\'s refresh');
  if (m.dropped > 0) parts.push(`${m.dropped} made frames dropped with the chip behind`);
  // when the chip finished each picture: how many were ready for the next refresh, and how they could have reached the screen
  if (m.screen) {
    const S = m.screen, pct = k => S.n[k] ? `${Math.round(100 * S.ok[k] / S.n[k])}% of ${S.n[k]} ${k === 'made' ? 'made frames' : 'real ones'}` : '';
    parts.push(`ready for the next refresh: ${[pct('made'), pct('real')].filter(Boolean).join(', ')}${S.unsure ? ` (${S.unsure} not told: the code ran past the refresh)` : ''}`, `by the chip's finish ${Math.round(S.fps)} pictures a second on screen, worst 1% ${Math.round(S.low)}`);
  }
  if (m.easy != null) parts.push(`${Math.round(m.easy * 100)}% of tiles the quick way`);
  parts.push(`code ${m.work.toFixed(1)} ms`, `3D at ${m.rw} x ${m.rh}`, `screen ${m.hz} Hz`);
  if (m.refreshes < m.hz * .9) parts.push(`the page got ${Math.round(m.refreshes)} refreshes a second`);
  if (m.heat) parts.push(m.heat > 1 ? 'phone hot' : 'phone warm');
  return `  ${m.name.padEnd(26)} ${parts.join(' · ')}`;
}
// what frame generation's runs say: what the made frames cost the chip, and whether they pay against drawing every frame
// (chip time a picture: a drawn frame's time, with the frames made after it, shared by the pictures it gave)
// (a made frame's time is its own passes' (made frames, by step), not the difference from the run with none made:
// a phone clocks its chip down at half rate, so a frame drawn then takes it longer, 11.8 ms against 6.2 in the
// forest on the Fold, 2026-11-13, and the difference came out far too small)
function fgSay(s) {
  const of = k => s.modes.find(m => m.key === k && m.frames), half = of('half'), every = of('every'), lines = [];
  const perPic = m => m.chip != null && m.pictures ? m.chip * m.drawnFps / m.fps : null;
  const name = m => m.key === 'before' ? 'blended before' : m.key === 'blend' ? 'blended' : 'ahead';
  const costs = ['before', 'blend', 'ahead'].map(of).filter(m => m?.madeMs != null).map(m => `${m.madeMs.toFixed(1)} ms ${name(m)}`);
  const realMs = (of('blend') || of('before') || of('ahead'))?.realMs;
  if (costs.length) lines.push(`  = a made frame: ${costs.join(', ')} of chip time${realMs != null ? `, against ${realMs.toFixed(1)} ms for a drawn frame with the chip as busy` : ''}`);
  // blend now against blend as it was
  const b0 = of('before'), b1 = of('blend');
  if (b0 && b1) {
    const say = [`${Math.round(b1.fps)} pictures a second against ${Math.round(b0.fps)}`, `worst 1% ${Math.round(b1.low)} against ${Math.round(b0.low)}`];
    if (b1.madeMs != null && b0.madeMs != null) say.push(`a made frame ${b1.madeMs.toFixed(1)} ms against ${b0.madeMs.toFixed(1)}`);
    lines.push(`  = ${b1.name} against ${b0.name}: ${say.join(' · ')}`);
  }
  // against drawing every frame; on a phone whose Next Gen games are drawn at half the screen's rate anyway, against none made
  const base = every && half && every.drawnFps < half.drawnFps * 1.2 ? half : every || half;
  for (const m of ['blend', 'ahead'].map(of).filter(Boolean)) {
    if (!base) continue;
    const say = [`${Math.round(m.fps)} pictures a second against ${Math.round(base.fps)}`, `worst 1% ${Math.round(m.low)} against ${Math.round(base.low)}`], a = perPic(base), b = perPic(m);
    if (a != null && b != null) say.push(times(a, b, 'less chip time a picture', 'more chip time a picture', 'the same chip time a picture'));
    lines.push(`  = ${m.name} against ${base.name}: ${say.join(' · ')}`);
  }
  return lines;
}
export function sceneLines(s, hz) {
  const lines = [`\n${s.name.toUpperCase()} · ${s.what}${s.holds ? ' · ' + s.holds : ''}${s.made != null ? ` · made in ${secs(s.made)}` : ''}`];
  if (s.error) lines.push(`  ERROR     ${s.error}`);
  if (s.modes.some(m => m.pictures != null)) {
    for (const m of s.modes) lines.push(m.frames ? fgLine(m) : `  ${m.name.padEnd(26)} no frames timed`);
    return lines.concat(fgSay(s));
  }
  for (const m of s.modes) lines.push(m.frames ? modeLine(m) : `  ${m.name.padEnd(26)} no frames timed`);
  const of = k => s.modes.find(m => m.key === k);
  for (const [ka, kb, words] of s.pairs || [[s.modes[0]?.key, s.modes[1]?.key]]) {
    const a = of(ka), b = of(kb);
    if (!(a?.frames && b?.frames)) continue;
    // (a run that lost the graphics chip, or ended on the other way of drawing, is not that system's run: nothing to compare)
    const broke = [a, b].find(m => m.lost || (m.began && m.backend !== m.began)) || (a.backend !== b.backend ? b : null);
    if (broke) { lines.push(`  = ${words || `${b.name} against ${a.name}`}: not compared (${broke.lost ? 'the graphics chip was lost' : `the 3D was drawn with ${broke.backend === 'webgpu' ? 'WebGPU' : 'WebGL'} by the end`} in the run "${broke.name}")`); continue; }
    const capped = Math.min(a.fps, b.fps) > hz * .95;
    const say = [capped ? `both keep the screen's ${hz} Hz` : times(b.fps, a.fps, 'the frame rate', 'slower', 'the same frame rate')];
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
  const lines = head(t, t.framegen ? 'engine test scenes, GSFG frame generation' : t.traced ? 'engine test scenes, ray tracing' : 'engine test scenes', t.stopped ? ` · STOPPED after ${t.scenes.length} of ${t.asked} scenes` : '');
  lines.push(m0 ? `PICTURE: ${m0.backend === 'webgpu' ? 'WebGPU' : 'WebGL' + (m0.why ? ` (${m0.why})` : '')} · quality ${TIER[t.tier] || t.tier}, pinned · 3D drawn at ${m0.rw} x ${m0.rh}, shown at ${m0.ow} x ${m0.oh}${m0.upscaled ? ` (${m0.upscaled === 'sgsr2' ? 'GSSR' : 'SGSR 1'})` : ''} · ${t.framegen ? `GSFG as each run says, for a ${t.fgTop} Hz screen` : 'GSFG off'} · ${t.seconds} s a run${t.size !== 1 ? ` · scenes at ${t.size} of full size` : ''}`
    : 'PICTURE: no frames were timed');
  if (t.gpu) lines.push(gpuLine(t));
  if (t.note) lines.push(t.note);
  for (const s of t.scenes) lines.push(...sceneLines(s, hz));
  if (t.framegen) {
    lines.push('\nEach scene is flown through with its system on, at a pinned quality, five ways: as many frames drawn as this class of phone draws a Next Gen game (60 a second on a top phone); 30 drawn and nothing made; and 30 drawn with a frame made between each pair (30 → 60, what Auto does on a phone where a game cannot hold 60): blended (between the last two drawn frames) as before (the old order: the last drawn frame shown first, and the made frame waiting behind its own drawn frame on the chip), blended as now (the made frame first, on the drawn frame\'s refresh and before that frame is drawn, so each has a refresh of the chip to itself) and ahead (guessed past the newest). In all three a made frame is dropped only while the chip has not finished work it was handed more than a 60th of a second before. Frame generation is forced on or off for each run whatever Settings say, and the screen is asked for the rate a game drawn that way would get. pictures a second: the drawn and made frames that were sent to a refresh (a refresh that showed the same picture again is not counted), with how many of them were drawn; worst 1% and longest are of the gaps between them. ready for the next refresh: of the pictures sent, how many the chip had finished in time for the very next refresh (the chip says when it has finished each; a picture not ready is shown a refresh late). by the chip\'s finish: the pictures a second and the worst 1% again, with each picture counted on the first refresh after the chip finished it, which is nearer to what the eye gets than the count of pictures sent. chip: the graphics chip\'s time for each drawn frame with the frames made after it, where the phone tells it; a made frame: its own chip time, and where it went (moving: each pixel along its motion; motion: the optical flow and which tiles are easy, once a pair; picture: putting it together; holes: filling what was uncovered; keeping: the newest frame kept for the next pair); chip time a picture shares a drawn frame\'s time among the pictures it gave. (A phone clocks its chip down at half rate, so frames drawn with none made take it longer.) "the page got": fewer refreshes than the screen\'s rate, where the phone held them back because the chip was behind.');
    return lines.join('\n');
  }
  lines.push('\nEach scene is flown through the same way with the system off, then on, at a pinned quality, so the runs can be compared. A frame rate cannot go above the screen\'s rate. chip: the graphics chip\'s time for a frame, where the phone tells it (WebGPU), and in brackets where it went: scene is the game\'s own things, shadows the shadow maps, AO the soft shading in corners, bloom the glow, finishing the pass that lays those on and grades the small picture, upscale the passes that make the full-size picture from it, reflections the passes that find what shiny things reflect (on the screen, or by sending rays through a copy of the scene), effects the other passes, to screen the last one. chip work: the chip\'s time measured against the passes that do the same work in every run (finishing, upscale, bloom, to screen), so a run in which the phone\'s chip slowed down (hot, or waiting on the code) is compared at the same speed; go by it where the two disagree. freezes: frames that took 70 ms or more, and what held each up: the engine\'s code (its own time for that frame was half the frame or more; with the part most went in), other code (a script the browser saw run that long), or neither: the code was done early and the frame came late all the same, which is the graphics chip or the phone itself. code: the time the engine\'s own code took to draw a frame, and in brackets where it went: scene pass is three\'s work on the game\'s things (finding what is in view, sorting, setting up each draw), shadow maps the same for the shadows, passes the full-screen passes after the scene, the rest the 3D kit\'s own steps that are not named. ready in: how long the system took to build what it needs (kept on the phone afterwards, so a second tour has it at once).');
  return lines.join('\n');
}

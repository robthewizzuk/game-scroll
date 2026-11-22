// Phone class and frame rate, shared by the feed loop (src/main.js) and the 3D kits.
//
// Phone class ('top' | 'mid' | 'low') comes from the graphics chip's name (Adreno 830, Mali-G720,
// Apple GPU...), the phone model where the chip name says too little (iPhones all say "Apple GPU"),
// and the number of CPU cores and memory. It picks the starting quality of 3D games and their frame
// rate:
//
//   3D games (Next Gen, AR, Board):  top and mid 60 fps, low 30 (a computer: see below)
//   other games:                     the screen's own rate (up to 120), 60 on low phones
//
// A 3D game on a phone is locked at 60 drawn frames a second, or at 30 where its maker asks (`fps: 30` on the game)
// or the phone can't hold 60 (Rob, 2026-11-22: "games always run at locked 30 or 60 depending on what the developer
// wants"). The 3D kit steps a game down from 60 to 30 only when the phone can't keep up even after lowering its
// resolution and its tier; the game then keeps 30 (a rate that goes back and forth is not a locked one), and where it
// settled is remembered per game, so the next round starts there (for a day: then the game gets a fresh start from the
// phone's class). Players can pin a rate in Settings (Auto / 120 / 60 / 30 battery saver).
//
// No frames are made between the drawn ones. Frame generation (GSFG) did that until 2026-11-22: on the Fold 8 every
// test scene held 60 without it, a made frame took the chip two thirds of a drawn one's time, and it answered the
// finger like 30 (Rob: "more hassle than it's worth with no neural net").
//
// On a computer (the Mac and Windows app, src/desktop.js) the class comes from the graphics chip as a desktop
// browser names it (classifyDesktop), the screen can run at up to 360 Hz, and Auto runs games at the screen's
// own rate: 2D games always, 3D games on a 'top' computer (on a 'mid' one, the screen's rate divided down to
// near 60). A 3D game that can't keep up steps down a whole number of refreshes at a time (144 -> 72 -> 48 ->
// 36 on a 144 Hz screen), so its frames always land on refreshes.
//
// A games handheld (a ROG Ally, a Steam Deck: src/desktop.js handheld) takes its class from its model (an AMD handheld's
// chip says only "AMD Radeon Graphics"). A 'top' one (a ROG Ally's Z1 Extreme, an Ally X, a Legion Go: a Radeon 780M
// class chip, several times a phone's) is played as a computer, but held to 60 for 3D games: up to ultra, a heat step where
// its chips run hot (src/kit/power.js), never stepped down for being on its battery (it always is). Played as a phone,
// as it was, it went to 30 at the first slow second and stayed there, and never past high: Rob's ROG Ally, 2026-11-16,
// Parcel Dash at about 30 with its processor and graphics a quarter busy ("I would expect games to pretty much all run
// on WebGPU ultra at 60fps"). A 'mid' one (a Steam Deck) is played as a phone is: 3D at 60, and 30 where it can't
// hold 60 (speed.handheld).
//
// The screen's rate (src/kit/screenrate.js, Android): while a round is played the app asks the screen for the
// slowest rate the game's frames fit evenly (screenWant): a game at 60 or 30 asks for 60, which saves battery and
// keeps its frames on the screen's beat.
import { store } from '../util.js';
import { gpuName } from './gpu.js';
import { power } from './power.js';
import { screen, askRate, pickRate } from './screenrate.js';
import { desktop, handheld } from '../desktop.js';
import { steerFor, capKlass } from './steering.js';

// (a top handheld keeps where games settled apart from where they settled while it was played as a phone: those were
// 30 a second and high at most, for a day)
const PICK_KEY = 'gs_fps', SETTLE_KEY = handheld?.klass === 'top' ? 'gs_speed_hh' : 'gs_speed';
const touchy = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;

let model = '', klass = null;
/** The graphics chip's name (src/kit/gpu.js reads it once). */
const chip = () => gpuName();
(async () => {
  try { const { Device } = await import('@capacitor/device'); model = String((await Device.getInfo()).model || ''); klass = null; } catch (_) { /* web */ }
})();

/**
 * A computer's class from its graphics chip as a desktop browser names it ("ANGLE (Apple, ANGLE Metal Renderer:
 * Apple M2 Pro, Unspecified Version)", "ANGLE (NVIDIA, NVIDIA GeForce RTX 4070 (0x00002786) Direct3D11 vs_5_0
 * ps_5_0, D3D11)"): drawing in software 'low', a chip built into an Intel or AMD processor 'mid', the rest 'top'
 * (Apple silicon, NVIDIA and AMD cards, Intel Arc cards, Snapdragon X). Unknown: 'top' (the 3D kit steps down
 * within seconds if it has to). (The phone rule read every Mac as a mid-range iPhone: its chip says "Apple".)
 */
export function classifyDesktop(name = '') {
  const n = name.toLowerCase();
  if (/swiftshader|llvmpipe|softpipe|lavapipe|software|basic render/.test(n)) return 'low';
  if (/apple m\d|nvidia|geforce|quadro|\brtx|radeon(\(tm\))? (rx|pro)|arc(\(tm\))? [ab]\d|adreno|qualcomm/.test(n)) return 'top';
  if (/intel|radeon|vega|\bamd\b/.test(n)) return 'mid';
  return 'top';
}

/** Sort a phone into 'top' | 'mid' | 'low' from its chip name, model, cores and memory (desk: a computer, classifyDesktop). */
export function classify(name = '', mdl = '', cores = 8, mem = 8, phone = true, desk = false) {
  if (desk) {
    const k = classifyDesktop(name);
    // (an older computer with four cores or less: one class lower, never below its chip's)
    return k === 'top' && (cores && cores <= 4 || mem && mem <= 4) ? 'mid' : k;
  }
  const n = name.toLowerCase();
  let k = null, m;
  if ((m = n.match(/adreno[^\d]*(\d{3})/))) { const v = +m[1]; k = v >= 730 ? 'top' : v >= 640 ? 'mid' : 'low'; }
  else if (/immortalis|xclipse/.test(n)) k = 'top';
  // (a plain Mali-G715 is 'mid', not 'top': the chip of Google's Tensor G3 and G4. The first report from one, a Pixel 10a,
  // 2026-11-14: the hall at the high tier, nothing switched on, 38 frames a second on a 60 Hz screen, and ray tracing
  // lost its graphics chip. The Immortalis chips, the same family with more cores, are 'top' above; G720 and up are not measured yet)
  else if ((m = n.match(/mali-g(\d+)/))) { const v = +m[1]; k = v >= 720 ? 'top' : v >= 68 && v < 100 ? 'mid' : v >= 600 ? 'mid' : 'low'; }
  else if (/mali|powervr|videocore|sgx/.test(n)) k = 'low';
  else if ((m = mdl.match(/^iPhone(\d+),/))) { const v = +m[1]; k = v >= 15 ? 'top' : v >= 13 ? 'mid' : 'low'; }   // iPhone15,x = iPhone 14 Pro (A16)
  else if ((m = mdl.match(/^iPad(\d+),/))) { const v = +m[1]; k = v >= 13 ? 'top' : v >= 8 ? 'mid' : 'low'; }
  else if (/apple/.test(n)) k = 'mid';
  else if (!phone) k = 'top';   // a desktop or laptop
  if (cores && cores <= 4 || mem && mem <= 3) k = 'low';
  return k || 'mid';
}
/** This phone's class (cached once the model is known). */
export function phoneClass() {
  if (speed.klass) return speed.klass;   // (pinned: tests)
  if (klass) return capKlass(klass);   // (no better than the steering list allows: src/steer.js)
  // (a handheld: its model's class, unless it draws in software)
  const c = speed.handheld && classifyDesktop(chip()) !== 'low' ? speed.handheld : classify(chip(), model, navigator.hardwareConcurrency || 8, navigator.deviceMemory || 8, touchy, speed.desktop);
  if (model || !touchy || speed.desktop) klass = c;   // on a phone, wait for the model before caching
  return capKlass(c);
}

/* ---------- the screen's refresh rate ---------- */
// Measured from the gaps between animation frames: the middle of the last 40 gaps.
// (kept in fixed lists, so measuring every refresh makes no garbage)
const GAPS = 40, gaps = new Float64Array(GAPS), sorted = new Float64Array(GAPS);
let lastTick = 0, hz = 60, nGaps = 0, at = 0;
// a computer's screens: the usual rates up to 360 Hz (a phone's: 60, 90, 120, 144)
const DESK_HZ = [60, 75, 90, 100, 120, 144, 165, 180, 200, 240, 280, 300, 360];
/** The screen's rate from a measured one (Hz): a phone's step, or (desk) the nearest usual computer screen's. */
export function snapHz(f, desk = false) {
  if (!desk) return f > 130 ? 144 : f > 100 ? 120 : f > 75 ? 90 : 60;
  let best = 60; for (const r of DESK_HZ) if (Math.abs(r - f) < Math.abs(best - f)) best = r;
  return best;
}
export function tick(now) {
  const g = now - lastTick; lastTick = now;
  if (g > (speed.desktop ? 2 : 4) && g < 40) { gaps[at] = g; at = (at + 1) % GAPS; if (nGaps < GAPS) nGaps++; }
  if (nGaps >= 20 && nGaps % 10 === 0) {
    const s = nGaps < GAPS ? sorted.subarray(0, nGaps) : sorted;
    s.set(nGaps < GAPS ? gaps.subarray(0, nGaps) : gaps); s.sort();
    // the screen's rate from the shorter gaps (a quarter in): a refresh the page didn't get, because the chip was
    // behind, only makes a gap longer. The middle gap read a 120 Hz screen as 60 whenever a busy chip held back
    // every other refresh, and the beat then stopped making frames between (the Fold's tour, 2026-11-13)
    hz = snapHz(1000 / s[nGaps >> 2], speed.desktop);
  }
}
/** The screen's refresh rate in Hz (60 until measured). */
export const screenHz = () => hz;

/* ---------- frame rate per game ---------- */
const is3D = def => def && (def.era === 'nextgen' || def.era === 'ar' || def.era === 'board');
// Where a game settled (tier, resolution step, frame rate) is kept for a day. What pushed it down has
// passed by then (a warm phone, a low battery, a busy spell while it loaded), and falling is quick where
// climbing back is slow: a game left at its lowest picture and 30 frames a second stayed there for good
// (Long Shadow on Rob's Fold, 2026-11-12). After a day it starts from the phone's class again and steps
// down within seconds if it still has to. (An entry with no date is from before dates were kept: old.)
const SETTLE_MS = 24 * 3600 * 1000;
// What the steps mean changed (2: the final picture has steps of its own and the 3D a floor, 2026-11-14): where a
// game settled under an older meaning is forgotten, as an old one is (Long Shadow on Rob's Fold had settled on low
// at its smallest picture, and a hot phone never climbed back from there).
// (3: the 3D's own steps are twice as fine, hd3d.js LEVELS, 2026-11-22. A step saved under 2 is the same size at twice
// its number, so those are read across and not forgotten: fresh())
const SETTLE_V = 3;
// A step down in frame rate is forgotten a day after it was taken (fpsAt), however often the picture has
// changed since (each change dates the entry again: a game played every day would otherwise keep a step
// it took once, on an older build or a hot afternoon, for good)
const fpsOld = (s, now = Date.now()) => s?.fps != null && !(Math.abs(now - (s.fpsAt ?? s.at)) < SETTLE_MS);
const noFps = s => { const { fps, fpsAt, ...rest } = s; return rest; };
/** The saved steps still good to start from (pure: tests): a day old at most, and of this meaning or the one before read across. */
export function fresh(all, now = Date.now()) {
  const out = {};
  for (let [id, s] of Object.entries(all || {})) {
    if (s && s.v === 2) s = { ...s, v: SETTLE_V, ...(s.lvl != null ? { lvl: s.lvl * 2 } : {}) };
    if (s && s.v === SETTLE_V && Math.abs(now - s.at) < SETTLE_MS) out[id] = fpsOld(s, now) ? noFps(s) : s;
  }
  return out;
}
let settled = fresh(store.get(SETTLE_KEY, {}));
// 'auto' or a pinned rate; anything else saved (a bad write) counts as Auto
const okPick = v => [120, 60, 30].includes(+v) ? +v : 'auto';
let pick = okPick(store.get(PICK_KEY, 'auto'));
/** The player's choice in Settings: 'auto', 120, 60 or 30. */
export const fpsPick = () => pick;
export function setFpsPick(v) { pick = okPick(v); store.set(PICK_KEY, pick); }

/** The screen's rate divided by a whole number, at least target (or the screen's rate if it is lower): 144 Hz near 60 is 72. */
export const evenRate = (rate, target) => rate / Math.max(1, Math.floor(rate / target));
/** What Auto would choose for this game on this phone, before any stepping down. */
export function autoFps(def) {
  const k = phoneClass();
  // a computer: the screen's own rate (3D games on 'mid' and 'low' near 60 and 30, in whole refreshes); a handheld as a phone.
  // A laptop on its battery (src/kit/power.js onBattery): 3D near 60 and 2D near 120 at most, as a phone plays
  if (computer()) {
    if (bigHandheld() && is3D(def)) return evenRate(hz, 60);   // (a top handheld: 3D at 60, 2D at the screen's rate)
    const f = !is3D(def) || k === 'top' ? hz : evenRate(hz, k === 'mid' ? 60 : 30);
    return power.onBattery ? Math.min(f, evenRate(hz, is3D(def) ? 60 : 120)) : f;
  }
  // (a phone: 60, never 120 by itself. On 120 the Fold 8 got hot within minutes and then stuttered; pick 120 in Settings to have it)
  if (is3D(def)) return k === 'low' ? 30 : 60;
  return k === 'low' ? 60 : 120;
}
/** A computer's frame rate one step down from f: the next whole number of refreshes a frame (0: none left above 30). */
export function rateBelow(rate, f) {
  for (let n = 1; n < 64; n++) { const r = rate / n; if (r < f * .97) return r >= 29.5 ? r : 0; }
  return 0;
}
/** And one step up (Infinity: already at the screen's rate). */
export function rateAbove(rate, f) {
  for (let n = Math.max(1, Math.floor(rate / f)); n >= 1; n--) { const r = rate / n; if (r > f * 1.03) return r; }
  return Infinity;
}
// the frame rate this game was stepped down to (999: none); a step older than a day is let go here
function heldFps(id) {
  const s = settled[id]; if (fpsOld(s)) { settled[id] = noFps(s); store.set(SETTLE_KEY, settled); }
  return settled[id]?.fps || 999;
}
// A round's own 30 (holdRound): the game it is held for, or null. Not saved.
let roundHold = null;
/**
 * The 3D kit, mid-round on a phone, with a lower tier waiting for the round's end and the frames still late: nothing
 * else can give before then, so this game plays the rest of the round at a steady 30 in place of a 60 that stutters.
 * Not remembered: the kit lets go at the round's end (def null) and 60 is tried again on the lower tier. True if the
 * rate changed (false: a pinned rate, a computer, a 2D game, one already at 30).
 */
export function holdRound(def) {
  if (!def) { const had = roundHold != null; roundHold = null; return had; }
  if (pick !== 'auto' || computer() || !is3D(def) || !def.id || fpsFor(def) <= 30) return false;
  roundHold = def.id; return true;
}
// Auto's rate for this game now: the phone's, the step it was left on, the round's hold
const autoNow = def => Math.min(autoFps(def), heldFps(def?.id), roundHold != null && roundHold === def?.id ? 30 : 999);
/** The frame rate a game runs its update and draw at now. Never above the screen's rate. */
export function fpsFor(def) {
  let f = pick === 'auto' ? autoNow(def) : pick;
  if (def?.fps) f = Math.min(f, def.fps);   // (the game's own: `fps: 30` locks a 3D game at 30)
  const most = steerFor(def?.id).fps; if (most) f = Math.min(f, most);   // (the steering list's highest rate for this device or game)
  return Math.max(30, Math.min(f, hz));
}

/* ---------- asking the screen for a rate ---------- */
/**
 * The refresh rate to ask the screen for while this game is played (0: no wish, the phone decides; also
 * where the screen's rates aren't known). Worked out against the screen's fastest rate, not the one it
 * shows now: a screen held at 60 for one game must not keep the next one from 120.
 */
export function screenWant(def) {
  const top = screen.top;
  if (!def || !top) return 0;
  let f = pick === 'auto' ? autoNow(def) : pick;
  if (def.fps) f = Math.min(f, def.fps);
  f = Math.max(30, Math.min(f, top));
  return pickRate(screen.rates, f);
}
/** The feed, every refresh: the game being played (null between rounds, paused, or in the feed). */
export function screenWish(def) { askRate(def ? screenWant(def) : 0); }

/** The game on screen (set by the feed), so the 3D kit can remember things per game. */
// offscreen: true while the feed draws a card that isn't the one on screen (one being added below).
// gpu: the 3D kit draws the game on screen with WebGPU.
// busy(): the feed is moving or under a finger; playing(): a round is being played. Both set by the
// feed (src/main.js): the 3D kit keeps heavy work it can put off (card pictures) out of those moments.
// inputAt: when a finger, key or pad last moved the game on screen (performance.now(), set by the feed).
// desktop: running in the Mac and Windows app (src/desktop.js; tests may set it). klass: a class pinned in place of this phone's (tests)
// handheld: a games handheld's class ('top' | 'mid'; null: not one; src/desktop.js): a 'top' one is played as a computer held
// to 60 in 3D, a 'mid' one as a phone, though desktop is true
export const speed = { game: null, offscreen: false, gpu: false, inputAt: 0, busy: () => false, playing: () => false, desktop: !!desktop, handheld: handheld?.klass || null, klass: null };
/** Played as a computer: the desktop app, but not a 'mid' handheld (a Steam Deck plays as a phone; a top handheld as a computer held to 60 in 3D). */
export const computer = () => speed.desktop && (!speed.handheld || speed.handheld === 'top');
/** A top games handheld (a ROG Ally): a computer, but 3D held to 60, and its battery no reason to step down. */
export const bigHandheld = () => speed.desktop && speed.handheld === 'top';

/** The 3D kit settled on a tier and frame rate for this game: start there next time. */
export function settle(id, o) {
  if (!id) return;
  const was = settled[id] || {}, now = { ...was, ...o };
  if (was.tier === now.tier && was.fps === now.fps && was.lvl === now.lvl && (was.out | 0) === (now.out | 0)&& JSON.stringify(was.fx || null) === JSON.stringify(now.fx || null)) return;
  now.at = Date.now(); now.v = SETTLE_V; if (now.fps !== was.fps) now.fpsAt = now.at;   // (when the frame rate was stepped, apart from the rest)
  settled[id] = now; store.set(SETTLE_KEY, settled);
}
/** Where this game settled, if that was within the last day (older: forgotten here, so the game starts from the phone's class again). */
export function settledFor(id) {
  const s = settled[id];
  if (s && (s.tier != null || s.lvl != null || s.fps != null) && !(s.v === SETTLE_V && Math.abs(Date.now() - s.at) < SETTLE_MS)) { delete settled[id]; store.set(SETTLE_KEY, settled); }
  return settled[id] || null;
}
/** The 3D kit can't keep up: step this game's frame rate down one notch (120 -> 60 -> 30). False if it can't. */
export function stepDown(def) {
  if (pick !== 'auto' || !def) return false;
  const f = fpsFor(def), next = computer() ? rateBelow(hz, f) : f > 60 ? 60 : f > 30 ? 30 : 0;
  if (!next) return false;
  settle(def.id, { fps: next }); return true;
}
/**
 * Try one notch up again (after a long spell of easy frames). False if already at Auto's rate, and for a 3D game on a
 * phone: one that fell from 60 to 30 keeps 30 (locked) until the step is a day old or the player pins a rate.
 */
export function stepUp(def) {
  if (pick !== 'auto' || !def) return false;
  if (!computer() && is3D(def)) return false;
  const s = settled[def.id]; if (!s?.fps) return false;
  const next = computer() ? rateAbove(hz, s.fps) : s.fps < 60 ? 60 : 120;
  if (next >= autoFps(def)) { settled[def.id] = { ...noFps(s), at: Date.now() }; store.set(SETTLE_KEY, settled); } else settle(def.id, { fps: next });
  return true;
}

/**
 * How a window of frames went, for the 3D kit's automatic quality (hd3d.js adapt): 'slow' (step down),
 * 'fast' (room to step up) or 'ok'. avg: the average gap between frames (ms); late: how many frames in the
 * window came a whole refresh or more late (1.5 times the budget); budget: ms a frame at the game's rate.
 * A window can average close to the budget and still drop a frame every few dozen: on a busy or warm
 * phone a 60 fps game that misses one refresh in fifteen averages 57 fps but stutters three times a
 * second. So LATE_SLOW late frames in a window count as slow, and a window with any late frame is never
 * room to climb (it would step straight back up into the stutter).
 */
export const LATE_SLOW = 2;
export function qualityVerdict(avg, late, budget) {
  if (avg > budget * 1.26 || late >= LATE_SLOW) return 'slow';
  if (avg < budget * 1.044 && late === 0) return 'fast';
  return 'ok';
}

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
// 60 drawn frames a second is what a 3D game on a phone aims for, with no frames made between (Rob, 2026-11-15:
// "aim for 60fps without frame gen but drop to 30 fps using frame gen to hit 60 where needed. Steady frames are
// always the goal"). Where it can't hold 60 it draws 30 and frame generation makes the other 30, on WebGPU and where
// those fit (Auto's 30 → 60, below). The 3D kit can step a game down from there (60 -> 30) when the phone can't keep up even
// after lowering its resolution, and it remembers per game where it settled, so the next round
// starts there (for a day: then the game gets a fresh start from the phone's class). Players can pin a
// rate in Settings (Auto / 120 / 60 / 30 battery saver).
//
// Frame generation (src/kit/framegen.js, Next Gen and AR on WebGPU): where a 3D game runs below the
// screen's rate (60 fps on a 120 or 90 Hz screen, 30 on 120...), the 3D kit makes a frame for each
// refresh in between, so it moves at the screen's rate. Settings › Frame generation: Auto (a game that
// can't reach the screen's rate; and any 3D game while the phone is warm, saving power or low on battery,
// or for a moment while frames come late), Always (3D games draw half the frames and make the rest:
// cooler, more detail), 30 → 60 (a console's way: 3D games draw 30 frames a second and make the rest, on a
// 60 Hz screen too, and a faster screen is asked for 60; each real frame gets two refreshes of the graphics
// chip, pace 'early' below) or Off; and how: blend (between the last two frames, the fewest flaws, shown a
// refresh later) or ahead (past the newest, no delay). A game can say frameGen: false or 'ahead'; on a
// phone where blend's refreshes are too full for a game, that game switches itself to ahead, for as long
// as there is one frame to make per real frame (two or three guesses in a row smear what moves).
//
// On a computer (the Mac and Windows app, src/desktop.js) the class comes from the graphics chip as a desktop
// browser names it (classifyDesktop), the screen can run at up to 360 Hz, and Auto runs games at the screen's
// own rate: 2D games always, 3D games on a 'top' computer (on a 'mid' one, the screen's rate divided down to
// near 60). A 3D game that can't keep up steps down a whole number of refreshes at a time (144 -> 72 -> 48 ->
// 36 on a 144 Hz screen), so its frames always land on refreshes.
//
// A games handheld (a ROG Ally, a Steam Deck: src/desktop.js handheld) takes its class from its model (an AMD handheld's
// chip says only "AMD Radeon Graphics"). A 'top' one (a ROG Ally's Z1 Extreme, an Ally X, a Legion Go: a Radeon 780M
// class chip, several times a phone's) is played as a computer, but held to 60 for 3D games with nothing made between:
// up to ultra, a heat step where its chips run hot (src/kit/power.js), never stepped down for being on its battery (it
// always is). Played as a phone, as it was, it went to 30 with GSFG at the first slow second and stayed there, and never
// past high: Rob's ROG Ally, 2026-11-16, Parcel Dash at about 30 with its processor and graphics a quarter busy ("I would
// expect games to pretty much all run on WebGPU ultra at 60fps"). A 'mid' one (a Steam Deck) is played as a phone is:
// 3D at 60 with nothing made between, and 30 with GSFG making the other 30 where it can't hold 60 (speed.handheld; Rob,
// 2026-11-15: "60 without frame gen, 30 + GSFG to 60 where needed").
//
// The screen's rate (src/kit/screenrate.js, Android): while a round is played the app asks the screen
// for the rate that suits the game (screenWant): the fastest that's a whole number of refreshes per real
// frame when frame generation fills in (so the phone can't drop the card to 60 Hz and turn it off), the
// game's own rate otherwise (a game at 60 or 30 asks for 60, which saves battery).
import { store } from '../util.js';
import { gpuName } from './gpu.js';
import { power } from './power.js';
import { screen, askRate, pickRate } from './screenrate.js';
import { desktop, handheld } from '../desktop.js';
import { steerFor, capKlass } from './steering.js';

// (a top handheld keeps where games settled apart from where they settled while it was played as a phone: those were
// 30 a second and high at most, for a day)
const PICK_KEY = 'gs_fps', SETTLE_KEY = handheld?.klass === 'top' ? 'gs_speed_hh' : 'gs_speed', FG_KEY = 'gs_fg', FG_HOW_KEY = 'gs_fg_how';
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
// down within seconds if it still has to. How its frames are made (fgPace) is about the phone's screen
// pacing, not its heat: that is kept. (An entry with no date is from before dates were kept: old.)
const SETTLE_MS = 24 * 3600 * 1000;
// What the steps mean changed (2: the final picture has steps of its own and the 3D a floor, 2026-11-14): where a
// game settled under an older meaning is forgotten, as an old one is (Long Shadow on Rob's Fold had settled on low
// at its smallest picture, and a hot phone never climbed back from there).
const SETTLE_V = 2;
// (fgHow 'ahead' was set by the 3D kit before fgPace: it was making room on the real frame's refresh, which is 'first' now)
const lasting = s => {
  const k = s?.fgPace || s?.fgHow === 'ahead' ? { fgPace: 'first' } : {};
  // (30 → 60's spare refresh, frameGenSlack. 2: asked for since made frames stopped being dropped by the chip's times
  // (2026-11-22); one kept from before, true, came mostly from that rule and is forgotten)
  if (s?.fgSlack === 2) k.fgSlack = 2;
  return k.fgPace || k.fgSlack ? k : null;
};
// A step down in frame rate is forgotten a day after it was taken (fpsAt), however often the picture has
// changed since (each change dates the entry again: a game played every day would otherwise keep a step
// it took once, on an older build or a hot afternoon, for good)
const fpsOld = (s, now = Date.now()) => s?.fps != null && !(Math.abs(now - (s.fpsAt ?? s.at)) < SETTLE_MS);
const noFps = s => { const { fps, fpsAt, ...rest } = s; return rest; };
function fresh(all, now = Date.now()) {
  const out = {};
  for (const [id, s] of Object.entries(all || {})) { const keep = s && s.v === SETTLE_V && Math.abs(now - s.at) < SETTLE_MS ? (fpsOld(s, now) ? noFps(s) : s) : lasting(s); if (keep) out[id] = keep; }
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
// the rate a game draws real frames at without frame generation
function realFps(def) {
  let f = pick === 'auto' ? Math.min(autoFps(def), heldFps(def?.id)) : pick;
  if (def?.fps) f = Math.min(f, def.fps);
  const most = steerFor(def?.id).fps; if (most) f = Math.min(f, most);   // (the steering list's highest rate for this device or game)
  return Math.max(30, Math.min(f, hz));
}
/** The frame rate a game runs its update and draw at now. Never above the screen's rate; lower while frame generation fills the rest. */
export function fpsFor(def) {
  return (frameGenFor(def) && fgRate(def)) || realFps(def);
}
/** Refreshes per real frame while frame generation is on (2 at 60 fps on 120 Hz, 1.5 on 90 Hz, 4 at 30 fps on 120 Hz). */
export const frameGenSteps = def => hz / fpsFor(def);

/* ---------- frame generation ---------- */
function okFg(v) { return ['auto', 'always', 'thirty', 'off'].includes(v) ? v : 'auto'; }
let fgPick = okFg(store.get(FG_KEY, 'auto')), fgHow = store.get(FG_HOW_KEY, 'game');
// Frame generation paused for a game (frameGenPause): until when, how many pauses in a row, and how long it has held since
const fgPaused = new Map(), FG_PAUSE = [30e3, 120e3, 480e3], FG_HELD = 20;
const clock = () => speed.clock ?? (typeof performance !== 'undefined' ? performance.now() : Date.now());
const fgOff = id => { const p = fgPaused.get(id); return !!p && clock() < p.until; };
/** Settings › Frame generation: 'auto' | 'always' | 'thirty' | 'off'. */
export const frameGenPick = () => fgPick;
export function setFrameGenPick(v) { fgPick = FG_PICKS.includes(v) ? v : 'auto'; store.set(FG_KEY, fgPick); }
/** The picks, in Settings' order ('thirty': 30 → 60, real frames at 30 a second and GSFG makes the rest). */
export const FG_PICKS = ['auto', 'always', 'thirty', 'off'];
/** How frames are made: 'game' (the game's choice, else blend) | 'blend' | 'ahead'. */
export const frameGenHow = () => fgHow;
export function setFrameGenHow(v) { fgHow = ['game', 'blend', 'ahead'].includes(v) ? v : 'game'; store.set(FG_HOW_KEY, fgHow); }
// screens frame generation fills: 90 Hz and up (60 fps on 90 Hz is one or two refreshes a frame); 30 → 60 fills a
// 60 Hz screen too (one made frame for each real one: a console's 30 shown at 60)
const FG_HZ = 90;
const fgMinHz = def => fgPick === 'thirty' || autoPhone(def) ? 60 : FG_HZ;
/*
 * Auto on a phone (Rob, 2026-11-15): a 3D game draws 60 frames a second with no frames made between, and where it can't
 * hold 60 (the 3D kit stepped it down to 30, a low phone starts there, or the phone is saving power) it draws 30 and
 * frame generation makes one frame between each pair: 30 → 60's way (the frame between made first and each real frame
 * given two refreshes of the chip, pace 'lead'; a spare refresh at 120 Hz where its code runs late). Auto used to fill only a screen of 90 Hz and up,
 * and only where a real frame and a made one each fit one refresh at the screen's top rate (7.5 ms at 120 Hz), which no
 * Next Gen game's real frame does on the Fold 8: so it never came on there, and a game that couldn't hold 60 went to
 * 30 frames a second with nothing made between, or gave up its picture. Auto fills no higher than 60 on a phone.
 */
const autoPhone = def => fgPick === 'auto' && !computer() && is3D(def);
/** 30 → 60 for this game now: the player's pick, or Auto on a phone where the game draws under 45 (rate, or its own) or the phone saves power. */
export function thirtyFor(def, rate) {
  if (fgPick === 'thirty') return true;
  return autoPhone(def) && ((rate ?? realFps(def)) < 45 || fgSaving());
}
const gameOf = id => speed.game?.id === id ? speed.game : null;
/**
 * 30 → 60's real frame rate on this screen: about 30, a whole number of refreshes apart (60 and 120 Hz: 30;
 * 144 Hz: 28.8, five refreshes; 90 Hz: 30, three).
 */
export const thirtyRate = (rate = hz) => rate / Math.max(2, Math.round(rate / 30));
/**
 * 30 → 60 with a spare refresh (a game whose real frame keeps the main thread past a 60 Hz refresh, so the refresh
 * for the frame made between came too late): the screen's slowest rate of 120 Hz or more that is a whole number of
 * 60s (0: none). The one frame made between is shown on the middle refresh, or on the one after if the real
 * frame's code ran over: four refreshes a real frame instead of two, 60 different pictures a second either way.
 */
export function slackRate(rates = screen.rates) {
  const ok = (rates || []).filter(r => r >= 110 && Math.abs(r / 60 - Math.round(r / 60)) < .04).sort((a, b) => a - b);
  return ok[0] || 0;
}
const slackOn = def => thirtyFor(def) && settled[def?.id]?.fgSlack === 2 && !!slackRate();
/** 30 → 60 makes one frame between each pair of real ones, whatever the screen's rate (hd3d-gpu.js GpuChain: fgo.one). */
export const frameGenOne = (def = speed.game) => thirtyFor(def);
/**
 * The 3D kit found 30 → 60's refresh between real frames didn't come in time for this game (its real frame's code
 * ran past a refresh): from now on it asks the screen for slackRate(), and the picture due there is shown on the
 * middle refresh or the one after. False if it already does, or the screen has no such rate.
 */
export function frameGenSlack(id, why = '') {
  if (!id || !thirtyFor(gameOf(id)) || settled[id]?.fgSlack === 2 || !slackRate()) return false;
  settle(id, { fgSlack: 2 }); note(id, `${slackRate()} Hz${why ? ` after ${why}` : ''}`); return true;
}
// the most refreshes per real frame a game that switched itself to ahead still guesses (60 fps on a 144 Hz
// screen is 2.4); past it the frames between are blended (frameGenFor)
const AHEAD_MAX = 2.5;
/* Battery and heat (src/kit/power.js): in Auto, while the phone is warm, in its power saving mode or low on
   battery and not charging, every 3D game draws half the frames and makes the rest. */
export const fgSaving = () => fgPick === 'auto' && power.saving;
/* Stutter shield: a game drawing every refresh whose frames start coming late (two late in a second)
   gets frame generation at once, for two seconds after the last late one, so the refreshes it would
   miss show made frames instead of the same frame twice. src/main.js reports the late frames. */
const late = [];
let shieldUntil = 0;
export function frameLate(now) {
  if (autoPhone(speed.game) || fgPick === 'auto' && bigHandheld() && is3D(speed.game)) return;   // (a phone's Auto fills only to 60, by stepping down: not for a moment, and not past the screen's 60)
  late.push(now); while (late.length && now - late[0] > 1000) late.shift();
  // (not where a made frame wouldn't fit a refresh: frames made then would come late too)
  if (late.length >= 2 && frameGenFits(speed.game, hz / 2)) shieldUntil = now + 2000;
}
const shieldOn = () => typeof performance !== 'undefined' && performance.now() < shieldUntil;
// the real frame rate with frame generation on (0: it isn't)
function fgRate(def) {
  const f = realFps(def);
  // 30 → 60: about 30 a second, a whole number of refreshes apart
  if (thirtyFor(def)) return thirtyRate(hz);
  if (autoPhone(def)) return 0;   // (Auto on a phone: 60 drawn, nothing made)
  if (fgPick === 'auto' && bigHandheld() && is3D(def)) return 0;   // (a top handheld's Auto: 60 drawn, nothing made)
  // Auto: a game that can't reach the screen's rate (it settled lower); Always, saving power or riding
  // out a busy spell: half the screen's rate (or the game's own, if lower)
  const real = fgPick === 'always' || fgSaving() || shieldOn() ? Math.min(f, hz / 2) : f < hz * .9 ? f : 0;
  // at least 25 real frames a second, and at least half a refresh between them to fill
  return real >= 25 && hz / real >= 1.4 ? real : 0;
}
/** Frame generation could come on for this game here (the 3D kit then has the scene write motion, so it can start without a rebuild). */
export function frameGenReady(def) {
  if (!is3D(def) || def.frameGen === false) return false;
  return !!speed.forceFrameGen || (steerFor(def.id).frameGen !== false && fgPick !== 'off' && hz >= fgMinHz(def) && pick === 'auto' && !fgOff(def.id));
}
/**
 * Whether the 3D kit makes frames between this game's real ones now: 'blend' | 'ahead' | false.
 * Needs the game's view on WebGPU (speed.gpu, set by the 3D kit), a screen of 90 Hz or more and the
 * game running below it (Auto), or able to (Always, saving power, the stutter shield). speed.forceFrameGen (tests) skips the checks.
 */
export function frameGenFor(def) {
  if (!is3D(def) || def.frameGen === false) return false;
  const how = fgHow !== 'game' ? fgHow : def.frameGen === 'ahead' ? 'ahead' : 'blend';
  if (speed.forceFrameGen) return speed.forceFrameGen === true ? how : speed.forceFrameGen;
  if (fgPick === 'off' || steerFor(def.id).frameGen === false || !speed.gpu || hz < fgMinHz(def) || fgOff(def.id) || pick !== 'auto') return false;   // a pinned rate is what the screen shows
  const real = fgRate(def);
  if (!real) return false;
  // Auto (not Always or 30 → 60, the pick or a phone's): only where a real frame and a made frame each fit a refresh by the chip's times
  if (fgPick === 'auto' && !frameGenFits(def, real)) return false;
  // A guess ahead holds for one frame. With two or three to make between real frames (a game at 30 on
  // a 120 Hz screen: the last of them three quarters of a real frame past the newest) a running figure
  // comes apart, so those are blended between real frames instead; unless ahead is the player's pick or
  // the game's own (a game that must not lag says so).
  return how === 'ahead' && hz / real > AHEAD_MAX && fgHow === 'game' && def.frameGen !== 'ahead' ? 'blend' : how;
}
/**
 * The 3D kit found blend's refreshes too full for this game on this phone (pace 'after': a made frame shares
 * the real frame's refresh): from now on its pace is 'first' (each refresh holds one frame's work). False if it
 * already is.
 */
export function frameGenPace(id, why = '') {
  if (!id || settled[id]?.fgPace === 'first') return false;
  // (not 30 → 60: its pace, 'lead', already gives every frame a refresh of its own, and the real frame two)
  if (thirtyFor(gameOf(id))) return false;
  settle(id, { fgPace: 'first' }); note(id, `pace first${why ? ` after ${why}` : ''}`); return true;
}
// what frame generation tried for each game this session, for frameGenStatus (the frame lab's GSFG line)
const fgTrail = new Map();
const note = (id, t) => { const a = fgTrail.get(id) || []; a.push(t); fgTrail.set(id, a.slice(-4)); };
/**
 * Blend's pace for this game now (hd3d-gpu.js GpuChain): 'lead' (30 → 60) makes and shows the frame between the last
 * two real frames on the newest real frame's own refresh, before that frame is drawn, sends the new one's work to the
 * chip once that picture is handed over (submit.js deferSends), and shows the last real frame on the refresh between:
 * the made frame has a refresh of the chip to itself and the real frame two, whatever the chip's clock, a refresh
 * later than 'early' (the tour's run of the old order: the last real frame shown first, and the made frame behind
 * its own real frame on the chip). 'after' makes a frame on the real frame's own refresh (the least delay, where the
 * chip has room for both), 'first' shows the last real frame there and makes every frame on a refresh of its own (a
 * refresh later, but no refresh holds two frames' work). steps: refreshes per real frame; one that isn't whole
 * (60 fps on 90 Hz) is always 'after'. speed.pace (tests, the tour) decides for it.
 */
let paceWas = '';
export function frameGenPaceOf(def, steps) {
  if (speed.pace) return speed.pace;
  if (Math.abs(steps - Math.round(steps)) > .05) return (paceWas = 'after');
  const c = speed.cost, made = madeGuess(), rf = 1000 / hz;
  const was = settled[def?.id];
  // 30 → 60: always 'lead' (a 'first' kept from an older build, or from Auto, is not for it: 'first' gives the real
  // frame one refresh of the chip where 'lead' gives it two). It goes from 60 Hz to the spare refresh at 120 Hz where
  // its refreshes between don't come, then pauses.
  if (thirtyFor(def)) return (paceWas = 'lead');
  if (was?.fgPace === 'first' || was?.fgHow === 'ahead' || c.id !== (def?.id ?? null) || !(c.nr >= READS) || !(made > 0)) return (paceWas = 'first');
  return (paceWas = c.real + made < rf * (paceWas === 'after' ? .8 : .65) ? 'after' : 'first');
}

/* ---------- the chip's time, for frame generation's checks ---------- */
// speed.cost: the graphics chip's time in ms for the game being played (id): real, a real frame's own (from frames
// that kept the chip busy: a phone clocks its chip down at half rate), and made, a made frame's (the pair's
// shared work counted in); null until the phone has told it (WebGPU timestamps, hd3d.js gpuTime); nr and nm:
// how many reads each is from (a check goes by three or more). A made frame's time for each million pixels on
// screen is kept on the phone, so whether to step a game down to frames made between has a figure to go by before
// it has made any (only that: a guess never keeps frame generation off, or a slow figure kept from an older
// build would stop it from ever being tried again).
// (2: the figure kept before 2026-11-22 had the made frames' shared work divided among the few that weren't dropped)
const FG_COST_KEY = 'gs_fg_cost2';
let madePerMpx = +store.get(FG_COST_KEY, 0) || 0, costSaved = 0;
const ease = (a, b) => a > 0 ? a * .8 + b * .2 : b;
/** The 3D kit read the chip's times (ms; null: not this time) for the game being played. */
export function chipCost(id, real, made) {
  const c = speed.cost;
  if (c.id !== (id ?? null)) { c.id = id ?? null; c.real = c.made = null; c.nr = c.nm = 0; }
  if (real > 0) { c.real = ease(c.real, real); c.nr++; }
  if (made > 0) {
    c.made = ease(c.made, made); c.nm++;
    if (speed.outMpx > 0) { madePerMpx = ease(madePerMpx, made / speed.outMpx); const now = Date.now(); if (now - costSaved > 30000) { costSaved = now; store.set(FG_COST_KEY, +madePerMpx.toFixed(3)); } }
  }
}
const madeGuess = () => speed.cost.made > 0 ? speed.cost.made : madePerMpx > 0 && speed.outMpx > 0 ? madePerMpx * speed.outMpx : null;
const READS = 3;
/**
 * Whether frames made between this game's real ones (rate real frames a second) fit this phone, by the chip's
 * times: a refresh's picture reaches the screen only once all the work sent in it is done (one queue on the
 * chip), so the real frame and each made frame need a refresh each (pace 'first'), or the two of them one
 * refresh where the made frame shares the real one's (a rate that isn't a whole number of refreshes). So it
 * can't rescue a game whose real frames take the chip longer than a refresh. True while the times aren't
 * known: it is tried, and the 3D kit turns it off if the refreshes between don't come.
 *
 * 30 → 60 while it runs is not judged by the chip's times at all (guess false: true). A phone clocks its chip down
 * until the work fills the time it is given, so at 30 real frames a second the times say how low the clock is, not
 * whether the frames fit: the Fold 8's forest, 2026-11-22, read 20.8 ms for a real frame at 30 drawn that takes
 * 6.6 ms with the chip busy, and by those times 30 → 60 turned itself off, or never came on. What the chip actually
 * finished decides instead (the 3D kit's check: GpuChain.behind, frameGenPause). Only the question before the step
 * down to 30 (frameGenCould, guess true: asked at 60 drawn, where a chip that can't keep up is at its full clock and
 * its times mean what they say) is still answered by them: the real frame and the made one within two 60 Hz refreshes.
 */
// guess: a made frame's time may come from the figure kept on the phone (see above)
export function frameGenFits(def, rate = 0, guess = false) {
  const c = speed.cost, lim = 900 / hz;
  if (c.id !== (def?.id ?? null)) return true;
  const real = c.nr >= READS ? c.real : null, made = c.nm >= READS ? c.made : guess && c.made == null ? madeGuess() : null;
  const n = rate > 0 ? hz / rate : 2, whole = Math.abs(n - Math.round(n)) < .05;
  if (whole && rate > 0 && thirtyFor(def, rate)) { if (!guess) return true; const win = 900 / rate; return !((real || 0) + (made || 0) > win) && !(made > win / 2); }
  return whole ? !(real > lim) && !(made > lim) : !((real || 0) + (made || 0) > lim);
}
/**
 * The graphics chip's time (ms) a real frame of this game may take before the 3D kit stops raising its quality, with
 * frame generation on (hd3d.js roomUp): eight tenths of a refresh; with 30 → 60's pace ('lead'; 'early' the same), the
 * real frame and the frame made between have two 60 Hz refreshes of the chip, so about one and six tenths of a
 * refresh less the made frame's time.
 */
export function frameGenRoom(def) {
  const rf = 1000 / hz, two = speed.pace ? speed.pace === 'early' || speed.pace === 'lead' : thirtyFor(def) && frameGenFor(def) === 'blend';
  return two ? 800 / thirtyRate(hz) - (madeGuess() || rf * .2) : .8 * rf;
}
/** Auto would make frames between for this game at rate real frames a second, and they'd fit (frameGenFits). */
export function frameGenCould(def, rate) {
  if (!is3D(def) || def.frameGen === false || fgPick === 'off' || steerFor(def.id).frameGen === false || !speed.gpu || hz < fgMinHz(def) || fgOff(def.id) || pick !== 'auto') return false;
  return rate >= 25 && hz / rate >= 1.4 && frameGenFits(def, rate, true);
}
/** One line for Settings: whether the game on screen makes frames in between now, and if not, why. */
export function frameGenStatus(def) {
  const name = def?.title || 'This game';
  if (!def || !is3D(def)) return 'Only Next Gen and AR games use it; the game on screen isn’t one.';
  if (def.frameGen === false) return `${name} turns it off.`;
  if (fgPick === 'off') return 'Off.';
  if (pick !== 'auto') return `Off while Frame rate is set to ${pick}: set it to Auto.`;
  if (hz < fgMinHz(def)) return `Off: this screen runs at ${hz} Hz, so there are no refreshes in between to fill.${fgPick !== 'thirty' ? ' 30 → 60 fills a 60 Hz screen.' : ''}`;
  if (!speed.gpu) return `Off: ${name} draws with WebGL here (an effect it uses isn’t ready for WebGPU).`;
  if (fgOff(def.id)) { const secs = Math.max(1, Math.ceil((fgPaused.get(def.id).until - clock()) / 1000)); return `Paused for ${name}, and tried again in ${secs > 90 ? `${Math.round(secs / 60)} min` : `${secs} s`}: the phone was too busy for the frames in between${fgWhy.get(def.id) ? ` (${fgWhy.get(def.id)})` : ''}.${fgTrail.get(def.id)?.length ? ` Before that: ${fgTrail.get(def.id).join('; ')}.` : ''}`; }
  const fr = fgRate(def);
  if (fr && fgPick === 'auto' && !frameGenFits(def, fr)) return `Off for ${name}: a frame takes the graphics chip longer than a refresh holds (${(1000 / hz).toFixed(1)} ms), so frames made between would come late.`;
  const how = frameGenFor(def);
  if (how) {
    const t30 = thirtyFor(def), real = Math.round(fpsFor(def)), why = t30 ? (how === 'blend' ? ', each real frame given two refreshes of the graphics chip' : '') + (slackOn(def) ? `, the screen at ${hz} Hz so the frame between has a spare refresh` : '') + (fgPick === 'auto' ? (fgSaving() ? `, ${power.why || 'saving power'}` : ', it couldn’t hold 60 here') : '') : fgPick === 'always' ? '' : shieldOn() ? ', riding out a busy moment' : fgSaving() ? `, ${power.why || 'saving power'}` : '';
    return `${name}: draws ${real} frames a second and makes ${t30 ? real : Math.round(hz - real)} more (${how}${why}).`;
  }
  const f = realFps(def);
  if (autoPhone(def) && f >= 45) return `${name} draws ${Math.round(f)} frames a second itself here, so Auto makes none. If it can’t hold that, it draws 30 and makes the other 30.`;
  return f >= hz * .9 ? `${name} already draws ${Math.round(f)} frames a second, the screen’s rate, so Auto leaves it (until the phone is warm or low on battery). Pick Always to try it.`
    : `${name} runs at ${Math.round(f)} frames a second here, too few to fill in between.`;
}
/**
 * The 3D kit found the phone too busy for this game's frames between (most of them dropped with the chip behind, or
 * their refreshes not coming): no frame generation for it for a while, then it is tried again. Half a minute the
 * first time, two minutes the next, then eight, until it has held for a minute (frameGenHeld). It used to stay off
 * until the app was closed, whatever had made those three seconds bad. Returns the pause in seconds.
 * (Auto on a phone stepped the game to 30 for the frames made between: without them it goes back to 60, and the 3D kit's other steps
 * take over: 30 frames a second with nothing made between is what a game gets only once nothing else is left.)
 */
export function frameGenPause(id, why = '') {
  if (!id) return 0;
  const p = fgPaused.get(id) || { n: 0, until: 0, held: 0 }, ms = FG_PAUSE[Math.min(p.n, FG_PAUSE.length - 1)];
  p.until = clock() + ms; p.n++; p.held = 0; fgPaused.set(id, p); fgWhy.set(id, why);
  const def = gameOf(id), s = settled[id];
  if (def && fgPick === 'auto' && autoPhone(def) && s?.fps && s.fps < autoFps(def)) { settled[id] = { ...noFps(s), at: Date.now() }; store.set(SETTLE_KEY, settled); }
  return ms / 1000;
}
/** The 3D kit found this game's frames between made and shown for another three seconds: after a minute of that, its next pause (if any) is a short one again. */
export function frameGenHeld(id) { const p = fgPaused.get(id); if (p && !fgOff(id) && ++p.held >= FG_HELD) fgPaused.delete(id); }
const fgWhy = new Map();

/* ---------- when pictures could have reached the screen ---------- */
/**
 * When each picture could first be on screen, going by when the chip finished its work (marks: the 3D kit's HD.fgDone,
 * each { kind, at, done, busy }; stamps: every refresh's time in the run; rf: a refresh in ms; the phone test tour). A picture is taken to
 * reach the screen on the first refresh after its work was done, counted from the refresh it was sent on; one sent
 * before the rest of its frame's code (busy) is heard of only when that code ends, so where the code itself ran past
 * the refresh it says nothing (unsure). → { n, ok: { made, real } (pictures, and those ready for the very next
 * refresh), unsure, gaps (ms between the refreshes that would have shown something new) }
 */
export function onScreen(marks, stamps, rf) {
  const n = { made: 0, real: 0 }, ok = { made: 0, real: 0 }, at = [];
  let unsure = 0, i = 0;
  for (const m of [...marks].sort((a, b) => a.at - b.at)) {
    while (i + 1 < stamps.length && stamps[i + 1] <= m.at) i++;
    const s = stamps[i];
    if (!(s <= m.at) || m.at - s > 250 || !(m.done > 0) || !(m.kind in n)) continue;
    const slots = Math.max(1, Math.ceil((m.done - s) / rf - .05));
    if (m.busy && slots > 1 && m.done - m.busy < 2) { unsure++; continue; }
    n[m.kind]++; if (slots === 1) ok[m.kind]++;
    at.push(s + slots * rf);
  }
  at.sort((a, b) => a - b);
  const gaps = []; let last = null;
  for (const t of at) { if (last != null && t - last > rf * .5) gaps.push(t - last); if (last == null || t - last > rf * .5) last = t; }
  return { n, ok, unsure, gaps };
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
  let f = pick === 'auto' ? Math.min(autoFps(def), heldFps(def.id)) : pick;
  if (def.fps) f = Math.min(f, def.fps);
  f = Math.max(30, Math.min(f, top));
  // frame generation could fill in (as frameGenFor, at the screen's fastest rate) and the game runs below it
  const t30 = thirtyFor(def, f);
  const fg = is3D(def) && def.frameGen !== false && (!!speed.forceFrameGen
    || (fgPick !== 'off' && pick === 'auto' && top >= fgMinHz(def) && speed.gpu && !fgOff(def.id) && (!autoPhone(def) || t30) && (fgPick !== 'auto' || frameGenFits(def, t30 ? thirtyRate(60) : f))));
  // 30 → 60: 60 Hz (each real frame two refreshes, one of them made), where the screen offers it (forced on too:
  // the phone test tour's runs are shown at the rate a game drawn that way gets)
  if (fg && t30) return (slackOn(def) && slackRate()) || pickRate(screen.rates, 60, false);
  return pickRate(screen.rates, f, fg && f < top * .9);
}
/** The feed, every refresh: the game being played (null between rounds, paused, or in the feed). */
// (standIn: the engine test scenes' frame generation runs (src/detail-tour.js) ask for the screen as a game drawn that way would)
export function screenWish(def) { def ||= speed.standIn; askRate(def ? screenWant(def) : 0); }

/** The game on screen (set by the feed), so the 3D kit can remember things per game. */
// offscreen: true while the feed draws a card that isn't the one on screen (one being added below).
// gpu: the 3D kit draws the game on screen with WebGPU (frame generation needs it). between: set by
// the 3D kit after a real frame when it has a made frame to show; the feed calls it on the next
// refresh it skips (src/main.js).
// busy(): the feed is moving or under a finger; playing(): a round is being played. Both set by the
// feed (src/main.js): the 3D kit keeps heavy work it can put off (card pictures) out of those moments.
// inputAt: when a finger, key or pad last moved the game on screen (performance.now(), set by the feed).
// shield: the stutter shield is on (frameLate()).
// standIn: a game definition the engine test scenes stand in for while no round is played (the screen's rate is asked for as for it).
// clock: (tests) the time in ms that frame generation's pauses go by, in place of the page's clock.
// desktop: running in the Mac and Windows app (src/desktop.js; tests may set it). klass: a class pinned in place of this phone's (tests)
// handheld: a games handheld's class ('top' | 'mid'; null: not one; src/desktop.js): a 'top' one is played as a computer held
// to 60 in 3D, a 'mid' one as a phone, though desktop is true
export const speed = { game: null, offscreen: false, gpu: false, between: null, forceFrameGen: null, pace: null, standIn: null, clock: null, inputAt: 0, cost: { id: null, real: null, made: null, nr: 0, nm: 0 }, outMpx: 0, busy: () => false, playing: () => false, desktop: !!desktop, handheld: handheld?.klass || null, klass: null };
/** Played as a computer: the desktop app, but not a 'mid' handheld (a Steam Deck plays as a phone; a top handheld as a computer held to 60 in 3D). */
export const computer = () => speed.desktop && (!speed.handheld || speed.handheld === 'top');
/** A top games handheld (a ROG Ally): a computer, but 3D at 60 with nothing made between, and its battery no reason to step down. */
export const bigHandheld = () => speed.desktop && speed.handheld === 'top';
Object.defineProperty(speed, 'shield', { get: shieldOn });

/** The 3D kit settled on a tier and frame rate for this game: start there next time. */
export function settle(id, o) {
  if (!id) return;
  const was = settled[id] || {}, now = { ...was, ...o };
  if (was.tier === now.tier && was.fps === now.fps && was.lvl === now.lvl && (was.out | 0) === (now.out | 0) && was.fgPace === now.fgPace && (was.fgSlack || 0) === (now.fgSlack || 0) && JSON.stringify(was.fx || null) === JSON.stringify(now.fx || null)) return;
  now.at = Date.now(); now.v = SETTLE_V; if (now.fps !== was.fps) now.fpsAt = now.at;   // (when the frame rate was stepped, apart from the rest)
  settled[id] = now; store.set(SETTLE_KEY, settled);
}
/** Where this game settled, if that was within the last day (older: forgotten here, so the game starts from the phone's class again). */
export function settledFor(id) {
  const s = settled[id];
  if (s && (s.tier != null || s.lvl != null || s.fps != null) && !(s.v === SETTLE_V && Math.abs(Date.now() - s.at) < SETTLE_MS)) { const keep = lasting(s); if (keep) settled[id] = keep; else delete settled[id]; store.set(SETTLE_KEY, settled); }
  return settled[id] || null;
}
/** The 3D kit can't keep up: step this game's frame rate down one notch (120 -> 60 -> 30). False if it can't. */
export function stepDown(def) {
  if (pick !== 'auto' || !def) return false;
  const f = fpsFor(def), next = computer() ? rateBelow(hz, f) : f > 60 ? 60 : f > 30 ? 30 : 0;
  if (!next) return false;
  settle(def.id, { fps: next }); return true;
}
/** Try one notch up again (after a long spell of easy frames). False if already at Auto's rate. */
export function stepUp(def) {
  if (pick !== 'auto' || !def) return false;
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

// Fixed game tick. A game that sets `tick: 60` in its definition gets update(1/60) called a whole
// number of times each frame, whatever the screen's rate (30, 60, 90 or 120 fps), so a jump, a
// spawn timer or a physics stack plays the same on every phone and a recorded run replays exactly.
// The frame shows the moment between two ticks: draw(c, alpha) gets how far along it is (0..1),
// and the kits use it too (Physics things' sx / sy / sangle, World3D({ smooth: true }) meshes).
//
//   export default { ..., tick: 60, make }
//   draw(c, alpha) { const x = gs.tick.mix(ball.lastX, ball.x); ... }
//
// Games read gs.tick; only the app (src/main.js) moves it on.
//
// One clock for slow motion. gs.tick.slow(.25) slows the game's world to a quarter: the dt every update()
// gets is real time times gs.tick.scale, so whatever the game moves with dt (and every kit it hands that
// dt to: physics, fights, people, particles, rain, cars) slows together, and the sound follows (lower and
// duller). The player's own things that should keep up (the camera, aim, a menu) use gs.tick.real, this
// update's seconds before slowing. It eases in and out by itself, and a hit-stop is slow(0, { for: .06 }).
//
//   const s = gs.tick.slow(.3, { for: 2 });            // two seconds at 30%, eased in over .15 s and out over .3 s
//   gs.tick.slow(0, { for: .05, in: 0, out: 0 });      // a hit-stop: the whole world holds for 3 frames
//   cam.update(gs.tick.real); s.end();                 // the camera at full speed; back now (eased out)
import { currentOwner, register } from './cleanup.js';

const clockState = () => ({ rate: 0, alpha: 1, card: null, steps: 0, real: 0 });
let state = clockState();
const watchers = new Set();   // kits that follow the clock (sound.js): fn(scale, card), when it changes

// The clock of one card: the slows asked for, the scale now and the world seconds this round.
const NONE = { scale: 1, slows: [], world: 0, sound: 1 };
const clockOf = card => card ? card.clock ||= { scale: 1, slows: [], world: 0, sound: 1 } : NONE;
function ownerCard() { return currentOwner() || state.card; }
// where the slows want the scale over the step just taken (the lowest wins), each eased in from 1 and out back
// to 1, by real time: read at the middle of the step, so a hit-stop of .05 s holds three ticks of 1/60
function wantOf(c, half) {
  let k = 1, snd = 1;
  for (const s of c.slows) {
    const t = s.t - half, inn = s.in, hold = s.for, out = s.out;
    let w;
    if (s.endAt != null || t >= inn + hold) { const from = s.endAt ?? inn + hold; w = (out > 0 ? 1 - smooth((t - from) / out) : 0) * (s.held ?? 1); }
    else w = t < inn ? smooth(t / inn) : 1;
    const v = 1 - (1 - s.k) * w;
    if (v < k) k = v;
    if (s.sound && v < snd) snd = v;
  }
  return [k, snd];
}
const smooth = x => x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x);
// moves a card's clock on by `real` seconds; returns the world seconds that are
function advance(card, real) {
  const c = clockOf(card); state.real = real;
  if (!c.slows.length) { if (c.scale !== 1) setScale(card, c, 1, 1); c.world += real; return real; }
  for (const s of c.slows) {
    s.t += real;
    // (ending early: the ease out starts from where it had got to)
    if (s.endAt == null && s.ending) { const t = s.t - real, inn = s.in; s.held = t < inn ? smooth(t / inn) : 1; s.endAt = s.t - real; s.ending = false; }
  }
  const [k, snd] = wantOf(c, real / 2);
  c.slows = c.slows.filter(s => !(s.t >= (s.endAt ?? s.in + s.for) + s.out));
  setScale(card, c, k, snd);
  const w = real * k; c.world += w; return w;
}
function setScale(card, c, k, snd) {
  const was = c.sound; c.scale = k; c.sound = snd;
  if (!state.isolated && (Math.abs(was - snd) > 1e-4 || (snd === 1 && was !== 1))) for (const fn of watchers) { try { fn(snd, card); } catch (e) { console.warn('[tick]', e); } }
}
const hooks = new WeakMap();   // card -> Set of weak refs to things with blend(alpha) (World3D smooth meshes)

/** Ticks per second a definition asks for: 0 (off) or 10..240. `true` means 60. */
export function tickRate(def) {
  const t = def && def.tick;
  if (t === true) return 60;
  const n = Number(t);
  return n >= 10 && n <= 240 ? Math.round(n) : 0;
}

/** What games see: read-only. */
export const tick = Object.freeze({
  /** Ticks per second for the game being played, or 0 when it runs one update per frame. */
  get rate() { return state.rate; },
  /** True when the game runs on a fixed tick. */
  get on() { return state.rate > 0; },
  /** Seconds in one tick (1 / rate), or 0 when off. */
  get dt() { return state.rate ? 1 / state.rate : 0; },
  /** Where the frame being drawn is between the last two ticks: 0 the one before, 1 the newest (always 1 when off). */
  get alpha() { return state.alpha; },
  /** Ticks since the round started: a steady clock for replays and timers. */
  get count() { return state.steps; },
  /** How fast the game's world runs now: 1 normally, less in slow motion (0 holds it still). update(dt) gets real time times this. */
  get scale() { return clockOf(ownerCard()).scale; },
  /** This update's real seconds, before slowing: for what keeps up with the player in slow motion (the camera, aim, a menu). */
  get real() { return state.real; },
  /** World seconds since the round started (slowed with the world). */
  get world() { return clockOf(ownerCard()).world; },
  /** True while anything is slowed. */
  get slowed() { return clockOf(ownerCard()).slows.length > 0; },
  /**
   * Slows the game's world to `k` of its speed (0..1): for `for` real seconds (Infinity: until end()),
   * eased in over `in` and back out over `out`. Several at once: the slowest wins. sound: false keeps the
   * sound as it is (it drops lower and duller with the world otherwise). Returns { end(), on }; the round's
   * end clears them all.
   */
  slow(k = .3, { for: hold = Infinity, in: inn = .15, out = .3, sound = true } = {}) {
    const c = clockOf(ownerCard()); if (c === NONE) return { end() {}, get on() { return false; } };
    const s = { k: Math.max(0, Math.min(1, +k || 0)), t: 0, in: Math.max(0, +inn || 0), for: Math.max(0, hold ?? Infinity), out: Math.max(0, +out || 0), sound: !!sound, endAt: null, ending: false };
    c.slows.push(s);
    return { end() { if (s.endAt == null) s.ending = true; }, get on() { return c.slows.includes(s); } };
  },
  /** Back to full speed at once, every slow ended. */
  unslow() { const card = ownerCard(), c = clockOf(card); if (c === NONE) return; c.slows = []; setScale(card, c, 1, 1); },
  /** The value to draw between where it was before the last tick and where it is now. */
  mix(before, now, alpha = state.alpha) { return before + (now - before) * alpha; },
  /** The same for angles (radians), turning the short way round. */
  turn(before, now, alpha = state.alpha) {
    let d = (now - before) % (Math.PI * 2);
    if (d > Math.PI) d -= Math.PI * 2; else if (d < -Math.PI) d += Math.PI * 2;
    return before + d * alpha;
  },
});

/**
 * Kits: call obj.blend(alpha) before each frame of the card being made right now is drawn (World3D
 * puts its meshes between ticks). Held weakly, so a world from an earlier round can still be
 * collected. Returns false outside make() / reset().
 */
export function onBlend(obj) {
  const card = currentOwner(); if (!card) return false;
  let set = hooks.get(card); if (!set) hooks.set(card, set = new Set());
  set.add(typeof WeakRef === 'function' ? new WeakRef(obj) : { deref: () => obj }); return true;
}

/* ---------- app only (src/main.js) ---------- */

/** One opaque key per replay, shared across its synchronous callbacks. */
export const isolatedClock = () => state.isolated || null;

/** A replay owns a separate clock. Enter only for synchronous work and leave the live card as it was. */
export function isolatedTicks() {
  const clock = { ...clockState(), isolated: {} };
  return fn => {
    const previous = state;
    state = clock;
    try { return fn(); } finally { state = previous; }
  };
}

/** Most ticks one frame may run: after a long hitch the game slows down rather than freezing to catch up. */
export const MAX_STEPS = 8;

/**
 * Runs a card's updates for a frame of `dt` seconds. Fixed tick: whole ticks, run just far enough
 * that the game is at or a little past "now" (so the frame never shows the past: no added delay),
 * the rest carried to the next frame; otherwise one update(dt). nominal: the frame's planned length
 * (1 / fps): a frame a little early or late counts as exactly that, so a 60 fps game on a 60 tick
 * runs one update every frame instead of now and then none and then two. Returns the updates run.
 */
export function runTicks(card, rate, dt, update, nominal = 0) {
  state.card = card; state.rate = rate;
  if (!rate) { state.alpha = 1; update(advance(card, dt)); return 1; }
  const h = 1 / rate;
  if (nominal && Math.abs(dt - nominal) < nominal * .3) dt = nominal;
  card.tickLeft = (card.tickLeft || 0) + dt;
  let n = 0;
  // (slow motion keeps the ticks real, 60 a second, and gives each one less world time: physics takes
  // smaller steps rather than fewer, and a replay slows exactly as it did, tick for tick)
  while (card.tickLeft > 1e-7 && n < MAX_STEPS) { card.tickLeft -= h; state.steps++; update(advance(card, h)); n++; }
  if (card.tickLeft > 1e-7) card.tickLeft = 0;   // too far behind: let it go
  // the game is now up to tickLeft (<= 0) seconds ahead: draw that far back from its newest tick
  state.alpha = alphaOf(card, rate);
  return n;
}
const alphaOf = (card, rate) => rate ? Math.min(1, Math.max(0, 1 + (card.tickLeft || 0) * rate)) : 1;

/** Before drawing a card: its alpha, and its kits' meshes put between ticks. */
export function beforeDraw(card, rate) {
  if (state.card !== card) { state.card = card; state.rate = rate; state.alpha = alphaOf(card, rate); }
  const set = hooks.get(card);
  if (set) for (const r of set) { const o = r.deref(); if (!o) { set.delete(r); continue; } try { o.blend(state.alpha); } catch (e) { console.warn('[tick]', e); } }
  return state.alpha;
}

/** A new round: the tick clock starts again, at full speed. */
export function resetTicks(card) {
  card.tickLeft = 0; state.steps = 0; if (state.card === card) state.alpha = 1;
  const c = card.clock; if (c) { c.slows = []; c.world = 0; setScale(card, c, 1, 1); }
}

/** One update outside runTicks (the playtester): the card's clock moves on by `real` seconds; returns the world seconds. */
export function clockStep(card, real) { state.card = card; return advance(card, real); }

// the round is over (or the card goes): back to full speed, and the sound with it
register('clock', { stop() { const card = state.card, c = card?.clock; if (c) { c.slows = []; setScale(card, c, 1, 1); } } });

/** Kits that follow the clock (sound.js): fn(scale for sound, card) whenever it changes; returns a remover. */
export function onScale(fn) { watchers.add(fn); return () => watchers.delete(fn); }

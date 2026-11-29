// Hearing the beat of music in the room through the microphone (gs.hear Groove): whatever is playing (a phone, a radio,
// the game's own music), found on the device from the sound itself, for dancing and rhythm games. Nothing heard is kept
// or leaves the device.
//
// How: a little audio worklet (groove-worklet.js) gives how loud a low band and the rest are every 10 ms. A sudden rise
// in loudness is an onset (a drum hit, a strum). The onsets of the last eight seconds are compared with themselves
// shifted by every beat length from 70 to 180 a minute, and the length that lines up best is the tempo (with a gentle
// preference for 90 to 140, where most songs dance). Then the beat's position is the shift of a comb of that spacing that
// catches the most onsets. A clock keeps the beat between estimates and is nudged towards each new one, so a dancer
// never jumps about, and keeps going through a quiet bar.
//
//   groove = new Groove();                  // in make() or reset()
//   tap: groove.start();                     // resolves false with no microphone
//   update(dt) { const b = groove.now(); if (b) dance(b.phase, b.bpm); }   // null until it hears a steady beat
//   groove.onBeat(({ beat, bpm }) => stomp());
//
// BeatTracker is the sums alone (no audio), so it can be tested anywhere.
import { register } from './cleanup.js';

const HOP = .01;                 // seconds between onset values
const KEEP = 8;                  // seconds of onsets looked at
const MIN_BPM = 70, MAX_BPM = 180;
const EVERY = .5;                // seconds between estimates

export class BeatTracker {
  constructor({ hop = HOP, keep = KEEP } = {}) {
    this.hop = hop; this.n = Math.round(keep / hop);
    this.onsets = new Float32Array(this.n); this.at = 0; this.count = 0; this.t = 0;
    this.prev = null; this.lastEst = -Infinity;
    /** The tempo heard, in beats a minute (0 until it has one). */
    this.bpm = 0;
    /** How sure it is that there is a steady beat, 0..1. */
    this.confidence = 0;
    // the beat clock: when a beat falls (seconds, in the same time as push), and the beat length
    this.beatAt = 0; this.period = 0;
  }

  /** One hop's loudness per band (log energies, any scale), at time t in seconds. Returns this. */
  push(bands, t) {
    let o = 0;
    if (this.prev) for (let i = 0; i < bands.length; i++) o += Math.max(0, bands[i] - this.prev[i]) * (i === 0 ? 1.5 : 1);
    this.prev = Float32Array.from(bands);
    this.onsets[this.at] = o; this.at = (this.at + 1) % this.n; this.count++; this.t = t;
    if (t - this.lastEst >= EVERY && this.count > 3 / this.hop) { this.lastEst = t; this.estimate(); }
    return this;
  }

  /** The onsets in time order, oldest first, with their slow average taken off (only the peaks are left). */
  envelope() {
    const n = Math.min(this.count, this.n), out = new Float32Array(n), w = Math.round(.1 / this.hop);
    for (let i = 0; i < n; i++) out[i] = this.onsets[(this.at - n + i + this.n) % this.n];
    const avg = new Float32Array(n); let sum = 0;
    for (let i = 0; i < n; i++) { sum += out[i]; if (i >= 2 * w + 1) sum -= out[i - 2 * w - 1]; avg[Math.max(0, i - w)] = sum / Math.min(i + 1, 2 * w + 1); }
    for (let i = 0; i < n; i++) out[i] = Math.max(0, out[i] - avg[i]);
    return out;
  }

  estimate() {
    const e = this.envelope(), n = e.length, hop = this.hop;
    let energy = 0; for (const x of e) energy += x * x;
    if (energy < 1e-6) { this.confidence *= .7; return; }
    // how well the onsets line up with themselves a beat later, for every beat length
    const lo = Math.round(60 / MAX_BPM / hop), hi = Math.round(60 / MIN_BPM / hop), score = new Float32Array(hi + 2);
    for (let lag = lo - 1; lag <= hi + 1; lag++) { let s = 0; for (let i = lag; i < n; i++) s += e[i] * e[i - lag]; score[lag] = s / (n - lag); }
    let best = 0, bestLag = 0, mean = 0;
    for (let lag = lo; lag <= hi; lag++) {
      const bpm = 60 / (lag * hop), prior = Math.exp(-.5 * Math.pow(Math.log2(bpm / 118) / .9, 2));
      // a beat that also lines up at twice its length is a real beat, not an off-beat
      const s = (score[lag] + .5 * (score[Math.min(hi + 1, lag * 2)] || 0)) * prior;
      mean += score[lag];
      if (s > best) { best = s; bestLag = lag; }
    }
    mean /= hi - lo + 1;
    if (!bestLag) return;
    // between lags: a parabola through the best and its neighbours
    const a = score[bestLag - 1], b = score[bestLag], c = score[bestLag + 1], d = a - 2 * b + c;
    const lag = bestLag + (d < 0 ? Math.max(-.5, Math.min(.5, .5 * (a - c) / d)) : 0), period = lag * hop;
    const sure = Math.max(0, Math.min(1, (b / Math.max(1e-9, mean) - 1.15) / 1.6));
    // where the beats fall: the shift of a comb with that spacing that catches the most onsets (recent ones count more)
    const steps = Math.max(1, Math.round(lag)); let bestPh = 0, bestS = -1;
    for (let ph = 0; ph < steps; ph++) {
      let s = 0;
      for (let k = 0; ; k++) {
        const i = Math.round(n - 1 - ph - k * lag); if (i < 1) break;
        s += (e[i] + .5 * (e[i - 1] + (e[i + 1] || 0))) * Math.pow(.9, k);
      }
      if (s > bestS) { bestS = s; bestPh = ph; }
    }
    const heardBeat = this.t - bestPh * hop;
    this.confidence += (sure - this.confidence) * .5;
    if (this.confidence < .15) return;
    // the clock: a new tempo is taken at once when far off (a new song), else eased towards; the beat likewise
    if (!this.period || Math.abs(period - this.period) / this.period > .08) { this.period = period; this.beatAt = heardBeat; }
    else {
      this.period += (period - this.period) * .3;
      let off = (heardBeat - this.beatAt) / this.period; off -= Math.round(off);
      this.beatAt += off * this.period * .35;
    }
    this.bpm = 60 / this.period;
  }

  /** Where the beat is at time t: { beat (whole beats), phase (0..1) }, or null with no tempo yet. */
  where(t) {
    if (!this.period) return null;
    const b = (t - this.beatAt) / this.period;
    return { beat: Math.floor(b), phase: b - Math.floor(b) };
  }
}


/**
 * Listens for a beat through the microphone (asked for raw, with no echo cancelling, which would take out music this
 * page plays). start() from a tap; stop(). now() gives { beat, phase, bpm, sure } or null. ahead: seconds to be ahead
 * of what was heard (the mic hears a little late). steady(bpm): a beat of its own when it can't hear one (refused, no
 * mic, quiet): now() then falls back to it, with sure 0.
 */
export class Groove {
  constructor({ ahead = .06, steady = 0 } = {}) {
    this.ahead = ahead; this.steady = steady; this.tracker = new BeatTracker(); this.fns = [];
    this.ctx = null; this.heard = false; this.raw = null; this.lastBeat = null; this.t = 0;
  }
  get on() { return !!this.ctx; }
  get bpm() { return this.tracker.bpm; }
  get sure() { return this.tracker.confidence; }
  async start() {
    if (this.ctx) return true;
    try {
      this.stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
      // (false: the browser kept echo cancelling on, and may not hear music this page plays)
      this.raw = this.stream.getAudioTracks()[0]?.getSettings?.().echoCancellation === false;
      const ctx = this.ctx = new AudioContext({ latencyHint: 'interactive' });
      await ctx.audioWorklet.addModule(new URL('./groove-worklet.js', import.meta.url));
      this.src = ctx.createMediaStreamSource(this.stream); this.node = new AudioWorkletNode(ctx, 'gs-bands');
      this.node.port.onmessage = e => { const [lo, hi, t] = e.data; this.tracker.push([lo, hi], t); this.heard = true; };
      this.src.connect(this.node);   // (not on to the speakers: it only listens)
      if (ctx.state !== 'running') await ctx.resume().catch(() => {});
      live.add(this);
      return true;
    } catch (e) {
      console.warn('[gs.hear] Groove: no microphone', e);
      this.stop(); return false;
    }
  }
  stop() {
    try { this.src?.disconnect(); this.node?.disconnect(); } catch { /* gone */ }
    this.stream?.getTracks().forEach(t => t.stop());
    this.ctx?.close().catch(() => {});
    this.ctx = this.stream = this.node = this.src = null; this.heard = false; this.tracker = new BeatTracker(); live.delete(this);
  }
  /** The beat now, or null with none heard yet (or the steady one). Calls the onBeat functions on each new beat. dt: the frame's. */
  now(dt = 0) {
    this.t += dt;
    let b = null;
    if (this.ctx && this.heard && this.tracker.confidence >= .15) { const w = this.tracker.where(this.ctx.currentTime + this.ahead); if (w) b = { ...w, bpm: this.tracker.bpm, sure: this.tracker.confidence }; }
    else if (this.steady) { const x = this.t * this.steady / 60; b = { beat: Math.floor(x), phase: x - Math.floor(x), bpm: this.steady, sure: 0 }; }
    if (b && b.beat !== this.lastBeat) { this.lastBeat = b.beat; for (const f of this.fns) try { f(b); } catch (e) { console.warn('[gs.hear] onBeat', e); } }
    return b;
  }
  /** fn({ beat, phase, bpm, sure }) on each beat (checked in now(): call it each frame). */
  onBeat(fn) { this.fns.push(fn); return this; }
}

const live = new Set();
register('groove', { stop: () => { for (const g of [...live]) g.stop(); } });

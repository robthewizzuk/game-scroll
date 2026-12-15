// Sound kit: richer sound than single sfx() beeps, all made in code (no sound files).
//
//   import { sounds, noise, notes, music } from '../kit/sound.js';
//   sounds.coin();  sounds.jump();  sounds.hurt();  sounds.boom();      // ready-made effects
//   noise(.3, { vol: .08, from: 2000, to: 200 });                        // explosions, hits, wind
//   notes('C5 E5 G5 C6', { len: .08, wave: 'square' });                  // a quick jingle
//   const m = music({ tempo: 120, lead: 'C5 . E5 . G5 . E5 .', bass: 'C3 . . . G2 . . .', drums: 'k . h . s . h .' });
//   m.start();  m.stop();  m.speed(1.2);                                 // looping background music
//
// Everything respects the player's Sound & haptics settings (sound on/off, volume, music on/off). Music stops by itself when the round ends or the
// player swipes to another game, but stop it in your own game-over code too if it should end sooner.
import { timed } from './prof.js';
import { sfx, sound, audio, setSfxOut, delay } from '../sfx.js';
import { Capacitor, registerPlugin } from '@capacitor/core';
import { buildSamples, SAMPLE_RATE } from './zzfx.js';
import { lazy } from './lazy.js';
import { register, own } from './cleanup.js';
import { withPresets } from './mix-presets.js';
import { SETS, VOICES, KITS, voiceFor, makeVoice, makeKit } from './instruments.js';
import { cast as castVoice, wantOf, describe as describeVoice } from './voices.js';
import { fxOf, pcm16, shape, canShape, wordTimes, goodMarks, marksFrom, mouthTrack } from './voice-fx.js';
import { ownVoice, ownVoices, castOwn, speak as ownSpeak, cancel as ownCancel, hurry as ownHurry, readyNow as ownReady, warm as ownWarm, ownSpeed } from './talk.js';
import { respell, spoken, casual as chatty } from './say-words.js';
import { deliveries } from './voice-memory.js';
import { caster, bend, blocked, edgeLoss, muffleOf, Room } from './acoustics.js';
import { linksFor } from './links.js';
import { isolatedClock, onScale } from './tick.js';

/* ---------- notes ---------- */
const NOTE = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
/** Frequency of a note name like 'A4', 'C#5', 'Eb3' (or a number of Hz, passed through). */
export function freq(n) {
  if (typeof n === 'number') return n;
  const m = /^([A-Ga-g])([#b]?)(-?\d)$/.exec(String(n).trim());
  if (!m) return +n > 0 ? +n : 0;   // '523': Hz written as text (notes() takes a line of them)
  const semi = NOTE[m[1].toUpperCase()] + (m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0) + (+m[3] + 1) * 12;
  return 440 * 2 ** ((semi - 69) / 12);
}

/* ---------- one tone, with an envelope (softer than sfx) ---------- */
/**
 * tone(freq, { len, wave, vol, slide, attack, hold, wobble, at }): one note. freq is Hz or a note name.
 * wave: 'square' | 'triangle' | 'sine' | 'sawtooth'. slide: Hz to bend by over the note.
 * hold: seconds it stays at full volume before fading (0: it fades from the start, like a pluck).
 * wobble: [times a second, Hz either way] wavers the pitch (sirens, whistles, springs).
 * at: seconds from now to start it (for scheduling). bus: the mixer channel it plays into (default 'sfx').
 * (when: a time on the sound clock itself, instead of at. music() writes its notes this way: "from now"
 * is read a moment later for each note, and those moments differ by up to a hundredth of a second.)
 */
export function tone(f, { len = .1, wave = 'square', vol = .05, slide = 0, attack = .005, hold = 0, wobble = null, at = 0, when = null, out = null, bus = null } = {}) {
  if (sound.muted || !sound.volume) return;
  const a = audio(); if (!a) return;
  const sp = pitchFor(bus), hz = freq(f) * tune * sp; if (!hz) return;
  if (sp !== 1) { len /= sp; attack /= sp; hold /= sp; slide *= sp; }
  try {
    const { ctx } = a, t = when == null ? ctx.currentTime + at : Math.max(when, ctx.currentTime), v = Math.max(.0002, vol * level);
    const vc = counted(bus) ? claim(ctx, t, len + .02, v * near, wave + Math.round(Math.log2(hz) * 24)) : null; if (vc === false) return;
    const o = ctx.createOscillator(), g = ctx.createGain(); if (vc) vc.cut = cutter(ctx, g, o);
    o.type = wave; o.frequency.setValueAtTime(hz, t);
    if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, hz + slide * tune), t + len);
    if (wobble) { const l = ctx.createOscillator(), lg = ctx.createGain(); l.frequency.value = wobble[0]; lg.gain.value = wobble[1] * tune; l.connect(lg); lg.connect(o.frequency); l.start(t); l.stop(t + len + .02); }
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(v, t + attack);
    if (hold > 0) g.gain.setValueAtTime(v, t + Math.min(len - .005, Math.max(attack, hold)));
    g.gain.exponentialRampToValueAtTime(0.0001, t + len);
    o.connect(g); g.connect(out || route || busIn(bus || playBus)); o.start(t); o.stop(t + len + .02);
  } catch { /* audio unavailable */ }
}
// While a ready-made sound plays with a little variation (see vary below), its notes are tuned and
// levelled by these.
let tune = 1, level = 1;
// Slow motion (gs.tick.slow): the effects started while the world is slowed play lower and longer (not the
// music or the voices), and the whole mix is dulled with it, so the sound slows with the picture.
let slowPitch = 1;
const pitchFor = bus => { if (slowPitch === 1) return 1; const b = bus || playBus; return b === 'music' || b === 'voice' ? 1 : slowPitch; };
onScale(k => {
  slowPitch = k >= .999 ? 1 : Math.max(.5, Math.pow(Math.max(0, k), .3));
  const m = mix; if (!m) return;
  try { m.slow.frequency.setTargetAtTime(20000 * Math.pow(1200 / 20000, 1 - Math.max(0, Math.min(1, k))), m.ctx.currentTime, .03); } catch { /* audio unavailable */ }
});

/* ---------- the voice cap: only so many sounds at once ---------- */
// However many sounds a game asks for at once, only so many play (32 voices, a voice being one tone or one
// burst of noise; the music is never counted). Past that a new sound quieter than every one playing is left
// out, and a louder one takes the place of the quietest (counting how far each has died away), which fades in
// a few milliseconds. The same sound asked for many times at once (twenty coins picked up in one frame) plays
// at most three times. Sounds at a point (Ears) count as loud as they are heard there. A phone keeps its time
// for the game, and a pile of sounds stays a sound and not a roar.
const CAP = 32, SAME = 3, SAME_T = .04;
const cap = { max: CAP, live: [], same: new Map(), played: 0, left: 0, cut: 0 };
let near = 1;   // (while set below 1 by Ears: how loud a sound at its point is heard, so a far one gives way first)
const counted = bus => (bus || playBus) !== 'music';
const loudNow = (v, now) => now <= v.t0 ? v.loud : v.loud * (.3 + .7 * Math.max(0, (v.end - now) / (v.end - v.t0)));
function prune(now) { const L = cap.live; let j = 0; for (let i = 0; i < L.length; i++) if (L[i].end > now) L[j++] = L[i]; L.length = j; }
// Is there room for a sound this loud? (Ears asks before it makes a panner for it.)
function room(ctx, loud) {
  const now = ctx.currentTime; prune(now);
  if (cap.live.length < cap.max) return true;
  for (const v of cap.live) if (loudNow(v, now) < loud) return true;
  return false;
}
// A voice: false (left out), or its entry (give it a cut() to fade it if a louder one needs its place).
function claim(ctx, t0, len, loud, key) {
  const now = ctx.currentTime;
  if (key != null) {
    const k = Math.round(t0 * 50) + ':' + key, s = cap.same.get(k);
    if (cap.same.size > 64) for (const [q, x] of cap.same) if (now - x.t > SAME_T) cap.same.delete(q);
    if (s && now - s.t < SAME_T) { if (s.n >= SAME) { cap.left++; return false; } s.n++; } else cap.same.set(k, { t: now, n: 1 });
  }
  prune(now);
  if (cap.live.length >= cap.max) {
    let q = -1, ql = Infinity;
    for (let i = 0; i < cap.live.length; i++) { const l = loudNow(cap.live[i], now); if (l < ql) { ql = l; q = i; } }
    if (!(ql < loud)) { cap.left++; return false; }
    const old = cap.live.splice(q, 1)[0]; cap.cut++; try { old.cut?.(); } catch { /* ended */ }
  }
  const v = { t0, end: t0 + len, loud, cut: null }; cap.live.push(v); cap.played++; return v;
}
// how to fade one voice out early (its gain, and the sources that feed it)
const cutter = (ctx, g, ...src) => () => { const t = ctx.currentTime; g.gain.cancelScheduledValues(t); g.gain.setTargetAtTime(0, t, .004); for (const s of src) s.stop(t + .03); };
/** Kit and tests: the voice cap now ({ max, playing, played, left, cut }: left out for want of room, cut for a louder one). */
export function voiceCap() { const a = audio(); if (a) prune(a.ctx.currentTime); return { max: cap.max, playing: cap.live.length, played: cap.played, left: cap.left, cut: cap.cut }; }

/* ---------- noise: explosions, hits, snares, wind ---------- */
let noiseBuf = null;
function noiseBuffer(ctx) {
  if (noiseBuf) return noiseBuf;
  noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
  const d = noiseBuf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  return noiseBuf;
}
/**
 * noise(len, { vol, from, to, filter, q, at }): a burst of noise through a filter that sweeps from
 * `from` Hz to `to` Hz. High to low = explosion; short and high = hit or snare; long and low = rumble.
 * filter: 'lowpass' (default) | 'highpass' | 'bandpass'.
 */
export function noise(len = .25, { vol = .08, from = 3000, to = 300, filter = 'lowpass', q = 1, at = 0, when = null, attack = 0, hold = 0, out = null, bus = null } = {}) {
  if (sound.muted || !sound.volume) return;
  const a = audio(); if (!a) return;
  const sp = pitchFor(bus); if (sp !== 1) { len /= sp; attack /= sp; hold /= sp; from *= sp; to *= sp; }
  try {
    const { ctx } = a, t = when == null ? ctx.currentTime + at : Math.max(when, ctx.currentTime), v = Math.max(.0002, vol * level);
    const vc = counted(bus) ? claim(ctx, t, Math.max(len, attack + .01) + .02, v * near, filter + Math.round(Math.log2(Math.max(40, from)) * 12) + ':' + Math.round(Math.log2(Math.max(40, to)) * 12) + ':' + Math.round(len * 40)) : null; if (vc === false) return;
    const src = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain(); if (vc) vc.cut = cutter(ctx, g, src);
    src.buffer = noiseBuffer(ctx); src.loop = true;
    // The filter and the volume start out at their own values, not the browser's (350 Hz, full volume): a burst
    // timed ahead (at, when) can start one sample before the changes timed for the same moment, and that
    // sample of raw noise at full volume is a loud click through a highpass (a hi-hat on the beat, a shatter).
    f.type = filter; f.Q.value = q; f.frequency.value = Math.max(40, from * tune); f.frequency.setValueAtTime(Math.max(40, from * tune), t); f.frequency.exponentialRampToValueAtTime(Math.max(40, to * tune), t + len);
    g.gain.value = attack > 0 ? 0.0001 : v;
    if (attack > 0) { g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(v, t + attack); } else g.gain.setValueAtTime(v, t);
    if (hold > 0) g.gain.setValueAtTime(v, t + Math.min(len - .005, Math.max(attack, hold)));
    g.gain.exponentialRampToValueAtTime(0.0001, t + Math.max(len, attack + .01));
    src.connect(f); f.connect(g); g.connect(out || route || busIn(bus || playBus)); src.start(t, Math.random() * .9); src.stop(t + len + .02);
  } catch { /* audio unavailable */ }
}

/* ---------- places and backgrounds: reverb made in code, steady beds of sound ---------- */
/**
 * space({ seconds, decay, wet, bright, pre }): the sound of a place (a room, a church, a valley, a
 * cave): a reverb whose echo tail is made in code. Play into it with tone(f, { out: sp.in }) or
 * noise(len, { out: sp.in }) (the sound plus its echo), or new Ears({ space: sp }) for 3D sounds.
 * seconds: how long the tail is; decay: how fast it dies away (higher is shorter); wet: 0..1 how
 * much echo; bright: Hz above which the tail is dull; pre: seconds before the first echo (big
 * places have more). sp.set({ wet, bright }, seconds) glides; sp.tail takes only the echo.
 * Returns null where there is no audio, so pass sp?.in.
 */
export function space({ seconds = 2.4, decay = 3, wet = .35, bright = 5000, pre = .02 } = {}) {
  const a = audio(); if (!a) return null;
  try {
    const { ctx } = a, inp = ctx.createGain(), tail = ctx.createGain(), dl = ctx.createDelay(1), cv = ctx.createConvolver(), lp = ctx.createBiquadFilter(), w = ctx.createGain();
    const n = Math.max(64, Math.floor(seconds * ctx.sampleRate)), ir = ctx.createBuffer(2, n, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) { const d = ir.getChannelData(ch); for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / n, decay); }
    cv.buffer = ir; dl.delayTime.value = Math.min(1, pre); lp.type = 'lowpass'; lp.frequency.value = bright; w.gain.value = wet;
    const to = busIn('sfx'); inp.connect(to); inp.connect(tail); tail.connect(dl); dl.connect(cv); cv.connect(lp); lp.connect(w); w.connect(to);
    const sp = {
      in: inp, tail,
      set({ wet: v, bright: hz } = {}, sec = .3) { const t = ctx.currentTime, k = Math.max(.01, sec / 3); if (v != null) w.gain.setTargetAtTime(v, t, k); if (hz != null) lp.frequency.setTargetAtTime(hz, t, k); return sp; },
    };
    return sp;
  } catch { return null; }
}
// beds use a longer noise loop than the bursts, so the repeat can't be heard
let bedBuf = null;
function bedBuffer(ctx) {
  if (bedBuf) return bedBuf;
  const n = ctx.sampleRate * 5; bedBuf = ctx.createBuffer(2, n, ctx.sampleRate);
  for (let ch = 0; ch < 2; ch++) { const d = bedBuf.getChannelData(ch); let b = 0; for (let i = 0; i < n; i++) { b = b * .6 + (Math.random() * 2 - 1) * .4; d[i] = b * 1.6; } }
  return bedBuf;
}
const beds = new Set();
/**
 * bed({ vol, from, filter, q, gusts, out }): a steady background sound made from noise: wind, rain,
 * a river, a crowd's hum, the roar of an engine room. b.set({ vol, from, q }, seconds) glides to new
 * values (a storm rising, a door closing on the wind). gusts: 0..1 slow random swells. Beds fade in,
 * stop with the round and go quiet on the pause screen; b.stop() ends one sooner.
 */
export function bed({ vol = .03, from = 600, filter = 'lowpass', q = .7, gusts = 0, out = null } = {}) {
  const dead = { set() { return dead; }, stop() {} };
  if (sound.muted || !sound.volume) return dead;
  const a = audio(); if (!a) return dead;
  try {
    const { ctx } = a, src = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain(), sw = ctx.createGain();
    src.buffer = bedBuffer(ctx); src.loop = true; src.loopStart = Math.random() * 4; f.type = filter; f.frequency.value = from; f.Q.value = q;
    g.gain.value = 0; sw.gain.value = 1;
    src.connect(f); f.connect(sw); sw.connect(g); g.connect(out || busIn('sfx')); src.start(ctx.currentTime, Math.random() * 4);
    // gusts: two slow wobbles that never line up, so the swells don't repeat
    const lfos = [];
    if (gusts > 0) for (const hz of [.07 + Math.random() * .03, .17 + Math.random() * .05]) { const o = ctx.createOscillator(), lg = ctx.createGain(); o.frequency.value = hz; lg.gain.value = gusts * .35; o.connect(lg); lg.connect(sw.gain); o.start(); lfos.push(o); }
    const b = {
      vol, held: false,
      set({ vol: v, from: hz, q: qq } = {}, sec = .5) { const t = ctx.currentTime, k = Math.max(.01, sec / 3); if (v != null) { b.vol = v; if (!b.held) g.gain.setTargetAtTime(v, t, k); } if (hz != null) f.frequency.setTargetAtTime(hz, t, k); if (qq != null) f.Q.setTargetAtTime(qq, t, k); return b; },
      hold(on) { b.held = on; g.gain.setTargetAtTime(on ? 0 : b.vol, ctx.currentTime, .08); },
      stop() { try { g.gain.setTargetAtTime(0, ctx.currentTime, .15); src.stop(ctx.currentTime + .8); for (const o of lfos) o.stop(ctx.currentTime + .8); } catch { /* stopped */ } beds.delete(b); },
    };
    g.gain.setTargetAtTime(vol, ctx.currentTime, .4);
    beds.add(b); return b;
  } catch { return dead; }
}
register('beds', { stop: () => { for (const b of [...beds]) b.stop(); }, pause: () => { for (const b of beds) b.hold(true); }, resume: () => { for (const b of beds) b.hold(false); } });

/* ---------- jingles ---------- */
/**
 * notes('C5 E5 G5 C6', { len, gap, wave, vol }): plays notes one after another. '.' is a rest.
 * A note can have its own length in steps after a colon: 'C5:2' lasts two steps. Returns the
 * jingle's length in seconds.
 */
export function notes(seq, { len = .09, gap = 0, wave = 'square', vol = .05, at: from = 0 } = {}) {
  let at = from;
  for (const tok of String(seq).trim().split(/\s+/)) {
    const [n, k] = tok.split(':'), steps = +k || 1, d = len * steps;
    if (n !== '.' && n !== '-') tone(n, { len: d * .95, wave, vol, at });
    at += d + gap;
  }
  return at - from;
}

/* ---------- ready-made sounds ---------- */
// Short, punchy, and pitched to sit together. Each takes an optional pitch multiplier (1 = normal),
// handy for rising combos: sounds.coin(1 + combo * .1). Sounds that repeat a lot (steps, hits, shots)
// come out a touch different each time; tuned ones (coins, jingles) play exact, so they stay in key.
const vary = (fn, by = .04) => (p = 1, ...more) => {
  tune = 1 + (Math.random() * 2 - 1) * by; level = 1 + (Math.random() * 2 - 1) * by * 2;
  try { return fn(p, ...more); } finally { tune = 1; level = 1; }
};
const rand = (a, b) => a + Math.random() * (b - a);
const chime = (hz, list) => { for (const [m, v, len] of list) tone(hz * m, { len, wave: 'sine', vol: v }); };   // a struck thing: [times the pitch, volume, seconds]
export const sounds = {
  /* --- the first seventeen --- */
  coin: (p = 1) => { tone(988 * p, { len: .06, vol: .05 }); tone(1319 * p, { len: .14, vol: .05, at: .06 }); },
  jump: vary((p = 1) => tone(300 * p, { len: .16, wave: 'square', vol: .045, slide: 500 * p }), .02),
  hurt: vary((p = 1) => { tone(220 * p, { len: .22, wave: 'sawtooth', vol: .05, slide: -150 * p }); noise(.12, { vol: .05, from: 1500, to: 400 }); }, .03),
  hit: vary((p = 1) => { noise(.07, { vol: .09, from: 4000 * p, to: 800, filter: 'bandpass', q: .8 }); tone(140 * p, { len: .06, wave: 'triangle', vol: .08, slide: -60 }); }),
  boom: vary((p = 1) => { noise(.6, { vol: .14, from: 1800 * p, to: 60 }); tone(90 * p, { len: .4, wave: 'sine', vol: .12, slide: -60 }); }),
  laser: (p = 1) => tone(1400 * p, { len: .12, wave: 'sawtooth', vol: .035, slide: -1100 * p }),
  shoot: vary((p = 1) => { noise(.05, { vol: .06, from: 6000, to: 2000, filter: 'highpass' }); tone(600 * p, { len: .06, wave: 'square', vol: .03, slide: -300 }); }),
  powerup: (p = 1) => notes([523, 659, 784, 1047, 1319].map(f => Math.round(f * p)).join(' '), { len: .05, wave: 'square', vol: .04 }),
  select: (p = 1) => tone(880 * p, { len: .05, wave: 'square', vol: .035 }),
  blip: (p = 1) => tone(660 * p, { len: .03, wave: 'triangle', vol: .05 }),
  pop: (p = 1) => tone(500 * p, { len: .08, wave: 'sine', vol: .07, slide: 600 * p }),
  splash: vary(() => noise(.35, { vol: .08, from: 3500, to: 500, filter: 'bandpass', q: .5 })),
  click: vary(() => noise(.02, { vol: .06, from: 5000, to: 4000, filter: 'highpass' }), .03),
  win: () => notes('C5 E5 G5 C6:3', { len: .1, wave: 'square', vol: .05 }),
  lose: () => notes('G4 Eb4 C4:3', { len: .16, wave: 'triangle', vol: .07 }),
  levelup: () => notes('C5 G5 C6 E6 G6:3', { len: .07, wave: 'square', vol: .045 }),
  countdown: (last = false) => tone(last ? 1047 : 523, { len: last ? .3 : .12, wave: 'square', vol: .05 }),

  /* --- menus and buttons --- */
  tick: (p = 1) => tone(1800 * p, { len: .012, wave: 'square', vol: .03 }),
  tock: (p = 1) => tone(900 * p, { len: .02, wave: 'triangle', vol: .05 }),
  toggle: (p = 1) => { tone(700 * p, { len: .03, wave: 'triangle', vol: .05 }); tone(1050 * p, { len: .04, wave: 'triangle', vol: .05, at: .04 }); },
  back: (p = 1) => { tone(660 * p, { len: .04, wave: 'triangle', vol: .045 }); tone(440 * p, { len: .06, wave: 'triangle', vol: .045, at: .045 }); },
  confirm: (p = 1) => { tone(784 * p, { len: .06, vol: .04 }); tone(1175 * p, { len: .12, vol: .04, at: .06 }); },
  deny: (p = 1) => { tone(196 * p, { len: .09, wave: 'sawtooth', vol: .045, hold: .07 }); tone(185 * p, { len: .14, wave: 'sawtooth', vol: .045, hold: .1, at: .1 }); },
  open: (p = 1) => { noise(.12, { vol: .04, from: 600, to: 3000, filter: 'bandpass', q: 1.2 }); tone(520 * p, { len: .1, wave: 'sine', vol: .04, slide: 400 * p }); },
  close: (p = 1) => { noise(.1, { vol: .04, from: 3000, to: 500, filter: 'bandpass', q: 1.2 }); tone(700 * p, { len: .09, wave: 'sine', vol: .04, slide: -350 * p }); },

  /* --- moving about --- */
  step: vary((p = 1) => { noise(.035, { vol: .045, from: 900 * p, to: 300 }); tone(110 * p, { len: .03, wave: 'sine', vol: .04, slide: -40 }); }, .08),
  land: vary((p = 1) => { noise(.09, { vol: .07, from: 700 * p, to: 120 }); tone(95 * p, { len: .09, wave: 'sine', vol: .09, slide: -45 }); }),
  dash: vary((p = 1) => noise(.16, { vol: .13, from: 500, to: 5000 * p, filter: 'bandpass', q: .9, attack: .02 })),
  skid: vary((p = 1) => { noise(.28, { vol: .1, from: 2600 * p, to: 1700, filter: 'bandpass', q: 6, hold: .12 }); tone(1900 * p, { len: .26, wave: 'sawtooth', vol: .012, slide: -500, hold: .1 }); }),
  flap: vary((p = 1) => noise(.07, { vol: .12, from: 500 * p, to: 1400, filter: 'bandpass', q: .8, attack: .015 }), .06),
  bounce: vary((p = 1) => tone(260 * p, { len: .11, wave: 'sine', vol: .08, slide: 300 * p }), .02),
  boing: (p = 1) => tone(180 * p, { len: .32, wave: 'triangle', vol: .07, slide: 260 * p, wobble: [22, 60 * p] }),
  swoosh: vary((p = 1) => noise(.2, { vol: .12, from: 900 * p, to: 4000, filter: 'bandpass', q: 1.5, attack: .06 })),
  whoosh: vary((p = 1) => noise(.38, { vol: .14, from: 300 * p, to: 1800, filter: 'bandpass', q: .8, attack: .14 })),
  slip: (p = 1) => tone(700 * p, { len: .24, wave: 'sine', vol: .05, slide: 900 * p }),

  /* --- fights and things breaking --- */
  slash: vary((p = 1) => noise(.11, { vol: .11, from: 7000 * p, to: 1500, filter: 'bandpass', q: 1.4, attack: .01 })),
  punch: vary((p = 1) => { noise(.05, { vol: .09, from: 1800 * p, to: 300 }); tone(120 * p, { len: .08, wave: 'sine', vol: .11, slide: -60 }); }),
  block: vary((p = 1) => { tone(520 * p, { len: .05, wave: 'square', vol: .04 }); noise(.04, { vol: .06, from: 3000, to: 1500, filter: 'bandpass', q: 2 }); }),
  clang: vary((p = 1) => { for (const [m, v, len] of [[1, .05, .35], [2.76, .03, .25], [5.4, .02, .15]]) tone(620 * p * m, { len, wave: 'triangle', vol: v }); noise(.03, { vol: .06, from: 8000, to: 5000, filter: 'highpass' }); }, .03),
  bow: vary((p = 1) => { tone(240 * p, { len: .07, wave: 'triangle', vol: .06, slide: -120 }); noise(.14, { vol: .045, from: 2500 * p, to: 6000, filter: 'bandpass', q: 2, attack: .02 }); }),
  reload: vary((p = 1) => { noise(.02, { vol: .06, from: 3500, to: 2500, filter: 'bandpass', q: 3 }); noise(.03, { vol: .07, from: 2200, to: 1200, filter: 'bandpass', q: 3, at: .09 }); tone(300 * p, { len: .03, wave: 'square', vol: .03, at: .09 }); }, .03),
  zap: vary((p = 1) => { tone(1800 * p, { len: .14, wave: 'sawtooth', vol: .035, slide: -1500 * p, wobble: [55, 300] }); noise(.06, { vol: .035, from: 7000, to: 3000, filter: 'highpass' }); }),
  charge: (p = 1) => { tone(160 * p, { len: .6, wave: 'sawtooth', vol: .045, slide: 900 * p, attack: .5 }); tone(320 * p, { len: .6, wave: 'square', vol: .018, slide: 1800 * p, attack: .5 }); },
  shield: (p = 1) => { tone(440 * p, { len: .3, wave: 'sine', vol: .05, slide: 220 * p, wobble: [9, 25] }); tone(660 * p, { len: .3, wave: 'sine', vol: .03, slide: 330 * p }); },
  thud: vary((p = 1) => { tone(70 * p, { len: .16, wave: 'sine', vol: .14, slide: -30 }); noise(.06, { vol: .06, from: 500, to: 100 }); }),
  crack: vary((p = 1) => { noise(.03, { vol: .1, from: 5000 * p, to: 1500, filter: 'bandpass', q: 1 }); noise(.09, { vol: .06, from: 2500 * p, to: 600, filter: 'bandpass', q: .7, at: .025 }); }),
  shatter: vary((p = 1) => { noise(.05, { vol: .08, from: 9000, to: 6000, filter: 'highpass' }); for (let i = 0; i < 5; i++) tone(rand(2200, 5400) * p, { len: rand(.05, .15), wave: 'triangle', vol: .022, at: .02 + i * .035 + rand(0, .02) }); noise(.3, { vol: .03, from: 8000, to: 5000, filter: 'highpass', at: .05 }); }),
  crumble: vary((p = 1) => { for (let i = 0; i < 6; i++) noise(.06, { vol: .05, from: rand(900, 1800) * p, to: 200, at: i * .05 + rand(0, .03) }); tone(60 * p, { len: .35, wave: 'sine', vol: .07, slide: -20 }); }),
  blast: vary((p = 1) => { noise(.9, { vol: .14, from: 2600 * p, to: 40 }); tone(60 * p, { len: .7, wave: 'sine', vol: .14, slide: -35 }); noise(.12, { vol: .09, from: 6000, to: 2000, filter: 'bandpass' }); }),

  /* --- pick-ups and rewards --- */
  gem: (p = 1) => { tone(1568 * p, { len: .05, wave: 'sine', vol: .05 }); tone(2093 * p, { len: .07, wave: 'sine', vol: .05, at: .045 }); tone(3136 * p, { len: .16, wave: 'sine', vol: .04, at: .09 }); },
  key: (p = 1) => { tone(1245 * p, { len: .04, vol: .03 }); tone(1661 * p, { len: .04, vol: .03, at: .05 }); tone(2489 * p, { len: .1, vol: .025, at: .1 }); },
  heal: (p = 1) => notes([523, 659, 784, 1047].map(f => Math.round(f * p)).join(' '), { len: .07, wave: 'sine', vol: .06 }),
  star: (p = 1) => { tone(2637 * p, { len: .08, wave: 'sine', vol: .04 }); tone(3520 * p, { len: .22, wave: 'sine', vol: .035, at: .06, wobble: [14, 40] }); },
  chest: () => { noise(.05, { vol: .05, from: 1200, to: 500 }); notes('G5 C6 E6 G6:3', { len: .06, wave: 'triangle', vol: .05, at: .06 }); },
  combo: (p = 1) => { tone(880 * p, { len: .05, vol: .035 }); tone(1320 * p, { len: .08, vol: .035, at: .04 }); },
  perfect: () => { notes('E6 G6 B6 E7:3', { len: .045, wave: 'triangle', vol: .05 }); noise(.2, { vol: .015, from: 9000, to: 7000, filter: 'highpass', at: .12 }); },
  unlock: () => { noise(.025, { vol: .06, from: 3000, to: 1800, filter: 'bandpass', q: 3 }); notes('C5 G5 C6:2', { len: .07, wave: 'square', vol: .04, at: .06 }); },
  cash: (p = 1) => { noise(.03, { vol: .05, from: 6000, to: 4000, filter: 'highpass' }); tone(2093 * p, { len: .05, vol: .03, at: .03 }); tone(2637 * p, { len: .18, vol: .03, at: .08 }); },

  /* --- weather and animals --- */
  drip: vary((p = 1) => { tone(1400 * p, { len: .05, wave: 'sine', vol: .06, slide: -700 * p }); tone(700 * p, { len: .07, wave: 'sine', vol: .05, slide: 500 * p, at: .05 }); }, .06),
  bubble: vary((p = 1) => tone(300 * p, { len: .09, wave: 'sine', vol: .06, slide: 500 * p }), .1),
  gust: vary((p = 1) => noise(.9, { vol: .11, from: 300 * p, to: 900, filter: 'bandpass', q: .6, attack: .4 })),
  thunder: vary((p = 1) => { noise(.08, { vol: .12, from: 5000, to: 800 }); noise(1.6, { vol: .12, from: 400 * p, to: 50, at: .05 }); tone(48 * p, { len: 1.2, wave: 'sine', vol: .1, slide: -15, at: .05 }); }),
  crackle: vary(() => { for (let i = 0; i < 7; i++) noise(rand(.015, .035), { vol: rand(.06, .12), from: rand(3000, 7000), to: 1500, filter: 'bandpass', q: 1.5, at: i * .045 + rand(0, .03) }); }),
  chirp: vary((p = 1) => { tone(2800 * p, { len: .06, wave: 'sine', vol: .04, slide: 1200 * p }); tone(3400 * p, { len: .05, wave: 'sine', vol: .04, slide: -900 * p, at: .08 }); tone(2900 * p, { len: .07, wave: 'sine', vol: .035, slide: 1400 * p, at: .15 }); }, .06),
  croak: vary((p = 1) => { tone(140 * p, { len: .16, wave: 'sawtooth', vol: .05, wobble: [38, 50 * p], hold: .1 }); tone(190 * p, { len: .14, wave: 'sawtooth', vol: .045, wobble: [42, 60 * p], hold: .08, at: .2 }); }, .06),
  buzz: vary((p = 1) => tone(220 * p, { len: .3, wave: 'sawtooth', vol: .03, wobble: [28, 25 * p], hold: .2 })),
  squeak: vary((p = 1) => { tone(1900 * p, { len: .09, wave: 'sine', vol: .05, slide: 900 * p }); tone(2500 * p, { len: .06, wave: 'sine', vol: .04, slide: -600 * p, at: .09 }); }, .06),
  growl: vary((p = 1) => { tone(75 * p, { len: .5, wave: 'sawtooth', vol: .06, slide: -20, wobble: [24, 14], hold: .3 }); noise(.5, { vol: .03, from: 400, to: 200, hold: .3 }); }),

  /* --- machines --- */
  beep: (p = 1) => tone(1000 * p, { len: .1, wave: 'square', vol: .035, hold: .08 }),
  alarm: (p = 1) => { for (let i = 0; i < 4; i++) tone((i % 2 ? 740 : 988) * p, { len: .14, wave: 'square', vol: .035, hold: .12, at: i * .15 }); },
  siren: (p = 1) => tone(620 * p, { len: .9, wave: 'triangle', vol: .05, hold: .8, wobble: [2.2, 180 * p] }),
  ring: (p = 1) => { for (let i = 0; i < 2; i++) tone(1400 * p, { len: .3, wave: 'sine', vol: .04, hold: .28, wobble: [22, 160], at: i * .38 }); },
  door: vary(() => { noise(.25, { vol: .04, from: 300, to: 180, filter: 'bandpass', q: 4, attack: .05 }); tone(90, { len: .1, wave: 'sine', vol: .1, slide: -30, at: .26 }); noise(.05, { vol: .07, from: 900, to: 200, at: .26 }); }),
  lever: vary((p = 1) => { noise(.02, { vol: .07, from: 2500, to: 1500, filter: 'bandpass', q: 2 }); tone(180 * p, { len: .05, wave: 'square', vol: .04, at: .02 }); noise(.03, { vol: .06, from: 1500, to: 500, at: .08 }); }, .03),
  teleport: (p = 1) => { tone(300 * p, { len: .35, wave: 'sine', vol: .05, slide: 2400 * p, wobble: [30, 80] }); noise(.3, { vol: .03, from: 1000, to: 8000, filter: 'bandpass', q: 2, attack: .1 }); },
  warp: (p = 1) => tone(1800 * p, { len: .5, wave: 'sawtooth', vol: .045, slide: -1700 * p, wobble: [18, 120] }),
  robot: (p = 1) => { for (const [f, at] of [[440, 0], [660, .07], [330, .14], [550, .21]]) tone(f * p, { len: .06, wave: 'square', vol: .03, hold: .05, at }); },
  rev: vary((p = 1) => tone(70 * p, { len: .6, wave: 'sawtooth', vol: .05, slide: 160 * p, hold: .3, wobble: [30, 8] })),

  /* --- the round itself --- */
  go: (p = 1) => tone(1047 * p, { len: .35, wave: 'square', vol: .038, hold: .2 }),
  buzzer: (p = 1) => { tone(150 * p, { len: .45, wave: 'sawtooth', vol: .036, hold: .4 }); tone(155 * p, { len: .45, wave: 'square', vol: .018, hold: .4 }); },
  fanfare: () => { notes('G4 C5 E5 G5:2 E5 G5:4', { len: .09, wave: 'square', vol: .045 }); notes('E4 G4 C5 E5:2 C5 E5:4', { len: .09, wave: 'triangle', vol: .05 }); },
  tada: (p = 1) => { for (const f of [523, 659, 784]) tone(f * p, { len: .09, vol: .03 }); for (const f of [523, 659, 784, 1047]) tone(f * p, { len: .5, vol: .028, at: .12 }); },
  whistle: (p = 1) => { tone(2300 * p, { len: .35, wave: 'sine', vol: .036, hold: .3, wobble: [32, 90] }); noise(.35, { vol: .012, from: 5000, to: 4000, filter: 'bandpass', q: 3, hold: .3 }); },
  gong: (p = 1) => { chime(110 * p, [[1, .09, 1.8], [1.48, .05, 1.4], [2.37, .035, 1], [3.6, .02, .6]]); noise(.25, { vol: .04, from: 1200, to: 200 }); },
  bell: (p = 1) => chime(880 * p, [[1, .06, .9], [2, .03, .7], [2.76, .025, .5], [5.4, .012, .3]]),
  roll: () => { for (let i = 0; i < 14; i++) noise(.03, { vol: .03 + i * .004, from: 4000, to: 1500, filter: 'bandpass', q: .8, at: i * .045 }); noise(.2, { vol: .09, from: 5000, to: 1200, filter: 'bandpass', q: .7, at: .65 }); tone(150, { len: .2, wave: 'sine', vol: .1, slide: -90, at: .65 }); },
  horn: (p = 1) => { tone(233 * p, { len: .4, wave: 'sawtooth', vol: .04, hold: .34 }); tone(294 * p, { len: .4, wave: 'sawtooth', vol: .035, hold: .34 }); },
  sad: (p = 1) => { for (const [f, at] of [[311, 0], [294, .28], [277, .56]]) tone(f * p, { len: .26, wave: 'sawtooth', vol: .04, hold: .2, at }); tone(262 * p, { len: .7, wave: 'sawtooth', vol: .04, hold: .4, at: .84, wobble: [6, 10] }); },
  heart: (p = 1) => { tone(60 * p, { len: .1, wave: 'sine', vol: .14, slide: -20 }); tone(55 * p, { len: .12, wave: 'sine', vol: .1, slide: -20, at: .16 }); },

  /* --- cartoon --- */
  wobble: (p = 1) => tone(300 * p, { len: .5, wave: 'sine', vol: .042, hold: .3, wobble: [7, 90 * p] }),
  squish: vary((p = 1) => { noise(.12, { vol: .06, from: 1200 * p, to: 300, filter: 'bandpass', q: 2 }); tone(200 * p, { len: .1, wave: 'sine', vol: .05, slide: -120 }); }, .06),
  plop: vary((p = 1) => { tone(400 * p, { len: .07, wave: 'sine', vol: .08, slide: -250 * p }); tone(180 * p, { len: .06, wave: 'sine', vol: .05, slide: 250 * p, at: .06 }); }, .06),
  zip: (p = 1) => tone(400 * p, { len: .1, wave: 'square', vol: .03, slide: 2200 * p }),
  honk: (p = 1) => { tone(330 * p, { len: .2, wave: 'square', vol: .028, hold: .17 }); tone(415 * p, { len: .2, wave: 'square', vol: .022, hold: .17 }); },
  twinkle: (p = 1) => { [2093, 2637, 3136, 3951, 4186].forEach((f, i) => tone(f * p, { len: .09, wave: 'sine', vol: .03, at: i * .05 })); },
  pluck: (p = 1) => tone(440 * p, { len: .25, wave: 'triangle', vol: .07 }),
  munch: vary((p = 1) => { noise(.05, { vol: .12, from: 1500 * p, to: 500, filter: 'bandpass', q: 1.5 }); noise(.05, { vol: .12, from: 1300 * p, to: 400, filter: 'bandpass', q: 1.5, at: .1 }); }, .06),
  gulp: vary((p = 1) => { tone(500 * p, { len: .06, wave: 'sine', vol: .06, slide: -250 }); tone(250 * p, { len: .09, wave: 'sine', vol: .07, slide: 350 * p, at: .07 }); }, .05),
};
export { sfx };   // the classic single beep, re-exported so one import covers everything

/* ---------- ZzFX: design your own sound effects ---------- */
// Design a sound on https://killedbyapixel.github.io/ZzFX/ (move the sliders, press play), copy the
// numbers it shows, and play them: zzfx(...[,,925,.04,.3,.6,1,.3,,6.27,-184,.09,.17]). Sounds are
// built once and cached, so playing the same one again is cheap.
const zcache = new Map();
/** Plays a ZzFX sound (the numbers from the ZzFX designer). Returns nothing. */
export function zzfx(...params) { playZ(params, null); }
function playZ(params, out) {
  if (sound.muted || !sound.volume) return;
  const a = audio(); if (!a) return;
  try {
    const key = params.join(',');
    let buf = zcache.get(key);
    if (!buf) {
      const data = buildSamples(...params);
      buf = a.ctx.createBuffer(1, data.length, SAMPLE_RATE); buf.getChannelData(0).set(data);
      if (zcache.size > 64) zcache.delete(zcache.keys().next().value);
      zcache.set(key, buf);
    }
    const sp = out ? 1 : pitchFor(null);
    const vc = counted() ? claim(a.ctx, a.ctx.currentTime, buf.duration / sp + .02, .3 * (params[0] ?? 1) * near * .2, 'z' + key) : null; if (vc === false) return;
    const src = a.ctx.createBufferSource(), g = a.ctx.createGain(); if (vc) vc.cut = cutter(a.ctx, g, src);
    src.buffer = buf; if (sp !== 1) src.playbackRate.value = sp; g.gain.value = .3; src.connect(g); g.connect(out || busIn(playBus)); src.start();
  } catch { /* audio unavailable */ }
}
/** Makes a reusable sound from ZzFX numbers: const zap = zsound(...numbers); zap(); zap(1.5) plays it higher. */
export function zsound(...params) {
  return (pitch = 1) => { const p = [...params]; if (pitch !== 1) p[2] = (p[2] ?? 220) * pitch; zzfx(...p); };
}

/* ---------- Tone.js: real synths, effects and sequencing (for music games) ---------- */
// Tone.js (tonejs.github.io, MIT) is big, so it loads the first time a game asks for it: call
// Tone() in make() or reset() (the app waits while it loads, like physics). It plays through the
// app's audio, so the player's volume and mute apply.
//   const T = gs.sound.Tone();
//   const synth = new T.PolySynth(T.Synth).toDestination();  synth.triggerAttackRelease(['C4', 'E4', 'G4'], '8n');
let toneHeld = false;
const toneLib = lazy('Tone.js', () => import('tone').then(T => {
  const a = audio(); if (!a) throw new Error('No audio on this device');
  T.setContext(a.ctx);
  const d = T.getDestination(); d.output.disconnect(); d.output.connect(busIn('music'));
  // a game's Tone loops stop with the round and hold on the pause screen
  register('tone', { stop: () => { T.getTransport().stop(); T.getTransport().cancel(); }, pause: () => T.getTransport().state === 'started' && (T.getTransport().pause(), toneHeld = true), resume: () => { if (toneHeld) { toneHeld = false; T.getTransport().start(); } } });
  return T;
}));
/** The Tone.js library (loads it the first time). */
export function Tone() { return toneLib.get(); }
/** Starts loading Tone.js without waiting for it (the app does this for a card whose soundtrack uses instruments). Kit use only. */
export function warm() { if (!toneLib.ready) toneLib.load().catch(() => {}); }

/* ---------- music ---------- */
const playing = new Set(), held = new Set();   // tunes playing now, and tunes paused mid-way
const DRUM = {
  k: (when, v, out) => { tone(150, { len: .12, wave: 'sine', vol: .14 * v, slide: -110, when, out }); },          // kick
  s: (when, v, out) => { noise(.12, { vol: .07 * v, from: 5000, to: 1500, filter: 'bandpass', q: .7, when, out }); },   // snare
  h: (when, v, out) => { noise(.03, { vol: .03 * v, from: 9000, to: 7000, filter: 'highpass', when, out }); },     // hi-hat
  c: (when, v, out) => { noise(.4, { vol: .03 * v, from: 9000, to: 4000, filter: 'highpass', when, out }); },      // crash
  o: (when, v, out) => { noise(.16, { vol: .028 * v, from: 9000, to: 6500, filter: 'highpass', when, out }); },    // open hi-hat
  r: (when, v, out) => { noise(.22, { vol: .028 * v, from: 6000, to: 5000, filter: 'bandpass', q: 2, when, out }); tone(3100, { len: .2, wave: 'sine', vol: .006 * v, when, out }); },   // ride
  t: (when, v, out) => { tone(190, { len: .18, wave: 'sine', vol: .12 * v, slide: -70, when, out }); },           // tom
  p: (when, v, out) => { for (let i = 0; i < 3; i++) noise(i < 2 ? .012 : .1, { vol: .12 * v, from: 1700, to: 1200, filter: 'bandpass', q: 1.2, when: when + i * .011, out }); },   // clap
  b: (when, v, out) => { tone(1900, { len: .035, wave: 'triangle', vol: .05 * v, when, out }); },                  // rim, clave
  g: (when, v, out) => { noise(.07, { vol: .022 * v, from: 4000, to: 1800, filter: 'bandpass', q: .7, when, out }); },  // ghost snare
};
const VOICE = { lead: ['square', .028], bass: ['triangle', .07], pad: ['sine', .03], arp: ['square', .018] };
// The tune's clock. Notes are written onto the sound card's own clock AHEAD seconds before they sound,
// topped up every TICK ms, so the page can be busy for most of AHEAD (a level being built, a big frame)
// without the music stumbling. If it's busy for longer the missed steps are skipped, not played late: the
// tune stays on the beat, where a rhythm game's Beat expects it.
const AHEAD = .45, TICK = 50, FIRST = .03;
// The music's own room (a tune's fx.space): the mixer's echo tail made in code, one for each place tunes play
// into (the music channel, a car radio), kept for the next tune. The world's echo (mixer.room, mixer.place) never
// reaches the music, so a tune doesn't turn into a cave tune when the player walks into one.
const rooms = new WeakMap();   // destination node -> Map(tail seconds -> input node)
function musicRoom(ctx, dest, tail = 1.9) {
  let m = rooms.get(dest); if (!m) rooms.set(dest, m = new Map());
  const k = Math.round(Math.max(.6, Math.min(4, tail)) * 2) / 2; let inp = m.get(k);
  if (inp && inp.context === ctx) return inp;
  inp = ctx.createGain(); const hp = ctx.createBiquadFilter(), cv = ctx.createConvolver(), lp = ctx.createBiquadFilter();
  hp.type = 'highpass'; hp.frequency.value = 200; lp.type = 'lowpass'; lp.frequency.value = 6500; cv.normalize = false; cv.buffer = tailImpulse(ctx, k);
  inp.connect(hp); hp.connect(cv); cv.connect(lp); lp.connect(dest); m.set(k, inp);
  return inp;
}
const PUMPED = new Set(['bass', 'pad', 'arp']);   // the parts fx.pump ducks under each kick
let toneRetry = 0;   // (a tune asks for Tone.js on its clock: after a failed load, not again for a few seconds)
// Instruments a finished tune leaves for the next one. Building a Tone.js instrument takes a few milliseconds on a
// phone, a band of them a whole frame or more, and a car radio starts a new tune at every song, break and turn of
// the dial: a tune takes what is spare first and builds the rest one a tick. Each waits, silent, until the notes
// its old tune wrote ahead and their tails are over (READY seconds) before it plays again.
const spare = new Map(), SPARE = 2, READY = 2.5;   // 'voice:<name>' | 'kit:<name>' -> [{ inst, ctx, at }]
function takeSpare(key, ctx) {
  const l = spare.get(key); if (!l) return null;
  for (let i = 0; i < l.length; i++) {
    const e = l[i];
    if (e.ctx !== ctx) { l.splice(i--, 1); try { e.inst.dispose(); } catch { /* gone */ } continue; }
    if (ctx.currentTime >= e.at) { l.splice(i, 1); return e.inst; }
  }
  return null;
}
// Instruments a game will want later (a car radio's stations), made as spares by prepareTunes() under a
// loading screen (the app calls it as a round gets ready), so not even the first of them is built in play.
const wanted = new Map();   // key -> how many
const keyFor = (part, inst) => (part.replace(/\d+$/, '') === 'drums' ? 'kit:' : 'voice:') + inst;
/** Says a tune like this one will play later (music()'s options): its instruments are made ahead, as spares. */
export function expectTune({ set = 'chip', voices = null, sound: style = null, ...parts } = {}) {
  if (set === 'style') voices = voices || style?.voices || null;
  const n = new Map();
  for (const [name, line] of Object.entries(parts)) {
    if (typeof line !== 'string') continue;
    const inst = voiceFor(set, name, voices); if (!inst) continue;
    const k = keyFor(name, inst); n.set(k, (n.get(k) || 0) + 1);
  }
  for (const [k, c] of n) wanted.set(k, Math.min(SPARE, Math.max(wanted.get(k) || 0, c)));
  if (n.size) warm();
}
/** Makes the instruments expectTune() asked for (the app, behind a round's loading screen). */
export function prepareTunes() {
  const a = wanted.size ? audio() : null; if (!a || !toneLib.ready) return;   // (the list stays: a later prepare may manage)
  const T = toneLib.get(), ctx = a.ctx, sink = ctx.createGain();   // (a spare plays nowhere until a tune takes it)
  for (const [key, want] of wanted) {
    const l = spare.get(key) || [], [kind, name] = key.split(':'); spare.set(key, l);
    for (let have = l.filter(e => e.ctx === ctx).length; have < want; have++) {
      let i = null;
      try { i = kind === 'kit' ? makeKit(T, name, sink) : makeVoice(T, name, sink); } catch (e) { console.warn('[music]', name, e); }
      if (!i) break;
      l.push({ inst: i, ctx, at: 0 });
    }
  }
  wanted.clear();
}
function keepSpare(key, inst, ctx) {
  const l = spare.get(key) || []; spare.set(key, l);
  if (l.length >= SPARE || !inst.route) { try { inst.dispose(); } catch { /* gone */ } return; }
  inst.hush(ctx.currentTime); l.push({ inst, ctx, at: ctx.currentTime + READY });
}
// The app only (src/soundtrack.js): song[TUNE]() builds a tune's instruments now, without a sound, so that its
// start() has nothing left to make. A round's soundtrack is tuned like this behind the loading screen; a tune
// that is never started must still be stopped, which lets them go. Not part of gs: games just start().
const TUNE = Symbol.for('gs.sound.tune');
/**
 * music({ tempo, lead, bass, pad, arp, drums, vol, swing, set, voices }): a looping tune. Each part is a
 * line of steps (eighth notes at the tempo): note names, '.' for a rest, '-' to hold the previous
 * note. drums use k (kick), s (snare), h (hi-hat), c (crash). Parts can be different lengths.
 * Returns { start(), stop(), pause(), resume(), speed(x), layer(name, level), intensity(x), playing, pos }. Keep tunes short and quiet: it plays under the game.
 * Layered music: give parts numbered names (lead2, drums2...) and layers: { drums: .3, lead2: .7 }
 * to bring them in with intensity(); parts not in layers always play.
 * set: the instruments, 'chip' (square and triangle waves, the default), 'synth', 'band', 'orchestra' or 'style';
 * voices: { lead: 'bell', drums: 'kit' } swaps single parts (the names are in gs.sound.VOICES and KITS).
 * out: an audio node to play into instead of the music channel (it should end up there: gs.sound.Radio does this).
 * More drums: o (open hi-hat), r (ride), t (tom: one after another falls in pitch, a fill), p (clap), b (rim or
 * clave), g (a ghost snare, soft). accent: how strong each step of a bar is ([1, .7, .85, .7, ...]: the drums,
 * bass and arpeggio follow it, the rest gently). loopFrom: the step a tune goes back to at its end (a song's
 * intro plays once). fx: { space (the room, 0..2), tail (its seconds), echo (0..2), steps (the echo's delay in
 * steps), feedback, pump (0..1: the bass, chords and arpeggio dip under each kick), tone (Hz: a dull, dusty top),
 * level (the whole tune louder or quieter, to even styles out) }
 * and mix: { lead: { pan: -1..1, space, echo }, ... } place the parts (the room is the mixer's echo tail, kept
 * apart from the world's). compose() gives all of these; set: 'style' plays its own instruments (its `sound`).
 */
const STEPS = new Map();   // a part's text -> its steps
export function music({ tempo = 120, vol = 1, swing = 0, layers = null, set = 'chip', voices = null, out = null, accent = null, loopFrom = 0, fx = null, mix = null, sound: style = null, ...parts } = {}) {
  if (set === 'style') voices = voices || style?.voices || null;
  if (set !== 'chip' && style) { fx ||= style.fx || null; mix ||= style.mix || null; }
  const tracks = [];
  for (const [name, line] of Object.entries(parts)) {
    if (typeof line !== 'string') continue;
    let steps = STEPS.get(line); if (!steps) { if (STEPS.size > 200) STEPS.clear(); STEPS.set(line, steps = line.trim().split(/\s+/)); }   // (read only: a radio plays the same songs again)
    const voice = name.replace(/\d+$/, '');
    tracks.push({ name, voice, steps, level: layers && layers[name] != null ? 0 : 1, to: layers && layers[name] != null ? 0 : 1, inst: voiceFor(set, name, voices), mix: mix && (mix[name] || mix[voice]) || null, node: null, firm: voice === 'drums' || voice === 'bass' || voice === 'arp' });
  }
  const longest = Math.max(1, ...tracks.map(tr => tr.steps.length)), from = Math.max(0, Math.min(longest - 1, loopFrom | 0));
  // which token of a part plays at a step: parts as long as the tune go round from loopFrom (a song's intro plays once)
  const place = s => from && s >= longest ? from + (s - from) % (longest - from) : s % longest;
  const at = (tr, s) => tr.steps.length === longest ? place(s) : s % tr.steps.length;
  const pump = fx ? Math.max(0, Math.min(.9, +fx.pump || 0)) : 0;
  const wantsTone = tracks.some(tr => tr.inst);
  let intensity = 0;
  let timer = 0, step = 0, next = 0, rate = 1, ahead = false;   // (ahead: its instruments were built before start(), by the app: TUNE above)
  let gate = null, band = null, log = [], built = false;   // this run's output, its Tone instruments (built: all of them in), and [step, time] of what's written
  let run = null;   // this run's own nodes past the gate (fx: where each part sits, the room, the echo, the pump)
  const stepLen = () => 60 / tempo / 2 / rate;
  function noteLen(tr, s) { let n = 1; while (tr.steps[at(tr, s + n)] === '-' && n < tr.steps.length) n++; return n; }
  // Notes written ahead can't be taken back, so each run plays through its own gate: closing it is what stops them.
  function open(a) {
    const ctx = a.ctx, dest = out || busIn('music');
    gate = ctx.createGain(); run = null;
    if (!fx && !mix) { gate.connect(dest); return; }
    if (fx && fx.level > 0) gate.gain.value = Math.min(2, +fx.level);
    // fx and mix: each part through its own pan and sends; the room is shared (musicRoom), the echo and pump are this run's
    try {
      const nodes = [], wet = ctx.createGain(); run = { nodes, wet, echo: null, pumpG: null, rate };
      let end = gate;
      if (fx && fx.tone > 0) { const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = fx.tone; f.Q.value = .5; gate.connect(f); nodes.push(f); end = f; }
      end.connect(dest);
      const space = fx ? Math.max(0, +fx.space || 0) : 0, echo = fx ? Math.max(0, +fx.echo || 0) : 0;
      if (space) { wet.connect(musicRoom(ctx, dest, fx.tail || 1.9)); }
      let echoIn = null;
      if (echo) {
        echoIn = ctx.createGain(); const dl = ctx.createDelay(2), lp = ctx.createBiquadFilter(), fb = ctx.createGain();
        dl.delayTime.value = Math.min(2, (fx.steps || 3) * stepLen()); lp.type = 'lowpass'; lp.frequency.value = 2600; fb.gain.value = Math.max(0, Math.min(.7, fx.feedback ?? .32));
        echoIn.connect(dl); dl.connect(lp); lp.connect(fb); fb.connect(dl); lp.connect(gate); nodes.push(echoIn, dl, lp, fb); run.echo = dl;
      }
      if (pump) { run.pumpG = ctx.createGain(); run.pumpG.connect(gate); nodes.push(run.pumpG); }
      for (const tr of tracks) {
        const m = tr.mix || {}, n = ctx.createStereoPanner ? ctx.createStereoPanner() : ctx.createGain();
        if (n.pan) n.pan.value = Math.max(-1, Math.min(1, +m.pan || 0));
        n.connect(run.pumpG && PUMPED.has(tr.voice) ? run.pumpG : gate); nodes.push(n); tr.node = n;
        if (space && m.space > 0) { const g = ctx.createGain(); g.gain.value = m.space * space; n.connect(g); g.connect(wet); nodes.push(g); }
        if (echoIn && m.echo > 0) { const g = ctx.createGain(); g.gain.value = m.echo * echo; n.connect(g); g.connect(echoIn); nodes.push(g); }
      }
    } catch (e) { console.warn('[music] fx', e); for (const tr of tracks) tr.node = null; try { gate.disconnect(); } catch { /* not connected */ } gate.connect(dest); run = null; }
  }
  const into = tr => tr.node || gate;
  function close() {
    const g = gate, b = band, r = run; gate = null; band = null; run = null; built = false; log = [];
    for (const tr of tracks) tr.node = null;
    if (!g) return;
    try { g.gain.setTargetAtTime(0, g.context.currentTime, .012); if (r) r.wet.gain.setTargetAtTime(0, g.context.currentTime, .012); } catch { /* gone */ }
    // (the gate is shut: what the instruments still play goes nowhere, and they wait as spares for the next tune)
    setTimeout(() => {
      try { g.disconnect(); } catch { /* gone */ }
      if (r) for (const n of [r.wet, ...r.nodes]) try { n.disconnect(); } catch { /* gone */ }
      if (b) for (const [tr, i] of b) if (i) keepSpare(keyOf(tr), i, g.context);
    }, 250);
  }
  const keyOf = tr => keyFor(tr.voice, tr.inst);
  // the set's instruments, once Tone.js is in (until then, and if one fails, the part plays in the chip sound):
  // spares from an earlier tune at once, and one new one a tick of its own clock, never in the game's frame
  // (start() is called from a game's update): all, every one now (the app, under a loading screen)
  function tuneUp(all = false, build = false) {
    if (built || !wantsTone || !gate) return;
    if (!toneLib.ready) { const at = Date.now(); if (at > toneRetry) { toneRetry = at + 8000; toneLib.load().then(() => { toneRetry = 0; }, () => {}); } return; }
    const T = toneLib.get(), ctx = gate.context; band ||= new Map();
    let made = 0; built = true;
    for (const tr of tracks) {
      if (!tr.inst || band.has(tr)) continue;
      const old = takeSpare(keyOf(tr), ctx);
      if (old) { old.route(into(tr)); band.set(tr, old); continue; }
      if (!all && (made || !build)) { built = false; continue; }
      made++;
      try { const i = tr.voice === 'drums' ? makeKit(T, tr.inst, into(tr)) : makeVoice(T, tr.inst, into(tr)); band.set(tr, i || null); } catch (e) { band.set(tr, null); console.warn('[music]', tr.inst, e); }
    }
  }
  function schedule(onClock = false) { const was = playBus; playBus = 'music'; try { scheduleNow(onClock); } finally { playBus = was; } }
  // (the clock writes the notes, the first ones too: start() is called from a game's update, and writing a tune's first
  // half second there put a few milliseconds into that frame)
  const tick = () => { if (timer) schedule(true); };
  function scheduleNow(onClock) {
    const a = audio(); if (!a) return;
    if (a.ctx.state !== 'running') { next = 0; return; }
    const now = a.ctx.currentTime;
    if (!gate) open(a);
    tuneUp(false, onClock);
    if (!next) next = now + FIRST;
    else if (next < now + .01) { const k = Math.ceil((now + FIRST - next) / stepLen()); step += k; next += k * stepLen(); }   // fell behind: skip, stay on the beat
    if (run && run.echo && run.rate !== rate) { run.rate = rate; try { run.echo.delayTime.setTargetAtTime(Math.min(2, (fx.steps || 3) * stepLen()), now, .2); } catch { /* gone */ } }
    while (next < now + AHEAD) {
      for (const tr of tracks) tr.level += (tr.to - tr.level) * Math.min(1, stepLen() / (tr.fade || .6));
      const sw = step % 2 ? swing * stepLen() : 0;
      // accent: how strong this step of the bar is (the drums, bass and arpeggio follow it fully, the rest gently)
      const ac = accent && accent.length ? +accent[place(step) % accent.length] || 1 : 1;
      if (!sound.muted && sound.volume && sound.music) for (const tr of tracks) {
        const i = at(tr, step), tok = tr.steps[i], when = next + sw;
        if (tok === '.' || tok === '-' || tr.level < .02) continue;
        const lv = vol * tr.level * (tr.firm ? ac : 1 - (1 - ac) * .4), inst = band && band.get(tr);
        if (tr.voice === 'drums') {
          for (const d of tok) {
            if (inst) try { inst.hit(d, when, lv); continue; } catch (e) { band.set(tr, null); inst.dispose(); console.warn('[music]', tr.inst, e); }
            DRUM[d]?.(when, lv, into(tr));
          }
          if (run && run.pumpG && tok.includes('k')) { const g = run.pumpG.gain; try { g.setTargetAtTime(1 - pump, when, .004); g.setTargetAtTime(1, when + .03, stepLen() * .55); } catch { /* gone */ } }
          continue;
        }
        const len = stepLen() * noteLen(tr, step) * .9, hz = freq(tok);
        if (!hz) continue;
        if (inst) try { inst.play(hz, len, when, lv); continue; } catch (e) { band.set(tr, null); inst.dispose(); console.warn('[music]', tr.inst, e); }
        const [wave, v] = VOICE[tr.voice] || VOICE.lead;
        tone(tok, { len, wave, vol: v * lv, when, attack: tr.voice === 'pad' ? .05 : .005, out: into(tr) });
      }
      log.push([step, next]); if (log.length > 64) log.shift();
      step++; next += stepLen();
    }
  }
  // A muted scheduler would still wake after the recording yields and start
  // playing on the real card. Model just the playhead on the replay clock.
  let cursors;
  const position = c => c.pos + (c.playing ? (performance.now() - c.time) * tempo * c.rate / 30000 : 0);
  function cursor() {
    const clock = isolatedClock();
    if (!clock) return null;
    cursors ||= new WeakMap();
    let c = cursors.get(clock);
    if (!c) cursors.set(clock, c = { playing: false, paused: false, pos: 0, rate: 1, intensity: 0 });
    return c;
  }
  const m = {
    get playing() { return cursor()?.playing ?? !!timer; },
    /** Starts from the top, or from step `at` (a car radio tuning in half way through a song). */
    start(at = 0) {
      const c = cursor();
      if (c) { if (!c.playing) { c.pos = Math.max(0, at | 0); c.time = performance.now(); c.playing = true; c.paused = false; } return m; }
      if (timer) return m;
      if (ahead) ahead = false; else close();
      step = Math.max(0, at | 0); next = 0; timer = setInterval(tick, TICK); setTimeout(tick, 0);
      playing.add(m); held.delete(m); return m;
    },
    /** How many steps the tune takes before it repeats (its longest part; a song then goes round from loopFrom). */
    get length() { return longest; },
    /** The step a song goes back to when it reaches its end (0: the top). */
    get loopFrom() { return from; },
    /** Seconds a step lasts now (an eighth note at the tempo and speed()). */
    get stepTime() { return 30 / tempo / (cursor()?.rate ?? rate); },
    stop() {
      const c = cursor();
      if (c) { c.playing = c.paused = false; return m; }
      clearInterval(timer); timer = 0; ahead = false; close(); playing.delete(m); held.delete(m); return m;
    },
    /** Holds the tune where it is (resume() carries on from the same step). The app does this on pause. */
    pause() {
      const c = cursor();
      if (c) { if (c.playing) { c.pos = position(c); c.playing = false; c.paused = true; } return m; }
      if (!timer) return m;
      // carry on later from the first step that hasn't sounded yet (those after it were only written ahead)
      const now = audio()?.ctx.currentTime ?? 0, e = log.find(x => x[1] > now); if (e) step = e[0];
      clearInterval(timer); timer = 0; close(); playing.delete(m); held.add(m); return m;
    },
    resume() {
      const c = cursor();
      if (c) { if (c.paused) { c.time = performance.now(); c.paused = false; c.playing = true; } return m; }
      if (timer || !held.has(m)) return m;
      held.delete(m); next = 0; timer = setInterval(tick, TICK); setTimeout(tick, 0); playing.add(m); return m;
    },
    /** Plays faster (x > 1) or slower, for rising tension. */
    speed(x) {
      const c = cursor(), n = Math.max(.25, Math.min(4, x));
      if (c) { c.pos = position(c); c.time = performance.now(); c.rate = n; }
      else rate = n;
      return m;
    },
    /** Fades one part in or out: m.layer('drums', 1) or m.layer('lead2', 0, 2) (fade seconds). */
    layer(name, level = 1, fade = .6) { if (!isolatedClock()) for (const tr of tracks) if (tr.name === name) { tr.to = Math.max(0, Math.min(1, level)); tr.fade = fade; } return m; },
    /**
     * Sets how intense the music is, 0..1: each part named in `layers` comes in once intensity
     * reaches its number (layers: { drums: .3, lead2: .7 }), so combat can build the tune up.
     */
    intensity(x, fade = 1) {
      const c = cursor(), level = Math.max(0, Math.min(1, x));
      if (c) { c.intensity = level; return m; }
      intensity = level;
      if (layers) for (const [n, at] of Object.entries(layers)) m.layer(n, intensity >= at ? 1 : 0, fade);
      return m;
    },
    get level() { return cursor()?.intensity ?? intensity; },
    /**
     * Where the tune is as the player hears it, in steps (a fraction: 4.5 is half way through the fifth
     * eighth note), or -1 while it isn't playing. For pulsing a picture on the beat: Math.floor(m.pos / 2)
     * is the beat. It allows for the phone's sound delay (gs.sound.delay()).
     */
    get pos() {
      const c = cursor();
      if (c) return c.playing ? position(c) : -1;
      const a = timer && log.length ? audio() : null; if (!a) return -1;
      const t = a.ctx.currentTime - delay(); let e = null;
      for (const x of log) { if (x[1] > t) break; e = x; }
      return e ? e[0] + Math.min(1, (t - e[1]) / stepLen()) : -1;
    },
    /** True once the set's instruments are in (a tune started before then plays in the chip sound until they are). */
    get tuned() { return !wantsTone || (!isolatedClock() && built); },
  };
  Object.defineProperty(m, TUNE, { value() { if (timer || gate) return; const a = audio(); if (!a) return; open(a); tuneUp(true); ahead = true; } });
  return m;
}
/**
 * One instrument to play yourself (a piano toy, a tune the player taps out): instrument('epiano').
 * Names: gs.sound.VOICES (saw, sub, warm, pulse, epiano, bassguitar, organ, pick, flute, cello, strings,
 * harp, brass, bell, kalimba, marimba, steelpan). play(note, { len, vol, at }) plays one note (a name
 * like 'C4' or Hz); it plays on the music channel. Uses Tone.js, which loads the first time: make it in
 * make() or reset() (the app waits, as for physics).
 */
export function instrument(name, { vol = 1 } = {}) {
  if (!VOICES[name]) throw new Error(`There's no instrument called "${name}" (there's ${Object.keys(VOICES).join(', ')})`);
  const T = toneLib.get(), a = audio();
  const dead = { name, play() { return dead; }, free() {} };
  if (!a) return dead;
  const g = a.ctx.createGain(); g.gain.value = Math.max(0, Math.min(2, vol)); g.connect(busIn('music'));
  const v = makeVoice(T, name, g);
  const h = {
    name,
    play(note, { len = .3, vol: lv = 1, at = 0 } = {}) { if (!sound.muted && sound.volume) try { v.play(freq(note) || note, len, a.ctx.currentTime + Math.max(.005, at), lv); } catch { /* audio unavailable */ } return h; },
    free() { try { v.dispose(); g.disconnect(); } catch { /* gone */ } },
  };
  own(h);
  return h;
}
export { SETS, VOICES, KITS };
/**
 * Living music: makes a tune follow the play. Close calls push the tension up, it eases back when
 * things calm down, a loss brings it right down, and the tempo drifts a little towards the
 * player's own pace. It drives the tune's intensity() (so give it layers) and speed().
 *
 *   const song = music({ tempo: 112, layers: { drums: .25, lead2: .7 }, ... });
 *   const live = follow(song, { pace: 2 });   // pace: taps a second that count as "normal"
 *   update(dt) { if (!song.playing) song.start(); live.update(dt); }
 *   on a close call: live.feel(1)     on each tap: live.tap()     on game over: live.lost() / live.won()
 *
 * opts: calm (the resting intensity, .15), ease (how fast tension falls, per second, .25),
 * tempo ([lowest, highest] speed, [.92, 1.12]), brain (a Tiny Brain: its mood keeps tension up too).
 */
export function follow(song, { calm = .15, ease = .25, tempo = [.92, 1.12], pace = 2, brain = null } = {}) {
  let tension = calm, gap = 1 / pace, lastTap = -1, t = 0, speed = 1, lift = 0;
  const L = {
    get tension() { return tension; },
    get speed() { return speed; },
    /** A tense or exciting moment, about 0..1 (close call 1, a hit .5). */
    feel(x = 1) { tension = Math.min(1, tension + Math.max(0, +x || 0) * .35); return L; },
    /** The player did something: the tempo leans towards their pace. */
    tap() { if (lastTap >= 0) { const d = t - lastTap; if (d > .05 && d < 2) gap += (d - gap) * .15; } lastTap = t; return L; },
    /** The player lost: everything settles at once. */
    lost() { tension = calm * .5; lift = 0; return L; },
    /** The player won: a short lift. */
    won() { lift = 1; return L; },
    update(dt) {
      t += dt;
      const floor = brain ? Math.max(calm, Math.min(1, calm + (brain.mood || 0) * .5)) : calm;
      tension = Math.max(floor, tension - ease * dt);
      lift = Math.max(0, lift - dt * .5);
      const want = Math.min(1, tension + lift * .4);
      // the player's pace: quicker taps than `pace`, a bit faster; slower, a bit slower; tension adds a little
      const p = Math.max(tempo[0], Math.min(tempo[1], 1 + ((1 / gap) / pace - 1) * .08 + want * .05));
      speed += (p - speed) * Math.min(1, dt * .8);
      song.intensity(want, 1.2); song.speed(speed);
      return L;
    },
  };
  return L;
}

/** Stops every tune. The app calls it when a round ends or the player leaves a game. */
export function stopMusic() { for (const m of [...playing, ...held]) m.stop(); }
/** Holds every playing tune; resumeMusic() carries them on. The app calls these when a game pauses. */
export function pauseMusic() { for (const m of [...playing]) m.pause(); }
export function resumeMusic() { for (const m of [...held]) m.resume(); }
register('music', { stop: stopMusic, pause: pauseMusic, resume: resumeMusic });
if (typeof document !== 'undefined') {
  document.addEventListener?.('visibilitychange', () => { if (document.hidden) pauseMusic(); });
  const unlock = () => {
    if (mix?.ctx?.state === 'suspended' || (playing.size > 0 && audio()?.ctx?.state === 'suspended')) audio();
    if (toneLib.ready) try { const tc = toneLib.get().getContext?.(); if (tc?.state === 'suspended') tc.resume?.().catch?.(() => {}); } catch {}
  };
  for (const ev of ['pointerdown', 'touchend', 'keydown']) document.addEventListener?.(ev, unlock, { capture: true, passive: true });
}

/* ---------- 3D sound: sounds placed in the world ---------- */
// The browser's own 3D audio (Web Audio PannerNode with HRTF: real left/right and front/behind in
// headphones, distance fall-off on speakers). Place the ears each frame where the camera is, then
// play sounds at points. 2D games: pass { x, y } and they sit on a flat plane.
//   const ears = new Ears();
//   update() { ears.place(camera.position, camera.getWorldDirection(v)); }
//   ears.tone(440, enemy.pos, { len: .2 });  ears.noise(.4, barrel.pos);  ears.zzfx(gun.pos, ...numbers);
//   engine = ears.loop(car.pos, 'sawtooth', 80);  engine.move(car.pos).pitch(80 + speed * 6);  engine.stop();
//
// Sound that knows the level: new Ears({ level: world }) (a gs.physics3d World3D, a TileMap, a City,
// Voxels, a function, or a list of them: see acoustics.js). Every sound is then muffled by the walls
// between it and the ears by itself (less through a doorway or round a corner, more behind something
// thick; a loop is checked again as it and the ears move). A sound round a corner bends round it, as sound
// waves do (they are centimetres to metres long): it is heard from the doorway or the corner it comes round,
// as far off as the way round is, its high notes dulled more than its deep ones by how far it bends
// (acoustics.js bend, edgeLoss). And the place the ears stand in is felt out
// with a few rays a frame: a small room, a hall, a cave, a street or open country each gets its own
// echo, changing as the player walks from one to the next. ears.room is what it has worked out
// ({ size, walls, roof, enclosed, tail, wet, echo, delay }), ears.blocked(p) how muffled a point is.
const P3 = p => ({ x: p?.x || 0, y: p?.z == null ? 0 : (p.y || 0), z: p?.z == null ? (p?.y || 0) : p.z });
const OLD_MUFFLE = { gain: 1, hz: 700 };   // muffled: true, as it has always sounded
const NO_WAY = Object.freeze({ k: 0, edge: 0, tilt: 0, via: null, path: 0, delta: 0, wall: 0 });
let listenerContext;
export class Ears {
  /**
   * ref: distance at full volume; max: past this it doesn't get quieter; rolloff: how fast it falls; hrtf: false for plain stereo (cheaper).
   * level: what stands in the way of sound (see above); hard: 0 soft .. 1 bare stone (how the place rings); unit: level units to a
   * metre (16 for a map of 16-pixel tiles a metre across); auto: false to work the place out (ears.room) but leave the echo to you;
   * rays: how many the place is felt with each frame (4).
   */
  constructor({ ref = 2, max = 60, rolloff = 1, hrtf = true, flat = false, space = null, send = .5, level = null, hard = .6, unit = 1, auto = true, rays = 4, link = true } = {}) {
    Object.assign(this, { ref, max, rolloff, hrtf, flat, space, send, hard, unit, auto, rays }); this.pos = { x: 0, y: 0, z: 0 }; this.at = { x: 0, y: 0, z: 0 };
    this.live = []; this.turn = 0; this.heardAt = -1; this.level = level;
    // (links.js: with no level given, the game's physics world (a TileMap for flat ears) is what stands in the way of sound; level: false: nothing does)
    this.links = linksFor(null, link); this.seeks = level == null && !!this.links; this.links?.join('ears', this); this.findLevel();
  }
  findLevel() { if (!this.seeks) return; const L = this.links, l = (this.flat ? L.one('tiles') : L.one('world')) ?? null; if (l && l !== this._level) this.level = l; }
  /** What stands in the way of sound (null: nothing does). Set it again when the level is another one. */
  set level(l) { this._level = l || null; this.cast = caster(l, { flat: this.flat }); this.place0 = new Room({ hard: this.hard, flat: this.flat, unit: this.unit }); if (!l && this.auto) mixer.place(null); }
  get level() { return this._level; }
  /** Where the listener is and which way it faces (forward and up are directions; up defaults to +y). */
  place(pos, forward = { x: 0, y: 0, z: -1 }, up = { x: 0, y: 1, z: 0 }) {
    this.at = this.flat ? { x: pos.x || 0, y: pos.y || 0, z: 0 } : { x: pos.x || 0, y: pos.y || 0, z: pos.z || 0 };
    const a = audio();
    if (a) {
      listenerContext = a.ctx;
      const L = a.ctx.listener, p = this.flat ? P3(pos) : { x: pos.x, y: pos.y, z: pos.z || 0 }, f = forward; this.pos = p;
      try {
        if (L.positionX) { const t = a.ctx.currentTime; L.positionX.setTargetAtTime(p.x, t, .02); L.positionY.setTargetAtTime(p.y, t, .02); L.positionZ.setTargetAtTime(p.z, t, .02);
          L.forwardX.setValueAtTime(f.x, t); L.forwardY.setValueAtTime(f.y || 0, t); L.forwardZ.setValueAtTime(f.z ?? -1, t); L.upX.setValueAtTime(up.x, t); L.upY.setValueAtTime(up.y, t); L.upZ.setValueAtTime(up.z, t); }
        else { L.setPosition(p.x, p.y, p.z); L.setOrientation(f.x, f.y || 0, f.z ?? -1, up.x, up.y, up.z); }
      } catch { /* old audio */ }
    } else this.pos = this.flat ? P3(pos) : { x: pos.x, y: pos.y, z: pos.z || 0 };
    if (this.seeks) this.findLevel();
    if (this.cast) this.listen(a);
    return this;
  }
  /** For top-down 2D games: the listener at (x, y) on the ground, facing up the screen. */
  place2d(x, y, facing = -Math.PI / 2) { if (!this.flat) { this.flat = true; this.level = this._level; } return this.place({ x, y }, { x: Math.cos(facing), y: 0, z: Math.sin(facing) }); }
  // each frame with a level: a few more rays round the ears, the place's echo brought up to date five
  // times a second, and two of the sounds that go on checked again for walls
  listen(a) {
    this.place0.probe(this.cast, this.at, this.rays);
    const now = a ? a.ctx.currentTime : 0;
    if (this.auto && a && now - this.heardAt > .2 && this.place0.seen >= 8) { this.heardAt = now; mixer.place(this.place0.read(), this.place0.known ? .6 : .3); }
    for (let k = 0, n = Math.min(2, this.live.length); k < n; k++) this.live[this.turn++ % this.live.length].hear();
  }
  /** The place round the ears, as the level says it is so far: { size, walls, roof, enclosed, tail, wet, echo, delay } (null without a level). */
  get room() { return this.cast ? this.place0.read() : null; }
  /** How much the level keeps a sound at p from the ears: 0 nothing in the way .. 1 behind a thick wall (0 without a level). */
  blocked(p) { return this.way(p).k; }
  /**
   * The way a sound at p reaches the ears (acoustics.js bend): { k, edge, tilt, via, path, delta, wall }. Round a doorway
   * or a corner, via is the edge it bends round and it is heard from there (see heardFrom).
   */
  way(p) {
    if (!this.cast) return NO_WAY;
    // (a volley of sounds from one spot asks once: answers are kept a quarter of a second, by half-metre cells)
    const e = this.at, now = typeof performance !== 'undefined' ? performance.now() : Date.now(), M = this.memo ||= new Map();
    const ek = Math.round(e.x * 2 / this.unit) + ',' + Math.round(e.y * 2 / this.unit) + ',' + Math.round(e.z * 2 / this.unit);
    if (ek !== this.memoAt || now - this.memoT > 250 || M.size > 64) { M.clear(); this.memoAt = ek; this.memoT = now; }
    const key = Math.round((p.x || 0) / this.unit * 2) + ',' + Math.round((p.y || 0) / this.unit * 2) + ',' + Math.round((p.z || 0) / this.unit * 2);
    let k = M.get(key);
    if (k == null) { k = bend(this.cast, e, this.flat ? { x: p.x || 0, y: p.y || 0 } : p, { flat: this.flat, spread: .6 * this.unit, thick: 1.2 * this.unit, unit: this.unit }); M.set(key, k); }
    return k;
  }
  /**
   * Where a sound at p seems to be, as the ears hear it (in the panner's space, { x, y, z }): where it is, or round a
   * doorway or a corner, along the way to the edge it bends round and as far off as the way round is. w: way(p).
   */
  heardFrom(p, w = this.way(p)) {
    const q = this.flat ? P3(p) : { x: p.x, y: p.y, z: p.z || 0 }, v = w?.via;
    if (!v) return q;
    const a = this.at, l1 = Math.hypot(v.x - a.x, v.y - a.y, v.z - a.z), l2 = Math.hypot((p.x || 0) - v.x, (p.y || 0) - v.y, (this.flat ? 0 : p.z || 0) - v.z), k = l1 > 1e-4 ? (l1 + l2) / l1 : 0;
    const r = { x: a.x + (v.x - a.x) * k, y: a.y + (v.y - a.y) * k, z: a.z + (v.z - a.z) * k };
    return this.flat ? P3(r) : r;
  }
  /**
   * A panner at p. With a level the sound is muffled by what stands between it and the ears; muffled: true
   * (behind a wall, as you say) or 0..1 says so yourself, false leaves it clear. Kit use; play sounds into it.
   */
  node(p, o = {}) {
    const { muffled, track = false, len = .6 } = o;
    const a = audio(); if (!a) return null;
    try {
      const own = muffled === true || muffled === false || typeof muffled === 'number', w = own ? NO_WAY : this.way(p), q = this.heardFrom(p, w), pn = a.ctx.createPanner();
      // (HRTF costs the phone far more than a plain left and right: eight at once, the rest plain)
      pn.panningModel = this.hrtf && hrtfRoom(a.ctx, track ? Infinity : len, pn) ? 'HRTF' : 'equalpower'; pn.distanceModel = 'inverse'; pn.refDistance = this.ref; pn.maxDistance = this.max; pn.rolloffFactor = this.rolloff;
      if (pn.positionX) { pn.positionX.value = q.x; pn.positionY.value = q.y; pn.positionZ.value = q.z; } else pn.setPosition(q.x, q.y, q.z);
      const k = muffled === true ? 1 : own ? +muffled : w.k;
      let end = pn;
      if (k > .02 || (track && this.cast && !own)) {
        // through a wall: dulled above muffleOf's hz; round an edge: high notes shadowed more than deep ones (a shelf,
        // tilt dB down from about 1.5 kHz), and as loud as the bend alone leaves it (the panner is as far off as the way round)
        const f = a.ctx.createBiquadFilter(), g = a.ctx.createGain(), m = muffled === true ? OLD_MUFFLE : muffleOf(w.via ? 0 : k);
        f.type = 'lowpass'; f.frequency.value = m.hz; f.Q.value = .5; g.gain.value = w.via ? muffleOf(w.edge).gain : m.gain; pn.connect(f); end = f;
        let sh = null;
        if (!own) { sh = a.ctx.createBiquadFilter(); sh.type = 'highshelf'; sh.frequency.value = 1500; sh.gain.value = -w.tilt; f.connect(sh); end = sh; pn.gsMuffle = { f, sh, g, k, via: w.via, w: w.via ? w : null }; }
        end.connect(g); end = g;
      }
      // with a space, some of each sound also goes into the place's echo (far sounds keep more of it)
      if (this.space?.tail) { const s = a.ctx.createGain(); s.gain.value = this.send; end.connect(s); s.connect(this.space.tail); }
      end.connect(busIn(o.bus || 'sfx')); return pn;
    } catch { return null; }
  }
  /** Kit use: a panner made with node(p, { track: true }) is done with (its place among the HRTF ones is free again). */
  release(n) { hrtfFree(n); const i = this.live.findIndex(h => h.node === n); if (i >= 0) this.live.splice(i, 1); }
  /** One note at a point (options as tone(), plus muffled: true for behind a wall where there is no level to say so). */
  tone(f, p, o = {}) { this.at1(p, o.vol ?? .05, n => tone(f, { ...o, out: n }), { ...o, len: (o.len ?? .1) + (o.at || 0) }); return this; }
  /** A noise burst at a point (options as noise()). */
  noise(len, p, o = {}) { this.at1(p, o.vol ?? .08, n => noise(len, { ...o, out: n }), { ...o, len: len + (o.at || 0) }); return this; }
  /** A ZzFX sound at a point. */
  zzfx(p, ...params) { this.at1(p, .06, n => playZ(params, n), {}); return this; }
  /** A ready-made sound at a point: ears.play('boom', pos). Ready-made sounds are built from tone and noise, so they follow. */
  play(name, p, pitch = 1, o = {}) {
    if (!sounds[name]) return this;
    this.at1(p, .06, n => { route = n; try { sounds[name](pitch); } finally { route = null; } }, o);   // its notes go into the panner
    return this;
  }
  /**
   * Kit use: plays what fn(node) plays into a panner at p, as loud as it is heard there for the voice cap (a far
   * sound gives way first, and one with no room makes no panner). vol: about how loud it is where it is made.
   */
  at1(p, vol, fn, o = {}) {
    const a = audio(); if (!a || sound.muted || !sound.volume) return false;
    const k = Math.max(.001, Math.min(1, this.heard(p))); if (!room(a.ctx, vol * k)) { cap.left++; return false; }
    const n = this.node(p, o); if (!n) return false;
    near = k; try { fn(n); } finally { near = 1; }
    return true;
  }
  /** A steady sound that follows something (engines, fires, a humming generator): returns { move(p), pitch(hz), volume(v), stop() }. */
  loop(p, wave = 'sawtooth', hz = 90, { vol = .03, muffled } = {}) {
    const a = audio(), dead = { move() { return this; }, pitch() { return this; }, volume() { return this; }, stop() {} };
    if (!a || sound.muted || !sound.volume) return dead;
    const n = this.node(p, { muffled, track: true }); if (!n) return dead;
    try {
      const o = a.ctx.createOscillator(), g = a.ctx.createGain(); o.type = wave; o.frequency.value = hz; g.gain.value = vol; o.connect(g); g.connect(n); o.start();
      const self = this; let at = p;
      const h = {
        move(q) { at = q; const mf = n.gsMuffle, r = mf?.w ? self.heardFrom(q, mf.w) : self.flat ? P3(q) : { x: q.x, y: q.y, z: q.z || 0 }, t = a.ctx.currentTime; if (n.positionX) { n.positionX.setTargetAtTime(r.x, t, .03); n.positionY.setTargetAtTime(r.y, t, .03); n.positionZ.setTargetAtTime(r.z, t, .03); } else n.setPosition(r.x, r.y, r.z); return h; },
        pitch(f) { o.frequency.setTargetAtTime(f, a.ctx.currentTime, .05); return h; },
        volume(v) { g.gain.setTargetAtTime(v, a.ctx.currentTime, .05); return h; },
        // (kit: the walls between it and the ears, looked at again; it glides to the new sound, and to where it is
        // heard from, over a fifth of a second)
        hear() {
          const mf = n.gsMuffle; if (!mf) return; const w = self.way(at), k = w.k;
          if (Math.abs(k - mf.k) < .02 && !w.via === !mf.via && (!w.via || Math.hypot(w.via.x - mf.via.x, w.via.y - mf.via.y, w.via.z - mf.via.z) < .25 * self.unit)) return;
          mf.k = k; mf.via = w.via; mf.w = w.via ? w : null;
          const m = muffleOf(w.via ? 0 : k), t = a.ctx.currentTime, r = self.heardFrom(at, w);
          mf.f.frequency.setTargetAtTime(m.hz, t, .07); mf.sh.gain.setTargetAtTime(-w.tilt, t, .07); mf.g.gain.setTargetAtTime(w.via ? muffleOf(w.edge).gain : m.gain, t, .07);
          if (n.positionX) { n.positionX.setTargetAtTime(r.x, t, .07); n.positionY.setTargetAtTime(r.y, t, .07); n.positionZ.setTargetAtTime(r.z, t, .07); } else n.setPosition(r.x, r.y, r.z);
        },
        /** 0..1: how muffled the level makes it now. */
        get muffled() { return n.gsMuffle?.k ?? 0; },
        stop() { try { g.gain.setTargetAtTime(0, a.ctx.currentTime, .05); o.stop(a.ctx.currentTime + .2); } catch { /* stopped */ } loops.delete(h); hrtfFree(n); const i = self.live.indexOf(h); if (i >= 0) self.live.splice(i, 1); },
      };
      loops.add(h); if (n.gsMuffle) this.live.push(h); return h;
    } catch { return dead; }
  }
  /** How loud a sound at p would be here, 0..1 (for subtitles or "you heard that" hints): quieter with distance, and behind walls where there is a level. */
  heard(p) { const q = this.flat ? P3(p) : { x: p.x, y: p.y, z: p.z || 0 }, d = Math.hypot(q.x - this.pos.x, q.y - this.pos.y, q.z - this.pos.z); return this.ref / (this.ref + this.rolloff * Math.max(0, Math.min(this.max, d) - this.ref)) * (this.cast ? muffleOf(this.blocked(p)).gain : 1); }
}
/**
 * Kit use (gunshots.js, score.js): plays an AudioBuffer once, counted in the voice cap like any other sound. at: a point
 * in the world, heard through the game's Ears where it made one (muffled behind walls, panned, quieter far off; ears:
 * which, else the game's own); none: straight into the channel. vol, rate (playback speed), bus ('sfx'), when (the
 * audio clock's time to start at; now if not given), offset (seconds into the buffer), key (the same sound many times at
 * once plays at most three). The playing source (to stop early), or null when it was left out.
 */
export function kitPlay(ab, { at = null, ears = null, vol = 1, rate = 1, bus = 'sfx', when = null, offset = 0, key = null } = {}) {
  if (sound.muted || !sound.volume || !ab) return null;
  const a = audio(); if (!a) return null;
  rate *= pitchFor(bus);
  let src = null;
  const go = out => {
    const { ctx } = a, t = when == null ? ctx.currentTime : Math.max(when, ctx.currentTime), len = (ab.duration - offset) / rate;
    const vc = counted(bus) ? claim(ctx, t, len, vol * near, key) : null; if (vc === false) return;
    const s = ctx.createBufferSource(), g = ctx.createGain(); s.buffer = ab; s.playbackRate.value = rate; g.gain.value = vol;
    s.connect(g); g.connect(out); s.start(t, offset); if (vc) vc.cut = cutter(ctx, g, s); src = s;
  };
  try {
    const E = at ? ears || linksFor(null, true)?.one('ears') : null;
    if (E) E.at1(at, vol, go, { bus, len: ab.duration / rate }); else go(busIn(bus));
  } catch { /* audio unavailable */ }
  return src;
}
/** The sums behind sound that knows the level, for your own sounds: caster(level), blocked(cast, ear, source), bend (the way round), edgeLoss, muffleOf(amount), Room (see Ears). */
export const acoustics = { caster, blocked, bend, edgeLoss, muffleOf, Room };
let route = null;   // while set, tone() and noise() play into this node (for Ears.play)
const loops = new Set();
// panners drawn with HRTF now: { end, pn } (a sound that goes on: end Infinity until it stops)
const HRTF_MAX = 8, hrtf = [];
function hrtfRoom(ctx, len, pn) {
  const now = ctx.currentTime; let j = 0; for (let i = 0; i < hrtf.length; i++) if (hrtf[i].end > now) hrtf[j++] = hrtf[i]; hrtf.length = j;
  if (hrtf.length >= HRTF_MAX) return false;
  hrtf.push({ end: now + len + .1, pn }); return true;
}
function hrtfFree(pn) { const i = hrtf.findIndex(h => h.pn === pn); if (i >= 0) hrtf.splice(i, 1); }
register('ears', { stop() {
  for (const h of [...loops]) h.stop();
  // Leaving a card that never placed the listener must not open or resume audio.
  const ctx = listenerContext; listenerContext = null;
  if (!ctx) return;
  try {
    const l = ctx.listener;
    if (!l.positionX) { l.setPosition(0, 0, 0); l.setOrientation(0, 0, -1, 0, 1, 0); return; }
    for (const k of ['positionX', 'positionY', 'positionZ', 'forwardX', 'forwardY', 'upX', 'upZ']) l[k].setValueAtTime(0, ctx.currentTime);
    l.forwardZ.setValueAtTime(-1, ctx.currentTime); l.upY.setValueAtTime(1, ctx.currentTime);
  } catch { /* old audio */ }
} });

/* ---------- mixer: channels, ducking, rooms, muffle ---------- */
// Every game sound goes through a channel ('sfx' for effects, 'music' for music(), Tone.js and
// layered tunes, 'voice' for your own speech-like sounds), then the shared room and muffle, then
// the player's volume. Change them any time; they all go back to normal when the round ends.
//   mixer.volume('music', .4)              // a channel's level (0..1, fades over .1 s)
//   mixer.duck('music', .3, .8)            // dip the music to 30% for .8 s (then back): big moments, lines
//   mixer.voices(48)                       // how many sounds at once (32): past that the quietest give way
//   mixer.room('cave')                     // echo for everything: 'none' | 'room' | 'hall' | 'cave' | 'pipe', or { echo, delay, reverb, size }
//   mixer.muffle(.8)                       // 0..1 dull everything, like hearing it underwater or from inside a box
//   mixer.channel('alarm').volume(.5)      // your own channel; play into it with tone(f, { bus: 'alarm' }) ...
// Speech from say() dips the music for you while it talks.
let playBus = 'sfx';
const BUSES = ['sfx', 'music', 'voice'];
let mix = null;
// A player's switch must also silence notes already scheduled and loops
// that keep playing. Ducking or changing a game's mix cannot override it.
sound.onMusicChange(() => {
  const v = mix?.musicOut;
  if (v) v.gain.setTargetAtTime(sound.music ? 1 : 0, v.context.currentTime, .005);
});
function mixGraph() {
  const a = audio(); if (!a) return null;
  if (mix && mix.ctx === a.ctx) return mix;
  const ctx = a.ctx, input = ctx.createGain(), slow = ctx.createBiquadFilter(), muffle = ctx.createBiquadFilter(), dry = ctx.createGain(),
    verb = ctx.createConvolver(), verbGain = ctx.createGain(), delay = ctx.createDelay(1.5), fb = ctx.createGain(), echoGain = ctx.createGain();
  muffle.type = 'lowpass'; muffle.frequency.value = 20000; muffle.Q.value = .7;
  verb.normalize = false;
  slow.type = 'lowpass'; slow.frequency.value = slowPitch === 1 ? 20000 : 2400; slow.Q.value = .7;   // (slow motion's dulling: see onScale above)
  input.connect(slow); slow.connect(muffle); muffle.connect(dry); dry.connect(a.out);
  verbGain.gain.value = 0; muffle.connect(verb); verb.connect(verbGain); verbGain.connect(a.out);
  echoGain.gain.value = 0; fb.gain.value = 0; muffle.connect(delay); delay.connect(fb); fb.connect(delay); delay.connect(echoGain); echoGain.connect(a.out);
  // (how loud the game is, everything but the voices: a voice speaks up over it, say()'s effort)
  const meter = ctx.createAnalyser(); meter.fftSize = 32768;
  const musicOut = ctx.createGain(); musicOut.gain.value = sound.music ? 1 : 0;
  musicOut.connect(input); musicOut.connect(meter);
  mix = { ctx, input, slow, muffle, verb, verbGain, delay, fb, echoGain, meter, musicOut, buses: new Map(), roomKey: '' };
  for (const b of BUSES) channelNode(b);
  return mix;
}
function channelNode(name) {
  const m = mixGraph(); if (!m) return null;
  let g = m.buses.get(name);
  if (!g) {
    g = m.ctx.createGain();
    if (name === 'music') g.connect(m.musicOut);
    else { g.connect(m.input); if (name !== 'voice') g.connect(m.meter); }
    m.buses.set(name, g); g.level = 1;
  }
  return g;
}
/** The input of a channel (kit use: where tone(), noise() and zzfx() play into). */
function busIn(name) { return channelNode(name || 'sfx') || audio()?.out; }
/** Kit use (gs.sound.Foley's engines): a channel's input, to play a sound of your own making into. */
export const kitBus = name => busIn(name);
setSfxOut(() => busIn('sfx'));
function setLevel(g, v, fade) { const t = g.context.currentTime; g.gain.cancelScheduledValues(t); g.gain.setTargetAtTime(v, t, Math.max(.005, fade / 3)); }
// The place's own echo, set from the level by Ears (mixer.place): effects and voices only, never the music.
// Two reverbs: the idle one is given the new tail and the two cross over, so walking from a cupboard
// into a hall never clicks; and one delay for the slap back off far walls outdoors.
const VOICE_ECHO = .45;
function placeGraph() {
  const m = mixGraph(); if (!m) return null;
  if (m.place) return m.place;
  const ctx = m.ctx, send = ctx.createGain(), out = ctx.createGain(), dl = ctx.createDelay(1.5), dlp = ctx.createBiquadFilter(), dg = ctx.createGain();
  const slot = () => { const cv = ctx.createConvolver(), g = ctx.createGain(); cv.normalize = false; g.gain.value = 0; send.connect(cv); cv.connect(g); g.connect(out); return { cv, g, tail: 0 }; };
  dlp.type = 'lowpass'; dlp.frequency.value = 2600; dg.gain.value = 0; send.connect(dl); dl.connect(dlp); dlp.connect(dg); dg.connect(out);
  out.connect(m.muffle);   // (so the echo is dulled with everything else: under water, inside a box)
  // voices reach the echo at under half the effects' level, as games mix dialogue drier than the world, so the words stay
  // clear in a hall or a cave (a listener heard the full send smear them and colour the voice)
  const vs = ctx.createGain(); vs.gain.value = VOICE_ECHO; channelNode('voice').connect(vs); vs.connect(send); channelNode('sfx').connect(send);
  return m.place = { ctx, send, out, dl, dg, slots: [slot(), slot()], on: 0, busy: 0, irs: new Map() };
}
// an echo tail made in code: it dies away evenly (60 dB down at `secs`), the top end first, after a few
// first bounces off the nearest walls
function placeImpulse(p, secs) {
  const key = Math.round(Math.log(secs) / Math.log(1.2)), have = p.irs.get(key); if (have) return have;
  const b = tailImpulse(p.ctx, Math.pow(1.2, key));
  if (p.irs.size >= 6) p.irs.delete(p.irs.keys().next().value);
  p.irs.set(key, b); return b;
}
// (mixer.room() rings with the same tail: it used one levelled by the browser, which left a hall's echo some 25 dB
// under a voice, too quiet to hear, and a tail that died away too soon for its size)
function tailImpulse(ctx, T) {
  const n = Math.max(64, Math.floor(ctx.sampleRate * T)), b = ctx.createBuffer(2, n, ctx.sampleRate), k = Math.log(1000) / n;
  for (let ch = 0; ch < 2; ch++) {
    const d = b.getChannelData(ch); let lp = 0;
    for (let i = 0; i < n; i++) { const x = i / n, a = .12 + .5 * (1 - x) * (1 - x); lp += ((Math.random() * 2 - 1) - lp) * a; d[i] = lp * Math.exp(-k * i) * (i < 96 ? i / 96 : 1); }
    for (let e = 0; e < 5; e++) { const at = Math.floor(ctx.sampleRate * Math.min(T * .5, .006 + .011 * (e + 1) * (.6 + .8 * Math.random()) * Math.min(3, T))); if (at < n) d[at] += (Math.random() < .5 ? -1 : 1) * .6 / (e + 1.5); }
    // the whole tail carries about as much as the sound that set it off, whatever its length (so wet is how
    // much echo there is next to the sound, the same in every browser: the reverbs' own levelling is off).
    // .35: the tail is duller than most sounds, and gives the low and middle of a sound more than its share
    let sum = 0; for (let i = 0; i < n; i++) sum += d[i] * d[i]; const s = sum > 0 ? Math.sqrt(.35 / sum) : 0; for (let i = 0; i < n; i++) d[i] *= s;
  }
  return b;
}
// reverb: how much echo next to the sound (as mixer.place's wet: a room about .25, a great hall .45); size: seconds it rings
const ROOMS = {
  none: { reverb: 0, echo: 0 },
  room: { reverb: .25, size: .7, echo: 0 },
  hall: { reverb: .42, size: 2.6, echo: 0 },
  cave: { reverb: .45, size: 3.2, echo: .2, delay: .3 },
  pipe: { reverb: .2, size: .5, echo: .4, delay: .09 },
};
const mixControls = {
  /** A channel's volume, 0..1 (default 1), fading over `fade` seconds. */
  volume(name, v, fade = .1) { const g = channelNode(name); if (g) { g.level = Math.max(0, Math.min(1, +v || 0)); setLevel(g, g.level, fade); } return mixer; },
  /** Dips a channel to `to` (of its volume) for `hold` seconds, then brings it back over `back` seconds. */
  duck(name = 'music', to = .3, hold = .6, back = .5) {
    const g = channelNode(name); if (!g) return mixer;
    const t = g.context.currentTime, lv = g.level;
    g.gain.cancelScheduledValues(t); g.gain.setTargetAtTime(lv * to, t, .03); g.gain.setTargetAtTime(lv, t + Math.max(0, hold), Math.max(.01, back / 3));
    return mixer;
  },
  /** Echo for everything: a room name, or { reverb 0..1, size (seconds of tail), echo 0..1, delay (seconds) }. */
  room(r = 'none') {
    const m = mixGraph(); if (!m) return mixer;
    const o = typeof r === 'string' ? (ROOMS[r] || ROOMS.none) : { ...ROOMS.none, ...r }, t = m.ctx.currentTime;
    const key = (o.size || 1).toFixed(2);
    if (o.reverb > 0 && m.roomKey !== key) { m.verb.buffer = tailImpulse(m.ctx, Math.max(.15, Math.min(4.5, o.size || 1))); m.roomKey = key; }
    m.verbGain.gain.setTargetAtTime(Math.max(0, Math.min(1, o.reverb || 0)), t, .05);
    m.delay.delayTime.setTargetAtTime(Math.max(.02, Math.min(1.4, o.delay || .25)), t, .05);
    m.fb.gain.setTargetAtTime(Math.min(.7, (o.echo || 0) * 1.4), t, .05);
    m.echoGain.gain.setTargetAtTime(Math.max(0, Math.min(1, o.echo || 0)), t, .05);
    return mixer;
  },
  /**
   * The echo of the place the listener is in, for effects and voices (not the music): { tail: seconds it
   * rings, wet: 0..1 how much (1: the echo carries about as much as the sound itself; a room is about .3, a
   * great hall .5), echo: 0..1 a single slap back, delay: seconds until it returns }, gliding
   * there over `fade` seconds; null for none. new Ears({ level }) sets it from the level by itself; set it
   * yourself for a place you know (a cutscene in a cathedral: { tail: 3.5, wet: .4 }).
   */
  place(o = null, fade = .6) {
    if (!o && !mix?.place) return mixer;
    const p = placeGraph(); if (!p) return mixer;
    const t = p.ctx.currentTime, k = Math.max(.01, fade / 3), wet = o ? Math.max(0, Math.min(1, +o.wet || 0)) : 0, tail = wet > .004 ? Math.max(.15, Math.min(4.5, +o.tail || 1)) : 0;
    let cur = p.slots[p.on];
    // a tail within a fifth of the one ringing now keeps it (only its level moves); else the idle reverb takes the new one
    if (tail && (!cur.tail || Math.abs(Math.log(tail / cur.tail)) > .19) && t >= p.busy) {
      const next = p.slots[1 - p.on];
      try { next.cv.buffer = placeImpulse(p, tail); next.tail = tail; cur.g.gain.setTargetAtTime(0, t, k); p.on = 1 - p.on; p.busy = t + fade * 1.6; cur = next; } catch { /* no reverb here */ }
    }
    cur.g.gain.setTargetAtTime(cur.tail ? wet : 0, t, k);
    if (!tail) p.slots[1 - p.on].g.gain.setTargetAtTime(0, t, k);
    const e = o ? Math.max(0, Math.min(.6, +o.echo || 0)) : 0;
    if (e > 0) p.dl.delayTime.setTargetAtTime(Math.max(.05, Math.min(1.4, +o.delay || .2)), t, .12);
    p.dg.gain.setTargetAtTime(e, t, k);
    return mixer;
  },
  /** 0..1: how muffled everything sounds (0 clear, 1 deep underwater), fading over `fade` seconds. */
  muffle(x = 0, fade = .15) {
    const m = mixGraph(); if (!m) return mixer;
    const k = Math.max(0, Math.min(1, +x || 0)), hz = 20000 * Math.pow(250 / 20000, k);
    m.muffle.frequency.setTargetAtTime(hz, m.ctx.currentTime, Math.max(.005, fade / 3));
    return mixer;
  },
  /**
   * How many sounds play at once (32; the music is never counted): past that a quieter new sound is left out and a
   * louder one takes the quietest one's place. More for a game made of many small sounds that all matter (a
   * rhythm game's own notes), fewer to keep a busy scene clear. Back to 32 when the round ends.
   */
  voices(n = CAP) { cap.max = Math.max(4, Math.min(128, n | 0 || CAP)); return mixer; },
  /** A channel of your own (or a built-in one) to set: mixer.channel('alarm').volume(.5). */
  channel(name) { return { volume: (v, f) => mixer.volume(name, v, f), duck: (...a) => mixer.duck(name, ...a) }; },
  /** Back to normal: every channel at full volume, no room, no muffle. The app does this between rounds. */
  reset() {
    cap.max = CAP;
    if (!mix) return mixer;
    for (const g of mix.buses.values()) { g.level = 1; setLevel(g, 1, .05); }
    mixControls.room('none'); mixControls.muffle(0, .05); mixControls.place(null, .05);
    return mixer;
  },
};
export const mixer = withPresets(mixControls, CAP);
register('mixer', { stop: () => mixer.reset() });

/* ---------- speech: text to speech ---------- */
// Characters that talk out loud, with no sound files: the phone's own voices (iPhone and Android
// speech, through @capacitor-community/text-to-speech; the browser's speechSynthesis on the web).
//   say('Watch out!', { pitch: 1.4, rate: 1.1 })      // returns a promise that ends when it's said
//   say('Bonjour', { lang: 'fr-FR' });  stopTalking();  talking() -> true while speaking
//   say(line, { onWord: at => ... })   at: where in the text each word starts, as it's spoken (where the phone says; lip sync)
//   const p = say(line); p.heard()      the mouth for that line as it is heard now, from its sound: { level 0..1, hiss, at,
//                                       heard, pitch (Hz; the built-in voice's) }, or null where the kit doesn't play its sound
//                                       (the phone's voice). Face uses it, and a person's acting (models/human-act.js).
// A cast: give each character a voice of their own, picked from the voices this phone has.
//   say('Minuted.', { voice: 'woman' })                               // 'woman' | 'man' | 'any'
//   say("I'll have that back.", { voice: { kind: 'man', lang: ['en-AU', 'en-GB'], take: 1 } })
//       lang: the accents to try, in order. take: the second (third...) such voice, so two men in one
//       scene sound different. like: ['Daniel', 'rjs'] asks for a voice by name where the phone has it.
//       A phone with no voice of that kind uses its own, a little lower or higher, so a cast still differs.
// Timing: an array says its parts one after another, with pauses (seconds) between, and a part can
// have its own pitch, rate and voice: the pause before a punchline, a slower last word.
//   say(['Bold.', .3, 'Visionary.', .5, { text: 'Rectangular.', rate: .85 }], { voice: 'woman' })
// voices() resolves to what this phone has: [{ name, lang, kind: 'woman' | 'man' | null }].
// pitch .5..2, rate .5..2 (1 normal), volume 0..1 (the player's volume applies on top). A voice at
// its own pitch sounds most human: prefer casting to bending pitch far from 1. Lines are cut at
// 300 characters (600 for all the parts of an array). A new line stops the one before. Music dips
// while it talks. Speech follows the player's mute; it stops when the round ends. Always show the
// words on screen too (some players play muted, and not every phone has every language).
// Singing (the built-in voice): each syllable held on a note of a tune and moved to its pitch (sing.js), the band not dipped.
//   say('Twinkle twinkle little star', { sing: [[60, 0, .5], [60, .5, .5], [67, 1, .5], ...] })   // [midi, at, len] a syllable
//       sing.syllables(line) says how the line is counted (one note each; more notes on the last: a run). The tune is
//       moved whole octaves to where the voice speaks. prepare() it first and say() it on the beat. Elsewhere it is said.
// A shaped voice: the same phone voice made into a character.
//   say('Door three is opening.', { voice: 'woman', fx: 'tannoy' })     // through a loudspeaker in a hall
//   say('Copy that.', { voice: 'man', size: 1.15, fx: 'radio' })        // a bigger man, over a radio
//       size: 1.15 a bigger person (deeper in every way, at the same pace), .85 a smaller one (.6 to 1.6).
//       fx: 'radio' | 'tannoy' | 'phone' | 'megaphone' | 'box' | 'bright' | 'warm' | 'robot' | 'tiny' | 'clean',
//       or a recipe of your own: { like: 'radio', drive: .2, mix: .6 } (the parts are listed in voice-fx.js).
// With either, the phone writes the line to sound instead of speaking it and the kit plays it through
// the 'voice' channel of the mixer: so it is as loud on every phone, and mixer.room(), muffle() and the
// level's own echo (Ears) reach it like any other sound, and onWord gets every word. That needs the
// Android or iPhone app; in a browser, or on a phone that can't, the line is spoken as before, with
// size as a small change of pitch and no fx. shaped() says which: true once a line has played shaped,
// false where it can't be, null before the first try. A shaped line starts a moment later than a plain
// one (the phone writes all of it first), so open with a short pause: say([.2, 'Ah. A door.'], ...).
// The Mac, Windows and Linux app, the phone apps and the web version have a voice of their own built in (talk.js: Phonon
// 31M, 102 voices and blends of two): there every English line is written to sound that way and played through the
// mixer, shaped or not, a sentence at a time as it is written, and the cast comes from its voices. prepare(line, o) writes
// one ahead. It starts loading a few seconds after the app opens; a line said before it is in (the first launch: a 48 MB
// download) waits for it, and a slow or busy device starts a line later rather than give it to another voice. Only for
// languages other than English, and on a device it can't run on at all (talk.js ownVoice()), do the device's own voices say it.
const TTS = Capacitor.isNativePlatform() && Capacitor.isPluginAvailable('TextToSpeech') ? registerPlugin('TextToSpeech') : null;
const RENDER = Capacitor.isNativePlatform() && Capacitor.isPluginAvailable('SpeechAudio') ? registerPlugin('SpeechAudio') : null;   // plugins/speech-audio
let talkingNow = 0, talkGen = 0, cancelTalk = null, voiceList = null;
// shaped lines: whether this phone can (null: not tried yet), voices that could not be written to sound, lines already
// made (the last few, so a line said twice starts at once), and the ones playing
let OWN = ownVoice() && canShape();   // the built-in voice (false once it can't run here)
// (loaded a few seconds after start, in its workers, so the first line a character says doesn't wait for the download;
// sound is made on its own threads there, so the feed doesn't feel it)
if (OWN) setTimeout(() => { try { ownWarm(); } catch { /* it loads with the first line instead */ } }, 4000);
let shapedOk = (RENDER || OWN) && canShape() ? null : false, shapeFails = 0, rendering = 0, clipSecs = 0;
const noShape = new Set(), clips = new Map(), live = new Set(), making = new Map();   // making: lines being written ahead (prepare)
const badVoices = new Set();   // voices that failed here (not downloaded, say): not cast again this session
const clampN = (v, lo, hi, d) => Math.max(lo, Math.min(hi, Number.isFinite(+v) ? +v : d));
const langOk = l => /^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$/.test(l);
/** The phone's voices as it lists them (kit use). */
function listVoices() {
  return voiceList ||= (async () => {
    try {
      if (TTS) return (await TTS.getSupportedVoices()).voices || [];
      const S = globalThis.speechSynthesis; if (!S?.getVoices) return [];
      let v = S.getVoices();
      if (!v.length) {   // browsers fill the list a moment after the page loads
        await new Promise(res => { const t = setTimeout(res, 600); S.addEventListener?.('voiceschanged', () => { clearTimeout(t); res(); }, { once: true }); });
        v = S.getVoices();
      }
      if (!v.length) voiceList = null;   // none yet: look again next time
      return [...v];
    } catch { voiceList = null; return []; }
  })();
}
/** What voices this phone has to cast from: [{ name, lang, kind: 'woman' | 'man' | null }] (joke voices left out). */
export const voices = () => (OWN ? Promise.resolve(ownVoices()) : listVoices()).then(l => l.map(v => ({ v, d: describeVoice(v) })).filter(x => !x.d.joke).map(({ v, d }) => ({ name: String(v.name || v.voiceURI || ''), lang: String(v.lang || ''), kind: d.sex === 'f' ? 'woman' : d.sex === 'm' ? 'man' : null })));
/** A voice or the phone that could not write a line to sound: three in a row with none working, and no more are tried. */
function shapeFailed(who) { if (OWN) return; noShape.add(who); if (++shapeFails >= 3 && shapedOk !== true) shapedOk = false; }   // (the built-in voice: a line that failed is that line, never all of them)
/**
 * One part of a line written to sound by the phone and shaped (size, fx): { buffer, gain, seconds, total,
 * marks } to play, or null where it can't be (then the phone says it itself).
 */
async function clipFor(p, gen, stopped) {
  if (OWN) return ownClip(p, gen, stopped);
  if (!RENDER || shapedOk === false) return null;
  const a = audio(); if (!a) return null;
  let list = null, pick = null;
  if (p.voice) {
    list = await Promise.race([listVoices(), stopped]); if (gen !== talkGen || !list) return null;
    pick = castVoice(list, wantOf(p.voice, p.lang), { native: true, bad: badVoices });
  }
  const cast = pick && pick.at >= 0 ? list[pick.at] : null, uri = cast ? String(cast.voiceURI || '') : '';
  const lang = cast && langOk(cast.lang) ? cast.lang : [].concat(p.lang).find(langOk) || 'en-GB', who = uri || lang;
  if (noShape.has(who)) return null;
  const [mp, mr] = moodOf(p), pitch = clampN(p.pitch * mp * (pick ? pick.pitch : 1), .5, 2, 1), key = JSON.stringify([p.said, who, p.rate * mr, pitch, p.size, p.fx, p.joined, p.join]);
  const have = clips.get(key);
  if (have) { clips.delete(key); clips.set(key, have); return have; }
  let timer = null;
  rendering++;
  try {
    // a phone that never answers must not hold the line up: after this long it says the line itself
    const late = new Promise(res => { timer = setTimeout(res, Math.min(6000, 2500 + p.text.length * 30), 'late'); });
    const made = Promise.resolve(RENDER.render({ text: p.said, lang, voiceURI: uri, rate: clampN(p.rate * mr * p.size, .3, 3, 1), pitch })).catch(() => null);
    const r = await Promise.race([made, stopped, late]);
    if (gen !== talkGen) return null;   // (stopped: stopTalking() has told the phone already)
    if (r === 'late') { try { Promise.resolve(RENDER.cancel()).catch(() => {}); } catch { /* gone */ } }
    if (!r || r === 'late' || !r.ok || !r.pcm || !(r.rate >= 4000)) { shapeFailed(who); return null; }
    const x = pcm16(r.pcm), made2 = await shape(x, r.rate, { size: p.size, fx: p.fx, outRate: a.ctx.sampleRate, open: !p.joined, close: p.join == null, hold: p.join == null ? 0 : p.join + .06 });
    // the engine's word marks are in seconds of what it wrote: less the silence cut off the front, slowed (or sped) by size
    const said = made2.seconds - made2.lead, own = Array.isArray(r.marks) ? r.marks.map((v, i) => i % 2 ? Math.max(0, (v - made2.cut) * p.size) : v) : null;
    const marks = goodMarks(own, p.said, said) || wordTimes(p.said, said);
    for (let i = 0; i < marks.length; i += 2) marks[i] = p.at(marks[i]);
    for (let i = 1; i < marks.length; i += 2) marks[i] += made2.lead;
    const mouth = { ...mouthTrack(x, r.rate), lead: made2.lead, cut: made2.cut, size: p.size };
    return keepClip(key, { buffer: made2.buffer, gain: made2.gain, seconds: made2.seconds, total: made2.total, marks, mouth });
  } catch { shapeFailed(who); return null; } finally { clearTimeout(timer); rendering--; }
}
/**
 * clipFor() with the built-in voice (the desktop app, the phone apps): cast from its own voices (none for a language it
 * doesn't speak: then null, and the device's voice says it). A line that comes while the voice is still loading is said
 * by the device's voice too, without counting as a failure. The line comes in pieces (the first sentence first), each
 * shaped as it comes: the clip is the first piece, and clip.more a promise of the next (null after the last), so it
 * starts playing while the rest is written. gen -1: written ahead (prepare()), for a say() to come.
 */
const OWN_SIZE = .5;
function ownClip(p, gen, stopped) {
  const a = audio(); if (!a) return Promise.resolve(null);
  const list = ownVoices(), pick = castOwn(wantOf(p.voice || 'any', p.lang));
  if (!pick) return Promise.resolve(null);
  // (a mood: the voice as heard in that mood, 'gs-voice:anna~sad')
  // (size moves the built-in voice half as far: played slower or faster, its decoder's grain is stretched with it, and a
  // listener heard a big size's buzz turn into a warble; a bigger character is better cast a deeper voice)
  const size = Math.pow(p.size, OWN_SIZE);
  const uri = pick.voiceURI || list[pick.at].voiceURI, o = { uri: p.mood ? `${uri}~${p.mood}` : uri, pitch: clampN(p.pitch * pick.pitch, .5, 2, 1), rate: clampN(p.rate * size, .3, 3, 1), lively: livelyOf(p, uri), size };
  // (which take, how hard it pushes over the noise, the words stressed and a sigh or gasp before it: talk.js speak() act)
  // (heard through a radio, a phone or a speaker, no breaths of its own: the device's band and squeeze lifted them into
  // the pause, louder than the words; its squelch and hiss carry the pause instead. Through other fx that squeeze, the
  // breaths softer by as much as the squeeze lifts them, about 8 dB at full. A scene review, 11-23. breaths: the game's)
  const thru = p.fx, air = (p.breaths ?? 1) * (!thru ? 1 : thru.low >= 300 && thru.high <= 4000 ? 0 : thru.squeeze ? 10 ** (-8 * thru.squeeze / 20) : 1);
  o.act = p.sing ? { take: p.take, sing: p.sing } : p.take || p.effort || p.stress.length || p.pre || air < 1 ? { take: p.take, effort: p.effort, stress: p.stress, pre: p.pre, breath: air } : null;
  const keyOf = () => JSON.stringify([p.said, o.uri, p.rate, o.pitch, p.size, p.fx, p.joined, p.join, o.lively, o.rate, [].concat(p.lang)[0], o.act]);
  const found = (key = o.key) => {
    if (p.fresh || !key) return null;
    const have = clips.get(key);
    if (have) { clips.delete(key); clips.set(key, have); return Promise.resolve(have); }
    const m = making.get(key);   // being written ahead already: that one, wanted now
    if (m) { if (gen >= 0) ownHurry(m.ticket); return m.clip; }
    return null;
  };
  // an answer drifts toward the line it answers, as people in a conversation do: a little of the other voice's liveliness
  // and pace. The line before: after (a Cutscene gives it), else the last line said, if it was another voice's and recent
  // (a line written ahead without it is used as it was written)
  const before = p.after ? partnerOf(p.after, p.lang) : gen >= 0 && lastOwn && lastOwn.uri !== uri && performance.now() - lastOwn.at < 8000 ? lastOwn : null;
  const plainKey = o.key = keyOf();
  // (a line said again without its partner is said as it was last time, drifted or not: the take kept)
  if (!p.after) { const same = found() || found(drifted.get(plainKey)); if (same) { if (gen >= 0) lastOwn = { uri, lively: o.lively, rate: p.rate, at: performance.now() }; return same; } }
  if (before && before.uri !== uri) {
    o.lively = Math.round((o.lively + DRIFT * (before.lively - o.lively)) * 100) / 100;
    o.rate = clampN(o.rate * (before.rate / Math.max(.3, p.rate)) ** DRIFT, .3, 3, 1);
    o.key = keyOf();
    if (!p.fresh) { drifted.delete(plainKey); drifted.set(plainKey, o.key); if (drifted.size > 300) drifted.delete(drifted.keys().next().value); }
  }
  if (gen >= 0) lastOwn = { uri, lively: o.lively, rate: p.rate, at: performance.now() };
  const kept = found(); if (kept) return kept;
  o.ticket = {};
  const job = ownLine(p, gen, stopped, a, o);
  if (gen < 0 && !p.fresh) { making.set(o.key, { ticket: o.ticket, clip: job }); job.then(c => c ? c.all : null).catch(() => null).finally(() => { if (making.get(o.key)?.clip === job) making.delete(o.key); }); }
  return job;
}
// how far an answer drifts toward the line before (people in conversation meet each other about a third of the way in pitch
// movement and pace)
const DRIFT = .35;
// how long a line waits for the built-in voice to finish loading (the first launch: its download) before it goes unsaid
const WAIT_READY = 9000;
let lastOwn = null;
const drifted = new Map();   // a line's key as said plainly -> the key it was last said drifted with
/** What the line before was like: { uri, lively, rate } for the line a say() after: { text, voice, rate, lively } names. */
function partnerOf(a, lang) {
  const t = String(a.text ?? a ?? ''), pick = castOwn(wantOf(a.voice || 'any', a.lang || lang)); if (!pick) return null;
  const uri = pick.voiceURI || ownVoices()[pick.at].voiceURI;
  return { uri, lively: livelyOf({ said: t, lively: a.lively ?? null }, uri), rate: clampN(a.rate ?? 1, .5, 2, 1) };
}
/** How lively a line is said when the game doesn't say: each voice a little its own way, more for a shout, a little for a question. */
function livelyOf(p, uri) {
  if (p.lively != null) return p.lively;
  let h = 7; for (let i = 0; i < uri.length; i++) h = Math.imul(h ^ uri.charCodeAt(i), 0x01000193);
  const t = p.said, shout = (t.match(/!/g) || []).length, ask = (t.match(/\?/g) || []).length, n = Math.max(1, (t.match(/[.!?…]+/g) || []).length);
  return Math.round(Math.min(1, ((h >>> 0) % 31) / 100 + .35 * Math.min(1, shout / n * 1.5) + .1 * Math.min(1, ask / n * 1.5)) * 100) / 100;
}
async function ownLine(p, gen, stopped, a, o) {
  const ahead = gen < 0, stale = () => !ahead && gen !== talkGen;
  let timer = null;
  const late = ms => ahead ? new Promise(() => {}) : new Promise(res => { clearTimeout(timer); timer = setTimeout(res, ms, 'late'); });
  if (!ahead) rendering++;
  try {
    // (still loading: the line waits for it, as long as a line can stay wanted, then goes unsaid, its words on screen.
    // It used to be said by the device's voice, and a radio's DJ said their first lines in the phone's voice)
    const up = await Promise.race([ownReady(), stopped, late(WAIT_READY)]);
    if (stale()) return null;
    if (up === false) { OWN = false; if (!RENDER) shapedOk = false; return null; }   // it can't run here at all: the device's voices from now on
    if (up !== true) { p.skip = true; return null; }
    const lang = [].concat(p.lang)[0];
    // the first piece is the first sentence: it has this long to come (a slow or busy device takes longer: it waits, and
    // past this the line goes unsaid rather than to another voice)
    const r = await Promise.race([ownSpeak({ text: p.said, voiceURI: o.uri, rate: o.rate, pitch: o.pitch, lively: o.lively, fresh: p.fresh, lang, keep: ahead, ticket: o.ticket, act: o.act }), stopped, late(6000 + Math.min(p.text.length, 120) * 60)]);
    if (stale()) return null;
    if (r === 'late') ownCancel();
    if (!r || r === 'late' || !r.ok) { if (OWN) p.skip = true; return null; }
    // which words of the line each piece says: its share of the words as spoken, ended at the nearest sentence end
    const said = p.said, L = Math.max(1, spoken(said, { lang }).length);
    let chars = 0, from = 0, gain0 = 0, total = 0;
    const words = r2 => {
      chars += r2.text.length + 1;
      if (r2.last) { const w = said.slice(from); const at = from; from = said.length; return { w, at }; }
      const want = Math.round(Math.min(1, chars / L) * said.length), ends = [];
      for (const m of said.matchAll(/[.!?…]+["')\]]?\s+|\s+/g)) if (m.index + m[0].length > from) ends.push({ i: m.index + m[0].length, stop: /[.!?…]/.test(m[0]) });
      let best = said.length, cost = Infinity;
      for (const e of ends) { const c = Math.abs(e.i - want) / said.length - (e.stop ? .25 : 0); if (c < cost) { cost = c; best = e.i; } }
      const at = from; from = best; return { w: said.slice(at, best), at };
    };
    const one = async (r2, first) => {
      const last = !!r2.last;
      const made = await shape(r2.samples, r2.rate, { size: o.size, fx: p.fx, outRate: a.ctx.sampleRate, open: first && !p.joined, close: last && p.join == null,
        hold: last && p.join != null ? p.join + .06 : 0, trimStart: first, trimEnd: last });
      // each piece as loud as its own words, but kept near the first so the line doesn't jump between sentences
      if (first) gain0 = made.gain; else made.gain = Math.max(gain0 * .75, Math.min(gain0 * 1.33, made.gain));
      // its words when they are heard (sound.js marksFrom): in the shaped time (less what was cut off the front, slowed by size)
      const { w, at } = words(r2), marks = marksFrom(w, r2.samples, r2.rate);
      for (let i = 0; i < marks.length; i += 2) { marks[i] = p.at(at + marks[i]); marks[i + 1] = made.lead + Math.max(0, marks[i + 1] - made.cut) * o.size; }
      total += made.total;
      // how open a mouth saying it is, from the sound before its treatment (a radio's static opens no mouth), and how
      // its time maps to the clip's: the same as the marks
      const mouth = { ...mouthTrack(r2.samples, r2.rate, r2.pitch ? { pitch: r2.pitch, phop: r2.phop } : null), lead: made.lead, cut: made.cut, size: o.size };
      return { buffer: made.buffer, gain: made.gain, seconds: made.seconds, total: made.total, marks, mouth, last, more: null };
    };
    const head = await one(r, true);
    if (stale()) return null;
    // where the rest of the line will take longer to write than this first piece takes to say (a slow phone, a busy one,
    // a short first sentence before a long one), it starts that much later, so it never stops mid-line to wait
    const sp = ownSpeed();
    if (!r.last && !r.kept && sp > 0) head.wait = clampN(head.seconds * Math.max(0, L - r.text.length) / Math.max(1, r.text.length) * 1.3 / sp - head.seconds - .3, 0, 2.5, 0);
    // the pieces after it, shaped as they come (each clip's more: a promise of the next); the whole line is kept once it is all in
    const link = () => { let put = null; const pr = new Promise(r2 => { put = r2; }); return { pr, put }; };
    let l = link(), cur = head; head.more = l.pr;
    head.all = (async () => {
      let nx = r;
      try {
        while (!nx.last) {
          nx = await Promise.race([nx.more, ahead ? new Promise(() => {}) : stopped]);
          if (!nx || !nx.ok) break;
          const c = await one(nx, false), l2 = link(); c.more = l2.pr; l.put(c); l = l2; cur = c;
        }
      } catch { /* the line ends where it got to */ }
      l.put(null); head.wait = 0;   // (all in: said again, it starts at once)
      if (cur.last && !p.fresh) { head.chainTotal = total; keepClip(o.key, head); }
      return head;
    })();
    return head;
  } catch { p.skip = true; return null; } finally { clearTimeout(timer); if (!ahead) rendering--; }
}
/** Keeps a made line for a while (the last few, so one said twice starts at once). */
function keepClip(key, clip) {
  clips.set(key, clip); clipSecs += clip.chainTotal ?? clip.total; shapeFails = 0;
  while (clips.size > 1 && (clips.size > 32 || clipSecs > 45)) { const [k0, c0] = clips.entries().next().value; clips.delete(k0); clipSecs -= c0.chainTotal ?? c0.total; }
  return clip;
}
/** Fades a playing line out in a few thousandths of a second (a cut dead would click). */
function hush(v) { try { const t = v.g.context.currentTime; v.g.gain.cancelScheduledValues(t); v.g.gain.setTargetAtTime(0, t, .008); v.src.stop(t + .06); } catch { /* ended already */ } }
/**
 * Plays a shaped part through the mixer's voice channel. Resolves true when its last word ends (its echoes ring on).
 * A clip in pieces (clip.more) plays each the moment the one before has said its last word, as it comes in.
 */
function playClip(clip, p, gen, from, onWord, stopped) {
  const a = audio(); if (!a) return Promise.resolve(false);
  return new Promise(res => {
    const { ctx } = a, words = typeof onWord === 'function', marks = [];
    let i = 0, done = false, tick = null, guard = null, end = Infinity, at = ctx.currentTime + .02 + (clip.wait || 0);
    const me = hearing = { gen, ctx, from, len: p.text.length, marks, segs: [] };   // (what heard() reads: this part, as it plays)
    const finish = ok => { if (done) return; done = true; clearInterval(tick); clearTimeout(guard); res(ok); };
    const hold = secs => { clearTimeout(guard); guard = setTimeout(() => finish(true), (secs + 1.5) * 1000); };   // (sound that isn't running, say before the first touch, must not hold the line up)
    const play = c => {
      if (done || gen !== talkGen) return;
      const src = ctx.createBufferSource(), g = ctx.createGain(), mine = { src, g }, t0 = Math.max(at, ctx.currentTime + .01);
      src.buffer = c.buffer; g.gain.value = c.gain * p.vol * (1 + .4 * (p.effort || 0)); src.connect(g); g.connect(busIn('voice'));
      src.onended = () => { live.delete(mine); try { g.disconnect(); } catch { /* gone */ } };
      live.add(mine); src.start(t0);
      for (let k = 0; k < c.marks.length; k += 2) marks.push(c.marks[k], t0 + c.marks[k + 1]);
      if (c.mouth) me.segs.push({ t0, t1: t0 + c.seconds, m: c.mouth });
      at = t0 + c.seconds;
      hold(at - ctx.currentTime + c.total - c.seconds);
      speakingUntil = c.more ? Infinity : at;
      if (!c.more) { end = at; return; }
      end = Infinity;
      c.more.then(nx => { if (nx) play(nx); else { end = at; speakingUntil = at; } }, () => { end = at; speakingUntil = at; });
    };
    shapedOk = true;
    play(clip);
    tick = setInterval(() => {
      const now = ctx.currentTime;
      if (words) for (const heard = now - delay(); i < marks.length && marks[i + 1] <= heard; i += 2) if (gen === talkGen) try { onWord(from + marks[i]); } catch { /* the game's */ }
      if (now >= end) finish(true);
    }, 25);
    stopped.then(() => finish(false));
  });
}
// The part of a line playing now through the built-in voice, for mouths (heard()): its line, where it starts in the
// line's text, its word marks and its sound's mouth track, each in the audio clock's time
let hearing = null;
const HEARD_LEAD = .04;   // a mouth makes a sound's shape a moment before it is heard (and the face eases into it)
/**
 * The mouth of line `gen` now, as the listener hears it: { level (how open, 0..1), hiss (0..1), at (the place in the
 * line's text being said, between word starts), heard (true once its first sound has played), pitch (the voice's, Hz, 0 where
 * it isn't voiced or isn't known: the built-in voice's worker works it out) }, or null where its sound
 * isn't played by the kit (the phone's own voice: onWord is all there is).
 */
function heardOf(gen) {
  const h = hearing, ctx = h?.ctx;
  if (!h || h.gen !== gen || !ctx || !h.segs.length) return null;
  const t = ctx.currentTime - delay() + HEARD_LEAD;
  let level = 0, hiss = 0, seg = null, pitch = 0;
  for (const s of h.segs) if (t >= s.t0 && t < s.t1) { seg = s; break; }
  if (seg) {
    const m = seg.m, raw = (t - seg.t0 - m.lead) / (m.size || 1) + m.cut, f = raw / m.hop, i = Math.floor(f), k = f - i;
    if (i >= 0 && i + 1 < m.open.length) { level = m.open[i] + (m.open[i + 1] - m.open[i]) * k; hiss = m.hiss[i] + (m.hiss[i + 1] - m.hiss[i]) * k; }
    if (m.pitch && m.phop) { const q = Math.floor(raw / m.phop); if (q >= 0 && q < m.pitch.length) pitch = m.pitch[q]; }
  }
  // the place in the words: the word started last, moved on through it towards the next one's start
  const w = h.marks; let j = -1;
  for (let q = 0; q < w.length && w[q + 1] <= t; q += 2) j = q;
  let at = 0;
  if (j >= 0) {
    const segEnd = (h.segs.find(s => w[j + 1] >= s.t0 - .001 && w[j + 1] < s.t1) || h.segs[h.segs.length - 1]).t1;
    const nextAt = j + 2 < w.length ? w[j + 2] : h.len, nextT = j + 2 < w.length ? Math.min(w[j + 3], segEnd) : segEnd;
    at = w[j] + (nextAt - w[j]) * Math.max(0, Math.min(1, (t - w[j + 1]) / Math.max(.02, nextT - w[j + 1])));
  }
  return { level: Math.max(0, level), hiss, at: h.from + at, heard: t >= h.segs[0].t0, pitch };
}
/** One part of a line, said in the phone's voice or a cast one. Resolves true when it was said. */
async function sayPart(p, gen, from, onWord, stopped) {
  if (p.clip) {   // a shaped part: the phone wrote it to sound (begun when the line was), and the kit plays it
    const clip = await Promise.race([p.clip, stopped]); if (gen !== talkGen) return false;
    if (clip) return playClip(clip, p, gen, from, onWord, stopped);
    if (p.skip && OWN) return false;   // the built-in voice couldn't say it in time: unsaid (its words are on screen), not in another voice
  }
  let list = null, pick = null;
  if (p.voice) {
    list = await Promise.race([listVoices(), stopped]); if (gen !== talkGen || !list) return false;
    pick = castVoice(list, wantOf(p.voice, p.lang), { native: !!TTS, bad: badVoices });
  }
  // (the phone speaking for itself can't be a bigger or smaller person: size leans its pitch that way instead)
  const [mp, mr, mv] = moodOf(p), rate = clampN(p.rate * mr, .3, 3, 1), volume = p.volume * mv;
  const lang = [].concat(p.lang).find(langOk) || 'en-GB', pitch = clampN(p.pitch * mp * (pick ? pick.pitch : 1) / p.size, .5, 2, 1);
  const cast = pick && pick.at >= 0 ? list[pick.at] : null;
  // a part that never reports its end (a lost callback) must not hold up the rest of the line
  let timer = null;
  const late = new Promise(res => { timer = setTimeout(res, 4000 + p.text.length * 120 / p.rate, 'late'); });
  try {
    if (TTS) {
      const o = { text: p.said, lang, pitch, rate, volume, category: 'ambient', queueStrategy: 0 };
      const go = opt => Promise.race([TTS.speak(opt).then(() => true, () => false), stopped, late]);
      let ok = await go(cast ? { ...o, voice: pick.at, lang: langOk(cast.lang) ? cast.lang : lang } : o);
      if (ok === false && cast && gen === talkGen) { badVoices.add(cast.voiceURI); ok = await go(o); }   // that voice isn't on this phone after all: its own voice
      return ok === true || ok === 'late';
    }
    const S = globalThis.speechSynthesis, U = globalThis.SpeechSynthesisUtterance;
    if (!S || !U) return false;
    const said = new Promise(res => {
      try {
        const u = new U(p.said); u.lang = lang; u.pitch = pitch; u.rate = rate; u.volume = volume;
        const all = S.getVoices?.() || [];
        const v = cast || all.find(x => x.lang === lang) || all.find(x => x.lang?.startsWith(lang.slice(0, 2)));
        if (v) { u.voice = v; if (cast && v.lang) u.lang = v.lang; }
        u.onend = () => res(true); u.onerror = () => res(false);
        if (typeof onWord === 'function') u.onboundary = e => { if (gen === talkGen && (!e.name || e.name === 'word')) try { onWord(from + p.at(e.charIndex)); } catch { /* the game's */ } };
        S.speak(u);
      } catch { res(false); }
    });
    const ok = await Promise.race([said, stopped, late]);
    return ok === true || ok === 'late';
  } finally { clearTimeout(timer); }
}
// a mood for the device's own voices, where a built-in voice isn't speaking: pitch, pace and loudness moved part of the
// way the built-in voice's acted moods move (the device can't change how the voice itself sounds)
const MOODS = { angry: [1.1, 1.1, 1], happy: [1.1, 1.1, 1], scared: [1.1, 1.07, .95], sad: [.98, .9, .85] };
// and for them, another take of a line (voice-memory.js) is a little higher or lower and quicker or slower; speaking
// up over noise, a little higher, slower and louder: [pitch, rate, volume]
const TAKE_DEV = [[1, 1], [1.04, .97], [.96, 1.03], [1.02, .95]];
const moodOf = p => { const m = MOODS[p.mood] || [1, 1, 1], t = TAKE_DEV[p.take || 0], e = p.effort || 0; return [m[0] * t[0] * (1 + .06 * e), m[1] * t[1] * (1 - .05 * e), m[2] * (1 + .3 * e)]; };
const hashOf = s => { let h = 0x811c9dc5; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193); return h >>> 0; };
// Sounds a person makes: [sigh], [gasp] and [hmm] go before the line (the built-in voice makes them from its own voice's
// sound, voice-pitch.js: the model can't say "hmm", it drops it or spells it), [laugh] is said where it is ("Ha ha ha!",
// which the voice then says high, wide and breathy); and with sounds: true and a mood, now and then by itself (sad: a
// sigh before about a third of lines, scared: a gasp, happy: a little laugh before a third of its exclaimed lines).
const SAID_SOUNDS = { laugh: 'Ha ha ha!' };
function soundsOf(t, mood, auto, h) {
  let pre = null;
  t = t.replace(/\[(sigh|gasp|hmm|laugh)\]\s*/gi, (m, w) => { w = w.toLowerCase(); if (SAID_SOUNDS[w]) return SAID_SOUNDS[w] + ' '; pre = w; return ''; }).replace(/\s+/g, ' ').trim();
  const r = (h >>> 8) % 1000 / 1000;
  if (auto && !pre && !/\b(ha|hmm)\b/i.test(t)) {
    if (mood === 'sad' && r < .33) pre = 'sigh';
    else if (mood === 'scared' && r < .33) pre = 'gasp';
    else if (mood === 'happy' && /!/.test(t) && r < .33) t = `${SAID_SOUNDS.laugh} ${t}`;
  }
  return { t, pre };
}
// Words to stress: *word* (the stars are taken out), and a word in capitals in a line that isn't all capitals ("I said
// NOW"). The built-in voice says them higher, longer and louder (voice-pitch.js); the device's voices can't.
const SHORT_CAPS = new Set(['no', 'go', 'now', 'you', 'me', 'we', 'he', 'she', 'it', 'is', 'not', 'yes', 'run', 'him', 'her', 'all', 'out', 'up', 'mine', 'my', 'do', 'did', 'was', 'are', 'off', 'get', 'stop', 'here', 'this', 'that', 'never', 'ever', 'one']);
function stressOf(t) {
  const words = [];
  t = t.replace(/\*([^*\s][^*]*?)\*/g, (m, w) => { for (const x of w.match(/[\p{L}\p{N}']+/gu) || []) words.push(x.toLowerCase()); return w; }).replace(/\*/g, '');
  const letters = t.replace(/[^A-Za-z]/g, ''), caps = letters.replace(/[^A-Z]/g, '').length;
  if (letters.length && caps / letters.length < .5) {
    for (const w of t.match(/\b[A-Z][A-Z']+\b/g) || []) {
      const l = w.toLowerCase();
      if (SHORT_CAPS.has(l) || (w.length >= 4 && /[AEIOU][^AEIOU']|[^AEIOU'][AEIOU]/.test(w) && !/^(NASA|NATO|ASAP|UNESCO|UNICEF)$/.test(w))) words.push(l);
    }
  }
  return { t, words: [...new Set(words)].slice(0, 8) };
}
// What each character said lately and how (voice-memory.js), so the same line again comes out another way
const banks = new Map();
const bankOf = p => {
  const k = JSON.stringify([p.voice ?? null, [].concat(p.lang)[0]]);
  let b = banks.get(k); if (b) { banks.delete(k); banks.set(k, b); return b; }
  b = deliveries(); banks.set(k, b); if (banks.size > 64) banks.delete(banks.keys().next().value);
  return b;
};
// How loud the game is, everything but the voices (the mixer's meter): quiet under -40 dB, a voice at full effort over -18
const meterBuf = { b: null };
function gameLoudness() {
  const m = mix?.meter; if (!m) return 0;
  const b = meterBuf.b ||= new Float32Array(m.fftSize); m.getFloatTimeDomainData(b);
  let s = 0; for (let i = 0; i < b.length; i++) s += b[i] * b[i];
  return Math.max(0, Math.min(1, (10 * Math.log10(s / b.length + 1e-12) + 40) / 22));
}
/** The parts of a line for say() and prepare(): strings (or { text, pitch, ... }) and pauses in seconds. */
function partsOf(text, { pitch = 1, rate = 1, volume = 1, lang = 'en-GB', voice = null, size = null, fx = null, respell: names = null, lively = null, fresh = false, casual = 0, after = null, mood = null, take = null, effort = null, breaths = null, sounds: noises = false, sing = null } = {}) {
  const parts = []; let room = Array.isArray(text) ? 600 : 300, any = false, heard = null;
  for (const raw of Array.isArray(text) ? text : [text]) {
    if (typeof raw === 'number') { if (raw > 0) parts.push(Math.min(5, raw)); continue; }
    const o = raw && typeof raw === 'object' ? raw : { text: raw };
    const t0 = String(o.text ?? '').replace(/\s+/g, ' ').trim().slice(0, Math.min(300, room)), md = Object.hasOwn(MOODS, o.mood ?? mood ?? '') ? o.mood ?? mood : null;
    const tune = o.sing ?? sing, sn = soundsOf(t0, md, !tune && (o.sounds ?? noises) === true, hashOf(`${t0}|${JSON.stringify(o.voice ?? voice)}`)), st = stressOf(sn.t), t = st.t;
    if (!t) continue;
    const e = o.effort ?? effort ?? (heard ??= gameLoudness());
    room -= t.length; any = true;
    const vol = clampN(o.volume ?? volume, 0, 1, 1), sz = o.size ?? size, f = o.fx ?? fx, lv = o.lively ?? lively;
    // casual: a person chatting, not reading (now and then a "well," an "um," a word said twice), the same each time
    const cs = chatty(t, tune ? 0 : clampN(o.casual ?? casual, 0, 1, 0), hashOf(`${t}|${JSON.stringify(o.voice ?? voice)}`));
    const rs0 = respell(cs.text, o.respell || names ? { ...names, ...o.respell } : null), rs = { text: rs0.text, at: i => cs.at(rs0.at(i)) };
    // (sung: the tune sets its pitch and its time, so no size, pitch or rate)
    const part = { text: t, said: rs.text, at: rs.at, lively: lv == null ? null : clampN(lv, 0, 1, 0), fresh: !!(o.fresh ?? fresh), after: o.after ?? after, mood: md, pitch: tune ? 1 : clampN(o.pitch ?? pitch, .5, 2, 1), rate: tune ? 1 : clampN(o.rate ?? rate, .5, 2, 1), volume: vol * sound.volume, vol, voice: o.voice ?? voice, lang: o.lang ?? lang,
      size: sz == null || tune ? 1 : clampN(sz, .6, 1.6, 1), fx: fxOf(f), shape: OWN || sz != null || (f != null && f !== false),
      effort: Math.round(clampN(e, 0, 1, 0) * 2) / 2, stress: tune ? [] : st.words, pre: tune ? null : sn.pre, breaths: clampN(o.breaths ?? breaths, 0, 1, 1), sing: tune || null };
    // (which take: o.take where the game says, else the way this character hasn't said it lately)
    const tk = o.take ?? take; part.take = tk != null ? Math.max(0, Math.min(3, tk | 0)) : part.fresh ? 0 : bankOf(part).pick(part.said);
    parts.push(part);
  }
  // a line said in parts through one radio stays keyed up between them: its static comes before the first part and after the last only
  for (let i = 0, last = null, gap = 0; i < parts.length; i++) {
    const p = parts[i];
    if (typeof p === 'number') { gap += p; continue; }
    if (last && p.fx && gap <= 1.2 && p.voice === last.voice && p.size === last.size && JSON.stringify(p.fx) === JSON.stringify(last.fx)) { last.join = gap; p.joined = true; }
    last = p; gap = 0;
  }
  return any ? parts : null;
}
/**
 * Writes a line to sound ahead of time with the built-in voice, so a say() of it later (the same words and options)
 * starts at once: a cutscene's next lines while this one plays. Resolves true once it is written, false where it
 * can't be (no built-in voice here, another language, a fresh take). It never stops the line being said now, and lines
 * wanted now are written first.
 */
export function prepare(text, o = {}) {
  if (isolatedClock() || !OWN || shapedOk === false || o.fresh) return Promise.resolve(false);
  const parts = partsOf(text, o); if (!parts) return Promise.resolve(false);
  const never = new Promise(() => {});
  return Promise.all(parts.filter(p => typeof p !== 'number').map(p => ownClip(p, -1, never).then(c => c ? c.all || c : null).catch(() => null)))
    .then(cs => cs.every(Boolean));
}
// Taking turns: an answer (after) to a line still being said waits for it to end, then comes in about a fifth of a
// second later, as people do (sooner after a question, later when sad), and now and then (a short or heated answer)
// a moment before it ends. How long, from the words: the same line answers the same way.
let speakingUntil = 0;
function turnGap(text, o) {
  const t = [].concat(text).filter(x => typeof x !== 'number').map(x => x?.text ?? x).join(' '), h = hashOf(t), r = (h % 1000) / 1000, r2 = (h >>> 10) % 1000 / 1000;
  const short = (t.match(/[\p{L}']+/gu) || []).length <= 3, asked = /\?\W*$/.test(String(o.after?.text ?? o.after ?? ''));
  if ((short || o.mood === 'angry' || o.mood === 'scared') && r2 < .35) return -.08 - .1 * r;
  return Math.max(.06, .2 + .12 * (r - .5) - (asked ? .06 : 0) + (o.mood === 'sad' ? .25 : 0));
}
function turnAt(gap) {
  return new Promise(res => {
    const t0 = performance.now(); let quietAt = null;
    const tick = setInterval(() => {
      const ctx = mix?.ctx, now = ctx ? ctx.currentTime : performance.now() / 1000;
      if (!talkingNow) quietAt ??= now;
      const go = quietAt != null ? now >= quietAt + Math.max(0, gap) - .02 : speakingUntil !== Infinity && now >= speakingUntil + gap;
      if (go || performance.now() - t0 > 8000) { clearInterval(tick); res(); }
    }, 15);
  });
}
// (answers wait in line: each for the one before it to start, then for that line to end; stopTalking() clears the line)
let turnTail = Promise.resolve(), turnsWaiting = 0, turnEpoch = 0;
export function say(text, { onWord = null, ...o } = {}) {
  if (isolatedClock()) return Promise.resolve(false);
  if (o.after && (talkingNow > 0 || turnsWaiting > 0) && o.turned == null) {
    const gap = turnGap(text, o), before = turnTail, epoch = turnEpoch;
    let started = null; turnTail = new Promise(r => { started = r; }); turnsWaiting++;
    if (OWN) prepare(text, o).catch(() => {});   // (written while the other line ends)
    let inner = null;
    const q = before.then(() => epoch === turnEpoch ? turnAt(gap) : null).then(() => {
      turnsWaiting = Math.max(0, turnsWaiting - 1);
      const p = inner = epoch === turnEpoch ? say(text, { onWord, ...o, turned: gap }) : Promise.resolve(false);
      started(); return p;
    });
    q.heard = () => inner?.heard?.() ?? null;
    return q;
  }
  const parts = partsOf(text, o) || [], any = parts.length > 0;
  hushTalk(o.turned != null);   // (taking a turn: the line before rings out, not cut)
  speakingUntil = Infinity;   // (until its last piece is playing: playClip says when it ends)
  for (const p of parts) if (typeof p !== 'number' && !p.fresh) bankOf(p).said(p.said, p.take);
  if (!any || sound.muted || !sound.volume) return Promise.resolve(false);
  const gen = ++talkGen;
  talkingNow++;
  const g = channelNode('music');
  // (the music dips under speech; under singing, it is the band: it stays)
  const sung = parts.some(p => typeof p !== 'number' && p.sing);
  if (g && !sung) { const t = g.context.currentTime; g.gain.cancelScheduledValues(t); g.gain.setTargetAtTime(g.level * .35, t, .05); }
  const done = ok => { if (gen === talkGen) { talkingNow = Math.max(0, talkingNow - 1); cancelTalk = null; if (g) setLevel(g, g.level, .4); } return ok; };
  const stopped = new Promise(res => { cancelTalk = () => res(null); });
  // shaped parts are written to sound one after another from now, so each is ready (or nearly) when its turn comes
  if (shapedOk !== false) { let line = Promise.resolve(); for (const p of parts) if (p.shape) p.clip = line = line.then(() => gen === talkGen ? clipFor(p, gen, stopped) : null).catch(() => null); }
  let cur = null;
  const line = (async () => {
    let ok = false, from = 0;
    for (const p of parts) {
      if (gen !== talkGen) return false;
      cur = p;
      if (typeof p === 'number') { await Promise.race([new Promise(res => setTimeout(res, p * 1000)), stopped]); continue; }
      if (await sayPart(p, gen, from, onWord, stopped)) ok = true;
      from += p.text.length + 1;
    }
    return gen === talkGen ? done(ok) : false;
  })().catch(() => done(false));
  // (a part the kit is still writing: the mouth waits for it, shut; one it couldn't write goes to the phone's voice)
  for (const p of parts) if (p?.clip) p.clip.then(c => { if (!c) p.unclipped = true; }, () => { p.unclipped = true; });
  line.heard = () => heardOf(gen) ?? (gen === talkGen && cur?.clip && !cur.unclipped && hearing?.gen !== gen ? { level: 0, hiss: 0, at: 0, heard: false, pitch: 0 } : null);
  return line;
}
/** Stops speaking straight away (and drops the answers waiting their turn). */
export function stopTalking() { if (isolatedClock()) return; turnEpoch++; turnsWaiting = 0; turnTail = Promise.resolve(); hushTalk(false); }
function hushTalk(ringOut) {
  talkGen++; speakingUntil = 0;
  if (cancelTalk) { cancelTalk(); cancelTalk = null; }
  if (talkingNow) { talkingNow = 0; const g = mix?.buses.get('music'); if (g) setLevel(g, g.level, .3); }
  if (ringOut !== true) { for (const v of live) hush(v); live.clear(); }
  try { if (rendering && RENDER) Promise.resolve(RENDER.cancel()).catch(() => {}); if (OWN) ownCancel(); } catch { /* none */ }
  try { if (TTS) TTS.stop(); else globalThis.speechSynthesis?.cancel(); } catch { /* none */ }
}
/** True while a line is being spoken. */
export const talking = () => !isolatedClock() && talkingNow > 0;
/** Whether lines with a size or fx are being shaped: true once one has played that way, false where the phone can't (and in a browser), null before the first try. */
export const shaped = () => shapedOk;
register('speech', { stop: stopTalking, pause: stopTalking });

// per-frame work, timed while the frame lab is open (prof.js)
timed(Ears.prototype, 'place', 'sound');

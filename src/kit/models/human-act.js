// A person acting what they say, and listening when someone else speaks (gs.models.human: person.act). Close up, while a line is
// said through the person's face (face.say, a gs.cutscene step, a gs.story Talk line), the line is read for how it is meant
// (line-read.js, on the device: its feeling, its stressed words, a question, a doubt, a no or a yes, a hesitation) and the body
// and face play it as it is heard:
//   - the brows lift with the voice as it goes up (its pitch, from the built-in voice) and flick up on the stressed words, or pull
//     down on them in anger; the head beats a small nod on each stressed word, bigger as the voice gets louder;
//   - a question tilts the head and lifts the brows at its end, and holds them a moment for the answer; a doubt shrugs the
//     shoulders; a no shakes the head a little, a yes nods;
//   - the line's feeling comes up on the face while it is said and goes slowly after;
//   - the eyes leave the one spoken to now and then as a phrase starts (up and aside to think, down in sorrow) and come back
//     to them as it ends, as people's do in talk;
// and a person whose eyes are on one who is speaking listens: a small nod now and then on the speaker's stressed words and at the
// ends of phrases, a blink as a phrase ends, the brows up at a question, and a little of the speaker's feeling on their own face.
// The rig steps it with the body (gs.poses Rig.update), so there is nothing to call. person.act.on = false: the face and body as
// they were before (eyes, mouth and the game's own moods only). Kit use: games reach it as person.act.
import { readLine } from '../line-read.js';
import { LIVE_SHAPES } from './human-face.js';

const SH = Object.fromEntries(LIVE_SHAPES.map((s, i) => [s, i]));
const cl = (v, a, b) => (v < a ? a : v > b ? b : v), PI = Math.PI;
// (each line plays the same way every time: its own small random numbers, from its text)
const hash = s => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; };
let ACTS = 0;   // (people given acting so far: each its own numbers, the same from run to run)
const rng = seed => () => { seed = (seed + 0x6d2b79f5) >>> 0; let t = seed; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const env = (t, a, b) => (t <= 0 || t >= 1 ? 0 : t < a ? Math.sin(t / a * PI / 2) ** 2 : t > 1 - b ? Math.sin((1 - t) / b * PI / 2) ** 2 : 1);
const OWNERS = new WeakMap();   // a person, or its head bone: its Act (who is it that the eyes are on)
// the shapes it moves (its own share, added over the face's: face.extra)
const BROW_UP = [SH.browInnerUp, SH.browOuterUpLeft, SH.browOuterUpRight], BROW_DOWN = [SH.browDownLeft, SH.browDownRight];
const LOOK = { outL: SH.eyeLookOutLeft, inL: SH.eyeLookInLeft, outR: SH.eyeLookOutRight, inR: SH.eyeLookInRight, upL: SH.eyeLookUpLeft, upR: SH.eyeLookUpRight, downL: SH.eyeLookDownLeft, downR: SH.eyeLookDownRight };

export class Act {
  /** person: the human(); rig: its Rig (its face is person.face). */
  constructor(person, rig) {
    this.person = person; this.rig = rig;
    /** false: no acting (the face and body as they were before this: the eyes, the mouth and the game's own moods). */
    this.on = true;
    /** How big it all is (1); .5 for a quiet, held-in person, 1.5 for a big one. */
    this.amount = 1;
    /** false: no nods, blinks or feeling while someone else speaks. */
    this.listens = true;
    this.line = null; this.extra = new Float32Array(LIVE_SHAPES.length); this.zero = true;
    // springs and pulses: the head's nod (x), shake (y), tilt (z); the shoulders; the brows; the eyes away
    this.nod = 0; this.nodV = 0; this.shake = null; this.tilt = 0; this.tiltTo = 0; this.shrug = null;
    this.browUp = 0; this.browPulse = 0; this.browDown = 0; this.pitchUp = 0; this.energy = 0;
    this.mood = null; this.moodA = 0; this.moodTo = 0; this.hold = 0;
    this.away = null; this.awayY = 0; this.awayP = 0;
    /** Kit use: counts of the stressed words and phrase ends said so far (a listener answers them), and of the nods given listening. */
    this.beats = 0; this.ends = 0; this.asked = 0; this.nods = 0;
    this.heard = { beats: 0, ends: 0, asked: 0, from: null }; this.r = rng(hash(String(person.userData?.seed ?? person.name ?? 'act') + ':' + (++ACTS)));   // (not its uuid: a random one, so a listener nodded differently each run)
    OWNERS.set(person, this); if (person.bones?.head) OWNERS.set(person.bones.head, this);
    if (person.face) person.face.extra = this.extra;
  }
  /** Kit use (LiveFace.say): a line begins. */
  begin(text, face) {
    const r = readLine(text), rand = rng(hash(r.text));
    this.line = { r, face, L: face.line, si: 0, pi: 0, cue: { doubt: 0, deny: 0, agree: 0 }, asked: false, rand, t: 0, base: 0, voiced: 0 };
    this.moodTo = r.face ? r.amount : 0; if (r.face) { if (this.mood && this.mood !== r.face) this.moodA *= .5; this.mood = r.face; }
    if (r.think) this.avert(.5 + rand() * .5, 'think', rand);
    return this;
  }
  /** True while this person is saying a line. */
  get speaking() { const l = this.line; return !!l && l.face.line === l.L && !!l.L; }
  // the eyes away from the one spoken to for a while: 'think' (up and aside), 'sad' (down), or aside
  avert(secs, kind = 'aside', rand = this.r) {
    const side = rand() < .5 ? -1 : 1;
    this.away = { t: 0, len: secs, y: side * (kind === 'think' ? .32 : .4), p: kind === 'think' ? .3 : kind === 'sad' ? -.35 : (rand() - .5) * .16 };
  }
  // where the line is now (its place in the text), how loud and at what pitch
  where(l) {
    const f = l.face, L = l.L, h = f.heard;
    if (h && h.heard) return { at: h.at, level: Math.min(1, h.level), pitch: h.pitch || 0, live: true };
    if (!L || !L.started && !(L.t > 0)) return null;
    return { at: L.i, level: Math.min(1, f.talk.open * 1.4), pitch: 0, live: false };
  }
  // a beat on a stressed word: a nod and the brows (down in anger)
  beat(w) {
    const k = this.amount * (.55 + .7 * this.energy) * w;
    this.nodV += 1.9 * k;
    if (this.mood === 'angry') this.browDown = Math.max(this.browDown, .55 * k); else this.browPulse = Math.max(this.browPulse, .55 * k);
    this.beats++;
  }
  // one step, over the joints the rig has worked out (out: joint => [x, y, z] added to each one's rest), before the face's own step
  pose(dt, out, near = true) {
    const face = this.rig.face, E = this.extra;
    if (!this.on || !face || !near || dt <= 0) { if (!this.zero) { E.fill(0); this.zero = true; this.line = null; } return this; }
    const l = this.line;
    if (!l && this.zero && !this.away && !this.shake && !this.shrug && this.moodA < .002 && Math.abs(this.nodV) + Math.abs(this.nod) + this.browUp + Math.abs(this.tilt) < 1e-4 && !this.heard.from) {
      // (at rest and nobody speaking to them: nothing to do but see whether that changes)
      const tgt = this.listens ? face.target : null, sp = tgt ? OWNERS.get(tgt) ?? OWNERS.get(tgt.parent) : null;
      if (!sp || sp === this || !sp.speaking) return this;
    }
    this.zero = false;
    // ---- saying a line
    let speaking = false;
    if (l) {
      if (l.face.line !== l.L || !l.L) {   // it has ended (or a new one took its place without begin)
        if (l.asked) this.hold = .8;
        this.line = null; this.moodTo = 0;
      } else {
        speaking = true; l.t += dt;
        const w = this.where(l), r = l.r;
        if (w) {
          const at = w.at;
          this.energy += (w.level - this.energy) * (1 - Math.exp(-dt * 6));
          // the stressed words reached
          while (l.si < r.stress.length && at >= r.stress[l.si].at) this.beat(r.stress[l.si++].w);
          // the ends of phrases: a breath, a blink now and then, the eyes back or away for the next
          while (l.pi < r.phrases.length && at >= r.phrases[l.pi]) {
            l.pi++; this.ends++;
            if (l.rand() < .4) face.blink?.();
            if (l.pi < r.phrases.length && l.rand() < .38) this.avert(.35 + l.rand() * .5, this.mood === 'sad' ? 'sad' : 'aside', l.rand);
          }
          // a doubt, a no, a yes
          for (const k of ['doubt', 'deny', 'agree']) {
            const list = r[k]; if (!list) continue;
            while (l.cue[k] < list.length && at >= list[l.cue[k]]) {
              l.cue[k]++;
              if (k === 'doubt') this.shrug = { t: 0, len: .9, a: (.7 + .3 * l.rand()) * this.amount };
              else if (k === 'deny' && this.mood !== 'smile') this.shake = { t: 0, len: .55, a: .07 * this.amount * (r.mood === 'angry' ? 1.4 : 1) };
              else if (k === 'agree' && !r.deny) this.nodV += 1.1 * this.amount;
            }
          }
          // a question: the head tilts and the brows lift towards its end
          if (r.ask && !l.asked && at >= r.ask[0]) { l.asked = true; this.asked++; this.tiltTo = (l.rand() < .5 ? -1 : 1) * .075 * this.amount; }
          // the pitch: the brows go up with the voice, against where it has been over the line (semitones over its own middle)
          if (w.pitch > 50) {
            const lp = Math.log2(w.pitch);
            if (!l.voiced) l.base = lp; l.voiced += dt; l.base += (lp - l.base) * Math.min(1, dt * (l.voiced < .4 ? 4 : .5));
            const semi = 12 * (lp - l.base);
            this.pitchUp += (cl((semi - .8) / 4.5, 0, 1) * .6 * this.amount - this.pitchUp) * (1 - Math.exp(-dt * 14));
          } else this.pitchUp *= Math.exp(-dt * 5);
        }
      }
    }
    if (!speaking) { this.energy *= Math.exp(-dt * 3); this.pitchUp *= Math.exp(-dt * 5); if (this.hold > 0 && (this.hold -= dt) <= 0) this.tiltTo = 0; else if (this.hold <= 0) this.tiltTo = 0; }
    // ---- listening: the eyes on someone who is speaking
    if (!speaking && this.listens) {
      const tgt = face.target, sp = tgt ? OWNERS.get(tgt) ?? OWNERS.get(tgt.parent) : null, H = this.heard;
      if (sp && sp !== this && sp.speaking) {
        if (H.from !== sp) { H.from = sp; H.beats = sp.beats; H.ends = sp.ends; H.asked = sp.asked; }
        if (sp.beats > H.beats) { H.beats = sp.beats; if (this.r() < .35) { this.nodV += 1.6 * this.amount; this.nods++; } }
        if (sp.ends > H.ends) { H.ends = sp.ends; const u = this.r(); if (u < .5) { this.nodV += 2 * this.amount; this.nods++; } else if (u < .8) face.blink?.(); }
        if (sp.asked > H.asked) { H.asked = sp.asked; this.browPulse = Math.max(this.browPulse, .3 * this.amount); }
        // a little of how the speaker feels (people's faces follow each other's)
        if (sp.mood && sp.moodA > .05) { if (this.mood !== sp.mood) { this.moodA *= .5; this.mood = sp.mood; } this.moodTo = sp.moodA * .3; }
      } else if (H.from) { H.from = null; this.moodTo = 0; }
    }
    // ---- the springs and pulses
    const k = 1 - Math.exp(-dt * 12);
    // the nod: a damped spring the beats kick (down and back)
    const wn = 16; this.nodV += (-wn * wn * this.nod - 2 * .55 * wn * this.nodV) * dt; this.nod += this.nodV * dt;
    this.tilt += (this.tiltTo - this.tilt) * (1 - Math.exp(-dt * 5));
    this.browPulse *= Math.exp(-dt * 5.5); this.browDown *= Math.exp(-dt * 4.5);
    this.browUp += ((this.tiltTo ? .35 * this.amount : 0) + this.browPulse + this.pitchUp - this.browUp) * k;
    this.moodA += (this.moodTo - this.moodA) * (1 - Math.exp(-dt * (this.moodTo > this.moodA ? 3 : .9)));
    let sy = 0, sh = 0;
    if (this.shake) { const s = this.shake; s.t += dt / s.len; sy = s.t >= 1 ? 0 : s.a * Math.sin(s.t * 3 * PI) * env(s.t, .15, .35); if (s.t >= 1) this.shake = null; }
    if (this.shrug) { const s = this.shrug; s.t += dt / s.len; sh = s.t >= 1 ? 0 : s.a * env(s.t, .3, .45); if (s.t >= 1) this.shrug = null; }
    // the eyes away: there quickly (a jump), a moment, back
    let ay = 0, ap = 0;
    if (this.away) { const a = this.away; a.t += dt / a.len; const e = a.t >= 1 ? 0 : env(a.t, .08, .15); ay = a.y * e; ap = a.p * e; if (a.t >= 1) this.away = null; }
    this.awayY += (ay - this.awayY) * (1 - Math.exp(-dt * 25)); this.awayP += (ap - this.awayP) * (1 - Math.exp(-dt * 25));
    // ---- onto the body: the head's nod, shake, tilt and a little after the eyes; the shoulders up in a shrug
    const h = out.head ||= [0, 0, 0];
    h[0] += cl(this.nod, -.15, .15) - .25 * this.awayP; h[1] += sy + .25 * this.awayY; h[2] += this.tilt + sh * .05;
    if (sh) { const cL = out.collarL ||= [0, 0, 0], cR = out.collarR ||= [0, 0, 0]; cL[2] += .1 * sh; cR[2] -= .1 * sh; (out.spine ||= [0, 0, 0])[0] -= .02 * sh; }
    // ---- onto the face (its own share, over the game's): brows, the feeling, the shrug's mouth, the eyes away
    E.fill(0);
    const up = cl(this.browUp, 0, 1); E[BROW_UP[0]] = up; E[BROW_UP[1]] = E[BROW_UP[2]] = up * .8;
    E[BROW_DOWN[0]] = E[BROW_DOWN[1]] = cl(this.browDown, 0, 1);
    if (this.mood && this.moodA > .002) E[SH[this.mood]] = this.moodA * .6 * this.amount;
    if (sh) { E[SH.mouthShrugLower] = .35 * sh; E[SH.browInnerUp] = Math.max(E[SH.browInnerUp], .3 * sh); }
    const yL = this.awayY / .5, pp = this.awayP / .4;   // (face.js: .5 radians of turn a unit of eyeLookOut, .4 of up or down)
    if (yL > 0) { E[LOOK.outL] = yL; E[LOOK.inR] = yL; } else { E[LOOK.inL] = -yL; E[LOOK.outR] = -yL; }
    if (pp > 0) { E[LOOK.upL] = E[LOOK.upR] = pp; } else { E[LOOK.downL] = E[LOOK.downR] = -pp; }
    if (!this.line && !this.away && !this.shake && !this.shrug && this.moodA < .002 && Math.abs(this.nodV) + Math.abs(this.nod) + this.browUp + Math.abs(this.tilt) + Math.abs(this.awayY) + Math.abs(this.awayP) < 1e-4 && !this.heard.from) { E.fill(0); this.zero = true; this.nod = this.nodV = this.browUp = this.tilt = this.awayY = this.awayP = 0; }
    return this;
  }
  /** Back to rest. */
  stop() { this.line = null; this.nod = this.nodV = this.tilt = this.tiltTo = this.browUp = this.browPulse = this.browDown = this.pitchUp = this.moodA = this.moodTo = this.awayY = this.awayP = 0; this.shake = this.shrug = this.away = null; this.mood = null; this.extra.fill(0); return this; }
}

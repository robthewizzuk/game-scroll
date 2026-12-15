// Cutscenes on a timeline: camera moves (smooth paths through points, looking at a target), lines of
// dialogue as subtitles, letterbox bars, timed actions (an explosion at 2.5 s), and skip. Works for
// 3D (positions { x, y, z }) and 2D (Camera2D: { x, y, zoom }). The kit says where the camera is and
// what's on screen each frame; your game puts its camera there and draws the scene.
//
//   const { Cutscene } = gs.cutscene;
//   intro = new Cutscene([
//     { at: 0, cam: [{ x: 0, y: 8, z: 20 }, { x: 6, y: 5, z: 10 }, { x: 4, y: 2, z: 4 }], look: hero, time: 4, ease: 'inOut' },
//     { at: 0, say: 'This is where it all went wrong.', who: 'Mara', time: 3 },
//     { at: 2.5, do: () => blowUp(bridge) },
//     { at: 4, cam: [{ x: 4, y: 2, z: 4 }], look: villain, time: 2 },
//     { at: 4.5, say: 'You should not have come back.', who: 'Kade' },
//     { at: 5, lens: { fstop: 1.8, focus: villain, pull: .8 } },   // a Next Gen lens (v.lens): a focus pull onto Kade
//   ], { bars: .12 });   // light: v (a Next Gen view): the actors lit by key lights while it plays (v.keyLight)
//   update(dt) { if (intro.playing) { intro.update(dt); const s = intro.shot; cam.position.set(s.x, s.y, s.z); cam.lookAt(s.look.x, s.look.y, s.look.z); v.lens = intro.lens; } }
//   down() { if (intro.playing) intro.skip(); }                    // jumps to the end, running every action it passed
//   draw(c) { intro.drawBars(c, W, H); intro.drawLine(c, W, H); } // or draw your own from intro.bars and intro.line
//
// Actors: steps with actor (a gs.models.human or gs.poses person) direct the people in it. walk: { x, z } (at speed,
// 1.3 m/s; they turn to it, walk there and stop), turn: an angle or a point to face, look: a point or thing for the
// eyes (null: free), play: a gesture or move ('bow', 'nod', 'point'...: gs.poses GESTURES), mood + amount (a face
// shape), and say with actor speaks the line in that person's voice (voice, pitch, fx, sayMood: 'angry', 'happy',
// 'scared' or 'sad'; a smile on the same step is said happy) with the mouth moving to it
// (with the built-in voice, every such line is written to sound when the cutscene starts, so each starts on its step).
// The game still updates each rig once a frame, with what the cutscene says it is doing:
//     { at: 0, actor: mara, walk: { x: 1, z: 2 } }, { at: 2.5, actor: mara, play: 'bow' },
//     { at: 3, actor: mara, say: 'You came back.', who: 'Mara', voice: 'woman', look: hero },
//   update(dt) { intro.update(dt); for (const p of people) p.rig.update(dt, intro.motion(p)); }
//
// Two people talking: talk(lines) makes the steps of a conversation. Each line is said to someone (to: eye to eye, the listener's
// eyes on the speaker), waits while it is being said, and has a shot (over the listener's shoulder, a close-up, the two of them),
// cut as a film would keep to one side of them. A gs.models.human acts what it says (person.act: brows with the voice, a nod on
// the stressed words, a shrug at a doubt, a tilted head at a question, eyes away to think) and listens (nods, blinks, a little
// of the speaker's feeling), read from each line on the device:
//     const { Cutscene, talk } = gs.cutscene;
//     scene = new Cutscene(talk([
//       { actor: mara, say: 'You came back. I never thought you would.', voice: 'woman', who: 'Mara' },
//       { actor: kade, say: 'Neither did I. Is the boat still here?', voice: 'man', who: 'Kade' },
//       { actor: mara, say: 'Maybe. Why?', shot: 'close', pause: .4 },
//     ]));
//   update(dt) { scene.update(dt); const s = scene.shot; if (s) { cam.position.set(s.x, s.y, s.z); cam.lookAt(s.look.x, s.look.y, s.look.z); if (s.cut) view.cut(); } ... }
// A step of your own can do the same: { at, actor, say, to: other, shot: 'over', wait: true }.
//
// Reduce motion: camera moves still play (they're the story), but shakes added with { shake } are toned down.

import { prefs } from './prefs.js';
import { prepare } from './sound.js';
import { shotFor, SHOTS } from './shots.js';
import { readLine } from './line-read.js';

const EASE = { linear: t => t, in: t => t * t, out: t => 1 - (1 - t) * (1 - t), inOut: t => (t < .5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2) };
const cr = (p0, p1, p2, p3, t) => { const t2 = t * t, t3 = t2 * t; return .5 * (2 * p1 + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (-p0 + 3 * p1 - 3 * p2 + p3) * t3); };
const KEYS = ['x', 'y', 'z', 'zoom'];
const SAID_AS = { smile: 'happy', angry: 'angry', happy: 'happy', scared: 'scared', sad: 'sad' };
const headOf = p => p?.bones?.head || p?.rig?.parts?.head || p;
const worldOf = o => { if (o.updateWorldMatrix) o.updateWorldMatrix(true, false); const e = o.matrixWorld?.elements; return e ? { x: e[12], y: e[13], z: e[14] } : { x: o.x ?? 0, y: o.y ?? 0, z: o.z ?? 0 }; };
/** A point along a smooth path through points (Catmull-Rom), u 0..1. */
export function along(points, u) {
  if (points.length === 1) return { ...points[0] };
  const n = points.length - 1, f = Math.max(0, Math.min(1, u)) * n, i = Math.min(n - 1, Math.floor(f)), t = f - i;
  const p = k => points[Math.max(0, Math.min(n, k))], out = {}; if (!(f >= 0)) return { ...points[0] };
  for (const key of KEYS) if (points[0][key] != null) out[key] = cr(p(i - 1)[key], p(i)[key], p(i + 1)[key], p(i + 2)[key], t);
  return out;
}

export class Cutscene {
  /**
   * steps: [{ at (seconds), and one of: cam: [points] + time + look + ease; say + who + time; do: fn;
   * shake: strength + time; bars: 0..1 (letterbox height share); lens: a Next Gen view's lens from then on (v.lens:
   * f-stop, focus, pull...; null for none), read as this.lens }]. Options: bars (default letterbox), skippable.
   */
  constructor(steps, { bars = .1, skippable = true, light = null, cues = null } = {}) {
    this.steps = steps.map((s, i) => ({ ...s, at: s.at ?? 0, i, ran: false })).sort((a, b) => a.at - b.at || a.i - b.i);
    this.barsTo = bars; this.skippable = skippable; this.handlers = {};
    // light: a Next Gen view whose key lights (v.keyLight) light the actors while it plays, faded in and out, as a film lights its actors
    this.light = light?.keyLight ? light : null; this.actors = [...new Set(this.steps.map(s => s.actor).filter(a => a?.isObject3D))]; this.lit = null; this.litK = 0;
    this.cues = cues;
    this.length = Math.max(cues?.end || 0, ...this.steps.map(s => s.at + (s.time ?? (s.say ? Math.max(2, s.say.length * .06) : 0))));
    this.reset();
  }
  on(ev, fn) { (this.handlers[ev] ||= []).push(fn); return this; }
  emit(ev, ...a) { for (const f of this.handlers[ev] || []) f(...a); }
  reset() {
    this.paused = this.skipping = false;
    this.cues?.reset({ length: this.length, loop: false });
    this.acting = new Map(); this.waiting = null; this.side = 0; this.t = 0; this.playing = true; this.done = false; this.bars = 0; this.line = null; this.shot = null; this.shakeLeft = 0; this.shakeAmt = 0; for (const s of this.steps) s.ran = false; this.camStep = null; this.lens = null; return this;
  }
  pause() { if (this.playing) this.paused = true; return this; }
  resume() { this.paused = false; return this; }
  get progress() { return this.length ? Math.min(1, this.t / this.length) : 1; }
  update(dt) {
    if (this.paused) return this;
    if (!this.playing) { this.bars = Math.max(0, this.bars - dt * 1.5 * this.barsTo); this.keyLights(dt); return this; }
    if (!this.t && !this.prepared) {   // the lines actors speak, written to sound ahead (the built-in voice), so each starts on its step
      this.prepared = true;
      for (const s of this.steps) if (s.say != null && s.actor?.face?.say) { prepare(s.say, this.sayOpts(s)).catch(() => {}); readLine(s.say); }   // (and read for how it's meant, for the face that acts it)
    }
    const before = this.t;
    this.t += dt;
    // a line that waits (wait: true, as talk() makes them): the scene holds before what comes next while it is still being said,
    // and moves on as soon as it ends (once it was heard), so the next line follows it by its gap however long the voice took
    const W = this.waiting;
    if (W) {
      const f = W.actor.face, talking = !!f?.talking;
      if (talking) { W.spoke = true; if (this.t > W.until) this.t = W.until; }
      else { if (W.spoke && this.t < W.until) this.t = W.until; this.waiting = null; }
    }
    // Speech can hold or move the scene clock. Markers follow that same clock.
    this.cues?.update(this.t - before);
    if (!this.playing || this.paused) return this;
    for (const s of this.steps) {
      if (s.at > this.t) break;
      if (!s.ran) { s.ran = true; this.start(s); }
    }
    if (this.camStep) {
      const s = this.camStep, u = s.time ? Math.min(1, (this.t - s.at) / s.time) : 1, e = (EASE[s.ease] || EASE.inOut)(u);
      const p = along(s.cam, e), look = typeof s.look === 'function' ? s.look(this.t) : s.look;
      this.shot = { ...p, look: look ? { x: look.x, y: look.y, z: look.z ?? 0 } : null, cut: this.cutNow };
    }
    for (const [p, a] of this.acting) this.act(p, a, dt);
    if (this.line && this.t > this.line.until) this.line = null;
    this.shakeLeft = Math.max(0, this.shakeLeft - dt);
    if (this.shot && this.shakeLeft > 0) { const a = this.shakeAmt * prefs.motion * this.shakeLeft; this.shot.x += (Math.random() - .5) * a; this.shot.y += (Math.random() - .5) * a; }
    this.bars += (this.barsTo - this.bars) * Math.min(1, dt * 4);
    this.keyLights(dt);
    this.cutNow = false;   // (shot.cut: true on the frame of a cut only)
    if (this.t >= this.length) this.finish();
    return this;
  }
  // the actors' key lights (light: a view): in over half a second as it starts, out as it ends
  keyLights(dt) {
    if (!this.light || !this.actors.length) return;
    this.litK = Math.max(0, Math.min(1, this.litK + (this.playing ? 1 : -1) * dt * 2));
    if (this.litK > 0 && !this.lit) this.lit = this.light.keyLight(this.actors, { amount: 0 });
    if (this.lit) { this.lit.amount = this.litK; if (this.litK <= 0) { this.lit.stop(); this.lit = null; } }
  }
  start(s) {
    if (s.actor) this.direct(s);
    if (s.cam) this.camStep = s;
    if (s.shot) this.frame(s);
    if (s.wait && s.say != null && s.actor?.face?.say) {
      const next = this.steps.find(q => q.at > s.at + 1e-6), gap = s.gap ?? .35;
      this.waiting = { actor: s.actor, spoke: false, until: next ? Math.max(s.at, next.at - gap) : Math.max(s.at, this.length - 1e-3) };   // (the last: the scene ends once it has been said)
    }
    if (s.say != null && s.actor?.face?.say) s.actor.face.say(s.say, this.sayOpts(s));
    if (s.say != null) { this.line = { text: s.say, who: s.who ?? null, until: s.at + (s.time ?? Math.max(2, s.say.length * .06)) }; this.emit('say', this.line); }
    if (s.do) s.do(this);
    if (s.shake) { this.shakeAmt = s.shake; this.shakeLeft = s.time ?? .5; }
    if (s.bars != null) this.barsTo = s.bars;
    if (s.lens !== undefined) this.lens = s.lens;
  }
  sayOpts(s) {
    // the voice's mood: sayMood, or the step's own face mood where it is one (a smile is said happy)
    const o = { voice: s.voice ?? null, pitch: s.pitch ?? 1, rate: s.rate ?? 1, fx: s.fx ?? null, size: s.size ?? null, mood: s.sayMood ?? SAID_AS[s.mood] ?? null };
    // the line before, when another actor said it: this one answers it (sound.js say() after: the two voices drift together)
    const i = this.steps.indexOf(s);
    for (let j = i - 1; j >= 0; j--) {
      const p = this.steps[j]; if (p.say == null || !p.actor?.face?.say) continue;
      if (p.actor !== s.actor) o.after = { text: p.say, voice: p.voice ?? null, pitch: p.pitch ?? 1, rate: p.rate ?? 1 };
      break;
    }
    return o;
  }
  // an actor's step: what it is told to do from now on
  direct(s) {
    const p = s.actor, a = this.acting.get(p) || { speed: 0, to: null, face: null };
    this.acting.set(p, a);
    if (s.walk) { a.to = { x: s.walk.x, z: s.walk.z ?? s.walk.y }; a.pace = s.speed ?? 1.3; }
    if (s.turn != null) a.face = typeof s.turn === 'number' ? s.turn : Math.atan2((s.turn.x ?? 0) - p.position.x, (s.turn.z ?? s.turn.y ?? 0) - p.position.z);
    if (s.look !== undefined && p.face?.look) p.face.look(s.look);
    else if (s.to && p.face?.look) p.face.look(headOf(s.to));   // a line said to someone: eye to eye, each on the other's face
    if (s.to && s.say != null && s.to.face?.look) s.to.face.look(headOf(p));
    if (s.play) p.rig?.play(s.play, { again: true });
    if (s.mood && p.face?.set) { if (a.mood && a.mood !== s.mood) p.face.set(a.mood, 0); p.face.set(s.mood, s.amount ?? 1); a.mood = s.mood; }
  }
  // walking to a point, turning to a heading
  act(p, a, dt) {
    const turnTo = (want, rate) => { let d = want - p.rotation.y; d = Math.atan2(Math.sin(d), Math.cos(d)); p.rotation.y += Math.sign(d) * Math.min(Math.abs(d), rate * dt); };
    if (a.to) {
      const dx = a.to.x - p.position.x, dz = a.to.z - p.position.z, d = Math.hypot(dx, dz);
      if (d < .03) { a.to = null; a.speed = 0; p.rig?.play?.('idle'); }
      else {
        a.speed = Math.min(a.pace, d * 2.5 + .3); const step = Math.min(d, a.speed * dt);
        p.position.x += dx / d * step; p.position.z += dz / d * step; turnTo(Math.atan2(dx, dz), 5);
        p.rig?.blend?.({ idle: 0, walk: 1.3, jog: 3.3, run: 5.6 }, a.speed);
      }
    } else if (a.face != null) { turnTo(a.face, 3); }
  }
  // a step's shot (shot: 'over' | 'close' | 'two' | 'wide', of its actor speaking to `to`): the camera put there now, as a cut
  frame(s) {
    if (!SHOTS.includes(s.shot)) throw new Error(`Cutscene: shot '${s.shot}': try ${SHOTS.join(', ')}`);
    if (s.shot === 'none' || !s.actor) return;
    const S = worldOf(headOf(s.actor)), L = s.to ? worldOf(headOf(s.to)) : null;
    if (!this.side) { this.side = s.side ?? 1; this.first = s.actor; }
    const { look, ...at } = shotFor(s.shot, S, L, this.side, s.actor === this.first);
    this.camStep = { at: s.at, cam: [at], look, time: 0 }; this.shot = { ...at, look, cut: true }; this.cutNow = true; this.emit('cut', s.shot);
  }
  /** What an actor is doing, for its rig: person.rig.update(dt, cut.motion(person)) ({ speed } while it walks). */
  motion(p) { const a = this.acting?.get(p); return a && a.speed ? { speed: a.speed } : {}; }
  /** Jumps to the end: every action not yet run runs now, in order (actors arrive where they were going). */
  skip() {
    if (!this.skippable || !this.playing || this.skipping) return this;
    this.skipping = true;
    this.cues?.skip();
    for (const s of this.steps) if (!s.ran) { s.ran = true; if (s.actor) this.direct(s); if (s.do) s.do(this); }
    for (const [p, a] of this.acting) { if (a.to) { p.position.x = a.to.x; p.position.z = a.to.z; a.to = null; a.speed = 0; p.rig?.play?.('idle'); } if (a.face != null) p.rotation.y = a.face; } this.t = this.length; this.line = null; this.emit('skip'); this.finish(); return this; }
  finish() {
    if (this.done) return; this.done = true; this.playing = this.paused = this.skipping = false; this.line = null;
    this.cues?.stop();
    if (this.camStep) { const s = this.camStep; this.shot = { ...s.cam[s.cam.length - 1], look: this.shot?.look ?? null }; }
    this.emit('end');
  }
  /** Black bars top and bottom (from this.bars). */
  drawBars(c, w, h, colour = '#000') { if (this.bars < .002) return; const b = h * this.bars / 2; c.fillStyle = colour; c.fillRect(0, 0, w, b); c.fillRect(0, h - b, w, b); }
  /** The current line as a subtitle in the bottom bar. */
  drawLine(c, w, h, { font = 'Rubik, sans-serif', size = Math.round(Math.min(w, h) * .045), colour = '#fff', whoColour = '#ffd25a' } = {}) {
    if (!this.line) return;
    c.save(); c.textAlign = 'center'; c.textBaseline = 'middle'; c.font = `600 ${size}px ${font}`;
    const y = h - Math.max(h * this.barsTo / 4, size * 1.6), text = (this.line.who ? this.line.who + ': ' : '') + this.line.text;
    const words = text.split(' '), lines = [''], max = w * .9;
    for (const wd of words) { const t = lines[lines.length - 1] ? lines[lines.length - 1] + ' ' + wd : wd; if (c.measureText(t).width > max) lines.push(wd); else lines[lines.length - 1] = t; }
    lines.forEach((l, i) => {
      const ly = y - (lines.length - 1 - i) * size * 1.25;
      c.fillStyle = 'rgba(0,0,0,.6)'; c.fillText(l, w / 2 + 1, ly + 1); c.fillStyle = colour;
      if (i === 0 && this.line.who) { const who = this.line.who + ':', full = c.measureText(l).width, ww = c.measureText(who + ' ').width; c.textAlign = 'left'; const x0 = w / 2 - full / 2; c.fillStyle = whoColour; c.fillText(who, x0, ly); c.fillStyle = colour; c.fillText(l.slice(who.length + 1), x0 + ww, ly); c.textAlign = 'center'; }
      else c.fillText(l, w / 2, ly);
    });
    c.restore();
  }
}

/**
 * Two (or more) people talking, as cutscene steps: each line said by its actor to the one it is said to (to; else the last one who
 * spoke to them, or the other of the two), eye to eye, the listener answering with nods (gs.models.human's person.act), each line
 * waiting while it is being said and the next following it by gap seconds, and a shot for each (over the listener's shoulder by
 * default, the first line 'two'; a line's own shot: 'over' | 'close' | 'two' | 'wide' | 'none'; shots: false for none), keeping to
 * one side of the line between them. Each line: { actor, say, to?, shot?, pause? (seconds before it), and any step option: voice,
 * pitch, mood, play, who... }. Steps of your own can go round it: new Cutscene([...talk(lines, { at: 2 }), { at: 0, do: ... }]).
 *   const scene = new Cutscene(talk([
 *     { actor: mara, say: 'You came back.', voice: 'woman', who: 'Mara' },
 *     { actor: hero, say: 'I said I would.', voice: 'man', who: 'Kade', shot: 'close' },
 *   ]), { bars: .12 });
 */
export function talk(lines, { at = 0, gap = .35, shots = true, side = 1 } = {}) {
  const out = [], people = [...new Set(lines.map(l => l.actor))];
  let t = at, last = null;
  lines.forEach((l, i) => {
    const { pause = 0, shot, to: told, ...rest } = l, to = told ?? (last && last !== l.actor ? last : people.find(p => p !== l.actor) ?? null);
    t += pause;
    const time = Math.max(1.4, String(l.say ?? '').length * .065);
    out.push({ ...rest, at: t, to, wait: l.say != null, gap, time: rest.time ?? time, ...(shots && shot !== 'none' ? { shot: shot ?? (i === 0 ? 'two' : 'over'), side } : {}) });
    t += (rest.time ?? time) + gap; last = l.actor;
  });
  return out;
}

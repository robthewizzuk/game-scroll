// One simulation clock for optional presentation markers. Code which awards points, spends a turn
// or saves progress stays with the game rules. Replaying a presentation cannot repeat those actions.
import { prefs } from './prefs.js';
import { own } from './cleanup.js';

const time = (t, name) => {
  if (!Number.isFinite(t) || t < 0) throw new RangeError('A cue needs a finite ' + name + ' in seconds, at least zero');
  return t;
};

export class Cues {
  constructor(markers = [], { length, loop = false } = {}) {
    this._events = [];
    this._open = new Set();
    this._listeners = new Map();
    this._generation = 0;
    this.end = 0;
    for (const source of markers) {
      const cue = Object.freeze({ ...source });
      if (!cue.id || typeof cue.id !== 'string') throw new TypeError('A cue needs an id');
      const at = time(cue.at, 'start');
      this._events.push({ at, cue, start: true });
      if (cue.until != null) {
        if (time(cue.until, 'end') <= at) throw new RangeError('A cue must end after it starts');
        this._events.push({ at: cue.until, cue, start: false });
      }
      this.end = Math.max(this.end, cue.until ?? at);
    }
    // At a shared boundary, close the previous range first. Equal starts keep declaration order.
    this._events.sort((a, b) => a.at - b.at || Number(a.start) - Number(b.start));
    this.reset({ length: length ?? this.end, loop });
    own(this);
  }
  /** fn(marker, phase, track). A range ends naturally or receives cancel when interrupted. */
  on(id, fn) {
    if (!this._listeners.has(id)) this._listeners.set(id, new Set());
    this._listeners.get(id).add(fn);
    return this;
  }
  off(id, fn) { this._listeners.get(id)?.delete(fn); return this; }
  _emit(cue, phase) {
    const generation = this._generation;
    const listeners = this._listeners.get(cue.id), all = this._listeners.get('*');
    if (listeners) for (const fn of listeners) {
      fn(cue, phase, this);
      if (generation !== this._generation) return;
    }
    if (all && listeners !== all) for (const fn of all) {
      fn(cue, phase, this);
      if (generation !== this._generation) return;
    }
  }
  _interrupt() {
    this._generation++;
    if (!this._open.size) return;
    const open = [...this._open];
    this._open.clear();
    for (const cue of open) this._emit(cue, 'cancel');
  }
  reset({ length = this.length, loop = this.loop, from = 0 } = {}) {
    time(length, 'length');
    if (loop && length <= 0) throw new RangeError('A looping track needs a positive length');
    this._interrupt();
    this.loop = loop;
    this.length = length;
    this.time = this.cycle = this._next = 0;
    this.done = this.paused = false;
    if (from) this.seek(from);
    return this;
  }
  pause() { this.paused = true; return this; }
  resume() { this.paused = false; return this; }
  /** Locate the play head silently. Never play missed sounds or acquire a mix preset on seek. */
  seek(to) {
    time(to, 'position');
    this._interrupt();
    this.cycle = this.loop ? Math.floor(to / this.length) : 0;
    this.time = this.loop ? to % this.length : Math.min(to, this.length);
    this.done = !this.loop && to >= this.length;
    this._next = 0;
    while (this._events[this._next]?.at <= this.time) this._next++;
    return this;
  }
  stop() {
    if (!this.done) { this.done = true; this._interrupt(); }
    return this;
  }
  /** Skip only the remainder of this pass. Most presentation cues can simply be left out. */
  skip() {
    if (this.done) return this;
    this.stop();
    const generation = this._generation;
    this.time = this.length;
    for (; this._next < this._events.length; this._next++) {
      const { start, cue, at } = this._events[this._next];
      if (at > this.length) break;
      if (start && cue.skip && !(cue.motion && prefs.reduceMotion)) this._emit(cue, 'skip');
      if (generation !== this._generation) break;
    }
    return this;
  }
  _advance(to) {
    const generation = this._generation;
    while (this._events[this._next]?.at <= to) {
      const { cue, start, at } = this._events[this._next++];
      this.time = at;
      if (start) {
        if (cue.motion && prefs.reduceMotion) continue;
        if (cue.until != null) this._open.add(cue);
        this._emit(cue, 'start');
      } else if (this._open.delete(cue)) this._emit(cue, 'end');
      if (this.paused || generation !== this._generation) return false;
    }
    this.time = to;
    return true;
  }
  /** Advance once per simulation update. A zero step leaves even a marker at time zero pending. */
  update(dt) {
    if (this.done || this.paused || !(dt > 0) || !Number.isFinite(dt)) return this;
    // An accidental microscopic period or a suspended tab can span thousands of cycles.
    // Treat that as a seek so old sounds cannot stall the next interactive frame.
    if (this.loop && dt / this.length > 1024) return this.seek(this.cycle * this.length + this.time + dt);
    let left = dt;
    do {
      const sum = this.time + left;
      const to = this.length - sum <= this.length * 1e-12 ? this.length : sum;
      const step = to - this.time;
      if (!this._advance(to) || to < this.length) break;
      if (!this.loop) return this.stop();
      // A shortened owner clip can finish before a marker's declared end.
      this._interrupt();
      if (this.paused || this.done) break;
      this.cycle++;
      this._next = this.time = 0;
      const rest = left - step;
      left = Math.max(0, rest);
      if (!left) this._advance(0);
    } while (left > 0);
    return this;
  }
  /** Ranges can be inspected after a silent seek. The most recent active caption wins. */
  _range(id) {
    if (!this.done) for (let i = this._next - 1; i >= 0; i--) {
      const { cue, start } = this._events[i];
      if (start && cue.until > this.time && (id == null ? cue.caption : cue.id === id) &&
          !(cue.motion && prefs.reduceMotion)) return cue;
    }
    return null;
  }
  active(id) { return !!this._range(id); }
  get caption() { return this._range(null)?.caption || ''; }
  free() { this.stop(); this._listeners.clear(); }
}

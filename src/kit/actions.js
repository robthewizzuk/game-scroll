// Named input for one game. Sample once per update so quick taps survive between ticks and
// a fixed-tick game sees a press only on the first tick, even on a slow display.
import { trackControl } from './control-owner.js';

const PRESS = 1, RELEASE = 2, CANCEL = 4;
const keyName = k => k.length === 1 ? k.toLowerCase() : k;
const unit = n => Number.isFinite(n) ? Math.max(-1, Math.min(1, n)) : 0;
const frame = () => ({ held: false, pressed: false, released: false, cancelled: false, seconds: 0, x: 0, y: 0 });
const idle = Object.freeze(frame());
const source = () => ({ held: false, blocked: false, x: 0, y: 0 });
const list = value => Array.isArray(value) ? value : [value];

function keyboard(keys) {
  const out = [];
  const add = (names, x, y) => { if (names) out.push({ names: list(names).map(keyName), x, y }); };
  if (keys && !Array.isArray(keys) && typeof keys === 'object') {
    add(keys.left, -1, 0); add(keys.right, 1, 0); add(keys.up, 0, -1); add(keys.down, 0, 1);
  } else add(keys, 0, 0);
  return out;
}
function readSource(s, x, y, button = false) {
  s.x = unit(x); s.y = unit(y);
  const on = button || s.x !== 0 || s.y !== 0;
  if (!on) s.blocked = false;   // a held trigger must return to neutral after a pause
  s.held = on && !s.blocked;
}
function combine(s, input) {
  if (!input.held) return;
  if (Math.abs(input.x) > Math.abs(s.x)) s.x = input.x;
  if (Math.abs(input.y) > Math.abs(s.y)) s.y = input.y;
}
function sync(a, cancel = false) {
  const s = a.state, held = a.id != null || a.key.held || a.pad.held || a.motion.held;
  if (held && !s.held) { a.events = (a.events & ~CANCEL) | PRESS; s.seconds = 0; }
  if (!held && s.held) {
    if (cancel) {
      a.events = CANCEL;
      s.pressed = s.released = false; s.cancelled = true; s.seconds = 0;
    } else a.events |= RELEASE;
  }
  s.held = held;
  s.x = a.tx; s.y = a.ty;
  combine(s, a.key); combine(s, a.pad); combine(s, a.motion);
}

export class ActionMap {
  constructor(bindings = {}, { context = 'game', onReset } = {}) {
    this._context = context;
    this._onReset = onReset;
    this._actions = new Map();
    this._pointers = new Map();
    this._keys = new Set();
    this._blockedKeys = new Set();
    for (const [name, binding] of Object.entries(bindings)) this.bind(name, binding);
    trackControl(this);
  }
  get context() { return this._context; }
  setContext(context) {
    if (context !== this._context) { this._remap(); this._context = context; }
  }
  _remap() {
    // An OS key repeat cannot confirm a menu opened by the same held key.
    // A full host cancellation clears this guard because key-up may never arrive.
    const held = new Set([...this._blockedKeys, ...this._keys]);
    this.reset();
    this._blockedKeys = held;
  }
  /** Replace a binding. Changing the mapping interrupts held inputs without a release. */
  bind(name, binding = {}) {
    const replacing = this._actions.has(name);
    if (replacing) this._remap();
    this._actions.set(name, {
      binding, contexts: list(binding.context ?? 'game'), keys: keyboard(binding.keys),
      key: source(), pad: source(), motion: source(), id: null, tx: 0, ty: 0, events: 0, state: frame(),
    });
    const a = this._actions.get(name);
    if (replacing) a.pad.blocked = a.motion.blocked = true;
    return this;
  }
  _active(a) { return a.contexts.includes(this._context) || a.contexts.includes('*'); }
  // The host already forwards the D-pad as arrows. Reading the physical
  // stick directly must not also turn that stick into keyboard commands.
  _usesLeftStick() {
    for (const a of this._actions.values()) if (a.binding.pad === 'leftStick' && this._active(a)) return true;
    return false;
  }
  read(name) { return this._actions.get(name)?.state ?? idle; }
  held(name) { return this.read(name).held; }
  pressed(name) { return this.read(name).pressed; }
  released(name) { return this.read(name).released; }
  cancelled(name) { return this.read(name).cancelled; }
  key(key, down) {
    const k = keyName(key);
    if (this._blockedKeys.has(k)) {
      if (!down) this._blockedKeys.delete(k);
      return false;
    }
    if (down) this._keys.add(k); else this._keys.delete(k);
    let used = false;
    for (const a of this._actions.values()) {
      if (!this._active(a) || !a.keys.some(b => b.names.includes(k))) continue;
      used = true;
      let x = 0, y = 0, held = false;
      for (const b of a.keys) if (b.names.some(n => this._keys.has(n))) { x += b.x; y += b.y; held = true; }
      readSource(a.key, x, y, held);
      sync(a);
    }
    return used;
  }
  /** Claim an arbitrary game-defined hit area. Coordinates stay in the original event. */
  claim(name, id = 0) {
    const a = this._actions.get(name);
    if (!a || !this._active(a) || a.id != null || this._pointers.has(id)) return false;
    a.id = id; this._pointers.set(id, a); sync(a);
    return true;
  }
  /** Supply the logical -1..1 value of a custom drag, independently of its screen position. */
  setAxis(id, x, y) {
    const a = this._pointers.get(id);
    if (!a) return false;
    a.tx = unit(x); a.ty = unit(y); sync(a);
    return true;
  }
  down(x, y, id = 0) {
    if (this._pointers.has(id)) return false;
    for (const [name, a] of this._actions) {
      if (a.id == null && this._active(a) && a.binding.touch?.down(x, y, id)) return this.claim(name, id);
    }
    return false;
  }
  move(x, y, pressed, id = 0) {
    const a = this._pointers.get(id);
    if (!a) return false;
    a.binding.touch?.move(x, y, pressed, id);
    return true;
  }
  up(x, y, id = 0) {
    const a = this._pointers.get(id);
    if (!a) return false;
    this._pointers.delete(id);
    a.id = null; a.tx = a.ty = 0; sync(a);
    a.binding.touch?.up(x, y, id);
    return true;
  }
  cancel(id) {
    const all = id == null;
    if (all) { this._keys.clear(); this._blockedKeys.clear(); this._pointers.clear(); }
    else this._pointers.delete(id);
    for (const a of this._actions.values()) {
      if (!all && id !== a.id) continue;
      a.binding.touch?.cancel(id);
      if (all) {
        a.key.held = a.pad.held = a.motion.held = false;
        a.pad.blocked = a.motion.blocked = true;
        a.events &= CANCEL;
        a.state.pressed = a.state.released = false;
      }
      a.id = null; a.tx = a.ty = 0; sync(a, true);
    }
  }
  reset() {
    this.cancel();
    for (const a of this._actions.values()) { a.events = 0; Object.assign(a.state, idle); }
    // A custom claim may also have a game-side draft, such as a charged drag.
    // Drop it before a late move or up can reach the replacement binding.
    this._onReset?.();
  }
  /** Feed a gs.pad.pad() reading and optional game-chosen motion signals. No device access here. */
  update(dt, pad = null, motion = null) {
    for (const a of this._actions.values()) {
      if (!this._active(a)) continue;
      const { touch, pad: button, motion: move } = a.binding, s = a.state;
      const lost = (a.pad.held && !pad) || (a.motion.held && !motion);
      if (button === 'leftStick') readSource(a.pad, pad?.x, pad?.y);
      else if (button === 'rightStick') readSource(a.pad, pad?.rx, pad?.ry);
      else if (button === 'lt' || button === 'rt') readSource(a.pad, pad?.[button], 0);
      else if (button) readSource(a.pad, 0, 0, !!pad?.held(button));
      if (move) {
        const signal = motion?.[move];
        readSource(a.motion, typeof signal === 'number' ? signal : signal?.x, signal?.y, signal === true);
      }
      if (a.id != null && touch && 'mag' in touch) { a.tx = unit(touch.x); a.ty = unit(touch.y); }
      sync(a, lost);
      s.pressed = !!(a.events & PRESS); s.released = !!(a.events & RELEASE); s.cancelled = !!(a.events & CANCEL);
      s.seconds = s.held ? s.seconds + Math.max(0, dt) : s.released ? s.seconds : 0;
      a.events = 0;
    }
  }
  /** Detached action state, with no device identifiers, keys, raw positions or sensor samples. */
  snapshot() {
    const actions = {};
    for (const [name, a] of this._actions) if (this._active(a)) Object.defineProperty(actions, name, { value: { ...a.state }, enumerable: true });
    return { context: this._context, actions };
  }
}

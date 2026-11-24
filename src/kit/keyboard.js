// An on-screen keyboard for typing in a game (a name, a word, a prompt for gs.models.generate), in game units, with
// no look of its own unless you want one: it lays the keys out in the box you give, says which key a finger is on
// (the nearest one in its row when a fat finger lands between keys), types on release, repeats backspace while held,
// shifts once (twice: caps lock), has a page of numbers and marks, takes a real keyboard's keys too, and can show up to
// three suggestions over the keys (you say what they are: suggest(text) => words).
//
//   const { Keyboard } = gs.ui;
//   reset() { kb = new Keyboard({ x: 0, y: H - 190, w: W, h: 190, enter: 'Make', suggest: t => names(t) }); }
//   update(dt) { kb.update(dt); const said = kb.next(); if (said) make(said); }
//   draw(c) { kb.draw(c, { key: '#3a3f4a', text: '#fff' });   // or your own look: kb.each(k => ...) }
//   down(x, y, id) { kb.down(x, y, id); } move(x, y, p, id) { kb.move(x, y, id); } up(x, y, id) { kb.up(x, y, id); } key(k, d) { kb.key(k, d); }

const LETTERS = [
  [...'qwertyuiop'].map(c => [c, 1]),
  [...'asdfghjkl'].map(c => [c, 1]),
  [['shift', 1.5], ...[...'zxcvbnm'].map(c => [c, 1]), ['back', 1.5]],
  [['page', 1.5], ['space', 6], ['enter', 2.5]],
];
const NUMBERS = [
  [...'1234567890'].map(c => [c, 1]),
  [...'-/:;()&@"'].map(c => [c, 1]),
  [['shift', 1.5], ...[...".,?!'#"].map(c => [c, 7 / 6]), ['back', 1.5]],
  [['page', 1.5], ['space', 6], ['enter', 2.5]],
];
const REPEAT_AFTER = .45, REPEAT_EVERY = .07, LOCK_WITHIN = .35;

export class Keyboard {
  /**
   * x, y, w, h: its box in game units; text: what is typed already; max: the most letters (80); enter: the enter key's
   * label ('Go'); suggest: text => up to three words to offer over the keys (a strip a sixth of its height); onEnter:
   * called with the text when enter is pressed (or read next()); gap: between keys, a share of a key's width (.12).
   */
  constructor({ x = 0, y = 0, w = 360, h = 220, text = '', max = 80, enter = 'Go', suggest = null, onEnter = null, gap = .12 } = {}) {
    Object.assign(this, { text: String(text).slice(0, max), max, enter, suggest, onEnter, gap });
    this.page = 'letters'; this.shift = 0;   // (0 off, 1 the next letter, 2 caps lock)
    this.keys = []; this.pressed = null; this.suggestions = []; this.entered = []; this.changed = false;
    this.t = 0; this.held = null; this.heldFor = 0; this.repeatIn = 0; this.lastShift = -1; this.touch = null;
    this.layout(x, y, w, h);
  }
  /** Its height for a width, with keys a little taller than wide (and the strip, with suggest). */
  static height(w, suggest = false) { return Math.round(w / 10 * 1.35 * 4 + (suggest ? w / 10 * 1.35 * .8 : 0)); }

  /** Lays the keys out again in a new box (a turned phone, a folded one). */
  layout(x = this.x, y = this.y, w = this.w, h = this.h) {
    Object.assign(this, { x, y, w, h });
    const rows = this.page === 'letters' ? LETTERS : NUMBERS, strip = this.suggest ? h / 6 : 0, rh = (h - strip) / 4, unit = w / 10, g = unit * this.gap;
    this.keys = [];
    if (strip) for (let i = 0; i < 3; i++) this.keys.push({ id: 's' + i, kind: 'suggest', label: this.suggestions[i] || '', x: x + i * w / 3 + g / 2, y: y + g / 2, w: w / 3 - g, h: strip - g, row: -1 });
    rows.forEach((row, r) => {
      const span = row.reduce((s, [, k]) => s + k, 0);
      let at = x + (10 - span) * unit / 2;
      for (const [id, k] of row) {
        const kind = id.length === 1 ? 'char' : id;
        this.keys.push({ id, kind, label: this.labelOf(id), x: at + g / 2, y: y + strip + r * rh + g / 2, w: k * unit - g, h: rh - g, row: r });
        at += k * unit;
      }
    });
    return this;
  }
  labelOf(id) {
    if (id === 'space') return 'space';
    if (id === 'enter') return this.enter;
    if (id === 'back') return '⌫';
    if (id === 'shift') return this.page === 'letters' ? '⇧' : '';
    if (id === 'page') return this.page === 'letters' ? '123' : 'ABC';
    return this.shift && this.page === 'letters' ? id.toUpperCase() : id;
  }
  relabel() { for (const k of this.keys) k.label = k.kind === 'suggest' ? this.suggestions[+k.id[1]] || '' : this.labelOf(k.id); }

  /** The key at (x, y): the one under it, else the nearest in the row it is on; null outside the keyboard. */
  hit(x, y) {
    if (x < this.x || x > this.x + this.w || y < this.y || y > this.y + this.h) return null;
    let best = null, bd = Infinity;
    for (const k of this.keys) {
      if (k.kind === 'suggest' && !k.label) continue;
      const dx = Math.max(k.x - x, 0, x - k.x - k.w), dy = Math.max(k.y - y, 0, y - k.y - k.h), d = dx * dx + dy * dy * 4;   // (a row's band counts more than its sides)
      if (d < bd) { bd = d; best = k; }
    }
    return best;
  }
  down(x, y, id = 0) {
    const k = this.hit(x, y); if (!k) return false;
    this.touch = id; this.pressed = k;
    if (k.kind === 'back') { this.press(k); this.held = k; this.heldFor = 0; this.repeatIn = REPEAT_AFTER; }
    return true;
  }
  move(x, y, id = 0) { if (this.touch !== id || !this.pressed) return false; const k = this.hit(x, y); if (k && this.held !== this.pressed) this.pressed = k; return true; }
  up(x, y, id = 0) {
    if (this.touch !== id || !this.pressed) return false;
    const k = this.held ? null : this.hit(x, y) || this.pressed;
    this.pressed = null; this.held = null; this.touch = null;
    if (k) this.press(k);
    return true;
  }
  /** A real keyboard's key (the app passes them to your game's key(k, isDown)): letters, Backspace, Enter, space. */
  key(k, isDown = true) {
    if (!isDown) return false;
    if (k === 'Backspace') return this.press({ kind: 'back' }), true;
    if (k === 'Enter') return this.press({ kind: 'enter' }), true;
    if (k === ' ' || k === 'Space' || k === 'Spacebar') return this.press({ kind: 'space' }), true;
    if (typeof k === 'string' && k.length === 1 && k >= ' ') { this.type(k); return true; }
    return false;
  }
  /** Each frame: backspace repeats while held. */
  update(dt) {
    this.t += dt; this.changed = false;
    if (this.held) { this.heldFor += dt; this.repeatIn -= dt; while (this.repeatIn <= 0) { this.press(this.held); this.repeatIn += REPEAT_EVERY; } }
    return this;
  }
  press(k) {
    switch (k.kind) {
      case 'char': this.type(this.shift && this.page === 'letters' ? k.id.toUpperCase() : k.id); if (this.shift === 1) { this.shift = 0; this.relabel(); } break;
      case 'space': if (this.text && !this.text.endsWith(' ')) this.type(' '); break;
      case 'back': if (this.text) this.set(this.text.slice(0, -1)); break;
      case 'shift': if (this.page !== 'letters') break; this.shift = this.shift === 0 ? 1 : this.shift === 1 && this.t - this.lastShift < LOCK_WITHIN ? 2 : 0; this.lastShift = this.t; this.relabel(); break;   // (twice quickly: caps lock)
      case 'page': this.page = this.page === 'letters' ? 'numbers' : 'letters'; this.shift = 0; this.layout(); break;
      case 'enter': { const said = this.text.trim(); if (!said) break; this.entered.push(said); this.onEnter?.(said); break; }
      case 'suggest': if (k.label) { const at = this.text.search(/\S*$/); this.set((this.text.slice(0, at) + k.label + ' ').slice(0, this.max)); } break;
    }
  }
  type(ch) { if (this.text.length < this.max) this.set(this.text + ch); }
  /** Puts this text in (and works out the suggestions again). */
  set(text) {
    this.text = String(text).slice(0, this.max); this.changed = true;
    if (this.suggest) { let s = []; try { s = this.suggest(this.text) || []; } catch { s = []; } this.suggestions = s.slice(0, 3).map(String); this.relabel(); }
    return this;
  }
  /** Empties it. */
  clear() { return this.set(''); }
  /** The text entered (enter pressed), each once, oldest first; null when there is none. */
  next() { return this.entered.shift() ?? null; }
  /** Calls fn(key) for each key: { id, kind: 'char' | 'shift' | 'back' | 'space' | 'enter' | 'page' | 'suggest', label, x, y, w, h, down, on }. */
  each(fn) { for (const k of this.keys) { k.down = this.pressed === k; k.on = k.kind === 'shift' && this.shift > 0; fn(k); } return this; }

  /**
   * Draws it plainly, in look's colours: back (behind the keys; null for none), key, mod (shift, back, page, enter),
   * text, down (a pressed key), accent (enter, and shift when on), font (a family), round (corners, a share of a key's width).
   */
  draw(c, look = {}) {
    const L = { back: 'rgba(20,22,28,.92)', key: '#4a4f5c', mod: '#343844', text: '#f4f5f8', down: '#7a8296', accent: '#3d7bf5', font: 'system-ui, sans-serif', round: .14, ...look };
    c.save();
    if (L.back) { c.fillStyle = L.back; c.fillRect(this.x, this.y, this.w, this.h); }
    const r = this.w / 10 * L.round;
    this.each(k => {
      if (k.kind === 'suggest' && !k.label) return;
      c.fillStyle = k.down ? L.down : k.kind === 'enter' || k.on ? L.accent : k.kind === 'char' || k.kind === 'space' || k.kind === 'suggest' ? L.key : L.mod;
      c.beginPath(); c.roundRect ? c.roundRect(k.x, k.y, k.w, k.h, r) : c.rect(k.x, k.y, k.w, k.h); c.fill();
      if (!k.label) return;
      const size = Math.min(k.h * (k.kind === 'char' ? .5 : .36), this.w / 10 * .62);
      c.fillStyle = L.text; c.font = `${k.kind === 'char' ? 500 : 600} ${size}px ${L.font}`; c.textAlign = 'center'; c.textBaseline = 'middle';
      let label = k.label; while (label.length > 1 && c.measureText(label).width > k.w * .9) label = label.slice(0, -2) + '…';
      c.fillText(label, k.x + k.w / 2, k.y + k.h / 2 + size * .04);
      if (k.down && k.kind === 'char') {   // (the letter shown above the finger)
        const bw = k.w * 1.5, bh = k.h * 1.2, bx = k.x + k.w / 2 - bw / 2, by = k.y - bh - k.h * .08;
        c.fillStyle = L.down; c.beginPath(); c.roundRect ? c.roundRect(bx, by, bw, bh, r) : c.rect(bx, by, bw, bh); c.fill();
        c.fillStyle = L.text; c.font = `600 ${size * 1.5}px ${L.font}`; c.fillText(label, bx + bw / 2, by + bh / 2);
      }
    });
    c.restore();
    return this;
  }
}

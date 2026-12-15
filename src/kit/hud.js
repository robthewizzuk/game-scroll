// Optional canvas HUD. Menus can supply their Yoga boxes or any game-space rectangles.
// No layout engine, host DOM, device permission or network access is needed to prepare a frame.
import { bindHud } from '../hud-host.js';
import { hudTextScale, hudCaptions } from './hud-prefs.js';
import { mountHud } from './hud-mirror.js';

function language(tag) {
  try { return Intl.getCanonicalLocales(String(tag).replaceAll('_', '-'))[0]; }
  catch { return ''; }
}
function direction(tag) {
  try {
    const l = new Intl.Locale(tag);
    const d = (l.getTextInfo?.() ?? l.textInfo)?.direction;
    if (d) return d;
  } catch { /* older WebViews */ }
  return /^(ar|fa|he|ur|ps|dv|yi)(-|$)|-(Arab|Hebr|Thaa)(-|$)/i.test(tag) ? 'rtl' : 'ltr';
}
function choose(messages, locale, fallback) {
  const options = Object.keys(messages).map(language).filter(Boolean);
  const wanted = (locale ? [locale] : globalThis.navigator?.languages || [globalThis.navigator?.language]).map(language).filter(Boolean);
  if (!options.length) return wanted[0] || fallback;
  for (const tag of [...wanted, fallback]) {
    const base = tag.split('-')[0];
    const match = options.find(l => l === tag) || options.find(l => l === base) || options.find(l => l.startsWith(base + '-'));
    if (match) return match;
  }
  return options[0];
}
function* clusters(text, segmenter) {
  if (segmenter) { for (const part of segmenter.segment(text)) yield part.segment; return; }
  // Fallback for older phones. Keep surrogate pairs, combining marks and common joined emoji.
  let last = '';
  for (const ch of text) {
    if (last && !/[\p{M}\u200d\u{1f3fb}-\u{1f3ff}]/u.test(ch) && !last.endsWith('\u200d')) {
      yield last; last = '';
    }
    last += ch;
  }
  if (last) yield last;
}
const own = (o, k) => Object.hasOwn(o, k) ? o[k] : undefined;

export class Hud {
  constructor(api, { name = '', messages = {}, locale, fallback = 'en', dir, scale } = {}) {
    this._api = api;
    this._scale = Number.isFinite(scale) ? Math.max(1, Math.min(2, scale)) : null;
    const base = language(fallback) || 'en';
    this.locale = choose(messages, locale, base);
    this.dir = dir || direction(this.locale);
    const tables = new Map(Object.entries(messages).map(([tag, table]) => [language(tag), table]));
    this._messages = tables.get(this.locale) || {};
    this._fallback = tables.get(base) || tables.get(base.split('-')[0]) || {};
    this._number = new Intl.NumberFormat(this.locale);
    this._plural = new Intl.PluralRules(this.locale);
    this.name = this.text(name);
    this._regions = new Map();
    this._status = '';
    this._caption = '';
    this._revision = 0;
    bindHud(this, card => mountHud(card, this));
  }
  /** Format a local string. Keys missing in the chosen language use the fallback table. */
  text(key, fields) {
    let template = own(this._messages, key) ?? own(this._fallback, key) ?? key;
    if (typeof template === 'object') template = template[this._plural.select(fields?.count)] ?? template.other ?? key;
    if (!fields) return template;
    return template.replace(/\{(\w+)\}/g, (token, k) => {
      const value = own(fields, k);
      return value == null ? token : typeof value === 'number' ? this.number(value) : String(value);
    });
  }
  number(value) { return this._number.format(value); }
  get scale() { return this._scale ?? hudTextScale(); }
  get captions() { return hudCaptions(); }
  size(base, cap = Infinity) { return Math.min(base * this.scale, cap); }
  /** Available space below the app's score badge, in the same units as draw and pointer events. */
  safeBox(w, h, padding = 8) {
    const p = Math.max(0, Math.min(padding, w / 2, h / 2));
    const top = Math.min(h - p, p + Math.max(0, this._api?.scoreArea?.().bottom || 0));
    return { x: p, y: top, w: w - p * 2, h: h - top - p };
  }
  /** Keep logical reading order. The canvas shapes each line in its own direction. */
  wrap(c, text, width) {
    const lines = [];
    for (const paragraph of String(text).split(/\r?\n/)) {
      let line = '';
      for (const token of paragraph.match(/\s+|\S+/gu) || []) {
        if (!line && !token.trim()) continue;
        if (c.measureText(line + token).width <= width) { line += token; continue; }
        if (line.trim()) lines.push(line.trimEnd());
        line = token.trimStart();
        if (line && c.measureText(line).width > width) {
          if (this._segmenter === undefined) this._segmenter = Intl.Segmenter ? new Intl.Segmenter(this.locale) : null;
          const word = line; line = '';
          for (const glyph of clusters(word, this._segmenter)) {
            if (line && c.measureText(line + glyph).width > width) { lines.push(line); line = ''; }
            line += glyph;
          }
        }
      }
      if (line.trim() || !paragraph.trim()) lines.push(line.trimEnd());
    }
    return lines;
  }
  /** Draw a centred block in a game-space box, wrapping before reducing the requested size. */
  label(c, text, box, { size = 14, weight = 700, font = 'Rubik, sans-serif', align = 'center', dir = this.dir, lines = 1 } = {}) {
    const { x, y, w, h } = box;
    if (!(w > 0 && h > 0)) return;
    c.save();
    c.direction = dir; c.textAlign = align; c.textBaseline = 'middle';
    const start = align === 'start' && dir === 'ltr' || align === 'end' && dir === 'rtl';
    const at = align === 'center' ? x + w / 2 : start ? x : x + w;
    let px = this.size(size, h / 1.14), rows;
    for (;;) {
      c.font = weight + ' ' + px + 'px ' + font;
      const measured = c.measureText(text).width;
      if (measured <= w) { rows = [text]; break; }
      if (lines <= 1) {
        px = Math.min(px, Math.max(Math.min(size, 10), px * w / measured));
        c.font = weight + ' ' + px + 'px ' + font;
        rows = [text]; break;
      }
      rows = this.wrap(c, text, w);
      if (rows.length <= lines && rows.length * px * 1.14 <= h) break;
      if (px <= Math.min(size, 10)) { rows = [text]; break; }
      px = Math.max(Math.min(size, 10), px - 2);
    }
    const top = y + h / 2 - (rows.length - 1) * px * .57;
    for (let i = 0; i < rows.length; i++) c.fillText(rows[i], at, top + i * px * 1.14, w);
    c.restore();
  }
  /** Opt-in sound description, visible for this draw only. The active card also announces it once. */
  caption(c, source, box) {
    const message = this.captions && (typeof source === 'string' ? source : source?.caption);
    this._caption = message ? this.text(message) : '';
    if (!this._caption || !(box.w > 16 && box.h > 4)) return false;
    const { x, y, w, h } = box;
    c.save();
    c.fillStyle = '#07121df2'; c.beginPath(); c.roundRect(x, y, w, h, 8); c.fill();
    c.fillStyle = '#fff';
    this.label(c, this._caption, { x: x + 8, y: y + 2, w: w - 16, h: h - 4 }, { lines: 2 });
    c.restore();
    return true;
  }
  /** Replace the controls in reading order. Keep ids stable as labels and values change. */
  set(regions = [], status = '') {
    this._regions.clear();
    this._revision++;
    for (const r of regions) this.add(r);
    this._status = String(status);
    return this;
  }
  /** Append another control or update its box and action without changing its place. */
  add(r) {
    if (r.id && r.name && typeof r.action === 'function' && Number.isFinite(r.x) && Number.isFinite(r.y) &&
        Number.isFinite(r.w) && Number.isFinite(r.h) && r.w > 0 && r.h > 0) {
      this._regions.set(r.id, r);
      this._revision++;
    }
    return this;
  }
  activate(id) {
    const r = this._regions.get(id);
    return !!r && !r.disabled && typeof r.action === 'function' && r.action() !== false;
  }
  hit(x, y) {
    for (const r of this._regions.values()) if (x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h) return this.activate(r.id);
    return false;
  }
}

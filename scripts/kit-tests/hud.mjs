// node scripts/kit-test.mjs hud
import assert from 'node:assert/strict';
import { Hud } from '../../src/kit/ui.js';
import { bindHud, syncHud } from '../../src/hud-host.js';
import { hudTextScale, setHudTextScale, setHudCaptions } from '../../src/kit/hud-prefs.js';
import { Cues } from '../../src/kit/cues.js';
import { inspectGame } from '../lib/game-source.mjs';
import { readFileSync } from 'node:fs';

const store = new Map();
Object.defineProperty(globalThis, 'localStorage', { value: {
  getItem: key => store.get(key) ?? null, setItem: (key, data) => store.set(key, data),
} });
let bottom = 41;
const api = { scoreArea: () => ({ bottom }) };
const messages = {
  en: { turn: 'Your turn', label: 'Move {name}', stones: { one: '{count} stone', other: '{count} stones' } },
  ar: { turn: 'دورك' },
  'es-ES': { turn: 'Tu turno' },
};
const h = new Hud(api, { messages, locale: 'en-GB' });
assert.equal(h.locale, 'en');
assert.equal(h.dir, 'ltr');
assert.equal(h.text('stones', { count: 1 }), '1 stone');
assert.equal(h.text('stones', { count: 2143 }), '2,143 stones');
assert.equal(h.text('label', { name: '$1 $&' }), 'Move $1 $&');
assert.equal(h.text('missing'), 'missing');
assert.equal(h.text('constructor'), 'constructor');
assert.deepEqual(h.safeBox(360, 640), { x: 8, y: 49, w: 344, h: 583 });
bottom = 79;
assert.deepEqual(h.safeBox(700, 600, 12), { x: 12, y: 91, w: 676, h: 497 });
assert.deepEqual(h.safeBox(10, 10), { x: 5, y: 5, w: 0, h: 0 });
setHudTextScale(2); assert.equal(h.size(13), 26); assert.equal(h.size(13, 19), 19);
assert.equal(store.get('gs_game_text'), '2');
setHudTextScale(Infinity); assert.equal(hudTextScale(), 1);

const rtl = new Hud(api, { messages, locale: 'ar-EG', scale: 1.5 });
assert.equal(rtl.dir, 'rtl'); assert.equal(rtl.locale, 'ar');
assert.equal(new Hud(api, { messages, name: 'turn', locale: 'ar-EG' }).name, 'دورك');
assert.equal(new Hud(api, { messages, fallback: 'en-GB', locale: 'ar-EG' }).text('label', { name: 'B' }), 'Move B');
assert.equal(rtl.text('turn'), 'دورك');
assert.equal(rtl.text('label', { name: 'A' }), 'Move A');
assert.equal(new Hud(api, { messages, locale: 'es-MX' }).text('turn'), 'Tu turno');
assert.equal(new Hud(api, { messages, locale: 'unknown language' }).text('turn'), 'Your turn');
const draw = [], c = { save() {}, restore() {},
  beginPath() {}, roundRect() {}, fill() {},
  measureText: text => ({ width: [...text].length * 10 }),
  fillText(text, x, y, w) { draw.push([text, x, y, w, c.direction, c.font]); },
};
assert.deepEqual(h.wrap(c, 'This is a longword\n\nOK', 40), ['This', 'is a', 'long', 'word', '', 'OK']);
assert.deepEqual(h.wrap(c, 'こんにちは世界', 20), ['こん', 'にち', 'は世', '界']);
assert.deepEqual(rtl.wrap(c, 'من هنا', 30), ['من', 'هنا']);
const old = Intl.Segmenter;
try {
  for (const version of [old, undefined]) {
    Intl.Segmenter = version;
    assert.deepEqual(new Hud(api).wrap(c, '👩🏾‍🚀a\u0301🍏', 10), ['👩🏾‍🚀', 'a\u0301', '🍏']);
  }
} finally { Intl.Segmenter = old; }
rtl.label(c, 'من هنا', { x: 5, y: 0, w: 35, h: 70 }, { align: 'start', size: 12, lines: 2 });
assert.deepEqual(draw.map(row => [row[0], row[1], row[4], row[5]]), [['من', 40, 'rtl', '700 18px Rubik, sans-serif'], ['هنا', 40, 'rtl', '700 18px Rubik, sans-serif']]);
const caption = new Cues([{ id: 'arrival', at: 0, until: 2, caption: 'turn' }]).update(.5);
const captionBox = { x: 8, y: 150, w: 220, h: 40 };
assert.equal(rtl.caption(c, caption, captionBox), false, 'optional captions start off');
setHudCaptions(true);
assert.equal(rtl.caption(c, caption, captionBox), true);
assert.equal(draw.at(-1)[0], 'دورك');
caption.skip();
assert.equal(rtl.caption(c, caption, captionBox), false, 'a skipped sound cannot leave its description');
setHudCaptions(false);

let hits = 0;
const region = { id: 'pick', name: 'Choose', x: 5, y: 10, w: 20, h: 16, action() { hits++; } };
h.set([region], 'Start');
assert.ok(h.hit(5, 10)); assert.ok(!h.hit(25, 10)); assert.ok(h.activate('pick'));
h.add({ ...region, disabled: true });
assert.equal(h.activate('pick'), false);
h.set([{ ...region, h: Infinity }]); assert.ok(!h.activate('pick'));
h.set([region]); h.set([]); assert.ok(!h.activate('pick'));
assert.equal(hits, 2);

// The host sees a private renderer only for registered identities. Loading, pausing, dropping
// and switching cards never exposes a stale HUD or runs game-supplied DOM code.
const seen = [];
const card = { game: { hud: h }, state: 'ready' };
bindHud(h, card => {
  seen.push('open');
  return { refresh: () => seen.push('frame'), close: () => seen.push('close') };
});
syncHud(card);
card.state = 'playing'; syncHud(card); syncHud(card);
card.paused = true; syncHud(card); syncHud(card);
card.paused = false; syncHud(card); syncHud({ ...card, game: { hud: { mount() { throw Error('unregistered'); } } } });
card.dropped = true; syncHud(card); syncHud(null);
assert.deepEqual(seen, ['open', 'frame', 'frame', 'close', 'open', 'frame', 'close']);

for (const id of ['mancala', 'word-ladder']) {
  const source = readFileSync(new URL('../../src/games/' + id + '.js', import.meta.url), 'utf8');
  const required = inspectGame(source).needs['gamescroll.js'];
  assert.ok(!required.includes('ui.Hud') && !required.includes('anim.Cues'), id + ' stays visible on older hosts');
}
console.log('hud: language fallback, plural forms, direction, scale, wrapping, safe layout, hit testing and active-card lifetime ok');

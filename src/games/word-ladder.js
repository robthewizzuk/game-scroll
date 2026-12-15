// Word Ladder: turn the top word into the bottom word one letter at a time, and every step must be a
// real word. Tap a letter of your word, then tap the new letter on the keyboard. Reach the target in the
// fewest steps for the most points; each ladder climbed adds time.
import gs from '../gamescroll.js';
const { Feel } = gs.effects;
const { Words } = gs.words;
const { haptic } = gs.device;
const { sfx, notes } = gs.sound;

const KEYS = ['QWERTYUIOP', 'ASDFGHJKL', 'ZXCVBNM'];
// The dictionary and letters stay English. The player can read the instructions in their language.
const COPY = {
  en: {
    guide: 'Change one letter · best {n} steps', target: 'TARGET', steps: 'Steps {n}', hint: 'Hint −{n}s', undo: 'Undo',
    select: 'Choose a letter of your word', replace: 'Choose a new letter', low: 'Not enough time', try: 'Try {word}',
    stuck: 'Undo a step to get back on track', invalid: '{word} isn’t a word', perfect: 'Perfect climb!', made: 'Made it!',
    ladder: 'English words. Change {word} to {goal}.', slot: 'Letter {n}', swap: 'Use {letter}', selected: 'Selected letter {n}.',
    hintLabel: 'Get a hint for {n} seconds', score: '{n} steps · +{points}', warning: '{n} seconds left.',
  },
  es: {
    'Word Ladder': 'Escalera de palabras',
    guide: 'Cambia una letra · mínimo {n} pasos', target: 'OBJETIVO', steps: 'Pasos {n}', hint: 'Pista −{n}s', undo: 'Deshacer',
    select: 'Elige una letra de tu palabra', replace: 'Elige otra letra', low: 'No queda tiempo', try: 'Prueba {word}',
    stuck: 'Deshaz un paso para volver a intentarlo', invalid: '{word} no es una palabra', perfect: '¡Escalada perfecta!', made: '¡Lo lograste!',
    ladder: 'Palabras en inglés. Cambia {word} a {goal}.', slot: 'Letra {n}', swap: 'Usar {letter}', selected: 'Letra {n} elegida.',
    hintLabel: 'Pedir una pista por {n} segundos', score: '{n} pasos · +{points}', warning: 'Quedan {n} segundos.',
  },
  ar: {
    'Word Ladder': 'سلّم الكلمات',
    guide: 'غيّر حرفًا واحدًا · الهدف {n} خطوات', target: 'الهدف', steps: 'خطوات {n}', hint: 'تلميح −{n} ث', undo: 'تراجع',
    select: 'اختر حرفًا من كلمتك', replace: 'اختر حرفًا جديدًا', low: 'لا يوجد وقت كافٍ', try: 'جرّب {word}',
    stuck: 'تراجع خطوة لتجربة مسار آخر', invalid: '{word} ليست كلمة', perfect: 'صعود مثالي!', made: 'نجحت!',
    ladder: 'كلمات إنجليزية. غيّر {word} إلى {goal}.', slot: 'الحرف {n}', swap: 'استعمل {letter}', selected: 'اخترت الحرف {n}.',
    hintLabel: 'احصل على تلميح مقابل {n} ثوانٍ', score: '{n} خطوات · +{points}', warning: 'بقي {n} ثوانٍ.',
  },
};

function make(api) {
  const { Hud = null } = gs.ui;
  const hud = Hud ? new Hud(api, { name: 'Word Ladder', messages: COPY }) : null;
  const text = (key, fields = {}) => hud ? hud.text(key, fields) : COPY.en[key].replace(/\{(\w+)\}/g, (_, field) => fields[field]);
  const K = gs.tweak('Feel', { hintCost: [5, 2, 10, 'seconds per hint'] });
  let W = 360, H = 640;
  const ready = new gs.rounds.Ready({ eat: false });
  const feel = new Feel();
  const words = new Words();
  let start, target, par, steps, slot, score, time, t, msg, ml, solved, banner, ended, graph;

  function neighbours(w) {
    const out = [];
    for (let i = 0; i < w.length; i++) for (let k = 0; k < 26; k++) {
      const c = 'abcdefghijklmnopqrstuvwxyz'[k]; if (c === w[i]) continue;
      const n = w.slice(0, i) + c + w.slice(i + 1); if (graph.has(n)) out.push(n);
    }
    return out;
  }
  function newLadder() {
    graph ||= new Set(words.of(4).filter(w => words.safe(w)));
    const want = Math.min(5, 3 + Math.floor(solved / 3));
    for (let tries = 0; tries < 60; tries++) {
      const s = words.random({ length: 4 }); if (!s || !graph.has(s)) continue;
      // walk outwards to find a word exactly "want" steps away
      const dist = new Map([[s, 0]]); let q = [s];
      for (let d = 1; d <= want && q.length; d++) { const nq = []; for (const w of q) for (const n of neighbours(w)) if (!dist.has(n)) { dist.set(n, d); nq.push(n); } q = nq; }
      if (q.length) { start = s.toUpperCase(); target = q[Math.random() * q.length | 0].toUpperCase(); par = want; steps = [start]; slot = -1; return; }
    }
    start = 'COLD'; target = 'WARM'; par = 4; steps = [start]; slot = -1;
  }
  const now = () => steps[steps.length - 1];
  function hint() {
    if (time <= K.hintCost) { msg = text('low'); ml = 1; return; }
    const from = now().toLowerCase(), goal = target.toLowerCase();
    const queue = [from], first = new Map([[from, from]]);
    for (let i = 0; i < queue.length; i++) {
      const w = queue[i];
      for (const n of neighbours(w)) {
        if (first.has(n)) continue;
        const step = i === 0 ? n : first.get(w);
        if (n === goal) {
          slot = [...from].findIndex((ch, j) => ch !== step[j]);
          msg = text('try', { word: step.toUpperCase() }); ml = 2.5; time -= K.hintCost;
          haptic('tick'); return;
        }
        first.set(n, step); queue.push(n);
      }
    }
    msg = text('stuck'); ml = 2;
  }


  // Touch and assistive activation share the same boxes and callbacks. Keep the current
  // word, the hint and undo reachable before the keyboard in the focus order.
  let stamp, layout;
  function choose(i) {
    if (ended || banner) return false;
    ready.go(); slot = i; sfx(600, .03, 'square', .02); haptic('tick');
  }
  function undo() {
    if (ended || banner || steps.length < 2) return false;
    ready.go(); steps.pop(); sfx(300, .05, 'triangle', .03);
  }
  function refresh() {
    const top = Math.max(48, hud?.safeBox(W, H, 6).y || 0), scale = hud?.scale || 1;
    // The clock announces milestones rather than speaking every second over the puzzle.
    const warning = [5, 10, 15, 30].find(n => time <= n);
    const prompt = ml > 0 ? msg : solved === 0 && steps.length === 1 ? text(slot < 0 ? 'select' : 'replace') : '';
    const version = [W, H, top, scale, steps.length, slot, now(), target, prompt, banner?.txt, warning, K.hintCost, ended].join('|');
    if (version === stamp) return layout;
    stamp = version;
    // A short landscape screen leaves much less physical height per unit.
    // Show fewer previous words so the active word and keys stay tappable.
    const short = top > 74 && W >= 640, rows = short ? 2 : 5;
    const kh = short ? 62 : 44, bh = short ? 60 : 42, ky = H - 3 * kh - 8;
    const ay = ky - bh - 7, titleH = Math.min(42, 24 * scale);
    const promptH = Math.min(36, 21 * scale), captionH = Math.min(24, 17 * scale);
    const targetY = ay - promptH - captionH - 52, y0 = top + 20 + titleH;
    const room = targetY - y0 - 9, gap = short ? Math.min(64, room * .6) : Math.min(50, room / rows), rowH = gap - 4;
    const oldGap = short ? Math.min(gap, room - gap) : gap;
    const tw = short ? 70 : 52, x0 = W / 2 - tw * 2, cy = y0 + (Math.min(rows, steps.length) - 1) * oldGap;
    const controls = [], keys = [];
    for (let i = 0; i < 4; i++) controls.push({
      id: 'slot-' + i, name: text('slot', { n: i + 1 }), value: now()[i], pressed: i === slot,
      x: x0 + i * tw, y: cy, w: tw, h: gap, action: () => choose(i),
    });
    const bw = short ? 168 : 110, uw = short ? 144 : 98;
    const hintBox = { id: 'hint', x: (W - bw) / 2, y: ay, w: bw, h: bh,
      name: text('hintLabel', { n: K.hintCost }), action: () => {
        if (ended || banner) return false;
        ready.go(); hint();
      } };
    const undoBox = { id: 'undo', x: W - uw - 6, y: ay, w: uw, h: bh,
      name: text('undo'), disabled: steps.length < 2, action: undo };
    controls.push(hintBox, undoBox);
    const kw = Math.min(short ? 84 : 62, (W - 16) / 10);
    KEYS.forEach((row, ri) => [...row].forEach((ch, i) => {
      const key = {
        id: 'key-' + ch, x: W / 2 + (i - row.length / 2) * kw, y: ky + ri * kh, w: kw, h: kh,
        name: text('swap', { letter: ch }), disabled: slot < 0, ch, action: () => {
          if (ended || banner || slot < 0) return false;
          ready.go(); type(ch);
        },
      };
      controls.push(key); keys.push(key);
    }));
    const status = banner ? banner.txt + ' ' + banner.sub : [
      text('ladder', { word: now(), goal: target }), slot < 0 ? '' : text('selected', { n: slot + 1 }),
      prompt, warning ? text('warning', { n: warning }) : '',
    ].filter(Boolean).join(' ');
    hud?.set(ended || banner ? [] : controls, status);
    layout = { top, y0, ky, ay, short, rows, oldGap, rowH, targetY, titleH, promptH, captionH, tw, x0, keys, controls, hintBox, undoBox, prompt };
    return layout;
  }
  function label(c, str, x, y, w, h, size, lines = 1) {
    if (hud) return hud.label(c, str, { x, y, w, h }, { size, lines });
    c.font = '700 ' + size + 'px Rubik, sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
    c.fillText(str, x + w / 2, y + h / 2, w);
  }
  return {
    hud,
    reset() { stamp = null; ready.reset(); score = 0; time = 90; t = 0; msg = ''; ml = 0; solved = 0; banner = null; ended = false; newLadder(); feel.clear(); },
    resize(w, h) { W = w; H = h; },
    update(dt) {
      feel.update(dt); if (feel.frozen) return;
      t += dt; if (ml > 0) ml -= dt;
      if (banner) { banner.l -= dt; if (banner.l <= 0) { banner = null; newLadder(); } return; }
      if (ready.update(dt)) time -= dt;
      if (time <= 0 && !ended) { ended = true; time = 0; api.over(); }
    },
    draw(c) {
      const { top, y0, ay, short, rows, oldGap, rowH, targetY, titleH, promptH, captionH, tw, x0, keys, hintBox, undoBox, prompt } = refresh();
      c.save();
      c.fillStyle = '#f1faee'; c.fillRect(0, 0, W, H);
      const badge = api.scoreArea();
      c.fillStyle = '#1d3557'; c.beginPath(); c.roundRect(badge.x - 5, badge.y, badge.w + 10, badge.h, 12); c.fill();
      c.fillStyle = '#a8dadc'; c.fillRect(24, top, W - 48, 9);
      c.fillStyle = time < 15 ? '#b72131' : '#1d3557'; c.fillRect(24, top, (W - 48) * Math.min(1, time / 90), 9);
      c.fillStyle = '#254e68'; label(c, text('guide', { n: par }), 12, top + 14, W - 24, titleH, 14, 2);
      c.fillStyle = '#e9c46a'; c.fillRect(x0 - 12, y0 - 4, 6, targetY - y0); c.fillRect(x0 + tw * 4 + 6, y0 - 4, 6, targetY - y0);
      const row = (word, y, col, edit, height = rowH) => {
        c.font = '800 ' + (hud?.size(28, height * .81) || 28) + 'px Rubik, sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
        for (let i = 0; i < 4; i++) {
          const x = x0 + i * tw, on = edit && i === slot;
          c.fillStyle = on ? '#ffd166' : col; c.beginPath(); c.roundRect(x + 3, y, tw - 6, height, 8); c.fill();
          if (on) { c.lineWidth = 2; c.strokeStyle = '#1d3557'; c.stroke(); }
          c.fillStyle = '#1d3557'; c.fillText(word[i], x + tw / 2, y + height / 2 + 1);
        }
      };
      feel.begin(c);
      const shown = steps.slice(-rows);
      shown.forEach((w, i) => {
        const current = i === shown.length - 1;
        row(w, y0 + i * oldGap, current ? '#ffffff' : '#dbe9ee', current, current ? rowH : oldGap - 4);
      });
      row(target, targetY, '#b7e4c7', false, 46);
      feel.end(c, W, H);
      c.fillStyle = '#21533b'; label(c, text('target'), 8, targetY + 46, W - 16, captionH, 12);
      c.fillStyle = ml > 0 ? '#ad2030' : '#254e68'; label(c, prompt, 12, ay - promptH - 2, W - 24, promptH, 14, 2);
      c.textAlign = 'center'; c.textBaseline = 'middle'; c.font = '700 ' + (hud?.size(short ? 24 : 17, short ? 38 : 26) || 17) + 'px Rubik, sans-serif';
      for (const k of keys) {
        c.fillStyle = k.disabled ? '#c5d3dd' : '#1d3557'; c.beginPath(); c.roundRect(k.x + 2, k.y, k.w - 4, k.h - 5, 6); c.fill();
        c.fillStyle = k.disabled ? '#27415d' : '#fff'; c.fillText(k.ch, k.x + k.w / 2, k.y + k.h / 2 - 2, k.w - 5);
      }
      for (const b of [hintBox, undoBox]) {
        c.fillStyle = b.disabled ? '#c5d3dd' : b === hintBox ? '#2c5d7c' : '#b72131';
        c.beginPath(); c.roundRect(b.x + 2, b.y + 1, b.w - 4, b.h - 4, 7); c.fill();
        c.fillStyle = b.disabled ? '#27415d' : '#fff';
        label(c, b === hintBox ? text('hint', { n: K.hintCost }) : b.name, b.x + 6, b.y + 2, b.w - 12, b.h - 6, short ? 20 : 14);
      }
      c.fillStyle = '#1d3557'; label(c, text('steps', { n: steps.length - 1 }), 8, ay, short ? 145 : 94, hintBox.h - 2, short ? 20 : 14);
      if (banner) {
        const y = H * .4;
        c.fillStyle = '#1d3557f5'; c.fillRect(0, y - 54, W, 108);
        c.fillStyle = '#fff'; label(c, banner.txt, 12, y - 46, W - 24, 54, 26); label(c, banner.sub, 12, y + 8, W - 24, 38, 16);
      }
      c.restore();
    },
    down(x, y) {
      if (ended || banner) return false;
      const { controls } = refresh();
      if (hud) return hud.hit(x, y);
      const r = controls.find(b => !b.disabled && x >= b.x && x < b.x + b.w && y >= b.y && y < b.y + b.h);
      return !!r && r.action() !== false;
    },
    key(k, d) {
      if (!d || banner || ended) return false;
      if (k === 'ArrowLeft') return choose(Math.max(0, slot - 1));
      if (k === 'ArrowRight') return choose(Math.min(3, slot + 1));
      if (k === 'Backspace') return undo();
      if (!/^[a-z]$/i.test(k)) return false;
      ready.go(); if (slot < 0) slot = 0; type(k.toUpperCase());
    },
  };

  function type(ch) {
    if (slot < 0) { msg = text('select'); ml = 1; return; }
    const w = now(); if (w[slot] === ch) return;
    const n = w.slice(0, slot) + ch + w.slice(slot + 1);
    if (!words.has(n.toLowerCase()) || !words.safe(n.toLowerCase())) { msg = text('invalid', { word: n }); ml = 1; haptic('warning'); sfx(150, .12, 'square', .03); return; }
    ml = 0; steps.push(n); sfx(500 + steps.length * 40, .05, 'triangle', .03); haptic('light');
    if (n === target) {
      solved++; const used = steps.length - 1, pts = used <= par ? 4 : used <= par + 2 ? 2 : 1;
      score += pts; api.score(score); time = Math.min(120, time + 20);
      notes('C5 E5 G5 C6', { len: .06 }); feel.win(W / 2, 420); haptic('success');
      banner = { txt: text(used <= par ? 'perfect' : 'made'), sub: text('score', { n: used, points: pts }), l: 1.3 };
    }
  }
}

/** @type {import('../gamescroll.js').GameDef} */
export default {
  id: 'word-ladder',
  title: 'Word Ladder',
  tag: 'Casual · Words',
  retro: false,
  w: 360, h: 640, maxW: 1400, maxH: 800,
  goal: 8,
  music: 'puzzle',
  hint: 'Tap a letter and its replacement to reach the target through real words, or trade time for a hint.',
  make,
};

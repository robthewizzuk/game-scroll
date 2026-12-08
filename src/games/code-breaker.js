import gs from '../gamescroll.js';
const { sfx } = gs.sound;
const { haptic } = gs.device;
const { PAL } = gs.palettes;
const { Feel } = gs.effects;
const { text } = gs.pixel;

// Crack a hidden code of four symbols (six kinds, repeats allowed) in eight tries. After each guess,
// a black pip means right symbol, right place; a white pip means right symbol, wrong place.
const P = PAL.mono, W = 160, H = 160;

function sym(c, x, y, k, col) {
  c.fillStyle = col;
  if (k === 0) c.fillRect(x - 3, y - 3, 7, 7);
  else if (k === 1) { c.beginPath(); c.arc(x + .5, y + .5, 3.5, 0, 7); c.fill(); }
  else if (k === 2) { c.beginPath(); c.moveTo(x + .5, y - 4); c.lineTo(x + 4.5, y + 4); c.lineTo(x - 3.5, y + 4); c.fill(); }
  else if (k === 3) { c.fillRect(x - 3, y, 7, 1); c.fillRect(x, y - 3, 1, 7); c.fillRect(x - 1, y - 1, 3, 3); }
  else if (k === 4) { c.beginPath(); c.moveTo(x + .5, y - 4); c.lineTo(x + 4.5, y + .5); c.lineTo(x + .5, y + 5); c.lineTo(x - 3.5, y + .5); c.fill(); }
  else { c.fillRect(x - 3, y - 3, 7, 2); c.fillRect(x - 3, y + 2, 7, 2); }
}

function make(api) {
  const feel = new Feel({ pixel: true, sound: false, buzz: false });   // the game has its own sounds and buzzes
  const K = gs.tweak('Feel', {
    tries: [8, 6, 8, 'guesses per code'],
    hintCost: [2, 0, 5, 'points a hint costs'],
  });
  let code, rows, cur, score, solved, t, wait, reveal, known, hintUsed, needT;
  function newCode() { code = [0, 1, 2, 3].map(() => Math.random() * 6 | 0); rows = []; cur = []; reveal = false; known = [null, null, null, null]; hintUsed = false; needT = 0; }
  function hint() {
    if (hintUsed || wait > 0) return;
    if (score < K.hintCost) { needT = 1; haptic('error'); sfx(150, .15, 'square', .04); return; }
    const j = known.indexOf(null); if (j < 0) return;
    hintUsed = true; score -= K.hintCost; api.score(score); known[j] = code[j]; haptic('medium'); sfx(700, .12, 'square', .04, 200);
  }
  function grade(g) {
    let black = 0, white = 0; const cc = [0, 0, 0, 0, 0, 0], gc = [0, 0, 0, 0, 0, 0];
    g.forEach((v, i) => { if (v === code[i]) black++; else { cc[code[i]]++; gc[v]++; } });
    for (let k = 0; k < 6; k++) white += Math.min(cc[k], gc[k]);
    return { black, white };
  }
  function submit() {
    if (wait > 0) return;
    if (cur.length < 4) { needT = 1; feel.juice.shake(3); haptic('error'); sfx(150, .15, 'square', .04); return; }
    const r = grade(cur); rows.push({ g: cur, ...r }); cur = [];
    if (r.black === 4) { solved++; score += K.tries - rows.length + 1 + 2; api.score(score); haptic('success'); sfx(990, .25, 'square', .05, 300); wait = 1.2; reveal = true; feel.juice.burst(141, 65, { n: 16, speed: 60, life: .6, size: 2, color: [P[0], P[1]] }); }
    else if (rows.length >= K.tries) { haptic('error'); sfx(130, .4, 'square', .05, -40); reveal = true; wait = 1.6; solved = -1; feel.juice.shake(4); }
    else { haptic(r.black ? 'medium' : 'light'); sfx(400 + r.black * 120 + r.white * 40, .06, 'square', .03); }
  }
  return {
    reset() { score = 0; solved = 0; t = 0; wait = 0; feel.clear(); newCode(); },
    fx(dt) { feel.update(dt); },
    update(dt) { feel.update(dt); t += dt; if (needT > 0) needT -= dt; if (wait > 0) { wait -= dt; if (wait <= 0) { if (solved < 0) return api.over(); newCode(); } } },
    draw(c) {
      c.fillStyle = P[3]; c.fillRect(0, 0, W, H);
      feel.begin(c);
      // board: 8 rows of guesses
      for (let i = 0; i < K.tries; i++) {
        const y = 28 + i * 11.4, row = rows[i], live = i === rows.length;
        c.fillStyle = live ? P[2] : P[3]; c.fillRect(20, y - 5, 88, 10);
        for (let j = 0; j < 4; j++) {
          const v = row ? row.g[j] : live ? cur[j] : undefined;
          if (v != null) sym(c, 30 + j * 20, y, v, P[0]);
          else if (live && known[j] != null) sym(c, 30 + j * 20, y, known[j], P[1]);   // a bought hint, shown in its place
          else { c.fillStyle = P[2]; c.fillRect(29 + j * 20, y, 2, 1); }
        }
        if (row) { for (let k = 0; k < 4; k++) { const px = 114 + (k % 2) * 6, py = y - 4 + (k >> 1) * 5; c.fillStyle = k < row.black ? P[0] : k < row.black + row.white ? P[1] : P[2]; c.fillRect(px, py, 4, 4); if (k >= row.black && k < row.black + row.white) { c.fillStyle = P[3]; c.fillRect(px + 1, py + 1, 2, 2); } } }
      }
      if (reveal) { c.fillStyle = P[0]; c.fillRect(126, 40, 30, 50); for (let j = 0; j < 4; j++) sym(c, 141, 48 + j * 11, code[j], P[3]); }
      else text(c, '?', 141, 58, { align: 'center', color: P[1], font: 'big' });
      // symbol keypad + controls
      for (let k = 0; k < 6; k++) { const x = 6 + k * 22; c.fillStyle = P[1]; c.fillRect(x, 120, 20, 18); sym(c, x + 10, 129, k, P[3]); }
      c.fillStyle = P[1]; c.fillRect(138, 120, 18, 18); text(c, '<', 147, 124, { align: 'center', color: P[3], font: 'big' });
      c.fillStyle = cur.length === 4 ? P[0] : P[2]; c.fillRect(6, 141, 98, 15); text(c, needT > 0 ? 'NEED 4' : 'CHECK', 55, 145, { align: 'center', color: P[3] });
      c.fillStyle = hintUsed || score < K.hintCost ? P[2] : P[1]; c.fillRect(106, 141, 50, 15); text(c, `HINT-${K.hintCost}`, 131, 145, { align: 'center', color: hintUsed ? P[1] : P[3] });
      feel.end(c, W, H);
      text(c, `#${Math.max(0, solved) + 1}`, 4, 2, { color: P[0] });
    },
    down(x, y) {
      if (wait > 0) return;
      if (y >= 120 && y < 138) { if (x >= 138 && x < 156) { cur.pop(); haptic('tick'); return; } const k = Math.floor((x - 6) / 22); if (k >= 0 && k < 6 && x - 6 - k * 22 < 20 && cur.length < 4) { cur.push(k); haptic('tick'); sfx(500 + k * 60, .03, 'square', .03); } }
      else if (y >= 141 && y < 156) { if (x >= 106) hint(); else submit(); }
    },
    key(k, d) { if (!d) return; const n = '123456'.indexOf(k); if (n >= 0 && cur.length < 4) cur.push(n); if (k === 'Backspace') cur.pop(); if (k === 'Enter') submit(); if (k === 'h' || k === 'H') hint(); },
  };
}

export default {
  id: 'code-breaker', title: 'Code Breaker', tag: 'Pocket · Logic', retro: true, w: W, h: H, pal: 'mono', goal: 12, music: 'puzzle',
  hint: 'Guess the hidden 4-symbol code. A solid pip means right symbol in the right place; a hollow pip means right symbol, wrong place. Crack it in 8 tries. Fewer tries score more.',
  make,
};

import gs from '../gamescroll.js';
const { sfx } = gs.sound;
const { haptic } = gs.device;
const { Feel } = gs.effects;

// Pour coloured balls between tubes until every tube holds one colour. Each solved rack adds time and a colour.
const CAP = 4;
let W = 360, H = 640;   // wide screens: the tubes stand in one row where they fit
const COLS = ['#ff5d73', '#ffb020', '#3ddc97', '#5aa8ff', '#9a8cff', '#ff7ad9', '#ffe14d'];

function make(api) {
  const K = gs.tweak('Feel', {
    startTime: [50, 15, 180, 'seconds on the clock at the start'],
    bonusTime: [15, 0, 60, 'seconds added for each solved rack'],
    pours: [30, 5, 60, 'reverse pours used to scramble a rack (more is harder)'],
  });
  const feel = new Feel({ sound: false, buzz: false });   // the game has its own sounds and buzzes
  let tubes, sel, time, score, t, nColors, shake, undoStack;
  const solved = ts => ts.every(tb => tb.length === 0 || (tb.length === CAP && tb.every(v => v === tb[0])));
  function rack() {
    // Scramble by single-ball moves from the solved rack, each chosen so undoing it is a legal
    // one-ball pour: the ball lands on a different colour (or an empty tube), so a pour back
    // moves exactly that ball, and the tube it left is then empty or shows the same colour, so
    // pouring back onto it is legal. Undoing every move in reverse therefore solves the rack.
    let best = null;
    for (let attempt = 0; attempt < 40; attempt++) {
      const ts = []; for (let i = 0; i < nColors; i++) ts.push(Array(CAP).fill(i)); ts.push([], []);
      let moved = 0, lastS = -1, lastD = -1;
      for (let m = 0; m < K.pours * 4 && moved < K.pours; m++) {
        const opts = [];
        for (let s = 0; s < ts.length; s++) {
          if (!ts[s].length) continue;
          const b = ts[s][ts[s].length - 1];
          if (ts[s].length > 1 && ts[s][ts[s].length - 2] !== b) continue;   // pouring back must be legal
          for (let d = 0; d < ts.length; d++) {
            if (d === s || ts[d].length >= CAP || (s === lastD && d === lastS)) continue;
            if (ts[d].length && ts[d][ts[d].length - 1] === b) continue;    // a pour back must move one ball
            opts.push([s, d]);
          }
        }
        if (!opts.length) break;
        const [s, d] = opts[Math.random() * opts.length | 0];
        ts[d].push(ts[s].pop()); lastS = s; lastD = d; moved++;
      }
      if (!solved(ts) && moved >= Math.min(12, K.pours)) { tubes = ts; sel = -1; undoStack = []; return; }
      if (!solved(ts) && moved > 0 && (!best || moved > best.moved)) best = { ts, moved };   // still solvable by construction, just easier
    }
    if (best) { tubes = best.ts; sel = -1; undoStack = []; return; }
    // fallback: stack three top balls into an empty tube; pouring each back solves it
    tubes = []; for (let i = 0; i < nColors; i++) tubes.push(Array(CAP).fill(i)); tubes.push([], []);
    const e = tubes.length - 2; for (let i = 0; i < Math.min(3, nColors); i++) tubes[e].push(tubes[i].pop());
    sel = -1; undoStack = [];
  }
  function layout() { const n = tubes.length, fit = Math.max(5, Math.floor((W - 40) / 62)), per = n > fit ? Math.ceil(n / 2) : n, rows = Math.ceil(n / per); return tubes.map((_, i) => { const r = i / per | 0, cnt = r === rows - 1 ? n - per * r : per, ci = i - r * per; return { x: W / 2 + (ci - (cnt - 1) / 2) * 62, y: rows === 1 ? H * .4 : H * .27 + r * H * .375 }; }); }
  const undoBtn = () => ({ x: W / 2 - 45, y: H - 64, w: 90, h: 30 });
  return {
    reset() { nColors = 3; time = K.startTime; score = 0; t = 0; shake = 0; feel.clear(); rack(); },
    update(dt) {
      feel.update(dt); t += dt; shake = Math.max(0, shake - dt * 4);
      time -= dt; if (time <= 0) { haptic('warning'); return api.over(); }
    },
    resize(w, h) { W = w; if (h) H = h; },
    draw(c) {
      c.fillStyle = '#16212e'; c.fillRect(0, 0, W, H);
      const P = layout();
      feel.begin(c);
      tubes.forEach((tb, i) => {
        const { x, y } = P[i], up = i === sel ? -26 : 0, sx = i === sel ? Math.sin(shake * 30) * 4 * shake : 0;
        c.fillStyle = '#ffffff12'; c.strokeStyle = i === sel ? '#ffd34a' : '#ffffff55'; c.lineWidth = 3;
        c.beginPath(); c.roundRect(x - 24 + sx, y - 8 + up, 48, CAP * 42 + 16, [4, 4, 24, 24]); c.fill(); c.stroke();
        tb.forEach((v, k) => { const by = y + (CAP - 1 - k) * 42 + 26 + up; c.fillStyle = COLS[v]; c.beginPath(); c.arc(x + sx, by, 18, 0, 7); c.fill(); c.fillStyle = '#ffffff44'; c.beginPath(); c.arc(x + sx - 6, by - 6, 5, 0, 7); c.fill(); });
      });
      feel.end(c, W, H);
      c.fillStyle = time < 8 ? '#ff6b6b' : '#ffffffcc'; c.font = '400 14px "Press Start 2P", monospace'; c.textAlign = 'center'; c.fillText(`${Math.ceil(time)}s`, W / 2, 96);
      const ub = undoBtn(); c.fillStyle = undoStack.length ? '#ffffff2a' : '#ffffff10'; c.beginPath(); c.roundRect(ub.x, ub.y, ub.w, ub.h, 8); c.fill();
      c.fillStyle = undoStack.length ? '#ffffffcc' : '#ffffff44'; c.font = '700 13px Rubik, sans-serif'; c.fillText('UNDO', W / 2, ub.y + 20);
      c.font = '500 12px Rubik, sans-serif'; c.fillStyle = '#ffffff77'; c.fillText('Tap a tube, then tap where to pour', W / 2, H - 22);
    },
    down(x, y) {
      const ub = undoBtn(); if (x >= ub.x && x <= ub.x + ub.w && y >= ub.y && y <= ub.y + ub.h) { if (undoStack.length) { tubes = undoStack.pop(); sel = -1; sfx(360, .06, 'triangle', .03); haptic('tick'); } return; }
      const P = layout(); const i = P.findIndex(p => Math.abs(x - p.x) < 30 && y > p.y - 40 && y < p.y + CAP * 42 + 20); if (i < 0) { sel = -1; return; }
      if (sel < 0) { if (tubes[i].length) { sel = i; haptic('tick'); sfx(500, .04, 'triangle', .03); } return; }
      if (i === sel) { sel = -1; return; }
      const from = tubes[sel], to = tubes[i], top = from[from.length - 1];
      if (to.length >= CAP || (to.length && to[to.length - 1] !== top)) { shake = 1; haptic('warning'); sfx(160, .1, 'square', .03); return; }
      undoStack.push(tubes.map(tb => [...tb])); if (undoStack.length > 200) undoStack.shift();
      let n = 0; while (from.length && from[from.length - 1] === top && to.length < CAP) { to.push(from.pop()); n++; }
      sfx(420 + n * 60, .08, 'triangle', .04); haptic('light'); sel = -1;
      feel.juice.burst(P[i].x, P[i].y + (CAP - to.length) * 42 + 26, { n: 6 + n * 3, speed: 90, life: .35, size: 3, color: [COLS[top], '#ffffff'] });
      if (to.length === CAP && to.every(v => v === top)) feel.juice.pop(P[i].x, P[i].y - 24, 'SORTED', { color: COLS[top], size: 14 });
      if (solved(tubes)) { feel.win(W / 2, 300); feel.juice.pop(W / 2, 120, `+${K.bonusTime}s`, { color: '#7dff9a', size: 22 }); score++; api.score(score); time += K.bonusTime; nColors = Math.min(COLS.length, nColors + 1); haptic('success'); sfx(880, .25, 'triangle', .06, 300); rack(); }
    },
    key(k, d) { if (d && (k === 'u' || k === 'Backspace') && undoStack.length) { tubes = undoStack.pop(); sel = -1; } },
  };
}

export default {
  id: 'ball-sort', title: 'Ball Sort', tag: 'Casual · Sort', retro: false, w: 360, h: 640, maxW: 1400, goal: 2, music: 'puzzle',
  hint: 'Tap a tube then another to pour onto the same colour or into an empty tube, and tap UNDO if a pour strands you.',
  make,
};

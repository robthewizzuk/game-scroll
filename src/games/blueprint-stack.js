import gs from '../gamescroll.js';
const { sfx } = gs.sound;
const { haptic } = gs.device;
const { clamp } = gs.util;
const { brick3d, BRICK_KEYS } = gs.bricks;
const { Feel } = gs.effects;
const { View, G, part, grp, flat } = gs.toon;

// Build the model on the blueprint. A brick slides back and forth along the top: tap to drop it.
// It falls straight down and lands on whatever is below. Fill the dotted outline: every cell inside
// scores, every brick sticking outside costs you, and gaps under a brick can't be filled later.
// Hit 60% to pass the plan. Three failed plans and the build is over.
const PLANS = [
  ['...##...', '..####..', '.######.', '.##..##.', '.##..##.', '.######.'],
  ['..####..', '.######.', '########', '########', '.##..##.', '.##..##.'],
  ['...##...', '..####..', '.######.', '...##...', '...##...', '..####..'],
  ['...##...', '..####..', '..####..', '..####..', '.######.', '##....##'],
  ['##.##.##', '########', '.######.', '.##..##.', '.##..##.', '.######.'],
  ['.....##.', '....###.', '.#######', '########', '.######.', '..####..'],
  ['#......#', '##....##', '########', '##.##.##', '########', '.######.'],
];
const COLS = 8, ROWS = 6;

let W = 176, H = 192;

function make(api) {
  const feel = new Feel({ pixel: true, sound: false, buzz: false });   // the game has its own sounds and buzzes
  const K = gs.tweak('Feel', {
    sweep: [3.6, 1.5, 8, 'brick sweep speed in columns per second'],
    pass: [60, 30, 95, 'percent of the plan needed to pass'],
  });
  let plan, grid, cur, x, dir, speed, drop, plans, lives, score, t, msg, result, dead, used, budget;
  const cell = () => Math.max(12, Math.min(26, Math.floor((W - 12) / COLS), Math.floor((H - 70) / (ROWS + 3))));
  const ox = () => (W - COLS * cell()) >> 1, floorY = () => H - 12;
  function newPlan() {
    plan = PLANS[(plans + Math.floor(Math.random() * 3)) % PLANS.length].map(r => [...r].map(ch => ch === '#'));
    grid = Array.from({ length: ROWS }, () => Array(COLS).fill(null)); used = 0;
    budget = plan.flat().filter(Boolean).length; speed = K.sweep + Math.min(4, plans * .4); result = null; next();
    msg = { txt: `PLAN ${plans + 1}`, l: 1 };
  }
  let v3, kindC = 0;
  function defKinds() {   // every brick width x colour defined up front (and again on resize), never during draw
    const C = cell(); if (!v3 || C === kindC) return; kindC = C;
    for (const w of [1, 2, 3, 4]) for (const col of BRICK_KEYS) v3.def('b' + w + col, () => brick3d(col, w * C, C, C * .9, C / 2));
  }
  function ensureView() {   // the lazy 3D scene is made from reset(), never on the draw path
    if (!v3) {
      v3 = new View({ bg: '#1c3c68', sun: [-.5, .9, .8], sunI: 2.4, amb: 1, sky: '#c0d8ff', ground: '#203050' });
      v3.add(part(G.box, '#2a5288', { sx: 2000, sy: 2000, sz: 2, z: -60, line: false }));
      for (let i = -10; i <= 10; i++) { v3.add(part(G.box, '#30588c', { sx: .6, sy: 2000, sz: 1, x: i * 16, z: -58.5, line: false })); v3.add(part(G.box, '#30588c', { sx: 2000, sy: .6, sz: 1, y: i * 16, z: -58.5, line: false })); }
      v3.def('ghost', () => part(G.box, flat('#a8d0ff', .18)));
      v3.def('bad', () => part(G.box, flat('#f84040', .35)));
      v3.def('aim', () => part(G.box, flat('#ffffff', .15)));
      v3.def('base', () => part(G.box, '#8c9098'));
    }
    defKinds();
  }
  function need(c, r) { return plan[ROWS - 1 - r][c]; }
  function fits(w) { for (let c0 = 0; c0 + w <= COLS; c0++) { const r = landRow(c0, w); if (r < ROWS && [...Array(w).keys()].every(i => need(c0 + i, r) && landRow(c0 + i, 1) === r)) return true; } return false; }
  function next() { const opts = [1, 2, 2, 3, 3, 4].filter(fits), w = opts.length && Math.random() < .85 ? opts[Math.random() * opts.length | 0] : [1, 2, 3, 4][Math.random() * 4 | 0]; cur = { w, col: BRICK_KEYS[Math.random() * BRICK_KEYS.length | 0] }; x = 0; dir = 1; }
  function landRow(c0, w) { let r = 0; for (let c = c0; c < c0 + w; c++) for (let rr = ROWS - 1; rr >= 0; rr--) if (grid[rr][c]) { r = Math.max(r, rr + 1); break; } return r; }
  function evaluate() {
    let good = 0, bad = 0, total = 0;
    for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) { if (need(c, r)) { total++; if (grid[r][c]) good++; } else if (grid[r][c]) bad++; }
    const pct = Math.max(0, Math.round((good - bad) / total * 100)); const pass = pct >= K.pass;
    score += Math.max(0, good - bad) + (pct === 100 ? 20 : 0); api.score(score);
    result = { pct, pass, t: 0 }; if (pass) { plans++; haptic('success'); sfx(pct === 100 ? 1040 : 880, .4, 'square', .05, 500); feel.win(W / 2, H * .5); } else { lives--; haptic('error'); sfx(150, .4, 'sawtooth', .05, -60); feel.juice.shake(4); }
  }
  const self = {
    reset() { ensureView(); plans = 0; lives = 3; score = 0; t = 0; dead = 0; drop = null; feel.clear(); newPlan(); },
    resize(w, h) { W = w; H = h; defKinds(); },
    update(dt) {
      feel.update(dt); t += dt; if (msg) { msg.l -= dt; if (msg.l <= 0) msg = null; }
      if (dead) { dead += dt; if (dead > 1.4) api.over(); return; }
      if (result) { result.t += dt; if (result.t > 1.8) { if (lives <= 0) { dead = .01; return; } newPlan(); } return; }
      if (drop) {
        drop.y -= dt * 28; if (drop.y <= drop.to) {
          const r = drop.to; if (r >= ROWS) { drop = null; evaluate(); return; }
          let outside = 0; for (let c = drop.c; c < drop.c + drop.w; c++) { grid[r][c] = drop.col; if (!need(c, r)) outside++; }
          haptic(outside ? 'medium' : 'light'); sfx(outside ? 200 : 400 + r * 60, .06, 'square', .05, outside ? -60 : 100);
          if (outside) feel.juice.burst(ox() + (drop.c + drop.w / 2) * cell(), floorY() - (r + .5) * cell(), { n: 6, speed: 60, life: .4, size: 2, color: '#f86060', gravity: 200 });
          drop = null; used++;
          const left = plan.flat().length && [...Array(ROWS).keys()].some(rr => [...Array(COLS).keys()].some(cc => need(cc, rr) && !grid[rr][cc] && landRow(cc, 1) <= rr));
          if (!left || used >= budget + 5) { evaluate(); return; }
          next();
        }
        return;
      }
      x += dir * speed * dt; if (x + cur.w > COLS) { x = COLS - cur.w; dir = -1; } if (x < 0) { x = 0; dir = 1; }
    },
    draw(c) {
      if (!v3) return;   // made in reset()
      const C = cell(), X = ox(), F = floorY(), v = v3, D = C * .9; v.side(W, H, 34, 0, H * .45); v.frame();
      const B = (w, col, x, y) => v.put('b' + w + col, v.sv(x, y, 0));
      for (let r = 0; r < ROWS; r++) for (let cc = 0; cc < COLS; cc++) if (need(cc, r) && !grid[r][cc]) v.put('ghost', v.sv(X + (cc + .5) * C, F - (r + .5) * C, 0), { s: C * .92, sz: D * .92 });
      v.put('base', v.sv(W / 2, F, 0), { sx: COLS * C + 8, sy: 8, sz: D + 8 });
      for (let r = 0; r < ROWS; r++) for (let cc = 0; cc < COLS; cc++) if (grid[r][cc]) { B(1, grid[r][cc], X + (cc + .5) * C, F - r * C); if (!need(cc, r)) v.put('bad', v.sv(X + (cc + .5) * C, F - (r + .5) * C, 0), { s: C * 1.02, sz: D * 1.02 }); }
      const topY = F - (ROWS + 2) * C;
      if (drop) B(drop.w, drop.col, X + (drop.c + drop.w / 2) * C, F - drop.y * C);
      else if (!result && !dead) {
        B(cur.w, cur.col, X + (x + cur.w / 2) * C, topY + C);
        const lc = clamp(Math.round(x), 0, COLS - cur.w), lr = landRow(lc, cur.w); v.put('aim', v.sv(X + (lc + cur.w / 2) * C, F - (lr + .5) * C, 0), { sx: cur.w * C, sy: C, sz: D });
      }
      feel.begin(c); v.render(c, W, H); feel.end(c, W, H);
      c.font = '6px "Press Start 2P", monospace'; c.fillStyle = '#102038'; c.fillRect(0, 0, W, 13);
      c.textAlign = 'left'; for (let i = 0; i < 3; i++) { c.fillStyle = i < lives ? '#f0c020' : '#304060'; c.fillRect(4 + i * 8, 4, 6, 5); }
      c.textAlign = 'right'; c.fillStyle = '#e0f0ff'; c.fillText(`BRICKS ${Math.max(0, budget + 5 - used)}`, W - 4, 10);
      c.textAlign = 'center';
      if (result) { c.fillStyle = '#000b'; c.fillRect(0, H * .3 - 12, W, 22); c.fillStyle = result.pass ? '#58e070' : '#f86060'; c.fillText(`${result.pct}% ${result.pct === 100 ? 'PERFECT!' : result.pass ? 'PASSED' : 'REJECTED'}`, W / 2, H * .3 + 2); }
      if (msg) { c.fillStyle = '#e0f0ff'; c.fillText(msg.txt, W / 2, 24); }
      if (dead) { c.fillStyle = '#000b'; c.fillRect(0, H / 2 - 9, W, 14); c.fillStyle = '#f86060'; c.fillText('BUILD OVER', W / 2, H / 2); }
      if (t < 7 && !msg && !result) { c.fillStyle = '#e0f0ff'; c.fillText('TAP DROP · SWIPE UP SKIP', W / 2, 24); }
    },
    down(px, py, id) { this._sw = { y: py ?? 0, skip: false, id }; },
    move(px, py, p, id) { if (p && this._sw && (id === undefined || this._sw.id === undefined || id === this._sw.id) && !this._sw.skip && py - this._sw.y < -24) { this._sw.skip = true; if (!dead && !result && !drop) { used++; if (used >= budget + 5) { evaluate(); return; } next(); sfx(300, .05, 'square', .03, 300); haptic('tick'); } } },
    up(px, py, id) { const sw = this._sw; if (sw && id !== undefined && sw.id !== undefined && id !== sw.id) return; this._sw = null; if (sw && sw.skip) return; self.drop(); },
    drop() {
      if (dead || result || drop) return;
      const c0 = clamp(Math.round(x), 0, COLS - cur.w), to = landRow(c0, cur.w);
      drop = { c: c0, w: cur.w, col: cur.col, y: ROWS + 2, to }; sfx(600, .03, 'square', .03);
    },
    key(k, d) { if (d && (k === ' ' || k === 'ArrowDown')) self.drop(); if (d && k === 'ArrowUp' && !result && !drop) { used++; if (used >= budget + 5) evaluate(); else next(); } },
  };
  return self;
}

export default {
  id: 'blueprint-stack', title: 'Blueprint Stack', tag: 'Bricks · Puzzle', retro: true, era: 'console', pal: 'teal', w: 176, h: 192, maxW: 260, maxH: 320, goal: 40, music: 'puzzle',   // two good plans (~20-25 each) reach the goal inside a minute
  hint: 'A brick slides along the top: tap to drop it. Fill the dotted blueprint. Cells inside score, bricks outside cost you, and holes under a brick can\'t be filled later. Swipe up to skip a brick that won\'t fit (it still uses one up). Score 60% or better to pass. Three rejected plans and the build is over.',
  make,
};

// Mini Sudoku: quick 4x4 number grids against the clock. Every row, column and 2x2 box needs 1, 2, 3
// and 4 once each. Tap an empty square, then tap a number. Clashes light up red. Each solved grid adds
// time, and the grids give fewer clues as you go.
import gs from '../gamescroll.js';
const { Feel } = gs.effects;
const { C16 } = gs.palettes;
const { text } = gs.pixel;
const { haptic } = gs.device;
const { sfx, notes } = gs.sound;
const { Puzzle } = gs.solve;

const K = C16;

function make(api) {
  let W = 160, H = 176;
  const KN = gs.tweak('Feel', {
    startTime: [90, 30, 180, 'seconds on the clock at the start'],
    solveBonus: [15, 0, 30, 'seconds added per solved grid'],
    maxTime: [120, 60, 240, 'most seconds the clock can hold'],
    hintCost: [5, 0, 15, 'seconds a hint costs'],
    startClues: [8, 4, 12, 'clues on the first grids'],
    minClues: [4, 4, 12, 'fewest clues on later grids'],
  });
  const feel = new Feel({ pixel: true });
  const puzzle = new Puzzle();
  for (let i = 0; i < 16; i++) puzzle.cell(i, [1, 2, 3, 4]);
  for (let r = 0; r < 4; r++) { puzzle.allDiff([0, 1, 2, 3].map(c => r * 4 + c)); puzzle.allDiff([0, 1, 2, 3].map(k => k * 4 + r)); }
  for (let br = 0; br < 4; br += 2) for (let bc = 0; bc < 4; bc += 2) puzzle.allDiff([br * 4 + bc, br * 4 + bc + 1, (br + 1) * 4 + bc, (br + 1) * 4 + bc + 1]);
  let sol, grid, given, sel, time, solved, score, t, banner, ended, cluesRec, hintUsed;
  const CS = () => Math.min(28, Math.floor((H - 70) / 4)), GX = () => Math.round(W / 2 - CS() * 2), GY = 22;
  const btn = i => { const bw = Math.floor((W - 20) / 4); return [10 + i * bw, H - 30, bw - 4, 22]; };

  function ok(g, i, v) {
    const r = i >> 2, c = i & 3, br = r & 2, bc = c & 2;
    for (let k = 0; k < 4; k++) { if (k !== c && g[r * 4 + k] === v) return false; if (k !== r && g[k * 4 + c] === v) return false; }
    for (let a = br; a < br + 2; a++) for (let b = bc; b < bc + 2; b++) if ((a !== r || b !== c) && g[a * 4 + b] === v) return false;
    return true;
  }
  function newGrid() {
    const seed = (Math.random() * 1e9) | 0, full = puzzle.solve({ rng: seed }).solution;
    sol = Array.from({ length: 16 }, (_, i) => full[i]);
    const want = Math.max(KN.minClues, KN.startClues - Math.floor(solved / 2));
    cluesRec = puzzle.carve(full, { rng: seed + 1, grade: 'easy', keep: want });
    grid = Array.from({ length: 16 }, (_, i) => cluesRec[i] || 0);
    given = grid.map(Boolean); sel = given.indexOf(false); hintUsed = false;
  }
  function useHint() {
    if (hintUsed || banner) return;
    const moves = {}; for (let i = 0; i < 16; i++) if (grid[i] && !given[i]) moves[i] = grid[i];
    const h = puzzle.hint(cluesRec, moves); if (!h || h.id == null) return;
    hintUsed = true; time = Math.max(1, time - KN.hintCost);
    sel = +h.id; grid[sel] = 0; put(h.value);
  }
  const clash = i => grid[i] && !ok(grid, i, grid[i]);

  return {
    reset() { time = KN.startTime; solved = 0; score = 0; t = 0; banner = null; ended = false; feel.clear(); newGrid(); },
    resize(w, h) { W = w; H = h; },
    update(dt) {
      feel.update(dt); if (feel.frozen) return;
      t += dt;
      if (banner) { banner.l -= dt; if (banner.l <= 0) { banner = null; newGrid(); } return; }
      time -= dt;
      if (time <= 0 && !ended) { ended = true; time = 0; feel.lose(); api.over(); }
    },
    draw(c) {
      c.fillStyle = K[14]; c.fillRect(0, 0, W, H);
      const cs = CS(), gx = GX();
      feel.begin(c);
      c.fillStyle = K[0]; c.fillRect(gx - 2, GY - 2, cs * 4 + 4, cs * 4 + 4);
      for (let i = 0; i < 16; i++) {
        const r = i >> 2, col = i & 3, x = gx + col * cs + (col >= 2 ? 1 : 0), y = GY + r * cs + (r >= 2 ? 1 : 0);
        c.fillStyle = i === sel ? K[4] : given[i] ? K[13] : K[1]; c.fillRect(x, y, cs - 1, cs - 1);
        if (grid[i]) text(c, String(grid[i]), x + Math.floor(cs / 2), y + Math.floor(cs / 2) - 5, { font: 'big', align: 'center', color: clash(i) ? K[2] : given[i] ? K[0] : K[8] });
      }
      feel.end(c, W, H);
      for (let i = 0; i < 4; i++) { const [x, y, w, h] = btn(i); c.fillStyle = K[8]; c.fillRect(x, y, w, h); c.fillStyle = K[7]; c.fillRect(x, y, w, 2); text(c, String(i + 1), x + Math.floor(w / 2), y + 7, { font: 'big', align: 'center', color: K[1] }); }
      // clock
      c.fillStyle = K[13]; c.fillRect(4, 4, 40, 6); c.fillStyle = time < 15 ? K[2] : K[5]; c.fillRect(4, 4, Math.round(40 * Math.min(1, time / KN.maxTime)), 6);
      if (!hintUsed) { c.fillStyle = K[8]; c.fillRect(Math.round(W / 2) - 9, 2, 18, 12); text(c, '?', W / 2, 4, { align: 'center', color: K[1] }); }
      text(c, `${solved}`, W - 4, 3, { align: 'right', color: K[0] });
      if (banner) { c.fillStyle = K[0]; c.fillRect(0, Math.round(H * .35), W, 22); text(c, banner.txt, W / 2, Math.round(H * .35) + 7, { font: 'big', align: 'center', color: K[4] }); }
      else if (solved === 0 && t < 6) text(c, '1-4 ONCE IN EVERY ROW, COLUMN, BOX', W / 2, H - 40, { align: 'center', color: K[0], font: 'small' });
    },
    down(x, y) {
      if (banner) return;
      if (!hintUsed && Math.abs(x - W / 2) <= 12 && y >= 0 && y <= 16) return useHint();
      const cs = CS(), gx = GX(), col = Math.floor((x - gx) / cs), r = Math.floor((y - GY) / cs);
      if (col >= 0 && col < 4 && r >= 0 && r < 4) { const i = r * 4 + col; if (!given[i]) { sel = i; sfx(700, .03, 'square', .02); haptic('tick'); } return; }
      for (let i = 0; i < 4; i++) { const [bx, by, w, h] = btn(i); if (x >= bx && x <= bx + w && y >= by - 4 && y <= by + h + 4) return put(i + 1); }
    },
    key(k, d) {
      if (!d || banner) return;
      if (k >= '1' && k <= '4') return put(+k);
      const mv = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -4, ArrowDown: 4 }[k]; if (mv) { let n = sel; for (let s = 0; s < 16; s++) { n = (n + mv + 16) % 16; if (!given[n]) break; } sel = n; }
    },
  };

  function put(v) {
    if (sel < 0 || given[sel]) return;
    grid[sel] = grid[sel] === v ? 0 : v; sfx(400 + v * 100, .04, 'square', .03); haptic('light');
    if (clash(sel)) { haptic('warning'); sfx(150, .1, 'square', .03); }
    // move to the next empty square
    if (grid[sel]) { const nx = grid.findIndex((g, i) => !g && !given[i]); if (nx >= 0) sel = nx; }
    if (grid.every((g, i) => g && !clash(i))) {
      solved++; const pts = 3 + Math.floor(time / 30); score += pts; api.score(score); time = Math.min(KN.maxTime, time + KN.solveBonus);
      notes('C5 E5 G5 C6', { len: .05 }); feel.win(W / 2, H / 2); haptic('success');
      banner = { txt: `SOLVED +${pts}`, l: 1 };
    }
  }
}

/** @type {import('../gamescroll.js').GameDef} */
export default {
  id: 'mini-sudoku',
  title: 'Mini Sudoku',
  tag: 'Color · Logic',
  retro: true, era: 'color', pal: 'lemon',
  w: 160, h: 176, maxW: 220, maxH: 240,
  music: 'puzzle',
  goal: 30,
  hint: 'Fill the 4x4 grid so 1 to 4 appear once in every row, column and box. Tap a square, then a number. Each solve adds time.',
  make,
};

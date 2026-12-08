import gs from '../gamescroll.js';
const { sfx } = gs.sound;
const { haptic } = gs.device;
const { PAL } = gs.palettes;
const { Feel } = gs.effects;
const { text } = gs.pixel;

// Flood the board from the top-left corner: pick a shade and your area swallows every touching tile of it.
// Fill the whole board within the move limit.
const R = PAL.mint, W = 160, H = 160, N = 10, CS = 12, OX = 20, OY = 16, K = 4;

function make(api) {
  const feel = new Feel({ pixel: true, sound: false, buzz: false });   // the game has its own sounds and buzzes
  const KN = gs.tweak('Feel', {
    slack: [3, 0, 6, 'extra moves over the greedy solution on the first boards'],
    winBonus: [50, 0, 150, 'points for finishing a board, plus 20 per unused move'],
  });
  let g, moves, limit, score, t, win, boards, mineSize, gains;
  function region(grid) { const c = grid[0], seen = new Set([0]), st = [0]; while (st.length) { const k = st.pop(), x = k % N, y = k / N | 0; for (const [nx, ny] of [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]]) { if (nx < 0 || ny < 0 || nx >= N || ny >= N) continue; const kk = ny * N + nx; if (!seen.has(kk) && grid[kk] === c) { seen.add(kk); st.push(kk); } } } return seen; }
  function apply(grid, col) { const r = region(grid), out = grid.slice(); for (const k of r) out[k] = col; return out; }
  function greedy(grid) { let n = 0; while (region(grid).size < N * N && n < 60) { let best = null, bs = -1; for (let col = 0; col < K; col++) { if (col === grid[0]) continue; const s = region(apply(grid, col)).size; if (s > bs) { bs = s; best = col; } } grid = apply(grid, best); n++; } return n; }
  function refresh() { mineSize = region(g).size; gains = [0, 1, 2, 3].map(col => col === g[0] ? 0 : region(apply(g, col)).size - mineSize); }   // cached per move, not per frame
  function build() { g = Array.from({ length: N * N }, () => Math.random() * 4 | 0); limit = greedy(g.slice()) + Math.max(0, KN.slack - (boards >> 1)); moves = 0; win = 0; refresh(); }
  const tile = (c, X, Y, col, s = CS) => { c.fillStyle = R[col]; c.fillRect(X, Y, s, s); if (col === 3) { c.fillStyle = R[2]; c.fillRect(X, Y, s, 1); c.fillRect(X, Y, 1, s); } if (col === 1) { c.fillStyle = R[2]; c.fillRect(X + s / 2 - 1, Y + s / 2 - 1, 2, 2); } };
  return {
    reset() { score = 0; boards = 0; t = 0; feel.clear(); build(); },
    update(dt) { feel.update(dt); t += dt; if (win) { win += dt; if (win > .6) { boards++; build(); } } },
    fx(dt) { feel.update(dt); },
    draw(c) {
      c.fillStyle = R[3]; c.fillRect(0, 0, W, H);
      feel.begin(c);
      for (let i = 0; i < N * N; i++) tile(c, OX + (i % N) * CS, OY + (i / N | 0) * CS, g[i]);
      if ((t * 3 | 0) % 2) { c.strokeStyle = R[0]; c.lineWidth = 1; c.strokeRect(OX - .5, OY - .5, CS + 1, CS + 1); }
      for (let col = 0; col < K; col++) { const X = 20 + col * 32, Y = 140; c.fillStyle = R[0]; c.fillRect(X - 1, Y - 1, 26, 18); c.fillStyle = R[col]; c.fillRect(X, Y, 24, 16); if (col === 3) { c.fillStyle = R[2]; c.fillRect(X, Y, 24, 1); c.fillRect(X, Y, 1, 16); } if (col === 1) { c.fillStyle = R[2]; c.fillRect(X + 11, Y + 7, 2, 2); } if (col !== g[0]) text(c, `+${gains[col]}`, X + 12, Y + 5, { align: 'center', color: col === 0 ? R[3] : R[0] }); if (col === g[0]) { c.fillStyle = R[0]; c.fillRect(X + 10, Y - 5, 4, 3); } }
      feel.end(c, W, H);
      text(c, `${moves}/${limit}`, 4, 2, { color: R[0] }); text(c, `${mineSize}%`, W - 4, 2, { align: 'right', color: R[0] });
    },
    down(x, y) {
      if (win || y < 136 || y >= 158) return; const col = Math.floor((x - 20) / 32); if (col < 0 || col >= K || x - 20 - col * 32 >= 24 || col === g[0]) return;
      const before = mineSize; g = apply(g, col); moves++; refresh(); const after = mineSize; score += after - before; api.score(score); haptic(after - before > 8 ? 'light' : 'tick'); sfx(300 + after * 4, .05, 'square', .03);
      if (after === N * N) { win = .001; score += (limit - moves) * 20 + KN.winBonus; api.score(score); haptic('success'); sfx(880, .3, 'square', .05, 300); feel.juice.burst(OX + N * CS / 2, OY + N * CS / 2, { n: 24, speed: 80, life: .6, size: 3, color: [R[0], R[1], R[2]] }); }
      else if (moves >= limit) { haptic('error'); sfx(150, .5, 'sawtooth', .05, -60); feel.juice.shake(5); api.over(); }
    },
    key(k, d) { if (d && '1234'.includes(k)) this.down(20 + (+k - 1) * 32 + 4, 145); },
  };
}

export default {
  id: 'colour-flood', title: 'Colour Flood', tag: 'Pocket · Puzzle', retro: true, w: W, h: H, pal: 'mint', goal: 250, music: 'puzzle',
  hint: 'Tap a shade to flood your top-left area into every touching tile of it and fill the board within the move limit.',
  make,
};

import gs from '../gamescroll.js';
const { sfx } = gs.sound;
const { haptic } = gs.device;
const { PAL } = gs.palettes;
const { Feel } = gs.effects;
const { Ready } = gs.rounds;
const { text } = gs.pixel;

// Picture logic: the numbers say how many filled squares run in a row or column, in order. Fill the grid to match.
const R = PAL.mono, W = 160, H = 160, N = 5, CS = 18, OX = 58, OY = 54;

const PICS = [
  '0101011111111110111000100', '0010000110111111111100100', '1000111011111111010100100',
  '0111010001100011000111110', '0010001110111110010000100', '1010101010111110101010101',
  '0111001010100010101001110', '0010001010111110101001010',
];
function make(api) {
  const K = gs.tweak('Feel', {
    startTime: [75, 30, 120, 1, 'seconds on the clock at the start'],
    bonusTime: [20, 5, 40, 1, 'seconds added per solved picture'],
    holdSolved: [1, .5, 2, .1, 'seconds the solved picture stays on screen'],
  });
  const feel = new Feel({ pixel: true, sound: false, buzz: false });   // the game has its own sounds and buzzes
  const ready = new Ready({ eat: false });
  let sol, fill, rowC, colC, time, score, t, flash, order, solved;
  const runs = a => { const out = []; let n = 0; for (const v of a) { if (v) n++; else if (n) { out.push(n); n = 0; } } if (n) out.push(n); return out.length ? out : [0]; };
  function newPuzzle() {
    if (!order || !order.length) order = PICS.map((_, i) => i).sort(() => Math.random() - .5);
    let bits = PICS[order.pop()].split('').map(Number);
    if (Math.random() < .5) bits = bits.map((_, i) => bits[(i / N | 0) * N + (N - 1 - i % N)]);
    sol = bits;
    fill = Array(N * N).fill(0);
    rowC = [...Array(N)].map((_, y) => runs(sol.slice(y * N, y * N + N)));
    colC = [...Array(N)].map((_, x) => runs([...Array(N)].map((_, y) => sol[y * N + x])));
  }
  const ok = () => [...Array(N)].every((_, y) => runs(fill.slice(y * N, y * N + N)).join() === rowC[y].join()) && [...Array(N)].every((_, x) => runs([...Array(N)].map((_, y) => fill[y * N + x])).join() === colC[x].join());
  return {
    reset() { time = K.startTime; score = 0; t = 0; flash = 0; order = null; solved = 0; feel.clear(); ready.reset(); newPuzzle(); },
    update(dt) { feel.update(dt); t += dt; flash = Math.max(0, flash - dt);
      if (solved > 0) { solved -= dt; if (solved <= 0) newPuzzle(); return; }
      if (!ready.update(dt)) return;
      time -= dt;
      if (time <= 0) { haptic('warning'); feel.juice.shake(4); return api.over(); } },
    fx(dt) { feel.update(dt); },
    draw(c) {
      c.fillStyle = R[3]; c.fillRect(0, 0, W, H);
      feel.begin(c);
      rowC.forEach((r, y) => text(c, r.join(' '), OX - 4, OY + y * CS + 6, { color: R[0], align: 'right' }));
      colC.forEach((col, x) => col.forEach((v, i) => text(c, String(v), OX + x * CS + CS / 2, OY - 10 - (col.length - 1 - i) * 8, { color: R[0], align: 'center' })));
      for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
        const X = OX + x * CS, Y = OY + y * CS; c.fillStyle = R[1]; c.fillRect(X, Y, CS, CS); c.fillStyle = R[3]; c.fillRect(X + 1, Y + 1, CS - 2, CS - 2);
        if (fill[y * N + x]) { c.fillStyle = R[0]; c.fillRect(X + 2, Y + 2, CS - 4, CS - 4); }
      }
      c.fillStyle = R[0]; c.fillRect(OX + 2 * CS + CS - 1, OY, 1, N * CS); c.fillRect(OX, OY + 2 * CS + CS - 1, N * CS, 1);
      feel.end(c, W, H);
      c.fillStyle = R[1]; c.fillRect(8, 150, 144, 3); c.fillStyle = time < 10 && (t * 4 | 0) % 2 ? R[1] : R[0]; c.fillRect(8, 150, 144 * Math.min(1, time / K.startTime), 3);
      text(c, `#${score + 1}`, 4, 4, { color: R[1] });
      if (flash > 0) { c.globalAlpha = flash * .35; c.fillStyle = R[0]; c.fillRect(OX, OY, N * CS, N * CS); c.globalAlpha = 1; }
      ready.draw(c, W, H, { text: 'TAP A SQUARE', pixel: true, color: R[0], y: 30 });
    },
    down(x, y) {
      ready.go(); if (solved > 0) return;
      const cx = Math.floor((x - OX) / CS), cy = Math.floor((y - OY) / CS); if (cx < 0 || cy < 0 || cx >= N || cy >= N) return;
      fill[cy * N + cx] ^= 1; haptic('tick'); sfx(fill[cy * N + cx] ? 500 : 300, .03, 'square', .02);
      if (ok()) { score++; api.score(score); time += K.bonusTime; flash = .5; solved = K.holdSolved; haptic('success'); sfx(880, .25, 'square', .05, 300); feel.juice.burst(OX + N * CS / 2, OY + N * CS / 2, { n: 18, speed: 70, life: .55, size: 2, color: [R[0], R[1]] }).pop(OX + N * CS / 2, OY - 14, '+20S', { color: R[0], size: 6 }); }
    },
  };
}

export default {
  id: 'picture-logic', title: 'Picture Logic', tag: 'Pocket · Logic', retro: true, w: W, h: H, pal: 'mono', goal: 2, music: 'puzzle',
  hint: 'Each number is a run of filled squares in that row or column. Tap squares to fill them until every clue fits.',
  make,
};

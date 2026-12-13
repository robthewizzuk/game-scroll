import gs from '../gamescroll.js';
const { sfx } = gs.sound;
const { haptic } = gs.device;
const { PAL } = gs.palettes;
const { Feel } = gs.effects;

// Fence off the field. Drag to move; leaving claimed ground draws a line. Get back to claimed ground to fill the area
// the spark is NOT in. If the spark touches your line, you're out. Claim 75% to clear the level.
const R = PAL.rose, W = 160, H = 160, S = 2, GW = 76, GH = 70, OX = 4, OY = 16, TARGET = .75;

function make(api) {
  const K = gs.tweak('Feel', { step: [.028, .015, .06, 'seconds per grid step'] });
  const feel = new Feel({ pixel: true, sound: false, buzz: false });   // the game has its own sounds and buzzes
  const field = document.createElement('canvas');
  field.width = GW * S; field.height = GH * S;
  const paint = field.getContext('2d');
  const seen = new Uint8Array(GW * GH), stack = new Int32Array(GW * GH);
  const offsets = [1, -1, GW, -GW];
  let origin, g, px, py, dir, drawing, sparks, level, claimed, score, t, dead, moveT, held;
  function out() { haptic('error'); sfx(120, .5, 'sawtooth', .05, -60); feel.juice.shake(4).burst(OX + px * S, OY + py * S, { n: 12, speed: 60, life: .5, size: 2, color: [R[3], R[2]] }); return api.over(); }
  const at = (x, y) => (x < 0 || y < 0 || x >= GW || y >= GH) ? 1 : g[y * GW + x];
  function newLevel() {
    g = new Uint8Array(GW * GH);
    paint.fillStyle = R[2]; paint.fillRect(0, 0, field.width, field.height);
    paint.fillStyle = R[0]; paint.fillRect(S, S, field.width - 2 * S, field.height - 2 * S);
    for (let x = 0; x < GW; x++) { g[x] = 1; g[(GH - 1) * GW + x] = 1; } for (let y = 0; y < GH; y++) { g[y * GW] = 1; g[y * GW + GW - 1] = 1; }
    px = GW >> 1; py = GH - 1; drawing = false; dir = null; claimed = 0;
    sparks = Array.from({ length: Math.min(4, level) }, () => ({ x: 20 + Math.random() * 36, y: 15 + Math.random() * 30, vx: (Math.random() < .5 ? -1 : 1) * (14 + level * 3), vy: (Math.random() < .5 ? -1 : 1) * (12 + level * 3) }));
  }
  function close() {
    seen.fill(0);
    let count = 0;
    for (const s of sparks) {
      const k = (s.y | 0) * GW + (s.x | 0);
      if (!g[k] && !seen[k]) { seen[k] = 1; stack[count++] = k; }
    }
    // The solid border keeps all four neighbours in range.
    while (count) {
      const k = stack[--count];
      for (const offset of offsets) {
        const j = k + offset;
        if (!g[j] && !seen[j]) { seen[j] = 1; stack[count++] = j; }
      }
    }
    let got = 0;
    paint.fillStyle = R[2];
    for (let k = 0; k < g.length; k++) {
      if (g[k] === 1 || seen[k]) continue;
      if (!g[k]) got++;
      g[k] = 1;
      paint.fillRect((k % GW) * S, (k / GW | 0) * S, S, S);
    }
    let n = 0; for (const v of g) if (v === 1) n++; claimed = n / g.length;
    const pts = Math.round(got / 10); score += pts; api.score(score); haptic(got > 300 ? 'medium' : 'light'); sfx(400 + Math.min(600, got), .15, 'square', .04, 200);
    if (pts) feel.juice.pop(Math.min(W - 24, Math.max(24, OX + px * S)), Math.max(30, OY + py * S - 6), `+${pts}`, { color: R[3], size: 6 });
    if (claimed >= TARGET) { level++; score += 50; api.score(score); haptic('success'); sfx(880, .3, 'square', .05, 400); feel.juice.burst(W / 2, 86, { n: 20, speed: 80, life: .6, size: 2, color: [R[3], R[2]] }).pop(W / 2, 80, 'CLEAR +50', { color: R[3], size: 8 }); newLevel(); }
  }
  return {
    reset() { level = 1; score = 0; t = 0; dead = 0; moveT = 0; held = false; origin = null; feel.clear(); newLevel(); },
    update(dt) {
      feel.update(dt); t += dt;
      for (const s of sparks) {
        let nx = s.x + s.vx * dt, ny = s.y + s.vy * dt;
        if (at(nx | 0, s.y | 0) === 1) { s.vx = -s.vx; nx = s.x; } if (at(nx | 0, ny | 0) === 1) { s.vy = -s.vy; ny = s.y; }
        s.x = nx; s.y = ny;
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (at((s.x | 0) + dx, (s.y | 0) + dy) === 2) return out();
        if (drawing && Math.abs(s.x - px) < 1.5 && Math.abs(s.y - py) < 1.5) return out();
      }
      moveT -= dt;
      if (held && dir && moveT <= 0) {
        moveT = K.step; const nx = px + dir[0], ny = py + dir[1];
        if (nx < 0 || ny < 0 || nx >= GW || ny >= GH) return; const v = g[ny * GW + nx];
        if (v === 2) return;
        if (v === 0) { if (!drawing && g[py * GW + px] === 1) drawing = true; g[ny * GW + nx] = 2; paint.fillStyle = R[3]; paint.fillRect(nx * S, ny * S, S, S); px = nx; py = ny; }
        else { px = nx; py = ny; if (drawing) { drawing = false; close(); } }
      }
    },
    fx(dt) { dead += dt; feel.update(dt); },
    draw(c) {
      c.fillStyle = R[0]; c.fillRect(0, 0, W, H);
      feel.begin(c);
      c.drawImage(field, OX, OY);
      c.fillStyle = R[1]; for (let i = 0; i < 30; i++) { const x = (i * 37) % GW, y = (i * 53) % GH; if (!g[y * GW + x]) c.fillRect(OX + x * S, OY + y * S, 1, 1); }
      for (const s of sparks) { c.fillStyle = (t * 10 | 0) % 2 ? R[3] : R[1]; c.fillRect(OX + (s.x | 0) * S - 2, OY + (s.y | 0) * S - 2, 5, 5); c.fillStyle = R[3]; c.fillRect(OX + (s.x | 0) * S, OY + (s.y | 0) * S - 4, 1, 9); c.fillRect(OX + (s.x | 0) * S - 4, OY + (s.y | 0) * S, 9, 1); }
      if (!dead || (dead * 10 | 0) % 2) { c.fillStyle = R[3]; c.fillRect(OX + px * S - 2, OY + py * S - 2, 6, 6); c.fillStyle = R[0]; c.fillRect(OX + px * S, OY + py * S, 2, 2); }
      feel.end(c, W, H);
      c.fillStyle = R[1]; c.fillRect(OX, 4, 152, 4); c.fillStyle = R[3]; c.fillRect(OX, 4, 152 * claimed / TARGET > 152 ? 152 : 152 * claimed / TARGET, 4);
      if (level === 1 && !dir && !drawing && !score) gs.pixel.text(c, 'DRAG TO CLAIM', OX, 10, { color: R[3] });
      gs.pixel.text(c, Math.round(claimed * 100) + '%', W - 4, 10, { align: 'right', color: R[3] });
    },
    down(x, y) { held = true; origin = { x, y }; },
    move(x, y, p) { if (!p || !origin) return; const dx = x - origin.x, dy = y - origin.y; if (Math.max(Math.abs(dx), Math.abs(dy)) > 4) { dir = Math.abs(dx) > Math.abs(dy) ? [Math.sign(dx), 0] : [0, Math.sign(dy)]; origin = { x, y }; } },
    up() { origin = null; held = false; },
    key(k, d) { const m = { ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] }[k]; if (m) { dir = m; held = d; } },
  };
}

export default {
  id: 'territory-claim', title: 'Territory Claim', tag: 'Pocket · Arcade', retro: true, w: W, h: H, pal: 'rose', goal: 60,
  music: 'chase',
  hint: 'Drag across open ground and return to the border to claim land without letting sparks touch your trail.',
  make,
};

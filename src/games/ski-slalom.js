import gs from '../gamescroll.js';
const { sfx } = gs.sound;
const { tilt, calibrateTilt, want, haptic } = gs.device;
const { clamp, rnd } = gs.util;
const { Feel } = gs.effects;
const { Ready } = gs.rounds;
const { approach } = gs.juice;

// Ski downhill through the gates. Drag left and right to carve (or tilt the phone).
// Every gate cleared speeds you up. Miss three gates or hit a tree and the run ends.
const H = 640, SY = 170;

function make(api) {
  let W = 360;   // wide screens get a wider slope; a fold mid-run keeps everything round the skier
  want('motion');
  const feel = new Feel({ sound: false, buzz: false });   // the game has its own sounds and buzzes
  const ready = new Ready({ eat: false, text: 'Touch to push off' });   // stands at the top until the first touch
  const K = gs.tweak('Feel', {
    start: [230, 100, 400, 1, 'starting downhill speed'],
    top: [520, 300, 900, 1, 'top speed for the first 20 gates'],
    late: [2, 0, 10, 1, 'extra top speed per gate past 20'],
    gain: [9, 0, 30, 1, 'speed gained per cleared gate'],
    gap: [130, 80, 180, 1, 'first gate width'],
    minGap: [72, 40, 130, 1, 'narrowest gate width'],
    spacing: [280, 150, 400, 1, 'first distance between gates'],
    minSpacing: [190, 100, 280, 1, 'closest distance between gates'],
    steer: [4, 1, 10, 'how hard steering pulls toward the target'],
    maxVx: [320, 100, 600, 1, 'fastest sideways speed'],
  });
  let sk, gates, trees, speed, dist, nextGate, nextTree, score, missed, t, drag, keyX, track, snow, crash, gateN;
  return {
    resize(w) {
      const dx = (w - W) / 2, sx = w / W; W = w; if (!sk) return;
      sk.x += dx; for (const o of gates) o.x += dx; for (const o of trees) o.x += dx; for (const o of track) o.x += dx; for (const f of snow) f.x *= sx; if (drag) drag.x += dx; if (keyX != null) keyX = keyX > 0 ? W : 0;
      for (const g of gates) g.x = clamp(g.x, g.gap / 2 + 24, W - g.gap / 2 - 24); for (const tr of trees) tr.x = clamp(tr.x, 10, W - 10);   // a fold back: nothing left off the edge
    },
    reset() {
      calibrateTilt(); sk = { x: W / 2, vx: 0, ang: 0 }; gates = []; trees = []; speed = K.start; dist = 0; nextGate = 300; nextTree = 100; score = 0; missed = 0; t = 0; drag = null; keyX = null; track = []; crash = null; gateN = 0; feel.clear(); ready.reset();
      snow = [...Array(40)].map(() => ({ x: rnd(0, W), y: rnd(0, H) }));
    },
    fx(dt) { feel.update(dt); },
    update(dt) {
      feel.update(dt); if (!ready.update(dt)) return;
      t += dt; const dy = speed * dt; dist += dy;
      // steering target
      let target = sk.x; const tl = tilt();
      if (drag) target = drag.x; else if (keyX != null) target = keyX; else if (tl) target = sk.x + tl.x * 160;
      const want_vx = clamp((target - sk.x) * K.steer, -K.maxVx, K.maxVx); sk.vx = approach(sk.vx, want_vx, 5, dt); sk.x = clamp(sk.x + sk.vx * dt, 14, W - 14);
      sk.ang = clamp(sk.vx / K.maxVx, -1, 1);
      track.push({ x: sk.x, y: SY }); for (const p of track) p.y -= dy; track = track.filter(p => p.y > -10);
      for (const s of snow) { s.y -= dy * .2; if (s.y < 0) { s.y += H; s.x = rnd(0, W); } }
      nextGate -= dy; nextTree -= dy;
      if (nextGate <= 0) {
        const gap = Math.max(K.minGap, K.gap - gateN * 2.5), prev = gates.length ? gates[gates.length - 1].x : W / 2;
        const x = clamp(prev + rnd(-150, 150), gap / 2 + 24, W - gap / 2 - 24);
        gates.push({ x, y: H + 30, gap, red: gateN % 2 === 0, done: false }); gateN++; nextGate = Math.max(K.minSpacing, K.spacing - gateN * 3);
      }
      if (nextTree <= 0) {
        nextTree = rnd(50, 120); const x = rnd(10, W - 10);
        if (!gates.some(g => Math.abs(g.y - (H + 30)) < 60 && Math.abs(g.x - x) < g.gap)) trees.push({ x, y: H + 30, r: rnd(12, 18) });
      }
      for (const g of gates) {
        g.y -= dy;
        if (!g.done && g.y < SY) {
          g.done = true;
          if (Math.abs(sk.x - g.x) < g.gap / 2) { score++; api.score(score); speed = Math.min(K.top + Math.max(0, score - 20) * K.late, speed + K.gain); g.ok = true; haptic('light'); sfx(g.red ? 700 : 880, .08, 'triangle', .05, 120); feel.juice.burst(sk.x, SY, { n: 8, speed: 130, life: .35, size: 3, color: [g.red ? '#ff4060' : '#3d6bff', '#ffffff'] }); }
          else { missed++; g.ok = false; haptic('warning'); sfx(200, .2, 'square', .04, -60); feel.juice.shake(5); if (missed >= 3) { crash = 'gates'; return api.over(); } }
        }
      }
      for (const tr of trees) { const py = tr.y; tr.y -= dy; if (Math.abs(tr.x - sk.x) < tr.r * .6 + 6 && tr.y < SY + 10 && py > SY - 10) { crash = 'tree'; haptic('heavy'); sfx(90, .4, 'square', .06, -30); feel.juice.shake(10).burst(sk.x, SY, { n: 22, speed: 220, life: .5, size: 4, color: ['#ffffff', '#dfe9f7', '#2f7a4c'] }); return api.over(); } }
      gates = gates.filter(g => g.y > -40); trees = trees.filter(tr => tr.y > -40);
    },
    draw(c) {
      c.fillStyle = '#f4f8ff'; c.fillRect(0, 0, W, H);
      feel.begin(c);
      c.fillStyle = '#dfe9f7'; for (const s of snow) c.fillRect(s.x, s.y, 3, 2);
      c.strokeStyle = '#c4d4ea'; c.lineWidth = 3; c.beginPath(); for (const [i, p] of track.entries()) { if (i) c.lineTo(p.x - 4, p.y); else c.moveTo(p.x - 4, p.y); } c.stroke();
      c.beginPath(); for (const [i, p] of track.entries()) { if (i) c.lineTo(p.x + 4, p.y); else c.moveTo(p.x + 4, p.y); } c.stroke();
      for (const g of gates) {
        const col = g.red ? '#ff4060' : '#3d6bff';
        if (g.ok === false) c.globalAlpha = .35;
        for (let s = -1; s <= 1; s += 2) { const fx = g.x + s * g.gap / 2; c.fillStyle = '#555'; c.fillRect(fx - 1, g.y - 22, 2, 22); c.fillStyle = col; c.beginPath(); c.moveTo(fx, g.y - 22); c.lineTo(fx + (fx < g.x ? -14 : 14), g.y - 16); c.lineTo(fx, g.y - 10); c.fill(); }
        if (!g.done) { c.strokeStyle = col + '40'; c.setLineDash([4, 6]); c.beginPath(); c.moveTo(g.x - g.gap / 2, g.y); c.lineTo(g.x + g.gap / 2, g.y); c.stroke(); c.setLineDash([]); }
        c.globalAlpha = 1;
      }
      for (const tr of trees) { c.fillStyle = '#6b4a2a'; c.fillRect(tr.x - 2, tr.y - 4, 4, 8); c.fillStyle = '#2f7a4c'; c.beginPath(); c.moveTo(tr.x, tr.y - tr.r * 2.2); c.lineTo(tr.x - tr.r, tr.y - 2); c.lineTo(tr.x + tr.r, tr.y - 2); c.fill(); c.fillStyle = '#ffffffcc'; c.beginPath(); c.moveTo(tr.x, tr.y - tr.r * 2.2); c.lineTo(tr.x - tr.r * .4, tr.y - tr.r * 1.4); c.lineTo(tr.x + tr.r * .4, tr.y - tr.r * 1.4); c.fill(); }
      c.save(); c.translate(sk.x, SY); c.rotate(-sk.ang * .5);
      c.fillStyle = '#222'; c.fillRect(-7, -10, 3, 26); c.fillRect(4, -10, 3, 26);
      c.fillStyle = crash ? '#999' : '#ff7a3d'; c.beginPath(); c.roundRect(-8, -14, 16, 18, 5); c.fill();
      c.fillStyle = '#ffd34a'; c.beginPath(); c.arc(0, -16, 6, 0, 7); c.fill();
      c.restore();
      feel.end(c, W, H);
      ready.draw(c, W, H, { y: 330, color: '#3d5a88', shadow: null });
      const hy = Math.ceil(api.scoreArea().bottom) + 6;
      c.font = '400 9px "Press Start 2P", monospace'; c.textAlign = 'left'; c.fillStyle = '#7a8aa8'; c.fillText('MISSED', 12, hy + 8);
      for (let i = 0; i < 3; i++) { c.fillStyle = i < missed ? '#ff4060' : '#d6e0ef'; c.fillRect(14 + i * 14, hy + 14, 10, 10); }
      if (t < 3) { c.fillStyle = '#5a6a88'; c.font = '600 14px Rubik, sans-serif'; c.textAlign = 'center'; c.fillText(tilt() ? 'tilt or drag to steer through the gates' : 'drag to steer through the gates', W / 2, H - 30); }
    },
    down(x) { ready.go(); drag = { x }; },
    move(x, y, p) { if (drag) drag.x = x; },
    up() { drag = null; },
    key(k, d) { if (d) ready.go(); if (k === 'ArrowLeft' || k === 'ArrowRight') { const x = k === 'ArrowLeft' ? 0 : W; keyX = d ? x : (keyX === x ? null : keyX); } },
  };
}

export default {
  id: 'ski-slalom', title: 'Ski Slalom', tag: 'Casual · Motion', retro: false, w: 360, h: H, maxW: 1400, goal: 20,
  music: 'chase',
  hint: 'Drag or tilt to pass between flags and avoid trees before you miss three gates.',
  make,
};

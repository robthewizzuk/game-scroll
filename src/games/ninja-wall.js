import gs from '../gamescroll.js';
const { sfx } = gs.sound;
const { haptic } = gs.device;
const { rnd } = gs.util;
const { PAL } = gs.palettes;
const { Feel } = gs.effects;
const { Ready } = gs.rounds;

// Climb a shaft by leaping between two walls. Tap to jump across. Spikes grow out of the walls
// and birds fly across the gap. Tapping mid-air does nothing, so time each leap.
const P = PAL.mono, W = 160, H = 160, LW = 22, RW = 138, NY = 112;

function make(api) {
  const K = gs.tweak('Feel', {
    jump: [.32, .15, .6, 'seconds a leap across takes'],
    arc: [12, 0, 24, 'how high a leap arcs'],
    startSpeed: [38, 15, 80, 'climb speed at the start'],
    maxSpeed: [95, 40, 160, 'fastest climb speed'],
  });
  const feel = new Feel({ pixel: true, sound: false, buzz: false });   // the game has its own sounds and buzzes
  const ready = new Ready({ eat: false });                             // the climb starts with the first leap
  let side, air, things, dist, speed, t, gap, score, trail, squash, ended;
  const pos = () => {
    if (air <= 0) return [side ? RW : LW, NY];
    const p = 1 - air / K.jump, x = side ? LW + (RW - LW) * p : RW - (RW - LW) * p;
    return [x, NY - Math.sin(Math.PI * p) * K.arc];   // parabolic arc over the leap
  };
  return {
    reset() { side = 0; air = 0; things = []; dist = 0; speed = K.startSpeed; t = 0; gap = 40; score = 0; trail = []; squash = 0; ended = false; feel.clear(); ready.reset(); },
    fx(dt) { feel.update(dt); },
    update(dt) {
      feel.update(dt); if (ended || !ready.update(dt)) return;
      t += dt; squash = Math.max(0, squash - dt); speed = Math.min(K.maxSpeed, K.startSpeed + dist / 60); const dy = speed * dt; dist += dy;
      const s = Math.floor(dist / 10); if (s !== score) { score = s; api.score(score); }
      gap -= dy;
      if (gap <= 0) {
        const r = Math.random();
        if (r < .72) things.push({ k: 'spike', side: Math.random() < .5 ? 0 : 1, y: -40, len: rnd(16, 34) });
        else { const bx = Math.random() < .5 ? LW : RW; things.push({ k: 'bird', y: -10, x: bx, dir: bx < 80 ? 1 : -1, ph: 0 }); }
        gap = rnd(46, 70) * Math.max(.7, 1 - dist / 4000);
      }
      for (const o of things) { o.y += dy; if (o.k === 'bird') { o.ph += dt; if (o.y > 20) o.x += o.dir * 70 * dt; } }
      things = things.filter(o => o.y < H + 40 && (o.k !== 'bird' || (o.x > 0 && o.x < W)));
      if (air > 0) { air -= dt; if (air <= 0) { air = 0; squash = .12; haptic('light'); sfx(260, .03, 'square', .03); } }
      const [nx, ny] = pos();
      trail.push([nx, ny]); if (trail.length > 6) trail.shift(); for (const p of trail) p[1] += dy;
      for (const o of things) {
        if (o.k === 'spike' && air === 0 && o.side === side && NY > o.y - 4 && NY - 10 < o.y + o.len) return die(nx);
        if (o.k === 'bird' && Math.abs(o.x - nx) < 7 && Math.abs(o.y - (ny - 5)) < 7) return die(nx);
      }
    },
    draw(c) {
      c.fillStyle = P[3]; c.fillRect(0, 0, W, H);
      feel.begin(c);
      c.fillStyle = P[1]; c.fillRect(0, 0, LW - 4, H); c.fillRect(RW + 4, 0, W - RW - 4, H);
      c.fillStyle = P[2]; for (let y = -16; y < H; y += 16) { const yy = Math.round((y + dist) % 16 + y - y % 16); c.fillRect(0, yy, LW - 4, 1); c.fillRect(RW + 4, yy, W - RW, 1); }
      for (const o of things) {
        c.fillStyle = P[0];
        if (o.k === 'spike') { const x0 = o.side ? RW + 4 : LW - 4, d = o.side ? -1 : 1; for (let y = 0; y < o.len; y += 4) { c.beginPath(); c.moveTo(x0, o.y + y); c.lineTo(x0 + d * 7, o.y + y + 2); c.lineTo(x0, o.y + y + 4); c.fill(); } }
        else { const f = Math.sin(o.ph * 20) > 0; c.fillRect(o.x - 3, o.y - 2, 6, 3); c.fillRect(o.x - 6, o.y - (f ? 4 : 0), 3, 2); c.fillRect(o.x + 3, o.y - (f ? 4 : 0), 3, 2); }
      }
      const [nx, ny] = pos(), x = Math.round(nx), yy = Math.round(ny), hgt = squash > 0 ? 7 : 10;
      c.fillStyle = P[2]; for (const [tx, ty] of trail) c.fillRect(Math.round(tx) - 2, Math.round(ty) - 6, 4, 6);
      c.fillStyle = P[0];
      c.fillRect(x - 3, yy - hgt, 7, hgt); c.fillStyle = P[3]; c.fillRect(x - 2, yy - hgt + 2, 5, 1); c.fillStyle = P[0];
      c.fillRect(x + (side ? 4 : -6), yy - hgt + 1, 2, 1);   // headband tail
      feel.end(c, W, H);
      if (t < 3) { c.font = '6px "Press Start 2P", monospace'; c.textAlign = 'center'; c.fillStyle = P[1]; c.fillText('TAP TO LEAP', 80, 150); }
    },
    down() { ready.go(); if (air > 0) return; side = 1 - side; air = K.jump; haptic('tick'); sfx(520, .05, 'square', .03, 300); },
    key(k, d) { if (d && (k === ' ' || k === 'ArrowLeft' || k === 'ArrowRight')) this.down(); },
  };
  function die(x) { ended = true; haptic('error'); sfx(140, .3, 'square', .05, -60); feel.juice.shake(5).burst(x, NY - 5, { n: 10, speed: 55, life: .45, size: 2, color: [P[0], P[1]] }); api.over(); }
}

export default {
  id: 'ninja-wall', title: 'Ninja Wall', tag: 'Pocket · Action', retro: true, w: W, h: H, pal: 'mono', goal: 250, music: 'tense',
  hint: 'Tap to leap to the other wall. Dodge spikes on the walls and birds in the gap. You cannot change direction mid-air.',
  make,
};

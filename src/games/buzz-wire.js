// Buzz Wire: a wiggly wire runs up through the loop you hold. Slide your finger left and right to keep
// the loop round the wire as it scrolls. Touch the wire and it buzzes and sparks; too many sparks and
// the fuse blows. The wire gets wigglier and the loop tighter as you go.
import gs from '../gamescroll.js';
const { Feel } = gs.effects;
const { haptic } = gs.device;
const { sfx, bed } = gs.sound;
const { clamp } = gs.util;
const { approach } = gs.juice;
const { noise2 } = gs.math;
const { Ready } = gs.rounds;

let W = 360, H = 640;

function make(api) {
  const K = gs.tweak('Feel', {
    drain: [.55, .1, 1.5, 'fuse drained per second while touching'],
    regen: [.15, 0, .5, 'fuse regained per second while safe'],
    startGap: [40, 20, 60, 'loop gap at the start'],
    minGap: [16, 8, 40, 'tightest loop gap'],
  });
  const feel = new Feel();
  const ready = new Ready({ eat: false });
  let x, target, dist, score, fuse, t, touching, speed, hum, touchHeld;
  const keysHeld = new Set();
  const held = () => touchHeld || keysHeld.size > 0;
  const wire = y => W / 2 + noise2(y * .0035, 1.7) * W * .32 + Math.sin(y * .011) * W * .06 * Math.min(1, dist / 3000);
  const loopY = () => H * .72;
  const gapNow = () => Math.max(K.minGap, K.startGap - dist / 400);

  return {
    reset() { if (hum) { hum.stop(); hum = null; } hum = bed({ vol: 0, from: 120, filter: 'lowpass' }); x = W / 2; target = null; dist = 0; score = 0; fuse = 1; t = 0; touching = 0; speed = 70; touchHeld = false; keysHeld.clear(); ready.reset(); feel.clear(); x = wire(0); },
    resize(w, h) { W = w; H = h; },
    update(dt) {
      feel.update(dt); if (feel.frozen) return;
      t += dt;
      if (!ready.update(dt)) return;
      if (!held()) { hum?.set({ vol: 0 }, .1); touching = 0; return; }
      speed = 70 + Math.min(110, dist / 60);
      dist += speed * dt;
      if (target != null) x = approach(x, target, 18, dt);
      const wy = dist, wx = wire(wy), gap = gapNow();
      const off = Math.abs(x - wx);
      if (off > gap) {
        touching += dt; fuse -= dt * K.drain;
        if (Math.random() < dt * 30) { feel.juice.burst(x + Math.sign(wx - x) * gap, loopY(), { n: 4, speed: 160, life: .35, size: 2.5, color: ['#ffd166', '#ffffff'], shape: 'spark' }); haptic('tick'); }
        hum?.set({ vol: .07, from: 900 }, .05);
        if (fuse <= 0) { feel.boom(x, loopY(), { size: 1 }); feel.lose(); hum?.set({ vol: 0 }, .1); return api.over(); }
      } else { touching = 0; hum?.set({ vol: 0 }, .1); fuse = Math.min(1, fuse + dt * K.regen); }
      const s = Math.floor(dist / 100); if (s > score) { score = s; api.score(score); if (score % 10 === 0) { feel.juice.pop(W / 2, H * .3, `${score}!`, { color: '#ffd166' }); sfx(900, .1, 'triangle', .04, 300); } }
    },
    draw(c) {
      c.fillStyle = '#1b263b'; c.fillRect(0, 0, W, H);
      c.fillStyle = '#22304a'; for (let y = -(dist % 40); y < H; y += 40) c.fillRect(0, y, W, 1);
      feel.begin(c);
      // the wire: world y = dist + (loopY - screenY)
      c.strokeStyle = '#c9a227'; c.lineWidth = 6; c.lineCap = 'round'; c.beginPath();
      for (let sy = -10; sy <= H + 10; sy += 6) { const wy = dist + (loopY() - sy), wx = wire(wy); sy < -5 ? c.moveTo(wx, sy) : c.lineTo(wx, sy); }
      c.stroke();
      c.strokeStyle = '#f4e285'; c.lineWidth = 2; c.stroke();
      // start and finish posts
      if (dist < H) { c.fillStyle = '#6c757d'; c.fillRect(wire(0) - 18, loopY() + dist, 36, 14); }
      // the loop on its handle
      const gap = gapNow(), ly = loopY(), hot = touching > 0;
      c.strokeStyle = '#adb5bd'; c.lineWidth = 8; c.beginPath(); c.moveTo(x, ly + gap); c.lineTo(x, H + 20); c.stroke();
      c.strokeStyle = hot ? '#ff4d6d' : '#e9ecef'; c.lineWidth = 5; c.beginPath(); c.ellipse(x, ly, gap + 4, 12, 0, 0, 7); c.stroke();
      if (hot) { c.fillStyle = '#ff4d6d20'; c.fillRect(0, 0, W, H); }
      feel.end(c, W, H);
      // fuse
      c.fillStyle = '#ffffff20'; c.fillRect(20, H - 30, W - 40, 10); c.fillStyle = fuse < .3 ? '#ff4d6d' : '#06d6a0'; c.fillRect(20, H - 30, (W - 40) * fuse, 10);
      c.fillStyle = '#ffffffb0'; c.font = '600 12px Rubik, sans-serif'; c.textAlign = 'left'; c.fillText('FUSE', 20, H - 36);
      if (dist < 1) { c.textAlign = 'center'; c.fillStyle = '#fff'; c.font = '700 18px Rubik, sans-serif'; c.fillText('Hold and slide to steer the loop', W / 2, H * .35); c.font = '500 14px Rubik, sans-serif'; c.fillText("Don't touch the wire", W / 2, H * .35 + 24); }
    },
    down(px) { ready.go(); touchHeld = true; target = clamp(px, 0, W); },
    move(px, py, p) { if (p) target = clamp(px, 0, W); },
    up() { touchHeld = false; },
    key(k, d) { if (k !== 'ArrowLeft' && k !== 'ArrowRight') return; if (d) { ready.go(); keysHeld.add(k); } else keysHeld.delete(k); if (!d) return; if (k === 'ArrowLeft') target = clamp((target ?? x) - 20, 0, W); if (k === 'ArrowRight') target = clamp((target ?? x) + 20, 0, W); },
  };
}

/** @type {import('../gamescroll.js').GameDef} */
export default {
  id: 'buzz-wire',
  title: 'Buzz Wire',
  tag: 'Casual · Skill',
  retro: false,
  w: 360, h: 640, maxW: 1400, maxH: 800,
  goal: 60, music: 'tense',
  hint: 'Slide your finger to keep the loop round the wiggly wire as it scrolls. Touching it buzzes and burns the fuse.',
  make,
};

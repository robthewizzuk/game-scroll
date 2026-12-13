import gs from '../gamescroll.js';
const { sfx } = gs.sound;
const { haptic } = gs.device;
const { clamp, rnd } = gs.util;
const { PAL } = gs.palettes;
const { Feel } = gs.effects;
const { Ready } = gs.rounds;

// Fly your capsule into the station's docking port. Hold on the screen and the thruster pushes
// AWAY from your finger, so touch behind the ship to push it forward. Arrive slow and lined up. Fuel is limited.
const P = PAL.mono, W = 160, H = 160;
const { text } = gs.pixel;

function make(api) {
  const K = gs.tweak('Feel', {
    maxV: [14, 6, 30, 'fastest speed that still docks'],
    thrust: [24, 8, 60, 'thruster strength'],
    burn: [.12, .02, .4, 'fuel burnt per second of thrust'],
  });
  const feel = new Feel({ pixel: true, sound: false, buzz: false });   // the game has its own sounds and buzzes
  const ready = new Ready({ eat: false });                             // the capsule doesn't drift until the first touch
  let ship, port, fuel, score, t, thrust, msg, wait, docked, lives, adrift;
  function setup() {
    thrust = null;
    port = { x: rnd(30, 130), y: 22, drift: rnd(-6, 6) * Math.min(1, score / 3) };
    ship = { x: rnd(30, 130), y: 130, vx: rnd(-6, 6), vy: rnd(-4, 2) }; fuel = Math.max(.45, 1 - score * .05); msg = null; wait = 0; docked = false; adrift = 0;
  }
  return {
    reset() { score = 0; t = 0; lives = 3; thrust = null; feel.clear(); ready.reset(); setup(); },
    fx(dt) { feel.update(dt); },
    update(dt) {
      feel.update(dt); if (!ready.update(dt)) return;
      t += dt; if (msg) msg.l -= dt;
      if (wait > 0) { wait -= dt; if (wait <= 0) { if (!docked) { lives--; if (lives <= 0) return api.over(); } setup(); } return; }
      port.x += port.drift * dt; if (port.x < 24 || port.x > 136) port.drift *= -1;
      if (thrust && fuel > 0) {
        const dx = ship.x - thrust.x, dy = ship.y - thrust.y, d = Math.hypot(dx, dy) || 1;
        ship.vx += dx / d * K.thrust * dt; ship.vy += dy / d * K.thrust * dt; fuel = Math.max(0, fuel - dt * K.burn); if (Math.random() < dt * 15) haptic('tick');
      }
      ship.x += ship.vx * dt; ship.y += ship.vy * dt;
      if (fuel <= 0 && Math.hypot(ship.vx, ship.vy) < 1) { adrift += dt; if (adrift > 2) { msg = { txt: 'OUT OF FUEL', l: 2 }; haptic('error'); sfx(120, .4, 'square', .05, -40); wait = 1.4; return; } } else adrift = 0;
      if (ship.x < 4 || ship.x > W - 4 || ship.y > H - 4 || ship.y < 4) { msg = { txt: 'LOST IN SPACE', l: 2 }; haptic('error'); sfx(120, .4, 'square', .05, -40); wait = 1.4; return; }
      // contact with the station's underside
      if (ship.y - 6 <= port.y + 10) {
        const sp = Math.hypot(ship.vx, ship.vy), off = Math.abs(ship.x - port.x);
        if (off < 5 && sp < K.maxV) {
          docked = true; const pts = 3 + (sp < K.maxV / 2 ? 2 : 0) + Math.round(fuel * 5); score += pts; api.score(score);
          msg = { txt: sp < K.maxV / 2 ? 'SOFT DOCK' : 'DOCKED', l: 1.2 }; haptic('success'); sfx(880, .25, 'square', .05, 300); wait = 1.2; ship.y = port.y + 16;
          feel.juice.burst(port.x, port.y + 10, { n: 12, speed: 50, life: .5, size: 2, color: [P[3], P[2]] }).pop(port.x, port.y + 34, `+${pts}`, { color: P[3], size: 8 });
        } else { msg = { txt: off >= 5 ? 'MISSED PORT' : 'TOO FAST', l: 2 }; haptic('error'); sfx(80, .5, 'square', .06, -20); wait = 1.4; feel.juice.shake(6).burst(ship.x, ship.y - 6, { n: 12, speed: 60, life: .5, size: 2, color: [P[3], P[2]] }); }
      }
    },
    draw(c) {
      c.fillStyle = P[0]; c.fillRect(0, 0, W, H);
      feel.begin(c);
      c.fillStyle = P[2]; for (let i = 0; i < 30; i++) c.fillRect((i * 53) % W, (i * 37 + 11) % H, 1, 1);
      // station
      c.fillStyle = P[2]; c.fillRect(0, port.y - 14, W, 14); c.fillStyle = P[1]; for (let x = 0; x < W; x += 12) c.fillRect(x, port.y - 12, 8, 4);
      c.fillStyle = P[3]; c.fillRect(Math.round(port.x) - 7, port.y, 14, 10); c.fillStyle = P[0]; c.fillRect(Math.round(port.x) - 4, port.y + 4, 8, 6);
      c.fillStyle = P[1]; c.fillRect(Math.round(port.x), port.y + 12, 1, 60);
      // ship
      const sx = Math.round(ship.x), sy = Math.round(ship.y);
      c.fillStyle = P[3]; c.fillRect(sx - 3, sy - 6, 6, 12); c.fillRect(sx - 1, sy - 8, 2, 2); c.fillRect(sx - 5, sy + 2, 2, 4); c.fillRect(sx + 3, sy + 2, 2, 4);
      if (thrust && fuel > 0) { const dx = thrust.x - ship.x, dy = thrust.y - ship.y, d = Math.hypot(dx, dy) || 1; c.fillStyle = P[2]; for (let k = 1; k < 4; k++) c.fillRect(Math.round(ship.x + dx / d * (7 + k * 3)), Math.round(ship.y + dy / d * (7 + k * 3)), 2, 2); }
      feel.end(c, W, H);
      // speed + fuel bars at the bottom
      const sp = Math.hypot(ship.vx, ship.vy);
      text(c, 'SPD', 4, 145, { color: P[3] }); text(c, 'FUEL', 80, 145, { color: P[3] }); text(c, `CAP ${lives}`, 4, 136, { color: P[2] });
      c.fillStyle = P[1]; c.fillRect(26, 145, 46, 5); c.fillStyle = sp > K.maxV ? P[3] : P[2]; c.fillRect(26, 145, Math.min(46, sp / (K.maxV * 2) * 46), 5); c.fillStyle = P[3]; c.fillRect(26 + 23, 143, 1, 9);
      c.fillStyle = P[1]; c.fillRect(110, 145, 46, 5); c.fillStyle = P[3]; c.fillRect(110, 145, 46 * fuel, 5);
      if (msg && msg.l > 0) text(c, msg.txt, 80, 86, { color: P[3], align: 'center' });
      if (t < 5 && score === 0) text(c, 'HOLD BEHIND TO PUSH', 80, 100, { color: P[2], align: 'center' });
    },
    down(x, y) { ready.go(); thrust = { x, y }; },
    move(x, y) { if (thrust) thrust = { x, y }; },
    up() { thrust = null; },
    key(k, d) { if (d) ready.go(); if (k === ' ') thrust = d ? { x: ship.x, y: ship.y + 30 } : null; },
  };
}

export default {
  id: 'space-dock', title: 'Space Docking', tag: 'Pocket · Skill', retro: true, w: W, h: H, pal: 'mono', goal: 20, music: 'dreamy',
  hint: 'Hold below the ship to thrust it away from your finger and dock slowly under the port.',
  make,
};

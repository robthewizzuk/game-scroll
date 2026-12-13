import gs from '../gamescroll.js';
const { sfx } = gs.sound;
const { rnd } = gs.util;
const { haptic } = gs.device;
const { Feel } = gs.effects;

// Circle a planet, tap to launch off on a straight line, and get caught by the next planet's pull. Drift into space and it's over.
const H = 640;
let W = 360;   // wide screens: the planets keep to a 360-wide band in the middle, so jumps stay the same
const X = v => v + (W - 360) / 2;

function make(api) {
  const K = gs.tweak('Feel', {
    launch: [300, 150, 600, 1, 'launch speed at the start'],
    launchRamp: [160, 0, 300, 1, 'most extra launch speed as score grows'],
    gapMin: [150, 80, 250, 1, 'smallest gap between planets'],
    gapMax: [200, 100, 300, 1, 'largest gap between planets'],
  });
  const feel = new Feel({ sound: false, buzz: false });   // the game plays its own sounds
  let planets, cur, ang, dir, ship, cam, score, t, trail, stars, dead, nextN, orbR, orbFrom, orbT;
  function addPlanet(y) {
    const r = rnd(20, 34), last = planets[planets.length - 1];
    let x = X(rnd(60, 300)); if (last && Math.abs(x - last.x) < 70) x = last.x + (x < last.x ? -1 : 1) * 90;
    const hue = rnd(0, 360);
    planets.push({ x: Math.max(X(50), Math.min(X(310), x)), y, r, hue, spin: rnd(1.4, 2.4) + Math.min(1.2, score * .05), ring: Math.random() < .35, n: nextN++, c1: `hsl(${hue},80%,72%)`, c2: `hsl(${hue},70%,38%)`, ringC: `hsla(${hue + 40},80%,80%,.7)`, dashC: `hsla(${hue},80%,70%,.12)` });
  }
  return {
    resize(w) {
      const dx = (w - W) / 2, sx = w / W; W = w; if (!planets) return;
      for (const p of planets) { p.x += dx; p.grad = null; } for (const q of trail) q.x += dx; if (ship) ship.x += dx; if (this._pos) this._pos.x += dx;
      for (const s of stars) s.x *= sx;
    },
    reset() {
      planets = []; score = 0; t = 0; trail = []; dead = 0; cam = 0; nextN = 0; orbR = 46; orbFrom = 46; orbT = 1; feel.clear();
      planets.push({ x: W / 2, y: H - 140, r: 30, hue: 200, spin: 1.6, ring: false, n: nextN++, c1: 'hsl(200,80%,72%)', c2: 'hsl(200,70%,38%)', ringC: 'hsla(240,80%,80%,.7)', dashC: 'hsla(200,80%,70%,.12)' });
      for (let i = 1; i < 6; i++) addPlanet(H - 140 - i * rnd(K.gapMin, 190));
      cur = planets[0]; ang = -Math.PI / 2; dir = 1; ship = null; this._pos = { x: W / 2, y: H - 186 };
      stars = Array.from({ length: 60 }, () => ({ x: rnd(0, W), y: rnd(0, H), z: rnd(.2, 1) }));
    },
    update(dt) {
      feel.update(dt); t += dt;
      let px, py;
      if (cur) { ang += dir * cur.spin * dt; if (orbT < 1) { orbT = Math.min(1, orbT + dt / .15); orbR = orbFrom + (cur.r + 16 - orbFrom) * orbT; } else orbR = cur.r + 16; px = cur.x + Math.cos(ang) * orbR; py = cur.y + Math.sin(ang) * orbR; }
      else {
        ship.x += ship.vx * dt; ship.y += ship.vy * dt; px = ship.x; py = ship.y;
        for (const p of planets) {
          if (p === ship.from) continue;
          const d = Math.hypot(px - p.x, py - p.y);
          if (d < p.r + 34) {
            cur = p; ang = Math.atan2(py - p.y, px - p.x); orbFrom = Math.max(p.r + 4, d); orbR = orbFrom; orbT = 0;
            const cross = (px - p.x) * ship.vy - (py - p.y) * ship.vx; dir = cross > 0 ? 1 : -1;
            if (p.n > ship.from.n) { score += p.n - ship.from.n; api.score(score); }
            sfx(520 + score * 20, .12, 'triangle', .05, 300); haptic('medium'); ship = null;
            feel.juice.burst(px, py, { n: 12, speed: 150, life: .4, size: 3, color: [`hsl(${p.hue},80%,72%)`, '#ffffff'] }); break;
          }
        }
        if (!cur && (px < -30 || px > W + 30 || py > cam + H + 30 || py < cam - 80)) { sfx(160, .5, 'sine', .06, -100); haptic('error'); feel.juice.shake(6); return api.over(); }
      }
      trail.push({ x: px, y: py, a: 1 }); for (let i = trail.length - 1; i >= 0; i--) { trail[i].a -= dt * 2; if (trail[i].a <= 0) trail.splice(i, 1); }
      const focus = cur ? cur.y : py; cam += ((focus - H * .62) - cam) * Math.min(1, dt * 3);
      const top = planets[planets.length - 1]; if (top.y > cam - 200) addPlanet(top.y - rnd(K.gapMin, K.gapMax));
      planets = planets.filter(p => p.y < cam + H + 300 || p === cur || (ship && p === ship.from));
      this._pos = { x: px, y: py };
    },
    fx(dt) { dead += dt; feel.update(dt); },
    draw(c) {
      c.fillStyle = '#070a1a'; c.fillRect(0, 0, W, H);
      for (const s of stars) { const y = ((s.y - cam * s.z * .3) % H + H) % H; c.fillStyle = `rgba(255,255,255,${s.z * .7})`; c.fillRect(s.x, y, s.z * 2, s.z * 2); }
      c.save(); c.translate(0, -cam); feel.begin(c);
      for (const p of planets) {
        c.strokeStyle = p.dashC; c.lineWidth = 1; c.setLineDash([4, 6]); c.beginPath(); c.arc(p.x, p.y, p.r + 34, 0, 7); c.stroke(); c.setLineDash([]);
        if (!p.grad) { p.grad = c.createRadialGradient(p.x - p.r * .4, p.y - p.r * .4, 2, p.x, p.y, p.r); p.grad.addColorStop(0, p.c1); p.grad.addColorStop(1, p.c2); } const g = p.grad;
        c.fillStyle = g; c.beginPath(); c.arc(p.x, p.y, p.r, 0, 7); c.fill();
        if (p.ring) { c.strokeStyle = p.ringC; c.lineWidth = 3; c.beginPath(); c.ellipse(p.x, p.y, p.r * 1.6, p.r * .45, -.4, 0, 7); c.stroke(); }
      }
      for (const q of trail) { c.fillStyle = `rgba(140,220,255,${q.a * .6})`; c.fillRect(q.x - 2, q.y - 2, 4, 4); }
      const pos = this._pos || { x: cur.x, y: cur.y - cur.r - 16 };
      if (!dead || (dead * 10 | 0) % 2) { const heading = cur ? ang + dir * Math.PI / 2 : Math.atan2(ship.vy, ship.vx);
        c.save(); c.translate(pos.x, pos.y); c.rotate(heading); c.fillStyle = '#eaf6ff'; c.beginPath(); c.moveTo(10, 0); c.lineTo(-7, -6); c.lineTo(-4, 0); c.lineTo(-7, 6); c.closePath(); c.fill();
        c.fillStyle = '#ffb347'; c.fillRect(-9, -2, 3, 4); c.restore(); }
      feel.end(c, W, H); c.restore();
      if (cur && !score) {
        c.fillStyle = '#eaf6ff'; c.font = '600 16px Rubik, sans-serif'; c.textAlign = 'center';
        c.fillText('Tap to launch from orbit', W / 2, H - 36);
      }
    },
    down() {
      if (!cur) return; const sp = K.launch + Math.min(K.launchRamp, score * 6), hd = ang + dir * Math.PI / 2;
      ship = { x: this._pos.x, y: this._pos.y, vx: Math.cos(hd) * sp, vy: Math.sin(hd) * sp, from: cur }; cur = null; sfx(300, .08, 'square', .03, 400); haptic('light');
    },
    key(k, d) { if (d && k === ' ') this.down(); },
  };
}

export default {
  id: 'orbit-jump', title: 'Orbit Jump', tag: 'Casual · Timing', retro: false, w: 360, h: H, maxW: 1400,
  hint: 'Tap to launch from your orbit. Fly close to a planet and its pull catches you.',
  goal: 15, music: 'dreamy',
  make,
};

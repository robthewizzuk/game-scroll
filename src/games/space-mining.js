// Space Mining: your mothership sits in an asteroid field. Tap an asteroid to send a drone: it flies out
// (using fuel), mines for a moment and flies home. Gold asteroids pay, ice ones refuel you, and a full
// hold buys another drone. Keep clear of the red storm zones. Out of fuel, or out of time, and it's over.
import gs from '../gamescroll.js';
const { Feel } = gs.effects;
const { haptic } = gs.device;
const { sfx, notes } = gs.sound;
const { rnd, clamp } = gs.util;
const { Ready } = gs.rounds;

function make(api) {
  let W = 360, H = 640;
  const K = gs.tweak('Feel', {
    droneSpeed: [150, 60, 300, 'how fast drones fly'],
    mineTime: [1.6, .4, 4, 'seconds spent mining an asteroid'],
    iceFuel: [22, 5, 60, 'fuel from an ice asteroid'],
    stormGap: [9, 3, 30, 'average seconds between storms'],
  });
  const feel = new Feel();
  const ready = new Ready({ eat: false });
  let rocks, drones, fuel, cash, score, time, t, storms, stars, msg, ml, ended;
  const shipPos = { x: W / 2, y: H - 110 };

  function addRock() {
    const kind = Math.random() < .45 ? 'gold' : Math.random() < .55 ? 'ice' : 'rock';
    rocks.push({ x: rnd(30, W - 30), y: rnd(90, H - 220), r: rnd(14, 26), kind, left: kind === 'rock' ? 2 : 3, vx: rnd(-6, 6), vy: rnd(-4, 4), spin: Math.random() * 6, pts: [...Array(9)].map(() => rnd(.75, 1.1)) });
  }

  return {
    reset() { ready.reset(); rocks = []; for (let i = 0; i < 7; i++) addRock(); drones = [0, 1].map(() => ({ s: 'home', x: 0, y: 0, k: 0, rock: null, load: null })); fuel = 100; cash = 0; score = 0; time = 120; t = 0; storms = []; msg = ''; ml = 0; ended = false; stars = [...Array(60)].map(() => [Math.random(), Math.random()]); feel.clear(); },
    resize(w, h) {
      // Keep targets and active hazards reachable after folding the screen.
      const sx = w / W, sy = (h - 110) / (H - 110);
      for (const list of [rocks, drones, storms]) for (const item of list || []) {
        item.x *= sx; item.y *= sy;
      }
      W = w; H = h; shipPos.x = W / 2; shipPos.y = H - 110;
      for (const r of rocks || []) { r.x = clamp(r.x, 20, W - 20); r.y = clamp(r.y, 80, H - 210); }
    },
    update(dt) {
      feel.update(dt); if (feel.frozen) return; if (!ready.update(dt)) return;
      t += dt; if (ml > 0) ml -= dt; time -= dt;
      for (const r of rocks) { r.x += r.vx * dt; r.y += r.vy * dt; r.spin += dt * .3; if ((r.x < 20 && r.vx < 0) || (r.x > W - 20 && r.vx > 0)) r.vx *= -1; if ((r.y < 80 && r.vy < 0) || (r.y > H - 210 && r.vy > 0)) r.vy *= -1; }
      rocks = rocks.filter(r => r.left > 0 || drones.some(d => d.rock === r)); while (rocks.length < 7) addRock();
      // meteor storms: warned, then deadly for a while
      if (Math.random() < dt / K.stormGap) { const r = rnd(40, 70); storms.push({ x: rnd(40, W - 40), y: rnd(120, H - 240), r, warn: 2, l: 6, mets: [...Array(4)].map(() => ({ x: rnd(-r, r) * .7, y: rnd(-r, r) * .7 })) }); }
      for (const s of storms) { if (s.warn > 0) s.warn -= dt; else s.l -= dt; } storms = storms.filter(s => s.l > 0);
      const sh = shipPos;
      for (const d of drones) {
        if (d.s === 'home') { d.x = sh.x; d.y = sh.y; continue; }
        const tx = d.s === 'back' ? sh.x : d.rock.x, ty = d.s === 'back' ? sh.y : d.rock.y, dx = tx - d.x, dy = ty - d.y, dist = Math.hypot(dx, dy);
        if (d.s === 'out' || d.s === 'back') { const sp = K.droneSpeed * dt; if (dist < sp) { d.x = tx; d.y = ty; if (d.s === 'out') { d.s = 'mine'; d.k = 0; } else arrive(d); } else { d.x += dx / dist * sp; d.y += dy / dist * sp; } }
        else if (d.s === 'mine') { d.x = tx; d.y = ty; d.k += dt; if (d.k > K.mineTime) { d.load = d.rock.kind; d.rock.left--; d.rock = null; d.s = 'back'; sfx(500, .05, 'triangle', .03); } }
        for (const s of storms) if (s.warn <= 0 && d.s !== 'home' && d.s !== 'lost' && Math.hypot(d.x - s.x, d.y - s.y) < s.r) { feel.boom(d.x, d.y, { size: .5 }); haptic('error'); d.s = 'lost'; msg = 'Drone lost in the storm!'; ml = 1.5; break; }
      }
      drones = drones.filter(d => d.s !== 'lost');
      const stranded = fuel < 20 && drones.every(d => d.s === 'home') &&
        !rocks.some(r => r.left > 0 && Math.hypot(r.x - sh.x, r.y - sh.y) / 30 <= fuel);
      if ((time <= 0 || stranded || drones.length === 0) && !ended) { ended = true; time = Math.max(0, time); feel.lose(); api.over(); }
    },
    draw(c) {
      c.fillStyle = '#03071e'; c.fillRect(0, 0, W, H);
      c.fillStyle = '#ffffff90'; for (const [x, y] of stars) c.fillRect(x * W, y * H, 1.5, 1.5);
      for (const s of storms) { c.fillStyle = s.warn > 0 ? (Math.floor(t * 6) % 2 ? '#ff000030' : '#ff000010') : '#d0000050'; c.beginPath(); c.arc(s.x, s.y, s.r, 0, 7); c.fill(); if (s.warn <= 0) { c.fillStyle = '#ffba08'; s.mets.forEach((m, i) => c.fillRect(s.x + m.x + Math.sin(t * 9 + i * 2) * 4, s.y + m.y + Math.cos(t * 11 + i * 3) * 4, 3, 8)); } }
      feel.begin(c);
      for (const r of rocks) {
        if (r.left <= 0) continue;
        c.save(); c.translate(r.x, r.y); c.rotate(r.spin);
        c.fillStyle = r.kind === 'gold' ? '#7f5539' : r.kind === 'ice' ? '#5e6472' : '#495057';
        c.beginPath(); r.pts.forEach((k, i) => { const a = i / r.pts.length * 6.283; c.lineTo(Math.cos(a) * r.r * k, Math.sin(a) * r.r * k); }); c.closePath(); c.fill();
        c.fillStyle = r.kind === 'gold' ? '#ffd60a' : r.kind === 'ice' ? '#90e0ef' : '#6c757d';
        for (let i = 0; i < r.left + 1; i++) c.fillRect(Math.cos(i * 2.1) * r.r * .4 - 3, Math.sin(i * 2.1) * r.r * .4 - 3, 6, 6);
        c.restore();
      }
      const sh = shipPos;
      c.fillStyle = '#adb5bd'; c.beginPath(); c.ellipse(sh.x, sh.y, 60, 20, 0, 0, 7); c.fill(); c.fillStyle = '#6c757d'; c.fillRect(sh.x - 40, sh.y - 4, 80, 8); c.fillStyle = '#4cc9f0'; c.beginPath(); c.arc(sh.x, sh.y - 12, 14, Math.PI, 0); c.fill();
      for (const d of drones) {
        if (d.s === 'home') continue;
        c.fillStyle = d.load === 'gold' ? '#ffd60a' : d.load === 'ice' ? '#90e0ef' : '#f8f9fa'; c.beginPath(); c.arc(d.x, d.y, 6, 0, 7); c.fill();
        c.strokeStyle = '#f8f9fa60'; c.lineWidth = 1; c.beginPath(); c.moveTo(d.x - 9, d.y); c.lineTo(d.x + 9, d.y); c.stroke();
        if (d.s === 'mine') { c.strokeStyle = '#f72585'; c.lineWidth = 2; c.beginPath(); c.moveTo(d.x, d.y); c.lineTo(d.x + Math.cos(t * 30) * 10, d.y + Math.sin(t * 30) * 10); c.stroke(); }
      }
      feel.end(c, W, H);
      // HUD
      const idle = drones.filter(d => d.s === 'home').length;
      c.textAlign = 'left'; c.fillStyle = '#fff'; c.font = '700 14px Rubik, sans-serif'; c.fillText(`Fuel`, 16, H - 52); c.fillStyle = '#ffffff20'; c.fillRect(56, H - 63, 110, 12); c.fillStyle = fuel < 20 ? '#e63946' : '#90e0ef'; c.fillRect(56, H - 63, 110 * clamp(fuel / 100, 0, 1), 12);
      c.fillStyle = '#fff'; c.fillText(`Drones ${idle}/${drones.length} ready`, 16, H - 28);
      c.textAlign = 'right'; c.fillText(`Time ${Math.ceil(Math.max(0, time))}`, W - 16, H - 52);
      // buy a drone
      const can = cash >= 10; c.fillStyle = can ? '#f72585' : '#f7258540'; c.beginPath(); c.roundRect(W - 130, H - 46, 114, 30, 8); c.fill(); c.fillStyle = '#fff'; c.textAlign = 'center'; c.font = '700 13px Rubik, sans-serif'; c.fillText(`+Drone (${cash}/10)`, W - 73, H - 26);
      if (ml > 0) { c.font = '700 16px Rubik, sans-serif'; c.fillStyle = '#ffba08'; c.fillText(msg, W / 2, 70); }
      else if (t < 6) { c.font = '600 14px Rubik, sans-serif'; c.fillStyle = '#fff'; c.fillText('Tap an asteroid to send a drone', W / 2, 70); }
    },
    down(x, y) {
      const flying = drones.find(d => (d.s === 'out' || d.s === 'mine') && Math.hypot(d.x - x, d.y - y) < 22); if (flying) { flying.s = 'back'; flying.load = null; flying.rock = null; msg = 'Drone recalled'; ml = 1; sfx(500, .06, 'triangle', .03, -200); return; }
      if (y > H - 50 && x > W - 132) { if (cash >= 10) { cash -= 10; drones.push({ s: 'home', x: 0, y: 0, k: 0, rock: null, load: null }); notes('C5 G5', { len: .06 }); haptic('success'); } return; }
      let best = null, bd = 1e9; for (const r of rocks) { if (r.left <= 0) continue; const d = Math.hypot(r.x - x, r.y - y); if (d < r.r + 16 && d < bd) { bd = d; best = r; } }
      if (!best) return;
      ready.go();
      const d = drones.find(q => q.s === 'home'); if (!d) { msg = 'All drones are out'; ml = 1; sfx(200, .08, 'square', .03); return; }
      const sh = shipPos, cost = Math.hypot(best.x - sh.x, best.y - sh.y) / 30;
      if (fuel < cost) { msg = 'Not enough fuel: mine ice!'; ml = 1.2; sfx(150, .1, 'square', .03); haptic('warning'); return; }
      if (drones.filter(q => q.rock === best).length >= best.left) {
        msg = 'All deposits claimed'; ml = 1; return;
      }
      d.x = sh.x; d.y = sh.y;
      fuel -= cost; d.s = 'out'; d.rock = best; d.load = null; sfx(700, .08, 'triangle', .03, 300); haptic('light');
    },
  };

  function arrive(d) {
    d.s = 'home';
    if (d.load === 'gold') { score += 3; cash += 3; api.score(score); notes('E5 G5', { len: .05 }); feel.coin(shipPos.x, shipPos.y - 20); }
    else if (d.load === 'ice') { fuel = Math.min(100, fuel + K.iceFuel); sfx(900, .08, 'triangle', .03); }
    else if (d.load) { score += 1; cash += 1; api.score(score); }
    d.load = null;
  }
}

/** @type {import('../gamescroll.js').GameDef} */
export default {
  id: 'space-mining',
  title: 'Space Mining',
  tag: 'Casual · Strategy',
  retro: false,
  w: 360, h: 640, maxW: 1400, maxH: 800,
  goal: 30, music: 'dreamy',
  hint: 'Tap asteroids to send drones — gold pays, ice refuels, storms kill, and tapping a flying drone recalls it.',
  make,
};

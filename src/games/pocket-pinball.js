import gs from '../gamescroll.js';
const { sfx } = gs.sound;
const { haptic } = gs.device;
const { clamp } = gs.util;
const { PAL } = gs.palettes;
const { Feel } = gs.effects;
const { Ready } = gs.rounds;

// One-table pinball: tap and hold the left or right half of the screen to flip. Hit bumpers and lanes. Three balls.
const R = PAL.ice, W = 160, H = 160, BR = 3;
// Bumpers only tick over: the points are in the top lanes, which take aimed flips (flailing scores little)
const BUMP = 25, LANE = 100, ALL = 600;
const LP = { x: 50, y: 140 }, RP = { x: 110, y: 140 }, FL = 24;

function make(api) {
  const feel = new Feel({ pixel: true, sound: false, buzz: false });   // the game has its own sounds and buzzes
  const ready = new Ready({ eat: false, text: 'TAP TO SERVE' });       // the first ball waits for a touch
  const F = gs.tweak('Feel', { gravity: 160, flipSpeed: 18, substeps: 8 });
  const sides = new Map();                                             // which side each finger is holding
  let ball, la, ra, lav, rav, lHeld, rHeld, balls, score, bumpers, lights, t, dead, kick;
  // precomputed segment endpoints: the physics substeps must not allocate per segment per frame
  const segs = [{ x1: 6, y1: 160, x2: 6, y2: 30 }, { x1: 154, y1: 160, x2: 154, y2: 30 }, { x1: 6, y1: 30, x2: 40, y2: 6 }, { x1: 40, y1: 6, x2: 120, y2: 6 }, { x1: 120, y1: 6, x2: 154, y2: 30 }, { x1: 6, y1: 112, x2: LP.x, y2: LP.y }, { x1: 154, y1: 112, x2: RP.x, y2: RP.y }, { x1: 30, y1: 70, x2: 22, y2: 84 }, { x1: 130, y1: 70, x2: 138, y2: 84 }];
  function serve() { ball = { x: 80, y: 20, vx: (Math.random() - .5) * 60, vy: 10 }; kick = 0; }
  // surface velocity at parameter u is (svx*u, svy*u); walls pass 0,0 — no objects or closures
  function collideSeg(ax, ay, bx, by, svx, svy) {
    const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy, u = clamp(((ball.x - ax) * dx + (ball.y - ay) * dy) / l2, 0, 1), cx = ax + u * dx, cy = ay + u * dy;
    const ex = ball.x - cx, ey = ball.y - cy, d = Math.hypot(ex, ey);
    if (d < BR + 1 && d > 0) { const nx = ex / d, ny = ey / d; ball.x = cx + nx * (BR + 1); ball.y = cy + ny * (BR + 1);
      const rvx = ball.vx - svx * u, rvy = ball.vy - svy * u, dot = rvx * nx + rvy * ny;
      if (dot < 0) { ball.vx -= 1.5 * dot * nx; ball.vy -= 1.5 * dot * ny; return true; } }
    return false;
  }
  return {
    reset() { la = ra = .45; lav = rav = 0; lHeld = rHeld = false; balls = 3; score = 0; t = 0; dead = 0; bumpers = [{ x: 58, y: 44, r: 8, hit: 0 }, { x: 102, y: 44, r: 8, hit: 0 }, { x: 80, y: 70, r: 9, hit: 0 }]; lights = [0, 0, 0, 0]; sides.clear(); feel.clear(); ready.reset(); serve(); },
    update(dt) {
      feel.update(dt); if (!ready.update(dt)) return;
      t += dt; const n = Math.max(1, F.substeps | 0), h = dt / n;
      for (let s = 0; s < n; s++) {
        const tl = lHeld ? -.5 : .45, tr = rHeld ? -.5 : .45, pl = la, pr = ra;
        la += clamp(tl - la, -F.flipSpeed * h, F.flipSpeed * h); ra += clamp(tr - ra, -F.flipSpeed * h, F.flipSpeed * h); lav = h ? (la - pl) / h : 0; rav = h ? (ra - pr) / h : 0;
        ball.vy += F.gravity * h; ball.x += ball.vx * h; ball.y += ball.vy * h;
        for (const sg of segs) collideSeg(sg.x1, sg.y1, sg.x2, sg.y2, 0, 0);
        if (collideSeg(LP.x, LP.y, LP.x + Math.cos(la) * FL, LP.y + Math.sin(la) * FL, -Math.sin(la) * lav * FL, Math.cos(la) * lav * FL) && lav < -1) sfx(300, .03, 'square', .02);
        if (collideSeg(RP.x, RP.y, RP.x - Math.cos(ra) * FL, RP.y + Math.sin(ra) * FL, Math.sin(ra) * rav * FL, Math.cos(ra) * rav * FL) && rav < -1) sfx(300, .03, 'square', .02);
        for (const bm of bumpers) { const dx = ball.x - bm.x, dy = ball.y - bm.y, d = Math.hypot(dx, dy) || 1; if (d < bm.r + BR) { const nx = dx / d, ny = dy / d; ball.x = bm.x + nx * (bm.r + BR); ball.y = bm.y + ny * (bm.r + BR); const sp = Math.max(110, Math.hypot(ball.vx, ball.vy)); ball.vx = nx * sp; ball.vy = ny * sp; bm.hit = .2; score += BUMP; api.score(score); haptic('light'); sfx(700 + bm.r * 30, .05, 'square', .04); feel.juice.burst(ball.x, ball.y, { n: 5, speed: 45, life: .3, size: 2, color: [R[0], R[1]] }); } }
        if (ball.y < 14 && ball.vy < 0) { const i = clamp((ball.x - 46) / 18 | 0, 0, 3); if (!lights[i]) { lights[i] = 1; score += LANE; api.score(score); sfx(1000, .05, 'square', .03); if (lights.every(v => v)) { lights = [0, 0, 0, 0]; score += ALL; api.score(score); haptic('success'); sfx(1200, .3, 'square', .05, 300); feel.juice.pop(80, 30, `+${ALL}`, { color: R[0], size: 8 }); } } }
        const sp = Math.hypot(ball.vx, ball.vy); if (sp > 320) { ball.vx *= 320 / sp; ball.vy *= 320 / sp; }
      }
      for (const bm of bumpers) bm.hit = Math.max(0, bm.hit - dt);
      if (ball.y > H + 6) { balls--; haptic('warning'); sfx(150, .4, 'triangle', .05, -80); feel.juice.shake(4); if (balls <= 0) return api.over(); serve(); }
    },
    fx(dt) { dead += dt; feel.update(dt); },
    draw(c) {
      c.fillStyle = R[3]; c.fillRect(0, 0, W, H);
      feel.begin(c);
      c.strokeStyle = R[0]; c.lineWidth = 2; c.beginPath(); for (const sg of segs) { c.moveTo(sg.x1, sg.y1); c.lineTo(sg.x2, sg.y2); } c.stroke();
      for (let i = 0; i < 4; i++) { c.fillStyle = lights[i] ? R[0] : R[2]; c.fillRect(46 + i * 18, 9, 10, 3); }
      for (const bm of bumpers) { c.fillStyle = bm.hit ? R[0] : R[1]; c.beginPath(); c.arc(bm.x, bm.y, bm.r, 0, 7); c.fill(); c.fillStyle = R[3]; c.beginPath(); c.arc(bm.x, bm.y, bm.r - 4, 0, 7); c.fill(); }
      c.strokeStyle = R[0]; c.lineWidth = 4; c.lineCap = 'round'; c.beginPath(); c.moveTo(LP.x, LP.y); c.lineTo(LP.x + Math.cos(la) * FL, LP.y + Math.sin(la) * FL); c.moveTo(RP.x, RP.y); c.lineTo(RP.x - Math.cos(ra) * FL, RP.y + Math.sin(ra) * FL); c.stroke();
      if (!dead || (dead * 10 | 0) % 2) { c.fillStyle = R[0]; c.beginPath(); c.arc(ball.x, ball.y, BR, 0, 7); c.fill(); c.fillStyle = R[3]; c.fillRect(ball.x - 1, ball.y - 2, 1, 1); }
      feel.end(c, W, H);
      ready.draw(c, W, H, { pixel: true, color: R[0], y: 100 });
      for (let i = 0; i < balls; i++) { c.fillStyle = R[1]; c.beginPath(); c.arc(12 + i * 7, 150, 2, 0, 7); c.fill(); }
    },
    down(x, y, id = 0) { ready.go(); const left = x < W / 2; sides.set(id, left); if (left) lHeld = true; else rHeld = true; haptic('tick'); sfx(220, .03, 'square', .02); },
    up(x, y, id = 0) {   // lifting one thumb lets go of that flipper only
      sides.delete(id); const held = [...sides.values()]; lHeld = held.includes(true); rHeld = held.includes(false);
    },
    key(k, d) { if (d) ready.go(); if (k === 'ArrowLeft' || k === 'z') lHeld = d; if (k === 'ArrowRight' || k === 'm') rHeld = d; },
  };
}

export default {
  id: 'pocket-pinball', title: 'Pocket Pinball', tag: 'Pocket · Pinball', retro: true, w: W, h: H, pal: 'ice', goal: 1500, music: 'groovy',
  hint: 'Hold the left or right side to flip. Bumpers tick over, but the points are in the four top lanes: aim flips to light them all for a big bonus. Three balls.',
  make,
};

import gs from '../gamescroll.js';
const { sfx } = gs.sound;
const { clamp, flickTracker } = gs.util;
const { haptic } = gs.device;
const { Feel } = gs.effects;
const { icon } = gs.icons;

// Flick the ball up into the hoop. After a few baskets the hoop starts sliding. Three misses end the run.
const W = 360, H = 640, BR = 20, RIM = 46, START = { x: W / 2, y: H - 90 };

function make(api) {
  let SW = 360;   // this card's screen width (per card: a game made without resize, like the checks' bots, stays 360); the 360-wide layout (W) is drawn in the middle
  const OFF = () => (SW - W) / 2;
  const feel = new Feel({ sound: false, buzz: false });   // the game plays its own sounds
  const K = gs.tweak('Feel', {
    gravity: [1500, 600, 2600, 'ball gravity — lower is floatier'],
    flickBase: [1120, 700, 1600, 'upward speed of the softest good flick'],
    flickExtra: [330, 0, 700, 'extra upward speed from a full-power flick'],
  });
  let lives, ball, hoop, score, flick, held, scored, t, net, msg, dead;
  function newBall() { ball = { x: START.x, y: START.y, vx: 0, vy: 0, live: false, passedTop: false, spin: 0 }; scored = false; }
  return {
    resize(w) { SW = w; },
    reset() { lives = 3; hoop = { x: W / 2, y: 190, dir: 1, speed: 0 }; score = 0; flick = flickTracker(); held = false; t = 0; net = 0; msg = null; dead = 0; feel.clear(); newBall(); },
    update(dt) {
      feel.update(dt); t += dt; net = Math.max(0, net - dt * 3);
      hoop.speed = score < 3 ? 0 : Math.min(170, 40 + score * 10);
      hoop.x += hoop.dir * hoop.speed * dt; if (hoop.x < RIM + 20) { hoop.x = RIM + 20; hoop.dir = 1; } if (hoop.x > W - RIM - 20) { hoop.x = W - RIM - 20; hoop.dir = -1; }
      if (msg) msg.life -= dt;
      if (!ball.live) return;
      const steps = 4, h = dt / steps;
      for (let i = 0; i < steps; i++) {
        ball.vy += K.gravity * h; ball.x += ball.vx * h; ball.y += ball.vy * h; ball.spin += ball.vx * h * .03;
        if (ball.x < BR) { ball.x = BR; ball.vx = Math.abs(ball.vx) * .7; } if (ball.x > W - BR) { ball.x = W - BR; ball.vx = -Math.abs(ball.vx) * .7; }
        // Backboard as a static AABB (drawn hoop.x±70, hoop.y-90..-10), same .7 restitution as the walls.
        // The falling lane through the rim opening stays clear, since that ball is in front of the glass.
        {
          const bx0 = hoop.x - 70, bx1 = hoop.x + 70, by0 = hoop.y - 90, by1 = hoop.y - 10;
          const inLane = ball.vy > 0 && Math.abs(ball.x - hoop.x) < RIM - 6 && ball.y < hoop.y;
          if (!inLane) {
            const cx = clamp(ball.x, bx0, bx1), cy = clamp(ball.y, by0, by1);
            let dx = ball.x - cx, dy = ball.y - cy, d = Math.hypot(dx, dy);
            if (d < BR) {
              let nx, ny;
              if (d > 0) { nx = dx / d; ny = dy / d; ball.x = cx + nx * BR; ball.y = cy + ny * BR; }
              else { // centre inside the board: leave by the nearest face
                const dl = ball.x - bx0, dr = bx1 - ball.x, dtp = ball.y - by0, db = by1 - ball.y, m = Math.min(dl, dr, dtp, db);
                if (m === db) { nx = 0; ny = 1; ball.y = by1 + BR; } else if (m === dtp) { nx = 0; ny = -1; ball.y = by0 - BR; }
                else if (m === dl) { nx = -1; ny = 0; ball.x = bx0 - BR; } else { nx = 1; ny = 0; ball.x = bx1 + BR; }
              }
              const dot = ball.vx * nx + ball.vy * ny;
              if (dot < 0) { ball.vx -= 1.7 * dot * nx; ball.vy -= 1.7 * dot * ny; sfx(220, .05, 'triangle', .04); haptic('tick'); }
            }
          }
        }
        if (ball.y < hoop.y - BR) ball.passedTop = true;
        for (const rx of [hoop.x - RIM, hoop.x + RIM]) {   // rim ends behave like small posts
          const dx = ball.x - rx, dy = ball.y - hoop.y, d = Math.hypot(dx, dy);
          if (d < BR + 4 && d > 0) { const nx = dx / d, ny = dy / d, dot = ball.vx * nx + ball.vy * ny; if (dot < 0) { ball.vx -= 1.7 * dot * nx; ball.vy -= 1.7 * dot * ny; sfx(300, .04, 'triangle', .04); haptic('tick'); feel.juice.burst(rx, hoop.y, { n: 4, speed: 110, life: .2, size: 2.5, color: ['#ff7a3d', '#ffffff'], shape: 'spark' }); } ball.x = rx + nx * (BR + 4); ball.y = hoop.y + ny * (BR + 4); }
        }
        if (!scored && ball.passedTop && ball.vy > 0 && Math.abs(ball.y - hoop.y) < 8 && Math.abs(ball.x - hoop.x) < RIM - 6) {
          scored = true; net = 1; const clean = Math.abs(ball.x - hoop.x) < 14; score += clean ? 2 : 1; api.score(score);
          msg = { txt: clean ? 'SWISH +2' : 'NICE', life: .9 }; sfx(clean ? 880 : 660, .18, 'triangle', .06, 200); haptic(clean ? 'success' : 'medium');
          feel.juice.burst(hoop.x, hoop.y + 30, { n: clean ? 22 : 10, speed: clean ? 200 : 130, life: .5, size: 3.5, color: clean ? ['#ffd34a', '#ffffff', '#ff7a3d'] : ['#ffffff', '#ff7a3d'], angle: Math.PI / 2, arc: 2.2, gravity: 300 });
        }
      }
      if (ball.y > H + BR) { if (scored) newBall(); else { sfx(140, .35, 'triangle', .06, -60); haptic('error'); feel.juice.shake(5); if (--lives <= 0) return api.over(); msg = { txt: 'MISS', life: .7 }; newBall(); } }
    },
    fx(dt) { dead += dt; feel.update(dt); if (ball.live) { ball.vy += K.gravity * dt; ball.y += ball.vy * dt; } },
    draw(c) {
      const g = c.createLinearGradient(0, 0, 0, H); g.addColorStop(0, '#2b1a3f'); g.addColorStop(1, '#120c1f'); c.fillStyle = g; c.fillRect(0, 0, SW, H);
      if (OFF() > 0) { c.fillStyle = '#ffffff08'; c.fillRect(OFF(), 0, W, H); }   // the court; the ball bounces off its sides
      c.fillStyle = '#ffffff0d'; c.fillRect(0, H - 40, SW, 40); c.fillStyle = '#ffffff18'; c.fillRect(0, H - 40, SW, 2);
      feel.begin(c); c.translate(OFF(), 0);   // feel.end undoes both, so its flash covers the screen
      // backboard + hoop back
      c.fillStyle = '#ffffff20'; c.fillRect(hoop.x - 70, hoop.y - 90, 140, 80); c.strokeStyle = '#ffffff55'; c.lineWidth = 3; c.strokeRect(hoop.x - 30, hoop.y - 50, 60, 40);
      c.strokeStyle = '#ff7a3d'; c.lineWidth = 6; c.beginPath(); c.ellipse(hoop.x, hoop.y, RIM, 9, 0, Math.PI, 0); c.stroke();
      const drawBall = () => {
        c.save(); c.translate(ball.x, ball.y); c.rotate(ball.spin);
        c.fillStyle = '#ff8a3d'; c.beginPath(); c.arc(0, 0, BR, 0, 7); c.fill();
        c.strokeStyle = '#7a2f0e'; c.lineWidth = 2; c.beginPath(); c.moveTo(-BR, 0); c.lineTo(BR, 0); c.moveTo(0, -BR); c.lineTo(0, BR); c.stroke();
        c.beginPath(); c.arc(-BR * 1.2, 0, BR * .9, -.9, .9); c.stroke(); c.beginPath(); c.arc(BR * 1.2, 0, BR * .9, Math.PI - .9, Math.PI + .9); c.stroke();
        c.restore();
      };
      const ballBehind = ball.live && ball.y < hoop.y && ball.vy > 0;
      if (ballBehind) drawBall();
      // net + rim front
      c.strokeStyle = '#ffffffaa'; c.lineWidth = 2; const sway = net * 6 * Math.sin(t * 30);
      for (let i = -3; i <= 3; i++) { c.beginPath(); c.moveTo(hoop.x + i * RIM / 3.2, hoop.y + 4); c.lineTo(hoop.x + i * RIM / 4.5 + sway, hoop.y + 52 + net * 10); c.stroke(); }
      c.beginPath(); c.moveTo(hoop.x - RIM * .85, hoop.y + 22); c.lineTo(hoop.x + RIM * .85, hoop.y + 22); c.stroke();
      c.strokeStyle = '#ff7a3d'; c.lineWidth = 6; c.beginPath(); c.ellipse(hoop.x, hoop.y, RIM, 9, 0, 0, Math.PI); c.stroke();
      if (!ballBehind) drawBall();
      feel.end(c, SW, H); c.save(); c.translate(OFF(), 0);
      if (!ball.live && !dead) { c.fillStyle = '#ffffff55'; c.font = '600 14px Rubik, sans-serif'; c.textAlign = 'center'; c.fillText('flick up ↑', W / 2, H - 20 - (t * 2 % 1) * 6); }
      for (let i = 0; i < 3; i++) icon(c, 'heart', 24 + i * 24, H - 21, 20, { color: i < lives ? '#ff4d6d' : '#ffffff22' });
      if (msg && msg.life > 0) { c.globalAlpha = clamp(msg.life * 2, 0, 1); c.fillStyle = '#ffd34a'; c.font = '400 16px "Press Start 2P", monospace'; c.textAlign = 'center'; c.fillText(msg.txt, hoop.x, hoop.y - 110); c.globalAlpha = 1; }
      c.restore();
    },
    down(x, y) { x -= OFF(); if (ball.live) return; held = true; flick.start(x, y); },
    move(x, y) { x -= OFF(); if (held) flick.add(x, y); },
    up(x, y) { x -= OFF();
      if (!held) return; held = false; flick.add(x, y); const v = flick.velocity();
      if (v.vy > -300) return;   // not an upward flick
      // Any upward flick clears the rim; a harder flick arcs higher. Sideways motion aims.
      const power = clamp((-v.vy - 300) / 2400, 0, 1); ball.vy = -(K.flickBase + power * K.flickExtra); ball.vx = clamp(v.vx * .35, -420, 420); ball.live = true; sfx(420, .06, 'triangle', .04, 200); haptic('light');
    },
  };
}

export default {
  id: 'hoop-flick', title: 'Hoop Flick', tag: 'Casual · Sports', retro: false, w: W, h: H, maxW: 1400,
  hint: 'Flick the ball up into the hoop — clean swishes score double and bank shots off the board count, but three misses end it.',
  goal: 15, music: 'groovy',
  make,
};

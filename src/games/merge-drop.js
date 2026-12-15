import gs from '../gamescroll.js';
const { sfx } = gs.sound;
const { haptic } = gs.device;
const { clamp } = gs.util;
const { Feel } = gs.effects;
const { Physics } = gs.physics;
const { Things, timed = null } = gs.things;
const ring = timed?.(.4);

// Drop fruit into the jar. Two of the same that touch merge into the next size up. Don't let the pile cross the line.
// The pile is gs.physics (Rapier): circle bodies, solver sleeping, merges on same-tier contact.
// wide screens: the jar keeps its width (it sets how hard it is) and stands in the middle
let W = 360, L = 36, RGT = W - 36;
const H = 640, BOT = 600, LINE = 170;
const SIZES = [13, 18, 24, 31, 39, 48, 58, 69, 81];
const COLS = ['#ff5d73', '#ffb020', '#ffe14d', '#7be38a', '#3ddcc6', '#5aa8ff', '#9a8cff', '#ff7ad9', '#f2f2f2'];

function make(api) {
  const K = gs.tweak('Feel', {
    gravity: [1400, 400, 3000, 'how hard fruit falls'],
    bounce: [.12, 0, .6, 'how bouncy the fruit is'],
    friction: [.35, 0, 1, 'how grippy the fruit is in the pile'],
    cool: [.45, .1, 1.5, 'seconds between drops'],
    grace: [1.2, 0, 3, 'seconds a new fruit is ignored by the lose line'],
    overTime: [1.6, .4, 4, 'seconds held over the line before the round ends'],
  });
  const feel = new Feel({ sound: false, buzz: false });   // the game has its own sounds and buzzes
  let phys, walls, balls, pending, cur, next, aimX, score, cool, over, t, pops, dead;
  const pick = () => Math.random() * 4 | 0;
  function makeWalls() {
    if (walls) for (const w of walls) phys.remove(w);
    const mid = (L + RGT) / 2, hgt = BOT - 60;
    walls = [
      phys.box(mid, BOT + 10, RGT - L + 60, 20, { fixed: true, friction: .6, tag: 'wall' }),
      phys.box(L - 6, 60 + hgt / 2, 12, hgt, { fixed: true, friction: .2, tag: 'wall' }),
      phys.box(RGT + 6, 60 + hgt / 2, 12, hgt, { fixed: true, friction: .2, tag: 'wall' }),
    ];
  }
  function add(x, y, lv, vx = 0, vy = 0) {
    const thing = phys.circle(x, y, SIZES[lv], { bounce: K.bounce, friction: K.friction, density: 1, tag: 'ball' });
    thing.vx = vx; thing.vy = vy;
    const rec = { thing, lv, r: SIZES[lv], born: t, gone: false };
    thing.rec = rec; balls.push(rec); return rec;
  }
  function doMerges() {
    for (const [a, b] of pending) {
      if (a.gone || b.gone) continue;
      a.gone = b.gone = true;
      const lv = a.lv + 1, mx = (a.thing.x + b.thing.x) / 2, my = (a.thing.y + b.thing.y) / 2, vx = (a.thing.vx + b.thing.vx) / 2, vy = (a.thing.vy + b.thing.vy) / 2;
      phys.remove(a.thing); phys.remove(b.thing);
      add(mx, my, lv, vx, vy); score += (lv + 1) * (lv + 2) / 2; api.score(score);
      const pop = { x: mx, y: my, r: SIZES[lv], c: COLS[lv] };
      if (ring) pops.spawn(ring, pop);
      else pops.add({ ...pop, life: .4, update(dt, list) { if ((this.life -= dt) <= 0) list.kill(this); } });
      feel.juice.burst(mx, my, { n: 8 + lv * 3, speed: 110 + lv * 25, life: .45, size: 3 + lv * .4, color: [COLS[lv], COLS[lv - 1], '#ffffff'] }).pop(mx, my - SIZES[lv] - 6, `+${(lv + 1) * (lv + 2) / 2}`, { color: COLS[lv], size: 14 + lv * 2 });
      if (lv > 3) feel.juice.shake(lv - 2);
      haptic(lv > 4 ? 'medium' : 'light'); sfx(300 + lv * 90, .1, 'triangle', .05, 120);
    }
    pending = []; balls = balls.filter(b => !b.gone);
  }
  function drawBall(c, x, y, lv, a = 1) {
    const r = SIZES[lv]; c.globalAlpha = a; c.fillStyle = COLS[lv]; c.beginPath(); c.arc(x, y, r, 0, 7); c.fill();
    c.fillStyle = '#ffffff55'; c.beginPath(); c.arc(x - r * .35, y - r * .35, r * .3, 0, 7); c.fill();
    c.fillStyle = '#1a1626'; c.beginPath(); c.arc(x - r * .25, y + r * .05, Math.max(1.5, r * .08), 0, 7); c.arc(x + r * .25, y + r * .05, Math.max(1.5, r * .08), 0, 7); c.fill(); c.globalAlpha = 1;
  }
  return {
    reset() {
      phys?.free?.(); phys = new Physics({ gravity: K.gravity }); walls = null; makeWalls();
      phys.onHit((a, b) => {
        const ra = a.rec, rb = b.rec;
        if (ra && rb && !ra.gone && !rb.gone && ra.lv === rb.lv && ra.lv < SIZES.length - 1) pending.push([ra, rb]);
      });
      balls = []; pending = []; cur = pick(); next = pick(); aimX = W / 2; score = 0; cool = 0; over = 0; t = 0; pops = new Things(); dead = 0; feel.clear();
    },
    replayFields: ['pops', 'balls'],
    inspect() { return { pops: pops.count(), balls: balls.length }; },
    update(dt) {
      feel.update(dt); t += dt; cool -= dt;
      phys.step(dt);
      if (pending.length) doMerges();   // every same-tier contact merges this frame, not just one
      pops.update(dt);
      const high = balls.some(b => t - b.born > K.grace && b.thing.y - b.r < LINE);
      over = high ? over + dt : Math.max(0, over - dt * 2);   // decays, so one jitter frame below the line doesn't wipe the timer
      if (over > K.overTime) { feel.juice.shake(8); haptic('error'); sfx(140, .5, 'sawtooth', .05, -60); return api.over(); }
    },
    resize(w) {
      const dx = (w - W) / 2; W = w; L += dx; RGT += dx; aimX = (aimX ?? W / 2) + dx;
      if (phys) { makeWalls(); for (const b of balls || []) b.thing.place(b.thing.x + dx, b.thing.y); }
      for (const p of pops?.list || []) p.x += dx;
    },
    fx(dt) { dead += dt; feel.update(dt); },
    draw(c) {
      c.fillStyle = '#1a1626'; c.fillRect(0, 0, W, H);
      feel.begin(c);
      c.fillStyle = '#2a2340'; c.beginPath(); c.roundRect(L - 8, LINE - 30, RGT - L + 16, BOT - LINE + 38, [6, 6, 26, 26]); c.fill();
      c.fillStyle = '#120f1c'; c.fillRect(L, LINE - 30, RGT - L, BOT - LINE + 30);
      c.strokeStyle = over > 0 && (t * 6 | 0) % 2 ? '#ff5d73' : '#ffffff40'; c.setLineDash([8, 8]); c.lineWidth = 2; c.beginPath(); c.moveTo(L, LINE); c.lineTo(RGT, LINE); c.stroke(); c.setLineDash([]);
      for (const b of balls) drawBall(c, b.thing.x, b.thing.y, b.lv);
      for (const p of pops.list) { c.strokeStyle = p.c; c.globalAlpha = p.life * 2; c.lineWidth = 4; c.beginPath(); c.arc(p.x, p.y, p.r * (1.6 - p.life), 0, 7); c.stroke(); c.globalAlpha = 1; }
      if (!dead) {
        const x = clamp(aimX, L + SIZES[cur], RGT - SIZES[cur]);
        let landY = BOT - SIZES[cur];   // the guide stops where the fruit will land: on the pile, not through it
        for (const b of balls) if (Math.abs(b.thing.x - x) < b.r + SIZES[cur]) landY = Math.min(landY, b.thing.y - b.r - SIZES[cur] * .6);
        c.strokeStyle = '#ffffff22'; c.lineWidth = 2; c.beginPath(); c.moveTo(x, 110); c.lineTo(x, Math.max(120, landY)); c.stroke(); drawBall(c, x, 110, cur, cool > 0 ? .4 : 1);
      }
      feel.end(c, W, H);
      c.fillStyle = '#ffffff88'; c.font = '600 12px Rubik, sans-serif'; c.textAlign = 'right'; c.fillText('NEXT', RGT + 6, 60); drawBall(c, RGT - 10, 86, next, .9);
      c.textAlign = 'left'; c.fillText('Drag to aim, let go to drop', L - 12, H - 14);
    },
    down(x) { aimX = x; }, move(x, y, p) { if (p) aimX = x; },
    up(x) { aimX = x; if (cool > 0) return; const r = SIZES[cur]; add(clamp(x, L + r, RGT - r), 110, cur); cur = next; next = pick(); cool = K.cool; sfx(500, .04, 'triangle', .03); },
    key(k, d) { if (!d) return; if (k === 'ArrowLeft') aimX -= 20; if (k === 'ArrowRight') aimX += 20; if (k === ' ') this.up(aimX); },
  };
}

export default {
  id: 'merge-drop', title: 'Merge Drop', tag: 'Casual · Merge', retro: false, w: 360, h: H, maxW: 1400, goal: 120, music: 'happy',
  hint: 'Drop fruit in the jar so matching fruit merge into bigger ones, and keep the pile under the line.',
  make,
};

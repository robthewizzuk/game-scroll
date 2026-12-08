import gs from '../gamescroll.js';
const { sfx } = gs.sound;
const { haptic } = gs.device;
const { rnd } = gs.util;
const { Feel } = gs.effects;

// Tap to throw darts into the spinning wheel. Hit a dart that's already there and the run ends. Fill the quota to break the wheel.
let W = 360, CX = W / 2;   // wide screens: the wheel stays in the middle
const H = 640, CY = 230, RAD = 78, DL = 64, THROW_Y = 560;

function make(api) {
  const feel = new Feel({ sound: false, buzz: false });   // the game has its own sounds and buzzes
  const F = gs.tweak('Feel', {
    spinBase: [2, .5, 5, 'wheel spin in stage 1 (radians a second)'],
    spinRamp: [.25, 0, 1, 'spin added each stage'],
    clearance: [.2, .1, .4, 'landing within this angle of a stuck dart ends the run'],
    quotaBase: [5, 2, 12, 1, 'darts to land in stage 1 (one more each stage)'],
    quotaMax: [12, 4, 20, 1, 'most darts a stage ever asks for'],
    flight: [2200, 800, 4000, 'dart flight speed (pixels a second)'],
    breakTime: [.7, .2, 2, 'seconds the broken wheel falls before the next spins up'],
  });
  let ang, spin, stuck, flying, quota, left, stage, score, t, dead, shards, gems, bounce, phase, breakT, wheelFall, fallV, wg;
  const angDiff = (a, b) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));
  function stageSetup() {
    ang = 0; stuck = []; left = quota = Math.min(F.quotaMax, F.quotaBase + stage); flying = null; phase = rnd(0, 6);   // shards survive: they are the break payoff
    const pre = Math.min(5, stage - 1); for (let i = 0; i < pre; i++) stuck.push(i / pre * Math.PI * 2 + rnd(-.2, .2));
    gems = [];
    if (Math.random() < .6) { for (let i = 0; i < 20; i++) { const g = rnd(0, 6.28); if (stuck.every(a => angDiff(a, g) >= F.clearance + .1)) { gems = [g]; break; } } }   // never park a gem on a pre-stuck dart
  }
  const spinAt = tt => { const base = F.spinBase + stage * F.spinRamp; if (stage % 3 === 0) return base * Math.sin(tt * 1.3 + phase) * 1.4; if (stage % 3 === 2) return (Math.sin(tt * .7 + phase) > 0 ? 1 : -1) * base; return base; };
  const dart = (c, x, y, r, col = '#e8ecf5') => { c.save(); c.translate(x, y); c.rotate(r); c.fillStyle = '#9aa3b5'; c.fillRect(-1.5, -DL / 2, 3, DL * .55); c.fillStyle = col; c.fillRect(-4, 0, 8, DL / 2 - 10); c.fillStyle = '#ff5d73'; c.beginPath(); c.moveTo(0, DL / 2 - 12); c.lineTo(-9, DL / 2); c.lineTo(9, DL / 2); c.fill(); c.restore(); };
  return {
    reset() { stage = 1; score = 0; t = 0; dead = 0; bounce = null; shards = []; breakT = 0; wheelFall = 0; fallV = 0; feel.clear(); stageSetup(); },
    update(dt) {
      feel.update(dt); t += dt; spin = spinAt(t); ang += spin * dt;
      for (let i = shards.length - 1; i >= 0; i--) { const s = shards[i]; s.vy += 900 * dt; s.x += s.vx * dt; s.y += s.vy * dt; s.r += s.vr * dt; if (s.y >= H + 40) shards.splice(i, 1); }
      if (breakT > 0) {   // the old wheel drops away before the new one spins up
        breakT -= dt; fallV += 1400 * dt; wheelFall += fallV * dt;
        if (breakT <= 0) { const keep = shards; stageSetup(); shards = keep; wheelFall = 0; }
        return;
      }
      if (!flying) return;
      flying.y -= F.flight * dt;
      if (flying.y <= CY + RAD) {
        const hitAng = Math.PI / 2 - ang;   // the wheel's local angle that's at the bottom right now
        if (stuck.some(a => angDiff(a, hitAng) < F.clearance)) { dead = 1; bounce = { x: CX, y: CY + RAD + DL / 2, vx: rnd(-200, 200), vy: 300, r: 0 }; flying = null; feel.juice.burst(CX, CY + RAD + 6, { n: 10, speed: 200, life: .3, size: 3, color: ['#ffffff', '#ff9a9a'], shape: 'spark' }).shake(8); haptic('error'); sfx(160, .3, 'sawtooth', .06, -60); return api.over(); }
        feel.juice.burst(CX, CY + RAD, { n: 5, speed: 120, life: .25, size: 2.5, color: ['#d8a46a', '#ffffff'], angle: Math.PI / 2, arc: 1.6 }).shake(1.5);
        stuck.push(hitAng); flying = null; left--; score++; haptic('light'); sfx(420, .05, 'square', .04, -200);
        const gi = gems.findIndex(g => angDiff(g, hitAng) < .22); if (gi >= 0) { gems.splice(gi, 1); score += 5; feel.juice.burst(CX, CY + RAD + 14, { n: 14, speed: 180, life: .5, size: 3.5, color: ['#5ae0ff', '#ffffff'] }).pop(CX + 40, CY + RAD + 20, '+5', { color: '#5ae0ff', size: 20 }); haptic('medium'); sfx(1100, .12, 'triangle', .05); }
        api.score(score);
        if (!left) { for (let i = 0; i < 10; i++) shards.push({ x: CX, y: CY, vx: rnd(-300, 300), vy: rnd(-500, -100), r: 0, vr: rnd(-8, 8) }); stage++; score += 10; api.score(score); feel.juice.shake(7).flash('#ffffff', .2).pop(CX, CY, '+10', { color: '#ffd34a', size: 26 }); haptic('success'); sfx(700, .35, 'sawtooth', .05, 400); breakT = F.breakTime; fallV = 0; wheelFall = 0; }
      }
    },
    resize(w) { W = w; CX = W / 2; },
    fx(dt) { dead += dt; feel.update(dt); if (bounce) { bounce.vy += 1200 * dt; bounce.x += bounce.vx * dt; bounce.y += bounce.vy * dt; bounce.r += 10 * dt; } },
    draw(c) {
      c.fillStyle = '#20141c'; c.fillRect(0, 0, W, H);
      feel.begin(c);
      c.save(); c.translate(CX, CY + wheelFall); c.rotate(ang);
      for (const a of stuck) { c.save(); c.rotate(a - Math.PI / 2); dart(c, 0, RAD + DL / 2 - 6, 0); c.restore(); }
      if (!wg) { wg = c.createRadialGradient(-20, -20, 10, 0, 0, RAD); wg.addColorStop(0, '#d8a46a'); wg.addColorStop(1, '#8a5a2b'); }   // cached: was rebuilt every frame
      c.fillStyle = wg; c.beginPath(); c.arc(0, 0, RAD, 0, 7); c.fill();
      c.strokeStyle = '#6b4220'; c.lineWidth = 2; for (const r of [RAD * .7, RAD * .4]) { c.beginPath(); c.arc(0, 0, r, 0, 7); c.stroke(); }
      for (const g of gems) { c.save(); c.rotate(g - Math.PI / 2); c.fillStyle = '#5ae0ff'; c.beginPath(); c.moveTo(0, RAD + 4); c.lineTo(8, RAD + 14); c.lineTo(0, RAD + 24); c.lineTo(-8, RAD + 14); c.fill(); c.restore(); }
      c.restore();
      for (const s of shards) { c.save(); c.translate(s.x, s.y); c.rotate(s.r); c.fillStyle = '#b07a42'; c.fillRect(-14, -8, 28, 16); c.restore(); }
      if (flying) dart(c, CX, flying.y + DL / 2, 0); else if (!dead && breakT <= 0) dart(c, CX, THROW_Y, 0);
      if (bounce) dart(c, bounce.x, bounce.y, bounce.r, '#ff9a9a');
      feel.end(c, W, H);
      for (let i = 0; i < quota; i++) { c.fillStyle = i < quota - left ? '#ffffff22' : '#ffd34a'; c.fillRect(24, H - 40 - i * 16, 6, 12); }
      c.fillStyle = '#ffffff99'; c.font = '600 13px Rubik, sans-serif'; c.textAlign = 'center'; c.fillText(`Wheel ${stage}`, W / 2, 96);
    },
    down() { if (flying || dead || breakT > 0) return; flying = { y: THROW_Y }; sfx(800, .03, 'triangle', .03, -300); },
    key(k, d) { if (d && k === ' ') this.down(); },
  };
}

export default {
  id: 'dart-wheel', title: 'Dart Wheel', tag: 'Casual · Timing', retro: false, w: 360, h: H, maxW: 1400, goal: 60, music: 'chase',
  hint: 'Tap to land every dart in the spinning wheel without touching another dart — blue gems are bonus points.',
  make,
};

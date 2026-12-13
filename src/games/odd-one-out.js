import gs from '../gamescroll.js';
const { sfx } = gs.sound;
const { haptic } = gs.device;
const { clamp, rnd } = gs.util;
const { Feel } = gs.effects; const { Ready } = gs.rounds;
const { sticker } = gs.gfx;

// A grid of little critters that all look the same, except one. Tap the odd one out.
// The grid grows and the difference gets subtler. A wrong tap costs time.
const H = 640, TOP = 120, SIZE = 340;
let W = 360;   // wide screens: the critters stay in the middle
const BODY = ['#ff8a5a', '#5ac8ff', '#7dd36a', '#c18bff', '#ffd34a'];

function critter(c, x, y, s, f) {
  c.save(); c.translate(x, y); c.scale(s, s); c.rotate(f.tilt);
  c.fillStyle = f.col; c.beginPath(); c.ellipse(0, 0, 20, 18 * f.tall, 0, 0, 7); c.fill();
  c.fillStyle = '#fff'; for (const ex of f.eyes === 1 ? [0] : [-7, 7]) { c.beginPath(); c.arc(ex, -4, 5, 0, 7); c.fill(); c.fillStyle = '#222'; c.beginPath(); c.arc(ex + f.look, -4, 2.4, 0, 7); c.fill(); c.fillStyle = '#fff'; }
  c.strokeStyle = '#222'; c.lineWidth = 2; c.beginPath(); if (f.smile) c.arc(0, 5, 6, .2, Math.PI - .2); else { c.moveTo(-5, 8); c.lineTo(5, 8); } c.stroke();
  if (f.horns) { c.fillStyle = f.col; c.beginPath(); c.moveTo(-12, -12); c.lineTo(-8, -24); c.lineTo(-4, -14); c.fill(); c.beginPath(); c.moveTo(12, -12); c.lineTo(8, -24); c.lineTo(4, -14); c.fill(); }
  if (f.spot) { c.fillStyle = '#00000030'; c.beginPath(); c.arc(9, 8, 3, 0, 7); c.fill(); }
  c.restore();
}

function make(api) {
  const K = gs.tweak('Feel', {
    baseTime: [10, 4, 20, 'seconds to find the first odd ones'],
    minTime: [4, 2, 10, 'fewest seconds per round later on'],
    timeDrop: [.15, 0, .5, 'seconds shaved off per point scored'],
    wrongPenalty: [2, 0, 5, 'seconds a wrong tap costs'],
    hintCost: [3, 0, 8, 'seconds a Space row hint costs'],
  });
  const feel = new Feel({ sound: false, buzz: false });   // the game has its own sounds and buzzes
  let n, base, odd, oddI, time, roundTime, score, t, wrong, ended, hintRow, picBase, picOdd;
  const ready = new Ready({ eat: false });                                            // the clock waits for the first tap
  function round() {
    n = clamp(3 + Math.floor(score / 3), 3, 8);
    base = { col: BODY[Math.random() * 5 | 0], tall: 1, eyes: 2, look: rnd(-2, 2), smile: Math.random() < .5, horns: Math.random() < .4, spot: Math.random() < .4, tilt: 0 };
    odd = { ...base }; const level = Math.min(4, Math.floor(score / 4));
    const tweaks = [
      () => { odd.col = BODY.filter(c => c !== base.col)[Math.random() * 4 | 0]; },
      () => { odd.smile = !base.smile; }, () => { odd.horns = !base.horns; }, () => { odd.eyes = 1; },
      () => { odd.spot = !base.spot; }, () => { odd.look = base.look > 0 ? -2.4 : 2.4; }, () => { odd.tall = 1.18; }, () => { odd.tilt = .35; },
    ];
    // early rounds use bold differences, later ones subtle
    const pool = level < 1 ? tweaks.slice(0, 4) : level < 3 ? tweaks.slice(1, 7) : tweaks.slice(4);
    pool[Math.random() * pool.length | 0]();
    oddI = Math.random() * n * n | 0; time = roundTime = Math.max(K.minTime, K.baseTime - score * K.timeDrop);
    hintRow = null;
    // prerender the two critters once per round: draw() then costs one drawImage each, not ~8 paths
    picBase = sticker(56, 56, g => critter(g, 28, 30, 1, base));
    picOdd = sticker(56, 56, g => critter(g, 28, 30, 1, odd));
  }
  const self = {
    reset() { score = 0; t = 0; wrong = null; ended = false; feel.clear(); ready.reset(); round(); },
    fx(dt) { feel.update(dt); },
    resize(w) { W = w; },
    update(dt) { feel.update(dt); if (ended || !ready.update(dt)) return; t += dt; if (wrong) { wrong.l -= dt; if (wrong.l <= 0) wrong = null; } if (hintRow) { hintRow.l -= dt; if (hintRow.l <= 0) hintRow = null; } time -= dt; if (time <= 0) { ended = true; haptic('error'); sfx(140, .3, 'triangle', .05, -40); return api.over(); } },
    draw(c) {
      c.fillStyle = '#f4efe6'; c.fillRect(0, 0, W, H);
      c.fillStyle = '#00000014'; c.fillRect(W / 2 - 150, 80, 300, 10); c.fillStyle = time < 3 ? '#ff5a5a' : '#5a8aff'; c.fillRect(W / 2 - 150, 80, 300 * clamp(time / roundTime, 0, 1), 10);
      const cs = SIZE / n, s = cs / 52, ox = (W - SIZE) / 2;
      if (hintRow) { c.fillStyle = '#5a8aff33'; c.fillRect(ox, TOP + hintRow.r * cs, SIZE, cs); }
      feel.begin(c);
      for (let i = 0; i < n * n; i++) {
        const x = ox + (i % n + .5) * cs, y = TOP + ((i / n | 0) + .5) * cs;
        (i === oddI ? picOdd : picBase).draw(c, x, y, { scale: s });
        if (wrong && wrong.i === i) { c.strokeStyle = '#ff3d3d'; c.lineWidth = 3; c.beginPath(); c.arc(x, y, cs * .45, 0, 7); c.stroke(); }
      }
      feel.end(c, W, H);
      c.fillStyle = '#5a4a3a'; c.font = '600 14px Rubik, sans-serif'; c.textAlign = 'center'; c.fillText('tap the one that is different', W / 2, 520);
    },
    down(x, y) {
      const cs = SIZE / n, ox = (W - SIZE) / 2, cx = Math.floor((x - ox) / cs), cy = Math.floor((y - TOP) / cs); if (cx < 0 || cy < 0 || cx >= n || cy >= n) return;
      ready.go(); const i = cy * n + cx;
      if (i === oddI) { feel.juice.burst(ox + (cx + .5) * cs, TOP + (cy + .5) * cs, { n: 16, speed: 190, life: .45, size: 4, color: [odd.col, '#ffffff', '#7dff9a'] }); score++; api.score(score); feel.juice.flash('#7dff9a', .4, .33); haptic('success'); sfx(700 + score * 15, .1, 'triangle', .05, 200); round(); }
      else { time -= K.wrongPenalty; wrong = { i, l: .5 }; feel.juice.shake(5).pop(ox + (cx + .5) * cs, TOP + (cy + .5) * cs - 20, `-${K.wrongPenalty}s`, { color: '#ff3d3d', size: 18 }); haptic('warning'); sfx(200, .12, 'triangle', .04, -60); }
    },
    // Space is a paid hint, never a solve: it lights the odd one's row for hintCost seconds
    key(k, d) { if (!d || k !== ' ' || ended) return; ready.go(); time -= K.hintCost; hintRow = { r: oddI / n | 0, l: .8 }; haptic('tick'); sfx(880, .08, 'triangle', .04, 120); },
  };
  return self;
}

export default {
  id: 'odd-one-out', title: 'Odd One Out', tag: 'Casual · Eyes', retro: false, w: 360, h: H, maxW: 1400, goal: 20, music: 'happy',
  hint: 'One critter is different: its colour, eyes, mouth, horns, spot, height or tilt. Tap it before the bar runs out. Wrong taps cost 2 seconds.',
  make,
};

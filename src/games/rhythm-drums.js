import gs from '../gamescroll.js';
const { sfx } = gs.sound;
const { haptic } = gs.device;
const { clamp } = gs.util;
const { Feel } = gs.effects;
const { Ready } = gs.rounds;
const { Beat, Chart } = gs.rhythm;

// Three drum pads, notes fall to the line, tap the pad in time. Timing runs on gs.rhythm: a Beat
// clock that follows the sound as heard (Bluetooth delay allowed for) drives the notes, the beat
// lines and a quiet backing loop, and a Chart judges the taps. Charts are built a stretch at a
// time from short patterns; each new stretch is faster and busier. Misses drain the groove meter.
const W = 360, H = 640, HITY = 520, LANES = 3, LW = W / LANES, SPEED = 340, BARS_PER_CHART = 16;
const COLS = ['#ff5a7a', '#ffd34a', '#4ad3ff'], NAMES = ['KICK', 'SNARE', 'HAT'];
// One bar = 8 steps; digits per lane: K S H
const PATTERNS = [
  ['K.H.', 'S...'], ['K.H.', 'S.H.'], ['K..K', 'S...'], ['KHKH', 'SHSH'], ['K.HK', '.SH.'], ['KK.H', 'S.HS'], ['K.S.', 'K.S.'], ['HHHH', 'KSKS'],
];
function play(lane, vol = 1) {
  if (lane === 0) sfx(110, .12, 'sine', .12 * vol, -70);
  else if (lane === 1) { sfx(220, .08, 'square', .05 * vol, -120); sfx(1400, .05, 'sawtooth', .02 * vol, -600); }
  else sfx(3000, .025, 'square', .02 * vol);
}

function make(api) {
  const K = gs.tweak('Feel', { startBpm: [92, 50, 160, 'starting tempo'], maxBpm: [150, 80, 220, 'fastest tempo'], bpmStep: [10, 0, 40, 'tempo rise per chart stretch'], perfect: [.06, .01, .2, 'perfect window in seconds'], good: [.16, .05, .4, 'good/miss window in seconds'], backing: [.45, 0, 1, 'backing loop volume'] });
  let SW = 360;   // this card's screen width (per card: a game made without resize, like the checks' bots, stays 360); the 360-wide layout (W) is drawn in the middle
  const OFF = () => (SW - W) / 2;
  const feel = new Feel({ sound: false, buzz: false });   // the drums are the sound
  const ready = new Ready({ eat: false });                // the beat waits for the first tap
  const beat = new Beat({ bpm: K.startBpm, steps: 2 });
  let chart, chartStart, bpm, stretch, score, groove, flash, started;
  const localT = () => beat.time - chartStart;
  function newChart() {
    const lanes = ['', '', ''];
    for (let b = 0; b < BARS_PER_CHART; b++) {
      const lvl = Math.min(PATTERNS.length, 2 + Math.floor((stretch * BARS_PER_CHART + b) / 2)), p = PATTERNS[Math.random() * lvl | 0], steps = p[0] + p[1];
      for (let lane = 0; lane < 3; lane++) for (const ch of steps) lanes[lane] += ch === 'KSH'[lane] ? 'x' : '.';
    }
    const combo = chart ? chart.combo : 0;
    chart = new Chart(lanes.join('\n'), { bpm, per: 2, lead: 2, windows: { perfect: K.perfect, good: K.good, miss: K.good } });
    chart.combo = combo; chartStart = beat.time; beat.bpm = bpm; stretch++;
  }
  return {
    resize(w) { SW = w; },
    reset() { bpm = K.startBpm; stretch = 0; chart = null; score = 0; groove = 1; flash = [0, 0, 0]; started = false; beat.stop(); feel.clear(); ready.reset(); newChart(); },
    fx(dt) { feel.update(dt); },
    update(dt) {
      feel.update(dt); for (let i = 0; i < 3; i++) flash[i] = Math.max(0, flash[i] - dt * 5);
      if (!ready.update(dt)) return;
      if (!started) { started = true; beat.start(); chartStart = beat.time; }
      beat.update(dt);
      // backing loop: quiet kick on beats, hat on off-steps, from the same clock the notes use
      if (beat.onBeat) play(0, K.backing); else if (beat.onStep) play(2, K.backing);
      for (const n of chart.missed(localT())) { groove -= .16; haptic('warning'); feel.juice.pop((n.lane + .5) * LW, HITY - 30, 'MISS', { color: '#ff6060', size: 11, font: '"Press Start 2P", monospace', life: .6, rise: 18 }); }
      if (localT() > chart.length + .5) { bpm = Math.min(K.maxBpm, bpm + K.bpmStep); newChart(); }
      if (groove <= 0) { groove = 0; haptic('error'); feel.juice.shake(7); return api.over(); }
    },
    draw(c) {
      const t = started ? localT() : -1.5;
      c.fillStyle = '#140f24'; c.fillRect(0, 0, SW, H);
      c.save(); c.translate(OFF(), 0);
      for (let i = 0; i < LANES; i++) {
        c.fillStyle = i % 2 ? '#1c1631' : '#181229'; c.fillRect(i * LW, 0, LW, H);
        c.globalAlpha = .08 + flash[i] * .35; c.fillStyle = COLS[i]; c.fillRect(i * LW, 0, LW, H); c.globalAlpha = 1;
      }
      // beat lines on the chart's own grid, so they stay on the notes at any tempo
      const spb = 60 / bpm; c.fillStyle = '#ffffff10';
      for (let b = Math.max(0, Math.ceil(t / spb)); b * spb < t + 1.6; b++) { const y = HITY - (b * spb - t) * SPEED; c.fillRect(-OFF(), y, SW, 1); }
      c.restore();
      feel.begin(c); c.translate(OFF(), 0);   // feel.end undoes both, so its flash covers the screen
      c.fillStyle = '#ffffffcc'; c.fillRect(0, HITY - 2, W, 4);
      for (const n of chart.near(t, 2, .2)) {
        const y = HITY - (n.time - t) * SPEED; if (y < -20 || y > H) continue;
        c.fillStyle = COLS[n.lane]; c.beginPath(); c.roundRect(n.lane * LW + 14, y - 12, LW - 28, 24, 12); c.fill();
      }
      for (let i = 0; i < LANES; i++) {
        const cx = (i + .5) * LW, r = 44 + flash[i] * 6;
        c.fillStyle = '#ffffff10'; c.beginPath(); c.arc(cx, 585, r, 0, 7); c.fill();
        c.strokeStyle = COLS[i]; c.lineWidth = 4; c.beginPath(); c.arc(cx, 585, r - 4, 0, 7); c.stroke();
        c.fillStyle = COLS[i]; c.font = '400 9px "Press Start 2P", monospace'; c.textAlign = 'center'; c.fillText(NAMES[i], cx, 589);
      }
      feel.end(c, SW, H); c.save(); c.translate(OFF(), 0);
      // groove meter top-left
      c.fillStyle = '#ffffff22'; c.fillRect(12, 14, 100, 8); c.fillStyle = groove > .3 ? '#7dff9a' : '#ff6060'; c.fillRect(12, 14, 100 * groove, 8);
      if (chart.combo > 4) { c.fillStyle = '#ffd34a'; c.font = '400 10px "Press Start 2P", monospace'; c.textAlign = 'right'; c.fillText(`x${chart.combo}`, W - 12, 22); }
      if (t < 1) { c.fillStyle = '#ffffffcc'; c.font = '600 14px Rubik, sans-serif'; c.textAlign = 'center'; c.fillText('tap the pad as notes cross the line', W / 2, 300); }
      ready.draw(c, W, H, { text: 'Tap a pad to start', y: 350 });
      c.restore();
    },
    down(x, y) { x -= OFF(); ready.go(); if (y < 36) return; hit(clamp(Math.floor(x / LW), 0, 2)); },   // the top HUD strip is not a pad
    key(k, d) { if (!d) return; const i = { a: 0, s: 1, d: 2, ArrowLeft: 0, ArrowDown: 1, ArrowRight: 2 }[k]; if (i != null) { ready.go(); hit(i); } },
  };
  function hit(lane) {
    flash[lane] = 1; play(lane);
    if (!started) return;
    const r = chart.hit(lane, localT());
    if (!r) { if (localT() > 0) { chart.combo = 0; groove -= .04; } return; }   // warm-up taps before the first note are free
    const perfect = r.result === 'perfect', combo = chart.combo;
    feel.juice.burst((lane + .5) * LW, HITY, { n: perfect ? 12 : 6, speed: perfect ? 190 : 120, life: .35, size: 3.5, color: [COLS[lane], '#ffffff'] });
    if (combo && combo % 10 === 0) feel.juice.pop(W / 2, 250, `x${1 + combo / 10} BONUS`, { color: '#ffd34a', size: 18 });
    score += (perfect ? 3 : 1) * (1 + Math.floor(combo / 10)); api.score(score); groove = Math.min(1, groove + .04);
    haptic(perfect ? 'medium' : 'light'); feel.juice.pop((lane + .5) * LW, HITY - 30, perfect ? 'PERFECT' : 'GOOD', { color: perfect ? '#ffd34a' : '#ffffff', size: 11, font: '"Press Start 2P", monospace', life: .5, rise: 15 });
  }
}

export default {
  id: 'rhythm-drums', title: 'Rhythm Drums', tag: 'Casual · Music', retro: false, w: W, h: H, maxW: 1400, goal: 150,
  hint: 'Tap kick, snare and hat as each note crosses the line. Perfect timing scores triple. Misses drain the groove meter.',
  make,
};

import gs from '../gamescroll.js';
const { sfx } = gs.sound;
const { haptic } = gs.device;
const { clamp, rnd } = gs.util;
const { Feel } = gs.effects;
const { Ready } = gs.rounds;
const text = gs.pixel.text;

// A dinosaur skeleton is buried in the quarry. Rub with your finger to brush the dirt away
// gently. Tap to swing the pick, which clears a big hole at once but cracks any bone it hits.
// While you brush, your phone ticks when there's bone under the dirt. Uncover the whole skeleton
// before the light goes; cracked bones lower your score.
const CS = 4;
let W = 176, H = 176;

function make(api) {
  const feel = new Feel({ pixel: true, sound: false, buzz: false });   // the game has its own sounds and buzzes
  const ready = new Ready({ eat: false, text: 'RUB TO BRUSH' });       // the light waits for the first touch
  const K = gs.tweak('Feel', {
    brush: [5.5, 1, 15, 'dirt brushed away per second'],
    light: [34, 10, 90, 'seconds of light on the first dig'],
    lightMin: [16, 5, 60, 'least seconds of light'],
    lightPerDig: [2.5, 0, 10, 'seconds of light lost per dig'],
    finishAt: [.97, .5, 1, 'fraction exposed that finishes a dig'],
    darkOkAt: [.8, .3, 1, 'fraction that still counts when the light goes'],
  });
  let cols, rows, dirt, bone, crack, total, time, digs, score, t, msg, dead, done, brush, tapStart, tickT, scratchT, pendW = 0, pendH = 0, fieldCv = null, fieldCtx = null, expCache = 0;
  const top = 14;
  const SHADE = ['#6a4c30', '#7c5a38', '#8c6840', '#9c7648'];
  function paintCell(i) {   // one cell of the cached field picture (repainted only when its dirt/bone changes)
    if (!fieldCtx) return;
    const g = fieldCtx, cc = i % cols, r = (i / cols) | 0, x = cc * CS, y = r * CS, d = dirt[i];
    if (d > 0) { g.fillStyle = SHADE[clamp(Math.ceil(d), 0, 3)]; g.fillRect(x, y, CS, CS); if (((cc * 7 + r * 13) % 17) === 0) { g.fillStyle = '#5a4028'; g.fillRect(x + 1, y + 1, 1, 1); } }
    else if (bone[i]) { g.fillStyle = crack[i] ? '#b8a890' : '#f0e8d0'; g.fillRect(x, y, CS, CS); if (crack[i]) { g.fillStyle = '#504030'; g.fillRect(x + (r % 2), y + 1, 2, 1); } }
    else { g.fillStyle = '#4a3624'; g.fillRect(x, y, CS, CS); }
  }
  function paintField() {
    fieldCv = document.createElement('canvas'); fieldCv.width = cols * CS; fieldCv.height = rows * CS; fieldCtx = fieldCv.getContext('2d');
    for (let i = 0; i < dirt.length; i++) paintCell(i);
  }
  function line(x0, y0, x1, y1, w) { const n = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0)) * 2 + 1; for (let i = 0; i <= n; i++) { const x = x0 + (x1 - x0) * i / n, y = y0 + (y1 - y0) * i / n; for (let dx = -w; dx <= w; dx++) for (let dy = -w; dy <= w; dy++) { const cx = Math.round(x + dx), cy = Math.round(y + dy); if (cx >= 0 && cx < cols && cy >= 0 && cy < rows) bone[cy * cols + cx] = 1; } } }
  function build() {
    if (pendW) { W = pendW; H = pendH; pendW = 0; }   // a resize stashed mid-dig lands here, between digs
    cols = Math.floor(W / CS); rows = Math.floor((H - top) / CS); dirt = new Float32Array(cols * rows); bone = new Uint8Array(cols * rows); crack = new Uint8Array(cols * rows);
    for (let i = 0; i < dirt.length; i++) dirt[i] = 2 + Math.random() * 1.2;
    // a skeleton: curved spine, skull, ribs, legs and a tail, sized to the pit
    const cx = cols / 2 + rnd(-3, 3), cy = rows * .45, len = cols * rnd(.32, .4), dir = Math.random() < .5 ? 1 : -1, bend = rnd(-.15, .15);
    const sp = i => ({ x: cx + dir * (i - .5) * len * 2, y: cy + Math.sin(i * Math.PI) * -rows * .08 + (i - .5) * rows * bend });
    for (let i = 0; i < 12; i++) { const a = sp(i / 12), b = sp((i + 1) / 12); line(a.x, a.y, b.x, b.y, i > 2 && i < 9 ? 1 : 0); }
    const head = sp(1); line(head.x, head.y, head.x + dir * 5, head.y - 2, 1); line(head.x + dir * 5, head.y - 2, head.x + dir * 9, head.y + 1, 1);
    for (let i = 4; i <= 8; i++) { const p = sp(i / 12); line(p.x, p.y + 1, p.x - dir, p.y + rows * .14, 0); }
    for (const k of [.32, .7]) { const p = sp(k); line(p.x, p.y + 1, p.x + rnd(-2, 2), p.y + rows * .25, 1); line(p.x + rnd(-2, 2), p.y + rows * .25, p.x + dir * 3, p.y + rows * .38, 0); }
    total = bone.reduce((a, b) => a + b, 0); time = Math.max(K.lightMin, K.light - digs * K.lightPerDig); done = 0; expCache = 0; msg = { txt: `DIG ${digs + 1}`, l: 1 }; paintField();
  }
  function exposed() { let n = 0; for (let i = 0; i < bone.length; i++) if (bone[i] && dirt[i] <= 0) n++; return n / total; }
  function cracked() { let n = 0; for (let i = 0; i < bone.length; i++) if (crack[i]) n++; return n / total; }
  function finish(ok) {
    const e = exposed(), cr = cracked(), pts = Math.round(e * 100 * (1 - cr * 1.5) + Math.max(0, time) * 1.5);
    if (ok) { score += Math.max(0, pts); api.score(score); digs++; done = .01; haptic('success'); sfx(880, .4, 'square', .05, 500); feel.juice.burst(W / 2, H / 2, { n: 24, speed: 90, life: .7, size: 2, color: ['#f8e040', '#f0e8d0'] }); msg = { txt: cr < .02 ? 'MUSEUM QUALITY!' : `${Math.round((1 - cr) * 100)}% INTACT`, l: 1.8 }; }
    else { score += Math.round(e * 40); api.score(score); dead = .01; haptic('error'); sfx(140, .5, 'square', .05, -60); msg = { txt: `DARK! ${Math.round(e * 100)}% DUG`, l: 9 }; }
  }
  function brushAt(x, y, dt) {
    const c0 = Math.floor(x / CS), r0 = Math.floor((y - top) / CS); let boneFeel = false;
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) { const c = c0 + dx, r = r0 + dy; if (c < 0 || r < 0 || c >= cols || r >= rows || dx * dx + dy * dy > 5) continue; const i = r * cols + c; if (dirt[i] > 0) { const was = Math.ceil(dirt[i]); dirt[i] -= dt * K.brush; if (dirt[i] <= 0) { dirt[i] = 0; if (Math.random() < .2) feel.juice.burst(c * CS + 2, top + r * CS, { n: 1, speed: 24, life: .3, size: 2, color: ['#a07850'], gravity: 200 }); } if (Math.ceil(dirt[i]) !== was) paintCell(i); if (bone[i]) boneFeel = true; } }
    tickT -= dt; if (boneFeel && tickT <= 0) { haptic('tick'); tickT = .09; }
    scratchT -= dt; if (scratchT <= 0) { scratchT = .07; sfx(1800 + Math.random() * 600, .015, 'triangle', .008); }   // dt-paced scratch, not frame-paced
  }
  function pickAt(x, y) {
    const c0 = Math.floor(x / CS), r0 = Math.floor((y - top) / CS); let hit = 0;
    for (let dy = -3; dy <= 3; dy++) for (let dx = -3; dx <= 3; dx++) { const c = c0 + dx, r = r0 + dy; if (c < 0 || r < 0 || c >= cols || r >= rows || dx * dx + dy * dy > 10) continue; const i = r * cols + c; if (bone[i] && dirt[i] > 0 && !crack[i]) { crack[i] = 1; hit++; } if (dirt[i] > 0 || hit) { dirt[i] = 0; paintCell(i); } }
    feel.juice.burst(x, y, { n: 8, speed: 60, life: .4, size: 2, color: ['#806040'], gravity: 200 });
    if (hit) { haptic('heavy'); sfx(900, .1, 'square', .05, -500); feel.juice.shake(3); feel.juice.pop(x, y - 8, 'CRACK!', { color: '#f86060' }); } else { haptic('medium'); sfx(160, .06, 'square', .05, -60); }
  }
  const self = {
    reset() { digs = 0; score = 0; t = 0; dead = 0; brush = null; tapStart = null; tickT = 0; scratchT = 0; feel.clear(); ready.reset(); build(); },
    fx(dt) { feel.update(dt); },
    resize(w, h) { if (w === W && h === H) return; if (!dirt) { W = w; H = h; return; } pendW = w; pendH = h; },   // never rebuild mid-dig: build() picks the new size up
    update(dt) {
      feel.update(dt); t += dt; const playing = ready.update(dt);
      if (msg) { msg.l -= dt; if (msg.l <= 0) msg = null; }
      if (dead) { dead += dt; if (dead > 1.8) api.over(); return; }
      if (done) { done += dt; if (done > 1.9) build(); return; }
      if (playing) time -= dt;                      // the light only starts to go once you start digging
      if (time <= 0) { time = 0; finish(exposed() >= K.darkOkAt); return; }
      if (playing && brush && brush.on) brushAt(brush.x, brush.y, dt);
      expCache = exposed();
      if (expCache >= K.finishAt) finish(true);
    },
    draw(c) {
      c.fillStyle = '#3a2a1c'; c.fillRect(0, 0, W, H);
      feel.begin(c);
      if (fieldCv) c.drawImage(fieldCv, 0, top);   // the whole pit is one cached picture; only touched cells repaint
      if (brush && brush.on) { c.strokeStyle = '#f8f0d0a0'; c.beginPath(); c.arc(brush.x, brush.y, 9, 0, 7); c.stroke(); }
      feel.end(c, W, H);
      // light fades as time runs out
      if (time < 10) { c.fillStyle = `rgba(10,6,20,${(1 - time / 10) * .55})`; c.fillRect(0, top, W, H - top); }
      c.fillStyle = '#1c140c'; c.fillRect(0, 0, W, top);
      text(c, `${Math.ceil(time)}s`, 4, 4, { color: time < 8 && (t * 4 | 0) % 2 ? '#f86060' : '#f0e8d0' });
      const bw = Math.max(16, Math.min(50, api.scoreArea().x - 34));   // the progress bar stops short of the app's score badge
      c.fillStyle = '#403020'; c.fillRect(30, 4, bw, 6); c.fillStyle = '#f0e8d0'; c.fillRect(30, 4, bw * expCache, 6);
      if (msg) { c.fillStyle = '#000b'; c.fillRect(0, H / 2 - 10, W, 14); text(c, msg.txt, W / 2, H / 2 - 3, { align: 'center', color: dead ? '#f86060' : '#f8e040' }); }
      if (t < 7 && !msg && digs === 0) { c.fillStyle = '#000a'; c.fillRect(0, H - 22, W, 20); text(c, 'RUB: BRUSH (SAFE)', W / 2, H - 19, { align: 'center', color: '#f0e8d0' }); text(c, 'TAP: PICK (CRACKS BONE)', W / 2, H - 10, { align: 'center', color: '#f0e8d0' }); }
      ready.draw(c, W, H, { pixel: true, color: '#f0e8d0', y: H / 2 + 18 });
    },
    down(x, y) { ready.go(); tapStart = { x, y, t }; brush = { x, y, on: false }; },
    move(x, y, p) { if (!p || !brush) return; brush.x = x; brush.y = y; if (Math.hypot(x - tapStart.x, y - tapStart.y) > 5) brush.on = true; },
    up() { const quick = tapStart && t - tapStart.t < .2 && !(brush && brush.on); brush = null; if (quick && !dead && !done) pickAt(tapStart.x, tapStart.y); },
    key() {},
  };
  return self;
}

export default {
  id: 'fossil-dig', title: 'Fossil Dig', tag: 'Advance · Dinosaur', retro: true, era: 'advance', pal: 'lemon', w: 176, h: 176, maxW: 260, maxH: 300, goal: 300,
  music: 'mystery',
  hint: 'Rub to brush dirt off gently (your phone ticks over bone), or tap to swing the pick fast but crack bone — uncover the skeleton before dark.',
  make,
};

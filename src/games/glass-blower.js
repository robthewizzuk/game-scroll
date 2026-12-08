// Glass Blower: a glowing gather of molten glass turns on the blowpipe. A ghost outline shows the vase
// to make. Hold a finger at a height on the glass to puff that band (and its neighbours) outward. The
// glass cools from orange to grey and stops shaping; puff past the outline and it cracks. When it cools
// (or you tap DONE) the vase scores its match. A crack, or a vase under the rising pass mark, costs one of 3 lives.
import gs from '../gamescroll.js';
const { Feel } = gs.effects, { Ready } = gs.rounds;
const { sfx, sounds, notes, bed, noise } = gs.sound, { haptic } = gs.device, { clamp, rnd } = gs.util;
const { sticker } = gs.gfx;

// Fluid height: the vase keeps its size (fair at every height) and slides down into the extra room; the bench and
// its HUD stay on the bottom edge.
const W = 360, N = 26, BH = 380 / N, CX = W / 2;
let H = 640, TOP = 150, BOT = 530;
const DONE = { x: 248, y: 574, w: 96, h: 52 };
function layout(h) { H = h; TOP = 150 + Math.round((h - 640) * .7); BOT = TOP + 380; DONE.y = h - 66; }
const HOT = [255, 196, 90], WARM = [236, 96, 36], COOL = [118, 136, 150];
const mixc = (a, b, k) => a.map((v, i) => Math.round(v + (b[i] - v) * k));
const heatCol = h => h > .5 ? mixc(WARM, HOT, (h - .5) * 2) : mixc(COOL, WARM, h * 2);
const rgb = (c, a = 1) => `rgba(${c[0]},${c[1]},${c[2]},${a})`;
const by = i => TOP + (i + .5) * BH;

function make(api) {
  let SW = 360;   // this card's screen width (per card: a game made without resize, like the checks' bots, stays 360); the 360-wide layout (W) is drawn in the middle
  const OFF = () => (SW - W) / 2;
  const KN = gs.tweak('Feel', {
    puffRate: [78, 20, 200, 2, 'how fast a held band puffs out'],
    coolStart: [8, 3, 20, 0.5, 'seconds before the first vases cool'],
    coolMin: [2.6, 1, 8, 0.2, 'shortest cooling time later on (s)'],
    passStart: [36, 10, 80, 1, 'first pass mark (%)'],
  });
  const feel = new Feel(), ready = new Ready();
  let r, r0, tgt, heat, coolT, vase, made, lives, score, phase, showT, hold, spin, crackAt, last, hiss, t, curY;
  let picQ = -1, vaseDirty = true, bgGrad = null, pipeGrad = null, glowGrad = null, glowQ = -1;
  // the glowing vase (shadowBlur + gradient fill) cached as a picture: redrawn only when r moves or heat crosses a 1/16 step
  const pic = sticker(320, 470, g => {
    if (!r) return;
    const qh = picQ / 16, hc = heatCol(qh);
    g.save(); g.translate(-(CX - 160), -(TOP - 40));
    g.shadowColor = rgb(hc, .9); g.shadowBlur = 40 * qh;
    const bg = g.createLinearGradient(CX - 120, 0, CX + 120, 0);
    bg.addColorStop(0, rgb(mixc(hc, [40, 20, 10], .45))); bg.addColorStop(.5, rgb(mixc(hc, [255, 250, 220], .3 * qh))); bg.addColorStop(1, rgb(mixc(hc, [40, 20, 10], .45)));
    g.fillStyle = bg; outline(g, r); g.fill(); g.restore();
  });

  function profile() {                                   // a vase: a few control radii eased together
    const k = 4 + (Math.random() * 3 | 0), pts = [rnd(16, 30)];
    for (let i = 1; i < k; i++) pts.push(i === k - 1 ? rnd(28, 60) : rnd(34, 118));
    return Array.from({ length: N }, (_, i) => {
      const f = (i + .5) / N * (k - 1), a = Math.min(k - 2, f | 0), u = f - a, e = (1 - Math.cos(u * Math.PI)) / 2;
      return pts[a] + (pts[a + 1] - pts[a]) * e;
    });
  }
  function newVase() {
    vase++; phase = 'shape'; heat = 1; crackAt = -1; last = null; vaseDirty = true;
    coolT = Math.max(KN.coolMin, KN.coolStart - made * .5);   // difficulty follows successes, not attempts
    r0 = Array.from({ length: N }, (_, i) => 10 + 16 * Math.sin(Math.PI * (i + .5) / N) ** .7);
    r = r0.slice(); tgt = profile().map((v, i) => Math.max(v, r0[i] + 12));
  }
  const pass = () => Math.min(80, KN.passStart + made * 4);
  const matchOf = () => {
    let err = 0, span = 0; for (let i = 0; i < N; i++) { err += Math.abs(r[i] - tgt[i]); span += tgt[i] - r0[i]; }
    return clamp(1 - err / Math.max(1, span), 0, 1);
  };
  function finish() {
    if (phase !== 'shape') return;
    phase = 'show'; showT = 1.7; hold = null;
    const pts = crackAt >= 0 ? 0 : Math.round(matchOf() * 100); last = pts;
    if (crackAt < 0 && pts >= pass()) {
      made++; score += pts; api.score(score);
      feel.coin(CX, TOP + 60, { color: '#ffd27a', text: pts + '%', pitch: .8 + pts / 200 });
      notes(pts >= 85 ? 'C5 E5 G5 C6' : pts >= 65 ? 'C5 E5 G5' : 'C5 E5', { len: .07 });
      haptic(pts >= 85 ? 'success' : 'medium');
      if (pts >= 85) feel.juice.burst(CX, (TOP + BOT) / 2, { n: 30, speed: 220, life: .7, size: 3, color: ['#ffffff', '#ffe08a', '#9fd8ff'] });
      return;
    }
    lives--; feel.hurt(CX, (TOP + BOT) / 2);
    if (crackAt < 0) { sounds.sad(); feel.juice.pop(CX, TOP + 60, `UNDER ${pass()}%`, { color: '#ff9a7a', size: 22 }); }
    if (lives <= 0) { feel.lose(); phase = 'end'; hiss?.stop(); hiss = null; api.over(); }
  }
  function crack(i) {
    crackAt = i; sounds.shatter(); haptic('error'); feel.juice.shake(8);
    feel.juice.burst(CX, by(i), { n: 40, speed: 260, life: .8, size: 3, color: ['#e8f4ff', '#9fc4d8', rgb(heatCol(heat))] });
    feel.juice.pop(CX, by(i) - 30, 'CRACK!', { color: '#ff6b5a', size: 28 });
    finish();
  }
  function outline(c, rad, k = 1) {                       // the mirrored profile as one smooth path, no point arrays
    const lx = i => CX - rad[i] * k, rx = i => CX + rad[i] * k;
    c.beginPath(); c.moveTo(CX - rad[0] * k * .8, TOP - 4);
    for (let i = 0; i < N - 1; i++) c.quadraticCurveTo(lx(i), by(i), (lx(i) + lx(i + 1)) / 2, (by(i) + by(i + 1)) / 2);
    const b = rad[N - 1] * k;
    c.lineTo(lx(N - 1), by(N - 1)); c.bezierCurveTo(CX - b, BOT + b * .35, CX + b, BOT + b * .35, rx(N - 1), by(N - 1));
    for (let i = N - 1; i > 0; i--) c.quadraticCurveTo(rx(i), by(i), (rx(i) + rx(i - 1)) / 2, (by(i) + by(i - 1)) / 2);
    c.lineTo(CX + rad[0] * k * .8, TOP - 4); c.closePath();
  }

  return {
    resize(w, h) { SW = w;
      const top0 = TOP; layout(h); const d = TOP - top0;
      if (curY != null) curY += d; if (hold) hold.y += d;
      bgGrad = null; glowGrad = null; vaseDirty = true;
    },
    reset() { hiss?.stop(); hiss = bed({ vol: 0, from: 2600, filter: 'highpass' }); vase = 0; made = 0; lives = 3; score = 0; hold = null; spin = 0; t = 0; curY = (TOP + BOT) / 2; newVase(); feel.clear(); ready.reset(); },
    update(dt) {
      feel.update(dt); t += dt; spin += dt * (2 + heat * 4);
      const puffing = phase === 'shape' && hold && heat > 0 && ready.playing;
      hiss?.set({ vol: puffing ? .02 + heat * .04 : 0, from: 1800 + heat * 1600 }, .08);
      if (feel.frozen || !ready.update(dt)) return;
      if (phase === 'show') { showT -= dt; if (showT <= 0) newVase(); return; }
      if (phase !== 'shape') return;
      heat = Math.max(0, heat - dt / coolT);
      if (puffing) {
        const b = (hold.y - TOP) / BH - .5, rate = KN.puffRate * Math.sqrt(heat); vaseDirty = true;
        for (let j = 0; j < N; j++) {
          const w = Math.exp(-((j - b) ** 2) / 5.2); r[j] += rate * w * dt;
          if (r[j] > tgt[j] + 5) { crack(j); return; }
        }
        if (Math.random() < dt * 10) haptic('tick');
        if (Math.random() < dt * 3) noise(.12, { vol: .025, from: 400, filter: 'lowpass' });
      }
      if (heat <= 0) { sfx(180, .2, 'sine', .04, -60); finish(); }
    },
    fx(dt) { feel.update(dt); spin += dt * 2; hiss?.set({ vol: 0 }, .1); },
    draw(c) {
      c.save(); c.translate(OFF(), 0);
      if (!bgGrad) { bgGrad = c.createLinearGradient(0, 0, 0, H); bgGrad.addColorStop(0, '#1c100c'); bgGrad.addColorStop(1, '#2e1610'); } c.fillStyle = bgGrad; c.fillRect(-OFF(), 0, SW, H);
      const hc = heatCol(heat), mid = (TOP + BOT) / 2, q = Math.round(heat * 16);
      if (!glowGrad || q !== glowQ) { glowQ = q; glowGrad = c.createRadialGradient(CX, mid, 20, CX, mid, 260); glowGrad.addColorStop(0, rgb(hc, .25 * (q / 16) + .04)); glowGrad.addColorStop(1, 'rgba(0,0,0,0)'); }
      c.fillStyle = glowGrad; c.fillRect(-OFF(), 0, SW, H);
      c.fillStyle = '#3a2219'; c.fillRect(-OFF(), H - 92, SW, 92);              // the bench
      c.restore();
      feel.begin(c); c.translate(OFF(), 0);   // feel.end undoes both, so its flash covers the screen
      if (!pipeGrad) { pipeGrad = c.createLinearGradient(CX - 6, 0, CX + 6, 0); pipeGrad.addColorStop(0, '#4a5560'); pipeGrad.addColorStop(.5, '#c9d2da'); pipeGrad.addColorStop(1, '#4a5560'); }
      c.fillStyle = pipeGrad; c.fillRect(CX - 5, 0, 10, TOP + 6);                 // the blowpipe
      for (let i = 0; i < 4; i++) { const yy = ((i * 34 + spin * 30) % 136); c.fillStyle = '#2a3036'; c.fillRect(CX - 5, yy, 10, 2); }
      c.save(); c.setLineDash([6, 6]); c.lineWidth = 2; c.strokeStyle = 'rgba(200,235,255,.55)'; outline(c, tgt); c.stroke(); c.restore();
      if (crackAt < 0 || phase !== 'show' || (t * 8 | 0) % 2) {
        if (vaseDirty || q !== picQ) { picQ = q; vaseDirty = false; pic.redraw(); }
        pic.draw(c, CX - 160, TOP - 40, { anchor: [0, 0] });
        c.save(); outline(c, r); c.clip();                                  // spinning highlights, front bright, back faint
        for (const off of [0, Math.PI]) {
          const s = Math.sin(spin + off), front = Math.cos(spin + off) > 0;
          c.strokeStyle = `rgba(255,255,240,${(front ? .45 : .12) * (.4 + heat * .6)})`; c.lineWidth = front ? 7 : 4; c.lineCap = 'round';
          c.beginPath(); for (let i = 0; i < N; i++) c.lineTo(CX + r[i] * s * .78, by(i)); c.stroke();
        }
        const core = c.createRadialGradient(CX, mid, 4, CX, mid, 90); core.addColorStop(0, `rgba(255,255,220,${.35 * heat})`); core.addColorStop(1, 'rgba(255,255,220,0)');
        c.fillStyle = core; c.fillRect(-OFF(), TOP, SW, BOT - TOP + 40); c.restore();
        if (crackAt >= 0) { c.strokeStyle = '#ffffff'; c.lineWidth = 2; c.beginPath(); let x = CX - r[crackAt] * .6, y = by(crackAt); c.moveTo(x, y); for (let k = 0; k < 6; k++) { x += 14; y += (k % 2 ? -1 : 1) * 12; c.lineTo(x, y); } c.stroke(); }
      }
      if (hold && phase === 'shape' && ready.playing) {                     // the puff marker
        const b = clamp(Math.round((hold.y - TOP) / BH - .5), 0, N - 1), rr = r[b];
        c.strokeStyle = `rgba(255,240,200,${.5 + Math.sin(t * 20) * .2})`; c.lineWidth = 3;
        for (const sd of [-1, 1]) { c.beginPath(); c.moveTo(CX + sd * (rr + 10), by(b)); c.lineTo(CX + sd * (rr + 26), by(b)); c.stroke(); }
      }
      feel.end(c, SW, H); c.save(); c.translate(OFF(), 0);
      // HUD: live match under the app's score badge; heat, lives and DONE on the bench
      const sa = api.scoreArea(), m = phase === 'shape' ? Math.round(matchOf() * 100) : last;
      const hy = Math.max(36, sa.bottom + 24);
      c.fillStyle = 'rgba(20,10,7,.82)'; c.beginPath(); c.roundRect(CX - 92, hy - 21, 184, 47, 14); c.fill();   // backing pill over the blowpipe
      c.textAlign = 'center'; c.fillStyle = '#ffe9c9'; c.font = '700 18px Rubik, sans-serif';
      c.fillText(phase === 'show' ? (crackAt >= 0 ? 'CRACKED' : `${m}% MATCH`) : `match ${m}%`, CX, hy);
      c.font = '500 13px Rubik, sans-serif'; c.fillStyle = '#c9a58f'; c.fillText(`vase ${vase} · pass ${pass()}%`, CX, hy + 18);
      c.textAlign = 'left'; c.fillStyle = '#c9a58f'; c.font = '700 12px Rubik, sans-serif'; c.fillText('HEAT', 18, H - 52);
      c.fillStyle = '#1a0d09'; c.fillRect(56, H - 62, 176, 12); c.fillStyle = rgb(hc); c.fillRect(57, H - 61, 174 * heat, 10);
      for (let i = 0; i < 3; i++) {
        const x = 30 + i * 34, y = H - 26; c.fillStyle = i < lives ? '#ffb15a' : '#4a2c22';
        c.beginPath(); c.moveTo(x - 5, y - 12); c.lineTo(x + 5, y - 12); c.quadraticCurveTo(x + 14, y + 4, x + 6, y + 10); c.lineTo(x - 6, y + 10); c.quadraticCurveTo(x - 14, y + 4, x - 5, y - 12); c.fill();
      }
      const on = phase === 'shape';
      c.fillStyle = on ? '#ffb15a' : '#5a3a2c'; c.beginPath(); c.roundRect(DONE.x, DONE.y, DONE.w, DONE.h, 14); c.fill();
      c.fillStyle = '#2b140c'; c.font = '800 18px Rubik, sans-serif'; c.textAlign = 'center'; c.fillText('DONE', DONE.x + DONE.w / 2, DONE.y + 33);
      ready.draw(c, W, H, { text: 'Hold on the glass to blow', y: H * .5, color: '#fff3df' });
      c.restore();
    },
    down(x, y, id = 0) { x -= OFF();
      if (ready.go()) return;
      if (hold && id !== hold.id) return;   // a second finger can't tap DONE mid-puff
      if (x >= DONE.x && x <= DONE.x + DONE.w && y >= DONE.y - 6 && y <= DONE.y + DONE.h + 6) { sounds.click(); return finish(); }
      if (y > TOP - 30 && y < BOT + 30) hold = { y, id };
    },
    move(x, y, pr, id = 0) { x -= OFF(); if (pr && hold && id === hold.id) hold.y = clamp(y, TOP, BOT); },
    up(x, y, id = 0) { if (hold && id === hold.id) hold = null; },
    key(k, d) {
      if (k === ' ') { if (d) { if (ready.go()) return; hold = { y: curY, id: 'key' }; } else if (hold?.id === 'key') hold = null; }
      if (d && (k === 'ArrowUp' || k === 'ArrowDown')) { curY = clamp(curY + (k === 'ArrowUp' ? -BH : BH), TOP, BOT); if (hold) hold.y = curY; }
      if (d && k === 'Enter') finish();
    },
  };
}

/** @type {import('../gamescroll.js').GameDef} */
export default {
  id: 'glass-blower', title: 'Glass Blower', tag: 'Casual · Craft', retro: false, w: W, h: 640, maxH: 800, maxW: 1400, tick: 60, music: 'calm',
  goal: 300,
  hint: 'Hold a finger at a height on the glowing glass to puff it out to the dotted vase before it cools — past the line it cracks and under the pass mark it slumps.',
  creator: 'Noctizzle',
  make,
};

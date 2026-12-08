import gs from '../gamescroll.js';
const { sfx } = gs.sound;
const { haptic } = gs.device;
const { clamp } = gs.util;
const { Feel } = gs.effects; const { Ready } = gs.rounds;
const { icon } = gs.icons;
const shuffle = gs.math.rng().shuffle;   // a fair shuffle (a sort with a random compare favours some orders)

// A colour word in a different colour of ink. The rule at the top says whether to tap the INK
// or the WORD, and it can flip at any time. The timer shrinks with every right answer.
const H = 640;
let W = 360;   // wide screens: the panel stays in the middle and the buttons grow wider
const BW = () => Math.min((W - 70) / 2, 300), BX = i => W / 2 - BW() - 5 + (i % 2) * (BW() + 10);
const C = [['RED', '#ff4d4d'], ['BLUE', '#3d8bff'], ['GREEN', '#3dd17a'], ['YELLOW', '#ffd34a']];

function make(api) {
  const feel = new Feel({ sound: false, buzz: false });   // the game has its own sounds and buzzes
  const ready = new Ready();                                            // the answer clock waits for the first tap
  const K = gs.tweak('Feel', {
    startTime: [3, 1.5, 5, 'seconds to answer at the start'],
    minTime: [1.1, .6, 2, 'least seconds to answer late on'],
    flipFrom: [4, 0, 12, 'score where the rule starts flipping'],
    shuffleFrom: [10, 4, 25, 'score where the buttons start shuffling'],
    streakBonus: [2, 0, 5, 'extra points every 5 correct in a row'],
  });
  let lives, word, ink, rule, time, limit, score, t, flip, shake, btnOrder, streak;
  function next() {
    word = Math.random() * 4 | 0; do ink = Math.random() * 4 | 0; while (ink === word && Math.random() < .8);
    if (score >= K.flipFrom && Math.random() < .3) { rule = rule === 'ink' ? 'word' : 'ink'; flip = 1; haptic('warning'); }
    limit = Math.max(K.minTime, K.startTime - score * .07); time = limit;
    if (score >= K.shuffleFrom) btnOrder = shuffle(btnOrder);
  }
  const self = {
    resize(w) { W = w; },
    reset() { lives = 3; rule = 'ink'; score = 0; streak = 0; t = 0; flip = 0; shake = 0; btnOrder = [0, 1, 2, 3]; feel.clear(); ready.reset(); next(); },
    fx(dt) { feel.update(dt); },
    update(dt) { feel.update(dt); if (!ready.update(dt)) return; t += dt; flip = Math.max(0, flip - dt * 2); shake = Math.max(0, shake - dt * 3); time -= dt; if (time <= 0) self.miss(); },
    miss() { streak = 0; shake = 1; feel.juice.shake(6).flash('#ff4d4d', .2); haptic('error'); sfx(140, .3, 'square', .05, -40); if (--lives <= 0) return api.over(); next(); },
    draw(c) {
      c.fillStyle = '#16131f'; c.fillRect(0, 0, W, H);
      feel.begin(c);
      c.fillStyle = flip ? `rgba(255,255,255,${flip * .25})` : '#ffffff10'; c.beginPath(); c.roundRect(W / 2 - 140, 80, 280, 60, 14); c.fill();
      c.fillStyle = '#fff'; c.font = '400 13px "Press Start 2P", monospace'; c.textAlign = 'center'; c.fillText(rule === 'ink' ? 'TAP THE INK' : 'TAP THE WORD', W / 2, 117);
      for (let i = 0; i < 3; i++) icon(c, 'heart', W / 2 - 28 + i * 28, 53, 20, { color: i < lives ? '#ff4d6d' : '#ffffff22' });
      c.fillStyle = '#ffffff20'; c.fillRect(W / 2 - 140, 160, 280, 8); c.fillStyle = time / limit < .3 ? '#ff4d4d' : '#ffffffcc'; c.fillRect(W / 2 - 140, 160, 280 * clamp(time / limit, 0, 1), 8);
      c.save(); c.translate(W / 2 + (shake ? Math.sin(t * 80) * 6 * shake : 0), 290);
      c.fillStyle = C[ink][1]; c.font = '800 54px Rubik, sans-serif'; c.fillText(C[word][0], 0, 0); c.restore();
      btnOrder.forEach((k, i) => {
        const x = BX(i), y = 380 + (i / 2 | 0) * 110;
        c.fillStyle = C[k][1]; c.beginPath(); c.roundRect(x, y, BW(), 95, 18); c.fill();
        c.fillStyle = '#00000050'; c.font = '700 16px Rubik, sans-serif'; c.fillText(C[k][0], x + BW() / 2, y + 54);
      });
      feel.end(c, W, H);
      ready.draw(c, W, H, { y: 352 });
    },
    down(x, y) {
      if (ready.go()) return;
      let i = -1; for (let j = 0; j < 4; j++) { const bx = BX(j), by = 380 + (j / 2 | 0) * 110; if (x >= bx && x <= bx + BW() && y >= by && y <= by + 95) i = j; }
      if (i < 0) return; const k = btnOrder[i];
      const want = rule === 'ink' ? ink : word;
      if (k === want) { streak++; score++; feel.juice.burst(BX(i) + BW() / 2, 380 + (i / 2 | 0) * 110 + 47, { n: 12, speed: 170, life: .4, size: 4, color: [C[k][1], '#ffffff'] }); if (streak % 5 === 0) { score += K.streakBonus; feel.juice.pop(W / 2, 340, `STREAK +${K.streakBonus}`, { color: '#ffd34a', size: 20 }); if (streak === 15) lives = Math.min(3, lives + 1); } api.score(score); haptic('light'); sfx(600 + score * 10, .05, 'square', .04, 150); next(); }
      else self.miss();
    },
    key(k, d) { if (!d) return; const i = { 1: 0, 2: 1, 3: 2, 4: 3 }[k]; if (i != null) { const idx = btnOrder.indexOf(i); self.down(BX(idx) + BW() / 2, 380 + (idx / 2 | 0) * 110 + 47); } },
  };
  return self;
}

export default {
  id: 'colour-word', title: 'Colour Word Trap', tag: 'Casual · Brain', retro: false, w: 360, h: H, maxW: 1400, goal: 25, music: 'puzzle',
  hint: 'Tap the INK colour or the WORD colour as the banner says — the rule flips without warning and three misses ends the run.',
  make,
};

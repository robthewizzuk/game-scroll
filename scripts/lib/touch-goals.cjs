// Optional real-time runs for two games random taps rarely solve. No changes to the
// clock, input handlers, random seed or game state. Every action uses the touch surface.
const assert = require('node:assert/strict');

async function beatGoal({ page, open, wait, tap, leave }) {
  await open('beat-crypt');
  await page.evaluate(async () => {
    const gs = (await __gs.gs()).default, proto = gs.rhythm.Beat.prototype;
    const start = proto.start;
    proto.start = function () { phone.beat = this; return start.apply(this, arguments); };
    phone.floorColors = gs.palettes.PAL.moss.slice(2);
  });
  await tap([80, 85]);
  await wait(() => phone.beat?.running);
  const visited = new Set();
  let known = 0, score, goal, steps = 0;
  for (let n = 1; n < 150; n++) {
    await wait(n => __gs.active.state !== 'playing' || phone.beat.beat >= n - .08, n);
    const room = await page.evaluate(() => {
      const s = __gs.active;
      const cell = ([x, y]) => Math.round((x - 26) / 12) + 9 * Math.round((y - 20) / 12);
      const tiles = phone.rects.filter(([, , w, h, color]) => w === 12 && h === 12 && phone.floorColors.includes(color));
      const sprites = phone.sprites.map(cell);
      return { goal: s.def.goal, score: s.score, hero: sprites.pop(), sprites, cells: tiles.map(cell), state: s.state, beat: phone.beat.beat };
    });
    ({ goal, score } = room);
    if (score >= goal || room.state !== 'playing') break;
    if (room.beat > n + .18) { n = Math.floor(room.beat); continue; }
    if (room.cells.length < known) visited.clear();   // fresh room
    known = room.cells.length;
    // Prefer the nearest visible gem, warden or stairs. Otherwise explore the
    // nearest unvisited tile along passages already revealed by the torch.
    const start = room.hero, prev = new Map([[start, null]]);
    visited.add(start);
    for (const [cell] of prev) for (const d of [-1, 1, 9, -9]) {
      const z = cell + d;
      if (room.cells.includes(z) && !prev.has(z)) prev.set(z, cell);
    }
    const order = [...prev.keys()].slice(1);
    let next = order.find(z => room.sprites.includes(z)) ?? order.find(z => !visited.has(z));
    if (next == null) { visited.clear(); next = order[0]; }
    assert(next != null, 'no visible passage');
    while (prev.get(next) !== start) next = prev.get(next);
    await tap([32 + (next % 9) * 12, 26 + Math.floor(next / 9) * 12]);
    steps++;
  }
  console.log('Beat Crypt timed touches', { score, goal, steps });
  assert(score >= goal);
  await leave();
}

// Estimate where a button-blown bubble reaches flower height. The random
// spread, wobble and future changes of wind are unknown to the test.
function aim(distance, angle, wind) {
  const dt = 1 / 60, drag = Math.exp(-.4 * dt), speed = 1.88;
  let best;
  for (let pitch = -1.1; pitch < .12; pitch += .005) {
    const co = Math.cos(pitch), si = Math.sin(pitch);
    let height = .25 * si - .05, forward = .25 * co, side = 0;
    let vy = speed * si + .15, vf = speed * co, vs = 0;
    for (let t = 0; height > -.99 && t < 6; t += dt) {
      vy = Math.max(-.45, (vy - .32 * dt) * drag);
      vf *= drag; vs = (vs + wind * co * dt) * drag;
      height += vy * dt; forward += vf * dt; side += vs * dt;
    }
    const error = Math.abs(Math.hypot(forward, side) - distance);
    if (!best || error < best.error) best = { pitch, yaw: angle + Math.atan2(side, forward), error };
  }
  return best;
}

async function gardenGoal({ page, open, wait, tap, down, move, up, leave }) {
  const { w, h } = await open('bubble-garden');
  await wait(() => window.__hdView?.camState === 'denied');
  await page.evaluate(() => {
    const v = __hdView, pointers = v.pointers, c = __gs.active.ctx, text = c.fillText;
    v.pointers = function (c, w, h, targets) {
      phone.buds = targets.map(t => [t.p.x, t.p.z]);
      return pointers.apply(this, arguments);
    };
    c.fillText = function (t) {
      if (t.startsWith('BREEZE ')) phone.wind = t.slice(7);
      return text.apply(this, arguments);
    };
  });
  const button = [w - 74, h - 59], last = new Map();
  await tap(button);
  await wait(() => phone.wind && phone.buds?.length);
  let score, goal, next = 0, bursts = 0;
  for (let i = 0; i < 95; i++) {
    await wait(t => phone.time >= t || __gs.active.state !== 'playing', next);
    const view = await page.evaluate(() => ({
      t: phone.time, score: __gs.active.score, goal: __gs.active.def.goal, state: __gs.active.state,
      yaw: __hdView.yaw, pitch: __hdView.pitch, buds: phone.buds, wind: phone.wind,
    }));
    ({ goal, score } = view);
    if (score >= goal || view.state !== 'playing') break;
    const wind = (view.wind[0] === '→' ? 1 : view.wind[0] === '←' ? -1 : 0) * .25 * view.wind.length / 3;
    const targets = view.buds.map(([x, z]) => {
      const yaw = Math.atan2(-x, -z), distance = Math.hypot(x, z), id = [x, z].join(',');
      const cost = Math.abs(view.yaw - yaw) * .3 + Math.abs(distance - 2.67);
      return { distance, yaw, cost, id };
    }).filter(b => view.t - (last.get(b.id) ?? -100) >= 3.3);   // let previous bubbles arrive
    targets.sort((a, b) => a.cost - b.cost);
    if (!targets.length) { next = view.t + .2; continue; }
    const target = targets[0], shot = aim(target.distance, target.yaw, wind);
    const dx = (view.yaw - shot.yaw) / .007, dy = (view.pitch - shot.pitch) / .006;
    const drags = Math.ceil(Math.max(1, Math.abs(dx) / (.4 * w), Math.abs(dy) / (.4 * h)));
    for (let j = 0; j < drags; j++) {
      await down([w / 2, h / 2]);
      await move([w / 2 + dx / drags, h / 2 + dy / drags]);
      await up();
    }
    last.set(target.id, view.t);
    await down(button);
    await wait(t => phone.time >= t, view.t + .56);
    await up();
    next = view.t + 1.14; bursts++;
  }
  console.log('Bubble Garden touch-only bursts', { score, goal, bursts });
  assert(score >= goal);
  assert.deepEqual(await page.evaluate(() => phone.active()), []);
  await leave();
}

exports.goals = async function goals(fixture) {
  await beatGoal(fixture);
  await gardenGoal(fixture);
};

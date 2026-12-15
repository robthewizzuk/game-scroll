// Real touch through the first in-world interaction. Read the game's public
// observations. No teleport, control overrides, clock edits or saved progress.
const assert = require('node:assert/strict');

async function board(page) {
  const point = await page.evaluate(() => {
    const s = __gs.active, r = s.canvas.getBoundingClientRect(), p = s.game.inspect();
    return [r.x + p.rideX * r.width / s.w, r.y + p.rideY * r.height / s.h];
  });
  await page.touchscreen.tap(...point);
  await page.waitForFunction(() => {
    const p = __gs.active.game.inspect();
    return p.ride && !p.boarding;
  }, null, { timeout: 15000 });
  return { boarded: true };
}

const limit = (n, cap = 1) => Math.max(-cap, Math.min(cap, n));
const wrap = r => Math.atan2(Math.sin(r), Math.cos(r));

async function deliver(page) {
  const start = await page.evaluate(() => {
    const s = __gs.active, r = s.canvas.getBoundingClientRect();
    return { x: r.x, y: r.y, w: s.w, h: s.h, sx: r.width / s.w, sy: r.height / s.h, game: s.game.inspect() };
  });
  const { game, x, y, w, h, sx, sy } = start;
  const { points, stick, drop } = game;
  assert(points?.length >= 5 && game.delivered === 0, 'expected the opening city route');
  // The seeded first drop is behind the van, round one corner. Turn into
  // the opposite lane first, leave room at the kerb and approach the door
  // beyond the parked car. Steer towards a point a few metres ahead.
  const lane = points[2][0] + 1.15, corner = points[3][1] - 1.7;
  const session = await page.context().newCDPSession(page);
  const send = (type, dx = 0, dy = 0) => {
    const length = Math.hypot(dx, dy), scale = stick * (length ? .88 + .12 / length : 1);
    const pos = { id: 3, x: x + sx * (w * .25 + dx * scale), y: y + sy * (h * .8 + dy * scale) };
    return session.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [pos] });
  };
  let stage = 0, p = game, lastTime = 0;
  try {
    await send('touchStart');
    const until = Date.now() + 120000;
    for (let i = 0; Date.now() < until; i++) {
      p = await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => {
        resolve({ ...__gs.active.game.inspect(), score: __gs.active.score });
      })));
      if (p.delivered) {
        assert.equal(p.delivered, 1);
        assert.equal(p.score, 1);
        assert(p.time > lastTime, 'the delivery added time');
        assert(p.drop.x !== drop.x || p.drop.z !== drop.z, 'another destination appeared');
        return { delivered: p.delivered, score: p.score, touches: i };
      }
      if (p.time <= 0) break;
      lastTime = p.time;
      const { angle, speed } = p, d = Math.hypot(drop.x - p.x, drop.z - p.z);
      let aim = Math.PI / 2, desired = 5.3;
      if (!stage && angle < -4) stage = 1;
      if (stage === 1) {
        aim = Math.atan2(8, lane - p.x);
        desired = corner - p.z < 12 ? 7 : corner - p.z < 18 ? 10 : 13;
        if (corner - p.z < 5) stage = 2;
      }
      if (stage === 2) {
        aim = Math.atan2(corner - p.z, 7);
        desired = drop.x - p.x < 12 ? 7 : p.x > lane + 6 ? 12 : 6.5;
        if (drop.x - p.x < 4.5) stage = 3;
      }
      if (stage === 3) {
        aim = Math.atan2(drop.z - p.z, drop.x + 1.3 - p.x);
        desired = d < 7 ? 3.7 : 6.4;
      }
      const steer = stage === 0 ? -.98 : limit(wrap(aim - angle) * 1.95, .94);
      const throttle = limit(-(desired / 21 - .35 + (desired - speed) * .11) / 1.4, .72);
      await send('touchMove', steer, throttle);
    }
    throw Error('No delivery on leg ' + stage + ' at ' + JSON.stringify(p));
  } finally {
    try { await send('touchEnd'); } finally { await session.detach(); }
  }
}

module.exports = async (page, id) => {
  if (id === 'solis-bay') return board(page);
  if (id === 'parcel-dash') return deliver(page);
  return {}; // Long Shadow already entered the mission in firstMove().
};

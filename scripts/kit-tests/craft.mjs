// Kit test part "craft": node scripts/kit-test.mjs craft   (every part: npm run kit-test)
import assert from 'node:assert/strict';

{
  const { Plane, Boat, Hover } = await import('../../src/kit/craft.js');
  const p = new Plane({ at: { x: 0, y: 100, z: 0 }, speed: 40 }); p.throttle = .7;
  for (let i = 0; i < 300; i++) p.update(1 / 60);
  assert.ok(Math.abs(p.pos.y - 100) < 8, 'level flight holds height: ' + p.pos.y);
  const h0 = p.heading; for (let i = 0; i < 25; i++) p.update(1 / 60, { roll: 1 }); for (let i = 0; i < 90; i++) p.update(1 / 60);
  assert.ok(Math.sin(p.heading - h0) > .1, 'rolling right turns right');
  const g = new Plane({ at: { x: 0, y: 1, z: 0 }, speed: 0, ground: () => 0 }); assert.ok(g.onGround, 'starts on the runway');
  let up = false; for (let i = 0; i < 900; i++) { g.update(1 / 60, { throttle: 1, pitch: g.speed > 25 ? .6 : 0 }); if (!g.onGround && g.altitude > 5) { up = true; break; } }
  assert.ok(up && !g.crashed, 'takes off');
  const water = { height: () => 0, normal: () => ({ x: 0, y: 1, z: 0 }) };
  const b = new Boat(water); for (let i = 0; i < 180; i++) b.update(1 / 60, { throttle: 1 }); assert.ok(b.speed > 5 && Math.abs(b.y) < 1, 'boat speeds up on the water');
  const hv = new Hover({ at: { x: 0, y: 2, z: 0 } }); for (let i = 0; i < 120; i++) hv.update(1 / 60, { y: 1 }); assert.ok(hv.speed > 3, 'hover moves');
  console.log('craft: level flight, banked turn, takeoff, boat, hover ok');
}

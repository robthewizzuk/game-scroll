// Kit test part "physics": node scripts/kit-test.mjs physics   (every part: npm run kit-test)
import assert from 'node:assert/strict';
const { Physics, loadPhysics } = await import('../../src/kit/physics.js');

let threw = null; try { new Physics(); } catch (e) { threw = e; }
assert.ok(threw?.kitLoading, 'Physics before load throws StillLoading with kitLoading');
await threw.kitLoading; await loadPhysics();

// a box falls and lands on the floor of walls
{
  const p = new Physics({ gravity: 900, walls: [0, 0, 300, 400] });
  const box = p.box(150, 50, 30, 30);
  let hits = 0, maxSpeed = 0; p.onHit((a, b, speed) => { hits++; maxSpeed = Math.max(maxSpeed, speed); });
  for (let i = 0; i < 180; i++) p.step(1 / 60);
  assert.ok(Math.abs(box.y - 385) < 3, 'box rests on floor, y=' + box.y);
  assert.ok(hits >= 1 && maxSpeed > 300, 'hit reported with speed ' + maxSpeed);
  assert.ok(box.onGround(), 'onGround');
  assert.ok(p.at(150, 385) === box, 'at() finds the box');
  const r = p.ray(150, 10, 150, 400); assert.ok(r.thing === box, 'ray hits box'); assert.ok(Math.abs(r.y - 370) < 3, 'ray y ' + r.y);
}

// a tilted box tumbles (rotation works)
{
  const p = new Physics({ walls: [0, 0, 300, 400] });
  const b = p.box(150, 300, 80, 20, { angle: .6 });
  for (let i = 0; i < 240; i++) p.step(1 / 60);
  assert.ok(Math.abs(Math.sin(b.angle)) < .05, 'plank settles flat, angle ' + b.angle);
}

// pendulum on a hinge keeps its length; rope holds a weight
{
  const p = new Physics();
  const bob = p.circle(200, 100, 10);
  p.hinge(null, bob, 100, 100);
  for (let i = 0; i < 60; i++) p.step(1 / 60);
  assert.ok(Math.abs(Math.hypot(bob.x - 100, bob.y - 100) - 100) < 3, 'pendulum length');
  const w = p.circle(300, 200, 10, { density: 2 });
  p.rope(null, 300, 0, w, 300, 200, { links: 10 });
  for (let i = 0; i < 120; i++) p.step(1 / 60);
  assert.ok(w.y < 215, 'rope holds weight, y=' + w.y);
}

// spring, weld, grab, blast, remove, groups, sensor
{
  const p = new Physics({ walls: [0, 0, 400, 400] });
  const a = p.box(100, 380, 40, 40), b = p.box(140, 380, 40, 40);
  p.weld(a, b, 120, 380);
  for (let i = 0; i < 30; i++) p.step(1 / 60);
  assert.ok(Math.abs(b.x - a.x - 40) < 2, 'weld keeps distance');
  const g = p.grab(100, 380); assert.ok(g);
  for (let i = 0; i < 60; i++) { g.move(100, 200); p.step(1 / 60); }
  assert.ok(a.y < 300, 'grab lifts, y=' + a.y); g.release();
  const c = p.circle(300, 380, 10); p.step(1 / 60); p.blast(290, 385, 60, 800); p.step(1 / 60);
  assert.ok(c.vx > 100, 'blast pushes');
  p.remove(c); assert.ok(!p.things.includes(c));
  const g1 = p.circle(200, 100, 10, { group: 3 }), g2 = p.circle(200, 60, 10, { group: 3 });
  for (let i = 0; i < 120; i++) p.step(1 / 60);
  assert.ok(Math.abs(g1.y - g2.y) < 5, 'same group passes through');
  const s = p.box(50, 50, 20, 20, { sensor: true, fixed: true }); let sensed = false;
  p.onHit((x, y) => { if (x === s || y === s) sensed = true; });
  p.circle(50, 10, 5); for (let i = 0; i < 30; i++) p.step(1 / 60);
  assert.ok(sensed, 'sensor reports');
  const sp = p.circle(300, 100, 10); p.spring(null, sp, 300, 50, 300, 100, { stiffness: 3 });
  for (let i = 0; i < 300; i++) p.step(1 / 60);
  assert.ok(sp.y < 150, 'spring holds, y=' + sp.y);
}
// a hit's speed is taken where the two touch: a toppling post meets with its top, faster than its middle
{
  const p = new Physics({ gravity: 900 });
  p.box(200, 420, 600, 40, { fixed: true });
  const ball = p.circle(250, 387, 13, { density: .8 });
  const post = p.box(200, 360, 80, 10, { angle: Math.PI / 2 + .25 });
  let met = 0, middle = 0; p.onHit((a, b, speed) => { if ((a === post && b === ball) || (a === ball && b === post)) { met = speed; middle = post.speed; } });
  for (let i = 0; i < 120 && !met; i++) p.step(1 / 60);
  assert.ok(met > 180 && met > middle * 1.6, 'a toppling post meets the ball with its top: ' + met.toFixed(0) + ' at the top, its middle ' + middle.toFixed(0));
}

// contacts() and squeeze(): what presses on a thing, and how hard it is squeezed (things falling on it, sleeping or not)
{
  const g = 900, p = new Physics({ gravity: g });
  p.box(200, 420, 600, 40, { fixed: true });
  const ball = p.circle(200, 387, 13, { density: .8 });
  for (let i = 0; i < 60; i++) p.step(1 / 60);
  const weight = ball.mass * g, under = p.contacts(ball);
  assert.equal(under.length, 1, 'resting on the ground: one contact');
  assert.ok(Math.abs(under[0].force / weight - 1) < .05 && under[0].ny < -.99, 'the ground holds up its weight: ' + (under[0].force / weight).toFixed(2) + ' of it, pushing up ' + under[0].ny.toFixed(2));
  assert.ok(p.squeeze(ball) < weight * .05, 'resting alone is no squeeze: ' + (p.squeeze(ball) / weight).toFixed(2));
  const plank = p.box(200, 362, 76, 10);
  for (let i = 0; i < 90; i++) p.step(1 / 60);
  const k1 = p.squeeze(ball) / weight, want1 = plank.mass / ball.mass;
  assert.ok(Math.abs(k1 - want1) < want1 * .08, 'a plank on top squeezes it by the plank\'s weight: ' + k1.toFixed(2) + ', want ' + want1.toFixed(2));
  const rock = p.box(200, 330, 40, 40, { density: 2.2 });
  for (let i = 0; i < 300; i++) p.step(1 / 60);
  const k2 = p.squeeze(ball) / weight, want2 = (plank.mass + rock.mass) / ball.mass;
  assert.ok(ball.sleeping, 'the pile has gone to sleep');
  assert.ok(Math.abs(k2 - want2) < want2 * .08, 'and still squeezes while it sleeps: ' + k2.toFixed(2) + ', want ' + want2.toFixed(2));
  // squeezed from the sides, with no weight on it: still a squeeze
  const q = new Physics({ gravity: 0 });
  const mid = q.circle(200, 200, 10), l = q.box(170, 200, 20, 20, { vx: 0 }), r = q.box(230, 200, 20, 20);
  for (let i = 0; i < 20; i++) { l.force(4000, 0); r.force(-4000, 0); q.step(1 / 60); }
  const side = q.squeeze(mid), want3 = l.mass * 4000;
  assert.ok(Math.abs(side - want3) < want3 * .15, 'pushed together from both sides: ' + side.toFixed(0) + ', want about ' + want3.toFixed(0));
  q.remove(r); q.step(1 / 60);
  assert.ok(q.squeeze(mid) < want3 * .05, 'pushed from one side only is no squeeze: ' + q.squeeze(mid).toFixed(0));
  q.free();
}
console.log('physics ok');

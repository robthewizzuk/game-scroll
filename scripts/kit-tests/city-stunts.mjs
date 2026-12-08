// Kit test part "city-stunts": node scripts/kit-test.mjs city-stunts   (every part: npm run kit-test)
// gs.city Hijack and Ram against a traffic of plain cars (the city's own Traffic is tested in city.mjs): a car alongside is
// ready only when it keeps pace, the leap lands on its roof and follows it, holding on keeps the grip, the car is taken;
// letting go throws you off; a shove sideways knocks the car beside off its line, and nothing out of reach.
import assert from 'node:assert/strict';
const { Hijack, Ram } = await import('../../src/kit/city-stunts.js');

const fakeCity = cars => {
  const taken = [], crashed = [];
  return { taken, crashed, cars: {
    list: cars, near: (p, r) => cars.filter(c => Math.hypot(c.x - p.x, c.z - p.z) <= r), has: c => cars.includes(c),
    take: (c, o) => { cars.splice(cars.indexOf(c), 1); taken.push([c, o]); return { vehicle: true, from: c }; },
    crash: (c, push, o) => { crashed.push({ c, push, o }); c.mode = 'loose'; c.vx = push.x; c.vz = push.z; },
  } };
};
// everyone drives north (+z, heading 0) at v; the car alongside is in the lane 3.4 m to the side
const drive = (dt, list) => { for (const c of list) if (c.mode === 'lane') { c.x += Math.sin(c.heading) * c.v * dt; c.z += Math.cos(c.heading) * c.v * dt; } };

{
  const other = { x: 3.4, z: 0, heading: 0, v: 12, wid: 1.9, len: 4.4, mode: 'lane', lat: 0, edge: { lanes: 2 } }, slow = { x: -3.4, z: 1, heading: 0, v: 4, wid: 1.9, len: 4.4, mode: 'lane' };
  const city = fakeCity([other, slow]), hj = new Hijack(city), me = { x: 0, z: 0, heading: 0, speed: 12, wid: 1.9, len: 4.4 }, ev = [];
  const step = (n, f) => { for (let i = 0; i < n; i++) { f?.(i); hj.update(1 / 60, me); ev.push(...hj.events); drive(1 / 60, [other, slow]); me.z += me.speed / 60; } };
  step(5); assert.ok(!hj.ready && hj.target === other, 'the car alongside is seen at once, ready only once it keeps pace a moment');
  step(15); assert.ok(hj.ready && hj.side === 1, 'ready, on the right (the slow one on the left falls behind and is not a target)');
  assert.ok(hj.jump(me) && hj.busy && hj.state === 'leap', 'the leap');
  let top = 0; step(40, () => { top = Math.max(top, hj.pos.y); }); assert.ok(hj.state === 'roof' && top > 1.9, 'over the gap and onto its roof (' + top.toFixed(2) + ' m up)');
  const L = Math.hypot(hj.pos.x - other.x, hj.pos.z - other.z); assert.ok(L < 1, 'on its roof, moving with it (' + L.toFixed(2) + ' m from its middle)');
  step(140, i => { if (i % 15 === 0) hj.hold(); });
  assert.ok(city.taken.length === 1 && city.taken[0][0] === other && city.taken[0][1].driver === true && ev.some(e => e.kind === 'hijacked' && e.vehicle?.from === other), 'held on, swung in: the car is taken, its driver still in it for the game to pull out');
  assert.equal(hj.state, 'drive');
}
{
  // let go on the roof: thrown off, with the car's speed
  const other = { x: 3.4, z: 0, heading: 0, v: 12, wid: 1.9, len: 4.4, mode: 'lane', lat: 0, edge: { lanes: 2 } }, city = fakeCity([other]), hj = new Hijack(city), me = { x: 0, z: 0, heading: 0, speed: 12 }, ev = [];
  for (let i = 0; i < 300; i++) { if (hj.ready && !hj.busy && !ev.length) hj.jump(me); hj.update(1 / 60, me); ev.push(...hj.events); drive(1 / 60, [other]); me.z += 12 / 60; }
  const f = ev.find(e => e.kind === 'fell'); assert.ok(f && f.why === 'thrown' && f.vel.z > 5 && !city.taken.length, 'not holding on: thrown off at speed (' + f?.vel.z.toFixed(1) + ' m/s), the car not taken');
  // a car going the other way, or too far across, is never a target
  const away = { x: 3.4, z: 0, heading: Math.PI, v: 12, mode: 'lane' }, wide = { x: 7.5, z: 0, heading: 0, v: 12, mode: 'lane' }, h2 = new Hijack(fakeCity([away, wide]));
  for (let i = 0; i < 30; i++) h2.update(1 / 60, { x: 0, z: 0, heading: 0, speed: 12 }); assert.ok(!h2.target && !h2.ready, 'not one coming the other way, nor one two lanes over');
}
{
  // ram: the car beside is knocked off its line, the way of the shove; one out of reach is not
  const beside = { x: -2.3, z: .5, heading: 0, v: 12, wid: 1.9, len: 4.4, mode: 'lane' }, far = { x: 6, z: 0, heading: 0, v: 12, wid: 1.9, len: 4.4, mode: 'lane' };
  const city = fakeCity([beside, far]), ram = new Ram(city), me = { x: 0, z: 0, heading: 0, speed: 12, wid: 1.9, len: 4.4 }, ev = []; let moved = 0;
  assert.ok(ram.hit(-1) && !ram.hit(-1), 'a shove, and no second at once');
  for (let i = 0; i < 30; i++) { ram.update(1 / 60, me); ev.push(...ram.events); moved += ram.shift.x / 60; }
  assert.ok(city.crashed.length === 1 && city.crashed[0].c === beside && city.crashed[0].push.x < -5, 'the car on the left is knocked off its line, to the left: ' + city.crashed[0]?.push.x.toFixed(1));
  assert.ok(moved < -.1 && ev[0]?.kind === 'rammed', 'my car moved across into it (' + moved.toFixed(2) + ' m), and it says so');
  assert.ok(!ram.hit(-1), 'cooling down after');
  for (let i = 0; i < 60; i++) ram.update(1 / 60, me);
  ram.hit(1); for (let i = 0; i < 30; i++) ram.update(1 / 60, me); assert.equal(city.crashed.length, 1, 'nothing to the right in reach: no crash');
  // a shunt from behind
  const ahead = { x: .2, z: 4.9, heading: 0, v: 8, wid: 1.9, len: 4.4, mode: 'lane' }, c2 = fakeCity([ahead]), r2 = new Ram(c2);
  r2.hit(0); for (let i = 0; i < 30; i++) r2.update(1 / 60, me); assert.ok(c2.crashed.length === 1 && c2.crashed[0].push.z > 5, 'a shunt sends the car ahead on, forward');
}
console.log('gs.city stunts: a hijack from car to car (ready, leap, roof, in; or thrown off), a ram off the road ok');

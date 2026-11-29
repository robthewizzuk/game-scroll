// Kit test part "climb": node scripts/kit-test.mjs climb   (every part: npm run kit-test)
import assert from 'node:assert/strict';

{
  const { Ledges, Climber, Rope } = await import('../../src/kit/climb.js');
  const L = new Ledges().add({ x: 0, y: 3, z: 0 }, { x: 4, y: 3, z: 0 }, { x: 0, z: 1 });
  const cl = new Climber(L); assert.ok(cl.grab({ x: 1, y: 1.4, z: .3 }, -1), 'grabs a ledge in reach');
  assert.equal(cl.state, 'hang'); const x0 = cl.pos.x; for (let i = 0; i < 30; i++) cl.update(1 / 60, { x: 1 }); assert.ok(cl.pos.x < x0, 'shimmies right (facing the wall along -z, right is -x)');
  for (let i = 0; i < 60; i++) cl.update(1 / 60, { y: 1 }); assert.ok(cl.state === 'free' && cl.pos.y >= 2.9, 'climbs up onto the top: ' + cl.state + ' ' + cl.pos.y);
  const rope = new Rope({ x: 0, y: 6, z: 0 }, 4); rope.catch({ x: 0, y: 2, z: 0 }, { x: 4, y: 0, z: 0 }); for (let i = 0; i < 20; i++) rope.update(1 / 60, 1);
  const hd = rope.hands; assert.ok(Math.abs(Math.hypot(hd.x, hd.y - 6, hd.z) - rope.length) < .01 && Math.abs(hd.x) > .1, 'rope swings and keeps its length');
  console.log('climb: grab, shimmy, climb up, rope swing ok');
}

// free running: a bin vaulted, a car's bonnet slid across, a car run along climbed and dropped off, a wall climbed over,
// a wall too high steered round, a barrier slid under, nothing taken with free off; a foot chase that picks the open way
{
  const { Runner, Flee } = await import('../../src/kit/climb.js');
  const runAt = (thing, { speed = 6.5, free = true, secs = 2 } = {}) => {
    const r = new Runner({ things: [thing] }), me = { x: 0, z: 0, yaw: 0, speed }, seen = [], aheads = new Set(); let top = 0, steer = 0;
    for (let i = 0; i < secs * 60; i++) {
      r.update(1 / 60, me, free); seen.push(...r.events); if (r.steer) steer = r.steer; if (r.ahead) aheads.add(r.ahead.kind);
      if (r.busy) { me.x = r.pos.x; me.z = r.pos.z; top = Math.max(top, r.pos.y); } else if (!(r.ahead?.kind === 'blocked' && r.ahead.d < .3)) me.z += speed / 60;
    }
    return { r, me, seen, top, steer, aheads };
  };
  const bin = { x: 0, z: 3, w: .6, d: .6, h: 1.05, kind: 'bin' };
  { const o = runAt(bin); assert.ok(o.seen.includes('vault') && o.seen.includes('over') && o.top > 1.05 && o.top < 1.4 && o.me.z > 8 && o.r.pos.y === 0, 'a bin vaulted: up to ' + o.top.toFixed(2) + ' m, down past it, on: ' + o.seen); }
  { const o = runAt({ x: 0, z: 3, w: 4.4, d: 1.8, h: 1.45, kind: 'car' }); assert.ok(o.seen.includes('hoodSlide') && o.top >= 1.15 && o.top < 1.5, 'a car across the way: slid over its bonnet, ' + o.top.toFixed(2) + ' m up'); }
  { const o = runAt({ x: 0, z: 4, w: 1.8, d: 4.4, h: 1.45, kind: 'car' }, { secs: 3 }); assert.ok(o.seen.includes('climbUp') && o.seen.includes('drop') && o.seen.includes('landed') && o.r.pos.y === 0 && o.me.z > 8, 'a car run along: up onto it, along its roof and off: ' + o.seen); }
  { const o = runAt({ x: 0, z: 3, w: 6, d: .3, h: 2.1, kind: 'wall' }); assert.ok(o.seen.includes('mantle') && o.top > 2.1 && o.me.z > 4, 'a wall at head height: up and over it'); }
  { const o = runAt({ x: .8, z: 3, w: 6, d: 2, h: 5, kind: 'building' }); assert.ok(!o.r.taken && o.steer === -1 && o.me.z < 2.5, 'a wall too high: not taken, steered round the nearer way (' + o.steer + ')'); }
  { const o = runAt({ x: 0, z: 3, w: 3, d: .3, h: 1.1, y0: .95, kind: 'barrier' }); assert.ok(o.seen.includes('slideUnder') && o.top < .01 && o.me.z > 4, 'a barrier up off the ground: slid under'); }
  { const o = runAt(bin, { free: false }); assert.ok(!o.r.taken && o.aheads.has('vault'), 'free off: nothing taken, but it says what is ahead'); }
  { const r = new Runner({ things: [bin] }); assert.ok(r.go({ x: 0, z: 2, yaw: 0, speed: 0 }) && r.busy && r.state === 'vault', 'go(): the move on a press, even from a stand'); }
  // the chase: a street running north between two long walls, a bin and a bench in it; the one running keeps to the street
  const walls = [{ x: -4, z: 30, w: 1, d: 80, h: 8, kind: 'building' }, { x: 4, z: 30, w: 1, d: 80, h: 8, kind: 'building' }, { x: 0, z: 10, w: .6, d: .6, h: 1, kind: 'bin' }, { x: -1.5, z: 20, w: 1.8, d: .55, h: .95, kind: 'bench' }];
  const R = (s => () => (s = (s * 16807) % 2147483647) / 2147483647)(3), F = new Flee({ things: walls, rng: R }), legs = new Runner({ things: walls });
  const me = { x: 0, z: 2, yaw: 0, speed: 0 }, ch = { x: 0, z: -3 }; let worst = 0, tired = false, vaulted = 0;
  for (let i = 0; i < 60 * 6; i++) {
    const o = F.think(1 / 60, me, ch); me.yaw = o.yaw; me.speed = o.speed; legs.update(1 / 60, me, o.free); if (legs.events.includes('vault') || legs.events.includes('hoodSlide')) vaulted++;
    if (legs.busy) { me.x = legs.pos.x; me.z = legs.pos.z; } else { me.x += Math.sin(me.yaw) * me.speed / 60; me.z += Math.cos(me.yaw) * me.speed / 60; }
    worst = Math.max(worst, Math.abs(me.x)); if (F.state === 'tired') tired = true;
    const dx = me.x - ch.x, dz = me.z - ch.z, d = Math.hypot(dx, dz); ch.x += dx / d * 7 / 60; ch.z += dz / d * 7 / 60;
  }
  assert.ok(worst < 3.4 && me.z > 30, 'it runs up the street and keeps off the walls (at most ' + worst.toFixed(2) + ' m out, ' + me.z.toFixed(1) + ' m along)');
  assert.ok(tired && vaulted >= 1, 'it tires as it sprints (' + tired + ') and goes over what is in its way (' + vaulted + ')');
  const near = new Flee({ things: [] }); near.think(1 / 60, { x: 0, z: 0 }, { x: 0, z: -1 }); assert.equal(near.state, 'caught', 'caught within reach');
  const far = new Flee({ things: [], gone: .5 }); for (let i = 0; i < 40; i++) far.think(1 / 60, { x: 0, z: 0 }, { x: 0, z: -60 }); assert.equal(far.state, 'lost', 'lost when far off long enough');
  console.log('climb: free running (vault, bonnet slide, up and off, over a wall, round, under) and a foot chase ok (' + me.z.toFixed(0) + ' m up the street, ' + vaulted + ' things gone over)');
}

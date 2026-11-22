// Kit test part "tactics": node scripts/kit-test.mjs tactics   (every part: npm run kit-test)
import assert from 'node:assert/strict';

{
  const { CoverMap, Squad } = await import('../../src/kit/tactics.js');
  const lv = ['..........', '..........', '....##....', '..........', '..........'];
  const cm = new CoverMap(10, 5, (c, r) => lv[r]?.[c] === '#');
  assert.ok(cm.spots.length > 0, 'cover spots found beside walls');
  const s = cm.find({ x: 5, y: 4.5 }, { x: 5, y: 0 }); assert.ok(s && cm.protects(s, { x: 5, y: 0 }), 'finds cover that blocks the threat');
  const men = [{ x: 2, y: 4 }, { x: 8, y: 4 }, { x: 5, y: 4.6 }]; const sq = new Squad(men, { cover: cm, think: .1 }); let calls = 0; sq.on('call', () => calls++);
  for (let i = 0; i < 30; i++) sq.update(1 / 30, { x: 5, y: .5 }); assert.ok(men.every(m => m.order), 'every squad member gets an order'); assert.ok(calls >= 1, 'squad calls out contact');
  console.log('tactics: cover spots, cover that protects, squad orders + callouts ok');
}

{
  // 3D cover found from a physics world: a high wall and a low wall; the hero snaps, slides, runs to the next and peeks; a squad in 3D
  const { World3D, loadPhysics3D } = await import('../../src/kit/physics3d.js'); await loadPhysics3D();
  const { Cover3D, TakeCover, Squad } = await import('../../src/kit/tactics.js');
  const w = new World3D(); w.floor(0);
  const wall = (x, y, z, sx, sy, sz) => w.box(null, sx, sy, sz, { fixed: true, at: { x, y, z } });
  wall(0, 1.25, 0, 6, 2.5, .4); wall(8, .5, 0, 3, 1, .4); w.step(1 / 60);
  const c = new Cover3D({ world: w }); c.around({ x: 3, y: 0, z: 0 }, 10);
  const front = c.spots.filter(s => s.nz > .9 && Math.abs(s.z - .6) < .1);
  assert.ok(front.some(s => !s.low && s.x > -3 && s.x < 3) && front.some(s => s.low && s.x > 6.5), 'high and low cover found along both walls: ' + front.length);
  assert.ok(front.filter(s => s.low).every(s => Math.abs(s.top - 1) < .15), 'a low wall knows its top');
  assert.ok(front.some(s => s.left != null && Math.abs(s.x + s.left - 3) < .35), 'the end of the high wall is found');
  const threat = { x: 0, y: 0, z: -10 }, f = c.find({ x: 1, y: 0, z: 3 }, threat);
  assert.ok(f && f.nz > .9 && c.protects(f, threat) && !c.protects(f, { x: 0, y: 0, z: 10 }), 'finds cover between it and the threat');
  const pk = c.peek(f, threat); assert.ok(pk.side !== 0 && Math.abs(pk.x) > 2.9, 'peeks out round the end: ' + JSON.stringify(pk));
  const hide = new TakeCover(c); assert.ok(hide.take({ x: 1, y: 0, z: 1.3 }, Math.PI) && hide.busy, 'takes cover in reach');
  let feet = { x: 1, y: 0, z: 1.3 }, states = new Set();
  for (let i = 0; i < 300; i++) { hide.update(1 / 60, { move: { x: 1, z: 0 } }, feet); states.add(hide.state); feet = { x: feet.x + hide.walk.x / 60, y: 0, z: feet.z + hide.walk.z / 60 }; }
  assert.ok(states.has('in') && states.has('dash') && feet.x > 6.5 && hide.spot.low, 'slides along, runs to the next cover at the end: ' + feet.x.toFixed(2) + ' ' + [...states]);
  for (let i = 0; i < 30; i++) { hide.update(1 / 60, { aim: true, threat }, feet); feet = { x: feet.x + hide.walk.x / 60, y: 0, z: feet.z + hide.walk.z / 60 }; }
  assert.ok(hide.state === 'peek' && hide.upper === 'aim' && hide.muzzle.y > 1.1 && hide.exposed > .5, 'pops up over low cover to aim');
  for (let i = 0; i < 20; i++) hide.update(1 / 60, { blind: true, threat }, feet); assert.ok(hide.state === 'blind' && hide.upper === 'blindOver' && hide.spread > 0, 'fires blind over the top');
  for (let i = 0; i < 40; i++) hide.update(1 / 60, { move: { x: 0, z: 1 } }, feet); assert.ok(!hide.busy, 'pulling away from the wall leaves it');
  wall(0, .5, -8, 4, 1, .4); wall(6, 1.25, -8, 2, 2.5, .4); w.step(1 / 60); c.clear(); c.around({ x: 0, y: 0, z: -6 }, 14);
  const men = [{ x: -2, y: 0, z: -12 }, { x: 2, y: 0, z: -13 }, { x: 5, y: 0, z: -12 }], sq = new Squad(men, { cover: c, think: .1 });
  for (let i = 0; i < 60; i++) sq.update(1 / 30, { x: 12, y: 0, z: 2 });
  assert.ok(men.some(m => m.order.spot && m.order.to.z != null), 'a squad hands out 3D cover: ' + men.map(m => m.order.role));
  console.log('tactics 3D: cover from a world, snap, slide, dash, peek, blind fire, squads ok');
}

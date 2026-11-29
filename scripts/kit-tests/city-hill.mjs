// Kit test part "city-hill": node scripts/kit-test.mjs city-hill   (every part: npm run kit-test)
import assert from 'node:assert/strict';

// A dense harbour hillside in gs.city (Rob's plan to take the engine past Sleeping Dogs, step 12): streets that climb in steps
// from the water, tall narrow towers on their own ground, alleys between them, a night market's stalls, roofs you can cross,
// and a plan laid out by hand; a flat city stays flat
{
  const t0 = performance.now();
  const { layout, groundAt, Quads, buildBuilding, KERB } = await import('../../src/kit/city.js');
  const { gutterGeometry } = await import('../../src/kit/city-wet.js');
  const p = layout({ seed: 3, blocks: [4, 5], style: 'hillside' }), H = p.hill;
  assert.ok(H && H.rise > 0 && H.zs.length === p.zs.length, 'a hillside plan says how its ground climbs');
  // the cross streets are level across their width; between two, the ground climbs steadily away from the water (south)
  for (let j = 0; j < H.zs.length; j++) {
    const z = H.zs[j], w = H.wz[j] / 2 - .01;
    assert.equal(groundAt(p, 0, z - w), groundAt(p, 50, z + w), 'a cross street is level');
  }
  const low = groundAt(p, 0, p.bounds.z1), high = groundAt(p, 0, p.bounds.z0);
  assert.ok(low === 0 && high >= H.rise * (H.zs.length - 2), `the ground climbs from the water (${low} by the sea, ${high.toFixed(1)} at the top)`);
  let last = -Infinity; for (let z = p.bounds.z1; z >= p.bounds.z0; z -= .5) { const y = groundAt(p, 0, z); assert.ok(y >= last - 1e-9, 'never down as you climb'); last = y; }
  // every building stands on its own ground: its ground floor at the street in front, its walls down to the lowest corner
  const bufs = new Map(), Q = k => bufs.get(k) || (bufs.set(k, new Quads()), bufs.get(k));
  let narrow = 0, stalls = 0, stallLights = 0, stallCovers = 0;
  for (const b of p.buildings) {
    const corners = [groundAt(p, b.x0, b.z0), groundAt(p, b.x0, b.z1)];
    assert.ok(Math.abs(b.gy - groundAt(p, (b.x0 + b.x1) / 2, b.face === 0 ? b.z0 : b.face === 2 ? b.z1 : (b.z0 + b.z1) / 2)) < 1e-6 || b.gy >= Math.min(...corners) - 1e-6, 'its ground at its front');
    assert.ok(b.parts[0].y0 <= Math.min(...corners) + KERB + 1e-6, 'its walls reach down to the low side of the slope');
    assert.ok(b.h > b.gy + KERB + 3, 'its roof above its own ground');
    if (Math.min(b.x1 - b.x0, b.z1 - b.z0) <= 12.5) narrow++;
    buildBuilding(b, Q, Q, { rooms: false, dress: true });
    if (b.stalls?.length) { stalls += b.stalls.length; stallLights += b.lit.filter(l => l.kind === 'bulbs').length; stallCovers += b.covers.filter(c => c.stall).length; }
  }
  assert.ok(narrow > p.buildings.length * .4, `tall narrow towers (${narrow} of ${p.buildings.length} under 12.5 m across)`);
  assert.ok(p.alleys?.length > 0, 'alleys between the towers');
  for (const a of p.alleys) assert.ok(!p.buildings.some(b => Math.min(b.x1, a.x1) - Math.max(b.x0, a.x0) > .05 && Math.min(b.z1, a.z1) - Math.max(b.z0, a.z0) > .05), 'an alley is clear of buildings');
  // the night market: stalls along a level cross street, each under a striped awning (that keeps the rain off) with its bulbs lit
  assert.ok(p.markets?.length > 0 && stalls > 4 && stallCovers === stalls && stallLights === stalls, `a night market (${stalls} stalls, ${stallCovers} awnings, ${stallLights} strings of bulbs)`);
  assert.equal(p.stalls, stalls, 'the plan counts its stalls');
  for (const b of p.buildings) for (const s of b.stalls || []) assert.ok(Math.abs(s.y - groundAt(p, (s.x0 + s.x1) / 2, (s.z0 + s.z1) / 2) - KERB) < .2, 'a stall stands on the pavement');
  // roofs you can cross: neighbours in a block close enough to jump, near the same height, the way across on both roofs
  assert.ok(p.roofHops?.length > 4, `roof hops (${p.roofHops.length})`);
  const byId = new Map(p.buildings.map(b => [b.id, b]));
  for (const r of p.roofHops) {
    const A = byId.get(r.a), B = byId.get(r.b), on = (b, q) => q.x >= b.x0 - .01 && q.x <= b.x1 + .01 && q.z >= b.z0 - .01 && q.z <= b.z1 + .01;
    assert.ok(A && B && r.gap <= 3.2 && Math.abs(r.rise) <= 4 && Math.abs(r.rise - (B.h - A.h)) < 1e-9, 'a hop a short jump, up or down a little');
    assert.ok(on(A, r.from) && on(B, r.to) && r.from.y > A.h && r.to.y > B.h, 'from one roof to the other');
  }
  // the gutters, the people's spots, the lamps and the trees all on the slope
  const g = gutterGeometry(p).attributes.position.array;
  for (let i = 0; i < g.length; i += 3) assert.ok(Math.abs(g[i + 1] - groundAt(p, g[i], g[i + 2]) - .014) < 1e-4, 'gutter water on the road');
  for (const l of p.lamps) assert.equal(l.y, groundAt(p, l.x, l.z), 'a lamp at the ground');
  for (const t of p.trees) assert.equal(t.y, groundAt(p, t.x, t.z) + KERB, 'a tree on the pavement');
  // a plan laid out by hand: the blocks, streets, kinds and heights it gives
  const hand = layout({ seed: 5, style: 'hillside', hand: { x: [40, 30, 40], z: [36, 36], streets: { x: [12, 9, 9, 12], z: [12, 9, 12] }, kinds: ['bpb', 'zbb'], floors: [[20, 0, 8]] } });
  assert.deepEqual([hand.nx, hand.nz], [3, 2], 'the hand plan\'s blocks');
  const blk = (i, j) => hand.blocks.find(b => b.i === i && b.j === j);
  assert.ok(Math.abs(blk(0, 0).x1 - blk(0, 0).x0 - 40) < 1e-6 && Math.abs(blk(1, 0).x1 - blk(1, 0).x0 - 30) < 1e-6, 'its block widths');
  assert.deepEqual([blk(1, 0).kind, blk(0, 1).kind, blk(2, 1).kind], ['park', 'plaza', 'build'], 'its kinds');
  // a flat city is as it was: no hill, ground 0 everywhere, none of the hillside's extras
  for (const style of ['downtown', 'beach', 'oldtown']) {
    const f = layout({ seed: 3, blocks: [4, 4], style });
    assert.ok(!f.hill && groundAt(f, 10, 10) === 0 && !f.alleys && !f.roofHops && f.buildings.every(b => !b.gy), `${style} stays flat`);
  }
  console.log(`city hillside: ground ${low}..${high.toFixed(1)} m, ${p.buildings.length} buildings (${narrow} narrow), ${p.alleys.length} alleys, ${stalls} market stalls, ${p.roofHops.length} roof hops, a hand plan, flat cities flat ok (${(performance.now() - t0).toFixed(0)} ms)`);
}

// Kit test part "city-wet": node scripts/kit-test.mjs city-wet   (every part: npm run kit-test)
import assert from 'node:assert/strict';

// A wet night in gs.city (Rob's plan to take the engine past Sleeping Dogs, step 11): every neon tube and shop sign a light,
// dry pavement under the awnings and the road under a bridge, water in the gutters, rain splashing off people
{
  const t0 = performance.now();
  const { layout, Quads, buildBuilding, City } = await import('../../src/kit/city.js');
  const { gutterGeometry, oilGeometry } = await import('../../src/kit/city-wet.js');
  const { Metro } = await import('../../src/kit/city-metro.js');
  const p = layout({ seed: 7, blocks: [4, 4], style: 'downtown' }), sea = layout({ seed: 7, blocks: [4, 4], style: 'beach' });
  // the buildings' lights and awnings, made as each is built
  const bufs = new Map(), Q = k => bufs.get(k) || (bufs.set(k, new Quads()), bufs.get(k));
  let tubes = 0, signs = 0, awnings = 0, neonB = 0, shopB = 0;
  for (const b of [...p.buildings, ...sea.buildings]) {
    if (b.neon) neonB++; if (b.shops) shopB++;
    buildBuilding(b, Q, Q, { rooms: false, dress: true });
    assert.ok(Array.isArray(b.lit) && Array.isArray(b.covers), 'every building says what it lights and what it covers');
    for (const l of b.lit) {
      if (l.kind === 'neon') { tubes++; assert.ok(Array.isArray(l.tube) && Math.hypot(l.tube[0] - l.x, l.tube[2] - l.z) > 1 && l.tube[1] === l.y && /^#/.test(l.col), 'a neon tube light along its tube, its colour'); }
      else { signs++; const n = l.rect.normal, mx = (b.x0 + b.x1) / 2, mz = (b.z0 + b.z1) / 2; assert.ok(l.kind === 'sign' && l.rect.w > .5 && l.rect.h > .1 && (l.x - mx) * n[0] + (l.z - mz) * n[2] > 0, 'a sign lights from its face, outwards'); }
    }
    for (const c of b.covers) { awnings++; assert.ok(c.awning && c.y1 > c.y0 && c.x1 > c.x0 && c.z1 > c.z0, 'an awning a box');
      assert.ok(c.x0 < b.x0 - .5 || c.x1 > b.x1 + .5 || c.z0 < b.z0 - .5 || c.z1 > b.z1 + .5, 'an awning stands out over the pavement'); }
  }
  assert.ok(neonB > 0 && tubes === sea.buildings.filter(b => b.neon).reduce((n, b) => n + (b.shops ? 8 : 4), 0), `four tube lights a neon ring (${tubes} for ${neonB} buildings)`);
  assert.ok(shopB > 0 && signs >= shopB && awnings > 0, `signs (${signs}) and awnings (${awnings}) over ${shopB} shop fronts`);
  // City.ray (and so the weather's cover) stops at an awning: straight down onto the pavement under one, it meets the awning
  const b = p.buildings.find(b => b.covers.length), c = b.covers[0], x = (c.x0 + c.x1) / 2, z = (c.z0 + c.z1) / 2;
  const fake = { cell: 20, near: () => [b] }, hit = City.prototype.ray.call(fake, { x, y: c.y1 + 30, z }, { x: 0, y: -1, z: 0 });
  assert.ok(hit && Math.abs(hit.point.y - c.y1) < .01 && hit.building === b, 'the rain stops on the awning');
  // and between a big city's districts, at a bridge's deck over the land
  const metro = { cities: [], districtAt: () => null, ways: { near: () => ({ d: 1, road: { width: 9 }, y: 12 }), landAt: () => 0 } };
  const deck = Metro.prototype.ray.call(metro, { x: 0, y: 40, z: 0 }, { x: 0, y: -1, z: 0 });
  assert.ok(deck && Math.abs(deck.dist - 28) < 1e-6 && deck.point.y === 12, 'the rain stops on a bridge');
  assert.equal(Metro.prototype.ray.call({ ...metro, ways: { ...metro.ways, landAt: () => 11 } }, { x: 0, y: 40, z: 0 }, { x: 0, y: -1, z: 0 }), null, 'not on a road on the land');
  // the gutters: a strip each side of every road, facing up, along the kerb inside the road
  const GUTTER_TOP = .014, g = gutterGeometry(p), P = g.attributes.position.array, N = g.attributes.normal.array, tris = P.length / 9;
  const roads = p.edges.filter(e => e.dx >= 0 && e.dz >= 0).length;
  assert.ok(tris >= roads * 2 * 2 * .8, `two strips a road (${tris} triangles for ${roads} roads)`);
  for (let i = 0; i < P.length; i += 9) {
    const ax = P[i + 3] - P[i], az = P[i + 5] - P[i + 2], bx = P[i + 6] - P[i], bz = P[i + 8] - P[i + 2];
    assert.ok(az * bx - ax * bz >= -1e-9, 'gutter triangles face up'); assert.ok(P[i + 1] > 0 && P[i + 1] < .05 && N[i / 3 * 3 + 1] === 1, 'on the road, normals up');
    assert.ok(!p.buildings.some(b => P[i] > b.x0 && P[i] < b.x1 && P[i + 2] > b.z0 && P[i + 2] < b.z1), 'not in a building');
  }
  // oil on the road where cars wait (a thin film's colours: three's iridescence), in the lanes before each junction
  const og = oilGeometry(p), OP = og.attributes.position.array, ON = og.attributes.normal.array, oils = OP.length / 18;
  assert.ok(og.attributes.uv && og.attributes.uv1 && oils >= roads * 2 && oils <= roads * 2 * 2 * 2 * 2, `oil patches before the junctions (${oils} for ${roads} roads)`);
  const inRoad = (x, z) => p.edges.some(e => { const A = p.nodes[e.a], B = p.nodes[e.b], h = e.width / 2; return e.axis === 'x' ? Math.abs(z - A.z) < h && x > Math.min(A.x, B.x) && x < Math.max(A.x, B.x) : Math.abs(x - A.x) < h && z > Math.min(A.z, B.z) && z < Math.max(A.z, B.z); });
  for (let i = 0; i < OP.length; i += 9) {
    const ax = OP[i + 3] - OP[i], az = OP[i + 5] - OP[i + 2], bx = OP[i + 6] - OP[i], bz = OP[i + 8] - OP[i + 2];
    assert.ok(az * bx - ax * bz >= -1e-9 && ON[i / 3 * 3 + 1] === 1 && OP[i + 1] > GUTTER_TOP && OP[i + 1] < .05, 'oil lies on the road, facing up, just over the gutters');
    assert.ok(inRoad(OP[i], OP[i + 2]), 'oil only on the road');
  }
  console.log(`city wet night: ${tubes} neon tube lights, ${signs} sign lights, ${awnings} awnings that keep the rain off, a bridge's deck, ${tris} gutter triangles, ${oils} oil patches ok (${(performance.now() - t0).toFixed(0)} ms)`);
}

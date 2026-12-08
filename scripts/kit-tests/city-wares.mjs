// Kit test part "city-wares": node scripts/kit-test.mjs city-wares   (every part: npm run kit-test)
import assert from 'node:assert/strict';

// A city the generator fills (Rob's plan to take the engine past Sleeping Dogs, step 17): what each district sells and its
// shops' names, where its wares go, and a made thing baked into coloured points (src/kit/city-wares.js)
{
  const { TRADES, STYLE_TRADES, districtWares, waresSpots, bake, WARE_TRAY, STAND_H } = await import('../../src/kit/city-wares.js');
  const { generate } = await import('../../src/kit/models/generate.js');
  await generate.load();
  // every thing a trade sells is one the generator makes by its name, sure of it
  for (const [k, t] of Object.entries(TRADES)) for (const w of t.words) { const u = generate.understood(w); assert.ok(u.sure && u.thing && !u.unknown?.length, `${k}: "${w}" is made by name (read as ${u.thing})`); }
  for (const [s, w] of Object.entries(STYLE_TRADES)) for (const k of Object.keys(w)) assert.ok(TRADES[k], `${s}'s trade ${k} is a trade`);
  // a district: six trades of its style, three things each, sixteen shops each with a name of its own; the same seed the same
  const a = districtWares(23, 'hillside'), b = districtWares(24, 'hillside'), again = districtWares(23, 'hillside');
  assert.equal(a.trades.length, 6); for (const t of a.trades) { assert.ok(STYLE_TRADES.hillside[t.key], `${t.key} is a hillside trade`); assert.equal(new Set(t.words).size, 3); }
  assert.equal(a.names.length, 16); assert.equal(new Set(a.names).size, 16, 'sixteen names, none twice');
  assert.deepEqual(again, a, 'the same seed and style give the same wares');
  assert.ok(!a.names.some(n => b.names.includes(n)), 'two districts share no shop name');
  for (const s of a.shops) assert.ok(a.trades.some(t => t.key === s.trade), 'each shop sells one of its district\'s trades');
  const d = districtWares(5, 'downtown'); assert.ok(d.trades.every(t => STYLE_TRADES.downtown[t.key]), 'downtown sells downtown\'s trades');
  // where they go: four trays on every stall, at the tray's top over the stall's ground; stands only for trades that set one out
  const { layout } = await import('../../src/kit/city.js');
  const P = layout({ seed: 23, blocks: 4, style: 'hillside' }), stalls = P.buildings.flatMap(q => q.stalls || []);
  assert.ok(stalls.length > 4, 'a hillside has a night market');
  const shops = [{ w: { ax: 0, az: 0, dx: 1, dz: 0, nx: 0, nz: 1 }, c: 3, k: 0, y: .5 }, { w: { ax: 0, az: 0, dx: 1, dz: 0, nx: 0, nz: 1 }, c: 8, k: 1, y: .5 }];
  const sp = waresSpots(P, a, shops, 23), onStalls = sp.spots.filter(s => s.w === .38);
  assert.equal(onStalls.length, stalls.length * 4, 'four trays a stall');
  for (const s of onStalls) assert.ok(stalls.some(st => Math.abs(s.y - st.y - WARE_TRAY) < 1e-9 && s.x > st.x0 && s.x < st.x1), 'a tray\'s things on its tray\'s top');
  for (const s of sp.spots) assert.ok(a.trades.some(t => t.words.includes(s.word)), `${s.word} is one of the district's things`);
  for (const st of sp.stands) { assert.ok(TRADES[a.shops[st.k].trade].stand, 'a stand only in front of a shop that sets one out'); assert.ok(Math.abs(st.z - .62) < 1e-9, 'a stand out from its wall'); }
  for (const s of sp.spots.filter(q => q.w !== .38)) assert.ok(Math.abs(s.y - .5 - STAND_H) < 1e-9, 'a stand\'s things on its top');
  // a made thing baked: its meshes as one, coloured by their materials, standing on y = 0 and centred
  const thing = generate('apple', { seed: 1 }), geo = bake(thing);
  assert.ok(geo && geo.attributes.color && geo.attributes.normal && !geo.attributes.uv, 'baked to points, normals and colours');
  geo.computeBoundingBox(); const B = geo.boundingBox;
  assert.ok(Math.abs(B.min.y) < 1e-6 && Math.abs(B.min.x + B.max.x) < 1e-6 && Math.abs(B.min.z + B.max.z) < 1e-6, 'standing on the ground, centred');
  const red = thing.children.find(o => o.isMesh)?.material.color, C = geo.attributes.color;
  assert.ok(red && Math.abs(C.getX(0) - red.r) < .05 && Math.abs(C.getY(0) - red.g) < .05, `its first part coloured as its material (${C.getX(0).toFixed(2)} against ${red?.r.toFixed(2)})`);
  // baked as arrays (what the worker does): the near copy and the simpler ones within their triangles, normals true under a stretch
  const { bakeParts } = await import('../../src/kit/city-wares.js'), { bakeArrays, bakeReady } = await import('../../src/kit/city-wares-bake.js');
  await bakeReady;
  const big = generate('teapot', { seed: 2 }), r = bakeArrays({ parts: bakeParts(big), near: 600, levels: [120, 30] }), tris = L => L.idx.length / 3;
  assert.equal(r.levels.length, 3); assert.ok(tris(r.levels[0]) <= 600 * 1.25 && tris(r.levels[1]) <= 120 * 1.25 && tris(r.levels[2]) <= 30 * 1.25 && tris(r.levels[2]) > 0, `levels ${r.levels.map(tris).join(', ')}`);
  for (const L of r.levels) { assert.ok(L.idx.every(i => i < L.pos.length / 3), 'every corner a point'); assert.equal(L.col.length, L.pos.length); }
  // (a flat square lying on y = 0, stretched along x and stood up by its matrix: its normal must point along -z)
  const sq = { pos: new Float32Array([0, 0, 0, 1, 0, 0, 1, 0, 1, 0, 0, 0, 1, 0, 1, 0, 0, 1]), idx: null, nrm: new Float32Array([0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0]), uv: null, col: null, c: [1, 1, 1], e: [0, 0, 0], tex: null,
    m: [3, 0, 0, 0, 0, 0, -1, 0, 0, 2, 0, 0, 0, 0, 0, 1] };   // (x times 3; y to -z; z to y times 2)
  const n = bakeArrays({ parts: [sq] }).levels[0].nrm; assert.ok(Math.abs(n[0]) < 1e-6 && Math.abs(n[1]) < 1e-6 && Math.abs(n[2] + 1) < 1e-6, `normal (${[...n.slice(0, 3)].map(v => v.toFixed(2))}) along -z`);
}

// the shops' layout is what dressShops draws: a sign a shop, in the same cells of the signs' picture
{
  const { layout, buildBuilding, Quads } = await import('../../src/kit/city.js');
  const { shopLayout } = await import('../../src/kit/city-dress.js');
  const P = layout({ seed: 7, blocks: 4, style: 'downtown' }), b = P.buildings.find(q => q.shops);
  assert.ok(b, 'downtown has shops');
  const det = new Map(), D = k => { if (!det.has(k)) det.set(k, new Quads()); return det.get(k); }, Q = k => D('q:' + k);
  buildBuilding(b, Q, D, { dress: true, rooms: false });
  const L = shopLayout(b), n = L.fronts.reduce((s, f) => s + f.shops.length, 0), signs = det.get('signs');
  assert.ok(n > 0 && signs, 'the building has shops and signs');
  assert.equal(signs.p.length / 12, n, 'a sign for each shop shopLayout gives');
  // (the sign of shop i is cut from cell k: its picture's corner uv)
  const { shopUV } = await import('../../src/kit/city-dress.js'), ks = L.fronts.flatMap(f => f.shops.map(s => s.k));
  ks.forEach((k, i) => { const u = shopUV(k); assert.ok(Math.abs(signs.u.a[i * 8] - u[0]) < 1e-6 || Math.abs(signs.u.a[i * 8 + 2] - u[0]) < 1e-6 || [0, 2, 4, 6].some(j => Math.abs(signs.u.a[i * 8 + j] - u[0]) < 1e-6), `sign ${i} cut from cell ${k}`); });
}

// Kit test part "city-street": node scripts/kit-test.mjs city-street   (every part: npm run kit-test)
import assert from 'node:assert/strict';

// What hangs over a busy street (src/kit/city-street.js, Rob's 11-30 pick: streets packed like Sleeping Dogs'): blade signs, box
// signs, boards and billboards on each building, lit at night; cables and strings of bulbs and lanterns across the streets
{
  const { layout, buildBuilding, Quads, FACADES, KERB } = await import('../../src/kit/city.js');
  const { dressBits } = await import('../../src/kit/city-dress.js');
  const { STREET, streetHangs, signBits, bladeUV, boardUV } = await import('../../src/kit/city-street.js');
  const count = (style, seed = 7, busy = 1) => {
    const P = layout({ seed, blocks: 6, style }), at = (x, z) => P.buildings.find(b => x >= b.x0 && x <= b.x1 && z >= b.z0 && z <= b.z1) || null;
    let quads = 0, lights = 0, floods = 0;
    for (const b of P.buildings) {
      const base = (b.gy || 0) + KERB + (b.shops ? 4.6 : 0); dressBits(b, FACADES[b.facade], base, 16, P.blocks[b.block]); signBits(b, base, FACADES[b.facade], style, busy);
      const det = new Map(), D = k => { if (!det.has(k)) det.set(k, new Quads()); return det.get(k); };
      buildBuilding(b, k => D('q:' + k), D, { dress: true, rooms: false, street: true, style, busy });
      const before = b.lit.length; buildBuilding(b, k => D('x:' + k), () => new Quads(), { dress: true, rooms: false, street: false, style, busy }); lights += before - b.lit.length;
      const s = det.get('streetsigns'); if (s) { quads += s.p.length / 12; for (let i = 0; i < s.u.length; i++) assert.ok(s.u.a[i] >= 0 && s.u.a[i] <= 1, 'a sign cut from inside its picture'); }
      for (const [k, q] of det) assert.ok(!q.c.length || q.c.length === q.p.length, `${style} ${k}: every corner coloured or none`);
      floods += b.bits.filter(x => x.kind === 'flood').length;
    }
    const H = streetHangs(P, seed, { style, buildingAt: at, busy });
    for (const s of H.strings) { assert.ok(s.lights.length >= 1 && P.blocks[s.block], 'a string has lights and a block to light with'); for (const l of s.lights) assert.ok(l.y > 2.5 && l.y < 8, `a light hung over the street (${l.y.toFixed(1)} m)`); }
    for (const c of H.cables) assert.equal(c.length, 7, 'a cable as wires() takes it');
    return { quads, lights, floods, cables: H.cables.length, strings: H.strings.length, again: JSON.stringify(streetHangs(P, seed, { style, buildingAt: at, busy })) === JSON.stringify(H) };
  };
  const hill = count('hillside'), down = count('downtown'), sub = count('suburb'), slow = count('hillside', 7, .4);
  assert.ok(hill.again && down.again, 'the same seed, the same things strung over the street');
  assert.ok(hill.quads > 1000 && hill.lights > 100 && hill.cables > 100 && hill.strings > 50, `a hillside packed (${JSON.stringify(hill)})`);
  assert.ok(down.quads > 300 && down.quads < hill.quads && down.cables < hill.cables, `a downtown has fewer (${JSON.stringify(down)})`);
  assert.ok(hill.floods > 0, 'billboards have their lamps');
  assert.equal(sub.quads + sub.cables + sub.strings, 0, 'a suburb has none');
  assert.ok(slow.quads < hill.quads * .7 && slow.strings < hill.strings * .7, 'fewer on a slow phone');
  for (const k of Object.keys(STREET)) assert.ok(STREET[k].blades >= 0 && STREET[k].strings >= 0, k + ': a style says how much');
  // every cell of the picture inside it, the blades in the top half, the boards in the bottom
  for (let i = 0; i < 16; i++) { const a = bladeUV(i), b = boardUV(i); assert.ok(a[1] >= .5 && a[2] <= 1 && a[0] < a[2]); assert.ok(b[3] <= .5 && b[0] >= 0 && b[1] < b[3]); }
  // the city's own layout is the same with it or without it (its own random numbers)
  const A = layout({ seed: 3, blocks: 4, style: 'hillside' }), B = layout({ seed: 3, blocks: 4, style: 'hillside' });
  for (const b of A.buildings) signBits(b, (b.gy || 0) + KERB, FACADES[b.facade], 'hillside', 1);
  assert.deepEqual(A.buildings.map(b => [b.x0, b.z0, b.h, b.facade]), B.buildings.map(b => [b.x0, b.z0, b.h, b.facade]), 'the plan unchanged');
}

// the facade kit (src/kit/city-facade.js) and the pavements' clutter (src/kit/city-clutter.js)
{
  const { layout, buildBuilding, Quads, FACADES, KERB } = await import('../../src/kit/city.js');
  const { dressBits, shopLayout } = await import('../../src/kit/city-dress.js');
  const { facadeKit, FACADE_KIT } = await import('../../src/kit/city-facade.js');
  const { clutterPlan, CLUTTER, CLUTTER_SHAPES } = await import('../../src/kit/city-clutter.js');
  const kit = style => {
    const P = layout({ seed: 5, blocks: 5, style }); let metal = 0, props = 0;
    for (const b of P.buildings) {
      const base = (b.gy || 0) + KERB + (b.shops ? 4.6 : 0), F = FACADES[b.facade]; dressBits(b, F, base, 16, P.blocks[b.block]);
      const fronts = b.shops ? shopLayout(b).fronts : null, bits = [];
      facadeKit(b, F, null, { base, hole: b.doorway, fronts, style, bits });
      const det = new Map(), D = k => { if (!det.has(k)) det.set(k, new Quads()); return det.get(k); }, again = [];
      facadeKit(b, F, D, { base, hole: b.doorway, fronts, style, bits: again });
      assert.deepEqual(again, bits, 'the same props when the chunk is built as when the city was made');
      for (const [k, q] of det) assert.ok(!q.c.length || q.c.length === q.p.length, `${style} ${k}: every corner coloured or none`);
      metal += det.get('metal')?.p.length || 0; props += bits.length;
    }
    const taken = [...P.trees, ...P.lamps], C1 = clutterPlan(P, 5, { style, taken }), C2 = clutterPlan(P, 5, { style, taken });
    assert.deepEqual(C1, C2, 'the same seed, the same clutter');
    for (const c of C1) { assert.ok(CLUTTER_SHAPES[c.kind], c.kind + ' has a shape'); for (const t of taken) assert.ok(Math.hypot(t.x - c.x, t.z - c.z) > .6, `${c.kind} clear of a tree or lamp`); }
    for (const d of P.spots.door) for (const c of C1) assert.ok(Math.hypot(d.x - c.x, d.z - c.z) > 1.5, 'nothing in front of a door');
    return { metal, props, clutter: C1.length };
  };
  const hill = kit('hillside'), down = kit('downtown'), sub = kit('suburb');
  assert.ok(hill.props > 300 && hill.metal > 1000 && hill.clutter > 300, `a hillside hung all over and its pavements full (${JSON.stringify(hill)})`);
  assert.ok(down.clutter < hill.clutter && down.props < hill.props, `a downtown tidier (${JSON.stringify(down)})`);
  assert.ok(sub.clutter < 40 && sub.metal === 0, `a suburb nearly bare (${JSON.stringify(sub)})`);
  for (const k of Object.keys(FACADE_KIT)) assert.ok(CLUTTER[k], k + ': a style in both tables');
}

// Kit test part "models-generate": node scripts/kit-test.mjs models-generate   (every part: npm run kit-test)
import assert from 'node:assert/strict';
import * as T from 'three';

// Option B bounded material blend graphs (graph.js) + tiling + safety/limit enforcement
{
  const { JS } = await import('../../src/kit/models/ops.js');
  const { GRAPH_LIMITS, validateGraph, graphMeta, hashGraph, compileGraph } = await import('../../src/kit/models/graph.js');
  const { paintRecipe } = await import('../../src/kit/models/recipe-paint.js');
  const gSpec = {
    P: 4,
    heightBlend: [
      { recipe: 'crystal', density: 2 },
      {
        layers: [
          { recipe: 'scales', density: 4 },
          { surface: { col: { ramp: [{ wave: { freq: 2, kind: 'tri' } }, '#1e293b', '#38bdf8'] }, rough: .25, metal: .4, emit: { mulc: ['#38bdf8', { clamp: [{ pattern: { kind: 'grid', freq: 4 } }, 0, 1] }] } }, mask: { cells: { scale: 2, warp: { noise: 3, strength: .2 } } }, height: .2 },
        ],
      },
      { fbm: { scale: 2, octaves: 4, warp: { sin: { mul: ['u', 6.283185] }, strength: .15 } } },
      .12,
    ],
    bias: .05,
  };
  const val = validateGraph(gSpec);
  assert.ok(val.ok && val.meta.emissive && val.meta.metal && val.meta.P === 4 && val.meta.depth <= GRAPH_LIMITS.maxDepth && val.meta.nodes <= GRAPH_LIMITS.maxNodes, 'valid complex blend graph accepted');
  assert.equal(hashGraph(gSpec), hashGraph(structuredClone(gSpec)), 'hashGraph is stable across key order / clones');
  const gf = compileGraph(gSpec, JS, 3);
  for (let i = 0; i < 40; i++) {
    const x = (i * .618) % 4, y = (i * .377) % 4, a = gf({ x, y });
    for (const b of [gf({ x: x + 4, y }), gf({ x, y: y + 4 })]) {
      assert.ok(Math.abs(a.h - b.h) < 1e-6 && Math.abs(a.rough - b.rough) < 1e-6 && Math.abs(a.metal - b.metal) < 1e-6 && a.col.every((v, j) => Math.abs(v - b.col[j]) < 1e-6), 'blend graph tiles seamlessly');
      assert.ok(a.emit && b.emit && a.emit.every((v, j) => Math.abs(v - b.emit[j]) < 1e-6), 'blend graph emit tiles seamlessly');
    }
    for (const v of [a.h, a.rough, a.metal, ...a.col, ...a.emit]) assert.ok(Number.isFinite(v), 'blend graph outputs finite numbers');
  }
  const nonEmit = paintRecipe({ blend: ['brick', 'stone', { stripe: { freq: 2, duty: .5 } }] }, null, 32, 0);
  assert.ok(!nonEmit.e, 'non-emissive blend graph does not allocate emissive layer');
  const gp1 = paintRecipe(gSpec, null, 32, 1), gp2 = paintRecipe(gSpec, null, 32, 1), gp3 = paintRecipe(gSpec, null, 32, 9);
  assert.ok(gp1.e && gp1.e.some((v, i) => i % 4 !== 3 && v > 0) && gp1.col.every((v, i) => v === gp2.col[i]) && gp1.h.some((v, i) => v !== gp3.h[i]), 'blend graph paintRecipe is deterministic by seed and outputs emissive pixels');
  // Limit & security enforcement
  let deep = 'stone'; for (let i = 0; i < 10; i++) deep = { blend: [deep, 'dirt', .5] };
  assert.equal(validateGraph(deep).ok, false, 'rejects graph exceeding maxDepth');
  let wide = Array.from({ length: 70 }, (_, i) => i).reduce((acc, n) => ({ add: [acc, n] }), .1);
  assert.equal(validateGraph({ surface: { h: wide } }).ok, false, 'rejects graph exceeding maxNodes');
  assert.equal(validateGraph({ surface: { h: { fbm: { scale: 2, octaves: 7 } } } }).ok, false, 'rejects fbm exceeding maxOctaves');
  assert.equal(validateGraph({ layers: ['wood', { recipe: 'brick' }, { recipe: 'stone' }, { recipe: 'sand' }, { recipe: 'metal' }] }).ok, false, 'rejects > 4 distinct recipes');
  const cyclic = { P: 4 }; cyclic.blend = [cyclic, 'wood', .5];
  assert.equal(validateGraph(cyclic).ok, false, 'rejects cyclic graph');
  assert.equal(validateGraph({ surface: { h: () => 1 } }).ok, false, 'rejects JS functions');
  assert.equal(validateGraph({ P: 0, recipe: 'wood' }).ok, false, 'rejects out-of-range period P');
  assert.equal(validateGraph({ surface: { h: Number.NaN } }).ok, false, 'rejects NaN');
  assert.equal(graphMeta({ P: 8, recipe: 'runes' }).emissive, true, 'graphMeta inherits recipe emissive');
  console.log('gs.models: Option B blend graphs & safety limits ok');
}

// Option A multi-material sculpt + rigid primitives + extruded 2D silhouettes + mirrored negative scale + cache reuse
{
  const { sculpt } = await import('../../src/kit/models/sculpt.js');
  const { isMultiSculpt, slotOf } = await import('../../src/kit/models/sculpt-arrays.js');
  assert.equal(isMultiSculpt([{ ball: .3 }]), false, 'plain SDF is not multi-sculpt');
  assert.equal(slotOf({ material_slot_id: 'blade' }), 'blade', 'slotOf reads material_slot_id');
  const hybridShapes = [
    { box: [.4, .4, .4], material_slot_id: 0 },
    { cylinder: [.1, .5], cut: true },
    { extrude: [[0, 0], [.25, .15], [0, .55], [-.25, .15]], holes: [[[0, .12], [.06, .22], [-.06, .22]]], depth: .04, bevel: .008, taper: .6, at: [0, .3, 0], material_slot_id: 1 },
    { extrude: [[0, 0], [.2, 0], [.3, .4], [0, .3]], depth: .02, scale: [-1, 1, 1], at: [-.3, .2, 0], material_slot_id: 2 },
    { cone: [.12, .25], rigid: true, at: [.3, .2, 0], material_slot_id: 2 },
    { box: [.2, .05, .05], rigid: true, round: .01, at: [0, -.25, 0], material_slot_id: 2 },
  ];
  const g1 = sculpt(hybridShapes, { res: 24, materials: ['metal', { heightBlend: ['crystal', 'runes', { fbm: 2 }] }, ['emblem', { colour: '#b8860b' }]] });
  const g2 = sculpt(hybridShapes, { res: 24, materials: ['rust', 'stone', 'wood'] });
  assert.ok(g1.isGroup && g2.isGroup, 'multi/rigid/extrude sculpt returns THREE.Group');
  assert.deepEqual(g1.userData.slots, [0, 1, 2], 'slots ordered in userData.slots');
  assert.equal(g1.children.length, 3, 'one child mesh per slot');
  g1.children.forEach((m, i) => {
    assert.ok(m.isMesh && m.geometry === g2.children[i].geometry, `slot ${i} reuses cached BufferGeometry across re-skins`);
    assert.notEqual(m.material, g2.children[i].material, `slot ${i} builds distinct material on re-skin`);
    const norm = m.geometry.attributes.normal;
    for (let k = 0; k < norm.count; k += 5) {
      const l = Math.hypot(norm.getX(k), norm.getY(k), norm.getZ(k));
      assert.ok(Math.abs(l - 1) < 1e-4, `slot ${i} normal unit length`);
    }
  });
  assert.ok(g1.children[1].material.emissive.getHex() > 0 && g1.children[1].material.emissiveIntensity > 0, 'slot 1 runes graph sets glow');
  const mirrorOnly = sculpt([{ extrude: [[0, 0], [.2, 0], [.2, .4], [0, .4]], depth: .04, scale: [-1, 1, 1] }]);
  const mp = mirrorOnly.children[0].geometry.attributes.position, mi = mirrorOnly.children[0].geometry.index.array;
  let vol6 = 0;
  for (let t = 0; t < mi.length; t += 3) {
    const a = mi[t] * 3, b = mi[t + 1] * 3, c = mi[t + 2] * 3;
    const ax = mp.array[a], ay = mp.array[a + 1], az = mp.array[a + 2];
    const bx = mp.array[b], by = mp.array[b + 1], bz = mp.array[b + 2];
    const cx = mp.array[c], cy = mp.array[c + 1], cz = mp.array[c + 2];
    vol6 += ax * (by * cz - bz * cy) + ay * (bz * cx - bx * cz) + az * (bx * cy - by * cx);
  }
  assert.ok(vol6 > 0, `negative-scale extrude preserves positive outward signed volume (${vol6.toFixed(6)})`);
  console.log('gs.models: Option A multi-slot/extrude sculpt ok');
}

// Option A+B+C assemble() + 320-float NPU tensor decodeSpec / encodeSpec / ASSEMBLE_SCHEMA
{
  const { assemble, decodeSpec, encodeSpec, ASSEMBLE_SCHEMA } = await import('../../src/kit/models/assemble.js');
  assert.equal(ASSEMBLE_SCHEMA.tensorSize, 320, 'ASSEMBLE_SCHEMA tensorSize is 320');
  assert.ok(ASSEMBLE_SCHEMA.profiles.includes('blade') && ASSEMBLE_SCHEMA.profiles.includes('wing'), 'preset extrude profiles listed');
  const asset = assemble({
    domain: 'sculpt', anchor: 'bottom', targetSize: 1.8, res: 24, wear: { edges: .5, dirt: .4 },
    points: { grip: [0, .1, 0], tip: [0, 1.4, 0] },
    materials: ['gunmetal', { heightBlend: [{ recipe: 'crystal' }, { recipe: 'runes', rune: '#38e8ff' }, { fbm: 2 }], glow: 2 }],
    shapes: [
      { extrude: 'blade', depth: .03, bevel: .007, taper: .75, at: [0, .25, 0], material_slot_id: 1 },
      { box: [.34, .05, .08], rigid: true, at: [0, .24, 0], material_slot_id: 0 },
    ],
    parts: [{ domain: 'sculpt', as: 'pommelGem', at: [0, .02, 0], res: 16, materials: ['crystal'], shapes: [{ ball: .06 }] }],
  });
  assert.ok(asset.isGroup && asset.points.grip && asset.points.tip && asset.getObjectByName('pommelGem'), 'assemble builds multi-slot sculpt, points and nested parts');
  const bb = new T.Box3().setFromObject(asset), sz = bb.getSize(new T.Vector3());
  assert.ok(Math.abs(bb.min.y) < .03 && Math.abs(Math.max(sz.x, sz.y, sz.z) - 1.8) < .05, 'anchor bottom and targetSize normalize bounding box');
  assert.throws(() => assemble({ parts: [{ parts: [{ parts: [{ parts: [{ parts: [{ parts: [{}] }] }] }] }] }] }), /max depth 4/);
  const wAsset = assemble({ domain: 'weapon', kind: 'sword', targetSize: 1.4, anchor: 'center', materials: ['metal', 'scales'] });
  assert.ok(wAsset.isGroup && wAsset.userData.assemble.domain === 'weapon' && wAsset.userData.assemble.kind === 'sword', 'assemble routes Option C weapon domain');
  const specForTensor = {
    domain: 'sculpt', seed: 420, targetSize: 2.0, anchor: 'bottom', res: 24,
    materials: ['gunmetal', { heightBlend: [{ recipe: 'crystal', colour: '#66ccff' }, { recipe: 'runes', rune: '#38e8ff' }, { fbm: 3 }] }],
    shapes: [
      { extrude: 'wing', depth: .03, bevel: .006, taper: .4, at: [0, .3, 0], material_slot_id: 1 },
      { box: [.3, .2, .1], rigid: true, at: [0, .1, 0], material_slot_id: 0 },
    ],
  };
  const encoded = encodeSpec(specForTensor), decoded = decodeSpec(encoded);
  assert.equal(encoded.length, 320, 'encodeSpec outputs Float32Array(320)');
  assert.equal(decoded.domain, 'sculpt');
  assert.equal(decoded.shapes.length, 2);
  assert.equal(decoded.shapes[0].extrude, 'wing');
  assert.equal(decoded.shapes[0].material_slot_id, 1);
  assert.ok(decoded.materials[1].heightBlend, 'round-trip preserves heightBlend slot');
  const builtFromTensor = assemble(encoded, { res: 16 });
  assert.ok(builtFromTensor.isGroup && builtFromTensor.userData.slots.includes(0) && builtFromTensor.userData.slots.includes(1), 'assemble builds straight from Float32Array(320)');
  // a builder's thing keeps the builder's own materials part by part: a re-skin takes its main material only (a car's
  // body, not its glass, tyres and lamps), and asking for no wear leaves the builder's own ageing on
  const matsOf = o => { const m = new Set(); o.traverse(x => { if (x.isMesh) m.add(x.material); }); return m; };
  const plainCar = assemble({ domain: 'vehicle', kind: 'car', seed: 2 }), skinned = assemble({ domain: 'vehicle', kind: 'car', seed: 2, materials: ['cobbles', 'paint'] });
  const was = [], now = []; plainCar.traverse(x => { if (x.isMesh) was.push(x.material); }); skinned.traverse(x => { if (x.isMesh) now.push(x.material); });
  const names = []; skinned.traverse(x => { if (x.isMesh) names.push(x.name); });
  const changed = names.filter((n, k) => now[k] !== was[k]), paints = names.filter(n => n === 'paint').length;
  assert.ok(changed.length === paints && changed.every(n => n === 'paint') && new Set(now.filter((m, k) => names[k] === 'paint')).size === 1 && matsOf(skinned).size > 3, `a re-skin takes the car's body (its paint, doors and all) and nothing else (${changed.length} of ${now.length} parts: ${[...new Set(changed)]})`);
  assert.ok(!('wear' in decodeSpec(encodeSpec({ domain: 'prop', kind: 'crate' }))), 'a tensor with no wear in it asks for none: a builder keeps its own ageing (wear: false would take it off)');
  // seeded variation stretches the shape, and the points and parts on it move with it
  const tipped = assemble({ domain: 'sculpt', seed: 7, res: 16, shapes: [{ box: [.2, 1, .2], at: [0, .5, 0], rigid: true }], points: { tip: [0, 1, 0] }, parts: [{ as: 'cap', at: [0, 1, 0], res: 12, shapes: [{ ball: .05 }] }] });
  tipped.updateMatrixWorld(true);
  const top = new T.Box3().setFromObject(tipped.children[0]).max.y, tipY = tipped.points.tip.getWorldPosition(new T.Vector3()).y, capY = tipped.getObjectByName('cap').getWorldPosition(new T.Vector3()).y;
  assert.ok(Math.abs(tipY - top) < 1e-3 && Math.abs(capY - top) < 1e-3, `a point and a part at the tip stay at the tip when the seed stretches it (${tipY.toFixed(3)}, ${capY.toFixed(3)} at ${top.toFixed(3)})`);
  console.log('gs.models: Option A+B+C assemble & tensor bridge ok');
}

// On-device int8/f32-hybrid neural 3D generator (gs.models.generate) + seeded variation + freeform sketch extrusion
{
  const { generate } = await import('../../src/kit/models/generate.js');
  assert.equal(typeof generate.ready, 'boolean', 'generate.ready is boolean');
  if (!generate.ready) {
    let thrown = null;
    try { generate('glowing cyan rune crystal sword'); } catch (e) { thrown = e; }
    assert.ok(thrown?.kitLoading, 'generate before load throws StillLoading with kitLoading');
    await thrown.kitLoading;
  }
  await generate.load();
  assert.equal(generate.ready, true, 'generate.ready true after load');

  const t = generate.tensor('glowing cyan rune crystal sword', { seed: 7 });
  assert.ok(t instanceof Float32Array && t.length === 320, 'generate.tensor outputs Float32Array(320)');
  for (let i = 0; i < 320; i++) assert.ok(Number.isFinite(t[i]) && t[i] >= 0 && t[i] <= 1, `tensor[${i}] in [0..1]`);

  const sSword = generate.spec('glowing cyan rune crystal sword', { seed: 11 });
  assert.equal(sSword.domain, 'sculpt', 'runic crystal sword routes to custom multi-slot sculpt');
  assert.ok(Array.isArray(sSword.shapes) && sSword.shapes.length >= 2, 'sculpt predicts multiple primitives');
  assert.equal(sSword.wear, undefined, 'clean prompt avoids phantom wear');
  const swGlow = Array.isArray(sSword.materials[0]) ? sSword.materials[0][1]?.glow : sSword.materials[0]?.glow;
  assert.ok(swGlow > 1.0, 'glowing rune sword predicts glow > 1');

  const sFort = generate.spec('mossy stone castle tower', { seed: 11 });
  assert.equal(sFort.domain, 'fort', 'tower routes to fort domain');
  assert.equal(sFort.kind, 'tower', 'tower kind predicted');
  assert.ok(sFort.wear?.moss > 0.5 && sFort.wear?.snow < 0.1, 'mossy prompt sets wear.moss cleanly');

  const sTank = generate.spec('red rusted tank', { seed: 11 });
  assert.equal(sTank.domain, 'vehicle', 'tank routes to vehicle domain');
  assert.equal(sTank.kind, 'tank', 'tank kind predicted');
  assert.ok(sTank.wear?.edges > 0.2 && sTank.wear?.snow < 0.1, 'rusted prompt sets wear.edges');

  const sTree = generate.spec('snowy pine tree', { seed: 11 });
  assert.equal(sTree.domain, 'tree', 'pine tree routes to tree domain');
  assert.equal(sTree.kind, 'pine', 'pine kind predicted');
  assert.ok(sTree.wear?.snow > 0.5 && sTree.wear?.moss < 0.1, 'snowy prompt sets wear.snow cleanly');

  // a builder's thing: its own materials (the network's kept as suggested), the prompt's colour and a vehicle's style
  const sPolice = generate.spec('police car', { seed: 3 }), sRed = generate.spec('red sports car', { seed: 3 });
  assert.ok(sPolice.domain === 'vehicle' && sPolice.options?.style === 'police' && !sPolice.materials && sPolice.suggested && !sPolice.colour, 'police car: the police style with its own materials and colours');
  assert.ok(sRed.options?.style === 'sports' && /^#/.test(sRed.colour), 'red sports car: the sports style in the colour asked for');
  assert.ok(generate.spec('police car', { seed: 3, reskin: true }).materials, 'reskin: true puts the network\'s materials on');
  const sRust = generate.spec('rusty barrel', { seed: 3 });
  assert.ok(sRust.materials?.main && !Array.isArray(sRust.materials), 'a surface named in the prompt (rusty barrel) goes on the main material only');
  assert.ok(!generate.spec('red brick house', { seed: 3 }).materials, 'not when the builder is made of it already (a brick house)');

  const sDragon = generate.spec('emerald dragon', { seed: 11 });
  assert.equal(sDragon.domain, 'creature', 'dragon routes to creature domain');
  assert.equal(sDragon.kind, 'dragon', 'dragon kind predicted');

  const swordObj = generate('glowing cyan rune crystal sword', { seed: 11, res: 18 });
  const tankObj = generate('red rusted tank', { seed: 11 });
  const dragonObj = generate('emerald dragon', { seed: 11, options: { now: true, fur: false } });
  const swordStroke = [[{ x: 180, y: 40 }, { x: 180, y: 240 }], [{ x: 150, y: 195 }, { x: 210, y: 195 }]];
  const sketchObj = generate(swordStroke, { seed: 3, res: 18 });
  const multiObj = generate({ prompt: 'glowing purple rune', sketch: swordStroke, seed: 5 }, { res: 18 });

  for (const [label, g] of [['sword', swordObj], ['tank', tankObj], ['dragon', dragonObj], ['sketch', sketchObj], ['multimodal', multiObj]]) {
    assert.ok(g?.isGroup && g.children.length > 0, `${label} builds non-empty THREE.Group`);
    assert.ok(g.userData.generatedSpec && g.userData.generatedTensor?.length === 320, `${label} attaches generatedSpec & tensor`);
    const bb = new T.Box3().setFromObject(g), sz = bb.getSize(new T.Vector3());
    assert.ok(Number.isFinite(sz.x) && Math.max(sz.x, sz.y, sz.z) > 0.05, `${label} has finite non-empty bounds`);
  }

  const varA = generate.tensor('glowing cyan rune crystal sword', { seed: 1, temperature: 0.4 });
  const varB = generate.tensor('glowing cyan rune crystal sword', { seed: 2, temperature: 0.4 });
  let diff = 0; for (let i = 0; i < 320; i++) diff += Math.abs(varA[i] - varB[i]);
  assert.ok(diff > 1e-4, 'different seeds produce varied generated tensors');

  const sw1 = generate('glowing cyan rune crystal sword', { seed: 1, res: 18 });
  const sw2 = generate('glowing cyan rune crystal sword', { seed: 2, res: 18 });
  const sz1 = new T.Box3().setFromObject(sw1).getSize(new T.Vector3());
  const sz2 = new T.Box3().setFromObject(sw2).getSize(new T.Vector3());
  assert.ok(Math.abs(sz1.x / sz1.y - sz2.x / sz2.y) > 0.02, 'different seeds vary Option A sculpt proportions');

  const starStroke = [Array.from({ length: 11 }, (_, i) => {
    const a = (i / 10) * Math.PI * 2 - Math.PI / 2, r = i % 2 === 0 ? 110 : 48;
    return { x: 180 + Math.cos(a) * r, y: 150 + Math.sin(a) * r };
  })];
  const boltStroke = [[{ x: 195, y: 40 }, { x: 135, y: 145 }, { x: 185, y: 145 }, { x: 140, y: 255 }]];
  const freeStar = generate({ prompt: 'golden emblem', sketch: starStroke }, { mode: 'freeform', res: 16 });
  const freeBolt = generate({ prompt: 'glowing cyan crystal', sketch: boltStroke }, { mode: 'freeform', res: 16 });
  assert.equal(freeStar.userData.generatedSpec.freeform, true, 'freeform closed star sets spec.freeform');
  assert.equal(freeBolt.userData.generatedSpec.freeform, true, 'freeform open bolt sets spec.freeform');
  for (const [lbl, obj] of [['freeStar', freeStar], ['freeBolt', freeBolt]]) {
    const bb = new T.Box3().setFromObject(obj), s = bb.getSize(new T.Vector3());
    assert.ok(obj.children.length > 0 && s.x > 0.1 && s.y > 0.1 && s.z > 0.04, `${lbl} builds non-empty 3D mesh`);
  }
  console.log('gs.models: on-device generate() ok');
}

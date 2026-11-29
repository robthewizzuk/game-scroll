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
  assert.equal(sSword.wear, false, 'a prompt with no age in it is new: no wear (not even a phantom one)');
  // new by default: no worn edges, dirt or chipped paint unless the words say old; snow asked for stays
  const paintWear = sp => (Array.isArray(sp.materials) ? sp.materials : Object.values(sp.materials || {})).filter(m => Array.isArray(m) && m[0] === 'paint').map(m => m[1]?.wear);
  const plainSign = generate.spec('a signpost', { seed: 3 });
  assert.equal(plainSign.wear, false, 'a plain signpost is new');
  assert.ok(paintWear(plainSign).length && paintWear(plainSign).every(w => w === 0), 'its paint is not chipped: ' + paintWear(plainSign));
  for (const p of ['an old signpost', 'a rusty barrel', 'a battered sword', 'a mossy stone castle tower']) assert.notEqual(generate.spec(p, { seed: 3 }).wear, false, p + ' keeps its wear');
  assert.equal(generate.spec('a brand new rusty barrel', { seed: 3 }).wear, false, "'new' wins over the rest");
  // surfaces: a screen is glass-smooth, new plastic unscuffed, new stripes unchipped, round stripes follow the ball,
  // and a thing with a fine pattern (a coconut's fibres) tiles it finer
  const tv = generate.spec('a television', { seed: 3 }), mat = (s, i) => (Array.isArray(s.materials[i]) ? s.materials[i] : [])[1] || {};
  assert.equal(mat(tv, 1).gloss, 1, 'a screen is glossy');
  assert.equal(mat(tv, 0).scuffs, 0, 'a new television is not scuffed');
  assert.equal(mat(generate.spec('a beach ball', { seed: 3 }), 0).wear, 0, 'a new beach ball is not chipped');
  assert.ok(generate.spec('a watermelon', { seed: 3 }).shapes.some(s => Array.isArray(s.uv)), 'a watermelon wraps its stripes round');
  assert.ok(generate.spec('a coconut', { seed: 3 }).uvTile < .25, 'a coconut has a finer pattern');
  for (const p of ['a corn', 'a pineapple', 'a cactus', 'an avocado']) assert.notEqual(generate.spec(p, { seed: 3 }).materials[0][0], 'scales', p + ' is not scaly');
  // words that show: snow and moss lie on top (wear), never a stuff in its place; a flaming thing has flames, an exploding
  // barrel is a red drum with a flame crest, a battered car is worn, a snowy pine frosted
  const pan = generate.spec('a snowy saucepan', { seed: 3 });
  assert.ok(pan.materials[0][0] !== 'snow' && pan.wear?.snow > .5, 'a snowy saucepan has snow on it: ' + JSON.stringify(pan.wear));
  assert.ok(generate.spec('a mossy stone castle tower', { seed: 3 }).wear?.moss > .5, 'a mossy tower is mossy');
  assert.equal(generate.spec('a battered car', { seed: 3 }).options?.finish, 'worn', 'a battered car is worn');
  assert.ok(generate.spec('a snowy pine tree', { seed: 3 }).options?.leaves, 'a snowy pine is frosted');
  const boom = generate.spec('an exploding barrel', { seed: 3 });
  assert.ok(boom.kind === 'drum' && boom.colour, 'an exploding barrel is a red drum: ' + boom.kind + ' ' + boom.colour);
  const flaming = generate('a flaming sword', { seed: 3, res: 18 });
  assert.ok(flaming.getObjectByName('flames') && flaming.userData.fire, 'a flaming sword has flames');
  assert.ok(generate('a snowy rock', { seed: 3, res: 18 }).getObjectByName('snow'), 'a snowy rock has snow on its top');   // (a prop needs a page: its drum is drawn on the sheet)
  // words that once changed nothing (11-29 review): magic, enchanted, legendary, paper, frozen, old
  for (const [q, part] of [['a magic sword', 'sparkles'], ['an enchanted rock', 'sparkles'], ['a legendary sword', 'sparkles'], ['a frozen rock', 'icicles']]) assert.ok(generate(q, { seed: 3, res: 18 }).getObjectByName(part), `${q} has ${part}`);
  const sMagic = generate('a magic sword', { seed: 3, res: 18 }), sPlain = generate('a sword', { seed: 3, res: 18 }), sz = o => new T.Box3().setFromObject(o).getSize(new T.Vector3()).y;
  assert.ok(Math.abs(sz(sMagic) - sz(sPlain)) < .05 || sMagic.getObjectByName('sparkles'), 'a magic sword is a sword');
  const changes = (await import('../../src/kit/models/gen-change.js')).changesOf;
  for (const [q, st] of [['a paper boat', 'paper'], ['an origami crane', 'paper'], ['a frozen apple', 'frozen'], ['an enchanted book', 'enchanted'], ['a legendary shield', 'legendary']]) assert.equal(changes(q).style, st, q);
  assert.ok(changes('a frozen apple').shine > 0 && changes('an old chair').wear === true, 'frozen is glazed, old is worn');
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
  // a drawing read as a potion bottle glows faintly, as the potions it learned did
  const vaseDrawn = [[{ x: 50, y: 5 }, { x: 62, y: 6 }, { x: 60, y: 18 }, { x: 64, y: 34 }, { x: 78, y: 55 }, { x: 80, y: 72 }, { x: 70, y: 90 }, { x: 64, y: 96 }, { x: 50, y: 97 }]];
  const readAs = generate.choices({ strokes: vaseDrawn }, { seed: 3 })[0].kind, pot = generate.spec({ strokes: vaseDrawn }, { seed: 3, mode: 'freeform' }).materials[0];
  assert.equal(readAs, 'potion', 'the vase drawing is read as a potion bottle');
  assert.ok(pot[0] === 'crystal' && pot[1].glow >= .35, 'a drawn potion glows faintly: ' + JSON.stringify(pot));
  for (const [lbl, obj] of [['freeStar', freeStar], ['freeBolt', freeBolt]]) {
    const bb = new T.Box3().setFromObject(obj), s = bb.getSize(new T.Vector3());
    assert.ok(obj.children.length > 0 && s.x > 0.1 && s.y > 0.1 && s.z > 0.04, `${lbl} builds non-empty 3D mesh`);
  }

  // the top guesses: things it can make (one domain's kind never paired with another's), best first, sure of a clear prompt
  const taxi = generate.choices('yellow taxi');
  assert.ok(taxi.length === 3 && taxi[0].label === 'taxi' && taxi[0].domain === 'vehicle' && taxi[0].confidence > .6 && taxi[0].confidence >= taxi[1].confidence, `yellow taxi: taxi first (${taxi.map(c => c.label).join(', ')})`);
  assert.ok(taxi[0].spec.options?.style === 'taxi' && taxi[0].spec.colour === '#f0c022', 'its spec is the taxi style in the yellow named, exactly');
  const { ASSEMBLE_SCHEMA } = await import('../../src/kit/models/assemble.js');
  for (const c of generate.choices('glowing rune sword', { n: 5 })) assert.ok(c.domain === 'sculpt' || ASSEMBLE_SCHEMA.domainKinds[c.domain].includes(c.kind), `a guess is a kind its domain has (${c.domain}:${c.kind})`);
  const swordGuess = generate.choices(swordStroke);
  assert.ok(swordGuess.at(-1).freeform && swordGuess.at(-1).spec.freeform && swordGuess.length === 4, 'a drawing also gets itself made solid as the last choice');
  for (const c of swordGuess.slice(0, 3)) if (c.domain === 'sculpt') assert.ok(c.spec.shapes.length >= 2, `a sculpt guess has its own archetype's shapes (${c.label})`);
  const words = generate.known('seven blorps a barrel');   // (not 'three': it learnt that in 'three headed dragon', a hydra)
  assert.deepEqual(words.unknown, ['seven', 'blorps'], 'known(): the words it never saw');
  assert.ok(words.known.includes('barrel') && generate.known('barrels').unknown.length === 0, 'and the ones it did');

  // more words: everyday names and a vehicle's style from its synonyms
  for (const [p, dom, kind, style] of [['fire engine', 'vehicle', 'truck', 'fire'], ['a jeep', 'vehicle', 'car', 'jeep'], ['ambulance', 'vehicle', 'car', 'ambulance'], ['double decker bus', 'vehicle', 'bus', 'double'], ['puppy', 'creature', 'dog'], ['treasure chest', 'prop', 'chest'], ['barrels', 'prop', 'barrel']]) {
    const sp = generate.spec(p, { seed: 3 });
    assert.ok(sp.domain === dom && sp.kind === kind && (!style || sp.options?.style === style), `"${p}": ${dom}:${kind}${style ? ' ' + style : ''} (got ${sp.domain}:${sp.kind} ${sp.options?.style || ''})`);
  }

  // animals: words for more of them, each the creature builder's own with its build and coat (two words first: a sea lion is
  // no lion), sure of them; an insect at a game size; one made of a stuff is a statue of it
  for (const [p, like, test] of [['a flamingo', 'heron', o => o.colour === '#f08ca0' && o.build.beak === 'hook'], ['a sea lion', 'fish', o => o.build.dorsal === 'none'], ['a polar bear', 'bear', o => o.colour === '#f2efe6'],
    ['a kangaroo', 'monkey', o => o.build.ear === 'up' && o.build.tailR > 2], ['a raccoon', 'fox', o => o.pattern === 'mask'], ['a mountain lion', 'leopard', o => o.pattern === 'plain'], ['a guinea pig', 'mouse', o => o.pattern === 'patches'], ['a worm', 'serpent', o => o.size < .5]]) {
    const sp = generate.spec(p, { seed: 3 }); assert.ok(sp.domain === 'creature' && sp.kind === like && sp.sure === true && test(sp.options), `"${p}": the creature builder's ${like}, sure (got ${sp.domain}:${sp.kind} ${sp.sure} ${JSON.stringify(sp.options)})`);
  }
  { const lb = generate.spec('a ladybird', { seed: 3 }), big = generate.spec('a dog', { seed: 3 }); assert.ok(lb.options.size > .15 && lb.options.size <= .35 && !big.options?.size, `an insect at a game size (${lb.options.size} m), others as they are`); }
  { const sd = generate.spec('a cobbled duck', { seed: 3 }); assert.ok(sd.domain === 'creature' && sd.materials?.main?.[0] === 'cobbles', 'a duck made of cobbles: the creature, with the stuff to make a statue of it'); }
  { const sd = generate.spec('a stone duck', { seed: 3 }); assert.ok(sd.domain === 'creature' && sd.materials?.main?.[0] === 'stone' && !sd.materials.main[1]?.colour, 'a stone duck is the stuff\'s own grey, not a colour the network painted the duck: ' + JSON.stringify(sd.materials)); }

  // a metal named as a colour goes on the metal parts: a golden pistol's slide, not its grip
  const gp = generate.spec('golden pistol', { seed: 3 });
  assert.ok(gp.options?.metal === '#d4a537' && !gp.finish && !gp.colour, 'golden pistol: metal gold, polymer as it was');
  const gun = generate('golden pistol', { seed: 3 }), colourOf = n => gun.getObjectByName(n)?.material.color.getHexString();
  assert.ok(colourOf('steel') !== generate('pistol', { seed: 3 }).getObjectByName('steel').material.color.getHexString() && colourOf('grip') === generate('pistol', { seed: 3 }).getObjectByName('grip').material.color.getHexString(), 'its slide changes, its grip does not');
  assert.ok(generate.spec('red and gold pistol', { seed: 3 }).finish === '#c82d2d', 'a colour beside the metal still colours its polymer');
  assert.equal(generate.spec('golden crown', { seed: 3 }).materials[0][1].colour, '#d4a537', 'a sculpt in a named colour: its main material in it, exactly');
  assert.equal(generate.spec('golden chest', { seed: 3 }).options?.metal, '#d4a537', 'a golden chest: gold on its metal parts (props.js metal, seen in the picture check)');

  // drawings: half an outline spun round, a fat outline puffed up, a thin one cut out flat
  const half = [[{ x: 100, y: 10 }, { x: 140, y: 30 }, { x: 160, y: 120 }, { x: 140, y: 190 }, { x: 100, y: 200 }]];
  const blob = [Array.from({ length: 25 }, (_, i) => ({ x: 100 + Math.cos(i / 24 * 6.283) * 80, y: 100 + Math.sin(i / 24 * 6.283) * 60 }))];
  const star = [Array.from({ length: 11 }, (_, i) => { const a = i / 10 * 6.283 - 1.571, r = i % 2 ? 20 : 90; return { x: 100 + Math.cos(a) * r, y: 100 + Math.sin(a) * r }; })];
  assert.ok(generate.strokesToShapes(half)[0].lathe, 'half an outline is spun round (lathe)');
  assert.ok(generate.strokesToShapes(blob)[0].puff, 'a fat closed outline is puffed up');
  assert.ok(generate.strokesToShapes(star)[0].extrude, 'a thin one (a star) is cut out flat');
  assert.ok(generate.strokesToShapes(blob, 1, .16, .026, 'round')[0].lathe && generate.strokesToShapes(blob, 1, .16, .026, 'flat')[0].extrude, 'shape: says which');
  for (const [lbl, sk] of [['vase', half], ['blob', blob]]) {
    const g = generate(sk, { mode: 'freeform', res: 20 }), sz = new T.Box3().setFromObject(g).getSize(new T.Vector3());
    assert.ok(sz.x > .1 && sz.y > .1 && sz.z > .1, `${lbl}: solid in all three directions (${sz.toArray().map(v => v.toFixed(2))})`);
  }

  // fewer triangles where nothing bends, the same outline
  const { sculptArrays } = await import('../../src/kit/models/sculpt-arrays.js');
  const lumpy = [{ ball: .5 }, { ball: .3, at: [.45, .2, 0] }, { box: [.6, .2, .6], at: [0, -.45, 0], round: .05 }];
  const full = sculptArrays(lumpy, { res: 48 }), thin = sculptArrays(lumpy, { res: 48, simplify: .001 });
  const ext = A => { const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9]; for (let i = 0; i < A.P.length; i++) { lo[i % 3] = Math.min(lo[i % 3], A.P[i]); hi[i % 3] = Math.max(hi[i % 3], A.P[i]); } return [...lo, ...hi]; };
  assert.ok(thin.I.length < full.I.length / 2, `simplify thins the mesh (${full.I.length / 3} -> ${thin.I.length / 3} triangles)`);
  assert.ok(ext(full).every((v, i) => Math.abs(v - ext(thin)[i]) < .01), 'and keeps its size');
  assert.equal(generate.spec('mushroom', { seed: 3 }).simplify, .001, 'a generated sculpt is thinned by a millimetre a metre');

  // life size: a builder makes its own size (the network's guess made a 2 m crate); a list made ahead; what it is like as a solid
  assert.equal(generate.spec('wooden crate', { seed: 3 }).targetSize, undefined, 'a builder\'s thing is life size');
  const made = generate.prepare(['mushroom', 'golden crown'], { seed: 3 });
  assert.ok(made.length === 2 && made.every(o => o.isObject3D), 'prepare() makes each thing in the list');
  const { solid } = await import('../../src/kit/models/solid.js');
  const s1 = solid(made[0]), s2 = solid(made[0]);
  assert.ok(s1 === s2 && s1.mass > .1 && s1.density > 0 && (s1.shape.hull?.length > 10 || s1.shape.box) && s1.size.y > .1, `solid(): a shape, a weight and a density (${s1.mass.toFixed(1)} kg of ${s1.material})`);
  const box = new T.Mesh(new T.BoxGeometry(.5, .5, .5), new T.MeshStandardMaterial()), gold = new T.Mesh(box.geometry, Object.assign(new T.MeshStandardMaterial({ metalness: 1 }), { name: 'models:brushed' }));
  const lump = solid(new T.Group().add(box));
  assert.ok(Math.abs(lump.mass - 125) < 1 && lump.shape.box, `a closed half-metre box of plastic is 125 kg, and a box (${lump.mass.toFixed(1)})`);
  const g1 = solid(new T.Group().add(gold.clone()), { metal: 'gold' }), s3 = solid(new T.Group().add(gold.clone()));
  assert.ok(Math.abs(g1.mass / s3.mass - 19.3 / 7.8) < .01 && s3.sound === 'metal', `a metal named sets what its metal parts weigh (gold ${g1.mass.toFixed(0)} kg, steel ${s3.mass.toFixed(0)} kg)`);
  const crate = new T.Group().add(box.clone()); crate.children[0].material = Object.assign(new T.MeshStandardMaterial(), { name: 'models:planks' }); crate.userData.generatedSpec = { domain: 'prop', kind: 'crate' };
  const cs = solid(crate);
  assert.ok(cs.mass < 15 && cs.mass > 1 && cs.density < 1, `a crate is an empty shell of planks: light, and it floats (${cs.mass.toFixed(1)} kg, density ${cs.density.toFixed(2)})`);

  // everyday things: picked by name (an article in front changes nothing), made from gen-things.js exactly
  const apple = generate.spec('a red apple', { seed: 3 }), flag = generate.choices('a flag')[0];
  assert.ok(apple.thing && apple.kind === 'apple' && apple.materials[0][1].colour === '#c82d2d', `a red apple: the apple thing in the red named (${apple.kind} ${apple.materials?.[0]?.[1]?.colour})`);
  assert.ok(flag.thing && flag.kind === 'flag', `a flag: the flag, not what 'a fl...' looks like (${flag.label})`);
  // words it never saw: the nearest it knows, a colour the word says, spelt wrong, run together; real words and names left be
  const read = w => generate.understood(w).prompt;
  assert.equal(read('a barge'), 'a boat', 'the word map: a barge is a boat');
  // people and monsters it cannot make yet: not a guess, the nearest thing it can make, said as "not known yet"
  { const u = generate.understood('a witch'), c = generate.choices('a witch');
    assert.ok(u.later.join() === 'witch' && !u.sure && u.prompt === 'a witch hat' && generate.understood('a witch hat').later.length === 0, `a witch: not known yet, a witch hat made (${JSON.stringify(u)})`);
    assert.ok(c.length === 3 && c.every(x => x.standIn === 'witch') && c.map(x => x.label).join() === 'witch hat,broom,cauldron', 'a witch: the nearest three offered (' + c.map(x => x.label) + ')');
    assert.ok(generate.understood('a pirate ship').later.length === 0 && generate.understood('a santa hat').thing === 'hat', 'a person word before a thing is no person: a pirate ship, a santa hat'); }
  assert.equal(read('a bluebird'), 'a blue bird', 'with the colour the word says'); assert.equal(read('a flamingo'), 'a flamingo', 'an animal it has a word for is itself');
  assert.ok(read('a drgaon') === 'a dragon' && read('a bananna') === 'a banana', 'spelt wrong: the word a letter or two away');
  assert.equal(read('a skull'), 'a skull', 'a real word is not spelt wrong (skull is not scull)');
  assert.equal(read('a firetruck'), 'a fire truck', 'two words run together');
  assert.ok(read('a church') === 'a castle' && read('a church bell') === 'a church bell', 'a word it read only in a name is mapped, the name itself left whole');
  // the thing a prompt names is what it makes, whatever else it says, and it says when it guessed (spec.sure, under .9)
  const what = p => generate.understood(p), named = p => generate.spec(p, { seed: 3 });
  assert.ok(what('a knight shield').thing === 'shield' && named('a knight shield').confidence === 1 && named('a knight shield').sure, 'a knight shield: a shield, and sure of it');
  assert.ok(named('a rocking horse').thing === 'rocking horse' && named('trousers').thing === 'trousers' && named('a picnic table').thing === 'bench seat', 'a name of two words wins over its last word (a rocking horse is no horse); a plural name is that thing (trousers)');
  assert.ok(named('a glowing spikes').thing === 'spikes' && named('a drum').thing === 'drum' && named('a metal drum').domain === 'prop' && named('a log cabin').options?.floors === 1, 'a change word does not change what it is (glowing spikes); a drum is the drum, a metal drum the oil drum; a log cabin one storey');
  // things it had no shape for, made by name before the network is taught them; a longer name's words are not mapped away
  assert.ok(['a taco', 'a whisk', 'a tractor', 'a hot air balloon', 'a lime', 'a sled', 'a jacket'].every(p => named(p).thing === p.slice(p.indexOf(' ') + 1)) && named('a car tyre').thing === 'tyre',
    'the new things are made by name (a lime is no lemon, a sled no skis, a jacket no t-shirt)');
  assert.ok(named('a washing machine').thing === 'washing machine' && named('an energy drink').thing === 'energy drink' && read('an energy drink') === 'an energy drink', 'a name of two words is left whole when one word alone would be mapped (drink is not a cup)');
  const zorb = what('a zorbleflux sword');
  assert.ok(zorb.thing === 'sword' && zorb.sure && zorb.unknown.includes('zorbleflux'), 'a word it cannot read changes nothing, and is listed as unknown');
  const guess = named('a dingo');   // (a seal made a coat, the word map sure of it, until it was taught as an animal; a platypus, until it was drawn; a wombat, until it had its own look)
  assert.ok(guess.sure === false && guess.confidence <= .5 && generate.choices('a dingo')[0].confidence <= .5, `a word read as a near one (dingo: ${what('a dingo').prompt}) is a guess: not sure, and under .9`);
  // the animals that were blobs have the parts that make them (a hedgehog no grey lump, a stingray no flat stone)
  { const { build, planOf } = await import('../../src/kit/models/creature-shapes.js'), parts = p => { const s = named(p); return new Set(build(planOf({ like: s.kind, ...s.options })).shapes.map(x => x.slot)); };
    assert.ok(parts('a hedgehog').has('quill') && parts('a porcupine').has('quilltip') && parts('a beaver').has('paddle') && parts('a walrus').has('hard') && named('a manta ray').options.build.ray > 0 && named('a killer whale').options.pattern === 'orca',
      'a hedgehog has quills, a beaver its paddle, a walrus tusks, a manta ray wings, a killer whale its patches'); }
  // each breed and kind its own look, not the family's one (a beagle is no plain brown dog, a carp no clownfish)
  const looks = ['a beagle', 'a dalmatian', 'a poodle', 'a carp', 'a tuna', 'a cockroach', 'an emu', 'a macaw', 'a gnu', 'two beagles'].map(p => named(p));
  assert.ok(looks.every(s => s.domain === 'creature' && s.options?.colour) && new Set(looks.slice(0, 3).map(s => s.options.colour)).size === 3 && looks[6].kind === 'heron' && looks[9].options.colour === looks[0].options.colour,
    `a breed or kind of animal has its own colours and build (${looks.map(s => s.kind + ':' + s.options?.colour).join(' ')})`);
  // a word with no near thing keeps to its own family, as a stand-in the game is told of (nachos made a saxophone, a condor a t rex)
  const nachos = named('nachos'), condor = named('a condor'), duvet = named('a duvet');
  assert.ok(nachos.standIn?.includes('nachos') && nachos.thing === 'taco' && condor.domain === 'creature' && duvet.standIn?.includes('duvet') && generate.understood('a duvet').swaps.some(s => s.standIn),
    `a word with no near thing is a stand-in of its own family (nachos: ${nachos.thing}, a condor: ${condor.domain}:${condor.kind || condor.thing}, a duvet: ${duvet.thing})`);
  // words the 10,000-thing review found made unrelated things ('a chinchilla' a broom, 'a curry' a glue pot, 'a pork chop' a
  // car): taught by hand to the nearest thing of their family, a stand-in the game is told of, in a colour when it says more
  { const kind = p => { const s = named(p); return s.thing || s.kind; };
    const want = { 'a chinchilla': 'mouse', 'a condor': 'hawk', 'a centipede': 'serpent', 'a curry': 'bowl of soup', 'a pork chop': 'steak', 'a tray': 'chopping board',
      'a school': 'brick', 'a hairdryer': 'drill', 'a sea urchin': 'coconut', 'a piggy bank': 'pig', 'a curry please': 'bowl of soup', 'two hairdryers': 'drill', 'a bread roll': 'bread' };
    const got = Object.fromEntries(Object.keys(want).map(p => [p, kind(p)]));
    assert.ok(Object.entries(want).every(([p, k]) => got[p] === k), `words taught by hand make their family's thing: ${JSON.stringify(got)}`);
    const curry = named('a curry'), u = generate.understood('a curry');
    assert.ok(curry.standIn?.includes('curry') && !u.sure && u.swaps.some(x => x.word === 'curry' && x.colour === 'orange') && generate.understood('a green curry').prompt === 'a green bowl of soup',
      'a curry: a stand-in, orange unless a colour is said');
    // said before the thing, a word taught by hand is read as before ('a mint green mug' is a green mug, not a sweet one)
    for (const p of ['a mint green mug', 'a tap shoe', 'a coal mine cart', 'a date palm', 'a tissue box']) assert.ok(!generate.understood(p).swaps.some(x => x.standIn), p + ': the word before the thing is not swapped');
    assert.equal(generate.understood('a stone castle').prompt, 'a stone castle', 'a stuff stays a stuff'); }
  // the review's weak stand-ins made right: a robot (was a stone golem), a lamp (a 3.4 m street lamp), a magic lamp (a paper
  // lantern), a sword's blade (brushed steel that mirrored the sky like glass), a wizard tower (a plain castle tower)
  { const robot = named('a robot'), lamp = named('a lamp'), genie = named('a magic lamp'), sword = named('a sword'), wiz = named('a wizard tower'), street = named('a street lamp');
    assert.ok(robot.thing === 'robot' && lamp.thing === 'lamp shade' && genie.thing === 'oil lamp' && street.domain === 'prop' && sword.materials[0][0] === 'metal' && wiz.options?.style === 'wizard' && !named('a tower').options?.style,
      `stand-ins made right: robot ${robot.thing}, lamp ${lamp.thing}, magic lamp ${genie.thing}, street lamp ${street.domain}, sword blade ${sword.materials[0][0]}, wizard tower ${JSON.stringify(wiz.options)}`);
    const { fort } = await import('../../src/kit/models/castle.js'), names = f => { const n = []; f.traverse(m => m.isMesh && n.push(m.name)); return n; };
    const own = Object.fromEntries(['wall', 'trim', 'roof', 'wood', 'iron', 'spire', 'gold', 'glass'].map(k => [k, new T.MeshStandardMaterial()])), w = fort({ kind: 'tower', style: 'wizard', wear: false, materials: own }), plain = fort({ kind: 'tower', wear: false, materials: own }), wb = new T.Box3().setFromObject(w), pb = new T.Box3().setFromObject(plain);
    assert.ok(['spire', 'glass', 'gold'].every(k => names(w).includes(k)) && !names(plain).includes('spire') && wb.max.y > pb.max.y * 1.5 && wb.max.x < pb.max.x * 1.3 && w.userData.solid.length === 2,
      `a wizard tower: slender, taller, its roof, lit windows and finial (${names(w)}; ${wb.max.y.toFixed(1)} m against ${pb.max.y.toFixed(1)} m)`); }
  // a metal, wood or stuff named reaches a builder's thing and a sculpt's painted parts ('a golden boat' did nothing to the boat)
  { const boat = named('a golden boat'), car = named('a wooden car'), barrel = named('a blue wooden barrel'), glock = named('a glockenspiel made of wood'), stone = named('a stone barrel');
    assert.ok(boat.materials?.main?.[0] === 'brushed' && car.materials?.main?.[0] === 'wood' && barrel.colour && stone.materials.main[1].colour === undefined
      && glock.materials.slice(1).every(m => m[0] === 'wood') && named('a golden spike trap').materials.every(m => m[1].colour === '#d4a537'),
      `metal and stuff words reach builders and painted parts (boat ${JSON.stringify(boat.materials)}, glockenspiel ${JSON.stringify(glock.materials)})`); }
  assert.ok(what('an ocelot').prompt.startsWith('a ') && named('a ruby').materials[0][1].colour === '#a8122f', 'the article fits the word put in (an ocelot: a cat); a ruby is a red gem');
  // changes in words: size, spikes, glow
  const { changesOf, planOf } = await import('../../src/kit/models/gen-change.js');
  const ch = changesOf('a giant spiky glowing donut');
  assert.ok(ch.scale[1] > 1.5 && ch.spikes && ch.glow, 'changesOf: giant, spiky and glowing');
  assert.ok(changesOf('a long sword').long === 1 && changesOf('a longer sword').long > 1, '"long" is part of a name (a long sword), "longer" a change');
  const spiky = generate('a spiky apple', { seed: 3 }), plainApple = generate('an apple', { seed: 3 });
  let spikes = 0; spiky.traverse(m => { if (m.userData.spikes) spikes++; });
  const wide = o => { const z = new T.Box3().setFromObject(o).getSize(new T.Vector3()); return Math.max(z.x, z.z); };
  assert.ok(spikes > 0 && wide(spiky) > wide(plainApple), 'a spiky apple has spikes on it, sticking out');
  // two things in one prompt
  assert.deepEqual([planOf('a sword with a dragon on it').how, planOf('a cat on a table').how, planOf('a dog and a cat').how], ['with', 'on', 'and'], 'planOf: with, on, and');
  const onPlate = generate('an apple on a plate', { seed: 3 });   // (things: a builder's prop paints its textures on a page)
  assert.ok(onPlate.userData.generatedSpec.with?.how === 'on' && onPlate.children.length === 2, 'an apple on a plate: two things');
  const [ap, plate] = onPlate.children, cb = new T.Box3().setFromObject(ap), tb = new T.Box3().setFromObject(plate);
  assert.ok(Math.abs(cb.min.y - tb.max.y) < .01 && cb.max.x < tb.max.x + .05 && cb.min.x > tb.min.x - .05, `the apple sits on the plate (${cb.min.y.toFixed(3)} on ${tb.max.y.toFixed(3)})`);
  // sizes and placing: a thing on another is at least a third of its seat to be seen, rests on it, and an apple on a plate
  // is not shrunk to the plate's height; a size asked for is kept; a pair is turned to show its broad sides, the smaller
  // at least a third of the bigger; the old shapes are their own size
  const sizeOf = o => new T.Box3().setFromObject(o).getSize(new T.Vector3()), bigOf = o => Math.max(...sizeOf(o).toArray());
  assert.ok(sizeOf(onPlate.children[0]).y > .06, `an apple on a plate is apple sized (${sizeOf(onPlate.children[0]).y.toFixed(3)} m tall)`);
  const frogRock = generate('a frog on a rock', { seed: 3 }), [frog, rock] = frogRock.children;
  assert.ok(bigOf(frog) > .3 * Math.min(sizeOf(rock).x, sizeOf(rock).z) && new T.Box3().setFromObject(frog).max.y > new T.Box3().setFromObject(rock).max.y, `a frog on a rock is seen: big enough, and over the rock's top (${bigOf(frog).toFixed(2)} m)`);
  const tinyFrog = generate('a tiny frog on a rock', { seed: 3 }).children[0];
  assert.ok(bigOf(tinyFrog) < .5 * bigOf(frog), `a tiny frog on a rock stays tiny (${bigOf(tinyFrog).toFixed(3)} m)`);
  const [bow, arrow] = generate('a bow and an arrow', { seed: 3 }).children, sBow = sizeOf(bow), sArrow = sizeOf(arrow);
  assert.ok(sBow.x > sBow.z && sArrow.x > sArrow.z, `a bow and an arrow show their broad sides (bow ${sBow.x.toFixed(2)} x ${sBow.z.toFixed(2)}, arrow ${sArrow.x.toFixed(2)} x ${sArrow.z.toFixed(2)})`);
  const [key, lock] = generate('a key and a padlock', { seed: 3 }).children;
  assert.ok(bigOf(key) < 3 * bigOf(lock) && bigOf(lock) < 3 * bigOf(key), `a key and a padlock are about one size (${bigOf(key).toFixed(2)}, ${bigOf(lock).toFixed(2)} m)`);
  const [crown, throne] = generate('a crown and a throne', { seed: 3 }).children;
  assert.ok(bigOf(crown) >= .33 * bigOf(throne), `a crown beside a throne is a third of it at least (${bigOf(crown).toFixed(2)} of ${bigOf(throne).toFixed(2)} m)`);
  assert.ok(Math.abs(bigOf(generate('a crown', { seed: 3 })) - .22) < .02, 'a crown is a crown\'s size, not the network\'s guess');
  const shield = generate('a shield with a star on it', { seed: 3 }), em = shield.getObjectByName('emblem');
  const eb = em && new T.Box3().setFromObject(em), sb = new T.Box3().setFromObject(shield.children[0]), es = eb?.getSize(new T.Vector3());
  assert.ok(em && es.z < .3 * Math.max(es.x, es.y) && eb.max.z > sb.max.z - .05 && es.x < sb.getSize(new T.Vector3()).x, 'a shield with a star on it: the star a flat emblem on its face, inside it');
  // crests drawn in code: a symbol on whichever face a thing shows most (a mug's front, a car's side, a crate's front),
  // a shield's boss cleared from under it, etched along a blade, printed on cloth; each crest's outline traces
  const { CRESTS, crestFor, crestMask, outlinesOf, CREST_GRID } = await import('../../src/kit/models/gen-crests.js');
  for (const name of Object.keys(CRESTS)) { const o = outlinesOf(crestMask(name), CREST_GRID); assert.ok(o.length && o[0].outer.length >= 3, `the ${name} crest traces to an outline`); }
  assert.ok(crestFor('two crossed swords') === 'swords' && crestFor('a lightning bolt') === 'lightning' && crestFor('a dragon') === null, 'crestFor: the words for a crest, none for a thing it has no crest of');
  const crest = p => { const g = generate(p, { seed: 3 }); return [g, g.getObjectByName('emblem')?.userData.crest]; };
  const [lion, lc] = crest('a shield with a lion on it'), [, car] = crest('a car with a lightning bolt on it'), [, blade] = crest('a sword with a moon on it');
  let boss = 0; lion.children[0].traverse(m => { if (m.isMesh) boss++; });
  assert.ok(lc?.cleared === 1 && boss === 2, `a shield with a lion on it: its boss cleared from under the crest (${JSON.stringify(lc)})`);
  assert.ok(car?.side === 'side' && car.setting === 'raised', `a car with a lightning bolt on it: on its side, not its roof (${JSON.stringify(car)})`);
  assert.ok(blade?.setting === 'etched', `a sword with a moon on it: etched on the blade (${JSON.stringify(blade)})`);
  // a drum's, a cake's or a tent's crest on its front (sticks, candles and a sloping roof hid it on top), a wardrobe's across
  // both its doors, on a painted ground as on a crate (printed straight on a crate's planks it was torn by their gaps)
  { const [, drum] = crest('a drum with a moon on it'), [, tent] = crest('a tent with a lion on it'), [wardrobe, robe] = crest('a wardrobe with a horse on it');
    assert.ok(drum?.side === 'front' && tent?.side === 'front' && robe?.face[0] > .8 && wardrobe.getObjectByName('emblem field'),
      `drum ${JSON.stringify(drum)}, tent ${JSON.stringify(tent)}, wardrobe ${JSON.stringify(robe)}: crests where they can be seen`); }
  // "did you mean" and learning the player's picks (gen-learn.js): a guessed word asks, a pick is learnt, then sure everywhere
  { generate.forget();
    const ask = generate.didYouMean('a kookaburra');
    assert.ok(ask && ask.words.includes('kookaburra') && ask.choices[0].kind === 'songbird' && ask.choices.length === 3 && ask.choices.slice(1).every(c => c.domain === 'creature'), `a kookaburra: asks, its kin after: ${JSON.stringify(ask && ask.choices.map(c => c.label))}`);
    assert.equal(generate.didYouMean('a red apple'), null, 'a red apple: nothing to ask');
    assert.ok(generate.learn('a kookaburra', ask.choices.find(c => c.label === 'owl')), 'learns the pick');
    const big = generate.spec('a big kookaburra', { seed: 1 }), more = generate.spec('three kookaburras', { seed: 1 });
    assert.ok(big.domain === 'creature' && big.kind === 'owl' && big.sure && more.kind === 'owl', `a kookaburra is now an owl, sure, in other words too: ${big.kind} ${more.kind}`);
    assert.equal(generate.didYouMean('a kookaburra'), null, 'a learnt word asks no more');
    assert.ok(generate.learn('a zorbleflux sword', 'battle axe') && generate.learnt().some(([k, v]) => k === 'zorbleflux sword' && v === 'battle axe'), 'unknown words with a thing: the words together');
    assert.equal(generate.learn('a red apple', 'apple'), false, 'a pick that is what the words make: nothing learnt');
    assert.equal(generate.learn('a cat, a dog and a mouse', 'cat'), false, 'a list: nothing learnt');
    generate.forget('kookaburra'); assert.equal(generate.spec('a kookaburra', { seed: 1 }).kind, 'songbird', 'forget: the word as it was');
    generate.forget(); assert.equal(generate.learnt().length, 0, 'forget(): all of it'); }
  // small places of several things (gen-places.js): each part made by its words, laid out round the first
  { const camp = generate.spec('a campsite', { seed: 1 }), snowy = generate.spec('a snowy campsite', { seed: 1 }), red = generate.spec('a red market stall', { seed: 1 });
    assert.ok(camp.place?.key === 'campsite' && camp.kind === 'tent' && camp.place.parts.includes('campfire'), `a campsite: a tent and its camp: ${JSON.stringify(camp.place)}`);
    assert.ok(snowy.place.parts.every(p => p.startsWith('snowy ')), 'a snowy campsite: snow on every part');
    assert.ok(red.place.parts[0] === 'red market stall' && red.place.parts.slice(1).every(p => !/\bred\b/.test(p)) && red.kind === 'stall', 'a red market stall: only the stall red');
    assert.ok(generate.spec('a market stall', { place: false }).kind === 'stall' && !generate.spec('a stall').place && !generate.spec('a beach ball').place && !generate.spec('a tent and a campsite').place, 'place: false, a stall, a beach ball and two things are not places');
    const kept = [1, 2, 3, 4, 5, 6].map(seed => generate.spec('a beach', { seed }).place.parts.length), all = generate.spec('a beach', { same: true }).place.parts.length;
    assert.ok(new Set(kept).size > 1 && all === 8 && kept.every(n => n <= all), `a seed leaves out some of a place's optional parts, same: true none: ${kept} of ${all}`);
    const pic = generate('a picnic', { seed: 2 }), box = new T.Box3().setFromObject(pic), sz = box.getSize(new T.Vector3());
    assert.ok(pic.name === 'models:place' && pic.userData.place.parts.length >= 5 && pic.children.length === pic.userData.place.parts.length && box.min.y > -.01 && sz.x < 3 && sz.z < 3, `a picnic: its things laid out on the ground round the rug, ${sz.x.toFixed(2)} by ${sz.z.toFixed(2)} m`);
    const small = new T.Box3().setFromObject(generate('a picnic', { seed: 2, targetSize: 1 })).getSize(new T.Vector3());
    assert.ok(Math.abs(Math.max(small.x, small.y, small.z) - 1) < .02, 'targetSize: the whole place that size, not each part'); }
  // pattern words: the thing as named, its main material the pattern (gen-patterns.js); an animal or a thing named so stays it
  { const mug = generate.spec('a polka dot mug', { seed: 1 }), tank = generate.spec('a desert camo tank', { seed: 1 }), crate = generate.spec('a pink camo crate', { seed: 1 });
    const shirt = generate.spec('a red gingham shirt', { seed: 1 }), two = generate.spec('a blue and white polka dot mug', { seed: 1 });
    assert.ok(mug.kind === 'mug' && mug.pattern === 'dots' && mug.materials[0][0] === 'pattern' && !mug.unknown, `a polka dot mug: ${JSON.stringify(mug.materials?.[0])}`);
    assert.ok(tank.kind === 'tank' && tank.materials?.main?.[0] === 'pattern' && tank.materials.main[1].colour === '#c8b08a', 'a desert camo tank: a tank in desert camo');
    assert.ok(crate.materials?.main?.[1]?.colour === '#ec7fae', 'a pink camo crate: pink camo');
    assert.ok(shirt.pattern === 'gingham' && shirt.materials[0][1].a === '#c82d2d', 'a red gingham shirt: red checks');
    assert.ok(two.materials[0][1].colour !== two.materials[0][1].a && two.pattern === 'dots', 'a blue and white polka dot mug: two colours');
    assert.equal(generate.spec('a zebra', { seed: 1 }).domain, 'creature', 'a zebra is the animal');
    assert.ok(!generate.spec('a rainbow', { seed: 1 }).pattern, 'a rainbow is the rainbow, not a pattern');
    assert.equal(generate.spec('a zebra print sofa', { seed: 1 }).pattern, 'zebra', 'a zebra print sofa: a sofa in zebra stripes'); }
  // every material recipe has a word that makes a thing of it (a recipe added with no word fails here)
  const { NAMES } = await import('../../src/kit/models/recipes.js');
  const WORD = { wood: 'wooden', planks: 'planked', bark: 'bark', palm: 'palm wood', brick: 'brick', stone: 'stone', cobbles: 'cobbled', tiles: 'tiled', concrete: 'concrete',
    metal: 'metal', rust: 'rusty', paint: 'painted', hull: 'riveted', corrugated: 'corrugated', asphalt: 'tarmac', epoxy: 'epoxy', galvanised: 'galvanised',
    diamond: 'diamond plate', brushed: 'steel', gunmetal: 'gunmetal', polymer: 'polymer', plastic: 'plastic', tarp: 'tarpaulin', cardboard: 'cardboard', rubber: 'rubber',
    carbon: 'carbon fibre', fabric: 'fabric', leather: 'leather', marble: 'marble', dirt: 'dirt', sand: 'sand', snow: 'snow', thatch: 'straw', skin: 'skin',
    stripes: 'striped', emblem: 'heraldic', scales: 'scaled', crystal: 'crystal', runes: 'runic', peel: 'peel', seeded: 'seeded', crust: 'crusty', pattern: 'polka dot' };
  for (const r of NAMES) {
    assert.ok(WORD[r], `the recipe ${r} has a word in this test`);
    const sp = generate.spec(`a ${WORD[r]} apple`, { seed: 1 }), box = generate.spec(`a ${WORD[r]} crate`, { seed: 1 });
    assert.equal(sp.materials[0][0], r, `"a ${WORD[r]} apple" is made of ${r}`);
    if (r !== 'wood' && r !== 'planks') assert.equal(box.materials?.main?.[0], r, `"a ${WORD[r]} crate" is made of ${r}`);
  }
  const ice = generate.spec('a car made of ice', { seed: 3 });
  assert.ok(ice.domain === 'vehicle' && JSON.stringify(ice.materials).includes('crystal'), 'a car made of ice: a car, of crystal');
  // changing a thing by more words: the newest colour wins, the same seed
  const blue = generate.edit(generate('a red apple', { seed: 3 }), 'make it blue');
  assert.ok(blue.userData.generatedSpec.kind === 'apple' && blue.userData.generatedSpec.materials[0][1].colour !== '#c82d2d', 'edit: a red apple made blue is a blue apple');

  console.log('gs.models: on-device generate() ok');
}

// gs.models.fits / bring: which kits a generated thing fits, and wired into a game (no world or view here: what runs in node)
{
  const { generate } = await import('../../src/kit/models/generate.js');
  const { fits, bring } = await import('../../src/kit/models/gen-kits.js');
  await generate.load();
  const make = p => generate(p, { seed: 3, res: 18 });
  const sword = fits(make('a sword')), big = fits(make('a giant sword')), flaming = fits(make('a flaming sword')), staff = fits(make('an ice staff'));
  assert.ok(sword.hold?.arsenal === 'sword' && sword.hold.how === 'melee' && sword.pickup?.kind === 'sword', `a sword is held and picked up as a sword (${JSON.stringify(sword.hold)})`);
  assert.ok(sword.body.mass > .8 && sword.body.mass < 3 && !sword.body.floats, `a sword weighs a sword's weight and sinks (${sword.body.mass.toFixed(2)} kg; its shell's room made it 8)`);
  assert.ok(big.body.mass > sword.body.mass * 20 && !big.hold, `a giant sword weighs by its scale and is too big to hold (${big.body.mass.toFixed(0)} kg)`);
  assert.ok(flaming.fire && flaming.light?.flicker && flaming.hold.element === 'fire' && Math.abs(flaming.body.mass - sword.body.mass) < .01, 'a flaming sword: its fire and light, it burns, and its flames weigh nothing');
  assert.ok(staff.hold?.element === 'frost', `an ice staff casts frost (${JSON.stringify(staff.hold)})`);
  const tractor = make('a tractor'), tf = fits(tractor);
  assert.ok(tf.body.mass === 3500 && tf.drive?.with === 'vehicle' && tf.parts.find(q => q.part === 'wheels')?.names.length === 4, `a tractor: a tractor's weight, driven, four wheels of its own (${JSON.stringify(tf.parts)})`);
  assert.ok(fits(make('a raft')).drive?.with === 'Boat' && fits(make('a flying car')).drive?.with === 'Hover' && fits(make('a candle')).light?.flicker, 'a raft is a boat, a flying car a hover craft, a candle flickers');
  // its wheels roll as it moves: a metre along turns a wheel by a metre over its radius
  const tb = bring(tractor, null, false), w0 = tb.parts.filter(m => m.userData.part === 'wheel').map(m => m.rotation.z);
  for (let i = 0; i < 10; i++) { tractor.position.x += .1; tb.update(1 / 60); }
  const turned = tb.parts.map((m, i) => w0[i] - m.rotation.z);
  assert.ok(turned.every(a => a > .5 && a < 4) && turned[0] !== turned[1], `its wheels roll, the small ones faster (${turned.map(a => a.toFixed(2))})`);
  // rotors spin, doors open, a pickup bobs and turns
  const drone = bring(make('a drone'), null, false); drone.update(.5);
  assert.ok(drone.parts.length === 4 && drone.parts.every(m => m.rotation.y > 5), 'a drone\'s four rotors spin');
  const fridge = bring(make('a fridge'), null, false); fridge.open('door', 1); for (let i = 0; i < 60; i++) fridge.update(1 / 60);
  assert.ok(Math.abs(fridge.parts[0].rotation.y) > 1.4, `a fridge's door opens (${fridge.parts[0].rotation.y.toFixed(2)})`);
  const lying = bring(make('a coin'), null, false, { as: 'pickup' }), y0 = lying.thing.position.y; lying.update(.3);
  assert.ok(lying.pickup && !lying.body && lying.thing.position.y > y0 && lying.thing.rotation.y > 0, 'a coin lies about as a pickup: above the ground, turning');
  lying.remove(); assert.ok(!lying.thing.parent, 'remove() takes it away');
  // small movements of its own: a ghost bobs, a flag flies as cloth (with a view), an animal breathes unless the game moves it
  const ghost = bring(make('a ghost'), null, false), gy = ghost.thing.position.y; ghost.update(.4);
  assert.ok(ghost.fits.idle?.how === 'bob' && ghost.thing.position.y !== gy, 'a ghost bobs where it floats');
  assert.equal(bring(make('a ghost'), null, false, { idle: false }).update(.4).thing.position.y, gy, 'idle: false, still');
  assert.equal(fits(make('a flag')).idle?.how, 'wave', 'a flag flies in the wind');
  // a thing scaled after fits() was first asked (made, then fitted to a hand, as a prop is): its light stays on it, reaching as far
  // as a thing its size now does, and a ghost bobs as much as a ghost its size (fits' first answer was in life-size metres)
  const lamp = make('a candle'), lf = fits(lamp); lamp.scale.multiplyScalar(.1);
  const lb = bring(lamp, null, false), lbox = new T.Box3().setFromObject(lamp), lp = lb.light.getWorldPosition(new T.Vector3());
  assert.ok(lp.y > lbox.min.y && lp.y < lbox.max.y + .01, `a shrunk candle's light is on it (${lp.y.toFixed(3)} in ${lbox.min.y.toFixed(3)}..${lbox.max.y.toFixed(3)})`);
  assert.ok(Math.abs(lb.light.distance - Math.max(.5, lf.light.distance * .1)) < 1e-6, `and reaches a tenth as far (${lb.light.distance} of ${lf.light.distance})`);
  const bobOf = g => { const y = []; for (let i = 0; i < 40; i++) { g.update(.1); y.push(g.thing.position.y); } return Math.max(...y) - Math.min(...y); };
  const small = make('a ghost'); fits(small); small.scale.multiplyScalar(.1);
  const full = bobOf(bring(make('a ghost'), null, false)), tiny = bobOf(bring(small, null, false));
  assert.ok(Math.abs(tiny / full - .1) < .02, `a ghost a tenth the size bobs a tenth as much (${tiny.toFixed(4)} to ${full.toFixed(4)})`);
  const live = async p => { for (;;) { try { return make(p); } catch (e) { if (!e.kitLoading) throw e; await e.kitLoading; } } };
  // facts that were wrong (Forge, 11-24): big animals weighed by their own real size, solid balls and tools, an anvil of metal,
  // a barrel of gunpowder still a barrel (and it explodes), a goat named a goat though built as a deer
  const horse = fits(await live('a horse')), giraffe = fits(await live('a giraffe')), goat = fits(await live('a goat'));
  assert.ok(horse.body.mass > 300 && horse.body.mass < 800 && giraffe.body.mass > 600 && giraffe.body.mass < 2000,
    `a horse weighs about 500 kg and a giraffe about 1200 (${horse.body.mass.toFixed(0)}, ${giraffe.body.mass.toFixed(0)})`);
  assert.ok(goat.name === 'goat' && goat.body.mass < 120, `a goat is a goat, and a goat's weight (${goat.name}, ${goat.body.mass.toFixed(0)} kg)`);
  const ball = fits(make('a bowling ball'));
  assert.ok(ball.body.mass > 3 && ball.body.mass < 8 && !ball.body.floats, `a bowling ball is solid: about 5 kg, sinks (${ball.body.mass.toFixed(2)} kg)`);
  // (an anvil and a barrel are painted on a canvas, so not built in node: their stuff and the boom are seen in the browser)
  for (const p of ['a barrel of gunpowder', 'a powder keg', 'a crate of dynamite']) assert.ok(/drum|barrel|crate/.test(generate.spec(p, { seed: 3 }).kind), `${p} is still a barrel or crate, not a ball`);
  for (const p of ['a cup of tea', 'a sack of gold', 'a glass of water']) assert.ok(!/ball/.test(generate.spec(p, { seed: 3 }).kind), `${p} stays itself`);
  // what keeps you warm (Forge, 11-24: a fireplace and the sun were cold), from what it is or the words as asked (a duvet is made as a cushion)
  const warm = p => fits(make(p)).warm;
  assert.deepEqual(['a fireplace', 'a fire', 'the sun', 'a heater', 'a cup of tea', 'a scarf', 'a duvet', 'a jumper', 'a banana', 'an ice cream'].map(warm),
    ['fire', 'fire', 'heat', 'heat', 'heat', 'wrap', 'wrap', 'wrap', null, null], 'warm: alight, warm by itself, wrapped round you, or not');
  assert.ok(fits(make('a cushion')).sit && fits(make('a fireplace')).light?.flicker && fits(make('a trampoline')).words.bouncy, 'a cushion is sat on, a fireplace flickers, a trampoline bounces');
  const cat = await live('a cat'), cb = bring(cat, null, false), body = cat.getObjectByName('creature') || cat, head = body.bones?.head;
  assert.ok(cb.fits.idle?.how === 'breathe' && head, `an animal breathes (${JSON.stringify(cb.fits.idle)})`);
  const q0 = head.quaternion.clone(); for (let i = 0; i < 30; i++) cb.update(1 / 30);
  assert.ok(head.quaternion.angleTo(q0) > 1e-3, 'its head moves while it stands');
  const wrapped = body.move; cb.remove(); assert.ok(body.move !== wrapped && typeof body.move === 'function', 'remove() gives its move() back');
  console.log('gs.models: fits() and bring() ok');
}

// game words (gen-styles.js): which look a prompt asks for, and each look on a plain built thing
{
  const { changesOf } = await import('../../src/kit/models/gen-change.js');
  const { styleOf, snap, blocks, lowPoly, outline, restyle, retint } = await import('../../src/kit/models/gen-styles.js');
  const { MeshoptSimplifier } = await import('three/examples/jsm/libs/meshopt_simplifier.module.js'); await MeshoptSimplifier.ready;
  for (const [p, want] of [['a cursed car', 'cursed'], ['a toxic barrel', 'poison'], ['a low poly rock', 'lowpoly'], ['a voxel cartoon car', 'cartoon'], ['a cartoon voxel car', 'voxel'], ['a lego house', 'bricks'], ['a red car', null]]) assert.equal(styleOf(p), want, `styleOf('${p}')`);
  const c = changesOf('a broken ancient robot sword');
  assert.ok(c.broken && c.ancient && c.wear === true && c.style === 'robot' && !/robot/.test(c.prompt), 'changesOf reads broken, ancient (old) and a style, and takes the style out of what the network reads');
  const thing = () => { const g = new T.Group(); const a = new T.Mesh(new T.BoxGeometry(.2, 1, .2, 2, 12, 2), new T.MeshStandardMaterial({ color: '#c04020' })); a.position.y = .5; const b = new T.Mesh(new T.SphereGeometry(.15, 24, 16), new T.MeshStandardMaterial({ color: '#d0d0d0', metalness: 1 })); b.position.y = 1.1; g.add(a, b); return g; };
  const tris = o => { let n = 0; o.traverse(m => { if (m.isMesh) n += (m.geometry.index ? m.geometry.index.count : m.geometry.attributes.position.count) / 3; }); return n; };
  const bounds = o => new T.Box3().setFromObject(o);
  const broken = snap(thing()), bb = bounds(broken);
  assert.ok(broken.userData.broken && bb.max.x > .5 && bb.max.y < 1, 'broken: the top piece lies beside it, nothing stands as tall as it did');
  for (const kind of ['voxel', 'pixel', 'bricks']) {
    const b = blocks(thing(), kind), meshes = []; b.traverse(m => { if (m.isMesh && m.geometry.attributes.position.count) meshes.push(m); });
    assert.ok(meshes.length === 1 && meshes[0].userData.blocks === kind && meshes[0].geometry.attributes.color, `${kind}: one mesh of coloured blocks takes the parts' place`);
    const col = meshes[0].geometry.attributes.color; let red = 0; for (let i = 0; i < col.count; i++) if (col.getX(i) > col.getZ(i) * 2) red++;
    assert.ok(red > col.count * .3, `${kind}: the blocks keep the parts' colours`);
  }
  const plain = thing(), low = lowPoly(thing());
  assert.ok(tris(low) < tris(plain) * .5, `low poly: fewer faces (${tris(low)} of ${tris(plain)})`);
  { // a tree's leaves (cards cut out of a picture) become a few faceted clumps, not squares or nothing
    const tex = new T.DataTexture(new Uint8Array(4 * 4 * 4).fill(200), 4, 4), leafMat = new T.MeshStandardMaterial({ map: tex, alphaTest: .5, color: '#40a040' });
    const cards = []; for (let i = 0; i < 300; i++) { const q = new T.PlaneGeometry(.2, .2); q.translate(Math.sin(i) * (i % 7) * .2, 2 + Math.cos(i * 1.3) * .8, Math.sin(i * 2.1) * .9); cards.push(q); }
    const { mergeGeometries } = await import('three/examples/jsm/utils/BufferGeometryUtils.js');
    const tree = new T.Group(); tree.add(new T.Mesh(mergeGeometries(cards), leafMat)); lowPoly(tree);
    const left = []; tree.traverse(m => { if (m.isMesh) left.push(m); });
    assert.ok(left.length === 1 && !left[0].material.map && !(left[0].material.alphaTest > 0) && left[0].material.flatShading && tris(tree) >= 60 && tris(tree) <= 180, `low poly leaves: a few clumps (${tris(tree)} faces)`);
  }
  const lined = outline(thing()); let hulls = 0; lined.traverse(m => { if (m.userData.outline) hulls++; });
  assert.equal(hulls, 2, 'cartoon: an outline on each part');
  const gold = restyle(new T.MeshStandardMaterial({ color: '#808080', metalness: 1 }), 'royal');
  assert.ok(gold.color.r > gold.color.b * 2, 'royal: metal goes gold');
  const robot = restyle(new T.MeshStandardMaterial({ color: '#ff0000' }), 'robot', true);
  assert.ok(robot.emissiveIntensity > 1, 'robot: its smallest part is lit');
  assert.ok(retint(new T.MeshStandardMaterial({ color: '#ff8040' }), x => x.multiplyScalar(.5)).color.r < .6, 'retint: a colour with no picture is changed itself');
}

// a colour said goes on the part that shows most: a door's panel, a sign's board, a bed's blanket, a stall's awning (prop()
// itself paints its materials, which needs a page: the pictures check the colours; here, that each names a part it has)
{
  const { PROPS } = await import('../../src/kit/models/props.js');
  for (const [name, part] of [['door', 'panel'], ['sign', 'board'], ['bed', 'blanket'], ['stall', 'awning']]) assert.ok(PROPS[name].main === part && PROPS[name].slots[part], `a ${name}'s colour goes on its ${part}`);
  for (const [name, P] of Object.entries(PROPS)) if (P.main) assert.ok(P.slots[P.main], `${name}: its main part is one of its parts`);
}

// names that made the thing beside them (a bagel was a donut, a stop sign a wooden signpost): each its own thing now
{
  const { generate } = await import('../../src/kit/models/generate.js'); await generate.load();
  const { THINGS } = await import('../../src/kit/models/gen-things.js');
  const owner = new Map(); for (const t of THINGS) for (const n of t.names) { assert.ok(!owner.has(n), `"${n}" names one thing (${owner.get(n)}, ${t.key})`); owner.set(n, t.key); }
  for (const [p, want] of [['a bagel', 'bagel'], ['a stop sign', 'stop sign'], ['a cello', 'cello'], ['an oboe', 'clarinet'], ['a lobster', 'lobster'], ['a prawn', 'shrimp'], ['a deck of cards', 'deck of cards'],
    ['a motorhome', 'motorhome'], ['a hutch', 'chicken coop'], ['pebbles', 'pebbles'], ['a donut', 'donut'], ['a violin', 'violin'], ['a crab', 'crab'], ['a rock', 'rock'], ['a caravan', 'caravan']])
    assert.equal(generate.spec(p, { seed: 1 }).thing, want, `${p} makes a ${want}`);
}

// small fixes from the 10,000-thing review: a colour, a metal or a stuff that is the thing ('an orange and a peanut', 'a ruby
// made of paper'), two words run together ('sledgehammer'), snow without a flood of triangles, a spear that shows
{
  const { generate } = await import('../../src/kit/models/generate.js'); await generate.load();
  const thingOf = o => o.userData.generatedSpec.thing || o.userData.generatedSpec.kind;
  const pair = generate('an orange and a peanut', { seed: 1 }).userData.generatedSpec;
  assert.ok(pair.thing === 'orange' && pair.with?.spec?.thing === 'peanut', `an orange and a peanut: both (${pair.thing} with ${pair.with?.spec?.thing})`);
  const cane = generate('a candy cane and a ruby', { seed: 1 }).userData.generatedSpec;
  assert.ok(cane.thing === 'candy cane' && cane.with?.spec?.thing === 'ruby', 'a candy cane and a ruby: both, the cane not melted into the ruby');
  const crown = generate('a gold and silver crown', { seed: 1 }).userData.generatedSpec;
  assert.ok(!crown.with, 'a gold and silver crown: one crown, its colours');
  for (const [p, want] of [['a ruby made of paper', 'ruby'], ['an amethyst made of lego', 'amethyst'], ['an ice cream made of ice', 'ice cream']]) assert.equal(thingOf(generate(p, { seed: 1 })), want, `${p}: the thing, not the stuff`);
  assert.equal(generate.understood('a sledgehammer').thing, 'hammer', 'a sledgehammer is a hammer, not a sledge');
  const tris = o => { let n = 0; o.traverse(m => { if (m.isMesh) n += (m.geometry.index ? m.geometry.index.count : m.geometry.attributes.position.count) / 3; }); return n; };
  const plain = tris(generate('a ramen', { seed: 1 })), snowy = tris(generate('a snowy ramen', { seed: 1 }));
  assert.ok(snowy < plain * 4, `snow on a bowl of ramen: ${snowy} triangles, ${plain} without (it was 215,000)`);
  const { weapon } = await import('../../src/kit/models/weapons.js'), sp = weapon('spear'), bb = new T.Box3().setFromObject(sp), sz = bb.getSize(new T.Vector3());
  assert.ok(Math.min(sz.x, sz.z) > .04 && sz.y > 2.2, `a spear thick enough to see (${sz.x.toFixed(3)} by ${sz.y.toFixed(2)})`);
  const len = st => new T.Box3().setFromObject(weapon('spear', { style: st })).getSize(new T.Vector3()).y;
  assert.ok(len('lance') > 3.2 && len('javelin') > 2.2 && len('harpoon') > 2.1, 'a lance, a javelin and a harpoon each their own');
  assert.equal(generate.spec('a jousting lance', { seed: 1 }).options?.style, 'lance', 'a lance asked for is a lance');
  assert.equal(generate('a sledgehammer', { seed: 3 }).userData.generatedSpec.materials[0][0], generate('a hammer', { seed: 3 }).userData.generatedSpec.materials[0][0], 'a sledgehammer looks like a hammer (not a sled\'s runes)');
}

// A drawing it knows (gs.doodle's Quick, Draw! model) is made as that thing; shapes, freeform and doodle: false as before
{
  const { generate } = await import('../../src/kit/models/generate.js');
  const fs = await import('node:fs');
  await generate.load({ drawings: true });
  const QD = JSON.parse(fs.readFileSync(new URL('../gen3d-model/drawings.json', import.meta.url), 'utf8'));
  const draw = k => QD[k].map(([xs, ys]) => xs.map((x, i) => ({ x, y: ys[i] })));
  let right = 0;
  for (const k of Object.keys(QD)) { const d = generate.spec(draw(k), { seed: 3 }).drawn; if (d && d.name === k) right++; }
  assert.ok(right >= 20, `real drawings are made as the things drawn (${right} of ${Object.keys(QD).length})`);
  const cat = generate.spec(draw('cat'), { seed: 3 });
  assert.equal(cat.domain, 'creature', 'a drawn cat comes from the creature builder');
  assert.ok(generate.spec({ strokes: draw('cat') }, { seed: 3 }).drawn, 'a drawing given as { strokes } is named too');
  assert.ok(!generate.spec(draw('cat'), { seed: 3, doodle: false }).drawn, 'doodle: false leaves it to the network');
  assert.ok(generate.spec(draw('cat'), { seed: 3, mode: 'freeform' }).freeform, "mode: 'freeform' keeps the drawing itself");
  assert.ok(!generate.spec({ prompt: 'a red car', sketch: draw('cat') }, { seed: 3 }).drawn, 'words with a drawing: the words say what it is');
  const among = generate.spec(draw('guitar'), { seed: 3, among: ['guitar', 'violin'] }).drawn;
  assert.equal(among && among.name, 'guitar', 'among narrows what it may be');
  const circle = Array.from({ length: 25 }, (_, i) => ({ x: 50 + Math.cos(i / 24 * Math.PI * 2) * 40, y: 50 + Math.sin(i / 24 * Math.PI * 2) * 40 }));
  assert.ok(!generate.spec([circle], { seed: 3 }).drawn, 'a circle stays a drawing');
  const ch = generate.choices(draw('teapot'), { seed: 3 });
  assert.ok(ch[0].drawn && ch[0].label === 'teapot' && ch.at(-1).freeform && ch.length === 4, `choices: the drawing model's guesses first, the drawing made solid last (${ch.map(c => c.label).join(', ')})`);
  const obj = generate(draw('apple'), { seed: 3, res: 16 });
  assert.equal(obj.userData.drawn && obj.userData.drawn.name, 'apple', 'the made thing says what was drawn');
  console.log(`gs.models.generate: drawings named and made as things ok (${right} of ${Object.keys(QD).length})`);
}

// A seed varies a builder's thing its builder makes the same at every seed; no seed, or same: true, is the same thing every time
{
  const { generate } = await import('../../src/kit/models/generate.js');
  const key = s => { const { seed, ...x } = s; return JSON.stringify(x); };
  const houses = new Set([1, 2, 3, 4, 5, 6].map(s => key(generate.spec('a house', { seed: s })))), chests = new Set([1, 2, 3, 4, 5, 6].map(s => key(generate.spec('a treasure chest', { seed: s }))));
  assert.ok(houses.size >= 3 && chests.size >= 3, `seeds vary a house (${houses.size} of 6) and a wooden chest (${chests.size} of 6)`);
  for (const p of ['a house', 'a treasure chest', 'a cat', 'a red apple', 'a castle']) {
    const one = key(generate.spec(p)), all = [1, 2, 3].map(s => key(generate.spec(p, { seed: s, same: true })));
    assert.ok(all.every(k => k === one), `same: true is the same ${p} at every seed, and as with no seed`);
  }
  assert.equal(generate.spec('a log cabin', { seed: 4 }).options.floors, 1, "words win over a seed: a log cabin's one storey");
  assert.equal(generate.spec('a red crate', { seed: 4 }).colour, '#c82d2d', 'a colour said wins over a seed');
  const a = generate('a red apple', { seed: 3, same: true, res: 16 }), b = generate('a red apple', { same: true, res: 16 });   // (a building's materials need a page: an apple here)
  assert.equal(key(a.userData.generatedSpec), key(b.userData.generatedSpec), 'generate() with same: true too');
  console.log('gs.models.generate: seeds vary builder things, same: true keeps them ok');
}

// Counts and lists: 'three apples' is three, 'a pile of apples' a heap, 'a cat, a dog and a mouse' all three
{
  const { generate } = await import('../../src/kit/models/generate.js');
  const { countOf, listOf } = await import('../../src/kit/models/gen-change.js');
  assert.deepEqual(countOf('three apples'), { n: 3, asked: 3, how: 'group', rest: 'apples' });
  assert.equal(countOf('12 barrels').n, 12); assert.equal(countOf('a hundred apples').n, 12, 'at most twelve made'); assert.equal(countOf('a hundred apples').asked, 100);
  assert.equal(countOf('a pile of apples').how, 'pile'); assert.equal(countOf('a stack of crates').how, 'stack'); assert.equal(countOf('a pair of boots').n, 2);
  for (const one of ['a two headed dragon', 'a three storey house', 'a red apple', 'apples']) assert.equal(countOf(one), null, one + ' is not a count');
  assert.deepEqual(listOf('a cat, a dog and a mouse'), ['a cat', 'a dog', 'a mouse']);
  assert.equal(listOf('a sword and a shield and a helmet').length, 3);
  assert.equal(listOf('a dog and a cat'), null, 'two things stay a pair');
  assert.equal(listOf('a table with a teapot, a cup and a plate on it'), null, 'a list inside another join is that join');
  assert.equal(generate.spec('three apples', { seed: 1 }).count.n, 3);
  assert.ok(!generate.spec('a pile of coins', { seed: 1 }).count, "a thing's own name is not a count");
  assert.ok(!generate.spec('a bunch of grapes', { seed: 1 }).count, "a thing's own name is not a count");
  const l = generate.spec('a cat, a dog and a mouse', { seed: 1 }).list;
  assert.deepEqual(l.map(x => x.kind), ['cat', 'dog', 'mouse'], 'each of a list made as itself');
  const g = generate('three red apples', { seed: 2, res: 16 }), apples = g.children;
  assert.ok(apples.length === 3 && g.userData.count.made === 3, 'three apples are three');
  assert.equal(g.userData.generatedSpec.colour, '#c82d2d', 'and red, as said');
  const pile = generate('a pile of apples', { seed: 2, res: 16 }), ys = pile.children.map(c => c.position.y);
  assert.ok(pile.children.length === 7 && Math.max(...ys) > Math.min(...ys), 'a pile has some on top of others');
  const same = generate('four apples', { seed: 2, same: true, res: 16 });
  assert.equal(same.children.filter(c => c.children[0]?.geometry === same.children[0].children[0]?.geometry).length, 4, 'same: true: four copies of one apple');
  console.log('gs.models.generate: counts and lists ok');
}

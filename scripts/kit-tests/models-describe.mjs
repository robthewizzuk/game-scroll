// Kit test part "models-describe": node scripts/kit-test.mjs models-describe   (every part: npm run kit-test)
// gs.models.describe: what the generator made, in words, from real three.js meshes (colours seen from outside, finishes,
// parts, shape, what was not made), and the colour names (matched in OKLab: the "steel blue" bug).
import assert from 'node:assert/strict';
const THREE = await import('three');
const { describe, colourName } = await import('../../src/kit/models/describe.js');
{
  const mat = (hex, o = {}) => Object.assign(new THREE.MeshStandardMaterial({ color: hex }), o);
  const box = (w, h, d, m, name = '', at = [0, 0, 0]) => { const x = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); x.name = name; x.position.set(...at); return x; };
  const group = (spec, ...kids) => { const g = new THREE.Group(); g.userData.generatedSpec = spec; kids.forEach(k => g.add(k)); return g; };

  const wing = box(.4, .7, .2, mat('#d8a626', { metalness: .85, roughness: .2, emissive: new THREE.Color('#e88a1a'), emissiveIntensity: .8 }), 'wingL');
  wing.userData.part = 'wing';
  const d = describe(group({ kind: 'creature', thing: 'dragon', style: 'lego', with: { how: 'with', crest: 'flame' } }, wing), 'a glowing gold lego dragon', { size: .4 });
  assert.ok(/dragon/.test(d.short) && !/creature/.test(d.short), 'prefers spec.thing over generic spec.kind: ' + d.short);
  assert.ok(/glowing/.test(d.text) && /metallic/.test(d.text) && /wings/.test(d.text) && /flame/.test(d.text), 'reports real mesh finish, parts, crest: ' + d.text);
  assert.ok(/tall and upright/.test(d.text), 'reports actual 3D proportions: ' + d.text);
  assert.ok(!/\bcm\b|centimetre/i.test(d.text), 'does not report cm size measurement: ' + d.text);
  assert.ok(!/Not reflected/.test(d.text), 'no false-positive missing words: ' + d.text);
  assert.ok(colourName('#d6a634') === 'gold', 'colourName maps gold accurately');

  // Lego brick house: InstancedMesh instanceColor (brown and blue) + default black emissive (emissiveIntensity: 1)
  const bricks = new THREE.InstancedMesh(new THREE.BoxGeometry(.1, .1, .1), mat('#ffffff', { emissive: new THREE.Color(0, 0, 0), emissiveIntensity: 1 }), 4);
  bricks.name = 'lego_bricks';
  [[.2, .08, .03], [.2, .08, .03], [.2, .08, .03], [.01, .03, .12]].forEach((c, i) => { bricks.setMatrixAt(i, new THREE.Matrix4().makeTranslation(i * .1, 0, 0)); bricks.setColorAt(i, new THREE.Color(...c)); });
  const dh = describe(group({ kind: 'brick' }, bricks), 'a lego house', { size: .4 });
  assert.ok(/lego/.test(dh.short) && /house/.test(dh.short), 'lego brick house keeps house noun: ' + dh.short);
  assert.ok(/brown/.test(dh.text) && !/white/.test(dh.text), 'reads instanceColor (brown) and ignores neutral white tint: ' + dh.text);
  assert.ok(!/glowing/.test(dh.text), 'black emissive with emissiveIntensity=1 is NOT reported as glowing: ' + dh.text);
  assert.ok(!/legs/.test(dh.text), '"lego_bricks" is not a leg: ' + dh.text);

  // Rob, 2026-11-29: "it describes a lot of things as steel blue". A builder's thing (a car) keeps the network's guess at
  // its materials as spec.suggested ('#6090b0', a dull blue): that is not what it is made of, its meshes are.
  const car = group({ domain: 'vehicle', kind: 'car', suggested: [['paint', { colour: '#6090b0' }]] },
    box(4.4, 1.2, 2, mat('#d9d7d0', { metalness: .15 }), 'body', [0, .9, 0]),
    // the inside: seats and a dashboard, many triangles but hidden by the body
    ...Array.from({ length: 6 }, (_, i) => { const s = new THREE.Mesh(new THREE.SphereGeometry(.3, 24, 16), mat('#1c1d1f')); s.position.set(-1 + i * .4, .9, 0); return s; }),
    box(4.2, .1, 1.9, mat('#141516'), 'under', [0, .25, 0]));
  const dc = describe(car, 'a car');
  assert.ok(!/steel blue/.test(dc.text), 'a plain car is not called steel blue from the network\'s guess: ' + dc.text);
  assert.ok(/^a (light grey|silver|white) car$/.test(dc.short), 'a car is the colour of its body, not of the seats inside it: ' + dc.short);

  // a recipe material (gs.models.material) is white with its colour in its pictures: named by its recipe's colour
  const painted = mat('#ffffff', { metalness: 1, roughness: 1 });
  painted.userData.recipe = { name: 'paint', look: { colour: '#c8302a' } };
  const dr = describe(group({ thing: 'box' }, box(1, 1, 1, painted)), 'a box');
  assert.ok(/red/.test(dr.text) && !/white|metallic/.test(dr.text), 'recipe material: its recipe colour, and paint is not metallic: ' + dr.text);

  // metal names only for metal: a wooden chair is brown, not bronze; a gold crown is gold
  const dw = describe(group({ thing: 'chair', materials: [['wood', { colour: '#9a6b3f' }]] }, box(.5, 1, .5, mat('#9a6b3f'))), 'a wooden chair');
  assert.ok(/brown/.test(dw.short) && !/bronze|gold|copper/.test(dw.text), 'wood is not named after a metal: ' + dw.text);
  assert.ok(/gold/.test(describe(group({ thing: 'crown', materials: [['brushed', { colour: '#d4aa48' }]] }, box(.2, .1, .2, Object.assign(mat('#ffffff'), { userData: { recipe: { name: 'brushed', look: { colour: '#d4aa48' } } } }))), 'a crown').short), 'a gold crown is gold');
  assert.ok(!/peel|wood|plastic/.test(describe(group({ thing: 'banana', materials: [['peel', { colour: '#f6d64c' }]] }, box(.2, .05, .05, mat('#f6d64c'))), 'a banana').short), 'the short name is colour and thing, not its material ("a yellow peel banana")');

  // the colour names: greys stay grey (a white wall in cool light is not blue), steel blue only for steel blue
  for (const [hex, want] of [['#8a9bb0', 'grey'], ['#b0b8c0', 'light grey'], ['#6090b0', null], ['#4682b4', 'steel blue'], ['#2864c8', 'blue'], ['#2f6e54', null], ['#4a5f8a', null]])
    if (want) assert.ok(colourName(hex) === want, `colourName(${hex}) is ${want}: ${colourName(hex)}`);
  assert.ok(colourName('#2f6e54') !== 'dark grey', 'a dark green is green, not grey: ' + colourName('#2f6e54'));
  assert.ok(!/grey/.test(colourName('#4a5f8a')), 'a denim blue is a blue: ' + colourName('#4a5f8a'));
  let steel = 0, n = 0;
  for (let r = 0; r < 256; r += 8) for (let g = 0; g < 256; g += 8) for (let b = 0; b < 256; b += 8, n++) if (colourName('#' + [r, g, b].map(v => v.toString(16).padStart(2, '0')).join('')) === 'steel blue') steel++;
  assert.ok(steel / n < .03, `steel blue is a small part of all colours: ${(steel / n * 100).toFixed(1)}%`);
  // Rob, 2026-11-29: "fire truck is a fire truck, so not reflected is confusing". A vehicle's style is part of what it is.
  const truck = group({ domain: 'vehicle', kind: 'truck', options: { style: 'fire' } }, box(6, 2.5, 2.4, mat('#b51f18')));
  const dt = describe(truck, 'a fire truck'), dtr = describe(truck, 'a fire truck', { read: { thing: 'fire truck', sure: true, swaps: [], unknown: [] } });
  assert.ok(/fire engine/.test(dt.short) && !/Not reflected|nearest/.test(dt.text + dtr.text), 'a fire truck is a fire engine, nothing missing: ' + dt.text + ' / ' + dtr.text);
  // what was made is not what was asked for: said plainly
  const golem = describe(group({ domain: 'sculpt', look: 'golem', as: 'golem' }, box(1, 2, 1, mat('#8a8780'))), 'a robot', { read: { thing: 'robot', sure: true, swaps: [], unknown: [] } });
  assert.ok(/asked for a robot; the 3D model is a golem/.test(golem.text), 'a robot made as a golem says so: ' + golem.text);
  const unicorn = describe(group({ domain: 'creature', kind: 'horse' }, box(2, 1.6, .6, mat('#f0f0ec'))), 'a unicorn', { read: { thing: 'unicorn', sure: true, swaps: [], unknown: [] } });
  assert.ok(/asked for a unicorn; the 3D model is a horse/.test(unicorn.text), 'a unicorn made as a horse says so: ' + unicorn.text);
  const chest = describe(group({ thing: 'chest', kind: 'chest' }, box(1, .6, .6, mat('#7a5030'))), 'a treasure chest', { read: { thing: 'treasure chest', sure: true, swaps: [], unknown: [] } });
  assert.ok(!/asked for|Not reflected/.test(chest.text), 'a treasure chest is a chest: ' + chest.text);
  console.log('models-describe: shapes, finishes, parts, instance colours, recipes, colour names, what was not made ok');
}

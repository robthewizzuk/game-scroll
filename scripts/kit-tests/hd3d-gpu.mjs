// Kit test part "hd3d-gpu": node scripts/kit-test.mjs hd3d-gpu   (every part: npm run kit-test)
import assert from 'node:assert/strict';

// gs.props on WebGPU: each copy keeps its slot in the drawn list while it stays in view (three's motion,
// for SGSR 2 and motion blur, compares each slot with what it held last frame)
{
  const { gpuProps } = await import('../../src/kit/hd3d-gpu.js');
  const { PerspectiveCamera, Matrix4, BoxGeometry, MeshBasicMaterial } = await import('three');
  // a stand-in for an InstancedMesh2: 12 boxes in a row along x, 10 m in front of the camera
  const n = 12, D = new Float32Array(n * 16), M4 = new Matrix4();
  for (let i = 0; i < n; i++) M4.makeTranslation(i * 4 - 22, 0, -10).toArray(D, i * 16);
  const geo = new BoxGeometry(1, 1, 1); geo.computeBoundingSphere();
  const im = { name: 'props:box', geometry: geo, material: new MeshBasicMaterial(), castShadow: false, receiveShadow: false, matrixWorld: new Matrix4(),
    _capacity: n, _instancesArrayCount: n, matricesTexture: { _data: D }, colorsTexture: null, getActiveAndVisibilityAt: i => i < n };
  const tw = gpuProps(im), mesh = tw.group.children[0], cam = new PerspectiveCamera(50, 1, .1, 100);
  const at = s => mesh.instanceMatrix.array[s * 16 + 12];   // x of the copy in slot s
  const slots = () => { const o = {}; for (let s = 0; s < mesh.count; s++) if (mesh.instanceMatrix.array[s * 16]) o[at(s)] = s; return o; };
  cam.position.set(0, 0, 0); cam.lookAt(0, 0, -10); tw.sync(cam);
  const first = slots();
  assert.ok(Object.keys(first).length > 2 && Object.keys(first).length < n, 'only the copies in view (and the margin) are drawn');
  // turn right: some copies leave on the left, new ones come in on the right
  cam.lookAt(6, 0, -10); tw.sync(cam);
  const second = slots();
  let kept = 0;
  for (const x in second) if (x in first) { assert.equal(second[x], first[x], `the copy at x = ${x} kept its slot`); kept++; }
  assert.ok(kept > 0 && Object.keys(second).some(x => !(x in first)), 'some stayed, some came in');
  // turn back: the ones that left come straight back to their old slots (they lingered)
  cam.lookAt(0, 0, -10); tw.sync(cam);
  const third = slots();
  for (const x in first) assert.equal(third[x], first[x], `the copy at x = ${x} came back to its slot`);
  console.log('motion: props keep their places on WebGPU ok');
}

// ...and only the copies that changed go to the graphics chip again (every list used to go up whole each
// frame, and three's copy of it for motion with it): the ranges marked on a level's list
{
  const { gpuProps } = await import('../../src/kit/hd3d-gpu.js');
  const { PerspectiveCamera, Matrix4, BoxGeometry, MeshBasicMaterial } = await import('three');
  // 600 boxes in ten rows of sixty, in front of the camera
  const n = 600, D = new Float32Array(n * 16), M4 = new Matrix4();
  for (let i = 0; i < n; i++) M4.makeTranslation((i % 60) * 2 - 59, 0, -10 - Math.floor(i / 60) * 2).toArray(D, i * 16);
  const geo = new BoxGeometry(1, 1, 1); geo.computeBoundingSphere();
  const tex = { _data: D, enqueueUpdate() {} };   // (the copies library tells its texture of every change this way)
  const im = { name: 'props:box', geometry: geo, material: new MeshBasicMaterial(), castShadow: false, receiveShadow: false, matrixWorld: new Matrix4(),
    _capacity: n, _instancesArrayCount: n, matricesTexture: tex, colorsTexture: null, getActiveAndVisibilityAt: i => i < n };
  const tw = gpuProps(im), list = tw.group.children[0].instanceMatrix, cam = new PerspectiveCamera(50, 1, .1, 100);
  const sent = () => { let s = 0; for (const r of list.updateRanges) s += r.count / 16; list.clearUpdateRanges(); return s; };
  cam.position.set(0, 3, 0); cam.lookAt(0, 0, -20); tw.sync(cam);
  const seen = sent(), v = list.version;
  assert.ok(seen > 40 && seen < n, 'the copies in view go up the first time: ' + seen + ' of ' + n);
  tw.sync(cam); tw.sync(cam);
  assert.ok(list.version === v && sent() === 0, 'a still camera sends nothing again');
  cam.lookAt(1.5, 0, -20); tw.sync(cam);
  const turned = sent();
  assert.ok(turned > 0 && turned < seen / 3, 'a small turn sends the few copies that came in or left: ' + turned + ' slots of ' + seen);
  tex.enqueueUpdate(5); tw.sync(cam);   // the game moved, hid or recoloured a copy
  const all = sent();
  assert.ok(all >= seen * .8, 'a copy the game changed sends the kind\'s list again: ' + all + ' slots');
  tw.sync(cam);
  assert.equal(sent(), 0, 'and then nothing again');
  // Motion (SGSR 2, motion blur) comes from three's own copy of each list, "last frame's": for a still
  // copy it must hold the copy's own place at every draw, the first one in a new slot too (a copy changing
  // detail level takes a slot in another list, in the middle of the picture). three as its renderer treats
  // that copy: sent when its version passes the one last sent (its marked ranges, or whole), then set to
  // the list and the list's version after the draw.
  const lv = [{ object: { geometry: geo, material: im.material }, distance: 0, hysteresis: 0 }, { object: { geometry: geo, material: im.material }, distance: 15 * 15, hysteresis: 0 }];
  const tw2 = gpuProps({ ...im, LODinfo: { render: { levels: lv } } });
  const chips = tw2.group.children.filter(m => m.userData.slots).map(m => { const prev = m.instanceMatrix.clone(); return { m, prev, sent: -1, chip: new Float32Array(prev.array.length) }; });   // (the levels' lists: not their lists of copies changing level)
  const draw = () => {
    let wrong = 0, drawn = 0;
    for (const g of chips) {
      if (g.sent < 0 || !g.prev.updateRanges.length) { if (g.sent < g.prev.version) g.chip.set(g.prev.array); }
      else if (g.sent < g.prev.version) for (const r of g.prev.updateRanges) g.chip.set(g.prev.array.subarray(r.start, r.start + r.count), r.start);
      if (g.sent < g.prev.version) { g.prev.clearUpdateRanges(); g.sent = g.prev.version; }
      const S = g.m.userData.slots;
      for (let s = 0; s < S.top; s++) { const i = S.owner[s] - 1; if (i < 0) continue; drawn++; for (let j = 0; j < 16; j++) if (g.chip[s * 16 + j] !== D[i * 16 + j]) { wrong++; break; } }
      g.prev.array.set(g.m.instanceMatrix.array); g.prev.version = g.m.instanceMatrix.version;
    }
    return { wrong, drawn, near: chips[0].m.count, far: chips[1].m.count };
  };
  cam.lookAt(0, 0, -20); tw2.sync(cam); draw();   // (three makes its copy during the first draw: nothing to hold yet)
  tw2.sync(cam); const d2 = draw(); tw2.sync(cam); const d3 = draw();
  assert.ok(d2.wrong + d3.wrong === 0 && d3.near > 0 && d3.far > 0, 'last frame\'s list holds every still copy where it stands (' + d3.near + ' near, ' + d3.far + ' far)');
  lv[1].distance = 30 * 30; tw2.sync(cam);   // a zoom: the far level takes over further out, and the copies between change lists
  const d4 = draw();
  assert.ok(d4.near > d3.near + 20 && d4.wrong === 0, 'a copy that changes level has its own place in last frame\'s list at once: ' + d4.wrong + ' of ' + d4.drawn + ' wrong, ' + (d4.near - d3.near) + ' changed');
  cam.lookAt(2, 0, -20); tw2.sync(cam); const d5 = draw(); lv[1].distance = 15 * 15; tw2.sync(cam); const d6 = draw(); tw2.sync(cam); const d7 = draw();
  assert.equal(d5.wrong + d6.wrong + d7.wrong, 0, 'and through a turn and the change back');
  console.log('gs.props on WebGPU: only changed copies are sent, and each keeps its own motion ok');
  // a copy changing level fades (lod-fade.js): out of both levels' own lists and into their lists of copies changing
  // level, each with its share, until the fade ends; none of it until the dithered shaders are built (ready)
  const { FADE } = await import('../../src/kit/lod-fade.js'), s0 = FADE.s;
  const lists = () => tw2.group.children.filter(m => m.userData.slots).map(m => m.userData.slots.owner.reduce((k, o) => k + (o ? 1 : 0), 0)), fl = () => tw2.fades().map(m => m.visible ? m.count : 0);
  cam.lookAt(0, 0, -20); tw2.sync(cam, null, null, null, () => true); const was = lists();
  FADE.s = 1e6; lv[1].distance = 30 * 30; tw2.sync(cam, null, null, null, () => false);
  assert.ok(fl().every(n => n === 0) && lists()[0] > was[0], 'no fades while the dithered shaders are not built: the change is at once');
  FADE.on = false; lv[1].distance = 15 * 15; tw2.sync(cam, null, null, null, () => true); FADE.on = true;
  assert.ok(fl().every(n => n === 0) && lists().join() === was.join(), 'nor with fades off');
  lv[1].distance = 30 * 30; tw2.sync(cam, null, null, null, () => true);
  const f1 = fl(), mid = lists(), F0 = tw2.fades()[0].geometry.attributes.gsFade.array, F1 = tw2.fades()[1].geometry.attributes.gsFade.array;
  assert.ok(f1[0] > 20 && f1[0] === f1[1] && mid[0] === was[0] && mid[1] === was[1] - f1[0], `the copies changing level are in both fading lists and neither level's own (${f1} fading; lists ${was} then ${mid})`);
  assert.ok(F0[1] === 1 && F1[1] === -1 && F0[0] < .01 && F1[0] === F0[0], 'each with its share: coming in to the near level, going out of the far');
  lv[1].distance = 15 * 15; tw2.sync(cam, null, null, null, () => true);
  assert.deepEqual(fl(), [0, 0], 'a change back before the fade has gone anywhere is at once');
  assert.deepEqual(lists(), was, 'and they are back in their lists');
  lv[1].distance = 30 * 30; tw2.sync(cam, null, null, null, () => true); FADE.s = .01; await new Promise(r => setTimeout(r, 30)); tw2.sync(cam, null, null, null, () => true);   // (30 ms of a fade of 10)
  const done = lists();
  assert.ok(fl().every(n => n === 0) && done[0] === was[0] + f1[0] && done[1] === was[1] - f1[0], `at the end of the fade they are in the new level's list (${done})`);
  FADE.s = s0; lv[1].distance = 15 * 15;
  console.log('gs.props on WebGPU: copies changing level fade ok');
}

// One shadow shader for every caster that can't cut holes in its shadow (plainShadows): three's shadow pass copies
// each material's whole colour into its shadow shader for its alpha, which a depth-only shadow map never reads
{
  const { plainShadows, SHADOW_LOOK } = await import('../../src/kit/hd3d-gpu.js');
  const { MeshStandardMaterial } = await import('three');
  const { float } = await import('three/tsl');
  let target = { textures: [] };
  const r = { shadowMap: {}, getRenderTarget: () => target, _getShadowNodes(m) { return { colorNode: m.map || m.colorNode ? 'colour' : null, depthNode: 'depth', positionNode: 'place' }; } };
  plainShadows(r); plainShadows(r);
  const plain = new MeshStandardMaterial({ map: { isTexture: true } });
  const a = r._getShadowNodes(plain), b = r._getShadowNodes(new MeshStandardMaterial({ map: { isTexture: true } }));
  assert.equal(a.colorNode, null, 'a plain caster draws no colour into a depth-only shadow map');
  assert.equal(a.depthNode, 'depth', 'and keeps its own depth'); assert.equal(a.positionNode, 'place', 'and its own place (wind, bones)');
  assert.notEqual(a, b, 'each caster keeps its own nodes'); assert.equal(r._getShadowNodes(plain).colorNode, null);
  const cut = new MeshStandardMaterial({ map: { isTexture: true }, alphaTest: .5 });
  assert.equal(r._getShadowNodes(cut).colorNode, 'colour', 'a leaf cut out by alphaTest keeps its holes in the shadow');
  const hashed = new MeshStandardMaterial({ map: { isTexture: true } }); hashed.alphaHash = true;
  assert.equal(r._getShadowNodes(hashed).colorNode, 'colour', 'so does alphaHash');
  const masked = new MeshStandardMaterial({ map: { isTexture: true } }); masked.maskShadowNode = float(1);
  assert.equal(r._getShadowNodes(masked).colorNode, 'colour', 'and a mask node');
  const holed = new MeshStandardMaterial({ map: { isTexture: true } }); holed.gsShadowHoles = true;
  assert.equal(r._getShadowNodes(holed).colorNode, 'colour', 'and a look that throws pixels away itself (a holed car window)');
  target = { textures: [{}] };
  assert.equal(r._getShadowNodes(plain).colorNode, 'colour', 'a shadow map that keeps colour (coloured shadows) gets it');
  target = { textures: [] }; r.shadowMap.transmitted = true;
  assert.equal(r._getShadowNodes(plain).colorNode, 'colour', 'so does a shadow through glass'); r.shadowMap.transmitted = false;
  SHADOW_LOOK.on = true;
  assert.equal(r._getShadowNodes(plain).colorNode, 'colour', 'HD.shadowLook: three\'s own, to compare'); SHADOW_LOOK.on = false;
  console.log('shadows: one plain shadow shader for casters that cut no holes ok');
}

// light carried on under real skin (skinStage): the spread's weights, from d'Eon and Luebke's measured profile. Each colour's light is all
// kept (its weights sum to 1); red goes furthest, blue hardly leaves the pixel (millimetres in skin, as measured)
{
  const { skinKernel } = await import('../../src/kit/hd3d-gpu.js'), K = skinKernel();
  for (let c = 0; c < 3; c++) assert.ok(Math.abs(K.reduce((a, [r, w]) => a + w[c] * (r ? 2 : 1), 0) - 1) < 1e-9, 'all of each colour kept');
  const reach = c => K.reduce((a, [r, w]) => a + 2 * r * w[c], 0), [R, G, B] = [0, 1, 2].map(reach);
  assert.ok(R > .5 && R > G * 3 && G > B && B < .1, `how far each colour is carried on average: red ${R.toFixed(2)} mm, green ${G.toFixed(2)}, blue ${B.toFixed(2)}`);
  assert.ok(K[0][1][2] > .6 && K[0][1][0] < .45 && K.every(([, w]) => w.every(x => x >= 0)), 'most of the blue stays in its own pixel, less than half the red');
  console.log(`skin: light carried under it, red ${R.toFixed(2)} mm, green ${G.toFixed(2)}, blue ${B.toFixed(2)} on average ok`);
}

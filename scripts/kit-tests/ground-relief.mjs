// Kit test part "ground-relief": node scripts/kit-test.mjs ground-relief   (every part: npm run kit-test)
import assert from 'node:assert/strict';

// real bumps on the ground near the camera (ground-relief.js): the rings' plan keeps the land out of sight, the rings
// line up with each other, the land's height is read from the triangle its mesh draws, and a Land makes, moves and lets
// go of its rings by itself
{
  globalThis.HTMLCanvasElement ??= class {}; globalThis.Image ??= class {};
  const THREE = await import('three'), { ringPlan, ringsAt, landHeightAt, RING_TIERS, DEEPEST } = await import('../../src/kit/ground-relief.js');
  const { Land, looks, groundDetail } = await import('../../src/kit/outdoors.js'), { looksOf } = await import('../../src/kit/looks.js'), { HD } = await import('../../src/kit/hd3d.js');

  // the plan, for a fine land and a coarse one (Long Shadow's squares are 5 m), at every quality
  for (const cell of [1.25, 5]) for (let q = 1; q < RING_TIERS.length; q++) {
    const P = ringPlan(cell, RING_TIERS[q]), last = P.s0 * 2 ** (P.levels - 1);
    assert.ok(P.sinkIn >= P.fadeOut + cell, `bumps only where the land under them is lowered whole (cell ${cell}, quality ${q})`);
    assert.ok(P.cover >= P.sinkOut + cell, `the rings reach past every triangle the land lowers (cell ${cell}, quality ${q}): ${P.cover.toFixed(1)} m against ${(P.sinkOut + cell).toFixed(1)}`);
    assert.ok((P.n / 2 - 1) * last / 2 < P.sinkOut + cell + cell * .25 + .5, 'no more rings than that takes');
    assert.equal(P.tris, P.levels * P.n * P.n * 2);
    assert.ok(P.tris <= 60000, `a phone's budget: ${P.tris} triangles at quality ${q}`);
  }
  const plan = ringPlan(5, RING_TIERS[2]);
  assert.ok(plan.levels === 6 && plan.tris === 49152, 'high quality over 5 m squares: six rings, ' + plan.tris + ' triangles');

  // the rings round any camera: each centred on a grid of twice its spacing near the camera; the ring inside it ends on
  // its grid lines and inside it, so every other point of the inner ring's edge is one of its points
  for (let k = 0; k < 400; k++) {
    const x = (Math.sin(k * 12.9898) * 43758.5453 % 1) * 300, z = (Math.sin(k * 78.233) * 12345.678 % 1) * 300, R = ringsAt(x, z, plan);
    R.forEach((r, l) => {
      assert.ok(Math.abs(r.x / (2 * r.s) - Math.round(r.x / (2 * r.s))) < 1e-9 && Math.abs(r.x - x) <= r.s + 1e-9 && Math.abs(r.z - z) <= r.s + 1e-9, 'a ring on its own grid, round the camera');
      if (!l) return;
      const inner = R[l - 1];
      for (const e of [inner.x - inner.half, inner.x + inner.half, inner.z - inner.half, inner.z + inner.half]) assert.ok(Math.abs(e / r.s - Math.round(e / r.s)) < 1e-6, 'the inner ring ends on a grid line');
      assert.ok(Math.abs(inner.x - r.x) + inner.half <= r.half * .7 + 1e-9 && Math.abs(inner.z - r.z) + inner.half <= r.half * .7 + 1e-9, 'and well inside, before its points start to slide');
    });
  }

  // the land's height where its mesh draws it: the triangle under the point, not a blend of the square's four corners
  {
    const land = new Land({ kind: (x, z) => 3 * Math.sin(x * .13) * Math.cos(z * .11) + .02 * x * z, size: 60, segments: 12 });
    land.object.updateMatrixWorld(true);
    const ray = new THREE.Raycaster(), down = new THREE.Vector3(0, -1, 0); let worst = 0, blend = 0;
    for (let k = 0; k < 300; k++) {
      const x = -29 + (k * 37 % 580) / 10, z = -29 + (k * 53 % 580) / 10;
      ray.set(new THREE.Vector3(x, 100, z), down); const hit = ray.intersectObject(land.mesh)[0];
      worst = Math.max(worst, Math.abs(hit.point.y - landHeightAt(land.z, land.segments, land.size, x, z)));
      blend = Math.max(blend, Math.abs(hit.point.y - land.height0(x, z)));
    }
    assert.ok(worst < 1e-4, 'the height read as the mesh draws it: ' + worst.toExponential(2));
    assert.ok(blend > .01, 'which a blend of the four corners is not (' + blend.toFixed(3) + ' m off)');
  }

  // a Land with looks.ground lays its rings by itself, round the camera, by quality
  {
    const tex = groundDetail(), m = new THREE.MeshStandardMaterial({ normalMap: tex.normal.clone() }); looks.ground(m, { detail: tex.detail, roads: [[0, -50, 0, 50]] });
    const land = new Land({ kind: (x, z) => Math.sin(x * .05) * 2, size: 120, segments: 48, material: m });
    assert.ok(looksOf(m).includes('sink') && land.sink.u.gsSink.value.w === 0, 'the land is ready to be lowered before it is first drawn, and not lowered yet');
    land.masks(() => [0, 0, 1, 0]);
    const was = { force: HD.force, g: HD.groundRelief }; HD.force = 2;
    const cam = new THREE.PerspectiveCamera(); cam.position.set(3, land.height(3, 4) + 1.7, 4); cam.lookAt(3, 0, 20); cam.updateMatrixWorld(true);
    land.update(.016, cam);
    const r = land.relief;
    assert.ok(r && r.level === 2 && r.rings.length === r.plan.levels && r.group.parent === land.object && r.group.visible, 'high quality: the rings are made and shown');
    assert.ok(r.rings.every(o => o.frustumCulled === false && !o.castShadow && o.userData.detail === false && looksOf(o.material).join() === 'ground,relief'), 'each ring drawn with the land\'s look and its own, never culled, clustered or casting');
    // Both draws use the same point on the ground. The land comes from the drawing matrices,
    // whereas the grid supplied to the relief shader is already in world metres.
    const { ORIGIN_U } = await import('../../src/kit/origin.js');
    const patched = material => {
      const shader = { ...THREE.ShaderLib.standard, uniforms: {} };
      material.onBeforeCompile(shader, {});
      return shader;
    };
    const base = patched(m), ring = patched(r.rings[0].material);
    assert.equal(base.uniforms.gsOrigin, ORIGIN_U);
    assert.match(base.vertexShader, /gsSkW\.xz \+ gsOrigin\.xz - gsSink\.xy/);
    assert.match(ring.vertexShader, /lkGroundDepth\(vec3\(xz\.x, b\.x, xz\.y\), mk,/);
    assert.equal(land.sink.u.gsSink.value.w > DEEPEST, true, 'the land lowered further than the deepest bump');
    const P = r.shared.gsRgP.value; assert.ok(P.y > 4 && P.y < 8.5 && Math.abs(P.x - 3) < .01, 'the middle a little ahead of the camera, where it looks: ' + P.x.toFixed(2) + ', ' + P.y.toFixed(2));
    const c0 = r.rings[0].userData.gsRing, c1 = r.rings[1].userData.gsRing;
    assert.ok(Math.abs(c0.c.x - P.x) <= c0.c.z + 1e-9 && c1.i.x === c0.c.x && Math.abs(c1.i.z - c0.c.z * r.plan.n / 2) < 1e-9 && c1.i.w === 1 && c0.i.w === 0, 'each ring knows the one inside it');
    // its picture of the land: heights and normals at the grid's points, the masks
    const D = r.landTex.image.data, w = land.segments + 1, i = 20 * w + 31, x = -60 + 31 * 2.5, z = -60 + 20 * 2.5;
    assert.ok(Math.abs(D[i * 4] - land.height0(x, z)) < 1e-5 && D[i * 4 + 3] === 1, 'its heights are the land\'s');
    const nl = land.normal(x, z); assert.ok(Math.abs(D[i * 4 + 1] - nl.x) < .02 && Math.abs(D[i * 4 + 2] - nl.z) < .02, 'and its normals');
    assert.ok(r.maskTex.image.data[i * 4 + 2] === 255 && r.shared.gsRgN.value.z === 1, 'the masks go with it');
    // the uvs as sums of x and z: the same as the land's own at a point of its grid
    const uv = land.mesh.geometry.attributes.uv, uu = r.uvU.x * x + r.uvU.y * z + r.uvU.z, vv = r.uvV.x * x + r.uvV.y * z + r.uvV.z;
    assert.ok(Math.abs(uu - uv.getX(i)) < 1e-5 && Math.abs(vv - uv.getY(i)) < 1e-5, 'its uvs are the land\'s');
    // flatten() reads the land again
    land.flatten(x, z, 6, 9); assert.ok(Math.abs(r.landTex.image.data[i * 4] - 9) < 1e-4, 'flatten() is read again');
    // far above the ground: none, and the land not lowered
    cam.position.y += 40; land.update(.016, cam); assert.ok(!r.group.visible && land.sink.u.gsSink.value.w === 0, 'none from high up');
    cam.position.y -= 40; land.update(.016, cam); assert.ok(r.group.visible, 'back again');
    // another quality remakes them; none on low, or with it off, or on a land that asks for none
    HD.force = 1; land.update(.016, cam); assert.ok(land.relief !== r && land.relief.level === 1 && !r.group.parent, 'medium: made again, the old let go');
    HD.force = 0; land.update(.016, cam); assert.ok(!land.relief && land.sink.u.gsSink.value.w === 0, 'low: none');
    HD.force = 2; HD.groundRelief = false; land.update(.016, cam); assert.ok(!land.relief, 'HD.groundRelief = false: none');
    HD.groundRelief = true; land.bumps = false; land.update(.016, cam); assert.ok(!land.relief, 'land.bumps = false: none');
    land.bumps = true; land.update(.016, cam); assert.ok(land.relief); land.dispose(); assert.ok(!land.relief, 'let go with the land');
    // a land without looks.ground gets none, and its material is left alone
    const plain = new Land({ size: 40, segments: 8 }); plain.update(.016, cam);
    assert.ok(!plain.relief && !looksOf(plain.mesh.material).includes('sink'), 'a plain land: none, its material as it was');
    HD.force = was.force; HD.groundRelief = was.g;
  }
}

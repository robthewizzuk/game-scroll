// Kit test part "looks": node scripts/kit-test.mjs looks   (every part: npm run kit-test)
import assert from 'node:assert/strict';

// looks on WebGPU: three keys a classic material's shader there by its settings, so material.gsGpuKey tells
// two materials with one look apart by whose { value } objects they hold (they shared the first one's)
{
  const { lookPatch, lookCopy, lookSpec, looksOf } = await import('../../src/kit/looks.js');
  const { MeshStandardMaterial, MeshBasicMaterial } = await import('three');
  const shared = { value: 1 }, A = new MeshStandardMaterial(), B = new MeshStandardMaterial(), C = new MeshStandardMaterial(), D = new MeshStandardMaterial();
  lookPatch(A, 'testLook', { uniforms: { k: shared, own: { value: 2 } } });
  lookPatch(B, 'testLook', { uniforms: { k: shared, own: { value: 2 } } });
  assert.ok(A.gsGpuKey && B.gsGpuKey && A.gsGpuKey !== B.gsGpuKey, 'the same look with its own numbers: a shader each on WebGPU');
  const both = { uniforms: { k: shared } };
  lookPatch(C, 'testLook', both); lookPatch(D, 'testLook', both);
  assert.equal(C.gsGpuKey, D.gsGpuKey, 'the same look reading the same numbers: one shader');
  const before = A.gsGpuKey; lookPatch(A, 'testLook2', { uniforms: {} });
  assert.ok(A.gsGpuKey.startsWith(before) && A.gsGpuKey !== before, 'a second look adds to the key');
  const E = new MeshBasicMaterial(), F = new MeshBasicMaterial();
  lookPatch(E, 'testShared', { uniforms: { a: { value: 1 } }, gpuShared: true }); lookPatch(F, 'testShared', { uniforms: { a: { value: 2 } }, gpuShared: true });
  assert.ok(E.gsGpuKey === undefined && F.gsGpuKey === undefined, 'a look that reads from the material being drawn shares one shader (3D text)');
  assert.ok(B.customProgramCacheKey() === C.customProgramCacheKey(), 'WebGL still shares one program between them (its numbers are uniforms there)');
  const G = new MeshBasicMaterial(), H = new MeshBasicMaterial(), I = new MeshBasicMaterial();
  lookPatch(G, 'testShape', { uniforms: { a: { value: 1 } }, gpuKey: 'see' }); lookPatch(H, 'testShape', { uniforms: { a: { value: 2 } }, gpuKey: 'see' }); lookPatch(I, 'testShape', { uniforms: { a: { value: 2 } }, gpuKey: 'solid' });
  assert.ok(G.gsGpuKey === H.gsGpuKey && G.gsGpuKey !== I.gsGpuKey, 'a look of a few shapes that reads its numbers from the material being drawn: one shader a shape');
  // a material's copy for a word ('a haunted tree' greys its leaves): three's clone() kept the look's name but not its
  // settings, and WebGPU drew the copied leaves from nothing (it read lookSpec(copy, 'leaves'): undefined)
  const leafSpec = { uniforms: { lkTime: { value: 0 } } }, L0 = new MeshStandardMaterial(); lookPatch(L0, 'testLeaves', leafSpec);
  const L2 = lookCopy(L0, Object.assign(L0.clone(), { userData: { ...L0.userData } }));
  assert.ok(lookSpec(L2, 'testLeaves') === leafSpec && looksOf(L2).join() === 'testLeaves' && looksOf(L0) !== looksOf(L2) && L2.gsGpuKey === L0.gsGpuKey && L2.onBeforeCompile !== MeshStandardMaterial.prototype.onBeforeCompile,
    "a material's copy keeps its looks: their settings for WebGPU, its own list of them and the shader edits");
  // a car's paint and glass: one shader for every car (their numbers go with the material: models/vehicle-gpu.js)
  const { carPaint, carGlass, ownLook, lookOf } = await import('../../src/kit/models/vehicle-looks.js');
  const P1 = new MeshStandardMaterial(), P2 = new MeshStandardMaterial(), L1 = new MeshStandardMaterial(), W1 = new MeshStandardMaterial(), W2 = new MeshStandardMaterial();
  const U1 = carPaint(P1, { dirt: .5, seed: 1 }), U2 = carPaint(P2, { dirt: .1, seed: 2, size: [3, 1.2, .2] });
  carGlass(W1, { see: .4, seed: 1 }); carGlass(W2, { see: .3, seed: 2 }); carGlass(L1, { see: -1 });
  assert.equal(P1.gsGpuKey, P2.gsGpuKey, "two cars' paint: one shader on WebGPU");
  assert.ok(W1.gsGpuKey === W2.gsGpuKey && W1.gsGpuKey !== L1.gsGpuKey, "glass: one shader for every car's windows, another for lamps");
  assert.ok(P1.userData.gsCarPaint === U1 && P2.userData.gsCarPaint === U2 && W1.userData.gsCarGlass === lookOf(W1), 'each material carries its own numbers for the shader to read');
  const P3 = ownLook(P1);
  assert.ok(P3.userData.gsCarPaint === lookOf(P3) && P3.userData.gsCarPaint !== U1 && P3.gsGpuKey === P1.gsGpuKey, "a car's own copy of its paint (dirt, dents) carries its own numbers and still shares the shader");
  console.log('looks on WebGPU: a key for each material that holds its own numbers ok');
}

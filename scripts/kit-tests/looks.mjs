// Kit test part "looks": node scripts/kit-test.mjs looks   (every part: npm run kit-test)
import assert from 'node:assert/strict';

// looks on WebGPU: three keys a classic material's shader there by its settings, so material.gsGpuKey tells
// two materials with one look apart by whose { value } objects they hold (they shared the first one's)
{
  const { lookPatch } = await import('../../src/kit/looks.js');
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
  console.log('looks on WebGPU: a key for each material that holds its own numbers ok');
}

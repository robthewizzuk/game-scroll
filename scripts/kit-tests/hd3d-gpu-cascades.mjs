// Kit test part "hd3d-gpu-cascades": node scripts/kit-test.mjs hd3d-gpu-cascades   (every part: npm run kit-test)
// Screen-space radiance cascades (v.liveBounce = 'cascades'): the sizes a picture makes. What it draws is checked in the
// browser: node scripts/detail-test.cjs --page cascades --webgpu.
import assert from 'node:assert/strict';

const { cascadeSizes, CascadesNode, CASCADES, D0, SPACING } = await import('../../src/kit/hd3d-gpu-cascades.js');
{
  const S = cascadeSizes(544, 860);
  assert.equal(S.cascades.length, CASCADES);
  assert.deepEqual(S.cascades[0].probes, [68, 108], 'cascade 0: a probe every SPACING pixels, rounded up');
  for (let i = 0; i < CASCADES; i++) {
    const c = S.cascades[i];
    assert.equal(c.dirs, D0 * 2 ** i, 'each cascade looks four times as many ways (twice each way of its map)');
    assert.equal(c.spacing, SPACING * 2 ** i, 'with probes twice as far apart');
    assert.deepEqual(c.atlas, [c.probes[0] * c.dirs, c.probes[1] * c.dirs], 'a probe\'s directions side by side in its picture');
    if (i) {
      assert.equal(c.from, S.cascades[i - 1].to, 'each stretch of a ray starts where the one below ends');
      assert.equal(c.to - c.from, 4 * (S.cascades[i - 1].to - S.cascades[i - 1].from), 'four times as long');
      for (const k of [0, 1]) assert.ok(c.probes[k] * 2 >= S.cascades[i - 1].probes[k], 'the cascade above covers the screen the one below does');
    }
  }
  // every cascade about the same work: the rays (texels) a cascade stay within a tenth of cascade 0's
  const r0 = S.cascades[0].atlas[0] * S.cascades[0].atlas[1];
  for (const c of S.cascades) assert.ok(Math.abs(c.atlas[0] * c.atlas[1] - r0) / r0 < .1, `cascade work ${c.atlas} against ${S.cascades[0].atlas}`);
  assert.deepEqual(S.pyramid, [[272, 430], [136, 215], [68, 108], [34, 54]], 'the lit picture halved for each cascade further out');
  assert.equal(S.probes, 68 * 108);
}
{
  // odd sizes and a tiny picture still give whole probes, and a spacing under 2 is taken as 2
  const S = cascadeSizes(241, 3, 8);
  assert.deepEqual(S.cascades[0].probes, [31, 1]); assert.deepEqual(S.cascades[CASCADES - 1].probes, [4, 1]);
  assert.equal(cascadeSizes(100, 100, 1).cascades[0].spacing, 2);
  // fewer probes, less work: spacing 12 on the Fold's picture about (8/12)^2 of spacing 8's rays
  const a = cascadeSizes(544, 860, 8).rays, b = cascadeSizes(544, 860, 12).rays;
  assert.ok(b < a * .5 && b > a * .4, `${b} against ${a}`);
}
{
  // Exercise real Three nodes and texture resizes, with a recording renderer instead of a device.
  const { PerspectiveCamera, HalfFloatType, LinearFilter } = await import('three/webgpu');
  const { vec4 } = await import('three/tsl');
  const image = {}, input = { build() {}, sample: () => vec4(0), value: { image } };
  const node = new CascadesNode(input, input, input, new PerspectiveCamera());
  node.setup({ getSharedContext: () => ({}) });
  const calls = [];
  const renderer = new Proxy({
    render: quad => calls.push(quad.material.name),
    compute: jobs => calls.push(jobs),
  }, { get: (r, key) => r[key] ?? (() => {}) });
  const jobs = node.jobs;
  assert.equal(jobs.gsPart, 'bounce light', 'the chip timer must include the whole batch');
  assert.ok(node.atl.every(t => t.isStorageTexture && t.type === HalfFloatType && t.magFilter === LinearFilter));
  for (const [width, height, spacing] of [[240, 320, 8], [241, 321, 8], [544, 860, 11], [544, 860, 16], [240, 320, 8]]) {
    Object.assign(image, { width, height }); node.spacing = spacing; calls.length = 0;
    node.updateBefore({ renderer });
    const s = cascadeSizes(width, height, spacing);
    assert.equal(calls.length, CASCADES + 1, 'one colour pass per level then one compute pass');
    assert.equal(calls.at(-1), jobs, 'reuse the same jobs across resizes and effect steps');
    assert.deepEqual(jobs.slice(0, CASCADES).map(j => j.name), ['Cascade 3', 'Cascade 2', 'Cascade 1', 'Cascade 0']);
    assert.deepEqual(jobs.slice(0, CASCADES).map(j => j.count), s.cascades.map(c => c.atlas[0] * c.atlas[1]).reverse());
    assert.deepEqual(jobs.slice(CASCADES).map(j => j.count), Array(5).fill(s.probes), 'gather and all four smoothing steps');
  }
  let disposed = 0;
  for (const j of jobs) j.addEventListener('dispose', () => disposed++);
  node.dispose();
  assert.equal(disposed, jobs.length);
}
console.log('gs.hd screen-space radiance cascades: sizes, batch order, timing attribution, reuse and disposal ok');

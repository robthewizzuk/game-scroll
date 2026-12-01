// Kit test part "hd3d-gpu-cascades": node scripts/kit-test.mjs hd3d-gpu-cascades   (every part: npm run kit-test)
// Screen-space radiance cascades (v.liveBounce = 'cascades'): the sizes a picture makes. What it draws is checked in the
// browser: node scripts/detail-test.cjs --page cascades --webgpu.
import assert from 'node:assert/strict';

const { cascadeSizes, CASCADES, D0, SPACING } = await import('../../src/kit/hd3d-gpu-cascades.js');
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
console.log('gs.hd screen-space radiance cascades: sizes ok');

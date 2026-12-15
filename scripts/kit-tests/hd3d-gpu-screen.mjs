// Numeric budgets and lifetime. The pictures and GPU timings are exercised
// in scripts/detail-test/{ssgi,bounce,spread}.html on actual renderers.
import assert from 'node:assert/strict';
import { Matrix3, PerspectiveCamera } from 'three/webgpu';
import { ScreenBounce, screenBudget } from '../../src/kit/hd3d-gpu-screen.js';
import { SpreadFrame, SpreadNode } from '../../src/kit/hd3d-gpu-spread.js';
import { TracedBounce, bounceTurn } from '../../src/kit/hd3d-gpu-bounce.js';
import { probeBudget } from '../../src/kit/hd3d.js';

assert.deepEqual(screenBudget(240, 320), { w: 60, h: 80, taps: 5, samples: 24000, bytes: 153600 });
assert.deepEqual(screenBudget(240, 320, 1, false), { w: 60, h: 80, taps: 32, samples: 153600, bytes: 76800 });
for (const [width, height] of [[1, 1], [240, 320], [390, 760], [1080, 2340], [4096, 4096], [8000, 4]]) {
  const full = screenBudget(width, height);
  assert.deepEqual(screenBudget(width, height, NaN), full);
  assert.deepEqual(screenBudget(width, height, 10), full);
  assert.ok(full.w > 0 && full.h > 0 && full.w <= 256 && full.h <= 256);
  assert.ok(full.samples <= 5 * 256 ** 2 && full.bytes <= 2 * 1024 ** 2);
  const half = screenBudget(width, height, .5);
  const mid = screenBudget(width, height, .7);
  assert.ok(half.samples <= mid.samples && mid.samples <= full.samples);
  assert.deepEqual(half, screenBudget(width, height, 0));
  assert.deepEqual(screenBudget(height, width), { ...full, w: full.h, h: full.w });
}

const disposals = items => {
  const seen = new Set();
  for (const o of items) o.addEventListener('dispose', () => seen.add(o));
  return () => assert.equal(seen.size, items.length, 'each owned resource released');
};
for (const temporal of [true, false]) {
  const frames = temporal ? new SpreadFrame() : null;
  const screen = new ScreenBounce(null, null, null, new PerspectiveCamera(), frames);
  const spread = temporal ? new SpreadNode(screen.out, null, frames, { screen, wide: true }) : null;
  const disposed = disposals([screen.light, screen.scratch, ...(spread ? [spread.rt, spread.hist, spread.mat] : [])]);
  if (spread) assert.equal(spread.anchor.value, screen.scratch.texture);
  spread?.dispose(); screen.dispose(); disposed();
}

assert.deepEqual(probeBudget({}), { rays: 64, batch: 96 });
assert.deepEqual(probeBudget({}, true), { rays: 32, batch: 48 });
assert.deepEqual(probeBudget({ rays: 16, batch: 16 }, true), { rays: 16, batch: 16 });
assert.deepEqual(probeBudget({ rays: Infinity, batch: NaN }, true), { rays: 32, batch: 48 });
assert.deepEqual(probeBudget({ rays: 101.8, batch: -1 }), { rays: 102, batch: 1 });
assert.deepEqual(probeBudget({ rays: 1e5, batch: 1e5 }), { rays: 512, batch: 2048 });
const m = new Matrix3(), eye = new Matrix3();
for (const stride of [1, 4, 8, 20]) {
  let sum = 0;
  for (let f = 0; f < 512; f++) {
    bounceTurn(m, f * stride);
    assert.deepEqual(m, bounceTurn(new Matrix3(), f * stride), 'frame-specific reproducible directions');
    assert.ok(Math.abs(m.determinant() - 1) < 1e-9, 'preserves orientation');
    m.clone().transpose().multiply(m).elements.forEach((x, i) => assert.ok(Math.abs(x - eye.elements[i]) < 1e-9));
    sum += m.elements[4];
  }
  assert.ok(Math.abs(sum / 512) < .08, 'no sustained vertical bias for a probe sampled every ' + stride + ' frames');
}
const grid = new TracedBounce(null, { resolution: { x: 2, y: 2, z: 2 } });
const disposed = disposals([grid.rays, ...grid.store]);
assert.equal(grid.B, 8);
assert.equal(grid.frame({ ready: true, level: {}, info: { builds: 0 }, U: { nb: { value: 0 } } }, null, null, null, {}), false);
assert.equal(grid.frames, 0, 'an empty worker result cannot warm the grid');
grid.dispose(); disposed();

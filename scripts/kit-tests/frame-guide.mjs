// node scripts/kit-test.mjs frame-guide
import assert from 'node:assert/strict';
import { FrameGuide, Camera2D } from '../../src/kit/camera2d.js';

const guide = new FrameGuide(360, 640, {
  margin: 10, score: { x: 146, y: 10, w: 68, h: 28, bottom: 38 },
  thumbs: [{ x: 50, y: 550, r: 42 }, { x: 270, y: 480, w: 80, h: 120 }],
});
assert.deepEqual(guide.safe, { x: 10, y: 48, w: 340, h: 422 });
assert.ok(guide.contains({ x: 10, y: 48 }));
assert.ok(!guide.contains({ x: 15, y: 50, r: 6 }));
const camera = new Camera2D(360, 640);
const world = [{ x: -90, y: 10, r: 30 }, { x: 500, y: 80, w: 60, h: 180 }];
const plan = guide.frame(world);
assert.ok(plan.fits);
camera.zoomIn(plan.zoom, 0).snap(plan.x, plan.y);
for (const p of [{ x: -120, y: -20 }, { x: 560, y: 260 }]) {
  const screen = camera.toScreen(p.x, p.y);
  assert.ok(guide.contains(screen));
  assert.deepEqual(camera.toWorld(screen.x, screen.y), p);
}
assert.equal(guide.frame(world, { minZoom: .8 }).fits, false);
assert.equal(guide.frame([{ x: 50, y: 80 }]).zoom, 1);
const drawn = [];
guide.draw({ save() {}, restore() {}, strokeRect(...args) { drawn.push(args); } }, [{ x: 2, y: 2 }]);
assert.equal(drawn.length, 5);
guide.layout(640, 360, { thumbs: [{ x: 0, y: 0, w: 640, h: 360 }] });
assert.equal(guide.frame(world), null);
assert.equal(guide.contains({ x: 8, y: 8 }), false);
guide.layout(640, 360);
assert.deepEqual(guide.safe, { x: 8, y: 8, w: 624, h: 344 });

// Compare against an independent exhaustive grid search, including overlapping controls.
let seed = 41;
const rnd = n => (seed = seed * 48271 % 2147483647) % n;
for (let i = 0; i < 64; i++) {
  const w = 9, h = 7;
  const thumbs = Array.from({ length: 3 }, () => ({ x: rnd(9), y: rnd(7), w: 1 + rnd(4), h: 1 + rnd(4) }));
  let best = 0;
  for (let x = 0; x < w; x++) for (let y = 0; y < h; y++) for (let r = x + 1; r <= w; r++) for (let d = y + 1; d <= h; d++) {
    if (!thumbs.some(p => p.x < r && p.y < d && p.x + p.w > x && p.y + p.h > y)) best = Math.max(best, (r - x) * (d - y));
  }
  guide.layout(w, h, { margin: 0, thumbs });
  assert.equal(guide.safe.w * guide.safe.h, best);
}
console.log('camera: largest clear framing rectangle, overlaps, fold, zoom, score, thumb zones and projected subjects ok');

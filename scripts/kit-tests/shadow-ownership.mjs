// A renderer serves many cards. Stand-in targets and copy pipelines have
// renderer lifetimes, real shadow maps are owned by individual scenes.
import assert from 'node:assert/strict';
import { DepthTexture, NearestFilter, LinearFilter, RenderTarget, Scene } from 'three';
import { shadowOps } from '../../src/kit/hd3d-gpu.js';

let target = null;
const built = new Set(), draws = [], disposed = [];
const ops = shadowOps({
  autoClear: true, initRenderTarget: t => built.add(t),
  getRenderTarget: () => target, setRenderTarget: t => { target = t; },
  render(m) { assert.ok(target); draws.push(m.material); },
});
const map = (filter = NearestFilter) => {
  const t = new RenderTarget(16, 16);
  t.depthTexture = new DepthTexture(16, 16);
  t.depthTexture.minFilter = t.depthTexture.magFilter = filter;
  return t;
};

const a = new Scene(), b = new Scene(), ma = map(), mb = map(LinearFilter), out = map();
ops.scene = a;
ops.release(a);
for (let i = 0; i < 20; i++) ops.ahead({ shadow: { map: map() } });
assert.equal(built.size, 3);
for (const t of built) assert.deepEqual([t.width, t.height], [4, 4]);
const spares = new Set(draws);
assert.equal(spares.size, 3, 'repeating a warmup reuses both filters and far fill');
function copy(scene, src) {
  ops.scene = scene;
  ops.copy(null, src, out, [[0, 0, 1, 1]], 16);
  assert.equal(target, null);
  const m = draws.at(-1);
  assert.equal(m.gsSrc.value, src.depthTexture);
  m.addEventListener('dispose', e => disposed.push(e.target));
  return m;
}
const first = copy(a, ma), second = copy(b, mb);
assert.ok(spares.has(first) && spares.has(second) && first !== second);
ops.release(a);
ops.release(a);
assert.deepEqual(disposed, [first]);
assert.equal(copy(b, mb), second);
assert.notEqual(copy(a, ma), first);
ops.release(b);
assert.equal(disposed[1], second);
ops.release(a);
assert.equal(disposed.length, 4); // one listener for each copy() call
for (const t of [...built, ma, mb, out]) t.dispose();

// node scripts/kit-test.mjs toon3d-release
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { drawGame, ownedBy, release } from '../../src/kit/cleanup.js';
import { Color, WebGLRenderTarget, Mesh, MeshBasicMaterial, BoxGeometry } from 'three';

// The kit gets a controllable graphics device. Use the real Three lights,
// geometries, targets, events and camera, including its dispose semantics.
const kit = new URL('../../src/kit/toon3d.js', import.meta.url).href;
const stubs = {
  './renderer.js': 'export const makeRenderer = () => globalThis.gl',
  './gpu.js': `export const consoleGPU = () => globalThis.gpu, consoleWait = () => null,
    prepareConsoleGPU = () => {}, gpuMending = () => false, copyFrame = (r, c) => c.drawImage(r.domElement)`,
};
const hook = registerHooks({
  resolve(spec, ctx, next) {
    if (ctx.parentURL === kit && Object.hasOwn(stubs, spec))
      return { url: 'data:text/javascript,' + encodeURIComponent(stubs[spec]), shortCircuit: true };
    return next(spec, ctx);
  },
});
const { View, G, flat, toon, part, TOON } = await import('../../src/kit/toon3d.js');
hook.deregister();
TOON.shadows = true;
globalThis.document = { createElement: () => ({}) };
const c = {
  stack: 0, canvas: { width: 160, height: 160 },
  save() { this.stack++; }, restore() { this.stack--; },
  drawImage() { if (this.badCopy) throw Error('copy'); },
};
const gl = globalThis.gl = {
  domElement: c.canvas, autoClear: true, shadowMap: { autoUpdate: true },
  color: new Color(0x552266), alpha: .3, calls: 0,
  setPixelRatio() {}, setSize() {}, clear() {},
  setClearColor(color, alpha) { this.color.set(color); this.alpha = alpha; },
  getClearColor(color) { return color.copy(this.color); }, getClearAlpha() { return this.alpha; },
  setRenderTarget(rt) { this.rt = rt; },
  render() { if (++this.calls === this.fail) throw Error('draw'); },
};

// Same colour requested with different depth options must not depend on
// the order in which two cards visited the material cache.
for (const alpha of [.5, 1]) {
  const a = flat('#443322', alpha, { depthWrite: true });
  const b = flat('#443322', alpha, { depthWrite: false });
  assert.equal(a.depthWrite, true); assert.equal(b.depthWrite, false);
  assert.equal(flat('#443322', alpha), alpha === 1 ? a : b);
}

const v = new View({ retro: 'chunky', fog: ['#002030', 3, 6] }).board(160, 160);
const { background, fog } = v.scene;
const read = () => [gl.shadowMap.autoUpdate, gl.autoClear, gl.rt, gl.color.getHex(), gl.alpha, c.stack];
const clean = [true, true, null, 0x552266, .3, 0];
const game = { draw(ctx) { v.render(ctx); } };
const cardA = { game }, cardB = { game };
const render = card => drawGame(card, c, 0);
for (const fail of [1, 2, 3, 'copy']) {
  gl.fail = fail; gl.calls = 0; c.badCopy = fail === 'copy';
  assert.throws(() => render(cardA), fail === 'copy' ? /copy/ : /draw/);
  assert.equal(v.scene.fog, fog); assert.equal(v.scene.background, background);
  assert.equal(v.scene.overrideMaterial, null); assert.ok(v.cam.layers.isEnabled(1));
  assert.deepEqual(read(), clean, 'failure at pass ' + fail + ' restores the shared renderer');
  gl.fail = c.badCopy = false; gl.calls = 0;
  render(cardA);
  assert.equal(gl.calls, 3); assert.deepEqual(read(), clean);
}

// A module-scoped Console view can be used by two cards at once and
// survive to be drawn again. Both renderer-specific shadows are private.
const fan = v.frame().fan([[0, 0], [8, 0], [1, 6]], '#00aaff');
const prefab = new Mesh(new BoxGeometry(), new MeshBasicMaterial());
const paint = toon('#667799'), stone = flat('#8899aa');
v.add(prefab, part(G.box, paint), part(G.disc, stone));
const disposeCount = resource => {
  let count = 0;
  resource.addEventListener('dispose', () => count++);
  return () => count;
};
const neverDrawn = {}, preview = ownedBy(neverDrawn, () => new View());
const previewReleased = disposeCount(preview.catcher.material);
release(neverDrawn);
assert.equal(previewReleased(), 1, 'the host can drop a preview before its first draw');
const shared = [G.box, G.plane, paint, paint.gradientMap, stone, prefab.geometry, prefab.material].map(disposeCount);
const local = [fan.geometry, fan.material, v.catcher.material].map(disposeCount);
const makeTarget = () => new WebGLRenderTarget(4, 4);
const old = v.shades.gl;
const countGL = disposeCount(old.map = makeTarget()), countPass = disposeCount(old.mapPass = makeTarget());
const ro = { scene: v.scene, dispose() { this.gone = true; } };
const other = { scene: new View().scene, dispose() { this.gone = true; } };
const r = { _objects: { _renderObjects: new Set([ro, other]) } };
globalThis.gpu = { r, fx: { draw() {} } };
render(cardB);
const gpu = v.shades.gpu;
assert.notEqual(gpu, old);
const target = gpu.map = makeTarget(), countGPU = disposeCount(target);
// Three's analytic light node releases the GPU target on the sun's event.
function nodeRelease() { v.sun.removeEventListener('dispose', nodeRelease); target.dispose(); }
v.sun.addEventListener('dispose', nodeRelease);
globalThis.gpu = null;
render(cardB);
release(cardA);
assert.deepEqual([countGL(), countGPU(), countPass()], [0, 0, 0], 'still in use');
assert.equal(ro.gone, undefined);
release(cardB); v.free();
assert.equal(ro.gone, true); assert.equal(other.gone, undefined);
assert.deepEqual([countGL(), countGPU(), countPass()], [1, 1, 1]);
assert.deepEqual([gpu.map, old.map, old.mapPass], [null, null, null]);
assert.ok(local.every(n => n() === 1)); assert.ok(shared.every(n => n() === 0));

const cardC = { game };
assert.equal(v.frame().fan([[0, 0], [1, 0], [1, 1]], '#ffcc00'), fan);
render(cardC);
const countFresh = disposeCount(v.shades.gl.map = makeTarget());
release(cardC);
assert.equal(countFresh(), 1); assert.equal(countGL(), 1);
assert.ok(local.every(n => n() === 2)); assert.ok(shared.every(n => n() === 0));
console.log('Console pass restoration, material isolation, shared view release and reuse ok');

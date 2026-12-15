// A local grid can have a finite ray budget. The computed light belongs to
// the grid, independent of the lifetime of the renderer's scratch buffers.
import assert from 'node:assert/strict';
import { DirectionalLight, Group } from 'three';
import { HDView } from '../../src/kit/hd3d.js';
import { fixedRounds } from '../../src/kit/fixed-bounce.js';
import { LightCache } from '../../src/kit/hd3d-gpu-cache.js';

const spec = { kind: 'traced', box: {}, rounds: 3 };
assert.equal(fixedRounds(spec), 3);
for (const patch of [{ kind: 'field' }, { box: null }, { rounds: NaN }, { rounds: -2 }, { rounds: undefined }]) {
  assert.equal(fixedRounds({ ...spec, ...patch }), 0);
}
assert.equal(fixedRounds({ ...spec, rounds: 10000 }), 64);

const view = new HDView();
const sun = view.sun = new DirectionalLight(0xffeedd, 4);
const parent = new Group();
parent.add(sun, sun.target);
view.scene.add(parent);
let release = 0;
const b = view._tb = { grid:{ removeFromParent(){}, dispose(){} } };
assert(!view.holdBounce(spec));
const clock = b.fixed;
b.run = { dispose() { release++; } };
assert(!view.holdBounce(spec));
assert.equal(b.fixed, clock);
let frames = 0;
const frame = (tr, on=true) => {
  clock.advance({ on, frames: ++frames, rays: 128, round: 4 }, tr);
  return view.holdBounce(spec);
};
assert(!frame({}, false));
assert.equal(clock.frames, 0);
for (let i=0; i<4; i++) assert(!frame({ builds:1 }));
for (let i=0; i<12; i++) assert(!frame({ builds:2, busy:true }));
assert.equal(release,0);
assert(frame({ builds:2 }));
assert.equal(release,1);
assert.equal(b.run,null);
assert.equal(clock.done.rays,0);
assert.equal(clock.done.totalRays,128 * frames);
view.cam.position.set(10, 3, 2);
parent.position.x = 12;
assert(view.holdBounce(spec));
assert.equal(release,1);
sun.color.setHex(0xbb3344);
assert(!view.holdBounce(spec));
assert.notEqual(b.fixed, clock);
let prev = b.fixed;
parent.rotation.x = .2;
assert(!view.holdBounce(spec));
assert.notEqual(b.fixed, prev);
prev = b.fixed;
assert(!view.holdBounce({ ...spec, batch: 12 }));
assert.notEqual(b.fixed, prev);
view.levelChanged();
assert(!b.fixed);
assert(!view.holdBounce(spec));
assert(b.fixed);
assert(!view.holdBounce({ ...spec, rounds:0 }));
assert(!b.fixed);

const cache = view._lc = new LightCache(null, { cells:1024, rays:256 });
const counts = new Map();
for (const resource of [cache.rays, cache.ent, cache.acc]) {
  resource.addEventListener('dispose', () => counts.set(resource, (counts.get(resource) || 0) + 1));
}
cache.dispose(true);
assert.equal(counts.size,0,'rebuilding a pass keeps the table');
view._gc = { cache };
view._tracer = { cache, dispose() { release++; } };
const chains = [];
view._gpuChain = { dispose: () => chains.push('play') };
view._gpuBakeChain = { dispose: () => chains.push('preview') };
let finishRead, published = false;
view.eye = { want: () => true, take: () => { published = true; } };
view.eyeRead(() => new Promise(resolve => { finishRead = resolve; }));
view.free(); view.free();
finishRead(new Uint8Array(4));
await Promise.resolve(); await Promise.resolve();
assert(!published && !view.eye.busy, 'no exposure callback from a previous card');
assert.deepEqual(chains, ['play','preview']);
assert.deepEqual([...counts.values()], [1,1,1]);
assert.equal(view._gc,null);
assert.equal(view._tracer,null);
assert.equal(view._lc,null);
assert.equal(release,2);

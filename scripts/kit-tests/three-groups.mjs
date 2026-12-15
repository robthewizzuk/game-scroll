// Loader contracts in Node. scripts/three-groups.mjs also plays real streamed cards in both builds.
import assert from 'node:assert/strict';
import { PARTS_3D, ALSO_3D } from '../../src/gs-3d-parts.js';

globalThis.window ??= globalThis;
globalThis.addEventListener ??= () => {};
globalThis.matchMedia ??= () => ({ matches: false, addEventListener() {} });

const { default: gs, HIDDEN, LAZY_PARTS, loadParts, partsReady, offers } = await import('../../src/gamescroll.js');
const { GPU_AT_PLAY, gpuPending, gpuWait, setGpuPick } = await import('../../src/kit/gpu.js');
GPU_AT_PLAY.on = true;
setGpuPick('webgl');
const names = Object.keys(PARTS_3D);
assert.deepEqual(LAZY_PARTS.filter(p => PARTS_3D[p]), names);
assert.ok(offers(['hd.HDView', 'toon', 'models.future']));
await loadParts(['sound.sfx', 'util.clamp']);
for (const p of names) assert.equal(partsReady([p]), false, p);
assert.equal(gpuPending(), false);

let wait;
try { void gs.hd; } catch (e) {
  assert.equal(e.name, 'StillLoading');
  wait = e.kitLoading;
}
assert.ok(wait instanceof Promise);
await Promise.all([wait, loadParts(['hd.HDView']), loadParts(['toon', 'props']), loadParts(['THREE'])]);
assert.ok(partsReady(names), 'combined loader in Node');
assert.ok(gpuPending(), 'World defers saved model reads to play');
await gpuWait();
assert.equal(gpuPending(), false);
const before = names.map(p => gs[p]);
await loadParts(names);
assert.equal(gpuPending(), false, 'reusing loaded parts does not re-register reads');
assert.equal(offers(['models.future']), false, 'unknown names fail after load');

const groups = {
  light: await import('../../src/gs-light.js'),
  view: await import('../../src/gs-view.js'),
  world: await import('../../src/gs-world.js'),
};
const combined = await import('../../src/gs-3d.js');
const exported = names.concat(Object.values(ALSO_3D)).sort();
assert.deepEqual(Object.keys(combined).sort(), exported);
assert.deepEqual(Object.values(groups).flatMap(m => Object.keys(m)).sort(), exported, 'no missing or overlapping exports');
for (const [i, p] of names.entries()) {
  const m = groups[PARTS_3D[p]], extra = ALSO_3D[p];
  assert.ok(m[p] && (!extra || m[extra]), p + ' and its companion module load together');
  assert.equal(gs[p], before[i]);
  assert.equal(m[p], combined[p]);
  if (p === 'THREE') assert.equal(gs[p], m[p]);
  else {
    const keys = Object.keys({ ...m[p], ...m[extra] }).filter(k => !(HIDDEN[p] || []).includes(k));
    assert.deepEqual(Object.keys(gs[p]).sort(), keys.sort(), p);
    assert.ok(Object.isFrozen(gs[p]));
  }
}

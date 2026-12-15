import assert from 'node:assert/strict';
import { BoxGeometry, Mesh, MeshStandardMaterial, Scene, Texture } from 'three';
import { Regions } from '../../src/kit/regions.js';

function trackedMesh(released) {
  const geometry = new BoxGeometry(), map = new Texture();
  geometry.addEventListener('dispose', () => released.push('geometry'));
  map.addEventListener('dispose', () => released.push('texture'));
  return new Mesh(geometry, new MeshStandardMaterial({ map }));
}

// The builder may have made something visible and solid before it fails.
for (const failure of ['throw', 'empty throw', 'rejection']) {
  const scene = new Scene(), released = [];
  const world = { bodies: [], remove(b) { this.bodies = this.bodies.filter(x => x !== b); } };
  const regions = new Regions({ scene }, { world, workers: true, keep: 0 });
  let tries = 0, signal;
  regions.part('dock', function* (r) {
    tries++;
    if (tries > 1) return;
    signal = r.signal;
    r.on(() => released.push('drop'));
    r.keep(() => released.push('kept'));
    r.add(trackedMesh(released));
    world.bodies.push({});
    try {
      if (failure === 'rejection') yield r.wait(Promise.reject(new Error(failure)));
      else if (failure === 'empty throw') throw null;
      else throw new Error(failure);
    } finally { released.push('finally'); }
  });
  const warn = console.warn, warnings = [];
  try {
    console.warn = (...args) => warnings.push(args);
    regions.want('dock').update();
    await Promise.resolve();
    regions.update();
  } finally { console.warn = warn; }
  assert.equal(warnings.length, 1, failure);
  assert.equal(tries, 1, failure);
  assert.equal(signal.aborted, true, failure);
  assert.equal(regions.ready, false, failure);
  assert.equal(world.bodies.length, 0, failure);
  assert.equal(scene.children.length, 0, failure);
  assert.deepEqual(released.sort(), ['drop', 'finally', 'geometry', 'kept', 'texture'], failure);
  regions.clear().update();
  assert(regions.ready && tries === 2);
  regions.dispose();
  assert.equal(released.length, 5);
}

// A cached mesh can be cloned into another card with its own view.
for (const creatorFirst of [true, false]) {
  const a = new Regions({ scene: new Scene() }), b = new Regions({ scene: new Scene() });
  const released = [];
  let mesh;
  a.part('dock', r => { mesh = r.add(trackedMesh(released)); }).want('dock').update();
  b.part('pier', r => r.add(mesh.clone())).want('pier').update();
  const [first, last] = creatorFirst ? [a, b] : [b, a];
  first.dispose();
  assert.deepEqual(released, [], 'the remaining card still uses both resources');
  last.dispose();
  assert.deepEqual(released.sort(), ['geometry', 'texture']);
}
console.log('regions: partial work freed after a failure, shared meshes live until both cards leave');

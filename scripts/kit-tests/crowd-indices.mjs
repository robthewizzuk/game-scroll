// One small skinned figure in the same two-level layout as the lean city cast.
import assert from 'node:assert/strict';
import { Scene, PerspectiveCamera } from 'three';
import { MeshoptSimplifier } from 'three/examples/jsm/libs/meshopt_simplifier.module.js';
import { person } from '../../src/kit/poses.js';
import { Crowd, crowdIndices } from '../../src/kit/crowd.js';
import { packPiece, unpackPiece } from '../../src/kit/models/cast-cache.js';

await MeshoptSimplifier.ready;
const actor = person({ hair: null }), geometry = actor.mesh.geometry;
actor.lods = [actor.mesh, actor.mesh];
const split = 3 * Math.floor(geometry.index.count / 6);
geometry.clearGroups();
geometry.addGroup(0, split, 0);
geometry.addGroup(split, geometry.index.count - split, 1);
const paint = [].concat(actor.mesh.material)[0];
actor.mesh.material = [paint, paint];
const scene = new Scene(), cam = new PerspectiveCamera(48, 1, .1, 250);
cam.position.y = 1; cam.updateMatrixWorld();
const build = table => new Crowd({ scene, cam }, { of: actor, street: true, moves: ['idle', 'walk'] }, table);
const source = build(), raw = packPiece('street', crowdIndices(source));
const table = () => unpackPiece('street', raw.buffer.slice(0));
const input = table(), saved = input[0][1].levels;
assert(saved.length > 1 && saved.some(l => l.loose > 0), 'both intermediate and distance-limited levels');
const packed = build(input);
const expected = source.kinds[0], received = packed.kinds[0];
assert.equal(received.levels[2].geo.index.array, saved[0].index, 'indices are direct views into the file');
assert.deepEqual(received.own, expected.own);
assert.deepEqual(packed.tex.image.data, source.tex.image.data);
assert.deepEqual(received.body.geo.index.array, expected.body.geo.index.array);
const shape = ({ geo, tris, px, draws, base }) =>
  [geo.index.array, geo.groups, geo.loose, tris, px, draws, base];
assert.deepEqual(received.levels.map(shape), expected.levels.map(shape));
for (const { geo } of received.levels.slice(2)) {
  for (const k of ['position', 'gsSkinI', 'gsSkinW']) assert.equal(geo.attributes[k], received.levels[1].geo.attributes[k]);
  assert.notEqual(geo.attributes.gsAt, received.levels[1].geo.attributes.gsAt);
}
const a = source.add({ z: -1, move: 'walk', phase: 0 }), b = packed.add({ z: -1, move: 'walk', phase: 0 });
for (const z of [-1, -4, -15, -30, -65, -110, -140, -45, -3]) {
  a.z = b.z = z;
  source.update(1 / 60); packed.update(1 / 60);
  assert.deepEqual([a.phase, a.c.lv, source.info], [b.phase, b.c.lv, packed.info]);
}
packed.dispose(); source.dispose();

// The two meshes have the same counts. A changed index, changed vertex or
// stale material partition must still make this kind simplify as usual.
function direct(change) {
  const other = table(), slot = other[0][1];
  change(slot);
  const fresh = build(other);
  assert.notEqual(fresh.kinds[0].levels[2].geo.index.array, slot.levels[0].index);
  fresh.dispose();
}
direct(slot => { slot.key += '-old'; });
direct(slot => { slot.levels[0].counts[0]--; });
direct(slot => { slot.levels[0].index[0] = 65535; });
direct(slot => { slot.levels[0].loose = NaN; });
const x = geometry.attributes.position.getX(0), index = geometry.index.array;
direct(() => geometry.attributes.position.setX(0, x + .01));
geometry.attributes.position.setX(0, x);
direct(() => { [index[0], index[1]] = [index[1], index[0]]; });
assert.equal(scene.userData.gsPosed.size, 0);

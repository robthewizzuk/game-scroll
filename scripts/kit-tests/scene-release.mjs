// Two cards share the renderer. Only the departing card can release its
// draw objects, and moving a board to AR can keep the same view in use.
import assert from 'node:assert/strict';
import { BufferGeometry, Float32BufferAttribute, Mesh, PerspectiveCamera, Scene, SkinnedMesh, Sprite } from 'three';
import { reference } from 'three/src/nodes/accessors/ReferenceBaseNode.js';
import { detachPasses, releaseScene } from '../../src/kit/scene-release.js';
import { skinPool } from '../../src/kit/skin-gpu.js';
import { DepthMeter } from '../../src/kit/occlude.js';
import { HDView, HD } from '../../src/kit/hd3d.js';
import { Props } from '../../src/kit/props.js';

const a = new HDView(), b = new HDView();
a._groundPaint = { scene: new Scene() };
a._retiring = true;
const spare = new PerspectiveCamera();
const draws = new Set(), lists = new Set(), removed = [];
for (const scene of [a.scene, a._groundPaint.scene, b.scene]) {
  draws.add({ scene, dispose() { removed.push(scene); draws.delete(this); } });
  lists.add({ scene, clear() { this.empty = true; } });
}
let finish;
const contexts = { a:{ camera:a.cam }, b:{ camera:b.cam }, spare:{ camera:spare } };
const r = { _objects:{ _renderObjects:draws }, _renderLists:{ _activeLists:lists },
  _renderContexts:{ _renderContexts:contexts }, gsBuilding:1,
  gsCompiling:new Promise(resolve => { finish = resolve; }) };
const models = [{ object3d:a.cam }, { object3d:b.cam }];
const frame = { scene:a.scene, camera:a.cam, material:{}, object:a.cam };
const orphan = { usedTimes:1, updateBeforeNodes:[{ gsScene:a.scene }] };
const retained = { usedTimes:2, updateNodes:[{ light:a.cam }] };
const other = { usedTimes:1, updateBeforeNodes:[{ scene:b.scene }] };
const sprite = new Sprite(), stillShown = new Sprite();
a.scene.add(sprite); b.scene.add(stillShown);
const centre = () => { const n = reference('center', 'vec2'); n.updateReference({ object:sprite }); return n; };
const dynamic = centre(), explicit = reference('center', 'vec2', sprite);
retained.updateNodes.push(dynamic, explicit);
const departedSprite = { usedTimes:1, updateNodes:[centre()] };
const otherSprite = { usedTimes:1, updateNodes:[reference('center', 'vec2', stillShown)] };
const cache = new Map([[0, orphan], [1, retained], [2, other], [3, departedSprite], [4, otherSprite]]);
r._nodes = { nodeFrame:frame, nodeBuilderCache:cache, has:ro => ro.scene === b.scene, get:() => ({ nodeBuilderState:retained }) };
const groups = new Map([['stale', {}], ['compute', {}], ['pending', {}]]);
const bindingData = new Map([[groups.get('compute'), { usedTimes:1 }], [groups.get('stale'), {}]]);
bindingData._sharedBindGroups = new WeakMap([[contexts.a, groups]]);
r._bindings = bindingData;
[...draws].find(d => d.scene === b.scene)._bindings = [groups.get('pending')];
if (!a.cam.parent) a.scene.add(a.cam);
releaseScene(a, r, models);
assert.equal(removed.length, 0);
a.resumeResources();
finish();
await r.gsCompiling;
assert.equal(removed.length, 0, 'same view reused before the compiler finished');
assert.equal(models[0].object3d, a.cam);
assert.equal(dynamic.reference, sprite, 'cancelling a retirement leaves the shared sprite alone');
assert.equal(frame.scene, a.scene);
r.gsBuilding = 0;
a._retiring = true;
releaseScene(a, r, models);
releaseScene(a, r);
assert.deepEqual(removed, [a.scene, a._groundPaint.scene]);
assert.equal(draws.size, 1);
assert(!cache.has(3), 'the sprite centre uniform cannot retain an entire departed view');
assert(dynamic.reference === null, 'the shared draw releases the last sprite it drew');
assert(explicit.reference === sprite, 'an explicit material reference is not rebound');
assert(dynamic.updateReference({ object:stillShown }) === stillShown, 'the next draw rebinds the shared node');
assert.deepEqual([...cache.values()], [retained, other, otherSprite], 'a late build retires without affecting a live shared draw');
assert.deepEqual([...groups.keys()], ['compute', 'pending'], 'keep allocated or pending shared groups');
assert.equal([...draws][0].scene, b.scene);
assert.equal(lists.size, 1);
assert.equal([...lists][0].scene, b.scene);
assert.equal(contexts.a.camera, null);
assert.equal(contexts.b.camera, b.cam);
assert.equal(contexts.spare.camera, spare);

const pass = v => ({ scene:v.scene, camera:v.cam });
const see = { ...pass(a), list:[a], lights:[a], whole:[a] };
const p = { render:pass(a), ao:{ ...pass(a), _visibilityCache:[a] }, arRender:pass(b),
  ssr:{ ...pass(a), selects:[a] }, dof:{ view:a, af:{} }, sgsr2:{ f:{ view:a }, seePass:see } };
a._passes = [p.render, p.ssr];
const fences = [];
a.occAuto = {};
const mine = { A:a.occAuto }, otherJob = { A:{} };
p.occ = Object.assign(new DepthMeter(), { job:mine, slots:[
  { job:mine, sync:1, busy:true }, { job:otherJob, sync:2, busy:true },
], gl:{ isContextLost:() => false, deleteSync:s => fences.push(s) } });
p.final = { eyeView:a };
const composer = { passes:a._passes };
detachPasses(a, p, composer);
assert.equal(p.final.eyeView, null);
assert.equal(p.occ.job, null);
assert.deepEqual(fences, [1]);
assert(!p.occ.slots[0].busy && !p.occ.slots[0].job);
assert.equal(p.occ.slots[1].job, otherJob);
assert.equal(p.arRender.scene, b.scene);
assert.equal(p.arRender.camera, b.cam);
assert.notEqual(p.render.scene, a.scene);
assert.ok(p.ao.camera.projectionMatrix, 'GTAO can still resize before the next card');
assert.equal(p.ao._visibilityCache.length + p.ssr.selects.length + see.list.length + see.lights.length + see.whole.length, 0);
assert.equal(p.sgsr2.f.view, null);
assert.equal(p.dof.view, null);
assert.deepEqual(composer.passes, []);

// WebGL's bindings hold attribute buffers even when the original mesh is
// gone. Ignore non-renderer listeners and buffers still in use on the feed.
{
  const gl = { isWebGLRenderer: true }, card = () => ({ scene: new Scene(), _drawR: gl });
  const left = card(), right = card(), triangle = new Mesh(), old = new Mesh(), both = new Mesh(), cold = new Mesh();
  left.scene.add(old, new Mesh(old.geometry), both, cold);
  right.scene.add(new Mesh(both.geometry));
  old.geometry.setIndex([0, 1, 2]);
  const { index, attributes } = old.geometry, calls = [];
  both.geometry.setAttribute('position', attributes.position);
  function onDispose({ target }) {
    calls.push(target);
    assert.equal(target.index, null);
    assert.deepEqual(target.attributes, {});
    target.removeEventListener('dispose', onDispose);
  }
  for (const m of [triangle, old, both]) m.geometry.addEventListener('dispose', onDispose);
  for (const m of [old, both, cold]) m.geometry.addEventListener('dispose', () => assert.fail('disposed the game geometry'));
  const passes = { final: { quad: { _mesh: triangle } } };
  detachPasses(left, passes, null, [right]);
  detachPasses(left, passes, null, [right]);
  assert.deepEqual(calls, [old.geometry]);
  assert.equal(old.geometry.attributes, attributes);
  assert.equal(old.geometry.index, index);
  detachPasses(right, passes);
  assert.deepEqual(calls, [old.geometry, both.geometry]);
  assert.equal(both.geometry.attributes.position, attributes.position);

  // A set made before WebGL starts draws with its original geometry
  // once, then InstancedMesh2 attaches the private instance list.
  const renderer = { isWebGLRenderer:true, getContext: () => ({
    createBuffer: () => ({}), bindBuffer() {}, bufferData() {}, UNSIGNED_INT: 5125,
  }) };
  const town = { scene: new Scene(), _drawR: renderer };
  const source = new BufferGeometry();
  const set = new Props(town.scene).kind('trees', source, old.material);
  source.addEventListener('dispose', onDispose);
  set._renderer = renderer;
  set.initIndexAttribute();
  assert.notEqual(set.geometry, source);
  set.geometry.addEventListener('dispose', onDispose);
  const neighbour = { scene: new Scene(), _drawR: renderer };
  neighbour.scene.add(new Mesh(source));
  detachPasses(neighbour, passes, null, [town]);
  assert(!calls.includes(source), 'a live prop still owns its first draw');
  detachPasses(town, passes);
  assert(calls.includes(set.geometry));
  assert(calls.includes(source), 'both initial and private vertex arrays are released');
  assert.equal(set.geometry.attributes.instanceIndex, set.instanceIndex);
}

import { pyrTex, releasePyramid } from '../../src/kit/props-gpu.js';
const stillBound = {}, expired = {}, bindGroups = new Set([expired, stillBound]);
releasePyramid({ _bindings:new Set([stillBound]), _textures:new Map([[pyrTex(), { bindGroups }]]) });
assert.deepEqual([...bindGroups], [stillBound]);

const pool = skinPool({ backend:{ isWebGPUBackend:true, device:{ limits:{ maxStorageBuffersPerShaderStage:8 } } } });
const g = new BufferGeometry();
g.setAttribute('position', new Float32BufferAttribute([1, 0, 0], 3));
g.setAttribute('skinIndex', new Float32BufferAttribute([0, 0, 0, 0], 4));
g.setAttribute('skinWeight', new Float32BufferAttribute([1, 0, 0, 0], 4));
const x = new SkinnedMesh(g), y = new SkinnedMesh(g);
a.scene.add(x); b.scene.add(y);
pool.join(x); pool.join(y);
pool.growOut(1 << 20);
pool.build();
pool.shown = [x, y];
x.removeFromParent();
pool.releaseScene(a.scene);
assert.equal(pool.has(x), false);
assert.equal(pool.O.array.byteLength, 16 * 1048576, 'a live card still uses this buffer');
assert.ok(pool.has(y));
assert.deepEqual(pool.shown, [y]);
assert.equal(pool.rests.size, 1);
pool.releaseScene(b.scene);
assert.equal(pool.rests.size, 0);
assert.equal(pool.O.array.byteLength + pool.R.array.byteLength, 4 * 1048576);
assert.equal(pool.oW.value, pool.O);
assert.equal(pool.oR.value, pool.O);
assert.equal(pool.rN.value, pool.R);
assert.ok(pool.join(y));
a.scene.add(y);
pool.releaseScene(b.scene);
assert.ok(pool.has(y), 'a transferred board belongs to the new scene');
pool.releaseScene(a.scene);
assert.ok(!g._listeners.dispose.length);
g.dispose();

const perf = b.shed('room', { set() {} });
assert.ok(HD.sheds.some(s => s.name === 'room'));
b.free();
assert.ok(!HD.sheds.some(s => s.name === 'room'));
assert.equal(models[0].object3d, null);
assert.equal(models[1].object3d, b.cam);
assert.deepEqual(Object.values(frame), [null, null, null, null]);
b.resumeResources();
assert.ok(HD.sheds.some(s => s.name === 'room'));
perf.remove();
b.free(); b.resumeResources();
assert.ok(!HD.sheds.some(s => s.name === 'room'));

// A module-scoped view can outlive a card, and can return on draw without
// being constructed during the new card’s make or reset.
import { drawGame, ownOnDraw, ownedBy, ownedRound, release, releasePass, currentOwner } from '../../src/kit/cleanup.js';
let freed = 0;
const v = { free() { freed++; } };
const game = { draw(ctx, alpha) {
  assert.equal(currentOwner(), null);
  assert.equal(this, game);
  ownOnDraw(v);
  if (ctx) throw Error('fault');
  return alpha;
} };
const first = { game }, second = { game };
ownedBy(first, () => ownOnDraw(v));
ownedRound(first, () => ownOnDraw(v));
ownedRound(first, () => {});
for (let i = 0; i < 10; i++) assert.equal(drawGame(first, null, .5), .5);
drawGame(second);
release(first);
assert.equal(freed, 0);
releasePass(second);
assert.equal(freed, 1);
assert.throws(() => drawGame(second, true), /fault/);
release(second);
assert.equal(freed, 2);
ownOnDraw(v);
release(second);
assert.equal(freed, 2);

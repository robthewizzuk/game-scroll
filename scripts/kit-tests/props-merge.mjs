// Kit test part "props-merge": node scripts/kit-test.mjs props-merge   (every part: npm run kit-test)
// Many kinds of gs.props drawn as one on WebGPU (src/kit/props-merge.js): which sets may join, the pool of clusters their levels are
// cut into, and what is sent to the chip for each copy. (The pictures, merged against kind by kind: scripts/detail-test.cjs --page merge --webgpu.)
import assert from 'node:assert/strict';
const { fits, whyNot, cutPool, packNormal, mergedProps, MERGE } = await import('../../src/kit/props-merge.js');
const { BoxGeometry, CylinderGeometry, MeshStandardMaterial, MeshBasicMaterial, Matrix4, Scene, PerspectiveCamera, BufferAttribute } = await import('three');
const { float } = await import('three/tsl');

// a stand-in for an InstancedMesh2 with its levels (as gs.props makes them)
const coloured = g => { const n = g.attributes.position.count, c = new Float32Array(n * 3); for (let i = 0; i < n; i++) c.set([.2 + .6 * (i % 3) / 2, .5, .9], i * 3); g.setAttribute('color', new BufferAttribute(c, 3)); return g; };
const setOf = (name, geos, mat, n = 6, { shadow = true, place = new Matrix4() } = {}) => {
  const D = new Float32Array(n * 16), M4 = new Matrix4();
  for (let i = 0; i < n; i++) M4.makeTranslation(i * 3, 0, -10 - i).toArray(D, i * 16);
  const levels = geos.map((g, k) => ({ object: k ? { geometry: g, material: mat } : null, distance: k * k * 400, hysteresis: 0 }));
  const im = { isInstancedMesh2: true, id: Math.random() * 1e9 | 0, name, geometry: geos[0], material: mat, castShadow: shadow, receiveShadow: true, matrixWorld: place,
    _capacity: n, _instancesArrayCount: n, matricesTexture: { _data: D }, colorsTexture: null, getActiveAndVisibilityAt: i => i < n, setVisibilityAt() {} };
  levels[0].object = im; im.LODinfo = { render: { levels } };
  return im;
};
const plain = new MeshStandardMaterial({ vertexColors: true, roughness: .8 });

// which sets may join: one plain material on every level, at most four levels, nothing of its own in the shader
{
  const a = setOf('props:bin', [coloured(new CylinderGeometry(.3, .3, 1, 12)), coloured(new CylinderGeometry(.3, .3, 1, 6))], plain);
  const b = setOf('props:post', [coloured(new BoxGeometry(.2, 3, .2))], plain), c = setOf('props:lamp', [coloured(new BoxGeometry(.2, 5, .2))], plain, 4, { shadow: false });
  assert.ok(fits(a) && fits(a) === fits(b), 'two kinds with the same plain material merge under one key');
  assert.notEqual(fits(c), fits(a), 'a kind that casts no shadow goes in a pool of its own');
  assert.equal(whyNot(a), '');
  const mapped = new MeshStandardMaterial({ vertexColors: true }); mapped.map = { isTexture: true };
  assert.equal(fits(setOf('props:sign', [new BoxGeometry()], mapped)), null, 'a material with a picture draws as before');
  assert.match(whyNot(setOf('props:sign', [new BoxGeometry()], mapped)), /map/);
  const swaying = new MeshStandardMaterial(); swaying.positionNode = float(0);
  assert.match(whyNot(setOf('props:leaves', [new BoxGeometry()], swaying)), /positionNode/, 'a shader of its own (leaves in the wind) draws as before');
  const wet = new MeshStandardMaterial({ vertexColors: true }); wet.roughnessNode = float(.2); wet.colorNode = float(1);
  assert.ok(fits(setOf('props:wet', [new BoxGeometry()], wet)), 'the view\'s looks on a material (the rain\'s wet) do not keep it out: the merged copy is given them afresh');
  assert.equal(fits(setOf('props:glass', [new BoxGeometry()], new MeshStandardMaterial({ transparent: true }))), null, 'see-through things draw as before');
  assert.ok(fits(setOf('props:six', [1, 2, 3, 4, 5, 6].map(() => new BoxGeometry()), plain)), 'six levels (as many as the view makes for a kind by itself) merge');
  assert.equal(fits(setOf('props:many', [1, 2, 3, 4, 5, 6, 7, 8, 9].map(() => new BoxGeometry()), plain)), null, 'more than eight levels draw as before');
  const other = setOf('props:odd', [new BoxGeometry(), new BoxGeometry()], plain); other.LODinfo.render.levels[1].object.material = new MeshStandardMaterial();
  assert.equal(fits(other), null, 'levels of other materials draw as before');
  assert.equal(fits(setOf('props:flat', [new BoxGeometry()], new MeshBasicMaterial())), null, 'only lit (standard and physical) materials merge');
  MERGE.on = false; assert.equal(fits(a), null, 'MERGE.on false: none merge'); MERGE.on = true;
}

// the pool: each level cut into clusters of MERGE.tri triangles, the last one padded with its last point (triangles of no size)
{
  const box = coloured(new BoxGeometry(1, 2, 3)), cyl = coloured(new CylinderGeometry(1, 1, 2, 40, 2));   // 12 and 240 triangles
  const nb = box.index.count / 3, nc = cyl.index.count / 3;
  const pool = cutPool([{ levels: [{ obj: { geometry: box } }, { obj: { geometry: cyl } }] }]), T = MERGE.tri, P = T * 3;
  assert.deepEqual(pool.ranges, [[0, Math.ceil(nb / T)], [Math.ceil(nb / T), Math.ceil(nc / T)]], 'each level a run of clusters');
  assert.equal(pool.clusters, Math.ceil(nb / T) + Math.ceil(nc / T));
  const f32 = new Float32Array(pool.pts.buffer), pt = (c, p) => [f32[(c * P + p) * 4], f32[(c * P + p) * 4 + 1], f32[(c * P + p) * 4 + 2]];
  // every point of the box where its index says, and the padding the last point again
  for (let p = 0; p < P; p++) { const v = box.index.getX(Math.min(p, nb * 3 - 1)); assert.deepEqual(pt(0, p), [box.attributes.position.getX(v), box.attributes.position.getY(v), box.attributes.position.getZ(v)]); }
  // each cluster's ball holds its points
  for (let c = 0; c < pool.clusters; c++) { const b = pool.balls.subarray(c * 4, c * 4 + 4); for (let p = 0; p < P; p++) { const [x, y, z] = pt(c, p); assert.ok(Math.hypot(x - b[0], y - b[1], z - b[2]) <= b[3] + 1e-5, `cluster ${c} point ${p} inside its ball`); } }
  // colours in a byte each
  const col = pool.pts[3], v0 = box.index.getX(0);
  assert.equal(col & 255, Math.round(box.attributes.color.getX(v0) * 255)); assert.equal((col >>> 24) & 255, 255);
  // normals folded into one number come back within a thousandth
  const un = n => { let u = (n & 0xffff) / 65535 * 2 - 1, w = (n >>> 16) / 65535 * 2 - 1; const z = 1 - Math.abs(u) - Math.abs(w), t = Math.max(-z, 0); u += u >= 0 ? -t : t; w += w >= 0 ? -t : t; const l = Math.hypot(u, w, z); return [u / l, w / l, z / l]; };
  for (const d of [[0, 1, 0], [0, 0, -1], [.6, -.48, .64], [-1, 0, 0], [.267, .534, -.802]]) { const l = Math.hypot(...d), n = d.map(q => q / l), r = un(packNormal(...n)); for (let k = 0; k < 3; k++) assert.ok(Math.abs(r[k] - n[k]) < 1e-3, `normal ${d} back as ${r.map(q => q.toFixed(4))}`); }
}

// what is sent: each copy's place with its set's own place put in, its colour (white without) and which set; the levels' distances
// and cluster runs; and a moved copy sent again
{
  const place = new Matrix4().makeTranslation(100, 0, 50), scene = new Scene();
  const a = setOf('props:bin', [coloured(new CylinderGeometry(.3, .3, 1, 12)), coloured(new BoxGeometry(.5, 1, .5))], plain, 5, { place });
  const b = setOf('props:post', [coloured(new BoxGeometry(.2, 3, .2))], plain, 3);
  const M = mergedProps(scene, plain), r = { compute() { r.n = (r.n || 0) + 1; } }, cam = new PerspectiveCamera(50, 1, .1, 500); cam.position.set(0, 2, 5);
  assert.equal(M.take([a, b]), true); M.sync(r, cam, []);
  const S = M.sent;
  assert.equal(scene.children.length, 1, 'one mesh draws them all'); assert.equal(r.n, 1, 'one call to the chip a frame for all of their picking');
  assert.equal(S.copies, 16 + 16, 'room for every copy (at least 16 a set)');
  assert.deepEqual([S.places[12], S.places[13], S.places[14], S.places[15]], [100, 0, 40, 1], 'the first bin at its place in the world (the set moved 100, 0, 50)');
  assert.deepEqual([S.places[16 * 16 + 12], S.places[16 * 16 + 14], S.places[16 * 16 + 15]], [0, -10, 1], 'the posts after the bins\' room');
  assert.equal(S.places[4 * 16 + 15], 1); assert.equal(S.places[5 * 16 + 15], 0, 'room past a set\'s copies is drawn as nothing');
  assert.deepEqual([S.colours[0], S.colours[1], S.colours[2], S.colours[3], S.colours[16 * 4 + 3]], [1, 1, 1, 0, 1], 'white without colours of their own, and which set');
  assert.equal(S.sets[0], 400, 'the second level from 20 m (squared)'); assert.ok(S.sets[1] > 1e29, 'no third'); assert.equal(S.sets[7], 2, 'two levels'); assert.equal(S.sets[16 + 7], 1); assert.equal(S.sets[12], 1, 'casts shadows');
  assert.equal(S.ranges[0], 0); assert.equal(S.ranges[2], S.ranges[1], 'the second level\'s clusters straight after the first\'s'); assert.equal(S.ranges[16 + 0], S.ranges[2] + S.ranges[3], 'the posts\' after the bins\' (eight levels a set)');
  assert.ok(S.room >= 1024, 'room in the lists');
  // a copy moved: sent again
  a.matricesTexture._data[12] = 7; a.setVisibilityAt(0, true); M.sync(r, cam, []);
  assert.equal(M.sent.places[12], 107, 'a copy the game moved is sent again');
  // The sets, camera and scene are all drawn relative to the same centre. A merged bin must
  // follow its own set exactly once, including a frame back at the world's centre.
  const identity = new Matrix4();
  for (const [x, z] of [[768, -512], [0, 0]]) {
    scene.matrixWorldAutoUpdate = false; scene.matrixWorld.makeTranslation(-x, 0, -z);
    place.makeTranslation(100 - x, 0, 50 - z); cam.position.set(-x, 2, 5 - z);
    scene.updateMatrixWorld(true); M.sync(r, cam, []);
    assert.ok(M.mesh.matrixWorld.equals(identity), 'the carrier draws in the same space as the sent copies');
    assert.deepEqual([M.sent.places[12], M.sent.places[14]], [107 - x, 40 - z]);
  }
  // the same sets again: nothing made again; another set: the pool made again
  assert.equal(M.take([a, b]), false); assert.equal(M.take([a]), true);
  M.dispose(); assert.equal(scene.children.length, 0, 'gone when disposed');
}
console.log('props-merge: ok');

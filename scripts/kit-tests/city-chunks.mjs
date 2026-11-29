// Kit test part "city-chunks": node scripts/kit-test.mjs city-chunks   (every part: npm run kit-test)
import assert from 'node:assert/strict';
import { BufferGeometry, BufferAttribute } from 'three';

// gs.city chunks made while the game plays with no long frames (Rob's plan to take the engine past Sleeping Dogs, step 2):
// a chunk's lists are typed from the start (Quads), the street walls' marks go straight into typed arrays (wallGeometry), and
// a big mesh is slimmed in two halves (slimLists in the page, the numbers in a worker, slimPut back) with what slim() gives
{
  const t0 = performance.now();
  const { Quads, BUILD_MS } = await import('../../src/kit/city.js');
  assert.ok(BUILD_MS > 0 && BUILD_MS <= 2.5, 'a city spends at most a couple of milliseconds a frame making chunks');
  // a Quads of 300 boxes (past its first 768 numbers, so its lists grow): its geometry as plain lists made it before
  const q = new Quads(true), ref = { p: [], i: 0 };
  for (let k = 0; k < 300; k++) { q.room(3, 3.2, k, 1); q.box(k * 2, 0, 0, k * 2 + 1, 2 + (k % 5), 1, null, 4); }
  const g = q.geometry(false), n = g.attributes.position.count;
  assert.ok(g.attributes.position.array instanceof Float32Array && g.attributes.position.array.length === n * 3 && g.attributes.normal.array.length === n * 3 && g.attributes.uv.array.length === n * 2 && g.attributes.gsRoom.array.length === n * 4, 'every list exactly as long as its points');
  assert.ok(g.index.array instanceof Uint16Array && g.index.count === q.i.length && Math.max(...g.index.array) === n - 1, 'the index in 16 bits under 65,536 points, every point used');
  for (let k = 0; k < n; k++) { const x = g.attributes.normal.getX(k), y = g.attributes.normal.getY(k), z = g.attributes.normal.getZ(k); assert.ok(Math.abs(Math.hypot(x, y, z) - 1) < 1e-6, 'unit normals'); }
  assert.equal(g.attributes.gsRoom.getX(5), 3, 'the rooms behind each quad kept');
  const big = new Quads(); for (let k = 0; k < 20000; k++) big.q12(k, 0, 0, k + 1, 0, 0, k + 1, 1, 0, k, 1, 0);
  const bg = big.geometry(false); assert.ok(bg.index.array instanceof Uint32Array && bg.attributes.position.count === 80000, 'past 65,535 points the index is 32-bit');
  console.log(`city chunks: typed lists that grow, geometry exactly as long as its points ok (${(performance.now() - t0).toFixed(0)} ms)`);
}
{
  // the street walls' marks: four points a mark, its colour on each, two triangles
  const { wallGeometry } = await import('../../src/kit/city-walls.js');
  const marks = [{ x: 1, z: 2, nx: 0, nz: 1, w: 2, y0: .5, h: 1, q: 0, col: [.2, .4, .6] }, { x: 5, z: 2, nx: 1, nz: 0, w: 1, y0: 0, h: .5, q: 1, col: [1, 1, 1], flip: true }];
  const g = wallGeometry(marks), P = g.attributes.position, C = g.attributes.color;
  assert.equal(P.count, 8); assert.equal(g.index.count, 12);
  assert.deepEqual([P.getX(0), P.getY(0), P.getZ(0), P.getX(1), P.getY(2)], [0, .5, 2, 2, 1.5], 'a mark across its wall, from its foot to its top');
  assert.deepEqual([C.getX(4), C.getY(0), C.getZ(3)].map(v => +v.toFixed(3)), [1, .4, .6], 'each mark its own colour');
  assert.ok(g.attributes.uv.getX(4) !== g.attributes.uv.getX(5), 'a flipped mark runs its picture the other way');
  console.log('city chunks: the walls\' marks straight into typed arrays ok');
}
{
  // slimmed in two halves: the same lists, numbers and counts as slim() itself
  const { slim, slimLists, slimPut, SLIM } = await import('../../src/kit/slim.js');
  const { normals8 } = await import('../../src/kit/slim-core.js');
  const make = () => {
    const n = 12000, g = new BufferGeometry(), p = new Float32Array(n * 3), nr = new Float32Array(n * 3), c = new Float32Array(n * 3), idx = new Uint16Array(n);
    for (let i = 0; i < n; i++) { const a = i * .37, b = i * .11; p.set([i, i % 7, i % 3], i * 3); nr.set([Math.cos(a) * Math.cos(b), Math.sin(b), Math.sin(a) * Math.cos(b)], i * 3); c.set([(i % 10) / 10, .5, .25], i * 3); idx[i] = i; }
    g.setAttribute('position', new BufferAttribute(p, 3)); g.setAttribute('normal', new BufferAttribute(nr, 3)); g.setAttribute('color', new BufferAttribute(c, 3)); g.setIndex(new BufferAttribute(idx, 1));
    return g;
  };
  const a = slim(make()), b = make(), L = slimLists(b);
  assert.ok(L && L.n === 12000 && L.normal && (L.color || typeof Float16Array === 'undefined'), 'the lists slim() would rewrite');
  const was = SLIM.stats.meshes;
  slimPut(b, { normal: normals8(L.normal, L.n), color: L.color && typeof Float16Array !== 'undefined' ? new Float16Array(L.color) : null }, L.colorSize);
  assert.equal(SLIM.stats.meshes, was + 1, 'counted as slim() counts');
  assert.deepEqual(b.userData.gsSlim, a.userData.gsSlim, 'the same lists, the same bytes before and after');
  for (const k of ['normal', 'color']) {
    assert.equal(b.attributes[k].array.constructor, a.attributes[k].array.constructor, k + ': the same kind of numbers');
    assert.equal(b.attributes[k].normalized, a.attributes[k].normalized);
    assert.deepEqual([...b.attributes[k].array.slice(0, 600)], [...a.attributes[k].array.slice(0, 600)], k + ': the same numbers');
  }
  assert.equal(slimLists(b), null, 'a slimmed mesh is not slimmed again');
  const small = new BufferGeometry(); small.setAttribute('position', new BufferAttribute(new Float32Array(9), 3)); small.setAttribute('normal', new BufferAttribute(new Float32Array(9), 3));
  assert.equal(slimLists(small), null, 'a small mesh is left alone, as slim() leaves it');
  console.log('city chunks: a mesh slimmed in two halves is slim()\'s own ok');
}

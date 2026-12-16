import assert from 'node:assert/strict';
import { BufferAttribute, BufferGeometry, Sphere } from 'three';
import { fitStrands, strandDraw, strandIndex, strandJoints } from '../../src/kit/models/strand-draw.js';
import { CLOSE_LIMIT, reducedIndices, strandRanges } from '../../src/kit/models/strand-index.js';

// Both formats must read back the same bone numbers, including the last
// lane, with no normalization, sorting or weight changes.
for (const max of [93, 255, 256, 65535]) {
  const source = new Uint16Array([1, 0, 2, 3, 28, 77, 16, max]);
  const a = strandJoints(source);
  assert.equal(a.isInterleavedBufferAttribute, true);
  assert.equal(a.normalized, false);
  assert.equal(a.data.stride, 4);
  assert.equal(a.count, 2);
  assert.equal(a.array.byteLength, max <= 255 ? 8 : 16);
  assert.deepEqual(Array.from({ length: 8 }, (_, i) => a.getComponent(i >> 2, i % 4)), [...source]);
}

// Two paired samples, two distinct roots and a final zero-weight
// vertex. A moving collar and a hair bone should affect only the
// first pair. Face hairs keep the unmodified weights.
{
  const P = new Float32Array(21), sd = { P, at: [0, 0, 1, 1, 2, 3, 4], face: [0, 0, 1, 1, 1, 1, 1] };
  const fit = (p, i, shared) => {
    assert.equal(p, shared); assert.equal(i, 0);
    const copy = p.slice(); copy[i] = .25; copy[i+2] = -.5; return copy;
  };
  const bind = (I, W, j, x, y, z) => {
    assert.deepEqual([j, x, y, z], [0, .25, 0, -.5]);
    I.set([82, 3, 2, 0]); W.set([.1979, .55, .2222, .0299]);
  };
  const skin = (slim, n) => {
    const SI = Uint16Array.from(sd.at.flatMap(i => [i, 0, n - 1, 7]));
    const SW = Float32Array.from(sd.at.flatMap(i => i === 4 ? [0, 0, 0, 0] : [.1 * i, .4, .3 - .1 * i, .3]));
    const result = fitStrands(sd, { SI, SW }, fit, bind, n, slim);
    assert.equal(result.skinWeight.array, n <= 256 && slim ? SI : SW);
    assert.deepEqual([...result.P.slice(0, 6)], [.25, 0, -.5, .25, 0, -.5]);
    assert.ok(P.every(x => !x));
    return result;
  };
  for (const n of [256, 257]) {
    const full = skin(false, n), reduced = skin(true, n), a = reduced.skinWeight;
    assert.deepEqual(full.skinIndex.array, reduced.skinIndex.array);
    assert.equal(a.normalized, n === 256);
    for (let i = 0; i < a.count; i++) {
      let sum = 0;
      for (let k = 0; k < 4; k++) {
        assert.ok(Math.abs(a.getComponent(i, k) - full.skinWeight.getComponent(i, k)) <= 1 / 65535 + 1e-7);
        sum += a.array[4*i+k];
      }
      if (a.normalized) assert.equal(sum, i === 6 ? 0 : 65535);
    }
  }
}

// The same six indices and per-strand UV rating emitted by human-strands.
for (const Type of [Uint16Array, Uint32Array]) {
  const ratings = [1, 0, .25, 1 / 8, 1 / 16, 0, .02, .126, .064, .99];
  const ids = ratings.flatMap((_, i) => [0, 1, 2, 1, 3, 2].map(k => 4 * i + k));
  const uv = ratings.flatMap(u => [u, 0, u, 0, u, 1, u, 1]);
  const g = new BufferGeometry();
  g.setIndex(new BufferAttribute(new Type(ids), 1));
  g.setAttribute('uv', new BufferAttribute(new Float32Array(uv), 2));
  g.setAttribute('position', new BufferAttribute(new Float32Array(ratings.length * 12), 3));
  g.boundingSphere = new Sphere();
  const indices = full => [...full.index.array];
  const original = indices(g);
  const cut = strandDraw(g, .125);
  assert.notEqual(cut, g);
  assert(cut.index.array instanceof Type);
  assert.equal(cut.attributes.position, g.attributes.position);
  assert.equal(cut.boundingSphere, g.boundingSphere);
  assert.equal(strandDraw(g, .0625), cut);
  const mid = strandDraw(g, .12501);
  assert(mid.index.count > cut.index.count && mid.index.count < g.index.count);
  assert.equal(strandDraw(g, .25), mid);
  assert.equal(strandDraw(g, .25001), g);
  assert.equal(strandDraw(g, .125), cut, 'returning from a close camera reuses the first level');
  for (const keep of [.0625, .088, .125, .12501, .126, .18, .25, .25001, 1]) {
    const visible = ids => ids.filter(i => g.attributes.uv.getX(i) <= keep);
    assert.deepEqual(visible(indices(strandDraw(g, keep))), visible(original));
  }
  const coloured = new BufferGeometry();
  for (const k of Object.keys(g.attributes)) coloured.setAttribute(k, g.attributes[k]);
  coloured.setAttribute('color', new BufferAttribute(new Float32Array(ratings.length * 12), 3));
  coloured.setIndex(g.index);
  const twin = strandDraw(coloured, .125);
  assert.equal(twin.index, cut.index);
  assert.equal(strandDraw(coloured, .18).index, mid.index);
  assert.equal(twin.attributes.color, coloured.attributes.color);
  assert(!cut.attributes.color);
  assert.deepEqual(indices(g), original);

  // The worker's transferred index bypasses the scan and all copies.
  const I = g.index.array, reducedI = reducedIndices(I, g.attributes.uv.array);
  const ready = new BufferGeometry();
  const closeRuns = strandRanges(I, g.attributes.uv.array, CLOSE_LIMIT);
  ready.setIndex(strandIndex({ I, reducedI, closeRuns }));
  // No UV attribute here. Neither worker-assisted level may rescan it.
  assert.equal(strandDraw(ready, .125).index.array, reducedI);
  assert.deepEqual(strandDraw(ready, .2).index.array, mid.index.array);
  assert.equal(strandDraw(ready, 1).index.array, I);
  assert.deepEqual(reducedI, cut.index.array);
  assert.equal(reducedIndices(I, new Float32Array(uv.length)), I, 'no extra index if every link is kept');
  assert.equal(reducedIndices(I, new Float32Array(uv.length).fill(1)).length, 0);
}

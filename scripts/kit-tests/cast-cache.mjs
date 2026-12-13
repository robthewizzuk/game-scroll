import assert from 'node:assert/strict';
import { packPiece, unpackPiece } from '../../src/kit/models/cast-cache.js';
import { specOf } from '../../src/kit/models/human.js';
import { jobsFor } from '../../src/kit/models/human-shapes.js';

const piece = {
  pixels: new Uint8ClampedArray([9, 2, 8, 7]).subarray(1),
  lod: [{ positions: new Float32Array([1.5, -0, -4]), indices: new Uint16Array([2, 1, 0]) }],
  weights: new Float64Array([Math.PI]),
};
const bytes = packPiece('cast', piece).buffer;
assert.deepEqual(unpackPiece('cast', bytes), piece);
assert.throws(() => unpackPiece('stale', bytes), /Stale/);
assert.throws(() => unpackPiece('cast', bytes.slice(0, -1)));

const head = opts => jobsFor(specOf({ look: 'real', hairStyle: 'short', seed: 42, ...opts })).find(j => j.kind === 'head');
const full = head({}), cards = head({ hairStrands: false });
assert.ok(!full.skipStrands);
assert.equal(cards.skipStrands, true);
assert.notEqual(cards.key, full.key);
assert.deepEqual(cards.a, full.a, 'the same head and hair seed with strand geometry disabled');

// Two connected samples then a disconnected sample. Preserve signed zero,
// triangle order, index width and non-ribbon records.
const samples = new Uint8Array([3, 3, 4, 4, 9, 9]);
const strands = {
  P: new Float32Array(18), N: new Int16Array(18), U: new Float32Array(12),
  T: new Float32Array([1,2,3,-0, 1,2,3,0, 2,3,4,-1, 2,3,4,1, 3,4,5,-2, 3,4,5,2]),
  at: new Uint32Array(samples), dim: samples, pig: samples, face: samples,
  I: new Uint16Array([0,1,2,1,3,2]),
};
function roundTrip() {
  const original = { ...piece, strands }, data = packPiece('head', original);
  const result = unpackPiece('head', data.buffer);
  assert.deepEqual(result, original);
  if (strands.P[3] === 0) assert.notEqual(result.lod[0].positions.buffer, data.buffer);
  return data.length;
}
const compact = roundTrip();
strands.I = new Uint32Array(strands.I);
roundTrip();
strands.P[3] = 1;
assert.ok(roundTrip() > compact);

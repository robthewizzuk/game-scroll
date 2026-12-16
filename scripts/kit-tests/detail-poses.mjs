// The detail worker receives the small skin lists. Building two test
// poses must not loop over every influence on the rendering thread.
import assert from 'node:assert/strict';
import { PlaneGeometry, BufferAttribute, InterleavedBuffer, InterleavedBufferAttribute } from 'three';
import { buildFrom, buildReady, buffersOf } from '../../src/kit/detail-build.js';

await buildReady;
const results = [];
globalThis.Worker = class {
  postMessage(message, transfer) {
    const { id, op, input, opts } = structuredClone(message, { transfer });
    const r = op === 'build' ? buildFrom(input, opts) : null;
    if (r) results.push(buffersOf(r).map(b => new Uint8Array(b)));
    queueMicrotask(() => this.onmessage({ data: { id, r } }));
  }
};
const { clustersFor, clearBuilds } = await import('../../src/kit/detail.js');
const heads = new Float32Array([0, .5, 0, 0, -.5, 0]);
const g = new PlaneGeometry(2, 2, 24, 24), n = g.attributes.position.count;
const data = new Uint8Array(n * 8), indices = new Uint16Array(n * 4), weights = new Uint8Array(n * 4);
for (let i = 0; i < n; i++) {
  const w = i * 13 % 256;
  data[i * 8 + 1] = indices[i * 4 + 1] = 1;
  data[i * 8 + 4] = weights[i * 4] = w;
  data[i * 8 + 5] = weights[i * 4 + 1] = 255 - w;
}
for (const packed of [false, true]) {
  if (packed) {
    const normal = new BufferAttribute(Int8Array.from(g.attributes.normal.array, x => x * 127), 3, true);
    normal.getX = () => assert.fail('expanded packed normals before dispatch');
    g.setAttribute('normal', normal);
  }
  const buf = new InterleavedBuffer(data, 8);
  const si = packed ? new InterleavedBufferAttribute(buf, 4, 0) : new BufferAttribute(indices, 4);
  const sw = packed ? new InterleavedBufferAttribute(buf, 4, 4, true) : new BufferAttribute(weights, 4, true);
  g.setAttribute('skinIndex', si); g.setAttribute('skinWeight', sw);
  si.getComponent = sw.getComponent = () => assert.fail('posed a vertex before dispatch');
  await clearBuilds();
  await clustersFor(g, { heads, maxTris: 64 });
  for (const array of [data, indices, weights, heads, g.attributes.position.array]) assert(array.byteLength);
}
assert.equal(results.length, 2);
assert.deepEqual(results[0], results[1]);
await clustersFor(g, { maxTris: 64 });
assert.notDeepEqual(results[0], results[2], 'the test poses must affect simplification');

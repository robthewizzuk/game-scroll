// Synthetic opening manifests exercise the cache without real devices,
// the network, or spending seconds sculpting an actor for each retry.
import assert from 'node:assert/strict';

const files = globalThis.__GS_CAST__ = {};
const reads = [];
let sculpts = 0, missing = false;
globalThis.Worker = class {
  postMessage({ id, job, data }) {
    if (job) {
      if (job.kind === 'head') sculpts++;
      return queueMicrotask(() => this.onmessage({ data: { id, p: {} } }));
    }
    const strands = { at: new Uint32Array(4) };
    const base = { n: 2, P: new Float32Array(6), I: [[], [], []], slots: [] };
    const part = data.points ? 'detail' : data.layered && !data.layer ? 'body' : 'complete';
    reads.push(part);
    const r = missing ? null : part === 'detail' ? strands :
      { ...base, strands: part === 'body' ? { layered: true, count: 4 } : strands };
    queueMicrotask(() => this.onmessage({ data: { id, r } }));
  }
  terminate() {}
};
const { human, prepareCast, readyCast, openingPieces } = await import('../../src/kit/models/human.js');
const { hashOf } = await import('../../src/kit/models/human-shapes.js');
const { GPU_AT_PLAY, setGpuPick } = await import('../../src/kit/gpu.js');
const { ownedBy, release, lifetime } = await import('../../src/kit/cleanup.js');
const { memory } = await import('../../src/kit/memory.js');
const look = { look: 'real', hairStyle: 'long', seed: 17 };
const streamed = { ...look, streamStrands: true };
const headOf = looks => openingPieces(looks).find(j => j.kind === 'head');
const head = headOf([streamed, look]);
assert.equal(head.layered, true);
assert.equal(head.key, headOf([look]).key, 'same shape and cache fingerprint');
assert.equal(headOf([look, streamed]).layered, true, 'the merged manifest is independent of ordering');
for (const extra of [{ now: true }, { hairStrands: false }, { cards: false }, { strands: true }, { hairStyle: 'bald' }]) {
  assert(!headOf([{ ...streamed, ...extra }]).layered);
}
const hash = hashOf(head.key);
files[hash] = 'body.bin';
files[hash + ':strands'] = 'strands.bin';
GPU_AT_PLAY.on = true;
setGpuPick('webgl');
await Promise.all([prepareCast([streamed], () => true, true), readyCast([streamed])]);
assert.deepEqual(reads.splice(0), ['body'], 'resting and Play share the WebGL read');
await readyCast([streamed]);
assert.deepEqual(reads, []);
const bot = {};
ownedBy(bot, () => human.need([streamed]));
release(bot);
assert.deepEqual(reads, [], 'a playtest or reset uses the WebGL cast without a new loading pass');
await human.ready([streamed]);
assert.deepEqual(reads.splice(0), ['detail'], 'a full reader upgrades the body');
human.need([streamed, look]);
await readyCast([streamed]);
assert.deepEqual(reads, [], 'both versions use the complete cache');
assert.equal(sculpts, 0);

await human.clear();
await readyCast([{ ...look, strands: false }]);
assert.deepEqual(reads.splice(0), ['body'], 'an older streamed WebGL look uses the matching local body');
await human.clear();
Object.defineProperty(navigator, 'gpu', { value: {}, configurable: true });
setGpuPick('webgpu');
const card = {};
memory.level = 2;
await readyCast([streamed], lifetime(card));
assert.deepEqual(reads.splice(0), ['body'], 'a memory warning skips the large layer while choosing a renderer');
memory.level = 0;
ownedBy(card, () => human.need([streamed]));
assert.deepEqual(reads, [], 'a reset after a warning keeps the same body');
release(card);
await human.ready([streamed]);
assert.deepEqual(reads.splice(0), ['detail'], 'a full reader can upgrade once memory recovers');
delete navigator.gpu;
setGpuPick('webgl');
await human.clear();
GPU_AT_PLAY.on = false;
await readyCast([streamed]);
assert.deepEqual(reads.splice(0), ['complete'], 'standalone model readers always get both layers');
await human.clear();
GPU_AT_PLAY.on = true;
delete files[hash + ':strands'];
await readyCast([streamed]);
assert.deepEqual(reads.splice(0), ['complete'], 'the old manifest still has complete heads');
await human.clear();
files[hash + ':strands'] = 'stale.bin';
await readyCast([streamed]);
missing = true;
await human.ready([streamed]);
assert.deepEqual(reads, ['body', 'detail']);
assert.equal(sculpts, 1, 'a missing high-detail file falls back to the original sculpt');
human.need([look]);

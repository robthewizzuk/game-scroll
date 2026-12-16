import assert from 'node:assert/strict';
import { gzipSync } from 'node:zlib';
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

// The worker must send each backing buffer once, even for an uncompressed
// piece whose views all point at a single transport buffer.
const originalFetch = globalThis.fetch, originalSelf = globalThis.self;
let answer, count, detached;
try {
  globalThis.self = {
    postMessage(message, transfer = []) {
      count = transfer.length;
      answer = structuredClone(message, { transfer });
      detached = transfer.every(buffer => buffer.byteLength === 0);
    },
  };
  await import('../../src/kit/models/cast-worker.js');
  const send = key => self.onmessage({ data: { id: 7, data: { key, url: 'head' } } });
  const original = { ...piece, strands };
  globalThis.fetch = async () => new Response(gzipSync(packPiece('head', original)));
  for (const paired of [false, true]) {
    if (paired) strands.P[3] = 0;
    await send('head');
    assert.deepEqual(answer, { id: 7, r: original });
    assert.ok(detached && (paired ? count > 1 : count === 1));
  }
  await send('stale');
  assert.deepEqual(answer, { id: 7, r: null });
  globalThis.fetch = undefined;
  await send('head');
  assert.ok(answer.error, 'a worker without fetch requests the main-thread fallback');
} finally {
  globalThis.fetch = originalFetch;
  if (originalSelf === undefined) delete globalThis.self; else globalThis.self = originalSelf;
}

// A body stays usable without the local high-detail file. Its addressed
// layer restores every ribbon byte, and never validates as a full head.
{
  const { splitHead, readLayer } = await import('../../src/kit/models/cast-cache.js');
  const { readPiece } = await import('../../src/kit/models/cast-read.js');
  strands.P.set([.035, 1.54, -.04, .035, 1.54, -.04]);
  strands.U.set([.03, 0, .03, 0, .03, .72, .03, .72, .83, .2, .83, .2]);
  strands.face = Uint8Array.of(0, 0, 0, 0, 1, 1);
  const shape = { n: 10, strips: { at: samples }, strands: { ...strands, beard: true } };
  const { body, detail } = splitHead(shape);
  assert.deepEqual(body.strands, { layered: true, beard: true, count: 6 });
  assert.equal(body.strips, shape.strips);
  assert.equal(body.strands.P, undefined);
  assert.throws(() => splitHead({}), /strand/);
  const raw = packPiece('head:strands', detail);
  const restore = (key, n, count) => readLayer(key, raw.buffer, n, count);
  assert.deepEqual(restore('head', 10, 6), shape.strands);
  assert.throws(() => restore('other', 10, 6), /Stale/);
  assert.throws(() => restore('head', 12, 6), /Mismatched/);
  assert.throws(() => restore('head', 10, 8), /Mismatched/);
  assert.throws(() => unpackPiece('head', packPiece('head:body', body).buffer), /Stale/);
  // The older compact form is still used for a different set of attributes.
  const legacy = { ...shape, strands: { ...strands, N: new Float32Array(strands.N) } };
  assert.deepEqual(unpackPiece('old', packPiece('old', legacy).buffer), legacy);

  const length = new DataView(raw.buffer).getUint32(0, true);
  const header = JSON.parse(new TextDecoder().decode(raw.subarray(4, 4 + length)));
  const fields = header.piece.strands, base = Math.ceil((length + 4) / 8) * 8;
  assert.equal(fields.$ribbon.bytes, 4);
  assert(Number.isInteger(fields.$ribbon.check));
  function damaged(field, offset, value) {
    const copy = raw.slice();
    copy[base + fields[field].offset + offset] ^= value;
    return copy;
  }
  const drift = damaged('T', 0, 1);
  const check = data => readLayer('head', data.buffer, 10, 6);
  assert.throws(() => check(drift), /tangent mismatch/);
  assert.throws(() => check(damaged('I', 0, 2)), /links/);
  assert.throws(() => check(damaged('I', 2, 1)), /header/);
  assert.throws(() => check(raw.slice(0, -8)));
  const short = raw.slice();
  fields.P.length--;
  const metadata = new TextEncoder().encode(JSON.stringify(header));
  assert.equal(metadata.length, length);
  short.set(metadata, 4);
  assert.throws(() => check(short), /ribbon field/);
  // An implementation that predicts a different rounded direction must
  // fall back to a normal sculpt, never publish a different tangent.
  const sqrt = Math.sqrt;
  let arithmeticFailure;
  try {
    Math.sqrt = x => sqrt(x) * 1.0001;
    check(raw);
  } catch (e) { arithmeticFailure = e; }
  finally { Math.sqrt = sqrt; }
  assert.match(arithmeticFailure?.message, /tangent mismatch/);
  try {
    const data = {
      body: packPiece('head:body', body),
      layer: raw,
      drift,
      full: packPiece('head', shape),
      bad: packPiece('head:strands', { ...detail, points: 12 }),
    };
    const fetched = [];
    globalThis.fetch = async url => {
      fetched.push(url);
      return data[url] ? new Response(gzipSync(data[url])) : new Response(null, { status: 404 });
    };
    let reply, shortTransferred, runsTransferred;
    globalThis.self = {
      postMessage(m, transfer) {
        const short = (m.r?.strands || m.r)?.reducedI;
        const runs = (m.r?.strands || m.r)?.closeRuns;
        reply = structuredClone(m, { transfer });
        shortTransferred = short?.buffer.byteLength === 0;
        runsTransferred = runs?.buffer.byteLength === 0;
      },
    };
    await import('../../src/kit/models/cast-worker.js?layer');
    const request = { key: 'head', url: 'body', layered: true };
    const send = options => self.onmessage({ data: { id: 42, data: options } });
    await send(request);
    assert.deepEqual(reply, { id: 42, r: body });
    assert.deepEqual(fetched.splice(0), ['body'], 'WebGL does not request strand data');
    await send({ ...request, layer: 'layer' });
    assert.deepEqual(reply, { id: 42, r: shape });
    assert.deepEqual(fetched.splice(0), ['body', 'layer'], 'both parts requested for WebGPU');
    await send({ key: 'head', url: 'layer', points: 10, count: 6 });
    assert.deepEqual(reply, { id: 42, r: shape.strands });
    assert.deepEqual(fetched.splice(0), ['layer'], 'a new backend reuses the head and requests only its strands');
    assert.deepEqual(await readPiece({ ...request, layer: 'layer' }), shape, 'same result without workers');
    for (const layer of ['missing', 'bad', 'full', 'drift']) {
      await send({ ...request, layer });
      assert.deepEqual(reply, { id: 42, r: null }, 'missing or mismatched data asks for the original sculpt');
    }
    await send({ key: 'head', url: 'full' });
    assert.deepEqual(reply, { id: 42, r: shape }, 'old complete sculpt remains valid');
    await send({ key: 'head', url: 'body' });
    assert.deepEqual(reply, { id: 42, r: null }, 'a reduced head is never read as a full one');

    // Two disconnected ribbons. Cull the second, leaving the original
    // indices available to a twin close to the camera.
    const mixed = { ...shape.strands };
    for (const [k, a] of Object.entries(mixed)) {
      if (ArrayBuffer.isView(a)) mixed[k] = new a.constructor([...a, ...a]);
    }
    mixed.I.set([6, 7, 8, 7, 9, 8], 6);
    for (let i = 12; i < mixed.U.length; i += 2) mixed.U[i] = .5;
    const parts = splitHead({ ...shape, strands: mixed });
    data.body = packPiece('head:body', parts.body);
    data.layer = packPiece('head:strands', parts.detail);
    const joined = { ...request, layer: 'layer' };
    const expected = { ...mixed, reducedI: mixed.I.slice(0, 6), closeRuns: new Uint32Array([6, 0, 6]) };
    await send(joined);
    assert.deepEqual(reply.r.strands, expected);
    assert(shortTransferred, 'the worker transferred the short index with the full head');
    assert(runsTransferred, 'the worker transferred the close-up ranges with the full head');
    await send({ key: 'head', url: 'layer', points: 10, count: 12 });
    assert.deepEqual(reply.r, expected);
    assert(shortTransferred, 'a renderer upgrade transfers the same index with just its layer');
    assert(runsTransferred, 'a renderer upgrade also transfers the close-up ranges');
    assert.deepEqual((await readPiece(joined)).strands, mixed, 'the transient index is absent on disk');
  } finally {
    globalThis.fetch = originalFetch;
    if (originalSelf === undefined) delete globalThis.self; else globalThis.self = originalSelf;
  }
}

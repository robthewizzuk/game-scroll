import assert from 'node:assert/strict';
import { gzipSync } from 'node:zlib';
import { createHash } from 'node:crypto';
import { readCast, readStreet } from '../../src/kit/models/cast-read.js';
import { packPiece } from '../../src/kit/models/cast-cache.js';

const fetch = globalThis.fetch, bytes = gzipSync('ready');
try {
  globalThis.fetch = async (_, { signal }) => new Response(new ReadableStream({
    start(controller) {
      let i = 0;
      const timer = setInterval(() => {
        controller.enqueue(bytes.subarray(i, i += 5));
        if (i >= bytes.length) { clearInterval(timer); controller.close(); }
      }, 50);
      signal.addEventListener('abort', () => { clearInterval(timer); controller.error(signal.reason); });
    },
  }));
  // Transfer takes 250 ms, but data arrives well inside each idle window.
  assert.equal(new TextDecoder().decode(await readCast('head', 180)), 'ready');
  await assert.rejects(readCast('head', 180, 90), { name: 'AbortError' });
  globalThis.fetch = (_, { signal }) => new Promise((_, reject) => {
    signal.addEventListener('abort', () => reject(signal.reason));
  });
  await assert.rejects(readCast('stalled', 20), { name: 'AbortError' });

  const key = 'street-0123456789abcdef', record = { index: new Uint16Array([2, 0, 1]) };
  const good = packPiece(key, record);
  const file = data => 'cast-' + key + '-' + createHash('sha256').update(data).digest('hex') + '.bin';
  const abort = new AbortController(), stalled = readStreet(file(good), abort);
  abort.abort();
  await assert.rejects(stalled, { name: 'AbortError' });
  let data = good, requests = 0;
  globalThis.fetch = async () => { requests++; return new Response(gzipSync(data)); };
  assert.equal(await readStreet('old.bin'), null);
  const decompress = globalThis.DecompressionStream;
  const response = globalThis.fetch;
  try {
    let flushed = false;
    globalThis.fetch = async () => new Response(bytes);
    globalThis.DecompressionStream = class extends TransformStream {
      constructor() {
        super({ flush() { flushed = true; return new Promise(() => {}); } });
      }
    };
    await assert.rejects(readCast('decoder', 100, 100), { name: 'AbortError' });
    assert(flushed, 'all bytes arrived before the decoder stalled');
    globalThis.fetch = () => new Promise(() => {});
    await assert.rejects(readCast('silent bridge', 20), { name: 'AbortError' });
  } finally { globalThis.DecompressionStream = decompress; globalThis.fetch = response; }
  try {
    globalThis.DecompressionStream = undefined;
    assert.equal(await readStreet(file(good)), null);
  } finally { globalThis.DecompressionStream = decompress; }
  assert.equal(requests, 0, 'older manifests and WebViews do not fetch anything');
  // The optional index can be recomputed. Sculpting the entire opening
  // cast on a WebView without DecompressionStream can take tens of seconds.
  try {
    globalThis.DecompressionStream = undefined;
    const file = gzipSync(good);
    globalThis.fetch = async () => new Response(file);
    assert.deepEqual(new Uint8Array(await readCast('body')), good);
    file[file.length - 8] ^= 1;
    await assert.rejects(readCast('bad crc'), /Damaged cast/);
    file.writeUInt32LE(0xffffffff, file.length - 4);
    await assert.rejects(readCast('bad size'), /Invalid cast size/);
  } finally { globalThis.DecompressionStream = decompress; globalThis.fetch = response; }
  assert.deepEqual(await readStreet(file(good)), record);
  data = good.slice();
  data[data.length - 8] ^= 1;
  assert.equal(await readStreet(file(good)), null, 'a valid gzip with one changed index fails the digest');
  data = packPiece('street-older', record);
  await assert.rejects(readStreet(file(data)), /Stale cast cache/);
} finally { globalThis.fetch = fetch; }

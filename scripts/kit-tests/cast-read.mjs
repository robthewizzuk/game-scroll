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
  try {
    globalThis.DecompressionStream = undefined;
    assert.equal(await readStreet(file(good)), null);
  } finally { globalThis.DecompressionStream = decompress; }
  assert.equal(requests, 0, 'older manifests and WebViews do not fetch anything');
  assert.deepEqual(await readStreet(file(good)), record);
  data = good.slice();
  data[data.length - 8] ^= 1;
  assert.equal(await readStreet(file(good)), null, 'a valid gzip with one changed index fails the digest');
  data = packPiece('street-older', record);
  await assert.rejects(readStreet(file(data)), /Stale cast cache/);
} finally { globalThis.fetch = fetch; }

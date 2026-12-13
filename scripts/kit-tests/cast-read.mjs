import assert from 'node:assert/strict';
import { gzipSync } from 'node:zlib';
import { readCast } from '../../src/kit/models/cast-read.js';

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
} finally { globalThis.fetch = fetch; }

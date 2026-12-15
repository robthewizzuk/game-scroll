import assert from 'node:assert/strict';
import { gzipSync, gunzipSync, inflateRawSync } from 'node:zlib';
import { compressedText, gzipText, readGzipText } from '../../src/compression.js';

const text = JSON.stringify({ title: 'A turn 🎲 دور', cells: '界ab'.repeat(50000) });
const { stream } = Blob.prototype;
const { CompressionStream } = globalThis;
let data;
try {
  // An outgoing document can no longer read WebKit's internal URL for a new blob.
  Blob.prototype.stream = () => { throw Error('This document is navigating away'); };
  const slot = await compressedText(text, 'deflate-raw').arrayBuffer();
  assert.equal(inflateRawSync(new Uint8Array(slot)).toString(), text);
  data = await gzipText(text);
  assert.ok(data instanceof Blob && data.size < text.length);
  assert.equal(gunzipSync(new Uint8Array(await data.arrayBuffer())).toString(), text);
  globalThis.CompressionStream = undefined;
  assert.equal(await gzipText(text), text);
} finally {
  Blob.prototype.stream = stream;
  globalThis.CompressionStream = CompressionStream;
}
assert.equal(await readGzipText(data), text);
assert.equal(await readGzipText(new Blob([gzipSync(text)])), text);
assert.equal(await readGzipText(text), text);
await assert.rejects(readGzipText(new Blob(['broken'])));

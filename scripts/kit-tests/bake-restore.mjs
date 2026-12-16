// A single stalled decoder must not hold the first 3D Play open.
import assert from 'node:assert/strict';
import { warm, get, drop, held, put, clear } from '../../src/kit/models/cache.js';
import { memory } from '../../src/kit/memory.js';

const entries = [], turns = () => new Promise(resolve => setImmediate(resolve));
const db = {
  transaction() {
    const tx = { objectStore: () => ({
      getAll: () => ({ result: entries.slice() }),
      put: e => entries.push(e), clear: () => { entries.length = 0; },
    }) };
    queueMicrotask(() => tx.oncomplete());
    return tx;
  },
};
Object.defineProperty(globalThis, 'indexedDB', { value: { open() {
  const request = { result: db };
  queueMicrotask(() => request.onsuccess());
  return request;
} } });
const layer = () => new ImageBitmap();
globalThis.ImageBitmap = class {
  width = 2; height = 2; closed = 0;
  close() { this.closed++; }
};
globalThis.createImageBitmap = blob => Promise.resolve(blob);
const entry = key => ({ key, w: 2, h: 2, f: 2, t: 10, layers: { col: layer(), h: layer(), r: layer() } });
const good = entry('good'), incomplete = entry('missing'), wrong = entry('wrong'), slow = entry('slow');
delete incomplete.layers.h;
wrong.layers.r.width = 4;
let resume;
slow.layers.h = new Promise(r => { resume = r; });
entries.push(good, incomplete, wrong, slow);
await warm();
assert.equal(get('good').layers.col, good.layers.col);
assert.equal(held().bakes, 1, 'only complete textures are visible');
assert.equal(slow.layers.col.closed, 1, 'a stalled decode releases earlier layers');
assert.equal(wrong.layers.col.closed, 1);
assert.equal(wrong.layers.r.closed, 1);
const late = layer();
resume(late);
await turns();
assert.equal(late.closed, 1);
assert.equal(get('slow'), null);

entries.length = 0;
const trimmed = entry('trimmed');
trimmed.layers.r = new Promise(r => { resume = r; });
entries.push(trimmed);
const work = warm();
await turns();
assert.equal(drop(), 1);
assert.equal(good.layers.h.closed, 1);
const last = layer();
resume(last);
await work;
assert.equal(get('trimmed'), null, 'a late decode cannot undo a memory trim');
assert.equal(trimmed.layers.h.closed, 1);
assert.equal(last.closed, 1);
memory.level = 2;
entries.push(entry('ignored'));
await warm();
assert.equal(held().bakes, 0);

// Clearing between Play and a slow toBlob callback must work even if
// another Play has since painted a fresh texture with the same name.
memory.level = 0;
const canvas = toBlob => ({ width: 2, height: 2, toBlob });
put('road', { col: canvas(done => { resume = done; }) });
await turns();
await clear();
put('road', { col: canvas(done => done('new')) });
await turns();
resume('old');
await turns();
assert.deepEqual(entries.map(e => e.layers.col), ['new']);

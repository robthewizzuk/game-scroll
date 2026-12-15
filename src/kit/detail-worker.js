// Cluster detail's builds, off the main thread (detail.js asks; detail-build.js does the work), and real
// surface detail's (relief.js asks; relief-build.js does the work). A build is
// also saved in the app's own IndexedDB under the key detail.js gives it (the mesh's content), so the
// next launch reads it back instead of building: 'get' answers with the saved build or null, 'build'
// builds, saves and answers. The newest builds stay, subject to the shared disk budget.
import { cacheStore } from './cache-store.js';
import { buildFrom, levelsFrom, buildReady, buffersOf, BUILD_VERSION } from './detail-build.js';
import { buildRelief, reliefReady, reliefClusters, reliefBuffers } from './relief-build.js';
import { cachePut } from './cache-budget.js';

// (192 MB: real surface detail is big, 11 MB for one brick wall, and Solis Bay's builds alone came to 65 MB, so at 64 MB
// every launch threw out what it had just kept and built a dozen of them again)
const DB = 'gs-detail';
const { open, tx } = cacheStore(DB, ['builds', 'when']);
const bytesOf = d => (d.error ? levelBuffers(d) : buffersOf(d)).reduce((n, b) => n + b.byteLength, 0)
  + (d.relief ? reliefBuffers(d.relief).reduce((n, b) => n + b.byteLength, 0) : 0);
// (a set of whole levels, for copies: detail-build.js buildLevels, may hold none: a mesh that won't simplify)
const good = d => d && d.version === BUILD_VERSION && d.index && d.start && (d.levels >= 0 && d.error ? d.start.length === d.levels : d.index.length > 0 && d.start.length > 0 && d.gFirst && d.roots > 0);
const levelBuffers = d => [d.index, d.start, d.count, d.error].map(a => a.buffer);
async function saved(key) {
  const db = await open(); if (!db) return null;
  const d = await tx(db, 'readonly', b => b.get(key)); if (!good(d)) return null;
  tx(db, 'readwrite', (b, w) => w.put({ t: Date.now(), bytes: bytesOf(d) }, key));   // used just now: the last to be thrown away
  return d;
}
async function save(key, d) {
  const db = await open(); if (!db) return;
  // Once IndexedDB has copied the buffers they can be handed to the page.
  await cachePut(db, 'detail', key, d, bytesOf(d), { background: true });
}
self.onmessage = async e => {
  const { id, op, key } = e.data;
  try {
    if (op === 'get') { const d = await saved(key); self.postMessage({ id, r: d }, d ? (d.error ? levelBuffers(d) : [...buffersOf(d), ...(d.relief ? reliefBuffers(d.relief) : [])]) : []); }
    // whole detail levels for a mesh drawn as copies (hd3d.js autoCopies)
    else if (op === 'levels') { await buildReady; const d = levelsFrom(e.data.input, e.data.opts); await save(key, d); self.postMessage({ id, r: d }, levelBuffers(d)); }
    // real surface detail (relief-build.js): the mesh with its material's bumps made real, and its clusters, in one go
    else if (op === 'relief') {
      await Promise.all([buildReady, reliefReady]);
      const r = buildRelief(e.data.input, e.data.opts), d = reliefClusters(r, e.data.input, buildFrom, e.data.cluster);
      await save(key, d); self.postMessage({ id, r: d }, [...buffersOf(d), ...reliefBuffers(d.relief)]);
    }
    else if (op === 'build') { await buildReady; const d = buildFrom(e.data.input, e.data.opts); await save(key, d); self.postMessage({ id, r: d }, buffersOf(d)); }
    else if (op === 'clear') { const db = await open(); if (db) await tx(db, 'readwrite', (b, w) => { b.clear(); w.clear(); }); self.postMessage({ id, r: true }); }
    else self.postMessage({ id, error: 'unknown job' });
  } catch (err) { self.postMessage({ id, error: String(err && err.message || err) }); }
};

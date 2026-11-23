// Rendered sounds kept from one launch to the next (a gun's takes and clicks, a place's tails, a film score's stems:
// job-worker.js 'sound'). Each is plain numbers worked out from its options alone, so the same options give the
// same buffers, sample for sample; Solis Bay asks for about a hundred of them as it loads, seconds of the workers'
// time on a phone that the loading screen's textures and people stood beside. Kept in IndexedDB ('gs-sounds') by
// the options and the version of the code that renders them (the build's hash of sound-render.js and
// score-render.js and what they import), the newest kept up to CAP bytes. Read and written inside the worker:
// the main thread never touches it. No version (the dev server, tests in Node): nothing is kept.
const DB = 'gs-sounds', CAP = 48 * 1048576;
const VERSION = typeof __GS_SOUND__ === 'string' ? __GS_SOUND__ : null;   // eslint-disable-line no-undef
/** v: the code version kept renders belong to (tests set one). */
export const SOUNDS = { v: VERSION };
let dbp = null;
const open = () => dbp ||= new Promise(res => {
  try {
    if (!SOUNDS.v || typeof indexedDB === 'undefined') { res(null); return; }
    const rq = indexedDB.open(DB, 1);
    rq.onupgradeneeded = () => { rq.result.createObjectStore('sounds'); rq.result.createObjectStore('when'); };
    rq.onsuccess = () => res(rq.result); rq.onerror = rq.onblocked = () => res(null);
  } catch (e) { res(null); }
});
const tx = (db, mode, fn) => new Promise(res => {
  try { const t = db.transaction(['sounds', 'when'], mode), r = fn(t.objectStore('sounds'), t.objectStore('when')); t.oncomplete = () => res(r?.result); t.onerror = t.onabort = () => res(null); }
  catch (e) { res(null); }
});
const bytesOf = v => Array.isArray(v) ? v.reduce((n, a) => n + (a?.byteLength || 0), 0) : 0;
/** The key a sound's options are kept by (null: nothing is kept here). */
export const soundKey = o => SOUNDS.v ? SOUNDS.v + '|' + JSON.stringify(o) : null;
/** The kept render for this key, or null. */
export async function keptSound(key) {
  if (!key) return null;
  const db = await open(); if (!db) return null;
  const v = await tx(db, 'readonly', s => s.get(key));
  if (!Array.isArray(v) || !v.every(a => a instanceof Float32Array)) return null;
  tx(db, 'readwrite', (s, w) => w.put({ t: Date.now(), bytes: bytesOf(v) }, key));   // (used just now: the last to go)
  return v;
}
/** Keeps a render (before its buffers are handed to the page: the store copies them as they are put). */
export async function keepSound(key, v) {
  if (!key || !Array.isArray(v) || !v.length || !v.every(a => a instanceof Float32Array)) return;
  const db = await open(); if (!db) return;
  await tx(db, 'readwrite', (s, w) => { s.put(v, key); w.put({ t: Date.now(), bytes: bytesOf(v) }, key); });
  const keys = await tx(db, 'readonly', (s, w) => w.getAllKeys()), whens = await tx(db, 'readonly', (s, w) => w.getAll());
  if (!keys || !whens) return;
  const all = keys.map((k, i) => ({ k, ...whens[i] })).sort((a, b) => b.t - a.t), old = []; let sum = 0;
  for (const e of all) { sum += e.bytes || 0; if (sum > CAP && e.k !== key) old.push(e.k); }
  if (old.length) await tx(db, 'readwrite', (s, w) => { for (const k of old) { s.delete(k); w.delete(k); } });
}

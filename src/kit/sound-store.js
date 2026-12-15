// Rendered sounds kept from one launch to the next (a gun's takes and clicks, a place's tails, a film score's stems:
// job-worker.js 'sound'). Each is plain numbers worked out from its options alone, so the same options give the
// same buffers, sample for sample; Solis Bay asks for about a hundred of them as it loads, seconds of the workers'
// time on a phone that the loading screen's textures and people stood beside. Kept in IndexedDB ('gs-sounds') by
// the options and the version of the code that renders them (the build's hash of sound-render.js and
// score-render.js and what they import), the newest kept within the shared disk budget. Read and written inside the worker:
// the main thread never touches it. No version (the dev server, tests in Node): nothing is kept.
import { cacheStore } from './cache-store.js';
import { cachePut } from './cache-budget.js';
const DB = 'gs-sounds';
const VERSION = typeof __GS_SOUND__ === 'string' ? __GS_SOUND__ : null;   // eslint-disable-line no-undef
/** v: the code version kept renders belong to (tests set one). */
export const SOUNDS = { v: VERSION };
const { open, tx } = cacheStore(DB, ['sounds', 'when'], { enabled: () => SOUNDS.v });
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
  await cachePut(db, 'sounds', key, v, bytesOf(v));
}

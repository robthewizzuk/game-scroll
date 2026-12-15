// Sculpted shapes kept across launches (gs.models.sculpt): a shape made in a background worker is saved in the app's own
// IndexedDB, and the next launch reads it back rather than sculpting it again (a generated sword, a game's rocks). Kept by
// size and last use: the newest 32 MB. Like people's saved pieces, a build stamps them with a hash of the sculptor's own
// source files (vite.config.js sculptVersions), so a shape made by other workings is never used; under the dev server
// and in tests there is no stamp and nothing is kept (a file edited there must never be drawn from a mesh made before).
// Kit use only.

import { cacheStore } from '../cache-store.js';
import { CACHE_BYTES, cachePut } from '../cache-budget.js';
const DB = 'gs-sculpts', BYTES = CACHE_BYTES.sculpts;
let VERSION = typeof __GS_SCULPT_MESH__ === 'string' ? __GS_SCULPT_MESH__ : null;   // eslint-disable-line no-undef
let index = null, warming = null;   // index: id -> { t, bytes } of what is kept (read once, at warm())

const { open, tx } = cacheStore(DB, ['shapes', 'when']);

// a key (all a shape depends on, as JSON) to a short id: two 32-bit FNV-1a hashes and its length
function idOf(key) {
  let a = 0x811c9dc5, b = 0x01000193 ^ key.length;
  for (let i = 0; i < key.length; i++) { const c = key.charCodeAt(i); a = Math.imul(a ^ c, 0x01000193); b = Math.imul(b ^ c, 0x5bd1e995) ^ (b >>> 15); }
  return VERSION + ':' + (a >>> 0).toString(36) + (b >>> 0).toString(36) + key.length.toString(36);
}
const arraysOf = a => a?.parts ? a.parts : [a];
const sizeOf = a => arraysOf(a).reduce((s, p) => s + ['P', 'N', 'U', 'C', 'I'].reduce((t, k) => t + (p?.[k]?.byteLength || 0), 0), 0);
const good = a => !!a && arraysOf(a).every(p => p && p.P?.length > 0 && p.P.length % 3 === 0 && p.N?.length === p.P.length && p.U?.length === p.P.length / 3 * 2 && p.I?.length % 3 === 0);

/** Reads which shapes are kept (the 3D parts wait for this while loading; never rejects). */
export function warm() {
  if (!VERSION) return Promise.resolve();
  return warming ||= (async () => {
    const db = await open(); if (!db) return;
    // Another tab may be writing. Read keys and sizes from the same snapshot.
    const rows = await tx(db, 'readonly', (s, w) => ({ result: [w.getAllKeys(), w.getAll()] }));
    if (!rows) return;
    const [keys, when] = rows.map(r => r.result);
    const own = new Map(), old = [];
    keys.forEach((k, i) => (String(k).startsWith(VERSION + ':') && when[i]?.bytes ? own.set(k, when[i]) : old.push(k)));
    if (old.length) tx(db, 'readwrite', (s, w) => { for (const k of old) { s.delete(k); w.delete(k); } });   // made by other workings: never used again
    index = own;
  })();
}
/** Whether a shape is kept (known at once, so a loading card can wait for it rather than sculpt it). */
export const has = key => !!index && index.has(idOf(key));
/** The kept arrays for a shape, or null. */
export async function get(key) {
  if (!has(key)) return null;
  const db = await open(), id = idOf(key); if (!db) return null;
  const a = await tx(db, 'readonly', s => s.get(id));
  if (a === null) return null;   // A timed-out or aborted read tells us nothing about the saved mesh.
  if (!good(a)) { index.delete(id); tx(db, 'readwrite', (s, w) => { s.delete(id); w.delete(id); }); return null; }
  const e = index.get(id); if (e) { e.t = Date.now(); tx(db, 'readwrite', (s, w) => w.put(e, id)); }   // used just now: the last to be thrown away
  return a;
}
/** Keeps a shape's arrays ({ P, N, U, C?, I } or { parts: [...] }); the oldest go once they pass 32 MB. */
export async function put(key, a) {
  if (!index || !good(a)) return;
  const db = await open(); if (!db) return;
  const id = idOf(key), e = { t: Date.now(), bytes: sizeOf(a) };
  if (e.bytes > BYTES / 4) return;
  const dropped = keys => { for (const k of keys) index.delete(k); };
  if (await cachePut(db, 'sculpts', id, a, e.bytes, { dropped })) index.set(id, e);
}
/** What is kept: { shapes, bytes } (for the second-start check and tests). */
export const kept = () => { let bytes = 0; for (const v of index?.values() || []) bytes += v.bytes; return { shapes: index?.size || 0, bytes }; };
/** Tests: a version to keep under (null: off), and forget what was read. */
export function stampForTests(v) { VERSION = v; index = null; warming = null; }

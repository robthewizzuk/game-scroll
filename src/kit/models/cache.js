// Textures made in code, kept across launches (gs.models materials): the first time a material is
// made its pictures are saved, squeezed as lossless WebP, in the app's own IndexedDB; next launch they are
// read back while the 3D parts load, so making it again costs nothing. The newest 64 stay.
//
// When the phone runs short of memory (src/kit/memory.js: low or critical) the pictures read back are let
// go of (a material already made keeps its own; one made after that is painted again), and read back once
// memory is fine again.
// Kit use only (games can't reach storage; they just ask gs.models for a material).
import { cacheStore } from '../cache-store.js';
import { memory, onMemory } from '../memory.js';

const DB = 'gs-bakes', STORE = 'bakes', KEEP = 64;
// (lossless: saved at WebP's quality 1, which Chrome writes without loss, the same bytes back as were painted. They were saved
// at .92 until 11-23, which changed most of a picture's bytes, by up to 157 of 255 in a noisy one: every launch after the first
// drew blurrier, blockier bricks and bumps than the first, and the real surface detail built from a height picture got a new
// key, so it was built again. FORMAT 2 marks the lossless ones; an older entry is painted again once.)
const FORMAT = 2;
const mem = new Map();   // key -> { w, h, layers: { name: ImageBitmap } }
let saved = new Set(); // the keys in the database, so a bake painted again isn't saved twice
let dropped = false, generation = 0;
const { open, tx } = cacheStore(DB, [STORE]);

/** Reads the saved bakes into memory (the 3D parts wait for this while loading; never rejects). */
export async function warm() {
  if (memory.level >= 2) { dropped = true; return; }
  const visit = generation;
  const db = await open(); if (!db) return;
  let all = await tx(db, 'readonly', s => s.getAll()); if (!all || visit !== generation) return;
  all = all.filter(e => e && typeof e.key === 'string');
  all.sort((a, b) => b.t - a.t);
  const old = all.filter(e => e.f !== FORMAT); if (old.length) { tx(db, 'readwrite', s => { for (const e of old) s.delete(e.key); }); all = all.filter(e => e.f === FORMAT); }
  if (!all.length) return;
  if (all.length > KEEP) tx(db, 'readwrite', s => { for (const e of all.slice(KEEP)) s.delete(e.key); });
  // A successful DB read can still leave Play waiting on a stalled image
  // decoder. One deadline for the entire batch. The normal recipe paints
  // any miss, and a late answer cannot replace that paint or undo a trim.
  const pending = new Set();
  let timer, finished = false;
  const decode = async e => {
    if (mem.has(e.key) || !e.layers?.col || !e.layers.h || !e.layers.r) return;
    const layers = {};
    try {
      for (const [k, blob] of Object.entries(e.layers)) {
        const b = await createImageBitmap(blob);
        if (finished || visit !== generation || mem.has(e.key) || b.width !== e.w || b.height !== e.h) {
          b.close?.(); return;
        }
        pending.add(b); layers[k] = b;
      }
      for (const b of Object.values(layers)) pending.delete(b);
      mem.set(e.key, { w: e.w, h: e.h, layers }); saved.add(e.key);
    } catch { /* a bad entry is just made again */ }
  };
  await Promise.race([Promise.all(all.slice(0, KEEP).map(decode)), new Promise(r => { timer = setTimeout(r, 900); })]);
  finished = true; clearTimeout(timer);
  for (const b of pending) b.close?.();
  pending.clear();
}
/** The saved pictures for key ({ w, h, layers }), or null. */
export const get = key => mem.get(key) || null;
/** Saves canvases (name -> canvas) under key, in the background. */
export function put(key, canvases) {
  const first = Object.values(canvases)[0]; if (!first) return;
  mem.set(key, { w: first.width, h: first.height, layers: canvases });
  if (saved.has(key)) return; saved.add(key);
  const batch = saved;
  (async () => {
    const db = await open(); if (!db) return;
    const layers = {};
    for (const [k, c] of Object.entries(canvases)) {
      const blob = await new Promise(r => { try { c.toBlob(r, 'image/webp', 1); } catch (e) { r(null); } });
      if (!blob || batch !== saved) return; layers[k] = blob;
    }
    tx(db, 'readwrite', s => s.put({ key, w: first.width, h: first.height, t: Date.now(), f: FORMAT, layers }, key));
  })();
}
/** Forgets every saved bake (Settings › clear cache, tests). */
export async function clear() {
  generation++; mem.clear();
  saved = new Set();   // outstanding encoders belong to the previous cache
  const db = await open(); if (db) await tx(db, 'readwrite', s => s.clear());
}

/** Lets go of the pictures read back from storage (they stay saved). Returns how many bakes. */
export function drop() {
  generation++;
  let n = 0;
  for (const [k, e] of mem) {
    const L = Object.values(e.layers);
    if (typeof ImageBitmap === 'undefined' || !L.some(b => b instanceof ImageBitmap)) continue;   // (a canvas painted this run: a material holds it anyway)
    for (const b of L) try { b.close?.(); } catch (_) { /* already gone */ }
    mem.delete(k); n++;
  }
  if (n) dropped = true;
  return n;
}
/** How many bakes are held in memory now, and whether some were let go of (tests, the frame lab). */
export const held = () => ({ bakes: mem.size, dropped });
onMemory(level => {
  if (level >= 2) drop();
  else if (!level && dropped) { dropped = false; warm(); }   // fine again: read them back
});

// The pictures of far-away stand-ins (gs.outdoors impostor(): a tree drawn from three sides onto cards), kept from one
// launch to the next. Baking one draws the tree on the kit's WebGL renderer and reads the picture back, which holds the
// main thread until the graphics chip has drawn it (and everything queued before it): on the test machine Long Shadow's
// three trees were half of its reset(). The picture depends only on the tree's shape, its material and the bake's
// settings, so it is kept (IndexedDB 'gs-impostors') by a fingerprint of those and the app's code version, read back
// before the game is made (gpu.js onFirstPlay, as the saved bakes are), and the bake is skipped. The newest kept up to
// CAP bytes. No code version (the dev server): nothing is kept, so an edited bake is never drawn from an old picture.
const DB = 'gs-impostors', STORE = 'pics', CAP = 32 * 1048576;
const VERSION = typeof __GS_CODE__ === 'string' ? __GS_CODE__ : null;   // eslint-disable-line no-undef
const mem = new Map();   // key -> Uint8Array
let dbp = null, read = null;
/** on: false bakes every time; v: the code version kept pictures belong to (tests set one); made / kept: counts this launch. */
export const IMPOSTORS = { on: true, v: VERSION, made: 0, kept: 0 };
const open = () => dbp ||= new Promise(res => {
  try {
    if (!IMPOSTORS.v || typeof indexedDB === 'undefined') { res(null); return; }
    const rq = indexedDB.open(DB, 1);
    rq.onupgradeneeded = () => rq.result.createObjectStore(STORE);
    rq.onsuccess = () => res(rq.result); rq.onerror = rq.onblocked = () => res(null);
  } catch (e) { res(null); }
});
const tx = (db, mode, fn) => new Promise(res => {
  try { const t = db.transaction(STORE, mode), r = fn(t.objectStore(STORE)); t.oncomplete = () => res(r?.result); t.onerror = t.onabort = () => res(null); }
  catch (e) { res(null); }
});
/** Reads the kept pictures into memory (never rejects). Those of another code version are thrown away. */
export function warmImpostors() {
  return read ||= (async () => {
    const db = await open(); if (!db) return;
    const all = await tx(db, 'readonly', s => s.getAll()); if (!all) return;
    const old = [];
    for (const e of all) if (e && e.v === IMPOSTORS.v && e.px instanceof Uint8Array) { if (!mem.has(e.key)) mem.set(e.key, e.px); } else if (e?.key) old.push(e.key);
    if (old.length) tx(db, 'readwrite', s => { for (const k of old) s.delete(k); });
  })();
}
/** A fingerprint of a bake: the geometry's lists, the material's look, the picture it reads and the settings (null: not one to keep). */
export function impostorKey(geometry, material, settings) {
  if (!IMPOSTORS.v || !IMPOSTORS.on) return null;
  let a = 0x811c9dc5 | 0, b = 0x6a09e667 | 0;
  const word = x => { a = Math.imul(a ^ x, 16777619); b = Math.imul(b ^ x, 0x5bd1e995); b ^= b >>> 13; };
  const words = arr => { if (arr.byteOffset % 4) arr = arr.slice(); const u = new Int32Array(arr.buffer, arr.byteOffset, arr.byteLength >> 2); word(u.length); for (let i = 0; i < u.length; i++) word(u[i]); for (let i = u.length << 2; i < arr.byteLength; i++) word(arr[i]); };
  const str = s => { s = String(s); word(s.length); for (let i = 0; i < s.length; i++) word(s.charCodeAt(i)); };
  for (const n of ['position', 'normal', 'uv', 'color']) { const at = geometry.attributes[n]; str(n); if (at) { word(at.itemSize); words(at.array instanceof Float32Array || at.array instanceof Uint8Array ? at.array : new Float32Array(at.array)); } }
  if (geometry.index) words(geometry.index.array instanceof Uint32Array || geometry.index.array instanceof Uint16Array ? new Uint8Array(geometry.index.array.buffer, geometry.index.array.byteOffset, geometry.index.array.byteLength) : new Uint32Array(geometry.index.array));
  const m = Array.isArray(material) ? material[0] : material;
  str(m ? [m.type, m.color?.getHexString?.(), m.alphaTest, m.vertexColors].join('|') : '-');
  const img = m?.map?.image;
  if (img) {
    // (the picture the material reads: only one whose pixels can be read here back cheaply, a canvas painted in 2D or a texture's own data)
    let px = null;
    try {
      if (img.data && img.width && img.height) px = img.data;
      else if (img.getContext && img.width && img.height) { const g = img.getContext('2d', { willReadFrequently: true }); px = g?.getImageData(0, 0, img.width, img.height).data; }
    } catch (e) { px = null; }
    if (!px) return null;
    word(img.width); word(img.height); words(px instanceof Uint8Array || px instanceof Uint8ClampedArray ? new Uint8Array(px.buffer, px.byteOffset, px.byteLength) : new Float32Array(px));
  }
  str(JSON.stringify(settings));
  return IMPOSTORS.v + ':' + (a >>> 0).toString(36) + (b >>> 0).toString(36);
}
/** The kept picture for this key, or null. */
export function keptImpostor(key, bytes) {
  const px = key ? mem.get(key) : null;
  if (px && px.byteLength === bytes) { IMPOSTORS.kept++; return px.slice(); }
  return null;
}
/** Keeps a picture just baked (written in the background). */
export function keepImpostor(key, px) {
  IMPOSTORS.made++;
  if (!key) return;
  mem.set(key, px.slice());
  (async () => {
    const db = await open(); if (!db) return;
    await tx(db, 'readwrite', s => s.put({ key, v: IMPOSTORS.v, t: Date.now(), px: mem.get(key) }, key));
    // (the newest kept up to CAP)
    const all = await tx(db, 'readonly', s => s.getAll()); if (!all) return;
    all.sort((x, y) => y.t - x.t); let sum = 0; const old = [];
    for (const e of all) { sum += e.px?.byteLength || 0; if (sum > CAP && e.key !== key) old.push(e.key); }
    if (old.length) tx(db, 'readwrite', s => { for (const k of old) s.delete(k); });
  })();
}

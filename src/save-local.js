// Phone-only slots live in gs-local/saves. Open and decompress ahead of make(), then serialize
// writes per game. The last accepted record stays pending until its transaction completes.
import { currentOwner } from './kit/cleanup.js';
import { profileIssue, requireProfile } from './kit/progress.js';
import { StillLoading } from './kit/lazy.js';
import { compressedText } from './compression.js';
import { validDevice } from './util.js';
import { fits, header, idOf, LOCAL_MAX, notify, slotApi, status } from './save-record.js';

const slots = new Map();
export function localStatus(id) {
  const out = status(slots, id);
  if (id !== undefined ? slots.get(id)?.isolated : [...slots.values()].some(s => s.isolated)) out.isolated = true;
  return out;
}
function available() { try { return !!globalThis.indexedDB; } catch { return false; } }
let opening;
function database() {
  return opening ||= new Promise((resolve, reject) => {
    const rq = indexedDB.open('gs-local', 1);
    let blocked = false;
    rq.onupgradeneeded = () => rq.result.createObjectStore('saves');
    rq.onblocked = () => { blocked = true; reject(new Error('blocked')); };
    rq.onerror = () => reject(rq.error);
    rq.onsuccess = () => {
      const db = rq.result;
      if (blocked) { db.close(); return; }
      db.onclose = db.onversionchange = () => { db.close(); opening = null; };
      resolve(db);
    };
  }).catch(e => { opening = null; throw e; });
}

// Check again inside the transaction. A newer app may add metadata without
// changing the timestamp or revision of the move.
function localHeader(row) {
  const stamp = header(row);
  if (!stamp || Object.keys(row).some(k => !['t', 'v', 'r', 'w', 'text', 'z', 'gone', 'device'].includes(k))) return null;
  if (row.gone ? row.z !== undefined || row.text !== undefined : (row.z === undefined) === (row.text === undefined)) return null;
  if (row.text !== undefined && typeof row.text !== 'string') return null;
  if (row.z !== undefined && (!(row.z instanceof Uint8Array) || row.z.length > LOCAL_MAX * 3 + 1024)) return null;
  return stamp;
}
function unchanged(base, row) {
  if (!base) return row === undefined;
  if (!localHeader(row) || base.device !== row.device || base.t !== row.t || base.v !== row.v || base.r !== row.r || base.w !== row.w ||
      base.gone !== row.gone || base.text !== row.text || base.z?.length !== row.z?.length) return false;
  // Legacy writes can share a millisecond with no revision to tell them apart.
  if (base.z) for (let i = 0; i < base.z.length; i++) if (base.z[i] !== row.z[i]) return false;
  return true;
}
function writeTransaction(db) {
  try { return db.transaction('saves', 'readwrite', { durability: 'strict' }); }
  catch (error) {
    if (!(error instanceof TypeError) && error?.name !== 'NotSupportedError') throw error;
    return db.transaction('saves', 'readwrite');   // older WebViews
  }
}
// Read and check the existing record in the very same transaction as the put. A second tab may
// have opened an updated game while this tab was playing, or while compression was in flight.
function transact(db, s, put) {
  return new Promise((resolve, reject) => {
    requireProfile();
    const tx = put ? writeTransaction(db) : db.transaction('saves', 'readonly');
    const store = tx.objectStore('saves'), rq = store.get(s.id);
    function abort() {
      try { tx.abort(); }
      catch (error) { reject(error); }  // a pending request can fail after the transaction has already aborted
    }
    let conflict = false;
    if (put) rq.onsuccess = () => {
      if (!unchanged(s.base, rq.result)) { conflict = true; return; }
      try {
        requireProfile();   // the page may have been parked while compression or the transaction waited
        const write = store.put(put, s.id);
        write.onsuccess = () => { if (write.result !== s.id || profileIssue()) abort(); };
        write.onerror = abort;
      } catch { abort(); }
    };
    rq.onerror = abort;
    tx.oncomplete = () => resolve(put ? !conflict : rq.result);
    tx.onabort = () => reject(tx.error);
  });
}

async function pack(rec) {
  if (rec.gone || typeof CompressionStream !== 'function') return rec;
  try {
    const { text, ...stamp } = rec;
    return { ...stamp, z: new Uint8Array(await compressedText(text, 'deflate-raw').arrayBuffer()) };
  } catch { return rec; }   // older WebViews with CompressionStream but no deflate-raw
}
// A small damaged row can expand far beyond a slot. Bound the decoded
// bytes as they arrive and reject broken UTF-8 before parsing the JSON.
async function inflateText(z, limit) {
  const reader = new Response(z).body.pipeThrough(new DecompressionStream('deflate-raw')).getReader();
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let text = '', bytes = 0;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) return text + decoder.decode();
      bytes += value.byteLength;
      if (bytes > limit) return null;
      text += decoder.decode(value, { stream: true });
    }
  } finally { await reader.cancel().catch(() => {}); }
}
async function unpack(row) {
  const stamp = localHeader(row);
  if (!stamp) return null;
  if (row.gone) return { ...stamp, gone: true };
  let text = row.text;
  if (row.z !== undefined) {
    text = await inflateText(row.z, stamp.r === undefined ? LOCAL_MAX * 3 : LOCAL_MAX);
  }
  if (!fits(text, LOCAL_MAX, stamp.r === undefined)) return null;
  JSON.parse(text);
  return { ...stamp, text };
}

function read(s) {
  if (s.reading) return s.reading;
  notify();
  return s.reading = (async () => {
    let db;
    try {
      db = await database();
      const row = await transact(db, s);
      // A site may lose Web Storage while IndexedDB survives. The writer
      // on a legacy record is not necessarily an installation identifier.
      if (row?.device !== undefined) {
        if (!validDevice(row.device)) throw Error('Invalid phone save identity');
        if (row.device !== requireProfile()) { s.isolated = true; throw Error('Phone save belongs to another installation'); }
      }
      const rec = row === undefined ? null : await unpack(row);
      requireProfile();
      if (row !== undefined && !rec) throw new Error('Invalid phone save');
      // A session fallback may only be flushed into a confirmed empty slot. On recovery, the
      // previously unread data on disk takes precedence over provisional changes.
      if (rec || !s.pending) { s.rec = rec; s.pending = false; }
      s.base = row;
      s.offline = s.bad = s.blocked = s.isolated = false;
    } catch (e) {
      // If opening the database fails, keep a session-only slot. A failed read of an existing
      // database (including corrupt data) blocks writes until a successful re-read.
      s.offline = !db;
      if (db) s.bad = true;
      console.warn('[save] could not read phone save', e);
    } finally { s.reading = null; notify(); }
  })();
}

function flush(s) {
  if (s.writing || !s.pending || s.reading || s.offline || s.bad) return s.writing;
  return s.writing = (async () => {
    while (s.pending) {
      const job = s.rec;
      try {
        const row = { ...await pack(job), device: requireProfile() };
        if (job !== s.rec) continue;   // skip an intermediate save while still compressing
        if (!await transact(await database(), s, row)) { s.bad = true; break; }
        s.base = row;    // only after the whole transaction has committed
        if (job === s.rec) s.pending = false;
      } catch (e) {
        console.warn('[save] could not write phone save', e);
        if (job === s.rec) break;   // keep the latest record pending, retry on request or resume
      }
    }
    s.writing = null;
    notify();
  })();
}

function get(id) {
  let s = slots.get(id);
  if (!s) {
    slots.set(id, s = { id });
    s.offline = !available();
    if (!s.offline) read(s);
  }
  return s;
}
export function localSavesFor(game) {
  const id = idOf(game);
  if (!id) return slotApi(game, true, () => null);
  if (!profileIssue()) get(id);   // begin before a potentially expensive 3D make()
  return slotApi(game, true, () => {
    if (profileIssue()) return null;
    const s = get(id);
    if (!s.used) { s.used = true; if (s.offline) notify(); }
    if (s.reading) {
      if (currentOwner()) throw new StillLoading("this game's save", s.reading);
      return null;   // outside make/reset the game can ask again later
    }
    return s.bad ? null : s;
  }, (s, rec) => {
    s.rec = rec;
    s.pending = true;
    notify();
    flush(s);
  });
}

export async function retryLocal() {
  if (!available() || profileIssue()) return;
  const tasks = [];
  for (const s of slots.values()) {
    if (s.bad || (s.offline && s.used)) tasks.push(read(s).then(() => flush(s)));
    else if (s.pending) tasks.push(flush(s));
  }
  await Promise.all(tasks);
}

/** Test hooks. Wait for the current attempts (pending writes can fail), then simulate a new session. */
export async function _localFlushed() {
  for (const s of slots.values()) { await s.reading; await s.writing; }
}
export function _forgetLocal() { slots.clear(); }

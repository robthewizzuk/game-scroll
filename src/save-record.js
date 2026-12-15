// Both slots share one set of version rules. Keep the JSON text in memory, so callers (including a
// migration that edits its argument and then throws) always get their own copy.
import { strToU8 } from 'fflate';
import { deviceId } from './util.js';
import { entryKey, profileIssue } from './kit/progress.js';

export const SAVE_MAX = 8192, LOCAL_MAX = 512 * 1024;
export function idOf(game) {
  const id = typeof game === 'string' ? game : game?.id;
  return entryKey(id) ? id : null;
}
const positive = n => Number.isSafeInteger(n) && n > 0;
const version = game => positive(game.save?.version) ? game.save.version : 1;

// Legacy slots measured JSON in UTF-16 code units. Keep them readable. For new writes, avoid
// allocating a byte array for small saves and for large saves containing only ASCII.
export const fits = (text, max, legacy = false) => typeof text === 'string' && text.length <= max &&
  (legacy || text.length * 3 <= max || !/[^\x00-\x7f]/.test(text) || strToU8(text).length <= max);

function encode(data, max) {
  try {
    if (typeof data?.then === 'function') { Promise.resolve(data).catch(() => {}); return null; }
    const text = JSON.stringify(data);
    return fits(text, max) ? text : null;
  } catch { return null; }
}

// t and v are the original timestamp and save schema. Old records have no revision r or writer w.
// Use a monotonic timestamp for player edits, even after a clock change. Migrating
// an old position changes its format and revision, never when the player made it.
let writer;
export function nextRecord(previous, v, text, migration = false) {
  const t = migration ? previous.t : Math.max(Date.now(), (previous?.t ?? 0) + 1), r = (previous?.r ?? 0) + 1;
  // A malformed clock or revision from another device must never lead us to persist a
  // record that our own reader would reject on the next launch.
  if (t >= Number.MAX_SAFE_INTEGER || r >= Number.MAX_SAFE_INTEGER) return null;
  const w = writer ||= deviceId();
  return text === undefined ? { t, v, r, w, gone: true } : { t, v, r, w, text };
}
export function header(rec) {
  if (!rec || typeof rec !== 'object' || Array.isArray(rec)) return null;
  const { t, v = 1, r, w } = rec;
  if (!Number.isSafeInteger(t) || t < 0 || !positive(v) || t >= Number.MAX_SAFE_INTEGER) return null;
  if (r !== undefined && (!positive(r) || r >= Number.MAX_SAFE_INTEGER)) return null;
  if (w !== undefined && (typeof w !== 'string' || !w || w.length > 64)) return null;
  if (rec.gone !== undefined && rec.gone !== true) return null;
  return { t, v, r, w };
}

// Compare complete records in a fixed order even for two older builds with identical timestamps.
// `from` is the schema of the last player edit. Converting data for display
// cannot outrank a later move made in that same schema. An explicit edit
// (including a deletion) in a newer schema always protects that version.
export const editVersion = rec => rec.from ?? rec.v;
const compare = (a, b) => a === b ? 0 : a > b ? 1 : -1;
export function order(a, b) {
  if (!b) return 1;
  return editVersion(a) - editVersion(b) || a.t - b.t || Number(!!a.gone) - Number(!!b.gone) || a.v - b.v || (a.r ?? 0) - (b.r ?? 0) ||
    compare(a.w ?? '', b.w ?? '') || compare(a.text, b.text);
}

const listeners = new Set();
let queued = false;
export function notify() {
  if (queued || !listeners.size) return;
  queued = true;
  Promise.resolve().then(() => {
    queued = false;
    for (const f of listeners) { try { f(); } catch (e) { console.warn('[save] status listener failed', e); } }
  });
}
export function listen(f) { listeners.add(f); return () => listeners.delete(f); }

const states = ['empty', 'durable', 'loading', 'rejected', 'pending', 'blocked'];
function state(s) {
  if (!s) return 0;
  if (s.blocked || s.bad || (s.offline && s.used)) return 5;
  if (s.pending) return 4;
  if (s.rejected) return 3;
  if (s.reading) return 2;
  return s.rec ? 1 : 0;
}
export function status(slots, id) {
  if (id !== undefined) {
    const s = slots.get(id);
    return { state: states[state(s)], rejected: !!s?.rejected };
  }
  let worst = 0, rejected = false;
  for (const s of slots.values()) {
    worst = Math.max(worst, state(s));
    if (s.rejected) rejected = true;
  }
  return { state: states[worst], rejected };
}

function block(slot, blocked) {
  if (!!slot.blocked !== blocked) { slot.blocked = blocked; notify(); }
  return blocked;
}

// Invalid input never replaces the last turn or enters a retry queue.
// Keep the warning until the game supplies a valid edit or clear.
function reject(slot, rejected) {
  if (!!slot.rejected !== rejected) { slot.rejected = rejected; notify(); }
}

// A slot is unavailable until its read completes. Only a verified migration may replace an older
// live save. A tombstone still protects the version that cleared it, but needs no data migration.
export function slotApi(game, phone, read, write) {
  const max = phone ? LOCAL_MAX : SAVE_MAX;
  function commit(slot, v, text, migration = false) {
    if (profileIssue()) return false;   // migration and JSON conversion can call back into game code
    const rec = nextRecord(slot.rec, v, text, migration);
    if (block(slot, !rec)) return false;
    if (!migration) reject(slot, false);
    write(slot, rec, migration);
    return true;
  }
  function replace(data, clear = false) {
    const slot = read();
    if (!slot || slot.migrating) return false;
    const rec = slot.rec, v = version(game);
    if (block(slot, !!rec && (rec.v > v || (!rec.gone && rec.v < v)))) return false;
    if (clear && (!rec || (rec.gone && rec.v === v))) { reject(slot, false); return true; }
    const text = clear ? undefined : encode(data, max);
    if (slot.rec !== rec) return false;
    if (text === null) { reject(slot, true); return false; }
    return commit(slot, v, text);
  }
  function load(fallback = null) {
    const slot = read();
    if (!slot || slot.migrating) return fallback;
    const rec = slot.rec, v = version(game);
    if (block(slot, !!rec && rec.v > v) || !rec || rec.gone) return fallback;
    if (rec.v === v) return JSON.parse(rec.text);
    const migrate = phone ? game.save?.migrateLocal : game.save?.migrate;
    let text = null;
    slot.migrating = true;
    try { if (typeof migrate === 'function') text = encode(migrate(JSON.parse(rec.text), rec.v), max); }
    catch (e) { console.warn('[save] migration failed', e); }
    finally { slot.migrating = false; }
    if (block(slot, text === null || slot.rec !== rec)) return fallback;
    return commit(slot, v, text, true) ? JSON.parse(text) : fallback;
  }
  const save = data => replace(data), clear = () => { replace(undefined, true); };
  if (!phone) Object.defineProperty(clear, 'versioned', { value: true });
  return phone ? { saveLocal: save, loadLocal: load, clearLocal: clear } : { save, load, clearSave: clear };
}

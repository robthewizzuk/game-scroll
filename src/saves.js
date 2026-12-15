// Host-only save slots. The game still gets six synchronous methods via make(api).
// A true return accepts the new turn into memory. The host tracks persistence separately.
import { deflateSync, inflateSync, strToU8 } from 'fflate';
import { entryKey, progress, profileIssue, requireProfile, saveMap } from './kit/progress.js';
import { editVersion, fits, header, idOf, listen, nextRecord, notify, order, SAVE_MAX, slotApi, status } from './save-record.js';
import { localStatus, retryLocal } from './save-local.js';
import { SAVE_INDEX, saveJournal } from './save-journal.js';
export { LOCAL_MAX, SAVE_MAX } from './save-record.js';
export { localSavesFor, _localFlushed, _forgetLocal } from './save-local.js';

const slots = new Map();
const packed = new WeakMap();   // compress once per record, even when another game's save changes
const deflate = text => btoa(String.fromCharCode(...deflateSync(strToU8(text), { level: 6 })));
let empty;

function pack(rec) {
  if (rec.gone && rec.v === 1) return rec;
  if (packed.has(rec)) return packed.get(rec);
  const { text, gone, ...stamp } = rec;
  let value;
  // Old shells drop the schema from a deletion, even on an unrelated save.
  // They preserve packed rows verbatim and read this one as a versioned
  // null. Only the explicit marker distinguishes a clear from save(null).
  if (gone) value = { ...stamp, cleared: true, z: empty ||= deflate('null') };
  else if (rec.from || text.length > 200) {
    // The packed form also preserves the last edit schema across upgrades.
    const z = deflate(text);
    if (rec.from || z.length < text.length * .9) value = { ...stamp, z };
  }
  value ||= { ...stamp, d: JSON.parse(text) };
  packed.set(rec, value);
  return value;
}

function unpack(row) {
  const stamp = header(row);
  if (!stamp || Object.keys(row).some(k => !['t', 'v', 'r', 'w', 'd', 'z', 'gone', 'cleared', 'from'].includes(k))) return null;
  if (row.cleared !== undefined && (row.cleared !== true || stamp.v === 1 || row.gone || row.from !== undefined || row.z === undefined)) return null;
  if (row.from !== undefined) {
    if (row.gone || !stamp.r || !stamp.w || !Number.isSafeInteger(row.from) || row.from < 1 || row.from >= stamp.v) return null;
    stamp.from = row.from;
  }
  if (row.gone) return row.d === undefined && row.z === undefined ? { ...stamp, gone: true } : null;
  if ((row.d === undefined) === (row.z === undefined)) return null;
  try {
    let text;
    if (row.z !== undefined) {
      if (typeof row.z !== 'string' || row.z.length > SAVE_MAX * 1.5) return null;
      const bytes = Uint8Array.from(atob(row.z), c => c.charCodeAt(0));
      // Three bytes per code unit covers even a legacy Unicode slot. Leave a byte to detect truncation.
      const raw = inflateSync(bytes, { out: new Uint8Array(SAVE_MAX * 3 + 1) });
      if (raw.length > SAVE_MAX * 3) return null;
      text = new TextDecoder('utf-8', { fatal: true }).decode(raw);
      if (row.cleared) return text === 'null' ? { ...stamp, gone: true } : null;
      JSON.parse(text);
    } else text = JSON.stringify(row.d);
    if (!fits(text, SAVE_MAX, stamp.r === undefined)) return null;
    const rec = { ...stamp, text };
    if (row.z !== undefined) packed.set(rec, { ...stamp, z: row.z });
    return rec;
  } catch { return null; }
}

function get(id) {
  if (!slots.has(id)) slots.set(id, {});
  return slots.get(id);
}

const journal = saveJournal(unpack, reconcile);
let unread = false, lastIndex, edits = 0, hadStorage = false;
// Check for changes made by another tab before a write. A quota failure leaves the last index
// intact. On a failed or partial read keep good slots accessible but never replace the index.
function refresh(force = false) {
  let raw, index, waiting, installation, failed = false;
  try {
    installation = requireProfile();
    const storage = globalThis.localStorage;
    raw = storage?.getItem(SAVE_INDEX) ?? null;
    try { waiting = journal.read(force || unread); } catch { failed = true; }
    if (raw === lastIndex && !unread && !waiting && !failed && (raw !== null || !hadStorage)) return;
    index = raw === null ? {} : JSON.parse(raw);
    if (!index || typeof index !== 'object' || Array.isArray(index)) throw new Error('Invalid save index');
  } catch {
    unread = true;
    notify();
    return;
  }
  unread = failed;
  const disk = new Map();
  for (const [id, value] of Object.entries(index)) {
    if (!entryKey(id)) { unread = true; continue; }
    disk.set(id, { rec: unpack(value) });
  }
  // Include other tabs' committed turns even before a publisher has run.
  for (const row of waiting || []) {
    const prior = disk.get(row.id);
    if (!prior || prior.rec && order(row.rec, prior.rec) > 0) disk.set(row.id, row);
  }
  const present = raw !== null || !!waiting?.length;
  if (!failed) {
    if (!present && hadStorage) slots.clear();   // the whole site was erased
    hadStorage = present;
  }
  // A second tab may have written an older copy of the whole index. A real clear has a
  // tombstone, so preserve known records missing from that copy for the next write or retry.
  for (const [id, s] of slots) if (!disk.has(id)) {
    if (s.rec && (present || failed)) { s.pending = true; s.bad = false; }
    else if (!s.pending && !s.rejected) slots.delete(id);
  }
  let arrived = false;
  for (const [id, { rec, edit }] of disk) {
    // Recover other games from a partial index. Leave the original untouched until repaired.
    const s = get(id);
    s.bad = !rec;
    if (!rec) { unread = true; continue; }
    const change = order(rec, s.rec);
    if (change < 0) { s.pending = true; continue; }
    if (change > 0) {
      if (edit !== undefined) arrived = true;
      // A publisher writes this installation's turns straight to the
      // index. The tab waiting for the cloud may never get a journal event.
      // A conversion preserves the original edit and is not a new turn.
      const localEdit = edit ?? (rec.w === installation && !rec.from);
      s.edit = localEdit ? ++edits : 0;
      s.migration = false;
      s.blocked = false;
      s.rec = rec;
    }
    s.pending = false;
  }
  lastIndex = raw;
  notify();
  if (arrived) progress.dirty();
}

function packAll() {
  if (unread) throw new Error('Unreadable save index');
  const out = Object.create(null);
  for (const [id, s] of slots) if (s.rec) out[id] = pack(s.rec);
  return out;
}

function persist() {
  if (unread) { notify(); return; }
  try {
    if (journal.publisher()) {
      const raw = JSON.stringify(packAll());
      journal.publish(raw);
      lastIndex = raw;
      hadStorage = true;
      for (const s of slots.values()) s.pending = false;
    } else {
      for (const [id, s] of slots) if (s.pending && s.rec) {
        journal.stage(id, pack(s.rec), !!s.edit && !s.migration);
        hadStorage = true;
        s.pending = false;
      }
    }
  } catch { /* quota, private mode or a partial index. Keep the latest turn pending. */ }
  notify();
}

/** The cloud-backed slot. Reject an incompatible write before it can replace any stored data. */
export function savesFor(game) {
  const id = idOf(game);
  if (!id) return slotApi(game, false, () => null);
  return slotApi(game, false, () => {
    refresh();
    if (unread && profileIssue()) return null;
    const s = get(id);
    return s.bad || (unread && !s.rec) ? null : s;
  }, (s, rec, migration) => {
    if (migration) rec.from = editVersion(s.rec);
    s.rec = rec;
    s.pending = true;
    // Keep the original edit count for this tab's sign-in. Other tabs must
    // not mistake the format upgrade itself for a new move.
    s.migration = migration;
    if (!migration) s.edit = ++edits;
    persist();
    progress.dirty();
  });
}

progress.section('saves', {
  // Observe previously committed turns before starting an asynchronous
  // read so only moves made while it is outstanding receive protection.
  mark() { refresh(true); return edits; },
  snapshot() { refresh(true); return packAll(); },
  validate(other) { return saveMap(other) && Object.values(other).every(row => unpack(row)); },
  merge(other, mark) {
    if (!saveMap(other)) return;
    refresh();
    if (unread) throw new Error('Unreadable save index');
    let any = false;
    for (const [id, value] of Object.entries(other)) {
      const rec = unpack(value);
      if (!rec) continue;
      const s = get(id);
      if (order(rec, s.rec) <= 0) continue;
      // An edit made after a cloud read began is newer even when the remote clock is ahead.
      // Move it past the incoming revision so a duplicate merge cannot undo it.
      if (s.edit > mark && editVersion(s.rec) === editVersion(rec)) {
        const base = { t: rec.t, r: Math.max(rec.r ?? 0, s.rec.r ?? 0) };
        const newer = nextRecord(base, s.rec.v, s.rec.text);
        if (!newer) throw new Error('Save revision overflow');
        if (s.rec.from) newer.from = s.rec.from;
        s.rec = newer;
      }
      else { s.rec = rec; s.edit = 0; }
      s.migration = false;
      s.blocked = false;
      s.pending = true;
      any = true;
    }
    if (any) persist();
  },
});

/** Host-only. Without a game, report the worst state in each store without revealing game IDs. */
export function saveStatus(game) {
  const id = game === undefined ? undefined : idOf(game);
  if (id === null) return { save: 'blocked', local: 'blocked' };
  const save = status(slots, id), local = localStatus(id);
  const blocked = profileIssue();
  const result = { save: blocked || unread ? 'blocked' : save.state, local: blocked ? 'blocked' : local.state };
  if (local.isolated) result.isolated = true;
  // A recoverable storage failure and an invalid edit can coexist.
  if (save.rejected || local.rejected) result.rejected = true;
  return result;
}
export function onSaveStatus(listener) {
  let previous = saveStatus();
  return listen(() => {
    const next = saveStatus();
    if (next.save === previous.save && next.local === previous.local && next.rejected === previous.rejected && next.isolated === previous.isolated) return;
    previous = next;
    listener(next);
  });
}
function reconcile() {
  refresh(true);
  if (unread) return;
  if (journal.publisher() && journal.waiting) persist();
  else for (const s of slots.values()) if (s.pending) { persist(); break; }
}
export async function retrySaves() {
  reconcile();
  await retryLocal();
  return saveStatus();
}

// Flush before surrendering the lock. A later pagehide handler that saves a
// final turn still writes its own synchronous recovery record.
function park() { retrySaves(); journal.park(); }
function resume() { journal.acquire(); retrySaves(); }
globalThis.document?.addEventListener?.('visibilitychange', () => document.hidden ? park() : resume());
globalThis.document?.addEventListener?.('freeze', park);
globalThis.document?.addEventListener?.('resume', resume);
globalThis.addEventListener?.('pagehide', park);
globalThis.addEventListener?.('pageshow', resume);
globalThis.addEventListener?.('storage', event => {
  if (event.key !== null && event.key !== 'gs_device' && event.key !== 'gs_cloud') return;
  if (profileIssue() === 'account') { journal.park(); notify(); }
  else journal.acquire();
});
refresh();
journal.acquire();

/** Test hook. Wipe the cloud-backed slots on this test device. */
export function _resetSaves() { slots.clear(); unread = false; persist(); }

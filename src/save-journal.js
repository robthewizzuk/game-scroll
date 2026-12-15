// Web Storage has no cross-window read-modify-write. One visible tab publishes the
// backwards-compatible index. Other tabs synchronously commit only changed slots.
// A publisher may disappear at any point, so the next tab always checks for leftovers.
import { entryKey, requireProfile } from './kit/progress.js';

export const SAVE_INDEX = 'gs_saves';
const PREFIX = 'gs_save_wait_';

function account() {
  const text = localStorage.getItem('gs_cloud');
  if (text === null) return null;   // this install has never bound to a platform player
  const id = JSON.parse(text)?.account;
  if (typeof id !== 'string' || !id) throw Error('Cannot identify save profile');
  return id;
}

function write(key, text) {
  requireProfile();
  localStorage.setItem(key, text);
  if (localStorage.getItem(key) !== text) throw Error('Save write not confirmed');
  requireProfile();
}

// Keep lock management outside the game API. The game never waits for a grant.
// A denied or unavailable lock falls back to the original single-window path.
export function saveJournal(unpack, reconcile) {
  let locks, request, release;
  try { locks = globalThis.window?.navigator?.locks; } catch {}
  const publisher = () => !locks || !!release;
  function acquire() {
    if (!locks || request || document.hidden) return;
    const ticket = request = new AbortController();
    const denied = () => {
      if (request !== ticket) return;
      locks = request = release = null;
      reconcile();
    };
    try {
      locks.request(SAVE_INDEX, { signal: ticket.signal }, lock => {
        if (request !== ticket) return;
        if (!lock) return denied();
        return new Promise(done => { release = done; reconcile(); });
      }).catch(denied);
    } catch { denied(); }
  }
  function park() {
    const ticket = request, done = release;
    request = release = null;
    if (done) done();
    else ticket?.abort();
  }

  let seen = [], length = -1;
  function read(force) {
    const storage = globalThis.localStorage;
    const n = storage?.length;
    // A normal read checks the one index key and the number of keys. Always
    // rescan on handoff, resume, retry, cloud upload and storage notifications.
    if (!force && !seen.length && n === length) return null;
    const found = [];
    for (let i = 0; i < n; i++) {
      const key = storage.key(i);
      if (!key?.startsWith(PREFIX)) continue;
      const raw = storage.getItem(key);
      if (raw === null) continue;
      const row = JSON.parse(raw);
      if (row?.v !== 1 || Object.keys(row).length !== 5 || !entryKey(row.id) || typeof row.edit !== 'boolean'
        || row.account !== null && row.account !== account()) throw Error('Unknown save journal');
      const rec = unpack(row.data);
      if (!rec) throw Error('Unreadable save journal');
      found.push({ key, raw, id: row.id, rec, edit: row.edit, account: row.account });
    }
    length = n;
    const changed = found.length || seen.length;
    seen = found;
    return changed ? found : null;
  }

  // Immutable keys prevent a late cleanup from deleting a subsequent edit.
  // Replacing one staged turn only supersedes observed entries for that game.
  function retire(id) {
    for (const row of seen) {
      if (id !== undefined && row.id !== id) continue;
      try {
        requireProfile();
        if (localStorage.getItem(row.key) === row.raw) localStorage.removeItem(row.key);
      } catch { /* a duplicate is safe, try again on the next scan */ }
    }
  }
  function checkAccount() {
    const bound = account();
    if (seen.some(item => item.account !== null && item.account !== bound)) throw Error('Save profile changed');
    return bound;
  }
  function stage(id, data, edit) {
    const key = PREFIX + crypto.getRandomValues(new Uint32Array(4)).join('-');
    if (localStorage.getItem(key) !== null) throw Error('Occupied save journal');
    write(key, JSON.stringify({ v: 1, account: checkAccount(), id, data, edit }));
    length = -1;
    retire(id);
  }
  function publish(text) {
    if (seen.length) checkAccount();
    write(SAVE_INDEX, text);
    retire();
    if (seen.length) length = -1;
    seen = [];
  }
  globalThis.addEventListener?.('storage', event => {
    if (event.key === null || event.key?.startsWith(PREFIX)) {
      length = -1;
      if (publisher() && (event.key === null || event.newValue !== null)) reconcile();
    }
  });
  return { acquire, park, publisher, read, publish, stage, get waiting() { return seen.length; } };
}

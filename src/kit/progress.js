// The player's progress across every game: credits, wins, best scores, bought items and
// trophies. Saved locally on every change and mirrored to Game Center / Play Games cloud
// saves by services.js.
//
// Saves from several devices must merge without losing credits or wins, so every counter is
// kept per device (a "grow-only counter"): each device only ever raises its own numbers,
// totals are the sum over devices, and merging two saves takes the max of each device's
// numbers. Best scores take the max and trophies the union.
import { store, deviceId, validDevice } from '../util.js';

const KEY = 'gs_progress';
const COUNTERS = ['wins', 'plays', 'bought', 'used'];
const blankDev = () => ({ earned: 0, spent: 0, wins: {}, plays: {}, bought: {}, used: {} });
const blank = () => ({ v: 1, bests: {}, trophies: {}, by: {}, updated: 0 });

// A partial or newer cloud record can't safely be replaced with this build's understanding of it.
// In particular a map key such as __proto__ must never reach the in-place counter merge below.
export const entryKey = k => typeof k === 'string' && k.length > 0 && !(k in Object.prototype);
export const saveMap = o => !!o && typeof o === 'object' && !Array.isArray(o) && Object.keys(o).every(entryKey);
// An exhausted remote clock must not turn the next local edit into a record the
// reader rejects. Refuse that edit, or stop the merge when rebasing an earlier one.
export const editTime = (prior = 0) => prior < Number.MAX_SAFE_INTEGER ? Math.max(Date.now(), prior + 1) : null;
export function rebaseTime(prior) {
  if (prior >= Number.MAX_SAFE_INTEGER) throw Error('Progress timestamp exhausted');
  return prior + 1;
}
const scoreValue = n => Number.isFinite(n) && n >= 0;
const count = n => Number.isSafeInteger(n) && n >= 0;
const counts = o => saveMap(o) && Object.values(o).every(count);
const coreKeys = Object.keys(blank());
const deviceKeys = Object.keys(blankDev());
// Cloud acknowledgements compare exact bytes. Sort host dictionaries here so
// two devices that first saw different games agree. Never sort the contents of
// a game's save, including the objects packed into an uncompressed slot.
function ordered(dict) {
  const out = {};
  for (const k of Object.keys(dict).sort()) out[k] = dict[k];
  return out;
}
function validCore(p) {
  return saveMap(p) && p.v === 1 && count(p.updated) && counts(p.trophies) && saveMap(p.bests)
    && Object.values(p.bests).every(scoreValue)
    && saveMap(p.by) && Object.values(p.by).every(d => saveMap(d) && Object.keys(d).every(k => deviceKeys.includes(k))
      && count(d.earned) && count(d.spent) && COUNTERS.every(k => counts(d[k])));
}

// A suspended tab can miss an erase, a new launch and the first edits in the
// new profile. Pin this page to its confirmed install and first bound account.
// A new receipt for that account is fine. Never recreate a missing install on
// refresh or let an older page copy its memory into the replacement.
let device, seenDevice, boundAccount, seenReceipt;
export function profileIssue() {
  try {
    if (!device) {
      const id = deviceId();
      seenDevice = localStorage.getItem('gs_device');
      if (JSON.parse(seenDevice) !== id) return 'local';
      device = id;
    } else {
      const raw = localStorage.getItem('gs_device');
      if (raw !== seenDevice) {
        if (raw == null) return 'account';
        const next = JSON.parse(raw);
        if (!validDevice(next)) return 'local';
        if (next !== device) return 'account';
        seenDevice = raw;
      }
    }
    const receipt = localStorage.getItem('gs_cloud');
    if (receipt !== seenReceipt) {
      const account = receipt == null ? null : JSON.parse(receipt)?.account;
      if (receipt != null && (typeof account !== 'string' || !account)) return 'local';
      if (boundAccount && boundAccount !== account) return 'account';
      boundAccount = account;
      seenReceipt = receipt;
    }
    return null;
  } catch { return 'local'; }
}
export function requireProfile() {
  const reason = profileIssue();
  if (reason) throw Object.assign(Error('Cannot confirm save profile'), { reason });
  return device;
}

let storage = 'durable', lastWallet;
// A silent drop or a competing write is not a confirmed local commit. Leave the
// in-memory edit pending and force a fresh profile check before cloud activity.
export function writeProgress(key, raw) {
  requireProfile();
  // Another tab may have established the first binding since sign-in
  // checked the empty receipt. Do not overwrite that initial account.
  if (key === 'gs_cloud' && boundAccount && JSON.parse(raw).account !== boundAccount)
    throw Object.assign(Error('Save account changed'), { reason: 'account' });
  localStorage.setItem(key, raw);
  if (localStorage.getItem(key) !== raw) throw Error('Progress write not confirmed');
  requireProfile();
}
function readLocal(raw) {
  requireProfile();
  if (raw === undefined) raw = localStorage.getItem(KEY);
  const p = raw == null ? blank() : JSON.parse(raw);
  if (!validCore(p) || Object.keys(p).some(k => !coreKeys.includes(k))) throw Error('Unreadable progress');
  lastWallet = raw;
  return p;
}
function writeLocal(p) {
  try {
    const raw = JSON.stringify(p);
    writeProgress(KEY, raw);
    lastWallet = raw;
    return true;
  } catch { return false; }
}

function load() {
  let p;
  try { p = readLocal(); } catch { storage = 'blocked'; return blank(); }
  // One-time import of the best scores the feed saved before this kit existed.
  if (!store.get('gs_progress_migrated', false)) {
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (!k?.startsWith('gs_best_')) continue;
        const id = k.slice(8), score = Number(localStorage.getItem(k));
        if (entryKey(id) && scoreValue(score)) p.bests[id] = Math.max(p.bests[id] || 0, score);
      }
    } catch { return p; }   // leave the import open to retry after an incomplete read
    if (!Object.keys(p.bests).length || writeLocal(p)) store.set('gs_progress_migrated', true);
    else storage = 'pending';
  }
  return p;
}

let P = load();
// A failed read may be hiding earlier counters. Keep new activity separate until recovery.
const provisional = () => (device || deviceId()) + '-' + Date.now();
let writer = storage === 'blocked' ? provisional() : device;
const mine = () => (P.by[writer] ||= blankDev());
const subs = new Set();
const dirtySubs = new Set();
const dirty = () => dirtySubs.forEach(f => f());
const sections = new Map();
function changed(fromCloud = false) {
  if (!fromCloud) P.updated = Date.now();
  if (storage !== 'blocked') storage = writeLocal(P) ? 'durable' : 'pending';
  if (!fromCloud) dirty();
  subs.forEach(f => f(P));
}

function mergeWallet(other) {
  const max = (a, b = {}) => { for (const k in b) a[k] = Math.max(a[k] || 0, +b[k] || 0); };
  max(P.bests, other.bests);
  for (const k in other.trophies || {}) {
    const t = other.trophies[k];
    if (!P.trophies[k] || t > 0 && t < P.trophies[k]) P.trophies[k] = t;
  }
  for (const id in other.by || {}) {
    const a = (P.by[id] ||= blankDev()), b = other.by[id];
    a.earned = Math.max(a.earned, +b.earned || 0); a.spent = Math.max(a.spent, +b.spent || 0);
    for (const f of COUNTERS) max((a[f] ||= {}), b[f]);
  }
  P.updated = Math.max(P.updated, other.updated || 0);
}

// Another window can have earned or spent credits since this one opened. Check
// before deciding if a win is a first or an item is available. Only parse changes.
function refreshWallet() {
  const issue = profileIssue();
  if (issue === 'account') return null;   // another profile, reject this edit
  if (storage === 'blocked') return false;
  try {
    if (issue) throw Error('Unreadable profile');
    const raw = localStorage.getItem(KEY);
    if (raw === lastWallet) return false;
    const prior = readLocal(raw);
    if (raw == null) P = prior;    // storage cleared in another window
    else mergeWallet(prior);
  } catch {
    storage = 'blocked';
    writer = provisional();
  }
  return true;
}

// Small host sections share the wallet's read guard. Fold newly visible data
// into the current session before editing, merging from cloud or uploading.
// A failed read blocks both writes until a retry can read the same key.
export function localSection(key, initial, validate, fold, mark) {
  let value = initial, last, state = 'durable', beforeFailure = 0;
  const read = raw => {
    const record = raw == null ? initial : JSON.parse(raw);
    if (!saveMap(record) || !validate(record)) throw Error('Unreadable section');
    last = raw;
    return record;
  };
  try { requireProfile(); value = read(localStorage.getItem(key)); } catch { state = 'blocked'; }
  function refresh() {
    const issue = profileIssue();
    if (issue === 'account') return false;
    if (state === 'blocked') return;
    try {
      if (issue) throw Error('Unreadable profile');
      const raw = localStorage.getItem(key);
      if (raw !== last) value = fold(read(raw));
    } catch {
      // Prior edits already visible to this tab are not new activity during
      // the interruption. Only protect edits made after the failed read.
      beforeFailure = mark?.() ?? 0;
      state = 'blocked';
    }
  }
  const save = next => {
    value = next;
    if (state === 'blocked') return;
    try {
      const raw = JSON.stringify(value);
      if (last !== raw) writeProgress(key, raw);
      last = raw; state = 'durable';
    } catch { state = 'pending'; }
  };
  return {
    value, refresh, save, validate, mark, status: () => state,
    merge(other, mark) {
      requireProfile();
      refresh();
      save(fold(other, mark));
    },
    snapshot() {
      requireProfile();
      refresh();
      if (state === 'blocked' || !validate(value)) throw Error('Unreadable section');
      return value;
    },
    retry() {
      if (profileIssue()) return;
      if (state === 'blocked') {
        try { value = fold(read(localStorage.getItem(key)), beforeFailure); } catch { return; }
        state = 'pending';
      } else refresh();
      if (state === 'pending') save(value);
    },
  };
}

// Totals over every device.
const total = f => Object.values(P.by).reduce((a, d) => a + (d[f] || 0), 0);
const totalOf = (f, k) => Object.values(P.by).reduce((a, d) => a + ((d[f] || {})[k] || 0), 0);
const keysOf = f => { const s = new Set(); for (const d of Object.values(P.by)) for (const k in d[f] || {}) if (d[f][k] > 0) s.add(k); return s; };
function bump(f, k) {
  const m = mine()[f], next = (m[k] || 0) + 1;
  if (!Number.isSafeInteger(next)) return false;
  m[k] = next;
  return true;
}
const itemKey = (gameId, itemId) => gameId + '/' + itemId;
/** Most credits one win pays (before the first-win double). Games set their own reward up to this. */
export const MAX_REWARD = 50;
/** Shop prices must be whole numbers from 1 to MAX_PRICE. */
export const MAX_PRICE = 100000;
/** A game's reward as paid: a whole number in 0..MAX_REWARD (10 when the game sets none). */
export const rewardOf = r => Math.max(0, Math.min(MAX_REWARD, Math.floor(Number(r ?? 10)) || 0));
export const fairPrice = p => Number.isInteger(p) && p >= 1 && p <= MAX_PRICE;

export const progress = {
  get state() { return P; },
  get storage() {
    if (profileIssue()) return 'blocked';
    const states = [storage, ...Array.from(sections.values(), s => s.status?.())];
    return states.includes('blocked') ? 'blocked' : states.includes('pending') ? 'pending' : 'durable';
  },
  retry() {
    if (profileIssue()) return;
    for (const s of sections.values()) s.retry?.();
    if (storage === 'blocked') {
      let prior;
      try { prior = readLocal(); } catch { return; }
      storage = 'pending';
      this.merge(prior);
    } else {
      const updated = refreshWallet();
      if (storage === 'pending') changed();
      else if (updated) subs.forEach(f => f(P));
    }
  },
  on(f) { subs.add(f); return () => subs.delete(f); },
  // Sections signal edits immediately. No need to rewrite the wallet or redraw it for a slot change.
  dirty,
  onDirty(f) { dirtySubs.add(f); return () => dirtySubs.delete(f); },

  get credits() { return total('earned') - total('spent'); },
  earnedTotal: () => total('earned'),
  spentTotal: () => total('spent'),
  best: id => entryKey(id) ? P.bests[id] || 0 : 0,
  wins: id => entryKey(id) ? totalOf('wins', id) : 0,
  totalWins: () => Object.values(P.by).reduce((a, d) => a + Object.values(d.wins || {}).reduce((x, y) => x + y, 0), 0),
  gamesWon: () => keysOf('wins').size,
  gamesPlayed: () => keysOf('plays').size,
  wonIds: () => keysOf('wins'),

  played(id) { if (entryKey(id) && refreshWallet() !== null && bump('plays', id)) changed(); },
  /** Records a best score; returns true when it beats the old one. */
  score(id, n) {
    // JSON would store NaN and infinities as null and invalidate the entire wallet on restart.
    if (refreshWallet() === null) return false;
    if (!entryKey(id) || !scoreValue(n) || n <= (P.bests[id] || 0)) return false;
    P.bests[id] = n; changed(); return true;
  },
  /** Records a win and pays credits: the game's reward, doubled the first time it is won. */
  win(id, reward) {
    if (!entryKey(id)) return { paid: 0, first: false };
    if (refreshWallet() === null) return { paid: 0, first: false };
    // reward comes from the game's own definition: keep it a whole number in 0..MAX_REWARD, so a game
    // can't pay itself a fortune, take credits away (negative) or break the total ('10' + 10)
    reward = rewardOf(reward);
    const first = this.wins(id) === 0, paid = reward * (first ? 2 : 1);
    if (!Number.isSafeInteger(mine().earned + paid) || !bump('wins', id)) return { paid: 0, first: false };
    mine().earned += paid; changed();
    return { paid, first };
  },

  /** How many of an item the player has ready: a count for boosts, 1 or 0 for unlocks. */
  owned(gameId, item) { const k = itemKey(gameId, item.id); return totalOf('bought', k) - totalOf('used', k); },
  buy(gameId, item) {
    if (refreshWallet() === null) return false;
    if (!fairPrice(item?.price) || this.credits < item.price) return false;   // a free or negative price would hand out credits
    if (item.kind === 'unlock' && this.owned(gameId, item) > 0) return false;
    if (!Number.isSafeInteger(mine().spent + item.price) || !bump('bought', itemKey(gameId, item.id))) return false;
    mine().spent += item.price; changed();
    return true;
  },
  /** Uses up one boost; returns true if there was one. */
  use(gameId, item) {
    if (refreshWallet() === null) return false;
    if (this.owned(gameId, item) <= 0 || !bump('used', itemKey(gameId, item.id))) return false;
    changed();
    return true;
  },
  totalBought: () => Object.values(P.by).reduce((a, d) => a + Object.values(d.bought || {}).reduce((x, y) => x + y, 0), 0),

  /** Tells listeners (the cloud save) that a section's data changed. */
  touch() { if (refreshWallet() !== null) changed(); },
  hasTrophy: id => entryKey(id) && !!P.trophies[id],
  grant(id) { if (refreshWallet() === null || !entryKey(id) || P.trophies[id]) return false; P.trophies[id] = Date.now(); changed(); return true; },

  /**
   * Adds another module's data to the cloud save under `key`. `snapshot()` returns a JSON-able
   * object; `merge(obj)` folds in another device's copy and must be safe to call repeatedly.
   */
  section(key, section) { sections.set(key, section); },
  /** Remember local edits before starting an asynchronous sign-in or read. */
  mark() {
    const out = {};
    for (const [k, s] of sections) if (s.mark) out[k] = s.mark();
    return out;
  },
  /** Validate every copy before any merge. Older saves can predate an optional section. */
  valid(other) {
    return validCore(other) && Object.keys(other).every(k => {
      if (coreKeys.includes(k)) return true;
      const s = sections.get(k);
      return s && saveMap(other[k]) && (!s.validate || s.validate(other[k]) === true);
    });
  },

  /** Folds a save from another device (or the cloud) into this one. */
  merge(other, mark) {
    if (!other || typeof other !== 'object') return;
    requireProfile();
    refreshWallet();
    for (const [k, s] of sections) if (other[k]) s.merge(other[k], mark?.[k]);
    mergeWallet(other);
    changed(!!mark);
  },
  serialize() {
    requireProfile();
    refreshWallet();
    if (storage === 'blocked' || !validCore(P)) throw Error('Unreadable progress');
    const out = { v: P.v, bests: ordered(P.bests), trophies: ordered(P.trophies), by: {}, updated: P.updated };
    for (const id of Object.keys(P.by).sort()) {
      const d = P.by[id], row = out.by[id] = { earned: d.earned, spent: d.spent };
      for (const f of COUNTERS) row[f] = ordered(d[f]);
    }
    // A missing section could erase a whole collection of saves. Let the caller stop and retry.
    for (const k of [...sections.keys()].sort()) {
      const snapshot = sections.get(k).snapshot();
      if (!saveMap(snapshot)) throw Error('Unreadable progress section');
      out[k] = ordered(snapshot);
    }
    const text = JSON.stringify(out);
    requireProfile();
    return text;
  },
  /** Test hook: wipe everything. */
  _reset() { P = blank(); changed(); },
};

globalThis.document?.addEventListener?.('visibilitychange', () => progress.retry());
globalThis.addEventListener?.('storage', event => {
  if ((event.key === KEY || event.key === null) && refreshWallet()) subs.forEach(f => f(P));
});

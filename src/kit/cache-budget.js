// Disk only. These five rebuildable caches run on the page and in different workers.
// Fixed shares let each IndexedDB enforce its own limit in a serialized transaction.
// Never open an unrelated database, enumerate origins or touch saves, game files or covers.
const MiB = 1048576;
export const SAVE_RESERVE = 32 * MiB;
export const CACHE_BYTES = Object.freeze({
  people: 256 * MiB, detail: 192 * MiB, sounds: 48 * MiB, sculpts: 32 * MiB, impostors: 32 * MiB,
});
const TOTAL = Object.values(CACHE_BYTES).reduce((a, b) => a + b, 0);
const STORES = {
  people: 'pieces', detail: 'builds', sounds: 'sounds', sculpts: 'shapes', impostors: 'pics',
};

// A storage estimate is a hint and includes the existing caches. Count those bytes
// conservatively. Never allocate more than half the quota left after save headroom.
function plan(s) {
  if (!Number.isSafeInteger(s?.quota) || !Number.isSafeInteger(s?.usage) || s.quota < 0 || s.usage < 0) return null;
  const free = Math.max(0, s.quota - s.usage - SAVE_RESERVE);
  return { free, total: Math.min(TOTAL, Math.floor((s.quota - SAVE_RESERVE) / 2), free) };
}

// Coalesce requests while a burst is being saved. A late answer cannot replace a
// newer sample or undo a quota error. Charge writes pending in this worker and any
// that finished since the latest estimate began, even if they replaced an old key.
export function cacheBudget({ estimate = () => globalThis.navigator?.storage?.estimate?.(), now = Date.now, timeout = 80 } = {}) {
  let generation = 0, reading = null, until = 0, blocked = false;
  let pending = 0, written = 0, accounted = 0;
  // Browsers without estimates still benefit from warm starts. Halve the usual
  // ceiling there. Never increase a tighter known limit on an unavailable reading.
  let free = TOTAL / 2, total = TOTAL / 2;
  function refresh() {
    const id = ++generation, before = written;
    let timer;
    const stop = new Promise(resolve => { timer = setTimeout(resolve, timeout); });
    reading = Promise.race([Promise.resolve().then(estimate), stop]).then(plan).catch(() => null).then(p => {
      clearTimeout(timer);
      if (generation !== id) return;
      if (p) {
        total = Math.max(0, p.total); free = p.free;
        accounted = before;
      } else total = Math.min(total, TOTAL / 2);
      reading = null;
      until = now() + 2000;
      blocked = false;
    });
    return reading;
  }
  async function reserve(kind, bytes) {
    if (!Object.hasOwn(CACHE_BYTES, kind) || !Number.isSafeInteger(bytes) || bytes <= 0) return null;
    if (!reading && now() >= until) refresh();
    while (reading) await reading;
    if (blocked) return null;
    const limit = Math.floor(CACHE_BYTES[kind] * total / TOTAL);
    if (bytes > limit || bytes > free - pending - (written - accounted)) return { limit };
    pending += bytes;
    let done = false;
    return { limit, finish(ok, quota) {
      if (done) return;
      done = true;
      pending -= bytes;
      if (ok) written += bytes;
      if (quota) {
        generation++; reading = null; blocked = true;
        total = Math.floor(total / 2);
        until = now() + 10000;
      }
    } };
  }
  return { reserve, refresh, stats: () => ({ total, pending, blocked, available: Math.max(0, free - pending - (written - accounted)) }) };
}
const budget = cacheBudget();
// This execution context only. No keys, player records or other database handles.
export const cacheBudgetStats = budget.stats;

// Older people records contain only a timestamp. Use the same average size that
// human.outOf assigns them. A malformed entry cannot hide the size of the next one.
function age(key, v) {
  const n = v?.bytes ?? v?.b ?? v?.px?.byteLength ?? (typeof v === 'number' ? 1.5e6 : 0);
  const t = v?.t ?? v;
  return { key, t: Number.isFinite(t) ? t : 0, bytes: Number.isSafeInteger(n) && n > 0 ? n : Infinity };
}

function transaction(db, kind, limit, item, trim) {
  return new Promise(resolve => {
    let t;
    const dropped = [];
    try {
      const name = STORES[kind], pics = kind === 'impostors';
      t = db.transaction(pics ? [name] : [name, 'when'], 'readwrite');
      const data = t.objectStore(name), meta = pics ? data : t.objectStore('when');
      t.onabort = () => resolve({ ok: false, quota: t.error?.name === 'QuotaExceededError' });
      t.oncomplete = () => resolve({ ok: true, dropped });
      if (item) {
        const { key, value, bytes, time } = item;
        data.put(value, key);   // synchronously copied before a worker transfers the buffers
        if (!pics) meta.put(kind === 'people' ? { t: time, b: bytes } : { t: time, bytes }, key);
      }
      if (!trim) return;
      const keys = meta.getAllKeys(), records = meta.getAll();
      records.onsuccess = () => {
        const rows = records.result.map((v, i) => age(keys.result[i], v));
        rows.sort((a, b) => a.key === item?.key ? -1 : b.key === item?.key ? 1 : b.t - a.t);
        let kept = 0;
        for (const [i, row] of rows.entries()) {
          if (kept + row.bytes <= limit && (kind !== 'people' || i < 600)) { kept += row.bytes; continue; }
          dropped.push(row.key);
          data.delete(row.key);
          if (!pics) meta.delete(row.key);
        }
      };
    } catch (e) {
      try { t?.abort(); } catch { /* no active transaction */ }
      resolve({ ok: false, quota: e.name === 'QuotaExceededError' });
    }
  });
}

const pruned = new WeakMap();
/** Keeps only rebuildable data in its existing store. Background writes still start
 * the transaction and clone the data before returning. A failed write is a cache
 * miss. Never retry with buffers that may already have been transferred. */
export async function cachePut(db, kind, key, value, bytes, { background, dropped, batch } = {}) {
  if (!db || !Object.hasOwn(STORES, kind) || db.name !== 'gs-' + kind) return false;
  const claim = await budget.reserve(kind, bytes);
  if (!claim) return false;
  const { limit } = claim;
  const prune = async cap => {
    const last = pruned.get(db);
    if (last && last.cap <= cap && last.until > Date.now()) return;
    pruned.set(db, { cap, until: Date.now() + 2000 });
    const result = await transaction(db, kind, cap, null, true);
    if (result.ok) dropped?.(result.dropped);
  };
  if (!claim.finish) {
    if (limit < CACHE_BYTES[kind]) await prune(limit);
    return false;
  }
  // A full cast arrives together. Retain human.js's single deferred metadata pass
  // on a roomy device. On tight storage prune in the same transaction as the put.
  const trim = !batch || limit < CACHE_BYTES[kind];
  const write = transaction(db, kind, limit, { key, value, bytes, time: Date.now() }, trim).then(async result => {
    claim.finish(result.ok, result.quota);
    if (result.ok) {
      dropped?.(result.dropped);
      if (!trim) batch();
    } else if (result.quota) await prune(Math.floor(limit / 2));
    return result.ok;
  });
  if (!background) return write;
}

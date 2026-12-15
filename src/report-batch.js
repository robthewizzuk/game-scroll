// One immutable retry per endpoint, in the same localStorage write as
// everything still accumulating. Its random key belongs to this report only.
import { HEARTS_URL, deviceId } from './hearts.js';

const RETRY_MS = 24 * 60 * 60 * 1000;
export const MAX_COUNTERS = 640;

export const dictionary = o => !!o && typeof o === 'object' && !Array.isArray(o);
// Preserve usable rows when part of an older diagnostic cache is damaged.
// New rounds and feed scoring must not depend on reading that cache.
export function cleanCounters(rows, fields) {
  for (const [key, c] of Object.entries(rows)) {
    if (!dictionary(c) || fields.some(f => !Number.isFinite(c[f]) || c[f] < 0)) delete rows[key];
  }
}

// Enough for the current catalogue in both screen sizes, with room for
// version changes. Discard the oldest fresh rows first on a long offline run.
export function trimCounters(rows, limit = MAX_COUNTERS) {
  const keys = Object.keys(rows);
  for (let i = 0; i < keys.length - limit; i++) delete rows[keys[i]];
}

function batchId() {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
}

export function reportBatch(path, key, pending, allowed) {
  let retry = pending.$retry, active = null;
  delete pending.$retry;
  function persist() {
    try {
      const raw = JSON.stringify(retry ? { ...pending, $retry: retry } : pending);
      localStorage.setItem(key, raw);
      // A silently dropped rotation leaves the old, unkeyed counters on
      // disk. Do not send them until a restart can recover the same packet.
      return localStorage.getItem(key) === raw;
    } catch { return false; }
  }
  const save = () => allowed() && persist();

  function expired() {
    const age = Date.now() - retry.at, d = retry.data;
    return !(age >= -60_000 && age < RETRY_MS) || typeof retry.batch !== 'string' || !/^[a-f0-9]{32}$/.test(retry.batch) ||
      !dictionary(d?.games) || !Object.values(d.games).every(dictionary) ||
      (path === '/perf' && (!dictionary(d.info) || !Array.isArray(d.errors) || !d.errors.every(dictionary)));
  }
  if (retry && expired()) { retry = null; persist(); }

  return {
    save,
    get retry() { return retry?.data; },
    clear() {
      retry = null;
      active?.abort(); active = null;
      if (!persist()) try { localStorage.removeItem(key); } catch (_) { /* unavailable */ }
    },
    async flush(take, keepalive, outbox) {
      if (!allowed() || active) return;
      if (retry && expired()) { retry = null; save(); }
      if (!retry) {
        if (!globalThis.crypto?.getRandomValues) return;
        const data = take();
        if (!data) return;
        retry = { at: Date.now(), batch: batchId(), data };
      }
      // Don't dispatch if an old, unkeyed copy could survive a restart.
      // No save data is ever evicted to make room for diagnostics.
      if (!save()) return;
      const packet = retry, controller = active = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 25_000);
      try {
        const body = JSON.stringify({ ...packet.data, batch: packet.batch, device: deviceId() });
        const response = outbox ? (outbox.push(JSON.parse(body)), { ok: true })
          : await fetch(HEARTS_URL + path, {
            method: 'POST', keepalive, signal: controller.signal, headers: { 'Content-Type': 'application/json' }, body,
          });
        const status = response.status;
        const refused = status >= 400 && status < 500 && ![408, 425, 429].includes(status);
        // Permission can have been withdrawn and re-enabled during the POST.
        if (retry === packet && (response.ok || refused)) { retry = null; save(); }
      } catch (_) { /* uncertain delivery: keep exactly this batch for the next flush */ }
      finally {
        clearTimeout(timeout);
        if (active === controller) active = null;
      }
    },
  };
}

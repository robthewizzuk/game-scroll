// Only the host reserves sculpts. A card can retry make() many times before
// getting a complete cast. Evicting its first loaded pieces while the last
// ones are coming in could make that loop run forever. Offline storage is
// separate, and a live mesh keeps every array it actually uses.
export function castRetention(pieces, loading, bytesOf, pressure, bodyOf) {
  const owned = new WeakMap(), users = new Map();
  function trim() {
    let spare = [64, 16, 0, 0][pressure()] * 1024 * 1024;
    // Count only dormant pieces. A full strand layer can be as large as
    // dozens of other garments, so a limit on entries isn't sufficient.
    const cold = [...pieces].filter(([k, e]) => e.resting && !users.has(k));
    cold.sort((a, b) => b[1].t - a[1].t);
    for (const [key, entry] of cold) {
      const bytes = entry.bytes ??= bytesOf(entry.p);
      if (bytes <= spare) { spare -= bytes; continue; }
      pieces.delete(key);
      // Only split-loaded heads have a separately backed strip mesh. Keep it
      // for a WebGL return (or as a base for a detail-only WebGPU upgrade).
      if (!spare || !bodyOf) continue;
      const base = key + ':body';
      if (pieces.has(base) || loading.has(base) || users.has(base)) continue;
      const p = bodyOf(entry.p);
      if (!p) continue;
      const cost = bytesOf(p);
      if (cost <= spare) {
        pieces.set(base, { p, t: entry.t, bytes: cost, resting: true });
        spare -= cost;
      }
    }
  }
  function retire(key) {
    if (users.has(key)) return;
    const entry = pieces.get(key);
    if (entry) entry.resting = true;
  }
  function release(keys) {
    for (const k of keys) {
      const n = users.get(k) - 1;
      if (n) { users.set(k, n); continue; }
      users.delete(k);
      // A body request may publish a full sculpt from device storage.
      const waits = [loading.get(k), loading.get(k + ':body')].filter(Boolean);
      if (waits.length) {
        const finish = () => { retire(k); trim(); };
        for (const wait of waits) wait.then(finish, finish);
      } else retire(k);
    }
    trim();
  }
  function reserve(scope, key) {
    if (!scope?.alive) return;
    let keys = owned.get(scope);
    if (!keys) {
      owned.set(scope, keys = new Set());
      scope.onRelease(() => release(keys));
    }
    if (keys.has(key)) return;
    keys.add(key);
    users.set(key, (users.get(key) || 0) + 1);
  }
  return { reserve, inUse: key => users.has(key), trim };
}

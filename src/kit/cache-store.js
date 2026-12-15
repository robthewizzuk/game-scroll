// IndexedDB for rebuildable assets only. A cache miss can cost a sculpt or
// repaint. It must never leave Play waiting forever. Saves, game files and
// signatures have different policies and do not use this adapter.
export function cacheStore(name, stores, { enabled, timeout = 1200 } = {}) {
  let connection, opening, retryAt = 0;

  function open() {
    if (enabled && !enabled()) return null;
    if (connection) return connection;
    if (opening) return opening;
    if (Date.now() < retryAt) return null;
    let request;
    try { request = indexedDB.open(name, 1); }
    catch { return null; }
    opening = new Promise(resolve => {
      let ended = false;
      const miss = () => {
        if (ended) return;
        ended = true; clearTimeout(timer);
        opening = null; retryAt = Date.now() + 10000;
        resolve(null);
      };
      const timer = setTimeout(miss, timeout);
      request.onblocked = request.onerror = miss;
      request.onupgradeneeded = () => {
        for (const store of stores) request.result.createObjectStore(store);
      };
      request.onsuccess = () => {
        const db = request.result;
        // open() cannot be aborted. Release a connection that arrives
        // after a deadline or a blocked upgrade, even after a retry.
        if (ended) { db.close(); return; }
        ended = true; clearTimeout(timer);
        connection = db; opening = null;
        db.onversionchange = db.onclose = () => {
          if (connection === db) connection = null;
          db.close();
        };
        resolve(db);
      };
    });
    return opening;
  }

  function tx(db, mode, run) {
    return new Promise(resolve => {
      let transaction, timer;
      function stop() {
        clearTimeout(timer);
        try { transaction?.abort(); } catch { /* already finished */ }
        resolve(null);
      }
      try {
        transaction = db.transaction(stores, mode);
        const r = run(...stores.map(k => transaction.objectStore(k)));
        if (mode === 'readonly') timer = setTimeout(stop, timeout);
        transaction.oncomplete = () => { clearTimeout(timer); resolve(r?.result); };
        transaction.onerror = transaction.onabort = () => { clearTimeout(timer); resolve(null); };
      } catch { stop(); }
    });
  }
  return { open, tx };
}

// Hung IndexedDB requests can hold the very first scene behind a loading cover.
// Drive all outcomes, including a late connection after a successful retry.
import assert from 'node:assert/strict';
import { cacheStore } from '../../src/kit/cache-store.js';

const original = Object.getOwnPropertyDescriptor(globalThis, 'indexedDB'), clock = Date.now;
const requests = [];
let now = 10, enabled = false;
function db() {
  return {
    closed: 0, stores: [],
    close() { this.closed++; },
    createObjectStore(k) { this.stores.push(k); },
    transaction(stores, mode) {
      assert.deepEqual(stores, this.stores);
      return this.last = {
        mode, objectStore: k => k, aborted: false,
        abort() { this.aborted = true; this.onabort?.(); },
      };
    },
  };
}
try {
  Date.now = () => now;
  const store = cacheStore('test', ['pieces', 'when'], { timeout: 10, enabled: () => enabled });
  Object.defineProperty(globalThis, 'indexedDB', { configurable: true, value: {
    open(name, version) {
      assert.equal(name, 'test');
      assert.equal(version, 1);
      const r = { result: db() };
      requests.push(r);
      return r;
    },
  } });
  assert.equal(await store.open(), null);
  assert.equal(requests.length, 0, 'disabled caches do not even connect');
  enabled = true;
  const stalled = store.open();
  assert.equal(stalled, store.open(), 'one pending open per store');
  assert.equal(await stalled, null);
  assert.equal(await store.open(), null);
  assert.equal(requests.length, 1, 'do not queue more opens on a stalled database');
  now += 11000;
  const second = store.open();
  requests[1].onblocked();
  assert.equal(await second, null);
  now += 11000;
  const third = store.open(), current = requests[2].result;
  requests[2].onupgradeneeded();
  requests[2].onsuccess();
  assert.equal(await third, current);
  for (const late of requests.slice(0, 2)) {
    late.onsuccess();
    assert.equal(late.result.closed, 1);
  }
  assert.deepEqual(current.stores, ['pieces', 'when']);
  assert.equal(await store.open(), current);
  const row = store.tx(current, 'readonly', (a, b) => ({ result: [a, b] }));
  current.last.oncomplete();
  assert.deepEqual(await row, current.stores);
  assert.equal(await store.tx(current, 'readonly', () => ({ result: 1 })), null);
  assert.ok(current.last.aborted);
  const failed = store.tx(current, 'readonly', () => ({ result: 99 }));
  current.last.onabort();
  assert.equal(await failed, null);
  assert.equal(await store.tx(current, 'readwrite', () => { throw new Error('bad row'); }), null);
  assert.ok(current.last.aborted);
  current.onversionchange();
  assert.equal(current.closed, 1);
  const reopened = store.open();
  requests[3].onsuccess();
  current.onclose();
  assert.equal(await reopened, requests[3].result);
  assert.equal(await store.open(), requests[3].result);
  requests[3].result.onclose();
  const failedOpen = store.open();
  requests[4].onerror();
  assert.equal(await failedOpen, null);
  Object.defineProperty(globalThis, 'indexedDB', { configurable: true, get: () => { throw new Error('private'); } });
  now += 11000;
  assert.equal(await store.open(), null);
} finally {
  Date.now = clock;
  if (original) Object.defineProperty(globalThis, 'indexedDB', original);
  else delete globalThis.indexedDB;
}

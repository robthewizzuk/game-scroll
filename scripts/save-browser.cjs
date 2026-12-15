// node scripts/save-browser.cjs (Chromium, --webkit for WebKit). No app server or existing profile required.
// Restart the browser with the same disposable storage to verify what actually reached disk.
const assert = require('node:assert/strict');
const { mkdtempSync, rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { engine } = require('./lib/check-browser.cjs');

async function run() {
  const { build } = await import('vite');
  const [bundle] = await build({ configFile: false, logLevel: 'error', build: {
    write: false, lib: { entry: join(__dirname, '../src/saves.js'), name: 'slots', formats: ['iife'] },
  } });
  const profile = mkdtempSync(join(tmpdir(), 'gs-save-'));
  const errors = [];
  let context;
  async function open(before) {
    const p = await context.newPage();
    p.on('pageerror', err => errors.push(String(err)));
    if (before) await p.addInitScript(before);
    await p.goto('https://saves.test/');
    await p.addScriptTag({ content: bundle.output[0].code });
    await p.evaluate(() => {
      window.game = { id: 'story', save: { version: 2 } };
      window.cloud = slots.savesFor(game);
      window.phone = slots.localSavesFor(game);
      window.disk = () => JSON.parse(localStorage.getItem('gs_saves'));
      window.row = (key, value) => new Promise((resolve, reject) => {
        const request = indexedDB.open('gs-local');
        request.onsuccess = () => {
          const db = request.result, tx = db.transaction('saves', value ? 'readwrite' : 'readonly');
          const store = tx.objectStore('saves'), rq = value ? store.put(value, key) : store.get(key);
          tx.oncomplete = () => { db.close(); resolve(rq.result); };
          tx.onabort = () => reject(tx.error);
        };
        request.onerror = () => reject(request.error);
      });
    });
    return p;
  }
  async function restart() {
    await context?.close();
    context = await engine.launchPersistentContext(profile, { headless: true });
    await context.route('https://saves.test/**', route => route.fulfill({ contentType: 'text/html', body: '<!doctype html>' }));
    return open();
  }
  try {
    let p = await restart();
    const durable = { save: 'durable', local: 'durable' };
    assert.deepEqual(await p.evaluate(async () => {
      const old = slots.localSavesFor('upgrade');
      await slots._localFlushed();
      cloud.save({ turn: 1 });
      phone.saveLocal({ turn: 1 });
      old.saveLocal({ count: 7 });
      await slots._localFlushed();
      const local = await row(game.id);
      return [slots.saveStatus(game), local.v, local.r, !!local.w, !!local.z?.length];
    }), [durable, 2, 1, true, true]);

    assert.deepEqual(await p.evaluate(async () => {
      const key = 'rejected', s = slots.savesFor(key), l = slots.localSavesFor(key);
      await slots._localFlushed();
      s.save(1); l.saveLocal(1); await slots._localFlushed();
      const events = [], off = slots.onSaveStatus(status => events.push(status));
      const circular = {}; circular.self = circular;
      const result = [s.save(circular), l.saveLocal('界'.repeat(175000))];
      await slots.retrySaves();
      result.push(slots.saveStatus(key), s.load(), l.loadLocal(), disk()[key].r, (await row(key)).r);
      s.clearSave(); l.clearLocal(); await slots._localFlushed();
      off();
      return [...result, slots.saveStatus(key), events.some(s => s.save === 'rejected' && s.local === 'rejected')];
    }), [false, false, { save: 'rejected', local: 'rejected', rejected: true }, 1, 1, 1, 1, durable, true]);

    // Fail both writes. A newer accepted turn replaces the queued one. Simulate returning to the app.
    assert.deepEqual(await p.evaluate(async () => {
      const set = Storage.prototype.setItem, put = IDBObjectStore.prototype.put;
      Storage.prototype.setItem = function (k, v) {
        if (k === 'gs_saves') throw new DOMException('full', 'QuotaExceededError');
        return set.call(this, k, v);
      };
      IDBObjectStore.prototype.put = () => { throw new DOMException('full', 'QuotaExceededError'); };
      const ok = [2, 3].every(turn => cloud.save({ turn }) && phone.saveLocal({ turn, cells: 'ab'.repeat(100000) }));
      await slots._localFlushed();
      const pending = [ok, cloud.load().turn, phone.loadLocal().turn, disk().story.d.turn, (await row(game.id)).r, slots.saveStatus(game)];
      Storage.prototype.setItem = set;
      IDBObjectStore.prototype.put = put;
      document.dispatchEvent(new Event('visibilitychange'));
      await slots._localFlushed();
      return [...pending, slots.saveStatus(game)];
    }), [true, 3, 3, 1, 1, { save: 'pending', local: 'pending' }, durable]);

    p = await restart();
    assert.deepEqual(await p.evaluate(async () => {
      const old = slots.localSavesFor(game.id);
      slots._forgetLocal();
      const attempted = old.saveLocal({ turn: 0 });
      old.clearLocal();
      await slots._localFlushed();
      old.clearLocal();
      slots.savesFor(game.id).clearSave();
      return [attempted, old.saveLocal(1), cloud.load().turn, phone.loadLocal().turn, phone.loadLocal().cells.length, slots.saveStatus(game)];
    }), [false, false, 3, 3, 200000, durable]);

    // A blocked database still permits session play. Retrying must check BOTH affected keys
    // before writing the temporary data, including one with an existing save on disk.
    const offline = await open(() => {
      const open = IDBFactory.prototype.open;
      IDBFactory.prototype.open = () => { throw new Error('private mode'); };
      window.restore = () => { IDBFactory.prototype.open = open; };
    });
    assert.deepEqual(await offline.evaluate(async () => {
      const empty = slots.localSavesFor('empty');
      await slots._localFlushed();
      const session = [phone.saveLocal({ turn: 0 }), phone.loadLocal().turn, empty.saveLocal(42), slots.saveStatus(game).local];
      restore();
      await slots.retrySaves();
      return [...session, phone.loadLocal().turn, empty.loadLocal(), slots.saveStatus().local, (await row('empty')).r];
    }), [true, 0, true, 'blocked', 3, 42, 'durable', 1]);
    await offline.close();

    assert.deepEqual(await p.evaluate(async () => {
      const before = await row('upgrade');
      const bad = slots.localSavesFor({ id: 'upgrade', save: { version: 2, migrateLocal: d => { d.count = 0; throw Error('broken upgrade'); } } });
      await slots._localFlushed();
      const fallback = bad.loadLocal('none');
      bad.clearLocal();
      const accepted = bad.saveLocal({ count: 0 });
      const good = slots.localSavesFor({ id: 'upgrade', save: { version: 2, migrateLocal: d => ({ n: d.count }) } });
      const result = good.loadLocal();
      await slots._localFlushed();
      const rec = await row('upgrade');
      return [fallback, accepted, result.n, rec.v, rec.r, rec.t === before.t];
    }), ['none', false, 7, 2, 2, true]);

    // A read error must not look like an empty slot. Keep an unreadable original intact.
    assert.deepEqual(await p.evaluate(async () => {
      const corrupt = { t: 1, v: 2, text: '{bad' };
      await row('damaged', corrupt);
      const broken = slots.localSavesFor('damaged');
      await slots._localFlushed();
      broken.clearLocal();
      const held = [broken.saveLocal(9), slots.saveStatus('damaged').local, (await row('damaged')).text];
      await row('damaged', { t: 1, text: '{"restored":true}' });
      await slots.retrySaves();
      return [...held, broken.loadLocal().restored, slots.saveStatus('damaged').local];
    }), [false, 'blocked', '{bad', true, 'durable']);

    // A future client may store extra metadata. An older build must not discard
    // those fields, even if the payload itself is valid and uses the same version.
    assert.deepEqual(await p.evaluate(async () => {
      const id = 'future';
      await row(id, { t: 7, text: '3', other: 'keep' });
      const newer = slots.localSavesFor(id);
      await slots._localFlushed();
      newer.clearLocal();
      const accepted = newer.saveLocal(4);
      await slots._localFlushed();
      const held = [accepted, slots.saveStatus(id).local, (await row(id)).other];
      await row(id, { t: 8, text: '5' });
      await slots.retrySaves();
      held.push(newer.loadLocal());
      // The same row can gain an unfamiliar field after load, without a
      // move changing its version. Check it again inside the transaction.
      await row(id, { t: 8, text: '5', other: 'later' });
      newer.clearLocal();
      await slots._localFlushed();
      held.push(slots.saveStatus(id).local, (await row(id)).other);
      await row(id, { t: 8, text: '5' });
      await slots.retrySaves();
      return [...held, newer.loadLocal()];
    }), [false, 'blocked', 'keep', 5, 'blocked', 'later', 5]);

    // A change without a revision update must not pass the final comparison.
    assert.deepEqual(await p.evaluate(async () => {
      const id = 'same-stamp';
      await row(id, { t: 9, text: '7' });
      const old = slots.localSavesFor(id);
      await slots._localFlushed();
      await row(id, { t: 9, text: '8' });
      old.saveLocal(0);
      await slots._localFlushed();
      const held = [slots.saveStatus(id).local, (await row(id)).text];
      await slots.retrySaves();
      const before = old.loadLocal();
      old.saveLocal({ n: 4 });
      await slots._localFlushed();
      const compressed = await row(id);
      compressed.z[0] ^= 1;
      await row(id, compressed);
      old.clearLocal();
      await slots._localFlushed();
      held.push(before, slots.saveStatus(id).local, (await row(id)).z?.[0] === compressed.z[0]);
      compressed.z[0] ^= 1;
      await row(id, compressed);
      await slots.retrySaves();
      return [...held, old.loadLocal()];
    }), ['blocked', '8', 8, 'blocked', true, { n: 4 }]);

    // An individual put can succeed and still get rolled back. Confirm only
    // the completed transaction, including on an older browser without hints.
    assert.deepEqual(await p.evaluate(async () => {
      const id = 'transaction', turn = slots.localSavesFor(id);
      await slots._localFlushed();
      turn.saveLocal(1);
      await slots._localFlushed();
      const put = IDBObjectStore.prototype.put, start = IDBDatabase.prototype.transaction;
      const modes = [];
      IDBDatabase.prototype.transaction = function (store, mode, options) {
        if (mode === 'readwrite') modes.push(options?.durability || 'default');
        return start.apply(this, arguments);
      };
      IDBObjectStore.prototype.put = function () {
        const request = put.apply(this, arguments);
        request.addEventListener('success', () => this.transaction.abort());
        return request;
      };
      turn.saveLocal(2);
      await slots._localFlushed();
      const held = [slots.saveStatus(id).local, (await row(id)).r];
      IDBObjectStore.prototype.put = put;
      IDBDatabase.prototype.transaction = function (store, mode, options) {
        if (mode === 'readwrite') {
          modes.push(options?.durability || 'default');
          if (options) throw new TypeError('Unsupported transaction options');
        }
        return start.apply(this, arguments);
      };
      await slots.retrySaves();
      IDBDatabase.prototype.transaction = start;
      return [...held, slots.saveStatus(id).local, (await row(id)).r, modes];
    }), ['pending', 1, 'durable', 2, ['strict', 'strict', 'default']]);

    // An abort can also reach a pending request as an error. The transaction
    // may already be inactive when its error handler runs.
    assert.deepEqual(await p.evaluate(async () => {
      const id = 'transaction', turn = slots.localSavesFor(id);
      const get = IDBObjectStore.prototype.get;
      IDBObjectStore.prototype.get = function () {
        const rq = get.apply(this, arguments);
        if (this.transaction.mode === 'readwrite') this.transaction.abort();
        return rq;
      };
      turn.saveLocal(3);
      await slots._localFlushed();
      IDBObjectStore.prototype.get = get;
      const held = [slots.saveStatus(id).local, (await row(id)).r];
      await slots.retrySaves();
      return [...held, slots.saveStatus(id).local, (await row(id)).r];
    }), ['pending', 2, 'durable', 3]);
    assert.deepEqual(errors, []);

    // A broken sequence inside an otherwise valid JSON string must not
    // turn into a replacement character. Legacy records counted UTF-16
    // units and can legitimately take more than 512 KiB when decoded.
    assert.deepEqual(await p.evaluate(async () => {
      async function store(id, bytes, legacy = false) {
        const packed = new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate-raw'));
        const z = new Uint8Array(await new Response(packed).arrayBuffer());
        await row(id, legacy ? { t: 2, z } : { t: 2, v: 1, r: 1, w: 'writer', z });
        return slots.localSavesFor(id);
      }
      const wide = '界'.repeat(200000);
      const old = await store('old-wide', JSON.stringify(wide), true);
      const broken = await store('bad-utf8', new Uint8Array([34, 255, 34]));
      const large = await store('too-wide', JSON.stringify(wide));
      await slots._localFlushed();
      const guarded = [old.loadLocal() === wide, broken.loadLocal('fallback'), broken.saveLocal(1), large.saveLocal(2)];
      broken.clearLocal(); large.clearLocal();
      for (const id of ['bad-utf8', 'too-wide']) {
        guarded.push(slots.saveStatus(id).local, !!(await row(id)).z);
        await row(id, { t: 3, text: 'true' });
      }
      await slots.retrySaves();
      return [...guarded, broken.loadLocal(), large.loadLocal()];
    }), [true, 'fallback', false, false, 'blocked', true, 'blocked', true, true, true]);

    // The second tab read v2. Before it writes, upgrade the slot to v3 in the first tab.
    const stale = await open();
    await stale.evaluate(() => slots._localFlushed());
    await p.evaluate(async () => {
      const v3 = { id: game.id, save: { version: 3, migrate: d => d, migrateLocal: d => d } };
      slots.savesFor(v3).load();
      slots.localSavesFor(v3).loadLocal();
      await slots._localFlushed();
    });
    assert.deepEqual(await stale.evaluate(async () => {
      cloud.clearSave();
      phone.clearLocal();
      await slots._localFlushed();
      return [disk().story.v, (await row(game.id)).v, slots.saveStatus(game)];
    }), [3, 3, { save: 'blocked', local: 'blocked' }]);
    await stale.close();
    await p.evaluate(async () => {
      const v3 = { id: game.id, save: { version: 3 } };
      slots.savesFor(v3).clearSave();
      slots.localSavesFor(v3).clearLocal();
      await slots._localFlushed();
    });
    p = await restart();
    assert.deepEqual(await p.evaluate(async () => {
      await slots._localFlushed();
      const local = await row(game.id);
      return [cloud.save(1), phone.saveLocal(1), disk().story.cleared, local.gone, local.v, !!local.w,
        slots.savesFor({ id: game.id, save: { version: 3 } }).load('cleared')];
    }), [false, false, true, true, 3, true, 'cleared']);
    console.log('save browser: pending writes, rollback, resume, two restarts, unread slots, private mode, migration, bounded UTF-8 decoding, repair, stale tab and tombstones passed');
    await checkPublication(p, open, restart, bundle.output[0].code);
    assert.deepEqual(errors, []);
  } finally {
    await context?.close();
    rmSync(profile, { recursive: true, force: true });
  }
}

// Use the real origin lock and localStorage. The browser may deliver storage
// events before or after a peer has closed, so check both live and cold recovery.
async function checkPublication(page, open, restart, code) {
  const published = tab => tab.waitForFunction(async () =>
    (await navigator.locks.query()).held.some(lock => lock.name === 'gs_saves'));
  assert.ok(await page.evaluate(() => !!navigator.locks), 'this browser must support the contested path');
  await published(page);
  assert.deepEqual(await page.evaluate(() => {
    const writes = [], set = Storage.prototype.setItem;
    Storage.prototype.setItem = function (k, v) { writes.push(k); return set.call(this, k, v); };
    slots.savesFor('single').save(1);
    Storage.prototype.setItem = set;
    return writes;
  }), ['gs_saves'], 'one active tab still commits synchronously in one write');

  const peer = await open();
  const play = (tab, id) => tab.evaluate(id => {
    const slot = slots.savesFor(id);
    for (let i = 1; i <= 12; i++) if (!slot.save(i)) return false;
    return slot.load();
  }, id);
  assert.deepEqual(await Promise.all([play(page, 'red'), play(peer, 'blue')]), [12, 12]);
  await peer.close();
  await page.bringToFront();
  await page.waitForFunction(() => disk().red?.d === 12 && disk().blue?.d === 12
    && !Object.keys(localStorage).some(k => k.startsWith('gs_save_wait_')));

  // Nest two synchronous commits from independent windows. Both read the
  // old position before either writes, with the same clock in both realms.
  await page.evaluate(() => new Promise(resolve => {
    const el = document.createElement('iframe');
    el.id = 'second';
    el.onload = () => resolve();
    el.src = '/other';
    document.body.appendChild(el);
  }));
  await page.frames().find(frame => frame.url().endsWith('/other')).addScriptTag({ content: code });
  for (const reverse of [false, true]) {
    assert.ok(await page.evaluate(reverse => {
      const second = document.querySelector('#second').contentWindow;
      const first = slots.savesFor('tie'), other = second.slots.savesFor('tie');
      const [a, b] = reverse ? [other, first] : [first, other];
      first.save('prior');
      const clock = Date.now, otherClock = second.Date.now, at = disk().tie.t + 1;
      Date.now = second.Date.now = () => at;
      try { return a.save({ toJSON() { b.clearSave(); return 'conflict'; } }); }
      finally { Date.now = clock; second.Date.now = otherClock; }
    }, reverse));
    await page.waitForFunction(() => disk().tie.gone === true
      && !Object.keys(localStorage).some(k => k.startsWith('gs_save_wait_')));
  }
  await page.evaluate(() => document.querySelector('#second').remove());

  // A final handler can run after the original owner parks. No live app
  // takes over publication until a fresh process opens the same profile.
  assert.deepEqual(await page.evaluate(() => {
    localStorage.setItem('gs_cloud', '{"account":"original"}');
    window.addEventListener('pagehide', () => {
      const game = slots.savesFor('late');
      for (let i = 0; i < 15; i++) game.save(i);
    }, { once: true });
    window.dispatchEvent(new Event('pagehide'));
    localStorage.setItem('gs_cloud', '{"account":"other"}');
    return [!!disk().late, Object.keys(localStorage).filter(k => k.startsWith('gs_save_wait_')).length];
  }), [false, 1]);
  page = await restart();
  await published(page);
  assert.deepEqual(await page.evaluate(() => [slots.saveStatus().save, !!disk().late,
    Object.keys(localStorage).filter(k => k.startsWith('gs_save_wait_')).length]), ['blocked', false, 1]);
  assert.deepEqual(await page.evaluate(async () => {
    localStorage.setItem('gs_cloud', '{"account":"original"}');
    await slots.retrySaves();
    return [slots.saveStatus().save, !!disk().late, Object.keys(localStorage).filter(k => k.startsWith('gs_save_wait_')).length];
  }), ['blocked', false, 1], 'a page loaded as the other account cannot become the original account');
  page = await restart();
  await published(page);
  assert.deepEqual(await page.evaluate(async () => {
    await slots.retrySaves();
    return [disk().late?.d, disk().red?.d, disk().blue?.d, disk().tie?.gone,
      Object.keys(localStorage).some(k => k.startsWith('gs_save_wait_'))];
  }), [14, 12, 12, true, false]);
  await page.close();

  for (const before of [
    () => Object.defineProperty(navigator, 'locks', { value: undefined }),
    () => Object.defineProperty(navigator, 'locks', { value: { request: async () => { throw Error('denied'); } } }),
  ]) {
    const fallback = await open(before);
    assert.ok(await fallback.evaluate(async () => {
      await slots._localFlushed();
      const s = slots.savesFor('fallback'), next = s.load(0) + 1;
      return s.save(next) && disk().fallback?.d === next;
    }));
    await fallback.close();
  }
  const parked = await open();
  assert.deepEqual(await parked.evaluate(async () => {
    const local = slots.localSavesFor('late-device');
    await slots._localFlushed();
    local.saveLocal({ turn: 1 });
    await slots._localFlushed();
    // Replace the device while the IndexedDB request itself is pending.
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (...args) {
      const request = put.apply(this, args);
      if (args[1] === 'late-device') localStorage.setItem('gs_device', '"replacement-device"');
      return request;
    };
    local.saveLocal({ turn: 2 });
    await slots._localFlushed();
    IDBObjectStore.prototype.put = put;
    await slots.retrySaves();
    return [(await row('late-device')).r, local.loadLocal('blocked'), local.saveLocal(3), slots.saveStatus('late-device')];
  }), [1, 'blocked', false, { save: 'blocked', local: 'blocked' }], 'a stale IndexedDB request aborts before commit');
  await parked.close();
  const another = await restart();
  assert.deepEqual(await another.evaluate(async () => {
    const theirs = slots.localSavesFor('late-device');
    const id = 'legacy-writer';
    await row(id, { v: 1, t: 1, r: 1, w: 'not-an-installation', text: '22' });
    const legacy = slots.localSavesFor(id);
    await slots._localFlushed();
    const check = [theirs.loadLocal('held'), theirs.saveLocal(3), slots.saveStatus('late-device').isolated, legacy.loadLocal()];
    // Restore this disposable test's original installation identifier.
    localStorage.setItem('gs_device', JSON.stringify((await row('late-device')).device));
    return check;
  }), ['held', false, true, 22], 'only an explicit installation marker can isolate a phone save');
  const restored = await restart();
  assert.deepEqual(await restored.evaluate(async () => {
    const back = slots.localSavesFor('late-device');
    await slots._localFlushed();
    return [back.loadLocal(), slots.saveStatus('late-device').local];
  }), [{ turn: 1 }, 'durable']);
  await restored.close();
  console.log('save browser: concurrent tabs, tied save vs clear, journal recovery after relaunch, account protection and lock fallback passed');
}
run().catch(e => { console.error(e); process.exitCode = 1; });

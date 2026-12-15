// Kit test part "saves": node scripts/kit-test.mjs saves   (every part: npm run kit-test)
import assert from 'node:assert/strict';
import { deflateSync, inflateSync, strFromU8, strToU8 } from 'fflate';

// save versions: old saves go through migrate(), a newer save is kept safe
{
  globalThis.localStorage ??= (() => { const m = new Map(); return { getItem: k => m.has(k) ? m.get(k) : null, setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k) }; })();
  const { savesFor, _resetSaves } = await import('../../src/saves.js');
  _resetSaves();
  const v1 = savesFor({ id: 'sv-test' });
  assert.ok(v1.save({ coins: 5 }), 'v1 saves');
  const calls = [];
  const v2 = savesFor({ id: 'sv-test', save: { version: 2, migrate: (d, from) => { calls.push(from); return { gold: d.coins * 10 }; } } });
  assert.deepEqual(v2.load({}), { gold: 50 }, 'migrated to v2');
  assert.deepEqual(v2.load({}), { gold: 50 }, 'migration kept (runs once)');
  assert.deepEqual(calls, [1], 'migrate got from=1 once');
  assert.deepEqual(v1.load('fallback'), 'fallback', 'older game copy gets the fallback for a newer save');
  assert.equal(v1.save({ coins: 1 }), false, 'older game copy cannot overwrite a newer save');
  assert.deepEqual(v2.load({}), { gold: 50 }, 'newer save untouched');
  const bad = savesFor({ id: 'sv-test', save: { version: 3, migrate: () => { throw new Error('x'); } } });
  assert.equal(bad.load('fb'), 'fb', 'failed migrate gives the fallback');
  const none = savesFor({ id: 'sv-test', save: { version: 3 } });
  assert.equal(none.load('fb'), 'fb', 'no migrate gives the fallback');
  _resetSaves();
  console.log('saves: versions + migrate ok');

  // bigger saves: 8 KB of JSON, kept packed; the cloud save takes packed and plain saves alike
  const { SAVE_MAX, LOCAL_MAX, localSavesFor } = await import('../../src/saves.js'), { progress } = await import('../../src/kit/progress.js');
  assert.equal(SAVE_MAX, 8192); assert.equal(LOCAL_MAX, 512 * 1024);
  const big = savesFor({ id: 'sv-big' });
  const levels = Array.from({ length: 150 }, (_, i) => ({ id: i, stars: i % 4, best: 1000 + i * 7, done: i % 3 === 0 }));   // about 6 KB: three times the old limit
  const size = JSON.stringify({ levels }).length;
  assert.ok(size > 5000 && size < SAVE_MAX, 'test save is ' + size + ' bytes');
  assert.ok(big.save({ levels }), 'a 6 KB save is taken');
  assert.deepEqual(big.load(null), { levels }, 'and comes back the same');
  assert.equal(big.save({ junk: 'x'.repeat(SAVE_MAX) }), false, 'over 8 KB is refused');
  assert.deepEqual(big.load(null), { levels }, 'and the save before it is kept');
  const kept = JSON.parse(globalThis.localStorage.getItem('gs_saves'))['sv-big'];
  assert.ok(typeof kept.z === 'string' && kept.d === undefined && kept.z.length < size / 3, `kept packed: ${size} bytes as ${kept.z.length}`);
  const small = savesFor({ id: 'sv-small' }); small.save({ a: 1 });
  assert.deepEqual(JSON.parse(globalThis.localStorage.getItem('gs_saves'))['sv-small'].d, { a: 1 }, 'a tiny save is kept as it is (packing would not shrink it)');
  // the cloud save: what goes up is packed; what comes down may be packed or plain (an older save), newest wins
  const snap = JSON.parse(JSON.stringify(progress.snapshot ? progress.snapshot() : {}));
  const up = snap.saves || JSON.parse(globalThis.localStorage.getItem('gs_saves'));
  assert.ok(typeof up['sv-big'].z === 'string', 'the cloud save carries the packed form');
  _resetSaves();
  assert.equal(big.load('none'), 'none', 'wiped');
  const { default: _ } = { default: 0 };
  const later = Date.now() + 5000;
  progress.merge?.({ saves: { 'sv-big': { ...up['sv-big'], t: later }, 'sv-plain': { t: later, d: { old: true } }, 'sv-bad': { t: later, z: '!!not base64!!' }, 'sv-huge': { t: later, d: { junk: 'x'.repeat(SAVE_MAX + 10) } } } });
  if (progress.merge) {
    assert.deepEqual(big.load(null), { levels }, 'a packed save from the cloud is read');
    assert.deepEqual(savesFor('sv-plain').load(null), { old: true }, 'a plain save from the cloud is read');
    assert.equal(savesFor('sv-bad').load('fb'), 'fb', 'one that cannot be unpacked is left out');
    assert.equal(savesFor('sv-huge').load('fb'), 'fb', 'and one over the limit');
  }
  // the phone-only slot, with no database here (node): it still works for the session
  const loc = localSavesFor({ id: 'sv-local' });
  assert.equal(loc.loadLocal('none'), 'none', 'nothing saved yet');
  const world = { cells: 'ab'.repeat(100000) };
  assert.ok(loc.saveLocal(world), 'a 200 KB phone save is taken'); assert.deepEqual(loc.loadLocal(null), world);
  assert.equal(loc.saveLocal({ junk: 'x'.repeat(LOCAL_MAX) }), false, 'over 512 KB is refused');
  loc.clearLocal(); assert.equal(loc.loadLocal('none'), 'none', 'cleared');
  _resetSaves();
  console.log(`saves: 8 KB cloud slot kept packed (${size} bytes as ${kept.z.length}), cloud merge, phone slot ok`);
}

// The game sees RAM immediately. The host tracks the last successful disk write independently.
{
  const { savesFor, localSavesFor, SAVE_MAX, LOCAL_MAX, saveStatus, onSaveStatus, retrySaves, _resetSaves } = await import('../../src/saves.js');
  const { progress } = await import('../../src/kit/progress.js');
  const { store } = await import('../../src/util.js');
  // Replace the storage adapter while keeping the same device profile.
  const disk = new Map([['gs_device', globalThis.localStorage.getItem('gs_device')]]);
  let quota = false, unableToRead = false;
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
    getItem(k) { if (unableToRead && k === 'gs_saves') throw Error('unreadable'); return disk.get(k) ?? null; },
    setItem(k, v) { if (quota && k === 'gs_saves') throw Error('full'); disk.set(k, String(v)); },
  } });
  const index = () => JSON.parse(disk.get('gs_saves'));
  _resetSaves();
  const game = savesFor('turn'), events = [];
  const off = onSaveStatus(status => events.push(status.save));
  assert.equal(game.save({ n: 1 }), true);
  assert.equal(saveStatus('turn').save, 'durable');
  await Promise.resolve();
  quota = true;
  assert.equal(store.set('gs_saves', {}), false);
  assert.equal(game.save({ n: 2 }), true);
  assert.deepEqual(game.load(), { n: 2 });
  assert.deepEqual(index().turn.d, { n: 1 });
  assert.equal(saveStatus().save, 'pending');
  await Promise.resolve();
  assert.equal(game.save({ n: 3 }), true);
  quota = false;
  assert.equal((await retrySaves()).save, 'durable');
  assert.deepEqual(index().turn.d, { n: 3 });
  assert.deepEqual(events, ['durable', 'pending', 'durable']);
  off();

  const rejected = [], stop = onSaveStatus(s => rejected.push(s.save));
  const saved = disk.get('gs_saves');
  const circular = {}; circular.self = circular;
  for (const payload of ['界'.repeat(3000), circular, undefined, 3n]) {
    assert.equal(game.save(payload), false);
    assert.equal(saveStatus('turn').save, 'rejected');
    assert.deepEqual(game.load(), { n: 3 });
  }
  assert.equal((await retrySaves()).save, 'rejected', 'invalid data cannot be recovered by retry');
  assert.equal(disk.get('gs_saves'), saved);
  assert(game.save({ n: 3 }));
  await Promise.resolve();
  assert.deepEqual(rejected, ['rejected', 'durable']);
  stop();
  const empty = savesFor('empty');
  assert.equal(empty.save(undefined), false);
  assert.equal(saveStatus('empty').save, 'rejected');
  empty.clearSave();
  assert.equal(saveStatus('empty').save, 'empty');
  quota = true;
  assert(game.save({ n: 3 }));
  const warnings = [], detach = onSaveStatus(s => warnings.push([s.save, !!s.rejected]));
  assert.equal(game.save(circular), false);
  await Promise.resolve();
  quota = false;
  await retrySaves();
  assert.equal(saveStatus('turn').save, 'rejected', 'recovery of the pending edit does not fix the rejected one');
  assert(game.save({ n: 3 }));
  await Promise.resolve();
  detach();
  assert.deepEqual(warnings, [['pending', true], ['rejected', true], ['durable', false]]);

  // A reserved game ID used to create a save index that no game could read on restart.
  const beforeInvalid = disk.get('gs_saves');
  for (const id of ['constructor', 'toString', '__proto__', '', null, 12]) {
    const cloud = savesFor({ id }), local = localSavesFor({ id });
    assert.equal(cloud.save(1), false);
    assert.equal(local.saveLocal(1), false);
    cloud.clearSave(); local.clearLocal();
    assert.equal(cloud.load('missing'), 'missing');
    assert.equal(local.loadLocal('missing'), 'missing');
    assert.deepEqual(saveStatus({ id }), { save: 'blocked', local: 'blocked' });
  }
  assert.equal(disk.get('gs_saves'), beforeInvalid);
  _resetSaves();
  const invalidIndex = JSON.stringify({ ...JSON.parse(beforeInvalid), constructor: { t: 3, d: 'bad id' } });
  disk.set('gs_saves', invalidIndex);
  assert.deepEqual(game.load(), { n: 3 }, 'an existing malformed key must not hide the other games');
  assert.equal(saveStatus().save, 'blocked');
  assert.throws(() => progress.serialize(), /Unreadable save/);
  assert.equal(disk.get('gs_saves'), invalidIndex);
  disk.set('gs_saves', beforeInvalid);
  assert.equal((await retrySaves()).save, 'durable');

  // A failed upgrade must leave the old save recoverable even after an automatic save or clear.
  for (const phone of [false, true]) {
    const make = phone ? localSavesFor : savesFor;
    const save = phone ? 'saveLocal' : 'save', load = phone ? 'loadLocal' : 'load', clear = phone ? 'clearLocal' : 'clearSave';
    const migrate = phone ? 'migrateLocal' : 'migrate', max = phone ? LOCAL_MAX : SAVE_MAX;
    const id = 'guard', old = make(id);
    assert(old[save]({ turn: 42 }));
    for (const fn of [null, () => undefined, () => 'x'.repeat(max), d => { d.self = d; return d; }, async () => ({})]) {
      const broken = make({ id, save: { version: 2, [migrate]: fn } });
      assert.equal(broken[load]('fallback'), 'fallback');
      assert.equal(broken[save]({ turn: 1 }), false);
      broken[clear]();
      assert.deepEqual(old[load](), { turn: 42 });
    }
    const updated = make({ id, save: { version: 2, [migrate]: d => ({ n: d.turn }) } });
    assert.deepEqual(updated[load](), { n: 42 });
    old[clear]();
    assert.equal(old[save](1), false);
    assert.deepEqual(updated[load](), { n: 42 });
    updated[clear]();
    assert.equal(old[save](1), false);
    assert.equal(updated[load]('gone'), 'gone');
    if (!phone) {
      const tomb = index()[id];
      assert.ok(tomb.cleared === true && tomb.v === 2 && tomb.r === 3 && tomb.w);
      assert.equal(strFromU8(inflateSync(Buffer.from(tomb.z, 'base64'))), 'null');
      progress.merge({ saves: { [id]: { t: tomb.t + 10, d: 'old' } } });
      assert.equal(updated[load]('gone'), 'gone');
      // A legacy tab can commit its snapshot after the newer tab's setItem.
      // It can lose a row or replace a tombstone with a lower schema.
      for (const stale of [undefined, { t: tomb.t + 20, d: 'old' }]) {
        disk.set('gs_saves', JSON.stringify({ ...index(), [id]: stale }));
        assert.equal(old[save](4), false);
        old[clear]();
        assert.equal(updated[load]('gone'), 'gone');
        assert.equal(saveStatus(id).save, 'pending');
        await retrySaves();
        assert.deepEqual(index()[id], tomb);
        assert.equal(saveStatus(id).save, 'durable');
      }
    }
    const edge = make('unicode');
    const fits = 'é'.repeat((max - 2) / 2);
    assert(edge[save](fits));
    assert.equal(edge[save](fits + 'a'), false);
    assert.equal(edge[save]('界'.repeat(Math.ceil(max / 3))), false);
    assert.equal(edge[load](), fits);
  }
  _resetSaves();
  const legacy = '界'.repeat(4000);
  progress.merge({ saves: { legacy: { t: 1, d: legacy } } });
  assert.equal(savesFor('legacy').load(), legacy);
  const valid = row => progress.valid({ ...progress.state, saves: { test: row } });
  assert(valid({ t: 1, d: legacy }));
  assert(!valid({ t: 1, r: 1, w: 'writer', d: legacy }));
  for (const key of ['t', 'r']) {
    const row = { t: 1, d: 42, [key]: Number.MAX_SAFE_INTEGER - 1 };
    progress.merge({ saves: { [key]: row } });
    const slot = savesFor(key);
    assert.equal(slot.save(100), false);
    slot.clearSave();
    assert.equal(saveStatus(key).save, 'blocked');
    assert.equal(slot.load(), 42);
    assert(valid(index()[key]));
  }
  for (const row of [{}, { t: 1 }, { t: 1, d: 'oops', v: -1 }, { t: 1, z: '!!!' }, { t: 1, gone: true, d: 2 }, { t: 1, d: {}, future: true }]) assert(!valid(row));

  // Merges are commutative for conflicts, and receiving a duplicate makes no further changes.
  const pair = (a, b, value) => {
    const merge = rows => {
      _resetSaves();
      for (const row of rows) progress.merge({ saves: { tie: row } });
      assert.equal(savesFor('tie').load('gone'), value);
      return index().tie;
    };
    assert.deepEqual(merge([a, b, a]), merge([b, a, b]));
  };
  pair({ t: 10, d: 1 }, { t: 10, d: 2 }, 2);
  pair({ t: 10, d: 1 }, { t: 10, gone: true }, 'gone');
  pair({ t: 10, r: 2, w: 'z', d: 1 }, { t: 10, r: 3, w: 'a', d: 2 }, 2);
  pair({ t: 10, r: 2, w: 'z', d: 1 }, { t: 10, r: 2, w: 'a', d: 2 }, 1);
  // Older readers cannot attach a schema to a deletion. The updated
  // games explicitly save a completed v2 position on those readers.
  for (const id of ['tower-four', 'carrom']) {
    _resetSaves();
    const board = savesFor({ id, save: { version: 2 } });
    assert.equal(board.clearSave.versioned, true);
    const merge = row => progress.merge({ saves: { [id]: row } });
    const move = { t: 10, v: 2, d: { turn: 1 } }, completed = { t: 11, v: 2, d: { complete: true } };
    merge(move); merge({ t: 30, gone: true }); merge({ t: 40, v: 1, gone: true });
    assert.deepEqual(board.load(), move.d, 'ambiguous and v1 clears cannot delete an explicit v2 move');
    merge(completed); merge(move);
    assert.deepEqual(board.load(), completed.d);
    merge({ t: 1, v: 3, d: 'future' }); merge(completed);
    board.clearSave();
    assert.equal(board.save(completed.d), false);
    assert.equal(index()[id].d, 'future');
  }

  // A previous shell publishes the whole index when *another* game saves.
  // It preserves packed rows, but reduces a plain tombstone to { t, gone }.
  // A fresh process has no memory of the clear to compensate for lost fields.
  for (const id of ['tower-four', 'carrom']) {
    _resetSaves();
    const board = savesFor({ id, save: { version: 2 } });
    assert.equal(board.save({ turn: 2 }), true);
    const old = index()[id];
    board.clearSave();
    const tomb = index()[id];
    const republished = tomb.gone ? { t: tomb.t, gone: true } : tomb;
    _resetSaves();
    disk.set('gs_saves', JSON.stringify({ [id]: republished, other: { t: 1, d: true } }));
    const merge = row => progress.merge({ saves: { [id]: row } });
    merge(old);
    assert.equal(board.load('new game'), 'new game', 'an older v2 move cannot undo a completion');
    assert.equal(savesFor(id).save('v1'), false);
    assert.deepEqual(index()[id], tomb);
    assert.ok(valid(tomb));
    for (const change of [{ cleared: false }, { v: 1 }, { gone: true }, { z: '!!!!' },
      { from: 1 }, { d: null }, { z: undefined }, { z: Buffer.from(deflateSync(strToU8('1'))).toString('base64') }]) {
      assert.equal(valid({ ...tomb, ...change }), false, 'reject an ambiguous deletion');
    }
    assert.equal(board.save(null), true);
    assert.equal(board.load('new game'), null, 'intentionally saved null is still a live value');
    merge(tomb);
    assert.equal(board.load('new game'), null, 'a later move still wins');
  }

  // Only the schema of the most recent player edit gives a position
  // precedence. Persist the origin through restart and chained upgrades.
  {
    const { order } = await import('../../src/save-record.js');
    const ranked = [
      { t: 1, v: 1, text: '1' }, { t: 1, v: 2, from: 1, text: '1' }, { t: 1, v: 3, from: 1, text: '1' },
      { t: 1, v: 1, gone: true }, { t: 2, v: 1, text: '2' }, { t: 3, v: 1, gone: true },
      { t: 1, v: 2, text: '2' }, { t: 2, v: 3, from: 2, text: '2' }, { t: 3, v: 2, gone: true },
      { t: 1, v: 3, text: '3' },
    ];
    ranked.forEach((a, i) => ranked.forEach((b, j) => assert.equal(Math.sign(order(a, b)), Math.sign(i - j))));
    _resetSaves();
    const merge = (row, mark) => progress.merge({ saves: { position: row } }, mark);
    const open = version => savesFor({ id: 'position', save: { version, migrate: d => d } });
    const upgraded = open(2), third = open(3);
    merge({ t: 10, d: 'v1 start' });
    assert.equal(upgraded.load(), 'v1 start');
    assert.equal(third.load(), 'v1 start');
    const migrated = index().position, saved = disk.get('gs_saves');
    assert.equal(typeof migrated.z, 'string', 'old apps preserve metadata only when republishing a packed position');
    assert.equal(migrated.from, 1);
    assert.equal(migrated.v, 3);
    assert.equal(valid(migrated), true);
    for (const from of [0, -1, 3, 1.5, '1']) assert.equal(valid({ ...migrated, from }), false);
    assert.equal(valid({ ...migrated, gone: true, d: undefined }), false);
    assert.equal(valid({ ...migrated, r: undefined, w: undefined }), false);
    _resetSaves(); disk.set('gs_saves', saved);
    const mark = progress.mark();
    assert.equal(third.load(), 'v1 start');
    merge({ t: 500, d: 'later v1 move' }, mark);
    assert.equal(third.load(), 'later v1 move');
    assert.equal(index().position.from, 1);
    merge({ t: 600, gone: true });
    assert.equal(third.load('gone'), 'gone', 'a newer v1 completion beats a read-only upgrade of v1');
    merge({ v: 2, t: 1, d: 'v2 player edit' });
    merge(migrated);
    assert.equal(third.load(), 'v2 player edit');
    assert.equal(index().position.from, 2);
    assert.ok(third.save('v3 player edit'));
    assert.equal(index().position.from, undefined);
    merge({ v: 2, t: Date.now() + 1e6, gone: true });
    assert.equal(third.load(), 'v3 player edit');
  }

  // Opening a stale board can upgrade it before cloud sign-in finishes. That
  // read must not outrank a later move or reset made on the other phone.
  const later = { t: 500, v: 2, r: 9, w: 'other' };
  for (const incoming of [{ ...later, d: 8 }, { ...later, gone: true }, { t: 10, v: 2, gone: true }]) {
    for (const loadFirst of [false, true]) {
      _resetSaves();
      disk.set('gs_saves', JSON.stringify({ board: { t: 10, d: 2 } }));
      const board = savesFor({ id: 'board', save: { version: 2, migrate: v => v } });
      const mark = progress.mark();
      if (loadFirst) {
        assert.equal(board.load(), 2);
        assert.equal(index().board.t, 10);
        assert.equal(index().board.r, 1);
      }
      progress.merge({ updated: 500, saves: { board: incoming } }, mark);
      assert.equal(board.load(), incoming.gone ? null : 8);
      if (incoming.gone) {
        const { cleared, z, ...stamp } = index().board;
        assert.equal(cleared, true);
        assert.equal(strFromU8(inflateSync(Buffer.from(z, 'base64'))), 'null');
        assert.deepEqual({ ...stamp, gone: cleared }, incoming);
      } else assert.deepEqual(index().board, incoming);
    }
  }
  const beforeRead = progress.mark();
  const remote = { updated: 1, saves: { turn: { t: Date.now() + 86400000, r: 100, w: 'other', d: 99 } } };
  game.save(10);
  progress.merge(remote, beforeRead);
  const rebased = index().turn;
  assert.equal(rebased.d, 10);
  assert(rebased.t > remote.saves.turn.t && rebased.r > 100);
  progress.merge(remote, beforeRead);
  assert.deepEqual(index().turn, rebased);

  // Keep the complete original index on a partial read. Retry after the bad row is repaired.
  const good = disk.get('gs_saves');
  const partial = JSON.stringify({ ...index(), bad: { t: 1, z: 'bad' } });
  disk.set('gs_saves', partial);
  assert.equal(game.load(), 10);
  assert.equal(savesFor('bad').save({}), false);
  game.save(11);
  assert.equal(saveStatus().save, 'blocked');
  assert.throws(() => progress.serialize(), /Unreadable save/);
  assert.equal(disk.get('gs_saves'), partial);
  disk.set('gs_saves', good);
  assert.equal((await retrySaves()).save, 'durable');
  assert.equal(index().turn.d, 11);
  unableToRead = true;
  assert.equal(savesFor('unseen').save(1), false);
  assert.throws(() => progress.serialize(), /Unreadable save/);
  unableToRead = false;
  assert.equal((await retrySaves()).save, 'durable');
  assert.equal(JSON.parse(progress.serialize()).saves.turn.d, 11);
  console.log('saves: quota, partial reads, retries, both version guards, UTF-8 limits, legacy slots, conflicts and in-flight edits ok');
}

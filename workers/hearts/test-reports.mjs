// node test.mjs runs these with local D1. Use in-memory SQLite for a
// forced rollback and a controlled UTC clock, without touching local D1.
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync, readdirSync } from 'node:fs';
import { cleanBatch, saveBatch } from './src/stats.js';
import { cleanPerf, savePerf, maintain } from './src/perf.js';
import { pruneReceipts } from './src/receipts.js';

const id = () => crypto.randomUUID().replaceAll('-', '');
const sample = game => ({
  device: 'example-device-not-for-storage', batch: id(),
  info: { platform: 'linux', model: 'Example', form: 'wide', app: 'v1' },
  games: { [game]: { r: 1, f: 3, ms: 130, w: 27, sl: 1, h: 1, x: 100, hk: 130, hw: 10, hh: 30, v: 'aa11bb' } },
  errors: [{ kind: 'crash', game, msg: 'Example failure', n: 1 }],
});

async function rollback() {
  const db = new DatabaseSync(':memory:');
  for (const f of readdirSync('migrations').sort()) db.exec(readFileSync('migrations/' + f, 'utf8'));
  const d1 = {
    prepare(q) {
      const s = db.prepare(q);
      let args = [];
      return {
        bind(...values) { args = values; return this; },
        run: () => s.run(...args), first: () => s.get(...args),
      };
    },
    batch(list) {
      db.exec('BEGIN');
      try { for (const s of list) s.run(); db.exec('COMMIT'); }
      catch (error) { db.exec('ROLLBACK'); throw error; }
    },
  };
  const body = sample('stack'), day = 86_400_000, t = 22000 * day - 1000;
  const send = when => savePerf(d1, cleanPerf(body, null, when), when, body);
  const n = table => db.prepare('SELECT COUNT(*) n FROM ' + table).get().n;
  db.exec("CREATE TRIGGER fail BEFORE INSERT ON crash_builds BEGIN SELECT RAISE(ABORT, 'fixture rollback'); END");
  await assert.rejects(send(t), /fixture rollback/);
  for (const table of ['perf', 'perf_builds', 'crashes', 'crash_builds', 'report_receipts']) assert.equal(n(table), 0, table);
  db.exec('DROP TRIGGER fail');
  await send(t);
  assert.equal(await send(t + 5000), 'duplicate', 'the response was lost just before midnight');
  await maintain(d1, t + 6000);
  for (const table of ['perf', 'perf_builds']) {
    assert.equal(n(table), 1);
    assert.deepEqual(Object.values(db.prepare('SELECT frames, worst_ms, hot_ms FROM ' + table).get()), [3, 100, 30]);
  }
  for (const table of ['crashes', 'crash_builds']) assert.equal(db.prepare('SELECT SUM(n) total FROM ' + table).get().total, 1);
  const more = { games: { stack: { v: 1, p: 1, s: 20 } }, batch: body.batch };
  await saveBatch(d1, cleanBatch(more.games), t + day, more);
  assert.equal(n('report_receipts'), 2, 'one key on independent endpoints');
  const kept = JSON.stringify(db.prepare('SELECT * FROM report_receipts').all());
  for (const personal of ['stack', 'Example', body.device, body.errors[0].msg]) assert.ok(!kept.includes(personal));
  await pruneReceipts(d1, t + 2 * day - 1000);
  assert.equal(n('report_receipts'), 2);
  await pruneReceipts(d1, t + 2 * day);
  assert.equal(n('report_receipts'), 1);
  await pruneReceipts(d1, t + 3 * day);
  assert.equal(n('report_receipts'), 0);
  db.close();
}

export async function testReports(url, post, run, ip) {
  await rollback();
  const game = 'receipt-' + run, perf = sample(game);
  perf.device = 'test-retry-' + run;
  perf.info.model = 'Deck-' + run;
  const stats = { batch: perf.batch, device: perf.device, games: { [game]: { v: 1, p: 1, k: 0, s: 20 } } };
  for (const [path, body] of [['/stats', stats], ['/perf', perf]]) {
    const submit = entry => post(url, path, entry, { 'CF-Connecting-IP': ip + '.7' });
    for (const bad of ['', 'hello', null, [], 'f'.repeat(33)]) assert.equal((await submit({ ...body, batch: bad })).status, 400);
    // The same upload reached two handlers before either response arrived.
    const results = await Promise.all([submit(body), submit(body)]);
    const replies = await Promise.all(results.map(r => r.json()));
    assert.ok(results.every(r => r.ok) && replies.every(r => r.ok));
    assert.equal(replies.filter(r => r.duplicate).length, 1);
    const conflict = { ...body, games: { [game]: { ...body.games[game], p: 2, r: 2 } } };
    assert.equal((await submit(conflict)).status, 409, 'a key cannot be reused with different counts');
    assert.equal((await submit({ ...body, batch: id() })).status, 200, 'another identical batch counts');
    for (let i = 0; i < 2; i++) assert.equal((await submit({ ...body, batch: undefined })).status, 200, 'old client');
  }
  const plays = (await (await fetch(url + '/stats')).json()).games[game];
  assert.deepEqual(plays, { v: 4, p: 4, k: 0, s: 80, wv: 4, wp: 4 });
  const totals = await (await fetch(url + '/perf')).json();
  const row = totals.games.find(x => x.game === game);
  assert.deepEqual([row.platform, row.rounds, row.frames, row.ms, row.worst], ['linux', 4, 12, 520, 100]);
  assert.equal(totals.errors.find(x => x.game === game).n, 4);
  const html = await (await fetch(url + '/perf/report')).text();
  assert.ok(html.includes(perf.info.model + ' <small>linux</small></td><td>computer'));
}

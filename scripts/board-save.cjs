// node scripts/board-save.cjs  (Chromium, --webkit for WebKit, --built reuses npm run build:bundled)
// Use real browser input. A browser restart drops the in-memory save cache. The next
// visit must recover both the committed move and who gets to play from local storage.
const assert = require('node:assert/strict');
const { mkdtempSync, rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { engine, devices, isWebKit } = require('./lib/check-browser.cjs');
const { dev, preview } = require('./lib/serve.cjs');

// Actual v1 layouts. Early Carrom stored its positions rounded to hundredths.
const legacy = {
  'tower-four': { c: '12' + '0'.repeat(62) },
  carrom: { m: [[0, 0], [49, 28], [99, 0], [0, 57], [49, 86], [-49, 28], [-49, 86],
    [-49, -28], [-99, 0], [0, -57], [-49, -86], [49, -28], [49, -86]], q: -1 },
};

async function test() {
  const root = mkdtempSync(join(tmpdir(), 'gs-board-'));
  const errors = [];
  let host, browser, page, touch, id;
  const trace = phase => { if (process.env.TRACE) console.log(id, phase); };
  async function visit(game, restart = false) {
    id = game;
    trace(restart ? 'restarting browser' : 'loading');
    if (restart) { await browser?.close(); browser = null; }
    if (!browser) {
      browser = await engine.launchPersistentContext(join(root, 'profile'), {
        ...devices['iPhone 13'], deviceScaleFactor: 1, headless: true,
        ...(isWebKit ? {} : { channel: process.env.CHANNEL || undefined, args: ['--enable-unsafe-swiftshader'] }),
      });
      page = browser.pages()[0] ?? await browser.newPage();
      page.setDefaultTimeout(90000);
      page.on('pageerror', e => errors.push(e.message));
      if (!restart) await page.addInitScript(legacy => {
        if (localStorage.getItem('gs_saves') !== null) return;
        const rows = Object.entries(legacy).map(([id, d]) => [id, { v: 1, t: 1, d }]);
        localStorage.setItem('gs_saves', JSON.stringify(Object.fromEntries(rows)));
      }, legacy);
      if (!isWebKit) touch = await browser.newCDPSession(page);
    }
    const url = host.url + '?only=' + id;
    if (page.url() === url) await page.reload();
    else await page.goto(url);
    await page.waitForFunction(() => window.__gs);
    await page.addStyleTag({ content: '.lil-gui { display:none !important }' });
    await page.evaluate(id => __gs.only(id, true), id);
    await page.waitForFunction(id => {
      const s = __gs.active;
      return s?.def.id === id && !s.dropped && !s.loading && s.game?.inspect;
    }, id);
    // As in sweep.cjs, ask the software renderer to shade fewer pixels. Keep
    // the full device viewport, camera, touch projection and actual game clock.
    if (!isWebKit && !process.env.CHANNEL) await page.evaluate(() => {
      if (window.__hd) Object.assign(__hd, { scale: .45, upscale: false });
    });
    trace('ready');
  }
  async function play() {
    trace('starting round');
    await page.evaluate(() => __gs.start());
    await page.waitForFunction(() => __gs.active.input.live());
    trace('playing');
  }
  const read = () => page.evaluate(() => {
    const { api, def, game } = __gs.active;
    const data = api.load(null);
    return { data, state: game.inspect(), row: JSON.parse(localStorage.getItem('gs_saves'))?.[def.id] };
  });
  async function migrated() {
    const data = legacy[id];
    const upgraded = await read();
    trace('read migration');
    assert.deepEqual(upgraded.data, { ...data, t: 0 });
    assert.equal(upgraded.state.turn, 0);
    if (id === 'tower-four') assert.equal(upgraded.state.cells.join(''), data.c);
    else assert.deepEqual(upgraded.state.discs, data.m.map(p => p && p.map(n => Math.fround(n / 100) * 100)));
    assert.equal(upgraded.row.v, 2);
    assert.equal(upgraded.row.from, 1);
    assert.equal(upgraded.row.r, 1);
    assert.equal(upgraded.row.t, 1, 'a schema upgrade preserves the time of the move');
    if (id === 'tower-four') {
      await visit(id, true);
      assert.deepEqual(await read(), upgraded, 'a browser restart preserves the original edit schema');
      const c = '21' + '0'.repeat(62);
      await page.evaluate(c => {
        const { progress, active } = __gs, mark = progress.mark();
        active.api.load();   // the player opens the board while the cloud read is pending
        progress.merge({ saves: { [active.def.id]: { t: 20, d: { c } } } }, mark);
        active.game.reset();
      }, c);
      const latest = await read();
      assert.deepEqual(latest.data, { c, t: 0 });
      assert.equal(latest.state.cells.join(''), c);
      assert.equal(latest.row.from, 1);
      assert.equal(latest.row.t, 20);
      return latest;
    }
    return upgraded;
  }
  async function protectTurn(saved) {
    assert.equal(saved.row.from, undefined, 'a committed move ends automatic migration');
    await page.evaluate(() => {
      // An already open legacy tab still has v1 in memory. It commits
      // after a v2 move and the current tab comes back into view.
      const index = JSON.parse(localStorage.getItem('gs_saves')), id = __gs.active.def.id;
      index[id] = { v: 1, t: index[id].t + 1, d: { reset: true } };
      localStorage.setItem('gs_saves', JSON.stringify(index));
      document.dispatchEvent(new Event('visibilitychange'));
    });
    assert.deepEqual(await read(), saved, 'stale v1 tab cannot replace a v2 turn');
  }
  // Use Table's normal projection once to locate the physical touch targets. Projection
  // changes with the safe area and camera. Leave all picking and game callbacks untouched.
  const project = points => page.evaluate(async points => {
    const { default: gs } = await __gs.gs();
    const proto = gs.tabletop.Table.prototype, draw = proto.draw;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { proto.draw = draw; reject(Error('Table did not draw')); }, 15000);
      proto.draw = function (...args) {
        clearTimeout(timer);
        proto.draw = draw;
        draw.apply(this, args);
        const { canvas, w, h } = __gs.active, r = canvas.getBoundingClientRect();
        resolve(points.map(([x, y, z]) => {
          const [u, v] = this.toScreen({ x, y, z });
          return { x: r.left + r.width * u / w, y: r.top + r.height * v / h };
        }));
      };
    });
  }, points);
  const send = (type, point) => touch.send('Input.dispatchTouchEvent', { type, touchPoints: point ? [point] : [] });
  async function gesture(start, end, cancel) {
    trace(cancel ? 'cancelling touch' : 'committing touch');
    // WebKit has tap support but no CDP touch sequences. Use a real mouse drag for
    // a pull and inject only its interruption, leaving the late release intact.
    const pulled = () => page.waitForFunction(() => Math.abs(__gs.active.game.actions.read('flick').y) > .06);
    if (!isWebKit) {
      await send('touchStart', start);
      if (end) { await send('touchMove', end); await pulled(); }
      await send(cancel ? 'touchCancel' : 'touchEnd');
    } else if (!end && !cancel) {
      await page.touchscreen.tap(start.x, start.y);
    } else {
      await page.mouse.move(start.x, start.y);
      await page.mouse.down();
      await page.waitForFunction(() => __gs.active.input.pointers.size === 1);
      if (end) { await page.mouse.move(end.x, end.y); await pulled(); }
      if (cancel) await page.evaluate(() => {
        const { input, canvas } = __gs.active;
        const [pointerId] = input.pointers;
        canvas.dispatchEvent(new PointerEvent('pointercancel', { bubbles: true, pointerType: 'mouse', pointerId }));
      });
      await page.mouse.up();
    }
    await page.waitForFunction(() => !__gs.active.input.pointers.size);
  }
  const ready = () => page.waitForFunction(() => __gs.active.game.inspect().ready);
  async function restored(snapshot, restart = false) {
    await visit(id, restart);
    const { data, row, state } = await read();
    assert.deepEqual(row, snapshot.row, 'the turn reached local storage without a second write');
    assert.deepEqual(data, snapshot.data);
    assert.equal(state.turn, data.t);
    if (id === 'tower-four') assert.equal(state.cells.join(''), data.c);
    else {
      assert.equal(state.queen, data.q);
      assert.deepEqual(state.discs, data.m);
    }
    trace('restored side ' + state.turn);
    return state;
  }
  async function rejectInvalid(data) {
    assert.equal(await page.evaluate(v => {
      if (!__gs.active.api.save(v)) return false;
      __gs.active.game.reset();
      return true;
    }, data), true);
    const result = await read();
    assert.equal(result.state.turn, 0);
    assert.equal(result.state.ready, true);
    if (id === 'tower-four') assert.ok(result.state.cells.every(cell => cell === 0));
    else assert.notDeepEqual(result.state.discs, data.m);
    assert.deepEqual(result.data, data, 'reading an invalid position must not write a new one');
  }
  async function legacyCompletion() {
    await page.evaluate(() => {
      const { progress, active } = __gs, id = active.def.id;
      const t = JSON.parse(localStorage.gs_saves)[id].t + 1;
      progress.merge({ saves: { [id]: { t, v: 2, d: { complete: true } } } });
      active.game.reset();
    });
    const { state, data } = await read();
    assert.deepEqual(data, { complete: true });
    assert.ok(state.ready && (id === 'tower-four' ? state.cells.every(c => !c) : state.discs.every(Boolean)),
      'a later completion from an old app starts a new board');
  }
  async function winTower() {
    await page.evaluate(() => {
      const s = __gs.active, set = Storage.prototype.setItem;
      if (!s.api.save({ c: '2220000000001110' + '0'.repeat(48), t: 0 })) throw Error('Missing winning position');
      s.game.reset();
      Storage.prototype.setItem = function (key, value) {
        set.call(this, key, value);
        if (key === 'gs_saves' && JSON.parse(value)['tower-four'].cleared) window.atClear = [s.score, !!s.won];
      };
    });
    await play();
    const [last] = await project([[1.98, .4, 1.98]]);
    await gesture(last);
    assert.deepEqual(await page.evaluate(() => window.atClear), [4, true], 'the win is credited before clearing the last turn');
    const { row, data } = await read();
    assert.equal(row.cleared, true);
    assert.equal(data, null);
  }
  try {
    host = process.argv.includes('--built') ? await preview(process.env.OUT ? { build: { outDir: process.env.OUT } } : {})
      : await dev({ cacheDir: join(root, 'cache'), mode: 'bundled', server: { hmr: false, watch: null } });
    await visit('tower-four');
    const tower = await migrated();
    await play();
    const [peg] = await project([[1.98, .4, 1.98]]);
    await gesture(peg, null, true);
    assert.deepEqual(await read(), tower, 'cancelled peg tap made no move');
    await page.evaluate(() => {
      const set = Storage.prototype.setItem;
      Storage.prototype.setItem = function (key, value) {
        if (key === 'gs_saves') throw new DOMException('full', 'QuotaExceededError');
        return set.call(this, key, value);
      };
      window.restoreDisk = () => { Storage.prototype.setItem = set; document.dispatchEvent(new Event('visibilitychange')); };
    });
    await gesture(peg);
    const pending = await read();
    assert.equal(pending.data.t, 1);
    assert.equal(pending.data.c[15], '1');
    assert.deepEqual(pending.row, tower.row, 'quota failure leaves last durable turn intact');
    await page.evaluate(() => restoreDisk());
    const first = await read();
    assert.equal(first.row.r, tower.row.r + 1);
    assert.deepEqual(first.data, pending.data);
    assert.equal((await restored(first, true)).ready, false);
    await protectTurn(await read());
    await play();
    await gesture(peg); // Quill has the turn
    await ready();
    const reply = await read();
    assert.equal(reply.row.r, first.row.r + 1);
    assert.equal(reply.data.t, 0);
    assert.equal(reply.data.c.replaceAll('0', '').length, 4);
    assert.equal(reply.data.c[15], '1');
    assert.equal((await restored(reply)).ready, true);
    await legacyCompletion();
    await rejectInvalid({ ...reply.data, t: 1 }); // equal counts cannot be Quill's turn
    await winTower();
    console.log('PASS Tower Four migration, cancellation, quota retry, one move, one reply and restored sides');

    await visit('carrom');
    const carrom = await migrated();
    await play();
    const [striker, pull] = await project([[0, .1, 2.95], [0, 0, 3.65]]);
    await gesture(striker, pull, true);
    assert.deepEqual(await read(), carrom, 'cancelled pull made no move');
    await gesture(striker, pull);
    const flick = await read();
    assert.equal(flick.row.r, carrom.row.r + 1);
    assert.ok(flick.data.shot.power > .06 && flick.data.shot.az < 0);
    assert.equal(flick.data.t, 0);
    assert.equal((await restored(flick, true)).ready, false);
    await protectTurn(await read());
    await play();
    await page.waitForFunction(() => __gs.active.game.inspect().turn === 1);
    const settled = await read();
    assert.equal(settled.row.r, flick.row.r + 1);
    assert.equal(settled.data.shot, undefined);
    assert.equal(settled.data.t, 1);
    assert.notDeepEqual(settled.data.m, flick.data.m, 'the striker displaced discs');
    assert.equal((await restored(settled)).ready, false);
    await page.evaluate(() => {
      window.turns = [];
      const set = Storage.prototype.setItem;
      Storage.prototype.setItem = function (key, value) {
        set.call(this, key, value);
        if (key === 'gs_saves') queueMicrotask(() => turns.push(__gs.active.api.load()));
      };
    });
    await play();
    // Nuri can score again or win outright. Never wait for another player
    // turn after a legal win. A final shot then saves a tombstone.
    await page.waitForFunction(() => __gs.active.game.inspect().ready || __gs.active.state === 'over');
    let nuri = await read();
    const turns = await page.evaluate(() => turns);
    assert.equal(turns.length, nuri.row.r - settled.row.r);
    assert.ok(turns.length >= 2 && turns.length % 2 === 0, 'two writes per flick, including extra shots');
    assert.deepEqual(turns.at(-1), nuri.data);
    const colours = [2, 0, 1, 1, 0, 0, 1, 1, 0, 0, 1, 1, 0];   // queen, then pairs from the two rings
    for (let i = 0; i < turns.length; i += 2) {
      const launch = turns[i], result = turns[i + 1], final = i + 2 === turns.length;
      assert.ok(launch.t === 1 && launch.shot);
      if (final && nuri.row.cleared) {
        assert.equal(result, null, 'the last Nuri shot cleared the saved game');
        continue;
      }
      assert.equal(result.shot, undefined);
      assert.equal(result.t, final ? 0 : 1);
      if (result.t) assert.ok(result.m.some((p, j) => !p && launch.m[j] && colours[j] !== 0), 'Nuri earned another turn with a dark disc or the queen');
    }
    if (nuri.row.cleared) {
      assert.equal(await page.evaluate(() => __gs.active.state), 'over');
      const { discs, queen } = nuri.state;
      const points = [0, 1].map(side => colours.filter((kind, i) => kind === side && !discs[i]).length + (queen === side ? 3 : 0));
      assert.ok(Math.max(...points) >= 5, 'only a decided game may clear the board');
      await visit(id, true);
      const fresh = await read();
      assert.deepEqual(fresh.row, nuri.row);
      assert.equal(fresh.data, null);
      assert.equal(fresh.state.ready, true);
      // Still exercise recovery of the player turn after a saved Nuri shot.
      // A flick from the far baseline into the nearby pocket fouls the striker.
      const m = fresh.state.discs;
      m[0] = [-250, 0];   // leave the queen off-centre so a silent reset cannot pass for a restore
      const restart = { t: 1, m, q: -1, shot: { sx: 2.5, ax: .8, az: -.6, power: .12 } };
      assert.equal(await page.evaluate(v => __gs.active.api.save(v), restart), true);
      const interrupted = await read();
      assert.deepEqual(interrupted.data, restart);
      assert.equal((await restored(interrupted)).ready, false);
      await play(); await ready();
      nuri = await read();
      assert.equal(nuri.row.r, interrupted.row.r + 1);
    }
    assert.equal(nuri.data.t, 0);
    assert.equal(nuri.data.shot, undefined);
    assert.equal((await restored(nuri)).ready, true);
    await legacyCompletion();
    await rejectInvalid({ ...nuri.data, t: 2 });
    await rejectInvalid({ ...nuri.data, shot: { ...flick.data.shot, power: 100 } });
    console.log('PASS Carrom migration, cancellation, interrupted flick, displaced discs, Nuri and restored sides');
    assert.deepEqual(errors, []);
  } catch (e) {
    if (page && !page.isClosed()) console.error(id, await page.evaluate(() => {
      const s = window.__gs?.active;
      return { game: s?.def.id, state: s?.state, loading: s?.what, failed: s?.failed, turn: s?.game?.inspect?.()?.turn,
        rolling: s?.game?.inspect?.()?.rolling, ready: s?.game?.inspect?.()?.ready, paused: s?.paused, pointers: s?.input?.pointers.size };
    }).catch(() => 'Page unavailable'), errors);
    throw e;
  } finally {
    await browser?.close();
    if (host?.server.close) await host.server.close(); else host?.server.httpServer.close();
    rmSync(root, { recursive: true, force: true });
  }
}
test().catch(e => { console.error(e); process.exitCode = 1; });

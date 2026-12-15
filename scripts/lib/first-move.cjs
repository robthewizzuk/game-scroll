// The same touch sequence in the bundled benchmark and a signed local stream.
const assert = require('node:assert/strict');

async function firstMove(page, id) {
  const session = await page.context().newCDPSession(page);
  const read = () => page.evaluate(() => __gs.active.game.inspect());
  const touch = async (type, x, y) => {
    const touchPoints = type === 'touchEnd' ? [] : [await page.evaluate(([x, y]) => {
      const s = __gs.active, r = s.canvas.getBoundingClientRect();
      return { x: r.x + x * r.width, y: r.y + y * r.height, id: 3 };
    }, [x, y])];
    await session.send('Input.dispatchTouchEvent', { type, touchPoints });
  };
  const tap = async (x, y) => { await touch('touchStart', x, y); await touch('touchEnd'); };
  const pan = async () => {
    const from = (await read()).yaw;
    await touch('touchStart', .69, .43);
    await touch('touchMove', .8, .42); await touch('touchMove', .86, .43);
    await touch('touchEnd');
    const turn = Math.abs((await read()).yaw - from);
    assert(turn > .02, `${id} view didn't turn`);
    return +turn.toFixed(3);
  };
  try {
    const before = await read();
    if (id === 'long-shadow') {
      if (before.state === 'brief') {
        const [w, h] = await page.evaluate(() => __gs.size), r = before.enter;
        assert(r, 'briefing has a start control');
        await tap((r.x + r.w / 2) / w, (r.y + r.h / 2) / h);
      }
      await page.waitForFunction(() => __gs.active.game.inspect().state !== 'brief');
      if ((await read()).state === 'intro') await tap(.5, .5);
      await page.waitForFunction(() => __gs.active.game.inspect().state === 'play');
      return { state: 'play', turn: await pan() };
    }
    if (id === 'solis-bay') {
      assert.equal(before.marina, 'deferred', 'the distant marina should not be on the opening path');
      assert(before.ready && before.model && before.district, 'starting character and district are visible');
      assert(Math.abs(before.ground - before.y) < .6, 'the starting ground is in place');
    }
    await touch('touchStart', .14, .89);
    await touch('touchMove', .16, .68); await touch('touchMove', .16, .61);
    await page.waitForFunction(({ x, z }) => {
      const p = __gs.active.game.inspect();
      return Math.hypot(p.x - x, p.z - z) > .35;
    }, before, { timeout: 6000 });
    await touch('touchEnd');
    const after = await read(), moved = +Math.hypot(after.x - before.x, after.z - before.z).toFixed(2);
    if (id === 'parcel-dash') {
      assert(!after.waiting && after.time < before.time && after.route > 0, 'a route and a running delivery clock');
      return { moved, time: +after.time.toFixed(2), route: after.route };
    }
    return { moved, turn: await pan(), district: after.district };
  } finally { await session.detach(); }
}

async function play(page, id, { immediate, exercise, journey, regions } = {}) {
  await page.evaluate(id => __gs.only(id, true, true), id);
  await page.waitForFunction(id => __gs.active?.def.id === id, id);
  if (regions && id === 'solis-bay') await observeHarbour(page);
  if (!immediate) await page.waitForTimeout(550);
  const button = page.locator('#feed .slide .overlay button.play:visible');
  const point = await button.evaluate(el => {
    window.sample = {};
    el.addEventListener('click', () => {
      const start = performance.now(), s = __gs.active;
      const elapsed = () => Math.round(performance.now() - start);
      function poll() {
        if (s.failed) return;
        if (s.state !== 'playing') return requestAnimationFrame(poll);
        sample.ready = elapsed();
        sample.backend = __gs.gl3d().backend;
        const { down, draw } = s.game;
        s.game.down = function(...args) {
          sample.touch ??= elapsed();
          return down.apply(this, args);
        };
        s.game.draw = function(...args) {
          const result = draw.apply(this, args);
          if (sample.touch != null) sample.draw ??= elapsed();
          return result;
        };
      }
      requestAnimationFrame(poll);
    }, { once: true, capture: true });
    // The button pulses continuously. Tap its centre as a player would.
    const rect = el.getBoundingClientRect();
    return [rect.x + rect.width / 2, rect.y + rect.height / 2];
  });
  await page.touchscreen.tap(...point);
  if (exercise) await page.evaluate(() => {
    const s = __gs.active;
    if (s.starting) {
      // Even a tap rejected by the game reaches the feed's capture listener.
      // End it so the feed can resume idle jobs and release departed cards.
      const touch = { pointerId: 9, pointerType: 'touch' };
      try {
        s.canvas.dispatchEvent(new PointerEvent('pointerdown', touch));
        if (s.input.pointers.has(9) || s.attempt.input) throw Error('loading tap accepted');
      } finally {
        s.canvas.dispatchEvent(new PointerEvent('pointercancel', touch));
      }
      if (s.input.pointers.has(9) || s.attempt.input) throw Error('loading cancellation accepted');
    }
  });
  try {
    await page.waitForFunction(() => sample.ready || __gs.active.failed);
  } catch (e) {
    // Inspect only on failure. Polling shader or worker queues while
    // measuring would add work to the very frames being compared.
    const reason = await page.evaluate(() => {
      const s = window.__gs?.active, st = s?.starting;
      if (!s) return { card: false };
      return {
        id: s.def.id, phase: st?.phase, state: s.state, loading: s.loading, what: st?.what || s.what,
        held: st?.t, frames: st?.frames, skipped: st?.skipped, calm: st?.steady?.calm,
        surfaces: st?.surfaces, waits: __gs.waits?.(), hidden: document.hidden,
        queue: window.__nowait?.queue?.(), jobs: __gs.jobs, timing: s.attempt?.timing,
      };
    }).catch(() => null);
    throw Error('No playable frame ' + JSON.stringify(reason), { cause: e });
  }
  if (await page.evaluate(() => !!__gs.active.failed)) throw Error('Game failed to start');
  const [x, y] = id === 'long-shadow' ? [278, 506] : [73, 483];
  await page.touchscreen.tap(x, y);
  await page.waitForFunction(() => sample.draw, null, { timeout: 3500 });
  const data = await page.evaluate(() => ({ ...sample, parts: __gs.active.startLog?.parts,
    trace: __gs.active.attempt?.timing, gate: __gs.active.attempt?.gate }));
  if (exercise) {
    const t = data.trace;
    assert(t.afterInput >= t.input && t.input >= t.ready && t.ready > t.play, 'Play to input to draw was traced');
    if (data.gate) {
      assert(!data.gate.timedOut && data.gate.required === 0 && data.gate.pending === 0,
        'opening work incomplete ' + JSON.stringify(data.gate));
      assert(t.settled >= t.covered && t.ready >= t.settled, 'opening drawn before the gate opened');
    }
    data.action = await firstMove(page, id);
    if (journey) Object.assign(data.action, await require('./first-journey.cjs')(page, id));
  }
  if (regions && id === 'solis-bay') data.region = await approachHarbour(page);
  return data;
}

// Cross a real card boundary with the old slide still in the feed. Check both
// leaving immediately and leaving while the preview has work in progress.
async function leaveOpening(page) {
  for (const wait of [0, 260]) {
    await page.evaluate(() => __gs.only('solis-bay', true, true));
    await page.waitForFunction(() => __gs.active?.def.id === 'solis-bay');
    const ok = await page.evaluate(async wait => {
      const s = __gs.active, owner = s.opening;
      if (!owner?.alive || !s.asleep) return false;
      if (wait) await new Promise(r => setTimeout(r, wait));
      __gs.shared('ant-trail');
      for (let i = 0; i < 120 && __gs.active === s; i++) await new Promise(requestAnimationFrame);
      return !owner.alive && !s.opening && !s.dropped && s.asleep && __gs.active?.def.id === 'ant-trail';
    }, wait);
    assert(ok, 'leaving the opening must retire its work even when the slide is kept');
  }
}

async function observeHarbour(page) {
  await page.evaluate(async () => {
    const { Regions } = (await __gs.gs()).default.regions;
    const part = Regions.prototype.part;
    Regions.prototype.part = function (name, ...args) {
      if (name === 'marina') window.testMarina = this;
      return part.call(this, name, ...args);
    };
    window.unwatch = () => { Regions.prototype.part = part; };
  });
}

async function approachHarbour(page) {
  return await page.evaluate(async () => {
    window.unwatch();
    const r = window.testMarina;
    const yards = () => r.view.scene.children.filter(o => o.name === 'yardProps');
    if (!r || r.has('marina') || yards().length) throw Error('marina was not deferred');
    r.want('marina');
    r.update(1 / 60);
    if (r.ready) throw Error('marina built synchronously');
    r.want(); // approach, then turn away while a worker may still be painting
    if (yards().length || r.parts.get('marina').piece) throw Error('abandoned harbour attached');
    r.want('marina');
    for (let i = 0; i < 450 && !r.ready; i++) {
      await new Promise(requestAnimationFrame);
      r.update(1 / 60);
      const piece = r.parts.get('marina').piece;
      if (piece.failed) throw piece.failed;
    }
    if (!r.ready || !r.has('marina')) throw Error('marina not ready after approach');
    const piece = r.parts.get('marina').piece;
    if (yards().length !== 1 || !yards()[0].getObjectByName('yardGround') ||
        !piece.bodies.length || !piece.bodies.every(b => r.world.bodies.includes(b))) {
      throw Error('deferred props or colliders missing or attached twice');
    }
    const report = { count: yards()[0].children.length, bodies: piece.bodies.length };
    __gs.only('ant-trail', true, true);
    await new Promise(requestAnimationFrame);
    if (piece.scope.alive || yards().length || r.has('marina')) throw Error('marina kept after disposal');
    delete window.testMarina;
    return report;
  });
}

module.exports = { play, leaveOpening };

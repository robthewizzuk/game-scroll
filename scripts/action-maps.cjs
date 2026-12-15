// Run after a bundled build. Add --webkit for WebKit. Exercise the real canvas listeners, including a late pointer-up
// after interruption. No private state in the games or changes to their save schema are needed.
const assert = require('node:assert/strict');
const { launch, devices, isWebKit } = require('./lib/check-browser.cjs');
const { preview } = require('./lib/serve.cjs');

async function dragChecks(page) {
  // Chromium can hold a real browser touch across a remap. WebKit supports
  // trusted taps only, so use a mouse for its sustained drag.
  const cdp = isWebKit ? null : await page.context().newCDPSession(page);
  const point = fraction => page.evaluate(fraction => {
    const r = __gs.active.canvas.getBoundingClientRect();
    return { x: r.left + r.width * fraction, y: r.top + r.height * .62 };
  }, fraction);
  const send = (type, p) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: p ? [p] : [] });
  const move = async fraction => {
    const p = await point(fraction);
    if (cdp) await send('touchMove', p);
    else await page.mouse.move(p.x, p.y);
  };
  const start = async () => {
    const p = await point(.75);
    if (cdp) await send('touchStart', p);
    else { await page.mouse.move(p.x, p.y); await page.mouse.down(); }
    assert.ok(await page.evaluate(() => __gs.active.game.actions.held('look')), 'a new drag can start');
  };
  const end = () => cdp ? send('touchEnd') : page.mouse.up();
  await page.evaluate(() => {
    window.trustedTouches = 0;
    __gs.active.canvas.addEventListener('pointerdown', e => {
      if (e.isTrusted && e.pointerType === 'touch') trustedTouches++;
    });
  });
  const tap = await point(.75);
  await page.touchscreen.tap(tap.x, tap.y);
  assert.ok(await page.evaluate(() => trustedTouches > 0), 'trusted touch reached the game canvas');
  await page.keyboard.down('Shift');
  await page.keyboard.down('KeyW');
  assert.ok(await page.evaluate(() => __gs.active.game.actions.held('walk')));
  await page.keyboard.up('Shift');
  await page.keyboard.up('KeyW');
  assert.deepEqual(await page.evaluate(() => [__gs.active.game.actions.held('walk'), __gs.active.input.keys.size]),
    [false, 0], 'releasing Shift before W still ends the walk');
  if (cdp) {
    const thumbs = async (type, left, right) => cdp.send('Input.dispatchTouchEvent', {
      type, touchPoints: [{ id: 1, ...await point(left) }, { id: 2, ...await point(right) }],
    });
    await thumbs('touchStart', .22, .75);
    await thumbs('touchMove', .65, .35);
    await page.waitForFunction(() => trustedTouches >= 3 && __gs.active.game.actions.read('walk').x > 0);
    const pair = () => page.evaluate(() => {
      const { input, game: { actions } } = __gs.active;
      return [input.pointers.size, actions.held('walk'), actions.held('look'),
        actions.read('walk').x > 0, actions.read('look').x < 0];
    });
    assert.deepEqual(await pair(), [2, true, true, true, true], 'trusted touches keep their roles across the centre');
    await send('touchCancel');
    assert.deepEqual(await pair(), [0, false, false, false, false], 'a browser touch interruption clears both thumbs');
  }
  await start();
  await move(.6);
  const before = await page.evaluate(() => {
    const g = __gs.active.game;
    if (!(g.actions.read('look').x < 0)) throw Error('look drag did not reach the game');
    g.actions.bind('turn', { keys: { left: 'ArrowLeft', right: 'ArrowRight' }, pad: 'rightStick' });
    return g.inspect().yaw;
  });
  await move(.8); await end();
  const state = () => page.evaluate(() => {
    const { input, game } = __gs.active;
    return [game.inspect().yaw, game.actions.held('look'), game.actions.released('look'), input.pointers.size];
  });
  assert.deepEqual(await state(), [before, false, false, 0], 'old drag cannot steer or release after a rebind');
  await start();
  await page.keyboard.down('w');
  const portrait = page.viewportSize();
  await page.setViewportSize({ width: portrait.height, height: portrait.width });
  await page.waitForFunction(() => __gs.active.w > __gs.active.h);
  await page.keyboard.down('w'); // OS repeat across a change of layout
  assert.deepEqual(await page.evaluate(() => {
    const { game, input } = __gs.active;
    return [game.actions.held('look'), game.actions.held('walk'), input.pointers.size, input.keys.size];
  }), [false, false, 0, 0], 'rotation ends the drag and ignores key repeat');
  await page.keyboard.up('w');
  await end();
  assert.deepEqual(await state(), [before, false, false, 0], 'rotation cannot release a previous action');
  await page.setViewportSize(portrait);
  await page.waitForFunction(() => __gs.active.h > __gs.active.w);
}

(async () => {
  const { server, url } = await preview();
  let browser;
  try {
    browser = await launch(['--use-gl=swiftshader', '--enable-unsafe-swiftshader']);
    const page = await (await browser.newContext({ ...devices['iPhone 13'], deviceScaleFactor: 1 })).newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(url + '?only=carrom');
    await page.waitForFunction(() => window.__gs, null, { timeout: 60000 });
    const start = async id => {
      await page.evaluate(id => __gs.only(id, true), id);
      await page.waitForFunction(id => __gs.active?.def.id === id && !__gs.active.loading, id, { timeout: 120000 });
      await page.evaluate(() => __gs.start());
      await page.waitForFunction(() => __gs.active.input.live() && __gs.active.game.actions, null, { timeout: 60000 });
    };
    await start('carrom');
    await page.evaluate(() => {
      window.touch = (type, id, x, y) => {
        const { canvas, w, h } = __gs.active, box = canvas.getBoundingClientRect();
        canvas.dispatchEvent(new PointerEvent(type, { pointerType: 'touch', pointerId: id, bubbles: true, cancelable: true,
          clientX: box.left + box.width * x / w, clientY: box.top + box.height * y / h }));
      };
      // Locate the striker in game coordinates. A fold or safe-area change can move it.
      window.pull = () => {
        const { game, w, h } = __gs.active;
        for (let y = h * .53; y < h * .95; y += 6) {
          touch('pointerdown', 7, w / 2, y);
          if (game.actions.held('flick')) { touch('pointermove', 7, w / 2, y + 100); return y; }
          touch('pointercancel', 7, w / 2, y);
        }
        throw Error('Could not pick up the striker');
      };
    });
    for (const type of ['pointercancel', 'lostpointercapture', 'blur']) {
      const state = await page.evaluate(type => {
        pull();
        const { game, w, h, input } = __gs.active;
        const charged = Math.abs(game.actions.read('flick').y) > .06;
        if (type === 'blur') window.dispatchEvent(new Event('blur'));
        else touch(type, 7, w / 2, h);
        touch('pointerup', 7, w / 2, h);
        game.update(1 / 60);
        return [charged, game.actions.context, game.actions.held('flick'), game.actions.released('flick'), input.pointers.size];
      }, type);
      assert.deepEqual(state, [true, 'game', false, false, 0], type);
    }
    await page.keyboard.down('Space');
    await page.waitForFunction(() => __gs.active.game.actions.held('flick'));
    // The OS may repeat a key that was already held when focus left the game.
    await page.evaluate(() => { window.dispatchEvent(new Event('blur')); });
    await page.keyboard.down('Space');
    await page.keyboard.up('Space');
    assert.deepEqual(await page.evaluate(() => {
      const { game, input } = __gs.active;
      game.update(1 / 60);
      return [game.actions.context, game.actions.held('flick'), game.actions.released('flick'), input.keys.size];
    }), ['game', false, false, 0], 'a repeated key and its release cannot commit a cancelled charge');
    await page.keyboard.down('Space');
    await page.waitForFunction(() => __gs.active.game.actions.held('flick'));
    await page.keyboard.press('Escape');
    assert.equal(await page.evaluate(() => __gs.active.game.actions.context), 'pause');
    await page.keyboard.up('Space'); await page.keyboard.press('Escape');
    await page.waitForFunction(() => __gs.active.input.live());
    // A and B have keyboard aliases in the host. A controller user should
    // see the actual button that cancels the charge. Losing the controller
    // must not release the striker when that alias goes up.
    await page.evaluate(async () => {
      window.waitInputFrames = n => new Promise(resolve => {
        const step = () => --n > 0 ? requestAnimationFrame(step) : resolve();
        requestAnimationFrame(step);
      });
      window.testPad = { connected: true, id: 'Test pad', index: 0, mapping: 'standard',
        axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })) };
      Object.defineProperty(navigator, 'getGamepads', { configurable: true, value: () => testPad.connected ? [testPad] : [] });
      window.dispatchEvent(new Event('gamepadconnected'));
      const { default: gs } = await __gs.gs();
      const table = gs.tabletop.Table.prototype, show = table.status;
      window.statusLine = '';
      table.status = function (...args) { statusLine = args[3]; return show.apply(this, args); };
      window.restoreStatus = () => { table.status = show; };
      await waitInputFrames(3);
      testPad.buttons[0] = { pressed: true, value: 1 };
    });
    await page.waitForFunction(() => statusLine.includes('B cancels') && __gs.active.game.actions.held('flick'));
    await page.evaluate(() => { testPad.buttons[1] = { pressed: true, value: 1 }; });
    await page.waitForFunction(() => !__gs.active.game.actions.held('flick'));
    await page.evaluate(async () => {
      testPad.buttons[0] = testPad.buttons[1] = { pressed: false, value: 0 };
      await waitInputFrames(3);
      testPad.buttons[0] = { pressed: true, value: 1 };
    });
    await page.waitForFunction(() => __gs.active.game.actions.read('flick').seconds > 0);
    await page.evaluate(async () => { testPad.connected = false; await waitInputFrames(3); });
    assert.deepEqual(await page.evaluate(() => {
      const { game } = __gs.active;
      return [game.inspect().ready, game.actions.held('flick'), game.actions.released('flick')];
    }), [true, false, false], 'disconnect cancels a charge even with the keyboard alias');
    assert.deepEqual(await page.evaluate(() => {
      const { game, w } = __gs.active, y = pull();
      game.actions.bind('flick', { keys: ['i', 'Enter'], pad: 'a' });
      touch('pointerup', 7, w / 2, y + 100);
      touch('pointerdown', 8, w / 2, y);
      const fresh = game.actions.held('flick');
      touch('pointercancel', 8, w / 2, y);
      return [fresh, game.inspect().ready];
    }), [true, true], 'rebinding a held striker drops its preview and leaves it playable');
    await page.keyboard.down('i');
    await page.waitForFunction(() => statusLine.includes('X cancels') && __gs.active.game.actions.read('flick').seconds > 0);
    await page.evaluate(() => restoreStatus());
    await page.evaluate(() => __gs.active.game.actions.bind('flick', { keys: ['i', ' '], pad: 'a' }));
    await page.keyboard.down('i');
    assert.ok(!(await page.evaluate(() => __gs.active.game.actions.held('flick'))), 'repeat after remap stays blocked');
    await page.keyboard.up('i');
    const fresh = await page.evaluate(() => {
      const { game, w, h } = __gs.active;
      game.update(1 / 60);
      if (game.actions.context !== 'game' || game.actions.held('flick')) return false;
      pull();
      touch('pointerup', 7, w / 2, h);
      game.update(1 / 60);
      return game.actions.context === 'menu';
    });
    assert.equal(fresh, true, 'the interrupted turn stays playable and a fresh release commits');
    console.log('PASS Carrom interruptions, controller hints, charge cancellation and disconnect, held remapping, pause and release');

    await start('bunker-breakout');
    await dragChecks(page);
    const thumbs = await page.evaluate(() => {
      const { game, w, h, input } = __gs.active;
      touch('pointerdown', 1, w * .22, h * .65);
      touch('pointerdown', 2, w * .75, h * .65);
      touch('pointermove', 1, w * .65, h * .4);
      touch('pointermove', 2, w * .35, h * .55);
      game.update(1 / 60);
      const before = game.actions.snapshot().actions;
      touch('lostpointercapture', 2, w * .35, h * .55);
      const one = [game.actions.held('walk'), game.actions.held('look'), input.pointers.size];
      window.dispatchEvent(new Event('blur'));
      const after = [game.actions.held('walk'), game.actions.held('look'), input.pointers.size];
      return [before.walk.held && before.walk.x > 0, before.look.held && before.look.x < 0, one, after];
    });
    assert.deepEqual(thumbs, [true, true, [true, false, 1], [false, false, 0]]);
    await page.click('#settings');
    await page.check('.settings .set-left');
    await page.click('.settings .qa-x');
    const mirrored = await page.evaluate(() => {
      const { game, w, h } = __gs.active;
      touch('pointerdown', 3, w * .75, h * .6);
      touch('pointerdown', 4, w * .2, h * .6);
      touch('pointercancel', 4, w * .2, h * .6);
      const state = [game.actions.held('walk'), game.actions.held('look')];
      touch('pointerup', 3, w * .75, h * .6);
      return state;
    });
    assert.deepEqual(mirrored, [true, false]);
    // Send a standard gamepad through the host poller. Strafe right while
    // turning left, then hold both sticks through blur and pause.
    const before = await page.evaluate(async () => {
      testPad.buttons[0] = { pressed: false, value: 0 };
      testPad.connected = true;
      window.dispatchEvent(new Event('gamepadconnected'));
      await waitInputFrames(3);
      testPad.axes = [0, -1, .8, 0];
      return __gs.active.game.inspect();
    });
    await page.waitForFunction(start => {
      const { game } = __gs.active, p = game.inspect();
      return game.actions.held('walk') && game.actions.read('turn').x > .3 &&
        Math.hypot(p.x - start.x, p.z - start.z) > .02 && Math.abs(p.yaw - start.yaw) > .02;
    }, before);
    const pressStart = () => page.evaluate(async () => {
      testPad.buttons[9] = { pressed: true, value: 1 };
      await waitInputFrames(2);
      testPad.buttons[9] = { pressed: false, value: 0 };
      await waitInputFrames(3);
    });
    const padState = () => page.evaluate(() => {
      const { game, input } = __gs.active;
      return [game.actions.context, game.actions.held('walk'), game.actions.held('turn'), input.keys.size];
    });
    const diagonal = await page.evaluate(() => {
      testPad.axes = [.9, -.7, -.8, 0];
      return __gs.active.game.inspect();
    });
    await page.waitForFunction(start => {
      const { game } = __gs.active, p = game.inspect();
      const strafe = Math.cos(start.yaw) * (p.x - start.x) - Math.sin(start.yaw) * (p.z - start.z);
      return game.actions.read('walk').x > .8 && game.actions.read('turn').x < -.7 &&
        strafe > .01 && p.yaw > start.yaw;
    }, diagonal);
    assert.deepEqual(await padState(), ['game', true, true, 0], 'direct sticks do not also hold arrows');
    await page.evaluate(async () => { dispatchEvent(new Event('blur')); await waitInputFrames(3); });
    assert.deepEqual(await padState(), ['game', false, false, 0], 'held sticks stay neutral after blur');
    await page.evaluate(async () => {
      testPad.axes.fill(0); await waitInputFrames(3);
      testPad.axes = [.9, -.7, -.8, 0]; await waitInputFrames(3);
    });
    assert.deepEqual(await padState(), ['game', true, true, 0], 'both sticks work again after neutral');
    await pressStart();
    assert.deepEqual(await padState(), ['pause', false, false, 0], 'pause cancels the pad and synthesized keys');
    await pressStart();
    assert.deepEqual(await padState(), ['game', false, false, 0], 'held sticks cannot move a resumed game');
    await page.evaluate(async () => { testPad.axes.fill(0); await waitInputFrames(3); testPad.axes[2] = -.65; });
    await page.waitForFunction(() => __gs.active.game.actions.read('turn').x < -.2);
    await page.evaluate(async () => { testPad.connected = false; await waitInputFrames(3); });
    assert.deepEqual(await padState(), ['game', false, false, 0], 'disconnect leaves no active input');
    await page.evaluate(() => {
      const { w, h, game, input } = __gs.active;
      touch('pointerdown', 6, w * .75, h * .65);
      if (!game.actions.held('walk')) throw Error('walk not held on exit');
      window.previousInput = { actions: game.actions, input };
      __gs.only('ant-trail', true);
    });
    await page.waitForFunction(() => __gs.active?.def.id === 'ant-trail' && !__gs.active.loading);
    assert.deepEqual(await page.evaluate(() => {
      const { actions, input } = previousInput;
      input.up(0, 0, 6);
      return [actions.held('walk'), actions.released('walk'), input.pointers.size, __gs.active.input.pointers.size];
    }), [false, false, 0, 0], 'the next card has no inherited hold and the old one cannot receive a late release');
    assert.deepEqual(errors, []);
    console.log('PASS Bunker Breakout trusted touch, drag remap, rotation, two thumbs, handedness, blur, controller movement, pause, disconnect and card switch');
  } finally {
    await browser?.close();
    await server.close();
  }
})().catch(e => { console.error(e); process.exitCode = 1; });

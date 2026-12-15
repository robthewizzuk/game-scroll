// After a bundled build. Test Chromium’s accessibility tree or --webkit roles, canvas taps and
// focus lifetime. HUD_SHOTS=/path/to/existing/dir also captures the pilot controls.
// --lifetime alternates between labelled and plain canvases for 50 card changes.
const assert = require('node:assert/strict');
const { join } = require('node:path');
const { launch, devices, isWebKit } = require('./lib/check-browser.cjs');
const { preview } = require('./lib/serve.cjs');

(async () => {
  const { server, url } = await preview();
  let browser;
  const errors = [];
  try {
    browser = await launch(['--use-gl=swiftshader', '--enable-unsafe-swiftshader']);
    for (const locale of ['en-GB', 'es-ES', 'ar-EG']) {
      const ctx = await browser.newContext({ ...devices['iPhone 13'], locale, deviceScaleFactor: 1 });
      const page = await ctx.newPage();
      page.setDefaultTimeout(60000);
      page.on('pageerror', error => errors.push(error.message));
      // Safari on macOS can require Option+Tab for buttons. Probe two plain controls
      // before visiting the app, so its own focus order is still tested end to end.
      let advance = 'Tab';
      if (isWebKit) {
        await page.setContent('<button>First</button><button id="next">Next</button>');
        await page.focus('button');
        await page.keyboard.press('Tab');
        if (!await page.locator('#next:focus').count()) advance = 'Alt+Tab';
      }
      const session = isWebKit ? null : await ctx.newCDPSession(page);
      const hasRole = async (role, name) => {
        if (!session) return await page.locator('.game-hud').getByRole(role, { name }).count() > 0;
        const { nodes } = await session.send('Accessibility.getFullAXTree');
        return nodes.some(n => !n.ignored && n.role.value === role && (!name || name.test(n.name.value)));
      };
      const shot = async name => {
        if (process.env.HUD_SHOTS) await page.screenshot({ path: join(process.env.HUD_SHOTS, name + '-' + locale + '.png') });
      };
      const start = async (id, hud = true, viaButton = false) => {
        await page.evaluate(id => __gs.only(id, true), id);
        await page.waitForFunction(id => __gs.active?.def.id === id && !__gs.active.loading, id, { timeout: 120000 });
        if (viaButton) await keyboard(page.locator('.overlay .play').first(), 'Space');
        else await page.evaluate(() => __gs.start());
        await page.waitForFunction(() => __gs.active.input.live(), null, { timeout: 120000 });
        if (hud) await page.waitForSelector('.game-hud button');
        assert.equal(await page.locator('.game-hud').count(), hud ? 1 : 0);
      };
      const keyboard = async (el, key) => {
        await el.focus();
        await page.keyboard.press(key);
      };
      const tap = async el => {
        const { x, y, width, height } = await el.boundingBox();
        await page.touchscreen.tap(x + width / 2, y + height / 2);
      };
      const button = name => page.locator('.game-hud').getByRole('button', { name });
      const layout = async () => assert.equal(await page.evaluate(() => {
        const root = document.querySelector('.game-hud'), game = __gs.active, box = game.canvas.getBoundingClientRect();
        if (game.def.retro && (game.canvas.width < game.w || game.canvas.height < game.h)) return false;
        const badge = __gs.active.scoreEl.getBoundingClientRect(), stage = __gs.active.el.querySelector('.stage').getBoundingClientRect();
        if (box.left < stage.left - 1 || box.right > stage.right + 1 || box.top < stage.top - 1 || box.bottom > stage.bottom + 1) return false;
        if (!root) return !!game.off;
        const boxes = [...root.querySelectorAll('button')].map(el => el.getBoundingClientRect());
        return boxes.every((b, i) => {
          for (let j = 0; j < i; ++j) {
            const a = boxes[j];
            if (Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 &&
              Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1) return false;
          }
          return b.width > 0 && b.height > 0 && b.left >= box.left - 1 && b.right <= box.right + 1 &&
            b.top >= box.top - 1 && b.bottom <= box.bottom + 1 && b.top >= badge.bottom - 1;
        });
      }), true, 'controls fit on screen below the score');
      await page.goto(url);
      await page.waitForFunction(() => window.__gs);
      const english = locale === 'en-GB';
      await start('word-ladder', true, english);
      if (english) {
        // Activating a dialog control cannot play, pause, type in or move the puzzle behind it.
        await page.keyboard.down('ArrowRight');
        await page.waitForSelector('.game-hud button[aria-pressed=true]');
        await keyboard(page.locator('#settings'), 'Space');
        await page.waitForSelector('.settings .set-captions');
        assert.equal(await page.evaluate(() => __gs.active.input.keys.size), 0, 'opening settings cancels held input');
        await page.keyboard.up('ArrowRight');
        await keyboard(page.locator('.settings .set-captions'), 'Space');
        assert.equal(await page.isChecked('.set-captions'), true);
        await page.keyboard.press('Space');
        await page.keyboard.press('ArrowRight');
        await page.keyboard.press('Escape');
        await page.waitForSelector('dialog[open]', { state: 'detached' });
        assert.equal(await page.evaluate(() => !__gs.active.paused && document.activeElement.id === 'settings' &&
          document.querySelector('.game-hud button')?.getAttribute('aria-pressed') === 'true'), true);
        await keyboard(page.locator('#mute'), 'Space');
        await keyboard(page.locator('.feel-sound'), 'Space');
        assert.equal(await page.isDisabled('.feel-music'), true);
        assert.equal(await page.locator('.feel-sound:focus').count(), 1);
        await page.keyboard.press('Space');
        assert.equal(await page.isChecked('.feel-sound'), true);
        await page.keyboard.press('Escape');
        await page.waitForSelector('dialog[open]', { state: 'detached' });
        assert.equal(await page.evaluate(() => !__gs.active.paused && __gs.soundtrack.now?.playing), true);
        console.log('PASS Keyboard Play, settings focus, arrows, toggles and the live soundtrack after unmuting');
      }
      await page.click('#settings');
      await page.click('.settings .set-text [data-scale="2"]');
      assert.equal(await page.isChecked('.settings .set-captions'), false);
      await page.check('.settings .set-captions');
      await page.click('.settings .qa-x');
      await page.waitForFunction(() => __gs.active.game.hud.scale === 2);
      const first = { en: /^Letter 1, [A-Z]$/, es: /^Letra 1, [A-Z]$/, ar: /^الحرف [1١], [A-Z]$/ }[locale.slice(0, 2)];
      assert.ok(await hasRole('button', first));
      assert.ok(await hasRole('status'));
      assert.equal(await page.locator('.game-hud').getAttribute('lang'), locale.slice(0, 2));
      assert.equal(await page.locator('.game-hud').getAttribute('dir'), locale.startsWith('ar') ? 'rtl' : 'ltr');
      assert.equal(await page.locator('.game-hud button').count(), 32);
      await layout();
      await keyboard(button(first).first(), 'Space');
      await page.waitForSelector('.game-hud button[aria-pressed=true]');
      assert.equal(await page.evaluate(() => document.activeElement === document.querySelector('.game-hud button')), true);
      await page.keyboard.press(advance);
      assert.equal(await page.evaluate(() => document.activeElement === document.querySelectorAll('.game-hud button')[1]), true);
      await shot('ladder');
      if (locale !== 'en-GB') {
        console.log('PASS Word Ladder local labels, keyboard order and 200% layout', locale);
        await ctx.close(); continue;
      }
      const hint = async () => {
        await keyboard(button(/^Get a hint/), 'Enter');
        await page.waitForFunction(() => /Try [A-Z]{4}/.test(document.querySelector('.game-hud [role=status]').textContent));
        const step = await page.evaluate(() => {
          const hint = document.querySelector('.game-hud [role=status]').textContent.match(/Try ([A-Z]{4})/)[1];
          const chosen = [...document.querySelectorAll('.game-hud button')].findIndex(b => b.getAttribute('aria-pressed') === 'true');
          return hint[chosen];
        });
        return button('Use ' + step);
      };
      await tap(await hint());
      await page.waitForFunction(() => !document.querySelectorAll('.game-hud button')[5].hasAttribute('aria-disabled'));
      await keyboard(button('Undo'), 'Space');
      await page.waitForFunction(() => document.querySelectorAll('.game-hud button')[5].getAttribute('aria-disabled') === 'true');
      await page.evaluate(() => { window.oldButton = document.querySelectorAll('.game-hud button')[3]; });
      await page.keyboard.press('Escape');
      assert.equal(await page.locator('.game-hud').count(), 0, 'paused controls are detached');
      await page.keyboard.press('Escape');
      await page.waitForSelector('.game-hud button');
      const unchanged = await page.evaluate(async () => {
        const root = document.querySelector('.game-hud');
        const before = root.querySelector('button[aria-pressed=true]');
        oldButton.click();
        const changed = [];
        const obs = new MutationObserver(records => changed.push(...records));
        obs.observe(root, { subtree: true, childList: true, characterData: true, attributes: true });
        for (let i = 0; i < 3; i++) await new Promise(requestAnimationFrame);
        obs.disconnect();
        return !changed.length && before === root.querySelector('button[aria-pressed=true]');
      });
      assert.ok(unchanged, 'detached controls cannot act after resume and unchanged frames make no DOM writes');
      const initialWidth = await page.evaluate(() => __gs.active.w);
      const fit = async (width, height) => {
        const previous = await page.evaluate(() => __gs.active.w);
        await page.setViewportSize({ width, height });
        await page.waitForFunction(([w, h, prev]) => {
          const game = __gs.active;
          return game.w !== prev && (game.w > game.h) === (w > h) && innerWidth === w && innerHeight === h;
        }, [width, height, previous]);
        await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
        await layout();
      };
      await fit(568, 320);
      assert.ok(await page.evaluate(() => [...document.querySelectorAll('.game-hud button')].every(b => {
        const r = b.getBoundingClientRect();
        return Math.min(r.width, r.height) >= 24;
      })), 'the active word, actions and keyboard keep usable targets in short landscape');
      for (let i = 0; i < 5 && !await page.evaluate(() => __gs.active.score); ++i) {
        await keyboard(await hint(), 'Enter');
        await page.waitForFunction(() => !/Try [A-Z]{4}/.test(document.querySelector('.game-hud [role=status]').textContent));
      }
      assert.ok(await page.evaluate(() => __gs.active.score > 0), 'the hints solved the ladder');
      await page.waitForFunction(() => document.activeElement === document.querySelector('.game-hud button'));
      await page.keyboard.press('Escape');
      await keyboard(page.locator('.pause-ov .play'), 'Space');
      await page.waitForSelector('.game-hud button');
      await page.keyboard.press('ArrowRight');
      await page.waitForSelector('.game-hud button[aria-pressed=true]');
      await shot('ladder-short');
      await page.setViewportSize({ width: 838, height: 815 });
      await page.waitForFunction(w => __gs.active.w > w * 1.15, initialWidth);
      await page.evaluate(() => new Promise(requestAnimationFrame));
      await layout(); await shot('ladder-wide');
      await page.setViewportSize(devices['iPhone 13'].viewport);
      await page.waitForFunction(w => Math.abs(__gs.active.w - w) < 2, initialWidth);
      console.log('PASS Word Ladder accessible labels, keyboard focus, hint, physical tap, undo, pause, resume and fold');

      await start('mancala');
      await layout();
      const pit = button(/^Your pit 3,/);
      assert.ok(await hasRole('button', /^Your pit 3, 4 stones, opposite 4$/));
      await pit.focus(); await shot('mancala');
      await page.evaluate(() => {
        window.captionSeen = false;
        const root = document.querySelector('.game-hud');
        new MutationObserver(() => {
          if (root.querySelector('.game-caption')?.textContent === 'Stones clink') window.captionSeen = true;
        }).observe(root, { subtree: true, childList: true });
      });
      await page.keyboard.press('Enter');
      await page.waitForFunction(() => __gs.active.score === 1 && document.querySelector('.game-hud [role=status]').textContent.includes('Tap one'));
      assert.equal(await pit.getAttribute('aria-disabled'), 'true');
      assert.equal(await page.evaluate(() => window.captionSeen), true, 'sound description reached the live region');
      await shot('mancala-sound');
      await page.waitForFunction(() => document.querySelector('.game-caption')?.textContent === '');
      assert.equal(await page.locator('.game-caption').textContent(), '');
      assert.match(await page.locator('.game-hud [role=status]:not(.game-caption)').textContent(), /Go again/);
      await fit(320, 568);
      await fit(568, 320);
      await shot('mancala-short');
      await tap(button(/^Your pit 1,/));
      await page.waitForFunction(() => document.querySelector('.game-hud [role=status]').textContent.includes('Sowing'));
      assert.doesNotMatch(await page.locator('.game-hud [role=status]:not(.game-caption)').textContent(), /Go again/);
      await start('colour-word', false);
      assert.equal(await page.locator('.game-hud').count(), 0, 'switching to an unlabelled game clears all controls');
      console.log('PASS Mancala projected pits, turn, score, disabled moves, tap and leaving the card');
      // At this split-screen height the game is taller than the available
      // CSS box. Its backing buffer must still keep every game pixel.
      await page.setViewportSize({ width: 320, height: 180 });
      await start('ant-trail', false);
      await layout();
      assert.ok(await page.evaluate(() => {
        const { canvas, w, h } = __gs.active, box = canvas.getBoundingClientRect();
        return box.height < h && canvas.width >= w && canvas.height >= h;
      }));
      console.log('PASS Pixel backing depth and stage bounds on a short split screen');
      await page.setViewportSize(devices['iPhone 13'].viewport);
      if (process.argv.includes('--lifetime')) {
        for (let i = 0; i < 25; i++) {
          await start('word-ladder');
          await page.evaluate(() => {
            const root = document.querySelector('.game-hud'), controls = [...root.querySelectorAll('button')];
            if (controls.length !== 32) throw Error('Expected 32 controls on the new card');
            controls[0].focus();
            window.previousHud = { root, controls };
          });
          await start('colour-word', false);
          await page.evaluate(() => {
            const { root, controls } = window.previousHud;
            delete window.previousHud;
            if (root.isConnected || controls.some(b => b.isConnected || b.onclick || b.onfocus || b.onblur || b === document.activeElement))
              throw Error('A control or handler outlived its card');
            for (const type of ['keydown', 'keyup']) {
              const event = new KeyboardEvent(type, { key: 'Enter', repeat: true, cancelable: true });
              if (!root.dispatchEvent(event)) throw Error('The previous card kept a keyboard listener');
            }
          });
        }
        console.log('PASS 50 HUD card changes released all 800 controls and keyboard listeners');
      }
      await ctx.close();
    }
    assert.deepEqual(errors, []);
  } finally {
    await browser?.close();
    await server.close();
  }
})().catch(e => { console.error(e); process.exitCode = 1; });

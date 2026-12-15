// Run after a bundled build. Add --webkit for WebKit. This isolated browser has a synthetic GameServices bridge
// and no service credentials. Exercise the same controls a player uses to recover.
const { engine, devices } = require('./lib/check-browser.cjs');
const assert = require('node:assert/strict');
const { preview } = require('./lib/serve.cjs');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');

(async () => {
  const { server, url } = await preview(process.env.OUT ? { build: { outDir: process.env.OUT } } : {});
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-save-restart-')), errors = [];
  let ctx, page;
  async function open(wrongAccount = false, backup = null, serviceAccount = 'firstAccount') {
    ctx = await engine.launchPersistentContext(profile, { ...devices['iPhone 13'], deviceScaleFactor: 1, serviceWorkers: 'block' });
    await ctx.route('**/*', route => {
      const u = new URL(route.request().url());
      return u.origin === new URL(url).origin || ['data:', 'blob:'].includes(u.protocol) ? route.continue() : route.abort();
    });
    page = ctx.pages()[0] || await ctx.newPage();
    page.on('pageerror', e => errors.push(e.message));
    await page.addInitScript(({ wrongAccount, backup, serviceAccount }) => {
      const calls = window.calls = [];
      window.wrongAccount = wrongAccount;
      window.recovered = !!backup;
      window.backup = backup;
      window.owners = [];
      if (!backup && !localStorage.getItem('gs_qa')) {
        localStorage.setItem('gs_qa', JSON.stringify({ legacy: { r: -1, plays: 4, secs: 50 } }));
      }
      window.CapacitorCustomPlatform = { name: 'android' };
      window.Capacitor = {
        PluginHeaders: [{ name: 'GameServices', methods: ['signIn', 'loadGame', 'saveGame'].map(name => ({ name, rtype: 'promise' })) }],
        async nativePromise(plugin, method, options) {
          if (plugin !== 'GameServices') throw Error('Unexpected plugin');
          calls.push(method);
          const account = window.wrongAccount ? 'otherAccount' : serviceAccount;
          if (method === 'signIn') return { signedIn: true, playerName: 'A <Tester>', account };
          if (method === 'loadGame') {
            if (window.delayRead) await new Promise(resolve => { window.finishRead = resolve; });
            if (!window.recovered) throw Error('Synthetic offline');
            if (window.backup) return { account, state: 'loaded', count: 1, revision: 'test-token', all: [window.backup] };
            return { account, state: 'empty', count: 0, revision: 'empty', all: [] };
          }
          if (method === 'saveGame') {
            if (!window.recovered || window.wrongAccount) throw Error('Unexpected write');
            window.owners.push(options.account);
            window.backup = options.data;
            return { account, acknowledged: true, bytes: new TextEncoder().encode(options.data).length, revision: 'test-token' };
          }
          throw Error(method);
        },
      };
      const set = Storage.prototype.setItem;
      Storage.prototype.setItem = function (key, value) {
        if (window.quota && key === 'gs_saves') throw Error('quota');
        return set.call(this, key, value);
      };
    }, { wrongAccount, backup, serviceAccount });
    await page.goto(url);
    await page.waitForFunction(() => window.__gs && window.calls.includes(window.wrongAccount ? 'signIn' : 'loadGame'), null, { timeout: 60000 });
    await page.evaluate(() => __gs.only('stack'));
    await page.waitForFunction(() => __gs.active?.def.id === 'stack' && !__gs.active.loading);
  }
  try {
    await open();
    assert.equal(await page.evaluate(() => {
      const s = __gs.active;
      s.api.score(3);
      const before = s.won;
      for (const score of [NaN, Infinity, -Infinity, '999', null]) s.api.score(score);
      return s.score === 3 && s.scoreEl.textContent === '3' && s.won === before;
    }), true, 'a bad streamed score cannot trigger a win or poison the wallet');
    await page.locator('.slide .walletbtn').first().click();
    const note = (root, text) => page.waitForFunction(([root, text]) =>
      document.querySelector(root + ' [data-save-note]')?.textContent.includes(text), [root, text]);
    const retry = page.locator('#wallet [data-save-retry] button');
    await note('#wallet', 'No upload');
    assert.equal(await page.locator('#wallet [data-player]').textContent(), 'A <Tester>');
    assert.equal(await page.locator('#wallet tester').count(), 0);
    assert.equal(await page.evaluate(() => window.calls.includes('saveGame')), false);
    // Close the original dialog while a read is in flight. The newly opened
    // panel should offer another retry as soon as this attempt fails.
    await page.evaluate(() => { window.delayRead = true; });
    await retry.click();
    await page.waitForFunction(() => !!window.finishRead);
    await page.click('#wallet [data-close]');
    await page.click('#settings');
    const retryLocal = page.locator('.settings [data-save-retry] button');
    assert.equal(await retryLocal.isDisabled(), true);
    await page.evaluate(() => { window.delayRead = false; window.finishRead(); });
    await note('.settings', 'No upload');
    assert.equal(await retryLocal.isEnabled(), true, 'Settings can retry even though the wallet started the read');
    await page.click('.settings .qa-x');
    await page.locator('.slide .walletbtn').first().click();
    await page.evaluate(() => { window.recovered = true; });
    await retry.click();
    await note('#wallet', 'confirmed');
    assert.equal(await retry.isVisible(), false);
    const reject = () => page.evaluate(() => __gs.api(__gs.active).save('界'.repeat(3000)));
    assert.equal(await reject(), false);
    await note('#wallet', 'invalid or too large');
    assert.equal(await retry.isVisible(), false, 'retry cannot recover rejected input');
    await page.click('#wallet [data-close]');
    await page.click('#settings');
    await note('.settings', 'invalid or too large');
    assert.equal(await retryLocal.isVisible(), false);
    await page.evaluate(() => __gs.api(__gs.active).clearSave());
    await page.waitForFunction(() => !document.querySelector('.settings [data-save-note]').textContent.includes('invalid or too large'));
    await page.click('.settings .qa-x');

    await page.evaluate(() => { window.quota = true; __gs.api(__gs.active).save({ level: 2 }); });
    await page.click('#settings');
    await note('.settings', 'haven’t been saved');
    await page.evaluate(() => { window.quota = false; window.wrongAccount = true; });
    await retryLocal.click();
    await note('.settings', 'original');
    assert.equal(await page.evaluate(() => JSON.parse(localStorage.gs_saves).stack.d.level), 2);
    assert.equal(await page.evaluate(() => window.calls.filter(e => e === 'saveGame').length), 1, 'wrong account blocked');
    await page.evaluate(() => { window.wrongAccount = false; });
    await retryLocal.click();
    await note('.settings', 'confirmed');
    assert.equal(await retryLocal.isVisible(), false);
    const backup = await page.evaluate(() => window.backup);
    assert.equal(JSON.parse(backup).saves.stack.d.level, 2);
    assert.deepEqual(JSON.parse(backup).ratings.legacy, { r: -1, t: 0, plays: 4, secs: 50 });

    // Relaunch a new browser process with the same on-disk profile and a different
    // signed-in account. A device-local save must remain readable without syncing.
    await ctx.close();
    await open(true, backup);
    await page.click('#settings');
    await note('.settings', 'original');
    assert.deepEqual(await page.evaluate(() => __gs.api(__gs.active).load(null)), { level: 2 });
    assert.equal(await page.evaluate(() => window.calls.some(m => /^(load|save)Game$/.test(m))), false);
    await page.evaluate(() => { window.wrongAccount = false; });
    await page.click('.settings [data-save-retry] button');
    await note('.settings', 'confirmed');
    await page.evaluate(() => { __gs.api(__gs.active).clearSave(); window.dispatchEvent(new Event('pagehide')); });
    await page.waitForFunction(() => JSON.parse(window.backup).saves.stack.gone === true);
    const reset = await page.evaluate(() => ({ owners: window.owners, backup: window.backup }));
    assert.ok(reset.owners.length > 0 && reset.owners.every(account => account === 'firstAccount'));
    await ctx.close();
    await open(false, reset.backup);
    assert.equal(await page.evaluate(() => __gs.api(__gs.active).load(null)), null, 'reset survives reopening');
    assert.equal(await page.evaluate(() => JSON.parse(localStorage.gs_saves).stack.gone), true);

    // Both tabs are open before either earns anything. The second one is a web
    // card with no native bridge. They share one wallet and one device counter.
    const sibling = await ctx.newPage();
    sibling.on('pageerror', e => errors.push(e.message));
    // Simulate a suspended tab that missed the storage notifications.
    await sibling.addInitScript(() => window.addEventListener('storage', e => {
      if (e.key === null || ['gs_progress', 'gs_device', 'gs_cloud'].includes(e.key)) e.stopImmediatePropagation();
    }));
    await sibling.goto(url + '?only=stack');
    await sibling.waitForFunction(() => window.__gs);
    // The browser propagates writes between renderers asynchronously. Check
    // the shared data directly, leaving the stale in-memory wallet untouched.
    const visible = (target, field, n) => target.waitForFunction(([field, n]) => {
      const key = field === 'wins' ? 'test-turn' : 'test-turn/bonus';
      const devices = Object.values(JSON.parse(localStorage.gs_progress).by);
      return devices.reduce((sum, d) => sum + (d[field][key] || 0), 0) === n;
    }, [field, n], { polling: 25 });
    const initial = await page.evaluate(() => __gs.progress.credits);
    assert.deepEqual(await page.evaluate(() => __gs.progress.win('test-turn')), { first: true, paid: 20 });
    await visible(sibling, 'wins', 1);
    assert.deepEqual(await sibling.evaluate(() => __gs.progress.win('test-turn')), { first: false, paid: 10 });
    const boost = { id: 'bonus', kind: 'boost', price: 5 };
    await visible(page, 'wins', 2);
    assert.equal(await page.evaluate(item => __gs.progress.buy('test-turn', item), boost), true);
    await visible(sibling, 'bought', 1);
    assert.equal(await sibling.evaluate(item => __gs.progress.use('test-turn', item), boost), true);
    await visible(page, 'used', 1);
    assert.equal(await page.evaluate(item => __gs.progress.use('test-turn', item), boost), false);
    // Persistent game brains and the shared player profile also span tabs.
    await sibling.evaluate(() => __gs.only('stack'));
    await sibling.waitForFunction(() => __gs.active?.def.id === 'stack' && !__gs.active.loading);
    const train = (tab, name) => tab.evaluate(name => {
      const brains = __gs.api(__gs.active).brains;
      return brains.save(name, 'notes') && brains.player.write(name, 2, 4);
    }, name);
    assert.ok(await train(page, 'first'));
    await sibling.waitForFunction(() => JSON.parse(localStorage.gs_brains || '{}').stack?.b.first
      && JSON.parse(localStorage.gs_player || '{}').k?.first);
    assert.ok(await train(sibling, 'second'));
    await page.waitForFunction(() => JSON.parse(localStorage.gs_brains).stack.b.second
      && JSON.parse(localStorage.gs_player).k.second);
    assert.deepEqual(await page.evaluate(() => {
      const { brains, player } = JSON.parse(__gs.progress.serialize());
      return [brains.stack.b.first, brains.stack.b.second, player.k.first?.n, player.k.second?.n];
    }), ['notes', 'notes', 4, 4]);
    await sibling.reload();
    await sibling.waitForFunction(() => window.__gs);
    assert.deepEqual(await sibling.evaluate(item => {
      const p = __gs.progress;
      return [p.wins('test-turn'), p.credits, p.owned('test-turn', item)];
    }, boost), [2, initial + 25, 0]);

    // An erase and new account can both happen while this window sleeps.
    // Try every kind of stale edit before any storage listener gets to run.
    await sibling.evaluate(() => __gs.only('stack'));
    await sibling.waitForFunction(() => __gs.active?.def.id === 'stack' && !__gs.active.loading);
    const fresh = {
      gs_device: 'fresh-profile-987654', gs_cloud: { account: 'another' },
      gs_progress: { v: 1, updated: 1, by: {}, trophies: {}, bests: { fresh: 7 } },
      gs_saves: { fresh: { v: 1, t: 1, d: 'earlier' } },
    };
    await page.evaluate(fresh => {
      localStorage.clear();
      for (const [key, record] of Object.entries(fresh)) localStorage.setItem(key, JSON.stringify(record));
    }, fresh);
    await sibling.waitForFunction(() => JSON.parse(localStorage.gs_saves || '{}').fresh?.d === 'earlier');
    assert.deepEqual(await sibling.evaluate(() => {
      const p = __gs.progress, api = __gs.api(__gs.active);
      p.played('fresh'); p.retry();
      let serialized = false;
      try { p.serialize(); serialized = true; } catch {}
      return [p.storage, p.win('fresh').paid, p.score('fresh', 11), api.brains.save('late', 'bad'),
        api.brains.player.write('late', 1, 2), api.save({ turn: 'stale' }), api.saveLocal('late'), serialized];
    }), ['blocked', 0, false, false, false, false, false, false]);
    await sibling.locator('.slide .walletbtn').first().click();
    assert.match(await sibling.locator('#wallet [data-save-note]').textContent(), /Reopen the app/);
    assert.equal(await sibling.locator('#wallet [data-save-retry] button').isVisible(), false);
    assert.deepEqual(await sibling.evaluate(() => Object.fromEntries(
      Object.keys(localStorage).filter(k => /^gs_(device|cloud|saves|progress|brains|player|save_wait_.*)$/.test(k))
        .map(k => [k, JSON.parse(localStorage[k])]))), fresh);
    await sibling.reload();
    await sibling.waitForFunction(() => window.__gs);
    assert.deepEqual(await sibling.evaluate(() => {
      const p = __gs.progress;
      return [p.credits, p.best('fresh'), p.wins('test-turn'), p.win('fresh').paid];
    }), [0, 7, 0, 20]);
    await sibling.close();
    await ctx.close();
    await open(false, JSON.stringify(fresh.gs_progress), fresh.gs_cloud.account);
    await page.waitForFunction(() => window.owners.length);
    assert.deepEqual(await page.evaluate(() => {
      const p = JSON.parse(window.backup), [writer] = Object.keys(p.by);
      return [window.owners[0], Object.keys(p.by), p.by[writer].wins, p.bests, Object.keys(p.saves),
        Object.keys(p.brains), Object.keys(p.player.k)];
    }), ['another', [fresh.gs_device], { fresh: 1 }, { fresh: 7 }, ['fresh'], [], []],
    'the replacement account only receives its own progress');
    assert.deepEqual(errors, []);
    console.log('PASS Wallet and Settings retries, durable recovery, account switch and reset across process restarts');
    console.log('PASS Legacy ratings, shared credits, one-use boosts and brain updates across two tabs');
    console.log('PASS Stale edits blocked and fresh profile uploaded without the previous account’s progress');
  } finally {
    await ctx?.close();
    await server.close();
    fs.rmSync(profile, { recursive: true, force: true });
  }
})().catch(error => { console.error(error); process.exitCode = 1; });

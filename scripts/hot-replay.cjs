// Exercise real Vite updates using a private copy of a game's source.
// The live checkout is never written and its file watcher stays off.
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join, resolve } = require('node:path');
const { chromium } = require('playwright');
const { dev } = require('./lib/serve.cjs');

(async () => {
  const folder = mkdtempSync(join(tmpdir(), 'gs-replay-hot-'));
  const game = resolve('src/games/echo-loop.js'), source = readFileSync(game, 'utf8');
  const dir = join(folder, 'src/games'), file = join(dir, 'echo-loop.js');
  const hash = text => createHash('sha256').update(text).digest('hex');
  let server, browser;
  try {
    mkdirSync(dir, {recursive:true});
    writeFileSync(file,source);
    const vite = await dev({ mode:'bundled', cacheDir:join(folder,'cache'), server:{watch:null},
      optimizeDeps:{entries:['index.html']}, plugins:[{
        name:'echo-loop-fixture', enforce:'pre',
        load(id) { if (id.split('?')[0] === game) return readFileSync(file,'utf8'); },
      }] });
    server = vite.server;
    const hot = server.config.plugins.find(p => p.name === 'hot-games');
    browser = await chromium.launch();
    const p = await browser.newPage({ viewport:{width:1050,height:760} });
    const errors = [];
    p.on('pageerror', e => errors.push(e.message));
    p.on('console', m => { if (m.type() === 'error' && m.text().includes('[hot]')) errors.push(m.text()); });
    p.setDefaultTimeout(30000);
    await p.goto(vite.url+'?only=echo-loop&inspect');
    const ready = text => p.waitForFunction(hash => window.__gs?.active?.def.id === 'echo-loop' &&
      !__gs.active.loading && __gs.gameVersion(__gs.active.def) === hash,hash(text));
    const swap = async text => {
      writeFileSync(file,text);
      for (const mod of server.moduleGraph.getModulesByFile(game) || []) server.moduleGraph.invalidateModule(mod);
      await hot.handleHotUpdate({file,server});
      await ready(text);
    };
    await ready(source);
    const record = p.locator('.gs-inspector [data-op=record]');
    await record.click();
    await p.locator('.gs-inspector output').filter({hasText:'Tap and step'}).waitFor();
    await swap(source+'\nconst testMotion = gs.device.tilt;\n');
    await p.locator('.gs-inspector.recording').waitFor({state:'detached'});
    assert.equal(await record.isDisabled(),true);
    assert.deepEqual(await p.evaluate(() => __gs.active.def.uses),['motion']);
    await swap(source);
    await p.waitForFunction(() => !document.querySelector('.gs-inspector [data-op=record]').disabled);
    await p.locator('.gs-inspector [data-op=close]').click();
    const saved = () => p.evaluate(() => [__gs.progress.credits, __gs.progress.totalWins(),
      localStorage.getItem('gs_progress'),Object.keys(localStorage).filter(k=>k.startsWith('gs_daily_ghost/'))]);
    const before = await saved();
    await p.getByRole('button',{name:'Daily route'}).click();
    await p.waitForFunction(() => __gs.active.daily && __gs.active.input.live());
    await p.evaluate(() => __gs.active.input.down(136,56,1));
    await p.waitForFunction(() => __gs.active.replay.status().seconds > 0);
    const updated = source.replace(/dailyRoute: *\{[^}]+\},/,'');
    assert.notEqual(updated,source);
    await swap(updated);
    assert.deepEqual(await saved(),before);
    assert.deepEqual(await p.evaluate(() => {
      const s = __gs.active;
      return [s.state,s.daily,s.replay,s.input.pointers.size,!!s.def.dailyRoute,s.scoreEl.hidden];
    }),['ready',false,null,0,false,false]);
    assert.equal(await p.getByRole('button',{name:'Daily route'}).count(),0);
    await p.evaluate(() => __gs.start());
    await p.waitForFunction(() => __gs.active.input.live());
    assert.deepEqual(errors,[]);
    console.log('Changing game code cancels old recordings, refreshes sensor checks and ends a stale daily route without rewards.');
  } finally {
    await browser?.close();
    await server?.close();
    rmSync(folder,{force:true,recursive:true});
  }
})().catch(e => { console.error(e); process.exitCode=1; });

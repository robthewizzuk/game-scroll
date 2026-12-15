// npm run build:bundled && node scripts/inspector.cjs   (--dev for the live server)
// Exercises the same controls a maker has, including downloaded cases checked by CLI and MCP.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const { execFileSync, spawnSync } = require('node:child_process');
const { mkdtempSync, rmSync, readFileSync } = require('node:fs');
const { join } = require('node:path');
const { tmpdir } = require('node:os');
const { preview, dev } = require('./lib/serve.cjs');

function mcpReplay(file, hz) {
  const request = {jsonrpc:'2.0', id:1, method:'tools/call', params:{name:'replay_case', arguments:{file,hz}}};
  const {result} = JSON.parse(execFileSync(process.execPath, ['scripts/mcp.mjs'],
    {input:JSON.stringify(request)+'\n',encoding:'utf8',timeout:120000}));
  assert.ok(!result.isError,result.content[0].text);
  return JSON.parse(result.content[0].text);
}

(async () => {
  const live = process.argv.includes('--dev');
  const { server, url } = live ? await dev({ mode:'bundled', server:{ hmr:false } })
    : await preview(process.env.OUT ? { build:{ outDir:process.env.OUT } } : {});
  const folder = mkdtempSync(join(tmpdir(), 'gs-inspector-'));
  let browser;
  try {
    browser = await chromium.launch({ channel:process.env.CHANNEL || undefined, args:['--enable-gpu'] });
    const p = await browser.newPage({ viewport:{ width:1050, height:760 }, hasTouch:true });
    const errors = [], inspector = '.gs-inspector';
    p.on('pageerror', e => { errors.push(e.message); console.error(e); });
    p.setDefaultTimeout(20000);
    const op = name => p.locator(`${inspector} [data-op="${name}"]`).click();
    const wait = (fn, arg) => p.waitForFunction(fn, arg);
    const snap = () => p.evaluate(async () => (await __gs.inspect(true)).snapshot());
    async function at(n) {
      await p.evaluate(async () => { window.currentPanel = await __gs.inspect(true); });
      await wait(n => window.currentPanel.snapshot()?.tick >= n, n);
    }
    async function step(n = 1) {
      const start = (await snap()).tick;
      for (let i=0; i<n; ++i) await p.keyboard.press('.');
      await at(start+n);
      assert.equal((await snap()).tick, start+n);
    }
    async function interruptKey(legacy) {
      await p.locator(inspector+' canvas').focus();
      await p.keyboard.down('ArrowUp');
      await step();
      assert.ok((await snap()).input.keys.ArrowUp);
      await p.evaluate(() => window.dispatchEvent(new Event('blur')));
      await p.keyboard.up('ArrowUp');
      await step();
      assert.deepEqual((await snap()).input.keys, {});
      const events = await p.evaluate(() => currentPanel.tape().inputs);
      const expected = [['key','ArrowUp',true], ...(legacy ? [['key','ArrowUp',false]] : []), ['cancel']];
      assert.deepEqual(events.slice(-expected.length).map(row => row.slice(1)), expected);
    }
    async function tap(x,y) {
      const xy = await p.locator(inspector+' canvas').evaluate((c,[x,y]) => {
        const r = c.getBoundingClientRect(); return [r.x+x*r.width/c.width,r.y+y*r.height/c.height];
      }, [x,y]);
      await p.touchscreen.tap(...xy);
    }
    const status = () => p.locator(inspector+' output').textContent();
    const shot = name => process.env.SHOTS && p.screenshot({ path:join(process.env.SHOTS,name+'.png') });
    // Merge Drop stores W outside make(). Its first draw fills the entire
    // jar canvas, so this observes the live closure without a game test hook.
    const jarWidth = () => p.evaluate(() => {
      const c = document.createElement('canvas').getContext('2d');
      let width;
      c.fillRect = (x, y, w) => { width ??= w; };
      __gs.active.game.draw(c);
      return width;
    });
    async function record(id) {
      await p.goto(url+'?only='+id+'&inspect');
      await wait(id => window.__gs?.active?.def.id===id && !__gs.active.loading, id);
      await p.evaluate(() => __gs.setGpuPick('webgl'));
      if (id === 'merge-drop') {
        await p.evaluate(() => __gs.active.game.resize(712,640));
        assert.equal(await jarWidth(),712);
      }
      await op('record');
      await wait(() => document.querySelector('.gs-inspector output[data-error]') || document.querySelector('.gs-inspector .state')?.textContent.startsWith('paused'));
      assert.match(await status(), /Tap and step/);
      assert.equal((await snap()).tick, 0);
      await shot(id);
    }
    async function verify(id) {
      await op('check');
      await wait(() => !document.querySelector('.gs-inspector [data-op=check]').disabled);
      assert.match(await status(), /Matched all/);
      const download = p.waitForEvent('download');
      await op('export');
      const file = join(folder,id+'.json');
      await (await download).saveAs(file);
      const tape = JSON.parse(readFileSync(file));
      assert.equal(tape.game,id);
      assert.ok(tape.checks.length > 1 && tape.inputs.length >= 2);
      console.log(id, tape.ticks, 'ticks,', tape.inputs.length, 'events,', tape.checks.length, 'checks');
      console.log(execFileSync(process.execPath, ['scripts/replay.mjs','--in',file,'--hz','30,120'],{encoding:'utf8',timeout:120000}).trim().slice(-350));
      return tape;
    }
    try {
      await record('echo-loop');
      await tap(136,56); await op('step'); await at(1); await step(3);
      const before = (await snap()).scene.x;
      const speed = p.getByLabel('Feel.speed', { exact:true });
      await speed.fill('90'); await speed.blur();
      await step(3);
      assert.notEqual((await snap()).scene.x, before);
      const tape = await verify('echo-loop');
      assert.deepEqual(tape.knobChanges, [[4,0,{'Feel.speed':90}]]);
      assert.equal(mcpReplay(join(folder,'echo-loop.json'),60).ok,true);
      await op('compare');
      await wait(() => !!document.querySelector('.gs-inspector output[data-error]'));
      assert.match(await status(), /First difference at tick 0/);
      await shot('edited');
      const failure = p.waitForEvent('download');
      await op('failure');
      const failed = join(folder,'failed.json');
      await (await failure).saveAs(failed);
      const prefix = JSON.parse(readFileSync(failed));
      assert.equal(prefix.ticks,1);
      assert.equal(prefix.knobs['Feel.speed'],90);
      assert.equal(prefix.knobChanges.length,0);
      const result = spawnSync(process.execPath,['scripts/replay.mjs','--in',failed,'--json'],{encoding:'utf8',timeout:120000});
      assert.equal(result.status,1,result.stderr);
      const mismatch = JSON.parse(result.stdout);
      assert.equal(mismatch.ok,false); assert.equal(mismatch.tick,0);
      assert.notEqual(mismatch.actual.simulation.x,mismatch.expected.simulation.x);
      assert.deepEqual(mcpReplay(failed,30),mismatch);
      console.log('CLI and MCP reproduced the same failure at tick 0 with the file alone.');
      await interruptKey(false);
      await op('end');
      assert.equal(await p.evaluate(() => __gs.knobs('echo-loop').find(k=>k.key==='speed').value),52);
      await p.keyboard.press('F4');
      await p.locator(inspector).waitFor({state:'detached'});
      await p.evaluate(() => __gs.start());
      await p.keyboard.press('F4');
      await op('pause');
      await step();
      const liveTick = (await snap()).tick;
      await op('step'); await at(liveTick+1);
      assert.equal((await snap()).tick,liveTick+1);
      await p.keyboard.down('ArrowRight');
      const held = (await snap()).input;
      assert.ok(held.keys.ArrowRight || await p.evaluate(() => !__gs.active.game.key));
      await p.keyboard.up('ArrowRight');
      await op('close');
      await wait(n => __gs.active.makerTicks > n+2,liveTick);
      if (live) {
        await p.keyboard.press('F4'); await op('room');
        await p.locator('dialog.gs-room[open]').waitFor();
        await p.keyboard.press('Escape');
      }
      await p.setViewportSize({width:390,height:760});
      await record('tile-isles');
      await step(); await tap(270,436); await step(5); await tap(183,230); await step(25);
      assert.ok((await snap()).scene.placed.length>=2,'a tile was placed');
      await shot('placed');
      await verify('tile-isles'); await op('end');
      assert.equal(await p.evaluate(() => __gs.active.api.load(null)),null,'isolated game left the real player alone');
      await p.setViewportSize({width:1050,height:760});
      await record('merge-drop');
      assert.equal(await jarWidth(),712,'recording at 360 must not resize the live game');
      await tap(168,190); await op('pause'); await at(95); await op('pause');
      const world = (await snap()).contacts[0];
      assert.ok(world?.bodies > 0, JSON.stringify(world));
      assert.ok(world.pairs.length > 0, 'resting fruit touches the floor');
      await op('end');
      assert.equal(await jarWidth(),712);
      await op('close');
      await p.evaluate(() => {
        const s = __gs.active;
        s.game.resize(s.w,s.h);
        __gs.start();
      });
      await wait(() => __gs.active.state === 'playing');
      assert.equal(await jarWidth(),await p.evaluate(() => __gs.active.w));
      await p.goto(url+'?only=tilt-maze&inspect');
      await wait(() => window.__gs?.active?.def.id === 'tilt-maze' && !__gs.active.loading);
      const sensor = p.locator(inspector+' [data-op=record]');
      assert.equal(await sensor.isDisabled(),true);
      assert.match(await sensor.getAttribute('title'),/Device inputs cannot be recorded/);
      // A real game with keyboard/assistive controls must stay unreachable while
      // the blank copy is recording. Its first accepted-input mark must stay empty.
      await p.goto(url+'?only=word-ladder');
      await wait(() => window.__gs?.active?.def.id === 'word-ladder' && !__gs.active.loading);
      await p.evaluate(() => __gs.play());
      const letter = p.locator('.game-hud button').first();
      await letter.focus();
      assert.equal(await letter.getAttribute('aria-pressed'), 'false');
      await p.evaluate(() => {
        const other = document.createElement('button');
        other.inert = true; other.id = 'already-inert'; document.body.append(other);
      });
      await p.keyboard.press('F4');
      for (const exit of ['end', 'Escape', 'F4']) {
        await op('record');
        await wait(() => document.querySelector('.gs-inspector output').textContent.includes('Tap and step'));
        assert.equal(await p.locator('.gs-inspector canvas:focus').count(), 1);
        await letter.focus();   // A browser/AT focus request cannot cross into the live card.
        assert.equal(await p.locator('.game-hud button:focus').count(), 0);
        if (exit === 'end') {
          for (let n=0; n<24; n++) {
            await p.keyboard.press('Tab');
            assert.ok(await p.evaluate(() => document.activeElement === document.body ||
              !!document.activeElement.closest('.gs-inspector,dialog')));
          }
          const input = p.locator(inspector+' .readouts details').nth(1);
          await input.locator('summary').press('Enter');
          assert.ok(await input.evaluate(el => el.open), 'Enter opens the focused disclosure');
          await interruptKey(true);
          assert.equal(await p.evaluate(() => currentPanel.tape().inputs.length), 3, 'no menu keys in the tape');
          await op('end');
        } else await p.keyboard.press(exit);
        await p.locator(inspector+'.recording').waitFor({ state:'detached' });
        assert.ok(await p.locator('#already-inert').evaluate(el => el.inert));
        assert.equal(await p.evaluate(() => __gs.active.attempt.input), undefined);
        if (exit !== 'F4') assert.equal(await p.locator(inspector+' [data-op=record]:focus').count(), 1);
      }
      assert.equal(await p.locator('.game-hud button:focus').count(), 1);
      await p.keyboard.press('Enter');
      await wait(() => __gs.active.attempt.input === 'hud' && __gs.active.attempt.timing.afterInput != null);
      assert.equal(await letter.getAttribute('aria-pressed'), 'true');
      assert.deepEqual(errors,[]);
      console.log('Inspector, tick controls, inputs, live physics, edits, HUD focus and isolated replay OK');
    } catch (e) {
      console.error(await status().catch(()=>null),await snap().catch(()=>null));
      await shot('failure'); throw e;
    }
  } finally {
    await browser?.close(); await server.close(); rmSync(folder,{recursive:true,force:true});
  }
})().catch(e => { console.error(e); process.exitCode=1; });

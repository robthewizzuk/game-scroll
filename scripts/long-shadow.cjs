// Play the last three Long Shadow chapters in order on a phone-sized card.
// Start with a save from Bells at Dusk. Exercise failures, the real Retry path,
// partial collections, timing and both branches of the train's controls.
// CHANNEL=chrome node scripts/long-shadow.cjs [webgl|webgpu]
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const { dev } = require('./lib/serve.cjs');
const id = 'long-shadow', wait = { timeout: 180000 };

async function run(url, renderer = 'webgl', published = null) {
  const browser = await chromium.launch({ channel: process.env.CHANNEL, args: ['--enable-gpu'] });
  try {
    const page = await browser.newPage({ viewport: { width: 410, height: 823 }, isMobile: true, hasTouch: true });
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto(url, wait);
    await page.waitForFunction(() => window.__gs && __gs.GAMES.length, null, wait);
    const records = [[0, 7, 943], [1, 3, 889]];
    await page.evaluate(async ({ id, renderer, records, stream }) => {
      if (stream) await __gs.remote.load(id);
      if (!window.__gpu) await (await __gs.gs()).loadParts(['hd']);
      __gpu.pick(renderer); await __gpu.ready();
      __gs.only(id, true, true);
      __gs.api(__gs.active).save({ campaign: { r: records, g: [[0, 1]] }, nests: { ridge: 2 }, postcards: 17, tilt: true });
    }, { id, renderer, records, stream: !!published });
    const round = async (chapter, plan, win) => {
      await page.evaluate(() => __gs.play());
      await page.waitForFunction(() => {
        const s = __gs.active;
        return s.failed || s.state === 'playing' && s.game.inspect().sceneReady && !!s.game.inspect().enter;
      }, null, wait);
      const pre = await page.evaluate(() => {
        const s = __gs.active;
        if (s.failed) throw Error(String(s.failed));
        const { chapter, enter: e } = s.game.inspect(), r = s.canvas.getBoundingClientRect();
        return { chapter, backend: __gs.gl3d().backend,
          x: r.x + (e.x + e.w / 2) * r.width / s.w, y: r.y + (e.y + e.h / 2) * r.height / s.h };
      });
      assert.equal(pre.chapter, chapter);
      assert.equal(pre.backend, renderer);
      await page.touchscreen.tap(pre.x, pre.y);
      await page.waitForFunction(() => __gs.active.game.inspect().state === 'intro', null, wait);
      // Exercise the game's own inputs and update loop. Fast-forward between
      // touches, without changing the clock, actors, goals or mission state.
      const result = await page.evaluate(({ chapter, plan }) => {
        const s = __gs.active, g = s.game, get = () => g.inspect().rescue;
        const finger = (x, down) => g[down ? 'down' : 'up'](s.w * x, s.h - 36, 1);
        const tick = () => g.update(1 / 30), playing = () => g.inspect().state === 'play';
        const until = (ok, max = 15) => {
          for (let n = 0; n < max * 30 && playing() && !ok(); n++) tick();
          if (playing() && !ok()) throw Error(plan + ' stalled ' + JSON.stringify(g.inspect()));
        };
        const hold = (x, sec) => {
          finger(x, true);
          for (let n = 0; n < sec * 30 && playing(); n++) tick();
          finger(x, false);
        };
        hold(.5, 0); tick(); tick(); // skip the opening flyover
        if (!playing()) throw Error('Intro did not end');
        if (plan === 'overshoot') hold(.75, 18);
        else if (plan === 'reverse') {
          finger(.75, true); until(() => get().brakingPoint < -10); finger(.75, false);
          finger(.25, true); until(() => get().boarded === 1); finger(.25, false);
          until(() => false, 90);
        } else if (chapter === 'm3') {
          for (const gate of plan === 'slip' ? [0, 0, 0] : [0, 1, 2, 1, 0, 1, 2]) {
            hold((gate + .5) / 3, plan === 'slip' ? 1.55 : 4.15);
            for (let n = 0; n < 52 && playing(); n++) tick();
          }
        } else if (chapter === 'm4') {
          for (let i = 1; i <= 3; i++) {
            finger(.75, true); until(() => get().brakingPoint <= 0); finger(.75, false);
            finger(.25, true); until(() => get().boarded === i); finger(.25, false);
          }
        } else {
          for (let i = 0; i < 9 && playing(); i++) {
            const dir = get().letter || -get().blocked || 1, sign = plan === 'caught' ? -dir : dir;
            // Move when the pool crosses the middle, either towards the
            // chosen side (caught) or away from it (clear).
            let before = get().sweep * sign;
            for (let n = 0; n < 240 && playing(); n++) {
              tick();
              const now = get().sweep * sign;
              if (before > 0 && now <= 0) break;
              before = now;
            }
            hold(dir < 0 ? .25 : .75, 3.35);
          }
        }
        for (let n = 0; n < 180 && ['play', 'outro'].includes(g.inspect().state); n++) tick();
        return { ...g.inspect(), score: s.score, saved: __gs.api(s).load({}) };
      }, { chapter, plan });
      const { saved, rescue: r } = result, index = Number(chapter[1]) - 1;
      console.log(renderer, chapter, plan, result.state, result.score, JSON.stringify(r));
      assert.equal(result.state, win ? 'won' : 'fail');
      assert.equal(saved.retry, win ? null : chapter);
      assert.deepEqual(saved.campaign.r.slice(0, 2), records);
      assert.deepEqual(saved.campaign.g[0], [0, 1]);
      assert.equal(saved.postcards, 17); assert.equal(saved.tilt, true); assert.equal(saved.nests.ridge, 2);
      const entry = saved.campaign.r.find(([i]) => i === index);
      if (win) {
        assert.deepEqual(entry, [index, 7, result.score]);
        assert.equal(saved.campaign.g.filter(([i]) => i === index).length, 3);
      } else assert.equal(entry, undefined);
      if (plan === 'slip') assert.equal(r.slips, 3);
      if (plan === 'reverse') assert.ok(r.overshot && r.boarded === 1);
      if (plan === 'caught') assert.equal(r.strikes, 3);
      assert.deepEqual(errors, []);
      await page.waitForFunction(() => __gs.active.state === 'over', null, wait);
    };
    await round('m3', 'slip', false);
    await round('m3', 'cross', true);
    await round('m4', 'overshoot', false);
    await round('m4', 'reverse', false);
    await round('m4', 'board', true);
    await round('m5', 'caught', false);
    await round('m5', 'home', true);
    if (published) {
      const version = await page.evaluate(id => [__gs.remote.version(id), __gs.gameVersion(__gs.active.def)], id);
      assert.deepEqual(version, [published.hash, published.sourceHash]);
    }
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
}
module.exports = run;
if (require.main === module) (async () => {
  const { server, url } = await dev({ mode: 'bundled', server: { hmr: false } });
  try { await run(url, process.argv[2]); }
  finally { await server.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });

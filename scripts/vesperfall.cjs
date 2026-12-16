// npm run build:bundled && node scripts/vesperfall.cjs
// Touch the real card in a fresh phone profile. Step its fixed tick by hand
// so the same fight and save checks work even on a software renderer.
const assert = require('node:assert/strict');
const { chromium, devices } = require('playwright');
const { preview } = require('./lib/serve.cjs');

async function play(browser, url) {
  const context = await browser.newContext({ ...devices['iPhone 13'], deviceScaleFactor: 1 });
  const page = await context.newPage(), cdp = await context.newCDPSession(page);
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.setDefaultTimeout(120000);
  await page.goto(url + '?only=vesperfall');
  await page.waitForFunction(() => window.__gs);
  await page.evaluate(() => __gs.only('vesperfall', true));
  await page.waitForFunction(() => __gs.active && !__gs.active.loading);
  await page.evaluate(() => __gs.play());
  await page.waitForFunction(() => __gs.active?.state === 'playing' && !__gs.active.starting);
  const { w, h, top, rect } = await page.evaluate(() => {
    const { game, api, canvas, w, h } = __gs.active, tick = game.update.bind(game);
    game.update = () => {};
    window.advance = frames => {
      for (let i = 0; i < frames; i++) tick(1 / 60);
      return api.load({}).story;
    };
    return { w, h, top: api.scoreArea().bottom, rect: canvas.getBoundingClientRect().toJSON() };
  });
  const step = frames => page.evaluate(n => advance(n), frames);
  const points = new Map();
  const touch = (type, x, y, id = 1) => {
    let touchPoints;
    if (type === 'touchEnd') {
      touchPoints = [points.get(id)]; points.delete(id);
    } else {
      points.set(id, { id, x: rect.x + rect.width * x / w, y: rect.y + rect.height * y / h });
      touchPoints = [...points.values()];
    }
    return cdp.send('Input.dispatchTouchEvent', { type, touchPoints });
  };
  const tap = async (x, y, id) => {
    await touch('touchStart', x, y, id);
    await touch('touchEnd', x, y, id);
  };
  const campaign = () => tap(w / 2, h - 160);
  const where = story => [story.zone, story.room];
  await campaign();
  await tap(w / 2, h / 2); // skip the introduction
  await step(10);
  await touch('touchStart', 43, h - 48);
  await touch('touchMove', 43, h - 80);
  await step(12);
  await touch('touchEnd');
  assert.deepEqual(where(await step(10)), [0, 0], 'dragging from the stick position selected a gate');

  await tap(w / 6, h - 36);
  await step(20);
  await touch('touchStart', w - 33, h - 45);
  const clear = await step(225);
  await touch('touchEnd');
  assert.ok(clear.clear[33] && clear.essence === 25, 'the first guard must be defeated');
  // Walk through the first return beacon. A second finger can guard while moving.
  await touch('touchStart', 43, h - 48);
  await touch('touchMove', 12, h - 57);
  await tap(w - 80, h - 75, 2);
  await step(42);
  await touch('touchEnd');
  assert.deepEqual(where(await step(10)), [1, 1], 'steering sent the player to the Abbey');
  await touch('touchStart', w * .18, top + 37);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchCancel', touchPoints: [] });
  points.clear();
  assert.deepEqual(where(await step(90)), [1, 1], 'cancelling a route tap triggered the return');
  await tap(w * .18, top + 37);
  assert.deepEqual(where(await step(90)), [0, 0], 'an explicit Abbey tap must still work');
  await tap(w / 6, h - 36);
  await step(20);
  await tap(w / 2, top + 37);
  assert.deepEqual(where(await step(120)), [1, 2], 'Onward must reach the second room');

  // Continue from a low-health save one room beyond an awakened shrine.
  await page.evaluate(() => {
    const { api, game } = __gs.active, book = api.load({});
    Object.assign(book.story, { zone: 2, room: 5, hp: 1, checkpoint: [2, 4],
      shrines: [0, 0, 4, 0], essence: 77, clear: {} });
    api.save(book);
    game.reset();
  });
  await campaign();
  await touch('touchStart', 43, h - 48);
  await touch('touchMove', 43, h - 80);
  await step(36);
  await touch('touchEnd');
  const fallen = await page.evaluate(() => {
    for (let i = 0; i < 480; i++) {
      const story = advance(1);
      if (story.grave) return story;
    }
  });
  assert.equal(fallen?.grave.value, 77, 'the guard must defeat the player');
  await step(50);
  await tap(w - 33, h - 45);
  await tap(w - 83, h - 30);
  await step(180);
  const restored = await page.evaluate(() => {
    const { game, api } = __gs.active;
    game.pause(); game.resume();
    return api.load({}).story;
  });
  assert.deepEqual(where(restored), [2, 4], 'combat taps during defeat lost the shrine');
  assert.deepEqual(restored.checkpoint, [2, 4]);
  assert.equal(restored.hp, 100);
  await tap(w / 2, top + 37);
  await step(120);
  await touch('touchStart', 43, h - 48);
  await touch('touchMove', 43, h - 80);
  const recovered = await step(36);
  await touch('touchEnd');
  assert.equal(recovered.grave, null);
  assert.equal(recovered.essence, 77, 'essence must still be recoverable');
  assert.deepEqual(errors, []);
  console.log('PASS Vesperfall touch, travel, checkpoint and recovery');
}

(async () => {
  const { server, url } = await preview();
  let browser;
  try {
    browser = await chromium.launch({ channel: process.env.CHANNEL || undefined });
    await play(browser, url);
  } finally {
    await browser?.close();
    await server.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });

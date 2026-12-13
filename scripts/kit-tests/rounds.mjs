// Kit test part "rounds": node scripts/kit-test.mjs rounds   (every part: npm run kit-test)
import assert from 'node:assert/strict';

// scenes, levels, pacing
{
  const { Scenes, Levels } = await import('../../src/kit/rounds.js');
  const log = [];
  const s = new Scenes({ intro: { enter: () => log.push('in'), update: (dt, sc) => { if (sc.time > 1) sc.go('play', { fade: .5 }); } }, play: { enter: (sc, d) => log.push('play') } }, 'intro');
  for (let i = 0; i < 60; i++) s.update(1 / 30);
  assert.ok(s.name === 'play' && !s.changing && log.join() === 'in,play', 'scene change ' + log);
  s.go('intro', { fade: 1 }); s.update(.5); assert.ok(s.cover > .95 && s.name === 'intro', 'cover peaks mid-change');
  s.after(.2, 'play'); for (let i = 0; i < 40; i++) s.update(.05); assert.ok(s.name === 'play', 'after');
  const L = new Levels(['a', 'b'], { loop: true }); L.next(); L.next(); assert.ok(L.now === 'a' && L.lap === 1 && L.number === 3, 'levels loop');
  const { Spawner, Waves, Director, ramp } = await import('../../src/kit/pacing.js');
  const sp = new Spawner({ every: 1, fastest: .25, over: 10 }); let n = 0;
  for (let i = 0; i < 600; i++) sp.update(1 / 60, () => n++);
  assert.ok(n >= 14 && n <= 24 && sp.gap < .3, 'spawner speeds up ' + n + ' ' + sp.gap);
  const w = new Waves([{ count: 3, every: .2, kind: 'bat' }, { count: 1, kind: 'boss' }], { breather: 1, first: 0 }); const got = []; let alive = 0;
  for (let i = 0; i < 300; i++) { w.update(1 / 30, k => { got.push(k); alive++; }, alive); if (i === 60) alive = 0; if (i === 150) alive = 0; }
  assert.ok(got.join() === 'bat,bat,bat,boss' && w.state === 'done', 'waves ' + got + ' ' + w.state);
  const d = new Director({ over: 10 }); for (let i = 0; i < 300; i++) d.update(1 / 30); const before = d.level; d.hurt(2);
  assert.ok(before > .9 && d.level < before && d.calm, 'director eases off when hurt');
  assert.ok(ramp(5, 0, 10, 10) === 5, 'ramp');
  console.log('rounds + pacing ok');
}

{
  const { Ready } = await import('../../src/kit/rounds.js');
  const prev = globalThis.OffscreenCanvas;
  globalThis.OffscreenCanvas ??= class {
    constructor(width, height) { Object.assign(this, { width, height }); }
    getContext() { return { fillRect() {} }; }
  };
  const ready = new Ready({ eat: false, text: 'Tap to jump' });
  const ink = [], c = { save() {}, restore() {}, fillText(t) { ink.push(t); }, drawImage() { ink.push('pixel'); } };
  for (let i = 0; i < 60; i++) {
    assert.equal(ready.update(1 / 60), false);
    ink.length = 0; ready.draw(c, 160, 160, { pixel: true });
    assert.ok(ink.length);
    ready.draw(c, 160, 160);
    assert.ok(c.globalAlpha >= .79 && ink.includes('Tap to jump'));
  }
  assert.equal(ready.go(), false);
  assert.ok(ready.update(.3));
  ink.length = 0; ready.draw(c, 160, 160); assert.equal(ink.length, 0);
  ready.reset(); assert.ok(ready.waiting);
  if (!prev) delete globalThis.OffscreenCanvas;
}

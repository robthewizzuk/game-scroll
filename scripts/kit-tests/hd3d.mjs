// Kit test part "hd3d": node scripts/kit-test.mjs hd3d   (every part: npm run kit-test)
import assert from 'node:assert/strict';

// effects that step down by their own cost (hd3d.js pickEffect): the most chip time saved for the picture lost, among effects that take a real share of the chip
{
  const { pickEffect } = await import('../../src/kit/hd3d.js');
  const on = new Set(['ao', 'bloom', 'reflections', 'light shafts']);
  assert.equal(pickEffect(on, {}, 12, { scene: 6, ao: 2.5, bloom: 1.2, reflections: 1.8, 'light shafts': .2 }), 'ao', 'the costliest effect first');
  assert.equal(pickEffect(on, { ao: 2 }, 12, { scene: 6, ao: 2.5, bloom: 1.2, reflections: 1.8 }), 'reflections', 'one at its smallest is passed over');
  assert.equal(pickEffect(on, {}, 12, { scene: 11, ao: .4, bloom: .3 }), null, 'none takes a real share: the resolution steps instead');
  assert.equal(pickEffect(new Set(['bloom']), {}, 12, { scene: 6, ao: 3, bloom: 2 }), 'bloom', 'only an effect the frame drew');
  assert.equal(pickEffect(on, {}, 12, { scene: 6, ao: 1.6, bloom: 3, reflections: 1.5 }), 'ao', 'bloom costs most but shows: one that shows nothing goes first');
  assert.equal(pickEffect(on, { ao: 2, reflections: 2 }, 12, { scene: 6, ao: 1.6, bloom: 3, reflections: 1.5 }), 'bloom', 'and bloom once nothing else can step');
  assert.equal(pickEffect(on, { reflections: 1 }, 12, { scene: 6, ao: 1.6, reflections: 1.5 }), 'ao', 'what a step saves: from 1 to .7 51% of its time, from .7 to .5 49% of what it takes at .7');
  assert.equal(pickEffect(on, { reflections: 1 }, 12, { scene: 6, ao: 1.4, reflections: 1.5 }), 'reflections', 'so near enough the time it takes now');
  assert.equal(pickEffect(on, {}, null, null), 'ao', 'where the chip doesn\'t say: a fixed order, the costliest that shows least first');
  assert.equal(pickEffect(on, { ao: 1, reflections: 1 }, null, null), 'light shafts', 'one step each');
  assert.equal(pickEffect(on, { ao: 1, reflections: 1, 'light shafts': 1 }, null, null), 'bloom', 'bloom last');
  assert.equal(pickEffect(new Set(['ao']), { ao: 1 }, null, null), null, 'then the resolution');
  console.log('gs.hd effects that step down by their own cost ok');
}

// which of three's bounce light passes v.liveBounce asks for (hd3d.js liveBounceKind): 'traced' is the traced grid's alone
{
  const { liveBounceKind } = await import('../../src/kit/hd3d.js');
  assert.equal(liveBounceKind(null), null); assert.equal(liveBounceKind(''), null);
  assert.equal(liveBounceKind('screen'), 'screen'); assert.equal(liveBounceKind({ strength: 2 }), 'screen', 'an object with no kind is the screen\'s');
  assert.equal(liveBounceKind('voxel'), 'voxel'); assert.equal(liveBounceKind({ kind: 'voxel', res: 32 }), 'voxel');
  assert.equal(liveBounceKind('traced'), null, 'traced: no SSGI in its place where rays aren\'t traced, nor on top where they are');
  assert.equal(liveBounceKind({ kind: 'traced', box: {}, spacing: .65 }), null);
  // a stand-in a game names, drawn only where the traced grid isn't lit
  const lb = { kind: 'traced', fallback: 'screen' };
  assert.equal(liveBounceKind(lb), 'screen'); assert.equal(liveBounceKind(lb, false), 'screen'); assert.equal(liveBounceKind(lb, true), null, 'not on top of the traced light');
  assert.equal(liveBounceKind({ kind: 'traced', fallback: 'voxel' }), 'voxel'); assert.equal(liveBounceKind({ kind: 'traced', fallback: 'traced' }), null);
  assert.equal(liveBounceKind('screen', true), 'screen', 'a game that asked for the screen\'s has it either way');
  // screen-space radiance cascades: asked outright, or as the traced grid's stand-in (phones, where rays aren't traced)
  assert.equal(liveBounceKind('cascades'), 'cascades'); assert.equal(liveBounceKind({ kind: 'cascades', spacing: 12 }), 'cascades'); assert.equal(liveBounceKind('cascades', true), 'cascades');
  assert.equal(liveBounceKind({ kind: 'traced', fallback: 'cascades' }), 'cascades'); assert.equal(liveBounceKind({ kind: 'traced', fallback: 'cascades' }, true), null);
  console.log('gs.hd live bounce light: traced draws the screen\'s only as a named stand-in ok');
}

// reflections are only worked out while a marked thing is still shiny (hd3d.js anyShiny)
{
  const { anyShiny } = await import('../../src/kit/hd3d.js');
  const a = { userData: { gsReflect: true } }, b = { userData: { gsReflect: false } };
  assert.equal(anyShiny([]), false); assert.equal(anyShiny([b]), false, 'one a mirror has taken over is not');
  assert.equal(anyShiny([b, a]), true); assert.equal(anyShiny([null, { userData: {} }]), false);
  console.log('gs.hd reflections wait for something shiny ok');
}

// the chip's own times are checked against the time its frames took (hd3d.js chipFits): Apple's chips time each pass
// from stage boundaries, so a chain of passes overlap and add up to more than the frames take
{
  const { chipFits } = await import('../../src/kit/hd3d.js');
  assert.ok(chipFits(9, 16.7) && chipFits(16, 16.7) && chipFits(34, 16.7), 'a chip busy for its whole frame, or a read that lags a frame or overlaps on a software chip, fits');
  assert.ok(!chipFits(225, 16.7) && !chipFits(70, 33.3), 'over twice the time the frames took does not (the MacBook Air M5: 225 ms a 16.7 ms frame)');
  assert.ok(chipFits(2.3, .2) && !chipFits(2.5, .2), 'a tiny frame is given 2 ms of slack');
  console.log('gs.hd chip times that don\'t fit their frames are spotted ok');
  // where a game's tier starts and when it may climb (hd3d.js startTier, mayClimb): a computer goes above its class's start
  // only on the chip's own say-so (Rob's MacBook Air M5, 2026-11-14: Long Shadow started on ultra again, settled there the run before)
  const { startTier, mayClimb } = await import('../../src/kit/hd3d.js');
  assert.equal(startTier(null, 'top', false), 2); assert.equal(startTier(null, 'low', false), 1); assert.equal(startTier(null, 'top', true), 2, 'a top computer starts on high, as a top phone does');
  assert.equal(startTier({ tier: 1 }, 'top', true), 1, 'a game that settled lower starts there');
  assert.equal(startTier({ tier: 3 }, 'top', true), 2, 'a computer\'s ultra saved without the chip showing room (an earlier version, or a Mac) starts on high');
  assert.equal(startTier({ tier: 3, room: true }, 'top', true), 3, 'ultra climbed to with room is taken up again');
  assert.equal(startTier({ tier: 2 }, 'low', true), 1, 'a low computer\'s high, the same');
  assert.equal(startTier({ tier: 3 }, 'top', false), 2, 'a phone never starts above high');
  assert.ok(mayClimb(1, 'top', true, false) && !mayClimb(2, 'top', true, false) && mayClimb(2, 'top', true, true), 'a computer climbs past its start only with room');
  assert.ok(mayClimb(1, 'low', false, false), 'a phone climbs by its frames alone, as before');
  // the highest tier between rounds (hd3d.js capFor): a computer warm (a fanless laptop) or on its battery plays as a phone
  const { capFor } = await import('../../src/kit/hd3d.js');
  assert.equal(capFor(false, false, false), 2, 'a phone: high'); assert.equal(capFor(false, true, false), 1, 'a hot phone: medium');
  assert.equal(capFor(true, false, false), 3, 'a computer: ultra (with room)');
  assert.equal(capFor(true, true, false), 1, 'a warm computer (a MacBook Air after minutes of 3D): medium, as a hot phone');
  assert.equal(capFor(true, false, true), 2, 'a laptop on its battery: high');
  console.log('gs.hd tiers start and climb ok');
  // the sizes a frame is drawn at (hd3d.js frameSizes, pickSize): the final picture follows the 3D's own size, and
  // the 3D has a floor (Rob's Fold unfolded, 2026-11-14: 486 x 311 blown up four times, the upscaler twice the scene's cost)
  const { frameSizes, pickSize } = await import('../../src/kit/hd3d.js');
  const px = s => s.pw * s.ph, out = s => s.fw * s.fh, FOLD = [2446, 1848], PHONE = [1080, 2340];
  { const s = frameSizes(...PHONE, 1.3e6); assert.ok(s.fw === 1080 && s.fh === 2340 && Math.abs(px(s) - 1.3e6) < 2e4, 'a phone keeping up on high: the screen\'s own size from the tier\'s pixels'); }
  { const s = frameSizes(...FOLD, 1.3e6); assert.ok(s.fw === 2446 && s.fh === 1848, 'the Fold unfolded on high, keeping up: under twice the 3D\'s size, so untouched'); }
  { const s = frameSizes(...PHONE, .5e6); assert.ok(Math.abs(s.fw / s.pw - 2) < .02 && Math.abs(s.fw / s.fh - 1080 / 2340) < .01, 'low on a phone: the final picture twice the 3D\'s size, the same shape'); }
  { const s = frameSizes(...FOLD, .5e6, 6, 0, true); assert.ok(px(s) >= .39e6 && out(s) <= px(s) * 4.1, 'low at its last step on the Fold: the 3D keeps its floor and the final picture is four times it at most (it was 486 x 311 into 1937 x 1239)'); }
  { const a = frameSizes(...FOLD, .85e6, 2, 0, true), b = frameSizes(...FOLD, .85e6, 4, 0, true), c = frameSizes(...FOLD, .85e6, 4, 2, true), f = frameSizes(...FOLD, .85e6, 3, 0, true);
    assert.ok(px(b) < px(a) * .75 && out(b) < out(a) * .8, 'two resolution steps take the final picture down with the 3D');
    assert.ok(px(f) < px(a) * .9 && px(f) > px(b) * 1.1, 'one step is half of that: a slow game gives up about a sixth of its pixels, not a third');
    assert.ok(px(c) === px(b) && out(c) < out(b) * .6, 'the final picture\'s own steps leave the 3D as it is'); }
  { const s = frameSizes(300, 300, .5e6, 6, 2, true); assert.ok(s.pw === 300 && s.fw === 300, 'a small card is drawn whole: the floor never asks for more than there is'); }
  assert.equal(pickSize(...FOLD, .5e6, 2, 0, 11.6, { upscale: 5.9, scene: 3, show: .4 }), 'out', 'the upscaler twice the scene\'s cost: the final picture steps first');
  assert.equal(pickSize(...FOLD, 1.3e6, 0, 0, 14, { upscale: 1.5, scene: 9, show: .3 }), 'lvl', 'the scene is the cost: the 3D steps');
  assert.equal(pickSize(...FOLD, .5e6, 2, 2, 9, { upscale: 4, scene: 3 }), null, 'low at its floor with the final picture at its last step: neither (the tier, or the frame rate)');
  assert.equal(pickSize(...FOLD, 1.3e6, 2, 2, 12, { upscale: 5, scene: 5 }), 'lvl', 'the final picture at its last step: the 3D');
  assert.equal(pickSize(...PHONE, .5e6, 0, 0, null, null), 'out', 'where the chip doesn\'t say: the final picture while it is over one and a half times the 3D\'s size');
  assert.equal(pickSize(...PHONE, 1.3e6, 0, 0, null, null), 'lvl', 'and the 3D where it is not');
  // drawn only as big as the picture's detail needs (detail-size.js): the power law's sums, the size it picks, and
  // how it moves (down slowly in tenths, up at once, never under its least)
  {
    const D = await import('../../src/kit/detail-size.js'), { DS } = D, keep = { ...DS };
    const close = (a, b, e, m) => assert.ok(Math.abs(a - b) < e, `${m}: ${a} vs ${b}`);
    // an octave ratio of .5: each octave above the drawn one holds half the one below
    close(D.missing(.01, .02, 1, 1), .01 * .5 / Math.log(2), 1e-9, 'drawn at half size, the octave just above it as the power law sums it (between e1 s and e1)');
    close(D.missing(.01, .02, 30, 30), .01 / Math.log(2), 1e-6, 'drawn far smaller, all the octaves above: e1 / ln(1 / s)');
    assert.equal(D.missing(.01, .02, 1, 0), 0, 'drawn at the final size, nothing is missed');
    assert.ok(D.lossDb(.004, .01, .5, 1) < D.lossDb(.004, .01, .5, .5), 'drawn smaller than when measured, more is lost');
    for (const [e1, e2, r] of [[2e-4, 6e-4, .85], [1e-3, 1.5e-3, .7], [5e-5, 4e-4, .6]]) {
      const k = D.sizeFor(e1, e2, r, 36), n = Math.log2(1 / r);
      if (k < 1) close(D.lossDb(e1, e2, n, Math.log2(1 / k)), 36, .01, 'the size picked misses just the target');
    }
    assert.ok(D.sizeFor(.02, .021, .5, 36) > .95, 'a picture full of detail at every octave: about the final size');
    assert.ok(D.sizeFor(1e-6, 1e-4, .85, 36) < .3, 'a picture with almost none: far smaller');
    assert.equal(D.sizeFor(0, 0, .8), .8, 'a flat picture (nothing measured): as drawn');
    assert.equal(D.sizeFor(1e-3, 1e-3 / 1.19, .85, 36), 1, 'a pattern at the pixel\'s own size (the village\'s bricks: the finest octave holding more than the one below): the full size, the power law doesn\'t hold');
    // the meter's bytes: 16-bit logs of e1 and e2, two bytes each
    const enc = e => { const c = Math.min(1, Math.max(0, (Math.log2(Math.max(e, 2 ** -32)) + 32) / 32)) * 255; return [Math.floor(c), Math.round((c % 1) * 255)]; };
    { const px = new Uint8Array(8); px.set([...enc(1e-3), ...enc(4e-3), ...enc(3e-3), ...enc(2e-3)]); const [a, b] = D.fromPixels(px);
      close(a / 2e-3, 1, .01, 'e1 back as the mean over the blocks'); close(b / 3e-3, 1, .01, 'e2 back'); }
    assert.deepEqual(D.fromPixels(new Uint8Array(4)), [0, 0], 'a flat block reads as none');
    // moving: from the quality steps' full size, a picture with little detail is drawn smaller a step at a time
    Object.assign(DS, { on: true, k: 1, use: 1, least: .6 });
    const flat = [1e-5, 1e-3], seen = [];
    for (let i = 0; i < 30; i++) seen.push(D.measured(...flat, .8 * DS.use, .8));
    assert.ok(seen[0] === 1 && seen.every((v, i) => !i || v <= seen[i - 1]), 'down, never at once');
    assert.ok(seen.every(v => Math.abs(v * 10 - Math.round(v * 10)) < 1e-9), 'in tenths, so the pictures behind are made again now and then');
    assert.equal(seen.at(-1), .6, 'and never under the least share');
    assert.equal(D.measured(.02, .021, .8 * .6, .8), 1, 'detail back: up at once');
    DS.on = false; assert.equal(D.measured(...flat, .8, .8), 1, 'off: the quality steps\' size');
    D.resetSize(); Object.assign(DS, keep);
  }
  console.log('gs.hd picture-led size ok');
  // the steps themselves (hd3d.js stepsRun): Rob's Fold run again, low at the first resolution step, the chip 11.6 ms a frame
  // in the middle and 22 at its worst, the upscaler 5.9 of it
  const { stepsRun } = await import('../../src/kit/hd3d.js');
  const slow = { v: 'slow', g: 11.6, worst: 22, parts: { upscale: 5.9, scene: 3, show: .4, effects: .9 } }, fast = { v: 'fast', g: 6, worst: 8, parts: { upscale: 2, scene: 3 } };
  assert.deepEqual(stepsRun([slow, slow, slow, slow, slow, slow], { cw: 2446, ch: 1848, tier: 0, lvl: 2 }), ['', 'out 1', '', 'out 2', '', ''], 'the Fold on low: the final picture gives two steps, the 3D stays at its floor (it gave two more, to 486 x 311)');
  assert.deepEqual(stepsRun([slow, slow], { cw: 2446, ch: 1848, tier: 2 }), ['', 'out 1'], 'a chip whose average is under three quarters of the budget but whose worst reading is over it is what holds the game up');
  assert.deepEqual(stepsRun([{ ...slow, worst: 12 }, { ...slow, worst: 12 }], { cw: 2446, ch: 1848, tier: 2 }), ['', 'tier 1'], 'a chip with room all through the window: the CPU holds it up, and the picture\'s size is left alone');
  { const scene = { v: 'slow', g: 15, worst: 19, parts: { upscale: 1.6, scene: 10, show: .3 } };
    assert.deepEqual(stepsRun([scene, scene, scene, scene], { cw: 1080, ch: 2340, tier: 2 }), ['', 'lvl 1', '', 'lvl 2'], 'a scene that is the cost: the 3D steps, and takes the final picture with it');
    // the steps are fine ones (hd3d.js LEVELS): a chip a little over its frame gives one, one far over gives two at once, and
    // where the chip doesn't say how far over it is, two
    const { lvlDown } = await import('../../src/kit/hd3d.js'), B = 1000 / 60;
    assert.equal(lvlDown(0, 15, B), 1, 'the chip at 15 ms of 16.7: one fine step brings it under');
    assert.equal(lvlDown(0, 22, B), 2, 'at 22 ms one step would leave it over: two');
    assert.equal(lvlDown(0, null, B), 2, 'no chip times: two, the step as it was');
    assert.equal(lvlDown(5, 30, B), 1, 'one step from the last: one'); assert.equal(lvlDown(6, 30, B), 0, 'at the last: none');
    const far = { v: 'slow', g: 22, worst: 26, parts: { upscale: 1.6, scene: 16, show: .3 } };
    assert.deepEqual(stepsRun([far, far, far, far], { cw: 1080, ch: 2340, tier: 2 }), ['', 'lvl 2', '', 'lvl 4'], 'a scene far over its frame: two steps at a time');
    assert.deepEqual(stepsRun([{ v: 'slow' }, { v: 'slow' }], { cw: 1080, ch: 2340, tier: 2 }), ['', 'lvl 2'], 'frames late and no chip times: two steps'); }
  assert.deepEqual(stepsRun([...Array(8).fill(fast), ...Array(8).fill(fast)], { cw: 2446, ch: 1848, tier: 2, lvl: 2, out: 1 }).filter(Boolean), ['lvl 1', 'lvl 0', 'out 0'], 'climbing back: the 3D\'s own pixels first, a fine step at a time, then the final picture');
  // the budget governor (hd3d.js shed()): the world's own parts thin before the picture, by whose time holds the frames up
  { const { pickShed, shed, HD: H } = await import('../../src/kit/hd3d.js');
    const P = [{ name: 'people', kind: 'cpu', steps: 2, at: 0, cost: () => 1.2 }, { name: 'traffic', kind: 'cpu', steps: 2, at: 0, cost: () => 2 }, { name: 'lamps', kind: 'chip', steps: 2, at: 0 }, { name: 'rain', kind: 'both', steps: 1, at: 1 }];
    assert.equal(pickShed(P, 'cpu').name, 'traffic', 'held up by the CPU: the CPU part that costs most');
    assert.equal(pickShed(P, 'chip').name, 'lamps', 'held up by the chip: never a CPU part (rain is as thin as it goes)');
    assert.equal(pickShed(P, null).name, 'traffic', 'the chip doesn\'t say: any part, the costliest');
    assert.equal(pickShed([{ name: 'a', kind: 'chip', steps: 1, at: 0 }], 'cpu'), null, 'nothing fits');
    assert.equal(pickShed([{ name: 'rain', kind: 'both', steps: 2, at: 0, cost: () => 0 }, { name: 'b', kind: 'both', steps: 1, at: 0 }], null).name, 'b', 'a part that costs nothing now (rain on a dry day) is passed over');
    const sets = [], parts = [{ name: 'people', kind: 'cpu', steps: 2, set: k => sets.push('people ' + k), cost: () => 3 }, { name: 'lamps', kind: 'chip', steps: 1, set: k => sets.push('lamps ' + k) }];
    const cpu = { ...slow, worst: 12 }, before = H.sheds.length;
    assert.deepEqual(stepsRun([cpu, cpu, cpu, cpu, cpu, cpu], { cw: 2446, ch: 1848, tier: 2, sheds: parts }), ['', 'shed people', '', 'shed people', '', 'tier 1'], 'held up by the CPU: the people thin twice before the tier waits (where before the tier went at once)');
    assert.deepEqual(sets, ['people 1', 'people 2'], 'each part told its step as it is taken');
    assert.deepEqual(stepsRun([slow, slow, slow, slow], { cw: 2446, ch: 1848, tier: 2, sheds: parts }), ['', 'shed lamps', '', 'out 1'], 'held up by the chip: the far lamps before the picture, the people left as they are');
    const back = stepsRun([cpu, cpu, cpu, cpu, ...Array(400).fill(fast)], { cw: 2446, ch: 1848, tier: 2, sheds: parts }).filter(Boolean);
    assert.deepEqual(back.slice(0, 4), ['shed people', 'shed people', 'back people', 'back people'], 'fast again for a while: back, the last thinned first');
    assert.equal(H.sheds.length, before, 'the test\'s parts gone again, the game\'s own back');
    const h = shed('test part', { steps: 1, kind: 'chip' }); assert.ok(H.sheds.some(x => x.name === 'test part' && x.at === 0)); h.remove(); assert.ok(!H.sheds.some(x => x.name === 'test part'), 'remove() lets go'); }
  console.log('gs.hd budget governor: the world thins before the picture ok');
  // Rob's folded Fold on medium (2026-11-15): every size step taken, the chip 13.1 ms a frame in the middle and 22 at its worst.
  // Low is wanted from the next round, and saved at once: a mission left mid-round starts on low next time
  { const sp = await import('../../src/kit/speed.js'), fold = { v: 'slow', g: 13.1, worst: 22.3, parts: { scene: 7.2, upscale: 1.8, skinning: 1.6, shadows: 1.2, show: .19 } };
    assert.deepEqual(stepsRun([fold, fold, fold], { cw: 1247, ch: 1971, tier: 1, lvl: 6, out: 2, game: { id: 'kt-want' } }), ['', 'tier 0', ''], 'every size step taken: the tier below is wanted');
    const s = sp.settledFor('kt-want'); assert.ok(s && s.tier === 0 && s.lvl === 2 && s.out === 0, 'and saved at once, with the sizes the tier starts from: ' + JSON.stringify(s));
    stepsRun([fold, fold], { cw: 1247, ch: 1971, tier: 1, lvl: 0, out: 0, game: { id: 'kt-want2' } });
    assert.equal(sp.settledFor('kt-want2')?.tier, 1, 'a size step on the way saves the tier being drawn, not one below');
    // with that tier waiting for the round's end and the frames still late, nothing else can give: the rest of the round at a
    // steady 30 (speed.js holdRound), let go when the run ends and never saved
    const k0 = sp.speed.klass; sp.speed.klass = 'top';
    try {
      const held = { id: 'kt-held', era: 'nextgen' };
      assert.deepEqual(stepsRun([fold, fold, fold, fold, fold, fold], { cw: 1247, ch: 1971, tier: 1, lvl: 6, out: 2, game: held }), ['', 'tier 0', '', 'round at 30', '', ''], 'a 3D game on a phone: the round goes on at 30, once');
      assert.equal(sp.fpsFor(held), 60, 'and 60 is tried again after'); assert.equal(sp.settledFor('kt-held')?.fps, undefined, 'no frame rate saved');
      assert.deepEqual(stepsRun([fold, fold, fold, fold], { cw: 1247, ch: 1971, tier: 0, lvl: 6, out: 2, game: { id: 'kt-low30', era: 'nextgen' } }).length, 4);
      assert.equal(sp.settledFor('kt-low30')?.fps, 30, 'on the lowest tier with every size step taken, 30 is the step left, and that one is kept');
    } finally { sp.speed.klass = k0; } }
  console.log('gs.hd frame sizes: the final picture follows the 3D, the 3D keeps a floor ok');
}

// lens starbursts (bloom.js starPlan): the iris's blades make the star, the spikes' tips run red
{
  const { starPlan, starGlsl, STAR } = await import('../../src/kit/bloom.js');
  const spikes = n => { const p = starPlan(n); return p.L * 2; };
  assert.ok(spikes(6) === 6 && spikes(8) === 8 && spikes(5) === 10 && spikes(7) === 14 && starPlan(0).N === 6, 'an even iris gives its blade count of spikes, an odd one twice as many');
  for (const n of [5, 6, 7, 8, 12]) {
    const p = starPlan(n), g = p.w.map(w => w[1]), last = p.w[p.w.length - 1], mid = g[Math.floor(g.length / 2)];
    assert.ok(g.every((x, i) => !i || x < g[i - 1]) && g[0] <= STAR.peak && g[0] > STAR.peak / 4 && mid > g[0] / 20 && last[1] < g[0] / 50, `${n} blades: brightest at the root, still there half way out (falling as 1 / r, not gone in a few pixels), fading at the tip`);
    assert.ok(p.L * 2 * p.T <= 96 + 1e-9 && last[0] > last[1] && last[1] > last[2], `${n} blades: at most 96 reads, red reaching furthest`);
    assert.ok(p.f.every((f, i) => f > 0 && f <= 1 && (!i || f > p.f[i - 1])) && p.w[0][1] > last[1] * 20, 'taps outwards, brightest at the core');
    assert.ok(/gl_FragColor/.test(starGlsl(p)) && (starGlsl(p).match(/texture2D/g) || []).length === p.L * 2 * p.T, 'the WebGL pass reads each tap once');
  }
  console.log('lens starbursts: spikes from the blades, red tips, 96 reads at most ok');
}

// WebGL warm-up batches retain the scene lighting, hidden models, draw types and shadow variants.
{
  const { HDView, HD, TIERS } = await import('../../src/kit/hd3d.js');
  const { Mesh, InstancedMesh, Scene, PerspectiveCamera, DirectionalLight } = await import('three');
  const scene = new Scene(), cam = new PerspectiveCamera(), a = new Mesh(), copy = a.clone();
  const receiver = a.clone(), instanced = new InstancedMesh(a.geometry, a.material, 2);
  receiver.receiveShadow = true;
  copy.visible = false;
  copy.add(receiver);
  const sun = new DirectionalLight();
  sun.castShadow = true;
  sun.visible = false;
  scene.add(a, copy, instanced, sun);
  const batches = [], view = { scene, cam, patchAir() {}, inPicture(r, go) { go(); }, warmFade() {} };
  const r = { shadowMap: { enabled: false }, compile(batch, camera, target) {
    const parts = [], lights = [];
    batch.traverse(o => parts.push(o));
    batch.traverseVisible(o => { if (o.isLight) lights.push(o); });
    batches.push({ shadow: this.shadowMap.enabled, parts, lights, target, camera });
  } };
  HDView.prototype.warmNew.call(view, r);
  assert.equal(batches.length, 1, 'hidden lights do not need another shadow variant');
  assert.deepEqual(batches[0].parts, [a, receiver, instanced]);
  assert.equal(batches[0].target, scene);
  assert.equal(batches[0].camera, cam);
  assert.equal(copy.visible, false);
  assert.equal(receiver.parent, copy);
  sun.visible = true;
  HDView.prototype.warmNew.call(view, r);
  const on = TIERS[HD.tier].shadow > 0;
  assert.deepEqual(batches.slice(1).map(b => b.shadow), [!on, on]);
  assert.ok(batches.every(b => b.lights.length === 0), 'only the target scene supplies lights');
  assert.equal(r.shadowMap.enabled, false);
  const { getready } = await import('../../src/kit/getready.js');
  const force = HD.force, warming = getready.warming;
  try {
    getready.warming = true;
    const fades = [];
    view.warmFade = (_, list) => fades.push(...list);
    for (const idx of [1, 0, 1]) {
      HD.force = idx;
      const before = batches.length;
      HDView.prototype.warmNew.call(view, r);
      assert.equal(batches.length, before + 1, 'only the active shadow setting under the loading screen');
      assert.equal(batches.at(-1).shadow, idx > 0);
      assert.equal(view.warmShadow, idx > 0);
      assert.equal(r.shadowMap.enabled, false);
    }
    assert.deepEqual(fades, [true, false, true], 'fade shaders match the active lighting');
    view.warmVisibleFirst = true;
    HDView.prototype.warmNew.call(view, r);
    assert.deepEqual(batches.at(-1).parts, [a, instanced], 'defer the hidden subtree');
    assert.equal(copy.visible, false);
    copy.visible = true;
    HDView.prototype.warmNew.call(view, r);
    assert.deepEqual(batches.at(-1).parts, [a, receiver, instanced], 'warm revealed models');
    assert.equal(fades.length, 3, 'transition shaders wait for fadeAhead');
    copy.visible = false;
    getready.warming = false;
    HDView.prototype.warmNew.call(view, r);
    assert.deepEqual(batches.at(-1).parts, [a, receiver, instanced], 'explicit preparation stays exhaustive');
  } finally { HD.force = force; getready.warming = warming; }
  console.log('gs.hd WebGL warm-up batches ok');
}

// A pool with room for instances can remain empty for many opening frames.
// Start its shader only when it has something to draw.
{
  const { HDView } = await import('../../src/kit/hd3d.js');
  const { Mesh, InstancedMesh, Scene, PerspectiveCamera } = await import('three');
  const m = new Mesh(), pool = new InstancedMesh(m.geometry, m.material, 4);
  const view = { scene: new Scene(), cam: new PerspectiveCamera() };
  view.scene.add(pool);
  let builds = 0;
  const r = { getRenderTarget() { return null; }, setRenderTarget() {}, async compileAsync() { builds++; } };
  const warm = now => HDView.prototype.holdNew.call(view, r, false, now);
  pool.count = 0;
  warm(0); warm(16);
  assert.equal(builds, 0);
  assert.equal(view.held.size, 0);
  pool.count = 1;
  warm(32);
  assert.equal(builds, 1);
  assert.ok(view.held.has(pool));
  await Promise.resolve();
  warm(48);
  assert.equal(view.held.size, 0);
  assert.equal(builds, 1);
}

// A card can leave while its background build waits behind another view, and the same view can
// be reused before the queue drains. Only draws from the current generation may warm its shaders.
{
  const { HDView } = await import('../../src/kit/hd3d.js');
  const { Mesh, MeshStandardMaterial, BoxGeometry } = await import('three');
  const { noWait, noWaitFrame } = await import('../../src/kit/nowait.js');
  const makeView = () => {
    const v = new HDView();
    v.scene.add(new Mesh(new BoxGeometry(), new MeshStandardMaterial()));
    return v;
  };
  const a = makeView(), b = makeView(), builds = [], ch = { key: 'test' };
  let resume;
  const r = { gsCompiling: new Promise(resolve => { resume = resolve; }), compileAsync(o, cam, scene) { builds.push(scene.gsView); } };
  const first = a.buildAhead(r, ch, true), second = b.buildAhead(r, ch, true);
  a.free();
  const again = a.buildAhead(r, ch, true);
  resume();
  await Promise.all([first, second, again, r.gsCompiling]);
  assert.deepEqual(builds, [b, a], 'queued work of a freed generation is skipped, other views and reuse still build');
  assert.equal(r.gsBuilding, 0);
  const gate = new Promise(resolve => { resume = resolve; });
  r.compileAsync = () => gate;
  a.free();
  const running = a.buildAhead(r, ch, true);
  await Promise.resolve();
  a.free(); resume();
  await Promise.all([running, r.gsCompiling]);
  assert.equal(a.shSeen.size, 0, 'old completions cannot mark a reused view ready');
  assert.equal(r.gsBuilding, 0);

  // Stand-in for three's per-frame shader queue, including a build that yields inside shader generation.
  const ro = new Map(), drawn = [], noop = () => {}, zero = () => 0;
  let begin, finish;
  const started = new Promise(resolve => { begin = resolve; }), pause = new Promise(resolve => { finish = resolve; });
  const gpu = {
    _compilationPromises: null, _currentRenderBundle: null, _renderObjectDirect: noop,
    _nodes: { get: () => ({}), getCacheKey: zero, nodeBuilderCache: new Map(), getForRenderCacheKey: zero,
      getForRenderAsync() { begin(); return pause; }, updateBefore: noop, updateForRender: noop, updateAfter: noop },
    _objects: { get: o => ro.get(o) }, _geometries: { updateForRender: noop }, _bindings: { updateForRender: noop },
    _pipelines: { getForRender(item) { drawn.push(item.object); } }, shadowMap: {}, info: { memory: { programs: 0 } },
    getRenderTarget: noop, getMRT: noop, getActiveCubeFace: zero, getActiveMipmapLevel: zero,
    _beginPreCompile(state) { this._precompilationState = state; }, _finishPreCompile() { this._precompilationState = null; },
  };
  noWait(gpu);
  const q = gpu.gsNoWait;
  const queue = (v, o) => {
    v._drawR = gpu;
    if (!ro.has(o)) ro.set(o, { object: o, geometry: o.geometry, material: o.material });
    q.begin(true, v);
    try { gpu._renderObjectDirect(o, o.material, {}, v.cam); } finally { q.end(true); }
  };
  const x = a.scene.children.at(-1), y = b.scene.children.at(-1), z = x.clone();
  a.scene.add(z);
  const stop = q.measureOpening();
  queue(a, x); queue(a, z); queue(b, y);
  await started;
  a.free();
  assert.equal(q.list.length, 1, 'only the other card remains queued');
  assert.ok(!Object.hasOwn(ro.get(z), 'dispose'), 'dropping a queued item releases its disposal listener');
  queue(a, z);
  finish(); await gpu.gsCompiling;
  assert.deepEqual(drawn, [y, z], 'a freed in-flight item never reaches bindings or pipelines');
  assert.equal(q.pending + q.has.size + gpu.gsBuilding, 0);
  assert.equal(gpu._precompilationState, null);
  const counts = stop();
  assert.deepEqual([counts.jobs, counts.built, counts.dropped, counts.failed], [4, 2, 2, 0]);
  assert.equal(q.meter, null);

  // A distant scene and its foreground can change the lighting key
  // during the same opening frame. The player still sees the cover.
  {
    const visit = { cam: {}, warmVisibleFirst: true }, n = drawn.length;
    let light = 0;
    gpu._nodes.getCacheKey = () => light;
    q.opening = true;
    queue(visit, x.clone()); await gpu.gsCompiling;
    light++;
    queue(visit, x.clone()); await gpu.gsCompiling;
    assert.equal(drawn.length, n + 2, 'a covered lighting change stays on the sliced build queue');
    noWaitFrame(gpu);
    q.opening = false; light++;
    queue(visit, x.clone()); await gpu.gsCompiling;
    assert.equal(drawn.length, n + 2, 'a new light in live play still draws the whole frame directly');
    gpu._nodes.getCacheKey = zero;
  }

  // A main-view shader for a street batch can wait until one of its
  // copies is in frame. A shadow camera always gets the original draw.
  {
    const { anyStreetCopy } = await import('../../src/kit/city-instances.js');
    const { InstancedMesh, Matrix4, PerspectiveCamera, WebGPUCoordinateSystem } = await import('three');
    const batch = new InstancedMesh(new BoxGeometry(), new MeshStandardMaterial(), 2);
    batch.gsVisibleFrom = anyStreetCopy;
    const matrix = new Matrix4(), cam = new PerspectiveCamera(60, 1, .1, 100);
    cam.coordinateSystem = WebGPUCoordinateSystem; cam.updateProjectionMatrix();
    cam.position.set(768, 0, -512); cam.updateMatrixWorld();
    batch.position.copy(cam.position); batch.updateMatrixWorld();
    batch.setMatrixAt(0, matrix.makeTranslation(-30, 0, -5));
    batch.setMatrixAt(1, matrix.makeTranslation(30, 0, -5));
    const visit = { cam, warmVisibleFirst: true };
    const start = drawn.length;
    queue(visit, batch);
    await gpu.gsCompiling;
    assert.equal(drawn.length, start, 'no shader requested for two copies straddling the view');
    q.begin(false, visit);
    try { gpu._renderObjectDirect(batch, batch.material, {}, cam.clone()); } finally { q.end(false); }
    await gpu.gsCompiling;
    assert.equal(drawn.length, start + 1, 'the caster still draws');
    batch.setMatrixAt(1, matrix.makeTranslation(3, 0, -5));
    queue(visit, batch); await gpu.gsCompiling;
    assert.equal(drawn.length, start + 2, 'a corner of one copy enters the frame');
    batch.setMatrixAt(1, matrix.makeTranslation(0, 0, 3));
    assert.equal(batch.gsVisibleFrom(cam), false, 'a moving copy can leave');
    cam.rotateY(Math.PI); cam.updateMatrixWorld();
    assert.ok(batch.gsVisibleFrom(cam), 'a turn finds the copy again');
    batch.count = 0;
    assert.ok(!batch.gsVisibleFrom(cam), 'ignore stale matrices in empty slots');
    batch.dispose(); batch.geometry.dispose(); batch.material.dispose();
  }

  // Queue telemetry must account for wall time once, even when a direct
  // frame pipeline overlaps the entire drain of 40 queued pipelines.
  const descriptor = Object.getOwnPropertyDescriptor(performance, 'now');
  let ms = 0, n = 0, serial, slot, tail, frame;
  const one = new Promise(r => { slot = r; }), rest = new Promise(r => { tail = r; });
  const next = () => new Promise(resolve => setImmediate(resolve));
  try {
    Object.defineProperty(performance, 'now', { configurable: true, value: () => ms });
    gpu.gsCompiling = new Promise(r => { serial = r; });
    gpu._nodes.getForRenderAsync = () => { ms += .25; };
    gpu._pipelines.getForRender = (_, promises) => promises.push(n++ ? rest : one);
    q.opening = true;
    const finish = q.measureOpening();
    q.sink = [new Promise(r => { frame = r; })];
    noWaitFrame(gpu);
    for (let i = 0; i < 40; i++) queue(a, x.clone());
    ms += 7; serial(); await next();
    assert.equal(n, 40);
    ms += 12; slot(); await next();
    ms += 15; tail(); frame(); await gpu.gsCompiling;
    assert.deepEqual(finish(), {
      inherited: 0, jobs: 40, peakQueued: 40, built: 40, dropped: 0, failed: 0,
      pipelines: 41, framePipelines: 1, peakInFlight: 41, yields: 0, capacityWaits: 1, longestCapacityMs: 12,
      serialMs: 7, buildMs: 10, yieldMs: 0, capacityMs: 12, tailMs: 15,
    });
    gpu._pipelines.getForRender = noop;
    gpu._nodes.getForRenderAsync = async (_, yieldNow) => { ms += 40; const p = yieldNow(); ms += 11; await p; };
    const release = q.measureOpening();
    queue(a, x.clone()); await gpu.gsCompiling;
    const yielded = release();
    assert.deepEqual([yielded.yields, yielded.yieldMs, yielded.buildMs], [1, 11, 40]);
    const abandon = q.measureOpening();
    queue(a, x.clone());
    const left = abandon();
    const newer = q.measureOpening();
    await gpu.gsCompiling;
    assert.equal(left.built, 0, 'late completion cannot mutate a finished snapshot');
    assert.equal(newer().built, 0, 'an old job cannot count towards a later Play');
    assert.equal(q.meter, null);
  } finally {
    if (descriptor) Object.defineProperty(performance, 'now', descriptor); else delete performance.now;
  }
  console.log('gs.hd shader queues handle freed and reused views ok');
}

// Use the pinned Three implementation to catch changes to its internal key format.
{
  const { noWait, NOWAIT } = await import('../../src/kit/nowait.js');
  const { default: RenderObject } = await import('three/src/renderers/common/RenderObject.js');
  const { Mesh, MeshStandardMaterial, BoxGeometry, DoubleSide, Texture } = await import('three');
  const nodes = {
    getCacheKey: () => 11, getCustomProgramCacheKey: m => m.customProgramCacheKey(),
    getForRenderCacheKey: ro => ro.initialCacheKey,
  };
  const r = { _currentSourceMaterial: null, _nodes: nodes, _renderObjectDirect() {}, _pipelines: {}, backend: { isWebGPUBackend: true }, contextNode: { id: 1, version: 0 } };
  noWait(r);
  const geometry = new BoxGeometry();
  const make = (opts, context = 1) => {
    const m = new MeshStandardMaterial(opts);
    return new RenderObject(nodes, {}, r, new Mesh(geometry, m), m, {}, {}, geometry, { stateKey: context }, null);
  };
  const key = ro => nodes.getForRenderCacheKey(ro);
  const a = make({}), b = make({ metalness: 1, roughness: 0, emissiveIntensity: 0, shadowSide: DoubleSide, polygonOffset: true, polygonOffsetFactor: -1 });
  assert.notEqual(a.initialCacheKey, b.initialCacheKey);
  assert.equal(key(a), key(b));
  assert.equal(b.material.metalness, 1);
  assert.equal(b.material.roughness, 0);
  assert.equal(b.getCacheKey(), b.initialCacheKey, 'real material and pipeline keys stay intact');
  for (const c of [make({ map: new Texture() }), make({ side: DoubleSide }), make({ vertexColors: true }), make({}, 2)]) {
    assert.notEqual(key(a), key(c), 'shader switches and render contexts stay distinct');
  }
  const own = make({});
  own.material.customProgramCacheKey = () => 'pool-specific';
  own.initialCacheKey = own.getCacheKey();
  assert.equal(key(own), own.initialCacheKey);
  b.material.vertexColors = true;
  assert.equal(key(a), key(b), 'disposal keeps the original builder key');

  // A few of Solis Bay's big lit materials differ only in an unused UV and
  // how slim.js stores normals. The GPU still gets each mesh's exact layout.
  const { BufferAttribute } = await import('three');
  const air = ({ packed = false, uv = true, mapped = false, look = '|gsair', extra = false, morph = false, custom = false } = {}) => {
    const g = new BoxGeometry(), count = g.attributes.position.count;
    g.setAttribute('color', new BufferAttribute(new Float32Array(count * 3), 3));
    if (packed) g.setAttribute('normal', new BufferAttribute(new Int8Array(count * 3), 3, true));
    if (!uv) g.deleteAttribute('uv');
    if (extra) g.setAttribute('mask', new BufferAttribute(new Float32Array(count), 1));
    if (morph) g.morphAttributes.position = [g.attributes.position.clone()];
    const m = new MeshStandardMaterial({ vertexColors: true, map: mapped ? new Texture() : null });
    m.userData.gsLooks = ['air'];
    if (custom) m.setupPosition = () => {};
    m.customProgramCacheKey = function () { return this.onBeforeCompile.toString() + look; };
    return new RenderObject(nodes, {}, r, new Mesh(g, m), m, {}, {}, g, { stateKey: 1 }, null);
  };
  const full = air(), packed = air({ packed: true, uv: false });
  assert.equal(key(full), key(packed), 'the same float normals reach an untextured colour shader');
  assert.notEqual(full.initialCacheKey, packed.initialCacheKey, 'the pipeline still sees the real layout');
  assert.ok(full.geometry.attributes.uv && !packed.geometry.attributes.uv);
  assert.equal(packed.geometry.attributes.normal.normalized, true);
  assert.equal(packed.getCacheKey(), packed.initialCacheKey);
  for (const opts of [{ mapped: true }, { look: '|gscarglass|gsair' }, { look: '|gsMerged7|gsair' }, { extra: true }, { morph: true }, { custom: true }])
    assert.notEqual(key(air(opts)), key(air({ ...opts, uv: false })), 'maps, other looks and nonstandard layouts stay distinct');
  assert.notEqual(key(air({ look: '|gsMerged1|gsair' })), key(air({ look: '|gsMerged2|gsair' })), 'each pool still has its own built state');
  NOWAIT.shareAir = false;
  assert.notEqual(key(air()), key(air({ packed: true, uv: false })), 'when off, new builders key on the full layout');
  assert.equal(key(full), key(packed), 'old layouts keep their disposal keys');
  NOWAIT.shareAir = true;
}

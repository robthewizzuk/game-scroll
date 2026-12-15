// Kit test part "loading": node scripts/kit-test.mjs loading   (every part: npm run kit-test)
import assert from 'node:assert/strict';

// loading without holding the feed still (src/kit/slices.js): pause() lets a frame go by once a pass has
// used its share, need() waits for a worker's answer, later() keeps the card waiting for work left behind
{
  const slices = await import('../../src/kit/slices.js');
  const busy = ms => { const t = performance.now(); while (performance.now() - t < ms); };
  const seen = []; slices.onPass(x => seen.push(x));
  // outside a card's making, builders just build
  slices.pause('Models'); assert.equal(slices.need('Models', 'k', () => Promise.resolve(1)), undefined, 'need: nothing to wait for outside a pass');
  assert.equal(slices.later(Promise.resolve()), false, 'later: not taken on outside a pass'); assert.equal(slices.loading(), false);
  // a pass: the first heavy build always goes ahead; once the share is spent the next one waits for a frame
  const card = {}; slices.begin(card, 5); assert.equal(slices.loading(), true);
  slices.pause('Models'); busy(8); slices.built();
  let t = null; try { slices.pause('Textures'); } catch (e) { t = e; }
  assert.ok(t?.kitLoading instanceof Promise && t.what === 'Textures' && t.name === 'StillLoading', 'pause: the share is spent, so the next build waits (as a library that is not in yet does)');
  assert.equal(slices.end(card, false), null); assert.equal(slices.loading(), false);
  await t.kitLoading;
  // the next pass: the game's own code takes a moment to get back here (12 ms), so the pass builds at
  // least that long before it waits again: loading in passes never costs twice the work
  // (a short build then a long one, so a busy test machine that stalls the test for a moment doesn't change the answer)
  slices.begin(card, 5); busy(12); slices.pause('Models'); busy(3); slices.built(); slices.pause('Models'); busy(40); slices.built();
  t = null; try { slices.pause('Models'); } catch (e) { t = e; } assert.ok(t?.kitLoading, 'pause: a pass builds at least as long as the game\'s own code ran, then waits');
  slices.end(card, false);
  assert.ok(seen.length === 2 && seen[1].built === 2 && seen[1].own >= 11 && seen[1].own < 30 && seen[1].ms >= 54 && !seen[1].off && seen[1].card === card, 'the pass is reported: ' + JSON.stringify({ ...seen[1], card: 0 }));
  // a build inside another build (a prop that needs a material) never stops: the outer one has to finish
  slices.begin(card, 5); slices.pause('Models'); busy(20); slices.pause('Textures'); busy(20); slices.built(); slices.pause('Textures'); slices.built(); slices.built();
  t = null; try { slices.pause('Models'); } catch (e) { t = e; } assert.ok(t?.kitLoading, 'pause: a build inside a build goes ahead, and the next one outside waits');
  slices.end(card, false);
  // a game whose own code is the slow part (40 ms before it asks the kit for anything heavy): stopping
  // would mean running that again every pass, so it is made in one go from there
  slices.begin(card, 5); busy(40); slices.pause('Models'); busy(8); slices.built(); slices.pause('Models'); busy(8); slices.built(); slices.pause('Models'); slices.built();
  assert.equal(slices.need('Models', 'slow', () => new Promise(() => {})), undefined, 'need: no waiting either once the card is made in one go');
  assert.equal(slices.end(card, true), null); assert.ok(seen[seen.length - 1].off && seen[seen.length - 1].made, 'a pass with 40 ms of the game\'s own code is not stopped');
  // a whole pass (not on a fresh copy of the game: nothing of it may be left half made): never stopped
  const cw = {}; slices.begin(cw, 5, true); slices.pause('Models'); busy(8); slices.built(); slices.pause('Models'); slices.built();
  assert.equal(slices.need('Models', 'whole', () => new Promise(() => {})), undefined, 'need: a whole pass does not wait');
  assert.equal(slices.later(Promise.resolve()), true, 'later: a whole pass still leaves work with the workers'); await slices.end(cw, true);
  // need(): waits for the answer, hands it over on the next pass, gives up on a job that failed
  const c2 = {}; let give; const answer = new Promise(r => { give = r; });
  slices.begin(c2); t = null; try { slices.need('Models', 'a', () => answer); } catch (e) { t = e; } slices.end(c2, false);
  assert.ok(t?.kitLoading && t.what === 'Models', 'need: the card waits for the worker'); give(42); await t.kitLoading;
  slices.begin(c2); assert.equal(slices.need('Models', 'a', () => { throw new Error('asked twice'); }), 42, 'need: the answer is there on the next pass');
  t = null; try { slices.need('Models', 'b', () => Promise.reject(new Error('worker'))); } catch (e) { t = e; } slices.end(c2, false); await t.kitLoading;
  slices.begin(c2); assert.equal(slices.need('Models', 'a', null), 42); assert.equal(slices.need('Models', 'b', () => Promise.resolve(1)), undefined, 'need: a job that failed is made here');
  assert.equal(slices.need('Models', 'c', () => null), undefined, 'need: no worker for it, made here'); slices.end(c2, true);
  // a game that asks for something different every pass must not wait for ever
  const c3 = {}; slices.begin(c3); t = null; try { slices.need('Path map', 'level-1', () => Promise.resolve('one')); } catch (e) { t = e; } slices.end(c3, false); await t.kitLoading;
  slices.begin(c3); assert.equal(slices.need('Path map', 'level-2', () => { throw new Error('should not start'); }), undefined, 'need: last pass\'s answer was not wanted again, so no more waiting for that name');
  assert.equal(slices.need('Path map', 'level-3', () => Promise.resolve('x')), undefined); slices.end(c3, true);
  // later(): the card is told to wait until the work left behind is in
  const c4 = {}; let finish; const work = new Promise(r => { finish = r; });
  slices.begin(c4); assert.equal(slices.later(work), true); const wait = slices.end(c4, true);
  assert.ok(wait instanceof Promise, 'later: the game is made, but the card waits'); let settled = false; wait.then(() => { settled = true; });
  await new Promise(r => setTimeout(r, 5)); assert.equal(settled, false); finish(); await wait;
  slices.begin(c4); assert.equal(slices.end(c4, true), null, 'nothing left to wait for');
  slices.onPass(null);
  // the number work itself (surface-math.js): unit normals, flat where the height is flat, and the rougher small copies
  const { surfaceMath } = await import('../../src/kit/surface-math.js');
  const S = 16, hd = new Uint8ClampedArray(S * S * 4), rd = new Uint8ClampedArray(S * S * 4).fill(51);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) hd[(y * S + x) * 4] = x < 8 ? 0 : 255;   // a step up half way across
  const m = surfaceMath(hd, rd, S, 2);
  let unit = true; for (let i = 0; i < S * S; i++) unit &&= Math.abs(Math.hypot(m.nf[i * 3], m.nf[i * 3 + 1], m.nf[i * 3 + 2]) - 1) < 1e-5;
  assert.ok(unit && m.nf[(3 * S + 3) * 3 + 2] === 1 && m.nf[(3 * S + 8) * 3] < -.9 && m.out[(3 * S + 3) * 4 + 2] === 255, 'surfaceMath: unit normals, flat on the flat, leaning at the step');
  assert.ok(m.mips.length === 4 && m.mips[0].length === 8 * 8 * 4 && m.mips[3].length === 4, 'surfaceMath: a smaller roughness copy for each halving');
  const flat = m.mips[0][(3 * 8 + 2) * 4], edge = m.mips[0][(3 * 8 + 4) * 4];
  assert.ok(flat >= 51 && flat <= 54 && edge > flat + 10, 'surfaceMath: the small copies are rougher only where the bumps under them disagree (' + flat + ' on the flat, ' + edge + ' at the step)');
  assert.equal(surfaceMath(new Uint8ClampedArray(12 * 12 * 4), new Uint8ClampedArray(12 * 12 * 4), 12, 2).mips, null, 'surfaceMath: no small copies for a size that does not halve evenly');
  for (const size of [1, 2, 3, 8, 12, 16, 64, 128, 512]) {
    const h = new Uint8ClampedArray(size * size * 4), rough = h.slice();
    for (let i = 0; i < h.length; i++) { h[i] = (i * 9181 + (i >> 5)) & 255; rough[i] = (i * i + (i >> 1)) & 255; }
    for (const strength of [.37, 3.2]) {
      const { out, mips } = surfaceMath(h, rough, size, strength);
      assert.deepEqual(surfaceMath(h, rough, size, strength, true), { out, mips }, 'compact maps match all levels at ' + size);
    }
  }
  // a recipe painted as plain numbers (what the worker runs) repeats exactly and changes with the seed
  const { paintRecipe } = await import('../../src/kit/models/recipe-paint.js'), { JS } = await import('../../src/kit/models/ops.js'), { RECIPES, lookK } = await import('../../src/kit/models/recipes.js');
  const K = lookK(RECIPES.planks, RECIPES.planks.look, JS);
  const p1 = paintRecipe('planks', K, 32, 0), p2 = paintRecipe('planks', K, 32, 0), p3 = paintRecipe('planks', K, 32, 9);
  assert.ok(p1.col.length === 32 * 32 * 4 && p1.col.every((v, i) => v === p2.col[i]) && p1.h.some((v, i) => v !== p3.h[i]) && p1.m.every((v, i) => i % 4 === 3 ? v === 255 : v === 0), 'paintRecipe: the same every time, another pattern for another seed');
  const Kr = lookK(RECIPES.runes, RECIPES.runes.look, JS), pr = paintRecipe('runes', Kr, 32, 0);
  assert.ok(pr.e && pr.e.length === 32 * 32 * 4 && pr.e.some((v, i) => i % 4 !== 3 && v > 0), 'paintRecipe: runes recipe outputs emissive pixel buffer');
  // a sculpt as plain arrays (what the worker runs) is the mesh gs.models.sculpt gives
  const { sculptArrays, sculptAnyArrays } = await import('../../src/kit/models/sculpt-arrays.js'), { sculpt } = await import('../../src/kit/models/sculpt.js');
  const sh = [{ ball: .3 }, { ball: .2, at: [.3, 0, 0] }], arr = sculptArrays(sh, { res: 16 }), geo = sculpt(sh, { res: 16 });
  assert.ok(arr.P.length === geo.attributes.position.array.length && arr.P.every((v, i) => v === geo.attributes.position.array[i]) && arr.I.length === geo.index.count && arr.C === null, 'sculptArrays: the same mesh as sculpt()');
  const mSh = [{ box: [.2, .2, .2], slot: 0 }, { extrude: [[0, 0], [.2, .1], [0, .3], [-.2, .1]], depth: .02, slot: 1 }];
  const mArr = sculptAnyArrays(mSh, { res: 16 }), mGrp = sculpt(mSh, { res: 16 });
  assert.ok(mArr.multi && mArr.parts.length === 2 && mGrp.children.length === 2 && mArr.parts[1].P.length === mGrp.children[1].geometry.attributes.position.array.length, 'sculptAnyArrays: multi-slot matches sculpt()');
  // a rigid ball with uv: [around, along] keeps its own wrap-round coordinates, that many repeats (stripes meet at its poles)
  const uvU = sculptAnyArrays([{ rigid: true, ball: .3, slot: 0, uv: [8, 2] }], { uvTile: .25 }).parts[0].U, us = uvU.filter((_, i) => i % 2 === 0), vs = uvU.filter((_, i) => i % 2);
  assert.ok(Math.max(...us) >= 8 && Math.min(...us) <= 0 && Math.max(...us) < 9 && Math.max(...vs) === 2 && Math.min(...vs) === 0,   // (the poles' points sit half a step out)
    'sculpt: a rigid part\'s uv option repeats its own coordinates');
  // the workers' line (jobs.js): what a loading card waits for goes ahead of sounds, and sounds never hold every worker
  {
    const { pool } = await import('../../src/kit/jobs.js'), had = globalThis.Worker; globalThis.Worker = function () {};   // (a pool is off where there are no workers at all)
    const made = [], began = [], P = pool(() => { const w = { now: null, postMessage(m) { w.now = m; began.push(m.kind + m.data); } }; made.push(w); return w; }, () => 3), done = [];
    const answer = w => { const m = w.now; w.now = null; w.onmessage({ data: { id: m.id, r: m.kind } }); return m.kind + m.data; };
    const run = (kind, n) => P.run(kind, n).then(() => done.push(kind + n));
    for (let i = 0; i < 6; i++) run('sound', i);
    assert.ok(made.length === 2 && made.every(w => w.now.kind === 'sound'), 'sounds take every worker but one: ' + made.length + ' of 3 busy');
    run('surface', 0); run('recipe', 1); run('surface', 2);
    assert.ok(made.length === 3 && made[2].now.kind === 'surface' && made[2].now.data === 0, 'a texture asked for behind six sounds starts at once, on the worker kept free');
    assert.equal(answer(made[0]), 'sound0'); assert.ok(made[0].now.kind === 'recipe', 'a worker a sound leaves takes what a card waits for, not the next sound');
    assert.equal(answer(made[2]), 'surface0'); assert.ok(made[2].now.kind === 'surface' && made[2].now.data === 2);
    answer(made[0]); answer(made[2]);
    assert.ok(made.filter(w => w.now?.kind === 'sound').length === 2, 'with nothing else waiting the sounds go on, two at a time');
    for (let n = 0; n < 8; n++) for (const w of made) if (w.now) answer(w);
    await new Promise(r => setTimeout(r, 0));
    assert.ok(done.length === 9 && P.stats.done === 9 && began.filter(k => k.startsWith('sound')).map(k => +k.slice(5)).every((n, i) => n === i), 'every job is answered, the sounds begun in their own order: ' + began.join(' '));
    // idle workers are let go soon after; held (gs.models.generate.make: more things to come), up to so many stay a while
    const mine = [], Q = pool(() => { const w = { postMessage(m) { w.now = m; }, terminate() { w.gone = true; } }; mine.push(w); return w; }, () => 3, 20);
    const wait = ms => new Promise(r => setTimeout(r, ms)), round = async () => { const p = [0, 1, 2].map(() => Q.run('surface', 0)); for (const w of mine) if (w.now && !w.gone) { const m = w.now; w.now = null; w.onmessage({ data: { id: m.id, r: 1 } }); } await Promise.all(p); };
    await round(); await wait(60);
    assert.ok(Q.stats.workers === 0 && mine.length === 3 && mine.every(w => w.gone), 'three workers, all let go soon after their last job');
    Q.hold(150, 2); await round(); await wait(60);
    assert.ok(Q.stats.workers === 2 && mine.length === 6 && mine.filter(w => !w.gone).length === 2, 'held: two of them kept past the usual wait: ' + Q.stats.workers);
    await round();
    assert.equal(mine.length, 7, 'and the next things use those two, starting only one more');
    await wait(200);
    assert.ok(Q.stats.workers === 0 && mine.every(w => w.gone), 'and once the hold is over they go too');
    globalThis.Worker = had;
  }
  // what a phone keeps of people and creatures is thrown away when their sculptor changes, and only then: a build's number for
  // it (vite.config.js sculptVersions) is of the sculptor's own files as written, not of the minifier's text for the whole chunk
  {
    const { sculptVersions } = await import('../../vite.config.js'), { readFileSync } = await import('node:fs'), read = f => readFileSync(f, 'utf8');
    const now = sculptVersions(), plus = name => sculptVersions(f => read(f) + (f.endsWith(name) ? '\n// a line more' : '')), V = v => JSON.parse(v.__GS_SCULPT_HUMAN__), C = v => JSON.parse(v.__GS_SCULPT_CREATURE__);
    assert.ok(/^[0-9a-f]{16}$/.test(V(now)) && /^[0-9a-f]{16}$/.test(C(now)) && V(now) !== C(now), 'a number each for people and creatures: ' + V(now) + ', ' + C(now));
    assert.deepEqual(sculptVersions(), now, 'the same from the same files');
    const math = plus('models/sculpt-math.js');
    assert.ok(V(math) !== V(now) && C(math) !== C(now), 'the numerical reference is part of both sculpt caches');
    for (const other of ['models/wear.js', 'models/human.js', 'kit/hd3d.js', 'src/main.js']) assert.deepEqual(plus(other), now, 'code that sculpts nothing leaves what is kept alone: ' + other);
    assert.ok(V(plus('models/human-head.js')) !== V(now) && V(plus('models/human-paint.js')) !== V(now) && V(plus('models/field.js')) !== V(now), 'a change to how a head is shaped, a face painted or a surface found: people are made again');
    assert.ok(C(plus('models/creature-shapes.js')) !== C(now) && V(plus('models/creature-shapes.js')) === V(now), 'a change to creatures alone leaves people kept');
  }
  console.log('loading: pause, need and later; a surface\'s number work, a recipe and a sculpt as plain arrays; textures ahead of sounds in the workers\' line; what is kept of people outlives a build that changed nothing of them ok');
}

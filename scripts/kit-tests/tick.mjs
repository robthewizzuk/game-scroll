// Kit test part "tick": node scripts/kit-test.mjs tick   (every part: npm run kit-test)
import assert from 'node:assert/strict';
const { Physics, loadPhysics } = await import('../../src/kit/physics.js'); await loadPhysics();   // 2D physics, loaded as the app loads it before a game runs

// fixed game tick: the same updates at 30, 60, 90 and 120 fps; alpha between ticks; physics draws smoothly
{
  const T = await import('../../src/kit/tick.js'), { ownedBy } = await import('../../src/kit/cleanup.js');
  assert.equal(T.tickRate({ tick: true }), 60); assert.equal(T.tickRate({}), 0); assert.equal(T.tickRate({ tick: 5 }), 0);
  const run = fps => { const card = {}; T.resetTicks(card); const xs = []; let x = 0, v = 0;
    for (let f = 0; f < fps * 2; f++) T.runTicks(card, 60, 1 / fps, h => { v += 900 * h; x += v * h; xs.push(x); });
    return xs; };
  const a = run(60), b = run(120), c = run(30), d = run(90);
  assert.equal(a.length, 120); assert.deepEqual(b, a, '120 fps runs the same ticks as 60'); assert.deepEqual(c, a, '30 fps too'); assert.deepEqual(d.slice(0, 119), a.slice(0, 119), '90 fps too');
  { const card = {}; T.resetTicks(card); let k = 0; for (let f = 0; f < 50; f++) k += T.runTicks(card, 60, (1 + (f % 2 ? .2 : -.2)) / 60, () => {}, 1 / 60);
    assert.equal(k, 50, 'a 60 fps game on a 60 tick runs one update a frame, early or late'); assert.equal(T.tick.alpha, 1, 'and shows the newest tick'); }
  { const card = {}; T.resetTicks(card); T.runTicks(card, 60, 1 / 120, () => {}); assert.ok(Math.abs(T.tick.alpha - .5) < 1e-6, 'half a tick: alpha .5');
    assert.equal(T.tick.mix(10, 20), 15); assert.ok(Math.abs(T.tick.turn(3, -3) - Math.PI) < .05, 'turn goes the short way');
    let n = 0; T.runTicks(card, 60, 1, () => n++); assert.equal(n, T.MAX_STEPS, 'a long hitch runs at most MAX_STEPS'); }
  { const card = {}; T.resetTicks(card); T.runTicks(card, 0, .016, h => assert.equal(h, .016)); assert.equal(T.tick.alpha, 1); assert.equal(T.tick.on, false); }
  { const card = {}; const p = new Physics({ gravity: 900 }); const ball = p.circle(50, 0, 5);
    T.resetTicks(card); T.runTicks(card, 60, 1 / 60, h => p.step(h)); T.runTicks(card, 60, 1 / 120, h => p.step(h));
    assert.ok(ball.sy > ball._was.y && ball.sy < ball.y, 'Physics sy is between the last two ticks'); }
  { let blended = null; const card = {}; const o = { blend(a) { blended = a; } };
    ownedBy(card, () => T.onBlend(o)); T.resetTicks(card); T.runTicks(card, 60, 1.5 / 60, () => {}); T.beforeDraw(card, 60);
    assert.ok(Math.abs(blended - .5) < 1e-6, 'blend hooks get alpha'); }
  // one slow-motion clock: update(dt) gets world time, eased in and out; real time stays real; replays slow tick for tick
  { const card = {}; T.resetTicks(card); const ks = [], hs = []; let world = 0;
    T.runTicks(card, 60, 1 / 60, () => {});
    const s = T.tick.slow(.25, { for: 1 });
    for (let f = 0; f < 120; f++) T.runTicks(card, 60, 1 / 60, h => { world += h; hs.push(h); ks.push(T.tick.scale); assert.equal(T.tick.real, 1 / 60, 'real time stays real'); });
    assert.equal(hs.length, 120, 'still 60 ticks a second in slow motion');
    assert.ok(ks[0] > .9 && Math.abs(ks[30] - .25) < 1e-9 && ks[119] === 1, 'eased in, held at a quarter, eased back out');
    for (let i = 1; i < 15; i++) assert.ok(ks[i] <= ks[i - 1], 'easing in only slows');
    assert.ok(world > .95 && world < 1.2, 'two real seconds, one of them slowed to a quarter, were about 1.1 s of world time: ' + world.toFixed(3));
    assert.equal(s.on, false, 'a slow with an end is gone once it has eased out'); assert.equal(T.tick.slowed, false);
    // the same run again, from the same start: the same world steps (replays)
    const again = []; T.resetTicks(card); T.runTicks(card, 60, 1 / 60, () => {}); T.tick.slow(.25, { for: 1 });
    for (let f = 0; f < 120; f++) T.runTicks(card, 60, 1 / 60, h => again.push(h));
    assert.deepEqual(again, hs, 'slow motion replays exactly');
    // the slowest wins; end() eases out from where it had got to; a hit-stop holds the world still
    T.resetTicks(card); const a = T.tick.slow(.5), b = T.tick.slow(.2, { in: 0 });
    T.runTicks(card, 60, 1 / 60, () => {}); assert.ok(Math.abs(T.tick.scale - .2) < 1e-9, 'the slowest of two wins');
    b.end(); for (let f = 0; f < 40; f++) T.runTicks(card, 60, 1 / 60, () => {}); assert.equal(b.on, false); assert.ok(Math.abs(T.tick.scale - .5) < 1e-9, 'the other one holds');
    a.end(); for (let f = 0; f < 40; f++) T.runTicks(card, 60, 1 / 60, () => {}); assert.equal(T.tick.scale, 1);
    T.tick.slow(0, { for: .05, in: 0, out: 0 }); let still = 0; for (let f = 0; f < 6; f++) T.runTicks(card, 60, 1 / 60, h => { if (h === 0) still++; });
    assert.equal(still, 3, 'a hit-stop of .05 s holds three ticks'); assert.equal(T.tick.scale, 1);
    // a game without a fixed tick slows its one update a frame the same way; a new round is back at full speed
    T.tick.slow(.5, { in: 0 }); T.runTicks(card, 0, .02, h => assert.ok(Math.abs(h - .01) < 1e-9, 'half of .02 s'));
    T.resetTicks(card); assert.equal(T.tick.scale, 1); assert.equal(T.tick.slowed, false);
    // physics slowed by the clock moves less, in smaller steps (not fewer)
    const p = new Physics({ gravity: 900 }), ball = p.circle(50, 0, 5); T.tick.slow(.25, { in: 0 });
    for (let f = 0; f < 30; f++) T.runTicks(card, 60, 1 / 60, h => p.step(h));
    const slowY = ball.y; const p2 = new Physics({ gravity: 900 }), b2 = p2.circle(50, 0, 5); for (let f = 0; f < 30; f++) p2.step(1 / 60);
    assert.ok(slowY > 0 && slowY < b2.y * .1, 'a falling ball at a quarter speed falls a sixteenth as far: ' + slowY.toFixed(1) + ' of ' + b2.y.toFixed(1));
    // a fight slowed by the clock: a jab takes four times the real ticks to land at a quarter speed (gs.fight counts its frames in dt)
    const { Melee } = await import('../../src/kit/fight.js');
    const landIn = k => { T.resetTicks(card); if (k < 1) T.tick.slow(k, { in: 0 }); const a = new Melee({ x: 0, y: 0, z: 0, yaw: 0 }), b = new Melee({ x: 0, y: 0, z: .9, yaw: Math.PI }); a.attack('light');
      for (let n = 1; n < 400; n++) { let hit = false; T.runTicks(card, 60, 1 / 60, h => { b.update(h, [a]); hit = a.update(h, [b]).length > 0; }); if (hit) return n; } return 0; };
    const full = landIn(1), quarter = landIn(.25);
    assert.ok(full > 0 && Math.abs(quarter - full * 4) <= 3, 'a jab lands in ' + full + ' ticks, and in ' + quarter + ' at a quarter speed');
    // kits that follow it (sound) hear it change, and back
    const heard = []; const off = T.onScale(k => heard.push(k)); T.resetTicks(card); T.tick.slow(.3, { in: 0, for: 1 / 60, out: 0 });
    T.runTicks(card, 60, 1 / 60, () => {}); T.runTicks(card, 60, 1 / 60, () => {}); T.runTicks(card, 60, 1 / 60, () => {}); off();
    assert.ok(heard.some(k => Math.abs(k - .3) < 1e-9) && heard.at(-1) === 1, 'the sound is told: ' + heard);
  }
  console.log('gs.tick ok');
}

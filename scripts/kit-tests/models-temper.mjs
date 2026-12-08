// Kit test part "models-temper": node scripts/kit-test.mjs models-temper   (every part: npm run kit-test)
import assert from 'node:assert/strict';

// a temper of one's own (gs.manner: rig.manner.temper): how a person walks, fidgets, gestures and breathes, and which habits they take up in a city
{
  const { Manner, temperOf, TRAITS } = await import('../../src/kit/manner.js'), { Idle } = await import('../../src/kit/models/human-idle.js');
  const { habitsOf } = await import('../../src/kit/city-life.js');

  // ---- from a seed, the same every time; without one, everybody's middle (two people made alike walk alike)
  const a = temperOf(5), b = temperOf(5), c = temperOf(6);
  assert.deepEqual(a, b, 'the same seed, the same temper');
  assert.ok(TRAITS.some(k => a[k] !== c[k]) && TRAITS.every(k => a[k] >= 0 && a[k] <= 1), 'another seed, another temper, each trait 0..1');
  assert.ok(TRAITS.every(k => temperOf(null)[k] === .5), 'no seed: the middle');
  const many = Array.from({ length: 3000 }, (_, i) => temperOf(i)), mean = k => many.reduce((s, t) => s + t[k], 0) / many.length, wide = many.filter(t => Math.abs(t.outgoing - .5) > .3).length / many.length;
  assert.ok(TRAITS.every(k => Math.abs(mean(k) - .5) < .02) && wide > .05 && wide < .3, `most people near the middle, a few far out (${(wide * 100).toFixed(0)}% far out on outgoing)`);

  // ---- the walk: an outgoing person swings the arms wider and walks more upright with the head up, a nervy one less, shoulders up
  const rig = { parts: {}, topW: 0 }, m = o => { const x = new Manner(rig, null, { seed: 1 }); x.temper = { ...temperOf(null), ...o }; return x; }, mid = m({});
  const out = m({ outgoing: 1, nervy: .5 }), shy = m({ outgoing: 0, nervy: 1 });
  assert.ok(out.own.arm > mid.own.arm * 1.15 && shy.own.arm < mid.own.arm * .85, `arm swing: outgoing ${(out.own.arm / mid.own.arm).toFixed(2)}x, nervy and shy ${(shy.own.arm / mid.own.arm).toFixed(2)}x`);
  assert.ok(out.own.lean < mid.own.lean && out.own.head < mid.own.head && shy.own.sh > mid.own.sh + .03 && shy.own.head > mid.own.head, 'more upright and the head up; or the shoulders up and the head down');
  assert.ok(m({ tidy: 1 }).wander < .7 && m({ nervy: 1, tidy: 0 }).wander > 1.2, 'a tidy person\'s strides wander less, a nervy one\'s more');
  { const x = new Manner(rig, null, { seed: 1 }), was = { ...x.temper }; x.temper = { nervy: .9 }; assert.ok(x.temper.nervy === .9 && x.temper.outgoing === was.outgoing && x.temper.warm === was.warm, 'setting one trait keeps the rest'); }
  // (a person's rig run with a temper set: everything stays a number, and the temper is what was set, not lost to the stride's own timing)
  { const { skeleton } = await import('../../src/kit/models/human.js'), p = skeleton({ look: 'real', seed: 5 }); p.rig.manner.temper = { outgoing: 1, nervy: 0 };
    p.rig.play('idle', { fade: 0 }); for (let i = 0; i < 40; i++) p.rig.update(1 / 30, { speed: i < 20 ? 1.3 : 0 }); p.updateMatrixWorld(true);
    const h = p.bones.head.getWorldPosition(new (await import('three')).Vector3());
    assert.ok(Number.isFinite(h.y) && h.y > 1.3 && p.rig.manner.temper.outgoing === 1, `a person walked and stood with a temper set: the head at ${h.y}`); }
  assert.ok(new Manner(rig, null, {}).own.arm === new Manner(rig, null, {}).base.arm, 'without a seed the walk is the body\'s alone');

  // ---- standing: a nervy person fidgets about twice as often as a calm one, quicker, and touches and swallows more; their gestures are quicker
  const { Object3D } = await import('three');
  const idleOf = o => { const r = { manner: m(o), state: 'idle', topOn: false, topW: 0 }, I = new Idle(new Object3D(), r); I.handsBusy = 0; return I; };
  const count = o => { const I = idleOf(o), seen = {}; for (let i = 0; i < 4000; i++) { I.fidget(); seen[I.cur.name] = (seen[I.cur.name] || 0) + 1; } return seen; };
  const N = count({ nervy: 1, outgoing: .5 }), C = count({ nervy: 0, outgoing: .5 }), O = count({ outgoing: 1, curious: 1 }), Q = count({ outgoing: 0, curious: 0 });
  assert.ok(N.hand > C.hand * 2 && N.swallow > C.swallow * 1.8, `a nervy person's hands and swallows: ${N.hand}, ${N.swallow} to a calm one's ${C.hand}, ${C.swallow}`);
  assert.ok(O.look > Q.look * 2 && Q.down > O.down * 3, `an outgoing, curious person looks about (${O.look} to ${Q.look}), a quiet one looks down (${Q.down} to ${O.down})`);
  const gap = o => { const I = idleOf(o); I.every = 6; let n = 0, was = null; for (let i = 0; i < 60 * 600; i++) { I.pose(1 / 60, {}, 0, true, false); if (I.cur && I.cur !== was) n++; was = I.cur; } return n; };
  const fn = gap({ nervy: 1, tidy: .5 }), fc = gap({ nervy: 0, tidy: 1 });
  assert.ok(fn > fc * 2, `fidgets in ten minutes: ${fn} nervy, ${fc} calm and tidy`);
  assert.ok(idleOf({ nervy: 1, outgoing: 1 }).slow < .85 && idleOf({ nervy: 0, outgoing: 0 }).slow > 1.15, 'a nervy, outgoing person\'s gestures quick, a calm quiet one\'s slow');

  // ---- breathing: 15 a minute at rest in the middle, quicker in a nervy person, slower in a calm one
  const { Breath } = await import('../../src/kit/models/human-life.js');
  const rate = o => { const B = { chest: new Object3D(), belly: new Object3D(), hips: new Object3D() }, br = new Breath(B, {}); br.manner = m(o); for (let i = 0; i < 600; i++) br.step(1 / 60); return br.rate * 60; };
  const rn = rate({ nervy: 1, tidy: .5 }), rm = rate({}), rc = rate({ nervy: 0, tidy: 1 });
  assert.ok(Math.abs(rm - 15) < .2 && rn > 17 && rn < 19 && rc > 11.5 && rc < 13, `breaths a minute: ${rn.toFixed(1)} nervy, ${rm.toFixed(1)} middle, ${rc.toFixed(1)} calm`);

  // ---- a city's people: their temper with their habits (the same person the same each time), the shy and nervy with their hands put away
  const H = Array.from({ length: 4000 }, (_, i) => habitsOf({ id: i, kind: 0, h: 1 })), share = (l, f) => l.filter(f).length / Math.max(1, l.length);
  assert.deepEqual(habitsOf({ id: 9 }).temper, H[9].temper, 'the same person, the same temper');
  const nervy = H.filter(h => !h.thing && h.temper.nervy > .65), calm = H.filter(h => !h.thing && h.temper.nervy < .35), away = h => h.stand && /pocket|cross/.test(h.stand.name);
  assert.ok(share(nervy, away) > share(calm, away) + .12, `hands in pockets or arms folded: ${(share(nervy, away) * 100).toFixed(0)}% of nervy people, ${(share(calm, away) * 100).toFixed(0)}% of calm ones`);
  const loud = H.filter(h => !h.thing && h.temper.outgoing > .65), quiet = H.filter(h => !h.thing && h.temper.outgoing < .35), hips = h => h.stand?.name === 'hips';
  assert.ok(share(loud, hips) > share(quiet, hips) * 2, `hands on hips: ${(share(loud, hips) * 100).toFixed(0)}% of outgoing people, ${(share(quiet, hips) * 100).toFixed(0)}% of quiet ones`);
  console.log('gs.manner: a temper of one\'s own (from the seed; the walk wider or smaller, steadier or not; fidgets more or less often and which; quicker gestures; breathing; a city person\'s habits by it) ok');
}

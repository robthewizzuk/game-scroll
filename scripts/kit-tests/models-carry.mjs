// Kit test part "models-carry": node scripts/kit-test.mjs models-carry   (every part: npm run kit-test)
import assert from 'node:assert/strict';

// ways of standing with the hands busy (human-idle.js gestures pocket, pockets, phone, cup, cross) and things to carry (carried.js), and
// each of a city's people with their own habits (city-life.js habitsOf)
{
  const { skeleton } = await import('../../src/kit/models/human.js'), { Idle } = await import('../../src/kit/models/human-idle.js'), T = await import('three');
  const { CARRIED, carried, hang } = await import('../../src/kit/models/carried.js'), { habitsOf } = await import('../../src/kit/city-life.js');

  // ---- where the hands go: a person standing, a gesture held for three seconds (the wrists in the person's own frame, metres)
  const stand = (g, side) => {
    const p = skeleton({ look: 'real', seed: 5 }), I = new Idle(p, p.rig), F = []; p.rig.steps = false; I.on = false; p.rig.idle = I; p.fingers = o => F.push(o);
    p.rig.play('idle', { fade: 0 }); if (g) I.gesture(g, { side }); for (let i = 0; i < 90; i++) p.rig.update(1 / 30); p.updateMatrixWorld(true);
    return { I, F, p, w: s => p.bones['hand' + s].getWorldPosition(new T.Vector3()) };
  };
  const rest = stand(null), L0 = rest.w('L'), R0 = rest.w('R');
  { const s = stand('phone', 'R'), w = s.w('R'), L = s.w('L');
    assert.ok(w.y > 1.12 && w.y < 1.3 && w.z > .2 && Math.abs(w.x) < .12 && L.distanceTo(L0) < .02, `a phone is held up in front of the chest: the wrist ${w.toArray().map(v => v.toFixed(2))}, the other hand left alone`);
    assert.ok(s.F.some(o => Array.isArray(o.R)) && !s.F.some(o => 'L' in o), 'the fingers close round it on that hand only'); }
  { const s = stand('phone', 'L'), w = s.w('L'); assert.ok(w.y > 1.12 && w.z > .2 && Math.abs(w.x) < .12, 'and in the left hand'); }
  { const s = stand('pocket', 'L'), w = s.w('L'), R = s.w('R');
    assert.ok(w.y > L0.y + .02 && w.y < 1.02 && w.x < L0.x - .03 && w.z > -.02 && R.distanceTo(R0) < .02, `a hand in the left front pocket: the wrist ${w.toArray().map(v => v.toFixed(2))} at its mouth, the right left alone`);
    assert.ok(s.F.some(o => o.L === .3), 'its fingers a little curled, down in the pocket');
    s.I.gesture(null); for (let i = 0; i < 60; i++) s.p.rig.update(1 / 30); s.p.updateMatrixWorld(true);
    assert.ok(s.I.doing === null && s.w('L').distanceTo(L0) < .03 && s.F.at(-1).L === 'auto', 'and out of it again, the fingers given back'); }
  { const s = stand('pockets'), l = s.w('L'), r = s.w('R'); assert.ok(l.x < L0.x - .03 && r.x > R0.x + .03 && Math.abs(l.y - r.y) < .02, 'both hands in their pockets, level'); }
  { const s = stand('cup', 'R'), w = s.w('R'); assert.ok(w.y > .95 && w.y < 1.1 && w.z > .15, `a cup held in front at the waist: the wrist ${w.toArray().map(v => v.toFixed(2))}`); }
  { const s = stand('cross'), l = s.w('L'), r = s.w('R'); assert.ok(l.x < 0 && r.x > 0 && l.y > 1.1 && r.y > 1.1 && l.z > .1, 'arms crossed: each hand at the other arm, at the chest'); }
  { const s = stand('watch'); assert.ok(s.I.doing === null && s.w('L').distanceTo(L0) < .03, 'a look at the watch plays and is over'); }
  assert.throws(() => rest.I.gesture('juggle'), /no gesture 'juggle'/);

  // ---- things to carry: each by name, either hand; a bag hangs straight down and a cup stands upright whatever the arm does
  for (const n of CARRIED) for (const sd of ['L', 'R']) { const t = carried(n, sd); assert.ok(t.isObject3D && t.userData.carried === n && t.children.length, `${n} in the ${sd} hand`); }
  assert.ok(carried('phone', 'L').position.x === -carried('phone', 'R').position.x, 'the left is the right mirrored');
  assert.throws(() => carried('piano'), /nothing called 'piano'/);
  for (const n of ['tote', 'shopping', 'cup']) {
    const arm = new T.Group(), t = carried(n, 'R'); arm.add(t); arm.rotation.set(.9, .4, -1.3); hang(t);
    const up = new T.Vector3(0, 1, 0).applyQuaternion(t.userData.hang.getWorldQuaternion(new T.Quaternion()));
    assert.ok(up.y > .999, `${n}: upright with the arm turned (its up ${up.y.toFixed(4)})`);
  }

  // (held by a person standing, a bag hangs beside the leg, its width along the way they face, clear of the thigh: not across it)
  for (const sd of ['L', 'R']) for (const n of ['tote', 'shopping']) {
    const p = skeleton({ look: 'real', seed: 5 }); p.rig.steps = false; p.rig.play('idle', { fade: 0 }); for (let i = 0; i < 40; i++) p.rig.update(1 / 30);
    const palm = new T.Object3D(); palm.position.set(sd === 'L' ? -.014 : .014, -.082, .012); p.bones['hand' + sd].add(palm);
    const t = carried(n, sd); t.userData.body = p; palm.add(t); p.updateMatrixWorld(true); hang(t); p.updateMatrixWorld(true);
    const b = new T.Box3().setFromObject(t.userData.hang.children[0]), s = sd === 'L' ? 1 : -1, inner = s > 0 ? b.min.x : -b.max.x;
    assert.ok(inner > .14 && b.max.x - b.min.x < (n === 'tote' ? .08 : .14) && b.max.z - b.min.z > .24, `${n} in the ${sd} hand: beside the leg (its inner side ${inner.toFixed(3)} m out), broad side out (${(b.max.x - b.min.x).toFixed(3)} m thick, ${(b.max.z - b.min.z).toFixed(3)} m along the way they face)`);
    // (and its handles in the hand: their tops where the fingers close, a bar's width in from the palm, not below the hand or out beside it)
    const grip = new T.Vector3(sd === 'L' ? -.02 : .02, 0, 0).applyMatrix4(palm.matrixWorld), hb = new T.Box3(); t.userData.hang.children.slice(1).forEach(h => hb.expandByObject(h));
    const top = t.userData.hang.getWorldPosition(new T.Vector3());   // (where the handles meet)
    assert.ok(Math.abs(hb.max.y - top.y) < .025 && top.distanceTo(grip) < .02, `${n}'s handles in the ${sd} hand: their tops ${(top.distanceTo(grip) * 100).toFixed(1)} cm from where the fingers close`);
  }

  // ---- a city's people: each their own, the same every time; nobody puts a hand that holds something in a pocket
  const ps = Array.from({ length: 2000 }, (_, i) => ({ id: i, kind: i % 4, h: 1 })), H = ps.map(habitsOf), share = f => H.filter(f).length / H.length;
  assert.deepEqual(habitsOf(ps[7]), H[7], 'the same person, the same habits');
  const things = share(h => h.thing), phones = share(h => h.thing === 'phone'), stands = share(h => h.stand), walks = share(h => h.walk);
  assert.ok(things > .35 && things < .6 && phones > .15 && phones < .25 && stands > .4 && stands < .85 && walks > .15 && walks < .5, `a mix: ${(things * 100).toFixed(0)}% carry something (${(phones * 100).toFixed(0)}% a phone), ${(stands * 100).toFixed(0)}% stand some way of their own, ${(walks * 100).toFixed(0)}% walk with their hands busy`);
  const wrong = H.filter(h => h.thing && [h.stand, h.walk].some(g => g && (g.name === 'pockets' || g.name === 'cross' || g.name === 'hips' || g.name === 'pocket' && g.side === h.hand))).length;
  assert.equal(wrong, 0, 'a hand holding something never goes in a pocket or across the chest');
  assert.ok(H.every(h => !h.stand || ['phone', 'cup'].includes(h.stand.name) === (h.stand.side === h.hand && !!h.thing)), 'a phone or a cup is held in the hand that carries it');
  console.log('gs.models: ways to stand (a phone up in front, a hand or both in pockets and out again, a cup, arms crossed, a look at the watch), things carried (a phone, a cup, a tote, a shopping bag, either hand, hanging upright) and city people with habits of their own ok');
}

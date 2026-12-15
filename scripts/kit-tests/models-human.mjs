// Kit test part "models-human": node scripts/kit-test.mjs models-human   (every part: npm run kit-test)
import assert from 'node:assert/strict';

// Collars move hair only on contact. A second person with the same
// sculpt and a different outfit must still see the original positions.
{
  const { wearPush } = await import('../../src/kit/models/human.js');
  const fit = wearPush([{ n: 1, P: [0, 1.53, -.115], N: [0, 0, -32767] }]);
  const base = Float32Array.of(0, 1.7, -.08, 0, 1.53, -.075, -.001, 1.53, -.081, 0, 1.53, -.18);
  const untouched = base.slice(), expected = base.slice();
  for (let i = 0; i < expected.length; i += 3) fit(expected, i);
  assert.equal(fit(base, 0, base), undefined);
  assert.equal(fit(base, 9, base), undefined);
  const moved = fit(base, 3, base);
  assert.notEqual(moved.buffer, base.buffer);
  assert.equal(fit(moved, 6, base), moved);
  assert.ok(moved[5] < -.115 && moved[8] < -.115);
  assert.deepEqual(moved, expected);
  assert.deepEqual(base, untouched);
  const boundary = moved.slice();
  boundary[5] += 1e-7;
  assert.equal(fit(boundary, 3, boundary)[5], moved[5], 'just inside the widest direction still touches');
  boundary[5] = moved[5] - 1e-7;
  assert.equal(fit(boundary, 3, boundary), undefined);
}

// Cell coordinates wrap at 25.6 cm. Even with several points in
// one bucket, a hairline uses the closest actual point of its kind.
{
  const { hairGrid } = await import('../../src/kit/models/human.js');
  const points = [[.001, 1.626, .002], [.258, 1.627, .002], [-.253, 1.628, -.254], [.075, 1.628, .005]];
  const slots = [{ a: 'hair' }, { a: 'skin' }], slot = [0, 0, 0, 1];
  const p = { n: points.length, slot, P: points.flat() };
  for (const kind of ['hair', 'skin', 'absent']) {
    const near = hairGrid(p, slots, kind);
    for (const [a, y, z] of points) for (const offset of [0, -.01399, .006, .01399, .256, -10, 0]) {
      const x = a + offset;
      const expected = Math.min(.014, ...points.map(([u, v, w], i) =>
        slots[slot[i]].a === kind ? Math.hypot(x - u, y - v, z - w) : Infinity));
      assert.ok(Math.abs(Math.min(.014, near(x, y, z)) - expected) < 1e-12);
    }
  }
}

// The assembly loop remaps packed sculpt weights, then binds the hair.
// Compare both steps with a direct four-weight remap and stable sort.
{
  const { unpackJoints, hairBinder } = await import('../../src/kit/models/human.js');
  const { HC, ss } = await import('../../src/kit/models/human-shapes.js');
  const bones = ['head', 'hairB', 'jaw', 'hairR2', 'hairL', 'neck', 'hairR', 'hairB2', 'hairL2'];
  const p = { n: 3, SI: Uint8Array.of(0, 2, 3, 1, 2, 0, 1, 3, 1, 0, 2, 3), SW: Uint8Array.of(100, 91, 32, 32, 0, 0, 0, 0, 7, 7, 7, 7) };
  const map = [0, 5, 2, 4], I = new Uint16Array(16), W = new Float32Array(16);
  unpackJoints(p, map, 1, I, W);
  assert.deepEqual(I, Uint16Array.of(0, 0, 0, 0, 0, 2, 4, 5, 2, 0, 5, 4, 5, 0, 2, 4));
  assert.deepEqual(W, Float32Array.of(0, 0, 0, 0, 100 / 255, 91 / 255, 32 / 255, 32 / 255, 0, 0, 0, 0, .25, .25, .25, .25));
  for (const amount of [.5, 1]) {
    const bind = hairBinder(bones, amount);
    for (const x of [-.05, .05]) for (const y of [0, -.064, -.092, -.15]) for (const z of [0, -.04, -.08]) {
      const i = I.slice(), w = W.slice(), side = x < 0 ? 'hairR' : 'hairL', k = amount * ss(.01, -.1, y);
      bind(i, w, 1, x, HC[1] + y, HC[2] + z);
      if (!k) { assert.deepEqual(i, I); assert.deepEqual(w, W); continue; }
      const back = ss(-.01, .05, -.02 - z), low = ss(-.075, -.175, y);
      const base = [4, 5, 7], scale = (1 - k) / (W[4] + W[5] + W[7]);
      const pairs = base.map(j => [I[j], W[j] * scale]);
      for (const [name, share] of [[side, 1 - back], ['hairB', back], [side + '2', 1 - back], ['hairB2', back]]) {
        const v = k * share * (name.endsWith('2') ? low : 1 - low);
        if (v > 0) pairs.push([bones.indexOf(name), v]);
      }
      const best = pairs.sort((a, b) => b[1] - a[1]).slice(0, 4), total = best.reduce((sum, b) => sum + b[1], 0);
      assert.deepEqual(i.slice(4, 8), Uint16Array.from(best, b => b[0]));
      assert.deepEqual(w.slice(4, 8), Float32Array.from(best, b => b[1] / total));
    }
  }
}

// steps that are really taken (stride.js): a person the game moves keeps each foot where it was put down. Two people are driven
// alike, one with its steps off, and what is measured is the point each foot stands on (its heel or its ball) while the foot is down.
{
  const { skeleton } = await import('../../src/kit/models/human.js'), { Vector3, Quaternion } = await import('three');
  const STR = { idle: 0, walk: 1.3, jog: 3.3, run: 5.6 }, dt = 1 / 60, w = new Vector3(), q = new Quaternion(), LEGS = ['legL', 'shinL', 'footL', 'legR', 'shinR', 'footR'];
  const go = (st, sp) => { st.x += Math.sin(st.yaw) * sp * dt; st.z += Math.cos(st.yaw) * sp * dt; };
  const drive = (secs, fn, set) => {
    const P = [false, true].map(on => { const p = skeleton({}); p.rig.steps = on; set?.(p, on); return p; }), st = { x: 0, z: 0, yaw: 0, speed: 0 };
    const was = [0, 1].map(() => [new Vector3(), new Vector3()]), down = [false, false], piv = [0, 0], lastQ = LEGS.map(() => null), R = { off: 0, on: 0, dist: 0, lands: 0, jerk: 0, differ: 0, P };
    for (let i = 0, n = Math.round(secs / dt); i < n; i++) {
      const px = st.x, pz = st.z; fn(st, i * dt); R.dist += Math.hypot(st.x - px, st.z - pz);
      for (const p of P) { if (st.speed > .15 || st.speed < -.15) p.rig.blend(STR, Math.abs(st.speed)); else p.rig.play('idle', { fade: .22 }); p.position.set(st.x, 0, st.z); p.rotation.y = st.yaw; p.rig.update(dt, { speed: st.speed }); p.updateMatrixWorld(true); }
      const F = P[1].rig.stride.feet;
      for (let k = 0; k < 2; k++) {
        if (F[k].landed) R.lands++;
        for (let m = 0; m < 2; m++) {
          P[m].bones[k ? 'footR' : 'footL'].localToWorld(w.set(0, -.085, F[k].on ? .13 : -.06));
          if (F[k].down && down[k] && F[k].on === piv[k]) R[m ? 'on' : 'off'] += Math.hypot(w.x - was[m][k].x, w.z - was[m][k].z);
          was[m][k].copy(w);
        }
        down[k] = F[k].down; piv[k] = F[k].on;
      }
      LEGS.forEach((name, j) => {   // the biggest turn of a leg joint from one update to the next, and how far the two people's legs differ
        const a = P[0].bones[name], b = P[1].bones[name]; R.differ = Math.max(R.differ, a.quaternion.angleTo(b.quaternion));
        b.getWorldQuaternion(q); if (lastQ[j] && i > 3) R.jerk = Math.max(R.jerk, lastQ[j].angleTo(q)); (lastQ[j] ||= new Quaternion()).copy(q);
      });
    }
    return R;
  };
  const per = (r, k) => (r[k] / r.dist * 100).toFixed(1) + ' cm a metre';
  // a walk straight ahead: the walk as drawn let the foot it stood on creep (it rolled on its ankle, not on its heel and its ball)
  let r = drive(6, st => { st.speed = 1.3; go(st, 1.3); });
  assert.ok(r.off / r.dist > .08 && r.on / r.dist < .01, `a walk: the feet slid ${per(r, 'off')}, and now ${per(r, 'on')}`);
  assert.ok(r.lands >= 10 && r.lands <= 13, 'a footfall for every step: ' + r.lands); assert.ok(r.jerk < .2, 'no joint of the legs jumps: ' + r.jerk.toFixed(3));
  // round a tight bend, with the body 20% faster than its walk, sidestepping as it goes, backwards, at a run, and from standing to a walk and back
  r = drive(6, st => { st.speed = 1.3; st.yaw += 1.3 / .8 * dt; go(st, 1.3); }); assert.ok(r.off / r.dist > .2 && r.on / r.dist < .012, `a bend: ${per(r, 'off')}, now ${per(r, 'on')}`); assert.ok(r.jerk < .24, 'a bend, no jump: ' + r.jerk.toFixed(3));
  r = drive(6, st => { st.speed = 1.3; go(st, 1.56); }); assert.ok(r.on / r.dist < .02, `a body faster than its walk: ${per(r, 'off')}, now ${per(r, 'on')}`); assert.ok(r.jerk < .26, 'off its pace, no jump: ' + r.jerk.toFixed(3));
  r = drive(6, st => { st.speed = 1.3; go(st, 1.3); st.x += .5 * dt; }); assert.ok(r.on / r.dist < .012, `sidestepping: ${per(r, 'off')}, now ${per(r, 'on')}`);
  r = drive(6, st => { st.speed = -1; go(st, -1); }); assert.ok(r.off / r.dist > .08 && r.on / r.dist < .01, `backwards: ${per(r, 'off')}, now ${per(r, 'on')}`);
  r = drive(4, st => { st.speed = 5.6; go(st, 5.6); }); assert.ok(r.on / r.dist < .005, `a run: ${per(r, 'off')}, now ${per(r, 'on')}`);
  r = drive(8, (st, t) => { const want = t > 1 && t < 6 ? 1.3 : 0; st.speed += Math.max(-3 * dt, Math.min(3 * dt, want - st.speed)); go(st, st.speed); });
  assert.ok(r.off / r.dist > .1 && r.on / r.dist < .012, `a start and a stop: ${per(r, 'off')}, now ${per(r, 'on')}`); assert.ok(r.jerk < .2, 'a start and a stop, no jump: ' + r.jerk.toFixed(3));
  // standing: nothing moves by itself (standing easy let the feet creep as the weight went from one to the other), and no step is taken
  r = drive(8, st => { st.speed = 0; }); assert.ok(r.lands === 0 && r.on < .004 && r.off > .1, `standing still: ${r.lands} steps, the feet crept ${(r.off * 100).toFixed(0)} cm, now ${(r.on * 100).toFixed(1)}`);
  // turned on the spot the feet swept round like a statue's on a turntable; now the person steps round, a foot at a time, and stands as posed again after
  r = drive(6, (st, t) => { st.speed = 0; if (t > 1 && t < 4) st.yaw += 2 * dt; });
  assert.ok(r.off > 1 && r.on < .02, `turned on the spot: the feet swept ${(r.off * 100).toFixed(0)} cm over the ground, now ${(r.on * 100).toFixed(1)}`); assert.ok(r.lands >= 6 && r.lands <= 16, 'it steps round: ' + r.lands + ' steps');
  assert.ok(r.jerk < .26, 'stepping round, no jump: ' + r.jerk.toFixed(3));
  { const S = r.P[1].rig.stride.feet; assert.ok(S.every(f => f.down && Math.hypot(f.T.x - f.F.x, f.T.z - f.F.z) < .08 && Math.abs(f.dyaw) < .25), 'and ends standing under itself'); }
  // shoved a pace to the side: it steps after its body
  r = drive(5, (st, t) => { st.speed = 0; if (t > 1 && t < 2) st.x += .4 * dt; }); assert.ok(r.on < .02 && r.lands >= 2 && r.lands <= 6, `shoved: ${r.lands} steps, slid ${(r.on * 100).toFixed(1)} cm`);
  // what is left exactly as drawn: a walk on the spot (a figure in a menu), a person carried along (on a lorry), a far-off person, a pose the game
  // drives by its own phase, a person off its balance (gs.characters.Reactions has the feet), and rig.steps = false
  r = drive(3, st => { st.speed = 1.3; }); assert.ok(r.differ < 1e-6, 'a walk on the spot is as drawn ' + r.differ);
  r = drive(3, st => { st.speed = 0; st.z += 6 * dt; }); assert.ok(r.differ < 1e-6, 'a person carried along is left alone ' + r.differ);
  r = drive(3, st => { st.speed = 1.3; go(st, 1.3); }, (p, on) => { if (on) p.rig.near = false; }); assert.ok(r.differ < 1e-6, 'a far-off person is left alone ' + r.differ);
  r = drive(3, st => { st.speed = 1.3; go(st, 1.3); }, (p, on) => { if (on) p.rig.stride.hold = true; }); assert.ok(r.differ < 1e-6, 'a person off its balance is left alone ' + r.differ);
  { const [a, b] = [false, true].map(on => { const p = skeleton({}); p.rig.steps = on; return p; }); let d = 0;
    for (let i = 0; i < 120; i++) for (const p of [a, b]) { p.rig.play('walk', { at: i / 120, fade: 0 }); p.position.z = i * .02; p.rig.update(dt, { speed: 1.3 }); }
    for (const n of LEGS) d = Math.max(d, a.bones[n].quaternion.angleTo(b.bones[n].quaternion)); assert.ok(d < 1e-6, 'a pose the game drives is as drawn ' + d); }
  // a pose of the game's own takes part when it says it stands on the ground
  { const p = skeleton({}); p.rig.add('guard', () => ({ j: { spine: [.1, 0, 0] }, drop: 0 }), { ground: true }); p.rig.play('guard', { fade: 0 });
    for (let i = 0; i < 90; i++) { p.rotation.y += 2 * dt; p.rig.update(dt); } assert.ok(p.rig.stride.a > .99 && p.rig.stride.feet.some(f => Math.abs(f.dyaw) > .05 || !f.down), 'a pose that says it stands on the ground keeps its feet');
    p.rig.add('float', () => ({ j: {}, drop: 0 })); p.rig.play('float', { fade: 0 }); for (let i = 0; i < 60; i++) p.rig.update(dt); assert.equal(p.rig.stride.a, 0, 'a pose that does not is left alone'); }
  // mixed with standing, a walk keeps its own beat and takes shorter steps (it took longer ones more slowly, and slid)
  { const p = skeleton({}); p.rig.steps = false; p.rig.blend(STR, .5); for (let i = 0; i < 30; i++) p.rig.update(dt, { speed: .5 }); const a = p.rig.blendPhase; for (let i = 0; i < 30; i++) p.rig.update(dt, { speed: .5 });
    const beat = ((p.rig.blendPhase - a + 1) % 1) / .5, own = 1.3 / 1.36 / p.rig.size; assert.ok(Math.abs(beat - own) < .03, `a slow walk steps at the walk's own beat: ${beat.toFixed(3)} strides a second against ${own.toFixed(3)}`); }
  // low stances of a game's own that stand on the ground: a kneel turns on its knee (its foot behind went 60 to 70 cm from its place and
  // was stepped up after), a change of stance moves the feet as it draws them (both were left behind and stepped up for a second after);
  // and a quick turn on the spot opens with the foot on the side it turns to (the feet came within 10 cm of each other)
  {
    const { Matrix4 } = await import('three'), inv = new Matrix4();
    const KNEEL = () => ({ j: { hips: [.04, -.25, 0], spine: [.14, .2, 0], legL: [-1.71, 0, .1], shinL: [1.53, 0, 0], footL: [.12, 0, 0], legR: [.38, 0, -.06], shinR: [1.17, 0, 0], footR: [.92, 0, 0] }, drop: .27 });
    const DUCK = () => ({ j: { hips: [.25, 0, 0], spine: [.62, 0, 0], legL: [-2.05, 0, .16], shinL: [2.45, 0, 0], footL: [-.17, 0, 0], legR: [-1.9, 0, -.14], shinR: [2.5, 0, 0], footR: [-.38, 0, 0] }, drop: .311 });
    const low = (secs, fn) => {
      const p = skeleton({}), R = { steps: [0, 0], far: 0, close: 9 }; p.rig.add('kneel', KNEEL, { time: 4, ground: true }); p.rig.add('duck', DUCK, { time: 3.5, ground: true });
      for (let i = 0, n = Math.round(secs / dt); i < n; i++) {
        const t = i * dt; p.rotation.y = fn(p, t); p.rig.update(dt); p.updateMatrixWorld(true); inv.copy(p.matrixWorld).invert();
        p.rig.stride.feet.forEach((f, k) => { if (f.landed) R.steps[k]++; R.far = Math.max(R.far, Math.hypot(f.T.x - f.F.x, f.T.z - f.F.z)); });
        if (t > .9) R.close = Math.min(R.close, p.bones.footL.getWorldPosition(w).applyMatrix4(inv).x - p.bones.footR.getWorldPosition(new Vector3()).applyMatrix4(inv).x);
      }
      return R;
    };
    r = low(6, (p, t) => { p.rig.play(t < 1 ? 'idle' : t < 2.5 ? 'kneel' : t < 4 ? 'duck' : 'idle', { fade: .2 }); return 0; });
    assert.ok(r.steps[0] + r.steps[1] <= 1 && r.far < .08, `standing easy, a kneel, a crouch and up again: ${r.steps[0] + r.steps[1]} steps, a foot ${(r.far * 100).toFixed(0)} cm from where the pose has it`);
    for (const dir of [1, -1]) {
      r = low(3, (p, t) => { p.rig.play('kneel', { fade: .16 }); return dir * 4 * Math.max(0, Math.min(.5, t - 1.5)); });
      assert.ok(r.far < .35 && r.steps[1] === 0, `a kneel turned 4 rad/s: a foot ${(r.far * 100).toFixed(0)} cm from its place, ${r.steps[1]} steps of the leg on its knee`);
      r = low(3, (p, t) => { p.rig.play('idle', { fade: .2 }); return dir * 4 * Math.max(0, Math.min(.5, t - 1)); });
      assert.ok(r.close > .13, `turned 4 rad/s on the spot: the feet ${(r.close * 100).toFixed(0)} cm apart at the closest (24 standing)`);
    }
  }
  // starts, stops and turns by balance (rig.stride.plan): setting off, the foot on the side the body turns to goes first (the other would
  // cross in front of it); a stop is made in two steps, the braking foot where it will stand and the other brought up square beside it (the
  // walk ended with a foot in the air, put down as drawn, and the feet were shuffled up for most of a second after); and round a tight bend
  // each foot comes down already turned into it
  {
    const { Matrix4 } = await import('three'), inv = new Matrix4();
    const walk = (secs, fn, plan) => {
      const p = skeleton({}), st = { x: 0, z: 0, yaw: 0, speed: 0 }, R = { first: -1, lands: [], dy: 0, n: 0, p }; p.rig.stride.plan = plan;
      for (let i = 0, n = Math.round(secs / dt); i < n; i++) {
        const t = i * dt; fn(st, t); go(st, st.speed);
        if (st.speed > .15) p.rig.blend(STR, st.speed); else p.rig.play('idle', { fade: .22 }); p.position.set(st.x, 0, st.z); p.rotation.y = st.yaw; p.rig.update(dt, { speed: st.speed }); p.updateMatrixWorld(true);
        p.rig.stride.feet.forEach((f, k) => { if (R.first < 0 && !f.down) R.first = k; if (f.landed) { R.lands.push(t); if (st.speed > .5) { R.dy += f.dyaw; R.n++; } } });
      }
      inv.copy(p.matrixWorld).invert(); const a = p.bones.footL.getWorldPosition(new Vector3()).applyMatrix4(inv), b = p.bones.footR.getWorldPosition(new Vector3()).applyMatrix4(inv);
      R.apart = Math.abs(a.z - b.z); return R;
    };
    for (const turn of [1, -1]) { const r = walk(1.5, (st, t) => { st.speed = t > .5 ? 1.3 : 0; if (t > .35) st.yaw += turn * 1.2 * dt; }, true); assert.equal(r.first, turn > 0 ? 0 : 1, `setting off as it turns ${turn > 0 ? 'left' : 'right'}, the foot on that side goes first`); }
    const stop = (dec, plan) => walk(4, (st, t) => { st.speed = t < 1.6 ? 1.3 : Math.max(0, st.speed - dec * dt); }, plan);
    for (const dec of [3, 8]) {
      const [off, on] = [false, true].map(pl => stop(dec, pl)), last = r => r.lands.filter(t => t > 1.6).pop() - 1.6, n = r => r.lands.filter(t => t > 1.6).length;
      assert.ok(last(on) < .95 && last(on) <= last(off) + .06 && n(on) <= 4, `a stop at ${dec} m/s²: the last footfall ${last(on).toFixed(2)} s after it is asked for (${last(off).toFixed(2)} as the walk ended), ${n(on)} steps`);
      assert.ok(on.apart < .07, `and it stands square: the feet ${(on.apart * 100).toFixed(0)} cm apart front to back`);
    }
    const bend = pl => walk(5, (st, t) => { st.speed = 1.3; st.yaw += 1.3 / .8 * dt; }, pl), [b0, b1] = [bend(false), bend(true)];
    assert.ok(b1.dy / b1.n > .06 && Math.abs(b0.dy / b0.n) < .03, `round a bend each foot comes down turned ${(b1.dy / b1.n * 57.3).toFixed(0)} degrees into it (${(b0.dy / b0.n * 57.3).toFixed(0)} as drawn)`);
  }
  // the eyes and the head go first into a turn (lead.js): round a bend the head is turned into it (follow-through left it behind), and told where
  // the person means to go, the eyes and then the head go there before the body has begun to turn
  {
    const yawOf = (o, w) => { o.getWorldDirection(w); return Math.atan2(w.x, w.z); }, d = new Vector3(), wrap = a => a - Math.round(a / (2 * Math.PI)) * 2 * Math.PI;
    const look = (amount, fn) => {
      const p = skeleton({}), st = { x: 0, z: 0, yaw: 0, speed: 1.3 }; p.rig.lead.amount = amount; let head = 0, n = 0, eyes = 0;
      for (let i = 0; i < 240; i++) { const o = fn(st, i * dt); go(st, st.speed); p.rig.blend(STR, st.speed); p.position.set(st.x, 0, st.z); p.rotation.y = st.yaw; p.rig.update(dt, { speed: st.speed, toward: o }); p.updateMatrixWorld(true);
        if (i > 120) { const hb = p.bones.head; hb.updateWorldMatrix(true, false); d.set(0, 0, 1).transformDirection(hb.matrixWorld); head += wrap(Math.atan2(d.x, d.z) - st.yaw); eyes += p.face.lead; n++; } }
      return { head: head / n, eyes: eyes / n };
    };
    const bend = st => { st.yaw += 1.6 * dt; return null; }, [a, b] = [look(0, bend), look(1, bend)];
    assert.ok(b.head > .12 && b.head > a.head + .1 && b.eyes > .02, `round a bend the head looks ${(b.head * 57.3).toFixed(0)} degrees into it (${(a.head * 57.3).toFixed(0)} without), the eyes ${(b.eyes * 57.3).toFixed(0)} further`);
    const meant = look(1, (st, t) => ({ x: st.x + 5, z: st.z + 1 }));
    assert.ok(meant.head > .3, `told where it means to go (to its left), the head goes ${(meant.head * 57.3).toFixed(0)} degrees that way before the body turns`);
    const p = skeleton({}); p.rig.blend(STR, 1.3); for (let i = 0; i < 60; i++) { p.position.z = i * 1.3 * dt; p.rig.update(dt, { speed: 1.3 }); } assert.ok(Math.abs(p.rig.lead.head) < 1e-3 && Math.abs(p.face.lead) < 1e-3, 'going straight it does nothing');
  }
  // a walk of one's own (manner.js): from the body and a seed, moods, no two strides alike, footfalls felt, slopes
  {
    const walkOf = (o, secs = 6, set, grade = 0) => {
      const p = skeleton(o), R = { arm: [9, -9], spine: 0, head: 0, n: 0, falls: [], down: [0, 0], hips: [], p }; set?.(p); let z = 0, last = null;
      for (let i = 0, n = Math.round(secs / dt); i < n; i++) {
        z += 1.4 * dt; p.position.set(0, z * grade, z); p.rig.blend(STR, 1.4); p.updateMatrixWorld(true); p.rig.update(dt, { speed: 1.4 }); if (grade) p.rig.plant((x, zz) => zz * grade, p); p.updateMatrixWorld(true);
        if (i * dt < 2) continue;
        const a = p.rig.cur.armL[0]; R.arm[0] = Math.min(R.arm[0], a); R.arm[1] = Math.max(R.arm[1], a); R.spine += p.rig.cur.spine[0]; R.head += p.rig.cur.head[0]; R.n++;
        const ph = p.rig.blendPhase; if (last != null && ph < last - .5) R.falls.push(i * dt - dt * ph / (ph + 1 - last)); last = ph;   // (when it came round, between the two updates)
        p.rig.stride.feet.forEach((f, k) => { if (f.down) R.down[k] += dt; }); R.hips.push(p.bones.hips.getWorldPosition(new Vector3()).y - z * grade);
      }
      R.swing = R.arm[1] - R.arm[0]; R.spine /= R.n; R.head /= R.n; const d = R.falls.slice(1).map((t, i) => t - R.falls[i]), m = d.reduce((a, b) => a + b, 0) / d.length; R.beat = m; R.cv = Math.sqrt(d.reduce((a, b) => a + (b - m) ** 2, 0) / d.length) / m; return R;
    };
    const [s1, s1b, s2] = [walkOf({ seed: 1 }), walkOf({ seed: 1 }), walkOf({ seed: 2 })];
    assert.ok(Math.abs(s1.swing - s1b.swing) < 1e-9 && Math.abs(s1.swing - s2.swing) > .02, `two people with other seeds walk differently (the arms swing ${s1.swing.toFixed(2)} and ${s2.swing.toFixed(2)} rad), and with the same seed alike`);
    const [young, old] = [walkOf({ look: 'real', age: 22 }), walkOf({ look: 'real', age: 80 })];
    assert.ok(old.swing < young.swing * .8 && old.spine > young.spine + .04 && old.beat < young.beat, `an old person leans more (${old.spine.toFixed(2)} against ${young.spine.toFixed(2)}), swings the arms less (${old.swing.toFixed(2)}, ${young.swing.toFixed(2)}) and takes quicker steps (a stride every ${old.beat.toFixed(2)} s, ${young.beat.toFixed(2)})`);
    const [calm, sad] = [walkOf({ seed: 4 }), walkOf({ seed: 4 }, 6, p => { p.rig.manner.mood = 'sad'; })];
    assert.ok(sad.head > calm.head + .12 && sad.spine > calm.spine + .06 && sad.swing < calm.swing * .7, `sad: the head down ${(sad.head - calm.head).toFixed(2)} rad more, leaning ${(sad.spine - calm.spine).toFixed(2)} more, the arms swing ${(sad.swing / calm.swing * 100).toFixed(0)}% as far`);
    // (stride times wander by a percent or two, as a person's do)
    const long = walkOf({ seed: 5 }, 30); assert.ok(long.cv > .006 && long.cv < .04, `no two strides alike: they vary by ${(long.cv * 100).toFixed(1)}% of a stride's time`);
    const still = walkOf({ seed: 5 }, 12, p => { p.rig.manner.amount = 0; }); assert.ok(still.cv < .001, 'and as drawn with the manner off: ' + (still.cv * 100).toFixed(2) + '%');
    // (a limp: less time on the leg that hurts)
    const limp = walkOf({ seed: 6 }, 8, p => { p.rig.manner.mood = 'limp'; p.rig.manner.side = 'R'; }); assert.ok(limp.down[1] < limp.down[0] * .9, `a limp on the right: ${limp.down[1].toFixed(2)} s on the right foot against ${limp.down[0].toFixed(2)} on the left`);
    // (each footfall felt: the hips give a little more as the foot lands)
    const dip = r => { let m = 0; for (let i = 2; i < r.hips.length; i++) m = Math.max(m, (r.hips[i - 1] - r.hips[i]) - (r.hips[i - 2] - r.hips[i - 1])); return m; };
    const [felt, drawn] = [walkOf({ seed: 7 }), walkOf({ seed: 7 }, 6, p => { p.rig.manner.amount = 0; })];
    assert.ok(dip(felt) > dip(drawn) * 1.5, `a footfall is felt in the hips: ${(dip(felt) * 1000).toFixed(2)} mm a frame a frame against ${(dip(drawn) * 1000).toFixed(2)}`);
    // (uphill a person leans into the slope; and with rig.plant the feet lie along it and keep their place)
    const up = walkOf({ seed: 8 }, 6, null, .3), flat = walkOf({ seed: 8 }); assert.ok(up.spine > flat.spine + .08, `uphill the body leans in: ${(up.spine - flat.spine).toFixed(2)} rad more`);
    { const p = skeleton({}), w = new Vector3(), was = [null, null]; let slid = 0, z = 0;
      for (let i = 0; i < 240; i++) { z += 1.4 * dt; p.position.set(0, z * .3, z); p.rig.blend(STR, 1.4); p.updateMatrixWorld(true); p.rig.update(dt, { speed: 1.4 }); p.rig.plant((x, zz) => zz * .3, p); p.updateMatrixWorld(true);
        p.rig.stride.feet.forEach((f, k) => { p.bones[k ? 'footR' : 'footL'].localToWorld(w.set(0, -.085, f.on ? .13 : -.06)); if (f.down && was[k] && was[k].on === f.on && i > 60) slid += Math.hypot(w.x - was[k].x, w.z - was[k].z); was[k] = f.down ? { x: w.x, z: w.z, on: f.on } : null; }); }
      assert.ok(slid / (4.2 * 2) < .015, `on a slope planted feet slide ${(slid / 8.4 * 100).toFixed(2)} cm a metre (4 as they were put down level)`); }
  }
  console.log('gs.models: steps that are really taken (walks, bends, runs, starts and stops, turning and shoved while standing; left alone on the spot, carried, far off, driven, off balance; kneeling, changes of stance, quick turns; starts, stops in two steps, feet turned into a bend; the eyes and head lead turns; a walk of one\'s own, moods, a limp, no two strides alike, footfalls felt, slopes) ok');
}

// momentum between moves (Rig.carried) and follow-through (follow.js): a person's rig takes a new move up with the speed the body had, and
// what the body carries goes on a moment and settles when the game starts, stops, turns or drops it. Skeletons are driven alike, one as drawn.
{
  const { skeleton } = await import('../../src/kit/models/human.js'), HS = await import('../../src/kit/models/human-shapes.js'), { Object3D } = await import('three');
  const STR = { idle: 0, walk: 1.3, jog: 3.3, run: 5.6 }, dt = 1 / 60, J = ['hips', 'spine', 'head', 'armL', 'foreL', 'armR', 'foreR', 'legL', 'shinL', 'legR', 'shinR', 'footL', 'footR'];
  const read = p => { const a = []; for (const j of J) { const r = p.bones[j].rotation; a.push(r.x, r.y, r.z); } a.push(p.bones.hips.position.y); return a; };
  // ---- momentum: the sharpest change of any joint's speed from one update to the next, over a change of move (and of the hips' height)
  const change = (secs, at, drive, set) => {
    const P = [false, true].map(on => { const p = skeleton({}); p.rig.momentum = on; p.rig.steps = false; p.rig.follow.amount = 0; set?.(p); return p; });
    const R = P.map(() => ({ jerk: 0, hips: 0, knee: 9, elbow: -9, low: 9, tr: [] }));
    P.forEach((p, k) => { let was = null, wv = null; for (let i = 0, n = Math.round(secs / dt); i < n; i++) {
      const t = i * dt, sp = drive(p, t); p.rig.update(dt, { speed: sp }); const a = read(p), v = was && a.map((x, c) => (x - was[c]) / dt), r = R[k], e = a.length - 1;
      if (wv && t >= at - .001 && t <= at + .6) for (let c = 0; c <= e; c++) { const d = Math.abs(v[c] - wv[c]); if (c === e) r.hips = Math.max(r.hips, d); else r.jerk = Math.max(r.jerk, d); }
      r.knee = Math.min(r.knee, p.bones.shinL.rotation.x, p.bones.shinR.rotation.x); r.elbow = Math.max(r.elbow, p.bones.foreL.rotation.x, p.bones.foreR.rotation.x); r.low = Math.min(r.low, a[e]);
      was = a; wv = v; r.tr.push(a);
    } });
    return { fade: R[0], kept: R[1], P, end: Math.max(...R[0].tr.at(-1).map((x, c) => Math.abs(x - R[1].tr.at(-1)[c]))), after: s => { const i = Math.round((at + s) / dt); return Math.max(...R[1].tr[i].map((x, c) => Math.abs(x - R[0].tr.at(-1)[c]))); } };
  };
  const stop = change(4, 2.13, (p, t) => { if (t < 2.13) { p.rig.blend(STR, 1.3); return 1.3; } p.rig.play('idle', { fade: .22 }); return 0; });
  assert.ok(stop.kept.jerk < stop.fade.jerk * .5 && stop.kept.hips < stop.fade.hips * .5, `a walk that stops: a joint's speed changes less than half as sharply (${stop.kept.jerk.toFixed(2)} against ${stop.fade.jerk.toFixed(2)} rad/s in an update; the hips ${stop.kept.hips.toFixed(3)} against ${stop.fade.hips.toFixed(3)} m/s)`);
  assert.ok(stop.end < 1e-9, 'and it ends standing just as it did: ' + stop.end);
  const down = change(3, 1, (p, t) => { p.rig.play(t < 1 ? 'idle' : 'crouch', { fade: .2 }); return 0; });
  assert.ok(down.kept.jerk < down.fade.jerk * .6 && down.kept.hips < down.fade.hips * .6, `standing to a crouch: ${down.kept.jerk.toFixed(2)} against ${down.fade.jerk.toFixed(2)} rad/s, the hips ${down.kept.hips.toFixed(2)} against ${down.fade.hips.toFixed(2)} m/s`);
  assert.ok(down.end < 1e-9 && down.kept.low > down.fade.low - 1e-6, `the hips come down to the crouch and no lower: ${down.kept.low} against ${down.fade.low}`);
  assert.ok(down.kept.knee > -1e-9 && down.kept.elbow < 1e-9, `no knee or elbow bends back on the way: ${down.kept.knee}, ${down.kept.elbow}`);
  // (how long it takes: half way in about six tenths of the fade, all but there by twice the fade)
  { const still = r => r.tr.at(-1), i0 = Math.round(1 / dt), c = J.indexOf('shinL') * 3, at = s => (down.kept.tr[i0 + Math.round(s / dt)][c] - down.kept.tr[i0 - 1][c]) / (still(down.kept)[c] - down.kept.tr[i0 - 1][c]);
    assert.ok(at(.02) < .06 && at(.12) > .35 && at(.12) < .65 && at(.4) > .97, `it starts gently and is there by twice the fade: ${at(.02).toFixed(3)}, ${at(.12).toFixed(2)}, ${at(.4).toFixed(3)}`); }
  const run = change(4, 2.13, (p, t) => { if (t < 2.13) { p.rig.blend(STR, 5.6); return 5.6; } p.rig.play('idle', { fade: .22 }); return 0; });
  assert.ok(run.kept.jerk < run.fade.jerk * .6 && run.kept.knee > -1e-9, `a run that stops: ${run.kept.jerk.toFixed(2)} against ${run.fade.jerk.toFixed(2)} rad/s, and no knee bends back (${run.kept.knee})`);
  // a move begun with no fade is a cut, whatever is asked for after it before the next update; and the pose is the new one at once
  { const p = skeleton({}); p.rig.steps = false; p.rig.follow.amount = 0; p.rig.manner = null;   // (the pose as drawn: no bearing of a person's own over it)
    for (let i = 0; i < 90; i++) { p.rig.blend(STR, 3.3); p.rig.update(dt, { speed: 3.3 }); }
    p.rig.play('idle', { fade: 0 }); p.rig.play('crouch', { fade: .2 }); p.rig.play('idle', { fade: .2 }); p.rig.update(dt);
    const l = p.rig.layers, want = p.rig.sample('idle', l[0].phase).j;
    assert.ok(l.length === 1 && l[0].name === 'idle' && !p.rig.mom.live && ['shinL', 'shinR', 'armL', 'foreR'].every(j => Math.abs(p.rig.cur[j][0] - want[j][0]) < 1e-9), 'a cut is a cut: ' + p.rig.cur.shinL[0] + ' against ' + want.shinL[0]); }
  // other rigs are as they were: a figure cross-fades (momentum is asked for; a sculpted person's rig asks)
  { const { figure } = await import('../../src/kit/poses.js'), f = figure(); assert.ok(!f.rig.momentum && !f.rig.follow && skeleton({}).rig.momentum, 'only where it is asked for');
    f.rig.play('crouch', { fade: .2 }); f.rig.update(.1); assert.ok(Math.abs(f.rig.cur.shinL[0] - .95) < .02, 'a figure is half way through its fade at half time: ' + f.rig.cur.shinL[0]); }

  // ---- follow-through: the body's own parts
  const SP = ['arms', 'counter', 'side', 'nod', 'turn', 'chest', 'tilt', 'shrug'];
  const follow = (secs, drive, from = 0, set) => {
    const p = skeleton({}), s = { x: 0, y: 0, z: 0, yaw: 0, av: 0, want: 0, vy: 0 }, F = p.rig.follow, R = { p, most: {}, least: {}, last: 0, tr: [] }; set?.(p);
    for (let i = 0, n = Math.round(secs / dt); i < n; i++) {
      const t = i * dt; drive(s, t); s.av += (s.want - s.av) * (1 - Math.exp(-dt * 5)); s.x += Math.sin(s.yaw) * s.av * dt; s.z += Math.cos(s.yaw) * s.av * dt;
      if (s.av > .15) p.rig.blend(STR, s.av); else p.rig.play('idle', { fade: .22 });
      p.position.set(s.x, s.y, s.z); p.rotation.y = s.yaw; p.rig.update(dt, { speed: s.av }); p.updateMatrixWorld(true);
      if (t >= from) SP.forEach((n, k) => { R.most[n] = Math.max(R.most[n] ?? 0, F.th[k]); R.least[n] = Math.min(R.least[n] ?? 0, F.th[k]); if (Math.abs(F.th[k]) > .003) R.last = t; });
      R.tr.push(read(p));
    }
    R.all = Math.max(...SP.map(n => Math.max(R.most[n], -R.least[n]))); return R;
  };
  const go = follow(7, (s, t) => { s.want = t > 1 && t < 4 ? 5.6 : 0; });
  assert.ok(go.most.arms > .12 && go.least.arms < -.12, `a runner's arms are left behind as he sets off and swing on as he pulls up: ${go.most.arms.toFixed(3)}, ${go.least.arms.toFixed(3)}`);
  assert.ok(go.least.nod < -.03 && go.most.nod > .03 && go.last < 6, `his head tips back and then nods, and all of it is still again (by ${go.last.toFixed(1)} s)`);
  const walk = follow(6, s => { s.want = 1.3; }, 2); assert.ok(walk.all < .002, 'a steady walk: nothing is added to it: ' + walk.all);
  const stand = follow(4, s => { s.want = 0; }); assert.ok(stand.all === 0, 'nor to a person standing: ' + stand.all);
  const turn = follow(5, (s, t) => { s.want = 0; if (t > 1 && t < 2) s.yaw += 2.5 * dt; });
  assert.ok(turn.least.turn < -.02 && turn.least.chest < -.02 && turn.most.counter > .04 && turn.last < 3.5, `spun to its left, the head and the rib cage come round after the hips, one arm goes forward and one back: ${turn.least.turn.toFixed(3)}, ${turn.least.chest.toFixed(3)}, ${turn.most.counter.toFixed(3)}`);
  const push = follow(4, (s, t) => { s.want = 0; if (t > 1 && t < 1.25) s.x += 2 * dt; }); assert.ok(push.most.side > .05 && push.most.tilt > .02, `pushed to its left, the arms and the head are left to its right: ${push.most.side.toFixed(3)}, ${push.most.tilt.toFixed(3)}`);
  const drop = follow(4, (s, t) => { if (t > 1 && s.y > -.5) { s.vy -= 9.8 * dt; s.y = Math.max(-.5, s.y + s.vy * dt); } }); assert.ok(drop.most.shrug > .03 && drop.last < 2.5, 'dropped half a metre, the shoulders give as it lands: ' + drop.most.shrug.toFixed(3));
  const moved = follow(4, (s, t) => { if (Math.abs(t - 1) < dt / 2) { s.x += 5; s.yaw += 2; } }); assert.ok(moved.all === 0, 'put somewhere else at a stroke: no push: ' + moved.all);
  // turned off, far off, or in a crowd's bake it is the pose as drawn
  { const asDrawn = set => { const a = follow(5, (s, t) => { s.want = t > 1 && t < 3 ? 5.6 : 0; }, 0, p => { p.rig.steps = false; set(p); }), b = follow(5, (s, t) => { s.want = t > 1 && t < 3 ? 5.6 : 0; }, 0, p => { p.rig.steps = false; p.rig.follow = null; }); return Math.max(...a.tr.map((r, i) => Math.max(...r.map((x, c) => Math.abs(x - b.tr[i][c]))))); };
    assert.ok(asDrawn(p => { p.rig.follow.amount = 0; }) < 1e-9 && asDrawn(p => { p.rig.near = false; }) < 1e-9, 'amount 0, or seen from far off: as drawn');
    assert.ok(asDrawn(() => {}) > .1, '(and with it on the pose does differ)'); }
  // an elbow is never bent back by it, and an arm goes only a little in against the body
  { const r = follow(6, (s, t) => { s.want = t > 1 && t < 3 ? 5.6 : 0; if (t > 3.5 && t < 3.7) s.x -= 3 * dt; }), c = J.indexOf('foreL') * 3; assert.ok(Math.max(...r.tr.map(a => Math.max(a[c], a[c + 6]))) < 1e-9, 'elbows'); }
  // a push never makes a reach of a swing: pulled up from a run, with one arm already swung forward, that arm goes hardly further forward than it is drawn (it comes down late instead)
  { const pull = set => follow(5, (s, t) => { s.want = t > 1 && t < 3 ? 5.6 : 0; }, 0, p => { p.rig.steps = false; set?.(p); }), a = pull(), b = pull(p => { p.rig.follow = null; }), c = J.indexOf('armL') * 3, i0 = Math.round(3 / dt);
    const fwd = r => Math.min(...r.tr.slice(i0).map(x => Math.min(x[c], x[c + 6]))), late = Math.max(...a.tr.slice(i0).map((x, i) => Math.max(b.tr[i0 + i][c] - x[c], b.tr[i0 + i][c + 6] - x[c + 6])));
    assert.ok(fwd(a) > fwd(b) - .06 && fwd(b) < -.2 && late > .07, `the arm of a runner pulled up short: ${fwd(a).toFixed(3)} forward at the most against ${fwd(b).toFixed(3)} as drawn, and ${late.toFixed(3)} behind it in coming down`); }

  // ---- things that hang: the trunk is sculpted with a bone for each thing on its belt, and says where each hangs from
  const sp = { build: { shoulders: 1, chest: 1, waist: 1, hips: 1, limbs: 1, bust: 0, neck: 1 }, top: { kind: 'tunic', pockets: 4, collar: null }, legs: { kind: 'trousers' }, feet: { kind: 'tall' }, belt: {}, web: { y: true, pouches: 2 }, extras: { bag: true, canteen: true, holster: true }, hat: null, pack: null, gear: [], face: {}, hands: 'grip' };
  const tr = HS.sculpt(HS.jobsFor(sp)[0]), share = {}; for (let i = 0; i < tr.n; i++) for (let q = 0; q < 4; q++) if (tr.SW[i * 4 + q]) { const n = tr.names[tr.SI[i * 4 + q]]; share[n] = (share[n] || 0) + 1; }
  assert.deepEqual(Object.keys(tr.hang).sort(), ['bag', 'flask', 'hem', 'holster']); for (const n in tr.hang) { if (n === 'hem') continue; const h = tr.hang[n];   // (hem: the tunic's skirt, which swings all round: tested with the sculpted people)
    assert.ok(share[n] > 40 && h.at[1] > .95 && h.at[1] < 1.12 && Math.abs(Math.hypot(h.away[0], h.away[2]) - 1) < 1e-9 && h.at[0] * h.away[0] + h.at[2] * h.away[2] > .1, `${n}: ${share[n]} points on a bone of its own, hung from the belt, and it knows which way is out`); }
  assert.ok(!HS.sculpt(HS.jobsFor({ ...sp, extras: {} })[0]).names.some(n => tr.hang[n] && n !== 'hem'), 'and a trunk with nothing on its belt has no such bones (but the skirt of its tunic)');
  { const seen = new Map(), w = i => { const u = {}; for (let q = 0; q < 4; q++) if (tr.SW[i * 4 + q]) u[tr.names[tr.SI[i * 4 + q]]] = tr.SW[i * 4 + q] / 255; return u; }; let pairs = 0, torn = 0;
    for (let i = 0; i < tr.n; i++) { const k = [0, 1, 2].map(c => Math.round(tr.P[i * 3 + c] * 1e5)).join(), j = seen.get(k); if (j === undefined) { seen.set(k, i); continue; } const a = w(i), b = w(j); pairs++; if ([...new Set([...Object.keys(a), ...Object.keys(b)])].some(n => Math.abs((a[n] || 0) - (b[n] || 0)) > .01)) torn++; }
    assert.ok(pairs > 100 && torn === 0, `points in the same place still go with the same bones: ${torn} of ${pairs}`); }
  const kit = (secs, drive, from = 0, more) => {
    const p = skeleton({}), s = { x: 0, z: 0, yaw: 0, av: 0, want: 0 }, hips = HS.AT.hips, spine = HS.AT.spine, T = {};
    for (const n in tr.hang) { const { at, ...how } = tr.hang[n], b = new Object3D(); b.position.set(at[0] - hips[0], at[1] - hips[1], at[2] - hips[2]); p.bones.hips.add(b); T[n] = p.rig.hang(b, { ...how, ...more }); }
    { const b = new Object3D(); p.bones.spine.add(b); T.pack = p.rig.hang(b, { pivot: [0, 1.45 - spine[1], -.1 - spine[2]], swing: .008, bounce: .0016, stiff: 200, damp: 12, most: .08, away: [0, 0, -1], ...more }); }
    const R = { p, T, swing: {}, bounce: {}, into: 0, last: 0 };
    for (let i = 0, n = Math.round(secs / dt); i < n; i++) {
      const t = i * dt; drive(s, t, p); s.av += (s.want - s.av) * (1 - Math.exp(-dt * 5)); s.x += Math.sin(s.yaw) * s.av * dt; s.z += Math.cos(s.yaw) * s.av * dt;
      if (s.av > .15) p.rig.blend(STR, s.av); else p.rig.play('idle', { fade: .22 });
      p.position.set(s.x, 0, s.z); p.rotation.y = s.yaw; p.rig.update(dt, { speed: s.av }); p.updateMatrixWorld(true);
      for (const n in T) { const h = T[n]; if (t >= from) { R.swing[n] = Math.max(R.swing[n] ?? 0, Math.abs(h.x), Math.abs(h.z)); R.bounce[n] = Math.max(R.bounce[n] ?? 0, Math.abs(h.y)); } R.into = Math.min(R.into, h.z * h.nx - h.x * h.nz); if (Math.abs(h.x) + Math.abs(h.z) + Math.abs(h.y) * 10 > .006) R.last = t; }
    }
    return R;
  };
  const jog = kit(6, s => { s.want = 3.3; }, 2);
  assert.ok(jog.swing.bag > .02 && jog.swing.flask > .02 && jog.swing.holster < jog.swing.bag * .6 && jog.bounce.pack > .005 && jog.bounce.pack < .03, `jogging, a bag and a canteen swing at the hip, a holster less, and a pack bounces: ${JSON.stringify(jog.swing, (k, v) => typeof v === 'number' ? +v.toFixed(3) : v)}, ${jog.bounce.pack.toFixed(4)} m`);
  assert.ok(jog.into > -.0121, 'none of them swings into the body: ' + jog.into);
  const halt = kit(7, (s, t) => { s.want = t > 1 && t < 4 ? 5.6 : 0; }); assert.ok(halt.swing.bag > .1 && halt.swing.pack > .04 && halt.into > -.0121 && halt.last > 4.2 && halt.last < 6.5, `a runner who pulls up: they swing on and are still again (bag ${halt.swing.bag.toFixed(3)}, pack ${halt.swing.pack.toFixed(3)}, still by ${halt.last.toFixed(1)} s)`);
  const idle = kit(4, s => { s.want = 0; }, 1); assert.ok(Math.max(...Object.values(idle.swing)) < .004 && Math.max(...Object.values(idle.bounce)) < .0003, 'standing, they hang still: ' + JSON.stringify(idle.swing));
  // a thing goes back exactly as it was; seen from further off nothing swings; apply: false only works the swing out
  { const b = halt.T.bag.thing, rest = halt.T.bag.rest; halt.p.rig.follow.still(); assert.ok(b.position.distanceTo(rest) < 1e-12 && Math.abs(b.quaternion.w - 1) < 1e-12, 'put back as it was');
    const far = kit(4, (s, t, p) => { p.rig.fine = false; s.want = t > 1 ? 5.6 : 0; }); assert.ok(Math.max(...Object.values(far.swing)) === 0, 'not close up: nothing swings');
    const own = kit(4, (s, t) => { s.want = t > 1 ? 5.6 : 0; }, 0, { apply: false }); assert.ok(own.swing.bag > .05 && own.T.bag.thing.quaternion.w === 1 && own.T.bag.thing.position.distanceTo(own.T.bag.rest) === 0, 'apply: false: worked out, and the thing left alone'); }
  // hair that hangs (human.js hairL/R/B, down): as the head nods and tilts it keeps hanging toward the ground, and swings as the body goes
  { const { Vector3: V3 } = await import('three'), p = skeleton({}), b = new Object3D(); b.position.set(.055, -.03, -.01); p.bones.head.add(b);
    const h = p.rig.hang(b, { swing: .045, bounce: 0, stiff: 38, damp: 5.5, most: .45, down: .85 }), Y = new V3();
    const upOf = () => { b.updateWorldMatrix(true, false); const e = b.matrixWorld.elements; return Y.set(e[4], e[5], e[6]).normalize().y; }, headUp = () => { const e = p.bones.head.matrixWorld.elements; return Y.set(e[4], e[5], e[6]).normalize().y; };
    p.rig.play('idle', { fade: 0 }); let most = 0;
    for (let i = 0; i < 240; i++) { const k = Math.min(1, i / 60); p.rotation.set(.5 * k, 0, .3 * k); p.rig.update(dt); p.updateMatrixWorld(true); most = Math.max(most, Math.abs(h.x) + Math.abs(h.z)); }
    const hu = headUp(), bu = upOf(), deg = v => (Math.acos(Math.min(1, v)) * 180 / Math.PI).toFixed(0);
    assert.ok(hu < .9 && bu > hu + .07 && bu > .95, `long hair keeps hanging as the head nods and tilts: its bone ${deg(bu)} degrees off straight, the head ${deg(hu)}`); }
  // and what it costs: a person's update with all of it against one as drawn
  { const mk = on => { const p = skeleton({}); p.rig.steps = false; if (!on) { p.rig.momentum = false; p.rig.follow = null; } return p; }, time = p => { let s = 0; const t0 = performance.now(); for (let i = 0; i < 20000; i++) { s += .0003; p.position.z = s * 3; if (i % 240 < 120) p.rig.blend(STR, 3.3); else p.rig.play('idle', { fade: .22 }); p.rig.update(dt, { speed: 3.3 }); } return (performance.now() - t0) / 20000 * 1000; };
    time(mk(true)); time(mk(false)); const a = time(mk(true)), b = time(mk(false)); assert.ok(a - b < 12, `momentum and follow-through cost ${(a - b).toFixed(1)} microseconds a person an update`); }
  console.log('gs.models: momentum between moves (a joint keeps its speed into the new move, no knee bends back, a cut is a cut) and follow-through (arms, head, rib cage, shoulders; a bag, a canteen, a holster and a pack that swing and bounce; still in a steady walk, at a stroke, far off) ok');
}

// what a phone keeps of sculpted people (gs-people): by size and by when each was last used, not a count that one big game fills
{
  const { outOf } = await import('../../src/kit/models/human.js'), MB = 1048576, at = (t, mb) => ({ t, b: mb * MB });
  const kept = [['a', at(5, 10)], ['b', at(9, 10)], ['c', at(1, 10)], ['d', at(7, 10)]];
  assert.deepEqual(outOf(kept, 100 * MB, 600), [], 'all of it fits: nothing goes');
  assert.deepEqual(outOf(kept, 25 * MB, 600), ['a', 'c'], 'over the size: the ones used longest ago go, the two used last stay');
  assert.deepEqual(outOf(kept, 100 * MB, 3), ['c'], 'over the count: the oldest goes');
  assert.deepEqual(outOf([['big', at(9, 400)], ['old', at(1, 1)]], 256 * MB, 600), ['old'], 'the newest stays whatever its size (it was just made, and is about to be used)');
  assert.deepEqual(outOf([['x', 5], ['y', 9], ['z', at(7, 2)]], 3.6 * MB, 600), ['x'], 'a piece saved before sizes were kept counts as an average one (1.5 MB), by its time');
  const many = Array.from({ length: 70 }, (_, i) => ['p' + i, at(i, .7)]);
  assert.deepEqual(outOf(many), [], 'a big game\'s people and the next game\'s are all kept (it was the newest 40 pieces, less than two big games make)');
  console.log('gs.models: saved people kept by size and last use (the newest always, old records as average ones) ok');
}

// At chase distance only the larger garment bones keep following motion.
// Moving back out to the far mesh must reset the springs, including velocity.
{
  const { skeleton } = await import('../../src/kit/models/human.js');
  const { Group } = await import('three');
  const p = skeleton({}), rig = p.rig;
  const hang = () => {
    const bone = new Group();
    p.add(bone);
    return rig.hang(bone, { swing: .03 });
  };
  const hem = hang(), small = hang();
  hem.cloth = true;
  rig.follow.clothAtDistance = true;
  rig.fine = false;
  rig.near = true;
  for (let i = 0; i < 9; i++) {
    p.position.z += i < 4 ? 0 : .05;
    rig.update(1 / 30);
  }
  assert.ok(hem.has && Math.abs(hem.x) > .001);
  assert.equal(small.has, false);
  rig.near = false;
  rig.update(1 / 30);
  assert.equal(hem.x, 0);
  assert.equal(hem.vx, 0);
  assert.equal(hem.has, false);
}

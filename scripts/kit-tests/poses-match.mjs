// Kit test part "poses-match": node scripts/kit-test.mjs poses-match   (every part: npm run kit-test)
import assert from 'node:assert/strict';

// Motion matching in gs.poses (Rob's plan to take the engine past Sleeping Dogs, step 14): a library of moves made in code
// (walks, jogs and runs along starts, stops, turns and circles, their steps really taken), searched a few times a second for
// the frame that fits where the stick says to go, jumps between frames carried over so nothing pops, and the feet kept down
{
  const t0 = performance.now();
  const THREE = await import('three'), { MotionMatch, motionLibrary, person, Rig, LIFELIKE } = await import('../../src/kit/poses.js');
  const { spring, turnSpring } = await import('../../src/kit/motion-match.js');
  // the controller's springs: they reach what the stick asks, and a heading goes the short way round
  const s = { x: 0, z: 0, vx: 0, vz: 0, ax: 0, az: 0 }; for (let i = 0; i < 120; i++) spring(s, 0, 3, .22, 1 / 60);
  assert.ok(Math.abs(s.vz - 3) < .03 && Math.abs(s.vx) < 1e-9 && s.z > 4.5 && s.z < 6, `the spring gets up to speed (${s.vz.toFixed(3)} m/s, ${s.z.toFixed(2)} m)`);
  const h = { yaw: 3, w: 0 }; turnSpring(h, -3, .14, 1 / 60); assert.ok(h.yaw > 3 || h.yaw < -3, 'turns the short way round, through the back');
  // the library: made once, every course in it, some feet down in it
  const L = motionLibrary();
  assert.ok(L.frames > 3000 && L.ms < 4000 && L.courses.length > 30 && L.poses.length === L.drawn.length && motionLibrary() === L, `a library of ${L.frames} frames from ${L.courses.length} courses in ${L.ms.toFixed(0)} ms, made once`);
  const down = [0, 0, 0, 0]; for (const f of L.feet) down[f]++; assert.ok(down[1] > 300 && down[2] > 300 && down[3] > 100, 'it knows which feet are down');
  // one stick course for everyone: stand, jog off, run, turn hard right, slow to a walk, turn back, stop
  const stick = t => t < .5 ? [0, 0] : t < 2.5 ? [0, 3.2] : t < 4.5 ? [0, 5.4] : t < 6.5 ? [5.4, 0] : t < 8 ? [1.4, 0] : t < 9.5 ? [-1, -1] : [0, 0];
  const BW = { idle: 0, walk: 1.4, jog: 3.2, run: 5.4 }, dt = 1 / 60, T = 11;
  const play = kind => {
    const man = person({ hair: null }); let rig = man.rig;
    if (kind !== 'plain' && kind !== 'locked') rig = man.rig = new Rig(rig.parts, { height: 1.8, poses: LIFELIKE, weight: 1, body: man, momentum: true });
    if (kind === 'blend') rig.steps = false;
    const mm = kind === 'matched' || kind === 'locked' ? new MotionMatch(rig) : null, c = { x: 0, z: 0, vx: 0, vz: 0, ax: 0, az: 0 }, f = { yaw: 0, w: 0 };
    const bones = man.mesh.skeleton.bones, feet = ['footL', 'footR'].map(n => bones.find(b => b.name === n)), v = new THREE.Vector3(), at = [];
    let landed = 0, stopAt = null, ms = 0;
    for (let i = 0; i < T / dt; i++) {
      const t = i * dt, [gx, gz] = stick(t), t1 = performance.now(); let st;
      if (mm) st = mm.step(dt, { x: gx, z: gz });
      else { spring(c, gx, gz, .22, dt); if (gx || gz) turnSpring(f, Math.atan2(gx, gz), .14, dt); else f.w *= Math.exp(-dt * 8); st = { x: c.x, z: c.z, yaw: f.yaw, speed: Math.hypot(c.vx, c.vz) }; }
      man.position.set(st.x, 0, st.z); man.rotation.y = st.yaw; man.updateMatrixWorld(true);
      if (mm) rig.update(dt, { speed: st.speed }); else { rig.blend(BW, st.speed); rig.update(dt, { speed: st.speed, turn: f.w }); }
      ms += performance.now() - t1; man.updateMatrixWorld(true);
      feet.forEach((b, k) => { b.getWorldPosition(v); at.push([k, v.x, v.y, v.z]); });
      landed += rig.stride?.feet?.filter(q => q.landed).length || 0;
      if (t > 9.5 && stopAt == null && st.speed < .05) stopAt = t - 9.5;
    }
    // a foot near the ground (its lowest few hundredths) that moves along it is sliding
    const ys = at.map(r => r[2]).sort((a, b) => a - b), lim = ys[ys.length * .03 | 0] + .025; let slide = 0, n = 0;
    for (let i = 2; i < at.length; i++) { const a = at[i - 2], b = at[i]; if (a[2] < lim && b[2] < lim) { slide += Math.hypot(b[1] - a[1], b[3] - a[3]); n++; } }
    return { kind, slide: slide / Math.max(1, n) * 60, floor: ys[0], landed, stopAt, ms: ms / (T / dt), mm, rig };
  };
  const R = Object.fromEntries(['plain', 'blend', 'steps', 'matched', 'locked'].map(k => [k, play(k)]));
  const { matched: M, steps: S, locked: K, plain: P } = R;
  // matched, a person who takes real steps slides about as little as today's walk with its steps, and never sinks into the ground
  assert.ok(M.slide < S.slide * 1.4 && M.slide < R.blend.slide * .6, `matched feet slide ${(M.slide * 100).toFixed(1)} cm/s (today's walk with its steps ${(S.slide * 100).toFixed(1)}, without ${(R.blend.slide * 100).toFixed(1)})`);
  assert.ok(M.floor > S.floor - .02, `the feet stay on the ground (lowest ${M.floor.toFixed(3)} m, today's ${S.floor.toFixed(3)})`);
  // the feet a rig without steps of its own has down are locked where they were put down
  assert.ok(K.slide < P.slide * .5, `locked feet slide ${(K.slide * 100).toFixed(1)} cm/s (the plain walk ${(P.slide * 100).toFixed(1)})`);
  // footsteps for a game's sounds, either way; it comes to rest after the stick lets go, on a stop from the library
  assert.ok(M.landed > 10 && K.landed > 10, `footsteps heard (${M.landed}, ${K.landed})`);
  assert.ok(M.stopAt != null && M.stopAt < 1.5 && /stop|stood/.test(M.mm.course), `stops in ${M.stopAt?.toFixed(2)} s, playing "${M.mm.course}"`);
  // cheap: a search a tenth of a second, each well under a millisecond here
  const per = M.mm.ms / M.mm.searches;
  assert.ok(M.mm.searches >= 100 && per < 2 && M.mm.jumps > 3, `${M.mm.searches} searches at ${per.toFixed(3)} ms, ${M.mm.jumps} jumps`);
  // and the rig goes back to its own moves
  M.mm.stop(); assert.ok(M.rig.weight === 1 && M.rig.stride && !M.rig.stride.mm && M.rig.stride.feet, 'stop() hands the rig back its sway and steps');
  console.log(`poses motion matching: ${L.frames} frames in ${L.ms.toFixed(0)} ms, feet slide ${(M.slide * 100).toFixed(1)} cm/s (today's ${(S.slide * 100).toFixed(1)}, plain blend ${(R.blend.slide * 100).toFixed(1)}), locked ${(K.slide * 100).toFixed(1)} (plain ${(P.slide * 100).toFixed(1)}), stops in ${M.stopAt.toFixed(2)} s, ${per.toFixed(3)} ms a search, ${M.ms.toFixed(3)} ms a frame (today's ${S.ms.toFixed(3)}) ok (${(performance.now() - t0).toFixed(0)} ms)`);
}

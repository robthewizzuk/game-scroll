// Kit test part "city-busy": node scripts/kit-test.mjs city-busy   (every part: npm run kit-test)
import assert from 'node:assert/strict';
await (await import('../../src/kit/models/field.js')).thinReady;   // the mesh simplifier, which the app waits for while the 3D parts load

// Busy streets in gs.city (Rob's plan to take the engine past Sleeping Dogs, step 13): umbrellas up in the rain, a hawker behind
// every market stall, a ring of the street's own people that gathers round a fight (some filming it, some cheering), and the
// moves they need, written into the crowd's texture like the rest
{
  const t0 = performance.now();
  const THREE = await import('three'), { Crowd } = await import('../../src/kit/props.js'), { person } = await import('../../src/kit/poses.js');
  const { addMoves, gather, hawkersOf, Brollies, carries } = await import('../../src/kit/city-life.js');
  const { layout, groundAt, KERB } = await import('../../src/kit/city.js'), { rng } = await import('../../src/kit/math.js');
  await (await import('three/examples/jsm/libs/meshopt_simplifier.module.js')).MeshoptSimplifier.ready;
  // the moves: filming and the umbrella stood still are one pose each; the umbrella walk keeps the walk's stride
  const man = person({ hair: null }); addMoves(man.rig);
  const scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera(40, 16 / 9, .1, 400);
  const crowd = new Crowd({ scene, cam }, { of: [man], moves: ['idle', 'walk', 'film', 'cheer', 'hawk', 'brolly', 'brollyStand'] }), P = crowd.kinds[0].plan;
  assert.deepEqual(Object.keys(P), ['idle', 'walk', 'film', 'cheer', 'hawk', 'brolly', 'brollyStand'], 'every street move is in the crowd\'s texture');
  assert.ok(P.film.n === 1 && P.brolly.rate === P.walk.rate && P.brolly.loop && P.cheer.per > 0 && P.hawk.per > 0, 'filming is held still, the umbrella walk keeps the stride, cheering and calling out go by the clock');
  // the umbrella walk is the walk with the right arm up: the legs the same, the right hand higher
  const at = (move, ph, bone) => { const r = man.rig; r.blendOn = false; r.blendK = 0; r.bw = null; r.top = null; r.topOn = false; r.topW = 0; r.fadeT = 0; r.weight = 0; r.layers = [{ name: move, w: 1, phase: ph, pin: true }]; r.update(0); man.updateMatrixWorld(true); return man.mesh.skeleton.bones.find(b => b.name === bone).getWorldPosition(new THREE.Vector3()); };
  const hand = (move, ph) => { at(move, ph, 'foreR'); return man.mesh.skeleton.bones.find(b => b.name === 'foreR').localToWorld(new THREE.Vector3(0, -.27, 0)); };
  const handW = hand('walk', .3), handB = hand('brolly', .3), footW = at('walk', .3, 'footL'), footB = at('brolly', .3, 'footL');
  assert.ok(handB.y > handW.y + .25 && handB.z > .15, `the hand holds the umbrella up in front (${handW.y.toFixed(2)} -> ${handB.y.toFixed(2)} m)`); assert.ok(footW.distanceTo(footB) < 1e-6, 'the legs walk as before');
  // and the umbrella's shaft comes down to that hand (Brollies, for someone at 0, 0 facing +z)
  { const B = new Brollies(new THREE.Group(), 2), m4 = new THREE.Matrix4(); B.begin(); B.add(0, 0, 0, 0, 1, 0, false); B.end(); B.mesh.getMatrixAt(0, m4);
    const foot = new THREE.Vector3(0, -.815, 0).applyMatrix4(m4); assert.ok(foot.distanceTo(handB) < .12, `the shaft's foot in the hand (${foot.distanceTo(handB).toFixed(3)} m off)`); B.dispose(); }
  // the hawkers: one behind each stall's table, on the building's side of it, facing the street
  const p = layout({ seed: 3, blocks: [4, 5], style: 'hillside' }), H = hawkersOf(p, 6);
  assert.ok(H.length === p.stalls && H.length > 4, `a hawker a stall (${H.length})`);
  let i = 0; for (const b of p.buildings) for (const s of b.stalls || []) {
    const h = H[i++]; assert.ok(h.x > s.x0 && h.x < s.x1 && (s.n > 0 ? h.z < s.z0 && h.turn === 0 : h.z > s.z1 && h.turn === Math.PI), 'behind the table, facing out');
    assert.ok(Math.abs(h.y - groundAt(p, s.x0, s.z0) - KERB) < .3 && h.kind >= 0 && h.kind < 6, 'on the pavement, one of the city\'s people');
  }
  assert.equal(hawkersOf(layout({ seed: 3, blocks: 4, style: 'downtown' })).length, 0, 'no market, no hawkers');
  // a little over half carry an umbrella, the same people every time
  let n = 0; for (let id = 1; id <= 2000; id++) n += carries({ id }) ? 1 : 0;
  assert.ok(n > 1000 && n < 1200 && carries({ id: 7 }) === carries({ id: 7 }), `about half carry one (${n} of 2000)`);
  const g = new THREE.Group(), B = new Brollies(g, 8);
  B.begin(); for (let k = 0; k < 12; k++) B.add(k, 0, 0, k, 1, k, false); B.end();
  assert.ok(B.n === 8 && B.mesh.count === 8 && B.mesh.visible && B.mesh.instanceColor.array[0] > 0 || B.mesh.instanceColor.array[1] >= 0, 'umbrellas up to the most it holds');
  const m = new THREE.Matrix4(), v = new THREE.Vector3(); B.mesh.getMatrixAt(0, m); v.setFromMatrixPosition(m); assert.ok(v.y > 1.9 && v.y < 2.2, 'held over the head');
  B.begin(); B.end(); assert.ok(!B.mesh.visible && B.mesh.count === 0, 'none in the dry'); B.dispose();
  // the ring: people walk over to a ring round the fight, face it and watch; called again it keeps them, topped up
  const R = rng(5), folk = Array.from({ length: 60 }, (_, k) => ({ id: k + 1, x: (R() - .5) * 60, z: (R() - .5) * 60, heading: 0, down: 0, panic: 0, act: null, free: null, wait: 0, cross: null }));
  folk[3].down = 2; folk[4].cop = true;
  const L = { list: folk, R, ring: () => 'a block\'s pavement' }, fight = { x: 2, z: -3 };   // (People's own ring(b) left alone)
  const ring = gather(L, fight, { r: 4.5, n: 14 });
  assert.ok(ring.length === 14 && !ring.includes(folk[3]) && !ring.includes(folk[4]), 'fourteen come over (not the one lying down, not the police)');
  const near = folk.filter(q => !ring.includes(q) && q.down <= 0 && !q.cop).map(q => Math.hypot(q.x - fight.x, q.z - fight.z));
  assert.ok(ring.every(q => Math.hypot(q.x - fight.x, q.z - fight.z) <= Math.min(...near) + 1e-9), 'the nearest come');
  const moves = {};
  for (const q of ring) {
    const d = Math.hypot(q.free.x - fight.x, q.free.z - fight.z); assert.ok(d >= 4.5 && d < 6, 'each to a spot on the ring');
    q.x = q.free.x; q.z = q.free.z; q.free.then(q); moves[q.act.move] = (moves[q.act.move] || 0) + 1;
    assert.ok(Math.abs(Math.atan2(fight.x - q.x, fight.z - q.z) - q.act.face) < 1e-9 && q.act.t >= 12, 'facing the fight, for a while');
  }
  assert.ok(moves.film > 0 && (moves.cheer || 0) + (moves.idle || 0) > 0, 'some film it, the rest cheer or watch: ' + JSON.stringify(moves));
  const spots = ring.map(q => [q.x, q.z]); let close = 9; for (let a = 0; a < spots.length; a++) for (let b = a + 1; b < spots.length; b++) close = Math.min(close, Math.hypot(spots[a][0] - spots[b][0], spots[a][1] - spots[b][1]));
  assert.ok(close > .6, `spread round it (${close.toFixed(2)} m apart at least)`);
  ring[0].panic = 3;
  const again = gather(L, { x: 2.5, z: -3 }, { n: 16, t: 20 });
  assert.ok(again.length === 16 && ring.slice(1).every(q => again.includes(q)) && !again.includes(ring[0]) && ring[1].act.t >= 20, 'called again it keeps them watching, without one who ran, and tops it up');
  const there = gather(L, { x: -20, z: 20 }, { n: 5 });
  assert.ok(there.length === 5 && ring[2].watching == null, 'a fight somewhere else starts a ring of its own');
  assert.ok(typeof L.ring === 'function' && L.gathering.list === there, 'the ring watching is People.gathering, apart from its pavement rings');
  console.log(`city busy streets: film, cheer, hawk and umbrella moves in the crowd, ${H.length} hawkers at ${p.stalls} stalls, ${n} of 2000 with umbrellas, a ring of 14 (${JSON.stringify(moves)}) ok (${(performance.now() - t0).toFixed(0)} ms)`);
}

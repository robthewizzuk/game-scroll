// Kit test part "models-recipes": node scripts/kit-test.mjs models-recipes   (every part: npm run kit-test)
import assert from 'node:assert/strict';

// gs.models material recipes: each tiles seamlessly (the same at p and p + one tile), with finite numbers
{
  const { JS } = await import('../../src/kit/models/ops.js'), { RECIPES, lookK } = await import('../../src/kit/models/recipes.js');
  for (const [n, R] of Object.entries(RECIPES)) {
    const K = lookK(R, R.look, JS);
    for (let i = 0; i < 60; i++) {
      const x = (i * .618) % R.P, y = (i * .377) % R.P, a = R.f(JS, { x, y }, K);
      for (const b of [R.f(JS, { x: x + R.P, y }, K), R.f(JS, { x, y: y + R.P }, K)]) {
        assert.ok(Math.abs(a.h - b.h) < 1e-6 && Math.abs(a.rough - b.rough) < 1e-6 && a.col.every((v, j) => Math.abs(v - b.col[j]) < 1e-6), `${n} tiles at ${x}, ${y}`);
      }
      for (const v of [a.h, a.rough, a.metal, ...a.col]) assert.ok(Number.isFinite(v), `${n} gives numbers`);
      // (a recipe not marked `metal` has none anywhere: its material is given no metal picture to read, materials.js)
      if (!R.metal) assert.equal(a.metal, 0, `${n} is not marked metal, and has none at ${x}, ${y}`);
    }
  }
  // every pattern (camo, dots, checks, tartan, leopard, zebra, tiger, rainbow, glitter, gingham) tiles too, at any count
  { const R = RECIPES.pattern;
    for (let kind = 0; kind < 10; kind++) for (const count of [3, 4, 5]) {
      const K = lookK(R, { ...R.look, kind, count }, JS);
      for (let i = 0; i < 30; i++) {
        const x = (i * .618) % R.P, y = (i * .377) % R.P, a = R.f(JS, { x, y }, K);
        for (const b of [R.f(JS, { x: x + R.P, y }, K), R.f(JS, { x, y: y + R.P }, K)]) assert.ok(a.col.every((v, j) => Math.abs(v - b.col[j]) < 1e-6), `pattern ${kind} (count ${count}) tiles at ${x}, ${y}`);
      }
    }
  }
  console.log('gs.models: material recipes tile ok');
  // paint damage (recipes.js paintDmg): more wear chips more of the paint to the undercoat, a plain-number look key stays a number
  { const R = RECIPES.paint, chips = wear => { const K = lookK(R, { ...R.look, wear }, JS); let n = 0; for (let i = 0; i < 400; i++) n += R.f(JS, { x: (i * .618) % 4, y: (i * .377) % 4 }, K).metal; return n; };
    assert.equal(typeof lookK(R, R.look, JS).wear, 'number', 'wear stays a number'); assert.ok(chips(.9) > chips(.35) * 1.5 && chips(.05) < chips(.35), `paint chips grow with wear (${chips(.05).toFixed(1)}, ${chips(.35).toFixed(1)}, ${chips(.9).toFixed(1)})`); }
  // gs.hd.mark (decal-marks.js) and v.look's presets (look-presets.js): the options v.decal takes, each mood complete
  { const { mark, marks } = await import('../../src/kit/decal-marks.js'), { LOOKS } = await import('../../src/kit/look-presets.js');
    assert.ok(marks.length >= 14 && marks.includes('hazard') && marks.includes('rust'), 'the kinds of mark');
    const h = mark('hazard'), st = mark('stencil', { text: 'NO PARKING' }), sc = mark('scorch', { size: 2 });
    assert.ok(typeof h.paint === 'function' && h.angle === 0 && sc.angle === undefined && h.key !== mark('hazard', { sign: 'bolt' }).key && h.key === mark('hazard').key, 'upright kinds come upright, the same options the same picture');
    assert.ok(st.size[0] > st.size[1] * 3 && Math.max(sc.size[0], sc.size[1]) === 2, 'a long stencil is wide; a number size scales the kind\'s own shape');
    assert.throws(() => mark('nope'), /no kind/);
    for (const [n, L] of Object.entries(LOOKS)) for (const k of ['bg', 'sky', 'ground', 'amb', 'sun', 'air', 'grade', 'glare', 'exposure', 'bloom', 'lut', 'weather']) assert.ok(L[k] !== undefined, `look '${n}' sets ${k}`);
    for (const L of Object.values(LOOKS)) { const c = L.lut(.2, .5, .8); assert.ok(c.length === 3 && c.every(v => v >= 0 && v <= 1), 'a look table keeps colours in range'); }
    console.log('gs.hd: marks and looks ok'); }
  // wear: a box's edges come out convex, its face middles flat; snow lands on top, grime at the foot
  const T = await import('three'), { wear, curvature } = await import('../../src/kit/models/wear.js');
  const box = new T.Mesh(new T.BoxGeometry(1, 1, 1, 4, 4, 4), new T.MeshStandardMaterial()), { curve } = curvature(box.geometry), P = box.geometry.attributes.position;
  for (let i = 0; i < P.count; i++) {
    const v = [P.getX(i), P.getY(i), P.getZ(i)].map(Math.abs), edge = v.filter(a => a > .5 - 1e-6).length >= 2, middle = v.filter(a => a < .2).length === 2;
    if (edge) assert.ok(curve[i] > .05, `box edge convex at vertex ${i}`); if (middle) assert.ok(Math.abs(curve[i]) < 1e-6, `box face flat at vertex ${i}`);
  }
  const old = box.material; wear(box, { snow: 1, dirt: 1, edges: 0 }); assert.ok(box.material !== old && box.material.vertexColors && !old.vertexColors, 'wear copies the material');
  const C = box.geometry.attributes.color, Q = box.geometry.attributes.position; let top = 0, foot = 1e9;
  for (let i = 0; i < Q.count; i++) { const l = C.getX(i) + C.getY(i) + C.getZ(i); if (Q.getY(i) > .49 && Math.abs(Q.getX(i)) < .3 && Math.abs(Q.getZ(i)) < .3) top = Math.max(top, l); if (Q.getY(i) < -.45) foot = Math.min(foot, l); }
  assert.ok(top > 3 && foot < 2, `snow on top (${top}), grime at the foot (${foot})`);
  console.log('gs.models: wear ok');
  // sculpt: a ball comes out round (every point about r from the middle, normals pointing out), a carved hole is a hole
  const { sculpt } = await import('../../src/kit/models/sculpt.js');
  const sg = sculpt([{ ball: .5, at: [0, 1, 0] }], { res: 32 }), SP = sg.attributes.position, SN = sg.attributes.normal;
  for (let i = 0; i < SP.count; i += 7) {
    const x = SP.getX(i), y = SP.getY(i) - 1, z = SP.getZ(i), r = Math.hypot(x, y, z);
    assert.ok(Math.abs(r - .5) < .02, `sculpted ball radius ${r}`); assert.ok((x * SN.getX(i) + y * SN.getY(i) + z * SN.getZ(i)) / r > .95, 'sculpt normals point out');
  }
  { const a = sg.index.array, P = SP; let out = 0; for (let t = 0; t < a.length; t += 3) { const [i, j, k] = [a[t], a[t + 1], a[t + 2]], ux = P.getX(j) - P.getX(i), uy = P.getY(j) - P.getY(i), uz = P.getZ(j) - P.getZ(i), vx = P.getX(k) - P.getX(i), vy = P.getY(k) - P.getY(i), vz = P.getZ(k) - P.getZ(i);
    out += (uy * vz - uz * vy) * P.getX(i) + (uz * vx - ux * vz) * (P.getY(i) - 1) + (ux * vy - uy * vx) * P.getZ(i) > 0 ? 1 : -1; } assert.ok(out === a.length / 3, 'sculpt faces turned out'); }
  assert.ok(sculpt([{ ball: .5, at: [0, 1, 0] }], { res: 32 }) === sg, 'sculpt reuses the same shapes');
  const holed = sculpt([{ box: [1, 1, .4] }, { cylinder: [.2, 1], rot: [Math.PI / 2, 0, 0], cut: true }], { res: 40 }), HP = holed.attributes.position;
  let inHole = 0; for (let i = 0; i < HP.count; i++) if (Math.hypot(HP.getX(i), HP.getY(i)) < .15) inHole++;
  assert.ok(inHole === 0, 'carved hole is empty');
  console.log('gs.models: sculpt ok');
  // a finer person (gs.models.human's build): parts smoothed, one group per material covering every triangle, weights summing to 1
  {
    const { personParts, assemble } = await import('../../src/kit/skin.js'), { LoopSubdivision } = await import('three-subdivide/src/index.js');
    const plain = await import('../../src/kit/poses.js').then(m => m.person()), fine = assemble(personParts({}), { smooth: 1, subdivide: (g, n) => LoopSubdivision.modify(g, n, {}), mats: { body: new T.MeshStandardMaterial(), skin: new T.MeshStandardMaterial(), legs: new T.MeshStandardMaterial(), shoes: new T.MeshStandardMaterial() } });
    const g = fine.mesh.geometry, tris = g.index.count / 3;
    assert.ok(g.attributes.position.count > plain.mesh.geometry.attributes.position.count * 2, 'smoothed person is finer');
    assert.ok(Array.isArray(fine.mesh.material) && fine.mesh.material.length === 4 && g.groups.reduce((a, x) => a + x.count, 0) / 3 === tris, 'groups cover every triangle');
    const W = g.attributes.skinWeight; for (let i = 0; i < W.count; i += 11) assert.ok(Math.abs(W.getX(i) + W.getY(i) + W.getZ(i) + W.getW(i) - 1) < 1e-4, 'weights sum to 1');
    assert.ok(g.morphAttributes.position.length === 7 && fine.rig && fine.face, 'face shapes, rig and face');
  }
  console.log('gs.models: finer person ok');
  // people sculpted from soft shapes (gs.models.human): the field meshes a ball true to size and knows whose surface is whose;
  // a hand and a helmet come out as packed pieces with three levels of detail, whole weights and their bones
  {
    const F = await import('../../src/kit/models/field.js'), HS = await import('../../src/kit/models/human-shapes.js'); await F.thinReady;
    const m = F.mesh([{ ball: .1, at: [0, .2, 0], slot: 'a' }, { box: [.3, .02, .3], at: [0, .08, 0], slot: 'b', blend: .01 }], { cell: .01, keep: 1 });
    let worst = 0; for (let i = 0; i < m.n; i++) { const y = m.P[i * 3 + 1]; if (y > .2) worst = Math.max(worst, Math.abs(Math.hypot(m.P[i * 3], y - .2, m.P[i * 3 + 2]) - .1)); }
    assert.ok(m.n > 300 && worst < .003, 'a ball meshes true to size: off by ' + worst);
    assert.ok(new Set(m.own).size === 2 && m.ao.every(v => v >= 0 && v <= 1), 'each point knows its shape and how open it is');
    const thin = F.mesh([{ ball: .1, at: [0, .2, 0] }], { cell: .008, keep: .2 }); assert.ok(thin.I.length < F.mesh([{ ball: .1, at: [0, .2, 0] }], { cell: .008 }).I.length * .35, 'thinned before the fine work');
    const hand = HS.sculpt({ kind: 'hand', a: { limbs: 1, grip: 0, gloves: 0 } });
    assert.ok(hand.n > 400 && hand.P.length === hand.n * 3 && hand.N instanceof Int16Array && hand.ao instanceof Uint8Array, 'a hand: packed arrays');
    assert.ok(hand.I[0].length > hand.I[1].length && hand.I[1].length > hand.I[2].length && hand.I[2].length >= 3, 'three levels of detail: ' + hand.I.map(i => i.length / 3));
    assert.ok(hand.names.length === 15 && hand.names.includes('handL') && ['thumb1L', 'thumb2L', 'index1L', 'index2L', 'index3L', 'little3L'].every(b => hand.names.includes(b)), 'a hand rides its own bone and fourteen finger bones: ' + hand.names); assert.ok(hand.slots.includes('skin'));
    for (let i = 0; i < hand.n; i += 7) assert.equal(hand.SW[i * 4] + hand.SW[i * 4 + 1] + hand.SW[i * 4 + 2] + hand.SW[i * 4 + 3], 255, 'weights are whole');
    const right = HS.mirrored(hand); assert.ok(right.names.includes('handR') && right.names.every(b => b.endsWith('R'))); assert.ok(right.P[0] === -hand.P[0] && right.I[0][1] === hand.I[0][2], 'the other hand: turned over');
    const sp = { build: { shoulders: 1, chest: 1, waist: 1, hips: 1, limbs: 1, bust: 0, neck: 1 }, top: { kind: 'tunic', sleeves: 'long', pockets: 4, buttons: '#888', collar: '#333' }, legs: { kind: 'trousers' }, feet: { kind: 'tall' }, face: { jaw: 1 }, hat: { kind: 'helmet', colour: '#444' }, belt: { colour: '#222' }, web: null, extras: {}, pack: null, gear: [], hands: 'open', gloves: null, hair: '#333', hairStyle: 'short', moustache: false };
    const jobs = HS.jobsFor(sp), again = HS.jobsFor({ ...sp, top: { ...sp.top, buttons: '#abc', collar: '#def' }, hat: { kind: 'helmet', colour: '#f00' } });
    assert.deepEqual(jobs.map(j => j.kind), ['trunk', 'hand', 'head', 'hat', 'collar']); assert.deepEqual(jobs.map(j => j.key), again.map(j => j.key), 'colours do not change what is sculpted');
    const hat = HS.sculpt(jobs[3]); assert.ok(hat.n > 300 && hat.slots.includes('helm') && hat.names[0] === '$', 'a helmet on a bone of its own');
    // the arms are the trunk's own (one skin from the chest over the shoulder and down the arm): no piece of their own, and an armband or a short
    // sleeve is another trunk
    assert.ok(!jobs.some(j => j.kind === 'arm') && HS.jobsFor({ ...sp, top: { ...sp.top, band: '#dd0' } })[0].key !== jobs[0].key && HS.jobsFor({ ...sp, top: { ...sp.top, sleeves: 'short' } })[0].key !== jobs[0].key, 'the arms are sculpted with the trunk');
    // a kind that is not on the list is no hat and no pack, even a name every object answers to (a kind reaches the sculptor as text, over a worker message)
    for (const kind of ['constructor', 'toString', 'nonsuch']) {
      assert.deepEqual(HS.jobsFor({ ...sp, hat: { kind }, pack: { kind } }).map(j => j.kind), ['trunk', 'hand', 'head', 'collar'], 'no hat or pack of kind ' + kind);
      for (const what of ['hat', 'pack']) assert.throws(() => HS.sculpt({ kind: what, a: { kind } }), new RegExp(`no ${what} called '${kind}'`));
    }
    // what is worn round the neck is a piece of its own, finer than the trunk it stands on and moving with it (the trunk's bones): a collar
    // for every top but a round-necked one, with a scarf wound inside it or a scarf alone
    const round = { ...sp, top: { ...sp.top, kind: 'shirt', collar: false } }, kinds = q => HS.jobsFor(q).map(j => j.kind);
    assert.ok(!kinds(round).includes('collar') && kinds({ ...round, extras: { scarf: '#553' } }).includes('collar'), 'a round neck has no collar piece, unless a scarf is worn');
    const collarOf = q => HS.jobsFor(q).find(j => j.kind === 'collar'), col = HS.sculpt(collarOf(sp)), wound = HS.sculpt(collarOf({ ...sp, extras: { scarf: '#553' } }));
    assert.ok(col.n > 600 && col.slots.includes('trim') && !col.slots.includes('scarf') && wound.slots.includes('scarf') && wound.n > col.n, 'a collar, and one with a scarf in it: ' + [col.n, wound.n, col.slots, wound.slots]);
    assert.ok(col.names.includes('spine') && col.names.every(b => b === 'spine' || b.startsWith('collar')), 'a collar goes with the rib cage and the collar bones: ' + col.names);
    let top = 0, low = 9; for (let i = 0; i < col.n; i++) { top = Math.max(top, col.P[i * 3 + 1]); low = Math.min(low, col.P[i * 3 + 1]); } assert.ok(top > 1.57 && top < 1.6 && low > 1.47 && low < 1.52, 'it stands from inside the shoulders to under the jaw: ' + [low, top]);
    const tr = HS.sculpt(jobs[0]); assert.ok(!tr.slots.includes('trim'), 'and the trunk has none of it: ' + tr.slots);
    // and its arms, on the joints in between too: round each shoulder and elbow the skin goes with the joint that takes half the turn
    for (const n of ['armL', 'foreL', 'twistL', 'shoulderL', 'elbowL', 'armR', 'foreR', 'twistR', 'shoulderR', 'elbowR', 'hipL', 'kneeL', 'hipR', 'kneeR']) assert.ok(tr.names.includes(n), 'the trunk goes with ' + n + ': ' + tr.names);
    // a tunic's skirt: what of it does not follow the thighs hangs from the belt on a bone of its own and swings (rig.hang), and only a skirt does
    { let onHem = 0, most = 0; for (let i = 0; i < tr.n; i++) for (let k = 0; k < 4; k++) if (tr.names[tr.SI[i * 4 + k]] === 'hem' && tr.SW[i * 4 + k] > 0) { onHem++; most = Math.max(most, tr.SW[i * 4 + k] / 255); }
      const plainTrunk = HS.sculpt(HS.jobsFor({ ...sp, top: { ...sp.top, kind: 'shirt' } })[0]);
      assert.ok(tr.hang?.hem?.at?.[1] === 1 && onHem > 100 && most > .2 && most < .7 && !plainTrunk.hang?.hem && !plainTrunk.names.includes('hem'), `a tunic's skirt swings from the belt (${onHem} points, at most ${most.toFixed(2)} of each)`); }
    assert.ok(typeof HS.VERSION === 'string' && HS.VERSION.length > 4, 'the sculptor has a stamp for saved copies');
  }
  console.log('gs.models: sculpted people ok');
  // the fuller skeleton (human-shapes.js BONES, Rig's full option and fill()): a waist under the rib cage, a neck under the head, a
  // collar bone to each shoulder, a turn along each forearm, toes and fingers. The fifteen joints poses name end up turned exactly
  // as fifteen bones alone turn them, and the legs and feet stand exactly where they stood.
  {
    const HS = await import('../../src/kit/models/human-shapes.js'), { skeleton } = await import('../../src/kit/models/human.js'), { Rig, LIFELIKE } = await import('../../src/kit/poses.js'), T = await import('three');
    const OLD = ['hips', 'spine', 'head', 'armL', 'foreL', 'handL', 'armR', 'foreR', 'handR', 'legL', 'shinL', 'footL', 'legR', 'shinR', 'footR'];
    const OP = { spine: 'hips', head: 'spine', armL: 'spine', foreL: 'armL', handL: 'foreL', armR: 'spine', foreR: 'armR', handR: 'foreR', legL: 'hips', shinL: 'legL', footL: 'shinL', legR: 'hips', shinR: 'legR', footR: 'shinR' };
    const fifteen = () => {
      const B = {}; for (const b of OLD) { B[b] = new T.Bone(); B[b].name = b; }
      for (const b of OLD) { const a = HS.AT[b], p = OP[b]; if (p) { const pa = HS.AT[p]; B[b].position.set(a[0] - pa[0], a[1] - pa[1], a[2] - pa[2]); B[p].add(B[b]); } else B[b].position.set(...a); }
      const root = new T.Group(); root.add(B.hips); root.bones = B; root.rig = new Rig(B, { height: 1.8, poses: LIFELIKE, weight: 1 }); return root;
    };
    const a = fifteen(), b = skeleton(), wp = o => o.getWorldPosition(new T.Vector3()), wq = o => o.getWorldQuaternion(new T.Quaternion()); b.rig.manner = null;   // (as drawn: a person's own walk is manner.js's)
    const put = (pose, at = 0) => { for (const r of [a, b]) { r.rig.layers = [{ name: pose, w: 1, phase: at, pin: true }]; r.rig.state = pose; r.rig.update(0); r.updateMatrixWorld(true); } };
    assert.equal(Object.keys(b.bones).length, 85, 'eighty-five bones: thirty-five (eight of them joints in between, two that breathe and two biceps), fourteen to a hand and twenty-two in the face');
    {
      // the biceps bulge as the elbow bends (more on a muscled arm), and nothing poses them
      const { Bulge } = await import('../../src/kit/poses.js'), m = skeleton({ look: 'real', seed: 7, muscle: .9 }), s = skeleton({ look: 'real', seed: 7, muscle: .1 });
      for (const r of [m, s]) assert.ok(r.bones.bicepL instanceof Bulge && r.bones.bicepR instanceof Bulge && r.bones.bicepL.parent === r.bones.armL, 'a bicep on each upper arm');
      const h0 = m.bones.bicepL.position.clone(); m.updateMatrixWorld(true); assert.ok(m.bones.bicepL.position.distanceTo(h0) < 1e-9, 'a straight arm: the bicep where it was made');
      const bend = (r, a) => { r.bones.foreL.rotation.set(-a, 0, 0); r.bones.foreR.rotation.set(-a, 0, 0); r.updateMatrixWorld(true); return r.bones.bicepL.position.distanceTo(r.bones.bicepL.home); };
      const half = bend(m, Math.PI / 4), full = bend(m, Math.PI / 2), deep = bend(m, 2.4), slight = bend(s, Math.PI / 2);
      assert.ok(half > 0 && full > 1.8 * half && deep > full && full > .006 && full < .02, `a bent elbow swells the bicep, more the further it bends (${(half * 1e3).toFixed(1)}, ${(full * 1e3).toFixed(1)}, ${(deep * 1e3).toFixed(1)} mm)`);
      assert.ok(slight < .6 * full, `less on a slight arm (${(slight * 1e3).toFixed(1)} mm)`);
      assert.ok(m.bones.bicepR.position.distanceTo(m.bones.bicepR.home) > .006, 'both arms');
      // breathing: the chest and belly rise and fall by themselves, about fifteen times a minute at rest; faster and deeper after running
      const p = skeleton({ look: 'real', seed: 11 }), br = p.rig.breath, B2 = p.bones;
      assert.ok(br && p.rig.breath === br, 'a person breathes');
      const c0 = B2.chest.position.clone(), e0 = B2.belly.position.clone(), track = (secs, speed) => { let lo = 1, hi = -1, blo = 1, bhi = -1, ups = 0, was = 1; for (let t = 0; t < secs; t += 1 / 60) { br.step(1 / 60, speed); p.updateMatrixWorld(true); const z = B2.chest.position.z - c0.z, bz = B2.belly.position.z - e0.z; lo = Math.min(lo, z); hi = Math.max(hi, z); blo = Math.min(blo, bz); bhi = Math.max(bhi, bz); if (z > lo + .7 * (hi - lo) && was) { ups++; was = 0; } else if (z < lo + .3 * (hi - lo)) was = 1; } return { chest: hi - lo, belly: bhi - blo, ups }; };   // (a breath counted as it rises past seven tenths, once it has been below three)
      br.p = 0; const rest = track(16, 0);   // (from the start of a breath: the count doesn't hang on where in a breath it began)
      assert.ok(rest.chest > .0008 && rest.chest < .005 && rest.belly > .001 && rest.belly < .006, `a breath at rest moves the chest ${(rest.chest * 1e3).toFixed(1)} mm and the belly ${(rest.belly * 1e3).toFixed(1)} mm`);
      assert.ok(rest.ups >= 3 && rest.ups <= 5, `about fifteen breaths a minute at rest (${rest.ups} in 16 s)`);
      track(20, 6); assert.ok(br.puff > .5, 'running leaves a person out of breath: ' + br.puff.toFixed(2));
      const puffed = track(8, 0); assert.ok(puffed.chest > 1.3 * rest.chest && puffed.ups >= 3, `out of breath: deeper and faster (${(puffed.chest * 1e3).toFixed(1)} mm, ${puffed.ups} in 8 s)`);
      track(60, 0); assert.ok(br.puff < .15, 'and back to rest within a minute: ' + br.puff.toFixed(2));
      br.on = false; track(1, 0); assert.ok(B2.chest.position.distanceTo(c0) < 1e-4 + Math.abs(br.lag), 'a held breath is still');
      br.on = true; br.step(1 / 60, 0, false); assert.ok(B2.chest.position.distanceTo(c0) < 1e-9 && B2.belly.position.distanceTo(e0) < 1e-9, 'further off it costs nothing: at rest');
      // a heavy belly lags behind the hips as they drop, and settles
      const f = skeleton({ look: 'real', seed: 11, weight: 1 }), fb = f.rig.breath; fb.on = false; f.updateMatrixWorld(true); fb.step(1 / 60, 0);
      let most = 0; for (let k = 0; k < 60; k++) { f.bones.hips.position.y += k < 6 ? -.012 : k < 12 ? .012 : 0; f.updateMatrixWorld(true); fb.step(1 / 60, 0); most = Math.max(most, Math.abs(fb.lag)); }
      assert.ok(most > .001 && Math.abs(fb.lag) < .0003, `a heavy belly swings ${(most * 1e3).toFixed(1)} mm behind a drop and settles (${(fb.lag * 1e3).toFixed(2)} mm left)`);
      // wet, mud, dust and snow (person.grime, drawn on WebGPU): mud climbs a step at a time in mud, wet dries and snow melts, mud and dust stay,
      // and the elbows' and knees' bends are measured for the creases in the clothes there
      const { Grime } = await import('../../src/kit/models/human-life.js'), gq = skeleton({ look: 'real', seed: 4 }), gr = new Grime(gq.bones, [[.2, 1.16, 0], [-.2, 1.16, 0], [.1, .52, 0], [-.1, .52, 0]]);
      let steps = 0; while (gr.mud < .5 && steps < 500) { gr.soil('mud', .03); steps++; }
      assert.ok(steps > 12 && steps < 60, `mud halfway up the shins after ${steps} steps in mud`);
      for (let k = 0; k < 400; k++) gr.soil('mud', .05); assert.ok(gr.mud > .9 && gr.mud <= 1, 'and no higher than mid-thigh: ' + gr.mud.toFixed(2));
      gr.soil('snow', .05); gr.soil('sand'); assert.ok(gr.dust > 0 && gr.snow === 0, 'sand dusts; a step in snow leaves none on the shoulders');
      gr.wet = 1; gr.snow = 1; for (let t = 0; t < 120; t += .5) gr.step(.5);
      assert.ok(gr.wet > .4 && gr.wet < .6 && gr.snow < 1e-9 && gr.mud > .9 && gr.v.x === gr.wet && gr.v.y === gr.mud, `wet dries over minutes (${gr.wet.toFixed(2)} left after two), snow melts, mud stays`);
      gq.bones.foreL.rotation.set(-Math.PI / 2, 0, 0); gq.bones.shinR.rotation.set(1, 0, 0); gr.step(0);
      assert.ok(Math.abs(gr.bends[0].w - .5) < 1e-6 && gr.bends[1].w === 0 && Math.abs(gr.bends[3].w - Math.sin(.5) ** 2) < 1e-6 && gr.bends[0].x === .2 && gr.bends[2].y === .52, 'the bends of the elbows and knees, at their places as made');
      gr.clean(); assert.ok(gr.v.length() === 0 && gr.mud === 0, 'clean() and dry');
      // a person standing about (person.idle, human-idle.js): fidgets now and then while still and none on the move; the head comes round a
      // moment after the eyes and the body after it for a thing far round; a glance and back; gestures that play through, hold and let go;
      // a point that points; glances at a noise nearby and at a thing that hurries past
      const { Idle } = await import('../../src/kit/models/human-idle.js'), iq = skeleton({ look: 'real', seed: 5 }), IB = iq.bones;
      const face = { target: null, look(t) { this.target = t || null; return this; } }; iq.face = face;
      const id = iq.rig.idle = new Idle(iq, iq.rig); iq.updateMatrixWorld(true);
      const run = (secs, speed = 0, each) => { for (let t = 0; t < secs - 1e-9; t += 1 / 60) { iq.rig.update(1 / 60, { speed }); iq.updateMatrixWorld(true); each?.(); } };
      let seen = new Set(); run(80, 0, () => id.cur && seen.add(id.cur.name));
      assert.ok(seen.size >= 3, 'standing still a minute or so, a few fidgets: ' + [...seen]);
      run(3, 3); seen = new Set(); id.next = 0; run(10, 3, () => id.cur && seen.add(id.cur.name)); assert.ok(seen.size === 0, 'none on the move (once the one in hand has gone): ' + [...seen]);
      id.every = 0; face.look(null); run(4);
      face.look([3, 1.6, .3]);   // (to his left, nearly level: past what eyes reach)
      run(.05); const early = id.hy; run(1); const late = id.hy;
      assert.ok(early < .3 * late && late > .9 && late < 1.1 && Math.abs(id.sy) < .02, `the head comes round after the eyes (${early.toFixed(2)} after a twentieth of a second, ${late.toFixed(2)} after a second), the body stays (${id.sy.toFixed(3)})`);
      face.look([-1, 1.6, -2]); run(1.5); assert.ok(id.hy < -.75 && id.sy < -.25, `for a thing far round behind, the body turns too (head ${id.hy.toFixed(2)}, body ${id.sy.toFixed(2)})`);
      face.look(null); run(1.5); assert.ok(Math.abs(id.hy) < .02 && Math.abs(id.sy) < .02, 'and back as the eyes let go');
      iq.rig.upper('aim'); face.look([3, 1.6, .3]); run(1.5); assert.ok(Math.abs(id.hy) < .1, 'aiming, the head is the aim\'s: ' + id.hy.toFixed(2)); iq.rig.upper(null); face.look(null); run(1);
      id.notice([0, 1.6, 4], { hold: .5 }); assert.deepEqual(face.target, [0, 1.6, 4]); run(.6); assert.ok(face.target === null, 'a glance, and the eyes go back');
      const mine = [1, 1.7, 5]; face.look(mine); id.notice([0, 1.6, 4], { hold: .3 }); run(.4); assert.equal(face.target, mine, 'to what the game had them on');
      face.look(null); run(1);
      // gestures
      id.gesture('nod'); run(.5); assert.equal(id.doing, 'nod'); run(.5); assert.equal(id.doing, null, 'a nod plays through');
      id.gesture('hips'); run(3); const fl = IB.foreL.rotation.x; assert.ok(id.doing === 'hips' && fl < -1.2, 'hands on the hips stay: ' + fl.toFixed(2));
      id.gesture(null); run(1.5); assert.ok(id.doing === null && IB.foreL.rotation.x > -.6, 'until let go: ' + IB.foreL.rotation.x.toFixed(2));
      assert.throws(() => id.gesture('dab'), /no gesture 'dab'/);
      for (const at of [[-2, 2.2, 1.5], [0, 1.4, 3], [-3, 1, -.5]]) {
        const tgt = new T.Vector3(...at); id.gesture('point', { at }); run(.8);
        const sh = IB.armR.getWorldPosition(new T.Vector3()), dir = IB.foreR.getWorldPosition(new T.Vector3()).sub(sh).normalize(), want = tgt.clone().sub(sh).normalize();
        assert.ok(dir.angleTo(want) < .3 && id.doing === 'point', `a point points (at ${at}): the upper arm ${(dir.angleTo(want) * 57.3).toFixed(0)} degrees off the way to it`);
        run(2.5); assert.equal(id.doing, null, 'and comes down');
      }
      id.gesture('wave'); run(5); assert.equal(id.doing, 'wave', 'a wave goes on waving'); id.gesture(null); run(2.5); assert.equal(id.doing, null);
      id.gesture('shrug', { hold: true }); run(3); assert.ok(id.doing === 'shrug' && IB.collarL.rotation.z > .1, 'a shrug held'); id.gesture(null); run(2);
      // a noise within hearing (loud / 6 metres), not one further off; a thing that hurries past, not one standing
      const { Noises } = await import('../../src/kit/senses.js'), N = new Noises(); id.listen(N, { height: 1.2 });
      N.make(40, 2, 60); run(.1); assert.equal(face.target, null, 'a noise too far off to hear');
      N.make(4, 2, 60); run(.1); assert.deepEqual(face.target, [4, 1.2, 2], 'a noise nearby: a glance at it'); run(2.5); assert.equal(face.target, null);
      const walker = new T.Object3D(); walker.position.set(-4, 0, 4); walker.updateMatrixWorld(true); id.watch(walker);
      run(1); assert.equal(face.target, null, 'a thing standing still: no glance');
      run(.5, 0, () => { walker.position.x += 3 / 60; walker.updateMatrixWorld(true); }); assert.equal(face.target, walker, 'a thing hurrying past: a glance at it');
      id.stop(); assert.ok(id.doing === null && face.target === null && id.hy === 0, 'stop()');
      // nobody fidgets down on the ground, nor shakes a hand out of a grip
      id.every = 1.5; iq.rig.play('downed'); seen = new Set(); run(30, 0, () => id.cur && seen.add(id.cur.name)); assert.equal(seen.size, 0, 'down on the ground, still: ' + [...seen]);
      iq.rig.play('idle'); seen = new Set(); run(90, 0, () => { id.handsBusy = 2; if (id.cur) seen.add(id.cur.name); }); assert.ok(seen.size >= 3 && !seen.has('hand'), 'holding something, no hand shaken out: ' + [...seen]);
      id.stop(); iq.rig.play('idle', { fade: 0 });
    }
    for (const n of OLD) assert.ok(wp(a.bones[n]).distanceTo(wp(b.bones[n])) < 1e-9, n + ' is where it was, standing');
    assert.deepEqual([...b.rig.base.keys()].filter(k => !OLD.includes(k)).sort(), ['collarL', 'collarR', 'neck', 'toeL', 'toeR', 'twistL', 'twistR', 'waist'], 'the joints in between are the rig\'s (the fingers are not: fingers() sets them)');
    const worst = {}, note = (k, v) => { worst[k] = Math.max(worst[k] || 0, v); };
    for (const pose of ['idle', 'walk', 'jog', 'run', 'sprint', 'sneak', 'crouch', 'aim', 'jump', 'fall', 'land', 'hang', 'climb', 'cover', 'punch', 'takedown', 'downed', 'wave', 'sit']) for (let k = 0; k < 8; k++) {
      put(pose, k / 8);
      for (const n of OLD) { note('turn', wq(a.bones[n]).angleTo(wq(b.bones[n]))); note(/^(hips|leg|shin|foot)/.test(n) ? 'legs' : /^(spine|head)/.test(n) ? 'trunk' : 'arms', wp(a.bones[n]).distanceTo(wp(b.bones[n]))); }
    }
    assert.ok(worst.turn < 1e-6, 'every joint a pose names is turned as it was: off by ' + worst.turn);
    assert.ok(worst.legs < 1e-9, 'the hips, legs and feet are where they were: off by ' + worst.legs);
    assert.ok(worst.trunk < .07 && worst.arms < .08, `the rib cage, head and arms within a few centimetres (a back bent along its length leans a little less far): ${worst.trunk.toFixed(3)}, ${worst.arms.toFixed(3)}`);
    // the waist and the neck take a share: half of a bend, less of a twist; the rib cage turns about a point above its own bone
    const B = b.bones, one = j => { b.rig.add('t', () => ({ j })); b.rig.layers = [{ name: 't', w: 1, phase: 0, pin: true }]; b.rig.state = 't'; b.rig.weight = 0; b.rig.update(0); b.updateMatrixWorld(true); };
    one({ spine: [.6, 0, 0], head: [.4, 0, 0] }); assert.ok(Math.abs(B.waist.rotation.x - .3) < 1e-6 && Math.abs(B.spine.rotation.x - .3) < 1e-6 && Math.abs(B.neck.rotation.x - .2) < 1e-6, 'a bend is shared half and half');
    { const c = new T.Vector3(...HS.PIVOT.spine); assert.ok(B.spine.localToWorld(c.clone()).distanceTo(B.waist.localToWorld(c.clone())) < 1e-9, 'the rib cage turns about a point a hand above the waist'); assert.ok(Math.abs(B.spine.position.z + Math.sin(.3) * .17) < 1e-6, 'its own bone swings back under that point'); }
    one({ spine: [0, .6, 0], head: [0, .6, 0] }); assert.ok(Math.abs(B.waist.rotation.y - .15) < 1e-6 && Math.abs(B.neck.rotation.y - .27) < 1e-6, 'a twist is taken higher up the back: a quarter at the waist');
    one({ spine: [.3, -.5, .2] }); { const q = new T.Quaternion().setFromEuler(new T.Euler(.3, -.5, .2)); assert.ok(B.hips.getWorldQuaternion(new T.Quaternion()).multiply(q).angleTo(wq(B.spine)) < 1e-6, 'whatever the turn, the two shares make the whole of it'); }
    // fill() again changes nothing; a rig that is not `full` leaves the joints in between alone
    { put('run', .3); const was = Object.values(B).map(o => o.matrixWorld.clone()); b.rig.fill().fill(); b.updateMatrixWorld(true); let w = 0; Object.values(B).forEach((o, i) => { for (let k = 0; k < 16; k++) w = Math.max(w, Math.abs(o.matrixWorld.elements[k] - was[i].elements[k])); }); assert.ok(w < 1e-9, 'fill() twice more: nothing moves (' + w + ')'); }
    { const c = skeleton(), plain = new Rig(c.bones, { poses: LIFELIKE }); plain.play('run'); plain.update(.1, { speed: 5 }); assert.ok(plain.fill() === plain && !plain.base.has('waist') && c.bones.waist.quaternion.w === 1 && c.bones.collarL.quaternion.w === 1 && c.bones.spine.position.z === 0, 'fifteen joints on the same bones: as ever'); }
    // a collar bone goes with its arm: nothing while it hangs, up as it is raised, forward as it reaches; the arm itself points as the pose said
    for (const [arm, lift, fwd, up] of [[[0, 0, 0], 0, 0, 0], [[-1.57, 0, 0], .2, .25, .03], [[-3, 0, 0], .42, .04, .065], [[0, 0, 1.57], .2, 0, .03]]) {
      for (const r of [a, b]) { r.rig.add('t', () => ({ j: { armL: arm, armR: [arm[0], -arm[1], -arm[2]] } })); r.rig.weight = 0; } put('t');
      assert.ok(Math.abs(B.collarL.rotation.z - lift) < .02 && Math.abs(B.collarL.rotation.y + fwd) < .02 && Math.abs(B.collarR.rotation.z + lift) < .02 && Math.abs(B.collarR.rotation.y - fwd) < .02, `collar bones for an arm at ${arm}: ${B.collarL.rotation.z.toFixed(2)}, ${B.collarL.rotation.y.toFixed(2)}`);
      assert.ok(wp(B.armL).y - wp(a.bones.armL).y >= up - .005 && wq(B.armL).angleTo(wq(a.bones.armL)) < 1e-6 && wq(B.armR).angleTo(wq(a.bones.armR)) < 1e-6, 'the shoulder rises, the arm points where it did');
    }
    // a joint in between (gs.poses Between) takes half its joint's turn, whoever turned it, and stays at the joint (an elbow's and a knee's
    // bone move out to the point of the elbow and the kneecap as they close: all of out once folded right over)
    one({ foreL: [-1.2, 0, 0], shinR: [1, 0, 0], armL: [-.8, .3, .4], legR: [-.6, 0, 0] });
    for (const [h, of] of [['elbowL', 'foreL'], ['kneeR', 'shinR'], ['shoulderL', 'armL'], ['hipR', 'legR']]) {
      const q = B[of].quaternion, half = new T.Quaternion().slerp(q, .5), o = B[h].out, k = 1 - q.w * q.w, want = B[h].home.clone().add(o ? new T.Vector3(...o).multiplyScalar(k).applyQuaternion(half) : new T.Vector3());
      assert.ok(B[h].quaternion.angleTo(half) < 1e-6 && B[h].position.distanceTo(want) < 1e-9 && wp(B[h]).distanceTo(wp(B[of])) < (o ? Math.hypot(...o) * k * 1.1 + 1e-9 : 1e-9), `${h} takes half of ${of}'s turn, at its place`);
    }
    assert.ok(B.elbowL.out && B.kneeR.out && B.elbowL.position.distanceTo(B.elbowL.home) > .003 && B.kneeR.position.distanceTo(B.kneeR.home) > .003, 'the point of a bent elbow and a bent knee stand out');
    B.foreL.quaternion.setFromEuler(new T.Euler(-2, 0, 0)); b.updateMatrixWorld(true); assert.ok(Math.abs(B.elbowL.quaternion.angleTo(new T.Quaternion()) - 1) < 1e-6, 'a joint turned by hand: half of it too');
    // the forearm's skin turns with the hand: seven tenths of the way at the wrist
    one({ handL: [0, .8, 0], handR: [.2, -.5, 0] }); assert.ok(Math.abs(B.twistL.rotation.y - .56) < 1e-6 && Math.abs(B.twistR.rotation.y + .35) < .01 && B.foreL.rotation.y === 0, 'the turn along the forearm: ' + B.twistL.rotation.y);
    // toes: flat on the ground while the heel comes up off them (with fifteen bones the tip of the shoe went centimetres into it)
    for (const pose of ['walk', 'jog', 'run', 'sprint']) {
      let lowA = 9, lowB = 9; for (const r of [a, b]) r.rig.weight = 1;
      for (let k = 0; k < 48; k++) { put(pose, k / 48); for (const sd of ['L', 'R']) { lowA = Math.min(lowA, a.bones['foot' + sd].localToWorld(new T.Vector3(.005, -.085, .185)).y); lowB = Math.min(lowB, B['toe' + sd].localToWorld(new T.Vector3(0, -.028, .065)).y); } }
      assert.ok(lowB > -.008 && lowA < -.03, `${pose}: the tip of the shoe stays on the ground (${lowB.toFixed(3)}; it went to ${lowA.toFixed(3)})`);
    }
    // seen from further off (rig.fine = false: a person at its middle and far levels) the forearm's turn and the toes are left
    // alone, since nothing shows them there; the back, the neck and the collar bones go on as before; and they pick up again
    { const c = skeleton(), C = c.bones, at = (pose, ph) => { c.rig.layers = [{ name: pose, w: 1, phase: ph, pin: true }]; c.rig.state = pose; c.rig.update(0); };
      c.rig.add('t', () => ({ j: { spine: [.6, 0, 0], armL: [-3, 0, 0], handL: [0, .8, 0] } })); c.rig.weight = 0;
      c.rig.fine = false; at('t', 0); assert.ok(C.twistL.rotation.y === 0 && Math.abs(C.waist.rotation.x - .3) < 1e-6 && C.collarL.rotation.z > .3, 'further off: no turn along the forearm, the back and the shoulder as ever');
      let toe = 0; for (let k = 0; k < 16; k++) { at('run', k / 16); toe = Math.max(toe, Math.abs(C.toeL.rotation.x), Math.abs(C.toeR.rotation.x)); } assert.equal(toe, 0, 'further off: the toes are left alone');
      c.rig.fine = true; at('t', 0); assert.ok(Math.abs(C.twistL.rotation.y - .56) < 1e-6, 'close again: the forearm turns'); toe = 0; for (let k = 0; k < 16; k++) { at('run', k / 16); toe = Math.max(toe, Math.abs(C.toeL.rotation.x)); } assert.ok(toe > .2, 'close again: the toes bend'); }
    // the fingers: three bones each from the knuckle, two to the thumb, a bigger hand's further apart; the other hand's in a mirror
    { const fb = HS.fingerBones({ limbs: 1, grip: false }), big = HS.fingerBones({ limbs: 1.2, grip: false }), shut = HS.handPlan({ limbs: 1, grip: true }), open = HS.handPlan({ limbs: 1, grip: false });
      assert.deepEqual(fb.map(q => q[0] + '<' + q[1]).slice(0, 4), ['index1L<handL', 'index2L<index1L', 'index3L<index2L', 'middle1L<handL']); assert.equal(fb.length, 14);
      assert.ok(Math.hypot(...big[1][2].map((v, i) => v - big[0][2][i])) > Math.hypot(...fb[1][2].map((v, i) => v - fb[0][2][i])) * 1.1 && shut.bend[0] > open.bend[0] + .5, 'joints by the hand\'s size; a gripping hand is sculpted bent');
      assert.ok(B.index1R.parent === B.handR && B.thumb2L.parent === B.thumb1L && Math.abs(B.index1R.position.x + B.index1L.position.x) < 1e-12 && B.index1R.position.y === B.index1L.position.y, 'both hands, in a mirror'); }
    // narrow shoulders bring the arms and all that rides them in; the collar bones stay at the breastbone
    { const f = skeleton({ sex: 'f' }), m = skeleton(); f.scale.setScalar(1); f.updateMatrixWorld(true); assert.ok(wp(f.bones.armL).x < wp(m.bones.armL).x - .01 && wp(f.bones.index1L).x < wp(m.bones.index1L).x - .01 && Math.abs(wp(f.bones.collarL).x - wp(m.bones.collarL).x) < 1e-9, 'narrow shoulders'); }
    // the skin: each new joint has skin of its own to move
    { const sp = { build: { shoulders: 1, chest: 1, waist: 1, hips: 1, limbs: 1, bust: 0, neck: 1 }, top: { kind: 'shirt', sleeves: 'long', pockets: 0 }, legs: { kind: 'trousers' }, feet: { kind: 'shoes' }, face: { jaw: 1, chin: 1, brow: 1, nose: 1, lips: 1, cheeks: 1, eyes: 1, soft: 0 }, hat: null, belt: null, web: null, extras: {}, pack: null, gear: [], hands: 'open', gloves: null, hair: '#333', hairStyle: 'short', moustache: false };
      const share = p => { const u = {}; for (let i = 0; i < p.n; i++) for (let q = 0; q < 4; q++) if (p.SW[i * 4 + q]) { const n = p.names[p.SI[i * 4 + q]]; u[n] = (u[n] || 0) + p.SW[i * 4 + q] / 255 / p.n; } return u; };
      const jobs = HS.jobsFor(sp), body = HS.sculpt(jobs[0]), trunk = share(body), head = share(HS.sculpt(jobs.find(j => j.kind === 'head')));
      // a seam holds: the two sides of a hem or of a strap's edge have points of their own in the same place (so the colour stops
      // dead at the line), and those go with the same bones, or the seam would open when a joint bends (a trouser hem over a shoe did)
      { const seen = new Map(), w = i => { const u = {}; for (let q = 0; q < 4; q++) if (body.SW[i * 4 + q]) u[body.names[body.SI[i * 4 + q]]] = body.SW[i * 4 + q] / 255; return u; }; let pairs = 0, torn = 0, eg = '';
        for (let i = 0; i < body.n; i++) {
          const k = [0, 1, 2].map(c => Math.round(body.P[i * 3 + c] * 1e5)).join(), j = seen.get(k); if (j === undefined) { seen.set(k, i); continue; }
          const a = w(i), b = w(j); pairs++; if ([...new Set([...Object.keys(a), ...Object.keys(b)])].some(n => Math.abs((a[n] || 0) - (b[n] || 0)) > .01)) { torn++; eg ||= `at ${body.P[i * 3 + 1].toFixed(3)} up: ${JSON.stringify(a)} against ${JSON.stringify(b)}`; }
        }
        assert.ok(pairs > 100 && torn === 0, `points in the same place go with the same bones: ${torn} of ${pairs} pairs do not (${eg})`); }
      for (const n of ['waist', 'spine', 'collarL', 'collarR', 'toeL', 'toeR', 'shoulderL', 'shoulderR', 'elbowL', 'elbowR', 'hipL', 'hipR', 'kneeL', 'kneeR']) assert.ok(trunk[n] > .01, `the trunk's skin on ${n}: ${trunk[n]}`); assert.ok(Math.abs(trunk.collarL - trunk.collarR) < .004 && Math.abs(trunk.toeL - trunk.toeR) < .004, 'the same on both sides');
      assert.ok(head.neck > .01 && head.head > .7 && head.spine > .03, 'a neck between the collar and the head: ' + JSON.stringify(head)); }   // (a share of all the head's points: fewer of them are the neck's now that the hair is a shape of its own with points of its own)
  }
  console.log('gs.models: the fuller skeleton (waist, neck, collar bones, forearm twist, toes, fingers; old joints turned as they were) ok');
}

// Kit test part "models-face": node scripts/kit-test.mjs models-face   (every part: npm run kit-test)
import assert from 'node:assert/strict';

// a live face (human-head.js, human-face.js): the head is sculpted with bones for the eyes, the upper lids, the brows, the jaw and the
// corners of the mouth, lips cut apart along their line, teeth and the inside of a mouth; LiveFace puts those bones where blinks,
// a look, an expression or a line of speech have them, and the rig steps it with the body
{
  const F = await import('../../src/kit/models/field.js'); await F.thinReady;
  const HS = await import('../../src/kit/models/human-shapes.js'), HH = await import('../../src/kit/models/human-head.js'), { skeleton } = await import('../../src/kit/models/human.js'), { LiveFace, LIVE_SHAPES, MOVES } = await import('../../src/kit/models/human-face.js'), { Vector3, Object3D } = await import('three');
  const FACE = ['jaw', 'chin', 'eyeL', 'eyeR', 'lidL', 'lidR', 'browL', 'browR', 'browInL', 'browInR', 'cornerL', 'cornerR', 'lowLidL', 'lowLidR', 'cheekL', 'cheekR', 'noseL', 'noseR', 'lipUpL', 'lipUpR', 'lipLowL', 'lipLowR'], dt = 1 / 60;
  // ---- the sculpted head
  {
    const face = { jaw: 1, chin: 1, brow: 1, nose: 1, lips: 1, cheeks: 1, eyes: 1, soft: 0 }, { HC, EYE, MOUTH } = HH;
    const sp = { build: { shoulders: 1, chest: 1, waist: 1, hips: 1, limbs: 1, bust: 0, neck: 1 }, top: { kind: 'shirt', sleeves: 'long', pockets: 0 }, legs: { kind: 'trousers' }, feet: { kind: 'shoes' }, face, hat: null, belt: null, web: null, extras: {}, pack: null, gear: [], hands: 'open', gloves: null, hair: '#333', hairStyle: 'short', moustache: false };
    const p = HS.sculpt(HS.jobsFor(sp).find(j => j.kind === 'head')), P = p.P, n = p.n, I = p.I[0], slotOf = i => p.slots[p.slot[i]], inside = i => ['mouth', 'teeth', 'tongue'].includes(slotOf(i));
    const W = (i, name) => { const b = p.names.indexOf(name); let w = 0; for (let k = 0; k < 4; k++) if (p.SI[i * 4 + k] === b) w += p.SW[i * 4 + k] / 255; return w; };
    assert.ok(FACE.every(b => p.names.includes(b)), 'the head has the bones of a face: ' + p.names);
    for (let i = 0; i < n; i++) assert.ok(Math.abs(p.SW[i * 4] + p.SW[i * 4 + 1] + p.SW[i * 4 + 2] + p.SW[i * 4 + 3] - 255) <= 2, 'weights are whole, to their rounding (the mesh makes them whole)');
    for (const b of FACE) { let most = 0; for (let i = 0; i < n; i++) most = Math.max(most, W(i, b)); assert.ok(most > .5, `${b} has skin of its own to move (${most.toFixed(2)} at the most)`); }
    // each eyeball turns wholly with its own bone; what is inside the mouth is drawn close up only
    let eyes = 0, loose = 0; for (let i = 0; i < n; i++) if (slotOf(i).startsWith('eye')) { eyes++; if (W(i, P[i * 3] > 0 ? 'eyeL' : 'eyeR') < .99) loose++; } assert.ok(eyes > 150 && loose === 0, `eyeballs on their own bones: ${loose} of ${eyes} points are not`);
    const count = L => { let c = 0; for (let t = 0; t < p.I[L].length; t += 3) if (inside(p.I[L][t])) c++; return c; };
    assert.ok(['mouth', 'teeth', 'tongue'].every(s => p.slots.includes(s)) && count(0) > 200 && count(1) === 0 && count(2) === 0, `teeth, a tongue and the inside of a mouth, at the close level only: ${[count(0), count(1), count(2)]}`);
    // the lips are cut apart along their line: every point on it has a twin in the same place, one for each lip
    const used = new Uint8Array(n); for (const i of I) used[i] = 1;
    const by = new Map(); for (let i = 0; i < n; i++) { if (!used[i] || inside(i)) continue; const x = P[i * 3], hy = P[i * 3 + 1] - HC[1], hz = P[i * 3 + 2] - HC[2]; if (hz > .05 && Math.abs(hy - HH.lipLine(x, face)) < 2e-5 && Math.abs(x) < MOUTH.half * 1.09) { const k = Math.round(x * 1e6) + ',' + Math.round(P[i * 3 + 2] * 1e6); (by.get(k) || by.set(k, []).get(k)).push(i); } }
    const pairs = [...by.values()].filter(l => l.length === 2), odd = [...by.values()].filter(l => l.length !== 2).length; assert.ok(pairs.length > 40 && odd === 0, `the lips' line: ${pairs.length} pairs of points, ${odd} without a twin`);
    // posed by hand, as the skin blends it: a bone turned about its own place
    const at = Object.fromEntries(HH.faceBones(face).map(([nm, , q]) => [nm, q]));
    const rotX = (c, an) => ([x, y, z]) => { const dy = y - c[1], dz = z - c[2], C = Math.cos(an), S = Math.sin(an); return [x, c[1] + dy * C - dz * S, c[2] + dy * S + dz * C]; };
    const posed = (i, T) => { const q = [P[i * 3], P[i * 3 + 1], P[i * 3 + 2]], o = [0, 0, 0]; let ws = 0; for (let k = 0; k < 4; k++) { const w = p.SW[i * 4 + k]; if (!w) continue; const f = T[p.names[p.SI[i * 4 + k]]], r = f ? f(q) : q; o[0] += r[0] * w; o[1] += r[1] * w; o[2] += r[2] * w; ws += w; } return [o[0] / ws, o[1] / ws, o[2] / ws]; };
    // the jaw dropped: the lips part in the middle and stay closed at the corners, the upper lip stays where it is, and no skin is torn
    { const J = rotX(at.jaw, .1), T = { jaw: J, lipLowL: J, lipLowR: J, chin: J }, gap = fr => { let best = null; for (const pr of pairs) { const e = Math.abs(P[pr[0] * 3]) / MOUTH.half; if (!best || Math.abs(e - fr) < Math.abs(Math.abs(P[best[0] * 3]) / MOUTH.half - fr)) best = pr; } const A = posed(best[0], T), B = posed(best[1], T), up = A[1] > B[1] ? best[0] : best[1], U = posed(up, T); return [Math.hypot(A[0] - B[0], A[1] - B[1], A[2] - B[2]), Math.hypot(U[0] - P[up * 3], U[1] - P[up * 3 + 1], U[2] - P[up * 3 + 2])]; };
      const mid = gap(0), end = gap(.95); assert.ok(mid[0] > .008 && mid[0] < .013 && mid[1] < 1e-4 && end[0] < 2e-4, `a jaw turned a tenth of a radian parts the lips ${(mid[0] * 1000).toFixed(1)} mm in the middle (the upper lip moves ${(mid[1] * 1000).toFixed(2)}) and ${(end[0] * 1000).toFixed(2)} at the corners`);
      let worst = 0; for (let t = 0; t < I.length; t += 3) { if (inside(I[t]) || inside(I[t + 1]) || inside(I[t + 2])) continue; const q = [0, 1, 2].map(k => posed(I[t + k], T)); for (let k = 0; k < 3; k++) { const a = I[t + k] * 3, b = I[t + (k + 1) % 3] * 3, l0 = Math.hypot(P[a] - P[b], P[a + 1] - P[b + 1], P[a + 2] - P[b + 2]), A = q[k], B = q[(k + 1) % 3]; if (l0 > 1e-5) worst = Math.max(worst, Math.hypot(A[0] - B[0], A[1] - B[1], A[2] - B[2]) / l0); } }
      assert.ok(worst < 2.5, `no edge of the skin is stretched far by it: ${worst.toFixed(2)} times at the most`); }
    // the face's movements at their most, posed by hand as the skin blends them (a smile with the cheeks and the lower lids up, a sneer, puffed
    // cheeks, a kiss, the brows down and in, the lips rolled in): no edge of the skin stretched far or squashed flat
    { const tr = (x, y, z) => q => [q[0] + x, q[1] + y, q[2] + z], both = (b, x, y, z) => ({ [b + 'L']: tr(x, y, z), [b + 'R']: tr(-x, y, z) });
      const POSES = { smile: { ...both('corner', .0038, .0042, -.0022), ...both('cheek', .0006, .0042, .0012), ...both('lowLid', 0, .0021, .0013) },
        sneer: { ...both('nose', .0006, .0025, -.0004), ...both('lipUp', 0, .0044, 0), ...both('cheek', 0, .001, 0) }, puff: both('cheek', .004, 0, .0035),
        kiss: { ...both('corner', -.0057, 0, .0039), ...both('lipUp', -.0034, .001, .0055), ...both('lipLow', -.0034, -.001, .0055) },
        brows: { ...both('browIn', -.0022, -.0032, 0), ...both('brow', 0, -.0013, 0) }, roll: { ...both('lipUp', 0, -.0012, -.002), ...both('lipLow', 0, .0015, -.0025) } };
      const out = []; for (const [k, T] of Object.entries(POSES)) { let most = 0, least = 9;
        for (let t = 0; t < I.length; t += 3) { if (inside(I[t]) || inside(I[t + 1]) || inside(I[t + 2])) continue; const q = [0, 1, 2].map(j => posed(I[t + j], T)); for (let j = 0; j < 3; j++) { const a = I[t + j] * 3, b = I[t + (j + 1) % 3] * 3, l0 = Math.hypot(P[a] - P[b], P[a + 1] - P[b + 1], P[a + 2] - P[b + 2]), A = q[j], B = q[(j + 1) % 3]; if (l0 > 3e-4) { const r = Math.hypot(A[0] - B[0], A[1] - B[1], A[2] - B[2]) / l0; most = Math.max(most, r); least = Math.min(least, r); } } }
        out.push(`${k} ${most.toFixed(2)}/${least.toFixed(2)}`); assert.ok(most < 2.5 && least > .3, `${k}: no edge of the skin stretched far or squashed flat (${most.toFixed(2)} times at the most, ${least.toFixed(2)} at the least)`); }
      console.log('  face movements posed by hand, edges stretched (most/least): ' + out.join(', ')); }
    // a blink: how much of the left eyeball shows from straight in front, open and with the lid turned as far as the head says it closes
    { const tris = []; for (let t = 0; t < I.length; t += 3) { if (slotOf(I[t]).startsWith('eye')) continue; const x = P[I[t] * 3], hy = P[I[t] * 3 + 1] - HC[1]; if (Math.abs(x - EYE[0]) < .03 && Math.abs(hy) < .03 && P[I[t] * 3 + 2] - HC[2] > .05) tris.push(I[t], I[t + 1], I[t + 2]); }
      const st = .00025, GX = 140, GY = 80, x0 = EYE[0] - .0175, y0 = HC[1] - .01, R2 = (.0122 * HH.ES) ** 2;
      const shows = T => { const Q = new Map(), q = i => Q.get(i) || Q.set(i, T ? posed(i, T) : [P[i * 3], P[i * 3 + 1], P[i * 3 + 2]]).get(i), cover = new Uint8Array(GX * GY); let open = 0;
        for (let t = 0; t < tris.length; t += 3) { const A = q(tris[t]), B = q(tris[t + 1]), C = q(tris[t + 2]), det = (B[1] - C[1]) * (A[0] - C[0]) + (C[0] - B[0]) * (A[1] - C[1]); if (Math.abs(det) < 1e-14) continue;
          const g0 = Math.max(0, Math.ceil((Math.min(A[0], B[0], C[0]) - x0) / st)), g1 = Math.min(GX - 1, Math.floor((Math.max(A[0], B[0], C[0]) - x0) / st)), h0 = Math.max(0, Math.ceil((Math.min(A[1], B[1], C[1]) - y0) / st)), h1 = Math.min(GY - 1, Math.floor((Math.max(A[1], B[1], C[1]) - y0) / st));
          for (let gx = g0; gx <= g1; gx++) for (let gy = h0; gy <= h1; gy++) { const x = x0 + gx * st, y = y0 + gy * st, l1 = ((B[1] - C[1]) * (x - C[0]) + (C[0] - B[0]) * (y - C[1])) / det, l2 = ((C[1] - A[1]) * (x - C[0]) + (A[0] - C[0]) * (y - C[1])) / det, l3 = 1 - l1 - l2; if (l1 < 0 || l2 < 0 || l3 < 0) continue;
            const r2 = R2 - (x - EYE[0]) ** 2 - (y - HC[1]) ** 2; if (r2 > 0 && l1 * A[2] + l2 * B[2] + l3 * C[2] > HC[2] + EYE[2] + Math.sqrt(r2)) cover[gx + gy * GX] = 1; } }
        for (let gx = 0; gx < GX; gx++) for (let gy = 0; gy < GY; gy++) if (R2 - (-.0175 + gx * st) ** 2 - (-.01 + gy * st) ** 2 > 0 && !cover[gx + gy * GX]) open++; return open * st * st * 1e6; };
      const open = shows(null), half = shows({ lidL: rotX(at.lidL, p.lid * .5) }), shut = shows({ lidL: rotX(at.lidL, p.lid) });
      assert.ok(p.lid > .6 && p.lid < 1 && open > 100 && half > open * .3 && half < open * .65 && shut < open * .02, `the upper lid closes the eye in ${p.lid.toFixed(2)} rad: ${open.toFixed(0)} mm2 of the eyeball shows open, ${half.toFixed(0)} half way, ${shut.toFixed(1)} shut`); }
  }
  // ---- the face at work, on a bare skeleton
  // (acting off: what a person's acting adds over a line, its brows, nods and feelings, is checked in acting.mjs)
  const mk = () => { const p = skeleton({}); p.face.blinkEvery = 0; p.act.on = false; return p; }, run = (p, secs, each) => { for (let i = 0; i < Math.round(secs / dt); i++) { p.rig.update(dt); p.updateMatrixWorld(true); each?.(i); } };
  const v = new Vector3(), gaze = b => { b.getWorldDirection(v); return [Math.atan2(v.x, v.z), Math.asin(-v.y)]; }, headAt = p => p.bones.head.getWorldPosition(new Vector3());
  { const p = skeleton({}), f = p.face, B = p.bones;
    assert.ok(f instanceof LiveFace && p.rig.face === f && FACE.every(b => B[b]?.isBone) && LIVE_SHAPES.includes('blink') && LIVE_SHAPES.includes('winkL'), 'a person has a live face, and bones for it');
    // blinks by themselves, a few seconds apart; one asked for shuts in a twentieth of a second and is over in a fifth
    let blinks = 0, was = 0; run(p, 40, () => { const c = B.lidL.rotation.x > f.lid * .8; if (c && !was) blinks++; was = c; }); assert.ok(blinks >= 5 && blinks <= 26, `blinks by itself: ${blinks} in 40 seconds`);
    f.blinkEvery = 0; run(p, 1); const lid0 = B.lidL.rotation.x; f.blink(); const seen = []; run(p, .3, () => seen.push(B.lidL.rotation.x));
    assert.ok(Math.abs(lid0) < .2 * f.lid && Math.max(...seen.slice(0, 5)) > f.lid * .9 && Math.abs(B.lidR.rotation.x - B.lidL.rotation.x) < 1e-9 && seen.at(-1) < f.lid * .2, `a blink: open ${lid0.toFixed(2)}, shut ${Math.max(...seen).toFixed(2)} of ${f.lid} within five updates, open again ${seen.at(-1).toFixed(2)}`); }
  // set(): every shape moves what it names
  // (the eyes held on a point ahead that moves with the head, so that they keep still in it: the lids follow the eyes, and eyes wandering
  // down by chance had the lids lower than a look asks; scan off: no tiny jumps either)
  { const p = mk(), f = p.face, B = p.bones, R = f.rest, put = (s, a = 1) => { for (const k of LIVE_SHAPES) f.set(k, 0); if (s) f.set(s, a); run(p, .7); };
    const ahead = new Object3D(); ahead.position.set(0, .165, 2); B.head.add(ahead); f.scan = false; f.look(ahead);
    put('blink'); assert.ok(Math.abs(B.lidL.rotation.x - f.lid) < .01 && Math.abs(B.lidR.rotation.x - f.lid) < .01, 'blink: both lids down');
    put('winkL'); assert.ok(B.lidL.rotation.x > f.lid * .97 && B.lidR.rotation.x < f.lid * .2, 'a wink: one lid'); put('winkR'); assert.ok(B.lidR.rotation.x > f.lid * .97 && B.lidL.rotation.x < f.lid * .2);
    put('open'); const jaw = B.jaw.rotation.x; assert.ok(jaw > .06 && jaw < .09 && B.cornerL.position.y < R.cornerL.y - .001, `open: the jaw drops (${jaw.toFixed(3)} rad) and the corners come some of the way`);
    put('smile'); assert.ok(B.cornerL.position.y > R.cornerL.y + .003 && B.cornerL.position.x > R.cornerL.x + .003 && B.cornerR.position.x < R.cornerR.x - .003 && B.lidL.rotation.x > .02, 'a smile: corners up and out, eyes a little narrowed');
    put('frown'); assert.ok(B.cornerL.position.y < R.cornerL.y - .003 && B.cornerR.position.y < R.cornerR.y - .003, 'a frown: corners down');
    put('round'); assert.ok(B.cornerL.position.x < R.cornerL.x - .003 && B.cornerR.position.x > R.cornerR.x + .003 && B.cornerL.position.z > R.cornerL.z + .002, 'a round mouth: corners in and forward'); put('wide'); assert.ok(B.cornerL.position.x > R.cornerL.x + .003);
    put('surprise'); assert.ok(B.browL.position.y > R.browL.y + .004 && B.browInR.position.y > R.browInR.y + .003 && B.lidL.rotation.x < -.05 && B.jaw.rotation.x > .01, 'surprise: brows up, eyes wide, the mouth a little open');
    put('angry'); assert.ok(B.browInL.position.y < R.browInL.y - .003 && B.browInL.position.x < R.browInL.x - .002 && B.browInR.position.x > R.browInR.x + .002, 'anger: the inner ends of the brows down and together');
    put('sad'); assert.ok(B.browInL.position.y > R.browInL.y + .003 && B.cornerL.position.y < R.cornerL.y - .002, 'sorrow: inner ends up, corners down');
    put('squint'); assert.ok(B.lidL.rotation.x > .2 * f.lid && B.lidL.rotation.x < .5 * f.lid && B.lowLidL.position.y > R.lowLidL.y + .0015, 'a squint: the upper lids part of the way down, the lower ones up');
    put('blink', .5); assert.ok(Math.abs(B.lidL.rotation.x - .5 * f.lid) < .08, 'amounts between: half a blink');
    put('disgust'); assert.ok(B.noseL.position.y > R.noseL.y + .002 && B.lipUpL.position.y > R.lipUpL.y + .002 && B.browInL.position.y < R.browInL.y - .001, 'disgust: the nose screwed up, the upper lip lifted, the brows down');
    put('fear'); assert.ok(B.browInL.position.y > R.browInL.y + .003 && B.lidL.rotation.x < -.05 && B.cornerL.position.x > R.cornerL.x + .002, 'fear: the inner brows up, the eyes wide, the mouth stretched');
    put('contempt'); assert.ok(B.cornerL.position.y > R.cornerL.y + .002 && Math.abs(B.cornerR.position.y - R.cornerR.y) < 5e-4, 'contempt: one corner up');
    // every single movement moves the face (the eyes' looks turn the eyes), and those of one side that side's bones only
    // (the eyes on that point ahead, so that they don't move and take the lids with them)
    { const pose = () => { const d = {}; for (const k in R) { const b = B[k]; d[k] = [b.position.x, b.position.y, b.position.z, b.rotation.x, b.rotation.y]; } return d; }, still = [], wrong = [];
      f.breathe = false; p.updateMatrixWorld(true); f.look(ahead); put(null); const base = pose();
      for (const mv of MOVES) { let b = base; if (mv === 'mouthClose') { put('jawOpen'); b = pose(); f.set('mouthClose', 1); run(p, .7); } else put(mv);   // (mouthClose closes the lips of an open jaw)
        const d = pose(), any = Object.keys(d).filter(k => d[k].reduce((a, v, j) => a + Math.abs(v - b[k][j]) / (j < 3 ? 4e-4 : .01), 0) > 1 && !(k.startsWith('eye') && !mv.startsWith('eyeLook'))); if (!any.length) still.push(mv);
        const side = /^mouth(Left|Right)$/.test(mv) ? null : mv.endsWith('Left') ? 'R' : mv.endsWith('Right') ? 'L' : null;   // (mouthLeft and mouthRight move the whole mouth)
        if (side && any.some(k => k.endsWith(side) && !k.startsWith('eye'))) wrong.push(mv + ' (' + any.filter(k => k.endsWith(side) && !k.startsWith('eye')).join(' ') + ')'); }
      assert.ok(MOVES.length === 51 && !still.length && !wrong.length, `all ${MOVES.length} movements move the face (${still.join(', ') || 'none still'}), each side's its own side (${wrong.join(', ') || 'none crossed'})`); f.look(null); f.scan = true; B.head.remove(ahead); }
    put('smile'); const wr = p.mesh?.userData.gsWrinkle ?? f.wr; assert.ok(wr.z > .5 && wr.w > .9 && wr.x < .05, `a smile folds the skin at the eyes' corners and from the nose to the mouth, not the forehead (${wr.toArray().map(v => v.toFixed(2))})`);
    put('surprise'); assert.ok(f.wr.x > .9 && f.wr.y < .05, 'surprise lines the forehead');
    // blood in the face (gsFlush, drawn by a real face's skin on WebGPU): a blush on in a second or two and off over a few; anger flushes, fear pales;
    // hard work (the breath's puff) flushes slowly, over half a minute, and stays a while after
    { const F = f.fl; put(null); f.flush = 1; run(p, 2); const on2 = F.x; f.flush = 0; run(p, 2); const off2 = F.x;
      assert.ok(on2 > .7 && off2 < on2 * .8 && off2 > .2, `a blush: ${on2.toFixed(2)} after two seconds, ${off2.toFixed(2)} two seconds after it is let go`);
      run(p, 30); put('angry'); run(p, 3); assert.ok(F.x > .35 && F.z < .05, 'anger flushes the face: ' + F.x.toFixed(2));
      put('fear'); run(p, 3); assert.ok(F.z > .4, 'fear pales it: ' + F.z.toFixed(2)); put(null);
      const br = p.rig.breath; if (br) { br.puff = 1; const y0 = F.y; run(p, 5); const y5 = F.y; assert.ok(y5 > y0 + .1 && y5 < .5, `out of breath, the face reddens slowly: ${y5.toFixed(2)} after five seconds`); }
      assert.equal(p.mesh?.userData.gsFlush ?? F, F, 'on the face\'s mesh for its skin to draw'); }
    put(null); assert.ok(Math.abs(B.jaw.rotation.x) < 1e-3 && B.cornerL.position.distanceTo(R.cornerL) < 1e-4 && B.browL.position.distanceTo(R.browL) < 1e-4, 'and back to rest');
    // eased, never snapped
    f.set('open', 1); p.rig.update(dt); assert.ok(B.jaw.rotation.x > 0 && B.jaw.rotation.x < .03, 'a shape is eased in'); }
  // look(): the eyes onto a point, each eye by itself (they cross onto something close), as far as eyes turn, an Object3D followed
  { const p = mk(), f = p.face, B = p.bones; run(p, .2); const h = headAt(p);
    f.look([h.x + 1, h.y + .06, h.z + 3]); run(p, .3); const a = gaze(B.eyeL); const e = B.eyeL.getWorldPosition(new Vector3()); assert.ok(Math.abs(a[0] - Math.atan2(h.x + 1 - e.x, h.z + 3 - e.z)) < .03 && f.yaw > .1, `the eyes go to a point on the left: ${a[0].toFixed(2)}`);
    f.look({ x: h.x - 9, y: h.y, z: h.z + 1 }); run(p, .3); assert.ok(f.yaw < -.5 && f.yaw > -.6, `no further than eyes turn: ${f.yaw.toFixed(2)}`);
    f.look([h.x, h.y + 3, h.z + 1]); run(p, .3); const up = f.pitch; f.look([h.x, h.y - 3, h.z + 1]); run(p, .3); assert.ok(up < -.3 && up > -.4 && f.pitch > .4 && f.pitch < .5 && B.lidL.rotation.x > .2 * f.lid, `up ${up.toFixed(2)} and down ${f.pitch.toFixed(2)}, and the lid comes down with the eye`);
    const near = new Object3D(), before = (x, y, z) => B.head.localToWorld(near.position.set(x, y, z)); before(0, .165, .3); f.look(near); run(p, .3); assert.ok(B.eyeL.rotation.y < -.05 && B.eyeR.rotation.y > .05, `both eyes turn in onto something close: ${B.eyeL.rotation.y.toFixed(2)}, ${B.eyeR.rotation.y.toFixed(2)}`);
    before(.08, .165, .3); run(p, .3); assert.ok(B.eyeL.rotation.y > .1 && B.eyeR.rotation.y > B.eyeL.rotation.y + .1, 'and follow it as it moves');
    f.look(null); run(p, 1); assert.ok(Math.abs(f.yaw) < .36 && f.target === null, 'look(null): they wander again'); }
  // the eyes' jumps as real ones make them: a long one over in about a tenth of a second, not at once, nor eased in slowly; tiny jumps of under
  // half a degree while they hold a point; on a person's face, between its eyes (now and then its mouth), and now and then away and back again;
  // and the lids go with them: the upper and the lower lid down as they look down, both a little round as they look aside
  { const p = mk(), f = p.face, B = p.bones, R = f.rest; if (p.idle) p.idle.on = false; const spot = new Object3D(); spot.position.set(0, .165, 2); B.head.add(spot); f.scan = false; f.look(spot); run(p, .5);
    const y0 = f.eye[0]; spot.position.set(1.4, .165, 2); const seen = []; run(p, .25, () => seen.push(f.eye[0])); const y1 = seen.at(-1), share = seen.map(v => (v - y0) / (y1 - y0)), done = share.findIndex(v => v > .95);
    assert.ok(y1 - y0 > .4 && share[0] > .02 && share[0] < .6 && done >= 2 && done <= 8 && share.every((v, i) => !i || v >= share[i - 1] - 1e-6), `a jump of ${(y1 - y0).toFixed(2)} rad: ${(share[0] * 100).toFixed(0)}% of the way in the first frame, there in ${done + 1} frames`);
    const lid0 = B.lidL.rotation.y, low0 = B.lowLidL.position.x; assert.ok(lid0 > .05 && low0 > R.lowLidL.x + .0005, `looking aside the lids go a little round with the eye: upper ${lid0.toFixed(3)} rad, lower ${((low0 - R.lowLidL.x) * 1000).toFixed(2)} mm`);
    spot.position.set(0, -1.2, 2); run(p, .3); assert.ok(f.pitch > .4 && B.lidL.rotation.x > .32 && B.lowLidL.position.y < R.lowLidL.y - .0012, `looking down both lids follow: upper ${B.lidL.rotation.x.toFixed(2)} rad, lower ${((B.lowLidL.position.y - R.lowLidL.y) * 1000).toFixed(1)} mm`);
    spot.position.set(0, .165, 2); f.scan = true; f.withT = 99; run(p, .5); const at = []; let moves = 0, far = 0;
    run(p, 6, () => { at.push(f.eye[0], f.eye[1]); const n = at.length; if (n > 2 && Math.abs(at[n - 2] - at[n - 4]) + Math.abs(at[n - 1] - at[n - 3]) > .002) moves++; far = Math.max(far, Math.abs(f.eye[0] - at[0]), Math.abs(f.eye[1] - at[1])); });
    assert.ok(moves >= 3 && far < .02, `holding a point, tiny jumps: ${moves} in 6 seconds, never more than ${far.toFixed(3)} rad off it`);
    const q = mk(); q.position.set(0, 0, 1.1); q.rotation.y = Math.PI; run(q, .2); f.look(q.bones.head); f.withT = 99; const ys = []; run(p, 8, () => ys.push(gaze(B.eyeL)[0]));
    const lo = Math.min(...ys.slice(30)), hi = Math.max(...ys.slice(30)); assert.ok(f.ofE && hi - lo > .03 && hi - lo < .3, `on a face, from one of its eyes to the other: ${(hi - lo).toFixed(3)} rad between`);
    const was = gaze(B.eyeL); f.withT = 0; let off = 0; run(p, .3, () => { const g = gaze(B.eyeL); off = Math.max(off, Math.abs(g[0] - was[0]) + Math.abs(g[1] - was[1])); }); run(p, 1.6);
    assert.ok(off > .08 && f.awayT <= 0 && f.withT > 1, `now and then away from the face (${off.toFixed(2)} rad) and back`); B.head.remove(spot); }
  // by themselves the eyes keep to a spot in the world while the head turns, and jump on when it has turned too far
  // (the eyes are put looking ahead and left to settle, with no jump due: waiting for a jump that happened to land ahead failed one run in
  // sixty, when a glance aside was still easing back, or when the standing pose had come to where it turns the head against the body)
  // (the turn not led here: a turn the eyes and head go first into is lead.js's, checked with the steps)
  { const p = mk(), f = p.face, B = p.bones; if (p.rig.lead) p.rig.lead.amount = 0; run(p, .1); f.aim = new Vector3(0, 0, 1).transformDirection(B.head.matrixWorld); f.glance = false; f.dartT = 9; run(p, .2);
    f.dartT = 9; const g0 = gaze(B.eyeL)[0], h0 = gaze(B.head)[0], y0 = f.yaw; run(p, .3, () => { p.rotation.y += .4 * dt; }); const g1 = gaze(B.eyeL)[0], turned = gaze(B.head)[0] - h0;
    assert.ok(turned > .07 && Math.abs(g1 - g0) < .03 && Math.abs(y0 - f.yaw - turned) < .03, `the head turned ${turned.toFixed(2)} rad with the body: the eyes still look the same way (${(g1 - g0).toFixed(3)} off), turned ${(y0 - f.yaw).toFixed(2)} back in the head`);
    p.rotation.y += 1.2; run(p, .3); assert.ok(Math.abs(f.yaw) < .2, `turned far at a stroke, they jump to look ahead again: ${f.yaw.toFixed(2)}`);
    let jumps = 0, last = f.yaw; f.dartT = 0; run(p, 20, () => { if (Math.abs(f.yaw - last) > .02) jumps++; last = f.yaw; }); assert.ok(jumps >= 4, `standing, they dart to a new spot now and then: ${jumps} moves in 20 seconds`); }
  // the mouth: a level from the game, and a line of speech
  { const p = mk(), f = p.face, B = p.bones, R = f.rest; f.mouth(1); run(p, .3); const open = B.jaw.rotation.x; f.mouth(null); run(p, .3); assert.ok(open > .05 && Math.abs(B.jaw.rotation.x) < .003, `mouth(level) opens the jaw: ${open.toFixed(3)}`);
    f.say('Hello there, over here'); let most = 0, moves = 0, last = 0, t = 0; assert.equal(f.talking, true); while (f.talking && t < 6) { run(p, dt); t += dt; const j = B.jaw.rotation.x; most = Math.max(most, j); if (Math.abs(j - last) > .002) moves++; last = j; } run(p, .3);
    assert.ok(t > .8 && t < 3 && most > .025 && most < .075 && moves > 15 && Math.abs(B.jaw.rotation.x) < .003, `a line of speech moves the jaw for ${t.toFixed(1)} s, ${most.toFixed(3)} rad at the most, and shuts it`);
    // m, b and p press the lips together; f and v tuck the lower lip in under the teeth
    f.say('Mmm'); let press = 0; for (let i = 0; i < 12; i++) { run(p, dt); press = Math.max(press, R.lipUpL.y - B.lipUpL.position.y); } f.hush(); run(p, .3);
    f.say('ffff'); let tuck = 0; for (let i = 0; i < 12; i++) { run(p, dt); tuck = Math.max(tuck, R.lipLowL.z - B.lipLowL.position.z); } f.hush(); run(p, .3);
    assert.ok(press > .0004 && tuck > .001, `speech: lips pressed for m (${(press * 1000).toFixed(2)} mm), the lower lip tucked for f (${(tuck * 1000).toFixed(2)} mm)`); }
  // asleep when told so, and by itself when the head lies over and low (a body on the ground); bent over is not lying down
  { const p = mk(), f = p.face, B = p.bones, shut = () => B.lidL.rotation.x > f.lid * .95 && B.lidR.rotation.x > f.lid * .95;
    run(p, .5); assert.ok(!shut()); f.awake = false; run(p, .6); assert.ok(shut() && Math.abs(f.yaw) < .01, 'awake = false: eyes closed and still'); f.awake = null; run(p, .5); assert.ok(!shut(), 'and open again');
    p.rotation.x = -Math.PI / 2; run(p, .8); assert.ok(shut(), 'laid on the ground: the eyes close by themselves'); f.awake = true; run(p, .5); assert.ok(!shut(), 'awake = true: open even so');
    f.awake = null; p.rotation.x = 0; run(p, .6); assert.ok(!shut(), 'on its feet again: open');
    const q = mk(); run(q, .2); q.bones.waist.rotation.x = 1.35; q.updateMatrixWorld(true); for (let i = 0; i < 60; i++) q.face.step(dt); assert.ok(q.face.lie === 0 && q.bones.lidL.rotation.x < q.face.lid * .3, 'bent double is not lying down'); }
  // a wince; the rig steps the face close up only; a face whose rig is not run is stepped by update(); still() for a crowd's bake
  { const p = mk(), f = p.face, B = p.bones, R = f.rest; run(p, .3); f.wince(); run(p, .1); const lid = B.lidL.rotation.x, brow = B.browInL.position.y - R.browInL.y; run(p, 1.2);
    assert.ok(lid > f.lid * .8 && brow < -.0015 && B.lidL.rotation.x < f.lid * .2 && Math.abs(B.browInL.position.y - R.browInL.y) < 3e-4, `a wince: eyes screwed shut at once (${lid.toFixed(2)}), brows down, and gone in a second`);
    f.set('blink', 1); p.rig.fine = false; run(p, .5); assert.ok(B.lidL.rotation.x < f.lid * .2, 'seen from further off the face is left alone'); f.update(.5); assert.ok(B.lidL.rotation.x < f.lid * .2, 'and update() leaves it to the rig');
    p.rig.fine = true; run(p, .5); assert.ok(B.lidL.rotation.x > f.lid * .95); f.still(); assert.ok(B.lidL.rotation.x === 0 && B.jaw.rotation.x === 0 && B.eyeL.rotation.y === 0 && B.cornerL.position.equals(R.cornerL), 'still(): every bone back at rest');
    const q = skeleton({}), own = new LiveFace(q, q.bones); own.blinkEvery = 0; own.set('open', 1); for (let i = 0; i < 40; i++) own.update(dt); assert.ok(q.bones.jaw.rotation.x > .06, 'a face with no rig running is stepped by update()'); }
  // and what it costs
  { const time = on => { const p = skeleton({}); p.rig.steps = false; if (!on) p.rig.face = null; const t0 = performance.now(); for (let i = 0; i < 20000; i++) { p.rig.update(dt); if (i % 4 === 0) p.updateMatrixWorld(true); } return (performance.now() - t0) / 20000 * 1000; };
    time(true); time(false); const a = time(true), b = time(false); assert.ok(a - b < 8, `a live face costs ${(a - b).toFixed(1)} microseconds a person an update`); }
  console.log('gs.models: a live face (bones for eyes, lids, brows, jaw and mouth corners; lips that part; a blink that closes the eye; eyes onto a point and holding a spot as the head turns; expressions, speech, sleep, a wince) ok');
}

// skin and eyes that read as flesh (field.js thickness(), human-shapes.js finish() and eyeball(), recipes.js 'skin'): how thin the
// flesh is at each point of an ear and how open it is behind (light comes through an ear, and through nothing else), an eye with a
// cornea, and a skin of pores and fine lines
{
  const F = await import('../../src/kit/models/field.js'); await F.thinReady;
  const HS = await import('../../src/kit/models/human-shapes.js'), HH = await import('../../src/kit/models/human-head.js'), { RECIPES } = await import('../../src/kit/models/recipes.js');
  // ---- how thin: straight in from a point until the solid ends, and how far it is open beyond
  { const slab = (x, y, z) => Math.max(Math.abs(z) - .002, Math.abs(x) - .05, Math.abs(y) - .05);   // a sheet 4 mm thick, 10 cm square
    const block = (x, y, z) => Math.max(Math.abs(x) - .05, Math.abs(y) - .05, Math.abs(z) - .05), wall = (x, y, z) => Math.min(slab(x, y, z), Math.max(Math.abs(z + .0265) - .0225, Math.abs(x) - .05, Math.abs(y) - .05));   // (the sheet 2 mm off a block)
    const T = (at, p, n) => F.thickness(at, ...p, ...n, .0005, .016, .004, .08, [0, 0]), r2 = Math.SQRT1_2;
    const sheet = T(slab, [0, 0, .002], [0, 0, 1]), rim = T(slab, [.05, 0, 0], [1, 0, 0]), solid = T(block, [0, 0, .05], [0, 0, 1]), edge = T(block, [.05, 0, .05], [r2, 0, r2]), near = T(wall, [0, 0, .002], [0, 0, 1]);
    assert.ok(Math.abs(sheet[0] - .004) < .0006 && sheet[1] > .079, `a sheet 4 mm thick measures ${(sheet[0] * 1000).toFixed(2)} mm, with ${(sheet[1] * 100).toFixed(1)} cm open behind it`);
    assert.ok(Math.abs(rim[0] - .004) < .0011 && rim[1] === 0, `its rim reads as thin as the sheet: ${(rim[0] * 1000).toFixed(2)} mm`);
    assert.ok(solid[0] === .016 && solid[1] === 0 && edge[0] === .016 && edge[1] === 0, `a block is thick, on a face and at a square edge: ${[solid[0], edge[0]]}`);
    assert.ok(near[0] === .016 && near[1] < .004, `a sheet lying 2 mm off a wall counts as thick: light has nowhere to come from (${(near[1] * 1000).toFixed(1)} mm open)`); }
  // ---- the head: only the ears are thin
  const face = { jaw: 1, chin: 1, brow: 1, nose: 1, lips: 1, cheeks: 1, eyes: 1, soft: 0 }, { HC, EYE } = HH;
  const sp = { build: { shoulders: 1, chest: 1, waist: 1, hips: 1, limbs: 1, bust: 0, neck: 1 }, top: { kind: 'shirt', sleeves: 'long', pockets: 0 }, legs: { kind: 'trousers' }, feet: { kind: 'shoes' }, face, hat: null, belt: null, web: null, extras: {}, pack: null, gear: [], hands: 'open', gloves: null, hair: '#333', hairStyle: 'short', moustache: false };
  const jobs = HS.jobsFor(sp), p = HS.sculpt(jobs.find(j => j.kind === 'head')), P = p.P, n = p.n, th = p.thin;
  { assert.ok(th instanceof Uint8Array && th.length === n * 2, 'the head says how thin it is and how open behind, two numbers a point');
    let L = 0, R = 0, most = 0, open = 0, shut = 0, stray = 0; const box = [9, -9, 9, -9, 9, -9];
    for (let i = 0; i < n; i++) { const t = th[i * 2]; if (!t) { if (th[i * 2 + 1]) stray++; continue; } const x = P[i * 3], ax = Math.abs(x), hy = P[i * 3 + 1] - HC[1], hz = P[i * 3 + 2] - HC[2];
      if (x > 0) L++; else R++; most = Math.max(most, t); if (th[i * 2 + 1] > 128) open++; else shut++;
      box[0] = Math.min(box[0], ax); box[1] = Math.max(box[1], ax); box[2] = Math.min(box[2], hy); box[3] = Math.max(box[3], hy); box[4] = Math.min(box[4], hz); box[5] = Math.max(box[5], hz); }
    assert.ok(L > 150 && Math.abs(L - R) < L * .1 && most > 230 && stray === 0, `thin flesh on both ears alike: ${L} points on the left, ${R} on the right, ${(most / 255).toFixed(2)} at the thinnest`);
    assert.ok(box[0] > .06 && box[1] < .1 && box[2] > -.05 && box[3] < .05 && box[4] > -.05 && box[5] < .03, `and nowhere but the ears (no lip, lid, nostril or neck): all of it within ${box.map(v => (v * 1000).toFixed(0))} mm of the head's middle`);
    assert.ok(open > 50 && shut > 50, `the far side of an ear lies against the head: ${open} points are open behind, ${shut} have the skull there`);
    // measured in steps a cell apart, then evened out between neighbours: no terraces
    let worst = 0, sum = 0, edges = 0; const I = p.I[0]; for (let t = 0; t < I.length; t += 3) for (let e = 0; e < 3; e++) { const a = I[t + e], b = I[t + (e + 1) % 3]; if (th[a * 2] && th[b * 2]) { const d = Math.abs(th[a * 2] - th[b * 2]); worst = Math.max(worst, d); sum += d; edges++; } }
    assert.ok(sum / edges < 40 && worst < 160, `no terraces: it changes by ${(sum / edges / 255).toFixed(2)} from one point to the next on average, ${(worst / 255).toFixed(2)} at the most`);
    for (const kind of ['hand', 'trunk']) { const q = HS.sculpt(jobs.find(j => j.kind === kind)); assert.ok(!q.thin, `a ${kind} has no thin flesh to measure`); } }
  // ---- the eyes: rings from the pupil out, a cornea a quarter of a millimetre proud with a real cornea's normals, colours in bands
  { const r = .0122 * HH.ES, c = [EYE[0], HC[1] + EYE[1], HC[2] + EYE[2]], bands = new Map(); let count = 0, proud = 0, out = 0, lean = 0, round = 0, mid = null;
    for (let i = 0; i < n; i++) { const s = p.slots[p.slot[i]]; if (!s.startsWith('eye') || P[i * 3] < 0) continue; count++;
      const d = [P[i * 3] - c[0], P[i * 3 + 1] - c[1], P[i * 3 + 2] - c[2]], l = Math.hypot(...d), an = Math.acos(Math.min(1, d[2] / l)), N = [p.N[i * 3] / 32767, p.N[i * 3 + 1] / 32767, p.N[i * 3 + 2] / 32767], na = Math.acos(Math.min(1, N[2]));
      bands.set(s, (bands.get(s) || 0) + 1); proud = Math.max(proud, l - r); if (l < r - 2e-6 || l > r + .00026) out++;
      if (an < 1e-3) mid = N; else if (an > .2 && an < .5) lean = Math.max(lean, na - an); else if (an > .65 && Math.abs(na - an) > .01) round++; }
    assert.ok(count === 264 && [0, 1, 2, 3, 4, 5, 6, 7].every(k => bands.get('eye' + k) >= 24), `an eye is 11 rings of 24 points in 8 bands of colour: ${count} points, ${[...bands].map(b => b.join(' ')).join(', ')}`);
    assert.ok(out === 0 && proud > .00024 && proud < .00026, `the cornea stands ${(proud * 1000).toFixed(2)} mm proud of the ball (the lids pass a fifth of a millimetre over it) and nothing else does`);
    assert.ok(mid && mid[2] > .999 && lean > .12 && round === 0, `its normals are a cornea's: straight out in the middle, ${lean.toFixed(2)} rad further over than the ball's at the iris's edge, the ball's own on the white`); }
  // ---- skin as a recipe: pores and fine lines, pale so a person's own colour comes through whole
  { assert.deepEqual(Object.keys(RECIPES).filter(n => RECIPES[n].metal), ['metal', 'rust', 'paint', 'hull', 'corrugated', 'galvanised', 'diamond', 'brushed', 'gunmetal', 'stripes', 'emblem', 'pattern'], 'the recipes with metal in them');
    assert.ok(RECIPES.skin && RECIPES.palm && RECIPES.thatch && RECIPES.runes?.emissive && Object.keys(RECIPES).length === 43, 'skin, palm, thatch, stripes, emblem, scales, crystal, runes, pattern among the recipes: ' + Object.keys(RECIPES).length); }
  console.log('gs.models: skin and eyes that read as flesh (how thin a sheet, a rim, a block and a sheet against a wall measure; only the ears of a head are thin, on both sides alike and smoothly; an eye in rings and bands with a cornea; a skin recipe) ok');
}

// the real look (human.js look: 'real', realFace; human-head.js reliefOf and a real face's head): a face from a seed with its age and
// weight in it, the folds and hollows of a real face pressed into its skin, a jaw as broad as a real one, and two sides not quite alike
{
  const F = await import('../../src/kit/models/field.js'), HH = await import('../../src/kit/models/human-head.js'), { realFace } = await import('../../src/kit/models/human.js'), { Color } = await import('three');
  const { HC, RELIEF, reliefOf } = HH, base = { jaw: 1, chin: 1, brow: .82, nose: 1, lips: 1, cheeks: 1, eyes: 1, soft: 0 };
  // ---- the face from a seed: the same seed, the same face; age thins the lips, hoods the lids and greys the hair
  // (the sculpted face's measures: gnm: false; a real face is a GNM face unless the game says not)
  assert.ok(realFace({ seed: 7 }, false, base).f.gnm && !realFace({ seed: 7, gnm: false }, false, base).f.gnm, 'a real face is a GNM face, the sculpted one with gnm: false');
  { const a = realFace({ seed: 7, age: 25, gnm: false }, false, base), b = realFace({ seed: 7, age: 25, gnm: false }, false, base), c = realFace({ seed: 8, age: 25, gnm: false }, false, base), old = realFace({ seed: 7, age: 75, gnm: false }, false, base);
    assert.deepEqual(a, b, 'the same seed, the same face'); assert.notDeepEqual(a.f, c.f, 'another seed, another face');
    assert.ok(a.f.real === 1 && a.f.es === 1 && a.f.age === 25 && Object.values(a.f).every(v => typeof v !== 'number' || Math.round(v * 1e4) / 1e4 === v), 'life-size eyes, its age, every measure to four figures (the face names the saved shape)');
    assert.ok(old.f.lips < a.f.lips * .85 && old.f.lidFold > a.f.lidFold && old.f.eyes < a.f.eyes && old.f.ears > a.f.ears && old.f.nose > a.f.nose, `older: thinner lips (${a.f.lips} to ${old.f.lips}), lower lids, smaller eyes, bigger ears, a longer nose`);
    const lum = h => new Color(h).getHSL({}).l; assert.ok(a.skin && a.hair && a.iris && lum(old.hair) > lum(a.hair), `a skin, hair and eyes from the seed, the hair greying with age (${a.hair} to ${old.hair})`);
    // eye colours by heritage, as among real people: blue, green or grey for about half of European faces, hardly ever for African or East Asian ones
    { const pale = new Set(['#5a7a9a', '#4a6a3a', '#6a8090', '#7a8ea0', '#5e6a48']), by = {}; for (let s = 0; s < 300; s++) { const r = realFace({ seed: s, gnm: false }, s % 2 === 0, base), k = r.f.kin; if (!k) continue; const top = Object.keys(k).find(n => k[n] >= .99); if (top) { const b = by[top] ||= [0, 0]; b[0]++; if (pale.has(r.iris)) b[1]++; } }
      const share = n => by[n] ? by[n][1] / by[n][0] : 0; assert.ok(share('european') > .3 && share('european') < .8 && share('african') < .02 && share('east-asian') < .03 && (by.african?.[0] || 0) > 20, `pale eyes by heritage: ${JSON.stringify(by)}`); }
    const given = realFace({ seed: 7, skin: '#5c3a26', hair: null, iris: '#123456' }, false, base); assert.ok(given.skin === null && given.hair === undefined && given.iris === null, 'what the game gave is its own: no skin, hair or eyes picked for it');
    const plain = realFace({}, false, base); assert.ok(plain.f.age === 30 && plain.f.fat === .5 && plain.f.asym === .3 && plain.skin === null, 'no seed: an average face of thirty'); }
  // ---- the folds: nothing far from the face, never more than RELIEF, deeper with age, both sides alike unless the face is uneven
  { const young = reliefOf({ age: 25, fat: .5 }), old = reliefOf({ age: 75, fat: .5 }), uneven = reliefOf({ age: 40, fat: .5, asym: .9, aseed: 3.3 });
    let deep = [0, 0], most = 0, odd = 0, oddEye = 0;
    for (let x = -.07; x <= .07; x += .0025) for (let y = -.15; y <= .06; y += .0025) for (let z = -.02; z <= .11; z += .0025) {
      const Y = HC[1] + y, Z = HC[2] + z, h0 = young(x, Y, Z), h1 = old(x, Y, Z); most = Math.max(most, Math.abs(h0), Math.abs(h1), Math.abs(uneven(x, Y, Z)));
      deep[0] = Math.min(deep[0], h0); deep[1] = Math.min(deep[1], h1);
      assert.ok(young(-x, Y, Z) === h0, 'an even face: its folds the same both sides');
      const d = Math.abs(uneven(x, Y, Z) - uneven(-x, Y, Z)); if (Math.hypot(Math.abs(x) - HH.EYE[0], y - HH.EYE[1], z - HH.EYE[2]) < .016) oddEye = Math.max(oddEye, d); else odd = Math.max(odd, d);
    }
    assert.ok(young(.2, HC[1], HC[2]) === 0 && young(0, HC[1] + .3, HC[2]) === 0 && most <= RELIEF, `nothing far from the face; at most ${(most * 1000).toFixed(2)} mm (RELIEF ${RELIEF * 1000} mm)`);
    assert.ok(deep[1] < deep[0] * 2 && deep[0] < -.0003, `deeper with age: ${(deep[0] * 1000).toFixed(2)} mm at 25, ${(deep[1] * 1000).toFixed(2)} mm at 75`);
    assert.ok(odd > .0004 && oddEye === 0, `an uneven face: up to ${(odd * 1000).toFixed(2)} mm between its two sides, and none round the eyes`); }
  // ---- the head: a real jaw is broader than the clean face's narrowing V, and an uneven face's two halves differ
  { const box = [[-.1, HC[1] - .14, -.12], [.1, HC[1] + .02, .13]], meshOf = face => F.mesh(HH.head({ face, neck: 1, hair: 'bald' }), { cell: .004, ao: false, bounds: box });
    const jaw = m => { let w = 0; for (let i = 0; i < m.n; i++) { const y = m.P[i * 3 + 1] - HC[1], z = m.P[i * 3 + 2] - HC[2]; if (y > -.082 && y < -.072 && z > .0 && z < .03) w = Math.max(w, Math.abs(m.P[i * 3])); } return w; };
    // (how far apart its two sides stand, in mm on average, seen from the front a millimetre at a time from the nose to the chin: a
    // measure of where the surface is, not of how many points lie on each side, which any change to the face shifts by chance)
    const halves = m => { const P = m.P, I = m.I, nx = 101, ny = 81, Z = new Float32Array(nx * ny).fill(-1), X = i => P[i] * 1000 + 50, Y = i => (P[i + 1] - HC[1] + .11) * 1000;
      for (let t = 0; t < I.length; t += 3) { const a = I[t] * 3, b = I[t + 1] * 3, c = I[t + 2] * 3, ax = X(a), ay = Y(a), bx = X(b), by = Y(b), cx = X(c), cy = Y(c), den = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy); if (Math.abs(den) < 1e-12) continue;
        for (let j = Math.max(0, Math.ceil(Math.min(ay, by, cy))); j <= Math.min(ny - 1, Math.floor(Math.max(ay, by, cy))); j++) for (let i = Math.max(0, Math.ceil(Math.min(ax, bx, cx))); i <= Math.min(nx - 1, Math.floor(Math.max(ax, bx, cx))); i++) {
          const u = ((by - cy) * (i - cx) + (cx - bx) * (j - cy)) / den, v = ((cy - ay) * (i - cx) + (ax - cx) * (j - cy)) / den, w = 1 - u - v; if (u < -1e-9 || v < -1e-9 || w < -1e-9) continue;
          const z = u * P[a + 2] + v * P[b + 2] + w * P[c + 2]; if (z > Z[j * nx + i]) Z[j * nx + i] = z; } }
      let s = 0, k = 0; for (let j = 0; j < ny; j++) for (let i = 51; i < nx; i++) { const p = Z[j * nx + i], q = Z[j * nx + nx - 1 - i]; if (p > 0 && q > 0) { s += Math.abs(p - q); k++; } } return s / k * 1000; };
    const clean = meshOf(base), real = meshOf({ ...base, real: 1, es: 1, age: 40, fat: .5, asym: 0 }), uneven = meshOf({ ...base, real: 1, es: 1, age: 40, fat: .5, asym: .9, aseed: 3.3 });
    assert.ok(jaw(real) > jaw(clean) + .004, `a real jaw is broader: ${(jaw(clean) * 2000).toFixed(0)} mm across the clean face's, ${(jaw(real) * 2000).toFixed(0)} mm a real one's`);
    assert.ok(halves(real) < .15 && halves(uneven) > halves(real) * 3, `an even face's halves alike (${halves(real).toFixed(2)} mm apart), an uneven one's not (${halves(uneven).toFixed(2)} mm)`); }
  // ---- a heritage (human.js kinOf, human-fit.js FIT_KIN and kinTable): the shape of a real man's or woman's head of one background, or a
  // mix, fitted to GNM Head; from the seed and the skin when the game gives none; the throat left to the neck (a scan whose jaw sits lower
  // than ours had pulled it in under the chin and left a lump), and a woman's fit worked out on a woman's head (it had been on a man's)
  { const FM = await import('../../src/kit/models/human-fit.js'), { KIN, FIT_KIN, kinTable, FIT_N } = FM;
    assert.deepEqual(realFace({ seed: 7, heritage: 'african' }, false, base).f.kin, { african: 1 }, 'a heritage the game gives is the face\'s');
    assert.deepEqual(realFace({ seed: 7, heritage: { european: 3, 'east-asian': 1 } }, false, base).f.kin, { european: .75, 'east-asian': .25 }, 'a mix, in shares that come to one');
    assert.ok(!('kin' in realFace({ seed: 7, heritage: false }, false, base).f) && !('kin' in realFace({}, false, base).f), 'heritage: false, or no seed and no skin: the one scan\'s fit, as before');
    const tally = skin => { const t = Object.fromEntries(KIN.map(k => [k, 0])); for (let i = 0; i < 60; i++) { const k = realFace({ seed: i, skin }, false, base).f.kin; for (const n in k) t[n] += k[n]; } return t; };
    const dark = tally('#3b2417'), fair = tally('#f2d6c4');
    assert.ok(dark.african > 40 && fair.african < 3 && fair.european + fair['east-asian'] > 45, `from the skin: mostly african with a dark one (${JSON.stringify(dark)}), mostly european or east asian with a fair one (${JSON.stringify(fair)})`);
    const n = FIT_N[0] * FIT_N[1];
    for (const sx of ['f', 'm']) for (const k of KIN) assert.ok(Buffer.from(FIT_KIN[sx + ':' + k], 'base64').length === n, `a table for each sex and heritage (${sx}:${k})`);
    const one = kinTable(false, { european: 1 }), mix = kinTable(false, { european: .5, african: .5 }), e = kinTable(false, { european: 1 }), a = kinTable(false, { african: 1 });
    let off = 0; for (let i = 0; i < n; i++) off = Math.max(off, Math.abs(mix[i] - (e[i] + a[i]) / 2)); assert.ok(one === e && off < 1e-6, 'a mix is the tables in its shares (and the same mix is worked out once)');
    // the head: a woman's fitted head is as wide low in the face as a real woman's (our own narrows to a V), and the throat under the chin
    // is never drawn in (the lump), only eased out after a lower chin
    const woman = { jaw: .94, chin: .9, brow: .62, nose: .86, lips: 1.25, cheeks: 1, eyes: 1.08, soft: 1, real: 1, es: 1, age: 35, fat: .5, asym: 0, aseed: 0 };
    const wide = (fit, kin) => { const m = F.mesh(HH.head({ face: { ...woman, ...(kin ? { kin } : {}) }, neck: 1, hair: 'bald', ...(fit ? {} : { fit: false }) }), { cell: .004, ao: false, bounds: [[-.1, HC[1] - .17, -.12], [.1, HC[1] + .02, .13]] });
      let w = 0; const front = new Map(); for (let i = 0; i < m.n; i++) { const x = m.P[i * 3], y = m.P[i * 3 + 1] - HC[1], z = m.P[i * 3 + 2] - HC[2]; if (y > -.068 && y < -.062 && z > -.01) w = Math.max(w, Math.abs(x));
        if (Math.abs(x) < .004 && y < -.118 && y > -.15) { const k = Math.round(y * 250); front.set(k, Math.max(front.get(k) ?? -1, z)); } } return { w, front }; };
    const plainW = wide(false), fitW = wide(true, { 'east-asian': 1 });
    let drawn = 0; for (const [k, z] of fitW.front) if (plainW.front.has(k)) drawn = Math.min(drawn, z - plainW.front.get(k));
    assert.ok(fitW.w > plainW.w + .004, `a woman's face as wide at the mouth as a real one: ${(plainW.w * 2000).toFixed(0)} mm unfitted, ${(fitW.w * 2000).toFixed(0)} mm fitted`);
    assert.ok(drawn > -.001, `the throat under the chin never drawn in (at most ${(-drawn * 1000).toFixed(1)} mm)`); }
  // ---- a GNM face (human({ gnm: true }), human-gnm.js): one of GNM Head's heads, drawn by sex and heritage from the seed, with the outlines
  // the rest of the face is built along; its skin a field that is inside the head and outside round it, with no bubble of outside behind
  // the lips (GNM's lips run on into each other: they are closed in a crease) and no pocket of inside by the neck (the sides of the far
  // grid are worked out by regions, not handed on from node to node); the lips cut along one line where they meet
  { const G = await import('../../src/kit/models/human-gnm.js'), HS = await import('../../src/kit/models/human-shapes.js'); await G.gnmReady();
    const face = (seed, sex, heritage) => realFace({ seed, sex, heritage, gnm: true }, sex === 'f', base).f, k = face(4, 'f', 'east-asian'), g = k.gnm;
    assert.deepEqual(face(4, 'f', 'east-asian').gnm.c, g.c, 'the same seed, the same head');
    assert.ok(g.c.length === 32 && face(5, 'f', 'east-asian').gnm.c.some((v, i) => Math.abs(v - g.c[i]) > .3), 'another seed, another head');
    const mean = (fem, kin) => G.gnmDraw(fem, kin), far = (a, b) => Math.hypot(...a.map((v, i) => v - b[i]));
    assert.ok(far(mean(true, { european: 1 }), mean(false, { european: 1 })) > 1 && far(mean(false, { african: 1 }), mean(false, { 'east-asian': 1 })) > 1, 'a woman\'s head and a man\'s, each background\'s, apart');
    assert.ok(g.rim.w > .009 && g.rim.w < .014 && g.lip.half > .017 && g.lip.half < .029 && g.eye[0] > .026 && g.eye[0] < .035 && g.lip.up[0] > g.lip.line[0] && g.lip.dn[0] < g.lip.line[0],
      `its outlines: an eye opening ${(g.rim.w * 2000).toFixed(0)} mm long, a mouth ${(g.lip.half * 2000).toFixed(0)} mm wide, the eyes ${(g.eye[0] * 2000).toFixed(0)} mm apart, each lip's red on its side of the line`);
    const at = HH.Hd(0, HH.EYE[1], HH.EYE[2]), H = G.gnmHead(k, at), d = (x, y, z) => H.d(x, HC[1] + y, HC[2] + z);
    assert.ok(d(0, 0, 0) < -.05 && d(0, .2, 0) > .05 && d(.15, 0, 0) > .03, 'inside the head, outside over it and beside it');
    let bubble = -1; for (const x of [-.0145, .0145]) for (let z = .075; z < .094; z += .001) bubble = Math.max(bubble, d(x, -.066, z));
    let pocket = 1; for (let x = .085; x < .12; x += .005) pocket = Math.min(pocket, d(x, -.093, -.053));
    assert.ok(bubble < 0 && pocket > 0, `no bubble behind the lips (${(bubble * 1000).toFixed(1)} mm), no pocket beside the neck (${(pocket * 1000).toFixed(1)} mm)`);
    let deep = 0, line = 0; HS.finish(HH.head({ face: k, neck: 1, hair: 'bald' }, []), { cell: .002, bones: () => [['head', 1]], keep: [.16, .023, .0036], err: [.0004, .004, .02], reach: .07, blend: .01,
      after: m => { const r = HH.partLips(m, k); line = r.line.length; for (const [u] of r.line) if (r.P[u * 3 + 2] - HC[2] < .09 && Math.abs(r.P[u * 3]) < .017) deep++; return r; } });
    assert.ok(line > 30 && deep === 0, `the lips cut along where they meet (${line} points), never deep in the head (${deep})`);
    // grown old (gnmAged): the same head at 78 has jowls over the line of the jaw and its lips sunk back
    const aged = realFace({ seed: 4, sex: 'f', heritage: 'east-asian', gnm: true, age: 78 }, true, base).f, young = realFace({ seed: 4, sex: 'f', heritage: 'east-asian', gnm: true, age: 24 }, true, base).f;
    const Ho = G.gnmHead(aged, at), Hy = G.gnmHead(young, at), front = (x, hy) => { let z = .2; while (z > 0 && Hy.d(x, HC[1] + hy, HC[2] + z) > 0) z -= .0002; return z; };
    const jx = young.gnm.lip.half + .019, jy = young.gnm.lip.line[0] - .04, jz = front(jx, jy), ly = young.gnm.lip.line[0] + .003, lz = front(0, ly);
    const jowl = -Ho.d(jx, HC[1] + jy, HC[2] + jz), sunk = Ho.d(0, HC[1] + ly, HC[2] + lz);
    assert.ok(jowl > .001 && sunk > .0005, `grown old: jowls ${(jowl * 1000).toFixed(1)} mm out, lips ${(sunk * 1000).toFixed(1)} mm back`);
    // by weight (gnmLean): a lean face's cheek falls in under the cheekbone and the skin under its jaw is drawn up; a heavy one's is full
    const by = w => G.gnmHead(realFace({ seed: 4, sex: 'f', heritage: 'east-asian', gnm: true, age: 24, weight: w }, true, base).f, at), lean = by(.25), full = by(.8);
    const cx = young.gnm.lip.half + .025, cy = young.gnm.lip.line[0] + .017, cz = front(cx, cy), uy = young.gnm.lip.line[0] - .06; let uz = .06; while (uz > -.02 && Hy.d(0, HC[1] + uy, HC[2] + uz) > 0) uz -= .0005; uz += .012;
    const under = H => { let y = uy - .03; while (y < uy + .03 && H.d(0, HC[1] + y, HC[2] + uz) < 0) y += .0002; while (y < uy + .03 && H.d(0, HC[1] + y, HC[2] + uz) > 0) y += .0002; return y; };
    const hollow = lean.d(cx, HC[1] + cy, HC[2] + cz) - full.d(cx, HC[1] + cy, HC[2] + cz), lift = under(lean) - under(full);
    assert.ok(hollow > .002 && lift > .002, `by weight: a lean cheek ${(hollow * 1000).toFixed(1)} mm further in than a heavy one, the skin under a lean jaw ${(lift * 1000).toFixed(1)} mm higher`); }
  // ---- the fine detail of a real face's skin (human-paint.js): its lines come with age, oil in the middle of the face, freckles and spots in its paint
  { const HP = await import('../../src/kit/models/human-paint.js'), f = age => ({ ...base, real: 1, es: 1, age, aseed: 2.5, freckles: 0 }), sum = (age, lips = false) => { const ff = f(age), rim = HH.rimOf(ff), q = [0, 0, 0]; let s = 0, most = 0; for (let x = 0; x < .08; x += .0005) for (let y = -.12; y < .085; y += .0005) { if ((x < .034 && y < -.045 && y > -.092 && HH.mouthAt(x, y, ff, q)[1] > 0) !== lips) continue; const v = HP.linesAt(x, y, ff, rim); s += v; most = Math.max(most, v); } return [s, most]; };   // (lips: on the lips alone, where the fine creases are at any age; else off them)
    const [y0, m0] = sum(22), [y1] = sum(45), [y2, m2] = sum(75);
    assert.ok(y0 === 0 && m0 === 0 && y1 > 0 && y2 > y1 * 1.5 && m2 <= 1, `fine lines come with age: none at 22, ${y1.toFixed(0)} at 45, ${y2.toFixed(0)} at 75 (summed over the face)`);
    const [l0] = sum(22, true); assert.ok(l0 > 20, `the lips creased at any age: ${l0.toFixed(0)} at 22`);
    assert.ok(HP.oilAt(0, .025, 0) > .5 && HP.oilAt(.005, -.02, 0) > .5 && HP.oilAt(.05, -.03, 0) === 0, 'oily down the middle of the face (the forehead, the nose), not on the cheeks');
    const det = HP.paintDetail({ face: f(70) }), W = HP.FACE_REAL.w, H = HP.FACE_REAL.h; let low = 0, oily = 0; for (let i = 0; i < W * H; i++) { if (det[i * 2] < 200) low++; if (det[i * 2 + 1] > 128) oily++; }
    assert.ok(det.length === W * H * 2 && low > 200 && low < W * H * .05 && oily > W * H * .01 && oily < W * H * .2 && det[0] === 255 && det[(W - 1) * 2] === 255, `a picture of it: ${low} dots in a line, ${oily} oily, its edges plain`);
    const paint = o => HP.paintFace({ face: { ...f(30), ...o }, fem: true, skin: [.7, .5, .4], brow: [.1, .08, .06], lips: [.5, .25, .2], lash: [.05, .04, .03], mouth: [.1, .05, .05] }), a = paint({ freckles: 1 }), b = paint({ freckles: 0 }); let more = 0; for (let i = 0; i < a.length; i += 4) if (a[i + 1] < b[i + 1] - 8) more++;
    assert.ok(more > 100 && more < a.length / 4 * .05, `freckles on fair skin that has them: ${more} dots darker`);
    // a look's pictures as one job (paintLook: painted in a worker and kept, human.js): the very bytes the two painters give
    { const o = { face: { ...f(48), freckles: .4 }, fem: false, stubble: .35, beard: 0, skin: [.7, .5, .4], brow: [.1, .08, .06], lips: [.5, .25, .2], lash: [.05, .04, .03], mouth: [.1, .05, .05] }, same = (x, y) => x.length === y.length && x.every((v, i) => v === y[i]);
      const L = HP.paintLook(o), again = HP.paintLook(structuredClone(o));
      assert.ok(same(L.face, HP.paintFace(o)) && same(L.lines, HP.paintLines({ face: o.face })) && same(L.face, again.face) && same(L.lines, again.lines), 'a look painted as a job is the face and the lines as they were painted one by one, and the same from a copy of what was asked');
      const plain = HP.paintLook({ ...o, face: { ...base } }); assert.ok(plain.lines === null && plain.face.length === HP.FACE.w * HP.FACE.h * 4, 'a face that is not a real one has no lines picture'); }
    // the lines that come with expressions: each kind where it belongs on the face, at any age, deeper with it
    const at = (age, c) => { const ff = f(age), rim = HH.rimOf(ff), q = [0, 0, 0, 0], where = [0, 0, 0]; let s = 0; for (let x = 0; x < .08; x += .0005) for (let y = -.12; y < .085; y += .0005) { const v = HP.wrinklesAt(x, y, ff, rim, q)[c]; s += v; where[0] += v * x; where[1] += v * y; } return [s, where[0] / s, where[1] / s]; };
    const fh = at(25, 0), gl = at(25, 1), cf = at(25, 2), nl = at(25, 3), old2 = at(70, 2);
    assert.ok(fh[0] > 0 && fh[2] > .035 && fh[2] < .07 && gl[0] > 0 && gl[1] < .018 && gl[2] > -.02 && gl[2] < .03 && cf[0] > 0 && cf[1] > .04 && Math.abs(cf[2]) < .015 && nl[0] > 0 && nl[1] > .015 && nl[1] < .035 && nl[2] < -.04 && nl[2] > -.08 && old2[0] > cf[0] * 1.2,
      `expression lines where they belong, at 25 too: the forehead (${(fh[2] * 1000).toFixed(0)} mm over the eyes), between the brows and down the nose (${(gl[1] * 1000).toFixed(0)} mm out), crow's feet (${(cf[1] * 1000).toFixed(0)} mm out), nose to mouth (${(nl[2] * 1000).toFixed(0)} mm down); deeper at 70 (${(old2[0] / cf[0]).toFixed(2)}x)`);
    const wp = HP.paintWrinkles({ face: f(50) }), WW = HP.FACE_WR.w, WH = HP.FACE_WR.h, seen = [0, 0, 0, 0]; for (let i = 0; i < WW * WH; i++) for (let c = 0; c < 4; c++) if (wp[i * 4 + c] > 100) seen[c]++;
    assert.ok(wp.length === WW * WH * 4 && seen.every(n => n > 20 && n < WW * WH * .08) && wp.slice(0, WW * 4).every(v => v === 0), `a picture of them, four kinds a dot (${seen.join(', ')} dots deep), its edges smooth`);
    // one picture for the skin's shader (paintLines: a shader may read only so many): the fine lines and the oil as they were, and the four
    // kinds two to a number, told apart by where they are (LINES): no line of a pair may cross to the other's side, on any face
    const faces = [f(20), f(50), f(80), realFace({ seed: 3, age: 30, gnm: true, heritage: 'european' }, false, base).f, realFace({ seed: 9, age: 66, gnm: true, heritage: 'african' }, false, base).f, realFace({ seed: 5, age: 41, sex: 'f', gnm: true, heritage: 'east-asian' }, true, base).f];
    let crossed = 0, gap = 1e9, held = 0, lost = 0;
    for (const face of faces) {
      const q = HP.paintWrinkles({ face }), d = HP.paintDetail({ face }), L = HP.paintLines({ face }), jb = HP.LINES.brow * WH, jn = HP.LINES.nose * WH, near = [WH, WH];
      for (let j = 0; j < WH; j++) for (let i = 0; i < WW; i++) {
        const at = (j * WW + i) * 4, y = j + .5;
        // (a dot off its side, or within a dot of the line between: the picture is read between its dots, so each side keeps a dot clear)
        if (q[at] && y < jb + 1 || q[at + 2] && y > jb - 1 || q[at + 1] && y < jn + 1 || q[at + 3] && y > jn - 1) crossed++;
        if (q[at] || q[at + 2]) near[0] = Math.min(near[0], Math.abs(y - jb)); if (q[at + 1] || q[at + 3]) near[1] = Math.min(near[1], Math.abs(y - jn));
      }
      gap = Math.min(gap, near[0], near[1]);
      assert.equal(L.length, W * H * 4, 'the one picture: four numbers a dot, as fine as the paint');
      for (let i = 0; i < W * H; i++) if (L[i * 4] !== d[i * 2] || L[i * 4 + 1] !== d[i * 2 + 1]) lost++;
      // (each wrinkle dot's deepest kind of each pair is in the picture at the dots it covers, to within the rounding of reading between dots)
      for (let j = 1; j < WH - 1; j++) for (let i = 1; i < WW - 1; i++) { const at = (j * WW + i) * 4, a = Math.max(q[at], q[at + 2]), b = Math.max(q[at + 1], q[at + 3]); if (a < 40 && b < 40) continue;
        let ma = 0, mb = 0; for (let v = 0; v < 2; v++) for (let u = 0; u < 2; u++) { const k = ((j * 2 + v) * W + i * 2 + u) * 4; ma = Math.max(ma, L[k + 2]); mb = Math.max(mb, L[k + 3]); }
        if (a >= 40 && ma < a * .6 || b >= 40 && mb < b * .6) lost++; else held++; }
    }
    assert.ok(crossed === 0 && gap >= 1 && lost === 0 && held > 500 && HP.LINES.brow > HP.LINES.nose && HP.LINES.brow < 1 && HP.LINES.nose > 0,
      `one picture of a face's lines: its fine lines and oil as they were, the expression lines two kinds to a number with none over the line between them (${crossed} dots across on ${faces.length} faces, the nearest ${gap.toFixed(1)} dots off it; ${held} deep dots kept, ${lost} lost)`); }
  // ---- a real face's eyes (human-shapes.js realEyeball, human-head.js eyeParts): the iris a flat disc set back under where the cornea is, the
  // white shaded under the upper lid; lashes on both lids of both eyes (the upper ones longer, riding the upper lid, fewer with age) and a pink
  // mound in each inner corner, all in the close set of triangles only; the clean face has none of it
  { const S = await import('../../src/kit/models/human-shapes.js'), face = { ...base, real: 1, es: 1, age: 30, fat: .5, asym: 0, aseed: 1.7 }, a = { face, neck: 1, hair: 'bald', moustache: 0, hat: null, foot: 0 };
    const p = S.sculpt({ kind: 'head', a }), clean = S.sculpt({ kind: 'head', a: { ...a, face: base } }), name = (q, i) => q.slots[q.slot[i]];
    const irisZ = q => { let lo = 9, hi = -9; for (let i = 0; i < q.n; i++) { const s = name(q, i); if (/^eye[0-4]$/.test(s) && q.P[i * 3] > 0) { lo = Math.min(lo, q.P[i * 3 + 2]); hi = Math.max(hi, q.P[i * 3 + 2]); } } return hi - lo; };
    assert.ok(irisZ(p) < .0006 && irisZ(clean) > .001, `the iris a flat disc: ${(irisZ(p) * 1000).toFixed(2)} mm deep from its middle to its edge (the clean eye's is ${(irisZ(clean) * 1000).toFixed(2)} mm, the ball's round)`);
    const shade = (q, up) => { let s = 0, c = 0; const ao = q.ao; for (let i = 0; i < q.n; i++) if (name(q, i) === 'eye6' && q.P[i * 3] > 0) { const dy = q.P[i * 3 + 1] - HC[1] - HH.EYE[1]; if (up ? dy > .004 : Math.abs(dy) < .002) { s += ao[i]; c++; } } return s / c; };
    assert.ok(shade(p, true) < shade(p, false) * .85, `the white shaded under the upper lid: ${shade(p, true).toFixed(0)} against ${shade(p, false).toFixed(0)} across the middle`);
    const lash = q => { const pts = []; for (let i = 0; i < q.n; i++) if (name(q, i) === 'lashes') pts.push(i); return pts; }, L = lash(p), far = new Set(p.I[1]);
    // (15 points a lash: five rings of three, so its curl bends smoothly)
    const strands = L.length / 15, caruncle = []; for (let i = 0; i < p.n; i++) if (name(p, i) === 'caruncle') caruncle.push(i);
    assert.ok(strands > 140 && Number.isInteger(strands) && lash(clean).length === 0 && L.every(i => !far.has(i)) && caruncle.length > 40 && caruncle.every(i => !far.has(i)), `lashes: ${strands} strands, a pink mound in each corner, close up only; none on the clean face`);
    // (upper lashes: their roots above the eye's middle, longer than the lower ones, going with the upper lid's bone)
    // (the middle half of them wholly: by the corners the lid's own edge moves less, and the lashes on it with it)
    let up = [0, 0], dn = [0, 0], lid = 0, lidOf = 0; const lidB = p.names.indexOf('lidL'), rim = HH.rimOf(face), across = [0, 0, 0];
    for (let k = 0; k < L.length; k += 15) {
      const r = L[k], t = L[k + 12], len = Math.hypot(p.P[t * 3] - p.P[r * 3], p.P[t * 3 + 1] - p.P[r * 3 + 1], p.P[t * 3 + 2] - p.P[r * 3 + 2]), above = p.P[r * 3 + 1] > HC[1] + HH.EYE[1];
      if (above) { up[0] += len; up[1]++; if (p.P[r * 3] > 0 && Math.abs(rim.at(p.P[r * 3], p.P[r * 3 + 1] - HC[1], across)[0]) < .5) { lidOf++; for (let q = 0; q < 4; q++) if (p.SI[r * 4 + q] === lidB && p.SW[r * 4 + q] > 128) { lid++; break; } } } else { dn[0] += len; dn[1]++; }
    }
    assert.ok(up[1] > dn[1] * 2 && up[0] / up[1] > dn[0] / dn[1] * 2 && lidOf > 30 && lid === lidOf, `upper lashes ${(up[0] / up[1] * 1000).toFixed(1)} mm on average, lower ${(dn[0] / dn[1] * 1000).toFixed(1)} mm; ${lid} of the ${lidOf} upper ones across the middle of the left eye go with its lid`);
    const old = lash(S.sculpt({ kind: 'head', a: { ...a, face: { ...face, age: 78 } } })).length / 15; assert.ok(old < strands * .85, `fewer lashes with age: ${old} at 78`);
    // (the brows: hairs one by one in each brow's band, close up only, lying on the skin (their roots no more than a millimetre off it, their
    // tips no further out than 3 mm), going with the brow's bones; a moustache on a real face is grown, not sculpted: no lump of its own)
    const bh = []; for (let i = 0; i < p.n; i++) if (name(p, i) === 'browhair') bh.push(i);
    const browB = ['browL', 'browInL', 'browR', 'browInR'].map(b => p.names.indexOf(b)); let onBrow = 0, roots = 0, out = 0;
    for (let k = 0; k < bh.length; k += 12) { const r = bh[k]; roots++; for (let q = 0; q < 4; q++) if (browB.includes(p.SI[r * 4 + q]) && p.SW[r * 4 + q] > 40) { onBrow++; break; } const tip = bh[k + 9]; out = Math.max(out, Math.hypot(p.P[tip * 3] - p.P[r * 3], p.P[tip * 3 + 1] - p.P[r * 3 + 1], p.P[tip * 3 + 2] - p.P[r * 3 + 2])); }
    const ys = bh.map(i => p.P[i * 3 + 1] - HC[1]), xs = bh.map(i => Math.abs(p.P[i * 3]));
    assert.ok(roots > 250 && bh.every(i => !far.has(i)) && onBrow > roots * .8 && out < .012 && Math.min(...ys) > .004 && Math.max(...ys) < .05 && Math.min(...xs) > .006 && Math.max(...xs) < .066 && !clean.slots.includes('browhair'),
      `brows of single hairs: ${roots} of them, ${onBrow} going with the brows' bones, the longest ${(out * 1000).toFixed(1)} mm, close up only; none on the clean face`);
    const mo = S.sculpt({ kind: 'head', a: { ...a, moustache: 1 } }), mc = S.sculpt({ kind: 'head', a: { ...a, face: base, moustache: 1 } });
    assert.ok(!mo.slots.includes('brow') && mc.slots.includes('brow'), 'a real moustache is grown from the lip (human.js), the clean one sculpted');
    // (a real moustache's and beard's single hairs, human-head.js eyeParts: the moustache's roots all on the skin of the upper lip, under the
    // nose and over the red of the lip, hanging no lower than a couple of millimetres above where the lips meet; a beard's down the jaw and under
    // the chin to a neckline above the throat, fewer at its edges than in the middle; close up only; none on a clean face or a bare one)
    const hairs = q => { const r = []; for (let i = 0; i < q.n; i++) if (name(q, i) === 'beardhair') r.push(i); return r; }, mh = hairs(mo), bd = S.sculpt({ kind: 'head', a: { ...a, beard: .7 } }), bh2 = hairs(bd);
    const at = (q, i) => [Math.abs(q.P[i * 3]), q.P[i * 3 + 1] - HC[1], q.P[i * 3 + 2] - HC[2]], mr = []; for (let k = 0; k < mh.length; k += 12) mr.push(at(mo, mh[k]));
    const lowM = Math.min(...mh.map(i => at(mo, i)[1] - HH.lipLine(at(mo, i)[0], face))), mw = Math.max(...mr.map(r => r[0]));
    assert.ok(mr.length > 400 && mr.every(r => r[1] < -.044 && r[1] > HH.lipLine(r[0], face)) && lowM > .0008 && mw < HH.mouthHalf(face) * 1.2 && (far2 => mh.every(i => !far2.has(i)))(new Set(mo.I[1])) && !hairs(p).length && !hairs(mc).length,
      `a moustache of ${mr.length} single hairs over the upper lip (out to ${(mw * 1000).toFixed(1)} mm from the middle), hanging to ${(lowM * 1000).toFixed(1)} mm above where the lips meet; none on a bare face or a clean one`);
    const br = []; for (let k = 0; k < bh2.length; k += 12) br.push(at(bd, bh2[k]));
    const mid = br.filter(r => r[0] > .03 && r[0] < .05 && r[1] < -.07 && r[1] > -.09).length, edge = br.filter(r => r[0] > .03 && r[0] < .05 && r[1] > -.04 && r[1] < -.02).length, lowB = Math.min(...br.map(r => r[1]));
    assert.ok(br.length > 1500 && lowB > -.17 && lowB < -.12 && mid > edge * 2 && br.every(r => r[0] < .08), `a beard of ${br.length} single hairs, down to ${(-lowB * 100).toFixed(1)} cm below the head's middle, ${mid} on a patch of the jaw to ${edge} on as much of its edge up the cheek`); }
  console.log('gs.models: the real look (a face from a seed, older and greyer with age; the head of a heritage, from the seed and the skin, a woman as wide in the face as a real one, no lump under the chin; folds deeper with age, both sides alike unless uneven, none round the eyes; a broader jaw; fine lines with age, oil, freckles; a flat iris set back, a shaded white, lashes, brows of single hairs and the inner corner close up) ok');
}

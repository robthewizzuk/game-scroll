// Kit test part "cloth": node scripts/kit-test.mjs cloth   (every part: npm run kit-test)
import assert from 'node:assert/strict';

// ---- cloth in the wind (src/kit/cloth.js: gs.outdoors.Cloth), the smaller version that runs here (the graphics chip's: scripts/cloth.cjs --webgpu)
{
  const THREE = await import('three'), { Cloth, Wind } = await import('../../src/kit/outdoors.js'), { CLOTH } = await import('../../src/kit/cloth.js');
  const run = (c, secs, w = null) => { for (let i = 0; i < Math.round(secs * 60); i++) { w?.update(1 / 60); c.update(1 / 60); } };
  const finite = c => c.P.every(Number.isFinite) && c.V.every(Number.isFinite);
  // the worst a link along the weave (the ones that never give) is stretched past its length, and the worst a point is further from its hold than it was made
  const stretch = c => { let s = 1; for (let k = 0; k < c.L.length; k += 4) { if (!c.L[k + 2] || c.L[k + 3]) continue; const a = c.L[k] * 3, b = c.L[k + 1] * 3; s = Math.max(s, Math.hypot(c.P[a] - c.P[b], c.P[a + 1] - c.P[b + 1], c.P[a + 2] - c.P[b + 2]) / c.L[k + 2]); } return s; };
  const held = c => { let s = 0; for (let k = 0; k < c.N; k++) { const t = c.TT[k]; if (t < 0) continue; s = Math.max(s, Math.hypot(c.P[k * 3] - c.P[t * 3], c.P[k * 3 + 1] - c.P[t * 3 + 1], c.P[k * 3 + 2] - c.P[t * 3 + 2]) - c.TR[k]); } return s; };
  // a flag: in still air it falls in and hangs by the pole (cloth shears and folds easily); in a breeze it flies out downwind, its ripples running along it
  {
    const still = new Cloth(null, { wind: { x: 0, z: 0 } }), f = still.flag({ at: [0, 6, 0], size: [1.8, 1.2] });
    assert.ok(still.fine === 7 && still.mode === 'cpu' && f.cols === 14 && f.rows === 9, 'seven points a metre here');
    run(still, 3); const c0 = f.at(f.cols - 1, 0);
    assert.ok(finite(still) && c0[0] < 1 && c0[1] < 5, 'in still air the flag hangs: its free top corner ' + c0.map(x => x.toFixed(2)));
    for (let j = 0; j < f.rows; j++) { const p = f.at(0, j); assert.ok(p[0] === 0 && p[2] === 0 && Math.abs(p[1] - (6 - 1.2 * j / (f.rows - 1))) < 1e-5, 'its edge on the pole stays put'); }
    const windy = new Cloth(null, { wind: { x: 0, z: 5 } }), g = windy.flag({ at: [0, 6, 0], size: [1.8, 1.2] });
    let z = 0, y = 0, n = 0, moved = 0, last = null; run(windy, 2);
    for (let i = 0; i < 120; i++) { windy.update(1 / 60); const p = g.at(g.cols - 1, g.rows >> 1); z += p[2]; y += p[1]; n++; if (last) moved += Math.hypot(p[0] - last[0], p[1] - last[1], p[2] - last[2]); last = p; }
    assert.ok(finite(windy) && z / n > 1.1 && y / n > 4.6, 'in a breeze of 5 m/s it flies out downwind: its fly end ' + (z / n).toFixed(2) + ' m out, at ' + (y / n).toFixed(2));
    assert.ok(moved > 1, 'and never quite still: its fly end went ' + moved.toFixed(2) + ' m in two seconds');
    assert.ok(stretch(windy) < 1.15 && held(windy) < 1e-4, 'and keeps its size: stretched ' + stretch(windy).toFixed(3));
  }
  // a gale doesn't blow it apart; a gust from a gs.outdoors Wind reaches each piece where it is; open: .3 feels a third of it
  {
    const wind = new Wind({ x: 18, z: 6, gust: .6 }), c = new Cloth(null, { wind }), f = c.flag({ at: [0, 6, 0], size: [2.4, 1.6] }), b = c.banner({ from: [3, 4, 0], to: [6, 4, 0], drop: 2.5, open: .3 });
    run(c, 6, wind); assert.ok(finite(c) && stretch(c) < 1.3 && held(c) < 1e-4, 'a gale of 18 m/s: everything stays a number, nothing stretches far (' + stretch(c).toFixed(3) + ')');
    assert.ok(Math.abs(b.wind[0] - .3 * f.wind[0] / f.open) < 6 && b.open === .3 && f.open === 1 && b.wind[3] > 0, 'a piece in the lee feels its share of the wind');
  }
  // a banner hangs from its rail; an awning holds at the wall and its front bar, sags between and its valance hangs; a washing line gives under its load
  {
    const c = new Cloth(null, { wind: { x: 0, z: 0 }, ground: 0 }), b = c.banner({ from: [0, 3, 0], to: [2, 3, 0], drop: 2 });
    const a = c.awning({ at: [5, 2.5, 0], width: 2, depth: 1.2, fall: .4 }), line = c.line({ from: [10, 2, 0], to: [14, 2, 0], sag: .1, items: 3 });
    run(c, 3);
    for (let i = 0; i < b.cols; i++) { const p = b.at(i, 0), q = b.at(i, b.rows - 1); assert.ok(p[1] === 3 && Math.abs(q[1] - 1) < .06 && Math.abs(q[2]) < .05, 'a banner hangs straight down from its rail'); }
    const wall = a.at(a.cols >> 1, 0), mid = a.at(a.cols >> 1, 3), bar = a.at(a.cols >> 1, Math.round((a.rows - 1) * .7)), foot = a.at(a.cols >> 1, a.rows - 1);
    assert.ok(wall[2] === 0 && Math.abs(mid[1] - (2.5 - .4 * mid[2] / 1.2)) < .1 && foot[1] < bar[1] + .01 && foot[1] > 1.6, 'an awning: wall row held, the cover between, the valance hanging at the front');
    const rope = line[0], low = Math.min(...Array.from({ length: rope.cols }, (_, i) => rope.at(i, 0)[1]));
    assert.ok(low < 1.9 && low > 1.6 && line.length === 4 && line.slice(1).every(s => s.at(0, 0)[1] > s.at(0, s.rows - 1)[1] + .4), 'the line sags under its washing (' + low.toFixed(2) + ') and each thing hangs from it');
    assert.ok(finite(c) && held(c) < 1e-4 && c.pieces.length === 6 && c.N === b.cols * b.rows + a.cols * a.rows + line.reduce((n, p) => n + p.cols * p.rows, 0), 'six pieces in one set of points');
  }
  // a sheet dropped over a ball drapes on it and stays (it grips), and lies on the ground rather than going through it
  {
    const c = new Cloth(null, { wind: { x: 2, z: 0 }, ground: 0 }), n = 12, s = c.sheet({ cols: n, rows: n, place: (i, j) => [-.8 + 1.6 * i / (n - 1), 1.3, -.8 + 1.6 * j / (n - 1)], open: .3, weight: .5 }), ball = c.ball({ x: 0, y: .5, z: 0, r: .5 });
    run(c, 4); const mid = s.at(n >> 1, n >> 1); let low = Infinity; for (let k = 0; k < c.N; k++) low = Math.min(low, c.P[k * 3 + 1]);
    assert.ok(finite(c) && Math.abs(mid[0]) < .15 && Math.abs(mid[2]) < .15 && mid[1] > .98 && mid[1] < 1.1, 'the sheet stays on the ball: its middle at ' + mid.map(x => x.toFixed(2)));
    assert.ok(low >= .01 - 1e-6, 'nothing below the ground');
    for (let k = 0; k < c.N; k++) assert.ok(Math.hypot(c.P[k * 3], c.P[k * 3 + 1] - .5, c.P[k * 3 + 2]) > .5, 'no point inside the ball');
    ball.set(3, .5, 0); run(c, .2); assert.ok(c.solids.length === 1); ball.remove?.(); c.solids = c.solids.filter(q => q !== ball);
    const leg = c.capsule({ a: [0, 0, 0], b: [0, 1, 0], r: .2 }); run(c, .5); assert.ok(c.solids.length === 1 && finite(c), 'a capsule too (a leg, a post)'); c.clear(); c.update(1 / 60); assert.ok(c.N === 0 && c.pieces.length === 0, 'clear() takes every piece away');
  }
  // pins can ride a moving thing, or be moved by hand; a piece taken away goes from the set
  {
    const c = new Cloth(null, { wind: { x: 4, z: 0 } }), mast = new THREE.Object3D(), f = c.flag({ at: [0, 4, 0], size: [1, .6] }).ride(mast), b = c.banner({ from: [5, 3, 0], to: [6, 3, 0], drop: 1 });
    run(c, .5); mast.position.set(3, 0, -2); mast.rotation.y = .5; mast.updateMatrixWorld(true); run(c, 1);
    const top = f.at(0, 0), want = new THREE.Vector3(0, 4, 0).applyMatrix4(mast.matrixWorld);
    assert.ok(Math.hypot(top[0] - want.x, top[1] - want.y, top[2] - want.z) < 1e-4 && finite(c), 'a flag on a moving mast goes with it');
    b.move(0, .5, 0); run(c, .2); assert.ok(Math.abs(b.at(0, 0)[1] - 3.5) < 1e-5, 'move() moves its pins');
    const keep = f.at(f.cols - 1, f.rows - 1), more = c.flag({ at: [9, 3, 0] }); c.build(); assert.ok(f.at(f.cols - 1, f.rows - 1).every((x, i) => x === keep[i]) && more.at(0, 0)[0] === 9, 'a piece added later leaves the others where they were'); more.remove();
    c.update(1 / 60); const N0 = c.N, v0 = c.version; b.remove(); c.update(1 / 60); assert.ok(c.N === N0 - b.cols * b.rows && c.pieces.length === 1 && c.version === v0 + 1, 'remove() takes it out of the set');
    const scene = new THREE.Scene(), v = { scene }, d = new Cloth(v); d.flag(); d.update(1 / 60);
    assert.ok(scene.children.includes(d.mesh) && v.sims.includes(d) && d.mesh.userData.noLod && d.mesh.geometry.attributes.position.count === d.N, 'on a view: its mesh in the scene, stepped with the view (the graphics chip takes over there)');
    d.dispose(); assert.ok(!scene.children.includes(d.mesh) && !v.sims.includes(d), 'dispose() takes it out');
  }
  // worn: a skirt and a cape on people who walk, then run, round a ring. The body's rods follow its bones; the skirt is cut to fit round them and
  // goes all round, its front stays in front (the legs carry it, they don't drag it round); it keeps its size, near enough at a sprint (a hem
  // round both knees), with more small steps while the legs swing fast; nothing ends a frame inside a leg; a cape hangs behind at a walk and flies
  // at a run; a person put somewhere else at once takes their clothes with them whole
  {
    const { skeleton } = await import('../../src/kit/models/human.js'), STR = { idle: 0, walk: 1.3, jog: 3.3, run: 5.6 }, dt = 1 / 60;
    const a = skeleton({}), b = skeleton({}); a.position.set(.9, 0, 0); b.position.set(-.9, 0, 0); for (const p of [a, b]) p.updateMatrixWorld(true);
    const c = new Cloth(null, { wind: { x: 1, z: 0 }, ground: 0 }), sk = c.skirt({ on: a, length: .55 }), cp = c.cape({ on: b });
    assert.ok(sk.loop && sk.cols >= 24 && sk.carry > 0 && cp.carry > 0 && c.bodies.length === 2 && c.solids.length === 2 * CLOTH.BODY.length, 'worn pieces bring their wearers\' bodies: ' + c.solids.length + ' rods');
    { let along = 0; for (let k = 0; k < c.L.length; k += 4) if (c.L[k] >= sk.base && c.L[k] < sk.base + sk.cols * sk.rows && c.L[k + 3] === 0 && c.L[k + 2] > 0) along++; assert.equal(along, sk.cols * sk.rows + sk.cols * (sk.rows - 1), 'a skirt is a loop: its last column joined to its first all the way down'); }
    const inRod = (k, s) => { const P = c.P, q = [P[k * 3], P[k * 3 + 1], P[k * 3 + 2]], ab = [s.b[0] - s.a[0], s.b[1] - s.a[1], s.b[2] - s.a[2]], ap = [q[0] - s.a[0], q[1] - s.a[1], q[2] - s.a[2]], bb = ab[0] ** 2 + ab[1] ** 2 + ab[2] ** 2, t = bb > 1e-12 ? Math.max(0, Math.min(1, (ap[0] * ab[0] + ap[1] * ab[1] + ap[2] * ab[2]) / bb)) : 0; return s.r0 + (s.rb0 - s.r0) * t - Math.hypot(ap[0] - ab[0] * t, ap[1] - ab[1] * t, ap[2] - ab[2] * t); };
    const worn = k => c.pieces.find(p => k >= p.base && k < p.base + p.cols * p.rows), deepest = () => { let d = 0; for (const s of c.solids) for (let k = 0; k < c.N; k++) if (c.W[k] && !(s.arm && s.arm <= worn(k).skips)) d = Math.max(d, inRod(k, s)); return d; };
    assert.ok(deepest() === 0 && c.bodies[0].solids.some(s => s.arm) && sk.skips === 2 && cp.skips === 0 && new Cloth(null).cape({ on: b, arms: 'upper' }).skips === 1, 'cut to fit: no point starts inside its wearer (a skirt goes by their arms: a hand at the side would only push it into the hips)');
    const T = new THREE.Matrix4(), V3 = THREE.Vector3, local = (p, x) => new V3(...x).applyMatrix4(T.copy(p.matrixWorld).invert());
    let ang = 0, front = 0, nf = 0, inside = 0, walkFoot = 0, runFoot = 0, nw = 0, nr = 0; const walkS = [], runS = [], capeS = [], capeR = [], walkN = [], runN = [], q = (x, f) => x.slice().sort((a, b) => a - b)[Math.floor(f * (x.length - 1))];
    const stretchOf = pc => { let w = 1; for (let k = 0; k < c.L.length; k += 4) { if (!c.L[k + 2] || c.L[k + 3] || c.L[k] < pc.base || c.L[k] >= pc.base + pc.cols * pc.rows) continue; const a3 = c.L[k] * 3, b3 = c.L[k + 1] * 3; w = Math.max(w, Math.hypot(c.P[a3] - c.P[b3], c.P[a3 + 1] - c.P[b3 + 1], c.P[a3 + 2] - c.P[b3 + 2]) / c.L[k + 2]); } return w; };
    for (let i = 0; i < 360; i++) {
      const sp = i < 180 ? 1.4 : 4.5, w = sp / 4; ang += w * dt;
      [a, b].forEach((p, k) => { const rr = 4 + (k ? -.9 : .9); p.position.set(Math.sin(ang) * rr, 0, Math.cos(ang) * rr - 4); p.rotation.y = ang + Math.PI / 2; p.rig.blend(STR, sp); p.updateMatrixWorld(true); p.rig.update(dt, { speed: sp, turn: w }); p.updateMatrixWorld(true); });
      c.update(dt);
      if (i > 60 && i < 180) { front += local(a, sk.at(0, sk.rows - 1)).z; nf++; walkFoot += local(b, cp.at(cp.cols >> 1, cp.rows - 1)).y; nw++; }
      if (i > 270) { runFoot += local(b, cp.at(cp.cols >> 1, cp.rows - 1)).y; nr++; }
      if (i > 60 && i < 180) { walkS.push(stretchOf(sk)); capeS.push(stretchOf(cp)); walkN.push(c.lastSteps); } if (i > 200) { runS.push(stretchOf(sk)); capeR.push(stretchOf(cp)); runN.push(c.lastSteps); }
      inside = Math.max(inside, deepest());
    }
    const mean = x => x.reduce((a, b) => a + b) / x.length;
    assert.ok(finite(c) && held(c) < .005 && q(walkS, .9) < 1.15 && q(runS, .5) < 1.15 && q(runS, .9) < 1.35, 'walking and running in them: everything stays a number, near its hold (a leg may push it a little past: ' + (held(c) * 1000).toFixed(1) + ' mm) and the skirt keeps its size (its worst link: ' + q(walkS, .9).toFixed(3) + ' at a walk nine frames in ten, ' + q(runS, .5).toFixed(3) + ' and ' + q(runS, .9).toFixed(3) + ' at a run)');
    // (a cape's edge may catch over an elbow for a moment as the arm swings back, the cloth spanning it, then slide off)
    assert.ok(q(capeS, .5) < 1.1 && q(capeS, .9) < 1.6 && q(capeR, .9) < 1.15, 'and the cape (' + q(capeS, .5).toFixed(3) + ' at a walk, ' + q(capeS, .9).toFixed(3) + ' caught on an elbow, ' + q(capeR, .9).toFixed(3) + ' at a run)');
    assert.ok(mean(walkN) < 7 && mean(runN) > mean(walkN) + 2 && Math.max(...runN) <= 3 * CLOTH.STEPS, 'more small steps while the legs swing fast: ' + mean(walkN).toFixed(1) + ' a frame at a walk, ' + mean(runN).toFixed(1) + ' at a run');
    assert.ok(front / nf > .12, 'the skirt\'s front stays in front of the legs: its hem ' + (front / nf).toFixed(2) + ' m ahead of the hips on average');
    assert.ok(inside < .012, 'no point of it ends a frame inside a leg, the body or an arm it goes round (deepest ' + inside.toFixed(3) + ' m)');
    assert.ok(walkFoot / nw < .75 && runFoot / nr > walkFoot / nw + .2, 'the cape hangs at a walk (its foot ' + (walkFoot / nw).toFixed(2) + ' m up) and flies out at a run (' + (runFoot / nr).toFixed(2) + ')');
    a.position.x += 10; a.rotation.y += 2; a.updateMatrixWorld(true); c.update(dt);
    const hip = a.bones.hips.getWorldPosition(new V3()); let far = 0; for (let k = sk.base; k < sk.base + sk.cols * sk.rows; k++) far = Math.max(far, Math.hypot(c.P[k * 3] - hip.x, c.P[k * 3 + 2] - hip.z));
    assert.ok(far < .6 && finite(c), 'put 10 m away and turned at once, the skirt is still round them (' + far.toFixed(2) + ' m out at most)');
    const n0 = c.solids.length; c.bodies[1].remove(); assert.ok(c.solids.length === n0 - CLOTH.BODY.length && c.bodies.length === 1, 'a body can be taken away');
  }
  // what it costs: about a thousand points (a flag, two banners, an awning, a washing line) a frame here
  {
    const wind = new Wind({ x: 5, z: 2, gust: .4 }), c = new Cloth(null, { wind, ground: 0 });
    c.flag({ at: [0, 6, 0], size: [1.8, 1.2] }); c.banner({ from: [3, 4, 0], to: [5, 4, 0], drop: 2.2 }); c.banner({ from: [6, 4, 0], to: [8, 4, 0], drop: 2.2 });
    c.awning({ at: [10, 2.6, 0], width: 3, depth: 1.3 }); c.line({ from: [-5, 2, 3], to: [-1, 2, 3.6], items: 4 });
    run(c, 1, wind); const t0 = performance.now(); run(c, 4, wind); const ms = (performance.now() - t0) / 240;
    assert.ok(finite(c) && ms < 3, 'cloth.update() ' + ms.toFixed(3) + ' ms a frame for ' + c.N + ' points');
    console.log(`cloth in the wind: a flag hangs in still air and flies in a breeze, a gale doesn't tear it, banners, awnings and washing lines hang right, a sheet stays on a ball, pins ride things, pieces come and go, curtains hang in pleats and a tablecloth over a table ok (${ms.toFixed(3)} ms a frame for ${c.N} points; ${CLOTH.STEPS} small steps)`);
  }
  // curtains: hooked in pleats along the rail, hanging to the drop without stretching, the pleats still there at the hem; a tablecloth
  // let fall over a table lies on its top and hangs over its edges, folding at the corners; settle() lets it hang before the first frame
  {
    const c = new Cloth(null, { wind: { x: 0, z: 0 } }), cur = c.curtain({ from: [0, 2.4, 0], to: [1.2, 2.4, 0], drop: 2.2, gather: 2, folds: 8 });
    assert.ok(cur.cols >= 33 && cur.pinList.length === cur.cols, 'a curtain: hooked all along its top (' + cur.cols + ' points across)');
    const top = Array.from({ length: cur.cols }, (_, i) => cur.at(i, 0)), depth = Math.max(...top.map(p => p[2])) - Math.min(...top.map(p => p[2]));
    assert.ok(Math.abs(top[0][0]) < 1e-6 && Math.abs(top[cur.cols - 1][0] - 1.2) < 1e-6 && depth > .08 && depth < .2, 'its top runs along the rail in pleats ' + depth.toFixed(3) + ' m deep');
    c.settle(2);
    const hem = Array.from({ length: cur.cols }, (_, i) => cur.at(i, cur.rows - 1)), hd = Math.max(...hem.map(p => p[2])) - Math.min(...hem.map(p => p[2]));
    assert.ok(finite(c) && stretch(c) < 1.1 && held(c) < 1e-4 && hem.every(p => p[1] > .1 && p[1] < .35), 'settled, it hangs to its drop: the hem at ' + hem[cur.cols >> 1][1].toFixed(2));
    assert.ok(hd > .04, 'and the pleats run down to the hem (' + hd.toFixed(3) + ' m deep there)');
    assert.ok(c.V.every(v => v === 0) && Math.abs(cur.at(0, 0)[1] - 2.4) < 1e-6, 'settle leaves it at rest, hooked where it was');
    const t = new Cloth(null, { wind: { x: 0, z: 0 } }), d = t.drape({ at: [0, .75, 0], size: [1.2, .8], overhang: .3 });
    const mid = d.at(d.cols >> 1, d.rows >> 1), corner = d.at(0, 0), edge = d.at(d.cols >> 1, 0);
    assert.ok(finite(t) && d.top && Math.abs(mid[1] - .75) < .03, 'a tablecloth lies on the top: its middle at ' + mid[1].toFixed(3));
    assert.ok(edge[1] < .6 && Math.abs(edge[2]) < .45 && corner[1] < .65, 'and hangs over the edges: the middle of one edge at ' + edge.map(x => x.toFixed(2)) + ', a corner at ' + corner.map(x => x.toFixed(2)));
    assert.ok(stretch(t) < 1.15, 'without stretching (' + stretch(t).toFixed(3) + ')');
    assert.ok(d.cols >= 36 && t.mesh.geometry.attributes.uv?.count === t.N, 'in points a few centimetres apart (' + d.cols + ' across), with where each is on the cloth for a woven look');
    // once fallen it rests: frames cost nothing and move nothing, until something moves it (indoors, open 0, no wind reaches it)
    const was = t.P.slice(), rt = performance.now(); run(t, 1); const restMs = (performance.now() - rt) / 60;
    assert.ok(t.rested && t.P.every((v, i) => v === was[i]), 'at rest it stays as it is');
    const y0 = d.at(d.cols >> 1, d.rows >> 1)[1]; d.top.set([d.top.a[0], d.top.a[1] + .01, d.top.a[2]]); const mt = performance.now(); run(t, .2); const moveMs = (performance.now() - mt) / 12;
    assert.ok(restMs < moveMs / 20, 'a frame at rest costs next to nothing: ' + restMs.toFixed(4) + ' ms, moving ' + moveMs.toFixed(3) + ' ms');
    assert.ok(!t.rested && finite(t) && d.at(d.cols >> 1, d.rows >> 1)[1] > y0 + .008, 'and moves again when the table under it does (' + y0.toFixed(3) + ' to ' + d.at(d.cols >> 1, d.rows >> 1)[1].toFixed(3) + ')');
  }
}

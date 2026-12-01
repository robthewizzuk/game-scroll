// Kit test part "trace": node scripts/kit-test.mjs trace   (every part: npm run kit-test)
import assert from 'node:assert/strict';

// ray traced reflections (trace-build.js, trace-scene.js, hd3d-gpu-trace.js): the copy of a level that rays are
// sent through on the graphics chip. Its lists are walked here the way the shader walks them (three-mesh-bvh's
// packed nodes: a tree over the blocks, then a block's own tree in its own space), and every ray has to find
// what three's own ray caster finds in the real scene.
{
  const THREE = await import('three');
  const { buildBlock, traceReady, packLook, VERT, NODE_BYTES, BLOCK_DEPTH } = await import('../../src/kit/trace-build.js');
  const { traceable, colourOf, glowOf, metalOf } = await import('../../src/kit/trace-scene.js');
  const { Tracer } = await import('../../src/kit/hd3d-gpu-trace.js');
  await traceReady;
  assert.equal(NODE_BYTES, 64, 'a packed node is 64 bytes');
  // a corner's look: colour in 5-6-5 (kept as square roots), a place in the glow table, polished metal or not
  { const un = v => { const w = Math.floor(v / 65536), c = v - w * 65536; return { rgb: [(c & 31) / 31, ((c >> 5) & 63) / 63, ((c >> 11) & 31) / 31].map(x => x * x), glow: w & 127, metal: w >= 128 }; };
    const a = un(packLook(.5, .25, .04, 93, true)), b = un(packLook(2, -1, 0));
    assert.ok(Math.abs(a.rgb[0] - .5) < .03 && Math.abs(a.rgb[1] - .25) < .012 && Math.abs(a.rgb[2] - .04) < .012 && a.glow === 93 && a.metal, 'a look packs a colour, a glow and metal: ' + JSON.stringify(a));
    assert.ok(b.rgb[0] === 1 && b.rgb[1] === 0 && b.glow === 0 && !b.metal && Number.isInteger(packLook(.3, .6, .9, 127, true)) && packLook(1, 1, 1, 127, true) < 2 ** 24, 'out of range colours are held in, and the number is one a float keeps exactly'); }
  const shape = g => ({ pos: g.attributes.position.array, nrm: g.attributes.normal?.array || null, col: null, idx: g.index ? g.index.array : null });
  const item = (shape, m = null, o = {}) => ({ shape, m, rgb: [1, 1, 1], glow: 0, metal: false, tint: false, ...o });
  assert.deepEqual(buildBlock({ shapes: [], items: [] }), { tris: 0, was: 0, left: [] }, 'nothing in, an empty block out');
  // a block under its budget is the meshes themselves, each where it stands
  { const ball = new THREE.SphereGeometry(1, 24, 16), M = new THREE.Matrix4().compose(new THREE.Vector3(5, 2, -3), new THREE.Quaternion().setFromEuler(new THREE.Euler(.4, 1.1, -.3)), new THREE.Vector3(2, .5, 1));
    const b = buildBlock({ shapes: [shape(ball)], items: [item(0), item(0, Float32Array.from(M.elements))], budget: 1e5 }), full = ball.index.count / 3;
    assert.ok(b.tris === full * 2 && b.was === full * 2 && b.index.length === b.tris * 3 && b.attrs.length === b.verts * VERT && b.nodes.length % 16 === 0 && b.depth <= BLOCK_DEPTH && !b.left.length, 'two balls whole: ' + b.tris + ' triangles, ' + b.nodes.length / 16 + ' nodes, ' + b.depth + ' deep');
    assert.ok(Math.abs(b.box[0] + 1) < 1e-4 && b.box[3] > 6 && b.box[3] < 7.1 && b.box[4] > 2.4 && b.box[4] < 3.2, 'its box holds both: ' + Array.from(b.box).map(v => v.toFixed(2)));
    // a squashed, turned ball's corners still face away from its middle (normals go by the inverse transpose)
    let bad = 0, n = 0; const inv = M.clone().invert(), p = new THREE.Vector3();
    for (let v = 0; v < b.verts; v++) { const w = v * VERT; if (b.attrs[w] > 2.5) { n++; p.set(b.attrs[w], b.attrs[w + 1], b.attrs[w + 2]).applyMatrix4(inv); const nx = b.attrs[w + 4], ny = b.attrs[w + 5], nz = b.attrs[w + 6], q = new THREE.Vector3(p.x, p.y, p.z).transformDirection(new THREE.Matrix4().copy(inv).transpose());
      if (Math.abs(Math.hypot(nx, ny, nz) - 1) > 1e-4 || nx * q.x + ny * q.y + nz * q.z < .98) bad++; } }
    assert.ok(n > 100 && bad === 0, 'a squashed ball\'s normals stand off its faces (' + bad + ' of ' + n + ' wrong)'); }
  // over its budget: the big pieces are simplified to fit; with a great many small ones, the smallest are left out
  { const ball = new THREE.SphereGeometry(1, 140, 70), full = ball.index.count / 3;
    const b = buildBlock({ shapes: [shape(ball)], items: [item(0)], budget: 5000 });
    assert.ok(b.was === full && b.tris <= 5000 * 1.25 && b.tris > 2500 && b.depth <= BLOCK_DEPTH, 'a ball of ' + full + ' triangles simplified to ' + b.tris);
    const small = new THREE.BoxGeometry(1, 1, 1), items = [], S = k => Float32Array.from(new THREE.Matrix4().makeScale(k, k, k).setPosition(k * 3, 0, 0).elements);
    for (let i = 0; i < 100; i++) items.push(item(0, S(1 + i)));
    const c = buildBlock({ shapes: [shape(small)], items, budget: 600 });
    assert.ok(c.tris <= 600 * 1.25 && c.left.length === 100 - c.tris / 12 && c.left.every(k => k < 100 - c.tris / 12), 'a hundred boxes into room for fifty: the ' + c.left.length + ' smallest are left out'); }
  // what goes in, and how a material is kept
  { const g = new THREE.BoxGeometry(1, 1, 1), std = o => new THREE.MeshStandardMaterial(o), mesh = (m, f) => { const o = new THREE.Mesh(g, m); f?.(o); return o; };
    assert.ok(traceable(mesh(std({}))) && traceable(mesh(new THREE.MeshBasicMaterial())), 'a solid mesh goes in');
    assert.ok(!traceable(mesh(std({ transparent: true }))) && !traceable(mesh(std({ alphaTest: .5 }))) && !traceable(mesh(std({ side: THREE.BackSide }))) && !traceable(mesh(std({}), o => { o.userData.noTrace = true; })) && !traceable(mesh(std({}), o => { o.userData.decal = true; }))
      && !traceable(new THREE.InstancedMesh(g, std({}), 3)) && !traceable(new THREE.SkinnedMesh(g, std({}))) && !traceable(mesh(std({}), o => o.layers.set(5))) && !traceable(new THREE.Points(g)), 'see-through things, copies, skinned things, marked things and other layers do not');
    const red = std({ color: 0xff0000 }), gold = std({ color: 0xffcc00, metalness: 1 }), halfMetal = std({ color: 0xffffff, metalness: .4 }), lit = std({ emissive: 0x00ff00, emissiveIntensity: 3 }), flat = new THREE.MeshBasicMaterial({ color: 0x0000ff });
    assert.deepEqual([colourOf(red), metalOf(red), glowOf(red)], [[1, 0, 0], false, null], 'a painted thing keeps its colour');
    assert.ok(metalOf(gold) && colourOf(gold)[0] === 1 && colourOf(gold)[2] === 0 && !metalOf(halfMetal) && Math.abs(colourOf(halfMetal)[0] - .6) < 1e-6, 'polished metal keeps its colour for its reflections; part metal is that much darker');
    assert.deepEqual([glowOf(lit), colourOf(flat), glowOf(flat)], [[0, 3, 0], [0, 0, 0], [0, 0, 1]], 'a glow is its colour times its strength; an unlit material is all glow');
    const tex = new THREE.DataTexture(new Uint8Array([255, 0, 0, 255, 0, 0, 0, 255]), 2, 1); tex.needsUpdate = true;
    assert.deepEqual(colourOf(std({ map: tex })), [.5, 0, 0], 'a texture counts by its average colour'); }

  // the whole level, as the tracer keeps it on the chip's lists
  const { rng } = await import('../../src/kit/math.js');
  const scene = new THREE.Scene(), R = rng(11), std = (c, o = {}) => new THREE.MeshStandardMaterial({ color: c, side: THREE.DoubleSide, ...o });
  const put = (g, m, p, r = [0, 0, 0], sc = [1, 1, 1], ud = null) => { const o = new THREE.Mesh(g, m); o.position.set(...p); o.rotation.set(...r); o.scale.set(...sc); if (ud) Object.assign(o.userData, ud); scene.add(o); return o; };
  const boxG = new THREE.BoxGeometry(1, 1, 1), ballG = new THREE.SphereGeometry(1, 32, 16), quadG = new THREE.PlaneGeometry(2, 2), blue = std(0x2040ff);
  const floor = put(new THREE.PlaneGeometry(40, 40).rotateX(-Math.PI / 2), std(0x808080), [0, 0, 0]);
  const crate = put(boxG, std(0xff0000), [-3, 1, 2], [.2, .7, 0], [2, 2, 1]), ball = put(ballG, std(0x00ff00), [2, 1.5, -1], [0, 0, 0], [1.5, 1.5, 1.5]);
  const lift = put(boxG, std(0xffff00), [4, 3, 3], [.5, .2, .9], [1, 3, .5], { moves: true });
  const m1 = put(ballG, blue, [-5, 4, -4], [0, 0, 0], [.7, .7, .7], { moves: true }), m2 = put(ballG, blue, [0, 5, 4], [1, 0, 0], [.5, 1.2, .5], { moves: true });
  const card = put(quadG, std(0xff00ff), [-1, 3.2, -5], [-1.2, .4, 0], [1, 1, 1], { moves: true });   // (two triangles: its block's tree is one leaf)
  const copies = new THREE.InstancedMesh(boxG, std(0xffffff), 4); scene.add(copies);
  const glass = put(boxG, std(0xffffff, { transparent: true, opacity: .4 }), [6, 1, -6]), unseen = put(boxG, std(0xffffff), [0, 1, 8]); unseen.visible = false;
  const lamp = new THREE.PointLight(0xffffff, 3); scene.add(lamp);
  scene.updateMatrixWorld();
  const tr = new Tracer(null, scene, { budget: 1e5 }), lights = [];
  const frame = () => tr.frame(performance.now() + 1e6, list => { lights.length = 0; lights.push(...list); return null; });
  const settle = async () => { for (let i = 0; i < 400; i++) { frame(); if (tr.info.builds && !tr.info.busy) break; await new Promise(r => setTimeout(r, 5)); } frame(); };
  assert.ok(frame() && tr.ready && tr.info.lists === 1, 'the lists are made on the first frame, before the blocks are built');
  await settle();
  const held = [floor, crate, ball, lift, m1, m2, card], full = held.reduce((n, o) => n + o.geometry.index.count / 3, 0) - ballG.index.count / 3;   // (the two blue balls share one block)
  assert.deepEqual([tr.info.things, tr.info.movers, tr.info.other, tr.info.left, tr.info.tris, tr.info.was], [7, 4, 2, 0, full, full], 'seven things, four of them moving, the copies and the glass left to the screen');
  assert.ok(held.every(o => o.userData.gsTraced === true) && !copies.userData.gsTraced && !glass.userData.gsTraced && !unseen.userData.gsTraced && lights.length === 1 && lights[0] === lamp, 'each mesh says whether the level holds it; the scene\'s lights are handed on');
  assert.ok(tr.shapes.size === 3 && tr.inst.length === 4, 'a block for each moving shape: two balls share one');
  // the shader's walk, here: the tree over the blocks, then into a block's own space and its own tree
  const walk = (ro, rd) => {
    const N = tr.A.nodes.array, F = tr.F.nodes, I = tr.A.index.array, A = tr.F.attrs, TU = tr.A.tf.array, TF = tr.F.tf;
    let best = Infinity, at = -1;
    const box = (w, o, d) => { let t0 = 0, t1 = best; for (let a = 0; a < 3; a++) { const lo = (F[w + a] - o[a]) / d[a], hi = (F[w + 3 + a] - o[a]) / d[a]; t0 = Math.max(t0, Math.min(lo, hi)); t1 = Math.min(t1, Math.max(lo, hi)); } return t0 <= t1; };
    const tri = (i, o, d, slot) => {
      const a = I[i * 3] * VERT, b = I[i * 3 + 1] * VERT, c = I[i * 3 + 2] * VERT, e1 = [A[b] - A[a], A[b + 1] - A[a + 1], A[b + 2] - A[a + 2]], e2 = [A[c] - A[a], A[c + 1] - A[a + 1], A[c + 2] - A[a + 2]];
      const px = d[1] * e2[2] - d[2] * e2[1], py = d[2] * e2[0] - d[0] * e2[2], pz = d[0] * e2[1] - d[1] * e2[0], det = e1[0] * px + e1[1] * py + e1[2] * pz; if (Math.abs(det) < 1e-12) return;
      const tx = o[0] - A[a], ty = o[1] - A[a + 1], tz = o[2] - A[a + 2], u = (tx * px + ty * py + tz * pz) / det; if (u < 0 || u > 1) return;
      const qx = ty * e1[2] - tz * e1[1], qy = tz * e1[0] - tx * e1[2], qz = tx * e1[1] - ty * e1[0], v = (d[0] * qx + d[1] * qy + d[2] * qz) / det; if (v < 0 || u + v > 1) return;
      const t = (e2[0] * qx + e2[1] * qy + e2[2] * qz) / det; if (t > 1e-6 && t < best) { best = t; at = slot; }
    };
    const block = (root, o, d, slot) => { const st = [root]; while (st.length) { const n = st.pop(), w = n * 16, x = N[w + 13]; if (x >>> 16 === 0xFFFF) { for (let i = N[w + 12]; i < N[w + 12] + (x & 0xFFFF); i++) tri(i, o, d, slot); continue; } if (box(w, o, d)) st.push(n + 1); if (box(w + 6, o, d)) st.push(n + N[w + 12]); } };
    const st = [0];
    while (st.length) {
      const n = st.pop(), w = n * 16, x = N[w + 13];
      if (x >>> 24 === 0xFF) { const slot = x & 0xFFFFFF, t = slot * 36; if (!TU[t + 32]) continue; const m = TF.subarray(t + 16, t + 32);
        block(N[w + 12], [m[0] * ro[0] + m[4] * ro[1] + m[8] * ro[2] + m[12], m[1] * ro[0] + m[5] * ro[1] + m[9] * ro[2] + m[13], m[2] * ro[0] + m[6] * ro[1] + m[10] * ro[2] + m[14]], [m[0] * rd[0] + m[4] * rd[1] + m[8] * rd[2], m[1] * rd[0] + m[5] * rd[1] + m[9] * rd[2], m[2] * rd[0] + m[6] * rd[1] + m[10] * rd[2]], slot); continue; }
      if (box(w, ro, rd)) st.push(n + 1); if (box(w + 6, ro, rd)) st.push(n + N[w + 12]);
    }
    return { dist: best, slot: at };
  };
  const caster = new THREE.Raycaster(), o3 = new THREE.Vector3(), d3 = new THREE.Vector3();
  const rays = (list, n = 400) => {
    let worst = 0, hits = 0, moved = 0, wrong = 0;
    for (let i = 0; i < n; i++) {
      o3.set(R() * 30 - 15, 1 + R() * 14, R() * 30 - 15); d3.set(R() * 14 - 7, R() * 5, R() * 14 - 7).sub(o3).normalize();
      caster.set(o3, d3); const real = caster.intersectObjects(list, false)[0], got = walk([o3.x, o3.y, o3.z], [d3.x, d3.y, d3.z]);
      if (!real !== !(got.dist < Infinity)) { wrong++; continue; }
      if (real) { hits++; if (got.slot > 0) moved++; worst = Math.max(worst, Math.abs(real.distance - got.dist)); }
    }
    return { worst, hits, moved, wrong };
  };
  let seen = rays(held);
  assert.ok(seen.wrong === 0 && seen.worst < 2e-3 && seen.hits > 300 && seen.moved > 20, 'every ray finds what the real scene\'s ray caster finds: ' + JSON.stringify(seen));
  // things moved, turned and hidden: the same frame, with no new blocks
  { const builds = tr.info.builds, lists = tr.info.lists;
    lift.position.set(-2, 4, -2); lift.rotation.set(1.3, .1, .4); m1.scale.setScalar(2.2); card.position.y = 1.4; m2.visible = false; scene.updateMatrixWorld(); frame();
    seen = rays(held.filter(o => o !== m2));
    assert.ok(seen.wrong === 0 && seen.worst < 2e-3 && seen.moved > 20 && tr.info.builds === builds && tr.info.lists === lists, 'moved, turned, grown and hidden things are where they now are, with nothing built again: ' + JSON.stringify(seen));
    m2.visible = true; scene.updateMatrixWorld(); frame(); seen = rays(held);
    assert.ok(seen.wrong === 0 && seen.worst < 2e-3, 'and back when shown again'); }
  // a still thing that starts to move becomes a moving one; a thing added is in once the blocks are made again
  { const builds = tr.info.builds; crate.position.x = -6; const post = put(boxG, std(0x00ffff), [7, 2, 0], [0, .5, 0], [.5, 4, .5]); scene.updateMatrixWorld();
    for (let i = 0; i < 400 && !(tr.info.builds > builds && !tr.info.busy && tr.info.things === 8); i++) { frame(); await new Promise(r => setTimeout(r, 5)); }
    frame(); held.push(post); seen = rays(held);
    assert.ok(tr.info.builds > builds && tr.info.movers === 5 && post.userData.gsTraced === true && seen.wrong === 0 && seen.worst < 2e-3, 'a crate pushed along joins the moving things and a new post is traced: ' + JSON.stringify({ ...tr.info, ...seen }));
    // a still thing taken out is gone once the blocks are made again, and one hidden and shown again comes back as a moving thing (so next time it goes at once)
    const b2 = tr.info.builds; ball.visible = false; scene.updateMatrixWorld();
    for (let i = 0; i < 400 && !(tr.info.builds > b2 && !tr.info.busy && tr.info.things === 7); i++) { frame(); await new Promise(r => setTimeout(r, 5)); }
    frame(); seen = rays(held.filter(o => o !== ball));
    assert.ok(seen.wrong === 0 && ball.userData.gsTraced === false, 'a still thing hidden is out of the level once it is made again');
    const b3 = tr.info.builds; ball.visible = true; scene.updateMatrixWorld();
    for (let i = 0; i < 400 && !(tr.info.builds > b3 && !tr.info.busy && tr.info.things === 8); i++) { frame(); await new Promise(r => setTimeout(r, 5)); }
    frame(); seen = rays(held);
    assert.ok(seen.wrong === 0 && tr.info.movers === 6 && ball.userData.gsTraced === true, 'shown again, it is back as a moving thing: ' + JSON.stringify({ ...tr.info, ...seen }));
    const b4 = tr.info.builds; ball.visible = false; scene.updateMatrixWorld(); frame(); seen = rays(held.filter(o => o !== ball));
    assert.ok(seen.wrong === 0 && tr.info.builds === b4, 'and hidden a second time it is gone the same frame'); ball.visible = true; }
  // a level that outgrows its room on the chip is given bigger lists (the chain's shaders are then made again: info.lists)
  { const lists = tr.info.lists, builds = tr.info.builds; for (let i = 0; i < 6; i++) held.push(put(new THREE.SphereGeometry(1, 96, 64), std(0x996633), [i * 3 - 8, 9, -8])); scene.updateMatrixWorld();
    for (let i = 0; i < 600 && !(tr.info.builds > builds && !tr.info.busy && tr.info.things === 14); i++) { frame(); await new Promise(r => setTimeout(r, 5)); }
    frame(); seen = rays(held);
    assert.ok(tr.info.lists > lists && seen.wrong === 0 && seen.worst < 2e-3 && tr.info.tris > 70000 && tr.info.mb > 1, 'six big balls more: bigger lists, and every ray still right: ' + JSON.stringify({ ...tr.info, ...seen })); }
  tr.dispose(); assert.ok(held.every(o => o.userData.gsTraced === false) && !tr.ready, 'dispose lets go of the lists, and no mesh says it is traced');
  assert.equal(tr.frame(0, () => null), false, 'a tracer that failed or was let go draws nothing more');
  // the still things in parts (squares of the ground): a thing added, taken away or set moving makes only its part again,
  // the rest stay where they are on the chip's lists and are not sent again; and every ray still finds what it should
  { const { partOf } = await import('../../src/kit/trace-scene.js');
    const sc = new THREE.Scene(), boxes = [], add = (x, z, s = 2) => { const o = new THREE.Mesh(boxG, std(0xffffff)); o.position.set(x, s / 2, z); o.scale.setScalar(s); sc.add(o); boxes.push(o); return o; };
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(600, 600).rotateX(-Math.PI / 2), std(0x808080)); sc.add(ground);
    for (let i = 0; i < 6; i++) for (let j = 0; j < 6; j++) add(i * 90 - 225 + R() * 20, j * 90 - 225 + R() * 20, 2 + R() * 6);
    const ball2 = new THREE.Mesh(ballG, std(0x00ff00)); ball2.userData.moves = true; sc.add(ball2); sc.updateMatrixWorld();
    assert.equal(partOf(boxG, boxes[0].matrixWorld.elements, 64).split(':')[0], '0', 'a small thing is in the finest squares');
    assert.equal(partOf(ground.geometry, ground.matrixWorld.elements, 64).split(':')[0], '4', 'a floor 600 m wide in squares of 1,024 m');
    const t2 = new Tracer(null, sc, { budget: 1e5 }), fr = () => t2.frame(performance.now() + 1e6, () => null);
    const until = async ok => { for (let i = 0; i < 600 && !ok(); i++) { fr(); await new Promise(r => setTimeout(r, 2)); } fr(); };
    // the walk again, through this tracer's lists
    const walk2 = (ro, rd) => {
      const N = t2.A.nodes.array, F = t2.F.nodes, I = t2.A.index.array, A = t2.F.attrs, TU = t2.A.tf.array, TF = t2.F.tf; let best = Infinity;
      const box = (w, o, d) => { let t0 = 0, t1 = best; for (let a = 0; a < 3; a++) { const lo = (F[w + a] - o[a]) / d[a], hi = (F[w + 3 + a] - o[a]) / d[a]; t0 = Math.max(t0, Math.min(lo, hi)); t1 = Math.min(t1, Math.max(lo, hi)); } return t0 <= t1; };
      const tri = (i, o, d) => { const a = I[i * 3] * VERT, b = I[i * 3 + 1] * VERT, c = I[i * 3 + 2] * VERT; const ab = new THREE.Vector3(A[a], A[a + 1], A[a + 2]), bb = new THREE.Vector3(A[b], A[b + 1], A[b + 2]), cb = new THREE.Vector3(A[c], A[c + 1], A[c + 2]); const hit = new THREE.Ray(new THREE.Vector3(...o), new THREE.Vector3(...d)).intersectTriangle(ab, bb, cb, false, new THREE.Vector3()); if (hit) { const t = hit.sub(new THREE.Vector3(...o)).length(); if (t > 1e-6 && t < best) best = t; } };
      const block = (root, o, d) => { const st = [root]; while (st.length) { const n = st.pop(), w = n * 16, x = N[w + 13]; if (x >>> 16 === 0xFFFF) { for (let i = N[w + 12]; i < N[w + 12] + (x & 0xFFFF); i++) tri(i, o, d); continue; } if (box(w, o, d)) st.push(n + 1); if (box(w + 6, o, d)) st.push(n + N[w + 12]); } };
      const st = [0];
      while (st.length) { const n = st.pop(), w = n * 16, x = N[w + 13];
        if (x >>> 24 === 0xFF) { const t = (x & 0xFFFFFF) * 36; if (!TU[t + 32]) continue; const m = TF.subarray(t + 16, t + 32); block(N[w + 12], [m[0] * ro[0] + m[4] * ro[1] + m[8] * ro[2] + m[12], m[1] * ro[0] + m[5] * ro[1] + m[9] * ro[2] + m[13], m[2] * ro[0] + m[6] * ro[1] + m[10] * ro[2] + m[14]], [m[0] * rd[0] + m[4] * rd[1] + m[8] * rd[2], m[1] * rd[0] + m[5] * rd[1] + m[9] * rd[2], m[2] * rd[0] + m[6] * rd[1] + m[10] * rd[2]]); continue; }
        if (box(w, ro, rd)) st.push(n + 1); if (box(w + 6, ro, rd)) st.push(n + N[w + 12]); }
      return best;
    };
    const check = (list, n = 300) => { let wrong = 0, worst = 0, hits = 0; for (let i = 0; i < n; i++) { const b = list[i % list.length].position; o3.set(b.x + R() * 30 - 15, 3 + R() * 12, b.z + R() * 30 - 15); d3.set(b.x + R() * 2 - 1, R() * 2, b.z + R() * 2 - 1).sub(o3).normalize(); caster.set(o3, d3); const real = caster.intersectObjects([ground, ...list, ball2], false)[0], got = walk2([o3.x, o3.y, o3.z], [d3.x, d3.y, d3.z]); if (!real !== !(got < Infinity)) { wrong++; continue; } if (real) { hits++; worst = Math.max(worst, Math.abs(real.distance - got)); } } return { wrong, worst, hits }; };
    await until(() => t2.info.builds && !t2.info.busy);
    let seen = check(boxes);
    assert.ok(t2.info.parts >= 20 && t2.info.parts <= 64 && seen.wrong === 0 && seen.worst < 2e-3 && seen.hits > 250, 'thirty-six boxes over 450 m and a floor, in parts, every ray right: ' + JSON.stringify({ parts: t2.info.parts, ...seen }));
    // a box added in one corner: that part alone is made again, in its own room (the others don't move), and only it is sent
    const at = new Map([...t2.regions].map(([k, g]) => [k, g.node])), b0 = t2.info.builds; for (const k in t2.A) t2.A[k].clearUpdateRanges();
    const extra = add(boxes[0].position.x + 3, boxes[0].position.z + 3, 1); sc.updateMatrixWorld();
    await until(() => t2.info.builds > b0 && !t2.info.busy && extra.userData.gsTraced);
    const sentNodes = t2.A.nodes.updateRanges.reduce((n, r) => n + r.count, 0), stay = [...t2.regions].filter(([k, g]) => at.get(k) === g.node).length;
    seen = check(boxes);
    assert.ok(t2.info.made === 1 && stay >= t2.regions.size - 1 && sentNodes > 0 && sentNodes * 4 < t2.A.nodes.array.length && t2.info.kb * 1024 < t2.info.mb * 1048576 / 4 && seen.wrong === 0 && seen.worst < 2e-3,
      'a thing added makes its part alone again, the others stay where they are, and only that much is sent: ' + JSON.stringify({ made: t2.info.made, stay, of: t2.regions.size, sentNodes, kb: t2.info.kb, mb: t2.info.mb, ...seen }));
    // only the moving thing moved: the root and the moving things' side of the top tree are sent, not the parts' side
    for (const k in t2.A) t2.A[k].clearUpdateRanges(); t2.fullAt = -9;
    ball2.position.set(40, 3, 40); sc.updateMatrixWorld(); fr();
    const rs = t2.A.nodes.updateRanges;
    assert.ok(rs.length === 2 && rs[0].start === 0 && rs[0].count === 16 && rs[1].start === t2.partsEnd * 16 && rs[1].count === 16, 'a moving thing moved sends the top tree\'s root and its own side: ' + JSON.stringify(rs));
    seen = check([ball2, ...boxes]); assert.ok(seen.wrong === 0 && seen.worst < 2e-3, 'and the moved ball is found where it now is: ' + JSON.stringify(seen));
    // all of one part taken away: its block is off the lists at once
    const p0 = t2.info.parts, b1 = t2.info.builds; boxes[35].removeFromParent(); sc.updateMatrixWorld();
    await until(() => t2.info.builds > b1 && !t2.info.busy);
    seen = check(boxes.slice(0, 35));
    assert.ok(t2.info.parts === p0 - 1 && seen.wrong === 0, 'a part emptied is taken off: ' + JSON.stringify({ parts: t2.info.parts, was: p0, ...seen }));
    // more parts than the top tree takes: the squares grow until there are few enough
    t2.level.maxParts = 6; const b2 = t2.info.builds; boxes[0].visible = false; sc.updateMatrixWorld(); boxes[0].visible = true; sc.updateMatrixWorld();
    await until(() => t2.info.builds > b2 && !t2.info.busy && !t2.level.dirtyStill);
    seen = check(boxes.slice(0, 35));
    assert.ok(t2.info.parts <= 6 && t2.level.cell >= 256 && seen.wrong === 0 && seen.worst < 2e-3, 'six parts at most: bigger squares, every ray right: ' + JSON.stringify({ parts: t2.info.parts, cell: t2.level.cell, ...seen }));
    // lists packed again (a part made again that has outgrown its room, with no room at the end)
    const packs = t2.info.packs, b3 = t2.info.builds; t2.top[0] = t2.cap.nodes; for (let i = 0; i < 40; i++) add(boxes[5].position.x + (i % 8) * 3 - 12, boxes[5].position.z + (i >> 3) * 3 + 4, 1); sc.updateMatrixWorld();
    await until(() => t2.info.builds > b3 && !t2.info.busy && !t2.level.dirtyStill);
    seen = check(boxes.filter(o => o.parent));
    assert.ok(t2.info.packs > packs && seen.wrong === 0 && seen.worst < 2e-3, 'lists packed again, every ray right: ' + JSON.stringify({ packs: t2.info.packs, ...seen }));
    t2.dispose(); }
  // the light cache for the whole world (hd3d-gpu-cache.js): its patches' sizes, its table, when the lights count as changed
  { const { LightCache, patchSize, cacheFits } = await import('../../src/kit/hd3d-gpu-cache.js');
    assert.deepEqual([1, 16, 31, 32, 64, 256, 1000].map(d => patchSize(d)), [.25, .25, .25, .5, 1, 4, 8], 'a patch is a quarter metre near, then a sixty-fourth of its distance, in doublings');
    assert.equal(patchSize(16, true), 1, 'off to the side of the view, four times as wide');
    const fake = { backend: { device: { limits: { maxStorageBuffersPerShaderStage: 8, maxStorageBuffersInFragmentStage: 8 } } } };
    assert.ok(cacheFits(fake) && !cacheFits({ backend: { device: { limits: { maxStorageBuffersPerShaderStage: 8, maxStorageBuffersInFragmentStage: 4 } } } }) && !cacheFits({}), 'it needs six lists where pixels are drawn');
    const c = new LightCache(null, { cells: 100000, rays: 1000 });
    assert.ok(c.N === 131072 && c.ent.array.length === c.N * 4 && c.acc.array.length === c.N * 4 && c.RW * c.RH >= c.K && c.info.mb === 4, 'its table rounds to a power of two, four words a place: ' + JSON.stringify(c.info));
    const L = { sunCol: { value: new THREE.Color(1, 1, 1) }, sky: { value: new THREE.Color(.3, .3, .4) }, ground: { value: new THREE.Color(.1, .1, .1) }, envI: { value: 1 }, sunDir: { value: new THREE.Vector3(0, 1, 0) } };
    assert.ok(!c.changed(L) && !c.changed(L), 'the same lights twice: no change');
    L.sunCol.value.multiplyScalar(1.03); assert.ok(!c.changed(L), 'a sun 3% brighter: no change');
    L.sunCol.value.setRGB(0, 0, 0); assert.ok(c.changed(L) && !c.changed(L), 'the sun gone in: a change, once');
    L.sunDir.value.set(.1, 1, 0).normalize(); assert.ok(c.changed(L), 'the sun turned six degrees: a change');
    c.dispose(); }
  console.log('gs.hd ray traced reflections: blocks, looks, what goes in, the level\'s lists walked as the shader walks them, and its parts; the light cache\'s patches and table ok');
}

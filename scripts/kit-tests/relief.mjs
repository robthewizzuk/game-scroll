// Kit test part "relief": node scripts/kit-test.mjs relief   (every part: npm run kit-test)
import assert from 'node:assert/strict';

// real surface detail (relief.js, relief-build.js): a material's height picture made into geometry, with
// cluster tables whose coarsest level is the flat mesh itself
{
  const { BoxGeometry, PlaneGeometry, Mesh, MeshStandardMaterial, DataTexture, RedFormat, RepeatWrapping } = await import('three');
  const { buildRelief, reliefClusters, reliefReady } = await import('../../src/kit/relief-build.js');
  const { buildFrom, buildReady } = await import('../../src/kit/detail-build.js');
  const { Clusters } = await import('../../src/kit/detail.js');
  const { relief, reliefOf } = await import('../../src/kit/relief.js');
  await Promise.all([reliefReady, buildReady]);
  // bricks: 4 across and 8 up a tile, the mortar between them low
  const size = 256, data = new Uint8Array(size * size);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) { const j = Math.floor(y / 32), fx = ((x / 64 - (j % 2) * .5) % 1 + 1) % 1, fy = y / 32 - j; data[y * size + x] = Math.min(fx, 1 - fx) * 64 > 2.5 && Math.min(fy, 1 - fy) * 32 > 2.5 ? 255 : 0; }
  const height = { data, size };
  const arrays = g => ({ positions: g.attributes.position.array, normals: g.attributes.normal.array, uvs: g.attributes.uv.array, index: Uint32Array.from(g.index.array), extra: [] });
  // edges that don't pair up, by place: none in a closed mesh
  const open = r => {
    const ids = new Map(), pid = [], e = new Map(); let n = 0;
    for (let i = 0; i < r.points; i++) { const k = Math.round(r.positions[i * 3] * 1e5) + ',' + Math.round(r.positions[i * 3 + 1] * 1e5) + ',' + Math.round(r.positions[i * 3 + 2] * 1e5); if (!ids.has(k)) ids.set(k, ids.size); pid.push(ids.get(k)); }
    for (let t = 0; t < r.tris; t++) for (let k = 0; k < 3; k++) { const a = pid[r.index[t * 3 + k]], b = pid[r.index[t * 3 + (k + 1) % 3]]; if (a !== b) e.set(a < b ? a + '-' + b : b + '-' + a, (e.get(a < b ? a + '-' + b : b + '-' + a) || 0) + (a < b ? 1 : -1)); }
    for (const v of e.values()) n += Math.abs(v);
    return n;
  };
  // a wall: real triangles where the mortar is, every point in the layer pushed into the wall
  const wall = arrays(new PlaneGeometry(2, 1)), w = buildRelief({ ...wall, height }, { depth: .02 });
  let lo = 0, hi = 0, out = 0; for (let i = 0; i < w.points; i++) { const z = w.positions[i * 3 + 2]; lo = Math.min(lo, z); hi = Math.max(hi, z); if (Math.abs(w.positions[i * 3]) > 1.00001 || Math.abs(w.positions[i * 3 + 1]) > .50001) out++; }
  assert.ok(w.tris > 500 && w.tris < w.split && w.full, 'a brick wall becomes real triangles, thinned where it is flat: ' + w.tris + ' of the ' + w.split + ' it was split into');
  assert.ok(lo < -.018 && lo > -.0201 && hi < 1e-6 && out === 0, 'pushed in by its depth, never out: ' + lo.toFixed(4) + ' to ' + hi.toFixed(4));
  const small = buildRelief({ ...wall, height }, { depth: .02, maxTris: 1000 });
  assert.ok(small.tris <= 1000 && small.tris > 300, 'no more triangles than it is allowed: ' + small.tris);
  // a closed box stays closed, inside the box it was; so do two boxes side by side, where one's corners lie part-way along the other's edges
  const box = arrays(new BoxGeometry(2, 1, 1)), b = buildRelief({ ...box, height }, { depth: .02 });
  let far = 0; for (let i = 0; i < b.points; i++) far = Math.max(far, Math.abs(b.positions[i * 3]) - 1, Math.abs(b.positions[i * 3 + 1]) - .5, Math.abs(b.positions[i * 3 + 2]) - .5);
  assert.ok(open(b) === 0 && far < 1e-5, 'a closed box is still closed, and no bigger');
  const g2 = new BoxGeometry(1, .6, 1).translate(1.5, -.2, 0), a2 = arrays(g2), nb = box.positions.length / 3;
  const two = { positions: Float32Array.of(...box.positions, ...a2.positions), normals: Float32Array.of(...box.normals, ...a2.normals), uvs: Float32Array.of(...box.uvs, ...a2.uvs), index: Uint32Array.of(...box.index, ...Array.from(a2.index, i => i + nb)), extra: [] };
  assert.equal(open(buildRelief({ ...two, height }, { depth: .02 })), 0, 'two boxes side by side stay closed');
  // its clusters: the flat mesh is the coarsest level, wrong by the depth and no more; picks are whole
  const cl = new Clusters(reliefClusters(w, wall, buildFrom, { maxTris: 512, group: 8 }));
  assert.ok(cl.coarseTris === 2 && cl.fullTris === w.tris && Math.abs(cl.gError[cl.groups - 1] - .02) < 1e-6, 'the flat wall is its coarsest level: ' + cl.fullTris + ' triangles down to ' + cl.coarseTris);
  assert.ok(Math.max(...cl.gError) <= .02 + 1e-6, 'simplifying a flat wall\'s relief is never counted as more than its depth');
  const P = cl.relief.positions, rim = i => Math.abs(Math.abs(P[i * 3]) - 1) < 1e-5 || Math.abs(Math.abs(P[i * 3 + 1]) - .5) < 1e-5, N1 = cl.relief.points;
  const cut = (z, k = 1000) => {
    const m = cl.pick(0, 0, z, k, .05, false, null), edges = new Map(); let tris = 0, bad = 0;
    for (let i = 0; i < m; i++) { const c = cl.out[i]; for (let t = cl.start[c]; t < cl.start[c] + cl.count[c]; t += 3) { tris++; for (let e = 0; e < 3; e++) { const p = cl.index[t + e], q = cl.index[t + (e + 1) % 3], key = p < q ? p * N1 + q : q * N1 + p; edges.set(key, (edges.get(key) || 0) + 1); } } }
    for (const [key, uses] of edges) if (uses > 2 || (uses === 1 && !(rim(Math.floor(key / N1)) && rim(key % N1)))) bad++;
    return { tris, bad };
  };
  const near = cut(.5), mid = cut(6), away = cut(60);
  assert.ok(near.bad + mid.bad + away.bad === 0 && near.tris > mid.tris && mid.tris > 2 && away.tris === 2, 'from further away fewer triangles, then the flat wall, with no cracks: ' + [near.tris, mid.tris, away.tris].join(', '));
  // gs.models.relief: built in the background for a mesh, which keeps its own geometry
  const tex = new DataTexture(data, size, size, RedFormat); tex.wrapS = tex.wrapT = RepeatWrapping; tex.needsUpdate = true;
  const geo = new PlaneGeometry(2, 1), mesh = new Mesh(geo, new MeshStandardMaterial()), plain = new Mesh(new PlaneGeometry(2, 1), new MeshStandardMaterial());
  assert.ok(relief(mesh, { height: tex, depth: .02 }) === mesh && mesh.userData.relief === 'building', 'relief(mesh) starts its build and hands the mesh back');
  relief(plain); assert.equal(plain.userData.relief, undefined, 'a material with no height picture is left alone');
  assert.ok(await relief.ready(mesh) === 1 && mesh.userData.relief === 'ready', 'relief.ready() waits for it');
  const R = reliefOf(mesh);
  assert.ok(mesh.geometry === geo && R.geometry !== geo && R.info.tris > 500 && R.clusters.coarseTris === 2 && R.geometry.attributes.uv.count === R.geometry.attributes.position.count, 'the mesh keeps its two triangles; its relief has ' + R.info.tris);
  const twin = new Mesh(geo.clone(), mesh.material); relief(twin, { height: tex, depth: .02 }); await relief.ready(twin);
  assert.ok(reliefOf(twin).clusters === R.clusters, 'a copy of the mesh shares the one build');
  relief(mesh, false); assert.ok(mesh.userData.relief === undefined && !reliefOf(mesh), 'relief(mesh, false) takes it off');
  console.log('gs.models relief ok');
}

// rock (looks.rock, laid on by position with no UVs): its joints and grit read where the look lays them, three ways
{
  globalThis.HTMLCanvasElement ??= class {}; globalThis.Image ??= class {};
  const { IcosahedronGeometry, Mesh, MeshStandardMaterial } = await import('three');
  const { buildRelief, triReader, heightReader, reliefReady } = await import('../../src/kit/relief-build.js');
  const { relief, reliefOf } = await import('../../src/kit/relief.js'), { looks, groundDetail } = await import('../../src/kit/outdoors.js');
  await reliefReady;
  // the reader: a face looking along y reads (x, z), and the matrix moves the point into the world first
  const size = 4, data = new Uint8Array(16); data[1 * 4 + 2] = 255;   // (one raised pixel, at column 2, row 1)
  const R = triReader(heightReader({ data, size, flipY: false }), { scale: 1, m: [1, 0, 0, 0, 1, 0, 0, 0, 1, 10, 0, 20] });
  assert.ok(R(-10 + 2.5 / 4, 5, -20 + 1.5 / 4, 0, 1, 0) > .99 && R(-10 + 2.5 / 4, 5, -20 + 1.5 / 4, 1, 0, 0) < .01, 'read where the look reads it, the way the surface faces');
  // a boulder: the joints go in, the grit stays near where it was, and it is lit by its new shape
  const g = new IcosahedronGeometry(1, 8), tex = groundDetail(), m = new MeshStandardMaterial(); looks.rock(m, { detail: tex.detail, scale: .7 });
  const D = tex.detail.image.data, pic = new Uint8Array(256 * 256); for (let i = 0; i < pic.length; i++) pic[i] = Math.min(255, D[i * 4 + 1] * .25 + D[i * 4 + 2] * .6 + D[i * 4 + 3] * .15);
  const input = { positions: g.attributes.position.array, normals: g.attributes.normal.array, uvs: new Float32Array(g.attributes.position.count * 2), index: g.index ? Uint32Array.from(g.index.array) : null, extra: [] };
  const r = buildRelief({ ...input, height: { data: pic, size: 256, tri: { scale: .7 } } }, { depth: .05, mid: .8, shade: true, maxTris: 60000 });
  let lo = 9, hi = 0, turned = 0; for (let i = 0; i < r.points; i++) { const l = Math.hypot(r.positions[i * 3], r.positions[i * 3 + 1], r.positions[i * 3 + 2]); lo = Math.min(lo, l); hi = Math.max(hi, l); if ((r.positions[i * 3] * r.normals[i * 3] + r.positions[i * 3 + 1] * r.normals[i * 3 + 1] + r.positions[i * 3 + 2] * r.normals[i * 3 + 2]) / l < .985) turned++; }
  assert.ok(r.tris > 3000 && lo < .97 && lo > .955 && hi < 1.0125, `a boulder's joints go in and its grit stays put (${r.tris} triangles, ${lo.toFixed(3)} to ${hi.toFixed(3)} m)`);
  assert.ok(turned > r.points * .1, 'its normals turn with the new shape: ' + turned + ' of ' + r.points);
  // a rock in two pieces built apart (as land.rocks() makes it): the pieces still meet, at every point along the cut
  {
    const P = g.attributes.position.array, Nn = g.attributes.normal.array, halves = [[], []];
    for (let t = 0; t < P.length / 9; t++) halves[P[t * 9] + P[t * 9 + 3] + P[t * 9 + 6] < 0 ? 0 : 1].push(t);
    const built = halves.map(ts => {
      const pos = new Float32Array(ts.length * 9), nor = new Float32Array(ts.length * 9);
      ts.forEach((t, i) => { pos.set(P.subarray(t * 9, t * 9 + 9), i * 9); nor.set(Nn.subarray(t * 9, t * 9 + 9), i * 9); });
      return buildRelief({ positions: pos, normals: nor, uvs: new Float32Array(ts.length * 6), index: null, extra: [], height: { data: pic, size: 256, tri: { scale: .7 } } }, { depth: .05, mid: .8, shade: true, lockBorder: true, maxTris: 40000 });
    });
    const edges = new Map(), id = new Map(), at = (r, i) => { const k = [0, 1, 2].map(j => Math.round(r.positions[i * 3 + j] * 1e5)).join(); if (!id.has(k)) id.set(k, id.size); return id.get(k); };
    for (const r of built) for (let t = 0; t < r.tris; t++) for (let k = 0; k < 3; k++) { const a = at(r, r.index[t * 3 + k]), b = at(r, r.index[t * 3 + (k + 1) % 3]), e = a < b ? a + '-' + b : b + '-' + a; edges.set(e, (edges.get(e) || 0) + 1); }
    let lone = 0; for (const n of edges.values()) if (n === 1) lone++;
    assert.ok(built[0].tris > 1000 && built[1].tris > 1000 && lone === 0, 'two pieces of one rock, built apart, still meet: ' + lone + ' edges with nothing on the other side');
  }
  // relief() finds rock by its look, with no UVs and no height picture, and keeps its colours
  const geo = new IcosahedronGeometry(1, 3); geo.deleteAttribute('uv'); geo.setAttribute('color', geo.attributes.position.clone());
  const boulder = new Mesh(geo, m); boulder.position.set(4, 1, -3);
  relief(boulder); assert.equal(await relief.ready(boulder), 1, 'a looks.rock boulder gets real joints by itself');
  const B = reliefOf(boulder);
  assert.ok(B.info.tris > geo.attributes.position.count / 3 && !B.geometry.attributes.uv && B.geometry.attributes.color && Math.abs(B.info.depth - .05) < 1e-6, 'with no UVs of its own, and its colours: ' + B.info.tris + ' triangles');
  const moved = new Mesh(geo, m); moved.position.set(40, 1, -3); relief(moved); await relief.ready(moved);
  assert.ok(reliefOf(moved).clusters !== B.clusters, 'the same rock somewhere else is a build of its own (the joints are where it stands)');
  console.log('rock relief ok');
}

// what gets relief by itself (hasBumps): only bumps made to be deep, seen from the front. A game's own surface() with no
// depth shades with its height picture and stays flat (Door Committee's floor sank through the plane under it, 2026-11-23),
// and a material seen from its back gets none even when asked for (Gravity Grip's tunnel was pushed towards the eye)
{
  const { MeshStandardMaterial, DataTexture, PlaneGeometry, Mesh, BackSide, DoubleSide } = await import('three');
  const { hasBumps, noteHeight, relief, reliefOf } = await import('../../src/kit/relief.js');
  const pic = () => { const t = new DataTexture(new Uint8Array(16 * 16 * 4).fill(128), 16, 16); t.needsUpdate = true; return t; };
  const mat = (o = {}) => { const m = new MeshStandardMaterial(o), n = pic(), h = pic(); m.normalMap = n; noteHeight(n, h); return { m, h }; };
  const plain = mat().m, deep = mat(), recipe = mat().m, back = mat({ side: BackSide }), both = mat({ side: DoubleSide });
  deep.m.userData.pom = { height: deep.h, depth: .03 }; recipe.userData.recipe = { name: 'bricks' };
  back.m.userData.pom = { height: back.h, depth: .03 }; both.m.userData.pom = { height: both.h, depth: .03 };
  assert.equal(hasBumps(plain), false, "a game's own surface() with no depth stays flat");
  assert.equal(hasBumps(deep.m), true, 'pbr({ tex, depth }) gets relief by itself');
  assert.equal(hasBumps(recipe), true, 'a gs.models.material recipe gets relief by itself');
  assert.equal(hasBumps(back.m), false, 'not a material seen from its back');
  assert.equal(hasBumps(both.m), false, 'not by itself on one seen from both sides');
  const inside = new Mesh(new PlaneGeometry(1, 1), back.m); relief(inside);
  assert.equal(reliefOf(inside), undefined, 'a material seen from its back gets none even when asked for');
  console.log('relief by itself ok');
}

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

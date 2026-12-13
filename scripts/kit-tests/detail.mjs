// Kit test part "detail": node scripts/kit-test.mjs detail   (every part: npm run kit-test)
import assert from 'node:assert/strict';

// cluster detail (detail.js, detail-build.js): a Nanite-style level of detail. A mesh cut into clusters with
// coarser versions of each neighbourhood; any camera's pick of them is whole (no cracks between fine and coarse)
{
  const { PlaneGeometry, SphereGeometry, MeshStandardMaterial, PerspectiveCamera, Raycaster, Vector3 } = await import('three');
  const { DetailMesh, retireDetail, clustersFor, clustersNow, canCluster, keyOf, stats, frame, tick } = await import('../../src/kit/detail.js');
  const n = 160, size = 100, H = (x, z) => 6 * Math.sin(x * .05) * Math.cos(z * .07) + 1.5 * Math.sin(x * .31 + z * .17) + .1 * Math.sin(x * 1.7) * Math.sin(z * 2.3);
  const g = new PlaneGeometry(size, size, n, n).rotateX(-Math.PI / 2), P = g.attributes.position;
  for (let i = 0; i < P.count; i++) P.setY(i, H(P.getX(i), P.getZ(i)));
  g.computeVertexNormals();
  assert.ok(canCluster(g) && !canCluster(new PlaneGeometry(1, 1).deleteAttribute('position')), 'a plain triangle mesh can be clustered');
  const cl = await clustersFor(g), full = n * n * 2;
  assert.equal(cl.fullTris, full, 'the finest level is the mesh itself');
  assert.ok(cl.coarseTris < full * .02 && cl.levels >= 5, 'coarser and coarser levels: ' + cl.levels + ' of them, down to ' + cl.coarseTris + ' triangles');
  assert.ok(cl.index.length < full * 3 * 2.3, 'all the levels together are about twice the mesh: ' + (cl.index.length / 3 / full).toFixed(2) + ' x');
  assert.ok(clustersNow(g) === cl && await clustersFor(g) === cl, 'found again in memory, by the mesh\'s content');
  const g2 = g.clone(); assert.ok(keyOf(g2) === keyOf(g) && clustersNow(g2) === cl, 'a copy of the mesh has the same clusters');
  // every group is at least as wrong as the groups its members came from, and its sphere holds theirs: what makes any pick whole
  let wrong = 0;
  for (let gr = 0; gr < cl.groups; gr++) for (let c = cl.gFirst[gr]; c < cl.gFirst[gr] + cl.gCount[gr]; c++) {
    const r = cl.refined[c]; if (r < 0) continue;
    if (cl.gError[r] > cl.gError[gr] + 1e-9) wrong++;
    if (Math.hypot(cl.gSphere[gr * 4] - cl.gSphere[r * 4], cl.gSphere[gr * 4 + 1] - cl.gSphere[r * 4 + 1], cl.gSphere[gr * 4 + 2] - cl.gSphere[r * 4 + 2]) + cl.gSphere[r * 4 + 3] > cl.gSphere[gr * 4 + 3] * 1.0001 + 1e-5) wrong++;
  }
  assert.equal(wrong, 0, 'errors and spheres only grow up the levels');
  // picks from different places: every edge is shared by two triangles, except along the mesh's own rim
  const rim = i => { const x = i % (n + 1), y = Math.floor(i / (n + 1)); return x === 0 || y === 0 || x === n || y === n; }, K = 1000 / (2 * Math.tan(35 * Math.PI / 180));
  const cut = (cam, k) => {
    const m = cl.pick(cam[0], cam[1], cam[2], k, .05, false, null), edges = new Map(), N1 = P.count; let tris = 0;
    for (let i = 0; i < m; i++) { const c = cl.out[i]; for (let t = cl.start[c]; t < cl.start[c] + cl.count[c]; t += 3) { tris++; for (let e = 0; e < 3; e++) { const a = cl.index[t + e], b = cl.index[t + (e + 1) % 3], key = a < b ? a * N1 + b : b * N1 + a; edges.set(key, (edges.get(key) || 0) + 1); } } }
    let open = 0; for (const [key, uses] of edges) if (uses > 2 || (uses === 1 && !(rim(Math.floor(key / N1)) && rim(key % N1)))) open++;
    return { tris, open };
  };
  const near = cut([0, 10, 0], K), corner = cut([-45, 5, -45], K), mid = cut([0, 120, 0], K), far = cut([0, 1e6, 0], K), all = cut([0, 10, 0], 1e9);
  assert.equal(near.open + corner.open + mid.open + far.open + all.open, 0, 'no cracks in any pick');
  assert.equal(all.tris, full, 'asked for everything, every triangle is drawn');
  assert.ok(far.tris === cl.coarseTris && near.tris >= mid.tris && corner.tris < full * .9 && mid.tris < full * .6 && mid.tris > far.tris * 4, 'fewer triangles from further away: ' + [near.tris, corner.tris, mid.tris, far.tris].join(', ') + ' of ' + full);
  // the mesh that draws them: runs of the index list for a camera, again only when the camera moved
  const mesh = new DetailMesh(g, new MeshStandardMaterial(), cl), cam = new PerspectiveCamera(60, 1, .1, 2000);
  cam.position.set(0, 12, 40); cam.lookAt(0, 0, 0); cam.updateMatrixWorld(); mesh.updateMatrixWorld();
  tick(); frame(cam);
  mesh._updateDrawParameters(cam, mesh.geometry, mesh.material, 'multiDraw', 1000, false);
  let sum = 0; for (let i = 0; i < mesh._multiDrawCount; i++) sum += mesh._multiDrawCounts[i];
  assert.ok(mesh._multiDrawCount > 0 && sum / 3 === stats.tris && stats.tris < full && stats.full === full && stats.meshes === 1, 'draws ' + stats.tris + ' of ' + full + ' triangles in ' + mesh._multiDrawCount + ' runs');
  const picks = stats.picks; mesh._updateDrawParameters(cam, mesh.geometry, mesh.material, 'multiDraw', 1000, false);
  assert.equal(stats.picks, picks, 'a still camera is not picked for again');
  const before = stats.tris; cam.position.set(0, 400, 600); cam.lookAt(0, 0, 0); cam.updateMatrixWorld();
  tick(); frame(cam); mesh._updateDrawParameters(cam, mesh.geometry, mesh.material, 'multiDraw', 1000, false);
  assert.ok(stats.tris < before / 3, 'further away: ' + stats.tris + ' against ' + before);
  cam.position.set(0, 12, 40); cam.lookAt(0, 0, 500); cam.updateMatrixWorld();   // looking away from most of it
  tick(); frame(cam); mesh._updateDrawParameters(cam, mesh.geometry, mesh.material, 'multiDraw', 1000, false);
  assert.ok(stats.tris < before / 2, 'what is out of view is not drawn: ' + stats.tris + ' against ' + before);
  const hits = new Raycaster(new Vector3(3, 100, 4), new Vector3(0, -1, 0)).intersectObject(mesh);
  assert.ok(hits.length === 1 && hits[0].object === mesh && Math.abs(hits[0].point.y - H(3, 4)) < .1, 'a ray hits the full mesh');
  mesh.dispose(); assert.equal(cl.users, 0, 'dispose lets go of the clusters');
  // Chalk Ridge can retire a tree while a queued WebGPU build still needs its attributes.
  const queued = new DetailMesh(g, mesh.material, cl); cam.add(queued);
  let finish;
  const pending = new Promise(resolve => { finish = resolve; });
  retireDetail(queued, { gsBuilding: 1, gsCompiling: pending });
  assert.equal(queued.parent, null);
  assert.deepEqual(Object.keys(queued.geometry.attributes).sort(), ['normal', 'position', 'uv']);
  const replacement = new DetailMesh(g, mesh.material, { ...cl, users: 0 });
  finish(); await pending;
  assert.equal(cl.users, 0);
  assert.equal(queued.geometry.attributes.uv, undefined);
  assert.ok(g.attributes.uv && replacement.geometry.attributes.uv === g.attributes.uv, 'new build still owns its vertex layout');
  retireDetail(replacement, null);
  assert.equal(replacement.source, null, 'idle renderer frees the twin immediately');
  const failed = Promise.reject(new Error('compile failed'));
  let freed = 0;
  retireDetail({ removeFromParent() {}, geometry: { dispose() { freed++; } } }, { gsBuilding: 1, gsCompiling: failed });
  assert.equal(freed, 0);
  await failed.catch(() => {});
  assert.equal(freed, 1, 'a failed build still releases a retired cut twin');
  // a faceted ball (every triangle its own points) still clusters; its picks are whole too by position
  const ball = new SphereGeometry(3, 96, 64).toNonIndexed(); ball.computeVertexNormals();
  const cb = await clustersFor(ball);
  assert.ok(cb.fullTris === ball.attributes.position.count / 3 && cb.coarseTris <= cb.fullTris, 'a mesh with no index list: ' + cb.fullTris + ' triangles, down to ' + cb.coarseTris);
  console.log('gs.hd cluster detail ok');
}

// whole detail levels for things drawn as many copies (detail-build.js buildLevels, detail.js levelsFor): the
// mesh simplified a few times over on its own points, each level with its measured error
{
  const { TorusKnotGeometry, CylinderGeometry, IcosahedronGeometry, SphereGeometry, BoxGeometry } = await import('three');
  const { levelsFor, levelGeometry } = await import('../../src/kit/detail.js');
  const tris = g => (g.index ? g.index.count : g.attributes.position.count) / 3;
  const sound = (g, lv, what) => {
    const nv = g.attributes.position.count; let was = tris(g), err = 0;
    for (let i = 0; i < lv.levels; i++) {
      const t = lv.count[i] / 3;
      assert.ok(t >= 1 && t <= was * .85 && lv.error[i] > 0 && lv.error[i] >= err, `${what}: level ${i + 1} is simpler than the one before and no truer (${t} triangles, out by ${lv.error[i].toFixed(4)})`);
      for (let k = lv.start[i]; k < lv.start[i] + lv.count[i]; k++) if (lv.index[k] >= nv) assert.fail(what + ': a level uses a point the mesh does not have');
      was = t; err = lv.error[i];
    }
    return [...lv.count].map(c => c / 3).join(', ');
  };
  const knot = new TorusKnotGeometry(1, .35, 160, 24), lv = await levelsFor(knot), list = sound(knot, lv, 'knot');
  assert.ok(lv.levels === 5 && lv.count[4] / 3 < tris(knot) * .01 && lv.error[0] < .02 && lv.error[4] < 1.4, 'a knot of ' + tris(knot) + ' triangles: ' + list);
  assert.ok(await levelsFor(knot.clone()) === lv, 'found again in memory, by the mesh\'s content');
  const g1 = levelGeometry(knot, lv, 1);
  assert.ok(g1.attributes.position === knot.attributes.position && g1.attributes.uv === knot.attributes.uv && g1.index.count === lv.count[1] && g1.boundingSphere.radius === knot.boundingSphere.radius && g1.boundingSphere !== knot.boundingSphere,
    'a level is the mesh\'s own points with fewer triangles');
  // a post with caps (three parts, seams round the rims) and a faceted rock (every triangle its own points)
  const post = new CylinderGeometry(.1, .12, 1.4, 20, 6), lp = await levelsFor(post), posts = sound(post, lp, 'post');
  assert.ok(lp.levels >= 3 && lp.count[lp.levels - 1] / 3 <= 20, 'a post of ' + tris(post) + ' triangles: ' + posts);
  const rock = new IcosahedronGeometry(1, 12); rock.computeVertexNormals();
  const lr = await levelsFor(rock), rocks = sound(rock, lr, 'rock');
  assert.ok(!rock.index && lr.levels >= 4 && lr.count[lr.levels - 1] / 3 < tris(rock) * .02, 'a faceted rock of ' + tris(rock) + ' triangles: ' + rocks);
  // a ball's seam and poles hold more triangles than its far levels may have: keeping them would cave the
  // ball in to reach the count, so those levels cross the seam and stay round
  const ball = new SphereGeometry(1, 120, 90), lb = await levelsFor(ball), balls = sound(ball, lb, 'ball');
  assert.ok(lb.levels === 5 && lb.count[4] / 3 < 160 && lb.error[4] < .1, 'a ball of ' + tris(ball) + ' triangles stays a ball: ' + balls + ', the last out by ' + lb.error[4].toFixed(3));
  const box = await levelsFor(new BoxGeometry(1, 1, 1));
  assert.ok(box.levels <= 1, 'a box is as simple as it gets, or nearly');
  console.log('gs.hd detail levels for copies ok');
}

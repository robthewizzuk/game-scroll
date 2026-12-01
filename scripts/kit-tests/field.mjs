// Kit test part "field": node scripts/kit-test.mjs field   (every part: npm run kit-test)
import assert from 'node:assert/strict';

// the level's distance field (src/kit/field.js, written and read on WebGPU by field-gpu.js): its windows round the camera,
// the slabs a move leaves to work out, the boxes binned near each cell, and the distances and soft shadows the chip works out
{
  const { LEVELS, TRUNC, BIN, STEP, BOX, NY, FieldPlan, binBoxes, cellDistance, boxDistance, softShadow, GROUND_K } = await import('../../src/kit/field.js');
  assert.equal(NY, LEVELS.reduce((a, l) => a + l.ny, 0), 'the picture holds every level one above the other');
  assert.ok(LEVELS.every((l, i) => !i || l.cell === LEVELS[i - 1].cell * 4), 'each level four times coarser');

  // a box's distance: outside, on a face, inside
  const b = [0, 0, 0, 10, 20, 10];
  assert.equal(boxDistance(15, 5, 5, b), 5, 'beside a wall: the gap');
  assert.ok(Math.abs(boxDistance(13, 23, 5, b) - Math.hypot(3, 3)) < 1e-9, 'off an edge: the way to the edge');
  assert.equal(boxDistance(5, 10, 5, b), -5, 'inside: minus the way out');

  // the windows: the first place fills every level whole; a short walk moves nothing; a long one only the slab that came in
  const P = new FieldPlan();
  assert.ok(P.at(0, 1.7, 0), 'the first place puts the windows down');
  const all = LEVELS.reduce((a, l) => a + l.n * l.n * l.ny, 0);
  assert.equal(P.pending, all, 'and every cell of every level is due');
  assert.ok(!P.ready && P.readable(0) === null, 'nothing can be read before it is written');
  let jobs = 0, cells = 0;
  for (let k = 0; k < 100 && P.pending; k++) { const js = P.next(400000); assert.ok(js.length, 'a frame always gets something done'); for (const j of js) { cells += j.w * j.h * j.d; assert.ok(j.w * j.h * j.d <= 400000 || js.length === 1); } jobs += js.length; P.written(); }
  assert.equal(cells, all, 'the slabs given cover every cell once');
  assert.ok(P.ready, 'then every level can be read');
  const r0 = P.readable(0); assert.ok(r0[0] < 0 && r0[3] > 0 && r0[1] < 1.7 && r0[4] > 1.7 && r0[2] < 0 && r0[5] > 0, 'round the camera');
  assert.ok(!P.at(STEP * LEVELS[0].cell * .5, 1.7, 0), 'half a step aside: nothing moves (no slab redone at every step a player takes)');
  assert.ok(P.at(STEP * LEVELS[0].cell * 1.2, 1.7, 0), 'a step and more: the finest window moves');
  const L0 = P.levels[0], slab = L0.queue.reduce((a, s) => a + s[2] * s[3] * L0.ny, 0);
  assert.equal(slab, STEP * L0.n * L0.ny, 'only the slab that came in is due (a step of cells along x)');
  assert.ok(P.levels[1].queue.length === 0, 'the coarser windows stayed');
  const ok = P.readable(0); assert.ok(ok && ok[3] - ok[0] < L0.n * L0.cell, 'while it is worked out, the cells both windows share can still be read');
  while (P.pending) { P.next(400000); P.written(); }
  assert.ok(P.ready && P.readable(0)[3] > ok[3], 'then the whole moved window');
  assert.ok(P.at(STEP * LEVELS[0].cell * 1.2, 80, 0) && P.levels[0].queue[0][2] === L0.n, 'up a tower: the finest level is taken again whole (the picture does not wrap up and down)');
  // a move further than the window: all again; the shapes changed: all again
  const Q = new FieldPlan(); Q.at(0, 0, 0); while (Q.pending) { Q.next(1e7); Q.written(); }
  Q.at(5000, 0, 0); assert.equal(Q.levels[0].queue[0][2], Q.levels[0].n, 'a jump across the level: the whole finest window again');
  Q.redo(); assert.equal(Q.pending, all, 'new shapes: everything again');

  // the bins: each cell's nearest box among those binned near it is the nearest of them all (within TRUNC cells)
  const R = (() => { let s = 7; return () => (s = (s * 16807) % 2147483647) / 2147483647; })();
  const n = 400, boxes = new Float32Array(n * BOX);
  for (let j = 0; j < n; j++) { const x = (R() - .5) * 500, z = (R() - .5) * 500, w = 4 + R() * 30, d = 4 + R() * 30; boxes.set([x, 0, z, x + w, 5 + R() * 120, z + d, R(), R(), R()], j * BOX); }
  const F = new FieldPlan(); F.at(0, 1.7, 0);
  const ground = () => 0;
  for (const li of [0, 1]) {
    const L = F.levels[li], bins = binBoxes(boxes, n, L), c = L.cell;
    assert.equal(bins.offs[bins.nb * bins.nb], bins.used, 'the offsets end where the list does');
    let bad = 0, tried = 0;
    for (let t = 0; t < 3000; t++) {
      const ix = L.want[0] + Math.floor(R() * L.n), iy = L.want[1] + Math.floor(R() * L.ny), iz = L.want[2] + Math.floor(R() * L.n);
      const got = cellDistance(boxes, bins, L, ix, iy, iz, ground);
      const px = (ix + .5) * c, py = (iy + .5) * c, pz = (iz + .5) * c;
      let want = TRUNC * c; for (let j = 0; j < n; j++) want = Math.min(want, boxDistance(px, py, pz, boxes, j * BOX)); want = Math.min(want, py * GROUND_K);
      tried++; if (Math.abs(got - want) > 1e-4) bad++;
    }
    assert.equal(bad, 0, `level ${li}: ${bad} of ${tried} cells missed a box near them`);
    assert.ok(bins.most < n / 2, `level ${li}: a bin holds only the boxes near it (${bins.most} at most of ${n})`);
  }
  assert.ok(BIN > 0 && TRUNC > 0);

  // soft shadows through a field: open ground in the sun lit, behind a tower dark, beside its shadow's edge soft
  const tower = [20, 0, -5, 30, 60, 5], dist = (x, y, z) => [Math.min(boxDistance(x, y, z, tower), y * GROUND_K, 12), 12];
  const sun = [1 / Math.hypot(1, 1), 1 / Math.hypot(1, 1), 0];   // (up and towards +x, where the tower is)
  assert.ok(softShadow(dist, -40, .5, 60, sun) > .95, 'open ground: in the sun');
  assert.ok(softShadow(dist, 0, .5, 0, sun) < .05, 'the tower between it and the sun: in shadow');
  const edge = softShadow(dist, 0, .5, 7, sun);
  assert.ok(edge > .02 && edge < .98, `at its shadow's edge: part lit (${edge.toFixed(2)})`);
  const wide = softShadow(dist, 0, .5, 7, sun, { k: 4 }), sharp = softShadow(dist, 0, .5, 7, sun, { k: 40 });
  assert.ok(wide < sharp, 'a softer sun spreads the shadow further');
  console.log('distance field: windows round the camera move a slab at a time, every cell finds its nearest box in its bin, soft shadows lit, dark and soft at the edge ok');
}

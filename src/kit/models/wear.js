// gs.models.wear(mesh, options): age a thing in code, the way texture artists do with curvature and
// cavity maps: its sharp outer edges rubbed lighter, its creases and the parts near the ground
// grimy, moss or snow on what faces up. Worked out once from the mesh's own shape (how its surface
// bends at each corner) into vertex colours, so it costs nothing to draw, on both renderers.
// Flat-sided shapes are first split into smaller triangles (three-subdivide, shape unchanged) so
// the wear has corners to sit on.
// Kit use only: games reach it as gs.models.wear.
import { BufferAttribute, Color, Vector3 } from 'three';
// 1.1.5's package entry uses require('three') in Node. Pin its published ESM entry
// for both the worker and Node until upstream exposes it via exports (kit test subdivide).
import { LoopSubdivision } from 'three-subdivide/src/index.js';
import { JS } from './ops.js';
import { pause, built, need, loading } from '../slices.js';
import { canRun, run } from '../jobs.js';
import { wireOf, geosOf } from '../geo-wire.js';

/**
 * Per vertex: curvature (convex > 0 at outer edges and corners, concave < 0 in creases), as how far the
 * surface turns to each neighbour (no units: a 10 cm crate and a 10 m wall read alike), from the mesh
 * with its seams joined (vertices at one place share their neighbours).
 */
export function curvature(geo) {
  // (points at one place found by their position to a tenth of a millimetre, in a table of numbers rather than of strings;
  // each point's neighbours in the order they are first met, so the sums come out the same to the last bit)
  const P = geo.attributes.position, n = P.count, idx = geo.index ? geo.index.array : null;
  const id = new Int32Array(n), pts = new Float64Array(n * 3), keys = new Float64Array(n * 3);
  let size = 16; while (size < n * 2) size *= 2;
  const table = new Int32Array(size).fill(-1), mask = size - 1;
  let m = 0;
  for (let i = 0; i < n; i++) {
    const x = P.getX(i), y = P.getY(i), z = P.getZ(i), rx = Math.round(x * 1e4), ry = Math.round(y * 1e4), rz = Math.round(z * 1e4);
    let h = (Math.imul(rx | 0, 73856093) ^ Math.imul(ry | 0, 19349663) ^ Math.imul(rz | 0, 83492791)) & mask, j;
    while ((j = table[h]) >= 0 && !(keys[j * 3] === rx && keys[j * 3 + 1] === ry && keys[j * 3 + 2] === rz)) h = (h + 1) & mask;
    if (j < 0) { j = m++; table[h] = j; keys[j * 3] = rx; keys[j * 3 + 1] = ry; keys[j * 3 + 2] = rz; pts[j * 3] = x; pts[j * 3 + 1] = y; pts[j * 3 + 2] = z; }
    id[i] = j;
  }
  const N = new Float64Array(m * 3), tri = idx ? idx.length / 3 : n / 3, count = new Int32Array(m + 1);
  const vi = t => id[idx ? idx[t] : t];
  for (let t = 0; t < tri; t++) { count[vi(t * 3)] += 2; count[vi(t * 3 + 1)] += 2; count[vi(t * 3 + 2)] += 2; }
  const start = new Int32Array(m + 1); for (let i = 0; i < m; i++) start[i + 1] = start[i] + count[i];
  const fillAt = start.slice(0, m), list = new Int32Array(start[m]);
  for (let t = 0; t < tri; t++) {
    const i0 = vi(t * 3), i1 = vi(t * 3 + 1), i2 = vi(t * 3 + 2);
    const ax = pts[i1 * 3] - pts[i0 * 3], ay = pts[i1 * 3 + 1] - pts[i0 * 3 + 1], az = pts[i1 * 3 + 2] - pts[i0 * 3 + 2];
    const bx = pts[i2 * 3] - pts[i0 * 3], by = pts[i2 * 3 + 1] - pts[i0 * 3 + 1], bz = pts[i2 * 3 + 2] - pts[i0 * 3 + 2];
    const fx = ay * bz - az * by, fy = az * bx - ax * bz, fz = ax * by - ay * bx;   // (area-weighted)
    for (const v of [i0, i1, i2]) { N[v * 3] += fx; N[v * 3 + 1] += fy; N[v * 3 + 2] += fz; }
    list[fillAt[i0]++] = i1; list[fillAt[i0]++] = i2; list[fillAt[i1]++] = i0; list[fillAt[i1]++] = i2; list[fillAt[i2]++] = i0; list[fillAt[i2]++] = i1;
  }
  for (let i = 0; i < m; i++) { const x = N[i * 3], y = N[i * 3 + 1], z = N[i * 3 + 2], l = Math.sqrt(x * x + y * y + z * z) || 1, k = 1 / l; N[i * 3] = x * k; N[i * 3 + 1] = y * k; N[i * 3 + 2] = z * k; }
  const cw = new Float32Array(m);
  for (let i = 0; i < m; i++) {
    let s = 0, c = 0;
    const a = start[i], b = start[i + 1];
    for (let q = a; q < b; q++) {
      const j = list[q]; let seen = false;
      for (let r = a; r < q; r++) if (list[r] === j) { seen = true; break; }   // (each neighbour once)
      if (seen) continue;
      const dx = pts[i * 3] - pts[j * 3], dy = pts[i * 3 + 1] - pts[j * 3 + 1], dz = pts[i * 3 + 2] - pts[j * 3 + 2], l = Math.sqrt(dx * dx + dy * dy + dz * dz);
      if (l < 1e-6) continue;
      s += ((N[i * 3] - N[j * 3]) * dx + (N[i * 3 + 1] - N[j * 3 + 1]) * dy + (N[i * 3 + 2] - N[j * 3 + 2]) * dz) / l; c++;
    }
    cw[i] = c ? s / c : 0;
  }
  const out = new Float32Array(n), up = new Float32Array(n);
  for (let i = 0; i < n; i++) { out[i] = cw[id[i]]; up[i] = N[id[i] * 3 + 1]; }
  return { curve: out, up };
}

/**
 * Ages a mesh (and returns it): edges (0..1, .6) rubs the outer edges lighter, edgeColour what shows
 * through (default: the material's own colour, lighter); dirt (0..1, .5) darkens creases and the
 * lowest part (ground: metres up from its bottom, .4); moss / snow (0..1) cover what faces up, in
 * mossColour / white, creep (0..1, 0) how far down the sides in patches; seed changes the patches. The material is copied (so others sharing it keep
 * theirs) with vertex colours on. Works best with some detail: flat boxes are split up first (split,
 * on unless false).
 */
export function wear(mesh, { edges = .6, edgeColour = null, dirt = .5, dirtColour = '#2e261c', ground = .4, moss = 0, mossColour = '#4d6b2a', snow = 0, creep = 0, seed = 0, split = true, shared = false } = {}) {
  // (shared, kit use: the geometry is one that never changes, a sculpt's: the aged copy is kept with it, and the same
  // wear asked for again is a copy of that, the same to the last bit)
  const mat0 = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material, key = shared && JSON.stringify([edges, edgeColour, dirt, dirtColour, ground, moss, mossColour, snow, creep, seed, split, mat0?.color ? mat0.color.toArray() : null]);
  const kept = key && WORN.get(mesh.geometry)?.get(key);
  if (kept) { mesh.geometry = kept.clone(); return withColours(mesh); }
  const o = { edges, edgeColour, dirt, dirtColour, ground, moss, mossColour, snow, creep, seed, split }, own = mat0?.color || null, src = mesh.geometry;
  const put = g => {
    mesh.geometry = g;
    if (key) { let m = WORN.get(src); if (!m) WORN.set(src, m = new Map()); m.set(key, g.clone()); }
    return withColours(mesh);
  };
  if (key) {
    // (while a thing is being made, aged in a worker: job-worker.js 'wear'; the geometry never changes, so it is known by
    // which one it is)
    if (loading()) {
      const sent = need('Models', 'wear|' + idOf(src) + '|' + key, () => canRun() && run('wear', { w: wireOf([src]), o, own: own && own.toArray() }).then(r => geosOf(r)[0]));
      if (sent) return put(sent);
    }
    pause('Models'); try { return put(agedOf(src, o, own)); } finally { built(); }   // (kept: while a thing loads, a frame may go by before it: slices.js)
  }
  return put(agedOf(src, o, own));
}
let ids = 0; const IDS = new WeakMap(), idOf = g => { let i = IDS.get(g); if (i === undefined) IDS.set(g, i = ++ids); return i; };
/** wear()'s work: a copy of the geometry (split where it is coarse) with the worn colours on (also job-worker.js 'wear'). */
export function agedOf(src, { edges, edgeColour, dirt, dirtColour, ground, moss, mossColour, snow, creep, seed, split }, own0) {
  let g = src;
  const tris = (g.index ? g.index.count : g.attributes.position.count) / 3;
  if (split && tris < 600) {
    // more corners to put wear on, the shape kept (flatOnly); only a coarse part, and to about 3,000 triangles at most:
    // a part already fine enough has the points (a snowy bowl of ramen was 215,000 triangles when every part was split)
    try { g = LoopSubdivision.modify(g, tris < 100 ? 2 : 1, { split: true, flatOnly: true, preserveEdges: true, maxTriangles: 3000 }); } catch (e) { /* keep the original */ }
  } else g = g.clone();
  if (!g.attributes.normal) g.computeVertexNormals();
  g.computeBoundingBox();
  const { curve, up } = curvature(g), P = g.attributes.position, n = P.count, y0 = g.boundingBox.min.y;
  const size = g.boundingBox.getSize(new Vector3()).length() || 1;
  const col = new Float32Array(n * 3), base = new Color(1, 1, 1);
  const ec = edgeColour ? new Color(edgeColour) : null, dc = new Color(dirtColour), mc = new Color(mossColour), sn = new Color(1.25, 1.25, 1.3), c = new Color();
  const own = own0 || base;
  const p = { x: 0, y: 0 }, by = q => new Color(q.r / Math.max(own.r, .05), q.g / Math.max(own.g, .05), q.b / Math.max(own.b, .05));
  const ecBy = ec && by(ec), dcBy = by(dc), mcBy = by(mc), grey = new Color();   // (the same for every point: worked out once)
  for (let i = 0; i < n; i++) {
    const x = P.getX(i), y = P.getY(i), z = P.getZ(i);
    p.x = (x + z) * 3 / size * 4 + seed * 17.1; p.y = (y - z * .5) * 3 / size * 4;
    const nz = JS.fbm(p, 64, 3, seed), cv = curve[i];
    c.copy(base);
    // edges: rubbed (convex), patchy
    const e = Math.min(1, Math.max(0, cv * 5 - .1)) * edges * (.55 + nz * .9);
    if (e > 0) { if (ec) c.lerp(ecBy, Math.min(1, e)); else { const k = Math.min(1, e), l = (c.r + c.g + c.b) / 3; c.lerp(grey.setRGB(l, l, l), .35 * k).multiplyScalar(1 + 1.1 * k); } }
    // dirt: creases (concave) and near the ground
    const cav = Math.min(1, Math.max(0, -cv * 5)), low = ground > 0 ? Math.max(0, 1 - (y - y0) / ground) : 0;
    const dd = Math.min(1, (cav * .8 + low * .7) * (.6 + nz * .8)) * dirt;
    if (dd > 0) c.lerp(dcBy, dd);
    // moss and snow on what faces up
    // (creep 0..1: patches of it down the sides too, fewer the more a face turns down: 'a mossy bowl' green outside too)
    const top = Math.max(0, (up[i] - .55) / .45), side = creep > 0 ? Math.min(1, creep) * Math.min(1, Math.max(0, (up[i] + .6) / 1.2)) * Math.min(1, Math.max(0, (nz - .45) / .1)) : 0;
    if (moss > 0) c.lerp(mcBy, Math.max(0, Math.min(1, Math.max(top * moss * (nz * 2 - .3), side * moss * 1.6))));
    if (snow > 0) c.lerp(sn, Math.min(1, Math.max(top * snow * 1.4, side * snow * 1.3)));
    col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b;
  }
  g.setAttribute('color', new BufferAttribute(col, 3));
  return g;
}
/** agedOf for a worker: { w (geo-wire.js), o, own } in, the aged geometry as wire out. */
export function agedArrays({ w, o, own }) { const g = agedOf(geosOf(w)[0], o, own && new Color().fromArray(own)), x = wireOf([g]); return { lists: x.lists, attrs: x.attrs, geos: x.geos }; }
const WORN = new WeakMap();   // shared geometry -> its aged copies, by the wear asked for
// the mesh's material copied with its points' colours on
function withColours(mesh) {
  // (a copy with no userData copied through JSON: a material WebGPU has drawn holds its close-up twin there, which points
  // back at it; the copy, coloured by its points, gets a twin of its own)
  const mats = (Array.isArray(mesh.material) ? mesh.material : [mesh.material]).map(m => {
    const ud = m.userData; m.userData = {};
    let k; try { k = m.clone(); } finally { m.userData = ud; }
    k.userData = { ...ud }; delete k.userData.gsNear; delete k.userData.gsNearDist;
    k.vertexColors = true; return k;
  });
  mesh.material = Array.isArray(mesh.material) ? mats : mats[0];
  return mesh;
}

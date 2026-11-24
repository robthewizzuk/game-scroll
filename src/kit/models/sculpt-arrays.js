// The number work of gs.models.sculpt (sculpt.js): shapes in, a mesh's plain arrays out (positions,
// normals, uvs, colours, faces), with surface nets (after the isosurface library's). Nothing from the page,
// so it runs on the main thread and in a background worker (job-worker.js) alike.
// Kit use only.
import {
  Euler, Matrix4, Quaternion, Vector3, Vector2, Color,
  BoxGeometry, SphereGeometry, CylinderGeometry, ConeGeometry, TorusGeometry, CapsuleGeometry,
  ExtrudeGeometry, LatheGeometry, Shape, Path, BufferGeometry, Float32BufferAttribute,
} from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { MeshoptSimplifier } from 'three/examples/jsm/libs/meshopt_simplifier.module.js';

// (simplify needs the simplifier in: generate.load() and the worker's job wait for it, so a mesh is the same wherever it is made)
export const simplifierReady = MeshoptSimplifier.ready;
let canSimplify = false; MeshoptSimplifier.ready.then(() => { canSimplify = true; }, () => {});
/**
 * Fewer triangles where the surface is flat or gently curved: surface nets make even little triangles everywhere,
 * most of them where nothing bends. error: how far the surface may move, as a share of the mesh's size (.002: a
 * fifth of a millimetre on a metre-tall thing, under a pixel at any distance a game shows it). The kept corners keep
 * their positions, normals (the field's own), uvs and colours, so the shading is the same.
 */
function thin(A, error) {
  if (!canSimplify || !(error > 0) || A.I.length < 3000) return A;
  const [I2] = MeshoptSimplifier.simplify(A.I instanceof Uint32Array ? A.I : new Uint32Array(A.I), A.P, 3, 0, error, []);
  if (I2.length >= A.I.length * .9) return A;
  const n = A.P.length / 3, map = new Int32Array(n).fill(-1); let m = 0;
  for (let i = 0; i < I2.length; i++) if (map[I2[i]] < 0) map[I2[i]] = m++;
  const P = new Float32Array(m * 3), N = new Float32Array(m * 3), U = new Float32Array(m * 2), C = A.C ? new Float32Array(m * 3) : null;
  for (let v = 0; v < n; v++) {
    const w = map[v]; if (w < 0) continue;
    for (let k = 0; k < 3; k++) { P[w * 3 + k] = A.P[v * 3 + k]; N[w * 3 + k] = A.N[v * 3 + k]; if (C) C[w * 3 + k] = A.C[v * 3 + k]; }
    U[w * 2] = A.U[v * 2]; U[w * 2 + 1] = A.U[v * 2 + 1];
  }
  const I = new (m > 65535 ? Uint32Array : Uint16Array)(I2.length);
  for (let i = 0; i < I2.length; i++) I[i] = map[I2[i]];
  return { P, N, U, C, I };
}

const len3 = (x, y, z) => Math.sqrt(x * x + y * y + z * z), len2 = (x, y) => Math.sqrt(x * x + y * y);
// signed distance (negative inside) for each kind, in the shape's own space
const KINDS = {
  ball: (s, x, y, z) => len3(x, y, z) - s.ball,
  box: (s, x, y, z) => {
    const r = s.round || 0, qx = Math.abs(x) - s.box[0] / 2 + r, qy = Math.abs(y) - s.box[1] / 2 + r, qz = Math.abs(z) - s.box[2] / 2 + r;
    return len3(Math.max(qx, 0), Math.max(qy, 0), Math.max(qz, 0)) + Math.min(Math.max(qx, qy, qz), 0) - r;
  },
  cylinder: (s, x, y, z) => {   // [radius, height], upright
    const r = s.round || 0, dx = len2(x, z) - s.cylinder[0] + r, dy = Math.abs(y) - s.cylinder[1] / 2 + r;
    return Math.min(Math.max(dx, dy), 0) + len2(Math.max(dx, 0), Math.max(dy, 0)) - r;
  },
  torus: (s, x, y, z) => len2(len2(x, z) - s.torus[0], y) - s.torus[1],   // [ring radius, tube radius], lying flat
  cone: (s, x, y, z) => {   // [base radius, height], point up, base at y = 0
    const [R, h] = s.cone, q = len2(x, z), k = h / len3(R, h, 0), side = (q * h + (y - h) * R) / len2(R, h);
    void k; return Math.max(side, -y, y - h);
  },
  capsule: (s, x, y, z) => {   // { capsule: [[x, y, z], [x, y, z]], r }: in the sculpt's space
    const [a, b] = s.capsule, bx = b[0] - a[0], by = b[1] - a[1], bz = b[2] - a[2], px = x - a[0], py = y - a[1], pz = z - a[2];
    const t = Math.max(0, Math.min(1, (px * bx + py * by + pz * bz) / (bx * bx + by * by + bz * bz || 1)));
    return len3(px - bx * t, py - by * t, pz - bz * t) - (s.r ?? .1);
  },
};
// signed distance to a closed 2D outline [[x, y], ...] (negative inside)
const OUTLINES = new WeakMap();
function poly2(pts, x, y) {
  let o = OUTLINES.get(pts); if (o === undefined) OUTLINES.set(pts, o = pts.length >= 12 ? outline(pts) : null);
  return o ? poly2Fast(o, x, y) : poly2All(pts, x, y);
}
function poly2All(pts, x, y) {
  let d = Infinity, sgn = 1;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [ax, ay] = pts[j], [bx, by] = pts[i], ex = bx - ax, ey = by - ay, wx = x - ax, wy = y - ay;
    const t = Math.max(0, Math.min(1, (wx * ex + wy * ey) / (ex * ex + ey * ey || 1))), qx = wx - ex * t, qy = wy - ey * t;
    d = Math.min(d, qx * qx + qy * qy);
    const c1 = y >= ay, c2 = y < by, c3 = ex * wy > ey * wx;
    if ((c1 && c2 && c3) || (!c1 && !c2 && !c3)) sgn = -sgn;
  }
  return sgn * Math.sqrt(d);
}
// A long outline in a grid of G x G cells over its box, each listing the edges that reach into it: the nearest edge is
// looked for ring by ring round the point's cell, stopping once no edge left can be nearer, and the crossings that
// say inside or out are counted from the row of cells at the point's height (every edge across that height is in
// it). The same edges give the same sums in the same way, so the same answer to the last bit as measuring them all.
function outline(pts) {
  const n = pts.length, G = Math.max(4, Math.min(24, Math.round(Math.sqrt(n) * 1.5)));
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const [x, y] of pts) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
  const cw = (x1 - x0) / G || 1e-9, ch = (y1 - y0) / G || 1e-9, cells = Array.from({ length: G * G }, () => []), rows = Array.from({ length: G }, () => []);
  const cx = v => Math.min(G - 1, Math.max(0, Math.floor((v - x0) / cw))), cy = v => Math.min(G - 1, Math.max(0, Math.floor((v - y0) / ch)));
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const [ax, ay] = pts[j], [bx, by] = pts[i], i0 = cx(Math.min(ax, bx)), i1 = cx(Math.max(ax, bx)), j0 = cy(Math.min(ay, by)), j1 = cy(Math.max(ay, by));
    for (let b = j0; b <= j1; b++) { rows[b].push(j); for (let a = i0; a <= i1; a++) cells[a + b * G].push(j); }
  }
  return { pts, n, G, x0, y0, x1, y1, cw, ch, cells, rows, cx, cy, seen: new Uint32Array(n), mark: 0 };
}
function poly2Fast(o, x, y) {
  const { pts, n, G, cells, cw, ch, x0, y0 } = o, seen = o.seen;
  if (++o.mark > 4e9) { seen.fill(0); o.mark = 1; }
  const mark = o.mark;
  let d = Infinity, sgn = 1;
  const edge = j => {   // (edge j: from point j to the next; poly2All's sums exactly)
    const i = j === n - 1 ? 0 : j + 1, [ax, ay] = pts[j], [bx, by] = pts[i], ex = bx - ax, ey = by - ay, wx = x - ax, wy = y - ay;
    const t = Math.max(0, Math.min(1, (wx * ex + wy * ey) / (ex * ex + ey * ey || 1))), qx = wx - ex * t, qy = wy - ey * t;
    d = Math.min(d, qx * qx + qy * qy);
  };
  // the nearest edge: rings of cells round the point's own (or the nearest cell, from outside the box)
  const pa = o.cx(x), pb = o.cy(y);
  for (let r = 0; r < G; r++) {
    for (let b = pb - r; b <= pb + r; b++) {
      if (b < 0 || b >= G) continue;
      const step = b === pb - r || b === pb + r ? 1 : 2 * r || 1;
      for (let a = pa - r; a <= pa + r; a += step) {
        if (a < 0 || a >= G) continue;
        for (const j of cells[a + b * G]) if (seen[j] !== mark) { seen[j] = mark; edge(j); }
      }
    }
    // every edge not yet seen is outside the cells looked in: at least this far away
    const ax = x0 + (pa - r) * cw, bx = x0 + (pa + r + 1) * cw, ay = y0 + (pb - r) * ch, by = y0 + (pb + r + 1) * ch;
    const gap = Math.min(pa - r > 0 ? x - ax : Infinity, pa + r < G - 1 ? bx - x : Infinity, pb - r > 0 ? y - ay : Infinity, pb + r < G - 1 ? by - y : Infinity);
    if (gap === Infinity) break;   // (all cells looked in)
    if (gap > 0 && gap * gap > d * (1 + 1e-9) + 1e-30) break;
  }
  // inside or out: the crossings of the edges across this height
  if (y >= o.y0 && y <= o.y1) {
    for (const j of o.rows[pb]) {
      const i = j === n - 1 ? 0 : j + 1, [ax, ay] = pts[j], [bx, by] = pts[i], ex = bx - ax, ey = by - ay, wx = x - ax, wy = y - ay;
      const c1 = y >= ay, c2 = y < by, c3 = ex * wy > ey * wx;
      if ((c1 && c2 && c3) || (!c1 && !c2 && !c3)) sgn = -sgn;
    }
  }
  return sgn * Math.sqrt(d);
}
// { puff: [[x, y], ...], depth }: an outline blown up like a cushion, round at its edges and thickest (depth) in the
// middle, as far in as `soft` (its edge's curve: a little more than half the depth, unless said)
KINDS.puff = (s, x, y, z) => {
  const d2 = poly2(s.puff, x, y), H = (s.depth ?? .2) / 2;
  if (d2 >= 0) return len2(d2, Math.abs(z));
  const E = s.soft ?? H * 2.2, f = Math.min(1, -d2 / E), t = H * Math.sqrt(f * (2 - f));
  return Math.max(d2, Math.abs(z) - t);
};
const kindOf = s => Object.keys(KINDS).find(k => s[k] !== undefined);
const smin = (a, b, k) => { if (k <= 0) return Math.min(a, b); const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.min(a, b) - h * h * k * .25; };
const smax = (a, b, k) => -smin(-a, -b, k);

export const slotOf = s => s && (s.material_slot_id ?? s.materialSlot ?? s.slot ?? s.material ?? s.mat);
export const isRigidOrExtrude = s => !!(s && (s.extrude !== undefined || s.lathe !== undefined || s.sweep !== undefined || s.rigid));
export const isMultiSculpt = (shapes, o = {}) => Array.isArray(shapes) && (!!o?.materials || !!o?.group || shapes.some(s => slotOf(s) !== undefined || isRigidOrExtrude(s)));

// how far each shape reaches (for the box the mesh is made in)
function reach(s) {
  const k = kindOf(s), sc = s.scale ? Math.max(...[].concat(s.scale)) : 1;
  if (k === 'capsule') return { c: s.capsule[0].map((v, i) => (v + s.capsule[1][i]) / 2), r: len3(...s.capsule[0].map((v, i) => v - s.capsule[1][i])) / 2 + (s.r ?? .1) };
  if (k === 'puff') {
    let r = 0; for (const [x, y] of s.puff) r = Math.max(r, len2(x, y));   // (round its own middle: a turn keeps it inside)
    return { c: s.at || [0, 0, 0], r: (r + (s.depth ?? .2) / 2) * sc };
  }
  const r = k === 'ball' ? s.ball : k === 'box' ? len3(...s.box) / 2 : k === 'cylinder' ? len2(s.cylinder[0], s.cylinder[1] / 2) : k === 'torus' ? s.torus[0] + s.torus[1] : len2(s.cone[0], s.cone[1]);
  return { c: s.at || [0, 0, 0], r: r * sc };
}

// what the skipping test needs: the shape's middle, its reach before stretching, and how it's stretched
// (a stretched shape's distance is measured in its smallest stretch, so the bound is too). A cone's
// distance is only a bound itself, so it is never skipped.
function skipping(s) {
  const sc = s.scale === undefined ? [1] : [].concat(s.scale), sMin = Math.min(...sc), sMax = Math.max(...sc);
  if (kindOf(s) === 'cone') return { c: [0, 0, 0], r0: Infinity, sMin: 1, sMax: 1 };
  const { c, r } = reach(s); return { c, r0: r / sMax, sMin, sMax };
}

/** One shape ready to measure: its distance function with its place, turn and stretch worked in. */
function prepare(s, blend) {
  const k = kindOf(s); if (!k) throw new Error('gs.models.sculpt: a shape needs one of ' + Object.keys(KINDS).join(', '));
  const f = KINDS[k], at = k === 'capsule' ? [0, 0, 0] : s.at || [0, 0, 0], sc = s.scale === undefined ? [1, 1, 1] : [].concat(s.scale).length === 1 ? [s.scale, s.scale, s.scale] : s.scale;
  const inv = new Matrix4().compose(new Vector3(...at), new Quaternion().setFromEuler(new Euler(...(s.rot || [0, 0, 0]))), new Vector3(1, 1, 1)).invert().elements;
  const smin3 = Math.min(...sc), p = new Vector3();
  // the least and most it can be anywhere within R of a point (for the grid's far blocks): every kind but the puff
  // changes no faster than the distance moved (a stretch measures in its smallest stretch, so it stays so); a puff
  // lies between max(d2, |z| - depth/2) and a curve that changes at most `up` times as fast (its rim rises steeply)
  const puff = k === 'puff', H = (s.depth ?? .2) / 2, E = s.soft ?? H * 2.2, up = Math.SQRT2 * Math.max(1, H / E);
  return {
    ...skipping(s), cut: !!s.cut, k: s.blend ?? blend, colour: s.colour ?? s.color ? new Color(s.colour ?? s.color) : null,
    d(x, y, z) {
      p.set(x, y, z); const e = inv, X = e[0] * x + e[4] * y + e[8] * z + e[12], Y = e[1] * x + e[5] * y + e[9] * z + e[13], Z = e[2] * x + e[6] * y + e[10] * z + e[14];
      return f(s, X / sc[0], Y / sc[1], Z / sc[2]) * smin3;
    },
    // [least, most, how fast the most grows] at the point: within R of it, least - R and most + R * out[2]
    range(x, y, z, out) {
      if (!puff) { const e = this.d(x, y, z); out[0] = e; out[1] = e; out[2] = 1; return out; }
      const e = inv, X = (e[0] * x + e[4] * y + e[8] * z + e[12]) / sc[0], Y = (e[1] * x + e[5] * y + e[9] * z + e[13]) / sc[1], az = Math.abs((e[2] * x + e[6] * y + e[10] * z + e[14]) / sc[2]);
      const d2 = poly2(s.puff, X, Y);
      out[0] = Math.max(d2, az - H) * smin3; out[1] = (d2 >= 0 ? d2 + az : Math.max(d2, az - H * Math.min(1, -d2 / E))) * smin3; out[2] = up; return out;
    },
  };
}

// Surface nets (S. F. Gibson, "Constrained Elastic Surface Nets", 1998), after Mikola Lysenko's isosurface
// (MIT, (c) 2012), reading the grid's values straight from F rather than asking a function for each corner of each
// cell: the same arithmetic in the same order, so the same mesh to the last bit. { positions (x, y, z flat), cells
// (three a face, flat), n, nf }
const CUBE_EDGES = new Int32Array(24), EDGE_TABLE = new Int32Array(256);
{
  let k = 0;
  for (let i = 0; i < 8; ++i) for (let j = 1; j <= 4; j <<= 1) { const p = i ^ j; if (i <= p) { CUBE_EDGES[k++] = i; CUBE_EDGES[k++] = p; } }
  for (let i = 0; i < 256; ++i) {
    let em = 0;
    for (let j = 0; j < 24; j += 2) { const a = !!(i & (1 << CUBE_EDGES[j])), b = !!(i & (1 << CUBE_EDGES[j + 1])); em |= a !== b ? (1 << (j >> 1)) : 0; }
    EDGE_TABLE[i] = em;
  }
}
export function surfaceNets(dims, F, bounds, quiet = null) {
  const scale = [0, 0, 0], shift = [0, 0, 0];
  for (let i = 0; i < 3; ++i) { scale[i] = (bounds[1][i] - bounds[0][i]) / dims[i]; shift[i] = bounds[0][i]; }
  const nx = dims[0], nxy = dims[0] * dims[1], R = [1, dims[0] + 1, (dims[0] + 1) * (dims[1] + 1)], buffer = new Int32Array(R[2] * 2);
  const grid = new Float64Array(8), x = [0, 0, 0], v = [0, 0, 0];
  let pos = new Float64Array(4096 * 3), fac = new Int32Array(4096 * 3), n = 0, nf = 0, buf_no = 1;
  const face = (a, b, c) => { if (nf * 3 + 3 > fac.length) { const g = new Int32Array(fac.length * 2); g.set(fac); fac = g; } fac[nf * 3] = a; fac[nf * 3 + 1] = b; fac[nf * 3 + 2] = c; nf++; };
  for (x[2] = 0; x[2] < dims[2] - 1; ++x[2], buf_no ^= 1, R[2] = -R[2]) {
    let m = 1 + (dims[0] + 1) * (1 + buf_no * (dims[1] + 1));
    for (x[1] = 0; x[1] < dims[1] - 1; ++x[1], m += 2) for (x[0] = 0; x[0] < dims[0] - 1; ++x[0], ++m) {
      if (quiet && quiet[(x[0] >> 2) + quiet.bx * ((x[1] >> 2) + quiet.by * (x[2] >> 2))]) {   // (a corner in a block surely all in or out: no surface in the cell)
        const step = Math.min(((x[0] >> 2) + 1) << 2, dims[0] - 1) - x[0] - 1; x[0] += step; m += step; continue;
      }
      // the 8 values round this cell, and which are inside
      const o = x[0] + nx * x[1] + nxy * x[2];
      let mask = 0, g = 0;
      for (let k = 0; k < 2; ++k) for (let j = 0; j < 2; ++j) for (let i = 0; i < 2; ++i, ++g) { const p = F[o + i + nx * j + nxy * k]; grid[g] = p; mask |= (p < 0) ? (1 << g) : 0; }
      if (mask === 0 || mask === 0xff) continue;
      // the mean of where the surface crosses the cell's edges
      const edge_mask = EDGE_TABLE[mask];
      let e_count = 0; v[0] = 0; v[1] = 0; v[2] = 0;
      for (let i = 0; i < 12; ++i) {
        if (!(edge_mask & (1 << i))) continue;
        ++e_count;
        const e0 = CUBE_EDGES[i << 1], e1 = CUBE_EDGES[(i << 1) + 1], g0 = grid[e0], g1 = grid[e1];
        let t = g0 - g1;
        if (Math.abs(t) > 1e-6) t = g0 / t; else continue;
        for (let j = 0, k = 1; j < 3; ++j, k <<= 1) { const a = e0 & k, b = e1 & k; if (a !== b) v[j] += a ? 1.0 - t : t; else v[j] += a ? 1.0 : 0; }
      }
      const s = 1.0 / e_count;
      if (n * 3 + 3 > pos.length) { const q = new Float64Array(pos.length * 2); q.set(pos); pos = q; }
      for (let i = 0; i < 3; ++i) pos[n * 3 + i] = scale[i] * (x[i] + s * v[i]) + shift[i];
      buffer[m] = n++;
      // faces, along each axis the cell's edge crosses
      for (let i = 0; i < 3; ++i) {
        if (!(edge_mask & (1 << i))) continue;
        const iu = (i + 1) % 3, iv = (i + 2) % 3;
        if (x[iu] === 0 || x[iv] === 0) continue;
        const du = R[iu], dv = R[iv];
        if (mask & 1) { face(buffer[m], buffer[m - du], buffer[m - dv]); face(buffer[m - dv], buffer[m - du], buffer[m - du - dv]); }
        else { face(buffer[m], buffer[m - dv], buffer[m - du]); face(buffer[m - du], buffer[m - dv], buffer[m - du - dv]); }
      }
    }
  }
  return { positions: pos, cells: fac, n, nf };
}

// The grid's values, measured only near the surface. The grid goes in blocks of 4 x 4 x 4 points; at each block's middle
// every shape gives the least and most it can be within reach of the block and one cell round it, and those melt
// together as the shapes do (melting keeps order: more in, more out). A block that is surely outside (or inside) all
// over, one cell round included, is filled with that bound: only its sign is ever read (surface nets reads the values
// of cells the surface crosses, and no such cell touches it). Every other point is measured as before, so the mesh is
// the same to the last bit, made from a fraction of the measuring.
const BLOCK = 4, _r = [0, 0, 0];
// the field at a point from a list of shapes in order (all of them, or a block's own: those that can change it there).
// A shape too far away to change the answer is skipped (its distance is at least how far its bounding ball is):
// exactly the same field, measured far fewer times
function measure(list, x, y, z) {
  let d = 1e9;
  for (const s of list) {
    const far = (len3(x - s.c[0], y - s.c[1], z - s.c[2]) / s.sMax - s.r0) * s.sMin;
    if (s.cut ? far >= s.k - d : far >= d + s.k) continue;
    const e = s.d(x, y, z); d = s.cut ? smax(d, -e, s.k) : smin(d, e, s.k);
  }
  return d;
}
// Each block that is measured also gets its own list: a shape that the bounds show is skipped at every point within
// three cells of the block (its ball farther than the field can be there, as measure() skips it) is left out, and the
// rest are kept in order, so each point (and each normal's points beside it) measures the same in fewer steps.
function fillBanded(F, dims, lo, cell, parts) {
  const [nx, ny, nz] = dims, nxy = nx * ny, margin = cell * 1e-3, bx = Math.ceil(nx / BLOCK), by = Math.ceil(ny / BLOCK);
  const quiet = Object.assign(new Uint8Array(bx * by * Math.ceil(nz / BLOCK)), { bx, by });   // (the blocks filled: surface nets skips them)
  const lists = new Array(quiet.length), n = parts.length, DL = new Float64Array(n), DH = new Float64Array(n), C = new Float64Array(n * 3);
  for (let k0 = 0; k0 < nz; k0 += BLOCK) for (let j0 = 0; j0 < ny; j0 += BLOCK) for (let a0 = 0; a0 < nx; a0 += BLOCK) {
    const ka = Math.min(BLOCK, nz - k0), ja = Math.min(BLOCK, ny - j0), aa = Math.min(BLOCK, nx - a0), b = a0 / BLOCK + bx * (j0 / BLOCK + by * (k0 / BLOCK));
    const cx = lo[0] + (a0 + (aa - 1) / 2) * cell, cy = lo[1] + (j0 + (ja - 1) / 2) * cell, cz = lo[2] + (k0 + (ka - 1) / 2) * cell;
    const reach = m => cell * Math.sqrt(((aa - 1) / 2 + m) ** 2 + ((ja - 1) / 2 + m) ** 2 + ((ka - 1) / 2 + m) ** 2), R = reach(1), L = reach(3);
    let dl = 1e9, dh = 1e9, ll = 1e9, lh = 1e9;
    for (let i = 0; i < n; i++) {
      const s = parts[i], [e0, e1, up] = s.range(cx, cy, cz, _r);
      DL[i] = ll; DH[i] = lh; C[i * 3] = e0; C[i * 3 + 1] = e1; C[i * 3 + 2] = up;
      const l = e0 - R, h = e1 + up * R, l3 = e0 - L, h3 = e1 + up * L;
      if (s.cut) { dl = smax(dl, -h, s.k); dh = smax(dh, -l, s.k); ll = smax(ll, -h3, s.k); lh = smax(lh, -l3, s.k); }
      else { dl = smin(dl, l, s.k); dh = smin(dh, h, s.k); ll = smin(ll, l3, s.k); lh = smin(lh, h3, s.k); }
    }
    const fill = dl > margin ? dl : dh < -margin ? dh : 0;
    if (fill) quiet[b] = 1;
    else {
      const own = lists[b] = [];
      for (let i = 0; i < n; i++) {
        const s = parts[i], far = ((len3(cx - s.c[0], cy - s.c[1], cz - s.c[2]) - L) / s.sMax - s.r0) * s.sMin, slack = 1e-6 * (1 + Math.abs(far) + Math.abs(s.cut ? DL[i] : DH[i]));
        if (!(s.cut ? far - slack >= s.k - DL[i] : far - slack >= DH[i] + s.k)) own.push(s);
      }
    }
    for (let k = k0; k < k0 + ka; k++) for (let j = j0; j < j0 + ja; j++) {
      let i = a0 + j * nx + k * nxy;
      if (fill) for (let a = 0; a < aa; a++, i++) F[i] = fill;
      else { const own = lists[b]; for (let a = a0; a < a0 + aa; a++, i++) F[i] = measure(own, lo[0] + a * cell, lo[1] + j * cell, lo[2] + k * cell); }
    }
  }
  return { quiet, lists };
}

/**
 * The mesh for shapes (as gs.models.sculpt takes them) as plain arrays: { P (positions), N (normals),
 * U (uvs), C (colours, or null), I (faces) }.
 */
export function sculptArrays(shapes, { blend = .08, res = 48, bounds = null, colour = '#ffffff', color, simplify = 0, every = false } = {}) {   // (every: measure every point with every shape, for the check that the quick way is the same)
  let field, parts = null;
  if (typeof shapes === 'function') {
    if (!bounds) throw new Error('gs.models.sculpt: a distance function needs bounds: [[x, y, z], [x, y, z]]');
    field = shapes;
  } else {
    parts = shapes.map(s => prepare(s, blend));
    field = (x, y, z) => measure(parts, x, y, z);
    if (!bounds) {
      const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
      for (const s of shapes) { if (s.cut) continue; const { c, r } = reach(s); for (let i = 0; i < 3; i++) { lo[i] = Math.min(lo[i], c[i] - r); hi[i] = Math.max(hi[i], c[i] + r); } }
      bounds = [lo, hi];
    }
  }
  // the grid: a little bigger than the shapes (so the surface closes), cells square
  const size = Math.max(...[0, 1, 2].map(i => bounds[1][i] - bounds[0][i])), cell = size / Math.max(8, Math.min(128, res)), pad = cell * 2 + blend * .25 + .002;   // (melting in grows a shape by at most a quarter of its blend)
  const lo = bounds[0].map(v => v - pad), dims = [0, 1, 2].map(i => Math.ceil((bounds[1][i] + pad - lo[i]) / cell) + 1);
  // measured once per grid point (surface nets asks for each corner of each cell: 8 times as many)
  const [nx, ny] = dims, F = new Float32Array(dims[0] * dims[1] * dims[2]);
  const { quiet = null, lists = null } = parts && !every ? fillBanded(F, dims, lo, cell, parts) : {};
  if (!parts || every) for (let k = 0, i = 0; k < dims[2]; k++) for (let j = 0; j < ny; j++) for (let a = 0; a < nx; a++, i++) F[i] = field(lo[0] + a * cell, lo[1] + j * cell, lo[2] + k * cell);
  const hiB = lo.map((v, i) => v + dims[i] * cell);
  const { positions, cells, n, nf } = surfaceNets(dims, F, [lo, hiB], quiet);
  // positions, normals from the field's slope (smooth and true), uvs by box projection in metres, colours
  const P = new Float32Array(n * 3), N = new Float32Array(n * 3), U = new Float32Array(n * 2), h = cell * .5;
  const anyCol = parts?.some(s => s.colour), C = anyCol ? new Float32Array(n * 3) : null, base = new Color(colour ?? color), tmp = new Color();
  for (let i = 0; i < n; i++) {
    const x = positions[i * 3], y = positions[i * 3 + 1], z = positions[i * 3 + 2]; P[i * 3] = x; P[i * 3 + 1] = y; P[i * 3 + 2] = z;
    const own = lists && lists[Math.min(quiet.bx - 1, Math.max(0, Math.floor((x - lo[0]) / cell) >> 2)) + quiet.bx * (Math.min(quiet.by - 1, Math.max(0, Math.floor((y - lo[1]) / cell) >> 2)) + quiet.by * Math.min(Math.ceil(dims[2] / BLOCK) - 1, Math.max(0, Math.floor((z - lo[2]) / cell) >> 2)))];
    const f = own ? (a, b, c) => measure(own, a, b, c) : field;   // (the block's own shapes: the same values)
    let gx = f(x + h, y, z) - f(x - h, y, z), gy = f(x, y + h, z) - f(x, y - h, z), gz = f(x, y, z + h) - f(x, y, z - h);
    const l = len3(gx, gy, gz) || 1; gx /= l; gy /= l; gz /= l; N[i * 3] = gx; N[i * 3 + 1] = gy; N[i * 3 + 2] = gz;
    const ax = Math.abs(gx), ay = Math.abs(gy), az = Math.abs(gz);
    [U[i * 2], U[i * 2 + 1]] = ay >= ax && ay >= az ? [x, z] : ax >= az ? [z, y] : [x, y];
    if (C) {   // the nearest shapes' colours, melted over their blend
      // (a carved shape paints the walls of its hole only if it has a colour; each pair melts over the
      // smaller of their two blends, as the shape itself does)
      let best = 1e9, bi = 0; const ds = parts.map((s, j) => { const e = Math.abs(s.d(x, y, z)); if ((!s.cut || s.colour) && e < best) { best = e; bi = j; } return e; });
      let r = 0, g = 0, b = 0, w = 0;
      parts.forEach((s, j) => { if (s.cut && !s.colour) return; const t = 1 - (ds[j] - best) / (Math.min(s.k, parts[bi].k) + cell * .5); if (t <= 0) return; const c = s.colour || base; r += c.r * t; g += c.g * t; b += c.b * t; w += t; });
      tmp.setRGB(w ? r / w : base.r, w ? g / w : base.g, w ? b / w : base.b); C[i * 3] = tmp.r; C[i * 3 + 1] = tmp.g; C[i * 3 + 2] = tmp.b;
    }
  }
  const idx = new (n > 65535 ? Uint32Array : Uint16Array)(nf * 3);
  // faces turned to face out (the field's slope says which way is out)
  let flip = 0;
  for (let t = 0; t < Math.min(nf, 64); t++) {
    const a = cells[t * 3], b = cells[t * 3 + 1], c = cells[t * 3 + 2], ab = [0, 1, 2].map(k => P[b * 3 + k] - P[a * 3 + k]), ac = [0, 1, 2].map(k => P[c * 3 + k] - P[a * 3 + k]);
    const fx = ab[1] * ac[2] - ab[2] * ac[1], fy = ab[2] * ac[0] - ab[0] * ac[2], fz = ab[0] * ac[1] - ab[1] * ac[0];
    flip += fx * N[a * 3] + fy * N[a * 3 + 1] + fz * N[a * 3 + 2] < 0 ? 1 : -1;
  }
  for (let t = 0; t < nf; t++) { const b = cells[t * 3 + 1], c = cells[t * 3 + 2]; idx[t * 3] = cells[t * 3]; idx[t * 3 + 1] = flip > 0 ? c : b; idx[t * 3 + 2] = flip > 0 ? b : c; }
  return thin({ P, N, U, C, I: idx }, simplify);
}

/* ---------- Un-voxelized rigid boxes & extruded 2D silhouettes + multi-slot merging ---------- */
const _m = new Matrix4(), _q = new Quaternion(), _e = new Euler(), _p = new Vector3(), _s = new Vector3();

// { sweep: [[x, y, z], ...], r }: a round section carried along a path made smooth (a banana, a carrot, a hose, a horn, a
// handle): r one radius or one a point (the ends round off to them), sides round it, ribs rounded lobes along it (rib: how
// deep, a share of r), faces flat sides (a banana's five; face 0..1 how flat), flat [sx, sy] the section squashed across
// and up, twist turns round it end to end; ends closed. uv: u round it, v along.
function sweepGeometry(s) {
  const raw = s.sweep, n0 = raw.length, k = Math.max(1, Math.min(16, s.smooth ?? 6)), sides = Math.max(3, Math.min(96, s.sides ?? 24));
  const rr = Array.isArray(s.r) ? s.r : raw.map(() => s.r ?? .05), ribs = Math.max(0, Math.round(s.ribs ?? 0)), rib = s.rib ?? .08, [fx, fy] = s.flat ?? [1, 1];
  const twist = s.twist ?? 0, faces = Math.max(0, Math.round(s.faces ?? 0)), face = s.face ?? 1;   // (faces: a section of that many flat sides, face 0..1 how flat)
  const P = [], R = [];   // (Catmull-Rom through the points, the radii with them)
  const cr = (a, b, c, d, t) => { const t2 = t * t, t3 = t2 * t; return .5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (3 * b - a - 3 * c + d) * t3); };
  for (let i = 0; i < n0 - 1; i++) {
    const a = Math.max(0, i - 1), b = i, c = i + 1, d = Math.min(n0 - 1, i + 2);
    for (let j = 0; j < k; j++) { const t = j / k; P.push(new Vector3(...[0, 1, 2].map(q => cr(raw[a][q], raw[b][q], raw[c][q], raw[d][q], t)))); R.push(Math.max(0, cr(rr[a], rr[b], rr[c], rr[d], t))); }
  }
  P.push(new Vector3(...raw[n0 - 1])); R.push(rr[n0 - 1]);
  const m = P.length, T = P.map((p, i) => new Vector3().subVectors(P[Math.min(m - 1, i + 1)], P[Math.max(0, i - 1)]).normalize());
  // frames carried along without turning (parallel transport), the first side from the up axis unless the path goes up
  const Nn = [], B = [];
  let nn = Array.isArray(s.normal) ? new Vector3(...s.normal) : Math.abs(T[0].y) < .9 ? new Vector3(0, 1, 0) : new Vector3(1, 0, 0);   // (normal: which way the section's up starts: a leaf's flat face)
  if (Math.abs(nn.clone().normalize().dot(T[0])) > .99) nn.set(T[0].y < .9 ? 0 : 1, T[0].y < .9 ? 1 : 0, 0);
  nn = nn.sub(T[0].clone().multiplyScalar(nn.dot(T[0]))).normalize();
  for (let i = 0; i < m; i++) {
    if (i) { const ax = new Vector3().crossVectors(T[i - 1], T[i]), sn = ax.length(); if (sn > 1e-6) nn.applyAxisAngle(ax.divideScalar(sn), Math.asin(Math.min(1, sn))); nn.sub(T[i].clone().multiplyScalar(nn.dot(T[i]))).normalize(); }
    Nn.push(nn.clone()); B.push(new Vector3().crossVectors(T[i], nn).normalize());
  }
  const pos = [], uv = [], idx = [], L = [0];
  for (let i = 1; i < m; i++) L.push(L[i - 1] + P[i].distanceTo(P[i - 1]));
  for (let i = 0; i < m; i++) {
    for (let j = 0; j <= sides; j++) {
      const a = j / sides * Math.PI * 2 + twist * i / (m - 1), rf = R[i] * (ribs ? 1 - rib * (1 - Math.abs(Math.cos(a * ribs / 2)) ** .5) : 1) * (faces ? 1 + face * (Math.cos(Math.PI / faces) / Math.cos(((a % (Math.PI * 2 / faces)) + Math.PI * 2 / faces) % (Math.PI * 2 / faces) - Math.PI / faces) - 1) : 1);
      const cx = Math.cos(a) * rf * fx, cy = Math.sin(a) * rf * fy;
      pos.push(P[i].x + B[i].x * cx + Nn[i].x * cy, P[i].y + B[i].y * cx + Nn[i].y * cy, P[i].z + B[i].z * cx + Nn[i].z * cy);
      uv.push(j / sides, L[i] / (L[m - 1] || 1));
    }
  }
  const row = sides + 1;
  for (let i = 0; i < m - 1; i++) for (let j = 0; j < sides; j++) { const a = i * row + j, b = a + row; idx.push(a, b, a + 1, a + 1, b, b + 1); }
  // ends: a fan to the path's end point when the radius there is not already nothing
  for (const [i, dir] of [[0, -1], [m - 1, 1]]) {
    if (R[i] < 1e-5 || s.caps === false) continue;
    const c = pos.length / 3; pos.push(P[i].x, P[i].y, P[i].z); uv.push(.5, i ? 1 : 0);
    for (let j = 0; j < sides; j++) { const a = i * row + j; if (dir > 0) idx.push(c, a, a + 1); else idx.push(c, a + 1, a); }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new Float32BufferAttribute(uv, 2)); g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

function rigidOrExtrudeArrays(s, { uvTile = 1 } = {}) {
  let g, at = s.at || [0, 0, 0];
  if (s.extrude !== undefined) {
    if (!Array.isArray(s.extrude) || s.extrude.length < 3) throw new Error('gs.models.sculpt: extrude needs >= 3 [x, y] points');
    const sh = new Shape(s.extrude.map(([x, y]) => new Vector2(x, y)));
    if (Array.isArray(s.holes)) {
      for (const h of s.holes) if (Array.isArray(h) && h.length >= 3) sh.holes.push(new Path(h.map(([x, y]) => new Vector2(x, y))));
    }
    const depth = Math.max(1e-4, s.depth ?? .04), bevel = Math.max(0, Math.min(s.bevel ?? 0, depth * .45));
    const curveSegments = Math.max(1, Math.min(32, s.curveSegments ?? s.seg ?? 6));
    g = new ExtrudeGeometry(sh, {
      depth: Math.max(1e-4, depth - bevel * 2),
      bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel, bevelOffset: -bevel, bevelSegments: 2,
      curveSegments,
    });
    g.translate(0, 0, -depth / 2 + bevel);
    if (s.taper) {
      g.computeBoundingBox();
      const bb = g.boundingBox, spanY = Math.max(1e-5, bb.max.y - bb.min.y);
      const amt = Math.max(0, Math.min(.98, typeof s.taper === 'number' ? s.taper : (s.taper.amount ?? .8)));
      const pos = g.attributes.position;
      for (let i = 0; i < pos.count; i++) {
        const f = (pos.getY(i) - bb.min.y) / spanY;
        pos.setZ(i, pos.getZ(i) * (1 - amt * f));
      }
      pos.needsUpdate = true;
      g.computeVertexNormals();
    }
  } else if (s.sweep !== undefined) {
    if (!Array.isArray(s.sweep) || s.sweep.length < 2) throw new Error('gs.models.sculpt: sweep needs >= 2 [x, y, z] points');
    g = sweepGeometry(s); at = s.at || [0, 0, 0];
  } else if (s.lathe !== undefined) {   // { lathe: [[r, y], ...] }: a half outline spun round the upright axis (a vase, a bottle)
    if (!Array.isArray(s.lathe) || s.lathe.length < 2) throw new Error('gs.models.sculpt: lathe needs >= 2 [radius, y] points');
    // (its faces out whichever way the outline was listed: one listed from the top down, a cap's crown or a turtle's shell,
    // faced in, and showed its far inside through its near side)
    let pts = s.lathe.map(([r, y]) => new Vector2(Math.max(0, r), y)), area = 0;
    for (let i = 0; i < pts.length; i++) { const a = pts[i], b = pts[(i + 1) % pts.length]; area += a.x * b.y - b.x * a.y; }
    if (area < 0) pts = pts.reverse();
    g = new LatheGeometry(pts, Math.max(6, Math.min(96, s.seg ?? 32)));
    if (s.ribs) {   // (ribs: that many rounded lobes round it, rib deep as a share of the radius: a pumpkin, a cupcake's paper case)
      const n = Math.round(s.ribs), d = s.rib ?? .08, q = g.attributes.position;
      for (let i = 0; i < q.count; i++) { const x = q.getX(i), z = q.getZ(i), a = Math.atan2(z, x), f = 1 - d * (1 - Math.abs(Math.cos(a * n / 2)) ** (s.ribSharp ?? .5)); q.setX(i, x * f); q.setZ(i, z * f); }
      g.deleteAttribute('normal'); g.computeVertexNormals();
    }
    if (s.facets) { g = g.toNonIndexed(); g.deleteAttribute('normal'); g.computeVertexNormals(); }   // (facets: each face flat, a cut gem's)
  } else if (s.box !== undefined || Array.isArray(s.rigid)) {
    const [w, h, d] = s.box ?? s.rigid, r = s.round || 0;
    g = r > 0 ? new RoundedBoxGeometry(w, h, d, s.seg ?? 2, Math.min(r, w / 2, h / 2, d / 2) * .999) : new BoxGeometry(w, h, d);
  } else if (s.ball !== undefined || typeof s.rigid === 'number') {
    const r = s.ball ?? s.rigid, seg = s.seg ?? 20;
    g = new SphereGeometry(r, seg, Math.max(8, Math.round(seg * .65)));
  } else if (s.cylinder !== undefined) {
    const c = s.cylinder, rt = c[0], rb = c.length >= 3 ? c[1] : c[0], h = c.length >= 3 ? c[2] : c[1];
    g = new CylinderGeometry(rt, rb, h, s.seg ?? 20, 1);
  } else if (s.cone !== undefined) {
    const [r, h] = s.cone;
    g = new ConeGeometry(r, h, s.seg ?? 20, 1);
    g.translate(0, h / 2, 0);
  } else if (s.torus !== undefined) {
    const [R, r] = s.torus;
    g = new TorusGeometry(R, r, s.seg ?? 10, s.tubSeg ?? 24, s.arc ?? Math.PI * 2);
    g.rotateX(Math.PI / 2);
  } else if (s.capsule !== undefined) {
    const [a, b] = s.capsule, v0 = new Vector3(...a), v1 = new Vector3(...b), d = new Vector3().subVectors(v1, v0), len = d.length();
    g = new CapsuleGeometry(s.r ?? .1, len, 4, s.seg ?? 16);
    if (len > 1e-6) {
      d.divideScalar(len);
      if (d.y < -.99999) g.rotateX(Math.PI);
      else g.applyQuaternion(new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), d));
    }
    g.translate((v0.x + v1.x) / 2, (v0.y + v1.y) / 2, (v0.z + v1.z) / 2);
    at = [0, 0, 0];
  } else {
    throw new Error('gs.models.sculpt: rigid/extrude shape needs box, ball, cylinder, cone, torus, capsule, extrude, lathe, or rigid dimensions');
  }

  const sc = s.scale === undefined ? [1, 1, 1] : [].concat(s.scale).length === 1 ? [s.scale, s.scale, s.scale] : s.scale;
  _m.compose(_p.set(...at), _q.setFromEuler(_e.set(...(s.rot || [0, 0, 0]))), _s.set(...sc));
  g.applyMatrix4(_m);
  if (!g.attributes.normal) g.computeVertexNormals();

  // uv: [around, along] keeps the primitive's own wrap-round coordinates, that many repeats each way (a ball's stripes
  // meeting at its poles, not zigzagging where box projection changes face); otherwise boxes are projected per face
  const pos = g.attributes.position, norm = g.attributes.normal, n = pos.count, own = Array.isArray(s.uv) && g.attributes.uv ? g.attributes.uv : null;
  const P = new Float32Array(n * 3), N = new Float32Array(n * 3), U = new Float32Array(n * 2);
  for (let i = 0; i < n; i++) {
    const px = pos.getX(i), py = pos.getY(i), pz = pos.getZ(i);
    P[i * 3] = px; P[i * 3 + 1] = py; P[i * 3 + 2] = pz;
    let nx = norm.getX(i), ny = norm.getY(i), nz = norm.getZ(i);
    const l = len3(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
    N[i * 3] = nx; N[i * 3 + 1] = ny; N[i * 3 + 2] = nz;
    if (own) { U[i * 2] = own.getX(i) * s.uv[0]; U[i * 2 + 1] = own.getY(i) * (s.uv[1] ?? s.uv[0]); continue; }
    const ax = Math.abs(nx), ay = Math.abs(ny), az = Math.abs(nz);
    const [u, v] = ay >= ax && ay >= az ? [px, pz] : ax >= az ? [pz, py] : [px, py];
    U[i * 2] = u / uvTile; U[i * 2 + 1] = v / uvTile;
  }
  let I;
  if (g.index) {
    const src = g.index.array;
    I = new (n > 65535 ? Uint32Array : Uint16Array)(src.length);
    I.set(src);
  } else {
    I = new (n > 65535 ? Uint32Array : Uint16Array)(n);
    for (let i = 0; i < n; i++) I[i] = i;
  }
  if (sc[0] * sc[1] * sc[2] < 0) {
    for (let i = 0; i < I.length; i += 3) { const tmp = I[i + 1]; I[i + 1] = I[i + 2]; I[i + 2] = tmp; }
  }
  let C = null;
  if (s.colour ?? s.color) {
    const c = new Color(s.colour ?? s.color);
    C = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { C[i * 3] = c.r; C[i * 3 + 1] = c.g; C[i * 3 + 2] = c.b; }
  }
  g.dispose();
  return { P, N, U, C, I };
}

function mergeArrayParts(parts, defaultCol = '#ffffff') {
  const nonEmpty = parts.filter(p => p && p.P.length > 0 && p.I.length > 0);
  if (!nonEmpty.length) return null;
  if (nonEmpty.length === 1) return nonEmpty[0];
  let totalV = 0, totalI = 0, anyC = false;
  for (const p of nonEmpty) { totalV += p.P.length / 3; totalI += p.I.length; if (p.C) anyC = true; }
  const P = new Float32Array(totalV * 3), N = new Float32Array(totalV * 3), U = new Float32Array(totalV * 2);
  const C = anyC ? new Float32Array(totalV * 3) : null, I = new (totalV > 65535 ? Uint32Array : Uint16Array)(totalI);
  const base = anyC ? new Color(defaultCol) : null;
  let vOff = 0, iOff = 0;
  for (const p of nonEmpty) {
    const nv = p.P.length / 3;
    P.set(p.P, vOff * 3); N.set(p.N, vOff * 3); U.set(p.U, vOff * 2);
    if (C) {
      if (p.C) C.set(p.C, vOff * 3);
      else for (let i = 0; i < nv; i++) { C[(vOff + i) * 3] = base.r; C[(vOff + i) * 3 + 1] = base.g; C[(vOff + i) * 3 + 2] = base.b; }
    }
    for (let i = 0; i < p.I.length; i++) I[iOff + i] = p.I[i] + vOff;
    vOff += nv; iOff += p.I.length;
  }
  return { P, N, U, C, I };
}

/**
 * Groups mixed SDF and rigid/extruded primitives by `material_slot_id` / `slot` into per-slot plain
 * mesh arrays `{ multi: true, parts: [{ slot, P, N, U, C, I }, ...] }`.
 */
export function sculptMultiArrays(shapes, o = {}) {
  if (!Array.isArray(shapes)) throw new Error('gs.models.sculpt: multi-material sculpt expects a shapes array');
  const { blend = .08, res = 48, bounds = null, colour = '#ffffff', color, uvTile = 1, simplify = 0 } = o;
  const defaultCol = colour ?? color ?? '#ffffff';
  const buckets = new Map(), globalCuts = [];
  const bucket = key => { let b = buckets.get(key); if (!b) buckets.set(key, b = { sdf: [], cuts: [], rigids: [] }); return b; };

  for (const s of shapes) {
    const rawSlot = slotOf(s);
    if (s.cut) {
      if (isRigidOrExtrude(s)) continue;   // (rigid cutters are ignored cleanly)
      if (rawSlot === undefined || rawSlot === 'all') globalCuts.push(s);
      else bucket(rawSlot).cuts.push(s);
      continue;
    }
    const key = s.part ? (rawSlot ?? 0) + '|' + s.part : rawSlot === undefined ? 0 : rawSlot;   // (a part that moves by itself, a wheel or a lid: its own mesh)
    const b = bucket(key);
    if (isRigidOrExtrude(s)) b.rigids.push(s);
    else b.sdf.push(s);
  }

  const parts = [];
  for (const [slot, b] of buckets) {
    const slotParts = [];
    if (b.sdf.length) {
      const sdfList = [...b.sdf, ...b.cuts, ...globalCuts];
      const arr = sculptArrays(sdfList, { blend, res, bounds, colour: defaultCol, simplify });
      if (uvTile !== 1) for (let i = 0; i < arr.U.length; i++) arr.U[i] /= uvTile;   // (the same tiling as the rigid parts beside it)
      if (arr.P.length > 0 && arr.I.length > 0) slotParts.push(arr);
    }
    for (const r of b.rigids) {
      const arr = rigidOrExtrudeArrays(r, { uvTile });
      if (arr.P.length > 0 && arr.I.length > 0) slotParts.push(arr);
    }
    const merged = mergeArrayParts(slotParts, defaultCol), cut = String(slot).indexOf('|');
    if (merged) parts.push(typeof slot === 'string' && cut > 0 ? { slot: /^\d+$/.test(slot.slice(0, cut)) ? +slot.slice(0, cut) : slot.slice(0, cut), part: slot.slice(cut + 1), ...merged } : { slot, ...merged });
  }
  return { multi: true, parts };
}

/** Dispatches to sculptArrays() (plain SDF) or sculptMultiArrays() (slotted or rigid/extrude) cleanly for jobs and CPU calls. */
export const sculptAnyArrays = (shapes, o = {}) => isMultiSculpt(shapes, o) || o?.multi
  ? sculptMultiArrays(shapes, o)
  : sculptArrays(shapes, o);

// The shape tools gs.models.vehicle builds with: bodies skinned over cross-sections (a car's shell, a hull, a
// fuselage, a wing), bars between two points, wheels, and the loop a tank's track runs round. Plain three.js
// geometry and numbers, no materials and nothing of the page, so the shapes can be made and tested anywhere.
// Kit use only.
import { BufferGeometry, BufferAttribute, BoxGeometry, CylinderGeometry, SphereGeometry, TorusGeometry, LatheGeometry, Matrix4, Euler, Quaternion, Vector3, Vector2 } from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';

const M = new Matrix4(), Q = new Quaternion(), E = new Euler(), S = new Vector3(), T = new Vector3(), UP = new Vector3(0, 1, 0), D = new Vector3();
const { PI, sin, cos, sqrt, abs, min, max, hypot, atan2, floor, round } = Math;
export const lerp = (a, b, t) => a + (b - a) * t, clamp = (v, a = 0, b = 1) => v < a ? a : v > b ? b : v, smooth = (a, b, v) => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t); };

/** A line through knots [[x, y], ...] (x rising) as a function of x; soft: its corners rounded over that distance each side. */
export function line(knots, soft = 0) {
  const f = x => {
    if (x <= knots[0][0]) return knots[0][1];
    for (let i = 1; i < knots.length; i++) if (x <= knots[i][0]) { const a = knots[i - 1], b = knots[i]; return b[0] === a[0] ? b[1] : lerp(a[1], b[1], (x - a[0]) / (b[0] - a[0])); }
    return knots[knots.length - 1][1];
  };
  return soft > 0 ? x => (f(x - soft) + f(x - soft / 2) * 2 + f(x) * 2 + f(x + soft / 2) * 2 + f(x + soft)) / 8 : f;
}
/** Places along a length to cut a body at: about every `step`, and exactly at each of `at` (the edges of windows, arches...). */
export function stations(from, to, step, at = [], gap = .02) {
  const must = [from, to, ...at.filter(z => z > from && z < to)].sort((a, b) => a - b).filter((z, i, l) => i === 0 || z - l[i - 1] > 1e-5);
  const out = must.slice(), n = max(1, round((to - from) / step));
  for (let i = 1; i < n; i++) { const z = lerp(from, to, i / n); if (!must.some(q => abs(q - z) < gap)) out.push(z); }
  return out.sort((a, b) => a - b);
}

function flip(g) {   // (a mirrored shape: its triangles turned to face out again)
  for (const k of Object.keys(g.attributes)) { const at = g.attributes[k], a = at.array, n = at.itemSize; for (let i = 0; i < a.length; i += n * 3) for (let c = 0; c < n; c++) { const t = a[i + n + c]; a[i + n + c] = a[i + n * 2 + c]; a[i + n * 2 + c] = t; } }
}
const geoOf = (pos, nor) => { const g = new BufferGeometry(); g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3)); g.setAttribute('normal', new BufferAttribute(new Float32Array(nor), 3)); return g; };

/** A thing under construction: shapes added per material slot (as gs.models.prop's Build), with the vehicle tools. */
export class Shape {
  constructor() { this.slots = new Map(); }
  put(slot, g) { let l = this.slots.get(slot); if (!l) this.slots.set(slot, l = []); l.push(g); return this; }
  /** Any geometry, placed. A scale with one side negative mirrors it (the left of a pair). */
  add(slot, geo, at = [0, 0, 0], rot = [0, 0, 0], scale = [1, 1, 1]) {
    const g = geo.index ? geo.toNonIndexed() : geo.clone(), sc = typeof scale === 'number' ? [scale, scale, scale] : scale;
    for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal') g.deleteAttribute(k);
    g.morphAttributes = {}; g.clearGroups();
    M.compose(T.set(...at), Q.setFromEuler(E.set(...(rot || [0, 0, 0]))), S.set(...sc)); g.applyMatrix4(M);
    if (sc[0] * sc[1] * sc[2] < 0) flip(g);
    return this.put(slot, g);
  }
  box(slot, w, h, d, at, rot, r = 0) { return this.add(slot, r > 0 ? new RoundedBoxGeometry(w, h, d, 2, min(r, w / 2, h / 2, d / 2) * .999) : new BoxGeometry(w, h, d), at, rot); }
  cyl(slot, rt, rb, h, at, rot, seg = 16, open = false) { return this.add(slot, new CylinderGeometry(rt, rb, h, seg, 1, open), at, rot); }
  ring(slot, r, tube, at, rot = [PI / 2, 0, 0], arc = PI * 2, seg = 24) { return this.add(slot, new TorusGeometry(r, tube, 6, seg, arc), at, rot); }
  lathe(slot, pts, at, rot, seg = 20) { return this.add(slot, new LatheGeometry(pts.map(([x, y]) => new Vector2(x, y)), seg), at, rot); }
  ball(slot, r, at, scale, seg = 16) { return this.add(slot, new SphereGeometry(r, seg, max(6, seg * .6 | 0)), at, [0, 0, 0], scale); }
  /** A round bar from a to b (r2: its radius at b). */
  bar(slot, a, b, r, seg = 8, r2 = r) {
    D.set(b[0] - a[0], b[1] - a[1], b[2] - a[2]); const l = D.length(); if (l < 1e-6) return this;
    const g = new CylinderGeometry(r2, r, l, seg).toNonIndexed(); g.deleteAttribute('uv');
    M.compose(T.set((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2), Q.setFromUnitVectors(UP, D.multiplyScalar(1 / l)), S.set(1, 1, 1)); g.applyMatrix4(M);
    return this.put(slot, g);
  }
  /** A flat strip from a to b, `w` wide across `side` (a direction) and `t` thick: seams, straps, planks at an angle. */
  strip(slot, a, b, w, t, side = [0, 0, 1]) {
    D.set(b[0] - a[0], b[1] - a[1], b[2] - a[2]); const l = D.length(); if (l < 1e-6) return this;
    const y = D.clone().multiplyScalar(1 / l), z = new Vector3(...side).addScaledVector(y, -y.dot(new Vector3(...side))).normalize(), x = new Vector3().crossVectors(y, z);
    const g = new BoxGeometry(t, l, w).toNonIndexed(); g.deleteAttribute('uv');
    M.makeBasis(x, y, z).setPosition((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2); g.applyMatrix4(M);
    return this.put(slot, g);
  }
  /**
   * A skin over cross-sections. rings: [[[x, y, z], ...], ...], each a closed loop of the same number of points, in
   * order along the body. slot: one name, or (i, j) => the slot of the piece between ring i and i + 1 and point j
   * and j + 1 (null: a hole). round: a radius for each point of a ring (0: a sharp corner), which turns each point
   * into a small arc. crease (radians): edges sharper than this stay sharp, the rest shade smooth. capA, capB:
   * slots that close the first and last ring. open: the rings are lines, not loops (a panel). bend: (i, j) => how
   * far (m) the side from point j to j + 1 of ring i bows out at its middle (rings in planes of one z, going round
   * anticlockwise seen from the front, +z: out is to the right of the way round), cut into `bends` pieces (a number,
   * or one for each side): a panel with a curve across it, not a flat one. slot still names the side by j.
   */
  skin(rings, { slot = 'paint', round: rad = null, crease = .75, capA = null, capB = null, open = false, bend = null, bends = 4 } = {}) {
    let of = null;   // (with bends: which of the given points each point is, or came after)
    if (bend) {
      const L0 = rings[0].length, nb = open ? L0 - 1 : L0, cuts = j => j >= nb ? 1 : typeof bends === 'number' ? bends : bends[j] || 1; of = [];
      for (let j = 0; j < L0; j++) { of.push(j); for (let q = 1; q < cuts(j); q++) of.push(j); }
      rad = rad && (typeof rad === 'number' ? of.map((j, k) => k > 0 && of[k - 1] === j ? 0 : rad) : of.map((j, k) => k > 0 && of[k - 1] === j ? 0 : rad[j] || 0));
      rings = rings.map((r, i) => { const out = []; for (let j = 0; j < L0; j++) { out.push(r[j]); if (cuts(j) > 1) bow(out, r[j], r[(j + 1) % L0], bend(i, j), cuts(j)); } return out; });
    }
    const m = rings.length, n0 = rings[0].length, rd = j => !rad || (open && (j === 0 || j === n0 - 1)) ? 0 : typeof rad === 'number' ? rad : rad[j] || 0;
    // (a rounded point becomes three: the piece before its middle goes with the side before it, the piece after with the side after)
    const seg = []; for (let j = 0; j < n0; j++) { if (rd(j) > 0) seg.push((j + n0 - 1) % n0, j, j); else seg.push(j); }
    if (of) for (let k = 0; k < seg.length; k++) seg[k] = of[seg[k]];
    const n = seg.length, R = rad ? rings.map(r => arcs(r, rd)) : rings;
    const slotOf = typeof slot === 'function' ? slot : () => slot, cols = open ? n - 1 : n, cosC = cos(crease);
    // each piece's normal (times its size), and which way is out: away from the middle of the body
    const N = new Float32Array((m - 1) * cols * 3), C = [0, 0, 0]; let cnt = 0;
    for (const r of R) for (const p of r) { C[0] += p[0]; C[1] += p[1]; C[2] += p[2]; cnt++; }
    C[0] /= cnt; C[1] /= cnt; C[2] /= cnt;
    let out = 0;
    for (let i = 0; i < m - 1; i++) for (let j = 0; j < cols; j++) {
      const a = R[i][j], b = R[i][(j + 1) % n], c = R[i + 1][(j + 1) % n], d = R[i + 1][j], k = (i * cols + j) * 3;
      const ux = c[0] - a[0], uy = c[1] - a[1], uz = c[2] - a[2], vx = d[0] - b[0], vy = d[1] - b[1], vz = d[2] - b[2];
      const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx; N[k] = nx; N[k + 1] = ny; N[k + 2] = nz;
      out += nx * ((a[0] + c[0]) / 2 - C[0]) + ny * ((a[1] + c[1]) / 2 - C[1]) + nz * ((a[2] + c[2]) / 2 - C[2]);
    }
    const sg = out < 0 ? -1 : 1, L = new Float32Array((m - 1) * cols);
    for (let q = 0; q < L.length; q++) { const k = q * 3; N[k] *= sg; N[k + 1] *= sg; N[k + 2] *= sg; L[q] = hypot(N[k], N[k + 1], N[k + 2]); }
    const acc = new Map(), tmp = [0, 0, 0];
    // a corner's normal: its piece's own, with the neighbours round that point that are not past the crease
    const corner = (i, j, vi, vj) => {
      const k0 = (i * cols + j) * 3, l0 = L[i * cols + j]; let x = 0, y = 0, z = 0;
      for (let di = -1; di <= 0; di++) for (let dj = -1; dj <= 0; dj++) {
        const qi = vi + di; let qj = vj + dj; if (qi < 0 || qi >= m - 1) continue;
        if (open) { if (qj < 0 || qj >= cols) continue; } else qj = (qj + cols) % cols;
        const q = qi * cols + qj, l = L[q]; if (l < 1e-12) continue;
        if ((N[q * 3] * N[k0] + N[q * 3 + 1] * N[k0 + 1] + N[q * 3 + 2] * N[k0 + 2]) >= cosC * l * l0) { x += N[q * 3]; y += N[q * 3 + 1]; z += N[q * 3 + 2]; }
      }
      const l = hypot(x, y, z) || 1; tmp[0] = x / l; tmp[1] = y / l; tmp[2] = z / l; return tmp;
    };
    const tri = (o, p, np) => { o.pos.push(p[0], p[1], p[2]); o.nor.push(np[0], np[1], np[2]); };
    for (let i = 0; i < m - 1; i++) for (let j = 0; j < cols; j++) {
      if (L[i * cols + j] < 1e-12) continue;
      const s = slotOf(i, seg[j]); if (!s) continue;
      let o = acc.get(s); if (!o) acc.set(s, o = { pos: [], nor: [] });
      const j1 = (j + 1) % n, a = R[i][j], b = R[i][j1], c = R[i + 1][j1], d = R[i + 1][j];
      const na = corner(i, j, i, j).slice(), nb = corner(i, j, i, j + 1).slice(), nc = corner(i, j, i + 1, j + 1).slice(), nd = corner(i, j, i + 1, j).slice();
      const same = (p, q) => abs(p[0] - q[0]) + abs(p[1] - q[1]) + abs(p[2] - q[2]) < 1e-9;
      const put = (p, q, r, np, nq, nr) => { if (same(p, q) || same(q, r) || same(p, r)) return; if (sg > 0) { tri(o, p, np); tri(o, q, nq); tri(o, r, nr); } else { tri(o, p, np); tri(o, r, nr); tri(o, q, nq); } };
      put(a, b, c, na, nb, nc); put(a, c, d, na, nc, nd);
    }
    // the ends, closed with a fan from their middle
    for (const [s, r, other] of [[capA, R[0], R[1]], [capB, R[m - 1], R[m - 2]]]) {
      if (!s) continue;
      let o = acc.get(s); if (!o) acc.set(s, o = { pos: [], nor: [] });
      const c = [0, 0, 0], c2 = [0, 0, 0], nn = [0, 0, 0];
      for (const p of r) { c[0] += p[0] / n; c[1] += p[1] / n; c[2] += p[2] / n; } for (const p of other) { c2[0] += p[0] / n; c2[1] += p[1] / n; c2[2] += p[2] / n; }
      for (let j = 0; j < n; j++) { const p = r[j], q = r[(j + 1) % n]; nn[0] += (p[1] - q[1]) * (p[2] + q[2]); nn[1] += (p[2] - q[2]) * (p[0] + q[0]); nn[2] += (p[0] - q[0]) * (p[1] + q[1]); }
      const l = hypot(...nn) || 1; nn[0] /= l; nn[1] /= l; nn[2] /= l;
      const away = nn[0] * (c[0] - c2[0]) + nn[1] * (c[1] - c2[1]) + nn[2] * (c[2] - c2[2]) >= 0; if (!away) { nn[0] = -nn[0]; nn[1] = -nn[1]; nn[2] = -nn[2]; }
      for (let j = 0; j < n; j++) { const p = r[j], q = r[(j + 1) % n]; if (abs(p[0] - q[0]) + abs(p[1] - q[1]) + abs(p[2] - q[2]) < 1e-9) continue; tri(o, c, nn); if (away) { tri(o, p, nn); tri(o, q, nn); } else { tri(o, q, nn); tri(o, p, nn); } }
    }
    for (const [s, o] of acc) if (o.pos.length) this.put(s, geoOf(o.pos, o.nor));
    return this;
  }
  /**
   * A strip laid over a surface: rows [[a, b], ...] (two points each, in order along it), facing `out` ([x, y, z],
   * roughly away from the body): a livery's band, a row of windows. Smooth along it, as the surface under it is.
   */
  ribbon(slot, rows, out) {
    const n = rows.length; if (n < 2) return this;
    const pos = [], nor = [], N = rows.map((r, i) => {
      const p = rows[max(0, i - 1)], q = rows[min(n - 1, i + 1)];
      const u = [0, 1, 2].map(k => q[0][k] + q[1][k] - p[0][k] - p[1][k]), v = [0, 1, 2].map(k => r[0][k] - r[1][k]);
      let c = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]; if (c[0] * out[0] + c[1] * out[1] + c[2] * out[2] < 0) c = c.map(x => -x);
      const l = hypot(...c) || 1; return c.map(x => x / l);
    });
    const put = (p, nn) => { pos.push(p[0], p[1], p[2]); nor.push(nn[0], nn[1], nn[2]); };
    for (let i = 0; i < n - 1; i++) {
      const a = rows[i][0], b = rows[i][1], c = rows[i + 1][1], d = rows[i + 1][0], na = N[i], nb = N[i + 1];
      const f = [(b[1] - a[1]) * (c[2] - a[2]) - (b[2] - a[2]) * (c[1] - a[1]), (b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2]), (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])];
      if (f[0] * na[0] + f[1] * na[1] + f[2] * na[2] >= 0) { put(a, na); put(b, na); put(c, nb); put(a, na); put(c, nb); put(d, nb); }
      else { put(a, na); put(c, nb); put(b, na); put(a, na); put(d, nb); put(c, nb); }
    }
    return this.put(slot, geoOf(pos, nor));
  }
  /** The box round everything in it: `{ lo: [x, y, z], hi, w, h, l }`. */
  bounds() {
    const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
    for (const l of this.slots.values()) for (const g of l) { const a = g.attributes.position.array; for (let i = 0; i < a.length; i += 3) for (let k = 0; k < 3; k++) { const v = a[i + k]; if (v < lo[k]) lo[k] = v; if (v > hi[k]) hi[k] = v; } }
    return { lo, hi, w: hi[0] - lo[0], h: hi[1] - lo[1], l: hi[2] - lo[2] };
  }
  get tris() { let t = 0; for (const l of this.slots.values()) for (const g of l) t += g.attributes.position.count / 3; return t; }
  /** Each slot as one geometry (position and normal). */
  merged() { const out = new Map(); for (const [s, l] of this.slots) { out.set(s, l.length === 1 ? l[0] : mergeGeometries(l, false)); if (l.length > 1) for (const g of l) g.dispose(); } return out; }
}

// a ring with its rounded points each turned into a small arc of three: where it starts to turn, its middle, where it ends
/** The point a share t of the way from a to b on a side that bows out by `by` at its middle (as skin's bend: out is to the right, in x and y). */
export function bowAt(a, b, by, t) {
  const dx = b[0] - a[0], dy = b[1] - a[1], l = hypot(dx, dy) || 1, k = by * 4 * t * (1 - t);
  return [lerp(a[0], b[0], t) + dy / l * k, lerp(a[1], b[1], t) - dx / l * k, lerp(a[2], b[2], t)];
}
function bow(out, a, b, by, n) { for (let q = 1; q < n; q++) out.push(by ? bowAt(a, b, by, q / n) : [lerp(a[0], b[0], q / n), lerp(a[1], b[1], q / n), lerp(a[2], b[2], q / n)]); }
function arcs(ring, rd) {
  const n = ring.length, out = [];
  for (let j = 0; j < n; j++) {
    const p = ring[j], r = rd(j); if (!(r > 0)) { out.push(p); continue; }
    const a = ring[(j + n - 1) % n], b = ring[(j + 1) % n], la = hypot(a[0] - p[0], a[1] - p[1], a[2] - p[2]), lb = hypot(b[0] - p[0], b[1] - p[1], b[2] - p[2]);
    if (la < 1e-9 || lb < 1e-9) { out.push(p, p, p); continue; }
    const ka = min(r, la * .45) / la, kb = min(r, lb * .45) / lb;
    const A = [lerp(p[0], a[0], ka), lerp(p[1], a[1], ka), lerp(p[2], a[2], ka)], B = [lerp(p[0], b[0], kb), lerp(p[1], b[1], kb), lerp(p[2], b[2], kb)];
    out.push(A, [A[0] * .25 + p[0] * .5 + B[0] * .25, A[1] * .25 + p[1] * .5 + B[1] * .25, A[2] * .25 + p[2] * .5 + B[2] * .25], B);
  }
  return out;
}

const paint = (g, col, shade = null) => {   // a colour for every corner (shade: (x, y, z) => how bright)
  const P = g.attributes.position, c = new Float32Array(P.count * 3);
  for (let i = 0; i < P.count; i++) { const k = shade ? shade(P.getX(i), P.getY(i), P.getZ(i)) : 1; c[i * 3] = col[0] * k; c[i * 3 + 1] = col[1] * k; c[i * 3 + 2] = col[2] * k; }
  g.setAttribute('color', new BufferAttribute(c, 3)); return g;
};
const plain = g => { const o = g.index ? g.toNonIndexed() : g; for (const k of Object.keys(o.attributes)) if (k !== 'position' && k !== 'normal') o.deleteAttribute(k); return o; };
const hex = c => { const v = parseInt(c.slice(1), 16), f = x => { const s = x / 255; return s <= .04045 ? s / 12.92 : ((s + .055) / 1.055) ** 2.4; }; return [f(v >> 16 & 255), f(v >> 8 & 255), f(v & 255)]; };   // (vertex colours are linear)

// how rough and how metal each surface of a wheel is, by the row its corners carry in uv.x ((row + .5) / rows): the
// wheels' one material reads them from a table (vehicles.js wheelMat; city-cars.js reads them per corner too)
export const WHEEL_SURFACES = [[.78, 0], [.28, .85], [.5, .9], [.62, 0]];   // rubber and the plain hubs; an alloy rim; a brake disc; a tyre's wall (a little sheen)
const surf = (g, row) => { const n = g.attributes.position.count, u = new Float32Array(n * 2), x = (row + .5) / WHEEL_SURFACES.length; for (let i = 0; i < n; i++) { u[i * 2] = x; u[i * 2 + 1] = .5; } g.setAttribute('uv', new BufferAttribute(u, 2)); return g; };
// (a geometry put together from parts that carry no row: every corner the first)
const rows = g => g.attributes.uv ? g : surf(g, 0);

/**
 * A road wheel, its axle along x and its outer face towards +x, its middle at 0: a tyre and a dished hub with
 * nuts, coloured corner by corner (one material, one draw). r: radius; w: width; rim: the hub's share of the
 * radius; lugs: blocks of tread round it (0: a road tyre); dual: two tyres side by side (a lorry's back axle);
 * tyre, hub: colours. spokes: an alloy wheel instead of a dished hub (a car's): that many spokes (split: each a Y,
 * two arms at the rim), a lip, a deep barrel, a brake disc behind, a tyre with a round wall and grooves in its tread.
 */
export function wheelGeo({ r = .32, w = .2, rim = .62, lugs = 0, dual = false, nuts = 5, tyre = '#151617', hub = '#b9bdc1', seg = 24, spokes = 0, split = false } = {}) {
  if (spokes > 0 && !dual) return alloyGeo({ r, w, rim, nuts, tyre, hub, seg, spokes, split, lugs });
  const rr = r * rim, t = r - rr, parts = [], tc = hex(tyre), hc = hex(hub);
  const lathe = (pts, s = seg) => plain(new LatheGeometry(pts.map(([x, y]) => new Vector2(x, y)), s));
  const one = (hw, at) => lathe([[rr, -hw * .9], [rr + t * .4, -hw], [r - t * .22, -hw * .93], [r, -hw * .66], [r, hw * .66], [r - t * .22, hw * .93], [rr + t * .4, hw], [rr, hw * .9]]).translate(0, at, 0);
  const hw = w / 2;
  if (dual) { parts.push(paint(one(hw * .46, -hw * .52), tc), paint(one(hw * .46, hw * .52), tc)); } else parts.push(paint(one(hw, 0), tc));
  // the hub: a lip, a dish, a cap; darker in the dish (brake dust, shadow)
  const face = dual ? hw * .98 : hw * .9;
  parts.push(paint(lathe([[0, -hw * .5], [rr, -hw * .88], [rr, face], [rr * .93, face * .98], [rr * .86, face * .6], [rr * .5, face * .5], [rr * .3, face * .78], [rr * .2, face * .86], [0, face * .88]]), hc, (x, y, z) => { const q = hypot(x, z) / rr; return y < 0 ? .25 : q > .88 ? 1 : q > .4 ? .6 + q * .25 : .95; }));
  for (let i = 0; i < nuts; i++) { const a = i / nuts * PI * 2; parts.push(paint(plain(new CylinderGeometry(rr * .045, rr * .045, hw * .12, 6)).translate(cos(a) * rr * .4, face * .58, sin(a) * rr * .4), hc, () => .8)); }
  for (let i = 0; i < lugs; i++) {
    const a = i / lugs * PI * 2, side = i % 2 ? 1 : -1, g = plain(new BoxGeometry(t * .22, hw * 1.05, 2 * PI * r / lugs * .55));
    g.rotateX(side * .35).translate(r + t * .02, side * hw * .5, 0).rotateY(a); parts.push(paint(g, tc, () => .9));
  }
  const g = mergeGeometries(parts.map(rows), false); for (const p of parts) p.dispose();
  return g.rotateZ(-PI / 2);
}
// a car's alloy wheel (wheelGeo with spokes): in the lathe y runs along the axle, the outer face at +w/2
function alloyGeo({ r, w, rim, nuts, tyre, hub, seg, spokes, split, lugs }) {
  const rr = r * rim, t = r - rr, hw = w / 2, parts = [], tc = hex(tyre), hc = hex(hub), S2 = seg;
  const lathe = (pts, s = S2) => plain(new LatheGeometry(pts.map(([x, y]) => new Vector2(x, y)), s));
  // the tyre: from the bead at the rim round a wall that bulges past the rim's width, square shoulders, a flat tread with two grooves
  const rc = rr + t * .42, a = r - rc, tp = [[rr - .004, -hw * .8], [rr + t * .12, -hw * .97], [rc - t * .04, -hw]];
  for (let i = 0; i <= 10; i++) {
    const th = -PI / 2 + i / 10 * PI, c = cos(th), sn = sin(th), x = rc + a * c ** .38, y = hw * Math.sign(sn) * abs(sn) ** .3;
    const gr = abs(abs(y / hw) - .3) < .1 && c > .9 ? .006 : 0;   // (the grooves)
    tp.push([x - gr, y]);
  }
  tp.push([rc - t * .04, hw], [rr + t * .12, hw * .97], [rr - .004, hw * .8]);
  const tyreG = lathe(tp, seg);
  parts.push(surf(paint(tyreG, tc, (x, y, z) => { const q = hypot(x, z); return q > r - .012 ? .8 : q > rr + t * .2 ? 1.25 : .9; }), 3));
  // the rim: a lip round the face, the barrel going in behind it (dark: in shadow), closed at the back
  const face = hw * .9;
  parts.push(surf(paint(lathe([[rr + .006, hw * .7], [rr + .008, face], [rr * .985, face + .008], [rr * .95, face + .004], [rr * .93, face - .012], [rr * .92, -hw * .6], [rr * .3, -hw * .7], [0, -hw * .72]]), hc,
    (x, y, z) => y < face - .02 ? .12 : hypot(x, z) > rr * .96 ? 1.15 : .85), 1));
  // a brake disc behind the spokes, its bell in the middle
  parts.push(surf(paint(lathe([[rr * .25, -hw * .15], [rr * .78, -hw * .15], [rr * .78, hw * .05], [rr * .3, hw * .05]], 16), hex('#6f7377'), (x, y, z) => hypot(x, z) > rr * .45 ? 1 : .35), 2));
  // the spokes: from the hub out to the lip, dished (the hub sits further in than the rim), each a tapered bar, split as a Y at the rim
  const hubR = rr * .27, y0 = face - .035, y1 = face - .004, arc = 2 * PI / spokes;
  const spoke = (a0, w0, w1, d0, d1, rOut = rr * .935) => {   // (a box tapered from w0 wide at the hub to w1 at the rim, d deep)
    const P = [], q = (rad, wd, y, s) => { const ca = cos(a0), sa = sin(a0); return [rad * ca - s * wd / 2 * sa, y, rad * sa + s * wd / 2 * ca]; };
    const c = [q(hubR, w0, y0, -1), q(hubR, w0, y0, 1), q(rOut, w1, y1, 1), q(rOut, w1, y1, -1)], k = [q(hubR, w0, y0 - d0, -1), q(hubR, w0, y0 - d0, 1), q(rOut, w1, y1 - d1, 1), q(rOut, w1, y1 - d1, -1)];
    // (its face a little rounded: the middle line raised)
    const m0 = [(c[0][0] + c[1][0]) / 2, y0 + .006, (c[0][2] + c[1][2]) / 2], m1 = [(c[2][0] + c[3][0]) / 2, y1 + .004, (c[2][2] + c[3][2]) / 2];
    const quad = (A, B, C, D) => P.push(...A, ...B, ...C, ...A, ...C, ...D);
    quad(c[0], m0, m1, c[3]); quad(m0, c[1], c[2], m1);   // the face (its two halves)
    quad(k[1], k[0], k[3], k[2]);                       // the back
    quad(c[1], k[1], k[2], c[2]); quad(k[0], c[0], c[3], k[3]);   // the sides
    // (each triangle turned to face away from the bar's middle)
    const cx = (c[0][0] + c[2][0]) / 2, cy = (y0 + y1) / 2 - (d0 + d1) / 4, cz = (c[0][2] + c[2][2]) / 2;
    for (let i = 0; i < P.length; i += 9) {
      const ux = P[i + 3] - P[i], uy = P[i + 4] - P[i + 1], uz = P[i + 5] - P[i + 2], vx = P[i + 6] - P[i], vy = P[i + 7] - P[i + 1], vz = P[i + 8] - P[i + 2];
      const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx, mx = (P[i] + P[i + 3] + P[i + 6]) / 3 - cx, my = (P[i + 1] + P[i + 4] + P[i + 7]) / 3 - cy, mz = (P[i + 2] + P[i + 5] + P[i + 8]) / 3 - cz;
      if (nx * mx + ny * my + nz * mz < 0) for (let k = 0; k < 3; k++) { const tt = P[i + 3 + k]; P[i + 3 + k] = P[i + 6 + k]; P[i + 6 + k] = tt; }
    }
    const g = new BufferGeometry(); g.setAttribute('position', new BufferAttribute(new Float32Array(P), 3)); g.computeVertexNormals(); return g;
  };
  const wide = (2 * PI * rr * .93 / spokes) * (split ? .62 : .42);
  for (let i = 0; i < spokes; i++) {
    const a0 = i * arc;
    if (split) for (const s of [-1, 1]) parts.push(surf(paint(spoke(a0 + s * arc * .13, wide * .32, wide * .36, .05, .03), hc, (x, y, z) => .95), 1));
    else parts.push(surf(paint(spoke(a0, wide * .6, wide, .05, .03), hc, (x, y, z) => .95), 1));
  }
  // the hub's face, its cap and the nuts round it
  parts.push(surf(paint(lathe([[hubR + .004, y0 - .03], [hubR + .002, y0 + .004], [hubR * .9, y0 + .01], [hubR * .45, y0 + .008], [hubR * .4, y0 + .022], [0, y0 + .024]], 16), hc,
    (x, y, z) => hypot(x, z) < hubR * .44 ? .55 : 1), 1));
  for (let i = 0; i < nuts; i++) { const an = (i + .5) / nuts * PI * 2; parts.push(surf(paint(plain(new CylinderGeometry(hubR * .1, hubR * .1, .02, 6)).translate(cos(an) * hubR * .7, y0 + .014, sin(an) * hubR * .7), hc, () => .7), 1)); }
  for (let i = 0; i < lugs; i++) {   // (an off-road tyre's blocks of tread)
    const an = i / lugs * PI * 2, side = i % 2 ? 1 : -1, g = plain(new BoxGeometry(t * .2, hw * 1.02, 2 * PI * r / lugs * .55));
    g.rotateX(side * .35).translate(r - t * .02, side * hw * .45, 0).rotateY(an); parts.push(surf(paint(g, tc, () => .9), 3));
  }
  const g = mergeGeometries(parts, false); for (const p of parts) p.dispose();
  return g.rotateZ(-PI / 2);
}

/**
 * A railway wheelset: two flanged steel wheels on an axle, along x, its middle at 0 (the rail tops are r below).
 * gauge: between the rails' inner faces (1.435); spokes: a spoked wheel (a steam engine's) with that many;
 * dull: only the flange and the tread beside it, which the rail keeps bright, show steel; the tyre's face is as dark as the wheel (a working engine's).
 */
export function wheelsetGeo({ r = .46, gauge = 1.435, spokes = 0, axle = true, colour = '#2a2b2d', rimColour = '#8f9498', weight = 0, crank: weightAt = .5, seg = 28, dull = false } = {}) {
  const parts = [], c = hex(colour), rc = hex(rimColour), wt = .13;
  for (const sx of [-1, 1]) {
    const sub = [], lathe = pts => plain(new LatheGeometry(pts.map(([x, y]) => new Vector2(x, y)), seg));
    // (in the lathe y runs outwards from the flange at 0 to the wheel's outer face at wt)
    const tyre = lathe([[r * .86, .012], [r + .028, 0], [r + .03, .03], [r + .004, .036], [r - .002, wt], [r * .86, wt - .008]]);
    sub.push(paint(tyre, rc, dull ? (x, y, z) => hypot(x, z) > r - .01 && y < wt - .005 ? .8 : .1 : (x, y, z) => hypot(x, z) > r - .01 ? 1 : .45));
    if (spokes) {
      sub.push(paint(lathe([[0, -.01], [r * .2, -.01], [r * .2, wt + .03], [r * .09, wt + .045], [0, wt + .045]]), c));
      for (let i = 0; i < spokes; i++) { const a = (i + .5) / spokes * PI * 2, g = plain(new BoxGeometry(r * .7, wt * .5, r * .075)); g.translate(r * .53, wt * .5, 0).rotateY(a); sub.push(paint(g, c)); }
      if (weight) {   // the weight opposite the crank pin (which is towards +z)
        const g = plain(new CylinderGeometry(r * .86, r * .86, wt * .7, 12, 1, false, PI - weight / 2, weight)), P = g.attributes.position;
        for (let i = 0; i < P.count; i++) if (hypot(P.getX(i), P.getZ(i)) < 1e-6) P.setZ(i, -r * .5);
        g.translate(0, wt * .5, 0); sub.push(paint(g, c));
        sub.push(paint(plain(new CylinderGeometry(r * .07, r * .07, .1, 10)).translate(0, wt + .07, r * weightAt), rc, () => dull ? .3 : .6));   // the crank pin
      }
    } else sub.push(paint(lathe([[0, -.01], [r * .86, .012], [r * .86, wt - .008], [r * .3, wt * .55], [r * .16, wt + .02], [0, wt + .02]]), c, (x, y, z) => .7 + .3 * hypot(x, z) / r));
    const one = mergeGeometries(sub, false); for (const s of sub) s.dispose();
    // the flange's inner face at half the gauge, the wheel outside it
    one.rotateZ(-PI / 2).translate(gauge / 2 - .002, 0, 0); if (sx < 0) { one.scale(-1, 1, 1); flip(one); }
    parts.push(one);
  }
  if (axle) parts.push(paint(plain(new CylinderGeometry(.075, .075, gauge + .1, 10)).rotateZ(PI / 2), c, () => .8));
  const g = mergeGeometries(parts.map(rows), false); for (const p of parts) p.dispose();
  return g;
}

/**
 * The loop a belt takes round wheels seen from the side: circles [[z, y, r], ...] in the order it passes them,
 * turning the same way round each. Returns { length, at(s, out) } where at() gives the point [z, y] and the
 * direction [dz, dy] at s metres round the loop (any s: it wraps).
 */
export function belt(circles, step = .02) {
  const n = circles.length, tan = [];
  for (let i = 0; i < n; i++) {
    const a = circles[i], b = circles[(i + 1) % n], dz = b[0] - a[0], dy = b[1] - a[1], l = hypot(dz, dy), uz = dz / l, uy = dy / l, s = (a[2] - b[2]) / l, c = sqrt(max(0, 1 - s * s));
    const ez = s * uz + c * uy, ey = s * uy - c * uz;   // the side of the line the wheels' rims touch (to the right of the way it runs)
    tan.push({ from: [a[0] + a[2] * ez, a[1] + a[2] * ey], to: [b[0] + b[2] * ez, b[1] + b[2] * ey], ang: atan2(ey, ez) });
  }
  const pts = [];
  for (let i = 0; i < n; i++) {
    const t = tan[i], nx = tan[(i + 1) % n], b = circles[(i + 1) % n];
    pts.push(t.from, t.to);
    let da = nx.ang - t.ang; while (da < 0) da += PI * 2; while (da >= PI * 2) da -= PI * 2;   // round the wheel, the way the belt turns
    const k = max(1, Math.ceil(da * b[2] / step));
    for (let q = 1; q < k; q++) { const a = t.ang + da * q / k; pts.push([b[0] + b[2] * cos(a), b[1] + b[2] * sin(a)]); }
  }
  // evenly spaced along its length
  const cum = [0]; for (let i = 0; i < pts.length; i++) { const p = pts[i], q = pts[(i + 1) % pts.length]; cum.push(cum[i] + hypot(q[0] - p[0], q[1] - p[1])); }
  const length = cum[pts.length], m = Math.ceil(length / step), Z = new Float32Array(m + 1), Y = new Float32Array(m + 1);
  for (let k = 0, i = 0; k <= m; k++) { const s = k / m * length; while (i < pts.length - 1 && cum[i + 1] < s) i++; const p = pts[i], q = pts[(i + 1) % pts.length], f = cum[i + 1] > cum[i] ? (s - cum[i]) / (cum[i + 1] - cum[i]) : 0; Z[k] = lerp(p[0], q[0], f); Y[k] = lerp(p[1], q[1], f); }
  return {
    length,
    at(s, out = { z: 0, y: 0, dz: 0, dy: 1 }) {
      const u = ((s % length) + length) % length / length * m, k = min(m - 1, floor(u)), f = u - k, dz = Z[k + 1] - Z[k], dy = Y[k + 1] - Y[k], l = hypot(dz, dy) || 1;
      out.z = Z[k] + dz * f; out.y = Y[k] + dy * f; out.dz = dz / l; out.dy = dy / l; return out;
    },
  };
}

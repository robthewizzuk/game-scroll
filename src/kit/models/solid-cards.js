// Leaves as solid shapes. A leaf, a palm frond, a fern or a weed is drawn as a card with a picture whose see-through parts
// are cut away (alphaTest): a shader that may throw pixels away. A tiled phone chip (Adreno's LRZ, Mali's and Apple's hidden
// surface removal) can't let such a draw fill its coarse depth test, so every hidden layer of a canopy was still shaded, and
// the empty parts of each card ran the shader only to be thrown away. Our pictures are drawn in code, so each one's outline is
// known: it is traced once (marching squares where its alpha crosses the cut, the alpha test's own edge), kept simple to a
// fraction of a texel and cut into triangles; each card is then cut to that shape, its points placed where the card's own
// would put them (position, normal, colour, the sway's numbers: everything the card carries, worked out from its corners).
// What is drawn is solid: the chip's early depth test stays on, a leaf's shadow is drawn with the plain shadow shader, and the
// outline is a real edge, smoothed like any other, where a cut-out's crawled. The picture keeps its colour past the outline
// (bled out into the see-through texels), so an edge never picks up black from them, near or in the small copies far off.
// Unity calls this a sprite's tight mesh; Unreal does it for particles (cutout) and Fortnite's foliage moved to it with Nanite.
// gs.hd.HD.solidLeaves = false (SOLID_LEAVES.on, before the plants are made): the cut-out cards again, to compare.
// Kit use only (trees.js, plants.js).
import { BufferGeometry, BufferAttribute, Float32BufferAttribute, DataTexture, RGBAFormat, UnsignedByteType, LinearFilter, LinearMipmapLinearFilter, Vector2, ShapeUtils } from 'three';
import { wireOf, geosOf } from '../geo-wire.js';

// on: leaves drawn as solid shapes; levels: and drawn coarser where they're small (hd3d.js autoLod). Both for plants made from then on.
export const SOLID_LEAVES = { on: true, levels: true };

const shapes = new WeakMap(), solids = new WeakMap();

// a picture's pixels: its canvas (a CanvasTexture: row 0 at the top, v 1), or a DataTexture's numbers (row 0 at v 0)
function pixels(tex) {
  const im = tex.image;
  if (im && typeof im.getContext === 'function') { const x = im.getContext('2d', { willReadFrequently: true }); return { w: im.width, h: im.height, px: x.getImageData(0, 0, im.width, im.height).data, flip: tex.flipY !== false }; }
  if (im?.data) return { w: im.width, h: im.height, px: im.data, flip: !!tex.flipY };
  return null;
}

// ---- tracing: where the alpha crosses the cut, as closed loops in texel units (x across, y down the rows) ----
// marching squares over the texel centres, with a ring of see-through samples round the picture so every loop closes.
// Each cell lists its crossings as pairs of its edges (0 top, 1 right, 2 bottom, 3 left); a saddle is split by the cell's middle.
const CASES = [[], [3, 2], [2, 1], [3, 1], [0, 1], null, [0, 2], [0, 3], [3, 0], [0, 2], null, [0, 1], [3, 1], [2, 1], [3, 2], []];
function loops(a, w, h, cut) {
  const W = w + 2, H = h + 2, at = (i, j) => (i < 1 || j < 1 || i > w || j > h) ? 0 : a[(j - 1) * w + (i - 1)];
  // a crossing's key: the edge between two samples, horizontal (i, j)-(i+1, j) even, vertical (i, j)-(i, j+1) odd
  const pt = new Map(), link = new Map();
  const cross = (k, x0, y0, v0, x1, y1, v1) => { if (!pt.has(k)) { const t = (cut - v0) / (v1 - v0); pt.set(k, [x0 + (x1 - x0) * t, y0 + (y1 - y0) * t]); } return k; };
  const edge = (e, i, j, v) => e === 0 ? cross(2 * (j * W + i), i, j, v[0], i + 1, j, v[1]) : e === 1 ? cross(2 * (j * W + i + 1) + 1, i + 1, j, v[1], i + 1, j + 1, v[2])
    : e === 2 ? cross(2 * ((j + 1) * W + i), i, j + 1, v[3], i + 1, j + 1, v[2]) : cross(2 * (j * W + i) + 1, i, j, v[0], i, j + 1, v[3]);
  const join = (p, q) => { (link.get(p) || link.set(p, []).get(p)).push(q); (link.get(q) || link.set(q, []).get(q)).push(p); };
  for (let j = 0; j < H - 1; j++) for (let i = 0; i < W - 1; i++) {
    const v = [at(i, j), at(i + 1, j), at(i + 1, j + 1), at(i, j + 1)], c = (v[0] >= cut ? 8 : 0) | (v[1] >= cut ? 4 : 0) | (v[2] >= cut ? 2 : 0) | (v[3] >= cut ? 1 : 0);
    if (c === 0 || c === 15) continue;
    let pairs = CASES[c];
    if (!pairs) { const mid = (v[0] + v[1] + v[2] + v[3]) / 4 >= cut; pairs = c === 5 ? (mid ? [3, 0, 2, 1] : [0, 1, 3, 2]) : (mid ? [0, 1, 3, 2] : [3, 0, 2, 1]); }
    for (let k = 0; k < pairs.length; k += 2) join(edge(pairs[k], i, j, v), edge(pairs[k + 1], i, j, v));
  }
  const out = [], seen = new Set();
  for (const s of link.keys()) {
    if (seen.has(s)) continue;
    const L = []; let prev = -1, cur = s;
    while (!seen.has(cur)) { seen.add(cur); const p = pt.get(cur); L.push(p[0] - 1, p[1] - 1); const n = link.get(cur), nx = n[0] !== prev ? n[0] : n[1]; prev = cur; cur = nx; }
    if (L.length >= 6) out.push(L);
  }
  return out;
}
// a closed loop kept to within tol texels of itself (Douglas and Peucker, from the two points furthest apart)
function simplify(L, tol) {
  const n = L.length / 2; if (n < 8) return L;
  let far = 0, fd = -1; for (let i = 1; i < n; i++) { const d = (L[i * 2] - L[0]) ** 2 + (L[i * 2 + 1] - L[1]) ** 2; if (d > fd) { fd = d; far = i; } }
  const keep = new Uint8Array(n); keep[0] = keep[far] = 1; const t2 = tol * tol;
  const run = (a, b) => {   // (a to b going forward round the loop, b may wrap)
    const stack = [[a, b]];
    while (stack.length) {
      const [s, e] = stack.pop(), ax = L[(s % n) * 2], ay = L[(s % n) * 2 + 1], bx = L[(e % n) * 2], by = L[(e % n) * 2 + 1], dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy || 1e-12;
      let best = -1, bd = t2;
      for (let k = s + 1; k < e; k++) {
        const px = L[(k % n) * 2] - ax, py = L[(k % n) * 2 + 1] - ay, t = Math.max(0, Math.min(1, (px * dx + py * dy) / l2)), d = (px - dx * t) ** 2 + (py - dy * t) ** 2;
        if (d > bd) { bd = d; best = k; }
      }
      if (best >= 0) { keep[best % n] = 1; stack.push([s, best], [best, e]); }
    }
  };
  run(0, far); run(far, n);
  const o = []; for (let i = 0; i < n; i++) if (keep[i]) o.push(L[i * 2], L[i * 2 + 1]);
  return o;
}
const area = L => { let s = 0; for (let i = 0, n = L.length / 2; i < n; i++) { const j = (i + 1) % n; s += L[i * 2] * L[j * 2 + 1] - L[j * 2] * L[i * 2 + 1]; } return s / 2; };
function inside(L, x, y) {
  let c = false; for (let i = 0, n = L.length / 2, j = n - 1; i < n; j = i++) { const xi = L[i * 2], yi = L[i * 2 + 1], xj = L[j * 2], yj = L[j * 2 + 1]; if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) c = !c; }
  return c;
}

/**
 * The solid shape of a picture: where its alpha is at least `cut` (the alpha test's own edge), traced, kept to within `tol`
 * texels (keep: with the area it had before, as the alpha test drew it) and cut into triangles, in the picture's uv (0..1). mip:
 * traced from a copy 2^mip times smaller, its texels those of tol, as much of it covered as of the picture. { P: Float32Array (u, v
 * pairs), I: Uint32Array, tris, cover (the share of the picture it covers) }, kept per picture and options; null where it can't be read.
 */
export function pictureShape(tex, { cut = .5, tol = .6, least = .75, keep = false, mip = 0 } = {}) {
  const key = cut + '|' + tol + '|' + least + '|' + keep + '|' + mip; let kept = shapes.get(tex); if (kept?.[key]) return kept[key];
  const pic = pixels(tex); if (!pic) return null;
  let { w, h, px, flip } = pic, a = new Float32Array(w * h); for (let i = 0; i < w * h; i++) a[i] = px[i * 4 + 3] / 255;
  const W0 = w, H0 = h;
  // mip: traced from the picture made 2^mip times smaller (each texel the mean of those it covers, as the chip's own smaller copies are),
  // cut where it covers as much as the whole picture does (a thin part, too thin for the small copy, gives its area to what is near it:
  // leaflets a texel apart join into one shape, as they do in the small copy, and the plant doesn't thin out as an alpha test's does)
  if (mip > 0) {
    const s = 2 ** mip, w2 = Math.max(1, Math.ceil(w / s)), h2 = Math.max(1, Math.ceil(h / s)), b = new Float32Array(w2 * h2), n = new Float32Array(w2 * h2);
    let full = 0; for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const v = a[y * w + x], k = (y / s | 0) * w2 + (x / s | 0); b[k] += v; n[k]++; if (v >= cut) full++; }
    for (let k = 0; k < b.length; k++) b[k] /= n[k];
    // (the cut found by halving: the area its outlines hold, holes taken off, against the whole picture's share)
    const want = full / (w * h) * b.length, held = c => { const Ls = loops(b, w2, h2, c); return Ls.reduce((t, L, i) => t + (Ls.reduce((d, M, j) => d + (j !== i && inside(M, L[0], L[1]) ? 1 : 0), 0) % 2 ? -1 : 1) * Math.abs(area(L)), 0); };
    let lo = .02, hi = .98; for (let k = 0; k < 9; k++) { const c = (lo + hi) / 2; if (held(c) > want) lo = c; else hi = c; }
    cut = (lo + hi) / 2; a = b; w = w2; h = h2;
  }
  const all = [], was = [];
  for (const L of loops(a, w, h, cut)) {
    // (keep: a small part that a coarse outline would take down to a line, an ash's leaflet, is kept to four points at least, taken finer)
    let S = simplify(L, tol); for (let t = tol / 2; keep && S.length < 8 && t > .25 && Math.abs(area(L)) >= least; t /= 2) S = simplify(L, t);
    if (S.length >= 6 && Math.abs(area(S)) >= least) { all.push(S); was.push(Math.abs(area(L))); }
  }
  // loops inside an even number of others are outlines, the rest holes in the one just round them
  const depth = all.map((L, i) => all.reduce((d, M, j) => d + (j !== i && inside(M, L[0], L[1]) ? 1 : 0), 0));
  // keep: each loop moved out (or in) along its way out until it holds the area it had before it was made simpler. A simpler outline
  // cuts corners, and across a thin part (an ash's or a fern's leaflets) that is much of its area: a coarse level thinned the plant out
  if (keep) for (let i = 0; i < all.length; i++) {
    const L = all[i], hole = depth[i] % 2 === 1, n = L.length / 2; let per = 0;
    for (let k = 0; k < n; k++) { const j = (k + 1) % n; per += Math.hypot(L[j * 2] - L[k * 2], L[j * 2 + 1] - L[k * 2 + 1]); }
    const now = Math.abs(area(L)), d = Math.max(-tol, Math.min(tol, (hole ? now - was[i] : was[i] - now) / Math.max(per, 1e-6)));
    const out = outward(L, hole); for (let k = 0; k < n; k++) { L[k * 2] += out[k][0] * d; L[k * 2 + 1] += out[k][1] * d; }
  }
  const P = [], N = [], I = []; let covered = 0;
  for (let i = 0; i < all.length; i++) {
    if (depth[i] % 2) continue;
    const holes = all.filter((M, j) => depth[j] === depth[i] + 1 && inside(all[i], M[0], M[1])), loopsHere = [all[i], ...holes];
    const v2 = L => { const o = []; for (let k = 0; k < L.length; k += 2) o.push(new Vector2(L[k], L[k + 1])); return o; };
    const outer = v2(all[i]), hs = holes.map(v2), faces = ShapeUtils.triangulateShape(outer, hs), base = P.length / 2;
    for (const p of [outer, ...hs].flat()) P.push((p.x + .5) / w, flip ? 1 - (p.y + .5) / h : (p.y + .5) / h);
    // (each point's way out of the shape, a texel long along each edge it ends: where the leaf grows when it is small on screen)
    for (let q = 0; q < loopsHere.length; q++) for (const [nx, ny] of outward(loopsHere[q], q > 0)) N.push(nx / W0, flip ? -ny / H0 : ny / H0);
    for (const f of faces) I.push(base + f[0], base + f[1], base + f[2]);
    covered += Math.abs(area(all[i])) - holes.reduce((s, M) => s + Math.abs(area(M)), 0);
  }
  const out = { P: new Float32Array(P), N: new Float32Array(N), I: new Uint32Array(I), tris: I.length / 3, cover: covered / (w * h), alpha: { a, w, h, flip, cut } };
  // a grid over the picture listing the triangles in each cell, to find those under a card's triangle quickly
  const G = 16, cells = Array.from({ length: G * G }, () => []);
  for (let t = 0; t < out.tris; t++) {
    let u0 = 1, u1 = 0, v0 = 1, v1 = 0; for (let k = 0; k < 3; k++) { const q = out.I[t * 3 + k]; u0 = Math.min(u0, P[q * 2]); u1 = Math.max(u1, P[q * 2]); v0 = Math.min(v0, P[q * 2 + 1]); v1 = Math.max(v1, P[q * 2 + 1]); }
    for (let y = cellOf(v0, G); y <= cellOf(v1, G); y++) for (let x = cellOf(u0, G); x <= cellOf(u1, G); x++) cells[y * G + x].push(t);
  }
  out.grid = { G, cells };
  if (!kept) shapes.set(tex, kept = {}); kept[key] = out;
  return out;
}
// a loop's points' ways out of the solid (texel units, mitred: a texel out from each edge a point ends); hole: the solid is round it
function outward(L, hole) {
  const n = L.length / 2, E = [];
  for (let i = 0; i < n; i++) { const j = (i + 1) % n, dx = L[j * 2] - L[i * 2], dy = L[j * 2 + 1] - L[i * 2 + 1], l = Math.hypot(dx, dy) || 1; E.push([dy / l, -dx / l]); }
  // (which side is out: a step off the middle of the longest edge, inside the loop or not)
  let k = 0, kl = -1; for (let i = 0; i < n; i++) { const j = (i + 1) % n, l = Math.hypot(L[j * 2] - L[i * 2], L[j * 2 + 1] - L[i * 2 + 1]); if (l > kl) { kl = l; k = i; } }
  const j = (k + 1) % n, mx = (L[k * 2] + L[j * 2]) / 2 + E[k][0] * 1e-3, my = (L[k * 2 + 1] + L[j * 2 + 1]) / 2 + E[k][1] * 1e-3, sg = inside(L, mx, my) !== hole ? -1 : 1;
  const out = [];
  for (let i = 0; i < n; i++) {
    const a = E[(i + n - 1) % n], b = E[i], sx = a[0] + b[0], sy = a[1] + b[1], l = Math.hypot(sx, sy);
    if (l < 1e-6) { out.push([0, 0]); continue; }
    const c = Math.max(.5, (sx * b[0] + sy * b[1]) / l);   // (the mitre: cos of half the turn, kept to at most twice as far out)
    out.push([sg * sx / l / c, sg * sy / l / c]);
  }
  return out;
}
// a picture's alpha at uv (between texel middles, as the chip reads it)
function alphaAt(A, u, v) {
  const { a, w, h, flip } = A, x = Math.max(0, Math.min(w - 1, u * w - .5)), y = Math.max(0, Math.min(h - 1, (flip ? 1 - v : v) * h - .5));
  const x0 = Math.floor(x), y0 = Math.floor(y), x1 = Math.min(w - 1, x0 + 1), y1 = Math.min(h - 1, y0 + 1), fx = x - x0, fy = y - y0;
  return (a[y0 * w + x0] * (1 - fx) + a[y0 * w + x1] * fx) * (1 - fy) + (a[y1 * w + x0] * (1 - fx) + a[y1 * w + x1] * fx) * fy;
}
const cellOf = (u, G) => Math.max(0, Math.min(G - 1, Math.floor(u * G)));

// a polygon (flat [u, v, ...]) cut to the side of the line a->b that the triangle's third point is on (Sutherland and Hodgman)
function clipTo(poly, ax, ay, bx, by, s) {
  const out = [], n = poly.length / 2, side = (x, y) => s * ((bx - ax) * (y - ay) - (by - ay) * (x - ax));
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n, px = poly[i * 2], py = poly[i * 2 + 1], qx = poly[j * 2], qy = poly[j * 2 + 1], dp = side(px, py), dq = side(qx, qy);
    if (dp >= 0) out.push(px, py);
    if ((dp >= 0) !== (dq >= 0)) { const t = dp / (dp - dq); out.push(px + (qx - px) * t, py + (qy - py) * t); }
  }
  return out;
}

/**
 * A card mesh cut to its picture's solid shape: every triangle of `geometry` keeps the part of `shape` (pictureShape) its uvs
 * cover, each new point with all of the card's numbers worked out from its corners (positions, normals, colours, uvs, a frond's
 * numbers; whole numbers taken from the nearest corner). Points along the same card at the same place are shared. A new
 * BufferGeometry (groups kept), or null when nothing of the shape is covered or the triangle limit is exceeded.
 */
export function solidCards(geometry, shape, maxTriangles = Infinity) {
  const idx = geometry.index, U = geometry.attributes.uv; if (!U || !shape?.tris) return null;
  const names = Object.keys(geometry.attributes), A = names.map(k => geometry.attributes[k]);
  const whole = A.map(a => !a.normalized && !(a.array instanceof Float32Array || a.array instanceof Float64Array || a.array instanceof Uint16Array && a.isFloat16BufferAttribute));
  const vals = A.map(a => []), I = [], stamp = new Int32Array(shape.tris).fill(-1), { G, cells } = shape.grid, SP = shape.P, SI = shape.I;
  const n = idx ? idx.count : geometry.attributes.position.count, groups = geometry.groups.length ? geometry.groups : [{ start: 0, count: n, materialIndex: 0 }], outGroups = [];
  const vi = [0, 0, 0], uv = [0, 0, 0, 0, 0, 0], grow = [], SN = shape.N, dPu = [0, 0, 0], dPv = [0, 0, 0];
  // Weld by position AND UV, rounded as before to four places. A canopy
  // has thousands of these points. Hash numbers instead of building a
  // five-part string per corner. Check collisions against the original
  // doubles in vals before they're rounded to float attributes.
  const pos = names.indexOf('position'), tex = names.indexOf('uv'), xyz = vals[pos], st = vals[tex];
  const regular = A[pos].itemSize === 3 && !whole[pos] && U.itemSize === 2;
  // Size for two triangles per leaf, capped at 1 MiB for large or split
  // cards. Each bucket links all of its points, even on an underestimate.
  const estimate = Math.min(262144, Math.max(32, n * SP.length / 12));
  const heads = regular ? new Uint32Array(2 ** Math.ceil(Math.log2(estimate))) : null;
  const next = [], weld = regular ? null : new Map();
  const quant = x => Math.round(x * 1e4);
  const remaining = A.map((_, i) => i).filter(i => !regular || (i !== pos && i !== tex));
  // A clipped triangle has many output vertices but just three input
  // corners. Read their coordinates once, including normalized attributes.
  const corner = new Float64Array(9);
  const samples = A.map(a => new Float64Array(a.itemSize * 3));
  const put = (u, v, l0, l1, l2, gu = 0, gv = 0) => {
    const near = l0 >= l1 && l0 >= l2 ? 0 : l1 >= l2 ? 1 : 2;
    const px = corner[0] * l0 + corner[3] * l1 + corner[6] * l2;
    const py = corner[1] * l0 + corner[4] * l1 + corner[7] * l2;
    const pz = corner[2] * l0 + corner[5] * l1 + corner[8] * l2;
    const x = quant(px), y = quant(py), z = quant(pz), qu = quant(u), qv = quant(v);
    let id;
    if (regular) {
      const hash = Math.imul(x, 73856093) ^ Math.imul(y, 19349663) ^ Math.imul(z, 83492791) ^ Math.imul(qu, 49999) ^ qv;
      const key = (hash ^ (hash >>> 16)) & (heads.length - 1);
      // One-based links leave zero as the end of a chain.
      for (let i = heads[key] - 1; i >= 0; i = next[i] - 1) {
        if (quant(xyz[3 * i]) === x && quant(xyz[3 * i + 1]) === y && quant(xyz[3 * i + 2]) === z &&
            quant(st[2 * i]) === qu && quant(st[2 * i + 1]) === qv) return i;
      }
      id = next.length;
      next.push(heads[key]); heads[key] = id + 1;
      xyz.push(px, py, pz); st.push(u, v);
    } else {
      const key = x + ',' + y + ',' + z + ',' + qu + ',' + qv;
      const i = weld.get(key); if (i !== undefined) return i;
      id = weld.size; weld.set(key, id);
    }
    for (let j = 0; j < remaining.length; j++) {
      const k = remaining[j];
      const a = A[k], out = vals[k], s = a.itemSize, sample = samples[k];
      for (let c = 0; c < s; c++) {
        if (whole[k]) { out.push(sample[near * s + c]); continue; }
        out.push(sample[c] * l0 + sample[s + c] * l1 + sample[2 * s + c] * l2);
      }
      if (names[k] === 'normal') { const o = out.length - 3, l = Math.hypot(out[o], out[o + 1], out[o + 2]) || 1; out[o] /= l; out[o + 1] /= l; out[o + 2] /= l; }
      if (names[k] === 'uv') { out[out.length - 2] = u; out[out.length - 1] = v; }
    }
    // (lkGrow: where a texel out of the shape lies from this point, in the card's own metres: the looks grow small leaves by it)
    grow.push(dPu[0] * gu + dPv[0] * gv, dPu[1] * gu + dPv[1] * gv, dPu[2] * gu + dPv[2] * gv);
    return id;
  };
  // the uv fence of the quad that triangle t (corners vi, uvs a b c) and the next one make, in this one's turn, or null
  const POS = geometry.attributes.position, ext = (a, c, l) => a.getComponent(vi[0], c) * l[0] + a.getComponent(vi[1], c) * l[1] + a.getComponent(vi[2], c) * l[2];
  function quadWith(t, ax, ay, bx, by, cx, cy, s, bar) {
    const w = [idx.getX(t + 3), idx.getX(t + 4), idx.getX(t + 5)], far = w.filter(q => !vi.includes(q));
    if (far.length !== 1) return null;
    const d = far[0], du = U.getX(d), dv = U.getY(d), l = bar(du, dv);
    // (the edge they share, and the far corner on its other side)
    let e = -1; for (let k = 0; k < 3; k++) if (w.includes(vi[k]) && w.includes(vi[(k + 1) % 3])) e = k;
    if (e < 0) return null;
    const q = [ax, ay, bx, by, cx, cy]; q.splice(e * 2 + 2, 0, du, dv);
    for (let k = 0; k < 4; k++) { const j = (k + 1) % 4, m = (k + 2) % 4; if (s * ((q[j * 2] - q[k * 2]) * (q[m * 2 + 1] - q[k * 2 + 1]) - (q[j * 2 + 1] - q[k * 2 + 1]) * (q[m * 2] - q[k * 2])) <= 1e-12) return null; }
    // (everything at the far corner as this triangle's corners carry it there: one flat card, so the cut points need no other)
    const size = Math.max(Math.hypot(POS.getX(vi[1]) - POS.getX(vi[0]), POS.getY(vi[1]) - POS.getY(vi[0]), POS.getZ(vi[1]) - POS.getZ(vi[0])), 1e-6);
    for (let k = 0; k < A.length; k++) {
      const a = A[k];
      for (let c = 0; c < a.itemSize; c++) {
        const got = a.getComponent(d, c);
        if (whole[k]) { if (got !== a.getComponent(vi[0], c) || got !== a.getComponent(vi[1], c) || got !== a.getComponent(vi[2], c)) return null; continue; }
        if (Math.abs(ext(a, c, l) - got) > (a === POS ? size * 1e-4 : 1e-3)) return null;
      }
    }
    return q;
  }
  // A canopy repeats the same picture across many different leaf positions.
  // Reuse only the UV clipping and interpolation weights. put() still welds
  // vertices and interpolates each card's own attributes and growth vectors.
  const cuts = new Map();
  let pointsLeft = 8192;
  const emit = ids => {
    for (let k = 1; k < ids.length - 1; k++) if (ids[0] !== ids[k] && ids[k] !== ids[k + 1] && ids[0] !== ids[k + 1]) I.push(ids[0], ids[k], ids[k + 1]);
  };
  for (const gr of groups) {
    const start = I.length;
    const end = Math.min(n, gr.start + gr.count);
    for (let t = gr.start; t < end - 2; t += 3) {
      if (I.length / 3 > maxTriangles) return null;
      for (let k = 0; k < 3; k++) { vi[k] = idx ? idx.getX(t + k) : t + k; uv[k * 2] = U.getX(vi[k]); uv[k * 2 + 1] = U.getY(vi[k]); }
      for (let k = 0; k < 3; k++) {
        corner[3 * k] = POS.getX(vi[k]); corner[3 * k + 1] = POS.getY(vi[k]); corner[3 * k + 2] = POS.getZ(vi[k]);
      }
      for (let j = 0; j < remaining.length; j++) {
        const k = remaining[j], a = A[k], s = a.itemSize, sample = samples[k];
        for (let c = 0; c < s; c++) {
          sample[c] = a.getComponent(vi[0], c); sample[s + c] = a.getComponent(vi[1], c); sample[2 * s + c] = a.getComponent(vi[2], c);
        }
      }
      const [ax, ay, bx, by, cx, cy] = uv, D = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
      // (a card whose picture is one spot or a line, as a stalk is drawn: kept whole where the picture is solid all along it, else left out)
      if (Math.abs(D) < 1e-12) {
        if ([[ax, ay], [bx, by], [cx, cy], [(ax + bx + cx) / 3, (ay + by + cy) / 3]].every(([u, v]) => alphaAt(shape.alpha, u, v) >= shape.alpha.cut)) {
          dPu.fill(0); dPv.fill(0); const ids = [0, 1, 2].map(k => put(uv[k * 2], uv[k * 2 + 1], +(k === 0), +(k === 1), +(k === 2)));
          if (ids[0] !== ids[1] && ids[1] !== ids[2] && ids[0] !== ids[2]) I.push(...ids);
        }
        continue;
      }
      { const P = geometry.attributes.position, du1 = bx - ax, dv1 = by - ay, du2 = cx - ax, dv2 = cy - ay;
        for (let c = 0; c < 3; c++) { const e1 = P.getComponent(vi[1], c) - P.getComponent(vi[0], c), e2 = P.getComponent(vi[2], c) - P.getComponent(vi[0], c); dPu[c] = (e1 * dv2 - e2 * dv1) / D; dPv[c] = (e2 * du1 - e1 * du2) / D; } }
      const s = D > 0 ? 1 : -1, bar = (x, y) => { const l1 = ((x - ax) * (cy - ay) - (y - ay) * (cx - ax)) / D, l2 = ((bx - ax) * (y - ay) - (by - ay) * (x - ax)) / D; return [1 - l1 - l2, l1, l2]; };
      // (a card drawn as two triangles of one flat quad: cut as the quad, so the shape isn't split again along its middle; the
      // next triangle joins when it shares an edge, turns the same way, and its far corner carries what this one's corners say there)
      const edge = idx && t + 5 < end ? quadWith(t, ax, ay, bx, by, cx, cy, s, bar) : null;
      if (edge) t += 3;
      const fence = edge || [ax, ay, bx, by, cx, cy];
      // Include the original triangle: the same quad can have a different diagonal.
      const key = edge ? uv.join(',') + '/' + edge.join(',') : uv.join(',');
      const cached = cuts.get(key);
      if (cached) {
        // The outline triangles share most corners. Transform each unique
        // point only once per leaf. Keep the mesh-wide weld inside put() so
        // adjacent cards still share vertices at the same position and UV.
        const { points, indices, ids } = cached;
        for (let i = 0; i < points.length; i++) {
          const p = points[i];
          ids[i] = put(p[0], p[1], p[2], p[3], p[4], p[5], p[6]);
        }
        for (let i = 0; i < indices.length; i += 3) {
          const a = ids[indices[i]], b = ids[indices[i + 1]], c = ids[indices[i + 2]];
          if (a !== b && b !== c && a !== c) I.push(a, b, c);
        }
        continue;
      }
      // Irregular plant meshes may have a different UV triangle on every face.
      let cut = cuts.size < 32 && pointsLeft > 0 ? { points: [], indices: [], ids: [] } : null;
      const corners = cut && new Map();
      if (cut) cuts.set(key, cut);
      let u0 = 1, u1 = 0, v0 = 1, v1 = 0; for (let k = 0; k < fence.length; k += 2) { u0 = Math.min(u0, fence[k]); u1 = Math.max(u1, fence[k]); v0 = Math.min(v0, fence[k + 1]); v1 = Math.max(v1, fence[k + 1]); }
      if (u1 < 0 || u0 > 1 || v1 < 0 || v0 > 1) continue;
      for (let y = cellOf(v0, G); y <= cellOf(v1, G); y++) for (let x = cellOf(u0, G); x <= cellOf(u1, G); x++) for (const st of cells[y * G + x]) {
        if (stamp[st] === t) continue; stamp[st] = t;
        let p0 = SI[st * 3], p1 = SI[st * 3 + 1], p2 = SI[st * 3 + 2];
        const tu0 = Math.min(SP[p0 * 2], SP[p1 * 2], SP[p2 * 2]), tu1 = Math.max(SP[p0 * 2], SP[p1 * 2], SP[p2 * 2]), tv0 = Math.min(SP[p0 * 2 + 1], SP[p1 * 2 + 1], SP[p2 * 2 + 1]), tv1 = Math.max(SP[p0 * 2 + 1], SP[p1 * 2 + 1], SP[p2 * 2 + 1]);
        if (tu1 < u0 || tu0 > u1 || tv1 < v0 || tv0 > v1) continue;
        // (the shape's triangle turned the card's way round, so the cut pieces face as the card does)
        const sd = (SP[p1 * 2] - SP[p0 * 2]) * (SP[p2 * 2 + 1] - SP[p0 * 2 + 1]) - (SP[p1 * 2 + 1] - SP[p0 * 2 + 1]) * (SP[p2 * 2] - SP[p0 * 2]);
        if (sd * s < 0) { const q = p1; p1 = p2; p2 = q; }
        let poly = [SP[p0 * 2], SP[p0 * 2 + 1], SP[p1 * 2], SP[p1 * 2 + 1], SP[p2 * 2], SP[p2 * 2 + 1]];
        const nf = fence.length / 2, onSide = (x, y, k) => { const j = (k + 1) % nf; return s * ((fence[j * 2] - fence[k * 2]) * (y - fence[k * 2 + 1]) - (fence[j * 2 + 1] - fence[k * 2 + 1]) * (x - fence[k * 2])) >= -1e-12; };
        const all = [0, 2, 4].every(q => { for (let k = 0; k < nf; k++) if (!onSide(poly[q], poly[q + 1], k)) return false; return true; });
        if (!all) for (let k = 0; k < nf && poly.length >= 6; k++) { const j = (k + 1) % nf; poly = clipTo(poly, fence[k * 2], fence[k * 2 + 1], fence[j * 2], fence[j * 2 + 1], s); }
        if (poly.length < 6 || Math.abs(area(poly)) < 1e-10) continue;
        // (each point's way out, from the shape's triangle it lies in)
        const q0u = SP[p0 * 2], q0v = SP[p0 * 2 + 1], e1u = SP[p1 * 2] - q0u, e1v = SP[p1 * 2 + 1] - q0v, e2u = SP[p2 * 2] - q0u, e2v = SP[p2 * 2 + 1] - q0v, sd2 = (e1u * e2v - e1v * e2u) || 1e-12;
        if (cut && (pointsLeft -= poly.length / 2) < 0) { cuts.delete(key); cut = null; }
        const polygon = cut ? [] : null;
        const ids = []; for (let k = 0; k < poly.length; k += 2) {
          const l = bar(poly[k], poly[k + 1]), pu = poly[k] - q0u, pv = poly[k + 1] - q0v, m1 = (pu * e2v - pv * e2u) / sd2, m2 = (e1u * pv - e1v * pu) / sd2, m0 = 1 - m1 - m2;
          const gu = SN[p0 * 2] * m0 + SN[p1 * 2] * m1 + SN[p2 * 2] * m2, gv = SN[p0 * 2 + 1] * m0 + SN[p1 * 2 + 1] * m1 + SN[p2 * 2 + 1] * m2;
          if (polygon) {
            // Exact UV, never the rounded weld key. Two nearly coincident
            // points on this card may separate on a larger copy.
            const point = poly[k] + ',' + poly[k + 1];
            let index = corners.get(point);
            if (index === undefined) {
              index = cut.points.length;
              corners.set(point, index);
              cut.points.push([poly[k], poly[k + 1], l[0], l[1], l[2], gu, gv]);
            }
            polygon.push(index);
          }
          ids.push(put(poly[k], poly[k + 1], l[0], l[1], l[2], gu, gv));
        }
        if (cut) for (let j = 2; j < polygon.length; j++) cut.indices.push(polygon[0], polygon[j - 1], polygon[j]);
        emit(ids);
      }
    }
    outGroups.push({ start, count: I.length - start, materialIndex: gr.materialIndex });
  }
  if (!I.length || I.length / 3 > maxTriangles) return null;
  const g = new BufferGeometry(), nv = regular ? next.length : weld.size;
  for (let k = 0; k < A.length; k++) {
    const a = A[k];
    g.setAttribute(names[k], whole[k] ? new BufferAttribute(new a.array.constructor(vals[k]), a.itemSize) : new Float32BufferAttribute(vals[k], a.itemSize));
  }
  g.setAttribute('lkGrow', new Float32BufferAttribute(grow, 3));
  g.setIndex(nv > 65535 ? new BufferAttribute(new Uint32Array(I), 1) : new BufferAttribute(new Uint16Array(I), 1));
  if (geometry.groups.length) for (const gr of outGroups) g.addGroup(gr.start, gr.count, gr.materialIndex);
  g.computeBoundingBox(); g.computeBoundingSphere(); g.name = (geometry.name || 'cards') + ' (solid)';
  g.userData.solidFrom = { tris: n / 3, made: I.length / 3 };
  return g;
}

/**
 * The picture for solid leaves: its colour carried out past the outline into the see-through texels (nearest first), and
 * whole (alpha 1), so a solid edge, and the small copies the chip makes for far off, never take in the black that a
 * see-through texel holds. keepAlpha: the same colour with the picture's own alpha, for leaves that stay cut-outs (a canvas
 * keeps no colour where it is see-through, so the small copies of its picture went dark at the edges, and a tree darker the
 * further off it stood). A DataTexture with the picture's settings, kept per picture.
 */
export function solidPicture(tex, keepAlpha = false) {
  const t = solids.get(tex)?.[keepAlpha ? 'cut' : 'solid']; if (t) return t;
  const pic = pixels(tex); if (!pic) return tex;
  const { w, h, px, flip } = pic, n = w * h, rgb = new Float32Array(n * 3), has = new Uint8Array(n);
  let front = [];
  for (let i = 0; i < n; i++) if (px[i * 4 + 3] >= 8) { has[i] = 1; rgb[i * 3] = px[i * 4]; rgb[i * 3 + 1] = px[i * 4 + 1]; rgb[i * 3 + 2] = px[i * 4 + 2]; front.push(i); }
  // (out a ring at a time: each empty texel takes the mean of its filled neighbours)
  while (front.length) {
    const next = [], add = new Map();
    for (const i of front) {
      const x = i % w, y = (i / w) | 0;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]]) {
        const X = x + dx, Y = y + dy; if (X < 0 || Y < 0 || X >= w || Y >= h) continue; const j = Y * w + X; if (has[j]) continue;
        let s = add.get(j); if (!s) { add.set(j, s = [0, 0, 0, 0]); next.push(j); } s[0] += rgb[i * 3]; s[1] += rgb[i * 3 + 1]; s[2] += rgb[i * 3 + 2]; s[3]++;
      }
    }
    for (const [j, s] of add) { has[j] = 1; rgb[j * 3] = s[0] / s[3]; rgb[j * 3 + 1] = s[1] / s[3]; rgb[j * 3 + 2] = s[2] / s[3]; }
    front = next;
  }
  // (a DataTexture's row 0 is v 0 unless it is flipped: a canvas's row 0 is its top, v 1)
  const out = new Uint8Array(n * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x, o = ((flip ? h - 1 - y : y) * w + x) * 4;
    out[o] = rgb[i * 3]; out[o + 1] = rgb[i * 3 + 1]; out[o + 2] = rgb[i * 3 + 2]; out[o + 3] = keepAlpha ? px[i * 4 + 3] : 255;
  }
  return keepPicture(tex, keepAlpha, out);
}
function keepPicture(tex, keepAlpha, out) {
  const key = keepAlpha ? 'cut' : 'solid';
  let kept = solids.get(tex); if (!kept) solids.set(tex, kept = {});
  if (kept[key]) return kept[key];
  const t = new DataTexture(out, tex.image.width, tex.image.height, RGBAFormat, UnsignedByteType);
  Object.assign(t, { colorSpace: tex.colorSpace, wrapS: tex.wrapS, wrapT: tex.wrapT, magFilter: LinearFilter, minFilter: LinearMipmapLinearFilter, anisotropy: tex.anisotropy, generateMipmaps: true, name: (tex.name || 'leaf') + (keepAlpha ? ' (bled)' : ' (solid)') });
  t.userData = { ...tex.userData }; t.needsUpdate = true;
  kept[key] = t;
  return t;
}

// How finely each picture's shape follows its outline, in its texels (null: it stays a cut-out). A leaf of a grown tree is
// one of thousands, a few tens of pixels across where it is drawn whole: a few texels out is under a pixel on screen. The
// needle pictures (pine, a cypress's spray, hanging moss) stay cut-outs: each needle would be triangles of its own, fifty to
// four hundred a card (the triangles would cost more than the hidden layers they save).
export const DETAIL = { oak: 5, ash: 5, aspen: 3, pine: null, frond: 1.2, fan: 1.5, paddle: 1, fern: 1.5, spray: null, heart: 1, blade: 1, petals: 1, ivy: 2, moss: null, pad: 1, weed: 1 };
/**
 * Leaf cards as solid shapes (solidCards), for picture `pic` (a DETAIL name) drawn from texture `tex`: level 0 for the tree
 * drawn whole, 1, 2... for its simpler copies further off (each three times as coarse). null where the picture stays a
 * cut-out or SOLID_LEAVES is off: draw the cards. solidFrom(new geometry) says what it was cut from.
 */
export function solidify(geometry, tex, pic, level = 0, deferLevels = false) {
  if (!SOLID_LEAVES.on || DETAIL[pic] == null || !tex) return null;
  if (level === 0 && ahead.has(geometry)) {
    const entry = ahead.get(geometry);
    ahead.delete(geometry);
    if (entry.g && entry.tex === tex && entry.pic === pic && SOLID_LEAVES.levels) {
      if (!deferLevels) solidLevels(entry.g);
      return entry.g;
    }
  }
  const shape = pictureShape(tex, { tol: DETAIL[pic] * 3 ** level, keep: true }), g = shape && solidCards(geometry, shape);
  if (!g) return null;
  FROM.set(g, { cards: geometry, tex, pic, level });
  // City props ask for only the levels before their first thinned copy.
  // Other trees prepare all their levels before hd3d.autoLod sees them.
  if (level === 0 && SOLID_LEAVES.levels) {
    const state = levelsOf(g, geometry, tex, pic);
    if (state) LEVELS.set(g, state);
    if (!deferLevels) solidLevels(g);
  }
  return g;
}
const FROM = new WeakMap(), LEVELS = new WeakMap();

// A city knows its first trees while people and cars are still being made.
// Send the small uncut cards and the actual canvas pixels. Never transfer
// the originals: if Play catches up, solidify can still cut them immediately.
const ahead = new WeakMap();
export function prepareSolid(cards, tex, pic, before, run, thinned) {
  if (!SOLID_LEAVES.on || !SOLID_LEAVES.levels || DETAIL[pic] == null || ahead.has(cards)) return;
  const image = pixels(tex); if (!image) return;
  const entry = { tex, pic }, copies = thinned?.() || [];
  ahead.set(cards, entry);
  return run('foliage', { cards: wireOf([cards, ...copies]), image, pic, before }).then(r => {
    if (!r || ahead.get(cards) !== entry) return;
    const [g, ...others] = geosOf(r.meshes);
    FROM.set(g, { cards, tex, pic, level: 0 });
    if (r.state) {
      r.state.out[0].g = g;
      others.forEach((copy, i) => {
        copy.boundingSphere = g.boundingSphere; copy.boundingBox = g.boundingBox;
        copy.userData.gsLodOf = g;
        FROM.set(copy, { cards, tex, pic, level: i + 1 });
        r.state.out[i + 1].g = copy;
      });
      LEVELS.set(g, r.state);
    }
    keepPicture(tex, false, r.colour);
    entry.g = g;
    if (r.copies) return { g, copies: geosOf(r.copies) };
  }).catch(() => { ahead.delete(cards); });
}
// Worker side. Restore shared object references on receipt rather than
// cloning the full tree again in every level's userData.
export function cutFoliage({ cards, image, pic, before }) {
  const tex = { image: { data: image.px, width: image.w, height: image.h }, flipY: image.flip };
  const [full, ...thinned] = geosOf(cards);
  const g = solidify(full, tex, pic, 0, true);
  if (!g) return null;
  solidRungs(g, { before });
  const state = LEVELS.get(g), meshes = wireOf(state ? state.out.map(v => v.g) : [g]);
  for (const mesh of meshes.geos) mesh.ud = { solidFrom: mesh.ud.solidFrom };
  const meta = state && { ...state, out: state.out.map(({ g, ...info }) => info) };
  const copies = thinned.length ? wireOf(thinned.map((c, i) => solidify(c, tex, pic, i + 1))) : null;
  return { meshes, state: meta, colour: solidPicture(tex).image.data, copies };
}
/** What solid leaves were cut from ({ cards, tex, pic, level }; null: not solid leaves): to make simpler copies of the cards, and cut those. */
export const solidFrom = g => FROM.get(g) || null;

// How many pixels a solid leaf's outline may be out by before a coarser level is drawn. A cut-out's own outline crawled by about a
// pixel or two as it went in and out of its texels; the solid one also grows out where it is small (lkGrow), which holds its size as
// it is drawn coarser.
export const LEAF_PX = 2;
// The coarser levels: the picture made 4, 6, 8, 11 and 16 times smaller (pictureShape mip 2 to 4), its outline kept to within MIP_TOL of the
// smaller picture's texels. A level is drawn where its texels are under a pixel: where the cut-out it replaces was itself drawn from
// the chip's copy of its picture that small, or smaller, so it is the shape the cut-out showed there (and its outline is within
// LEAF_PX of it). Twice as small (mip 1) was tried: it cut the leaves into as many triangles as the picture whole.
const MIPS = [2, 2.5, 3, 3.5, 4], MIP_TOL = 2, COVER = .06;
// Coarser levels of leaves drawn whole (solidify level 0): [{ g, err (metres, as made: how far its outline may be off), tris, cover }],
// level 0 first; null when no coarser level is simpler. Each level's points are its own (not the whole tree's), so it is a mesh of its own.
function levelsOf(g0, cards, tex, pic) {
  // (a texel of the leaves' picture in metres, as the cards hold it: the middle of their triangles' sizes over the texels they show)
  const P = cards.attributes.position, U = cards.attributes.uv, X = cards.index, least = (X ? X.count : P.count) / 3, img = tex.image, L = [];
  if (!U || !img) return null;
  const at = i => X ? X.getX(i) : i, e1 = [0, 0, 0], e2 = [0, 0, 0];
  for (let t = 0, step = Math.max(1, Math.floor(least / 256)); t < least; t += step) {
    const a = at(t * 3), b = at(t * 3 + 1), c = at(t * 3 + 2);
    for (let k = 0; k < 3; k++) { e1[k] = P.getComponent(b, k) - P.getComponent(a, k); e2[k] = P.getComponent(c, k) - P.getComponent(a, k); }
    const world = Math.hypot(e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]);
    const texels = Math.abs((U.getX(b) - U.getX(a)) * (U.getY(c) - U.getY(a)) - (U.getX(c) - U.getX(a)) * (U.getY(b) - U.getY(a))) * img.width * img.height;
    if (texels > 1e-6 && world > 0) L.push(Math.sqrt(world / texels));
  }
  if (!L.length) return null;
  L.sort((a, b) => a - b); const texel = L[L.length >> 1];
  const out = [{ g: g0, err: DETAIL[pic] * texel, tris: g0.index.count / 3 }];
  const cover0 = pictureShape(tex, { tol: DETAIL[pic], keep: true }).cover;
  return { texel, least, cover0, out, next: 0 };
}
// The errors increase with mip. Remember the first untried one in case the
// same cached tree is used later at a greater distance or outside a city.
function extendLevels(g0, state, k, before) {
  const { cards, tex, pic } = FROM.get(g0), { texel, least, cover0, out } = state;
  while (state.next < MIPS.length) {
    const mip = MIPS[state.next], err = MIP_TOL * 2 ** mip * texel;
    if (err * k / LEAF_PX >= before) break;
    state.next++;
    // (one that covers less than the leaf by more than COVER, its thin parts gone, would thin the plant out, which its outline's
    // error alone doesn't say; one barely simpler than the level before isn't worth a switch)
    const shape = pictureShape(tex, { tol: MIP_TOL, keep: true, mip });
    if (!(shape?.cover >= cover0 * (1 - COVER))) continue;
    // Stop cutting as soon as the candidate cannot meet the same 20% saving.
    const g = solidCards(cards, shape, out.at(-1).tris * .8);
    if (!g) continue;
    g.boundingSphere = g0.boundingSphere; g.boundingBox = g0.boundingBox; g.name = g0.name + ' level ' + out.length; g.userData.gsLodOf = g0;
    FROM.set(g, { cards, tex, pic, level: out.length });
    out.push({ g, err, tris: g.index.count / 3, cover: shape.cover / cover0 });
    if (g.index.count / 3 <= least) state.next = MIPS.length;   // nothing simpler than the cards themselves
  }
}
/**
 * Solid leaves' levels for hd3d.js autoLod: undefined when g is not solid leaves (other meshes get the simplifier's levels), null for
 * solid leaves with none of their own (a coarser level already, the city's copies), else [{ g, err, tris }] level 0 first.
 */
export function solidLevels(g) {
  const state = LEVELS.get(g);
  if (!state) return FROM.has(g) ? null : undefined;
  if (state.next < MIPS.length) extendLevels(g, state, 1, Infinity);
  return state.out.length > 1 ? state.out : null;
}
/**
 * Solid leaves' coarser levels as distances, for sets of copies (gs.props, whose levels go by distance, not by size on the screen):
 * [[metres, geometry]], where each is drawn in a picture `h` pixels high with a camera `fov` degrees high; [] when g has none.
 */
export function solidRungs(g, { h = 720, fov = 50, before = Infinity } = {}) {
  const state = LEVELS.get(g);
  if (!state) return [];
  const k = h / (2 * Math.tan(fov * Math.PI / 360));
  extendLevels(g, state, k, before);
  return state.out.slice(1).map(v => [v.err * k / LEAF_PX, v.g]).filter(([d]) => d < before);
}

// The city builds these distances once for the reference picture above.
// Only the leaf outline changes here. Keep every branch, the number of
// leaves and the later, hand-placed distances where the canopy thins.
const referenceK = 720 / (2 * Math.tan(50 * Math.PI / 360));
export function fitSolidRungs(set, k) {
  const r = set.userData.gsLeafRungs;
  const scale = k > 0 ? Math.min(1, k / referenceK) : 1;
  if (Math.abs(scale - r.scale) <= r.scale * .03) return;
  r.scale = scale;
  for (let i = 0; i < r.distances.length; i++) set.updateLOD(i + 1, r.distances[i] * scale);
}

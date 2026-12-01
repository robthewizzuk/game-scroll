// The near level of a sculpted piece: about a quarter of the close level's triangles, with the close level's finer surface (a cloth's
// creases, a curl's turns) baked into a normal picture of its own, so the near level is lit as the close one is. Made where the piece is
// sculpted (a worker), from the piece's own close mesh, and kept with it on the phone: no picture file, and no work on the main thread.
//
// How. The close triangles are thinned (meshoptimizer) with what must keep every point locked (a face, an eye, a button). The thinned
// triangles are laid out flat in charts, each seen straight along one of the six axes and grown only while it does not fold over itself,
// and the charts are packed into one square picture. Each texel's point on a thinned triangle looks along its normal for the close surface
// (a grid of the close triangles) and keeps that surface's normal there, written in the frame a shader can make for itself from how the
// place and the chart change across a pixel (no tangents kept: Schüler's cotangent frame, divided by the triangle's facing so that a chart
// seen the other way round, or a mirrored copy of the piece, reads the same). What is round the charts is filled from their edges, so the
// smaller pictures the chip makes of it (mipmaps) do not darken their edges.
// Four bytes a texel: the normal's first two numbers in that frame (the third is what makes it one long); then how much darker or lighter
// the close surface is shaded there than the near one (shade: a point's own darkening in its colour, by how shut in it is: the near level's
// points are fewer, and their shade between them had run as long dark streaks down a head of hair, where the close one's grooves are fine);
// the fourth is not used. A 512 picture is a megabyte and a third, mipmaps and all.
// Shader side: hd3d-gpu.js bakedN and bakedShade. Kit use only (human-shapes.js finish).
import { thin } from './field.js';

const sqrt = Math.sqrt, abs = Math.abs, mx = Math.max, mn = Math.min, fl = Math.floor, ce = Math.ceil;

/** How many sides a picture may have (in texels), from the smallest. */
export const SIDES = [64, 128, 256, 512];
/** The third number of a texel: 128 + SHADE * log2(the close surface's shade / the near one's), so 0.16 to 6 times (hd3d-gpu.js bakedShade). */
export const SHADE = 48;

/**
 * The near level of a piece. I: its close triangles (into points P, float, three a point), N: its unit normals (float), C: three numbers a
 * point the thinning keeps apart (a slot's colour). Options: lock (one number a point, 1: kept with all its triangles), shade (one number a
 * point: how much its colour is darkened, 1 none: baked as the third number), keep (the share of
 * the free triangles to aim for), error (how far the surface may move, metres), texel (metres a texel at finest), coarse (at coarsest: the
 * picture is the smallest that holds it at that, with texels as fine as that one holds; none over `most` texels a side), gutter (texels round each chart), least (the most of the close triangles worth it: more and there is no near level).
 * Returns null, or { src (the piece's point each near point is), I (the near triangles, into the near points), uv (two numbers a near point,
 * 0..1 across the picture), size (texels a side), map (four bytes a texel: the normal in its frame, x and y, 128 none; the shade, SHADE; 128), texel, tris }.
 */
export function bakeNear(I, P, N, C, { lock = null, shade = null, keep = .25, error = .004, texel = .003, coarse = texel * 1.5, gutter = 3, most = 1024, least = .7 } = {}) {
  const n = P.length / 3, nt = I.length / 3;
  if (!nt) return null;
  // ---- thin: the locked points stay where they are with all their triangles; the rest down to `keep` of them
  let locked = 0;
  if (lock) for (let t = 0; t < I.length; t += 3) if (lock[I[t]] && lock[I[t + 1]] && lock[I[t + 2]]) locked++;
  const want = locked + (nt - locked) * keep, J = thin(I, P, N, C, want / nt, error, lock);
  const mt = J.length / 3;
  if (J === I || mt > nt * least) return null;
  // ---- charts: each thinned triangle seen along the axis it most faces; grown over its neighbours seen the same way while none folds over another
  const area = new Float32Array(mt), axis = new Uint8Array(mt), chart = new Int32Array(mt).fill(-1), FN = new Float32Array(mt * 3), free = new Uint8Array(mt);
  for (let t = 0; t < mt; t++) {
    const a = J[t * 3], b = J[t * 3 + 1], c = J[t * 3 + 2];
    free[t] = lock && lock[a] && lock[b] && lock[c] ? 0 : 1;
    const ux = P[b * 3] - P[a * 3], uy = P[b * 3 + 1] - P[a * 3 + 1], uz = P[b * 3 + 2] - P[a * 3 + 2], vx = P[c * 3] - P[a * 3], vy = P[c * 3 + 1] - P[a * 3 + 1], vz = P[c * 3 + 2] - P[a * 3 + 2];
    const fx = uy * vz - uz * vy, fy = uz * vx - ux * vz, fz = ux * vy - uy * vx, l = sqrt(fx * fx + fy * fy + fz * fz);
    area[t] = l / 2; FN[t * 3] = fx / (l || 1); FN[t * 3 + 1] = fy / (l || 1); FN[t * 3 + 2] = fz / (l || 1);
    const ax = abs(fx), ay = abs(fy), az = abs(fz);
    axis[t] = ax >= ay && ax >= az ? (fx >= 0 ? 0 : 1) : ay >= az ? (fy >= 0 ? 2 : 3) : (fz >= 0 ? 4 : 5);
  }
  // (a point on a chart: across, up, metres)
  const U2 = (v, ax, out) => { const k = ax >> 1; out[0] = k === 0 ? P[v * 3 + 2] : P[v * 3]; out[1] = k === 1 ? P[v * 3 + 2] : P[v * 3 + 1]; return out; };
  // the triangles round each edge
  const edges = new Map(), ek = (a, b) => a < b ? a * n + b : b * n + a;
  for (let t = 0; t < mt; t++) for (let e = 0; e < 3; e++) { const k = ek(J[t * 3 + e], J[t * 3 + (e + 1) % 3]); const l = edges.get(k); if (l) l.push(t); else edges.set(k, [t]); }
  const order = [...Array(mt).keys()].filter(t => free[t]).sort((a, b) => area[b] - area[a]);
  const charts = [], T2 = new Float64Array(mt * 6), q = [0, 0];
  const CELL = .015, LEAN = .5, LATE = .2;   // (a chart takes a triangle facing within 60 degrees of its axis: seen at a slant, at most twice as long on the chart; what is left over, within 78)
  const facing = (t, ax) => FN[t * 3 + (ax >> 1)] * (ax & 1 ? -1 : 1);
  const place = (t, ax) => { for (let e = 0; e < 3; e++) { U2(J[t * 3 + e], ax, q); T2[t * 6 + e * 2] = q[0]; T2[t * 6 + e * 2 + 1] = q[1]; } };
  const cells = (t, fn) => {
    const o = t * 6, x0 = fl(mn(T2[o], T2[o + 2], T2[o + 4]) / CELL), x1 = fl(mx(T2[o], T2[o + 2], T2[o + 4]) / CELL), y0 = fl(mn(T2[o + 1], T2[o + 3], T2[o + 5]) / CELL), y1 = fl(mx(T2[o + 1], T2[o + 3], T2[o + 5]) / CELL);
    for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) if (fn((x + 32768) * 65536 + y + 32768) === false) return false;
    return true;
  };
  // (tries a triangle on a chart: placed on it, kept if it folds over none of the chart's own)
  const tryOn = (ch, t) => {
    place(t, ch.ax);
    if (!cells(t, k => { const l = ch.grid.get(k); if (l) for (const s of l) if (overlap(T2, t, s)) return false; })) return false;
    chart[t] = ch.id; ch.tris.push(t); cells(t, k => { const l = ch.grid.get(k); if (l) l.push(t); else ch.grid.set(k, [t]); });
    for (let e = 0; e < 3; e++) { const x = T2[t * 6 + e * 2], y = T2[t * 6 + e * 2 + 1], b = ch.box; if (x < b[0]) b[0] = x; if (y < b[1]) b[1] = y; if (x > b[2]) b[2] = x; if (y > b[3]) b[3] = y; }
    return true;
  };
  const round = (t, fn) => { for (let e = 0; e < 3; e++) for (const s of edges.get(ek(J[t * 3 + e], J[t * 3 + (e + 1) % 3]))) if (s !== t) fn(s); };
  for (const seed of order) {
    if (chart[seed] >= 0) continue;
    const ch = { id: charts.length, ax: axis[seed], grid: new Map(), tris: [], box: [Infinity, Infinity, -Infinity, -Infinity] };
    charts.push(ch); tryOn(ch, seed);
    for (let i = 0; i < ch.tris.length; i++) round(ch.tris[i], s => { if (chart[s] < 0 && free[s] && facing(s, ch.ax) >= LEAN) tryOn(ch, s); });
  }
  // the charts of a triangle or two (slivers in a crease, a triangle the others fold over): onto a neighbouring chart they do not fold on, if
  // they face its way at all (each point on two charts is two points to pose: these had made a near level of more points than triangles)
  for (const ch of charts) {
    if (ch.tris.length > 2) continue;
    for (const t of ch.tris.slice()) {
      let to = null; round(t, s => { const o = chart[s] >= 0 ? charts[chart[s]] : null; if (!to && o && o !== ch && o.tris.length > 2 && facing(t, o.ax) >= LATE && tryOn(o, t)) to = o; });
      if (to) ch.tris.splice(ch.tris.indexOf(t), 1);
    }
    if (!ch.tris.length) ch.gone = true;
  }
  for (let k = charts.length - 1; k >= 0; k--) if (charts[k].gone) charts.splice(k, 1);
  charts.forEach((ch, i) => { ch.id = i; for (const t of ch.tris) { chart[t] = i; place(t, ch.ax); } });
  // ---- pack: each chart turned to lie wider than tall, the charts by height into rows across a square picture. The smallest picture its
  // texels can be as coarse as `coarse` in, with them as fine as `texel` or as fine as that picture still holds
  const flat = { w: 8, h: 8 };   // (a block of "no change" for the triangles that are kept as they were: a face's, an eye's)
  for (const c of charts) c.rot = c.box[3] - c.box[1] > c.box[2] - c.box[0];
  const rectsAt = tx => { const r = charts.map(c => { const w = ce((c.box[2] - c.box[0]) / tx) + 1 + 2 * gutter, h = ce((c.box[3] - c.box[1]) / tx) + 1 + 2 * gutter; return c.rot ? { c, w: h, h: w } : { c, w, h }; }); r.push(flat); return r; };
  const packs = (tx, s) => { const r = rectsAt(tx); if (r.reduce((a, q) => a + q.w * q.h, 0) > s * s) return null; return shelf(r.slice().sort((a, b) => b.h - a.h), s) ? r : null; };
  let size = 0, tx = texel, spots = null;
  for (const s of SIDES) {
    if (s > most) break;
    if (!packs(mx(texel, coarse), s)) continue;
    size = s;
    // (the finest texels that still go in: halving the gap between what goes and what does not)
    let lo = texel, hi = mx(texel, coarse); if ((spots = packs(lo, s))) { tx = lo; break; }
    for (let k = 0; k < 7; k++) { const m = (lo + hi) / 2; if (packs(m, s)) hi = m; else lo = m; }
    tx = hi; spots = packs(tx, s); break;
  }
  if (!spots) return null;
  // ---- the near points: one for each point of each chart it is on (a point on two charts is two near points), and one for a kept triangle's
  const key = new Map(), src = [], uv = [], NI = new Uint32Array(mt * 3), S = size;
  const fu = (flat.x + flat.w / 2) / S, fv = (flat.y + flat.h / 2) / S;
  for (let t = 0; t < mt; t++) {
    const c = chart[t], ch = c >= 0 ? charts[c] : null, r = c >= 0 ? spots[c] : null;
    for (let e = 0; e < 3; e++) {
      const v = J[t * 3 + e], k = v * (charts.length + 1) + c + 1; let j = key.get(k);
      if (j === undefined) {
        j = src.length; key.set(k, j); src.push(v);
        if (ch) {
          U2(v, ch.ax, q); const a = (q[0] - ch.box[0]) / tx, b = (q[1] - ch.box[1]) / tx;
          uv.push((r.x + gutter + .5 + (ch.rot ? b : a)) / S, (r.y + gutter + .5 + (ch.rot ? a : b)) / S);
        } else uv.push(fu, fv);
      }
      NI[t * 3 + e] = j;
    }
  }
  const nn = src.length, UV = new Float32Array(uv);
  // ---- bake: each texel to the thinned triangle it is on (or nearest, within a texel of its edge), then the close surface's normal there
  const map = new Uint8Array(S * S * 4).fill(128), best = new Float32Array(S * S).fill(-Infinity), owner = new Int32Array(S * S).fill(-1), done = new Uint8Array(S * S);
  for (let y = flat.y; y < flat.y + flat.h; y++) for (let x = flat.x; x < flat.x + flat.w; x++) done[y * S + x] = 1;
  for (let t = 0; t < mt; t++) {
    if (chart[t] < 0) continue;
    const a = NI[t * 3], b = NI[t * 3 + 1], c = NI[t * 3 + 2], ax = UV[a * 2] * S, ay = UV[a * 2 + 1] * S, bx = UV[b * 2] * S, by = UV[b * 2 + 1] * S, cx = UV[c * 2] * S, cy = UV[c * 2 + 1] * S;
    const d = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax); if (!(abs(d) > 1e-12)) continue;
    const sg = d > 0 ? 1 : -1, la = Math.hypot(cx - bx, cy - by), lb = Math.hypot(ax - cx, ay - cy), lc = Math.hypot(bx - ax, by - ay);
    const x0 = mx(0, fl(mn(ax, bx, cx) - 1)), x1 = mn(S - 1, ce(mx(ax, bx, cx) + 1)), y0 = mx(0, fl(mn(ay, by, cy) - 1)), y1 = mn(S - 1, ce(mx(ay, by, cy) + 1));
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const px = x + .5, py = y + .5;
      // (how far inside each edge, in texels)
      const ea = sg * ((cx - bx) * (py - by) - (cy - by) * (px - bx)) / la, eb = sg * ((ax - cx) * (py - cy) - (ay - cy) * (px - cx)) / lb, ec = sg * ((bx - ax) * (py - ay) - (by - ay) * (px - ax)) / lc;
      const m = mn(ea, eb, ec), i = y * S + x;
      if (m < -1.1 || m <= best[i]) continue;
      best[i] = m; owner[i] = t;
    }
  }
  const hits = new HitGrid(I, P, mx(.006, error * 2)), reach = error * 2.5 + .002, hit = { n: [0, 0, 0], at: [0, 0, 0, 0, 0, 0] };
  const T = [0, 0, 0], B = [0, 0, 0], Nn = [0, 0, 0];
  let missed = 0, tried = 0;
  for (let i = 0; i < S * S; i++) {
    const t = owner[i]; if (t < 0) continue;
    const a = NI[t * 3], b = NI[t * 3 + 1], c = NI[t * 3 + 2], va = src[a], vb = src[b], vc = src[c];
    const ax = UV[a * 2] * S, ay = UV[a * 2 + 1] * S, bx = UV[b * 2] * S, by = UV[b * 2 + 1] * S, cx = UV[c * 2] * S, cy = UV[c * 2 + 1] * S;
    const px = i % S + .5, py = fl(i / S) + .5, d = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
    let wb = ((px - ax) * (cy - ay) - (py - ay) * (cx - ax)) / d, wc = ((bx - ax) * (py - ay) - (by - ay) * (px - ax)) / d, wa = 1 - wb - wc;
    wa = mx(0, wa); wb = mx(0, wb); wc = mx(0, wc); const ws = wa + wb + wc; wa /= ws; wb /= ws; wc /= ws;
    const x = wa * P[va * 3] + wb * P[vb * 3] + wc * P[vc * 3], y = wa * P[va * 3 + 1] + wb * P[vb * 3 + 1] + wc * P[vc * 3 + 1], z = wa * P[va * 3 + 2] + wb * P[vb * 3 + 2] + wc * P[vc * 3 + 2];
    let nx = wa * N[va * 3] + wb * N[vb * 3] + wc * N[vc * 3], ny = wa * N[va * 3 + 1] + wb * N[vb * 3 + 1] + wc * N[vc * 3 + 1], nz = wa * N[va * 3 + 2] + wb * N[vb * 3 + 2] + wc * N[vc * 3 + 2];
    const nl = sqrt(nx * nx + ny * ny + nz * nz) || 1; nx /= nl; ny /= nl; nz /= nl; Nn[0] = nx; Nn[1] = ny; Nn[2] = nz;
    tried++;
    if (!hits.cast(x, y, z, nx, ny, nz, reach, N, hit)) { missed++; continue; }
    // the frame a shader makes from the derivatives (hd3d-gpu.js bakedNormal): q0, q1 the triangle's edges, st0, st1 the chart's change along them
    frame(P, va, vb, vc, UV, a, b, c, Nn, T, B);
    const h = hit.n, tt = T[0] * T[0] + T[1] * T[1] + T[2] * T[2], bb = B[0] * B[0] + B[1] * B[1] + B[2] * B[2], tb = T[0] * B[0] + T[1] * B[1] + T[2] * B[2];
    const ht = h[0] * T[0] + h[1] * T[1] + h[2] * T[2], hb = h[0] * B[0] + h[1] * B[1] + h[2] * B[2]; let hn = h[0] * nx + h[1] * ny + h[2] * nz;
    const det = tt * bb - tb * tb; if (!(det > 1e-12)) continue;
    let u = (ht * bb - hb * tb) / det, v = (hb * tt - ht * tb) / det;
    if (hn < .05) hn = .05;
    const l = sqrt(u * u + v * v + hn * hn); u /= l; v /= l;
    map[i * 4] = mx(0, mn(255, Math.round(u * 127.5 + 127.5))); map[i * 4 + 1] = mx(0, mn(255, Math.round(v * 127.5 + 127.5)));
    // (and the close surface's shade there over the near triangle's, as a power of two: SHADE)
    if (shade) { const q = hit.at, hi = q[0] * shade[q[3]] + q[1] * shade[q[4]] + q[2] * shade[q[5]], lo = wa * shade[va] + wb * shade[vb] + wc * shade[vc];
      if (hi > 0 && lo > 0) map[i * 4 + 2] = mx(0, mn(255, Math.round(128 + Math.log2(hi / lo) * SHADE))); }
    done[i] = 1;
  }
  for (let i = 0; i < S * S; i++) if (owner[i] >= 0) done[i] = 1;
  fill(map, done, S);
  return { src: Uint32Array.from(src), I: nn <= 65535 ? Uint16Array.from(NI) : NI, uv: UV, size: S, map, texel: tx, tris: mt, missed: tried ? missed / tried : 0 };
}

/** The frame (T, B: unit-ish, at right angles to N) a shader works out from the derivatives at a point of triangle (va, vb, vc) with normal N. */
export function frame(P, va, vb, vc, UV, a, b, c, N, T, B) {
  const e1x = P[vb * 3] - P[va * 3], e1y = P[vb * 3 + 1] - P[va * 3 + 1], e1z = P[vb * 3 + 2] - P[va * 3 + 2], e2x = P[vc * 3] - P[va * 3], e2y = P[vc * 3 + 1] - P[va * 3 + 1], e2z = P[vc * 3 + 2] - P[va * 3 + 2];
  const du1 = UV[b * 2] - UV[a * 2], dv1 = UV[b * 2 + 1] - UV[a * 2 + 1], du2 = UV[c * 2] - UV[a * 2], dv2 = UV[c * 2 + 1] - UV[a * 2 + 1];
  const [nx, ny, nz] = N;
  // q1perp = e2 x N, q0perp = N x e1
  const ax = e2y * nz - e2z * ny, ay = e2z * nx - e2x * nz, az = e2x * ny - e2y * nx, bx = ny * e1z - nz * e1y, by = nz * e1x - nx * e1z, bz = nx * e1y - ny * e1x;
  // (divided by the triangle's facing: the same frame whichever way round the chart, or the screen, runs)
  const f = (e1y * e2z - e1z * e2y) * nx + (e1z * e2x - e1x * e2z) * ny + (e1x * e2y - e1y * e2x) * nz, s = f < 0 ? -1 : 1;
  T[0] = (ax * du1 + bx * du2) * s; T[1] = (ay * du1 + by * du2) * s; T[2] = (az * du1 + bz * du2) * s;
  B[0] = (ax * dv1 + bx * dv2) * s; B[1] = (ay * dv1 + by * dv2) * s; B[2] = (az * dv1 + bz * dv2) * s;
  const m = 1 / (sqrt(mx(T[0] * T[0] + T[1] * T[1] + T[2] * T[2], B[0] * B[0] + B[1] * B[1] + B[2] * B[2])) || 1);
  for (let k = 0; k < 3; k++) { T[k] *= m; B[k] *= m; }
}

// do two triangles of a chart (six numbers each in T2) overlap inside? (touching along an edge or at a point is not overlapping)
function overlap(T2, a, b) {
  const A = a * 6, Bo = b * 6;
  for (const [o, p] of [[A, Bo], [Bo, A]]) for (let e = 0; e < 3; e++) {
    const x0 = T2[o + e * 2], y0 = T2[o + e * 2 + 1], x1 = T2[o + ((e + 1) % 3) * 2], y1 = T2[o + ((e + 1) % 3) * 2 + 1], nx = y0 - y1, ny = x1 - x0;
    let a0 = Infinity, a1 = -Infinity, b0 = Infinity, b1 = -Infinity;
    for (let k = 0; k < 3; k++) { const v = T2[o + k * 2] * nx + T2[o + k * 2 + 1] * ny; if (v < a0) a0 = v; if (v > a1) a1 = v; const w = T2[p + k * 2] * nx + T2[p + k * 2 + 1] * ny; if (w < b0) b0 = w; if (w > b1) b1 = w; }
    const eps = 1e-9 * (abs(nx) + abs(ny)) * (abs(a1) + abs(b1) + 1e-3);
    if (a1 <= b0 + eps || b1 <= a0 + eps) return false;
  }
  return true;
}

// rows of rectangles (w, h; tallest first) into a square of side s: sets each one's x, y; false if they do not all go in
function shelf(rects, s) {
  let x = 0, y = 0, row = 0;
  for (const r of rects) {
    if (r.w > s) return false;
    if (x + r.w > s) { y += row; x = 0; row = 0; }
    if (y + r.h > s) return false;
    r.x = x; r.y = y; x += r.w; if (r.h > row) row = r.h;
  }
  return true;
}

// what is not on a chart takes the value of the nearest texel that is (rings outward), so the chip's smaller pictures stay true at the edges
function fill(map, done, S) {
  let front = []; for (let i = 0; i < S * S; i++) if (done[i]) front.push(i);
  while (front.length) {
    const next = [];
    for (const i of front) {
      const x = i % S, y = (i / S) | 0;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const X = x + dx, Y = y + dy; if (X < 0 || Y < 0 || X >= S || Y >= S) continue;
        const j = Y * S + X; if (done[j]) continue;
        done[j] = 1; for (let k = 0; k < 4; k++) map[j * 4 + k] = map[i * 4 + k]; next.push(j);
      }
    }
    front = next;
  }
}

// the close triangles in a grid of cells, for finding where a line through a point along its normal meets them
class HitGrid {
  constructor(I, P, cell) {
    this.I = I; this.P = P; this.cell = cell; const m = new Map(), nt = I.length / 3;
    for (let t = 0; t < nt; t++) {
      const a = I[t * 3] * 3, b = I[t * 3 + 1] * 3, c = I[t * 3 + 2] * 3, lo = [0, 0, 0], hi = [0, 0, 0];
      for (let k = 0; k < 3; k++) { lo[k] = fl(mn(P[a + k], P[b + k], P[c + k]) / cell); hi[k] = fl(mx(P[a + k], P[b + k], P[c + k]) / cell); }
      for (let x = lo[0]; x <= hi[0]; x++) for (let y = lo[1]; y <= hi[1]; y++) for (let z = lo[2]; z <= hi[2]; z++) { const k = this.key(x, y, z), l = m.get(k); if (l) l.push(t); else m.set(k, [t]); }
    }
    this.m = m; this.seen = new Uint32Array(nt); this.stamp = 0;
  }
  key(x, y, z) { return ((x + 512) * 1024 + (y + 512)) * 1024 + (z + 512); }
  /** The close surface nearest along the line through (x, y, z) along (nx, ny, nz), within reach either way: its normal (from the
   *  close points' normals N) into out.n, and where on it into out.at (three weights, then the three points). Facing the same way as the line is preferred; false if nothing is met. */
  cast(x, y, z, nx, ny, nz, reach, N, out) {
    const { I, P, cell } = this, st = ++this.stamp;
    const ax = x - nx * reach, ay = y - ny * reach, az = z - nz * reach, bx = x + nx * reach, by = y + ny * reach, bz = z + nz * reach;
    const x0 = fl(mn(ax, bx) / cell), x1 = fl(mx(ax, bx) / cell), y0 = fl(mn(ay, by) / cell), y1 = fl(mx(ay, by) / cell), z0 = fl(mn(az, bz) / cell), z1 = fl(mx(az, bz) / cell);
    let bestT = Infinity, bestF = -1, bw = 0, bu = 0, bv = 0, bt = -1;
    for (let gx = x0; gx <= x1; gx++) for (let gy = y0; gy <= y1; gy++) for (let gz = z0; gz <= z1; gz++) {
      const l = this.m.get(this.key(gx, gy, gz)); if (!l) continue;
      for (const t of l) {
        if (this.seen[t] === st) continue; this.seen[t] = st;
        const a = I[t * 3] * 3, b = I[t * 3 + 1] * 3, c = I[t * 3 + 2] * 3;
        const e1x = P[b] - P[a], e1y = P[b + 1] - P[a + 1], e1z = P[b + 2] - P[a + 2], e2x = P[c] - P[a], e2y = P[c + 1] - P[a + 1], e2z = P[c + 2] - P[a + 2];
        const px = ny * e2z - nz * e2y, py = nz * e2x - nx * e2z, pz = nx * e2y - ny * e2x, det = e1x * px + e1y * py + e1z * pz;
        if (abs(det) < 1e-14) continue;
        const inv = 1 / det, sx = x - P[a], sy = y - P[a + 1], sz = z - P[a + 2], u = (sx * px + sy * py + sz * pz) * inv; if (u < -1e-6 || u > 1 + 1e-6) continue;
        const qx = sy * e1z - sz * e1y, qy = sz * e1x - sx * e1z, qz = sx * e1y - sy * e1x, v = (nx * qx + ny * qy + nz * qz) * inv; if (v < -1e-6 || u + v > 1 + 1e-6) continue;
        const tt = (e2x * qx + e2y * qy + e2z * qz) * inv; if (abs(tt) > reach) continue;
        // (the face's own way, by its winding: one facing the line's way is the surface seen; one facing back is the inside of a fold)
        const face = (e1y * e2z - e1z * e2y) * nx + (e1z * e2x - e1x * e2z) * ny + (e1x * e2y - e1y * e2x) * nz > 0 ? 1 : 0;
        if (face > bestF || (face === bestF && abs(tt) < bestT)) { bestF = face; bestT = abs(tt); bu = u; bv = v; bw = 1 - u - v; bt = t; }
      }
    }
    if (bt < 0) return false;
    const a = I[bt * 3] * 3, b = I[bt * 3 + 1] * 3, c = I[bt * 3 + 2] * 3, o = out.n, q = out.at;
    q[0] = bw; q[1] = bu; q[2] = bv; q[3] = a / 3; q[4] = b / 3; q[5] = c / 3;
    for (let k = 0; k < 3; k++) o[k] = bw * N[a + k] + bu * N[b + k] + bv * N[c + k];
    const l = sqrt(o[0] * o[0] + o[1] * o[1] + o[2] * o[2]) || 1; o[0] /= l; o[1] /= l; o[2] /= l;
    return true;
  }
}

/** This file's workings as text (a piece baked by an older version is sculpted again: human-shapes.js VERSION). */
export const BAKE_STAMP = [bakeNear, frame, overlap, shelf, fill, HitGrid, SHADE].map(String).join('');

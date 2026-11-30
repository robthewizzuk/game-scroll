// A made thing's parts baked into one mesh of coloured points and its simpler copies, as plain arrays (city-wares.js): run in
// a background worker (job-worker.js 'wares') so the city's frames never wait for it, or on the main thread where there are
// no workers. Needs nothing from the page: arrays in, arrays out.
//
//   bakeArrays({ parts, near, levels }) -> { levels: [{ pos, nrm, col, idx }], size: [x, y, z] } | null
//
// parts: [{ pos, idx, nrm, uv, col, m, c, e, tex }], one a mesh of the thing: its points (pos, and idx when indexed), its
// normals, uvs and own point colours where it has them, where it stands (m: a 4x4, column by column), its material's colour
// (c) and glow (e) as linear [r, g, b], and its picture read small (tex: { w, h, c (linear rgb), flipY, rep: [x, y],
// off: [x, y] }) or null. Each point is coloured by c times the picture there times its own colour, plus e. The whole sits on
// y = 0, centred on x and z, welded where points share a place, a normal and a colour; levels[0] keeps at most `near`
// triangles (0: all) and each of `levels` (triangle counts) is a simpler copy of it.
import { MeshoptSimplifier } from 'three/examples/jsm/libs/meshopt_simplifier.module.js';

let canSimplify = false; MeshoptSimplifier.ready.then(() => { canSimplify = true; }, () => {});
/** Resolves when the simplifier can be used (the worker waits for it before a job). */
export const bakeReady = MeshoptSimplifier.ready;

export function bakeArrays({ parts, near = 0, levels = [] }) {
  let total = 0; for (const p of parts) total += p.idx ? p.idx.length : p.pos.length / 3;
  if (!total) return null;
  const P = new Float32Array(total * 3), N = new Float32Array(total * 3), C = new Float32Array(total * 3), px = [1, 1, 1];
  let v = 0;
  for (const q of parts) {
    const m = q.m, n = q.idx ? q.idx.length : q.pos.length / 3, v0 = v;
    // the normals' matrix: the inverse of m's turn and stretch, turned over (a thing scaled unevenly keeps its normals true)
    const a = m[0], b = m[1], c = m[2], d = m[4], e = m[5], f = m[6], g = m[8], h = m[9], i = m[10];
    // (cofactors, row by row: m's rows are [a d g], [b e h], [c f i])
    const A = e * i - f * h, B = c * h - b * i, Cc = b * f - c * e, D = f * g - d * i, E = a * i - c * g, F = c * d - a * f, G = d * h - e * g, H = b * g - a * h, I = a * e - b * d;
    for (let k = 0; k < n; k++, v++) {
      const s = q.idx ? q.idx[k] : k, x = q.pos[s * 3], y = q.pos[s * 3 + 1], z = q.pos[s * 3 + 2];
      P[v * 3] = m[0] * x + m[4] * y + m[8] * z + m[12]; P[v * 3 + 1] = m[1] * x + m[5] * y + m[9] * z + m[13]; P[v * 3 + 2] = m[2] * x + m[6] * y + m[10] * z + m[14];
      if (q.nrm) {
        const nx = q.nrm[s * 3], ny = q.nrm[s * 3 + 1], nz = q.nrm[s * 3 + 2];
        let X = A * nx + B * ny + Cc * nz, Y = D * nx + E * ny + F * nz, Z = G * nx + H * ny + I * nz; const l = Math.hypot(X, Y, Z) || 1;
        N[v * 3] = X / l; N[v * 3 + 1] = Y / l; N[v * 3 + 2] = Z / l;
      }
      if (q.tex && q.uv) sample(q.tex, q.uv[s * 2], q.uv[s * 2 + 1], px); else px[0] = px[1] = px[2] = 1;
      for (let j = 0; j < 3; j++) C[v * 3 + j] = Math.min(1, q.c[j] * px[j] * (q.col ? q.col[s * 3 + j] : 1) + q.e[j]);
    }
    if (!q.nrm) faceNormals(P, N, v0, v);
  }
  // on the ground, centred
  let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity;
  for (let k = 0; k < total; k++) { const x = P[k * 3], y = P[k * 3 + 1], z = P[k * 3 + 2]; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; if (z < z0) z0 = z; if (z > z1) z1 = z; }
  const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
  for (let k = 0; k < total; k++) { P[k * 3] -= cx; P[k * 3 + 1] -= y0; P[k * 3 + 2] -= cz; }
  const base = weld(P, N, C, total), tris = base.idx.length / 3;
  const first = near > 0 && tris > near ? thin(base, near) : base, out = [first];
  for (const t of levels) out.push(thin(first, t));
  return { levels: out, size: [x1 - x0, y1 - y0, z1 - z0] };
}

// the picture's colour at a uv (repeating, as the material wraps it)
export function sample(T, u, v, out) {
  u = u * T.rep[0] + T.off[0]; v = v * T.rep[1] + T.off[1]; u -= Math.floor(u); v -= Math.floor(v); if (T.flipY) v = 1 - v;
  const i = (Math.min(T.h - 1, v * T.h | 0) * T.w + Math.min(T.w - 1, u * T.w | 0)) * 3; out[0] = T.c[i]; out[1] = T.c[i + 1]; out[2] = T.c[i + 2]; return out;
}
function faceNormals(P, N, v0, v1) {
  for (let k = v0; k + 2 < v1; k += 3) {
    const ax = P[k * 3], ay = P[k * 3 + 1], az = P[k * 3 + 2], ux = P[k * 3 + 3] - ax, uy = P[k * 3 + 4] - ay, uz = P[k * 3 + 5] - az, wx = P[k * 3 + 6] - ax, wy = P[k * 3 + 7] - ay, wz = P[k * 3 + 8] - az;
    let X = uy * wz - uz * wy, Y = uz * wx - ux * wz, Z = ux * wy - uy * wx; const l = Math.hypot(X, Y, Z) || 1; X /= l; Y /= l; Z /= l;
    for (let j = 0; j < 3; j++) { N[(k + j) * 3] = X; N[(k + j) * 3 + 1] = Y; N[(k + j) * 3 + 2] = Z; }
  }
}
// points that share a place, a normal and a colour made one (the first keeps its place in the list)
function weld(P, N, C, n) {
  const map = new Map(), idx = new Uint32Array(n), q = (x, s) => Math.round(x * s);
  const pos = [], nrm = [], col = [];
  for (let k = 0; k < n; k++) {
    const key = q(P[k * 3], 1e4) + ',' + q(P[k * 3 + 1], 1e4) + ',' + q(P[k * 3 + 2], 1e4) + '|' + q(N[k * 3], 100) + ',' + q(N[k * 3 + 1], 100) + ',' + q(N[k * 3 + 2], 100) + '|' + q(C[k * 3], 255) + ',' + q(C[k * 3 + 1], 255) + ',' + q(C[k * 3 + 2], 255);
    let w = map.get(key);
    if (w === undefined) { w = pos.length / 3; map.set(key, w); pos.push(P[k * 3], P[k * 3 + 1], P[k * 3 + 2]); nrm.push(N[k * 3], N[k * 3 + 1], N[k * 3 + 2]); col.push(C[k * 3], C[k * 3 + 1], C[k * 3 + 2]); }
    idx[k] = w;
  }
  return { pos: new Float32Array(pos), nrm: new Float32Array(nrm), col: new Float32Array(col), idx };
}
// a simpler copy, about `target` triangles (its borders kept where it can, so parts that only touch do not come apart), with only the
// points it uses and its normals made again from its own triangles; the same when the simplifier is not there
function thin(L, target) {
  const tris = L.idx.length / 3;
  if (!canSimplify || tris <= target) return L;
  let I;
  // (a copy that cannot get down to its count with its borders kept, a thing of many small parts, is made the rough way: it is far off)
  const want = Math.max(3, Math.floor(target) * 3);
  try { [I] = MeshoptSimplifier.simplify(L.idx, L.pos, 3, want, 1, ['LockBorder']); if (I.length > want * 1.25) { const [J] = MeshoptSimplifier.simplifySloppy(L.idx, L.pos, 3, null, want, 1); if (J.length) I = J; } } catch (_) { return L; }
  const n = L.pos.length / 3, map = new Int32Array(n).fill(-1); let m = 0;
  for (let k = 0; k < I.length; k++) if (map[I[k]] < 0) map[I[k]] = m++;
  const pos = new Float32Array(m * 3), col = new Float32Array(m * 3), nrm = new Float32Array(m * 3), idx = new Uint32Array(I.length);
  for (let k = 0; k < n; k++) { const w = map[k]; if (w < 0) continue; for (let j = 0; j < 3; j++) { pos[w * 3 + j] = L.pos[k * 3 + j]; col[w * 3 + j] = L.col[k * 3 + j]; } }
  for (let k = 0; k < I.length; k++) idx[k] = map[I[k]];
  for (let k = 0; k < idx.length; k += 3) {   // (normals from the kept triangles, each weighted by its size)
    const a = idx[k] * 3, b = idx[k + 1] * 3, c = idx[k + 2] * 3, ux = pos[b] - pos[a], uy = pos[b + 1] - pos[a + 1], uz = pos[b + 2] - pos[a + 2], wx = pos[c] - pos[a], wy = pos[c + 1] - pos[a + 1], wz = pos[c + 2] - pos[a + 2];
    const X = uy * wz - uz * wy, Y = uz * wx - ux * wz, Z = ux * wy - uy * wx;
    for (const p of [a, b, c]) { nrm[p] += X; nrm[p + 1] += Y; nrm[p + 2] += Z; }
  }
  for (let k = 0; k < m; k++) { const l = Math.hypot(nrm[k * 3], nrm[k * 3 + 1], nrm[k * 3 + 2]) || 1; nrm[k * 3] /= l; nrm[k * 3 + 1] /= l; nrm[k * 3 + 2] /= l; }
  return { pos, nrm, col, idx };
}

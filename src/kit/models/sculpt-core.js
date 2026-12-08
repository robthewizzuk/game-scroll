// The sculptor's measuring in WebAssembly (sculpt-core.c, built into sculpt-core-wasm.js): field.js hands it its shapes as records
// of numbers and it measures them, the whole grid at once or a point at a time, to the last bit as field.js's JavaScript does, only
// quicker. A shape measured by a function of its own (a `field`, folds, grow) is called back in JavaScript. Where WebAssembly is
// missing or won't start, field.js measures in JavaScript as it always did. Kit use only.
import { base64 } from './sculpt-core-wasm.js';

// where each number is in a shape's record (sculpt-core.c R_*), and the kinds (T_*)
export const R = { TYPE: 0, FN: 1, K: 2, CUT: 3, MIR: 4, FLIP: 5, BL: 6, BH: 9, SP: 12, SPAT: 13, SPR: 16, SHELL: 25, NCLIP: 26, CLIPS: 27, LH: 28, LQ: 29, WOB: 30, FULL: 31, FNF: 32, I: 33, MK: 34, FNM: 35, OUT: 36, SLOT: 37, OVER: 38, P: 40 };
export const T = { JS: 0, SPHERE: 1, ELLIPSOID: 2, BOX: 3, TAPER: 4, ROD: 5, TORUS: 6, LOFT: 7, BAND: 8, PATCH: 9, HAIR: 10, NECK: 11 };

let X = null, on = true, FNS = [], BASE = 0, busy = false, placedBusy = false;
/** Bumped each time the records are let go of (see fresh()): a shape placed in an older one is placed again when next measured. */
export let GEN = 0;
const lofts = new WeakMap();
const bytes = () => { const s = atob(base64.replace(/\s/g, '')), b = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i); return b; };
const imports = { e: { d: (f, x, y, z) => FNS[f](x, y, z) } };
/** Resolves true once the WebAssembly measure can be used (false where it can't: field.js then measures in JavaScript). */
export const coreReady = (async () => {
  try {
    if (typeof WebAssembly !== 'object' || typeof atob !== 'function') return false;
    const { instance } = await WebAssembly.instantiate(bytes(), imports);
    X = instance.exports; BASE = X.mark(); return true;
  } catch (e) { return false; }
})();
/** The module's exports, or null (not started yet, missing, or switched off). */
export const core = () => (on ? X : null);
/** Tests: measure in JavaScript (false) or WebAssembly (true, the default). */
export function useCore(v) { on = !!v; }

// a loft's table of slices in the module's memory: [y0, y1, inv, n, even, where the table is]
function loftAt(L) {
  const k = lofts.get(L); if (k && k.g === GEN) return k.p;
  const t = L.t, tp = X.alloc(t.length * 4); new Float32Array(X.memory.buffer, tp, t.length).set(t);
  const p = X.alloc(48); new Float64Array(X.memory.buffer, p, 6).set([L.y0, L.y1, L.inv, L.n, L.even ? 1 : 0, tp]);
  lofts.set(L, { g: GEN, p }); return p;
}
/** A shape (field.js ready()'s, with its record `rec`) put in the module's memory, if it isn't already: where its record is. */
export function place(s) {
  if (s._g === GEN) return s._p;
  const r = s.rec;
  if (s.recLoft) r[R.P] = loftAt(s.recLoft);
  if (s.recSub) s.recSub.forEach((b, k) => { r[s.recSubAt + k] = place(b); });   // (the shapes it measures, placed first)
  if (r[R.TYPE] === T.JS) r[R.FN] = FNS.push(s.js0) - 1;
  if (!r[R.FULL]) r[R.FNF] = FNS.push(s.jsd) - 1;
  if (r[R.MK] === 2) r[R.FNM] = FNS.push(s.m) - 1;
  const p = X.alloc(r.length * 8); new Float64Array(X.memory.buffer, p, r.length).set(r);
  if (busy) placedBusy = true;   // (placed by a shape's own function while the grid is made: let go of with the grid's memory, see gridNets)
  s._g = GEN; s._p = p; return p;
}
/** Called as a mesh starts: once the records fill 48 MB they are all let go of (each shape is placed again as it is next measured). */
export function fresh() { if (X && X.mark() - BASE > 48 << 20) { X.release(BASE); GEN++; FNS = []; } }

/**
 * field.js mesh()'s grid and surface nets in one go: all its shapes S (each placed), the solid ones, the ghosts and the paints; the grid's
 * corner, blocks, cell, skip and thr. Returns { F, nearB, P, Q, I, n } as field.js's own sums give them, and the grid kept here for
 * own() and normals() (the rest of the mesh, a list of points at a time) until done() lets it go.
 */
// given: { parts (gridPart()'s, in order), nearB (theirs one after another) } the grid measured in parts by other workers, put together here
// (the same numbers as measured here at once)
export function gridNets(S, solid, ghosts, paints, lo, B, nb, cell, skip, thr, given = null) {
  for (const s of S) place(s);
  const m = X.mark(), was = busy, ptrs = l => { const p = X.alloc(4 * mx1(l.length)); new Uint32Array(X.memory.buffer, p, l.length).set(l.map(s => s._p)); return p; };
  busy = true; let ok = false;
  try {
    const sp = ptrs(solid), gp = ptrs(ghosts), pp = ptrs(paints), out = X.alloc(4 * 8), ns = solid.length;
    const [bx, by, bz] = nb, nx = bx * B + 1, ny = by * B + 1, nz = bz * B + 1, bs = B * cell;
    let Fp, np, nn, lp, dp, nearB;
    if (given) {
      // (put together: the points of each part in their layers; each block's list of shapes, its place in the one list
      // moved on by the lists before it; the near blocks one after another)
      const nxy = nx * ny, nblk = bx * by * bz; Fp = X.alloc(4 * nxy * nz); const F = new Float32Array(X.memory.buffer, Fp, nxy * nz);   // (allocated first: the memory may grow, and its old buffer go)
      for (const q of given.parts) F.set(q.F, q.z0 * nxy);
      const used = given.parts.reduce((a, q) => a + q.ld.length, 0); lp = X.alloc(8 * mx1(nblk)); dp = X.alloc(4 * mx1(used));
      const Lv = new Int32Array(X.memory.buffer, lp, nblk * 2), Dv = new Int32Array(X.memory.buffer, dp, used); let at = 0;
      for (const q of given.parts) { const L = q.lists, o = q.b0 * 2; for (let i = 0; i < L.length; i += 2) { Lv[o + i] = L[i] + at; Lv[o + i + 1] = L[i + 1]; } Dv.set(q.ld, at); at += q.ld.length; }
      nearB = given.nearB; nn = nearB.length / 3; np = X.alloc(4 * mx1(nearB.length)); new Int32Array(X.memory.buffer, np, nearB.length).set(nearB);
    } else {
      X.grid(sp, ns, lo[0], lo[1], lo[2], B, bx, by, bz, cell, skip, thr, 0, bz, out);
      const o = new Uint32Array(X.memory.buffer, out, 6); Fp = o[0]; np = o[1]; nn = o[2]; lp = o[3]; dp = o[4];
      nearB = Array.from(new Int32Array(X.memory.buffer, np, nn * 3));
    }
    X.nets(Fp, nx, ny, nz, np, nn, B, lo[0], lo[1], lo[2], cell, out);
    const o = new Uint32Array(X.memory.buffer, out, 5);
    const n = o[2], ni = o[4], buf = X.memory.buffer, P = new Float32Array(buf, o[0], n * 3).slice(), Q = new Float32Array(buf, o[1], n * 3).slice(), I = new Uint32Array(buf, o[3], ni).slice();
    const F = new Float32Array(buf, Fp, nx * ny * nz).slice(), g = X.alloc(8 * 14), gv = () => new Float64Array(X.memory.buffer, g, 14);
    gv().set([lo[0], lo[1], lo[2], bs, bx, by, bz]);
    const f32 = (a, n) => { const p = X.alloc(4 * mx1(n)); new Float32Array(X.memory.buffer, p, n).set(a.subarray(0, n)); return p; };
    const W = {
      F, nearB, P, Q, I, n,
      // whose surface each point is, and how far its lumps and folds move it (press: a Float32Array, or null)
      own(P, n, press) {
        const pp2 = f32(P, n * 3), op = X.alloc(2 * mx1(n)), rp = press ? X.alloc(4 * mx1(n)) : 0;
        X.own(sp, lp, dp, g, pp2, n, pp, paints.length, op, rp);
        const own = new Int16Array(X.memory.buffer, op, n).slice(); if (press) press.set(new Float32Array(X.memory.buffer, rp, n));
        return own;
      },
      // the points pressed onto the true surface, their normals and crease shading (P changed in place; N and AO filled)
      normals(P, Q, n, N, AO, h, reach, ao) {
        const v = gv(); v[7] = h; v[8] = reach; v[9] = 1 / cell; v[10] = nx; v[11] = ny; v[12] = nz; v[13] = ao ? 1 : 0;
        const pp2 = f32(P, n * 3), qp = f32(Q, n * 3), np2 = X.alloc(4 * mx1(n * 3)), ap = X.alloc(4 * mx1(n));
        X.normals(sp, lp, dp, g, pp2, qp, n, np2, ap, gp, ghosts.length, Fp);
        const b2 = X.memory.buffer; P.set(new Float32Array(b2, pp2, n * 3)); N.set(new Float32Array(b2, np2, n * 3)); if (ao) AO.set(new Float32Array(b2, ap, n));
      },
      done() { if (W.m == null) return; X.release(W.m); W.m = null; busy = was; if (placedBusy && !was) { placedBusy = false; GEN++; } },
      m,
    };
    ok = true; return W;
  } finally { if (!ok) { X.release(m); busy = was; if (placedBusy && !was) { placedBusy = false; GEN++; } } }
}
const mx1 = n => (n > 1 ? n : 1);
/**
 * A part of gridNets' grid for one of several workers: the blocks of layers k0 to k1 measured. { F (the grid's points from
 * layer z0 on, as many as these blocks fill), z0, nearB (the near blocks among them, in the order the whole grid lists them),
 * b0 (its first block), lists (each of its blocks' [where in ld, how many]), ld (the shapes of its blocks' lists) }.
 */
export function gridPart(S, solid, lo, B, nb, cell, skip, thr, k0, k1) {
  for (const s of S) place(s);
  const m = X.mark(), was = busy, ptrs = l => { const p = X.alloc(4 * mx1(l.length)); new Uint32Array(X.memory.buffer, p, l.length).set(l.map(s => s._p)); return p; };
  busy = true;
  try {
    const sp = ptrs(solid), out = X.alloc(4 * 8), [bx, by, bz] = nb, nx = bx * B + 1, ny = by * B + 1, nz = bz * B + 1, z0 = k0 * B, z1 = k1 === bz ? nz : k1 * B;
    X.grid(sp, solid.length, lo[0], lo[1], lo[2], B, bx, by, bz, cell, skip, thr, k0, k1, out);
    const o = new Uint32Array(X.memory.buffer, out, 6), b0 = k0 * bx * by, b1 = k1 * bx * by, buf = X.memory.buffer;
    return { F: new Float32Array(buf, o[0], nx * ny * (z1 - z0)).slice(), z0, nearB: new Int32Array(buf, o[1], o[2] * 3).slice(), b0, lists: new Int32Array(buf, o[3] + 8 * b0, (b1 - b0) * 2).slice(), ld: new Int32Array(buf, o[4], o[5]).slice() };
  } finally { X.release(m); busy = was; if (placedBusy && !was) { placedBusy = false; GEN++; } }
}

/**
 * human-gnm.js meshField()'s grids, worked out here: V (points), I (triangles), the normals FN, VN, TE as it makes them, and
 * g = [lo x, y, z, coarse, cx, cy, cz, cell, fx, fy, fz, bx, by, bz, band]. Returns { CG, table, pool, used } as its own sums give them.
 */
export function meshGrids(V, I, FN, VN, TE, g) {
  const m = X.mark(), f64 = (a, n = a.length) => { const p = X.alloc(n * 8); new Float64Array(X.memory.buffer, p, n).set(a); return p; };
  try {
    const vp = f64(V), ip = X.alloc(I.length * 4); new Int32Array(X.memory.buffer, ip, I.length).set(I);
    const fp = f64(FN), np = f64(VN), tp = f64(TE), gp = f64(g), out = X.alloc(16);
    X.mfield(vp, ip, I.length / 3, fp, np, tp, gp, out);
    const o = new Uint32Array(X.memory.buffer, out, 4), NC = g[4] * g[5] * g[6], nb = g[11] * g[12] * g[13], used = o[3], buf = X.memory.buffer;
    return { CG: new Float32Array(buf, o[0], NC).slice(), table: new Int32Array(buf, o[1], nb).slice(), pool: new Float32Array(buf, o[2], used * 512).slice(), used };
  } finally { X.release(m); }
}

// A distance field of the level (WebGPU: field-gpu.js writes it and reads it; hd3d.js decides when): the bookkeeping that
// needs no graphics chip, kept here so the kit's tests can run it.
//
// The level is made in code from boxes (a city's buildings are stacked boxes, its far stand-ins too), so the chip can work
// out "how far to the nearest wall" at every point round the camera straight from those boxes, with no triangles. A ray
// then jumps through empty space by that distance instead of searching triangles: soft sun shadows past the sun's own
// shadow map, the shade of a deep street (how much sky a point sees) and bounce light, at a few reads a ray.
//
// The field is kept in LEVELS round the camera, each four times coarser and wider than the one before (2 m cells over
// 256 m, 8 m over 1 km, 32 m over 4 km), all in one 3D picture, one above the other. Each level wraps round in x and z: a
// place's cell always sits at the same spot of the picture, so when the camera moves on only the slab of cells that came
// in is worked out again. A distance is kept only up to TRUNC cells (further is "at least that far"), so a cell needs only
// the boxes within that of it: the level's window is cut into bins of BIN cells, each with the list of boxes near it.
// Kit use only (gs.hd's view: v.distanceField, v.fieldShapes).

/** The levels, finest first: a cell's size (m), cells a side (x and z), cells up. */
export const LEVELS = [{ cell: 2, n: 128, ny: 64 }, { cell: 8, n: 128, ny: 40 }, { cell: 32, n: 128, ny: 24 }];
/** How far a distance is kept, in a level's cells; a bin's size, in cells. */
export const TRUNC = 6, BIN = 8;
/** How far the window steps when it moves (cells): an eighth of it, so walking about doesn't redo slabs every frame. */
export const STEP = 16;
/** Numbers a box takes in the list: x0, y0, z0, x1, y1, z1, then its colour r, g, b (linear 0..1). */
export const BOX = 9;
/** The picture's height: every level one above the other. */
export const NY = LEVELS.reduce((a, l) => a + l.ny, 0);

/** A box's signed distance from a point (negative inside), as the chip works it out. b: [x0, y0, z0, x1, y1, z1]. */
export function boxDistance(px, py, pz, b, o = 0) {
  const cx = (b[o] + b[o + 3]) / 2, cy = (b[o + 1] + b[o + 4]) / 2, cz = (b[o + 2] + b[o + 5]) / 2;
  const qx = Math.abs(px - cx) - (b[o + 3] - b[o]) / 2, qy = Math.abs(py - cy) - (b[o + 4] - b[o + 1]) / 2, qz = Math.abs(pz - cz) - (b[o + 5] - b[o + 2]) / 2;
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0), Math.max(qz, 0)) + Math.min(Math.max(qx, qy, qz), 0);
}

/**
 * The field's windows round the camera and what is due to be worked out. at() moves the windows (each level by whole
 * STEPs), next(budget) gives the next slabs to work out, ok(level) the box where the level can be read now.
 */
export class FieldPlan {
  constructor(levels = LEVELS) {
    this.levels = levels.map((l, i) => {
      const yoff = levels.slice(0, i).reduce((a, k) => a + k.ny, 0);
      // want: the window wanted (corner in cells: x, y, z); ok: the box of cells that hold what they should (null: none); queue: slabs to do
      return { ...l, i, yoff, want: null, ok: null, queue: [], done: 0 };
    });
    this.rev = 0;   // (bumped when the slabs' boxes have to be binned again: a window moved, or the shapes changed)
  }
  /** Moves the windows to keep (x, y, z) (world metres) near their middle; returns whether any moved. */
  at(x, y, z) {
    let moved = false;
    for (const L of this.levels) {
      const n = L.n, s = Math.min(STEP, n >> 2), half = n / 2, cx = Math.round((x / L.cell - half) / s) * s, cz = Math.round((z / L.cell - half) / s) * s;
      // (a quarter of the window below the camera, the rest above: what shades and bounces is mostly round and over it)
      const cy = Math.round((y / L.cell - L.ny / 4) / s) * s, w = L.want;
      if (w && Math.abs(x / L.cell - half - w[0]) < s * .75 && Math.abs(z / L.cell - half - w[2]) < s * .75 && Math.abs(y / L.cell - L.ny / 4 - w[1]) < s * .75) continue;
      if (w && w[0] === cx && w[1] === cy && w[2] === cz) continue;
      this.move(L, [cx, cy, cz]); moved = true;
    }
    if (moved) this.rev++;
    return moved;
  }
  move(L, want) {
    const w = L.want, n = L.n; L.want = want;
    // a move in height takes the whole level again (the picture doesn't wrap up and down); otherwise only what came in
    if (!w || w[1] !== want[1] || Math.abs(want[0] - w[0]) >= n || Math.abs(want[2] - w[2]) >= n) { L.ok = null; L.queue = [[want[0], want[2], n, n]]; return; }
    // what is still right: the cells in both windows (a slab that came in writes over cells that left)
    const o = L.ok, x0 = Math.max(want[0], w[0]), z0 = Math.max(want[2], w[2]), x1 = Math.min(want[0], w[0]) + n, z1 = Math.min(want[2], w[2]) + n;
    L.ok = o ? cut(o, [x0, want[1], z0, x1, want[1] + L.ny, z1]) : null;
    // the slabs that came in: a strip along x where it moved in x, then the rest along z
    const q = [];
    if (want[0] > w[0]) q.push([w[0] + n, want[2], want[0] - w[0], n]); else if (want[0] < w[0]) q.push([want[0], want[2], w[0] - want[0], n]);
    const xs = Math.max(want[0], w[0]), xe = Math.min(want[0], w[0]) + n;
    if (want[2] > w[2]) q.push([xs, w[2] + n, xe - xs, want[2] - w[2]]); else if (want[2] < w[2]) q.push([xs, want[2], xe - xs, w[2] - want[2]]);
    // (what was still to do of the old window and is in the new one is done again too: its cells hold nothing yet)
    for (const [ax, az, aw, ad] of L.queue) { const bx0 = Math.max(ax, want[0]), bz0 = Math.max(az, want[2]), bx1 = Math.min(ax + aw, want[0] + n), bz1 = Math.min(az + ad, want[2] + n); if (bx1 > bx0 && bz1 > bz0) q.push([bx0, bz0, bx1 - bx0, bz1 - bz0]); }
    L.queue = q.filter(s => s[2] > 0 && s[3] > 0);
    if (!L.queue.length) L.ok = [want[0], want[1], want[2], want[0] + n, want[1] + L.ny, want[2] + n];
  }
  /** Everything to be worked out again (the shapes changed). */
  redo() { for (const L of this.levels) if (L.want) { L.ok = null; L.queue = [[L.want[0], L.want[2], L.n, L.n]]; } this.rev++; }
  /**
   * The next slabs to work out, finest level first, no more than budget cells in all (a slab too big for what is left is
   * cut along x; at least one row of cells is given each call). Each: { level, x, y, z, w, h, d } in cells (world).
   * done(job) marks one as written.
   */
  next(budget) {
    const out = []; let left = budget;
    for (const L of this.levels) {
      while (L.queue.length && left > 0) {
        const [x, z, w, d] = L.queue[0], row = d * L.ny, take = Math.max(1, Math.min(w, Math.floor(left / row)));
        if (take * row > left && out.length) { left = 0; break; }
        out.push({ level: L.i, x, y: L.want[1], z, w: take, h: L.ny, d });
        left -= take * row;
        if (take >= w) L.queue.shift(); else L.queue[0] = [x + take, z, w - take, d];
      }
      if (left <= 0) break;
    }
    return out;
  }
  /** After the slabs next() gave are written: a level with none left can be read whole. */
  written() {
    for (const L of this.levels) if (L.want && !L.queue.length) L.ok = [L.want[0], L.want[1], L.want[2], L.want[0] + L.n, L.want[1] + L.ny, L.want[2] + L.n];
  }
  /** Cells still to work out, in all. */
  get pending() { let k = 0; for (const L of this.levels) for (const s of L.queue) k += s[2] * s[3] * L.ny; return k; }
  /** Every level can be read whole. */
  get ready() { return this.levels.every(L => L.want && !L.queue.length); }
  /**
   * Where level i can be read (world metres: x0, y0, z0, x1, y1, z1), kept in by margin cells (a read blends two cells,
   * and a slope reads one more each way), or null.
   */
  readable(i, margin = 1.5) {
    const L = this.levels[i], o = L.ok; if (!o) return null;
    const c = L.cell, m = margin * c;
    return [o[0] * c + m, o[1] * c + m, o[2] * c + m, o[3] * c - m, o[4] * c - m, o[5] * c - m];
  }
}
const cut = (a, b) => { const r = [Math.max(a[0], b[0]), Math.max(a[1], b[1]), Math.max(a[2], b[2]), Math.min(a[3], b[3]), Math.min(a[4], b[4]), Math.min(a[5], b[5])]; return r[3] > r[0] && r[4] > r[1] && r[5] > r[2] ? r : null; };

/**
 * The boxes near each bin of a level's window: a list of offsets (bins + 1, bins in rows along z) and the boxes' numbers.
 * boxes: Float32Array of BOX numbers a box; count: how many; L: the level ({ cell, n, want }); into: { offs, idx } grown
 * as needed (offs Uint32Array, idx Uint32Array). Returns { offs, idx, used, most } (used: numbers written to idx; most:
 * the most boxes in one bin).
 */
export function binBoxes(boxes, count, L, into = {}) {
  const nb = Math.ceil(L.n / BIN), bins = nb * nb, c = L.cell, reach = TRUNC * c, x0 = L.want[0] * c, z0 = L.want[2] * c, bw = BIN * c;
  const y0 = L.want[1] * c - reach, y1 = (L.want[1] + L.ny) * c + reach;
  const per = new Uint32Array(bins);
  const range = (b, o) => {
    if (b[o + 4] < y0 || b[o + 1] > y1) return null;
    const i0 = Math.max(0, Math.floor((b[o] - reach - x0) / bw)), i1 = Math.min(nb - 1, Math.floor((b[o + 3] + reach - x0) / bw));
    const k0 = Math.max(0, Math.floor((b[o + 2] - reach - z0) / bw)), k1 = Math.min(nb - 1, Math.floor((b[o + 5] + reach - z0) / bw));
    return i1 < i0 || k1 < k0 ? null : [i0, i1, k0, k1];
  };
  for (let j = 0; j < count; j++) { const r = range(boxes, j * BOX); if (r) for (let k = r[2]; k <= r[3]; k++) for (let i = r[0]; i <= r[1]; i++) per[k * nb + i]++; }
  let offs = into.offs; if (!offs || offs.length < bins + 1) offs = new Uint32Array(bins + 1);
  let total = 0, most = 0; for (let s = 0; s < bins; s++) { offs[s] = total; total += per[s]; if (per[s] > most) most = per[s]; } offs[bins] = total;
  let idx = into.idx; if (!idx || idx.length < total) idx = new Uint32Array(Math.max(64, Math.ceil(total * 1.25)));
  per.fill(0);
  for (let j = 0; j < count; j++) { const r = range(boxes, j * BOX); if (r) for (let k = r[2]; k <= r[3]; k++) for (let i = r[0]; i <= r[1]; i++) { const s = k * nb + i; idx[offs[s] + per[s]++] = j; } }
  return { offs, idx, used: total, most, nb };
}

/**
 * The distance a level's cell (world cell ix, iy, iz) holds, worked out on the CPU as the chip does (tests): the nearest of
 * the boxes binned near it and the ground (ground(x, z): its height, or null for none), kept to TRUNC cells.
 */
export function cellDistance(boxes, bins, L, ix, iy, iz, ground = null) {
  const c = L.cell, px = (ix + .5) * c, py = (iy + .5) * c, pz = (iz + .5) * c, nb = bins.nb;
  const bi = Math.min(nb - 1, Math.max(0, Math.floor((ix - L.want[0]) / BIN))), bk = Math.min(nb - 1, Math.max(0, Math.floor((iz - L.want[2]) / BIN))), s = bk * nb + bi;
  let d = TRUNC * c;
  for (let k = bins.offs[s]; k < bins.offs[s + 1]; k++) d = Math.min(d, boxDistance(px, py, pz, boxes, bins.idx[k] * BOX));
  if (ground) { const h = ground(px, pz); if (h != null) d = Math.min(d, (py - h) * GROUND_K); }
  return d;
}
/** The ground's height difference counts for this much distance (a slope makes the nearest ground nearer than straight down). */
export const GROUND_K = .9;

/**
 * Soft shadow along a ray through a distance function (the chip's sums, for tests): from p towards L (length 1), how much
 * light gets through, 0..1. dist(x, y, z) gives [distance, how far it can be trusted]; k: the sun's softness (bigger is
 * sharper); t0: where the ray starts; far: where it stops.
 */
export function softShadow(dist, px, py, pz, L, { k = 14, t0 = 1, far = 600, steps = 48 } = {}) {
  let res = 1, t = t0;
  for (let i = 0; i < steps && t < far; i++) {
    const [h, trust] = dist(px + L[0] * t, py + L[1] * t, pz + L[2] * t);
    if (h < trust * .95) res = Math.min(res, k * h / t);
    if (res < .01) return 0;
    t += Math.max(h, .02 * t + .2);
  }
  const r = Math.max(0, res); return r * r * (3 - 2 * r);
}

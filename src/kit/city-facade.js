// gs.city facade kit: what the people who live and work in a building have added to its front over the years (Rob's 11-30
// pick, fix 4 of the look comparison: "AC units, balconies, fire escapes, shutters, roof clutter").
//
// On the walled blocks (stone, brick, plaster, concrete, deco): many more air-con boxes under the windows (on every side, so
// an alley's walls are hung with them too), iron cages out from the lower windows with pots of plants in some, poles of
// washing out from a window, drainpipes down the walls on brackets, and roller shutters part way down over the shops (some
// shut). On the flat roofs: TV aerials and round water tanks on stands. How much of each comes from the city's style
// (FACADE_KIT: a hillside is hung all over, a downtown has a few) and the machine (busy). From the building's id, with random
// numbers of their own, so the city's layout is the same with or without it (City option street: false for none).
//
// Run twice with the same random numbers, as city-dress.js dressBuilding: when the city is made (into bits, the props: the
// air-con boxes, aerials and tanks), and when the building's chunk is (into its near-only buffers: the iron, the washing,
// the pipes and the shutters). Kit use only: city.js calls these.
import { BoxGeometry, BufferAttribute, Color, CylinderGeometry } from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { rng } from './math.js';

const C = hex => new Color(hex);
const NORMAL = [[0, -1], [1, 0], [0, 1], [-1, 0]];
const KERB = .15;

/** How much of each part a style gets, 0..1: ac (a window's air-con box), cages (an iron cage out from a lower window), washing (a pole of it out from a window), pipes (drainpipes a street wall), shutters (a shop's roller shutter, part way down), roofs (aerials and tanks on a flat roof). */
export const FACADE_KIT = {
  hillside: { ac: .2, cages: .2, washing: .1, pipes: 1, shutters: .45, roofs: .9 },
  oldtown: { ac: .09, cages: .07, washing: .05, pipes: 1, shutters: .35, roofs: .6 },
  harbour: { ac: .06, cages: .04, washing: .02, pipes: 1, shutters: .5, roofs: .4 },
  downtown: { ac: .04, cages: .01, washing: 0, pipes: .5, shutters: .25, roofs: .45 },
  beach: { ac: .07, cages: 0, washing: .02, pipes: .5, shutters: .2, roofs: .3 },
  marina: { ac: .04, cages: 0, washing: 0, pipes: .4, shutters: .15, roofs: .3 },
  suburb: { ac: 0, cages: 0, washing: 0, pipes: 0, shutters: 0, roofs: 0 },
  glades: { ac: .04, cages: 0, washing: .02, pipes: .5, shutters: .3, roofs: .3 },
};
const WALLED = new Set(['stone', 'brick', 'plaster', 'concrete', 'deco']);

function coloured(geo, hex) { const g = geo.index ? geo.toNonIndexed() : geo, n = g.attributes.position.count, c = new Float32Array(n * 3), col = C(hex); for (let i = 0; i < n; i++) col.toArray(c, i * 3); g.setAttribute('color', new BufferAttribute(c, 3)); g.deleteAttribute('uv'); return g; }
const at = (g, x, y, z) => { g.translate(x, y, z); return g; };
/** The kit's props: make() and the distances its simpler copies take over (as city-dress.js DRESS_SHAPES). */
export const FACADE_SHAPES = {
  // a TV aerial: a mast and its rods
  aerial: [() => mergeGeometries([coloured(at(new CylinderGeometry(.025, .03, 2.6, 5), 0, 1.3, 0), '#8a8c8e'),
    ...[1.6, 2.0, 2.35].map((y, i) => coloured(at(new BoxGeometry(1.2 - i * .3, .02, .02), 0, y, 0), '#9a9c9e')), coloured(at(new BoxGeometry(.02, .02, .9), 0, 2.5, 0), '#9a9c9e')]), [70]],
  // a round water tank on an iron stand
  rtank: [() => mergeGeometries([...[[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([x, z]) => coloured(at(new BoxGeometry(.08, 1.1, .08), x * .5, .55, z * .5), '#3a3a38')),
    coloured(at(new BoxGeometry(1.2, .06, 1.2), 0, 1.1, 0), '#3a3a38'), coloured(at(new CylinderGeometry(.6, .6, 1.4, 12), 0, 1.83, 0), '#d8d4c8'), coloured(at(new CylinderGeometry(.2, .2, .1, 8), 0, 2.58, 0), '#b8b4a8')]), [80]],
};

// a wall of a part: from a to b round it, its outward normal (nx, nz) and length (as city-dress.js side())
function side(p, s) {
  const ends = [[p.x1, p.z0, p.x0, p.z0], [p.x1, p.z1, p.x1, p.z0], [p.x0, p.z1, p.x1, p.z1], [p.x0, p.z0, p.x0, p.z1]][s], [nx, nz] = NORMAL[s];
  const [ax, az, bx, bz] = ends, L = Math.hypot(bx - ax, bz - az);
  return { ax, az, dx: (bx - ax) / L, dz: (bz - az) / L, nx, nz, L };
}
// a box against a wall: t along it, o out from it, y up (as city-dress.js wbox)
function wbox(q, w, t0, t1, o0, o1, y0, y1, col, under = true) {
  const x0 = w.ax + w.dx * t0 + w.nx * o0, z0 = w.az + w.dz * t0 + w.nz * o0, x1 = w.ax + w.dx * t1 + w.nx * o1, z1 = w.az + w.dz * t1 + w.nz * o1;
  q.slab(Math.min(x0, x1), y0, Math.min(z0, z1), Math.max(x0, x1), y1, Math.max(z0, z1), col, under);
}
// a flat quad on a wall, o out from it, facing out (t0..t1 along, y0..y1 up)
function wquad(q, w, t0, t1, o, y0, y1, col) {
  const P = (t, y) => [w.ax + w.dx * t + w.nx * o, y, w.az + w.dz * t + w.nz * o];
  q.quad(P(t0, y0), P(t1, y0), P(t1, y1), P(t0, y1), undefined, col);
}
// a hanging quad across a pole (u along the pole from the wall out, y down from it), both faces
function hang(q, w, t, u0, u1, y0, y1, col) {
  const P = (u, y) => [w.ax + w.dx * t + w.nx * u, y, w.az + w.dz * t + w.nz * u];
  q.quad(P(u0, y0), P(u1, y0), P(u1, y1), P(u0, y1), undefined, col); q.quad(P(u1, y0), P(u0, y0), P(u0, y1), P(u1, y1), undefined, col);
}

/**
 * One building's kit: into its chunk's near-only buffers D ('plain' coloured, 'metal'), or with D null only the props into bits.
 * base: where its storeys start; hole: its doorway; fronts: its shopLayout() fronts (shops); style, busy as city-street.js.
 */
export function facadeKit(b, F, D, { base, hole = null, fronts = null, style = 'downtown', busy = 1, bits = null }) {
  const K = FACADE_KIT[style] || FACADE_KIT.downtown, R = rng(b.id * 3301 + 911), p0 = b.parts[0], top = b.parts.at(-1), Ff = F.floor;
  const NO = { slab() {}, quad() {} }, pq = D ? D('plain') : NO, mq = D ? D('metal') : NO;
  const walled = WALLED.has(b.facade), streets = new Set(b.streets?.length ? b.streets : [b.face]);
  const floors = Math.max(1, Math.floor((p0.y1 - base) / Ff + .01));
  if (walled) for (let s = 0; s < 4; s++) {
    const w = side(p0, s), n = Math.max(1, Math.round(w.L / F.win)), bw = w.L / n, street = streets.has(s);
    for (let f = 1; f < Math.min(floors, 14); f++) {
      const y = base + f * Ff;
      if (y + Ff > p0.y1 + .01) break;
      for (let i = 0; i < n; i++) {
        const r = R(), t0 = (i + .24) * bw, t1 = (i + .76) * bw;
        // an air-con box under the window, to one side of it
        if (r < K.ac * busy * (street ? 1 : .7)) { const t = (i + (R() < .5 ? .3 : .7)) * bw; bits?.push({ kind: 'ac', x: w.ax + w.dx * t + w.nx * .02, y: y + Ff * .06, z: w.az + w.dz * t + w.nz * .02, s: .85 + R() * .3, rot: Math.atan2(w.nx, w.nz) }); continue; }
        // an iron cage out from a window low down on a street wall, plants in some
        if (street && f <= 5 && r < (K.ac + K.cages) * busy) {
          const y0 = y + Ff * .16, y1 = y + Ff * .86, d = .32 + R() * .12, bar = .022;
          wbox(mq, w, t0 - .06, t1 + .06, 0, d, y0 - .04, y0, null);                 // its floor
          wbox(mq, w, t0 - .06, t1 + .06, 0, d + .02, y1, y1 + .04, null);           // its top
          for (let k = 0; k <= 5; k++) { const t = t0 - .04 + (t1 - t0 + .08) * k / 5; wbox(mq, w, t - bar / 2, t + bar / 2, d - bar, d, y0, y1, null, false); }
          for (const t of [t0 - .05, t1 + .03]) wbox(mq, w, t, t + bar, 0, d, y0 + (y1 - y0) * .5, y0 + (y1 - y0) * .5 + bar, null, false);
          wbox(mq, w, t0 - .06, t1 + .06, d - .03, d, y0 + (y1 - y0) * .45, y0 + (y1 - y0) * .45 + .025, null, false);
          if (R() < .5) for (let k = 0; k < 3; k++) { const t = t0 + (t1 - t0) * (k + .5) / 3, h = .18 + R() * .25; wbox(pq, w, t - .08, t + .08, d * .3, d * .3 + .14, y0, y0 + .14, C('#8a4a2a')); wbox(pq, w, t - .12, t + .12, d * .2, d * .3 + .2, y0 + .14, y0 + .14 + h, C(R() < .5 ? '#3a6a2a' : '#4a7a34')); }
          continue;
        }
        // a pole of washing out from a window
        if (street && r < (K.ac + K.cages + K.washing) * busy) {
          const yp = y + Ff * .8, L = 1.1 + R() * .7, t = (i + .5) * bw;
          wbox(mq, w, t - .02, t + .02, 0, L, yp - .02, yp + .02, null);
          for (let u = .25; u < L - .2;) { const cw = .25 + R() * .35, ch = .4 + R() * .45; hang(pq, w, t, u, u + cw, yp - ch, yp, C(['#e8e4dc', '#3a5a9a', '#c83a3a', '#f0d040', '#4a8a5a', '#f2a0b0', '#2a2a2a', '#d8d0f0'][R() * 8 | 0])); u += cw + .06 + R() * .1; }
        }
      }
    }
    // drainpipes down a street wall on their brackets, near its ends (clear of a doorway)
    if (street && R() < K.pipes * busy && w.L > 4) {
      const col = C(R.pick(['#3a3c3e', '#5a4a3a', '#e0dcd2', '#6a6e70', '#4a3a30'])), ts = [.35 + R() * .3, ...(w.L > 14 && R() < .5 ? [w.L - .35 - R() * .3] : [])];
      for (const t of ts) {
        if (hole && hole.s === s && t > hole.t0 - .4 && t < hole.t1 + .4) continue;
        wbox(pq, w, t - .06, t + .06, .05, .17, (b.gy || 0) + KERB, p0.y1 - .2, col);
        wbox(pq, w, t - .09, t + .09, .02, .2, p0.y1 - .45, p0.y1 - .2, col);   // its hopper at the top
        for (let y = base + Ff * .5; y < p0.y1 - .5; y += Ff) wbox(mq, w, t - .09, t + .09, 0, .18, y, y + .04, null);   // brackets
      }
    }
  }
  // roller shutters over the shops, part way down (some shut), each in its housing under the fascia
  if (fronts && K.shutters > 0) for (const f of fronts) {
    const w = f.w, grey = C(R.pick(['#9a9c98', '#8a8c88', '#a8a49a', '#7a7e80'])), dark = grey.clone().multiplyScalar(.72), top0 = base - 1.12, gy = (b.gy || 0) + KERB;
    for (let k = 0; k < f.n; k++) {
      if (R() > K.shutters * busy) continue;
      const t0 = k * f.bw + .2, t1 = (k + 1) * f.bw - .2, shut = R() < .18, low = shut ? gy : top0 - (top0 - gy) * (.15 + R() * .35);
      if (hole && hole.s !== undefined && Math.abs(w.nx - NORMAL[hole.s][0]) < .01 && Math.abs(w.nz - NORMAL[hole.s][1]) < .01 && t1 > hole.t0 - .2 && t0 < hole.t1 + .2) continue;   // (never over the way in)
      wbox(pq, w, t0 - .05, t1 + .05, 0, .26, top0 - .3, top0 + .02, dark);   // its housing
      for (let y = top0 - .3, j = 0; y > low + .01; y -= .1, j++) wquad(pq, w, t0, t1, .1, Math.max(low, y - .1), y, j % 2 ? grey : dark);
      wbox(pq, w, t0, t1, .08, .14, low, low + .05, dark);   // its bottom rail
    }
  }
  // on a flat roof: aerials and round water tanks
  if (b.roof !== 'gable' && F.kind !== 'house' && K.roofs > 0) {
    const rw = top.x1 - top.x0, rd = top.z1 - top.z0, inset = 1.4, spot = () => ({ x: top.x0 + inset + R() * Math.max(0, rw - 2 * inset), z: top.z0 + inset + R() * Math.max(0, rd - 2 * inset) });
    for (let k = Math.round((1 + R() * 3) * K.roofs * busy); k-- > 0;) { const p = spot(); bits?.push({ kind: 'aerial', x: p.x, y: top.y1, z: p.z, s: .8 + R() * .5, rot: R() * 6 }); }
    if (R() < K.roofs * busy * .8) for (let k = 1 + (R() * 2 | 0); k-- > 0;) { const p = spot(); bits?.push({ kind: 'rtank', x: p.x, y: top.y1, z: p.z, s: .8 + R() * .4, rot: R() * 6 }); }
  }
}

// The geometry a coat of fur's layers share (fur.js): plain number work with nothing from the page, so a creature's coat can be
// made in its worker (creature-dress.js) as well as on the main thread. Kit use only.
import { BufferAttribute, BufferGeometry, Sphere } from 'three';
import { pickLists, slim } from '../slim.js';

const PI = Math.PI, TAU = PI * 2, mn = Math.min, mx = Math.max;
// ================================================================= the shell: one geometry every layer shares
const DOWN_AND_BACK = [0, -.55, -.83];
/**
 * The geometry a coat's layers share, from a mesh's geometry: the triangles where strands grow (with their own
 * picture coordinates), and two morph targets, [0] out along the normal by each point's strand length, [1] over
 * the way the strands lie. Options as fur()'s: length, where, index, tile, uv, flow, ease.
 */
export function shell(geo, o = {}) {
  const P = geo.attributes.position, N = geo.attributes.normal;
  if (!P || !N) throw new Error('gs.models.fur: the mesh needs positions and normals');
  const n = P.count, I = o.index || geo.index?.array || null, nt = Math.floor((I ? I.length : n) / 3), at = k => I ? I[k] : k;
  const base = o.length ?? .03, w = o.where, len = new Float32Array(n);
  for (let i = 0; i < n; i++) len[i] = base * mx(0, w ? typeof w === 'function' ? +w(i, P.getX(i), P.getY(i), P.getZ(i)) || 0 : w[i] : 1);
  // (vary: a coat is not one length all over: longer and shorter in patches a hand across, as a real animal's is, brushed and slept on)
  if (o.vary > 0) { const k = 1 / mx(1e-4, (o.patch || base * 6)), v = mn(1, o.vary); for (let i = 0; i < n; i++) if (len[i] > 0) { const x = P.getX(i) * k, y = P.getY(i) * k, z = P.getZ(i) * k; len[i] *= 1 + v * .45 * (Math.sin(x * 1.7 + Math.sin(z * 1.3) * 2) * Math.sin(y * 1.9 + Math.sin(x * 1.1) * 2) + .5 * Math.sin(z * 3.1 + y * 2.3)) / 1.5; } }
  // no strand longer than `thin` of how thick what it grows on is there (an ear, a thin tail, a leg stay the shape they are):
  // each point looks straight in through the mesh for the nearest point of the far side
  const thin = o.thin ?? .45;
  if (thin > 0 && nt) {
    let edge = 0; const some = mn(nt, 240); for (let t = 0; t < some; t++) { const a = at(t * 3), b = at(t * 3 + 1); edge += Math.hypot(P.getX(a) - P.getX(b), P.getY(a) - P.getY(b), P.getZ(a) - P.getZ(b)); }
    const cell = mx(edge / some * 1.6, base * .4, 1e-6), grid = new Map(), keyOf = (x, y, z) => (Math.floor(x / cell) * 73856093 ^ Math.floor(y / cell) * 19349663 ^ Math.floor(z / cell) * 83492791) | 0, seen = new Uint8Array(n);
    for (let k = 0; k < nt * 3; k++) { const v = at(k); if (seen[v]) continue; seen[v] = 1; const key = keyOf(P.getX(v), P.getY(v), P.getZ(v)); let l = grid.get(key); if (!l) grid.set(key, l = []); l.push(v); }
    for (let i = 0; i < n; i++) {
      if (!(len[i] > 0)) continue;
      const x = P.getX(i), y = P.getY(i), z = P.getZ(i), nx = N.getX(i), ny = N.getY(i), nz = N.getZ(i), far = len[i] / thin; let thick = far;
      for (let s = cell * .5; s < far + cell && s - cell < thick; s += cell * .5) {
        const l = grid.get(keyOf(x - nx * s, y - ny * s, z - nz * s)); if (!l) continue;
        for (const q of l) {
          if (N.getX(q) * nx + N.getY(q) * ny + N.getZ(q) * nz > -.2) continue;
          const dx = x - P.getX(q), dy = y - P.getY(q), dz = z - P.getZ(q), d = dx * nx + dy * ny + dz * nz; if (d <= 0 || d >= thick) continue;
          if (dx * dx + dy * dy + dz * dz - d * d < cell * cell) thick = d;
        }
      }
      if (thick < far) len[i] = thick * thin;
    }
  }
  // strands shorten toward where none grow (a nose, a claw, the rim of an eye) and between long and short, so a coat has no cliff in it
  const step = base * (o.ease ?? .5);
  for (let pass = 0; pass < 6; pass++) {
    let moved = false;
    for (let t = 0; t < nt; t++) { const a = at(t * 3), b = at(t * 3 + 1), c = at(t * 3 + 2), m = mn(len[a], len[b], len[c]) + step; if (len[a] > m) { len[a] = m; moved = true; } if (len[b] > m) { len[b] = m; moved = true; } if (len[c] > m) { len[c] = m; moved = true; } }
    if (!moved) break;
  }
  // where each point is in the picture. 'box': the picture laid on from whichever side a triangle faces most (strands
  // on end don't care which way up it is); a crown: strands streaming out from one point of a head, round and down
  const cr = o.uv && o.uv !== 'box' ? o.uv : null, tile = 1 / (o.tile || .1);
  let C, Ax, E1, E2, R, around;
  if (cr) {
    C = cr.centre || [0, 0, 0]; const k = cr.crown || [C[0], C[1] + 1, C[2]], d = [k[0] - C[0], k[1] - C[1], k[2] - C[2]]; R = Math.hypot(d[0], d[1], d[2]) || 1; Ax = d.map(v => v / R);
    const s = Math.abs(Ax[1]) < .9 ? [0, 1, 0] : [1, 0, 0]; E1 = [Ax[1] * s[2] - Ax[2] * s[1], Ax[2] * s[0] - Ax[0] * s[2], Ax[0] * s[1] - Ax[1] * s[0]]; const l = Math.hypot(E1[0], E1[1], E1[2]); E1 = E1.map(v => v / l);
    E2 = [Ax[1] * E1[2] - Ax[2] * E1[1], Ax[2] * E1[0] - Ax[0] * E1[2], Ax[0] * E1[1] - Ax[1] * E1[0]];
    around = cr.around ?? mx(1, Math.round(TAU * R * tile * .8));   // (whole pictures round the head, so the join doesn't show)
  }
  const polar = v => { const x = P.getX(v) - C[0], y = P.getY(v) - C[1], z = P.getZ(v) - C[2], r = Math.hypot(x, y, z) || 1e-9, ca = mx(-1, mn(1, (x * Ax[0] + y * Ax[1] + z * Ax[2]) / r)); return [Math.atan2(x * E2[0] + y * E2[1] + z * E2[2], x * E1[0] + y * E1[1] + z * E1[2]), Math.acos(ca)]; };
  const slot = new Int32Array(n * 4).fill(-1), src = [], uv = [], idx = [];
  const corner = (v, k, u, w2) => { let j = k < 0 ? -1 : slot[v * 4 + k]; if (j < 0) { j = src.length; if (k >= 0) slot[v * 4 + k] = j; src.push(v); uv.push(u, w2); } idx.push(j); };
  for (let t = 0; t < nt; t++) {
    const a = at(t * 3), b = at(t * 3 + 1), c = at(t * 3 + 2); if (len[a] + len[b] + len[c] <= 0) continue;
    if (cr) {
      // (a point at the crown itself has no way round of its own: in each triangle it takes its neighbours')
      const q = [polar(a), polar(b), polar(c)], pole = q.map(p => p[1] < 1e-4 || p[1] > PI - 1e-4), real = q.filter((p, i) => !pole[i]).map(p => p[0]), split = real.length > 1 && mx(...real) - mn(...real) > PI;
      const ph = q.map((p, i) => pole[i] ? null : split && p[0] < 0 ? p[0] + TAU : p[0]), mean = real.length ? ph.reduce((s2, p) => s2 + (p ?? 0), 0) / real.length : 0;
      [a, b, c].forEach((v, i) => corner(v, pole[i] ? -1 : split && q[i][0] < 0 ? 1 : 0, (ph[i] ?? mean) / TAU * around, q[i][1] * R * tile));
    } else {
      const ax = P.getX(a), ay = P.getY(a), az = P.getZ(a), ux = P.getX(b) - ax, uy = P.getY(b) - ay, uz = P.getZ(b) - az, vx = P.getX(c) - ax, vy = P.getY(c) - ay, vz = P.getZ(c) - az;
      const fx = Math.abs(uy * vz - uz * vy), fy = Math.abs(uz * vx - ux * vz), fz = Math.abs(ux * vy - uy * vx), k = fx >= fy && fx >= fz ? 0 : fy >= fz ? 1 : 2;
      for (const v of [a, b, c]) { const x = P.getX(v), y = P.getY(v), z = P.getZ(v); corner(v, k, (k === 0 ? z : x) * tile + k * .37, (k === 1 ? z : y) * tile + k * .61); }
    }
  }
  const m = src.length, g = new BufferGeometry();
  const own = pickLists(geo, ['position', 'normal', 'skinIndex', 'skinWeight'], src);   // (kept as the mesh keeps them: slim.js)
  for (const name in own) g.setAttribute(name, own[name]);
  // each point's colour, and in its alpha how thick the coat is there: the picture's strands are that much lower, so
  // toward where none grow a coat thins out strand by strand instead of ending at a triangle's edge
  // (cover: how thick it is besides, 0..1 a point: a beard thinning out toward its edges strand by strand however long it is there)
  const ca = geo.attributes.color, co = o.colors, cv = o.cover, full = base * .12, Cc = new Float32Array(m * 4);
  for (let i = 0; i < m; i++) {
    const v = src[i], k = mn(1, len[v] / full);
    Cc[i * 4] = co ? co[v * 3] : ca ? ca.getX(v) : 1; Cc[i * 4 + 1] = co ? co[v * 3 + 1] : ca ? ca.getY(v) : 1; Cc[i * 4 + 2] = co ? co[v * 3 + 2] : ca ? ca.getZ(v) : 1; Cc[i * 4 + 3] = k * k * (3 - 2 * k) * (cv ? mx(0, mn(1, cv[v])) : 1);
  }
  g.setAttribute('color', new BufferAttribute(Cc, 4));
  g.setAttribute('uv', new BufferAttribute(new Float32Array(uv), 2));
  g.setIndex(new BufferAttribute(m > 65535 ? new Uint32Array(idx) : new Uint16Array(idx), 1));
  // the two ways a layer moves: out, and over the way the strands lie (what of that runs along the surface)
  const out = new Float32Array(m * 3), over = new Float32Array(m * 3), fl = o.flow, F = Array.isArray(fl) ? fl : DOWN_AND_BACK, droop = cr ? cr.droop ?? .35 : 0; let longest = 0;
  for (let i = 0; i < m; i++) {
    const v = src[i], l = len[v], x = P.getX(v), y = P.getY(v), z = P.getZ(v); if (l > longest) longest = l;
    let nx = N.getX(v), ny = N.getY(v), nz = N.getZ(v); const nl = Math.hypot(nx, ny, nz) || 1; nx /= nl; ny /= nl; nz /= nl;   // (a normal kept in bytes is not quite one long: slim.js)
    let f = F;
    if (typeof fl === 'function') f = fl(x, y, z, nx, ny, nz) || F;
    else if (cr && !Array.isArray(fl)) {   // (away from the crown, and down a little)
      const dx = x - C[0], dy = y - C[1], dz = z - C[2], r = Math.hypot(dx, dy, dz) || 1e-9, ca = (dx * Ax[0] + dy * Ax[1] + dz * Ax[2]) / r; let ex = dx / r * ca - Ax[0], ey = dy / r * ca - Ax[1], ez = dz / r * ca - Ax[2]; const e = Math.hypot(ex, ey, ez) || 1;
      f = [ex / e, ey / e - droop, ez / e];
    }
    const d = f[0] * nx + f[1] * ny + f[2] * nz;
    out[i * 3] = nx * l; out[i * 3 + 1] = ny * l; out[i * 3 + 2] = nz * l;
    over[i * 3] = (f[0] - d * nx) * l; over[i * 3 + 1] = (f[1] - d * ny) * l; over[i * 3 + 2] = (f[2] - d * nz) * l;
  }
  g.morphAttributes.position = [new BufferAttribute(out, 3), new BufferAttribute(over, 3)]; g.morphTargetsRelative = true;
  if (!geo.boundingSphere) geo.computeBoundingSphere();
  g.boundingSphere = new Sphere(geo.boundingSphere.center.clone(), geo.boundingSphere.radius + longest * 1.6);
  g.userData.fur = { longest, tris: idx.length / 3, points: m };
  return slim(g, { force: true });   // (its colours as half floats; the lists picked from the mesh are small already)
}


// The number work of two of gen-styles.js's looks: built again from blocks (blocks(): from a thing's triangles and their colours
// to the faces of the blocks that show) and a cartoon's outline (outline(): each part's hull, pushed out along its normals).
// Plain arrays in and out with nothing from the page, so it runs in a background worker (job-worker.js) while a thing is
// being made, or here. Kit use only.
import { Box3, BufferAttribute, BufferGeometry, Color, DoubleSide, Float32BufferAttribute, Ray, Vector3 } from 'three';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { MeshBVH } from 'three-mesh-bvh';
import { wireOf } from '../geo-wire.js';

// toy brick colours: what a 'made of lego' thing's colours snap to
const BRICK = ['#c4281c', '#0d69ac', '#f5cd30', '#287f47', '#f2f3f3', '#1b2a34', '#da8540', '#d7c599', '#5f3a24', '#a0a5a9', '#6c6e68', '#a4bd47', '#e8a6c4', '#6b3f8e', '#9ac4e2', '#184632'].map(c => new Color(c));
const GLASS = new Color('#cfe6f2');
const nearestBrick = col => { let best = BRICK[0], d = 9; for (const b of BRICK) { const e = (b.r - col.r) ** 2 + (b.g - col.g) ** 2 + (b.b - col.b) ** 2; if (e < d) { d = e; best = b; } } return best; };
/**
 * P (each triangle's corners, Float32Array), C (each triangle's colour, Float64Array), G (1: a clear one, Uint8Array), kind
 * ('voxel' | 'pixel' | 'bricks'): { VP, VN, VC, GP, GN, GC } the solid and the clear blocks' faces (Float32Arrays).
 */
export function blockArrays({ P, C, G, kind }) {
  const v = new Vector3(), col = new Color();
  const geo = new BufferGeometry(); geo.setAttribute('position', new Float32BufferAttribute(P, 3));
  const bvh = new MeshBVH(geo), IX = geo.index.array, tri0 = f => Math.floor(IX[f * 3] / 3), bb = new Box3().setFromBufferAttribute(geo.attributes.position), size = bb.getSize(new Vector3());
  const N = kind === 'voxel' ? 18 : 14, c = Math.max(size.x, size.y, size.z) / N, cy = kind === 'bricks' ? c * 1.2 : c;
  const nx = Math.max(1, Math.ceil(size.x / c)), ny = Math.max(1, Math.ceil(size.y / cy)), nz = Math.max(1, Math.ceil(size.z / c));
  const o = new Vector3(bb.min.x + (size.x - nx * c) / 2, bb.min.y, bb.min.z + (size.z - nz * c) / 2);
  const fill = new Int32Array(nx * ny * nz).fill(-1), clear = new Uint8Array(nx * ny * nz), cols = [], hit = { point: new Vector3(), distance: 0, faceIndex: 0 }, reach = Math.hypot(c, cy, c) * .5;
  const id = (x, y, z) => x + nx * (y + ny * z);
  // a triangle's colour as blocks show it: in fewer steps (pixel) or the nearest toy colour (bricks)
  const tone = (f, out) => {
    f = tri0(f); out.setRGB(C[f * 3], C[f * 3 + 1], C[f * 3 + 2]);
    if (kind === 'pixel') { out.convertLinearToSRGB(); out.setRGB(Math.round(out.r * 5) / 5, Math.round(out.g * 5) / 5, Math.round(out.b * 5) / 5).convertSRGBToLinear(); }
    if (kind === 'bricks') out.copy(G[f] ? GLASS : nearestBrick(out));
    return out;
  };
  for (let z = 0; z < nz; z++) for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) {
    v.set(o.x + (x + .5) * c, o.y + (y + .5) * cy, o.z + (z + .5) * c);
    if (!bvh.closestPointToPoint(v, hit, 0, reach)) continue;
    fill[id(x, y, z)] = cols.length / 3; clear[id(x, y, z)] = G[tri0(hit.faceIndex)]; tone(hit.faceIndex, col); cols.push(col.r, col.g, col.b);
  }
  // the faces that show: a block's side with no block beyond it (a clear block's, none at all), each coloured by what is
  // seen from that side (a ray in from outside: a car's side is its paint, not the seat nearest the block's middle), and a
  // stud on each brick with nothing on top
  const VP = [], VN = [], VC = [], GP = [], GN = [], GC = [], fc = new Color(), ray = new Ray(), FACES = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
  let P_ = VP, N_ = VN, C_ = VC;
  const tri = (p, n, cl) => { P_.push(...p); N_.push(...n); C_.push(cl.r, cl.g, cl.b); };
  const quad = (pts, n, cl) => { for (const i of [0, 1, 2, 0, 2, 3]) tri(pts[i], n, cl); };
  const stud = (cx, top, cz, cl) => {
    const r = c * .3, h = cy * .16, s = 10, lid = cl.clone().multiplyScalar(1.04);
    for (let i = 0; i < s; i++) {
      const a0 = i / s * Math.PI * 2, a1 = (i + 1) / s * Math.PI * 2, x0 = cx + Math.cos(a0) * r, z0 = cz + Math.sin(a0) * r, x1 = cx + Math.cos(a1) * r, z1 = cz + Math.sin(a1) * r, am = (a0 + a1) / 2;
      quad([[x0, top, z0], [x0, top + h, z0], [x1, top + h, z1], [x1, top, z1]], [Math.cos(am), 0, Math.sin(am)], cl);
      for (const q of [[cx, top + h, cz], [x1, top + h, z1], [x0, top + h, z0]]) tri(q, [0, 1, 0], lid);
    }
  };
  for (let z = 0; z < nz; z++) for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) {
    const i0 = id(x, y, z), k = fill[i0]; if (k < 0) continue;
    const x0 = o.x + x * c, x1 = x0 + c, y0 = o.y + y * cy, y1 = y0 + cy, z0 = o.z + z * c, z1 = z0 + c, see = clear[i0];
    const shade = 1 + (((x * 73856093) ^ (y * 19349663) ^ (z * 83492791)) % 7 - 3) * .012;   // (each block a touch lighter or darker: they read as blocks)
    if (see) { P_ = GP; N_ = GN; C_ = GC; } else { P_ = VP; N_ = VN; C_ = VC; }
    for (const [dx, dy, dz] of FACES) {
      const X = x + dx, Y = y + dy, Z = z + dz, j = X >= 0 && X < nx && Y >= 0 && Y < ny && Z >= 0 && Z < nz ? id(X, Y, Z) : -1;
      if (j >= 0 && fill[j] >= 0 && (see || !clear[j])) continue;
      fc.setRGB(cols[k * 3], cols[k * 3 + 1], cols[k * 3 + 2]);
      if (!see) {
        ray.origin.set(o.x + (x + .5 + dx * 1.2) * c, o.y + (y + .5 + dy * 1.2) * cy, o.z + (z + .5 + dz * 1.2) * c); ray.direction.set(-dx, -dy, -dz);
        const h = bvh.raycastFirst(ray, DoubleSide, 0, Math.max(c, cy) * 2.2);
        if (h && !G[tri0(h.faceIndex)]) tone(h.faceIndex, fc);
      }
      fc.multiplyScalar(shade);
      if (dx === 1) quad([[x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [x1, y0, z1]], [1, 0, 0], fc);
      else if (dx === -1) quad([[x0, y0, z1], [x0, y1, z1], [x0, y1, z0], [x0, y0, z0]], [-1, 0, 0], fc);
      else if (dy === 1) { quad([[x0, y1, z0], [x0, y1, z1], [x1, y1, z1], [x1, y1, z0]], [0, 1, 0], fc); if (kind === 'bricks') stud(x0 + c / 2, y1, z0 + c / 2, fc); }
      else if (dy === -1) quad([[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]], [0, -1, 0], fc);
      else if (dz === 1) quad([[x1, y0, z1], [x1, y1, z1], [x0, y1, z1], [x0, y0, z1]], [0, 0, 1], fc);
      else quad([[x0, y0, z0], [x0, y1, z0], [x1, y1, z0], [x1, y0, z0]], [0, 0, -1], fc);
    }
  }
  const f = a => new Float32Array(a);
  return { VP: f(VP), VN: f(VN), VC: f(VC), GP: f(GP), GN: f(GN), GC: f(GC) };
}

/**
 * A cartoon's outlines: for each part { P (its points, Float32Array), norm (P's 'normalized'), I (its triangles, or null), k
 * (how far out, in its own units) }, the hull: its points joined where they meet, pushed out along their normals. The hulls'
 * geometry (outlineGeos), or as arrays to send back (outlineArrays: geo-wire.js).
 */
export function outlineGeos(parts) {
  return parts.map(({ P: A, norm, I, k }) => {
    const src = new BufferGeometry(); src.setAttribute('position', new BufferAttribute(A, 3, norm)); if (I) src.setIndex(new BufferAttribute(I, 1));
    const g = mergeVertices(src, 1e-4); g.computeVertexNormals();
    const P = g.attributes.position, N = g.attributes.normal;
    for (let i = 0; i < P.count; i++) P.setXYZ(i, P.getX(i) + N.getX(i) * k, P.getY(i) + N.getY(i) * k, P.getZ(i) + N.getZ(i) * k);
    g.deleteAttribute('normal');
    return g;
  });
}
export function outlineArrays(parts) { const w = wireOf(outlineGeos(parts)); return { lists: w.lists, attrs: w.attrs, geos: w.geos }; }

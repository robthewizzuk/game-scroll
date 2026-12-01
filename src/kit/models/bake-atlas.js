// Where people's near levels keep their baked fine surface on the graphics chip (bake-normals.js makes each piece's picture): one list
// of 512 x 512 pictures (a texture array, four bytes a texel: about 1.4 MB a layer with its smaller copies), shared by everyone, each
// piece's picture in a square of it (512, 256, 128 or 64 a side: halves of halves, so a square that is let go joins its other half
// again). A piece takes its square only while someone in it is drawn at the near level, and lets it go a while after nobody is: a
// city's hundred people do not hold a hundred heads' pictures, only the dozen or so near the camera. Everyone in the same cut of
// clothes shares the one square of it. Where a square goes is written into the near level's points (gsBake: across, up, layer).
// Shader side: hd3d-gpu.js bakedNormal (WebGPU only: on WebGL the near level is not drawn). Kit use only (human.js).
import { DataArrayTexture, RGBAFormat, UnsignedByteType, LinearFilter, LinearMipmapLinearFilter, ClampToEdgeWrapping } from 'three';

export const SIDE = 512;
/** The most layers (a 64th of a layer is a square of 64), so at most this many times 1.4 MB; past it a near level is not drawn. */
export const MOST = 32;
/** Seconds a piece's picture is kept with nobody near in it. */
export const KEEP = 20;
const FLAT = 64;   // (the first square of the first layer: "no change", for what is drawn as it was: a face, a hand, a piece with no picture)

const free = new Map(), placed = new WeakMap(), resident = new Map();   // side -> [{ layer, x, y }]; a piece's near level -> its square; geometry -> when last drawn
let tex = null, layers = 0, data = null, clock = 0, whole = false;
const nodes = new Set();
/** Everything one would want to see or test: layers in use, squares taken. */
export const ATLAS = { get tex() { return tex || grow(1) && tex; }, get layers() { return layers; }, taken: 0, uploads: 0 };

// one more layer (or the first): a new array of them, the old ones copied in, every shader reading it pointed at the new one
function grow(n = layers * 2 || 1) {
  n = Math.min(MOST, n); if (n <= layers) return false;
  const was = data, d = new Uint8Array(SIDE * SIDE * 4 * n).fill(128); if (was) d.set(was);
  const t = new DataArrayTexture(d, SIDE, SIDE, n);
  t.format = RGBAFormat; t.type = UnsignedByteType; t.magFilter = LinearFilter; t.minFilter = LinearMipmapLinearFilter; t.generateMipmaps = true;
  t.wrapS = t.wrapT = ClampToEdgeWrapping; t.anisotropy = 4; t.name = 'human:baked detail'; t.needsUpdate = true;
  // (until the chip has it whole, a layer written is not sent alone: three sends only the layers it is told of, and a new array's others
  // would be left empty on the chip, read as a normal lying flat along the surface, and black)
  whole = true; t.onUpdate = () => { if (tex === t) whole = false; };
  for (let L = layers; L < n; L++) (free.get(SIDE) || free.set(SIDE, []).get(SIDE)).push({ layer: L, x: 0, y: 0 });
  if (!layers) take(FLAT);   // (the flat square: always there, never written)
  const old = tex; tex = t; data = d; layers = n;
  for (const node of nodes) node.value = t;
  old?.dispose();
  return true;
}
/** A shader's texture node reading the array (hd3d-gpu.js): pointed at the new one each time the array grows. */
export function atlasNode(node) { nodes.add(node); return node; }

// a free square of side s: one of that size, or half of a bigger one (its other half kept free), or a new layer
function take(s) {
  const l = free.get(s); if (l?.length) return l.pop();
  if (s >= SIDE) return grow() ? take(s) : null;
  const big = take(s * 2); if (!big) return null;
  (free.get(s) || free.set(s, []).get(s)).push({ layer: big.layer, x: big.x + s, y: big.y }, { layer: big.layer, x: big.x, y: big.y + s }, { layer: big.layer, x: big.x + s, y: big.y + s });
  return { layer: big.layer, x: big.x, y: big.y };
}
// a square back: with its three others free too, the bigger square they make is free instead
function give(q, s) {
  if (s < SIDE) {
    const S = s * 2, bx = q.x - q.x % S, by = q.y - q.y % S, l = free.get(s) || [];
    const sib = [[bx, by], [bx + s, by], [bx, by + s], [bx + s, by + s]].filter(([x, y]) => x !== q.x || y !== q.y);
    const at = sib.map(([x, y]) => l.findIndex(f => f.layer === q.layer && f.x === x && f.y === y));
    if (at.every(i => i >= 0)) { for (const i of at.sort((a, b) => b - a)) l.splice(i, 1); return give({ layer: q.layer, x: bx, y: by }, S); }
  }
  (free.get(s) || free.set(s, []).get(s)).push(q);
}

// a piece's picture into a square of the array (or the square it has already)
function place(near) {
  let p = placed.get(near);
  if (p) { p.refs++; return p; }
  const q = take(near.size); if (!q) return null;
  const S = near.size, m = near.map, base = q.layer * SIDE * SIDE * 4;
  for (let y = 0; y < S; y++) data.set(m.subarray(y * S * 4, (y + 1) * S * 4), base + ((q.y + y) * SIDE + q.x) * 4);
  if (!whole) tex.addLayerUpdate(q.layer); tex.needsUpdate = true;
  placed.set(near, p = { ...q, side: S, refs: 1 }); ATLAS.taken++; ATLAS.uploads++;
  return p;
}
function unplace(near) {
  const p = placed.get(near); if (!p || --p.refs > 0) return;
  placed.delete(near); ATLAS.taken--; give({ layer: p.layer, x: p.x, y: p.y }, p.side);
}

/**
 * A near level's geometry ready to draw: each of its pieces' pictures in a square, and where each is written into its points.
 * Returns false if the array is full (draw the close level instead). Cheap when it is ready already.
 */
export function ready(geo) {
  const b = geo.userData.bake; if (!b) return false;
  clock = performance.now() / 1000;
  if (resident.has(geo)) { resident.set(geo, clock); return true; }
  if (!tex) grow(1);
  const got = [];
  for (const sp of b.spans) {
    if (!sp.near) continue;
    const p = place(sp.near); if (!p) { for (const n of got) unplace(n); return false; }
    got.push(sp.near);
  }
  const A = geo.attributes.gsBake, x = A.isInterleavedBufferAttribute, arr = x ? A.data.array : A.array, st = x ? A.data.stride : 3, o = x ? A.offset : 0, inv = 1 / SIDE;
  for (const sp of b.spans) {
    const p = sp.near ? placed.get(sp.near) : null;
    for (let j = sp.start; j < sp.start + sp.count; j++) {
      const k = j * st + o;
      if (p) { arr[k] = (p.x + b.uv[j * 2] * p.side) * inv; arr[k + 1] = (p.y + b.uv[j * 2 + 1] * p.side) * inv; arr[k + 2] = p.layer; }
      else { arr[k] = arr[k + 1] = FLAT / 2 * inv; arr[k + 2] = 0; }
    }
  }
  (x ? A.data : A).needsUpdate = true;
  resident.set(geo, clock); sweep();
  return true;
}
/** The near level was drawn (each frame it is: its pictures are kept). */
export function seen(geo) { if (resident.has(geo)) resident.set(geo, performance.now() / 1000); }
// what nobody has drawn near for KEEP seconds lets its squares go
function sweep() {
  for (const [geo, t] of resident) {
    if (clock - t < KEEP) continue;
    resident.delete(geo);
    for (const sp of geo.userData.bake.spans) if (sp.near) unplace(sp.near);
  }
}
/** Lets every square go (gs.models.human clear()). */
export function atlasClear() { for (const geo of [...resident.keys()]) { resident.set(geo, -Infinity); } clock = Infinity; sweep(); clock = 0; }

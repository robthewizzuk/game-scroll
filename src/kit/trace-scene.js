// The traced level's list (ray traced reflections, hd3d-gpu-trace.js): which of a scene's meshes go
// into the copy the rays are sent through, which of them stand still and which move (a block for each
// shape, placed by its mesh every frame), and the plain arrays trace-build.js makes the blocks from.
// Looked at again every so often: things added, taken away, reshaped, set moving or come to rest ask
// for the blocks they are in to be made again.
// The still things are in parts, a block a part (our own take on the partitioned top level that the
// newest ray tracing chips have, which WebGPU can't reach): a thing's part is the square of a grid on
// the ground its middle stands in, the grid's squares as big as the thing (a floor, a city chunk's
// meshes: a coarser square of their own, so a big thing is not in the same part as every small one
// near it). A thing added, taken away or set moving makes only its part again, so a city building
// the street ahead remakes that street's part and none of the rest, where it made the whole still
// level again before (and sent it all to the chip again).
// What it leaves out: skinned and morphing meshes, copies (instanced sets), see-through and cut-out
// materials, lines and points. Those still show in reflections where they are on screen.
// Needs nothing from the page beyond a 2D canvas for a texture's average colour (without one: white).
// Kit use only.
import { ORIGIN } from './origin.js';
import { eachShown } from './scene-list.js';
const BACK = 1, SETTLE = 8, SETTLE_OVER = 24, GLOWS = 127, OTHERS = 48;
// CELL: the grid's smallest square (m); PARTS: the most parts (more, and the squares are made twice as big)
const CELL = 64, PARTS = 64;
// A thing's matrix in the world's own numbers: while a view draws, matrixWorld is about the drawing's centre (origin.js),
// and the copy is kept in the world's numbers so a move of that centre moves nothing in it (rays are sent with it added back)
const OWN = new Float64Array(16);
export function ownMatrix(e) { for (let i = 0; i < 16; i++) OWN[i] = e[i]; OWN[12] += ORIGIN.x; OWN[14] += ORIGIN.z; return OWN; }
const mats = o => { const m = o.userData.gsGlMat || o.material; return Array.isArray(m) ? m : [m]; };
const solid = m => !!m && m.visible !== false && !m.transparent && !(m.alphaTest > 0) && !m.alphaHash && m.side !== BACK && m.colorWrite !== false && !m.wireframe
  && (m.isMeshStandardMaterial || m.isMeshBasicMaterial || m.isMeshLambertMaterial || m.isMeshPhongMaterial || m.isMeshToonMaterial);
const shapeOf = o => o.userData.gsLod?.base || o.geometry;
/** Does this mesh go into the traced level? (bits: the layers its things are drawn from.) */
export function traceable(o, bits = 1) {
  if (!o.isMesh || o.isSkinnedMesh || o.isInstancedMesh || o.isBatchedMesh || o.morphTargetInfluences?.length) return false;
  const ud = o.userData; if (ud.gsTwin || ud.decal || ud.noTrace || o.name === 'gs-batch' || !(o.layers.mask & bits)) return false;
  const p = shapeOf(o)?.attributes?.position; if (!p || p.count < 3) return false;
  return mats(o).some(solid);
}

// a texture's average colour, in linear light (once a texture; white where it can't be read)
const AVG = new WeakMap(); let pad = null;
const lin = c => (c <= .04045 ? c / 12.92 : Math.pow((c + .055) / 1.055, 2.4));
function average(tex) {
  if (!tex?.image) return null;
  let a = AVG.get(tex); if (a && a.v === tex.version) return a.c;
  let c = null; const im = tex.image, srgb = tex.colorSpace === 'srgb';
  try {
    if (im.data && im.width) {
      // a data texture: a few hundred of its pixels
      const d = im.data, ch = d.length / (im.width * im.height) | 0, n = im.width * im.height, st = Math.max(1, n / 256 | 0), k = d instanceof Uint8Array || d instanceof Uint8ClampedArray ? 1 / 255 : 1;
      let r = 0, g = 0, b = 0, m = 0;
      for (let i = 0; i < n; i += st) { const R = d[i * ch] * k, G = ch > 1 ? d[i * ch + 1] * k : R, B = ch > 2 ? d[i * ch + 2] * k : R; r += srgb ? lin(R) : R; g += srgb ? lin(G) : G; b += srgb ? lin(B) : B; m++; }
      c = [r / m, g / m, b / m];
    } else if (typeof document !== 'undefined' && (im.width || im.videoWidth)) {
      pad ||= Object.assign(document.createElement('canvas'), { width: 8, height: 8 }).getContext('2d', { willReadFrequently: true });
      pad.clearRect(0, 0, 8, 8); pad.drawImage(im, 0, 0, 8, 8);
      const d = pad.getImageData(0, 0, 8, 8).data; let r = 0, g = 0, b = 0;
      for (let i = 0; i < 256; i += 4) { r += srgb ? lin(d[i] / 255) : d[i] / 255; g += srgb ? lin(d[i + 1] / 255) : d[i + 1] / 255; b += srgb ? lin(d[i + 2] / 255) : d[i + 2] / 255; }
      c = [r / 64, g / 64, b / 64];
    }
  } catch (e) { c = null; }
  AVG.set(tex, { v: tex.version, c });
  return c;
}
/** Is it polished metal? (A traced hit shows such a thing's surroundings in its colour, not the light on it.) */
export const metalOf = m => m.metalness >= .5 && !m.isMeshBasicMaterial;
/** A material's colour as the traced level keeps it: [r, g, b] in linear light (an unlit material keeps none: it only glows). */
export function colourOf(m) {
  if (m.isMeshBasicMaterial) return [0, 0, 0];
  const c = m.color, a = average(m.map), k = metalOf(m) ? 1 : 1 - Math.min(1, m.metalness || 0);
  return [c.r * k * (a ? a[0] : 1), c.g * k * (a ? a[1] : 1), c.b * k * (a ? a[2] : 1)];
}
/** A material's own light: [r, g, b], or null when it gives none. */
export function glowOf(m, out = [0, 0, 0]) {
  if (m.isMeshBasicMaterial) { const c = m.color, a = average(m.map); out[0] = c.r * (a ? a[0] : 1); out[1] = c.g * (a ? a[1] : 1); out[2] = c.b * (a ? a[2] : 1); return out; }
  const e = m.emissive, k = m.emissiveIntensity ?? 1; if (!e || !(k > 0) || e.r + e.g + e.b <= 0) return null;
  const a = average(m.emissiveMap); out[0] = e.r * k * (a ? a[0] : 1); out[1] = e.g * k * (a ? a[1] : 1); out[2] = e.b * k * (a ? a[2] : 1);
  return out;
}

const same = (a, e) => { for (let i = 0; i < 16; i++) if (Math.abs(a[i] - e[i]) > 1e-5) return false; return true; };
const trisOf = g => (g.index ? g.index.count : g.attributes.position.count) / 3;
/**
 * The part a still thing goes in, for a grid of squares `cell` metres: the square its middle stands in, of a grid
 * as coarse as it is wide (a thing up to a square wide: the finest; up to two: squares of two; and so on), as
 * `<level>:<x>:<z>`. g: its shape, m: where it stands (16 numbers).
 */
export function partOf(g, m, cell = CELL) {
  if (!g.boundingBox) g.computeBoundingBox();
  const b = g.boundingBox; if (!b || !(b.max.x >= b.min.x)) return 'x';
  const cx = (b.min.x + b.max.x) / 2, cy = (b.min.y + b.max.y) / 2, cz = (b.min.z + b.max.z) / 2, hx = (b.max.x - b.min.x) / 2, hy = (b.max.y - b.min.y) / 2, hz = (b.max.z - b.min.z) / 2;
  const X = m[0] * cx + m[4] * cy + m[8] * cz + m[12], Z = m[2] * cx + m[6] * cy + m[10] * cz + m[14];
  const W = 2 * Math.max(Math.abs(m[0]) * hx + Math.abs(m[4]) * hy + Math.abs(m[8]) * hz, Math.abs(m[2]) * hx + Math.abs(m[6]) * hy + Math.abs(m[10]) * hz);
  if (!Number.isFinite(X + Z + W)) return 'x';
  const lv = W <= cell ? 0 : Math.min(20, Math.ceil(Math.log2(W / cell))), s = cell * 2 ** lv;
  return lv + ':' + Math.floor(X / s) + ':' + Math.floor(Z / s);
}
// an attribute as plain floats, n a corner (as it is where it already is that)
function floats(at, n) {
  if (!at) return null;
  if (!at.isInterleavedBufferAttribute && !at.normalized && at.array instanceof Float32Array && at.itemSize === n && at.array.length === at.count * n) return at.array;
  const out = new Float32Array(at.count * n);
  for (let i = 0; i < at.count; i++) for (let c = 0; c < n; c++) out[i * n + c] = at.getComponent(i, c);
  return out;
}

export class TraceLevel {
  /**
   * bits: the layers the level's things are drawn from; budget: triangles for the still block;
   * moverMax: how many moving things; moverTris: triangles for all their shapes; shapeTris: for one;
   * cell: the still things' grid's smallest square (m); maxParts: the most parts (the squares grow to keep to it).
   */
  constructor({ bits = 1, budget = 3e5, moverMax = 128, moverTris = 12e4, shapeTris = 2e4, cell = CELL, maxParts = PARTS } = {}) {
    Object.assign(this, { bits, budget, moverMax, moverTris, shapeTris, cell, maxParts });
    this.recs = new Map(); this.n = 0; this.other = 0; this.others = []; this.lights = []; this.moving = 0;
    this.gone = new WeakSet();   // meshes that were hidden and may come back (below)
    // what has changed since the blocks were last asked for: which parts of the still things (a block a part,
    // made again whole) and among the moving ones (a block a shape, kept while its shape is in use)
    this.dirtyParts = new Set(); this.dirtyMovers = false; this.calm = 0;   // (calm: looks since the still things last changed)
    // the parts: how many still things and triangles each holds, and the look that last changed it; stillTris: in all
    this.parts = new Map(); this.partAt = new Map(); this.stillTris = 0;
    // the glow table: [material] by its place (0: none). The blocks keep places, not colours, and the
    // colours are read from the materials each frame: a lamp switched on shows without a new build
    this.glows = [null]; this.glowAt = new Map();
  }
  /** Has anything among the still things changed since their blocks were last asked for? */
  get dirtyStill() { return this.dirtyParts.size > 0; }
  /**
   * The changed parts that have not changed again since the look before last (made again, they stay so: a part a city is
   * still filling waits for it to finish, and the others don't wait for it).
   */
  settled() { const out = []; for (const k of this.dirtyParts) if ((this.partAt.get(k) ?? -1) < this.n) out.push(k); return out; }
  /** The triangles in those parts, as a share of the level's budget or of all its still things where they are more (what making them again costs, against the most it can). */
  dirtyShare(parts = this.settled()) { let t = 0; for (const k of parts) t += this.parts.get(k)?.tris || 0; return Math.min(1, t / Math.max(1, this.stillTris, this.budget)); }
  // a still thing into its part, and out of it (either way the part is made again)
  join(r) {
    r.part = partOf(r.g, r.m, this.cell); r.tris = trisOf(r.g);
    let p = this.parts.get(r.part); if (!p) this.parts.set(r.part, p = { n: 0, tris: 0 });
    p.n++; p.tris += r.tris; this.stillTris += r.tris; this.dirtyParts.add(r.part); this.partAt.set(r.part, this.n);
  }
  leave(r) {
    const p = this.parts.get(r.part); if (r.part == null || !p) { r.part = null; return; }
    p.n--; p.tris -= r.tris; this.stillTris -= r.tris; this.dirtyParts.add(r.part); this.partAt.set(r.part, this.n);
    if (p.n <= 0) this.parts.delete(r.part);
    r.part = null;
  }
  /**
   * Looks the scene over: sets `dirtyParts` and `dirtyMovers` when what the blocks were made from has
   * changed (until build() takes them). `other` counts what was seen that the level leaves out
   * (copies, skinned things...): they show in reflections by the screen; `others` lists the first few.
   * `lights` lists the scene's lights (for whoever lights the hits).
   * A thing that moves joins the moving ones; with more than a couple of dozen of those, one that has
   * stood still a while goes back among the still. A thing that is hidden and shown again (a pickup, a
   * door, a blinking sign) is kept among the moving ones for good: they can be hidden at once, where the
   * still block has to be made again, in the background, to lose anything.
   */
  scan(scene) {
    const n = ++this.n, { recs, bits, gone } = this, others = this.others, lights = this.lights, settle = this.moving > SETTLE_OVER; let still = false, movers = false, other = 0, moving = 0;
    others.length = 0; lights.length = 0;
    const hit = r => { if (r.moving) movers = true; else { still = true; this.leave(r); this.join(r); } };
    eachShown(scene, o => {
      if (!o.isMesh) { if (o.isLight) lights.push(o); return; }
      if (!traceable(o, bits)) { if (o.userData.gsTraced) o.userData.gsTraced = false; if ((o.layers.mask & bits) && !o.userData.noTrace && !o.isDetailMesh && !o.isCutMesh) { other++; if (others.length < OTHERS) others.push(o); } return; }
      const g = shapeOf(o), ver = g.attributes.position.version + (g.index ? g.index.version : 0), ms = mats(o), e = ownMatrix(o.matrixWorld.elements);
      let r = recs.get(o);
      if (!r) { const pin = !!o.userData.moves || gone.has(o); recs.set(o, r = { o, g, ver, ms, m: Float64Array.from(e), moving: pin, pin, still: 0, at: null, seen: n, part: null, tris: 0 }); hit(r); }
      else {
        if (r.g !== g || r.ver !== ver || r.ms.length !== ms.length || r.ms.some((m, i) => m !== ms[i])) { r.g = g; r.ver = ver; r.ms = ms; hit(r); }
        if (!same(r.m, e)) { r.m.set(e); r.still = 0; if (!r.moving) { r.moving = true; this.leave(r); still = movers = true; } }
        else if (r.moving && !r.pin && !o.userData.moves && ++r.still >= SETTLE && settle) { r.moving = false; this.join(r); still = movers = true; }   // come to rest: back among the still things
        // a material that has begun to glow since its block was made
        if (r.at && this.glows.length <= GLOWS) for (const m of ms) if (solid(m) && !this.glowAt.has(m) && glowOf(m)) hit(r);
      }
      r.seen = n; if (r.moving) moving++;
    });
    for (const [o, r] of recs) if (r.seen !== n) { recs.delete(o); if (o.userData.gsTraced) o.userData.gsTraced = false; if (o.parent) gone.add(o); if (r.moving) movers = true; else { still = true; this.leave(r); } }
    // more parts than the top tree takes: the grid's squares twice as big, and every part made again
    while (this.parts.size > this.maxParts) {
      this.cell *= 2; const was = [...this.dirtyParts, ...this.parts.keys()]; this.parts.clear(); this.stillTris = 0;
      for (const r of recs.values()) if (!r.moving) { r.part = null; this.join(r); }
      for (const k of was) { this.dirtyParts.add(k); this.partAt.set(k, this.n); }   // (the old parts too, taken off the chip as the new ones go on)
    }
    this.other = other; this.moving = moving;
    if (still) this.calm = 0; else this.calm++;
    if (movers) this.dirtyMovers = true;
    return still || movers;
  }
  // a material's place in the glow table (0: it gives no light)
  glow(m) {
    let i = this.glowAt.get(m); if (i !== undefined) return i;
    if (!glowOf(m) || this.glows.length > GLOWS) return 0;
    i = this.glows.length; this.glows.push(m); this.glowAt.set(m, i);
    return i;
  }
  // one mesh's pieces (a piece for each material it is drawn with), onto a job's lists
  add(job, r, m) {
    const g = r.g, shapes = job.shapes; let si = job.seen.get(g);
    if (si === undefined) {
      const A = g.attributes, col = A.color ? floats(A.color.itemSize === 3 ? A.color : { count: A.color.count, getComponent: (i, c) => A.color.getComponent(i, c) }, 3) : null;
      si = shapes.length; job.seen.set(g, si);
      shapes.push({ pos: floats(A.position, 3), nrm: floats(A.normal, 3), col, idx: g.index ? g.index.array : null });
    }
    const total = g.index ? g.index.count : g.attributes.position.count, dr = g.drawRange, lo = Math.max(0, dr.start), hi = Math.min(total, dr.start + dr.count);
    const piece = (mat, start, count) => {
      const a = Math.max(lo, start); count = Math.floor((Math.min(hi, start + count) - a) / 3) * 3;
      if (count < 3 || !solid(mat)) return;
      job.items.push({ shape: si, start: a, count, m, rgb: colourOf(mat), glow: this.glow(mat), metal: metalOf(mat), tint: !!mat.vertexColors });
      job.tris += count / 3;
    };
    if (r.ms.length > 1 || g.groups.length > 1) for (const gr of g.groups) piece(r.ms[gr.materialIndex ?? 0] || r.ms[0], gr.start, gr.count);
    else piece(r.ms[0], 0, total);
  }
  /** The key moving things of one shape and look share a block under. */
  key(r) { return r.g.id + ':' + r.ver + ':' + r.ms.map(m => m.id + (this.glowAt.has(m) || glowOf(m) ? 'g' : '')).join(','); }
  /**
   * What to build now. parts: make the changed parts of the still things again (true: those settled(); a list: those;
   * false: they are kept as they are);
   * have(key): is a moving shape's block already made? Returns { parts: [{ key, job (null: the part is empty now, take
   * it away), owners: the record each of its job's items came from }], movers: [{ key, job (null when there is one
   * already), recs }] the moving shapes, left: moving things over the count }.
   * A job is what trace-build.js's buildBlock takes: a part's budget is its share of the level's, simplified as much
   * as the whole level would be to fit its budget. Clears `dirtyMovers`, and the parts it makes from `dirtyParts`.
   */
  build({ parts = true, have = null } = {}) {
    const want = parts ? new Set(parts === true ? this.settled() : parts) : null; this.dirtyMovers = false;
    if (want) for (const k of want) { this.dirtyParts.delete(k); this.partAt.delete(k); }
    const job = () => ({ shapes: [], items: [], budget: 0, tris: 0, seen: new Map() }), pj = new Map(), byShape = new Map(), none = new Set(), left = [];
    if (want) for (const k of want) pj.set(k, { key: k, job: job(), owners: [] });
    let movers = 0;
    for (const r of this.recs.values()) {
      if (!r.moving) {
        const p = want && pj.get(r.part); if (!p) continue;
        this.add(p.job, r, Float32Array.from(r.m)); while (p.owners.length < p.job.items.length) p.owners.push(r);
        continue;
      }
      if (movers >= this.moverMax) { left.push(r); continue; }
      const key = this.key(r); if (none.has(key)) { left.push(r); continue; }
      let s = byShape.get(key);
      if (!s) {
        s = { key, job: null, recs: [] };
        if (!have?.(key)) { s.job = job(); this.add(s.job, r, null); if (!s.job.items.length) { none.add(key); left.push(r); continue; } }
        byShape.set(key, s);
      }
      s.recs.push(r); movers++;
    }
    const list = [...byShape.values()], made = list.filter(s => s.job), sum = made.reduce((n, s) => n + Math.min(this.shapeTris, s.job.tris), 0), k = Math.min(1, this.moverTris / Math.max(1, sum));
    for (const s of made) s.job.budget = Math.max(64, Math.floor(Math.min(this.shapeTris, s.job.tris) * k));
    const clean = j => { delete j.seen; return j; }, keep = Math.min(1, this.budget / Math.max(1, this.stillTris));
    const out = [];
    for (const p of pj.values()) { if (p.job.items.length) { p.job.budget = Math.max(64, Math.ceil(p.job.tris * keep)); clean(p.job); } else p.job = null; out.push(p); }
    return { parts: out, movers: list.map(s => ({ key: s.key, job: s.job && clean(s.job), recs: s.recs })), left };
  }
}

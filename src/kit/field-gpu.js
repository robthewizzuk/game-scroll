// The distance field on WebGPU (field.js has the bookkeeping and says what it is; hd3d.js decides when). One 3D picture
// holds every level, one above the other (red: the distance in metres, kept to TRUNC cells; green, blue, alpha: the colour
// of the nearest surface, for bounce light). A compute pass works out the slabs field.js says are due from the boxes the
// level's makers gave (each cell looks only at the boxes binned near it, and the ground under it). What reads it:
//   fieldShadow: a ray to the sun that jumps by the distance and keeps the narrowest gap it passed (Quilez's soft
//     shadows): the sun mask's far shadows past the sun's own map (sunmask-gpu.js), and the bounce rays' sun;
//   fieldShade: how much of the sky a point sees, from a few reads up its normal at growing heights (large-scale ambient
//     occlusion: a deep street is darker than a roof), laid into the ambient occlusion every material reads (fieldAO);
//   FieldTracer: rays for the bounce light's probes (hd3d-gpu-bounce.js) through the field in place of the traced copy of
//     the level, so a city's sunlit streets light its walls with no ray tracing part and no copy of the triangles.
// Small things (a bin, a car, a person) are not in the field: the near shadow maps, the screen's own ambient occlusion and
// contact shadows stay for them. Kit use only.
import { Storage3DTexture, HalfFloatType, RGBAFormat, LinearFilter, RepeatWrapping, ClampToEdgeWrapping, StorageBufferAttribute, NodeMaterial, QuadMesh, RendererUtils, DataTexture, NearestFilter, Vector2, Vector3, Vector4, Matrix4, Color } from 'three/webgpu';
import { Fn, uniform, uniformArray, storage, texture, texture3D, textureStore, instanceIndex, uvec3, ivec2, vec2, vec3, vec4, float, int, uint, If, Loop, Break, min, max, abs, length, clamp, select, smoothstep, dot, normalize, cross, renderGroup, screenCoordinate, mat4 } from 'three/tsl';
import { LEVELS, TRUNC, BIN, BOX, NY, FieldPlan, binBoxes, GROUND_K } from './field.js';
import { ORIGIN } from './origin.js';

const BIG = 1e5, N = LEVELS[0].n, NB = Math.ceil(N / BIN), BINS = NB * NB;
// each level's first row in the picture
const YOFF = LEVELS.map((L, i) => LEVELS.slice(0, i).reduce((a, k) => a + k.ny, 0));
// how many slabs' cells a frame (a PC's chip works out about a million in well under a millisecond; the first fill of
// every level is two million, spread over a few frames)
export const FIELD = { budget: 400000, k: 14, shadeK: 1.15, steps: 40, far: 700, rays: 40, raySun: 24 };
// The picture, made the first time a field is wanted (16 MB: never on a view that wants none)
let TEX = null;
const tex = () => {
  if (TEX) return TEX;
  TEX = new Storage3DTexture(N, NY, N); TEX.name = 'distance field'; TEX.type = HalfFloatType; TEX.format = RGBAFormat; TEX.generateMipmaps = false;
  TEX.minFilter = TEX.magFilter = LinearFilter; TEX.wrapS = TEX.wrapR = RepeatWrapping; TEX.wrapT = ClampToEdgeWrapping;
  return TEX;
};
// where each level can be read (world metres), as the readers see it: a: x0, y0, z0, the window's bottom (cells); b: x1, y1, z1, on
// (every number here is read per render)
const U = {
  a: LEVELS.map(() => uniform(new Vector4(0, 0, 0, 0)).setGroup(renderGroup)), b: LEVELS.map(() => uniform(new Vector4(0, 0, 0, 0)).setGroup(renderGroup)),
  org: uniform(ORIGIN).setGroup(renderGroup),
};
/** Where the drawing's centre is in the world (origin.js), for readers that have a point where the drawing has it. */
export const fieldOrigin = U.org;

/**
 * The field at a world point: { v: vec4 (distance, colour), trust: how far its distance can be believed (past that it is
 * only "at least"), cell: the cell size there }. first: the finest level to look in (a read that wants to see far). Outside
 * every level: BIG.
 */
export function fieldRead(pw, first = 0) {
  // (the finest level that holds the point picked with selects, then one read: no branches round the read. A chain of Ifs,
  // each with its own read, in the bounce rays' march made a shader the test machine's software chip ran out of memory
  // compiling, and costs a real chip a branch a level a step)
  let cell = float(BIG), dy = float(0), any = float(0);
  for (let i = LEVELS.length - 1; i >= first; i--) {
    const L = LEVELS[i], a = U.a[i], b = U.b[i];
    const inside = b.w.greaterThan(.5).and(pw.x.greaterThan(a.x)).and(pw.x.lessThan(b.x)).and(pw.y.greaterThan(a.y)).and(pw.y.lessThan(b.y)).and(pw.z.greaterThan(a.z)).and(pw.z.lessThan(b.z));
    cell = select(inside, float(L.cell), cell); dy = select(inside, float(YOFF[i]).sub(a.w), dy); any = select(inside, float(1), any);
  }
  cell = cell.toVar(); any = any.toVar();
  const g = pw.div(cell), got = texture3D(tex()).sample(vec3(g.x.div(N), g.y.add(dy).div(NY), g.z.div(N))).level(0);
  const v = select(any.greaterThan(.5), got, vec4(BIG, 0, 0, 0)).toVar();
  const trust = select(any.greaterThan(.5), cell.mul(TRUNC * .95), float(BIG));
  return { v, trust, cell };
}

/**
 * How much of the sun reaches world point pw along L (length 1), past what the field holds: 0..1. k: the sun's
 * softness (bigger is sharper); far: how far the ray goes; lift: how far off the surface it starts, in the cells there.
 */
export function fieldShadow(pw, L, { k = FIELD.k, far = FIELD.far, steps = FIELD.steps, lift = 1.5 } = {}) {
  return Fn(() => {
    const r0 = fieldRead(pw), res = float(1).toVar(), t = min(r0.cell, 64).mul(lift).toVar();
    Loop(steps, () => {
      const r = fieldRead(pw.add(L.mul(t))), h = r.v.x;
      // (a distance kept to TRUNC cells says only "at least": it narrows the gap only where it is the real one)
      If(h.lessThan(r.trust), () => { res.assign(min(res, h.mul(k).div(t))); });
      If(res.lessThan(.01).or(t.greaterThan(far)), () => { Break(); });
      t.addAssign(max(h, t.mul(.02).add(.2)));
    });
    const s = clamp(res, 0, 1);
    return s.mul(s).mul(s.mul(-2).add(3));
  })();
}

// the heights the shade reads at, and the finest level each looks in (one whose distances reach that far), and how much each counts
const SHADE = [[3, 0, .12], [6, 0, .16], [12, 1, .2], [24, 1, .2], [48, 2, .18], [96, 2, .14]];
/** How much of the sky a world point with normal n sees, by the field (1: all of it). */
export function fieldShade(pw, n) {
  return Fn(() => {
    const occ = float(0).toVar(), up = normalize(n.add(vec3(0, .35, 0)));
    for (const [h, lv, w] of SHADE) {
      const d = clamp(fieldRead(pw.add(up.mul(h)), lv).v.x, 0, h);
      occ.addAssign(float(1).sub(d.div(h)).mul(w));
    }
    return clamp(float(1).sub(occ.mul(FIELD.shadeK)), .2, 1);
  })();
}

/** The field's normal at a world point (its slope, read a cell each way). */
const fieldNormal = (p, e) => {
  const k1 = vec3(1, -1, -1), k2 = vec3(-1, -1, 1), k3 = vec3(-1, 1, -1), k4 = vec3(1, 1, 1);
  const f = d => fieldRead(p.add(d.mul(e))).v.x;
  return normalize(k1.mul(f(k1)).add(k2.mul(f(k2))).add(k3.mul(f(k3))).add(k4.mul(f(k4))));
};

/* ---------- writing it ---------- */

/** One view's field on one renderer: its windows, its boxes on the chip and the compute passes that write them. */
export class FieldGpu {
  constructor(r) {
    this.r = r; this.plan = new FieldPlan(); this.T = tex();
    this.boxes = new Float32Array(BOX * 256); this.count = 0; this.binsRev = -1; this.most = 0;
    this.capBoxes = 0; this.capIdx = 0; this.kernels = null; this.failed = false; this.trial = 6;
    this.ground = null; this.groundCol = new Color(.08, .08, .08); this.groundAt = new Float32Array(LEVELS.length * N * N).fill(-BIG);
    this.info = { boxes: 0, pending: 0, cells: 0, ms: 0, frames: 0, ready: false, most: 0 };
    this.job = { at: uniform(new Vector3()), size: uniform(new Vector3(1, 1, 1)), want: uniform(new Vector3()) };
  }
  /** The boxes (Float32Array of BOX numbers each, world metres and linear colours) and the ground (fn(x, z): height or null; colour). */
  shapes(boxes, count, ground = null, colour = null) {
    this.boxes = boxes; this.count = count; this.ground = ground; if (colour) this.groundCol.copy(colour);
    this.info.boxes = count; this.plan.redo(); this.groundRev = -1;
  }
  // room on the chip for the boxes and the bins (the passes made again when it grows)
  room() {
    const need = Math.max(256, this.count), idxNeed = this.binsUsed || 1024;
    if (this.kernels && need <= this.capBoxes && idxNeed <= this.capIdx) return;
    this.capBoxes = Math.max(need, Math.ceil(this.capBoxes * 1.5)); this.capIdx = Math.max(idxNeed, Math.ceil(this.capIdx * 1.5));
    this.disposeKernels();
    this.boxA = new StorageBufferAttribute(new Float32Array(this.capBoxes * 12), 4);
    this.binA = new StorageBufferAttribute(new Uint32Array(LEVELS.length * (BINS + 1) + this.capIdx), 1);
    this.gndA = new StorageBufferAttribute(new Float32Array(LEVELS.length * N * N), 1);
    const B = storage(this.boxA, 'vec4', this.capBoxes * 3).toReadOnly(), I = storage(this.binA, 'uint', this.binA.count).toReadOnly(), G = storage(this.gndA, 'float', this.gndA.count).toReadOnly();
    const J = this.job, gc = uniform(this.groundCol);
    const idxBase = LEVELS.length * (BINS + 1);
    this.kernels = LEVELS.map((L, li) => {
      const k = Fn(() => {
        const id = int(instanceIndex), w = int(J.size.x), h = int(J.size.y);
        const i = id.mod(w), j = id.div(w).mod(h), kk = id.div(w.mul(h));
        const cx = int(J.at.x).add(i), cy = int(J.at.y).add(j), cz = int(J.at.z).add(kk);
        const p = vec3(float(cx).add(.5), float(cy).add(.5), float(cz).add(.5)).mul(L.cell).toVar();
        // the bin this cell is in, and the boxes near it
        const bi = clamp(cx.sub(int(J.want.x)).div(BIN), 0, NB - 1), bk = clamp(cz.sub(int(J.want.z)).div(BIN), 0, NB - 1), s = int(li * (BINS + 1)).add(bk.mul(NB)).add(bi);
        const d = float(TRUNC * L.cell).toVar(), col = vec3(gc).toVar();
        const sx = cx.mod(N).add(N).mod(N), sz = cz.mod(N).add(N).mod(N);
        // the ground under it
        const gh = G.element(int(li * N * N).add(sz.mul(N)).add(sx)), dg = p.y.sub(gh).mul(GROUND_K);
        If(dg.lessThan(d), () => { d.assign(dg); });
        Loop({ start: int(I.element(s)), end: int(I.element(s.add(1))), type: 'int' }, ({ i: q }) => {
          const b = int(I.element(int(idxBase).add(q))).mul(3), lo = B.element(b).xyz, hi = B.element(b.add(1)).xyz;
          const c = lo.add(hi).mul(.5), e = abs(p.sub(c)).sub(hi.sub(lo).mul(.5));
          const bd = length(max(e, vec3(0))).add(min(max(e.x, max(e.y, e.z)), 0));
          If(bd.lessThan(d), () => { d.assign(bd); col.assign(B.element(b.add(2)).xyz); });
        });
        textureStore(this.T, uvec3(uint(sx), uint(j.add(YOFF[li])), uint(sz)), vec4(d, col)).toWriteOnly();
      })().compute(1, [64]);
      k.setName('Distance field ' + li); k.gsPart = 'distance field';
      return k;
    });
    this.binsRev = -1; this.groundRev = -1;
  }
  // the boxes, bins and ground heights onto the chip (when a window moved or the shapes changed)
  send() {
    const P = this.plan, rev = P.rev;
    if (this.binsRev === rev) return;
    // the bins first (their size says how much room the list needs)
    const parts = [], into = this._bins ||= LEVELS.map(() => ({}));
    let used = 0, most = 0;
    for (let li = 0; li < LEVELS.length; li++) { const L = P.levels[li]; if (!L.want) { parts.push(null); continue; } const b = binBoxes(this.boxes, this.count, L, into[li]); into[li] = b; parts.push(b); used += b.used; most = Math.max(most, b.most); }
    this.binsUsed = used; this.most = most; this.info.most = most;
    this.room();
    const bx = this.boxA.array; for (let j = 0; j < this.count; j++) { const o = j * BOX, q = j * 12; bx[q] = this.boxes[o]; bx[q + 1] = this.boxes[o + 1]; bx[q + 2] = this.boxes[o + 2]; bx[q + 3] = 0; bx[q + 4] = this.boxes[o + 3]; bx[q + 5] = this.boxes[o + 4]; bx[q + 6] = this.boxes[o + 5]; bx[q + 7] = 0; bx[q + 8] = this.boxes[o + 6]; bx[q + 9] = this.boxes[o + 7]; bx[q + 10] = this.boxes[o + 8]; bx[q + 11] = 0; }
    this.boxA.needsUpdate = true;
    const ia = this.binA.array, idxBase = LEVELS.length * (BINS + 1); let at = 0;
    for (let li = 0; li < LEVELS.length; li++) {
      const b = parts[li], o = li * (BINS + 1);
      if (!b) { ia.fill(0, o, o + BINS + 1); continue; }
      for (let s = 0; s <= BINS; s++) ia[o + s] = b.offs[s] + at;
      ia.set(b.idx.subarray(0, b.used), idxBase + at); at += b.used;
    }
    this.binA.needsUpdate = true;
    // the ground's height under each cell of each window (by where the cell sits in the picture, as the field wraps)
    const g = this.gndA.array, fn = this.ground;
    for (let li = 0; li < LEVELS.length; li++) {
      const L = P.levels[li]; if (!L.want) continue;
      const c = L.cell, o = li * N * N;
      for (let k = 0; k < N; k++) { const iz = L.want[2] + k, sz = ((iz % N) + N) % N; for (let i = 0; i < N; i++) { const ix = L.want[0] + i, sx = ((ix % N) + N) % N, h = fn ? fn((ix + .5) * c, (iz + .5) * c) : 0; g[o + sz * N + sx] = h == null ? -BIG : h; } }
    }
    this.gndA.needsUpdate = true;
    this.binsRev = rev;
  }
  /**
   * Once a frame: the windows follow the camera at (x, y, z) (world metres), and the next slabs due are written. Returns
   * whether any level can be read.
   */
  frame(x, y, z) {
    if (this.failed) return false;
    const t0 = performance.now(), P = this.plan;
    if (x === x) P.at(x, y, z);   // (NaN: stay where they are)
    const jobs = P.next(FIELD.budget);
    if (jobs.length) {
      this.send();
      const r = this.r, dev = this.trial > 0 ? r.backend?.device : null;
      const run = () => { for (const j of jobs) { const L = P.levels[j.level], k = this.kernels[j.level]; this.job.at.value.set(j.x, j.y, j.z); this.job.size.value.set(j.w, j.h, j.d); this.job.want.value.set(L.want[0], L.want[1], L.want[2]); k.count = j.w * j.h * j.d; r.compute(k); this.info.cells += k.count; } };
      if (dev?.pushErrorScope) { this.trial--; dev.pushErrorScope('validation'); try { run(); } finally { dev.popErrorScope().then(e => { if (e) this.fail(e); }, () => {}); } }
      else run();
      P.written();
    }
    // where each level can be read, for the readers
    let any = false;
    for (let i = 0; i < LEVELS.length; i++) {
      const b = P.readable(i), L = P.levels[i];
      if (b) { U.a[i].value.set(b[0], b[1], b[2], L.want[1]); U.b[i].value.set(b[3], b[4], b[5], 1); any = true; } else U.b[i].value.w = 0;
    }
    this.info.pending = P.pending; this.info.ready = P.ready; this.info.ms += performance.now() - t0; this.info.frames++;
    return any;
  }
  fail(e) { this.failed = true; for (const b of U.b) b.value.w = 0; console.warn('[gs] the distance field stopped: ' + (e?.message || e)); }
  disposeKernels() { for (const k of this.kernels || []) k.dispose?.(); this.kernels = null; }
  dispose() { this.disposeKernels(); for (const b of U.b) b.value.w = 0; this.failed = true; }
}
/** No level can be read (a view with no field draws). */
export function fieldOff() { for (const b of U.b) b.value.w = 0; }

/* ---------- the shade, laid into the ambient occlusion ---------- */

// The chain's ambient occlusion picture (red the occlusion, green the distance from the camera) copied for the materials
// (hd3d-gpu.js aoScene) with the field's shade laid into it: each pixel's point found from its distance and the camera
// that drew it, its normal from its neighbours (the nearer side each way, so an edge doesn't bend it), and how much sky
// it sees multiplied into its occlusion. k: how much of it (0 none).
const SH = { mat: null, src: null, quad: new QuadMesh(), camW: uniform(new Matrix4()), pj: uniform(new Vector4(1, 1, 0, 0)), size: uniform(new Vector2(1, 1)), k: uniform(1) };
function shadeMaterial(srcTex) {
  const m = new NodeMaterial(); m.name = 'Field shade';
  const S = texture(srcTex);
  m.fragmentNode = Fn(() => {
    const px = ivec2(screenCoordinate.xy), sz = SH.size;
    const at = q => {
      const qq = clamp(q, ivec2(0), ivec2(int(sz.x).sub(1), int(sz.y).sub(1))), t = S.load(qq), dz = t.g;
      const uvq = vec2(qq).add(.5).div(sz.xy), ndc = vec2(uvq.x.mul(2).sub(1), uvq.y.mul(-2).add(1));
      const vp = vec3(ndc.x.add(SH.pj.z).mul(dz).div(SH.pj.x), ndc.y.add(SH.pj.w).mul(dz).div(SH.pj.y), dz.negate());
      return { t, w: SH.camW.mul(vec4(vp, 1)).xyz };
    };
    const c = at(px), l = at(px.add(ivec2(-1, 0))), r = at(px.add(ivec2(1, 0))), d = at(px.add(ivec2(0, -1))), u = at(px.add(ivec2(0, 1)));
    const ex = select(abs(r.t.g.sub(c.t.g)).lessThan(abs(c.t.g.sub(l.t.g))), r.w.sub(c.w), c.w.sub(l.w));
    const ey = select(abs(u.t.g.sub(c.t.g)).lessThan(abs(c.t.g.sub(d.t.g))), u.w.sub(c.w), c.w.sub(d.w));
    const n0 = normalize(cross(ey, ex)).toVar(), eye = SH.camW.mul(vec4(0, 0, 0, 1)).xyz;
    // (facing the camera: the cross product's sign is the screen's)
    If(dot(n0, eye.sub(c.w)).lessThan(0), () => { n0.assign(n0.negate()); });
    const far = c.t.g.greaterThan(5e3).or(c.t.g.lessThanEqual(0));
    const s = select(far, float(1), fieldShade(c.w.add(U.org).add(n0.mul(.3)), n0));
    return vec4(c.t.r.mul(mix1(s, SH.k)), c.t.g, 0, 1);
  })();
  return m;
}
const mix1 = (s, k) => float(1).sub(k).add(s.mul(k));
/**
 * Copies the chain's last ambient occlusion picture (src, w x h) into rt with the field's shade laid in. lastV, lastP:
 * the camera that drew it (its inverse view and projection). Returns false if it can't (the caller copies as before).
 */
export function fieldAO(r, src, rt, w, h, lastV, lastP, k = 1) {
  if (!src || !U.b.some(b => b.value.w > .5)) return false;
  if (SH.src !== src) { SH.mat?.dispose(); SH.mat = shadeMaterial(src); SH.src = src; }
  SH.camW.value.copy(lastV).invert(); const e = lastP.elements; SH.pj.value.set(e[0], e[5], e[8], e[9]); SH.size.value.set(w, h); SH.k.value = k;
  const st = SH.st = RendererUtils.resetRendererState(r, SH.st);
  try {
    rt.viewport.set(0, 0, w, h); rt.scissor.set(0, 0, w, h); rt.scissorTest = true;
    SH.quad.material = SH.mat; SH.quad.name = 'Field shade'; r.setRenderTarget(rt); SH.quad.render(r);
  } finally { rt.viewport.set(0, 0, rt.width, rt.height); rt.scissor.set(0, 0, rt.width, rt.height); rt.scissorTest = false; RendererUtils.restoreRendererState(r, st); }
  return true;
}
SH.quad.gsPart = 'distance field';

/* ---------- rays for the bounce light ---------- */

const LAMPS = 8;
/**
 * Stands in for hd3d-gpu-trace.js's Tracer where the bounce light's probes send their rays (TracedBounce): the same
 * lights (U, lights()), the field for what a ray hits (S.hit) and for the sun at a hit (S.clear).
 */
export class FieldTracer {
  constructor() {
    const v4 = (n = LAMPS) => uniformArray(Array.from({ length: n }, () => new Vector4()), 'vec4');
    this.U = {
      far: uniform(160), sunDir: uniform(new Vector3(0, 1, 0)), sunCol: uniform(new Color(0, 0, 0)), sky: uniform(new Color(0, 0, 0)), ground: uniform(new Color(0, 0, 0)),
      envI: uniform(1), fogCol: uniform(new Color(0, 0, 0)), fogK: uniform(0), nl: uniform(0), lPos: v4(), lCol: v4(), lDir: v4(), lCone: v4(), shM: uniform(new Matrix4()), shOn: uniform(0),
    };
    // (no glows: a strip of one black pixel)
    this.pal = new DataTexture(new Uint16Array(4), 1, 1, RGBAFormat, HalfFloatType); this.pal.minFilter = this.pal.magFilter = NearestFilter; this.pal.needsUpdate = true;
    this.gen = 1; this.on = false; this.info = { kind: 'field' };
    this.S = {
      // what a ray from P (world) along rd hits within far: [normal and distance, colour and look, -, which side (-1: from inside)], as the Tracer's
      hit: (P, rd, far) => Fn(() => {
        const t = float(.4).toVar(), got = float(0).toVar(), side = float(1).toVar(), n = vec3(0, 1, 0).toVar(), col = vec3(0).toVar();
        const r0 = fieldRead(P);
        If(r0.v.x.lessThan(r0.cell.mul(-.25)), () => { got.assign(1); side.assign(-1); t.assign(0); });
        // (the march finds only where; the colour and the slope are read once, where it stopped)
        If(got.lessThan(.5), () => {
          Loop(FIELD.rays, () => {
            const r = fieldRead(P.add(rd.mul(t))), h = r.v.x;
            If(h.lessThan(r.cell.mul(.2).add(t.mul(.004))), () => { got.assign(1); Break(); });
            If(t.greaterThan(min(far, this.U.far)), () => { Break(); });
            t.addAssign(max(h, r.cell.mul(.3)));
          });
          If(got.greaterThan(.5), () => { const p = P.add(rd.mul(t)).toVar(), r = fieldRead(p); col.assign(r.v.yzw); n.assign(fieldNormal(p, r.cell)); });
        });
        return mat4(vec4(n, t), vec4(col, 0), vec4(0, 0, 0, got), vec4(side, 0, 0, 0));
      })(),
      // how much of the sun reaches P (world) along d
      clear: (P, d) => fieldShadow(P, d, { k: 10, steps: FIELD.raySun, lift: 1 }),
    };
  }
  get ready() { return this.on; }
  lights(m) {
    const U = this.U; if (!m) return;
    U.sunDir.value.copy(m.sunDir); U.sunCol.value.copy(m.sunCol); U.sky.value.copy(m.sky); U.ground.value.copy(m.ground); U.envI.value = m.envI;
    U.fogCol.value.copy(m.fogCol); U.fogK.value = m.fogK; U.nl.value = m.lamps.length;
    for (let i = 0; i < m.lamps.length; i++) { const l = m.lamps[i]; U.lPos.array[i].copy(l.p); U.lCol.array[i].copy(l.c); U.lDir.array[i].copy(l.d); U.lCone.array[i].copy(l.k); }
  }
  dispose() { this.pal.dispose(); this.on = false; }
}

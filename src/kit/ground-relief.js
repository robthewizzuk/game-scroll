// Real bumps on the ground near the camera, for a gs.outdoors Land drawn with looks.ground (no game code: the
// land makes it in its update() in a Next Gen view, by quality). WebGL and WebGPU have no tessellation stage, so
// this does the same work another way: a few square grids of points round the camera, each twice the size of the
// one inside it and half as fine ("rings": 4 cm between points in the middle, up to a metre or so at the edge),
// laid on the land exactly as its mesh has it and pushed down by the ground's own shape (looks.js
// GROUND_DEPTH_GLSL: lumps of grass, stones in rock, furrows, ruts, the hollows puddles lie in). Only what the
// grid can carry goes into the shape: finer bumps stay in the normal map, as they were. The bumps fade out before
// the edge of the rings, and the rings are drawn with the land's own material and looks, so nothing shows where
// they end.
//
// How the rings meet without cracks (CDLOD): each ring's outer few squares slide every other point onto the next
// ring's points, and the next ring's points under the ring inside it are pushed far down, out of sight.
//
// How the land under them keeps out of the way: the land's own material gets the 'sink' look, which lowers its
// points near the camera by a little more than the deepest bump (the land's vertex shader only: no discard, so
// the chip still skips what is hidden early). The rings reach well past where the land is lowered, by more than a
// square of the land, and where they meet it both lie exactly on the land's surface. So the land never shows
// through the bumps and nothing lying on the ground (marks, decals, grass, the game's own things) is covered:
// the bumps only go down.
//
// Kit use only: games reach it as land.relief (gs.outdoors Land). WebGPU nodes: ground-relief-gpu.js.
import { BufferAttribute, BufferGeometry, DataTexture, FloatType, Group, Matrix3, Mesh, NearestFilter, RGBAFormat, UnsignedByteType, Vector2, Vector3, Vector4 } from 'three';
import { lookPatch, looksOf, lookSpec, GROUND_DEPTH_GLSL } from './looks.js';
import { ORIGIN_GLSL, ORIGIN_U } from './origin.js';

// By quality (hd3d.js TIERS ground: 0 off, 1 medium, 2 high, 3 ultra): squares a ring a side, the finest
// spacing, and how far out the bumps reach (metres, before they fade).
export const RING_TIERS = [null, { n: 48, s0: .05, reach: 10 }, { n: 64, s0: .04, reach: 16 }, { n: 64, s0: .03, reach: 24 }];
export const DEEPEST = .14;   // the deepest the ground's shape goes (looks.js lkGroundDepth), metres
const SINK = DEEPEST + .04;   // how far the land is lowered under the rings

/**
 * The rings for a land whose squares are `cell` metres, at a quality (RING_TIERS entry): how many, how fine,
 * and the distances that keep the land out of sight (pure numbers, also for the kit test).
 * reach: the bumps are whole out to fadeIn and gone by fadeOut (metres from the rings' middle, the larger of
 * the two ways across); the land is lowered whole out to sinkIn and not at all past sinkOut; the rings cover at
 * least `cover` all round, wherever the camera is inside the middle ring's step.
 */
export function ringPlan(cell, { n, s0, reach }) {
  const margin = cell * .25 + .5;
  // (a point is lowered whole only when the three points of its triangle are: one square inside sinkIn; and a
  // triangle lowered at all ends one square past sinkOut)
  const fadeOut = reach, sinkIn = fadeOut + cell + margin, sinkOut = sinkIn + Math.max(cell, 2), need = sinkOut + cell + margin;
  let levels = 1; while ((n / 2 - 1) * s0 * 2 ** (levels - 1) < need && levels < 9) levels++;
  const last = s0 * 2 ** (levels - 1);
  return { n, s0, levels, fadeIn: fadeOut * .7, fadeOut, sinkIn, sinkOut, cover: (n / 2 - 1) * last, tris: levels * n * n * 2 };
}

/** Each ring's middle (on a grid of twice its spacing, so the next ring's points line up with every other of its own) and spacing, round x, z. */
export function ringsAt(x, z, plan) {
  const out = [];
  for (let l = 0; l < plan.levels; l++) { const s = plan.s0 * 2 ** l, g = s * 2; out.push({ x: Math.round(x / g) * g, z: Math.round(z / g) * g, s, half: plan.n / 2 * s }); }
  return out;
}

// the grid every ring draws: (n + 1)² points, their x and z the square's number from the middle
const GRIDS = new Map();
function grid(n) {
  let g = GRIDS.get(n); if (g) return g;
  const w = n + 1, p = new Float32Array(w * w * 3), I = new Uint32Array(n * n * 6);
  for (let j = 0, k = 0; j < w; j++) for (let i = 0; i < w; i++, k += 3) { p[k] = i - n / 2; p[k + 2] = j - n / 2; }
  for (let j = 0, k = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const a = j * w + i, b = a + w;
    // (diagonals turned in a checker, so a point slid onto its neighbour leaves no long thin triangle across the slide)
    if ((i + j) & 1) I.set([a, b, a + 1, a + 1, b, b + 1], k); else I.set([a, b, b + 1, a, b + 1, a + 1], k);
    k += 6;
  }
  const up = new Float32Array(w * w * 3); for (let k = 1; k < up.length; k += 3) up[k] = 1;   // (a normal and uvs only so that nothing warns: the shader makes its own)
  g = new BufferGeometry(); g.setAttribute('position', new BufferAttribute(p, 3)); g.setAttribute('normal', new BufferAttribute(up, 3)); g.setAttribute('uv', new BufferAttribute(new Float32Array(w * w * 2), 2)); g.setIndex(new BufferAttribute(I, 1));
  g.boundingSphere = null; GRIDS.set(n, g); return g;
}

/**
 * Where on the land a world point is (pure numbers, for the kit test): its height as the land's mesh has it,
 * from the three points of the triangle it lies on (three.terrain's squares are cut from the corner at the
 * next row to the corner at the next column). z: the land's heights by row (land.z, three a point); n: squares a side.
 */
export function landHeightAt(Z, n, size, x, z) {
  const s = size / n, gx = (x + size / 2) / s, gz = (z + size / 2) / s, c = Math.max(0, Math.min(n - 1, Math.floor(gx))), r = Math.max(0, Math.min(n - 1, Math.floor(gz)));
  const u = Math.max(0, Math.min(1, gx - c)), v = Math.max(0, Math.min(1, gz - r)), w = n + 1, h = (cc, rr) => Z[((r + rr) * w + c + cc) * 3 + 2];
  return u + v <= 1 ? h(0, 0) * (1 - u - v) + h(0, 1) * v + h(1, 0) * u : h(0, 1) * (1 - u) + h(1, 1) * (u + v - 1) + h(1, 0) * (1 - v);
}

// GLSL: the rings' points (the 'relief' look), and the land lowered under them (the 'sink' look)
const RELIEF_PARS = `
uniform highp sampler2D gsRgLand; uniform sampler2D gsRgMaskT;
uniform vec4 gsRgGrid, gsRgN, gsRgP, gsRgK, gsRgC, gsRgI; uniform vec3 gsRgUvU, gsRgUvV;
vec3 gsRgW, gsRgNr; vec4 gsRgM; vec2 gsRgUv;
#define uv gsRgUv
// the land as its mesh has it at x, z: x height, yz its normal's x and z, w its square there (0: cut away, or off the land)
vec4 gsRgBase(vec2 xz, out vec4 mk) {
  vec2 g = (xz - gsRgGrid.xy) / gsRgGrid.zw; float segs = gsRgN.x;
  vec2 c = clamp(floor(g), 0., segs - 1.), f = clamp(g - c, 0., 1.); ivec2 a = ivec2(c), A, B, C; vec3 w;
  if (f.x + f.y <= 1.) { A = a; B = a + ivec2(0, 1); C = a + ivec2(1, 0); w = vec3(1. - f.x - f.y, f.y, f.x); }
  else { A = a + ivec2(0, 1); B = a + ivec2(1, 1); C = a + ivec2(1, 0); w = vec3(1. - f.x, f.x + f.y - 1., 1. - f.y); }
  vec4 t = texelFetch(gsRgLand, A, 0) * w.x + texelFetch(gsRgLand, B, 0) * w.y + texelFetch(gsRgLand, C, 0) * w.z;
  mk = gsRgN.z > .5 ? texelFetch(gsRgMaskT, A, 0) * w.x + texelFetch(gsRgMaskT, B, 0) * w.y + texelFetch(gsRgMaskT, C, 0) * w.z : vec4(0.);
  bool on = all(greaterThanEqual(g, vec2(0.))) && all(lessThanEqual(g, vec2(segs)));
  return vec4(t.xyz, on ? texelFetch(gsRgLand, a, 0).w : 0.);
}
float gsRgDepth(vec2 xz, vec3 b, vec4 mk, float lod, float w) {
#ifdef GS_RG_GROUND
  // xz is the ring's position on the land, already in world coordinates.
  return lkGroundDepth(vec3(xz.x, b.x, xz.y), mk, lod, w);
#else
  return 0.;
#endif
}`;
const RELIEF_MAIN = `
  { vec2 q = position.xz; float s = gsRgC.z, R = gsRgN.y * .5 * s;
    vec2 xz0 = gsRgC.xy + q * s, xz = xz0;
    float k = clamp((max(abs(q.x), abs(q.y)) * s / R - .7) / .2, 0., 1.);
    xz -= fract(q * .5) * 2. * s * k;
    vec4 mk; vec4 b = gsRgBase(xz, mk);
    vec3 n = vec3(b.y, sqrt(max(0., 1. - b.y * b.y - b.z * b.z)), b.z);
    vec2 e = abs(xz - gsRgP.xy); float dP = max(e.x, e.y);
    float w = max(gsRgK.x * 1.5, dP / 12.), lod = log2(max(1., w / gsRgK.z)), A = 1. - smoothstep(gsRgP.z, gsRgP.w, dP);
    vec2 ie = abs(xz0 - gsRgI.xy);
    bool gone = b.w < .5 || (gsRgI.w > .5 && max(ie.x, ie.y) < gsRgI.z - s * .25);
    float dep = 0., hx = 0., hz = 0.;
    if (A > 0. && !gone) {
      float o = max(s, .02);
      A *= gsRgK.y; dep = gsRgDepth(xz, b.xyz, mk, lod, w) * A;
      hx = (gsRgDepth(xz + vec2(o, 0.), b.xyz, mk, lod, w) * A - dep) / o; hz = (gsRgDepth(xz + vec2(0., o), b.xyz, mk, lod, w) * A - dep) / o;
    }
    gsRgW = vec3(xz.x, b.x, xz.y) - n * dep - (gone ? vec3(0., 3., 0.) : vec3(0.));
    gsRgNr = normalize(vec3(n.x / max(n.y, .2) + hx, 1., n.z / max(n.y, .2) + hz));
    gsRgM = mk; gsRgUv = vec2(dot(gsRgUvU, vec3(xz, 1.)), dot(gsRgUvV, vec3(xz, 1.))); }`;
const SINK_GLSL = `
  { vec3 gsSkW = transpose(mat3(viewMatrix)) * (mvPosition.xyz - viewMatrix[3].xyz); vec2 e = abs(gsSkW.xz + gsOrigin.xz - gsSink.xy);
    float k = gsSink.w * (1. - smoothstep(gsSink.z, gsSinkOut, max(e.x, e.y)));
    mvPosition.xyz -= mat3(viewMatrix)[1] * k; gl_Position = projectionMatrix * mvPosition; }`;

/**
 * The land's material made ready to be lowered under real bumps (kit use: a Land, as it is made, when its material has
 * looks.ground). The 'sink' look goes on before the material is first drawn: on WebGPU a material's nodes are set once.
 * Its numbers (land.sink): gsSink x, y the middle, z lowered whole out to, w how far (0: not at all); none past gsSinkOut.
 */
export function readySink(land) {
  const m = land.mesh.material;
  if (land.sink?.material === m) return land.sink;
  const u = land.sink?.material ? land.sink.u : { gsSink: { value: new Vector4(0, 0, 0, 0) }, gsSinkOut: { value: 0 } };
  const own = lookSpec(m, 'sink');
  if (own) return (land.sink = { material: m, u: own.uniforms });
  lookPatch(m, 'sink', { uniforms: { ...u, gsOrigin: ORIGIN_U }, gpuShared: true,
    vertexHead: ORIGIN_GLSL + '\nuniform vec4 gsSink; uniform float gsSinkOut;\n', vertex: [['#include <project_vertex>', 'after', SINK_GLSL]] });
  return (land.sink = { material: m, u });
}

/** A ring's material: the land's own, with its looks, and the 'relief' look (one shader for every ring: each reads its own numbers). */
function ringMaterial(base, shared, ring, ground) {
  const ud = base.userData; base.userData = {};   // (three copies userData through JSON, which would write its pictures out as text)
  let m; try { m = base.clone(); } finally { base.userData = ud; }
  m.userData = { ...ud }; delete m.userData.gsLooks; delete m.userData.gsGpu; delete m.gsGpuKey;
  for (const n of looksOf(base)) if (n !== 'sink') lookPatch(m, n, lookSpec(base, n));
  const u = { ...shared, gsRgC: { value: ring.c }, gsRgI: { value: ring.i } };
  const pars = (ground ? '\n#define GS_RG_GROUND\n' + GROUND_DEPTH_GLSL : '') + RELIEF_PARS;
  lookPatch(m, 'relief', { uniforms: u, gpuKey: ground ? 'g' : '', ground,
    vertex: [
      ['void main() {', 'before', pars + '\n'],
      ['void main() {', 'after', RELIEF_MAIN],
      ['#include <beginnormal_vertex>', 'replace', 'vec3 objectNormal = gsRgNr;'],
      ['#include <begin_vertex>', 'replace', 'vec3 transformed = gsRgW;'],
      ...(ground ? [['#include <project_vertex>', 'before', 'vLkMask = gsRgM;\n']] : []),
    ] });
  m.name = (base.name || 'land') + ':relief';
  return m;
}

export class GroundRelief {
  /** land: a gs.outdoors Land; level: RING_TIERS index (1 medium .. 3 ultra). */
  constructor(land, level) {
    this.land = land; this.level = level;
    const n = land.segments, w = n + 1;
    this.base = land.mesh.material;
    this.ground = looksOf(this.base).includes('ground');
    // where the land's grid is in the world: its first point, and the step along a row and down a column
    const P = land.mesh.geometry.attributes.position, M = land.mesh.matrixWorld, at = i => new Vector3().fromBufferAttribute(P, i).applyMatrix4(M);
    const o = at(0), ox = at(1), oz = at(w);
    this.grid = new Vector4(o.x, o.z, ox.x - o.x, oz.z - o.z);
    this.cell = Math.max(Math.abs(this.grid.z), Math.abs(this.grid.w));
    // the land's uvs as sums of x and z (a Land's are its plane's: u along x, v along z)
    const uv = land.mesh.geometry.attributes.uv, U = i => uv ? [uv.getX(i), uv.getY(i)] : [0, 0], [u0, v0] = U(0), [u1, v1] = U(1), [u2, v2] = U(w);
    const du = [(u1 - u0) / this.grid.z, (u2 - u0) / this.grid.w], dv = [(v1 - v0) / this.grid.z, (v2 - v0) / this.grid.w];
    this.uvU = new Vector3(du[0], du[1], u0 - du[0] * o.x - du[1] * o.z); this.uvV = new Vector3(dv[0], dv[1], v0 - dv[0] * o.x - dv[1] * o.z);
    this.landTex = new DataTexture(new Float32Array(w * w * 4), w, w, RGBAFormat, FloatType);
    this.maskTex = new DataTexture(new Uint8Array(w * w * 4), w, w, RGBAFormat, UnsignedByteType);
    for (const t of [this.landTex, this.maskTex]) { t.magFilter = t.minFilter = NearestFilter; t.generateMipmaps = false; t.needsUpdate = true; }
    this.plan = ringPlan(this.cell, RING_TIERS[level]);
    const detail = this.ground ? lookSpec(this.base, 'ground').uniforms.lkDetail.value : null, texel = detail ? 1 / (lookSpec(this.base, 'ground').uniforms.lkScale.value.x * (detail.image?.width || 256)) : .015;
    this.shared = {
      gsRgLand: { value: this.landTex }, gsRgMaskT: { value: this.maskTex }, gsRgGrid: { value: this.grid },
      gsRgN: { value: new Vector4(n, this.plan.n, 0, 0) }, gsRgP: { value: new Vector4(0, 0, this.plan.fadeIn, this.plan.fadeOut) },
      gsRgK: { value: new Vector4(this.plan.s0, 1, texel, 0) }, gsRgUvU: { value: this.uvU }, gsRgUvV: { value: this.uvV },
    };
    this.sinkU = readySink(land).u; this.sinkU.gsSink.value.set(0, 0, this.plan.sinkIn, 0); this.sinkU.gsSinkOut.value = this.plan.sinkOut;
    this.read();
    // the rings: one mesh each, finest first (drawn before the land, so the land under them is skipped early)
    this.group = new Group(); this.group.name = 'ground relief'; this.group.rotation.x = Math.PI / 2;   // (the land's object is turned to lie flat: this turns the rings back into the world's own metres)
    this.rings = [];
    for (let l = 0; l < this.plan.levels; l++) {
      const ring = { c: new Vector4(0, 0, this.plan.s0 * 2 ** l, l), i: new Vector4(0, 0, 0, l > 0 ? 1 : 0) };
      const mesh = new Mesh(grid(this.plan.n), ringMaterial(this.base, this.shared, ring, this.ground));
      mesh.name = 'ground relief ' + l; mesh.frustumCulled = false; mesh.castShadow = false; mesh.receiveShadow = true; mesh.renderOrder = -2;
      Object.assign(mesh.userData, { detail: false, noLod: true, noBake: true, noContact: true, gsRing: ring });
      this.group.add(mesh); this.rings.push(mesh);
    }
    land.object.add(this.group);
    this.at = new Vector2(1e9, 1e9); this.shown = false;
  }
  /** Reads the land's heights, normals, squares and masks again (after flatten(), masks() or rocks()). */
  read() {
    const L = this.land, n = L.segments, w = n + 1, g = L.mesh.geometry, P = g.attributes.position, N = g.attributes.normal, D = this.landTex.image.data;
    const nm = new Matrix3().getNormalMatrix(L.mesh.matrixWorld), v = new Vector3(), M = L.mesh.matrixWorld;
    for (let i = 0; i < w * w; i++) {
      v.fromBufferAttribute(P, i).applyMatrix4(M); D[i * 4] = v.y;
      if (N) { v.fromBufferAttribute(N, i).applyMatrix3(nm).normalize(); D[i * 4 + 1] = v.x; D[i * 4 + 2] = v.z; } else { D[i * 4 + 1] = D[i * 4 + 2] = 0; }
      D[i * 4 + 3] = 1;
    }
    // squares cut away (land.rocks() caves): none of their points are in the land's index any more
    const I = g.index?.array;
    if (I && I.length < n * n * 6) {
      for (let i = 0; i < w * w; i++) D[i * 4 + 3] = 0;
      for (let t = 0; t < I.length; t += 3) { const a = Math.min(I[t], I[t + 1], I[t + 2]); D[a * 4 + 3] = 1; }
    }
    this.landTex.needsUpdate = true;
    const mk = g.attributes.gsMask;
    if (mk) { const B = this.maskTex.image.data; for (let i = 0; i < w * w * 4; i++) B[i] = Math.max(0, Math.min(255, Math.round(mk.array[i] * 255))); this.maskTex.needsUpdate = true; }
    this.shared.gsRgN.value.z = mk ? 1 : 0;
  }
  /**
   * Each frame, from the land's update(): the rings round the camera (a little ahead of it, where it looks),
   * or none when it is far above the ground.
   */
  update(camera) {
    const p = camera.position, L = this.land, above = p.y - L.height0(p.x, p.z), on = above < this.plan.fadeOut * .8 && L.inside(p.x, p.z);
    this.group.visible = on; this.sinkU.gsSink.value.w = on ? SINK : 0;
    if (!on) return;
    // (the middle a little ahead of the camera along the ground, where its view of the ground is; round it for a point that is not a camera)
    const f = camera.isCamera ? camera.getWorldDirection(TMP) : TMP.set(0, 0, 0), fl = Math.hypot(f.x, f.z), ahead = fl > 1e-3 ? Math.min(this.plan.fadeOut * .3, 4) * Math.min(1, fl * 1.5) / fl : 0;
    const x = p.x + f.x * ahead, z = p.z + f.z * ahead, R = ringsAt(x, z, this.plan);
    this.shared.gsRgP.value.x = x; this.shared.gsRgP.value.y = z; this.sinkU.gsSink.value.x = x; this.sinkU.gsSink.value.y = z;
    for (let l = 0; l < R.length; l++) {
      const u = this.rings[l].userData.gsRing; u.c.x = R[l].x; u.c.y = R[l].z;
      if (l > 0) { u.i.x = R[l - 1].x; u.i.y = R[l - 1].z; u.i.z = R[l - 1].half; }
    }
  }
  dispose() {
    this.group.removeFromParent(); for (const r of this.rings) r.material.dispose();
    this.landTex.dispose(); this.maskTex.dispose(); this.sinkU.gsSink.value.w = 0;
  }
}
const TMP = new Vector3();

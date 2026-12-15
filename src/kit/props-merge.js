// Many kinds of gs.props drawn as one, on WebGPU (HD.gpuMerge): the chip picks and draws them in one draw a view.
// A city has dozens of kinds of small things that share one material (its lamps, bins, bollards, signals, vents, dishes,
// huts on the roofs...). Drawn kind by kind, each detail level of each kind is a draw in every view: the camera's
// picture, the sun's shadow maps, the lamps' shadow slots. The night drive in the open city drew 440 a frame, 170 of
// them its kinds of props (scene probe, 2026-11-29), and every one of them is work for the CPU (three's JavaScript for a
// draw) before the chip starts.
//
// Here every kind that shares a material goes into one pool on the chip:
//   - its detail levels' triangles cut into clusters of 32 (a cluster: 96 points, a ball round it), the points kept in
//     lists the vertex shader reads itself (where, its colour, its normal folded into one number);
//   - every copy of every kind: its place (the set's own place put in), its colour, which kind;
//   - a compute pass a frame: each copy tested against the camera and the lights' views (and, where the view's occlusion
//     culling is on, against the depth pyramid, as props-gpu.js does), its level picked by distance, and then each
//     cluster of that level tested against the camera on its own: the ones in view go in the camera's list, the rest
//     (and the copies only a light sees) after them, for the other views;
//   - one indirect draw for the camera (its part of the list) and one for every other view (all of it): 96 points a
//     cluster, as many clusters as the pass wrote. The CPU's work for all those kinds is one draw a view.
// A copy changing level fades as the CPU's lists do (lod-fade.js): both levels drawn while it changes, each dithered by
// its share. The copies are sent to the chip again only when the game moves, hides or recolours one.
//
// What can join (fits()): a set whose levels are all one plain material (no shader of its own, no pictures: its colours are
// its points' and copies'), at most eight levels (a kind's own, or the ones hd3d.js autoCopies makes). Everything else draws as before (hd3d-gpu.js gpuProps). WebGL draws as before.
// Kit use only (hd3d.js).
import { Mesh, BufferGeometry, BufferAttribute, Frustum, Matrix4, Vector3, Vector4, Sphere, StorageBufferAttribute, IndirectStorageBufferAttribute } from 'three/webgpu';
import { Fn, If, Loop, storage, uniform, uniformArray, instanceIndex, vertexIndex, vec2, vec3, vec4, float, uint, int, dot, max, min, length, normalize, atomicAdd, atomicStore, atomicLoad, atomicMin, uintBitsToFloat, unpackUnorm4x8, varying, positionLocal, normalLocal, materialColor, texture, screenCoordinate, interleavedGradientNoise, Discard, select } from 'three/tsl';
import { FADE } from './lod-fade.js';
import { occTest, pyramid, sendPyramid, pyrTex } from './props-gpu.js';

export const MERGE = { on: true, tri: 32, most: 1 << 21, made: { n: 0, shaders: 0, ms: 0, most: 0 } };   // HD.gpuMerge sets on; tri: triangles a cluster; most: clusters in a list at most; made: pools made so far (shaders: of them, made with new room), their time and the longest (tests, scene-probe)
const PTS = () => MERGE.tri * 3;
const MAX_SHADOW = 4, MAX_LEVELS = 8;
const NOT = ['map', 'roughnessMap', 'metalnessMap', 'normalMap', 'bumpMap', 'displacementMap', 'emissiveMap', 'aoMap', 'lightMap', 'alphaMap', 'envMap', 'specularMap', 'clearcoatMap', 'clearcoatNormalMap', 'clearcoatRoughnessMap', 'sheenColorMap', 'sheenRoughnessMap', 'transmissionMap', 'thicknessMap', 'iridescenceMap', 'iridescenceThicknessMap', 'anisotropyMap', 'specularColorMap', 'specularIntensityMap'];
// (a shader of its own: the set draws as before. The colour, roughness, metalness and normal nodes are the view's looks, the rain's wet
// (hd3d.js gpuSwap look()): the merged copy of the material is given them afresh)
const OWN = ['positionNode', 'opacityNode', 'emissiveNode', 'geometryNode', 'outputNode', 'fragmentNode', 'vertexNode', 'castShadowNode', 'castShadowPositionNode', 'maskNode', 'aoNode'];
const NODES = [...OWN, 'colorNode', 'normalNode', 'roughnessNode', 'metalnessNode'];
const F = new Frustum(), PM = new Matrix4(), PV = new Vector3(), SP = new Sphere();

/** The levels of a set (InstancedMesh2 with its LOD levels): [{ obj, dist (squared) }], as hd3d-gpu.js gpuProps keeps them. */
const levelsOf = im => im.LODinfo?.render ? im.LODinfo.render.levels.map(l => ({ obj: l.object, lod: l })) : [{ obj: im, lod: null }];

/** Can this material be drawn merged? (null: no; else the key its sets merge under) */
function materialKey(m) {
  if (!m || Array.isArray(m) || !(m.isMeshStandardMaterial || m.isMeshPhysicalMaterial) || m.transparent || m.alphaTest > 0 || m.side !== 0 || m.wireframe) return null;
  if (m.userData?.gsGpu || m.defines && Object.keys(m.defines).some(k => k !== 'STANDARD' && k !== 'PHYSICAL')) return null;   // (an onBeforeCompile is WebGL's: three's WebGPU side never calls it)
  for (const k of OWN) if (m[k]) return null;
  for (const k of NOT) if (m[k]) return null;
  if (m.isMeshPhysicalMaterial && (m.transmission > 0 || m.clearcoat > 0 || m.sheen > 0 || m.iridescence > 0 || m.anisotropy > 0)) return null;
  return 'm' + m.id;
}
/** Tests and the scene probe: why a set does not merge ('' when it does). */
export function whyNot(im) {
  if (!MERGE.on) return 'off'; if (!im?.isInstancedMesh2) return 'not a set';
  const L = levelsOf(im); if (L.length > MAX_LEVELS) return `${L.length} levels`;
  const m = L[0].obj.material; if (!materialKey(m)) return 'its material: ' + [m?.type, m?.transparent && 'see-through', m?.side && 'side ' + m.side, m?.userData?.gsGpu, m?.alphaTest > 0 && 'alpha test', m?.wireframe && 'wireframe', m?.defines && Object.keys(m.defines).join('+'), ...OWN.filter(k => m?.[k]), ...NOT.filter(k => m?.[k])].filter(Boolean).join(', ');
  for (const { obj } of L) { if (obj.material !== m) return 'levels of other materials'; for (const k in obj.geometry.attributes) if (!['position', 'normal', 'color', 'uv', 'instanceIndex'].includes(k)) return 'its points carry ' + k; }
  return '';
}
/** The key a set merges under, or null when it draws as before. */
export function fits(im) {
  if (!MERGE.on || !im?.isInstancedMesh2) return null;
  const L = levelsOf(im); if (L.length > MAX_LEVELS) return null;
  const m = L[0].obj.material, key = materialKey(m); if (!key) return null;
  for (const { obj } of L) {
    if (obj.material !== m) return null;
    const g = obj.geometry, a = g?.attributes; if (!a?.position || g.morphAttributes?.position) return null;
    for (const k in a) if (!['position', 'normal', 'color', 'uv', 'instanceIndex'].includes(k)) return null;
  }
  return `${key}|${im.castShadow ? 1 : 0}${im.receiveShadow ? 1 : 0}`;
}

// a unit normal in one number (octahedral, two 16-bit halves)
export function packNormal(x, y, z) {   // (exported for the kit test)
  const s = Math.abs(x) + Math.abs(y) + Math.abs(z) || 1; let u = x / s, v = y / s;
  if (z < 0) { const pu = u; u = (1 - Math.abs(v)) * Math.sign(pu || 1); v = (1 - Math.abs(pu)) * Math.sign(v || 1); }
  const q = t => Math.round((Math.max(-1, Math.min(1, t)) * .5 + .5) * 65535);
  return (q(u) | (q(v) << 16)) >>> 0;
}
const unpackNormal = Fn(([n]) => {
  const u = float(n.bitAnd(uint(0xffff))).div(65535).mul(2).sub(1), v = float(n.shiftRight(uint(16))).div(65535).mul(2).sub(1);
  const z = float(1).sub(u.abs()).sub(v.abs()), t = max(z.negate(), 0);
  const x = u.add(select(u.greaterThanEqual(0), t.negate(), t)), y = v.add(select(v.greaterThanEqual(0), t.negate(), t));
  return normalize(vec3(x, y, z));
});
const f32 = new Float32Array(1), u32 = new Uint32Array(f32.buffer);
const bits = x => { f32[0] = x; return u32[0]; };

/** A pool of clusters: every level of every member's geometry, cut into clusters. Returns { pts, nrm, balls, ranges, clusters }. */
export function cutPool(members) {
  const P = PTS(), parts = [];
  let total = 0;
  for (const mb of members) for (const { obj } of mb.levels) { const cut = cutOf(obj.geometry); parts.push(cut); total += cut.k; }
  const pts = new Uint32Array(total * P * 4), nrm = new Uint32Array(total * P), balls = new Float32Array(total * 4);
  const ranges = []; let c = 0;
  for (const cut of parts) { ranges.push([c, cut.k]); pts.set(cut.pts, c * P * 4); nrm.set(cut.nrm, c * P); balls.set(cut.balls, c * 4); c += cut.k; }
  return { pts, nrm, balls, ranges, clusters: total };
}
// one geometry cut into clusters, kept while its points are as they were (a city's kinds are shared by its chunks: each is cut once)
const CUTS = new WeakMap();
let POOLS = 0;   // (each pool's material a shader key of its own: makeMaterial)
const verOf = g => `${MERGE.tri}:${g.attributes.position.version}:${g.attributes.normal?.version ?? -1}:${g.attributes.color?.version ?? -1}:${g.index?.version ?? -1}:${g.index?.count ?? g.attributes.position.count}`;
function cutOf(g) {
  const v = verOf(g), had = CUTS.get(g); if (had && had.v === v) return had;
  const cut = cutGeometry(g); cut.v = v; CUTS.set(g, cut); return cut;
}
function cutGeometry(g) {
  const P = PTS(), n = g.index ? g.index.count / 3 : g.attributes.position.count / 3, k = Math.max(1, Math.ceil(n / MERGE.tri));
  const pts = new Uint32Array(k * P * 4), nrm = new Uint32Array(k * P), balls = new Float32Array(k * 4);
  {
    let c = 0;
    const pos = g.attributes.position, nor = g.attributes.normal, col = g.attributes.color, idx = g.index;
    const at = t => idx ? idx.getX(t) : t;
    for (let j = 0; j < k; j++, c++) {
      let x0 = 1e30, y0 = 1e30, z0 = 1e30, x1 = -1e30, y1 = -1e30, z1 = -1e30;
      const t0 = j * MERGE.tri * 3, t1 = Math.min(n * 3, t0 + P);
      for (let p = 0; p < P; p++) {
        const v = at(Math.min(t0 + p, t1 - 1)), o = (c * P + p);   // (past the end: the last point again, triangles of no size)
        const x = pos.getX(v), y = pos.getY(v), z = pos.getZ(v);
        pts[o * 4] = bits(x); pts[o * 4 + 1] = bits(y); pts[o * 4 + 2] = bits(z);
        const r = col ? col.getX(v) : 1, gg = col ? col.getY(v) : 1, b = col ? col.getZ(v) : 1;
        pts[o * 4 + 3] = (Math.round(Math.max(0, Math.min(1, r)) * 255) | (Math.round(Math.max(0, Math.min(1, gg)) * 255) << 8) | (Math.round(Math.max(0, Math.min(1, b)) * 255) << 16) | (255 << 24)) >>> 0;
        nrm[o] = nor ? packNormal(nor.getX(v), nor.getY(v), nor.getZ(v)) : packNormal(0, 1, 0);
        if (t0 + p < t1) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); z0 = Math.min(z0, z); x1 = Math.max(x1, x); y1 = Math.max(y1, y); z1 = Math.max(z1, z); }
      }
      const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, cz = (z0 + z1) / 2;
      balls[c * 4] = cx; balls[c * 4 + 1] = cy; balls[c * 4 + 2] = cz; balls[c * 4 + 3] = Math.hypot(x1 - cx, y1 - cy, z1 - cz);
    }
  }
  return { k, pts, nrm, balls };
}

/**
 * The sets that merge under one key, drawn as one. scene: where its mesh goes. Returns an object with
 * take(sets) (the members this frame: a change of members makes the pool again), sync(r, cam, shadowCams, oc), mesh, dispose().
 */
export function mergedProps(scene, material) {
  let members = [], key = '', pend = false, whole = false, pool = null, nodes = null, mesh = null, copies = 0, ecap = 0, mainCam = null, pz = null;
  let src = null, col = null, state = null, ents = null, draw = null, sets = null, kl = null, PTb = null, NRb = null, BLb = null, room = null, moved = 0;
  // what was drawn, for the view's counts (three counts no draw the chip sizes itself): the lists' lengths read back now and then, the views drawn a frame
  const seen = { main: 0, other: 0, a: 0, b: 0, tris: 0, calls: 0, every: 0, asked: 0, asking: false };
  const U = { n: uniform(0, 'uint'), ns: uniform(0, 'int'), extra: uniform(0, 'int'), occ: uniform(0, 'int'), cam: uniform(new Vector3()),
    fade: uniform(0), step: uniform(0), ecap: uniform(0, 'uint'), planes: uniformArray(Array.from({ length: 6 * (1 + MAX_SHADOW) }, () => new Vector4())) };
  // (the material: a plain copy of the set's, which the view gives its looks as it does every material (the rain's wet, hd3d.js
  // gpuSwap look()), with the points read from the pool: so the colour handed to a look is the points' and copies' colours already)
  const makeMaterial = (PT, NR, S, C, ST, E) => {
    // (cloned without its userData: three copies that through JSON, and the view's looks keep their state there, 25 ms a pool made
    // again on the open city's night drive; the copy starts with none)
    const ud = material.userData; material.userData = {}; let m; try { m = material.clone(); } finally { material.userData = ud; }
    m.vertexColors = false; m.name = (material.name || 'props') + ':merged';
    // (a shader of its own: three keys a material's built shader by its nodes' shapes, and two pools' buffers have the same shapes, so a
    // second pool was drawn with the first's buffers: its own copies never shown, the first's drawn again in its colour. Its shadows,
    // drawn with another material, were right. A key per pool: copies page, 2026-11-29)
    const own = ++POOLS, k0 = m.customProgramCacheKey; m.customProgramCacheKey = function () { return k0.call(this) + '|gsMerged' + own; };
    for (const k of NODES) m[k] = null;
    const e = E.element(instanceIndex), ci = e.x.bitAnd(uint(0x3fffffff)), role = e.x.shiftRight(uint(30)), v = e.y.mul(uint(PTS())).add(vertexIndex);
    const b = ci.mul(4), c0 = S.element(b), c1 = S.element(b.add(1)), c2 = S.element(b.add(2)), c3 = S.element(b.add(3));
    const p = PT.element(v), lp = vec3(uintBitsToFloat(p.x), uintBitsToFloat(p.y), uintBitsToFloat(p.z));
    const n = unpackNormal(NR.element(v));
    // where each point is (also what the shadow maps draw with: three hands a material's positionNode to its shadow material), and its
    // normal, set where three's instancing sets a copy's (NodeMaterial setupPosition, in the vertex stage's own flow: set from inside the
    // positionNode it went unseen, and every point lit as if it faced up). The classic material's own setupPosition is copied over to
    // its node material by three (NodeLibrary.fromMaterial copies every key), so the looks the view lays on it stay.
    m.positionNode = c0.xyz.mul(lp.x).add(c1.xyz.mul(lp.y)).add(c2.xyz.mul(lp.z)).add(c3.xyz);
    const nw = normalize(c0.xyz.mul(n.x).add(c1.xyz.mul(n.y)).add(c2.xyz.mul(n.z)));
    m.setupPosition = function (builder) { normalLocal.assign(nw); return Object.getPrototypeOf(this).setupPosition.call(this, builder); };
    const tint = varying(unpackUnorm4x8(p.w).xyz.mul(C.element(ci).xyz), 'gsMergeTint');
    const share = varying(select(role.equal(uint(0)), float(1), select(role.equal(uint(1)), ST.element(ci).z, ST.element(ci).z.oneMinus().negate())), 'gsMergeShare');
    m.colorNode = materialColor.mul(vec4(tint, 1));
    // a copy changing level: the level coming in keeps the pixels under its share, the one going the rest (lod-fade.js does the same)
    m.maskNode = Fn(() => {
      const s = share.toVar(), d = interleavedGradientNoise(screenCoordinate.xy);
      return select(s.greaterThanEqual(1), true, select(s.greaterThanEqual(0), d.lessThan(s), d.greaterThanEqual(s.negate().oneMinus())));
    })();
    return m;
  };
  const build = r => {
    const t0 = performance.now(); try { build1(r); } finally { const ms = performance.now() - t0; MERGE.made.n++; MERGE.made.ms += ms; MERGE.made.most = Math.max(MERGE.made.most, ms); }
  };
  // the pool and the copies' places in the buffers again (members came or went, a set grew). Within the room the buffers have, only their
  // contents change: the shaders stay as they are, and nothing is written or built for the chip. Past it, room is made (half as much
  // again as asked) and the shaders made once more.
  const build1 = r => {
    pool = cutPool(members);
    copies = 0; for (const mb of members) { mb.at = copies; mb.cap = Math.max(16, mb.im._capacity || mb.im._instancesArrayCount || 16); copies += mb.cap; mb.dirty = true; }
    // room in the lists: every copy at its nearest level twice over (a copy changing level is in two), within MERGE.most
    let want = 0; for (const mb of members) { const r0 = pool.ranges[mb.r0][1]; want += mb.cap * r0; }
    const need = { copies, clusters: pool.clusters, sets: Math.max(1, members.length), ecap: Math.max(1024, Math.min(MERGE.most, want * 2)) };
    if (!nodes || !room || Object.keys(need).some(k => need[k] > room[k])) {
      // (made first with room for the kinds' detail levels to come: hd3d.js autoCopies adds them a kind at a time after the kinds are
      // drawn, about doubling the clusters and the lists, and each time the room grew the pool was drawn with new shaders, hidden while
      // they built: 35 s in all in software on the copies page)
      const up = (k, step) => Math.ceil(Math.max(need[k], room && nodes ? room[k] * 1.5 : need[k] * (k === 'copies' ? 1.25 : 2)) / step) * step;
      room = { copies: up('copies', 256), clusters: up('clusters', 64), sets: up('sets', 8), ecap: Math.min(MERGE.most, up('ecap', 1024)) };
      alloc(r); MERGE.made.shaders++;
    }
    ecap = room.ecap;
    // the pool, the levels' runs, and every copy's slot empty until it is sent (a slot that held another copy starts its fade again)
    PTb.array.set(pool.pts); NRb.array.set(pool.nrm); BLb.array.set(pool.balls);
    for (const a of [PTb, NRb, BLb]) { a.clearUpdateRanges?.(); a.needsUpdate = true; }
    kl.array.fill(0);
    for (let s = 0; s < members.length; s++) for (let k = 0; k < members[s].levels.length; k++) { const [f, n] = pool.ranges[members[s].r0 + k]; kl.array[(s * MAX_LEVELS + k) * 2] = f; kl.array[(s * MAX_LEVELS + k) * 2 + 1] = n; }
    kl.needsUpdate = true; sets.array.fill(0); sets.needsUpdate = true;
    src.array.fill(0); col.array.fill(0); state.array.fill(0);
    for (const a of [src, col, state]) { a.clearUpdateRanges?.(); a.needsUpdate = true; }
    whole = true;
    mesh.castShadow = members[0]?.im.castShadow ?? false; mesh.receiveShadow = members[0]?.im.receiveShadow ?? false;
    mesh.userData.gsMergedSets = members.map(mb => mb.im);   // (occlude.js follows the sets themselves)
  };
  // the buffers at the room's sizes, the shaders that read them and the mesh that draws them
  const drop = () => {
    // A texture shared by all groups retains the bindings of each live
    // compute node. Dispose those nodes too, including when the pool grows.
    if (nodes) for (const n of Object.values(nodes)) n.dispose();
    nodes = null;
    if (mesh) { mesh.removeFromParent(); mesh.geometry.dispose(); mesh.material.dispose(); mesh = null; }
  };
  const alloc = () => {
    seen.asking = false; seen.every = 0;   // (a count asked of the old lists may never come back: ask the new ones on the next frame)
    drop();
    const R = room;
    src = new StorageBufferAttribute(new Float32Array(R.copies * 16), 4);
    col = new StorageBufferAttribute(new Float32Array(R.copies * 4), 4);
    state = new StorageBufferAttribute(new Float32Array(R.copies * 4), 4);
    ents = new StorageBufferAttribute(new Uint32Array(R.ecap * 2), 2);
    sets = new StorageBufferAttribute(new Float32Array(R.sets * 16), 4);   // (a set: its levels' distances, 1 to 7, and how many; its ball; whether it casts shadows)
    kl = new StorageBufferAttribute(new Uint32Array(R.sets * MAX_LEVELS * 2), 2);
    PTb = new StorageBufferAttribute(new Uint32Array(R.clusters * PTS() * 4), 4); NRb = new StorageBufferAttribute(new Uint32Array(R.clusters * PTS()), 1); BLb = new StorageBufferAttribute(new Float32Array(R.clusters * 4), 4);
    draw = new IndirectStorageBufferAttribute(new Uint32Array([PTS(), 0, 0, 0, PTS(), 0, 0, 0]), 1);
    const S = storage(src, 'vec4', R.copies * 4).toReadOnly(), C = storage(col, 'vec4', R.copies).toReadOnly(), ST = storage(state, 'vec4', R.copies), STr = storage(state, 'vec4', R.copies).toReadOnly();
    const E = storage(ents, 'uvec2', R.ecap), Er = storage(ents, 'uvec2', R.ecap).toReadOnly(), D = storage(draw, 'uint', 8).toAtomic();
    const SE = storage(sets, 'vec4', R.sets * 4).toReadOnly(), KL = storage(kl, 'uvec2', R.sets * MAX_LEVELS).toReadOnly(), BL = storage(BLb, 'vec4', R.clusters).toReadOnly();
    const PT = storage(PTb, 'uvec4', R.clusters * PTS()).toReadOnly(), NR = storage(NRb, 'uint', R.clusters * PTS()).toReadOnly();
    const Y = pyramid(), Pz = pz = texture(pyrTex()), hidden = occTest(Pz, Y.U);
    const inside = (k0, p, rad) => { let ok = dot(U.planes.element(k0).xyz, p).add(U.planes.element(k0).w).greaterThanEqual(rad.negate()); for (let k = 1; k < 6; k++) { const i = typeof k0 === 'number' ? k0 + k : k0.add(k); ok = ok.and(dot(U.planes.element(i).xyz, p).add(U.planes.element(i).w).greaterThanEqual(rad.negate())); } return ok; };
    const reset = Fn(() => { atomicStore(D.element(1), uint(0)); atomicStore(D.element(5), uint(0)); })().compute(1);
    const clampA = Fn(() => { atomicMin(D.element(1), U.ecap); })().compute(1);
    const mid = Fn(() => { atomicStore(D.element(5), atomicLoad(D.element(1))); })().compute(1);
    const clampB = Fn(() => { atomicMin(D.element(5), U.ecap); })().compute(1);
    // each copy: who sees it (0 nobody, 1 the camera, 2 only the other views) and its level and fade: x the level it shows, y the one it is leaving, z how far (1 settled), w who
    const pick = Fn(() => {
      const i = instanceIndex;
      If(i.lessThan(U.n), () => {
        const b = i.mul(4), c0 = S.element(b), c1 = S.element(b.add(1)), c2 = S.element(b.add(2)), c3 = S.element(b.add(3)).toVar();
        const st = ST.element(i).toVar(), s = uint(C.element(i).w), s4 = s.mul(4);
        If(c3.w.greaterThan(.5), () => {
          const ball = SE.element(s4.add(2)), info = SE.element(s4.add(3)), lvA = SE.element(s4), lvB = SE.element(s4.add(1));
          const sc = max(length(c0.xyz), max(length(c1.xyz), length(c2.xyz)));
          const pc = c0.xyz.mul(ball.x).add(c1.xyz.mul(ball.y)).add(c2.xyz.mul(ball.z)).add(c3.xyz).toVar(), rad = ball.w.mul(sc).toVar(), far = rad.add(8);
          const seen = inside(0, pc, rad.add(.5)).toVar(), cast = int(0).toVar();
          If(info.x.greaterThan(.5), () => {   // (a set that casts shadows: the lights' views)
            Loop({ start: int(0), end: U.ns, type: 'int', name: 'sj' }, ({ sj }) => { If(cast.equal(0), () => { If(inside(sj.add(1).mul(6), c3.xyz, far), () => { cast.assign(1); }); }); });
            If(U.extra.equal(1).and(cast.equal(0)), () => { If(inside(0, c3.xyz, far), () => { cast.assign(1); }); });
          });
          If(seen.or(cast.equal(1)), () => {
            const d = c3.xyz.sub(U.cam), d2 = dot(d, d), nl = int(lvB.w);
            const lv = int(0).toVar();
            const at = [null, lvA.x, lvA.y, lvA.z, lvA.w, lvB.x, lvB.y, lvB.z];
            for (let k = 1; k < MAX_LEVELS; k++) If(nl.greaterThan(k).and(d2.greaterThanEqual(at[k])), () => { lv.assign(k); });
            const lf = float(lv), who = float(2).toVar();
            If(seen, () => { If(U.occ.equal(1).and(hidden(pc, rad)), () => {}).Else(() => { who.assign(1); }); });
            If(U.fade.lessThan(.5).or(st.w.lessThan(.5)), () => { st.assign(vec4(lf, lf, 1, 1)); })
              .ElseIf(st.z.greaterThanEqual(1), () => { If(st.x.notEqual(lf), () => { st.assign(vec4(lf, st.x, 0, 1)); }); })
              .ElseIf(lf.equal(st.y), () => { st.assign(vec4(lf, st.x, float(1).sub(st.z), 1)); })
              .ElseIf(lf.notEqual(st.x), () => { st.assign(vec4(lf, st.x, 0, 1)); });
            st.w.assign(who);
            If(st.z.lessThan(1), () => { st.z.assign(min(st.z.add(U.step), 1)); });
          }).Else(() => { st.w.assign(0); });
        }).Else(() => { st.w.assign(0); });
        ST.element(i).assign(st);
      });
    })().compute(room.copies, [64]);
    // the lists: first (cam) the clusters the camera sees of the copies it draws; then (others) the rest of those copies' clusters, where the
    // set casts shadows, and every cluster of the copies only the other views draw. Each copy's clusters of the level it shows, and while it
    // changes level those of the one it leaves too (role 1 coming, 2 going)
    const list = cam => Fn(() => {
      const i = instanceIndex;
      If(i.lessThan(U.n), () => {
        const st = STr.element(i), w = st.w;
        If(w.greaterThan(.5), () => {
          const b = i.mul(4), c0 = S.element(b), c1 = S.element(b.add(1)), c2 = S.element(b.add(2)), c3 = S.element(b.add(3));
          const s = uint(C.element(i).w), casts = SE.element(s.mul(4).add(3)).x.greaterThan(.5), sc = max(length(c0.xyz), max(length(c1.xyz), length(c2.xyz)));
          const mine = w.lessThan(1.5);   // (the camera draws it)
          for (const [lvl, role] of [[st.x, 'shown'], [st.y, 'leaving']]) {
            const go = role === 'shown' ? w.greaterThan(.5) : st.z.lessThan(1);
            If(go, () => {
              const r = KL.element(s.mul(MAX_LEVELS).add(uint(lvl))), first = r.x, n = r.y;
              const tag = role === 'shown' ? select(st.z.lessThan(1), uint(1 << 30), uint(0)) : uint(2 << 30);
              // (a cluster in the camera's list when the camera draws the copy and the cluster is in its view; else in the others' list when anyone else could need it)
              const want = j => { const B = BL.element(first.add(j)), p = c0.xyz.mul(B.x).add(c1.xyz.mul(B.y)).add(c2.xyz.mul(B.z)).add(c3.xyz), inV = inside(0, p, B.w.mul(sc).add(.5)); return cam ? mine.and(inV) : mine.and(inV.not()).and(casts).or(mine.not()); };
              const cnt = uint(0).toVar();
              Loop({ start: uint(0), end: n, type: 'uint', name: 'cj' }, ({ cj }) => { If(want(cj), () => { cnt.addAssign(1); }); });
              If(cnt.greaterThan(0), () => {
                const at = atomicAdd(D.element(cam ? 1 : 5), cnt).toVar();
                const k = at.toVar();
                Loop({ start: uint(0), end: n, type: 'uint', name: 'cw' }, ({ cw }) => {
                  If(want(cw), () => { If(k.lessThan(U.ecap), () => { E.element(k).x.assign(i.bitOr(tag)); E.element(k).y.assign(first.add(cw)); }); k.addAssign(1); });
                });
              });
            });
          }
        });
      });
    })().compute(room.copies, [64]);
    nodes = { reset, pick, clampA, mid, clampB, cam: list(true), others: list(false) };
    // the mesh: no points of its own (the vertex shader reads the pool), drawn by the chip's count; the camera draws its part, every other view all
    const g = new BufferGeometry(); g.setAttribute('position', new BufferAttribute(new Float32Array(PTS() * 3), 3));
    // (a normal of its own, never read: the real one comes from the pool in setupPosition. Without it three's standard material takes
    // the geometry for one with no normals and drops its specular anti-aliasing, getGeometryRoughness: far things shone brighter than
    // the same things drawn kind by kind, 1% of the picture's pixels)
    g.setAttribute('normal', new BufferAttribute(new Float32Array(PTS() * 3), 3));
    g.boundingSphere = new Sphere(new Vector3(), 1e9); g.setIndirect(draw, 0);
    mesh = new Mesh(g, makeMaterial(PT, NR, S, C, STr, Er));
    mesh.frustumCulled = false; mesh.castShadow = members[0]?.im.castShadow ?? false; mesh.receiveShadow = members[0]?.im.receiveShadow ?? false;
    // send() already folds each set's matrixWorld into every copy, including the drawing centre.
    // Keep this carrier's transform at identity so moving the scene doesn't shift the copies twice.
    mesh.matrixWorldAutoUpdate = false;
    mesh.name = 'gs-merged ' + (material.name || 'props');
    Object.assign(mesh.userData, { gsTwin: true, gsMerged: true, noLod: true, detail: false, noOcclude: true, noBatch: true, noBake: true, noTrace: true, gsMoved: moved, gsBall: false });
    mesh.onBeforeRender = (rr, sc, camera, geo) => { const main = camera === mainCam; geo.indirectOffset = main ? 0 : 16; if (main) seen.main++; else seen.other++; };
    scene.add(mesh);
  };
  // a member's copies to the chip again: its places (with its set's own place in them), colours and which set
  const send = (mb, s) => {
    const im = mb.im, D = im.matricesTexture?._data, Cc = im.colorsTexture?._data, A = src.array, Cl = col.array, n = Math.min(mb.cap, im._instancesArrayCount || 0), we = im.matrixWorld.elements;
    mb.n = n;
    for (let i = 0; i < mb.cap; i++) {
      const o = (mb.at + i) * 16;
      if (i >= n || !D || !im.getActiveAndVisibilityAt(i)) { A.fill(0, o, o + 16); }
      else {
        const d = i * 16;
        for (let c = 0; c < 4; c++) for (let rw = 0; rw < 3; rw++) A[o + c * 4 + rw] = we[rw] * D[d + c * 4] + we[4 + rw] * D[d + c * 4 + 1] + we[8 + rw] * D[d + c * 4 + 2] + (c === 3 ? we[12 + rw] : 0);
        A[o + 3] = A[o + 7] = A[o + 11] = 0; A[o + 15] = 1;
      }
      const q = (mb.at + i) * 4;
      Cl[q] = Cc ? Cc[i * 4] : 1; Cl[q + 1] = Cc ? Cc[i * 4 + 1] : 1; Cl[q + 2] = Cc ? Cc[i * 4 + 2] : 1; Cl[q + 3] = s;
    }
    if (!whole) { src.addUpdateRange(mb.at * 16, mb.cap * 16); col.addUpdateRange(mb.at * 4, mb.cap * 4); }   // (after the pool is made again: all of them, once)
    src.needsUpdate = col.needsUpdate = true;
    mb.dirty = false; for (let j = 0; j < 16; j++) mb.wm[j] = we[j];
    moved++; if (mesh) mesh.userData.gsMoved = moved;
  };
  // a member changing (moved, hidden, shown, recoloured) sends it again: the library's setters and its textures' updates
  const watch = mb => {
    const im = mb.im, flag = () => { mb.dirty = true; };
    for (const k of ['setMatrixAt', 'updateInstances', 'setVisibilityAt', 'setActiveAt', 'setColorAt', 'addInstances', 'removeInstances', 'clearInstances', 'resizeBuffers']) {
      const was = im[k]; if (typeof was !== 'function') continue;
      const own = Object.prototype.hasOwnProperty.call(im, k);
      im[k] = function (...a) { flag(); return was.apply(this, a); };
      mb.undo.push(() => { if (own) im[k] = was; else delete im[k]; });
    }
  };
  const unwatch = mb => { for (const u of mb.undo.reverse()) u(); mb.undo.length = 0; };
  return {
    get mesh() { return mesh; },
    get members() { return members.map(m => m.im); },
    /** The sets drawn here this frame (a change of sets makes the pool again: rare, a city's kinds are made once). */
    take(list) {
      const k = list.map(im => im.id + ':' + (im._capacity || 0) + ':' + levelsOf(im).map(l => l.obj.geometry.id).join('.')).join(',');
      if (k === key) return false;
      for (const mb of members) unwatch(mb);
      let r0 = 0;
      members = list.map(im => { const levels = levelsOf(im), mb = { im, levels, r0, at: 0, cap: 0, n: 0, dirty: true, undo: [], wm: new Float64Array(16) }; r0 += levels.length; watch(mb); return mb; });
      key = k; pend = true;
      return true;
    },
    sync(r, cam, shadowCams, oc = null) {
      if (!members.length) { if (mesh) mesh.visible = false; return 0; }
      const occ = !!(oc?.ready && sendPyramid(oc));
      if (pend || !nodes || members.some(mb => (mb.im._capacity || 0) > mb.cap)) { pend = false; build(r); }
      if (pz.value !== pyrTex()) pz.value = pyrTex();   // (a new pyramid, the picture's size changed: the same shaders read it)
      mesh.visible = true;
      // the levels' distances (the library keeps them squared; read each frame, hd3d.js autoCopies moves them) and each set's ball
      const SA = sets.array;
      for (let s = 0; s < members.length; s++) {
        const mb = members[s], we = mb.im.matrixWorld.elements;
        for (let j = 0; j < 16; j++) if (mb.wm[j] !== we[j]) { mb.dirty = true; break; }
        if (mb.dirty || (mb.im._instancesArrayCount || 0) !== mb.n) send(mb, s);
        const L = mb.levels, d = k => k < L.length && L[k].lod ? L[k].lod.distance * (1 - (L[k].lod.hysteresis || 0)) : 1e30;
        for (let k = 1; k < 8; k++) SA[s * 16 + k - 1] = d(k); SA[s * 16 + 7] = L.length;
        let rr = 0; const g0 = L[0].obj.geometry; if (!g0.boundingSphere) g0.computeBoundingSphere(); const c = g0.boundingSphere.center;
        for (const { obj } of L) { const g = obj.geometry; if (!g.boundingSphere) g.computeBoundingSphere(); rr = Math.max(rr, g.boundingSphere.center.distanceTo(c) + g.boundingSphere.radius); }
        SA[s * 16 + 8] = c.x; SA[s * 16 + 9] = c.y; SA[s * 16 + 10] = c.z; SA[s * 16 + 11] = rr;
        SA[s * 16 + 12] = mb.im.castShadow ? 1 : 0;
      }
      sets.needsUpdate = true;
      const fadeOn = !!(FADE.on && members.some(mb => mb.levels.length > 1));
      const now = performance.now(), dt = Math.min(.1, Math.max(0, (now - (this.at || now)) / 1000)); this.at = now;
      U.fade.value = fadeOn ? 1 : 0; U.step.value = dt / Math.max(.01, FADE.s);
      U.n.value = copies; U.ecap.value = ecap; mainCam = cam;
      cam.updateMatrixWorld(); PM.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse); F.setFromProjectionMatrix(PM, cam.coordinateSystem, cam.reversedDepth);
      const P = U.planes.array; for (let k = 0; k < 6; k++) P[k].set(F.planes[k].normal.x, F.planes[k].normal.y, F.planes[k].normal.z, F.planes[k].constant);
      const all = mesh.castShadow && shadowCams ? shadowCams.length : 0, ns = Math.min(MAX_SHADOW, all);
      for (let j = 0; j < ns; j++) {
        const c = shadowCams[j]; F.setFromProjectionMatrix(PM.multiplyMatrices(c.projectionMatrix, c.matrixWorldInverse), c.coordinateSystem, c.reversedDepth);
        for (let k = 0; k < 6; k++) P[6 * (j + 1) + k].set(F.planes[k].normal.x, F.planes[k].normal.y, F.planes[k].normal.z, F.planes[k].constant);
      }
      U.ns.value = ns; U.extra.value = all > ns ? 1 : 0; U.cam.value.copy(cam.getWorldPosition(PV)); U.occ.value = occ ? 1 : 0;
      r.compute([nodes.reset, nodes.pick, nodes.cam, nodes.clampA, nodes.mid, nodes.others, nodes.clampB]); whole = false;
      // last frame's draws and triangles (the lists' lengths read back every 4 frames, the first on the first frame, a frame or two late)
      // (a frame shown again unchanged draws nothing: the counts stay those of the last frame drawn)
      if (seen.main + seen.other) { seen.calls = seen.main + seen.other; seen.tris = (seen.a * seen.main + seen.b * seen.other) * MERGE.tri; } seen.main = seen.other = 0;
      if (seen.every++ % 4 === 0 && (!seen.asking || seen.every - seen.asked > 60) && r.getArrayBufferAsync) { seen.asking = true; seen.asked = seen.every; const d = draw; r.getArrayBufferAsync(d).then(b => { if (d === draw) { const u = new Uint32Array(b); seen.a = u[1]; seen.b = u[5]; } }, () => {}).finally(() => { seen.asking = false; }); }
      return copies;
    },
    /** What it drew last frame, for the view's counts: { calls, tris } (triangles from the lists' lengths as last read back). */
    get drawn() { return { calls: seen.calls, tris: seen.tris }; },
    /** Tests: what was last sent to the chip (copies' places and colours, each set's levels and cluster ranges; sends: how many times a set's copies went up). */
    get sent() { return { places: src?.array, colours: col?.array, sets: sets?.array, ranges: kl?.array, copies, room: ecap, clusters: pool?.clusters ?? 0, sends: moved }; },
    /** Tests: { cam, all } clusters in the lists last frame, read back from the chip, and the pool's size. */
    /** Tests: wait for the lists' lengths to come back, so the next frame's counts (drawn) are this frame's (they are read every 4 frames, late). */
    async recount(r) { const u = new Uint32Array(await r.getArrayBufferAsync(draw)); seen.a = u[1]; seen.b = u[5]; },
    async counts(r, who = false) { const d = new Uint32Array(await r.getArrayBufferAsync(draw)), o = { cam: d[1], all: d[5], clusters: pool?.clusters ?? 0, copies, room: ecap };
      if (who) { const st = new Float32Array(await r.getArrayBufferAsync(state)), h = [0, 0, 0]; for (let i = 0; i < copies; i++) h[Math.round(st[i * 4 + 3])]++; o.who = h; o.lv = Array.from(st.slice(0, 16)); }
      return o; },
    dispose() { for (const mb of members) unwatch(mb); members = []; key = ''; drop(); room = null; },
  };
}

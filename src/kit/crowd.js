// gs.props.Crowd: hundreds of animated people or animals for the cost of a few draws (Next Gen).
//
// A person drawn the usual way (gs.models.human, gs.poses.person, gs.models.creature) is a skinned mesh
// with a skeleton of its own: its pose is worked out bone by bone in JavaScript every frame, its bones
// are sent to the graphics chip, and it is a draw (or seven) by itself. Fine for a squad, not for a
// street, a stand full of fans or a herd.
// A crowd writes each kind's movement down once instead: every move it will make (walk, run, cheer...)
// is played through and where each bone is in each frame goes into a texture, a row a frame. From then
// on a member of the crowd is five numbers for the graphics chip (where, which way, how big, which two
// rows of the texture and how far between them) and every one of a kind at one level of detail is drawn
// in a single draw, bent into its pose by the vertex shader. Nothing is posed in JavaScript.
//
//   const { Crowd } = gs.props, { human } = gs.models;
//   make()   { human.all([{ seed: 1 }, { seed: 2 }]);                                   // sculpted first, as for any human()
//              crowd = new Crowd(view, { of: [human({ seed: 1 }), human({ seed: 2 })], moves: ['idle', 'walk', 'run', 'wave'] }); }
//   reset()  { crowd.clear(); for (let i = 0; i < 300; i++) crowd.add({ x, z, turn, kind: i % 2, move: 'walk', size: .95 + R() * .1 }); }
//   update(dt) {
//     for (const p of crowd.list) { p.x += Math.sin(p.turn) * 1.3 * dt; p.z += Math.cos(p.turn) * 1.3 * dt; }   // move them as your game likes
//     crowd.update(dt);                                                                  // after the camera has moved
//   }
//
// What it looks after by itself: a stride that follows how far each one really moved (feet don't slide),
// a short blend when a move changes, who is in view (the rest are not sent at all), how finely each is
// drawn for its size on screen (the kind's own detail levels, or simpler shapes made here), shadows on
// both backends, and where each was last frame for SGSR 2 and motion blur.
// Not in it: faces, fur and hair strands, hands onto things, feet planted on slopes (give each its
// ground height as y), and anything else that needs a skeleton: for the one the player is looking at,
// take a member out (hide it) and stand a real human() in its place.
// The WebGL shader edit is the 'crowd' look below; crowd-gpu.js crowdLook is the same as nodes.
import { timed } from './prof.js';
import { BufferAttribute, Color, DataTexture, DynamicDrawUsage, FloatType, Frustum, Group, InstancedBufferGeometry, InstancedInterleavedBuffer, InterleavedBuffer, InterleavedBufferAttribute, Matrix4, Mesh, MeshBasicMaterial, MeshDepthMaterial, MeshDistanceMaterial, MeshNormalMaterial, NearestFilter, NoBlending, RGBAFormat, Sphere, Vector3 } from 'three';
import { lookPatch, looksOf, lookSpec } from './looks.js';
import { MeshoptSimplifier } from 'three/examples/jsm/libs/meshopt_simplifier.module.js';
import { HD } from './hd3d.js';
import { sameList } from './slim.js';
import { skin8 } from './slim-core.js';
import { figureCapsule } from './sunmask.js';
import { BODY_LAYER } from './scene-list.js';
import { wearTargets } from './models/human-wardrobe.js';

const CYCLE = 32, FPS = 24, FADE = .25, STRIDE = 24;   // rows a stride cycle, rows a second for moves by the clock, seconds a blend takes, numbers a member
const FINE = .15, KEEP = 1.4, NOMINAL = 800;            // triangles a member wants for each pixel of its height, squared (of a screen 800 high: triangles about two pixels across); a level is kept until one 1.4 times as fine would do
const APART = 4, LAST = 500, LEAST = 100;              // levels are at most this many times apart in triangles (more are made between); the coarsest with each piece's edges held has about LAST, and those after it (held to half a pixel instead) down to about LEAST
const HOLD = Math.sqrt(KEEP);                           // (the same in pixels of height, for a level held to how tall its members may stand: px)
const TIER = [.5, .75, 1, 1];                           // how tall a member counts as, by quality tier (as human().see())
const CAP_NEAR = 15;   // (WebGPU, sun mask: members nearer than this keep a real shadow; their level's further members too)
const PAD = .2;        // extra room in metres around the pose bounds
const M4 = new Matrix4(), INV = new Matrix4(), IDENTITY = new Matrix4(), PS = new Matrix4(), FR = new Frustum(), DRAW = new Frustum(), BALL = new Sphere(), V = new Vector3();

// SGSR 2 jitters a perspective camera by up to half a render pixel after update(). Its
// x/y offsets can use the wider planes prepared there. A zoom or a resize cannot.
function sameProjection(a, b, jitter) {
  if (!jitter) return a.equals(b);
  const x = a.elements, y = b.elements;
  for (let i = 0; i < 16; i++) if (x[i] !== y[i] && ((i !== 8 && i !== 9) || Math.abs(x[i] - y[i]) > jitter)) return false;
  return true;
}

/* ---------- the look (WebGL): a vertex takes its pose from two rows of the kind's texture ---------- */
const HEAD = `attribute vec4 gsAt, gsCrowd, gsTint, gsSkinI, gsSkinW, gsWear, gsPart;
uniform highp sampler2D gsBake;
varying vec3 vGsTint;
// a member's colour for one of its garments (packWear: 1 + its sRGB as a 24-bit number; 0: none), as linear
vec3 gsUnpack(float v) {
  uint u = uint(v) - 1u; vec3 c = vec3(float((u >> 16u) & 255u), float((u >> 8u) & 255u), float(u & 255u)) / 255.;
  return mix(c / 12.92, pow((c + .055) / 1.055, vec3(2.4)), step(vec3(.04045), c));
}
// what this point's colour is multiplied by: its garment's colour on this member (the crowd's colours of a garment are each point's
// shade of it, crowdGeo), or nothing
vec3 gsWearOf() {
  int k = int(gsPart.x + .5); float v = k == 1 ? gsWear.x : k == 2 ? gsWear.y : k == 3 ? gsWear.z : k == 4 ? gsWear.w : k == 5 ? gsTint.a : 0.;
  return v > .5 ? gsUnpack(v) : vec3(1.);
}
mat4 gsBone(float i, float row) {
  int x = int(i + .5) * 3, y = int(row + .5);
  vec4 a = texelFetch(gsBake, ivec2(x, y), 0), b = texelFetch(gsBake, ivec2(x + 1, y), 0), c = texelFetch(gsBake, ivec2(x + 2, y), 0);
  return mat4(a.x, b.x, c.x, 0., a.y, b.y, c.y, 0., a.z, b.z, c.z, 0., a.w, b.w, c.w, 1.);
}
mat4 gsPose(float row) {
  mat4 m = gsBone(gsSkinI.x, row) * gsSkinW.x;
  if (gsSkinW.y > 0.) m += gsBone(gsSkinI.y, row) * gsSkinW.y;
  if (gsSkinW.z > 0.) m += gsBone(gsSkinI.z, row) * gsSkinW.z;
  if (gsSkinW.w > 0.) m += gsBone(gsSkinI.w, row) * gsSkinW.w;
  return m;
}
mat4 gsCrowdM() {
  mat4 m = gsPose(gsCrowd.x);
  if (gsCrowd.z > 0.) m = m * (1. - gsCrowd.z) + gsPose(gsCrowd.y) * gsCrowd.z;
  float c = cos(gsAt.w) * gsCrowd.w, s = sin(gsAt.w) * gsCrowd.w;
  return mat4(c, 0., -s, 0., 0., gsCrowd.w, 0., 0., s, 0., c, 0., gsAt.xyz, 1.) * m;
}
`;
const AT = c => `#include <${c}>`;
const crowdSpec = (uniforms, depth = false) => ({
  uniforms, vertexHead: HEAD, fragmentHead: depth ? '' : 'varying vec3 vGsTint;\n',
  vertex: [
    [AT('uv_vertex'), 'after', '\n  mat4 gsM = gsCrowdM(); vGsTint = gsTint.rgb;' + (depth ? '' : '\n#ifndef USE_COLOR\n  vGsTint *= gsWearOf();\n#endif')],
    // (a garment's colour times each point's shade of it, a point at a time: times each other only after both were spread across a triangle,
    // a point the garment's lighter shade beside one of another garment or none had made a pale smear between them)
    ...(depth ? [] : [[AT('color_vertex'), 'after', '\n#ifdef USE_COLOR\n  vColor.rgb *= gsWearOf();\n#endif']]),
    [AT('beginnormal_vertex'), 'after', '\n  objectNormal = normalize(mat3(gsM) * objectNormal);\n#ifdef USE_TANGENT\n  objectTangent = normalize(mat3(gsM) * objectTangent);\n#endif'],
    [AT('begin_vertex'), 'after', '\n  transformed = (gsM * vec4(transformed, 1.)).xyz;'],
  ],
  fragment: depth ? [] : [[AT('color_fragment'), 'after', '\n  diffuseColor.rgb *= vGsTint;']],
});

/* ---------- a kind: one figure's moves written into a texture, and its shapes ---------- */
// Lay out all moves first. Each rig writes directly into its final rows,
// with the stride of the widest skeleton, leaving any spare texels zero.
function layout(src, moves, start) {
  const rig = src.rig, meshes = (src.lods || [src.mesh]).filter(Boolean), sk = meshes[0]?.skeleton;
  if (!rig?.pace || !sk) throw new Error('gs.props.Crowd: each of `of` is a figure with a rig and a skinned mesh (gs.models.human, gs.poses.person, gs.models.creature)');
  const plan = {}; let rows = 0;
  for (const name of moves) {
    const pace = rig.pace(name); if (!pace || plan[name]) continue;
    const still = !pace.rate && !(pace.per > 0), n = still ? 1 : pace.rate ? CYCLE : Math.max(8, Math.min(64, Math.ceil(FPS / pace.per)));
    const loop = !still && !pace.once;
    plan[name] = { base: start + rows, n, loop, rate: pace.rate, per: pace.per, once: pace.once }; rows += n + (loop ? 1 : 0);
  }
  if (!rows) throw new Error('gs.props.Crowd: none of the moves ' + moves.join(', ') + ' is a pose of this figure\'s rig');
  return { src, plan, rows, meshes, size: src.scale.y || 1 };
}
// The figure stands at the origin, unturned and full size, while each move is played through.
function bake({ src, meshes, plan }, data, W, street) {
  const rig = src.rig, sk = meshes[0].skeleton, bind = meshes[0].bindMatrix;
  const B = sk.bones.length, was = { par: src.parent, p: src.position.clone(), q: src.quaternion.clone(), s: src.scale.clone(), layers: rig.layers, weight: rig.weight, on: rig.blendOn, k: rig.blendK, bw: rig.bw, top: rig.top, topOn: rig.topOn, topW: rig.topW, fadeT: rig.fadeT };
  const lod = src.lod, steps = rig.steps, momentum = rig.momentum, follow = rig.follow, face = rig.face, lead = rig.lead, manner = rig.manner, hands = rig.hands;
  if (lod) src.lod = 0;   // (a person seen from further off leaves its small bones, fingers and toes, out of the scene: every bone is wanted here)
  src.removeFromParent(); src.position.set(0, 0, 0); src.quaternion.identity(); src.scale.setScalar(1);
  // A fresh city figure stands in mesh space and has no props. Sample its
  // bones in parent order, skipping the five skinned meshes' world inverses
  // and the intermediate copy through Skeleton.boneMatrices. Other figures
  // may have attachments, custom transforms or a different space.
  let flat;
  if (street && bind.equals(IDENTITY)) {
    src.updateMatrixWorld(true);
    const bones = [];
    src.traverse(b => { if (b.isBone) bones.push(b); });
    if (bones.length === B && meshes[0].matrixWorld.equals(IDENTITY) &&
        bones.every(b => (b.parent === src || b.parent.isBone) && b.matrixAutoUpdate && b.matrixWorldAutoUpdate)) flat = bones;
  }
  const writeFlat = row => {
    for (let i = 0; i < B; i++) {
      const b = flat[i];
      b.updateMatrix();   // Includes the half bends and muscle bulges (poses.js).
      b.matrixWorld.multiplyMatrices(b.parent.matrixWorld, b.matrix);
    }
    for (let i = 0, o = row * W * 4; i < B; i++, o += 12) {
      const e = M4.multiplyMatrices(sk.bones[i].matrixWorld, sk.boneInverses[i]).elements;
      data[o] = e[0]; data[o + 1] = e[4]; data[o + 2] = e[8]; data[o + 3] = e[12];
      data[o + 4] = e[1]; data[o + 5] = e[5]; data[o + 6] = e[9]; data[o + 7] = e[13];
      data[o + 8] = e[2]; data[o + 9] = e[6]; data[o + 10] = e[10]; data[o + 11] = e[14];
    }
  };
  const write = row => {
    src.updateMatrixWorld(true); sk.update();
    // With the figure at the origin the usual human rig already has its
    // matrices in mesh space. Just transpose and omit the last row.
    const direct = meshes[0].matrixWorld.equals(IDENTITY) && bind.equals(IDENTITY);
    if (!direct) INV.copy(meshes[0].matrixWorld).invert();
    for (let b = 0; b < B; b++) {
      const e = direct ? sk.boneMatrices : M4.fromArray(sk.boneMatrices, b * 16).premultiply(INV).multiply(bind).elements;
      const i = direct ? b * 16 : 0, o = (row * W + b * 3) * 4;
      data[o] = e[i]; data[o + 1] = e[i + 4]; data[o + 2] = e[i + 8]; data[o + 3] = e[i + 12];
      data[o + 4] = e[i + 1]; data[o + 5] = e[i + 5]; data[o + 6] = e[i + 9]; data[o + 7] = e[i + 13];
      data[o + 8] = e[i + 2]; data[o + 9] = e[i + 6]; data[o + 10] = e[i + 10]; data[o + 11] = e[i + 14];
    }
  };
  rig.weight = 0; rig.blendOn = false; rig.blendK = 0; rig.bw = null; rig.top = null; rig.topOn = false; rig.topW = 0; rig.fadeT = 0; rig.steps = false;   // (the moves as they are drawn: no feet kept where they stood,
  rig.momentum = false; follow?.reset(); rig.follow = null; face?.still?.(); rig.face = null; lead?.reset(); rig.lead = null; rig.manner = null;   // nothing carried over from the move before, nothing swinging, and a face at rest: eyes open, mouth shut)
  // A live person's hands gradually clear their clothes. Sampling unrelated poses
  // with dt = 0 would accumulate that correction across moves without releasing it.
  rig.hands = null;
  for (const name in plan) {
    const m = plan[name], total = m.n + (m.loop ? 1 : 0);
    for (let f = 0; f < total; f++) {
      rig.layers = [{ name, w: 1, phase: m.loop ? (f % m.n) / m.n : m.n > 1 ? f / (m.n - 1) : 0, pin: true }];
      rig.update(0); if (flat) writeFlat(m.base + f); else write(m.base + f);
    }
  }
  // the figure back as it was given
  Object.assign(rig, { layers: was.layers, weight: was.weight, blendOn: was.on, blendK: was.k, bw: was.bw, top: was.top, topOn: was.topOn, topW: was.topW, fadeT: was.fadeT, steps, momentum, follow, face, lead, manner, hands }); if (rig.mom) rig.mom.has = rig.mom.live = false; rig.update(0);
  src.position.copy(was.p); src.quaternion.copy(was.q); src.scale.copy(was.s); was.par?.add(src); if (lod) src.lod = lod; src.updateMatrixWorld(true);
}
// A shape for the crowd: the figure's own points, with its bones and weights as plain numbers a vertex
// (the same on both backends), no blend shapes, and room for the members' numbers.
function crowdGeo(g, seen = new Map()) {
  // (the figure's own numbers, in lists of the crowd's own, each kept the way the figure keeps it, slim.js: freeing a
  // shape frees its lists on the chip, and the figure may still be drawn)
  // seen: the lists already made for this kind, so a figure's levels of detail, which are other triangles of the same points,
  // send those points to the chip once between them, as the figure does
  const own = a => { let b = seen.get(a); if (!b) seen.set(a, b = sameList(a, seen)); return b; };
  const o = new InstancedBufferGeometry(); if (g.index) o.setIndex(own(g.index));
  // (a figure that knows which garment each point is of, gs.models.human: those points' colours as their shade of the garment's own colour,
  // so each member's wear can be laid over them; the figure's own colours are the members' who wear nothing else)
  const W = g.userData.wear, mine = g.userData.wearOwn, C = g.attributes.color, worn = !!(W && mine && C && !C.isInterleavedBufferAttribute && W.length === C.count);
  for (const k of ['position', 'normal', 'uv', 'uv1', 'color', 'tangent']) if (g.attributes[k]) o.setAttribute(k, worn && k === 'color' ? shaded(C, W, mine, seen) : own(g.attributes[k]));
  // bone numbers and weights: eight bytes a point (sixteen for a figure of more than 256 bones), the weights adding up to one, then the
  // garment it is of (four more: 0 none, 1 top, 2 legs, 3 jacket, 4 feet, 5 hair: human-wardrobe.js WEAR_PARTS)
  const si = g.attributes.skinIndex, sw = g.attributes.skinWeight, n = si.count; let skin = seen.get(si);
  if (!skin) {
    // slim() already ran skin8 on human figures. Copy its two packed words
    // per vertex without expanding the weights to floats and sorting again.
    let b8;
    if (si.data && si.data === sw.data && si.data.stride === 8 && si.offset === 0 && sw.offset === 4 &&
        !si.normalized && sw.normalized && si.array instanceof Uint8Array && g.userData.gsSlim?.lists?.includes('skinWeight')) {
      b8 = si.array;
    } else {
      const I = new Float32Array(n * 4), Wt = new Float32Array(n * 4);
      for (let i = 0; i < n; i++) { const q = i * 4; I[q] = si.getX(i); I[q + 1] = si.getY(i); I[q + 2] = si.getZ(i); I[q + 3] = si.getW(i); Wt[q] = sw.getX(i); Wt[q + 1] = sw.getY(i); Wt[q + 2] = sw.getZ(i); Wt[q + 3] = sw.getW(i); }
      b8 = skin8(I, Wt, n).array;
    }
    const b = new b8.constructor(n * 12);
    for (let i = 0, src = 0, dst = 0; i < n; i++, src += 8, dst += 12) {
      for (let j = 0; j < 8; j++) b[dst + j] = b8[src + j];
      if (worn) b[dst + 8] = W[i];
    }
    seen.set(si, skin = new InterleavedBuffer(b, 12));   // (one list for all three: WebGPU takes eight lists a shape at most)
  }
  o.setAttribute('gsSkinI', new InterleavedBufferAttribute(skin, 4, 0, false)); o.setAttribute('gsSkinW', new InterleavedBufferAttribute(skin, 4, 4, true)); o.setAttribute('gsPart', new InterleavedBufferAttribute(skin, 4, 8, false));
  for (const gr of g.groups) o.addGroup(gr.start, gr.count, gr.materialIndex);
  o.instanceCount = 0; o.boundingSphere = new Sphere(new Vector3(), 1e-3);
  return o;
}
// A figure's colours with each garment's points as their shade of its colour (their colour over the garment's own): a member's wear times it is
// that member's garment, in the light and creases and wear the figure was sculpted with
function shaded(C, W, mine, seen) {
  let b = seen.get(C); if (b) return b;
  const a = C.array, sz = C.itemSize, out = new a.constructor(a.length);
  for (let j = 0; j < C.count; j++) { const o = j * sz, c = W[j] ? mine[W[j] - 1] : null; for (let k = 0; k < sz; k++) out[o + k] = c && k < 3 ? a[o + k] / Math.max(1e-5, c[k]) : a[o + k]; }
  b = new BufferAttribute(out, sz, C.normalized); b.gpuType = C.gpuType; b.name = C.name; seen.set(C, b);
  return b;
}
const trisOf = g => (g.index ? g.index.count : g.attributes.position.count) / 3;
// Whether simplified now or by the app builder, only the triangles change.
// Share the parent's vertices and skin, never its per-instance lists.
function onPoints(geo, index, counts, loose) {
  const o = new InstancedBufferGeometry();
  for (let i = 0, start = 0; i < geo.groups.length; i++) {
    o.addGroup(start, counts[i], geo.groups[i].materialIndex);
    start += counts[i];
  }
  o.setIndex(new BufferAttribute(index, 1));
  for (const k in geo.attributes) if (!geo.attributes[k].data?.isInstancedInterleavedBuffer) o.setAttribute(k, geo.attributes[k]);
  o.instanceCount = 0; o.boundingSphere = new Sphere(new Vector3(), 1e-3);
  if (loose !== undefined) o.loose = loose;
  return o;
}
// A coarser shape from a crowd's shape: the same points (the same lists on the chip), about `keep` of its triangles,
// material by material. null if the simplifier is not in yet. err: 0 keeps each piece's edges where they are; otherwise
// the most its surface may move, in metres, with `loose` its edges free to slide ('seams') or its points merged on a grid ('grid':
// sloppy, for a shape of many small pieces that a member a few pixels tall draws as one); null if that is more than err
function thinned(geo, keep, err = 0, loose = 'seams') {
  const P = geo.attributes.position, ix = geo.index?.array; if (!ix) return null;
  const pos = P.isInterleavedBufferAttribute || P.itemSize !== 3 || !(P.array instanceof Float32Array) ? Float32Array.from({ length: P.count * 3 }, (_, i) => P.getComponent(i / 3 | 0, i % 3)) : P.array;
  const groups = geo.groups.length ? geo.groups : [{ start: 0, count: ix.length, materialIndex: 0 }], parts = []; let n = 0;
  try {
    var scale = err && MeshoptSimplifier.getScale(pos, 3), rel = err && err / scale, me = 0;   // (the simplifier's errors are of the shape's size)
    for (const g of groups) {
      const sub = Uint32Array.from(ix.subarray(g.start, g.start + g.count)), to = Math.max(3, Math.floor(sub.length * keep / 3) * 3);
      const [res, e] = !err ? MeshoptSimplifier.simplify(sub, pos, 3, to, 1, ['LockBorder']) : loose === 'grid' ? MeshoptSimplifier.simplifySloppy(sub, pos, 3, null, to, rel)
        : MeshoptSimplifier.simplify(sub, pos, 3, to, rel, ['Permissive']);
      if (err && e > rel) return null; me = Math.max(me, e);
      parts.push(res); n += res.length;
    }
  } catch (_) { return null; }
  const out = P.count > 65535 ? new Uint32Array(n) : new Uint16Array(n);
  let start = 0;
  for (const p of parts) { out.set(p, start); start += p.length; }
  return onPoints(geo, out, parts.map(p => p.length), err ? me * scale : undefined);
}

// A device can have a different saved sculpt with the same vertex count.
// Compare both inputs to Meshopt and the material boundaries. The file
// itself is checked against the app's SHA-256 before it reaches here.
function shapeKey(g, tall) {
  const p = g.attributes.position;
  const hash = a => {
    const bytes = new Uint8Array(a.buffer, a.byteOffset, a.byteLength);
    let h = 2166136261;
    for (let i = 0; i < bytes.length; i++) h = Math.imul(h ^ bytes[i], 16777619);
    return h;
  };
  return JSON.stringify([tall, p.count, p.itemSize, p.normalized, p.data?.stride, p.offset,
    p.array.constructor.name, hash(p.array), g.index.count, hash(g.index.array), g.groups]);
}
// Used only by scripts/opening-cast.mjs. Each original level supplies the
// material and vertices for all the simpler levels before the next one.
export function crowdIndices(crowd) {
  return crowd.kinds.map(k => k.own.map((first, i) => ({
    key: shapeKey(k.levels[first].geo, k.h),
    levels: k.levels.slice(first + 1, k.own[i + 1]).map(({ geo }) => ({
      index: geo.index.array, counts: geo.groups.map(g => g.count), loose: geo.loose,
    })),
  })));
}
function matchingIndices(table, own, tall) {
  return Array.isArray(table) && table.length === own.length && own.every(({ geo }, i) => {
    const row = table[i], n = geo.attributes.position.count;
    if (!geo.index || !Array.isArray(row?.levels) || row.key !== shapeKey(geo, tall)) return false;
    let size = geo.index.count;
    for (const level of row.levels) {
      const { index, counts, loose } = level || {};
      if (!(index instanceof (n > 65535 ? Uint32Array : Uint16Array)) ||
          !index.length || index.length % 3 || index.length > size * .8 ||
          !Array.isArray(counts) || counts.length !== geo.groups.length ||
          counts.some(c => !Number.isSafeInteger(c) || c < 0 || c % 3) ||
          (counts.length && counts.reduce((a, b) => a + b) !== index.length) ||
          (loose !== undefined && (!Number.isFinite(loose) || loose < 0))) return false;
      for (let j = 0; j < index.length; j++) if (index[j] >= n) return false;
      size = index.length;
    }
    return true;
  });
}
// Where a shape's points are in one row of a kind's moves, worked out here as the shader does it: [x0, y0, z0, x1, y1, z1].
// (How big a member is as it stands, for leaving it out of view and for ray(); and the kit test checks the rows with it.)
export function posedBox(g, data, W, row, each = null) {
  const P = g.attributes.position, si = g.attributes.skinIndex, sw = g.attributes.skinWeight, box = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity], I = [0, 0, 0, 0], Wt = [0, 0, 0, 0];
  for (let i = 0; i < P.count; i++) {
    const x = P.getX(i), y = P.getY(i), z = P.getZ(i); let px = 0, py = 0, pz = 0;
    I[0] = si.getX(i); I[1] = si.getY(i); I[2] = si.getZ(i); I[3] = si.getW(i); Wt[0] = sw.getX(i); Wt[1] = sw.getY(i); Wt[2] = sw.getZ(i); Wt[3] = sw.getW(i);
    let sum = Wt[0] + Wt[1] + Wt[2] + Wt[3]; if (!(Wt[0] > 0)) { Wt[0] = 1; Wt[1] = Wt[2] = Wt[3] = 0; sum = 1; }
    for (let j = 0; j < 4; j++) {
      const w = Wt[j] / sum; if (!(w > 0)) continue;
      const o = (row * W + I[j] * 3) * 4;
      px += w * (data[o] * x + data[o + 1] * y + data[o + 2] * z + data[o + 3]); py += w * (data[o + 4] * x + data[o + 5] * y + data[o + 6] * z + data[o + 7]); pz += w * (data[o + 8] * x + data[o + 9] * y + data[o + 10] * z + data[o + 11]);
    }
    if (px < box[0]) box[0] = px; if (py < box[1]) box[1] = py; if (pz < box[2]) box[2] = pz; if (px > box[3]) box[3] = px; if (py > box[4]) box[4] = py; if (pz > box[5]) box[5] = pz;
    each?.(i, px, py, pz);
  }
  return box;
}

// City can bake a crowd before a view exists. Attach the finished group
// and register its pose texture with exactly the scene that draws it.
export function attachCrowd(crowd, view) {
  crowd.view = view;
  crowd.scene = view.scene || view;
  crowd.scene.add(crowd.group);
  (crowd.scene.userData.gsPosed ||= new Set()).add(crowd);
  return crowd;
}

/**
 * A crowd in a Next Gen view. of: the figures its members are copies of, one a kind (each a human(),
 * person() or creature() made for the crowd: it is not put in the scene); moves: the poses of their rigs
 * the members will use (the first is what a new member does); far: metres past which none is drawn;
 * shadows: whether they cast them; reach: how far out of view (metres) a member is still drawn, for
 * its shadow and for a camera that turns before the next update.
 */
export class Crowd {
  constructor(view, { of = [], moves = ['idle', 'walk', 'run'], far = 160, shadows = true, reach = 5, street = false } = {}, indices = null) {
    this.far = far; this.reach = reach; this.shadows = shadows; this.moves = moves.slice();
    this.list = []; this.made = 0; this.visible = true;
    this.cullCam = null; this.cullWorld = new Matrix4(); this.cullProjection = new Matrix4();
    this.age = 0; this.hooked = false;   // frames the view has drawn since the last update(); whether a view tells us (frame())
    /** Set to 0, 1 or 2 to draw every member at that one of its figure's own levels of detail (null: by size on screen). */
    this.lod = null;
    /** Coarsest own level allowed when picking by size on screen (0: all levels; 1: skip level 0). */
    this.minLod = 0;
    /** What the last update() drew: members, how many were sent to be drawn, how many at each level of detail, draws and triangles a frame. */
    this.info = { members: 0, drawn: 0, levels: [], draws: 0, triangles: 0 };
    const srcs = [].concat(of); if (!srcs.length) throw new Error('gs.props.Crowd: give it at least one figure, { of: [human(...)] }');
    // every kind's moves in one texture, a kind under the last (so all the kinds share their shaders)
    let W = 0, rows = 0;
    const baked = srcs.map(src => {
      const b = layout(src, this.moves, rows);
      W = Math.max(W, b.meshes[0].skeleton.bones.length * 3); rows += b.rows;
      return b;
    });
    const data = new Float32Array(W * rows * 4);
    for (const b of baked) {
      bake(b, data, W, street);
      // (how big it stands in its first move, by its coarsest shape: its arms are out as it was sculpted)
      const g = b.meshes[b.meshes.length - 1].geometry; b.box = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
      for (const f of [0, .25, .5, .75]) { const m = Object.values(b.plan)[0], bx = posedBox(g, data, W, m.base + Math.min(m.n - 1, Math.floor(f * m.n))); for (let i = 0; i < 3; i++) { b.box[i] = Math.min(b.box[i], bx[i]); b.box[i + 3] = Math.max(b.box[i + 3], bx[i + 3]); } }
    }
    const tex = this.tex = new DataTexture(data, W, rows, RGBAFormat, FloatType); tex.minFilter = tex.magFilter = NearestFilter; tex.generateMipmaps = false; tex.needsUpdate = true;
    const U = this.uniforms = { gsBake: { value: tex } }, mats = this.mats = new Map();
    // each of the figures' materials with the look added (a copy: the figure's own may be on a skinned mesh too; people share theirs, so the kinds share the copies)
    const mat = m => { let c = mats.get(m); if (c) return c; c = m.clone(); c.userData = { ...m.userData, gsCrowd: true }; delete c.userData.gsLooks; delete c.userData.gsGpu; for (const n of looksOf(m)) lookPatch(c, n, lookSpec(m, n)); lookPatch(c, 'crowd', crowdSpec(U)); mats.set(m, c); return c; };
    // plain materials that know the poses: for the shadow maps, and for the pictures of depth, normals and what is shiny that WebGL's ambient occlusion and reflections draw (drawPosed)
    const plain = m => { m.userData.gsCrowd = true; lookPatch(m, 'crowd', crowdSpec(U, true)); return m; };
    const depth = this.depth = plain(new MeshDepthMaterial()), dist = this.dist = plain(new MeshDistanceMaterial());
    this.normal = plain(new MeshNormalMaterial({ blending: NoBlending })); this.black = plain(new MeshBasicMaterial({ color: 0 }));
    const group = this.group = new Group(); group.name = 'gs-crowd';
    if (view) attachCrowd(this, view);
    this.kinds = baked.map((b, kind) => {
      // its shapes, finest first: the figure's own levels of detail, with more made between any two of them over four times apart
      // in triangles, and after its last down to about LAST (a figure's own coarsest is made for a squad, not for hundreds a few pixels tall).
      // It is thinned with each piece's edges held; that stops at 700 to 1,200 triangles for a dressed figure of 40 to 70 pieces split at
      // every seam (which a member 40 pixels tall draws at under a pixel a triangle), so the coarser ones after it are held by how far
      // they moved its surface instead
      const tall = Math.max(.2, b.box[4] - Math.min(0, b.box[1])), seen = new Map(), own = b.meshes.map((m, i) => ({ geo: crowdGeo(m.geometry, seen), material: m.material, own: i })), shapes = [];
      const saved = street && indices?.length === baked.length && matchingIndices(indices[kind], own, tall) && indices[kind];
      own.forEach((o, i) => {
        shapes.push(o);
        if (saved) {
          for (const { index, counts, loose } of saved[i].levels) {
            const geo = onPoints(o.geo, index, counts, loose), px = loose === undefined ? Infinity : .5 * tall / Math.max(1e-4, loose);
            shapes.push({ geo, material: o.material, own: -1, px });
          }
          return;
        }
        const next = own[i + 1], t = trisOf(o.geo), to = next ? trisOf(next.geo) : t > LAST * 2 ? LAST : 0; let from = o, tt = t;
        const thin = k => { const g = thinned(from.geo, k); return g && trisOf(g) <= tt * .8 ? g : null; };
        while (to && tt / to > APART) { const g = thin(Math.sqrt(to / tt)); if (!g) break; from = { geo: g, material: o.material, own: -1 }; tt = trisOf(g); shapes.push(from); }
        if (!next && to && tt > to * 1.5) { const g = thin(to / tt); if (g) { from = { geo: g, material: o.material, own: -1 }; tt = trisOf(g); shapes.push(from); } }
        // then coarser still from the figure's own last shape, its edges let slide or its points merged on a grid, whichever moves its
        // surface less: each such level is drawn only for a member short enough on screen that its surface moved under half a pixel (px)
        for (let px = Infinity; !next && tt > LEAST * 1.5;) {
          const n = Math.max(LEAST, tt / 1.8), lim = tall * .1, a = thinned(o.geo, n / t, lim, 'seams'), b = thinned(o.geo, n / t, lim, 'grid');
          const g = [a, b].filter(g => g && trisOf(g) <= tt * .8).sort((x, y) => x.loose - y.loose)[0]; if (!g) break;
          const p = .5 * tall / Math.max(1e-4, g.loose);
          if (p >= px) break; px = p; tt = trisOf(g); shapes.push({ geo: g, material: o.material, own: -1, px });
        }
      });
      // h: how tall it stands; r: a ball round it whatever its move (a stride reaches further than it stands); w: how thick it is, for ray()
      const [x0, y0, z0, x1, y1, z1] = b.box, h = Math.max(.2, y1 - Math.min(0, y0)), ex = x1 - x0, ez = z1 - z0, r = Math.hypot(h / 2, Math.max(ex, ez) / 2) * 1.5;
      const k = { plan: b.plan, size: b.size, h, r, w: (ex + ez) / 2, d: ez, cy: h / 2, levels: [], own: [], wearOwn: b.meshes[0].geometry.userData.wearOwn || null };
      for (const s of shapes) {
        const geo = s.geo, mesh = new Mesh(geo, Array.isArray(s.material) ? s.material.map(mat) : mat(s.material));
        if (s.own >= 0) k.own[s.own] = k.levels.length;
        mesh.name = 'gs-crowd'; mesh.castShadow = this.shadows; mesh.receiveShadow = true; mesh.matrixAutoUpdate = false; mesh.visible = false; mesh.raycast = () => {};
        mesh.customDepthMaterial = depth; mesh.customDistanceMaterial = dist;
        // (its ball is kept round the members it draws, and it says when they moved: hd3d.js shadowLights; the rest is for big still meshes)
        Object.assign(mesh.userData, { gsMoved: 0, gsBall: true, noBatch: true, noLod: true, noOcclude: true, noContact: true, detail: false });
        const lv = { mesh, geo, n: 0, front: 0, cap: 0, buf: null, a: null, held: -1, tris: trisOf(geo), px: s.px || Infinity, draws: Array.isArray(s.material) ? Math.max(1, geo.groups.length) : 1 };
        // WebGL: drawn with a material that is not the crowd's (a pass that draws everything with one material of its own), every
        // member would stand unposed at the middle of the world: it draws nothing then. (WebGPU hands such a pass the crowd's own nodes.)
        mesh.onBeforeRender = (r, sc, cam, g, m) => {
          if (r.isWebGLRenderer && !m.userData.gsCrowd) { lv.held = g.instanceCount; g.instanceCount = 0; }
          // Only the camera whose planes were tested can take the shorter list. Keep the full
          // reach for shadow passes, mirrors and a camera moved or resized since update().
          else if (lv.front < lv.n && cam === this.cullCam && this.cullWorld.equals(cam.matrixWorld) && sameProjection(this.cullProjection, cam.projectionMatrix, this.jitter)) {
            lv.held = g.instanceCount; g.instanceCount = lv.front;
          }
        };
        mesh.onAfterRender = (r, sc, cam, g) => { if (lv.held >= 0) { g.instanceCount = lv.held; lv.held = -1; } };
        this.grow(lv, 64); k.levels.push(lv); group.add(mesh);
      }
      // (the levels held to half a pixel cast as the edge-held one before them: a near member at any of them, and all of them cast)
      { let b = 0; k.levels.forEach((l, i) => { if (l.px === Infinity) b = i; l.base = b; }); }
      // the shadow body (as each gs.models.human has, shadowBody): every member whose level casts, in the shape after the kind's
      // coarsest own one with its edges held (a person's: about 1,000 triangles), in one material, on a layer only the passes that draw shadow
      // casters see; the levels shown then cast nothing. A member close up went into every shadow map and every part of one
      // whole, to fill a few texels.
      if (this.shadows) {
        const o1 = k.own[k.own.length - 1], last = k.levels[o1 + 1]?.px === Infinity ? k.levels[o1 + 1] : k.levels[o1], g0 = last.geo, geo = new InstancedBufferGeometry();
        if (g0.index) geo.setIndex(g0.index);
        for (const n in g0.attributes) if (!n.startsWith('gs') || n === 'gsSkinI' || n === 'gsSkinW' || n === 'gsPart') geo.setAttribute(n, g0.attributes[n]);
        geo.boundingSphere = new Sphere(); geo.instanceCount = 0;
        const m0 = Array.isArray(last.mesh.material) ? last.mesh.material[0] : last.mesh.material, mesh = new Mesh(geo, m0);
        mesh.name = 'gs-crowd:shadow body'; mesh.castShadow = true; mesh.receiveShadow = false; mesh.matrixAutoUpdate = false; mesh.visible = false; mesh.raycast = () => {};
        mesh.layers.set(BODY_LAYER); mesh.customDepthMaterial = depth; mesh.customDistanceMaterial = dist;
        Object.assign(mesh.userData, { gsMoved: 0, gsBall: true, noBatch: true, noLod: true, noOcclude: true, noContact: true, noAO: true, detail: false });
        const body = { mesh, geo, n: 0, cap: 0, buf: null, a: null, held: -1, tris: trisOf(geo), draws: 1, sum: 0 };
        mesh.onBeforeRender = (r, sc, cam, g, m) => { if (r.isWebGLRenderer && !m.userData.gsCrowd) { body.held = g.instanceCount; g.instanceCount = 0; } };
        mesh.onAfterRender = (r, sc, cam, g) => { if (body.held >= 0) { g.instanceCount = body.held; body.held = -1; } };
        this.grow(body, 64); k.body = body; group.add(mesh);
      }
      return k;
    });
  }
  // room for more members at a level (the numbers move to a bigger list)
  grow(lv, cap) {
    const a = new Float32Array(cap * STRIDE); if (lv.a) a.set(lv.a.subarray(0, lv.n * STRIDE));
    const buf = new InstancedInterleavedBuffer(a, STRIDE, 1); buf.setUsage(DynamicDrawUsage);
    ['gsAt', 'gsCrowd', 'gsTint', 'gsAtWas', 'gsCrowdWas', 'gsWear'].forEach((name, i) => lv.geo.setAttribute(name, new InterleavedBufferAttribute(buf, 4, i * 4)));
    delete lv.geo._maxInstanceCount;   // (WebGL keeps the first list's length as the most it will draw)
    lv.a = a; lv.buf = buf; lv.cap = cap;
  }
  /**
   * Adds a member: { x, y, z, turn (radians, as rotation.y: 0 faces +z), kind (which of `of`), move, size,
   * tint (a colour its own are multiplied by), wear (other colours for its clothes and hair, where its figure is a
   * gs.models.human: [top, legs, jacket, feet, hair], hex, the hair also 'darker' | 'lighter' | 'grey', null a part
   * as the figure has it; gs.models.human.streetWear(folk, seed) draws a set from the colours such clothes come in),
   * phase (0..1: where in its move it starts; by default each starts somewhere else, so a crowd is out of step),
   * data (yours) }. Returns it: change its x, y, z, turn, move, size, tint, wear and hide as you like, then call
   * update(). done turns true when a move that plays once has ended.
   */
  add(o = {}) {
    const kind = Math.max(0, Math.min(this.kinds.length - 1, o.kind | 0)), plan = this.kinds[kind].plan;
    const p = { x: o.x || 0, y: o.y || 0, z: o.z || 0, turn: o.turn || 0, kind, move: plan[o.move] ? o.move : Object.keys(plan)[0], size: o.size ?? 1, tint: new Color(o.tint ?? '#ffffff'), wear: o.wear ?? null, hide: false, done: false,
      phase: o.phase ?? (this.made * .618034) % 1, data: o.data, c: { m: null, from: 0, fade: 1, x: 0, y: 0, z: 0, lv: -1, was: new Float32Array(8), now: new Float32Array(8), seen: false, wear: undefined, wk: -1, wp: new Float32Array(5) } };
    this.made++; this.list.push(p); return p;
  }
  /** Takes a member out. */
  remove(p) { const i = this.list.indexOf(p); if (i >= 0) this.list.splice(i, 1); return this; }
  /** Takes them all out (call in reset()). */
  clear() { this.list.length = 0; this.made = 0; for (const k of this.kinds) for (const lv of k.levels.concat(k.body || [])) { lv.n = 0; lv.geo.instanceCount = 0; lv.mesh.visible = false; } return this; }
  /** The members within r metres of (x, z). */
  near(x, z, r, out = []) { out.length = 0; const r2 = r * r; for (const p of this.list) { const dx = p.x - x, dz = p.z - z; if (dx * dx + dz * dz <= r2) out.push(p); } return out; }
  /**
   * The first member a ray meets (a shot, a tap through the camera): origin and dir as { x, y, z } (dir of length 1),
   * far: how far it reaches. Each member counts as an upright rounded post as tall as it stands. Returns
   * { member, distance, height (0 at its feet .. 1 at the top of its head) } or null.
   */
  ray(origin, dir, far = Infinity) {
    let best = null;
    for (const p of this.list) {
      if (p.hide) continue;
      const k = this.kinds[p.kind], s = k.size * p.size, h = k.h * s, r = Math.max(.12, k.w * s * .5);
      // nearest approach of the ray to the member's upright middle line (from its feet to the top of its head)
      const wx = origin.x - p.x, wy = origin.y - p.y, wz = origin.z - p.z, b = dir.y, d = dir.x * wx + dir.y * wy + dir.z * wz, e = wy, den = 1 - b * b;
      let t = den > 1e-6 ? (b * e - d) / den : 0; if (t < 0) t = 0;
      let u = Math.max(0, Math.min(h, wy + dir.y * t)); t = Math.max(0, -(wx * dir.x + (wy - u) * dir.y + wz * dir.z)); u = Math.max(0, Math.min(h, wy + dir.y * t));
      const qx = wx + dir.x * t, qy = wy + dir.y * t - u, qz = wz + dir.z * t, gap2 = qx * qx + qy * qy + qz * qz;
      if (gap2 > r * r || t > far) continue;
      const dist = Math.max(0, t - Math.sqrt(r * r - gap2));
      if (!best || dist < best.distance) best = { member: p, distance: dist, height: h ? u / h : 0 };
    }
    return best;
  }
  /**
   * Each frame, after the members and the camera have moved: steps each one's move (a walk or run by how
   * far it went, the rest by the clock), picks who is in view and how finely, and sends their numbers.
   */
  update(dt = 0) {
    const cam = this.view.cam || this.view.camera, I = this.info, far2 = this.far * this.far;
    // "last frame" is the last frame drawn, not the last update: a game on a fixed tick updates twice between two frames, or not at all
    const roll = !this.hooked || this.age > 0; this.age = 0;
    // (WebGPU with the view's sun mask: a level none of whose members is near casts no shadow into the sun's map; its members throw a capsule's instead, hd3d.js sunMaskFrame)
    const caps = !!this.view.gsCapsules && this.shadows, near2 = CAP_NEAR * CAP_NEAR;
    for (const k of this.kinds) for (const lv of k.levels) { lv.n = lv.front = 0; lv.near = false; }
    this.capN = 0;
    // (a level held to half a pixel is held to the picture's own pixels: those of the final picture, an upscaled one's too)
    let fr = null, cx = 0, cy = 0, cz = 0, pxAt1 = 1; const real = (HD.info.oh || HD.info.rh || NOMINAL) / NOMINAL;
    this.cullCam = cam;
    if (cam) {
      cam.updateMatrixWorld(); PS.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse); fr = FR.setFromProjectionMatrix(PS, cam.coordinateSystem, cam.reversedDepth).planes;
      this.cullWorld.copy(cam.matrixWorld); this.cullProjection.copy(cam.projectionMatrix);
      // Expand the visible rectangle in clip space, leaving the reach test unchanged.
      this.jitter = cam.isPerspectiveCamera ? 1 / Math.min(HD.info.rw || NOMINAL, HD.info.rh || NOMINAL) : 0;
      for (let i = 0; i < 16; i += 4) { PS.elements[i] /= 1 + this.jitter; PS.elements[i + 1] /= 1 + this.jitter; }
      DRAW.setFromProjectionMatrix(PS, cam.coordinateSystem, cam.reversedDepth);
      const e = cam.matrixWorld.elements; cx = e[12]; cy = e[13]; cz = e[14];
      pxAt1 = NOMINAL / (2 * Math.tan((cam.fov || 50) * Math.PI / 360)) * (TIER[HD.tier] ?? 1);   // pixels a metre stands tall, a metre away
    }
    I.members = this.list.length; I.drawn = 0;
    for (const p of this.list) {
      const k = this.kinds[p.kind], c = p.c, plan = k.plan; let m = plan[p.move]; if (!m) { p.move = c.m || Object.keys(plan)[0]; m = plan[p.move]; }
      // its move: a new one starts (in step, if both follow the ground) and blends in; then on by the ground covered or by the clock
      if (c.m !== p.move) {
        const old = plan[c.m]; if (old) { c.from = rowOf(old, p.phase, true); c.fade = 0; if (!(old.rate && m.rate)) p.phase = 0; } else c.fade = 1;
        c.m = p.move; p.done = false; c.x = p.x; c.y = p.y; c.z = p.z;
      }
      const moved = Math.hypot(p.x - c.x, p.z - c.z); c.x = p.x; c.y = p.y; c.z = p.z;
      const step = m.rate ? moved * m.rate / (k.size * p.size || 1) : m.per * dt;
      if (m.loop) p.phase = (p.phase + step) % 1; else if (m.n > 1) { p.phase = Math.min(1, p.phase + step); p.done = p.phase >= 1; } else p.done = !!m.once;
      if (c.fade < 1) c.fade = Math.min(1, c.fade + dt / FADE);
      if (p.hide || !this.visible) { c.seen = false; continue; }
      // in view, near enough? (a ball round it, and `reach` more)
      const s = k.size * p.size, dx = p.x - cx, dy = p.y + k.cy * s - cy, dz = p.z - cz, d2 = dx * dx + dy * dy + dz * dz;
      if (d2 > far2) { c.seen = false; continue; }
      let front = true;
      if (fr) {
        const r = k.r * s, x = p.x, y = p.y + k.cy * s, z = p.z;
        let out = false;
        for (let i = 0; i < 4; i++) {
          const pl = fr[i], d = pl.normal.x * x + pl.normal.y * y + pl.normal.z * z + pl.constant;
          if (d < -(r + this.reach)) { out = true; break; }
          if (front && d < -(r + PAD)) {
            const q = DRAW.planes[i];
            if (q.normal.x * x + q.normal.y * y + q.normal.z * z + q.constant < -(r + PAD)) front = false;
          }
        }
        if (out) { c.seen = false; continue; }
      }
      // how finely: the coarsest level with triangles enough for how tall it stands on screen (one already in use is kept a little longer, so none flickers between two)
      const px = k.h * s * pxAt1 / Math.max(.1, Math.sqrt(d2)), L = k.levels, want = px * px * FINE; let lv = L.length - 1;
      if (this.lod != null) lv = k.own[Math.max(0, Math.min(k.own.length - 1, this.lod | 0))];
      else { const lo = this.minLod > 0 ? (k.own[Math.min(k.own.length - 1, this.minLod | 0)] ?? 0) : 0; const pr = c.px = px * real; while (lv > lo && (L[lv].tris < want || pr > L[lv].px)) lv--; if (lv > c.lv && c.lv >= lo) { let l2 = lv; while (l2 > c.lv && (L[l2].tris < want * KEEP || pr * HOLD > L[l2].px)) l2--; lv = l2; } }
      c.lv = lv;
      const T = k.levels[lv]; if (caps && d2 < near2) k.levels[T.base].near = true; if (T.n >= T.cap) this.grow(T, Math.max(T.cap * 2, 2 ** Math.ceil(Math.log2(this.list.length))));   // (room for them all at once: a list that grows leaves its old one on the chip)
      // its numbers: where and which way, the two rows and how far between them, how big; its colour; and the same as the last frame drew them
      // Pack the visible members first. Moving the first off-screen record to the new end
      // leaves room for one more, including its last pose, with no second buffer or sort.
      const a = T.a, tail = T.n++ * STRIDE, o = front ? T.front++ * STRIDE : tail;
      if (o !== tail) a.copyWithin(tail, o, o + STRIDE);
      let rowA, rowB, mix;
      if (c.fade < 1) { const t = c.fade; rowA = c.from; rowB = rowOf(m, p.phase, true); mix = t * t * (3 - 2 * t); }
      else { const f = m.loop ? p.phase * m.n : p.phase * (m.n - 1), i0 = Math.min(Math.floor(f), m.loop ? m.n - 1 : Math.max(0, m.n - 1)); rowA = m.base + i0; rowB = m.base + Math.min(i0 + 1, m.loop ? m.n : m.n - 1); mix = rowB === rowA ? 0 : f - i0; }
      a[o] = p.x; a[o + 1] = p.y; a[o + 2] = p.z; a[o + 3] = p.turn; a[o + 4] = rowA; a[o + 5] = rowB; a[o + 6] = mix; a[o + 7] = s;
      if (c.wear !== p.wear || c.wk !== p.kind) { packWear(p.wear, k.wearOwn, c.wp); c.wear = p.wear; c.wk = p.kind; }   // (its clothes' colours: worked out when they change)
      const wp = c.wp; a[o + 8] = p.tint.r; a[o + 9] = p.tint.g; a[o + 10] = p.tint.b; a[o + 11] = wp[4]; a[o + 20] = wp[0]; a[o + 21] = wp[1]; a[o + 22] = wp[2]; a[o + 23] = wp[3];
      const w = c.was, nw = c.now;
      if (!c.seen) { for (let i = 0; i < 8; i++) w[i] = a[o + i]; c.seen = true; } else if (roll) w.set(nw);
      for (let i = 0; i < 8; i++) { a[o + 12 + i] = w[i]; nw[i] = a[o + i]; }
      I.drawn++;
    }
    // each level: how many to draw, the ball round them, and a count that says they moved
    I.draws = 0; I.triangles = 0; I.levels.length = 0;
    for (const k of this.kinds) for (let li = 0; li < k.levels.length; li++) {
      const lv = k.levels[li], n = lv.n, a = lv.a; lv.geo.instanceCount = n; lv.mesh.visible = n > 0; I.levels[li] = (I.levels[li] || 0) + n;
      const cast = this.shadows && (!caps || k.levels[lv.base].near), own = cast && !(k.body && HD.shadowBody !== false);   // (with the shadow body it casts for them: below)
      lv.casts = cast;
      if (lv.mesh.castShadow !== own) { lv.mesh.castShadow = own; lv.mesh.userData.gsMoved++; }
      if (!n) continue;
      if (!cast && caps) for (let i = 0; i < n; i++) {
        const o = i * STRIDE, x = a[o], y = a[o + 1], z = a[o + 2], q = (this.caps ||= [])[this.capN] ||= new Float32Array(8);
        figureCapsule(k.h, k.d, x, y, z, a[o + 3], a[o + 7], q); q[7] = (x - cx) ** 2 + (y - cy) ** 2 + (z - cz) ** 2; this.capN++;
      }
      let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity, big = 0, sum = n;
      for (let i = 0; i < n; i++) {
        const o = i * STRIDE, x = a[o], y = a[o + 1], z = a[o + 2]; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; if (z < z0) z0 = z; if (z > z1) z1 = z; if (a[o + 7] > big) big = a[o + 7];
        sum += (x * 1.3 + y * 1.7 + z * 2.3 + a[o + 3] * 2.9 + a[o + 4] * 3.1 + a[o + 5] * 3.7 + a[o + 6] * 4.1 + a[o + 7] * 4.3) * (i % 7 + 1);
      }
      BALL.center.set((x0 + x1) / 2, (y0 + y1) / 2 + k.cy * big, (z0 + z1) / 2); BALL.radius = Math.hypot(x1 - x0, y1 - y0, z1 - z0) / 2 + k.r * big + PAD;
      lv.geo.boundingSphere.copy(BALL);
      const ur = lv.buf.updateRanges;
      if (ur.length === 1) { ur[0].start = 0; ur[0].count = n * STRIDE; }
      else { lv.buf.clearUpdateRanges(); lv.buf.addUpdateRange(0, n * STRIDE); }
      lv.buf.needsUpdate = true;
      if (sum !== lv.sum) { lv.sum = sum; lv.mesh.userData.gsMoved++; }   // (the shadow maps draw them again only when one of them moved or stepped on in its move)
      I.draws += lv.draws; I.triangles += lv.tris * n;
    }
    for (const k of this.kinds) if (k.body) this.fillBody(k, HD.shadowBody !== false);
    return this;
  }
  // the shadow body: the members of each level that casts, one after another in the coarsest shape (on: HD.shadowBody)
  fillBody(k, on) {
    const B = k.body; let n = 0;
    if (on) for (const lv of k.levels) if (lv.casts) n += lv.n;
    if (n > B.cap) this.grow(B, Math.max(B.cap * 2, 2 ** Math.ceil(Math.log2(Math.max(n, this.list.length)))));
    B.geo.instanceCount = n; B.mesh.visible = n > 0; B.n = n;
    if (!n) return;
    let at = 0, sum = n; const a = B.a, S = B.geo.boundingSphere;
    for (const lv of k.levels) if (lv.casts && lv.n) {
      const src = lv.a, cnt = lv.n * STRIDE;
      for (let i = 0; i < cnt; i++) a[at + i] = src[i];
      at += cnt; sum += lv.sum * 1.37;
      if (at === cnt) S.copy(lv.geo.boundingSphere); else S.union(lv.geo.boundingSphere);
    }
    const ur = B.buf.updateRanges;
    if (ur.length === 1) { ur[0].start = 0; ur[0].count = n * STRIDE; }
    else { B.buf.clearUpdateRanges(); B.buf.addUpdateRange(0, n * STRIDE); }
    B.buf.needsUpdate = true;
    if (sum !== B.sum) { B.sum = sum; B.mesh.userData.gsMoved++; }
  }
  // Kit use (hd3d.js sunMaskFrame): the capsules of the members whose level casts no shadow into the sun's map, each
  // [ax, ay, az, bx, by, bz, r, distance squared from the camera], added to list.
  capsules(list) { for (let i = 0; i < (this.capN || 0); i++) list.push(this.caps[i]); return list; }
  // Kit use: the view says it is about to draw a frame. One drawn with no update() since the last shows nobody moving:
  // the numbers "as the last frame drew them" become the ones it drew (or SGSR 2 and motion blur would carry everyone on).
  frame() {
    this.hooked = true; if (this.age++ !== 1) return;
    for (const k of this.kinds) for (const lv of k.levels) {
      const a = lv.a, n = lv.n; let changed = false;
      for (let i = 0; i < n; i++) { const o = i * STRIDE; for (let j = 0; j < 8; j++) if (a[o + 12 + j] !== a[o + j]) { a[o + 12 + j] = a[o + j]; changed = true; } }
      if (changed) { lv.buf.clearUpdateRanges(); lv.buf.addUpdateRange(0, n * STRIDE); lv.buf.needsUpdate = true; }
    }
  }
  // WebGL, kit use (hd3d.js drawPosed): the members into a picture the view has just drawn of everything else with one
  // material: their normals and depth ('normal'), or black ('black': not shiny, in the reflections' picture of what is)
  drawPosed(r, cam, rt, how) {
    if (!this.info.drawn || !this.visible) return;
    const m = how === 'black' ? this.black : this.normal, keep = this.keep ||= [], auto = r.autoClear; keep.length = 0;
    for (const k of this.kinds) for (const lv of k.levels) { keep.push(lv.mesh.material); lv.mesh.material = m; }
    r.autoClear = false; r.setRenderTarget(rt);
    try { r.render(this.group, cam); } finally { let i = 0; for (const k of this.kinds) for (const lv of k.levels) lv.mesh.material = keep[i++]; r.autoClear = auto; }
  }
  /** Takes the crowd out of the scene and frees what it made. */
  dispose() {
    for (const k of this.kinds) for (const lv of k.levels) { lv.mesh.removeFromParent(); lv.geo.dispose(); }
    for (const k of this.kinds) if (k.body) { k.body.mesh.removeFromParent(); k.body.geo.dispose(); }
    this.group.removeFromParent(); this.scene?.userData.gsPosed?.delete(this);
    for (const m of this.mats.values()) m.dispose(); for (const m of [this.depth, this.dist, this.normal, this.black]) m.dispose(); this.tex.dispose();
    this.kinds.length = 0; this.list.length = 0;
  }
}
// A member's wear as the shader reads it: each garment's colour (the figure's own where wear leaves it) as 1 + its sRGB as a 24-bit number,
// exact in a float; 0 for a garment the figure has none of
const _wt = [], _wc = new Color();
function packWear(wear, own, out) {
  out.fill(0); if (!own) return out;
  const T = wearTargets(wear, own, _wt);
  for (let i = 0; i < 5; i++) { const t = T[i] || own[i]; if (t) out[i] = 1 + _wc.setRGB(t[0], t[1], t[2]).getHex(); }
  return out;
}
// the row of a move's texture nearest a phase
function rowOf(m, phase, round) { const f = m.loop ? phase * m.n : phase * (m.n - 1), i = round ? Math.round(f) : Math.floor(f); return m.base + Math.max(0, Math.min(m.loop ? m.n : m.n - 1, i)); }

// per-frame work, timed while the frame lab is open (prof.js)
timed(Crowd.prototype, 'update', 'crowds');

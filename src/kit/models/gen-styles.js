// Game words that give a thing a look of its own (gs.models.generate, through change() in gen-change.js): broken (snapped
// in two, the top piece lying beside it), cursed (dark, a purple glow), poison (sickly green, a green glow), royal (gold and
// deep purple), pirate (weathered, brass; generate.js puts a skull and crossbones on it), alien (teal with a sheen and a
// glow), robot (steel, its smallest part lit), cartoon (bright flat colours, a dark outline), low poly (a few flat faces),
// voxel and pixel (built again from blocks), toy bricks ('made of lego': blocks with studs on top), magic (a violet glow
// and sparkles round it), enchanted (blue sparkles and a halo, its colours its own), legendary (polished, its metal gold, a golden glow and sparkles),
// paper (folded from cream paper: a few flat faces) and frozen (glazed with ice, frost on top, icicles under). Kit use only.
import { BackSide, Box3, BufferGeometry, Color, DoubleSide, Float32BufferAttribute, IcosahedronGeometry, Matrix4, Mesh, MeshBasicMaterial, MeshStandardMaterial, Plane, Vector3 } from 'three';
import { mergeGeometries, mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { MeshoptSimplifier } from 'three/examples/jsm/libs/meshopt_simplifier.module.js';
import { blockArrays, outlineGeos } from './gen-blocks.js';
import { need, loading } from '../slices.js';
import { canRun, run } from '../jobs.js';
import { digestOf, geosOf } from '../geo-wire.js';

let canSimplify = false; MeshoptSimplifier.ready.then(() => { canSimplify = true; }, () => {});

// each look and the words that ask for it; a later word wins ('a cartoon robot door' is a robot door drawn as a cartoon)
const STYLES = [
  ['cursed', 'cursed|evil|demonic|unholy|corrupted|doomed'], ['poison', 'poison|poisoned|poisonous|toxic|venomous'],
  ['royal', 'royal|regal|kingly|queenly|majestic|imperial'], ['pirate', 'pirate|pirates|buccaneer'], ['alien', 'alien|martian|extraterrestrial'],
  ['robot', 'robot|robotic|mechanical'], ['cartoon', 'cartoon|cartoony|cartoonish|toon'], ['lowpoly', 'low poly|lowpoly|polygonal'],
  ['voxel', 'voxel|voxels|voxelated|blocky'], ['pixel', 'pixel|pixels|pixelated|pixely'], ['bricks', 'lego|legos|toy bricks'],
  ['magic', 'magic|magical|mystic|mystical|arcane|sorcerous|wizardly'], ['enchanted', 'enchanted|bewitched|charmed|fairy|fae'],
  ['legendary', 'legendary|epic|mythic|mythical|fabled|heroic'], ['paper', 'paper|papercraft|origami'], ['frozen', 'frozen|icy|iced|frostbitten|ice covered'],
].map(([k, w]) => [k, new RegExp(`\\b(${w})\\b`, 'g')]);
/** Words that only give a thing a look (taken out of what the network reads). */
export const STYLE_WORD = new RegExp(`\\b(${STYLES.map(([, r]) => r.source.slice(3, -3)).join('|')}|snapped|shattered|smashed|busted)\\b`);
export const BROKEN = /\b(broken|snapped|shattered|smashed|busted)\b/;
/** The look a prompt's words ask for ('cursed', 'voxel'...), the last one said winning, or null. */
export function styleOf(t) {
  let best = null, at = -1;
  for (const [k, r] of STYLES) for (const m of String(t).matchAll(r)) if (m.index > at) { at = m.index; best = k; }
  return best;
}

const _c = new Color(), _h = { h: 0, s: 0, l: 0 };
const CURSE = new Color('#2c1038'), VENOM = new Color('#62c83a'), PURPLE = new Color('#4a1a78'), GOLD = new Color('#e8bc4a'), BRASS = new Color('#b08a3a'), TAR = new Color('#3a2a1c');
const TEAL = new Color('#30d0b0'), STEEL = new Color('#aeb6c0');
/** The halo each look puts round a thing: [colour, size, opacity]. */
export const STYLE_HALO = { cursed: ['#9a4aff', 1.15, .38], poison: ['#7aff4a', 1.1, .3], alien: ['#4affd8', 1.1, .3], royal: ['#ffd870', 1.08, .14],
  magic: ['#b07aff', 1.15, .34], enchanted: ['#7ad8ff', 1.15, .3], legendary: ['#ffd36a', 1.15, .3], frozen: ['#bfe8ff', 1.08, .16] };
/** The sparkles each look floats round a thing: their colour. */
export const STYLE_SPARKLE = { magic: '#d8b0ff', enchanted: '#8ae4ff', legendary: '#ffe29a' };
const ICE = new Color('#cfe8f4'), PAPER = new Color('#f4efe2');

// a material's own colours where a picture gives them (its map), as one colour: a style that drops the picture keeps its colour
function meanOf(map) {
  const img = map?.image; if (!img) return null;
  if (img.data && img.width) {   // (a DataTexture)
    const d = img.data, n = img.width * img.height, step = Math.max(1, Math.floor(n / 256)), k = d.length / n; let r = 0, g = 0, b = 0, c = 0;
    for (let i = 0; i < n; i += step) { r += d[i * k]; g += d[i * k + 1]; b += d[i * k + 2]; c++; }
    const s = d instanceof Float32Array ? 1 : 255; return c ? new Color(r / c / s, g / c / s, b / c / s) : null;
  }
  const px = pixelsOf(map); if (!px) return null;
  let r = 0, g = 0, b = 0, n = 0; for (let i = 0; i < px.length; i += 4) if (px[i + 3] > 127) { r += px[i]; g += px[i + 1]; b += px[i + 2]; n++; }   // (what shows: a leaf, not the clear round it)
  return n ? new Color().setRGB(r / n / 255, g / n / 255, b / n / 255, 'srgb') : null;
}
// a recipe material's own colour, when its picture cannot be read here (not painted yet: WebGPU paints some on the chip)
const lookOf = n => { const c = n.userData?.recipe?.look?.colour; return c ? new Color(c) : null; };
// a picture's pixels at 16 x 16 (null without a page, or when the picture cannot be read)
const PIX = new WeakMap();
function pixelsOf(map) {
  const img = map?.image; if (!img || typeof document === 'undefined' || !(img.width > 0)) return null;
  if (PIX.has(img)) return PIX.get(img);
  let px = null;
  try { const cv = document.createElement('canvas'); cv.width = cv.height = 16; const x = cv.getContext('2d', { willReadFrequently: true }); x.drawImage(img, 0, 0, 16, 16); px = x.getImageData(0, 0, 16, 16).data; } catch { px = null; }
  PIX.set(img, px); return px;
}
/**
 * A material's colour changed as fn changes a colour, where most of its colour is in its picture: its colour is set so
 * that the picture's mean comes out as fn makes it (a white colour over a wood picture is greyed by greying the wood).
 */
export function retint(n, fn) {
  if (!n.color) return n;
  const mean = n.map ? meanOf(n.map) || lookOf(n) : null, base = n.color.clone(); if (mean) base.multiply(mean);
  const to = fn(base.clone()), k = c => (base[c] > .004 ? to[c] / base[c] : 1);
  if (!mean) n.color.copy(to); else n.color.setRGB(n.color.r * k('r'), n.color.g * k('g'), n.color.b * k('b'));
  return n;
}
// pictures, bumps and rough patches off, the colour kept (a flat look: cartoon, low poly)
function plain(n) {
  if (n.map) { const m = meanOf(n.map) || lookOf(n); if (m && n.color) n.color.multiply(m); }
  for (const k of ['map', 'normalMap', 'bumpMap', 'roughnessMap', 'metalnessMap', 'aoMap', 'displacementMap']) if (n[k]) n[k] = null;
  if (n.userData?.gsGpu) delete n.userData.gsGpu;   // (WebGPU: no close-up recipe putting them back)
  n.needsUpdate = true;
}
const glowIn = (n, col, k) => { if (n.emissive && !(n.emissiveIntensity > .5 && n.emissive.getHex() !== 0)) { n.emissive.set(col); n.emissiveIntensity = k; } };
const metal = n => n.metalness > .5;
const glass = n => n.transparent && n.opacity < .95;

/** A look's colours on one (copied) material. small: it is the thing's smallest part (a robot's lit eye). */
export function restyle(n, style, small = false) {
  if (!n.color) return n;
  const lit = n.emissive && n.emissiveIntensity > .5 && n.emissive.getHex() !== 0;   // (a flame, a lamp: it keeps its light)
  if (lit) { const to = { cursed: '#9a3aff', poison: '#5aff2a', alien: '#2affd0' }[style]; if (to) { n.emissive.lerp(_c.set(to), .7); n.color.lerp(_c, .5); } return n; }
  if (style === 'cursed') { n.color.lerp(CURSE, .55).multiplyScalar(.8); glowIn(n, '#6a1ab8', .22); }
  else if (style === 'poison') { n.color.lerp(VENOM, .55); glowIn(n, '#2ad81a', .18); }
  else if (style === 'royal') {
    if (metal(n)) { plain(n); n.color.copy(GOLD); n.roughness = .22; }
    else if (!glass(n)) { plain(n); n.color.lerp(PURPLE, .72); n.roughness = Math.max(.35, Math.min(n.roughness ?? .5, .6)); }
  } else if (style === 'pirate') {
    if (metal(n)) { plain(n); n.color.copy(BRASS); n.roughness = .45; }
    else if (!glass(n)) n.color.lerp(TAR, .38);
  } else if (style === 'alien') { n.color.lerp(TEAL, .6); n.metalness = Math.max(n.metalness ?? 0, .55); n.roughness = Math.min(n.roughness ?? .4, .28); glowIn(n, '#12d8b0', .2); }
  else if (style === 'robot') {
    plain(n); n.color.getHSL(_h); n.color.copy(STEEL).multiplyScalar(.8 + _h.l * .35).lerp(_c.setHSL(_h.h, _h.s, .55), .15);
    n.metalness = .8; n.roughness = .32;
    if (small) { n.color.set('#1a2a30'); if (n.emissive) { n.emissive.set('#3ae0ff'); n.emissiveIntensity = 1.4; } }
  } else if (style === 'cartoon') {
    plain(n); n.color.getHSL(_h); n.color.setHSL(_h.h, Math.min(1, _h.s * 1.35 + .12), Math.min(.68, Math.max(.45, _h.l * 1.15)));
    n.roughness = .75; n.metalness = 0; if ('clearcoat' in n) n.clearcoat = 0;
  } else if (style === 'lowpoly') { plain(n); n.flatShading = true; n.needsUpdate = true; }
  else if (style === 'magic') { n.color.lerp(_c.set('#6a3ab8'), .12); glowIn(n, '#7a3aff', .2); }
  else if (style === 'legendary') {   // (polished: its metal gold, the rest richer; change() puts a clear coat over it)
    if (metal(n)) { plain(n); n.color.copy(GOLD); n.roughness = .18; }
    else if (!glass(n)) { n.color.getHSL(_h); n.color.setHSL(_h.h, Math.min(1, _h.s * 1.25), _h.l); }
    glowIn(n, '#ffb030', .1);
  } else if (style === 'paper') {   // (folded from paper: a hint of its colour left, no shine, flat faces: lowPoly() makes the folds)
    plain(n); n.color.lerp(PAPER, .72); n.roughness = .95; n.metalness = 0; if ('clearcoat' in n) n.clearcoat = 0; n.transparent = false; n.opacity = 1;
    n.flatShading = true; n.needsUpdate = true;
  } else if (style === 'frozen') {   // (under a glaze of ice: paler and bluer; change() gives it the shine, the frost and the icicles)
    plain(n); n.color.getHSL(_h); n.color.setHSL(_h.h, _h.s * .7, Math.min(.8, _h.l * 1.1 + .08)).lerp(ICE, .3); n.metalness = Math.min(n.metalness ?? 0, .2);
  }
  return n;
}

// the meshes a look changes, with each one's place in the thing (obj's own space)
function meshesOf(obj, instanced = false) {
  obj.updateMatrixWorld(true);
  const inv = new Matrix4().copy(obj.matrixWorld).invert(), out = [];
  obj.traverse(m => {
    if (!m.isMesh || !m.visible || !m.geometry?.attributes?.position || m.userData.flames || m.userData.spikes || m.userData.outline) return;
    if (m.isInstancedMesh && !instanced) return;
    out.push({ m, rel: new Matrix4().multiplyMatrices(inv, m.matrixWorld) });
  });
  return out;
}
// a geometry with nothing in it (a part emptied rather than taken out): still has its positions, none
const none = () => { const g = new BufferGeometry(); g.setAttribute('position', new Float32BufferAttribute([], 3)); return g; };
const matOf = (m, gi) => (Array.isArray(m.material) ? m.material[gi] ?? m.material[0] : m.material);

/** Broken: snapped across its length a little past the middle, the far piece lying on the ground beside it. */
export function snap(obj) {
  const list = meshesOf(obj); if (!list.length) return obj;
  const bb = new Box3(); for (const { m, rel } of list) { m.geometry.computeBoundingBox(); bb.union(m.geometry.boundingBox.clone().applyMatrix4(rel)); }
  const size = bb.getSize(new Vector3()), up = size.y >= Math.max(size.x, size.z) * .8, ax = up ? 1 : size.x >= size.z ? 0 : 2;
  const n = new Vector3(); n.setComponent(ax, 1); const side = ax === 1 ? 0 : 1; n.setComponent(side, .35); n.normalize();
  const at = bb.min.clone().lerp(bb.max, .5); at.setComponent(ax, bb.min.getComponent(ax) + size.getComponent(ax) * .58);
  const plane = new Plane().setFromNormalAndCoplanarPoint(n, at);
  // the far piece: a tall thing's top falls over; a long thing's end tilts down and away
  const R = up ? new Matrix4().makeRotationZ(-Math.PI / 2 + .12) : new Matrix4().makeRotationAxis(new Vector3(ax === 0 ? 0 : 1, 0, ax === 0 ? 1 : 0), ax === 0 ? -.16 : .16);
  const parts = [];
  for (const { m, rel } of list) {
    const local = plane.clone().applyMatrix4(new Matrix4().copy(rel).invert()), [A, B] = cut(m.geometry, local);
    if (!B) continue;
    parts.push({ m, rel, A, B });
  }
  if (!parts.length) return obj;
  const pb = new Box3(), p = new Vector3(), T = new Matrix4();
  for (const { rel, B } of parts) { const pos = B.attributes.position, M = new Matrix4().multiplyMatrices(R, rel); for (let i = 0; i < pos.count; i++) pb.expandByPoint(p.fromBufferAttribute(pos, i).applyMatrix4(M)); }
  const off = new Vector3(0, bb.min.y - pb.min.y, 0), gap = Math.max(size.x, size.y, size.z) * .04;
  if (up) off.x = bb.max.x + gap - pb.min.x; else off.setComponent(ax, at.getComponent(ax) + gap * 2 - pb.min.getComponent(ax));
  T.makeTranslation(off.x, off.y, off.z).multiply(R);
  for (const { m, rel, A, B } of parts) {
    m.geometry = A || none();   // (emptied, not taken out: a part fixed under it stays)
    const two = mat => { if (!mat?.isMaterial) return mat; const c = mat.clone(); c.side = DoubleSide; return c; };
    m.material = Array.isArray(m.material) ? m.material.map(two) : two(m.material);
    const piece = new Mesh(B, m.material); piece.castShadow = m.castShadow; piece.receiveShadow = m.receiveShadow; piece.userData.brokenPiece = true;
    new Matrix4().multiplyMatrices(T, rel).decompose(piece.position, piece.quaternion, piece.scale);
    obj.add(piece);
  }
  obj.userData.broken = true;
  return obj;
}
// a geometry's triangles on each side of a plane (by their middles): [near side, far side or null], its material groups kept
function cut(geo, plane) {
  const g = geo.index ? geo.toNonIndexed() : geo, pos = g.attributes.position, tris = pos.count / 3;
  const groups = g.groups.length ? g.groups : [{ start: 0, count: pos.count, materialIndex: 0 }];
  const a = [], b = [], ga = [], gb = [], c = new Vector3(), v = new Vector3();
  for (const gr of groups) {
    const a0 = a.length, b0 = b.length;
    for (let t = gr.start / 3; t < Math.min(tris, (gr.start + gr.count) / 3); t++) {
      c.set(0, 0, 0); for (let k = 0; k < 3; k++) c.add(v.fromBufferAttribute(pos, t * 3 + k));
      (plane.distanceToPoint(c.multiplyScalar(1 / 3)) > 0 ? b : a).push(t);
    }
    if (a.length > a0) ga.push({ start: a0 * 3, count: (a.length - a0) * 3, materialIndex: gr.materialIndex });
    if (b.length > b0) gb.push({ start: b0 * 3, count: (b.length - b0) * 3, materialIndex: gr.materialIndex });
  }
  if (!b.length) return [geo, null];
  if (!a.length) return [null, geo];   // (all of it past the break: the whole part goes with the piece)
  const make = (list, grs) => {
    const out = new BufferGeometry();
    for (const [name, at] of Object.entries(g.attributes)) {
      const s = at.itemSize, arr = new Float32Array(list.length * 3 * s);
      for (let i = 0; i < list.length; i++) for (let k = 0; k < 3; k++) for (let j = 0; j < s; j++) arr[(i * 3 + k) * s + j] = at.getComponent(list[i] * 3 + k, j);
      out.setAttribute(name, new Float32BufferAttribute(arr, s));
    }
    if (geo.groups.length) for (const gr of grs) out.addGroup(gr.start, gr.count, gr.materialIndex);
    return out;
  };
  return [make(a, ga), make(b, gb)];
}

// cut-out cards (a tree's leaves: a picture with clear round each leaf): low poly has no leaves but a few faceted clumps
const cutOut = x => !!(x && x.map && x.alphaTest > 0);
function clumps(m) {   // (in the mesh's own space, an instanced one's copies all in it)
  const P = m.geometry.attributes.position, pts = [], v = new Vector3(), M = new Matrix4();
  const n = m.isInstancedMesh ? m.count : 1, step = Math.max(1, Math.floor(P.count * n / 4000));
  for (let k = 0, j = 0; k < n; k++) {
    if (m.isInstancedMesh) m.getMatrixAt(k, M); else M.identity();
    for (let i = 0; i < P.count; i++, j++) if (j % step === 0) pts.push(v.fromBufferAttribute(P, i).applyMatrix4(M).clone());
  }
  if (pts.length < 8) return null;
  const k = Math.max(3, Math.min(9, Math.round(Math.sqrt(pts.length / 30)))), at = [], of = new Int32Array(pts.length);
  for (let i = 0; i < k; i++) at.push(pts[Math.floor((i + .5) / k * pts.length)].clone());   // (spread through the points)
  for (let it = 0; it < 8; it++) {   // (k-means: each point to its nearest middle, each middle to its points' mean)
    pts.forEach((p, i) => { let b = 0, bd = Infinity; at.forEach((c, j) => { const d = p.distanceToSquared(c); if (d < bd) { bd = d; b = j; } }); of[i] = b; });
    const sum = at.map(() => [new Vector3(), 0]); pts.forEach((p, i) => { sum[of[i]][0].add(p); sum[of[i]][1]++; });
    sum.forEach(([s, c], j) => { if (c) at[j].copy(s.divideScalar(c)); });
  }
  const parts = [];
  at.forEach((c, j) => {
    const sp = new Vector3(); let c0 = 0; pts.forEach((p, i) => { if (of[i] === j) { sp.x += (p.x - c.x) ** 2; sp.y += (p.y - c.y) ** 2; sp.z += (p.z - c.z) ** 2; c0++; } });
    if (c0 < 3) return;
    sp.divideScalar(c0); const g = new IcosahedronGeometry(1, 0);   // (twenty faces: its size the points' spread on each side)
    g.applyMatrix4(new Matrix4().makeScale(Math.sqrt(sp.x) * 2.1 + 1e-3, Math.sqrt(sp.y) * 2.1 + 1e-3, Math.sqrt(sp.z) * 2.1 + 1e-3).setPosition(c));
    parts.push(g);   // (a polyhedron is already one corner a face)
  });
  if (!parts.length) return null;
  const g = mergeGeometries(parts.map(x => { x.deleteAttribute('uv'); x.deleteAttribute('normal'); return x; })); g.computeVertexNormals(); return g;
}

/** Low poly: each part simplified to a few flat faces (its materials made flat by restyle), leaves made a few clumps. */
export function lowPoly(obj) {
  if (!canSimplify) return obj;
  for (const { m } of meshesOf(obj, true)) {   // the leaves first: a few faceted clumps in the leaves' mean colour
    const mat = Array.isArray(m.material) ? null : m.material; if (!cutOut(mat)) continue;
    const g = clumps(m); if (!g) continue;
    const col = mat.color.clone(), mean = meanOf(mat.map) || lookOf(mat); if (mean) col.multiply(mean);
    const leaf = new MeshStandardMaterial({ color: col, roughness: .85, flatShading: true });
    const put = new Mesh(g, leaf); put.name = m.name; put.castShadow = m.castShadow; put.receiveShadow = m.receiveShadow;
    put.position.copy(m.position); put.quaternion.copy(m.quaternion); put.scale.copy(m.scale);
    if (m.parent) m.parent.add(put), m.parent.remove(m);   // (its geometry left alone: a tree kept for the next may share it)
  }
  for (const { m } of meshesOf(obj)) {
    if ([].concat(m.material).some(cutOut)) continue;
    const src = new BufferGeometry(); src.setAttribute('position', m.geometry.attributes.position.clone());
    if (m.geometry.index) src.setIndex(m.geometry.index.clone());
    for (const gr of m.geometry.groups) src.addGroup(gr.start, gr.count, gr.materialIndex);
    const g = mergeVertices(src, 1e-4), I = g.index.array, P = g.attributes.position.array, groups = g.groups.length ? g.groups : [{ start: 0, count: I.length, materialIndex: 0 }];
    if (I.length < 120) continue;
    const out = [], grs = [];
    for (const gr of groups) {
      const sub = new Uint32Array(I.subarray(gr.start, gr.start + gr.count)); if (sub.length < 3) continue;
      const [I2] = MeshoptSimplifier.simplify(sub, P instanceof Float32Array ? P : new Float32Array(P), 3, Math.max(24, Math.round(sub.length * .06 / 3) * 3), .03, []);
      grs.push({ start: out.length, count: I2.length, materialIndex: gr.materialIndex }); for (const i of I2) out.push(i);
    }
    const ng = new BufferGeometry(); ng.setAttribute('position', g.attributes.position); ng.setIndex(out);
    if (m.geometry.groups.length) for (const gr of grs) ng.addGroup(gr.start, gr.count, gr.materialIndex);
    const flat = ng.toNonIndexed(); flat.computeVertexNormals();
    const vc = m.geometry.attributes.color;   // (its corners' colours go with its corners: a tyre's dark rubber kept as its colour)
    if (vc && (Array.isArray(m.material) ? m.material : [m.material]).some(x => x?.vertexColors)) {
      const mean = new Color(0, 0, 0); for (let i = 0; i < vc.count; i++) mean.r += vc.getX(i) / vc.count, mean.g += vc.getY(i) / vc.count, mean.b += vc.getZ(i) / vc.count;
      const off = x => { if (!x?.vertexColors) return x; const c = x.clone(); c.vertexColors = false; c.color.multiply(mean); return c; };
      m.material = Array.isArray(m.material) ? m.material.map(off) : off(m.material);
    }
    m.geometry = flat;
  }
  return obj;
}

/** Cartoon: a dark outline round each part (its back faces, pushed out a little and drawn flat). */
export function outline(obj) {
  const list = meshesOf(obj), bb = new Box3(); if (!list.length) return obj;
  for (const { m, rel } of list) { m.geometry.computeBoundingBox(); bb.union(m.geometry.boundingBox.clone().applyMatrix4(rel)); }
  const w = bb.getSize(new Vector3()).length() * .012, mat = new MeshBasicMaterial({ color: '#16121c', side: BackSide, transparent: true, depthWrite: false });   // (drawn with the see-through things, after the ground and out of the depth: a view's shading-in-corners read an opaque shell as a wall round the thing and darkened it)
  // (each part's hull worked out in a background worker while a thing is being made: gen-blocks.js)
  const parts = list.map(({ m, rel }) => { const s = new Vector3().setFromMatrixScale(rel), a = m.geometry.attributes.position, I = m.geometry.index; return { P: a.array, norm: a.normalized, I: I ? I.array : null, k: w / Math.max(1e-6, (s.x + s.y + s.z) / 3), plain: !a.isInterleavedBufferAttribute && a.array.length === a.count * 3 && (!I || I.array.length === I.count) }; });
  const sendable = parts.every(q => q.plain), key = sendable && loading() && 'outline|' + parts.map(q => digestOf(q.P) + (q.I ? digestOf(q.I) : '-') + q.norm + q.k).join('|');
  const sent = key ? need('Models', key, () => canRun() && run('outline', parts.map(({ plain, ...q }) => q), []).then(geosOf)) : undefined;
  const hulls = sent || (sendable ? outlineGeos(parts) : list.map(({ m }, i) => {   // (a part whose points are kept another way: as it always was)
    const src = new BufferGeometry(); src.setAttribute('position', m.geometry.attributes.position.clone()); if (m.geometry.index) src.setIndex(m.geometry.index.clone());
    return outlineGeos([{ P: src.attributes.position.array, norm: src.attributes.position.normalized, I: src.index ? src.index.array : null, k: parts[i].k }])[0];
  }));
  list.forEach(({ m }, i) => { const hull = new Mesh(hulls[i], mat); hull.userData.outline = true; hull.castShadow = false; m.add(hull); });
  return obj;
}

/**
 * Built again from blocks: voxel (18 across its longest side), pixel (14, its colours in fewer steps) or bricks (14, toy
 * bricks a little taller than wide with a stud on each top, in toy colours). Only the faces that show are made.
 */
const BLOCKS = new Map();
export function blocks(obj, kind) {
  const list = meshesOf(obj, true); if (!list.length) return obj;
  // every triangle in the thing's space, with its colour
  const P = [], C = [], G = [], v = new Vector3(), M = new Matrix4(), col = new Color();
  let budget = 300000;
  for (const { m, rel } of list) {
    const g = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry, pos = g.attributes.position, uv = g.attributes.uv, vc = g.attributes.color, tris = pos.count / 3;
    const groups = g.groups.length ? g.groups : [{ start: 0, count: pos.count, materialIndex: 0 }], copies = m.isInstancedMesh ? m.count : 1;
    for (let ci = 0; ci < copies && budget > 0; ci++) {
      if (m.isInstancedMesh) { m.getMatrixAt(ci, M); M.premultiply(rel); } else M.copy(rel);
      for (const gr of groups) {
        const mat = matOf(m, gr.materialIndex); if (!mat || mat.visible === false || (mat.transparent && mat.opacity < .2)) continue;
        const see = (mat.transparent && mat.opacity < .9) || mat.transmission > .2 ? 1 : 0, base = new Color().copy(mat.color || col.set('#ffffff')), px = pixelsOf(mat.map), mean = !px && mat.map ? meanOf(mat.map) || lookOf(mat) : null; if (mean) base.multiply(mean);
        for (let t = gr.start / 3; t < Math.min(tris, (gr.start + gr.count) / 3) && budget-- > 0; t++) {
          for (let k = 0; k < 3; k++) { v.fromBufferAttribute(pos, t * 3 + k).applyMatrix4(M); P.push(v.x, v.y, v.z); }
          col.copy(base);
          if (px && uv) { let u = 0, w = 0; for (let k = 0; k < 3; k++) { u += uv.getX(t * 3 + k) / 3; w += uv.getY(t * 3 + k) / 3; } const x = ((Math.floor((u % 1 + 1) % 1 * 16)) + (15 - Math.floor((w % 1 + 1) % 1 * 16)) * 16) * 4; col.multiply(_c.setRGB(px[x] / 255, px[x + 1] / 255, px[x + 2] / 255, 'srgb')); }
          if (vc && mat.vertexColors) { let r = 0, gg = 0, b = 0; for (let k = 0; k < 3; k++) { r += vc.getX(t * 3 + k) / 3; gg += vc.getY(t * 3 + k) / 3; b += vc.getZ(t * 3 + k) / 3; } col.multiply(_c.setRGB(r, gg, b)); }
          if (mat.emissive && mat.emissiveIntensity > .5) col.lerp(mat.emissive, .5);
          C.push(col.r, col.g, col.b); G.push(see);
        }
      }
    }
  }
  if (!C.length) return obj;
  // (the blocks are worked out in a background worker while a thing is made: gen-blocks.js)
  const data = { P: new Float32Array(P), C: new Float64Array(C), G: new Uint8Array(G), kind }, key = loading() && 'blocks|' + kind + '|' + digestOf(data.P) + digestOf(data.C) + digestOf(data.G);
  // (while a thing is being made, built in a worker, and the last few kept: the same thing asked for again is not sent again;
  // the arrays are copied into the geometry, so one kept answer serves every time)
  const sent = key && (BLOCKS.get(key) || need('Models', key, () => canRun() && run('blocks', data, [])));
  if (sent) { BLOCKS.delete(key); BLOCKS.set(key, sent); if (BLOCKS.size > 8) BLOCKS.delete(BLOCKS.keys().next().value); }
  const { VP, VN, VC, GP, GN, GC } = sent || blockArrays(data);
  const geoOf = (A, B, D) => { const g = new BufferGeometry(); g.setAttribute('position', new Float32BufferAttribute(A, 3)); g.setAttribute('normal', new Float32BufferAttribute(B, 3)); g.setAttribute('color', new Float32BufferAttribute(D, 3)); return g; };
  // the old parts go; the blocks take their place, in the thing's own space (clear ones, a window's, see-through)
  for (const { m } of list) { if (m === obj) m.geometry = none(); else m.parent?.remove(m); }
  if (VP.length) { const mesh = new Mesh(geoOf(VP, VN, VC), new MeshStandardMaterial({ color: '#ffffff', vertexColors: true, roughness: kind === 'bricks' ? .32 : .82, metalness: 0 })); mesh.castShadow = mesh.receiveShadow = true; mesh.userData.blocks = kind; obj.add(mesh); }
  if (GP.length) { const mesh = new Mesh(geoOf(GP, GN, GC), new MeshStandardMaterial({ color: '#ffffff', vertexColors: true, roughness: .1, metalness: 0, transparent: true, opacity: .45, depthWrite: false })); mesh.userData.blocks = kind; obj.add(mesh); }
  obj.userData.blocks = kind;
  return obj;
}

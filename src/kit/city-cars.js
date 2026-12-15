// gs.city's traffic drawn as real cars (gs.models.vehicle): a few draws for the whole fleet.
//
// Each style of car the city uses is made once and taken apart into a kit: its paint (coloured car by car),
// everything else that doesn't glow (glass, chrome, rubber, the dark trim, the plate: one material, each
// surface's roughness and metal read from a small table by its UVs, so they all share one draw), its head
// lamps and tail lamps, and its wheel. Close to the player (the nearest few within `reach` metres) a car is
// drawn whole: its own meshes, wheels that roll and steer, a body that dips as it brakes and leans out in a
// turn, tail lamps that brighten when it brakes. Further off every car of a style is a copy in two
// instanced meshes of a simpler shape (its paint, and the rest with its wheels), and its lamps are city.js's
// own glowing boxes, so a far street at night is still lit by them.
//
// Up close a car can be seen into: its seats, dashboard and door cards (gs.models' cabin, kept out of the far
// shapes) behind see-through glass (one material a style, with the vehicle's glass look: grime the wipers
// left, rain beading on it), and its paint wears the vehicle's paint look (flakes in some colours, a little
// road grime from a seed, beading in the rain). A parked car is the same within its props' first distance:
// its glass is a copy in one instanced mesh a style, filled each frame with the parked cars that near.
//
// A close-up car is a new object each time one comes close (never one reused from another car): the
// motion the WebGPU view works out for SGSR 2 and motion blur comes from where a thing was drawn last
// frame, so a reused one would streak from the last car's place.
// Kit use only: city.js's Traffic draws through it (City option fleet).
import { BoxGeometry, BufferAttribute, BufferGeometry, Color, DataTexture, DynamicDrawUsage, Euler, Group, InstancedBufferAttribute, InstancedMesh, Matrix4, Mesh, MeshStandardMaterial,
  NearestFilter, NoColorSpace, Object3D, Quaternion, RGBAFormat, Vector3 } from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { MeshoptSimplifier } from 'three/examples/jsm/libs/meshopt_simplifier.module.js';
import { vehicle, planVehicles } from './models/vehicles.js';
import { WHEEL_SURFACES } from './models/vehicle-parts.js';
import { ownLook, lookOf } from './models/vehicle-looks.js';
import { simplifyReady } from './props.js';
import { sendUsed } from './gpu.js';
import { pause, built } from './slices.js';
import { anyStreetCopy } from './city-instances.js';

/** The styles of car each kind of city drives (the first is the commonest). */
export const CITY_CARS = {
  downtown: ['saloon', 'hatch', 'estate', 'van', 'sports'],
  oldtown: ['hatch', 'saloon', 'estate', 'van'],
  harbour: ['van', 'hatch', 'pickup', 'estate', 'saloon'],
  suburb: ['estate', 'hatch', 'saloon', 'pickup', 'sports'],
};

const trafficOptions = style => ({ style, seed: 3, colour: '#ffffff', finish: 'gloss' });
// Wanted's models have their own paint and seeds, distinct from the traffic
// fleet. Share these exact recipes between the workers and scene builders.
export const PATROL = {
  car: ['car', { style: 'police', colour: '#e6e8ea' }],
  helicopter: ['helicopter', { style: 'police', lit: true }],
  boats: [['boat', { style: 'police', lit: true }], ['boat', { style: 'police', lit: true, seed: 1 }]],
};
export function preparePatrol({ air = true, water = true } = {}) {
  const recipes = [PATROL.car];
  if (air) recipes.push(PATROL.helicopter);
  if (water) recipes.push(...PATROL.boats);
  vehicle.prepare(recipes);
}

// carKit assembles whole cars inside a single slice, so it cannot pause
// to ask for each plan. Start all of them before painting the streets.
export function prepareTraffic(styles) {
  const fleet = new Set(styles.flatMap(style => CITY_CARS[style] || CITY_CARS.downtown));
  fleet.add('police');
  const pending = [];
  planVehicles(Array.from(fleet, style => ['car', trafficOptions(style)]), pending);
  return pending.length ? Promise.all(pending) : null;
}

// roughness (g) and metalness (b) of each surface that shares the 'rest' material, a texel each
const PAL_N = 32, palData = new Uint8Array(PAL_N * 4).fill(255), PAL = [];
let palTex = null;
function palette() {
  if (!palTex) { palTex = new DataTexture(palData, PAL_N, 1, RGBAFormat); palTex.magFilter = palTex.minFilter = NearestFilter; palTex.generateMipmaps = false; palTex.colorSpace = NoColorSpace; palTex.needsUpdate = true; }
  return palTex;
}
function palIndex(rough, metal) {
  const r = Math.round(rough * 20) / 20, m = Math.round(metal * 20) / 20;
  let i = PAL.findIndex(p => p[0] === r && p[1] === m);
  if (i < 0) {
    if (PAL.length >= PAL_N) { let best = 0, bd = 9; PAL.forEach((p, k) => { const d = Math.abs(p[0] - r) + Math.abs(p[1] - m) * 2; if (d < bd) { bd = d; best = k; } }); return best; }
    i = PAL.length; PAL.push([r, m]); palData[i * 4] = 255; palData[i * 4 + 1] = Math.round(r * 255); palData[i * 4 + 2] = Math.round(m * 255); palData[i * 4 + 3] = 255;
    if (palTex) palTex.needsUpdate = true;
  }
  return i;
}
// one of a car's surfaces as plain float arrays (whatever slim.js made of them), moved by its place in the car,
// its colour in its corners (times what wear() put there) and, for the shared material, its row in the table
function plain(mesh, root, { colour = null, pal = -1, keepColour = true } = {}) {
  const g0 = mesh.geometry, n = g0.attributes.position.count, M = new Matrix4();   // (root null: as the mesh's own)
  if (root) M.copy(mesh.matrixWorld).premultiply(new Matrix4().copy(root.matrixWorld).invert());
  const g = new BufferGeometry(), P = new Float32Array(n * 3), N = new Float32Array(n * 3), v = new Vector3();
  const nm = new Matrix4().copy(M).invert().transpose(), pa = g0.attributes.position, na = g0.attributes.normal, ca = g0.attributes.color;
  for (let i = 0; i < n; i++) {
    v.set(pa.getX(i), pa.getY(i), pa.getZ(i)).applyMatrix4(M); P[i * 3] = v.x; P[i * 3 + 1] = v.y; P[i * 3 + 2] = v.z;
    if (na) { v.set(na.getX(i), na.getY(i), na.getZ(i)).transformDirection(nm); N[i * 3] = v.x; N[i * 3 + 1] = v.y; N[i * 3 + 2] = v.z; }
  }
  g.setAttribute('position', new BufferAttribute(P, 3)); g.setAttribute('normal', new BufferAttribute(N, 3));
  if (!na) g.computeVertexNormals();
  if (keepColour) {
    const C = new Float32Array(n * 3), k = colour || new Color(1, 1, 1);
    for (let i = 0; i < n; i++) { C[i * 3] = k.r * (ca ? ca.getX(i) : 1); C[i * 3 + 1] = k.g * (ca ? ca.getY(i) : 1); C[i * 3 + 2] = k.b * (ca ? ca.getZ(i) : 1); }
    g.setAttribute('color', new BufferAttribute(C, 3));
  }
  // (pal: a row for all of it, or for each corner: i => its row)
  if (typeof pal === 'function' || pal >= 0) { const U = new Float32Array(n * 2), u = (pal + .5) / PAL_N; for (let i = 0; i < n; i++) { U[i * 2] = typeof pal === 'function' ? (pal(i) + .5) / PAL_N : u; U[i * 2 + 1] = .5; } g.setAttribute('uv', new BufferAttribute(U, 2)); }
  if (g0.index) g.setIndex(g0.index.clone());
  else {
    const idx = n > 65535 ? new Uint32Array(n) : new Uint16Array(n);
    for (let i = 0; i < n; i++) idx[i] = i;
    g.setIndex(new BufferAttribute(idx, 1));
  }
  return g;
}
// a far copy's shape: its corners joined where they meet (a car's parts are loose triangles), cut to keep of
// its triangles, flat shaded (smooth normals over so few would round a car's edges off)
// (the cars grew finer close up, 11-23: curved panels, bumpers that wrap round, alloy wheels, at about 1.55 times the triangles;
// their far copies keep the triangles they had, as the finer shape is lost at that distance)
const FAR = .65;
// plain() produces tightly packed float lists. Match Three's mergeVertices
// at 1e-4, including truncation toward zero and first-seen order. Hash the
// position only, but check *all* retained components before sharing a corner:
// paint and palette seams can sit at precisely the same coordinates.
const quant = x => Math.trunc(x * 10000 + .5);
function farShape(geo, keep, end = geo.index.count) {
  const attrs = Object.entries(geo.attributes).filter(([name]) => name !== 'normal');
  const P = geo.attributes.position.array, n = P.length / 3, input = geo.index.array.subarray(0, end);
  // plain() always supplies RGB and optionally palette UV. Normals are rebuilt below.
  const C = geo.attributes.color.array, U = geo.attributes.uv?.array;
  let size = 1;
  while (size < n * 2) size *= 2;
  const table = new Uint32Array(size), source = new Uint32Array(n), idx = new Uint32Array(input.length);
  const p = new Float32Array(P.length);
  let count = 0;
  for (let i = 0; i < input.length; i++) {
    const v = input[i], j = 3 * v, x = P[j], y = P[j + 1], z = P[j + 2];
    const qx = quant(x), qy = quant(y), qz = quant(z);
    let slot = (Math.imul(qx, 73856093) ^ Math.imul(qy, 19349663) ^ Math.imul(qz, 83492791)) & (size - 1);
    while (table[slot]) {
      const w = source[table[slot] - 1], k = 3 * w;
      if (w === v || qx === quant(P[k]) && qy === quant(P[k + 1]) && qz === quant(P[k + 2]) &&
          quant(C[j]) === quant(C[k]) && quant(C[j + 1]) === quant(C[k + 1]) && quant(C[j + 2]) === quant(C[k + 2]) &&
          (!U || quant(U[v * 2]) === quant(U[w * 2]) && quant(U[v * 2 + 1]) === quant(U[w * 2 + 1]))) break;
      slot = (slot + 1) & (size - 1);
    }
    if (!table[slot]) {
      source[count] = v;
      p[3 * count] = x; p[3 * count + 1] = y; p[3 * count + 2] = z;
      table[slot] = ++count;
    }
    idx[i] = table[slot] - 1;
  }
  let out = idx;
  if (canKeep) {
    const pos = p.subarray(0, count * 3), target = Math.max(3, Math.floor(idx.length * keep * FAR / 3) * 3);
    [out] = MeshoptSimplifier.simplify(idx, pos, 3, target, .05, []);
    if (out.length > target * 1.5) out = MeshoptSimplifier.simplifySloppy(idx, pos, 3, null, target, .05)[0];
  }
  // Expand only the surviving triangles. The full car stays intact.
  const g = new BufferGeometry();
  for (const [name, { array, itemSize: s }] of attrs) {
    const a = new Float32Array(out.length * s);
    for (let i = 0; i < out.length; i++) {
      const base = source[out[i]] * s;
      for (let j = 0; j < s; j++) a[i * s + j] = array[base + j];
    }
    g.setAttribute(name, new BufferAttribute(a, s));
  }
  g.computeVertexNormals();
  return g;
}
const join = list => list.length ? (list.length === 1 ? list[0] : mergeGeometries(list, false)) : null;

// A driving car and a parked car share the same opaque pieces. Keep them
// in draw order once. Each draw still has its own geometry and attributes,
// but reads just its prefix of the same immutable typed arrays.
function bodyShapes(outer, inside, wheels, lamps, glass) {
  const closed = join([...outer, ...inside, ...wheels, ...lamps, ...glass]), ix = closed.index.array;
  let count = 0, points = 0;
  const through = parts => {
    for (const g of parts) { count += g.index.count; points += g.attributes.position.count; }
    return count;
  };
  const prefix = () => {
    const g = new BufferGeometry();
    for (const [name, a] of Object.entries(closed.attributes)) {
      g.setAttribute(name, new BufferAttribute(a.array.subarray(0, points * a.itemSize), a.itemSize, a.normalized));
    }
    const input = ix.subarray(0, count);
    return g.setIndex(new BufferAttribute(points <= 65535 && ix instanceof Uint32Array ? new Uint16Array(input) : input, 1));
  };
  const outerEnd = through(outer), insideEnd = through(inside), rest = prefix();
  const wheelEnd = through(wheels), lampEnd = through(lamps), whole = prefix();
  // Only the distance simplifier reads the closed body. It needs the
  // outer shell, dark glass and wheels, then the unlit lamps for parked
  // cars. Preserve that exact triangle order for its corner welding.
  const dark = ix.length - lampEnd;
  const opaque = new ix.constructor(outerEnd + dark + lampEnd - insideEnd);
  opaque.set(ix.subarray(0, outerEnd));
  opaque.set(ix.subarray(lampEnd), outerEnd);
  opaque.set(ix.subarray(insideEnd, lampEnd), outerEnd + dark);
  closed.setIndex(new BufferAttribute(opaque, 1));
  return { rest, whole, closed, farEnd: outerEnd + dark + wheelEnd - insideEnd };
}

// what a closed car has inside (kept out of the far shapes, which have dark glass)
const INSIDE = new Set(['lining', 'liner', 'carpet', 'dash', 'dials', 'seat']);
// a material as it is with none of the engine's looks (three copies their names in userData, not the looks)
function bare(m) { const ud = m.userData; m.userData = {}; try { return m.clone(); } finally { m.userData = ud; } }
const hashOf = s => { let h = 2166136261; for (const ch of String(s)) h = Math.imul(h ^ ch.charCodeAt(0), 16777619); return ((h >>> 0) % 10007) / 10007; };
// a wheel's surfaces (its tyre, its alloy, its brake disc: the row each corner carries for the wheels' own table) as rows of ours
function wheelRows(g) {
  const uv = g.attributes.uv, n = WHEEL_SURFACES.length, rows = WHEEL_SURFACES.map(([r, m]) => palIndex(r, m));
  return i => rows[uv ? Math.min(n - 1, Math.floor(uv.getX(i) * n)) : 0];
}
const KITS = new Map();
const SIT_HIPS = .51;   // (a person's hips over their feet, seated at a wheel: the drive pose lowers them .245 of 1.8 m from .95)
let canKeep = false; simplifyReady.then(() => { canKeep = true; });   // (before the simplifier is in, the far shapes aren't simpler: not ones to keep)
/** A style of car taken apart for the city (made once, kept). */
export function carKit(style) {
  let k = KITS.get(style); if (k) return k;
  pause('Models');
  const v = vehicle('car', trafficOptions(style)); v.updateMatrixWorld(true);
  const paint = [], rest = [], head = [], tail = [], wheelsFar = [], lensed = [], inner = [], glass = [], shut = [];
  let pLook = null, gLook = null;
  const all = []; v.shell.traverse(m => { if (m.isMesh && !m.isInstancedMesh && m.name !== 'wheel') all.push(m); });   // (the doors and the steering wheel are parts of their own)
  for (const m of all) {
    const mt = m.material;
    if (m.name === 'paint') { paint.push(plain(m, v)); pLook ||= mt; }
    else if (INSIDE.has(m.name)) inner.push(plain(m, v, { colour: mt.color, pal: palIndex(mt.roughness, mt.metalness) }));
    // (glass: see-through close by, dark glass in the far shapes)
    else if (m.name === 'glass' && mt.transparent) { glass.push(plain(m, v, { keepColour: false })); gLook ||= mt; shut.push(plain(m, v, { colour: new Color('#0a0f13'), pal: palIndex(.26, 0) })); }
    else if (m.name === 'lamp') { head.push(plain(m, v, { keepColour: false })); lensed.push(plain(m, v, { colour: new Color('#e2e0d8'), pal: palIndex(.15, 0) })); }
    else if (m.name === 'tail') { tail.push(plain(m, v, { keepColour: false })); lensed.push(plain(m, v, { colour: new Color('#6e1210'), pal: palIndex(.2, 0) })); }
    else rest.push(plain(m, v, { colour: mt.color, pal: palIndex(mt.transparent ? .1 : mt.roughness, mt.metalness) }));
  }
  const W = v.wheels.map(w => { const m = w.children[0]; return { x: w.position.x, y: w.position.y, z: w.position.z, steers: w.steers, flip: m.rotation.y !== 0, r: w.radius }; });
  const wm = v.wheels[0].children[0], wheelMat = wm.material, wPal = wheelRows(wm.geometry);
  for (const w of v.wheels) wheelsFar.push(plain(w.children[0], v, { colour: wheelMat.color, pal: wPal }));
  const wheel = plain(wm, null, { colour: wheelMat.color, pal: wPal });   // (turned on its pivot, and round for the left side, in pose())
  const P = join(paint), G = join(glass), lampAt = v.points.lampL?.position;
  const { rest: R, whole, closed, farEnd } = bodyShapes(rest, inner, wheelsFar, lensed, shut);
  k = {
    style, rough: !canKeep, size: { ...v.size }, roof: v.roof || v.size.height, clear: v.clear ?? .15, driver: v.points.driver ? { x: v.points.driver.position.x, y: v.points.driver.position.y, z: v.points.driver.position.z } : null, length: v.size.length, width: Math.min(v.size.width, 2), wheelbase: v.wheelbase, lampY: lampAt ? lampAt.y : .6,
    paint: P, rest: R, whole, closed, glass: G, head: join(head), tail: join(tail), wheel, wheels: W, paintLook: pLook, glassLook: gLook,
    far: { paint: farShape(P, .12), rest: farShape(closed, .1, farEnd) },
  };
  if (canKeep) KITS.set(style, k);
  built();
  return k;
}

// the materials every city car shares (paint by colour for the close-up ones, which wear clear coat)
const MATS = new Map();
const shared = (key, make) => { let m = MATS.get(key); if (!m) MATS.set(key, m = make()); return m; };
const restMat = () => shared('rest', () => new MeshStandardMaterial({ color: '#ffffff', vertexColors: true, roughness: 1, metalness: 1, roughnessMap: palette(), metalnessMap: palette() }));
// a colour of a style's paint, close by: the vehicle's paint look with flakes in some colours and a little grime, both from the colour
function paintMat(k, hex, own) {
  const { flakes = hashOf(hex) < .55 ? .75 : 0, dirt = .06 + .3 * hashOf(hex + 'd') } = own || {};   // (own: a material of its own, with these)
  const make = () => {
    const m = lookOf(k.paintLook) ? ownLook(k.paintLook) : bare(k.paintLook), u = lookOf(m);
    m.color.set(hex ?? '#ffffff'); m.vertexColors = true;
    if (u) { u.gsCpA.value.x = flakes; u.gsCpA.value.y = dirt; u.gsCpA.value.z = 0; }   // (wet: none of its own; the view's air beads it in the rain)
    return m;
  };
  return own ? make() : shared('paint' + k.style + hex, make);
}
// a style's see-through glass: its look, with a film of grime the wipers left
function glassMat(k) {
  return shared('glass' + k.style, () => {
    const m = lookOf(k.glassLook) ? ownLook(k.glassLook) : bare(k.glassLook), u = lookOf(m);
    if (u) { u.gsCgA.value.x = .14; u.gsCgA.value.y = 0; }
    return m;
  });
}
const lampMat = kind => shared(kind, () => kind === 'head' ? new MeshStandardMaterial({ color: '#f2eee2', emissive: new Color('#fff1d0'), emissiveIntensity: .05, roughness: .2 })
  : new MeshStandardMaterial({ color: '#9c1010', emissive: new Color('#ff2414'), emissiveIntensity: kind === 'brake' ? 2.6 : .1, roughness: .25 }));

// a car's paint as a colour, worked out from its name once (it was read from the text every frame for every car)
export const paintOf = c => { if (c.paintKey !== c.colour) { (c.paintCol ||= new Color()).set(c.colour); c.paintKey = c.colour; } return c.paintCol; };
const _m = new Matrix4(), _q = new Quaternion(), _s = new Vector3(1, 1, 1), _p = new Vector3(), _up = new Vector3(0, 1, 0), _c = new Color(), _w = new Object3D(), _eu = new Euler(0, 0, 0, 'YXZ');
const ZERO = new Matrix4().makeScale(0, 0, 0), _half = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), Math.PI);
// a car's turn as its model is made (nose along -z): its heading (and its pitch on a hill or a bridge), or its whole tilt when it has crashed (c.q, nose along +z)
const turnOf = (c, q) => c.q ? q.set(c.q.x, c.q.y, c.q.z, c.q.w).multiply(_half) : c.pitch ? q.setFromEuler(_eu.set(c.pitch, c.heading + Math.PI, 0)) : q.setFromAxisAngle(_up, c.heading + Math.PI);

// a box as one of a car's surfaces (its corners coloured, its row in the table): the furthest parked cars' shapes
function block(x0, y0, z0, x1, y1, z1, colour, pal = -1) {
  const g = new BoxGeometry(x1 - x0, y1 - y0, z1 - z0).toNonIndexed(); g.translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
  const n = g.attributes.position.count, C = new Float32Array(n * 3), c = new Color(colour);
  for (let i = 0; i < n; i++) { C[i * 3] = c.r; C[i * 3 + 1] = c.g; C[i * 3 + 2] = c.b; }
  g.setAttribute('color', new BufferAttribute(C, 3));
  if (pal >= 0) { const U = g.attributes.uv.array, u = (pal + .5) / PAL_N; for (let i = 0; i < n; i++) { U[i * 2] = u; U[i * 2 + 1] = .5; } } else g.deleteAttribute('uv');
  return g;
}
// a parked car's shapes: whole close by, then simpler, then a body and a cabin far off (city.js puts them in gs.props, which picks by distance)
const PARK = new Map();
export function parkKit(style) {
  let p = PARK.get(style); if (p) return p;
  const k = carKit(style); pause('Models');
  const { length: L, width: W, height: H } = k.size, w = Math.min(W, 2) / 2;
  const body = block(-w, .16, -L / 2, w, H * .56, L / 2, '#ffffff'), cabin = block(-w * .86, H * .56, -L * .26, w * .86, H * .97, L * .2, '#1c232a', palIndex(.15, .1));
  p = { paint: [k.paint, farShape(k.paint, .3), k.far.paint, body], rest: [k.whole, farShape(k.closed, .25), k.far.rest, cabin] };
  if (!k.rough) PARK.set(style, p);
  built();
  return p;
}
/**
 * Parked cars as kinds of gs.props: two a style (its paint, coloured car by car, and the rest), whole within
 * `near` metres, simpler to `mid`, simpler still to `far`, a body and a cabin past it. styles: the city's parked styles; list: the parked cars
 * ({ style }: an index into styles). Returns { paint, rest } kind names by style (null for a style none use).
 */
export function parkKinds(props, styles, list, { near = 12, mid = 40, far = 90 } = {}) {
  const n = styles.map(() => 0); for (const c of list) n[c.style]++;
  const pm = shared('parkpaint', () => paintMat(carKit(styles[0]), '#ffffff', { flakes: .5, dirt: .2 }));   // (one for every parked car: coloured car by car)
  const rm = shared('parkrest', () => restMat().clone());
  return styles.map((s, i) => {
    if (!n[i]) return null;
    const k = parkKit(s), name = 'parked:' + s;
    props.kind(name + ':paint', k.paint[0], pm, { capacity: n[i], lod: [[near, k.paint[1]], [mid, k.paint[2]], [far, k.paint[3]]] });
    props.kind(name + ':rest', k.rest[0], rm, { capacity: n[i], lod: [[near, k.rest[1]], [mid, k.rest[2]], [far, k.rest[3]]] });
    return { paint: name + ':paint', rest: name + ':rest' };
  });
}

/**
 * The glass of the parked cars close by: their props draw them whole without it within `near` metres (the
 * props' first distance), and this draws it, one instanced mesh a style. update(camera position) each frame.
 */
export class ParkedGlass {
  constructor(parent, styles, list, near = 12) {
    this.list = list; this.near = near;
    this.meshes = styles.map((s, i) => {
      const k = carKit(s), n = list.filter(c => c.style === i).length; if (!k.glass || !n) return null;
      const m = new InstancedMesh(k.glass, glassMat(k), Math.min(n, 32)); m.count = 0; m.frustumCulled = false; m.castShadow = false; m.receiveShadow = true;
      m.gsVisibleFrom = anyStreetCopy;
      m.instanceMatrix.setUsage(DynamicDrawUsage); m.name = 'parked glass:' + s; parent.add(m); return m;
    });
  }
  update(cam) {
    const M = this.meshes, r2 = this.near * this.near;
    for (const m of M) if (m) m.count = 0;
    for (const c of this.list) {
      const m = M[c.style]; if (!m || m.count >= m.instanceMatrix.count) continue;
      const dx = c.x - cam.x, dy = (c.y || 0) - cam.y, dz = c.z - cam.z; if (dx * dx + dy * dy + dz * dz > r2) continue;
      _q.setFromAxisAngle(_up, c.heading + Math.PI); _m.compose(_p.set(c.x, c.y || 0, c.z), _q, _s); m.setMatrixAt(m.count++, _m);
    }
    for (const m of M) if (m && m.count) sendUsed(m.instanceMatrix, m.count);
  }
  dispose() { for (const m of this.meshes) if (m) { m.removeFromParent(); m.dispose(); } }
}

/** The drawing of a city's traffic: styles (CITY_CARS), cap (most cars at once), near (how many drawn whole), reach (metres). */
export class Fleet {
  constructor(parent, styles, cap, { near = 6, reach = 32, crowd = null } = {}) {
    this.parent = parent; this.styles = styles; this.cap = Math.max(1, cap); this.nearMax = near; this.reach = reach;
    this.crowd = crowd;   // (the city's crowd, or a function that gives it: the drivers of the cars drawn whole are its members, at the wheel)
    this.kits = styles.map(carKit);
    this.group = new Group(); this.group.name = 'city cars'; parent.add(this.group);
    const look = this.kits[0].paintLook, farPaint = shared('farpaint', () => { const m = bare(look); m.color.set('#ffffff'); m.vertexColors = true; return m; });   // (far off: plain paint)
    this.far = this.kits.map(k => {
      const mk = (geo, mat, col) => {
        const m = new InstancedMesh(geo, mat, this.cap); m.count = 0; m.castShadow = m.receiveShadow = true; m.frustumCulled = false; m.instanceMatrix.setUsage(DynamicDrawUsage);
        if (col) m.instanceColor = new InstancedBufferAttribute(new Float32Array(this.cap * 3).fill(1), 3);
        m.gsVisibleFrom = anyStreetCopy;
        m.name = 'cars:' + k.style; this.group.add(m); return m;
      };
      return { paint: mk(k.far.paint, farPaint, true), rest: mk(k.far.rest, restMat(), false), n: 0 };
    });
    this.close = new Map();   // car -> its close-up object
    // made before the simplifier was in: the far copies are as fine as the close ones until it is
    if (this.kits.some(k => k.rough)) simplifyReady.then(() => {
      if (this.disposed) return;
      this.kits = this.kits.map((k, i) => { if (!k.rough) return k; const n = carKit(k.style), F = this.far[i]; F.paint.geometry = n.far.paint; F.rest.geometry = n.far.rest; return n; });
    });
  }
  /** A style for a new car (R: the traffic's random numbers). */
  pick(R) { const n = this.kits.length, r = R(); return Math.min(n - 1, Math.floor(r * r * n * 1.15)); }   // (the first styles commonest)
  /** Gives each car its slot in its style's copies (after the list is made; a car keeps its style and slot for good). */
  assign(list) {
    for (const f of this.far) { f.n = 0; f.free = []; }
    for (const c of list) { c.slot = this.far[c.style].n++; }
    for (const c of [...this.close.keys()]) this.drop(c);
  }
  /** A slot for a car added later (cars.add): a freed one, or the next; false when its style's copies are full. */
  slotFor(c) { const F = this.far[c.style]; F.free ||= []; if (F.free.length) { c.slot = F.free.pop(); return true; } if (F.n >= this.cap) return false; c.slot = F.n++; return true; }
  /** A car taken out: its slot drawn as nothing until another car takes it. */
  freeSlot(c) { const F = this.far[c.style]; if (!F || c.slot == null) return; this.drop(c); F.paint.setMatrixAt(c.slot, ZERO); F.rest.setMatrixAt(c.slot, ZERO); (F.free ||= []).push(c.slot); F.paint.instanceMatrix.needsUpdate = F.rest.instanceMatrix.needsUpdate = true; }
  kitOf(c) { return this.kits[c.style]; }
  /** Whether the far cars' copies cast shadows (the budget governor's 'far car shadows', City sheds): the cars drawn whole keep theirs. */
  farShadows(on = true) { for (const F of this.far) F.paint.castShadow = F.rest.castShadow = !!on; return this; }
  draw(list, night, dt) {
    if (!list.length && !this.close.size) return;
    // which cars are drawn whole: the nearest few within reach (a car already close keeps it a little further)
    const f = this.focus, d2 = this._d2 ||= [], pool = this._d2Pool ||= [], want = this._want ||= new Set(), dropList = this._drop ||= [];
    d2.length = 0; want.clear(); dropList.length = 0;
    let dn = 0;
    // (and among them a car already close counts as a few metres nearer, so two cars about as far off don't swap back and
    // forth between whole and copy, their lamps and headlights with them, as they drive along)
    if (f && this.nearMax > 0) {
      for (let i = 0; i < list.length; i++) {
        const c = list[i], d = Math.hypot(c.x - f.x, c.z - f.z), was = this.close.has(c), r = was ? this.reach + 6 : this.reach;
        if (d < r) {
          let e = pool[dn]; if (!e) e = pool[dn] = { d: 0, c: null };
          e.d = was ? d - 5 : d; e.c = c; d2[dn++] = e;
        }
      }
      if (dn > 1) d2.sort((a, b) => a.d - b.d);
      for (let i = 0, lim = Math.min(dn, this.nearMax); i < lim; i++) want.add(d2[i].c);
      for (let i = 0; i < dn; i++) d2[i].c = null;
    }
    for (const c of this.close.keys()) if (!want.has(c)) dropList.push(c);
    for (let i = 0; i < dropList.length; i++) this.drop(dropList[i]);
    for (const c of want) if (!this.close.has(c)) this.take(c);
    for (const F of this.far) { F.paint.count = F.rest.count = F.n; }
    for (let i = 0; i < list.length; i++) {
      const c = list[i], F = this.far[c.style];
      if (this.close.has(c)) { F.paint.setMatrixAt(c.slot, ZERO); F.rest.setMatrixAt(c.slot, ZERO); this.pose(c, this.close.get(c), dt, night); continue; }
      turnOf(c, _q); _m.compose(_p.set(c.x, c.y || 0, c.z), _q, _s);
      F.paint.setMatrixAt(c.slot, _m); F.rest.setMatrixAt(c.slot, _m); F.paint.setColorAt(c.slot, paintOf(c));
    }
    for (const F of this.far) if (F.n > 0) { sendUsed(F.paint.instanceMatrix, F.n); sendUsed(F.rest.instanceMatrix, F.n); sendUsed(F.paint.instanceColor, F.n); }
    const hm = lampMat('head'), tm = lampMat('tail');
    hm.emissiveIntensity = .05 + night * 3.2; tm.emissiveIntensity = .1 + night * 1.6; lampMat('brake').emissiveIntensity = 2.2 + night * 1.4;
  }
  // a car comes close: its own meshes, made new (see the top)
  take(c) {
    const k = this.kitOf(c), o = new Group(), body = new Group(); o.name = 'car'; o.add(body);
    const mesh = (geo, mat, cast = true) => { const m = new Mesh(geo, mat); m.castShadow = cast; m.receiveShadow = true; body.add(m); return m; };
    mesh(k.paint, paintMat(k, c.colour)); mesh(k.rest, restMat());
    if (k.glass) mesh(k.glass, glassMat(k), false);
    if (k.head) mesh(k.head, lampMat('head'), false);
    const tail = k.tail ? mesh(k.tail, lampMat('tail'), false) : null;
    const wheels = new InstancedMesh(k.wheel, restMat(), k.wheels.length); wheels.castShadow = wheels.receiveShadow = true; wheels.instanceMatrix.setUsage(DynamicDrawUsage); o.add(wheels);
    const rec = { o, body, tail, wheels, odo: c.odo || 0, steer: 0, lean: 0, pitch: 0, h: c.heading, v: c.v, driver: null };
    this.group.add(o); this.close.set(c, rec);
    this.pose(c, rec, 0, 0);
  }
  drop(c) { const r = this.close.get(c); if (!r) return; r.o.removeFromParent(); r.wheels.dispose(); if (r.driver) this.crowdOf()?.remove(r.driver); this.close.delete(c); }
  /**
   * A car out of the traffic and into the game's hands: a gs.models vehicle in its style and colour, where it was and turned
   * as it was (its doors open, its driver can be pulled out), and nothing of it left among the traffic's copies.
   */
  real(c) {
    this.drop(c);
    const F = this.far[c.style]; if (F && c.slot != null) { F.paint.setMatrixAt(c.slot, ZERO); F.rest.setMatrixAt(c.slot, ZERO); F.paint.instanceMatrix.needsUpdate = F.rest.instanceMatrix.needsUpdate = true; }
    const v = vehicle('car', { style: c.taxi && this.styles[c.style] !== 'van' ? 'taxi' : this.styles[c.style] || 'saloon', colour: '#' + new Color(c.colour).getHexString(), seed: c.slot | 0 });
    v.position.set(c.x, 0, c.z); v.rotation.y = c.heading + Math.PI;
    return v;
  }
  crowdOf() { const w = typeof this.crowd === 'function' ? this.crowd() : this.crowd; return w && w.moves?.includes?.('drive') !== false ? w : null; }
  // a close-up car's driver: one of the crowd at the wheel (the crowd's 'drive' move), sat on the seat as the car is turned; a car
  // that is empty (c.empty: parked, or the one the player took) has none
  driverOf(c, r, k) {
    const crowd = k.driver && !c.empty ? this.crowdOf() : null;
    if (!crowd) { if (r.driver) { this.crowdOf()?.remove(r.driver); r.driver = null; } return; }
    if (!r.driver || !crowd.list.includes(r.driver)) {   // (a crowd that was cleared, as a new round starts, gets its drivers again)
      const kinds = crowd.kinds?.length || 1, n = Math.floor(hashOf('driver' + c.slot + ':' + c.style) * 9973);
      r.driver = crowd.add({ x: c.x, y: 0, z: c.z, kind: n % kinds, move: 'drive', size: .94 + (n % 7) * .02, phase: (n % 13) / 13, wear: crowd.wearOf?.(n % kinds, 'driver' + n) ?? null });
    }
    const d = k.driver, yaw = c.heading + Math.PI, cs = Math.cos(yaw), sn = Math.sin(yaw), m = r.driver, size = m.size || 1;
    const roof = k.roof || k.size.height || 1.45, floorMin = (k.clear || .15) + .22, hipY = Math.min(d.y + .02, Math.max(floorMin, roof - .11 - .78 * size));
    m.x = c.x + d.x * cs + d.z * sn; m.z = c.z - d.x * sn + d.z * cs; m.y = hipY - SIT_HIPS * size; m.turn = yaw + Math.PI;
  }
  // a close-up car each frame: where it is, its body on its springs, its wheels, its brake lamps
  pose(c, r, dt, night) {
    const k = this.kitOf(c), o = r.o;
    o.position.set(c.x, c.y || 0, c.z); turnOf(c, o.quaternion);
    if (dt > 0) {
      const ds = Math.max(c.v * dt, 1e-4); let dh = c.heading - r.h; dh = Math.atan2(Math.sin(dh), Math.cos(dh));
      const st = Math.max(-.6, Math.min(.6, -Math.atan(k.wheelbase * dh / ds))), h = Math.min(1, dt * 8), a = (c.v - r.v) / dt;
      r.steer += ((c.v > .2 ? st : r.steer) - r.steer) * h;
      r.lean += (Math.max(-.06, Math.min(.06, c.v * c.v * Math.tan(r.steer) / k.wheelbase * .012)) - r.lean) * h;
      r.pitch += (Math.max(-.03, Math.min(.03, a * .006)) - r.pitch) * Math.min(1, dt * 5);
      r.odo += c.v * dt;
    }
    r.h = c.heading; r.v = c.v;
    r.body.rotation.set(r.pitch, 0, r.lean);
    for (let i = 0; i < k.wheels.length; i++) {
      const w = k.wheels[i];
      _w.position.set(w.x, w.y, w.z); _w.rotation.order = 'YXZ'; _w.rotation.set(-r.odo / w.r, w.steers ? -r.steer : 0, 0); _w.updateMatrix();
      if (w.flip) _w.matrix.multiply(_m.makeRotationY(Math.PI));
      r.wheels.setMatrixAt(i, _w.matrix);
    }
    r.wheels.instanceMatrix.needsUpdate = true;
    if (r.tail) r.tail.material = lampMat(c.braking ? 'brake' : 'tail');
    this.driverOf(c, r, k);
  }
  /**
   * The headlights of the cars drawn whole, as spots for view.placeLamps (src/kit/lamps.js): a dipped beam's shape,
   * with shadows for the nearest. night 0..1 sets how bright. Each car keeps its own two objects while it is drawn
   * whole (out is filled anew each frame), so the light a lamp pool gave a beam stays with that car; a car's beams fade
   * out over its last metres before reach, so they are gone (i 0) before it goes back to a copy.
   */
  headlamps(night, out = []) {
    out.length = 0; const F = this.focus;
    for (const [c, r] of this.close) {
      const k = this.kitOf(c), sh = Math.sin(c.heading), ch = Math.cos(c.heading), f = k.length / 2 + .05, s = k.width * .36;   // (its nose along (sin, cos) of its heading)
      const fade = F ? Math.max(0, Math.min(1, (this.reach - Math.hypot(c.x - F.x, c.z - F.z)) / 8)) : 1;
      for (const side of [-1, 1]) {
        const p = (r.beams ||= [])[side > 0 ? 1 : 0] ||= { x: 0, y: 0, z: 0, dir: [0, -.05, 0], angle: .5, soft: .35, shape: 'headlamp', shadow: true, near: .3, col: '#fff3dc', i: 0, reach: 26 };
        p.x = c.x + sh * f - ch * s * side; p.y = k.lampY + (c.y || 0); p.z = c.z + ch * f + sh * s * side; p.dir[0] = sh; p.dir[1] = -.05 + Math.sin(c.pitch || 0); p.dir[2] = ch; p.i = 30 * night * fade;
        out.push(p);
      }
    }
    return out;
  }
  /** The style's measures (length, width, lampY) of a car. */
  measure(c) { return this.kitOf(c); }
  dispose() { this.disposed = true; for (const c of [...this.close.keys()]) this.drop(c); this.group.removeFromParent(); for (const F of this.far) { F.paint.dispose(); F.rest.dispose(); } }
}

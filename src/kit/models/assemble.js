// Unified Option A + B + C procedural/hybrid 3D assembler and NPU tensor bridge (gs.models.assemble).
// Combines:
//   - Option A: multi-material SDF sculpts + un-voxelized rigid primitives & extruded 2D silhouettes
//   - Option B: parameterized PBR recipes, emissive rune/crystal patterns & bounded JSON blend graphs
//   - Option C: seeded parametric domain builders (prop, weapon, vehicle, building, fort, creature, tree)
// plus a compact 320-float [0..1] tensor schema (decodeSpec / encodeSpec) for on-device NPU/ONNX generation.
// Kit use only: games reach assemble, decodeSpec, encodeSpec and ASSEMBLE_SCHEMA on gs.models.
import { Box3, Color, Group, Mesh, Object3D, Quaternion, Vector3 } from 'three';
import { NET_NAMES, RECIPES } from './recipes.js';
import { sculpt, resolveMat } from './sculpt.js';
import { wear } from './wear.js';
import { prop, PROP_NAMES } from './props.js';
import { weapon, WEAPON_KINDS } from './weapons.js';
import { vehicle } from './vehicles.js';
import { building, BUILDING_STYLES } from './buildings.js';
import { fort, FORT_KINDS } from './castle.js';
import { creature } from './creature.js';
import { tree, TREE_KINDS } from './trees.js';
import { lookCopy } from '../looks.js';

const clamp01 = v => (Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0);
const lerp = (a, b, t) => a + (b - a) * t;
const unlerp = (a, b, v) => clamp01((v - a) / (b - a || 1));

/** Built-in 2D silhouette presets for extruded blades, wings, fins, shields, crystals and crests. */
export const EXTRUDE_PROFILES = Object.freeze({
  blade: [
    [0, 0], [.062, .03], [.056, .16], [.052, .48], [.046, .74], [.032, .88],
    [0, 1], [-.032, .88], [-.046, .74], [-.052, .48], [-.056, .16], [-.062, .03],
  ],
  dagger: [
    [0, 0], [.072, .03], [.056, .14], [.066, .34], [.052, .52], [.028, .66],
    [0, .78], [-.028, .66], [-.052, .52], [-.066, .34], [-.056, .14], [-.072, .03],
  ],
  axe: [
    [0, .15], [.10, .13], [.19, .06], [.27, 0], [.32, .09], [.34, .21],
    [.32, .33], [.27, .42], [.19, .36], [.10, .29], [0, .27],
  ],
  wing: [
    [0, .06], [.16, .20], [.38, .31], [.66, .36], [.92, .30],
    [.78, .18], [.84, .14], [.62, .07], [.68, .03], [.44, -.02],
    [.48, -.06], [.24, -.06], [.08, -.03], [0, -.01],
  ],
  fin: [
    [0, 0], [.10, .01], [.24, .09], [.29, .24], [.26, .39], [.18, .46],
    [.11, .34], [.05, .20], [0, .14],
  ],
  shield: [
    [0, .37], [.16, .36], [.29, .32], [.31, .14], [.28, -.05], [.21, -.22],
    [.11, -.35], [0, -.44], [-.11, -.35], [-.21, -.22], [-.28, -.05],
    [-.31, .14], [-.29, .32], [-.16, .36],
  ],
  crystal: [
    [-.10, 0], [.10, 0], [.13, .22], [.14, .50], [.08, .68],
    [0, .78], [-.08, .66], [-.14, .48], [-.13, .22],
  ],
  crest: [
    [-.22, 0], [.22, 0], [.26, .26], [.19, .33], [.12, .16],
    [.06, .24], [0, .40], [-.06, .24], [-.12, .16], [-.19, .33], [-.26, .26],
  ],
});
export const PROFILE_NAMES = Object.freeze(Object.keys(EXTRUDE_PROFILES));

const DOMAINS = ['sculpt', 'prop', 'weapon', 'vehicle', 'building', 'fort', 'creature', 'tree'];
const ANCHORS = ['origin', 'bottom', 'center'];
const VEHICLE_KINDS = ['car', 'truck', 'tank', 'bus', 'bike', 'boat', 'plane', 'helicopter', 'train'];   // (new kinds go last: the item head reads kinds by name)
const DOMAIN_KINDS = {
  prop: PROP_NAMES,
  weapon: WEAPON_KINDS,
  vehicle: VEHICLE_KINDS,
  building: Object.keys(BUILDING_STYLES),
  fort: FORT_KINDS,
  creature: Object.keys(creature.likes || {}),
  tree: TREE_KINDS,
};
const PRIM_KINDS = [
  'box', 'ball', 'cylinder', 'cone', 'torus', 'capsule',
  'extrude:blade', 'extrude:dagger', 'extrude:axe', 'extrude:wing',
  'extrude:fin', 'extrude:shield', 'extrude:crystal', 'extrude:crest',
];
const MASK_KINDS = ['fbm', 'noise', 'cells', 'stripe', 'checker'];
const SLOT_TYPES = ['recipe', 'blend', 'heightBlend', 'surface'];

export const TENSOR_SIZE = 320;
const HEADER_LEN = 16;
const MAX_SLOTS = 4;
const SLOT_STRIDE = 20;
const MAX_PRIMS = 16;
const PRIM_STRIDE = 14;
const SLOTS_OFFSET = HEADER_LEN;
const PRIMS_OFFSET = SLOTS_OFFSET + MAX_SLOTS * SLOT_STRIDE; // 96; 96 + 16*14 = 320

/** Schema metadata describing the 320-float [0..1] tensor layout for on-device NPU/ONNX models. */
export const ASSEMBLE_SCHEMA = Object.freeze({
  version: 1,
  tensorSize: TENSOR_SIZE,
  domains: Object.freeze([...DOMAINS]),
  domainKinds: Object.freeze({ ...DOMAIN_KINDS }),
  recipes: Object.freeze([...NET_NAMES]),   // (the network's: a recipe only words pick is not in it)
  profiles: PROFILE_NAMES,
  primitiveKinds: Object.freeze([...PRIM_KINDS]),
  maskKinds: Object.freeze([...MASK_KINDS]),
  anchors: Object.freeze([...ANCHORS]),
  layout: Object.freeze({
    header: Object.freeze({ offset: 0, length: HEADER_LEN }),
    slots: Object.freeze({ offset: SLOTS_OFFSET, count: MAX_SLOTS, stride: SLOT_STRIDE }),
    primitives: Object.freeze({ offset: PRIMS_OFFSET, count: MAX_PRIMS, stride: PRIM_STRIDE }),
  }),
});

const _c = new Color();
const hexOf = (r, g, b) => '#' + _c.setRGB(clamp01(r), clamp01(g), clamp01(b)).getHexString();
const rgbOf = str => { _c.set(str); return [_c.r, _c.g, _c.b]; };

function profileNameForPoints(pts) {
  if (!Array.isArray(pts) || pts.length < 3) return null;
  for (const name of PROFILE_NAMES) {
    const ref = EXTRUDE_PROFILES[name];
    if (ref.length !== pts.length) continue;
    let same = true;
    for (let i = 0; i < ref.length; i++) {
      if (Math.abs(ref[i][0] - pts[i][0]) > 1e-4 || Math.abs(ref[i][1] - pts[i][1]) > 1e-4) { same = false; break; }
    }
    if (same) return name;
  }
  return null;
}

function buildMaskSpec(kind, scaleOrFreq) {
  if (kind === 'noise') return { noise: scaleOrFreq };
  if (kind === 'cells') return { cells: scaleOrFreq };
  if (kind === 'stripe') return { stripe: { freq: scaleOrFreq } };
  if (kind === 'checker') return { checker: { freq: scaleOrFreq } };
  return { fbm: scaleOrFreq };
}

/**
 * Decodes a normalized [0..1] tensor (`Float32Array(320)` or array from an on-device NPU / ONNX model)
 * into a deterministic Option A+B+C AssetSpec accepted by `assemble()`.
 */
export function decodeSpec(vec, o = {}) {
  const f = i => (i < (vec?.length || 0) ? clamp01(vec[i]) : 0);
  const domainIdx = Math.round(f(0) * (DOMAINS.length - 1));
  const domain = DOMAINS[domainIdx] || 'sculpt';
  const kinds = DOMAIN_KINDS[domain];
  const kind = kinds ? kinds[Math.round(f(1) * (kinds.length - 1))] : undefined;
  const seed = Math.round(f(2) * 10000);
  const rawSize = f(3);
  const targetSize = rawSize > .02 ? Number((.2 + rawSize * 9.8).toFixed(3)) : undefined;
  const anchor = ANCHORS[Math.round(f(4) * (ANCHORS.length - 1))] || 'origin';
  const blend = Number(lerp(.01, .3, f(5)).toFixed(4));
  const res = 16 + Math.round(f(6) * 80);
  const wearAmt = f(7);
  const mossAmt = f(10), snowAmt = f(11);
  const wear = wearAmt > .05 || mossAmt > .05 || snowAmt > .05
    ? { edges: Number(wearAmt.toFixed(2)), dirt: Number((wearAmt * .85).toFixed(2)), moss: Number(mossAmt.toFixed(2)), snow: Number(snowAmt.toFixed(2)) }
    : undefined;   // (none: a builder keeps its own ageing)
  const hasDomainCol = f(15) > .5;
  const colour = hasDomainCol ? hexOf(f(12), f(13), f(14)) : undefined;
  const shapeCount = Math.min(MAX_PRIMS, Math.round(f(8) * MAX_PRIMS));
  const matCount = Math.max(1, Math.min(MAX_SLOTS, 1 + Math.round(f(9) * (MAX_SLOTS - 1))));

  const materials = [];
  for (let s = 0; s < matCount; s++) {
    const base = SLOTS_OFFSET + s * SLOT_STRIDE;
    const sType = SLOT_TYPES[Math.round(f(base) * (SLOT_TYPES.length - 1))];
    const recA = NET_NAMES[Math.round(f(base + 1) * (NET_NAMES.length - 1))];
    const recB = NET_NAMES[Math.round(f(base + 2) * (NET_NAMES.length - 1))];
    const maskKind = MASK_KINDS[Math.round(f(base + 3) * (MASK_KINDS.length - 1))];
    const maskScale = 1 + Math.round(f(base + 4) * 15);
    const contrast = Number(lerp(.04, .5, f(base + 5)).toFixed(3));
    const bias = Number(((f(base + 6) - .5) * .8).toFixed(3));
    const hasColA = f(base + 10) > .5, colA = hasColA ? hexOf(f(base + 7), f(base + 8), f(base + 9)) : undefined;
    const hasColB = f(base + 14) > .5, colB = hasColB ? hexOf(f(base + 11), f(base + 12), f(base + 13)) : undefined;
    const matWear = Number(f(base + 15).toFixed(2));
    const rep = 1 + Math.round(f(base + 16) * 7);
    const glow = f(base + 17) > .16 ? Number((f(base + 17) * 4).toFixed(2)) : undefined;
    const solid = f(base + 19) > .5;
    const lookA = RECIPES[recA]?.look || {};
    const lookB = RECIPES[recB]?.look || {};
    const pickSec = (look, col) => !col ? {}
      : look.rune !== undefined ? { rune: col }
      : look.emblem !== undefined ? { emblem: col }
      : look.stripe !== undefined ? { stripe: col }
      : look.deep !== undefined ? { deep: col }
      : look.dark !== undefined ? { dark: col }
      : {};
    const extraA = pickSec(lookA, colB);
    const extraB = pickSec(lookB, colB);
    const nodeA = { recipe: recA, ...(colA ? { colour: colA } : {}), ...extraA, ...(matWear > .05 ? { wear: matWear } : {}), ...(rep > 1 ? { repeat: rep } : {}) };
    const nodeB = { recipe: recB, ...(colB ? { colour: colB } : {}), ...extraB };
    if (sType === 'surface') {
      materials.push({ surface: { col: colA || '#8899aa', rough: Number(f(base + 18).toFixed(2)), metal: matWear > .5 ? 1 : 0, ...(glow ? { emit: colB || colA || '#66ccff' } : {}) }, ...(glow ? { glow } : {}) });
    } else if (sType === 'blend') {
      materials.push({ blend: [nodeA, nodeB, buildMaskSpec(maskKind, maskScale)], ...(glow !== undefined ? { glow } : {}) });
    } else if (sType === 'heightBlend') {
      materials.push({ heightBlend: [nodeA, nodeB, buildMaskSpec(maskKind, maskScale), contrast], bias, ...(glow !== undefined ? { glow } : {}) });
    } else {
      const look = { ...(colA ? { colour: colA } : {}), ...extraA, ...(matWear > .05 ? { wear: matWear } : {}), ...(rep > 1 ? { repeat: [rep, rep] } : {}), ...(glow !== undefined ? { glow } : {}), ...(solid ? { solid: true } : {}) };
      materials.push(Object.keys(look).length ? [recA, look] : recA);
    }
  }

  const snapRot = r => {
    const step = Math.PI / 2, nearest = Math.round(r / step) * step;
    return Math.abs(r - nearest) < .07 ? Number(nearest.toFixed(4)) : Number(r.toFixed(3));
  };
  const snapPos = v => (Math.abs(v) < .015 ? 0 : Number(v.toFixed(3)));

  const shapes = [];
  if (domain === 'sculpt') {
    const count = Math.max(1, shapeCount);
    for (let i = 0; i < count; i++) {
      const base = PRIMS_OFFSET + i * PRIM_STRIDE;
      const pk = PRIM_KINDS[Math.round(f(base) * (PRIM_KINDS.length - 1))];
      const slot = Math.min(matCount - 1, Math.round(f(base + 1) * (MAX_SLOTS - 1)));
      const flag = Math.round(f(base + 2) * 3);
      const cut = flag === 1, rigid = flag >= 2;
      const at = [0, 1, 2].map(k => snapPos((f(base + 3 + k) - .5) * 4));
      const dim = [0, 1, 2].map(k => Number((.02 + f(base + 6 + k) * 1.98).toFixed(3)));
      const rot = [0, 1, 2].map(k => snapRot((f(base + 9 + k) - .5) * Math.PI * 2));
      const extra = Number((f(base + 12) * .25).toFixed(4));
      const taperRaw = Number(f(base + 13).toFixed(2));
      const sh = { material_slot_id: slot, at, rot };
      if (cut) sh.cut = true;
      if (pk.startsWith('extrude:')) {
        const prof = pk.slice(8);
        sh.extrude = prof;
        sh.depth = Math.max(.005, Number((dim[2] * .25).toFixed(4)));
        sh.scale = [Number((dim[0] * 1.2).toFixed(3)), Number((dim[1] * 1.2).toFixed(3)), 1];
        if (extra > .001) sh.bevel = Number(Math.min(sh.depth * .4, extra * .2).toFixed(4));
        if (taperRaw > .05) sh.taper = taperRaw;
      } else {
        if (rigid && !cut) sh.rigid = true;
        if (pk === 'box') { sh.box = dim; if (extra > .002) sh.round = extra; }
        else if (pk === 'ball') sh.ball = Number((dim[0] * .5).toFixed(3));
        else if (pk === 'cylinder') { sh.cylinder = [Number((dim[0] * .5).toFixed(3)), dim[1]]; if (!rigid && extra > .002) sh.round = extra; }
        else if (pk === 'cone') sh.cone = [Number((dim[0] * .5).toFixed(3)), dim[1]];
        else if (pk === 'torus') sh.torus = [Number((dim[0] * .5 + .05).toFixed(3)), Number((Math.min(dim[1] * .25, dim[0] * .24) + .01).toFixed(3))];
        else if (pk === 'capsule') { sh.capsule = [[0, -dim[1] * .4, 0], [0, dim[1] * .4, 0]]; sh.r = Number((dim[0] * .25).toFixed(3)); }
        if (!rigid && extra > .002) sh.blend = extra;
      }
      shapes.push(sh);
    }
  }

  return {
    domain,
    ...(kind !== undefined ? { kind } : {}),
    seed: o.seed ?? seed,
    ...(targetSize !== undefined ? { targetSize } : {}),
    anchor,
    ...(colour ? { colour } : {}),
    blend,
    res,
    ...(wear ? { wear } : {}),
    materials,
    ...(shapes.length ? { shapes } : {}),
  };
}

/**
 * Encodes an AssetSpec into a fixed-length normalized `[0..1]` `Float32Array(320)` tensor suitable for
 * dataset export or latent/token prediction comparison on-device.
 */
export function encodeSpec(spec = {}) {
  const out = new Float32Array(TENSOR_SIZE);
  const domain = spec.domain || DOMAINS.find(d => d !== 'sculpt' && spec[d] !== undefined) || 'sculpt';
  const dIdx = Math.max(0, DOMAINS.indexOf(domain));
  out[0] = dIdx / (DOMAINS.length - 1);
  const kinds = DOMAIN_KINDS[domain];
  const rawKind = spec.kind ?? spec[domain];
  const kIdx = kinds && typeof rawKind === 'string' ? Math.max(0, kinds.indexOf(rawKind)) : 0;
  out[1] = kinds && kinds.length > 1 ? kIdx / (kinds.length - 1) : 0;
  out[2] = clamp01((spec.seed ?? 0) / 10000);
  out[3] = spec.targetSize > 0 ? clamp01((spec.targetSize - .2) / 9.8) : 0;
  out[4] = Math.max(0, ANCHORS.indexOf(spec.anchor || 'origin')) / (ANCHORS.length - 1);
  out[5] = clamp01(((spec.blend ?? .08) - .01) / .29);
  out[6] = clamp01(((spec.res ?? 48) - 16) / 80);
  const w = spec.wear;
  if (w && typeof w === 'object') {
    out[7] = clamp01(w.edges ?? .5);
    out[10] = clamp01(w.moss ?? 0);
    out[11] = clamp01(w.snow ?? 0);
  } else if (w) out[7] = .5;
  const col = spec.colour ?? spec.color;
  if (col) { const [r, g, b] = rgbOf(col); out[12] = r; out[13] = g; out[14] = b; out[15] = 1; }

  const rawMats = Array.isArray(spec.materials)
    ? spec.materials
    : spec.materials && typeof spec.materials === 'object'
      ? Object.values(spec.materials)
      : ['metal'];
  const mats = rawMats.slice(0, MAX_SLOTS);
  const shapes = Array.isArray(spec.shapes) ? spec.shapes.slice(0, MAX_PRIMS) : [];
  out[8] = shapes.length / MAX_PRIMS;
  out[9] = Math.max(0, mats.length - 1) / (MAX_SLOTS - 1);

  mats.forEach((entry, s) => {
    const base = SLOTS_OFFSET + s * SLOT_STRIDE;
    const encodeNode = (node, offsetRecipe, isB = false) => {
      if (typeof node === 'string') { out[offsetRecipe] = Math.max(0, NET_NAMES.indexOf(node)) / (NET_NAMES.length - 1); return; }
      const o = Array.isArray(node) ? (node[1] || {}) : (node && typeof node === 'object' ? node : null);
      const rName = Array.isArray(node) ? node[0] : o?.recipe;
      if (!rName) return;
      out[offsetRecipe] = Math.max(0, NET_NAMES.indexOf(rName)) / (NET_NAMES.length - 1);
      const primary = o.colour ?? o.color;
      const secondary = o.rune ?? o.emblem ?? o.stripe ?? o.deep ?? o.dark ?? o.vein ?? o.rust ?? o.under ?? (typeof o.glow === 'string' ? o.glow : undefined);
      if (isB) {
        const bCol = primary ?? secondary;
        if (bCol) { const [r, g, b] = rgbOf(bCol); out[base + 11] = r; out[base + 12] = g; out[base + 13] = b; out[base + 14] = 1; }
      } else {
        if (primary) { const [r, g, b] = rgbOf(primary); out[base + 7] = r; out[base + 8] = g; out[base + 9] = b; out[base + 10] = 1; }
        if (secondary) { const [r, g, b] = rgbOf(secondary); out[base + 11] = r; out[base + 12] = g; out[base + 13] = b; out[base + 14] = 1; }
      }
      if (o.wear !== undefined) out[base + 15] = clamp01(o.wear);
      if (o.repeat !== undefined) out[base + 16] = clamp01(((Array.isArray(o.repeat) ? o.repeat[0] : o.repeat) - 1) / 7);
      if (typeof o.glow === 'number') out[base + 17] = clamp01(o.glow / 4);
      if (o.solid) out[base + 19] = 1;
    };
    const encodeMask = m => {
      if (!m || typeof m !== 'object') return;
      const k = MASK_KINDS.find(n => m[n] !== undefined) || 'fbm';
      out[base + 3] = MASK_KINDS.indexOf(k) / (MASK_KINDS.length - 1);
      const raw = m[k], sc = typeof raw === 'number' ? raw : raw?.freq ?? raw?.scale ?? 2;
      out[base + 4] = clamp01((sc - 1) / 15);
    };
    if (entry && typeof entry === 'object' && !Array.isArray(entry) && (entry.heightBlend || entry.blend || entry.surface)) {
      if (typeof entry.glow === 'number') out[base + 17] = clamp01(entry.glow / 4);
      if (entry.heightBlend) {
        out[base] = 2 / 3;
        const [a, b, m, c] = entry.heightBlend;
        encodeNode(a, base + 1, false); encodeNode(b, base + 2, true); encodeMask(m);
        out[base + 5] = clamp01(((c ?? entry.contrast ?? .15) - .04) / .46);
        out[base + 6] = clamp01((entry.bias ?? 0) / .8 + .5);
      } else if (entry.blend) {
        out[base] = 1 / 3;
        const [a, b, m] = entry.blend;
        encodeNode(a, base + 1, false); encodeNode(b, base + 2, true); encodeMask(m);
      } else if (entry.surface) {
        out[base] = 1;
        const sf = entry.surface;
        if (typeof sf.col === 'string') { const [r, g, b] = rgbOf(sf.col); out[base + 7] = r; out[base + 8] = g; out[base + 9] = b; out[base + 10] = 1; }
        if (typeof sf.rough === 'number') out[base + 18] = clamp01(sf.rough);
        if (typeof sf.metal === 'number') out[base + 15] = clamp01(sf.metal);
        if (typeof sf.emit === 'string') { const [r, g, b] = rgbOf(sf.emit); out[base + 11] = r; out[base + 12] = g; out[base + 13] = b; out[base + 14] = 1; out[base + 17] = clamp01((entry.glow ?? 1.6) / 4); }
      }
    } else {
      out[base] = 0;
      encodeNode(entry, base + 1, false);
    }
  });

  shapes.forEach((s, i) => {
    const base = PRIMS_OFFSET + i * PRIM_STRIDE;
    let pk = 'box', dim = [.4, .4, .4], extra = 0, taper = s.taper ?? 0;
    if (s.extrude !== undefined) {
      const pname = typeof s.extrude === 'string' && EXTRUDE_PROFILES[s.extrude] ? s.extrude : (profileNameForPoints(s.extrude) || 'blade');
      pk = 'extrude:' + pname;
      const sc = Array.isArray(s.scale) ? s.scale : [s.scale ?? 1, s.scale ?? 1, 1];
      dim = [sc[0] / 1.2, sc[1] / 1.2, (s.depth ?? .04) / .25];
      extra = (s.bevel ?? 0) / .2;
    } else if (s.box !== undefined) { pk = 'box'; dim = s.box; extra = s.round ?? s.blend ?? 0; }
    else if (s.ball !== undefined) { pk = 'ball'; dim = [s.ball * 2, s.ball * 2, s.ball * 2]; extra = s.blend ?? 0; }
    else if (s.cylinder !== undefined) { pk = 'cylinder'; dim = [s.cylinder[0] * 2, s.cylinder[s.cylinder.length - 1], s.cylinder[0] * 2]; extra = s.round ?? s.blend ?? 0; }
    else if (s.cone !== undefined) { pk = 'cone'; dim = [s.cone[0] * 2, s.cone[1], s.cone[0] * 2]; extra = s.blend ?? 0; }
    else if (s.torus !== undefined) { pk = 'torus'; dim = [Math.max(.02, (s.torus[0] - .05) * 2), Math.max(.02, (s.torus[1] - .01) * 4), dim[2]]; extra = s.blend ?? 0; }
    else if (s.capsule !== undefined) { pk = 'capsule'; const len = Math.hypot(...s.capsule[1].map((v, k) => v - s.capsule[0][k])); dim = [(s.r ?? .1) * 4, len / .8, (s.r ?? .1) * 4]; extra = s.blend ?? 0; }

    out[base] = Math.max(0, PRIM_KINDS.indexOf(pk)) / (PRIM_KINDS.length - 1);
    const slotNum = Number(s.material_slot_id ?? s.materialSlot ?? s.slot ?? 0);
    out[base + 1] = clamp01((Number.isFinite(slotNum) ? slotNum : 0) / (MAX_SLOTS - 1));
    out[base + 2] = (s.cut ? 1 : (s.extrude && (s.bevel ?? 0) > 0 ? 3 : (s.rigid ? 2 : 0))) / 3;
    const at = s.at || [0, 0, 0], rot = s.rot || [0, 0, 0];
    for (let k = 0; k < 3; k++) {
      out[base + 3 + k] = clamp01(at[k] / 4 + .5);
      out[base + 6 + k] = clamp01((dim[k] - .02) / 1.98);
      out[base + 9 + k] = clamp01(rot[k] / (Math.PI * 2) + .5);
    }
    out[base + 12] = clamp01(extra / .25);
    out[base + 13] = clamp01(taper);
  });

  return out;
}

function expandShapes(shapes) {
  return shapes.map(s => {
    if (typeof s.extrude === 'string') {
      const pts = EXTRUDE_PROFILES[s.extrude];
      if (!pts) throw new Error(`gs.models.assemble: unknown extrude profile '${s.extrude}' (try ${PROFILE_NAMES.join(', ')})`);
      return { ...s, extrude: pts };
    }
    return s;
  });
}

// A builder's materials: an array is by slot number, its first also the builder's main material (main); an object
// is by slot or part name, with main (the material that covers most of it, wherever it is used) and default (every part).
function resolveMaterialMap(materials) {
  if (!materials) return null;
  if (Array.isArray(materials)) {
    const out = {};
    materials.forEach((m, i) => { out[i] = resolveMat(m); });
    if (out[0]) out.main = out[0];
    return out;
  }
  if (typeof materials === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(materials)) out[k] = resolveMat(v);
    return out;
  }
  return null;
}

// Re-skins a builder's parts by name or slot, its main material, or all of them (default). Parts nobody named keep
// the builder's own material: a car's glass, tyres and lamps stay glass, rubber and lamps whatever its body becomes.
const _a = new Vector3(), _b = new Vector3(), _d = new Vector3();
function areaOf(g) {
  const P = g.attributes.position, I = g.index, n = I ? I.count : P.count; let a = 0;
  for (let i = 0; i < n; i += 3) {
    const i0 = I ? I.getX(i) : i, i1 = I ? I.getX(i + 1) : i + 1, i2 = I ? I.getX(i + 2) : i + 2;
    _a.fromBufferAttribute(P, i1).sub(_d.fromBufferAttribute(P, i0)); _b.fromBufferAttribute(P, i2).sub(_d);
    a += _a.cross(_b).length() / 2;
  }
  return a;
}
const withColours = new WeakMap();   // (a part with vertex colours, its wear, keeps them on its new material)
// a material that also takes the mesh's own colours (a copy, made once)
const coloured = mat => { if (mat.vertexColors) return mat; let c = withColours.get(mat); if (!c) { c = lookCopy(mat, mat.clone()); c.vertexColors = true; withColours.set(mat, c); } return c; };   // (its looks kept: lookCopy)
// two materials of one stuff, by their recipes (the woods are one: a builder's planks or bark are wood)
const WOODY = /^(wood|planks|bark|palm)$/;
const sameStuff = (a, b) => { const x = a?.userData?.recipe?.name, y = b?.userData?.recipe?.name; return typeof x === 'string' && typeof y === 'string' && WOODY.test(x) && WOODY.test(y); };
function applyReskin(root, matMap, more = null) {
  if (!matMap) return;
  const meshes = []; root.traverse(o => { if (o.isMesh && !Array.isArray(o.material)) meshes.push(o); });
  // the main material: a builder's body by its name (a vehicle's paint, doors and all), or else what covers most of it
  let main = null; const BODY = /^(paint|paint2|body|wall|hull|branches|wood|boards)$/, bodies = new Set(meshes.filter(m => BODY.test(m.name) || more?.test(m.name)).map(m => m.material));
  if (matMap.main && !bodies.size) {
    const by = new Map(); root.updateMatrixWorld(true);
    for (const m of meshes) { const s = new Vector3(); m.matrixWorld.decompose(_d, new Quaternion(), s); by.set(m.material, (by.get(m.material) || 0) + areaOf(m.geometry) * Math.abs(s.x * s.y)); }
    let most = -1; for (const [mat, a] of by) if (a > most) { most = a; main = mat; }
  }
  for (const m of meshes) {
    const key = m.userData.materialSlot ?? m.name;
    let mat = (key !== '' && key !== undefined ? matMap[key] : undefined) ?? (matMap.main && (bodies.size ? bodies.has(m.material) : m.material === main) ? matMap.main : undefined) ?? matMap.default;
    if (!mat) continue;
    if (mat === matMap.main && sameStuff(m.material, mat)) continue;   // (already of it: 'a wooden crate' keeps the crate's own planks)
    if (m.geometry.attributes.color) mat = coloured(mat);
    m.material = mat;
  }
}

const _box = new Box3(), _sz = new Vector3(), _ctr = new Vector3();
function normalizeRoot(root, { anchor = 'origin', targetSize }) {
  if (!(targetSize > 0) && anchor === 'origin') return;
  root.updateMatrixWorld(true);
  _box.setFromObject(root);
  if (_box.isEmpty()) return;
  if (targetSize > 0) {
    _box.getSize(_sz);
    const maxDim = Math.max(_sz.x, _sz.y, _sz.z);
    if (maxDim > 1e-6) {
      const k = targetSize / maxDim;
      for (const ch of root.children) {
        ch.position.multiplyScalar(k);
        ch.scale.multiplyScalar(k);
      }
      root.updateMatrixWorld(true);
      _box.setFromObject(root);
    }
  }
  if (anchor === 'bottom' || anchor === 'center') {
    _box.getCenter(_ctr);
    const dx = anchor === 'center' ? -_ctr.x : 0;
    const dy = anchor === 'bottom' ? -_box.min.y : -_ctr.y;
    const dz = anchor === 'center' ? -_ctr.z : 0;
    for (const ch of root.children) {
      ch.position.x += dx;
      ch.position.y += dy;
      ch.position.z += dz;
    }
  }
}

function sculptSeedScale(seed) {
  const s = Number(seed) || 0;
  if (!(s > 0)) return null;
  const f = (a, b) => { const v = Math.sin(s * a + b) * 43758.5453123; return v - Math.floor(v); };
  return [
    0.82 + f(12.9898, 78.233) * 0.42, // width variation (slender <-> chunky)
    0.86 + f(39.346, 11.135) * 0.32,  // height variation (stout <-> tall)
    0.86 + f(73.156, 53.719) * 0.30,  // depth/thickness variation
  ];
}

/**
 * Unified Option A + B + C 3D asset builder:
 * - Pass an `AssetSpec` combining Option A (`shapes` with `material_slot_id`, `rigid`, `extrude`),
 *   Option B (`materials` with recipe names, `[name, opts]`, or bounded blend graphs), and/or Option C
 *   (`domain` / `prop` / `weapon` / `vehicle` / `building` / `fort` / `creature` / `tree` + `kind`),
 *   optional recursive sub-`parts`, `wear`, `anchor` (`'origin'|'bottom'|'center'`), `targetSize`, and `points`.
 * - Or pass a raw 320-float tensor (`Float32Array`) directly from `gs.npu` / ONNX to decode and build it.
 */
export function assemble(spec, opts = {}, _depth = 0) {
  if (_depth > 4) throw new Error('gs.models.assemble: nested parts exceed max depth 4');
  if (ArrayBuffer.isView(spec) || Array.isArray(spec)) spec = decodeSpec(spec, opts);
  if (!spec || typeof spec !== 'object') throw new Error('gs.models.assemble: expected an AssetSpec object or Float32Array tensor');

  const merged = _depth === 0 && opts && Object.keys(opts).length ? { ...spec, ...opts } : spec;
  const domain = merged.domain || DOMAINS.find(d => d !== 'sculpt' && merged[d] !== undefined) || 'sculpt';
  const kind = merged.kind ?? merged[domain];
  const { seed = 0, blend = .08, res = 48, bounds, colour, color, wear: wr = false, anchor = 'origin', targetSize, name, parts, points } = merged;
  const domCol = colour ?? color;

  let root;
  // (a sculpt's textures repeat 4 times a metre of the shape as built, uvTile .25: a recipe's pattern is made for a
  // metre-wide tile, and on a sword or a hammer at 1 its runes, scales and stripes are each as big as the thing)
  if (domain === 'sculpt') {
    const shapes = Array.isArray(merged.shapes)
      ? expandShapes(merged.shapes)
      : typeof merged.shapes === 'function' ? merged.shapes : [];
    const built = (typeof shapes === 'function' || shapes.length)
      ? sculpt(shapes, { blend, res, bounds, colour: domCol, materials: merged.materials, wear: wr, group: true, name: name || 'asset', uvTile: merged.uvTile ?? .25, ...(merged.simplify ? { simplify: merged.simplify } : {}) })
      : new Group();
    if (built.isBufferGeometry) {
      root = new Group();
      root.name = name || 'asset';
      const rawMat = Array.isArray(merged.materials) ? merged.materials[0] : (merged.materials?.[0] ?? merged.materials?.default);
      const mesh = new Mesh(built, resolveMat(rawMat, !!built.attributes.color));
      mesh.name = '0';
      mesh.userData.materialSlot = 0;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      if (wr) wear(mesh, { split: false, shared: true, ...(typeof wr === 'object' ? wr : {}) });
      root.add(mesh);
      root.userData.slots = [0];
    } else root = built;
  } else {
    const matMap = resolveMaterialMap(merged.materials);
    const opt = { ...(merged.options || {}), seed, ...(domCol ? { colour: domCol } : {}) };
    // (no wear asked for: the builder's own ageing, as it comes; false: none)
    if (merged.wear !== undefined) opt.wear = domain === 'vehicle' && typeof wr === 'object' && wr ? Math.max(wr.edges ?? 0, wr.dirt ?? 0) : wr === true ? undefined : wr;
    if (matMap && (domain === 'building' || domain === 'fort') && matMap.main && !matMap.wall) matMap.wall = matMap.main;   // (their main material is the wall)
    if (domain === 'prop') root = prop(kind || 'crate', opt);
    else if (domain === 'weapon') root = weapon(kind || 'pistol', { ...opt, ...(merged.finish ? { finish: merged.finish } : {}), ...(merged.style ? { style: merged.style } : {}) });
    else if (domain === 'vehicle') root = vehicle(kind || 'car', opt);
    else if (domain === 'building') root = building({ style: kind || 'brick', ...opt, ...(matMap ? { materials: matMap } : {}) });
    else if (domain === 'fort') root = fort({ kind: kind || 'wall', ...opt, ...(matMap ? { materials: matMap } : {}) });
    else if (domain === 'creature') {   // (made of a stuff, 'a stone duck': a statue of one, the stuff all over it)
      root = creature({ like: kind || 'dog', ...opt, ...(matMap?.main ? { statue: true } : {}) });
      if (matMap?.main) { const mat = coloured(matMap.main); root.traverse(o => { if (o.isMesh && o.name.startsWith('creature')) o.material = Array.isArray(o.material) ? o.material.map(() => mat) : mat; }); }
    }
    else if (domain === 'tree') {   // (made of a stuff, 'a stone tree': a statue of one, its leaves the stuff's colour)
      root = tree(kind || 'oak', { ...opt, ...(matMap?.main?.userData?.recipe?.look?.colour && !domCol ? { colour: matMap.main.userData.recipe.look.colour } : {}) });
    }
    else throw new Error(`gs.models.assemble: unknown domain '${domain}' (try ${DOMAINS.join(', ')})`);
    // (a vehicle made of a stuff: its plates, iron and timbers too, 'a locomotive made of wood' not an iron one with a wooden cab)
    if (matMap && domain !== 'building' && domain !== 'fort') applyReskin(root, matMap, domain === 'vehicle' ? /^(plates|iron|steel|timber)$/ : null);
  }

  if (name) root.name = name;
  const own = new Set(root.children);   // (the sculpt's own meshes: what seeded variation stretches)
  if (Array.isArray(parts)) {
    for (const p of parts) {
      if (!p || typeof p !== 'object') continue;
      const child = assemble(p, {}, _depth + 1);
      if (p.as) child.name = p.as;
      if (p.at) child.position.set(...p.at);
      if (p.rot) child.rotation.set(...p.rot);
      if (p.scale !== undefined) {
        const sc = [].concat(p.scale);
        child.scale.set(sc[0], sc[1] ?? sc[0], sc[2] ?? sc[0]);
      }
      root.add(child);
    }
  }

  root.points = root.points || {};
  if (points && typeof points === 'object') {
    for (const [pname, pos] of Object.entries(points)) {
      if (!Array.isArray(pos) || pos.length < 3) continue;
      const pt = new Object3D();
      pt.name = pname;
      pt.position.set(pos[0], pos[1], pos[2]);
      root.add(pt);
      root.points[pname] = pt;
    }
  }

  // seeded variation of a sculpt's proportions: its meshes stretched, and the parts and points on it moved with them
  // (so a grip, a tip or a part placed on it stays where it was on the shape)
  const sv = domain === 'sculpt' && merged.vary !== false && !merged.freeform ? sculptSeedScale(seed) : null;
  if (sv) for (const ch of root.children) {
    ch.position.set(ch.position.x * sv[0], ch.position.y * sv[1], ch.position.z * sv[2]);
    if (own.has(ch)) ch.scale.set(ch.scale.x * sv[0], ch.scale.y * sv[1], ch.scale.z * sv[2]);
  }
  normalizeRoot(root, { anchor, targetSize });
  root.userData.assemble = { domain, kind: kind || null, seed, slots: root.userData.slots || [] };
  root.userData.assetSpec = spec;
  return root;
}

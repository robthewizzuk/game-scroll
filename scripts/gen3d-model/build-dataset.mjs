// Generates a paired multimodal dataset (Text + 2D Sketch + Seed -> 320-float ASSEMBLE_SCHEMA tensor)
// using the real Option A+B+C builders in src/kit/models/assemble.js.
// Usage: node scripts/gen3d-model/build-dataset.mjs [outDir] [count]
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Box3, ConeGeometry, CylinderGeometry, Group, Mesh, MeshBasicMaterial, SphereGeometry, Vector3 } from 'three';

if (!globalThis.ImageData) {
  globalThis.ImageData = class ImageData { constructor(d, w, h) { this.data = d; this.width = w; this.height = h; } };
}
if (!globalThis.document) {
  const mkCtx = () => ({
    fillStyle: '',
    createImageData: (cw, ch) => new globalThis.ImageData(new Uint8ClampedArray(cw * ch * 4), cw, ch),
    getImageData: (_x, _y, cw, ch) => new globalThis.ImageData(new Uint8ClampedArray(cw * ch * 4), cw, ch),
    putImageData() {}, fillRect() {}, clearRect() {}, drawImage() {},
    beginPath() {}, arc() {}, fill() {}, stroke() {}, moveTo() {}, lineTo() {}, closePath() {},
  });
  const mkEl = () => ({ width: 256, height: 256, style: {}, getContext: mkCtx, addEventListener() {}, removeEventListener() {} });
  globalThis.document = { createElement: mkEl, createElementNS: (_ns, _n) => mkEl() };
}

const { assemble, encodeSpec, decodeSpec, ASSEMBLE_SCHEMA } = await import('../../src/kit/models/assemble.js');
const { THINGS, THING_KINDS, thingSpec } = await import('../../src/kit/models/gen-things.js');
const { IN_DIM, IN_TEXT_DIM, IN_SKETCH_DIM, OUT_CONT_DIM, encodeInput, rasterizeStrokes, CAT_DEFS, SCULPT_KINDS, itemList } = await import('../../src/kit/models/gen-features.js');

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const OUT = resolve(process.argv[2] || join(ROOT, 'scripts/gen3d-model/data'));
const COUNT = Math.max(2000, parseInt(process.argv[3] || '48000', 10));
mkdirSync(OUT, { recursive: true });

// Deterministic Mulberry32 PRNG
function makeRng(seed = 1337) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rng = makeRng(20261122);
const pick = arr => arr[Math.floor(rng() * arr.length)];
const range = (a, b) => a + rng() * (b - a);
const chance = p => rng() < p;

const COLORS = [
  { words: ['crimson', 'red', 'scarlet', 'ruby'], hex: '#c82d2d', dark: '#5a1216' },
  { words: ['azure', 'blue', 'cobalt', 'sapphire'], hex: '#2872d8', dark: '#14306b' },
  { words: ['emerald', 'green', 'jade', 'viridian'], hex: '#2f8c58', dark: '#144228' },
  { words: ['golden', 'gold', 'gilded', 'amber', 'yellow'], hex: '#e2b84b', dark: '#6b4c14' },
  { words: ['cyan', 'ice', 'frost', 'aqua', 'mana'], hex: '#38d8f0', dark: '#164c6b' },
  { words: ['violet', 'purple', 'arcane', 'amethyst'], hex: '#9448e8', dark: '#391568' },
  { words: ['silver', 'steel', 'iron', 'chrome', 'white'], hex: '#bcc6d4', dark: '#48505c' },
  { words: ['obsidian', 'dark', 'black', 'shadow', 'ebony'], hex: '#242730', dark: '#101218' },
  { words: ['copper', 'bronze', 'orange', 'fiery', 'lava'], hex: '#d86a28', dark: '#622710' },
  { words: ['brown', 'oak', 'wooden', 'walnut'], hex: '#7a5230', dark: '#3e2715' },
  { words: ['sand', 'tan', 'desert', 'bone'], hex: '#d2bf94', dark: '#786848' },
];

const BIOMES = [
  { words: [], wear: false },
  { words: ['mossy', 'overgrown', 'moss'], wear: { edges: .35, dirt: .35, moss: .8, snow: 0 } },
  { words: ['snowy', 'snow-covered', 'winter', 'frosted'], wear: { edges: .25, dirt: .1, moss: 0, snow: .85 } },
  { words: ['rusted', 'rusty', 'weathered', 'old', 'ancient'], wear: { edges: .75, dirt: .65, moss: 0, snow: 0 } },
  { words: ['worn', 'battle-worn', 'scratched', 'aged'], wear: { edges: .6, dirt: .4, moss: 0, snow: 0 } },
];

const FINISHES = [
  { words: ['runic', 'rune', 'runes', 'glowing', 'magic', 'enchanted'], recipe: 'runes', glow: 2.0, secondary: 'metal' },
  { words: ['crystal', 'crystalline', 'ice', 'quartz'], recipe: 'crystal', glow: 0.35, secondary: 'stone' },
  { words: ['dragonscale', 'scaled', 'scale', 'scales', 'reptile'], recipe: 'scales', glow: 0, secondary: 'leather' },
  { words: ['striped', 'stripe', 'stripes', 'hazard', 'painted', 'warning'], recipe: 'stripes', glow: 0, secondary: 'metal' },
  { words: ['emblem', 'emblematic', 'royal', 'crested', 'heraldic'], recipe: 'emblem', glow: 0, secondary: 'brushed' },
  { words: ['metallic', 'metal', 'steel', 'iron', 'forged'], recipe: 'brushed', glow: 0, secondary: 'gunmetal' },
  { words: ['stone', 'carved', 'granite', 'rock'], recipe: 'stone', glow: 0, secondary: 'cobbles' },
  { words: ['wooden', 'wood', 'timber', 'carved wood'], recipe: 'wood', glow: 0, secondary: 'metal' },
  { words: ['brick', 'masonry'], recipe: 'brick', glow: 0, secondary: 'concrete' },
  { words: ['concrete', 'cement'], recipe: 'concrete', glow: 0, secondary: 'stone' },
  { words: ['rusty', 'corroded', 'rusted', 'rust'], recipe: 'rust', glow: 0, secondary: 'metal' },
];

function makeMaterialSlot(rec, colObj, glow = 0, useBlend = false, altRec = 'stone') {
  const col = colObj.hex, dark = colObj.dark;
  const base = { ...(glow > 0 ? { glow } : {}) };
  const props = rec === 'runes' ? { colour: '#2a2d36', rune: col }
    : rec === 'emblem' ? { colour: dark, emblem: col }
    : rec === 'stripes' ? { colour: col, stripe: '#f2e8cf' }
    : rec === 'crystal' ? { colour: col, deep: dark }
    : { colour: col, dark };
  if (useBlend) {
    return {
      heightBlend: [
        { recipe: rec, ...props },
        { recipe: altRec, colour: dark, dark },
        { fbm: Math.round(range(3, 8)) },
        0.18,
      ],
      bias: 0.02,
      ...base,
    };
  }
  return [rec, { ...props, ...base }];
}

// Rasterize a THREE.Object3D's vertices/triangles onto a centered 28x28 silhouette bitmap
const _box = new Box3(), _sz = new Vector3(), _ctr = new Vector3();
function projectTo28(obj, viewAxis = 'xy') {
  obj.updateMatrixWorld(true);
  _box.setFromObject(obj);
  const img = new Float32Array(784);
  if (_box.isEmpty()) return img;
  _box.getSize(_sz);
  _box.getCenter(_ctr);
  const ux = viewAxis === 'zy' ? _sz.z : _sz.x;
  const uy = viewAxis === 'xz' ? _sz.z : _sz.y;
  const span = Math.max(ux, uy, 1e-4);
  const scale = 22 / span;
  obj.traverse(m => {
    if (!m.isMesh || !m.geometry?.attributes?.position) return;
    const pos = m.geometry.attributes.position, idx = m.geometry.index;
    const mw = m.matrixWorld.elements;
    const tx = i => {
      const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
      const wx = mw[0] * x + mw[4] * y + mw[8] * z + mw[12];
      const wy = mw[1] * x + mw[5] * y + mw[9] * z + mw[13];
      const wz = mw[2] * x + mw[6] * y + mw[10] * z + mw[14];
      const px = ((viewAxis === 'zy' ? wz - _ctr.z : wx - _ctr.x) * scale) + 14;
      const py = (viewAxis === 'xz' ? (wz - _ctr.z) * scale : -(wy - _ctr.y) * scale) + 14;
      return [px, py];
    };
    const drawSeg = (a, b) => {
      const steps = Math.max(1, Math.min(18, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]))));
      for (let s = 0; s <= steps; s++) {
        const t = s / steps, x = a[0] + (b[0] - a[0]) * t, y = a[1] + (b[1] - a[1]) * t;
        const ix = Math.round(x), iy = Math.round(y);
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
          const xx = ix + dx, yy = iy + dy;
          if (xx >= 0 && xx < 28 && yy >= 0 && yy < 28) {
            const v = Math.max(0, 1 - Math.hypot(xx + .5 - x, yy + .5 - y) / 1.35);
            const k = yy * 28 + xx;
            if (v > img[k]) img[k] = v;
          }
        }
      }
    };
    if (idx) {
      const step = Math.max(3, Math.floor(idx.count / 900) * 3);
      for (let i = 0; i + 2 < idx.count; i += step) {
        const p0 = tx(idx.getX(i)), p1 = tx(idx.getX(i + 1)), p2 = tx(idx.getX(i + 2));
        drawSeg(p0, p1); drawSeg(p1, p2); drawSeg(p2, p0);
      }
    } else {
      const step = Math.max(3, Math.floor(pos.count / 900) * 3);
      for (let i = 0; i + 2 < pos.count; i += step) {
        const p0 = tx(i), p1 = tx(i + 1), p2 = tx(i + 2);
        drawSeg(p0, p1); drawSeg(p1, p2); drawSeg(p2, p0);
      }
    }
  });
  return img;
}

function toOutlineBitmap(src) {
  const edge = new Float32Array(784);
  for (let y = 0; y < 28; y++) {
    for (let x = 0; x < 28; x++) {
      if (src[y * 28 + x] < 0.25) continue;
      let isEdge = false;
      for (let dy = -1; dy <= 1 && !isEdge; dy++) {
        for (let dx = -1; dx <= 1 && !isEdge; dx++) {
          const nx = x + dx, ny = y + dy;
          if (nx < 0 || nx >= 28 || ny < 0 || ny >= 28 || src[ny * 28 + nx] < 0.2) isEdge = true;
        }
      }
      if (isEdge) edge[y * 28 + x] = 1.0;
    }
  }
  const out = new Float32Array(784);
  for (let y = 0; y < 28; y++) {
    for (let x = 0; x < 28; x++) {
      let v = edge[y * 28 + x];
      if (v < 1) {
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx, ny = y + dy;
          if (nx >= 0 && nx < 28 && ny >= 0 && ny < 28 && edge[ny * 28 + nx] > 0.5) {
            const w = (dx === 0 || dy === 0) ? 0.35 : 0.15;
            if (w > v) v = w;
          }
        }
      }
      out[y * 28 + x] = v;
    }
  }
  return out;
}

function jitterBitmap(src, strong = false) {
  const out = new Float32Array(784);
  const tr = strong ? 2.4 : 1.4, sc = strong ? 0.24 : 0.16, rotMax = strong ? 0.22 : 0.13;
  const dx = range(-tr, tr), dy = range(-tr, tr);
  const sx = range(1 - sc, 1 + sc), sy = range(1 - sc, 1 + sc);
  const ang = range(-rotMax, rotMax), ca = Math.cos(ang), sa = Math.sin(ang);
  for (let y = 0; y < 28; y++) {
    for (let x = 0; x < 28; x++) {
      const u = (x - 14 - dx) / sx, v = (y - 14 - dy) / sy;
      const rx = Math.round(u * ca - v * sa + 14), ry = Math.round(u * sa + v * ca + 14);
      if (rx >= 0 && rx < 28 && ry >= 0 && ry < 28) out[y * 28 + x] = src[ry * 28 + rx];
    }
  }
  return out;
}

const glowFor = fin => (fin.recipe === 'runes' ? 2.0 : fin.recipe === 'crystal' ? 0.35 : 0);

// 28 handcrafted multi-material Option A sculpt archetypes (5–11 overlapping, beveled/tapered primitives each).
// Every archetype index (0..27) is supervised on the neural network's `kind` prototype head -> exact CAD alignment.
const ARCHETYPES = [
  // 0: Fantasy Sword / Runeblade / Greatsword
  {
    key: 'sword',
    names: ['sword', 'blade', 'runeblade', 'broadsword', 'magic sword', 'greatsword'],
    defFinish: 'runes',
    view: 'xy',
    build(c1, c2, fin, wear) {
      return {
        domain: 'sculpt', anchor: 'bottom', targetSize: 1.5, wear,
        materials: [
          makeMaterialSlot(fin.recipe, c1, glowFor(fin), chance(0.28), fin.secondary),
          makeMaterialSlot('brushed', c2, 0, false),
          makeMaterialSlot('leather', COLORS[9], 0, false),
          makeMaterialSlot('crystal', c1, 0.35, false),
        ],
        shapes: [
          { extrude: 'blade', depth: 0.036, bevel: 0.008, taper: 0.65, at: [0, 0.24, 0], scale: [1.15, 1.18, 1], material_slot_id: 0 },
          { box: [0.022, 0.72, 0.044], at: [0, 0.60, 0], rigid: true, round: 0.006, material_slot_id: 1 },
          { box: [0.36, 0.046, 0.068], at: [0, 0.24, 0], rigid: true, round: 0.012, material_slot_id: 1 },
          { ball: 0.038, at: [0.18, 0.245, 0], rigid: true, material_slot_id: 1 },
          { ball: 0.038, at: [-0.18, 0.245, 0], rigid: true, material_slot_id: 1 },
          { cylinder: [0.028, 0.26], at: [0, 0.10, 0], rigid: true, material_slot_id: 2 },
          { cylinder: [0.036, 0.036], at: [0, 0.21, 0], rigid: true, material_slot_id: 1 },
          { ball: 0.052, at: [0, -0.04, 0], rigid: true, material_slot_id: 1 },
          { ball: 0.034, at: [0, 0.24, 0.03], rigid: true, material_slot_id: 3 },
        ],
      };
    },
  },
  // 1: Fantasy Dagger / Ritual Knife
  {
    key: 'dagger',
    names: ['dagger', 'knife', 'ritual dagger', 'crystal dagger', 'dirk', 'stiletto'],
    defFinish: 'crystal',
    view: 'xy',
    build(c1, c2, fin, wear) {
      return {
        domain: 'sculpt', anchor: 'bottom', targetSize: 0.82, wear,
        materials: [
          makeMaterialSlot(fin.recipe, c1, glowFor(fin), false),
          makeMaterialSlot('brushed', c2, 0, false),
          makeMaterialSlot('leather', COLORS[9], 0, false),
        ],
        shapes: [
          { extrude: 'dagger', depth: 0.028, bevel: 0.006, taper: 0.72, at: [0, 0.17, 0], scale: [0.98, 0.98, 1], material_slot_id: 0 },
          { box: [0.24, 0.038, 0.054], at: [0, 0.17, 0], rigid: true, round: 0.01, material_slot_id: 1 },
          { ball: 0.028, at: [0.12, 0.165, 0], rigid: true, material_slot_id: 1 },
          { ball: 0.028, at: [-0.12, 0.165, 0], rigid: true, material_slot_id: 1 },
          { cylinder: [0.022, 0.18], at: [0, 0.075, 0], rigid: true, material_slot_id: 2 },
          { ball: 0.038, at: [0, -0.02, 0], rigid: true, material_slot_id: 1 },
        ],
      };
    },
  },
  // 2: Double-Bladed Bearded Battle Axe / Halberd
  {
    key: 'axe',
    names: ['battle axe', 'halberd', 'war axe', 'cleaver', 'double axe'],
    defFinish: 'emblem',
    view: 'xy',
    build(c1, c2, fin, wear) {
      return {
        domain: 'sculpt', anchor: 'bottom', targetSize: 1.42, wear,
        materials: [
          makeMaterialSlot(fin.recipe, c1, glowFor(fin), chance(0.20), 'metal'),
          makeMaterialSlot('wood', COLORS[9], 0, false),
          makeMaterialSlot('brushed', c2, 0, false),
        ],
        shapes: [
          { cylinder: [0.03, 1.08], at: [0, 0.54, 0], rigid: true, material_slot_id: 1 },
          { cylinder: [0.044, 0.18], at: [0, 0.78, 0], rigid: true, material_slot_id: 2 },
          { extrude: 'axe', depth: 0.042, bevel: 0.01, taper: 0.55, at: [0, 0.55, 0], scale: [1.32, 1.15, 1], material_slot_id: 0 },
          { extrude: 'axe', depth: 0.042, bevel: 0.01, taper: 0.55, at: [0, 0.55, 0], scale: [1.32, 1.15, 1], rot: [0, Math.PI, 0], material_slot_id: 0 },
          { cone: [0.048, 0.18], at: [0, 0.96, 0], rigid: true, material_slot_id: 2 },
          { cylinder: [0.038, 0.07], at: [0, 0.24, 0], rigid: true, material_slot_id: 2 },
          { ball: 0.044, at: [0, 0.01, 0], rigid: true, material_slot_id: 2 },
        ],
      };
    },
  },
  // 3: Heraldic Heater / Kite Shield
  {
    key: 'shield',
    names: ['kite shield', 'heater shield', 'buckler', 'magic shield', 'paladin shield', 'royal shield'],
    defFinish: 'emblem',
    view: 'xy',
    build(c1, c2, fin, wear) {
      return {
        domain: 'sculpt', anchor: 'center', targetSize: 1.08, wear,
        materials: [
          makeMaterialSlot(fin.recipe, c1, glowFor(fin), chance(0.25), 'wood'),
          makeMaterialSlot('brushed', c2, 0, false),
          makeMaterialSlot('crystal', c1, 0.35, false),
        ],
        shapes: [
          { extrude: 'shield', depth: 0.052, bevel: 0.014, at: [0, 0, 0], scale: [1.18, 1.18, 1], material_slot_id: 0 },
          { box: [0.68, 0.052, 0.072], at: [0, 0.39, 0], rigid: true, round: 0.014, material_slot_id: 1 },
          { cylinder: [0.105, 0.045], at: [0, 0.04, 0.025], rot: [Math.PI / 2, 0, 0], rigid: true, material_slot_id: 1 },
          { ball: 0.058, at: [0, 0.04, 0.05], rigid: true, material_slot_id: 2 },
          { box: [0.045, 0.72, 0.068], at: [0, 0.0, 0], rigid: true, round: 0.008, material_slot_id: 1 },
          { box: [0.58, 0.045, 0.068], at: [0, 0.08, 0], rigid: true, round: 0.008, material_slot_id: 1 },
        ],
      };
    },
  },
  // 4: Faceted Crystal Cluster / Mana Spire
  {
    key: 'crystal',
    names: ['crystal', 'crystal cluster', 'ice crystal', 'mana crystal', 'quartz', 'crystal spire', 'spire'],
    defFinish: 'crystal',
    view: 'xy',
    build(c1, c2, fin, wear) {
      return {
        domain: 'sculpt', anchor: 'bottom', targetSize: 1.32, wear,
        materials: [
          makeMaterialSlot('crystal', c1, 0.35, false),
          makeMaterialSlot('stone', c2, 0, false),
        ],
        shapes: [
          { cylinder: [0.30, 0.16], at: [0, 0.08, 0], rigid: true, material_slot_id: 1 },
          { cylinder: [0.22, 0.12], at: [0.05, 0.14, 0.03], rigid: true, material_slot_id: 1 },
          { extrude: 'crystal', depth: 0.16, bevel: 0.02, taper: 0.55, at: [0, 0.08, 0], scale: [1.15, 1.42, 1], material_slot_id: 0 },
          { extrude: 'crystal', depth: 0.13, bevel: 0.016, taper: 0.52, at: [0.12, 0.06, 0.04], scale: [0.88, 1.02, 1], rot: [0.1, 0.22, -0.34], material_slot_id: 0 },
          { extrude: 'crystal', depth: 0.13, bevel: 0.016, taper: 0.52, at: [-0.12, 0.06, -0.04], scale: [0.85, 0.96, 1], rot: [-0.1, -0.22, 0.36], material_slot_id: 0 },
          { extrude: 'crystal', depth: 0.11, bevel: 0.014, taper: 0.50, at: [0.03, 0.05, -0.11], scale: [0.72, 0.78, 1], rot: [-0.32, 0.4, 0.08], material_slot_id: 0 },
          { extrude: 'crystal', depth: 0.11, bevel: 0.014, taper: 0.50, at: [-0.04, 0.05, 0.11], scale: [0.68, 0.72, 1], rot: [0.34, -0.3, -0.1], material_slot_id: 0 },
        ],
      };
    },
  },
  // 5: 360-degree Royal Crown / Tiara with 4 Symmetrical Crests & Jewels
  {
    key: 'crown',
    names: ['crown', 'king crown', 'royal crown', 'golden crown', 'circlet'],
    defFinish: 'emblem',
    view: 'xy',
    build(c1, c2, fin, wear) {
      return {
        domain: 'sculpt', anchor: 'bottom', targetSize: 0.58, wear,
        materials: [
          makeMaterialSlot('emblem', c1, 0, false),
          makeMaterialSlot('crystal', COLORS[0], 0.35, false),
          makeMaterialSlot('brushed', COLORS[3], 0, false),
        ],
        shapes: [
          { torus: [0.21, 0.036], at: [0, 0.04, 0], rigid: true, material_slot_id: 2 },
          { torus: [0.21, 0.022], at: [0, 0.095, 0], rigid: true, material_slot_id: 2 },
          { extrude: 'crest', depth: 0.026, bevel: 0.005, at: [0, 0.04, 0.20], scale: [0.82, 0.62, 1], material_slot_id: 0 },
          { extrude: 'crest', depth: 0.026, bevel: 0.005, at: [0, 0.04, -0.20], scale: [0.82, 0.62, 1], rot: [0, Math.PI, 0], material_slot_id: 0 },
          { extrude: 'crest', depth: 0.026, bevel: 0.005, at: [0.20, 0.04, 0], scale: [0.82, 0.62, 1], rot: [0, Math.PI / 2, 0], material_slot_id: 0 },
          { extrude: 'crest', depth: 0.026, bevel: 0.005, at: [-0.20, 0.04, 0], scale: [0.82, 0.62, 1], rot: [0, -Math.PI / 2, 0], material_slot_id: 0 },
          { ball: 0.032, at: [0, 0.075, 0.225], rigid: true, material_slot_id: 1 },
          { ball: 0.032, at: [0, 0.075, -0.225], rigid: true, material_slot_id: 1 },
          { ball: 0.032, at: [0.225, 0.075, 0], rigid: true, material_slot_id: 1 },
          { ball: 0.032, at: [-0.225, 0.075, 0], rigid: true, material_slot_id: 1 },
        ],
      };
    },
  },
  // 6: Runic Monolith / Obelisk / Altar
  {
    key: 'monolith',
    names: ['monolith', 'obelisk', 'rune stone', 'altar'],
    defFinish: 'runes',
    view: 'xy',
    build(c1, c2, fin, wear) {
      return {
        domain: 'sculpt', anchor: 'bottom', targetSize: 2.35, wear,
        materials: [
          makeMaterialSlot('runes', c1, 2.0, chance(0.22), 'stone'),
          makeMaterialSlot('stone', COLORS[6], 0, false),
          makeMaterialSlot('crystal', c1, 0.35, false),
        ],
        shapes: [
          { box: [0.78, 0.12, 0.78], at: [0, 0.06, 0], rigid: true, round: 0.02, material_slot_id: 1 },
          { box: [0.58, 0.14, 0.58], at: [0, 0.18, 0], rigid: true, round: 0.02, material_slot_id: 1 },
          { box: [0.40, 1.08, 0.28], at: [0, 0.74, 0], rigid: true, round: 0.028, material_slot_id: 0 },
          { box: [0.14, 0.58, 0.34], at: [-0.22, 0.48, 0], rigid: true, round: 0.02, material_slot_id: 1 },
          { box: [0.14, 0.58, 0.34], at: [0.22, 0.48, 0], rigid: true, round: 0.02, material_slot_id: 1 },
          { box: [0.46, 0.08, 0.34], at: [0, 1.24, 0], rigid: true, round: 0.015, material_slot_id: 1 },
          { extrude: 'crystal', depth: 0.15, bevel: 0.02, taper: 0.5, at: [0, 1.24, 0], scale: [0.85, 0.74, 1], material_slot_id: 2 },
        ],
      };
    },
  },
  // 7: Ancient Shrine Portal / Archway
  {
    key: 'portal',
    names: ['portal', 'shrine', 'shrine portal', 'stone portal', 'arch', 'stone arch', 'teleporter', 'warp gate'],
    defFinish: 'runes',
    view: 'xy',
    build(c1, c2, fin, wear) {
      return {
        domain: 'sculpt', anchor: 'bottom', targetSize: 2.65, wear,
        materials: [
          makeMaterialSlot('runes', c1, 2.0, chance(0.22), 'stone'),
          makeMaterialSlot('stone', COLORS[6], 0, false),
          makeMaterialSlot('crystal', c1, 0.35, false),
        ],
        shapes: [
          { box: [1.34, 0.12, 0.48], at: [0, 0.06, 0], rigid: true, round: 0.02, material_slot_id: 1 },
          { box: [0.32, 0.14, 0.36], at: [-0.40, 0.16, 0], rigid: true, round: 0.02, material_slot_id: 1 },
          { box: [0.32, 0.14, 0.36], at: [0.40, 0.16, 0], rigid: true, round: 0.02, material_slot_id: 1 },
          { box: [0.22, 0.88, 0.26], at: [-0.40, 0.64, 0], rigid: true, round: 0.02, material_slot_id: 1 },
          { box: [0.22, 0.88, 0.26], at: [0.40, 0.64, 0], rigid: true, round: 0.02, material_slot_id: 1 },
          { box: [0.32, 0.10, 0.34], at: [-0.40, 1.06, 0], rigid: true, round: 0.015, material_slot_id: 1 },
          { box: [0.32, 0.10, 0.34], at: [0.40, 1.06, 0], rigid: true, round: 0.015, material_slot_id: 1 },
          { box: [1.18, 0.22, 0.30], at: [0, 1.18, 0], rigid: true, round: 0.03, material_slot_id: 0 },
          { extrude: 'crystal', depth: 0.11, bevel: 0.016, taper: 0.45, at: [0, 1.24, 0], scale: [0.88, 0.68, 1], material_slot_id: 2 },
        ],
      };
    },
  },
  // 8: Winged Phoenix Emblem / Angelic Totem
  {
    key: 'wingtotem',
    names: ['winged emblem', 'wing', 'angel statue', 'winged crest', 'phoenix emblem'],
    defFinish: 'emblem',
    view: 'xy',
    build(c1, c2, fin, wear) {
      return {
        domain: 'sculpt', anchor: 'bottom', targetSize: 1.5, wear,
        materials: [
          makeMaterialSlot(fin.recipe, c1, glowFor(fin), false),
          makeMaterialSlot('brushed', c2, 0, false),
          makeMaterialSlot('crystal', c1, 0.35, false),
        ],
        shapes: [
          { cylinder: [0.22, 0.10], at: [0, 0.05, 0], rigid: true, material_slot_id: 1 },
          { cylinder: [0.14, 0.08], at: [0, 0.13, 0], rigid: true, material_slot_id: 1 },
          { cylinder: [0.075, 0.56], at: [0, 0.42, 0], rigid: true, material_slot_id: 1 },
          { ball: 0.11, at: [0, 0.72, 0], rigid: true, material_slot_id: 2 },
          { torus: [0.17, 0.022], at: [0, 0.72, 0], rot: [Math.PI / 2, 0, 0], rigid: true, material_slot_id: 1 },
          { extrude: 'wing', depth: 0.035, bevel: 0.008, taper: 0.35, at: [0.05, 0.44, 0], scale: [0.95, 0.95, 1], material_slot_id: 0 },
          { extrude: 'wing', depth: 0.035, bevel: 0.008, taper: 0.35, at: [-0.05, 0.44, 0], scale: [0.95, 0.95, 1], rot: [0, Math.PI, 0], material_slot_id: 0 },
          { extrude: 'crest', depth: 0.03, bevel: 0.006, at: [0, 0.80, 0], scale: [0.55, 0.48, 1], material_slot_id: 0 },
        ],
      };
    },
  },
  // 9: Stylized Fantasy Mushroom Cluster
  {
    key: 'mushroom',
    names: ['mushroom', 'magic mushroom', 'toadstool', 'glowing mushroom', 'fungus'],
    defFinish: 'scales',
    view: 'xy',
    build(c1, c2, fin, wear) {
      return {
        domain: 'sculpt', anchor: 'bottom', targetSize: 0.95, wear,
        materials: [
          makeMaterialSlot(fin.recipe, c1, glowFor(fin), false),
          makeMaterialSlot('fabric', c2, 0, false),
          makeMaterialSlot('stone', COLORS[9], 0, false),
        ],
        shapes: [
          { cylinder: [0.088, 0.46], at: [0, 0.23, 0], material_slot_id: 1 },
          { torus: [0.11, 0.028], at: [0, 0.35, 0], rigid: true, material_slot_id: 1 },
          { ball: 0.32, at: [0, 0.45, 0], material_slot_id: 0 },
          { box: [0.80, 0.34, 0.80], at: [0, 0.21, 0], cut: true, material_slot_id: 0 },
          { cylinder: [0.045, 0.22], at: [0.22, 0.11, 0.10], rigid: true, material_slot_id: 1 },
          { ball: 0.12, at: [0.22, 0.22, 0.10], rigid: true, material_slot_id: 0 },
          { cylinder: [0.036, 0.17], at: [-0.19, 0.085, 0.12], rigid: true, material_slot_id: 1 },
          { ball: 0.095, at: [-0.19, 0.17, 0.12], rigid: true, material_slot_id: 0 },
        ],
      };
    },
  },
  // 10: Heavy Beveled Warhammer / Mjolnir
  {
    key: 'hammer',
    names: ['hammer', 'warhammer', 'mallet', 'maul', 'mjolnir'],
    defFinish: 'runes',
    view: 'xy',
    build(c1, c2, fin, wear) {
      return {
        domain: 'sculpt', anchor: 'bottom', targetSize: 1.30, wear,
        materials: [
          makeMaterialSlot(fin.recipe, c1, glowFor(fin), false),
          makeMaterialSlot('wood', COLORS[9], 0, false),
          makeMaterialSlot('brushed', c2, 0, false),
        ],
        shapes: [
          { cylinder: [0.034, 0.92], at: [0, 0.46, 0], rigid: true, material_slot_id: 1 },
          { cylinder: [0.044, 0.09], at: [0, 0.66, 0], rigid: true, material_slot_id: 2 },
          { box: [0.46, 0.24, 0.24], at: [0, 0.82, 0], rigid: true, round: 0.03, material_slot_id: 0 },
          { box: [0.07, 0.28, 0.28], at: [0.24, 0.82, 0], rigid: true, round: 0.02, material_slot_id: 2 },
          { box: [0.07, 0.28, 0.28], at: [-0.24, 0.82, 0], rigid: true, round: 0.02, material_slot_id: 2 },
          { box: [0.10, 0.27, 0.27], at: [0, 0.82, 0], rigid: true, round: 0.015, material_slot_id: 2 },
          { cone: [0.055, 0.12], at: [0, 0.93, 0], rigid: true, material_slot_id: 2 },
          { ball: 0.052, at: [0, 0.02, 0], rigid: true, material_slot_id: 2 },
        ],
      };
    },
  },
  // 11: Wizard Staff / Arcane Scepter / Wand
  {
    key: 'staff',
    names: ['wizard staff', 'magic staff', 'arcane staff', 'scepter'],
    defFinish: 'runes',
    view: 'xy',
    build(c1, c2, fin, wear) {
      return {
        domain: 'sculpt', anchor: 'bottom', targetSize: 1.75, wear,
        materials: [
          makeMaterialSlot('crystal', c1, 0.35, false),
          makeMaterialSlot('wood', COLORS[9], 0, false),
          makeMaterialSlot('emblem', COLORS[3], 0, false),
        ],
        shapes: [
          { cylinder: [0.026, 1.32], at: [0, 0.66, 0], rigid: true, material_slot_id: 1 },
          { cylinder: [0.042, 0.10], at: [0, 1.28, 0], rigid: true, material_slot_id: 2 },
          { torus: [0.16, 0.024], at: [0, 1.46, 0], rot: [Math.PI / 2, 0, 0], rigid: true, material_slot_id: 2 },
          { torus: [0.11, 0.018], at: [0, 1.46, 0], rot: [Math.PI / 2, Math.PI / 2, 0], rigid: true, material_slot_id: 2 },
          { extrude: 'crystal', depth: 0.09, bevel: 0.016, taper: 0.45, at: [0, 1.34, 0], scale: [0.68, 0.42, 1], material_slot_id: 0 },
          { cylinder: [0.036, 0.12], at: [0, 0.56, 0], rigid: true, material_slot_id: 2 },
          { cone: [0.036, 0.10], at: [0, 0.0, 0], rot: [Math.PI, 0, 0], rigid: true, material_slot_id: 2 },
        ],
      };
    },
  },
  // 12: Sea Trident / Pitchfork
  {
    key: 'trident',
    names: ['trident', 'sea trident', 'pitchfork', 'royal trident'],
    defFinish: 'brushed',
    view: 'xy',
    build(c1, c2, fin, wear) {
      return {
        domain: 'sculpt', anchor: 'bottom', targetSize: 1.80, wear,
        materials: [
          makeMaterialSlot(fin.recipe, c1, glowFor(fin), false),
          makeMaterialSlot('brushed', c2, 0, false),
        ],
        shapes: [
          { cylinder: [0.026, 1.25], at: [0, 0.62, 0], rigid: true, material_slot_id: 1 },
          { box: [0.42, 0.055, 0.06], at: [0, 1.24, 0], rigid: true, round: 0.016, material_slot_id: 0 },
          { extrude: 'blade', depth: 0.03, bevel: 0.007, taper: 0.65, at: [0, 1.24, 0], scale: [0.85, 0.56, 1], material_slot_id: 0 },
          { extrude: 'dagger', depth: 0.026, bevel: 0.006, taper: 0.6, at: [0.18, 1.25, 0], scale: [0.65, 0.56, 1], rot: [0, 0, -0.08], material_slot_id: 0 },
          { extrude: 'dagger', depth: 0.026, bevel: 0.006, taper: 0.6, at: [-0.18, 1.25, 0], scale: [0.65, 0.56, 1], rot: [0, 0, 0.08], material_slot_id: 0 },
          { ball: 0.044, at: [0, 0.01, 0], rigid: true, material_slot_id: 0 },
        ],
      };
    },
  },
  // 13: Royal Chalice / Goblet / Trophy
  {
    key: 'chalice',
    names: ['chalice', 'goblet', 'grail', 'holy grail'],
    defFinish: 'emblem',
    view: 'xy',
    build(c1, c2, fin, wear) {
      return {
        domain: 'sculpt', anchor: 'bottom', targetSize: 0.55, wear,
        materials: [
          makeMaterialSlot(fin.recipe, c1, glowFor(fin), false),
          makeMaterialSlot('brushed', COLORS[3], 0, false),
          makeMaterialSlot('crystal', COLORS[0], 0.35, false),
        ],
        shapes: [
          { cylinder: [0.16, 0.04], at: [0, 0.02, 0], rigid: true, material_slot_id: 1 },
          { cone: [0.13, 0.08], at: [0, 0.03, 0], rigid: true, material_slot_id: 1 },
          { cylinder: [0.032, 0.22], at: [0, 0.18, 0], rigid: true, material_slot_id: 1 },
          { ball: 0.055, at: [0, 0.18, 0], rigid: true, material_slot_id: 0 },
          { cylinder: [0.17, 0.22], at: [0, 0.38, 0], rigid: true, material_slot_id: 0 },
          { torus: [0.17, 0.024], at: [0, 0.49, 0], rigid: true, material_slot_id: 1 },
          { ball: 0.034, at: [0, 0.38, 0.165], rigid: true, material_slot_id: 2 },
        ],
      };
    },
  },
  // 14: Magic Potion Flask / Elixir Bottle
  {
    key: 'potion',
    names: ['potion', 'potion bottle', 'flask', 'elixir', 'magic bottle'],
    defFinish: 'crystal',
    view: 'xy',
    build(c1, c2, fin, wear) {
      return {
        domain: 'sculpt', anchor: 'bottom', targetSize: 0.48, wear,
        materials: [
          makeMaterialSlot('crystal', c1, 0.35, false),
          makeMaterialSlot('wood', COLORS[9], 0, false),
          makeMaterialSlot('brushed', COLORS[3], 0, false),
        ],
        shapes: [
          { cylinder: [0.14, 0.05], at: [0, 0.025, 0], rigid: true, material_slot_id: 2 },
          { ball: 0.19, at: [0, 0.20, 0], rigid: true, material_slot_id: 0 },
          { torus: [0.19, 0.02], at: [0, 0.20, 0], rigid: true, material_slot_id: 2 },
          { cylinder: [0.062, 0.14], at: [0, 0.42, 0], rigid: true, material_slot_id: 0 },
          { torus: [0.075, 0.02], at: [0, 0.48, 0], rigid: true, material_slot_id: 2 },
          { cylinder: [0.052, 0.09], at: [0, 0.52, 0], rigid: true, material_slot_id: 1 },
        ],
      };
    },
  },
  // 15: Fantasy Street / Hanging Lantern
  {
    key: 'lantern',
    names: ['lantern', 'magic lantern', 'brazier', 'hanging lantern', 'lamp lantern'],
    defFinish: 'brushed',
    view: 'xy',
    build(c1, c2, fin, wear) {
      return {
        domain: 'sculpt', anchor: 'bottom', targetSize: 0.65, wear,
        materials: [
          { surface: { col: c1.hex, emit: c1.hex, rough: 0.28, metal: 0 }, glow: 1.9 },
          makeMaterialSlot('gunmetal', COLORS[7], 0, false),
          makeMaterialSlot('brushed', c2, 0, false),
        ],
        shapes: [
          { box: [0.28, 0.06, 0.28], at: [0, 0.03, 0], rigid: true, round: 0.015, material_slot_id: 1 },
          { cylinder: [0.10, 0.26], at: [0, 0.19, 0], rigid: true, material_slot_id: 0 },
          { box: [0.026, 0.28, 0.026], at: [0.11, 0.19, 0.11], rigid: true, material_slot_id: 1 },
          { box: [0.026, 0.28, 0.026], at: [-0.11, 0.19, 0.11], rigid: true, material_slot_id: 1 },
          { box: [0.026, 0.28, 0.026], at: [0.11, 0.19, -0.11], rigid: true, material_slot_id: 1 },
          { box: [0.026, 0.28, 0.026], at: [-0.11, 0.19, -0.11], rigid: true, material_slot_id: 1 },
          { cone: [0.22, 0.16], at: [0, 0.32, 0], rigid: true, material_slot_id: 1 },
          { torus: [0.065, 0.016], at: [0, 0.52, 0], rot: [Math.PI / 2, 0, 0], rigid: true, material_slot_id: 2 },
        ],
      };
    },
  },
  // 16: Bubbling Witch Cauldron / Kettle
  {
    key: 'cauldron',
    names: ['cauldron', 'witch cauldron', 'magic pot', 'pot'],
    defFinish: 'gunmetal',
    view: 'xy',
    build(c1, c2, fin, wear) {
      return {
        domain: 'sculpt', anchor: 'bottom', targetSize: 0.95, wear,
        materials: [
          { surface: { col: c1.hex, emit: c1.hex, rough: 0.25, metal: 0 }, glow: 1.8 },
          makeMaterialSlot('gunmetal', COLORS[7], 0, false),
          makeMaterialSlot('brushed', c2, 0, false),
        ],
        shapes: [
          { ball: 0.31, at: [0, 0.31, 0], rigid: true, material_slot_id: 1 },
          { torus: [0.26, 0.044], at: [0, 0.53, 0], rigid: true, material_slot_id: 1 },
          { cylinder: [0.24, 0.07], at: [0, 0.56, 0], rigid: true, material_slot_id: 0 },
          { ball: 0.072, at: [0.08, 0.62, 0.05], rigid: true, material_slot_id: 0 },
          { ball: 0.055, at: [-0.09, 0.61, -0.04], rigid: true, material_slot_id: 0 },
          { ball: 0.042, at: [0.01, 0.64, -0.08], rigid: true, material_slot_id: 0 },
          { torus: [0.075, 0.018], at: [0.32, 0.39, 0], rot: [Math.PI / 2, 0, 0], rigid: true, material_slot_id: 2 },
          { torus: [0.075, 0.018], at: [-0.32, 0.39, 0], rot: [Math.PI / 2, 0, 0], rigid: true, material_slot_id: 2 },
          { cylinder: [0.05, 0.14], at: [0.17, 0.07, 0.12], rigid: true, material_slot_id: 1 },
          { cylinder: [0.05, 0.14], at: [-0.17, 0.07, 0.12], rigid: true, material_slot_id: 1 },
          { cylinder: [0.05, 0.14], at: [0, 0.07, -0.19], rigid: true, material_slot_id: 1 },
        ],
      };
    },
  },
  // 17: Ornate Hourglass / Sandglass
  {
    key: 'hourglass',
    names: ['hourglass', 'sandglass', 'timer', 'magic hourglass'],
    defFinish: 'emblem',
    view: 'xy',
    build(c1, c2, fin, wear) {
      return {
        domain: 'sculpt', anchor: 'bottom', targetSize: 0.62, wear,
        materials: [
          makeMaterialSlot('crystal', c1, 0.35, false),
          makeMaterialSlot('emblem', COLORS[3], 0, false),
          makeMaterialSlot('wood', COLORS[9], 0, false),
        ],
        shapes: [
          { cylinder: [0.22, 0.05], at: [0, 0.025, 0], rigid: true, material_slot_id: 2 },
          { cylinder: [0.22, 0.05], at: [0, 0.585, 0], rigid: true, material_slot_id: 2 },
          { cone: [0.15, 0.26], at: [0, 0.05, 0], rigid: true, material_slot_id: 0 },
          { cone: [0.15, 0.26], at: [0, 0.56, 0], rot: [Math.PI, 0, 0], rigid: true, material_slot_id: 0 },
          { cylinder: [0.018, 0.54], at: [0.18, 0.305, 0], rigid: true, material_slot_id: 1 },
          { cylinder: [0.018, 0.54], at: [-0.09, 0.305, 0.156], rigid: true, material_slot_id: 1 },
          { cylinder: [0.018, 0.54], at: [-0.09, 0.305, -0.156], rigid: true, material_slot_id: 1 },
          { torus: [0.22, 0.018], at: [0, 0.05, 0], rigid: true, material_slot_id: 1 },
          { torus: [0.22, 0.018], at: [0, 0.56, 0], rigid: true, material_slot_id: 1 },
        ],
      };
    },
  },
  // 18: Ornate Skeleton Key / Dungeon Key
  {
    key: 'key',
    names: ['key', 'skeleton key', 'golden key', 'dungeon key', 'magic key'],
    defFinish: 'emblem',
    view: 'xy',
    build(c1, c2, fin, wear) {
      return {
        domain: 'sculpt', anchor: 'bottom', targetSize: 0.72, wear,
        materials: [
          makeMaterialSlot(fin.recipe, c1, glowFor(fin), false),
          makeMaterialSlot('brushed', c2, 0, false),
          makeMaterialSlot('crystal', c1, 0.35, false),
        ],
        shapes: [
          { torus: [0.14, 0.028], at: [0, 0.62, 0], rot: [Math.PI / 2, 0, 0], rigid: true, material_slot_id: 0 },
          { box: [0.26, 0.024, 0.024], at: [0, 0.62, 0], rigid: true, round: 0.006, material_slot_id: 0 },
          { ball: 0.052, at: [0, 0.62, 0], rigid: true, material_slot_id: 2 },
          { cylinder: [0.028, 0.52], at: [0, 0.24, 0], rigid: true, material_slot_id: 0 },
          { torus: [0.045, 0.018], at: [0, 0.45, 0], rigid: true, material_slot_id: 1 },
          { box: [0.16, 0.052, 0.036], at: [0.09, 0.12, 0], rigid: true, round: 0.008, material_slot_id: 0 },
          { box: [0.12, 0.044, 0.036], at: [0.07, 0.04, 0], rigid: true, round: 0.008, material_slot_id: 1 },
        ],
      };
    },
  },
  // 19: Knight Helmet / Paladin Helm
  {
    key: 'helm',
    names: ['helmet', 'knight helm', 'paladin helm', 'helm', 'armor helmet'],
    defFinish: 'brushed',
    view: 'xy',
    build(c1, c2, fin, wear) {
      return {
        domain: 'sculpt', anchor: 'bottom', targetSize: 0.55, wear,
        materials: [
          makeMaterialSlot(fin.recipe, c1, glowFor(fin), false),
          makeMaterialSlot('gunmetal', COLORS[7], 0, false),
          makeMaterialSlot('emblem', COLORS[3], 0, false),
        ],
        shapes: [
          { cylinder: [0.21, 0.24], at: [0, 0.14, 0], rigid: true, material_slot_id: 0 },
          { ball: 0.21, at: [0, 0.26, 0], rigid: true, material_slot_id: 0 },
          { torus: [0.215, 0.024], at: [0, 0.26, 0], rigid: true, material_slot_id: 2 },
          { box: [0.28, 0.036, 0.045], at: [0, 0.21, 0.20], rigid: true, round: 0.008, material_slot_id: 1 },
          { box: [0.038, 0.19, 0.045], at: [0, 0.16, 0.21], rigid: true, round: 0.008, material_slot_id: 2 },
          { extrude: 'fin', depth: 0.032, bevel: 0.007, at: [0, 0.37, 0], rot: [0, Math.PI / 2, 0], scale: [0.78, 0.56, 1], material_slot_id: 2 },
        ],
      };
    },
  },
  // 20: Temple / Church Bell
  {
    key: 'bell',
    names: ['bell', 'church bell', 'temple bell', 'golden bell'],
    defFinish: 'emblem',
    view: 'xy',
    build(c1, c2, fin, wear) {
      return {
        domain: 'sculpt', anchor: 'bottom', targetSize: 0.85, wear,
        materials: [
          makeMaterialSlot(fin.recipe, c1, glowFor(fin), false),
          makeMaterialSlot('wood', COLORS[9], 0, false),
          makeMaterialSlot('brushed', c2, 0, false),
        ],
        shapes: [
          { cone: [0.28, 0.44], at: [0, 0.04, 0], rigid: true, material_slot_id: 0 },
          { ball: 0.16, at: [0, 0.36, 0], rigid: true, material_slot_id: 0 },
          { torus: [0.28, 0.032], at: [0, 0.05, 0], rigid: true, material_slot_id: 2 },
          { ball: 0.068, at: [0, 0.05, 0], rigid: true, material_slot_id: 2 },
          { box: [0.44, 0.09, 0.12], at: [0, 0.54, 0], rigid: true, round: 0.02, material_slot_id: 1 },
          { torus: [0.06, 0.018], at: [0, 0.49, 0], rot: [Math.PI / 2, 0, 0], rigid: true, material_slot_id: 2 },
        ],
      };
    },
  },
  // 21: Heavy Naval Ship Anchor
  {
    key: 'anchor',
    names: ['anchor', 'ship anchor', 'naval anchor', 'iron anchor'],
    defFinish: 'rust',
    view: 'xy',
    build(c1, c2, fin, wear) {
      return {
        domain: 'sculpt', anchor: 'bottom', targetSize: 1.35, wear,
        materials: [
          makeMaterialSlot(fin.recipe, c1, glowFor(fin), false),
          makeMaterialSlot('wood', COLORS[9], 0, false),
        ],
        shapes: [
          { torus: [0.11, 0.026], at: [0, 0.96, 0], rot: [Math.PI / 2, 0, 0], rigid: true, material_slot_id: 0 },
          { cylinder: [0.044, 0.80], at: [0, 0.48, 0], rigid: true, material_slot_id: 0 },
          { box: [0.62, 0.085, 0.085], at: [0, 0.78, 0], rigid: true, round: 0.018, material_slot_id: 1 },
          { ball: 0.085, at: [0, 0.08, 0], rigid: true, material_slot_id: 0 },
          { extrude: 'fin', depth: 0.06, bevel: 0.014, at: [0.04, 0.06, 0], scale: [1.25, 0.92, 1], material_slot_id: 0 },
          { extrude: 'fin', depth: 0.06, bevel: 0.014, at: [-0.04, 0.06, 0], scale: [1.25, 0.92, 1], rot: [0, Math.PI, 0], material_slot_id: 0 },
        ],
      };
    },
  },
  // 22: Retro Rocket / Spaceship / Starship
  {
    key: 'rocket',
    names: ['rocket', 'spaceship', 'starship', 'shuttle', 'space rocket'],
    defFinish: 'stripes',
    view: 'xy',
    build(c1, c2, fin, wear) {
      return {
        domain: 'sculpt', anchor: 'bottom', targetSize: 2.2, wear,
        materials: [
          makeMaterialSlot(fin.recipe, c1, glowFor(fin), false),
          makeMaterialSlot('brushed', c2, 0, false),
          makeMaterialSlot('crystal', COLORS[4], 0.35, false),
        ],
        shapes: [
          { cylinder: [0.22, 0.92], at: [0, 0.62, 0], rigid: true, material_slot_id: 0 },
          { cone: [0.22, 0.44], at: [0, 1.08, 0], rigid: true, material_slot_id: 1 },
          { cone: [0.16, 0.22], at: [0, 0.02, 0], rigid: true, material_slot_id: 1 },
          { extrude: 'fin', depth: 0.036, bevel: 0.008, at: [0.18, 0.08, 0], scale: [0.95, 0.95, 1], material_slot_id: 1 },
          { extrude: 'fin', depth: 0.036, bevel: 0.008, at: [-0.09, 0.08, 0.16], rot: [0, -2.094, 0], scale: [0.95, 0.95, 1], material_slot_id: 1 },
          { extrude: 'fin', depth: 0.036, bevel: 0.008, at: [-0.09, 0.08, -0.16], rot: [0, 2.094, 0], scale: [0.95, 0.95, 1], material_slot_id: 1 },
          { torus: [0.09, 0.022], at: [0, 0.78, 0.21], rot: [Math.PI / 2, 0, 0], rigid: true, material_slot_id: 1 },
          { ball: 0.075, at: [0, 0.78, 0.19], rigid: true, material_slot_id: 2 },
        ],
      };
    },
  },
  // 23: Armored Golem / Robot / Mech
  {
    key: 'golem',
    names: ['golem', 'robot', 'mech', 'automaton', 'stone golem', 'iron golem'],
    defFinish: 'stone',
    view: 'xy',
    build(c1, c2, fin, wear) {
      return {
        domain: 'sculpt', anchor: 'bottom', targetSize: 2.1, wear,
        materials: [
          makeMaterialSlot(fin.recipe, c1, glowFor(fin), false),
          makeMaterialSlot('gunmetal', c2, 0, false),
          makeMaterialSlot('runes', c1, 2.0, false),
        ],
        shapes: [
          { box: [0.22, 0.48, 0.22], at: [-0.18, 0.24, 0], rigid: true, round: 0.03, material_slot_id: 0 },
          { box: [0.22, 0.48, 0.22], at: [0.18, 0.24, 0], rigid: true, round: 0.03, material_slot_id: 0 },
          { box: [0.64, 0.56, 0.36], at: [0, 0.74, 0], rigid: true, round: 0.04, material_slot_id: 0 },
          { ball: 0.11, at: [0, 0.78, 0.16], rigid: true, material_slot_id: 2 },
          { box: [0.28, 0.24, 0.26], at: [0, 1.14, 0], rigid: true, round: 0.035, material_slot_id: 1 },
          { ball: 0.15, at: [-0.42, 0.92, 0], rigid: true, material_slot_id: 1 },
          { ball: 0.15, at: [0.42, 0.92, 0], rigid: true, material_slot_id: 1 },
          { box: [0.18, 0.52, 0.18], at: [-0.46, 0.58, 0], rigid: true, round: 0.03, material_slot_id: 0 },
          { box: [0.18, 0.52, 0.18], at: [0.46, 0.58, 0], rigid: true, round: 0.03, material_slot_id: 0 },
        ],
      };
    },
  },
  // 24: Classical Temple Pillar / Column
  {
    key: 'pillar',
    names: ['pillar', 'column', 'roman column', 'temple pillar', 'stone pillar', 'ruin column'],
    defFinish: 'stone',
    view: 'xy',
    build(c1, c2, fin, wear) {
      return {
        domain: 'sculpt', anchor: 'bottom', targetSize: 2.8, wear,
        materials: [
          makeMaterialSlot(fin.recipe, c1, glowFor(fin), false),
          makeMaterialSlot('stone', COLORS[10], 0, false),
        ],
        shapes: [
          { box: [0.68, 0.14, 0.68], at: [0, 0.07, 0], rigid: true, round: 0.02, material_slot_id: 1 },
          { torus: [0.25, 0.048], at: [0, 0.17, 0], rigid: true, material_slot_id: 1 },
          { cylinder: [0.22, 1.48], at: [0, 0.92, 0], rigid: true, material_slot_id: 0 },
          { torus: [0.24, 0.036], at: [0, 1.62, 0], rigid: true, material_slot_id: 1 },
          { box: [0.56, 0.14, 0.56], at: [0, 1.72, 0], rigid: true, round: 0.025, material_slot_id: 1 },
          { box: [0.68, 0.10, 0.68], at: [0, 1.82, 0], rigid: true, round: 0.018, material_slot_id: 0 },
        ],
      };
    },
  },
  // 25: Carved Gravestone / Tombstone
  {
    key: 'gravestone',
    names: ['gravestone', 'tombstone', 'headstone', 'memorial', 'grave'],
    defFinish: 'stone',
    view: 'xy',
    build(c1, c2, fin, wear) {
      return {
        domain: 'sculpt', anchor: 'bottom', targetSize: 1.25, wear,
        materials: [
          makeMaterialSlot(fin.recipe, c1, glowFor(fin), false),
          makeMaterialSlot('cobbles', COLORS[6], 0, false),
          makeMaterialSlot('runes', c1, 2.0, false),
        ],
        shapes: [
          { box: [0.76, 0.12, 0.42], at: [0, 0.06, 0], rigid: true, round: 0.02, material_slot_id: 1 },
          { box: [0.56, 0.72, 0.18], at: [0, 0.46, 0], rigid: true, round: 0.035, material_slot_id: 0 },
          { cylinder: [0.27, 0.18], at: [0, 0.80, 0], rot: [Math.PI / 2, 0, 0], rigid: true, material_slot_id: 0 },
          { box: [0.34, 0.42, 0.04], at: [0, 0.52, 0.09], rigid: true, round: 0.008, material_slot_id: 2 },
          { extrude: 'crest', depth: 0.05, bevel: 0.01, at: [0, 0.96, 0], scale: [0.65, 0.52, 1], material_slot_id: 1 },
        ],
      };
    },
  },
  // 26: Cozy Campfire / Bonfire Pit
  {
    key: 'campfire',
    names: ['campfire', 'bonfire', 'firepit', 'hearth', 'camp fire'],
    defFinish: 'runes',
    view: 'xy',
    build(c1, c2, fin, wear) {
      return {
        domain: 'sculpt', anchor: 'bottom', targetSize: 1.15, wear,
        materials: [
          { surface: { col: '#ff9a24', emit: '#ff5e12', rough: 0.25, metal: 0 }, glow: 2.2 },
          makeMaterialSlot('wood', COLORS[9], 0, false),
          makeMaterialSlot('stone', COLORS[6], 0, false),
        ],
        shapes: [
          { ball: 0.11, at: [0.34, 0.08, 0], rigid: true, material_slot_id: 2 },
          { ball: 0.11, at: [-0.34, 0.08, 0], rigid: true, material_slot_id: 2 },
          { ball: 0.11, at: [0.17, 0.08, 0.29], rigid: true, material_slot_id: 2 },
          { ball: 0.11, at: [-0.17, 0.08, 0.29], rigid: true, material_slot_id: 2 },
          { ball: 0.11, at: [0.17, 0.08, -0.29], rigid: true, material_slot_id: 2 },
          { ball: 0.11, at: [-0.17, 0.08, -0.29], rigid: true, material_slot_id: 2 },
          { cylinder: [0.055, 0.58], at: [0, 0.10, 0], rot: [0, 0.4, Math.PI / 2], rigid: true, material_slot_id: 1 },
          { cylinder: [0.055, 0.58], at: [0, 0.14, 0], rot: [0, -0.9, Math.PI / 2], rigid: true, material_slot_id: 1 },
          { extrude: 'crystal', depth: 0.14, bevel: 0.02, taper: 0.65, at: [0, 0.10, 0], scale: [0.95, 0.72, 1], material_slot_id: 0 },
          { extrude: 'crystal', depth: 0.12, bevel: 0.018, taper: 0.6, at: [0.06, 0.10, 0.04], rot: [0.15, 1.1, -0.25], scale: [0.75, 0.55, 1], material_slot_id: 0 },
        ],
      };
    },
  },
  // 27: Floating Gimbal Relic / Arcane Orb / Artifact
  {
    key: 'gemstone',
    names: ['relic', 'artifact', 'arcane orb', 'gem', 'gemstone', 'jewel'],
    defFinish: 'crystal',
    view: 'xy',
    build(c1, c2, fin, wear) {
      return {
        domain: 'sculpt', anchor: 'bottom', targetSize: 0.85, wear,
        materials: [
          makeMaterialSlot('crystal', c1, 0.35, false),
          makeMaterialSlot('emblem', COLORS[3], 0, false),
          makeMaterialSlot('stone', COLORS[7], 0, false),
        ],
        shapes: [
          { cylinder: [0.24, 0.08], at: [0, 0.04, 0], rigid: true, material_slot_id: 2 },
          { cylinder: [0.14, 0.14], at: [0, 0.14, 0], rigid: true, material_slot_id: 1 },
          { torus: [0.25, 0.024], at: [0, 0.44, 0], rot: [Math.PI / 2, 0.3, 0], rigid: true, material_slot_id: 1 },
          { torus: [0.20, 0.020], at: [0, 0.44, 0], rot: [0.4, 0.8, 1.2], rigid: true, material_slot_id: 1 },
          { ball: 0.13, at: [0, 0.44, 0], rigid: true, material_slot_id: 0 },
          { extrude: 'crystal', depth: 0.10, bevel: 0.016, taper: 0.5, at: [0, 0.34, 0], scale: [0.62, 0.45, 1], material_slot_id: 0 },
        ],
      };
    },
  },
];

// Build filled + contour-outline silhouette caches for all 28 Option A & 128 Option C archetypes
console.log('Precomputing 28x28 canonical silhouettes (filled + outline)...');
const sketchCache = new Map();
const outlineCache = new Map();
function makeFallbackTree(kind) {
  const g = new Group(), mat = new MeshBasicMaterial();
  if (kind === 'bush') {
    const m = new Mesh(new SphereGeometry(0.7, 10, 8), mat);
    m.scale.set(1.2, 0.8, 1.2); m.position.y = 0.55; g.add(m);
  } else if (kind === 'pine') {
    const tr = new Mesh(new CylinderGeometry(0.14, 0.2, 2.2, 8), mat); tr.position.y = 1.1; g.add(tr);
    const c1 = new Mesh(new ConeGeometry(1.1, 2.6, 10), mat); c1.position.y = 2.6; g.add(c1);
    const c2 = new Mesh(new ConeGeometry(0.75, 2.0, 10), mat); c2.position.y = 3.9; g.add(c2);
  } else {
    const tr = new Mesh(new CylinderGeometry(0.18, 0.28, 3.0, 8), mat); tr.position.y = 1.5; g.add(tr);
    const crown = new Mesh(new SphereGeometry(1.3, 12, 10), mat);
    crown.scale.set(kind === 'aspen' ? 0.75 : 1.15, kind === 'aspen' ? 1.35 : 1.0, 1.0);
    crown.position.y = 3.4; g.add(crown);
  }
  return g;
}
function getSilhouette(key, builderFn, view = 'xy', fallbackFn = null) {
  if (!sketchCache.has(key)) {
    let img;
    try {
      img = projectTo28(builderFn(), view);
    } catch {
      img = fallbackFn ? projectTo28(fallbackFn(), view) : new Float32Array(784);
    }
    sketchCache.set(key, img);
    outlineCache.set(key, toOutlineBitmap(img));
  }
  return sketchCache.get(key);
}

// Build canonical sculpt silhouettes directly from decodeSpec(encodeSpec(sp)) to verify 100% round-trip accuracy
for (const a of ARCHETYPES) {
  const sp = a.build(COLORS[0], COLORS[6], FINISHES[0], false);
  const rt = decodeSpec(encodeSpec(sp));
  getSilhouette(`sculpt:${a.key}`, () => assemble(rt), a.view);
}
for (const k of ASSEMBLE_SCHEMA.domainKinds.weapon) getSilhouette(`weapon:${k}`, () => assemble({ domain: 'weapon', kind: k, seed: 1 }), 'xy');
for (const k of ASSEMBLE_SCHEMA.domainKinds.prop) getSilhouette(`prop:${k}`, () => assemble({ domain: 'prop', kind: k, seed: 1 }), 'xy');
for (const k of ASSEMBLE_SCHEMA.domainKinds.vehicle) getSilhouette(`vehicle:${k}`, () => assemble({ domain: 'vehicle', kind: k, seed: 1 }), 'zy');
for (const k of ASSEMBLE_SCHEMA.domainKinds.tree) getSilhouette(`tree:${k}`, () => assemble({ domain: 'tree', kind: k, seed: 1 }), 'xy', () => makeFallbackTree(k));
for (const k of ASSEMBLE_SCHEMA.domainKinds.fort) getSilhouette(`fort:${k}`, () => assemble({ domain: 'fort', kind: k, seed: 1 }), 'xy');
for (const k of ASSEMBLE_SCHEMA.domainKinds.building) getSilhouette(`building:${k}`, () => assemble({ domain: 'building', kind: k, seed: 1 }), 'xy');
for (const k of ASSEMBLE_SCHEMA.domainKinds.creature) getSilhouette(`creature:${k}`, () => assemble({ domain: 'creature', kind: k, seed: 1, options: { now: true, fur: false } }), 'zy');

// the everyday things as they are built (gen-things.js); a flat one (a pizza, a rug, a coin) as seen from above
for (const t of THINGS) getSilhouette(`thing:${t.key}`, () => { const o = assemble(thingSpec(t.key, { seed: 1 })); _box.setFromObject(o); _box.getSize(_sz); if (_sz.y < .3 * Math.max(_sz.x, _sz.z)) o.userData.flat = true; return o; }, 'xy');
for (const t of THINGS) {   // (redone from above when flat)
  const o = assemble(thingSpec(t.key, { seed: 1 })); o.updateMatrixWorld(true); _box.setFromObject(o); _box.getSize(_sz);
  if (_sz.y < .3 * Math.max(_sz.x, _sz.z)) { sketchCache.delete(`thing:${t.key}`); getSilhouette(`thing:${t.key}`, () => o, 'xz'); }
}
const allSketchKeys = [...sketchCache.keys()];
let nonZero = 0;
for (const v of sketchCache.values()) {
  let s = 0; for (let i = 0; i < v.length; i++) s += v[i];
  if (s > 1) nonZero++;
}
console.log(`Cached ${sketchCache.size} canonical silhouettes + outlines (${nonZero} non-empty).`);

const catMap = {};
for (let i = 0; i < CAT_DEFS.length; i++) catMap[CAT_DEFS[i].name] = i;

function extractCategories(spec, y, sculptKind = 0) {
  const labels = new Int32Array(CAT_DEFS.length);
  const DOMAINS = ASSEMBLE_SCHEMA.domains;
  const domainIdx = Math.round(y[0] * (DOMAINS.length - 1));
  const domain = DOMAINS[domainIdx] || 'sculpt';
  const kinds = ASSEMBLE_SCHEMA.domainKinds[domain];
  labels[catMap.domain] = domainIdx;
  labels[catMap.kind] = domain === 'sculpt' ? sculptKind : (kinds ? Math.round(y[1] * (kinds.length - 1)) : 0);
  labels[catMap.anchor] = Math.round(y[4] * (ASSEMBLE_SCHEMA.anchors.length - 1));
  labels[catMap.shapeCount] = Math.round(y[8] * 16);
  labels[catMap.matCount] = Math.round(y[9] * 3);

  for (let s = 0; s < 4; s++) {
    const b = 16 + s * 20;
    labels[catMap[`s${s}_type`]] = Math.round(y[b] * 3);
    labels[catMap[`s${s}_recA`]] = Math.round(y[b + 1] * (ASSEMBLE_SCHEMA.recipes.length - 1));
    labels[catMap[`s${s}_recB`]] = Math.round(y[b + 2] * (ASSEMBLE_SCHEMA.recipes.length - 1));
    labels[catMap[`s${s}_mask`]] = Math.round(y[b + 3] * (ASSEMBLE_SCHEMA.maskKinds.length - 1));
  }
  for (let i = 0; i < 16; i++) {
    const b = 96 + i * 14;
    labels[catMap[`p${i}_kind`]] = Math.round(y[b] * (ASSEMBLE_SCHEMA.primitiveKinds.length - 1));
    labels[catMap[`p${i}_slot`]] = Math.round(y[b + 1] * 3);
    labels[catMap[`p${i}_flag`]] = Math.round(y[b + 2] * 3);
  }
  return labels;
}

const DEFAULT_DOMAIN_RECIPE = {
  weapon: 'metal',
  prop: 'wood',
  vehicle: 'paint',
  creature: 'fabric',
  tree: 'bark',
  building: 'brick',
  fort: 'stone',
};

const CREATURE_DEFAULT_RECIPE = {
  dragon: 'scales', serpent: 'scales', lizard: 'scales', shark: 'scales', fish: 'scales',
  eel: 'scales', puffer: 'scales', angler: 'scales', imp: 'scales', ogre: 'leather',
  blob: 'crystal',
  beetle: 'paint', ladybird: 'paint', ant: 'paint', bee: 'paint', butterfly: 'paint', dragonfly: 'paint', spider: 'paint',
};

const DEFAULT_DOMAIN_COLOR = {
  sculpt: { hex: '#bcc6d4', dark: '#48505c' },
  weapon: { hex: '#bcc6d4', dark: '#48505c' },
  prop: { hex: '#7a5230', dark: '#3e2715' },
  vehicle: { hex: '#50647a', dark: '#24303e' },
  creature: { hex: '#7a5230', dark: '#3e2715' },
  tree: { hex: '#5b4630', dark: '#2b2016' },
  building: { hex: '#9c4a32', dark: '#5a2618' },
  fort: { hex: '#8d8a82', dark: '#4e4c46' },
};

// Balanced catalogue of all 128 Option C (domain, kind) pairs
const OPTION_C_ITEMS = [];
const pushC = (domain, kind, nouns, szMin, szMax, reps = 1) => {
  for (let r = 0; r < reps; r++) OPTION_C_ITEMS.push({ domain, kind, nouns, szMin, szMax });
};
// Disambiguate weapons whose primary names belong to Option A sculpts or prop:pipe so domain & kind never collide
const WEAPON_ALIAS = {
  sword: ['arming sword', 'iron blade'],
  dagger: ['dirk', 'combat knife'],
  axe: ['hatchet', 'hand axe'],
  shield: ['buckler', 'round shield'],
  hammer: ['mallet', 'smith hammer'],
  staff: ['quarterstaff', 'bo staff'],
  pipe: ['lead pipe', 'iron pipe'],
};
// More names for each thing (what people type: synonyms, everyday words, a vehicle's styles), on top of its own
const MORE_NAMES = {
  'weapon:pistol': ['handgun', 'gun', 'blaster'], 'weapon:revolver': ['six shooter'], 'weapon:smg': ['machine pistol', 'machine gun', 'minigun', 'tommy gun'],
  'weapon:rifle': ['assault rifle', 'carbine', 'musket'], 'weapon:sword': ['cutlass', 'sabre', 'saber', 'rapier', 'scimitar'], 'weapon:sniper': ['sniper rifle'], 'weapon:launcher': ['bazooka'],
  'weapon:grenade': ['hand grenade'], 'weapon:wrench': ['spanner'], 'weapon:hammer': ['sledgehammer', 'sledge hammer'], 'weapon:baton': ['nightstick', 'truncheon'],
  'weapon:mace': ['flail', 'morning star'], 'weapon:spear': ['lance', 'javelin', 'pike', 'harpoon'], 'weapon:bow': ['longbow', 'hunting bow'],
  'weapon:quiver': ['arrow quiver'], 'weapon:longsword': ['claymore'],
  'prop:crate': ['box', 'wooden box', 'wooden crate', 'supply crate'], 'prop:barrel': ['keg', 'cask', 'wooden barrel'],
  'prop:drum': ['metal drum'], 'prop:table': ['wooden table'], 'prop:chair': ['seat', 'wooden chair'],
  'prop:bench': ['park bench'], 'prop:shelf': ['shelves'], 'prop:lamp': ['street lamp', 'lamp post', 'streetlight'],
  'prop:fence': ['picket fence', 'wooden fence'], 'prop:sign': ['road sign', 'street sign'], 'prop:bucket': ['pail'],
  'prop:sack': ['bag', 'sandbag', 'grain sack'], 'prop:chest': ['treasure chest', 'loot chest'], 'prop:bin': ['trash can', 'rubbish bin', 'dustbin', 'wheelie bin'],
  'prop:door': ['wooden door'], 'prop:bed': ['bunk'], 'prop:hay': ['hay bale', 'haystack'], 'prop:anvil': ['blacksmith anvil'],
  'prop:barrier': ['road barrier', 'roadblock'], 'prop:reel': ['cable reel', 'spool', 'cable drum'], 'prop:bollard': ['post'],
  'prop:pallets': ['stack of pallets', 'pallet stack'], 'prop:crane': ['building crane', 'tower crane'],
  'vehicle:car': ['taxi', 'cab', 'jeep', 'police car', 'cop car', 'ambulance', 'van', 'pickup', 'pickup truck', 'sports car', 'race car',
    'racing car', 'hatchback', 'estate car', 'station wagon', 'saloon', 'sedan', 'automobile', 'motor car'],
  'vehicle:truck': ['lorry', 'fire engine', 'fire truck', 'tanker', 'tanker truck', 'box truck', 'flatbed', 'army truck'],
  'vehicle:tank': ['army tank', 'battle tank', 'panzer'], 'vehicle:bus': ['double decker', 'double decker bus', 'coach', 'school bus', 'city bus'],
  'vehicle:bike': ['motorbike', 'motorcycle', 'scooter', 'dirt bike', 'moped', 'motocross bike'],
  'vehicle:boat': ['rowboat', 'rowing boat', 'speedboat', 'motorboat', 'fishing boat', 'dinghy', 'police boat', 'lifeboat'],
  'vehicle:plane': ['aeroplane', 'airliner', 'biplane', 'fighter jet', 'aircraft', 'jet plane'],
  'vehicle:helicopter': ['air ambulance', 'police helicopter', 'heli'],
  'vehicle:train': ['steam train', 'locomotive', 'steam engine', 'railway engine', 'choo choo train', 'trains'],
  'creature:dog': ['puppy', 'hound', 'doggy'], 'creature:cat': ['kitten', 'kitty'], 'creature:horse': ['pony', 'stallion'],
  'creature:deer': ['stag', 'reindeer', 'doe'], 'creature:cow': ['bull', 'cattle', 'calf'], 'creature:pig': ['piglet', 'hog', 'boar'],
  'creature:bear': ['grizzly', 'polar bear'], 'creature:rabbit': ['bunny', 'hare'], 'creature:mouse': ['rat', 'hamster'],
  'creature:lizard': ['gecko', 'iguana'], 'creature:songbird': ['robin', 'sparrow', 'little bird'], 'creature:crow': ['raven', 'blackbird'],
  'creature:duck': ['duckling', 'goose'], 'creature:hawk': ['eagle', 'falcon'], 'creature:chicken': ['hen', 'rooster', 'chick'],
  'creature:heron': ['stork'], 'creature:fish': ['goldfish', 'trout', 'salmon'], 'creature:puffer': ['pufferfish', 'blowfish'],
  'creature:angler': ['anglerfish', 'deep sea fish'], 'creature:beetle': ['bug', 'scarab'], 'creature:ladybird': ['ladybug'],
  'creature:bee': ['bumblebee', 'wasp', 'honeybee'], 'creature:butterfly': ['moth'], 'creature:spider': ['tarantula'],
  'creature:beast': ['monster'], 'creature:ogre': ['troll', 'giant'], 'creature:imp': ['goblin', 'gremlin'], 'creature:blob': ['slime', 'goo'],
  'creature:serpent': ['snake', 'cobra', 'python'],
  'tree:aspen': ['birch', 'birch tree', 'poplar'], 'tree:pine': ['fir', 'fir tree', 'spruce', 'christmas tree', 'conifer'],
  'tree:bush': ['shrub', 'hedge'], 'tree:palm': ['coconut tree'], 'tree:reeds': ['bulrushes', 'cattails'],
  'tree:flowers': ['tulips', 'daisies', 'flower bed'], 'tree:lily': ['lily pad', 'water lily'], 'tree:oak': ['tree', 'big tree'],
  'building:brick': ['house', 'home'], 'building:timber': ['cabin', 'log cabin', 'wooden house'], 'building:cottage': ['hut', 'farmhouse'],
  'building:concrete': ['office', 'office block', 'tower block', 'apartment block', 'skyscraper', 'high rise'], 'building:keep': ['castle', 'stronghold'],
  'building:timberframe': ['tudor house', 'timber frame house'], 'building:stone': ['stone cottage'],
  'fort:wall': ['rampart', 'battlements'], 'fort:tower': ['watchtower', 'turret'], 'fort:gate': ['gatehouse', 'drawbridge', 'portcullis'],
};
for (const k of ASSEMBLE_SCHEMA.domainKinds.weapon) {
  const n = WEAPON_ALIAS[k] ? [...WEAPON_ALIAS[k]] : [k.replace(/([a-z])([A-Z])/g, '$1 $2')];
  if (k === 'longsword') n.push('long sword');
  if (k === 'smg') n.push('submachine gun');
  if (k === 'launcher') n.push('rocket launcher');
  if (k === 'bat') n.push('baseball bat', 'club');
  pushC('weapon', k, n, 0.6, 1.5, k === 'bat' ? 2 : 1);
}
for (const k of ASSEMBLE_SCHEMA.domainKinds.prop) {
  const n = [k];
  if (k === 'waterbarrier') n.push('water barrier');
  if (k === 'oildrum') n.push('oil drum', 'hazard barrel');
  if (k === 'signboard') n.push('sign board', 'wooden signboard');
  if (k === 'container') n.push('cargo container', 'shipping container');
  if (k === 'torch') n.push('fire torch', 'wall torch');
  if (k === 'well') n.push('stone well', 'wishing well');
  if (k === 'cone') n.push('hazard cone', 'traffic cone');
  if (k === 'stall') n.push('market stall', 'wooden stall');
  if (k === 'skip') n.push('metal skip', 'dumpster');
  if (k === 'pipe') n.push('steel pipe', 'water pipe');
  if (k === 'lever') n.push('switch lever');
  pushC('prop', k, n, 0.8, 2.5, k === 'lever' ? 2 : 1);
}
for (const k of ASSEMBLE_SCHEMA.domainKinds.vehicle) {
  const n = [k];
  if (k === 'plane') n.push('airplane', 'jet');
  if (k === 'helicopter') n.push('chopper');
  if (k === 'boat') n.push('ship');
  pushC('vehicle', k, n, 2.5, 5.5, 2);
}
// (animals after the serpent are reached by their words, gen-things' figure of each by its own: generate.js LIKE_WORDS)
const WORDS_ONLY = ASSEMBLE_SCHEMA.domainKinds.creature.slice(ASSEMBLE_SCHEMA.domainKinds.creature.indexOf('serpent') + 1);
for (const k of ASSEMBLE_SCHEMA.domainKinds.creature) {
  if (WORDS_ONLY.includes(k)) continue;
  const n = [k];
  if (k === 'songbird') n.push('bird');
  if (k === 'dragon') n.push('wyvern', 'drake');
  if (k === 'beast') n.push('lion beast');
  if (k === 'serpent') n.push('sea serpent');
  pushC('creature', k, n, 0.8, 3.2, k === 'dragon' ? 3 : 1);
}
for (const k of ASSEMBLE_SCHEMA.domainKinds.tree) {
  const n = (k === 'flowers' || k === 'reeds' || k === 'lily' || k === 'fern' || k === 'bush') ? [k] : [`${k} tree`, k]
  if (k === 'banana' || k === 'fan') n.splice(1, 1, k === 'banana' ? 'banana plant' : 'fan palm');   // (a banana and a fan are things of their own)
  pushC('tree', k, n, 1.5, 6.0, 1);
}
for (const k of ASSEMBLE_SCHEMA.domainKinds.building) {
  const n = [`${k} house`, `${k} building`];
  if (k === 'cottage') n.push('cottage');
  if (k === 'keep') n.push('stone keep');
  pushC('building', k, n, 4.0, 8.5, 2);
}
for (const k of ASSEMBLE_SCHEMA.domainKinds.fort) {
  pushC('fort', k, [`castle ${k}`, `fortress ${k}`, k], 3.5, 8.0, 2);
}
for (const it of OPTION_C_ITEMS) {
  const more = MORE_NAMES[`${it.domain}:${it.kind}`];
  if (more) it.nouns = [...new Set([...it.nouns, ...more])];
}

// Procedural hand-drawn stroke variants for Option A sculpts (teaches real human finger sketches alongside 3D silhouettes)
const P = (pts) => pts.map(([x, y]) => ({ x, y }));
const HAND_STROKES = {
  sword: [
    [P([[180, 30], [180, 250]]), P([[140, 192], [220, 192]])],
    [P([[180, 22], [180, 260]]), P([[168, 52], [180, 22], [192, 52], [192, 192], [168, 192], [168, 52]]), P([[124, 194], [236, 194]])],
  ],
  dagger: [
    [P([[180, 56], [196, 128], [188, 178], [172, 178], [164, 128], [180, 56]]), P([[142, 180], [218, 180]]), P([[180, 180], [180, 232]])],
  ],
  axe: [
    [P([[180, 28], [180, 264]]), P([[180, 76], [244, 48], [256, 102], [244, 156], [180, 126]]), P([[180, 76], [116, 48], [104, 102], [116, 156], [180, 126]])],
    [P([[180, 34], [180, 258]]), P([[180, 68], [248, 52], [250, 140], [180, 122]])],
  ],
  shield: [
    [P([[110, 48], [250, 48], [244, 154], [180, 246], [116, 154], [110, 48]])],
    [P([[108, 44], [252, 44], [246, 154], [180, 248], [114, 154], [108, 44]]), P([[180, 60], [180, 228]]), P([[126, 124], [234, 124]])],
  ],
  crystal: [
    [P([[180, 28], [154, 128], [164, 242], [196, 242], [206, 128], [180, 28]]), P([[130, 82], [112, 166], [146, 234]]), P([[230, 84], [248, 166], [214, 234]])],
  ],
  crown: [
    [P([[86, 210], [86, 110], [132, 156], [180, 76], [228, 156], [274, 110], [274, 210], [86, 210]])],
  ],
  monolith: [
    [P([[148, 42], [212, 42], [220, 246], [140, 246], [148, 42]]), P([[114, 246], [246, 246]])],
  ],
  portal: [
    [P([[92, 252], [92, 82], [136, 46], [224, 46], [268, 82], [268, 252]]), P([[136, 252], [136, 108], [180, 86], [224, 108], [224, 252]])],
  ],
  wingtotem: [
    [P([[180, 68], [180, 235]]), P([[180, 124], [268, 64], [296, 124], [256, 174], [180, 164]]), P([[180, 124], [92, 64], [64, 124], [104, 174], [180, 164]])],
  ],
  mushroom: [
    [P([[78, 145], [105, 76], [180, 48], [255, 76], [282, 145], [78, 145]]), P([[155, 145], [150, 246], [210, 246], [205, 145]])],
  ],
  hammer: [
    [P([[180, 110], [180, 262]]), P([[92, 44], [268, 44], [268, 118], [92, 118], [92, 44]])],
  ],
  staff: [
    [P([[180, 96], [180, 264]]), P([[150, 66], [180, 36], [210, 66], [180, 96], [150, 66]])],
  ],
  trident: [
    [P([[180, 34], [180, 262]]), P([[130, 118], [230, 118]]), P([[130, 118], [126, 46]]), P([[230, 118], [234, 46]])],
  ],
  chalice: [
    [P([[112, 56], [248, 56], [228, 150], [180, 170], [132, 150], [112, 56]]), P([[180, 170], [180, 242]]), P([[128, 242], [232, 242]])],
  ],
  potion: [
    [P([[158, 55], [202, 55], [202, 115], [248, 165], [240, 235], [120, 235], [112, 165], [158, 115], [158, 55]])],
  ],
  lantern: [
    [P([[130, 92], [180, 46], [230, 92], [230, 225], [130, 225], [130, 92]]), P([[112, 225], [248, 225]])],
  ],
  cauldron: [
    [P([[112, 108], [248, 108], [258, 176], [224, 234], [136, 234], [102, 176], [112, 108]])],
  ],
  hourglass: [
    [P([[112, 52], [248, 52], [180, 148], [248, 244], [112, 244], [180, 148], [112, 52]])],
  ],
  key: [
    [P([[145, 65], [215, 65], [215, 125], [145, 125], [145, 65]]), P([[180, 125], [180, 255]]), P([[180, 215], [225, 215]]), P([[180, 242], [215, 242]])],
  ],
  helm: [
    [P([[118, 228], [118, 130], [144, 78], [216, 78], [242, 130], [242, 228], [118, 228]]), P([[132, 148], [228, 148]])],
  ],
  bell: [
    [P([[160, 72], [200, 72], [238, 214], [122, 214], [160, 72]]), P([[130, 56], [230, 56]])],
  ],
  anchor: [
    [P([[180, 50], [180, 240]]), P([[122, 94], [238, 94]]), P([[96, 186], [132, 238], [180, 244], [228, 238], [264, 186]])],
  ],
  rocket: [
    [P([[180, 30], [218, 100], [218, 220], [142, 220], [142, 100], [180, 30]]), P([[142, 175], [96, 238], [142, 220]]), P([[218, 175], [264, 238], [218, 220]])],
  ],
  golem: [
    [P([[152, 54], [208, 54], [208, 98], [152, 98], [152, 54]]), P([[114, 98], [246, 98], [246, 184], [114, 184], [114, 98]]), P([[134, 184], [134, 248]]), P([[226, 184], [226, 248]])],
  ],
  pillar: [
    [P([[116, 54], [244, 54]]), P([[150, 54], [150, 242]]), P([[210, 54], [210, 242]]), P([[112, 242], [248, 242]])],
  ],
  gravestone: [
    [P([[122, 242], [122, 110], [154, 62], [206, 62], [238, 110], [238, 242], [122, 242]])],
  ],
  campfire: [
    [P([[180, 58], [224, 176], [136, 176], [180, 58]]), P([[104, 210], [256, 210]]), P([[118, 230], [242, 186]])],
  ],
  gemstone: [
    [P([[130, 128], [180, 74], [230, 128], [180, 182], [130, 128]]), P([[136, 238], [224, 238]]), P([[180, 182], [180, 238]])],
  ],
};

// A drawing as people draw it: stretched, turned, mirrored, shaky (a slow wobble along each line, not only noise
// per point), sometimes drawn over twice, a short stroke left out, or the lines left open at the ends
// Round things are often drawn as half an outline, spun round in your head (and by generate's freeform 'round'): the
// right half of each one's widest closed stroke, from the top of its middle out and down to the bottom of its middle
for (const key of ['potion', 'chalice', 'cauldron', 'bell', 'lantern', 'hourglass', 'mushroom', 'gravestone', 'crown', 'helm']) {
  for (const strokes of [...(HAND_STROKES[key] || [])]) {
    const closed = strokes.filter(s => s.length > 3 && Math.hypot(s[0].x - s[s.length - 1].x, s[0].y - s[s.length - 1].y) < 4);
    if (!closed.length) continue;
    const big = closed.reduce((a, b) => (Math.max(...b.map(p => p.x)) - Math.min(...b.map(p => p.x)) > Math.max(...a.map(p => p.x)) - Math.min(...a.map(p => p.x)) ? b : a));
    const ys = big.map(p => p.y), y0 = Math.min(...ys), y1 = Math.max(...ys), half = [{ x: 180, y: y0 }];
    for (let i = 1; i < 16; i++) {
      const y = y0 + (y1 - y0) * i / 16; let hi = -Infinity;
      for (let a = 0, c = big.length - 1; a < big.length; c = a++) {
        const p = big[c], q = big[a];
        if ((p.y <= y) !== (q.y <= y)) hi = Math.max(hi, p.x + (y - p.y) / (q.y - p.y) * (q.x - p.x));
      }
      if (hi > 180) half.push({ x: hi, y });
    }
    half.push({ x: 180, y: y1 });
    HAND_STROKES[key].push([half]);
  }
}

function jitterStrokes(strokes) {
  const sx = range(0.78, 1.22), sy = range(0.78, 1.22);
  const ang = range(-0.22, 0.22), ca = Math.cos(ang), sa = Math.sin(ang);
  const flipX = chance(0.20) ? -1 : 1, shake = range(2, 9), wob = range(0, 10), wf = range(0.02, 0.09), ph = range(0, 6.3);
  let out = strokes.map(s => {
    const pts = [];
    for (let i = 0; i < s.length; i++) {   // (each line cut into steps, so a wobble bends it)
      const a = s[i], b = s[i + 1];
      pts.push(a);
      if (b) { const n = Math.min(6, Math.floor(Math.hypot(b.x - a.x, b.y - a.y) / 25)); for (let k = 1; k <= n; k++) pts.push({ x: a.x + (b.x - a.x) * k / (n + 1), y: a.y + (b.y - a.y) * k / (n + 1) }); }
    }
    let t = 0;
    return pts.map((p, i) => {
      if (i) t += Math.hypot(p.x - pts[i - 1].x, p.y - pts[i - 1].y);
      const lx = (p.x - 180) * sx * flipX, ly = (p.y - 148) * sy, w = Math.sin(t * wf + ph) * wob;
      return { x: 180 + lx * ca - ly * sa + range(-shake, shake) + w, y: 148 + lx * sa + ly * ca + range(-shake, shake) - w * 0.6 };
    });
  });
  if (out.length > 2 && chance(0.12)) out.splice(Math.floor(rng() * out.length), 1);
  if (chance(0.15)) out = out.concat(out.filter(() => chance(0.5)).map(s => s.map(p => ({ x: p.x + range(-5, 5), y: p.y + range(-5, 5) }))));
  if (chance(0.15)) out = out.map(s => s.length > 4 ? s.slice(0, s.length - 1) : s);
  return out;
}

const RUST_FIN = FINISHES.find(f => f.recipe === 'rust');
const RUNES_FIN = FINISHES.find(f => f.recipe === 'runes');
let sculptSeq = 0, optCSeq = 0, thingSeq = 0;
const ITEMS = itemList(ASSEMBLE_SCHEMA.domains, ASSEMBLE_SCHEMA.domainKinds, THING_KINDS);
const itemIndex = (domain, kind, thing = false) => ITEMS.findIndex(t => t.domain === domain && t.kind === kind && !!t.thing === thing);
const THING_START = ITEMS.findIndex(t => t.thing);

// What people add around a name: plurals ("barrels", "knives", "mice") and a/an/the/some/my in front
const IRREGULAR = { mouse: 'mice', goose: 'geese', fish: 'fish', deer: 'deer', sheep: 'sheep', knife: 'knives', shelf: 'shelves', wolf: 'wolves', leaf: 'leaves', cactus: 'cacti', bus: 'buses', child: 'children' };
function plural(w) {
  if (IRREGULAR[w]) return IRREGULAR[w];
  if (/[^aeiou]y$/.test(w)) return w.slice(0, -1) + 'ies';
  if (/(s|x|z|ch|sh)$/.test(w)) return w + 'es';
  if (/fe$/.test(w)) return w.slice(0, -2) + 'ves';
  return w + 's';
}
function dress(prompt) {
  const words = prompt.split(' ');
  if (chance(0.12)) words[words.length - 1] = plural(words[words.length - 1]);
  if (chance(0.10)) words.unshift(pick(['a', 'the', 'some', 'my', 'a big', 'a small', 'an old', 'a little']));
  return words.join(' ');
}

function buildDomainSample(idx, useText, useSketch) {
  const seed = idx % 10 === 0 ? 0 : Math.floor(rng() * 500);
  const hasBio = useText && chance(0.45);
  const bio = hasBio ? pick(BIOMES.slice(1)) : BIOMES[0];
  const hasColor = useText && chance(0.78);
  const c2 = COLORS[6];

  // Sketch-only prioritizes custom Option A sculpts (50%), then the everyday things (25%); text & multimodal: 26% sculpt,
  // 36% everyday things (259 of them), 38% Option C
  const sketchOnly = !useText && useSketch, roll = rng(), sculptProb = sketchOnly ? 0.50 : 0.26, thingProb = sketchOnly ? 0.25 : 0.36;
  if (roll >= sculptProb && roll < sculptProb + thingProb) {
    // an everyday thing: the network learns only which one (its item), its shapes come from gen-things.js exactly; the
    // colour and stuff named in the prompt go on its main material at runtime (generate.js), so they are words here
    const ti = thingSeq++ % THINGS.length, t = THINGS[ti], words = [];
    if (useText && hasColor && chance(0.6)) { const col = pick(COLORS); words.push(pick(col.words)); }
    if (useText && chance(0.12)) words.push(pick(pick(FINISHES).words));
    if (useText && hasBio && chance(0.3)) words.unshift(pick(bio.words));
    words.push(pick(t.names));
    const spec = { domain: 'sculpt', shapes: [], anchor: 'bottom', materials: [makeMaterialSlot('plastic', COLORS[0], 0, false)], seed };
    return { prompt: dress(words.join(' ')), sketchKey: `thing:${t.key}`, archKey: null, omitNoun: false, spec, seed, sculptKind: 0, item: THING_START + ti, thing: true };
  }
  if (roll < sculptProb) {
    const archIdx = sculptSeq++ % ARCHETYPES.length;
    const arch = ARCHETYPES[archIdx];
    const defFin = FINISHES.find(f => f.recipe === arch.defFinish) || RUNES_FIN;
    const fin = !useText ? defFin : (chance(0.55) ? defFin : pick(FINISHES));
    const defCol = (fin.recipe === 'runes' || fin.recipe === 'crystal') ? COLORS[4]
      : fin.recipe === 'emblem' ? COLORS[3]
      : fin.recipe === 'wood' ? COLORS[9]
      : DEFAULT_DOMAIN_COLOR.sculpt;
    const col = hasColor ? pick(COLORS) : defCol;
    const spec = arch.build(col, c2, fin, bio.wear);
    spec.seed = seed;
    spec.colour = col.hex;

    const words = [];
    if (hasBio) words.push(pick(bio.words));
    if ((fin.recipe === 'runes' || fin.recipe === 'crystal') && chance(0.32)) words.push('glowing');
    if (hasColor) {
      words.push(pick(col.words));
      if (chance(0.10) && col.words.length > 1) {
        const w2 = pick(col.words);
        if (!words.includes(w2)) words.push(w2);
      }
    }
    if (fin.recipe !== arch.defFinish || chance(0.88)) {
      const fw = pick(fin.words);
      if (!words.includes(fw)) words.push(fw);
      if (fin.recipe === 'runes' && chance(0.20)) words.push('crystal');
    }
    // 14% of sketch+text sculpt samples omit the noun so style-only prompts ("glowing purple rune" + sword sketch) read shape from sketch!
    const omitNoun = useText && useSketch && words.length > 0 && chance(0.14);
    if (!omitNoun) words.push(pick(arch.names));
    return { prompt: dress(words.join(' ')), sketchKey: `sculpt:${arch.key}`, archKey: arch.key, omitNoun, spec, seed, sculptKind: archIdx, item: archIdx };
  }

  // Option C: balanced round-robin across all 128 kinds
  const item = OPTION_C_ITEMS[optCSeq++ % OPTION_C_ITEMS.length];
  const { domain, kind, nouns, szMin, szMax } = item;
  const targetSize = range(szMin, szMax);

  const isRustBio = hasBio && bio === BIOMES[3];
  const reSkin = useText && (isRustBio ? chance(0.75) : chance(0.58));
  const fin = isRustBio && reSkin && chance(0.75) ? RUST_FIN : pick(FINISHES);
  const col = hasColor ? pick(COLORS) : (DEFAULT_DOMAIN_COLOR[domain] || DEFAULT_DOMAIN_COLOR.sculpt);
  const glow = glowFor(fin);
  const defRec = (domain === 'creature' ? CREATURE_DEFAULT_RECIPE[kind] : null) || DEFAULT_DOMAIN_RECIPE[domain] || 'metal';
  const spec = {
    domain,
    kind,
    seed,
    targetSize,
    anchor: 'bottom',
    colour: col.hex,
    wear: bio.wear,
    materials: reSkin ? [
      makeMaterialSlot(fin.recipe, col, glow, chance(0.22), fin.secondary),
      makeMaterialSlot(fin.secondary, c2, 0, false),
    ] : [makeMaterialSlot(defRec, col, 0, false)],
  };

  const parts = [];
  let bioWord = '';
  if (hasBio) {
    bioWord = pick(bio.words);
    parts.push(bioWord);
    if (chance(0.10)) {
      const b2 = pick(BIOMES.slice(1));
      const bw2 = pick(b2.words);
      if (bw2 !== bioWord) parts.push(bw2);
    }
  }
  if (hasColor) {
    parts.push(pick(col.words));
    if (chance(0.10) && col.words.length > 1) {
      const w2 = pick(col.words);
      if (!parts.includes(w2)) parts.push(w2);
    }
  }
  if (reSkin && fin.words.length) {
    if (!(fin === RUST_FIN && (bioWord === 'rusted' || bioWord === 'rusty'))) {
      const fw = pick(fin.words);
      if (!parts.includes(fw)) parts.push(fw);
    }
    if ((fin.recipe === 'runes' || fin.recipe === 'crystal') && chance(0.22) && !parts.includes('glowing')) {
      parts.unshift('glowing');
    }
  }
  parts.push(pick(nouns));
  return { prompt: dress(parts.join(' ')), sketchKey: `${domain}:${kind}`, archKey: null, omitNoun: false, spec, seed, sculptKind: 0, item: itemIndex(domain, kind) };
}

const X = new Float32Array(COUNT * IN_DIM);
const Y = new Float32Array(COUNT * OUT_CONT_DIM);
const C = new Int32Array(COUNT * CAT_DEFS.length);
const M = new Float32Array(COUNT * OUT_CONT_DIM);
const J = new Int32Array(COUNT);   // each sample's item (the item head's class)
const TH = new Uint8Array(COUNT);  // 1: an everyday thing (train.py trains only its item and domain)

const evalSamples = [];
const VOCAB = new Set();

for (let i = 0; i < COUNT; i++) {
  // Modality mix: 48% text-only, 24% sketch-only, 28% text+sketch
  const modRoll = rng();
  const useText = modRoll < 0.76;
  const useSketch = modRoll >= 0.48;

  const { prompt, sketchKey, archKey, omitNoun, spec, seed, sculptKind, item, thing } = buildDomainSample(i, useText, useSketch);
  if (!(item >= 0)) throw new Error(`no item for ${sketchKey}`);
  J[i] = item; TH[i] = thing ? 1 : 0;
  let sketchInput = null;
  if (useSketch) {
    const handList = archKey && HAND_STROKES[archKey];
    if (handList && (omitNoun || chance(0.58))) {
      sketchInput = rasterizeStrokes(jitterStrokes(pick(handList)), 28);
    } else {
      const useOutline = chance(0.55);
      const roughMulti = useText && !omitNoun && chance(0.18);
      const skKey = roughMulti && chance(0.45) ? pick(allSketchKeys) : sketchKey;
      const rawSk = (useOutline ? outlineCache.get(skKey) : sketchCache.get(skKey)) || new Float32Array(784);
      sketchInput = jitterBitmap(rawSk, roughMulti || chance(0.25));
    }
  }

  if (useText) for (const w of prompt.toLowerCase().split(/[^a-z]+/)) if (w) VOCAB.add(w);
  const x = encodeInput({
    prompt: useText ? prompt : '',
    sketch: sketchInput,
    seed,
  });

  const y = encodeSpec(spec);
  const cats = extractCategories(spec, y, sculptKind);

  // Strict active mask (0.0 on inactive primitives/slots)
  const m = new Float32Array(OUT_CONT_DIM);
  m[3] = 1.0; m[5] = 0.5; m[6] = 0.5;
  m[7] = m[10] = m[11] = 4.0;
  m[12] = m[13] = m[14] = m[15] = 3.0;
  const matCount = Math.max(1, (cats[catMap.matCount] || 0) + 1);
  for (let s = 0; s < matCount; s++) {
    const b = 16 + s * 20;
    for (let k = 4; k < 20; k++) m[b + k] = 1.0;
    const cw = s === 0 ? 3.5 : 1.8;
    for (let k = 7; k <= 14; k++) m[b + k] = cw;
    m[b + 17] = cw;
  }
  const shapeCount = spec.domain === 'sculpt' ? Math.max(1, cats[catMap.shapeCount] || 0) : 0;
  for (let p = 0; p < shapeCount; p++) {
    const b = 96 + p * 14;
    for (let k = 3; k < 12; k++) m[b + k] = 6.0;
    m[b + 12] = 2.0; m[b + 13] = 2.0;
  }

  X.set(x, i * IN_DIM);
  Y.set(y, i * OUT_CONT_DIM);
  C.set(cats, i * CAT_DEFS.length);
  if (!thing) M.set(m, i * OUT_CONT_DIM);   // (a thing's tensor is not learned: its mask stays 0)

  if (i >= COUNT - 100 && evalSamples.length < 40) {
    evalSamples.push({ prompt, sketchKey, useText, useSketch, seed, domain: spec.domain, kind: spec.kind || null });
  }
}

if (ARCHETYPES.map(a => a.key).join() !== SCULPT_KINDS.join()) throw new Error('gen-features.js SCULPT_KINDS must list the archetypes in order');
const meta = {
  count: COUNT,
  inDim: IN_DIM,
  flagsOffset: IN_TEXT_DIM + IN_SKETCH_DIM,
  outContDim: OUT_CONT_DIM,
  sculptArchetypes: ARCHETYPES.map(a => a.key),
  // the item head: one class a (domain, kind), sculpts first (gen-features.js itemList); train.py labels by these
  items: ITEMS.length,
  // every word a prompt had in training: generate.known() tells a game which words of a prompt the network never saw
  vocab: [...VOCAB].sort(),
  itemOffsets: ASSEMBLE_SCHEMA.domains.map((d, i) => i ? ITEMS.findIndex(t => t.d === i) : 0),
  thingStart: THING_START,
  things: THING_KINDS,
  // every name a prompt used for each item ([phrase, item]): word-map.py maps other words onto these
  names: [...new Map([
    ...ARCHETYPES.flatMap((a, i) => a.names.map(n => [n, i])),
    ...OPTION_C_ITEMS.flatMap(it => it.nouns.map(n => [n, itemIndex(it.domain, it.kind)])),
    ...THINGS.flatMap((t, i) => t.names.map(n => [n, THING_START + i])),
  ])],
  catDefs: CAT_DEFS,
  domains: ASSEMBLE_SCHEMA.domains,
  domainKinds: ASSEMBLE_SCHEMA.domainKinds,
  recipes: ASSEMBLE_SCHEMA.recipes,
  primitiveKinds: ASSEMBLE_SCHEMA.primitiveKinds,
};

writeFileSync(join(OUT, 'meta.json'), JSON.stringify(meta, null, 2));
writeFileSync(join(OUT, 'eval_samples.json'), JSON.stringify(evalSamples, null, 2));
writeFileSync(join(OUT, 'X.f32'), Buffer.from(X.buffer));
writeFileSync(join(OUT, 'Y.f32'), Buffer.from(Y.buffer));
writeFileSync(join(OUT, 'C.i32'), Buffer.from(C.buffer));
writeFileSync(join(OUT, 'M.f32'), Buffer.from(M.buffer));
writeFileSync(join(OUT, 'J.i32'), Buffer.from(J.buffer));
writeFileSync(join(OUT, 'T.u8'), Buffer.from(TH.buffer));

console.log(`Wrote ${COUNT} samples (${ARCHETYPES.length} sculpt archetypes + ${OPTION_C_ITEMS.length} Option C entries + ${THINGS.length} everyday things, ${ITEMS.length} items) to ${OUT}`);
process.exit(0);

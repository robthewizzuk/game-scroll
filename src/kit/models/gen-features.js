// Shared feature extractor & categorical head layout for the on-device Option A+B+C 3D generator
// model (scripts/gen3d-model/train.py -> src/kit/models/generate.js).
// Zero external imports so both browser runtime and Node dataset builders match bit-for-bit.

export const IN_TEXT_BOW = 192;
export const IN_TEXT_HEAD = 160;
export const IN_TEXT_DIM = IN_TEXT_BOW + IN_TEXT_HEAD; // 352
export const IN_SKETCH_DIM = 53;
export const IN_FLAGS_DIM = 2;
export const IN_SEED_DIM = 10;
export const IN_DIM = IN_TEXT_DIM + IN_SKETCH_DIM + IN_FLAGS_DIM + IN_SEED_DIM; // 417
export const OUT_CONT_DIM = 320;

// Discrete selector indices inside the 320-float ASSEMBLE_SCHEMA tensor.
// Predicting these with softmax cross-entropy avoids invalid midpoint averaging across enum indices.
export const CAT_DEFS = (() => {
  const defs = [
    { name: 'domain', offset: 0, n: 8 },
    { name: 'kind', offset: 1, n: 37 },
    { name: 'anchor', offset: 4, n: 3 },
    { name: 'shapeCount', offset: 8, n: 17 },
    { name: 'matCount', offset: 9, n: 4 },
  ];
  for (let s = 0; s < 4; s++) {
    const b = 16 + s * 20;
    defs.push({ name: `s${s}_type`, offset: b, n: 4, slot: s });
    defs.push({ name: `s${s}_recA`, offset: b + 1, n: 39, slot: s });
    defs.push({ name: `s${s}_recB`, offset: b + 2, n: 39, slot: s });
    defs.push({ name: `s${s}_mask`, offset: b + 3, n: 5, slot: s });
  }
  for (let i = 0; i < 16; i++) {
    const b = 96 + i * 14;
    defs.push({ name: `p${i}_kind`, offset: b, n: 14, prim: i });
    defs.push({ name: `p${i}_slot`, offset: b + 1, n: 4, prim: i });
    defs.push({ name: `p${i}_flag`, offset: b + 2, n: 4, prim: i });
  }
  return defs;
})();

export const OUT_CAT_DIM = CAT_DEFS.reduce((a, d) => a + d.n, 0); // 769

// The sculpt archetypes in the order the dataset numbers them (a sculpt's `kind` index); build-dataset.mjs checks it.
export const SCULPT_KINDS = Object.freeze(['sword', 'dagger', 'axe', 'shield', 'crystal', 'crown', 'monolith', 'portal',
  'wingtotem', 'mushroom', 'hammer', 'staff', 'trident', 'chalice', 'potion', 'lantern', 'cauldron', 'hourglass', 'key',
  'helm', 'bell', 'anchor', 'rocket', 'golem', 'pillar', 'gravestone', 'campfire', 'gemstone']);

/** Every thing the network can name, one entry a (domain, kind): the sculpt archetypes, then each builder's kinds in
 * the schema's order, then the everyday things (gen-things.js THING_KINDS: sculpts drawn exactly, `thing: true`). The item
 * head (`wj`) gives one score each, so guesses never pair one domain with another's kind. */
export function itemList(domains, domainKinds, things = []) {
  const out = SCULPT_KINDS.map((kind, k) => ({ domain: 'sculpt', d: 0, kind, k }));
  domains.forEach((domain, d) => { if (d) (domainKinds[domain] || []).forEach((kind, k) => out.push({ domain, d, kind, k })); });
  things.forEach(kind => out.push({ domain: 'sculpt', d: 0, kind, k: 0, thing: true }));
  return out;
}

function fnv1a(str, seed = 0x811c9dc5) {
  let h = seed >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

function addToken(vec, offset, dim, token, weight) {
  const h1 = fnv1a(token, 0x811c9dc5);
  const h2 = fnv1a(token, 0x9e3779b9);
  const bin1 = offset + (h1 % dim);
  const bin2 = offset + (h2 % dim);
  const s1 = (h1 & 0x10000) ? 1 : -1;
  const s2 = (h2 & 0x10000) ? 1 : -1;
  vec[bin1] += s1 * weight;
  vec[bin2] += s2 * weight * 0.7;
}

function l2norm(vec, offset, dim) {
  let n2 = 0;
  for (let i = 0; i < dim; i++) { const v = vec[offset + i]; n2 += v * v; }
  if (n2 > 1e-8) {
    const inv = 1 / Math.sqrt(n2);
    for (let i = 0; i < dim; i++) vec[offset + i] *= inv;
  }
}

/**
 * Extracts a 352-float text vector:
 * - `[0..191]`: L2-normalized full-prompt bag of unigrams, prefixes, bigrams, and char 3-grams (modifiers + nouns)
 * - `[192..351]`: L2-normalized head-noun channel (last word + last bigram + char 3-grams) immune to adjective dilution
 */
// words that say nothing about what a thing is: left out, so 'a flag' reads as 'flag' (a short name and an article in
// front of it share too many letters with other words)
const DETERMINER = new Set(['a', 'an', 'the', 'some', 'my', 'your', 'this', 'that']);
export function textFeatures(prompt, out = new Float32Array(IN_TEXT_DIM)) {
  out.fill(0);
  if (typeof prompt !== 'string' || !prompt.trim()) return out;
  const clean = prompt.toLowerCase().replace(/[^a-z0-9\s-]/g, ' ').trim();
  const all = clean.split(/[\s-]+/).filter(Boolean), kept = all.filter(w => !DETERMINER.has(w)), words = kept.length ? kept : all;   // ('a flag' is read as 'flag')
  if (!words.length) return out;
  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    addToken(out, 0, IN_TEXT_BOW, 'w:' + w, 3.0);
    if (w.length >= 5) addToken(out, 0, IN_TEXT_BOW, 'p:' + w.slice(0, 4), 0.8);
    if (i + 1 < words.length) addToken(out, 0, IN_TEXT_BOW, 'b:' + w + '_' + words[i + 1], 1.3);
    const pad = `_${w}_`;
    for (let j = 0; j <= pad.length - 3; j++) addToken(out, 0, IN_TEXT_BOW, 'c:' + pad.slice(j, j + 3), 0.32);
  }
  l2norm(out, 0, IN_TEXT_BOW);

  // Dedicated head-noun slice (last word dominant + optional last two-word noun phrase)
  const last = words[words.length - 1];
  addToken(out, IN_TEXT_BOW, IN_TEXT_HEAD, 'h:' + last, 5.2);
  if (last.length >= 5) addToken(out, IN_TEXT_BOW, IN_TEXT_HEAD, 'hp:' + last.slice(0, 4), 1.1);
  const lpad = `_${last}_`;
  for (let j = 0; j <= lpad.length - 3; j++) addToken(out, IN_TEXT_BOW, IN_TEXT_HEAD, 'hc:' + lpad.slice(j, j + 3), 0.45);
  if (words.length >= 2) {
    const prev = words[words.length - 2];
    addToken(out, IN_TEXT_BOW, IN_TEXT_HEAD, 'hb:' + prev + '_' + last, 1.6);
    addToken(out, IN_TEXT_BOW, IN_TEXT_HEAD, 'h2:' + prev, 0.5);
  }
  l2norm(out, IN_TEXT_BOW, IN_TEXT_HEAD);
  return out;
}

/** Rasterizes strokes (`[[{ x, y }, ...], ...]`) into a centered 28x28 antialiased bitmap [0..1]. */
export function rasterizeStrokes(strokes, size = 28) {
  const lines = (strokes || []).map(s => (Array.isArray(s) ? s : s && s.points) || []).filter(s => s.length);
  const img = new Float32Array(size * size);
  if (!lines.length) return img;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const s of lines) {
    for (const p of s) {
      x0 = Math.min(x0, p.x); y0 = Math.min(y0, p.y);
      x1 = Math.max(x1, p.x); y1 = Math.max(y1, p.y);
    }
  }
  const span = Math.max(x1 - x0, y1 - y0, 1e-6), k = (size - 3.5) / span;
  const ox = (size - (x1 - x0) * k) / 2, oy = (size - (y1 - y0) * k) / 2;
  const segs = [];
  for (const s of lines) {
    const pts = s.map(p => [(p.x - x0) * k + ox, (p.y - y0) * k + oy]);
    if (pts.length === 1) pts.push([pts[0][0] + .01, pts[0][1]]);
    for (let i = 1; i < pts.length; i++) segs.push(pts[i - 1][0], pts[i - 1][1], pts[i][0], pts[i][1]);
  }
  const LINE = 1.2;
  for (let n = 0; n < segs.length; n += 4) {
    const ax = segs[n], ay = segs[n + 1], bx = segs[n + 2], by = segs[n + 3];
    const dx = bx - ax, dy = by - ay, L2 = dx * dx + dy * dy || 1e-9;
    const minX = Math.max(0, Math.floor(Math.min(ax, bx) - 2)), maxX = Math.min(size - 1, Math.ceil(Math.max(ax, bx) + 2));
    const minY = Math.max(0, Math.floor(Math.min(ay, by) - 2)), maxY = Math.min(size - 1, Math.ceil(Math.max(ay, by) + 2));
    for (let y = minY; y <= maxY; y++) {
      for (let x = minX; x <= maxX; x++) {
        const px = x + .5, py = y + .5;
        const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / L2));
        const ex = ax + dx * t - px, ey = ay + dy * t - py;
        const v = Math.max(0, Math.min(1, LINE - Math.hypot(ex, ey)));
        const idx = y * size + x;
        if (v > img[idx]) img[idx] = v;
      }
    }
  }
  return img;
}

/** Extracts 53 spatial + geometric descriptors from a 28x28 sketch bitmap or strokes array. */
export function sketchFeatures(sketch, out = new Float32Array(IN_SKETCH_DIM)) {
  out.fill(0);
  if (!sketch) return out;
  let img;
  if (Array.isArray(sketch)) img = rasterizeStrokes(sketch, 28);
  else if (sketch.length === 784) img = sketch;
  else if (sketch.data && sketch.width) {
    const w = sketch.width, h = sketch.height, d = sketch.data;
    img = new Float32Array(784);
    for (let y = 0; y < 28; y++) {
      for (let x = 0; x < 28; x++) {
        const sx = Math.min(w - 1, Math.floor((x + .5) * w / 28)), sy = Math.min(h - 1, Math.floor((y + .5) * h / 28));
        const o = (sy * w + sx) * 4;
        img[y * 28 + x] = Math.max(d[o], d[o + 1], d[o + 2]) / 255 * (d[o + 3] / 255);
      }
    }
  } else return out;

  // 6x6 coarse grid (36 floats) + bounding extents per vertical band
  const counts = new Float32Array(36);
  let total = 0, ySum = 0, mx = 28, Mx = -1, my = 28, My = -1;
  const rowSum = new Float32Array(4), colSum = new Float32Array(4);
  const bandMinX = [28, 28, 28], bandMaxX = [-1, -1, -1];
  let centerInk = 0, bottomCenterInk = 0;
  for (let y = 0; y < 28; y++) {
    const gy = Math.min(5, Math.floor((y * 6) / 28));
    const b4y = Math.min(3, Math.floor((y * 4) / 28));
    const b3y = Math.min(2, Math.floor((y * 3) / 28));
    for (let x = 0; x < 28; x++) {
      const v = Math.max(0, Math.min(1, img[y * 28 + x]));
      if (v <= 0) continue;
      const gx = Math.min(5, Math.floor((x * 6) / 28));
      const b4x = Math.min(3, Math.floor((x * 4) / 28));
      const ci = gy * 6 + gx;
      out[ci] += v; counts[ci]++;
      rowSum[b4y] += v; colSum[b4x] += v;
      total += v;
      ySum += v * y;
      if (v > .15) {
        if (x < mx) mx = x; if (x > Mx) Mx = x;
        if (y < my) my = y; if (y > My) My = y;
        if (x < bandMinX[b3y]) bandMinX[b3y] = x;
        if (x > bandMaxX[b3y]) bandMaxX[b3y] = x;
      }
      if (x >= 10 && x <= 17 && y >= 10 && y <= 17) centerInk += v;
      if (x >= 10 && x <= 17 && y >= 16 && y <= 26) bottomCenterInk += v;
    }
  }
  if (total <= 1e-5) { out.fill(0); return out; }

  let gMax = 1e-5;
  for (let i = 0; i < 36; i++) {
    out[i] = counts[i] ? out[i] / counts[i] : 0;
    if (out[i] > gMax) gMax = out[i];
  }
  for (let i = 0; i < 36; i++) out[i] /= gMax;

  const rMax = Math.max(1e-5, ...rowSum), cMax = Math.max(1e-5, ...colSum);
  for (let i = 0; i < 4; i++) {
    out[36 + i] = rowSum[i] / rMax;
    out[40 + i] = colSum[i] / cMax;
  }

  const bw = Math.max(1, Mx - mx + 1), bh = Math.max(1, My - my + 1);
  out[44] = 0.5 + 0.5 * ((bw - bh) / Math.max(bw, bh)); // aspect: <0.5 tall, >0.5 wide

  let symDiff = 0;
  for (let y = 0; y < 28; y++) {
    for (let x = 0; x < 14; x++) symDiff += Math.abs(img[y * 28 + x] - img[y * 28 + (27 - x)]);
  }
  out[45] = Math.max(0, 1 - symDiff / (total * 1.1)); // bilateral symmetry
  out[46] = Math.min(1, total / 240); // fill density
  const wTop = bandMaxX[0] >= bandMinX[0] ? (bandMaxX[0] - bandMinX[0] + 1) / bw : 0;
  const wMid = bandMaxX[1] >= bandMinX[1] ? (bandMaxX[1] - bandMinX[1] + 1) / bw : 0;
  const wBot = bandMaxX[2] >= bandMinX[2] ? (bandMaxX[2] - bandMinX[2] + 1) / bw : 0;
  out[47] = Math.min(1, wTop);
  out[48] = Math.min(1, wMid);
  out[49] = Math.min(1, wBot);
  out[50] = Math.max(0, 1 - Math.min(1, (bottomCenterInk + centerInk * 0.5) / 36)); // hollowness
  out[51] = Math.max(0, Math.min(1, (ySum / total - my) / bh)); // vertical center of mass (low = top-heavy axe/hammer, high = bottom-heavy cone/crystal)
  out[52] = Math.max(0, Math.min(1, 0.5 + 0.5 * (wTop - wBot))); // top-vs-bottom width balance
  return out;
}

const FREQS = [1.13, 2.71, 4.37, 7.19, 11.41, 17.83, 29.11, 43.07, 67.53, 97.19];
export function seedFeatures(seed = 0, out = new Float32Array(IN_SEED_DIM)) {
  const s = Number(seed) || 0;
  for (let i = 0; i < IN_SEED_DIM; i++) {
    out[i] = s === 0 ? 0.5 : 0.5 + 0.5 * Math.sin(s * FREQS[i] + i * 0.618);
  }
  return out;
}

/** Encodes `{ prompt, sketch, seed }` (or a string prompt / strokes array) into a Float32Array(176). */
export function encodeInput(input, opts = {}) {
  let prompt = '', sketch = null, seed = opts.seed ?? 0;
  if (typeof input === 'string') prompt = input;
  else if (Array.isArray(input) || ArrayBuffer.isView(input)) sketch = input;
  else if (input && typeof input === 'object') {
    prompt = input.prompt ?? input.text ?? input.query ?? '';
    sketch = input.sketch ?? input.strokes ?? input.bitmap ?? null;
    if (input.seed !== undefined && opts.seed === undefined) seed = input.seed;
  }
  const vec = new Float32Array(IN_DIM);
  const t = textFeatures(prompt);
  const sk = sketchFeatures(sketch);
  const sd = seedFeatures(seed);
  vec.set(t, 0);
  vec.set(sk, IN_TEXT_DIM);
  vec[IN_TEXT_DIM + IN_SKETCH_DIM] = prompt && prompt.trim() ? 1 : 0;
  let skSum = 0; for (let i = 0; i < IN_SKETCH_DIM; i++) skSum += sk[i];
  vec[IN_TEXT_DIM + IN_SKETCH_DIM + 1] = skSum > 1e-4 ? 1 : 0;
  vec.set(sd, IN_TEXT_DIM + IN_SKETCH_DIM + IN_FLAGS_DIM);
  return vec;
}

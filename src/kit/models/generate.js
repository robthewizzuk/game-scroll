// On-device Option A+B+C 3D asset generator inference (gs.models.generate).
// Runs a ~416 KB v3 int8/f32-hybrid neural network (gen-model.js, lazy-loaded on first use) in <1 ms on CPU:
// takes a text prompt, 2D sketch strokes / 28x28 bitmap, or both + seed, predicts a normalized 320-float
// ASSEMBLE_SCHEMA tensor, decodes it into an Option A+B+C AssetSpec, and builds the 3D asset via assemble().
// Kit use only: games reach it via gs.models.generate.
import { lazy } from '../lazy.js';
import { begin, end, forget, loading } from '../slices.js';
import { holdWorkers } from '../jobs.js';
import { ASSEMBLE_SCHEMA, decodeSpec, assemble } from './assemble.js';
import { IN_DIM, OUT_CONT_DIM, CAT_DEFS, SCULPT_KINDS, itemList, encodeInput } from './gen-features.js';
import { vehicle } from './vehicles.js';
import { simplifierReady } from './sculpt-arrays.js';
import { THING_KINDS, thingOf, thingSpec } from './gen-things.js';
import { coat } from './gen-detail.js';
import { changesOf, planOf, together, change, changeWord, countOf, listOf, arrange, AGED, NEWLY, SNOWY } from './gen-change.js';
import { styleOf } from './gen-styles.js';
import { crestFor, isSymbol } from './gen-crests.js';
import { CREATURE_LIKES, CREATURE_SIZES } from './creature-shapes.js';
import { warmCreatures } from './creature.js';
import { Doodle, loadDoodle } from '../doodle.js';
import { PROPS } from './props.js';
import { patterned, PATTERN_PHRASE } from './gen-patterns.js';
import { placeOf, partsKept, layPlace } from './gen-places.js';
import { learnWords, forgetWords, learnt, withLearnt } from './gen-learn.js';
import { Box3, Vector3 } from 'three';
import { clone as cloneRig } from 'three/examples/jsm/utils/SkeletonUtils.js';

// (the simplifier comes in with the weights: a generated sculpt is thinned the same wherever it is made)
// (and the word map: words it never saw, to the names it knows, gen-words.js)
const model = lazy('3D generator', () => Promise.all([import('./gen-model.js'), import('./gen-words.js'), simplifierReady.catch(() => {})]).then(([m, w]) => ({ ...unpack(m.GEN_MODEL), ...taughtToo(wordMap(w)) })));
function wordMap({ WORDS, NAMES, COLOURS, KEEP = [], REAL = null, TAUGHT = '' }) {
  const map = new Map();
  for (const r of WORDS.split(',')) { const [w, rest] = r.split(':'), sure = rest.endsWith('!'), stand = rest.endsWith('~'), [n, c] = rest.replace(/[!~]$/, '').split('.'); map.set(w, { as: NAMES[+n], colour: c === undefined ? null : COLOURS[+c], ...(sure ? { sure } : {}), ...(stand ? { stand } : {}) }); }   // ('!': the word is that, 'a ruby' a red gem; '~': a stand-in of its family, 'nachos' food, 'a condor' a bird)
  const keep = KEEP.length ? new RegExp(`\\b(${KEEP.join('|')})(e?s)?\\b`, 'gi') : null;
  let real = null;
  if (REAL) { const bin = atob(REAL.bits), bits = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) bits[i] = bin.charCodeAt(i); real = { ...REAL, bits }; }
  const taught = {};   // (the names it learnt for each builder's kind and old shape: 'sculpt.shield' is 'kite shield', 'heater shield'...)
  for (const r of TAUGHT ? TAUGHT.split(';') : []) { const [k, ns] = r.split(':'); taught[k] = ns.split('|'); }
  return { map, keep, real, taught };
}
// the word map with the words taught by hand put in (TEACH): each a stand-in of its family, its colour from the first word;
// end: only as the thing itself, the last word ('a mint' is a sweet; 'a mint green mug' is read as before, was)
function taughtToo(w) {
  for (const [word, to] of Object.entries(TEACH)) { const [c, ...rest] = to.split(' '), colour = rest.length && NAMED_COLOUR[c] ? c : null; w.map.set(word, { as: colour ? rest.join(' ') : to, colour, stand: true, end: true, was: w.map.get(word) }); }
  return w;
}
// a real word near one it knows ('skull' by 'scull'): a Bloom filter (word-map.py bloom(), hashed the same way)
function realWord(net, w) {
  const r = net.real; if (!r) return false;
  let a = 0x811c9dc5, b = 0x01000193 ^ w.length;
  for (let i = 0; i < w.length; i++) { const c = w.charCodeAt(i); a = Math.imul(a ^ c, 0x01000193); b = Math.imul(b ^ c, 0x5bd1e995) ^ (b >>> 15); }
  a >>>= 0; b = (b | 1) >>> 0;
  for (let i = 0; i < r.k; i++) { const j = (a + i * b) % r.m; if (!(r.bits[j >> 3] & (1 << (j & 7)))) return false; }
  return true;
}

function unpack(raw) {
  const bin = atob(raw.data);
  const u8 = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
  const i8 = new Int8Array(u8.buffer);
  let scalesBuf = null;
  if (raw.scales) {
    const sb = atob(raw.scales);
    const su8 = new Uint8Array(sb.length);
    for (let i = 0; i < sb.length; i++) su8[i] = sb.charCodeAt(i);
    scalesBuf = new Float32Array(su8.buffer);
  }
  const W = {};
  for (const L of raw.layers) {
    const n = L.shape.reduce((a, b) => a * b, 1);
    const w = new Float32Array(n);
    if (L.dtype === 'f32' && scalesBuf) {
      const off = L.scaleOffset;
      for (let i = 0; i < n; i++) w[i] = scalesBuf[off + i];
    } else if (L.scaleOffset !== undefined && scalesBuf && L.shape.length === 2) {
      const rows = L.shape[0], cols = L.shape[1], off = L.offset, sOff = L.scaleOffset;
      for (let r = 0; r < rows; r++) {
        const s = scalesBuf[sOff + r], rowOff = r * cols;
        for (let c = 0; c < cols; c++) w[rowOff + c] = i8[off + rowOff + c] * s;
      }
    } else {
      const s = L.scale, off = L.offset;
      for (let i = 0; i < n; i++) w[i] = i8[off + i] * s;
    }
    W[L.name] = w;
  }
  return {
    version: raw.version || 1,
    protoTemp: raw.protoTemp || 3.0,
    inDim: raw.inDim || IN_DIM,
    hidden: raw.hidden || 256,
    outCont: raw.outCont || OUT_CONT_DIM,
    outCat: raw.outCat,
    items: raw.items || 0,
    things: raw.things || null,   // (the everyday things' keys, in the order it learned them)
    domainKinds: raw.domainKinds || null,   // (the builders' kinds, in the order it learned them)
    words: new Set((raw.words || '').split(' ').filter(Boolean)),
    W,
  };
}

// (the inputs that are 0 are left out: after a ReLU about half of them, and most of a prompt's own inputs. Adding w * 0 to
// a sum leaves it as it was, to the last bit, unless the sum is still -0; a row whose bias is -0 is summed in full)
const NZ = new Int32Array(1024);
function matvecAdd(x, W, b, outDim, inDim) {
  const out = new Float32Array(outDim), nz = inDim <= NZ.length ? NZ : new Int32Array(inDim);
  let m = 0;
  for (let c = 0; c < inDim; c++) if (x[c] !== 0) nz[m++] = c;
  for (let r = 0; r < outDim; r++) {
    let sum = b[r];
    const row = r * inDim;
    if (Object.is(sum, -0)) for (let c = 0; c < inDim; c++) sum += W[row + c] * x[c];
    else for (let k = 0; k < m; k++) { const c = nz[k]; sum += W[row + c] * x[c]; }
    out[r] = sum;
  }
  return out;
}

function sigmoidInPlace(v) {
  for (let i = 0; i < v.length; i++) {
    const z = v[i] > 20 ? 20 : v[i] < -20 ? -20 : v[i];
    v[i] = 1 / (1 + Math.exp(-z));
  }
  return v;
}

/** The network on one input: { yc, zk, zj } (zj: the item head, a score for every thing it can make). */
export function runForward(net, x) {
  // (the same input again, as a thing made in a few frames is asked for again each frame: the same answer, copied)
  let h = 2166136261; const u = new Uint32Array(x.buffer, x.byteOffset, x.byteLength >> 2);
  for (let i = 0; i < u.length; i++) h = Math.imul(h ^ u[i], 16777619);
  const kept = FORWARD.get(h), copy = f => ({ ...f, yc: f.yc.slice(), zk: f.zk.slice(), ...(f.zj ? { zj: f.zj.slice() } : {}) });
  if (kept && kept.net === net && kept.x.length === x.length && kept.x.every((v, i) => Object.is(v, x[i]))) return copy(kept.f);
  const f = forward(net, x);
  FORWARD.set(h, { net, x: Float32Array.from(x), f: copy(f) }); if (FORWARD.size > 256) FORWARD.delete(FORWARD.keys().next().value);
  return f;
}
const FORWARD = new Map();
function forward(net, x) {
  const { W, inDim, hidden, outCont, outCat, version, protoTemp } = net;
  const h1 = matvecAdd(x, W.w1, W.b1, hidden, inDim);
  for (let i = 0; i < hidden; i++) if (h1[i] < 0) h1[i] = 0;

  const a2 = matvecAdd(h1, W.w2, W.b2, hidden, hidden);
  const h2 = new Float32Array(hidden);
  for (let i = 0; i < hidden; i++) h2[i] = h1[i] + (a2[i] > 0 ? a2[i] : 0);

  const a3 = matvecAdd(h2, W.w3, W.b3, hidden, hidden);
  const h3 = new Float32Array(hidden);
  for (let i = 0; i < hidden; i++) h3[i] = h2[i] + (a3[i] > 0 ? a3[i] : 0);

  if (version >= 3 && W.wc_h && W.wg_c) {
    const ycHead = sigmoidInPlace(matvecAdd(h3, W.wc_h, W.bc_h, 96, hidden));
    const zkMain = matvecAdd(h3, W.wk_m, W.bk_m, 400, hidden);

    // Sharp prototype softmax over kind logits (slice [8..45]) isolates sculpt geometry from colour/wear bleed
    const K = 37;
    const pKind = new Float32Array(K);
    let maxL = -Infinity;
    for (let i = 0; i < K; i++) {
      const v = zkMain[8 + i] * protoTemp;
      pKind[i] = v;
      if (v > maxL) maxL = v;
    }
    let sumP = 0;
    for (let i = 0; i < K; i++) { const e = Math.exp(pKind[i] - maxL); pKind[i] = e; sumP += e; }
    const invP = 1 / (sumP || 1);
    for (let i = 0; i < K; i++) pKind[i] *= invP;

    const ycPrim = sigmoidInPlace(matvecAdd(pKind, W.wg_c, W.bg_c, 224, K));
    const zkPrim = matvecAdd(pKind, W.wg_k, W.bg_k, 369, K);

    const yc = new Float32Array(outCont);
    yc.set(ycHead, 0);
    yc.set(ycPrim, 96);

    const zk = new Float32Array(outCat);
    zk.set(zkMain.subarray(0, 48), 0);
    zk.set(zkPrim.subarray(0, 17), 48);
    zk.set(zkMain.subarray(48, 400), 65);
    zk.set(zkPrim.subarray(17, 369), 417);
    const zj = W.wj ? matvecAdd(h3, W.wj, W.bj, net.items, hidden) : null;
    return { yc, zk, zj };
  }

  const yc = sigmoidInPlace(matvecAdd(h3, W.wc, W.bc, outCont, hidden));
  const zk = matvecAdd(h3, W.wk, W.bk, outCat, hidden);
  return { yc, zk };
}

function sampleOrArgmax(logits, start, len, temp = 0, rng = Math.random) {
  if (!(temp > 0)) {
    let best = 0, bestV = logits[start];
    for (let i = 1; i < len; i++) {
      if (logits[start + i] > bestV) { bestV = logits[start + i]; best = i; }
    }
    return best;
  }
  let maxV = logits[start];
  for (let i = 1; i < len; i++) if (logits[start + i] > maxV) maxV = logits[start + i];
  const probs = new Float32Array(len);
  let sum = 0;
  for (let i = 0; i < len; i++) {
    const p = Math.exp((logits[start + i] - maxV) / temp);
    probs[i] = p;
    sum += p;
  }
  let r = rng() * sum;
  for (let i = 0; i < len; i++) {
    r -= probs[i];
    if (r <= 0) return i;
  }
  return len - 1;
}

function seededRng(seed) {
  let a = (Number(seed) || 1) >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** `force`: { d, k } the domain and kind to use (a guess from the item head) in place of the heads' own picks. */
export function packTensor320(yc, zk, o = {}, force = null) {
  const out = new Float32Array(yc);
  const temp = Math.max(0, Number(o.temperature) || 0);
  const rng = seededRng(o.seed ?? 1);

  let off = 0;
  const picks = {};
  for (const def of CAT_DEFS) {
    // Allow minor temperature variation on style/recipe/shape heads if requested, keep domain/kind crisp by default
    const t = (def.name === 'domain' || def.name === 'kind') ? Math.min(temp, 0.25) : temp;
    picks[def.name] = { def, idx: force && def.name === 'domain' ? force.d : force && def.name === 'kind' ? force.k : sampleOrArgmax(zk, off, def.n, t, rng) };
    off += def.n;
  }

  const DOMAINS = ASSEMBLE_SCHEMA.domains;
  const domIdx = Math.min(DOMAINS.length - 1, picks.domain.idx);
  const domain = DOMAINS[domIdx] || 'sculpt';
  const kinds = ASSEMBLE_SCHEMA.domainKinds[domain], learned = model.get().domainKinds?.[domain] || kinds;
  out[0] = domIdx / (DOMAINS.length - 1);
  if (kinds && kinds.length > 1) {
    // (the kind it learned by name, placed in today's list: a kind added since moves none of the others)
    const k = Math.max(0, kinds.indexOf(learned[Math.min(learned.length - 1, picks.kind.idx)]));
    out[1] = k / (kinds.length - 1);
  } else {
    out[1] = 0;
  }
  out[4] = picks.anchor.idx / (ASSEMBLE_SCHEMA.anchors.length - 1);
  out[8] = picks.shapeCount.idx / 16;
  out[9] = picks.matCount.idx / 3;

  const recN = ASSEMBLE_SCHEMA.recipes.length - 1;
  const maskN = ASSEMBLE_SCHEMA.maskKinds.length - 1;
  for (let s = 0; s < 4; s++) {
    const b = 16 + s * 20;
    out[b] = picks[`s${s}_type`].idx / 3;
    out[b + 1] = Math.min(recN, picks[`s${s}_recA`].idx) / recN;
    out[b + 2] = Math.min(recN, picks[`s${s}_recB`].idx) / recN;
    out[b + 3] = Math.min(maskN, picks[`s${s}_mask`].idx) / maskN;
  }
  const primN = ASSEMBLE_SCHEMA.primitiveKinds.length - 1;
  for (let i = 0; i < 16; i++) {
    const b = 96 + i * 14;
    out[b] = Math.min(primN, picks[`p${i}_kind`].idx) / primN;
    out[b + 1] = picks[`p${i}_slot`].idx / 3;
    out[b + 2] = picks[`p${i}_flag`].idx / 3;
  }
  return out;
}

function softmaxTopProb(logits, off, n) {
  let mx = -Infinity;
  for (let i = 0; i < n; i++) if (logits[off + i] > mx) mx = logits[off + i];
  let sum = 0;
  for (let i = 0; i < n; i++) sum += Math.exp(logits[off + i] - mx);
  return sum > 0 ? 1 / sum : 0;
}

function extractStrokes(input) {
  if (Array.isArray(input) && input.length) return input;
  if (input && typeof input === 'object' && !ArrayBuffer.isView(input)) {
    const sk = input.sketch ?? input.strokes;
    if (Array.isArray(sk) && sk.length) return sk;
  }
  return null;
}

function hasPromptText(input) {
  if (typeof input === 'string') return input.trim().length > 0;
  if (input && typeof input === 'object' && !ArrayBuffer.isView(input)) {
    const p = input.prompt ?? input.text;
    return typeof p === 'string' && p.trim().length > 0;
  }
  return false;
}

// A drawing named by gs.doodle (its Quick, Draw! model of 200 things) is made as that thing: a drawn cat is 'a cat' from the
// creature builder, not the strokes made solid. Only when it is sure (DRAWN_SURE of all it knows, or of `among`) and the
// generator makes the thing by its name; shapes and what it can't make stay the drawing, as before (freeform, or the
// network's own guess). The doodle model (about 440 KB) is fetched the first time a drawing comes in: generate.make()
// waits for it, generate.load({ drawings: true }) loads it ahead, and a drawing given to generate() before it has come
// is made as before. Measured on 660 real drawings of 22 things: 522 of 597 named when it was sure were right (87 in
// 100); before, 3 of the 660 came out as the thing drawn. A game that wants the strokes themselves passes mode:
// 'freeform', and doodle: false keeps it to the network alone.
const DRAWN_SURE = .45;
const DRAWN_NOT = new Set(['smiley face', 'circle', 'square', 'eye', 'hand', 'moustache', 'rain', 'tornado', 'mermaid', 'angel', 'church', 'tooth']);   // (a shape, a face, or a thing it would make as another)
let doodler = null, doodleAsked = false;
function drawnAs(input, o = {}) {
  if (o.doodle === false || o.mode === 'freeform' || hasPromptText(input)) return null;
  const strokes = extractStrokes(input); if (!strokes) return null;
  if (!doodler) {
    try { doodler = new Doodle(); } catch (e) { if (!doodleAsked) { doodleAsked = true; loadDoodle().catch(() => { doodleAsked = false; }); } return null; }
  }
  const among = Array.isArray(o.among) ? o.among : null;
  for (const g of doodler.guess(strokes, among ? { among } : {}).slice(0, 3)) {
    if (g.sure < DRAWN_SURE) return null;
    if (DRAWN_NOT.has(g.name)) return null;
    const u = generate.understood(g.name);
    if (u.sure && u.thing) return { name: g.name, sure: Number(g.sure.toFixed(3)) };
  }
  return null;
}
const drawnGuesses = (input, o, n) => {
  if (o.doodle === false || hasPromptText(input) || !extractStrokes(input) || !doodler) return [];
  const among = Array.isArray(o.among) ? o.among : null;
  return doodler.guess(extractStrokes(input), among ? { among } : {}).filter(g => !DRAWN_NOT.has(g.name) && g.sure >= .05).slice(0, n * 2)
    .filter(g => { const u = generate.understood(g.name); return u.sure && u.thing; }).slice(0, n);
};

function rdp(pts, eps) {
  if (pts.length <= 3) return pts;
  let dmax = 0, idx = 0;
  const [ax, ay] = pts[0], [bx, by] = pts[pts.length - 1];
  const dx = bx - ax, dy = by - ay, L = Math.hypot(dx, dy) || 1e-9;
  for (let i = 1; i < pts.length - 1; i++) {
    const d = Math.abs(dy * pts[i][0] - dx * pts[i][1] + bx * ay - by * ax) / L;
    if (d > dmax) { dmax = d; idx = i; }
  }
  if (dmax > eps) {
    const l = rdp(pts.slice(0, idx + 1), eps), r = rdp(pts.slice(idx), eps);
    return l.slice(0, -1).concat(r);
  }
  return [pts[0], pts[pts.length - 1]];
}

function signedArea(pts) {
  let a = 0;
  for (let i = 0; i < pts.length; i++) {
    const [x0, y0] = pts[i], [x1, y1] = pts[(i + 1) % pts.length];
    a += x0 * y1 - x1 * y0;
  }
  return a * 0.5;
}

// half the width of a closed outline at each height, bottom to top: the profile a round thing is spun from
function halfWidths(poly, n = 24) {
  let y0 = Infinity, y1 = -Infinity, cx0 = Infinity, cx1 = -Infinity;
  for (const [x, y] of poly) { y0 = Math.min(y0, y); y1 = Math.max(y1, y); cx0 = Math.min(cx0, x); cx1 = Math.max(cx1, x); }
  const prof = [[0, y0]];
  for (let i = 1; i < n; i++) {
    const y = y0 + (y1 - y0) * i / n; let lo = Infinity, hi = -Infinity;
    for (let a = 0, b = poly.length - 1; a < poly.length; b = a++) {
      const [ax, ay] = poly[b], [bx, by] = poly[a];
      if ((ay <= y) !== (by <= y)) { const x = ax + (y - ay) / (by - ay) * (bx - ax); lo = Math.min(lo, x); hi = Math.max(hi, x); }
    }
    if (hi > lo) prof.push([(hi - lo) / 2, y]);
  }
  prof.push([0, y1]);
  return { prof, axis: (cx0 + cx1) / 2 };
}
// an open stroke that starts and ends on one upright line, all to one side of it: half of a round thing's outline
function halfOutline(raw) {
  const [ax] = raw[0], [bx] = raw[raw.length - 1], axis = (ax + bx) / 2;
  let ylo = Infinity, yhi = -Infinity, far = 0, side = 0;
  for (const [x, y] of raw) { ylo = Math.min(ylo, y); yhi = Math.max(yhi, y); far = Math.max(far, Math.abs(x - axis)); side += Math.sign(x - axis); }
  const same = raw.filter(([x]) => Math.sign(x - axis) === Math.sign(side) || Math.abs(x - axis) < .03).length / raw.length;
  return Math.abs(ax - bx) < .1 && far > .12 && yhi - ylo > .3 && same > .9 ? axis : null;
}

/**
 * Strokes made solid. shape: 'flat' (a closed outline cut out and bevelled, like a cookie), 'puffy' (blown up like a
 * cushion), 'round' (spun round its upright middle: a vase; an open stroke that starts and ends on one upright line is
 * half of one), or 'auto' (the default: a half outline is spun, a closed outline is puffy when it is fat and flat
 * when it is thin, like a sword or a star). Open strokes are rods.
 */
function strokesToFreeformShapes(rawStrokes, matCount = 1, depth = 0.16, bevel = 0.026, shape = 'auto') {
  const lines = (rawStrokes || []).map(s => (Array.isArray(s) ? s : s && s.points) || []).filter(s => s.length >= 2);
  if (!lines.length) return null;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const s of lines) {
    for (const p of s) {
      x0 = Math.min(x0, p.x); y0 = Math.min(y0, p.y);
      x1 = Math.max(x1, p.x); y1 = Math.max(y1, p.y);
    }
  }
  const span = Math.max(x1 - x0, y1 - y0, 1e-6);
  const cx = (x0 + x1) * 0.5;
  const slots = Math.max(1, matCount);
  const shapes = [];
  let closedCount = 0;

  lines.forEach((s, idx) => {
    const raw = [];
    for (const p of s) {
      const nx = (p.x - cx) / span, ny = (y1 - p.y) / span;
      if (!raw.length || Math.hypot(nx - raw[raw.length - 1][0], ny - raw[raw.length - 1][1]) > 0.016) raw.push([nx, ny]);
    }
    if (raw.length < 2) return;
    const endDist = Math.hypot(raw[0][0] - raw[raw.length - 1][0], raw[0][1] - raw[raw.length - 1][1]);
    const isClosed = raw.length >= 4 && endDist < 0.24;
    const slot = idx % slots;
    const lathe = (prof, axis) => {
      let p = rdp(prof, 0.008);
      if (p.length > 40) { const st = p.length / 40; p = Array.from({ length: 40 }, (_, k) => p[Math.floor(k * st)]).concat([p[p.length - 1]]); }
      if (p[0][1] > p[p.length - 1][1]) p = p.slice().reverse();   // (bottom to top: its faces outward)
      shapes.push({ lathe: p.map(([r, y]) => [Number(r.toFixed(4)), Number(y.toFixed(4))]), seg: 32, at: [Number(axis.toFixed(4)), 0, 0], material_slot_id: slot });
    };
    if (!isClosed && (shape === 'round' || shape === 'auto')) {
      const axis = halfOutline(raw);
      if (axis !== null) {
        const prof = raw.map(([x, y]) => [Math.abs(x - axis), y]);
        prof[0] = [0, prof[0][1]]; prof[prof.length - 1] = [0, prof[prof.length - 1][1]];
        lathe(prof, axis); closedCount++; return;
      }
    }

    if (isClosed) {
      let poly = endDist < 0.02 ? raw.slice(0, -1) : raw;
      poly = rdp(poly, 0.012);
      if (poly.length > 48) {
        const step = poly.length / 48;
        poly = Array.from({ length: 48 }, (_, k) => poly[Math.floor(k * step)]);
      }
      if (poly.length >= 3) {
        let area = signedArea(poly);
        if (Math.abs(area) > 0.004) {
          if (area < 0) poly = poly.slice().reverse();
          let bx0 = Infinity, bx1 = -Infinity, by0 = Infinity, by1 = -Infinity;
          for (const [x, y] of poly) { bx0 = Math.min(bx0, x); bx1 = Math.max(bx1, x); by0 = Math.min(by0, y); by1 = Math.max(by1, y); }
          const w = bx1 - bx0, h = by1 - by0, fat = Math.abs(area) / (w * h || 1) > .5 && Math.min(w, h) > .3 * Math.max(w, h);
          if (shape === 'round') { const { prof, axis } = halfWidths(poly); lathe(prof, axis); closedCount++; return; }
          if (shape === 'puffy' || (shape === 'auto' && fat)) {
            shapes.push({
              puff: poly.map(([x, y]) => [Number(x.toFixed(4)), Number(y.toFixed(4))]),
              depth: Number(Math.max(depth, .42 * Math.min(w, h)).toFixed(4)),
              at: [0, 0, closedCount === 0 ? 0 : (closedCount % 2 ? 0.03 : -0.03)],
              material_slot_id: slot,
            });
            closedCount++;
            return;
          }
          const d = Math.max(0.04, depth * (closedCount === 0 ? 1 : 0.72));
          const b = Math.min(d * 0.35, bevel);
          shapes.push({
            extrude: poly.map(([x, y]) => [Number(x.toFixed(4)), Number(y.toFixed(4))]),
            depth: Number(d.toFixed(4)),
            bevel: Number(b.toFixed(4)),
            taper: 0.14,
            at: [0, 0, closedCount === 0 ? 0 : (closedCount % 2 ? 0.02 : -0.02)],
            material_slot_id: slot,
          });
          closedCount++;
          return;
        }
      }
    }

    // Open stroke (or thin stroke): build smooth connected rigid capsules along simplified polyline
    const simp = rdp(raw, 0.018);
    const maxSegs = Math.min(simp.length - 1, 14);
    const r = Math.max(0.022, depth * 0.22);
    for (let i = 0; i < maxSegs; i++) {
      const a = simp[i], b = simp[i + 1];
      if (Math.hypot(b[0] - a[0], b[1] - a[1]) < 0.012) continue;
      shapes.push({
        capsule: [[Number(a[0].toFixed(4)), Number(a[1].toFixed(4)), 0], [Number(b[0].toFixed(4)), Number(b[1].toFixed(4)), 0]],
        r: Number(r.toFixed(4)),
        rigid: true,
        material_slot_id: slot,
      });
    }
  });

  return shapes.length ? shapes : null;
}

let ITEMS = null;
const KNOWN_THING = new Set(THING_KINDS);
// (the everyday things in the order the weights learned them, by name: one added to or taken from gen-things.js since
// the network was taught is never guessed rather than shifting every other thing's guess by one)
const items = () => ITEMS || (ITEMS = itemList(ASSEMBLE_SCHEMA.domains, model.get().domainKinds || ASSEMBLE_SCHEMA.domainKinds, model.get().things || THING_KINDS));   // (by what it learned: a kind added since is never guessed, nor shifts the rest)

function softmax(v, off = 0, n = v.length - off) {
  let mx = -Infinity;
  for (let i = 0; i < n; i++) if (v[off + i] > mx) mx = v[off + i];
  const out = new Float32Array(n);
  let sum = 0;
  for (let i = 0; i < n; i++) sum += (out[i] = Math.exp(v[off + i] - mx));
  for (let i = 0; i < n; i++) out[i] /= sum || 1;
  return out;
}

/** How sure the network is of each thing it can make, best first: [{ item, p }]. With the item head (one score a
 * (domain, kind)); a model without it multiplies the domain and kind heads, keeping kinds the domain has. */
function ranked(zk, zj) {
  const list = items();
  let p;
  if (zj) p = softmax(zj);
  else {
    const pd = softmax(zk, 0, 8), pk = softmax(zk, 8, 37);
    p = new Float32Array(list.length);
    let sum = 0;
    list.forEach((t, i) => { sum += (p[i] = pd[t.d] * pk[t.k]); });
    for (let i = 0; i < p.length; i++) p[i] /= sum || 1;
  }
  return list.slice(0, p.length).map((item, i) => ({ item, p: p[i] })).filter(r => (r.item.thing ? KNOWN_THING.has(r.item.kind) : !ASSEMBLE_SCHEMA.domainKinds[r.item.domain] || ASSEMBLE_SCHEMA.domainKinds[r.item.domain].includes(r.item.kind))).sort((a, b) => b.p - a.p);   // (weights made before the everyday things: without them)
}

/** The sculpt geometry head as if sure of archetype k (one column of its weights: 593 numbers, not the whole network). */
function protoFor(net, yc, zk, k) {
  const { W } = net, K = 37, Y = new Float32Array(yc), Z = new Float32Array(zk);
  for (let i = 0; i < 224; i++) Y[96 + i] = 1 / (1 + Math.exp(-(W.wg_c[i * K + k] + W.bg_c[i])));
  for (let i = 0; i < 369; i++) Z[i < 17 ? 48 + i : 400 + i] = W.wg_k[i * K + k] + W.bg_k[i];
  return { yc: Y, zk: Z };
}

/** The tensor for one guess: its domain and kind, and for a sculpt the geometry head's shapes for that archetype. */
function tensorFor(net, x, fwd, item, o) {
  const { yc, zk } = item.domain === 'sculpt' && net.version >= 3 && net.W.wg_c ? protoFor(net, fwd.yc, fwd.zk, item.k) : fwd;
  return packTensor320(yc, zk, o, { d: item.d, k: item.k });
}

function inferWithConfidence(input, o = {}) {
  const net = model.get();
  const x = encodeInput(input, o);
  const fwd = runForward(net, x);
  if (fwd.zj) {
    // (a thing the prompt names is the one made, whatever else its words brought to mind: 'a knight shield' is a shield)
    const list = ranked(fwd.zk, fwd.zj), named = o.named ? list.find(r => r.item === o.named.item) || (o.named.item.untaught ? { item: o.named.item, p: 0 } : null) : null, best = named || list[0];
    if (named && list[0] !== named && o.named.bare && o.named.bare !== tokens(promptOf(input)).join(' ')) return inferWithConfidence(withPrompt(input, o.named.bare), { ...o, named: { ...o.named, bare: null } });   // (it had another thing in mind: read without it)
    return { tensor: best.item.thing ? packTensor320(fwd.yc, fwd.zk, o) : tensorFor(net, x, fwd, best.item, o), confidence: named ? (o.named.sure ? 1 : Math.min(best.p, GUESSED)) : best.p, thing: best.item.thing ? best.item.kind : null, kind: best.item.thing ? null : best.item.kind };
  }
  const tensor = packTensor320(fwd.yc, fwd.zk, o);
  const pDom = softmaxTopProb(fwd.zk, 0, 8);
  const pKind = softmaxTopProb(fwd.zk, 8, 37);
  return { tensor, confidence: pDom * pKind };
}

// The network's colours to steps of 8 (of 255): a colour a hair different is the same colour to the eye, and the same
// texture to the materials' memory, so asking again (another seed, a plural) paints nothing new
const step8 = h => '#' + [1, 3, 5].map(i => Math.min(248, Math.round(parseInt(h.slice(i, i + 2), 16) / 8) * 8).toString(16).padStart(2, '0')).join('');
function steady(v) {
  if (typeof v === 'string') return /^#[0-9a-f]{6}$/i.test(v) ? step8(v) : v;
  if (Array.isArray(v)) return v.map(steady);
  if (v && typeof v === 'object') { const o = {}; for (const k in v) o[k] = k === 'shapes' ? v[k] : steady(v[k]); return o; }
  return v;
}

const POTION_GLOW = .35;   // (build-dataset.mjs: a potion's crystal)
function buildFinalSpec(input, o = {}, inferred = null) {
  const { tensor, confidence, thing, kind } = inferred || inferWithConfidence(input, o);
  // an everyday thing (gen-things.js) is drawn as its code says; the network only said which one
  const strokes = extractStrokes(input);
  const spec = thing && !(o.mode === 'freeform' && strokes) ? thingSpec(thing, { seed: o.seed }) : steady(decodeSpec(tensor, o));   // (freeform is for a drawing: a prompt alone is still its thing)
  const mode = o.mode ?? 'auto';
  const thresh = o.freeformThreshold ?? 0.42;
  const useFreeform = !!strokes && (
    mode === 'freeform' ||
    (mode === 'auto' && !hasPromptText(input) && confidence < thresh)
  );
  if (useFreeform) {
    // a drawing of a few strokes read as a thing it knows (a sword: a blade, a guard and a grip) gets as many stuffs as
    // that thing has, up to one a stroke: the network's own count for a drawing is its weakest guess, and a retraining
    // took a drawn sword from three stuffs to one (all of it one blue crystal)
    let mats = spec.materials || [];
    const lines = strokes.filter(t => ((Array.isArray(t) ? t : t?.points) || []).length >= 2).length;
    if (kind && lines > mats.length) {
      const own = buildFinalSpec(kind, { seed: o.seed }).spec.materials || [];
      if (own.length > mats.length) mats = [...mats, ...own.slice(mats.length, Math.min(own.length, lines))];
    }
    const shapes = strokesToFreeformShapes(strokes, mats.length || 1, o.depth ?? 0.16, o.bevel ?? 0.026, o.shape ?? 'auto');
    if (shapes) {
      const out = {
        ...spec,
        ...(mats.length ? { materials: mats } : {}),
        domain: 'sculpt',
        shapes,
        anchor: o.anchor ?? 'bottom',
        targetSize: o.targetSize ?? 1.15,
        freeform: true,
        confidence: Number(confidence.toFixed(3)),
      };
      delete out.kind;
      // a drawing read as a potion bottle glows faintly, as every potion it learned did (0.35: under the line where a
      // network's glow shows, so it only came through when the network overshot)
      const m0 = out.materials?.[0];
      if (kind === 'potion' && Array.isArray(m0) && m0[0] === 'crystal' && !(m0[1]?.glow > 0)) out.materials = [['crystal', { ...m0[1], glow: POTION_GLOW }], ...out.materials.slice(1)];
      return { spec: out, tensor };
    }
  }
  return { spec: { ...spec, confidence: Number(confidence.toFixed(3)) }, tensor };
}

/**
 * Generates a 3D asset (`THREE.Group`) live on-device from a text prompt, 2D sketch strokes, or both.
 * On first call, triggers lazy loading of the compact ~416 KB int8 weights (`StillLoading` during card load).
 * Preload explicitly with `await gs.models.generate.load()`.
 * Pass `{ mode: 'freeform' }` (or leave default `'auto'` on novel sketches) to extrude arbitrary 2D strokes directly
 * into a beveled 3D sculpt skinned with the predicted Option B PBR material.
 */
// Words that name a colour outright (from the dataset's colours, without the ones that also name a stuff: steel, ice, oak...)
// A builder's thing in a named colour gets that colour exactly (the network's own colour is a guess near it: a yellow
// taxi came out lime): the dataset's colour words and the everyday ones it never had (pink, grey, navy...)
const NAMED_COLOUR = {
  red: '#c82d2d', crimson: '#a51d2a', scarlet: '#d4282a', ruby: '#a8122f', maroon: '#6a1a22', blue: '#2a66c8', azure: '#3a8ee8', cobalt: '#1f4fb0',
  sapphire: '#1d3f9a', navy: '#1c2a52', green: '#2f8c48', emerald: '#1f9a5e', jade: '#3aa87a', viridian: '#2a7a64', lime: '#8acb32', olive: '#6b7030',
  yellow: '#f0c022', amber: '#e89a1c', topaz: '#e0a828', golden: '#d4a537', gold: '#d4a537', gilded: '#d4a537', cyan: '#2ccde0', aqua: '#36d0d8', teal: '#1f8a8a',
  turquoise: '#2ab8b0', violet: '#8a4ad8', purple: '#7a3cc0', amethyst: '#9a62d2', pink: '#ec7fae', magenta: '#c83c9a', silver: '#c8ccd2',
  chrome: '#e2e6ea', white: '#ecebe6', cream: '#eee2c4', beige: '#d8c8a4', grey: '#85898e', gray: '#85898e', black: '#1c1d21', obsidian: '#1e1b26',
  ebony: '#2a2220', copper: '#b86b3e', bronze: '#9a7038', orange: '#e8722a', brown: '#6e4a2c', walnut: '#5a3a22', tan: '#c4a57a',
};
const COLOUR_WORD = new RegExp(`\\b(${Object.keys(NAMED_COLOUR).join('|')})\\b`, 'i');
// Words that name what a thing is made of or covered in (the dataset's finishes, without wood: the wooden props are already wood)
const SURFACE_WORD = /\b(diamond[ -]plated?|tread[ -]?plated?|chequer[ -]?plated?|checker[ -]?plated?|rust|rusty|rusted|corroded|runic|runes?|crystal|crystalline|quartz|dragonscale|scaled|scales|reptile|striped|stripes|hazard|emblem|heraldic|crested|metallic|metal|forged|stone|granite|marble|brick|masonry|concrete|cement|cobbled|cobbles?|cobblestones?|tiled|tiles?|mosaic|asphalt|tarmac|corrugated|galvani[sz]ed|zinc|epoxy|tarp|tarpaulin|canvas|hull|riveted|armou?red|painted|gunmetal|parkeri[sz]ed|anodi[sz]ed|polymer|stippled|palm|skin|fleshy|plastic|fibreglass|rubber|leather|fabric|cloth|woolly|knitted|woven|cardboard|paper|carbon|snow|sand|mud|dirt|straw|thatched|bark|glass|ice|steel|iron|tin|granite|rock|marbled|resin|bitumen|peel|peely|seeded|seedy|crust|crusty)\b/i;
// Metals named as a colour ('golden pistol', 'silver sword'): on a weapon or a prop they go on its metal parts
const METAL_WORD = { gold: '#d4a537', golden: '#d4a537', gilded: '#d4a537', silver: '#c8ccd2', chrome: '#e2e6ea', copper: '#b86b3e', bronze: '#9a7038', brass: '#b8913a' };
// Words for a vehicle's style that are not the style's own name ('fire engine' is a fire truck)
const STYLE_WORD = {
  car: { cab: 'taxi', cop: 'police', hatchback: 'hatch', sedan: 'saloon', wagon: 'estate', race: 'sports', racing: 'sports', sport: 'sports' },
  truck: { engine: 'fire', flatbed: 'flat', lorry: null, army: 'canvas' },
  bus: { decker: 'double', school: 'city' },
  bike: { motocross: 'dirt', moped: 'scooter', motorbike: 'road', motorcycle: 'road' },
  boat: { rowing: 'rowboat', speedboat: 'motor', motorboat: 'motor', dinghy: 'rowboat', lifeboat: 'patrol' },
  plane: { fighter: 'jet', airliner: 'jet', aeroplane: 'prop' },
  helicopter: { ambulance: 'medic', air: 'medic' },
};
const promptOf = input => typeof input === 'string' ? input : (input && typeof input === 'object' && !ArrayBuffer.isView(input) && typeof (input.prompt ?? input.text) === 'string' ? input.prompt ?? input.text : '');
const withPrompt = (input, prompt) => typeof input === 'string' ? prompt : { ...input, prompt, text: undefined };
// a word's own forms: 'mice' 'knives' 'berries' 'boxes' 'cats' are 'mouse' 'knife' 'berry' 'box' 'cat'
const IRREGULAR = { mice: 'mouse', geese: 'goose', teeth: 'tooth', feet: 'foot', men: 'man', women: 'woman', children: 'child', cacti: 'cactus', fungi: 'fungus', dice: 'dice', oxen: 'ox' };
const formsOf = w => [w, IRREGULAR[w], w.replace(/ies$/, 'y'), w.replace(/ves$/, 'fe'), w.replace(/ves$/, 'f'), w.replace(/es$/, ''), w.replace(/s$/, '')].filter(Boolean);
// words that are never a thing misspelt ('with' is not 'wish')
const PLAIN = new Set(('a an the some my your his her its our their this that these those one two three four five six seven eight nine ten ' +
  'and or but with without of on in into onto at by for from to up down over under above below inside outside out off near next behind ' +
  'it is are was be made make makes like very really quite so too much more most less few lot lots all any each every no not ' +
  'big bigger biggest small smaller smallest large larger huge giant tiny little long longer short shorter tall taller wide wider ' +
  'thin thinner fat fatter flat round heavy light old new young shiny dull matte glowing bright dark spiky spikes spikey ' +
  'please can could you me i we want give get have has had who what which where when how why yes').split(' '));
// edits a word is from another, letters added, dropped, changed or swapped (only up to `max`: it stops past it)
function edits(a, b, max) {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev2 = null, prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i]; let low = i;
    for (let j = 1; j <= b.length; j++) {
      let v = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (prev2 && i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) v = Math.min(v, prev2[j - 2] + 1);
      cur.push(v); if (v < low) low = v;
    }
    if (low > max) return max + 1;
    prev2 = prev; prev = cur;
  }
  return prev[b.length];
}
/**
 * How a prompt is read: each word the network never saw put as one it knows. A word in the word map (gen-words.js: some
 * 3,000 nouns, from WordNet and GloVe) becomes the name it is nearest ('kayak' a boat, 'beagle' a hound), with its colour
 * when the word says one and the prompt names none ('flamingo': a pink bird); a word a letter or two from one it knows
 * ('bananna', 'drgaon') becomes that word. { prompt, swaps: [{ word, as, colour? }] }.
 */
// people and monsters it cannot make yet (characters come later): not the word map's guess but the nearest things it can
// make. The first is made ('a witch': a witch hat), all are offered (generate.choices), and understood() names the word
// in `later` ("not known yet"). Only as the thing asked for: 'a pirate ship' and 'a santa hat' are their own things.
const LATER = {
  witch: ['witch hat', 'broom', 'cauldron'], wizard: ['wizard hat', 'magic wand', 'spell book'], sorcerer: ['wizard hat', 'magic wand', 'spell book'],
  angel: ['harp', 'feather', 'wings'], yeti: ['snowman', 'ogre', 'snowflake'], bigfoot: ['ogre', 'boots', 'tree'], knight: ['helmet', 'suit of armour', 'sword', 'shield'],
  pirate: ['pirate flag', 'treasure chest', 'eyepatch', 'pirate ship'], ninja: ['shuriken', 'katana', 'mask'], samurai: ['katana', 'helmet', 'suit of armour'],
  zombie: ['gravestone', 'skull', 'bone'], vampire: ['coffin', 'bat', 'cape'], werewolf: ['wolf', 'moon'], mummy: ['sarcophagus', 'pyramid', 'skull'],
  skeleton: ['skull', 'bone', 'gravestone'], elf: ['bow', 'gift', 'candy cane'], dwarf: ['axe', 'pickaxe', 'helmet'], fairy: ['magic wand', 'wings', 'mushroom'],
  mermaid: ['shell', 'trident', 'fish'], merman: ['trident', 'shell', 'fish'], genie: ['oil lamp', 'magic orb', 'potion'], clown: ['balloon', 'juggling balls', 'top hat'],
  king: ['crown', 'throne', 'sword'], queen: ['crown', 'tiara', 'throne'], princess: ['tiara', 'crown', 'castle'], prince: ['crown', 'sword', 'horse'],
  cowboy: ['cowboy hat', 'lasso', 'horse'], cowgirl: ['cowboy hat', 'lasso', 'horse'], chef: ['frying pan', 'saucepan', 'apron'], cook: ['frying pan', 'saucepan', 'apron'],
  doctor: ['first aid kit', 'syringe', 'potion'], nurse: ['first aid kit', 'syringe', 'potion'], firefighter: ['fire truck', 'fire hydrant', 'helmet'],
  fireman: ['fire truck', 'fire hydrant', 'helmet'], farmer: ['tractor', 'garden fork', 'scarecrow'], santa: ['gift', 'sack', 'sleigh'], 'father christmas': ['gift', 'sack', 'sleigh'],
  soldier: ['army helmet', 'rifle', 'tank'], policeman: ['police car', 'whistle', 'helmet'],
  'police officer': ['police car', 'whistle', 'helmet'], teacher: ['chalkboard', 'book', 'apple'], superhero: ['cape', 'mask', 'shield'], hero: ['sword', 'shield', 'cape'],
  pharaoh: ['sarcophagus', 'pyramid', 'crown'], viking: ['axe', 'helmet', 'shield'], caveman: ['bone', 'club', 'rock'], snowboarder: ['snowboard', 'helmet', 'boots'],
};
const LATER_ONE = new Set(Object.keys(LATER).filter(k => !k.includes(' ')));
function readPrompt(text) {
  const net = model.get(), { words, map } = net, taught = withLearnt(text), swaps = taught.swaps;   // (what the player taught first: gen-learn.js)
  text = taught.text;
  if (!text || !map) return { prompt: text || '', swaps };
  const two = text.match(/([A-Za-z]+)[^A-Za-z]+([A-Za-z]+)[^A-Za-z]*$/), two1 = two && (two[1] + ' ' + two[2]).toLowerCase();
  if (two && LATER[two1] && LATER[two1].length && !LATER_ONE.has(two1)) {   // ('father christmas', 'a police officer': two words)
    swaps.push({ word: two1, as: LATER[two1][0], later: true });
    text = text.slice(0, two.index) + LATER[two1][0] + text.slice(two.index + two[0].length);
  }
  const all = net.spell || (net.spell = [...words, ...map.keys()]);
  const whole = [], all1 = names();   // (names it knows are left whole: 'lion beast', 'wine glass')
  if (net.keep) for (const m of text.matchAll(net.keep)) whole.push([m.index, m.index + m[0].length]);
  const thingAt = [...text.matchAll(/[A-Za-z]+/g)].filter(m => !TRAIL.has(m[0].toLowerCase())).pop()?.index ?? -1;   // (the thing's word: the last but 'please')
  const last = text.search(/[A-Za-z]+[^A-Za-z]*$/), hasColour = COLOUR_WORD.test(last >= 0 && map.has(text.slice(last).toLowerCase().replace(/[^a-z]/g, '')) ? text.slice(0, last) : text);   // ('a ruby': its colour is the gem's)
  const nm = namedIn(text), inName = new Set(nm && nm.words > 1 ? tokens(text).slice(nm.at, nm.at + nm.words) : []);   // (the words of a longer name it knows, said whole: 'energy drink', 'washing machine')
  const put = new Set(), swap = (raw, at) => {
    const w = raw.toLowerCase(), forms = formsOf(w);
    if (PLAIN.has(w) || inName.has(w) || whole.some(([a, b]) => at >= a && at < b) || forms.some(f => all1.has(f))) return raw;   // (a name it was taught: 'trousers' is not one trouser)
    const later = forms.find(f => LATER_ONE.has(f));
    if (later) { if (at !== last) return raw; swaps.push({ word: w, as: LATER[later][0], later: true }); return LATER[later][0]; }   // ('a witch': a witch hat, not yet a witch)
    if (forms.some(f => NAMED_COLOUR[f] || THING_STUFF[f]) && !(at === last && map.has(w))) return raw;   // (a colour or a stuff, unless it is the thing: 'a ruby' is a red gem, 'a ruby sword' a red sword)
    let hit = forms.map(f => map.get(f)).find(Boolean), word = w;
    if (hit?.end && at !== thingAt) hit = hit.was || null;   // (a word taught by hand, said before the thing: read as before)
    if (hit && !hit.sure && w.length >= 7) for (let i = 3; i <= w.length - 4; i++) {   // two words run together, the map's guess only the first and the last a name it knows ('sledgehammer' a hammer, not a sledge)
      const a = w.slice(0, i), b = w.slice(i);
      if (formsOf(a).includes(hit.as) && formsOf(b).some(f => all1.has(f))) { swaps.push({ word: w, as: b }); return b; }   // (the first left out: 'sledge' read as well gave the hammer a sled's runes)
    }
    if (!hit && forms.some(f => words.has(f))) return raw;   // (a word it read: 'lion' it read only in 'lion beast', so the map has it)
    if (!hit && w.length >= 6 && !realWord(net, w)) {   // two words run together ('firetruck', 'icecream'): both halves ones it knows
      const knows = p => p.length >= 3 && formsOf(p).some(f => words.has(f) || map.has(f));
      for (let i = 3; i <= w.length - 3; i++) if (knows(w.slice(0, i)) && knows(w.slice(i))) { const two = w.slice(0, i) + ' ' + w.slice(i); swaps.push({ word: w, as: two }); return two; }
    }
    if (!hit && w.length >= 4 && !realWord(net, w)) {   // spelt wrong: the nearest word it knows (or maps), one edit for a short word, two for a long one
      const max = w.length >= 7 ? 2 : 1;
      let best = null, bd = max + 1;
      for (const c of all) { if (Math.abs(c.length - w.length) > max) continue; const d = edits(w, c, max); if (d < bd || (d === bd && best && c[0] === w[0] && best[0] !== w[0])) { bd = d; best = c; } }
      if (best) { word = best; if (words.has(best)) { swaps.push({ word: w, as: best }); return best; } hit = map.get(best); if (hit?.end && at !== thingAt) hit = hit.was || null; }
    }
    if (!hit) return raw;
    const colour = !hasColour && hit.colour ? hit.colour : null;
    swaps.push({ word: w, as: hit.as, ...(hit.sure ? {} : { guess: true }), ...(hit.stand ? { standIn: true } : {}), ...(colour ? { colour } : {}), ...(word !== w ? { spelt: word } : {}) });   // (guess: another thing near it, not the word itself)
    return (colour ? colour + ' ' : '') + hit.as;
  };
  const out = text.replace(/[A-Za-z]+/g, (raw, at) => { const r = swap(raw, at); if (r !== raw) put.add(r.split(' ')[0]); return r; })
    .replace(/\b(an?) ([a-z]+)/gi, (m, a, w) => put.has(w) ? (/^[aeiou]/i.test(w) ? a[0] + 'n' : a[0]) + ' ' + w : m);   // ('an otter': a dog)
  return { prompt: out, swaps };
}
// the words as asked with what the player taught put in ('a seal', taught to be a dog, is a dog to the creature builder too)
const taughtIn = said => (said ? withLearnt(said).text : said);
const read = input => { const t = promptOf(input); if (!t) return input; const r = readPrompt(t); return r.prompt === t ? input : withPrompt(input, r.prompt); };
/**
 * A builder's thing (prop, weapon, vehicle, building, fort, creature, tree) keeps the builder's own materials, made for
 * each of its parts (a car's glass, tyres and lamps, a crate's planks and its ageing). A surface named in the prompt
 * ('rusty barrel', 'stone car') puts the network's first material on its main material only; reskin: true puts all
 * of them on (by slot, the first also on the main material), reskin: false none. A colour named in the prompt is the builder's own colour
 * (a weapon's: its polymer parts), and a vehicle's style named in it (police, taxi, jet, fire...) is its style. What
 * the network picked is kept on the spec as suggested.
 */
// The 28 old sculpt shapes as they are when nothing but their name is said (a crown, a sword): the network learned each
// with a random finish, so a plain crown came out blue and a plain sword striped. One look a slot, in the slots' order
// (scripts/gen3d-model/build-dataset.mjs ARCHETYPES); a colour, metal or stuff word then goes on the first slot.
const GOLD = ['brushed', { colour: '#d4aa48' }], BRASS = ['brushed', { colour: '#c09a48' }], STEEL = ['brushed', { colour: '#c4c8ce' }], IRON = ['brushed', { colour: '#7a7e84' }];
const DARK_IRON = ['gunmetal', { colour: '#2e3034' }], OAK = ['wood', { colour: '#8a5a32', dark: '#5a3a1e' }], GRIP = ['leather', { colour: '#5a3a22' }];
// (a blade: rougher, darker steel than brushed, which mirrored the sky and read as glass)
const BLADE = ['metal', { colour: '#9ea4ac' }];
const RUBY = ['crystal', { colour: '#d0242c', deep: '#5a0a10', frost: .15 }], GREY = ['stone', { colour: '#8a8780', dark: '#5c5a54' }];
const SCULPT_LOOK = {
  sword: [BLADE, BRASS, GRIP, RUBY], dagger: [BLADE, BRASS, GRIP], axe: [STEEL, OAK, IRON], hammer: [IRON, OAK, DARK_IRON],
  shield: [OAK, IRON, IRON], trident: [STEEL, BRASS], crown: [GOLD, RUBY, GOLD], chalice: [GOLD, BRASS, RUBY], key: [BRASS, BRASS, RUBY],
  helm: [STEEL, DARK_IRON, BRASS], bell: [['brushed', { colour: '#b8883e' }], OAK, IRON], anchor: [DARK_IRON, OAK],
  staff: [['crystal', { colour: '#7ad0f0', deep: '#1a4a7a' }], ['wood', { colour: '#7a4e2a', dark: '#4a2e16' }], BRASS],
  potion: [['crystal', { colour: '#c040d8', deep: '#3a0a50', frost: .1, glow: POTION_GLOW }], ['wood', { colour: '#b08858', dark: '#7a5a38' }], BRASS],
  hourglass: [['crystal', { colour: '#f2ead8', deep: '#c8a060', frost: .2 }], BRASS, ['wood', { colour: '#6a4020', dark: '#40260e' }]],
  crystal: [['crystal', { colour: '#8ad4f0', deep: '#2a5a8a' }], GREY], gemstone: [RUBY, GOLD, GREY],
  monolith: [['runes', { colour: '#5c5a56', dark: '#3a3936', rune: '#5ae0ff' }], GREY, ['crystal', { colour: '#7ad0f0', deep: '#1a4a7a' }]],
  portal: [['runes', { colour: '#5c5a56', dark: '#3a3936', rune: '#b070ff' }], GREY, ['crystal', { colour: '#c8a0ff', deep: '#4a1a8a' }]],
  wingtotem: [OAK, BRASS, ['crystal', { colour: '#7ad0f0', deep: '#1a4a7a' }]],
  mushroom: [['plastic', { colour: '#c43a2a', scuff: '#f2e8d8' }], ['fabric', { colour: '#efe6d2' }], GREY],
  lantern: [{ surface: { col: '#ffd890', emit: '#ffb04a', rough: .28, metal: 0 }, glow: 1.6 }, DARK_IRON, BRASS],
  cauldron: [{ surface: { col: '#6ad84a', emit: '#3ac82a', rough: .25, metal: 0 }, glow: 1.2 }, DARK_IRON, IRON],
  rocket: [['paint', { colour: '#ecebe6', under: '#ecebe6', wear: 0 }], ['paint', { colour: '#c8302a', under: '#c8302a', wear: 0 }], ['crystal', { colour: '#7ac8f0', deep: '#1a3a5a' }]],
  golem: [GREY, DARK_IRON, ['runes', { colour: '#5c5a56', dark: '#3a3936', rune: '#ffb040' }]],
  pillar: [['marble', { colour: '#ece8e2' }], ['stone', { colour: '#c8c0b0', dark: '#a49c8c' }]],
  gravestone: [GREY, ['cobbles', { colour: '#7a7872' }], ['stone', { colour: '#4a4a48', dark: '#2e2e2c' }]],
  campfire: [{ surface: { col: '#ff9a24', emit: '#ff5e12', rough: .25, metal: 0 }, glow: 2.2 }, ['wood', { colour: '#5a3a1e', dark: '#2a1a0a' }], GREY],
};
// how big each of them is, its longest side in metres: the network guessed one with nothing to go on (a crown half a
// metre across, a key as tall as a bottle beside a padlock of 8 cm); a rocket is left to it (a toy or a real one)
const SCULPT_SIZE = { sword: 1, dagger: .35, axe: .75, hammer: .45, shield: .75, trident: 1.8, crown: .22, chalice: .22, key: .14, helm: .32, bell: .45,
  anchor: 1.2, staff: 1.7, potion: .22, hourglass: .3, crystal: .6, gemstone: .12, monolith: 2.6, portal: 2.8, wingtotem: 1.8, mushroom: .3, lantern: .35,
  cauldron: .75, golem: 2.4, pillar: 3, gravestone: 1, campfire: .9 };
// nothing said but its name and plain words (colours, a metal, a stuff, a size, its age): 'a crown', 'a big red crown'
// (the words as said; the ones that only change it after it is made are plain too: 'a giant glowing crown')
const PLAIN_LOOK = new Set('a an the some one my your this that plain simple normal basic regular ordinary standard classic new old clean'.split(' '));
function plainOf(said, nm) {
  const own = new Set(nm ? nm.name.split(' ') : []);
  return tokens(said).every(w => own.has(w) || PLAIN_LOOK.has(w) || changeWord(w) || NAMED_COLOUR[w] || METAL_WORD[w] || THING_STUFF[w] || COLOUR_WORD.test(w) || formsOf(w).some(f => own.has(f)) || [...own].some(n => w.length > n.length + 2 && w.endsWith(n)));   // (a word run into its name is the name: 'sledgehammer')
}
const PAINTED = new Set(['paint', 'plain', 'polymer']);   // (a sculpt's coloured parts: what a stuff it is made of covers)
function builderSpec(spec, input, o) {
  if (spec.thing) return thingWords(spec, input, o);
  if (spec.domain === 'sculpt') {   // (thinned by a millimetre a metre: 25,000 triangles of mushroom are 5,000, the same picture)
    const out = { simplify: .001, ...spec }, words = tokens(promptOf(input));
    const look = o.archetype && SCULPT_LOOK[o.archetype];
    if (look && !out.freeform && Array.isArray(out.materials) && out.materials.length === look.length) {   // (a plain crown is gold with rubies)
      const metal = words.map(w => METAL_WORD[w]).find(Boolean), stuff = stuffIn(words);
      out.materials = look.map(m => (Array.isArray(m) ? [m[0], { ...m[1] }] : m));
      if (stuff && stuff !== out.materials[0][0]) out.materials[0] = [stuff, STUFF_LOOK[stuff] || {}];   // ('a stone sword': its blade stone)
      else if (metal && Array.isArray(out.materials[0])) {   // ('a golden sword', 'a silver crown'; 'a golden spike trap': its spikes too)
        out.materials = out.materials.map((m, i) => !i || (Array.isArray(m) && /^(brushed|metal)$/.test(m[0])) ? ['brushed', { ...(i ? {} : m[1]), colour: metal }] : m);
        out.materials[0] = ['brushed', { colour: metal }];
      }
      if (o.glowing && Array.isArray(out.materials[0])) out.materials[0][1].glow = 2;   // ('a glowing rune sword': its blade lit)
      if (!words.some(w => NAMED_COLOUR[w] && !METAL_WORD[w])) delete out.colour;
      out.look = o.archetype;
    }
    // a metal named and no other colour ('a golden rocket'): made of that metal, not painted yellow
    const metal = !o.stuff && !out.look && !words.some(w => NAMED_COLOUR[w] && !METAL_WORD[w]) && words.map(w => METAL_WORD[w]).find(Boolean);
    const stuff = o.stuff || (metal ? 'brushed' : undefined);
    const named = o.colour ?? o.color ?? (metal || words.map(w => NAMED_COLOUR[w]).find(Boolean));
    // a colour named is its main material's, exactly (a 'golden crown' came out green: 'golden crown' is also one of its names);
    // a stuff it is made of (o.stuff: 'made of ice') its main material's recipe, and its painted parts' too ('a glockenspiel
    // made of wood': its bars wood, not the frame alone; 'a tractor made of gold': gold, its tyres rubber)
    if ((named || stuff) && Array.isArray(out.materials) && Array.isArray(out.materials[0])) {
      const [rec, look = {}] = out.materials[0], next = { ...look, ...(named ? { colour: named } : {}) };
      if (stuff && !named) delete next.colour;
      if (stuff) { delete next.sss; delete next.clear; delete next.glow; }
      const painted = m => stuff && Array.isArray(m) && PAINTED.has(m[0]) && !m[1]?.transparent ? [stuff, metal ? { colour: metal } : o.colour ?? o.color ? { colour: o.colour ?? o.color } : {}] : m;
      out.materials = [[stuff || rec, next], ...out.materials.slice(1).map(painted)];
      if (named) out.colour = named;
    }
    return out;
  }
  const text = promptOf(input), out = { ...spec };
  delete out.targetSize;   // (a builder makes its thing life size: the network's guess made a 2 m crate and a 1 m pistol)
  // a surface named in the prompt ('rusty barrel', 'stone car', 'a cardboard box') goes on the builder's main material,
  // the rest of it its own (a barrel's hoops stay iron); not when the builder is already made of it (a brick house), nor
  // for wood (each builder picks its own wood: a wooden crate's planks); a word that puts something on a thing (snowy,
  // icy, muddy) is not a surface
  const said = text.match(SURFACE_WORD), asked = o.reskin ?? (!!said && !String(out.kind || '').includes(said[1].toLowerCase().replace(/(ic|ed|y|s)$/, '')));
  if (out.materials) out.suggested = out.materials;
  if (o.stuff) out.materials = { main: [o.stuff, o.colour ?? o.color ? { colour: o.colour ?? o.color } : {}] };   // ('a car made of ice': its body ice)
  else if (asked && out.materials?.length) {   // (the word's own stuff when it names one: a 'metal drum' is metal, whatever the network painted)
    const st = said && stuffIn(said[1].toLowerCase().split(/[^a-z]+/).filter(Boolean)), first = out.materials[0];
    // (an animal made of it, a statue, takes the stuff's own look: the network painted 'a stone duck' a duck's blue)
    // (and its own colour, not the one the network gave it: 'a stone barrel' came out purple, 'a rusty car' teal; a colour named, that)
    const c = text.toLowerCase().split(/[^a-z]+/).map(w => !METAL_WORD[w] && NAMED_COLOUR[w]).find(Boolean);
    out.materials = o.reskin ? out.materials : { main: st ? [st, { ...(STUFF_LOOK[st] || {}), ...(c ? { colour: c } : {}) }] : first };
  }
  else delete out.materials;
  const words = text.toLowerCase().split(/[^a-z]+/).filter(Boolean);
  const metal = words.map(w => METAL_WORD[w]).find(Boolean), other = words.some(w => COLOUR_WORD.test(w) && !METAL_WORD[w]);
  // a builder's thing of a metal or of wood ('a golden boat', 'a wooden car'): its body of it (a prop or weapon gilds itself
  // from options.metal; a builder already of wood keeps its own wood: assemble's reskin)
  const wooden = words.some(w => /^(wood|wooden|timber)$/.test(w));
  if (!o.stuff && !out.materials && (out.domain === 'vehicle' || (wooden && !metal && (out.domain === 'prop' || out.domain === 'weapon')))) {
    if (metal && !other) out.materials = { main: ['brushed', { colour: metal }] };
    else if (wooden && !metal) { const c = words.map(w => !METAL_WORD[w] && NAMED_COLOUR[w]).find(Boolean); out.materials = { main: ['wood', c ? { colour: c } : {}] }; }
  }
  if (metal && (out.domain === 'weapon' || out.domain === 'prop')) {
    // a golden pistol: a gold slide, its grip as it was; a golden chest: gold bands (a prop with no metal: all gold)
    out.options = { ...(out.options || {}), metal };
    if (o.colour === undefined && o.color === undefined) {
      if (other) out.colour = words.map(w => !METAL_WORD[w] && NAMED_COLOUR[w]).find(Boolean);   // ('red and gold pistol': red polymer)
      else delete out.colour;
    }
  } else if (!COLOUR_WORD.test(text) && o.colour === undefined && o.color === undefined) delete out.colour;
  else if (o.colour === undefined && o.color === undefined) {   // the colour named, exactly (not a metal on a weapon or prop: that is its metal)
    const named = words.map(w => NAMED_COLOUR[w]).find(Boolean);
    if (named && !(metal && (out.domain === 'weapon' || out.domain === 'prop'))) out.colour = named;
  }
  if (out.domain === 'weapon' && out.colour) { out.finish = out.colour; delete out.colour; }
  if (out.domain === 'building' && words.some(w => /^(cabin|cabins|hut|huts|shack|shacks|bungalow|bungalows|shed)$/.test(w))) out.options = { floors: 1, w: 7, d: 5.5, ...(out.options || {}) };   // (a log cabin is one storey)
  if (out.domain === 'building' && words.some(w => /^logs?$/.test(w))) { out.kind = 'timber'; out.options = { ...(out.options || {}), logs: true }; }   // (a log cabin or house: walls of logs)
  if (out.domain === 'fort' && out.kind === 'tower' && words.some(w => /^(wizards?|mages?|sorcerers?|sorceress|witch|witches|magic|magical|enchanted|enchanter)$/.test(w))) out.options = { ...(out.options || {}), style: 'wizard' };   // (a wizard's tower: slender, a tall pointed roof, lit windows)
  if (out.domain === 'weapon' && out.kind === 'spear') { const st = ['lance', 'javelin', 'harpoon'].find(s => words.includes(s) || words.includes(s + 's')); if (st) out.options = { ...(out.options || {}), style: st }; }   // (a lance was the plain spear)
  if (out.domain === 'vehicle' && out.kind) {
    const styles = vehicle.kinds?.[out.kind] || [], more = STYLE_WORD[out.kind] || {};
    const st = styles.find(s => words.includes(s) || words.includes(s + 's')) ?? words.map(w => more[w]).find(Boolean)
      ?? (out.kind === 'car' && words.includes('ambulance') ? 'ambulance' : undefined);
    if (st) out.options = { ...(out.options || {}), style: st };
  }
  return seeded(out, words, o);
}

// What a seed changes on a builder's thing that its builder makes the same at every seed (a car's paint and a tree's shape
// already come from the seed; a new crate, a house and a castle did not): a house's storeys, width and depth, a keep's
// height, a wooden prop's wood (a few real tones, its grain kept). What the words say wins (a colour, a log cabin's one
// storey), and no seed or same: true keeps it as its builder makes it: the same thing every time.
const WOOD_TONES = ['#8a6a48', '#6e4e32', '#b08a5e', '#4e3420', '#94704a', '#7a5636', '#c09a6a'];   // (oak, walnut, pine, dark oak, teak, mahogany brown, birch)
function seeded(out, words, o) {
  if (o.seed === undefined || o.same || o.vary === false) return out;
  const r = seededRng((Number(o.seed) | 0) * 7919 + 101), opt = { ...(out.options || {}) }, pick = a => a[Math.floor(r() * a.length) % a.length];
  if (out.domain === 'building') {
    if (out.kind === 'keep') { if (opt.floors === undefined) opt.floors = pick([2, 2, 3]); }
    else {
      if (opt.floors === undefined) opt.floors = pick(out.kind === 'concrete' ? [3, 4, 5] : [1, 2, 2, 3]);
      if (opt.w === undefined) opt.w = Math.round((8 * (.85 + r() * .35)) * 2) / 2;
      if (opt.d === undefined) opt.d = Math.round((6 * (.9 + r() * .25)) * 2) / 2;
    }
    out.options = opt;
  } else if (out.domain === 'prop' && out.colour === undefined && !opt.metal) {
    const P = PROPS[out.kind], main = P && (P.main ? P.slots[P.main] : Object.values(P.slots || {})[0]), m = out.materials?.main;
    if (!out.materials && main && /^(wood|planks)$/.test(main[0])) out.colour = pick(WOOD_TONES);
    else if (Array.isArray(m) && m[0] === 'wood' && !m[1]?.colour && !out.materials.length) out.materials = { ...out.materials, main: ['wood', { ...(m[1] || {}), colour: pick(WOOD_TONES) }] };   // ('a wooden crate')
  }
  return out;
}

// What an everyday thing is made of when the prompt says ('a wooden apple', 'a stone duck', 'a golden banana'): its
// main material's recipe; a metal named is shiny metal in that metal's colour
const THING_STUFF = {
  rust: 'rust', rusty: 'rust', rusted: 'rust', corroded: 'rust', runic: 'runes', rune: 'runes', runes: 'runes', crystal: 'crystal', crystalline: 'crystal',
  quartz: 'crystal', glass: 'crystal', ice: 'crystal', dragonscale: 'scales', scaled: 'scales', scales: 'scales', scaly: 'scales',
  reptile: 'scales', striped: 'stripes', stripes: 'stripes', stripy: 'stripes', candy: 'stripes', metallic: 'metal', metal: 'metal', forged: 'metal', iron: 'metal',
  steel: 'brushed', tin: 'brushed', stone: 'stone', granite: 'stone', rock: 'stone', marble: 'marble', brick: 'brick', masonry: 'brick', concrete: 'concrete',
  cement: 'concrete', wood: 'wood', wooden: 'wood', timber: 'planks', plank: 'planks', bark: 'bark', plastic: 'plastic', rubber: 'rubber',
  leather: 'leather', fabric: 'fabric', cloth: 'fabric', furry: 'fabric', woolly: 'fabric', knitted: 'fabric', paper: 'cardboard', cardboard: 'cardboard',
  snow: 'snow', sand: 'sand', sandy: 'sand', mud: 'dirt', muddy: 'dirt', straw: 'thatch', carbon: 'carbon', diamond: 'crystal',
  // (every one of the material recipes has a word: recipes.js's NAMES, checked by the models-generate kit test)
  cobbled: 'cobbles', cobble: 'cobbles', cobbles: 'cobbles', cobblestone: 'cobbles', cobblestones: 'cobbles', tiled: 'tiles', tile: 'tiles', tiles: 'tiles',
  mosaic: 'tiles', asphalt: 'asphalt', tarmac: 'asphalt', bitumen: 'asphalt', corrugated: 'corrugated', galvanised: 'galvanised', galvanized: 'galvanised',
  zinc: 'galvanised', treadplate: 'diamond', checkerplate: 'diamond', chequerplate: 'diamond', epoxy: 'epoxy', resin: 'epoxy', tarp: 'tarp', tarpaulin: 'tarp',
  canvas: 'tarp', hull: 'hull', riveted: 'hull', armoured: 'hull', armored: 'hull', painted: 'paint', paint: 'paint', gunmetal: 'gunmetal',
  parkerised: 'gunmetal', parkerized: 'gunmetal', anodised: 'gunmetal', anodized: 'gunmetal', polymer: 'polymer', stippled: 'polymer', palm: 'palm',
  skin: 'skin', fleshy: 'skin', heraldic: 'emblem', emblem: 'emblem', crested: 'emblem', marbled: 'marble', thatched: 'thatch', brushed: 'brushed',
  hazard: 'stripes', woven: 'fabric', planked: 'planks', barky: 'bark', dirt: 'dirt', dirty: 'dirt', fibreglass: 'plastic',
  peel: 'peel', peely: 'peel', seeded: 'seeded', seedy: 'seeded', crust: 'crust', crusty: 'crust',
};
// a stuff named by two words: 'diamond plate' is steel tread plate, not a gem ('diamond' alone stays crystal)
const STUFF_PAIR = { 'diamond plate': 'diamond', 'diamond plated': 'diamond', 'tread plate': 'diamond', 'checker plate': 'diamond', 'chequer plate': 'diamond',
  'carbon fibre': 'carbon', 'carbon fiber': 'carbon', 'palm wood': 'palm', 'palm trunk': 'palm', 'corrugated iron': 'corrugated', 'corrugated steel': 'corrugated' };
/** The first stuff named in a list of words (a pair of words first: 'diamond plate'), as a recipe name, or undefined. */
function stuffIn(words) {
  for (let i = 0; i < words.length; i++) { const two = STUFF_PAIR[words[i] + ' ' + words[i + 1]]; if (two) return two; if (THING_STUFF[words[i]]) return THING_STUFF[words[i]]; }
  return undefined;
}
// a stuff's own colour when a word names it for a builder's thing ('a metal drum': steel, not the recipe's pale default)
const STUFF_LOOK = { metal: { colour: '#7c838c' }, brushed: { colour: '#9aa0a8' } };
function thingWords(spec, input, o) {
  const t = thingOf(spec.thing);
  let text = ' ' + promptOf(input).toLowerCase().replace(/[^a-z]+/g, ' ') + ' ', own = null;
  for (const n of t?.names || []) if (text.includes(' ' + n + ' ')) { own = own || NAMED_COLOUR[n]; text = text.replace(' ' + n + ' ', ' '); }   // ('glass of water' is not made of glass; 'a ruby' is red)
  const words = text.split(' ').filter(Boolean), out = { ...spec };
  const stuff = o.stuff || stuffIn(words), metal = !o.stuff && words.map(w => METAL_WORD[w]).find(Boolean);
  const named = o.colour ?? o.color ?? words.map(w => !METAL_WORD[w] && NAMED_COLOUR[w]).find(Boolean) ?? own;
  const [rec, look = {}] = out.materials[0];
  const main = [metal ? 'brushed' : stuff || rec, { ...look, ...(metal ? { colour: metal } : {}), ...(named ? { colour: named } : !metal && stuff && stuff !== rec ? { colour: undefined } : {}) }];
  if (main[1].colour === undefined) delete main[1].colour;   // (a stuff named and no colour: the stuff's own colour)
  if (main[0] !== rec) { delete main[1].sss; delete main[1].clear; delete main[1].rough; }   // (made of something else: not its skin's finish)
  // (its painted parts of the stuff too: 'a glockenspiel made of wood' has wooden bars, 'a golden tractor' is gold but its tyres)
  const over = metal || stuff ? [main[0], metal ? { colour: metal } : o.colour ?? o.color ? { colour: o.colour ?? o.color } : {}] : null;
  out.materials = [main, ...out.materials.slice(1).map(m => over && Array.isArray(m) && (PAINTED.has(m[0]) || (metal && /^(brushed|metal)$/.test(m[0]))) && !m[1]?.transparent ? over : m)];
  if (named) out.colour = named;
  return out;
}

// what a thing is made of, from the words after 'made of' ('ice', 'gold', 'cheese'): { stuff, colour }, or null
const ICE = { ice: '#cfe8f4', icy: '#cfe8f4', frozen: '#cfe8f4', glass: '#d8ecf2', snow: '#f4f6f8', diamond: '#e8f4ff' };
function stuffOf(text) {
  const net = model.get(), words = String(text).toLowerCase().split(/[^a-z]+/).filter(Boolean).flatMap(formsOf);
  const metal = words.map(w => METAL_WORD[w]).find(Boolean); if (metal) return { stuff: 'brushed', colour: metal };
  const st = words.find(w => THING_STUFF[w]), stuff = stuffIn(words);
  if (stuff) return { stuff, ...(ICE[st] && stuff === THING_STUFF[st] ? { colour: ICE[st] } : {}), ...(words.map(w => NAMED_COLOUR[w]).find(Boolean) ? { colour: words.map(w => NAMED_COLOUR[w]).find(Boolean) } : {}) };
  // a thing's own stuff ('a house made of cheese', 'a car made of bananas')
  for (const w of words) {
    const name = THING_NAME().get(w) || THING_NAME().get(net.map?.get(w)?.as);
    if (name) { const [rec, look = {}] = thingOf(name).materials[0]; return { stuff: rec, ...(look.colour ? { colour: look.colour } : {}) }; }
  }
  return null;
}
let TN = null;
const THING_NAME = () => TN || (TN = new Map(THING_KINDS.flatMap(k => thingOf(k).names.map(n => [n, k]))));
// how sure it says it is at most of a thing it guessed (a word it never learnt read as a near one: 'a seal' made a coat,
// the network sure of the coat): under .9 a game asks "did you mean" (choices())
const GUESSED = .5;
// words it was never taught, each to the nearest thing of its family it can make, in a colour when that says more
// ('honey': a yellow jar): the 10,000-thing review's unknown words made unrelated things ('a chinchilla' a broom, 'a curry'
// a glue pot). Stand-ins (spec.standIn): a game can say so. Names of two words are in NAME_FIX; animals in LIKE_WORDS.
const TEACH = {
  // food
  brownie: 'brown cake', butter: 'yellow cheese', curry: 'orange bowl of soup', date: 'brown plum', fig: 'purple plum', gravy: 'brown bowl of soup',
  honey: 'yellow jar', jam: 'red jar', marmalade: 'orange jar', nachos: 'taco', omelette: 'yellow pancakes', omelet: 'yellow pancakes',
  spinach: 'green lettuce', kale: 'green lettuce', tofu: 'white cheese', yoghurt: 'white cup', yogurt: 'white cup',
  risotto: 'bowl of soup', cheesecake: 'cake', quiche: 'pie', pasty: 'pie', samosa: 'pie', meatloaf: 'brown bread', jerky: 'steak', gumdrop: 'candy',
  mint: 'candy', nougat: 'candy', crisps: 'fries', flapjack: 'cookie', crumpet: 'pancakes', bun: 'bread', bap: 'burger',
  // in a house
  ashtray: 'grey bowl', comb: 'black ruler', dustpan: 'shovel', hairdryer: 'drill', napkin: 'white towel', serviette: 'white towel',
  nightlight: 'light bulb', tablecloth: 'rug', thermos: 'flask', tray: 'chopping board', coaster: 'rug', plunger: 'mop', sieve: 'bowl',
  colander: 'bowl', tongs: 'spatula', grater: 'can', bedpan: 'white bowl', bidet: 'toilet', tap: 'sink', faucet: 'sink', sideboard: 'desk',
  bureau: 'desk', futon: 'sofa', duvet: 'cushion', quilt: 'cushion', blanket: 'rug', mattress: 'bed', cradle: 'crib', airbag: 'white pillow',
  tissue: 'white towel', toothpick: 'chopsticks', tweezers: 'pliers', razor: 'toothbrush', thimble: 'cup', tealight: 'candle', thumbtack: 'button',
  doorbell: 'button', doorknob: 'door', hinge: 'bolt', hook: 'anchor', urchin: 'purple spiky coconut', sandpaper: 'chopping board', sharpener: 'eraser',
  // nature and places
  desert: 'cactus', dune: 'yellow rock', moss: 'grass', oasis: 'palm tree', thorn: 'rose', tornado: 'grey cloud', wave: 'surfboard', stone: 'rock',
  crag: 'rock', galaxy: 'planet', bank: 'stone house', factory: 'concrete house', ruins: 'pillar', ruin: 'pillar', school: 'brick house',
  shop: 'stall', store: 'stall', stadium: 'goal', hospital: 'concrete house', hotel: 'concrete house',
  barracks: 'brick house', bakery: 'brick house', tavern: 'timber house', inn: 'timber house', pub: 'timber house', sauna: 'shed', kiln: 'oven',
  grill: 'oven', barbecue: 'oven', bbq: 'oven', scaffolding: 'ladder', trellis: 'fence', bannister: 'staircase',
  // getting about, making music, playing
  gondola: 'canoe', tricycle: 'bicycle', trike: 'bicycle', bagpipes: 'accordion', bellows: 'accordion', blowpipe: 'flute', piccolo: 'flute',
  mandolin: 'guitar', doll: 'teddy bear', puppet: 'teddy bear', slinky: 'spring', kneepad: 'cushion', treadmill: 'trampoline', seesaw: 'bench',
  hacksaw: 'saw', vice: 'anvil', clamp: 'pliers', gavel: 'hammer', sledgehammer: 'hammer',
  // to wear
  turban: 'hat', wig: 'hat', bonnet: 'hat', fez: 'red hat', headband: 'bracelet', flipflops: 'shoe', clog: 'shoe', muzzle: 'mask',
  monocle: 'magnifying glass', earring: 'ring', anklet: 'bracelet',
  // magic, space, the future
  grimoire: 'book', tome: 'book', hologram: 'crystal ball', atom: 'magic orb',
  // at a desk, in a shop, in a lab
  calendar: 'clipboard', chalk: 'white pencil', highlighter: 'yellow pencil', lipstick: 'red candle', matches: 'pencil', megaphone: 'horn',
  perfume: 'pink bottle', cologne: 'bottle', poster: 'picture frame', receipt: 'newspaper', stamp: 'playing card', ticket: 'playing card',
  voucher: 'playing card', thermometer: 'test tube', barometer: 'clock', metronome: 'clock', gauge: 'clock', aquarium: 'jar', fishbowl: 'jar',
  artichoke: 'green pinecone', bookmark: 'ruler', buoy: 'life ring', cd: 'vinyl record', dvd: 'vinyl record',
  chainmail: 'armour', coal: 'black rock', corkscrew: 'spring', corsage: 'flower', cowbell: 'bell', crutch: 'baton', defibrillator: 'first aid kit',
  detonator: 'tnt crate', dreamcatcher: 'wreath', funnel: 'cone', horseshoe: 'magnet', hubcap: 'tyre', inkwell: 'black jar', nutcracker: 'pliers',
  peeler: 'kitchen knife', pinwheel: 'propeller', projector: 'camera', router: 'radio', modem: 'radio', snorkel: 'pipe', sprinkler: 'watering can',
  stethoscope: 'headphones', stretcher: 'bed', tripod: 'easel', ventilator: 'fan', abacus: 'calculator', hole: 'puddle',
};
// names the network learnt for the wrong thing, put right ('a drum' is the drum kit, not an oil drum)
const NAME_FIX = { drum: 'thing.drum', 'snare drum': 'thing.drum', 'bass drum': 'thing.drum', 'metal drum': 'prop.drum', 'steel drum': 'prop.drum',
  'taro plant': 'tree.taro', 'chain link fence': 'prop.mesh', 'wire fence': 'prop.mesh', 'mesh fence': 'prop.mesh', reed: 'tree.reeds',
  fire: 'sculpt.campfire', robot: 'thing.robot', lamp: 'thing.lamp shade',
  // names of two words it was never taught, to the nearest thing of their family it can make (the single words: TEACH)
  'banana split': 'thing.ice cream', 'lobster tail': 'thing.lobster', 'pork chop': 'thing.steak', 'lamb chop': 'thing.steak', 'flip flop': 'thing.shoe',
  'flip flops': 'thing.shoe', 'pool cue': 'thing.hockey stick', 'spirit level': 'thing.ruler', 'action figure': 'thing.robot toy', 'lego brick': 'thing.toy blocks',
  'toy soldier': 'thing.chess piece', 'circuit board': 'thing.solar panel', 'force field': 'thing.bubble', 'moon base': 'thing.igloo', 'power core': 'thing.battery',
  'robot arm': 'thing.robot toy', 'time machine': 'thing.grandfather clock', 'cash register': 'thing.calculator', 'ink pot': 'thing.jar', 'paper clip': 'thing.spring',
  'walkie talkie': 'thing.phone', 'bale of straw': 'prop.hay', 'hay bale': 'prop.hay', 'battering ram': 'thing.log', 'bunsen burner': 'thing.test tube',
  'butter knife': 'thing.kitchen knife', 'can opener': 'thing.pliers', 'tin opener': 'thing.pliers', 'candy floss': 'thing.lollipop', 'cotton candy': 'thing.lollipop',
  'chimney pot': 'thing.chimney', 'coffee grinder': 'thing.blender', 'pepper grinder': 'thing.salt shaker', 'crane hook': 'sculpt.anchor', 'croquet mallet': 'sculpt.hammer',
  'dental floss': 'thing.roll of tape', 'diving board': 'thing.surfboard', 'diving helmet': 'thing.astronaut helmet', 'drinking straw': 'thing.pencil',
  'fairy lights': 'thing.light bulb', 'fire alarm': 'sculpt.bell', 'fire pit': 'sculpt.campfire', 'fly swatter': 'thing.table tennis bat', 'fondue pot': 'sculpt.cauldron',
  'garden gnome': 'thing.statue', 'hearing aid': 'thing.headphones', 'hedge trimmer': 'thing.chainsaw', 'hula hoop': 'thing.life ring', 'incense stick': 'thing.candle',
  'knitting needle': 'thing.pencil', 'manhole cover': 'thing.coin', 'model rocket': 'sculpt.rocket', 'nail polish': 'thing.bottle',
  'oil rig': 'prop.crane', 'pizza cutter': 'thing.kitchen knife', 'pogo stick': 'thing.spring', 'pom pom': 'thing.ball', 'rain gauge': 'thing.test tube',
  'roof tile': 'thing.roof', 'rubber band': 'thing.ring', 'rubber stamp': 'thing.eraser', 'see saw': 'prop.bench', 'sewing machine': 'thing.typewriter',
  'skateboard ramp': 'thing.slide', 'smoke detector': 'thing.hockey puck', 'soap dispenser': 'thing.ketchup bottle', 'combine harvester': 'thing.tractor',
  'bread roll': 'thing.bread', 'peanut butter': 'thing.jar', 'washing line': 'thing.finish line', 'clothes line': 'thing.finish line', 'ice pack': 'thing.pillow',
  'hot water bottle': 'thing.pillow', 'spinning wheel': 'thing.ship wheel', 'water tower': 'thing.silo', 'bird bath': 'thing.fountain', 'birdbath': 'thing.fountain' };   // ('a fire' made an unknown stone lump; 'fire' before a name still changes it: 'a fire sword')
const tokens = text => String(text || '').toLowerCase().split(/[^a-z]+/).filter(Boolean);
// every name it was taught, as its words with single spaces ('t shirt'), to what it makes (an item of items()): the everyday
// things' own (gen-things.js), the builders' kinds' and the old shapes' (the training set's, in gen-words.js), NAME_FIX
let NAMES = null, NAME_WORDS = null, NAME_HEADS = null;
function names() {
  if (NAMES) return NAMES;
  const net = model.get(), list = items(), out = new Map(), key = it => (it.thing ? 'thing.' : it.domain + '.') + it.kind;
  const byKey = new Map(list.map(it => [key(it), it])), put = (n, it) => { if (it) out.set(tokens(n).join(' '), it); };
  for (const [k, ns] of Object.entries(net.taught || {})) for (const n of ns) put(n, byKey.get(k));
  const taughtThings = new Set(list.filter(it => it.thing).map(it => it.kind));
  for (const kind of THING_KINDS) if (!taughtThings.has(kind)) byKey.set('thing.' + kind, { domain: 'sculpt', d: 0, kind, k: 0, thing: true, untaught: true });   // (added since it was taught: made by name until it is)
  for (const it of byKey.values()) if (it.thing && KNOWN_THING.has(it.kind)) for (const n of thingOf(it.kind).names) put(n, it);
  for (const [dom, ls] of Object.entries(LABEL)) for (const [kind, n] of Object.entries(ls)) if (!out.has(n)) put(n, byKey.get(dom + '.' + kind));   // (what choices() calls them: 'winged totem')
  for (const [n, k] of Object.entries(NAME_FIX)) put(n, byKey.get(k));
  for (const n of LIKE_NAMES) if (!out.has(n)) { const v = LIKE_WORDS[n]; put(n, byKey.get('creature.' + (Array.isArray(v) ? v[0] : v))); }   // ('a flamingo': the creature builder's own, sure)
  NAME_WORDS = new Set([...out.keys()].flatMap(n => n.split(' ')));
  NAME_HEADS = new Set([...out.keys()].map(n => n.split(' ').pop()));
  return NAMES = out;
}
// words a prompt may end on that are not the thing ('an apple please')
const TRAIL = new Set(['please', 'it', 'now', 'thanks', 'pls']);
/**
 * The thing a prompt names: the longest name it was taught that ends on the prompt's last word, as English puts the
 * thing last ('a knight shield' is a shield, 'a rocking horse' a rocking horse, not a horse; 'a polka dot mug' a mug).
 * { name, item, words (how many), at (its first word's place) }, or null when the last word is no name it knows.
 */
const NAMED = new Map();
function namedIn(text) {
  const t = tokens(text), all = names(), was = NAMED.get(t.join(' '));
  if (was !== undefined) return was;
  let end = t.length - 1, out = null; while (end >= 0 && TRAIL.has(t[end])) end--;
  for (let n = Math.min(5, end + 1); n >= 1 && !out; n--) {
    const before = t.slice(end - n + 1, end);
    for (const f of [...formsOf(t[end]), t[end] + 's', t[end] + 'es']) { const name = [...before, f].join(' '), item = all.get(name); if (item) { out = { name, item, words: n, at: end - n + 1 }; break; } }   // (a name it knows in the plural: 'goal post' of 'goal posts')
  }
  // a word that ends names it knows, alone ('shield' of 'kite shield'): what the network makes of it said on its own
  const head = !out && end >= 0 && formsOf(t[end]).find(f => NAME_HEADS.has(f));
  if (head) {
    const net = model.get(), fwd = runForward(net, encodeInput(head)), top = fwd.zj && ranked(fwd.zk, fwd.zj)[0];
    if (top && top.p >= .6) out = { name: head, item: top.item, words: 1, at: end };
  }
  if (NAMED.size > 256) NAMED.clear();
  NAMED.set(t.join(' '), out);
  return out;
}
// the words of a prompt it could not read: not ones it learnt, nor in a name, nor a colour, a stuff or a word that changes a thing
function unknownIn(text) {
  const { words } = model.get(), all = names();
  const t = tokens(changesOf(text).prompt), pair = new Set(t.flatMap((w, i) => (STUFF_PAIR[w + ' ' + t[i + 1]] ? [w, t[i + 1]] : [])));   // ('tread plate': both read)
  return t.filter(w => !pair.has(w) && !PLAIN.has(w) && !LIKE.has(w) && !formsOf(w).some(f => words.has(f) || all.has(f) || NAME_WORDS.has(f) || NAMED_COLOUR[f] || THING_STUFF[f] || METAL_WORD[f]));
}
/**
 * What a prompt (one thing's words) is: the thing it names, whether that is sure (named in the words asked, or spelt
 * a little wrong, not a guess of the word map's: 'a beagle' made as 'a hound' is a guess), and the words not understood.
 * text: as read (readPrompt); said: as asked.
 */
function whatIs(text, said = text) {
  const named = text ? namedIn(text) : null, swaps = said && said !== text ? readPrompt(said).swaps : [];
  const own = named && !swaps.some(s => s.guess && named.name.split(' ').includes(String(s.as).split(' ').pop()));
  return { named, sure: !!own, unknown: unknownIn(said || text).filter(w => !swaps.some(s => s.word === w)), swaps, bare: named ? bareOf(text, named) : null };   // (a word read as another is a swap, not unknown)
}
// the prompt without the other things it names ('a knight shield', read 'a horse shield': 'a shield'), what the network
// reads when another thing came to its mind first: its materials were the horse's (a plain stone shield)
function bareOf(text, named) {
  const all = names();
  return tokens(text).filter((w, i) => (i >= named.at && i < named.at + named.words) || NAMED_COLOUR[w] || THING_STUFF[w] || METAL_WORD[w] || LIKE.has(w) || !formsOf(w).some(f => all.has(f))).join(' ');
}
// names with a joining word in them that are one thing ('lock and key', 'corn on the cob')
let KEEP = null;
const keep = () => KEEP || (KEEP = [...THING_NAME().keys()].filter(n => /\b(and|on|with|under|of)\b/.test(n)));
// words that say what a thing is like, not what it is: a side of a prompt made only of these is not a thing of its own
// ('black and white cow' is one cow, 'a sword with runes' one sword)
const LIKE = new Set('magic magical royal mossy snowy frozen ancient haunted enchanted cursed holy sacred evil dark light fire fiery flaming icy mystic arcane wooden golden glowing old new rusty shiny'.split(' '));
function isThing(text) {
  const { words, map } = model.get();
  const all = String(text).toLowerCase().split(/[^a-z]+/).filter(Boolean);   // (a stuff word last is the thing: 'a rock', 'an ice cube'; first, what it is made of: 'rock candy')
  return all.some((w, i) => !PLAIN.has(w) && !LIKE.has(w) && !NAMED_COLOUR[w] && !METAL_WORD[w] && (!THING_STUFF[w] || i === all.length - 1) && formsOf(w).some(f => words.has(f) || map?.has(f) || THING_NAME().has(f)));
}

// a side of a prompt that is a thing: isThing(), or a name that is also a colour, a metal or a stuff, said as a thing
// beside another said so too ('an orange and a peanut', 'a candy cane and a ruby'; not 'a gold and silver crown'), or
// anyhow before 'made of' ('gold made of ice', 'a ruby made of paper'): then it is the thing, not how the other side looks
// (an orange peanut), and the stuff after 'made of' not a thing of its own. (planOf drops the 'an' of 'an orange')
const articled = (side, whole) => new RegExp(`\\b(a|an|the|one|some|two|three) ${tokens(side).join(' ')}\\b`).test(tokens(whole).join(' '));
const thingSaid = (text, other, how, whole) => {
  if (isThing(text)) return true;
  const t = tokens(text), n = namedIn(text);
  return !!n && n.at + n.words === t.length && (how === 'made' || (articled(text, whole) && articled(other, whole)));
};
// whether words ask for a size ('a tiny frog', 'a giant rock'): together() then leaves it as asked
// what in a container makes it explode ('a barrel of gunpowder', 'a crate of dynamite')
const EXPLOSIVE = /\b(gunpowder|powder|tnt|dynamite|explosives?|bombs?|fireworks?|grenades?)\b/;
const BRICKS = /^\W*(?:toy )?(?:lego|legos|lego bricks|lego blocks|toy bricks)\W*$/;
const sized = text => { const c = changesOf(text); return c.long !== 1 || c.scale.some(v => v !== 1); };
// Several things in one prompt (gen-change.js): a list of three or more ('a cat, a dog and a mouse'), each made as itself
// and laid side by side; or a count ('three apples', 'a pile of apples', 'a stack of crates'), one made and copied (the
// copies share its shapes and materials: three apples cost one), up to three of them each a little different by seed unless
// same: true. A name that is one thing is not a count ('a pile of coins', 'a bunch of grapes'). null: one thing.
function manyOf(text, said) {
  if (!text) return null;
  const bare = text.toLowerCase().trim().replace(/^(?:an?|the|some)\s+/, '');
  if (THING_NAME().has(bare)) return null;
  const list = listOf(text, keep());
  if (list) { const as = said && listOf(said, keep()); return { list, said: as && as.length === list.length ? as : null }; }
  const c = countOf(text);
  if (!c || (c.n === 1 && c.asked === 1)) return c && c.n === 1 ? { one: c.rest } : null;
  const sc = said && countOf(said);
  return { count: c, said: sc ? sc.rest : null };
}
// the words before a place for each part: all of them for its first; for the rest, not a colour or a pattern ('a red
// market stall' has a red stall, not red apples)
function placeWords(place, i) {
  if (!place.mods) return '';
  if (!i) return place.mods + ' ';
  const rest = tokens(place.mods.replace(PATTERN_PHRASE, ' ')).filter(w => !NAMED_COLOUR[w] && !COLOUR_WORD.test(w)).join(' ');
  return rest ? rest + ' ' : '';
}
function placeParts(place, o) {
  const kept = partsKept(place, o);
  return place.parts.map(([w], i) => (kept[i] ? placeWords(place, i) + w.replace(/^(?:an?|the|some)\s+/, '') : null));
}
function makePlace(place, input, o) {
  const base = Number(o.seed ?? 1) | 0, words = placeParts(place, o), { targetSize, ...po } = o;   // (a size asked for is the whole place's, not each part's)
  const made = words.map((w, i) => (w ? generate(w, { ...po, place: false, said: undefined, ...(place.parts[i][1].size ? { targetSize: place.parts[i][1].size } : {}), ...(i ? { colour: undefined, color: undefined, seed: base * 17 + i } : {}) }) : null));
  const g = layPlace(place, made, (a, b, how) => together(a, b, how), o);
  if (targetSize > 0) { const sz = new Box3().setFromObject(g).getSize(new Vector3()), big = Math.max(sz.x, sz.y, sz.z); if (big > 1e-6) g.scale.multiplyScalar(targetSize / big); }
  g.userData.generatedSpec = { ...made[0].userData.generatedSpec, place: { key: place.key, name: place.name, parts: words.filter(Boolean) } };
  g.userData.place = { key: place.key, name: place.name, parts: words.filter(Boolean) };
  g.userData.generatedInput = input;
  return g;
}
function makeMany(m, input, o) {
  if (m.list) {
    const parts = m.list.map((t, i) => generate(t, { ...o, said: m.said ? m.said[i] : undefined }));
    const g = arrange(parts, 'row', { list: true, seed: o.seed });
    g.userData.generatedSpec = { ...parts[0].userData.generatedSpec, list: parts.map(p => p.userData.generatedSpec) };
    g.userData.generatedInput = input; return g;
  }
  const { n, asked, how, rest } = m.count, kinds = o.same ? 1 : Math.min(3, n), base = Number(o.seed ?? 1) | 0;
  const made = Array.from({ length: kinds }, (_, k) => generate(rest, { ...o, said: m.said || undefined, ...(k ? { seed: base * 31 + k } : {}) }));
  const alive = !!made[0].getObjectByName('creature');   // (an animal is made again, so each has its bones, its rig and move(); a clone drew on its original's bones)
  const things = Array.from({ length: n }, (_, i) => (i < kinds ? made[i] : alive ? generate(rest, { ...o, said: m.said || undefined, ...(i % kinds ? { seed: base * 31 + i % kinds } : {}) }) : cloneRig(made[i % kinds])));
  const g = arrange(things, how, { seed: base });
  g.userData.generatedSpec = { ...made[0].userData.generatedSpec, count: { n, asked, how } };
  g.userData.count = { asked, made: n, how };
  g.userData.generatedInput = input; return g;
}

const ON_FIRE = /^\s*(.*\S)\s+(?:on fire|in flames|alight|ablaze)\s*$/i;
export function generate(input, o = {}) {
  const obj = made(input, o);
  // the words as asked, before the word map read them ('a duvet' is made as a cushion, and is still a duvet to fits())
  const words = typeof (o.said ?? promptOf(input)) === 'string' ? String(o.said ?? promptOf(input)) : '';
  if (obj?.userData && words) obj.userData.said = words;
  return obj;
}
function made(input, o) {
  const lit = ON_FIRE.exec(promptOf(input));   // ('a sword on fire' is a flaming sword, not a sword on a campfire)
  if (lit) { input = withPrompt(input, 'flaming ' + lit[1]); if (o.said) o = { ...o, said: o.said.replace(ON_FIRE, (_, w) => 'flaming ' + w) }; }
  if (o.same) { const { seed, ...rest } = o; o = { ...rest, same: true, vary: false }; }   // (the same thing every time: no seed, nothing varied)
  const drawn = drawnAs(input, o);
  if (drawn) {   // (a drawing it knows: the thing by its name, and what was drawn kept, userData.drawn)
    const obj = generate(drawn.name, { ...o, doodle: false });
    obj.userData.generatedSpec = { ...obj.userData.generatedSpec, drawn };
    obj.userData.drawn = drawn;
    return obj;
  }
  const said = taughtIn(o.said ?? promptOf(input));   // (the words as asked, before the word map: 'a wolf' is a wolf to the creature builder; what the player taught put in)
  const place = o.place !== false && placeOf(said);   // ('a campsite': a tent, a campfire, logs round it... gen-places.js)
  if (place) return makePlace(place, input, o);
  input = read(input);
  const text = promptOf(input);
  if (text) {
    const many = manyOf(text, said);   // (three or more things, or a count of one)
    if (many?.one) return generate(withPrompt(input, many.one), { ...o, said: said ? (countOf(said)?.rest ?? said) : undefined });   // ('one apple')
    if (many) return makeMany(many, input, o);
    // two things in one prompt ('a sword with a dragon on it', 'a cat on a table', 'a dog and a cat'), or one made of something
    const plan = planOf(text, keep()), asked = said ? planOf(said, keep()) : plan, same = !!asked.other === !!plan.other;
    if (plan.how === 'full' && isThing(plan.prompt)) {   // ('a barrel of gunpowder': the barrel, and it explodes; 'a bottle of water': the bottle)
      const boom = EXPLOSIVE.test(same ? asked.other : plan.other) ? 'explosive ' : '';
      return generate(withPrompt(input, boom + plan.prompt), { ...o, said: same ? boom + asked.prompt : undefined });
    }
    if (plan.other && thingSaid(plan.prompt, plan.other, plan.how, text)) {
      if (plan.how === 'made' && BRICKS.test(plan.other)) return generate(withPrompt(input, 'lego ' + plan.prompt), { ...o, said: same ? 'lego ' + asked.prompt : undefined });   // ('made of lego': built from toy bricks, gen-styles.js)
      if (plan.how === 'made') { const st = stuffOf(plan.other); if (st) return generate(withPrompt(input, plan.prompt), { ...st, ...o, said: same ? asked.prompt : undefined }); }
      else if (thingSaid(plan.other, plan.prompt, plan.how, text) || (plan.how === 'with' && crestFor(same ? asked.other : plan.other))) {
        // (a crest that is a symbol, 'a shield with a star on it', is drawn in code: no second thing made for it; an animal
        // drawn as a crest is made only if it stands on the thing instead, 'a table with a cat on it')
        const words = same ? asked.other : plan.other, crest = plan.how === 'with' ? crestFor(words) : null, o2 = { ...o, colour: undefined, color: undefined, stuff: undefined, said: same ? asked.other : undefined };
        const a = generate(withPrompt(input, plan.prompt), { ...o, said: same ? asked.prompt : undefined });
        let b = null; const g = together(a, crest && isSymbol(crest) ? null : () => (b = generate(plan.other, o2)), plan.how, { words, sized: [sized(plan.prompt), sized(plan.other)] });
        const other = crest && isSymbol(crest) ? null : b ? b.userData.generatedSpec : generate.spec(plan.other, o2);
        g.userData.generatedSpec = { ...a.userData.generatedSpec, with: { how: plan.how, ...(other ? { spec: other } : {}), ...(crest ? { crest } : {}) } };
        g.userData.generatedInput = input;
        return g;
      }
    }
    // the words that change it (a size, spikes, a glow, a shine, its age): put on after it is made; a thing's own name
    // is not one ('a glowing spikes' is the spike trap glowing, not spiky)
    const nm = namedIn(text), t = tokens(text), mark = 'qqthingqq';
    const ch = changesOf(nm ? [...t.slice(0, nm.at), mark, ...t.slice(nm.at + nm.words)].join(' ') : text);
    if (!ch.boom && changesOf(said || text).boom) ch.boom = true;   // (words that say it explodes, read as a name: 'an explosive barrel' is the oil drum, 'a powder keg' a barrel; it explodes)
    if (nm) ch.prompt = ch.prompt.replace(mark, t.slice(nm.at, nm.at + nm.words).join(' '));
    if (!ch.style && said) { const own = new Set(nm ? t.slice(nm.at, nm.at + nm.words) : []); ch.style = styleOf(tokens(said).filter(w => !own.has(w)).join(' ')); }   // (a style word the word map read as another: 'low poly', 'poly' read as 'pole')
    if (!ch.style) { const st = styleOf(said || text); if (st === 'magic' || st === 'enchanted' || st === 'legendary') { ch.style = st; ch.styleNamed = true; if (st === 'legendary' && !ch.shine) ch.shine = 1; } }   // (in its name too: 'a magic sword' the network knows is still magic: its sparkles, on its own colours and size, styleNamed)
    if (ch.prompt && ch.prompt !== text.toLowerCase().trim()) input = withPrompt(input, ch.prompt);
    let obj = make(input, { ...(ch.wear !== null && o.wear === undefined ? { ...o, wear: ch.wear } : o), said });
    obj.userData.generatedInput = withPrompt(input, text);
    if (ch.glow) ch.colour = glowOf(obj.userData.generatedSpec, said);
    if (ch.boom) {   // (an exploding thing: a flame crest on its front, and a game can tell: userData.explosive)
      const spec = obj.userData.generatedSpec, crest = crestFor('flame');
      obj = together(obj, null, 'with', { words: 'flame' });
      Object.assign(obj.userData, { generatedSpec: { ...spec, with: { how: 'with', crest } }, generatedInput: withPrompt(input, text), explosive: true });
    }
    if (ch.style === 'pirate') {   // (a pirate thing: a skull and crossbones on its front, and weathered: change())
      const spec = obj.userData.generatedSpec, crest = crestFor('crossbones');
      obj = together(obj, null, 'with', { words: 'skull and crossbones' });
      Object.assign(obj.userData, { generatedSpec: { ...spec, with: { how: 'with', crest } }, generatedInput: withPrompt(input, text) });
    }
    return change(obj, ch);
  }
  return make(input, o);
}
// animals the creature builder makes (bones, fur, skin, ways to move) rather than a sculpt of one: by the word asked for, a
// thing the network picked or a creature it guessed ('a panther' a black leopard, 'a unicorn' a white horse with a horn).
// A toy, a statue or one made of something ('a lion made of gold') stays the sculpt.
const LIKE_WORDS = {
  lion: 'lion', lions: 'lion', lioness: 'lion', tiger: 'tiger', tigers: 'tiger', tigress: 'tiger', leopard: 'leopard', leopards: 'leopard', cheetah: 'leopard',
  jaguar: 'leopard', panther: ['leopard', { colour: '#1c1a1a', accent: '#0c0a0a' }], wolf: 'wolf', wolves: 'wolf', fox: 'fox', foxes: 'fox', panda: 'panda',
  pandas: 'panda', zebra: 'zebra', zebras: 'zebra', giraffe: 'giraffe', giraffes: 'giraffe', hippo: 'hippo', hippos: 'hippo', hippopotamus: 'hippo',
  rhino: 'rhino', rhinos: 'rhino', rhinoceros: 'rhino', elephant: 'elephant', elephants: 'elephant', mammoth: ['elephant', { colour: '#6a4a32', accent: '#3a2a1c' }],
  camel: 'camel', camels: 'camel', sheep: 'sheep', lamb: 'sheep', ram: ['sheep', { build: { horns: 'curved' } }], crocodile: 'crocodile', alligator: 'crocodile',
  croc: 'crocodile', monkey: 'monkey', monkeys: 'monkey', chimp: 'monkey', chimpanzee: 'monkey', ape: 'monkey', baboon: 'monkey', orangutan: ['monkey', { colour: '#a8582a' }],
  gorilla: ['monkey', { colour: '#2a2624', belly: '#5a5048', pattern: 'plain', build: { tail: 0, head: .15, sw: .2, cw: .16 }, size: 1.7 }], donkey: ['horse', { colour: '#8a8480', belly: '#d8d2ca', accent: '#3a3430', pattern: 'plain', size: 1.6, build: { ear: 'long', earS: 1.25, earOut: .5 } }],
  unicorn: ['horse', { colour: '#f4f2f0', belly: '#faf8f6', accent: '#e8d8f0', mane: '#e8d8f0', horn: '#f0dca0', pattern: 'plain', build: { horns: 'unicorn', mane: 1.5 } }], horse: 'horse', pony: ['horse', { size: 1.5 }],
  phoenix: ['hawk', { colour: '#e0461a', accent: '#f8c030', belly: '#f89a2a' }], firebird: ['hawk', { colour: '#e0461a', accent: '#f8c030', belly: '#f89a2a' }],
  // more animals, each one of the creature builder's own with its build and coat changed ('a flamingo' a pink heron with a
  // bent beak, 'a kangaroo' one that stands up with a long thick tail); two words first ('polar bear', 'sea lion')
  flamingo: ['heron', { colour: '#f08ca0', belly: '#f6aab8', accent: '#1a1616', wing: '#e8708a', pattern: 'plain', beak: '#efd2c8', legs: '#e88a9a', size: 1.3, build: { beak: 'hook', beakL: .12, beakR: 1.3, neck: .42, shank: .62, crest: 0 } }],
  swan: ['duck', { colour: '#f4f2ec', belly: '#f8f6f2', accent: '#f0ece4', pattern: 'plain', beak: '#e87a20', legs: '#2a2624', size: 1.4, build: { neck: .3, neckA: 1.4, neckR: .036, head: .065 } }],
  goose: ['duck', { colour: '#8a8278', belly: '#ece6dc', accent: '#2a2624', pattern: 'hood', beak: '#2a2624', legs: '#2a2624', size: .95, build: { neck: .2, neckA: 1.35 } }],
  seagull: ['crow', { colour: '#f4f4f2', belly: '#fafafa', accent: '#f4f4f2', wing: '#9aa2ac', pattern: 'plain', beak: '#e8c020', legs: '#e8a888', eyes: '#e8d8a0', size: .6 }],
  pelican: ['heron', { colour: '#f2f0ea', belly: '#f8f6f2', accent: '#3a3634', wing: '#e8e4dc', pattern: 'tips', beak: '#e8b040', legs: '#5a5650', size: 1.6, build: { beak: 'flat', beakL: .4, beakR: 2.5, head: .07, neck: .22, shank: .3, leg: .8, bw: .14, bh: .15, crest: 0 } }],
  toucan: ['crow', { colour: '#141414', belly: '#f4e8b0', accent: '#141414', pattern: 'plain', beak: '#f08a1c', legs: '#4a7ab8', size: .55, build: { beakL: .2, beakR: 2.1 } }],
  parrot: ['hawk', { colour: '#d82a1c', belly: '#e04a2a', accent: '#2a5ad8', wing: '#2a6ad0', pattern: 'tips', beak: '#ece4d4', legs: '#6a6460', eyes: '#f0ecd8', size: .6, build: { tail: .5, tailW: .06, beakL: .06 } }],
  peacock: ['chicken', { colour: '#1a5ab8', belly: '#1a4a9a', accent: '#1a8a6a', wing: '#2a8a6a', pattern: 'plain', beak: '#c8c0a8', legs: '#8a8478', size: 1.1, build: { comb: 0, crest: .8, tail: .12, tailW: .1, tailA: .5, fan: .5, neck: .14 } }],
  ostrich: ['heron', { colour: '#2a2624', belly: '#3a3430', accent: '#f0ece4', pattern: 'tips', beak: '#d8b898', legs: '#d8a898', size: 2.4, build: { beak: 'cone', beakL: .07, beakR: 1.5, neck: .4, neckR: .04, head: .06, bw: .17, bh: .17, bl: .48, wing: .3, chord: .2, tail: .15, shank: .55, leg: 1.6, crest: 0 } }],
  turkey: ['chicken', { colour: '#5a3e2c', belly: '#4a3424', accent: '#2a2420', pattern: 'tips', comb: '#c8281e', beak: '#d8c8a8', legs: '#c89a8a', size: .9, build: { tail: .5, tailW: .25, tailA: 1.4, comb: 1 } }],
  pigeon: ['crow', { colour: '#8a909a', belly: '#9aa0aa', accent: '#3a6a6a', pattern: 'hood', beak: '#3a3434', legs: '#d8746a', eyes: '#e07a20', size: .32, build: { beakL: .06, beakR: .9 } }],
  dove: ['crow', { colour: '#f2f0ec', belly: '#f6f4f0', accent: '#e8e4dc', pattern: 'plain', beak: '#3a3434', legs: '#d8746a', size: .3, build: { beakL: .06, beakR: .9 } }],
  eagle: ['hawk', { colour: '#4a3424', belly: '#5a4030', accent: '#f4f2ec', pattern: 'hood', beak: '#e8c030', legs: '#e8c030', size: .9 }],
  hummingbird: ['songbird', { colour: '#2a8a5a', belly: '#e8e4dc', accent: '#c8285a', pattern: 'hood', size: .09, build: { beakL: .13, beakR: .5, crest: 0 } }],
  kangaroo: ['monkey', { colour: '#b07a4a', belly: '#e0c8a8', accent: '#6a4426', pattern: 'plain', nose: '#2a1c14', size: 1.5, build: { tail: 1.05, tailA: -.55, tailCurl: .12, tailR: 2.6, arm: .32, armR: .03, hand: .9, foot: 2.4, leg: 1.25, legR: .06, ear: 'up', earS: 1.3, snout: .16, head: .11, hunch: .45, sw: .13, cw: .15, belly: .1 } }],
  koala: ['bear', { colour: '#8a8a88', belly: '#dcd8d0', accent: '#2a2828', pattern: 'plain', nose: '#1a1818', size: .7, build: { earS: 1.7, snout: .05, snoutR: .06, head: .15, tail: 'stub', leg: 1.2 } }],
  sloth: ['monkey', { colour: '#8a7a62', belly: '#d8ccb4', accent: '#3a2e20', pattern: 'mask', size: .7, build: { tail: 0, arm: .7, hand: 1.7, head: .12, snout: .02, ear: 'round', earS: .4, hunch: .5, leg: .8 } }],
  otter: ['dog', { colour: '#6a4a30', belly: '#d8c4a4', accent: '#3a281c', pattern: 'face', size: 1.1, nose: '#1a1412', build: { H: .32, long: 1.25, gw: .95, gh: .8, leg: .55, tail: 'thick', tailL: .7, tailA: -.15, tailCurl: 0, ear: 'round', earS: .38, snout: .07, snoutR: .05, head: .125, cheek: .9, eyeS: 1.15, eyeSide: .35 } }],
  beaver: ['dog', { colour: '#7a5232', belly: '#9a7452', accent: '#4a3220', pattern: 'plain', size: 1, nose: '#1a1412', paddle: '#3a3430', build: { H: .38, long: .9, arch: .08, gw: 1.3, gh: 1.2, leg: .5, tail: 'paddle', tailL: .45, tailA: -.12, ear: 'round', earS: .4, snout: .07, snoutR: .058, head: .12, cheek: 1, eyeS: 1.05, teeth: 0 } }],
  raccoon: ['fox', { colour: '#7a7672', belly: '#d8d4cc', accent: '#1c1a1a', pattern: 'mask', size: .8, build: { snout: .09, ear: 'round', earS: 1.1, leg: .75, tail: 'bushy', tailL: .55 } }],
  skunk: ['fox', { colour: '#1c1a1a', belly: '#1c1a1a', accent: '#f0eee8', pattern: 'back', size: .65, build: { snout: .09, ear: 'round', earS: .8, leg: .65, tail: 'bushy', tailL: .7, tailA: 1.2, tailCurl: .3, gw: .95, gh: .95 } }],
  badger: ['bear', { colour: '#7a7876', belly: '#f0eee8', accent: '#1c1a1a', pattern: 'mask', size: .8, build: { H: .42, long: 1.05, leg: 1.1, snout: .1, snoutR: .04, ear: 'round', earS: .5 } }],
  hedgehog: ['mouse', { colour: '#6e5640', belly: '#d8c4a8', accent: '#4a3a2c', pattern: 'face', size: .25, quill: '#3a2c20', quilltip: '#c8b494', fur: { length: .012, lean: .2 }, build: { gw: 1.45, gh: 1.25, leg: .5, snout: .12, ear: 'round', earS: .7, tail: 'stub', quills: 2.4, quillL: .11 } }],
  squirrel: ['mouse', { colour: '#a8582a', belly: '#ecd8c0', accent: '#6a3418', pattern: 'plain', size: .45, build: { tail: 'bushy', tailL: .8, tailA: 1.25, tailCurl: .45, ear: 'point', earS: 1, leg: .8, crouch: 1 } }],
  hamster: ['mouse', { colour: '#d8a060', belly: '#f4ece0', pattern: 'plain', size: .14, build: { tail: 'stub', gw: 1.35, gh: 1.1, snout: .05, ear: 'round', earS: 1 } }],
  rat: ['mouse', { colour: '#6a625c', belly: '#a8a098', size: .4 }], mole: ['mouse', { colour: '#2a2624', belly: '#3a3430', pattern: 'plain', size: .16, build: { eyeS: .4, ear: 'none', snout: .14, leg: .5, tail: 'stub' } }],
  'guinea pig': ['mouse', { colour: '#c88a4a', belly: '#f0e8dc', accent: '#f4f0e8', pattern: 'patches', size: .25, build: { tail: 'stub', gw: 1.35, gh: 1.15, leg: .5, ear: 'round', snout: .05 } }],
  bison: ['cow', { colour: '#4a3424', belly: '#5a4030', accent: '#2a1c14', mane: '#3a2818', horn: '#3a3430', pattern: 'plain', size: 3, build: { hump: .55, ruff: .7, horns: 'curved', hornS: .7, coat: 'fur', head: .12, headA: .9 } }],
  buffalo: ['cow', { colour: '#3a3230', belly: '#4a403c', accent: '#2a2220', horn: '#4a4440', pattern: 'plain', size: 2.8, build: { horns: 'curved', hornS: 1.3 } }],
  yak: ['cow', { colour: '#2a2420', belly: '#3a302a', accent: '#1c1814', horn: '#d8d0c0', pattern: 'plain', size: 2.6, fur: { length: .09 }, build: { hump: .4, horns: 'curved', coat: 'fur' } }],
  bull: ['cow', { colour: '#3a2e28', belly: '#4a3c34', accent: '#2a2220', horn: '#e8e0cc', pattern: 'plain', build: { horns: 'curved' } }], ox: ['cow', { colour: '#8a5a34', belly: '#a87a50', pattern: 'plain', horn: '#e8e0cc', build: { horns: 'curved', hornS: 1.2 } }],
  calf: ['cow', { size: 1.1, build: { horns: 'none', head: .12 } }], foal: ['horse', { size: 1.2, build: { head: .11, leg: .9 } }], puppy: ['dog', { size: .45, build: { head: .13 } }], kitten: ['cat', { size: .25, build: { head: .12, eyeS: 1.5 } }],
  boar: ['pig', { colour: '#6a5444', belly: '#7a6454', accent: '#2a201a', pattern: 'back', nose: '#3a2e28', size: 1.3, build: { tusks: 1.2, coat: 'fur', ear: 'point' } }],
  goat: ['deer', { colour: '#e8e4dc', belly: '#f2efe8', accent: '#5a5048', pattern: 'plain', horn: '#8a8070', hoof: '#3a3430', size: 1.2, build: { horns: 'long', hornS: .8, ear: 'flop', earS: .8, tail: 'stub', H: .7, gw: .95, gh: .95, neck: .26, snout: .13 } }],
  llama: ['camel', { colour: '#ece4d4', belly: '#f4eee4', accent: '#8a7a64', pattern: 'plain', size: 2, build: { hump: 0, neck: .55, neckA: 1.3, ear: 'point', earS: 1.5, tail: 'stub', coat: 'fur', tuft: 0 } }],
  alpaca: ['camel', { colour: '#c89a6a', belly: '#d8b48a', accent: '#8a6a44', pattern: 'plain', size: 1.5, build: { hump: 0, neck: .5, neckA: 1.3, ear: 'point', earS: 1.4, tail: 'stub', coat: 'fur', tuft: 0 } }],
  moose: ['deer', { colour: '#5e4430', belly: '#6e5440', pattern: 'plain', size: 3, build: { horns: 'antlers', hornS: 1.6, snout: .2, snoutR: .06, H: .95 } }],
  hyena: ['dog', { colour: '#a8906a', belly: '#d8c8a8', accent: '#3a2e24', pattern: 'dots', size: 1.3, build: { ear: 'round', earS: 1.2, tail: 'thin', H: .68 } }],
  coyote: ['wolf', { colour: '#a88a68', belly: '#e8dcc8', accent: '#5a4a3a', pattern: 'back', size: 1.1 }], jackal: ['wolf', { colour: '#b8925a', belly: '#e8dcc8', accent: '#3a2e24', pattern: 'back', size: 1 }],
  cougar: ['leopard', { colour: '#c8965a', belly: '#ecdcc0', accent: '#3a2a1c', pattern: 'plain', size: 2 }], puma: ['leopard', { colour: '#c8965a', belly: '#ecdcc0', accent: '#3a2a1c', pattern: 'plain', size: 2 }],
  'mountain lion': ['leopard', { colour: '#c8965a', belly: '#ecdcc0', accent: '#3a2a1c', pattern: 'plain', size: 2 }], cheetah: ['leopard', { colour: '#d8b060', belly: '#f2e6c8', accent: '#1c1410', pattern: 'dots', size: 2 }],
  lynx: ['cat', { colour: '#b8986a', belly: '#e8dcc8', accent: '#3a2e24', pattern: 'dots', size: 1, build: { tail: 'stub', earS: 1.3 } }],
  'polar bear': ['bear', { colour: '#f2efe6', belly: '#f6f3ec', accent: '#d8d0bc', pattern: 'plain', size: 2.4 }],
  seal: ['fish', { colour: '#6a6460', belly: '#a8a49c', accent: '#4a4440', pattern: 'spots', eyes: '#141414', fin: '#5a5450', size: 1.6, build: { bh: .14, bw: .13, peak: .25, snout: .55, dorsal: 'none', tailF: 'fan', tailS: .7, pect: 1.6, anal: 0, mouth: .25, eyeS: 1.4, coat: 'slick' } }],
  'sea lion': ['fish', { colour: '#7a5a40', belly: '#9a7a5a', accent: '#5a4030', pattern: 'plain', eyes: '#141414', fin: '#5a4030', size: 2, build: { bh: .14, bw: .13, peak: .22, snout: .55, dorsal: 'none', tailF: 'fan', tailS: .7, pect: 1.8, anal: 0, mouth: .25, eyeS: 1.3, coat: 'slick' } }],
  walrus: ['fish', { colour: '#a87a62', belly: '#b88a72', accent: '#7a5a48', pattern: 'plain', eyes: '#141414', fin: '#8a6450', horn: '#efe6d2', size: 3, build: { bh: .17, bw: .16, peak: .2, snout: .4, dorsal: 'none', tailF: 'fan', tailS: .6, pect: 1.5, anal: 0, mouth: .3, eyeS: .9, coat: 'slick', tusks: 1 } }],
  stingray: ['fish', { colour: '#6a6458', belly: '#ecebe2', accent: '#4a443a', fin: '#625c50', pattern: 'spots', size: .9, build: { bh: .05, bw: .1, peak: .1, snout: .2, dorsal: 'none', tailF: 'point', pect: 0, anal: 0, mouth: .2, eyeS: .7, ray: .85, whip: .7 } }],
  caterpillar: ['serpent', { colour: '#7ac83a', belly: '#c8e88a', accent: '#4a8a2a', pattern: 'bands', size: .25, build: { r: .07, head: .07, snout: .02, fangs: 0, eyeS: 1.3, pupil: 'round', spikes: 0, hood: 0, horns: 'none', crest: 0, rattle: 0, coat: 'skin' } }],
  worm: ['serpent', { colour: '#d8908a', belly: '#e8a8a0', accent: '#c87a74', pattern: 'bands', size: .2, build: { r: .035, head: .04, snout: .02, fangs: 0, eyeS: .3, pupil: 'round', spikes: 0, hood: 0, horns: 'none', crest: 0, rattle: 0, coat: 'slick' } }],
  earthworm: ['serpent', { colour: '#d8908a', belly: '#e8a8a0', accent: '#c87a74', pattern: 'bands', size: .2, build: { r: .035, head: .04, snout: .02, fangs: 0, eyeS: .3, pupil: 'round', spikes: 0, hood: 0, horns: 'none', crest: 0, rattle: 0, coat: 'slick' } }],
  mantis: ['ant', { colour: '#7ab83a', belly: '#a8d870', accent: '#5a9a2a', pattern: 'plain', legs: '#6aa832', build: { H: .17, head: .07, tw: .035, th: .035, tl: .2, aw: .06, ah: .055, al: .3, abA: .1, waist: .3, legL: .27, legR: .7, ant: .14, mand: 0, eyeS: 1.6, eyeSide: .95 } }],
  grasshopper: ['ant', { colour: '#7ab83a', belly: '#b8d880', accent: '#4a8a2a', pattern: 'plain', legs: '#5a9a2a', build: { H: .13, head: .08, tw: .06, th: .07, tl: .12, aw: .07, ah: .075, al: .3, abA: -.05, waist: .2, legL: .28, legR: 1.1, ant: .3, mand: 0, eyeS: 1.2 } }],
  moth: ['butterfly', { colour: '#8a7a64', belly: '#a89a84', accent: '#5a4a3a', wing: '#b8a888' }], wasp: ['bee', { colour: '#e8c81c', accent: '#1a1814', build: { fuzz: 0, waist: 1.6 } }], hornet: ['bee', { colour: '#d8a01c', accent: '#3a1c10', build: { fuzz: 0, waist: 1.6 } }],
  'komodo dragon': ['crocodile', { colour: '#6a6250', belly: '#8a826e', accent: '#4a4434', pattern: 'plain', size: 2.6, build: { snout: .15, teeth: 0, spikes: 0, H: .3, leg: .85 } }],
  // sea, river and odd animals (Rob's 11-23 list): the fish, the shark, the lizard, the mouse, the dog and the beetle changed
  dolphin: ['shark', { colour: '#7a8898', belly: '#e8ecef', accent: '#5a6878', pattern: 'back', size: 2.2, build: { teeth: 0, mouth: .45, snout: .75, low: 0, coat: 'slick' } }],
  dolphins: ['shark', { colour: '#7a8898', belly: '#e8ecef', accent: '#5a6878', pattern: 'back', size: 2.2, build: { teeth: 0, mouth: .45, snout: .75, low: 0, coat: 'slick' } }],
  porpoise: ['shark', { colour: '#6a7480', belly: '#dcdfe2', accent: '#4a545e', pattern: 'back', size: 1.7, build: { teeth: 0, mouth: .35, snout: .45, low: 0, coat: 'slick' } }],
  orca: ['shark', { colour: '#121214', belly: '#f4f4f2', accent: '#7e8288', fin: '#121214', pattern: 'orca', size: 6, build: { teeth: 0, mouth: .5, snout: .55, dorsalH: .28, low: 0, coat: 'slick' } }],
  'killer whale': ['shark', { colour: '#121214', belly: '#f4f4f2', accent: '#7e8288', fin: '#121214', pattern: 'orca', size: 6, build: { teeth: 0, mouth: .5, snout: .55, dorsalH: .28, low: 0, coat: 'slick' } }],
  clownfish: ['fish', { colour: '#f07a1c', belly: '#f49a3c', accent: '#f6f4ee', fin: '#e8641c', pattern: 'stripes', size: .1 }],
  goldfish: ['fish', { colour: '#f08a1c', belly: '#f4b05a', accent: '#f8c870', fin: '#f49a3c', pattern: 'plain', size: .12, build: { bh: .19, bw: .1, peak: .1, snout: .3, mouth: .3, eyeS: 1.6, dorsalH: .14, tailF: 'veil', tailS: 1.3, pect: 1.2, anal: 1.3 } }],
  koi: ['fish', { colour: '#f4f0e8', belly: '#f8f6f0', accent: '#e8501c', fin: '#f4ece0', pattern: 'patches', size: .6 }],
  piranha: ['fish', { colour: '#7a8a8a', belly: '#e0402a', accent: '#5a6a6a', fin: '#c8402a', pattern: 'plain', size: .3, build: { teeth: 5, mouth: .6, bh: .16 } }],
  'manta ray': ['fish', { colour: '#24262a', belly: '#ecebe6', accent: '#141416', fin: '#24262a', pattern: 'back', size: 4, build: { bh: .06, bw: .11, peak: .15, snout: .05, dorsal: 'none', tailF: 'point', pect: 0, anal: 0, mouth: .45, eyeS: .6, ray: 1.25, sweep: 1, whip: .35, lobes: 1 } }],
  salamander: ['lizard', { colour: '#1a1a1c', belly: '#2a2a2c', accent: '#f0c81c', pattern: 'spots', size: .22, build: { coat: 'slick', spikes: 0, gw: .95 } }],
  newt: ['lizard', { colour: '#8a5a2a', belly: '#f08a1c', accent: '#3a2a1a', pattern: 'spots', size: .12, build: { coat: 'slick', spikes: 0 } }],
  chameleon: ['lizard', { colour: '#5aa83a', belly: '#a8d870', accent: '#e8c83a', pattern: 'stripes', size: .35, build: { spikes: .5, gh: .6 } }],
  iguana: ['lizard', { colour: '#5a8a3c', belly: '#a8c880', accent: '#3a5a2a', pattern: 'bands', size: 1.2, build: { spikes: 1 } }],
  meerkat: ['mouse', { colour: '#c8a878', belly: '#e8d8b8', accent: '#3a2e24', pattern: 'mask', size: .3, build: { tail: 'thin', ear: 'round', earS: .5, snout: .08, leg: 1.1 } }],
  anteater: ['dog', { colour: '#8a7a64', belly: '#a89a84', accent: '#1c1a1a', pattern: 'back', size: 1.8, build: { snout: .32, snoutR: .03, ear: 'round', earS: .45, tail: 'bushy', tailL: .9, tailA: -.1, tailCurl: 0 } }],
  porcupine: ['mouse', { colour: '#3a3028', belly: '#5a4a3a', accent: '#2a221c', pattern: 'plain', size: .75, quill: '#ece4d4', quilltip: '#1c1a18', fur: { length: .02, lean: .25 }, build: { gw: 1.35, gh: 1.15, leg: .55, snout: .09, ear: 'round', earS: .5, tail: 'stub', quills: .9, quillL: .22 } }],
  firefly: ['beetle', { colour: '#3a2a1c', belly: '#f0e040', accent: '#e86a2a' }], fireflies: ['beetle', { colour: '#3a2a1c', belly: '#f0e040', accent: '#e86a2a' }],
  pegasus: ['horse', { colour: '#f4f2f0', belly: '#faf8f6', accent: '#e0e4f0', wing: '#f4f2f0', mane: '#e0e4f0', pattern: 'plain', build: { wings: 1.4, mane: 1.2 } }],
};
// one look for each breed and kind the review found all alike (fix 2: 'a beagle', 'a carp', 'a cockroach' and 'an emu' were
// the same dog, fish, beetle and songbird as every other): its own colours, coat and build
const KINDS_TOO = {
  // dogs
  beagle: ['dog', { colour: '#b07a3e', belly: '#f4f0e8', accent: '#2a2420', pattern: 'back', size: .65, build: { ear: 'flop', earS: 1.35, leg: .85, tail: 'thin', tailA: .9, tailCurl: .1 } }],
  bulldog: ['dog', { colour: '#d8bc94', belly: '#f4efe6', accent: '#f4efe6', pattern: 'patches', size: .6, build: { H: .42, gw: 1.4, gh: 1.2, sq: 2.6, snout: .035, snoutR: .065, cheek: 1, head: .135, ear: 'round', earS: .7, leg: .9, tail: 'stub', tuck: .1 } }],
  collie: ['dog', { colour: '#b0662a', belly: '#f4efe6', accent: '#f4efe6', pattern: 'socks', size: .95, fur: { length: .07 }, build: { snout: .18, snoutR: .03, head: .1, ear: 'point', earS: .85, tail: 'bushy', tailL: .55, tailA: -.5, ruff: .6 } }],
  dachshund: ['dog', { colour: '#8a4a22', belly: '#a8643a', accent: '#5a2e14', pattern: 'plain', size: .7, build: { H: .36, long: 1.55, leg: .5, snout: .15, snoutR: .036, ear: 'flop', earS: 1.35, tail: 'thin', tailA: .3 } }],
  dalmatian: ['dog', { colour: '#f4f2ee', belly: '#f8f6f2', accent: '#1a1818', pattern: 'dots', size: 1, build: { H: .72, gw: .95, tuck: .5, leg: 1.1, ear: 'flop', earS: 1, snout: .15, tail: 'thin', tailL: .6, tailA: .2 } }],
  greyhound: ['dog', { colour: '#8a8a8c', belly: '#c8c6c2', accent: '#6a6a6c', pattern: 'plain', size: 1.05, fur: { length: .008 }, build: { H: .78, gw: .72, gh: .85, tuck: .7, leg: 1.25, neck: .22, head: .092, snout: .2, snoutR: .028, ear: 'point', earS: .7, tail: 'thin', tailL: .75, tailA: -.7, tailCurl: .3 } }],
  husky: ['wolf', { colour: '#5a5c62', belly: '#f4f2ee', accent: '#3a3c40', pattern: 'back', eyes: '#6ab0e0', size: 1.1, build: { tail: 'bushy', tailA: .7, tailCurl: .55, earS: 1.05 } }],
  poodle: ['dog', { colour: '#f2efe8', belly: '#f6f3ee', accent: '#e8e2d8', pattern: 'plain', size: .8, fur: { length: .09 }, build: { H: .76, gw: .85, gh: .9, tuck: .6, leg: 1.2, neck: .28, neckA: 1, snout: .16, snoutR: .032, ear: 'flop', earS: 1.15, tail: 'thin', tailA: 1.1, tailCurl: 0 } }],
  sheepdog: ['dog', { colour: '#dcdcd8', belly: '#f2f0ea', accent: '#3a3a40', pattern: 'back', size: 1, fur: { length: .12 }, build: { gw: 1.2, gh: 1.2, snout: .08, snoutR: .05, ear: 'flop', tail: 'stub' } }],
  labrador: ['dog', { colour: '#e0b870', belly: '#ecd09a', accent: '#c89a50', pattern: 'plain', size: 1, build: { H: .64, gw: 1.05, ear: 'flop', earS: 1, snout: .13, snoutR: .045, tail: 'thick', tailL: .55, tailA: .2 } }],
  retriever: ['dog', { colour: '#d8963e', belly: '#e8b868', accent: '#b87a2c', pattern: 'plain', size: 1, fur: { length: .06 }, build: { H: .66, ear: 'flop', earS: 1.1, snout: .14, tail: 'bushy', tailL: .55, tailA: .1 } }],
  chihuahua: ['dog', { colour: '#d8b080', belly: '#f0e0c8', accent: '#b88a5a', pattern: 'plain', size: .28, build: { H: .55, gw: .85, head: .15, snout: .055, snoutR: .036, ear: 'point', earS: 1.45, eyeS: 1.45, leg: .95, tail: 'thin', tailA: .9, tailCurl: .4 } }],
  corgi: ['dog', { colour: '#d8843a', belly: '#f4efe6', accent: '#f4efe6', pattern: 'socks', size: .6, build: { H: .34, long: 1.15, gw: 1.05, leg: .45, snout: .12, ear: 'point', earS: 1.55, tail: 'stub' } }],
  pug: ['dog', { colour: '#d8c09a', belly: '#e0caa8', accent: '#1c1a1a', pattern: 'mask', size: .4, build: { H: .5, gw: 1.3, gh: 1.15, head: .145, snout: .03, snoutR: .06, cheek: 1, ear: 'flop', earS: .7, eyeS: 1.35, tail: 'curl' } }],
  terrier: ['dog', { colour: '#f2ede4', belly: '#f6f2ea', accent: '#8a5a34', pattern: 'patches', size: .5, fur: { length: .05 }, build: { H: .6, snout: .12, snoutR: .042, ear: 'point', earS: .75, tail: 'stub', tailA: 1.2 } }],
  spaniel: ['dog', { colour: '#f2ede4', belly: '#f6f2ea', accent: '#8a4a24', pattern: 'patches', size: .6, fur: { length: .05 }, build: { ear: 'flop', earS: 1.7, snout: .11, tail: 'stub' } }],
  rottweiler: ['dog', { colour: '#1c1a1a', belly: '#a8642a', accent: '#a8642a', pattern: 'socks', size: 1.1, build: { H: .7, gw: 1.2, gh: 1.2, head: .125, snout: .1, snoutR: .052, ear: 'flop', earS: .8, tail: 'stub' } }],
  doberman: ['dog', { colour: '#1c1a1a', belly: '#a8642a', accent: '#a8642a', pattern: 'socks', size: 1.1, build: { H: .8, gw: .9, tuck: .6, leg: 1.2, neck: .28, snout: .18, snoutR: .036, ear: 'point', earS: 1.35, tail: 'stub' } }],
  'german shepherd': ['dog', { colour: '#b8803e', belly: '#d8b07a', accent: '#1c1a1a', pattern: 'back', size: 1.1, build: { H: .7, snout: .16, snoutR: .04, ear: 'point', earS: 1.35, tail: 'bushy', tailL: .6, tailA: -.5 } }],
  'great dane': ['dog', { colour: '#d8b070', belly: '#e0c08a', accent: '#1c1a1a', pattern: 'plain', size: 1.6, build: { H: .9, leg: 1.3, gw: .95, tuck: .5, head: .112, snout: .16, snoutR: .05, ear: 'flop', tail: 'thin', tailL: .6, tailA: -.3 } }],
  'st bernard': ['dog', { colour: '#a8542a', belly: '#f4efe6', accent: '#f4efe6', pattern: 'patches', size: 1.4, fur: { length: .05 }, build: { gw: 1.3, gh: 1.25, head: .13, snout: .1, snoutR: .06, ear: 'flop', tail: 'bushy', tailA: -.6 } }],
  pomeranian: ['dog', { colour: '#e8963a', belly: '#f0b060', accent: '#d8822a', pattern: 'plain', size: .3, fur: { length: .1 }, build: { H: .48, gw: 1.1, snout: .07, snoutR: .032, ear: 'point', earS: .7, tail: 'bushy', tailA: 1.1, tailCurl: .6, ruff: .5 } }],
  // fish
  barracuda: ['fish', { colour: '#8a9aa4', belly: '#e8ecee', accent: '#3a4a54', fin: '#7a8a94', pattern: 'spots', size: 1.2, build: { bh: .065, bw: .055, snout: .9, mouth: .8, teeth: 5, low: 1, dorsal: 'fin', tailF: 'fork' } }],
  carp: ['fish', { colour: '#a8843a', belly: '#e0c890', accent: '#7a5a24', fin: '#9a6a3a', pattern: 'plain', size: .6, build: { bh: .2, bw: .1, peak: .2, dorsal: 'sail', tailF: 'fork', mouth: .35 } }],
  catfish: ['fish', { colour: '#5a5448', belly: '#c8c0a8', accent: '#3a342a', fin: '#4a4438', pattern: 'spots', size: .9, build: { bh: .1, bw: .12, peak: .3, snout: .35, mouth: 1.1, low: 1, dorsal: 'fin', dorsalH: .08, tailF: 'fan', coat: 'slick' } }],
  cod: ['fish', { colour: '#8a8a5a', belly: '#ecead8', accent: '#5a5a34', fin: '#7a7a4a', pattern: 'spots', size: .8, build: { bh: .14, bw: .08, dorsal: 'fin', tailF: 'fan', tailS: .8, mouth: .6 } }],
  herring: ['fish', { colour: '#4a6a8a', belly: '#e8ecf0', accent: '#2a4a6a', fin: '#9aa8b4', pattern: 'back', size: .3, build: { bh: .09, bw: .05, dorsal: 'fin', dorsalH: .08, tailF: 'fork' } }],
  sardine: ['fish', { colour: '#4a7090', belly: '#eef0f2', accent: '#2a4a6a', fin: '#a8b4c0', pattern: 'back', size: .18, build: { bh: .085, bw: .05, dorsal: 'fin', dorsalH: .07, tailF: 'fork' } }],
  anchovy: ['fish', { colour: '#6a8a98', belly: '#eef0f0', accent: '#3a5a68', fin: '#b0bcc4', pattern: 'back', size: .12, build: { bh: .07, bw: .045, snout: .7, mouth: .7, dorsal: 'fin', dorsalH: .06, tailF: 'fork' } }],
  tuna: ['fish', { colour: '#2a3a6a', belly: '#dce2e8', accent: '#1a2a4a', fin: '#e8c83a', pattern: 'back', size: 2, build: { bh: .13, bw: .11, peak: .2, snout: .7, dorsal: 'fin', tailF: 'shark', pect: 1.4 } }],
  swordfish: ['fish', { colour: '#3a4a6a', belly: '#dcdfe4', accent: '#2a3a5a', fin: '#3a4a6a', pattern: 'back', size: 3, build: { bh: .1, bw: .09, snout: 2.2, mouth: .5, dorsal: 'shark', dorsalH: .22, tailF: 'shark', pect: 1.6 } }],
  salmon: ['fish', { colour: '#7a8a9a', belly: '#f0d8c8', accent: '#2a2a2c', fin: '#7a8a9a', pattern: 'spots', size: .8, build: { bh: .13, bw: .08, tailF: 'fork', mouth: .6 } }],
  trout: ['fish', { colour: '#8a9a6a', belly: '#f0d8c0', accent: '#d8504a', fin: '#8a9a6a', pattern: 'spots', size: .45, build: { bh: .12, bw: .07, tailF: 'fan', tailS: .8 } }],
  pike: ['fish', { colour: '#5a6a3a', belly: '#e8e4c0', accent: '#d8d08a', fin: '#7a6a3a', pattern: 'spots', size: 1, build: { bh: .08, bw: .07, snout: 1, mouth: 1, teeth: 4, dorsal: 'fin', tailF: 'fork' } }],
  tadpole: ['fish', { colour: '#2e2c24', belly: '#5a5848', accent: '#1c1a14', fin: '#3a382e', pattern: 'plain', size: .05, build: { bh: .22, bw: .19, peak: .12, snout: .2, dorsal: 'ridge', dorsalH: .03, tailF: 'point', pect: 0, anal: 0, mouth: .2, eyeS: 1.3, coat: 'slick' } }],
  manatee: ['fish', { colour: '#7a7e80', belly: '#8a8e90', accent: '#6a6e70', fin: '#6a6e70', eyes: '#141414', pattern: 'plain', size: 3, build: { bh: .17, bw: .16, peak: .3, snout: .35, dorsal: 'none', tailF: 'fan', tailS: .8, pect: 1.2, anal: 0, mouth: .25, eyeS: .6, coat: 'slick' } }],
  // insects (their size is a game's, as the insects above)
  cockroach: ['beetle', { colour: '#6a3a1c', belly: '#8a5a34', accent: '#5a2a14', legs: '#4a2a14', build: { H: .1, tw: .09, aw: .12, ah: .06, al: .26, ant: .4, mand: 0, shell: .6, legL: .17 } }],
  cricket: ['ant', { colour: '#3a2a1c', belly: '#5a4430', accent: '#2a1c10', legs: '#3a2a1c', build: { H: .13, head: .08, tw: .06, th: .07, tl: .12, aw: .07, ah: .075, al: .26, abA: -.05, waist: .2, legL: .21, legR: 1.1, ant: .45, mand: 0, eyeS: 1.1 } }],
  locust: ['ant', { colour: '#a88a3a', belly: '#d8c080', accent: '#6a5420', legs: '#8a6a2a', build: { H: .13, head: .08, tw: .06, th: .07, tl: .12, aw: .07, ah: .075, al: .32, abA: -.05, waist: .2, legL: .28, legR: 1.1, ant: .2, mand: 0, eyeS: 1.2, wings: 'veil', wingL: .46, wingW: .07 } }],
  flea: ['ant', { colour: '#5a3418', belly: '#6a4428', accent: '#3a1c0c', legs: '#5a3418', build: { H: .12, head: .05, tw: .06, th: .09, tl: .1, aw: .1, ah: .13, al: .19, waist: .6, legL: .2, legR: 1.2, ant: .06, mand: 0, eyeS: .6 } }],
  fly: ['bee', { colour: '#2a2c2e', belly: '#3a3c3e', accent: '#1c1c1e', legs: '#1c1c1e', eyes: '#8a1c14', pattern: 'plain', build: { fuzz: .4, sting: 0, eyeS: 2.6, eyeSide: .55, ant: .05, waist: .4 } }],
  gnat: ['bee', { colour: '#3a3a3a', belly: '#4a4a4a', accent: '#2a2a2a', legs: '#2a2a2a', pattern: 'plain', build: { fuzz: 0, sting: 0, tw: .04, th: .04, aw: .04, ah: .04, al: .14, waist: .4, legL: .3, legR: .5, ant: .15, eyeS: 1.3, wingL: .3 } }],
  mosquito: ['bee', { colour: '#4a4440', belly: '#8a847c', accent: '#2a2420', legs: '#3a3430', pattern: 'bands', build: { fuzz: 0, sting: 1.5, tw: .045, th: .05, aw: .035, ah: .035, al: .26, waist: .4, legL: .45, legR: .5, ant: .18, wingL: .34, wingW: .06, eyeS: 1.4 } }],
  termite: ['ant', { colour: '#e8dcc4', belly: '#f0e8d8', accent: '#c88a4a', legs: '#e0d0b4', build: { head: .08, aw: .1, ah: .08, al: .2, waist: .7, mand: 1, legL: .2 } }],
  // birds
  albatross: ['crow', { colour: '#f4f4f2', belly: '#fafafa', accent: '#3a3a3c', wing: '#3a3a3c', pattern: 'plain', beak: '#f0c8a0', legs: '#e8c0b0', eyes: '#1a1410', size: 1.1, build: { beak: 'hook', beakL: .12, beakR: 1.2, wing: 1.2, chord: .14 } }],
  cockatoo: ['hawk', { colour: '#f4f2ee', belly: '#f8f6f2', accent: '#f0d83a', wing: '#f4f2ee', pattern: 'plain', beak: '#3a3434', legs: '#5a5a5a', eyes: '#141414', size: .5, build: { crest: 1.4, tail: .4, tailW: .07, beakL: .06 } }],
  macaw: ['hawk', { colour: '#d82a1c', belly: '#e04a2a', accent: '#f0c81c', wing: '#2a6ad0', pattern: 'tips', beak: '#ece4d4', legs: '#6a6460', eyes: '#f0ecd8', size: .85, build: { tail: .9, tailW: .05, beakL: .07 } }],
  cormorant: ['duck', { colour: '#1c1e20', belly: '#2a2c2e', accent: '#1c1e20', pattern: 'plain', beak: '#3a3430', legs: '#1c1c1c', size: .8, build: { up: .45, neck: .22, neckA: 1.3, beak: 'hook', beakL: .1 } }],
  dodo: ['chicken', { colour: '#8a8a86', belly: '#a8a8a2', accent: '#f0ece4', pattern: 'tips', beak: '#d8c890', legs: '#e0c050', size: .9, build: { bw: .2, bh: .2, head: .09, beak: 'hook', beakL: .12, beakR: 1.6, wing: .2, comb: 0, tail: .12, tailA: 1.2 } }],
  emu: ['heron', { colour: '#5a4a3c', belly: '#6a5a4a', accent: '#3a2e24', pattern: 'plain', beak: '#2a2420', legs: '#5a5048', size: 1.9, build: { beak: 'cone', beakL: .07, beakR: 1.5, neck: .38, neckR: .04, head: .06, bw: .17, bh: .17, bl: .45, wing: .2, chord: .15, tail: .12, shank: .55, leg: 1.6, crest: 0 } }],
  grouse: ['chicken', { colour: '#7a5a3a', belly: '#9a7a58', accent: '#3a2a1c', pattern: 'spots', comb: '#d8281e', beak: '#3a3430', legs: '#c8b89a', size: .45, build: { comb: .4, tail: .2, tailA: .3, neck: .05 } }],
  partridge: ['chicken', { colour: '#8a7a6a', belly: '#a89a8a', accent: '#c8783a', pattern: 'hood', beak: '#5a5048', legs: '#c8a080', size: .33, build: { comb: 0, tail: .12, tailA: .1, neck: .04 } }],
  quail: ['chicken', { colour: '#7a6248', belly: '#a88a68', accent: '#2a2420', pattern: 'spots', beak: '#3a3430', legs: '#c8a080', size: .2, build: { comb: 0, crest: .6, tail: .1, tailA: .1, neck: .03 } }],
  pheasant: ['chicken', { colour: '#a8582a', belly: '#8a4a24', accent: '#1a5a3a', pattern: 'hood', comb: '#c8281e', beak: '#d8c8a0', legs: '#8a7a6a', size: .8, build: { tail: .7, tailW: .05, tailA: .15, comb: .6 } }],
  gull: ['crow', { colour: '#f4f4f2', belly: '#fafafa', accent: '#f4f4f2', wing: '#9aa2ac', pattern: 'plain', beak: '#e8c020', legs: '#e8a888', eyes: '#e8d8a0', size: .6 }],
  tern: ['crow', { colour: '#f4f4f2', belly: '#fafafa', accent: '#1a1a1c', wing: '#c8ccd2', pattern: 'hood', beak: '#e0401c', legs: '#e0401c', size: .35, build: { tail: .4, tailW: .05, wing: .8 } }],
  ibis: ['heron', { colour: '#f4f2ee', belly: '#f8f6f2', accent: '#1a1a1c', pattern: 'hood', beak: '#1a1a1c', legs: '#2a2a2a', size: .7, build: { beak: 'long', beakL: .22, beakR: .8, neck: .26, crest: 0 } }],
  jay: ['songbird', { colour: '#4a7ac8', belly: '#e8ecf0', accent: '#1a1a2a', pattern: 'tips', beak: '#1a1a1c', size: .3, build: { crest: 1 } }],
  kingfisher: ['songbird', { colour: '#1a8ac8', belly: '#e8803a', accent: '#2aa8d8', pattern: 'plain', beak: '#1a1a1c', legs: '#e0602a', size: .17, build: { beakL: .16, beakR: .9, head: .11, tail: .15, crest: 0 } }],
  magpie: ['crow', { colour: '#141416', belly: '#f4f2ee', accent: '#1a3a6a', wing: '#141416', pattern: 'plain', size: .45, build: { tail: .55, tailW: .06 } }],
  swallow: ['songbird', { colour: '#1a2a5a', belly: '#f0e4d8', accent: '#c83a2a', pattern: 'plain', size: .18, build: { wing: .75, chord: .14, tail: .5, tailW: .05, crest: 0 } }],
  woodpecker: ['songbird', { colour: '#1a1a1c', belly: '#f4f2ee', accent: '#d8281e', pattern: 'hood', beak: '#3a3434', size: .25, build: { beakL: .12, beakR: 1.1, crest: .8, tail: .3 } }],
  canary: ['songbird', { colour: '#f4d81c', belly: '#f8e86a', accent: '#e8c81c', pattern: 'plain', beak: '#e8c8a0', size: .13, build: { crest: 0 } }],
  sparrow: ['songbird', { colour: '#8a6a4a', belly: '#d8ccb8', accent: '#3a2e24', pattern: 'tips', size: .15, build: { crest: 0 } }],
  finch: ['songbird', { colour: '#f0d020', belly: '#f4e070', accent: '#1a1a1a', wing: '#1a1a1c', pattern: 'tips', beak: '#e8c8a0', size: .12, build: { crest: 0 } }],
  cardinal: ['songbird', { colour: '#d8201c', belly: '#d83a2a', accent: '#141414', pattern: 'plain', beak: '#f08a3a', size: .2, build: { crest: 1.2 } }],
  blackbird: ['songbird', { colour: '#141416', belly: '#1c1c1e', accent: '#141416', pattern: 'plain', beak: '#f0a81c', size: .25, build: { crest: 0 } }],
  starling: ['songbird', { colour: '#2a2a34', belly: '#3a3444', accent: '#8a6aa8', pattern: 'tips', beak: '#e8c83a', size: .2, build: { crest: 0 } }],
  robin: ['songbird', { colour: '#7a5a3c', belly: '#e0602c', accent: '#4a3a2c', pattern: 'plain', size: .15, build: { crest: 0 } }],
  // odd mammals
  aardvark: ['dog', { colour: '#a89080', belly: '#b8a090', accent: '#8a7262', pattern: 'plain', size: 1.3, build: { arch: .15, gw: 1.1, gh: 1.05, leg: .75, snout: .28, snoutR: .04, ear: 'long', earS: .8, tail: 'thick', tailL: .6, tailA: -.3, tailCurl: 0, coat: 'skin' } }],
  antelope: ['deer', { colour: '#c8925a', belly: '#f4ece0', accent: '#3a2a1c', pattern: 'plain', size: 1.4, build: { horns: 'long', hornS: 1 } }],
  gazelle: ['deer', { colour: '#c8925a', belly: '#f4ece0', accent: '#3a2a1c', pattern: 'plain', size: 1.1, build: { horns: 'long', hornS: .8, leg: .66 } }],
  impala: ['deer', { colour: '#b8743a', belly: '#f4ece0', accent: '#2a1c14', pattern: 'plain', size: 1.3, build: { horns: 'curved', hornS: 1.2 } }],
  gnu: ['cow', { colour: '#5a5654', belly: '#6a6662', accent: '#2a2624', mane: '#1c1a1a', horn: '#a8a090', pattern: 'back', size: 2.2, build: { H: .9, gw: 1.05, horns: 'curved', hornS: .9, mane: .6, tuft: .6, coat: 'fur' } }],
  chipmunk: ['mouse', { colour: '#a8703a', belly: '#f0e4d0', accent: '#2a1c14', pattern: 'back', size: .2, build: { tail: 'bushy', tailL: .6, tailA: 1, tailCurl: .3, ear: 'round', earS: 1, crouch: 1 } }],
  marmot: ['mouse', { colour: '#8a6a48', belly: '#b89a78', accent: '#5a4430', pattern: 'plain', size: .55, build: { gw: 1.4, gh: 1.2, leg: .7, ear: 'round', earS: .6, tail: 'bushy', tailL: .4 } }],
  ferret: ['dog', { colour: '#e8dcc4', belly: '#f4ece0', accent: '#4a3a2c', pattern: 'mask', size: .5, build: { H: .28, long: 1.4, gw: .75, gh: .7, leg: .55, snout: .07, ear: 'round', earS: .5, head: .1, tail: 'thick', tailL: .55, tailA: -.1, tailCurl: 0 } }],
  weasel: ['dog', { colour: '#8a5a34', belly: '#f4ece0', accent: '#6a4428', pattern: 'plain', size: .3, build: { H: .26, long: 1.45, gw: .7, gh: .66, leg: .5, snout: .07, ear: 'round', earS: .45, head: .1, tail: 'thin', tailL: .5, tailA: -.1, tailCurl: 0 } }],
  stoat: ['dog', { colour: '#9a6a3e', belly: '#f4ece0', accent: '#1a1414', pattern: 'socks', size: .32, build: { H: .26, long: 1.45, gw: .7, gh: .66, leg: .5, snout: .07, ear: 'round', earS: .45, head: .1, tail: 'thin', tailL: .5, tailA: -.1, tailCurl: 0 } }],
  wolverine: ['bear', { colour: '#3a2a20', belly: '#3a2a20', accent: '#a8784a', pattern: 'back', size: 1, build: { H: .45, tail: 'bushy', tailL: .4 } }],
  mongoose: ['dog', { colour: '#8a7a60', belly: '#a8987c', accent: '#5a4a38', pattern: 'plain', size: .55, build: { H: .3, long: 1.3, gw: .8, leg: .6, snout: .1, ear: 'round', earS: .45, tail: 'thick', tailL: .8, tailA: -.2, tailCurl: 0 } }],
  opossum: ['mouse', { colour: '#a8a4a0', belly: '#f0ece6', accent: '#3a3634', pattern: 'face', size: .7, build: { tail: 'thin', tailL: .8, ear: 'round', earS: 1.1, snout: .14 } }],
  possum: ['mouse', { colour: '#a8a4a0', belly: '#f0ece6', accent: '#3a3634', pattern: 'face', size: .7, build: { tail: 'thin', tailL: .8, ear: 'round', earS: 1.1, snout: .14 } }],
  wombat: ['bear', { colour: '#8a7258', belly: '#9a8268', accent: '#6a5440', pattern: 'plain', size: 1, build: { H: .4, leg: .9, ear: 'point', earS: .7, snout: .05, snoutR: .06, tail: 'stub' } }],
  shrew: ['mouse', { colour: '#5a4a40', belly: '#8a7a6a', accent: '#3a2e24', pattern: 'plain', size: .08, build: { snout: .16, snoutR: .02, ear: 'round', earS: .6 } }],
  tapir: ['pig', { colour: '#3a3438', belly: '#4a4448', accent: '#2a2428', nose: '#2a2626', pattern: 'plain', size: 2.2, build: { H: .7, leg: 1.1, snout: .2, snoutR: .05, nose: 'ball', ear: 'round', tail: 'stub' } }],
  capybara: ['mouse', { colour: '#8a6a48', belly: '#9a7a58', accent: '#6a5034', pattern: 'plain', size: 1.1, build: { long: .9, gw: 1.3, gh: 1.25, arch: .1, leg: .8, head: .12, snout: .1, snoutR: .06, ear: 'round', earS: .5, tail: 'stub' } }],
  // (unknown to it before: 'a chinchilla' made a broom, 'a dormouse' a doghouse, 'a centipede' a lobster)
  chinchilla: ['mouse', { colour: '#9a9a98', belly: '#e0ded8', accent: '#6a6a68', pattern: 'plain', size: .3, build: { ear: 'round', earS: 1.35, tail: 'bushy', gw: 1.2, gh: 1.1, snout: .05 } }],
  dormouse: ['mouse', { colour: '#c88a48', belly: '#f0e0c8', accent: '#8a5a2c', pattern: 'plain', size: .1, build: { ear: 'round', earS: 1.1, tail: 'bushy', gw: 1.2, eyeS: 1.3 } }],
  gopher: ['mouse', { colour: '#8a6440', belly: '#b8946a', accent: '#5a4028', pattern: 'plain', size: .25, build: { ear: 'round', earS: .5, tail: 'thin', tailL: .4, gw: 1.25, leg: .7, snout: .06 } }],
  mink: ['dog', { colour: '#3a2418', belly: '#4a3022', accent: '#2a1810', pattern: 'plain', size: .4, build: { H: .26, long: 1.45, gw: .72, gh: .68, leg: .5, snout: .07, ear: 'round', earS: .45, head: .1, tail: 'bushy', tailL: .55, tailA: -.1, tailCurl: 0 } }],
  wildcat: ['cat', { colour: '#8a7a62', belly: '#c8b898', accent: '#2e2620', pattern: 'stripes', size: .7, build: { earS: 1.05 } }],
  condor: ['hawk', { colour: '#1c1a1a', belly: '#2a2626', accent: '#c87a6a', wing: '#1c1a1a', pattern: 'hood', beak: '#d8c8a8', legs: '#8a8078', size: 1.1 }],
  vulture: ['hawk', { colour: '#4a3a2e', belly: '#6a5a4a', accent: '#d8a8a0', pattern: 'hood', beak: '#d8c8a8', legs: '#8a8078', size: .95 }],
  centipede: ['serpent', { colour: '#a8401c', belly: '#e8a04a', accent: '#3a1c10', pattern: 'bands', size: .3, build: { r: .05, head: .06, snout: .02, fangs: 0, eyeS: .8, pupil: 'round', spikes: .6, hood: 0, horns: 'none', crest: 0, rattle: 0, coat: 'skin' } }],
  'piggy bank': ['pig', { colour: '#f4a0b4', belly: '#f8b8c8', accent: '#e888a0', pattern: 'plain', size: .22 }],
  millipede: ['serpent', { colour: '#3a2a22', belly: '#6a4a3a', accent: '#c86a2a', pattern: 'bands', size: .3, build: { r: .06, head: .06, snout: .02, fangs: 0, eyeS: .8, pupil: 'round', spikes: .4, hood: 0, horns: 'none', crest: 0, rattle: 0, coat: 'skin' } }],
};
// (and two of each: 'two beagles', 'a school of sardines', 'fireflies')
for (const [k, v] of Object.entries(KINDS_TOO)) {
  LIKE_WORDS[k] ??= v;
  const many = /fish$/.test(k) ? k : /(s|sh|ch|x)$/.test(k) ? k + 'es' : /[^aeiou]y$/.test(k) ? k.slice(0, -1) + 'ies' : k + 's';
  LIKE_WORDS[many] ??= v;
}
LIKE_WORDS['saint bernard'] ??= KINDS_TOO['st bernard']; LIKE_WORDS.wildebeest ??= KINDS_TOO.gnu; LIKE_WORDS.seagulls ??= LIKE_WORDS.seagull;
// the animal words, as their words with single spaces ('polar bear')
const LIKE_NAMES = Object.keys(LIKE_WORDS);
// each look's own word, for what a game calls it ('a goat' is built as a deer and is a goat; 'goats' a goat)
const LOOK_NAME = new Map();
for (const [k, v] of Object.entries(LIKE_WORDS)) if (Array.isArray(v) && !LOOK_NAME.has(v)) LOOK_NAME.set(v, k);
const NOT_ALIVE = /\b(toy|toys|plush|plushie|stuffed|teddy|cuddly|soft|figure|figurine|statue|sculpture|ornament|model|made|carved|wooden|stone|golden|gold|silver|metal|ice|glass|crystal|robot|robotic|mechanical|balloon|cartoon)\b/;
// the sculpt that is a toy, a statue or a carving of each ('a toy lion', 'a golden elephant')
const FIGURE = { lion: 'lion', tiger: 'tiger', leopard: 'tiger', hippo: 'hippo', rhino: 'rhino', elephant: 'elephant', monkey: 'monkey', sheep: 'sheep', zebra: 'horse figure', giraffe: 'horse figure', camel: 'horse figure', horse: 'horse figure', bear: 'teddy bear' };
// the animal a prompt's last word names ({ like, ...its options, alive }), or null
function animalOf(text, o = {}) {
  const words = String(text || '').toLowerCase().replace(/[^a-z]+/g, ' ').trim().split(' '), v = LIKE_WORDS[words.slice(-2).join(' ')] ?? LIKE_WORDS[words[words.length - 1]];
  if (!v) return null;
  const nm = namedIn(text); if (nm && nm.words > 1 && nm.item.thing) return null;   // (the last word of a longer thing's name: 'a rocking horse', 'a horse figure')
  return { ...(Array.isArray(v) ? { like: v[0], ...v[1], animal: LOOK_NAME.get(v) } : { like: v }), alive: !o.stuff && !NOT_ALIVE.test(' ' + words.join(' ') + ' ') };
}
// what make() builds, by the network and the words: { spec, tensor }
function wordsSpec(input, o) {
  const what = whatIs(promptOf(input), o.said ?? promptOf(input));
  const built = buildFinalSpec(input, what.named ? { ...o, named: { item: what.named.item, sure: what.sure, bare: what.bare } } : o), tensor = built.tensor, animal = animalOf(o.said ?? promptOf(input), o);
  if (animal && !animal.alive && FIGURE[animal.like] && built.spec.thing !== FIGURE[animal.like]) built.spec = thingSpec(FIGURE[animal.like], { seed: o.seed });   // (a toy lion is the lion sculpt, whatever else 'toy' brought to mind)
  const it = what.named?.item, said0 = o.said ?? promptOf(input), archetype = it && !it.thing && it.domain === 'sculpt' && SCULPT_LOOK[it.kind] && plainOf(said0, what.named) ? it.kind : null;
  let spec = builderSpec(built.spec, input, archetype ? { ...o, archetype, glowing: !!changesOf(said0).glow } : o);
  if (it && !it.thing && it.domain === 'sculpt' && SCULPT_SIZE[it.kind] && spec.domain === 'sculpt' && !spec.freeform && o.targetSize === undefined) spec = { ...spec, targetSize: SCULPT_SIZE[it.kind] };   // (its own size, not the network's guess)
  if (it && !it.thing && it.domain === 'sculpt' && spec.domain === 'sculpt' && !spec.freeform) spec = { ...spec, as: it.kind };   // (what it is, for gs.models.fits: 'a flaming sword' is held as a sword)
  if (animal?.alive) {   // (the creature builder's own: its colour from the words, or its coat)
    delete animal.alive;
    const { like, size, animal: word, ...look } = animal, named = (o.said ?? promptOf(input)).toLowerCase().split(/[^a-z]+/).map(w => NAMED_COLOUR[w]).find(Boolean);
    spec = { domain: 'creature', kind: like, ...(word && word !== like ? { animal: word } : {}), seed: spec.seed, anchor: 'bottom', ...(named ? { colour: named } : {}), options: { ...look, ...(size ? { size } : {}) }, confidence: spec.confidence };
  }
  // an insect at a game size: a hand or two long, not its own (a ladybird was a few pixels tall); a size asked for stays
  if (spec.domain === 'creature' && CREATURE_LIKES[spec.kind] === 'insect' && !(spec.options?.size > 0)) { const real = CREATURE_SIZES[spec.kind] || .03; spec = { ...spec, options: { ...(spec.options || {}), size: Math.round(Math.max(real, Math.min(.35, .18 + real * 3)) * 1000) / 1000 } }; }
  const stood = what.swaps.filter(s => s.standIn).map(s => s.word);
  if (promptOf(input)) spec = { ...spec, sure: what.sure, ...(what.unknown.length ? { unknown: what.unknown } : {}), ...(stood.length ? { standIn: stood } : {}) };   // (what a game needs to say "did you mean" or "I don't know 'zorbleflux'")
  const said = String(o.said ?? promptOf(input) ?? '').toLowerCase();
  spec = wordsShow(spec, said);
  spec = patterned(spec, said, coloursIn(said));   // ('a polka dot mug': its main material the pattern recipe, gen-patterns.js)
  if (o.wear === false || (o.wear === undefined && (NEWLY.test(said) || !AGED.test(said)))) spec = fresh(spec, said);
  return { spec, tensor };
}
// the colours a prompt names, in order ('a blue and white polka dot mug': blue, white)
const coloursIn = said => tokens(said).map(w => !METAL_WORD[w] && NAMED_COLOUR[w]).filter(Boolean);
// a glow's colour: the colour named, or its main material's, or a warm white
function glowOf(spec, said) {
  const named = String(said || '').toLowerCase().split(/[^a-z]+/).map(w => NAMED_COLOUR[w]).find(Boolean);
  const m = Array.isArray(spec?.materials) ? spec.materials[0] : spec?.materials?.main ?? spec?.suggested?.[0];
  return named || spec?.colour || (Array.isArray(m) ? m[1]?.colour : undefined) || '#ffe2a0';
}
// Words that show: moss and snow lie on what faces up (wear), never a stuff in its place ('a snowy saucepan' is a
// saucepan with snow on it); a snowy tree is frosted and a haunted one brown; an old or battered car is worn through its
// paint; a haunted thing is grimy, mossy and drained of colour (change() puts on its pall), a haunted house grey; an
// exploding barrel is a red oil drum (its flame crest and the fire of a flaming thing go on after: generate(), change())
const FROST = '#d6e2e2', DEAD_LEAVES = '#9a8a62', HAUNTED_WALL = '#6a6468', DANGER_RED = '#b8241c';
function wordsShow(spec, said) {
  const c = changesOf(said);
  if (!(c.moss || c.snow || c.haunted || c.boom || c.wear === true)) return spec;
  const out = { ...spec }, w = out.wear && typeof out.wear === 'object' ? { ...out.wear } : {};
  if (out.domain === 'tree') {   // (a tree's leaves are its own: no wear on them)
    if (c.snow || c.haunted) out.options = { ...(out.options || {}), leaves: c.haunted ? DEAD_LEAVES : FROST };
    return out;
  }
  if (out.domain === 'vehicle') {   // (a vehicle's wear is one number: how far gone its paint is)
    if (c.wear === true || c.haunted) { out.options = { ...(out.options || {}), finish: /\brust/.test(said) ? 'rusty' : 'worn' }; out.wear = { edges: .9, dirt: .9 }; }
    return out;
  }
  if (c.moss) { w.moss = Math.max(w.moss ?? 0, .85); w.creep = Math.max(w.creep ?? 0, .8); }   // (moss on its sides too, in patches)
  if (c.snow) { w.snow = Math.max(w.snow ?? 0, .9); w.creep = Math.max(w.creep ?? 0, .6); }   // (and snow over its rims and shoulders)
  if (c.haunted) Object.assign(w, { edges: Math.max(w.edges ?? 0, .7), dirt: Math.max(w.dirt ?? 0, .9), moss: Math.max(w.moss ?? 0, .35) });
  if (c.wear === true) { w.edges = Math.max(w.edges ?? 0, .65); w.dirt = Math.max(w.dirt ?? 0, .6); }   // (an old thing: its edges worn through, dirt in its hollows)
  if (c.ancient) { w.moss = Math.max(w.moss ?? 0, .5); w.creep = Math.max(w.creep ?? 0, .5); w.edges = Math.max(w.edges ?? 0, .6); w.dirt = Math.max(w.dirt ?? 0, .6); }   // (an ancient thing: worn, and moss in its hollows)
  if (c.moss || c.snow || c.haunted || c.ancient || c.wear === true) out.wear = { ...(out.domain === 'sculpt' ? { split: true } : {}), ...(c.moss && !c.haunted ? { edges: .3 } : {}), ...w };   // (a plain sculpt's few corners split up first, so the patches have points to sit on; a builder's walls have their own)
  if (c.haunted && out.domain === 'building' && !COLOUR_WORD.test(said)) out.colour = HAUNTED_WALL;
  if (c.boom && out.domain === 'prop' && /^(barrel|drum|oildrum)$/.test(out.kind)) {
    out.kind = 'drum'; delete out.materials;
    if (!COLOUR_WORD.test(said)) out.colour = DANGER_RED;
  }
  return out;
}
// New by default: no worn edges, dirt, moss or chipped paint unless the words say it is old (AGED: 'a rusty barrel', 'a
// mossy tower'); snow asked for stays on a new thing ('a snowy pine'). A builder's own ageing is off too (wear: false).
const WORN = new Set(['paint', 'hull', 'corrugated', 'stripes']);   // (the recipes that chip their paint by a look's wear)
function fresh(spec, said) {
  const out = { ...spec }, w = spec.wear, snow = w && typeof w === 'object' && w.snow > .05 && SNOWY.test(said) ? w.snow : 0;
  out.wear = snow ? { edges: 0, dirt: 0, ground: 0, moss: 0, snow, ...(w.creep ? { creep: w.creep } : {}), ...(w.split ? { split: true } : {}) } : false;
  // (new plastic has no scuffs)
  const look = m => { if (!Array.isArray(m)) return m; const [r, { wear, ...rest } = {}] = m; return [r, WORN.has(r) ? { ...rest, wear: 0 } : r === 'plastic' ? { scuffs: 0, ...rest } : rest]; };
  if (Array.isArray(out.materials)) out.materials = out.materials.map(look);
  else if (out.materials && typeof out.materials === 'object') out.materials = Object.fromEntries(Object.entries(out.materials).map(([k, m]) => [k, look(m)]));
  return out;
}
function make(input, o) {
  const { spec, tensor } = wordsSpec(input, o);
  const overrides = {};
  for (const k of ['targetSize', 'anchor', 'wear', 'colour', 'color', 'res', 'blend', 'seed', 'vary', 'name', 'options', 'uvTile', 'simplify']) {
    if (o[k] !== undefined) overrides[k] = o[k];
  }
  if (o.wear === true && spec.wear && typeof spec.wear === 'object') delete overrides.wear;   // ('an old mossy bowl': aged, and its moss kept)
  const finalSpec = Object.keys(overrides).length ? { ...spec, ...overrides } : spec;
  const obj = assemble(finalSpec);
  if (finalSpec.thing) coat(obj, finalSpec);   // (a lion's fur, a mane: gen-detail.js)
  obj.userData.generatedSpec = finalSpec;
  obj.userData.generatedTensor = tensor;
  obj.userData.generatedInput = input;
  return obj;
}

/**
 * The same thing changed by more words ('bigger', 'make it red', 'with spikes', 'no spikes', 'made of gold', 'glowing',
 * 'old'): made again from what it was asked as and the new words, the newer words winning (a red car made blue is blue).
 * Returns a new thing (the old one is left as it was).
 */
generate.edit = function edit(thing, words, o = {}) {
  const was = thing?.userData?.generatedInput, before = promptOf(was ?? '');
  const more = String(words || ''), t = more.toLowerCase(), extra = {};
  const col = t.split(/[^a-z]+/).map(w => NAMED_COLOUR[w]).filter(Boolean).pop(); if (col) extra.colour = col;
  const made = t.match(/\b(?:made|built|carved)\s+(?:out\s+)?(?:of|from)\s+(.+)$/) || t.match(/\b(?:into|turn it into)\s+(.+)$/);
  if (made) { const st = stuffOf(made[1]); if (st) Object.assign(extra, st); }
  else { const ws = t.split(/[^a-z]+/).filter(Boolean); if (ws.some(w => THING_STUFF[w] || METAL_WORD[w])) Object.assign(extra, stuffOf(t)); }
  const seed = thing?.userData?.generatedSpec?.seed;
  const rest = more.replace(/\b(?:made|built|carved)\s+(?:out\s+)?(?:of|from)\s+.+$/i, '').replace(/\b(?:make it|turn it|into)\b/gi, ' ');
  // (the new words go in front: what it is stays the prompt's last word, 'blue' after 'a red apple' made a sword)
  const next = `${rest.replace(/\s+/g, ' ').trim()} ${before}`.trim();
  return generate(was && typeof was !== 'string' ? withPrompt(was, next) : next, { ...(seed !== undefined ? { seed } : {}), ...extra, ...o });
};

/**
 * generate() without stopping the game: the mesh and the textures are made in background workers and the rest a few
 * milliseconds a frame, as a loading card makes its things, so a thing asked for during play (a player typed 'golden
 * pistol') comes in without a hitch. Resolves with the same Group generate() gives. A thing asked for before (the same
 * input and options) is already in the builders' memories and comes back at once.
 */
generate.make = async function make(input, o = {}) {
  holdWorkers(30000);   // (more may follow: the next one finds a worker started and warm)
  await model.load();
  if (o.doodle !== false && o.mode !== 'freeform' && !hasPromptText(input) && extractStrokes(input)) await loadDoodle().catch(() => {});   // (a drawing: named by gs.doodle when it is sure)
  while (loading()) await new Promise(r => setTimeout(r, 16));   // (a card being made: after its pass)
  const card = {};
  for (let pass = 0; ; pass++) {
    begin(card, o.share ?? 4, pass > 400, 100);   // (its own code is the kit's: waiting for a worker beats making it in one go)
    let obj;
    try { obj = generate(input, o); } catch (e) {
      end(card, false);
      if (!e || !e.kitLoading) { forget(card); throw e; }
      await e.kitLoading; continue;
    }
    const wait = end(card, true);
    if (wait) await wait;
    return obj;
  }
};

/**
 * The things a game will ask for, made while its card loads (call it in make() or reset()): each prompt or drawing in the
 * list is generated once, so asking for it in play comes back at once, and what took long to make (meshes, textures) is
 * kept on the phone for the next launch too. Returns the things, in the list's order (add them, clone them or let them go).
 */
generate.prepare = function prepare(list, o = {}) {
  return (Array.isArray(list) ? list : [list]).map(input => generate(input, o));
};

/** Runs inference and returns the predicted normalized `Float32Array(320)` tensor matching `ASSEMBLE_SCHEMA`. */
generate.tensor = function tensor(input, o = {}) {
  input = read(input);
  return inferWithConfidence(input, o).tensor;
};

/** Runs inference and decodes to an Option A+B+C `AssetSpec` without meshing. */
generate.spec = function spec(input, o = {}) {
  if (o.same) { const { seed, ...rest } = o; o = { ...rest, same: true, vary: false }; }
  const drawn = drawnAs(input, o);
  if (drawn) return { ...spec(drawn.name, { ...o, doodle: false }), drawn };
  const said = taughtIn(o.said ?? promptOf(input));
  const place = o.place !== false && placeOf(said);
  if (place) { const words = placeParts(place, o); return { ...spec(words[0], { ...o, place: false, said: undefined }), place: { key: place.key, name: place.name, parts: words.filter(Boolean) } }; }
  input = read(input);
  const many = manyOf(promptOf(input), said);   // (what generate() would make: each of a list, or one of a count and how many)
  if (many?.one) return spec(withPrompt(input, many.one), o);
  if (many?.list) { const specs = many.list.map((t, i) => spec(t, { ...o, said: many.said ? many.said[i] : undefined })); return { ...specs[0], list: specs }; }
  if (many?.count) { const { n, asked, how, rest } = many.count; return { ...spec(rest, { ...o, said: many.said || undefined }), count: { n, asked, how } }; }
  const text = promptOf(input), plan = text ? planOf(text, keep()) : null, asked = said && plan ? planOf(said, keep()) : plan, same = !!asked?.other === !!plan?.other;
  if (plan?.other && isThing(plan.prompt)) {   // (what generate() would make: the first thing, made of a stuff, or with the second's spec beside it)
    const first = withPrompt(input, plan.prompt);
    if (plan.how === 'full') { const boom = EXPLOSIVE.test(same ? asked.other : plan.other) ? 'explosive ' : ''; return spec(withPrompt(input, boom + plan.prompt), { ...o, said: same ? boom + asked.prompt : undefined }); }
    if (plan.how === 'made') { const st = stuffOf(plan.other); if (st) return spec(first, { ...st, ...o, said: same ? asked.prompt : undefined }); }
    else if (isThing(plan.other) || (plan.how === 'with' && crestFor(same ? asked.other : plan.other))) {
      const crest = plan.how === 'with' ? crestFor(same ? asked.other : plan.other) : null;
      return { ...spec(first, { ...o, said: same ? asked.prompt : undefined }), with: { how: plan.how, ...(crest && isSymbol(crest) ? {} : { spec: spec(plan.other, { ...o, colour: undefined, color: undefined, stuff: undefined, said: same ? asked.other : undefined }) }), ...(crest ? { crest } : {}) } };
    }
  }
  return wordsSpec(input, { ...o, said }).spec;
};

// What to call a guess: a kind's own name, or with a word that says what it is ('oak' is an oak tree)
const LABEL = {
  // (the sculpts are the fantasy ones: a weapon kit's sword is 'sword', a sculpt's 'rune sword')
  sculpt: { sword: 'rune sword', dagger: 'ritual dagger', axe: 'battle axe', shield: 'magic shield', hammer: 'war hammer', staff: 'wizard staff', key: 'magic key',
    wingtotem: 'winged totem', crystal: 'crystal cluster', monolith: 'standing stone', gemstone: 'gem', helm: 'knight helm', golem: 'golem', anchor: 'anchor' },
  building: { brick: 'brick house', plaster: 'plaster house', concrete: 'concrete block', stone: 'stone house', timber: 'wooden house', timberframe: 'timber-framed house', keep: 'castle keep' },
  fort: { wall: 'fort wall', tower: 'fort tower', gate: 'fort gate' },
  tree: { oak: 'oak tree', ash: 'ash tree', aspen: 'aspen tree', pine: 'pine tree', fan: 'fan palm', palm: 'palm tree', banana: 'banana plant', taro: 'taro plant', cypress: 'cypress tree', lily: 'water lily' },
  prop: { oildrum: 'oil drum', waterbarrier: 'water barrier', mesh: 'mesh fence', reel: 'cable reel', skip: 'skip', hay: 'hay bale', pallets: 'stack of pallets' },
  creature: { songbird: 'songbird', beast: 'beast', blob: 'blob' },
};
const STYLE_LABEL = {
  'car:taxi': 'taxi', 'car:jeep': 'jeep', 'car:van': 'van', 'car:pickup': 'pickup truck', 'car:ambulance': 'ambulance', 'car:sports': 'sports car',
  'car:hatch': 'hatchback', 'car:estate': 'estate car', 'car:saloon': 'saloon car', 'truck:fire': 'fire engine', 'truck:flat': 'flatbed truck',
  'truck:tanker': 'tanker truck', 'bus:double': 'double-decker bus', 'bike:scooter': 'scooter', 'bike:dirt': 'dirt bike', 'bike:road': 'motorbike',
  'bike:sport': 'sports bike', 'boat:rowboat': 'rowing boat', 'boat:motor': 'motorboat', 'plane:biplane': 'biplane', 'plane:jet': 'jet',
  'plane:prop': 'propeller plane', 'helicopter:medic': 'air ambulance',
};
function labelOf(spec, kind = spec.kind) {
  const style = spec.options?.style;
  if (spec.domain === 'vehicle' && style) return STYLE_LABEL[`${kind}:${style}`] || `${style} ${kind}`;
  return LABEL[spec.domain]?.[kind] || kind;
}

/**
 * The network's best guesses for an input, best first ("did you mean..."): up to `n` (3) things it can make, each
 * { label, domain, kind, confidence (0..1, of all it knows), spec }. Build one with `gs.models.assemble(choice.spec)`.
 * A drawing also gets { label: 'your drawing', freeform: true, spec } at the end: the strokes themselves made solid.
 */
generate.choices = function choices(input, o = {}) {
  if (o.same) { const { seed, ...rest } = o; o = { ...rest, same: true, vary: false }; }
  const asked = promptOf(input), later = asked && readPrompt(asked).swaps.find(s => s.later);
  if (later) return LATER[later.word in LATER ? later.word : formsOf(later.word).find(f => LATER[f])].slice(0, Math.max(1, o.n ?? 3)).map(p => ({ ...choices(withPrompt(input, 'a ' + p), { ...o, n: 1 })[0], label: p, standIn: later.word }));   // ('a witch': a witch hat, a broom, a cauldron)
  const drawnFirst = drawnGuesses(input, o, Math.max(1, o.n ?? 3));
  if (drawnFirst.length) {   // (a drawing gs.doodle knows: its guesses first, each the thing by its name, then the network's own and the drawing made solid)
    const rest = choices(input, { ...o, doodle: false }), out = drawnFirst.map(g => ({ ...choices(g.name, { ...o, n: 1, doodle: false })[0], label: g.name, confidence: Number(g.sure.toFixed(3)), drawn: true }));
    const free = rest.find(c => c.freeform);
    return [...out, ...rest.filter(c => !c.freeform && !out.some(d => d.kind === c.kind && d.domain === c.domain))].slice(0, Math.max(1, o.n ?? 3)).concat(free ? [free] : []);
  }
  input = read(input);
  const said = promptOf(input), plan = said ? planOf(said, keep()) : null, first = asked ? planOf(asked, keep()) : null;
  if (plan?.other && isThing(plan.prompt)) input = withPrompt(input, plan.prompt);   // (two things: guesses for the first, 'a sword' of 'a sword with a dragon on it')
  const net = model.get(), x = encodeInput(input, o), fwd = runForward(net, x), n = Math.max(1, o.n ?? 3);
  const what = whatIs(promptOf(input), first && !!first.other === !!plan?.other ? first.prompt : asked);
  let list = ranked(fwd.zk, fwd.zj);
  if (what.named) { const it = list.find(r => r.item === what.named.item) || (what.named.item.untaught ? { item: what.named.item, p: 0 } : null); if (it) list = [{ ...it, p: what.sure ? 1 : Math.min(it.p, GUESSED) }, ...list.filter(r => r !== it)]; }   // (the thing it names first)
  const out = [], top = ranked(fwd.zk, fwd.zj)[0];
  const bare = what.named && top.item !== what.named.item && what.bare && what.bare !== tokens(promptOf(input)).join(' ') ? encodeInput(withPrompt(input, what.bare), o) : null, bareFwd = bare && runForward(net, bare);   // (as generate(): read without the other thing it had in mind)
  for (const { item, p } of list) {
    if (out.length >= n) break;
    const [ix, f] = bare && item === what.named.item ? [bare, bareFwd] : [x, fwd];
    const made = item.thing ? thingSpec(item.kind, { seed: o.seed }) : decodeSpec(tensorFor(net, ix, f, item, o), o);
    const spec = builderSpec({ ...made, confidence: Number(p.toFixed(3)) }, input, o);
    out.push({ label: !out.length && what.named?.item === item ? what.named.name : item.thing ? thingOf(item.kind).names[0] : labelOf(spec, item.kind), domain: item.domain, kind: item.kind, ...(item.thing ? { thing: true } : {}), confidence: Number(p.toFixed(3)), spec });
  }
  const strokes = extractStrokes(input);
  if (strokes) {
    const free = buildFinalSpec(input, { ...o, mode: 'freeform' }).spec;
    if (free.freeform) out.push({ label: 'your drawing', domain: 'sculpt', kind: null, freeform: true, confidence: null, spec: free });
  }
  return out;
};

/**
 * How generate() reads a prompt: { prompt, swaps, thing, sure, unknown }. Each swap is a word it never saw and what it
 * read it as: { word: 'flamingo', as: 'bird', colour: 'pink', guess: true } (the word map: another thing near it), or
 * { word: 'bananna', as: 'banana' } (spelt wrong). thing: what the prompt names, by its last words ('a knight shield': a
 * shield), or null; sure: it is that thing by name, not a guess; unknown: words it could not read at all ('zorbleflux'). A
 * game can say "made a pink bird for flamingo", or ask "did you mean" (generate.choices) when it is not sure.
 */
generate.understood = function understood(input) {
  const said = promptOf(input), r = readPrompt(said), plan = planOf(r.prompt, keep()), asked = planOf(said, keep());
  const one = plan.other && isThing(plan.prompt), what = whatIs(one ? plan.prompt : r.prompt, one && asked.other ? asked.prompt : said);
  const later = r.swaps.filter(s => s.later).map(s => s.word);   // (a person or monster it cannot make yet: 'not known yet', and its stand-in made)
  return { ...r, thing: what.named ? what.named.name : null, sure: what.sure && !later.length, unknown: what.unknown, later };   // (the thing by the name it was asked for: 'unicorn', not its stand-in's)
};

/**
 * Whether to ask the player "did you mean": null when it is sure of what the prompt names and read every word, else
 * { words (the ones it guessed, made as a stand-in or could not read: 'seal', 'zorbleflux'), choices (generate.choices,
 * best first) }. When the player picks one, generate.learn(prompt, choice) and the words are that thing from then on.
 */
generate.didYouMean = function didYouMean(input, o = {}) {
  if (!promptOf(input)) return null;
  const u = generate.understood(input), words = [...new Set([...u.swaps.filter(s => s.guess || s.standIn || s.later).map(s => s.word), ...u.unknown])];
  if (u.sure && !words.length) return null;
  const n = Math.max(1, o.n ?? 3), first = generate.choices(input, { ...o, n });
  // (past the first, the network's other guesses are often far off, a condor's a wrench: its kin come before them, the
  // things of its family or the animals of its kind nearest it in size)
  const out = first.slice(0, 1), seen = new Set(out.map(c => c.domain + '.' + c.kind));
  for (const k of kinOf(out[0])) { if (out.length >= n) break; const c = generate.choices(k, { ...o, n: 1 })[0]; if (c && !seen.has(c.domain + '.' + c.kind)) { seen.add(c.domain + '.' + c.kind); out.push({ ...c, label: k, confidence: 0, kin: true }); } }
  for (const c of first.slice(1)) if (out.length < n && c.confidence >= .01 && !seen.has(c.domain + '.' + c.kind)) out.push(c);
  return { words, choices: out };
};
// the names of a choice's kin, nearest in size first: an everyday thing's family ('pillow': a towel: made of the same, a third to three times its size), an
// animal's kind ('bird': crow, hawk, duck...)
function kinOf(c) {
  if (!c) return [];
  if (c.thing) {
    const t = thingOf(c.kind); if (!t) return [];
    const stuff = k => thingOf(k).materials?.[0]?.[0], far = k => Math.abs(Math.log(thingOf(k).size / t.size)) + (stuff(k) === stuff(c.kind) ? 0 : 1.5);   // (made of the same first, then nearest in size)
    return THING_KINDS.filter(k => k !== c.kind && thingOf(k).family === t.family && KNOWN_THING.has(k) && far(k) < 1.2).sort((a, b) => far(a) - far(b)).map(k => thingOf(k).names[0]);   // (only close kin: a stool's family is the whole home, a picture and a coat hanger)
  }
  if (c.domain === 'creature' && CREATURE_LIKES[c.kind]) {
    const size = CREATURE_SIZES[c.kind] || 1;
    return Object.keys(CREATURE_LIKES).filter(k => k !== c.kind && CREATURE_LIKES[k] === CREATURE_LIKES[c.kind]).sort((a, b) => Math.abs(Math.log((CREATURE_SIZES[a] || 1) / size)) - Math.abs(Math.log((CREATURE_SIZES[b] || 1) / size)));
  }
  return [];
}
// the words of a prompt that say what the thing is: without its count, articles, colours, stuffs, patterns or the words
// that change it ('a big grey seal' is 'seal', 'three wooden zorbleflux swords' 'zorbleflux swords'); the last word when
// that leaves none ('a rock')
function thingWordsOf(text) {
  const rest = countOf(text)?.rest ?? text, t = tokens(changesOf(rest).prompt);
  const keep = t.filter(w => !PLAIN.has(w) && !NAMED_COLOUR[w] && !METAL_WORD[w] && !THING_STUFF[w] && !COLOUR_WORD.test(w) && !changeWord(w));
  return (keep.length ? keep : t.slice(-1)).join(' ');
}
/**
 * The player picked a thing for a prompt (one of generate.choices, or its label): its words ('seal' of 'a big grey
 * seal') are made as that thing from now on, on this device, in every game, and are sure. true when it learnt something;
 * false for a drawing, a list, 'your drawing', a pick it cannot make by name, or the thing the words already make.
 */
generate.learn = function learn(input, choice) {
  const prompt = promptOf(input), label = typeof choice === 'string' ? choice : choice?.label;
  if (!prompt || !label || choice?.freeform || listOf(prompt, keep())) return false;
  const to = namedIn(label), words = thingWordsOf(prompt);
  if (!to || !words) return false;
  const was = learnt().some(([k]) => k === words);
  if (was && tokens(to.name).join(' ') === words) { forgetWords(words); return true; }   // (back to what the words are: taught no more)
  if (!was && namedIn(read(words))?.item === to.item) return false;   // (already that)
  return learnWords(words, to.name);
};
/** Forgets what the player taught for these words ('seal'), or everything taught when none are given. */
generate.forget = words => forgetWords(words === undefined ? undefined : thingWordsOf(words));
/** What the player taught on this device: [words, thing] pairs, oldest first. */
generate.learnt = () => learnt();

/**
 * Which words of a prompt the network learned and which it never saw ('pumpkin'): a game can say it does not know a
 * thing rather than show a guess. Plurals count as their word. { known: string[], unknown: string[] }
 */
generate.known = function known(input) {
  const { words } = model.get(), out = { known: [], unknown: [] };
  for (const w of promptOf(input).toLowerCase().split(/[^a-z]+/)) {
    if (!w) continue;
    const one = [w, w.replace(/ies$/, 'y'), w.replace(/ves$/, 'fe'), w.replace(/ves$/, 'f'), w.replace(/es$/, ''), w.replace(/s$/, '')];
    (one.some(v => words.has(v)) ? out.known : out.unknown).push(w);
  }
  return out;
};

/** Preloads the ~416 KB int8 weights so synchronous `generate()` calls never throw `StillLoading`; `{ drawings: true }` also loads the drawing model (gs.doodle, about 440 KB) that names a drawing as a thing. */
generate.load = (o = {}) => {
  // (a game that loads it will make things in play: a worker for jobs and one for creatures started and warmed now, while
  // the card loads, and kept for a while)
  if (!warmed) { warmed = true; holdWorkers(30000); warmCreatures(); }
  return o.drawings ? Promise.all([model.load(), loadDoodle()]).then(([m]) => m) : model.load();   // (drawings: true also loads gs.doodle's model, which names what is drawn)
};
let warmed = false;
Object.defineProperty(generate, 'ready', { get: () => model.ready });
generate.encodeInput = encodeInput;
generate.runForward = runForward;
generate.strokesToShapes = strokesToFreeformShapes;

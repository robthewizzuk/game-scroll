// On-device Option A+B+C 3D asset generator inference (gs.models.generate).
// Runs a ~416 KB v3 int8/f32-hybrid neural network (gen-model.js, lazy-loaded on first use) in <1 ms on CPU:
// takes a text prompt, 2D sketch strokes / 28x28 bitmap, or both + seed, predicts a normalized 320-float
// ASSEMBLE_SCHEMA tensor, decodes it into an Option A+B+C AssetSpec, and builds the 3D asset via assemble().
// Kit use only: games reach it via gs.models.generate.
import { lazy } from '../lazy.js';
import { begin, end, forget, loading } from '../slices.js';
import { ASSEMBLE_SCHEMA, decodeSpec, assemble } from './assemble.js';
import { IN_DIM, OUT_CONT_DIM, CAT_DEFS, SCULPT_KINDS, itemList, encodeInput } from './gen-features.js';
import { vehicle } from './vehicles.js';
import { simplifierReady } from './sculpt-arrays.js';

// (the simplifier comes in with the weights: a generated sculpt is thinned the same wherever it is made)
const model = lazy('3D generator', () => Promise.all([import('./gen-model.js'), simplifierReady.catch(() => {})]).then(([m]) => unpack(m.GEN_MODEL)));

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
    words: new Set((raw.words || '').split(' ').filter(Boolean)),
    W,
  };
}

function matvecAdd(x, W, b, outDim, inDim) {
  const out = new Float32Array(outDim);
  for (let r = 0; r < outDim; r++) {
    let sum = b[r];
    const row = r * inDim;
    for (let c = 0; c < inDim; c++) sum += W[row + c] * x[c];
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
  const kinds = ASSEMBLE_SCHEMA.domainKinds[domain];
  out[0] = domIdx / (DOMAINS.length - 1);
  if (kinds && kinds.length > 1) {
    const k = Math.min(kinds.length - 1, picks.kind.idx);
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
const items = () => ITEMS || (ITEMS = itemList(ASSEMBLE_SCHEMA.domains, ASSEMBLE_SCHEMA.domainKinds));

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
  return list.map((item, i) => ({ item, p: p[i] })).sort((a, b) => b.p - a.p);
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
    const best = ranked(fwd.zk, fwd.zj)[0];
    return { tensor: tensorFor(net, x, fwd, best.item, o), confidence: best.p };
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

function buildFinalSpec(input, o = {}, inferred = null) {
  const { tensor, confidence } = inferred || inferWithConfidence(input, o);
  const spec = steady(decodeSpec(tensor, o));
  const strokes = extractStrokes(input);
  const mode = o.mode ?? 'auto';
  const thresh = o.freeformThreshold ?? 0.42;
  const useFreeform = !!strokes && (
    mode === 'freeform' ||
    (mode === 'auto' && !hasPromptText(input) && confidence < thresh)
  );
  if (useFreeform) {
    const shapes = strokesToFreeformShapes(strokes, spec.materials?.length || 1, o.depth ?? 0.16, o.bevel ?? 0.026, o.shape ?? 'auto');
    if (shapes) {
      const out = {
        ...spec,
        domain: 'sculpt',
        shapes,
        anchor: o.anchor ?? 'bottom',
        targetSize: o.targetSize ?? 1.15,
        freeform: true,
        confidence: Number(confidence.toFixed(3)),
      };
      delete out.kind;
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
  yellow: '#f0c022', amber: '#e89a1c', golden: '#d4a537', gold: '#d4a537', gilded: '#d4a537', cyan: '#2ccde0', aqua: '#36d0d8', teal: '#1f8a8a',
  turquoise: '#2ab8b0', violet: '#8a4ad8', purple: '#7a3cc0', amethyst: '#9a62d2', pink: '#ec7fae', magenta: '#c83c9a', silver: '#c8ccd2',
  chrome: '#e2e6ea', white: '#ecebe6', cream: '#eee2c4', beige: '#d8c8a4', grey: '#85898e', gray: '#85898e', black: '#1c1d21', obsidian: '#1e1b26',
  ebony: '#2a2220', copper: '#b86b3e', bronze: '#9a7038', orange: '#e8722a', brown: '#6e4a2c', walnut: '#5a3a22', tan: '#c4a57a',
};
const COLOUR_WORD = new RegExp(`\\b(${Object.keys(NAMED_COLOUR).join('|')})\\b`, 'i');
// Words that name what a thing is made of or covered in (the dataset's finishes, without wood: the wooden props are already wood)
const SURFACE_WORD = /\b(rust|rusty|rusted|corroded|runic|runes?|crystal|crystalline|quartz|dragonscale|scaled|scales|reptile|striped|stripes|hazard|emblem|heraldic|crested|metallic|metal|forged|stone|granite|marble|brick|masonry|concrete|cement)\b/i;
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
/**
 * A builder's thing (prop, weapon, vehicle, building, fort, creature, tree) keeps the builder's own materials, made for
 * each of its parts (a car's glass, tyres and lamps, a crate's planks and its ageing). A surface named in the prompt
 * ('rusty barrel', 'stone car') puts the network's first material on its main material only; reskin: true puts all
 * of them on (by slot, the first also on the main material), reskin: false none. A colour named in the prompt is the builder's own colour
 * (a weapon's: its polymer parts), and a vehicle's style named in it (police, taxi, jet, fire...) is its style. What
 * the network picked is kept on the spec as suggested.
 */
function builderSpec(spec, input, o) {
  if (spec.domain === 'sculpt') {   // (thinned by a millimetre a metre: 25,000 triangles of mushroom are 5,000, the same picture)
    const out = { simplify: .001, ...spec }, named = o.colour === undefined && o.color === undefined && promptOf(input).toLowerCase().split(/[^a-z]+/).map(w => NAMED_COLOUR[w]).find(Boolean);
    // a colour named is its main material's, exactly (a 'golden crown' came out green: 'golden crown' is also one of its names)
    if (named && Array.isArray(out.materials) && Array.isArray(out.materials[0]) && out.materials[0][1]) {
      out.materials = [[out.materials[0][0], { ...out.materials[0][1], colour: named }], ...out.materials.slice(1)];
      out.colour = named;
    }
    return out;
  }
  const text = promptOf(input), out = { ...spec };
  delete out.targetSize;   // (a builder makes its thing life size: the network's guess made a 2 m crate and a 1 m pistol)
  // a surface named in the prompt ('rusty barrel', 'stone car') goes on the builder's main material, the rest of it
  // its own (a barrel's hoops stay iron); not when the builder is already made of it (a brick house)
  const said = text.match(SURFACE_WORD), asked = o.reskin ?? (!!said && !String(out.kind || '').includes(said[1].toLowerCase().replace(/(ic|ed|y|s)$/, '')));
  if (out.materials) out.suggested = out.materials;
  if (asked && out.materials?.length) out.materials = o.reskin ? out.materials : { main: out.materials[0] };
  else delete out.materials;
  const words = text.toLowerCase().split(/[^a-z]+/).filter(Boolean);
  const metal = words.map(w => METAL_WORD[w]).find(Boolean), other = words.some(w => COLOUR_WORD.test(w) && !METAL_WORD[w]);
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
  if (out.domain === 'vehicle' && out.kind) {
    const styles = vehicle.kinds?.[out.kind] || [], more = STYLE_WORD[out.kind] || {};
    const st = styles.find(s => words.includes(s) || words.includes(s + 's')) ?? words.map(w => more[w]).find(Boolean)
      ?? (out.kind === 'car' && words.includes('ambulance') ? 'ambulance' : undefined);
    if (st) out.options = { ...(out.options || {}), style: st };
  }
  return out;
}

export function generate(input, o = {}) {
  const built = buildFinalSpec(input, o), tensor = built.tensor, spec = builderSpec(built.spec, input, o);
  const overrides = {};
  for (const k of ['targetSize', 'anchor', 'wear', 'colour', 'color', 'res', 'blend', 'seed', 'vary', 'name', 'options', 'uvTile', 'simplify']) {
    if (o[k] !== undefined) overrides[k] = o[k];
  }
  const finalSpec = Object.keys(overrides).length ? { ...spec, ...overrides } : spec;
  const obj = assemble(finalSpec);
  obj.userData.generatedSpec = finalSpec;
  obj.userData.generatedTensor = tensor;
  return obj;
}

/**
 * generate() without stopping the game: the mesh and the textures are made in background workers and the rest a few
 * milliseconds a frame, as a loading card makes its things, so a thing asked for during play (a player typed 'golden
 * pistol') comes in without a hitch. Resolves with the same Group generate() gives. A thing asked for before (the same
 * input and options) is already in the builders' memories and comes back at once.
 */
generate.make = async function make(input, o = {}) {
  await model.load();
  while (loading()) await new Promise(r => setTimeout(r, 16));   // (a card being made: after its pass)
  const card = {};
  for (let pass = 0; ; pass++) {
    begin(card, o.share ?? 4, pass > 400);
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
  return inferWithConfidence(input, o).tensor;
};

/** Runs inference and decodes to an Option A+B+C `AssetSpec` without meshing. */
generate.spec = function spec(input, o = {}) {
  return builderSpec(buildFinalSpec(input, o).spec, input, o);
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
  const net = model.get(), x = encodeInput(input, o), fwd = runForward(net, x), n = Math.max(1, o.n ?? 3);
  const out = [];
  for (const { item, p } of ranked(fwd.zk, fwd.zj)) {
    if (out.length >= n) break;
    const spec = builderSpec({ ...decodeSpec(tensorFor(net, x, fwd, item, o), o), confidence: Number(p.toFixed(3)) }, input, o);
    out.push({ label: labelOf(spec, item.kind), domain: item.domain, kind: item.kind, confidence: Number(p.toFixed(3)), spec });
  }
  const strokes = extractStrokes(input);
  if (strokes) {
    const free = buildFinalSpec(input, { ...o, mode: 'freeform' }).spec;
    if (free.freeform) out.push({ label: 'your drawing', domain: 'sculpt', kind: null, freeform: true, confidence: null, spec: free });
  }
  return out;
};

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

/** Preloads the ~416 KB int8 weights so synchronous `generate()` calls never throw `StillLoading`. */
generate.load = () => model.load();
Object.defineProperty(generate, 'ready', { get: () => model.ready });
generate.encodeInput = encodeInput;
generate.runForward = runForward;
generate.strokesToShapes = strokesToFreeformShapes;

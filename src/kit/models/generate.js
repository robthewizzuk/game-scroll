// On-device Option A+B+C 3D asset generator inference (gs.models.generate).
// Runs a ~416 KB v3 int8/f32-hybrid neural network (gen-model.js, lazy-loaded on first use) in <1 ms on CPU:
// takes a text prompt, 2D sketch strokes / 28x28 bitmap, or both + seed, predicts a normalized 320-float
// ASSEMBLE_SCHEMA tensor, decodes it into an Option A+B+C AssetSpec, and builds the 3D asset via assemble().
// Kit use only: games reach it via gs.models.generate.
import { lazy } from '../lazy.js';
import { ASSEMBLE_SCHEMA, decodeSpec, assemble } from './assemble.js';
import { IN_DIM, OUT_CONT_DIM, CAT_DEFS, encodeInput } from './gen-features.js';
import { vehicle } from './vehicles.js';

const model = lazy('3D generator', () => import('./gen-model.js').then(m => unpack(m.GEN_MODEL)));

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
    return { yc, zk };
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

export function packTensor320(yc, zk, o = {}) {
  const out = new Float32Array(yc);
  const temp = Math.max(0, Number(o.temperature) || 0);
  const rng = seededRng(o.seed ?? 1);

  let off = 0;
  const picks = {};
  for (const def of CAT_DEFS) {
    // Allow minor temperature variation on style/recipe/shape heads if requested, keep domain/kind crisp by default
    const t = (def.name === 'domain' || def.name === 'kind') ? Math.min(temp, 0.25) : temp;
    picks[def.name] = { def, idx: sampleOrArgmax(zk, off, def.n, t, rng) };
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

function strokesToFreeformShapes(rawStrokes, matCount = 1, depth = 0.16, bevel = 0.026) {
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

function inferWithConfidence(input, o = {}) {
  const net = model.get();
  const x = encodeInput(input, o);
  const { yc, zk } = runForward(net, x);
  const tensor = packTensor320(yc, zk, o);
  const pDom = softmaxTopProb(zk, 0, 8);
  const pKind = softmaxTopProb(zk, 8, 37);
  return { tensor, confidence: pDom * pKind };
}

function buildFinalSpec(input, o = {}, inferred = null) {
  const { tensor, confidence } = inferred || inferWithConfidence(input, o);
  const spec = decodeSpec(tensor, o);
  const strokes = extractStrokes(input);
  const mode = o.mode ?? 'auto';
  const thresh = o.freeformThreshold ?? 0.42;
  const useFreeform = !!strokes && (
    mode === 'freeform' ||
    (mode === 'auto' && !hasPromptText(input) && confidence < thresh)
  );
  if (useFreeform) {
    const shapes = strokesToFreeformShapes(strokes, spec.materials?.length || 1, o.depth ?? 0.16, o.bevel ?? 0.026);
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
const COLOUR_WORD = /\b(crimson|red|scarlet|ruby|azure|blue|cobalt|sapphire|emerald|green|jade|viridian|golden|gold|gilded|amber|yellow|cyan|aqua|violet|purple|amethyst|silver|chrome|white|obsidian|black|ebony|copper|bronze|orange|brown|walnut|tan)\b/i;
// Words that name what a thing is made of or covered in (the dataset's finishes, without wood: the wooden props are already wood)
const SURFACE_WORD = /\b(rust|rusty|rusted|corroded|runic|runes?|crystal|crystalline|quartz|dragonscale|scaled|scales|reptile|striped|stripes|hazard|emblem|heraldic|crested|metallic|metal|forged|stone|granite|marble|brick|masonry|concrete|cement)\b/i;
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
  if (spec.domain === 'sculpt') return spec;
  const text = promptOf(input), out = { ...spec };
  // a surface named in the prompt ('rusty barrel', 'stone car') goes on the builder's main material, the rest of it
  // its own (a barrel's hoops stay iron); not when the builder is already made of it (a brick house)
  const said = text.match(SURFACE_WORD), asked = o.reskin ?? (!!said && !String(out.kind || '').includes(said[1].toLowerCase().replace(/(ic|ed|y|s)$/, '')));
  if (out.materials) out.suggested = out.materials;
  if (asked && out.materials?.length) out.materials = o.reskin ? out.materials : { main: out.materials[0] };
  else delete out.materials;
  if (!COLOUR_WORD.test(text) && o.colour === undefined && o.color === undefined) delete out.colour;
  else if (out.domain === 'weapon' && out.colour) { out.finish = out.colour; delete out.colour; }
  if (out.domain === 'vehicle' && out.kind) {
    const styles = vehicle.kinds?.[out.kind] || [], words = text.toLowerCase().split(/[^a-z]+/);
    const st = styles.find(s => words.includes(s) || words.includes(s + 's') || (s === 'double' && words.includes('decker')) || (s === 'medic' && words.includes('ambulance')));
    if (st) out.options = { ...(out.options || {}), style: st };
  }
  return out;
}

export function generate(input, o = {}) {
  const built = buildFinalSpec(input, o), tensor = built.tensor, spec = builderSpec(built.spec, input, o);
  const overrides = {};
  for (const k of ['targetSize', 'anchor', 'wear', 'colour', 'color', 'res', 'blend', 'seed', 'vary', 'name', 'options', 'uvTile']) {
    if (o[k] !== undefined) overrides[k] = o[k];
  }
  const finalSpec = Object.keys(overrides).length ? { ...spec, ...overrides } : spec;
  const obj = assemble(finalSpec);
  obj.userData.generatedSpec = finalSpec;
  obj.userData.generatedTensor = tensor;
  return obj;
}

/** Runs inference and returns the predicted normalized `Float32Array(320)` tensor matching `ASSEMBLE_SCHEMA`. */
generate.tensor = function tensor(input, o = {}) {
  return inferWithConfidence(input, o).tensor;
};

/** Runs inference and decodes to an Option A+B+C `AssetSpec` without meshing. */
generate.spec = function spec(input, o = {}) {
  return builderSpec(buildFinalSpec(input, o).spec, input, o);
};

/** Preloads the ~416 KB int8 weights so synchronous `generate()` calls never throw `StillLoading`. */
generate.load = () => model.load();
Object.defineProperty(generate, 'ready', { get: () => model.ready });
generate.encodeInput = encodeInput;
generate.runForward = runForward;
generate.strokesToShapes = strokesToFreeformShapes;

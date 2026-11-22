// Bounded procedural PBR blend graphs for gs.models: safe, JSON-serializable ASTs with zero
// eval or new Function, validated for depth/node/octave/recipe limits and compiled symmetrically
// onto JS (CPU texture painting in workers) and three/tsl (WebGPU close-up per-pixel shaders).
// Kit use only.
import { RECIPES, lookK } from './recipes.js';

export const GRAPH_LIMITS = Object.freeze({
  maxDepth: 8,
  maxNodes: 64,
  maxOctaves: 6,
  maxRecipes: 4,
  minPeriod: 1,
  maxPeriod: 16,
});

const gcd = (a, b) => { a = Math.abs(a | 0); b = Math.abs(b | 0); while (b) { const t = b; b = a % b; a = t; } return a || 1; };
const reseed = (O, s) => {
  if (!s) return O;
  const k = (s * 7919) | 0;
  return {
    ...O,
    noise: (p, P, sd = 0) => O.noise(p, P, sd + k),
    fbm: (p, P, oct, sd = 0) => O.fbm(p, P, oct, sd + k),
    cells: (p, P, sd = 0, j) => O.cells(p, P, sd + k, j),
    rand: (x, y, sd = 0) => O.rand(x, y, sd + k),
  };
};
const isPlain = v => v !== null && typeof v === 'object' && !Array.isArray(v) && Object.getPrototypeOf(v) === Object.prototype;
const checkNum = (v, label) => { if (typeof v !== 'number' || !Number.isFinite(v)) throw new Error(`gs.models.materialGraph: expected finite number for ${label}`); return v; };
const checkColorStr = v => {
  if (typeof v !== 'string' || v.length > 32 || !/^(#[0-9a-fA-F]{3,8}|[a-zA-Z]+)$/.test(v.trim())) {
    throw new Error(`gs.models.materialGraph: invalid colour '${String(v)}'`);
  }
  return v.trim();
};

const SCALAR_OPS = new Set([
  'add', 'sub', 'mul', 'div', 'min', 'max', 'mix', 'clamp', 'smooth', 'step',
  'abs', 'sin', 'cos', 'sqrt', 'pow', 'floor', 'round', 'sign', 'fract', 'mod',
  'inv', 'neg', 'bias', 'gain', 'noise', 'fbm', 'cells', 'wave', 'pattern',
  'stripe', 'checker', 'dots', 'grid', 'radial', 'u', 'v', 'px', 'py',
]);
const COLOR_OPS = new Set(['rgb', 'vec3', 'mixc', 'mulc', 'addc', 'ramp']);
const SURFACE_OPS = new Set(['recipe', 'blend', 'mix', 'heightBlend', 'layers', 'surface']);

function findOpKey(obj, set) {
  if (typeof obj.op === 'string') return set.has(obj.op) ? obj.op : null;
  for (const k of Object.keys(obj)) if (set.has(k)) return k;
  return null;
}

// Parse and validate an AST within bounded depth, node budget, octave budget and sub-recipe budget.
function analyze(spec) {
  if (spec === null || (typeof spec !== 'object' && typeof spec !== 'string')) {
    throw new Error('gs.models.materialGraph: graph spec must be an object or recipe name');
  }
  const rawP = isPlain(spec) && spec.P !== undefined ? spec.P : 4;
  if (!Number.isInteger(rawP) || rawP < GRAPH_LIMITS.minPeriod || rawP > GRAPH_LIMITS.maxPeriod) {
    throw new Error(`gs.models.materialGraph: P must be an integer in ${GRAPH_LIMITS.minPeriod}..${GRAPH_LIMITS.maxPeriod}`);
  }
  const P = rawP, seen = new Set();
  const state = { nodes: 0, maxDepth: 0, metal: false, emissive: false, recipes: [] };

  const bump = depth => {
    if (depth > GRAPH_LIMITS.maxDepth) throw new Error(`gs.models.materialGraph: depth exceeds ${GRAPH_LIMITS.maxDepth}`);
    if (++state.nodes > GRAPH_LIMITS.maxNodes) throw new Error(`gs.models.materialGraph: node count exceeds ${GRAPH_LIMITS.maxNodes}`);
    if (depth > state.maxDepth) state.maxDepth = depth;
  };
  const guard = (node, depth, fn) => {
    bump(depth);
    if (typeof node === 'object' && node !== null) {
      if (seen.has(node)) throw new Error('gs.models.materialGraph: cyclic graph reference');
      seen.add(node);
      try { return fn(); } finally { seen.delete(node); }
    }
    return fn();
  };

  function parseScalar(node, depth) {
    return guard(node, depth, () => {
      if (typeof node === 'number') return { kind: 'num', val: checkNum(node, 'scalar') };
      if (typeof node === 'string') {
        if (node === 'u' || node === 'v' || node === 'px' || node === 'py') return { kind: 'coord1', axis: node };
        throw new Error(`gs.models.materialGraph: unknown scalar variable '${node}'`);
      }
      if (!isPlain(node)) throw new Error('gs.models.materialGraph: invalid scalar node');
      const k = findOpKey(node, SCALAR_OPS);
      if (!k) throw new Error(`gs.models.materialGraph: unknown scalar op (${Object.keys(node).join(', ') || 'empty'})`);

      if (k === 'u' || k === 'v' || k === 'px' || k === 'py') return { kind: 'coord1', axis: k };

      const getWarp = cfg => {
        const wRaw = cfg?.warp ?? node.warp;
        if (wRaw === undefined || wRaw === null) return null;
        let strength = node.warpStrength ?? cfg?.warpStrength;
        let inner = wRaw;
        if (isPlain(wRaw) && (wRaw.strength !== undefined || wRaw.amp !== undefined) && !findOpKey(wRaw, SCALAR_OPS)) {
          throw new Error('gs.models.materialGraph: invalid warp node');
        }
        if (isPlain(wRaw) && strength === undefined && wRaw.strength !== undefined && wRaw.expr !== undefined) {
          strength = wRaw.strength; inner = wRaw.expr;
        } else if (isPlain(wRaw) && strength === undefined && wRaw.strength !== undefined) {
          strength = wRaw.strength;
          const copy = { ...wRaw }; delete copy.strength; inner = copy;
        }
        return { expr: parseScalar(inner, depth + 1), strength: strength !== undefined ? checkNum(strength, 'warpStrength') : .25 };
      };

      if (k === 'noise' || k === 'fbm' || k === 'cells') {
        const raw = node.op ? node : (node[k] === true ? {} : node[k]);
        const cfg = typeof raw === 'number' ? { scale: raw } : Array.isArray(raw) ? { scale: raw } : isPlain(raw) ? raw : {};
        const sc = cfg.scale ?? node.scale ?? 1;
        const sx = Array.isArray(sc) ? checkNum(sc[0], 'scale[0]') : checkNum(sc, 'scale');
        const sy = Array.isArray(sc) ? checkNum(sc[1] ?? sc[0], 'scale[1]') : cfg.sy !== undefined ? checkNum(cfg.sy, 'sy') : node.sy !== undefined ? checkNum(node.sy, 'sy') : sx;
        const ix = Math.max(1, Math.min(64, Math.round(sx))), iy = Math.max(1, Math.min(64, Math.round(sy)));
        const seed = Math.round(checkNum(cfg.seed ?? node.seed ?? 0, 'seed'));
        const warp = getWarp(cfg);
        if (k === 'fbm') {
          const oct = cfg.octaves ?? cfg.oct ?? node.octaves ?? node.oct ?? 4;
          if (!Number.isInteger(oct) || oct < 1 || oct > GRAPH_LIMITS.maxOctaves) {
            throw new Error(`gs.models.materialGraph: fbm octaves must be 1..${GRAPH_LIMITS.maxOctaves}`);
          }
          return { kind: 'fbm', ix, iy, oct, seed, warp };
        }
        if (k === 'cells') {
          const jitter = Math.max(0, Math.min(1, checkNum(cfg.jitter ?? node.jitter ?? .9, 'jitter')));
          const out = cfg.out ?? node.out ?? 'd';
          if (out !== 'd' && out !== 'id' && out !== 'e') throw new Error(`gs.models.materialGraph: cells out must be d|id|e`);
          return { kind: 'cells', ix, iy, jitter, out, seed, warp };
        }
        return { kind: 'noise', ix, iy, seed, warp };
      }

      if (k === 'wave') {
        const raw = node.op ? node : node.wave;
        const cfg = typeof raw === 'number' ? { freq: raw } : Array.isArray(raw) ? { freq: raw } : isPlain(raw) ? raw : {};
        const f = cfg.freq ?? node.freq ?? 2;
        const fx = Array.isArray(f) ? Math.round(checkNum(f[0], 'freq[0]')) : Math.round(checkNum(f, 'freq'));
        const fy = Array.isArray(f) ? Math.round(checkNum(f[1] ?? 0, 'freq[1]')) : cfg.fy !== undefined ? Math.round(checkNum(cfg.fy, 'fy')) : 0;
        const wKind = cfg.kind ?? node.kind ?? 'sin';
        if (wKind !== 'sin' && wKind !== 'tri' && wKind !== 'saw') throw new Error(`gs.models.materialGraph: wave kind '${wKind}'`);
        const phase = checkNum(cfg.phase ?? node.phase ?? 0, 'phase');
        return { kind: 'wave', fx: fx || (!fy ? 1 : 0), fy, wKind, phase, warp: getWarp(cfg) };
      }

      if (k === 'pattern' || k === 'stripe' || k === 'checker' || k === 'dots' || k === 'grid' || k === 'radial') {
        const raw = node.op ? node : node[k];
        const cfg = typeof raw === 'string' ? { kind: raw } : typeof raw === 'number' ? { freq: raw } : isPlain(raw) ? raw : {};
        const pKind = k === 'pattern' ? (cfg.kind ?? node.kind ?? 'checker') : k;
        if (!['stripe', 'checker', 'dots', 'grid', 'radial'].includes(pKind)) throw new Error(`gs.models.materialGraph: pattern '${pKind}'`);
        const freq = Math.max(1, Math.min(32, Math.round(checkNum(cfg.freq ?? node.freq ?? 2, 'freq'))));
        const fy = cfg.fy !== undefined || node.fy !== undefined ? Math.round(checkNum(cfg.fy ?? node.fy, 'fy')) : 0;
        const duty = Math.max(.04, Math.min(.92, checkNum(cfg.duty ?? node.duty ?? .5, 'duty')));
        return { kind: 'pattern', pKind, freq, fy, duty, warp: getWarp(cfg) };
      }

      // Arithmetic / unary / ternary scalar ops: support { opKey: [args] }, { opKey: x }, or { op: 'opKey', args/a/b/... }
      const rawArgs = node.op ? (node.args ?? [node.a, node.b, node.c ?? node.t ?? node.x].filter(v => v !== undefined)) : node[k];
      const list = Array.isArray(rawArgs) ? rawArgs : [rawArgs];
      const unary = new Set(['abs', 'sin', 'cos', 'sqrt', 'floor', 'round', 'sign', 'fract', 'inv', 'neg']);
      const multi = new Set(['add', 'mul', 'min', 'max']);
      if (unary.has(k)) {
        if (list.length !== 1) throw new Error(`gs.models.materialGraph: ${k} takes 1 argument`);
        return { kind: k, args: [parseScalar(list[0], depth + 1)] };
      }
      if (multi.has(k)) {
        if (list.length < 2) throw new Error(`gs.models.materialGraph: ${k} takes >= 2 arguments`);
        return { kind: k, args: list.map(v => parseScalar(v, depth + 1)) };
      }
      if (k === 'clamp') {
        if (list.length < 1 || list.length > 3) throw new Error('gs.models.materialGraph: clamp takes 1..3 arguments');
        return { kind: 'clamp', args: [parseScalar(list[0], depth + 1), parseScalar(list[1] ?? 0, depth + 1), parseScalar(list[2] ?? 1, depth + 1)] };
      }
      if (k === 'mix' || k === 'smooth') {
        if (list.length !== 3) throw new Error(`gs.models.materialGraph: ${k} takes 3 arguments`);
        return { kind: k, args: list.map(v => parseScalar(v, depth + 1)) };
      }
      // Binary ops: sub, div, step, mod, pow, bias, gain
      if (list.length !== 2) throw new Error(`gs.models.materialGraph: ${k} takes 2 arguments`);
      return { kind: k, args: list.map(v => parseScalar(v, depth + 1)) };
    });
  }

  function parseColor(node, depth) {
    return guard(node, depth, () => {
      if (typeof node === 'string') return { kind: 'rgb', hex: checkColorStr(node) };
      if (Array.isArray(node)) {
        if (node.length !== 3) throw new Error('gs.models.materialGraph: rgb array needs 3 channels');
        return { kind: 'vec3', c: node.map(v => parseScalar(v, depth + 1)) };
      }
      if (!isPlain(node)) throw new Error('gs.models.materialGraph: invalid colour node');
      const k = findOpKey(node, COLOR_OPS);
      if (!k) throw new Error(`gs.models.materialGraph: unknown colour op (${Object.keys(node).join(', ') || 'empty'})`);
      if (k === 'rgb') {
        const v = node.op ? node.value ?? node.hex ?? node.rgb : node.rgb;
        if (typeof v === 'string') return { kind: 'rgb', hex: checkColorStr(v) };
        if (Array.isArray(v) && v.length === 3) return { kind: 'vec3', c: v.map(x => parseScalar(x, depth + 1)) };
        throw new Error('gs.models.materialGraph: invalid rgb value');
      }
      if (k === 'vec3') {
        const v = node.op ? node.args ?? [node.r, node.g, node.b] : node.vec3;
        if (!Array.isArray(v) || v.length !== 3) throw new Error('gs.models.materialGraph: vec3 takes 3 scalars');
        return { kind: 'vec3', c: v.map(x => parseScalar(x, depth + 1)) };
      }
      if (k === 'mixc') {
        const v = node.op ? node.args ?? [node.a, node.b, node.t] : node.mixc;
        if (!Array.isArray(v) || v.length !== 3) throw new Error('gs.models.materialGraph: mixc takes [colA, colB, t]');
        return { kind: 'mixc', a: parseColor(v[0], depth + 1), b: parseColor(v[1], depth + 1), t: parseScalar(v[2], depth + 1) };
      }
      if (k === 'mulc') {
        const v = node.op ? node.args ?? [node.col ?? node.a, node.k ?? node.b] : node.mulc;
        if (!Array.isArray(v) || v.length !== 2) throw new Error('gs.models.materialGraph: mulc takes [col, scale]');
        return { kind: 'mulc', col: parseColor(v[0], depth + 1), s: parseScalar(v[1], depth + 1) };
      }
      if (k === 'addc') {
        const v = node.op ? node.args ?? [node.a, node.b] : node.addc;
        if (!Array.isArray(v) || v.length !== 2) throw new Error('gs.models.materialGraph: addc takes [colA, colB]');
        return { kind: 'addc', a: parseColor(v[0], depth + 1), b: parseColor(v[1], depth + 1) };
      }
      if (k === 'ramp') {
        const raw = node.op ? [node.t, ...(node.stops || [])] : node.ramp;
        if (!Array.isArray(raw) || raw.length < 3) throw new Error('gs.models.materialGraph: ramp needs [t, stop0, stop1, ...]');
        const t = parseScalar(raw[0], depth + 1);
        const stopsRaw = raw.slice(1);
        const stops = stopsRaw.map((st, idx) => {
          if (Array.isArray(st) && st.length === 2 && typeof st[0] === 'number') return { pos: checkNum(st[0], 'ramp stop'), col: parseColor(st[1], depth + 1) };
          return { pos: idx / (stopsRaw.length - 1), col: parseColor(st, depth + 1) };
        }).sort((a, b) => a.pos - b.pos);
        if (stops.length > 8) throw new Error('gs.models.materialGraph: ramp supports at most 8 stops');
        return { kind: 'ramp', t, stops };
      }
      throw new Error(`gs.models.materialGraph: unsupported colour op '${k}'`);
    });
  }

  function parseSurface(node, depth) {
    return guard(node, depth, () => {
      if (typeof node === 'string') node = { recipe: node };
      if (!isPlain(node)) throw new Error('gs.models.materialGraph: surface node must be an object or recipe name');
      const k = findOpKey(node, SURFACE_OPS) || (node.col !== undefined ? 'surface' : null);
      if (!k) throw new Error(`gs.models.materialGraph: unknown surface node (${Object.keys(node).join(', ') || 'empty'})`);

      if (k === 'recipe') {
        const name = node.recipe;
        if (typeof name !== 'string' || !RECIPES[name]) throw new Error(`gs.models.materialGraph: unknown recipe '${String(name)}'`);
        if (!state.recipes.includes(name)) state.recipes.push(name);
        if (state.recipes.length > GRAPH_LIMITS.maxRecipes) {
          throw new Error(`gs.models.materialGraph: at most ${GRAPH_LIMITS.maxRecipes} distinct recipes allowed`);
        }
        const R = RECIPES[name];
        if (R.metal) state.metal = true;
        if (R.emissive) state.emissive = true;
        const rep = node.repeat ?? node.scale ?? 1;
        const rx = Math.max(1, Math.min(16, Math.round(checkNum(Array.isArray(rep) ? rep[0] : rep, 'repeat[0]'))));
        const ry = Math.max(1, Math.min(16, Math.round(checkNum(Array.isArray(rep) ? (rep[1] ?? rep[0]) : rep, 'repeat[1]'))));
        const sh = node.shift ?? [0, 0];
        const sx = checkNum(Array.isArray(sh) ? sh[0] : 0, 'shift[0]'), sy = checkNum(Array.isArray(sh) ? (sh[1] ?? 0) : 0, 'shift[1]');
        const seed = Math.round(checkNum(node.seed ?? 0, 'seed'));
        const look = {};
        for (const key in R.look) {
          const val = node.look?.[key] ?? node[key] ?? (key === 'colour' ? (node.look?.color ?? node.color) : undefined) ?? R.look[key];
          look[key] = R.nums && key in R.nums ? checkNum(+val, `${name}.${key}`) : checkColorStr(val);
        }
        return { kind: 'recipe', name, rx, ry, sx, sy, seed, look };
      }

      if (k === 'blend' || k === 'mix') {
        const arr = Array.isArray(node[k]) ? node[k] : [node.a, node.b, node.mask ?? node.t];
        if (arr.length < 2 || arr[0] === undefined || arr[1] === undefined) throw new Error(`gs.models.materialGraph: ${k} needs a and b`);
        return { kind: 'blend', a: parseSurface(arr[0], depth + 1), b: parseSurface(arr[1], depth + 1), mask: parseScalar(arr[2] ?? .5, depth + 1) };
      }

      if (k === 'heightBlend') {
        const arr = Array.isArray(node.heightBlend) ? node.heightBlend : [node.a, node.b, node.mask, node.contrast];
        if (arr.length < 2 || arr[0] === undefined || arr[1] === undefined) throw new Error('gs.models.materialGraph: heightBlend needs a and b');
        const contrast = Math.max(.02, Math.min(1, checkNum(arr[3] ?? node.contrast ?? .15, 'contrast')));
        const bias = Math.max(-.5, Math.min(.5, checkNum(node.bias ?? 0, 'bias')));
        return { kind: 'heightBlend', a: parseSurface(arr[0], depth + 1), b: parseSurface(arr[1], depth + 1), mask: parseScalar(arr[2] ?? .5, depth + 1), contrast, bias };
      }

      if (k === 'layers') {
        const list = node.layers;
        if (!Array.isArray(list) || !list.length) throw new Error('gs.models.materialGraph: layers needs a non-empty array');
        let acc = node.base !== undefined ? parseSurface(node.base, depth + 1) : parseSurface(list[0], depth + 1);
        const start = node.base !== undefined ? 0 : 1;
        for (let i = start; i < list.length; i++) {
          const item = list[i];
          if (!isPlain(item)) throw new Error('gs.models.materialGraph: each layer must be an object');
          const surf = parseSurface(item.surface ?? item.material ?? item, depth + 1);
          const mask = parseScalar(item.mask ?? .5, depth + 1);
          if (item.height !== undefined || item.contrast !== undefined) {
            const c = Math.max(.02, Math.min(1, checkNum(item.contrast ?? item.height ?? .15, 'contrast')));
            acc = { kind: 'heightBlend', a: acc, b: surf, mask, contrast: c, bias: 0 };
          } else {
            acc = { kind: 'blend', a: acc, b: surf, mask };
          }
        }
        return acc;
      }

      // surface literal/expr
      const src = isPlain(node.surface) ? node.surface : node;
      const col = src.col !== undefined ? parseColor(src.col, depth + 1) : { kind: 'rgb', hex: '#888888' };
      const h = src.h !== undefined ? parseScalar(src.h, depth + 1) : { kind: 'num', val: .5 };
      const rough = src.rough !== undefined ? parseScalar(src.rough, depth + 1) : { kind: 'num', val: .5 };
      const metal = src.metal !== undefined ? parseScalar(src.metal, depth + 1) : { kind: 'num', val: 0 };
      if (src.metal !== undefined && !(typeof src.metal === 'number' && src.metal === 0)) state.metal = true;
      const emit = src.emit !== undefined && src.emit !== null && src.emit !== false ? parseColor(src.emit, depth + 1) : null;
      if (emit) state.emissive = true;
      return { kind: 'surface', col, h, rough, metal, emit };
    });
  }

  const ast = parseSurface(spec, 1);
  return { ast, meta: { P, metal: state.metal, emissive: state.emissive, recipes: state.recipes, nodes: state.nodes, depth: state.maxDepth } };
}

/** Validates a blend graph without throwing; returns { ok, meta, error }. */
export function validateGraph(spec) {
  try { const { meta } = analyze(spec); return { ok: true, meta }; }
  catch (err) { return { ok: false, error: err.message || String(err) }; }
}

/** Metadata for a valid blend graph ({ P, metal, emissive, recipes, nodes, depth }); throws on invalid spec. */
export function graphMeta(spec) { return analyze(spec).meta; }

function canonical(v) {
  if (v === null || typeof v !== 'object') return typeof v === 'number' ? Math.round(v * 1e6) / 1e6 : v;
  if (Array.isArray(v)) return v.map(canonical);
  const out = {};
  for (const k of Object.keys(v).sort()) if (v[k] !== undefined) out[k] = canonical(v[k]);
  return out;
}

/** Stable hash for IndexedDB / bakeSet keys of a blend graph. */
export function hashGraph(spec) {
  const s = JSON.stringify(canonical(spec));
  let h1 = 0x811c9dc5, h2 = 0x9e3779b9;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ (c + i), 0x85ebca6b) >>> 0;
  }
  return h1.toString(36) + h2.toString(36);
}

/**
 * Compiles a validated blend graph into `f(p) => { col, h, rough, metal, emit? }` for either JS or TSL ops.
 * Every spatial node tiles seamlessly modulo `meta.P`.
 */
export function compileGraph(spec, O, seed = 0) {
  const { ast, meta } = analyze(spec), P = meta.P, O0 = reseed(O, seed), ZERO = O0.vec3(0, 0, 0);

  const compileScalar = n => {
    switch (n.kind) {
      case 'num': { const c = O0.num(n.val); return () => c; }
      case 'coord1':
        if (n.axis === 'px') return p => O0.x(p);
        if (n.axis === 'py') return p => O0.y(p);
        if (n.axis === 'u') return p => O0.div(O0.x(p), P);
        return p => O0.div(O0.y(p), P);
      case 'noise':
      case 'fbm':
      case 'cells': {
        const wFn = n.warp ? compileScalar(n.warp.expr) : null, ws = n.warp?.strength || 0;
        const per = P * gcd(n.ix, n.iy), Os = reseed(O0, seed ? 0 : 0);
        const wp = wFn ? p => { const d = O0.mul(O0.sub(wFn(p), .5), ws); return O0.shift(p, d, d); } : p => p;
        const qFn = (n.ix === 1 && n.iy === 1) ? wp : p => O0.scale(wp(p), n.ix, n.iy);
        if (n.kind === 'noise') return p => Os.noise(qFn(p), per, n.seed);
        if (n.kind === 'fbm') return p => Os.fbm(qFn(p), per, n.oct, n.seed);
        return p => Os.cells(qFn(p), per, n.seed, n.jitter)[n.out];
      }
      case 'wave': {
        const wFn = n.warp ? compileScalar(n.warp.expr) : null, ws = n.warp?.strength || 0;
        const k2pi = (Math.PI * 2) / P;
        return p => {
          const pp = wFn ? (() => { const d = O0.mul(O0.sub(wFn(p), .5), ws); return O0.shift(p, d, d); })() : p;
          const t = O0.add(O0.mul(O0.x(pp), n.fx), O0.mul(O0.y(pp), n.fy));
          if (n.wKind === 'sin') return O0.add(O0.mul(O0.sin(O0.add(O0.mul(t, k2pi), n.phase)), .5), .5);
          const f = O0.fract(O0.add(O0.div(t, P), n.phase / (Math.PI * 2)));
          return n.wKind === 'saw' ? f : O0.sub(1, O0.mul(O0.abs(O0.sub(f, .5)), 2));
        };
      }
      case 'pattern': {
        const wFn = n.warp ? compileScalar(n.warp.expr) : null, ws = n.warp?.strength || 0;
        const kx = n.freq / P, hw = n.duty * .5;
        return p => {
          const pp = wFn ? (() => { const d = O0.mul(O0.sub(wFn(p), .5), ws); return O0.shift(p, d, d); })() : p;
          if (n.pKind === 'stripe') {
            const ph = O0.fract(O0.add(O0.mul(O0.x(pp), kx), O0.mul(O0.y(pp), n.fy / P)));
            return O0.sub(1, O0.smooth(Math.max(0, hw - .04), Math.min(.5, hw + .04), O0.abs(O0.sub(ph, .5))));
          }
          const gx = O0.fract(O0.mul(O0.x(pp), kx)), gy = O0.fract(O0.mul(O0.y(pp), kx));
          if (n.pKind === 'checker') return O0.abs(O0.sub(O0.step(.5, gx), O0.step(.5, gy)));
          if (n.pKind === 'grid') {
            const d = O0.min(O0.abs(O0.sub(gx, .5)), O0.abs(O0.sub(gy, .5)));
            return O0.sub(1, O0.smooth(Math.max(0, hw * .4 - .03), hw * .4 + .03, d));
          }
          const dx = O0.sub(gx, .5), dy = O0.sub(gy, .5), r = O0.sqrt(O0.add(O0.mul(dx, dx), O0.mul(dy, dy)));
          if (n.pKind === 'dots') return O0.sub(1, O0.smooth(Math.max(0, hw - .04), Math.min(.5, hw + .04), r));
          return O0.clamp(O0.sub(1, O0.mul(r, 2)), 0, 1);
        };
      }
      default: {
        const fs = n.args.map(compileScalar);
        if (n.kind === 'add') return p => { let acc = fs[0](p); for (let i = 1; i < fs.length; i++) acc = O0.add(acc, fs[i](p)); return acc; };
        if (n.kind === 'mul') return p => { let acc = fs[0](p); for (let i = 1; i < fs.length; i++) acc = O0.mul(acc, fs[i](p)); return acc; };
        if (n.kind === 'min') return p => { let acc = fs[0](p); for (let i = 1; i < fs.length; i++) acc = O0.min(acc, fs[i](p)); return acc; };
        if (n.kind === 'max') return p => { let acc = fs[0](p); for (let i = 1; i < fs.length; i++) acc = O0.max(acc, fs[i](p)); return acc; };
        if (n.kind === 'sub') return p => O0.sub(fs[0](p), fs[1](p));
        if (n.kind === 'div') return p => O0.sdiv(fs[0](p), fs[1](p));
        if (n.kind === 'mix') return p => O0.mix(fs[0](p), fs[1](p), fs[2](p));
        if (n.kind === 'clamp') return p => O0.clamp(fs[0](p), fs[1](p), fs[2](p));
        if (n.kind === 'smooth') return p => O0.smooth(fs[0](p), fs[1](p), fs[2](p));
        if (n.kind === 'step') return p => O0.step(fs[0](p), fs[1](p));
        if (n.kind === 'pow') return p => O0.pow(O0.max(fs[0](p), 1e-4), fs[1](p));
        if (n.kind === 'mod') return p => O0.mod(fs[0](p), fs[1](p));
        if (n.kind === 'inv') return p => O0.sub(1, fs[0](p));
        if (n.kind === 'neg') return p => O0.mul(fs[0](p), -1);
        if (n.kind === 'bias') return p => O0.sdiv(fs[0](p), O0.add(O0.mul(O0.sub(O0.sdiv(1, O0.clamp(fs[1](p), .02, .98)), 2), O0.sub(1, fs[0](p))), 1));
        if (n.kind === 'gain') return p => {
          const x = O0.clamp(fs[0](p), 0, 1), g = O0.clamp(fs[1](p), .05, .95);
          return O0.mix(O0.mul(O0.pow(O0.mul(x, 2), g), .5), O0.sub(1, O0.mul(O0.pow(O0.mul(O0.sub(1, x), 2), g), .5)), O0.step(.5, x));
        };
        return p => O0[n.kind](fs[0](p));
      }
    }
  };

  const compileColor = n => {
    switch (n.kind) {
      case 'rgb': { const c = O0.rgb(n.hex); return () => c; }
      case 'vec3': { const fs = n.c.map(compileScalar); return p => O0.vec3(fs[0](p), fs[1](p), fs[2](p)); }
      case 'mixc': { const fa = compileColor(n.a), fb = compileColor(n.b), ft = compileScalar(n.t); return p => O0.mixc(fa(p), fb(p), O0.clamp(ft(p), 0, 1)); }
      case 'mulc': { const fc = compileColor(n.col), fs = compileScalar(n.s); return p => O0.mulc(fc(p), fs(p)); }
      case 'addc': { const fa = compileColor(n.a), fb = compileColor(n.b); return p => O0.addc(fa(p), fb(p)); }
      case 'ramp': {
        const ft = compileScalar(n.t), cols = n.stops.map(s => ({ pos: s.pos, fn: compileColor(s.col) }));
        return p => {
          const t = O0.clamp(ft(p), 0, 1);
          let c = cols[0].fn(p);
          for (let i = 1; i < cols.length; i++) {
            const p0 = cols[i - 1].pos, p1 = cols[i].pos, k = O0.clamp(O0.sdiv(O0.sub(t, p0), Math.max(1e-4, p1 - p0)), 0, 1);
            c = O0.mixc(c, cols[i].fn(p), k);
          }
          return c;
        };
      }
    }
  };

  const compileSurface = n => {
    if (n.kind === 'recipe') {
      const R = RECIPES[n.name], Or = reseed(O0, n.seed), K = lookK(R, n.look, Or);
      const kx = (n.rx * R.P) / P, ky = (n.ry * R.P) / P, hasShift = n.sx !== 0 || n.sy !== 0;
      return p => {
        let q = (kx === 1 && ky === 1) ? p : O0.scale(p, kx, ky);
        if (hasShift) q = O0.shift(q, n.sx, n.sy);
        const r = R.f(Or, q, K);
        return R.emissive || !meta.emissive ? r : { ...r, emit: ZERO };
      };
    }
    if (n.kind === 'blend') {
      const fa = compileSurface(n.a), fb = compileSurface(n.b), fm = compileScalar(n.mask);
      return p => {
        const A = fa(p), B = fb(p), t = O0.clamp(fm(p), 0, 1);
        const out = {
          col: O0.mixc(A.col, B.col, t),
          h: O0.mix(A.h, B.h, t),
          rough: O0.mix(A.rough, B.rough, t),
          metal: O0.mix(A.metal, B.metal, t),
        };
        if (meta.emissive) out.emit = O0.mixc(A.emit ?? ZERO, B.emit ?? ZERO, t);
        return out;
      };
    }
    if (n.kind === 'heightBlend') {
      const fa = compileSurface(n.a), fb = compileSurface(n.b), fm = compileScalar(n.mask);
      const c = n.contrast, biasScale = 1 + c + Math.abs(n.bias), invC = .5 / c;
      return p => {
        const A = fa(p), B = fb(p), m = O0.clamp(fm(p), 0, 1);
        const rawDiff = n.bias ? O0.add(O0.sub(B.h, A.h), n.bias) : O0.sub(B.h, A.h);
        const diff = O0.add(rawDiff, O0.mul(O0.sub(O0.mul(m, 2), 1), biasScale));
        const t = O0.clamp(O0.add(O0.mul(diff, invC), .5), 0, 1);
        const out = {
          col: O0.mixc(A.col, B.col, t),
          h: O0.mix(A.h, B.h, t),
          rough: O0.mix(A.rough, B.rough, t),
          metal: O0.mix(A.metal, B.metal, t),
        };
        if (meta.emissive) out.emit = O0.mixc(A.emit ?? ZERO, B.emit ?? ZERO, t);
        return out;
      };
    }
    // surface literal/expr
    const fc = compileColor(n.col), fh = compileScalar(n.h), fr = compileScalar(n.rough), fm = compileScalar(n.metal), fe = n.emit ? compileColor(n.emit) : null;
    return p => {
      const out = { col: fc(p), h: O0.clamp(fh(p), 0, 1), rough: O0.clamp(fr(p), .02, 1), metal: O0.clamp(fm(p), 0, 1) };
      if (meta.emissive) out.emit = fe ? fe(p) : ZERO;
      return out;
    };
  };

  return compileSurface(ast);
}

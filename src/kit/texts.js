// Shader text kept from one start of a game to the next (WebGPU).
//
// On WebGPU three.js writes every shader's text in JavaScript, on the main thread, each time the app starts: it
// makes the shader's parts (nodes: setup), checks them (analyze), then writes the text from them (generate).
// Long Shadow's first round asks for about 185 of these builds, 6 to 8 s of the main thread on a slow machine,
// and a little under half of that is the checking and the writing. A page cannot keep a compiled shader, but it
// can keep the text. The text alone is not enough to hand back: while three writes it, it also notes which
// uniform, picture and vertex list fills which slot of the shader, and the slots are what a frame fills in.
//
// So for each build this keeps, on this phone (IndexedDB 'gs-texts', a row a game, squeezed):
//   - a fingerprint of everything the text is written from, taken when the parts are made: the kind and the
//     settings of every node, how they are joined, every constant, the facts of every picture the shader reads
//     (depth or colour, cube or flat, how it is filtered), the material's switches, the mesh's lists, what is
//     being drawn into, the device's features, the kit's settings and the app's code version;
//   - the two texts;
//   - what three registered while it checked and wrote: each uniform, picture and vertex list, by the place of
//     its node among the parts, in order;
//   - what the checking and the writing left on the parts themselves (a picture's node is marked "read with a
//     comparing sampler" while its text is written, and the slot's kind is decided from that mark later): every
//     field of a node that had another value at the build's end than at the stop.
// The next time a build has the same fingerprint, three's own code still makes the parts (they hold the live
// links to this start's materials, lights and pictures: nothing of them can be kept), and then, in place of
// checking and writing, the same registrations are made again through three's own functions, in the same order,
// and the kept text is put in. Nothing of three's text is changed: it is the text three wrote, byte for byte, which
// is also what lets the browser find its own compiled copy again.
//
// A build is kept only if a replay of it gives three exactly what the real build gave it: every node that took
// a slot was there before the stage the replay stops at, the lists of nodes three updates each frame, and
// the build's switches, are the same then as at the build's end, and nothing was left on a node that cannot be
// written down (only plain values can). Each build is tried at the earlier stop first
// (after setup: checking and writing both skipped), then at the later one (after analyze: writing skipped);
// one that fits neither (three makes some of its uniforms while it writes) is built as before, every time.
//
// What guards it:
//   - TEXTS.proved: the three.js revision this was proved on. Another revision turns it off (a kit test says so).
//   - No code version from the build (the dev server): off, so an edited file is never drawn with an old text.
//   - A replay checks the count and the kinds of the nodes against the record before it touches the builder.
//   - One kept text in TEXTS.audit is not used but written again and compared, on the phone itself. One
//     difference (the fingerprint missed something the text depends on) throws every kept text away and turns
//     the store off on this phone until the next app update. So does a shader the graphics chip refuses.
//   - scripts/texts-check.cjs: every kept text against a freshly written one, game by game (TEXTS.verify).
//   - scripts/light-texts.cjs: the same pixels across browser restarts, sun and grid changes.
// Kit use only: games never see this. pipes.js says which game's card is on screen.
import { hitchNote } from './hitchnotes.js';
import { gzipText, readGzipText } from '../compression.js';

const DB = 'gs-texts', STORE = 'games', V = 1, OFF = '!off';
/**
 * on: false builds as three does. liveLights: stable atlas marker and runtime light fields.
 * poolTexts: reuse a colour shader across merged prop pool capacities. proved: three's revision this works with. verify: every kept text is written
 * again and compared, none is used (the check). audit: one kept text in this many is checked that way in the app
 * (0: none). log(builder, its notes, the kept record used or null, the record made of it or null): called as each
 * build ends (tests). trace(what, thing): called through a fingerprint, to find what two starts read differently
 * (tests; _t.word() is the running word). spoil: the kept text used that many uses from now is turned away as one
 * that did not fit (tests). KEEP: games kept. MOST: builds kept a game. MISS: a build not met in this many readings
 * of its game is dropped. also(): the kit's own settings that a shader may be written from (hd3d.js). quiet(): a
 * promise for the feed's next still moment, or null (the app: what is new is written down then, pipes.js PIPES.quiet).
 */
export const TEXTS = { on: true, liveLights: true, poolTexts: true, proved: '187', verify: false, log: null, trace: null, audit: 20, spoil: 0, KEEP: 30, MOST: 900, MISS: 4, also: () => '', quiet: () => null, code: typeof __GS_CODE__ === 'string' ? __GS_CODE__ : '' };
/** Counts (tests, the phone tour): builds seen, kept texts used, new ones kept, builds that fit no stop, kept texts written again to compare and the ones that differed (with why), the main thread's ms in three's builds (ms) and, parts of it, in fingerprints (printMs; read: the nodes they read), in noting what a build leaves on its nodes (keepMs) and in putting kept texts back (backMs), kept texts that did not fit and were built by three after all (again), why some builds fit no stop (unfits), and why the store is off. */
export const TEXT_STATS = { builds: 0, hits: 0, early: 0, misses: 0, kept: 0, unfit: 0, audits: 0, wrong: 0, ms: 0, printMs: 0, keepMs: 0, backMs: 0, read: 0, saves: 0, again: 0, off: '', why: [], unfits: [] };

const STOP = { stop: true };
let P = null, base = '', salt = Math.random() * 1e9 | 0, readyGo = null;
const ready = new Promise(res => { readyGo = res; });
const mem = new Map();     // fingerprint -> record: { at, p2, n, v, f, reg, k }
const games = new Map();   // game id -> { id, recs: Map(fingerprint -> { rec, miss }), loaded, dirty, t }
let front = null;
const saving = new Set();

/* ---------- the fingerprint ---------- */
const H = new Int32Array(2);   // (the two running words: in a typed array, so that no step makes a number object)
const F64 = new Float64Array(1), U32 = new Uint32Array(F64.buffer);
const mix = x => { const a = Math.imul(H[0] ^ x, 0x9e3779b1), b = Math.imul(H[1] ^ x, 0x85ebca77); H[0] = a << 13 | a >>> 19; H[1] = b << 17 | b >>> 15; };
const mix2 = (x, y) => { const a = Math.imul(H[0] ^ x, 0x9e3779b1), b = Math.imul(H[1] ^ y, 0x85ebca77); H[0] = (a << 13 | a >>> 19) ^ y; H[1] = (b << 17 | b >>> 15) + x; };   // (two words in one step)
const num = x => { if ((x | 0) === x) mix2(x, 0x1b873593); else { F64[0] = x; mix(2); mix2(U32[0], U32[1]); } };
const strs = new Map();
function strHash(s) {
  let a = 0x811c9dc5, b = 0x41c6ce57;
  for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); a = Math.imul(a ^ c, 16777619); b = Math.imul(b ^ c, 1597334677); b ^= b >>> 15; }
  return (a >>> 11) * 4294967296 + (b >>> 0);
}
const mixN = h => mix2(h / 4294967296 | 0, h | 0);
function mixS(s) {
  let h = strs.get(s);
  if (h === undefined) { if (strs.size > 60000) strs.clear(); strs.set(s, h = strHash(s)); }
  mixN(h);
}
const fns = new WeakMap();
// (TSL makes a new function object each time a material is made: the text is looked up before it is hashed again)
function mixF(f) {
  let h = fns.get(f);
  if (h === undefined) { const t = Function.prototype.toString.call(f); h = strs.get(t); if (h === undefined) { if (strs.size > 60000) strs.clear(); strs.set(t, h = strHash(t)); } fns.set(f, h); }
  mixN(h);
}

// (fields no text is written from: three's own book-keeping, and links a frame sets to whatever it draws: ModelNode.object3d,
// the scene the kit's lights node was asked for)
const SKIP = new Set(['id', 'uuid', '_uuid', 'version', '_cacheKey', '_cacheKeyVersion', '_inspectorNode', 'stackTrace', '_listeners', 'object3d', 'gsScene']);
const LIVE = new Set(['value', '_value', 'array']);   // an input's value is filled in each frame: only its kind is in the text
const TEX_SKIP = new Set(['id', 'uuid', 'name', 'version', 'pmremVersion', 'source', 'image', 'mipmaps', 'userData', 'renderTarget', '_listeners', 'updateRanges', 'onUpdate', 'matrix', 'offset', 'repeat', 'center', 'rotation', 'matrixAutoUpdate', 'needsPMREMUpdate', 'anisotropy']);
const TEX_IS = ['isDepthTexture', 'isCubeTexture', 'isArrayTexture', 'isDataArrayTexture', 'isCompressedArrayTexture', 'is3DTexture', 'isData3DTexture', 'isDataTexture', 'isVideoTexture', 'isFramebufferTexture', 'isStorageTexture', 'isRenderTargetTexture', 'isCompressedTexture', 'isCanvasTexture', 'isExternalTexture'];
let list = null, extra = null, pending = null, utils = null;

// a picture: everything about it a shader's text can turn on (never its pixels or its size)
function tex(t) {
  mix(20);
  for (let i = 0; i < TEX_IS.length; i++) mix(t[TEX_IS[i]] === true ? 1 : 0);
  const ks = Object.keys(t);
  for (let i = 0; i < ks.length; i++) { const k = ks[i]; if (TEX_SKIP.has(k)) continue; const v = t[k], ty = typeof v; if (ty === 'number') { mixS(k); num(v); } else if (ty === 'boolean') { mixS(k); mix(v ? 7 : 8); } else if (ty === 'string') { mixS(k); mixS(v); } }
  mix(t.compareFunction == null ? -1 : t.compareFunction); mix(t.normalized === true ? 1 : 0);
  let s = 1; try { s = utils ? utils.getTextureSampleData(t).primarySamples : 1; } catch (e) { s = -1; }
  mix(s | 0);
}
// a list of numbers held by three (an attribute): what a shader's types are written from
function attr(a) {
  mix(21); num(a.itemSize || 0); mix(a.normalized === true ? 1 : 0); mix(a.gpuType | 0);
  const arr = a.isInterleavedBufferAttribute ? a.data?.array : a.array; mixS(arr?.constructor?.name || '');
  mix(a.isInstancedBufferAttribute || a.data?.isInstancedInterleavedBuffer ? 1 : 0); mix(a.isStorageBufferAttribute || a.isStorageInstancedBufferAttribute ? 1 : 0);
}
function val(v, d, live) {
  if (v === null) { mix(3); return; }
  if (v === undefined) { mix(4); return; }
  switch (typeof v) {
    case 'number': if (live) mix(5); else num(v); return;
    case 'boolean': mix(live ? 6 : v ? 7 : 8); return;
    case 'string': if (live) mix(9); else mixS(v); return;
    case 'function': mixF(v); if (v.shaderNode !== null && typeof v.shaderNode === 'object' && d < 6) val(v.shaderNode, d + 1, false); return;   // (a TSL function as it is called: the function inside it)
    case 'object': break;
    default: mix(10); return;
  }
  if (v.isNode === true) {
    const i = list.get(v); if (i !== undefined) { mix(11); mix(i); return; }
    let j = extra.get(v); if (j === undefined) { extra.set(v, j = extra.size); pending.push(v); }   // (a node not built yet: read through too, after the built ones)
    mix(12); mix(j); return;
  }
  if (v.isTexture === true) { tex(v); return; }
  if (Array.isArray(v)) {
    mix(14); mix(v.length);
    if (live) { if (v.length) val(v[0], d + 1, true); return; }
    if (d > 6) { mix(15); return; }
    for (let i = 0, n = Math.min(v.length, 8192); i < n; i++) val(v[i], d + 1, false);
    return;
  }
  if (ArrayBuffer.isView(v)) { mix(16); mixS(v.constructor.name); if (!live) mix(v.length); return; }
  if (v.isColor === true) { mix(30); if (!live) { num(v.r); num(v.g); num(v.b); } return; }
  if (v.isVector2 === true) { mix(31); if (!live) { num(v.x); num(v.y); } return; }
  if (v.isVector3 === true) { mix(32); if (!live) { num(v.x); num(v.y); num(v.z); } return; }
  if (v.isVector4 === true || v.isQuaternion === true) { mix(33); if (!live) { num(v.x); num(v.y); num(v.z); num(v.w); } return; }
  if (v.isMatrix2 === true || v.isMatrix3 === true || v.isMatrix4 === true) { const e = v.elements; mix(34); mix(e.length); if (!live) for (let i = 0; i < e.length; i++) num(e[i]); return; }
  if (v.isBufferAttribute === true || v.isInterleavedBufferAttribute === true) { attr(v); return; }
  const proto = Object.getPrototypeOf(v);
  if (proto === Object.prototype || proto === null) {
    mix(17); if (d > 6) { mix(15); return; }
    const ks = Object.keys(v); mix(ks.length);
    for (let i = 0; i < ks.length; i++) { mixS(ks[i]); val(v[ks[i]], d + 1, live); }
    return;
  }
  if (typeof v.jsFunc === 'function') { mix(18); mixF(v.jsFunc); val(v.layout, d + 1, false); mix(v.global === true ? 1 : 0); mix(v.once === true ? 1 : 0); return; }   // (a TSL function: its code and its signature)
  // anything else of three's (a material, a mesh, a light, a camera, a render target, a skeleton): its kind, and the few facts a shader is written from
  mix(19); mixS(typeof v.type === 'string' ? v.type : v.constructor?.name || '');
  if (v.isRenderTarget === true) { mix(v.samples | 0); mix(v.textures?.length | 0); mix(v.depthBuffer ? 1 : 0); mix(v.stencilBuffer ? 1 : 0); }
  else if (v.isSkeleton === true) mix(v.bones?.length | 0);
  else if (v.isLight === true) mix(v.castShadow ? 1 : 0);
  else if (v.isObject3D === true) { mix(v.isInstancedMesh ? 1 : 0); mix(v.isSkinnedMesh ? 1 : 0); mix(v.isBatchedMesh ? 1 : 0); }
}
// a node's own fields. Nodes of one class nearly always have the same fields in the same order: the names (with the
// node's type and its class's name: the kit's own node classes share three's type names) are hashed once for each
// such list, and found again by comparing the names themselves.
// Three r187's cluster grid dimensions are a uniform. Its current pixel size
// and the separate compute dispatch which populates it never enter a material
// shader. The index storage and lookup nodes are still fingerprinted below.
const GRID = new Set(['_lights', 'clusteredLights', '_lightSortOrder']);
// Keep the complete key list for layout and deletion checks. Never copy or
// compare values of bookkeeping fields that both the hash and replay ignore.
const fields = ks => ks.filter(k => !SKIP.has(k));
const shapes = new Map();   // class -> [{ ks, read, h, how }]
// Most of the ~200k nodes read for a large game begin with the same nine fields.
// Check their names once per shape and their values on each node. Mix exactly
// the original words, but keep one shared copy of these values for left().
const HEAD = ['nodeType', 'updateType', 'updateBeforeType', 'updateAfterType', 'name', 'global', 'parents', 'assignable', 'isNode'];
const EMPTY_HASH = strHash(''), NONE_HASH = strHash('none');
function ordinary(n) {
  return n.nodeType === null && n.updateType === 'none' && n.updateBeforeType === 'none' && n.updateAfterType === 'none' &&
    n.name === '' && n.global === false && n.parents === false && typeof n.assignable === 'boolean' && n.isNode === true;
}
function shape(n, ks) {
  const C = n.constructor; let all = shapes.get(C);
  if (all !== undefined) for (let j = 0; j < all.length; j++) { const sh = all[j], q = sh.ks; if (q.length !== ks.length) continue; let i = 0; while (i < q.length && q[i] === ks[i]) i++; if (i === q.length) return sh; }
  // (left-out fields are not in the names either: the kit hangs gsScene on a lights node before or after three hangs its listeners;
  // an inspector node's name is a label for three's debugger, with a light's id in it)
  // (a clustered lights node: the lamps in its grid are a picture the shader reads, not text; three keys its shaders by
  // the other lights alone (LightsNode.customCacheKey: materialLights), so a lamp more or less is the same text)
  const cl = n.isClusteredLightsNode === true;
  const read = fields(ks), how = Uint8Array.from(read, k => {
    if (k === 'name' && n.isInspectorNode === true || cl && GRID.has(k)) return 1;
    if (LIVE.has(k)) return 2;
    if (k === 'color') return 3;
    if (k === '_bufferSize' || k === '_compute') return 4;
    if (k === 'bufferCount') return 5;
    return 0;
  });
  const sh = { ks, read, h: strHash((typeof n.type === 'string' ? n.type : '') + '\n' + (C?.name || '') + '\n' + read.filter((k, i) => how[i] !== 1).join('\n')), how, was: new Array(read.length).fill(null), wasH: new Float64Array(read.length) };
  if (HEAD.every((k, i) => k === read[i] && how[i] === 0)) {
    const tail = read.slice(HEAD.length);
    sh.short = [false, true].map(assignable => ({
      ks, read: tail, full: sh, assignable, prefix: [null, 'none', 'none', 'none', '', false, false, assignable, true],
    }));
  }
  if (all === undefined) shapes.set(C, all = []);
  if (all.length < 12) all.push(sh);
  return sh;
}
let noted = null;   // (while a fingerprint is taken of a build that is likely to be written by three: each node's fields as they stand, for left())
function node(n, pool = false) {
  const sh = shape(n, Object.keys(n)), ks = sh.read, how = sh.how;
  mix(40); mixN(sh.h); if (typeof n.type === 'string' && n.type !== n.constructor?.type) mixS(n.type);
  const live = n.isInputNode === true && n.isConstNode !== true || n.isBufferAttributeNode === true;
  const first = sh.short && ordinary(n) ? HEAD.length : 0;
  const vs = noted === null ? null : new Array(ks.length - first), was = sh.was, wasH = sh.wasH;
  if (first) {
    mix(3); mixN(NONE_HASH); mixN(NONE_HASH); mixN(NONE_HASH); mixN(EMPTY_HASH);
    mix(8); mix(8); mix(n.assignable ? 7 : 8); mix(7);
  }
  for (let i = first; i < ks.length; i++) {
    const w = how[i], v = n[ks[i]]; if (vs !== null) vs[i - first] = v;
    if (w) {
      if (w === 1) continue;
      if (w === 2 && live) { val(v, 0, true); continue; }
      // r187 AnalyticLightNode.update fills this colour every frame. A directional
      // shader reads colorNode, a uniform or the light's own graph. Keep that
      // graph including any constants. The scratch colour is never code.
      if (w === 3 && TEXTS.liveLights && n.isAnalyticLightNode && n.type === 'DirectionalLightNode' &&
          n.updateType === 'frame' && n.light?.isDirectionalLight && v?.isColor) { val(v, 0, true); continue; }
      if (w === 4 && TEXTS.liveLights && n.isClusteredLightsNode && n._gridDimensions?.isUniformNode &&
          n._isWebGLBackend === false && (ks[i] === '_bufferSize' ? v?.isVector2 : v?.isComputeNode && !list.has(v))) { mix(42); continue; }
      if (w === 5 && pool && n.isStorageBufferNode === true && n.access === 'readOnly' && v > 0) { num(1); continue; }
    }
    // (the plain values here, without a call: most of a node's fields are these, and a field's text is most often the one the last node of this kind had)
    if (v === null) mix(3);
    else if (v === true) mix(7);
    else if (v === false) mix(8);
    else if (typeof v === 'string') { if (v === was[i]) mixN(wasH[i]); else { let h = strs.get(v); if (h === undefined) { if (strs.size > 60000) strs.clear(); strs.set(v, h = strHash(v)); } was[i] = v; wasH[i] = h; mixN(h); } }
    else val(v, 0, false);
  }
  if (n.isClusteredLightsNode === true) { mix(41); mix(n._lights?.length > 0 ? 1 : 0); mix(n.clusteredLights?.length > 0 ? 1 : 0); }
  if (vs !== null) noted.push(first ? sh.short[+n.assignable] : sh, vs);
}
// the material being built: its switches as three's own key reads them (a number is on or off: its amount is a uniform)
const ENUMS = new Set(['side', 'blending', 'combine', 'normalMapType', 'shadowSide', 'depthFunc', 'alphaHash', 'precision']);
const MAT_SKIP = /^(is[A-Z])|^(visible|version|uuid|id|name|opacity|userData|iridescenceThicknessRange|gsGpuKey|_listeners)$/;
function mat(m, pool) {
  mix(50); if (!m) return;
  mixS(m.type || '');
  for (const k in m) {
    if (MAT_SKIP.test(k)) continue;
    // A pool's colour pass reads emissive intensity as a uniform. Its shadow uses a separate material.
    const v = pool && k === 'shadowSide' ? null : pool && k === 'emissiveIntensity' ? 1 : m[k], ty = typeof v; mixS(k);
    if (ty === 'number') { if (ENUMS.has(k)) num(v); else mix(v !== 0 ? 1 : 0); }
    else if (v !== null && ty === 'object' && v.isNode !== true && v.isTexture !== true && !Array.isArray(v)) mix(22);   // (a colour, a vector: a uniform)
    else val(v, 0, false);
  }
}
function drawn(b) {
  const o = b.object, g = b.geometry, r = b.renderer, c = b.camera;
  mix(60);
  if (o) {
    mixS(o.type || ''); mix(o.receiveShadow ? 1 : 0); mix(o.count > 1 ? 1 : 0);
    mix(o.isSkinnedMesh ? 1 : 0); mix(o.skeleton ? o.skeleton.bones.length | 0 : -1);
    mix(o.isInstancedMesh ? 1 : 0); if (o.isInstancedMesh) { mix(o.instanceMatrix ? o.instanceMatrix.isStorageInstancedBufferAttribute ? 2 : 1 : 0); mix(o.instanceColor ? o.instanceColor.isStorageInstancedBufferAttribute ? 2 : 1 : 0); mix(o.morphTexture ? 1 : 0); }
    mix(o.isBatchedMesh ? 1 : 0); if (o.isBatchedMesh) mix(o._colorsTexture ? 1 : 0);
    mix(o.isSprite ? 1 : 0); mix(o.isPoints ? 1 : 0); mix(o.isLine ? 1 : 0);
  }
  mix(61);
  if (g && g.attributes) {
    const names = Object.keys(g.attributes).sort();
    for (const n of names) { mixS(n); attr(g.attributes[n]); }
    const morph = g.morphAttributes ? Object.keys(g.morphAttributes).sort() : [];
    for (const n of morph) { mixS(n); mix(g.morphAttributes[n].length | 0); }
    mix(g.morphTargetsRelative ? 1 : 0);
  }
  mix(62);
  // what is being drawn into, and how the renderer is set for it
  const rt = r.getRenderTarget?.() || null;
  if (rt) { mix(rt.textures.length | 0); for (const t of rt.textures) { num(t.format); num(t.type); mixS(t.colorSpace || ''); } mix(rt.samples | 0); mix(rt.depthBuffer ? 1 : 0); mix(rt.stencilBuffer ? 1 : 0); mix(rt.depthTexture ? 1 : 0); mix(rt.isCubeRenderTarget ? 1 : 0); mix(rt.multiview ? 1 : 0); }
  else mix(-1);
  const mrt = r.getMRT?.() || null; if (mrt) val(mrt, 0, false); else mix(-2);
  num(r.toneMapping ?? -1); mixS(String(r.outputColorSpace ?? '')); num(r.currentToneMapping ?? -1); mixS(String(r.currentColorSpace ?? '')); mix(r.samples | 0); mix(r.currentSamples | 0);
  mix(r.shadowMap?.enabled ? 1 : 0); num(r.shadowMap?.type ?? -1);
  mix(63);
  if (c) { mix(c.isOrthographicCamera ? 1 : 0); mix(c.isArrayCamera ? c.cameras.length | 0 : -1); mix(c.reversedDepth ? 1 : 0); num(c.coordinateSystem ?? -1); }
  const cc = b.clippingContext;
  mix(64); if (cc) { mix(cc.planes?.length | 0); mix(cc.unionPlanes?.length | 0); mix(cc.intersectionPlanes?.length | 0); mix(cc.clipIntersection ? 1 : 0); mix(cc.shadowPass ? 1 : 0); }
  mix(b.scene?.overrideMaterial ? 1 : 0);
}
// The values with no name in a block that many shaders share (a light's colour, a shadow's bias: the 'render' group):
// three lays the block out by its nodes' ids between those (gpu.js sameText puts the names first, then what a value
// of three's reads: gsKey), and a text is written with that layout. An id is a count of the nodes made so far in this
// run, so which of two lights was met first decides it: the ORDER of their ids, between values of one key, is in the
// fingerprint (never the ids), and each order has its own text.
let block = null;
const inBlock = n => n.isTextureNode !== true && !n.name && n.groupNode != null && n.groupNode.shared === true;
/** gpu.js sameText: two unnamed values of a shared block, in the order the block is laid out (after their kind). */
export const byKey = (x, y) => { const a = x.gsKey || '', b = y.gsKey || ''; return a !== b ? a < b ? -1 : 1 : x.id - y.id; };
function blockOrder() {
  const B = block; block = null;
  mix(77); mix(B.length);
  if (B.length > 1) { const by = B.map((n, i) => i).sort((a, b) => byKey(B[a], B[b])); for (let i = 0; i < by.length; i++) mix(by[i]); }
}
/**
 * The fingerprint of a build as it stands (its parts made so far), and the nodes three would update each frame
 * if the build ended here: [fingerprint, updates, before, after].
 */
function print(b, note = false) {
  const t0 = performance.now(), shot0 = noted = note ? [] : null;
  H[0] = 0x2545f491; H[1] = 0x9e3779b9;
  list = new Map(); extra = new Map(); pending = []; utils = b.renderer?.backend?.utils || null;
  const tr = TEXTS.trace; if (tr) tr('build', b);
  mixS(b.renderer?.gsTexts || base); mixS(String(TEXTS.also() || '')); if (tr) tr('base and kit settings');
  let i = 0; for (const n of b.nodes) list.set(n, i++);
  // props-merge.js needs a distinct builder and bindings per pool. Only its
  // shader text can be replayed across pools. In r187 WGSLNodeBuilder emits
  // runtime-sized arrays for storage buffers, so positive capacities of the
  // read-only lists produce identical code. Zero changes how three keys nodes.
  const pool = TEXTS.poolTexts && b.object?.userData?.gsMerged === true && b.material?.type === 'MeshStandardMaterial' &&
    b.material.positionNode?.isNode && typeof b.material.setupPosition === 'function' &&
    b.material !== b.scene?.overrideMaterial && /\|gsMerged\d+(?:\|gsair)?$/.test(b.material.customProgramCacheKey?.());
  mat(b.material, pool); if (tr) tr('material'); drawn(b); if (tr) tr('drawn');
  mix(70); val(b.context, 0, false); if (tr) tr('context');
  mix(71); val(b.lightsNode, 0, false); val(b.environmentNode, 0, false); val(b.fogNode, 0, false); if (tr) tr('lights, sky, fog');
  mix(72); const fl = b.flowNodes; if (fl) { val(fl.vertex, 0, false); val(fl.fragment, 0, false); }
  mix(73); mix(list.size);
  const upd = [], before = [], after = [];
  block = [];
  for (const n of b.nodes) { node(n, pool); if (tr) tr('node', n); if (n.updateType !== 'none') upd.push(n); if (n.isUniformNode === true && inBlock(n)) block.push(n); }
  noted = null;
  for (let k = 0; k < pending.length; k++) { const n = pending[k]; node(n, pool); if (tr) tr('node', n); if (n.isUniformNode === true && inBlock(n)) block.push(n); }
  mix(74); mix(pending.length); blockOrder(); if (tr) tr('order in shared blocks');
  for (const n of b.sequentialNodes) { if (n.updateBeforeType !== 'none') before.push(n); if (n.updateAfterType !== 'none') after.push(n); }
  mix(b.objectSpecific ? 1 : 0); mix(b.hardwareClipping ? 1 : 0);
  const fp = (H[0] >>> 0).toString(36) + '.' + (H[1] >>> 0).toString(36) + '.' + list.size.toString(36);
  TEXT_STATS.read += list.size + pending.length;
  if (tr) tr('end', fp);
  list = extra = pending = null;
  TEXT_STATS.printMs += performance.now() - t0;
  return [fp, upd, before, after, shot0];
}
/**
 * The same at the later stop, after three has checked the parts: the first fingerprint, the nodes that have
 * joined since (each with what it leads to), and what three has registered so far. (Not every node again: what
 * the checking does to a node follows from the parts the first fingerprint holds.)
 */
function printMore(b, T) {
  const t0 = performance.now();
  H[0] = 0x2545f491; H[1] = 0x9e3779b9;
  list = new Map(); extra = new Map(); pending = []; utils = b.renderer?.backend?.utils || null;
  mixS(T.fp1); mix(75);
  const upd = [], before = [], after = [];
  block = [];
  let i = 0; for (const n of b.nodes) { list.set(n, i++); if (n.updateType !== 'none') upd.push(n); if (n.isUniformNode === true && inBlock(n)) block.push(n); }
  let late = false;   // (a node made since the first stop that takes a slot, or a slot one has taken already: a replay from the first stop is out)
  i = 0; if (list.size > T.n1) for (const n of b.nodes) if (i++ >= T.n1) { node(n); if (n.isInputNode === true && n.isConstNode !== true || n.isBufferAttributeNode === true) late = true; }
  for (let k = 0; k < pending.length; k++) { const n = pending[k]; node(n); if (n.isUniformNode === true && inBlock(n)) block.push(n); }
  mix(76); mix(pending.length); blockOrder();
  for (const g of T.regs) { const at = g[1] ? list.get(g[1]) ?? -1 : -2; if (at >= T.n1 || at === -1) late = true; mixS(g[0]); mix(at); mixS(String(g[2])); mixS(String(g[3])); mixS(String(g[4])); mixS(String(g[5])); }
  for (const n of b.sequentialNodes) { if (n.updateBeforeType !== 'none') before.push(n); if (n.updateAfterType !== 'none') after.push(n); }
  mix(b.objectSpecific ? 1 : 0); mix(b.hardwareClipping ? 1 : 0);
  const fp = (H[0] >>> 0).toString(36) + '.' + (H[1] >>> 0).toString(36) + '.' + list.size.toString(36);
  TEXT_STATS.read += list.size - T.n1 + pending.length;
  list = extra = pending = null;
  TEXT_STATS.printMs += performance.now() - t0;
  return [fp, upd, before, after, late];
}

/* ---------- a build ---------- */
const same = (a, b) => { if (a.length !== b.length) return false; for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false; return true; };
const active = () => TEXTS.on && !TEXT_STATS.off && !!P;
function start(b) {
  // (only the renderers keepTexts was given: the Next Gen one. The Classic Console renderer shares three's builder but
  // has other settings and a few small shaders, and builds as three does)
  if (!active() || b.material === null || b.material === undefined || b.gsT || typeof b.renderer?.gsTexts !== 'string') return null;
  TEXT_STATS.builds++;
  return b.gsT = { s: 0, fp1: '', fp2: '', n1: 0, n2: 0, snap1: null, snap2: null, flags1: 0, flags2: 0, shot1: null, shot2: null, want: null, regs: [], cut: 0, hit: null, nodes: null, check: null, done: false };
}
const flagsOf = b => (b.objectSpecific ? 1 : 0) | (b.hardwareClipping ? 2 : 0) | (b.transforms && b.transforms.length ? 4 : 0);
// the slots a built shader ended with: each group, each thing bound in it (its kind, which stages see it, how it is
// read), and a block's members in order. A replay must end with the same, or the kept text would read other slots.
// (A block many shaders share is ONE object, whoever built it first in this run, with that shader's names for its
// members: the names and the order this shader's text is written with are in the builder's own group.)
function slots(b) {
  let s = '';
  for (const g of b.getBindings()) {
    s += '|' + g.name + ':';
    for (const x of g.bindings) {
      if (x.isNodeUniformsGroup) { s += 'G' + x.visibility + '('; for (const u of (b.uniformGroups?.[g.name] || x).uniforms) s += u.name + ' ' + (u.nodeUniform?.type || '') + ','; s += ')'; }
      else s += (x.isSampler ? 'S' : x.isSampledCubeTexture ? 'C' : x.isSampledTexture3D ? 'D' : x.isSampledTexture ? 'T' : x.isStorageBuffer ? 'B' : x.isUniformBuffer ? 'U' : '?') + x.visibility + ':' + (x.access || '') + (x.store ? 's' : '') + ',';
    }
  }
  return s;
}
// Every node's own fields as they stand at a stop, and what has changed on them by the build's end: [place, field,
// value] for each plain value set since, or null when something was set that cannot be kept (a node, a function,
// a plain object) or a field has gone. Not counted, because a frame sets them again before it reads them (and a
// build in steps lets frames go by): an input's value, a link to a thing of the scene (ModelNode.object3d is
// whichever mesh was drawn last; a lights node's list is the frame's lights), and a link to an object swapped
// for another of its class. Nor three's own book-keeping (SKIP), nor PASSING.
const PASSING = new Set(['_currentNode']);   // (StackNode: the node being built, left behind when a line of the stack is skipped; read only while the stack is built)
const ofScene = v => v.isObject3D === true || v.isMaterial === true || v.isBufferGeometry === true || v.isSkeleton === true;
function shot(b) {
  const t0 = performance.now(), out = [];
  for (const n of b.nodes) { const ks = Object.keys(n), read = fields(ks), vs = new Array(read.length); for (let i = 0; i < read.length; i++) vs[i] = n[read[i]]; out.push({ ks, read }, vs); }
  TEXT_STATS.keepMs += performance.now() - t0;
  return out;
}
const NONE = {};
// In r187 AnalyticLightNode.setup picks one of two prebuilt graphs and
// DirectionalLightNode.setupDirect captures that choice. A second material's
// setup may switch the shared pointer during a yield. Both graphs and this
// material's choice stay in the fingerprint. Never replay the other choice.
function switchedSun(nd, sh, before, old, value) {
  if (!TEXTS.liveLights || !nd.isAnalyticLightNode || nd.type !== 'DirectionalLightNode' ||
      nd.updateType !== 'frame' || !nd.light?.isDirectionalLight || !nd.light.castShadow) return false;
  const base = nd.baseColorNode, shade = nd.shadowColorNode;
  return base?.isNode && shade?.isNode && before[sh.read.indexOf('baseColorNode')] === base &&
    before[sh.read.indexOf('shadowColorNode')] === shade &&
    (old === base && value === shade || old === shade && value === base);
}
function left(b, snap, n) {
  const out = []; let i = 0;
  for (const nd of b.nodes) {
    if (i >= n) break;
    let sh = snap[2 * i], vs0 = snap[2 * i + 1];
    const all = Object.keys(nd), fixed = same(sh.ks, all);
    // If any part of the prefix or key list changed, compare the full snapshot.
    if (sh.full && (!fixed || !ordinary(nd) || nd.assignable !== sh.assignable)) { vs0 = sh.prefix.concat(vs0); sh = sh.full; }
    const ks = fixed ? sh.read : fields(all);
    if (!fixed && sh.ks.some(k => !all.includes(k))) return (unfitWhy = (nd.type || 'node') + ' lost a field', null);
    const live = nd.isInputNode === true && nd.isConstNode !== true || nd.isBufferAttributeNode === true;
    for (let j = 0; j < ks.length; j++) {
      const k = ks[j], v = nd[k], q = fixed ? j : sh.read.indexOf(k), old = q < 0 ? NONE : vs0[q];
      if (v === old || PASSING.has(k) || live && LIVE.has(k)) continue;
      if (k === 'colorNode' && switchedSun(nd, sh, vs0, old, v)) continue;
      const t = typeof v;
      if (v === null || t === 'boolean' || t === 'string' || t === 'number' && Number.isFinite(v)) { out.push([i, k, v]); continue; }
      if (t === 'number' && old !== old && v !== v) continue;   // (not a number, as before)
      if (t === 'object' && v.isNode !== true) {
        if (ofScene(v) || Array.isArray(v) && v.every(x => x !== null && typeof x === 'object' && ofScene(x))) continue;
        if (old !== null && typeof old === 'object' && old.isNode !== true && !Array.isArray(v) && Object.getPrototypeOf(v) === Object.getPrototypeOf(old) && Object.getPrototypeOf(v) !== Object.prototype) continue;
      }
      return (unfitWhy = (nd.type || nd.constructor?.name || 'node') + '.' + k + ' was given ' + (v?.isNode ? 'a node' : t === 'object' ? v?.constructor?.name || 'an object' : t), null);
    }
    i++;
  }
  return out;
}
let unfitWhy = '';
// the build has reached a stop: a kept text for it is used (STOP is thrown through three's build), or it goes on
function trap(b, T, st) {
  const [fp, upd, before, after, more] = st === 'analyze' ? print(b, TEXT_STATS.misses >= TEXT_STATS.hits) : printMore(b, T), snap = [upd, before, after];
  if (st === 'analyze') {
    T.s = 1; T.fp1 = fp; T.n1 = b.nodes.size; T.snap1 = snap; T.flags1 = flagsOf(b);
    const rec = mem.get(fp);
    if (rec) { if (rec.at === 1) use(b, T, rec); else T.want = rec; }
    T.shot1 = more || (T.want ? null : shot(b));   // (three goes on with this build: what it leaves on the nodes from here is noted at its end)
  } else {
    T.s = 2; T.fp2 = fp; T.n2 = b.nodes.size; T.snap2 = snap; T.flags2 = flagsOf(b); T.cut = T.regs.length;
    const rec = T.want; T.want = null;
    if (rec && rec.p2 === fp) use(b, T, rec);
    if (more || T.shot1 === null || T.flags2 !== T.flags1 || !same(T.snap1[0], upd) || !same(T.snap1[1], before) || !same(T.snap1[2], after)) T.shot2 = shot(b);   // (only when a replay from the first stop is already out)
  }
}
function use(b, T, rec) {
  // (met: in every game read in that holds it, and the game in front holds it from now on)
  for (const x of games.values()) { const e = x.recs.get(T.fp1); if (e) e.miss = 0; }
  const G = front; if (G && !G.recs.has(T.fp1)) { G.recs.set(T.fp1, { rec, miss: 0 }); G.dirty = true; } else if (!G) orphan(T.fp1, rec);
  if (TEXTS.verify || TEXTS.audit > 0 && (rec.k + salt) % TEXTS.audit === 0) { T.check = rec; return; }   // (written again, and compared at its end)
  // nothing of the builder is touched unless the record fits it
  if (b.nodes.size !== rec.n) return;
  const nodes = [...b.nodes];
  for (const g of rec.reg) if (g[1] >= 0 && (!nodes[g[1]] || nodes[g[1]].type !== g[6])) return;
  for (const g of rec.set) if (!nodes[g[0]]) return;
  T.hit = rec; T.nodes = nodes;
  throw STOP;
}
// three's build was stopped for a kept text: the registrations it would have made, then the text
const GIVEN = ['scene', 'material', 'camera', 'lightsNode', 'environmentNode', 'fogNode', 'clippingContext'];   // (NodeManager._createNodeBuilder)
function finish(b, T, c) {
  const rec = T.hit, nodes = T.nodes, t0 = performance.now();
  try {
    c.sbs.call(b, null); b.setShaderStage(null);
    for (const g of rec.set) nodes[g[0]][g[1]] = g[2];
    for (const g of rec.reg) {
      b.shaderStage = g[5];
      if (g[0] === 'u') { const u = c.guf.call(b, nodes[g[1]], g[2], g[3], g[4]); if (u.name !== g[4]) throw new Error('a uniform took another name: ' + u.name + ' for ' + g[4]); }
      else if (g[0] === 'a') c.ga.call(b, g[4], g[2]);
      else c.gbf.call(b, nodes[g[1]], g[2], g[4]);
    }
    b.shaderStage = null;
    b.sortBindingGroups();
    const g = slots(b); if (g !== rec.g) { let i = 0; while (g[i] === rec.g[i]) i++; throw new Error('its slots came out another way: ' + g.slice(Math.max(0, i - 60), i + 60) + ' for ' + String(rec.g).slice(Math.max(0, i - 60), i + 60)); }
    b.vertexShader = rec.v; b.fragmentShader = rec.f;
    b.buildUpdateNodes();
    if (TEXTS.spoil > 0 && --TEXTS.spoil === 0) throw new Error('spoiled for a test');
  } catch (e) {
    // the store goes off, and this build is three's own after all: the half-made builder is made new in place (three
    // holds on to it), with what three's node manager gave it
    poison('a kept text could not be put back: ' + (e?.message || e));
    const f = new b.constructor(b.object, b.renderer), had = GIVEN.map(k => b[k]);
    for (const k of Object.keys(b)) delete b[k];
    Object.assign(b, f); GIVEN.forEach((k, i) => { if (had[i] !== undefined) b[k] = had[i]; }); if (b.context) b.context.material = b.material;
    T.done = true; T.nodes = T.hit = null; b.gsT = T; TEXT_STATS.again++;
    return null;
  }
  T.done = true; T.nodes = null; TEXT_STATS.hits++; if (rec.at === 1) TEXT_STATS.early++;
  TEXT_STATS.backMs += performance.now() - t0;
  if (TEXTS.log) TEXTS.log(b, T, rec);
  return b;
}
// Name the first differing field without logging its value. A frame between
// stages can mutate a shared node, even when both programs are identical.
function changedField(b, old, next) {
  let i = 0;
  while (i < old.length && i < next.length && same(old[i], next[i])) i++;
  const field = old.length > next.length ? old[i] : next[i];
  return field ? ' (' + ([...b.nodes][field[0]]?.type || 'node') + '.' + field[1] + ')' : '';
}
// a build three wrote itself has ended: kept, if a replay of it would give three the same
function end(b, T) {
  T.done = true;
  if (T.s < 2 || typeof b.vertexShader !== 'string' || typeof b.fragmentShader !== 'string') return;
  const idx = new Map(); let i = 0; for (const n of b.nodes) idx.set(n, i++);
  const final = [b.updateNodes, b.updateBeforeNodes, b.updateAfterNodes], flags = flagsOf(b);
  let set = null, why = '';
  const t0 = performance.now();
  const fit = (from, n, snap, fl, shot0) => {
    if (fl !== flags || flags & 4) return (why = 'a switch of the build changed', null);
    for (let k = 0; k < 3; k++) if (!same(snap[k], final[k])) return (why = 'a node began to be updated', null);
    const reg = [];
    for (let k = from; k < T.regs.length; k++) { const g = T.regs[k], at = g[1] ? idx.get(g[1]) : -1; if (g[1] && !(at < n)) return (why = 'a slot for a node made later: ' + (g[1].type || ''), null); reg.push([g[0], at, g[2], g[3], g[4], g[5], g[1] ? g[1].type : '']); }
    if (!shot0) return (why = 'not noted at that stop', null);
    if (!(set = left(b, shot0, n))) return (why = unfitWhy, null);
    return reg;
  };
  let rec = null, reg = fit(0, T.n1, T.snap1, T.flags1, T.shot1);
  if (reg) rec = { at: 1, p2: '', n: T.n1, reg, set };
  else { const first = why; if ((reg = fit(T.cut, T.n2, T.snap2, T.flags2, T.shot2))) rec = { at: 2, p2: T.fp2, n: T.n2, reg, set }; else if (!T.shot2) why = first; }
  T.shot1 = T.shot2 = null;
  if (rec) rec.g = slots(b);
  else if (TEXT_STATS.unfits.length < 60 && !TEXT_STATS.unfits.includes(why)) TEXT_STATS.unfits.push(why);
  TEXT_STATS.keepMs += performance.now() - t0;
  if (TEXTS.log) TEXTS.log(b, T, null, rec);
  const old = T.check;
  if (old) {
    // a kept text written again: it must be the same text, registered the same way
    TEXT_STATS.audits++;
    const problem = !rec ? 'no longer fits a replay (' + why + ')' :
      old.v !== b.vertexShader ? 'the vertex text differs' : old.f !== b.fragmentShader ? 'the fragment text differs' :
      old.at !== rec.at || old.n !== rec.n || old.g !== rec.g || JSON.stringify(old.reg) !== JSON.stringify(rec.reg) ? 'what it registers differs' :
      JSON.stringify(old.set) !== JSON.stringify(rec.set) ? 'what it leaves on its nodes differs' + changedField(b, old.set, rec.set) : '';
    if (problem) {
      TEXT_STATS.wrong++; if (TEXT_STATS.why.length < 40) TEXT_STATS.why.push(`${b.material?.name || b.material?.type || '?'} on ${b.object?.name || b.object?.type || '?'}: ${problem}`);
      if (!TEXTS.verify) poison('a kept text was not what three writes now (' + problem + ')');
    }
    return;
  }
  TEXT_STATS.misses++;
  if (!rec) { TEXT_STATS.unfit++; return; }
  rec.v = b.vertexShader; rec.f = b.fragmentShader; rec.k = strHash(T.fp1) % 9973;
  mem.set(T.fp1, rec); TEXT_STATS.kept++;
  const G = front; if (G) { G.recs.set(T.fp1, { rec, miss: 0 }); G.dirty = true; } else orphan(T.fp1, rec);
}
// built with no game in front yet (the first card of a start, a Classic Console game, builds as it is made): the game
// put in front next takes them
let orphans = new Map();
function orphan(fp, rec) { if (orphans.size < TEXTS.MOST) orphans.set(fp, rec); }

/**
 * gpu.js: the WebGPU renderer, once made (and the new one after a loss). W: three's WebGPU build.
 * From here on three's WGSL builds are fingerprinted, kept and found again.
 */
export function keepTexts(r, W) {
  const proto = W?.WGSLNodeBuilder?.prototype, dev = r?.backend?.device;
  if (!proto || !dev) return;
  if (String(W.REVISION) !== TEXTS.proved) { TEXT_STATS.off ||= `three.js ${W.REVISION}: proved on ${TEXTS.proved}`; return; }
  if (!TEXTS.code) { TEXT_STATS.off ||= 'no code version (not a build)'; return; }
  let f = []; try { f = [...dev.features].sort(); } catch (e) { /* none */ }
  const L = dev.limits || {};
  base = [V, TEXTS.code, W.REVISION, f.join(','), L.maxSampledTexturesPerShaderStage, L.maxColorAttachmentBytesPerSample, L.maxStorageBufferBindingSize > 134217728 ? 1 : 0, r.reversedDepthBuffer ? 1 : 0, r.logarithmicDepthBuffer ? 1 : 0, r.coordinateSystem, r.backend.compatibilityMode ? 1 : 0, r.gsHdr ? 1 : 0, r.gsPixelBytes | 0, typeof navigator !== 'undefined' && navigator.gpu?.getPreferredCanvasFormat?.() || ''].join('|'); r.gsTexts = base;
  try { dev.addEventListener('uncapturederror', e => { if (TEXT_STATS.hits > 0 && e?.error && (typeof GPUValidationError === 'undefined' || e.error instanceof GPUValidationError)) poison('the graphics chip refused a shader: ' + String(e.error.message || '').slice(0, 160)); }); } catch (e) { /* no events: the other guards stand */ }
  if (!proto.gsTexts) {
    const c = { build: proto.build, buildAsync: proto.buildAsync, sbs: proto.setBuildStage, guf: proto.getUniformFromNode, ga: proto.getAttribute, gbf: proto.getBufferAttributeFromNode };
    if (Object.values(c).some(x => typeof x !== 'function')) { TEXT_STATS.off ||= 'three\'s builder is not as proved'; return; }
    proto.gsTexts = c;
    // (TEXT_STATS.ms: the main thread's time in three's builds, kept text or not; a build in steps is timed without its pauses)
    proto.build = function () {
      const t0 = performance.now();
      try {
        const T = start(this); if (!T) return c.build.call(this);
        try { c.build.call(this); } catch (e) { if (e !== STOP) { T.done = true; throw e; } return finish(this, T, c) || c.build.call(this); }
        end(this, T); return this;
      } finally { TEXT_STATS.ms += performance.now() - t0; }
    };
    proto.buildAsync = async function (y, ...a) {
      const t0 = performance.now(); let away = 0;
      const give = typeof y === 'function' ? async () => { const t = performance.now(); try { return await y(); } finally { away += performance.now() - t; } } : y;
      try {
        const T = start(this); if (!T) return await c.buildAsync.call(this, give, ...a);
        try { await c.buildAsync.call(this, give, ...a); } catch (e) { if (e !== STOP) { T.done = true; throw e; } return finish(this, T, c) || await c.buildAsync.call(this, give, ...a); }
        end(this, T); return this;
      } finally { TEXT_STATS.ms += performance.now() - t0 - away; }
    };
    // (three's build sets each stage with nothing being built at that moment: a stage set from inside a node's own build is not a stop)
    proto.setBuildStage = function (st) {
      const T = this.gsT;
      if (T && !T.done && this.chaining.length === 0 && (st === 'analyze' && T.s === 0 || st === 'generate' && T.s === 1)) trap(this, T, st);
      return c.sbs.call(this, st);
    };
    proto.getUniformFromNode = function (n, type, stage, name = null) {
      const T = this.gsT; if (!T || T.done || T.s === 0) return c.guf.call(this, n, type, stage, name);
      const was = this.uniforms.index, u = c.guf.call(this, n, type, stage, name);
      if (this.uniforms.index !== was) T.regs.push(['u', n, type, stage ?? this.shaderStage, u.name, this.shaderStage]);
      return u;
    };
    proto.getAttribute = function (name, type) {
      const T = this.gsT; if (!T || T.done || T.s === 0) return c.ga.call(this, name, type);
      const was = this.attributes.length, a = c.ga.call(this, name, type);
      if (this.attributes.length !== was) T.regs.push(['a', null, type, null, name, this.shaderStage]);
      return a;
    };
    proto.getBufferAttributeFromNode = function (n, type, name = null) {
      const T = this.gsT; if (!T || T.done || T.s === 0) return c.gbf.call(this, n, type, name);
      const was = this.bufferAttributes.length, a = c.gbf.call(this, n, type, name);
      if (this.bufferAttributes.length !== was) T.regs.push(['b', n, type, null, a.name, this.shaderStage]);
      return a;
    };
  }
  P = proto; readyGo();
}

/* ---------- kept on this phone ---------- */
let dbp = null, offRead = null;
const open = () => dbp ||= new Promise(res => {
  try { const rq = indexedDB.open(DB, V); rq.onupgradeneeded = () => rq.result.createObjectStore(STORE); rq.onsuccess = () => res(rq.result); rq.onerror = () => res(null); }
  catch (e) { res(null); }
});
const tx = (db, mode, fn) => new Promise(res => { try { const t = db.transaction(STORE, mode), s = t.objectStore(STORE), r = fn(s); t.oncomplete = () => res(r?.result); t.onerror = t.onabort = () => res(null); } catch (e) { res(null); } });
// off on this phone until the next update, and every kept text gone
function poison(why) {
  if (TEXT_STATS.off) return;
  TEXT_STATS.off = why; mem.clear(); for (const G of games.values()) { G.recs.clear(); G.dirty = false; }
  console.warn('Kept shader text is off until the next update: ' + why);
  open().then(db => db && tx(db, 'readwrite', s => { s.clear(); s.put({ code: TEXTS.code, why, t: Date.now() }, OFF); }));
}
const wasOff = () => offRead ||= (async () => { const db = await open(), e = db && await tx(db, 'readonly', s => s.get(OFF)); if (e && e.code === TEXTS.code) TEXT_STATS.off ||= 'off on this phone until the next update: ' + e.why; })();
function row(id) { let G = games.get(id); if (!G) games.set(id, G = { id, recs: new Map(), loaded: false, dirty: false, loading: null }); return G; }
function load(G) {
  return G.loading ||= (async () => {
    // (the row is read and unpacked while the graphics device is still being made: a small game's first shaders are
    // built within a frame or two of it, and a row read only after that was too late for them)
    const read = (async () => { if (!TEXTS.on || typeof indexedDB === 'undefined') return null; const db = await open(), e = db && await tx(db, 'readonly', s => s.get(G.id)); if (!e || e.v !== V) return null; const text = await readGzipText(e.data), noted = hitchNote('shader texts read (' + G.id + ')'), got = JSON.parse(text); noted(); return [e.base, got]; })().catch(() => null);
    await Promise.all([ready, wasOff()]);
    const e = await read;
    G.loaded = true;
    if (!active()) return;
    try {
      if (!e || e[0] !== base || TEXT_STATS.off) return;
      const got = e[1];
      for (const [fp, r] of got.recs || []) {
        if (G.recs.has(fp)) continue;
        const rec = mem.get(fp) || { at: r.at, p2: r.p2 || '', n: r.n, reg: r.reg, set: r.set, g: r.g, v: got.texts[r.v], f: got.texts[r.f], k: r.k | 0 };
        if (typeof rec.v !== 'string' || typeof rec.f !== 'string' || !Array.isArray(rec.reg) || !Array.isArray(rec.set)) continue;
        if (!mem.has(fp)) mem.set(fp, rec);
        G.recs.set(fp, { rec, miss: (r.miss | 0) + 1 });   // (not met again until a build finds it: use())
      }
    } catch (err) { /* unreadable: started again */ }
  })();
}
function save(G, now = false) {
  if (!G.dirty || TEXT_STATS.off) return;
  G.dirty = false;
  const job = (async () => {
    // (written when the feed is still: the texts are megabytes turned into one string on the main thread; PIPES.quiet)
    if (!now) { let q = null; try { q = TEXTS.quiet(); } catch (_) { /* now */ } if (q) await q; }
    await load(G);
    if (TEXT_STATS.off) return;
    let all = [...G.recs].filter(e => e[1].miss <= TEXTS.MISS);
    if (all.length > TEXTS.MOST) all = all.sort((a, b) => a[1].miss - b[1].miss).slice(0, TEXTS.MOST);
    for (const [fp] of G.recs) if (!all.some(e => e[0] === fp)) G.recs.delete(fp);
    const texts = [], at = new Map(), ix = s => { let i = at.get(s); if (i === undefined) { at.set(s, i = texts.length); texts.push(s); } return i; };
    const recs = all.map(([fp, e]) => [fp, { at: e.rec.at, p2: e.rec.p2, n: e.rec.n, reg: e.rec.reg, set: e.rec.set, g: e.rec.g, v: ix(e.rec.v), f: ix(e.rec.f), k: e.rec.k, miss: e.miss }]);
    const noted = hitchNote('shader texts written (' + G.id + ')'), text = JSON.stringify({ texts, recs }); noted();
    const data = await gzipText(text);
    const db = await open(); if (!db) return;
    await tx(db, 'readwrite', s => recs.length ? s.put({ v: V, base, t: Date.now(), n: recs.length, data }, G.id) : s.delete(G.id));
    TEXT_STATS.saves++;
    const rows = []; await tx(db, 'readonly', s => { const c = s.openCursor(); c.onsuccess = () => { const x = c.result; if (!x) return; if (x.key !== OFF) rows.push([x.key, x.value.t || 0]); x.continue(); }; return c; });
    if (rows.length > TEXTS.KEEP) { rows.sort((a, b) => b[1] - a[1]); await tx(db, 'readwrite', s => { for (const [k] of rows.slice(TEXTS.KEEP)) s.delete(k); }); }
  })().catch(() => {}).finally(() => saving.delete(job));
  saving.add(job);
}

/** pipes.js: a card of this game is the one on screen: its kept texts are read in, and what is built from now on is its. */
export function openTexts(id) {
  if (!TEXTS.on || typeof indexedDB === 'undefined') return;
  const G = front = row(String(id)); load(G);
  if (orphans.size) { for (const [fp, rec] of orphans) if (!G.recs.has(fp)) G.recs.set(fp, { rec, miss: 0 }); G.dirty = true; orphans = new Map(); }
  // (the texts of the games before the last two are let go of: they are read again when their card comes back)
  if (games.size > 2) for (const [k, x] of games) { if (games.size <= 2) break; if (x === G) continue; save(x); if (!x.dirty) { games.delete(k); for (const [fp, e] of x.recs) { let held = false; for (const y of games.values()) if (y.recs.has(fp)) { held = true; break; } if (!held && mem.get(fp) === e.rec) mem.delete(fp); } } }
}
/** The app: a game whose shaders may be built soon (its card is on screen, or a Classic Console card made in the
 * feed) is read in now, without being put in front: what is built from here on is still the front game's. */
export function peekTexts(id) { if (TEXTS.on && typeof indexedDB !== 'undefined') load(row(String(id))); }
/** pipes.js: a round has ended, a card has gone, or the app is being put away: what is new is written down. */
export function saveTexts(now = false) { for (const G of games.values()) save(G, now); return Promise.all([...saving]); }
/** Tests: wait for the game's kept texts to be read in. */
export const textsRead = id => load(row(String(id)));
/** Tests: every kept text forgotten, here and on the phone (and the store on again). */
export async function forgetTexts() { mem.clear(); games.clear(); orphans = new Map(); front = null; TEXT_STATS.off = ''; offRead = null; const db = await open(); if (db) await tx(db, 'readwrite', s => s.clear()); }
/** What is kept now (tests, the frame lab). */
export function textStats() { return { ...TEXT_STATS, why: [...TEXT_STATS.why], unfits: [...TEXT_STATS.unfits], ms: Math.round(TEXT_STATS.ms), printMs: Math.round(TEXT_STATS.printMs), keepMs: Math.round(TEXT_STATS.keepMs), backMs: Math.round(TEXT_STATS.backMs), held: mem.size, front: front ? { id: front.id, kept: front.recs.size, loaded: front.loaded } : null }; }
/** Tests: the fingerprint parts, for the kit test. */
export const _t = { print, printMore, strHash, word: () => H[0] };

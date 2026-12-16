// gs.models.human(options): a person to see up close, sculpted in code. The body, the clothes and the
// kit are soft shapes melted together (field.js, human-shapes.js): a torso, legs and sleeves drawn as
// slices the way a tailor cuts them, a head with a brow, cheekbones, a nose, lips, ears and eyelids,
// hands with fingers, then what they wear: a tunic with its collar, pockets, buttons and belt, trousers
// bloused into boots, a helmet or a cap, straps, pouches, a pack. Creases, collars and hat brims sit in
// soft shadow worked out from the shapes themselves, so nothing needs a texture file.
// One skinned mesh per person on the skeleton gs.poses uses (the same Rig poses, blends and foot
// planting), with three levels of detail (see(), lod) so a squad costs little far off and the one in
// the scope is whole.
// Sculpting takes a second or two for a new cut of clothes, so it happens in background workers while
// the app shows "Loading…" (the same way a big library loads: make people in make() or reset()), and
// each piece is saved on the phone, so the next launch has them at once. People in the same cut of
// clothes share their pieces whatever their colours; twin() makes another of the very same person for free.
// Kit use only: games reach it as gs.models.human.
import { cacheStore } from '../cache-store.js';
import { AdditiveBlending, MeshBasicMaterial, MeshPhysicalMaterial, Bone, BufferAttribute, BufferGeometry, ClampToEdgeWrapping, Color, DataTexture, Group, InterleavedBuffer, InterleavedBufferAttribute, LinearFilter, LinearMipmapLinearFilter, Matrix4, Mesh, Object3D, Quaternion, Raycaster, RGBAFormat, RepeatWrapping, SRGBColorSpace, Skeleton, SkinnedMesh, Sphere, UnsignedByteType, Vector3 } from 'three';
import { lumps } from './field.js';
import { CACHE_BYTES, cachePut } from '../cache-budget.js';
import { Capacitor } from '@capacitor/core';
import { pool, watchJob, watchStart } from '../jobs.js';
import { readPiece } from './cast-read.js';
import { splitHead } from './cast-cache.js';
import { castRetention } from './cast-retention.js';
import { fitStrands, strandDraw, strandIndex } from './strand-draw.js';
import { currentOwner, lifetime } from '../cleanup.js';
import { onMemory, memory } from '../memory.js';
import { webgpu, gpuPending, gpuMending, GPU_AT_PLAY, gpuPick } from '../gpu.js';
import { LOOSE } from './human-body.js';
import { thinReady, outside, LINE_F, LINE_M, BONES, PARENT, AT, BETWEEN, BULGE, PIVOT, HC, ARM, EYE, eyeOf, esOf, eyeRim, MOUTH, mouthHalf, lipLine, beardArea, faceBones, ss, bump, jobsFor, sculpt, mirrored, turned, handPlan, fingerBones, other, VERSION, hashOf, JACKETS } from './human-shapes.js';
import { KIN } from './human-fit.js';
import { streetFolk, streetWear, wearTargets } from './human-wardrobe.js';
import { gnmDraw, gnmMarks, gnmReady } from './human-gnm.js';
// GNM faces (look 'real'): every real face is one of GNM Head's, as they beat the sculpted ones beside real scans; gnm: false keeps the sculpted one
const GNM_ON = true;
import { material } from './materials.js';
import { Rig, LIFELIKE, Between, Bulge } from '../poses.js';
import { Manner } from '../manner.js';
import { Breath, Grime } from './human-life.js';
import { Idle } from './human-idle.js';
import { carried, hang } from './carried.js';
import { Looks } from './human-looks.js';
import { reach } from '../characters.js';
import { LiveFace, MOVES } from './human-face.js';
import { Act } from './human-act.js';
import { FACE, FACE_REAL, LINES, HAIR, IRIS, SEAM, CARD, faceUV, paintLook, COIL, paintShared } from './human-paint.js';
import { stripsOn, easeEdge } from './human-hair.js';
import { strandsOn, CURLS } from './human-strands.js';
import { pbr, HD } from '../hd3d.js';
import { StillLoading } from '../lazy.js';
import { loading as making } from '../slices.js';
import { sceneEdited, BODY_LAYER } from '../scene-list.js';
import { fadeable, fadeLevels } from '../lod-fade.js';
import { fur } from './fur.js';
import { slimShared, slim, counted, floatsOf, pickLists } from '../slim.js';
import { ready as bakeReady, seen as bakeSeen, atlasClear } from './bake-atlas.js';
import { speed } from '../speed.js';

const PI = Math.PI, abs = Math.abs;
const _fade = new Color();

// ---- which material each kind of surface is drawn with (a maker's own slots say theirs: { colour, as })
const AS = { skin: 'skin', lips: 'skin', lid: 'skin', lash: 'skin', lashes: 'lash', browhair: 'lash', beardhair: 'beard', beardgrey: 'beard', caruncle: 'eyes', mouth: 'hard', teeth: 'hard', tongue: 'hard', eyes: 'eyes', hair: 'hair', brow: 'skin', top: 'cloth', legs: 'cloth', kit: 'cloth', trim: 'cloth', tab: 'cloth', band: 'cloth', hatband: 'cloth', scarf: 'cloth', hat: 'cloth', glove: 'cloth', roll: 'cloth',
  plate: 'steel', rivet: 'steel', hide: 'leather', padding: 'cloth', belt: 'leather', boots: 'leather', strap: 'leather', pouch: 'leather', sole: 'leather', rubber: 'hard', lace: 'cloth', cord: 'cloth', jacket: 'cloth', holster: 'leather', helm: 'hard', visor: 'hard', wood: 'hard', flask: 'hard', case: 'hard', buckle: 'steel', button: 'steel', steel: 'steel', badge: 'steel' };
// (the palette's slots for the first four of human-wardrobe.js WEAR_PARTS: top, legs, jacket, feet; the fifth, the hair, is the slot 'hair')
const WEAR_SLOTS = ['top', 'legs', 'jacket', 'boots'];
const CLASSES = ['skin', 'eyes', 'cloth', 'leather', 'hard', 'steel', 'hair', 'lash', 'beard'];   // (what is in the mouth is 'hard': plain, with none of the skin's pores)

// ---- the grain's seams, worked out once for a piece and kept with it (and with its mirrored and turned copies, made once too)
// The grain of skin, cloth and leather is laid on by the way each point faces (0 from above, 1 from the side, 2 from the front).
// A close-level triangle whose corners have it laid on from different ways, or at different sizes (leather against cloth), would
// have it smeared right across it (a whole tile and more in a few millimetres: a line of blank triangles along every seam). Such
// a triangle takes the way it faces itself and the size of what it is made of, and a corner laid on otherwise gets a twin laid on
// that way: the same point in everything else, numbered after the piece's own points. Only what has a grain.
const LEATHER = CLASSES.indexOf('leather'), HAIRK = CLASSES.indexOf('hair'), EYESK = CLASSES.indexOf('eyes'), GRAIN = CLASSES.map(c => c === 'skin' || c === 'cloth' || c === 'leather'), TILES = k => k === LEATHER ? 60 : 64;   // (tiles a metre)
const seamsOf = new WeakMap(), copies = new WeakMap();
const copyOf = (p, tag, make) => { let c = copies.get(p); if (!c) copies.set(p, c = {}); return c[tag] ||= make(); };
/** ks: the class (CLASSES) of each of the piece's slots. Returns { lay (a point), I (the close level's triangles, twins in), n, src, way, size (a twin) }. */
function seams(p, ks) {
  const sig = ks.join(); let s = seamsOf.get(p); if (s?.sig === sig) return s;
  const n = p.n, N = p.N, P = p.P, I = p.I[0], slot = p.slot, lay = new Uint8Array(n), twin = new Int32Array(n * 6).fill(-1), src = [], way = [], size = []; let J = null;
  for (let i = 0; i < n; i++) { const ax = abs(N[i * 3]), ay = abs(N[i * 3 + 1]), az = abs(N[i * 3 + 2]); lay[i] = ay >= ax && ay >= az ? 0 : ax >= az ? 1 : 2; }
  for (let t = 0; t < I.length; t += 3) {
    const a = I[t], b = I[t + 1], c = I[t + 2], ka = ks[slot[a]], kb = ks[slot[b]], kc = ks[slot[c]], of = kb === kc ? kb : ka; if (!GRAIN[of]) continue;
    const sc = TILES(of); let k = lay[a];
    if (k !== lay[b] || k !== lay[c]) {
      const ux = P[b * 3] - P[a * 3], uy = P[b * 3 + 1] - P[a * 3 + 1], uz = P[b * 3 + 2] - P[a * 3 + 2], vx = P[c * 3] - P[a * 3], vy = P[c * 3 + 1] - P[a * 3 + 1], vz = P[c * 3 + 2] - P[a * 3 + 2];
      const fx = abs(uy * vz - uz * vy), fy = abs(uz * vx - ux * vz), fz = abs(ux * vy - uy * vx); k = fy >= fx && fy >= fz ? 0 : fx >= fz ? 1 : 2;
    } else if (TILES(ka) === sc && TILES(kb) === sc && TILES(kc) === sc) continue;
    for (let e = 0; e < 3; e++) {
      const v = I[t + e]; if (lay[v] === k && TILES(ks[slot[v]]) === sc) continue;
      const key = v * 6 + k * 2 + (sc === 60 ? 1 : 0); let w = twin[key]; if (w < 0) { w = twin[key] = n + src.length; src.push(v); way.push(k); size.push(sc); }
      (J ||= Uint32Array.from(I))[t + e] = w;
    }
  }
  seamsOf.set(p, s = { sig, lay, I: J || I, n: src.length, src, way, size });
  return s;
}


// ================================================================= pieces: in memory, saved, or sculpted in a worker
const made = new Map(), loading = new Map();   // key -> { p, t } (t: when it was last used); key -> a promise for it
// What stays on the phone: the pieces used last, up to CAP bytes of them (and KEPT pieces). It used to be the newest 40 pieces
// whatever their size: Long Shadow's people are 24 pieces and Solis Bay's 21, so playing one threw out part of the other, and
// each time a game with people was played after another some of them were sculpted again.
const DB = 'gs-people', CAP = CACHE_BYTES.people, KEPT = 600, HELD = 64, clock = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());
// (a piece's size: its arrays; a piece saved before sizes were kept counts as an average one)
const bytesOf = v => { let n = 0; const go = x => { if (!x || typeof x !== 'object') return; if (ArrayBuffer.isView(x)) n += x.byteLength; else for (const k in x) go(x[k]); }; go(v); return n; };
const whenOf = v => typeof v === 'number' ? { t: v, b: 1.5e6 } : { t: v?.t || 0, b: v?.b || 1.5e6 };
const { open, tx } = cacheStore(DB, ['pieces', 'when']);
const idOf = key => VERSION + ':' + hashOf(key);
// (a sculpted piece, a look's pictures: paintLook, or everyone's shared pictures: SHARED)
const good = p => p && (p.iris ? p.iris.length === IRIS.w * IRIS.w * 4 && p.seams?.length === 2 : p.face ? p.face.length === FACE.w * FACE.h * 4 && (!p.lines || p.lines.length === p.face.length) : p.n > 0 && p.P?.length === p.n * 3 && p.I?.length === 3 && Array.isArray(p.slots));
// A cast asks for many pieces in one turn. Read that batch in one transaction
// so a cold start can queue the expensive sculpts first, and a warm start
// doesn't alternate a read and a timestamp write for every piece.
let reads = null;
function saved(key) {
  if (!reads) {
    const batch = reads = [];
    Promise.resolve().then(() => { reads = null; readPieces(batch); });
  }
  return new Promise(resolve => reads.push({ id: idOf(key), resolve }));
}
async function readPieces(batch) {
  const db = await open();
  const requests = db && await tx(db, 'readonly', s => ({
    result: batch.map(({ id }) => s.get(id)),
  }));
  const hits = [];
  for (let i = 0; i < batch.length; i++) {
    const p = requests?.[i].result, hit = good(p) && !p.strands?.layered;
    batch[i].resolve(hit ? p : null);
    if (hit) hits.push({ id: batch[i].id, b: bytesOf(p) });
  }
  if (hits.length) tx(db, 'readwrite', (s, w) => {
    const t = Date.now();
    for (const { id, b } of hits) w.put({ t, b }, id);
  });
}
/** Which of the kept pieces go: whens is [[id, { t, b } | t]...]; the ones used last stay, up to cap bytes and most pieces (the newest always stays). */
export function outOf(whens, cap = CAP, most = KEPT) {
  const all = whens.map(([k, v]) => ({ k, ...whenOf(v) })).sort((a, b) => b.t - a.t), old = []; let sum = 0;
  all.forEach((e, i) => { sum += e.b; if (i > 0 && (sum > cap || i >= most)) old.push(e.k); });
  return old;
}
let trimTimer;
async function save(key, p) {
  const db = await open(); if (!db) return;
  await cachePut(db, 'people', idOf(key), p, bytesOf(p), { batch: () => trimPieces(db) });
}
function trimPieces(db) {
  // The keys and timestamps must come from the same snapshot. Coalesce
  // simultaneous saves and trim only once the burst of work is over.
  clearTimeout(trimTimer);
  trimTimer = setTimeout(() => tx(db, 'readwrite', (s, w) => {
    const keys = w.getAllKeys(), times = w.getAll();
    times.onsuccess = () => {
      const old = outOf(keys.result.map((k, i) => [k, times.result[i]]));
      for (const k of old) { s.delete(k); w.delete(k); }
    };
  }), 250);
}
// the workers: up to four, started when there is sculpting to do and let go a few seconds after
const idle = [], waiting = new Map(), queue = [];
let workers = 0, off = typeof Worker !== 'function', jobId = 0, rest = 0, workerLimit = Infinity;
const MOST = () => Math.max(1, Math.min(4, (typeof navigator !== 'undefined' && navigator.hardwareConcurrency || 4) - 2));
const heavy = { trunk: 14, head: 4, shared: 3, paint: 3, collar: 2, hat: 2, pack: 2, gear: 2, armour: 2, hand: 1 };
// A real head with grown hair also builds the strips and strands. That can take
// several trunks' worth of work. Start those heads first so a single late groom
// doesn't leave the rest of the pool idle while the round waits for its cast.
const weight = ({ kind, a }) => kind === 'head' && a.face.real && a.hair !== 'bald' && !a.hat
  ? 20 : heavy[kind] ?? 1;
// a job done: a piece sculpted, or a look's pictures painted
const makeOf = job => job.kind === 'paint' ? paintLook(job.a) : job.kind === 'shared' ? paintShared() : sculpt(job);
function stopWorker(w) {
  w.onmessage = w.onerror = w.onmessageerror = null;
  w.terminate(); workers--;
}
function pump() {
  clearTimeout(rest);
  while (queue.length && !off) {
    let w = idle.pop();
    if (!w && workers < Math.min(workerLimit, MOST())) {
      try {
        w = watchStart(new Worker(new URL('./human-worker.js', import.meta.url), { type: 'module' })); workers++;
        w.onmessage = e => {
          if (e.data?.id == null && e.data?.error) return w.onmessageerror?.();
          const q = waiting.get(e.data?.id);
          if (!q || q.w !== w) return;
          clearTimeout(q.timer); waiting.delete(e.data.id); idle.push(w);
          if (e.data.p) q.res(e.data.p); else q.rej(new Error(e.data.error));
          pump();
        };
        // As in jobs.js, let the remaining workers finish a slow batch.
        w.onmessageerror = w.onerror = event => {
          if (!w.onerror) return;
          const i = idle.indexOf(w); if (i >= 0) idle.splice(i, 1);
          stopWorker(w);
          if (event?.type === 'timeout' && workers) workerLimit = workers;
          else off = true;
          for (const [id, q] of waiting) if (q.w === w) { clearTimeout(q.timer); waiting.delete(id); q.rej(new Error('worker')); }
          pump();
        };
      } catch (e) { off = true; break; }
    }
    if (!w) break;
    const q = queue.shift(), id = ++jobId; q.w = w; waiting.set(id, q);
    q.timer = watchJob(w, 'sculpt');
    try { w.postMessage({ id, job: { kind: q.job.kind, a: q.job.a, skipStrands: q.job.skipStrands } }); }
    catch (e) { clearTimeout(q.timer); waiting.delete(id); idle.push(w); q.rej(e); }
  }
  if (off) for (const q of queue.splice(0)) q.rej(new Error('worker'));
  if (!queue.length && !waiting.size) rest = setTimeout(() => {
    for (const w of idle.splice(0)) stopWorker(w);
    workerLimit = Infinity;
  }, 4000);
}
let scheduled = false;
const inWorker = job => new Promise((res, rej) => {
  queue.push({ job, res, rej });
  if (scheduled) return;
  scheduled = true;
  Promise.resolve().then(() => {
    scheduled = false;
    queue.sort((a, b) => weight(b.job) - weight(a.job));
    pump();
  });
});
// (here, as in a worker, a piece waits for the mesh simplifier: one sculpted before it had loaded kept every level at the finest, 389,000
// triangles each, and was saved so for the next launch; found by the studio's fit checks, which build people in node)
const here = job => Promise.all([job.kind !== 'paint' && job.a?.face?.gnm ? gnmReady() : null, job.kind !== 'paint' ? thinReady : null]).then(() => new Promise((res, rej) => setTimeout(() => { try { res(makeOf(job)); } catch (e) { rej(e); } }, 0)));
const separateStrands = new WeakSet();
const residency = castRetention(made, loading, bytesOf, () => memory.level,
  p => separateStrands.has(p) && splitHead(p).body);
onMemory(level => { if (level) residency.trim(); });
const actorScope = () => currentOwner() && lifetime(currentOwner());
const hold = (key, p) => { made.set(key, { p, t: clock() }); return p; };
/** A promise for a piece: from memory, the saved copy, or sculpted now (in a worker where it can be). */
function load(job) { return requestPiece(job, null); }
// A bundled app can use a lossless, build-time copy of a sculpt on its
// first launch. A missing file, older WebView or slow connection falls back
// to the same worker that handles every other model.
const bundled = typeof __GS_CAST__ === 'object' ? __GS_CAST__ : null;
export const bundledStreet = bundled?.[':street'];
// The native app reads these assets from its installed webDir even when
// the game file came from the stream. Save Data still blocks speculative
// work in the feed and any cast download from a web server.
export const canReadCast = () => !globalThis.navigator?.connection?.saveData || Capacitor.isNativePlatform();
// Solis Bay's two lead heads carry the largest strand layers. Read
// those off the main thread while it paints the streets and bakes the
// crowd. The small pieces stay on the usual path. The job pool starts
// workers lazily, shares the device budget and retires idle readers.
const heads = pool(() => watchStart(new Worker(new URL('./cast-worker.js', import.meta.url), { type: 'module' })), () => Math.min(2, MOST()));
async function bundledPiece(job) {
  const key = job.full || job.key, hash = hashOf(key), file = bundled?.[hash];
  if (!file || !canReadCast()) return null;
  try {
    const layer = bundled[hash + ':strands'];
    // A WebGL play may already have supplied this exact base. Upgrade by
    // reading the local detail alone, leaving any live mesh untouched.
    const base = layer && !job.full && made.get(key + ':body')?.p;
    const data = base
      ? { key, url: new URL(layer, import.meta.url).href, points: base.n, count: base.strands.count }
      : { key, url: new URL(file, import.meta.url).href, layered: !!layer };
    if (layer && !job.full && !base) data.layer = new URL(layer, import.meta.url).href;
    const read = () => readPiece(data);
    const piece = job.kind === 'head' && job.a.face.real && !job.skipStrands && heads.canRun()
      ? await heads.run('head', data).catch(read)
      : await read();
    const result = base ? piece && { ...base, strands: piece } : good(piece) && piece;
    if (result && layer && !job.full) separateStrands.add(result);
    return result || null;
  } catch { return null; }
}
function requestPiece(job, active, cachedOnly = false) {
  const have = made.get(job.key); if (have) return Promise.resolve(have.p);
  let pr = loading.get(job.key);
  // Play may have joined a speculative request just as its card was left.
  if (pr) return active ? pr : pr.then(p => p || load(job));
  pr = (async () => {
    let p = await saved(job.full || job.key);
    if (!p && bundled && !job.local && (!active || active())) p = await bundledPiece(job);
    if (!p) {
      if (cachedOnly || (active && (!active() || off || job.local))) return null;
      p = job.local || off ? await here(job) : await inWorker(job).catch(() => active ? null : here(job));
      if (!p) return null;
      save(job.full || job.key, p);
    }
    // A saved full sculpt or a sculpt made on this device can serve both
    // renderers. Only the reduced shape has a separate memory key.
    const key = job.full && !p.strands?.layered ? job.full : job.key;
    if (job.kind === 'head' && !p.strands?.layered) made.delete(key + ':body');
    return hold(key, p);
  })().finally(() => loading.delete(job.key));
  loading.set(job.key, pr);
  return pr;
}
// the HELD pieces used last stay in memory (the rest have their saved copies)
// (a look's pictures wait here only until its material is made, skinOf, and are not counted with the pieces; of looks asked for
// and never made into a person, the 24 asked for last wait on)
function tidy() {
  const go = (L, most) => { if (L.length > most) for (const [k] of L.sort((a, b) => a[1].t - b[1].t).slice(0, L.length - most)) made.delete(k); };
  go([...made].filter(([k, e]) => !e.p.face && !e.p.iris && !residency.inUse(k)), HELD);
  go([...made].filter(e => e[1].p.face), 24);
}
// A phone short of memory can use the same hair strips on WebGPU. Keep
// that decision through retries and resets of this card, even if the OS
// clears its warning. A later visit can upgrade to the full groom.
const lightCast = new WeakSet();
function stripsOnly(scope = actorScope()) {
  if (!GPU_AT_PLAY.on) return false;
  if (scope && memory.level >= 2) lightCast.add(scope);
  return memory.level >= 2 || lightCast.has(scope) || (!webgpu() && !gpuMending() &&
    (gpuPick() === 'webgl' || !globalThis.navigator?.gpu || !gpuPending()));
}

// A reset or a playtest can reuse a card's WebGL cast without a loading
// pass. Keep selecting the same body until the renderer actually changes.
const inGame = () => making() || !!currentOwner();
function partsFor(sp, o, staged = inGame(), scope = actorScope()) {
  const jobs = jobsFor(sp);
  // Older streamed games can still refer to the same packaged heads.
  // Only omit the extra file for a matching split sculpt in the app.
  if ((o.streamStrands || staged && o.strands === false) && !o.now && !o.strands && o.hairStrands !== false && o.cards !== false) {
    const head = jobs.find(j => j.kind === 'head');
    if (head && sp.face.real && sp.hair && sp.hairStyle !== 'bald' && !sp.hat) {
      if (o.streamStrands) head.layered = true;
      if (staged && bundled?.[hashOf(head.key) + ':strands'] && stripsOnly(scope) &&
          !made.has(head.key) && !loading.has(head.key)) {
        head.full = head.key;
        head.key += ':body';
      }
    }
  }
  return jobs;
}
const missing = (list, staged, scope = actorScope()) => {
  const out = new Map();
  if (list.length && !MATS && !made.has(SHARED.key)) out.set(SHARED.key, SHARED);
  for (const o of list) {
    const sp = specOf(o), look = paintJob(sp, palette(sp), stubbleOf(sp, o));
    for (const j of partsFor(sp, o, staged, scope)) {
      residency.reserve(scope, j.key);
      if (j.full) residency.reserve(scope, j.full);
      if (!made.has(j.key) && !out.get(j.key)?.layered) out.set(j.key, j);
    }
    if (!painted(look)) out.set(look.key, look);
  }
  return [...out.values()];
};

// The app builder uses the same job keys as the runtime, including paint.
export const openingPieces = looks => missing(looks, false);
// Assemble the stock figures from the exact bytes being packaged. The
// build process has no browser storage and must never resculpt a miss.
export function primeOpeningPieces(looks, read) {
  for (const { key } of openingPieces(looks)) {
    const piece = read(key);
    if (!good(piece)) throw new Error('Invalid opening cast piece ' + hashOf(key));
    hold(key, piece);
  }
}
export const layeredCast = looks => !!bundled && stripsOnly() && looks.some(o => o.streamStrands);
// Only the app's Play prefetch opts in here. human.ready() and ordinary
// model tools still receive complete sculpts, even outside a make pass.
export const readyCast = (looks, scope) => Promise.all(missing(looks, true, scope).map(load)).then(() => true);

// A card that has settled in the feed can start its cast without making any
// meshes. Leave worker capacity for the app and stop dispatching on the first
// swipe. Play takes over through load()'s normal shared promises.
export async function prepareCast(list, active, cachedOnly = false, scope) {
  if (off || !active()) return;
  const jobs = missing(list.filter(o => !o.now && !o.local), true, scope).filter(j => !j.local && (!cachedOnly || bundled?.[hashOf(j.full || j.key)]));
  jobs.sort((a, b) => weight(b) - weight(a));
  // Refill each lane independently. A finished worker needn't wait for
  // another lane's slow job before it can start the next piece.
  let next = 0;
  const lane = async () => {
    while (next < jobs.length && !off && active()) await requestPiece(jobs[next++], active, cachedOnly);
  };
  await Promise.all(Array.from({ length: Math.min(cachedOnly ? 6 : Math.min(2, MOST()), jobs.length) }, lane));
  if (!active() && !loading.size) tidy();
}

// ================================================================= materials (shared by everyone)
let MATS = null;
// everyone's pictures (human-paint.js paintShared): painted in a worker with the first people's pieces and kept on the phone with them
const SHARED = { kind: 'shared', key: 'shared pictures', a: null };
const BAG_OUT = { tote: .08, shopping: .1 };   // (how far, radians, an arm carrying a bag stands out from the side: hands.step)
/**
 * The shape round each of some bones (a thigh, the hips) as the close mesh has it: for each step of 1.5 cm along the bone and each of 24
 * ways round it, the furthest point of what that bone carries most, in the bone's own space. Each zone's depth(p) says how far a world
 * point is inside that shape, less a finger's half thickness (negative: outside, by that much). Worked out once a mesh (its geometry's
 * userData: twins share it) from every third point, a slice of them a call (KEEP_SLICE), so a person coming close costs no frame more
 * than a fraction of a millisecond: null until it is done. (All at once it was 8 ms in node, a frame's worth on a phone.)
 */
const KEEP_SLICE = 1500;
function keepZones(mesh, bones) {
  const g = mesh.geometry, sk = mesh.skeleton, U = g.userData, idx = bones.map(b => sk.bones.indexOf(b));
  if (!U.keepZones) {
    let K = U.keepBuild;
    if (!K) {
      const NA = 24, frames = idx.map(bi => {
        if (bi < 0) return null;
        const bone = sk.bones[bi], kids = bone.children.filter(c => c.isBone && c.position.lengthSq() > 1e-6), kid = kids.find(c => /^spine/.test(c.name)) || kids[0];   // (the hips' along the spine, not to a leg)
        const m = new Matrix4().copy(sk.boneInverses[bi]).multiply(mesh.bindMatrix), ax = (kid ? kid.position.clone() : new Vector3(0, 1, 0)).normalize(), u = new Vector3(1, 0, 0).addScaledVector(ax, -ax.x);
        if (u.lengthSq() < 1e-4) u.set(0, 0, 1).addScaledVector(ax, -ax.z); u.normalize();
        return { bi, m, ax, u, w: new Vector3().crossVectors(ax, u), pts: [] };
      });
      K = U.keepBuild = { i: 0, NA, frames };
    }
    // (read straight from the lists: getComponent was a third of the cost; only which weight is biggest counts, so they need no scaling)
    const raw = A => A.isInterleavedBufferAttribute ? { a: A.data.array, s: A.data.stride, o: A.offset } : { a: A.array, s: A.itemSize, o: 0 };
    const P = g.attributes.position, W = raw(g.attributes.skinWeight), I = raw(g.attributes.skinIndex), v = new Vector3(), end = Math.min(P.count, K.i + KEEP_SLICE * 3);
    for (let i = K.i; i < end; i += 3) {
      const w0 = i * W.s + W.o, i0 = i * I.s + I.o; let top = 0, tw = -1, sum = 0;
      for (let q = 0; q < 4; q++) { const k = W.a[w0 + q]; sum += k; if (k > tw) { tw = k; top = I.a[i0 + q]; } }
      if (tw < .5 * sum) continue;
      for (const F of K.frames) if (F && F.bi === top) { v.fromBufferAttribute(P, i).applyMatrix4(F.m); const a = v.dot(F.u), b = v.dot(F.w); F.pts.push(v.dot(F.ax), Math.atan2(b, a), Math.hypot(a, b)); }
    }
    K.i = end; if (end < P.count) return null;
    const ST = .015, NA = K.NA;
    U.keepZones = K.frames.map(F => {
      if (!F || !F.pts.length) return null;
      const pts = F.pts; let t0 = 1e9, t1 = -1e9; for (let i = 0; i < pts.length; i += 3) { t0 = Math.min(t0, pts[i]); t1 = Math.max(t1, pts[i]); }
      const NT = Math.max(1, Math.ceil((t1 - t0) / ST)), R = new Float32Array(NT * NA);
      for (let i = 0; i < pts.length; i += 3) { const ti = Math.min(NT - 1, Math.floor((pts[i] - t0) / ST)), ai = ((Math.round((pts[i + 1] + Math.PI) / (2 * Math.PI) * NA) % NA) + NA) % NA; R[ti * NA + ai] = Math.max(R[ti * NA + ai], pts[i + 2]); }
      return { ax: F.ax, u: F.u, w: F.w, t0, t1, NT, NA, ST, R };
    });
    U.keepBuild = null;
  }
  const pad = .007, q = new Vector3();   // (a finger's half thickness: the points measured are its bones, down its middle)
  // (a skinned point is boneWorld x boneInverse x bindMatrix x its place, so its place in the bone's own space is the bone's world inverted;
  // begin() takes that once a frame, before the hand's points are measured)
  return U.keepZones.map((Z, k) => Z && {
    inv: new Matrix4(), begin() { bones[k].updateWorldMatrix(true, false); this.inv.copy(bones[k].matrixWorld).invert(); },
    depth(p) {
      q.copy(p).applyMatrix4(this.inv);
      const t = q.dot(Z.ax); if (t < Z.t0 || t > Z.t1) return -1;
      const a = q.dot(Z.u), b = q.dot(Z.w), r = Math.hypot(a, b), ti = Math.min(Z.NT - 1, Math.floor((t - Z.t0) / Z.ST)), ai = Math.round((Math.atan2(b, a) + Math.PI) / (2 * Math.PI) * Z.NA);
      let R = 0; for (let dt = -1; dt <= 1; dt++) { const tt = ti + dt; if (tt < 0 || tt >= Z.NT) continue; for (let da = -1; da <= 1; da++) R = Math.max(R, Z.R[tt * Z.NA + ((ai + da) % Z.NA + Z.NA) % Z.NA]); }   // (and the steps either side, along and round: 1.5 cm, 15 degrees)
      return R > 0 ? R + pad - r : -1;
    } }).filter(Boolean);
}
// skin: pores and fine lines (the 'skin' recipe, a tile every 16 mm), and light through the ears (sss.thin: see `gsThin` below)
// (the pores are faint: any stronger and where a cheek turns from the sun they speckle it dark, like dirt)
// (a real face's skin, real: works out the light under it on WebGPU (hd3d-gpu.js FleshModel.skin), soft and warm where it turns from the light;
// WebGL keeps a softer rim, nearer the skin's own colour, standing for it)
const skinMat = (real = false) => {
  const m = material('skin', { colour: '#ffffff', repeat: [1, 1], closeUp: false, vertexColors: true, sss: { colour: '#e0603c', scale: .5, thin: true, skin: real } }); m.normalScale.set(.25, .25); m.name = real ? 'human:skin:real' : 'human:skin';
  if (real) { m.sheen = .3; m.sheenColor.set('#d08068'); }
  m.userData.grime = 'skin';   // (wet, mud and dust on WebGPU: hd3d-gpu.js grime, by person.grime and the weather)
  return m;
};
// A face's paint (human-paint.js): brows, the lashes' lines and lips in a small picture made in code, laid over the skin's own colour by the
// head's second set of UVs. One skin material for each look (people who look alike share it); its pores stay the recipe's.
// Its pictures are painted like a piece is sculpted: in a worker while the app says "Loading…", and kept on the phone (paintJob: the job,
// its key; painted(): is its material made, or are its pictures here to make it from). They were painted here, on the main thread, each
// time the game was made: a seventh of a second a face with nothing else able to move, a level's dozen faces on every start.
const looks = new Map(), stubbleOf = (sp, o) => sp.fem ? 0 : o.stubble ?? .35;
function paintJob(sp, pal, stubble) {
  const beard = sp.face.real && (sp.beard || sp.moustache) ? { beard: sp.beard, moustache: sp.moustache, colour: pal.beardhair } : null;
  const look = JSON.stringify([sp.face, sp.fem, stubble, pal.skin, pal.brow, pal.lips, pal.lash, pal.mouth, beard]), lin = c => { const k = new Color(c); return [k.r, k.g, k.b]; };
  return { kind: 'paint', look, key: 'paint' + look, a: { face: sp.face, fem: sp.fem, stubble, beard: beard && { ...beard, colour: lin(beard.colour) }, skin: lin(pal.skin), brow: lin(pal.brow), lips: lin(pal.lips), lash: lin(pal.lash), mouth: lin(pal.mouth) } };
}
const painted = job => looks.has(job.look) || made.has(job.key);
function skinOf(sp, job) {
  let m = looks.get(job.look); if (m) return m;
  const px = made.get(job.key).p; made.delete(job.key);   // (the pictures are the material's from here on)
  const t = new DataTexture(px.face, FACE.w, FACE.h, RGBAFormat, UnsignedByteType);
  t.colorSpace = SRGBColorSpace; t.channel = 1; t.wrapS = t.wrapT = ClampToEdgeWrapping; t.magFilter = LinearFilter; t.minFilter = LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 4; t.needsUpdate = true;
  // (the soft red rim that stands for light under the skin follows the paint too: none of it on a brow or a lash)
  m = skinMat(!!sp.face.real); m.map = t; m.color.setScalar(1 / FACE.plain); m.sheenColorMap = t; m.sheen /= FACE.plain;
  if (sp.face.real) {
    // a real face's fine lines and oily skin, and the lines that come and go with its expressions, in one picture laid on as the paint is
    // (human-paint.js paintLines): WebGPU bends the light by the first and sinks each kind of the second in as far as the person's live
    // face shows it (hd3d-gpu.js sss, human-face.js). One picture, not one each: a shader may read 16 and the lights and the air take 12.
    const d = new DataTexture(px.lines, FACE_REAL.w, FACE_REAL.h, RGBAFormat, UnsignedByteType);
    d.channel = 1; d.wrapS = d.wrapT = ClampToEdgeWrapping; d.magFilter = LinearFilter; d.minFilter = LinearMipmapLinearFilter; d.generateMipmaps = true; d.needsUpdate = true; d.name = 'human:face-lines';
    m.userData.faceLines = d; m.userData.faceLinesAt = LINES; m.userData.faceSpan = [FACE_REAL.x1, FACE_REAL.y0, FACE_REAL.y1];   // (and where its kinds of line part)
  }
  looks.set(job.look, m); return m;
}
function mats() {
  if (MATS) return MATS;
  const pics = made.get(SHARED.key)?.p || paintShared(); made.delete(SHARED.key);
  const cloth = material('fabric', { colour: '#ffffff', repeat: [1, 1], closeUp: false, vertexColors: true }), leather = material('leather', { colour: '#ffffff', repeat: [1, 1], closeUp: false, vertexColors: true });
  cloth.normalScale.set(.55, .55); leather.normalScale.set(.3, .3);
  // (on WebGPU: each cloth woven its own way at the size of its threads, creased where the elbows and knees bend, wet, muddy and dusty by
  // person.grime and the weather: hd3d-gpu.js gpuMaterials.cloth and grime; WebGL keeps the recipe's weave)
  cloth.userData.gsGpu = leather.userData.gsGpu = 'cloth'; cloth.userData.grime = 'cloth'; leather.userData.grime = 'leather';
  MATS = {
    skin: skinMat(), eyes: pbr('#ffffff', { rough: .32, clear: 1, vertexColors: true }),
    cloth, leather, hard: pbr('#ffffff', { rough: .52, vertexColors: true }), steel: pbr('#ffffff', { rough: .38, metal: .85, vertexColors: true }), hair: pbr('#ffffff', { rough: .62, vertexColors: true }),
    far: pbr('#ffffff', { rough: .8, vertexColors: true }),
  };
  MATS.far.userData.gsGpu = 'cloth'; MATS.far.userData.grime = 'far';   // (further off: wet, muddy and dusty as close up, with no weave)
  MATS.eyes.clearcoatRoughness = .04;   // (wet: a small sharp highlight over a softer iris)
  // a real face's eyes: the iris's fine work in a picture made in code (human-paint.js) over its colours, and no shine of their own: a film
  // over them has it (wetOf), drawn adding its light only, so the eye shows through it
  { const t = new DataTexture(pics.iris, IRIS.w, IRIS.w, RGBAFormat, UnsignedByteType); t.wrapS = t.wrapT = ClampToEdgeWrapping; t.magFilter = LinearFilter; t.minFilter = LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 4; t.needsUpdate = true; t.name = 'human:iris';
    MATS.eyesReal = pbr('#ffffff', { rough: .5, vertexColors: true }); MATS.eyesReal.map = t; MATS.eyesReal.color.setScalar(1 / IRIS.plain);
    MATS.eyesReal.specularIntensity = .35; }   // (the shine is the cornea's, MATS.wet, over it: the iris's own grey sheen under that had veiled a brown iris grey from a few paces)
  // a real face's lashes, brows, moustache and beard, hair by hair: lit by the sky as fully as the skin under them (with the sky's light cut to
  // a third, to keep the shine off, an overcast day had left them black specks), but with little shine of their own (a shine off a strand
  // this thin is mostly what is round it, and it came out pink, the skin's)
  MATS.lash = new MeshPhysicalMaterial({ color: '#ffffff', roughness: .75, metalness: 0, vertexColors: true, specularIntensity: .3 }); MATS.lash.name = 'human:hairs'; MATS.lash.userData.gsGpu = 'hairs';
  // (a beard's and a moustache's rods, the lashes' kind: on WebGPU, where the face's hairs are grown as strands, human-strands.js stubbleStrands, they
  // give way to them. A strand is lit as hair, see-through at its edge; the rods had read as black ink scratches)
  MATS.beardUnder = MATS.lash.clone(); MATS.beardUnder.name = 'human:beard under strands'; MATS.beardUnder.userData.gsGpu = 'hidden';
  MATS.wet = pbr('#000000', { rough: .05 }); Object.assign(MATS.wet, { transparent: true, depthWrite: false, blending: AdditiveBlending });
  // (the sky's reflection in it a share of what a mirror's is: in full, a dark iris read as pale grey and the eye as glass. Games keep the light's
  // own glint, the catchlight, and little of the sky over the iris, as a socket under a brow and lashes sees little of the sky. At a third, brown
  // eyes were brown from a hand away and blue-grey from a face's width off, the sky's wash over a dark iris then as bright as the iris)
  MATS.wet.envMapIntensity = .09;
  MATS.occ = new MeshBasicMaterial({ color: 0x000000, transparent: true, depthWrite: false, vertexColors: true }); MATS.occ.name = 'human:eye shadow';   // (occOf: as dark as each point says)
  // hair: combed strands in a small picture made in code (human-paint.js), over the hair's own colour and its sculpted locks
  { const { colour, normal } = pics.hair, tex = (px, srgb) => { const t = new DataTexture(px, HAIR.w, HAIR.h, RGBAFormat, UnsignedByteType); if (srgb) t.colorSpace = SRGBColorSpace; t.wrapS = t.wrapT = RepeatWrapping; t.magFilter = LinearFilter; t.minFilter = LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 4; t.needsUpdate = true; return t; };
    MATS.hair.map = tex(colour, true); MATS.hair.normalMap = tex(normal, false); MATS.hair.normalScale.set(.6, .6); MATS.hair.color.setScalar(1 / HAIR.plain); }
  // a real face's hair: the same, with a shine stretched across the strands as off real hair (Kajiya and Kay's band round the head): three's own
  // anisotropy, rougher along the picture's u, which runs round the head, so the highlight is a band across the strands and narrow along them
  // (less of the sky in it than the shine off the sun or a lamp: under a grey sky dark hair had turned silver)
  MATS.hairReal = pbr('#ffffff', { rough: .61, vertexColors: true, aniso: .58 }); Object.assign(MATS.hairReal, { envMapIntensity: .25, specularIntensity: .36 });
  Object.assign(MATS.hairReal, { map: MATS.hair.map, normalMap: MATS.hair.normalMap }); MATS.hairReal.normalScale.set(.6, .6); MATS.hairReal.color.copy(MATS.hair.color).multiplyScalar(.8); MATS.hairReal.specularIntensity = .38;
  // (curly and coily hair: hardly a shine at all, as such hair has: each coil turns every way, so no band of light runs along the head. With
  // the straight hair's, the combed picture under the coils had shone through them as pale streaks from the crown)
  MATS.hairReal.userData.gsGpu = 'hairBody'; MATS.hairCoil = MATS.hairReal.clone(); Object.assign(MATS.hairCoil, { roughness: .68, specularIntensity: .09, envMapIntensity: .08, anisotropy: 0 });
  // (and its own picture: springs packed every way, about half a centimetre each (u runs about 10 a metre round the head, v 16 a metre up it))
  { const { colour, normal } = pics.coil, tex = (px, srgb) => { const t = new DataTexture(px, COIL.w, COIL.w, RGBAFormat, UnsignedByteType); if (srgb) t.colorSpace = SRGBColorSpace; t.wrapS = t.wrapT = RepeatWrapping; t.repeat.set(3.2, 2); t.magFilter = LinearFilter; t.minFilter = LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 4; t.needsUpdate = true; return t; };
    MATS.hairCoil.map = tex(colour, true); MATS.hairCoil.normalMap = tex(normal, false); MATS.hairCoil.normalScale.set(.65, .65); }
  // (and each as a solid body: a real head of hair's triangles that are whole at all three corners (gsThin.x 1: above the groom's hem and its
  // feather) can't be cut into streaks, so they are drawn with a body that never throws a pixel away (gpuMaterials.hairBody): a phone chip's
  // early depth test stays on for most of the hair, and only the band where it dissolves into its strands is drawn as a cut-out, after it)
  for (const k of ['hairReal', 'hairCoil']) { const m = MATS[k + 'Solid'] = MATS[k].clone(); m.userData.hairSolid = true; MATS[k].userData.gsCut = true; }
  // a real head of hair's strips (human-hair.js), lit as that hair is: drawn twice, first what is mostly hair (solid, kept to: the alpha test),
  // then what is between and round it, see-through, over that (no MSAA on the phones' WebGPU, so the alpha test's edge alone stepped and crawled)
  { const { px, mips } = pics.cards, t = new DataTexture(px, CARD.w, CARD.h, RGBAFormat, UnsignedByteType);
    t.mipmaps = mips; t.generateMipmaps = false; t.colorSpace = SRGBColorSpace; t.wrapS = t.wrapT = ClampToEdgeWrapping; t.magFilter = LinearFilter; t.minFilter = LinearMipmapLinearFilter; t.anisotropy = 4; t.name = 'human:hair strips'; t.needsUpdate = true;
    MATS.cards = pbr('#ffffff', { rough: .62, vertexColors: true, aniso: .56, map: t, alphaTest: .5 }); Object.assign(MATS.cards, { envMapIntensity: .25, specularIntensity: .36 }); MATS.cards.color.setScalar(1 / CARD.plain);
    MATS.cardsSoft = MATS.cards.clone(); Object.assign(MATS.cardsSoft, { alphaTest: .02, transparent: true, depthWrite: false });
    // (the same on a head that has strands as well: hidden on WebGPU, where the strands are drawn instead)
    MATS.cardsUnder = MATS.cards.clone(); MATS.cardsSoftUnder = MATS.cardsSoft.clone(); MATS.cardsUnder.userData.gsGpu = MATS.cardsSoftUnder.userData.gsGpu = 'hidden'; }
  // a real head of hair's strands (human-strands.js): nothing on WebGL; on WebGPU each strand a ribbon turned to the camera and lit as hair is
  // (hd3d-gpu.js gpuMaterials.strands: the shine off the outside of a strand, the coloured shine from inside it, and light through it)
  MATS.strands = new MeshPhysicalMaterial({ color: '#ffffff', roughness: .52, metalness: 0, vertexColors: true, specularIntensity: .36, envMapIntensity: .22 });
  MATS.strands.name = 'human:hair strands'; MATS.strands.visible = false; MATS.strands.userData.gsGpu = 'strands';
  // cloth and leather: their seams and rows of stitching in a small picture made in code (human-paint.js), laid on by the lines the
  // sculpting runs along them (the second set of UVs: how far from the line, how far along it). It takes the place of the recipe's own
  // colour picture there (the grain's bumps stay)
  for (const [m, leatherLike] of [[cloth, false], [leather, true]]) {
    const { px, mips, plain } = pics.seams[+leatherLike], t = new DataTexture(px, SEAM.w, SEAM.h, RGBAFormat, UnsignedByteType);
    t.mipmaps = mips; t.generateMipmaps = false; t.colorSpace = SRGBColorSpace; t.channel = 1; t.wrapS = ClampToEdgeWrapping; t.wrapT = RepeatWrapping;
    t.magFilter = LinearFilter; t.minFilter = LinearMipmapLinearFilter; t.anisotropy = 8; t.name = 'human:seams'; t.needsUpdate = true; m.map = t; m.color.setScalar(1 / plain);
  }
  // the near level's cloth, leather and hair: the same, lit by the fine surface baked into the pictures (WebGPU: hd3d-gpu.js bakedNormal;
  // on WebGL the near level is not drawn)
  for (const k of ['cloth', 'leather', 'hair', 'hairReal', 'hairCoil', 'hairRealSolid', 'hairCoilSolid']) { const b = MATS[k].clone(); b.userData = { ...MATS[k].userData, gsBaked: true, gsGpu: MATS[k].userData.gsGpu || 'baked' }; MATS[k + 'B'] = b; }
  for (const [k, m] of Object.entries(MATS)) m.name = 'human:' + k;
  return MATS;
}

// How each cloth is woven, at the size of its threads (WebGPU: hd3d-gpu.js gpuMaterials.cloth): plain (the recipe's), twill (the diagonal ribs of
// drill and gabardine: work trousers, a uniform), denim (a coarser twill, its white weft showing between the blue ribs), knit (jersey: the rows of
// small loops of a T-shirt or a jumper), canvas (a coarse, even weave: webbing, a bag), wool (a soft twill under a fuzz that catches the light at
// a glance: a coat, a hat, a scarf, a blanket), fine (shirting: too small to see but at the closest). A garment's own weave: outfit.top.weave and so on.
export const WEAVES = ['plain', 'twill', 'denim', 'knit', 'canvas', 'wool', 'fine'];
const DENIM = WEAVES.indexOf('denim');
function weaveOf(sp, o, slot) {
  const own = typeof o.slots?.[slot] === 'object' && o.slots[slot].weave; if (own) return own;
  if (slot === 'top') return sp.top.weave || { shirt: 'knit', tee: 'knit', hoodie: 'knit', tunic: 'twill', smock: 'twill', blouse: 'fine', gambeson: 'canvas' }[sp.top.kind] || 'plain';
  if (slot === 'legs') return sp.legs.weave || (sp.legs.kind === 'breeches' ? 'wool' : sp.legs.kind === 'jeans' ? 'denim' : 'twill');
  if (slot === 'lace' || slot === 'cord') return 'canvas';
  if (slot === 'jacket') return sp.jacket?.weave || { denim: 'denim', bomber: 'fine', blazer: 'wool' }[sp.jacket?.kind] || 'plain';
  if (slot === 'hat' || slot === 'hatband') return sp.hat?.weave || 'wool';
  if (slot === 'scarf' || slot === 'roll') return 'wool';
  if (slot === 'glove') return 'knit';
  if (slot === 'kit' || slot === 'band' || slot === 'tab') return 'canvas';
  return 'plain';
}
// ================================================================= putting a person together
const ARMB = /^(shoulder|arm|bicep|elbow|fore|twist|hand|(thumb|index|middle|ring|little)\d)[LR]$/;   // what sits in or out with the shoulders
const FINE = /^((twist|toe|eye|lid|brow|browIn|corner|lowLid|cheek|nose|lipUp|lipLow|hair|(thumb|index|middle|ring|little)\d)[LR]|jaw|chin|hairB|hair[LRB]2)$/, _m4 = new Matrix4(), _v3 = new Vector3();   // the small bones, which only show close up (fingers, toes, the face's own)
/**
 * The skeleton a person of this build stands on: the bones' names, their parents and where each is (atOf), with
 * tree() to make them. Narrow or broad shoulders bring the arms (their bones, and all that rides them) in or out;
 * a bigger hand's finger joints are further apart, and a hand sculpted closed round a stock is bent already (HAND).
 * own: bones added for things that come off or hide (a hat, a pack), each at its parent's place.
 */
// (see its call: in runs of hair points, three at a time, each three the same distance from their middle, or it leaves them be)
const LASHK = CLASSES.indexOf('lash'), BEARDK = CLASSES.indexOf('beard'), ROD = k => k === LASHK || k === BEARDK;
function hairRings(p, cs, at, TU) {
  for (let i = 0; i < p.n;) {
    if (!ROD(cs[p.slot[i]].k)) { i++; continue; }
    let e = i; while (e < p.n && ROD(cs[p.slot[e]].k)) e++;
    for (let a = i; a + 2 < e; a += 3) {
      const P = p.P, cx = (P[a * 3] + P[a * 3 + 3] + P[a * 3 + 6]) / 3, cy = (P[a * 3 + 1] + P[a * 3 + 4] + P[a * 3 + 7]) / 3, cz = (P[a * 3 + 2] + P[a * 3 + 5] + P[a * 3 + 8]) / 3, d = [];
      for (let v = 0; v < 3; v++) d.push(Math.hypot(P[(a + v) * 3] - cx, P[(a + v) * 3 + 1] - cy, P[(a + v) * 3 + 2] - cz));
      if (!(d[0] > 0) || Math.abs(d[1] - d[0]) > d[0] * .02 || Math.abs(d[2] - d[0]) > d[0] * .02) continue;
      for (let v = 0; v < 3; v++) { const j = at + a + v; TU[j * 4] = P[(a + v) * 3] - cx; TU[j * 4 + 1] = P[(a + v) * 3 + 1] - cy; TU[j * 4 + 2] = P[(a + v) * 3 + 2] - cz; TU[j * 4 + 3] = 0; }
    }
    i = e;
  }
}
// Where a real face's beard and moustache grow: human-head.js beardArea
// a real beard's colour at a point (linear [r, g, b]): the hair's own, lighter and warmer as beards are (a dark brown head of hair grows a
// brown beard with red in it; even a black one is a very dark brown in the light), uneven in clumps, with some grey in it from the late
// thirties (a beard greys before the head does). A near-black beard had read at a few paces as a block of paint
function beardColour(sp, hc, x, hy, hz, out) {
  const v = .82 + .22 * lumps(x * 120 + 4.4, hy * 120, hz * 120 + 1.3) + .14 * lumps(x * 700 + 1.9, hy * 700, hz * 700 + 3.7), grey = ss(38, 75, sp.face.age ?? 30) * .3 * (.5 + .5 * lumps(x * 60, hy * 60 + 5.5, hz * 60));
  const r = hc.r * 1.5 + .012, g = hc.g * 1.32 + .0065, b = hc.b * 1.12 + .0028;
  out[0] = (r + (.42 - r) * grey) * v; out[1] = (g + (.4 - g) * grey) * v; out[2] = (b + (.38 - b) * grey) * v;
  return out;
}
// a real moustache's single hairs (human-head.js eyeParts): the beard's colour in the middle of the upper lip
// (a real face's hairs are white one by one where it greys, beardgrey: the rest keep the beard's own colour)
const beardHex = sp => { const o = [0, 0, 0]; beardColour(sp.face.real ? { ...sp, face: { ...sp.face, age: 30 } } : sp, new Color(sp.hair || '#2a1c12'), .012, MOUTH.y + .012, .09, o); return '#' + new Color().setRGB(o[0] * .85, o[1] * .85, o[2] * .85).getHexString(); };
// a real face's lips (when not given): the skin's own colour, redder and a little darker (never lighter: pale lips in a dark face read
// as greasepaint). On fair skin a good deal darker and pinker; on dark skin about as dark as the skin, a little warmer
// (the head scan a real face is fitted to, human-fit.js, has lips about half as bright as its forehead and much redder: these are a little short of it)
const realLips = (skin, fem) => {
  const c = new Color(skin), lum = .2126 * c.r + .7152 * c.g + .0722 * c.b, d = 1 - ss(.03, .25, lum);
  return '#' + c.multiply(new Color().setRGB((fem ? .72 : .7) + .14 * d, (fem ? .4 : .42) + .2 * d, (fem ? .46 : .46) + .18 * d)).getHexString();
};
// a real face's skin: a game gives the colour a skin looks; a real skin's own colour is pinker, less strong and not so pale (the light under
// it, hd3d-gpu.js, warms, deepens and brightens it again). Fair skin on the scan a real face is fitted to (human-fit.js) is 12° round from red,
// at .41 strong (in linear light): a colour is drawn round towards that, as strong as that at most (a little more on darker skin), and
// the palest no paler than a pale skin is
const realSkin = hex => {
  const c = new Color(hex), h = c.getHSL({}), fair = ss(.2, .55, h.l), cap = .43 + .1 * (1 - fair);
  h.h += (.034 - h.h) * (.3 + .3 * fair); if (h.s > cap) h.s = cap + (h.s - cap) * .3; if (h.l > .56) h.l = .56 + (h.l - .56) * .45;
  return '#' + c.setHSL(h.h, h.s, h.l).getHexString();
};
function frameOf(sp) {
  const bones = BONES.slice(), parent = { ...PARENT }, rest = { ...AT }, own = {}, ha = { limbs: sp.build.limbs, grip: sp.hands === 'grip' }, HAND = handPlan(ha);
  for (const [name, par, p] of fingerBones(ha)) { bones.push(name, other(name)); parent[name] = par; parent[other(name)] = other(par); rest[name] = p; rest[other(name)] = [-p[0], p[1], p[2]]; }
  for (const [name, par, p] of faceBones(sp.face)) { bones.push(name); parent[name] = par; rest[name] = p; }   // the face's: eyes, lids, brows, jaw, the corners of the mouth
  const inset = .176 * (1 - sp.build.shoulders);
  const atOf = b => { const k = rest[b] ? b : own[b], a = rest[k]; return inset && ARMB.test(k) ? [a[0] - Math.sign(a[0]) * inset, a[1], a[2]] : a; };
  const tree = () => {
    const B = {};
    for (const b of bones) { const bone = BETWEEN[b] ? new Between() : BULGE[b] ? new Bulge() : new Bone(); bone.name = b; B[b] = bone; }
    for (const b of bones) { const par = parent[b], a = atOf(b); if (par) { const pa = atOf(par); B[b].position.set(a[0] - pa[0], a[1] - pa[1], a[2] - pa[2]); B[par].add(B[b]); } else B[b].position.set(...a); }
    for (const b in BETWEEN) { const [of, out] = BETWEEN[b], h = B[b]; h.of = B[of]; h.home = h.position.clone(); h.out = out && (out[0] || out[1] || out[2]) ? out : null; }   // the joints in between: each takes half its joint's turn by itself
    for (const b in BULGE) { const [of, out] = BULGE[b], h = B[b]; h.of = B[of]; h.home = h.position.clone(); h.out = out; h.size = .4 + 1.3 * (sp.build.muscle ?? .45); }   // the biceps: they bulge as the elbow bends, more on a muscled arm
    B.shinL.userData.ikLength = B.shinR.userData.ikLength = .435; B.foreL.userData.ikLength = B.foreR.userData.ikLength = .27;
    B.spine.userData.pivot = PIVOT.spine; B.head.userData.pivot = PIVOT.head;   // (where the rib cage and the head turn about: see Rig.fill)
    return B;
  };
  // a bone of its own for a thing that hangs (a bag, a canteen): where it hangs from
  const kit = (name, par, at) => { if (!rest[name]) { bones.push(name); parent[name] = par; rest[name] = at; } return name; };
  return { bones, parent, own, HAND, inset, atOf, tree, kit };
}
// Sculpted pieces carry local joint indices and four byte weights per point.
// Remap and normalise once before assigning any extra hanging hair joints.
export function unpackJoints(p, bi, at, SI, SW) {
  const I = p.SI, W = p.SW;
  for (let i = 0, j = at * 4, end = p.n * 4; i < end; i += 4, j += 4) {
    const a = W[i], b = W[i + 1], c = W[i + 2], d = W[i + 3], sum = a + b + c + d || 1;
    SI[j] = bi[I[i]]; SI[j + 1] = bi[I[i + 1]]; SI[j + 2] = bi[I[i + 2]]; SI[j + 3] = bi[I[i + 3]];
    SW[j] = a / sum; SW[j + 1] = b / sum; SW[j + 2] = c / sum; SW[j + 3] = d / sum;
  }
}

// Look up the six hair joints once for the entire head, including strips
// and strands. The first three hold the roots and the last three the ends.
export function hairBinder(bones, hairHangs) {
  // (how much of a hair point is the hanging hair's: none above the ears, all of it a hand's width below; on which of the three bones, and how
  // much of that on the lower link: none above its own place, all of it by the ends)
  const Y2 = HC[1] - .105, hairBones = ['hairL', 'hairR', 'hairB', 'hairL2', 'hairR2', 'hairB2'].map(b => bones.indexOf(b));
  const isHair = new Uint8Array(bones.length);
  for (const i of hairBones) isHair[i] = 1;
  // At most four inherited influences and four hair influences. Keep the
  // heaviest four in stable order without allocating pairs for every vertex.
  const joints = new Uint16Array(4), weights = new Float64Array(4);
  let influences = 0;
  function insertJoint(bone, weight) {
    if (influences === 4 && weight <= weights[3]) return;
    let i = influences < 4 ? influences++ : 3;
    while (i && weight > weights[i - 1]) {
      weights[i] = weights[i - 1]; joints[i] = joints[i - 1]; i--;
    }
    weights[i] = weight; joints[i] = bone;
  }
  return (SIa, SWa, j, x, y, z) => {
    const w = hairHangs * ss(HC[1] + .01, HC[1] - .1, y); if (!(w > 0)) return;
    const side = x >= 0 ? 0 : 1, back = ss(-.01, .05, HC[2] - .02 - z), lo = ss(Y2 + .03, Y2 - .07, y);
    const sideW = w * (1 - back), backW = w * back;
    const base = j * 4;
    let own = 0;
    for (let i = base; i < base + 4; i++) if (SWa[i] > 0 && !isHair[SIa[i]]) own += SWa[i];
    const scale = (1 - w) / (own || 1);
    influences = 0;
    for (let i = base; i < base + 4; i++) if (SWa[i] > 0 && !isHair[SIa[i]]) insertJoint(SIa[i], SWa[i] * scale);
    if (sideW > 0 && lo < 1) insertJoint(hairBones[side], sideW * (1 - lo));
    if (backW > 0 && lo < 1) insertJoint(hairBones[2], backW * (1 - lo));
    if (sideW > 0 && lo > 0) insertJoint(hairBones[side + 3], sideW * lo);
    if (backW > 0 && lo > 0) insertJoint(hairBones[5], backW * lo);
    for (let q = influences; q < 4; q++) weights[q] = joints[q] = 0;
    const t = weights[0] + weights[1] + weights[2] + weights[3] || 1;
    for (let q = 0; q < 4; q++) { SIa[base + q] = joints[q]; SWa[base + q] = weights[q] / t; }
  };
}

// A level's triangles over only the points they use, in lists of its own kept the way the person's are (slim.js), its
// groups (materials) as they were. Shared by every twin of the person.
function ownPoints(g) {
  const I = g.index.array, at = new Int32Array(g.attributes.position.count).fill(-1), src = [], J = new Uint32Array(I.length);
  for (let i = 0; i < I.length; i++) { const v = I[i]; let k = at[v]; if (k < 0) { k = at[v] = src.length; src.push(v); } J[i] = k; }
  const out = new BufferGeometry(), L = pickLists(g, Object.keys(g.attributes), src);
  for (const k in L) out.setAttribute(k, L[k]);
  out.setIndex(new BufferAttribute(src.length > 65535 ? J : new Uint16Array(J), 1));
  for (const gr of g.groups) out.addGroup(gr.start, gr.count, gr.materialIndex);
  out.boundingSphere = g.boundingSphere.clone(); out.userData = { ...g.userData };
  if (g.userData.wear) {
    const wear = out.userData.wear = new Uint8Array(src.length);
    for (let j = 0; j < src.length; j++) wear[j] = g.userData.wear[src[j]];
  }
  return out;
}
// The near level (WebGPU): each piece's own near triangles where it has them (bake-normals.js: about a quarter of the close ones, its fine
// surface baked into a picture), its close ones where it has none (a hand), over points of its own picked from its close geometry and lists
// (L). Where a near triangle spans two ways of laying on the grain, or many stitches of a
// seam, its corners get twins as the close level's do (seams(), human-shapes.js evenStitches). Its groups go by material as the close
// level's do, but cloth, leather and hair are drawn with the baked materials (BAKED: their place in the near level's list of materials, after
// the close level's ten; a real head of hair's solid body, whole at all three corners, the last, as the close level's tenth).
// userData.bake: { spans (each piece's run of points and its near level), uv (each point's place on its piece's picture) }: bake-atlas.js
// writes where each picture went into the points' gsBake.
const BAKED = { 2: 10, 3: 11, 6: 12 }, BAKED_SOLID = 13;
// (how tall on screen, in pixels, a person is drawn at the near level below, and back at the close level above)
const NEAR_PX = [700, 820];
export function nearLevel(pieces, offs, seam, L, close) {
  // A seam can add vertices, never triangles. Remap the pieces straight into
  // one index list and keep their order within each material.
  const size = pieces.reduce((sum, p, pi) => sum + (p.near || seam[pi]).I.length, 0);
  const src = [], tw = [], sh = [], uv = [], tris = new Uint32Array(size), spans = [];
  let cursor = 0;
  for (let pi = 0; pi < pieces.length; pi++) {
    const p = pieces[pi], nr = p.near, sm = seam[pi], start = src.length, at = offs[pi];
    let I;
    if (nr) { for (let j = 0; j < nr.src.length; j++) { src.push(at + nr.src[j]); tw.push(-1); sh.push(0); uv.push(nr.uv[j * 2], nr.uv[j * 2 + 1]); } I = nr.I; }
    else { const k = p.n + sm.n; for (let j = 0; j < k; j++) { src.push(at + j); tw.push(-1); sh.push(0); uv.push(0, 0); } I = sm.I; }
    const J = tris.subarray(cursor, cursor + I.length);
    cursor += I.length;
    for (let t = 0; t < I.length; t++) J[t] = start + I[t];
    if (nr) {
      const twins = new Map();
      const twin = (j, k, size, shift) => {
        // Three grain directions and the same 7-bit tile size as tw.
        // Stitch offsets can have either sign and use separate string keys.
        const key = k < 0 ? j + ',' + shift : j * 512 + k * 128 + size;
        let w = twins.get(key);
        if (w === undefined) { w = src.length; twins.set(key, w); src.push(src[j]); tw.push(k < 0 ? tw[j] : k * 128 + size); sh.push(sh[j] + shift); uv.push(uv[j * 2], uv[j * 2 + 1]); }
        return w;
      };
      // Reuse the three corners for the whole piece. Seam twins never
      // change a corner's source point, only its grain and stitch offset.
      const g = [0, 0, 0], lay = [0, 0, 0], V = [0, 0, 0];
      for (let t = 0; t < J.length; t += 3) {
        // the grain: a triangle whose corners lie it on different ways takes the way it faces itself (as seams() does for the close level)
        g[0] = src[J[t]]; g[1] = src[J[t + 1]]; g[2] = src[J[t + 2]];
        const k0 = L.cls[g[1]] === L.cls[g[2]] ? L.cls[g[1]] : L.cls[g[0]];
        if (GRAIN[k0]) {
          for (let e = 0; e < 3; e++) lay[e] = sm.lay[g[e] - at] ?? 0;
          const sc = TILES(k0); let k = lay[0];
          if (k !== lay[1] || k !== lay[2]) {
            const P = L.P, a = g[0] * 3, b = g[1] * 3, c = g[2] * 3, ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2], vx = P[c] - P[a], vy = P[c + 1] - P[a + 1], vz = P[c + 2] - P[a + 2];
            const fx = abs(uy * vz - uz * vy), fy = abs(uz * vx - ux * vz), fz = abs(ux * vy - uy * vx); k = fy >= fx && fy >= fz ? 0 : fx >= fz ? 1 : 2;
          }
          for (let e = 0; e < 3; e++) if (lay[e] !== k || TILES(L.cls[g[e]]) !== sc) J[t + e] = twin(J[t + e], k, sc, 0);
        }
        // the seams' stitches: corners brought within a stitch of the others (evenStitches)
        for (let e = 0; e < 3; e++) V[e] = L.TU[g[e] * 4 + 3] + sh[J[t + e]];
        const spread = Math.max(V[0], V[1], V[2]) - Math.min(V[0], V[1], V[2]);
        if (spread >= 3) {
          const P = L.P, d = (a, b) => Math.hypot(P[a * 3] - P[b * 3], P[a * 3 + 1] - P[b * 3 + 1], P[a * 3 + 2] - P[b * 3 + 2]), q = g;
          if (spread >= 1.6 * Math.max(d(q[0], q[1]), d(q[1], q[2]), d(q[2], q[0])) / SEAM.L + 2) {
            const on = [0, 1, 2].filter(e => L.TU[q[e] * 4 + 2] !== .5).map(e => V[e]).sort((x, y) => x - y);
            if (on.length) { const ref = on[(on.length - 1) >> 1]; for (let e = 0; e < 3; e++) { const m = Math.round(ref - V[e]); if (m && abs(ref - V[e]) >= 1.5) J[t + e] = twin(J[t + e], -1, 0, m); } }
          }
        }
      }
    }
    spans.push({ start, count: src.length - start, near: nr || null });
  }
  // A twin changes its grain or stitch, never its normal, colour or bones.
  // Copy those lists from the close level after packing it once.
  const n = src.length, wear = L.WR && new Uint8Array(n);
  // A custom outfit can push just the close level over a packing limit.
  // In that case let slim() choose the near level's own precision as before.
  const attr = close.attributes, packed = close.userData.gsSlim;
  const separate = packed && (attr.skinIndex.array.BYTES_PER_ELEMENT > 1 ||
    (typeof Float16Array !== 'undefined' && attr.color.array.BYTES_PER_ELEMENT > 2));
  const A = pickLists(separate ? { attributes: L.attrs } : close, ['position', 'normal', 'color', 'skinIndex', 'skinWeight'], src);
  const P = A.position.array, U = new Float32Array(n * 2), TB = new Float32Array(n * 4), GB = new Float32Array(n * 3);
  for (let j = 0; j < n; j++) {
    const v = src[j];
    if (wear) wear[j] = L.WR[v];
    for (let k = 0; k < 4; k++) TB[j * 4 + k] = L.TU[v * 4 + k];
    TB[j * 4 + 3] += sh[j];
    if (tw[j] >= 0) { const k = tw[j] >> 7, sc = tw[j] & 127, x = P[j * 3], y = P[j * 3 + 1], z = P[j * 3 + 2]; U[j * 2] = (k === 1 ? z : x) * sc; U[j * 2 + 1] = (k ? y : z) * sc; }
    else { U[j * 2] = L.U[v * 2]; U[j * 2 + 1] = L.U[v * 2 + 1]; }
  }
  // (a face's hairs kept at the near level, each as much wider as there are fewer: its ring's reach, gsThin and uv1's first, hairRings)
  for (const sp of spans) if (sp.near?.rod) for (let j = 0; j < sp.near.src.length; j++) { const w = sp.near.rod[j]; if (w) { const k = (sp.start + j) * 4; TB[k] *= w; TB[k + 1] *= w; TB[k + 2] *= w; } }
  // the groups: by material, the baked ones for cloth, leather and hair
  const groups = new Uint8Array(size / 3), counts = new Uint32Array(BAKED_SOLID + 1);
  for (let t = 0; t < size; t += 3) {
    const a = src[tris[t]], b = src[tris[t + 1]], c = src[tris[t + 2]], k = L.cls[b] === L.cls[c] ? L.cls[b] : L.cls[a];
    const group = k === HAIRK && L.whole(a, b, c) ? BAKED_SOLID : BAKED[k] ?? k;
    groups[t / 3] = group; counts[group] += 3;
  }
  const g = new BufferGeometry(), tb = new InterleavedBuffer(TB, 4);
  g.setAttribute('position', A.position); g.setAttribute('normal', A.normal); g.setAttribute('color', A.color);
  g.setAttribute('uv', new BufferAttribute(U, 2)); g.setAttribute('skinIndex', A.skinIndex); g.setAttribute('skinWeight', A.skinWeight);
  g.setAttribute('gsThin', new InterleavedBufferAttribute(tb, 2, 0)); g.setAttribute('uv1', new InterleavedBufferAttribute(tb, 2, 2)); g.setAttribute('gsBake', new BufferAttribute(GB, 3));
  const all = n > 65535 ? new Uint32Array(size) : new Uint16Array(size);
  for (let i = 0, start = 0; i < counts.length; i++) {
    const len = counts[i];
    if (len) g.addGroup(start, len, i);
    counts[i] = start; start += len;
  }
  for (let t = 0; t < size; t += 3) {
    const group = groups[t / 3], j = counts[group];
    all[j] = tris[t]; all[j + 1] = tris[t + 1]; all[j + 2] = tris[t + 2];
    counts[group] += 3;
  }
  g.setIndex(new BufferAttribute(all, 1));
  g.boundingSphere = new Sphere(new Vector3(0, .95, 0), 1.3); g.name = 'human:near';
  g.userData.bake = { spans, uv: Float32Array.from(uv) };
  if (wear) g.userData.wear = wear;   // (which garment each point is: dress)
  if (separate || !packed) return slim(g, { force: true });
  const points = attr.position.count || 1;
  g.userData.gsSlim = { lists: [...packed.lists], was: packed.was / points * n, now: packed.now / points * n };
  return counted(g);
}
// what it is drawn with: one material for every person's body, so their shadows share one shader (only its depth is ever drawn)
let BODY_MAT = null;
const bodyMat = () => BODY_MAT ||= Object.assign(pbr('#808080', { rough: 1 }), { name: 'human shadow body' });

// people move the lifelike way: feet that roll, hips and shoulders that turn, a back and a neck that bend along their length
// (and breathe: the chest and belly bones rise and fall, the belly settles behind the hips; the rig steps it)
const rigOf = (B, scale, body, sp, n = 0) => {
  const rig = new Rig(B, { height: 1.8, poses: LIFELIKE, weight: 1, size: scale, full: true, body, momentum: true, follow: true }); rig.feet = [B.footL, B.footR];
  if (sp && B.chest) rig.breath = new Breath(B, { fem: sp.fem, fat: sp.face.fat ?? (sp.build.waist > 1.05 ? .7 : .5), muscle: sp.build.muscle ?? .45 });
  if (sp) rig.manner = new Manner(rig, body, { seed: n ? (sp.o.seed ?? '') + '/' + n : sp.o.seed ?? null, age: sp.face.age ?? 30, fat: sp.face.fat ?? (sp.build.waist > 1.05 ? .7 : .5), muscle: sp.build.muscle ?? .45, fem: sp.fem });   // a walk of one's own (and moods, no two steps alike, footfalls felt, slopes)
  if (rig.breath && rig.manner) rig.breath.manner = rig.manner;   // (the temper sets how fast they breathe at rest)
  return rig;
};
/** Kit use (tests, tools): the bare skeleton a person of these options stands on, with its rig and nothing sculpted (a Group with .bones and .rig). */
export function skeleton(o = {}) {
  const sp = specOf(o), B = frameOf(sp).tree(), root = new Group(), scale = (o.scale ?? sp.tall) * (sp.fem ? .945 : 1);
  root.add(B.hips); root.scale.setScalar(scale); root.bones = B; root.rig = rigOf(B, scale, root, sp); root.face = root.rig.face = new LiveFace(root, B); root.act = root.rig.act = new Act(root, root.rig); root.updateMatrixWorld(true);
  return root;
}
const DETAIL = [.5, .75, 1, 1];   // see(): how tall a person counts as, by quality tier
// see(): the most of a head's hair strands drawn, by quality tier (the rest drawn as that much thicker: human-strands.js); HD.strandShare, when
// set, in its place (0..1: the tour's "Hair only" times each, src/detail-scenes.js hair). Not yet timed on a phone: a guess until it is
const STRANDS = [.25, .5, 1, 1];
const DEF = { skin: '#d9ab86', hair: '#3b2a1a', eyes: '#141416', iris: '#5a7a9a', lips: '#a8665c' };
// ---- looks: 'clean' (a simpler, friendlier face, the kit's people as they always were) or 'real' (a face as real as the kit can make it:
// life-size eyes, a real jaw, the folds and hollows of a real face, its age and weight, and from a seed a face of its own). Each person's own option.
const LOOKS = ['clean', 'real'];
const LOOK = 'clean';   // (each person's own: one game setting it for all would carry over into the next game in the feed)
// a seeded random number (0..1) maker: the same seed, the same person on every phone
const rngOf = seed => { let h = 2166136261 >>> 0; for (const c of String(seed)) h = Math.imul(h ^ c.charCodeAt(0), 16777619); let a = h >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };
// skin from very fair to very dark (each a little warmer or cooler), hair and eyes as they come with it
const SKINS = ['#f3d6c4', '#ecc6a8', '#e2b496', '#d4a07c', '#c48c64', '#ac7450', '#8e5a3a', '#6e4429', '#55321e', '#3c2216'];
const HAIRS = { dark: ['#141210', '#1e1712', '#2a1c12', '#3b2a1a'], light: ['#141210', '#2a1c12', '#3b2a1a', '#5a3c22', '#6a4a2c', '#8a6a42', '#b89a68', '#7a3418'] };
const IRISES = { dark: ['#2a1810', '#3a2416', '#2e1c10', '#4a3020'], light: ['#3a2416', '#4a3020', '#5a7a9a', '#4a6a3a', '#6a8090', '#5a4028', '#7a8ea0'], brown: ['#2a1810', '#3a2416', '#2e1c10', '#4a3020', '#5a4028'], pale: ['#5a7a9a', '#4a6a3a', '#6a8090', '#7a8ea0', '#5e6a48'] };
// (how often eyes are blue, green or grey by heritage (f.kin), about as among real people: half of Europeans, a few in the Middle East, almost
// none elsewhere, and fewer in a mix (pale eyes are recessive) or with dark skin. By skin tone alone, fair-skinned East Asian faces had come out blue-eyed three times in seven)
const PALE = { european: .55, 'middle-eastern': .1, 'east-asian': .002, african: .001 };
/**
 * A real face's heritage: which of the fits of each sex and heritage its head takes (human-fit.js kinTable: the middle of each of the four
 * groups GNM Head was learned from), as { african, 'east-asian', european, 'middle-eastern' } weights summing to 1. The game's own
 * (o.heritage: one of those, or weights of them; false: none, the head scan's fit as before); else, for a person with a seed or a skin,
 * one or two of them drawn from the seed, the likelier those that go with how dark the skin is, the way hair and eyes are; else none.
 * Drawn from a seed of its own, so faces seeded before it was added keep the rest of their measures.
 */
function kinOf(o, tone) {
  const h = o.heritage;
  if (h === false) return null;
  const norm = w => { let t = 0; for (const k of KIN) t += Math.max(0, +w[k] || 0); if (!(t > 0)) return null; const out = {}; for (const k of KIN) { const v = Math.round(Math.max(0, +w[k] || 0) / t * 20) / 20; if (v > 0) out[k] = v; } return out; };
  if (typeof h === 'string') return KIN.includes(h) ? { [h]: 1 } : null;
  if (h && typeof h === 'object') return norm(h);
  if (o.seed == null && !o.skin) return null;
  // how dark (0 the fairest of SKINS, 1 the darkest), and how likely each is with it (more than one always can be)
  const t = tone != null ? tone / (SKINS.length - 1) : Math.max(0, Math.min(1, (.86 - new Color(o.skin).getHSL({}).l) / .7));
  const like = { european: 1 - ss(.25, .6, t) * .95, 'middle-eastern': ss(.08, .3, t) * (1 - ss(.55, .8, t) * .9), 'east-asian': .85 * (1 - ss(.35, .6, t) * .95), african: .05 + ss(.45, .75, t) };
  const r = rngOf('kin:' + (o.seed ?? JSON.stringify([o.sex, o.skin, o.hair, o.age]))), pick = (skip) => { let sum = 0; for (const k of KIN) if (k !== skip) sum += like[k]; let x = r() * sum; for (const k of KIN) if (k !== skip && (x -= like[k]) <= 0) return k; return KIN.find(k => k !== skip); };
  const a = pick(null);
  if (r() > .3) return { [a]: 1 };
  const b = pick(a), w = Math.round((.2 + .3 * r()) * 20) / 20;
  return norm({ [a]: 1 - w, [b]: w });
}
/**
 * A real face's measures, and its colouring where the game gave none: from the seed (or the game's own face), with its age and weight
 * worked into them (older: thinner lips, a longer nose, bigger ears, lids that hang lower and open less).
 */
export function realFace(o, fem, base) {
  const r = rngOf(o.seed ?? JSON.stringify([o.sex, o.skin, o.hair, o.age])), g = (k = 1) => (r() + r() + r() - 1.5) * k * 1.15, has = o.seed != null;
  const age = Math.max(16, Math.min(95, o.age ?? (has ? Math.round(20 + 45 * r()) : 30))), a = ss(24, 78, age), fat = Math.max(0, Math.min(1, o.weight ?? (has ? .5 + g(.17) : .5)));
  const vary = (v, k) => has ? v * (1 + g(k)) : v;
  const f = {
    ...base, real: 1, es: 1, age, fat, jaw: vary(base.jaw, .06), chin: vary(base.chin, .07), brow: vary(base.brow, .1), nose: vary(base.nose, .06) * (1 + .05 * a), lips: vary(base.lips * 1.12, .1) * (1 - .22 * a),
    cheeks: has ? base.cheeks + g(.25) : base.cheeks, eyes: vary(base.eyes * (fem ? .97 : 1), .04) * (1 - .07 * a), noseW: vary(1, .08), bridge: vary(1, .12), tip: has ? Math.max(-1, Math.min(1, g(.6))) : 0,
    tilt: has ? g(.045) : 0, lidFold: Math.max(0, Math.min(1, (has ? .3 + g(.28) : .3) + .3 * a)), faceW: vary(1, .035), ears: vary(1, .07) * (1 + .08 * a), asym: has ? .3 + .6 * r() : .3, aseed: has ? Math.floor(r() * 1e3) / 1e2 : 0, freckles: has && r() < .35 ? .3 + .7 * r() : 0,
    ...(o.face || {}),
  };
  for (const k in f) if (typeof f[k] === 'number' && k !== 'age') f[k] = Math.round(f[k] * 1e4) / 1e4;   // (a few figures: the face names the saved shape)
  const tone = o.skin ? null : has ? Math.min(SKINS.length - 1.001, r() * SKINS.length) : null;
  { const kin = kinOf(o, tone); if (kin) f.kin = kin; }
  if (o.gnm ?? GNM_ON) {
    // a face from GNM Head (human-gnm.js): its whole shape, its eyes, its mouth and its nose from one of that model's heads of this sex and
    // heritage, drawn from the seed (with no seed, the middle of them); its eyes life size, open and set as that head's are
    const c = gnmDraw(fem, f.kin || null, has ? rngOf('gnm:' + o.seed) : null);
    f.gnm = { c, ...gnmMarks(c, [0, EYE[1], EYE[2]]) }; f.es = 1; f.eyes = o.face?.eyes ?? 1; f.tilt = o.face?.tilt ?? 0;
  }
  const dark = tone != null ? tone > 5.5 : o.skin ? new Color(o.skin).getHSL({}).l < .38 : false, pickOf = l => l[Math.floor(r() * l.length)];
  const skin = tone == null ? null : '#' + new Color(SKINS[Math.floor(tone)]).lerp(new Color(SKINS[Math.ceil(tone)]), tone % 1).getHexString();
  let hair = o.hair === undefined && has ? pickOf(dark ? HAIRS.dark : HAIRS.light) : undefined;
  const grey = ss(38, 72, age) * (.55 + .45 * r());
  if (hair && grey > 0) hair = '#' + new Color(hair).lerp(new Color('#b8b6b0'), grey).getHexString();
  let iris = null;
  if (o.iris === undefined && has) { const k = f.kin; if (k) { let pl = 0; for (const n in k) pl += k[n] * (PALE[n] ?? .3); pl *= (dark ? .3 : 1) * (k.european > 0 && k.european < .5 ? .35 : 1); iris = pickOf(r() < pl ? IRISES.pale : IRISES.brown); } else iris = pickOf(dark ? IRISES.dark : IRISES.light); }
  return { f, skin, hair, iris };
}
/**
 * A real body's build from the seed (or the game's own): from the person's weight, age and how muscular they are (o.muscle 0..1, from the seed
 * when not given), where each puts on or takes off: a heavy man's at the waist first, a heavy woman's at the hips and thighs, and both
 * fuller in the arms and the chest; muscle broadens the shoulders, deepens the chest, thickens the arms and leaves the waist; age thickens
 * the waist and narrows the shoulders a little. And how tall (tall: 1 as made, from the seed when it is given and the game gave no scale).
 */
export function realBody(o, fem, f) {
  const r = rngOf('body:' + (o.seed ?? JSON.stringify([o.sex, o.skin, o.hair, o.age]))), g = (k = 1) => (r() + r() + r() - 1.5) * k * 1.15, has = o.seed != null;
  const fat = ((f.fat ?? .5) - .5) * 2, a = ss(24, 78, f.age ?? 30), mu = Math.max(0, Math.min(1, o.muscle ?? (has ? (fem ? .3 : .45) + g(.2) : fem ? .3 : .45))), m = mu - (fem ? .3 : .45);
  const k3 = v => Math.round(v * 1e3) / 1e3;   // (a few figures: the build names the saved sculpt)
  return {
    muscle: k3(mu),
    build: {
      shoulders: k3((fem ? .9 : 1) * (1 + .16 * m + (has ? g(.028) : 0) - .025 * a)),
      chest: k3((fem ? .92 : 1) * (1 + .09 * fat + .14 * m)),
      waist: k3((fem ? .87 : 1) * (1 + (fem ? .15 : .24) * fat + (fem ? .05 : .08) * a - .04 * m + (has ? g(.025) : 0))),
      hips: k3((fem ? 1.04 : 1) * (1 + (fem ? .14 : .07) * fat + (has ? g(.025) : 0))),
      limbs: k3((fem ? .88 : 1) * (1 + .12 * fat + .12 * m + (has ? g(.02) : 0))),
      // (a heavy man carries it in front, low, more with age; a heavy woman more on her hips and thighs, a little in front)
      belly: k3(Math.max(0, fat + (has ? g(.12) : 0)) * (fem ? .45 : 1) * (.55 + .45 * a)),
      bust: fem ? k3(Math.max(.6, 1 + .35 * fat + (has ? g(.15) : 0))) : 0,
    },
    tall: has && o.scale == null ? k3(1 + g(.032)) : 1,
  };
}
export function specOf(o) {
  const fem = o.sex === 'f' || o.sex === 'female', g = o.girth ?? 1, real = (LOOKS.includes(o.look) ? o.look : LOOK) === 'real';
  const build = { shoulders: fem ? .9 : 1, chest: (fem ? .92 : 1) * g, waist: (fem ? .87 : 1) * g, hips: (fem ? 1.04 : 1) * g ** .5, limbs: fem ? .88 : 1, bust: fem ? 1 : 0, neck: fem ? .8 : .92, ...(o.build || {}) };
  const of = o.outfit || {}, top = { kind: 'shirt', colour: o.body ?? '#3a6ea5', sleeves: o.sleeves ?? (of.top?.kind === 'tee' ? 'short' : 'long'), pockets: 0, buttons: null, collar: undefined, ...(of.top || {}) };
  if (LOOSE[top.kind]) top.collar = false;   // (a T-shirt and a hoodie are round-necked: a hoodie's hood lies round the back of it)
  if (top.kind === 'tunic') { top.pockets ??= 4; } if (top.collar === undefined) top.collar = top.kind === 'shirt' ? false : null;
  const legs = { kind: 'trousers', colour: o.legs ?? '#2b2b38', ...(of.legs || {}) }, feet = { kind: 'shoes', colour: o.shoes ?? '#1a1a1a', ...(of.feet || {}) };
  let face = { jaw: o.jaw ?? (fem ? .94 : 1), chin: fem ? .9 : 1, brow: fem ? .62 : .82, nose: o.nose ?? (fem ? .86 : 1), lips: fem ? 1.12 : 1, cheeks: 1, eyes: fem ? 1.08 : 1, soft: fem ? 1 : 0, ...(o.face || {}) };
  let seeded = null, body = null;
  if (real) {
    // a real neck is fuller than the clean one's (and a heavy person's fuller still)
    seeded = realFace(o, fem, face); face = seeded.f; if (!o.build?.neck) build.neck = (fem ? .87 : 1.02) * (1 + .1 * (face.fat - .5) * 2);
    // and a body to go with the face: its build from its weight, age and muscle (the game's own build and girth still win)
    body = realBody(o, fem, face); for (const k in body.build) if (o.build?.[k] == null) build[k] = body.build[k] * (k === 'hips' ? g ** .5 : k === 'chest' || k === 'waist' ? g : 1);
    build.muscle = o.build?.muscle ?? body.muscle; if (!o.build?.neck) build.neck = Math.round(build.neck * (1 + .1 * (build.muscle - (fem ? .3 : .45))) * 1e3) / 1e3;   // (and a muscled neck is thicker)
    o = { ...o, skin: realSkin(o.skin ?? seeded.skin ?? DEF.skin), hair: o.hair === undefined ? seeded.hair ?? undefined : o.hair, iris: o.iris ?? seeded.iris ?? undefined };
  }
  const hat = of.hat ? { kind: 'helmet', ...of.hat } : null;
  // (how muddy the clothes are low down: a soldier's or a farmhand's, as the kit's people always were; street clothes in a town are kept clean)
  const street = LOOSE[top.kind] || legs.kind === 'jeans' || legs.kind === 'slacks' || feet.kind === 'trainers' || !!of.jacket, dirt = Math.max(0, Math.min(1, of.dirt ?? (street ? .12 : 1)));
  // a jacket worn open over the top (human-shapes.js JACKETS: 'denim', 'leather', 'bomber', 'blazer')
  const jacket = of.jacket ? { colour: '#2f4a6e', ...of.jacket, kind: JACKETS[of.jacket.kind] ? of.jacket.kind : 'denim' } : null;
  return { hairStrands: o.hairStrands, stubble: fem ? 0 : o.stubble ?? .35, dirt, jacket, build, top, legs, feet, face, hat, belt: of.belt || null, web: of.webbing || null, extras: of.extras || {}, pack: of.pack || null, gear: o.gear || [], armour: of.armour || null, hands: o.hands || 'open', gloves: of.gloves || null,
    hair: o.hair === null ? null : o.hair ?? DEF.hair, hairStyle: o.hairStyle || 'short', curl: real ? curlOf(o, face) : 0, moustache: !!o.moustache, beard: o.beard === true ? .6 : Math.max(0, Math.min(1.5, +o.beard || 0)), fem, tall: body?.tall ?? 1, o };
}
// how a real face's hair curls (human-strands.js CURLS): what the game asks (hairTexture: 'straight' | 'wavy' | 'curly' | 'coily', or 0..1), else by
// the face's heritage, as hair grows: Afro-textured hair coils, and some of every other heritage's hair waves (from the seed)
function curlOf(o, f) {
  const t = o.hairTexture;
  if (typeof t === 'number') return Math.max(0, Math.min(1, t));
  if (typeof t === 'string' && t in CURLS) return CURLS[t];
  // (curls asked for by the style: an Afro coils, curls curl, whatever the face)
  if (o.hairStyle === 'afro') return CURLS.coily;
  if (o.hairStyle === 'curly') return Math.max(CURLS.curly, f.kin?.african >= .5 ? CURLS.coily : 0);
  const af = f.kin?.african || 0;
  if (af >= .5) return CURLS.coily;
  if (af > .2) return CURLS.curly;
  const r = rngOf('curl:' + (o.seed ?? JSON.stringify([o.sex, o.skin, o.hair, o.age])))();
  return o.seed != null && r < .22 ? CURLS.wavy : 0;
}
// How far each point is from the nearest point of a head's hair (the sculpted hair's surface; kind 'skin': of its skin), up to 2 cm: a grid of 8 mm cells, each
// point looked for in its cell and the ones round it.
export function hairGrid(p, slots, kind = 'hair') {
  // Wrap every 32 cells (25.6 cm). Distant points can share a bucket
  // but their actual distance always excludes them from the shade.
  const C = .008, G = new Array(32 * 32 * 32);
  const row = (a, b) => ((a & 31) << 10) | ((b & 31) << 5);
  const key = (a, b, c) => a * 73856093 ^ b * 19349663 ^ c * 83492791;
  let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity;
  const seen = new Set();   // (one point in each 2 mm: the hair's surface is finer than the shade needs)
  for (let i = 0; i < p.n; i++) {
    if (slots[p.slot[i]].a !== kind) continue;
    const x = p.P[i * 3], y = p.P[i * 3 + 1], z = p.P[i * 3 + 2];
    const f = key(Math.floor(x / .002), Math.floor(y / .002), Math.floor(z / .002));
    if (seen.has(f)) continue;
    seen.add(f);
    x0 = Math.min(x0, x); x1 = Math.max(x1, x);
    y0 = Math.min(y0, y); y1 = Math.max(y1, y);
    z0 = Math.min(z0, z); z1 = Math.max(z1, z);
    const k = row(Math.floor(x / C), Math.floor(y / C)) | (Math.floor(z / C) & 31);
    (G[k] ??= []).push(x, y, z);
  }
  // Neighbouring vertices often land in the same cell. Reuse the lists
  // from the 125 grid lookups, still testing distances to the actual point.
  // Direct mapping bounds the scratch space even for very long hair.
  const cells = new Array(512);
  return (x, y, z) => {
    if (x < x0 - .02 || y < y0 - .02 || z < z0 - .02 || x > x1 + .02 || y > y1 + .02 || z > z1 + .02) return .02;
    const a = Math.floor(x / C), b = Math.floor(y / C), c = Math.floor(z / C);
    const slot = key(a, b, c) & 511;
    let cell = cells[slot];
    if (!cell || cell.a !== a || cell.b !== b || cell.c !== c) {
      const lists = [];
      for (let i = -2; i <= 2; i++) for (let j = -2; j <= 2; j++) {
        const start = row(a + i, b + j);
        for (let k = -2; k <= 2; k++) {
          const L = G[start | ((c + k) & 31)];
          if (L) lists.push(L);
        }
      }
      cells[slot] = cell = { a, b, c, lists };
    }
    let best = .02 * .02;
    for (let i = 0; i < cell.lists.length; i++) {
      const L = cell.lists[i];
      for (let q = 0; q < L.length; q += 3) {
        const dx = L[q] - x, dy = L[q + 1] - y, dz = L[q + 2] - z, d = dx * dx + dy * dy + dz * dz;
        if (d < best) best = d;
      }
    }
    return Math.sqrt(best);
  };
}
// an eye's colours, band by band from the pupil out (human-shapes.js eyeball()): the pupil, the iris (paler and warmer by the pupil, darker
// at its edge), the dark ring round it, and the white (greyer by the iris, pinker far round, where the lids' corners are)
function eyeColours(pupil, iris) {
  const p = new Color(pupil), i = new Color(iris), w = new Color('#bdb3a8');   // (the white: never white, a soft warm grey that its shade and veins darken)
  // (a dark iris is not near black: a brown one is a deep brown with amber in it, about an eighth as bright as the white. Asked darker than
  // that, it came out so dark that the faint sky in the cornea over it was all that showed, and brown eyes read as grey glass)
  const lum = .2126 * i.r + .7152 * i.g + .0722 * i.b, floor = .075; if (lum < floor) { const hsl = { h: 0, s: 0, l: 0 }; i.multiplyScalar(floor / Math.max(1e-4, lum)); i.getHSL(hsl); i.setHSL(hsl.h, Math.min(1, hsl.s * 1.15), hsl.l); }
  return [p, i.clone().lerp(new Color('#d6b47c'), .12).multiplyScalar(.56), i.clone().multiplyScalar(.44), i.clone().multiplyScalar(.3), i.clone().multiplyScalar(.12).lerp(new Color('#1a1512'), .6), w.clone().lerp(new Color('#8f98a2'), .3), w, w.clone().lerp(new Color('#c9a096'), .4)];
}
// A real face's wet eyes, a mesh of their own over the eyes that adds only its shine (MATS.wet), so the eye shows through it: over each eye
// the clear cornea, a cap over the iris more sharply curved than the ball (as eyeball() makes its normals: the wet highlight on it is small
// and slides as the eye turns), running on into the film of tears over the white, on that eye's bone; and along each lower lid, where its edge
// meets the eye, the line of tears that lies there, on that lower lid's bone. bones: the skeleton's bone names (each point's bone by its place).
const wets = new Map();
function wetOf(f, bones) {
  const es = esOf(f), r = .0122 * es, E = eyeOf(f), key = JSON.stringify([f.eyes, es, f.tilt || 0, bones.indexOf('eyeL'), bones.indexOf('eyeR'), bones.indexOf('head'), bones.indexOf('lowLidL'), bones.indexOf('lowLidR'), E, f.gnm?.rim]);
  let g = wets.get(key); if (g) return g;
  const P = [], N = [], SI = [], I = [], LIMB = 34 * .86 * PI / 180, n = 36, rim = eyeRim(f.eyes, es, f.tilt || 0, !!f.real, f.gnm), e = [0, 0];
  const sin = Math.sin, cos = Math.cos;
  for (const [s, bone] of [[1, 'eyeL'], [-1, 'eyeR']]) {
    const c = [s * E[0], HC[1] + E[1], HC[2] + E[2]], bi = Math.max(0, bones.indexOf(bone)), base = P.length / 3, rings = [0, 5, 10, 15, 20, 24, 27, 29.24, 32, 38, 46, 56, 68, 82, 100];
    for (const deg of rings) for (let i = 0; i < n; i++) {
      const a = deg * PI / 180, t = i / n * PI * 2, u = Math.min(1, a / LIMB), up = (1 - u * u) ** 2, slope = -4 * u * (1 - u * u) / LIMB, rr = r + .00025 * up + .00005, q = .0011 * slope / r;
      const ex = sin(a) * cos(t), ey = sin(a) * sin(t), ez = cos(a), nx = ex - q * cos(a) * cos(t), ny = ey - q * cos(a) * sin(t), nz = ez + q * sin(a), nl = Math.hypot(nx, ny, nz);
      P.push(c[0] + ex * rr, c[1] + ey * rr, c[2] + ez * rr); N.push(nx / nl, ny / nl, nz / nl); SI.push(bi);
    }
    for (let q = 0; q < rings.length - 1; q++) for (let i = 0; i < n; i++) { const a = base + q * n + i, b = base + q * n + (i + 1) % n; I.push(a, b + n, b, a, a + n, b + n); }
    // the line of tears: a thin tube along the lower lid's edge, as far as the eye reaches under it
    const lb = bones.indexOf(s > 0 ? 'lowLidL' : 'lowLidR'), hb = lb >= 0 ? lb : Math.max(0, bones.indexOf('head')), path = [];   // (on the lower lid's bone: it rises with the lid in a smile)
    for (let k = 0; k <= 24; k++) {
      const t = -.9 + 1.82 * k / 24; rim.edge(t, false, e); const dx = e[0] - E[0], dy = e[1] - E[1], d2 = dx * dx + dy * dy; if (d2 > (.97 * r) ** 2) continue;
      const dz = Math.sqrt(r * r - d2), k2 = (r + .00012) / r; path.push([s * (E[0] + dx * k2), HC[1] + E[1] + dy * k2, HC[2] + E[2] + dz * k2, Math.sin(PI * k / 24) ** .5]);
    }
    const b0 = P.length / 3;
    for (let k = 0; k < path.length; k++) {
      const p = path[k], p0 = path[Math.max(0, k - 1)], p1 = path[Math.min(path.length - 1, k + 1)], T = [p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]], tl = Math.hypot(...T) || 1; T[0] /= tl; T[1] /= tl; T[2] /= tl;
      const R = [p[0] - c[0], p[1] - c[1], p[2] - c[2]], rl = Math.hypot(...R); R[0] /= rl; R[1] /= rl; R[2] /= rl;   // (round the tube: out from the eye, and across)
      const B = [T[1] * R[2] - T[2] * R[1], T[2] * R[0] - T[0] * R[2], T[0] * R[1] - T[1] * R[0]], tr = .00034 * es * p[3];   // (a third of a millimetre: thinner, the line of tears hardly caught the light)
      for (let v = 0; v < 4; v++) { const an = v * PI / 2, nx = R[0] * cos(an) + B[0] * sin(an), ny = R[1] * cos(an) + B[1] * sin(an), nz = R[2] * cos(an) + B[2] * sin(an); P.push(p[0] + tr * nx, p[1] + tr * ny, p[2] + tr * nz); N.push(nx, ny, nz); SI.push(hb); }
    }
    for (let k = 0; k < path.length - 1; k++) for (let v = 0; v < 4; v++) { const a = b0 + k * 4 + v, b = b0 + k * 4 + (v + 1) % 4; I.push(a, b, b + 4, a, b + 4, a + 4); }
  }
  g = new BufferGeometry(); const m = P.length / 3, W = new Float32Array(m * 4), J = new Uint16Array(m * 4); for (let i = 0; i < m; i++) { J[i * 4] = SI[i]; W[i * 4] = 1; }
  g.setAttribute('position', new BufferAttribute(new Float32Array(P), 3)); g.setAttribute('normal', new BufferAttribute(new Float32Array(N), 3));
  g.setAttribute('skinIndex', new BufferAttribute(J, 4)); g.setAttribute('skinWeight', new BufferAttribute(W, 4)); g.setIndex(I);
  g.boundingSphere = new Sphere(new Vector3(0, .95, 0), 1.3); wets.set(key, g); return g;
}
// A real face's shadow over its eyes, a mesh of its own just over the wet film (MATS.occ: black, as see-through as each point says), as real
// eyes have from their lids and lashes: darkest along the upper lid's edge and fading over a few millimetres down the eye, a little along
// the lower lid and into each corner. Its upper part rides on the upper lid's bone (down in a blink, up as the eye looks up), the rest on the
// head's. Without it the whites and the iris were lit right up to the lid, which reads as a doll's glass eye.
const occs = new Map();
function occOf(f, bones) {
  const es = esOf(f), r = .0122 * es, E = eyeOf(f), key = JSON.stringify([f.eyes, es, f.tilt || 0, bones.indexOf('lidL'), bones.indexOf('lidR'), bones.indexOf('head'), E, f.gnm?.rim]);
  let g = occs.get(key); if (g) return g;
  const rim = eyeRim(f.eyes, es, f.tilt || 0, true, f.gnm), at = [0, 0, 0], P = [], C = [], J = [], W = [], I = [], n = 40, rings = [0, 6, 12, 18, 24, 30, 36, 42, 48, 54, 60], head = Math.max(0, bones.indexOf('head'));
  for (const [s, lb] of [[1, 'lidL'], [-1, 'lidR']]) {
    const c = [s * E[0], HC[1] + E[1], HC[2] + E[2]], li = bones.indexOf(lb), base = P.length / 3, rr = r + .0006;
    for (const deg of rings) for (let i = 0; i < n; i++) {
      const a = deg * Math.PI / 180, t = i / n * Math.PI * 2, ex = Math.sin(a) * Math.cos(t), ey = Math.sin(a) * Math.sin(t), ez = Math.cos(a);
      P.push(c[0] + ex * rr, c[1] + ey * rr, c[2] + ez * rr);
      rim.at(E[0] + s * ex * rr, E[1] + ey * rr, at);   // (across the opening, and how far outside its upper and lower edges)
      const up = ss(-.0052 * es, .0002 * es, at[1]), low = ss(-.0024 * es, .0002 * es, at[2]), corner = ss(.55, 1, Math.abs(at[0]));
      const inside = ss(.0012 * es, 0, Math.max(at[1], at[2])) * ss(1.12, .98, Math.abs(at[0]));   // (none of it beyond the opening, where it could show through the skin of the lids and cheek)
      // (a real eye sits in its socket under the brow and the lashes: all of it a little in shade, the upper lid and its lashes throwing a band of
      // it over the top of the iris and the white, deepest at the lid, and the corners darker. Shadow only along the very edge had left the
      // whites lit right up to the lid, a doll's glass eye: games lay this over the eye for the same reason, an 'eye occlusion' mesh)
      const sh = 1 - (1 - .14) * (1 - .62 * up ** 1.4) * (1 - .4 * low ** 1.3) * (1 - .34 * corner);   // (the lower lid's: deeper, as a real lid's edge stands over the eye; lit up to it, the eye had sat in the cheek like a doll's)
      C.push(0, 0, 0, inside * Math.min(.82, sh));
      const wl = li >= 0 ? ss(-.0065 * es, -.001 * es, at[1]) : 0; J.push(li >= 0 ? li : head, head, 0, 0); W.push(wl, 1 - wl, 0, 0);
    }
    for (let q = 0; q < rings.length - 1; q++) for (let i = 0; i < n; i++) { const a = base + q * n + i, b = base + q * n + (i + 1) % n; I.push(a, b + n, b, a, a + n, b + n); }
  }
  g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(P), 3)); g.setAttribute('color', new BufferAttribute(new Float32Array(C), 4));
  g.setAttribute('skinIndex', new BufferAttribute(new Uint16Array(J), 4)); g.setAttribute('skinWeight', new BufferAttribute(new Float32Array(W), 4)); g.setIndex(I);
  g.boundingSphere = new Sphere(new Vector3(0, .95, 0), 1.3); occs.set(key, g); return g;
}
// a real face's lashes: darker and greyer than the hair (near black for dark or red hair), lighter only for fair or grey hair
// (and a little of the hair's own brown in them: pure near-black, they read as drawn-on spikes)
const lashColour = hair => { const h = { h: 0, s: 0, l: 0 }, c = new Color(hair || '#3b2a1a'); c.getHSL(h); return '#' + new Color('#120e0c').lerp(new Color('#6a625a'), ss(.3, .7, h.l)).lerp(c.multiplyScalar(.55), .3).getHexString(); };
// the colour of each slot for this person
// armour's colours: the plate's steel (outfit.armour.colour), leather (leather), a brigandine's cloth (cloth) and its rivets (rivets)
function armourColours(sp) {
  const a = sp.armour || {};
  return { plate: a.colour ?? '#82878e', hide: a.leather ?? '#5e3d24', padding: a.cloth ?? '#6a2226', rivet: a.rivets ?? '#c4ad72' };
}
// person.armour: what is worn on each part of the body, changed at once (each piece is on a bone of its own: the kinds not worn are there, hidden)
const HELMS = new Set(['helmet', 'nasal', 'kettle', 'sallet', 'great']);
function armourOf(list, gear, hat) {
  const bySlot = {}, worn = {};
  // (a helm is the hat: it is the head's armour, and comes off and goes on again as the hat does)
  if (hat && HELMS.has(hat) && gear.hat) { bySlot.head = { [hat]: [{ name: 'hat' }] }; worn.head = hat; }
  for (const q of list) { (bySlot[q.slot] ||= {})[q.kind] ||= []; bySlot[q.slot][q.kind].push(q); if (q.worn) worn[q.slot] = q.kind; else gear[q.name].visible = false; }
  // (what covers a bone: a hit on the spine is on the chest's armour)
  const COVER = { spine: 'chest', waist: 'chest', chest: 'chest', belly: 'chest', hips: 'chest', neck: 'head', head: 'head', armL: 'shoulders', armR: 'shoulders', elbowL: 'arms', elbowR: 'arms', foreL: 'arms', foreR: 'arms', twistL: 'arms', twistR: 'arms', handL: 'hands', handR: 'hands', legL: 'thighs', legR: 'thighs', kneeL: 'thighs', kneeR: 'thighs', shinL: 'shins', shinR: 'shins', footL: 'feet', footR: 'feet', toeL: 'feet', toeR: 'feet' };
  return {
    worn,
    pieces: list,
    /** The kinds ready for a part of the body (sculpted with the person: outfit.armour.chest: ['plate', 'leather']). */
    kinds: slot => Object.keys(bySlot[slot] || {}),
    /** Puts on a kind (one of kinds(slot)), or takes the part off (null). Instant: nothing is made. false if that kind wasn't made with the person. */
    wear(slot, kind) {
      const S = bySlot[slot]; if (!S) return kind == null;
      if (kind != null && !S[kind]) return false;
      for (const k in S) for (const q of S[k]) gear[q.name].visible = k === kind;
      if (kind == null) delete worn[slot]; else worn[slot] = kind;
      return true;
    },
    /** What is worn over a bone (a hit's bone, from a ray or a hit box): the kind, or null. */
    over(bone) { const slot = COVER[bone]; return slot && worn[slot] || null; },
  };
}
// the brows' colour: the hair's, darker. A real face's under fair or red hair is darker and ashier than the hair (brows of a blonde's own
// colour read as yellow arches painted on): drawn towards an ash brown the paler the hair is
const browHex = (sp, k) => { const c = new Color(sp.hair || sp.o.eyes || '#2a1c12'); if (sp.face?.real) { const l = c.getHSL({}).l; c.lerp(new Color('#4a3a2c'), .8 * ss(.2, .55, l)); } return '#' + c.multiplyScalar(k).getHexString(); };
function palette(sp) {
  const { top, legs, feet, hat, belt, web, o } = sp, c = v => v, ex = sp.extras;
  return {
    lashes: lashColour(sp.hair), browhair: browHex(sp, .8), beardhair: beardHex(sp), beardgrey: '#' + new Color(sp.hair || '#2a1c12').lerp(new Color('#e2ded6'), .85).getHexString(), caruncle: '#' + new Color(o.skin ?? DEF.skin).lerp(new Color('#b8625c'), .4).multiplyScalar(.9).getHexString(),
    teeth: '#d6cdbb', tongue: '#7d3f3c', skin: o.skin ?? DEF.skin, lid: o.skin ?? DEF.skin, lash: '#' + new Color(o.skin ?? DEF.skin).lerp(new Color('#1c120c'), sp.fem ? .94 : .86).getHexString(), lips: sp.face.real && !o.lips ? realLips(o.skin ?? DEF.skin, sp.fem) : sp.fem ? o.lips ?? DEF.lips : '#' + new Color(o.skin ?? DEF.skin).lerp(new Color(o.lips ?? DEF.lips), .62).getHexString(), mouth: '#2e1512', hair: sp.hair || '#3b2a1a', brow: browHex(sp, .6), glove: sp.gloves?.colour ?? '#4a3d2c',
    top: top.colour, trim: top.collar || top.cuffs || top.strapColour || top.colour, tab: top.tabs || top.colour, band: top.band || '#d9c25a', hatband: hat?.band ?? hat?.colour ?? '#4b5249', button: top.buttons || '#8a8270',
    legs: legs.colour, boots: feet.colour, sole: feet.sole ?? '#16120e', rubber: feet.sole ?? '#e9e7e0', lace: feet.laces ?? feet.sole ?? '#e9e7e0', cord: top.cord ?? '#' + new Color(top.colour).lerp(new Color('#e8e4dc'), .25).getHexString(), jacket: sp.jacket?.colour ?? '#2f4a6e', kit: feet.gaiter || ex.bag || ex.kit || '#6e6a4c', strap: web?.colour ?? belt?.colour ?? '#2b2723', pouch: web?.pouchColour ?? web?.colour ?? belt?.colour ?? '#2b2723',
    belt: belt?.colour ?? '#2b2723', buckle: belt?.buckle ?? '#8a8270', holster: ex.holsterColour ?? belt?.colour ?? '#2b2723', flask: ex.canteen === true ? '#4a4034' : ex.canteen || '#4a4034', scarf: ex.scarf === true ? top.colour : ex.scarf || top.colour,
    hat: hat?.colour ?? '#4b5249', helm: hat?.colour ?? '#4b5249', visor: hat?.visor ?? '#111111', badge: hat?.badge ?? '#b8a050', roll: sp.pack?.roll ?? '#5a5a54', case: sp.pack?.colour ?? '#454a40', steel: '#2a2c2e', wood: '#5a3e26', ...armourColours(sp),
    ...Object.fromEntries(Object.entries(o.slots || {}).map(([k, v]) => [k, c(typeof v === 'string' ? v : v.colour)])),
  };
}

/**
 * A person sculpted in code, on gs.poses' skeleton (rig, bones), in three levels of detail.
 * Looks: sex ('m' | 'f'), build ({ shoulders, chest, waist, hips, limbs }: 1 = average), girth, scale, skin,
 * hair (null: none), hairStyle ('short' (a woman's: a bob) | 'bun' | 'ponytail' | 'long' | 'curly' | 'afro' | 'bald'), hairTexture (a real face's hair: 'straight' | 'wavy' | 'curly' | 'coily', or 0..1; by default from the heritage: Afro-textured hair coils), hairStrands (false: a real face's hair without its single strands on WebGPU), iris, lips, moustache, beard (0..1.5 how long;
 * true: .6), strands (the layers of strands that lie over a moustache and a beard close up, see fur.js: true, or
 * { length (metres), layers, lean, tile }, for the hair of the head too; false for none), cards (a real face's hair close up wears
 * strips of single hairs with see-through edges, human-hair.js: false leaves them off), face ({ jaw, chin, brow, nose, lips,
 * cheeks, eyes }), hands ('open' | 'grip').
 * outfit: top { kind: 'shirt' | 'tunic' | 'blouse' | 'smock' | 'gambeson' (a padded, quilted coat), colour, camo ([colour, colour]: blotches over it; legs and hat take it too), sleeves, collar (a colour, or false), pockets (0, 2, 4),
 * buttons (a colour), straps (shoulder straps), tabs (collar patches' colour), cuffs, band (an armband's colour, left arm) },
 * legs { kind: 'trousers' | 'breeches' | 'hose' (close-fitting, as under armour), colour }, feet { kind: 'shoes' | 'boots' | 'tall' | 'gaiters', colour, gaiter },
 * hat { kind: 'helmet' | 'cap' | 'beret' | 'wool' | 'hood', or a helm in the armour's steel: 'nasal' | 'kettle' | 'sallet' | 'great' | 'circlet'; colour, band, badge, strap, hide }, belt { colour, buckle },
 * webbing { colour, y (straps up over the shoulders), cross, pouches (each side), kind: 'big' }, gloves { colour },
 * pack { kind: 'pack' | 'radio' | 'roll', colour, roll, hide }, extras { bag, canteen, holster, scarf } (true or a colour).
 * armour { chest: 'plate' | 'leather' | 'brigandine', shoulders: 'plate' | 'leather', arms: 'plate' | 'leather', hands: 'plate' | 'leather',
 * thighs: 'plate' | 'leather', shins: 'plate' | 'leather', feet: 'plate'; each a kind, or a list of kinds to have ready (the first worn);
 * colour (the steel's), leather, cloth (a brigandine's), rivets }: rigid pieces over the clothes, each on a bone of its own, so
 * person.armour.wear(part, kind | null) changes what is worn at once, building nothing; person.armour.worn, kinds(part), over(bone)
 * (what a hit on that bone strikes: 'plate', 'leather'... or null; a helm is the head's). Hose (legs.kind) fit under greaves best.
 * gear: [{ name, bone, shapes, cell, hide }]: your own kit as shapes (gs.models.sculpt's, with slot names) in the
 * person's space, riding a bone; hide: true gives it a bone of its own (person.gear[name].visible = false).
 * slots: { name: colour | { colour, as: 'cloth' | 'leather' | 'hard' | 'steel' | 'skin' } } for your own slot names.
 * The old options (body, legs, shoes: colours) still dress a plain person.
 * Returns a Group: rig, bones, mesh (the closest level), lods, lod (0 close .. 2 far; set it, or call
 * see(camera, screenHeightInPixels) each frame to pick by size on screen), gear, face (a live face, human-face.js:
 * it blinks and its eyes move by themselves; look(point), say(text), set('smile', 1), wince(), awake), hair (the coat of strands
 * over a beard, a moustache and (when asked: strands) the hair, or null: hair.length, hair.lean, hair.level), twin() (another of the
 * same person, sharing everything but the skeleton: a squad from two or three faces costs little memory),
 * strips (a real face's hair's strips, two meshes: solid, then see-through; [] for none),
 * hold(thing, rightPoint, leftPoint) (both hands onto a thing he carries: after rig.update()).
 * Make people in make() or reset(): a cut of clothes this phone hasn't sculpted yet takes a second or two in
 * the background (the app shows "Loading…" and makes the game again), then it is saved. Several kinds of
 * people? Make them together with human.all([...]), first thing, so they are sculpted side by side.
 * now: true sculpts on the spot instead (tools and tests; the page stops while it does).
 */
/**
 * Long hair over what is worn at the neck. The hair is grown on the head alone, resting on rounds for the shoulders and the back (human-groom.js),
 * and the clothes are sculpted by themselves, so a hood rolled round the neck, a collar or a jacket's back stood up through the hair's lower
 * part: through the gaps where the hair's body thins into its strands the hood's top edge showed as a dark line across the hair, and the
 * strands' ends came out on the far side of the hood. Here, for each person, the walls of what is worn round the neck (worn: the trunk's and
 * the collar's pieces) are measured round the neck by height and direction, and a point of the hair inside them is moved out to lie on
 * them: the hair comes down over a collar as real hair does, easing out over the few centimetres above it. Returns (A, i) that moves the
 * point at A[i..i+2], or null when nothing is worn there. Pass the shared source as
 * a third argument for a copy on first movement. Returns the changed array on a hit.
 */
export function wearPush(worn) {
  const Y0 = 1.4, Y1 = 1.64, DY = .004, NY = Math.ceil((Y1 - Y0) / DY), NA = 32, CZ = -.02, W = new Float32Array(NY * NA), PI2 = Math.PI * 2;
  const dirOf = (x, z) => Math.min(NA - 1, Math.floor((Math.atan2(x, z - CZ) / PI2 + .5) * NA));   // (0 and NA - 1: straight behind; NA / 2: the throat)
  let any = false;
  for (const p of worn) for (let i = 0; i < p.n; i++) {
    const y = p.P[i * 3 + 1]; if (y < Y0 || y >= Y1 || Math.abs(p.N[i * 3 + 1] / 32767) > .75) continue;   // (walls only: a shoulder's top is not one, and the hair lies on it)
    const x = p.P[i * 3], z = p.P[i * 3 + 2], r = Math.hypot(x, z - CZ), k = Math.floor((y - Y0) / DY) * NA + dirOf(x, z);
    if (r > W[k] && r < .16) { W[k] = r; any = true; }   // (and only round the neck: further out it is the shoulders)
  }
  if (!any) return null;
  // what a point at each height and direction must clear: a wall at its height or a little under it (the hair has come down over it), and
  // over the 4 cm above one, less and less; each direction with its neighbours'. Not in front, where no hair hangs
  const need = new Float32Array(NY * NA), reach = new Float64Array(NY);
  for (let a = 0; a < NA; a++) {
    const t = (a + .5) / NA * PI2 - Math.PI, back = ss(.35, -.1, Math.cos(t));   // (cos t: 1 at the throat, -1 behind)
    if (!back) continue;
    for (let yb = 0; yb < NY; yb++) {
      let m = 0;
      for (let kb = Math.max(0, yb - 9); kb < Math.min(NY, yb + 11); kb++) {
        const d = (kb - yb) * DY, f = d <= 0 ? ss(-.04, 0, d) : ss(.03, 0, d);
        for (const da of [-1, 0, 1]) m = Math.max(m, W[kb * NA + (a + da + NA) % NA] * f);
      }
      need[yb * NA + a] = m > 0 ? (m + .004) * back : 0;
      reach[yb] = Math.max(reach[yb], need[yb * NA + a] ** 2);
    }
  }
  return (A, i, shared) => {
    const x = A[i], y = A[i + 1], z = A[i + 2]; if (y < Y0 || y >= Y1) return;
    // Most hair points clear even the widest part of this row. Keep
    // the precise angle and radius checks near the boundary.
    const row = Math.floor((y - Y0) / DY), dz = z - CZ;
    if (!reach[row] || x * x + dz * dz > reach[row] + 1e-12) return;
    const n = need[row * NA + dirOf(x, z)]; if (!n) return;
    const r = Math.hypot(x, z - CZ); if (r >= n || r < 1e-6) return;
    if (A === shared) A = A.slice();
    A[i] = x * n / r; A[i + 2] = CZ + (z - CZ) * n / r;
    return A;
  };
}

// Crowd copies fixed to the middle and far levels only ever sample the vertices in those two index lists.
// Gather those vertices before dressing, painting, generating seams or packing influences. Keep order per
// triangle so ownPoints() produces exactly the usual two meshes and draw groups.
function middlePiece(p) {
  if (!p.n) return p;
  const map = new Uint32Array(p.n), use = [];
  const remap = I => {
    const out = new Uint32Array(I.length);
    for (let i = 0; i < I.length; i++) {
      const v = I[i];
      if (!map[v]) map[v] = use.push(v);   // one-based, so zero means unused
      out[i] = map[v] - 1;
    }
    return out;
  };
  const mid = remap(p.I[1]), far = remap(p.I[2]);
  const copy = { ...p, n: use.length, from: null, I: [mid, mid, far] };
  for (const name of ['P', 'N', 'SI', 'SW', 'ao', 'slot', 'thin', 'seam']) {
    const src = p[name];
    if (!src) continue;
    const size = src.length / p.n, out = copy[name] = new src.constructor(use.length * size);
    for (let i = 0, j = 0; i < use.length; i++) {
      const first = use[i] * size;
      for (let c = 0; c < size; c++) out[j++] = src[first + c];
    }
  }
  return copy;
}
// A city opts in only for people fixed at the middle detail level, including all promoted twins.
export function middleHuman(o) { return assemble({ ...o, bakedNear: false }, true); }
export function human(o = {}) { return assemble(o, false); }
function assemble(o, middleOnly) {
  const sp = specOf(o), pal = palette(sp), stub = stubbleOf(sp, o), look = paintJob(sp, pal, stub), jobs = partsFor(sp, o), miss = jobs.filter(j => !made.has(j.key));
  const scope = actorScope();
  if (scope) for (const j of jobs) {
    residency.reserve(scope, j.key);
    if (j.full) residency.reserve(scope, j.full);
  }
  // The look's pictures come with the pieces while a card is being made (a worker paints them, or they are read back). Anywhere
  // else (a person of pieces that are here in a new hair colour, mid-round or after ready() for another look; tools; tests) they
  // are painted on the spot as they always were, and kept for the next launch: only a missing piece makes a caller wait.
  if (!painted(look)) { if (miss.length || making() && !o.now) miss.push(look); else save(look.key, hold(look.key, makeOf(look))); }
  if (!MATS && !made.has(SHARED.key) && (miss.length || making() && !o.now)) miss.push(SHARED);   // (everyone's pictures, the same way: mats())
  if (miss.length) {
    if (o.now) for (const j of miss) hold(j.key, makeOf(j));
    else throw new StillLoading('gs.models.human', Promise.all(miss.map(load)));
  }
  const M = mats(), pieces = [], skin = skinOf(sp, look);
  // gear bones: a hat that can come off, a pack or a maker's own kit that can be hidden
  const { bones, parent, own: gearBones, HAND, inset, atOf, tree, kit } = frameOf(sp), gearPiece = {}, hung = [];   // (hung: what swings as he moves: [bone, how])
  const armourAt = [], ownBone = (name, par) => { bones.push(name); parent[name] = par; gearBones[name] = par; gearPiece[name] = pieces.length; return name; };
  // (from: the piece this is a copy of, moved or put on another bone: the same shape, so its seams are that one's)
  const onBone = (p, b) => ({ ...p, names: p.names.map(() => b), from: p.from || p });
  const moved = (p, dx) => { if (!dx) return p; const Q = p.P.slice(); for (let i = 0; i < p.n; i++) Q[i * 3] += dx; return { ...p, P: Q, from: p.from || p }; };
  let headP = null; const worn = [], STUB = { face: sp.face, beard: 1, moustache: true };   // (where stubble grows: a full beard's ground)
  for (const j of jobs) {
    const e = made.get(j.key), p = e.p; e.t = clock();
    if (j.kind === 'hand') pieces.push(moved(copyOf(p, 'L', () => turned(p, 1)), -inset), moved(copyOf(p, 'R', () => turned(mirrored(p), -1)), inset));   // sculpted hanging straight down, then turned out with the arms
    else if (j.kind === 'head') pieces.push(headP = p);
    else if (j.kind === 'hat') pieces.push(onBone(p, sp.hat.hide === false ? 'head' : ownBone('hat', 'head')));
    else if (j.kind === 'pack') { const sa = atOf('spine'); pieces.push(onBone(p, ownBone('pack', 'spine'))); hung.push(['pack', { pivot: [0, 1.45 - sa[1], -.1 - sa[2]], swing: .008, bounce: .0016, stiff: 200, damp: 12, most: .08, away: [0, 0, -1] }]); }   // (it hangs from the shoulders)
    else if (j.kind === 'armour') { const q = j.q, b = q.bone; armourAt.push({ ...q, name: ownBone(`armour:${q.slot}:${q.kind}:${q.piece}${q.side === 'R' ? 'R' : 'L'}`, b) }); pieces.push(onBone(ARMB.test(b) ? moved(p, b.endsWith('L') ? -inset : inset) : p, armourAt[armourAt.length - 1].name)); }
    else if (j.kind === 'gear') { const b = j.g.bone || 'spine'; pieces.push(onBone(ARMB.test(b) ? moved(p, b.endsWith('L') ? -inset : inset) : p, j.g.hide ? ownBone(j.g.name, b) : b)); }
    else { if (p.hang) for (const name in p.hang) { const { at, parent: par = 'hips', ...how } = p.hang[name]; if (!hung.some(h => h[0] === name)) hung.push([kit(name, par, at), how]); } pieces.push(p); worn.push(p); }   // (the trunk, and what hangs from its belt; the collar, and its hood and drawstrings)
  }
  tidy();
  if (middleOnly && !sp.face.real && !o.slotsOut && o.strands === false) {
    const head = pieces.indexOf(headP);
    for (let i = 0; i < pieces.length; i++) pieces[i] = middlePiece(pieces[i]);
    if (head >= 0) headP = pieces[head];
  }
  // a grown head of hair that hangs (long hair, a bob): three bones of its own on the head, at the sides and the back where it falls from, that
  // swing as the head moves and keep it hanging as the head tips (follow.js hang, down); the hair below them is weighted onto them (hairBinder)
  const hairHangs = headP?.hem || headP?.grown === 'ponytail' ? 1 : headP?.grown === 'bob' || headP?.grown === 'curly' ? .5 : 0;   // (a ponytail's tail swings; curls and a bob less)
  // Each side and the back hang in two links, as the spring-bone chains of game characters' hair do (VRM's spring bones, Unreal's
  // AnimDynamics): a bone where the hair falls from, and under it a second a hand's width lower that swings on its own spring from the first's
  // push. So the ends go on after the hair above them has stopped and come back after it, and a lock bends as it swings instead of turning
  // stiffly about the ear. Each link's push is that of the middle of the hair it carries (arm), so it is left behind as the head turns.
  if (hairHangs) {
    const y1 = HC[1] - .005, y2 = HC[1] - .105, hb = [['hairL', 'head', [.055, y1, HC[2] - .01]], ['hairR', 'head', [-.055, y1, HC[2] - .01]], ['hairB', 'head', [0, HC[1] + .01, HC[2] - .07]],
      ['hairL2', 'hairL', [.072, y2, HC[2] - .02]], ['hairR2', 'hairR', [-.072, y2, HC[2] - .02]], ['hairB2', 'hairB', [0, y2, HC[2] - .1]]];
    for (const [name, par, at] of hb) {
      const end = name.endsWith('2'); kit(name, par, at);
      hung.push([name, end ? { swing: .075 * hairHangs, bounce: .0025 * hairHangs, stiff: 30, damp: 3.6, most: .5, down: .4 * hairHangs, arm: [0, -.06, 0] }   // (the ends lift and settle with each step)
        : { swing: .06 * hairHangs, bounce: .0008 * hairHangs, stiff: 40, damp: 5, most: .45, down: .85 * hairHangs, arm: [0, -.08, 0] }]);
    }
  }
  const hangOn = hairHangs ? hairBinder(bones, hairHangs) : null;

  // ---- one set of points for all three levels, coloured for this person (after each piece's own points, the twins its seams need)
  const col = new Color(), dirt = new Color('#6a5c48'), skinC = new Color(pal.skin), eyeC = eyeColours(sp.o.eyes ?? DEF.eyes, sp.o.iris ?? DEF.iris), uv1 = [0, 0], hairC = new Color(pal.hair), BA = [0, 0], BCs = [0, 0, 0];
  const asOf = name => (typeof o.slots?.[name] === 'object' && o.slots[name].as) || (name === 'jacket' && sp.jacket?.kind === 'leather' ? 'leather' : AS[name]) || (name.startsWith('eye') ? 'eyes' : 'hard');
  const camoOf = {}; for (const [slot, part] of [['top', sp.top], ['legs', sp.legs], ['hat', sp.hat]]) if (part?.camo) camoOf[slot] = [].concat(part.camo).map(c => new Color(c));
  // (which of a street person's garments each slot is, for colours put on over them later: human().dress, gs.props.Crowd wear. A slot
  // in a garment's very colour (a shirt's collar, a cuff) goes with it; what is only near it (a hoodie's cord, buttons, soles) keeps its own)
  const wearOf = s => { const a = asOf(s); if (s === 'hair') return a === 'hair' ? 5 : 0; if ((a !== 'cloth' && a !== 'leather') || camoOf[s]) return 0; const i = WEAR_SLOTS.indexOf(s); if (i >= 0) return i + 1; const j = WEAR_SLOTS.findIndex(w => pal[w] != null && pal[s] === pal[w] && !camoOf[w] && (w !== 'jacket' || sp.jacket)); return j >= 0 && s !== 'cord' && s !== 'button' ? j + 1 : 0; };
  const slotsOf = pieces.map(p => p.slots.map(s => { const a = asOf(s); return { a, camo: camoOf[s], k: CLASSES.indexOf(a), w: WEAVES.indexOf(weaveOf(sp, o, s)), c: s.startsWith('eye') ? eyeC[+s[3]] : new Color(pal[s] ?? '#888888'), wear: wearOf(s) }; }));
  const seam = pieces.map((p, pi) => seams(p.from || p, slotsOf[pi].map(s => s.k)));
  const n = pieces.reduce((a, p, pi) => a + p.n + seam[pi].n, 0), P = new Float32Array(n * 3), N = new Float32Array(n * 3), C = new Float32Array(n * 3), U = new Float32Array(n * 2), SI = new Uint16Array(n * 4), SW = new Float32Array(n * 4), cls = new Uint8Array(n), TU = new Float32Array(n * 4), WR = new Uint8Array(n);   // (TU: how thin the flesh is and how open behind, then where the point is on the face's paint)
  // (o.slotsOut: each point's garment or part by name, for the studio's fit checks, scripts/studio/fit.mjs; nothing is kept otherwise)
  const SLOT = o.slotsOut ? new Uint8Array(n).fill(255) : null, SLOTN = [], slotIx = nm => { const k = SLOTN.indexOf(nm); return k < 0 ? SLOTN.push(nm) - 1 : k; };   // (TU: how thin the flesh is and how open behind, then where the point is on the face's paint)
  // (where the head's hair is, in a grid of 8 mm cells, for the shade it throws on the skin by it: hairShade)
  const hairUnder = hairC.clone().multiplyScalar(.5).lerp(skinC.clone().multiplyScalar(.6), .25);   // (skin under the hair's edge: its roots and its shade, the hair's colour in shadow)
  const hairNear = sp.face.real && headP && sp.hair && sp.hairStyle !== 'bald' && !sp.hat ? hairGrid(headP, slotsOf[pieces.indexOf(headP)]) : null;
  const skinNear = hairNear && hairGrid(headP, slotsOf[pieces.indexOf(headP)], 'skin'), hairThin = hairC.clone().lerp(skinC, .65);   // (the hair at its edge, where the skin shows between its first hairs)
  // (curly and coily hair thins out over a few millimetres, not a centimetre: its coils stand off the scalp and hide it, so a wide band
  // of skin's colour under them had read as a bare band round the hairline)
  const thinW = 1 - .65 * ss(.55, .9, sp.curl);
  // a grown head of hair (human-groom.js): its hair hangs against the cheeks and the neck, so "near the skin" is no longer "at the hairline".
  // The hairline itself is asked for: how near it a point is (1 at it .. 0 two centimetres inside, or beyond it); and the scalp inside it
  // is in the hair's shade and its roots' colour, as a game's head has a cap painted under its hair (a parting shows scalp, not bright skin)
  const grownLine = headP?.grown ? outside(sp.fem ? LINE_F : LINE_M) : null, atLine = (x, y, z) => { const e = grownLine(x, y, z); return ss(-.02, -.004, e) * ss(.012, .004, e); };
  const scalpC = hairC.clone().multiplyScalar(.42).lerp(skinC.clone().multiplyScalar(.5), .3);
  const eyeCentre = eyeOf(sp.face), eyeScale = esOf(sp.face);
  const lipHalf = mouthHalf(sp.face), lipY = lipLine(0, sp.face);
  const offs = [];
  // Keep the per-point loop separate from setting up materials and rigs.
  // A whole piece shares its joint map, colours and material slots.
  // Pass the temporary lists and grids in. Closing over them here can
  // keep them alive for as long as the twin and gear callbacks.
  const paint = { N, C, SI, SW, hairNear, skinNear };
  const paintPiece = (pi, at, { N, C, SI, SW, hairNear, skinNear }) => {
    const p = pieces[pi], cs = slotsOf[pi], sm = seam[pi], LAY = sm.lay, bi = p.names.map(b => Math.max(0, bones.indexOf(b)));
    offs.push(at); P.set(p.P, at * 3);
    unpackJoints(p, bi, at, SI, SW);
    if (p.thin) for (let i = 0; i < p.n; i++) { TU[(at + i) * 4] = p.thin[i * 2] / 255; TU[(at + i) * 4 + 1] = p.thin[i * 2 + 1] / 255; }   // (how thin the flesh is, and how open behind: light comes through an ear)
    for (let i = 0; i < p.n; i++) {
      const j = at + i, x = p.P[i * 3], y = p.P[i * 3 + 1], z = p.P[i * 3 + 2], s = cs[p.slot[i]], ao = p.ao[i] / 255;
      const nx = p.N[i * 3] / 32767, ny = p.N[i * 3 + 1] / 32767, nz = p.N[i * 3 + 2] / 32767; N[j * 3] = nx; N[j * 3 + 1] = ny; N[j * 3 + 2] = nz;
      col.copy(s.c); cls[j] = s.k; WR[j] = s.wear; if (SLOT) SLOT[j] = slotIx(p.slots[p.slot[i]]); TU[j * 4 + 2] = TU[j * 4 + 3] = 1;   // (off the face's paint: its plain corner)
      if (s.a === 'cloth' || s.a === 'leather') { TU[j * 4 + 2] = p.seam ? p.seam[i * 2] : .5; TU[j * 4 + 3] = p.seam ? p.seam[i * 2 + 1] : 0; }   // (where it is on the picture of seams)
      if (s.a === 'cloth') TU[j * 4] = Math.max(0, s.w) / 8;   // (how it is woven: WEAVES; in the first of gsThin's two, which only skin reads)
      // (a grown head of hair's body: how much of it is left (1 all, 0 none) over its last few centimetres (the groom's hem), where on WebGPU it dissolves into its
      // strands in streaks; cut off at one line, its end had read as a hem with a fringe of strands hung under it. gpuMaterials.hairBody)
      // (what faces down there goes first: the undersides of the locks' ends, cut in streaks across them, had been left as dark specks along the hem)
      // (and it is gone before its locks thin to their points (the groom's feather): what was left of them there showed as a dark ragged line
      // round the hair a little above its ends. In light from behind a few dark dashes are still left where the body ends: the strands glow
      // with the light through them and the body's last pieces, solid, do not)
      if (s.k === HAIRK) { const e0 = p.hem?.[3] ?? 0, t = p.hem ? ss(e0 - .005, e0 + p.hem[2], y - p.hem[0] + p.hem[1] * (z - HC[2])) : 1, dn = ss(-.75, -.25, ny); TU[j * 4] = t * (dn + (1 - dn) * ss(.6, 1, t)); }
      if (s.camo) {   // camouflage: a second and a third colour brushed on in blotches
        const n1 = lumps(x * 13 + 3.1, y * 9 + 1.7, z * 13 + 5.3) + .35 * lumps(x * 37, y * 31, z * 37); col.lerp(s.camo[0], ss(.1, .26, n1));
        if (s.camo[1]) { const n2 = lumps(x * 17 - 4.2, y * 12 + 8.1, z * 17 + 2.6) + .35 * lumps(x * 41 + 9, y * 35, z * 41); col.lerp(s.camo[1], ss(.2, .36, n2)); }
      }
      if (s.a === 'cloth' && s.w === DENIM) {
        // denim wears pale where it is rubbed and stretched (the fronts of the thighs, the knees, the seat; on a jacket the shoulders, the
        // chest and the elbows) and keeps its dark indigo in the creases and under the hems, in soft patches, never the same twice
        const legsOf = p.slots[p.slot[i]] === 'legs', hi = legsOf ? ss(.2, .9, nz) * (bump(y, .77, .12) * .9 + bump(y, .53, .05) * .7) + ss(.3, .9, -nz) * bump(y, .89, .055) * .6
          : ss(.4, 1, ny) * ss(1.35, 1.45, y) * .5 + ss(.3, .9, nz) * bump(y, 1.3, .1) * .35 + bump(y, 1.17, .05) * .3;
        const f = Math.max(0, Math.min(.62, hi * (.55 + .35 * lumps(x * 11 + 3.3, y * 7, z * 11)) + .08 * lumps(x * 23, y * 23, z * 23) - .04)) * (1 - .6 * (1 - ao));
        col.lerp(_fade.setRGB(Math.min(1, col.r * 1.7 + .07), Math.min(1, col.g * 1.65 + .08), Math.min(1, col.b * 1.5 + .1)), f);
      }
      if (s.a === 'cloth') { col.multiplyScalar(.94 + .09 * lumps(x * 9, y * 9, z * 9)); const mud = y >= .55 || !sp.dirt ? 0 : (1 - ss(0, .55, y)) * (.35 + .3 * lumps(x * 6, y * 4, z * 6)) * sp.dirt; if (mud > 0) col.lerp(dirt, Math.min(.5, mud)); }
      else if (s.a === 'leather') { col.multiplyScalar(.95 + .1 * lumps(x * 14, y * 14, z * 14)); const mud = (1 - ss(0, .12, y)) * .25 * sp.dirt; if (mud > 0) col.lerp(dirt, mud); }
      else if (s.a === 'skin' && p === headP) {
        const hy = y - HC[1], hz = z - HC[2], name = p.slots[p.slot[i]], face = name === 'lips' || name === 'lash';
        if (face) col.copy(skinC);   // lips and the lids' edges are in the face's paint (human-paint.js, with the brows), whatever the points were sculpted as
        const red = bump(hy, -.03, .024) * bump(abs(x), .04, .024) * ss(.0, .05, hz) * .045 + bump(hy, -.034, .012) * bump(x, 0, .012) * .07 + ss(.07, .078, abs(x)) * .1;   // cheeks, nose, ears
        col.r *= 1 + red * .35; col.g *= 1 - red * .5; col.b *= 1 - red * .55;
        // the shadow of a beard under the skin, cool and grey: the upper lip, the chin and under it, the jaw, and up the cheek to the sideburn
        // by the ear (a beard's line runs from the corner of the mouth up across the cheek). It shows at a few paces, where the dots don't
        // (a real beard or moustache: the skin under it takes the hair's colour, as the roots and the hairs lying close over it make it look:
        // so what shows between the strands is more beard, not bare skin; it fades out with the beard at its edges)
        if (sp.face.real && (sp.beard || sp.moustache) && !face) { beardArea(sp, x, hy, hz, BA); const t = Math.max(BA[0] ** 2 * Math.min(1, .45 + sp.beard) * .5, BA[1] ** 2 * .4); if (t > .005) { beardColour(sp, hairC, x, hy, hz, BCs); col.r += (BCs[0] * .85 - col.r) * t; col.g += (BCs[1] * .85 - col.g) * t; col.b += (BCs[2] * .85 - col.b) * t; } }
        // (on a real face it lies where a beard grows, beardArea, soft at its edges and ending under the jaw: the old ground ran on down the neck
        // and stopped in a line, which read at a few paces as a grey-brown patch)
        if (stub && name !== 'brow') { let sh; if (sp.face.real) { beardArea(STUB, x, hy, hz, BA); sh = Math.max(BA[0] * BA[0], .8 * BA[1]) * stub * .6; } else { const top = -.042 + .045 * ss(.035, .07, abs(x)); sh = ss(top, top - .016, hy) * ss(-.045, -.01, hz) * ss(-.165, -.125, hy) * stub; } if (sp.face.real) { col.r *= 1 - sh * .34; col.g *= 1 - sh * .32; col.b *= 1 - sh * .27; } else { col.r *= 1 - sh * .38; col.g *= 1 - sh * .33; col.b *= 1 - sh * .24; } }
        col.multiplyScalar(.975 + .035 * lumps(x * 55, y * 55, z * 55) + .02 * lumps(x * 190, y * 190, z * 190));   // skin is never one flat colour
        // (a real face redder in patches a centimetre or two across, not the same on its two sides: the cheeks, the nose, the chin most)
        if (sp.face.real && !face) { const zr = .4 + .6 * Math.max(bump(hy, -.03, .03) * ss(.075, .045, abs(x)) * ss(.008, .028, abs(x)), bump(hy, -.1, .025) * ss(.035, .005, abs(x))), m = ss(.1, .7, lumps(x * 40 + 2.7, y * 40, z * 40 + 6.1)) * zr * .07 * (1 - .6 * ss(.35, .12, skinC.r)); if (m > 0) { col.r *= 1 + m * .4; col.g *= 1 - m * .55; col.b *= 1 - m * .5; } }
        // (the hair's shade on the skin beside and below it: a head of hair stands off the skin and keeps the sky off what is under its edge, so the
        // forehead under a fringe, the temples and the nape are darker for a centimetre or so. Artists paint it into a head's colour for every
        // game character; without it hair sat on the head like a cap. Darker and warmer: skin in shade glows a little red)
        if (hairNear && !face) { const d = hairNear(x, y, z); if (d < .014) { const t = (1 - d / .014) ** 1.4 * (hy > -.02 ? .55 : .4); col.lerp(hairUnder, t); } }
        if (grownLine && p === headP && hy > -.11) { const e = grownLine(x, y, z); if (e < .002) col.lerp(scalpC, .85 * ss(.002, -.009, e) * (.8 + .2 * lumps(x * 300, y * 300, z * 300))); }
        const ES = esOf(sp.face), so = bump(hy, .004 * ES, .014 * ES) * bump(abs(x), eyeOf(sp.face)[0], .017 * ES) * (hz > .05 ? .07 : 0); col.multiplyScalar(1 - so);   // the eye sockets a little darker
        faceUV(x, y, z, uv1, sp.face.real ? FACE_REAL : FACE); TU[j * 4 + 2] = uv1[0]; TU[j * 4 + 3] = uv1[1];   // where it is on the face's paint
      }
      // Broad contact tones survive the simplified crowd meshes too. Use
      // the sculpt's eye centres so the lid shade follows different faces.
      if (p === headP && sp.face.real && s.a === 'lash' && p.slots[p.slot[i]] === 'browhair') {
        // Skin shows between the upright hairs near the nose and through
        // the sparse tail. Break up the dark band as the strands get small.
        const across = abs(x) / eyeCentre[0];
        const edge = ss(.76, .4, across) + ss(1.27, 1.74, across);
        col.lerp(skinC, .065 + .23 * edge + .045 * lumps(x * 380, y * 160, z * 90));
      } else if (p === headP && sp.face.real && s.a === 'skin' && abs(x) < lipHalf && z > HC[2] + .045 && abs(y - HC[1] - lipY) < .02) {
        // A darker upper lip and a soft bounce of light over the lower lip.
        const dy = y - HC[1] - lipLine(x, sp.face);
        const zone = ss(lipHalf, lipHalf * .55, abs(x)) * (1 - ss(.001, .008, abs(dy)));
        col.multiplyScalar(1 + zone * (.23 * ss(.002, -.003, dy) - .14));
      } else if (s.a === 'eyes' && p === headP) {
        const lid = ss(-.002, .006, (y - HC[1] - eyeCentre[1]) / eyeScale);
        const corner = ss(.006, .012, abs(abs(x) - eyeCentre[0]) / eyeScale);
        col.multiplyScalar((1 - .32 * lid) * (1 - .16 * corner));
        if (sp.face.real && +p.slots[p.slot[i]][3] >= 5) col.multiplyScalar(.82);
      } else if (s.a === 'skin' && y > 1.41 && y < 1.62 && abs(x) < .11) {
        // The jaw occludes the front of the neck. Fade into the collar and
        // the chin rather than painting a horizontal line at the head joint.
        const under = bump(y, 1.545, .063) * ss(.106, .042, abs(x)) * ss(-.036, .035, z);
        col.r *= 1 - .17 * under; col.g *= 1 - .23 * under; col.b *= 1 - .25 * under;
      } else if (s.k === HAIRK && p === headP) {
        // Darker roots and clusters of lighter locks along the growth direction.
        // Work in rest space so the bands move with the hair through every pose.
        const root = ss(.055, .125, y - HC[1]);
        const locks = lumps(x * 58, y * 6, z * 58);
        col.multiplyScalar(1 - .19 * root + .18 * locks);
      } else if (s.a === 'cloth' && y > .2) {
        // Cloth tucked into tight folds takes less sky light. Broad folds
        // keep the fabric colour even when the weave is too small to draw.
        const fold = (1 - ao) * (1 - ao);
        col.multiplyScalar(1 - fold * .28);
      }
      // a man's short back and sides: clipped close over the ears and at the nape, the skin showing through, so lighter there than on top
      // (and never one flat colour). One dark block down to the hairline read as a cap of paint
      // a real head's hairline: the hair starts with a few hairs and thickens over the first centimetre or so, with the skin showing between them;
      // the sculpted hair under the strands is coloured so there, the skin's colour through the hair's, so its edge is not the edge of a cap.
      // Where the hair meets the face and the temples (behind, a fringe or a bob hangs off the skin: no skin shows), and wandering along it
      if (skinNear && s.k === HAIRK && p === headP) { const d = skinNear(x, y, z); if (d < .012) { const w = (.75 + .5 * lumps(x * 90 + 1.3, y * 90, z * 90)) * thinW, t = Math.max(0, 1 - d / (.011 * w)) ** 1.3 * ss(-.06, -.01, y - HC[1] - (z - HC[2]) * .6) * (grownLine ? atLine(x, y, z) : 1); col.lerp(hairThin, Math.min(1, t)); } }
      if (s.k === HAIRK && p === headP && !sp.fem) { const hy = y - HC[1], clip = ss(.035, -.03, hy) * (.3 + .1 * ss(-.02, -.06, z - HC[2])); col.lerp(skinC, clip); col.multiplyScalar(.94 + .08 * lumps(x * 60, y * 60, z * 60)); }
      // the iris: fine streaks out from the pupil (each sliver of it a little lighter or darker than the next)
      if (s.a === 'eyes' && p === headP && !sp.face.real) { const b = +p.slots[p.slot[i]][3]; if (b >= 1 && b <= 3) col.multiplyScalar(1 + .14 * lumps(Math.round(Math.atan2(y - HC[1] - EYE[1], abs(x) - EYE[0]) / (PI * 2) * 24) * 7.31 + (x > 0 ? 3 : 11), b * .37, 2.9)); }
      // creases in soft shadow (warmer on skin: light soaks through it). On a face only what is tight stays dark (a nostril, the folds of an
      // ear, under the jaw): the broad soft shadow of an ear or of hair beside a cheek lay on it like a smudge
      const k0 = s.a === 'eyes' ? ao : .28 + .72 * (s.a === 'skin' && p === headP ? ao + (1 - ao) * (sp.face.real ? .4 : .65) * ss(.35, .75, ao) : ao);
      // (where a hair's body dissolves into its strands, as light as they are: shaded by how near the neck it hangs, its last pieces had read as dark specks)
      const k = s.k === HAIRK && TU[j * 4] < 1 ? k0 + (1 - k0) * .75 * (1 - TU[j * 4]) : k0;
      if (s.a === 'skin') { C[j * 3] = col.r * Math.pow(k, .75); C[j * 3 + 1] = col.g * k; C[j * 3 + 2] = col.b * Math.pow(k, 1.15); } else { C[j * 3] = col.r * k; C[j * 3 + 1] = col.g * k; C[j * 3 + 2] = col.b * k; }
      // the grain of cloth, leather and skin laid on by the way each point faces (metres)
      // (a real face's skin twice as fine: at the clothes' size its pores had read as a crocodile's scales a few millimetres across)
      const lk = LAY[i], sc = TILES(s.k) * (s.k === 0 && sp.face.real && p === headP ? 2 : 1); U[j * 2] = (lk === 1 ? z : x) * sc; U[j * 2 + 1] = (lk ? y : z) * sc;
      // (hair: its strands are laid round the head from the crown, so they run out from it on top and down the sides and the back, the same either side)
      if (s.k === HAIRK && p === headP) { U[j * 2] = Math.atan2(abs(x), z - HC[2] + .0125) / PI * HAIR.round / 2; U[j * 2 + 1] = y * 16; }
      // (a real face's eyes: where each point is on the iris's picture, seen from in front, each eye's turned its own way; the white, and the
      // pink in the corner, on the plain ring round it)
      if (s.k === EYESK && sp.face.real && p === headP) {
        const EF = eyeOf(sp.face), ri = .0122 * esOf(sp.face) * Math.sin(27.5 * PI / 180) / IRIS.edge, lx = (abs(x) - EF[0]) / ri, ly = (y - HC[1] - EF[1]) / ri, an = (sp.face.aseed || 0) * 2.1 + (x > 0 ? 0 : 2.4), ca = Math.cos(an), sa = Math.sin(an);
        let u = ca * lx - sa * ly, v = sa * lx + ca * ly; const rr = Math.hypot(u, v), out = z - HC[2] < EF[2] + .0122 * esOf(sp.face) * Math.cos(27.6 * PI / 180) || rr > IRIS.edge;
        // (the white: on the ring round the iris's picture, by how far round the ball it is from the iris's edge, so its vessels lie on it)
        if (out) { const r = .0122 * esOf(sp.face), cz = Math.min(1, Math.max(-1, (z - HC[2] - EF[2]) / r)), a = Math.acos(cz) - 27.5 * PI / 180, R = IRIS.white + .005 + (.985 - IRIS.white) * Math.min(1, Math.max(0, a / (42 * PI / 180)));
          const k = R / Math.max(1e-6, rr); u *= k; v *= k; if (!(rr > 0)) u = R; }
        U[j * 2] = .5 + .5 * u; U[j * 2 + 1] = .5 + .5 * v;
      }
      if (hairHangs && p === headP && s.k === HAIRK) hangOn(SI, SW, j, x, y, z);   // (hanging hair: on its own bones too)
    }
    // a real face's hairs (lashes, brows, a moustache, a beard: human-head.js eyeParts, each strand rings of three points): each point's way
    // out from the middle of its ring, which WebGPU widens a strand along to a pixel at least and makes it as see-through as it is thinner than
    // that (hd3d-gpu.js hairs), in gsThin and the first of uv1 (which a hair has no other use for)
    if (p === headP && sp.face.real) hairRings(p, cs, at, TU);
    // the twins: the same points again, their grain laid on another way or at another size (seams(), above)
    for (let t = 0, j = at + p.n; t < sm.n; t++, j++) {
      const v = at + sm.src[t], lk = sm.way[t], sc = sm.size[t], x = P[v * 3], y = P[v * 3 + 1], z = P[v * 3 + 2];
      P[j * 3] = x; P[j * 3 + 1] = y; P[j * 3 + 2] = z; N[j * 3] = N[v * 3]; N[j * 3 + 1] = N[v * 3 + 1]; N[j * 3 + 2] = N[v * 3 + 2]; C[j * 3] = C[v * 3]; C[j * 3 + 1] = C[v * 3 + 1]; C[j * 3 + 2] = C[v * 3 + 2];
      U[j * 2] = (lk === 1 ? z : x) * sc; U[j * 2 + 1] = (lk ? y : z) * sc; cls[j] = cls[v]; WR[j] = WR[v]; if (SLOT) SLOT[j] = SLOT[v]; for (let q = 0; q < 4; q++) TU[j * 4 + q] = TU[v * 4 + q];
      for (let q = 0; q < 4; q++) { SI[j * 4 + q] = SI[v * 4 + q]; SW[j * 4 + q] = SW[v * 4 + q]; }
    }
    return at + p.n + sm.n;
  };
  for (let pi = 0, at = 0; pi < pieces.length; pi++) at = paintPiece(pi, at, paint);
  // (grown hair moved out over what is worn round the neck: wearPush. Its body here, its strands and strips below)
  const overWear = headP?.grown ? wearPush(worn) : null;
  if (overWear) { const o0 = offs[pieces.indexOf(headP)], o1 = o0 + headP.n + seam[pieces.indexOf(headP)].n; for (let j = o0; j < o1; j++) if (cls[j] === HAIRK) overWear(P, j * 3); }
  // a real head of hair: strips over it, its strands breaking up its outline, hairline and ends (human-hair.js, worked out with the head; not
  // under a hat, nor where the hair wears layers of strands, strands: true), and the sculpted hair's edge eased into the skin under them
  // (and its strands, human-strands.js: drawn on WebGPU close up in place of the strips, which stay for WebGL. Taken before the sculpted hair's
  // edge is eased into the skin: each strand is the colour of the hair it grows from. A grey head is white strands among dark ones, as real
  // grey hair is: a pale, colourless hair colour asked for is that mix, and hair greys strand by strand with age)
  const sd = headP?.strands && sp.face.real && sp.hair && sp.hairStyle !== 'bald' && !sp.hat && !o.strands && o.cards !== false && o.hairStrands !== false ? headP.strands : null;
  let strandGeo = null;
  if (sd && !sd.layered && !(o.streamStrands && inGame() && stripsOnly())) {
    const hc = new Color(pal.hair), hsl = hc.getHSL({}), pale = hsl.s < .2 ? ss(.32, .62, hsl.l) : 0, old = ss(40, 78, sp.face.age || 30) * .3 * (1 - pale);
    // (a pale grey asked for: white strands with grey ones among them, a quarter as light; hair going grey with age: white among its own colour)
    const W = new Color('#e6e3dc'), D = hc.clone().multiplyScalar(.42), Bd = new Color(pal.beardhair);   // (a face's own hairs, stubble and beard: the beard's colour)
    const on = strandsOn(sd, { off: offs[pieces.indexOf(headP)], C, SI, SW, hair: [hc.r, hc.g, hc.b], grey: Math.min(.8, pale * .78 + old), white: [W.r, W.g, W.b], dark: pale > .05 ? [D.r, D.g, D.b] : null, beard: [Bd.r, Bd.g, Bd.b], beardGrey: Math.min(.8, pale * .78 + ss(36, 72, sp.face.age || 30) * .4) });
    const { P: SP, skinIndex, skinWeight } = fitStrands(sd, on, overWear, hangOn, bones.length, HD.slim);
    strandGeo = new BufferGeometry(); strandGeo.name = 'human:hair strands';
    strandGeo.setAttribute('position', new BufferAttribute(SP, 3)); strandGeo.setAttribute('normal', new BufferAttribute(sd.N, 3, true)); strandGeo.setAttribute('color', new BufferAttribute(on.C, 3));
    strandGeo.setAttribute('uv', new BufferAttribute(sd.U, 2)); strandGeo.setAttribute('tangent', new BufferAttribute(sd.T, 4));
    strandGeo.setAttribute('skinIndex', skinIndex); strandGeo.setAttribute('skinWeight', skinWeight);
    strandGeo.setIndex(strandIndex(sd));
    strandGeo.boundingSphere = new Sphere(new Vector3(0, .95, 0), 1.3);
  }
  // The bundled WebGL head still has the same hairline and beard shading.
  if (sd) {
    // (and the sculpted hair's edge fades into the skin over its last centimetre or so, as short hair is cut and grows thin at the nape and over
    // the ears: a few rings of points in from where hair meets skin, more of the skin's colour the nearer they are. It had ended in a hard bowl)
    { const HK = CLASSES.indexOf('hair'), o0 = offs[pieces.indexOf(headP)], I0 = headP.I[0], ring = new Uint8Array(headP.n).fill(255), sk = new Color(pal.skin).multiplyScalar(.82), wr = [.62, .45, .3, .17, .07];
      // Visit the exact same triangle rings without allocating arrays and
      // callbacks per triangle. Most triangles lie entirely outside the fringe.
      for (let t = 0; t < I0.length; t += 3) {
        const a = I0[t], b = I0[t + 1], c = I0[t + 2];
        const ha = cls[o0 + a] === HK, hb = cls[o0 + b] === HK, hc = cls[o0 + c] === HK;
        if (ha === hb && hb === hc) continue;
        if (ha) ring[a] = 0;
        if (hb) ring[b] = 0;
        if (hc) ring[c] = 0;
      }
      for (let r = 0; r < wr.length - 1; r++) for (let t = 0; t < I0.length; t += 3) {
        const a = I0[t], b = I0[t + 1], c = I0[t + 2];
        if (ring[a] !== r && ring[b] !== r && ring[c] !== r) continue;
        if (ring[a] > r + 1 && cls[o0 + a] === HK) ring[a] = r + 1;
        if (ring[b] > r + 1 && cls[o0 + b] === HK) ring[b] = r + 1;
        if (ring[c] > r + 1 && cls[o0 + c] === HK) ring[c] = r + 1;
      }
      for (let i = 0; i < headP.n; i++) if (ring[i] < wr.length) { const j = (o0 + i) * 3, w = wr[ring[i]] * (grownLine ? atLine(headP.P[i * 3], headP.P[i * 3 + 1], headP.P[i * 3 + 2]) : 1); C[j] += (sk.r - C[j]) * w; C[j + 1] += (sk.g - C[j + 1]) * w; C[j + 2] += (sk.b - C[j + 2]) * w; } }
  }
  const st = headP?.strips && sp.face.real && sp.hair && sp.hairStyle !== 'bald' && !sp.hat && !o.strands && o.cards !== false ? headP.strips : null;
  let cardGeo = null;
  if (st) {
    const hoff = offs[pieces.indexOf(headP)], on = stripsOn(st, { off: hoff, C, SI, SW }); easeEdge(st, { off: hoff, C });
    let TP = st.P;
    if (overWear) for (let i = 0; i < TP.length; i += 3) TP = overWear(TP, i, st.P) || TP;
    if (hairHangs) for (let j = 0, n = TP.length / 3; j < n; j++) hangOn(on.SI, on.SW, j, TP[j * 3], TP[j * 3 + 1], TP[j * 3 + 2]);   // (the strips too)
    cardGeo = new BufferGeometry(); cardGeo.name = 'human:hair strips';
    cardGeo.setAttribute('position', new BufferAttribute(TP, 3)); cardGeo.setAttribute('normal', new BufferAttribute(st.N, 3, true)); cardGeo.setAttribute('color', new BufferAttribute(on.C, 3));
    cardGeo.setAttribute('uv', new BufferAttribute(st.U, 2)); cardGeo.setAttribute('skinIndex', new BufferAttribute(on.SI, 4)); cardGeo.setAttribute('skinWeight', new BufferAttribute(on.SW, 4)); cardGeo.setIndex(new BufferAttribute(st.I, 1));
    cardGeo.boundingSphere = new Sphere(new Vector3(0, .95, 0), 1.3);
  }
  // which garment each point is of (WR: 1 top, 2 legs, 3 jacket, 4 feet, 5 hair, 0 none: human-wardrobe.js WEAR_PARTS), and each garment's own
  // colour, for colours put on over the person's own (dress, gs.props.Crowd wear: each point's colour times the new one over the old). A point
  // much lighter than its garment is something else blended in (the skin at a hairline, a hem gone pale): it keeps its own colour
  const wearOwn = [pal.top, pal.legs, sp.jacket ? pal.jacket : null, pal.boots, sp.hair && sp.hairStyle !== 'bald' ? pal.hair : null].map(h => { if (h == null) return null; const c = new Color(h); return [c.r, c.g, c.b]; }), wearUsed = [0, 0, 0, 0, 0];
  for (let j = 0; j < n; j++) {
    const w = WR[j]; if (!w) continue; const c = wearOwn[w - 1];
    if (!c) { WR[j] = 0; continue; }
    const k = (C[j * 3] + C[j * 3 + 1] + C[j * 3 + 2]) / Math.max(1e-5, c[0] + c[1] + c[2]); if (k > (w === 5 ? 1.6 : 2.2)) WR[j] = 0; else wearUsed[w - 1]++;
  }
  const wearInfo = { wear: WR, wearOwn: wearOwn.map((c, i) => wearUsed[i] ? c : null) };
  // (gsThin and uv1 share one list: WebGPU takes eight lists a mesh at most, and these would have been the seventh and the eighth)
  const tu = new InterleavedBuffer(TU, 4);
  const attrs = { position: new BufferAttribute(P, 3), normal: new BufferAttribute(N, 3), color: new BufferAttribute(C, 3), uv: new BufferAttribute(U, 2), skinIndex: new BufferAttribute(SI, 4), skinWeight: new BufferAttribute(SW, 4), gsThin: new InterleavedBufferAttribute(tu, 2, 0), uv1: new InterleavedBufferAttribute(tu, 2, 2) };
  // each level: its triangles in groups by material (close: each its own, a real head of hair's whole body apart from its ends; middle: skin and the rest; far: one)
  const matsFor = [[skin, sp.face.real ? M.eyesReal : M.eyes, M.cloth, M.leather, M.hard, M.steel, sp.face.real ? (sp.curl > .55 ? M.hairCoil : M.hairReal) : M.hair, M.lash, sd?.beard ? M.beardUnder : M.lash, sp.curl > .55 ? M.hairCoilSolid : M.hairRealSolid], [skin, M.far], [M.far]], groupOf = [k => k, k => k <= 1 ? 0 : 1, () => 0];
  const whole = (a, b, c) => sp.face.real && TU[a * 4] >= 1 && TU[b * 4] >= 1 && TU[c * 4] >= 1;   // (a real head of hair's solid body: its tenth material)
  const level = (L, lists) => {
    // Count each material's indices first. Write directly into the final
    // buffer in stable triangle order, without growable per-material arrays.
    const counts = new Uint32Array(matsFor[L].length);
    const indices = pieces.map((p, pi) => L ? p.I[L] : seam[pi].I);
    const size = indices.reduce((sum, I) => sum + I.length, 0);
    const groups = new Uint8Array(size / 3);
    let at = 0;
    for (let pi = 0; pi < indices.length; pi++) {
      const I = indices[pi], off = offs[pi];
      for (let t = 0; t < I.length; t += 3) {
        const a = I[t] + off, b = I[t + 1] + off, c = I[t + 2] + off;
        const k = cls[b] === cls[c] ? cls[b] : cls[a];
        const group = !L && k === HAIRK && whole(a, b, c) ? 9 : groupOf[L](k);
        groups[at++] = group; counts[group] += 3;
      }
    }
    const g = new BufferGeometry(); for (const k in lists) g.setAttribute(k, lists[k]);
    const all = n > 65535 ? new Uint32Array(size) : new Uint16Array(size);
    let start = 0;
    for (let i = 0; i < counts.length; i++) {
      const len = counts[i];
      if (len) g.addGroup(start, len, i);
      counts[i] = start; start += len;
    }
    at = 0;
    for (let pi = 0; pi < indices.length; pi++) {
      const I = indices[pi], off = offs[pi];
      for (let t = 0; t < I.length; t += 3) {
        const group = groups[at++], j = counts[group];
        all[j] = I[t] + off; all[j + 1] = I[t + 1] + off; all[j + 2] = I[t + 2] + off;
        counts[group] += 3;
      }
    }
    g.setIndex(new BufferAttribute(all, 1));
    g.boundingSphere = new Sphere(new Vector3(0, .95, 0), 1.3); Object.assign(g.userData, wearInfo); return g;
  };
  const geos = [level(0, attrs), level(1, attrs), level(2, attrs)];
  slimShared(geos);   // (normals, colours and bone weights in fewer bytes: slim.js; gsThin and uv1 share one list and stay as floats)
  // The extra WebGPU mesh is only selected by see() at level zero. A
  // fixed-level city crowd and its twins use the three regular meshes.
  const nearGeo = o.bakedNear !== false && pieces.some(p => p.near) ? nearLevel(pieces, offs, seam, { P, U, TU, cls, whole, WR, attrs }, geos[0]) : null;
  const nearMats = nearGeo ? matsFor[0].concat([M.clothB, M.leatherB, sp.face.real ? (sp.curl > .55 ? M.hairCoilB : M.hairRealB) : M.hairB, sp.curl > .55 ? M.hairCoilSolidB : M.hairRealSolidB]) : null;
  // (the middle and far levels with only the points their own triangles use: the far level drew 2,200 triangles of a list of 35,000 to
  // 52,000 points, and the chip posed every one of them each frame, skin-gpu.js; the far level is the shadow body too, see stand())
  geos[1] = ownPoints(geos[1]); geos[2] = ownPoints(geos[2]);

  // ---- hair in strands (fur.js): layers of them over the sculpted hair, streaming from the crown of the head (from the
  // bun, for hair tied back), a moustache of them and a beard on the jaw; close up only. The layers are made in stand()
  // (the hair of the head is a clean sculpted shape by itself: it wears strands too only when asked, strands: true or { ... })
  const so = o.strands === false ? null : typeof o.strands === 'object' && o.strands ? o.strands : {}, onHead = !!o.strands && !!sp.hair && sp.hairStyle !== 'bald'; let hairGeo = null;
  if (so && headP && (so.layers ?? fur.layers()) > 0 && (onHead || (!sp.face.real && (sp.beard || sp.moustache)))) {
    const off = offs[pieces.indexOf(headP)], grow = new Float32Array(n), HAIR = CLASSES.indexOf('hair'), hc = new Color(pal.hair), fl = sp.face.lips, sf = sp.face.soft, real = !!sp.face.real;
    // (under a hat the hair stays as it is sculpted, cropped close: there is little of it to see)
    const long = sp.hat ? 0 : sp.hairStyle === 'long' ? 1.5 : sp.hairStyle === 'bun' ? .75 : 1; let cols = null, cover = null;
    for (let i = 0; i < headP.n; i++) {
      const j = off + i, name = headP.slots[headP.slot[i]];
      if (cls[j] === HAIR) { if (onHead) grow[j] = long; continue; }
      const x = headP.P[i * 3], hy = headP.P[i * 3 + 1] - HC[1], hz = headP.P[i * 3 + 2] - HC[2];
      if (name === 'brow') { if (hy < 0) grow[j] = .45; continue; }   // (a moustache; the brows stay painted)
      if (!(real ? sp.beard || sp.moustache : sp.beard) || (name !== 'skin' && name !== 'lips')) continue;
      // a beard: where stubble is painted (the jaw, the chin, the upper lip, under the chin), but not on the lips
      const lip = Math.min(Math.hypot(x / (.0228 - .0035 * sf), (hy - MOUTH.y - .005) / (.0048 * fl)), Math.hypot(x / (.0195 - .002 * sf), (hy - MOUTH.y + .0058) / (.0062 * fl)));
      // (a real face's beard and moustache are single hairs of their own over the beard's colour painted under them, human-head.js eyeParts and
      // human-paint.js: a coat over them as well had read as felt, or as a solid block on the lip)
      if (real) continue;
      // (where a real beard grows, beardArea: on the jaw and the chin and under it, ending at the line under the jaw, not on down the neck to the
      // collar; and the beard's own colour, the hair's lifted as a beard's is, not the hair's darkened by the shade: it had read as a dark felt mask; darker under the chin, in its own shade)
      beardArea(sp, x, hy, hz, BA); const k = Math.max(BA[0], .8 * BA[1]) * ss(1.1, 1.6, lip);
      if (k > .02) { grow[j] = k * sp.beard * 1.3; cols ||= C.slice(); beardColour(sp, hc, x, hy, hz, BCs); const a = (.62 + .38 * headP.ao[i] / 255) * (.8 + .2 * k) * (1 - .5 * ss(-.15, -.7, headP.N[i * 3 + 1] / 32767)); cols[j * 3] = BCs[0] * a; cols[j * 3 + 1] = BCs[1] * a; cols[j * 3 + 2] = BCs[2] * a; }
    }
    // (a real face's hairline: the strands thin out over its last centimetre or so, shorter and fewer and raggedly, not ending in a cliff at
    // the edge of a triangle; rings of points in from the edge of the hair)
    if (real && onHead) {
      const I1 = headP.I[so.from ?? 1], ring = new Uint8Array(n).fill(255);
      for (let t = 0; t < I1.length; t += 3) { const v = [I1[t] + off, I1[t + 1] + off, I1[t + 2] + off], h = v.map(q => cls[q] === HAIR); if (h.some(Boolean) && !h.every(Boolean)) v.forEach((q, i) => { if (h[i]) ring[q] = 0; }); }
      for (let r = 0; r < 2; r++) for (let t = 0; t < I1.length; t += 3) { const v = [I1[t] + off, I1[t + 1] + off, I1[t + 2] + off]; if (v.some(q => ring[q] === r)) v.forEach(q => { if (cls[q] === HAIR && ring[q] > r + 1) ring[q] = r + 1; }); }
      for (let i = 0; i < headP.n; i++) {
        const j = off + i; if (ring[j] > 2) continue;
        const f = Math.max(.08, Math.min(1, [.3, .62, .86][ring[j]] * (1 + .35 * lumps(headP.P[i * 3] * 300, headP.P[i * 3 + 1] * 300, headP.P[i * 3 + 2] * 300))));
        grow[j] *= f; (cover ||= new Float32Array(n).fill(1))[j] = f;
      }
    }
    // the hair on the middle level's triangles (strands hide what a finer surface under them would add); a beard and a
    // moustache on the finest (the face under them is the finest, and would show through a coarser coat)
    const idx = [], hairy = j => cls[j] === HAIR;
    for (const [I, face] of [[headP.I[so.from ?? 1], false], [headP.I[0], true]]) for (let t = 0; t < I.length; t += 3) {
      const a = I[t] + off, b = I[t + 1] + off, c = I[t + 2] + off, onHair = hairy(a) || hairy(b) || hairy(c);
      if (face ? !onHair && grow[a] + grow[b] + grow[c] > 0 : onHair && onHead) idx.push(a, b, c);
    }
    hairGeo = fur.shell(geos[0], {
      index: idx, where: grow, colors: cols, cover, length: so.length ?? .012, tile: so.tile ?? .06, thin: 0, ease: .25,
      uv: { centre: HC, crown: sp.hairStyle === 'bun' ? [HC[0], HC[1] + .03, HC[2] - .112] : [HC[0], HC[1] + .1, HC[2] - .045], droop: sp.hairStyle === 'long' ? .8 : .35 },
    });
    if (!hairGeo.userData.fur.tris) hairGeo = null;
  }

  // a loose copy of a hat or a pack (the helmet that flies off, the pack left behind): the middle level's
  // triangles in a plain mesh, its middle at the mesh's origin; userData.at is where that sits on its bone
  const looseGeo = {};
  const loose = name => {
    const pi = gearPiece[name]; if (pi == null) return null;
    let g = looseGeo[name];
    if (!g) {
      const p = pieces[pi], off = offs[pi], a = atOf(gearBones[name]), G = geos[0].attributes, lp = floatsOf(G.position, off, p.n), count = new Array(CLASSES.length).fill(0);
      for (let i = 0; i < p.n; i++) { lp[i * 3] -= a[0]; lp[i * 3 + 1] -= a[1]; lp[i * 3 + 2] -= a[2]; count[cls[off + i]]++; }
      g = looseGeo[name] = new BufferGeometry();
      // (read back from the person's own lists, which are kept small, slim.js: the plain lists they were made from are let go)
      g.setAttribute('position', new BufferAttribute(lp, 3)); g.setAttribute('normal', new BufferAttribute(floatsOf(G.normal, off, p.n), 3));
      g.setAttribute('color', new BufferAttribute(floatsOf(G.color, off, p.n), 3)); g.setAttribute('uv', new BufferAttribute(floatsOf(G.uv, off, p.n), 2)); g.setAttribute('gsThin', new BufferAttribute(new Float32Array(p.n * 2), 2));
      g.setAttribute('uv1', new BufferAttribute(floatsOf(G.uv1, off, p.n), 2));   // (where it is on the picture of seams: a pouch that comes loose keeps its stitching)
      g.setIndex(new BufferAttribute(p.I[1], 1)); g.computeBoundingBox();
      const c = g.boundingBox.getCenter(new Vector3()); g.translate(-c.x, -c.y, -c.z); g.computeBoundingSphere();
      g.userData = { at: [c.x, c.y, c.z], mat: M[CLASSES[count.indexOf(Math.max(...count))]] || M.far };
    }
    const m = new Mesh(g, g.userData.mat); m.castShadow = sh; m.userData.at = g.userData.at; m.name = 'human:' + name;
    return m;
  };

  const sh = o.shadows !== false, scale = (o.scale ?? sp.tall) * (sp.fem ? .945 : 1), tris = geos.map(g => g.index.count / 3);
  const wetGeo = headP && sp.face.real ? wetOf(sp.face, bones) : null, occGeo = headP && sp.face.real ? occOf(sp.face, bones) : null;
  // Colours put on over the person's own clothes (dress): each level's colours again, each garment's points times its new colour over its
  // old, and the hair's strips and strands by the hair's; the rest of each level's lists are the person's own, shared, never sent again.
  // Kept for the few last asked for (a city's full people come and go as the camera walks by them, wearing the colours they wore in the
  // crowd); one nobody still standing in the scene wears is let go after DRESS_KEEP more, only its colours freed on the chip.
  const dressed = new Map(), DRESS_KEEP = 4, ownWear = geos[0].userData.wearOwn;
  const recolour = (g, T, all = -1) => {
    const A = g?.attributes.color; if (!A) return g;
    const W = g.userData.wear, n = A.count, sz = A.itemSize, a = A.array, b = new a.constructor(a.length), K = T.map((t, i) => t && ownWear[i] ? t.map((v, c) => v / Math.max(1e-5, ownWear[i][c])) : null);
    for (let j = 0; j < n; j++) { const o = j * sz, k = K[(all >= 0 ? all + 1 : W ? W[j] : 0) - 1]; for (let c = 0; c < sz; c++) b[o + c] = k && c < 3 ? a[o + c] * k[c] : a[o + c]; }
    const d = new BufferGeometry(); for (const name in g.attributes) d.setAttribute(name, g.attributes[name]);
    const nc = new BufferAttribute(b, sz, A.normalized); nc.gpuType = A.gpuType; nc.name = A.name; d.setAttribute('color', nc);
    d.setIndex(g.index); for (const gr of g.groups) d.addGroup(gr.start, gr.count, gr.materialIndex); d.boundingSphere = g.boundingSphere?.clone() || null; d.userData = { ...g.userData, gsKeyAs: g };   // (cluster detail: the person's own clusters, detail.js keyOf)
    return d;
  };
  // (only the new colours freed: three frees what a geometry lists when it is disposed of, and the rest is still the person's)
  const freeColours = d => { if (!d || d.gsDressOf === undefined) return; const A = d.attributes, I = d.index; d.attributes = { color: A.color }; d.index = null; d.dispose(); d.attributes = A; d.index = I; };
  const dressOf = wear => {
    const T = wearTargets(wear, ownWear); if (!T.some(Boolean)) return null;
    const key = T.map(t => t ? t.map(v => v.toFixed(4)).join(',') : '-').join('|'); let e = dressed.get(key);
    if (!e) {
      const hair = T[4] ? 4 : -1, mk = g => { const d = recolour(g, T); if (d !== g) d.gsDressOf = key; return d; };
      e = { key, geos: geos.map(g => mk(g)), near: nearGeo ? mk(nearGeo) : null, cards: hair >= 0 && cardGeo ? recolour(cardGeo, T, hair) : null, strands: hair >= 0 && strandGeo ? recolour(strandGeo, T, hair) : null, who: new Set() };
      for (const d of [e.cards, e.strands]) if (d) d.gsDressOf = key;
    } else dressed.delete(key);
    dressed.set(key, e);   // (the last asked for last: the first ones are the oldest)
    let spare = 0; for (const [k, x] of [...dressed].reverse()) {
      for (const r of x.who) if (r.gsDress !== k || !r.parent) x.who.delete(r);
      if (x.who.size || x === e || ++spare <= DRESS_KEEP) continue;
      dressed.delete(k); for (const d of [...x.geos, x.near, x.cards, x.strands]) freeColours(d);
    }
    return e;
  };
  let born = 0;   // (each twin walks a little differently: a squad of two or three faces is not a squad of clones on the move)
  const stand = () => {
    const B = tree(), root = new Group(), n = born++;
    root.add(B.hips); B.armL.rotation.z = ARM; B.armR.rotation.z = -ARM; root.updateMatrixWorld(true);   // bound with the arms out, as sculpted
    const skel = new Skeleton(bones.map(b => B[b]));
    skel.gsPoseRoot = root;   // pose-origin.js: close facial features share a small palette on a shifted view
    const jointAt = ['elbowL', 'elbowR', 'kneeL', 'kneeR'].map(b => { const i = bones.indexOf(b); return i < 0 ? null : _v3.setFromMatrixPosition(_m4.copy(skel.boneInverses[i]).invert()).toArray(); });   // (where the elbows and knees were as the mesh was made: the creases in the clothes there)
    B.armL.rotation.z = B.armR.rotation.z = 0; root.updateMatrixWorld(true);
    // Further off (the middle and far levels) nobody can see a finger bend, a toe or the turn of a forearm: there each of
    // those small bones stands in as the one it hangs from (the same skin, no other set of weights), is not worked
    // out at all, and is left out of the scene while the person is at those levels. A squad far off then costs about
    // what it did on fifteen bones (thirty people, posing and bones in JavaScript each frame, on a desktop core: .17 ms
    // on fifteen bones, .47 ms on these close up, .2 ms further off; hundreds are a crowd's work: gs.props.Crowd).
    const whole = bones.map((b, i) => { let k = b; while (FINE.test(k)) k = parent[k]; return k === b ? -1 : bones.indexOf(k); }), small = bones.filter((b, i) => whole[i] >= 0).map(b => B[b]);
    const holds = b => { for (const c of b.children) if (!c.isBone || holds(c)) return true; return false; };
    const far = new Skeleton(bones.map((b, i) => B[whole[i] < 0 ? b : bones[whole[i]]]), bones.map((b, i) => skel.boneInverses[whole[i] < 0 ? i : whole[i]]));
    far.update = function () {
      const M = this.boneMatrices, inv = this.boneInverses, bs = this.bones;
      for (let i = 0; i < bs.length; i++) { const w = whole[i]; if (w < 0) _m4.multiplyMatrices(bs[i].matrixWorld, inv[i]).toArray(M, i * 16); else M.copyWithin(i * 16, w * 16, w * 16 + 16); }
      if (this.boneTexture !== null) this.boneTexture.needsUpdate = true;
    };
    const lods = geos.map((g, L) => { const m = new SkinnedMesh(g, matsFor[L]); m.castShadow = m.receiveShadow = sh; m.name = 'human' + L; m.frustumCulled = true; m.boundingSphere = new Sphere(new Vector3(0, .95, 0), 1.7); root.add(m); m.bind(L ? far : skel, new Matrix4()); m.visible = L === 0; return m; });
    // the near level (nearLevel): on the close level's bones, shown in its place on WebGPU from where the person is a few metres off
    // (NEAR_PX) to where the middle level takes over; its pieces' pictures put on the chip as it is first wanted (bake-atlas.js)
    const near = nearGeo ? new SkinnedMesh(nearGeo, nearMats) : null;
    if (near) {
      near.name = 'human:near'; near.castShadow = false; near.receiveShadow = sh; near.frustumCulled = true; near.boundingSphere = new Sphere(new Vector3(0, .95, 0), 1.7);
      root.add(near); near.bind(skel, new Matrix4()); near.visible = false; near.onBeforeRender = () => bakeSeen(nearGeo);
    }
    // The shadow body. Each level drew its own shadow: close up 52,000 to 78,000 triangles a person went into every shadow
    // map and every part of one again (HD.info.shTris: twelve people close by, 513,000 a frame), to fill a few hundred
    // texels each, a texel being 2 to 5 cm across. The far level (2,200 triangles, one material) is as good a shadow at
    // that size (the sun's normal bias alone is 4 cm), so it casts for every level: its own triangles and only the
    // points they use (posed once a frame like the rest, skin-gpu.js), on a layer only the passes that draw shadows have
    // (scene-list.js BODY_LAYER), so the picture, reflections and rays never see it. The levels shown cast nothing then.
    // Contact shadows (the sun mask's short rays) still come from what the picture shows: a nose on a cheek, a hand on a
    // cup. HD.shadowBody = false: each level casts its own again (hd3d.js shadowLights).
    const body = sh ? new SkinnedMesh(geos[2], bodyMat()) : null;
    if (body) {
      body.name = 'human:shadow body'; body.castShadow = true; body.receiveShadow = false; body.layers.set(BODY_LAYER); body.userData.noAO = true;
      body.frustumCulled = true; body.boundingSphere = new Sphere(new Vector3(0, .95, 0), 1.7); root.add(body); body.bind(far, new Matrix4());
      body.userData.gsShadowFor = near ? [...lods, near] : lods;
      for (const m of lods) m.castShadow = false;
      // (WebGL poses the far bones only for a mesh the picture draws: close up, none of those is on them, so the shadow's own pass does)
      body.onBeforeShadow = r => { const f = r.info?.render?.frame; if (f === undefined || far.gsFrame !== f) { far.gsFrame = f; far.update(); } };
    }
    // (a real face's wet eyes: their own see-through mesh on the same bones, close up only)
    const wet = wetGeo ? new SkinnedMesh(wetGeo, M.wet) : null;
    if (wet) { wet.name = 'human:wet'; wet.castShadow = wet.receiveShadow = false; wet.userData.noAO = true; wet.frustumCulled = true; wet.boundingSphere = new Sphere(new Vector3(0, .95, 0), 1.7); root.add(wet); wet.bind(skel, new Matrix4()); }
    const occ = occGeo ? new SkinnedMesh(occGeo, M.occ) : null;   // (and the shadow the lids cast over the eyes: drawn before the wet film's shine)
    if (occ) { occ.name = 'human:eye shadow'; occ.castShadow = occ.receiveShadow = false; occ.userData.noAO = true; occ.renderOrder = -1; occ.boundingSphere = new Sphere(new Vector3(0, .95, 0), 1.7); root.add(occ); occ.bind(skel, new Matrix4()); }
    // (a real head of hair's strips, twice over: solid, then see-through; close up only. The sculpted hair under them casts the shadow)
    const strips = cardGeo ? [M.cards, M.cardsSoft].map((mt, k) => { const c = new SkinnedMesh(cardGeo, mt); c.name = k ? 'human:hair strips (soft)' : 'human:hair strips'; c.castShadow = false; c.receiveShadow = sh; c.boundingSphere = new Sphere(new Vector3(0, .95, 0), 1.7); root.add(c); c.bind(skel, new Matrix4()); return c; }) : [];
    // (a real head of hair's strands: on WebGPU only, close up, where the strips are then hidden; WebGL has no way to turn them to the camera)
    const strandMesh = strandGeo ? new SkinnedMesh(strandGeo, M.strands) : null;
    let fullHair = strandGeo;
    const drawHair = () => {
      strandMesh.geometry = HD.strandCull !== false && (!cur || strandMesh.visible)
        ? strandDraw(fullHair, strandMesh.userData.gsKeep) : fullHair;
    };
    if (strandMesh) {
      strandMesh.name = 'human:hair strands'; strandMesh.castShadow = false; strandMesh.receiveShadow = sh; strandMesh.boundingSphere = new Sphere(new Vector3(0, .95, 0), 1.7);
      strandMesh.userData.detail = false; strandMesh.userData.gsKeep = 1; root.add(strandMesh); strandMesh.bind(skel, new Matrix4());
      for (const c of strips) c.material = c.material === M.cards ? M.cardsUnder : M.cardsSoftUnder;
    }
    root.scale.setScalar(scale);
    root.name = 'human'; root.mesh = lods[0]; root.lods = lods; root.near = near; root.shadowBody = body; root.bones = B; root.wet = wet; root.eyeShadow = occ; root.strips = strips; root.strands = strandMesh;
    root.rig = rigOf(B, scale, root, sp, n);
    root.grime = root.rig.grime = new Grime(B, jointAt);   // (how wet, muddy, dusty and snowy, and the elbows' and knees' bends: what the clothes' and skin's look reads on WebGPU)
    for (const m of near ? [...lods, near] : lods) { m.userData.gsGrime = root.grime.v; m.userData.gsBends = root.grime.bends; }
    for (const [name, how] of hung) {
      const h = root.rig.hang(B[name], how);
      if (name === 'hem' || /^coat[LRB]$/.test(name)) {
        h.cloth = true;
        // A knitted waistband holds the bomber snug. Denim hangs further
        // from the hips and takes a little longer to settle after a turn.
        if (sp.face.real && sp.jacket?.kind === 'bomber') Object.assign(h, { stiff: 97, damp: 14, swing: .019, bounce: .0006, most: .10 });
        if (sp.face.real && sp.jacket?.kind === 'denim') Object.assign(h, { stiff: 76, damp: 11, swing: .031, bounce: .001, most: .17 });
      }
    }
    root.face = root.rig.face = new LiveFace(root, B, { lid: headP?.lid,
      droop: sp.face.real ? (sp.face.gnm ? -.045 + .055 * ss(45, 75, sp.face.age ?? 30) : .14) : 0,
      bias: sp.face.real ? Math.sin((sp.face.aseed ?? 0) + 1) * (sp.face.asym ?? .3) : 0 });
    root.breath = root.rig.breath;   // (breathing and soft flesh: it runs by itself; set breath.on = false to hold it, breath.puff for a winded one)
    root.idle = root.rig.idle = new Idle(root, root.rig);   // (fidgets, the head after the eyes, glances, gestures: person.idle)
    root.act = root.rig.act = new Act(root, root.rig);   // (acting what they say, and listening: person.act)
    // (looks that change while the game runs, made the first time they are asked for: human-looks.js)
    let looks = null; Object.defineProperty(root, 'looks', { get: () => (looks ||= new Looks(root, { skin: pal.skin, hair: pal.hair, fem: sp.fem })) });
    // (a real face's eyeballs a hair smaller than the lids were sculpted round: the lower lid lies on the ball, and where it dipped a fraction
    // of a millimetre into it the white showed through the lid's edge as the eye turned and the iris, set back in the ball, went by)
    if (sp.face.real) root.face.eyeSize = .975;
    let cur = 0, posed = 0, nearOn = false;
    // what is shown at a level: close up the wet eyes, the lids' shadow and the hair strips go with the body
    const parts = (L, nr = nearOn) => L ? [lods[L]] : [nr ? near : lods[0], wet, occ, ...strips, strandMesh].filter(Boolean);
    // the bones and the rig for a level (while a fade runs, for the finer of the two drawn)
    const posedAs = L => {
      if (!L !== !posed) {
        for (const bone of small) { const kids = bone.parent.children, i = kids.indexOf(bone); if (L) { if (i >= 0) kids.splice(i, 1); } else if (i < 0) kids.push(bone); }   // (the small bones: in the scene only close up)
        if (small.some(holds)) sceneEdited(root);   // (something a game hung on a finger or the jaw: the scene's list has to know it went or came back)
      }
      posed = L; root.rig.fine = !L; root.rig.near = L < 2;   // (and the rig leaves the forearm's turn and the toes alone meanwhile; at the far level it leaves the feet as posed too)
    };
    Object.defineProperty(root, 'lod', { get: () => cur, set(v) {
      v = Math.max(0, Math.min(2, v | 0)); if (v === cur) return;
      const from = cur; cur = v;
      // (seen on screen: both levels drawn for a moment, each dithered, rather than a pop: lod-fade.js)
      if (fadeLevels(root, parts(from), parts(v), () => posedAs(cur))) posedAs(Math.min(from, v, posed));
    } });
    // (between the near level and the close one while close: faded like any change of level; further off, the one coming close will show)
    const toNear = nr => { if (nr === nearOn) return; if (cur === 0) { const from = parts(0); nearOn = nr; fadeLevels(root, from, parts(0)); } else nearOn = nr; };
    /** The near level in place of the close one: true always (tools, comparisons; WebGPU only), false never, undefined by distance (see()). */
    root.nearLevel = undefined;
    const fadeParts = [...lods, near, wet, occ, ...strips, strandMesh].filter(Boolean);   // (one list: lod-fade.js asks for it each frame the person is on screen)
    fadeable(root, () => fadeParts);
    /** Picks the level of detail by how tall the person stands on screen (pixels): call each frame, or now and then. A phone on a lower quality tier moves to the coarser levels sooner. */
    const wp = new Vector3();
    root.see = (cam, screenH = 800) => {
      const d = cam.position.distanceTo(root.getWorldPosition(wp)), px = 1.8 * root.scale.y / (2 * Math.max(.1, d) * Math.tan((cam.fov || 50) * PI / 360)) * screenH * (DETAIL[HD.tier] ?? 1);
      const L = px > (cur === 0 ? 190 : 230) ? 0 : px > (cur <= 1 ? 48 : 60) ? 1 : 2;
      // (the near level in place of the close one: on WebGPU, from a few metres off, once its pictures are on the chip)
      if (L === 0) toNear(!!near && (root.nearLevel ?? (speed.gpu && HD.bakedNear !== false && px < NEAR_PX[nearOn ? 1 : 0])) && bakeReady(nearGeo));
      root.lod = L;
      // (the strands: all of them with the head filling much of the screen, a share of them further off, each drawn as much thicker: human-strands.js)
      if (strandMesh) {
        strandMesh.userData.gsKeep = Math.max(.0625, Math.min(HD.strandShare ?? STRANDS[HD.tier] ?? 1, px / 5000));
        drawHair();
      }
      return root.lod;
    };
    const gear = {};
    for (const name of Object.keys(gearBones)) { const bone = B[name]; gear[name] = { get visible() { return bone.scale.x > 0; }, set visible(on) { bone.scale.setScalar(on ? 1 : 0); }, bone, loose: () => loose(name) }; }
    // armour: each piece on a bone of its own, the kinds not worn ready and hidden, so changing what is worn builds nothing
    const armour = armourOf(armourAt, gear, sp.hat?.kind);
    // hands that take hold of things: a point in each palm, and both arms bent to bring them where they are wanted
    const inHand = { L: null, R: null }, ZERO = [0, 0, 0];   // (what each hand carries: root.carry)
    const palm = {}; for (const sd of ['L', 'R']) { const q = new Object3D(); q.position.set(sd === 'L' ? -.014 : .014, -.082, .012); B['hand' + sd].add(q); palm[sd] = q; }
    const tgt = new Vector3(), pole = new Vector3();
    /**
     * Both hands onto a thing he holds (a rifle, a wheel, a rope): right and left are points in the thing's own
     * space (null leaves that arm to its pose). Call after rig.update(), each frame he is seen close. elbows:
     * { right, left } where each elbow points, in the chest's space (default: the right out and down, the left down).
     */
    root.hold = (thing, right, left, elbows = {}) => {
      root.updateMatrixWorld(true); thing.updateWorldMatrix(true, false);
      const arms = [['R', right, elbows.right || [-.55, 0, -.02]], ['L', left, elbows.left || [.3, -.25, .22]]].filter(a => a[1]);
      // (twice: the shoulder goes with the arm, a little up and forward as it is raised, and the arm is then bent again from where the shoulder has gone)
      for (let pass = 0; pass < 2 && arms.length; pass++) {
        for (const [sd, pt, el] of arms) {
          tgt.set(pt[0], pt[1], pt[2]).applyMatrix4(thing.matrixWorld); pole.set(el[0], el[1], el[2]).applyMatrix4(B.spine.matrixWorld);
          reach(B['arm' + sd], B['fore' + sd], tgt, { pole, end: palm[sd] });
        }
        if (!pass) { root.rig.fill(); root.updateMatrixWorld(true); }
      }
      for (const [sd, pt] of arms) closeOnThing(sd, thing, pt);   // (and the fingers round it)
      if (root.idle) root.idle.handsBusy = 2;   // (no hand shaken out of the grip)
      return root;
    };
    // hands and feet onto things in the world: the ball of each foot, the middle of a closed hand, each limb bent to reach
    const ball = {}, fist = {}; for (const sd of ['L', 'R']) { const q = new Object3D(); q.position.set(0, -.07, .1); B['foot' + sd].add(q); ball[sd] = q; const f = new Object3D(); f.position.set(sd === 'L' ? -.03 : .03, -.104, .004); B['hand' + sd].add(f); fist[sd] = sp.hands === 'grip' ? f : palm[sd]; }
    const q0 = new Quaternion(), q1 = new Quaternion(), q2 = new Quaternion(), q3 = new Quaternion(), ax = new Vector3(), nn = new Vector3(), dd = new Vector3(), cr = new Vector3();
    /**
     * Hands and feet onto points in the world (a rung, a ledge, a bar, a wheel): touch({ handL: point, handR: point,
     * footL: point, footR: point }), any of them. A hand meets its point with the palm (hands: 'grip' close round
     * it), a foot with the ball of the foot. Options: blend 0..1 how far each is carried there from its pose (a
     * number, or one a limb: { handL: .5 }), to ease a grip on and off; elbows, knees: { L, R } where each points,
     * in the chest's (hips') space; palms: { L, R } the way each palm faces, in the world (the forearm turns);
     * level: 0..1 how flat each foot is held to the floor he stands on (a number, or { L, R }); round: the radius
     * of the bar or rung a hand closes round, its point the bar's middle (metres, a number or { L, R }; hands: 'grip'
     * close round 1.6 cm by themselves, 0 lays a hand open on it). After rig.update().
     */
    root.touch = (pts, { blend = 1, elbows = {}, knees = {}, palms = {}, level = 0, round = HAND.grip ? .016 : 0 } = {}) => {
      root.updateMatrixWorld(true);
      if (root.idle && (pts.handL || pts.handR)) root.idle.handsBusy = 2;   // (no hand shaken off a rung)
      for (const [name, sd, up, low, end, at, bend] of [['handL', 'L', B.armL, B.foreL, fist.L, B.spine, elbows.L || [.45, -.5, -.25]], ['handR', 'R', B.armR, B.foreR, fist.R, B.spine, elbows.R || [-.45, -.5, -.25]],
        ['footL', 'L', B.legL, B.shinL, ball.L, B.hips, knees.L || [.14, -.3, 1]], ['footR', 'R', B.legR, B.shinR, ball.R, B.hips, knees.R || [-.14, -.3, 1]]]) {
        const pt = pts[name], k = typeof blend === 'number' ? blend : blend[name] ?? 1; if (!pt || k <= 0) continue;
        const hand = name[0] === 'h', tip = hand ? B['hand' + sd] : B['foot' + sd];
        q0.copy(up.quaternion); q1.copy(low.quaternion); q2.copy(tip.quaternion); q3.copy(tip.quaternion);
        pole.set(bend[0], bend[1], bend[2]).applyMatrix4(at.matrixWorld);
        tgt.set(pt.x ?? pt[0], pt.y ?? pt[1], pt.z ?? pt[2]);
        reach(up, low, tgt, { pole, end });
        const face = hand ? palms[sd] : null, flat = hand ? 0 : typeof level === 'number' ? level : level[sd] ?? 0;
        if (face) {
          // turn the hand about the forearm's length until the palm faces that way (as far as a wrist goes)
          low.updateWorldMatrix(true, true);
          ax.copy(tip.position).normalize(); const local = ax.clone(); ax.transformDirection(low.matrixWorld);
          nn.set(sd === 'L' ? -1 : 1, 0, 0).transformDirection(tip.matrixWorld); nn.addScaledVector(ax, -nn.dot(ax));
          dd.set(face.x ?? face[0], face.y ?? face[1], face.z ?? face[2]); dd.addScaledVector(ax, -dd.dot(ax));
          if (nn.lengthSq() > 1e-6 && dd.lengthSq() > 1e-6) {
            const an = Math.atan2(cr.crossVectors(nn, dd).dot(ax), nn.dot(dd));
            tip.quaternion.premultiply(q2.setFromAxisAngle(local, Math.max(-1.9, Math.min(1.9, an)))); q2.copy(tip.quaternion);   // (the hand turns at the wrist end of the forearm, whose skin follows it there and stays put at the elbow)
            reach(up, low, tgt, { pole, end });
          }
        }
        if (flat > 0) {
          // the sole flat to his own floor, the toes the way he faces; then the leg again, as the ball of the foot has moved
          low.updateWorldMatrix(true, false);
          low.getWorldQuaternion(q2).invert().multiply(root.getWorldQuaternion(new Quaternion()));
          tip.quaternion.slerp(q2, flat); q2.copy(tip.quaternion);
          reach(up, low, tgt, { pole, end });
        }
        if (hand) { root.rig.fill(); root.updateMatrixWorld(true); reach(up, low, tgt, { pole, end }); }   // (the shoulder has gone with the arm: once more from there)
        if (k < 1) { up.quaternion.slerpQuaternions(q0, q2.copy(up.quaternion), k); low.quaternion.slerpQuaternions(q1, q2.copy(low.quaternion), k); tip.quaternion.slerpQuaternions(q3, q2.copy(tip.quaternion), k); }
        const rr = hand ? (typeof round === 'number' ? round : round[sd] ?? 0) : 0;
        if (rr > 0) { root.updateMatrixWorld(true); closeRound(sd, tgt, rr, k); }   // (the fingers round the bar, as far as the hand has been carried there)
      }
      root.rig.fill();
      return root;
    };
    // the fingers: each joint's bone, the way it bends, and how far it is bent as sculpted
    const FB = {}; for (const sd of ['L', 'R']) FB[sd] = ['thumb', 'index', 'middle', 'ring', 'little'].map(f => [1, 2, 3].map(j => B[f + j + sd]).filter(Boolean));
    // each finger's tip from its last joint, in that joint's own space (as sculpted: the other hand's in a mirror)
    const TIP = {}; for (const sd of ['L', 'R']) TIP[sd] = ['thumb', 'index', 'middle', 'ring', 'little'].map(f => { const J = HAND[f], a = J[J.length - 2], b = J[J.length - 1]; return new Vector3((b[0] - a[0]) * (sd === 'L' ? 1 : -1), b[1] - a[1], b[2] - a[2]); });
    const CURL = [1.5, 1.75, 1.1], THUMB = [.55, .85], was = HAND.grip ? .8 : .2;
    // one finger bent to k (0 flat, 1 a fist; null as sculpted)
    // one finger bent to k (0 flat, 1 a fist; null as sculpted), its last joint w further (a finger wrapped round something thick)
    const bend = (sd, f, k, w = 0) => {
      const m = sd === 'L' ? 1 : -1, list = FB[sd][f], last = list.length - 1;
      list.forEach((bone, j) => {
        const q = j === last ? k + w : k;
        if (k == null) bone.quaternion.identity();
        else if (f === 0) bone.quaternion.setFromAxisAngle(ax.set(HAND.turn[0], m * HAND.turn[1], m * HAND.turn[2]), (q - was) * THUMB[j]);   // (the other hand: the same turn in a mirror)
        else bone.rotation.set(0, 0, -m * (CURL[j] * q - HAND.bend[j]));
      });
    };
    // ---- hands that hold: a hand left to the engine (every hand, until a game sets its fingers itself) closes its fingers round what it
    // holds, each until it meets it (hold(): the thing's own shape; touch() with round: a bar), lies relaxed when it holds nothing, a
    // little more closed at a run, and eases from one to the other. Close up only (rig.fine), like the other small bones.
    // a hand hanging at rest: the thumb and the index straightest, each finger after a little more curled. A hand sculpted closed (hands: 'grip')
    // opens no further than OPEN: its fingertips are sculpted against the palm, and opened further the skin between them draws out into a thread
    // (each person's own: a little more or less curled, as no two people's hands hang alike. Held flatter, a crowd's hands had hung open
    // like a shop dummy's: a real hand at rest is curled about a quarter of the way at the index to a half at the little finger)
    const hr = rngOf('hand:' + (sp.o.seed ?? JSON.stringify([sp.o.sex, sp.face.age]))), own = (hr() - .5) * .12;
    const OPEN = HAND.grip ? .3 : 0, RELAX = HAND.grip ? [.55, .3, .33, .38, .44] : [.2, .26, .34, .42, .5].map((v, f) => v + own + (hr() - .5) * .05 * (f > 0));
    const five = () => [0, 0, 0, 0, 0], auto = { L: true, R: true }, curl = { L: RELAX.slice(), R: RELAX.slice() }, wrap = { L: five(), R: five() }, gripped = { L: -9, R: -9 };
    const want = { L: five(), R: five() }, wantW = { L: five(), R: five() }, touched = { L: five(), R: five() }, touchedW = { L: five(), R: five() };   // (what the last grip asked for, and where each finger met it)
    let frame = 0;
    for (const sd of ['L', 'R']) curl[sd].forEach((k, f) => bend(sd, f, k));
    root.rig.hands = { far() { B.handL.scale.setScalar(1); B.handR.scale.setScalar(1); }, step(dt, speed = 0) {
      frame++; const run = .22 * ss(2.2, 5, Math.abs(speed));
      for (const sd of ['L', 'R']) {
        // (a bag held a little out from the side, as a bag is: hung from an arm that hangs close, it went into the thigh, and the hand into a loose top's hem)
        const t = inHand[sd], out = t ? BAG_OUT[t.userData.carried] : 0; if (out) B['arm' + sd].rotateZ(sd === 'L' ? out : -out);
        if (t) { hang(t); if (auto[sd]) closeOnThing(sd, t, ZERO); }   // (what is carried: the fingers round it, a bag hanging from it)
        pocketIn(sd, dt);
        if (!auto[sd]) continue;
        const held = gripped[sd] >= frame - 2, c = curl[sd], w = wrap[sd], ease = (a, to) => a + (to - a) * (1 - Math.exp(-dt * (to > a ? 14 : 7)));   // (closing quicker than letting go)
        for (let f = 0; f < 5; f++) { c[f] = ease(c[f], held ? want[sd][f] : RELAX[f] + run * (f ? 1 : .4)); w[f] = ease(w[f], held ? wantW[sd][f] : 0); bend(sd, f, c[f], w[f]); }
        keepOff(sd, dt);
      }
    } };
    // ---- hands kept off the thighs and hips: a hand left to the engine hangs where its pose puts it, and that pose is everyone's; on a person
    // with full thighs, a loose top's hem or a jacket over the hips, its fingers had gone a centimetre into the trousers standing and two
    // walking. Each frame (close up) the fingers are measured against what the thighs and hips wear, as sculpted, and the arm is swung
    // out from the shoulder just far enough to clear it, then let back slowly once there is room (so a hand does not tick in and out).
    // The shape round each bone: for each step along it and each way round it, the furthest point of the mesh that bone carries,
    // in its own space (keepZones: worked out once a body, kept with its mesh)
    const keep = { L: 0, R: 0 }, kh = new Vector3(), kv = new Vector3(), km = new Matrix4(), KEEP_BONES = ['legL', 'legR', 'hips'];
    let zones = null;
    const keepOff = (sd, dt) => {
      if (root.rig.fine === false || !lods[0].skeleton) return;
      if (!zones && !(zones = keepZones(lods[0], KEEP_BONES.map(n => B[n])))) return;   // (worked out a slice a frame: until then, the pose as it is)
      if (!zones.length) return;
      const arm = B['arm' + sd], sg = sd === 'L' ? 1 : -1, sc = root.scale.y;
      if (keep[sd] > 0) arm.rotateZ(sg * keep[sd]);
      // (measured a frame in three, each hand on its own frame, the arm kept where it was found in between: a third of the cost, and a hand
      // moves little in two frames; dt counted over the three)
      if ((frame + (sd === 'L' ? 0 : 1)) % 3) return; dt *= 3;
      for (const z of zones) z.begin();
      arm.parent.updateWorldMatrix(true, false); arm.updateMatrixWorld(true);   // (once; the points are then read from the matrices as they stand)
      for (let it = 0; it < 3; it++) {
        // (the knuckles and the tips of the fingers, and the hand's own bone: how deep the deepest is, and how far it is from the shoulder)
        let pen = -1, dist = 1;
        kv.setFromMatrixPosition(arm.matrixWorld);
        const test = p => { for (const z of zones) { const d = z.depth(p); if (d > pen) { pen = d; dist = Math.max(.15 * sc, p.distanceTo(kv)); } } };
        kh.setFromMatrixPosition(B['hand' + sd].matrixWorld); test(kh);
        for (let f = 0; f < 5; f++) { const list = FB[sd][f], end = list[list.length - 1]; for (const b of list) { kh.setFromMatrixPosition(b.matrixWorld); test(kh); } kh.copy(TIP[sd][f]).multiplyScalar(.85).applyMatrix4(end.matrixWorld); test(kh); }
        if (pen > 0) { const d = Math.min(.25, pen * sc / dist * 1.15); keep[sd] += d; arm.rotateZ(sg * d); arm.updateMatrixWorld(true); continue; }
        // (room to spare: back towards the pose, a little a frame, never past where it would touch again)
        if (it === 0 && keep[sd] > 0) { const back = Math.min(keep[sd], dt * .35, Math.max(0, -pen - .004) * sc / dist); keep[sd] -= back; arm.rotateZ(-sg * back); arm.updateMatrixWorld(true); }
        break;
      }
    };
    // ---- a hand in a pocket, fitted to the person: the pocket gesture's pose is everyone's, and on one person the index lay along the
    // top of the jeans, on another the little finger, and the cloth cut the fingers off at ragged knuckles. There is no pocket in the
    // cloth to take the hand, so the hand goes in under the cloth, past the knuckles, with the wrist at the pocket's mouth: while
    // rig.hands.pocket[sd] is up (Idle's pocket gestures set it), the wrist and the arm are turned a little, each measured frame, to put
    // the knuckles, the fingers' middles, the thumb and the palm's edges under the clothes' surface there (pocketSurface: the trousers,
    // and the top or the jacket where it hangs over them) without the wrist going in after them. And the hand is made a third smaller
    // while it is in (PK_SHRINK): at its full size its back and knuckles still came out through the cloth as ragged patches, there
    // being no pocket's room under it, and smaller, what shows at the mouth is a hand going in. Kept and put back each frame like
    // keep; eased away as the gesture ends.
    const pk = { L: [0, 0, 0, 0], R: [0, 0, 0, 0] }, pkRest = { L: 0, R: 0 }, pkLook = { L: { i: 0 }, R: { i: 0 } }, PK_GRID = [];
    for (let i = 0; i < 81; i++) PK_GRID.push([i % 3, (i / 3 | 0) % 3, (i / 9 | 0) % 3, i / 27 | 0].map(v => (v - 1) * .6));
    const PK_SHRINK = .35, PK_IN = .015, PK_WRIST = .02, PK_STEP = [.05, .07, .05, .03], PK_TURN = [.4, .5, .4, .1], kp = new Vector3();
    const pocketIn = (sd, dt) => {
      const w = root.rig.hands.pocket?.[sd] ?? 0, c = pk[sd];
      const hand = B['hand' + sd], arm = B['arm' + sd], k = Math.max(w, .001);
      hand.scale.setScalar(1 - PK_SHRINK * Math.max(0, w));
      if (w <= 0) { pkLook[sd].i = 0; if (!(c[0] || c[1] || c[2] || c[3])) return; for (let i = 0; i < 4; i++) c[i] = Math.abs(c[i]) < .002 ? 0 : c[i] * Math.exp(-dt * 6); }
      const put = a => { arm.rotateZ(a[3] * k); hand.rotateX(a[0] * k); hand.rotateY(a[1] * k); hand.rotateZ(a[2] * k); };
      const q0 = hand.quaternion.clone(), a0 = arm.quaternion.clone();
      put(c);
      if (w <= 0 || root.rig.fine === false || !lods[0].skeleton || (frame + (sd === 'L' ? 1 : 2)) % 3) return;
      if (pkRest[sd] > 0 && w >= 1) { pkRest[sd]--; return; }   // (settled: looked at again a third as often, while the gesture is held)
      const S = pocketSurface(sd); if (!S) return;
      arm.parent.updateWorldMatrix(true, false);
      // (how wrong a turn is: each point of the hand less deep under the cloth than it should be, the wrist deeper than PK_WRIST, and a
      // little for the turn itself; the points are the bones' joints, down the middle of a finger: PK_IN is a finger's half thickness and a bit)
      // (out: how far a point stands out of the clothes, the trousers or what hangs over them, whichever it is further under; legs: of the
      // trousers alone, for the wrist; poke: a point under the cloth over the trousers but within a hand's half thickness of its face, or
      // just through it: the back of a hand had shown through a hoodie's front)
      const sc = root.scale.y || 1, far = (T, p) => T.P?.length ? T.at(p, null) ?? T.at(p, .12, .12) : .12, th = FB[sd][0], tb = th[th.length - 1];
      const out = p => Math.min(far(S.legs, p), S.over.P?.length ? S.over.at(p, .12, .06, true) : .12) / sc, legs = p => far(S.legs, p) / sc;
      const poke = (p, r = .012) => { if (!S.over.P?.length) return 0; const d = S.over.at(p, -1, .03) / sc; return d > -r && d < .025 ? (d + r) ** 2 : 0; };
      const under = (p, k, wt) => { const d = out(p) + PK_IN * k; return d > 0 ? d * d * wt : 0; };
      const cost = a => {
        hand.quaternion.copy(q0); arm.quaternion.copy(a0); put(a); arm.updateMatrixWorld(true);
        kh.setFromMatrixPosition(hand.matrixWorld);
        let e = 0;
        for (let f = 1; f < 5; f++) { const L = FB[sd][f]; for (let j = 0; j < L.length; j++) e += under(kp.setFromMatrixPosition(L[j].matrixWorld), 1, j ? .6 : 1);
          if (L.length) e += under(kp.copy(TIP[sd][f]).multiplyScalar(.85).applyMatrix4(L[L.length - 1].matrixWorld), .6, .4); }   // (and the tips, which come out lower down)
        // (the thumb's last joint and its tip, in too, not down the outside of the jeans; and the palm's two edges, half way from the wrist
        // to the thumb's middle joint and to the little finger's knuckle: the side of a hand had lain along the cloth as a thin strip)
        if (tb) { e += under(kp.setFromMatrixPosition(tb.matrixWorld), .6, .5); e += under(kp.copy(TIP[sd][0]).multiplyScalar(.85).applyMatrix4(tb.matrixWorld), .6, .5); }
        for (const t of [th[1], FB[sd][4][0]]) if (t) e += under(kp.setFromMatrixPosition(t.matrixWorld).lerp(kh, .45), .5, .5);
        const dw = -legs(kh) - PK_WRIST; if (dw > 0) e += dw * dw * 2;
        e += poke(kh, .024); for (let f = 1; f < 5; f++) e += poke(kp.setFromMatrixPosition(FB[sd][f][0].matrixWorld)); e += poke(kp.lerp(kh, .5));
        for (let i = 0; i < 4; i++) e += 2e-5 * (a[i] / PK_TURN[i]) ** 2;
        return e;
      };
      let best = cost(c); const was = c.slice();
      // (first, once the hand is all but there, a look over the whole range: 81 turns, a few dozen a measured frame, the best of them
      // kept. Stepping down from wherever the last gesture left it, the hand had settled into whichever hollow was nearest, a different
      // one each time, and some of those left the knuckles out)
      const look = pkLook[sd];
      if (look.i < PK_GRID.length && w >= .95) {
        if (look.i === 0) { look.e = best; look.c = c.slice(); }
        for (let n = 0; n < 27 && look.i < PK_GRID.length; n++, look.i++) { const g = PK_GRID[look.i], a = g.map((v, i) => v * PK_TURN[i]), e = cost(a); if (e < look.e) { look.e = e; look.c = a; } }
        for (let i = 0; i < 4; i++) c[i] = look.c[i]; best = look.e;
      }
      for (let pass = 0; pass < 2; pass++) for (let i = 0; i < 4; i++) for (const s of [1, -1]) {
        const v = c[i]; c[i] = Math.max(-PK_TURN[i], Math.min(PK_TURN[i], v + s * PK_STEP[i] * (pass ? .4 : 1)));
        const e = cost(c); if (e < best - 1e-9) best = e; else c[i] = v;
      }
      hand.quaternion.copy(q0); arm.quaternion.copy(a0); put(c); arm.updateMatrixWorld(true);
      pkRest[sd] = c.every((v, i) => v === was[i]) ? 2 : 0;
    };
    // the clothes round a pocket's mouth, as posed now: the trousers there, and the top or the jacket where it hangs over them (the
    // trousers under a top are not sculpted: its surface is the outside there). Their points (picked once a body, kept with the geometry)
    // are skinned on the CPU as the chip skins them, in a grid; at(p) is how far a world point stands out of that surface, along the
    // nearest point's normal (negative: under it), looked for within r (miss: when none is)
    const PKS = {}, sv = new Vector3(), sn = new Vector3(), sm = new Matrix4(), CELL = .06, PK_SLICE = 6000;
    // (a buffer read straight, and what its numbers are to be multiplied by: a packed one (16-bit places, 8-bit weights) stores fractions as whole numbers)
    const NORM = { Int8Array: 1 / 127, Uint8Array: 1 / 255, Int16Array: 1 / 32767, Uint16Array: 1 / 65535 };
    const raw = A => { const a = A.isInterleavedBufferAttribute ? A.data.array : A.array, k = A.normalized ? NORM[a.constructor.name] ?? 1 : 1;
      return A.isInterleavedBufferAttribute ? { a, s: A.data.stride, o: A.offset, k } : { a, s: A.itemSize, o: 0, k }; };
    const pocketSurface = sd => {
      const m = lods[0], g = m.geometry, U = g.userData, WE = U.wear, sk = m.skeleton;
      // (the points, picked a slice a call like keepZones, so a person coming close costs no frame more than a fraction of a millisecond)
      const K = (U.pocketPts ||= {})[sd] ||= { i: 0, ids: [], done: false };
      if (!K.done) {
        const bi = ['leg' + sd, 'hip' + sd, 'hips', 'waist', 'belly'].map(n => sk.bones.indexOf(B[n])).filter(i => i >= 0), SI = raw(g.attributes.skinIndex), SW = raw(g.attributes.skinWeight), P = raw(g.attributes.position), NA0 = raw(g.attributes.normal);
        const hy = sv.setFromMatrixPosition(sm.copy(sk.boneInverses[sk.bones.indexOf(B.hips)]).invert()).y, sx = sd === 'L' ? 1 : -1, known = WE?.includes(2), n = g.attributes.position.count, end = Math.min(n, K.i + PK_SLICE * 2);
        for (let i = K.i; i < end; i += 2) {
          if (known && WE[i] !== 2 && WE[i] !== 1 && WE[i] !== 3) continue;   // (the trousers, the top, the jacket: not the skin, a belt or a buckle)
          const p0 = i * P.s + P.o, x = P.a[p0] * P.k * sx, y = P.a[p0 + 1] * P.k, z = P.a[p0 + 2] * P.k; if (x < .02 || y < hy - .32 || y > hy + .12 || z < -.04) continue;
          const w0 = i * SW.s + SW.o, i0 = i * SI.s + SI.o; let on = 0, sum = 0; for (let q = 0; q < 4; q++) { sum += SW.a[w0 + q]; if (bi.includes(SI.a[i0 + q])) on += SW.a[w0 + q]; } if (on < .5 * sum) continue;
          // (only the cloth's outer face, turned out from the middle of the body: a hem's or a waistband's inside, turned in, had counted a
          // hand in front of it as under the cloth)
          const n0 = i * NA0.s + NA0.o; if ((NA0.a[n0] * x * sx + NA0.a[n0 + 2] * z) * NA0.k < .25 * Math.hypot(x, z)) continue;
          K.ids.push(i);
        }
        K.i = end; if (end < n) return null;
        const isLegs = i => !known || WE[i] === 2;
        K.legs = Int32Array.from(K.ids.filter(isLegs)); K.over = Int32Array.from(K.ids.filter(i => !isLegs(i))); K.ids = null; K.done = true;
      }
      if (!K.legs.length && !K.over.length) return null;
      const S = PKS[sd] ||= { legs: { P: null, N: null, grid: new Map(), at: surfAt }, over: { P: null, N: null, grid: new Map(), at: surfAt } };
      // (skinned as three does: the mesh's world x bindMatrixInverse x the sum of weight x boneWorld x boneInverse, x bindMatrix; the
      // outer two are the same for every bone, so each bone's whole matrix is made once and the weights sum those)
      const P = raw(g.attributes.position), NA = raw(g.attributes.normal), SI = raw(g.attributes.skinIndex), SW = raw(g.attributes.skinWeight), bm = [];
      B.hips.updateWorldMatrix(true, true);   // (the legs as posed this frame: the rig sets the bones and leaves their matrices for the draw)
      const world = new Matrix4().multiplyMatrices(m.matrixWorld, m.bindMatrixInverse);
      const boneM = b => bm[b] ||= new Matrix4().multiplyMatrices(sk.bones[b].matrixWorld, sk.boneInverses[b]).premultiply(world).multiply(m.bindMatrix).elements;
      for (const k of ['legs', 'over']) { const ids = K[k], T = S[k]; skinIn(T, ids, P, NA, SI, SW, boneM); }
      return S;
    };
    // (the points, skinned, into a surface)
    const skinIn = (T, ids, P, NA, SI, SW, boneM) => {
      if (T.P?.length !== ids.length * 3) { T.P = new Float32Array(ids.length * 3); T.N = new Float32Array(ids.length * 3); }
      T.grid.clear(); const S = T;
      for (let n = 0; n < ids.length; n++) {
        const i = ids[n], d = sm.elements, w0 = i * SW.s + SW.o, i0 = i * SI.s + SI.o; d.fill(0);
        let ws = 0; for (let q = 0; q < 4; q++) ws += SW.a[w0 + q];
        for (let q = 0; q < 4; q++) { const wq = SW.a[w0 + q] / (ws || 1); if (wq <= 0) continue; const e = boneM(SI.a[i0 + q]); for (let r = 0; r < 16; r++) d[r] += e[r] * wq; }
        const p0 = i * P.s + P.o, n0 = i * NA.s + NA.o;
        sv.set(P.a[p0], P.a[p0 + 1], P.a[p0 + 2]).multiplyScalar(P.k).applyMatrix4(sm); sn.set(NA.a[n0], NA.a[n0 + 1], NA.a[n0 + 2]).transformDirection(sm);
        S.P[n * 3] = sv.x; S.P[n * 3 + 1] = sv.y; S.P[n * 3 + 2] = sv.z; S.N[n * 3] = sn.x; S.N[n * 3 + 1] = sn.y; S.N[n * 3 + 2] = sn.z;
        const key = cellKey(Math.floor(sv.x / CELL), Math.floor(sv.y / CELL), Math.floor(sv.z / CELL)); let l = S.grid.get(key); if (!l) S.grid.set(key, l = []); l.push(n);
      }
    };
    const cellKey = (x, y, z) => x * 73856093 ^ y * 19349663 ^ z * 83492791;
    function surfAt(p, miss, r = .06, below = false) {
      const cx = Math.floor(p.x / CELL), cy = Math.floor(p.y / CELL), cz = Math.floor(p.z / CELL), s = Math.ceil(r / CELL); let best = -1, bd = r * r;
      for (let a = -s; a <= s; a++) for (let b = -s; b <= s; b++) for (let c = -s; c <= s; c++) {
        const l = this.grid.get(cellKey(cx + a, cy + b, cz + c)); if (!l) continue;
        for (const n of l) { const d = (this.P[n * 3] - p.x) ** 2 + (this.P[n * 3 + 1] - p.y) ** 2 + (this.P[n * 3 + 2] - p.z) ** 2; if (d < bd) { bd = d; best = n; } }
      }
      if (best < 0) return miss;
      if (below && p.y < this.P[best * 3 + 1] - .01) return Math.max(.005, this.P[best * 3 + 1] - p.y);   // (below a hem: out in the open, as far out as it is below)
      return (p.x - this.P[best * 3]) * this.N[best * 3] + (p.y - this.P[best * 3 + 1]) * this.N[best * 3 + 1] + (p.z - this.P[best * 3 + 2]) * this.N[best * 3 + 2];
    }
    // the distance from the segment p..q to the line through a along the unit direction d
    const lineGap = (p, q, a, d) => {
      const ux = q.x - p.x, uy = q.y - p.y, uz = q.z - p.z, wx = p.x - a.x, wy = p.y - a.y, wz = p.z - a.z, uu = ux * ux + uy * uy + uz * uz, ud = ux * d.x + uy * d.y + uz * d.z, uw = ux * wx + uy * wy + uz * wz, dw = d.x * wx + d.y * wy + d.z * wz, den = uu - ud * ud;
      const t = den > 1e-12 ? Math.max(0, Math.min(1, (ud * dw - uw) / den)) : 0, s2 = ud * t + dw, ex = wx + ux * t - d.x * s2, ey = wy + uy * t - d.y * s2, ez = wz + uz * t - d.z * s2;
      return Math.sqrt(ex * ex + ey * ey + ez * ez);
    };
    const fa = new Vector3(), fb = new Vector3(), fc = new Vector3(), axis = new Vector3();
    /**
     * Kit use: closes a hand's fingers round a bar through `at` (world) of radius r, across the palm (the way the fingers fold): each
     * finger is bent until its last two lengths meet the bar's surface, and then, if the tip still stands off it (a thick bar), its last
     * joint further until the tip meets it too; the thumb the same. k: how far the hand has been carried there.
     */
    const closeRound = (sd, at, r, k = 1) => {
      if (!auto[sd]) return;
      const t = .0085 * HAND.k * root.scale.y, out = want[sd], outW = wantW[sd], met = touched[sd], metW = touchedW[sd], warm = gripped[sd] >= frame - 2, hand = B['hand' + sd];
      axis.set(0, 0, 1).transformDirection(hand.matrixWorld);   // (the fingers fold about the hand's own z)
      for (let f = 0; f < 5; f++) {
        const list = FB[sd][f], mid = list[list.length - 2], end = list[list.length - 1];
        const meets = (q, w = 0, tip = false) => { bend(sd, f, q, w); list[0].updateMatrixWorld(true); mid.getWorldPosition(fa); end.getWorldPosition(fb); fc.copy(TIP[sd][f]).multiplyScalar(.85); end.localToWorld(fc); return (tip ? lineGap(fb, fc, at, axis) : Math.min(lineGap(fa, fb, at, axis), lineGap(fb, fc, at, axis))) < r + t; };
        // (held last frame too: close to where it met it then, a few looks; else in steps from flat to a fist for the first that meets it;
        // then finer between that and the step before)
        let lo = -.1, hi = 1.15, n = 5, found = true;
        if (warm && !meets(met[f] - .06) && meets(met[f] + .06)) { lo = met[f] - .06; hi = met[f] + .06; n = 3; }
        else { for (let q = 0; q <= 1.15; q += .15) { if (meets(q)) { hi = q; break; } lo = q; } if (hi >= 1.15 && !meets(hi)) { n = 0; found = false; } }
        for (let i = 0; i < n; i++) { const m = (lo + hi) / 2; if (meets(m)) hi = m; else lo = m; }
        met[f] = lo;
        // the last joint on round the bar until the tip meets it too (nothing more if it already does, or never would)
        const k0 = Math.max(OPEN, lo); let wl = 0, wh = 1.2, wn = 4;
        if (!found || meets(k0, 0, true)) wn = 0;
        else if (warm && metW[f] > 0 && !meets(k0, metW[f] - .08, true) && meets(k0, metW[f] + .08, true)) { wl = metW[f] - .08; wh = metW[f] + .08; wn = 3; }
        else { for (let w = .2; w < 1.3; w += .2) { if (meets(k0, w, true)) { wh = w; break; } wl = w; } if (wh >= 1.2 && !meets(k0, wh, true)) { wl = 0; wn = 0; } }
        for (let i = 0; i < wn; i++) { const m = (wl + wh) / 2; if (meets(k0, m, true)) wh = m; else wl = m; }
        metW[f] = wl; out[f] = RELAX[f] + (k0 - RELAX[f]) * k; outW[f] = wl * k;
        bend(sd, f, curl[sd][f], wrap[sd][f]); list[0].updateMatrixWorld(true);
      }
      gripped[sd] = frame;
    };
    // round what hold() puts a hand on: how thick the thing is through the palm, read by two rays at the thing's own triangles (once for a
    // hold, and again if the hand comes round it another way)
    const ray = new Raycaster(), hits = [], seen = { L: null, R: null }, pn = new Vector3(), pp = new Vector3(), pc = new Vector3(), _q = new Quaternion();
    const closeOnThing = (sd, thing, pt) => {
      if (!auto[sd] || root.rig.fine === false) return;
      const hand = B['hand' + sd]; palm[sd].getWorldPosition(pp); pn.set(sd === 'L' ? -1 : 1, 0, 0).transformDirection(hand.matrixWorld);   // (the way the palm faces)
      let s0 = seen[sd]; const local = pn.clone().transformDirection(_m4.copy(thing.matrixWorld).invert());
      if (!s0 || s0.thing !== thing || s0.pt[0] !== pt[0] || s0.pt[1] !== pt[1] || s0.pt[2] !== pt[2] || s0.n.dot(local) < .9) {
        const sc = root.scale.y, side = (from, dir) => { ray.set(from, dir); ray.far = .2 * sc; hits.length = 0; ray.intersectObject(thing, true, hits); return hits.length ? hits[0].point.clone() : null; };
        const far = side(fa.copy(pp).addScaledVector(pn, .1 * sc), fb.copy(pn).negate()), near = side(fa.copy(pp).addScaledVector(pn, -.1 * sc), pn);
        let c, r;
        if (far && near && far.distanceTo(near) > .006 * sc) { c = near.add(far).multiplyScalar(.5); r = Math.min(.06 * sc, far.distanceTo(c)); }
        else { r = .02 * sc; c = pp.clone().addScaledVector(pn, r); }   // (nothing found: a bar of an ordinary grip's size)
        seen[sd] = s0 = { thing, pt: pt.slice(), n: local, c: thing.worldToLocal(c), r: r / thing.getWorldScale(pc).x };
      }
      closeRound(sd, pc.copy(s0.c).applyMatrix4(thing.matrixWorld), s0.r * thing.getWorldScale(fc).x);
    };
    /**
     * How far each hand's fingers are closed: fingers({ L: .5, R: 1 }): 0 flat, 1 a fist, null as sculpted (a little
     * curled; with hands: 'grip', closed round a stock). A number for the whole hand, or one a finger:
     * [thumb, index, middle, ring, little]. They stay as set until set again (poses leave fingers alone); 'auto'
     * gives a hand back to the engine, which closes it round what it holds and lets it lie relaxed otherwise.
     */
    root.fingers = (o = {}) => {
      for (const sd of ['L', 'R']) {
        if (!(sd in o)) continue; const v = o[sd];
        auto[sd] = v === 'auto'; if (auto[sd]) continue;
        for (let f = 0; f < 5; f++) { const c = v == null ? null : typeof v === 'number' ? v : v[f] ?? null; bend(sd, f, c == null ? null : Math.max(-.2, Math.min(1.2, c))); }
      }
      return root;
    };
    /**
     * Something carried in a hand: carry('phone' | 'cup' | 'tote' | 'shopping', { hand: 'R' | 'L', colour, ... }) (drawn in code: carried.js),
     * or an Object3D of the game's own, set in the palm (its origin there; the palm faces +x of a right hand, the fingers -y, the thumb +z),
     * or null to put it down. The fingers close round it by themselves, close up. Returns the thing (or null).
     */
    root.carry = (what, { hand = 'R', ...o } = {}) => {
      const sd = hand === 'L' ? 'L' : 'R';
      if (inHand[sd]) { inHand[sd].removeFromParent(); inHand[sd] = null; seen[sd] = null; sceneEdited(root); }
      if (what) { inHand[sd] = typeof what === 'string' ? carried(what, sd, o) : what; inHand[sd].userData.body = root; palm[sd].add(inHand[sd]); sceneEdited(root); }
      return inHand[sd];
    };
    /** What each hand carries ({ L, R }: the things, or null). */
    root.carrying = inHand;
    root.gear = gear; root.armour = armour; root.tris = tris; root.twin = stand;
    /**
     * Other colours over this one's clothes and hair: [top, legs, jacket, feet, hair] (hex; the hair also 'darker', 'lighter' or 'grey';
     * null leaves a part as it is: human-wardrobe.js streetWear draws a set), or null for the person's own again. Instant (no sculpting): the
     * levels' colours again, kept for the few sets last asked for. The same set as a gs.props.Crowd member's wear shows the same person.
     */
    root.dress = wear => {
      const e = wear ? dressOf(wear) : null;
      lods.forEach((m, L) => { m.geometry = e?.geos[L] || geos[L]; });
      if (near) near.geometry = e?.near || nearGeo;   // (its pictures stay where they were: gsBake is the same list in both)
      for (const c of strips) c.geometry = e?.cards || cardGeo;
      if (strandMesh) { fullHair = e?.strands || strandGeo; drawHair(); }
      root.gsDress = e?.key ?? null; e?.who.add(root);
      return root;
    };
    // (strands show once a head is big on screen: every layer when he stands about 800 pixels tall, every other one from about 360)
    // (a real face's roots less dark: with the coat's own dark roots a dark beard had become a black mass; and a beard by itself, not the hair
    // of the head too, of short strands standing out and curling over, fur's, not the long combed strands of hair, which lay on it like brush strokes)
    root.hair = hairGeo ? fur(lods[0], { kind: sp.face.real && !onHead ? 'fur' : 'hair', lean: .9, rough: sp.face.real && !onHead ? .72 : .5, root: sp.face.real ? .72 : .55, tip: sp.face.real ? 1.5 : 1.3, ...so, shell: hairGeo, size: .6 }) : null;
    return root;
  };
  const person = stand(); if (SLOT) person.userData.slots = { of: SLOT, names: SLOTN };
  return person;
}
/**
 * Several people at once: human.all([options, options...]) => the people, in the same order. Everything
 * that still needs sculpting is started together (side by side on the phone's cores), so the app waits once.
 */
human.all = list => {
  const miss = missing(list.filter(o => !o.now));
  if (miss.length) throw new StillLoading('gs.models.human', Promise.all(miss.map(load)));
  return list.map(o => human(o));
};
/** Starts sculpting whatever these people still need and throws the app's "still loading" if anything does (so it can come first in make(), before anything costly is built); nothing otherwise. */
human.need = list => { const miss = missing(list.filter(o => !o.now)); if (miss.length) throw new StillLoading('gs.models.human', Promise.all(miss.map(load))); };
/** The 51 single movements a person's face can be set to (face.set(move, 0..1)): face capture's own, by ARKit's names. */
human.moves = MOVES;
/** The options for one person on a town's pavements today, from a seed (human-wardrobe.js): human(human.street(7)). */
human.street = streetFolk;
/** Another set of colours for a street person's clothes, from a seed: [top, legs, jacket, feet, hair], for person.dress() or a gs.props.Crowd member's wear. */
human.streetWear = streetWear;
/** For tools and tests: a promise that settles once human(options) for each of these would come straight back. */
human.ready = list => Promise.all(missing([].concat(list), false).map(load)).then(() => true);
/** Loads GNM faces' whole numbers (2.9 MB), for a tool that sculpts one on the spot (now: true); the app's own loading does it by itself. */
human.gnmReady = gnmReady;
/** Forgets every saved sculpt (Settings › clear cache, tests). */
/** The look people are made in when they don't say: 'clean' (as made, a simpler, friendlier face) or 'real' (see human()'s look). */
human.clear = async () => { made.clear(); atlasClear(); const db = await open(); if (db) await tx(db, 'readwrite', (s, w) => { s.clear(); w.clear(); }); };

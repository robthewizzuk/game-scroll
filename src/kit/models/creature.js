// gs.models.creature(options): an animal or a monster made in code from a seed: four-legged animals,
// birds, fish, insects and monsters. Built on the people builder: soft shapes melted into one surface
// (field.js; the shapes and the choosing are creature-shapes.js), with creases in soft shadow, eyes that
// catch the light, a coat painted by where each point is (a paler belly, spots, stripes, patches, socks),
// one skinned mesh on a skeleton of its own in three levels of detail, and gaits made for its own legs
// and wings (creature-moves.js) on gs.poses' Rig, so it walks, trots, gallops, flies or swims in step
// with the ground.
// Sculpting takes a few tenths of a second for a new shape, so it happens in a background worker while
// the app shows "Loading…" (make creatures in make() or reset()), and each shape is saved on the phone.
// Creatures of the same shape share it whatever their colours and size; twin() is another for free.
// Kit use only: games reach it as gs.models.creature.
import { Bone, Group, Matrix4, Skeleton, SkinnedMesh, Sphere, Vector3 } from 'three';
import { planOf, build, sculpt, VERSION, hashOf, CREATURE_KINDS, CREATURE_LIKES } from './creature-shapes.js';
import { movesFor } from './creature-moves.js';
import { runCreature, runCreatureDress, canRunCreature, runCreaturePart, runCreatureFrom, creatureWorkers } from '../jobs.js';
import { loading as inMaking } from '../slices.js';
import { dress } from './creature-dress.js';
import { wireOf, geosOf, wireCopy } from '../geo-wire.js';
import { Rig } from '../poses.js';
import { pbr, HD } from '../hd3d.js';
import { StillLoading } from '../lazy.js';
import { fur } from './fur.js';
import { SLIM, counted } from '../slim.js';
import { fadeable, fadeLevels } from '../lod-fade.js';

const PI = Math.PI, abs = Math.abs;

// ================================================================= sculpts: in memory, saved, or made in a worker
const made = new Map(), loading = new Map(), built = new Map();   // key -> { p, t }; key -> a promise for it; key -> build(plan)
const DB = 'gs-creatures', KEEP = 60, HELD = 48, clock = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());
let dbp = null;
const open = () => dbp ||= new Promise(res => {
  try {
    const rq = indexedDB.open(DB, 1);
    rq.onupgradeneeded = () => { rq.result.createObjectStore('pieces'); rq.result.createObjectStore('when'); };
    rq.onsuccess = () => res(rq.result); rq.onerror = rq.onblocked = () => res(null);
  } catch (e) { res(null); }
});
const tx = (db, mode, fn) => new Promise(res => { try { const t = db.transaction(['pieces', 'when'], mode), r = fn(t.objectStore('pieces'), t.objectStore('when')); t.oncomplete = () => res(r?.result); t.onerror = t.onabort = () => res(null); } catch (e) { res(null); } });
const idOf = key => VERSION + ':' + hashOf(key);
const good = p => p && p.n > 0 && p.P?.length === p.n * 3 && p.I?.length === 3 && Array.isArray(p.slots) && Array.isArray(p.names);
async function saved(key) {
  const db = await open(); if (!db) return null;
  const id = idOf(key), p = await tx(db, 'readonly', s => s.get(id)); if (!good(p)) return null;
  tx(db, 'readwrite', (s, w) => w.put(Date.now(), id));   // used just now: the last to be thrown away
  return p;
}
async function save(key, p) {
  const db = await open(); if (!db) return;
  const id = idOf(key); await tx(db, 'readwrite', (s, w) => { s.put(p, id); w.put(Date.now(), id); });
  const keys = await tx(db, 'readonly', (s, w) => w.getAllKeys()), times = await tx(db, 'readonly', (s, w) => w.getAll());   // the newest KEEP stay
  if (keys && times && keys.length > KEEP) { const old = keys.map((k, i) => [k, times[i]]).sort((a, b) => a[1] - b[1]).slice(0, keys.length - KEEP); tx(db, 'readwrite', (s, w) => { for (const [k] of old) { s.delete(k); w.delete(k); } }); }
}
const job = plan => ({ gen: plan.gen, p: plan.p, detail: plan.detail });
const here = plan => new Promise((res, rej) => setTimeout(() => { try { res(sculpt(job(plan))); } catch (e) { rej(e); } }, 0));
const hold = (key, p) => { made.set(key, { p, t: clock() }); return p; };
/** A promise for a plan's sculpt: from memory, the saved copy, or sculpted now (in a worker where there is one). */
// the sculpt, then (while something is being made) its dressing in the worker too: one wait for both
const withDress = (plan, o) => load(plan).then(p => (inMaking() ? loadDress(plan, p, o) : null));
function load(plan) {
  const have = made.get(plan.key); if (have) return Promise.resolve(have.p);
  let pr = loading.get(plan.key);
  if (!pr) {
    pr = (async () => {
      let p = await saved(plan.key);
      if (!p) { p = canRunCreature() ? await sculptAway(plan).catch(() => here(plan)) : await here(plan); save(plan.key, p); }
      return hold(plan.key, p);
    })().finally(() => loading.delete(plan.key));
    loading.set(plan.key, pr);
  }
  return pr;
}
// sculpted in the workers: its grid (a third of the sculpt) measured in parts on all of them at once, then the rest on one
// (the same piece, to the last bit, as one worker makes alone: field.js gridPartOf)
async function sculptAway(plan) {
  const j = job(plan), of = creatureWorkers();
  if (of < 2) return runCreature(j);
  const parts = await Promise.all(Array.from({ length: of }, (_, part) => runCreaturePart({ job: j, part, of })));
  if (parts.some(q => !q)) return runCreature(j);
  return runCreatureFrom({ job: j, grid: { parts: parts.map(({ nearB, ...q }) => q), nearB: parts.map(q => q.nearB) } }, parts.flatMap(q => [q.F.buffer, q.nearB.buffer, q.lists.buffer, q.ld.buffer]));
}
/**
 * Kit use (gs.models.generate.load): a creature worker started now and given a mouse to sculpt, which it then forgets:
 * its code compiled and run once, so the first animal asked for in play neither waits for the worker to start nor runs
 * on its first, slower code (an elephant: 0.8 s cold, 0.5 s after a mouse). Nothing is kept or saved from it.
 */
export function warmCreatures() { if (canRunCreature()) runCreature(job(planOf({ like: 'mouse' }))).catch(() => {}); }
// the HELD sculpts used last stay in memory (the rest have their saved copies)
function tidy() { if (made.size <= HELD) return; for (const [k] of [...made].sort((a, b) => a[1].t - b[1].t).slice(0, made.size - HELD)) { made.delete(k); built.delete(k); } }
const missing = list => { const out = new Map(); for (const o of list) { const pl = planOf(o); if (!made.has(pl.key)) out.set(pl.key, pl); } return [...out.values()]; };
// the creatures of a list whose sculpt or dressing is still to come, each as [plan, options]
const toCome = list => { const out = new Map(); for (const o of list) { const pl = planOf(o), fo = furFor(o); if (!made.has(pl.key) || (sendable(fo) && !dressings.has(dressKey(pl, o, fo, furNow())))) out.set(pl.key + '|' + JSON.stringify(o), [pl, o]); } return [...out.values()]; };
const comeAll = list => Promise.all(toCome(list).map(([pl, o]) => load(pl).then(p => loadDress(pl, p, o))));

// ================================================================= dressed: colours, bones, levels and coat (creature-dress.js)
// Done in the creature's worker while a card or a thing is being made (slices.js: the pass waits for it, so no frame holds
// the 20 to 60 ms it takes), and kept: the same creature asked for again is dressed from memory. Each creature gets its own
// copy of the arrays. On the main thread where there is no worker, outside a making, or for fur options that can't be sent.
const dressings = new Map(), dressing = new Map(), DRESSED = 12;   // key -> { w, lo, hi, t }; key -> a promise
const furNow = () => fur.layers();
const dressKey = (plan, o, fo, layers) => plan.key + '|' + JSON.stringify([plan.look, plan.size, plan.seed ?? null, plan.like, !!o.statue, fo, layers, SLIM.on]);
const sendable = fo => !fo || Object.values(fo).every(v => typeof v !== 'function');
const planFor = plan => ({ look: plan.look, size: plan.size, seed: plan.seed, like: plan.like, p: plan.p });
const furFor = (o) => { const statue = !!o.statue; return o.fur === false || statue ? null : typeof o.fur === 'object' && o.fur ? o.fur : {}; };
function keepDress(key, d) {
  dressings.set(key, { ...d, t: clock() });
  if (dressings.size > DRESSED) for (const [k] of [...dressings].sort((a, b) => a[1].t - b[1].t).slice(0, dressings.size - DRESSED)) dressings.delete(k);
}
const fromKept = k => { k.t = clock(); const g = geosOf(wireCopy(k.w)); counted(g[0]); if (g[3]) counted(g[3]); return { geos: g.slice(0, 3), shell: g[3], lo: k.lo, hi: k.hi }; };
// a promise that the dressing for these options is kept (made in the worker), or null where it can't be (no worker, a fur function)
function loadDress(plan, p, o) {
  const fo = furFor(o), layers = furNow(); if (o.now || !sendable(fo) || !canRunCreature()) return null;
  const key = dressKey(plan, o, fo, layers); if (dressings.has(key)) return Promise.resolve();
  let pr = dressing.get(key);
  if (!pr) {
    pr = runCreatureDress({ job: job(plan), p, plan: planFor(plan), o: { statue: !!o.statue, fur: fo ?? false }, layers, slim: SLIM.on })
      .then(r => keepDress(key, r), () => { keepDress(key, dressHere(plan, p, o, fo, layers)); })   // (a worker that failed: dressed here once, then kept)
      .finally(() => dressing.delete(key));
    dressing.set(key, pr);
  }
  return pr;
}
// dressed on this thread, kept as the worker's answer would be
function dressHere(plan, p, o, fo, layers) {
  const b = built.get(plan.key) || build(job(plan)), d = dress(p, b.meta, b.bones.map(q => q.name), planFor(plan), { statue: !!o.statue, fur: fo ?? false }, layers);
  return { w: wireCopy(wireOf([...d.geos, d.shell])), lo: d.lo, hi: d.hi };
}
function dressed(plan, p, b, names, o, fo) {
  const layers = furNow();
  if (!sendable(fo)) return dress(p, b.meta, names, planFor(plan), { statue: !!o.statue, fur: fo ?? false }, layers);   // (each time: its options can't be a key)
  const key = dressKey(plan, o, fo, layers), have = dressings.get(key);
  if (have) return fromKept(have);
  // (while something is being made, the pass waits for the worker; at any other time the creature is dressed here, as it always was)
  if (inMaking() && !o.now) { const pr = loadDress(plan, p, o); if (pr) throw new StillLoading('gs.models.creature', pr); }
  const d = dress(p, b.meta, names, planFor(plan), { statue: !!o.statue, fur: fo ?? false }, layers);
  keepDress(key, { w: wireCopy(wireOf([...d.geos, d.shell])), lo: d.lo, hi: d.hi });
  return d;
}

// ================================================================= materials (shared by every creature)
// what each kind of surface is drawn with: the coat (by its feel), eyes, hard things (horn, claw, beak, shell), clear wings (by
// class: creature-dress.js CLASS)
const COATS = { fur: { rough: .86 }, feathers: { rough: .78 }, skin: { rough: .66 }, scales: { rough: .46 }, slick: { rough: .3, clear: .4 }, shell: { rough: .34, clear: .5 } };
let MATS = null;
function mats(coat) {
  MATS ||= { eyes: pbr('#ffffff', { rough: .08, clear: 1, vertexColors: true }), hard: pbr('#ffffff', { rough: .4, vertexColors: true }), veil: pbr('#ffffff', { rough: .2, vertexColors: true, transparent: true, opacity: .45, depthWrite: false }), far: pbr('#ffffff', { rough: .8, vertexColors: true }) };
  const k = 'coat:' + (COATS[coat] ? coat : 'fur');
  if (!MATS[k]) { MATS[k] = pbr('#ffffff', { ...COATS[coat] || COATS.fur, vertexColors: true }); }
  for (const [n, m] of Object.entries(MATS)) m.name ||= 'creature:' + n;
  return [MATS[k], MATS.eyes, MATS.hard, MATS.veil];
}


/**
 * A creature made in code from a seed, on a skeleton of its own with walking, flying or swimming made for it.
 * kind: 'quad' (four legs) | 'bird' | 'fish' | 'insect' | 'monster'; like: the animal it is like (creature.likes
 * lists them: 'dog', 'cat', 'horse', 'deer', 'cow', 'pig', 'bear', 'rabbit', 'mouse', 'lizard'...); seed: its own
 * build, coat and size (none: the animal as the book shows it; kind alone: the seed picks which).
 * size (metres long; tall, for one that stands up), colour, belly, accent, pattern ('plain' | 'spots' | 'stripes' |
 * 'patches' | 'bands' | 'socks' | 'back' | 'tips' | 'panda' (eye patches and ears too) | 'zebra' | 'rosettes' (a leopard's) |
 * 'dots' (a cheetah's) | 'net' (a giraffe's) | 'mask' (a raccoon's) | 'face' (a monkey's) | 'orca' (a killer whale's)), quill, quilltip, paddle (a hedgehog's quills and their tips, a beaver's tail), eyes (colour), horn, beak, mane, wing, nose, shell (colours),
 * build ({ measure: value }: any of the kind's own measures, as creature.look.build lists them), detail (.5 coarser
 * .. 2 finer), shadows, fur (false: no layers of fur over a coat of fur, a mane or a tail of hair; or { length
 * (metres), layers, lean, tile (metres), from }: see fur.js; its tips catch a pale rim of light, sheen .8), statue (true: one
 * surface all over, the creases still shaded, no fur, and uv boxed .4 m a picture, for a stuff of your own on its meshes).
 * A bird stands with its wings folded until it moves.
 * Returns a Group, feet at y = 0 (a fish: its middle), facing +z: rig (a gs.poses Rig with this creature's own
 * cycles: 'idle', 'walk', 'run', and by kind 'trot', 'fly', 'glide', 'hover', 'swim', 'eat', 'sit', 'jump', 'attack',
 * 'hurt', 'dead'), move(dt, speed, { fly, turn }) (picks and blends the cycles for a speed in metres a second: the
 * easy way), speeds ({ walk, trot, run, fly, swim }: where each gait sits), bones (bones.head, bones.jaw...), mesh,
 * lods, lod (0 close .. 2 far; set it, or call see(camera, screenHeightInPixels) each frame), look (what the seed
 * chose), size ({ length, height, width } in metres), fur (its coat of fur in layers, or null: fur.length, fur.lean,
 * fur.level), twin() (another of the very same creature, sharing all but its skeleton: a herd costs little).
 * Make creatures in make() or reset(): a shape this phone hasn't sculpted yet takes a moment in the background
 * (the app shows "Loading…" and makes the game again), then it is saved. Several kinds? creature.all([...]) first.
 * now: true sculpts on the spot (tools and tests; the page stops while it does).
 */
export function creature(o = {}) {
  const plan = planOf(o);
  if (!made.has(plan.key)) { if (o.now) hold(plan.key, sculpt(job(plan))); else throw new StillLoading('gs.models.creature', withDress(plan, o)); }
  const e = made.get(plan.key), p = e.p; e.t = clock();
  let b = built.get(plan.key); if (!b) built.set(plan.key, b = build(job(plan)));
  tidy();
  const meta = b.meta, look = plan.look, M = mats(plan.p.coat ?? meta.coat), names = b.bones.map(q => q.name);

  // ---- its points dressed (colours, bones, levels, the shell its fur grows on: creature-dress.js), in its worker
  const statue = !!o.statue, fo = o.fur === false || statue ? null : typeof o.fur === 'object' && o.fur ? o.fur : {};
  const { geos, shell: shellGeo, lo, hi } = dressed(plan, p, b, names, o, fo);
  const mid = new Vector3((lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2), rad = Math.hypot(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]) / 2;
  const matsFor = [M, M, [MATS.far]];
  const sh = o.shadows !== false, scale = plan.size / (meta.span || 1), tris = geos.map(g => g.index.count / 3), mv = movesFor(meta, scale);
  const stand = () => {
    const B = {};
    for (const q of b.bones) { const bone = new Bone(); bone.name = q.name; if (meta.order?.[q.name]) bone.rotation.order = meta.order[q.name]; B[q.name] = bone; }
    const at = Object.fromEntries(b.bones.map(q => [q.name, q.at]));
    for (const q of b.bones) { if (q.parent) { const pa = at[q.parent]; B[q.name].position.set(q.at[0] - pa[0], q.at[1] - pa[1], q.at[2] - pa[2]); B[q.parent].add(B[q.name]); } else B[q.name].position.set(q.at[0], q.at[1], q.at[2]); }
    const root = new Group(); root.add(B[b.bones[0].name]); root.updateMatrixWorld(true);
    const skel = new Skeleton(b.bones.map(q => B[q.name]));
    const lods = geos.map((g, L) => { const m = new SkinnedMesh(g, matsFor[L]); m.castShadow = m.receiveShadow = sh; m.name = 'creature' + L; m.frustumCulled = true; m.boundingSphere = new Sphere(mid.clone(), rad * 1.6); root.add(m); m.bind(skel, new Matrix4()); m.visible = L === 0; return m; });
    root.scale.setScalar(scale);
    root.name = 'creature'; root.mesh = lods[0]; root.lods = lods; root.bones = B; root.kind = plan.kind; root.like = plan.like;
    root.rig = new Rig(B, { height: meta.H || 1, joints: names, poses: mv.poses, fade: .22 });
    root.speeds = { ...mv.speeds };
    root.size = { length: (hi[2] - lo[2]) * scale, height: (hi[1] - lo[1]) * scale, width: (hi[0] - lo[0]) * scale };
    root.look = { kind: plan.kind, like: plan.like, seed: plan.seed, size: plan.size, ...look, build: { ...plan.p } };
    let cur = 0;
    // (seen on screen, a change of level fades: both drawn for a moment, each dithered, rather than a pop: lod-fade.js)
    Object.defineProperty(root, 'lod', { get: () => cur, set(v) { v = Math.max(0, Math.min(2, v | 0)); if (v !== cur) { const from = cur; cur = v; fadeLevels(root, [lods[from]], [lods[v]]); } } });
    fadeable(root, () => lods);
    /** Picks the level of detail by how big the creature is on screen (pixels): call each frame, or now and then. */
    const wp = new Vector3(), big = Math.max(root.size.length, root.size.height);
    root.see = (cam, screenH = 800) => {
      const d = cam.position.distanceTo(root.getWorldPosition(wp)), px = big * (root.scale.y / scale) / (2 * Math.max(.05, d) * Math.tan((cam.fov || 50) * PI / 360)) * screenH * ([.5, .75, 1, 1][HD.tier] ?? 1);
      root.lod = px > (cur === 0 ? 150 : 180) ? 0 : px > (cur <= 1 ? 40 : 50) ? 1 : 2; return root.lod;
    };
    /**
     * Moves its legs, wings or tail for a speed (metres a second; 0: it stands, hovers or drifts): the gaits are
     * blended by where the speed sits among creature.speeds. fly: true for one in the air; swim: true for a serpent in
     * water (a fish always swims); turn: how hard it turns
     * (-1..1; it leans). For a pose by name (rig.play('eat')) call rig.update(dt, { speed }) yourself instead.
     */
    root.move = (dt, speed = 0, { fly = false, swim = false, turn = 0 } = {}) => {
      const v = abs(speed), space = fly && mv.air ? mv.air : swim && mv.water ? mv.water : mv.ground || mv.water;
      root.rig.blend(space, v).update(dt, { speed: v, turn });
      if (root.fur && root.fur.level > 0) { const want = lean0 + .45 * Math.min(1, v / (mv.speeds.run || mv.speeds.fly || 3)), d = want - root.fur.lean; if (abs(d) > .01) root.fur.lean += d * Math.min(1, dt * 6); }   // (the faster it goes, the flatter its fur lies)
      return root;
    };
    root.tris = tris; root.twin = stand;
    root.fur = shellGeo ? fur(lods[0], { sheen: .8, ...fo, shell: shellGeo, size: big / scale }) : null; const lean0 = root.fur ? root.fur.lean : 0;
    if (meta.gait === 'bird') root.rig.update(0);   // (a bird stands with its wings folded, as at rest, until it moves)
    return root;
  };
  return stand();
}
/** The kinds of creature, and every animal one can be like (with its kind). */
creature.kinds = CREATURE_KINDS; creature.likes = CREATURE_LIKES;
/**
 * Several creatures at once: creature.all([options, options...]) => the creatures, in the same order. Everything
 * that still needs sculpting is started together, so the app waits once.
 */
creature.all = list => {
  const want = list.filter(o => !o.now), miss = missing(want);
  if (inMaking() ? toCome(want).length : miss.length) throw new StillLoading('gs.models.creature', inMaking() ? comeAll(want) : Promise.all(miss.map(load)));
  return list.map(o => creature(o));
};
/** Starts sculpting whatever these creatures still need and throws the app's "still loading" if anything does (first thing in make(), before anything costly is built); nothing otherwise. */
creature.need = list => { const want = list.filter(o => !o.now), miss = missing(want); if (inMaking() ? toCome(want).length : miss.length) throw new StillLoading('gs.models.creature', inMaking() ? comeAll(want) : Promise.all(miss.map(load))); };
/** For tools and tests: a promise that settles once creature(options) for each of these would come straight back. */
creature.ready = list => Promise.all(missing([].concat(list)).map(load)).then(() => true);
/** Forgets every saved sculpt (Settings › clear cache, tests). */
creature.clear = async () => { made.clear(); built.clear(); dressings.clear(); const db = await open(); if (db) await tx(db, 'readwrite', (s, w) => { s.clear(); w.clear(); }); };

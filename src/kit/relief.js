// Real surface detail (gs.models.relief): the bumps a material only paints (its height picture: the
// bricks of a wall, the tiles of a roof, the bark of a trunk) made into real geometry, in the background.
//
//   const roof = new Mesh(roofGeometry, pbr('#fff', { tex: tiles, depth: .024 }));
//   gs.models.relief(roof);                    // or relief(group, { depth: .05, fine: .02, maxTris: 200000 })
//
// The mesh draws as it always did (flat, with the parallax shader where there is one) until its relief
// has been built in the worker (relief-build.js: a second or two for a roof, once for a mesh's content,
// then kept in IndexedDB). From then on the Next Gen view draws the relief in its place through cluster
// detail (detail.js; hd3d.js autoDetail), so it costs triangles only where it is near enough to show:
// full detail at arm's length, the flat surface again on the far side of the valley. The game's own
// mesh keeps its simple geometry (raycasts, physics and anything else that reads it stay as cheap as
// before), and with HD.detail off it simply draws as before.
//
// The relief takes its shape from the height picture the material was made with (surface()'s height
// layer: pbr({ tex }), gs.models.material()), read through the mesh's UVs. Depth is how far the lowest
// parts go in: nothing is pushed out, so the mesh still fits where it was put. Rock drawn with
// gs.outdoors looks.rock has no UVs: its joints and grit are read where the look lays them, by position
// three ways, 5 cm deep, the grit standing a centimetre proud, and it is lit by its new shape. Not for
// other materials laid on by position or scattered (gs.models.material's solid and scatter), and not
// for meshes that move their points (skinned, morphing).
import { BufferGeometry, BufferAttribute, FrontSide, BackSide } from 'three';
import { Clusters, keyOf, work, canWork, canCluster } from './detail.js';
import { SLIM, slim, gridPlaces, floatsOf } from './slim.js';
import { ORIGIN } from './origin.js';

const RELIEF = new WeakMap();   // mesh -> its relief: { state: 'building' | 'ready' | 'failed', geometry, clusters, base, ver, key, tris, done }
/** A mesh's relief (kit use: the view reads it), or undefined. */
export const reliefOf = mesh => RELIEF.get(mesh);
/** Raised whenever a relief arrives or is taken off (the view looks again the same frame, instead of at its next scan). */
export const reliefNews = { n: 0 };

const VERSION = 2, MEM = 96 * 1048576;   // (VERSION 2: built with relief-build.js SPLIT, so a surface kept on the phone from before is built again)
const made = new Map();   // key -> { p (a promise of { geometry, clusters, info }), r (the same once here), t }
let clock = 0;

// the height picture as bytes (one a pixel), with a number for what is in it
const PICS = new WeakMap();
function picture(t, mix = null) {
  const im = t.image, ver = t.source?.version ?? t.version, mk = mix ? mix.join() : '';
  const c = PICS.get(im); if (c && c.ver === ver && c.mk === mk) return c;
  const w = im.width, h = im.height; if (!w || w !== h) return null;
  let rgba = null, step = 4;
  if (im.data) { rgba = im.data; step = Math.max(1, Math.round(rgba.length / (w * h))); }
  else {
    let cx = im.getContext ? im.getContext('2d', { willReadFrequently: true }) : null;
    if (!cx) { const cv = document.createElement('canvas'); cv.width = cv.height = w; cx = cv.getContext('2d', { willReadFrequently: true }); cx.drawImage(im, 0, 0); }
    rgba = cx.getImageData(0, 0, w, h).data;
  }
  const data = new Uint8Array(w * h); let hash = 0x811c9dc5;
  const f = rgba instanceof Float32Array ? 255 : 1;
  if (mix && step >= 4) for (let i = 0; i < w * h; i++) { const q = i * step; data[i] = Math.max(0, Math.min(255, (rgba[q] * mix[0] + rgba[q + 1] * mix[1] + rgba[q + 2] * mix[2] + rgba[q + 3] * mix[3]) * f)); }
  else for (let i = 0; i < w * h; i++) { const v = rgba[i * step]; data[i] = Math.max(0, Math.min(255, v * f)); }
  for (let i = 0, st = Math.max(1, (w * h) >> 16); i < w * h; i += st) { hash = Math.imul(hash ^ data[i], 0x01000193); }
  const out = { data, size: w, hash: (hash >>> 0).toString(36), ver, mk };
  PICS.set(im, out);
  return out;
}
// which height picture a normal map was made from (surface() says so): found through the material's normal
// map, so a copy of the material (wear() makes one) still has it
const BUMPS = new WeakMap(), CORES = new WeakMap();
/**
 * Kit use (surface()): this normal map was made from that height picture. core: the surface's shared
 * part, whose `wait` is a promise while its layers are still being painted in a worker (a card loading).
 */
export const noteHeight = (normal, height, core = null) => { if (normal && height) BUMPS.set(normal, height); if (height && core) CORES.set(height, core); };
// Rock laid on by position (looks.rock): its grit and cracks are read where they are, three ways, not through UVs.
// looks.rock tells us its numbers (the detail picture and how many tiles a metre).
const ROCK = new WeakMap();
/** Kit use (looks.rock): this material lays the ground detail picture on by position, at U.lkRockScale tiles a metre. */
export const noteRock = (m, U) => ROCK.set(m, U);
// the rock's height from the detail picture: mostly its cracks (blue, low along the joints), some grit (green) and lumps (alpha)
const ROCK_MIX = [0, .25, .6, .15], ROCK_DEPTH = .05, ROCK_MID = .8, ROCK_FINE = .04, ROCK_TRIS = 40000;   // (metres the joints go in; mid: the height that stays put, so the grit stands a centimetre proud; fine: the smallest
// detail, 4 cm (2.5 cm made the cliffs of the test scene 2 million triangles); the most triangles one piece of rock gets)
/** Kit use (hd3d.js): is this material rock laid on by position, whose relief is made by itself? */
export const isRock = m => !!m && !Array.isArray(m) && !!rockOf(m);
/**
 * Kit use (hd3d.js): does this material paint bumps with a height picture (bricks, stone, cobbles, roof tiles, bark:
 * pbr({ tex, depth }) or a gs.models.material recipe), so that its relief is made by itself? Made the cheaper way
 * (auto): nothing finer than AUTO_FINE and at most AUTO_TRIS triangles a mesh, where a brick wall asked for by hand
 * took 150,000 triangles and twice the time for a picture hardly anyone could tell apart. userData.noRelief on the
 * material or the mesh leaves it out.
 */
// Only bumps that were made to be deep: a material that asked for depth (pbr({ tex, depth }): its parallax) or a
// gs.models.material recipe (bricks, stone, cobbles, roof tiles, bark). A game's own surface() with no depth paints its
// height picture for the shading alone, and made real it went wrong where the game had built round the flat surface:
// Door Committee's floor tiles sank through the dark plane 2 cm under them (black shards), and Gravity Grip's tunnel
// and Canyon Ace's canyon (seen from inside, or from both sides) were pushed out over the lanes, gates and shadows on
// them. And only a material seen from its front: "in" is behind the front, and from the back it is towards the eye.
export const hasBumps = m => !!m && !Array.isArray(m) && !m.transparent && m.side === FrontSide && !m.userData.noRelief && !(m.userData.recipe && (m.userData.recipe.solid || m.userData.recipe.scatter)) && !!(m.userData.pom || m.userData.recipe) && !!heightOf(m, {});
const AUTO_FINE = .012, AUTO_TRIS = 40000;
const rockOf = m => { const U = ROCK.get(m), t = U?.lkDetail?.value; return t?.isTexture && t.image ? { tex: t, scale: +U.lkRockScale.value || .7 } : null; };
const heightOf = (m, o) => { const t = (o.height?.isTexture ? o.height : o.height?.height) || (m.normalMap && BUMPS.get(m.normalMap)) || m.userData.pom?.height || m.userData.recipeHeight; return t && t.isTexture && t.image ? t : null; };   // (a texture has a height of its own: its picture's)
// (a list of plain floats, or one the kit keeps in fewer bytes, slim.js: read as floats for the build)
const plain = (a, size) => a && !a.isInterleavedBufferAttribute && a.itemSize === size && (a.array instanceof Float32Array || a.normalized || (typeof Float16Array !== 'undefined' && a.array instanceof Float16Array));
const num = x => +(+x).toPrecision(6);

function build(key, g, pic, tex, opts, tri = null) {
  const mk = SLIM.on ? key : key + '|plain';   // (kept in memory by how its points are kept; the worker's copy is the same either way)
  let e = made.get(mk);
  if (e) { e.t = ++clock; return e.p; }
  const run = async () => {
    let d = canWork() ? await work({ op: 'get', key }).catch(() => null) : null;
    if (!d?.relief) {
      const A = g.attributes, extra = [];
      for (const name in A) if (name !== 'position' && name !== 'normal' && name !== 'uv' && plain(A[name], A[name].itemSize)) extra.push({ name, size: A[name].itemSize, array: floatsOf(A[name]) });
      const input = { positions: A.position.array.slice(), normals: floatsOf(A.normal), uvs: A.uv ? floatsOf(A.uv) : new Float32Array(A.position.count * 2), index: g.index ? Uint32Array.from(g.index.array) : null, extra,
        height: tri ? { data: pic.data.slice(), size: pic.size, tri } : { data: pic.data.slice(), size: pic.size, repeat: [tex.repeat.x, tex.repeat.y], offset: [tex.offset.x, tex.offset.y], flipY: tex.flipY } };
      const cluster = { maxTris: 512, group: 8 };
      if (canWork()) d = await work({ op: 'relief', key, input, opts, cluster }, [input.positions.buffer, input.normals.buffer, input.uvs.buffer, input.height.data.buffer, ...(input.index ? [input.index.buffer] : []), ...extra.map(x => x.array.buffer)]);
      else if (typeof document === 'undefined') {   // (tests in Node: built on the spot)
        const [R, B] = await Promise.all([import('./relief-build.js'), import('./detail-build.js')]); await Promise.all([R.reliefReady, B.buildReady]);
        d = R.reliefClusters(R.buildRelief(input, opts), input, B.buildFrom, cluster);
      } else throw new Error('no worker to build in');
    }
    const r = d.relief, geometry = new BufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(r.positions, 3)); geometry.setAttribute('normal', new BufferAttribute(r.normals, 3)); if (g.attributes.uv) geometry.setAttribute('uv', new BufferAttribute(r.uvs, 2));
    r.names.forEach((name, i) => geometry.setAttribute(name, new BufferAttribute(r.extra[i], r.sizes[i])));
    geometry.computeBoundingSphere(); geometry.computeBoundingBox(); geometry.name = (g.name || 'mesh') + ':relief';
    // Only the view draws this geometry (through a twin), so it is kept in about half the bytes (slim.js): normals in
    // bytes, colours and small UVs as half floats, and its places on a 16-bit grid of its own. The twin's matrix puts the
    // grid back where the mesh is (hd3d.js autoDetail), and the cluster tables move onto the grid with the points.
    // (the grid no coarser than a thirty-second of the relief's depth: a wall a hundred metres long keeps float places)
    // (a piece of something bigger keeps its places as floats: on a grid of its own its edges would miss the next piece's by a hair, and the sky shows through)
    slim(geometry, { uv: !!g.attributes.uv, force: true }); if (!opts.lockBorder) gridPlaces(geometry, { most: r.depth / 32 });
    const grid = geometry.userData.gsGrid;
    if (grid) {
      const k = 1 / grid.scale, [ox, oy, oz] = grid.offset;
      for (const sp of [d.sphere, d.gSphere]) for (let i = 0; i < sp.length; i += 4) { sp[i] = (sp[i] - ox) * k; sp[i + 1] = (sp[i + 1] - oy) * k; sp[i + 2] = (sp[i + 2] - oz) * k; sp[i + 3] *= k; }
      for (let i = 0; i < d.gError.length; i++) d.gError[i] *= k;
    }
    const clusters = new Clusters(d); clusters.key = key; clusters.users = 0;
    let bytes = clusters.bytes; for (const name in geometry.attributes) bytes += geometry.attributes[name].array.byteLength;
    const out = { geometry, clusters, info: { tris: r.tris, points: r.points, split: r.split, full: r.full, depth: r.depth, fine: r.fine, error: r.error }, bytes };
    const e2 = made.get(mk); if (e2) e2.r = out;
    tidy();
    return out;
  };
  e = { p: null, r: null, t: ++clock };
  made.set(mk, e);
  e.p = run().catch(err => { made.delete(mk); throw err; });
  return e.p;
}
// reliefs nothing draws any more are let go, oldest first, once they add up to more than MEM bytes
function tidy() {
  let sum = 0; for (const e of made.values()) if (e.r) sum += e.r.bytes;
  if (sum <= MEM) return;
  for (const [k, e] of [...made].sort((a, b) => a[1].t - b[1].t)) { if (sum <= MEM) break; if (!e.r || e.r.clusters.users > 0) continue; made.delete(k); sum -= e.r.bytes; e.r.geometry.dispose(); }
}

function start(mesh, o) {
  const m = mesh.userData.gsGlMat || mesh.material;
  if (!m || Array.isArray(m) || m.side === BackSide || mesh.isSkinnedMesh || mesh.isInstancedMesh || mesh.isBatchedMesh || mesh.morphTargetInfluences) return false;
  if (m.userData.recipe && (m.userData.recipe.solid || m.userData.recipe.scatter)) return false;
  const rk = o.height ? null : rockOf(m), tex = rk ? rk.tex : heightOf(m, o), g = mesh.userData.gsLod?.base || mesh.geometry, A = g?.attributes;
  if (!tex || !A || !canCluster(g) || !plain(A.normal, 3) || (!rk && !plain(A.uv, 2)) || g.groups.length > 1) return false;
  // a recipe's layers painted in a worker while its card loads: the picture isn't in yet, so start when it is
  const wait = CORES.get(tex)?.wait;
  if (wait) {
    const was = RELIEF.get(mesh); if (was && was.waiting === wait) return true;
    const R = { state: 'building', key: null, geometry: null, clusters: null, info: null, base: g, ver: A.position.version, error: null, done: null, waiting: wait };
    RELIEF.set(mesh, R); mesh.userData.relief = 'building';
    const go = () => { if (RELIEF.get(mesh) !== R) return false; RELIEF.delete(mesh); delete mesh.userData.relief; return start(mesh, o) ? RELIEF.get(mesh).done : false; };
    R.done = wait.then(go, go);
    return true;
  }
  const pic = picture(tex, rk ? ROCK_MIX : null); if (!pic) return false;
  // lengths are given in metres as the mesh stands in the world; the builder works in the mesh's own units
  mesh.updateWorldMatrix(true, false);
  const s = mesh.matrixWorld.getMaxScaleOnAxis() || 1, len = x => x == null ? undefined : num(x / s);
  // rock: read where the look reads it, in the world (and the world's own place under a moved origin), lit by its new shape (it has no normal map)
  const e = mesh.matrixWorld.elements, tri = rk ? { scale: num(rk.scale), m: [e[0], e[1], e[2], e[4], e[5], e[6], e[8], e[9], e[10], e[12] + ORIGIN.x, e[13] + ORIGIN.y, e[14] + ORIGIN.z].map(num) } : null;
  const opts = { depth: len(o.depth ?? (rk ? ROCK_DEPTH : undefined)), depthTiles: o.depth == null && !rk ? num(m.userData.pom?.depth ?? .03) : undefined, fine: len(o.fine ?? (rk ? ROCK_FINE : undefined)), fineMin: o.auto && !rk && o.fine == null ? len(AUTO_FINE) : undefined, coarse: len(o.coarse), error: len(o.error), maxTris: Math.max(1000, Math.round(o.maxTris ?? (rk ? ROCK_TRIS : o.auto ? AUTO_TRIS : 150000))), mid: o.mid == null ? (rk ? ROCK_MID : 1) : num(o.mid), shade: o.shade ?? !!rk, lockBorder: o.lockBorder ?? !!rk };
  const key = ['relief', VERSION, keyOf(g), pic.hash, pic.size, pic.mk, tri ? 'tri' + tri.scale + ':' + tri.m.join(',') : [num(tex.repeat.x), num(tex.repeat.y), num(tex.offset.x), num(tex.offset.y), tex.flipY ? 1 : 0].join(), opts.depth ?? 't' + opts.depthTiles, opts.fine ?? (opts.fineMin ? 'm' + opts.fineMin : ''), opts.coarse ?? '', opts.error ?? '', opts.maxTris, opts.mid, opts.shade ? 's' : '', opts.lockBorder ? 'b' : ''].join('|');
  const was = RELIEF.get(mesh); if (was && was.key === key && was.state !== 'failed') return true;
  const R = { state: 'building', key, geometry: null, clusters: null, info: null, base: g, ver: A.position.version, error: null, done: null };
  RELIEF.set(mesh, R); mesh.userData.relief = 'building';
  R.done = build(key, g, pic, tex, opts, tri).then(r => {
    if (RELIEF.get(mesh) !== R) return false;
    R.geometry = r.geometry; R.clusters = r.clusters; R.info = r.info; R.state = 'ready'; mesh.userData.relief = 'ready'; reliefNews.n++;
    return true;
  }, err => { if (RELIEF.get(mesh) === R) { R.state = 'failed'; R.error = err; mesh.userData.relief = 'failed'; } return false; });
  return true;
}

/**
 * Real surface detail for a mesh (or every mesh under a group): its material's bumps made into geometry,
 * built in the background and drawn by the Next Gen view through cluster detail. Returns what it was given.
 * Options (lengths in metres): depth (how far the lowest parts go in; default: the material's parallax
 * depth, or 3% of a tile), fine (the smallest detail made, default half the depth: smaller is sharper and
 * costs more triangles), coarse (no edge longer than this, default 16 x fine), error (how far the surface
 * may be from the height picture, default a tenth of the depth), maxTris (the most triangles a mesh may get,
 * 150,000), height (a surface() set or its height texture, when the material has none of its own), mid
 * (the height that stays where the flat surface was, 0..1; default 1: nothing is pushed out), auto (made the
 * cheaper way the view makes it by itself: hd3d.js, HD.autoRelief).
 * relief(target, false) takes it off again. mesh.userData.relief says how it stands: 'building', 'ready',
 * 'failed' (it then just draws as before); relief.ready(target) resolves when every mesh's has arrived.
 */
export function relief(target, o = {}) {
  target?.traverse?.(x => {
    if (!x.isMesh || x.isDetailMesh || x.isCutMesh) return;
    if (o === false) { if (RELIEF.delete(x)) { delete x.userData.relief; reliefNews.n++; } }
    else start(x, o);
  });
  return target;
}
/** Resolves once the relief of every mesh under target has arrived (or failed): the number that arrived. */
relief.ready = async target => {
  const all = []; target?.traverse?.(x => { const R = RELIEF.get(x); if (R?.done) all.push(R.done); });
  return (await Promise.all(all)).filter(Boolean).length;
};

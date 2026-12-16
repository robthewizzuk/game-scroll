// The kit's background jobs (jobs.js): heavy number work done off the main thread while a card says
// "Loading…". A job in ({ id, kind, data }), plain arrays out ({ id, r }), their buffers handed over
// without a copy. Only code that needs nothing from the page is brought in here.
import { surfaceMath } from './surface-math.js';
import { paintRecipe } from './models/recipe-paint.js';
import { sculptAnyArrays, simplifierReady } from './models/sculpt-arrays.js';
import { rockArrays } from './land-rock.js';
import { renderSound } from './sound-render.js';
import { renderScorePart } from './score-render.js';
import { soundKey, keptSound, keepSound } from './sound-store.js';
import { blockArrays, outlineArrays } from './models/gen-blocks.js';
import { plannedArrays } from './models/vehicle-plan.js';
import { maskOf, bestSide, crestLayersArrays } from './models/gen-crests.js';
import { agedArrays } from './models/wear.js';
import { gridPartOfPlan, thinReady as creatureReady } from './models/creature-shapes.js';
import { Shape, Path, ExtrudeGeometry, ShapeGeometry } from 'three';
import { normals8 } from './slim-core.js';
import { bakeArrays, bakeReady } from './city-wares-bake.js';
import { cutFoliage } from './models/solid-cards.js';

const JOBS = {
  foliage: cutFoliage,
  // a city chunk's meshes slimmed (slim.js slimLists / slimPut): each one's normals in 8 bits, its colours as half floats
  slim: ({ list }) => list.map(({ n, normal, color }) => ({ normal: normal ? normals8(normal, n) : null, color: color && typeof Float16Array !== 'undefined' ? new Float16Array(color) : null })),
  // a surface's normal map and rougher small copies, from its height and roughness layers (gs.hd.surface)
  surface: ({ hd, rd, size, strength, pixelsOnly }) => surfaceMath(hd, rd, size, strength, pixelsOnly),
  // a recipe material or blend graph painted off-thread (gs.models.material / materialGraph)
  recipe({ name, graph, K, size, seed, strength, pixelsOnly }) { const layers = paintRecipe(graph || name, K, size, seed); return { ...surfaceMath(layers.h, layers.r, size, strength, pixelsOnly), layers }; },
  // a sculpted mesh's (or multi-slot Group's) arrays (gs.models.sculpt)
  sculpt: ({ shapes, o }) => o?.simplify ? simplifierReady.then(() => sculptAnyArrays(shapes, o), () => sculptAnyArrays(shapes, o)) : sculptAnyArrays(shapes, o),
  // a land's rock: cliffs, caves and shapes as triangles, and the spans of solid height (gs.outdoors land.rocks())
  rock: ({ grid, o }) => rockArrays(grid, o),
  // a thing built again from blocks: the faces that show (gen-blocks.js, for gs.models.generate's 'a voxel car')
  blocks: d => blockArrays(d),
  // a cartoon's outlines: each part's hull (gen-blocks.js)
  outline: d => outlineArrays(d),
  // an emblem (gen-crests.js, for 'a shield with a lion on it'): a crest's mask, a thing's outline from its best side, the layers
  crestMask: ({ name, n }) => maskOf(name, n),
  silhouette: ({ tris, n }) => bestSide(tris, n),
  crestLayers: d => crestLayersArrays(d, { Shape, Path, ExtrudeGeometry, ShapeGeometry }),
  // a sculpted part aged (wear.js, a sculpt's wear: gs.models.generate's 'a snowy ramen')
  wear: d => agedArrays(d),
  // a part of a creature's grid (creature.js: a sculpt shared between workers; null where there is no WebAssembly measure)
  creatureGrid: ({ job, part, of }) => creatureReady.then(() => gridPartOfPlan(job, part, of)),
  // a made thing baked into one mesh of coloured points and its simpler copies (city-wares-bake.js, for gs.city's wares)
  wares: d => bakeReady.then(() => bakeArrays(d), () => bakeArrays(d)),
  // a vehicle's shape: its plan and its surfaces' geometry (vehicle-plan.js, for gs.models.vehicle)
  vehicle: d => plannedArrays(d),
  // a sound rendered into buffers: a gunshot's take, a gun's click, a place's tail (gunshots.js), a film score's stem (score.js)
  // (kept from the last launch where the same options were rendered by the same code: sound-store.js)
  async sound(o) {
    const key = soundKey(o), had = await keptSound(key); if (had) return had;
    const r = o.what === 'score' ? renderScorePart(o) : renderSound(o);
    await keepSound(key, r);   // (put before the buffers are handed over: the store copies them)
    return r;
  },
};
// every array buffer in an answer, once each (they are handed over, not copied)
function buffers(v, out = new Set()) {
  if (!v || typeof v !== 'object') return out;
  if (ArrayBuffer.isView(v)) out.add(v.buffer);
  else for (const k in v) buffers(v[k], out);
  return out;
}
self.onmessageerror = () => self.postMessage({ error: 'worker could not read job' });
self.postMessage({ ready: true });
self.onmessage = async e => {
  const { id, kind, data } = e.data;
  try {
    const r = await JOBS[kind](data);   // a sculpt can wait for the simplifier
    self.postMessage({ id, r }, [...buffers(r)]);
  } catch (err) {
    // Transferring the result can itself throw. Send a plain failure so
    // the caller can release its slot and use the main-thread fallback.
    self.postMessage({ id, error: String(err && err.message || err) });
  }
};

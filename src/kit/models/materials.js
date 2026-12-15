// gs.models.material(name, options): a ready material from a recipe (recipes.js), painted into tiling
// textures in code (no image files), kept across launches (cache.js). On WebGPU it also gets the
// recipe's own finest layers worked out per pixel up close (no blur however near the camera gets),
// and can be laid on without UVs (solid) or without visible repeats (scatter).
// Kit use only: games reach it as gs.models.material.
import { JS } from './ops.js';
import { RECIPES, NAMES, lookK } from './recipes.js';
import { seeded, paintRecipe } from './recipe-paint.js';
import { graphMeta, hashGraph, validateGraph, GRAPH_LIMITS } from './graph.js';
import * as cache from './cache.js';
import { pbr, surface } from '../hd3d.js';
import { pause, built, later } from '../slices.js';

export { seeded };
export function lookOf(name, o) {
  const R = RECIPES[name], look = {};
  for (const k in R.look) look[k] = o[k] ?? (k === 'colour' ? o.color : undefined) ?? R.look[k];
  return look;
}
const sets = new Map();   // this run's sets, by key
/** The texture set for a recipe or blend graph (as surface() returns), painted or read back from the saved bakes. */
export function bakeSet(nameOrGraph, look, size, seed) {
  const isGraph = typeof nameOrGraph === 'object' && nameOrGraph !== null;
  const meta = isGraph ? graphMeta(nameOrGraph) : null, R = isGraph ? null : RECIPES[nameOrGraph];
  const hasMetal = isGraph ? !!meta.metal : true, hasEmit = isGraph ? !!meta.emissive : !!R.emissive;
  const key = isGraph
    ? `graph|${hashGraph(nameOrGraph)}|${size}|${seed}${meta.recipes.map(n => RECIPES[n].v ? `|${n}${RECIPES[n].v}` : '').join('')}`
    : `${nameOrGraph}|${size}|${seed}|${Object.values(look).join(',')}|${R.v || 1}${hasEmit ? '|e' : ''}`;   // (v: a recipe painted differently since, so last launch's pictures of it aren't used)
  let set = sets.get(key); if (set) { if (set.core.wait) later(set.core.wait); return set; }   // (still with a worker: this card waits for it too)
  pause('Textures');   // (while a card loads, a frame may go by before each new recipe: slices.js)
  const saved = cache.get(key), K = isGraph ? null : lookK(R, look, JS);
  set = surface(size, g => {
    if (saved) {   // drawn back from last launch's pictures
      const L = saved.layers; g.col.drawImage(L.col, 0, 0); g.h.drawImage(L.h, 0, 0); g.r.drawImage(L.r, 0, 0);
      if (L.m && g.m) g.m.drawImage(L.m, 0, 0);
      if (L.e && g.e) g.e.drawImage(L.e, 0, 0);
      return;
    }
    const L = paintRecipe(nameOrGraph, K, size, seed), put = (ctx, d) => ctx.putImageData(new ImageData(d, size, size), 0, 0);
    put(g.col, L.col); put(g.h, L.h); put(g.r, L.r);
    if (g.m) put(g.m, L.m);
    if (g.e && L.e) put(g.e, L.e);
    // (worker: while a card loads, a recipe that isn't saved yet is painted off the main thread; the same pixels)
  }, { metal: hasMetal, emissive: hasEmit, strength: 2, pixelsOnly: true, worker: saved ? null : ['recipe', isGraph ? { graph: nameOrGraph, size, seed } : { name: nameOrGraph, K, size, seed }] });
  // (kept for next time once its layers are in: a worker may still be painting them)
  if (!saved) { const put = () => cache.put(key, set.canvases), w = set.core.wait; if (w) w.then(put); else put(); }
  sets.set(key, set); built();
  return set;
}

/**
 * A material made from a recipe (recipes.js NAMES: wood, brick, concrete, metal, rust, paint, hull,
 * corrugated, asphalt, epoxy, galvanised, diamond, brushed, gunmetal, plastic, tarp, fabric, snow, stripes,
 * emblem, scales, crystal, runes, pattern...) or a bounded blend graph object (graph.js / materialGraph()).
 * Options: the recipe's colours (colour, dark, mortar, rust, under, vein...), wear (paint, hull,
 * corrugated, stripes: 0..1, chips, stains and rust runs), seed (another pattern), repeat ([u, v] tiles across the mesh's UVs), size
 * (texture pixels, 256), depth (parallax depth on WebGPU), and on WebGPU: closeUp (true: finest detail
 * worked out per pixel near the camera, on the pixels the textures are stretched over), solid (true: laid
 * on by position, no UVs or seams; a number is metres per tile), scatter (true: each tile turned and moved
 * so big floors don't show a repeat; with closeUp the recipe is worked out four times a pixel up close).
 * Other options go to gs.hd.pbr (glow, clear, wet...).
 */
export function material(nameOrGraph, o = {}) {
  if (typeof nameOrGraph === 'object' && nameOrGraph !== null) return materialGraph(nameOrGraph, o);
  const R = RECIPES[nameOrGraph];
  if (!R) throw new Error(`gs.models.material: no recipe '${nameOrGraph}' (try ${NAMES.join(', ')})`);
  const { size = 256, seed = 0, repeat = [1, 1], depth = 0, closeUp = true, solid = false, scatter = false, ...rest } = o;
  for (const k in R.look) delete rest[k]; delete rest.color;
  const look = lookOf(nameOrGraph, o), set = bakeSet(nameOrGraph, look, Math.max(64, Math.min(1024, size)), seed), t = set.repeat(repeat[0], repeat[1]);
  if (R.emissive && rest.glow === undefined) { rest.glow = look.glowAmt ?? 1.6; rest.glowCol ??= '#ffffff'; }
  else if (!R.emissive && rest.glow && !rest.glowCol) { rest.glowCol = look.colour || '#ffffff'; }
  const m = pbr('#ffffff', { rough: 1, metal: 1, tex: t, depth, ...(R.grating && rest.grating === undefined ? { grating: R.grating } : {}), ...rest });
  m.name = 'models:' + nameOrGraph;
  // (a recipe with no metal in it has a metal picture of zeros: not read. On WebGPU a shader may read 16 pictures and a scene's lights, sky
  // and air take up to 12 of them, so each one a material does without is one the scene can have: detail-test's pictures page)
  if (!R.metal) { m.metalnessMap = null; m.metalness = 0; }
  m.userData.recipe = { name: nameOrGraph, look, seed, P: R.P, repeat, closeUp, solid, scatter };
  m.userData.recipeHeight = t.height;   // (WebGPU: bumps when laid on by position)
  if (!m.userData.gsGpu && (closeUp || solid || scatter)) m.userData.gsGpu = 'recipe';
  return m;
}

/**
 * A material built from a safe, bounded JSON blend graph (Option B): combines recipes (`recipe`), blends
 * (`blend`, `heightBlend`, `layers`) and procedural masks (`noise`, `fbm`, `cells`, `wave`, `pattern`,
 * `warp`, `ramp`, arithmetic) without `eval` or `new Function`, matching on CPU and WebGPU close-up shaders.
 */
export function materialGraph(spec, o = {}) {
  const meta = graphMeta(spec);
  const { size = 256, seed = 0, repeat = [1, 1], depth = 0, closeUp = true, solid = false, scatter = false, ...rest } = o;
  if (meta.emissive && rest.glow === undefined) { rest.glow = typeof spec.glow === 'number' ? spec.glow : 1.5; rest.glowCol ??= '#ffffff'; }
  else if (!meta.emissive && rest.glow && !rest.glowCol) {
    const first = (spec.heightBlend || spec.blend)?.[0];
    rest.glowCol = first?.colour || first?.color || RECIPES[first?.recipe]?.look?.colour || '#ffffff';
  }
  const set = bakeSet(spec, null, Math.max(64, Math.min(1024, size)), seed), t = set.repeat(repeat[0], repeat[1]);
  const m = pbr('#ffffff', { rough: 1, metal: meta.metal ? 1 : 0, tex: t, depth, ...rest });
  m.name = 'models:graph:' + hashGraph(spec).slice(0, 6);
  if (!meta.metal) { m.metalnessMap = null; m.metalness = 0; }
  m.userData.recipe = { graph: spec, seed, P: meta.P, repeat, closeUp, solid, scatter };
  m.userData.recipeHeight = t.height;
  if (!m.userData.gsGpu && (closeUp || solid || scatter)) m.userData.gsGpu = 'recipe';
  return m;
}
materialGraph.validate = validateGraph;
materialGraph.hash = hashGraph;
materialGraph.meta = graphMeta;
materialGraph.limits = GRAPH_LIMITS;

export { NAMES };

// gs.models.sculpt(shapes, options): soft, blended shapes the way sculptors block things out (balls,
// rounded boxes, capsules, rings... melted together or carved away), turned into a mesh in code with
// surface nets (the isosurface library). For creatures, rocks, snowmen, blobby props, characters'
// rough forms: anything that would otherwise need a modelling program.
// The number work is sculpt-arrays.js; while a card loads it runs in a background worker (jobs.js),
// so sculpting doesn't hold the feed still.
// Kit use only: games reach it as gs.models.sculpt.
import { BufferGeometry, BufferAttribute, Group, Mesh, MeshStandardMaterial, Color } from 'three';
import { sculptArrays, sculptMultiArrays, isMultiSculpt } from './sculpt-arrays.js';
import { material } from './materials.js';
import { RECIPES } from './recipes.js';
import { graphMeta } from './graph.js';
import { wear } from './wear.js';
import { pause, built, need, loading } from '../slices.js';
import { run, canRun } from '../jobs.js';
import * as kept from './sculpt-store.js';

function geometry({ P, N, U, C, I }) {
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(P, 3)); g.setAttribute('normal', new BufferAttribute(N, 3)); g.setAttribute('uv', new BufferAttribute(U, 2));
  if (C) g.setAttribute('color', new BufferAttribute(C, 3));
  g.setIndex(new BufferAttribute(I, 1));
  g.computeBoundingBox(); g.computeBoundingSphere();
  return g;
}

const geometriesOf = res => (res?.parts || []).map(p => ({ slot: p.slot, ...(p.part ? { part: p.part } : {}), geo: geometry(p) }));

// Shared helper for resolving a slot material spec (Three Material, recipe name, [name, opts], or Option B blend graph),
// falling back cleanly to MeshStandardMaterial in headless Node runs where DOM Canvas is absent.
const matCache = new Map();
export function resolveMat(spec, hasCol = false) {
  if (!spec) {
    const key = hasCol ? '__default_vc' : '__default';
    if (!matCache.has(key)) matCache.set(key, new MeshStandardMaterial({ color: '#ffffff', roughness: .58, metalness: .08, vertexColors: hasCol }));
    return matCache.get(key);
  }
  if (spec.isMaterial) return spec;
  if (typeof document === 'undefined') {
    const key = 'headless|' + JSON.stringify(spec) + '|' + hasCol;
    if (matCache.has(key)) return matCache.get(key);
    let col = '#cccccc', metal = 0, rough = .6, glow = 0;
    if (typeof spec === 'string' && RECIPES[spec]) {
      const R = RECIPES[spec]; col = R.look?.colour ?? '#cccccc'; metal = R.metal ? .85 : 0; glow = R.emissive ? (R.look?.glowAmt ?? 1.5) : 0;
    } else if (Array.isArray(spec)) {
      const [n, opt = {}] = spec, R = RECIPES[n];
      col = opt.colour ?? opt.color ?? R?.look?.colour ?? '#cccccc';
      metal = opt.metal ?? (R?.metal ? .85 : 0);
      rough = opt.rough ?? .6;
      glow = opt.glow ?? (R?.emissive ? (opt.glowAmt ?? 1.5) : 0);
    } else if (typeof spec === 'object') {
      if (typeof spec.recipe === 'string' && RECIPES[spec.recipe]) {
        const R = RECIPES[spec.recipe]; col = spec.colour ?? spec.color ?? R.look?.colour ?? '#cccccc';
        metal = spec.metal ?? (R.metal ? .85 : 0); glow = spec.glow ?? (R.emissive ? 1.5 : 0);
      } else {
        const meta = graphMeta(spec);
        metal = meta.metal ? .6 : 0;
        glow = meta.emissive ? (spec.glow ?? 1.5) : (spec.glow ?? 0);
      }
    }
    const m = new MeshStandardMaterial({ color: new Color(col), roughness: rough, metalness: metal, vertexColors: hasCol });
    if (glow) { m.emissive = new Color('#ffffff'); m.emissiveIntensity = glow; }
    matCache.set(key, m);
    return m;
  }
  if (typeof spec === 'string') return material(spec);
  if (Array.isArray(spec)) return material(spec[0], spec[1] || {});
  if (typeof spec === 'object') {
    if (typeof spec.recipe === 'string' && !spec.blend && !spec.heightBlend && !spec.layers && !spec.surface && !spec.col) {
      const { recipe, ...rest } = spec; return material(recipe, rest);
    }
    return material(spec);
  }
  return resolveMat(null, hasCol);
}

function buildGroup(parts, o = {}) {
  const { materials, wear: wr = false, shadows = true, receiveShadow = true, name = 'sculpt' } = o;
  const g = new Group();
  g.name = name;
  g.userData.slots = [];
  parts.forEach((p, idx) => {
    const slot = p.slot;
    const raw = Array.isArray(materials)
      ? (typeof slot === 'number' ? materials[slot] : undefined) ?? materials[idx] ?? materials[0]
      : materials && typeof materials === 'object'
        ? materials[slot] ?? materials[String(slot)] ?? materials[idx] ?? materials.default
        : null;
    const mat = resolveMat(raw, !!p.geo.attributes.color);
    const mesh = new Mesh(p.geo, mat);
    mesh.name = String(slot);
    mesh.userData.materialSlot = slot;
    mesh.castShadow = !!shadows;
    mesh.receiveShadow = !!receiveShadow;
    if (wr) wear(mesh, { split: false, shared: true, ...(typeof wr === 'object' ? wr : {}) });
    if (p.part) { let pg = g.getObjectByName(p.part); if (!pg) { pg = new Group(); pg.name = p.part; g.add(pg); } pg.add(mesh); }
    else g.add(mesh);
    g.userData.slots.push(slot);
  });
  for (const pg of [...g.children]) if (pg.isGroup) pivotPart(pg);
  return g;
}
// a part that moves by itself (shapes with part: 'wheel@1', 'rotor', 'lid', 'door@left'): its meshes in a group turned
// about where it turns (a wheel and a rotor their middle, a lid its back top edge, a door its hinge side), the axis it
// turns on in userData (the shapes' geometry is shared, so the meshes are moved, not their points)
const PIVOT = { wheel: 'axle', rotor: 'y', blades: 'axle', lid: 'back', door: 'side', hatch: 'back' };
function pivotPart(pg) {
  const kind = pg.name.split(/[@:]/)[0], how = PIVOT[kind] || 'axle', bb = { min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity] };
  for (const m of pg.children) { const b = m.geometry.boundingBox; if (!b) continue; for (let i = 0; i < 3; i++) { bb.min[i] = Math.min(bb.min[i], b.min.getComponent(i)); bb.max[i] = Math.max(bb.max[i], b.max.getComponent(i)); } }
  const mid = [0, 1, 2].map(i => (bb.min[i] + bb.max[i]) / 2), size = [0, 1, 2].map(i => bb.max[i] - bb.min[i]);
  const thin = size.indexOf(Math.min(...size)), at = [...mid];
  let axis = 'xyz'[thin];
  if (how === 'y') axis = 'y';
  else if (how === 'back') { const up = size[1] > size[2]; at[1] = up ? bb.min[1] : bb.max[1]; at[2] = up ? bb.max[2] : bb.min[2]; axis = 'x'; }   // (a lid: hinged along its back top edge; one stood up, a laptop's, along its bottom)
  else if (how === 'side') { const hinge = pg.name.includes('right') ? bb.max[0] : bb.min[0]; at[0] = hinge; axis = 'y'; }   // (a door: on its left side, or its right with 'door@right')
  pg.position.set(at[0], at[1], at[2]);
  for (const m of pg.children) m.position.set(m.position.x - at[0], m.position.y - at[1], m.position.z - at[2]);
  pg.userData.part = kind; pg.userData.axis = axis; if (how === 'back' && size[1] > size[2]) pg.userData.upright = true;   // (a laptop's screen: drawn open)
}

/**
 * A mesh (BufferGeometry) or multi-material Group (when shapes specify `material_slot_id`/`slot`, `rigid`,
 * or `extrude`, or options set `materials` / `group`) built from SDF primitives and un-voxelized rigid/extruded
 * silhouettes: `{ ball: r } | { box: [w, h, d], round } | { cylinder: [r, h], round } | { torus: [R, r] } |
 * { cone: [r, h] } | { capsule: [[x,y,z], [x,y,z]], r } | { extrude: [[x,y], ...], depth, bevel, taper, holes } |
 * { lathe: [[r, y], ...], ribs, rib } | { sweep: [[x,y,z], ...], r, sides, faces, flat }` (a round section along a smooth path)
 * (add `rigid: true` on any primitive for crisp un-voxelized polygons; lathe and sweep are always crisp).
 * Options: blend (.08), res (cells along the longest side, 48; up to 128), colour, materials (array or map by slot),
 * wear (wear() options), group (force Group return), simplify (fewer triangles where the surface hardly bends: how far it
 * may move, a share of its size; .002 is under a pixel at any distance a game shows it; 0, the default: as made).
 * Plain single-slot SDF calls continue returning a shared BufferGeometry (clone before changing it). A shape made while a
 * card loads is kept on the phone, and the next launch reads it back rather than sculpting it again (sculpt-store.js).
 */
// A loading card's shape: kept from an earlier launch (sculpt-store.js), else sculpted in a worker (or here, with none) and kept
const keptOrRun = (key, job, here) => kept.get(key).then(a => a || (canRun() ? run('sculpt', job) : Promise.resolve().then(here)).then(a => { kept.put(key, a); return a; }));
const made = new Map();   // the same shapes asked for again: the same geometry (shared, so don't change it)
const keep = (key, g) => { if (made.size >= 48 && !loading()) made.delete(made.keys().next().value); made.set(key, g); return g; };   // (a loading card keeps all it has made: it is asked for them again next pass)
export function sculpt(shapes, o = {}) {
  if (typeof shapes === 'function') return geometry(sculptArrays(shapes, o));   // (a function can't be sent to a worker)
  if (!isMultiSculpt(shapes, o)) {
    const key = JSON.stringify([shapes, o]);
    // while a card loads: sculpted in a background worker, the card waiting for it (slices.js need)
    const w = need('Models', 'sculpt|' + key, () => !made.has(key) && (kept.has(key) || canRun()) && keptOrRun(key, { shapes, o }, () => sculptArrays(shapes, o)).then(a => made.get(key) || keep(key, geometry(a))));
    if (w) return w;
    const g = made.get(key); if (g) return g;
    pause('Models');
    const geo = keep(key, geometry(sculptArrays(shapes, o))); built();
    return geo;
  }
  const geoOpts = { blend: o.blend ?? .08, res: o.res ?? 48, bounds: o.bounds ?? null, colour: o.colour ?? o.color ?? '#ffffff', uvTile: o.uvTile ?? 1, ...(o.simplify ? { simplify: o.simplify } : {}) };
  const geoKey = 'multi|' + JSON.stringify([shapes, geoOpts]);
  const w = need('Models', 'sculpt|' + geoKey, () => !made.has(geoKey) && (kept.has(geoKey) || canRun()) && keptOrRun(geoKey, { shapes, o: { ...geoOpts, multi: true } }, () => sculptMultiArrays(shapes, geoOpts)).then(a => made.get(geoKey) || keep(geoKey, geometriesOf(a))));
  if (w) return buildGroup(w, o);
  let parts = made.get(geoKey);
  if (!parts) {
    pause('Models');
    parts = keep(geoKey, geometriesOf(sculptMultiArrays(shapes, geoOpts))); built();
  }
  return buildGroup(parts, o);
}

// A vehicle's shape worked out (vehicles.js): each maker's plan (vehicle-shapes.js, -rail, -craft, -bike) and its body's and
// parts' geometry, a geometry a surface with its texture coordinates laid on. Plain number work with nothing from the page,
// so it is done in a background worker while a thing is being made (job-worker.js, handed back through geo-wire.js), or
// here. What it looks like (materials, wear, lamps) stays vehicles.js's. Kit use only.
import { boxUV } from './box-uv.js';
import { MAKERS as ROAD, KINDS as ROADS } from './vehicle-shapes.js';
import { railcar, RAIL } from './vehicle-rail.js';
import { boat, plane, helicopter, CRAFT } from './vehicle-craft.js';
import { bike, BIKE_KINDS } from './vehicle-bike.js';
import { wireOf } from '../geo-wire.js';

export const MAKERS = { ...ROAD, bike, train: o => railcar(o.style, o), boat, plane, helicopter }, KINDS = { ...ROADS, bike: BIKE_KINDS, train: RAIL, ...CRAFT };

/**
 * kind and options (vehicle()'s, as one() passes them): { plan, body, parts, geos }: the maker's plan, the body's and each
 * part's surfaces ([slot, number in geos]...), and their geometries (texture coordinates on, in metres; planks and boards
 * stretched along their length).
 */
export function planned(kind, opts) {
  // (a vehicle's own maker only: kind can come from a worker's message)
  const make = Object.hasOwn(MAKERS, kind) ? MAKERS[kind] : null;
  if (typeof make !== 'function') throw new Error(`gs.models.vehicle: no vehicle '${kind}'`);
  const plan = make(opts), geos = [];
  const lay = shape => [...shape.merged()].map(([slot, g0]) => {
    boxUV(g0, 1);
    if (slot === 'wood') { const uv = g0.attributes.uv.array; for (let i = 0; i < uv.length; i += 2) uv[i] *= .3; }   // (long planks, not bricks of wood)
    if (slot === 'boards' || slot === 'timber') { const uv = g0.attributes.uv.array; for (let i = 0; i < uv.length; i += 2) { uv[i] *= .5; uv[i + 1] *= .735; } }   // (a wagon's: boards 17 cm wide)
    geos.push(g0); return [slot, geos.length - 1];
  });
  const body = lay(plan.body), parts = {};
  for (const [name, p] of Object.entries(plan.parts || {})) parts[name] = lay(p.shape);
  return { plan, body, parts, geos };
}
/** planned() as a worker sends it: the plan without its shapes, the geometry as arrays (geo-wire.js). */
export function plannedArrays({ kind, opts }) {
  const { plan, body, parts, geos } = planned(kind, opts), w = wireOf(geos);
  const bare = { ...plan, body: null, parts: plan.parts ? Object.fromEntries(Object.entries(plan.parts).map(([n, p]) => [n, { ...p, shape: null }])) : plan.parts };
  return { plan: bare, body, parts, w: { lists: w.lists, attrs: w.attrs, geos: w.geos } };
}

// gs.models.solid(thing): what a thing made by gs.models (a generated sword, a crate, a car) is like to hold, throw and
// knock over: a shape for gs.physics3d, how heavy it is from what it is made of, and what it sounds like. Kits give
// answers, games decide: the game makes the body (world.shape(thing, s.shape, { density: s.density, sound: s.sound })).
// Kit use only: games reach it as gs.models.solid.
import { Box3, Vector3, Matrix4 } from 'three';
import { ConvexGeometry } from 'three/examples/jsm/geometries/ConvexGeometry.js';

// what each recipe is, by weight (water 1) and by the sound it makes
const DENSITY = {
  wood: .6, planks: .6, bark: .6, palm: .5, cardboard: .7, thatch: .2, fabric: .5, tarp: 1, leather: .9, skin: 1, rubber: 1.2,
  plastic: 1, polymer: 1.2, epoxy: 1.2, carbon: 1.6, scales: 1.5, stripes: 1, emblem: 2,
  brick: 1.9, stone: 2.5, cobbles: 2.5, tiles: 2.3, concrete: 2.4, marble: 2.7, asphalt: 2.3, dirt: 1.5, sand: 1.6, snow: .3, crystal: 2.6, runes: 2.5,
  metal: 7.8, rust: 7.5, paint: 7.8, hull: 7.8, corrugated: 7.8, galvanised: 7.8, diamond: 7.8, brushed: 7.8, gunmetal: 7.8,
};
const SOUND = {
  wood: 'wood', planks: 'wood', bark: 'wood', palm: 'wood', cardboard: 'wood', thatch: 'leaves', fabric: 'cloth', tarp: 'cloth', leather: 'cloth', skin: 'body',
  rubber: 'rubber', plastic: 'plastic', polymer: 'plastic', epoxy: 'plastic', carbon: 'plastic', scales: 'body', stripes: 'plastic', emblem: 'metal',
  brick: 'stone', stone: 'stone', cobbles: 'stone', tiles: 'stone', concrete: 'stone', marble: 'stone', asphalt: 'stone', dirt: 'dirt', sand: 'sand', snow: 'snow',
  crystal: 'glass', runes: 'stone', metal: 'metal', rust: 'metal', paint: 'metal', hull: 'metal', corrugated: 'metal', galvanised: 'metal', diamond: 'metal', brushed: 'metal', gunmetal: 'metal',
};
// a metal named in the prompt (a golden pistol's slide is gold all through)
const METAL = { gold: 19.3, golden: 19.3, silver: 10.5, copper: 9, bronze: 8.8, brass: 8.5, iron: 7.9, steel: 7.8, lead: 11.3, tin: 7.3 };
// how thick each stuff is where a thing is a shell (an empty crate, a barrel, a bucket): metres
const SHELL = { wood: .02, planks: .02, bark: .02, palm: .02, cardboard: .004, fabric: .002, tarp: .001, leather: .003, rubber: .004, plastic: .004, polymer: .004, epoxy: .004, carbon: .003, metal: .0015, rust: .0015, paint: .0015, hull: .003, corrugated: .001, galvanised: .0015, diamond: .004, brushed: .0015, gunmetal: .003 };
// props that are solid all through (an anvil, a hay bale), not shells; and what share of their room the others fill
const SOLID_PROP = new Set(['anvil', 'hay', 'sack', 'bollard', 'well', 'waterbarrier', 'pallets', 'reel', 'cable']);
const FILL = { sculpt: .45, weapon: .5, building: .25, fort: .5, tree: .4, creature: .9 };
// the everyday things (gen-things.js) by family: solid ones and the share they fill; the rest (a cup, a television, a
// drum, a hat) are shells
const THING_FILL = { food: .9, nature: .8, animals: .9, toys: .6, treasure: .7, places: .5, space: .3 };
// and the everyday things in those shell families that are solid all through (a bowling ball weighed 0.27 kg and a
// metal block floated as shells)
const SOLID_THING = new Set(['bowling ball', 'bowling pin', 'dumbbell', 'baseball', 'cricket ball', 'golf ball', 'hockey puck', 'metal block', 'anvil block',
  'gear', 'magnet', 'chain', 'spring', 'bolt', 'padlock', 'crowbar', 'chisel', 'pliers', 'rolling pin', 'chopping board', 'eraser', 'soap', 'button', 'dart']);
// a vehicle weighs what one of its kind does (kilograms), whatever its shell's room
const VEHICLE_KG = { car: 1350, truck: 9000, tank: 40000, bus: 12000, bike: 180, train: 60000, boat: 900, plane: 2500, helicopter: 2600 };
// and the everyday things that are vehicles or carry people, drawn as sculpts: what one of them weighs (their shells' room
// made a tractor ten tonnes and a raft six hundred kilograms)
const THING_KG = {
  tractor: 3500, bulldozer: 18000, forklift: 4000, tram: 30000, 'moon rover': 210, 'mine cart': 300, wagon: 400, chariot: 250,
  raft: 150, 'pirate ship': 60000, submarine: 1800000, zeppelin: 60000, 'hot air balloon': 450, ufo: 3000, drone: 1.2,
  hoverboard: 9, jetpack: 30, unicycle: 6, wheelbarrow: 15, skateboard: 3, sled: 8,
};

// the 28 sculpt shapes (gs.models.generate's own, not the everyday things): what one weighs at its size (kilograms, metres
// long); bigger or smaller, by the cube (their shells' room made a sword eight kilograms and a hammer fourteen)
const SCULPT_KG = {
  sword: [1.4, 1], dagger: [.4, .35], axe: [2, .75], hammer: [1.2, .45], shield: [5, .75], trident: [3, 1.8], crown: [1.2, .22], chalice: [.6, .22],
  key: [.05, .14], helm: [2.5, .32], bell: [15, .45], anchor: [60, 1.2], staff: [2, 1.7], potion: [.4, .22], hourglass: [1.2, .3], crystal: [30, .6],
  gemstone: [.4, .12], monolith: [8000, 2.6], portal: [15000, 2.8], wingtotem: [300, 1.8], mushroom: [.4, .3], lantern: [1.2, .35], cauldron: [40, .75],
  golem: [3000, 2.4], pillar: [6000, 3], gravestone: [250, 1], campfire: [30, .9], rocket: [400, 3],
};
// a creature weighs about an eighth of its bounds in water (a dog 30 kg, a cat 4): its coat's shells, mane and eyes each
// counted whole made a horse two tonnes; the big ones, whose ears, trunks and necks fill their bounds with air, by name:
// [kilograms, at this longest side in metres], bigger or smaller by the cube, as the sculpts (a horse's weight once went on
// at its own size and then again for its scale: 2.7 tonnes; a goat, a deer's build at its own size, weighs a goat's)
const CREATURE_FILL = 120;
const CREATURE_KG = { horse: [500, 2.9], cow: [700, 2.7], camel: [500, 3.1], elephant: [6000, 4.5], rhino: [2300, 3.8], hippo: [1500, 3.6], giraffe: [1200, 5.2],
  bear: [300, 2.3], lion: [190, 3.7], tiger: [220, 3.9], deer: [120, 1.8], whale: [40000, 15], shark: [900, 4.5], crocodile: [500, 4.5] };
// things whose stuff is the small heavy part, not what holds it up (an anvil's iron, not the stump under it: an anvil
// sounded of wood and burned; a gong's bronze, not its frame; a harmonica's reeds and plates, not its comb)
const OWN_STUFF = { anvil: 'metal', 'anvil block': 'metal', gong: 'brushed', harmonica: 'brushed' };
const material0 = byMat => [...byMat].sort((a, b) => b[1] - a[1])[0]?.[0] || 'plastic';
const notSolid = m => m.userData.flames || m.userData.glow;   // (a flaming sword's flames, a glowing thing's halo: light, not stuff)
const recipeOf = m => m?.userData?.recipe?.name || (m?.name?.startsWith('models:') && !m.name.startsWith('models:graph') ? m.name.slice(7) : null);
const V = new Vector3(), A = new Vector3(), B = new Vector3(), C = new Vector3(), M = new Matrix4();

// the room a closed mesh takes up (its triangles' signed volumes; an open one counts up to its bounds), and its surface's area
function roomOf(g, m) {
  const p = g.attributes.position, idx = g.index, n = idx ? idx.count : p.count;
  let v = 0, area = 0;
  for (let i = 0; i + 2 < n; i += 3) {
    const a = idx ? idx.getX(i) : i, b = idx ? idx.getX(i + 1) : i + 1, c = idx ? idx.getX(i + 2) : i + 2;
    A.fromBufferAttribute(p, a).applyMatrix4(m); B.fromBufferAttribute(p, b).applyMatrix4(m); C.fromBufferAttribute(p, c).applyMatrix4(m);
    v += A.dot(V.crossVectors(B, C)) / 6;
    area += V.crossVectors(B.sub(A), C.sub(A)).length() / 2;
  }
  if (!g.boundingBox) g.computeBoundingBox();
  const s = g.boundingBox.getSize(V), sc = new Vector3().setFromMatrixScale(m), box = s.x * s.y * s.z * Math.abs(sc.x * sc.y * sc.z);
  return [Math.min(Math.abs(v), box), area];
}
const hullRoom = g => { const p = g.attributes.position; let v = 0; for (let i = 0; i < p.count; i += 3) { A.fromBufferAttribute(p, i); B.fromBufferAttribute(p, i + 1); C.fromBufferAttribute(p, i + 2); v += A.dot(V.crossVectors(B, C)) / 6; } return Math.abs(v); };

/**
 * How a thing made by gs.models handles as a solid: { shape, density, mass, volume, material, sound, size }.
 * shape: for world.shape(thing, shape, ...): { hull: points } (its outline), or { box: [w, h, d], off } when a box fits it
 * nearly as well (a crate); density: to give its body, on the scale where water is 1, so it weighs `mass` against other
 * things given densities this way (a wooden crate floats, a golden pistol sinks); mass: kilograms, worked out from what
 * each part is made of and how much room it takes (a crate or a barrel counted as the empty shell it is, a vehicle as one of
 * its kind weighs); volume: cubic metres of stuff in it;
 * material: the recipe most of it is made of; sound: for gs.sound.Foley. o.metal: a metal it is made of ('gold'): read
 * from gs.models.generate's prompt by itself. Worked out once a thing (kept in userData.solid).
 */
export function solid(thing, o = {}) {
  if (thing.userData?.solid && !o.metal) return thing.userData.solid;
  const spec = thing.userData?.generatedSpec, domain = spec?.domain || thing.userData?.domain || null;
  const metal = METAL[String(o.metal || spec?.options?.metal || '').toLowerCase()] || null;
  thing.updateMatrixWorld?.(true);
  const inv = thing.matrixWorld.clone().invert(), pts = [], byMat = new Map(), kind = spec?.kind ?? thing.userData?.kind;
  const fam = spec?.thing ? spec.family : null;
  const solidThing = !!fam && SOLID_THING.has(kind), shell = !solidThing && ((domain === 'prop' && !SOLID_PROP.has(kind)) || (!!fam && THING_FILL[fam] === undefined));
  const fill = shell ? 1 : solidThing ? .9 : fam ? THING_FILL[fam] : FILL[domain] ?? 1;
  let total = 0, kg = 0;
  thing.traverse(m => {
    if (!m.isMesh || !m.geometry?.attributes?.position || notSolid(m)) return;
    M.multiplyMatrices(inv, m.matrixWorld);
    const mats = Array.isArray(m.material) ? m.material : [m.material], g = m.geometry, [whole, area] = roomOf(g, M);
    const rec = recipeOf(mats[0]), isMetal = DENSITY[rec] >= 7 || (!rec && mats[0]?.metalness > .5);
    const d = isMetal && metal ? metal : DENSITY[rec] ?? (isMetal ? 7.8 : 1);
    const key = rec || (isMetal ? 'metal' : 'plastic'), room = shell ? Math.min(whole, area / 2 * (SHELL[key] ?? .01)) : whole * fill;   // (a shell: its walls, the area of both faces halved)
    total += room; kg += room * d * 1000; byMat.set(key, (byMat.get(key) || 0) + room);
    const p = g.attributes.position, step = Math.max(1, Math.floor(p.count / 120));
    for (let i = 0; i < p.count; i += step) pts.push(V.fromBufferAttribute(p, i).applyMatrix4(M).clone());
  });
  const box = new Box3().setFromPoints(pts), size = box.getSize(new Vector3()), mid = box.getCenter(new Vector3());
  const as = domain === 'sculpt' && !fam ? SCULPT_KG[spec?.as ?? spec?.look] : null, metalAs = metal && as && DENSITY[material0(byMat)] >= 7 ? metal / 7.8 : 1;
  const mass = domain === 'vehicle' && VEHICLE_KG[kind] ? VEHICLE_KG[kind] : fam && THING_KG[kind] ? THING_KG[kind]
    : as ? as[0] * (Math.max(size.x, size.y, size.z) / as[1]) ** 3 * metalAs
      : domain === 'creature' ? (CREATURE_KG[kind] ? CREATURE_KG[kind][0] * (Math.max(size.x, size.y, size.z) / CREATURE_KG[kind][1]) ** 3 : Math.max(.01, CREATURE_FILL * size.x * size.y * size.z)) : Math.max(.01, kg);
  const material = OWN_STUFF[kind] || material0(byMat);
  // the body's own room: its outline (a hull), or its bounds when it fills them nearly as well
  let hull = null, hullV = 0; try { hull = new ConvexGeometry(pts); hullV = hullRoom(hull); hull.dispose(); } catch (e) { hullV = 0; }
  const boxV = size.x * size.y * size.z, useBox = !hullV || hullV > boxV * .8;
  const shape = useBox ? { box: [Math.max(.01, size.x), Math.max(.01, size.y), Math.max(.01, size.z)], off: { x: mid.x, y: mid.y, z: mid.z } } : { hull: pts.map(p => ({ x: p.x, y: p.y, z: p.z })) };
  const bodyV = Math.max(1e-6, useBox ? boxV : hullV);
  // floats: a shell by its body (a barrel, a crate, a bottle with air in it), anything else by what it is made of (a sword sinks
  // whatever room its guard's outline takes)
  const floats = shell ? mass / 1000 / bodyV < 1 : (as ? DENSITY[material] ?? 1 : kg / 1000 / Math.max(1e-9, total)) < 1;
  const out = { shape, density: mass / 1000 / bodyV, mass, volume: total, floats, material, sound: SOUND[material] || (metal ? 'metal' : 'plastic'), size: { x: size.x, y: size.y, z: size.z } };
  if (!o.metal) thing.userData.solid = out;
  return out;
}

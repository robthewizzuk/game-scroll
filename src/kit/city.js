// gs.city: a made-up 3D city from a seed, for Next Gen (and Console) games. Streets, blocks and
// buildings with lit windows, shops, roof tanks and fire escapes, pavements with trees and lamps,
// traffic that keeps to its lanes and stops at the lights, people who walk the pavements and cross
// at the corners, and the hum of it all. The same seed always makes the same city.
//
//   const { City } = gs.city;
//   reset() {
//     if (!city) city = new City(view, { seed: 42, blocks: 6, style: 'downtown', traffic: 1, people: 1 });
//     city.reset();                                           // cars and people back to the start
//   }
//   update(dt) { city.avoid(player, 1.2); city.update(dt, player); }   // cars brake for the player
//   city.night = .8 (or { sky } from gs.sky: it follows sky.night)
//
// The kit gives answers; the game sets the rules and draws its own HUD:
//   city.collide(p, r)        pushes a walker or car out of buildings (true if it touched one)
//   city.ray(from, dir, far)  the first building along a ray: { point, normal, dist, building }
//   city.route(a, b)          a driving route along the roads: { points, path (gs.paths Path), length }
//   city.spot('door' | 'rooftop' | 'corner' | 'street' | 'pavement' | 'park', { near, min, max, rnd })
//   city.buildingAt(x, z), city.ground(x, z), city.road(x, z) (the nearest lane: { x, z, heading })
//   city.cars.list / near(p, r) / hit(p, r) / bump(car)       the traffic (city.parked: the parked cars)
//   city.people.list / near(p, r) / hit(p, r) / scare(p, r) / knock(person, dx, dz)
//   city.walls() (meshes for gs.camera's walls), city.solid(world3d) (buildings in gs.physics3d)
//   city.plan (the layout as plain data, for a minimap of your own) and city.drawMap(c, ...)
//
// Phones: buildings are merged into a few meshes per chunk and built a few at a time, nearest first;
// trees, lamps and roof things are gs.props (culled, simpler far away); cars and people are instanced
// and only live within a radius of the player, and how many follows the phone's speed. Canvas textures
// and stock three.js materials, with one look of its own: the rooms behind the windows (city-rooms.js,
// and city-gpu.js the same as WebGPU nodes), so it draws the same on WebGL and WebGPU. On a Next Gen view
// the traffic is real cars (city-cars.js) and the people sculpted ones in a gs.props.Crowd. Close up the
// streets are dressed and the fronts have depth (city-dress.js: ledges, balconies, shop signs, kerbs,
// drains, corner name signs, wires), and on a Next Gen view cars are parked along the kerbs.
//
// The facade colours, window sizes and lit-window numbers, and the idea of streaming detail round the
// player, come from Slop New York by Mr.doob (MIT, github.com/mrdoob/slop-newyork); the city here is
// made up, with no map data.

import { timed } from './prof.js';
import { linksFor } from './links.js';
import {
  BoxGeometry, BufferAttribute, BufferGeometry, CanvasTexture, Color, CylinderGeometry, DynamicDrawUsage, Group,
  IcosahedronGeometry, InstancedBufferAttribute, InstancedMesh, LinearMipmapLinearFilter, Matrix4, Mesh,
  MeshBasicMaterial, MeshStandardMaterial, NoColorSpace, Object3D, PlaneGeometry, Quaternion, RepeatWrapping,
  SRGBColorSpace, SphereGeometry, Vector3,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { slim, slimLists, slimPut } from './slim.js';
import { run as runJob, canRun as canRunJob } from './jobs.js';
import { rng, makeNoise } from './math.js';
import { Props, simplify, simplifyReady } from './props.js';
import { Path } from './paths.js';
import { tree } from './outdoors.js';
import { Sea } from './sea.js';
import { phoneClass, speed } from './speed.js';
import { sendUsed } from './gpu.js';
import { bed, tone, Ears } from './sound.js';
import { StillLoading } from './lazy.js';
import { currentOwner, lifetime } from './cleanup.js';
import { pause, built, loading } from './slices.js';
import { rooms, ROOMS } from './city-rooms.js';
import { Doors, DOOR_DEEP } from './city-doors.js';
import { Fleet, CITY_CARS, PATROL, prepareTraffic, carKit, parkKit, parkKinds, ParkedGlass, paintOf } from './city-cars.js';
import { byEdge, laneCar, laneMove, chaseCar, looseCar, meet } from './city-drive.js';
import { addMoves, lifeStep, ambient, dangers, dodge, react, cower, witness, report, fromCar, promote, demote, fullStep, resetPoses, toRing, gather, hawkersOf, Brollies, carries } from './city-life.js';
import { DRESS_SHAPES, signAtlas, signAtlasSteps, shopLayout, dressBuilding, dressBits, dressShops, dressPlan, kerbs, blades, wires, drain } from './city-dress.js';
import { districtWares, waresSpots, Wares, WARE_TRAY } from './city-wares.js';
import { FACADE_SHAPES, facadeKit } from './city-facade.js';
import { CLUTTER_SHAPES, clutterPlan } from './city-clutter.js';
import { STREET_SHAPES, streetSigns, streetSignsSteps, hangSigns, signBits, streetHangs } from './city-street.js';
import { Crowd, attachCrowd } from './crowd.js';
import { GroundPaint } from './ground-paint.js';
import { Skyline, Standins } from './city-far.js';
import { memory } from './memory.js';
import { sideName } from './city-coast.js';
import { DECO, NEON, COAST_SHAPES, SAND_COLOUR, WATER_Y, POND_Y, climateOf, treeKind, shorePlan, pondOf, planWater, buildShore, shoreSolid, shoreFrame, CityWater } from './city-coast.js';
import { wallMarks, wearMarks, WEAR, wallGeometry, wallMat } from './city-walls.js';
import { facadeSkin } from './city-skin.js';
import { WetStreet } from './city-wet.js';
import { human, middleHuman, layeredCast, bundledStreet, canReadCast } from './models/human.js';
import { readStreet } from './models/cast-read.js';
import { vehicle } from './models/vehicles.js';
import { tree as modelTree, prepareTree, loadTrees, treesIn } from './models/trees.js';
import { PLANT_KINDS } from './models/plants.js';
import { solidify, solidFrom, solidRungs, prepareSolid } from './models/solid-cards.js';

/* ---------- looks ---------- */

/**
 * Facades: wall, trim and glass colours, window width and storey height (metres), how many windows
 * are lit at night (lit) and how warm their light is (warm 0 = cool white, 1 = lamp orange). kind:
 * 'punched' (windows in a wall), 'curtain' (all glass in a frame), 'house' (siding, few windows),
 * 'shed' (warehouse: high strip windows).
 */
export const FACADES = {
  stone: { kind: 'punched', wall: '#d8cdb8', trim: '#9e937f', glass: '#1a2836', win: 2.6, floor: 3.7, lit: .54, warm: .8 },
  brick: { kind: 'punched', wall: '#a45a45', trim: '#cab9a0', glass: '#16222e', win: 2.4, floor: 3.5, lit: .56, warm: .86, bricks: true },
  plaster: { kind: 'punched', wall: '#e3d3ae', trim: '#f4ecdc', glass: '#1c2630', win: 2.5, floor: 3.3, lit: .6, warm: .9 },
  concrete: { kind: 'punched', wall: '#9c9a92', trim: '#7d7b74', glass: '#1b232b', win: 2.2, floor: 3.4, lit: .5, warm: .6 },
  glass: { kind: 'curtain', glass: '#1a3a52', trim: '#3b4c5b', win: 2.7, floor: 3.9, lit: .6, warm: .52, metal: .55 },
  dark: { kind: 'curtain', glass: '#242220', trim: '#3c3631', win: 2.5, floor: 3.8, lit: .64, warm: .72, metal: .5 },
  silver: { kind: 'curtain', glass: '#264664', trim: '#b0bcc8', win: 2.9, floor: 4.1, lit: .58, warm: .48, metal: .6 },
  house: { kind: 'house', wall: '#e8e2d4', trim: '#ffffff', glass: '#22303a', win: 3.4, floor: 2.9, lit: .45, warm: .92 },
  shed: { kind: 'shed', wall: '#7c5444', trim: '#5e4136', glass: '#1d2328', win: 4, floor: 5, lit: .35, warm: .7, bricks: true },
  // seaside art deco: white walls each building paints a pastel (its colour), sunshade eyebrows over the windows, speed lines
  deco: { kind: 'punched', wall: '#fbf8f2', trim: '#ffffff', glass: '#1a3440', win: 2.3, floor: 3.3, lit: .62, warm: .8, tint: true, deco: true },
};

/**
 * City styles. block: [min, max] block size (m); street / avenue: road widths (avenues every
 * `every` roads, with two lanes each way); floors: [min, max] storeys; tall: storeys at the busiest
 * middle (core: how strongly the middle rises); facades: how often each is picked; shops: chance a
 * building has shops on the ground floor; parks / plazas: chance a block is one; trees: per pavement
 * spot; houses: detached houses with gardens and roofs; water: 'south' puts a harbour on that side.
 */
export const STYLES = {
  downtown: { block: [62, 92], street: 11, avenue: 17, every: 3, floors: [4, 12], tall: 42, core: 1, gap: .1, shops: .75, parks: .06, plazas: .05, trees: .45,
    facades: { stone: 2, brick: 2, glass: 3, dark: 2, silver: 1.2 }, setbacks: .6, tanks: .4, fire: .25, ground: '#3b3d40', pavement: '#a8a49c' },
  oldtown: { block: [48, 70], street: 9, avenue: 13, every: 4, floors: [3, 6], tall: 8, core: .5, gap: .05, shops: .85, parks: .08, plazas: .08, trees: .6,
    facades: { brick: 4, plaster: 3, stone: 2 }, setbacks: 0, tanks: .5, fire: .45, ground: '#3e3c3a', pavement: '#b4aa98' },
  harbour: { block: [60, 96], street: 11, avenue: 15, every: 3, floors: [1, 4], tall: 7, core: .4, gap: .3, shops: .3, parks: .04, plazas: .04, trees: .3,
    facades: { shed: 4, brick: 2, concrete: 2 }, setbacks: 0, tanks: .25, fire: .2, water: 'south', ground: '#3a3c3e', pavement: '#9d9a93' },
  suburb: { block: [56, 80], street: 9, avenue: 12, every: 5, floors: [1, 2], tall: 2, core: 0, gap: 1, shops: .04, parks: .12, plazas: 0, trees: 1.2, houses: true,
    facades: { house: 1 }, setbacks: 0, tanks: 0, fire: 0, ground: '#404244', pavement: '#b8b3a8' },
  // the seafront: pastel art-deco blocks with neon on their parapets at night, palms, and a beach sloping into the surf
  beach: { block: [52, 76], street: 11, avenue: 15, every: 3, floors: [2, 6], tall: 11, core: .35, gap: .2, shops: .7, parks: .04, plazas: .04, trees: .75,
    facades: { deco: 6, plaster: 1, glass: .5 }, colours: DECO, neon: .55, setbacks: 0, tanks: 0, fire: 0, water: 'south', shore: 'beach', climate: 'tropical', ground: '#46484b', pavement: '#d9cfbb' },
  // boats: towers and deco blocks round a quay with wooden piers and finger jetties out into the water
  marina: { block: [56, 84], street: 11, avenue: 15, every: 3, floors: [3, 10], tall: 22, core: .6, gap: .15, shops: .55, parks: .04, plazas: .06, trees: .6,
    facades: { deco: 3, glass: 3, silver: 1, plaster: 1 }, colours: DECO, neon: .25, setbacks: .3, tanks: 0, fire: 0, water: 'south', shore: 'marina', climate: 'tropical', ground: '#404245', pavement: '#cfc8b8' },
  // the hillside harbour: tall narrow towers packed up a hill from the water (hill: metres the ground climbs from one cross
  // street to the next), shops under nearly all of them, neon, alleys between them, one cross street a night market
  hillside: { block: [34, 50], street: 9, avenue: 12, every: 4, floors: [6, 22], tall: 34, core: .8, gap: .02, shops: .95, parks: .03, plazas: .03, trees: .15,
    facades: { concrete: 3, plaster: 3, dark: 1.5, brick: 1.5, glass: 1 }, setbacks: .15, tanks: .6, fire: .55, neon: .65, water: 'south', hill: 3.4, narrow: [6, 12], alleys: .3, market: 1, ground: '#36373a', pavement: '#9a958c' },
  // the swampy edge: low sheds and yards, cypresses, ponds with reeds
  glades: { block: [60, 92], street: 9, avenue: 13, every: 4, floors: [1, 2], tall: 3, core: .1, gap: .7, shops: .18, parks: .06, plazas: 0, ponds: .3, trees: .9,
    facades: { shed: 3, concrete: 2, plaster: 2 }, setbacks: 0, tanks: .1, fire: 0, climate: 'wetland', ground: '#3f3e3a', pavement: '#a39c8a' },
};
const HOUSE_COLOURS = ['#e8e2d4', '#d9e4ea', '#efe1c4', '#dcd0e2', '#e6d3c8', '#cfdccb', '#f2efe6'];
const CAR_COLOURS = ['#e8e8ea', '#202226', '#8a9096', '#5c6670', '#a42a24', '#22408a', '#2e5e48', '#d8cfc0', '#3c3c44', '#7a1e30', '#c46a20', '#4b7fa8'];
const SHIRTS = ['#d44a3c', '#3d6fb6', '#e8c33a', '#3e9a64', '#ececec', '#2a2a30', '#a05ab8', '#e27a2e', '#6fb7c8', '#c8a07a'];
const PANTS = ['#2a3242', '#3a3a3a', '#5a4a38', '#24324f', '#6a6a70', '#1d1d22'];
const SKIN = ['#f1c9a5', '#d9a47a', '#b9805a', '#8d5a3c', '#6a4028', '#f5d6bc'];

export const LANE = 3.2, KERB = .15;

/* ---------- the layout (plain data, no three.js) ---------- */

const pickWeighted = (R, w) => { let t = 0; for (const k in w) t += w[k]; let x = R() * t; for (const k in w) { x -= w[k]; if (x <= 0) return k; } return Object.keys(w)[0]; };

/**
 * The plan of a city: roads, junctions, blocks, buildings and spots, as plain numbers (no three.js),
 * so a game can draw a map or work out a route without the 3D. blocks: a number or [nx, nz];
 * block: [min, max] size; style: a name in STYLES or your own style object (missing keys from
 * downtown); side: 'right' (drive on the right) or 'left'; centre: [x, z] where the city's middle is (default the
 * origin: several cities side by side make districts of one big city).
 */
export function layout({ seed = 1, blocks = 6, style = 'downtown', side = 'right', centre = null, hand = null, ...over } = {}) {
  const S = { ...STYLES.downtown, ...(typeof style === 'string' ? STYLES[style] || {} : style), ...over };
  const R = rng(seed), noise = makeNoise(seed * 7 + 3), R2 = rng(seed * 31 + 9);   // (R2: what only some styles ask for, so the rest stay as they were)
  // a plan laid out by hand (hand: { x: [block widths west to east], z: [north to south], streets: { x: [road widths], z: [...] },
  // kinds: ['bbp', 'bzb', ...] a row of letters a row of blocks, north first: b buildings, p park, z plaza; floors: [[min, max] or
  // null a block, as kinds] }): the seed fills in the rest
  const [nx, nz] = hand?.x && hand?.z ? [hand.x.length, hand.z.length] : Array.isArray(blocks) ? blocks : [blocks, blocks];
  const widths = n => Array.from({ length: n + 1 }, (_, i) => i % S.every === 0 || i === n ? S.avenue : S.street);
  const wx = hand?.streets?.x?.length === nx + 1 ? hand.streets.x.slice() : widths(nx), wz = hand?.streets?.z?.length === nz + 1 ? hand.streets.z.slice() : widths(nz);
  const sizes = n => Array.from({ length: n }, () => S.block[0] + R() * (S.block[1] - S.block[0]));
  const bx = hand?.x ? hand.x.slice() : sizes(nx), bz = hand?.z ? hand.z.slice() : sizes(nz);
  const lines = (w, b) => { const o = [0]; for (let i = 0; i < b.length; i++) o.push(o[i] + w[i] / 2 + b[i] + w[i + 1] / 2); const mid = o.at(-1) / 2; return o.map(v => v - mid); };
  const [ox, oz] = centre ? [+(centre[0] ?? centre.x) || 0, +(centre[1] ?? centre.z) || 0] : [0, 0];
  const xs = lines(wx, bx).map(v => v + ox), zs = lines(wz, bz).map(v => v + oz);
  const plan = { seed, style: S, side, centre: [ox, oz], nx, nz, xs, zs, wx, wz, blocks: [], buildings: [], nodes: [], edges: [], trees: [], lamps: [], benches: [], spots: { door: [], rooftop: [], corner: [], park: [] } };
  plan.bounds = { x0: xs[0] - wx[0] / 2, x1: xs[nx] + wx[nx] / 2, z0: zs[0] - wz[0] / 2, z1: zs[nz] + wz[nz] / 2 };
  // a hillside: the cross streets (along x) level, each hill metres above the next towards the water (or north, with none
  // there), the streets between them climbing; groundAt(plan, x, z) says how high the ground is anywhere
  if (S.hill > 0) plan.hill = { rise: +S.hill, zs: zs.slice(), wz: wz.slice(), up: sideName(S.water) === 'north' ? 1 : -1 };
  const gy = (x, z) => groundAt(plan, x, z);
  const span = Math.max(plan.bounds.x1 - plan.bounds.x0, plan.bounds.z1 - plan.bounds.z0);
  // the busy middle: tall buildings gather round it (a little off-centre, so cities differ)
  const core = { x: ox + (R() - .5) * span * .25, z: oz + (R() - .5) * span * .25 };
  const coreAt = (x, z) => { const d = Math.hypot(x - core.x, z - core.z) / (span * .55); return Math.max(0, Math.min(1, (1 - d) * (.85 + .3 * noise((x - ox) * .004, (z - oz) * .004)))) ** 1.6 * S.core; };

  // junctions and the roads between them (one directed edge each way)
  for (let i = 0; i <= nx; i++) for (let j = 0; j <= nz; j++) plan.nodes.push({ id: i * (nz + 1) + j, i, j, x: xs[i], z: zs[j], hx: wx[i] / 2, hz: wz[j] / 2, out: [], phase: (i * 3.1 + j * 1.7) % 25 });
  const node = (i, j) => plan.nodes[i * (nz + 1) + j];
  const link = (a, b, width) => {
    for (const [p, q] of [[a, b], [b, a]]) {
      const dx = q.x - p.x, dz = q.z - p.z, len = Math.hypot(dx, dz);
      const e = { id: plan.edges.length, a: p.id, b: q.id, len, dx: dx / len, dz: dz / len, axis: dx ? 'x' : 'z', lanes: width >= 15 ? 2 : 1, width, speed: width >= 15 ? 13 : 10 };
      plan.edges.push(e); p.out.push(e.id);
    }
  };
  for (let i = 0; i <= nx; i++) for (let j = 0; j <= nz; j++) {
    if (i < nx) link(node(i, j), node(i + 1, j), wz[j]);
    if (j < nz) link(node(i, j), node(i, j + 1), wx[i]);
  }
  for (const n of plan.nodes) n.signal = n.out.length >= 3;

  // blocks: parks and plazas here and there, buildings round the edge of the rest
  const sw = S.houses ? 2.6 : 3.2;   // pavement width
  for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) {
    const b = { id: plan.blocks.length, i, j, x0: xs[i] + wx[i] / 2, x1: xs[i + 1] - wx[i + 1] / 2, z0: zs[j] + wz[j] / 2, z1: zs[j + 1] - wz[j + 1] / 2, sw, kind: 'build' };
    const edge = i === 0 || j === 0 || i === nx - 1 || j === nz - 1, r = R(), hk = hand?.kinds?.[j]?.[i];
    if (hk) { b.kind = hk === 'p' ? 'park' : hk === 'z' ? 'plaza' : 'build'; const f = hand.floors?.[j]?.[i]; if (f) b.floors = f; }
    else if (!edge && r < S.parks) b.kind = 'park'; else if (r < S.parks + S.plazas && !S.houses) b.kind = 'plaza';
    else if (S.ponds && !edge && R() < S.ponds) { b.kind = 'pond'; b.pond = pondOf(b); }   // (wetland: a pond in a ring of park)
    plan.blocks.push(b);
  }
  // a city always gets at least one park (people need somewhere to sit)
  if (!hand?.kinds && !plan.blocks.some(b => b.kind === 'park') && plan.blocks.length > 4) { const inner = plan.blocks.filter(b => b.i > 0 && b.j > 0 && b.i < nx - 1 && b.j < nz - 1); (inner.length ? R.pick(inner) : plan.blocks[0]).kind = 'park'; }

  const fNames = Object.keys(S.facades);
  for (const b of plan.blocks) {
    const ix0 = b.x0 + sw, ix1 = b.x1 - sw, iz0 = b.z0 + sw, iz1 = b.z1 - sw, w = ix1 - ix0, d = iz1 - iz0;
    // pavement trees and lamps, along each side, a little in from the kerb
    const sides = [[b.x0 + .9, b.z0 + .9, b.x1 - .9, b.z0 + .9, 0], [b.x1 - .9, b.z0 + .9, b.x1 - .9, b.z1 - .9, 1], [b.x1 - .9, b.z1 - .9, b.x0 + .9, b.z1 - .9, 2], [b.x0 + .9, b.z1 - .9, b.x0 + .9, b.z0 + .9, 3]];
    for (const [x0, z0, x1, z1, k] of sides) {
      const L = Math.hypot(x1 - x0, z1 - z0);
      for (let s = 7; s < L - 7; s += 9 + R() * 5) if (R() < S.trees * (b.kind === 'park' || b.kind === 'pond' ? 1.6 : 1)) plan.trees.push({ x: x0 + (x1 - x0) * s / L, z: z0 + (z1 - z0) * s / L, s: .8 + R() * .5, kind: treeKind(S, R) });
      if ((k + b.i + b.j) % 2 === 0) for (let s = 12; s < L - 6; s += 26) plan.lamps.push({ x: x0 + (x1 - x0) * s / L, z: z0 + (z1 - z0) * s / L, face: [Math.PI / 2, 0, -Math.PI / 2, Math.PI][k] });
    }
    for (const [x, z] of [[b.x0 + sw / 2, b.z0 + sw / 2], [b.x1 - sw / 2, b.z0 + sw / 2], [b.x1 - sw / 2, b.z1 - sw / 2], [b.x0 + sw / 2, b.z1 - sw / 2]]) plan.spots.corner.push({ x, y: KERB, z, block: b.id });
    if (b.kind === 'park') {
      const n = Math.round(w * d / 140);
      for (let k = 0; k < n; k++) plan.trees.push({ x: ix0 + 3 + R() * (w - 6), z: iz0 + 3 + R() * (d - 6), s: .9 + R() * .8, kind: treeKind(S, R, 'park') });
      for (let k = 0; k < 6; k++) plan.spots.park.push({ x: ix0 + 4 + R() * (w - 8), y: KERB, z: iz0 + 4 + R() * (d - 8), block: b.id });
      for (let k = 0; k < 4; k++) plan.benches.push({ x: ix0 + 2 + R() * (w - 4), z: iz0 + 2 + R() * (d - 4), rot: R() * Math.PI });
      continue;
    }
    if (b.kind === 'pond') {   // reeds round the water, a cypress or two at the corners, benches on the grass
      const p = b.pond; plan.reeds ||= [];
      for (const [ax, az, bx, bz] of [[p.x0, p.z0, p.x1, p.z0], [p.x1, p.z0, p.x1, p.z1], [p.x1, p.z1, p.x0, p.z1], [p.x0, p.z1, p.x0, p.z0]]) {
        const L = Math.hypot(bx - ax, bz - az); for (let s = 1 + R() * 2; s < L - 1; s += 1.6 + R() * 2.8) if (R() < .75) plan.reeds.push({ x: ax + (bx - ax) * s / L + (R() - .5) * 1.4, z: az + (bz - az) * s / L + (R() - .5) * 1.4, s: .7 + R() * .6 });
      }
      for (const [x, z] of [[ix0 + 5, iz0 + 5], [ix1 - 5, iz0 + 5], [ix1 - 5, iz1 - 5], [ix0 + 5, iz1 - 5]]) if (R() < .7) plan.trees.push({ x, z, s: .8 + R() * .5, kind: treeKind(S, R, 'park') });
      for (let k = 0; k < 3; k++) { const s = R(), side = R() * 4 | 0, x = side % 2 ? (side === 1 ? ix1 - 1.6 : ix0 + 1.6) : ix0 + 4 + s * (w - 8), z = side % 2 ? iz0 + 4 + s * (d - 8) : (side === 0 ? iz0 + 1.6 : iz1 - 1.6); plan.benches.push({ x, z, rot: side % 2 ? Math.PI / 2 : 0 }); plan.spots.park.push({ x, y: KERB, z, block: b.id }); }
      continue;
    }
    if (b.kind === 'plaza') {
      for (let k = 0; k < 4; k++) plan.benches.push({ x: ix0 + 3 + R() * (w - 6), z: iz0 + 3 + R() * (d - 6), rot: (R() * 4 | 0) * Math.PI / 2 });
      plan.spots.park.push({ x: (ix0 + ix1) / 2, y: KERB, z: (iz0 + iz1) / 2, block: b.id });
      continue;
    }
    // lots round the edge of the block, each facing its street (corners go with the north and south sides)
    const depth = S.houses ? Math.min(24, d / 2) : Math.min(30, d / 2, w / 2), lots = [];
    const split = (len, min, max) => { const out = []; let s = 0; while (len - s > max) { const f = min + R() * (max - min); out.push([s, s + f]); s += f; } if (len - s >= min * .6 || !out.length) out.push([s, len]); else out[out.length - 1][1] = len; return out; };
    const [fmin, fmax] = S.houses ? [15, 21] : S.narrow || [10, 26];
    for (const [a, c] of split(w, fmin, fmax)) { lots.push({ x0: ix0 + a, x1: ix0 + c, z0: iz0, z1: iz0 + depth, face: 0 }); lots.push({ x0: ix0 + a, x1: ix0 + c, z0: iz1 - depth, z1: iz1, face: 2 }); }
    if (d - 2 * depth > fmin * .7) for (const [a, c] of split(d - 2 * depth, fmin, fmax)) { lots.push({ x0: ix1 - depth, x1: ix1, z0: iz0 + depth + a, z1: iz0 + depth + c, face: 1 }); lots.push({ x0: ix0, x1: ix0 + depth, z0: iz0 + depth + a, z1: iz0 + depth + c, face: 3 }); }
    // (alleys: a lot now and then given up to a lane from the pavement through to the block's yard: plan.alleys)
    if (S.alleys) for (const lot of lots) if (R2() < S.alleys) { const along = lot.face % 2 === 0, A = 2.4, a0 = along ? lot.x0 : lot.z0, a1 = along ? lot.x1 : lot.z1;
      if (a1 - a0 < A + 5) continue; const at = R2() < .5 ? a0 : a1 - A;
      (plan.alleys ||= []).push(along ? { x0: at, x1: at + A, z0: lot.z0, z1: lot.z1, face: lot.face, block: b.id } : { x0: lot.x0, x1: lot.x1, z0: at, z1: at + A, face: lot.face, block: b.id });
      if (at === a0) { if (along) lot.x0 += A; else lot.z0 += A; } else if (along) lot.x1 -= A; else lot.z1 -= A; }
    for (const lot of lots) {
      const cx = (lot.x0 + lot.x1) / 2, cz = (lot.z0 + lot.z1) / 2, c = coreAt(cx, cz);
      const g = S.gap * R();
      let { x0, x1, z0, z1 } = lot;
      if (S.houses) {   // set back from the pavement with a garden, gaps either side
        const along = lot.face % 2 === 0, fw = along ? x1 - x0 : z1 - z0, inset = 1.6 + R() * 1.2;
        const keep = Math.min(fw - 2 * inset, 9 + R() * 4), off = (fw - keep) / 2, deep = 7.5 + R() * 3;
        if (along) { x0 += off; x1 = x0 + keep; if (lot.face === 0) { z0 += 4.5; z1 = z0 + deep; } else { z1 -= 4.5; z0 = z1 - deep; } }
        else { z0 += off; z1 = z0 + keep; if (lot.face === 1) { x1 -= 4.5; x0 = x1 - deep; } else { x0 += 4.5; x1 = x0 + deep; } }
      } else { x0 += g; x1 -= g; z0 += g; z1 -= g; }
      if (x1 - x0 < 4 || z1 - z0 < 4) continue;
      let f = S.houses ? 'house' : pickWeighted(R, S.facades);
      const fl = b.floors || S.floors; let floors = Math.round(fl[0] + R() * (fl[1] - fl[0]));
      floors = Math.max(floors, Math.round(floors + (S.tall - floors) * c * (.55 + R() * .45))); if (b.floors) floors = Math.min(floors, b.floors[1]);
      if (floors > 14 && FACADES[f].kind === 'punched' && R() < .65) f = R.pick(fNames.filter(n => FACADES[n].kind === 'curtain')) || f;
      const F = FACADES[f], shops = !S.houses && R() < S.shops, g0 = shops ? 4.6 : 0;
      // (on a hill: its ground floor at the height of the street in front of it, its walls down to the lowest ground under it)
      const nf = [[0, -1], [1, 0], [0, 1], [-1, 0]][lot.face], gh = plan.hill ? gy(nf[0] ? (nf[0] > 0 ? x1 : x0) : (x0 + x1) / 2, nf[1] ? (nf[1] > 0 ? z1 : z0) : (z0 + z1) / 2) : 0, foot = plan.hill ? Math.min(gy(x0, z0), gy(x0, z1)) : 0;
      const top = gh + KERB + g0 + floors * F.floor;
      // tall towers step back as they rise
      const parts = [{ x0, x1, z0, z1, y0: foot + KERB, y1: top }];
      if (top - gh > 55 && R() < S.setbacks) {
        parts[0].y1 = gh + KERB + g0 + Math.round(floors * (.3 + R() * .15)) * F.floor;
        let p = parts[0];
        for (let k = 0; k < 3 && p.y1 < top - 8; k++) {
          const s = Math.min(p.x1 - p.x0, p.z1 - p.z0) * (.1 + R() * .08), y1 = k === 2 ? top : Math.min(top, p.y1 + (top - parts[0].y1) * (.4 + R() * .3));
          p = { x0: p.x0 + s, x1: p.x1 - s, z0: p.z0 + s, z1: p.z1 - s, y0: p.y1, y1: k === 2 || y1 > top - 8 ? top : y1 };
          if (p.x1 - p.x0 < 6 || p.z1 - p.z0 < 6) break;
          parts.push(p);
        }
        parts[parts.length - 1].y1 = top;
      }
      const roofTop = parts.at(-1);
      const bld = { id: plan.buildings.length, block: b.id, facade: f, floors, shops, face: lot.face, x0, x1, z0, z1, h: top, parts, ...(plan.hill ? { gy: gh } : {}),
        colour: S.houses ? R.pick(HOUSE_COLOURS) : FACADES[f].tint && S.colours ? R.pick(S.colours) : null, roof: S.houses ? (R() < .8 ? 'gable' : 'flat') : 'flat', u: R() * 8 | 0, v: R() * 8 | 0, bits: [] };
      // on the roof: water tanks on older blocks, boxes of machinery, a mast on the tallest
      if (!S.houses) {
        const rw = roofTop.x1 - roofTop.x0, rd = roofTop.z1 - roofTop.z0, rx = (roofTop.x0 + roofTop.x1) / 2, rz = (roofTop.z0 + roofTop.z1) / 2;
        if (F.kind === 'punched' && top - gh < 60 && R() < S.tanks) bld.bits.push({ kind: 'tank', x: rx + (R() - .5) * rw * .5, y: top, z: rz + (R() - .5) * rd * .5, s: .8 + R() * .4 });
        for (let k = R() * 3 | 0; k-- > 0;) bld.bits.push({ kind: 'hvac', x: rx + (R() - .5) * rw * .6, y: top, z: rz + (R() - .5) * rd * .6, s: .7 + R() * .8 });
        if (top - gh > 90 && R() < .6) bld.bits.push({ kind: 'mast', x: rx, y: top, z: rz, s: 1 + top / 150 });
        if (F.kind === 'punched' && floors >= 3 && floors <= 9 && R() < S.fire) bld.fire = true;
      }
      if (S.neon && !S.houses && R() < S.neon) bld.neon = R.pick(NEON);   // (neon along its parapet at night)
      plan.buildings.push(bld);
      plan.spots.rooftop.push({ x: (roofTop.x0 + roofTop.x1) / 2, y: top + (bld.roof === 'gable' ? 0 : .05), z: (roofTop.z0 + roofTop.z1) / 2, building: bld.id });
      // the front door, on the pavement in front of the building
      const n = [[0, -1], [1, 0], [0, 1], [-1, 0]][lot.face], fx = n[0] ? (n[0] > 0 ? x1 : x0) : (x0 + x1) / 2, fz = n[1] ? (n[1] > 0 ? z1 : z0) : (z0 + z1) / 2;
      const out = S.houses ? 0 : 1.2, door = { x: fx + n[0] * out, y: gh + KERB, z: fz + n[1] * out, nx: n[0], nz: n[1], building: bld.id };
      if (S.houses) { door.x = n[0] ? (n[0] > 0 ? b.x1 - sw / 2 : b.x0 + sw / 2) : fx; door.z = n[1] ? (n[1] > 0 ? b.z1 - sw / 2 : b.z0 + sw / 2) : fz; }
      bld.door = door; plan.spots.door.push(door); bld.doorway = doorwayOf(bld);
    }
  }
  if (plan.hill) {   // the street's things at the height of the ground they stand on
    for (const t of plan.trees) t.y = gy(t.x, t.z) + KERB;
    for (const l of plan.lamps) l.y = gy(l.x, l.z);
    for (const b of plan.benches) b.y = gy(b.x, b.z);
    for (const k in plan.spots) for (const sp of plan.spots[k]) if (k !== 'rooftop' && k !== 'door') sp.y = gy(sp.x, sp.z) + KERB;
  }
  if (S.market) marketPlan(plan, S, R2);
  if (S.alleys || S.market || plan.hill) roofHops(plan);
  shorePlan(plan, S, R);   // (a quay, a beach or a marina on the side S.water names: city-coast.js)
  return plan;
}

/**
 * How high the ground is at x, z (no kerb): 0 everywhere in a flat city; on a hillside (plan.hill) the cross street's height
 * across its width, and between two cross streets a steady climb from one to the next (what the streets, the pavements, the
 * buildings' ground floors, the people and the cars all stand on).
 */
export function groundAt(plan, x, z) {
  const H = plan.hill; if (!H) return 0;
  const { rise, zs, wz, up } = H, n = zs.length - 1, at = j => rise * (up > 0 ? j : n - j);
  let prev = -Infinity;
  for (let j = 0; j <= n; j++) {
    const lo = zs[j] - wz[j] / 2, hi = zs[j] + wz[j] / 2;
    if (z < lo) return j === 0 ? at(0) : at(j - 1) + (at(j) - at(j - 1)) * Math.max(0, Math.min(1, (z - prev) / (lo - prev)));
    if (z <= hi) return at(j);
    prev = hi;
  }
  return at(n);
}
// A night market down one (or market) of the cross streets, which are level on a hill: stalls along both pavements, each a table
// under a striped awning with a string of bulbs, put on the building behind it (b.stalls: buildBuilding makes them, with their
// awnings in b.covers and their bulbs in b.lit), and the street's name in plan.markets (the edges along it)
function marketPlan(plan, S, R) {
  const rows = []; for (let j = 1; j < plan.zs.length - 1; j++) rows.push(j);
  const pick = rows.sort((a, b) => Math.abs(a - plan.zs.length / 2) - Math.abs(b - plan.zs.length / 2)).slice(0, S.market | 0 || 1);
  plan.markets = [];
  const COL = ['#c8322a', '#2a6aa8', '#e8b82a', '#2e8a4e', '#d86a2a', '#8a3a9a'];
  for (const j of pick) {
    const z = plan.zs[j], half = plan.wz[j] / 2;
    plan.markets.push({ row: j, z, edges: plan.edges.filter(e => e.axis === 'x' && Math.abs(plan.nodes[e.a].z - z) < .1).map(e => e.id) });
    for (const b of plan.buildings) {
      const k = plan.blocks[b.block], face = Math.abs(k.z1 - (z - half)) < .5 && b.face === 2 ? 2 : Math.abs(k.z0 - (z + half)) < .5 && b.face === 0 ? 0 : -1; if (face < 0) continue;
      const kerb = face === 2 ? k.z1 : k.z0, n = face === 2 ? 1 : -1, w = b.x1 - b.x0;
      for (let t = b.x0 + 1.2; t + 2.4 < b.x1 - .6; t += 3.2 + R() * .8) {
        if (R() < .2) continue;
        (b.stalls ||= []).push({ x0: t, x1: t + 2.4, z0: Math.min(kerb - n * .5, kerb - n * 2.3), z1: Math.max(kerb - n * .5, kerb - n * 2.3), y: groundAt(plan, t + 1.2, kerb - n * 1.4) + KERB, n, col: R.pick(COL), goods: R() * 4 | 0 });
      }
      if (w > 0 && b.stalls) plan.stalls = (plan.stalls || 0) + b.stalls.length;
    }
  }
}
// The roofs a runner can cross: two buildings side by side in a block with their roofs within 4 m of each other's height and a
// gap of under 3.2 m between them, the spot on each side of the edge (plan.roofHops: { a, b, from, to, gap, rise })
function roofHops(plan) {
  const out = plan.roofHops = [], by = new Map();
  for (const b of plan.buildings) (by.get(b.block) || by.set(b.block, []).get(b.block)).push(b);
  for (const L of by.values()) for (let i = 0; i < L.length; i++) for (let j = i + 1; j < L.length; j++) {
    const a = L[i].parts.at(-1), c = L[j].parts.at(-1), A = L[i], B = L[j];
    const gx = Math.max(a.x0, c.x0) - Math.min(a.x1, c.x1), gz = Math.max(a.z0, c.z0) - Math.min(a.z1, c.z1);
    if (Math.abs(A.h - B.h) > 4 || Math.max(gx, gz) > 3.2) continue;
    let from, to, gap;
    if (gx > gz) { const z = (Math.max(a.z0, c.z0) + Math.min(a.z1, c.z1)) / 2; if (Math.min(a.z1, c.z1) - Math.max(a.z0, c.z0) < 2) continue; const left = a.x1 <= c.x0 + .01 ? [a, c] : [c, a]; gap = Math.max(0, gx); from = { x: left[0].x1 - .6, z }; to = { x: left[1].x0 + .6, z }; if (left[0] !== a) [from, to] = [to, from]; }
    else { const x = (Math.max(a.x0, c.x0) + Math.min(a.x1, c.x1)) / 2; if (Math.min(a.x1, c.x1) - Math.max(a.x0, c.x0) < 2) continue; const lo = a.z1 <= c.z0 + .01 ? [a, c] : [c, a]; gap = Math.max(0, gz); from = { x, z: lo[0].z1 - .6 }; to = { x, z: lo[1].z0 + .6 }; if (lo[0] !== a) [from, to] = [to, from]; }
    out.push({ a: A.id, b: B.id, from: { ...from, y: A.h + .05 }, to: { ...to, y: B.h + .05 }, gap, rise: B.h - A.h });
  }
}

/**
 * Where a building's own front door is: in the middle of a bay of its street wall, the hole it leaves in the ground
 * storey (gs.city doors), as plain numbers. s: the wall (its face: 0 -z, 1 +x, 2 +z, 3 -x), t0..t1 along it from its
 * first corner (tx, tz: the way along), x, z: the middle of the hole on the wall's face, nx, nz: out of the wall, w, h,
 * y (its sill), glass (a shop's or an office's glass door), shed (a warehouse's wide one), storey (the ground storey's height).
 */
export function doorwayOf(b) {
  const F = FACADES[b.facade], p = b.parts[0], s = b.face, L = s % 2 === 0 ? p.x1 - p.x0 : p.z1 - p.z0;
  const bays = Math.max(1, Math.round(L / (b.shops ? 5 : F.win))), bay = L / bays, storey = b.shops ? 4.6 : F.floor;
  const glass = !!b.shops || F.kind === 'curtain', shed = F.kind === 'shed';
  const w = Math.max(.9, Math.min(bay - .4, shed ? 3 : glass ? 1.8 : 1.15)), h = Math.min(shed ? 3.4 : 2.45, storey - .45);
  const tm = (Math.floor(bays / 2) + .5) * bay;
  // (the wall's first corner and the way along it, as Quads.walls draws them)
  const ax = s === 0 || s === 1 ? p.x1 : p.x0, az = s === 1 || s === 2 ? p.z1 : p.z0, tx = [-1, 0, 1, 0][s], tz = [0, -1, 0, 1][s], [nx, nz] = [[0, -1], [1, 0], [0, 1], [-1, 0]][s];
  return { s, t0: tm - w / 2, t1: tm + w / 2, x: ax + tx * tm, z: az + tz * tm, ax, az, tx, tz, nx, nz, w, h, y: (b.gy || 0) + KERB, glass, shed, storey };
}

/* ---------- textures, made in code once and shared by every city ---------- */

const canvas = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
// (the textures' canvases are painted in memory, not on the chip, so handing them to WebGPU is a copy, not a
// wait on the chip's process: hd3d.js surface())
const CPU = { willReadFrequently: true };
const texOf = (cv, srgb = true) => { const t = new CanvasTexture(cv); t.wrapS = t.wrapT = RepeatWrapping; t.colorSpace = srgb ? SRGBColorSpace : NoColorSpace; t.anisotropy = 4; t.minFilter = LinearMipmapLinearFilter; return t; };
const shade = (hex, k) => { const c = new Color(hex); c.multiplyScalar(k); return '#' + c.getHexString(); };
const mixHex = (a, b, t) => '#' + new Color(a).lerp(new Color(b), t).getHexString();
const TEX = new Map(), MATS = new Map();
const CELLS = 8;   // a facade texture holds 8 x 8 windows; buildings start at different ones so the lit pattern doesn't repeat
const texSize = () => phoneClass() === 'low' ? 256 : 512;

// A facade: colour (with glass and frames), light (lit windows at night) and roughness (glass is smooth).
function facadeTex(name) {
  if (TEX.has(name)) return TEX.get(name);
  pause('Textures');
  const F = FACADES[name], S = texSize(), c = S / CELLS, R = rng(name.length * 977 + name.charCodeAt(0));
  const col = canvas(S, S), em = canvas(S, S), ro = canvas(S, S), g = col.getContext('2d', CPU), e = em.getContext('2d', CPU), r = ro.getContext('2d', CPU);
  e.fillStyle = '#000'; e.fillRect(0, 0, S, S);
  const wallCol = F.kind === 'curtain' ? F.trim : F.wall;
  g.fillStyle = wallCol; g.fillRect(0, 0, S, S); r.fillStyle = '#e6e6e6'; r.fillRect(0, 0, S, S);
  if (F.bricks) { g.globalAlpha = .18; g.fillStyle = shade(F.wall, .6); for (let y = 0; y < S; y += 3) { g.fillRect(0, y, S, 1); for (let x = (y / 3 % 2) * 4; x < S; x += 8) g.fillRect(x, y, 1, 3); } g.globalAlpha = 1; }
  if (F.kind === 'house') { g.globalAlpha = .22; g.fillStyle = '#000'; for (let y = 0; y < S; y += 4) g.fillRect(0, y, S, 1); g.globalAlpha = 1; }
  for (let i = 0; i < 400; i++) { g.globalAlpha = R() * .08; g.fillStyle = R() < .5 ? '#000' : '#fff'; g.fillRect(R() * S, R() * S, 1 + R() * 3, 1 + R() * 3); } g.globalAlpha = 1;
  const warm = F.warm;
  for (let cy = 0; cy < CELLS; cy++) for (let cx = 0; cx < CELLS; cx++) {
    const x = cx * c, y = (CELLS - 1 - cy) * c;   // canvas y runs down; v (floors) runs up
    let wx, wy, ww, wh;
    if (F.kind === 'curtain') { wx = x + c * .04; ww = c * .92; wy = y + c * .04; wh = c * .74; }
    else if (F.kind === 'shed') { wx = x + c * .1; ww = c * .8; wy = y + c * .1; wh = c * .22; if ((cx + cy) % 3 === 1) continue; }
    else if (F.kind === 'house') { if ((cx * 7 + cy * 3) % 5 > 2) continue; wx = x + c * .3; ww = c * .4; wy = y + c * .25; wh = c * .5; }
    else { wx = x + c * .24; ww = c * .52; wy = y + c * .2; wh = c * .58; }
    // the glass reflects a little sky at the top; some windows have blinds down
    const gr = g.createLinearGradient(0, wy, 0, wy + wh); gr.addColorStop(0, shade(F.glass, 1.9)); gr.addColorStop(1, F.glass);
    g.fillStyle = gr; g.fillRect(wx, wy, ww, wh);
    const blind = R() < .3 ? R() * .7 : 0;
    if (blind) { g.fillStyle = mixHex(F.trim || '#ccc', '#d8d0c0', .5); g.globalAlpha = .7; g.fillRect(wx, wy, ww, wh * blind); g.globalAlpha = 1; }
    if (F.kind === 'punched' || F.kind === 'house') { g.fillStyle = F.trim; g.fillRect(wx - c * .04, wy + wh, ww + c * .08, c * .05); g.fillRect(wx - c * .02, wy - c * .04, ww + c * .04, c * .04); g.fillStyle = shade(F.glass, .7); g.fillRect(wx + ww / 2 - .5, wy, 1, wh); }
    if (F.deco) {   // an eyebrow sunshade over each window and its shadow, and three speed lines at each floor
      g.fillStyle = 'rgba(70,60,60,.32)'; g.fillRect(wx - c * .12, wy - c * .06, ww + c * .24, c * .1);
      g.fillStyle = '#ffffff'; g.fillRect(wx - c * .14, wy - c * .13, ww + c * .28, c * .07);
      g.fillStyle = 'rgba(60,70,80,.22)'; for (let k = 0; k < 3; k++) g.fillRect(x, y + c * (.93 + k * .025), c, Math.max(1, c * .01));
    }
    r.fillStyle = '#1e1e1e'; r.fillRect(wx, wy, ww, wh);
    if (R() < F.lit) {
      const lw = mixHex('#cfe0ff', '#ffc77a', Math.min(1, warm + (R() - .5) * .4)), k = .45 + R() * .55;
      e.fillStyle = shade(lw, k); e.fillRect(wx, wy + wh * blind, ww, wh * (1 - blind));
      if (blind) { e.fillStyle = shade(lw, k * .4); e.fillRect(wx, wy, ww, wh * blind); }
    }
  }
  if (F.kind === 'curtain') { g.fillStyle = shade(F.trim, .8); for (let i = 0; i < CELLS; i++) g.fillRect(0, i * c + c * .78, S, c * .26); }
  const t = { map: texOf(col), light: texOf(em), rough: texOf(ro, false) };
  TEX.set(name, t); built(); return t;
}
// Shop fronts: big lit windows under a sign band, one bay every 5 m.
function shopTex() {
  if (TEX.has('shop')) return TEX.get('shop');
  pause('Textures');
  const S = texSize(), h = S / 4, bays = 4, c = S / bays, R = rng(4242);
  const col = canvas(S, h), em = canvas(S, h), ro = canvas(S, h), g = col.getContext('2d', CPU), e = em.getContext('2d', CPU), r = ro.getContext('2d', CPU);
  g.fillStyle = '#2c2a28'; g.fillRect(0, 0, S, h); e.fillStyle = '#000'; e.fillRect(0, 0, S, h); r.fillStyle = '#d0d0d0'; r.fillRect(0, 0, S, h);
  const signs = ['#c8322a', '#1f6aa8', '#2e8a4a', '#d8a020', '#7a3a9a', '#e06a2a', '#20a0a0', '#e8e0d0'];
  for (let i = 0; i < bays; i++) {
    const x = i * c, sc = R.pick(signs);
    g.fillStyle = sc; g.fillRect(x + c * .03, h * .06, c * .94, h * .2);
    e.fillStyle = shade(sc, .8); e.fillRect(x + c * .03, h * .06, c * .94, h * .2);
    g.fillStyle = '#fff'; g.globalAlpha = .85; for (let k = 0; k < 5; k++) g.fillRect(x + c * (.2 + k * .12), h * .12, c * .08, h * .08); g.globalAlpha = 1;
    const gr = g.createLinearGradient(0, h * .32, 0, h); gr.addColorStop(0, '#5a6a78'); gr.addColorStop(1, '#1a2026');
    g.fillStyle = gr; g.fillRect(x + c * .06, h * .32, c * .88, h * .66);
    g.fillStyle = '#121212'; g.fillRect(x + c * .5 - 1, h * .32, 2, h * .66);
    r.fillStyle = '#202020'; r.fillRect(x + c * .06, h * .32, c * .88, h * .66);
    e.fillStyle = mixHex('#ffd9a0', '#fff4e0', R()); e.globalAlpha = .55 + R() * .4; e.fillRect(x + c * .06, h * .32, c * .88, h * .66); e.globalAlpha = 1;
  }
  const t = { map: texOf(col), light: texOf(em), rough: texOf(ro, false) };
  TEX.set('shop', t); built(); return t;
}
// Tiling ground textures: asphalt, paving slabs, grass, gravel roofs, roof tiles.
export function groundTex(kind, base) {
  const key = kind + base; if (TEX.has(key)) return TEX.get(key);
  pause('Textures');
  const S = 256, cv = canvas(S, S), g = cv.getContext('2d', CPU), R = rng(kind.length * 31 + 7);
  g.fillStyle = base; g.fillRect(0, 0, S, S);
  const dots = (n, col, a, size) => { for (let i = 0; i < n; i++) { g.globalAlpha = R() * a; g.fillStyle = col; g.fillRect(R() * S, R() * S, R() * size + .5, R() * size + .5); } g.globalAlpha = 1; };
  if (kind === 'asphalt') { dots(3000, '#000', .35, 2); dots(1500, '#fff', .12, 1.5); g.globalAlpha = .12; g.fillStyle = '#000'; for (let i = 0; i < 6; i++) { g.beginPath(); g.ellipse(R() * S, R() * S, 10 + R() * 30, 6 + R() * 18, R() * 3, 0, 7); g.fill(); } g.globalAlpha = 1; }
  else if (kind === 'paving') { dots(1200, '#000', .15, 2); g.fillStyle = shade(base, .72); for (let i = 0; i <= S; i += S / 4) { g.fillRect(i - 1, 0, 2, S); g.fillRect(0, i - 1, S, 2); } }
  else if (kind === 'grass') { for (let i = 0; i < 5000; i++) { g.globalAlpha = .25; g.fillStyle = R() < .5 ? shade(base, .7 + R() * .2) : shade(base, 1.15 + R() * .2); g.fillRect(R() * S, R() * S, 1, 2 + R() * 3); } g.globalAlpha = 1; }
  else if (kind === 'gravel') dots(5000, R() < .5 ? '#000' : '#fff', .25, 2);
  else if (kind === 'sand') { dots(6000, shade(base, .8), .5, 1.5); dots(3000, '#fff', .3, 1); g.globalAlpha = .08; g.fillStyle = shade(base, .85); for (let i = 0; i < 9; i++) { g.beginPath(); g.ellipse(R() * S, R() * S, 20 + R() * 40, 4 + R() * 6, R() * .4, 0, 7); g.fill(); } g.globalAlpha = 1; }
  else if (kind === 'tiles') { g.fillStyle = shade(base, .7); for (let y = 0; y < S; y += 16) { g.fillRect(0, y, S, 2); for (let x = (y / 16 % 2) * 12; x < S; x += 24) g.fillRect(x, y, 2, 16); } dots(800, '#000', .15, 2); }
  const t = texOf(cv); TEX.set(key, t); built(); return t;
}
// a speck for compiling materials up front (the attributes chunk meshes have: position, normal, uv, colour)
let warmGeo = null;
const WARM_GEO = () => warmGeo ||= (() => { const q = new Quads(true); q.box(0, 0, 0, .01, .01, .01, { r: 1, g: 1, b: 1 }, 1); return q.geometry(); })();
// the material a chunk mesh of kind k uses (k: 'f:<facade>', 'shop', 'roof', 'tiles', 'plain', 'metal', 'pave', 'plaza', 'grass')
const chunkMat = (k, S) => k.startsWith('f:') ? facadeMat(k.slice(2)) : k === 'shop' ? shopMat() : k === 'signs' ? signsMat() : k === 'streetsigns' ? streetSignsMat() : k === 'roof' ? roofMat() : k === 'tiles' ? tileMat() : k === 'plain' ? plainMat() : k === 'metal' ? metalMat()
  : k === 'pave' ? pavingMat(S.pavement) : k === 'plaza' ? pavingMat(shade(S.pavement, .85)) : k === 'neon' ? neonMat() : k === 'sand' ? sandMat() : grassMat(climateOf(S).grass);
function mat(key, make) { if (!MATS.has(key)) MATS.set(key, make()); return MATS.get(key); }
/**
 * Hidden specks of every material the plans' blocks can be built with, for a big city of districts (gs.city Metro): put in
 * the scene with the first district, the view builds their shaders with the rest before play, so a district made later in
 * the round (a step at a time as the player comes near, or at once by Metro.switchTo) builds none.
 */
export function cityWarmers(plans, { dress = true, walls = true, street = dress } = {}) {
  const g = new Group(), seen = new Set(); g.name = 'city shaders';
  const add = m => { const w = new Mesh(WARM_GEO(), m); w.castShadow = w.receiveShadow = true; w.visible = false; w.frustumCulled = false; g.add(w); };
  for (const P of plans) {
    const kinds = new Set(['pave', 'plaza', 'grass', 'plain', 'metal', 'roof', 'tiles', 'shop', ...(dress ? ['signs'] : []), ...(dress && street ? ['streetsigns'] : [])]); for (const b of P.buildings) kinds.add('f:' + b.facade);
    for (const k of kinds) { const m = chunkMat(k, P.style); if (!seen.has(m)) { seen.add(m); add(m); } }
  }
  if (walls) add(wallMat());
  return g;
}
// the rooms behind each kind of facade (city-rooms.js): where the window is in a cell of the facade picture (as facadeTex
// paints it), how deep its hole and its rooms are, how much of a room shows through the glass
const ROOM_KINDS = {
  punched: { win: [.24, .22, .76, .8], reveal: .22, depth: 4.6, see: .85, frame: .035 },
  curtain: { win: [.04, .22, .96, .96], reveal: .05, depth: 7.5, see: .5, frame: .018 },
  house: { win: [.3, .25, .7, .75], reveal: .14, depth: 4, see: .85, frame: .04 },
  shed: { win: [.1, .68, .9, .9], reveal: .1, depth: 9, see: .6, frame: .02 },
};
// (the wall's skin, city-skin.js: what it is made of at a centimetre a pixel, a picture for every few bays, in place of the
// facade picture's colour and roughness; the facade picture keeps which windows are lit. None on low phones.)
const facadeMat = name => mat('f:' + name, () => { const T = facadeTex(name), F = FACADES[name], K = ROOM_KINDS[F.kind];
  const sk = facadeSkin(name, F, K.win, CELLS), rep = sk ? CELLS / sk.cells : 1, S = sk ? sk.set.repeat(rep, rep) : null;
  const m = new MeshStandardMaterial({ map: S ? S.map : T.map, normalMap: S ? S.normal : null, emissiveMap: T.light, emissive: new Color('#ffffff'), emissiveIntensity: 0, roughnessMap: S ? S.rough : T.rough, roughness: 1, metalness: F.metal || .05, vertexColors: name === 'house' || !!F.tint });
  return rooms(m, { ...K, kind: F.kind, trim: F.kind === 'curtain' ? F.trim : shade(F.trim, .9), glass: shade(F.glass, .45), metal: F.kind === 'curtain' ? (F.metal || .5) * .6 : .05, rep }); });
const shopMat = () => mat('shop', () => { const T = shopTex(), m = new MeshStandardMaterial({ map: T.map, emissiveMap: T.light, emissive: new Color('#ffffff'), emissiveIntensity: .25, roughnessMap: T.rough, roughness: 1, metalness: .1 });
  return rooms(m, { win: [.06, .02, .94, .68], cells: [4, 1], reveal: .12, depth: 5.5, kind: 'shop', see: 1, frame: .012, trim: '#26282a', glass: '#080a0c', metal: .05 }); });
const plainMat = () => mat('plain', () => new MeshStandardMaterial({ color: '#ffffff', vertexColors: true, roughness: .85, metalness: 0 }));
// shop signs and street names, all cut from one picture (city-dress.js); shop signs glow at night
const signsMat = (names = null) => mat(names ? 'signs:' + names.join('|') : 'signs', () => { const A = signAtlas(names || undefined); return new MeshStandardMaterial({ map: A.map, emissiveMap: A.light, emissive: new Color('#ffffff'), emissiveIntensity: .15, roughness: .5, metalness: 0 }); });
// the signs over the street (city-street.js): blade signs, box signs, boards and billboards, all cut from one picture, lit at night
const streetSignsMat = () => mat('streetsigns', () => { const A = streetSigns(); return new MeshStandardMaterial({ map: A.map, emissiveMap: A.light, emissive: new Color('#ffffff'), emissiveIntensity: .12, roughness: .45, metalness: 0 }); });
// what is strung over the street and glows at night (bulbs, paper lanterns: each copy its own colour), as the neon
const hangMat = () => mat('hang', () => new MeshBasicMaterial({ color: '#ffffff', vertexColors: true, toneMapped: false }));
const metalMat = () => mat('metal', () => new MeshStandardMaterial({ color: '#2a2c2e', roughness: .55, metalness: .7 }));
const roofMat = () => mat('roof', () => new MeshStandardMaterial({ map: groundTex('gravel', '#66625c'), roughness: .95 }));
const tileMat = () => mat('tiles', () => new MeshStandardMaterial({ map: groundTex('tiles', '#8a4a3a'), roughness: .8, vertexColors: true }));
const pavingMat = col => mat('pave' + col, () => new MeshStandardMaterial({ map: groundTex('paving', col), roughness: .9 }));
const grassMat = (col = '#4f7a3a') => mat('grass' + (col === '#4f7a3a' ? '' : col), () => new MeshStandardMaterial({ map: groundTex('grass', col), roughness: 1 }));
const sandMat = () => mat('sand', () => new MeshStandardMaterial({ map: groundTex('sand', SAND_COLOUR), roughness: .95, vertexColors: true }));
// neon tubes: their own colour, unlit, dim by day and over-bright at night (the bloom makes them glow)
const neonMat = () => mat('neon', () => new MeshBasicMaterial({ color: '#ffffff', vertexColors: true, toneMapped: false }));
// a lit city's light in the night sky over it (sky.js fromCity): the colour the haze and clouds glow, how strong (0..1), how much
// it adds to the fill light, and the warm bounce off the lit streets from below
const CITY_GLOW = { colour: '#a8754e', amount: 1, fill: .55, ground: '#7a5636' };
/** Most of a frame's time a city spends making the chunks coming into view (they are made a piece at a time: City.chunkSteps). */
export const BUILD_MS = 2;
const WAIT = Symbol('waiting on a worker');
export const asphaltMat = col => mat('asph' + col, () => new MeshStandardMaterial({ map: groundTex('asphalt', col), roughness: .85 }));
export const paintMat = () => mat('paint', () => new MeshStandardMaterial({ vertexColors: true, roughness: .6, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
const waterMat = () => mat('water', () => new MeshStandardMaterial({ color: '#1b3a4c', roughness: .06, metalness: .2 }));

/* ---------- geometry made from many quads, one buffer per material ---------- */
const UV4 = [0, 0, 1, 0, 1, 1, 0, 1];

// A list of numbers that grows as it is pushed to, held in a typed array all along (a city chunk's mesh is tens of thousands
// of points: made into a plain list and then copied into a Float32Array, the copy alone took 6 ms a mesh on the build machine)
class Grow {
  constructor(T = Float32Array, n = 768) { this.T = T; this.a = new T(n); this.length = 0; }
  push() {
    const k = arguments.length, l = this.length; let a = this.a;
    if (l + k > a.length) { const b = new this.T(Math.max(a.length * 2, l + k)); b.set(a.subarray(0, l)); this.a = a = b; }
    for (let i = 0; i < k; i++) a[l + i] = arguments[i];
    return this.length = l + k;
  }
  /** Its numbers in an array of their own, exactly as long as the list (as T, or another typed array kind). */
  out(T = this.T) { const v = this.a.subarray(0, this.length); return T === this.T ? v.slice() : new T(v); }
}

export class Quads {
  // rooms: every quad also says which rooms are behind it (gsRoom: bay width and storey height in metres, the
  // building's seed, 1 where a facade's windows open into rooms: city-rooms.js); room() sets it for the quads after
  constructor(rooms = false) { this.p = new Grow(); this.n = new Grow(); this.u = new Grow(); this.c = new Grow(); this.i = new Grow(Uint32Array); this.r = rooms ? new Grow() : null; this.rm = [0, 0, 0, 0]; }
  room(w = 0, h = 0, seed = 0, on = 0) { this.rm = [w, h, Math.round(seed * 8) / 8, on]; return this; }   // (the seed in eighths: the rooms' shaders round it back, city-rooms.js)
  // a, b, c, d: corners in order round the face (counter-clockwise seen from the front)
  quad(a, b, c, d, uv, col = null) { this.q12(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2], d[0], d[1], d[2], uv, col); }
  // the same from twelve numbers (a city is tens of thousands of these, made while the game plays: no lists made on the way)
  q12(ax, ay, az, bx, by, bz, cx, cy, cz, dx, dy, dz, uv = UV4, col = null) {
    const k = this.p.length / 3;
    const ux = bx - ax, uy = by - ay, uz = bz - az, vx = dx - ax, vy = dy - ay, vz = dz - az;
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx; const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
    this.p.push(ax, ay, az, bx, by, bz, cx, cy, cz, dx, dy, dz); this.n.push(nx, ny, nz, nx, ny, nz, nx, ny, nz, nx, ny, nz);
    if (this.r) { const m = this.rm, m0 = m[0], m1 = m[1], m2 = m[2], m3 = m[3]; this.r.push(m0, m1, m2, m3, m0, m1, m2, m3, m0, m1, m2, m3, m0, m1, m2, m3); }
    if (uv.length === 8) this.u.push(uv[0], uv[1], uv[2], uv[3], uv[4], uv[5], uv[6], uv[7]); else this.u.push(...uv);
    if (col) { const r = col.r, g = col.g, b = col.b; this.c.push(r, g, b, r, g, b, r, g, b, r, g, b); }
    this.i.push(k, k + 1, k + 2, k, k + 2, k + 3);
  }
  tri(a, b, c, uv = [0, 0, 1, 0, .5, 1], col = null) {
    const k = this.p.length / 3, ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx; const l = Math.hypot(nx, ny, nz) || 1;
    for (const q of [a, b, c]) { this.p.push(...q); this.n.push(nx / l, ny / l, nz / l); }
    if (this.r) for (let j = 0; j < 3; j++) this.r.push(...this.rm);
    this.u.push(...uv); if (col) for (let j = 0; j < 3; j++) this.c.push(col.r, col.g, col.b);
    this.i.push(k, k + 1, k + 2);
  }
  // the four walls of a box from y0 to y1; uvOf(side, length, y0, y1) gives the uvs of each wall
  // (hole: a doorway, doorwayOf(), left open in its wall: the facade picture runs on round it)
  walls(x0, z0, x1, z1, y0, y1, uvOf, col = null, hole = null) {
    for (let s = 0; s < 4; s++) {
      const ax = s === 0 || s === 1 ? x1 : x0, az = s === 1 || s === 2 ? z1 : z0, bx = s === 1 || s === 2 ? x1 : x0, bz = s === 2 || s === 3 ? z1 : z0;
      const uv = uvOf ? uvOf(s, Math.hypot(bx - ax, bz - az), y0, y1) : undefined;
      if (hole && hole.s === s && hole.y < y1 && hole.y + hole.h > y0) this.holed(ax, az, bx, bz, y0, y1, uv, col, hole);
      else this.q12(ax, y0, az, bx, y0, bz, bx, y1, bz, ax, y1, az, uv, col);
    }
  }
  // one wall from a to b with a hole from t0 to t1 along it, from h.y up h.h: the pieces round it, their uvs cut from the whole wall's
  holed(ax, az, bx, bz, y0, y1, uv = UV4, col, h) {
    const L = Math.hypot(bx - ax, bz - az), tx = (bx - ax) / L, tz = (bz - az) / L, lo = Math.max(y0, h.y), hi = Math.min(y1, h.y + h.h);
    const U = t => uv[0] + (uv[2] - uv[0]) * t / L, V = y => uv[1] + (uv[5] - uv[1]) * (y - y0) / (y1 - y0);
    const piece = (t0, t1, ya, yb) => { if (t1 - t0 < 1e-4 || yb - ya < 1e-4) return; this.q12(ax + tx * t0, ya, az + tz * t0, ax + tx * t1, ya, az + tz * t1, ax + tx * t1, yb, az + tz * t1, ax + tx * t0, yb, az + tz * t0, [U(t0), V(ya), U(t1), V(ya), U(t1), V(yb), U(t0), V(yb)], col); };
    piece(0, h.t0, y0, y1); piece(h.t1, L, y0, y1); piece(h.t0, h.t1, hi, y1); piece(h.t0, h.t1, y0, lo);
  }
  top(x0, z0, x1, z1, y, uvScale = 0, col = null) {
    const s = uvScale; this.q12(x0, y, z1, x1, y, z1, x1, y, z0, x0, y, z0, s ? [x0 / s, -z1 / s, x1 / s, -z1 / s, x1 / s, -z0 / s, x0 / s, -z0 / s] : undefined, col);
  }
  // a downward face (an overhang's underside)
  under(x0, z0, x1, z1, y, col = null) { this.q12(x0, y, z0, x1, y, z0, x1, y, z1, x0, y, z1, undefined, col); }
  // a box with its underside too (for things hung on walls)
  slab(x0, y0, z0, x1, y1, z1, col = null, under = true) { this.box(x0, y0, z0, x1, y1, z1, col); if (under) this.under(x0, z0, x1, z1, y0, col); }
  box(x0, y0, z0, x1, y1, z1, col = null, uvScale = 0) { this.walls(x0, z0, x1, z1, y0, y1, uvScale ? (s, L, a, b) => [0, a / uvScale, L / uvScale, a / uvScale, L / uvScale, b / uvScale, 0, b / uvScale] : null, col); this.top(x0, z0, x1, z1, y1, uvScale, col); }
  get empty() { return !this.i.length; }
  geometry(slimmed = true) {
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(this.p.out(), 3));
    g.setAttribute('normal', new BufferAttribute(this.n.out(), 3));
    g.setAttribute('uv', new BufferAttribute(this.u.out(), 2));
    if (this.c.length) g.setAttribute('color', new BufferAttribute(this.c.out(), 3));
    if (this.r) g.setAttribute('gsRoom', new BufferAttribute(this.r.out(), 4));
    const n = this.p.length / 3; g.setIndex(new BufferAttribute(this.i.out(n > 65535 ? Uint32Array : Uint16Array), 1));
    g.computeBoundingSphere(); g.computeBoundingBox();
    return slimmed ? slim(g) : g;   // (a big one: its normals and colours in fewer bytes, slim.js)
  }
}
const C = hex => new Color(hex);
// the four strips of rect o round the hole h inside it: fn(x0, z0, x1, z1) for each
function ring(o, h, fn) { fn(o.x0, o.z0, o.x1, h.z0); fn(o.x0, h.z1, o.x1, o.z1); fn(o.x0, h.z0, h.x0, h.z1); fn(h.x1, h.z0, o.x1, h.z1); }
// the asphalt under a hillside city: a sheet over x0..x1, z0..z1 bent along z to the ground's height (a row of points at each
// cross street's edges, where the climb starts and stops), its uvs 0..1 over the whole as a PlaneGeometry's
function hillGround(P, x0, z0, x1, z1) {
  const zc = [z0, z1]; for (let j = 0; j < P.hill.zs.length; j++) for (const o of [-1, 1]) { const z = P.hill.zs[j] + o * P.hill.wz[j] / 2; if (z > z0 && z < z1) zc.push(z); }
  zc.sort((a, b) => a - b); const n = zc.length, pos = new Float32Array(n * 2 * 3), uv = new Float32Array(n * 2 * 2), idx = [];
  zc.forEach((z, i) => { const y = groundAt(P, 0, z), v = 1 - (z - z0) / (z1 - z0); pos.set([x0, y, z, x1, y, z], i * 6); uv.set([0, v, 1, v], i * 4); if (i) idx.push(i * 2 - 2, i * 2, i * 2 - 1, i * 2 - 1, i * 2, i * 2 + 1); });
  const g = new BufferGeometry(); g.setAttribute('position', new BufferAttribute(pos, 3)); g.setAttribute('uv', new BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals(); return g;
}
// a box whose top slopes along z (from ya at z0 to yb at z1) down to y0: a block's pavement on a hill (Quads.quad faces)
function slopedBox(q, x0, z0, x1, z1, ya, yb, y0) {
  const u = (x1 - x0) / 4, w = (z1 - z0) / 4;
  q.quad([x0, ya, z0], [x0, yb, z1], [x1, yb, z1], [x1, ya, z0], [0, 0, 0, w, u, w, u, 0]);   // the top
  q.quad([x0, y0, z0], [x0, ya, z0], [x1, ya, z0], [x1, y0, z0], [0, 0, 0, 1, u, 1, u, 0]); q.quad([x1, y0, z1], [x1, yb, z1], [x0, yb, z1], [x0, y0, z1], [0, 0, 0, 1, u, 1, u, 0]);
  q.quad([x0, y0, z1], [x0, yb, z1], [x0, ya, z0], [x0, y0, z0], [0, 0, 0, 1, w, 1, w, 0]); q.quad([x1, y0, z0], [x1, ya, z0], [x1, yb, z1], [x1, y0, z1], [0, 0, 0, 1, w, 1, w, 0]);
}

// a flat thing on a hillside's ground (road paint, a drain): like Quads.top, y above the ground, cut where the climb bends
function hillTop(q, P, x0, z0, x1, z1, y, col) {
  const zc = [z0, z1]; for (let j = 0; j < P.hill.zs.length; j++) for (const o of [-1, 1]) { const z = P.hill.zs[j] + o * P.hill.wz[j] / 2; if (z > z0 && z < z1) zc.push(z); }
  zc.sort((a, b) => a - b);
  for (let i = 1; i < zc.length; i++) { const za = zc[i - 1], zb = zc[i], ya = groundAt(P, 0, za) + y, yb = groundAt(P, 0, zb) + y; q.quad([x0, yb, zb], [x1, yb, zb], [x1, ya, za], [x0, ya, za], undefined, col); }
}

// One building into the chunk's buffers (by material). d: the detail buffers (shops' awnings,
// cornices, fire escapes), hidden far away.
export function buildBuilding(b, Q, D, { rooms = true, dress = false, doors = false, wares = false, street = false, style = 'downtown', busy = 1 } = {}) {   // (exported for the kit tests)
  const F = FACADES[b.facade], fq = Q('f:' + b.facade), g0 = b.shops ? 4.6 : 0, gy = b.gy || 0, base = gy + KERB + g0, hole = doors ? b.doorway : null;
  const tint = b.colour ? C(b.colour) : null, seed = b.id * 1.618 % 97;
  // what this building lights at night (b.lit: lamp spots for its neon and its signs, City.signLights) and what it keeps the rain
  // off besides its own walls (b.covers: its awnings, as boxes, for City.ray and so the weather's cover)
  const lit = b.lit = [], covers = b.covers = [];
  const facadeUV = (part, s, L, y0, y1) => {
    const n = Math.max(1, Math.round(L / F.win)), u0 = (b.u + s * 3) / CELLS, v0 = b.v / CELLS;
    fq.room(L / n, F.floor, seed + s * 13, rooms ? 1 : 0);   // (the rooms behind this wall: its bay width, storey height, seed)
    return [u0, v0 + (y0 - base) / F.floor / CELLS, u0 + n / CELLS, v0 + (y0 - base) / F.floor / CELLS, u0 + n / CELLS, v0 + (y1 - base) / F.floor / CELLS, u0, v0 + (y1 - base) / F.floor / CELLS];
  };
  b.parts.forEach((p, k) => {
    const y0 = k === 0 ? base : p.y0;
    fq.walls(p.x0, p.z0, p.x1, p.z1, y0, p.y1, (s, L, a, c) => facadeUV(p, s, L, a, c), tint, k === 0 ? hole : null);
    if (k > 0) Q('roof').top(b.parts[k - 1].x0, b.parts[k - 1].z0, b.parts[k - 1].x1, b.parts[k - 1].z1, p.y0 + .02, 6);   // the ledge each step leaves
  });
  const p0 = b.parts[0], top = b.parts.at(-1);
  if (b.neon) {   // neon tubes round the parapet, and over the shop fronts (lit at night: City.applyNight)
    const nq = Q('neon'), col = C(b.neon), o = .07;
    nq.walls(top.x0 - o, top.z0 - o, top.x1 + o, top.z1 + o, top.y1 - .62, top.y1 - .5, null, col);
    if (b.shops) nq.walls(p0.x0 - o, p0.z0 - o, p0.x1 + o, p0.z1 + o, base + .25, base + .33, null, col);
    // each side's tube a light along it (a tube light: a long highlight on the wet road under it), the shop band's nearer and brighter
    const tubes = (p, y, reach, i) => { const X0 = p.x0 - o - .05, Z0 = p.z0 - o - .05, X1 = p.x1 + o + .05, Z1 = p.z1 + o + .05;
      for (const [ax, az, bx, bz] of [[X0, Z0, X1, Z0], [X1, Z0, X1, Z1], [X1, Z1, X0, Z1], [X0, Z1, X0, Z0]]) lit.push({ x: ax, y, z: az, tube: [bx, y, bz], col: b.neon, i: 0, k: i, reach, kind: 'neon' }); };
    tubes(top, top.y1 - .56, 9, 1); if (b.shops) tubes(p0, base + .29, 6, 1.4);
  }
  if (b.shops) {
    const sq = Q('shop'), u = (b.u % 4) / 4;
    sq.walls(p0.x0, p0.z0, p0.x1, p0.z1, gy + KERB, base, (s, L) => { const n = Math.max(1, Math.round(L / 5)); sq.room(L / n, g0, seed + s * 7 + 50, rooms ? 1 : 0); return [u, 0, u + n / 4, 0, u + n / 4, 1, u, 1]; }, null, hole);
    // awnings over some shop fronts on the street side
    const R = rng(b.id * 131 + 5), dq = D('plain'), n = [[0, -1], [1, 0], [0, 1], [-1, 0]][b.face];
    const along = b.face % 2 === 0, len = along ? p0.x1 - p0.x0 : p0.z1 - p0.z0, bays = Math.max(1, Math.round(len / 5)), bw = len / bays;
    for (let i = 0; i < bays; i++) {
      if (R() > .45) continue;
      const col = C(R.pick(['#a83228', '#2a5a8a', '#2e6a44', '#c89a2a', '#5a3a6a', '#d8d0c0'])), a = (along ? p0.x0 : p0.z0) + i * bw + .3, c = a + bw - .6;
      const fx = n[0] ? (n[0] > 0 ? p0.x1 : p0.x0) : 0, fz = n[1] ? (n[1] > 0 ? p0.z1 : p0.z0) : 0, y1 = dress ? base - 1.12 : base - .3, y0 = y1 - 1, out = 1.4;   // (under the fascia when it has one)
      const P = (t, o, y) => along ? [t, y, fz + n[1] * o] : [fx + n[0] * o, y, t];
      const [q0, q1] = (b.face === 0 || b.face === 1) ? [c, a] : [a, c];
      dq.quad(P(q0, 0, y1), P(q1, 0, y1), P(q1, out, y0), P(q0, out, y0), undefined, col);
      dq.quad(P(q1, 0, y1), P(q0, 0, y1), P(q0, out, y0), P(q1, out, y0), undefined, col);   // and its underside
      const [ax, , az] = P(q0, 0, y1), [bx, , bz] = P(q1, out, y0);
      covers.push({ x0: Math.min(ax, bx), x1: Math.max(ax, bx), y0, y1, z0: Math.min(az, bz), z1: Math.max(az, bz), awning: true });
    }
    if (dress) dressShops(b, D, base, g0, lit);
  }
  // on a hill: its walls on down to the lowest ground under it (a plinth of plain wall where the street falls away)
  if (p0.y0 < gy + KERB - .05) Q('plain').walls(p0.x0, p0.z0, p0.x1, p0.z1, p0.y0 - .3, gy + KERB, null, tint ? tint.clone().multiplyScalar(.7) : C('#77736c'));
  // a night market's stalls in front of it: a table of goods under a striped awning, a string of bulbs along its front
  if (b.stalls) for (const st of b.stalls) {
    const pq = D('plain'), col = C(st.col), y = st.y, fx = st.n > 0 ? st.z0 : st.z1, bx = st.n > 0 ? st.z1 : st.z0;   // (fx: the side towards the building)
    pq.slab(st.x0 + .1, y, Math.min(st.z0, st.z1) + .15, st.x1 - .1, y + .85, Math.max(st.z0, st.z1) - .15, C('#5a4632'));
    // (with wares, city-wares.js: four low crates the generator's things are set out on; else four heaps of goods)
    if (wares) for (let g = 0; g < 4; g++) { const gx = st.x0 + .3 + g * .5; pq.slab(gx, y + .85, Math.min(st.z0, st.z1) + .3, gx + .38, y + WARE_TRAY, Math.max(st.z0, st.z1) - .3, C(['#6a5038', '#5a4430', '#73583c', '#624a34'][(st.goods + g) % 4])); }
    else for (let g = 0; g < 4; g++) { const gx = st.x0 + .3 + g * .5; pq.slab(gx, y + .85, Math.min(st.z0, st.z1) + .3, gx + .38, y + 1.05 + ((st.goods + g) % 3) * .08, Math.max(st.z0, st.z1) - .3, C(['#d8a030', '#c84a2a', '#5a9a3a', '#e8d8b0'][(st.goods + g) % 4])); }
    for (const x of [st.x0 + .05, st.x1 - .1]) for (const z of [st.z0, st.z1]) pq.slab(x, y, Math.min(z, z + .05), x + .05, y + 2.3, Math.max(z, z + .05), C('#3a3a3c'));
    const y1 = y + 2.5, y0 = y + 2.15, stripe = C('#f0ece0');
    for (let k = 0; k < 6; k++) { const a = st.x0 + (st.x1 - st.x0) * k / 6, c = st.x0 + (st.x1 - st.x0) * (k + 1) / 6, cc = k % 2 ? stripe : col;
      pq.quad([c, y1, fx], [a, y1, fx], [a, y0, bx], [c, y0, bx], undefined, cc); pq.quad([a, y1, fx], [c, y1, fx], [c, y0, bx], [a, y0, bx], undefined, cc); }
    covers.push({ x0: st.x0, x1: st.x1, y0, y1, z0: Math.min(st.z0, st.z1), z1: Math.max(st.z0, st.z1), awning: true, stall: true });
    lit.push({ x: st.x0 + .1, y: y0 - .05, z: bx, tube: [st.x1 - .1, y0 - .05, bx], col: '#ffd890', i: 0, k: .55, reach: 4, kind: 'bulbs' });
  }
  // the roof: flat (gravel) or a pitched roof of tiles over the house
  if (b.roof === 'gable') {
    const tq = Q('tiles'), pq = Q('plain'), o = .45, w = top.x1 - top.x0, d = top.z1 - top.z0, y = top.y1, col = C(b.colour || '#ddd'), rc = C(['#ffffff', '#9aa0a8', '#c8b8a0'][b.id % 3]);
    if (w >= d) {
      const zm = (top.z0 + top.z1) / 2, rh = d * .38, x0 = top.x0 - o, x1 = top.x1 + o, z0 = top.z0 - o, z1 = top.z1 + o;
      tq.quad([x0, y, z1], [x1, y, z1], [x1, y + rh, zm], [x0, y + rh, zm], [0, 0, w / 3, 0, w / 3, d / 5, 0, d / 5], rc);
      tq.quad([x1, y, z0], [x0, y, z0], [x0, y + rh, zm], [x1, y + rh, zm], [0, 0, w / 3, 0, w / 3, d / 5, 0, d / 5], rc);
      pq.tri([top.x0, y, top.z0], [top.x0, y, top.z1], [top.x0, y + rh, zm], undefined, col); pq.tri([top.x1, y, top.z1], [top.x1, y, top.z0], [top.x1, y + rh, zm], undefined, col);
    } else {
      const xm = (top.x0 + top.x1) / 2, rh = w * .38, x0 = top.x0 - o, x1 = top.x1 + o, z0 = top.z0 - o, z1 = top.z1 + o;
      tq.quad([x1, y, z1], [x1, y, z0], [xm, y + rh, z0], [xm, y + rh, z1], [0, 0, d / 3, 0, d / 3, w / 5, 0, w / 5], rc);
      tq.quad([x0, y, z0], [x0, y, z1], [xm, y + rh, z1], [xm, y + rh, z0], [0, 0, d / 3, 0, d / 3, w / 5, 0, w / 5], rc);
      pq.tri([top.x1, y, top.z0], [top.x0, y, top.z0], [xm, y + rh, top.z0], undefined, col); pq.tri([top.x0, y, top.z1], [top.x1, y, top.z1], [xm, y + rh, top.z1], undefined, col);
    }
  } else {
    Q('roof').top(top.x0, top.z0, top.x1, top.z1, top.y1, 6);
    // a parapet or cornice round the top
    const pq = D('plain'), o = F.kind === 'punched' ? .35 : .08, col = C(F.trim).multiplyScalar(.72), h = F.kind === 'punched' ? .7 : .9;
    const X0 = top.x0 - o, Z0 = top.z0 - o, X1 = top.x1 + o, Z1 = top.z1 + o, th = .35, y0 = top.y1 - h + .3, y1 = top.y1 + .3;
    pq.walls(X0, Z0, X1, Z1, y0, y1, null, col);
    // its inside faces and its top: a ring round the roof, not a lid over it
    const ix0 = top.x0 + th, iz0 = top.z0 + th, ix1 = top.x1 - th, iz1 = top.z1 - th;
    pq.quad([ix0, top.y1, iz0], [ix1, top.y1, iz0], [ix1, y1, iz0], [ix0, y1, iz0], undefined, col); pq.quad([ix1, top.y1, iz0], [ix1, top.y1, iz1], [ix1, y1, iz1], [ix1, y1, iz0], undefined, col);
    pq.quad([ix1, top.y1, iz1], [ix0, top.y1, iz1], [ix0, y1, iz1], [ix1, y1, iz1], undefined, col); pq.quad([ix0, top.y1, iz1], [ix0, top.y1, iz0], [ix0, y1, iz0], [ix0, y1, iz1], undefined, col);
    pq.top(X0, Z0, X1, iz0, y1, 0, col); pq.top(X0, iz1, X1, Z1, y1, 0, col); pq.top(X0, iz0, ix0, iz1, y1, 0, col); pq.top(ix1, iz0, X1, iz1, y1, 0, col);
  }
  // fire escapes: black iron landings and ladders down the street side
  if (b.fire) {
    const mq = D('metal'), n = [[0, -1], [1, 0], [0, 1], [-1, 0]][b.face], along = b.face % 2 === 0;
    const len = along ? p0.x1 - p0.x0 : p0.z1 - p0.z0, mid = along ? (p0.x0 + p0.x1) / 2 : (p0.z0 + p0.z1) / 2, half = Math.min(4, len / 2 - 1);
    const wall = n[0] ? (n[0] > 0 ? p0.x1 : p0.x0) : (n[1] > 0 ? p0.z1 : p0.z0), sgn = n[0] || n[1];
    const box = (t0, t1, o0, o1, y0, y1) => { const a = wall + sgn * o0, c = wall + sgn * o1; along ? mq.box(t0, y0, Math.min(a, c), t1, y1, Math.max(a, c)) : mq.box(Math.min(a, c), y0, t0, Math.max(a, c), y1, t1); };   // (no undersides: from the street the landings read as grating)
    for (let f = 1; f < b.floors; f++) {
      const y = base + f * F.floor - .2;
      box(mid - half, mid + half, .02, 1.2, y, y + .08);              // the landing
      box(mid - half, mid + half, 1.15, 1.2, y + .08, y + 1);         // its rail
      box(mid - half, mid + half, 1.15, 1.2, y + .5, y + .55);
      box(mid - half + .6, mid - half + .7, .4, .9, y - F.floor + .3, y);   // the ladder down
    }
  }
  if (dress) dressBuilding(b, F, D, base, CELLS, null, hole);   // (ledges, fins, balconies, sills: city-dress.js)
  if (dress && street) {
    const fronts = b.shops ? shopLayout(b).fronts : null;
    hangSigns(b, D, { base, F, fronts, style, busy, lit });   // (blade signs, boards, billboards: city-street.js)
    facadeKit(b, F, D, { base, hole, fronts, style, busy });   // (cages, washing, drainpipes, shutters: city-facade.js)
  }
  if (hole) doorFrame(hole, Q('plain'), C(F.kind === 'curtain' || b.shops ? '#2c3034' : F.trim || '#e8e4dc').multiplyScalar(F.kind === 'curtain' || b.shops ? 1 : .8));
}
// a doorway's sides, head and step (the wall's thickness, so the hole isn't paper thin) and a frame round it on the street side
function doorFrame(h, q, col) {
  const P = (t, n, y) => [h.ax + h.tx * t + h.nx * n, y, h.az + h.tz * t + h.nz * n], top = h.y + h.h, d = -DOOR_DEEP;
  q.quad(P(h.t0, 0, h.y), P(h.t0, d, h.y), P(h.t0, d, top), P(h.t0, 0, top), undefined, col);   // the sides, facing into the opening
  q.quad(P(h.t1, d, h.y), P(h.t1, 0, h.y), P(h.t1, 0, top), P(h.t1, d, top), undefined, col);
  q.quad(P(h.t0, d, top), P(h.t1, d, top), P(h.t1, 0, top), P(h.t0, 0, top), undefined, col);   // the head, facing down
  const step = C('#a9a49a'); q.quad(P(h.t0, .02, h.y + .01), P(h.t1, .02, h.y + .01), P(h.t1, d, h.y + .01), P(h.t0, d, h.y + .01), undefined, step);
  // the frame on the face: two posts and a lintel, standing out a little
  const box = (ta, tb, ya, yb) => { const [x0, , z0] = P(ta, 0, 0), [x1, , z1] = P(tb, .06, 0); q.box(Math.min(x0, x1), ya, Math.min(z0, z1), Math.max(x0, x1), yb, Math.max(z0, z1), col); };
  const f = h.glass ? .07 : .11;
  box(h.t0 - f, h.t0, h.y, top + f); box(h.t1, h.t1 + f, h.y, top + f); box(h.t0 - f, h.t1 + f, top, top + f);
}

// The road paint: centre lines, lane lines, kerb lines, zebra crossings and stop lines (worn here and
// there, and the drains in the gutters, when the city is dressed).
function buildPaint(plan, dressing = null, wear = 0) {
  const Q0 = new Quads(), W = C('#e4e2da'), Y = C('#e0b22e'), y = .012, sideK = plan.side === 'left' ? -1 : 1, R = rng(plan.seed * 17 + 5), worn = new Color();
  // (on a hillside the paint and the drains lie on the slope)
  const q = plan.hill ? { top: (x0, z0, x1, z1, yy, s, col) => hillTop(Q0, plan, x0, z0, x1, z1, yy, col) } : Q0;
  const strip = (x0, z0, x1, z1, col, height = y) => q.top(Math.min(x0, x1), Math.min(z0, z1), Math.max(x0, x1), Math.max(z0, z1), height, 0, dressing ? worn.copy(col).multiplyScalar(.62 + R() * .38) : col);
  const dashed = (alongX, c, a, b, w, col, on = 3, off = 6) => { for (let s = a + 1; s < b - 1; s += on + off) { const e = Math.min(b - 1, s + on); alongX ? strip(s, c - w / 2, e, c + w / 2, col) : strip(c - w / 2, s, c + w / 2, e, col); } };
  for (const e of plan.edges) {
    const A = plan.nodes[e.a], B = plan.nodes[e.b]; if (e.dx < 0 || e.dz < 0) continue;   // each road once
    const alongX = e.axis === 'x', c = alongX ? A.z : A.x, a = alongX ? A.x + A.hx : A.z + A.hz, b = alongX ? B.x - B.hx : B.z - B.hz, half = e.width / 2;
    if (b - a < 4) continue;
    if (e.lanes === 2) { for (const o of [-.16, .16]) alongX ? strip(a, c + o - .06, b, c + o + .06, Y) : strip(c + o - .06, a, c + o + .06, b, Y); for (const o of [-LANE - .2, LANE + .2]) dashed(alongX, c + o, a, b, .12, W); }
    else dashed(alongX, c, a, b, .12, Y, 3, 4);
    for (const o of [-half + .45, half - .45]) alongX ? strip(a, c + o - .06, b, c + o + .06, W) : strip(c + o - .06, a, c + o + .06, b, W);
    // Paint the crossing and stop bars over the lane lines. Coplanar white and yellow triangles
    // swapped colour a pixel or a triangle at a time when the drawing centre moved.
    const over = y + .002;
    for (const [end, dir] of [[a, 1], [b, -1]]) {
      for (let s = -half + .8; s < half - .8; s += 1.1) alongX ? strip(end + dir * .4, c + s, end + dir * 3.2, c + s + .55, W, over) : strip(c + s, end + dir * .4, c + s + .55, end + dir * 3.2, W, over);
      // cars driving towards this end travel in -dir; their side of the road is to their right
      const tdx = alongX ? -dir : 0, tdz = alongX ? 0 : -dir, rx = -tdz * sideK, rz = tdx * sideK, sl = end + dir * 3.6;
      const o0 = .2, o1 = half - .3;
      alongX ? strip(sl, c + rz * o0, sl + dir * .45, c + rz * o1, W, over) : strip(c + rx * o0, sl, c + rx * o1, sl + dir * .45, W, over);
    }
  }
  if (dressing) for (const d of dressing.drains) drain(q, d, y - .004);
  // (with street wear: square covers over the pipes in the lanes, and patches where the road was dug up and filled again)
  if (wear > 0) {
    const W = rng(plan.seed * 23 + 3), frame = C('#4a4844'), plate = C('#2e2d2b'), rib = C('#3c3a37'), patch = C('#2a2b2d'), seam = C('#1e1f20');
    for (const e of plan.edges) {
      const A = plan.nodes[e.a], B = plan.nodes[e.b]; if (e.dx < 0 || e.dz < 0) continue;
      const alongX = e.axis === 'x', c = alongX ? A.z : A.x, a = alongX ? A.x + A.hx : A.z + A.hz, b = alongX ? B.x - B.hx : B.z - B.hz, half = e.width / 2;
      if (b - a < 12) continue;
      const rect = (s0, o0, s1, o1, yy, col) => alongX ? q.top(s0, c + o0, s1, c + o1, yy, 0, col) : q.top(c + o0, s0, c + o1, s1, yy, 0, col);
      for (let k = 1 + (W() * 3 * wear | 0); k-- > 0;) {
        const s = a + 5 + W() * (b - a - 10), o = (W() - .5) * (half * 2 - 2.4), r = .38;
        rect(s - r - .06, o - r - .06, s + r + .06, o + r + .06, y - .003, frame); rect(s - r, o - r, s + r, o + r, y - .002, plate);
        for (let j = -2; j <= 2; j++) rect(s - r + .05, o + j * .14 - .02, s + r - .05, o + j * .14 + .02, y - .001, rib);
      }
      if (W() < .7 * wear) {   // a patch: across a lane, or a long strip where a pipe was laid
        const long = W() < .4, s = a + 4 + W() * (b - a - 8), o = (W() - .5) * (half * 2 - 3), ls = long ? 6 + W() * 14 : 1.2 + W() * 2.5, lo = long ? .7 + W() * .5 : 1.4 + W() * 1.6, s1 = Math.min(b - 2, s + ls);
        rect(s - .05, o - lo / 2 - .05, s1 + .05, o + lo / 2 + .05, y - .006, seam); rect(s, o - lo / 2, s1, o + lo / 2, y - .005, patch);
      }
    }
  }
  return Q0;
}

// The marks the ground paint lays on the roads: oil under some parked cars, skid marks before some stop lines.
function groundMarks(gp, plan, parked, seed, wear = 0) {
  const R = rng(seed * 13 + 41), sideK = plan.side === 'left' ? -1 : 1;
  // (with street wear, city-street.js's pick: every lane polished where the wheels run, more oil where cars wait at the lights)
  if (wear > 0) {
    const W = rng(seed * 31 + 7);
    for (const e of plan.edges) {
      const A = plan.nodes[e.a], B = plan.nodes[e.b]; if (e.dx < 0 || e.dz < 0) continue;
      const alongX = e.axis === 'x', c = alongX ? A.z : A.x, a = alongX ? A.x + A.hx : A.z + A.hz, b = alongX ? B.x - B.hx : B.z - B.hz;
      if (b - a < 8) continue;
      for (let j = 0; j < e.lanes; j++) for (const sg of [-1, 1]) {
        const o = sg * (j + .5) * LANE; alongX ? gp.lane(a, c + o, b, c + o, { width: 2.3, strength: (.35 + W() * .4) * wear, seed: W() * 100 }) : gp.lane(c + o, a, c + o, b, { width: 2.3, strength: (.35 + W() * .4) * wear, seed: W() * 100 });
        for (const end of [a + 5 + W() * 6, b - 5 - W() * 6]) if (W() < .6 * wear) gp.stamp(alongX ? end : c + o, alongX ? c + o : end, 'oil', { size: .7 + W() * 1.1, strength: .3 + W() * .4, seed: W() * 100 });
      }
    }
  }
  for (const c of parked) if (R() < .35) {
    const nx = Math.sin(c.heading), nz = Math.cos(c.heading), f = (R() - .3) * c.len * .6;
    gp.stamp(c.x + nx * f, c.z + nz * f, 'oil', { size: .5 + R() * .7, strength: .4 + R() * .5, seed: R() * 100 });
  }
  for (const e of plan.edges) {
    const A = plan.nodes[e.a], B = plan.nodes[e.b]; if (e.dx < 0 || e.dz < 0) continue;
    const alongX = e.axis === 'x', c = alongX ? A.z : A.x, a = alongX ? A.x + A.hx : A.z + A.hz, b = alongX ? B.x - B.hx : B.z - B.hz, half = e.width / 2;
    if (b - a < 24) continue;
    for (const [end, dir] of [[a, 1], [b, -1]]) {
      if (R() > .3) continue;
      // (cars arriving at this end travel in -dir, on their right: the skid runs back from the stop line)
      const tdx = alongX ? -dir : 0, tdz = alongX ? 0 : -dir, r = (alongX ? tdx * sideK : -tdz * sideK) * half * (.35 + R() * .25), len = 5 + R() * 9, s = end + dir * (4.2 + len / 2 + R() * 3);
      gp.stamp(alongX ? s : c + r, alongX ? c + r : s, 'skid', { size: len, angle: alongX ? 0 : Math.PI / 2, track: 1.5, strength: .35 + R() * .45, seed: R() * 100 });
    }
  }
}

// Shapes for the street furniture and roof things (vertex-coloured, so one material draws them all).
function coloured(geo, hex) { const g = geo.index ? geo.toNonIndexed() : geo, n = g.attributes.position.count, c = new Float32Array(n * 3), col = C(hex); for (let i = 0; i < n; i++) { c[i * 3] = col.r; c[i * 3 + 1] = col.g; c[i * 3 + 2] = col.b; } g.setAttribute('color', new BufferAttribute(c, 3)); g.deleteAttribute('uv'); return g; }
const at = (g, x, y, z) => { g.translate(x, y, z); return g; };
const SHAPES = {
  lamp: () => mergeGeometries([coloured(at(new CylinderGeometry(.07, .1, 6, 6), 0, 3, 0), '#3a3e42'), coloured(at(new BoxGeometry(1.4, .08, .08), .7, 5.95, 0), '#3a3e42'), coloured(at(new BoxGeometry(.5, .14, .3), 1.35, 5.86, 0), '#2a2c2e')]),
  lamphead: () => at(new BoxGeometry(.42, .05, .24), 1.35, 5.77, 0),
  tank: () => mergeGeometries([...[[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([x, z]) => coloured(at(new BoxGeometry(.18, 2.2, .18), x * 1.1, 1.1, z * 1.1), '#3a2e26')),
    coloured(at(new CylinderGeometry(1.6, 1.6, 3, 12), 0, 3.7, 0), '#7a5a40'), coloured(at(new CylinderGeometry(.1, 1.75, 1.1, 12), 0, 5.75, 0), '#4a3a30')]),
  hvac: () => mergeGeometries([coloured(at(new BoxGeometry(2.2, 1.2, 1.6), 0, .6, 0), '#9a9c9e'), coloured(at(new CylinderGeometry(.55, .55, .1, 10), .45, 1.25, 0), '#3a3c3e')]),
  mast: () => mergeGeometries([coloured(at(new CylinderGeometry(.12, .3, 14, 6), 0, 7, 0), '#c8ccd0'), coloured(at(new BoxGeometry(.5, .5, .5), 0, 14.2, 0), '#c02020')]),
  bench: () => mergeGeometries([coloured(at(new BoxGeometry(1.8, .08, .5), 0, .45, 0), '#7a5634'), coloured(at(new BoxGeometry(1.8, .45, .07), 0, .72, -.24), '#7a5634'),
    coloured(at(new BoxGeometry(.08, .45, .5), -.8, .22, 0), '#2a2c2e'), coloured(at(new BoxGeometry(.08, .45, .5), .8, .22, 0), '#2a2c2e')]),
  signal: () => mergeGeometries([coloured(at(new CylinderGeometry(.08, .1, 4.4, 6), 0, 2.2, 0), '#2e3236'), coloured(at(new BoxGeometry(.38, 1.1, .34), 0, 4.5, 0), '#1e2022')]),
  hydrant: () => mergeGeometries([coloured(at(new CylinderGeometry(.16, .2, .6, 8), 0, .3, 0), '#c0302a'), coloured(at(new SphereGeometry(.17, 8, 4, 0, Math.PI * 2, 0, Math.PI / 2), 0, .6, 0), '#c0302a')]),
};

// The furniture's shapes and their simpler far-away copies are made once and kept (each city draws its
// own copies of them): the simpler copies are most of the work.
const FURNITURE = {
  tree: [() => tree({ kind: 'round', height: 6.5, leaves: '#4c7a3c', trunk: '#5a4632' }), [70, 160]],
  pine: [() => tree({ kind: 'pine', height: 7, leaves: '#3a6a3e', trunk: '#5a4632' }), [70, 160]],
  lamp: [SHAPES.lamp, [60]], lamphead: [SHAPES.lamphead, []], tank: [SHAPES.tank, [90]], hvac: [SHAPES.hvac, [90]],
  mast: [SHAPES.mast, []], bench: [SHAPES.bench, [50]], signal: [SHAPES.signal, [80]], hydrant: [SHAPES.hydrant, []],
  // warm and wet climates' trees (on a Next Gen view palms, cypresses and reeds are gs.models plants close up: plantKind())
  palm: [() => tree({ kind: 'palm', height: 8.5, leaves: '#5d8a34', trunk: '#8c7c64' }), [70, 160]],
  cypress: [() => tree({ kind: 'pine', height: 10, leaves: '#4f6e34', trunk: '#6a5444' }), [70, 160]],
  bush: [() => tree({ kind: 'bush', height: 2.4, leaves: '#4a7a36', trunk: '#4a7a36' }), [50]],
  ...DRESS_SHAPES, ...COAST_SHAPES, ...STREET_SHAPES, ...FACADE_SHAPES, ...CLUTTER_SHAPES,
};
const TREE_PROP = { round: 'tree', pine: 'pine', palm: 'palm', cypress: 'cypress', bush: 'bush' };
// a gs.models plant (palm, cypress, reeds) as props: a kind for each of its parts (trunk, leaves, moss...), the plain shape
// of furniture `far` (or nothing) past 70 m; tick: what moves its leaves (called once a frame by the city)
const NOTHING = (() => { const g = new BufferGeometry(); g.setAttribute('position', new BufferAttribute(new Float32Array(9), 3)); g.setAttribute('normal', new BufferAttribute(new Float32Array([0, 1, 0, 0, 1, 0, 0, 1, 0]), 3)); g.setAttribute('uv', new BufferAttribute(new Float32Array(6), 2)); return g; })();
// mid: a middle level past 20 m too (a grown ash is 20,000 triangles; this one about 4,400: its branches simplified, three leaves in ten)
// grown: the grown tree at every distance a tree can be made out (trees: 'grown', a game's pick): whole close by, then simpler
// copies of the same tree (fewer of its branches' triangles, fewer but bigger leaves), the plain shape only past GROWN.plain
// where a tree is a few pixels high, so no tree turns into another one as the player drives up to it (GROWN: the distances,
// and the share of [trunk, leaves] each copy keeps)
export const GROWN = { near: 40, far: 100, plain: 200, mid: [.25, .2], low: [.06, .06], ezNear: 20, ezMid: [.12, .3], ezLow: [.05, .12] };
// The same cached plants as furnishing(). On the feed, only make the
// small palm and fern cards. Leave growing EZ-Tree branches until Play.
function preparePlants(styles, starting) {
  if (!styles.includes('beach') || !canRunJob() || memory.level >= 2) return;
  const prime = (kind, height) => prepareTree(kind, { height, seed: 3 }, (cards, tex, pic) => {
    const ez = !PLANT_KINDS.includes(kind), levels = ez ? [GROWN.ezMid, GROWN.ezLow] : [GROWN.mid, GROWN.low];
    const keys = levels.map(([keep, leaves], i) => copyKey(true, keep, leaves, i + 1, !ez));
    // The two distant copies use fewer cards and a coarser cut. Send the
    // exact same reduced cards as plantKind when the simplifier is ready.
    const thinned = () => canKeep ? levels.map(([, leaves]) => fewerLeaves(cards, leaves, ez)) : [];
    prepareSolid(cards, tex, pic, ez ? GROWN.ezNear : GROWN.near, runJob, thinned)?.then(result => {
      if (result) plantCopies.set(result.g, new Map(keys.map((key, i) => [key, result.copies[i]])));
    });
  });
  if (starting && treesIn()) prime('ash', 8.5);
  prime('palm', 9);
  prime('fern', 1.6);
}
// City loads can restart while other models are prepared. Keep the two
// thinned shapes with their source tree, giving each prop its own geometry.
const plantCopies = new WeakMap();
const copyKey = (grown, keep, leafKeep, level, colours) => [grown, keep, leafKeep, level, colours].join('|');
const fewerLeaves = (cards, keep, ez) => ez && cards.attributes.position.count % 8 === 0 ? thinLeaves(cards, keep) : simplify(cards, keep, { border: false });
function plantKind(props, name, kind, { height, far = null, pm, capacity = 128, seed = 3, mid = false, grown = false }) {
  const g = modelTree(kind, { height, seed, cityLod: true }), names = [];
  let tick = null;
  g.children.forEach((m, i) => {
    if (!m.isMesh) return;
    // (solid leaves, solid-cards.js: the simpler copies are made from the cards they were cut from, then cut again, more coarsely
    // the further off they are drawn: level 1, 2)
    const n = i === 0 ? name : name + '~' + m.name, from = solidFrom(m.geometry), white = g => { if (g.attributes.color === undefined && m.material.vertexColors) g.setAttribute('color', new BufferAttribute(new Float32Array(g.attributes.position.count * 3).fill(1), 3)); return g; };
    const geo = white(m.geometry.clone());
    let cards;
    // (EZ-Tree's leaves are cards in fours, thinned whole; a plant's own leaves and every trunk are simplified)
    const thin = (keep, leafKeep) => m.name === 'leaves' ? fewerLeaves(cards, leafKeep, ez) : simplify(cards, keep, { border: false });
    const fewer = (keep, leafKeep, level) => {
      let copies = plantCopies.get(m.geometry);
      const key = copyKey(grown, keep, leafKeep, level, m.material.vertexColors);
      if (copies?.has(key)) return copies.get(key)?.clone() || NOTHING;
      cards ||= from ? white(from.cards.clone()) : geo;
      const leaves = m.name === 'leaves';
      const c = grown ? thin(keep, leafKeep) : leaves ? thinLeaves(cards, leafKeep) : simplify(geo, keep);
      const copy = from && (grown || leaves) ? solidify(c, from.tex, from.pic, level) : c;
      if (canKeep) {
        if (!copies) plantCopies.set(m.geometry, copies = new Map());
        copies.set(key, copy?.clone());
      }
      return copy || NOTHING;
    };
    // (and past GROWN.plain, a few pixels high, the plain shape: no switch to see there)
    // (an EZ-Tree tree is 20,000 triangles whole: its first simpler copy comes at 20 m, as it does without grown, fewer but bigger leaves)
    const ez = !PLANT_KINDS.includes(kind), near = ez ? GROWN.ezNear : GROWN.near;
    const lod = grown ? [[near, fewer(...(ez ? GROWN.ezMid : GROWN.mid), 1)], [GROWN.far, fewer(...(ez ? GROWN.ezLow : GROWN.low), 2)], [GROWN.plain, ...(i === 0 && far ? [shaped(far).geo.clone(), pm] : [NOTHING])]] : i === 0 && far ? [[70, shaped(far).geo.clone(), pm]] : [[70, NOTHING]];
    if (mid && !grown) lod.unshift([20, fewer(.12, .3, 1)]);
    // (solid leaves drawn whole have coarser levels of their own, each where its outline is within LEAF_PX in a 720-high picture,
    // the 3D picture a phone draws: those that come before the first simpler copy, so a tree a few metres off isn't cut finer than a pixel)
    const rungs = from && solidRungs(m.geometry, { before: lod[0][0] });
    if (rungs?.length) {
      // A palm's first thinned copy can cost more than its last whole
      // canopy. Keep the whole canopy until the next real reduction.
      if (grown && lod[0][1].index?.count >= rungs.at(-1)[1].index.count) lod.shift();
      lod.unshift(...rungs.map(([d, l]) => [d, white(l)]));
    }
    const set = props.kind(n, geo, m.material, { capacity, lod, shadows: m.castShadow });
    if (rungs?.length) set.userData.gsLeafRungs = { distances: rungs.map(([d]) => d), scale: 1 };
    names.push(n);
    if (m.onBeforeRender && !tick) tick = m.onBeforeRender;
  });
  return { names, tick };
}
// a grown tree's leaves with fewer of them (keep: the share kept), each one kept made bigger so the crown is as full:
// EZ-Tree's leaves are quads of four corners in order, a leaf's crossed twin straight after it (kept or dropped together)
export function thinLeaves(geo, keep) {
  const A = geo.attributes, quads = A.position.count / 4, kept = [], k = 1 / Math.sqrt(keep);
  for (let q = 0; q < quads; q++) { const leaf = q >> 1, h = Math.sin(leaf * 12.9898) * 43758.5453; if (h - Math.floor(h) < keep) kept.push(q); }
  const out = new BufferGeometry(), idx = [];
  for (const [name, a] of Object.entries(A)) {
    const s = a.itemSize, arr = new a.array.constructor(kept.length * 4 * s);
    kept.forEach((q, j) => { for (let v = 0; v < 4; v++) for (let c = 0; c < s; c++) arr[(j * 4 + v) * s + c] = a.array[(q * 4 + v) * s + c]; });
    if (name === 'position') kept.forEach((q, j) => {
      for (let c = 0; c < 3; c++) { let m = 0; for (let v = 0; v < 4; v++) m += arr[(j * 4 + v) * 3 + c] / 4; for (let v = 0; v < 4; v++) arr[(j * 4 + v) * 3 + c] = m + (arr[(j * 4 + v) * 3 + c] - m) * k; }
    });
    out.setAttribute(name, new BufferAttribute(arr, s, a.normalized));
  }
  kept.forEach((q, j) => idx.push(j * 4, j * 4 + 1, j * 4 + 2, j * 4, j * 4 + 2, j * 4 + 3));
  out.setIndex(idx); out.computeBoundingSphere(); out.computeBoundingBox();
  return out;
}
const KEEP = [.45, .15], SHAPED = new Map();
let canKeep = false; simplifyReady.then(() => { canKeep = true; });   // (before the simplifier is in, a "simpler" copy isn't: not one to keep)
function shaped(name) {
  let k = SHAPED.get(name);
  if (!k) { pause('Models'); const [make, lod] = FURNITURE[name], geo = make(); k = { geo, lod: lod.map((d, i) => [d, simplify(geo, KEEP[i])]) }; if (canKeep) SHAPED.set(name, k); built(); }
  return k;
}
// a kind of prop from a kept shape: its own copies of the shape and the far-away ones
const furniture = (props, name, material, o) => { const k = shaped(name); return props.kind(name, k.geo.clone(), material, { ...o, lod: k.lod.map(([d, g]) => [d, g.clone()]) }); };

/* ---------- traffic ---------- */

const CAR_LEN = 4.4;
const carGeo = () => mergeGeometries([coloured(at(new BoxGeometry(1.8, .62, 4.4), 0, .55, 0), '#ffffff'), coloured(at(new BoxGeometry(1.56, .55, 2.1), 0, 1.13, -.25), '#2a3038'),
  ...[[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([x, z]) => coloured(at(new BoxGeometry(.28, .58, .62), x * .82, .29, z * 1.38), '#141414'))]);
const vanGeo = () => mergeGeometries([coloured(at(new BoxGeometry(1.9, 1.75, 4.6), 0, 1.12, -.1), '#ffffff'), coloured(at(new BoxGeometry(1.92, .62, .7), 0, 1.6, 1.86), '#2a3038'),
  ...[[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([x, z]) => coloured(at(new BoxGeometry(.28, .6, .66), x * .86, .3, z * 1.45), '#141414'))]);
const lightGeo = z => mergeGeometries([at(new BoxGeometry(.36, .18, .06), -.62, .64, z), at(new BoxGeometry(.36, .18, .06), .62, .64, z)]);
const _m = new Matrix4(), _none = new Matrix4(), _q = new Quaternion(), _s = new Vector3(1, 1, 1), _p = new Vector3(), _up = new Vector3(0, 1, 0), _c = new Color();
const LAMP = { glowHead: new Color('#fff1d0'), head: new Color('#f2eee2'), glowTail: new Color('#ff2414'), tail: new Color('#9c1010') }, HEAD_LAMP = new Color('#fff3d6'), TAIL_LAMP = new Color('#ff2c1c');

const EXTRA = 8;   // room in the meshes for cars the game or the police add (cars.add)
const barGeo = x => at(new BoxGeometry(.5, .13, .26), x, 0, 0);
/**
 * The cars of a city: they keep to their lanes, change lanes, stop at red lights and for whatever the game asks
 * them to avoid, swerve and overtake round what is in the road, pull over for sirens, crash, and chase
 * (city-drive.js has how they drive).
 */
export class Traffic {
  constructor(city, count) {
    this.city = city; this.plan = city.plan; this.max = count; this.cap = count + EXTRA; this.list = []; this._avPool = [[], []]; this._avObjs = [[], []]; this._avIdx = 0; this.avoid = this._avPool[0]; this.seen = this._avPool[1]; this.hazards = []; this.sirens = []; this.R = rng(city.seed * 13 + 1); this.radius = 190;
    const P = this.plan; this.sideK = P.side === 'left' ? -1 : 1; this.LANE = LANE; this.loose = 0;
    /** What the traffic did since the city was made: lane changes, swerves, overtakes, yields (to sirens), crashes, wrecks, and people's dodges out of the way. */
    this.stats = { laneChanges: 0, swerves: 0, overtakes: 0, yields: 0, crashes: 0, wrecks: 0, dodges: 0 };
    // real cars (gs.models.vehicle, city-cars.js) on a Next Gen view; two boxes a car elsewhere
    this.fleet = city.opts.fleet ? new Fleet(city.group, city.opts.styles || CITY_CARS[city.opts.style] || CITY_CARS.downtown, this.cap, { crowd: () => city.people?.crowd }) : null;   // (its close cars' drivers are the crowd's)
    const paint = mat('carpaint', () => new MeshStandardMaterial({ vertexColors: true, roughness: .32, metalness: .45 }));
    // (with real cars the boxes stand in for the far ones' lamps, so they are tone mapped as the close cars' lamps are, and
    // a car swapped between the two keeps the same lamps: drawFleet)
    const lit = () => new MeshBasicMaterial({ vertexColors: false, toneMapped: !!this.fleet, color: '#ffffff' });
    this.meshes = {};
    for (const [k, geo] of this.fleet ? [] : [['car', carGeo()], ['van', vanGeo()]]) {
      const m = new InstancedMesh(geo, paint, this.cap); m.count = 0; m.castShadow = true; m.receiveShadow = true; m.frustumCulled = false;
      m.instanceMatrix.setUsage(DynamicDrawUsage); m.instanceColor = new InstancedBufferAttribute(new Float32Array(this.cap * 3), 3); this.meshes[k] = m; city.group.add(m);
    }
    this.head = new InstancedMesh(lightGeo(2.21), lit(), this.cap); this.tail = new InstancedMesh(lightGeo(-2.32), lit(), this.cap);
    this.head.material.color.set('#fff3d6'); this.tail.material.color.set('#ff2c1c');
    for (const m of [this.head, this.tail]) { m.count = 0; m.frustumCulled = false; m.instanceMatrix.setUsage(DynamicDrawUsage); m.instanceColor = new InstancedBufferAttribute(new Float32Array(this.cap * 3).fill(1), 3); city.group.add(m); }
    this.bars = null;
  }
  hAt(n, axis) { return axis === 'x' ? n.hx : n.hz; }
  // (one answer an edge, filled in again each time: every car asks a few times a frame; read it, don't keep or change it)
  ends(e) { const P = this.plan, E = this._ends ||= new WeakMap(); let r = E.get(e); if (!r) E.set(e, r = [0, 0]); r[0] = this.hAt(P.nodes[e.a], e.axis); r[1] = e.len - this.hAt(P.nodes[e.b], e.axis); return r; }
  /** The point s metres along edge e, k lanes across from the middle (k may be fractional, or under 0: the other side's). */
  lanePos(e, k, s, out = {}) { const A = this.plan.nodes[e.a], off = ((k + .5) * LANE + .2) * this.sideK; out.x = A.x + e.dx * s - e.dz * off; out.z = A.z + e.dz * s + e.dx * off; return out; }
  /** Where x, z is on edge e: s (metres along), k (lanes across, as lanePos takes it) and m (metres from the middle, + on the driving side). */
  across(e, x, z, out = {}) { const A = this.plan.nodes[e.a], rx = x - A.x, rz = z - A.z; out.s = rx * e.dx + rz * e.dz; out.m = (-rx * e.dz + rz * e.dx) * this.sideK; out.k = (out.m - .2) / LANE - .5; return out; }
  /** The edge the other way along the same road (or null). */
  back(e) { if (e.back === undefined) e.back = this.plan.edges.find(f => f.a === e.b && f.b === e.a) || null; return e.back; }
  stat(k) { this.stats[k]++; }
  reset(focus) {
    for (const c of this.list) if (c.body) c.body.remove();
    this.list.length = 0; this.R = rng(this.city.seed * 13 + 1); this.loose = 0; if (this.parkedOut) this.parkedOut.length = 0;
    for (let i = 0; i < this.max; i++) { const c = this.spawn(focus, 0); if (c) this.list.push(c); }
    this.fleet?.assign(this.list);
    this.draw(0);
  }
  spawn(focus, min, keep = null) {
    const P = this.plan, R = this.R;
    for (let tries = 0; tries < 80; tries++) {
      const e = P.edges[R() * P.edges.length | 0], A = P.nodes[e.a], mx = A.x + e.dx * e.len / 2, mz = A.z + e.dz * e.len / 2, d = Math.hypot(mx - focus.x, mz - focus.z);
      if (d > this.radius || d < min || (!min && R() > Math.exp(-d / 90))) continue;   // busiest round the player
      const [s0, s1] = this.ends(e); if (s1 - s0 < 14) continue;
      const k = R() * e.lanes | 0, s = s0 + 3 + R() * (s1 - s0 - 10);
      if (this.list.some(c => c.edge === e && c.lane === k && !c.turn && Math.abs(c.s - s) < 9)) continue;
      return this.made(e, k, s, keep);
    }
    return null;
  }
  // a new car in a lane (a car that comes back keeps its style, so it keeps its place among the copies: city-cars.js)
  made(e, k, s, keep = null, o = {}) {
    const F = this.fleet, R = this.R, r = R(), style = F ? o.style ?? keep?.style ?? F.pick(R) : 0, kit = F?.kits[style], kind = F ? (kit.style === 'van' ? 'van' : 'car') : o.kind ?? keep?.kind ?? (r < .14 ? 'van' : 'car');
    const taxi = !o.police && (F ? (kit.style === 'saloon' || kit.style === 'hatch') && r > .8 : kind === 'car' && r > .82);
    const car = { id: this.nextId = (this.nextId || 0) + 1, kind, style, taxi, colour: o.colour ?? (taxi ? '#f2c21b' : R.pick(CAR_COLOURS)), edge: e, lane: k, lat: k, latTo: k, s, v: e.speed * .6, vmax: e.speed * (.8 + R() * .3),
      len: kit ? kit.length : kind === 'van' ? 4.6 : CAR_LEN, wid: kit ? kit.width : kind === 'van' ? 1.9 : 1.84, x: 0, y: 0, z: 0, heading: 0, braking: false, turn: null, plan: null, blocked: 0, stun: 0, honked: 0, odo: 0,
      mode: 'lane', why: null, stuck: 0, think: R(), laneT: 0, yieldT: 0, dodge: null, hurry: 0, damage: 0, empty: false, q: null, up: 1, vx: 0, vz: 0, spin: 0, still: 0, looseT: 0, body: null, chase: null, metT: 0, scrape: 0,
      police: !!o.police, siren: false, keep: !!o.keep, by: null, hz: null, slot: keep ? keep.slot : null, paintCol: null, paintKey: null };   // (every field it gets later made here, so all cars have one shape)
    this.place(car); return car;
  }
  place(c) { if (c.turn || c.mode !== 'lane') return; const p = this.lanePos(c.edge, c.lat, c.s, this._at ||= {}); c.x = p.x; c.z = p.z; }
  // where this car goes at the next junction (straight on more often than turning; never back unless it must)
  choose(c) {
    const P = this.plan, B = P.nodes[c.edge.b], R = this.R, opts = [];
    for (const id of B.out) { const e = P.edges[id]; if (e.b === c.edge.a) continue; const cross = c.edge.dx * e.dz - c.edge.dz * e.dx; opts.push([e, cross === 0 ? 3 : 1, cross]); }
    if (!opts.length) { const back = B.out.map(id => P.edges[id]).find(e => e.b === c.edge.a); return { e: back, k: 0 }; }
    let t = opts.reduce((a, o) => a + o[1], 0) * R();
    for (const [e, w, cross] of opts) if ((t -= w) <= 0) {
      // turning towards the kerb side: the outside lane; across the traffic: the inside lane
      const kerb = cross * this.sideK < 0, k = cross === 0 ? Math.min(c.lane, e.lanes - 1) : kerb ? e.lanes - 1 : 0;
      return { e, k };
    }
    return { e: opts[0][0], k: 0 };
  }
  update(dt, focus, t) {
    if ((this.share ?? 1) < 1 || this.parkedOut?.length) this.thinTick(focus);
    const by = byEdge(this), H = this.hazards, S = this.sirens; H.length = 0; S.length = 0;
    // what isn't in a lane is something in the road for those that are: the game's avoid(), wrecks, cars sliding or chasing
    for (const o of this.avoid) H.push(o);
    for (const c of this.list) if (c.mode !== 'lane') { const h = c.hz ||= { x: 0, z: 0, r: 1, car: c }; h.x = c.x; h.z = c.z; h.vx = c.vx; h.vz = c.vz; H.push(h); if (c.siren) S.push(c); }
    // (and the cars driving here that are not this city's own: a big city's police and chases, gs.city Metro)
    if (this.guests) for (const c of this.guests) { const h = c.hz ||= { x: 0, z: 0, r: 1, car: c }; h.x = c.x; h.z = c.z; h.vx = c.vx; h.vz = c.vz; H.push(h); if (c.siren) S.push(c); }
    let noisy = 0;
    for (const c of this.list) {
      if (c.stun > 0) c.stun -= dt;
      if (c.mode === 'loose') { looseCar(this, c, dt); this.respawn(c, focus); continue; }
      if (c.mode === 'wreck') { c.v = 0; c.braking = (t * 1.6 | 0) % 2 === 0; this.respawn(c, focus); continue; }   // (its hazard lights)
      if (c.mode === 'chase') { chaseCar(this, c, dt); if (Math.abs(c.v) > 1) noisy += Math.abs(c.v); if (!c.keep) this.respawn(c, focus); continue; }
      if (c.turn) {
        let target = c.stun > 0 ? 0 : c.vmax;
        for (const s of S) if (Math.hypot(s.x - c.x, s.z - c.z) < 14 && Math.cos(s.heading - c.heading) < .5) target = Math.min(target, 2);
        laneTurnMove(this, c, target, dt);
      } else {
        const target = laneCar(this, c, dt, t, by);
        if (c.blocked > 2.2 && c.honked <= 0) { this.city.honk(c); c.honked = 4 + this.R() * 4; }
        laneMove(this, c, target, dt);
        const [, s1] = this.ends(c.edge);
        if (c.s >= s1) this.turnAt(c, s1);
        else this.place(c);
      }
      c.honked -= dt;
      if (c.v > 1) noisy += c.v;
      this.respawn(c, focus);
    }
    if (this.city.plan?.hill) for (const c of this.list) {   // (on a hill: at the road's height, nose up the climb)
      if (c.body || c.q) continue; const hy = this.city.hy;
      c.y = hy(c.x, c.z); c.pitch = -Math.atan2(hy(c.x, c.z + 2) - hy(c.x, c.z - 2), 4);   // (the hill climbs along z only: a turn about the world's x, as turnOf makes it)
    }
    meet(this, dt);
    this.seen = this.avoid; this._avIdx ^= 1; this.avoid = this._avPool[this._avIdx]; this.avoid.length = 0;   // (what the game asked them to avoid this frame: the people look at it too)
    this.noise = noisy;
  }
  // into the junction: a curve from where it is across the road to its lane on the road out
  turnAt(c, s1) {
    const nx = c.plan || this.choose(c), [n0] = this.ends(nx.e), p0 = this.lanePos(c.edge, c.lat, s1), p2 = this.lanePos(nx.e, nx.k, n0);
    const straight = Math.abs(c.edge.dx * nx.e.dz - c.edge.dz * nx.e.dx) < .5 && c.edge.dx * nx.e.dx + c.edge.dz * nx.e.dz > 0;
    const p1 = straight ? { x: (p0.x + p2.x) / 2, z: (p0.z + p2.z) / 2 } : c.edge.axis === 'x' ? { x: p2.x, z: p0.z } : { x: p0.x, z: p2.z };
    let len = 0, q = p0; for (let k = 1; k <= 8; k++) { const r = bez(p0, p1, p2, k / 8); len += Math.hypot(r.x - q.x, r.z - q.z); q = r; }
    c.turn = { p0, p1, p2, len: Math.max(1, len), u: (c.s - s1) / Math.max(1, len), next: nx };
    for (const o of this.list) if (o.ahead === c) o.ahead = null;
    c.ahead = null; c.dodge = null;
    const by = this._by?.get(c.edge.id); if (by) { let f = null; for (const o of by) if (o !== c && o.s < c.s && Math.abs(o.lat - c.lat) < .7 && (!f || o.s > f.s)) f = o; if (f) f.ahead = c; }
    c.plan = null;
  }
  // gone too far from the player: comes back somewhere nearer, out of sight
  /**
   * The share of the city's own cars that drive (the budget governor, City sheds; 1: all of them). Above it, one car a
   * frame that is well away from the player is parked out of the traffic (THIN_FAR), and below it one comes back
   * out of sight, as a car does that went too far: none goes or comes where you'd see it.
   */
  thin(k = 1) { this.share = Math.max(0, Math.min(1, +k || 0)); this.parkedOut ||= []; return this; }
  thinTick(focus) {
    const own = this.list.length - this.list.reduce((n, c) => n + (c.keep || c.police ? 1 : 0), 0), want = Math.round(this.max * (this.share ?? 1)), out = this.parkedOut;
    if (own > want) {
      let far = null, fd = THIN_FAR;
      for (const c of this.list) { if (c.keep || c.police || c.mode !== 'lane' || c.body || c.by) continue; const d = Math.hypot(c.x - focus.x, c.z - focus.z); if (d > fd) { fd = d; far = c; } }
      if (far) { this.remove(far); out.push(far); }
    } else if (own < want && out.length) {
      const c = out[out.length - 1], n = this.spawn(focus, this.radius * .45, c); if (!n) return;
      Object.assign(c, n, { id: c.id, ahead: null }); if (this.fleet && !this.fleet.slotFor(c)) return;
      out.pop(); this.list.push(c);
    }
  }
  respawn(c, focus) {
    if (c.keep || Math.hypot(c.x - focus.x, c.z - focus.z) <= this.radius + 20) return;
    const n = this.spawn(focus, this.radius * .45, c); if (!n) return;
    if (c.body) { c.body.remove(); this.loose--; }
    Object.assign(c, n, { id: c.id, ahead: null }); for (const o of this.list) if (o.ahead === c) o.ahead = null;
  }
  /**
   * Adds a car of the game's own (a police car, a getaway car): o = { x, z } (put in the nearest lane there, or
   * edge, lane, s), style, colour, police (a light bar), keep (true: it is never sent elsewhere when far from the
   * player; take it out with remove()). Returns it, or null when there is no room (EXTRA more than the city's own).
   */
  add(o = {}) {
    if (this.list.length >= this.cap) return null;
    let e = o.edge, k = o.lane ?? 0, s = o.s;
    if (!e) { const r = this.city.road(o.x, o.z ?? o.y); e = r.edge; k = r.lane; s = r.s; }
    const F = this.fleet, polIdx = o.police && F ? F.styles.indexOf('police') : -1;
    const style = F ? o.style ?? (polIdx >= 0 ? polIdx : Math.max(0, F.styles.indexOf(o.police ? 'saloon' : 'hatch'))) : 0;
    const defCol = o.police ? (polIdx >= 0 ? '#e6e8ea' : POLICE_PAINT) : undefined;
    const c = this.made(e, k, s ?? this.ends(e)[0] + 2, null, { ...o, style, colour: o.colour ?? defCol });
    if (o.police) { c.vmax = e.speed * 1.05; this.lightBars(); }
    if (F && !F.slotFor(c)) return null;
    this.list.push(c); return c;
  }
  /** Whether car c is still in the traffic (not taken, not removed). */
  has(c) { return this.list.includes(c); }
  /** Takes a car out (one the game added, or any). */
  remove(c) {
    const i = this.list.indexOf(c); if (i < 0) return this;
    if (c.body) { c.body.remove(); c.body = null; this.loose--; }
    this.list.splice(i, 1); for (const o of this.list) if (o.ahead === c) o.ahead = null;
    this.fleet?.freeSlot(c); return this;
  }
  /**
   * Sends a car off its lanes after something: target ({ x, z }, a car, or the player, read each frame; with v and
   * heading, or vx and vz, it leads it). o: how ('pursue' (stays keep metres behind), 'ram', 'go', 'flee', 'block'
   * (parks across the road at the target, facing face)), top (m/s), keep, face, siren (true: a police car's siren
   * and lights, and the traffic pulls over). release(car) sends it back to its lanes.
   */
  chase(c, target, o = {}) {
    if (c.mode === 'loose' || c.mode === 'wreck') return c;
    const was = c.chase;
    c.mode = 'chase'; c.turn = null; c.plan = null; c.dodge = null;
    c.chase = { target, how: o.how || 'pursue', top: o.top ?? 24, keep: o.keep ?? 7, face: o.face, t: 0, route: was?.route, routeTo: was?.routeTo, rt: was?.rt ?? 0 };
    if (o.siren != null) c.siren = !!o.siren;
    for (const x of this.list) if (x.ahead === c) x.ahead = null;
    return c;
  }
  /** Back to the roads: it drives to the nearest lane going its way and keeps to the lanes from there. */
  release(c) { c.siren = false; if (c.mode === 'chase') this.join(c); return c; }
  join(c) {
    // the nearest lane that runs the way it points, a little ahead
    const P = this.plan, fx = Math.sin(c.heading), fz = Math.cos(c.heading), q = {}; let best = null;
    for (const e of P.edges) {
      if (e.dx * fx + e.dz * fz < .3) continue;
      this.across(e, c.x, c.z, q); const [s0, s1] = this.ends(e); if (q.s < s0 - 25 || q.s > s1 + 5) continue;
      for (let k = 0; k < e.lanes; k++) { const d = Math.abs(q.k - k) * LANE + Math.max(0, s0 - q.s, q.s - s1); if (!best || d < best.d) best = { d, e, k, s: q.s }; }
    }
    c.mode = 'chase'; c.siren = false;
    if (!best) { const r = this.city.road(c.x, c.z); best = { e: r.edge, k: r.lane, s: r.s }; }
    const [s0, s1] = this.ends(best.e), s = Math.min(s1 - 1, Math.max(s0, best.s) + 9), at = this.lanePos(best.e, best.k, s);
    c.chase = { target: { x: at.x, z: at.z }, how: 'join', top: 8, t: 0, lane: { e: best.e, k: best.k } };
  }
  // back in a lane, from where it is
  toLane(c, e, k, s, lat) { Object.assign(c, { mode: 'lane', edge: e, lane: k, s, lat: clampN(lat, -1.2, e.lanes - .6), latTo: k, chase: null, turn: null, plan: null, ahead: null, dodge: null, stuck: 0, why: null, y: 0, q: null }); }
  /**
   * A crash: the car leaves its lane sliding and spinning. push: the change in its speed ({ x, z }, metres a
   * second); o: at (where it was hit: the spin comes from how far off its middle), spin (radians a second, to set
   * it), by (who did it: shows in city.events). After city.solid(world) it is a real body in the World3D (six at
   * most at once); else it slides off the walls by itself. When it stops it drives back to its lane, or stays a wreck.
   */
  crash(c, push = { x: 0, z: 0 }, o = {}) {
    const vx = (c.mode === 'loose' ? c.vx : Math.sin(c.heading) * c.v) + (push.x || 0), vz = (c.mode === 'loose' ? c.vz : Math.cos(c.heading) * c.v) + (push.z ?? push.y ?? 0), power = Math.hypot(push.x || 0, push.z ?? push.y ?? 0);
    let spin = o.spin;
    if (spin == null) { const a = o.at, rx = a ? a.x - c.x : 0, rz = a ? (a.z ?? a.y) - c.z : 0; spin = (rx * (push.z ?? push.y ?? 0) - rz * (push.x || 0)) / (c.len * c.len / 10) + (this.R() - .5) * power * .15; }
    c.damage += power / 22; c.by = o.by ?? c.by; this.stat('crashes');
    this.city.event({ kind: 'crash', at: o.at ?? { x: c.x, z: c.z }, car: c, power, by: c.by });
    if (c.mode === 'wreck' && c.body && !c.body.dead) { c.body.setVel(vx, 0, vz); return c; }
    for (const x of this.list) if (x.ahead === c) x.ahead = null;
    Object.assign(c, { mode: 'loose', turn: null, plan: null, dodge: null, vx, vz, spin, still: 0, looseT: 0, braking: true, stun: 0 });
    const S = this.city.bodies, W = S?.world;
    if (W?.world && !c.body && this.loose < 6) {
      const b = W.box(null, c.wid, 1.44, c.len, { at: { x: c.x, y: .74 + (c.y || 0), z: c.z }, density: 105, friction: .55, bounce: .12, spinDrag: .4, tag: 'car', sound: 'metal' });
      b.body.setRotation({ x: 0, y: Math.sin(c.heading / 2), z: 0, w: Math.cos(c.heading / 2) }, true); b.setVel(vx, Math.min(2.5, power * .08), vz); b.setSpin(0, spin, 0);
      b.car = c; b.loose = true; c.body = b; this.loose++;
    }
    return c;
  }
  draw(night, dt = 0) {
    const n = this.list.length;
    if (this.bars) this.drawBars(night);
    if (this.fleet) return this.drawFleet(night, dt);
    // each car keeps its own slot (its place in the list) in both the car and the van mesh, drawn as
    // nothing in the one it isn't: three works out motion (SGSR 2, motion blur) from what each slot
    // held last frame, so packing the cars of a kind together gave every car after one that came back
    // as the other kind its neighbour's motion
    this.list.forEach((c, i) => {
      carMatrix(c);
      for (const k in this.meshes) {
        const m = this.meshes[k];
        if (k === c.kind) { m.setMatrixAt(i, _m); m.setColorAt(i, paintOf(c)); } else m.setMatrixAt(i, _none.makeScale(0, 0, 0).setPosition(c.x, 0, c.z));
      }
      this.head.setMatrixAt(i, _m); this.tail.setMatrixAt(i, _m);
      this.tail.setColorAt(i, _c.setScalar(c.braking ? 2.4 : 1));
    });
    for (const k in this.meshes) { const m = this.meshes[k]; m.count = n; sendUsed(m.instanceMatrix, n); sendUsed(m.instanceColor, n); }   // (only the cars in use go up)
    for (const m of [this.head, this.tail]) { m.count = this.list.length; sendUsed(m.instanceMatrix, m.count); sendUsed(m.instanceColor, m.count); }
    // vans use the car's light spots (close enough at this size)
    this.head.material.color.copy(HEAD_LAMP).multiplyScalar(.35 + night * 3.2); this.tail.material.color.copy(TAIL_LAMP).multiplyScalar(.5 + night * 1.6);
  }
  // real cars (city-cars.js): the nearest few whole, the rest as copies; the lamp boxes stand in for the far ones' lamps
  drawFleet(night, dt) {
    const F = this.fleet, n = this.list.length; F.focus = this.city.focus || this.city.start; F.draw(this.list, night, dt);
    const { head, tail, k: brake } = this.lampLooks(night);
    this.list.forEach((c, i) => {
      if (F.close.has(c)) { this.head.setMatrixAt(i, _none.makeScale(0, 0, 0).setPosition(c.x, 0, c.z)); this.tail.setMatrixAt(i, _none); return; }
      const k = F.kits[c.style]; carMatrix(c, _s.set(1, k.lampY / .64, c.len / 4.53));
      this.head.setMatrixAt(i, _m); this.tail.setMatrixAt(i, _m); this.tail.setColorAt(i, _c.setScalar(c.braking ? brake : 1));
    });
    _s.set(1, 1, 1);
    for (const m of [this.head, this.tail]) { m.count = n; sendUsed(m.instanceMatrix, n); sendUsed(m.instanceColor, n); }
    this.head.material.color.copy(head); this.tail.material.color.copy(tail);
  }
  // the far cars' lamp boxes as bright as the close cars' own lamps (city-cars.js lampMat: their glow, and a share of the
  // light on their glass): they were brighter and not tone mapped, so a car's lamps jumped in brightness each time it
  // swapped between the two as it came near or went away (Parcel Dash's car lights flickered on a Galaxy Z Fold)
  lampLooks(night) {
    const L = this._looks ||= { head: new Color(), tail: new Color(), brake: new Color(), base: new Color(), k: 1 }, lit = .25 * (1 - night * .6);
    L.head.copy(LAMP.glowHead).multiplyScalar(.05 + night * 3.2).add(L.base.copy(LAMP.head).multiplyScalar(lit));   // (colours made once: read from text each frame, they were a good part of drawing the cars)
    L.tail.copy(LAMP.glowTail).multiplyScalar(.1 + night * 1.6).add(L.base.copy(LAMP.tail).multiplyScalar(lit));
    L.brake.copy(LAMP.glowTail).multiplyScalar(2.2 + night * 1.4).add(L.base.copy(LAMP.tail).multiplyScalar(lit));
    L.k = L.brake.r / Math.max(1e-3, L.tail.r);   // (a braking car's tail boxes: its colour times this)
    return L;
  }
  /** The light bars of police cars (made when the first is added; Wanted makes them up front, so their shaders are built before play). */
  lightBars() {
    if (this.bars) return this.bars;
    const mk = (col, x) => { const m = new InstancedMesh(barGeo(x), new MeshBasicMaterial({ color: col, toneMapped: false }), EXTRA); m.count = 0; m.frustumCulled = false; m.castShadow = false; m.instanceMatrix.setUsage(DynamicDrawUsage); m.instanceColor = new InstancedBufferAttribute(new Float32Array(EXTRA * 3).fill(1), 3); m.name = 'light bar'; this.city.group.add(m); return m; };
    // (and a police car as cars.take() gives one, hidden: its shaders built with the rest, so taking one builds none)
    if (this.fleet && !this.city.group.getObjectByName('police car shaders')) { const w = vehicle(...PATROL.car); w.name = 'police car shaders'; w.visible = false; this.city.group.add(w); }
    return (this.bars = [mk('#ff2a2a', -.27), mk('#2a5cff', .27)]);
  }
  drawBars(night) {
    const [r, b] = this.bars, F = this.fleet, t = this.city.t; let n = 0;
    for (const c of this.list) {
      if (!c.police || n >= EXTRA) continue;
      const kit = F ? F.kits[c.style] : null, isPol = kit?.style === 'police';
      const top = kit ? kit.size.height : c.kind === 'van' ? 2.0 : 1.42;
      carMatrix(c); _m.multiply(_m2.makeTranslation(0, isPol ? top - .055 : top + .05, isPol ? -.205 : -.15));
      r.setMatrixAt(n, _m); b.setMatrixAt(n, _m);
      const ph = (t * 3.3 + c.id * .37) % 1, on = c.siren ? 1 : 0, k = .35 + night * 2.2;
      r.setColorAt(n, _c.setScalar(on && ph < .5 ? 2.2 + k : .18)); b.setColorAt(n, _c.setScalar(on && ph >= .5 ? 2.2 + k : .18));
      n++;
    }
    for (const m of this.bars) { m.count = n; if (n) { sendUsed(m.instanceMatrix, n); sendUsed(m.instanceColor, n); } }
  }
  /**
   * The cars within r of p, nearest first. o: parked (true: the cars parked along the kerbs too, { parked: true, x, z,
   * heading, len, wid, style, colour }), police (false: none of the police's), moving (false: only the parked ones).
   * The nearest of cars.near(me, 4, { parked: true }) is the one to get into: cars.take() takes any of them.
   */
  near(p, r, { parked = false, police = true, moving = true } = {}) {
    const pz = p.z ?? p.y, out = moving ? this.list.filter(c => (police || !c.police) && Math.hypot(c.x - p.x, c.z - pz) <= r) : [];
    if (parked && this.city.parkedNear) for (const c of this.city.parkedNear(p.x, pz, r)) out.push(c);
    return out.sort((a, b) => Math.hypot(a.x - p.x, a.z - pz) - Math.hypot(b.x - p.x, b.z - pz));
  }
  /** Whether a circle at x, z of radius r overlaps car c's body. */
  overlaps(c, x, z, r = .5) {
    const rx = x - c.x, rz = z - c.z, fx = Math.sin(c.heading), fz = Math.cos(c.heading), along = rx * fx + rz * fz, lat = rx * fz - rz * fx;
    const dx = Math.max(Math.abs(lat) - c.wid / 2, 0), dz = Math.max(Math.abs(along) - c.len / 2, 0); return dx * dx + dz * dz <= r * r;
  }
  /**
   * A car taken out of the traffic: a gs.models vehicle where it was, in its style and colour, with one of the city's people
   * sat at the wheel (driver: false for none), so a game can car.pull('driver', player) or car.enter(player). It is the game's
   * from then on (give it physics, or drive it by hand); the traffic goes on without it. c can be any car of near(): one in
   * the traffic, one parked along the kerb (no one in it; its parked copy and its body in the World3D go), or a police car
   * (a police car of gs.models with its light bar: siren() works; the police let it go). It is told in city.events as
   * { kind: 'carjack', at, car: c, vehicle, by, police, parked } (by: who took it, o.by, the player's when not given:
   * gs.city Wanted counts it as a theft, or a crime against the police). null if c isn't one of the city's.
   */
  take(c, { driver = true, by = null } = {}) {
    if (c?.parked) return this.city.unpark?.(c, { by }) ?? null;
    const i = this.list.indexOf(c); if (i < 0) return null;
    this.list.splice(i, 1); for (const o of this.list) if (o.ahead === c) o.ahead = null;
    if (c.body) { c.body.remove(); c.body = null; this.loose--; }
    const car = takenCar(this, c);
    this.fleet?.freeSlot(c);   // (its far copy's place, for the next car added)
    this.city.group.add(car); car.updateMatrixWorld(true);
    if (driver && !c.police && !c.empty) { const who = cityDriver(c.id ?? c.slot ?? 0, this.city.opts.lean); this.city.group.add(who); car.putIn(who, 'driver'); }
    this.city.event({ kind: 'carjack', at: { x: c.x, z: c.z }, car: c, vehicle: car, by, police: !!c.police, parked: false });
    return car;
  }
  /** The first car whose body overlaps a circle at p of radius r (or null). */
  hit(p, r = .5) {
    const pz = p.z ?? p.y;
    for (const c of this.list) { const rx = p.x - c.x, rz = pz - c.z; if (rx * rx + rz * rz > 16 + r * r * 4 + 8 * r) continue; if (this.overlaps(c, p.x, pz, r)) return c; }
    return null;
  }
  /** Knocks a car to a stop for a moment (after a knock; crash() for a real crash). */
  bump(c, seconds = 1.6) { if (c.mode === 'lane') { c.v = 0; c.stun = seconds; } else if (c.mode === 'chase') { c.v *= .3; } return c; }
}
/**
 * A car of a traffic as a gs.models vehicle where it is (its copy among the traffic's taken away): in its style and colour,
 * a police car as a police car of gs.models (its light bar flashing when the car's siren was on). Kit use (Traffic.take, a big city's).
 */
export function takenCar(T, c) {
  let car;
  if (c.police) {
    T.fleet?.real(c);   // (its copies gone; the shape is the police car's own)
    car = vehicle('car', { style: 'police', colour: '#' + new Color(c.colour ?? '#e6e8ea').getHexString(), seed: c.id | 0 });
    car.siren?.(!!c.siren);
  } else car = T.fleet ? T.fleet.real(c) : vehicle('car', { style: c.kind === 'van' ? 'van' : c.taxi ? 'taxi' : 'saloon', colour: '#' + new Color(c.colour ?? '#888888').getHexString() });
  car.position.set(c.x, c.y || 0, c.z); car.rotation.y = c.heading + Math.PI;
  return car;
}
export const POLICE_PAINT = '#1b2a4c';
const clampN = (v, a, b) => Math.max(a, Math.min(b, v)), _m2 = new Matrix4(), _qq = new Quaternion();
// a car's place, turn (and tilt, when it has crashed) and size as _m
function carMatrix(c, scale = _s) {
  if (c.q) _qq.set(c.q.x, c.q.y, c.q.z, c.q.w); else _qq.setFromAxisAngle(_up, c.heading);
  return _m.compose(_p.set(c.x, c.y || 0, c.z), _qq, scale);
}
// a car going round the curve through a junction
function laneTurnMove(T, c, target, dt) {
  const dv = target - c.v; c.braking = dv < -.5; c.v = Math.max(0, c.v + Math.max(-10 * dt, Math.min(3.6 * dt, dv)));
  const R = c.turn; R.u += c.v * dt / R.len;
  if (R.u >= 1) { c.edge = R.next.e; c.lane = R.next.k; c.lat = c.latTo = c.lane; c.s = T.ends(c.edge)[0] + (R.u - 1) * R.len; c.turn = null; T.place(c); }
  else { const p = bez(R.p0, R.p1, R.p2, R.u), d = bezD(R.p0, R.p1, R.p2, R.u); c.x = p.x; c.z = p.z; c.heading = Math.atan2(d.x, d.z); }
}
const bez = (a, b, c, t) => { const u = 1 - t; return { x: u * u * a.x + 2 * u * t * b.x + t * t * c.x, z: u * u * a.z + 2 * u * t * b.z + t * t * c.z }; };
const bezD = (a, b, c, t) => ({ x: 2 * (1 - t) * (b.x - a.x) + 2 * t * (c.x - b.x), z: 2 * (1 - t) * (b.z - a.z) + 2 * t * (c.z - b.z) });

/* ---------- people ---------- */

const torsoGeo = () => mergeGeometries([coloured(at(new BoxGeometry(.46, .62, .26), 0, 1.2, 0), '#ffffff'), coloured(at(new BoxGeometry(.12, .56, .14), -.3, 1.18, 0), '#ffffff'), coloured(at(new BoxGeometry(.12, .56, .14), .3, 1.18, 0), '#ffffff')]);
const headGeo = () => coloured(at(new IcosahedronGeometry(.13, 1), 0, 1.66, 0), '#ffffff');
const legGeo = () => coloured(at(new BoxGeometry(.16, .86, .18), 0, -.43, 0), '#ffffff');   // hangs from the hip, so it swings

// the people of a city on a Next Gen view (a gs.props.Crowd of sculpted people; no strands: a crowd has none)
// (twelve people as a town's pavements have them, each from a seed: their faces, builds and hair the real look's, dressed as people are today,
// tees and hoodies, jeans, jackets open over them, trainers; gs.models.human.street)
// On a PC or a top handheld, where the open city runs: twelve with real faces (a real face takes about nine seconds to sculpt, a plain one one).
// On a phone: six in the same clothes with plain faces, which sculpt in about the time the six plain people in one skin-tight top did. Which
// is settled the first time it is asked, so a city's people stay the same people all the while it runs.
let FOLK = null;
const folkOf = () => FOLK ||= phoneClass() === 'top' && (speed.desktop || speed.handheld) ? Array.from({ length: 12 }, (_, i) => human.street(31 + i)) : Array.from({ length: 6 }, (_, i) => human.street(31 + i, { look: 'clean' }));
/** One of the city's people as a full person (gs.models human), for the wheel of a car taken from the traffic. */
// (lean: City option lean, the person kept at the middle level of detail with no fade between levels)
export const cityDriver = (i = 0, lean = false) => { const F = folkOf(), h = human(F[Math.abs(i | 0) % F.length]); if (lean) { h.lod = 1; h.userData.noFade = true; } return h; };
// Only a card opening with these middle meshes can use the app's table.
// Start once across make retries. A late answer can never delay or change
// a crowd that has already started building its own triangles.
const streetReads = new WeakMap();
function prepareIndices(crowd) {
  if (!bundledStreet || !crowd?.lean || crowd.crowdLod !== 1 || !loading() || !currentOwner() ||
      memory.level >= 2 || !canReadCast() || typeof AbortController !== 'function' || folkOf().length !== 6) return;
  const scope = lifetime(currentOwner());
  if (streetReads.has(scope)) return;
  const abort = new AbortController(), job = { abort };
  streetReads.set(scope, job);
  const off = scope.onRelease(() => abort.abort());
  readStreet(bundledStreet, abort).then(indices => {
    if (!abort.signal.aborted && memory.level < 2) job.indices = indices;
  }).catch(() => {}).finally(off);
}
function takeIndices() {
  if (!currentOwner()) return;
  const scope = lifetime(currentOwner()), job = streetReads.get(scope);
  if (!job) return;
  streetReads.set(scope, null);
  job.abort.abort();
  return job.indices;
}
// A larger cast can still be loading after all the street people arrive.
// Bake their poses in that gap. Only the same card can take this crowd on
// a later make pass. Leaving before the handoff frees the detached group.
const openingCrowds = new WeakMap();
function preparedCrowd(card, lean, crowdLod) {
  const prior = openingCrowds.get(card);
  if (!prior || prior.lean === lean && prior.crowdLod === crowdLod) return prior;
  // A different detail setting on retry must neither reuse the wrong
  // shapes nor keep an unused second cast alive until the next swipe.
  prior.off(); openingCrowds.delete(card); prior.crowd.dispose();
}
export function prepareCityCrowd(lean = false, crowdLod = 0) {
  const card = currentOwner();
  if (!card) return;
  const prior = preparedCrowd(card, lean, crowdLod);
  if (prior) return prior.crowd;
  cityFolkNeed();
  const crowd = buildCrowd(null, lean, crowdLod);
  const off = lifetime(card).onRelease(() => { openingCrowds.delete(card); crowd.dispose(); });
  openingCrowds.set(card, { crowd, lean, crowdLod, off });
  return crowd;
}
/** The sculpted people a city's pavements are full of, as one gs.props Crowd (a big city's districts share one: gs.city Metro); its folk and sizes are the figures it was made from (city-life.js promote). */
export function cityCrowd(view, lean = false, crowdLod = 0) {
  const card = currentOwner(), ready = preparedCrowd(card, lean, crowdLod);
  if (ready) {
    attachCrowd(ready.crowd, view);
    ready.off(); openingCrowds.delete(card);
    return ready.crowd;
  }
  return buildCrowd(view, lean, crowdLod);
}
function buildCrowd(view, lean, crowdLod) {
  // Crowd uses lods directly. In a lean city, even a promoted twin stays
  // at level 1 (city-life.js leanBody), so none use the extra near mesh.
  const folk = folkOf().map(o => {
    const h = lean && crowdLod === 1 ? middleHuman(o) : human(lean ? { ...o, bakedNear: false } : o);
    addMoves(h.rig);
    return h;
  }), sizes = folk.map(h => h.scale.y || 1);
  const indices = lean && crowdLod === 1 ? takeIndices() : null;
  const crowd = new Crowd(view, { of: folk, street: true, moves: ['idle', 'walk', 'run', 'downed', 'sit', 'talk', 'phone', 'cower', 'drive', 'film', 'cheer', 'hawk', 'brolly', 'brollyStand'], far: 140 }, indices);
  if (crowdLod === 1) crowd.minLod = 1;
  folk.forEach((h, i) => h.scale.setScalar(sizes[i])); crowd.folk = folk; crowd.sizes = sizes;
  // each member in colours of its own over its figure's clothes and hair (the same seed, the same colours: a person looks the same each time
  // they are seen, in the crowd, at the wheel or close up as a full person), so a dozen sculpted people read as a town of them
  const F = folkOf(); crowd.wearOf = (kind, seed) => human.streetWear(F[kind], seed);
  return crowd;
}
/** What a city's people are sculpted from: await this before making a crowd of them (cityCrowd). */
export const cityFolkReady = () => human.ready(folkOf());
export const cityFolkNeed = () => human.need(folkOf());
/**
 * The people of a city: they walk round the pavements, wait for the green man and cross at the corners, stop to
 * chat, phone, sit and look in windows, come to look at a crash and phone it in, jump out of the way, and (the
 * nearest few, on a Next Gen view) are full people who stumble and fall when hit (city-life.js).
 */
export class People {
  constructor(city, count) {
    this.city = city; this.plan = city.plan; this.max = count; this.list = []; this.R = rng(city.seed * 17 + 3); this.radius = 100;
    this.fulls = new Set(); this.pickT = 0; this.fullMax = null;
    // sculpted people as one crowd on a Next Gen view (City option crowd); figures of boxes elsewhere
    this.crowd = city.opts.crowd ? city.sharedCrowd || cityCrowd(city.view, city.opts.lean, city.opts.crowdLod) : null; this.ownCrowd = !!this.crowd && !city.sharedCrowd;
    this.folk = this.crowd?.folk || null; this.sizes = this.crowd?.sizes || null;
    this.members = []; this.spread = 50;
    if (this.crowd) { this.radius = 75; this.spread = 32; }   // (more of them, closer round the player: busy pavements where you are)
    // (umbrellas up in the rain, and the hawkers at the market stalls: Next Gen only, with the crowd)
    this.brollies = this.crowd && city.opts.brollies !== false ? new Brollies(city.group, count + 32) : null; this.hawks = [];
    if (this.crowd) return;
    const skin = mat('people', () => new MeshStandardMaterial({ vertexColors: true, roughness: .8 }));
    const n = Math.max(1, count), mk = (g, k) => { const m = new InstancedMesh(g, skin, n * k); m.count = 0; m.castShadow = true; m.frustumCulled = false; m.instanceMatrix.setUsage(DynamicDrawUsage); m.instanceColor = new InstancedBufferAttribute(new Float32Array(n * k * 3), 3); city.group.add(m); return m; };
    this.torso = mk(torsoGeo(), 1); this.head = mk(headGeo(), 1); this.legs = mk(legGeo(), 2);
  }
  // (a block's ring is the same every time: kept, as everyone walking round it asks for it twice a frame)
  ring(b) { let r = (this.rings ||= new WeakMap()).get(b); if (!r) { const i = b.sw / 2; r = [[b.x0 + i, b.z0 + i], [b.x1 - i, b.z0 + i], [b.x1 - i, b.z1 - i], [b.x0 + i, b.z1 - i]]; this.rings.set(b, r); } return r; }
  perim(b) { return 2 * (b.x1 - b.x0 - b.sw) + 2 * (b.z1 - b.z0 - b.sw); }
  // the point s metres round a block's pavement (from its north-west corner, clockwise seen from above), and which corner is next
  at(b, s, out = {}) {
    const r = this.ring(b), w = r[1][0] - r[0][0], d = r[2][1] - r[1][1], L = 2 * (w + d); s = ((s % L) + L) % L;
    const seg = s < w ? 0 : s < w + d ? 1 : s < 2 * w + d ? 2 : 3, base = seg === 0 ? 0 : seg === 1 ? w : seg === 2 ? w + d : 2 * w + d, len = seg % 2 ? d : w, a = r[seg], c = r[(seg + 1) % 4], f = (s - base) / len;
    out.x = a[0] + (c[0] - a[0]) * f; out.z = a[1] + (c[1] - a[1]) * f; out.seg = seg; out.toCorner = len - (s - base); out.L = L;
    const cs = out.cs ||= [0, 0, 0, 0]; cs[0] = 0; cs[1] = w; cs[2] = w + d; cs[3] = 2 * w + d;   // (where each corner is round the ring)
    return out;
  }
  reset(focus) {
    for (const p of [...this.fulls]) demote(this, p);
    if (this.city.opts.farPoses) resetPoses(this);
    this.list.length = 0; if (this.out) this.out.length = 0; this.R = rng(this.city.seed * 17 + 3); for (let i = 0; i < this.max; i++) { const p = this.spawn(focus, 0); if (p) this.list.push(p); }
    if (this.crowd) {
      if (this.ownCrowd) this.crowd.clear(); else for (const m of [...this.members, ...this.hawks]) this.crowd.remove(m);
      this.members = this.list.map(p => this.crowd.add({ x: p.x, y: this.yOf(p), z: p.z, kind: p.kind, move: 'walk', size: p.h, wear: this.wearOf(p) }));
      this.hawks = hawkersOf(this.plan, this.folk.length).map((h, i) => this.crowd.add({ ...h, move: this.crowd.kinds[0].plan.hawk ? 'hawk' : 'idle', wear: this.crowd.wearOf?.(h.kind, this.city.seed * 7919 + 50000 + i) }));   // (one behind each market stall, calling out)
    }
    this.draw();
  }
  // the colours someone wears over their figure's clothes, from who they are (kept while they are out of the city: thinTick)
  wearOf(p) { return p.wear ||= this.crowd?.wearOf?.(p.kind, this.city.seed * 7919 + p.id) ?? null; }
  spawn(focus, min, keep = null) {
    const R = this.R, B = this.plan.blocks;
    for (let tries = 0; tries < 80; tries++) {
      const b = B[R() * B.length | 0], s = R() * this.perim(b), p = this.at(b, s);
      const d = Math.hypot(p.x - focus.x, p.z - focus.z); if (d > this.radius || d < min || (!min && R() > Math.exp(-d / this.spread))) continue;
      return { id: this.nextId = (this.nextId || 0) + 1, block: b, s, dir: R() < .5 ? 1 : -1, side: (R() - .5) * 1.4, speed: 1.1 + R() * .5, x: p.x, z: p.z, heading: 0, kind: keep?.kind ?? (R() * (this.folk?.length || folkOf().length) | 0),
        shirt: R.pick(SHIRTS), pants: R.pick(PANTS), skin: R.pick(SKIN), h: .92 + R() * .16, phase: R() * 6, wait: 0, cross: null, panic: 0, down: 0, fall: 0, fx: 0, fz: 0,
        offset: 0, pace: 1, pass: 0, act: null, free: null, full: keep?.full ?? null, seat: null, calling: null, think: 2 + R() * 8, look: 0, waitFor: null };
    }
    return null;
  }
  /** The share of the city's people out walking (the budget governor, City sheds; 1: all of them): as Traffic.thin, one a frame, well away from the player. */
  thin(k = 1) { this.share = Math.max(0, Math.min(1, +k || 0)); this.out ||= []; return this; }
  thinTick(focus) {
    const want = Math.round(this.max * (this.share ?? 1)), out = this.out;
    if (this.list.length > want) {
      let far = -1, fd = THIN_FAR * .6;
      this.list.forEach((p, i) => { if (p.full || p.down > 0 || p.seat || p.calling) return; const d = Math.hypot(p.x - focus.x, p.z - focus.z); if (d > fd) { fd = d; far = i; } });
      if (far < 0) return;
      const [p] = this.list.splice(far, 1); out.push(p);
      if (this.crowd) { const [m] = this.members.splice(far, 1); if (m) this.crowd.remove(m); }
    } else if (this.list.length < want && out.length) {
      const p = out.pop(), n = this.spawn(focus, this.radius * .5, p); if (!n) { out.push(p); return; }
      Object.assign(p, n, { id: p.id }); this.list.push(p);
      if (this.crowd) this.members.push(this.crowd.add({ x: p.x, y: this.yOf(p), z: p.z, kind: p.kind, move: 'walk', size: p.h, wear: this.wearOf(p) }));
    }
  }
  // Snapshot pavement traffic before anyone moves. Opposing walkers pass
  // on their own right. A faster follower eases off behind a slower walker.
  pavement(dt) {
    const lanes = this._lanes ||= new Map();
    for (const lane of lanes.values()) lane.length = 0;
    for (const p of this.list) {
      p.pace = 1; p.pass = 0;
      if (p.act || p.free || p.cross || p.down > 0 || p.panic > 0 || p.full?.react.busy) continue;
      let lane = lanes.get(p.block);
      if (!lane) lanes.set(p.block, lane = []);
      lane.push(p);
    }
    for (const [block, lane] of lanes) {
      if (lane.length < 2) continue;
      const length = this.perim(block);
      for (const p of lane) {
        if (p.wait > 0) continue;
        for (const other of lane) {
          if (p === other) continue;
          let gap = ((other.s - p.s) * p.dir) % length;
          if (gap < -1) gap += length; else if (gap > length - 1) gap -= length;
          if (gap > 3.5) continue;
          if (p.dir !== other.dir) {
            p.pass = Math.max(p.pass, Math.min(1, (3.5 - gap) * .55));
          } else if (gap >= 0 && gap < 1.9 && (gap > 0 || p.id > other.id)) {
            p.pace = Math.min(p.pace, Math.max(0, (gap - .72) / 1.18));
          }
        }
      }
    }
    const blend = 1 - Math.exp(-5 * dt);
    for (const p of this.list) {
      const aim = p.side * .5 * (1 - p.pass) - p.dir * .39 * p.pass;
      p.offset = (p.offset || 0) + (aim - (p.offset || 0)) * blend;
    }
  }
  walkTo(p, x, z, dt) {
    const dx = x - p.x, dz = z - p.z, distance = Math.hypot(dx, dz);
    if (distance > 1e-6) {
      const turn = Math.atan2(dx, dz) - p.heading;
      p.heading += Math.atan2(Math.sin(turn), Math.cos(turn)) * (1 - Math.exp(-14 * dt));
      p.phase += distance * 4.4;
    }
    p.x = x; p.z = z;
  }
  update(dt, focus, t) {
    if ((this.share ?? 1) < 1 || this.out?.length) this.thinTick(focus);
    const city = this.city, P = this.plan, D = dangers(this);
    react(this, city.events);
    this.pavement(dt);
    for (const p of this.list) {
      if (p.full?.react.busy) continue;   // (stumbling or down as a full person: fullStep moves them)
      if (p.down > 0) {   // knocked over: lies there a moment, then gets up and hurries off
        p.down -= dt; p.fall = Math.min(1, p.fall + dt * 5); if (p.down <= 0) { p.panic = 3; }
        continue;
      }
      p.fall = Math.max(0, p.fall - dt * 3);
      if (D.length && (p.look -= dt) <= 0) { p.look = .1; if (dodge(this, p, D)) continue; }
      const run = p.panic > 0 ? 2.8 : 1; p.panic = Math.max(0, p.panic - dt);
      const v = p.speed * run;
      if (lifeStep(this, p, dt)) { p.phase += (p.free ? v : 0) * dt * 4.4; }
      else if (p.cross) {   // crossing the road on the zebra
        const c = p.cross; c.u += v * dt / c.len; const u = Math.min(1, c.u);
        const nx = c.ax + (c.bx - c.ax) * u, nz = c.az + (c.bz - c.az) * u; this.walkTo(p, nx, nz, dt);
        if (c.u >= 1) { p.block = c.to; p.s = c.s; p.cross = null; }
      } else if (p.wait > 0) {
        p.wait -= dt;
        const c = p.waitFor, n = P.nodes[c.node];
        if (city.signal(n, c.axis, t) === 'g' && city.signalLeft(n, c.axis, t) > 4) { p.wait = 0; p.cross = c.go; }
        else if (p.wait <= 0) p.waitFor = null;
      } else {
        const before = this.at(p.block, p.s, this._was ||= {}); p.s += v * dt * p.dir * p.pace; const q = this.at(p.block, p.s, this._now ||= {});   // (two answers kept for this, read only here)
        // came to a corner: now and then cross to the next block, when the lights say so
        if (q.seg !== before.seg && p.panic <= 0 && this.R() < .45) {
          const corner = p.dir > 0 ? q.seg : before.seg, go = this.crossing(p.block, corner, p.dir);
          if (go) { p.s = before.cs[corner]; const pos = this.at(p.block, p.s, before); p.x = pos.x; p.z = pos.z; const n = P.nodes[go.node];
            if (city.signal(n, go.axis, t) === 'g' && city.signalLeft(n, go.axis, t) > 4) p.cross = go.go; else { p.wait = 18; p.waitFor = go; } continue; }
        }
        const sx = q.seg % 2 === 0 ? 0 : (q.seg === 1 ? 1 : -1), sz = q.seg % 2 === 1 ? 0 : (q.seg === 0 ? -1 : 1);   // out towards the road
        // Return gradually to the centre line at either end of a pavement.
        const edge = Math.min(q.toCorner, ((p.s % q.L + q.L) % q.L) - q.cs[q.seg]);
        const offset = p.offset * Math.min(1, edge / 1.35);
        const nx = q.x + sx * offset, nz = q.z + sz * offset;
        this.walkTo(p, nx, nz, dt);
        ambient(this, p, dt, q);
      }
      if (Math.hypot(p.x - focus.x, p.z - focus.z) > this.radius + 15 && !p.full) this.vanish(p, focus);
    }
    fullStep(this, dt);
  }
  // someone gone (too far off, or in at a door): back somewhere else round the player, out of sight
  vanish(p, focus = this.city.focus || this.city.start) {
    if (p.full) demote(this, p);
    p.watching = null;
    const n = this.spawn(focus, this.radius * .5, p); if (n) Object.assign(p, n, { id: p.id }); else { p.act = p.free = null; }
    return p;
  }
  /** Someone at x, z (on their feet, walking off from there): the city's furthest person from the player, brought here. Returns them. */
  join(x, z) {
    const f = this.city.focus || this.city.start; let far = null, fd = -1;
    for (const p of this.list) { if (p.full || p.down > 0) continue; const d = Math.hypot(p.x - f.x, p.z - f.z); if (d > fd) { fd = d; far = p; } }
    if (!far) return null;
    Object.assign(far, { x, z, act: null, free: null, cross: null, wait: 0, waitFor: null, panic: 0, down: 0, fall: 0, seat: null, calling: null });
    return far;
  }
  // how high someone stands: on the kerb, the road, or a bench's seat
  yOf(p) { const g = this.city.hy(p.x, p.z); if (p.act?.move === 'sit') return g + KERB - .02; return p.cross ? g : p.free || p.act ? this.city.ground(p.x, p.z) || 0 : g + KERB; }
  // the zebra crossing straight on from this block's corner (0 NW, 1 NE, 2 SE, 3 SW) for someone walking
  // round it in dir (1: clockwise seen from above), to the block across the road
  crossing(b, corner, dir) {
    const P = this.plan, alongX = dir > 0 ? corner % 2 === 1 : corner % 2 === 0;
    const east = corner === 1 || corner === 2, south = corner === 2 || corner === 3;
    const ni = alongX ? b.i + (east ? 1 : -1) : b.i, nj = alongX ? b.j : b.j + (south ? 1 : -1);
    if (ni < 0 || nj < 0 || ni >= P.nx || nj >= P.nz) return null;
    const nb = P.blocks[ni * P.nz + nj], arrive = alongX ? [1, 0, 3, 2][corner] : [3, 2, 1, 0][corner];
    const r = this.ring(b)[corner], r2 = this.ring(nb)[arrive], node = (b.i + (east ? 1 : 0)) * (P.nz + 1) + b.j + (south ? 1 : 0);
    return { node, axis: alongX ? 'x' : 'z', go: { ax: r[0], az: r[1], bx: r2[0], bz: r2[1], len: Math.hypot(r2[0] - r[0], r2[1] - r[1]), u: 0, to: nb, s: this.at(nb, 0).cs[arrive] } };
  }
  draw(dt = 0) {
    if (this.crowd) {   // (a member stands on the kerb's top, or the road when crossing; it walks, runs from a scare, waits, does what it stopped to do, or lies where it was knocked)
      const plan = this.crowd.kinds[0].plan, B = this.brollies, wx = B && this.city.weather?.(), wet = !!wx && (wx.rain ?? 0) > .15 && !!plan.brolly;
      B?.begin();
      this.list.forEach((p, i) => {
        const m = this.members[i]; if (!m) return;
        m.x = p.x; m.z = p.z; m.y = this.yOf(p); m.turn = p.heading; m.size = p.h; m.hide = !!p.full;
        let mv = p.down > 0 ? 'downed' : p.act ? p.act.move : p.wait > 0 || p.pace < .07 ? 'idle' : p.panic > 0 ? 'run' : 'walk';
        if (wet && !p.full && (mv === 'walk' || mv === 'idle') && carries(p)) { mv = mv === 'walk' ? 'brolly' : 'brollyStand'; B.add(m.x, m.y, m.z, p.heading, p.h * (this.sizes?.[p.kind] || 1), p.id, mv !== 'brolly'); }   // (umbrellas up)
        m.move = plan[mv] ? mv : 'idle';
      });
      B?.end();
      if (this.ownCrowd) this.crowd.update(dt); return;   // (a crowd shared by a big city's districts is moved once a frame by the big city)
    }
    const T = this.torso, Hd = this.head, L = this.legs, e = this._e ||= new Object3D(), leg = this._leg ||= new Object3D();
    this.list.forEach((p, i) => {
      const still = p.down > 0 || p.wait > 0 || p.pace < .07 || !!p.act, bob = still ? 0 : Math.abs(Math.sin(p.phase)) * .05, sc = p.h, sit = p.act?.move === 'sit';
      e.position.set(p.x, bob + this.city.hy(p.x, p.z) + (p.cross ? 0 : KERB) - (sit ? .42 : 0) - (p.act?.move === 'cower' ? .4 : 0), p.z); e.rotation.set(0, p.heading, 0); e.scale.setScalar(sc);
      if (p.fall > 0) { e.rotateX(p.fall * Math.PI / 2 * .95); e.position.y += p.fall * .1; }
      e.updateMatrix(); T.setMatrixAt(i, e.matrix); Hd.setMatrixAt(i, e.matrix);
      T.setColorAt(i, _c.set(p.shirt)); Hd.setColorAt(i, _c.set(p.skin));
      const swing = still ? 0 : Math.sin(p.phase) * .55;
      for (const k of [0, 1]) {
        leg.position.set((k ? .12 : -.12), .88, 0); leg.rotation.set(sit ? -1.5 : k ? swing : -swing, 0, 0);
        leg.updateMatrix(); _m.multiplyMatrices(e.matrix, leg.matrix); L.setMatrixAt(i * 2 + k, _m); L.setColorAt(i * 2 + k, _c.set(p.pants));
      }
    });
    for (const [m, k] of [[T, 1], [Hd, 1], [L, 2]]) { m.count = this.list.length * k; sendUsed(m.instanceMatrix, m.count); sendUsed(m.instanceColor, m.count); }
  }
  near(p, r) { const pz = p.z ?? p.y; return this.list.filter(q => Math.hypot(q.x - p.x, q.z - pz) <= r).sort((a, b) => Math.hypot(a.x - p.x, a.z - pz) - Math.hypot(b.x - p.x, b.z - pz)); }
  /** The first person standing within r of p (or null; people lying down don't count). */
  hit(p, r = .5) { const pz = p.z ?? p.y; for (const q of this.list) if (q.down <= 0 && Math.hypot(q.x - p.x, q.z - pz) < r + .3) return q; return null; }
  /** Everyone within r of p runs (for t seconds): an alarm, a crash, a big noise. */
  scare(p, r = 15, t = 4) { for (const q of this.near(p, r)) { if (q.down > 0) continue; q.panic = t; q.wait = 0; q.waitFor = null; if (q.act && q.act.move !== 'cower') { q.act = null; q.seat = null; toRing(this, q); } const away = (Math.sin(q.heading) * (q.x - p.x) + Math.cos(q.heading) * (q.z - (p.z ?? p.y))); if (away < 0 && !q.cross && !q.free) q.dir = -q.dir; } return this; }
  /** Everyone within r of a bang ducks a moment, then runs (city.event({ kind: 'bang', at }) does it too). */
  cower(p, r = 30) { cower(this, p, r); return this; }
  /**
   * Knocks someone over (they fall the way of dx, dz, lie a moment and hurry off): cartoon bumps, no harm done. o.speed
   * (metres a second: how hard; 4 by default), o.by (who did it: in the 'knock' event). Near the camera on a Next Gen
   * view they are a full person first, and stagger or fall as a body does (a ragdoll after city.solid(world)).
   */
  knock(q, dx = 0, dz = 1, seconds = 2.2, o = {}) {
    if (!q || q.down > 0 || q.full?.react.busy) return q;
    const l = Math.hypot(dx, dz) || 1, sp = clamp01(o.speed ?? 4, 1.5, 12);
    this.city.event({ kind: 'knock', at: { x: q.x, z: q.z }, person: q, by: o.by ?? null, power: sp });
    q.act = null; q.free = null; q.seat = null; q.calling = null; q.cross = null; q.wait = 0;
    const cam = this.city.view.cam?.position, full = this.crowd && cam && Math.hypot(q.x - cam.x, q.z - cam.z) < 30 ? promote(this, q) : null;
    if (full) { full.react.hit([dx / l * sp * .6, .4, dz / l * sp * .6], { x: q.x, y: (this.yOf(q) + .95) * q.h, z: q.z }); q.down = .3; q.heading = Math.atan2(dx, dz); return q; }
    q.down = seconds; q.heading = Math.atan2(dx, dz); return q;
  }
  /**
   * A ring gathers to watch something (a fight in the street): up to n people (14) from within 45 m walk over and stand r
   * metres round it (4.5), two deep if need be, facing it for t seconds (12), some filming on their phones, some cheering.
   * Call it again while it goes on (the same spot, within 3 m) to keep them there. city.event({ kind: 'fight', at }) does it too.
   */
  gather(at, o) { return gather(this, at, o); }
  /** Who can see a point (within r metres, nothing in between, on their feet), nearest first. */
  witness(at, r = 30) { return witness(this, at, r); }
  /** Has someone look at a point and phone it in (a 'call' event with about when they finish). */
  report(p, at, about = null) { return report(this, p, at, about); }
  /** The driver of a car gets out and stands looking at it, then calls it in. */
  fromCar(car) { return fromCar(this, car); }
  /** Takes someone out of the crowd as a full person ({ body (a gs.models.human), react (gs.characters Reactions) }); Next Gen views only. */
  promote(p) { return promote(this, p); }
  /** Back into the crowd. */
  demote(p) { demote(this, p); return this; }
}
const clamp01 = (v, a, b) => Math.max(a, Math.min(b, v));

/* ---------- the city ---------- */

const CYCLE = 26, GREEN = 10, AMBER = 2.5, HALF = 13;
export const TIER = { top: 1, mid: .65, low: .4 };
// the far city's wall colours (city-far.js): each facade the style uses, as often as it is picked (glass towers by their glass, a
// little lighter, as they look from afar), or the houses' paints
// the budget governor's steps (City sheds): the share of the people and cars kept, and how far round the player street lamps are lit (m)
const THIN = [1, .6, .35], LAMP_REACH = [70, 45, 28], SIGN_REACH = [35, 18, 0], THIN_FAR = 60;   // (THIN_FAR: m from the player a car is parked out at; people at .6 of it)
/**
 * The plans' buildings (every part a box) and the far stand-ins' boxes, for the view's distance field (gs.hd v.distanceField,
 * field.js): { boxes: Float32Array of field.js BOX numbers each (world metres, then a linear colour: the wall with its windows),
 * count }.
 */
export function fieldBoxesOf(plans, skylines = []) {
  const out = [], c = new Color();
  for (const P of plans) for (const b of P.buildings) {
    const F = FACADES[b.facade]; c.set(b.colour || F.wall || F.glass); if (!F.wall) c.lerp(C(F.trim), .3);   // (a curtain wall: its glass and its frame)
    c.multiplyScalar(F.kind === 'curtain' ? .9 : .8);   // (the windows, darker than the wall)
    for (const p of b.parts) out.push(p.x0, p.y0 - .3, p.z0, p.x1, p.y1, p.z1, c.r, c.g, c.b);
  }
  for (const sk of skylines) if (sk?.boxes) for (let i = 0; i < sk.boxes.length; i++) out.push(sk.boxes[i]);
  return { boxes: new Float32Array(out), count: out.length / 9 };
}
export function farColours(S) {
  if (S.houses) return HOUSE_COLOURS;
  const out = [];
  for (const [name, w] of Object.entries(S.facades || {})) {
    const F = FACADES[name]; if (!F) continue;
    const c = F.kind === 'curtain' ? '#' + new Color(F.glass).lerp(new Color(F.trim), .35).getHexString() : F.wall;
    for (let i = 0; i < Math.max(1, Math.round(w * 2)); i++) out.push(c);
  }
  return out.length ? out : ['#a8a090'];
}
const WALL_BUSY = { downtown: .6, oldtown: 1, harbour: 1, suburb: .3 };   // how much the street walls wear, by style
const GROUND_KIND = { pave: 'paving', plaza: 'plaza', grass: 'grass' };   // chunk meshes the ground paint paints

/* ---------- roads as plain numbers (a plan alone: maps, routes across a big city's districts) ---------- */
/** Where an edge's lanes start and end along it, past the junctions at either end: [s0, s1]. */
export function edgeEnds(P, e) { const A = P.nodes[e.a], B = P.nodes[e.b], h = (n, axis) => axis === 'x' ? n.hx : n.hz; return [h(A, e.axis), e.len - h(B, e.axis)]; }
/** The middle of lane k of an edge, s metres along it (on the plan's driving side). */
export function lanePosOn(P, e, k, s, out = {}) { const A = P.nodes[e.a], off = ((k + .5) * LANE + .2) * (P.side === 'left' ? -1 : 1); out.x = A.x + e.dx * s - e.dz * off; out.z = A.z + e.dz * s + e.dx * off; return out; }
/** The nearest point in a lane of a plan's roads: { d, x, z, heading, edge, lane, s }. */
export function roadOn(P, x, z) {
  let best = null;
  for (const e of P.edges) {
      const A = P.nodes[e.a], [s0, s1] = edgeEnds(P, e), s = Math.max(s0, Math.min(s1, (x - A.x) * e.dx + (z - A.z) * e.dz));
      for (let k = 0; k < e.lanes; k++) { const p = lanePosOn(P, e, k, s), d = Math.hypot(p.x - x, p.z - z); if (!best || d < best.d) best = { d, x: p.x, z: p.z, heading: Math.atan2(e.dx, e.dz), edge: e, lane: k, s }; }
    }
    return best;
  }
/** A driving route across a plan's roads, as City.route(). */
export function routeOn(P, a, b) {
    const az = a.z ?? a.y, bz = b.z ?? b.y, near = (x, z) => P.nodes.reduce((m, n) => Math.hypot(n.x - x, n.z - z) < Math.hypot(m.x - x, m.z - z) ? n : m);
    const ra = roadOn(P, a.x, az), rb = roadOn(P, b.x, bz), start = P.nodes[ra.edge.b], goal = P.nodes[rb.edge.a];
    // A* over the junctions
    const g = new Map([[start.id, 0]]), from = new Map(), open = [start.id], h = n => Math.abs(n.x - goal.x) + Math.abs(n.z - goal.z);
    while (open.length) {
      open.sort((p, q) => g.get(q) + h(P.nodes[q]) - g.get(p) - h(P.nodes[p])); const cur = open.pop();
      if (cur === goal.id) break;
      for (const id of P.nodes[cur].out) { const e = P.edges[id], ng = g.get(cur) + e.len; if (ng < (g.get(e.b) ?? Infinity)) { g.set(e.b, ng); from.set(e.b, cur); if (!open.includes(e.b)) open.push(e.b); } }
    }
    const ids = [goal.id]; while (ids[0] !== start.id && from.has(ids[0])) ids.unshift(from.get(ids[0]));
    const nodes = ids.map(i => P.nodes[i]), pts = [[ra.x, ra.z]];
    const sideK = P.side === 'left' ? -1 : 1, off = LANE * .5 + .2;
    // each corner moved onto the driving side of both roads it joins
    for (let i = 0; i < nodes.length; i++) {
      const n = nodes[i], prev = i ? nodes[i - 1] : { x: ra.x - Math.sin(ra.heading), z: ra.z - Math.cos(ra.heading) }, next = nodes[i + 1] || { x: rb.x, z: rb.z };
      const d1 = norm(n.x - prev.x, n.z - prev.z), d2 = norm(next.x - n.x, next.z - n.z);
      const r1 = { x: -d1.z * sideK, z: d1.x * sideK }, r2 = { x: -d2.z * sideK, z: d2.x * sideK };
      pts.push([n.x + (r1.x + r2.x) * off, n.z + (r1.z + r2.z) * off]);
    }
    pts.push([rb.x, rb.z]);
    const path = new Path(pts.map(([x, z]) => ({ x, y: 0, z })), { kind: 'line' });
    return { points: pts, path, length: path.length ?? pts.reduce((s, p, i) => i ? s + Math.hypot(p[0] - pts[i - 1][0], p[1] - pts[i - 1][1]) : 0, 0), nodes };
  }

export class City {
  /**
   * view: a gs.hd HDView (or gs.toon View: anything with .scene and .cam). seed, blocks, style and
   * side as for layout(); traffic / people: how busy (1 = normal; scaled down on slower phones);
   * night: 0..1 (or sky: a gs.sky Sky to follow); lamps: real lights from the nearest street lamps at
   * night; sound: the city's hum, horns and birds; at: where the player starts (built first);
   * detail: metres within which awnings, cornices and fire escapes show. paint: the ground painted
   * round the camera with no repeats (ground-paint.js; on by default on a Next Gen view). walls: posters, tags
   * and stains on the street walls (city-walls.js). centre: [x, z] where the city's middle is. keep: metres from the player
   * within which the blocks are built; past it (and a little more) they are let go and stand as plain boxes of their own
   * shape and colour with lit windows (city-far.js Standins), so a big city's memory stays bounded (less while the phone is
   * short of memory: memory.js). Infinity keeps everything once built.
   */
  constructor(view, o = {}) {
    const it = this.making(view, o);
    if (o.steps) { this.steps = it; return; }   // (City.over: made a step at a time by whoever asked)
    while (!it.next().done);
  }
  /**
   * A city made a step at a time: a generator that yields between its pieces (the textures, the dressing, the street
   * furniture, the traffic and people, each block round the start) and returns the city. For a big city of districts
   * (gs.city Metro), made over several frames while the player is still a way off, so no frame waits for a whole one.
   */
  static *over(view, o = {}) { const c = new City(view, { ...o, steps: true }); yield* c.steps; c.steps = null; return c; }
  *making(view, { seed = 1, blocks = 6, style = 'downtown', side = 'right', traffic = 1, people = 1, night = null, sky = null, lamps = true, sound = true, at = null, detail = 260, occlude = true,
    rooms = true, fleet = !!view.placeLamps, crowd = !!view.placeLamps, dress = true, parked = !!view.placeLamps, paint = !!view.placeLamps, walls = true, far = false, keep = 600, field = true, shapes = true, link = true, steps = false, doors = true, sea = false, shared = false, lean = false, trees = 'plain', shed = true, wet = undefined, signs = undefined, weather = null, brollies = true, full = null, wares = false, street = true, glow = undefined, ...over } = {}) {
    // (links.js: with no night and no sky given, the city follows the Sky the game made, until the game sets city.night itself)
    this.links = linksFor(view, link); this.links?.join('city', this); this.seeksSky = sky == null && night == null && !!this.links; night ??= 0;
    // (its light in the sky at night: the sky it follows glows over it, and the fill light takes that colour; Next Gen only by default)
    this.glow = glow === false ? null : glow === true || (glow == null && !!view.placeLamps) ? { ...CITY_GLOW } : glow || null;
    this.view = view; this.carMs = 0; this.folkMs = 0; this.lampReach = 70; this.seed = seed; this.sky = sky || null; this.lampsOn = lamps; this.soundOn = sound; this.detail = detail; this.keep = keep == null ? Infinity : +keep;
    this.opts = { rooms, doors: !!doors, fleet: fleet && traffic > 0, crowd: crowd && people > 0, dress, parked, paint, walls, far: far ? (far === true ? 6000 : +far) : 0, style: typeof style === 'string' ? style : 'downtown', shared, lean: !!lean, crowdLod: over.crowdLod, farPoses: !!over.farPoses, trees: trees === 'grown' ? 'grown' : 'plain', wet, signs, weather, brollies: brollies !== false, full, wares: !!wares && !!dress, street: !!street && !!dress, busy: TIER[phoneClass()] ?? .65 };
    this.sharedCrowd = crowd instanceof Crowd ? crowd : null; this.sharedPaint = paint instanceof GroundPaint ? paint : null;   // (a big city's districts share one of each: gs.city Metro)
    if (this.opts.crowd && !this.sharedCrowd) human.need(folkOf());   // (the city's people are sculpted first, in the background: the app makes the game again once they are)
    this.plan = layout({ seed, blocks, style, side, ...over }); const P = this.plan, S = P.style;
    this.hy = P.hill ? (x, z) => groundAt(P, x, z) : () => 0;   // (how high the ground is: 0, or the hill's: groundAt)
    // What a city keeps from one making to the next comes first: its textures and materials, and the
    // street furniture's shapes. While a card loads, a pass of make() can be stopped between these and
    // the next pass has them already (slices.js); the rest is this city's own and is made in one go.
    const kinds = new Set(['pave', 'plaza', 'grass', 'plain', 'metal', 'roof', 'tiles', 'shop', ...(dress ? ['signs'] : []), ...(this.opts.street ? ['streetsigns'] : [])]); for (const b of P.buildings) { kinds.add('f:' + b.facade); if (b.neon) kinds.add('neon'); }
    if (P.water?.kind === 'beach') kinds.add('sand');
    // (wares, city-wares.js: what this district sells and its shops' names, so its signs are a picture of its own, made a few at a time)
    this.waresPlan = this.opts.wares ? districtWares(seed, this.opts.style) : null;
    if (this.waresPlan) import('./models/generate.js').then(m => m.generate.load()).catch(() => {});   // (what makes them, loading now: a game that sells wares calls gs.models.generate.load() in make() so its card waits for it)
    for (const k of kinds) { if (k === 'signs' && this.waresPlan) { if (steps) yield* signAtlasSteps(this.waresPlan.names); signsMat(this.waresPlan.names); } else { if (k === 'streetsigns' && steps) yield* streetSignsSteps(); chunkMat(k, S); } if (steps) yield; }
    if (walls) wallMat();
    groundTex('grass', '#4f7a3a'); asphaltMat(S.ground);
    for (const name in FURNITURE) { shaped(name); if (steps) yield; }
    if (this.opts.fleet) for (const s of CITY_CARS[this.opts.style] || CITY_CARS.downtown) { carKit(s); if (steps) yield; }
    yield;
    const parkStyles = parked ? (CITY_CARS[this.opts.style] || CITY_CARS.downtown).slice(0, 3) : [], parkKits = parkStyles.map(carKit);   // (the three commonest styles park)
    if (occlude) view.occluders?.(this.occluders());   // what's behind the buildings isn't drawn (occlude: false to draw it all)
    this.group = new Group(); this.group.name = 'city'; view.scene.add(this.group);
    this.t = 0; this._night = -1; this.following = true; this.night = night; this.following = false;
    const scale = TIER[phoneClass()] ?? .65;
    // the ground: asphalt under the city, grass (or the harbour) round it
    // (the grass is a frame round the asphalt, not a sheet under it, so the two never fight over the same pixels)
    const B = P.bounds, m = 40, W = P.water, grassCol = climateOf(S).grass, fr = 3000;
    // (on the water's side the asphalt stops at the city's edge: the quay, the beach or the marina are the shore's)
    const gx0 = B.x0 - (W?.side === 'west' ? 2 : m), gx1 = B.x1 + (W?.side === 'east' ? 2 : m), gz0 = B.z0 - (W?.side === 'north' ? 2 : m), gz1 = B.z1 + (W?.side === 'south' ? 2 : m);
    const fieldTex = groundTex('grass', grassCol).clone(); fieldTex.repeat.set(.1, .1); fieldTex.needsUpdate = true;
    const fieldQ = new Quads();
    if (field) {
      // four strips round the asphalt; none on the water's side, and those beside it run on past the shore
      const ws = W?.side, X0 = B.x0 - m, X1 = B.x1 + m, Z0 = B.z0 - m, Z1 = B.z1 + m;
      const rects = this.fieldRects = [];
      if (ws !== 'north') rects.push([X0 - fr, Z0 - fr, X1 + fr, Z0]);
      if (ws !== 'south') rects.push([X0 - fr, Z1, X1 + fr, Z1 + fr]);
      if (ws !== 'west') rects.push([X0 - fr, Z0 - (ws === 'north' ? fr : 0), X0, Z1 + (ws === 'south' ? fr : 0)]);
      if (ws !== 'east') rects.push([X1, Z0 - (ws === 'north' ? fr : 0), X1 + fr, Z1 + (ws === 'south' ? fr : 0)]);
      for (const r of rects) if (P.hill) { const a = this.hy(0, r[1]), c = this.hy(0, r[3]); fieldQ.quad([r[0], a, r[1]], [r[0], c, r[3]], [r[2], c, r[3]], [r[2], a, r[1]], [0, 0, 0, (r[3] - r[1]) / 10, (r[2] - r[0]) / 10, (r[3] - r[1]) / 10, (r[2] - r[0]) / 10, 0]); } else fieldQ.top(...r, 0, 1);
    }
    const ground = field ? new Mesh(fieldQ.geometry(), new MeshStandardMaterial({ map: fieldTex, roughness: 1 })) : null; if (ground) { ground.receiveShadow = true; this.group.add(ground); } this.field = ground;   // (field: false, a big city's land is round it)
    const road = new Mesh(P.hill ? hillGround(P, gx0, gz0, gx1, gz1) : new PlaneGeometry(gx1 - gx0, gz1 - gz0), asphaltMat(S.ground).clone());
    if (!P.hill) { road.rotation.x = -Math.PI / 2; road.position.set((gx0 + gx1) / 2, 0, (gz0 + gz1) / 2); } road.receiveShadow = true;
    road.material.map = road.material.map.clone(); road.material.map.repeat.set((gx1 - gx0) / 10, (gz1 - gz0) / 10); road.material.map.needsUpdate = true; this.group.add(road); this.asphalt = road;
    this.groundRect = { x0: gx0, x1: gx1, z0: gz0, z1: gz1 };
    // the shore (a quay, a beach, a marina's piers) and the ponds' banks (city-coast.js), and the water
    const ponds = P.blocks.filter(b => b.pond);
    if (W || ponds.length) {
      const sq = new Map(), SQ = k => { k = k === 'bank' ? 'plain' : k; if (!sq.has(k)) sq.set(k, new Quads()); return sq.get(k); };
      buildShore(P, SQ, { margin: m });
      const shore = this.shore = new Group(); shore.name = 'city shore'; this.group.add(shore);
      for (const [k, q] of sq) if (!q.empty) { const mesh = new Mesh(q.geometry(), k === 'pave' ? pavingMat(S.pavement) : k === 'sand' ? sandMat() : plainMat()); mesh.name = 'city shore ' + k; mesh.receiveShadow = true; mesh.castShadow = k === 'plain'; shore.add(mesh); if (k === 'pave') this.quay = mesh; if (k === 'sand') this.sand = mesh; }
      if (W) {
        const F = shoreFrame(B, W.side, m), u0 = W.kind === 'beach' ? 30 : 10, alongMid = (F.a0 + F.a1) / 2, [cx, cz] = F.at(u0 + 1500, alongMid);
        const water = new Mesh(new PlaneGeometry(F.alongX ? 6000 : 3000, F.alongX ? 3000 : 6000), waterMat()); water.rotation.x = -Math.PI / 2; water.position.set(cx, WATER_Y, cz); water.name = 'city water';
        this.group.add(water); view.reflect?.(water); this.waterMesh = water;
      }
      if (ponds.length) {
        const q = new Quads(); for (const b of ponds) q.top(b.pond.x0, b.pond.z0, b.pond.x1, b.pond.z1, POND_Y);
        const pm = new Mesh(q.geometry(), mat('pond', () => new MeshStandardMaterial({ color: '#1e3428', roughness: .05, metalness: .2 }))); pm.name = 'city ponds'; pm.receiveShadow = true; this.group.add(pm); view.reflect?.(pm); this.pondMesh = pm;
      }
      // the water as numbers, found by swimmers, boats, the rain and splashes (a Metro's districts share the Metro's)
      if (!shared) {
        // with { sea }: drawn as a gs.outdoors Sea (its swell, surf up the beach, wet sand) in place of the flat water
        const water = this.water = new CityWater([planWater(P)], { view, link });
        this.sea = sea && W ? new Sea({ level: WATER_Y, waves: .5, far: 4000, ...(typeof sea === 'object' ? sea : {}), bed: (x, z) => water.bed(x, z), view, link: false }) : null;
        if (this.sea) { this.group.add(this.sea.mesh); this.waterMesh.visible = false; water.sea = this.sea; }
        if (this.sea?.wetMesh) this.group.add(this.sea.wetMesh);   // (the sand the waves leave dark and wet)
      }
    }
    if (!this.water) this.water = null;
    // the ground with no repeats: painted round the camera from what each piece is, read in place of the tiled pictures
    this.groundPaint = this.sharedPaint || (paint ? new GroundPaint(view, { onRender: true }) : null);
    if (this.groundPaint) {
      this.groundPaint.add(road, 'asphalt', { base: S.ground }); if (ground) this.groundPaint.add(ground, 'grass', { base: grassCol });
      if (this.quay) this.groundPaint.add(this.quay, 'paving', { base: S.pavement });
    }
    // past the streets, out to the horizon: a made-up city of stand-ins in this one's colours, its lights, and hills (city-far.js)
    this.far = this.opts.far ? new Skyline(view, P, { seed, colours: farColours(S), street: S.ground, reach: this.opts.far, floors: S.floors, tall: S.tall, water: P.water?.side || false, scale, landmarks: Math.round((S.core ?? .5) * 6) }) : null;   // (a business district's landmark towers by how much of a centre the style has: a downtown six, a suburb none)
    // the level's distance field (gs.hd v.distanceField, field.js): the city hands over its buildings and far stand-ins as boxes, and on a
    // Next Gen view turns the field on unless the game set it (it runs on a PC or a handheld: far soft sun shadows, the shade of deep
    // streets, bounce light). shapes: false keeps them (a big city's districts: gs.city Metro hands over all of them as one)
    this.shapesOn = shapes !== false && !!view.fieldShapes && !!view.placeLamps;
    if (this.shapesOn) { view.fieldShapes(this); if (view.distanceField === undefined) view.distanceField = true; }
    // chunks of 2 x 2 blocks, built a few at a time, nearest first
    const cs = P.nx * P.nz > 9 ? 2 : 1; this.chunks = new Map();
    for (const b of P.blocks) {
      const k = (b.i / cs | 0) + ',' + (b.j / cs | 0); let c = this.chunks.get(k);
      if (!c) this.chunks.set(k, c = { key: k, blocks: [], x: 0, z: 0, group: null, detail: null });
      c.blocks.push(b);
    }
    for (const c of this.chunks.values()) {
      c.x = c.blocks.reduce((a, b) => a + (b.x0 + b.x1) / 2, 0) / c.blocks.length; c.z = c.blocks.reduce((a, b) => a + (b.z0 + b.z1) / 2, 0) / c.blocks.length;
      c.r = Math.max(...c.blocks.map(b => Math.hypot(Math.max(Math.abs(b.x0 - c.x), Math.abs(b.x1 - c.x)), Math.max(Math.abs(b.z0 - c.z), Math.abs(b.z1 - c.z)))));   // (from its middle to its furthest corner)
    }
    // what stands where a chunk is not built (not yet, or let go behind the player): its buildings as plain boxes (city-far.js)
    this.standins = new Standins(this.group, P, this.chunks, { colourOf: b => b.colour || FACADES[b.facade].wall || FACADES[b.facade].glass });
    this.freed = 0;
    // where buildings are, for collisions and rays: a grid of 32 m cells
    this.cell = 32; this.grid = new Map();
    for (const b of P.buildings) for (let gx = Math.floor(b.x0 / 32); gx <= Math.floor(b.x1 / 32); gx++) for (let gz = Math.floor(b.z0 / 32); gz <= Math.floor(b.z1 / 32); gz++) { const k = gx + ',' + gz; if (!this.grid.has(k)) this.grid.set(k, []); this.grid.get(k).push(b); }
    // what the streets are dressed with, and what hangs on the buildings and stands on their roofs (city-dress.js)
    this.dressing = dress ? dressPlan(P, seed, { kits: parkKits.length ? parkKits : null, buildingAt: (x, z) => this.buildingAt(x, z), style: this.opts.style, busy: TIER[phoneClass()] ?? .65 }) : null;
    if (this.dressing && P.hill) { const D = this.dressing; for (const c of D.parked) c.y = this.hy(c.x, c.z); for (const d of D.drains) d.y = this.hy(d.x, d.z); }
    if (dress) for (const b of P.buildings) dressBits(b, FACADES[b.facade], (b.gy || 0) + KERB + (b.shops ? 4.6 : 0), CELLS, P.blocks[b.block]);
    // what hangs over the street (city-street.js): the billboards' lamps on the roofs, and the cables, bulbs and lanterns strung across
    if (this.opts.street) for (const b of P.buildings) {
      const base = (b.gy || 0) + KERB + (b.shops ? 4.6 : 0), F = FACADES[b.facade];
      signBits(b, base, F, this.opts.style, this.opts.busy);
      // (the facade kit's air-con boxes, aerials and tanks: city-facade.js, with what buildBuilding gives it)
      facadeKit(b, F, null, { base, hole: this.opts.doors ? b.doorway : null, fronts: b.shops ? shopLayout(b).fronts : null, style: this.opts.style, busy: this.opts.busy, bits: b.bits });
    }
    // the pavements' clutter (city-clutter.js): clear of the trees, lamps, bins, posts, front doors and the shops' middles
    if (this.opts.street) {
      const D = this.dressing, taken = [...P.trees, ...P.lamps, ...(D ? [...D.bins, ...D.posts, ...D.psigns, ...D.poles, ...D.bollards] : [])], stands = [];
      for (const b of P.buildings) if (b.shops) for (const f of shopLayout(b).fronts) for (const sh of f.shops) stands.push({ x: f.w.ax + f.w.dx * sh.c + f.w.nx * .62, z: f.w.az + f.w.dz * sh.c + f.w.nz * .62 });
      this.clutter = clutterPlan(P, seed, { style: this.opts.style, busy: this.opts.busy, taken, stands });
    } else this.clutter = null;
    this.hangs = this.opts.street ? streetHangs(P, seed, { style: this.opts.style, buildingAt: (x, z) => this.buildingAt(x, z), hy: this.hy, busy: this.opts.busy }) : null;
    yield;
    const lines = new Mesh(buildPaint(P, this.dressing, this.opts.street ? (WEAR[this.opts.style] ?? .5) * this.opts.busy : 0).geometry(), paintMat()); lines.receiveShadow = true; this.group.add(lines);
    const cables = [...(this.dressing?.wires || []), ...(this.hangs?.cables || []), ...(this.hangs?.strings || []).map(s => s.cable)];
    if (cables.length) { const q = new Quads(); wires(q, cables); const m = new Mesh(q.geometry(), plainMat()); m.name = 'city wires'; this.group.add(m); }
    // parked cars: solid (collide()), in a grid of their own
    this.parked = this.dressing?.parked || []; this.pgrid = new Map();
    for (const c of this.parked) { const ax = Math.abs(Math.sin(c.heading)) > .5, hx = (ax ? c.len : c.wid) / 2, hz = (ax ? c.wid : c.len) / 2; Object.assign(c, { parked: true, x0: c.x - hx, x1: c.x + hx, z0: c.z - hz, z1: c.z + hz }); const k = Math.floor(c.x / 32) + ',' + Math.floor(c.z / 32); if (!this.pgrid.has(k)) this.pgrid.set(k, []); this.pgrid.get(k).push(c); }
    this.parkStyles = parkStyles;
    if (this.groundPaint) groundMarks(this.groundPaint, P, this.parked, seed, this.opts.street ? (WEAR[this.opts.style] ?? .5) : 0);
    yield; this.props = yield* this.furnishing();
    // what the district sells, made by gs.models.generate a piece a frame from now on (update) and set out on its stalls and in front of its shops
    if (this.waresPlan) {
      const shops = [];
      for (const b of P.buildings) if (b.shops) for (const f of shopLayout(b).fronts) for (const s of f.shops) { const x = f.w.ax + f.w.dx * s.c + f.w.nx * .62, z = f.w.az + f.w.dz * s.c + f.w.nz * .62; shops.push({ w: f.w, c: s.c, k: s.k, y: this.hy(x, z) + KERB }); }
      this.wares = new Wares(this, this.waresPlan, waresSpots(P, this.waresPlan, shops, seed), { material: plainMat() });
    } else this.wares = null;
    this.doors = this.opts.doors ? new Doors(this.group, P.buildings) : null;   // (every building's front door, shut: city-doors.js)
    this.signals = this.makeSignals(); yield;
    this.cars = new Traffic(this, Math.round(70 * traffic * scale * Math.min(1.6, P.nx * P.nz / 36 + .4)));
    this.people = new People(this, Math.round((this.opts.crowd ? 360 : 110) * people * scale));   // (a crowd costs a few draws however many: busier pavements)
    if (full != null) this.people.fullMax = Math.max(0, full | 0);   // (how many of the nearest are full people: by the machine otherwise, twenty on a PC or the Ally)
    this.start = at || this.spot('pavement', { rnd: rng(seed + 9) }) || { x: 0, z: 0 };
    yield;
    for (const c of [...this.chunks.values()].filter(c => Math.hypot(c.x - this.start.x, c.z - this.start.z) < 200)) { if (steps) yield* this.chunkSteps(c); else this.build(c); }   // (a step at a time: a piece of a chunk a step)
    // The far chunks are built as you get near them, and their materials (a facade first seen there)
    // would compile then, mid-round: a stutter. One tiny hidden mesh per material the plan can use lets
    // the view compile them all with the rest before play (HDView.warm / prepare draw hidden things too).
    this.warmers = new Group(); this.warmers.name = 'city shaders';
    for (const k of kinds) { const m = new Mesh(WARM_GEO(), k === 'signs' && this.waresPlan ? signsMat(this.waresPlan.names) : chunkMat(k, P.style)); m.castShadow = m.receiveShadow = true; m.visible = false; m.frustumCulled = false; this.warmers.add(m); }
    if (this.opts.walls) { const m = new Mesh(WARM_GEO(), wallMat()); m.receiveShadow = true; m.visible = false; m.frustumCulled = false; this.warmers.add(m); }
    this.group.add(this.warmers);
    this.ears = null; this.hum = null;
    // a wet night: water running in the gutters, steam out of the drains (city-wet.js; Next Gen views; wet: false keeps it out)
    this.wetStreet = this.view.placeLamps && this.opts.wet !== false ? new WetStreet(this, this.opts.wet || {}) : null;
    this.applyNight(); this.reset();
    // what the budget governor may thin before the picture (hd3d.js shed(), on a Next Gen view): the people and the cars (the
    // main thread's, each by its own time a frame), the far street lamps' lights and the far cars' shadows (the chip's).
    // (not a big city's districts: gs.city Metro moves those together)
    this.sheds = shed && !shared && view.shed ? [
      view.shed('people', { kind: 'cpu', steps: THIN.length - 1, cost: () => Math.max(.01, this.folkMs), set: k => this.people.thin(THIN[k]) }),
      ...(this.people.crowd ? [view.shed('full people', { kind: 'cpu', steps: 2, cost: () => this.people.fulls.size > 3 ? Math.max(.01, this.folkMs * .5) : 0, set: k => { this.people.fullK = [1, .5, .2][k]; } })] : []),
      view.shed('traffic', { kind: 'cpu', steps: THIN.length - 1, cost: () => Math.max(.01, this.carMs), set: k => this.cars.thin(THIN[k]) }),
      view.shed('far lamps', { kind: 'chip', steps: LAMP_REACH.length - 1, cost: () => this.lampsOn && this.night > .05 ? .01 : 0, set: k => { this.lampReach = LAMP_REACH[k]; } }),
      view.shed('sign lights', { kind: 'chip', steps: SIGN_REACH.length - 1, cost: () => this.lampsOn && this.night > .05 && this.view.lampPool?.gpu ? .012 : 0, set: k => { this.signReach = SIGN_REACH[k]; } }),
      ...(this.wetStreet?.smoke ? [view.shed('steam', { kind: 'both', steps: 1, cost: () => this.wetStreet.puffs > 0 ? .01 : 0, set: k => { this.wetStreet.steamK = k ? 0 : 1; } })] : []),
      ...(this.cars.fleet ? [view.shed('far car shadows', { kind: 'chip', steps: 1, set: k => { this.cars.fleet.farShadows(!k); view.shadowsDirty?.(); } })] : []),
    ] : [];
  }
  /** How far the blocks are kept built now: keep, less while the phone is short of memory (memory.js). */
  keepNow() { const L = memory.level; return this.keep * (L >= 3 ? .45 : L >= 2 ? .65 : L >= 1 ? .85 : 1); }
  // Prepare cacheable parts on the main thread while the workers sculpt people.
  // A crowd is optional. No world or simulation is made here.
  static prepareTrees(style) { preparePlants([style], true); }
  static prepareOpening(looks, styles, crowd = null) {
    prepareIndices(crowd);
    try { human.need(looks); }
    catch (e) {
      if (!e?.kitLoading) throw e;
      // A sliced material can yield before this pass gets to the cast promise.
      // The next pass rejoins outstanding sculpts through human.need.
      e.kitLoading.catch(() => {});
      City.prepareStreets(styles, true, crowd);
      throw e;
    }
    // A layered cast can finish before the first retry has prepared
    // traffic and the crowd. Finish those shared recipes before Metro.
    if (crowd && loading() && layeredCast(looks)) City.prepareStreets(styles, true, crowd);
    else preparePlants(styles, true);
  }
  static prepareStreets(styles, starting = false, crowd = null) {
    preparePlants(styles, starting);
    const traffic = memory.level < 2 && prepareTraffic(styles);
    for (const name of styles) {
      const S = STYLES[name];
      if (!S) continue;
      for (const k of Object.keys(S.facades)) chunkMat('f:' + k, S);
      for (const k of ['pave', 'plaza', 'grass', 'plain', 'metal', 'roof', 'tiles', 'shop', 'signs', 'streetsigns']) chunkMat(k, S);
      asphaltMat(S.ground);
      if (crowd && loading() && memory.level < 2) prepareCityCrowd(!!crowd.lean, crowd.crowdLod);
      // If this pass keeps running, the workers cannot deliver their
      // answers and each car will be planned a second time on this thread.
      if (traffic && loading()) throw new StillLoading('Models', traffic);
      // Metro opens with parked copies of the three commonest cars.
      // Share their cached geometry with the sliced street preparation.
      const fleet = CITY_CARS[name] || CITY_CARS.downtown;
      for (let i = 0; i < fleet.length; i++) {
        carKit(fleet[i]);
        if (i < 3) parkKit(fleet[i]);
      }
      carKit('police');
    }
    wallMat();
    for (const name in FURNITURE) shaped(name);
  }
  /** Resolves when everything a city is made from is in (the simplifier for far shapes): await City.ready() before a screenshot. */
  static ready({ crowd = true, people = 1 } = {}) { return Promise.all([simplifyReady, crowd && people > 0 ? human.ready(folkOf()) : null, loadTrees()]); }
  /** Cars and people back to the start (call from your game's reset()). */
  reset(focus = this.start) { this.t = 0; this.cars.reset(focus); this.people.reset(focus); this.signalTick(); return this; }

  /** The street furniture and roof things, as gs.props (culled, and simpler far away). */
  furnish() { const it = this.furnishing(); let r; while (!(r = it.next()).done); return r.value; }
  // (a step at a time: a big city's district made over frames yields between the kinds)
  *furnishing() {
    const P = this.plan, props = new Props(this.group, { renderer: this.view.renderer || null }), pm = plainMat();
    // (on a Next Gen view the pavement and park trees are grown, gs.models trees: a branching trunk in bark and leaves that sway,
    // the plain shape past 70 m; elsewhere, or before EZ-Tree is in, the plain shapes)
    const has = new Set(P.trees.map(t => t.kind)), hd = !!this.view.placeLamps, grownIn = hd && treesIn(), plants = this.plants = new Map();
    for (const [k, prop, grown, height] of [['round', 'tree', 'ash', 8.5], ['pine', 'pine', 'pine', 9]]) {
      if (grownIn && has.has(k)) plants.set(k, plantKind(props, prop, grown, { height, far: prop, pm, capacity: P.trees.filter(t => t.kind === k).length + 8, mid: true, grown: this.opts.trees === 'grown' }));
      else furniture(props, prop, pm, { capacity: k === 'round' ? 512 : 256 });
    }
    furniture(props, 'lamp', pm, { capacity: 256 }); yield;
    this.lampGlow = new MeshStandardMaterial({ color: '#fff4dc', emissive: new Color('#ffd49a'), emissiveIntensity: 0, roughness: .4 });
    furniture(props, 'lamphead', this.lampGlow, { shadows: false, capacity: 256 });
    furniture(props, 'tank', pm, { capacity: 128 });
    furniture(props, 'hvac', pm, { capacity: 256 });
    furniture(props, 'mast', pm, { capacity: 32 }); yield;
    furniture(props, 'bench', pm, { capacity: 64 });
    furniture(props, 'signal', pm, { capacity: 256 });
    furniture(props, 'hydrant', pm, { shadows: false, capacity: 128 }); yield;
    // warmer and wetter climates' trees, and the beach's things (only the kinds this city has: each is a draw or two)
    // (a bush close up is a gs.models fern: a low-poly ball beside the pavement looks like a rock)
    for (const k of ['palm', 'cypress', 'bush']) if (has.has(k)) {
      if (hd) plants.set(k, plantKind(props, k, k === 'bush' ? 'fern' : k, { height: k === 'palm' ? 9 : k === 'bush' ? 1.6 : 13, far: k, pm, capacity: P.trees.filter(t => t.kind === k).length + 8, grown: this.opts.trees === 'grown' }));
      else furniture(props, k, pm, { capacity: 256 });
      yield;
    }
    if (P.reeds?.length) { if (hd) plants.set('reeds', plantKind(props, 'reeds', 'reeds', { height: 1.9, pm, capacity: P.reeds.length + 8 })); else furniture(props, 'bush', pm, { capacity: 256 }); yield; }
    this.plantTick = [...plants.values()].find(p => p.tick)?.tick || null;
    if (P.beach) { for (const k of ['parasol', 'lounger', 'towel', 'tower']) furniture(props, k, pm, { capacity: Math.max(8, (P.beach[k + 's'] || []).length + 4), shadows: k !== 'towel' }); yield; }
    // (a plant is a kind for each of its parts: its branches, leaves, moss, cattails... each copy goes in each)
    const partsOf = k => plants.get(k)?.names || [TREE_PROP[k] || 'tree'];
    for (const t of P.trees) for (const n of partsOf(t.kind)) props.add(n, t.x, t.y ?? KERB, t.z, { rot: t.x * 1.7, scale: t.s });
    for (const r of P.reeds || []) for (const n of hd ? partsOf('reeds') : ['bush']) props.add(n, r.x, this.hy(r.x, r.z) + KERB, r.z, { rot: r.x * 2.3 + r.z, scale: hd ? r.s : r.s * .45 });
    if (P.beach) {
      for (const p of P.beach.parasols) props.add('parasol', p.x, p.y, p.z, { rot: { y: p.rot, x: p.tilt, z: 0 }, color: p.colour });
      for (const p of P.beach.loungers) props.add('lounger', p.x, p.y, p.z, { rot: p.rot, color: p.colour });
      for (const p of P.beach.towels) props.add('towel', p.x, p.y, p.z, { rot: p.rot, color: p.colour });
      for (const p of P.beach.towers) props.add('tower', p.x, p.y, p.z, { rot: p.rot });
    }
    this.lampSpots = [];
    for (const l of P.lamps) { props.add('lamp', l.x, (l.y || 0) + KERB, l.z, { rot: l.face }); props.add('lamphead', l.x, (l.y || 0) + KERB, l.z, { rot: l.face }); this.lampSpots.push({ x: l.x + Math.cos(l.face) * 1.35, y: (l.y || 0) + KERB + 5.6, z: l.z - Math.sin(l.face) * 1.35, col: '#ffd8a8', i: 0 }); }
    const Dr = this.dressing, count = {};
    for (const b of P.buildings) for (const bit of b.bits) count[bit.kind] = (count[bit.kind] || 0) + 1;
    if (Dr) for (const [name, list] of [['post', Dr.posts], ['bin', Dr.bins], ['bollard', Dr.bollards], ['psign', Dr.psigns], ['upole', Dr.poles]]) count[name] = list.length;
    // the dressing's kinds, only where there are some (each kind is a draw or two)
    for (const name of ['ac', 'hut', 'vent', 'dish', 'post', 'bin', 'bollard', 'psign', 'upole', 'flood', 'aerial', 'rtank']) if (count[name]) { furniture(props, name, pm, { capacity: count[name], shadows: name !== 'post' && name !== 'psign' && name !== 'flood' }); yield; }
    for (const b of P.buildings) for (const bit of b.bits) props.add(bit.kind, bit.x, bit.y, bit.z, { rot: bit.rot ?? bit.x, scale: bit.s });
    // the pavements' clutter (city-clutter.js): crates, bags, scooters, railings... (plain: on WebGPU in the street's merged draw)
    if (this.clutter?.length) {
      const n = {}; for (const c of this.clutter) n[c.kind] = (n[c.kind] || 0) + 1;
      for (const kind in n) { furniture(props, kind, pm, { capacity: n[kind], shadows: kind !== 'rail' && kind !== 'cone' }); yield; }
      for (const c of this.clutter) props.add(c.kind, c.x, this.hy(c.x, c.z) + KERB, c.z, c.colour ? { rot: c.rot, color: c.colour } : { rot: c.rot });
    }
    // the bulbs and lanterns strung over the street (city-street.js), each its own colour, glowing at night
    if (this.hangs?.strings.length) {
      for (const kind of ['bulb', 'lantern']) { const n = this.hangs.strings.reduce((a, s) => a + (s.kind === kind ? s.lights.length : 0), 0); if (n) { furniture(props, kind, hangMat(), { capacity: n, shadows: false }); yield; } }
      for (const s of this.hangs.strings) for (const l of s.lights) props.add(s.kind, l.x, l.y, l.z, { rot: l.x * 3.1, color: l.col });
    }
    for (const b of P.benches) props.add('bench', b.x, (b.y || 0) + KERB, b.z, { rot: b.rot });
    const R = rng(this.seed * 3 + 11);
    for (const b of P.blocks) if (b.kind === 'build' && R() < .5) { const hz = b.z0 + 2 + R() * (b.z1 - b.z0 - 4); props.add('hydrant', b.x0 + 1.2, this.hy(b.x0 + 1.2, hz) + KERB, hz); }
    if (Dr) {
      for (const p of Dr.posts) props.add('post', p.x, this.hy(p.x, p.z) + KERB, p.z);
      for (const p of Dr.bins) props.add('bin', p.x, this.hy(p.x, p.z) + KERB, p.z, { rot: p.rot });
      for (const p of Dr.bollards) props.add('bollard', p.x, this.hy(p.x, p.z) + KERB, p.z);
      for (const p of Dr.psigns) props.add('psign', p.x, this.hy(p.x, p.z) + KERB, p.z, { rot: p.rot });
      for (const p of Dr.poles) props.add('upole', p.x, this.hy(p.x, p.z) + KERB, p.z, { rot: p.rot });
      // parked cars: each style a kind for its paint (coloured car by car) and one for the rest, and the glass of those close by (city-cars.js)
      if (this.parked.length) {
        const kinds = parkKinds(props, this.parkStyles, this.parked); yield;
        for (const c of this.parked) { const k = kinds[c.style], rot = c.heading + Math.PI; c.copies = [k.paint, props.add(k.paint, c.x, c.y, c.z, { rot, color: c.colour }), k.rest, props.add(k.rest, c.x, c.y, c.z, { rot })]; }   // (its copies: taken away when it is, cars.take)
        this.parkGlass = new ParkedGlass(this.group, this.parkStyles, this.parked);
      }
    }
    yield; props.done();
    return props;
  }
  // a traffic light on each corner, facing the cars that arrive there
  makeSignals() {
    const P = this.plan, list = [], sideK = P.side === 'left' ? -1 : 1;
    for (const n of P.nodes) if (n.signal) for (const id of P.edges.filter(e => e.b === n.id).map(e => e.id)) {
      const e = P.edges[id], h = e.axis === 'x' ? n.hx : n.hz, rx = -e.dz * sideK, rz = e.dx * sideK, w = e.width / 2 + .7;
      const x = n.x - e.dx * (h + .6) + rx * w, z = n.z - e.dz * (h + .6) + rz * w;
      this.props.add('signal', x, this.hy(x, z) + KERB, z, { rot: Math.atan2(-e.dx, -e.dz) + Math.PI / 2 });
      list.push({ node: n, axis: e.axis, x: x - e.dx * .2, y: this.hy(x, z) + KERB + 4.55, z: z - e.dz * .2, state: '' });
    }
    const m = new InstancedMesh(new SphereGeometry(.17, 8, 6), new MeshBasicMaterial({ toneMapped: false }), Math.max(1, list.length));
    m.count = list.length; m.frustumCulled = false; m.instanceColor = new InstancedBufferAttribute(new Float32Array(Math.max(1, list.length) * 3), 3);
    list.forEach((s, i) => { _m.makeTranslation(s.x, s.y, s.z); m.setMatrixAt(i, _m); });
    this.group.add(m); this.signalMesh = m;
    return list;
  }
  /** A junction's light for traffic along axis ('x' or 'z') at time t: 'g', 'a' (amber) or 'r'. Junctions without lights are always 'g'. */
  signal(n, axis, t = this.t) {
    if (!n.signal) return 'g';
    let u = (t + n.phase) % CYCLE; if (axis === 'z') u = (u + HALF) % CYCLE;
    return u < GREEN ? 'g' : u < GREEN + AMBER ? 'a' : 'r';
  }
  /** Seconds of green left (0 if not green). */
  signalLeft(n, axis, t = this.t) { if (!n.signal) return 99; let u = (t + n.phase) % CYCLE; if (axis === 'z') u = (u + HALF) % CYCLE; return u < GREEN ? GREEN - u : 0; }
  signalTick() {
    const m = this.signalMesh, k = .8 + this.night * 2.4; let changed = false;
    this.signals.forEach((s, i) => { const st = this.signal(s.node, s.axis); if (st !== s.state || this._sk !== k) { s.state = st; m.setColorAt(i, _c.set(st === 'g' ? '#30ff70' : st === 'a' ? '#ffb020' : '#ff2a1a').multiplyScalar(k)); changed = true; } });
    this._sk = k; if (changed) m.instanceColor.needsUpdate = true;
  }

  /** How dark it is, 0 (day) to 1 (night): windows, shop signs, street lamps and car lights come on. */
  get night() { return this._night; }
  set night(k) {
    if (!this.following) this.seeksSky = false;   // (the game's own say)
    k = Math.max(0, Math.min(1, k)); if (Math.abs(k - this._night) < .01) return; this._night = k; this.applyNight();
  }
  applyNight() {
    const k = Math.max(0, this._night);
    ROOMS.gsRmLight.value.set(.11 * (1 - k) + .006, k);   // (rooms: daylight inside, lamps at night)
    for (const name of Object.keys(FACADES)) { const m = MATS.get('f:' + name); if (m) m.emissiveIntensity = k * 1.0; }
    const s = MATS.get('shop'); if (s) s.emissiveIntensity = .3 + k * 1.6;
    const n = MATS.get('neon'); if (n) n.color.setScalar(.5 + k * 3.5);
    for (const [key, g] of MATS) if (key === 'signs' || key.startsWith('signs:')) g.emissiveIntensity = .15 + k * 2.2;   // (a district's own signs too: city-wares.js)
    if (this.lampGlow) this.lampGlow.emissiveIntensity = k * 5;
    const ss = MATS.get('streetsigns'); if (ss) ss.emissiveIntensity = .12 + k * 2.4;
    const hg = MATS.get('hang'); if (hg) hg.color.setScalar(.6 + k * 2.6);
    if (this.standins) this.standins.night = k;
  }

  // one chunk's meshes: pavements, parks, buildings (one mesh per material) and the near-only details
  build(c) { if (!c.group) for (const _ of this.chunkSteps(c)); }
  // the same a piece at a time (a generator that yields after each building, each mesh and each wall's marks), so update()
  // can make a chunk over several frames within its budget (worker: its big meshes are slimmed in a worker meanwhile, and it
  // yields WAIT until they are back: only for a caller that comes back next frame): a chunk made whole took 8 to 50 ms in one frame on the build
  // machine (Rob's plan, step 2: no spikes while the city builds). Nothing is shown until the whole chunk is made.
  *chunkSteps(c, worker = false) {
    if (c.group) return;
    const P = this.plan, S = P.style, bufs = new Map(), det = new Map();
    const Q = k => { if (!bufs.has(k)) bufs.set(k, new Quads(k.startsWith('f:') || k === 'shop')); return bufs.get(k); }, D = k => { if (!det.has(k)) det.set(k, new Quads()); return det.get(k); };
    for (const b of c.blocks) {
      if (b.pond) {   // a ring of pavement and grass round the pond (the pond's banks are the shore's: city-coast.js)
        const p = b.pond, pv = Q('pave'), gq = Q('grass');
        ring(b, p, (x0, z0, x1, z1) => pv.box(x0, -.2, z0, x1, KERB, z1, null, 4));
        ring({ x0: b.x0 + b.sw, z0: b.z0 + b.sw, x1: b.x1 - b.sw, z1: b.z1 - b.sw }, p, (x0, z0, x1, z1) => gq.top(x0, z0, x1, z1, KERB + .01, 4));
        if (this.dressing) { kerbs(D('plain'), b); blades(D('signs'), this.dressing.blades[b.id]); }
        continue;
      }
      const inner = b.kind === 'park' || S.houses ? 'grass' : b.kind === 'plaza' ? 'plaza' : null;
      if (P.hill) {   // (on a hill the block's ground climbs with the streets beside it: its top a slope, its sides down to the road)
        const hy = this.hy, a = hy(b.x0, b.z0), c = hy(b.x0, b.z1); slopedBox(Q('pave'), b.x0, b.z0, b.x1, b.z1, a + KERB, c + KERB, Math.min(a, c) - .4);
        if (inner) { const i0 = hy(0, b.z0 + b.sw), i1 = hy(0, b.z1 - b.sw); Q(inner).quad([b.x0 + b.sw, i0 + KERB + .01, b.z0 + b.sw], [b.x0 + b.sw, i1 + KERB + .01, b.z1 - b.sw], [b.x1 - b.sw, i1 + KERB + .01, b.z1 - b.sw], [b.x1 - b.sw, i0 + KERB + .01, b.z0 + b.sw], [0, 0, 0, (b.z1 - b.z0) / 4, (b.x1 - b.x0) / 4, (b.z1 - b.z0) / 4, (b.x1 - b.x0) / 4, 0]); }
      } else {
        Q('pave').box(b.x0, -.2, b.z0, b.x1, KERB, b.z1, null, 4);
        if (inner) Q(inner).top(b.x0 + b.sw, b.z0 + b.sw, b.x1 - b.sw, b.z1 - b.sw, KERB + .01, 4);
      }
      if (this.dressing) { kerbs(D('plain'), b); blades(D('signs'), this.dressing.blades[b.id]); }
    }
    yield 'ground';
    for (const bl of P.buildings) if (c.blocks.some(b => b.id === bl.block)) { buildBuilding(bl, Q, D, this.opts); yield 'building'; }
    const matOf = k => k === 'signs' && this.waresPlan ? signsMat(this.waresPlan.names) : chunkMat(k, S);
    const g = new Group(), d = new Group(), paint = []; g.name = 'chunk ' + c.key;
    for (const [k, q] of bufs) if (!q.empty) {
      const m = new Mesh(q.geometry(false), matOf(k)); m.castShadow = k !== 'pave' && k !== 'grass' && k !== 'plaza' && k !== 'neon'; m.receiveShadow = k !== 'neon'; m.userData.city = k; m.userData.noRelief = true; g.add(m);   // (no real surface detail made by itself: walls this big, their windows drawn as rooms)
      if (this.groundPaint && GROUND_KIND[k]) paint.push([m, k]); yield 'mesh';
    }
    for (const [k, q] of det) if (!q.empty) { const m = new Mesh(q.geometry(false), matOf(k)); m.castShadow = true; m.receiveShadow = true; d.add(m); yield 'detail'; }
    let marks = null;
    if (this.opts.walls) {   // what the street walls wear: posters, tags, damp and grime (city-walls.js)
      const open = (x, z) => !this.buildingAt(x, z), busy = WALL_BUSY[this.opts.style] ?? .6; marks = [];
      for (const bl of P.buildings) if (c.blocks.some(b => b.id === bl.block)) { const F = FACADES[bl.facade], base = (bl.gy || 0) + KERB + (bl.shops ? 4.6 : 0); wallMarks(bl, F, ROOM_KINDS[F.kind].win, base, (bl.gy || 0) + KERB, this.seed, open, busy, marks);
        if (this.opts.street) wearMarks(bl, F, ROOM_KINDS[F.kind].win, base, this.seed, open, (WEAR[this.opts.style] ?? .5) * this.opts.busy, marks);   // (and all the way up: city-walls.js)
        yield 'marks'; }
      if (marks.length) { const m = new Mesh(wallGeometry(marks), wallMat()); m.receiveShadow = true; m.name = 'city walls'; d.add(m); yield 'walls'; }
    }
    // the big meshes slimmed (slim.js) in a worker while this waits a frame at a time, else here one a step
    const big = [], lists = []; g.add(d); g.traverse(o => { const L = o.isMesh ? slimLists(o.geometry) : null; if (L) { big.push(o.geometry); lists.push(L); } }); g.remove(d);
    if (lists.length) {
      let answer = null, failed = !worker || !canRunJob();   // (worker: only update() can wait on one, a frame at a time)
      if (!failed) runJob('slim', { list: lists.map(L => ({ n: L.n, normal: L.normal?.slice() || null, color: L.color?.slice() || null })) }).then(r => { answer = r; }, () => { failed = true; });
      while (!answer && !failed) yield WAIT;
      if (answer) big.forEach((geo, i) => slimPut(geo, answer[i], lists[i].colorSize));
      else for (const geo of big) { slim(geo); yield 'slim'; }
    }
    if (c.group || this.disposed) { g.traverse(o => o.geometry?.dispose()); return; }   // (made whole meanwhile by build(), or the city went)
    // the ground paint takes the chunk's ground only now that it is shown (pavements first: a park or plaza is painted over its block)
    for (const [m, k] of paint) { m.updateMatrixWorld(true); this.groundPaint.add(m, GROUND_KIND[k], { base: k === 'grass' ? climateOf(S).grass : k === 'plaza' ? shade(S.pavement, .85) : S.pavement }); }
    if (marks) { this.wallMarks = (this.wallMarks || 0) + marks.length; c.marks = marks.length; }
    g.add(d); this.group.add(g); c.group = g; c.detail = d;
    c.lit = []; for (const bl of P.buildings) if (bl.lit?.length && c.blocks.some(b => b.id === bl.block)) for (const l of bl.lit) c.lit.push(l);   // (its neon and signs' lights: signLights)
    if (this.hangs) for (const s of this.hangs.strings) if (c.blocks.some(b => b.id === s.block)) c.lit.push(s.light);   // (and the strings of bulbs hung from its walls)
    if (c.stand) c.stand.visible = false;
    this.applyNight(); this.view.shadowsDirty?.(); this.view.patchAir?.(true);
  }
  // lets a chunk's meshes go (it is far behind the player): its geometry is freed, its buildings stand as boxes again
  unbuild(c) {
    if (!c.group) return;
    c.group.traverse(o => { if (o.isMesh) { this.groundPaint?.remove(o); o.geometry?.dispose(); } });
    c.group.removeFromParent(); c.group = c.detail = c.lit = null; this.wallMarks = (this.wallMarks || 0) - (c.marks || 0); c.marks = 0;
    if (c.stand) c.stand.visible = true;
    this.allBuilt = false; this._more = true; this.freed++; this.view.shadowsDirty?.();
  }
  /** Builds every chunk now (screenshots, small cities, a loading screen of your own). */
  warm() { for (const c of this.chunks.values()) this.build(c); return this; }

  /**
   * Once a frame. focus: where the player is ({ x, z } or a Vector3; default the camera). Builds
   * the chunks coming into view, moves the traffic and people, works the lights and the sound.
   */
  update(dt, focus = this.view.cam.position) {
    const f = this._f ||= { x: 0, z: 0 }; f.x = focus.x; f.z = focus.z ?? focus.y; this.t += dt; this.focus = f;
    this.events = this.next; this.next = [];   // (what happened last frame, for the game and the kits: event())
    if (this.wares && !this.wares.done && !this.wares.failed) this.wares.step();   // (what the district sells, a piece a frame: city-wares.js)
    const sky = this.sky || (this.seeksSky ? this.links.one('sky') : null);
    if (sky) { this.following = true; this.night = sky.night ?? 0; this.following = false; if (this.glow && sky.fromCity !== this.glow) { sky.fromCity = this.glow; this.glowSky = sky; } }
    // build what's coming into range: nearest first, within about 2.5 ms a frame; and let go of one chunk a frame that is
    // well out of range behind (a little further than it was built at, so a chunk on the line isn't built and freed in turn)
    // (the chunks are looked over again only once the player has gone a few metres, or while some are still to build)
    const t0 = performance.now(), keep = this.keepNow(), dist = c => Math.hypot(c.x - f.x, c.z - f.z) - c.r, was = this._seenAt;
    const moved = !was || Math.abs(f.x - was.x) + Math.abs(f.z - was.z) > 3 || was.keep !== keep;
    if (moved || this._more) {
      const want = this.allBuilt && keep === Infinity ? [] : [...this.chunks.values()].filter(c => !c.group && dist(c) < keep).sort((a, b) => dist(a) - dist(b));
      // a chunk is made a piece at a time (chunkSteps()), the nearest first, within BUILD_MS a frame, and may take several frames
      let made = 0, job = this._job;
      if (job && (job.c.group || !want.includes(job.c))) job = this._job = null;   // (made meanwhile, or no longer wanted)
      while (performance.now() - t0 < BUILD_MS) {
        if (!job) { const c = want.find(c => !c.group); if (!c) break; job = this._job = { c, it: this.chunkSteps(c, true) }; }
        const step = job.it.next();
        if (step.done) { job = this._job = null; made++; } else if (step.value === WAIT) break;   // (waiting on a worker: again next frame)
      }
      if (!want.length) this.allBuilt = true;
      this._more = !!job || made < want.length;
      if (keep < Infinity) for (const c of this.chunks.values()) if (c.group && dist(c) > keep * 1.2 + 40) { this.unbuild(c); this._more = true; break; }
      for (const c of this.chunks.values()) if (c.detail) c.detail.visible = Math.hypot(c.x - f.x, c.z - f.z) < this.detail;
      if (moved) this._seenAt = { x: f.x, z: f.z, keep };
    }
    // (each timed, for the budget governor: which of the two to thin first when the main thread holds the frames up)
    const c0 = performance.now(); this.cars.update(dt, f, this.t); const c1 = performance.now(); this.people.update(dt, f, this.t); const c2 = performance.now();
    if (this.bodies) this.solidSync();   // (the bodies of the nearest cars and people, after city.solid(world))
    const c3 = performance.now(); this.cars.draw(this.night, dt); const c4 = performance.now(); this.people.draw(dt); const c5 = performance.now(); this.signalTick();
    this.carMs += (c1 - c0 + c4 - c3 - this.carMs) * .05; this.folkMs += (c2 - c1 + c5 - c4 - this.folkMs) * .05;
    this.parkGlass?.update(this.view.cam.position); this.doors?.update(dt);
    if (this.lampsOn === 'shared') this.lampList(f);   // (a big city's districts: the big city lights the nearest of all of them)
    else if (this.lampsOn && this.view.placeLamps && (this.night > .05 || this.indoor?.length)) {
      if (!this.view.lamps?.length) this.view.lampLights(26);
      const near = this._near ||= []; near.length = 0;
      if (this.indoor?.length) for (let i = 0; i < this.indoor.length; i++) near.push(this.indoor[i]);
      if (this.night > .05) {
        const spots = this.lampSpots, k = this.night * 9, R = this.lampsOut();
        for (let i = 0; i < spots.length; i++) { const s = spots[i]; if (Math.abs(s.x - f.x) < R && Math.abs(s.z - f.z) < R) { s.i = k; near.push(s); } }
        const F = this.cars.fleet;
        if (F?.close.size) { const hl = F.headlamps(this.night, this._hl ||= []); for (let i = 0; i < hl.length; i++) near.push(hl[i]); }
        this.signLights(f, near);
      }
      this.view.placeLamps(near, f.x, 2, f.z, this.t);
    } else if (this.view.lamps?.length) for (const l of this.view.lamps) l.intensity = 0;
    if (this.soundOn) this.listen(dt, f); else if (this.hum) { this.hum.stop(); this.hum = null; }
    if (!this.sharedPaint && this.groundPaint && this.view._groundPaint !== this.groundPaint) this.groundPaint.update(this.view.cam.position);   // (a shared one is moved by whoever shares it)
    this.far?.update(this.night, dt);
    this.wetStreet?.update(dt, f);
    this.sea?.update(dt, this.view.cam.position);
    this.plantTick?.(null, this.view.scene);   // (the palms' fronds sway on the plants' clock)
    return this;
  }
  // the street lamps near the player and the headlights of the cars drawn whole, lit by the night (for a big city to place)
  /** How far out to list lamps (or signs, with their own reach): further while every lamp lights the scene (view.lampsFar), unless the governor has thinned them. */
  lampsOut(R = this.lampReach ?? 70, full = LAMP_REACH[0]) { const far = this.view.lampsFar || 0; return R >= full && far > R ? far : R; }
  lampList(f, out = this._lamps ||= []) {
    out.length = 0; if (this.night <= .05) return out;
    const R = this.lampsOut(); for (const s of this.lampSpots) if (Math.abs(s.x - f.x) < R && Math.abs(s.z - f.z) < R) { s.i = this.night * 9; out.push(s); }
    const F = this.cars.fleet; if (F?.close.size) for (const l of F.headlamps(this.night, this._hl ||= [])) out.push(l);
    this.signLights(f, out);
    return out;
  }
  /** The weather the city is out in: the game's gs.sky Weather (links.js), or null. */
  weather() { return this.opts.weather || this.links?.one('weather') || null; }
  /**
   * Every neon tube and lit shop sign within signReach (35 m) of the player as a lamp spot (out: the frame's list): a tube light
   * along each tube, a glowing rect on each sign's face. Only on WebGPU, where the lights are clustered (8 times the lamps for
   * about the cost) and tubes and signs light as their shapes: there the nearest lamps still come first (a sign ranks as a lamp
   * 1.4 times as far off). On WebGL, with its few lights, the signs only glow, as before (signs: false: there too).
   */
  signLights(f, out) {
    const R = this.lampsOut(this.signReach ?? 35, SIGN_REACH[0]), gpu = this.view.lampPool?.gpu; if (!(R > 0) || this.night <= .05 || (!gpu && this.opts.signs !== true) || this.opts.signs === false) return out;
    const k = this.night, R2 = R * R;
    for (const c of this.chunks.values()) {
      const L = c.lit; if (!L?.length || Math.abs(c.x - f.x) > R + 70 || Math.abs(c.z - f.z) > R + 70) continue;
      for (let i = 0; i < L.length; i++) { const s = L[i], dx = s.x - f.x, dz = s.z - f.z; if (dx * dx + dz * dz > R2 && !s.tube) continue;
        if (s.tube) { const mx = (s.x + s.tube[0]) / 2 - f.x, mz = (s.z + s.tube[2]) / 2 - f.z; if (mx * mx + mz * mz > R2 * 1.5) continue; }
        s.i = (s.kind === 'sign' ? 3.2 : 2.4) * (s.k ?? 1) * k; s.rank = 1.96; out.push(s); }
    }
    return out;
  }
  /**
   * Cars brake for this (the player, a fallen tree...) for one frame: { x, z } and how wide it is (r); they swerve
   * round it when there is room. Give it vx and vz (or v and heading) when it moves: cars get out of the way of
   * something coming at them, and people jump out of its way.
   */
  avoid(p, r = 1) {
    const vx = p.vx ?? (p.v != null && p.heading != null ? Math.sin(p.heading) * p.v : 0), vz = p.vz ?? (p.v != null && p.heading != null ? Math.cos(p.heading) * p.v : 0);
    const C = this.cars, av = C.avoid, pool = C._avObjs[C._avIdx], n = av.length;
    const o = pool[n] ||= { x: 0, z: 0, r: 1, vx: 0, vz: 0 };
    o.x = p.x; o.z = p.z ?? p.y; o.r = r; o.vx = vx; o.vz = vz;
    av.push(o); return this;
  }
  /**
   * Something that happened in the city ({ kind, at, car, person, by, power }), seen by everything that looks at
   * city.events next frame: kinds 'crash' (a car hit hard), 'wreck' (a car that won't drive on), 'knock' (someone
   * knocked over), 'call' (someone phoned the police), 'bang' and 'shots' (people nearby duck, then run), and the game's own. The kits add theirs; a game can too.
   */
  event(e) { (this.next ||= []).push(e); return this; }

  /* sound: a hum that swells with the traffic, horns from cars stuck behind something, birds in the parks by day */
  listen(dt, f) {
    if (!this.hum) { this.hum = bed({ vol: .02, from: 380, q: .5, gusts: .3 }); this.ears = new Ears({ ref: 6, max: 140, hrtf: false, link: false }); this.birdT = 2; this.sirenT = 40 + this.cars.R() * 60; }
    const cam = this.view.cam; this.ears.place(cam.position, cam.getWorldDirection(_p));
    const busy = Math.min(1, (this.cars.noise || 0) / 300);
    this.hum.set({ vol: .012 + busy * .03 * (1 - this.night * .4), from: 260 + busy * 260 }, 1);
    this.birdT -= dt;
    if (this.birdT <= 0) {
      this.birdT = 1.5 + this.cars.R() * 4;
      const park = this.plan.spots.park.find(s => Math.hypot(s.x - f.x, s.z - f.z) < 60) || this.plan.trees.find(s => Math.hypot(s.x - f.x, s.z - f.z) < 25);
      if (park && this.night < .5) { const h = 2600 + this.cars.R() * 1600; for (let k = 0; k < 3; k++) this.ears.tone(h + k * 180, { x: park.x, y: 6, z: park.z }, { len: .05, wave: 'sine', vol: .015, slide: 400, at: k * .09 }); }
    }
    this.sirenT -= dt;
    if (this.sirenT <= 0) {   // somewhere off in the city, a siren comes and goes
      this.sirenT = 60 + this.cars.R() * 90; const a = this.cars.R() * Math.PI * 2, p = { x: f.x + Math.cos(a) * 180, y: 3, z: f.z + Math.sin(a) * 180 };
      for (let k = 0; k < 8; k++) this.ears.tone(k % 2 ? 760 : 960, p, { len: .45, wave: 'triangle', vol: .02, at: k * .46 });
    }
  }
  honk(c) { if (!this.ears) return; const p = { x: c.x, y: 1, z: c.z }; this.ears.tone(c.kind === 'van' ? 330 : 415, p, { len: .32, wave: 'sawtooth', vol: .03 }); this.ears.tone(c.kind === 'van' ? 392 : 494, p, { len: .32, wave: 'sawtooth', vol: .02 }); }

  /* ---------- answers for the game ---------- */

  near(x, z, r = 0) {
    const out = new Set(), c = this.cell;
    for (let gx = Math.floor((x - r) / c); gx <= Math.floor((x + r) / c); gx++) for (let gz = Math.floor((z - r) / c); gz <= Math.floor((z + r) / c); gz++) for (const b of this.grid.get(gx + ',' + gz) || []) out.add(b);
    return out;
  }
  /**
   * The things near x, z (within r metres, 4) a hold can be finished on (gs.fight Finishes: new Finishes((x, z, r) =>
   * city.finishSpots(x, z, r)) for Melee's finishes): bins, lamp posts and the poles of the street, benches, parked cars
   * (the side towards x, z) and the walls of buildings (the nearest point of each, its face out). Each { x, z, kind, face, y };
   * the street's are the same objects every time, so one a finish has taken stays taken.
   */
  finishSpots(x, z, r = 4) {
    const P = this.plan, Dr = this.dressing, out = [];
    const hy = this.hy, things = this._finish ||= [
      ...(Dr?.bins || []).map(b => ({ x: b.x, z: b.z, y: hy(b.x, b.z) + KERB, kind: 'bin' })), ...P.lamps.map(l => ({ x: l.x, z: l.z, y: hy(l.x, l.z) + KERB, kind: 'post' })),
      ...(Dr?.poles || []).map(l => ({ x: l.x, z: l.z, y: hy(l.x, l.z) + KERB, kind: 'post' })), ...P.benches.map(b => ({ x: b.x, z: b.z, y: hy(b.x, b.z) + KERB, kind: 'bench' })),
    ];
    for (const t of things) if (Math.abs(t.x - x) < r && Math.abs(t.z - z) < r) out.push(t);
    for (const c of this.parked) if (Math.abs(c.x - x) < r + 2 && Math.abs(c.z - z) < r + 2) {
      const sx = Math.cos(c.heading), sz = -Math.sin(c.heading), side = (x - c.x) * sx + (z - c.z) * sz >= 0 ? 1 : -1;   // (the side towards x, z)
      const s = (c.finish ||= [{ kind: 'car', y: c.y || 0 }, { kind: 'car', y: c.y || 0 }])[side > 0 ? 0 : 1];
      s.x = c.x + sx * side * c.wid * .5; s.z = c.z + sz * side * c.wid * .5; s.face = Math.atan2(sx * side, sz * side); out.push(s);
    }
    for (const b of this.near(x, z, r)) {
      const px = Math.max(b.x0, Math.min(b.x1, x)), pz = Math.max(b.z0, Math.min(b.z1, z)), dx = x - px, dz = z - pz;
      if (!dx && !dz) continue; if (Math.hypot(dx, dz) > r) continue;
      out.push({ x: px, z: pz, y: hy(px, pz) + KERB, kind: 'wall', face: Math.abs(dx) > Math.abs(dz) ? (dx > 0 ? Math.PI / 2 : -Math.PI / 2) : (dz > 0 ? 0 : Math.PI) });
    }
    return out;
  }
  /**
   * What is in the way of someone running through the streets near x, z (gs.climb Runner and Flee's things), as boxes
   * { x, z, w, d, h, y0, turn, kind }: bins and benches to vault, parked cars to slide across or climb, lamp posts and the
   * street's poles to go round, and the buildings (walls too high to cross). Kerbs are left to the walker's own stride.
   */
  runThings(x, z, r = 8) {
    const P = this.plan, Dr = this.dressing, out = [];
    const things = this._run ||= [   // (heights above the ground under each, as Runner takes them: on a hillside too)
      ...(Dr?.bins || []).map(b => ({ x: b.x, z: b.z, w: .6, d: .6, h: KERB + .94, y0: 0, turn: 0, kind: 'bin' })),
      ...P.benches.map(b => ({ x: b.x, z: b.z, w: 1.8, d: .55, h: KERB + .8, y0: 0, turn: b.rot || 0, kind: 'bench' })),
      ...P.lamps.map(l => ({ x: l.x, z: l.z, w: .3, d: .3, h: 6, y0: 0, turn: 0, kind: 'post' })),
      ...(Dr?.poles || []).map(l => ({ x: l.x, z: l.z, w: .25, d: .25, h: 3, y0: 0, turn: 0, kind: 'post' })),
    ];
    for (const t of things) if (Math.abs(t.x - x) < r && Math.abs(t.z - z) < r) out.push(t);
    for (const c of this.parked) if (Math.abs(c.x - x) < r + 2.5 && Math.abs(c.z - z) < r + 2.5) out.push(c.run ||= { x: c.x, z: c.z, w: c.wid, d: c.len, h: (c.y || 0) - this.hy(c.x, c.z) + 1.45, y0: 0, turn: c.heading, kind: 'car', car: c });
    for (const b of this.near(x, z, r)) out.push(b.run ||= { x: (b.x0 + b.x1) / 2, z: (b.z0 + b.z1) / 2, w: b.x1 - b.x0, d: b.z1 - b.z0, h: b.h - (b.gy || 0), y0: 0, turn: 0, kind: 'building' });
    return out;
  }
  /**
   * Things lying about the streets to fight with (gs.fight Weapons: for (const w of city.streetWeapons()) weapons.add(w.kind,
   * w.x, w.z)): a plank, a pipe, a lid or a broom beside some of the bins, the same each time for a seed. share: of the bins (.35).
   */
  streetWeapons({ share = .35, seed = this.seed } = {}) {
    const R = rng(seed * 7 + 29), K = ['plank', 'pipe', 'lid', 'broom', 'plank', 'bat'], out = [];
    for (const b of this.dressing?.bins || []) { if (R() > share) { R(); continue; } const a = R() * Math.PI * 2; out.push({ kind: K[R() * K.length | 0], x: b.x + Math.cos(a) * .55, z: b.z + Math.sin(a) * .55, y: KERB, turn: a }); }
    return out;
  }
  /** The building standing at x, z (or null). */
  buildingAt(x, z) { for (const b of this.near(x, z)) if (x >= b.x0 && x <= b.x1 && z >= b.z0 && z <= b.z1) return b; return null; }
  /** Height of the ground at x, z: 0 on the road, the kerb height on pavements, parks and plazas, a roof's top on a building. */
  ground(x, z) {
    const b = this.buildingAt(x, z); if (b) return b.h;
    for (const k of this.plan.blocks) if (x >= k.x0 && x <= k.x1 && z >= k.z0 && z <= k.z1) return this.hy(x, z) + KERB;
    return this.hy(x, z);
  }
  /**
   * Pushes a circle (p: { x, z } or a Vector3 using x and z; radius r) out of the buildings and the parked
   * cars, at height y (things above a roof pass over it). Changes p; returns the building (or the parked car,
   * { parked: true, x, z, ... }) it touched, or null.
   */
  collide(p, r = .4, y = 0) {
    const pz = p.z ?? p.y, key = p.z != null ? 'z' : 'y'; let hit = null, px = p.x, qz = pz;
    const push = (box, b) => {
      const cx = Math.max(box.x0, Math.min(px, box.x1)), cz = Math.max(box.z0, Math.min(qz, box.z1)), dx = px - cx, dz = qz - cz, d2 = dx * dx + dz * dz;
      if (d2 >= r * r) return false;
      if (d2 > 1e-9) { const d = Math.sqrt(d2); px = cx + dx / d * r; qz = cz + dz / d * r; }
      else { const o = [px - box.x0, box.x1 - px, qz - box.z0, box.z1 - qz], m = Math.min(...o), i = o.indexOf(m); if (i === 0) px = box.x0 - r; else if (i === 1) px = box.x1 + r; else if (i === 2) qz = box.z0 - r; else qz = box.z1 + r; }
      hit = b; return true;
    };
    for (let pass = 0; pass < 3; pass++) { let moved = false; for (const b of this.near(px, qz, r)) {
      // (a room behind an open door, gs.city Interiors: in it, or in its doorway, its own walls and furniture stand for the ground storey)
      const rm = b.room, inRoom = rm?.live && y < rm.top && px >= rm.area.x0 && px <= rm.area.x1 && qz >= rm.area.z0 && qz <= rm.area.z1;
      for (let k = 0; k < b.parts.length; k++) {
        const part = b.parts[k];
        if (y >= part.y1 || y < part.y0 - 2 || (k === 0 && inRoom)) continue;
        if (push(part, b)) moved = true;
      }
      if (inRoom) { for (const box of rm.boxes) if (y < box.y1 && y >= box.y0 - 2 && push(box, b)) moved = true; if (rm.shut && push(rm.doorBox, b)) moved = true; }
    }
    // and out of the parked cars
    for (let gx = Math.floor((px - r - 3) / 32); gx <= Math.floor((px + r + 3) / 32); gx++) for (let gz = Math.floor((qz - r - 3) / 32); gz <= Math.floor((qz + r + 3) / 32); gz++) for (const c of this.pgrid.get(gx + ',' + gz) || []) {
      if (y >= c.y + 1.5 || y < c.y - 1) continue;
      const cx = Math.max(c.x0, Math.min(px, c.x1)), cz = Math.max(c.z0, Math.min(qz, c.z1)), dx = px - cx, dz = qz - cz, d2 = dx * dx + dz * dz;
      if (d2 >= r * r) continue;
      if (d2 > 1e-9) { const d = Math.sqrt(d2); px = cx + dx / d * r; qz = cz + dz / d * r; }
      else { const o = [px - c.x0, c.x1 - px, qz - c.z0, c.z1 - qz], m = Math.min(...o), i = o.indexOf(m); if (i === 0) px = c.x0 - r; else if (i === 1) px = c.x1 + r; else if (i === 2) qz = c.z0 - r; else qz = c.z1 + r; }
      hit = c; moved = true;
    }
    if (!moved) break; }
    p.x = px; p[key] = qz; return hit;
  }
  /** The first building along a ray (from and dir: { x, y, z }; dir need not be unit length): { point, normal, dist, building } or null. */
  ray(from, dir, far = 300) {
    const l = Math.hypot(dir.x, dir.y, dir.z) || 1, d = { x: dir.x / l, y: dir.y / l, z: dir.z / l }, seen = new Set(); let best = null;
    for (let t = 0; t <= far + this.cell; t += this.cell * .5) {
      const x = from.x + d.x * t, z = from.z + d.z * t;
      for (const b of this.near(x, z, this.cell * .5)) {
        if (seen.has(b)) continue; seen.add(b);
        for (let pi = 0, np = b.parts.length, nc = b.covers?.length || 0; pi < np + nc; pi++) {
          const part = pi < np ? b.parts[pi] : b.covers[pi - np];   // (its walls, then its awnings: under one the pavement stays dry)
          let t0 = 0, t1 = far, n = null;
          for (const [o, v, lo, hi, nn] of [[from.x, d.x, part.x0, part.x1, 'x'], [from.y, d.y, part.y0 - .2, part.y1, 'y'], [from.z, d.z, part.z0, part.z1, 'z']]) {
            if (Math.abs(v) < 1e-9) { if (o < lo || o > hi) { t0 = Infinity; break; } continue; }
            let a = (lo - o) / v, c = (hi - o) / v, s = -1; if (a > c) { [a, c] = [c, a]; s = 1; }
            if (a > t0) { t0 = a; n = { x: 0, y: 0, z: 0, [nn]: s }; } t1 = Math.min(t1, c); if (t0 > t1) { t0 = Infinity; break; }
          }
          if (t0 < Infinity && t0 >= 0 && (!best || t0 < best.dist)) best = { dist: t0, point: { x: from.x + d.x * t0, y: from.y + d.y * t0, z: from.z + d.z * t0 }, normal: n || { x: 0, y: 1, z: 0 }, building: b };
        }
      }
      if (best && best.dist < t) break;
    }
    return best;
  }
  /** The nearest point in a driving lane to x, z: { x, z, heading, edge, lane, s, d }; heading: only lanes that run within 70 degrees of it. */
  road(x, z, heading = null) {
    const T = this.cars, hx = heading == null ? 0 : Math.sin(heading), hz = heading == null ? 0 : Math.cos(heading); let best = null;
    for (const e of this.plan.edges) {
      if (heading != null && e.dx * hx + e.dz * hz < .34) continue;
      const A = this.plan.nodes[e.a], [s0, s1] = T.ends(e), s = Math.max(s0, Math.min(s1, (x - A.x) * e.dx + (z - A.z) * e.dz));
      for (let k = 0; k < e.lanes; k++) { const p = T.lanePos(e, k, s), d = Math.hypot(p.x - x, p.z - z); if (!best || d < best.d) best = { d, x: p.x, z: p.z, heading: Math.atan2(e.dx, e.dz), edge: e, lane: k, s }; }
    }
    return best;
  }
  /**
   * A driving route from a to b along the roads, keeping to the driving side: { points: [[x, z]...],
   * path (a gs.paths Path, so a Follower can drive it, or path.nearest() tells how far along you
   * are), length, nodes }. a.heading (radians, as a car's): start in a lane going that way (a car's route never
   * starts by turning round).
   */
  route(a, b) {
    const P = this.plan, az = a.z ?? a.y, bz = b.z ?? b.y;
    const ra = (a.heading != null && this.road(a.x, az, a.heading)) || this.road(a.x, az), rb = this.road(b.x, bz), start = P.nodes[ra.edge.b], goal = P.nodes[rb.edge.a];
    // A* over the junctions
    const g = new Map([[start.id, 0]]), from = new Map(), open = [start.id], h = n => Math.abs(n.x - goal.x) + Math.abs(n.z - goal.z);
    while (open.length) {
      open.sort((p, q) => g.get(q) + h(P.nodes[q]) - g.get(p) - h(P.nodes[p])); const cur = open.pop();
      if (cur === goal.id) break;
      for (const id of P.nodes[cur].out) { const e = P.edges[id], ng = g.get(cur) + e.len; if (ng < (g.get(e.b) ?? Infinity)) { g.set(e.b, ng); from.set(e.b, cur); if (!open.includes(e.b)) open.push(e.b); } }
    }
    const ids = [goal.id]; while (ids[0] !== start.id && from.has(ids[0])) ids.unshift(from.get(ids[0]));
    const nodes = ids.map(i => P.nodes[i]), pts = [[ra.x, ra.z]];
    const sideK = P.side === 'left' ? -1 : 1, off = LANE * .5 + .2;
    // each corner moved onto the driving side of both roads it joins
    for (let i = 0; i < nodes.length; i++) {
      const n = nodes[i], prev = i ? nodes[i - 1] : { x: ra.x - Math.sin(ra.heading), z: ra.z - Math.cos(ra.heading) }, next = nodes[i + 1] || { x: rb.x, z: rb.z };
      const d1 = norm(n.x - prev.x, n.z - prev.z), d2 = norm(next.x - n.x, next.z - n.z);
      const r1 = { x: -d1.z * sideK, z: d1.x * sideK }, r2 = { x: -d2.z * sideK, z: d2.x * sideK };
      pts.push([n.x + (r1.x + r2.x) * off, n.z + (r1.z + r2.z) * off]);
    }
    pts.push([rb.x, rb.z]);
    const path = new Path(pts.map(([x, z]) => ({ x, y: 0, z })), { kind: 'line' });
    return { points: pts, path, length: path.length ?? pts.reduce((s, p, i) => i ? s + Math.hypot(p[0] - pts[i - 1][0], p[1] - pts[i - 1][1]) : 0, 0), nodes };
  }
  /**
   * A place in the city to use: 'door' (on the pavement outside a building, facing it: nx, nz),
   * 'rooftop' (the middle of a roof), 'corner' (a street corner), 'street' (in a lane, with heading),
   * 'pavement', 'park'. near / min / max: keep it a distance from a point; rnd: your own random
   * (gs.math.rng) to pick the same ones each time.
   */
  spot(kind = 'pavement', { near = null, min = 0, max = Infinity, rnd = Math.random } = {}) {
    const P = this.plan, ok = s => !near || ((d => d >= min && d <= max)(Math.hypot(s.x - near.x, s.z - (near.z ?? near.y))));
    let list;
    if (kind === 'street') { for (let i = 0; i < 40; i++) { const e = P.edges[rnd() * P.edges.length | 0], [s0, s1] = this.cars.ends(e), k = rnd() * e.lanes | 0, p = this.cars.lanePos(e, k, s0 + rnd() * (s1 - s0)); const s = { ...p, y: 0, heading: Math.atan2(e.dx, e.dz), edge: e, lane: k }; if (ok(s)) return s; } return null; }
    if (kind === 'pavement') { for (let i = 0; i < 40; i++) { const b = P.blocks[rnd() * P.blocks.length | 0], p = this.people.at(b, rnd() * this.people.perim(b)), s = { x: p.x, y: KERB, z: p.z, block: b.id }; if (ok(s)) return s; } return null; }
    list = (P.spots[kind] || []).filter(ok);
    return list.length ? list[rnd() * list.length | 0] : null;
  }
  /**
   * The buildings as boxes { x0, x1, z0, z1, y0, y1 } (world metres), for occlusion culling: what
   * sits fully behind them needn't be drawn. near / r: only the boxes within r metres of a point.
   */
  /** The city's shapes for the view's distance field (gs.hd v.fieldShapes): its buildings and its far stand-ins as boxes. */
  fieldBoxes() { return this._fieldB ||= fieldBoxesOf([this.plan], [this.far]); }
  get fieldRev() { return 1; }
  /** The ground's height under the field (a hillside's climb), and its colour. */
  fieldGround(x, z) { return this.hy(x, z); }
  get fieldGroundColour() { return this._fieldG ||= new Color(this.plan.style.ground || '#3b3d40'); }
  occluders(near = null, r = Infinity) {
    const out = [];
    for (const b of this.plan.buildings) {
      if (near && Math.hypot((b.x0 + b.x1) / 2 - near.x, (b.z0 + b.z1) / 2 - (near.z ?? near.y)) > r) continue;
      for (const p of b.parts) out.push({ x0: p.x0, x1: p.x1, z0: p.z0, z1: p.z1, y0: p.y0, y1: p.y1 });
    }
    return out;
  }
  /** The building meshes built so far (for gs.camera's walls, or your own rays with three.js). */
  walls() { const out = []; for (const c of this.chunks.values()) if (c.group) for (const m of c.group.children) if (m.isMesh && m.userData.city && m.userData.city !== 'pave') out.push(m); return out; }
  /**
   * Makes the city solid in a gs.physics3d World3D: the buildings and kerbs (boxes, cheap to collide with), the street
   * furniture (tree trunks, lamp posts, signals, bollards, benches, bins, roof tanks), the parked cars, and the traffic and
   * people round the player (bodies that move with them, the nearest `cars` and `people`, refreshed in city.update()). A
   * kart, a thrown crate or a ragdoll then meets them; a car hit hard stops for a moment (cars.bump) and a person hit falls
   * over (people.knock) by themselves. Hits come back as usual from world.onHit: a body's .car or .person says which.
   * Options: buildings (true: the buildings and kerbs; a big city makes all its districts' at once), furniture, parked
   * (true), cars (10), people (14), within (metres from the player; 70), knock (true: a car going fast enough knocks lamp
   * posts, signals, signs, benches, hydrants and bins over; city.props.mend() stands them up). What it made goes when the city is disposed.
   */
  solid(world, { buildings = true, floor = true, furniture = true, parked = true, cars = 10, people = 14, within = 70, knock = true } = {}) {
    const made = this.solids = [];
    if (buildings) {
      const q = new Quads(), holes = !!this.doors && !!world.shapes;
      for (const b of this.plan.buildings) b.parts.forEach((p, k) => { q.walls(p.x0, p.z0, p.x1, p.z1, p.y0 - .2, p.y1, null, null, holes && k === 0 ? b.doorway : null); q.top(p.x0, p.z0, p.x1, p.z1, p.y1); });
      for (const b of this.plan.blocks) if (b.pond) ring(b, b.pond, (x0, z0, x1, z1) => q.box(x0, -.3, z0, x1, KERB, z1)); else q.box(b.x0, -.3, b.z0, b.x1, KERB, b.z1);
      const m = new Mesh(q.geometry()); made.push(world.ground(m, { sound: 'stone' }));
      // the shore and the ponds (the quay or promenade, the marina's decks and piles, the sand down under the sea, ponds' banks)
      const W = this.plan.water, wet = W || this.plan.blocks.some(b => b.pond);
      if (wet) {
        const hard = new Quads(), soft = new Quads(); shoreSolid(this.plan, hard, soft, { bed: floor && this.field ? 3000 : 0 });
        if (!hard.empty) made.push(world.ground(new Mesh(hard.geometry()), { sound: 'stone' }));
        if (!soft.empty) made.push(world.ground(new Mesh(soft.geometry()), { sound: 'sand' }));
      }
      // the ground: a plane at 0 where the city has no water; with water, its own ground only (asphalt and grass), so
      // whoever walks or drives off the quay or down the beach goes into the water (gs.climb Swimmer, gs.craft Boat)
      if (floor && !wet) made.push(world.floor?.(0) ?? null);
      else if (floor) {
        const g = new Quads(), R = this.groundRect, tile = (x0, z0, x1, z1) => { const n = Math.ceil((x1 - x0) / 400), k = Math.ceil((z1 - z0) / 400); for (let i = 0; i < n; i++) for (let j = 0; j < k; j++) g.top(x0 + (x1 - x0) * i / n, z0 + (z1 - z0) * j / k, x0 + (x1 - x0) * (i + 1) / n, z0 + (z1 - z0) * (j + 1) / k, 0); };
        tile(R.x0, R.z0, R.x1, R.z1);
        for (const r of this.fieldRects || []) tile(...r);
        made.push(world.ground(new Mesh(g.geometry()), { sound: 'stone' }));
      }
      // the doors stand in their holes, solid until they open (city.door)
      if (holes) { const plugs = this.plugs = world.shapes([], { tag: 'door', sound: 'wood' }); made.push(plugs); for (const b of this.plan.buildings) if (b.doorway && this.doors.open(b) < .5) plugs.add(this.plugOf(b)); }
    }
    if (!world.shapes) return this;   // (an older world: the buildings only)
    if (furniture && this.props) {
      const P = this.props, has = n => P.kinds.has(n) && P.count(n) > 0;
      // (what a car knocks over, and how fast it must be going: lamp posts, signals, signs, benches, bins; trees, bollards and poles stop it)
      const KNOCK = { lamp: 8, signal: 9, post: 4, psign: 4, bench: 5, hydrant: 6, bin: 2.5, parasol: 2, lounger: 2.5 };
      const WOODY = new Set(['tree', 'pine', 'palm', 'cypress', 'parasol']);
      for (const [n, r] of [['tree', .22], ['pine', .25], ['palm', .2], ['cypress', .3], ['parasol', .05], ['lamp', .12], ['signal', .12], ['post', .06], ['bollard', .12], ['upole', .14], ['psign', .05], ['mast', .1]]) if (has(n)) P.solid(world, n, { shape: 'trunk', r, sound: WOODY.has(n) ? 'wood' : 'metal', knock: knock ? KNOCK[n] : 0, density: n === 'lamp' || n === 'signal' ? .8 : .5 });
      for (const n of ['bench', 'hydrant', 'bin', 'tank', 'hvac', 'ac', 'hut', 'lounger', 'tower']) if (has(n)) P.solid(world, n, { sound: n === 'bench' || n === 'lounger' || n === 'tower' ? 'wood' : 'metal', knock: knock ? KNOCK[n] : 0, density: n === 'bin' ? .15 : .4 });
    }
    if (parked && this.parked.length) made.push(this.parkedBody = world.shapes(this.parked.map(c => ({ box: [c.wid, 1.45, c.len], at: { x: c.x, y: (c.y || 0) + .75, z: c.z }, turn: c.heading, part: c })), { tag: 'parked car', sound: 'metal' }));
    const old = this.bodies, S = this.bodies = { world, within, cars: [], people: [], ncars: cars, npeople: people };
    if (old?.world !== world) world.onHit(this._onHit ||= (a, b, speed) => this.solidHit(a, b, speed));
    for (const t of old?.world === world ? [...old.cars, ...old.people] : []) t.remove();
    this.solidSync();
    return this;
  }
  plugOf(b) { const h = b.doorway; return { box: [h.w, h.h, DOOR_DEEP], at: { x: h.x - h.nx * DOOR_DEEP / 2, y: h.y + h.h / 2, z: h.z - h.nz * DOOR_DEEP / 2 }, turn: Math.atan2(-h.tz, h.tx), part: b.id }; }
  /**
   * Opens (open 1, or true) or shuts (0) building b's front door: it swings on its hinge over the next frames, and
   * after city.solid(world) it stops being solid while it is open. gs.city Interiors does this as the player comes to a
   * door with a room made behind it. Returns how far open it is now (0..1).
   */
  door(b, open = 1) {
    if (!this.doors || !b?.doorway) return 0;
    const k = +open; this.doors.set(b, k);
    if (this.plugs) { const has = this.plugs.colliders.has(b.id); if (k >= .5 && has) this.plugs.drop(b.id); else if (k < .5 && !has) this.plugs.add(this.plugOf(b)); }
    return this.doors.open(b);
  }
  /** The cars parked along the kerbs within r of x, z (cars.near(p, r, { parked: true }) has them with the traffic). */
  parkedNear(x, z, r) {
    const out = [];
    for (let gx = Math.floor((x - r) / 32); gx <= Math.floor((x + r) / 32); gx++) for (let gz = Math.floor((z - r) / 32); gz <= Math.floor((z + r) / 32); gz++) for (const c of this.pgrid.get(gx + ',' + gz) || []) if (Math.hypot(c.x - x, c.z - z) <= r) out.push(c);
    return out;
  }
  /**
   * A parked car (one of city.parked) taken from the kerb: its copy and its body in the World3D go, and a gs.models vehicle
   * of its style and colour stands there instead, with no one in it, the game's from then on. cars.take(c) does this for a
   * parked car. Told in city.events as a 'carjack' ({ parked: true }). null if it isn't parked here.
   */
  unpark(c, { by = null } = {}) {
    const i = this.parked.indexOf(c); if (i < 0) return null;
    this.parked.splice(i, 1);   // (the glass of those close by is drawn from this same list: city-cars.js ParkedGlass)
    const g = this.pgrid.get(Math.floor(c.x / 32) + ',' + Math.floor(c.z / 32)), j = g ? g.indexOf(c) : -1; if (j >= 0) g.splice(j, 1);
    if (c.copies) for (let k = 0; k < c.copies.length; k += 2) this.props?.remove(c.copies[k], c.copies[k + 1]);
    this.parkedBody?.drop(c);
    const car = vehicle('car', { style: this.parkStyles[c.style] || 'saloon', seed: 3, colour: '#' + new Color(c.colour || '#888888').getHexString() });
    car.position.set(c.x, c.y || 0, c.z); car.rotation.y = c.heading + Math.PI; this.group.add(car); car.updateMatrixWorld(true);
    this.event({ kind: 'carjack', at: { x: c.x, z: c.z }, car: c, vehicle: car, by, police: false, parked: true });
    return car;
  }
  // the bodies of the nearest cars and people follow them (a few of each, round the player)
  solidSync() {
    const S = this.bodies; if (!S || !S.world.world) return;
    const W = S.world, f = this.focus || this.start || { x: 0, z: 0 };
    const far = S._far ||= { x: 0, y: -500, z: 0 }; far.x = f.x; far.y = -500; far.z = f.z;
    for (let i = 0; i < S.cars.length; i++) if (S.cars[i].dead) S.cars.splice(i--, 1);
    while (S.cars.length < S.ncars) { const b = W.box(null, 1.9, 1.45, 4.5, { moving: true, at: far, tag: 'car', sound: 'metal' }); b.car = null; b.owner = this; S.cars.push(b); }
    for (let i = 0; i < S.people.length; i++) if (S.people[i].dead) S.people.splice(i--, 1);
    while (S.people.length < S.npeople) { const b = W.capsule(null, .28, 1.7, { moving: true, at: far, tag: 'person', sound: 'body' }); b.person = null; b.owner = this; S.people.push(b); }
    const lim = S.within * 1.4, want = S._want ||= [], dists = S._dists ||= [], keep = S._keep ||= new Set(), free = S._free ||= [];
    const tv = S._tv ||= { x: 0, y: 0, z: 0 }, tq = S._tq ||= { x: 0, y: 0, z: 0, w: 1 }, the = S._the ||= { x: 0, y: .72, z: 0 };
    const pickNear = (list, n, isCar) => {
      want.length = 0; dists.length = 0;
      if (n <= 0) return;
      for (let i = 0; i < list.length; i++) {
        const c = list[i]; if (isCar ? c.body : c.down > 0) continue;
        const d = Math.abs(c.x - f.x) + Math.abs(c.z - f.z); if (d >= lim) continue;
        let k = want.length;
        if (k === n && d >= dists[k - 1]) continue;
        if (k < n) { want.push(c); dists.push(d); } else { want[k - 1] = c; dists[k - 1] = d; k--; }
        while (k > 0 && dists[k] < dists[k - 1]) {
          const td = dists[k]; dists[k] = dists[k - 1]; dists[k - 1] = td;
          const tc = want[k]; want[k] = want[k - 1]; want[k - 1] = tc; k--;
        }
      }
    };
    // cars
    pickNear(this.cars.list, S.ncars, true);
    keep.clear(); free.length = 0;
    for (let i = 0; i < want.length; i++) keep.add(want[i]);
    for (let i = 0; i < S.cars.length; i++) { const b = S.cars[i]; if (b.who && keep.has(b.who)) keep.delete(b.who); else free.push(b); }
    for (const c of keep) {
      const b = free.pop(); if (!b) break; b.who = c;
      tv.x = c.x; tv.y = .75 + (c.y || 0); tv.z = c.z; const p = W.inner(tv);
      tq.y = Math.sin(c.heading * .5); tq.w = Math.cos(c.heading * .5);
      the.x = c.wid * .5; the.z = c.len * .5;
      b.collider.setHalfExtents(the); b.car = c; b.body.setTranslation(p, false); b.body.setRotation(tq, false);
    }
    for (let i = 0; i < free.length; i++) { const b = free[i]; if (b.who) { b.who = null; b.car = b.person = null; b.body.setTranslation(W.inner(far), false); } }
    for (let i = 0; i < S.cars.length; i++) {
      const b = S.cars[i], c = b.who; if (!c) continue;
      tv.x = c.x; tv.y = .75 + (c.y || 0); tv.z = c.z; const p = W.inner(tv);
      tq.y = Math.sin(c.heading * .5); tq.w = Math.cos(c.heading * .5);
      b.body.setNextKinematicTranslation(p); b.body.setNextKinematicRotation(tq);
    }
    // people
    pickNear(this.people.list, S.npeople, false);
    keep.clear(); free.length = 0;
    for (let i = 0; i < want.length; i++) keep.add(want[i]);
    for (let i = 0; i < S.people.length; i++) { const b = S.people[i]; if (b.who && keep.has(b.who)) keep.delete(b.who); else free.push(b); }
    for (const q of keep) {
      const b = free.pop(); if (!b) break; b.who = q;
      tv.x = q.x; tv.y = (this.ground(q.x, q.z) || 0) + .85 * q.h; tv.z = q.z;
      b.person = q; b.body.setTranslation(W.inner(tv), false);
    }
    for (let i = 0; i < free.length; i++) { const b = free[i]; if (b.who) { b.who = null; b.car = b.person = null; b.body.setTranslation(W.inner(far), false); } }
    for (let i = 0; i < S.people.length; i++) {
      const b = S.people[i], q = b.who; if (!q) continue;
      tv.x = q.x; tv.y = (this.ground(q.x, q.z) || 0) + .85 * q.h; tv.z = q.z;
      b.body.setNextKinematicTranslation(W.inner(tv));
    }
  }
  // something hit a car or a person of the city hard enough: the car stops a moment, the person falls over
  // something hit a car or a person of the city hard enough: the car stops a moment, or crashes when hit harder, the person falls over
  solidHit(a, b, speed) {
    for (const [me, it] of [[a, b], [b, a]]) {
      if (me.owner && me.owner !== this) continue;   // (another district's car or person: gs.city Metro)
      if (it.tag === 'floor' || it.kind === 'ground') continue;
      const heavy = it.kind === 'rider' || it.kind === 'mover' || it.tag === 'car' || (it.mass > 25 && !it.fixed);
      if (me.car && heavy && speed > 3) {
        const c = me.car, by = it.car || it, v = it.vel || { x: 0, z: 0 }, cv = me.vel || { x: Math.sin(c.heading) * c.v, z: Math.cos(c.heading) * c.v };
        if (speed > 7 && !(it.car && it.car === c)) this.cars.crash(c, { x: (v.x - cv.x) * .45, z: (v.z - cv.z) * .45 }, { at: it.pos, by });
        else { this.cars.bump(c); this.event({ kind: 'crash', at: { x: c.x, z: c.z }, car: c, power: speed, by }); }
      }
      if (me.person && speed > 2 && it.tag !== 'person') { const q = me.person, o = it.pos || { x: q.x, z: q.z - 1 }; this.people.knock(q, q.x - o.x, q.z - o.z, undefined, { speed, by: it.car || it }); }
    }
  }
  /**
   * A quick top-down map on a 2D canvas: c, the box to draw in (x, y, w, h), at (the middle, in the
   * city: { x, z }), range (metres from the middle to the edge), turn (radians, e.g. the player's
   * heading so up is ahead), colours { road, block, park, building, water }. Draw your own markers on top
   * with mapPoint(). A helper only: draw your own map from city.plan if you like.
   */
  drawMap(c, x, y, w, h, { at = this.focus || this.start, range = 150, turn = 0, colours = {} } = {}) {
    const col = { road: '#2a2d33', block: '#5a5c60', park: '#3f6a3a', building: '#8a8e96', water: '#1d3c52', ...colours }, s = Math.min(w, h) / 2 / range;
    c.save(); c.beginPath(); c.rect(x, y, w, h); c.clip(); c.fillStyle = col.road; c.fillRect(x, y, w, h);
    c.translate(x + w / 2, y + h / 2); c.rotate(-turn); c.scale(s, s); c.translate(-at.x, -(at.z ?? at.y));
    // the streets don't change: drawn once into a picture (hundreds of rectangles), then only that is
    // moved and turned each frame (the Fold's frame lab showed the game's own CPU time going over the beat)
    const m = this.mapPicture(col);
    c.drawImage(m.cv, m.x0, m.z0, m.w, m.h);
    c.restore();
    this._map = { x, y, w, h, at, s, turn };
  }
  // the whole plan as a picture for drawMap, about 2 pixels a metre (made again if the colours change)
  mapPicture(col) {
    const key = JSON.stringify(col); if (this._mapPic?.key === key) return this._mapPic;
    const P = this.plan, M = 400; let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
    for (const b of P.blocks) { x0 = Math.min(x0, b.x0); z0 = Math.min(z0, b.z0); x1 = Math.max(x1, b.x1); z1 = Math.max(z1, b.z1); }
    if (!(x1 > x0)) { x0 = z0 = -100; x1 = z1 = 100; }
    x0 -= M; z0 -= M; x1 += M; z1 += M;
    const k = Math.min(2, 2048 / Math.max(x1 - x0, z1 - z0)), cv = canvas(Math.ceil((x1 - x0) * k), Math.ceil((z1 - z0) * k)), c = cv.getContext('2d');   // (not a texture: drawn on the game's own 2D map)
    c.fillStyle = col.road; c.fillRect(0, 0, cv.width, cv.height); c.scale(k, k); c.translate(-x0, -z0);
    if (P.water) {   // (past the shore on its side: the beach's sand first)
      const W = P.water, F = shoreFrame(P.bounds, W.side), [ax, az] = F.at(W.from, F.a0 - 400), [bx, bz] = F.at(3000, F.a1 + 400);
      if (W.kind === 'beach') { const [sx, sz] = F.at(2, F.a0), [tx, tz] = F.at(W.from, F.a1); c.fillStyle = col.sand || '#d8c89a'; c.fillRect(Math.min(sx, tx), Math.min(sz, tz), Math.abs(tx - sx), Math.abs(tz - sz)); }
      c.fillStyle = col.water; c.fillRect(Math.min(ax, bx), Math.min(az, bz), Math.abs(bx - ax), Math.abs(bz - az));
    }
    for (const b of P.blocks) { c.fillStyle = b.kind === 'park' || b.kind === 'pond' ? col.park : col.block; c.fillRect(b.x0, b.z0, b.x1 - b.x0, b.z1 - b.z0); if (b.pond) { c.fillStyle = col.water; c.fillRect(b.pond.x0, b.pond.z0, b.pond.x1 - b.pond.x0, b.pond.z1 - b.pond.z0); } }
    c.fillStyle = col.building;
    for (const b of P.buildings) c.fillRect(b.x0, b.z0, b.x1 - b.x0, b.z1 - b.z0);
    return this._mapPic = { key, cv, x0, z0, w: cv.width / k, h: cv.height / k };
  }
  /** Where a city point lands on the last drawMap(): [x, y] on the canvas (may be outside the box). */
  mapPoint(p) {
    const m = this._map; if (!m) return [0, 0];
    const dx = (p.x - m.at.x) * m.s, dz = ((p.z ?? p.y) - (m.at.z ?? m.at.y)) * m.s, cs = Math.cos(-m.turn), sn = Math.sin(-m.turn);
    return [m.x + m.w / 2 + dx * cs - dz * sn, m.y + m.h / 2 + dx * sn + dz * cs];
  }
  /** Takes the city out of the scene and frees its meshes (the shared textures stay for the next city). */
  dispose() {
    this.people?._poses?.close();
    if (this.glowSky?.fromCity === this.glow) this.glowSky.fromCity = null;
    if (this.shapesOn) { this.view.fieldShapes(this, false); this.shapesOn = false; }
    this.disposed = true; this._job = null; for (const h of this.sheds || []) h.remove(); this.sheds = [];
    const hits = this.bodies?.world?.hits, h = hits ? hits.indexOf(this._onHit) : -1; if (h >= 0) hits.splice(h, 1);
    if (this.sharedPaint && this.group) this.group.traverse(o => { if (o.isMesh) this.sharedPaint.remove(o); });
    for (const t of [...(this.solids || []), ...(this.bodies?.cars || []), ...(this.bodies?.people || [])]) t?.remove?.(); this.solids = null; this.bodies = null;
    this.wetStreet?.dispose(); this.wetStreet = null;
    this.hum?.stop(); this.hum = null; this.props?.clear(); if (!this.opts?.shared) this.water?.dispose(); this.sea?.dispose(); this.sea = null; this.doors?.dispose(); this.cars?.fleet?.dispose(); this.parkGlass?.dispose(); (this.sharedPaint ? null : this.groundPaint)?.dispose(); this.far?.dispose(); this.standins?.dispose(); if (this.people?.ownCrowd) this.people.crowd?.dispose(); else for (const m of [...this.people?.members || [], ...this.people?.hawks || []]) this.people.crowd?.remove(m); this.people?.brollies?.dispose();
    if (!this.group) return;   // (one let go before it was made at all: gs.city Metro.switchTo)
    this.group.removeFromParent();
    this.group.traverse(o => { if (o.isMesh || o.isInstancedMesh) o.geometry?.dispose(); });
    if (this.view.lamps) for (const l of this.view.lamps) l.intensity = 0;
  }
}
Object.defineProperty(City, 'folk', { get: folkOf });   // (the options the city's people are made from)
const norm = (x, z) => { const l = Math.hypot(x, z) || 1; return { x: x / l, z: z / l }; };

// per-frame work, timed while the frame lab is open (prof.js)
timed(City.prototype, 'update', 'city');

// one big city of districts streamed in and out round the player (city-metro.js)
export { Metro, metroPlan } from './city-metro.js';
// finding the way: a route that follows the player, markers, a minimap and a full map, the way on the road (city-gps.js)
export { Gps } from './city-gps.js';
// the police and the wanted level (city-police.js)
export { Wanted, CRIMES, TACTICS } from './city-police.js';
// stunts between cars: a leap from yours onto one alongside, and shoving one off the road (city-stunts.js)
export { Hijack, Ram } from './city-stunts.js';
// rooms behind the doors: shops, diners, bars, homes, lobbies and warehouses to walk into (city-inside.js)
export { Interiors, roomPlan, roomKind, INSIDE_KINDS, ROOM_PEOPLE } from './city-inside.js';

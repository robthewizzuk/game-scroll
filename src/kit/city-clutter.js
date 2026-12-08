// gs.city street clutter: what a busy pavement fills up with (Rob's 11-30 pick, fix 4 of the look comparison: "far denser
// street clutter"). Against the walls: stacks of crates and cartons, rubbish bags, plastic stools, sandwich boards, vending
// machines, planters; at the kerb: railings along the corners, scooters and bicycles parked in rows, newspaper boxes,
// traffic cones, and a bus shelter now and then on a wide road. All plain shapes in one vertex-coloured material, as gs.props
// (on WebGPU they join the street's one merged draw), simpler far away.
//
// How much a street gets comes from its style (CLUTTER: a hillside is packed, a downtown tidier, a suburb has almost none)
// and the machine (busy). The middle of each pavement is kept clear for the people walking it, things keep clear of the
// trees, lamps, front doors and the shops' stands (city-wares.js sets those .62 m out from a shop's middle), and nothing
// goes on a crossing. From the city's seed, with random numbers of its own, so the layout is the same with or without it.
// Kit use only: city.js calls these.
import { BoxGeometry, BufferAttribute, Color, ConeGeometry, CylinderGeometry, SphereGeometry, TorusGeometry } from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { rng } from './math.js';

const C = hex => new Color(hex);
/** How much of each a style gets, 0..1: wall (things against the walls), kerb (things at the kerb), rails (railings round the corners), rides (scooters and bicycles), shelters (a bus shelter a long side of a wide road). */
export const CLUTTER = {
  hillside: { wall: .9, kerb: .7, rails: .9, rides: .8, shelters: .3 },
  downtown: { wall: .35, kerb: .4, rails: .4, rides: .25, shelters: .5 },
  oldtown: { wall: .6, kerb: .45, rails: .3, rides: .45, shelters: .3 },
  harbour: { wall: .55, kerb: .3, rails: .2, rides: .2, shelters: .2 },
  beach: { wall: .35, kerb: .35, rails: .2, rides: .5, shelters: .3 },
  marina: { wall: .25, kerb: .3, rails: .2, rides: .3, shelters: .3 },
  suburb: { wall: 0, kerb: .05, rails: 0, rides: 0, shelters: .15 },
  glades: { wall: .2, kerb: .1, rails: 0, rides: .1, shelters: .1 },
};

function coloured(geo, hex) { const g = geo.index ? geo.toNonIndexed() : geo, n = g.attributes.position.count, c = new Float32Array(n * 3), col = C(hex); for (let i = 0; i < n; i++) col.toArray(c, i * 3); g.setAttribute('color', new BufferAttribute(c, 3)); g.deleteAttribute('uv'); return g; }
const at = (g, x, y, z) => { g.translate(x, y, z); return g; };
const box = (w, h, d, x, y, z, col) => coloured(at(new BoxGeometry(w, h, d), x, y, z), col);
const cyl = (r0, r1, h, n, x, y, z, col) => coloured(at(new CylinderGeometry(r0, r1, h, n), x, y, z), col);
const wheel = (r, x, y, z, col = '#1a1a1a') => coloured(at(new TorusGeometry(r, r * .16, 4, 12).rotateY(Math.PI / 2), x, y, z), col);
/**
 * The clutter's shapes: make() and the distances its simpler copies take over (as city-dress.js DRESS_SHAPES). Each faces +z
 * (the street, when it stands against a wall); white parts take each copy's own colour.
 */
export const CLUTTER_SHAPES = {
  crates: [() => mergeGeometries([box(.6, .4, .45, 0, .2, 0, '#8a6a44'), box(.6, .4, .45, .05, .6, -.02, '#7a5c3a'), box(.6, .4, .45, .64, .2, .03, '#957450'),
    ...[0, .4].map(y => box(.62, .04, .47, 0, y + .36, 0, '#5a4430'))]), [40]],
  cartons: [() => mergeGeometries([box(.55, .42, .45, 0, .21, 0, '#b8925e'), box(.48, .36, .4, .08, .6, .02, '#c49e6a'), box(.4, .3, .35, -.5, .15, .05, '#a8844e')]), [40]],
  bags: [() => mergeGeometries([[0, 0, '#1c1e1c'], [.42, .08, '#26282a'], [.2, -.32, '#2a3a2a'], [-.1, .2, '#1e201e']].map(([x, z, c]) => coloured(at(new SphereGeometry(.26, 7, 5).scale(1, .82, 1), x, .2, z), c))), [35]],
  stools: [() => mergeGeometries([0, .5].flatMap(x => [cyl(.17, .2, .44, 8, x, .22, 0, '#ffffff'), cyl(.18, .18, .03, 8, x, .45, 0, '#ffffff')]).concat([cyl(.17, .2, .44, 8, .25, .67, 0, '#ffffff')])), [35]],
  aboard: [() => mergeGeometries([box(.55, .85, .03, 0, .43, .12, '#1e1e20').rotateX(-.25), box(.55, .85, .03, 0, .43, -.12, '#1e1e20').rotateX(.25), box(.45, .6, .01, 0, .48, .27, '#f2f0e8').rotateX(-.25)]), [40]],
  vending: [() => mergeGeometries([box(.9, 1.85, .75, 0, .93, 0, '#ffffff'), box(.62, 1.2, .02, -.08, 1.1, .38, '#c8dce8'), box(.16, .5, .02, .32, 1.15, .38, '#2a2a2a'), box(.7, .12, .04, -.08, .3, .38, '#1a1a1a')]), [50]],
  planter: [() => mergeGeometries([box(1, .5, .5, 0, .25, 0, '#7a7a74'), coloured(at(new SphereGeometry(.42, 8, 5).scale(1.1, .7, .55), 0, .72, 0), '#3e6a30')]), [45]],
  rail: [() => mergeGeometries([...[-.95, 0, .95].map(x => cyl(.03, .03, 1, 5, x, .5, 0, '#8e9294')), box(1.96, .05, .05, 0, .98, 0, '#8e9294'), box(1.96, .04, .04, 0, .55, 0, '#8e9294'), box(1.9, .03, .03, 0, .25, 0, '#8e9294')]), [45]],
  paper: [() => mergeGeometries([box(.48, .62, .42, 0, .78, 0, '#ffffff'), box(.38, .24, .02, 0, .88, .22, '#c8dce8'), ...[-.18, .18].map(x => box(.04, .47, .04, x, .23, 0, '#2a2a2a'))]), [40]],
  cone: [() => mergeGeometries([coloured(at(new ConeGeometry(.15, .62, 8), 0, .33, 0), '#f06a1a'), box(.36, .03, .36, 0, .015, 0, '#2a2a2a'), cyl(.1, .115, .08, 8, 0, .38, 0, '#f2f2f2')]), [35]],
  // a scooter, its body white (each copy's colour), facing +z
  scooter: [() => mergeGeometries([wheel(.21, 0, .22, .6), wheel(.21, 0, .22, -.55), box(.34, .3, .75, 0, .42, -.15, '#ffffff'), box(.3, .12, .55, 0, .66, -.28, '#1a1a1a'),
    box(.36, .6, .12, 0, .62, .42, '#ffffff'), cyl(.025, .025, .5, 5, 0, .95, .48, '#2a2a2a'), box(.62, .03, .03, 0, 1.2, .5, '#2a2a2a'), box(.18, .14, .1, 0, 1.02, .55, '#e8e4c8')]), [45]],
  // a bicycle, its frame white (each copy's colour), facing +z
  bike: [() => mergeGeometries([wheel(.33, 0, .35, .52), wheel(.33, 0, .35, -.52), box(.04, .04, .8, 0, .62, 0, '#ffffff').rotateX(.12), box(.04, .5, .04, 0, .6, -.2, '#ffffff'), box(.04, .5, .04, 0, .6, .42, '#ffffff').rotateX(-.3),
    box(.12, .04, .22, 0, .88, -.22, '#1a1a1a'), box(.5, .03, .03, 0, .98, .48, '#2a2a2a')]), [40]],
  // a bus shelter: frame, roof, back panel and a bench, 3.2 m long, its open side to +z
  shelter: [() => mergeGeometries([...[-1.55, 1.55].flatMap(x => [box(.07, 2.4, .07, x, 1.2, -.55, '#5a6064'), box(.07, 2.4, .07, x, 1.2, .55, '#5a6064')]), box(3.4, .08, 1.4, 0, 2.44, 0, '#3a4046'),
    box(3.1, 1.6, .03, 0, 1.25, -.56, '#9ab4c4'), box(.03, 1.6, 1, -1.55, 1.25, 0, '#9ab4c4'), box(2.2, .06, .38, 0, .46, -.3, '#7a5634'), box(1.1, 1.5, .06, 1.0, 1.2, -.5, '#f2ecd8')]), [70]],
};

/**
 * Where the clutter goes (plain data, from the plan and the city's seed): [{ kind, x, z, rot, colour? }]; y comes from the
 * ground (the city's hy). taken: points already used ({ x, z }, the trees, lamps, bins, posts and parking signs: kept 1 m
 * from), stands: the shops' middles on each wall ({ x, z }), style, busy as city-street.js.
 */
export function clutterPlan(plan, seed, { style = 'downtown', busy = 1, taken = [], stands = [] } = {}) {
  const K = CLUTTER[style] || CLUTTER.downtown, R = rng(seed * 2741 + 53), out = [], sw = plan.blocks[0]?.sw ?? 3.2, P = plan;
  const grid = new Map(), cell = 4, key = (x, z) => Math.floor(x / cell) + ',' + Math.floor(z / cell);
  const mark = (x, z, r) => { const k = key(x, z); (grid.get(k) || grid.set(k, []).get(k)).push([x, z, r]); };
  const free = (x, z, r) => { for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const [a, b, q] of grid.get((Math.floor(x / cell) + i) + ',' + (Math.floor(z / cell) + j)) || []) if (Math.hypot(a - x, b - z) < r + q) return false; return true; };
  for (const t of taken) mark(t.x, t.z, .7);
  for (const d of P.spots.door) mark(d.x, d.z, 1.6);
  for (const s of stands) mark(s.x, s.z, 1.1);
  const put = (kind, x, z, rot, r, colour) => { if (!free(x, z, r)) return false; mark(x, z, r); out.push(colour ? { kind, x, z, rot, colour } : { kind, x, z, rot }); return true; };
  const RIDE = ['#c8202a', '#e8e4dc', '#2a4a8a', '#1a1a1a', '#f0b020', '#3a7a4a', '#8a8e92'], STOOL = ['#d8302a', '#2a6ad8', '#f0c030', '#3a9a4a'];
  for (const b of P.blocks) {
    if (b.kind === 'park' || b.kind === 'pond') continue;
    const sides = [[b.x0, b.z0, b.x1, b.z0, 0, 1], [b.x1, b.z0, b.x1, b.z1, -1, 0], [b.x1, b.z1, b.x0, b.z1, 0, -1], [b.x0, b.z1, b.x0, b.z0, 1, 0]];   // (along the kerb, and in towards the buildings)
    for (const [x0, z0, x1, z1, ix, iz] of sides) {
      const L = Math.hypot(x1 - x0, z1 - z0), dx = (x1 - x0) / L, dz = (z1 - z0) / L, Pt = (s, o) => [x0 + dx * s + ix * o, z0 + dz * s + iz * o];
      const toStreet = Math.atan2(-ix, -iz), alongRot = Math.atan2(dx, dz), edge = sw + 3.4;   // (clear of the crossings at each end)
      if (b.kind === 'build' || b.kind === 'plaza') {
        // railings along the kerb from each corner, a gap where the crossing meets it
        if (R() < K.rails * busy) for (const [s0, dir] of [[edge - .4, 1], [L - edge + .4, -1]]) { const n = 2 + (R() * 4 | 0); for (let k = 0; k < n; k++) { const s = s0 + dir * (k * 2 + 1); const [x, z] = Pt(s, .32); put('rail', x, z, alongRot + Math.PI / 2, .2); } }
        // against the walls: a pile here and there
        if (b.kind === 'build') for (let s = edge + R() * 3; s < L - edge; s += 2.5 + R() * 6 / Math.max(.2, K.wall * busy)) {
          if (R() > K.wall * busy) continue;
          const pick = R(), kind = pick < .2 ? 'crates' : pick < .36 ? 'cartons' : pick < .52 ? 'bags' : pick < .64 ? 'stools' : pick < .74 ? 'aboard' : pick < .84 ? 'planter' : pick < .92 ? 'vending' : 'crates';
          const o = sw - (kind === 'aboard' ? .9 : kind === 'vending' ? .45 : .4), [x, z] = Pt(s, o);
          put(kind, x, z, toStreet + (kind === 'bags' || kind === 'cartons' ? R() * .6 - .3 : 0), kind === 'vending' ? .6 : .55, kind === 'stools' ? STOOL[R() * STOOL.length | 0] : null);
        }
        // at the kerb: a row of scooters or bicycles, a newspaper box, cones
        for (let s = edge + R() * 4; s < L - edge; s += 4 + R() * 8) {
          const r = R();
          if (r < K.rides * busy * .5) { const kind = R() < .65 ? 'scooter' : 'bike', n = 2 + (R() * 5 | 0); for (let k = 0; k < n && s < L - edge; k++, s += kind === 'scooter' ? .85 : .7) { const [x, z] = Pt(s, .75); put(kind, x, z, toStreet + Math.PI + (R() - .5) * .25, .35, RIDE[R() * RIDE.length | 0]); } }
          else if (r < (K.rides * .5 + K.kerb * .25) * busy) { const [x, z] = Pt(s, .55); put('paper', x, z, toStreet + Math.PI, .4, R.pick(['#c8202a', '#2a5aa8', '#e8c020', '#2a7a4a'])); }
          else if (r < (K.rides * .5 + K.kerb * .4) * busy) { const [x, z] = Pt(s, .3 + R() * .4); put('cone', x, z, R() * 6, .3); }
        }
      }
    }
    // a bus shelter on a wide road's side, now and then
    for (const [x0, z0, x1, z1, ix, iz] of sides) {
      const L = Math.hypot(x1 - x0, z1 - z0); if (L < 30 || R() > K.shelters * busy * .35) continue;
      const s = L * (.35 + R() * .3), dx = (x1 - x0) / L, dz = (z1 - z0) / L, x = x0 + dx * s + ix * 1.6, z = z0 + dz * s + iz * 1.6;
      put('shelter', x, z, Math.atan2(-ix, -iz), 1.9);
    }
  }
  return out;
}

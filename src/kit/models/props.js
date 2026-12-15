// gs.models.prop(name, options): everyday things for a Next Gen scene (crates, barrels, furniture,
// street bits...) built in code from simple shapes, dressed in the material recipes and aged with
// wear(), so a game needs no model files. Each comes back as a Group holding one mesh per material
// (few draw calls), its foot at y = 0, facing +z, ready to place.
// Kit use only: games reach it as gs.models.prop.
import { pause, built, loading } from '../slices.js';
import { BufferGeometry, BoxGeometry, CylinderGeometry, SphereGeometry, TorusGeometry, LatheGeometry, ExtrudeGeometry, TubeGeometry, CatmullRomCurve3, Shape, Group, Mesh, Matrix4, Euler, Quaternion, Vector3, Vector2 } from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { material } from './materials.js';
import { wear } from './wear.js';
import { pbr } from '../hd3d.js';
import { YARD_PROPS } from './props-yard.js';

export const rngOf = s => { let a = (s * 2654435761) >>> 0 || 1; return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };

import { boxUV } from './box-uv.js';
export { boxUV };   // (textures laid on by box projection in metres: box-uv.js, plain number work a worker can do too)

const M = new Matrix4(), Q = new Quaternion(), E = new Euler(), S = new Vector3(), Tv = new Vector3();
/** A prop under construction: shapes added per material slot, merged at the end. */
export class Build {
  constructor() { this.slots = new Map(); }
  add(slot, geo, at, rot, scale) {
    at ||= [0, 0, 0]; rot ||= [0, 0, 0]; scale ||= [1, 1, 1];
    // clone() calls the source constructor, tessellating a fresh rounded
    // box or extrusion before overwriting its vertices with the real ones.
    const g = geo.index ? geo.toNonIndexed() : new BufferGeometry().copy(geo);
    for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal') g.deleteAttribute(k);
    g.morphAttributes = {}; g.clearGroups();
    M.compose(Tv.set(...at), Q.setFromEuler(E.set(...rot)), S.set(...scale)); g.applyMatrix4(M);
    if (!this.slots.has(slot)) this.slots.set(slot, []);
    this.slots.get(slot).push(g);
    return this;
  }
  box(slot, w, h, d, at, rot, r = 0) {
    if (!(r > 0)) return this.add(slot, new BoxGeometry(w, h, d), at, rot);
    // Ribs, railings and door fittings repeat within one build. add()
    // transforms its own copy, so the unplaced bevel can serve every rib.
    const key = [w, h, d, r].join(',');
    const bevels = this.bevels ||= new Map();
    if (!bevels.has(key)) bevels.set(key, new RoundedBoxGeometry(w, h, d, 2, Math.min(r, w / 2, h / 2, d / 2) * .999));
    return this.add(slot, bevels.get(key), at, rot);
  }
  cyl(slot, rt, rb, h, at, rot, seg = 16) { return this.add(slot, new CylinderGeometry(rt, rb, h, seg), at, rot); }
  ring(slot, r, tube, at, rot = [Math.PI / 2, 0, 0], arc = Math.PI * 2) { return this.add(slot, new TorusGeometry(r, tube, 6, 24, arc), at, rot); }
  lathe(slot, pts, at, seg = 20) { return this.add(slot, new LatheGeometry(pts.map(([x, y]) => new Vector2(x, y)), seg), at); }
  ball(slot, r, at, scale) { return this.add(slot, new SphereGeometry(r, 16, 10), at, [0, 0, 0], scale); }
  /** A flat outline (pts: [x, y] in its own plane) pushed depth along its z, its edges bevelled by bevel metres (0: sharp). */
  extrude(slot, pts, depth, at, rot, bevel = 0) {
    const sh = new Shape(pts.map(([x, y]) => new Vector2(x, y)));
    const g = new ExtrudeGeometry(sh, { depth: Math.max(1e-4, depth - bevel * 2), bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel, bevelOffset: -bevel, bevelSegments: 2, curveSegments: 4 });
    g.translate(0, 0, -depth / 2 + bevel);
    return this.add(slot, g, at, rot);
  }
  /** A round tube r thick through pts ([x, y, z]), smoothed into a curve. */
  tube(slot, pts, r, at, seg = 6) {
    const c = new CatmullRomCurve3(pts.map(([x, y, z]) => new Vector3(x, y, z)));
    return this.add(slot, new TubeGeometry(c, Math.max(8, pts.length * 6), r, seg, false), at);
  }
  /**
   * Hazard stripes on a face w x h (in its own x, y; at: its middle, rot: its turn; standing d proud of what it is on): bands
   * width across at 45 degrees, slots a and b by turns, each band cut to the face.
   */
  stripes(a, b, w, h, d, width, at, rot) {
    const span = w + h, n = Math.ceil(span / width) + 1;
    for (let i = 0; i < n; i++) {
      const c0 = -span / 2 - width + i * width, poly = clipBand([[-w / 2, -h / 2], [w / 2, -h / 2], [w / 2, h / 2], [-w / 2, h / 2]], c0, c0 + width);
      if (poly.length >= 3) this.extrude(i % 2 ? b : a, poly, d, at, rot);
    }
    return this;
  }
}
// a convex polygon cut to the band lo <= x + y <= hi (Sutherland-Hodgman, twice)
function clipBand(poly, lo, hi) {
  const cut = (P, f) => { const out = []; for (let i = 0; i < P.length; i++) { const A = P[i], B = P[(i + 1) % P.length], fa = f(A), fb = f(B); if (fa >= 0) out.push(A); if ((fa >= 0) !== (fb >= 0)) { const t = fa / (fa - fb); out.push([A[0] + (B[0] - A[0]) * t, A[1] + (B[1] - A[1]) * t]); } } return out; };
  return cut(cut(poly, p => p[0] + p[1] - lo), p => hi - p[0] - p[1]);
}

// the props: each fills a Build from (b, r: random 0..1, k: options) and names its slots' materials
const PROPS = {
  crate: { slots: { boards: ['planks'], frame: ['wood', { dark: '#4a2e16' }] }, make(b, r, k) {
    const s = k.size ?? .8, f = s * .09;
    b.box('boards', s - f * .6, s - f * .6, s - f * .6, [0, s / 2, 0], 0, .01);
    for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) b.box('frame', f, s, f, [x * (s - f) / 2, s / 2, z * (s - f) / 2], 0, .008);
    for (const y of [f / 2, s - f / 2]) for (const [x, z, w, d] of [[0, -1, s, f], [0, 1, s, f], [-1, 0, f, s], [1, 0, f, s]]) b.box('frame', w, f, d, [x * (s - f) / 2, y, z * (s - f) / 2], 0, .008);
    for (const z of [-1, 1]) b.box('frame', f * .8, s * 1.25, f * .5, [0, s / 2, z * (s / 2)], [0, 0, Math.PI / 4], .006);   // the cross brace
  } },
  barrel: { slots: { staves: ['wood', { colour: '#8a5a32' }], hoops: ['metal', { colour: '#3a3836' }] }, make(b, r, k) {
    const h = k.size ?? 1, R = h * .3, bulge = R * 1.14, pts = [];
    for (let i = 0; i <= 10; i++) { const t = i / 10; pts.push([R + (bulge - R) * Math.sin(t * Math.PI), t * h]); }
    b.lathe('staves', [[0, 0], ...pts, [0, h]]);
    for (const t of [.08, .3, .7, .92]) b.ring('hoops', R + (bulge - R) * Math.sin(t * Math.PI) + .006, .012, [0, t * h, 0]);
  } },
  drum: { slots: { body: ['paint', { colour: '#2d5a8a' }] }, make(b, r, k) {
    const h = k.size ?? .9, R = h * .32;
    b.cyl('body', R, R, h, [0, h / 2, 0], 0, 24);
    for (const t of [0.02, .33, .66, .98]) b.ring('body', R + .004, .014, [0, t * h, 0]);
  } },
  pallet: { slots: { wood: ['wood', { colour: '#b08858' }] }, make(b, r) {
    for (let i = 0; i < 7; i++) b.box('wood', .14, .02, 1.2, [-.48 + i * .16, .13, 0], [0, (r() - .5) * .02, 0], .004);
    for (const x of [-.48, 0, .48]) for (const z of [-.5, 0, .5]) b.box('wood', .12, .08, .14, [x, .06, z], 0, .006);
    for (const z of [-.5, 0, .5]) b.box('wood', 1.1, .02, .14, [0, .01, z], 0, .004);
  } },
  table: { slots: { wood: ['wood'] }, make(b, r, k) {
    const w = k.size ?? 1.2, d = w * .6, h = .75;
    b.box('wood', w, .05, d, [0, h - .025, 0], 0, .012);
    for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) b.box('wood', .06, h - .05, .06, [x * (w / 2 - .08), (h - .05) / 2, z * (d / 2 - .08)], 0, .01);
    b.box('wood', w - .2, .08, .03, [0, h - .09, d / 2 - .08]).box('wood', w - .2, .08, .03, [0, h - .09, -(d / 2 - .08)]);
  } },
  chair: { slots: { wood: ['wood'] }, make(b) {
    b.box('wood', .44, .04, .42, [0, .45, 0], 0, .01);
    for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) b.box('wood', .04, z < 0 ? .95 : .45, .04, [x * .19, (z < 0 ? .95 : .45) / 2, z * .18], 0, .008);
    for (const y of [.62, .78, .9]) b.box('wood', .38, .05, .025, [0, y, -.18], 0, .006);
  } },
  bench: { slots: { slats: ['wood', { colour: '#9a6b3f' }], legs: ['metal', { colour: '#2c2e30' }] }, make(b, r, k) {
    const w = k.size ?? 1.6;
    for (let i = 0; i < 3; i++) b.box('slats', w, .035, .1, [0, .45, -.12 + i * .12], 0, .008);
    for (let i = 0; i < 2; i++) b.box('slats', w, .1, .03, [0, .62 + i * .14, -.22], [-.15, 0, 0], .008);
    for (const x of [-1, 1]) { b.box('legs', .05, .44, .36, [x * (w / 2 - .15), .22, 0], 0, .01); b.box('legs', .05, .45, .04, [x * (w / 2 - .15), .66, -.24], [-.15, 0, 0], .01); }
  } },
  shelf: { slots: { wood: ['planks', { colour: '#b48a5a' }] }, make(b, r, k) {
    const h = k.size ?? 1.8, w = .9, d = .32;
    for (const x of [-1, 1]) b.box('wood', .03, h, d, [x * (w / 2 - .015), h / 2, 0], 0, .006);
    for (let i = 0; i < 5; i++) b.box('wood', w - .06, .025, d - .01, [0, .05 + i * (h - .1) / 4, 0], 0, .004);
    b.box('wood', w, h, .012, [0, h / 2, -d / 2 + .006]);
  } },
  lamp: { slots: { pole: ['paint', { colour: '#26302a', under: '#4a4038' }], bulb: null }, make(b, r, k) {
    const h = k.size ?? 3.4;
    b.cyl('pole', .07, .1, .5, [0, .25, 0]).cyl('pole', .045, .06, h, [0, h / 2, 0], 0, 12);
    b.cyl('pole', .025, .025, .5, [0, h - .05, .22], [Math.PI / 2, 0, 0], 8);
    b.cyl('pole', .05, .18, .16, [0, h - .1, .45], 0, 16);
    b.ball('bulb', .07, [0, h - .2, .45], [1, .6, 1]);
  } },
  fence: { slots: { wood: ['wood', { colour: '#8a7058' }] }, make(b, r, k) {
    const w = k.size ?? 2;
    for (const x of [-1, 1]) b.box('wood', .09, 1.1, .09, [x * w / 2, .55, 0], 0, .012);
    for (const y of [.3, .8]) b.box('wood', w, .08, .04, [0, y, .06], 0, .008);
    const n = Math.round(w / .16);
    for (let i = 0; i < n; i++) { const hh = .95 + (r() - .5) * .06; b.box('wood', .11, hh, .022, [-w / 2 + (i + .5) * w / n, hh / 2 + .02, .095], [0, 0, (r() - .5) * .03], .004); }
  } },
  sign: { main: 'board', slots: { post: ['wood'], board: ['paint', { colour: '#c8a030', under: '#8a7a68' }] }, make(b, r, k) {
    b.box('post', .08, 1.5, .08, [0, .75, 0], 0, .01);
    b.box('board', k.size ?? .9, .5, .04, [0, 1.3, .06], [0, 0, (r() - .5) * .06], .01);
  } },
  bucket: { slots: { tin: ['metal', { colour: '#9aa0a4' }] }, make(b) {
    b.lathe('tin', [[0, 0], [.12, 0], [.12, .01], [.15, .3], [.155, .31], [.145, .31], [.115, .02], [0, .02]]);
    b.ring('tin', .15, .005, [0, .32, 0], [0, 0, 0], Math.PI);
  } },
  sack: { slots: { cloth: ['fabric', { colour: '#a89470' }] }, make(b, r) {
    // a full sack tied at the neck, its top flared out above the tie (a ball with a knob read as a jar)
    const k = .85 + r() * .1;
    b.add('cloth', new LatheGeometry([[0, 0], [.18, 0], [.26, .05], [.29, .2], [.27, .36], [.19, .47], [.09, .53], [.06, .55]].map(([x, y]) => new Vector2(x, y)), 20), [0, 0, 0], [0, r() * 3, 0], [1, 1, k]);
    b.ring('cloth', .065, .018, [0, .555, 0], [Math.PI / 2, 0, 0]);
    b.cyl('cloth', .13, .055, .11, [.01, .62, 0], [.15, 0, .1], 12);
  } },
  chest: { slots: { wood: ['planks', { colour: '#8a5a32' }], bands: ['metal', { colour: '#4a4440' }] }, make(b) {
    b.box('wood', .8, .4, .5, [0, .2, 0], 0, .01);
    b.add('wood', new CylinderGeometry(.25, .25, .8, 16, 1, false, 0, Math.PI), [0, .4, 0], [0, 0, Math.PI / 2]);
    for (const x of [-.3, .3]) { b.box('bands', .05, .41, .52, [x, .2, 0], 0, .005); b.add('bands', new CylinderGeometry(.262, .262, .05, 16, 1, false, 0, Math.PI), [x, .4, 0], [0, 0, Math.PI / 2]); }
    b.box('bands', .1, .12, .03, [0, .36, .26], 0, .006);
  } },
  cone: { slots: { plastic: ['paint', { colour: '#e8641c', under: '#f2f0ea' }] }, make(b) {
    b.box('plastic', .38, .03, .38, [0, .015, 0], 0, .02);
    b.lathe('plastic', [[0, .03], [.14, .03], [.03, .7], [0, .7]]);
  } },
  bin: { slots: { body: ['metal', { colour: '#5a6a5a' }] }, make(b) {
    b.lathe('body', [[0, 0], [.22, 0], [.26, .9], [.25, .9], [.21, .02], [0, .02]], [0, 0, 0], 24);
    b.lathe('body', [[0, .96], [.28, .9], [.28, .89], [0, .89]], [0, 0, 0], 24);
    b.ring('body', .06, .012, [0, .97, 0], [0, 0, 0], Math.PI);
  } },
  door: { main: 'panel', slots: { frame: ['wood', { colour: '#5a3a1f' }], panel: ['planks', { colour: '#7a5a3a' }], knob: ['metal', { colour: '#b08a3a' }] }, make(b) {
    b.box('frame', .1, 2.2, .14, [-.5, 1.1, 0], 0, .01).box('frame', .1, 2.2, .14, [.5, 1.1, 0], 0, .01).box('frame', 1.1, .1, .14, [0, 2.15, 0], 0, .01);
    b.box('panel', .9, 2.1, .05, [0, 1.05, 0], 0, .006);
    b.ball('knob', .03, [.36, 1, .05]);
  } },
  pipe: { slots: { iron: ['rust'] }, make(b, r, k) {
    const l = k.size ?? 2;
    b.cyl('iron', .1, .1, l, [0, .1, 0], [0, 0, Math.PI / 2], 16);
    for (const x of [-1, 1]) b.cyl('iron', .14, .14, .04, [x * (l / 2 - .02), .1, 0], [0, 0, Math.PI / 2], 16);
  } },
  // a village and a castle: a market stall, a well, a smith's anvil, a torch on a wall, a lever, a bed, a bale of hay, an inn's hanging sign
  stall: { main: 'awning', slots: { wood: ['wood', { colour: '#8a6440' }], awning: ['fabric', { colour: '#a8342c' }], goods: ['fabric', { colour: '#c8a050' }] }, make(b, r, k) {
    const w = k.size ?? 2.4, d = w * .55, h = 2.3;
    b.box('wood', w, .06, d, [0, .85, 0], 0, .01).box('wood', w, .7, .03, [0, .5, d / 2 - .02], 0, .006);   // the counter and its front board
    for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) b.box('wood', .08, z > 0 ? h : h + .25, .08, [x * (w / 2 - .05), (z > 0 ? h : h + .25) / 2, z * (d / 2 - .05)], 0, .01);
    const slope = Math.atan2(.25, d), len = Math.hypot(d + .5, .3);
    b.box('awning', w + .3, .025, len, [0, h + .14, .12], [slope, 0, 0], .008);
    const n = Math.round((w + .3) / .3); for (let i = 0; i < n; i++) b.box('awning', (w + .3) / n * .98, .22, .012, [-(w + .3) / 2 + (i + .5) * (w + .3) / n, h - .02 - (i % 2) * .03, d / 2 + .37], 0, .004);   // the scalloped edge
    for (let i = 0; i < 5; i++) b.ball('goods', .1 + r() * .05, [-w / 2 + .3 + i * (w - .6) / 4, .97, (r() - .5) * d * .5], [1, .8, 1]);   // what is for sale
    b.box('wood', w * .3, .2, d * .4, [w * .3, .98, -d * .1], [0, r() * .3, 0], .01);
  } },
  well: { slots: { stone: ['stone', { colour: '#9a9488', dark: '#6a665e' }], wood: ['wood', { colour: '#6a4a2c' }], roof: ['planks', { colour: '#5a4030', dark: '#2e2016' }], rope: ['fabric', { colour: '#a8946a' }] }, make(b, r, k) {
    const R = (k.size ?? 1.6) / 2, h = .8;
    b.lathe('stone', [[R - .25, 0], [R, 0], [R + .02, h * .5], [R, h], [R + .04, h + .02], [R + .04, h + .1], [R - .27, h + .1], [R - .27, h + .02], [R - .25, h]], [0, 0, 0], 24);
    for (const x of [-1, 1]) b.box('wood', .12, 1.9, .12, [x * (R - .1), h + .95, 0], 0, .01);
    b.cyl('wood', .07, .07, 2 * R - .1, [0, h + 1.15, 0], [0, 0, Math.PI / 2], 12);   // the winch
    b.cyl('rope', .012, .012, .9, [0, h + .7, 0], 0, 6); b.lathe('wood', [[0, 0], [.12, 0], [.14, .22], [0, .22]], [0, h + .1, 0], 12);
    for (const s of [-1, 1]) b.box('roof', 2 * R + .5, .05, 1.05, [0, h + 2.05, s * .38], [s * .7, 0, 0], .01);
  } },
  anvil: { slots: { iron: ['metal', { colour: '#3a3a3c' }], log: ['bark'] }, make(b) {
    b.cyl('log', .28, .3, .55, [0, .275, 0], 0, 14);
    // an anvil's side, pushed through: feet, a waist, the face with its heel, then the horn to the front
    b.extrude('iron', [[-.26, 0], [.2, 0], [.2, .04], [.09, .07], [.07, .15], [.14, .19], [.27, .2], [.27, .27], [-.3, .27], [-.34, .25], [-.31, .2], [-.12, .18], [-.07, .15], [-.09, .07], [-.26, .04]], .19, [0, .55, 0], 0, .008);
    b.add('iron', new CylinderGeometry(.004, .07, .3, 14), [.42, .785, 0], [0, 0, -Math.PI / 2]);   // the horn
  } },
  torch: { slots: { iron: ['metal', { colour: '#2c2a28' }], stick: ['wood', { colour: '#5a3a1e' }], flame: null }, glows: { flame: '#ffa040' }, make(b, r, k) {
    const s = k.size ?? 1;   // on a wall facing +z, at its foot: the bracket, the stick held out and up
    b.box('iron', .1 * s, .22 * s, .03 * s, [0, 0, .015 * s], 0, .004).box('iron', .03 * s, .03 * s, .16 * s, [0, -.02 * s, .1 * s]);
    b.ring('iron', .045 * s, .01 * s, [0, 0, .18 * s], [Math.PI / 2, 0, 0]);
    b.cyl('stick', .025 * s, .018 * s, .5 * s, [0, .08 * s, .2 * s], [.35, 0, 0], 8);   // (leaning out from the wall, into its cup: leant back, it missed the cup)
    b.cyl('iron', .045 * s, .032 * s, .1 * s, [0, .3 * s, .27 * s], [.35, 0, 0], 10);
    b.lathe('flame', [[0, 0], [.045, .015], [.058, .05], [.05, .09], [.03, .14], [.012, .18], [0, .21]].map(([x, y]) => [x * s, y * s]), [0, .33 * s, .3 * s], 14);   // (a flame's teardrop, orange: a white ball read as a lamp)
  } },
  lever: { slots: { iron: ['metal', { colour: '#4a4846' }], grip: ['wood', { colour: '#4a3018' }] }, make(b, r, k) {
    const s = k.size ?? 1;   // a plate on a wall facing +z; the handle (named 'handle' by the dungeon kit when it turns) leans up
    b.box('iron', .2 * s, .32 * s, .04 * s, [0, 0, .02 * s], 0, .01);
    b.box('iron', .1 * s, .08 * s, .08 * s, [0, 0, .06 * s], 0, .01);   // (its pivot, and the handle leaning out to its grip: leant back, it missed it)
    b.cyl('iron', .02 * s, .02 * s, .36 * s, [0, .14 * s, .1 * s], [.5, 0, 0], 8);
    b.ball('grip', .045 * s, [0, .3 * s, .19 * s]);
  } },
  bed: { main: 'blanket', slots: { wood: ['wood', { colour: '#7a5434' }], cloth: ['fabric', { colour: '#7a6a5a' }], blanket: ['fabric', { colour: '#4a5a7a' }] }, make(b, r, k) {
    const L = k.size ?? 2, w = .95;
    for (const [x, z, hh] of [[-1, -1, .9], [1, -1, .9], [-1, 1, .5], [1, 1, .5]]) b.box('wood', .07, hh, .07, [x * (w / 2 - .035), hh / 2, z * (L / 2 - .035)], 0, .01);
    b.box('wood', w, .4, .04, [0, .6, -L / 2 + .02], 0, .01).box('wood', w, .16, .04, [0, .38, L / 2 - .02], 0, .01);
    for (const x of [-1, 1]) b.box('wood', .05, .14, L - .1, [x * (w / 2 - .03), .3, 0], 0, .008);
    b.box('cloth', w - .1, .16, L - .12, [0, .43, 0], 0, .06);   // the straw mattress
    b.box('cloth', w * .55, .1, .32, [0, .55, -L / 2 + .3], 0, .045);   // pillow
    b.box('blanket', w - .02, .05, L * .62, [0, .53, L * .16], 0, .02);
  } },
  hay: { slots: { straw: ['thatch', { colour: '#c8aa62', dark: '#8a7040' }], twine: ['fabric', { colour: '#6a5a3a' }] }, make(b, r, k) {
    const s = k.size ?? 1;
    b.box('straw', 1.1 * s, .45 * s, .55 * s, [0, .225 * s, 0], [0, (r() - .5) * .1, 0], .06 * s);
    for (const x of [-.3, .3]) b.box('twine', .02 * s, .46 * s, .56 * s, [x * s, .225 * s, 0], 0, .01);
  } },
  signboard: { slots: { iron: ['metal', { colour: '#2c2a28' }], board: ['paint', { colour: '#2e4a3a', under: '#6a5440' }] }, make(b, r, k) {
    const w = k.size ?? .8;   // an inn's sign hung out from a wall facing +z, its foot at the wall
    b.box('iron', .04, .04, w + .25, [0, 0, (w + .25) / 2], 0, .005);
    b.box('iron', .03, .03, .5, [0, -.2, .2], [Math.PI / 4, 0, 0]);
    for (const z of [.18, w + .02]) b.cyl('iron', .006, .006, .14, [0, -.07, z], 0, 4);
    b.box('board', .04, w * .7, w, [0, -.14 - w * .35, w / 2 + .1], 0, .01);
  } },
};
Object.assign(PROPS, YARD_PROPS);   // a yard, a dock, a building site (props-yard.js)
export const PROP_NAMES = Object.keys(PROPS);
export { PROPS };   // (for the kit test)

const shared = new Map();   // materials shared by every prop asking for the same recipe and colours
const shade = hex => '#' + [1, 3, 5].map(i => Math.round(parseInt(hex.slice(i, i + 2), 16) * .88 + 4).toString(16).padStart(2, '0')).join('');
const GILDS = new Set(['metal', 'paint', 'wood', 'planks', 'plastic', 'rust', 'concrete', 'stone']);
const matFor = (spec, colour, slot, first, metal, fresh) => {
  if (typeof spec === 'function') { const key = 'own:' + spec.name + (first && colour ? colour : ''); if (!shared.has(key)) shared.set(key, spec(first ? colour : null)); return shared.get(key); }   // (a material of the prop's own: props-yard.js's chain-link)
  const [name, look = {}] = spec, o = { ...look };
  if (first && colour) o.colour = colour;   // the maker's colour goes on the prop's main material
  // a metal named ('a golden barrel', 'a silver door'): the whole thing in it, cloth and glass as they were (a named colour
  // too, 'a red and gold chest': that colour on its main material, the metal on the rest)
  if (metal && GILDS.has(name) && !(first && colour)) return matFor(['metal', { colour: metal }], null, slot, false, null, fresh);
  if (fresh && (name === 'paint' || name === 'corrugated' || name === 'hull')) o.wear = 0;   // (new: wear false, its paint unchipped)
  if (o.under === 'shade') { o.under = shade(o.colour); o.metal ??= 0; }   // (paint worn to a duller coat of the same colour, and a coat, not metal: big painted steel reads as camouflage when its chips show bare metal; its edges are worn by wear())
  const key = name + JSON.stringify(o);
  if (!shared.has(key)) shared.set(key, material(name, o));
  return shared.get(key);
};

/**
 * A prop: 'crate' | 'barrel' | 'drum' | 'pallet' | 'table' | 'chair' | 'bench' | 'shelf' | 'lamp' |
 * 'fence' | 'sign' | 'bucket' | 'sack' | 'chest' | 'cone' | 'bin' | 'door' | 'pipe', and for a village or a
 * castle 'stall' | 'well' | 'anvil' | 'torch' | 'lever' | 'bed' | 'hay' | 'signboard', and for a yard, a dock or a
 * building site 'container' | 'crane' | 'barrier' | 'waterbarrier' | 'mesh' | 'oildrum' | 'pallets' | 'reel' |
 * 'cable' | 'bollard' | 'skip' (props-yard.js). Options: seed (small differences, and a container's, drum's, skip's
 * or water barrier's colour), size (its main measure in metres), colour (its main material), metal (a metal's colour:
 * '#d4a537' a golden chest, all of it but its cloth and glass; with a colour too, the colour on its main material), wear (options for
 * gs.models.wear, or false: new), tile (metres per texture repeat, 1), lit (lamp: how bright, 2).
 * The same prop asked for again (same options) is a copy sharing its shapes and materials: no making cost,
 * and copies that keep still merge into one draw.
 */
const made = new Map();   // finished props by everything that shapes them: copies share geometry and materials
export function prop(name, o = {}) {
  const P = PROPS[name];
  if (!P) throw new Error(`gs.models.prop: no prop '${name}' (try ${PROP_NAMES.join(', ')})`);
  const { seed = 0, wear: w = {}, tile = 1, lit = 2 } = o;
  const colour = o.colour ?? o.color ?? (o.metal ? undefined : typeof P.colour === 'function' ? P.colour(rngOf(seed + 7)) : undefined);   // (a prop with colours of its own picks one by seed: a container's shipping line)
  const metal = o.metal ?? undefined;
  const key = JSON.stringify([name, seed, colour, w, tile, lit, o.size, metal]);
  let parts = made.get(key);
  if (!parts) {
    pause('Models');   // (while a card loads, a frame may go by before each new prop: slices.js)
    const r = rngOf(seed + 1), b = new Build(); let first = true; parts = [];
    P.make(b, r, o);
    for (const [slot, spec] of Object.entries(P.slots)) {
      const geos = b.slots.get(slot); if (!geos) continue;
      const g = boxUV(mergeGeometries(geos, false), tile); for (const x of geos) x.dispose();
      const main = P.main ? slot === P.main : first;   // (the part a colour said goes on: its first, or the one it names, a door's panel and not its frame)
      const m = new Mesh(g, spec ? matFor(spec, colour, slot, main, metal, w === false) : pbr(P.glows?.[slot] || '#fff0c8', { glow: lit, rough: .4 }));
      if (spec) { first = false; if (w !== false) wear(m, { seed, ...w }); }
      parts.push({ slot, geo: m.geometry, mat: m.material, shadow: !!spec });
    }
    if (made.size >= 96 && !loading()) made.delete(made.keys().next().value);   // (a loading card keeps all it has made: it is asked for them again next pass)
    made.set(key, parts); built();
  }
  const out = new Group(); out.name = 'prop:' + name; out.userData.prop = name;
  for (const p of parts) { const m = new Mesh(p.geo, p.mat); m.castShadow = p.shadow; m.receiveShadow = true; m.name = p.slot; out.add(m); }
  return out;
}

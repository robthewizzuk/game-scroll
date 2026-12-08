// The everyday things gs.models.generate knows beyond its sculpts and builders: fruit and food, kitchen things,
// furniture, tools, instruments, toys, sports gear, plants and nature, clothes, small buildings, space, treasure and
// odds and ends. Each is drawn in code here as a gs.models.sculpt (lathe, extrude, rounded boxes, balls... crisp, or
// blended where it grows: fruit, rocks, animals), in a frame about 1 high, and made `size` metres across its longest side.
// The network picks one by name or drawing (its item head); its shapes come from here exactly, not from the network.
// Kit use only: games reach these through gs.models.generate. scripts/gen3d-model/build-dataset.mjs trains on them.
import { materialsOf } from './gen-detail.js';

const R = o => ({ rigid: true, ...o });
const box = (w, h, d, x = 0, y = h / 2, z = 0, slot = 0, o = {}) => R({ box: [w, h, d], at: [x, y, z], slot, round: Math.min(w, h, d) * .08, ...o });
const ball = (r, x = 0, y = r, z = 0, slot = 0, o = {}) => R({ ball: r, at: [x, y, z], slot, ...o });
const cyl = (r, h, x = 0, y = h / 2, z = 0, slot = 0, o = {}) => R({ cylinder: [r, h], at: [x, y, z], slot, ...o });
const cylT = (rt, rb, h, x = 0, y = h / 2, z = 0, slot = 0, o = {}) => R({ cylinder: [rt, rb, h], at: [x, y, z], slot, ...o });
const cone = (r, h, x = 0, y = 0, z = 0, slot = 0, o = {}) => R({ cone: [r, h], at: [x, y, z], slot, ...o });
const tor = (Rr, r, x = 0, y = 0, z = 0, slot = 0, o = {}) => R({ torus: [Rr, r], at: [x, y, z], slot, ...o });
const cap = (a, b, r, slot = 0, o = {}) => R({ capsule: [a, b], r, slot, ...o });
const tube = (p, r, slot = 0, soft = false) => p.slice(0, -1).map((a, i) => { const c = cap(a, p[i + 1], typeof r === 'function' ? r((i + .5) / (p.length - 1)) : r, slot); return soft ? S(c) : c; });
const lathe = (pts, slot = 0, o = {}) => ({ lathe: pts, slot, ...o });
const ext = (pts, depth, x = 0, y = 0, z = 0, slot = 0, o = {}) => ({ extrude: pts, depth, at: [x, y, z], slot, bevel: depth * .2, ...o });
// blended (not rigid): grown things melt together
const S = o => { const c = { ...o }; delete c.rigid; return c; };
const sball = (r, x = 0, y = r, z = 0, slot = 0, o = {}) => S(ball(r, x, y, z, slot, o));
const sbox = (w, h, d, x = 0, y = h / 2, z = 0, slot = 0, o = {}) => S(box(w, h, d, x, y, z, slot, o));
const scap = (a, b, r, slot = 0, o = {}) => S(cap(a, b, r, slot, o));
const m = (recipe, colour, more = {}) => [recipe, { colour, ...more }];
// a part that moves by itself, its own mesh (sculpt.js pivots it): a 'wheel' rolls, a 'rotor' spins round the upright,
// 'blades' spin on their axle, a 'lid' opens on its back top edge, a 'door' on its left side ('door@right': its right).
// Each wheel its own: named by where it is unless a name is given
let parts = 0;
const part = (kind, list, name = null) => { const id = name || kind + '@' + (++parts); return list.map(s => ({ ...s, part: id })); };
// a ring of n things round the upright axis
const ring = (n, f) => Array.from({ length: n }, (_, i) => f(i * Math.PI * 2 / n, i));
// a closed outline of n points from a radius at each angle
const around = (n, rf, cx = 0, cy = 0) => Array.from({ length: n }, (_, i) => { const a = i / n * Math.PI * 2, r = rf(a, i); return [cx + Math.cos(a) * r, cy + Math.sin(a) * r]; });
const star = (n, ro, ri, cx = 0, cy = 0) => around(n * 2, (a, i) => (i % 2 ? ri : ro), cx, cy).map(([x, y]) => [x, y]).map(([x, y], i, A) => { const a = -Math.PI / 2 + i * Math.PI / n, r = i % 2 ? ri : ro; return [cx + Math.cos(a) * r, cy + Math.sin(a) * r]; });

// a lathe's outline made smooth (Catmull-Rom, k points a step): fruit, eggs and bulbs are round, not cut
const smooth = (p, k = 4) => {
  const out = [];
  for (let i = 0; i < p.length - 1; i++) {
    const a = p[Math.max(0, i - 1)], b = p[i], c = p[i + 1], d = p[Math.min(p.length - 1, i + 2)];
    for (let j = 0; j < k; j++) { const t = j / k, t2 = t * t, t3 = t2 * t; out.push([0, 1].map(q => .5 * (2 * b[q] + (c[q] - a[q]) * t + (2 * a[q] - 5 * b[q] + 4 * c[q] - d[q]) * t2 + (3 * b[q] - a[q] - 3 * c[q] + d[q]) * t3))); }
  }
  out.push(p[p.length - 1]);
  return out.map(([x, y]) => [Math.max(0, +x.toFixed(4)), +y.toFixed(4)]);
};
// points along an arc in the xy plane (radius R round (0, cy), from angle a0 to a1, 0 straight down): a banana's curve
const arcXY = (n, R, cy, a0, a1) => Array.from({ length: n + 1 }, (_, i) => { const a = a0 + (a1 - a0) * i / n; return [R * Math.sin(a), cy - R * Math.cos(a), 0]; });
// a point turned about the x axis by t (a flower's head tipped to face the front)
const tiltX = ([x, y, z], t) => [x, y * Math.cos(t) - z * Math.sin(t), y * Math.sin(t) + z * Math.cos(t)];
// a crescent's outline: a circle of radius R less one of radius r dx to its right (a moon)
const crescent = (R, r, dx, n = 28) => {
  const x = (R * R - r * r + dx * dx) / (2 * dx), y = Math.sqrt(Math.max(0, R * R - x * x)), t = Math.atan2(y, x), f = Math.atan2(y, x - dx), out = [];
  for (let i = 0; i <= n; i++) { const a = t + (2 * Math.PI - 2 * t) * i / n; out.push([R * Math.cos(a), R * Math.sin(a)]); }
  for (let i = 1; i < n; i++) { const a = 2 * Math.PI - f - (2 * Math.PI - 2 * f) * i / n; out.push([dx + r * Math.cos(a), r * Math.sin(a)]); }
  return out;
};
// glass you see through (a jar, a wine glass, a window), and a screen that is off (a television, a phone)
const GLASS = (colour = '#d4e8ee', opacity = .35) => m('plastic', colour, { transparent: true, opacity, depthWrite: false });
const SCREEN = (colour = '#12161c') => m('plastic', colour, { gloss: 1 });   // (glass: smooth and dark, no scuffs)
const PI = Math.PI, PI2 = Math.PI * 2;
// a smooth body swept along a path (sculpt-arrays.js sweep: a banana, a carrot, a stalk, a hose): r one radius or one a point
const sweep = (pts, r, slot = 0, o = {}) => R({ sweep: pts, r, slot, ...o });
// a leaf, a petal, a husk: a flat blade swept along pts, widest in its middle and w wide there, thin (a share of w) through
const blade = (pts, w, slot = 0, o = {}) => sweep(pts, pts.map((_, i) => w * Math.sin(PI * i / (pts.length - 1)) ** .7), slot, { flat: [1, o.thin ?? .14], sides: 14, smooth: 4, ...o });
// n + 1 points from a to b, bowed out by bow in the middle along side (up unless said)
const bend = (a, b, bow = 0, n = 6, side = [0, 1, 0]) => Array.from({ length: n + 1 }, (_, i) => { const t = i / n, k = 4 * t * (1 - t) * bow; return [0, 1, 2].map(q => a[q] + (b[q] - a[q]) * t + side[q] * k); });
// a helix round the upright, n + 1 points from radius r0 at y0 to r1 at y1, turns times round (piped icing, a spring)
const helix = (n, turns, r0, r1, y0, y1, a0 = 0) => Array.from({ length: n + 1 }, (_, i) => { const t = i / n, a = a0 + t * turns * PI2, r = r0 + (r1 - r0) * t; return [Math.cos(a) * r, y0 + (y1 - y0) * t, Math.sin(a) * r]; });
// a ring of n blades from radius r0 at height y, l long and w wide, rising by up (or drooping): a calyx, a strawberry's top, a crown
// of pineapple leaves (o.turn turns the ring, o.vary their lengths, each blade's flat face round the ring)
const calyx = (n, r0, y, l, w, up, slot, o = {}) => ring(n, (a0, i) => { const a = a0 + (o.turn ?? 0), c = Math.cos(a), s = Math.sin(a), L = l * (1 + (o.vary ?? 0) * Math.sin(i * 2.3)); return blade([[c * r0, y, s * r0], [c * (r0 + L * .5), y + up * .6, s * (r0 + L * .5)], [c * (r0 + L), y + up - (o.droop ?? 0), s * (r0 + L)]], w, slot, { normal: up > .1 ? [c, 0, s] : [0, 1, 0], ...o }); });
// a banana's curve and its thickness along it
const BANANA = arcXY(10, .95, 1.1, -.92, .82), BANANA_R = [.03, .085, .12, .138, .145, .145, .14, .128, .1, .066, .048];

const THINGS = [];
/** One thing: key, family, metres across its longest side, the words for it, its materials (up to 4), its shapes. */
// (o.tile: the frame units a texture repeats in, .25 unless the thing's own pattern is finer: a coconut's fibres, a guitar's grain)
const T = (key, family, size, names, materials, shapes, o = {}) => THINGS.push({ key, family, size, names, materials, shapes, view: o.view || 'xy', blend: o.blend, res: o.res, tile: o.tile });

// ================================================================ fruit and vegetables
// (skins: peel, seeded and crust in recipes.js: a mottle, streaks, specks and pores, not one flat colour; stalks, leaves and
// calyxes are swept blades, sweep() and blade() above)
const LEAF = (colour = '#3f8a35') => m('peel', colour, { second: '#2a6a25', speck: '#8ab858', streaks: .4, specks: .05, gloss: .35 });
const STALK = (colour = '#4a3a22') => m('peel', colour, { second: '#6a5a32', speck: '#2a2014', streaks: .7, specks: .2, gloss: .1 });
T('apple', 'food', .09, ['apple', 'apples', 'red apple', 'green apple'], [m('peel', '#c3262d', { second: '#e8a040', speck: '#f0d8a0', streaks: .7, specks: .35, gloss: .6 }), STALK(), LEAF()], [
  lathe(smooth([[0, .05], [.16, .01], [.34, .06], [.45, .22], [.48, .42], [.45, .62], [.36, .78], [.22, .86], [.1, .82], [0, .74]]), 0, { seg: 48, ribs: 5, rib: .025 }),
  sweep([[0, .74, 0], [.01, .86, 0], [.05, .98, 0]], [.026, .021, .018], 1), tor(.035, .012, 0, .055, 0, 1), ball(.02, 0, .045, 0, 1),
  blade([[.04, .92, 0], [.16, .99, .04], [.32, .96, .03]], .075, 2, { normal: [0, 1, .2] })]);
T('pear', 'food', .11, ['pear', 'pears'], [m('peel', '#a9c14a', { second: '#c8a040', speck: '#7a5a30', streaks: .45, specks: .6, gloss: .35 }), STALK()], [
  lathe(smooth([[0, .04], [.2, 0], [.36, .07], [.44, .22], [.42, .4], [.3, .56], [.2, .7], [.15, .82], [.1, .9], [.04, .93], [0, .91]]), 0, { seg: 48 }),
  sweep([[0, .9, 0], [.02, 1, 0], [.07, 1.08, 0]], [.024, .02, .018], 1), ball(.028, 0, .035, 0, 1)]);
T('orange', 'food', .08, ['orange', 'oranges', 'tangerine', 'clementine', 'mandarin'], [m('peel', '#f08a1c', { second: '#f4a52a', speck: '#c86a10', streaks: .3, pores: .9, specks: .1, gloss: .45 }), LEAF('#4f7a2a')], [
  lathe(smooth([[0, .03], [.25, 0], [.42, .1], [.5, .3], [.5, .5], [.44, .7], [.3, .86], [.12, .92], [.04, .9], [0, .88]]), 0, { seg: 56 }),
  ...calyx(5, .01, .9, .07, .035, .015, 1, { thin: .3 }), cyl(.025, .04, 0, .92, 0, 1)]);
T('lemon', 'food', .09, ['lemon', 'lemons'], [m('peel', '#f2d93a', { second: '#e6e04a', speck: '#c8b020', streaks: .3, pores: .85, specks: .05, gloss: .5 }), STALK('#6a6a2a')], [
  sweep([[-.49, .33, 0], [-.42, .33, 0], [-.3, .33, 0], [-.1, .33, 0], [.1, .33, 0], [.3, .33, 0], [.42, .33, 0], [.49, .33, 0]], [.025, .1, .26, .32, .32, .26, .1, .025], 0, { sides: 48 }),
  ball(.03, -.5, .33, 0, 1)]);
T('banana', 'food', .2, ['banana', 'bananas'], [m('peel', '#f6d64c', { second: '#e8c23a', speck: '#6b4a1e', streaks: .3, specks: .3, gloss: .45 }), m('bark', '#3e3018'), m('peel', '#a9b546', { second: '#6a7a2a', speck: '#5a4a20', streaks: .5, specks: .2, gloss: .3 })], [
  sweep(BANANA.slice(0, 10), BANANA_R.slice(0, 10), 0, { faces: 5, face: .45, sides: 40, flat: [1, .92] }),
  sweep([BANANA[9], BANANA[10], [BANANA[10][0] + .05, BANANA[10][1] + .06, 0], [BANANA[10][0] + .11, BANANA[10][1] + .1, 0]], [.066, .048, .04, .04], 2, { faces: 5, face: .7, sides: 30 }),
  cylT(.042, .044, .02, BANANA[10][0] + .118, BANANA[10][1] + .105, 0, 1, { rot: [0, 0, -1.05], seg: 5 }),
  ball(.034, BANANA[0][0] - .004, BANANA[0][1] + .002, 0, 1, { scale: [1, 1, .9] })]);
T('cherry', 'food', .05, ['cherry', 'cherries'], [m('peel', '#8a0a18', { second: '#b81c2a', streaks: .3, specks: 0, gloss: .9 }), STALK('#4a6a25'), LEAF()], [
  ...[[-.17, 0, 0], [.19, .02, .05]].map(at => lathe(smooth([[0, .02], [.12, 0], [.19, .08], [.2, .2], [.16, .32], [.08, .37], [0, .34]]), 0, { seg: 40, at })),
  sweep([[-.17, .34, 0], [-.12, .6, 0], [-.02, .85, 0], [.02, .95, 0]], .016, 1), sweep([[.19, .36, .05], [.16, .62, .03], [.07, .86, 0], [.02, .95, 0]], .016, 1),
  blade([[.02, .95, 0], [.15, .99, -.05], [.32, .93, -.08]], .07, 2)]);
const GRAPES = (() => { const out = []; let k = 0; for (let y = .8; y > .1; y -= .095) { const r0 = .05 + .25 * Math.min(1, (y - .06) / .55) ** .8, n = Math.max(1, Math.round(r0 * 21)); for (let i = 0; i < n; i++) { const a = i / n * PI2 + y * 7; out.push([Math.cos(a) * r0, y + .02 * Math.sin(k * 1.7), Math.sin(a) * r0 * .8, .092 + .014 * Math.sin(k++ * 2.1)]); } } return out; })();
T('grapes', 'food', .14, ['grapes', 'grape', 'bunch of grapes', 'vine'], [m('peel', '#5a2468', { second: '#8a6a9a', speck: '#c0a8d0', streaks: .55, specks: .1, gloss: .15 }), STALK('#5a5a2a')], [
  ...GRAPES.map(([x, y, z, r]) => ball(r, x, y, z, 0, { seg: 16, scale: [1, 1.12, 1] })),
  sweep([[0, .72, 0], [0, .9, 0], [.03, 1, 0], [.08, 1.06, 0]], [.03, .028, .026, .024], 1), sweep([[0, .8, 0], [-.12, .72, .02], [-.2, .62, .04]], .014, 1)]);
T('strawberry', 'food', .05, ['strawberry', 'strawberries'], [m('seeded', '#d8232f', { seed: '#f0cf5a' }), LEAF()], [
  lathe(smooth([[0, 0], [.08, .04], [.24, .25], [.36, .5], [.4, .66], [.35, .78], [.18, .83], [0, .82]]), 0, { seg: 48, ribs: 7, rib: .03 }),
  ...calyx(9, .05, .82, .2, .06, 0, 1, { droop: .07, thin: .2, vary: .2 }), sweep([[0, .82, 0], [.01, .95, 0], [.04, 1.02, 0]], .024, 1)]);
T('watermelon', 'food', .35, ['watermelon', 'melon', 'watermelons'], [m('stripes', '#2f7a2f', { stripe: '#9ccf5a', angle: 0, count: 1 }), STALK('#5a6a2a')], [
  ball(.36, 0, .36, 0, 0, { scale: [1, 1.35, 1], rot: [0, 0, PI / 2], seg: 48, uv: [8, 2] }), sweep([[.47, .36, 0], [.52, .38, 0], [.55, .42, .02], [.53, .46, .05]], .018, 1)]);
T('pumpkin', 'food', .4, ['pumpkin', 'pumpkins', 'squash', 'gourd'], [m('peel', '#e8761c', { second: '#f0a040', speck: '#c86010', streaks: .5, specks: .15, gloss: .25 }), STALK('#5a6a2a')], [
  lathe(smooth([[0, .12], [.2, .02], [.38, .04], [.48, .16], [.52, .34], [.48, .52], [.36, .64], [.18, .68], [.08, .62], [0, .6]]), 0, { seg: 72, ribs: 10, rib: .1 }),
  sweep([[0, .58, 0], [.01, .72, 0], [.05, .84, .01], [.11, .88, .02]], [.07, .06, .05, .045], 1, { faces: 6, face: .4 })]);
T('tomato', 'food', .08, ['tomato', 'tomatoes'], [m('peel', '#d82a1f', { second: '#e85a2a', streaks: .25, specks: .05, gloss: .85 }), LEAF()], [
  lathe(smooth([[0, .06], [.2, 0], [.4, .06], [.52, .22], [.53, .4], [.46, .58], [.3, .7], [.12, .72], [0, .68]]), 0, { seg: 56, ribs: 6, rib: .035 }),
  ...calyx(5, .03, .69, .2, .045, .03, 1, { droop: .06, thin: .25, vary: .3 }), sweep([[0, .68, 0], [0, .78, 0], [.03, .84, 0]], .022, 1)]);
T('carrot', 'food', .2, ['carrot', 'carrots'], [m('peel', '#ec7a1e', { second: '#d8601a', speck: '#b85010', streaks: .8, specks: .2, gloss: .2 }), LEAF('#4a8a35')], [
  sweep([[0, .62, 0], [0, .5, 0], [.005, .35, 0], [.015, .18, 0], [.03, .04, 0], [.04, 0, 0]], [.12, .125, .11, .08, .04, .008], 0, { sides: 32 }),
  ...[.5, .38, .26, .15].map((y, i) => tor([.125, .11, .09, .07][i], .007, 0, y, 0)),
  ...ring(5, (a, i) => { const c = Math.cos(a), s = Math.sin(a), L = .3 + .06 * (i % 3), tip = [c * .16, .62 + L, s * .16]; return [sweep(bend([0, .6, 0], tip, .04, 4, [c, 0, s]), [.018, .016, .014, .012, .01], 1), ...[.45, .7, 1].map(t => blade([[c * .16 * t, .62 + L * t, s * .16 * t], [c * (.16 * t + .05), .62 + L * t + .05, s * (.16 * t + .05)], [c * (.16 * t + .1), .62 + L * t + .07, s * (.16 * t + .1)]], .03, 1, { thin: .25 }))]; }).flat()]);
T('potato', 'food', .1, ['potato', 'potatoes', 'spud'], [m('peel', '#b08a55', { second: '#8a6a3a', speck: '#5a4026', streaks: .5, specks: .7, gloss: 0 })], [
  sball(.3, -.12, .28, 0), sball(.28, .14, .26, .02), sball(.22, 0, .3, -.06), sball(.18, .05, .34, .12),
  ...[[-.36, .34, .05], [.1, .5, .1], [.38, .3, -.05], [-.1, .45, -.2], [.2, .2, .26]].map(([x, y, z]) => S(ball(.028, x, y, z, 0, { cut: true })))], { blend: .12 });
T('corn', 'food', .25, ['corn', 'corn on the cob', 'sweetcorn', 'maize'], [m('tiles', '#f2c84a', { grout: '#c8962a' }), m('peel', '#8fae4a', { second: '#c8c878', streaks: .8, specks: 0, gloss: .1 }), m('fabric', '#d8b878')], [
  lathe(smooth([[0, .1], [.12, .12], [.14, .3], [.14, .6], [.11, .82], [.05, .93], [0, .95]]), 0, { seg: 40 }),
  ...[[-1, .25, .05], [1, .2, -.05], [.2, .3, 1]].map(([x, h, z]) => blade([[x * .03, .06, z * .03], [x * .14, .3, z * .14], [x * .22, .55 + h * .2, z * .22], [x * .3, .7 + h * .3, z * .3]], .16, 1, { thin: .08, normal: [x, 0, z] })),
  ...ring(6, a => sweep(bend([0, .93, 0], [Math.cos(a) * .12, 1.04, Math.sin(a) * .12], .03, 3), .008, 2))]);
T('pineapple', 'food', .3, ['pineapple', 'pineapples'], [m('cobbles', '#c99a2e', { dark: '#7a5418', gap: '#4a3010' }), LEAF('#4a7a3a')], [
  lathe(smooth([[0, 0], [.18, 0], [.25, .1], [.27, .25], [.25, .42], [.18, .55], [.1, .6], [0, .6]]), 0, { seg: 48 }),
  ...calyx(8, .03, .58, .3, .05, .3, 1, { droop: .06, thin: .16, vary: .2 }), ...calyx(7, .02, .6, .24, .045, .32, 1, { turn: .4, thin: .16 }), ...calyx(5, .01, .62, .18, .04, .3, 1, { turn: .9, thin: .16 })]);
T('coconut', 'food', .12, ['coconut', 'coconuts'], [m('bark', '#6b4a2a'), m('leather', '#2a1a10')], [sball(.45, 0, .45, 0, 0, { scale: [1, 1.08, 1] }), ...ring(3, a => ball(.045, Math.cos(a) * .09, .93, Math.sin(a) * .09, 1, { scale: [1, .6, 1] }))], { tile: .08 });
T('peach', 'food', .08, ['peach', 'peaches', 'plum', 'apricot', 'nectarine'], [m('peel', '#f0a070', { second: '#d8483a', speck: '#f4c890', streaks: .5, specks: .1, gloss: .1 }), LEAF(), STALK()], [
  sball(.44, 0, .44, 0), sball(.3, .05, .44, .3, 0, { cut: true, scale: [.1, 1, .1] }), sweep([[.02, .84, 0], [.03, .94, 0]], .025, 2),
  blade([[.03, .92, 0], [.14, .98, .04], [.3, .95, .05]], .075, 1)]);
T('avocado', 'food', .11, ['avocado', 'avocados'], [m('skin', '#2f4a1e'), STALK('#5a4a2a')], [lathe(smooth([[0, 0], [.32, .06], [.4, .3], [.3, .58], [.2, .78], [0, .86]]), 0, { seg: 48 }), cylT(.03, .04, .06, 0, .87, 0, 1)]);
T('aubergine', 'food', .2, ['aubergine', 'eggplant'], [m('peel', '#3f1d4a', { second: '#5a2a6a', streaks: .3, specks: 0, gloss: .9 }), LEAF('#5a7a3a')], [
  sweep([[-.44, .22, 0], [-.25, .24, 0], [-.05, .27, 0], [.15, .31, 0], [.3, .35, 0], [.42, .38, 0]], [.06, .21, .24, .2, .13, .085], 0, { sides: 40 }),
  ...ring(5, a => blade([[.42, .38 + Math.cos(a) * .05, Math.sin(a) * .05], [.36, .38 + Math.cos(a) * .11, Math.sin(a) * .11], [.25, .38 + Math.cos(a) * .12, Math.sin(a) * .12]], .07, 1, { thin: .2, normal: [0, Math.cos(a), Math.sin(a)] })),
  sweep([[.4, .38, 0], [.5, .4, 0], [.57, .45, 0]], [.055, .042, .036], 1, { faces: 6, face: .5 })]);
const FLORETS = Array.from({ length: 22 }, (_, i) => { const y = 1 - (i + .5) / 22 * .62, r = Math.sqrt(1 - y * y), a = i * 2.39996; return [Math.cos(a) * r * .34, .5 + y * .3, Math.sin(a) * r * .34]; });
T('broccoli', 'food', .15, ['broccoli', 'cauliflower'], [m('dirt', '#3f7a2a', { dark: '#1e4a14' }), m('peel', '#8fb456', { second: '#b8cc80', streaks: .6, specks: 0, gloss: .15 })], [
  sweep([[0, 0, 0], [0, .2, 0], [0, .42, 0]], [.1, .085, .1], 1, { sides: 24 }), ...FLORETS.filter((_, i) => i % 4 === 1).map(([x, y, z]) => sweep([[0, .36, 0], [x * .6, y * .8, z * .6]], .035, 1)),
  ...FLORETS.map(([x, y, z], i) => sball(.11 + .02 * Math.sin(i * 1.7), x, y, z))], { blend: .04 });
T('mushroom cap', 'food', .08, ['button mushroom', 'toadstool cap'], [m('peel', '#e8dcc8', { second: '#d8c4a8', speck: '#b8a080', streaks: .3, specks: .2, gloss: .1 }), m('fabric', '#b8a890')], [
  lathe(smooth([[0, 0], [.18, 0], [.15, .35], [.45, .4], [.42, .6], [.2, .72], [0, .74]]), 0, { seg: 48 }), ...ring(30, a => box(.25, .045, .006, Math.cos(a) * .29, .385, Math.sin(a) * .29, 1, { rot: [0, -a, 0], round: 0 }))]);

// ================================================================ food
const CRUST = (colour = '#c88a42', dark = '#6a3a14', flour = 0) => m('crust', colour, { dark, flour });
T('bread', 'food', .3, ['bread', 'loaf', 'loaf of bread'], [CRUST('#c88a42', '#6a3a14', .35)], [sbox(.9, .3, .5, 0, .15, 0, 0, { round: .12 }), sball(.45, 0, .3, 0, 0, { scale: [1.05, .45, .58] }),
  ...[-.3, -.1, .1, .3].map(x => S(cap([x - .07, .5, -.18], [x + .07, .5, .18], .03, 0, { cut: true })))], { blend: .08, res: 80 });
T('baguette', 'food', .6, ['baguette', 'french stick'], [CRUST('#cf9248', '#7a4418', .5)], [scap([-.45, .09, 0], [.45, .09, 0], .09, 0, { scale: [1, .85, 1] }),
  ...[-.32, -.16, 0, .16, .32].map(x => S(cap([x - .07, .17, -.05], [x + .07, .17, .05], .022, 0, { cut: true })))], { blend: .03, res: 96 });
const CANDLE = PI2 / 5;
T('cake', 'food', .3, ['cake', 'birthday cake', 'gateau'], [m('plastic', '#f8efe4'), m('plastic', '#e04a7a'), m('stripes', '#f8f2c0', { stripe: '#4ab8e8', angle: 1, count: 2, wear: 0 }), m('plastic', '#f6c430')], [
  cyl(.45, .3, 0, .15, 0, 0, { seg: 64 }), cyl(.31, .22, 0, .41, 0, 0, { seg: 56 }), cyl(.316, .03, 0, .525, 0, 1, { seg: 56 }),
  ...ring(30, a => ball(.034, Math.cos(a) * .452, .3, Math.sin(a) * .452, 1)), ...ring(30, a => ball(.03, Math.cos(a) * .452, .025, Math.sin(a) * .452, 1)),
  ...ring(22, a => ball(.026, Math.cos(a) * .312, .31, Math.sin(a) * .312, 1)),
  ...ring(14, (a, i) => cap([Math.cos(a) * .318, .52, Math.sin(a) * .318], [Math.cos(a) * .32, .46 - .035 * (i % 3), Math.sin(a) * .32], .02, 1)),
  ...ring(5, a => cyl(.022, .16, Math.cos(a) * .18, .62, Math.sin(a) * .18, 2, { uv: [1, 2] })),
  ...ring(5, a => lathe(smooth([[0, 0], [.022, .02], [.028, .045], [.014, .08], [0, .1]]), 3, { at: [Math.cos(a) * .18, .7, Math.sin(a) * .18] }))]);
T('cupcake', 'food', .08, ['cupcake', 'muffin', 'fairy cake'], [m('stripes', '#f4f0e8', { stripe: '#e8a0c0', angle: 2, count: 6, wear: 0 }), m('plastic', '#f6c0d4'), m('peel', '#b81020', { second: '#d82a30', streaks: .2, specks: 0, gloss: .9 }), CRUST('#b87a3a', '#7a4418')], [
  lathe([[0, 0], [.27, 0], [.36, .42], [.34, .42], [0, .42]], 0, { seg: 54, ribs: 18, rib: .05 }), sball(.33, 0, .45, 0, 3, { scale: [1.05, .45, 1.05] }),
  sweep(helix(60, 2.6, .27, .03, .5, .88), Array.from({ length: 61 }, (_, i) => .12 - .07 * i / 60), 1, { sides: 24, ribs: 6, rib: .14 }),
  ball(.07, 0, .97, 0, 2, { seg: 24 }), sweep([[0, 1.02, 0], [.02, 1.1, 0], [.06, 1.15, 0]], .01, 2)]);
T('donut', 'food', .1, ['donut', 'doughnut', 'donuts', 'bagel'], [CRUST('#d8a060', '#a86a2a'), m('plastic', '#f08ab8'), m('plastic', '#f4e04a'), m('plastic', '#4ab8e8')], [
  tor(.3, .16, 0, .16, 0, 0, { seg: 12, tubSeg: 32, scale: [1, .8, 1] }), tor(.3, .165, 0, .19, 0, 1, { seg: 10, tubSeg: 32, scale: [1, .7, 1] }),
  ...ring(8, (a, i) => cap([Math.cos(a) * .44, .2, Math.sin(a) * .44], [Math.cos(a) * .46, .14 - .02 * (i % 3), Math.sin(a) * .46], .03, 1, { seg: 6 })),   // (kept near main's triangles: the picture check allows half again)
  ...ring(18, (a, i) => { const r = .22 + .14 * (i % 3) / 2; return box(.06, .022, .022, Math.cos(a + .12) * r, .31, Math.sin(a + .12) * r, 2 + (i % 2), { rot: [0, -a - PI / 2 - .4 * (i % 3 - 1), 0], round: 0 }); })]);   // (sprinkles: plain boxes, a few triangles each)
T('pizza', 'food', .35, ['pizza', 'pizzas'], [CRUST('#e0a85a', '#8a4a18', .15), m('peel', '#f2c860', { second: '#e8a040', speck: '#c83a1a', streaks: .8, specks: .45, gloss: .5 }), m('peel', '#a8241a', { second: '#7a1410', speck: '#e8c0a0', streaks: .4, specks: .6, gloss: .4 }), LEAF('#2f7a2a')], [
  cyl(.5, .04, 0, .02, 0, 0, { seg: 64 }), tor(.48, .045, 0, .05, 0, 0, { seg: 14, tubSeg: 64, scale: [1, .9, 1] }), cyl(.45, .03, 0, .055, 0, 1, { seg: 64 }),
  ...[[.2, .1], [-.15, .2], [.05, -.25], [-.25, -.12], [.22, -.18], [-.02, .02], [.3, .12], [-.12, -.3], [.1, .32]].map(([x, z]) => cyl(.068, .018, x, .078, z, 2, { scale: [1, 1, 1] })),
  ...[[.08, .16, .5], [-.22, .02, 2], [.14, -.08, 4], [-.06, -.18, 1]].map(([x, z, a]) => blade([[x, .09, z], [x + Math.cos(a) * .05, .095, z + Math.sin(a) * .05], [x + Math.cos(a) * .1, .09, z + Math.sin(a) * .1]], .04, 3))]);
T('burger', 'food', .12, ['burger', 'hamburger', 'cheeseburger', 'sandwich bun'], [CRUST('#d39a52', '#8a4a1a'), CRUST('#5a3020', '#2a160c'), m('plastic', '#f6c83c'), m('peel', '#5aa83a', { second: '#8acc5a', streaks: .6, specks: 0, gloss: .3 })], [
  lathe(smooth([[0, .5], [.4, .5], [.45, .56], [.44, .66], [.36, .78], [.2, .85], [0, .87]]), 0, { seg: 48 }), lathe(smooth([[0, .02], [.4, .02], [.44, .07], [.43, .15], [0, .16]]), 0, { seg: 48 }),
  ...Array.from({ length: 16 }, (_, i) => { const a = i * 2.4, r = .1 + .25 * ((i * .618) % 1), y = .5 + .37 * Math.sqrt(Math.max(0, 1 - (r / .46) ** 2)); return ball(.02, Math.cos(a) * r, y, Math.sin(a) * r, 2, { scale: [1.5, .6, 1], rot: [0, a, 0] }); }),
  lathe(smooth([[0, .17], [.45, .17], [.48, .23], [.46, .3], [0, .31]]), 1, { seg: 40, ribs: 12, rib: .03 }),
  box(.78, .025, .78, 0, .33, 0, 2, { rot: [0, .7, 0], round: .006 }), ...ring(4, a => box(.1, .02, .12, Math.cos(a + .7 + PI / 4) * .5, .3, Math.sin(a + .7 + PI / 4) * .5, 2, { rot: [0, -a - .7 - PI / 4, -.6], round: .006 })),
  lathe([[0, .38], [.5, .38], [.5, .42], [0, .44]], 3, { seg: 64, ribs: 14, rib: .14 })]);
const SLICE = k => [[-.5 * k, 0], [.5 * k, 0], [0, .8 * k]], WAVY = k => Array.from({ length: 36 }, (_, i) => { const t = i / 36 * 3, e = Math.floor(t), f = t - e, A = SLICE(k)[e], B = SLICE(k)[(e + 1) % 3], w = .035 * Math.sin(f * PI * 7); return [A[0] + (B[0] - A[0]) * f - (B[1] - A[1]) * w * 1.3, A[1] + (B[1] - A[1]) * f + (B[0] - A[0]) * w * 1.3]; });
T('sandwich', 'food', .15, ['sandwich'], [CRUST('#e9cf9a', '#b07a3a'), m('peel', '#4a9a3a', { second: '#8acc5a', streaks: .6, specks: 0, gloss: .3 }), m('peel', '#d84a2a', { second: '#e87a4a', streaks: .3, specks: .2, speck: '#f0c080', gloss: .6 }), m('peel', '#e8a0a0', { second: '#f0c0b8', streaks: .6, specks: .05, gloss: .3 })], [
  ext(SLICE(1), .12, 0, 0, .31, 0, { bevel: .03 }), ext(WAVY(1.04), .03, 0, -.01, .235, 1), ext(SLICE(.98), .04, 0, 0, .2, 3, { bevel: .01 }), ext(SLICE(.96), .04, 0, .01, .16, 2, { bevel: .008 }), ext(WAVY(1.03), .03, 0, -.01, .125, 1), ext(SLICE(1), .12, 0, 0, .05, 0, { bevel: .03 })], { view: 'xy' });
T('cheese', 'food', .15, ['cheese', 'wedge of cheese', 'cheese wedge'], [m('peel', '#f2c84a', { second: '#f6d870', speck: '#e0b030', streaks: .3, specks: .1, gloss: .2 })], [
  sbox(1, .45, .55, 0, .225, 0, 0, { round: .02 }), S(box(2, 1, 1, -.205, .68, 0, 0, { rot: [0, 0, .423], cut: true, round: 0 })),
  ...[[.3, .15, .275, .07], [-.05, .08, .275, .05], [.15, .3, .275, .045], [.38, .05, -.275, .06], [.1, .2, .275, .03], [-.2, .05, -.275, .05], [.3, .36, 0, .06], [-.05, .17, .1, .05]].map(([x, y, z, r]) => S(ball(r, x, y, z, 0, { cut: true })))], { blend: .01, res: 96 });
T('egg', 'food', .06, ['egg', 'eggs', 'easter egg', 'dragon egg'], [m('peel', '#f2e6d0', { second: '#e8d8bc', speck: '#c8a888', streaks: .3, specks: .25, gloss: .2 })], [R(lathe(smooth([[0, 0], [.2, .02], [.31, .14], [.33, .3], [.29, .5], [.2, .66], [.1, .74], [0, .76]]), 0, { seg: 48 }))]);
T('ice cream', 'food', .18, ['ice cream', 'ice-cream', 'ice cream cone', 'cone of ice cream', 'gelato'], [m('tiles', '#d9a35e', { grout: '#a8703a' }), m('plastic', '#f7c0d4'), m('plastic', '#f4ecd8'), m('peel', '#b81020', { second: '#d82a30', streaks: .2, specks: 0, gloss: .9 })], [
  lathe([[0, 0], [.03, .02], [.2, .6], [.22, .62], [0, .62]], 0, { seg: 40 }),
  sball(.24, 0, .68, 0, 1, { scale: [1, .85, 1] }), ...ring(9, (a, i) => sball(.065, Math.cos(a) * .2, .6, Math.sin(a) * .2, 1)), ...ring(5, (a, i) => scap([Math.cos(a + .3) * .21, .6, Math.sin(a + .3) * .21], [Math.cos(a + .3) * .215, .52 - .04 * (i % 2), Math.sin(a + .3) * .215], .04, 1)),
  sball(.19, 0, .9, 0, 2, { scale: [1, .9, 1] }), ...ring(8, a => sball(.05, Math.cos(a) * .16, .83, Math.sin(a) * .16, 2)),
  ball(.055, 0, 1.08, 0, 3, { seg: 24 }), sweep([[0, 1.12, 0], [.02, 1.2, 0], [.06, 1.24, 0]], .01, 3)], { blend: .04 });
const SPIRAL = (a0, n = 64) => Array.from({ length: n + 1 }, (_, i) => { const t = i / n, a = a0 + t * 3 * PI2, r = .03 + .29 * t; return [Math.cos(a) * r, .64 + Math.sin(a) * r, 0]; });
T('lollipop', 'food', .2, ['lollipop', 'lolly', 'sucker'], [m('plastic', '#f04a8a', { gloss: .85 }), m('plastic', '#fbf4f0', { gloss: .85 }), m('plastic', '#f4f0e4')], [
  sweep(SPIRAL(0), .058, 0, { sides: 16 }), sweep(SPIRAL(PI), .058, 1, { sides: 16 }), ball(.06, 0, .64, 0, 0), cyl(.33, .1, 0, .64, 0, 1, { rot: [PI / 2, 0, 0], seg: 48, scale: [.97, .9, .97] }), cyl(.025, .6, 0, .3, 0, 2)]);
T('candy', 'food', .06, ['candy', 'sweet', 'sweets', 'bonbon', 'toffee'], [m('stripes', '#e8343a', { stripe: '#ffffff', angle: 1, count: 1 })], [ball(.22, 0, .25, 0, 0, { scale: [1, 1.3, 1], rot: [0, 0, PI / 2], uv: [3, 2], seg: 32 }),
  lathe([[.03, 0], [.04, .05], [.17, .22], [0, .23]], 0, { seg: 32, ribs: 8, rib: .35, rot: [0, 0, -PI / 2], at: [.25, .25, 0] }), lathe([[.03, 0], [.04, .05], [.17, .22], [0, .23]], 0, { seg: 32, ribs: 8, rib: .35, rot: [0, 0, PI / 2], at: [-.25, .25, 0] })]);
T('cookie', 'food', .08, ['cookie', 'biscuit', 'cookies'], [CRUST('#c88a4a', '#8a5020'), m('peel', '#3a2416', { second: '#2a180c', streaks: .4, specks: 0, gloss: .35 })], [
  { puff: around(28, (a, i) => .5 + .025 * Math.sin(a * 5 + 1) + .015 * Math.sin(a * 11), 0, 0), depth: .13, slot: 0, rot: [-PI / 2, 0, 0], at: [0, .065, 0] },
  ...[[.2, .1], [-.2, .2], [.05, -.25], [-.2, -.15], [.25, -.2], [0, .05], [.33, .2], [-.34, .02], [.1, .34], [-.05, -.4]].map(([x, z], i) => box(.07, .04, .06, x, .12, z, 1, { rot: [i * .3, i * 1.3, i * .2], round: .015 }))]);
T('pie', 'food', .25, ['pie', 'tart', 'apple pie'], [CRUST('#d8a258', '#9a5a20'), m('brushed', '#a8b0bc'), m('peel', '#a8202a', { second: '#701018', streaks: .5, specks: 0, gloss: .7 })], [
  lathe([[0, 0], [.42, 0], [.5, .18], [.53, .2], [0, .2]], 1, { seg: 64 }), cyl(.47, .02, 0, .2, 0, 2, { seg: 48 }),
  ...ring(32, a => ball(.042, Math.cos(a) * .48, .23, Math.sin(a) * .48, 0, { scale: [1.2, .8, 1], rot: [0, -a, 0] })),
  ...[-.27, -.09, .09, .27].map(x => box(.07, .03, .9 * Math.sqrt(1 - (x / .47) ** 2), x, .23, 0, 0, { round: .012 })), ...[-.27, -.09, .09, .27].map(z => box(.9 * Math.sqrt(1 - (z / .47) ** 2), .03, .07, 0, .25, z, 0, { round: .012 }))]);
T('sausage', 'food', .15, ['sausage'], [m('peel', '#9a4a2a', { second: '#6a2a18', speck: '#c8805a', streaks: .5, specks: .2, gloss: .6 })], [
  sweep(bend([-.42, .11, 0], [.42, .11, 0], .06, 6, [0, 0, 1]), [.06, .1, .105, .105, .105, .1, .06], 0, { sides: 28 }), ...[-1, 1].map(x => sweep([[x * .43, .11, 0], [x * .47, .11, 0], [x * .49, .12, .01]], [.03, .02, .012], 0, { faces: 5, face: .6 }))]);
T('drumstick', 'food', .15, ['drumstick', 'chicken leg', 'leg of meat', 'meat'], [CRUST('#b8702a', '#7a3a10'), m('peel', '#f2ead8', { second: '#e0d4b8', streaks: .3, specks: 0, gloss: .2 })], [
  sball(.25, .2, .25, 0, 0, { scale: [1.4, 1, 1] }), sball(.13, -.05, .25, 0, 0), sweep([[-.08, .24, 0], [-.3, .22, 0], [-.44, .22, 0]], [.055, .045, .05], 1), ball(.065, -.47, .26, .04, 1), ball(.065, -.47, .18, -.04, 1)], { blend: .08 });
T('steak', 'food', .2, ['steak', 'ham'], [CRUST('#7a3a22', '#3a1a0c'), m('plastic', '#2a1610')], [
  { puff: around(28, a => .42 + .07 * Math.sin(a * 2 + .5) + .04 * Math.sin(a * 5)), depth: .13, slot: 0, rot: [-PI / 2, 0, 0], at: [0, .07, 0] },
  ...[-.2, -.07, .06, .19].map(x => box(.05, .008, .5 - Math.abs(x) * .7, x, .134, 0, 1, { rot: [0, .6, 0], round: .004 }))]);   // (grill marks seared into its top, not stood on it)
T('bone', 'food', .25, ['bone', 'dog bone', 'bones'], [m('peel', '#efe6d0', { second: '#d8ccb0', speck: '#c8b898', streaks: .3, specks: .15, gloss: .1 })], [sweep([[-.38, .15, 0], [0, .15, 0], [.38, .15, 0]], [.08, .065, .08], 0, { sides: 24 }), ...[[-.38, .08], [-.38, -.08], [.38, .08], [.38, -.08]].map(([x, z]) => ball(.11, x, .15, z, 0, { seg: 28 }))]);
// a cup's handle: an ear from (x0, y0) out and down to (x0, y1), round in a plane through the upright, w out, r thick
const EAR = (x0, y0, y1, w, r, slot = 0) => sweep([[x0 - .02, y0, 0], [x0 + w * .7, y0 + .01, 0], [x0 + w, (y0 + y1) / 2 + (y0 - y1) * .15, 0], [x0 + w * .75, y1 + (y0 - y1) * .08, 0], [x0 - .02, y1, 0]], r, slot, { flat: [1, .7], sides: 18 });
const SAUCER = (slot, R = .6) => lathe([[0, 0], [R * .5, 0], [R * .53, .02], [R * .6, .03], [R, .07], [R * 1.03, .09], [R * .98, .09], [R * .6, .055], [R * .5, .045], [0, .045]], slot, { seg: 56 });
const ENAMEL = (colour = '#eef0f2') => m('plastic', colour, { gloss: .55 });
T('cup of coffee', 'kitchen', .1, ['coffee', 'cup of coffee', 'cup of tea', 'tea', 'latte', 'espresso'], [m('plastic', '#f4f0e8', { gloss: .6 }), m('peel', '#4a2a14', { second: '#c89a6a', speck: '#e8c8a0', streaks: .7, specks: .1, gloss: .8 })], [
  lathe([[0, .045], [.24, .045], [.27, .06], [.3, .09], [.38, .7], [.385, .72], [.375, .73], [.355, .72], [.29, .12], [0, .12]], 0, { seg: 48 }), cyl(.35, .02, 0, .62, 0, 1, { seg: 48 }),
  EAR(.36, .6, .3, .18, .03), SAUCER(0)]);

// ================================================================ kitchen
T('mug', 'kitchen', .11, ['mug', 'mugs', 'tankard'], [m('plastic', '#3a72c8', { gloss: .6 })], [
  lathe([[0, 0], [.31, 0], [.34, .02], [.35, .06], [.35, .78], [.345, .8], [.33, .805], [.315, .8], [.31, .78], [.31, .08], [0, .08]], 0, { seg: 56 }), EAR(.34, .66, .22, .24, .05)]);
T('cup', 'kitchen', .09, ['cup', 'teacup', 'cups'], [m('plastic', '#f4f0e8', { gloss: .6 }), m('plastic', '#3a72c8', { gloss: .6 })], [
  lathe([[0, .045], [.2, .045], [.22, .06], [.25, .09], [.4, .55], [.405, .57], [.395, .575], [.375, .56], [.23, .11], [0, .11]], 0, { seg: 48 }), EAR(.36, .48, .22, .14, .025), SAUCER(1, .55), tor(.398, .008, 0, .565, 0, 1, { tubSeg: 48 })]);
T('teapot', 'kitchen', .25, ['teapot', 'tea pot'], [m('plastic', '#f2ead8', { gloss: .6 }), m('plastic', '#3a72c8', { gloss: .6 })], [   // (the picture check draws it: at most half again main's triangles)
  lathe(smooth([[0, 0], [.26, 0], [.3, .02], [.4, .1], [.46, .25], [.45, .42], [.34, .54], [.2, .58], [0, .58]], 2), 0, { seg: 32 }),
  lathe(smooth([[0, .56], [.2, .56], [.19, .6], [.12, .65], [0, .67]], 2), 1, { seg: 28 }), lathe([[0, .66], [.04, .66], [.05, .7], [.03, .74], [0, .75]], 1, { seg: 16 }),
  sweep([[.36, .16, 0], [.5, .22, 0], [.6, .34, 0], [.68, .48, 0], [.75, .55, 0]], [.1, .075, .055, .042, .04], 0, { sides: 12, smooth: 3 }),
  sweep([[-.36, .46, 0], [-.55, .48, 0], [-.63, .32, 0], [-.56, .16, 0], [-.4, .13, 0]], .045, 0, { flat: [1, .65], sides: 10, smooth: 3 }),
  tor(.462, .012, 0, .32, 0, 1, { seg: 4, tubSeg: 36 })]);
T('bowl', 'kitchen', .18, ['bowl', 'bowls', 'dish'], [m('plastic', '#d8e0e8', { gloss: .55 }), m('plastic', '#3a72c8', { gloss: .55 })], [
  lathe([[0, 0], [.2, 0], [.22, .02], [.23, .05], [.3, .08], [.45, .22], [.5, .3], [.495, .312], [.48, .31], [.43, .23], [.29, .11], [0, .11]], 0, { seg: 56 }), tor(.49, .008, 0, .3, 0, 1, { tubSeg: 56 })]);
T('plate', 'kitchen', .25, ['plate', 'plates', 'saucer'], [m('plastic', '#f4f2ee', { gloss: .6 }), m('plastic', '#3a72c8', { gloss: .6 })], [
  lathe([[0, .005], [.25, .005], [.26, 0], [.29, 0], [.3, .012], [.33, .02], [.36, .03], [.5, .065], [.505, .075], [.495, .08], [.36, .05], [.33, .04], [0, .04]], 0, { seg: 64 }), tor(.455, .005, 0, .069, 0, 1, { tubSeg: 64, scale: [1, .5, 1] })]);
T('frying pan', 'kitchen', .45, ['frying pan', 'pan', 'skillet', 'wok'], [m('gunmetal', '#2a2c30'), m('wood', '#6a4426'), m('brushed', '#9aa0a8')], [
  lathe([[0, 0], [.3, 0], [.34, .01], [.37, .04], [.4, .13], [.41, .14], [.395, .145], [.36, .055], [.32, .035], [0, .035]], 0, { seg: 64 }),
  box(.1, .05, .06, .44, .12, 0, 2, { round: .015, rot: [0, 0, .12] }), ...[-.018, .018].map(z => ball(.012, .4, .11, z, 2)),
  sweep([[.47, .13, 0], [.62, .16, 0], [.8, .19, 0], [.9, .2, 0]], [.03, .036, .036, .032], 1, { flat: [1, .62], sides: 20 }), tor(.016, .006, .87, .2, 0, 2, { rot: [0, 0, .1] })]);
T('saucepan', 'kitchen', .35, ['saucepan', 'cooking pot', 'stockpot'], [m('brushed', '#c0c6cc'), m('plastic', '#1e1e22'), GLASS('#d4e8ee', .3)], [
  lathe([[0, 0], [.3, 0], [.33, .015], [.34, .04], [.34, .45], [.35, .46], [.33, .465], [.32, .45], [.32, .05], [0, .05]], 0, { seg: 56 }),
  lathe(smooth([[0, .54], [.2, .53], [.3, .49], [.345, .465], [0, .465]]), 2, { seg: 48 }), tor(.34, .012, 0, .468, 0, 0, { tubSeg: 56 }), lathe(smooth([[0, .54], [.05, .54], [.06, .57], [.04, .6], [0, .61]]), 1),
  box(.08, .05, .06, .37, .38, 0, 0, { round: .015 }), sweep([[.4, .39, 0], [.6, .42, 0], [.8, .45, 0]], [.026, .03, .028], 1, { flat: [1, .7] })]);
T('jar', 'kitchen', .15, ['jar', 'jars', 'jam jar', 'honey jar', 'pickle jar'], [GLASS(), m('brushed', '#c8a040'), m('plastic', '#e08a1a', { gloss: .7 }), m('paint', '#f2ead8', { wear: 0 })], [
  lathe([[0, 0], [.32, 0], [.36, .05], [.36, .7], [.3, .78], [.26, .8], [0, .8]], 0, { seg: 48 }), lathe([[0, .8], [.3, .8], [.31, .82], [.31, .9], [.29, .92], [0, .92]], 1, { seg: 48, ribs: 40, rib: .015 }),
  cyl(.33, .55, 0, .33, 0, 2, { seg: 48 }), cyl(.362, .26, 0, .38, 0, 3, { seg: 48, uv: [1, 1] })]);
T('bottle', 'kitchen', .3, ['bottle', 'bottles', 'wine bottle', 'beer bottle'], [GLASS('#2a6a3a', .75), m('paint', '#e8e0c8', { wear: 0 }), m('brushed', '#b89040')], [
  lathe([[0, 0], [.14, 0], [.16, .01], [.17, .03], [.17, .55], [.12, .68], [.065, .78], [.06, .95], [.07, .955], [.07, .97], [0, .97]], 0, { seg: 40 }),
  cyl(.172, .22, 0, .3, 0, 1, { seg: 40 }), cyl(.072, .1, 0, .92, 0, 2, { seg: 32 }), cylT(.066, .08, .07, 0, .83, 0, 1, { seg: 32 })]);
T('wine glass', 'kitchen', .2, ['wine glass', 'glass', 'champagne glass', 'chalice glass'], [GLASS(), m('plastic', '#7a1020', { transparent: true, opacity: .85 })], [
  lathe([[0, 0], [.24, 0], [.24, .015], [.04, .03], [.025, .1], [.025, .42], [.06, .48], [.17, .55], [.23, .7], [.21, .95], [.2, .95], [.215, .7], [.16, .565], [.05, .51], [0, .5]], 0, { seg: 48 }),
  lathe([[0, .515], [.06, .52], [.15, .57], [.2, .66], [0, .66]], 1, { seg: 48 })]);
T('glass of water', 'kitchen', .12, ['glass of water', 'tumbler', 'drinking glass', 'water glass'], [GLASS(), GLASS('#8ac8e8', .6)], [
  lathe([[0, 0], [.28, 0], [.32, .9], [.3, .9], [.26, .07], [0, .07]], 0, { seg: 48 }), cylT(.29, .265, .6, 0, .37, 0, 1, { seg: 48 }),
  box(.16, .14, .16, -.06, .64, .03, 0, { rot: [.3, .5, .2], round: .03 }), box(.14, .12, .14, .1, .63, -.06, 0, { rot: [-.2, 1.1, .3], round: .03 })]);
T('can', 'kitchen', .12, ['can', 'tin', 'tin can', 'soda can', 'can of soda', 'can of beans'], [m('paint', '#d82a2a', { wear: 0 }), m('brushed', '#c8ced6')], [
  cyl(.3, .76, 0, .45, 0, 0, { seg: 48 }), lathe([[0, .83], [.24, .83], [.25, .85], [.27, .9], [.285, .91], [.27, .915], [.255, .9], [.23, .86], [0, .86]], 1, { seg: 48 }),
  lathe([[.3, .83], [.28, .87], [.27, .9], [.25, .9]], 1, { seg: 48 }), lathe([[0, .02], [.22, 0], [.26, .015], [.3, .07], [0, .07]], 1, { seg: 48 }),
  tor(.04, .012, .06, .875, 0, 1, { scale: [1.4, 1, 1] }), box(.08, .01, .05, .12, .872, 0, 1, { round: .004 })]);
T('jug', 'kitchen', .25, ['jug', 'pitcher', 'milk jug', 'water jug'], [m('plastic', '#e8ecf0', { gloss: .6 })], [
  lathe([[0, 0], [.27, 0], [.3, .02], [.38, .3], [.34, .6], [.3, .85], [.34, .92], [.33, .93], [.31, .92], [.27, .85], [0, .85]], 0, { seg: 56 }),
  sweep([[-.33, .78, 0], [-.52, .76, 0], [-.6, .55, 0], [-.52, .3, 0], [-.37, .22, 0]], .05, 0, { flat: [1, .6] }), cone(.1, .16, .3, .86, 0, 0, { rot: [0, 0, -1.2] })]);
T('vase', 'kitchen', .35, ['vase', 'vases', 'urn', 'amphora'], [m('plastic', '#3a6ab8', { gloss: .7 }), m('paint', '#f2e8cf', { wear: 0 })], [
  lathe(smooth([[0, 0], [.2, 0], [.24, .03], [.4, .3], [.36, .55], [.16, .78], [.18, .95], [.22, 1], [.19, 1.005], [.14, .82], [0, .82]]), 0, { seg: 56 }), tor(.395, .012, 0, .32, 0, 1, { tubSeg: 56 }), tor(.375, .008, 0, .42, 0, 1, { tubSeg: 56 }), tor(.17, .01, 0, .85, 0, 1, { tubSeg: 40 })]);
T('candle', 'kitchen', .2, ['candle', 'candles', 'candlestick'], [m('plastic', '#f2ead0'), m('crystal', '#ffb030', { glow: 2 }), m('brushed', '#c8a040'), m('plastic', '#1a1a1a')], [
  cyl(.12, .62, 0, .41, 0), lathe([[0, .72], [.12, .72], [.11, .74], [.06, .73], [0, .72]], 0), ...ring(5, (a, i) => sweep([[Math.cos(a) * .12, .72, Math.sin(a) * .12], [Math.cos(a) * .126, .64 - .05 * (i % 3), Math.sin(a) * .126], [Math.cos(a) * .124, .55 - .1 * (i % 2), Math.sin(a) * .124]], [.022, .018, .012], 0)),
  sweep([[0, .72, 0], [.004, .77, 0], [.012, .8, 0]], .007, 3), lathe(smooth([[0, 0], [.035, .03], [.045, .07], [.03, .12], [0, .16]]), 1, { at: [.01, .78, 0] }),
  lathe([[0, 0], [.35, 0], [.36, .02], [.3, .05], [.13, .08], [.15, .12], [.13, .13], [0, .13]], 2, { seg: 48 }), sweep([[.34, .04, 0], [.48, .08, 0], [.5, .16, 0], [.44, .2, 0], [.38, .14, 0]], .018, 2)]);
T('basket', 'kitchen', .35, ['basket', 'baskets', 'hamper', 'picnic basket', 'wicker basket'], [m('thatch', '#c49a5a')], [
  lathe([[0, 0], [.32, 0], [.42, .4], [.39, .42], [.29, .04], [0, .04]], 0, { seg: 48, ribs: 24, rib: .02 }), tor(.41, .025, 0, .41, 0, 0, { tubSeg: 48 }), tor(.33, .02, 0, .03, 0, 0, { tubSeg: 48 }),
  sweep(Array.from({ length: 13 }, (_, i) => { const a = i / 12 * PI; return [Math.cos(a) * .38, .41 + Math.sin(a) * .36, 0]; }), .025, 0, { twist: 12, faces: 4, face: .3 })]);
T('toaster', 'kitchen', .25, ['toaster'], [m('brushed', '#c8ced6'), m('plastic', '#1e1e22'), m('plastic', '#d8282a', { gloss: .6 })], [
  box(.8, .55, .45, 0, .3, 0, 0, { round: .1 }), box(.82, .05, .47, 0, .04, 0, 1, { round: .02 }), ...[.1, -.1].map(z => box(.5, .02, .07, 0, .575, z, 1, { round: .01 })),
  box(.04, .3, .05, .4, .35, 0, 1, { round: .01 }), box(.07, .04, .06, .44, .42, 0, 2, { round: .015 }), cyl(.035, .03, .41, .2, .1, 1, { rot: [0, 0, PI / 2] }), box(.6, .006, .01, 0, .48, .226, 1)]);
T('fridge', 'kitchen', 1.8, ['fridge', 'refrigerator', 'freezer'], [ENAMEL(), m('brushed', '#b8c0c8'), m('plastic', '#2a2c30')], [
  box(.5, .97, .42, 0, .5, -.015, 0, { round: .03 }), box(.48, .04, .02, 0, .02, .19, 2, { round: .005 }), ...[-.2, .2].map(x => cyl(.02, .02, x, .01, .15, 2)),
  ...part('door@right', [box(.5, .62, .03, 0, .34, .21, 0, { round: .012 }), box(.025, .3, .03, .2, .5, .24, 1, { round: .01 }), box(.1, .02, .006, -.15, .58, .226, 1, { round: .003 })]),
  ...part('door@right', [box(.5, .34, .03, 0, .82, .21, 0, { round: .012 }), box(.025, .14, .03, .2, .75, .24, 1, { round: .01 })]), box(.5, .008, .01, 0, .652, .222, 2)]);
T('oven', 'kitchen', .9, ['oven', 'cooker', 'stove'], [ENAMEL(), SCREEN('#202428'), m('plastic', '#1e1e22'), m('brushed', '#b8c0c8')], [
  box(.9, .9, .8, 0, .47, 0, 0, { round: .02 }), box(.9, .04, .8, 0, .02, 0, 2, { round: .01 }), box(.9, .2, .05, 0, 1.0, -.375, 0, { round: .015 }),
  ...[[-.2, -.15, .13], [.2, -.15, .1], [-.2, .17, .1], [.2, .17, .13]].flatMap(([x, z, r]) => [cyl(r, .015, x, .93, z, 2, { seg: 32 }), tor(r * .6, .008, x, .94, z, 2), tor(r * .3, .008, x, .94, z, 2)]),
  ...ring(4, (a, i) => cyl(.035, .04, -.3 + i * .2, .97, -.33, 2, { rot: [PI / 2, 0, 0] })), cyl(.015, .02, .36, .97, -.345, 1, { rot: [PI / 2, 0, 0] }),
  ...part('door', [box(.82, .58, .03, 0, .4, .41, 0, { round: .01 }), box(.62, .32, .02, 0, .38, .43, 1, { round: .02 }), sweep([[-.32, .64, .44], [-.3, .66, .48], [.3, .66, .48], [.32, .64, .44]], .016, 3)]),
  box(.82, .12, .03, 0, .1, .41, 0, { round: .01 }), box(.2, .02, .02, 0, .12, .43, 3, { round: .008 })]);
T('microwave', 'kitchen', .5, ['microwave', 'microwave oven'], [ENAMEL('#e8eaec'), SCREEN('#202428'), m('plastic', '#1e1e22'), m('crystal', '#5af07a', { glow: 1.2 })], [
  box(1, .58, .7, 0, .29, 0, 0, { round: .03 }), ...[-.4, .4].flatMap(x => [-.28, .28].map(z => cyl(.025, .02, x, .01, z, 2))),
  ...part('door', [box(.72, .5, .03, -.12, .3, .36, 0, { round: .015 }), box(.55, .38, .02, -.14, .3, .38, 1, { round: .03 }), box(.03, .3, .04, .2, .3, .385, 2, { round: .01 })]),
  box(.2, .5, .02, .37, .3, .355, 2, { round: .01 }), box(.15, .06, .01, .37, .48, .366, 3, { round: .005 }),
  ...Array.from({ length: 9 }, (_, i) => box(.035, .03, .012, .33 + (i % 3) * .042, .38 - Math.floor(i / 3) * .05, .368, 0, { round: .006 })), cyl(.035, .02, .37, .14, .37, 0, { rot: [PI / 2, 0, 0] })]);
T('rolling pin', 'kitchen', .45, ['rolling pin'], [m('wood', '#c89a62')], [sweep([[-.5, .13, 0], [-.42, .13, 0], [-.36, .13, 0], [-.3, .13, 0], [0, .13, 0], [.3, .13, 0], [.36, .13, 0], [.42, .13, 0], [.5, .13, 0]], [.045, .055, .05, .12, .125, .12, .05, .055, .045], 0, { sides: 32, smooth: 3 })]);
T('spoon', 'kitchen', .18, ['spoon', 'ladle', 'wooden spoon'], [m('brushed', '#c8ced6')], [
  S(ball(.13, .3, .07, 0, 0, { scale: [1.45, .4, 1] })), S(ball(.12, .31, .11, 0, 0, { scale: [1.4, .35, .9], cut: true })),
  S(cap([.12, .06, 0], [-.2, .08, 0], .022)), S(cap([-.2, .08, 0], [-.45, .12, 0], .032, 0, { scale: [1, .5, 1] }))], { blend: .03 });
T('fork', 'kitchen', .18, ['fork', 'forks', 'cutlery', 'knife and fork'], [m('brushed', '#c8ced6')], [
  S(cap([-.45, .12, 0], [-.15, .07, 0], .03, 0, { scale: [1, .45, 1] })), S(cap([-.15, .07, 0], [.1, .06, 0], .02)), sbox(.12, .025, .15, .15, .06, 0, 0, { round: .01 }),
  ...[-.054, -.018, .018, .054].map(z => cap([.2, .06, z], [.42, .075, z], .012))], { blend: .015 });

// ================================================================ furniture and the home
T('sofa', 'home', 2, ['sofa', 'couch', 'settee', 'loveseat'], [m('fabric', '#6a7ea8'), m('wood', '#4a3020'), m('fabric', '#5e7298')], [
  box(1, .16, .44, 0, .17, 0, 0, { round: .04 }), box(1, .5, .12, 0, .34, -.16, 0, { round: .05 }),
  ...[-1, 1].flatMap(s => [box(.09, .33, .44, s * .465, .255, 0, 0, { round: .035 }), cyl(.06, .44, s * .465, .42, 0, 0, { rot: [PI / 2, 0, 0], seg: 20 })]),
  ...[-1, 1].flatMap(s => [box(.41, .09, .25, s * .21, .295, .09, 2, { round: .04 }), box(.41, .25, .1, s * .21, .45, -.07, 2, { round: .05, rot: [-.15, 0, 0] })]),
  ...[[-.46, .19], [.46, .19], [-.46, -.19], [.46, -.19]].map(([x, z]) => cylT(.022, .014, .09, x, .045, z, 1))]);
T('armchair', 'home', 1, ['armchair', 'arm chair', 'easy chair', 'recliner'], [m('fabric', '#a8503a'), m('wood', '#4a3020'), m('fabric', '#94442f')], [
  box(.8, .22, .76, 0, .24, 0, 0, { round: .06 }), box(.8, .66, .18, 0, .57, -.31, 0, { round: .08, rot: [-.08, 0, 0] }),
  ...[-1, 1].flatMap(s => [box(.14, .32, .74, s * .38, .38, 0, 0, { round: .06 }), cyl(.085, .74, s * .38, .56, 0, 0, { rot: [PI / 2, 0, 0], seg: 20 })]),
  box(.58, .1, .6, 0, .4, .07, 2, { round: .05 }), box(.56, .42, .1, 0, .66, -.19, 2, { round: .06, rot: [-.12, 0, 0] }),
  ...[[-.34, .3], [.34, .3], [-.34, -.3], [.34, -.3]].map(([x, z]) => cylT(.03, .02, .13, x, .065, z, 1))]);
T('stool', 'home', .6, ['stool', 'bar stool', 'footstool'], [m('wood', '#9a6a3a'), m('wood', '#7a4e2a')], [
  lathe(smooth([[0, .9], [.36, .9], [.4, .93], [.39, .98], [.34, 1], [0, 1]], 2), 0, { seg: 32 }),
  ...ring(3, a => cap([Math.cos(a) * .12, .9, Math.sin(a) * .12], [Math.cos(a) * .3, 0, Math.sin(a) * .3], .035, 1)), tor(.23, .02, 0, .35, 0, 1, { seg: 8, tubSeg: 32 })], { tile: .1 });
T('desk', 'home', 1.3, ['desk', 'writing desk', 'office desk', 'workbench'], [m('wood', '#8a5a32'), m('brushed', '#b0b6bc')], [
  box(1, .05, .5, 0, .58, 0), box(.3, .55, .48, -.33, .28, 0), box(.04, .55, .45, .47, .28, 0), box(.26, .12, .02, -.33, .45, .25, 0, { round: .01 }), box(.26, .12, .02, -.33, .28, .25, 0, { round: .01 }), box(.08, .02, .02, -.33, .45, .265, 1), box(.08, .02, .02, -.33, .28, .265, 1)]);
T('wardrobe', 'home', 2, ['wardrobe', 'closet', 'cupboard', 'cabinet', 'dresser', 'chest of drawers'], [m('wood', '#7a4e2a'), m('brushed', '#c8a040'), m('wood', '#5e3a1e')], [
  box(.55, .9, .28, 0, .51, -.01, 0, { round: .008 }), box(.6, .035, .32, 0, .975, -.01, 2, { round: .01 }), box(.57, .02, .3, 0, .95, -.01, 2, { round: 0 }), box(.58, .06, .31, 0, .03, -.01, 2, { round: .01 }),
  ...[-1, 1].flatMap(s => part(s < 0 ? 'door@left' : 'door@right', [box(.272, .86, .02, s * .138, .51, .14, 0, { round: .006 }), box(.2, .36, .012, s * .138, .72, .152, 2, { round: .01 }), box(.2, .3, .012, s * .138, .3, .152, 2, { round: .01 }),
    cyl(.012, .016, s * .03, .52, .158, 1, { rot: [PI / 2, 0, 0], seg: 12 }), ball(.018, s * .03, .52, .17, 1, { seg: 12 })]))]);
T('bookshelf', 'home', 1.8, ['bookshelf', 'bookcase', 'book shelf', 'shelves of books', 'library'], [m('wood', '#7a4e2a'), m('fabric', '#a83a2a'), m('fabric', '#2a5a9a'), m('fabric', '#3a8a4a')], [
  box(.6, 1, .04, 0, .5, -.13), box(.04, 1, .3, -.3, .5, 0), box(.04, 1, .3, .3, .5, 0), ...[0, .25, .5, .75, .98].map(y => box(.6, .03, .3, 0, y + .015, 0)),
  ...[0, 1, 2, 3].flatMap(r => Array.from({ length: 9 }, (_, i) => box(.05, .17 + ((i * 7 + r * 3) % 4) * .015, .2, -.24 + i * .058, .03 + r * .25 + .09, 0, 1 + (i + r) % 3, { round: .005 })))]);
T('rug', 'home', 2, ['rug', 'carpet', 'mat', 'doormat'], [m('fabric', '#a8402a'), m('fabric', '#ead8b0'), m('fabric', '#2a3a6a')], [
  box(1, .02, .65, 0, .01, 0, 0, { round: .005 }),
  ...[-1, 1].flatMap(s => [box(.92, .022, .03, 0, .011, s * .28, 1, { round: 0 }), box(.03, .022, .53, s * .445, .011, 0, 1, { round: 0 }), box(.84, .023, .014, 0, .0115, s * .24, 2, { round: 0 }), box(.014, .023, .47, s * .405, .0115, 0, 2, { round: 0 })]),
  ext([[0, -.2], [.3, 0], [0, .2], [-.3, 0]], .006, 0, .02, 0, 2, { rot: [-PI / 2, 0, 0], bevel: 0 }), ext([[0, -.1], [.15, 0], [0, .1], [-.15, 0]], .006, 0, .023, 0, 1, { rot: [-PI / 2, 0, 0], bevel: 0 }),
  ...[-1, 1].flatMap(s => Array.from({ length: 16 }, (_, i) => box(.05, .006, .012, s * .52, .005, -.3 + i * .04, 1, { round: 0 })))]);
T('cushion', 'home', .45, ['cushion', 'pillow', 'pillows', 'beanbag', 'bean bag'], [m('fabric', '#d8a83a'), m('fabric', '#a87a1a')], [
  { puff: around(40, a => .56 - .07 * Math.cos(4 * a)), depth: .34, slot: 0, at: [0, .55, 0] }, ball(.035, 0, .55, .17, 1, { scale: [1, 1, .5] })]);
T('bathtub', 'home', 1.7, ['bathtub', 'bath', 'tub', 'bath tub'], [m('plastic', '#f4f6f8'), m('brushed', '#c8ced6')], [
  S(box(1, .35, .45, 0, .2, 0, 0, { round: .12 })), S(box(.92, .35, .37, 0, .3, 0, 0, { cut: true, round: .1 })), cyl(.015, .12, .42, .44, -.15, 1), ...[[-.42, .18], [.42, .18], [-.42, -.18], [.42, -.18]].map(([x, z]) => ball(.04, x, .03, z, 1))], { blend: .02 });
T('toilet', 'home', .75, ['toilet', 'loo', 'lavatory'], [m('plastic', '#f4f6f8'), m('brushed', '#c8ced6')], [
  lathe(smooth([[0, 0], [.17, 0], [.18, .04], [.15, .2], [.22, .34], [.3, .44], [.32, .5], [0, .5]], 2), 0, { seg: 32, scale: [1, 1, 1.3] }),
  tor(.25, .035, 0, .525, .02, 0, { seg: 8, tubSeg: 40, scale: [1, 1, 1.3] }), box(.55, .46, .2, 0, .74, -.32, 0, { round: .04 }), box(.58, .04, .23, 0, .985, -.32, 0, { round: .015 }),
  cyl(.045, .016, 0, 1.012, -.32, 1, { seg: 20 }), cyl(.07, .12, 0, .5, -.24, 0, { seg: 20 })]);
T('sink', 'home', .7, ['sink', 'basin', 'washbasin'], [m('plastic', '#f4f6f8'), m('brushed', '#c8ced6')], [
  lathe(smooth([[0, 0], [.14, 0], [.13, .06], [.1, .4], [.12, .62], [.2, .72], [0, .72]], 2), 0, { seg: 28 }),
  lathe([[0, .72], [.42, .72], [.46, .86], [.46, .92], [.42, .92], [.38, .78], [0, .78]], 0, { seg: 40, scale: [1, 1, .75] }), cyl(.03, .004, 0, .782, 0, 1, { seg: 16 }),
  sweep([[0, .9, -.29], [0, 1.02, -.28], [0, 1.06, -.22], [0, 1.01, -.15]], .018, 1, { sides: 12, smooth: 3 }), cyl(.035, .03, 0, .91, -.29, 1, { seg: 16 }),
  ...[-1, 1].flatMap(s => [cyl(.022, .05, s * .13, .94, -.28, 1, { seg: 12 }), box(.07, .014, .014, s * .13, .97, -.28, 1, { round: 0, rot: [0, s * .5, 0] })])]);
T('television', 'home', 1.1, ['television', 'tv', 'telly', 'screen', 'monitor', 'computer screen'], [m('plastic', '#1a1c20'), SCREEN(), m('brushed', '#55595f')], [
  box(1, .58, .03, 0, .53, 0, 0, { round: .012 }), box(.6, .36, .05, 0, .52, -.035, 0, { round: .03 }), box(.965, .545, .006, 0, .53, .016, 1, { round: 0 }), box(.05, .008, .005, 0, .253, .016, 2, { round: 0 }),
  box(.08, .22, .03, 0, .16, -.035, 2, { round: .01 }), cyl(.16, .016, 0, .008, -.02, 2, { scale: [1.5, 1, .7], seg: 40 })]);
T('laptop', 'home', .35, ['laptop', 'computer', 'notebook computer', 'pc'], [m('brushed', '#b8bec6'), SCREEN(), m('plastic', '#2a2c30'), m('brushed', '#a6acb4')], [
  box(1, .04, .7, 0, .02, 0, 0, { round: .02 }),
  ...Array.from({ length: 5 }, (_, r) => Array.from({ length: 13 }, (_, c) => box(r === 4 && c > 3 && c < 9 ? .001 : .058, .008, .052, -.42 + c * .07, .043, -.27 + r * .065, 2, { round: 0 }))).flat(), box(.34, .008, .052, 0, .043, -.01, 2, { round: 0 }),
  box(.3, .004, .17, 0, .041, .2, 3, { round: 0 }),
  ...part('lid', [box(1, .65, .03, 0, .34, -.36, 0, { rot: [-.25, 0, 0], round: .02 }), box(.9, .55, .01, 0, .34, -.34, 1, { rot: [-.25, 0, 0], round: 0 })])]);
T('phone', 'home', .15, ['phone', 'mobile', 'smartphone', 'mobile phone', 'cellphone', 'cell phone', 'tablet'], [m('plastic', '#1a1c20'), SCREEN('#0e1a2e'), m('plastic', '#3a8ee8', { glow: .5 }), m('plastic', '#f2a63a', { glow: .5 })], [
  box(.48, 1, .05, 0, .5, 0, 0, { round: .06 }), box(.44, .93, .006, 0, .5, .026, 1, { round: 0 }),
  ...Array.from({ length: 20 }, (_, i) => { const c = i % 4, r = (i / 4) | 0; return box(.07, .07, .004, -.15 + c * .1, .82 - r * .12, .03, 2 + (c + r) % 2, { round: .015, seg: 1 }); }),
  ...Array.from({ length: 4 }, (_, c) => box(.07, .07, .004, -.15 + c * .1, .12, .03, 3 - c % 2, { round: .015, seg: 1 })), box(.3, .1, .002, 0, .12, .0295, 1, { round: 0 }),
  box(.16, .16, .012, -.12, .86, -.03, 0, { round: .03 }), ...[[-.155, .895], [-.085, .825]].map(([x, y]) => cyl(.028, .01, x, y, -.038, 1, { rot: [PI / 2, 0, 0], seg: 16 })),
  box(.006, .12, .02, .243, .72, 0, 0, { round: 0 }), cyl(.012, .004, 0, .94, .03, 0, { rot: [PI / 2, 0, 0], seg: 12 })]);
T('book', 'home', .25, ['book', 'books', 'novel', 'spellbook', 'spell book', 'diary', 'journal', 'notebook', 'atlas'], [m('leather', '#7a1e1e'), m('paint', '#f2ead8'), m('brushed', '#c8a040')], [
  box(.7, .018, 1, 0, .009, 0, 0, { round: .006 }), box(.7, .018, 1, 0, .151, 0, 0, { round: .006 }), cyl(.08, 1, -.31, .08, 0, 0, { rot: [PI / 2, 0, 0], seg: 20 }),
  box(.66, .124, .97, .02, .08, 0, 1, { round: .003 }), ...[-.38, -.32, .32, .38].map(z => cyl(.084, .014, -.31, .08, z, 2, { rot: [PI / 2, 0, 0], seg: 20 })),
  ...[-1, 1].flatMap(s => [box(.5, .004, .012, .03, .161, s * .42, 2, { round: 0 }), box(.012, .004, .85, .03 + s * .25, .161, 0, 2, { round: 0 })])]);   // (no gold oval in the middle of the cover: a crest printed there left it showing round the crest as a dark patch)
T('stack of books', 'home', .3, ['stack of books', 'pile of books', 'books pile'], [m('leather', '#7a1e1e'), m('leather', '#1e4a7a'), m('leather', '#2a6a3a'), m('paint', '#f2ead8')], [
  ...[[.8, .14, 1, 0, .07, 0, 0], [.7, .12, .9, .03, .2, .2, 1], [.75, .16, .95, -.02, .34, -.15, 2], [.6, .1, .8, 0, .47, .4, 0]].flatMap(([w, h, d, x, y, ry, sl]) => {
    const c = Math.cos(ry), s = Math.sin(ry), at = k => [x + c * k, y, -s * k];
    return [box(w, .016, d, x, y + h / 2 - .008, 0, sl, { rot: [0, ry, 0], round: .005 }), box(w, .016, d, x, y - h / 2 + .008, 0, sl, { rot: [0, ry, 0], round: .005 }),
      box(.024, h, d, ...at(-w / 2 + .012), sl, { rot: [0, ry, 0], round: .008 }), box(w - .035, h - .03, d - .03, ...at(.003), 3, { rot: [0, ry, 0], round: 0 })];
  })]);
T('picture frame', 'home', .5, ['picture', 'picture frame', 'painting', 'frame', 'portrait', 'photo'], [m('wood', '#a87a3a'), m('paint', '#8ab8e0'), m('paint', '#4a8a3a'), m('paint', '#f2c43a')], [
  ext([[-.5, -.4], [.5, -.4], [.5, .4], [-.5, .4]], .06, 0, .4, 0, 0, { holes: [[[-.42, -.32], [-.42, .32], [.42, .32], [.42, -.32]]] }),
  ext([[-.43, -.33], [.43, -.33], [.43, .33], [-.43, .33]], .045, 0, .4, .005, 0, { holes: [[[-.39, -.29], [-.39, .29], [.39, .29], [.39, -.29]]], bevel: .006 }),
  box(.8, .6, .01, 0, .4, -.005, 1, { round: 0 }),
  ext([[-.39, -.29], [.39, -.29], [.39, -.04], [.22, .05], [.04, -.05], [-.16, .08], [-.39, -.06]], .006, 0, .4, .003, 2, { bevel: 0, seg: 12 }),
  ext([[-.39, -.29], [.39, -.29], [.39, -.14], [.1, -.06], [-.39, -.18]], .006, 0, .4, .007, 2, { bevel: 0 }), cyl(.06, .006, .22, .6, .002, 3, { rot: [PI / 2, 0, 0], seg: 24 })]);
T('mirror', 'home', .8, ['mirror', 'looking glass', 'hand mirror'], [m('brushed', '#c8a040'), m('brushed', '#e8eef2', { gloss: 1 }), m('wood', '#5a3418')], [
  tor(.3, .028, 0, .58, 0, 0, { rot: [PI / 2, 0, 0], scale: [1, 1, 1.3], tubSeg: 48 }), cyl(.3, .014, 0, .58, 0, 1, { rot: [PI / 2, 0, 0], scale: [1, 1, 1.3], seg: 48 }),
  ...[-1, 1].flatMap(s => [cap([s * .37, .03, 0], [s * .37, .66, 0], .02, 2, { seg: 12 }), ball(.032, s * .37, .7, 0, 0, { seg: 14 }), cyl(.02, .07, s * .335, .58, 0, 0, { rot: [0, 0, PI / 2], seg: 12 }), box(.08, .03, .26, s * .37, .015, 0, 2, { round: .012 })]),
  cap([-.37, .1, 0], [.37, .1, 0], .015, 2, { seg: 10 }), ball(.04, 0, .985, 0, 0, { seg: 14 })]);
T('clock', 'home', .3, ['clock', 'wall clock', 'alarm clock', 'watch face'], [m('paint', '#c8343a'), m('paint', '#f4f2ea'), m('plastic', '#1a1c20')], [
  cyl(.48, .16, 0, .5, 0, 0, { rot: [Math.PI / 2, 0, 0], seg: 40 }), cyl(.42, .02, 0, .5, .08, 1, { rot: [Math.PI / 2, 0, 0], seg: 40 }), box(.03, .32, .012, Math.sin(.55) * .15, .5 + Math.cos(.55) * .15, .095, 2, { rot: [0, 0, -.55] }), box(.04, .2, .012, Math.sin(2.2) * .09, .5 + Math.cos(2.2) * .09, .105, 2, { rot: [0, 0, -2.2] }), cyl(.03, .02, 0, .5, .11, 2, { rot: [Math.PI / 2, 0, 0] }),
  ...ring(12, (a, i) => box(.02, i % 3 ? .04 : .07, .01, Math.sin(a) * .36, .5 + Math.cos(a) * .36, .092, 2, { rot: [0, 0, -a] })),
  ball(.1, -.3, .98, 0), ball(.1, .3, .98, 0), cyl(.03, .14, -.3, .06, 0, 2), cyl(.03, .14, .3, .06, 0, 2)]);
T('grandfather clock', 'home', 2, ['grandfather clock', 'longcase clock', 'tall clock'], [m('wood', '#5a3418'), m('paint', '#f4f2ea'), m('brushed', '#c8a040'), GLASS()], [
  box(.34, .16, .22, 0, .08, 0, 0, { round: .01 }), box(.36, .02, .24, 0, .16, 0, 0, { round: 0 }), box(.26, .52, .17, 0, .43, 0, 0, { round: .008 }), box(.32, .03, .21, 0, .695, 0, 0, { round: .006 }),
  box(.13, .34, .005, 0, .44, .088, 3, { round: 0 }), cyl(.045, .008, 0, .33, .075, 2, { rot: [PI / 2, 0, 0], seg: 24 }), box(.008, .22, .004, 0, .45, .075, 2, { round: 0 }),
  box(.34, .26, .22, 0, .84, 0, 0, { round: .01 }), cyl(.11, .01, 0, .84, .112, 1, { rot: [PI / 2, 0, 0], seg: 36 }), tor(.11, .008, 0, .84, .113, 2, { rot: [PI / 2, 0, 0], seg: 6, tubSeg: 36 }),
  ...ring(12, (a, i) => box(.008, i % 3 ? .014 : .024, .003, Math.sin(a) * .09, .84 + Math.cos(a) * .09, .118, 0, { rot: [0, 0, -a], round: 0 })),
  box(.01, .07, .004, .015, .865, .12, 0, { rot: [0, 0, -.6], round: 0 }), box(.012, .05, .004, -.018, .83, .122, 0, { rot: [0, 0, 2.3], round: 0 }),
  ...[-1, 1].map(s => cyl(.012, .24, s * .15, .84, .1, 2, { seg: 12 })),
  ext([[-.19, 0], [.19, 0], [.19, .03], [.08, .06], [0, .1], [-.08, .06], [-.19, .03]], .24, 0, .97, 0, 0, { bevel: .01 }), ...[-.17, .17].map(x => ball(.02, x, 1.02, .1, 2, { seg: 12 })), ball(.026, 0, 1.09, 0, 2, { seg: 14 })]);
T('lamp shade', 'home', .5, ['table lamp', 'bedside lamp', 'desk lamp', 'lampshade'], [m('fabric', '#f0dca0', { glow: .6 }), m('brushed', '#c8a040'), m('plastic', '#3a6a8a', { gloss: .7 })], [
  lathe(smooth([[0, 0], [.2, 0], [.21, .03], [.12, .07], [.17, .2], [.18, .3], [.1, .42], [.05, .46], [.03, .52], [0, .52]], 2), 2, { seg: 40 }),
  cyl(.012, .14, 0, .58, 0, 1, { seg: 10 }), ball(.02, 0, .99, 0, 1, { seg: 12 }),
  lathe([[.16, .5], [.34, .95], [.33, .95], [.155, .51]], 0, { seg: 64, ribs: 24, rib: .04 })]);
T('floor lamp', 'home', 1.7, ['floor lamp', 'standard lamp', 'standing lamp'], [m('fabric', '#f0dca0', { glow: .6 }), m('gunmetal', '#2a2c30'), m('brushed', '#c8a040')], [
  lathe(smooth([[0, 0], [.12, 0], [.125, .008], [.1, .02], [.02, .03], [0, .03]], 2), 1, { seg: 32 }), cyl(.012, .8, 0, .43, 0, 1, { seg: 12 }),
  ...[.2, .55].map(y => cyl(.016, .02, 0, y, 0, 2, { seg: 12 })), cyl(.01, .03, .018, .7, 0, 2, { rot: [0, 0, PI / 2], seg: 8 }),
  lathe([[.07, .8], [.16, 1], [.15, 1], [.065, .81]], 0, { seg: 48, ribs: 18, rib: .04 }), ball(.012, 0, .84, 0, 2, { seg: 10 })]);
T('light bulb', 'home', .12, ['light bulb', 'bulb', 'lightbulb', 'idea'], [m('crystal', '#fff4c0', { glow: 1.2 }), m('brushed', '#b8bec6'), m('crystal', '#ffd070', { glow: 3 }), m('plastic', '#2a2a2e')], [
  lathe(smooth([[0, 1], [.3, .95], [.4, .75], [.3, .5], [.18, .38], [0, .38]]), 0, { seg: 32 }),
  lathe(smooth([[.18, .38], [.185, .32], [.18, .3], [.185, .26], [.18, .24], [.185, .2], [.17, .16], [.12, .1], [.06, .07], [0, .07]], 1), 1, { seg: 28 }),
  cyl(.05, .04, 0, .06, 0, 3, { seg: 16 }), cyl(.03, .02, 0, .03, 0, 1, { seg: 12 })]);
T('fan', 'home', .5, ['fan', 'electric fan', 'desk fan', 'ceiling fan'], [m('plastic', '#e8ecf0'), m('plastic', '#3a72c8'), m('brushed', '#c8ced6')], [
  lathe(smooth([[0, 0], [.2, 0], [.21, .02], [.15, .05], [0, .06]], 2), 0, { seg: 32 }), ...[-.04, .0, .04].map((x, i) => cyl(.012, .01, x - .02 + .1, .055, .1, 1 - (i % 2), { seg: 10 })),
  cyl(.03, .5, 0, .3, 0, 0, { seg: 16 }), ball(.09, 0, .58, -.03, 0, { scale: [1, 1, 1.3], seg: 18 }), cyl(.04, .05, 0, .58, .06, 0, { rot: [PI / 2, 0, 0], seg: 16 }),
  ...part('blades', [...ring(3, a => ext([[0, 0], [.08, .1], [.06, .3], [-.04, .28], [-.06, .1]], .01, 0, .58, .09, 1, { rot: [0, 0, a] })), ball(.04, 0, .58, .1, 1, { scale: [1, 1, .6], seg: 14 })]),
  ...[.38, .26, .14].flatMap(r => [tor(r, .006, 0, .58, .14, 2, { rot: [PI / 2, 0, 0], seg: 4, tubSeg: 40 }), tor(r, .006, 0, .58, .04, 2, { rot: [PI / 2, 0, 0], seg: 4, tubSeg: 40 })]),
  ...ring(12, a => cap([Math.cos(a) * .38, .58 + Math.sin(a) * .38, .14], [Math.cos(a) * .04, .58 + Math.sin(a) * .04, .15], .004, 2, { seg: 4 })), tor(.38, .016, 0, .58, .09, 2, { rot: [PI / 2, 0, 0], seg: 6, tubSeg: 40, scale: [1, 2, 1] })]);
T('radio', 'home', .3, ['radio', 'boombox', 'stereo', 'speaker', 'loudspeaker'], [m('plastic', '#3a3c42'), m('fabric', '#1a1a1c'), m('brushed', '#b8bec6'), m('plastic', '#d84a2a')], [
  box(1, .55, .3, 0, .28, 0, 0, { round: .04 }),
  ...[-1, 1].flatMap(s => [tor(.16, .014, s * .3, .26, .15, 2, { rot: [PI / 2, 0, 0], seg: 6, tubSeg: 36 }), lathe([[0, -.02], [.155, 0], [.07, -.05], [0, -.06]], 1, { seg: 32, rot: [PI / 2, 0, 0], at: [s * .3, .26, .16] }), ball(.035, s * .3, .26, .13, 2, { seg: 14 })]),
  box(.24, .16, .01, 0, .3, .152, 1, { round: 0 }), box(.2, .04, .006, 0, .44, .152, 2, { round: 0 }), ...Array.from({ length: 5 }, (_, i) => box(.03, .02, .03, -.08 + i * .04, .565, .05, i === 0 ? 3 : 2, { round: 0 })),
  cyl(.03, .02, .4, .48, .15, 2, { rot: [PI / 2, 0, 0], seg: 16 }), cyl(.03, .02, -.4, .48, .15, 2, { rot: [PI / 2, 0, 0], seg: 16 }),
  sweep([[-.38, .55, 0], [-.36, .68, 0], [-.2, .72, 0], [.2, .72, 0], [.36, .68, 0], [.38, .55, 0]], .025, 2, { sides: 10, smooth: 3 })]);
T('camera', 'home', .15, ['camera', 'photo camera', 'video camera'], [m('plastic', '#1e2024'), GLASS('#3a5a7a', .7), m('brushed', '#b8bec6'), m('leather', '#3a2a22')], [
  box(1, .58, .36, 0, .33, 0, 0, { round: .05 }), box(1.004, .34, .364, 0, .3, 0, 3, { round: .04 }), box(.2, .62, .1, -.42, .34, .17, 3, { round: .05 }),
  cyl(.25, .1, 0, .3, .23, 2, { rot: [PI / 2, 0, 0], seg: 36 }), cyl(.23, .14, 0, .3, .35, 0, { rot: [PI / 2, 0, 0], seg: 36 }), ...[.3, .4].map(z => tor(.232, .012, 0, .3, z, 2, { rot: [PI / 2, 0, 0], seg: 4, tubSeg: 36 })),
  cyl(.2, .02, 0, .3, .42, 0, { rot: [PI / 2, 0, 0], seg: 36 }), lathe([[0, .01], [.17, 0], [.17, -.01], [0, -.01]], 1, { seg: 36, rot: [PI / 2, 0, 0], at: [0, .3, .425] }),
  box(.3, .14, .22, -.18, .68, 0, 0, { round: .03 }), box(.14, .06, .02, .28, .52, .18, 2, { round: .01 }), cyl(.05, .04, .33, .64, 0, 2, { seg: 18 }), cyl(.055, .03, .14, .635, 0, 0, { seg: 18 }),
  ...[-1, 1].map(s => box(.04, .05, .04, s * .5, .55, 0, 2, { round: .01 }))]);
T('headphones', 'home', .2, ['headphones', 'headset', 'earphones'], [m('plastic', '#1e2024'), m('leather', '#2a2a2e'), m('brushed', '#9aa0a8')], [
  sweep(ring(12, a => a).slice(0, 7).map(a => [-Math.cos(a / 1) * .4, .48 + Math.sin(a) * .44, 0]).map((p, i) => i === 0 ? p : p), .025, 0, { flat: [1.8, 1], sides: 12, smooth: 3 }),
  sweep(ring(12, a => a).slice(1, 6).map(a => [-Math.cos(a) * .38, .48 + Math.sin(a) * .42, 0]), .03, 1, { flat: [1.5, 1], sides: 12, smooth: 3 }),
  ...[-1, 1].flatMap(s => [box(.025, .16, .05, s * .4, .5, 0, 2, { round: .01 }), cyl(.17, .1, s * .42, .4, 0, 0, { rot: [0, 0, PI / 2], scale: [1, 1, 1.15], seg: 32 }),
    tor(.12, .05, s * .36, .4, 0, 1, { rot: [0, 0, PI / 2], scale: [1, 1, 1.15], seg: 10, tubSeg: 28 }), cyl(.08, .012, s * .475, .4, 0, 2, { rot: [0, 0, PI / 2], seg: 24 })])]);
T('gift', 'home', .3, ['gift', 'present', 'parcel', 'package', 'gift box', 'christmas present', 'birthday present'], [m('paint', '#c8243a'), m('fabric', '#f2c43a')], [
  box(.9, .7, .9, 0, .35, 0, 0, { round: .01 }), box(.92, .6, .92, 0, .3, 0, 0, { round: .005 }), box(.94, .12, .94, 0, .66, 0, 0, { round: .01 }),
  box(.96, .72, .14, 0, .35, 0, 1, { round: .005 }), box(.14, .72, .96, 0, .35, 0, 1, { round: .005 }),
  ...[-1, 1].map(s => sweep([[0, .73, 0], [s * .08, .82, .02], [s * .2, .86, 0], [s * .24, .78, 0], [s * .12, .74, 0], [0, .73, 0]], .035, 1, { flat: [1, .35], sides: 12, smooth: 3, normal: [0, 0, 1] })),
  ...[-1, 1].map(s => blade([[0, .72, .03], [s * .05, .725, .14], [s * .09, .72, .26]], .09, 1, { normal: [0, 1, 0], smooth: 3 })), ball(.055, 0, .74, 0, 1, { scale: [1, .8, 1], seg: 16 })]);
T('envelope', 'home', .22, ['envelope', 'letter', 'mail', 'postcard'], [m('paint', '#f2ead8'), m('plastic', '#c8243a'), m('paint', '#d8ccb0')], [
  box(1, .62, .02, 0, .32, 0, 0, { round: .005, rot: [-.25, 0, 0] }), ext([[-.5, 0], [.5, 0], [0, -.34]], .004, 0, .32 + .31 * Math.cos(.25), .012 + .31 * Math.sin(.25) * 1.06, 2, { rot: [-.25, 0, 0], bevel: 0 }),
  cyl(.06, .02, 0, .32 + .02 * Math.cos(.25), .02 + .02 * Math.sin(.25) * 3, 1, { rot: [Math.PI / 2 - .25, 0, 0] })]);
T('pencil', 'home', .18, ['pencil', 'pencils', 'crayon', 'pen', 'colouring pencil'], [m('paint', '#f2c43a'), m('wood', '#e6c28a'), m('plastic', '#2a2a2e'), m('plastic', '#f08aa0')], [
  cyl(.06, .8, 0, .06, 0, 0, { rot: [0, 0, Math.PI / 2], seg: 6 }), cone(.06, .14, .4, .06, 0, 1, { rot: [0, 0, -Math.PI / 2], seg: 6 }), cone(.022, .05, .49, .06, 0, 2, { rot: [0, 0, -Math.PI / 2] }), cyl(.062, .1, -.45, .06, 0, 3, { rot: [0, 0, Math.PI / 2] })]);
T('paintbrush', 'home', .25, ['paintbrush', 'paint brush', 'brush'], [m('wood', '#c8343a', { gloss: .6 }), m('brushed', '#c8ced6'), m('fabric', '#3a2a1a'), m('paint', '#2a6ab8')], [
  sweep([[-.62, .05, 0], [-.45, .05, 0], [-.2, .05, 0], [.05, .05, 0], [.14, .05, 0]], [.028, .035, .042, .04, .034], 0, { sides: 16, smooth: 3 }),
  cylT(.042, .036, .12, .2, .05, 0, 1, { rot: [0, 0, -PI / 2], seg: 24 }), ...[.16, .18].map(x => tor(.038, .005, x, .05, 0, 1, { rot: [0, 0, PI / 2], seg: 4, tubSeg: 20 })),
  lathe(smooth([[0, 0], [.04, 0], [.05, .05], [.045, .1], [.025, .15], [0, .17]], 2), 2, { seg: 24, rot: [0, 0, -PI / 2], at: [.26, .05, 0], scale: [1, 1, .75] }),
  lathe(smooth([[0, .11], [.042, .11], [.028, .15], [.012, .168], [0, .174]], 2), 3, { seg: 24, rot: [0, 0, -PI / 2], at: [.26, .05, 0], scale: [1, 1, .77] })]);
T('globe', 'home', .4, ['globe', 'world globe', 'earth globe', 'world', 'earth', 'planet earth'], [m('paint', '#2a6ab8'), m('brushed', '#c8a040'), m('wood', '#5a3418'), m('paint', '#4a9a4a')], [
  ball(.34, 0, .55, 0, 0, { seg: 40 }),
  ...[[.3, .4, 1.4, 1], [.5, -.3, 1, 1.6], [2, .5, 1.9, 1], [2.4, -.2, 1, 1.3], [4, .2, 1.5, 1.4], [-1.2, .6, 2, .8], [-1, -.5, .9, 1.2], [3.1, -.75, 1.2, .7]].map(([az, el, sx, sy]) => {
    const nx = Math.cos(el) * Math.sin(az), ny = Math.sin(el), nz = Math.cos(el) * Math.cos(az);
    return ball(.11, nx * .305, .55 + ny * .305, nz * .305, 3, { scale: [sx, sy, .35], rot: [Math.atan2(-ny, nz), Math.asin(nx), 0], seg: 16 });
  }),
  tor(.38, .014, 0, .55, 0, 1, { rot: [0, 0, PI / 2 - .4], seg: 6, tubSeg: 48, arc: PI }),
  cyl(.02, .2, 0, .12, 0, 1, { seg: 12 }), lathe(smooth([[0, 0], [.2, 0], [.21, .02], [.17, .05], [.06, .07], [0, .08]], 2), 2, { seg: 36 })]);
T('telescope', 'home', 1, ['telescope', 'spyglass', 'binoculars'], [m('brushed', '#c8a040'), m('gunmetal', '#2a2c30'), m('wood', '#6a4226'), GLASS('#8ab0c8', .6)], (() => {
  const d = [Math.sin(1.1), Math.cos(1.1)], n = [-d[1], d[0]], A = (t, k = 0) => [d[0] * t + n[0] * k, .7 + d[1] * t + n[1] * k, 0], o = { rot: [0, 0, -1.1] };
  return [cylT(.062, .055, .52, ...A(.06), 0, { ...o, seg: 32 }), cyl(.075, .14, ...A(.36), 0, { ...o, seg: 32 }), tor(.075, .008, ...A(.43), 0, { ...o, seg: 6, tubSeg: 32 }), cyl(.068, .004, ...A(.42), 3, { ...o, seg: 32 }),
    ...[-.08, .2].map(t => tor(.064, .012, ...A(t), 1, { ...o, seg: 6, tubSeg: 32 })), cylT(.045, .055, .08, ...A(-.23), 1, { ...o, seg: 24 }), cyl(.024, .12, ...A(-.32), 1, { ...o, seg: 16 }), cyl(.032, .03, ...A(-.39), 1, { ...o, seg: 16 }),
    cyl(.018, .2, ...A(.04, .1), 0, { ...o, seg: 14 }), ...[-.03, .1].map(t => box(.014, .05, .02, ...A(t, .07), 1, { ...o, round: 0 })),
    box(.07, .1, .09, ...A(0, -.09), 1, { ...o, round: .01 }), cyl(.05, .06, 0, .56, 0, 1, { seg: 20 }), cyl(.012, .1, ...A(0, -.06).map((v, i) => i === 2 ? .06 : v), 1, { rot: [PI / 2, 0, 0], seg: 10 }),
    ...ring(3, a => cap([Math.cos(a) * .035, .54, Math.sin(a) * .035], [Math.cos(a) * .34, 0, Math.sin(a) * .34], .018, 2, { seg: 10 })), tor(.165, .006, 0, .28, 0, 1, { seg: 4, tubSeg: 30 })];
})());
T('magnifying glass', 'home', .2, ['magnifying glass', 'magnifier', 'lens'], [m('brushed', '#c8a040'), GLASS(), m('wood', '#5a3418')], [
  tor(.25, .028, 0, .7, 0, 0, { rot: [PI / 2, 0, 0], seg: 10, tubSeg: 48 }), cyl(.24, .015, 0, .7, 0, 1, { rot: [PI / 2, 0, 0], seg: 48 }),
  cylT(.022, .032, .08, 0, .43, 0, 0, { seg: 16 }), cyl(.04, .04, 0, .37, 0, 0, { seg: 20 }), tor(.041, .006, 0, .355, 0, 0, { seg: 4, tubSeg: 20 }),
  lathe(smooth([[0, 0], [.035, 0], [.045, .04], [.05, .15], [.042, .28], [.038, .35], [0, .35]], 2), 2, { seg: 24 })]);
T('trophy', 'home', .35, ['trophy', 'cup trophy', 'award', 'prize', 'champion cup'], [m('brushed', '#e2b84b'), m('marble', '#2a2a2e'), m('brushed', '#c8ced6')], [
  lathe(smooth([[0, .66], [.2, .66], [.28, .72], [.33, .86], [.36, 1], [.345, 1], [.31, .87], [.26, .74], [.18, .7], [0, .7]], 2), 0, { seg: 48 }),
  lathe(smooth([[0, .3], [.14, .3], [.15, .33], [.1, .36], [.05, .4], [.035, .48], [.06, .52], [.035, .56], [.06, .64], [.2, .67], [0, .67]], 2), 0, { seg: 32 }),
  ...[-1, 1].map(s => sweep([[s * .33, .93, 0], [s * .45, .93, 0], [s * .47, .82, 0], [s * .38, .73, 0], [s * .25, .69, 0]], .022, 0, { sides: 10, smooth: 3 })),
  tor(.345, .012, 0, .9, 0, 0, { seg: 6, tubSeg: 48 }), box(.42, .16, .42, 0, .08, 0, 1, { round: .012 }), box(.32, .14, .32, 0, .23, 0, 1, { round: .01 }), box(.2, .07, .005, 0, .085, .211, 2, { round: 0 })]);
T('medal', 'home', .1, ['medal', 'gold medal', 'badge', 'coin medal'], [m('brushed', '#e2b84b'), m('fabric', '#2a5ab8'), m('fabric', '#c8243a')], [
  cyl(.25, .04, 0, .28, 0, 0, { rot: [PI / 2, 0, 0], seg: 40 }), tor(.25, .02, 0, .28, 0, 0, { rot: [PI / 2, 0, 0], seg: 8, tubSeg: 40 }), ext(star(5, .14, .06), .02, 0, .28, .025, 0, { bevel: .008 }),
  tor(.04, .012, 0, .54, 0, 0, { rot: [PI / 2, 0, 0], seg: 6, tubSeg: 16 }),
  ext([[-.03, .56], [.03, .56], [-.12, 1], [-.24, 1]], .008, 0, 0, -.01, 1, { bevel: 0 }), ext([[-.03, .56], [.03, .56], [.24, 1], [.12, 1]], .008, 0, 0, .002, 2, { bevel: 0 })]);
T('umbrella', 'home', 1, ['umbrella', 'parasol', 'brolly'], [m('fabric', '#c8243a'), m('wood', '#3a2414'), m('gunmetal', '#2a2c30')], [
  lathe(smooth([[0, 1], [.25, .96], [.42, .86], [.5, .76], [.49, .75], [.41, .84], [.24, .935], [0, .975]], 2), 0, { seg: 64, ribs: 8, rib: .1, ribSharp: 2 }),
  ...ring(8, a => cap([Math.cos(a) * .02, .985, Math.sin(a) * .02], [Math.cos(a) * .48, .76, Math.sin(a) * .48], .005, 2, { seg: 4 })), cyl(.012, .8, 0, .48, 0, 2, { seg: 10 }), cone(.015, .06, 0, 1, 0, 2, { seg: 10 }),
  sweep([[0, .1, 0], [0, .03, 0], [-.03, -.02, 0], [-.08, -.01, 0], [-.1, .04, 0]], .018, 1, { sides: 10, smooth: 3 })]);
T('soap', 'home', .12, ['soap', 'bar of soap'], [m('plastic', '#f0c8d8'), m('plastic', '#e8f2f6', { gloss: .7 }), GLASS('#ffffff', .4)], [
  box(.7, .26, .42, 0, .17, 0, 0, { round: .12, seg: 3 }), cyl(.14, .01, 0, .3, 0, 0, { scale: [1.6, 1, 1], seg: 28 }),
  lathe([[0, 0], [.48, 0], [.5, .04], [.49, .06], [.46, .045], [0, .04]], 1, { seg: 40, scale: [1, 1, .7] }), ...[[.3, .32, .1, .05], [.36, .38, .02, .03], [.24, .36, -.06, .035]].map(([x, y, z, r]) => ball(r, x, y, z, 2, { seg: 14 }))]);
T('toilet roll', 'home', .11, ['toilet roll', 'toilet paper', 'loo roll', 'paper roll'], [m('fabric', '#f8f6f2'), m('paint', '#c8a878')], [
  lathe([[.12, 0], [.45, 0], [.46, .02], [.46, .98], [.45, 1], [.12, 1]], 0, { seg: 48 }), lathe([[.1, 0], [.12, 0], [.12, 1], [.1, 1]], 1, { seg: 24 })]);
T('toothbrush', 'home', .18, ['toothbrush', 'tooth brush'], [m('plastic', '#3a9ae8'), m('fabric', '#f4f4f4'), m('plastic', '#f4f6f8', { transparent: true, opacity: .8 }), m('fabric', '#5ac8e8')], [
  sweep([[-.5, .05, 0], [-.2, .055, 0], [.05, .05, 0], [.25, .065, 0], [.45, .07, 0]], [.035, .042, .03, .022, .026], 0, { flat: [1.5, 1], sides: 14, smooth: 3 }),
  box(.18, .02, .07, -.25, .095, 0, 2, { round: .01 }),
  ...Array.from({ length: 18 }, (_, i) => { const c = i % 6, r = (i / 6) | 0; return cyl(.011, .08, .33 + c * .025, .13, -.022 + r * .022, (c + r) % 3 ? 1 : 3, { seg: 6 }); })]);
T('pillow', 'home', .6, ['bed pillow'], [m('fabric', '#f4f2ee')], [{ puff: [[-.5, -.35], [.5, -.35], [.5, .35], [-.5, .35]], depth: .25, slot: 0, rot: [-Math.PI / 2, 0, 0], at: [0, .12, 0] }]);
T('hourglass timer', 'home', .2, ['egg timer', 'sand timer'], [m('wood', '#7a4e2a'), GLASS(), m('sand', '#e2c88a')], [cyl(.4, .06, 0, .03, 0), cyl(.4, .06, 0, .97, 0), lathe([[.3, .06], [.3, .3], [.04, .5], [.3, .7], [.3, .94]], 1), cone(.25, .2, 0, .06, 0, 2), ...ring(3, a => cyl(.025, .88, Math.cos(a) * .36, .5, Math.sin(a) * .36))]);

// ================================================================ tools
T('screwdriver', 'tools', .2, ['screwdriver', 'screw driver'], [m('plastic', '#d8342a', { gloss: .6 }), m('brushed', '#c8ced6'), m('plastic', '#f0c020', { gloss: .6 })], [
  lathe(smooth([[0, 0], [.055, 0], [.07, .03], [.075, .15], [.07, .3], [.05, .37], [.035, .4], [0, .4]], 2), 0, { seg: 32, ribs: 6, rib: .12, rot: [0, 0, -PI / 2], at: [-.5, .08, 0] }),
  ...[-.44, -.2].map(x => tor(.074, .008, x, .08, 0, 2, { rot: [0, 0, PI / 2], seg: 4, tubSeg: 24 })), cylT(.03, .036, .04, -.08, .08, 0, 1, { rot: [0, 0, -PI / 2], seg: 16 }),
  cyl(.016, .46, .17, .08, 0, 1, { rot: [0, 0, PI / 2], seg: 12 }), ext([[.39, -.016], [.45, -.024], [.46, .024], [.39, .016]], .008, 0, .08, 0, 1, { bevel: 0 })]);
T('saw', 'tools', .6, ['saw', 'handsaw', 'hand saw'], [m('brushed', '#c8ced6'), m('wood', '#b0703a'), m('brushed', '#c8a040')], [
  ext([[-.22, .14], [.62, .05], [.62, -.04], ...Array.from({ length: 29 }, (_, i) => { const t = (i + 1) / 30; return [.62 - .84 * t, -.04 - .06 * t - (i % 2 ? 0 : .025)]; }), [-.22, -.1]], .008, 0, .3, 0, 0, { bevel: 0 }),
  ext([[-.45, -.1], [-.2, -.12], [-.18, .18], [-.45, .2]], .06, 0, .3, 0, 1, { holes: [[[-.38, -.02], [-.25, -.03], [-.25, .1], [-.38, .1]]] }),
  ...[[-.2, .38], [-.2, .28], [-.19, .44]].map(([x, y]) => cyl(.014, .07, x, y, 0, 2, { rot: [PI / 2, 0, 0], seg: 12 }))]);
T('shovel', 'tools', 1.2, ['shovel', 'spade', 'trowel'], [m('brushed', '#9aa2aa'), m('wood', '#b0703a'), m('gunmetal', '#3a3c40')], [
  ext([[-.12, 0], [.12, 0], [.13, .2], [0, .3], [-.13, .2]], .02, 0, 0, 0, 0, { rot: [0, 0, PI], at: [0, .3, 0] }), box(.27, .016, .035, 0, .302, 0, 0, { round: .006 }),
  cylT(.024, .04, .16, 0, .37, 0, 2, { seg: 16 }), cyl(.02, .62, 0, .74, 0, 1, { seg: 14 }), cylT(.022, .026, .05, 0, 1.06, 0, 2, { seg: 14 }),
  sweep([[-.015, 1.07, 0], [-.07, 1.11, 0], [-.075, 1.18, 0], [0, 1.21, 0], [.075, 1.18, 0], [.07, 1.11, 0], [.015, 1.07, 0]], .013, 2, { sides: 10, smooth: 3 }), cap([-.065, 1.175, 0], [.065, 1.175, 0], .02, 1, { seg: 12 })]);
T('pickaxe', 'tools', 1, ['pickaxe', 'pick axe', 'pick', 'mattock'], [m('gunmetal', '#5a6068'), m('wood', '#8a5a32')], [
  cylT(.03, .036, 1, 0, .5, 0, 1), box(.11, .13, .11, 0, .9, 0, 0, { round: .02 }),
  ext([[-.54, -.16], [-.32, .0], [0, .07], [.32, .0], [.54, -.16], [.5, -.17], [.3, -.05], [0, -.0], [-.3, -.05], [-.5, -.17]], .07, 0, .9, -.035)]);
T('rake', 'tools', 1.5, ['rake', 'garden rake'], [m('gunmetal', '#5a6068'), m('wood', '#b0703a')], [cyl(.015, .9, 0, .5, 0, 1), box(.3, .03, .03, 0, .05, 0), ...Array.from({ length: 8 }, (_, i) => box(.012, .08, .012, -.13 + i * .037, 0, 0))]);
T('broom', 'tools', 1.3, ['broom', 'broomstick', 'witch broom', 'sweeping brush', 'besom'], [m('wood', '#8a5a32'), m('thatch', '#d8b05a'), m('fabric', '#8a2a2a')], [
  cyl(.022, .8, 0, .66, 0), ball(.026, 0, 1.06, 0),
  S(cone(.1, .3, 0, .05, 0, 1)), ...Array.from({ length: 56 }, (_, i) => { const a = i * 2.4, r = .06 + .12 * ((i * 7) % 11) / 10, w = .03 * Math.sin(i * 1.7); return cap([Math.cos(a) * .035, .34, Math.sin(a) * .035], [Math.cos(a + w) * r, .005 + .02 * ((i * 5) % 3), Math.sin(a + w) * r], .012, 1); }),
  tor(.05, .016, 0, .3, 0, 2), tor(.07, .016, 0, .2, 0, 2)], { blend: .03 });
T('toolbox', 'tools', .5, ['toolbox', 'tool box', 'tool kit'], [m('paint', '#c8243a'), m('gunmetal', '#3a3c42')], [box(1, .45, .45, 0, .23, 0, 0, { round: .03 }), box(1.01, .03, .46, 0, .38, 0, 1), tor(.18, .03, 0, .48, 0, 1, { rot: [-Math.PI / 2, 0, 0], arc: Math.PI }), box(.12, .05, .02, 0, .32, .23, 1)]);
T('ladder', 'tools', 2, ['ladder', 'step ladder', 'stepladder'], [m('wood', '#c8a06a')], [box(.04, 1, .04, -.18, .5, 0), box(.04, 1, .04, .18, .5, 0), ...Array.from({ length: 7 }, (_, i) => cyl(.015, .36, 0, .08 + i * .14, 0, 0, { rot: [0, 0, Math.PI / 2] }))]);
T('wheelbarrow', 'tools', 1.3, ['wheelbarrow', 'wheel barrow', 'barrow', 'cart', 'handcart'], [m('paint', '#2a6a3a'), m('rubber', '#1e1e20'), m('gunmetal', '#3a3c42')], [
  lathe([[0, .3], [.3, .3], [.42, .62], [.4, .62], [.28, .33], [0, .33]], 0, { scale: [1.2, 1, .8], seg: 24 }), tor(.15, .05, .55, .18, 0, 1, { rot: [Math.PI / 2, 0, 0] }), cap([.55, .18, 0], [-.7, .55, .2], .02, 2), cap([.55, .18, 0], [-.7, .55, -.2], .02, 2), cap([-.1, .3, .2], [-.1, 0, .2], .02, 2), cap([-.1, .3, -.2], [-.1, 0, -.2], .02, 2)]);
T('watering can', 'tools', .4, ['watering can', 'watering pot'], [m('galvanised', '#9aa8b4'), m('brushed', '#c8ced6')], [
  lathe(smooth([[0, 0], [.27, 0], [.29, .03], [.3, .3], [.29, .5], [.24, .56], [0, .58]], 2), 0, { seg: 40 }), ...[.04, .3].map(y => tor(.3, .012, 0, y, 0, 1, { seg: 6, tubSeg: 40 })),
  sweep([[.24, .12, 0], [.45, .3, 0], [.62, .5, 0], [.7, .6, 0]], [.05, .04, .032, .03], 0, { sides: 16, smooth: 3 }), lathe([[0, 0], [.03, 0], [.08, .06], [.085, .07], [0, .075]], 1, { seg: 24, rot: [0, 0, -.85], at: [.69, .59, 0] }),
  sweep([[-.2, .52, 0], [-.17, .72, 0], [0, .78, 0], [.15, .7, 0], [.18, .55, 0]], .025, 0, { sides: 12, smooth: 3 }), sweep([[-.28, .48, 0], [-.4, .4, 0], [-.38, .2, 0], [-.29, .12, 0]], .022, 0, { sides: 12, smooth: 3 }),
  tor(.08, .016, .06, .57, 0, 1, { seg: 6, tubSeg: 24 })]);
T('paint can', 'tools', .2, ['paint can', 'paint tin', 'tin of paint', 'paint pot', 'bucket of paint'], [m('brushed', '#c8ced6'), m('paint', '#3a72c8', { gloss: .7 }), m('paint', '#f4f2ee')], [
  lathe([[0, 0], [.4, 0], [.42, .02], [.42, .78], [0, .78]], 0, { seg: 48 }), tor(.415, .016, 0, .785, 0, 0, { seg: 6, tubSeg: 48 }), cyl(.4, .02, 0, .765, 0, 1, { seg: 48 }),
  cyl(.424, .4, 0, .4, 0, 2, { seg: 48 }), cyl(.426, .08, 0, .46, 0, 1, { seg: 48 }), ...[[.6, .2], [1.4, .12], [2.6, .26], [3.6, .16]].map(([a, l]) => cap([Math.cos(a) * .426, .78, Math.sin(a) * .426], [Math.cos(a) * .43, .78 - l, Math.sin(a) * .43], .02, 1, { seg: 10 })),
  tor(.43, .01, 0, .7, 0, 0, { rot: [-PI / 2, 0, 0], arc: PI, seg: 4, tubSeg: 32 }), ...[-1, 1].map(s => cyl(.04, .015, s * .425, .7, 0, 0, { rot: [0, 0, PI / 2], seg: 14 }))]);
T('flashlight', 'tools', .22, ['flashlight', 'torch light', 'electric torch'], [m('gunmetal', '#2a2c30'), m('crystal', '#fff4c0', { glow: 1.5 }), m('brushed', '#c8ced6'), m('rubber', '#1a1a1c')], [
  lathe(smooth([[0, 0], [.09, 0], [.1, .02], [.1, .5], [.105, .55], [.16, .7], [.17, .84], [.16, .86], [0, .86]], 2), 0, { seg: 32, rot: [0, 0, -PI / 2], at: [-.45, .17, 0] }),
  ...[-.38, -.32, -.26, -.2, -.14].map(x => tor(.1, .008, x, .17, 0, 3, { rot: [0, 0, PI / 2], seg: 4, tubSeg: 24 })), box(.08, .03, .05, -.02, .275, 0, 3, { round: .012 }),
  cyl(.15, .01, .417, .17, 0, 1, { rot: [0, 0, PI / 2], seg: 32 }), tor(.162, .014, .41, .17, 0, 2, { rot: [0, 0, PI / 2], seg: 6, tubSeg: 32 }), tor(.03, .008, -.47, .17, 0, 2, { seg: 4, tubSeg: 12 })]);
T('battery', 'tools', .06, ['battery', 'batteries', 'cell'], [m('paint', '#e8a02a', { gloss: .6 }), m('plastic', '#1e1e20', { gloss: .6 }), m('brushed', '#c8ced6')], [
  lathe([[0, .005], [.17, .005], [.18, .02], [.18, .4], [0, .4]], 1, { seg: 32 }), lathe([[0, .4], [.18, .4], [.18, .83], [.17, .85], [0, .85]], 0, { seg: 32 }),
  cyl(.14, .012, 0, .856, 0, 2, { seg: 32 }), cyl(.06, .05, 0, .885, 0, 2, { seg: 20 }), cyl(.15, .008, 0, .004, 0, 2, { seg: 32 }),
  box(.08, .02, .005, 0, .65, .18, 1, { round: 0 }), box(.02, .08, .005, 0, .65, .18, 1, { round: 0 }), box(.08, .02, .005, 0, .22, .18, 0, { round: 0 })]);
T('magnet', 'tools', .12, ['magnet', 'horseshoe magnet'], [m('paint', '#c8243a'), m('brushed', '#c8ced6')], [tor(.3, .1, 0, .55, 0, 0, { rot: [Math.PI / 2, 0, 0], arc: Math.PI }), box(.2, .3, .2, -.3, .4, 0), box(.2, .3, .2, .3, .4, 0), box(.2, .12, .2, -.3, .2, 0, 1), box(.2, .12, .2, .3, .2, 0, 1)]);
T('padlock', 'tools', .08, ['padlock', 'lock', 'lock and key'], [m('brushed', '#c8a040'), m('brushed', '#c8ced6'), m('gunmetal', '#2a2c30')], [
  box(.6, .5, .25, 0, .25, 0, 0, { round: .06 }), box(.62, .04, .27, 0, .48, 0, 1, { round: .015 }), box(.62, .04, .27, 0, .03, 0, 1, { round: .015 }),
  tor(.19, .045, 0, .65, 0, 1, { rot: [-PI / 2, 0, 0], arc: PI, seg: 12, tubSeg: 24 }), ...[-1, 1].map(s => cyl(.045, .2, s * .19, .56, 0, 1, { seg: 16 })),
  cyl(.045, .01, 0, .28, .126, 2, { rot: [PI / 2, 0, 0], seg: 16 }), box(.028, .09, .01, 0, .215, .126, 2, { round: 0 })]);
T('chain', 'tools', .5, ['chain', 'chains', 'shackle'], [m('gunmetal', '#5a6068')], Array.from({ length: 6 }, (_, i) => tor(.08, .025, -.4 + i * .16, .1, 0, 0, { rot: [i % 2 ? 0 : Math.PI / 2, 0, 0], scale: [1.4, 1, 1] })));
T('rope', 'tools', .4, ['rope', 'coil of rope', 'lasso', 'lariat', 'string', 'cable coil'], [m('fabric', '#c8a06a')], [...[0, .06, .12, .18].map(y => tor(.4, .045, 0, .05 + y, 0, 0, { tubSeg: 32 }))]);
T('bolt', 'tools', .08, ['bolt', 'screw', 'nail', 'nut and bolt'], [m('brushed', '#9aa2aa')], [cyl(.3, .15, 0, .9, 0, 0, { seg: 6 }), cyl(.12, .8, 0, .42, 0), ...Array.from({ length: 8 }, (_, i) => tor(.12, .02, 0, .1 + i * .085, 0))]);
T('gear', 'tools', .3, ['gear', 'cog', 'gear wheel', 'cogwheel'], [m('brushed', '#9aa2aa')], [ext(around(32, (a, i) => (i % 4 < 2 ? .5 : .4)), .15, 0, .5, 0, 0, { holes: [around(16, () => .12)] })]);
T('anvil block', 'tools', .4, ['kettlebell', 'kettlebells', 'kettle bell', 'weight'], [m('gunmetal', '#2a2c30'), m('paint', '#e8c020')], [
  lathe(smooth([[0, 0], [.25, 0], [.37, .12], [.41, .35], [.38, .55], [.28, .7], [0, .76]], 2), 0, { seg: 40 }),
  sweep([[-.22, .6, 0], [-.28, .8, 0], [-.2, .98, 0], [0, 1.03, 0], [.2, .98, 0], [.28, .8, 0], [.22, .6, 0]], .055, 0, { sides: 16, smooth: 3 }), cyl(.1, .04, 0, .38, .39, 1, { rot: [PI / 2, 0, 0], seg: 28 })]);
T('dumbbell', 'sports', .35, ['dumbbell', 'dumbbells', 'barbell', 'weights'], [m('gunmetal', '#2a2c30'), m('brushed', '#9aa2aa')], [cyl(.05, .6, 0, .2, 0, 1, { rot: [0, 0, Math.PI / 2] }), cyl(.2, .16, -.35, .2, 0, 0, { rot: [0, 0, Math.PI / 2], seg: 8 }), cyl(.2, .16, .35, .2, 0, 0, { rot: [0, 0, Math.PI / 2], seg: 8 })]);

// ================================================================ instruments
T('guitar', 'music', 1, ['guitar', 'acoustic guitar', 'electric guitar', 'ukulele', 'banjo', 'lute'], [m('wood', '#d8a868'), m('wood', '#5a2e14'), m('plastic', '#1a1a1c'), m('brushed', '#d8dce0')], (() => {
  const C = [[0, -.12, .2], [0, .16, .155], [0, .02, .13]], out = around(72, a => { const dx = Math.cos(a), dy = Math.sin(a); return Math.max(...C.map(([cx, cy, R]) => { const b = dx * cx + dy * cy, q = b * b - (cx * cx + cy * cy) + R * R; return q > 0 ? b + Math.sqrt(q) : 0; })); }, 0, .34);
  return [ext(out, .1, 0, 0, 0, 1, { bevel: .012, seg: 12 }), ext(out.map(([x, y]) => [x * .985, .34 + (y - .34) * .985]), .004, 0, 0, .05, 0, { bevel: 0 }),
    cyl(.062, .008, 0, .48, .051, 2, { rot: [PI / 2, 0, 0], seg: 32 }), tor(.075, .006, 0, .48, .053, 1, { rot: [PI / 2, 0, 0], seg: 4, tubSeg: 32 }),
    box(.15, .022, .014, 0, .18, .057, 1, { round: .005 }), box(.08, .006, .008, 0, .19, .066, 3, { round: 0 }),
    box(.055, .44, .035, 0, .77, .03, 1, { round: .01 }), box(.06, .44, .008, 0, .77, .051, 2, { round: 0 }), ...Array.from({ length: 12 }, (_, i) => box(.06, .003, .004, 0, .98 - .42 * (1 - Math.pow(.94, i + 1)) / (1 - Math.pow(.94, 12)), .056, 3, { round: 0 })),
    box(.085, .15, .024, 0, 1.06, .026, 1, { rot: [-.2, 0, 0], round: .01 }), ...[-1, 1].flatMap(s => [0, 1, 2].map(i => cyl(.008, .04, s * .06, 1.01 + i * .045, .02, 3, { rot: [0, 0, PI / 2], seg: 8 }))),
    ...Array.from({ length: 6 }, (_, i) => box(.0022, .8, .0022, -.022 + i * .0088, .59, .062, 3, { round: 0 }))];
})(), { tile: .12 });
T('violin', 'music', .6, ['violin', 'fiddle', 'cello', 'viola', 'double bass'], [m('wood', '#a8501a', { gloss: .7 }), m('plastic', '#1a1a1c'), m('wood', '#e8c890'), m('brushed', '#d8dce0')], (() => {
  const C = [[0, -.12, .17], [0, .12, .14]], out = around(72, a => { const dx = Math.cos(a), dy = Math.sin(a); return Math.max(...C.map(([cx, cy, R]) => { const b = dx * cx + dy * cy, q = b * b - (cx * cx + cy * cy) + R * R; return q > 0 ? b + Math.sqrt(q) : 0; })); }, 0, .32).map(([x, y]) => [x * (1 - .28 * Math.exp(-(((y - .33) / .05) ** 2))), y]);
  return [ext(out, .07, 0, 0, 0, 0, { bevel: .012, seg: 12 }), box(.03, .26, .015, 0, .6, .038, 1, { round: .004 }), box(.034, .2, .022, 0, .55, .02, 0, { round: .006 }),
    box(.06, .03, .006, 0, .27, .045, 2, { round: .002 }), ext([[-.03, 0], [.03, 0], [.012, .12], [-.012, .12]], .008, 0, .12, .04, 1, { bevel: .002 }),
    ...[-1, 1].map(s => sweep([[s * .07, .22, .036], [s * .055, .26, .037], [s * .07, .3, .037], [s * .06, .34, .036]], .005, 1, { sides: 4, smooth: 3 })),
    box(.03, .07, .03, 0, .755, .02, 0, { round: .008 }), tor(.022, .01, 0, .8, .02, 0, { rot: [0, 0, PI / 2], seg: 6, tubSeg: 18 }), ...[-1, 1].flatMap(s => [.735, .77].map(y => cyl(.006, .06, s * .03, y, .02, 1, { rot: [0, 0, PI / 2], seg: 8 }))),
    ...Array.from({ length: 4 }, (_, i) => box(.0018, .5, .0018, -.009 + i * .006, .49, .05, 3, { round: 0 })), box(.07, .03, .03, -.05, .04, .02, 1, { round: .01 })];
})());
T('drum', 'music', .5, ['drums', 'drum kit', 'snare drum', 'bass drum', 'tom tom', 'bongo'], [m('paint', '#c8243a', { gloss: .7 }), m('fabric', '#f4f0e8'), m('brushed', '#c8ced6'), m('wood', '#c8a06a')], [
  cyl(.46, .5, 0, .3, 0, 0, { seg: 48 }), cyl(.465, .012, 0, .556, 0, 1, { seg: 48 }), cyl(.465, .012, 0, .044, 0, 1, { seg: 48 }),
  tor(.475, .02, 0, .565, 0, 2, { seg: 6, tubSeg: 48 }), tor(.475, .02, 0, .035, 0, 2, { seg: 6, tubSeg: 48 }),
  ...ring(8, a => box(.04, .1, .035, Math.cos(a) * .47, .3, Math.sin(a) * .47, 2, { rot: [0, -a, 0], round: .012 })),
  ...ring(8, a => [[.56, .36], [.24, .04]].map(([y0, y1]) => cap([Math.cos(a) * .482, y0, Math.sin(a) * .482], [Math.cos(a) * .482, y1, Math.sin(a) * .482], .006, 2, { seg: 6 }))).flat(),
  ...[[[.1, .6, .1], [.5, .88, .3]], [[-.1, .6, .1], [-.45, .93, .35]]].flatMap(([a, b]) => [cap(a, b, .015, 3, { seg: 10 }), ball(.022, ...a, 3, { seg: 10, scale: [1, .8, 1] })])]);
T('trumpet', 'music', .5, ['trumpet', 'horn', 'trombone', 'tuba', 'bugle', 'cornet'], [m('brushed', '#e2b84b'), m('brushed', '#f0d88a'), m('plastic', '#f4f0e8')], [
  lathe(smooth([[.018, 0], [.02, .2], [.03, .33], [.06, .43], [.12, .49], [.17, .52], [.172, .53], [.16, .525], [.11, .49], [.05, .42], [.022, .3], [.014, 0]], 2), 0, { seg: 40, rot: [0, 0, -PI / 2], at: [-.06, .32, 0] }),
  ...[-.24, -.17, -.1].flatMap(x => [cyl(.026, .22, x, .24, 0, 0, { seg: 18 }), cyl(.031, .03, x, .365, 0, 1, { seg: 18 }), cyl(.031, .025, x, .12, 0, 1, { seg: 18 }), cyl(.011, .05, x, .405, 0, 1, { seg: 10 }), cyl(.022, .014, x, .435, 0, 2, { seg: 16 })]),
  sweep([[-.62, .32, 0], [-.45, .32, 0], [-.3, .32, 0], [-.25, .32, 0]], [.012, .014, .016, .018], 0, { sides: 12, smooth: 2 }), lathe(smooth([[0, 0], [.025, .005], [.012, .04], [.01, .06], [0, .06]], 2), 1, { seg: 18, rot: [0, 0, PI / 2], at: [-.62, .32, 0] }),
  sweep([[-.1, .32, 0], [-.07, .32, 0]], .018, 0, { sides: 12, smooth: 1 }),
  sweep([[-.1, .18, 0], [.06, .18, 0], [.12, .15, 0], [.12, .11, 0], [.06, .08, 0], [-.3, .08, 0], [-.38, .11, 0], [-.38, .16, 0], [-.3, .18, 0], [-.24, .18, 0]], .014, 0, { sides: 10, smooth: 3 }),
  sweep([[-.17, .16, 0], [-.17, .1, .05], [-.17, .08, .08]], .01, 0, { sides: 8, smooth: 2 })]);
T('flute', 'music', .6, ['flute', 'recorder', 'clarinet', 'oboe'], [m('brushed', '#d8dee6'), m('brushed', '#b8bec6')], [
  cyl(.04, .96, .02, .06, 0, 0, { rot: [0, 0, PI / 2], seg: 24 }), lathe(smooth([[0, 0], [.042, 0], [.044, .02], [.03, .04], [0, .045]], 2), 0, { seg: 20, rot: [0, 0, PI / 2], at: [-.46, .06, 0] }),
  box(.09, .012, .055, -.34, .1, 0, 1, { round: .005 }), cyl(.012, .004, -.34, .107, 0, 0, { seg: 12, scale: [1.4, 1, 1] }), ...[-.2, .26].map(x => tor(.042, .006, x, .06, 0, 1, { rot: [0, 0, PI / 2], seg: 4, tubSeg: 20 })),
  ...Array.from({ length: 13 }, (_, i) => cyl(.027, .012, -.13 + i * .045, .103, 0, 1, { seg: 16 })), cap([-.15, .09, -.035], [.44, .09, -.035], .006, 1, { seg: 6 }),
  ...Array.from({ length: 6 }, (_, i) => cap([-.1 + i * .09, .1, -.01], [-.1 + i * .09, .092, -.035], .004, 1, { seg: 4 }))]);
T('piano', 'music', 1.5, ['piano', 'piano keyboard', 'organ', 'grand piano', 'upright piano'], [m('paint', '#141418', { gloss: .9 }), m('plastic', '#f8f6f2'), m('plastic', '#141418'), m('brushed', '#e2b84b')], [
  box(1, .72, .32, 0, .66, -.12, 0, { round: .01 }), box(1.03, .03, .36, 0, 1.035, -.11, 0, { round: .01 }), box(.8, .4, .012, 0, .74, .045, 0, { round: .01 }),
  box(1, .06, .22, 0, .47, .14, 0, { round: .01 }), ...[-1, 1].map(s => box(.04, .1, .24, s * .48, .5, .14, 0, { round: .01 })), box(.94, .06, .02, 0, .55, .075, 0, { round: .004 }),
  ...Array.from({ length: 28 }, (_, i) => box(.031, .022, .15, -.4535 + i * .0336, .511, .16, 1, { round: 0 })),
  ...Array.from({ length: 28 }, (_, i) => [0, 1, 3, 4, 5].includes(i % 7) && i < 27 ? box(.018, .022, .09, -.4535 + i * .0336 + .0168, .532, .125, 2, { round: 0 }) : null).filter(Boolean),
  box(.5, .14, .015, 0, .7, .09, 0, { rot: [-.2, 0, 0], round: .004 }),
  ...[-1, 1].flatMap(s => [cyl(.028, .42, s * .44, .23, .2, 0, { seg: 14 }), box(.06, .04, .3, s * .44, .02, .07, 0, { round: .01 })]),
  box(.22, .08, .04, 0, .05, .04, 0, { round: .01 }), ...[-.05, 0, .05].map(x => box(.026, .012, .09, x, .05, .1, 3, { round: .004 })), ...[-1, 1].map(s => box(.05, .03, .05, s * .4, .9, .06, 3, { round: .01 }))]);
T('xylophone', 'music', .6, ['xylophone', 'glockenspiel', 'marimba'], [m('wood', '#c8a06a'), m('paint', '#c8243a'), m('paint', '#f2c43a'), m('paint', '#2a6ab8')], [box(1, .04, .04, 0, .02, .3), box(1, .04, .04, 0, .02, -.3), ...Array.from({ length: 8 }, (_, i) => box(.1, .05, .7 - i * .05, -.43 + i * .123, .07, 0, 1 + i % 3))]);
T('harp', 'music', 1.2, ['harp', 'lyre'], [m('wood', '#c8903a'), m('brushed', '#f4f0d8')], [cap([-.3, 0, 0], [-.3, 1, 0], .04), cap([-.3, 1, 0], [0, .86, 0], .045), cap([0, .86, 0], [.3, .78, 0], .045), cap([-.24, .05, 0], [.3, .78, 0], .07),
  ...Array.from({ length: 7 }, (_, i) => { const x = -.2 + i * .075, yb = .05 + (x + .24) / .54 * .73, yt = x < 0 ? 1 - (x + .3) / .3 * .14 : .86 - x / .3 * .08; return cyl(.006, yt - yb, x, (yt + yb) / 2, 0, 1); })]);
T('microphone', 'music', .25, ['microphone', 'mic', 'mike'], [m('brushed', '#9aa2aa'), m('plastic', '#1e1e20'), m('brushed', '#d8dce0')], [
  ball(.17, 0, .84, 0, 0, { seg: 32 }), ...[-.12, -.06, 0, .06, .12].map(dy => tor(Math.sqrt(.172 ** 2 - dy * dy), .004, 0, .84 + dy, 0, 2, { seg: 4, tubSeg: 32 })),
  ...ring(6, a => tor(.172, .004, 0, .84, 0, 2, { rot: [0, a / 2, PI / 2], seg: 4, tubSeg: 32 })),
  cyl(.13, .06, 0, .66, 0, 2, { seg: 28 }), cylT(.13, .1, .05, 0, .61, 0, 1, { seg: 28 }), cylT(.1, .065, .5, 0, .34, 0, 1, { seg: 24 }), box(.04, .07, .02, 0, .42, .082, 2, { rot: [-.08, 0, 0], round: .008 }), cylT(.066, .06, .04, 0, .07, 0, 2, { seg: 20 })]);
T('tambourine', 'music', .3, ['tambourine', 'cymbal'], [m('wood', '#c8a06a'), m('fabric', '#f4f0e8'), m('brushed', '#e2b84b'), m('paint', '#c8243a')], [
  lathe([[.42, 0], [.5, 0], [.5, .15], [.42, .15]], 0, { seg: 56 }), cyl(.425, .01, 0, .145, 0, 1, { seg: 48 }), tor(.5, .012, 0, .148, 0, 3, { seg: 4, tubSeg: 48 }),
  ...ring(5, a => [.055, .095].map(y => cyl(.07, .01, Math.cos(a) * .46, y, Math.sin(a) * .46, 2, { seg: 20 }))).flat(), ...ring(5, a => cyl(.008, .1, Math.cos(a) * .46, .075, Math.sin(a) * .46, 2, { seg: 6 }))]);
T('maracas', 'music', .25, ['maracas', 'maraca', 'rattle', 'shaker'], [m('paint', '#e8a02a'), m('wood', '#8a5a32'), m('paint', '#c8243a'), m('paint', '#2a8a5a')], [
  ...[-1, 1].flatMap(sd => {
    const t = -sd * .3, at = (x, y) => [x * Math.cos(t) - y * Math.sin(t) + sd * .22, x * Math.sin(t) + y * Math.cos(t), 0];
    return [cap(at(0, 0), at(0, .45), .035, 1), S(ball(.2, ...at(0, .66), 0, { scale: [1, 1.25, 1] })), tor(.19, .022, ...at(0, .64), sd > 0 ? 2 : 3, { rot: [0, 0, t] }), tor(.14, .018, ...at(0, .8), sd > 0 ? 3 : 2, { rot: [0, 0, t] })];
  })], { blend: .02 });

// ================================================================ toys, games and sport
T('ball', 'toys', .22, ['ball', 'balls', 'football', 'soccer ball', 'rubber ball', 'bouncy ball', 'volleyball'], [m('paint', '#f4f4f4', { gloss: .5 }), m('paint', '#1a1a1c', { gloss: .5 })], [
  ball(.5, 0, .5, 0, 0, { seg: 40 }),
  ...[[0, 1, 1.618], [0, 1, -1.618], [0, -1, 1.618], [0, -1, -1.618], [1, 1.618, 0], [-1, 1.618, 0], [1, -1.618, 0], [-1, -1.618, 0], [1.618, 0, 1], [-1.618, 0, 1], [1.618, 0, -1], [-1.618, 0, -1]].map(v => {
    const l = Math.hypot(...v), [nx, ny, nz] = v.map(q => q / l);
    return ext(around(5, () => .17), .03, nx * .49, .5 + ny * .49, nz * .49, 1, { rot: [Math.atan2(-ny, nz), Math.asin(nx), 0], bevel: .008 });
  })]);
T('basketball', 'sports', .24, ['basketball', 'netball'], [m('rubber', '#d8682a'), m('plastic', '#1a1a1c')], [
  ball(.5, 0, .5, 0, 0, { seg: 40 }), tor(.5, .012, 0, .5, 0, 1, { seg: 6, tubSeg: 48 }), tor(.5, .012, 0, .5, 0, 1, { rot: [PI / 2, 0, 0], seg: 6, tubSeg: 48 }),
  ...[-1, 1].map(s => tor(.4, .012, s * .3, .5, 0, 1, { rot: [0, 0, PI / 2], seg: 6, tubSeg: 40 }))]);
T('tennis ball', 'sports', .07, ['tennis ball', 'ping pong ball'], [m('fabric', '#c8e83a'), m('plastic', '#f4f4f4')], [
  ball(.5, 0, .5, 0, 0, { seg: 36 }),
  sweep(Array.from({ length: 49 }, (_, i) => { const t = i / 48 * PI2, x = Math.cos(t) * .8 + Math.cos(3 * t) * .2, y = Math.sin(t) * .8 - Math.sin(3 * t) * .2, z = Math.sin(2 * t) * .6, l = Math.hypot(x, y, z); return [x / l * .497, .5 + z / l * .497, y / l * .497]; }), .022, 1, { sides: 8, smooth: 2, flat: [1, .5] })]);
T('rugby ball', 'sports', .3, ['rugby ball', 'american football'], [m('leather', '#8a4a2a'), m('plastic', '#f4f4f4')], [
  lathe(smooth([[0, 0], [.08, .06], [.2, .22], [.27, .38], [.29, .5], [.27, .62], [.2, .78], [.08, .94], [0, 1]], 2), 0, { seg: 48, ribs: 4, rib: .025, ribSharp: 3, rot: [0, 0, -PI / 2], at: [-.5, .3, 0] }),
  box(.26, .018, .03, 0, .585, 0, 1, { round: .006 }), ...[-.1, -.06, -.02, .02, .06, .1].map(x => box(.014, .02, .08, x, .586, 0, 1, { round: .004 }))]);
T('beach ball', 'toys', .4, ['beach ball', 'balloon ball'], [m('stripes', '#e8343a', { stripe: '#f4f4f4', angle: 0, count: 1 })], [ball(.5, 0, .5, 0, 0, { seg: 32, uv: [3, 1] })]);
T('teddy bear', 'toys', .35, ['teddy bear', 'teddy', 'toy bear', 'stuffed animal', 'plush', 'soft toy', 'cuddly toy'], [m('fabric', '#a8703a'), m('plastic', '#1a1a1c', { gloss: .8 }), m('fabric', '#d8b08a'), m('fabric', '#c8243a')], [
  sball(.28, 0, .3, 0, 0, { scale: [1, 1.1, .9] }), sball(.22, 0, .7, .02), sball(.08, -.17, .9, 0), sball(.08, .17, .9, 0), sball(.1, -.25, .1, .12), sball(.1, .25, .1, .12), sball(.09, -.3, .42, .05), sball(.09, .3, .42, .05),
  sball(.08, 0, .66, .2, 2), sball(.18, 0, .3, .1, 2, { scale: [1, 1.1, .5] }),
  ...[-1, 1].flatMap(s => [ball(.05, s * .17, .9, .045, 2, { scale: [1, 1, .4], seg: 14 }), ball(.06, s * .25, .1, .215, 2, { scale: [1, 1, .3], seg: 14 }), ball(.032, s * .08, .76, .19, 1, { seg: 14 })]),
  ball(.035, 0, .7, .275, 1, { scale: [1.3, 1, 1], seg: 14 }), sweep([[0, .69, .275], [0, .63, .27], [-.03, .61, .26], [0, .63, .27], [.03, .61, .26]], .006, 1, { sides: 4, smooth: 2 }),
  ...[-1, 1].map(s => cone(.06, .12, s * .14, .5, .2, 3, { rot: [0, 0, s * PI / 2], scale: [1, 1, .5], seg: 12 })), ball(.035, 0, .5, .21, 3, { seg: 12 })], { blend: .05 });
T('rubber duck', 'toys', .1, ['rubber duck', 'rubber ducky', 'duck toy', 'bath duck'], [m('plastic', '#f2d43a'), m('plastic', '#e87a1a'), m('plastic', '#1a1a1c')], [sball(.38, 0, .32, 0, 0, { scale: [1.3, .85, 1] }), sball(.22, .2, .72, 0), S(cone(.1, .16, .4, .7, 0, 1, { rot: [0, 0, -Math.PI / 2], scale: [1, 1, .5] })), ball(.035, .34, .8, .12, 2), ball(.035, .34, .8, -.12, 2), sball(.1, -.42, .45, 0, 0, { scale: [1, .6, 1] })], { blend: .08 });
T('dice', 'toys', .05, ['dice', 'die', 'cube'], [m('plastic', '#f4f4f4'), m('plastic', '#1a1a1c')], [box(1, 1, 1, 0, .5, 0, 0, { round: .15 }), ball(.09, 0, .5, .48, 1), ...[[-.25, .25], [.25, -.25]].map(([x, z]) => ball(.09, x, 1, z, 1)), ...[[-.25, .75], [0, .5], [.25, .25]].map(([z, y]) => ball(.09, .48, y, z, 1))]);
T('kite', 'toys', .8, ['kite', 'kites'], [m('fabric', '#e8343a'), m('wood', '#c8a06a'), m('fabric', '#2a6ab8'), m('fabric', '#f0c020')], [
  ext([[0, 1], [.35, .62], [0, .62]], .008, 0, 0, 0, 0, { bevel: 0 }), ext([[0, 1], [0, .62], [-.35, .62]], .008, 0, 0, 0, 2, { bevel: 0 }), ext([[0, .62], [.35, .62], [0, 0]], .008, 0, 0, 0, 2, { bevel: 0 }), ext([[0, .62], [0, 0], [-.35, .62]], .008, 0, 0, 0, 0, { bevel: 0 }),
  box(.012, 1, .012, 0, .5, .01, 1, { round: 0 }), box(.7, .012, .012, 0, .62, .01, 1, { round: 0 }), ...[[0, 1], [.35, .62], [0, 0], [-.35, .62]].map(([x, y], i, A) => { const [x2, y2] = A[(i + 1) % 4]; return cap([x, y, 0], [x2, y2, 0], .005, 1, { seg: 4 }); }),
  sweep([[0, 0, 0], [.04, -.1, 0], [-.03, -.2, 0], [.04, -.3, 0], [-.02, -.42, 0]], .004, 1, { sides: 4, smooth: 3 }),
  ...[[.035, -.1], [-.02, -.2], [.035, -.3]].flatMap(([x, y], i) => [-1, 1].map(s => ext([[0, 0], [s * .06, .03], [s * .06, -.03]], .008, x, y, 0, i % 2 ? 3 : 2, { bevel: .002 })))]);
T('balloon', 'toys', .3, ['balloon', 'balloons', 'party balloon'], [m('plastic', '#e8343a', { gloss: 1 }), m('fabric', '#f4f4f4')], [
  R(lathe(smooth([[0, .3], [.08, .33], [.22, .43], [.3, .6], [.29, .78], [.2, .92], [0, .97]]), 0, { seg: 40 })), cylT(.02, .045, .05, 0, .29, 0), ball(.025, 0, .265, 0),
  ...[0, 1, 2, 3].map(i => cap([.04 * Math.sin(i * 1.6), .26 - i * .065, 0], [.04 * Math.sin((i + 1) * 1.6), .26 - (i + 1) * .065, 0], .005, 1))]);
T('yo-yo', 'toys', .06, ['yo-yo', 'yoyo', 'yo yo'], [m('plastic', '#3a72c8', { gloss: 1 }), m('fabric', '#f4f4f4'), m('plastic', '#f4f4f4')], [
  R(lathe([[0, .03], [.4, .03], [.46, .08], [.46, .2], [.34, .24], [0, .24]], 0, { seg: 40, rot: [Math.PI / 2, 0, 0], at: [0, .5, 0] })),
  R(lathe([[0, .03], [.4, .03], [.46, .08], [.46, .2], [.34, .24], [0, .24]], 0, { seg: 40, rot: [-Math.PI / 2, 0, 0], at: [0, .5, 0] })),
  cyl(.06, .08, 0, .5, 0, 1, { rot: [Math.PI / 2, 0, 0] }), tor(.24, .025, 0, .5, .245, 2, { rot: [Math.PI / 2, 0, 0] }), cap([0, .5, 0], [.02, 1, 0], .008, 1)]);
T('spinning top', 'toys', .1, ['spinning top', 'top', 'dreidel', 'beyblade'], [m('stripes', '#e8343a', { stripe: '#f2c43a', angle: 2, count: 2 }), m('wood', '#c8a06a')], [lathe([[0, 0], [.08, .08], [.45, .4], [.48, .5], [.35, .6], [0, .62]], 0, { seg: 32 }), cyl(.05, .3, 0, .75, 0, 1)]);
T('chess piece', 'toys', .1, ['chess piece', 'pawn', 'chess pawn', 'chessman'], [m('marble', '#f2ead8')], [lathe([[0, 0], [.38, 0], [.38, .08], [.3, .12], [.2, .2], [.13, .5], [.22, .58], [.1, .62], [.2, .72], [.2, .86], [.1, .95], [0, .97]], 0, { seg: 32 })]);
T('chess king', 'toys', .12, ['chess king', 'king piece', 'chess queen', 'queen piece', 'bishop', 'rook', 'chess'], [m('marble', '#1e1e22')], [lathe([[0, 0], [.32, 0], [.32, .06], [.24, .1], [.16, .18], [.1, .6], [.2, .66], [.12, .7], [.18, .82], [.12, .86], [0, .87]], 0, { seg: 32 }), box(.04, .14, .04, 0, .93, 0), box(.12, .04, .04, 0, .94, 0)]);
// a robot as tall as a person: panelled limbs on dark joints, a chest light, a visor ('a robot' was a stone golem)
T('robot', 'space', 1.7, ['robot', 'android', 'droid', 'cyborg', 'humanoid robot', 'mech'], [m('paint', '#d8dce2', { gloss: .6 }), m('gunmetal', '#3a3e46'), m('crystal', '#38d8f0', { glow: 1.4 }), m('paint', '#e8742a', { gloss: .6 })], [
  ...[-1, 1].flatMap(s => [box(.13, .05, .19, s * .09, .025, .02, 1, { round: .015 }), cylT(.045, .052, .2, s * .09, .16, 0, 0, { seg: 20 }), ball(.046, s * .09, .27, 0, 1, { seg: 16 }),
    cylT(.056, .046, .17, s * .09, .37, 0, 0, { seg: 20 }), box(.03, .08, .012, s * .09, .17, .05, 3, { round: .004 }),
    ball(.062, s * .235, .775, 0, 1, { seg: 16 }), box(.11, .05, .13, s * .235, .815, 0, 0, { round: .02 }), cap([s * .25, .75, 0], [s * .27, .61, 0], .04, 0),
    ball(.042, s * .27, .585, 0, 1, { seg: 16 }), cap([s * .27, .58, 0], [s * .28, .45, .02], .046, 0), box(.07, .075, .06, s * .28, .4, .02, 1, { round: .015 }),
    cyl(.032, .03, s * .12, .935, 0, 1, { rot: [0, 0, PI / 2], seg: 16 })]),
  box(.3, .08, .17, 0, .47, 0, 1, { round: .025 }), cylT(.1, .12, .07, 0, .53, 0, 1, { seg: 24 }), box(.37, .27, .22, 0, .68, 0, 0, { round: .05 }),
  box(.2, .09, .02, 0, .72, .11, 3, { round: .01 }), cyl(.036, .02, 0, .615, .112, 2, { rot: [PI / 2, 0, 0], seg: 20 }), tor(.04, .006, 0, .615, .118, 1, { rot: [PI / 2, 0, 0], tubSeg: 20, seg: 6 }),
  cyl(.04, .05, 0, .835, 0, 1, { seg: 16 }), box(.22, .16, .19, 0, .935, 0, 0, { round: .045 }), box(.17, .045, .02, 0, .945, .095, 2, { round: .012 }),
  cyl(.008, .07, .07, 1.04, 0, 1, { seg: 8 }), ball(.018, .07, 1.085, 0, 3, { seg: 10 })]);
T('robot toy', 'toys', .3, ['toy robot', 'robot toy', 'tin robot'], [m('brushed', '#b8c0c8'), m('crystal', '#38d8f0', { glow: 1.2 }), m('paint', '#c8243a')], [
  box(.5, .42, .32, 0, .52, 0, 0, { round: .04 }), box(.36, .28, .3, 0, .9, 0, 0, { round: .05 }), ball(.05, -.08, .92, .15, 1), ball(.05, .08, .92, .15, 1), cyl(.012, .14, 0, 1.1, 0, 0), ball(.035, 0, 1.18, 0, 2),
  box(.14, .3, .14, -.13, .15, 0, 0, { round: .03 }), box(.14, .3, .14, .13, .15, 0, 0, { round: .03 }), cap([-.3, .66, 0], [-.36, .36, 0], .055), cap([.3, .66, 0], [.36, .36, 0], .055), box(.2, .1, .02, 0, .55, .17, 2)]);
T('toy blocks', 'toys', .15, ['toy blocks', 'building blocks', 'blocks', 'bricks toy', 'lego'], [m('paint', '#e8343a'), m('paint', '#2a6ab8'), m('paint', '#f2c43a'), m('paint', '#2a8a3a')], [box(.4, .4, .4, -.22, .2, 0, 0, { round: .03 }), box(.4, .4, .4, .22, .2, .05, 1, { rot: [0, .3, 0], round: .03 }), box(.4, .4, .4, 0, .6, 0, 2, { rot: [0, .7, 0], round: .03 }), cone(.22, .35, 0, .8, 0, 3, { seg: 4 })]);
T('rocking horse', 'toys', .8, ['rocking horse', 'hobby horse', 'toy horse'], [m('wood', '#c8803a'), m('paint', '#c8243a'), m('fabric', '#3a2414')], [
  sbox(.6, .22, .2, 0, .5, 0, 0, { round: .08 }), scap([.25, .55, 0], [.38, .85, 0], .09), sbox(.25, .14, .14, .45, .86, 0, 0, { round: .06 }), ...[[-.22, .1], [.22, .1], [-.22, -.1], [.22, -.1]].map(([x, z]) => cap([x, .45, z], [x * 1.2, .14, z], .035)),
  ...[.12, -.12].flatMap(z => [-.55, -.27, 0, .27].map(x => cap([x, .05 + .35 * x * x, z], [x + .27, .05 + .35 * (x + .27) ** 2, z], .025, 1))), sbox(.1, .3, .05, .32, .8, 0, 2)], { blend: .03 });
T('skateboard', 'sports', .8, ['skateboard', 'skate board', 'longboard'], [m('paint', '#2a6ab8', { gloss: .5 }), m('rubber', '#f2ead8'), m('brushed', '#c8ced6'), m('rubber', '#1a1a1c')], [
  sweep([[-.5, .2, 0], [-.45, .16, 0], [-.38, .135, 0], [-.2, .13, 0], [.2, .13, 0], [.38, .135, 0], [.45, .16, 0], [.5, .2, 0]], [.06, .1, .125, .13, .13, .125, .1, .06], 0, { flat: [1, .1], sides: 24, smooth: 4, normal: [0, 1, 0] }),
  sweep([[-.5, .208, 0], [-.45, .168, 0], [-.38, .143, 0], [-.2, .138, 0], [.2, .138, 0], [.38, .143, 0], [.45, .168, 0], [.5, .208, 0]], [.055, .095, .12, .125, .125, .12, .095, .055], 3, { flat: [1, .06], sides: 24, smooth: 4, normal: [0, 1, 0] }),
  ...[-1, 1].flatMap(s => [box(.08, .014, .07, s * .33, .118, 0, 2, { round: .004 }), lathe([[0, 0], [.035, 0], [.02, .04], [0, .045]], 2, { seg: 12, rot: [PI, 0, 0], at: [s * .33, .112, 0] }),
    cyl(.012, .26, s * .33, .055, 0, 2, { rot: [PI / 2, 0, 0], seg: 10 }), cylT(.022, .022, .2, s * .33, .055, 0, 2, { rot: [PI / 2, 0, 0], seg: 12 }),
    ...[-1, 1].flatMap(z => part('wheel', [cyl(.045, .045, s * .33, .045, z * .11, 1, { rot: [PI / 2, 0, 0], seg: 20 }), cyl(.018, .047, s * .33, .045, z * .11, 2, { rot: [PI / 2, 0, 0], seg: 10 })]))])]);
T('surfboard', 'sports', 2, ['surfboard', 'surf board', 'bodyboard', 'paddleboard'], [m('paint', '#f2ead8', { gloss: .7 }), m('paint', '#e8743a'), m('plastic', '#2a6ab8', { gloss: .6 })], [
  { puff: around(56, a => .5 / Math.sqrt(Math.cos(a) ** 2 + (Math.sin(a) * 4.2) ** 2) * (1 + .15 * Math.cos(a))), depth: .045, slot: 0, rot: [-PI / 2, 0, 0], at: [0, .075, 0] },
  box(.9, .002, .012, 0, .098, 0, 1, { round: 0 }), ...[[-.3, .028], [-.3, -.028]].map(([x, z]) => box(.86, .003, .006, x * 0, .098, z, 2, { round: 0 })),
  ext([[0, 0], [.1, 0], [.03, -.07], [.0, -.07]], .006, -.43, .06, 0, 2, { bevel: .002 }), ...[-1, 1].map(s => ext([[0, 0], [.07, 0], [.02, -.05], [0, -.05]], .005, -.39, .062, s * .045, 2, { bevel: .002, rot: [s * .15, 0, 0] })),
  cyl(.008, .006, -.47, .1, 0, 2, { seg: 10 })]);
T('tennis racket', 'sports', .7, ['tennis racket', 'racket', 'racquet', 'badminton racket', 'squash racket'], [m('carbon', '#2a2c30'), m('fabric', '#f4f4f4'), m('leather', '#3a2414'), m('paint', '#e8c020')], [
  tor(.22, .022, 0, .7, 0, 0, { rot: [PI / 2, 0, 0], scale: [1, 1, 1.3], seg: 10, tubSeg: 56 }), tor(.22, .01, 0, .7, 0, 3, { rot: [PI / 2, 0, 0], scale: [1, 1, 1.3], seg: 4, tubSeg: 56, at: [0, .7, 0] }),
  ...Array.from({ length: 13 }, (_, i) => { const x = -.18 + i * .03, h = 2 * .286 * Math.sqrt(Math.max(0, 1 - (x / .215) ** 2)); return box(.004, h, .004, x, .7, 0, 1, { round: 0 }); }),
  ...Array.from({ length: 17 }, (_, i) => { const y = -.24 + i * .03, w = 2 * .215 * Math.sqrt(Math.max(0, 1 - (y / .29) ** 2)); return box(w, .004, .004, 0, .7 + y, .003, 1, { round: 0 }); }),
  ...[-1, 1].map(s => cap([s * .1, .44, 0], [s * .012, .33, 0], .018, 0, { seg: 10 })), box(.2, .02, .03, 0, .43, 0, 0, { round: .008 }),
  cylT(.022, .026, .08, 0, .3, 0, 0, { seg: 12 }), cylT(.03, .03, .26, 0, .13, 0, 2, { seg: 8 }), ...[.04, .1, .16, .22].map(y => tor(.031, .004, 0, y, 0, 2, { seg: 4, tubSeg: 16, rot: [.25, 0, 0] })), cyl(.034, .02, 0, .01, 0, 0, { seg: 8 })]);
T('golf club', 'sports', 1, ['golf club', 'putter', 'golf'], [m('brushed', '#c8ced6'), m('leather', '#1a1a1c'), m('gunmetal', '#5a6068')], [
  cylT(.012, .007, .8, 0, .48, 0, 0, { seg: 12 }), lathe(smooth([[0, .76], [.02, .76], [.022, .85], [.024, .98], [.026, 1], [0, 1]], 2), 1, { seg: 16, ribs: 8, rib: .1 }),
  cylT(.008, .014, .07, .005, .06, 0, 0, { seg: 12 }), ext([[-.01, 0], [.15, 0], [.17, .015], [.17, .045], [.13, .07], [.0, .06]], .03, 0, .005, 0, 2, { bevel: .006 }),
  ...[.02, .032, .044].map(y => box(.1, .002, .002, .08, y, .016, 0, { round: 0 }))]);
T('hockey stick', 'sports', 1.5, ['hockey stick', 'ice hockey stick', 'lacrosse stick'], [m('wood', '#c8a06a'), m('fabric', '#1a1a1c'), m('paint', '#c8243a')], [
  box(.04, .85, .025, 0, .5, 0, 0, { round: .008 }), ext([[-.02, 0], [.25, 0], [.27, .02], [.27, .05], [.24, .07], [.03, .1], [-.02, .12]], .02, 0, .02, 0, 0, { bevel: .004 }),
  box(.15, .05, .024, .12, .045, 0, 1, { round: .006 }), box(.046, .2, .031, 0, .86, 0, 1, { round: .006 }), cyl(.028, .03, 0, .965, 0, 1, { seg: 12 }), box(.041, .06, .026, 0, .55, 0, 2, { round: .004 })]);
T('bowling pin', 'sports', .38, ['bowling pin', 'skittle', 'skittles', 'ninepin'], [m('plastic', '#f8f6f2'), m('paint', '#c8243a')], [lathe([[0, 0], [.16, 0], [.24, .2], [.24, .35], [.14, .55], [.08, .64], [.12, .82], [.08, .95], [0, .97]], 0, { seg: 32 }), tor(.085, .012, 0, .63, 0, 1), tor(.09, .012, 0, .67, 0, 1)]);
T('bowling ball', 'sports', .22, ['bowling ball', 'cannonball', 'cannon ball', 'shot put'], [m('plastic', '#1e2a6a')], [ball(.5, 0, .5, 0, 0, { seg: 32 }), cyl(.05, .1, -.08, .92, .2, 0, { cut: true }), cyl(.05, .1, .08, .92, .2, 0, { cut: true })]);
T('boxing glove', 'sports', .3, ['boxing glove', 'glove', 'mitt', 'gloves', 'baseball glove'], [m('leather', '#c8243a'), m('fabric', '#f4f4f4'), m('leather', '#9a1a2c')], [
  S(cap([0, .44, -.04], [0, .7, .06], .29, 0, { scale: [1.05, 1, .92] })), sball(.27, 0, .76, .16, 0, { scale: [1, .86, .92] }), sball(.2, 0, .62, .3, 0, { scale: [1, .9, .8] }),
  S(cap([.22, .42, .08], [.24, .6, .24], .072, 0)),
  S(cylT(.27, .25, .3, 0, .15, 0, 1)), tor(.265, .025, 0, .26, 0, 2, { tubSeg: 40 }), tor(.255, .025, 0, .06, 0, 2, { tubSeg: 40 }), S(tor(.26, .03, 0, .31, 0, 1))], { blend: .05 });
T('frisbee', 'sports', .25, ['frisbee', 'flying disc', 'disc'], [m('plastic', '#f2843a', { gloss: .6 }), m('plastic', '#f4f4f4', { gloss: .6 })], [
  lathe(smooth([[0, .14], [.3, .13], [.46, .09], [.5, .04], [.49, 0], [.46, 0], [.45, .06], [0, .1]], 2), 0, { seg: 56 }), ...[.22, .3, .38].map((r, i) => tor(r, .008, 0, .14 - i * .008 - (r - .22) * .05, 0, 1, { seg: 4, tubSeg: 48 })), cyl(.12, .004, 0, .141, 0, 1, { seg: 32 })]);
T('skis', 'sports', 1.7, ['skis', 'ski', 'pair of skis'], [m('paint', '#c8243a', { gloss: .6 }), m('gunmetal', '#2a2c30'), m('paint', '#f4f4f4'), m('plastic', '#f0c020')], [
  ...[-1, 1].flatMap(s => [sweep([[-.5, .025, s * .08], [-.3, .02, s * .08], [.1, .02, s * .08], [.36, .022, s * .08], [.44, .04, s * .08], [.49, .08, s * .08], [.5, .11, s * .08]], [.038, .042, .04, .042, .046, .04, .03], 0, { flat: [1, .22], sides: 16, smooth: 3, normal: [0, 1, 0] }),
    box(.6, .003, .012, -.05, .031, s * .08, 2, { round: 0 }), box(.1, .04, .07, .06, .05, s * .08, 1, { round: .012 }), box(.12, .05, .07, -.12, .055, s * .08, 1, { round: .015 }), box(.18, .012, .065, -.03, .035, s * .08, 3, { round: .004 }),
    box(.02, .06, .006, .08, .06, s * .08 + s * .036, 3, { round: 0, rot: [0, 0, .3] })])]);
T('helmet', 'sports', .3, ['crash helmet', 'bike helmet', 'hard hat', 'motorcycle helmet', 'space helmet'], [m('paint', '#e8343a', { gloss: 1 }), SCREEN('#1a2430'), m('plastic', '#1a1a1c'), m('paint', '#f4f4f4', { gloss: 1 })], [
  sball(.46, 0, .5, 0, 0, { scale: [.9, 1, 1.1] }), S(box(.9, .5, .9, 0, -.12, 0, 0, { cut: true })), S(box(.6, .3, .4, 0, .47, .44, 0, { cut: true, round: .12 })),
  R(ball(.44, 0, .48, .03, 1, { scale: [.86, .7, 1.06], seg: 32 })),
  tor(.3, .03, 0, .14, 0, 2, { scale: [.92, 1, 1.12], tubSeg: 40 }), S(cap([0, .9, -.16], [0, .82, -.36], .05, 0)),
  ...[-1, 1].map(sd => R(tor(.33, .022, sd * .015, .55, 0, 3, { rot: [0, Math.PI / 2, 0], scale: [1, 1, 1.15], tubSeg: 40 }))), ...[-1, 1].map(sd => cyl(.04, .03, sd * .41, .46, .12, 2, { rot: [0, 0, Math.PI / 2] }))], { blend: .03 });
T('trophy shield', 'sports', .4, ['plaque', 'award plaque'], [m('wood', '#5a3418'), m('brushed', '#e2b84b'), m('paint', '#1a1a1c')], [
  ext(around(48, a => .5 / Math.pow(Math.pow(Math.abs(Math.cos(a)) / .8, 5) + Math.pow(Math.abs(Math.sin(a)), 5), 1 / 5), 0, .5), .07, 0, 0, 0),
  ext([[-.27, .16], [.27, .16], [.27, .44], [-.27, .44]], .015, 0, 0, .085, 1, { bevel: .005 }), ...[.34, .28, .22].map((y, i) => box(.4 - i * .1, .018, .01, 0, y, .102, 2)),
  ext(star(5, .14, .06, 0, .7), .02, 0, 0, .085, 1, { bevel: .006 })]);

// ================================================================ plants and nature
T('flower', 'nature', .3, ['flower', 'daisy', 'blossom', 'bloom'], [m('fabric', '#f4f0e8'), m('seeded', '#f2c43a', { seed: '#c8901a' }), LEAF()], (() => {
  const C = [0, .8, .1], N = tiltX([0, 1, 0], .93), P = (a, r, lift = 0) => { const q = tiltX([Math.cos(a) * r, lift, Math.sin(a) * r], .93); return [C[0] + q[0], C[1] + q[1], C[2] + q[2]]; };
  return [sweep([[0, 0, 0], [0, .3, 0], [0, .58, .03], [0, .8, .1]], [.016, .015, .014, .013], 2, { sides: 8, smooth: 3 }),
    ...ring(16, a => blade([P(a, .03), P(a, .1, .004), P(a, .17, -.004), P(a, .2, -.01)], .05, 0, { normal: N, smooth: 3, sides: 10 })),
    ball(.055, ...C, 1, { scale: [1, .45, 1], rot: [.93, 0, 0], seg: 20 }),
    blade([[0, .26, 0], [.07, .32, .02], [.16, .34, .03], [.24, .31, .02]], .07, 2, { normal: [0, 1, .2] }), blade([[0, .4, .01], [-.07, .45, .03], [-.15, .47, .04], [-.22, .44, .03]], .06, 2, { normal: [0, 1, .2] })];
})());
T('rose', 'nature', .35, ['rose', 'roses', 'tulip', 'poppy'], [m('fabric', '#c8102a'), LEAF('#3f6a25'), m('fabric', '#a80c22')], [
  sweep([[0, 0, 0], [.01, .3, 0], [0, .55, .01], [0, .76, 0]], .014, 1, { sides: 8, smooth: 3 }), ...[[.25, 0], [.42, 2.2], [.6, 4.1]].map(([y, a]) => cone(.008, .025, Math.cos(a) * .012, y, Math.sin(a) * .012, 1, { rot: [Math.sin(a) * 1.3, 0, -Math.cos(a) * 1.3], seg: 6 })),
  lathe([[0, .73], [.03, .74], [.045, .78], [0, .79]], 1, { seg: 16 }), ...calyx(5, .02, .76, .06, .025, -.02, 1, { thin: .2 }),
  ball(.045, 0, .87, 0, 2, { scale: [1, 1.3, 1], seg: 18 }),
  ...calyx(4, .015, .8, .06, .07, .09, 2, { thin: .3, turn: .3 }), ...calyx(5, .025, .79, .08, .085, .08, 0, { thin: .3, turn: 1 }), ...calyx(6, .03, .78, .1, .095, .06, 0, { thin: .3, turn: .5, droop: .01 }),
  blade([[0, .42, 0], [.06, .47, .01], [.12, .48, .01], [.17, .45, 0]], .06, 1, { normal: [0, 1, .3] }), blade([[0, .3, 0], [-.05, .34, .01], [-.11, .35, .01], [-.15, .32, 0]], .05, 1, { normal: [0, 1, .3] })]);
T('sunflower', 'nature', 1.5, ['sunflower', 'sunflowers'], [m('fabric', '#f2c43a'), m('seeded', '#4a2a14', { seed: '#2a1608' }), LEAF()], (() => {
  const C = [0, .9, .04], N = tiltX([0, 1, 0], 1.27), P = (a, r, lift = 0) => { const q = tiltX([Math.cos(a) * r, lift, Math.sin(a) * r], 1.27); return [C[0] + q[0], C[1] + q[1], C[2] + q[2]]; };
  return [sweep([[0, 0, 0], [.01, .4, 0], [0, .75, 0], [0, .86, .01]], [.024, .022, .02, .02], 2, { sides: 10, smooth: 3 }),
    cyl(.1, .04, ...C, 1, { rot: [1.27, 0, 0], seg: 36 }), lathe([[0, 0], [.1, 0], [.07, -.04], [0, -.05]], 2, { seg: 28, rot: [1.27, 0, 0], at: C }),
    ...ring(18, a => blade([P(a, .09, -.005), P(a, .14, .0), P(a, .19, .005), P(a, .22, 0)], .045, 0, { normal: N, smooth: 3, sides: 10 })),
    ...ring(18, a => blade([P(a + .17, .09, -.015), P(a + .17, .13, -.012), P(a + .17, .17, -.01), P(a + .17, .2, -.012)], .04, 0, { normal: N, smooth: 3, sides: 10 })),
    ...[[.32, 1], [.55, -1]].map(([y, s]) => blade([[0, y, 0], [s * .07, y + .07, .02], [s * .16, y + .08, .03], [s * .24, y + .03, .02]], .12, 2, { normal: [0, 1, .3] }))];
})());
T('cactus', 'nature', .8, ['cactus', 'cacti', 'succulent'], [m('skin', '#3f8a45'), m('dirt', '#b07a4a')], [scap([0, .1, 0], [0, .85, 0], .16), scap([0, .45, 0], [.3, .45, 0], .09), scap([.3, .45, 0], [.3, .72, 0], .09), scap([0, .35, 0], [-.27, .35, 0], .08), scap([-.27, .35, 0], [-.27, .58, 0], .08), lathe([[0, 0], [.22, 0], [.26, .18], [0, .18]], 1)], { blend: .04 });
T('potted plant', 'nature', .5, ['potted plant', 'plant', 'houseplant', 'house plant', 'flowerpot', 'flower pot', 'plant pot', 'bonsai'], [m('concrete', '#b8643a'), LEAF('#3f8a35'), m('dirt', '#4a3020')], [
  lathe([[0, 0], [.2, 0], [.26, .38], [.29, .39], [.29, .46], [.25, .46], [.24, .4], [0, .4]], 0, { seg: 40 }), cyl(.245, .02, 0, .43, 0, 2, { seg: 32 }),
  ...ring(9, (a, i) => { const c = Math.cos(a + i * .3), s = Math.sin(a + i * .3), L = .22 + (i % 3) * .06, H = .3 + (i % 2) * .12; return blade([[c * .02, .44, s * .02], [c * L * .3, .44 + H * .7, s * L * .3], [c * L * .75, .44 + H, s * L * .75], [c * L, .44 + H * .8, s * L]], .1, 1, { normal: [c * .4, 1, s * .4] }); }),
  ...ring(5, (a, i) => sweep([[0, .44, 0], [Math.cos(a) * .03, .55 + i * .03, Math.sin(a) * .03], [Math.cos(a) * .06, .62 + i * .04, Math.sin(a) * .06]], .008, 1, { sides: 6, smooth: 2 }))]);
T('rock', 'nature', .6, ['rock', 'rocks', 'boulder', 'pebble', 'pebbles'], [m('stone', '#8a8680'), m('fabric', '#5a7a3a')], [
  sball(.42, 0, .34, 0, 0, { scale: [1.2, .75, 1], lumps: .06 }), sball(.28, .28, .26, .15, 0, { lumps: .05 }), sball(.26, -.26, .22, -.1, 0, { lumps: .05 }), sball(.2, -.05, .56, .05, 1, { scale: [1.4, .25, 1.1] })], { blend: .12 });
T('log', 'nature', 1, ['log', 'logs', 'firewood', 'trunk', 'branch', 'stick', 'twig'], [m('bark', '#6a4a2a'), m('wood', '#c8a06a')], [cyl(.16, .9, 0, .16, 0, 0, { rot: [0, 0, Math.PI / 2], seg: 16 }), cyl(.15, .91, 0, .16, 0, 1, { rot: [0, 0, Math.PI / 2], seg: 16, scale: [1, 1, 1] }), cap([.1, .25, 0], [.25, .45, .05], .04)], { tile: .1 });
T('stump', 'nature', .6, ['stump', 'tree stump', 'tree trunk'], [m('bark', '#5a3a22'), m('wood', '#c8a06a')], [cylT(.35, .42, .5, 0, .25, 0, 0, { seg: 18 }), cyl(.34, .02, 0, .5, 0, 1, { seg: 18 }), ...ring(5, a => scap([Math.cos(a) * .3, .12, Math.sin(a) * .3], [Math.cos(a) * .55, 0, Math.sin(a) * .55], .07))]);
T('leaf', 'nature', .15, ['leaf', 'leaves', 'maple leaf', 'oak leaf'], [LEAF('#4a9a2a'), m('peel', '#8ac85a', { second: '#6aa83a', streaks: .2, specks: 0, gloss: .3 })], [
  blade([[0, .05, 0], [.02, .3, .01], [.02, .6, .02], [0, .85, .01], [-.01, 1, 0]], .21, 0, { normal: [0, 0, 1], thin: .03, sides: 16 }),
  sweep([[0, -.1, .0], [0, .05, .008], [.015, .4, .012], [.01, .8, .01]], [.012, .01, .007, .003], 1, { sides: 6, smooth: 3 }),
  ...[.22, .38, .54, .7].flatMap((y, i) => [-1, 1].map(s => sweep([[.014, y, .012], [s * .07, y + .07, .01], [s * (.15 - i * .025), y + .12, .006]], .003, 1, { sides: 4, smooth: 2 })))]);
T('seashell', 'nature', .1, ['seashell', 'shell', 'sea shell', 'conch', 'clam', 'scallop', 'oyster'], [m('plastic', '#f0d0b8')], [
  { puff: [[.1, 0], ...Array.from({ length: 33 }, (_, i) => { const a = .2 + i / 32 * (Math.PI - .4), r = .5 + .025 * Math.cos(a * 30); return [Math.cos(a) * r, .12 + Math.sin(a) * r * .9]; }), [-.1, 0]], depth: .2, slot: 0, at: [0, 0, 0] },
  box(.26, .1, .06, 0, .05, 0)]);
T('starfish', 'nature', .2, ['starfish', 'sea star'], [m('dirt', '#e8743a', { dark: '#a8441a' })], [{ puff: star(5, .5, .2), depth: .1, slot: 0, rot: [-Math.PI / 2, 0, 0], at: [0, .05, 0] }]);
T('pinecone', 'nature', .1, ['pinecone', 'pine cone', 'fir cone'], [m('scales', '#8a5a2a', { dark: '#4a2a12', tip: '#c89a62', sheen: .2 })], [lathe([[0, 0], [.15, .05], [.3, .3], [.3, .55], [.2, .8], [0, .95]], 0, { seg: 12 }), ...Array.from({ length: 5 }, (_, i) => tor(.28 - Math.abs(i - 1.5) * .05, .04, 0, .2 + i * .14, 0, 0, { seg: 6 }))], { tile: .5 });
T('feather', 'nature', .25, ['feather', 'feathers', 'quill', 'plume'], [m('fabric', '#f4f0e8'), m('plastic', '#d8c8b0')], [ext([[0, .1], [.1, .3], [.12, .7], [.02, 1], [-.08, .7], [-.1, .3]], .006, 0, 0, 0), cap([0, 0, 0], [.01, .95, .004], .008, 1)]);
T('nest', 'nature', .25, ['nest', 'birds nest', 'bird nest'], [m('thatch', '#9a7a4a'), m('plastic', '#a8d0e0')], [tor(.32, .12, 0, .14, 0), cyl(.3, .06, 0, .05, 0), ...[[-.08, 0], [.08, .04], [0, -.08]].map(([x, z]) => ball(.08, x, .14, z, 1, { scale: [1, 1.3, 1] }))]);
T('cloud', 'nature', 1.5, ['cloud', 'clouds', 'raincloud', 'fog'], [m('fabric', '#f4f6f8')], [...[[0, .5, 0, .35], [-.35, .38, 0, .25], [.35, .4, 0, .28], [-.15, .7, 0, .22], [.18, .7, .02, .25]].map(([x, y, z, r]) => sball(r, x, y, z, 0, { scale: [1, 1, .7] }))], { blend: .1 });
T('sun', 'nature', 1, ['sun', 'sunshine', 'star sun'], [m('crystal', '#f8d03a', { glow: 2 })], [ball(.3, 0, .5, 0, 0, { seg: 32 }), ...ring(10, a => cone(.06, .15, Math.cos(a) * .32, .5 + Math.sin(a) * .32, 0, 0, { rot: [0, 0, a - Math.PI / 2] }))]);
T('moon', 'nature', 1, ['moon', 'crescent', 'crescent moon', 'half moon'], [m('stone', '#e8e0c0', { glow: .6 })], [
  sball(.48, 0, .5, 0, 0, { scale: [1, 1, .42] }), sball(.44, .3, .58, 0, 0, { cut: true, scale: [1, 1, .9] }),
  ...[[-.3, .62, .05], [-.2, .28, .1], [-.36, .4, -.12], [-.12, .82, .06], [-.4, .55, .2], [-.25, .45, .3]].map(([x, y, r], i) => sball(.05 + .02 * (i % 3), x, y, .42 * Math.sqrt(Math.max(0, .48 * .48 - x * x - (y - .5) ** 2)) * (i % 2 ? 1 : -1) * 1.05, 0, { cut: true, scale: [1, 1, .6] }))], { blend: .03 });
T('heart', 'toys', .3, ['heart', 'hearts', 'love heart', 'valentine', 'extra life', 'extra lives'], [m('plastic', '#e0283c')], [{ puff: Array.from({ length: 48 }, (_, i) => { const t = i / 48 * Math.PI * 2; return [+(Math.sin(t) ** 3 * .5).toFixed(4), +((13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t)) / 32 + .05).toFixed(4)]; }), depth: .3, slot: 0, at: [0, .5, 0] }]);
T('skull', 'treasure', .22, ['skull', 'skulls', 'skull and crossbones', 'cranium'], [m('plastic', '#ece4cc'), m('plastic', '#241e1a')], [
  sball(.4, 0, .62, -.04, 0, { scale: [.9, .92, 1.1] }), sbox(.4, .28, .3, 0, .36, .12, 0, { round: .1 }), sball(.08, -.17, .4, .25), sball(.08, .17, .4, .25), sbox(.3, .1, .24, 0, .16, .13, 0, { round: .045 }),
  sball(.12, -.14, .5, .37, 0, { cut: true, scale: [1, .88, 1] }), sball(.12, .14, .5, .37, 0, { cut: true, scale: [1, .88, 1] }), sball(.04, -.022, .35, .42, 0, { cut: true, scale: [1, 1.5, 1] }), sball(.04, .022, .35, .42, 0, { cut: true, scale: [1, 1.5, 1] }),
  sball(.08, -.36, .52, .1, 0, { cut: true }), sball(.08, .36, .52, .1, 0, { cut: true }),
  ball(.085, -.14, .5, .25, 1, { scale: [1, .9, .8], seg: 14 }), ball(.085, .14, .5, .25, 1, { scale: [1, .9, .8], seg: 14 }), ball(.035, 0, .35, .33, 1, { scale: [1, 1.4, .8], seg: 10 }),
  box(.26, .03, .1, 0, .215, .25, 1, { round: 0 }),
  ...Array.from({ length: 8 }, (_, i) => { const x = -.122 + i * .035; return [box(.03, .06, .03, x, .25, .3 - x * x * 1.6, 0, { round: .008, seg: 1, rot: [0, -x * 3, 0] }), box(.03, .05, .03, x, .18, .29 - x * x * 1.6, 0, { round: .008, seg: 1, rot: [0, -x * 3, 0] })]; }).flat()], { blend: .05 });
T('ghost', 'toys', .8, ['ghost', 'ghosts', 'spook', 'spectre', 'specter', 'phantom', 'spirit'], [m('plastic', '#f2f4f8', { transparent: true, opacity: .85 }), m('plastic', '#1a1a1c')], [
  sball(.34, 0, .64, 0, 0, { scale: [1, 1.05, 1] }), scap([0, .62, 0], [0, .26, 0], .35), ...ring(7, a => sball(.11, Math.cos(a) * .3, .16, Math.sin(a) * .3, 0, { scale: [1, 1.3, 1] })),
  sball(.08, -.36, .55, .12, 0, { scale: [1.6, .7, .8] }), sball(.08, .36, .55, .12, 0, { scale: [1.6, .7, .8] }),
  ball(.065, -.12, .74, .33, 1, { scale: [1, 1.4, .6] }), ball(.065, .12, .74, .33, 1, { scale: [1, 1.4, .6] }), ball(.075, 0, .54, .345, 1, { scale: [1, 1.3, .6] })], { blend: .1 });
T('sandcastle', 'places', .6, ['sandcastle', 'sand castle', 'sandcastles'], [m('sand', '#e0c48a'), m('fabric', '#e0283c'), m('brushed', '#c8ced6'), m('sand', '#8a6a40'), m('plastic', '#f0e8f0')], [
  sbox(.9, .3, .7, 0, .15, 0, 0, { round: .04 }), ...[[-.3, -.2], [.3, -.2], [-.3, .2], [.3, .2]].flatMap(([x, z]) => [lathe([[0, .3], [.15, .3], [.13, .62], [0, .62]], 0, { seg: 24, ribs: 12, rib: .06, ribSharp: 1, at: [x, 0, z] }), ...ring(5, a => box(.06, .07, .06, x + Math.cos(a) * .1, .65, z + Math.sin(a) * .1, 0, { round: .01, seg: 1 })), box(.02, .06, .02, x, .48, z + (z > 0 ? .135 : -.135), 3, { round: 0 })]),
  lathe([[0, .3], [.22, .3], [.18, .8], [0, .8]], 0, { seg: 28, ribs: 14, rib: .05, ribSharp: 1 }), ...ring(6, a => box(.08, .08, .08, Math.cos(a) * .15, .84, Math.sin(a) * .15, 0, { round: .01, seg: 1 })), cyl(.008, .3, 0, .95, 0, 2), ext([[0, 0], [.16, -.05], [0, -.1]], .01, .005, 1.08, 0, 1),
  ext([[-.07, 0], [.07, 0], [.07, .12], [0, .17], [-.07, .12]], .02, 0, 0, .352, 3, { bevel: .004 }), ...[-.1, .1].map(x => box(.03, .07, .02, x, .55, .2, 3, { round: 0 })),
  ...[[-.42, .38, .6], [.38, .4, -.4], [.1, .42, 2]].map(([x, z, r]) => ext(around(10, (a, i) => i % 2 ? .018 : .032), .01, x, .004, z, 4, { rot: [-PI / 2, 0, r], bevel: .003 }))], { blend: .02 });
T('star', 'nature', .3, ['star', 'stars', 'shooting star', 'starfruit'], [m('crystal', '#f8d03a', { glow: 1.4 })], [{ puff: star(5, .5, .22), depth: .18, slot: 0, at: [0, .5, 0] }]);
T('rainbow', 'nature', 2, ['rainbow', 'rainbows'], [m('paint', '#e8343a'), m('paint', '#f2c43a'), m('paint', '#2a8a3a'), m('paint', '#2a6ab8')], [0, 1, 2, 3].map(i => tor(.48 - i * .06, .03, 0, 0, 0, i, { rot: [-Math.PI / 2, 0, 0], arc: Math.PI, tubSeg: 32 })));
T('snowman', 'nature', 1.4, ['snowman', 'snow man', 'snowmen', 'snowball'], [m('snow', '#f4f6f8'), m('plastic', '#e87a1a'), m('plastic', '#1a1a1c'), m('fabric', '#c8243a')], [
  sball(.3, 0, .3, 0), sball(.22, 0, .68, 0), sball(.16, 0, .98, 0), cone(.04, .18, 0, 1, .14, 1, { rot: [Math.PI / 2, 0, 0] }), ball(.02, -.06, 1.04, .14, 2), ball(.02, .06, 1.04, .14, 2), cyl(.12, .18, 0, 1.18, 0, 2), cyl(.18, .02, 0, 1.1, 0, 2),
  tor(.17, .045, 0, .84, 0, 3), ...[.72, .62, .52].map(y => ball(.025, 0, y, .21, 2))], { blend: .04 });
T('volcano', 'nature', 3, ['volcano', 'volcanoes', 'mountain', 'mountains', 'hill', 'peak'], [m('stone', '#5a4a40'), m('crystal', '#f04a1a', { glow: 2.2 }), m('stone', '#3a302a')], [
  lathe(smooth([[0, 0], [.5, 0], [.46, .06], [.36, .22], [.22, .5], [.14, .6], [.12, .62], [.09, .58], [0, .56]], 2), 0, { seg: 64, ribs: 11, rib: .07, ribSharp: 1.5 }), cyl(.09, .02, 0, .57, 0, 1, { seg: 24 }),
  ...[[.4, 5], [2.3, 4], [4.4, 5]].map(([a, n]) => sweep([[.12, .6], [.16, .565], [.21, .52], [.26, .44], [.31, .34], [.36, .24], [.41, .14]].slice(0, n).map(([r, y], i) => [Math.cos(a + i * .06) * (r + .012), y, Math.sin(a + i * .06) * (r + .012)]), .03, 1, { flat: [1, .35], sides: 8, smooth: 3, normal: [Math.cos(a), .4, Math.sin(a)] }))], { blend: .03 });
T('iceberg', 'nature', 2, ['iceberg', 'glacier', 'ice', 'ice block', 'ice cube'], [m('crystal', '#c8e8f4')], [
  cone(.48, .75, 0, .37, 0, 0, { seg: 6, rot: [0, .3, .05] }), cone(.34, .5, .3, .25, .12, 0, { seg: 5, rot: [.1, .9, -.12] }), cone(.3, .42, -.32, .21, -.05, 0, { seg: 5, rot: [-.08, 1.7, .1] }),
  cyl(.62, .1, 0, .05, 0, 0, { seg: 7, rot: [0, .2, 0] }), cone(.18, .34, .12, .55, -.2, 0, { seg: 4, rot: [.2, .4, .3] })]);
T('crystal ball', 'nature', .25, ['crystal ball', 'snow globe', 'marble'], [GLASS('#c8e8ff', .35), m('brushed', '#c8a040'), m('crystal', '#b070ff', { glow: 2 }), m('crystal', '#70d8ff', { glow: 1.5 })], [
  ball(.38, 0, .6, 0, 0, { seg: 40 }), sweep(helix(24, 1.5, .05, .22, .38, .82), .022, 2, { sides: 8, smooth: 3 }), sweep(helix(24, 1.5, .05, .2, .4, .78, PI), .016, 3, { sides: 8, smooth: 3 }), ball(.06, 0, .6, 0, 2, { seg: 16 }),
  lathe(smooth([[0, 0], [.34, 0], [.35, .03], [.3, .06], [.22, .12], [.24, .2], [.28, .26], [.26, .28], [0, .28]], 2), 1, { seg: 48, ribs: 8, rib: .08 })]);
T('island', 'nature', 4, ['island', 'desert island', 'beach'], [m('sand', '#e2c88a'), m('bark', '#7a5a3a'), m('fabric', '#3f8a35')], [S(ball(.5, 0, 0, 0, 0, { scale: [1, .3, .8] })), cap([0, .1, 0], [.12, .75, 0], .03, 1), ...ring(5, a => ext([[0, 0], [.3, .05], [.35, -.02]], .01, .12, .75, 0, 2, { rot: [0, -a, -.35] }))]);
T('tree house', 'nature', 3, ['treehouse', 'tree house'], [m('bark', '#5a3a22'), m('planks', '#a87a4a'), m('fabric', '#3a7a2a'), m('paint', '#8a2a1a')], [
  cylT(.07, .11, .95, 0, .47, 0), cap([0, .5, 0], [-.25, .85, .05], .035), cap([0, .6, 0], [.22, .95, -.08], .03),
  box(.56, .03, .46, 0, .6, 0, 1), box(.36, .26, .3, 0, .76, 0, 1), box(.1, .16, .01, .05, .7, .155, 0), ext([[-.24, 0], [.24, 0], [0, .17]], .38, 0, .89, -.19, 3, { bevel: .01 }),
  ...[-.08, .08].map(x => box(.022, .6, .022, x + .2, .3, .26, 1, { rot: [-.15, 0, 0] })), ...[.1, .2, .3, .4, .5].map(y => box(.18, .018, .018, .2, y, .27 - y * .15, 1)),
  sball(.32, -.08, 1.25, -.05, 2), sball(.26, .24, 1.18, .02, 2), sball(.24, -.3, 1.1, .08, 2), sball(.22, .05, 1.42, .05, 2)], { blend: .04 });

// ================================================================ clothes and things worn
T('top hat', 'clothes', .3, ['top hat', 'hat', 'magician hat', 'stovepipe hat', 'bowler hat'], [m('fabric', '#1a1a1e', { gloss: .4 }), m('fabric', '#c8243a')], [
  lathe(smooth([[0, .72], [.27, .72], [.29, .7], [.27, .45], [.28, .16], [.3, .11], [.44, .1], [.5, .13], [.52, .11], [.48, .06], [.3, .06], [0, .06]], 2), 0, { seg: 48, scale: [1, 1, .88] }),
  cylT(.279, .285, .1, 0, .17, 0, 1, { seg: 40, scale: [1, 1, .885] }), box(.05, .07, .03, .0, .17, .252, 1, { round: .01 }), ...[-1, 1].map(s => ball(.04, s * .05, .17, .25, 1, { scale: [1.2, .7, .5], seg: 10 }))]);
T('cap', 'clothes', .25, ['cap', 'baseball cap', 'beanie', 'woolly hat'], [m('fabric', '#2a5ab8'), m('fabric', '#f4f4f4'), m('fabric', '#1d418a')], [
  R(lathe(smooth([[0, .54], [.18, .53], [.32, .46], [.4, .33], [.43, .18], [.43, .06], [0, .06]]), 0, { seg: 36 })), ball(.04, 0, .55, 0, 2, { scale: [1, .45, 1] }),
  ...ring(6, a => tube(Array.from({ length: 7 }, (_, i) => { const t = i / 6, r = .437 * Math.cos(t * Math.PI / 2) ** .85, y = .06 + .48 * Math.sin(t * Math.PI / 2); return [Math.cos(a + .26) * r, Math.min(.54, y), Math.sin(a + .26) * r]; }), .007, 2)).flat(),
  { puff: Array.from({ length: 15 }, (_, i) => { const a = Math.PI * i / 14; return [-.42 * Math.cos(a), -(.32 + .34 * Math.sin(a) ** 1.3)]; }), depth: .045, slot: 0, rot: [-Math.PI / 2 + .2, 0, 0], at: [0, .1, 0] },
  tor(.43, .012, 0, .07, 0, 2, { rot: [0, 0, 0], tubSeg: 48 })]);
T('cowboy hat', 'clothes', .45, ['cowboy hat', 'stetson', 'sun hat', 'straw hat', 'sombrero'], [m('leather', '#a8703a'), m('leather', '#3a2414'), m('brushed', '#c8ced6')], [
  lathe(smooth([[0, .34], [.1, .37], [.18, .4], [.22, .36], [.24, .2], [.25, .06], [0, .06]], 2), 0, { seg: 40, scale: [1, 1, 1.15] }),
  sweep(Array.from({ length: 33 }, (_, i) => { const a = i / 32 * PI2; return [Math.cos(a) * .4, .05 + .1 * Math.cos(a) ** 2, Math.sin(a) * .42]; }), .15, 0, { flat: [1, .06], sides: 12, smooth: 2, normal: [0, 1, 0] }),
  tor(.25, .018, 0, .1, 0, 1, { tubSeg: 40, seg: 6, scale: [1, 1, 1.15] }), box(.04, .04, .02, .0, .1, .29, 2, { round: .006 })]);
T('wizard hat', 'clothes', .5, ['wizard hat', 'witch hat', 'witches hat', 'party hat', 'pointy hat'], [m('fabric', '#2a2a6a'), m('fabric', '#f2c43a'), m('brushed', '#e2b84b')], [
  sweep([[0, .05, 0], [0, .35, 0], [.02, .58, 0], [.08, .76, 0], [.2, .86, .02], [.32, .82, .04]], [.32, .24, .16, .1, .05, .012], 0, { sides: 28, smooth: 4 }),
  lathe(smooth([[0, .04], [.5, .03], [.56, .06], [.56, .04], [.5, 0], [0, 0]], 2), 0, { seg: 48 }), cylT(.305, .32, .08, 0, .09, 0, 1, { seg: 40 }), box(.08, .08, .02, 0, .09, .315, 2, { round: .01 }), box(.04, .04, .025, 0, .09, .32, 0, { round: .005 }),
  { puff: star(5, .06, .025), depth: .015, slot: 1, at: [0, .32, .245], rot: [-.25, 0, 0] }, { puff: star(5, .045, .018), depth: .015, slot: 1, at: [-.14, .46, .14], rot: [-.25, -.7, 0] }, { puff: star(5, .035, .014), depth: .015, slot: 1, at: [.1, .6, .1], rot: [-.3, .5, 0] },
  ext(crescent(.06, .05, .025), .015, .17, .42, .17, 1, { rot: [-.25, .7, 0], bevel: .003 })]);
T('boot', 'clothes', .3, ['boot', 'boots', 'wellington', 'wellies', 'cowboy boot'], [m('leather', '#4a2a14', { gloss: .4 }), m('rubber', '#1a1a1c'), m('fabric', '#c8a070'), m('brushed', '#c8a040')], [
  lathe(smooth([[0, .25], [.15, .25], [.155, .6], [.165, .86], [.17, .9], [.15, .92], [0, .92]], 2), 0, { seg: 32, at: [-.12, 0, 0], scale: [1, 1, .9] }),
  sbox(.5, .2, .3, .08, .17, 0, 0, { round: .1 }), sball(.15, .3, .15, 0, 0, { scale: [1.1, .8, 1] }), sball(.17, -.14, .2, 0, 0, { scale: [1, 1, .9] }),
  box(.62, .04, .3, .07, .035, 0, 1, { round: .02 }), box(.16, .1, .28, -.15, .05, 0, 1, { round: .02 }),
  ...[.35, .45, .55, .65, .75].flatMap(y => [-1, 1].map(s => ball(.012, .032, y, s * .05, 3, { seg: 6 }))), ...[.35, .45, .55, .65].flatMap(y => [-1, 1].map(s => cap([.035, y, s * .05], [.035, y + .1, -s * .05], .006, 2, { seg: 4 }))),
  ext([[-.03, 0], [.03, 0], [.03, .07], [-.03, .07]], .01, -.27, .86, 0, 0, { rot: [0, PI / 2, 0], bevel: .003 })], { blend: .04 });
T('shoe', 'clothes', .3, ['shoe', 'shoes', 'trainer', 'trainers', 'sneaker', 'sneakers', 'slipper', 'sandal'], [m('fabric', '#e8ecf0'), m('rubber', '#f4f4f4'), m('fabric', '#2a5ab8'), m('rubber', '#3a3c40'), m('fabric', '#f8f8f8')], [
  S(box(.9, .26, .34, .02, .22, 0, 0, { round: .13 })), S(box(.38, .3, .32, -.24, .36, 0, 0, { round: .12 })), sball(.17, .34, .2, 0, 0, { scale: [1.2, .8, 1] }),
  sweep([[-.5, .1, 0], [-.2, .09, 0], [.2, .09, 0], [.45, .1, 0], [.52, .14, 0]], [.16, .19, .19, .17, .1], 1, { flat: [1, .32], sides: 20, smooth: 3, normal: [0, 1, 0] }), box(.94, .03, .3, .0, .015, 0, 3, { round: .012 }),
  S(box(.3, .1, .18, -.02, .4, 0, 0, { round: .05, rot: [0, 0, .35] })), ...[0, 1, 2, 3, 4].map(i => box(.03, .015, .2, .14 - i * .055, .34 + i * .022, 0, 4, { round: .005, rot: [0, 0, .35] })),
  ...[-1, 1].map(s => ext([[-.36, .18], [-.1, .26], [.16, .2], [.2, .15], [-.08, .2], [-.34, .14]], .012, 0, 0, s * .168, 2, { bevel: .003 })), box(.06, .1, .06, -.46, .42, 0, 2, { round: .02 })], { blend: .04 });
T('sock', 'clothes', .3, ['sock', 'socks', 'stocking', 'christmas stocking'], [m('stripes', '#c8243a', { stripe: '#f4f4f4', angle: 2, count: 2 })], [{ puff: [[-.18, 1], [.18, 1], [.18, .3], [.45, .1], [.4, -.05], [0, -.05], [-.18, .1]], depth: .14, slot: 0, at: [0, .05, 0] }]);
T('glove', 'clothes', .25, ['wool glove', 'mitten', 'mittens', 'gauntlet'], [m('fabric', '#c8243a'), m('fabric', '#f4f2ea')], [
  sbox(.46, .44, .17, 0, .44, 0, 0, { round: .08 }), ...[[-.17, .28, .1], [-.06, .34, .04], [.06, .33, -.03], [.17, .25, -.1]].map(([x, l, t]) => scap([x, .62, 0], [x + Math.sin(t) * l, .62 + Math.cos(t) * l, 0], .065)),
  scap([.2, .38, 0], [.38, .58, .02], .07), lathe([[0, 0], [.27, 0], [.27, .24], [0, .24]], 1, { seg: 32, ribs: 18, rib: .06, ribSharp: 1, scale: [1, 1, .45] }), tor(.27, .02, 0, .24, 0, 1, { tubSeg: 32, seg: 6, scale: [1, 1, .45] })], { blend: .05 });
T('t-shirt', 'clothes', .6, ['t-shirt', 'tshirt', 'shirt', 'jumper', 'sweater', 'clothes'], [m('fabric', '#2a5ab8'), m('fabric', '#f4f2ea'), m('fabric', '#1d418a')], [
  { puff: [[-.3, 0], [.3, 0], [.3, .6], [.5, .5], [.6, .65], [.38, .9], [.12, .92], [0, .85], [-.12, .92], [-.38, .9], [-.6, .65], [-.5, .5], [-.3, .6]], depth: .08, slot: 0 },
  tor(.12, .018, 0, .89, .0, 2, { rot: [PI / 2 - .5, 0, 0], tubSeg: 32, seg: 6, arc: PI, scale: [1, .7, 1] }), ...[-1, 1].map(s => box(.24, .03, .07, s * .55, .575, 0, 2, { rot: [0, 0, s * .9], round: .01 })), box(.6, .025, .07, 0, .015, 0, 2, { round: .01 }),
  { puff: star(5, .12, .05), depth: .01, slot: 1, at: [0, .5, .038] }]);
T('trousers', 'clothes', .9, ['trousers', 'jeans', 'pants'], [m('fabric', '#2a4a7a'), m('brushed', '#c8a040'), m('fabric', '#e0902a')], [
  { puff: [[-.3, 0], [-.05, 0], [0, .62], [.05, 0], [.3, 0], [.25, .94], [-.25, .94]], depth: .1, slot: 0 }, box(.52, .07, .11, 0, .96, 0, 0, { round: .02 }),
  ...[-.2, -.08, .08, .2].map(x => box(.025, .08, .012, x, .96, .056, 0, { round: .004 })), ball(.014, 0, .96, .058, 1, { scale: [1, 1, .4], seg: 8 }), box(.006, .24, .006, .02, .8, .046, 2, { round: 0 }),
  ...[-1, 1].flatMap(s => [sweep([[s * .1, .92, .045], [s * .14, .82, .047], [s * .23, .78, .045]], .004, 2, { sides: 4, smooth: 2 }), box(.006, .9, .006, s * .27, .46, .04, 2, { round: 0, rot: [0, 0, s * .05] }), box(.25, .04, .105, s * .175, .02, 0, 0, { round: .01 })])]);
T('backpack', 'clothes', .45, ['backpack', 'rucksack', 'school bag', 'satchel'], [m('fabric', '#c8643a'), m('fabric', '#3a3a3e'), m('brushed', '#c8ced6'), m('fabric', '#2a5ab8')], [
  S(box(.62, .85, .3, 0, .45, 0, 0, { round: .14 })), S(box(.5, .35, .12, 0, .3, .17, 0, { round: .06 })), S(box(.12, .3, .12, -.33, .3, 0, 3, { round: .05 })), S(box(.12, .3, .12, .33, .3, 0, 3, { round: .05 })),
  tor(.1, .025, 0, .9, 0, 1, { rot: [0, 0, 0], arc: PI, scale: [1, 1, 1] }), ...[-1, 1].flatMap(s => [sweep([[s * .18, .84, -.15], [s * .2, .7, -.2], [s * .22, .4, -.2], [s * .26, .12, -.15]], .025, 1, { flat: [1, .35], sides: 10, smooth: 3, normal: [0, 0, 1] }), box(.05, .04, .02, s * .22, .3, -.21, 2, { round: .005 })]),
  sweep(Array.from({ length: 13 }, (_, i) => { const a = PI * i / 12; return [-.28 * Math.cos(a), .45 + .38 * Math.sin(a) ** .6, .15 + .02 * Math.sin(a)]; }), .008, 1, { sides: 5, smooth: 2 }), box(.42, .012, .01, 0, .46, .232, 1, { round: 0 }),
  ...[[.24, .78, .14], [-.18, .465, .235], [.16, .465, .235]].map(([x, y, z]) => box(.02, .05, .01, x, y - .02, z, 2, { round: .004 })), ext(star(5, .05, .02, 0, 0), .006, 0, .3, .232, 3, { bevel: .002 })], { blend: .03 });
T('glasses', 'clothes', .14, ['glasses', 'spectacles', 'sunglasses', 'goggles', 'shades'], [m('plastic', '#1a1a1c'), GLASS('#2a3440', .6)], [tor(.2, .025, -.24, .5, 0, 0, { rot: [Math.PI / 2, 0, 0] }), tor(.2, .025, .24, .5, 0, 0, { rot: [Math.PI / 2, 0, 0] }), cyl(.19, .01, -.24, .5, 0, 1, { rot: [Math.PI / 2, 0, 0] }), cyl(.19, .01, .24, .5, 0, 1, { rot: [Math.PI / 2, 0, 0] }), box(.1, .025, .02, 0, .55, 0), box(.02, .02, .8, -.44, .52, -.4), box(.02, .02, .8, .44, .52, -.4)], { view: 'xy' });
T('watch', 'clothes', .05, ['watch', 'wristwatch', 'wrist watch', 'smartwatch'], [m('brushed', '#c8ced6'), m('paint', '#f4f2ea'), m('leather', '#3a2414'), m('paint', '#1a1a1c'), m('paint', '#c8243a')], [
  cyl(.25, .1, 0, .5, .1, 0, { rot: [PI / 2, 0, 0], seg: 40 }), tor(.235, .02, 0, .5, .15, 0, { rot: [PI / 2, 0, 0], tubSeg: 40, seg: 8 }), cyl(.21, .02, 0, .5, .15, 1, { rot: [PI / 2, 0, 0], seg: 40 }),
  ...ring(12, (a, i) => box(i % 3 ? .012 : .02, i % 3 ? .03 : .05, .01, Math.cos(a) * .17, .5 + Math.sin(a) * .17, .162, 3, { rot: [0, 0, a - PI / 2], round: 0 })),
  box(.016, .13, .01, .03, .56, .168, 3, { rot: [0, 0, -.5], round: 0 }), box(.012, .17, .01, -.07, .47, .172, 3, { rot: [0, 0, -2.3], round: 0 }), box(.006, .19, .008, .06, .44, .176, 4, { rot: [0, 0, 2.6], round: 0 }), cyl(.02, .02, 0, .5, .176, 0, { rot: [PI / 2, 0, 0], seg: 12 }),
  cyl(.035, .06, .28, .5, .1, 0, { rot: [0, 0, PI / 2], seg: 12 }), ...[-1, 1].map(s => box(.22, .07, .08, 0, .5 + s * .24, .08, 0, { round: .02 })),
  tor(.42, .05, 0, .5, -.3, 2, { rot: [0, PI / 2, 0], scale: [1, 1, 1], tubSeg: 40, seg: 8 })]);
T('ring', 'clothes', .03, ['ring', 'rings', 'wedding ring', 'diamond ring', 'engagement ring'], [m('brushed', '#e2b84b'), m('crystal', '#e8f4ff', { glow: .4 })], [tor(.35, .07, 0, .42, 0, 0, { rot: [Math.PI / 2, 0, 0], tubSeg: 32 }), R({ ball: .14, at: [0, .86, 0], slot: 1, seg: 6 })]);
T('necklace', 'clothes', .25, ['necklace', 'pendant', 'locket', 'talisman', 'charm'], [m('brushed', '#e2b84b'), m('crystal', '#38a8f0', { glow: .6 })], [tor(.4, .02, 0, .6, 0, 0, { rot: [Math.PI / 2, 0, 0], tubSeg: 40, scale: [1, 1.2, 1] }), R({ ball: .12, at: [0, .12, 0], slot: 1, seg: 6, scale: [1, 1.3, .6] }), cyl(.15, .04, 0, .12, -.01, 0, { rot: [Math.PI / 2, 0, 0] })]);
T('mask', 'clothes', .25, ['mask', 'masks', 'masquerade mask', 'face mask', 'carnival mask'], [m('paint', '#c8243a', { gloss: .6 }), m('brushed', '#e2b84b'), m('fabric', '#2a2a6a'), m('crystal', '#3ad8a8', { glow: .4 })], [
  ext([[-.5, .1], [-.3, .3], [0, .2], [.3, .3], [.5, .1], [.3, -.15], [.05, -.05], [-.05, -.05], [-.3, -.15]], .06, 0, .5, 0, 0, { holes: [around(16, () => .1, -.22, .08), around(16, () => .1, .22, .08)] }),
  ext([[-.53, .1], [-.31, .33], [0, .23], [.31, .33], [.53, .1], [.31, -.18], [.05, -.08], [-.05, -.08], [-.31, -.18]], .03, 0, .5, -.025, 1, { bevel: .005 }),
  ...[-1, 1].map(s => tor(.105, .012, s * .22, .58, .03, 1, { rot: [PI / 2, 0, 0], tubSeg: 24, seg: 6 })), ...[[0, .66], [-.4, .62], [.4, .62], [0, .5]].map(([x, y]) => ball(.025, x, y, .035, 3, { scale: [1, 1, .5], seg: 10 })),
  ...[[.1, .5], [.3, .6], [.5, .45]].map(([t, h], i) => blade([[.42, .62, 0], [.48 + t * .2, .72 + h * .4, -.01], [.52 + t * .4, .82 + h * .8, -.02], [.54 + t * .6, .9 + h, -.02]], .07, i === 1 ? 2 : 1, { normal: [0, 0, 1], thin: .1 })), cap([.5, .42, -.02], [.62, .02, -.04], .015, 1)]);
T('crown jewel', 'clothes', .3, ['tiara', 'diadem'], [m('brushed', '#e2b84b'), m('crystal', '#e83a6a', { glow: .4 }), m('crystal', '#e8f0f8')], [
  tor(.4, .03, 0, .06, 0, 0, { tubSeg: 40, arc: Math.PI }),
  ...Array.from({ length: 9 }, (_, i) => { const a = -1.25 + 2.5 * i / 8, h = .55 + .45 * Math.cos(a * 1.25); return ext([[0, 0], [.07, .13 * h], [0, .3 * h], [-.07, .13 * h]], .018, .4 * Math.sin(a), .06, .4 * Math.cos(a), 0, { rot: [-.25, a, 0], bevel: .005 }); }),
  ...Array.from({ length: 9 }, (_, i) => { const a = -1.25 + 2.5 * i / 8, h = .55 + .45 * Math.cos(a * 1.25); return R({ ball: i === 4 ? .065 : .035, at: [.43 * Math.sin(a), .06 + .13 * h * .97, .43 * Math.cos(a)], slot: i === 4 ? 1 : 2, seg: 8 }); })]);
T('scarf', 'clothes', .8, ['scarf', 'ribbon'], [m('stripes', '#c8243a', { stripe: '#2a5ab8' }), m('fabric', '#2a5ab8')], [
  tor(.25, .08, 0, .85, 0, 0, { scale: [1, 1, .6], tubSeg: 40, seg: 12 }), tor(.24, .07, .02, .78, .02, 0, { scale: [1, 1, .6], rot: [.15, 0, .1], tubSeg: 40, seg: 12 }),
  sweep([[.1, .82, .14], [.12, .6, .16], [.1, .4, .15], [.13, .18, .14]], .08, 0, { flat: [1, .25], sides: 12, smooth: 3, normal: [0, 0, 1] }), sweep([[-.06, .82, .16], [-.1, .62, .18], [-.08, .44, .17]], .08, 0, { flat: [1, .25], sides: 12, smooth: 3, normal: [0, 0, 1] }),
  ...[-.06, -.03, 0, .03, .06].flatMap(dx => [cap([.13 + dx, .12, .14], [.13 + dx, .05, .14], .007, 1, { seg: 4 }), cap([-.08 + dx, .38, .17], [-.08 + dx, .31, .17], .007, 1, { seg: 4 })])]);

// ================================================================ small buildings and the street
T('tent', 'places', 2.5, ['tent', 'tents', 'camping tent', 'teepee', 'tipi', 'wigwam'], [m('tarp', '#3a7a4a'), m('fabric', '#2a2a2e'), m('brushed', '#c8ced6'), m('fabric', '#e8e0c8'), m('tarp', '#2a5a3a')], [
  ext([[-.5, 0], [.5, 0], [0, .6]], 1, 0, 0, 0, 0, { bevel: 0, rot: [0, PI / 2, 0] }), box(1.08, .008, 1.08, 0, .004, 0, 4, { round: 0 }),
  ext([[-.2, 0], [.2, 0], [0, .48]], .01, .505, 0, 0, 1, { rot: [0, PI / 2, 0], bevel: 0 }), ...[-1, 1].map(s => ext([[0, 0], [s * .2, 0], [0, .48]], .01, .51, 0, 0, 4, { rot: [0, PI / 2 + s * 1.1, 0], bevel: 0 })),
  ...[-1, 1].map(s => cap([s * .5, 0, 0], [s * .5, .66, 0], .012, 2)), cap([-.52, .6, 0], [.52, .6, 0], .008, 3),
  ...[-1, 1].flatMap(s => [cap([s * .52, .63, 0], [s * .82, 0, 0], .004, 3), cone(.012, .06, s * .82, 0, 0, 2, { seg: 6, rot: [0, 0, PI] }),
    ...[-.3, .3].flatMap(x => [cap([x, .3, s * .25], [x, 0, s * .62], .004, 3), cone(.012, .06, x, 0, s * .62, 2, { seg: 6, rot: [0, 0, PI] }), box(.03, .03, .01, x, .3, s * .253, 3, { rot: [s * -.88, 0, 0], round: 0 })])]),
  ...[-.25, 0, .25].map(x => box(.008, .005, .78, x, .3, 0, 4, { round: 0, scale: [1, 1, 1] }))], { tile: .12 });
T('igloo', 'places', 3, ['igloo', 'igloos', 'snow house', 'dome'], [m('snow', '#eef4f8'), m('snow', '#b8cad8'), m('plastic', '#1a2430')], [
  S(ball(.5, 0, 0, 0, 0, { seg: 28 })), S(box(1.2, .6, 1.2, 0, -.3, 0, 0, { cut: true })), S(cyl(.18, .35, .5, .12, 0, 0, { rot: [0, 0, PI / 2] })), S(cyl(.13, .5, .55, .1, 0, 0, { rot: [0, 0, PI / 2], cut: true })),
  ...[1, 2, 3, 4, 5].map(k => { const f = k * PI / 12; return tor(.503 * Math.cos(f), .005, 0, .503 * Math.sin(f), 0, 1, { tubSeg: 40, seg: 4 }); }),
  ...[0, 1, 2, 3, 4].flatMap(k => { const f0 = k * PI / 12, f1 = (k + 1) * PI / 12, n = Math.max(3, Math.round(12 * Math.cos(f0))); return Array.from({ length: n }, (_, j) => { const a = (j + (k % 2) * .5) / n * PI2; return [Math.cos(f0), Math.sin(f0), Math.cos(f1), Math.sin(f1), a]; }).filter(([, , , , a]) => Math.cos(a) < .9 || k > 1).map(([c0, s0, c1, s1, a]) => cap([.503 * c0 * Math.cos(a), .503 * s0 + .006, .503 * c0 * Math.sin(a)], [.503 * c1 * Math.cos(a), .503 * s1 - .006, .503 * c1 * Math.sin(a)], .005, 1, { seg: 4 })); }),
  ...[.42, .58].map(x => tor(.183, .005, x, .12, 0, 1, { rot: [0, 0, PI / 2], tubSeg: 24, seg: 4 })), cyl(.13, .01, .66, .1, 0, 2, { rot: [0, 0, PI / 2], seg: 20 })], { blend: .02 });
T('lighthouse', 'places', 15, ['lighthouse', 'light house', 'beacon'], [m('stripes', '#f4f4f4', { stripe: '#c8243a', angle: 2, count: 1 }), m('crystal', '#fff4c0', { glow: 2 }), m('paint', '#2a2c30'), m('stone', '#7a7670'), GLASS('#d8e8f0', .4)], [
  lathe([[0, .06], [.17, .06], [.11, .78], [0, .78]], 0, { seg: 28 }), cylT(.2, .24, .06, 0, .03, 0, 3, { seg: 24 }), ...ring(7, (a, i) => sball(.06 + (i % 3) * .02, Math.cos(a) * .25, .02, Math.sin(a) * .25, 3, { scale: [1, .6, 1] })),
  cyl(.15, .02, 0, .785, 0, 2, { seg: 28 }), ...ring(16, a => cap([Math.cos(a) * .14, .795, Math.sin(a) * .14], [Math.cos(a) * .14, .83, Math.sin(a) * .14], .004, 2, { seg: 4 })), tor(.14, .005, 0, .83, 0, 2, { tubSeg: 32, seg: 4 }),
  cyl(.085, .11, 0, .85, 0, 4, { seg: 16 }), ball(.05, 0, .85, 0, 1, { seg: 14 }), ...ring(8, a => cap([Math.cos(a) * .086, .795, Math.sin(a) * .086], [Math.cos(a) * .086, .905, Math.sin(a) * .086], .004, 2, { seg: 4 })),
  lathe(smooth([[0, .9], [.1, .9], [.09, .93], [.05, .96], [0, .97]], 2), 2, { seg: 20 }), ball(.015, 0, .98, 0, 2, { seg: 8 }),
  box(.05, .08, .02, 0, .1, .165, 2, { round: 0 }), ...[.3, .5, .66].map((y, i) => box(.025, .04, .02, 0, y, .17 - y * .085 + .005, 2, { round: 0, rot: [-.083, 0, 0] }))]);
T('windmill', 'places', 12, ['windmill', 'wind mill', 'wind turbine', 'mill'], [m('brick', '#c8b8a0'), m('wood', '#8a5a32'), m('fabric', '#f2ead8'), m('thatch', '#9a7a4a'), m('paint', '#2a2420')], [
  lathe([[0, 0], [.22, 0], [.15, .7], [0, .7]], 0, { seg: 8 }), lathe(smooth([[0, .68], [.17, .68], [.17, .72], [.15, .8], [.1, .87], [0, .9]], 2), 3, { seg: 16, scale: [1, 1, 1.2] }),
  cyl(.27, .015, 0, .3, 0, 1, { seg: 24 }), ...ring(16, a => cap([Math.cos(a) * .26, .3, Math.sin(a) * .26], [Math.cos(a) * .26, .36, Math.sin(a) * .26], .005, 1, { seg: 4 })), tor(.26, .006, 0, .36, 0, 1, { tubSeg: 32, seg: 4 }),
  box(.08, .14, .02, 0, .07, .215, 4, { round: 0, rot: [-.1, 0, 0] }), ...[[.45, 0], [.55, 2.4], [.2, 3.9]].map(([y, a]) => box(.04, .05, .02, Math.sin(a) * (.21 - y * .09), y, Math.cos(a) * (.21 - y * .09), 4, { round: 0, rot: [0, a, 0] })),
  ...part('blades', [cyl(.035, .08, 0, .74, .16, 1, { rot: [PI / 2, 0, 0], seg: 12 }), ...ring(4, (a, i) => {
    const r = a + .3, sail = [ext([[-.012, 0], [.012, 0], [.012, .47], [-.012, .47]], .02, 0, .74, .2, 1, { rot: [0, 0, r], bevel: .003 }),
      ext([[.015, .1], [.13, .1], [.13, .45], [.015, .45]], .012, 0, .74, .2, 1, { rot: [0, 0, r], bevel: 0, holes: [0, 1].flatMap(c => [0, 1, 2, 3, 4].map(k => { const x0 = .022 + c * .055, y0 = .107 + k * .068; return [[x0, y0], [x0 + .048, y0], [x0 + .048, y0 + .061], [x0, y0 + .061]]; })) })];
    return i % 2 ? sail : [...sail, ext([[.018, .11], [.127, .11], [.127, .44], [.018, .44]], .006, 0, .74, .19, 2, { rot: [0, 0, r], bevel: 0 })]; }).flat()])]);
T('pyramid', 'places', 30, ['pyramid', 'pyramids', 'ziggurat'], [m('sand', '#d8b878'), m('brushed', '#e2b84b'), m('paint', '#2a2018')], [
  ...Array.from({ length: 14 }, (_, k) => { const w = 1 - k * .068; return box(w, .044, w, 0, .022 + k * .042, 0, 0, { round: 0 }); }), cone(.05, .04, 0, .588, 0, 1, { seg: 4, rot: [0, PI / 4, 0] }),
  box(.06, .06, .06, 0, .23, .25, 2, { round: 0, rot: [-.9, 0, 0] })]);
T('bridge', 'places', 10, ['bridge', 'footbridge', 'arch bridge', 'viaduct'], [m('stone', '#9a948a'), m('wood', '#8a5a32')], [ext([[-.5, 0], [-.35, 0], [-.2, .15], [0, .2], [.2, .15], [.35, 0], [.5, 0], [.5, .26], [-.5, .26]], .25, 0, 0, 0, 0, { holes: [[[-.3, 0], [.3, 0], [.15, .13], [0, .16], [-.15, .13]].map(([x, y]) => [x, y + .002])] }), ...[-.11, .11].map(z => box(1, .05, .02, 0, .32, z, 1)), ...Array.from({ length: 6 }, (_, i) => box(.02, .08, .02, -.45 + i * .18, .29, .11, 1))]);
T('fountain', 'places', 3, ['fountain', 'water fountain', 'birdbath', 'bird bath'], [m('stone', '#b8b4aa'), m('crystal', '#7ac8f0', { glow: .3 }), m('stone', '#8a867e')], [
  lathe([[0, 0], [.52, 0], [.52, .04], [.5, .06], [.5, .15], [.53, .17], [.53, .19], [.45, .19], [.45, .05], [0, .05]], 0, { seg: 48 }), cyl(.45, .08, 0, .1, 0, 1, { seg: 40 }),
  lathe(smooth([[0, .14], [.1, .14], [.08, .18], [.05, .25], [.07, .32], [.05, .38], [.06, .46], [.04, .5], [0, .5]], 2), 2, { seg: 20 }),
  lathe(smooth([[0, .46], [.06, .47], [.2, .52], [.28, .57], [.28, .6], [.25, .6], [.18, .56], [0, .54]], 2), 0, { seg: 36, ribs: 12, rib: .04 }), cyl(.25, .02, 0, .575, 0, 1, { seg: 32 }),
  lathe(smooth([[0, .57], [.04, .58], [.03, .64], [.05, .68], [.02, .72], [0, .73]], 2), 2, { seg: 16 }), cylT(.006, .015, .12, 0, .78, 0, 1, { seg: 8 }),
  ...ring(8, a => sweep([[Math.cos(a) * .01, .82, Math.sin(a) * .01], [Math.cos(a) * .09, .8, Math.sin(a) * .09], [Math.cos(a) * .16, .7, Math.sin(a) * .16], [Math.cos(a) * .2, .6, Math.sin(a) * .2]], .006, 1, { sides: 5, smooth: 3 })),
  ...ring(12, a => sweep([[Math.cos(a) * .28, .59, Math.sin(a) * .28], [Math.cos(a) * .32, .45, Math.sin(a) * .32], [Math.cos(a) * .34, .2, Math.sin(a) * .34], [Math.cos(a) * .35, .14, Math.sin(a) * .35]], .006, 1, { sides: 5, smooth: 3 }))]);
T('statue', 'places', 2.5, ['statue', 'sculpture', 'monument', 'bust'], [m('marble', '#e8e4dc'), m('brushed', '#a87a3a')], [
  box(.44, .05, .44, 0, .025, 0, 0, { round: .01 }), box(.36, .22, .36, 0, .16, 0, 0, { round: .01 }), box(.42, .04, .42, 0, .29, 0, 0, { round: .01 }), box(.2, .08, .01, 0, .16, .182, 1, { round: .005 }),
  lathe(smooth([[0, .31], [.15, .31], [.14, .42], [.12, .54], [.1, .62], [.09, .66], [0, .67]], 2), 0, { seg: 32, ribs: 9, rib: .1, ribSharp: 1 }),
  sball(.1, 0, .72, 0, 0, { scale: [1.05, 1.1, .7] }), scap([0, .79, 0], [0, .83, 0], .035), sball(.068, 0, .885, .005), sball(.04, 0, .91, -.06), sball(.02, 0, .88, .07, 0, { scale: [.6, 1, 1] }),
  scap([.1, .78, 0], [.16, .9, .02], .03), scap([.16, .9, .02], [.18, 1.02, .04], .025), scap([-.1, .78, 0], [-.13, .66, .04], .03), scap([-.13, .66, .04], [-.08, .58, .1], .025),
  tor(.05, .01, .18, 1.07, .04, 0, { rot: [PI / 2, 0, 0], tubSeg: 24, seg: 6 }), ...ring(8, a => ball(.012, .18 + Math.cos(a) * .05, 1.07 + Math.sin(a) * .05, .05, 0, { scale: [1.6, .8, .8], seg: 6 })),
  box(.12, .16, .02, -.07, .6, .11, 0, { round: .005, rot: [.2, .3, 0] }), sball(.08, -.06, .74, -.02, 0, { scale: [1.2, .5, .8] })], { blend: .03 });
T('mailbox', 'places', 1.2, ['mailbox', 'postbox', 'post box', 'letterbox', 'pillar box'], [m('paint', '#c8243a', { gloss: .6 }), m('plastic', '#1a1a1c'), m('paint', '#f4f2ea'), m('brushed', '#e2b84b')], [
  cyl(.18, .66, 0, .37, 0, 0, { seg: 32 }), lathe(smooth([[0, .86], [.1, .85], [.17, .8], [.21, .76], [.21, .73], [.19, .72], [.19, .7], [0, .7]], 2), 0, { seg: 32 }), cylT(.2, .22, .06, 0, .03, 0, 1, { seg: 32 }), cyl(.19, .02, 0, .07, 0, 0, { seg: 32 }),
  box(.15, .025, .02, 0, .6, .178, 1, { round: 0 }), box(.18, .02, .04, 0, .62, .18, 0, { round: .005 }), box(.1, .07, .01, 0, .5, .182, 2, { round: .003 }), ...[.49, .51].map(y => box(.07, .004, .004, 0, y, .188, 1, { round: 0 })),
  box(.2, .3, .01, 0, .28, .175, 0, { round: .005 }), box(.012, .05, .02, .07, .28, .185, 3, { round: 0 }), ext(star(5, .025, .011, 0, 0), .006, 0, .68, .19, 3, { bevel: .001 }), ball(.02, 0, .865, 0, 0, { seg: 10 })]);
T('phone box', 'places', 2.5, ['phone box', 'telephone box', 'phone booth', 'telephone booth', 'police box'], [m('paint', '#c8243a', { gloss: .5 }), GLASS('#d8e8f0', .5), m('paint', '#f4f2ea'), m('plastic', '#1a1a1c')], [
  box(.4, .03, .4, 0, .015, 0, 0, { round: .005 }), box(.36, .84, .36, 0, .45, 0, 0, { round: .005 }), ...[-1, 1].flatMap(a => [-1, 1].map(b => box(.04, .86, .04, a * .18, .45, b * .18, 0, { round: .005 }))),
  ...[0, 1, 2, 3].flatMap(f => { const r = f * PI / 2, c = Math.cos(r), s = Math.sin(r), P = (x, y, d) => [x * c + d * s, y, -x * s + d * c];
    return [...[-1, 0, 1].flatMap(i => [0, 1, 2, 3, 4].map(k => { const [x, y, z] = P(i * .085, .22 + k * .1, .182); return box(.07, .085, .01, x, y, z, 1, { round: 0, rot: [0, r, 0] }); })),
      (() => { const [x, y, z] = P(0, .78, .19); return box(.28, .06, .01, x, y, z, 2, { round: 0, rot: [0, r, 0] }); })(), ...[-.06, 0, .06].map(dx => { const [x, y, z] = P(dx, .78, .196); return box(.04, .012, .004, x, y, z, 3, { round: 0, rot: [0, r, 0] }); })]; }),
  ext([[-.2, 0], [.2, 0], [.2, .03], [.14, .07], [0, .09], [-.14, .07], [-.2, .03]], .4, 0, .87, 0, 0, { bevel: .005 }), ext([[-.2, 0], [.2, 0], [.2, .03], [.14, .07], [0, .09], [-.14, .07], [-.2, .03]], .4, 0, .87, 0, 0, { bevel: .005, rot: [0, PI / 2, 0] }),
  box(.01, .06, .02, .14, .45, .19, 3, { round: 0 })]);
T('traffic light', 'places', 3, ['traffic light', 'traffic lights', 'stop light', 'signal'], [m('paint', '#1e2024'), m('crystal', '#f0242a', { glow: 1.6 }), m('crystal', '#f2c43a', { glow: .3 }), m('crystal', '#2ad84a', { glow: .3 }), m('paint', '#f4f2ea'), m('paint', '#e8b820')], [
  lathe([[0, 0], [.05, 0], [.05, .02], [.03, .04], [.025, .06], [.025, .66], [0, .66]], 0, { seg: 16 }), box(.13, .33, .11, 0, .85, 0, 0, { round: .02 }), box(.17, .37, .01, 0, .85, -.05, 4, { round: .005 }), box(.15, .35, .012, 0, .85, -.045, 0, { round: .005 }),
  ...[[.95, 1], [.85, 2], [.75, 3]].flatMap(([y, s]) => [ball(.038, 0, y, .05, s, { scale: [1, 1, .4], seg: 16 }), ext([...arcXY(8, .052, 0, -PI / 2, PI / 2).map(([x, yy]) => [x, -yy]), ...arcXY(8, .044, 0, -PI / 2, PI / 2).reverse().map(([x, yy]) => [x, -yy])], .05, 0, y, .08, 0, { bevel: 0 })]),
  box(.06, .09, .05, 0, .4, .04, 5, { round: .01 }), cyl(.012, .01, 0, .41, .068, 0, { rot: [PI / 2, 0, 0], seg: 10 })]);
T('fire hydrant', 'places', .8, ['fire hydrant', 'hydrant', 'fireplug'], [m('paint', '#c8243a', { gloss: .5 }), m('brushed', '#c8ced6'), m('paint', '#e8e0d0')], [
  lathe([[0, 0], [.27, 0], [.27, .06], [.22, .08], [.2, .1], [.2, .62], [.24, .64], [.24, .69], [.21, .71], [.2, .78], [.15, .87], [.07, .93], [0, .94]], 0, { seg: 32 }),
  ...ring(8, a => ball(.016, Math.cos(a) * .25, .67, Math.sin(a) * .25, 1, { seg: 6 })), ...ring(8, a => ball(.016, Math.cos(a) * .25, .065, Math.sin(a) * .25, 1, { seg: 6 })), cyl(.05, .06, 0, .97, 0, 0, { seg: 5 }),
  ...[-1, 1].flatMap(s => [cyl(.07, .1, s * .24, .48, 0, 0, { rot: [0, 0, PI / 2], seg: 16 }), cyl(.08, .03, s * .3, .48, 0, 0, { rot: [0, 0, PI / 2], seg: 16 }), cyl(.035, .03, s * .33, .48, 0, 0, { rot: [0, 0, PI / 2], seg: 5 }), tor(.03, .006, s * .26, .4, .05, 1, { tubSeg: 10, seg: 4, rot: [0, 0, PI / 2] })]),
  cyl(.1, .1, 0, .45, .22, 0, { rot: [PI / 2, 0, 0], seg: 20 }), cyl(.11, .035, 0, .45, .28, 0, { rot: [PI / 2, 0, 0], seg: 20 }), cyl(.04, .03, 0, .45, .31, 0, { rot: [PI / 2, 0, 0], seg: 5 }), tor(.2, .012, 0, .3, 0, 2, { tubSeg: 32, seg: 6 })]);
T('swing', 'places', 2.5, ['swing', 'swings', 'swing set', 'playground'], [m('paint', '#2a6ab8'), m('gunmetal', '#5a6068'), m('rubber', '#1a1a1c'), m('paint', '#e8b820')], [
  cyl(.03, 1.12, 0, .95, 0, 0, { rot: [0, 0, PI / 2], seg: 16 }), ...[-1, 1].flatMap(s => [ball(.04, s * .55, .95, 0, 3, { seg: 12 }), cap([s * .5, .95, 0], [s * .54, 0, .32], .025), cap([s * .5, .95, 0], [s * .54, 0, -.32], .025), cap([s * .53, .3, .21], [s * .53, .3, -.21], .015, 3), ...[.32, -.32].map(z => cyl(.04, .02, s * .54, .01, z, 1, { seg: 12 }))]),
  ...[-.2, .2].flatMap(x => [...[-1, 1].flatMap(s => [tor(.015, .006, x + s * .08, .93, 0, 1, { rot: [PI / 2, 0, 0], tubSeg: 10, seg: 4 }), ...Array.from({ length: 13 }, (_, i) => tor(.012, .003, x + s * .08, .9 - i * .045, 0, 1, { rot: i % 2 ? [0, PI / 2, PI / 2] : [0, 0, PI / 2], scale: [1.6, 1, 1], tubSeg: 8, seg: 4 }))]),
    sweep([[x - .1, .34, 0], [x - .05, .31, 0], [x + .05, .31, 0], [x + .1, .34, 0]], .055, 2, { flat: [1, .15], sides: 12, smooth: 3, normal: [0, 1, 0] })])]);
T('slide', 'places', 2.5, ['slide', 'playground slide', 'water slide'], [m('plastic', '#e8743a', { gloss: .6 }), m('paint', '#2a6ab8'), m('brushed', '#c8ced6')], [
  sweep([[-.28, .66, 0], [-.1, .56, 0], [.15, .3, 0], [.38, .08, 0], [.52, .05, 0], [.58, .05, 0]], .12, 0, { flat: [1, .08], sides: 16, smooth: 4, normal: [0, 1, 0] }),
  ...[-1, 1].map(s => sweep([[-.28, .7, s * .12], [-.1, .6, s * .12], [.15, .34, s * .12], [.38, .12, s * .12], [.52, .09, s * .12], [.58, .09, s * .12]], .012, 0, { sides: 8, smooth: 4 })),
  ...[-1, 1].flatMap(s => [cap([-.3, .66, s * .14], [-.3, 0, s * .14], .022, 1), cap([-.56, .66, s * .14], [-.62, 0, s * .14], .022, 1), cap([-.3, .66, s * .14], [-.3, .9, s * .14], .018, 1), cap([-.56, .66, s * .14], [-.56, .9, s * .14], .018, 1), cap([-.3, .9, s * .14], [-.56, .9, s * .14], .016, 1), cap([-.43, .9, s * .14], [-.43, .66, s * .14], .01, 1), cap([.45, .0, s * .12], [.45, .1, s * .12], .02, 1)]),
  box(.3, .03, .3, -.43, .66, 0, 1, { round: .005 }), ...[.12, .26, .4, .54].map(y => box(.04, .015, .26, -.58 - y * .03 + .045, y, 0, 2, { round: 0 })), ...[-1, 1].map(s => cap([-.62, 0, s * .14], [-.56, .66, s * .14], .018, 1)), cap([.15, .3, -.14], [.15, 0, -.14], .02, 1), cap([.15, .3, .14], [.15, 0, .14], .02, 1)]);
T('doghouse', 'places', 1.2, ['doghouse', 'dog house', 'kennel', 'hutch', 'birdhouse', 'bird house'], [m('planks', '#c8945a'), m('paint', '#c8243a'), m('paint', '#1a1a1c'), m('wood', '#e8d8b8'), m('brushed', '#c8ced6')], [
  box(.7, .5, .7, 0, .25, 0, 0, { round: .01 }), ext([[-.38, 0], [.38, 0], [0, .32]], .72, 0, .5, 0, 0, { bevel: 0 }),
  ...[-1, 1].flatMap(s => [0, 1, 2, 3].map(k => { const t = (k + .35) / 4; return box(.13, .015, .8, s * (.4 - t * .4), .5 + t * .335 + .012, 0, 1, { round: .003, seg: 1, rot: [0, 0, -s * .7] }); })),
  box(.04, .04, .84, 0, .85, 0, 1, { round: .01 }), ext([[-.12, 0], [.12, 0], ...Array.from({ length: 11 }, (_, i) => [.12 * Math.cos(i * PI / 10), .18 + .12 * Math.sin(i * PI / 10)])], .02, 0, 0, .353, 2, { bevel: 0 }),
  ...[-1, 1].flatMap(a => [-1, 1].map(b => box(.04, .5, .04, a * .34, .25, b * .34, 3, { round: .005 }))), box(.18, .05, .01, 0, .42, .356, 3, { round: .005 }),
  lathe([[0, 0], [.08, 0], [.1, .05], [.09, .05], [.07, .015], [0, .015]], 4, { seg: 20, at: [.28, 0, .5] })]);
T('arch', 'places', 4, ['archway', 'gateway', 'torii'], [m('stone', '#a8a49a'), m('stone', '#8a867e')], [
  ...[-1, 1].flatMap(s => [box(.24, .06, .32, s * .38, .03, 0, 1, { round: .01 }), ...[0, 1, 2, 3].map(k => box(.18 - (k % 2) * .01, .12, .26, s * .38, .12 + k * .125, 0, 0, { round: .01 })), box(.24, .05, .32, s * .38, .62, 0, 1, { round: .01 })]),
  ...Array.from({ length: 9 }, (_, i) => { const a0 = PI - i * PI / 9 - .008, a1 = PI - (i + 1) * PI / 9 + .008, R0 = .29, R1 = i === 4 ? .5 : .45, c0 = Math.cos(a0), s0 = Math.sin(a0), c1 = Math.cos(a1), s1 = Math.sin(a1); return ext([[R0 * c0, R0 * s0], [R1 * c0, R1 * s0], [R1 * c1, R1 * s1], [R0 * c1, R0 * s1]], i === 4 ? .3 : .26, 0, .645, 0, i === 4 ? 1 : 0, { bevel: .01 }); }),
  ...[-1, 1].map(s => ext([[s * .5, .645], [s * .5, 1.04], [0, 1.04], ...Array.from({ length: 9 }, (_, i) => [s * .452 * Math.cos(PI / 2 - i * PI / 16), .645 + .452 * Math.sin(PI / 2 - i * PI / 16)])], .24, 0, 0, 0, 0, { bevel: .008 })), box(1.06, .06, .32, 0, 1.07, 0, 1, { round: .01 }), box(.96, .04, .28, 0, 1.12, 0, 0, { round: .01 })]);
T('flag', 'places', 3, ['flag', 'flags', 'banner', 'pennant', 'flagpole'], [m('fabric', '#c8243a'), m('brushed', '#c8ced6'), m('brushed', '#e2b84b'), m('fabric', '#f4f2ea')], [
  lathe([[0, 0], [.04, 0], [.04, .02], [.02, .04], [.012, .06], [.012, 1], [0, 1]], 1, { seg: 12 }), ball(.025, 0, 1.015, 0, 2, { seg: 12 }),
  sweep([[.01, .83, 0], [.13, .83, .035], [.26, .83, -.02], [.38, .83, .03], [.5, .83, -.01]], .15, 0, { flat: [1, .05], sides: 12, smooth: 4, normal: [0, 0, 1] }),
  cap([.016, .98, 0], [.016, .3, 0], .003, 3), box(.012, .04, .012, .02, .3, 0, 1, { round: 0 })]);
T('pirate flag', 'places', 2.5, ['pirate flag', 'jolly roger', 'skull flag', 'black flag'], [m('brushed', '#c8ced6'), m('fabric', '#18181c'), m('plastic', '#d8d0c0'), m('plastic', '#f2eee4')], [
  cyl(.012, 1, 0, .5, 0, 0), ball(.025, 0, 1.01, 0, 0), { puff: [[0, 0], [.45, .02], [.5, .15], [.45, .3], [0, .3]], depth: .02, slot: 1, at: [.01, .68, 0] },
  ball(.05, .25, .87, .012, 3, { scale: [1, 1, .3] }), ball(.05, .25, .87, -.012, 3, { scale: [1, 1, .3] }),
  ...[.012, -.012].flatMap(z => [cap([.17, .74, z], [.33, .82, z], .012, 3), cap([.17, .82, z], [.33, .74, z], .012, 3)])]);
T('pirate ship', 'places', 22, ['pirate ship', 'pirate ships', 'galleon', 'galleons', 'sailing ship', 'tall ship', 'pirate boat', 'buccaneer ship'], [m('planks', '#6b4426'), m('fabric', '#ece2c8'), m('plastic', '#18181c'), m('plastic', '#f2eee4')], [
  ext([[-.5, .34], [-.45, .1], [-.32, 0], [.3, 0], [.44, .1], [.52, .28], [.4, .27], [-.28, .25], [-.5, .4]], .26, 0, 0, 0, 0, { bevel: .02 }),
  box(.16, .12, .24, -.38, .44, 0), box(.5, .02, .22, 0, .25, 0), cap([.5, .28, 0], [.66, .36, 0], .01),
  ...[[-.2, .78], [.12, .86]].flatMap(([x, h]) => [cyl(.012, h, x, .25 + h / 2, 0), box(.02, .2 * h / .8, .3 * h / .8, x + .015, .25 + h * .38, 0, 1, { round: .004 }), box(.02, .16 * h / .8, .24 * h / .8, x + .015, .25 + h * .7, 0, 1, { round: .004 }), cylT(.035, .025, .03, x, .25 + h * .86, 0)]),
  box(.12, .07, .004, .19, 1.06, 0, 2, { round: .001 }), ball(.012, .19, 1.07, .004, 3), ball(.012, .19, 1.07, -.004, 3), ...[.004, -.004].flatMap(z => [cap([.16, 1.04, z], [.22, 1.05, z], .004, 3), cap([.16, 1.05, z], [.22, 1.04, z], .004, 3)]),
  ...[-.24, -.08, .08, .24].flatMap(x => [cyl(.012, .06, x, .16, .14, 2, { rot: [Math.PI / 2, 0, 0] }), cyl(.012, .06, x, .16, -.14, 2, { rot: [Math.PI / 2, 0, 0] })])]);
T('signpost', 'places', 2, ['signpost', 'sign post', 'direction sign', 'finger post', 'stop sign'], [m('wood', '#8a5a32'), m('paint', '#f2ead8'), m('paint', '#2a2420'), m('dirt', '#6a4a30')], [
  box(.06, .96, .06, 0, .48, 0, 0, { round: .006 }), cone(.06, .06, 0, .96, 0, 0, { seg: 4, rot: [0, PI / 4, 0] }), sball(.14, 0, 0, 0, 3, { scale: [1, .35, 1] }),
  ...[[.82, 0], [.68, 2.8], [.54, -.7]].flatMap(([y, r]) => { const c = Math.cos(r), s = Math.sin(r), P = (x, z) => [x * c + z * s, y, -x * s + z * c];
    return [ext([[0, -.06], [.36, -.06], [.43, 0], [.36, .06], [0, .06]], .025, 0, y, 0, 1, { rot: [0, r, 0], bevel: .006 }), ...[.08, .13, .18, .23, .28].map((x, i) => { const [a, , b] = P(x, .014); return box(.035, .05 - (i % 2) * .012, .004, a, y, b, 2, { round: 0, rot: [0, r, 0] }); })]; })]);
// (a picnic table: the top and both benches on two A-frames, all of wood; each board's edge planed in one cut, not
// rounded in two: 108 triangles a board, not 300)
T('bench seat', 'places', 1.8, ['picnic table', 'picnic tables', 'picnic bench', 'garden table'], [m('planks', '#b08050'), m('planks', '#7a5230')], [
  ...[-.24, -.08, .08, .24].map(z => box(1, .04, .15, 0, .72, z, 0, { seg: 1 })), ...[-1, 1].flatMap(s => [.5, .62].map(z => box(1, .04, .11, 0, .44, s * z, 0, { seg: 1 }))),
  ...[-.38, .38].flatMap(x => [box(.05, .82, .08, x, .36, .3, 1, { rot: [-.51, 0, 0], seg: 1 }), box(.05, .82, .08, x, .36, -.3, 1, { rot: [.51, 0, 0], seg: 1 }), box(.05, .06, 1.34, x, .39, 0, 1, { seg: 1 })])]);
T('well bucket', 'places', 2, ['wishing well', 'water well'], [m('stone', '#8a8680'), m('wood', '#7a4e2a'), m('thatch', '#9a7a4a'), m('stone', '#a8a49a'), m('crystal', '#3a7ab0', { glow: .2 }), m('fabric', '#c8a870'), m('gunmetal', '#3a3c40')], [
  lathe([[.3, 0], [.45, 0], [.45, .4], [.3, .4]], 0, { seg: 24 }), cyl(.3, .01, 0, .3, 0, 4, { seg: 24 }), ...[0, 1, 2].flatMap(k => ring(12, a => box(.2, .12, .17, Math.cos(a + k * .26) * .38, .07 + k * .13, Math.sin(a + k * .26) * .38, 3, { rot: [0, -a - k * .26, 0], round: .02, seg: 1 }))),
  ...ring(14, a => box(.21, .05, .17, Math.cos(a) * .38, .43, Math.sin(a) * .38, 0, { rot: [0, -a, 0], round: .01, seg: 1 })),
  box(.06, .62, .06, -.42, .71, 0, 1, { round: .005 }), box(.06, .62, .06, .42, .71, 0, 1, { round: .005 }), cyl(.035, .96, 0, .85, 0, 1, { rot: [0, 0, PI / 2], seg: 12 }), ...[-.12, -.06, 0, .06, .12].map(x => tor(.042, .012, x, .85, 0, 5, { rot: [0, 0, PI / 2], tubSeg: 14, seg: 6 })),
  box(.03, .12, .03, .51, .79, 0, 1, { round: 0 }), cap([.51, .73, 0], [.51, .73, .1], .012, 1),
  cap([0, .81, 0], [0, .55, 0], .006, 5), lathe([[0, .38], [.07, .38], [.08, .48], [0, .48]], 1, { seg: 16, at: [0, .0, 0] }), ...[.4, .46].map(y => tor(.077, .005, 0, y, 0, 6, { tubSeg: 18, seg: 4 })), tor(.05, .004, 0, .5, 0, 6, { rot: [PI / 2, 0, 0], arc: PI, tubSeg: 12, seg: 4 }),
  ext([[-.58, 0], [.58, 0], [0, .32]], .66, 0, .98, 0, 2, { bevel: 0 }), ...[-1, 1].flatMap(s => [0, 1, 2].map(k => { const t = (k + .3) / 3; return box(.16, .02, .7, s * (.56 - t * .56), .98 + t * .32 + .01, 0, 2, { round: .005, seg: 1, rot: [0, 0, -s * .5] }); }))]);

// ================================================================ space and science fiction
T('ufo', 'space', 4, ['ufo', 'flying saucer', 'space ship', 'alien ship'], [m('brushed', '#b8c0c8'), m('crystal', '#7ad8f0', { glow: .6 }), m('crystal', '#f2f03a', { glow: 1.6 }), m('gunmetal', '#4a5058'), m('crystal', '#7af0a0', { glow: 1.2 })], [
  lathe(smooth([[0, .28], [.18, .29], [.32, .33], [.46, .4], [.5, .43], [.46, .46], [.32, .51], [.2, .54], [0, .55]], 2), 0, { seg: 48 }), tor(.49, .012, 0, .43, 0, 3, { tubSeg: 64, seg: 6 }),
  ...ring(24, a => box(.004, .05, .012, Math.cos(a) * .36, .5, Math.sin(a) * .36, 3, { rot: [0, -a, .5], round: 0 })).map(b => ({ ...b, rot: [0, -Math.atan2(b.at[2], b.at[0]), 0] })), tor(.3, .008, 0, .515, 0, 3, { tubSeg: 48, seg: 4 }),
  S(ball(.18, 0, .56, 0, 1, { scale: [1, .8, 1] })), tor(.18, .015, 0, .555, 0, 3, { tubSeg: 40, seg: 6 }), ...ring(12, a => ball(.03, Math.cos(a) * .455, .43, Math.sin(a) * .455, 2, { seg: 10 })),
  cyl(.12, .02, 0, .275, 0, 4, { seg: 32 }), tor(.12, .01, 0, .27, 0, 3, { tubSeg: 32, seg: 4 }),
  ...ring(3, a => [cap([Math.cos(a) * .2, .32, Math.sin(a) * .2], [Math.cos(a) * .32, .06, Math.sin(a) * .32], .018, 3), cyl(.05, .015, Math.cos(a) * .33, .008, Math.sin(a) * .33, 3, { seg: 16 })]).flat()]);
T('planet', 'space', 3, ['planet', 'saturn', 'jupiter', 'mars', 'world planet'], [m('stripes', '#d8a870', { stripe: '#e8d0a8' }), m('crystal', '#c8b890', { transparent: true, opacity: .85 }), m('paint', '#b87a50'), m('crystal', '#a89878', { transparent: true, opacity: .7 })], [
  ball(.3, 0, .5, 0, 0, { seg: 40 }), ball(.06, .1, .46, .27, 2, { scale: [1.4, .7, .4], seg: 14 }),
  ...[[.37, .025, 1], [.44, .035, 3], [.5, .02, 1]].map(([r, w, s]) => tor(r, w, 0, .5, 0, s, { scale: [1, .1, 1], rot: [.35, 0, .2], tubSeg: 64, seg: 6 })),
  ...[[.62, .8, .3, .03], [-.55, .2, -.2, .025]].map(([x, y, z, r]) => sball(r, x, y, z, 2, { lumps: .3 }))]);
T('satellite', 'space', 3, ['satellite', 'space station', 'probe', 'sputnik'], [m('brushed', '#c8a040', { gloss: .9 }), SCREEN('#2a3a6a'), m('brushed', '#c8ced6'), m('gunmetal', '#3a3c40'), m('paint', '#f4f4f2')], [
  box(.25, .25, .25, 0, .5, 0, 0, { round: .02 }), ...[-1, 1].map(s => box(.02, .27, .27, s * .13, .5, 0, 3, { round: .005 })), ...[[0, .36], [0, .64]].map(([x, y]) => box(.26, .01, .26, x, y, 0, 4, { round: 0 })),
  ...[-1, 1].flatMap(s => [cap([s * .13, .5, 0], [s * .18, .5, 0], .012, 2), ...[0, 1].map(k => [box(.18, .015, .2, s * (.28 + k * .2), .5, 0, 1, { round: 0 }), ...[-1, 0, 1].map(j => box(.004, .018, .2, s * (.28 + k * .2) + j * .06, .5, 0, 2, { round: 0 })), box(.18, .018, .004, s * (.28 + k * .2), .5, 0, 2, { round: 0 })]).flat(), box(.004, .018, .2, s * .38, .5, 0, 2, { round: 0 })]),
  lathe(smooth([[0, 0], [.12, .05], [.13, .06], [.12, .06], [0, .015]], 2), 4, { at: [0, .63, 0], seg: 32 }), ...ring(3, a => cap([Math.cos(a) * .11, .69, Math.sin(a) * .11], [0, .78, 0], .004, 2)), ball(.015, 0, .78, 0, 2, { seg: 8 }),
  cyl(.008, .2, .08, .72, .08, 2), cylT(.03, .045, .05, 0, .355, 0, 3, { seg: 16 }), ...[[.1, .1], [-.1, .1], [.1, -.1], [-.1, -.1]].map(([x, z]) => cone(.012, .02, x, .38, z + Math.sign(z) * .03, 3, { rot: [Math.sign(z) * PI / 2, 0, 0], seg: 8 }))]);
T('astronaut helmet', 'space', .4, ['astronaut helmet', 'space suit', 'spacesuit', 'astronaut'], [m('paint', '#f4f4f4'), m('brushed', '#e2b84b', { gloss: 1 }), m('brushed', '#c8ced6'), m('plastic', '#3a3c42')], [
  S(ball(.42, 0, .58, 0, 0, { seg: 32 })), S(box(.9, .4, .9, 0, -.04, 0, 0, { cut: true })),
  R(lathe(Array.from({ length: 12 }, (_, i) => { const a = 1.0 * i / 11; return [.445 * Math.sin(a), .445 * Math.cos(a)]; }).concat([[0, .445 * Math.cos(1.0)]]), 1, { at: [0, .6, 0], rot: [Math.PI / 2, 0, 0], seg: 40 })),
  tor(.445 * Math.sin(1.0), .026, 0, .6, .445 * Math.cos(1.0) + .005, 2, { rot: [Math.PI / 2, 0, 0], tubSeg: 44 }),
  tor(.33, .06, 0, .2, 0, 2, { tubSeg: 40 }), cyl(.35, .14, 0, .1, 0, 2, { seg: 40 }), cyl(.3, .02, 0, .03, 0, 3, { seg: 40 }),
  ...[-1, 1].flatMap(sd => [cyl(.065, .08, sd * .41, .62, -.04, 3, { rot: [0, 0, Math.PI / 2] }), cyl(.035, .03, sd * .46, .62, -.04, 1, { rot: [0, 0, Math.PI / 2] })]), cyl(.012, .16, .2, .98, -.12, 2, { rot: [0, 0, -.35] })], { blend: .02 });
T('ray gun', 'space', .3, ['ray gun', 'raygun', 'laser gun', 'laser', 'phaser', 'space gun'], [m('paint', '#c8243a', { gloss: .8 }), m('brushed', '#c8ced6'), m('crystal', '#7af0a0', { glow: 1.6 }), m('paint', '#1a1a1c')], [
  lathe(smooth([[0, -.32], [.1, -.28], [.17, -.15], [.18, .0], [.14, .14], [.08, .2], [.06, .24], [0, .25]], 3), 0, { seg: 32, rot: [0, 0, -PI / 2], at: [-.05, .62, 0], scale: [1, 1, .85] }),
  cyl(.055, .3, .32, .62, 0, 1, { rot: [0, 0, PI / 2], seg: 20 }), ...[.2, .26, .32, .38].map(x => tor(.085 - (x - .2) * .1, .016, x, .62, 0, 1, { rot: [0, 0, PI / 2], tubSeg: 28, seg: 8 })),
  lathe([[0, 0], [.07, 0], [.06, .06], [.03, .08], [0, .08]], 1, { seg: 20, rot: [0, 0, -PI / 2], at: [.46, .62, 0] }), ball(.045, .54, .62, 0, 2, { seg: 16 }),
  ext([[0, 0], [.14, 0], [.06, .12], [0, .1]], .02, -.3, .7, 0, 1, { bevel: .005 }), ext([[0, 0], [.14, 0], [.06, -.12], [0, -.1]], .02, -.3, .54, 0, 1, { bevel: .005 }), ext([[0, 0], [.12, 0], [.05, .1], [0, .08]], .02, -.3, .62, 0, 1, { rot: [PI / 2, 0, 0], bevel: .005 }),
  box(.12, .35, .1, -.15, .35, 0, 0, { rot: [0, 0, .3], round: .03 }), ...[.25, .31, .37, .43].map(y => box(.13, .012, .105, -.15 + (.52 - y) * .3, y, 0, 3, { rot: [0, 0, .3], round: .003 })),
  sweep([[-.05, .45, 0], [.02, .4, 0], [.0, .34, 0]], .012, 1, { sides: 6, smooth: 2 }), ball(.035, .0, .75, .0, 2, { seg: 12 })]);
T('asteroid', 'space', 5, ['asteroid', 'meteor', 'meteorite', 'comet'], [m('stone', '#5a5450'), m('stone', '#3a3634')], [
  sball(.45, 0, .45, 0, 0, { scale: [1.2, .9, 1], lumps: .08 }), sball(.2, .38, .55, .1, 0, { lumps: .06 }), sball(.18, -.4, .32, -.1, 0, { lumps: .06 }),
  ...[[.3, .7, .2, .13], [-.3, .5, .3, .11], [.1, .3, -.4, .12], [-.2, .8, -.1, .1], [.05, .55, .4, .07], [.45, .35, .25, .06]].map(([x, y, z, r]) => sball(r, x * 1.08, y + (y - .45) * .08, z * 1.08, 0, { cut: true })),
  ...[[.62, .62, .2], [-.6, .7, -.3], [.4, .95, -.2]].map(([x, y, z], i) => sball(.05 + i * .01, x, y, z, 1, { lumps: .3 }))], { blend: .08 });
T('alien', 'space', 1.2, ['alien', 'aliens', 'martian', 'extraterrestrial'], [m('skin', '#7ad84a'), m('plastic', '#1a1a1c', { gloss: .9 }), m('plastic', '#f4f4f4', { glow: .5 }), m('paint', '#5a3a8a'), m('brushed', '#c8ced6')], [
  sball(.28, 0, .78, 0, 0, { scale: [1, 1.2, 1] }), scap([0, .25, 0], [0, .55, 0], .13), ball(.08, -.1, .82, .22, 1, { scale: [1, 1.5, .6], rot: [0, 0, .4] }), ball(.08, .1, .82, .22, 1, { scale: [1, 1.5, .6], rot: [0, 0, -.4] }),
  ...[-1, 1].map(s => ball(.018, s * .085, .87, .265, 2, { seg: 8 })), sweep([[-.04, .64, .24], [0, .625, .25], [.04, .64, .24]], .006, 1, { sides: 4, smooth: 2 }),
  scap([-.08, .25, 0], [-.1, 0, 0], .05), scap([.08, .25, 0], [.1, 0, 0], .05), ...[-1, 1].map(s => sball(.06, s * .1, .02, .04, 0, { scale: [1, .5, 1.4] })),
  scap([-.14, .5, 0], [-.3, .3, .05], .04), scap([.14, .5, 0], [.3, .3, .05], .04), ...[-1, 1].flatMap(s => [-.4, 0, .4].map(t => scap([s * .3, .3, .05], [s * (.32 + Math.sin(t) * .02), .22, .05 + t * .06], .015))),
  lathe([[0, .3], [.14, .3], [.135, .5], [0, .5]], 3, { seg: 24, scale: [1, 1, .9] }), tor(.14, .02, 0, .32, 0, 4, { tubSeg: 28, seg: 6, scale: [1, 1, .9] }), ext(star(5, .04, .018, 0, 0), .01, 0, .45, .125, 4, { bevel: .002 }),
  cap([-.12, 1.08, 0], [-.18, 1.25, 0], .012), cap([.12, 1.08, 0], [.18, 1.25, 0], .012), ball(.03, -.18, 1.26, 0, 2), ball(.03, .18, 1.26, 0, 2)], { blend: .05 });

// ================================================================ treasure, magic and old things
T('coin', 'treasure', .03, ['coin', 'coins', 'gold coin', 'penny', 'token', 'doubloon'], [m('brushed', '#e2b84b'), m('brushed', '#c8962e')], [
  lathe([[0, .04], [.37, .04], [.4, .07], [.46, .07], [.5, .05], [.5, -.05], [.46, -.07], [.4, -.07], [.37, -.04], [0, -.04]], 0, { seg: 48, ribs: 72, rib: .01, ribSharp: 1, at: [0, .5, 0], rot: [PI / 2, 0, 0] }),
  cyl(.372, .084, 0, .5, 0, 1, { rot: [PI / 2, 0, 0], seg: 48 }),
  ext([[-.17, .4], [.17, .4], [.21, .6], [.1, .5], [0, .64], [-.1, .5], [-.21, .6]], .03, 0, 0, .05, 0, { bevel: .006 }), ...[-.21, 0, .21].map((x, i) => ball(.025, x, i === 1 ? .655 : .615, .055, 0, { seg: 8 })),
  ...ring(24, a => ball(.016, Math.cos(a) * .33, .5 + Math.sin(a) * .33, .045, 0, { seg: 6 })), box(.3, .03, .02, 0, .34, .05, 0, { round: 0 }),
  ext(star(5, .22, .09, 0, .5), .03, 0, 0, -.05, 0, { bevel: .006 })]);
T('pile of coins', 'treasure', .3, ['pile of coins', 'treasure', 'gold', 'hoard', 'loot', 'riches', 'pile of gold', 'treasure pile'], [m('brushed', '#e2b84b'), m('crystal', '#e83a4a', { glow: .3 }), m('crystal', '#3a8ae8', { glow: .3 }), m('brushed', '#8a6418')], [
  sball(.34, 0, 0, 0, 3, { scale: [1, .38, .92] }),
  ...Array.from({ length: 190 }, (_, i) => { const u = (i + .5) / 190, r = .48 * Math.sqrt(u), a = i * 2.4, x = Math.cos(a) * r, z = Math.sin(a) * r * .92, hk = Math.max(0, 1 - (r / .48) ** 2), y = .27 * hk ** .8 - .012 * (i % 3), slope = Math.min(.9, 2 * .2 * .8 * (r / .48) / .48 * hk ** -.2 * .48 * .5), j = .5 * Math.sin(i * 7.3), q = .5 * Math.cos(i * 4.1); return cyl(.068, .015, x, Math.max(.008, y + .008), z, 0, { rot: [slope * Math.sin(a) + j, i * .7, -slope * Math.cos(a) + q], seg: 16 }); }),
  ...[[.46, .22], [-.44, .24], [.12, -.44]].flatMap(([x, z], k) => Array.from({ length: 6 - k }, (_, i) => cyl(.068, .015, x + .006 * Math.sin(i * 2), .008 + i * .017, z + .005 * Math.cos(i * 3), 0, { seg: 16 }))),
  R({ ball: .07, at: [.06, .29, .08], slot: 1, seg: 6 }), R({ ball: .06, at: [-.18, .22, .2], slot: 2, seg: 6 }), R({ ball: .05, at: [.25, .2, -.12], slot: 1, seg: 6 }), R({ ball: .055, at: [-.1, .26, -.18], slot: 2, seg: 6 })], { blend: .02 });
T('magic wand', 'treasure', .35, ['magic wand', 'wand', 'fairy wand', 'rod'], [m('wood', '#3a2414', { gloss: .5 }), m('crystal', '#f8e05a', { glow: 1.6 }), m('brushed', '#e2b84b')], [
  lathe(smooth([[0, 0], [.03, 0], [.038, .03], [.033, .1], [.04, .18], [.031, .25], [.026, .3], [.016, .86], [0, .87]], 3), 0, { seg: 16 }),
  ...[[.015, .036], [.26, .03], [.3, .027]].map(([y, r]) => tor(r, .006, 0, y, 0, 2, { tubSeg: 20, seg: 6 })), ball(.024, 0, .87, 0, 2, { seg: 12 }),
  { puff: star(5, .14, .06), depth: .04, slot: 1, at: [0, .95, 0] }, ...[[.15, .86, .02, .03], [-.13, .9, 0, .025], [.1, 1.06, -.01, .02], [-.09, 1.04, .02, .018]].map(([x, y, z, r]) => ({ puff: star(4, r, r * .3), depth: .01, slot: 1, at: [x, y, z] }))]);
T('scroll', 'treasure', .35, ['scroll', 'scrolls', 'parchment', 'rolled map'], [m('paint', '#e8d8b0'), m('wood', '#5a3418'), m('fabric', '#a8243a'), m('paint', '#5a4028'), m('plastic', '#a01828', { gloss: .6 })], [
  cyl(.11, .72, 0, .13, 0, 0, { rot: [0, 0, PI / 2], seg: 32 }), ...[-.361, .361].flatMap(x => [.035, .065, .095].map(r => tor(r, .005, x, .13, 0, 3, { rot: [0, 0, PI / 2], tubSeg: 24, seg: 4 }))),
  cyl(.026, .84, 0, .13, 0, 1, { rot: [0, 0, PI / 2], seg: 12 }), ...[-1, 1].map(s => lathe(smooth([[0, 0], [.04, 0], [.05, .03], [.032, .06], [.04, .085], [0, .1]], 3), 1, { seg: 16, at: [s * .42, .13, 0], rot: [0, 0, -s * PI / 2] })),
  sweep([[0, .06, .07], [0, .014, .16], [0, .01, .3], [0, .03, .4], [0, .065, .41]], .33, 0, { flat: [1, .025], sides: 16, smooth: 3, normal: [0, 1, 0] }),
  ...[.17, .21, .25, .29].map((z, i) => box(.42 - (i % 2) * .1, .003, .012, -.04 + (i % 2) * .05, .02, z, 3, { round: 0 })),
  tor(.112, .012, .17, .13, 0, 2, { rot: [0, 0, PI / 2], tubSeg: 28, seg: 6 }), cyl(.05, .02, .17, .13, .118, 4, { rot: [PI / 2, 0, 0], seg: 16 }), ext(star(5, .03, .013, 0, 0), .006, .17, .13, .13, 4, { bevel: .002 })]);
T('compass', 'treasure', .08, ['compass', 'pocket watch', 'sundial'], [m('brushed', '#c8a040'), m('paint', '#f4f2ea'), m('paint', '#c8243a'), m('paint', '#2a2c32')], [
  cyl(.45, .12, 0, .06, 0, 0, { seg: 40 }), cyl(.4, .01, 0, .125, 0, 1, { seg: 40 }),
  ext([[0, .32], [.06, 0], [0, -.32], [-.06, 0]], .012, 0, .135, 0, 3, { rot: [-Math.PI / 2, 0, 0], bevel: 0 }), ext([[0, .32], [.06, 0], [0, 0], [-.06, 0]], .014, 0, .137, 0, 2, { rot: [-Math.PI / 2, 0, 0], bevel: 0 }),
  ...ring(4, a => box(.02, .005, .07, Math.cos(a) * .33, .132, Math.sin(a) * .33, 3, { rot: [0, -a, 0] })),
  cyl(.45, .05, 0, .5, -.47, 0, { seg: 40, rot: [Math.PI / 2 - .25, 0, 0] }), cyl(.4, .01, 0, .5, -.44, 1, { seg: 40, rot: [Math.PI / 2 - .25, 0, 0] }), tor(.07, .02, -.5, .1, 0, 0, { rot: [0, 0, Math.PI / 2] })]);
T('horn', 'treasure', .4, ['drinking horn', 'hunting horn', 'war horn', 'tusk', 'antler', 'antlers'], [m('peel', '#e8dcc0', { second: '#8a6a4a', streaks: .5, specks: 0, gloss: .5 }), m('brushed', '#c8a040'), m('leather', '#5a3a22'), m('plastic', '#2a1a10')], [
  sweep([[.44, .66, 0], [.36, .44, 0], [.2, .26, 0], [0, .2, 0], [-.18, .24, 0], [-.32, .36, 0]], [.012, .03, .05, .068, .086, .1], 0, { sides: 24, smooth: 4 }),
  tor(.1, .016, -.322, .362, 0, 1, { rot: [0, 0, .86], tubSeg: 32, seg: 8 }), cyl(.088, .01, -.325, .365, 0, 3, { rot: [0, 0, .86], seg: 28 }),
  tor(.07, .012, .01, .2, 0, 1, { rot: [0, 0, PI / 2 + .1], tubSeg: 28, seg: 6 }), tor(.052, .01, .2, .26, 0, 1, { rot: [0, 0, .85], tubSeg: 24, seg: 6 }), R(lathe([[0, 0], [.018, 0], [.014, .05], [0, .07]], 1, { seg: 12, at: [.44, .66, 0], rot: [0, 0, -.35] })),
  sweep([[.2, .22, .04], [.14, .1, .07], [.06, .05, .08], [-.02, .1, .08], [.0, .16, .06]], .012, 2, { flat: [1, .3], sides: 8, smooth: 3, normal: [0, 0, 1] })]);
T('sack of gold', 'treasure', .4, ['sack of gold', 'money bag', 'bag of gold', 'loot bag'], [m('fabric', '#a8844a'), m('fabric', '#5a3418'), m('brushed', '#e2b84b')], [
  sball(.35, 0, .35, 0, 0, { scale: [1, .95, 1] }), S(cylT(.08, .16, .2, 0, .72, 0)), S(tor(.1, .03, 0, .66, 0, 1)), S(cone(.16, .14, 0, .8, 0)), sbox(.14, .12, .04, -.14, .32, .3, 0, { round: .02, rot: [0, -.4, .2] }),
  sweep([[.06, .66, .09], [.12, .6, .14], [.13, .5, .17]], .015, 1, { sides: 8, smooth: 3 }), sweep([[.04, .66, .1], [.0, .58, .15], [-.03, .49, .17]], .015, 1, { sides: 8, smooth: 3 }),
  ...[[0, .9, 0, .3], [.06, .88, .05, -.4], [-.07, .89, -.03, .5], [.02, .92, -.06, .1]].map(([x, y, z, r]) => cyl(.055, .014, x, y, z, 2, { rot: [r, 0, r * .6], seg: 16 })),
  ...[[.34, .3], [.42, .1], [.28, .44], [-.38, .32], [.46, -.12]].flatMap(([x, z], i) => Array.from({ length: 1 + (i % 3) }, (_, j) => cyl(.06, .013, x + j * .01, .007 + j * .014, z, 2, { rot: [j * .2, 0, i * .2], seg: 16 })))], { blend: .06 });
T('bomb', 'treasure', .3, ['bomb', 'cartoon bomb', 'cannon ball bomb', 'firework', 'dynamite'], [m('gunmetal', '#1e2024'), m('fabric', '#c8a06a'), m('crystal', '#f8b030', { glow: 2 }), m('gunmetal', '#4a4e54')], [
  ball(.4, 0, .4, 0, 0, { seg: 32 }), lathe([[0, .84], [.1, .84], [.12, .82], [.12, .76], [.15, .74], [.15, .72], [0, .72]], 3, { seg: 24 }), ...ring(8, a => ball(.012, Math.cos(a) * .145, .73, Math.sin(a) * .145, 3, { seg: 6 })),
  sweep([[0, .84, 0], [.02, .92, 0], [.07, .98, .02], [.13, .99, .03], [.17, .95, .03]], .018, 1, { sides: 8, smooth: 3 }),
  { puff: star(6, .07, .025), depth: .02, slot: 2, at: [.18, .94, .04] }, ...[[.22, 1.0, .06], [.13, 1.02, .07], [.24, .89, .02]].map(([x, y, z]) => ball(.012, x, y, z, 2, { seg: 6 })), ball(.08, -.15, .6, .3, 3, { scale: [1, .6, .3], seg: 12 })]);
T('cannon', 'treasure', 1.5, ['cannon', 'cannons', 'artillery'], [m('gunmetal', '#2a2c30'), m('wood', '#7a4e2a'), m('gunmetal', '#0a0a0c')], [
  lathe([[0, 0], [.07, 0], [.11, .03], [.13, .07], [.14, .11], [.13, .13], [.125, .3], [.135, .32], [.13, .34], [.118, .36], [.112, .62], [.104, .74], [.114, .77], [.122, .82], [.1, .86], [.07, .86], [.07, .82], [0, .82]], 0, { seg: 32, at: [-.38, .42, 0], rot: [0, 0, -(PI / 2 - .2)] }),
  ball(.05, -.43, .41, 0, 0, { seg: 14 }), cyl(.06, .01, .462, .59, 0, 2, { rot: [0, 0, -(PI / 2 - .2)], seg: 20 }), cyl(.035, .34, -.05, .49, 0, 0, { rot: [PI / 2, 0, 0], seg: 12 }),
  ...[-1, 1].map(s => ext([[-.46, .1], [.24, .1], [.24, .42], [.1, .48], [-.02, .48], [-.06, .38], [-.2, .38], [-.24, .3], [-.46, .26]], .05, 0, 0, s * .15, 1, { bevel: .01 })),
  box(.62, .06, .3, -.1, .13, 0, 1, { round: .01 }), box(.06, .14, .3, -.42, .2, 0, 1, { round: .01 }),
  ...[-.32, .14].flatMap(x => [cyl(.03, .66, x, .13, 0, 0, { rot: [PI / 2, 0, 0], seg: 10 }), ...[-1, 1].flatMap(s => [cyl(.13, .05, x, .13, s * .25, 1, { rot: [PI / 2, 0, 0], seg: 24 }), tor(.13, .012, x, .13, s * .25, 0, { rot: [PI / 2, 0, 0], tubSeg: 32, seg: 6 }), cyl(.04, .07, x, .13, s * .25, 0, { rot: [PI / 2, 0, 0], seg: 12 })])]),
  ...[[.48, .3], [.62, .3], [.55, .18], [.55, .26]].map(([x, z], i) => ball(.07, x, i === 3 ? .18 : .07, z + (i === 3 ? .04 : 0), 0, { seg: 14 }))]);
T('ship wheel', 'treasure', .9, ['ship wheel', 'helm wheel', 'steering wheel', 'wheel', 'wagon wheel'], [m('wood', '#8a5a32', { gloss: .5 }), m('brushed', '#c8a040')], [
  tor(.36, .035, 0, .5, 0, 0, { rot: [PI / 2, 0, 0], tubSeg: 48, seg: 10 }), tor(.36, .012, 0, .5, .03, 1, { rot: [PI / 2, 0, 0], tubSeg: 48, seg: 6 }), tor(.2, .018, 0, .5, 0, 0, { rot: [PI / 2, 0, 0], tubSeg: 36, seg: 8 }),
  cyl(.08, .1, 0, .5, 0, 0, { rot: [PI / 2, 0, 0], seg: 24 }), cyl(.06, .12, 0, .5, 0, 1, { rot: [PI / 2, 0, 0], seg: 24 }), ball(.03, 0, .5, .065, 1, { seg: 10 }),
  ...ring(8, a => lathe(smooth([[0, 0], [.022, 0], [.022, .3], [.03, .33], [.02, .36], [.02, .4], [.028, .43], [.034, .47], [.026, .52], [.012, .54], [0, .545]], 2), 0, { seg: 10, at: [0, .5, 0], rot: [0, 0, a - PI / 2] }))]);
T('totem pole', 'treasure', 5, ['totem pole', 'totem', 'tiki'], [m('wood', '#8a5a32'), m('paint', '#c8243a'), m('paint', '#2a6ab8'), m('paint', '#f2c43a'), m('paint', '#1a1a1c'), m('paint', '#f4f0e4')], [
  cyl(.13, .9, 0, .45, 0, 0, { seg: 24 }), ...[.005, .27, .53].map(y => tor(.135, .012, 0, y, 0, 2, { tubSeg: 28, seg: 6 })),
  ...[.14, .4, .66].flatMap((y, i) => [
    box(.21, .03, .04, 0, y + .075, .12, 4, { round: 0, rot: [0, 0, 0] }),
    ...[-1, 1].flatMap(s => [ext(around(16, () => .04), .02, s * .058, y + .03, .126, 5, { scale: [1, .7, 1], bevel: .004 }), ball(.02, s * .058, y + .03, .142, 4, { seg: 8 }), ext(around(12, () => .04), .01, s * .1, y - .04, .1, 2, { rot: [0, s * .7, 0], scale: [.7, 1, 1], bevel: .002 })]),
    i === 1 ? sweep([[0, y, .12], [0, y - .01, .2], [0, y - .06, .24], [0, y - .1, .22]], [.04, .034, .02, .005], 3, { sides: 10, smooth: 3 }) : ball(.04, 0, y - .02, .13, 0, { scale: [1.3, .8, 1], seg: 12 }),
    box(.15, .03, .03, 0, y - .08, .125, 1, { round: .008 }), ...[-.045, -.015, .015, .045].map(x => box(.018, .018, .01, x, y - .075, .142, 5, { round: 0 })),
    ...(i === 2 ? [-1, 1].map(s => ball(.04, s * .11, y + .11, .02, 0, { seg: 10 })) : [])]),
  ext([[0, 0], [.42, .08], [.44, .15], [.37, .13], [.38, .19], [.29, .16], [.28, .21], [.18, .15], [.1, .16], [0, .12], [-.1, .16], [-.18, .15], [-.28, .21], [-.29, .16], [-.38, .19], [-.37, .13], [-.44, .15], [-.42, .08]], .05, 0, .78, -.02, 1, { bevel: .01 }),
  ...[-1, 1].map(s => ext([[0, 0], [.26, .05], [.27, .09], [.0, .06]].map(([x, yy]) => [s * (x + .1), yy]), .01, 0, .8, .01, 2, { bevel: .002 })),
  ball(.09, 0, .92, .01, 0, { scale: [1, .9, 1.1], seg: 16 }), sweep([[0, .93, .09], [0, .92, .16], [0, .88, .19], [0, .85, .17]], [.035, .03, .016, .004], 3, { sides: 10, smooth: 3 }),
  ...[-1, 1].flatMap(s => [ball(.022, s * .045, .95, .08, 5, { seg: 8 }), ball(.011, s * .045, .95, .1, 4, { seg: 6 })])]);
// a genie's lamp: a long bowl on a foot, a spout curving up to a small flame, a handle, a domed lid ('a magic lamp' was a paper lantern)
T('oil lamp', 'treasure', .35, ['oil lamp', 'genie lamp', 'magic lamp', 'genies lamp', 'wishing lamp'], [m('brushed', '#d8ac4a'), m('brushed', '#a8802e'), m('crystal', '#ffc860', { glow: 1.6 })], [
  lathe(smooth([[0, 0], [.13, 0], [.145, .015], [.1, .045], [.075, .085], [0, .09]], 3), 1, { seg: 40 }),
  lathe(smooth([[0, .08], [.12, .09], [.24, .15], [.29, .23], [.27, .3], [.17, .355], [0, .37]], 3), 0, { seg: 48, scale: [1.3, 1, 1] }),
  tor(.27, .009, 0, .25, 0, 1, { scale: [1.3, 1, 1], tubSeg: 48, seg: 6 }), cylT(.075, .1, .05, 0, .38, 0, 1, { seg: 32 }),
  lathe(smooth([[0, .4], [.11, .4], [.1, .43], [.06, .48], [.025, .52], [0, .53]], 3), 0, { seg: 32 }), ball(.03, 0, .555, 0, 1, { seg: 12 }),
  sweep([[.3, .19, 0], [.45, .22, 0], [.58, .28, 0], [.68, .35, 0], [.75, .41, 0]], [.07, .05, .036, .027, .022], 0, { sides: 16, smooth: 3 }),
  tor(.022, .006, .755, .415, 0, 1, { rot: [0, 0, -.7], tubSeg: 16, seg: 6 }), cap([.765, .43, 0], [.79, .5, 0], .018, 2),
  sweep([[-.33, .3, 0], [-.47, .35, 0], [-.56, .27, 0], [-.5, .16, 0], [-.35, .15, 0]], .022, 1, { sides: 10, smooth: 3 })]);
T('lantern light', 'treasure', .35, ['paper lantern', 'chinese lantern'], [m('fabric', '#e8343a', { glow: 1 }), m('paint', '#1e1e22'), m('fabric', '#f2c43a'), m('brushed', '#c8a040')], [
  lathe(smooth([[0, .17], [.2, .17], [.32, .26], [.38, .4], [.39, .5], [.36, .66], [.27, .78], [.2, .83], [0, .83]], 3), 0, { seg: 48, ribs: 16, rib: .035, ribSharp: 1 }),
  cyl(.21, .05, 0, .855, 0, 1, { seg: 32 }), cyl(.21, .05, 0, .145, 0, 1, { seg: 32 }), tor(.21, .008, 0, .88, 0, 3, { tubSeg: 32, seg: 6 }), tor(.21, .008, 0, .12, 0, 3, { tubSeg: 32, seg: 6 }),
  tor(.06, .01, 0, .93, 0, 3, { rot: [PI / 2, 0, 0], tubSeg: 20, seg: 6 }), ball(.035, 0, .1, 0, 2, { seg: 12 }),
  ...ring(10, (a, i) => sweep([[Math.cos(a) * .012, .09, Math.sin(a) * .012], [Math.cos(a) * .025, 0, Math.sin(a) * .025], [Math.cos(a) * .035, -.14 - (i % 3) * .01, Math.sin(a) * .035]], .007, 2, { sides: 5, smooth: 2 })), tor(.03, .01, 0, .05, 0, 3, { tubSeg: 16, seg: 6 })]);

// ================================================================ more animals (not the creature kit's)
T('snail', 'animals', .1, ['snail', 'snails', 'slug'], [m('peel', '#b88a5a', { second: '#6a4a2a', streaks: .6, specks: .1, gloss: .5 }), m('skin', '#a8b07a'), m('plastic', '#1a1a1c'), m('skin', '#c8c898')], [
  sweep(Array.from({ length: 49 }, (_, i) => { const t = i / 48, a = -PI / 2 + t * 2.6 * PI2, R = .24 * (1 - t * .85); return [-.05 + R * Math.cos(a), .42 + R * Math.sin(a), .03 * t]; }), Array.from({ length: 49 }, (_, i) => .15 * (1 - i / 48 * .8)), 0, { sides: 20, smooth: 1 }),
  scap([-.35, .05, 0], [.3, .08, 0], .075, 1), scap([.3, .08, 0], [.4, .26, 0], .07, 1), sball(.1, -.05, .05, 0, 3, { scale: [3.5, .35, 1] }),
  ...[-1, 1].flatMap(s => [cap([.38 + .01, .3, s * .03], [.45, .46, s * .07], .011, 1), ball(.024, .45, .47, s * .07, 2, { seg: 10 }), cap([.44, .16, s * .04], [.5, .18, s * .07], .008, 1)])], { blend: .04 });
T('octopus', 'animals', .5, ['octopus', 'squid', 'kraken', 'cuttlefish'], [m('skin', '#d85a8a'), m('plastic', '#1a1a1c', { gloss: .9 }), m('skin', '#f0b0c8'), m('plastic', '#f4f0e0')], [
  sball(.28, -.04, .66, -.04, 0, { scale: [1, 1.25, 1.05] }), sball(.2, 0, .44, .04, 0, { scale: [1.15, .8, 1.1] }),
  ...ring(8, (a, i) => { const c = Math.cos(a), s = Math.sin(a), k = (i % 2 ? 1 : -1) * .6, P = (r, y, tw = 0) => [Math.cos(a + tw) * r, y, Math.sin(a + tw) * r];
    return sweep([P(.12, .38), P(.28, .12), P(.42, .04, k * .05), P(.52, .06, k * .12), P(.56, .14, k * .22), P(.5, .2, k * .34), P(.45, .16, k * .38)], [.075, .06, .045, .032, .02, .012, .007], 0, { sides: 12, smooth: 3 }); }),
  ...ring(8, a => [.24, .34].map(r => ball(.014, Math.cos(a) * r, .1 - (r - .24) * .5, Math.sin(a) * r, 2, { seg: 6, scale: [1, .5, 1] }))).flat(),
  ...[-1, 1].flatMap(s => [ball(.07, s * .12, .6, .2, 3, { scale: [1, 1, .6], seg: 16 }), ball(.04, s * .125, .6, .24, 1, { scale: [1.4, .7, .5], seg: 12 })]), sweep([[-.04, .5, .22], [0, .48, .23], [.04, .5, .22]], .008, 1, { sides: 4, smooth: 2 })], { blend: .06 });
T('jellyfish', 'animals', .3, ['jellyfish', 'jelly fish', 'medusa'], [m('plastic', '#e88ad8', { transparent: true, opacity: .65, glow: .4 }), m('plastic', '#f8c0f0', { transparent: true, opacity: .75, glow: .7 })], [
  lathe(smooth([[0, 1], [.2, .98], [.34, .9], [.43, .76], [.46, .64], [.42, .63], [.36, .7], [.2, .74], [0, .75]], 2), 0, { seg: 48, ribs: 16, rib: .06, ribSharp: 1 }), lathe(smooth([[0, .95], [.2, .9], [.28, .82], [.24, .76], [0, .78]], 2), 1, { seg: 32 }),
  ...ring(4, (a, i) => sweep(Array.from({ length: 8 }, (_, k) => { const t = k / 7; return [Math.cos(a) * (.06 + t * .04) + Math.sin(t * 9 + i) * .04, .74 - t * .62, Math.sin(a) * (.06 + t * .04) + Math.cos(t * 9 + i) * .04]; }), .05, 1, { flat: [1, .2], sides: 10, smooth: 3, twist: 3, normal: [Math.cos(a), 0, Math.sin(a)] })),
  ...ring(14, (a, i) => sweep(Array.from({ length: 6 }, (_, k) => { const t = k / 5, r = .42 + Math.sin(t * 5 + i) * .03; return [Math.cos(a) * r, .64 - t * (.56 + (i % 3) * .06), Math.sin(a) * r]; }), .008, 0, { sides: 5, smooth: 3 }))]);
T('crab', 'animals', .2, ['crab', 'crabs', 'lobster', 'crayfish', 'shrimp', 'prawn'], [m('plastic', '#d8402a', { gloss: .6 }), m('plastic', '#1a1a1c', { gloss: .9 }), m('plastic', '#f0d8c0')], [
  sball(.3, 0, .26, 0, 0, { scale: [1.25, .55, 1] }), sball(.22, 0, .2, .02, 2, { scale: [1.2, .3, .9] }), ...[-1, 1].map(s => sball(.06, s * .15, .34, .18, 0, { scale: [1, .5, 1] })),
  ...[-1, 1].flatMap(s => [scap([s * .25, .22, .15], [s * .38, .3, .3], .05), scap([s * .38, .3, .3], [s * .46, .3, .4], .045), sball(.1, s * .5, .32, .46, 0, { scale: [1, .8, 1.4] }),
    S(cone(.045, .16, s * .54, .34, .58, 0, { rot: [PI / 2 - .2, 0, s * .2] })), S(cone(.035, .12, s * .46, .3, .57, 0, { rot: [PI / 2 + .1, 0, -s * .2] })),
    ...[0, 1, 2, 3].flatMap(i => { const a = .15 + i * .32, dx = s * Math.cos(a), dz = -Math.sin(a), b = [s * .3, .22, .06 - i * .09], k = [b[0] + dx * .16, .36, b[2] + dz * .16], f = [b[0] + dx * .34, 0, b[2] + dz * .34]; return [cap(b, k, .028), cap(k, f, .02), sball(.022, k[0], k[1], k[2])]; })]),
  ...[-1, 1].flatMap(s => [cap([s * .08, .35, .25], [s * .1, .46, .3], .016), ball(.035, s * .1, .47, .3, 1, { seg: 12 })]), sweep([[-.05, .3, .29], [0, .28, .3], [.05, .3, .29]], .008, 1, { sides: 4, smooth: 2 })], { blend: .03 });
T('whale', 'animals', 15, ['whale', 'whales', 'dolphin', 'dolphins', 'orca', 'porpoise'], [m('skin', '#3a5a7a'), m('skin', '#d8dce0'), m('plastic', '#1a1a1c'), m('skin', '#2a4258')], [
  sweep([[-.72, .46, 0], [-.5, .43, 0], [-.2, .4, 0], [.15, .4, 0], [.42, .42, 0], [.6, .43, 0], [.64, .43, 0]], [.035, .1, .2, .25, .22, .13, .04], 0, { sides: 32, smooth: 4, flat: [1, .92] }),
  sweep([[-.5, .4, 0], [-.2, .36, 0], [.15, .35, 0], [.42, .37, 0], [.58, .4, 0]], [.08, .18, .22, .18, .1], 1, { sides: 28, smooth: 4, flat: [.9, .8] }),
  { puff: [[0, 0], [.1, .12], [.28, .24], [.25, .06], [.2, 0], [.25, -.06], [.28, -.24], [.1, -.12]], depth: .035, slot: 0, at: [-.92, .46, 0], rot: [PI / 2, 0, 0] },
  ...[-1, 1].map(s => ({ puff: [[0, -.04], [.04, .03], [-.08, .2], [-.18, .26], [-.12, .1]], depth: .03, slot: 3, at: [.22, .3, s * .2], rot: [s * -1.1, 0, 0] })),
  { puff: [[0, 0], [.12, 0], [.04, .1], [-.02, .1]], depth: .035, slot: 0, at: [-.2, .58, 0] }, sweep([[.62, .4, .06], [.5, .37, .17], [.38, .36, .2]], .008, 2, { sides: 4, smooth: 2 }), sweep([[.62, .4, -.06], [.5, .37, -.17], [.38, .36, -.2]], .008, 2, { sides: 4, smooth: 2 }),
  ...[-1, 1].flatMap(s => [ball(.028, .4, .44, s * .19, 2, { seg: 10 }), ball(.012, .41, .45, s * .205, 1, { seg: 6 })]), cyl(.015, .01, .3, .64, 0, 2, { seg: 10 }),
  ...[-.04, .02, .08].flatMap(z => [sweep([[.4, .19 + Math.abs(z) * .2, z], [.1, .14 + Math.abs(z) * .3, z * 1.4], [-.2, .2 + Math.abs(z) * .2, z]], .005, 3, { sides: 4, smooth: 2 })])]);
T('turtle', 'animals', .4, ['turtle', 'tortoise', 'terrapin'], [m('scales', '#5a7a3a'), m('skin', '#8aa05a'), m('plastic', '#1a1a1c'), m('skin', '#c8b87a')], [
  R(lathe(smooth([[0, .62], [.18, .6], [.32, .52], [.42, .38], [.47, .22], [.48, .16], [0, .16]]), 0, { seg: 40, scale: [1.12, 1, .92] })), cylT(.52, .5, .05, 0, .15, 0, 3, { seg: 40, scale: [1.12, 1, .92] }),
  ...[.3, .52, .74].map(t => tube(Array.from({ length: 25 }, (_, i) => { const a = i / 24 * Math.PI * 2, r = .48 * Math.sin(t * 1.25) + .003, y = .16 + .46 * Math.cos(t * 1.25); return [Math.cos(a) * r * 1.12, y + .004, Math.sin(a) * r * .92]; }), .009, 2)).flat(),
  ...ring(10, (a, i) => { const t0 = i % 2 ? .3 : .52, t1 = i % 2 ? .52 : .74; return tube([t0, t1].map(t => { const r = .48 * Math.sin(t * 1.25) + .004, y = .16 + .46 * Math.cos(t * 1.25); return [Math.cos(a) * r * 1.12, y + .004, Math.sin(a) * r * .92]; }), .009, 2); }).flat(),
  ...ring(5, a => tube([.0, .3].map(t => { const r = .48 * Math.sin(t * 1.25) + .004, y = .16 + .46 * Math.cos(t * 1.25); return [Math.cos(a + .3) * r * 1.12, y + .004, Math.sin(a + .3) * r * .92]; }), .009, 2)).flat(),
  S(cap([.46, .2, 0], [.66, .28, 0], .085, 1)), sball(.12, .7, .3, 0, 1, { scale: [1.25, .9, .95] }), ...[-1, 1].map(sd => ball(.022, .78, .34, sd * .065, 2)),
  ...[[.34, .32], [.34, -.32], [-.36, .3], [-.36, -.3]].map(([x, z]) => S(cap([x * .9, .16, z * .8], [x * 1.08, .03, z * 1.28], .085, 1))), S(cone(.045, .14, -.55, .14, 0, 1, { rot: [0, 0, Math.PI / 2] }))], { blend: .03 });
T('penguin', 'animals', .7, ['penguin', 'penguins', 'puffin'], [m('skin', '#1e2024'), m('skin', '#f4f4f4'), m('plastic', '#f29a2a'), m('plastic', '#1a1a1c', { gloss: .9 }), m('skin', '#f8d060')], [
  sball(.3, 0, .38, 0, 0, { scale: [1, 1.3, .9] }), sball(.2, 0, .82, 0), sball(.26, 0, .36, .07, 1, { scale: [.8, 1.2, .8] }), sball(.08, 0, .72, .15, 1, { scale: [1.2, .8, .6] }),
  ...[-1, 1].map(s => sball(.05, s * .12, .78, .12, 4, { scale: [.6, 1.4, .6] })), lathe([[0, 0], [.045, 0], [.035, .06], [.015, .14], [0, .16]], 2, { seg: 12, rot: [PI / 2 - .2, 0, 0], at: [0, .8, .16], scale: [1, 1, .7] }),
  ...[-1, 1].flatMap(s => [{ puff: [[0, 0], [.06, -.02], [.12, .06], [.1, .1], [.04, .08], [.02, .12], [-.02, .1], [-.05, .12], [-.08, .06]], depth: .03, slot: 2, at: [s * .12, .015, .08], rot: [-PI / 2, 0, -PI / 2] }, S({ puff: [[0, 0], [.07, -.05], [.05, -.35], [-.02, -.4], [-.05, -.1]], depth: .04, slot: 0, at: [s * .28, .62, 0], rot: [0, s * PI / 2, s * .15] }),
    ball(.03, s * .075, .86, .165, 1, { seg: 10 }), ball(.016, s * .078, .865, .19, 3, { seg: 8 })])], { blend: .05 });
T('frog', 'animals', .1, ['frog', 'frogs', 'toad'], [m('skin', '#4aa83a'), m('plastic', '#1a1a1c'), m('skin', '#d8e8a0'), m('plastic', '#e8c83a')], [
  sball(.32, 0, .3, 0, 0, { scale: [1.15, .72, 1.05] }), sball(.22, .2, .38, 0, 0, { scale: [1, .75, 1.2] }),
  ...[-1, 1].flatMap(sd => [sball(.11, .24, .54, sd * .14), ball(.07, .28, .58, sd * .17, 3), ball(.045, .32, .59, sd * .19, 1),
    S(cap([-.15, .22, sd * .26], [.12, .12, sd * .38], .1)), S(cap([.12, .12, sd * .38], [-.18, .04, sd * .4], .07)), S(cap([-.18, .04, sd * .4], [.0, .02, sd * .48], .045, 0, { scale: [1, .5, 1] })),
    S(cap([.22, .2, sd * .16], [.32, .03, sd * .2], .045)), S(cap([.32, .03, sd * .2], [.4, .02, sd * .24], .03, 0, { scale: [1, .5, 1] }))]),
  S(cap([.36, .3, -.16], [.36, .3, .16], .015, 0, { cut: true })), sball(.24, .08, .2, 0, 2, { scale: [1.1, .5, .85] })], { blend: .045 });
T('elephant', 'animals', 3, ['elephant', 'elephants', 'mammoth', 'mammoths'], [m('skin', '#8a8f96'), m('plastic', '#f0ead8'), m('plastic', '#1a1a1c')], [
  sball(.38, -.05, .62, 0, 0, { scale: [1.35, 1, 1] }), sball(.24, .45, .78, 0), scap([.62, .74, 0], [.72, .45, 0], .09), scap([.72, .45, 0], [.7, .18, 0], .065), scap([.7, .18, 0], [.78, .08, 0], .05),
  S(ext(smooth([[0, 0], [.1, .22], [-.05, .34], [-.24, .2], [-.22, -.08], [-.06, -.14], [0, 0]], 2), .03, .4, .78, .2, 0, { rot: [0, -.5, 0] })), S(ext(smooth([[0, 0], [.1, .22], [-.05, .34], [-.24, .2], [-.22, -.08], [-.06, -.14], [0, 0]], 2), .03, .4, .78, -.23, 0, { rot: [0, .5, 0] })),
  ...[[.3, .17], [.3, -.17], [-.32, .17], [-.32, -.17]].map(([x, z]) => scap([x, .45, z], [x, .06, z], .11)), cap([.62, .6, .1], [.8, .5, .16], .025, 1), cap([.62, .6, -.1], [.8, .5, -.16], .025, 1),
  ball(.03, .6, .86, .16, 2), ball(.03, .6, .86, -.16, 2), scap([-.55, .7, 0], [-.66, .42, 0], .025), ...[[.3, .17], [.3, -.17], [-.32, .17], [-.32, -.17]].flatMap(([x, z]) => [-1, 0, 1].map(k => ball(0.0352, x + 0.1012, .035, z + k * .055, 1, { seg: 8, scale: [.8, .7, 1] }))), ...[0, 1, 2, 3, 4].map(i => tor(.075 - i * .006, .007, .66 + i * .015, .66 - i * .07, 0, 0, { rot: [PI / 2, 0, .3], seg: 4, tubSeg: 16 }))], { blend: .06 });
T('hippo', 'animals', 3.5, ['hippo', 'hippos', 'hippopotamus', 'hippopotamuses'], [m('skin', '#7a6878'), m('skin', '#d89aa0'), m('plastic', '#1a1a1c'), m('plastic', '#f0ead8')], [
  sball(.4, -.08, .45, 0, 0, { scale: [1.55, .95, 1.05] }), sball(.26, .5, .52, 0, 0, { scale: [1, .9, 1] }), sbox(.34, .26, .44, .78, .4, 0, 0, { round: .12 }),
  ...[[.3, .22], [.3, -.22], [-.4, .22], [-.4, -.22]].map(([x, z]) => scap([x, .3, z], [x, .03, z], .13)), sball(.05, .52, .76, .14), sball(.05, .52, .76, -.14),
  ball(.035, .66, .66, .13, 2), ball(.035, .66, .66, -.13, 2), ball(.03, .95, .5, .07, 2), ball(.03, .95, .5, -.07, 2), sbox(.06, .03, .36, .95, .3, 0, 1, { round: .015 }), scap([-.6, .5, 0], [-.7, .38, 0], .03), ...[[.3, .22], [.3, -.22], [-.4, .22], [-.4, -.22]].flatMap(([x, z]) => [-1, 0, 1].map(k => ball(.042, x + .12, .035, z + k * .065, 3, { seg: 8, scale: [.8, .7, 1] }))), ...[-1, 1].map(s => cone(.02, .07, .92, .34, s * .12, 3, { seg: 8 }))], { blend: .07 });
T('rhino', 'animals', 3.5, ['rhino', 'rhinos', 'rhinoceros', 'rhinoceroses'], [m('skin', '#8c8a86'), m('plastic', '#d8d0bc'), m('plastic', '#1a1a1c')], [
  sball(.38, -.08, .55, 0, 0, { scale: [1.55, .95, .95] }), sball(.2, .5, .6, 0, 0, { scale: [1.5, .85, .85] }), sbox(.2, .2, .26, .78, .5, 0, 0, { round: .08 }),
  ...[[.3, .2], [.3, -.2], [-.4, .2], [-.4, -.2]].map(([x, z]) => scap([x, .4, z], [x, .03, z], .1)), cone(.06, .3, .88, .6, 0, 1, { rot: [0, 0, -.35] }), cone(.04, .14, .72, .68, 0, 1, { rot: [0, 0, -.25] }),
  sbox(.03, .1, .06, .45, .86, .1, 0, { round: .015 }), sbox(.03, .1, .06, .45, .86, -.1, 0, { round: .015 }), ball(.025, .62, .66, .12, 2), ball(.025, .62, .66, -.12, 2), scap([-.6, .62, 0], [-.68, .4, 0], .025), ...[[.3, .2], [.3, -.2], [-.4, .2], [-.4, -.2]].flatMap(([x, z]) => [-1, 0, 1].map(k => ball(0.032, x + .092, .035, z + k * .05, 1, { seg: 8, scale: [.8, .7, 1] }))), ...[0, 1].map(i => tor(.24 - i * .03, .018, .3 + i * .07, .6, 0, 0, { rot: [0, PI / 2, 0], seg: 6, tubSeg: 24, scale: [1, .95, .9] })), sball(.03, -.68, .38, 0, 2, { scale: [1, 1.6, 1] })], { blend: .06 });
T('lion', 'animals', 2, ['lion', 'lions', 'lioness', 'lionesses'], [m('fabric', '#d6a14a'), m('fabric', '#8a4a1a'), m('plastic', '#1a1a1c')], [
  sball(.28, -.05, .58, 0, 0, { scale: [1.6, .85, .85] }), ...[[.3, .13], [.3, -.13], [-.38, .13], [-.38, -.13]].map(([x, z]) => scap([x, .5, z], [x, .04, z], .065)),
  sball(.25, .46, .78, 0, 1, { scale: [.7, 1, 1] }), sball(.17, .56, .78, 0), sball(.09, .7, .71, 0, 0, { scale: [1, .8, 1] }), sball(.05, .56, .94, .11), sball(.05, .56, .94, -.11),
  ball(.025, .69, .82, .07, 2), ball(.025, .69, .82, -.07, 2), ball(.03, .79, .73, 0, 2), scap([-.48, .62, 0], [-.78, .4, 0], .025), sball(.05, -.8, .38, 0, 1), ...Array.from({ length: 14 }, (_, i) => { const a = i / 14 * PI * 2; return S(cone(.07, .16, .5, .78 + Math.sin(a) * .2, Math.cos(a) * .2, 1, { rot: [-a + PI / 2, 0, 0], seg: 8 })); }), ...[[.3, .13], [.3, -.13], [-.38, .13], [-.38, -.13]].flatMap(([x, z]) => [-1, 0, 1].map(k => ball(.0208, x + .0598, .03, z + k * .0325, 0, { seg: 8, scale: [.8, .7, 1] }))), ...[-1, 1].flatMap(s => [0, 1, 2].map(k => ball(.008, .76, .7 + k * .02, s * .05, 2, { seg: 6 })))], { blend: .05 });
T('tiger', 'animals', 2.5, ['tiger', 'tigers', 'tigress', 'leopard', 'cheetah', 'jaguar', 'panther'], [m('stripes', '#e07a1a', { stripe: '#1a1410' }), m('fabric', '#f2ead8'), m('plastic', '#1a1a1c')], [
  sball(.27, -.05, .55, 0, 0, { scale: [1.7, .8, .8] }), ...[[.3, .12], [.3, -.12], [-.4, .12], [-.4, -.12]].map(([x, z]) => scap([x, .48, z], [x, .04, z], .06)),
  sball(.16, .55, .72, 0), sball(.08, .69, .66, 0, 1, { scale: [1, .8, 1.1] }), sball(.045, .52, .87, .1), sball(.045, .52, .87, -.1),
  ball(.022, .68, .76, .065, 2), ball(.022, .68, .76, -.065, 2), ball(.025, .76, .68, 0, 2), scap([-.5, .58, 0], [-.85, .5, 0], .03), scap([-.85, .5, 0], [-.95, .65, 0], .028), ...[-1, 1].flatMap(s => [sball(.06, .62, .66, s * .07, 1), sball(.025, .52, .87, s * .1 + s * .01, 1), ...[0, 1, 2].map(k => ball(.007, .74, .66 + k * .02, s * .05, 2, { seg: 6 }))]), ...[[.3, .12], [.3, -.12], [-.4, .12], [-.4, -.12]].flatMap(([x, z]) => [-1, 0, 1].map(k => ball(0.0192, x + 0.0552, .028, z + k * .03, 0, { seg: 8, scale: [.8, .7, 1] }))), sball(.06, 0, .38, 0, 1, { scale: [3, .6, 1.2] })], { blend: .05 });
T('monkey', 'animals', .6, ['monkey', 'monkeys', 'chimp', 'chimpanzee', 'ape', 'gorilla', 'baboon', 'orangutan'], [m('fabric', '#6a4426'), m('fabric', '#e0b48a'), m('plastic', '#1a1a1c')], [
  sball(.22, 0, .38, 0, 0, { scale: [.9, 1.15, .8] }), sball(.17, 0, .76, .02), sball(.135, 0, .75, .12, 1, { scale: [1.15, 1, .6] }), sball(.06, -.18, .8, 0, 1), sball(.06, .18, .8, 0, 1),
  scap([-.17, .55, 0], [-.24, .26, .13], .05), scap([.17, .55, 0], [.24, .26, .13], .05), scap([-.1, .22, .04], [-.16, .05, .2], .06), scap([.1, .22, .04], [.16, .05, .2], .06),
  scap([0, .2, -.15], [.18, .12, -.35], .03), scap([.18, .12, -.35], [.3, .3, -.4], .028), ball(.024, -.05, .79, .2, 2), ball(.024, .05, .79, .2, 2), ball(.018, 0, .69, .2, 2, { scale: [1.6, .6, 1] })], { blend: .05 });
T('sheep', 'animals', 1.2, ['sheep', 'lamb', 'ram', 'goat', 'llama', 'alpaca'], [m('fabric', '#f0ece0'), m('skin', '#2a2624'), m('plastic', '#f4f4f0'), m('plastic', '#1a1a1c', { gloss: .9 }), m('skin', '#1a1614')], [
  sball(.32, 0, .58, 0, 0, { scale: [1.45, 1, 1], lumps: .12 }), ...[[-.3, .7, .15], [.25, .74, -.16], [0, .82, .05], [-.2, .76, -.18], [.2, .72, .2], [-.38, .52, -.1], [.36, .5, .1]].map(([x, y, z]) => sball(.15, x, y, z, 0, { lumps: .15 })),
  sball(.13, .52, .7, 0, 1, { scale: [1.35, 1, .9] }), sball(.1, .44, .82, 0, 0, { lumps: .2 }), ...[-1, 1].flatMap(s => [{ puff: [[0, -.03], [.12, -.02], [.14, .02], [0, .03]], depth: .02, slot: 1, at: [.44, .74, s * .1], rot: [0, s * -.4, s * -.4] },
    ball(.025, .58, .76, s * .08, 2, { seg: 10 }), ball(.014, .6, .765, s * .095, 3, { seg: 8 })]), ball(.018, .69, .68, .03, 3, { seg: 6 }), ball(.018, .69, .68, -.03, 3, { seg: 6 }),
  ...[[.25, .14], [.25, -.14], [-.25, .14], [-.25, -.14]].flatMap(([x, z]) => [cap([x, .4, z], [x, .06, z], .035, 1), cylT(.04, .045, .06, x, .03, z, 4, { seg: 10 })]), sball(.07, -.46, .62, 0, 0, { lumps: .2 })], { blend: .06 });
T('horse figure', 'animals', 2, ['donkey', 'zebra', 'unicorn', 'giraffe', 'camel'], [m('fabric', '#a8703a'), m('fabric', '#3a2414'), m('plastic', '#1a1a1c', { gloss: .9 }), m('skin', '#2a2420')], [
  sball(.2, 0, .8, 0, 0, { scale: [2.1, 1, .95] }), sball(.17, .3, .82, 0, 0, { scale: [1, 1.1, .95] }), sball(.17, -.3, .82, 0, 0, { scale: [1.1, 1, 1] }),
  scap([.36, .92, 0], [.52, 1.2, 0], .1), scap([.52, 1.2, 0], [.56, 1.26, 0], .085), sball(.09, .58, 1.25, 0, 0, { scale: [1.2, 1, .85] }), scap([.6, 1.24, 0], [.76, 1.1, 0], .065), sball(.07, .77, 1.08, 0, 0, { scale: [1, .9, .9] }),
  ...[-1, 1].flatMap(s => [S(cone(.03, .09, .55, 1.32, s * .045, 0, { rot: [s * -.3, 0, -.3] })), ball(.018, .67, 1.22, s * .06, 2, { seg: 8 }), ball(.012, .82, 1.07, s * .04, 2, { seg: 6 })]),
  ...Array.from({ length: 9 }, (_, i) => { const t = i / 8, x = .36 + t * .2, y = .98 + t * .3; return blade([[x - .05, y, 0], [x - .1, y + .02, 0], [x - .14, y - .02 + (i % 2) * .02, 0]], .05, 1, { normal: [.4, 1, 0], sides: 6, thin: .3 }); }),
  ...[[.3, .1, 1], [.3, -.1, 1], [-.32, .1, -1], [-.32, -.1, -1]].flatMap(([x, z, k]) => [scap([x, .75, z], [x + k * .02, .42, z], .055), scap([x + k * .02, .42, z], [x, .1, z], .04), cylT(.045, .05, .08, x, .04, z, 3, { seg: 12 })]),
  sweep([[-.48, .9, 0], [-.58, .8, 0], [-.62, .6, 0], [-.6, .42, .02]], [.04, .05, .045, .02], 1, { sides: 10, smooth: 3 })], { blend: .05 });

// ================================================================ what players ask for in games: traps, pickups, goals, gear, beasts
// a coil: n turns of r round the upright axis from y0 to y1, as short capsules
// a closed outline made smooth (Catmull-Rom round the loop, k points a side; smooth() is for a lathe's open one, x >= 0)
const loop = (p, k = 3) => p.flatMap((b, i) => { const a = p[(i - 1 + p.length) % p.length], c = p[(i + 1) % p.length], d = p[(i + 2) % p.length]; return Array.from({ length: k }, (_, j) => { const t = j / k, t2 = t * t, t3 = t2 * t; return [0, 1].map(q => +(.5 * (2 * b[q] + (c[q] - a[q]) * t + (2 * a[q] - 5 * b[q] + 4 * c[q] - d[q]) * t2 + (3 * b[q] - a[q] - 3 * c[q] + d[q]) * t3)).toFixed(4)); }); });
const coil = (r, y0, y1, n, w, slot = 0) => { const k = n * 12, p = i => [Math.cos(i / 12 * 2 * PI) * r, y0 + (y1 - y0) * i / k, Math.sin(i / 12 * 2 * PI) * r]; return Array.from({ length: k }, (_, i) => cap(p(i), p(i + 1), w, slot)); };
T('throne', 'home', 1.6, ['throne', 'thrones', 'kings chair', 'royal chair', 'royal throne'], [m('wood', '#5a2a14'), m('fabric', '#9a1a2a'), m('brushed', '#e2b84b')], [
  box(.8, .42, .7, 0, .21, 0), box(.66, .1, .58, 0, .47, .04, 1, { round: .04 }), box(.84, 1.05, .12, 0, .95, -.31), box(.6, .72, .05, 0, .92, -.24, 1, { round: .02 }),
  ...[-1, 1].flatMap(s => [box(.1, .24, .64, s * .42, .58, .02), ball(.06, s * .42, 1.52, -.31, 2), ball(.04, s * .42, .72, .32, 2)]), box(.88, .05, .15, 0, 1.46, -.31, 2), ball(.08, 0, 1.6, -.31, 2)]);
T('coffin', 'places', 2, ['coffin', 'coffins', 'casket', 'sarcophagus'], [m('wood', '#4a2a1a'), m('brushed', '#c8a040'), m('wood', '#341c10')], [
  ext([[-.11, -.5], [.11, -.5], [.21, .2], [.15, .5], [-.15, .5], [-.21, .2]], .2, 0, .1, 0, 0, { rot: [-PI / 2, 0, 0], bevel: .012 }),
  ext([[-.125, -.52], [.125, -.52], [.23, .2], [.165, .52], [-.165, .52], [-.23, .2]], .05, 0, .225, 0, 2, { rot: [-PI / 2, 0, 0], bevel: .012 }),
  box(.04, .02, .34, 0, .26, -.12, 1), box(.18, .02, .04, 0, .26, -.2, 1)]);   // (the body, a lid wider than it, a cross)
T('cage', 'places', 1, ['cage', 'cages', 'birdcage', 'bird cage', 'jail cell', 'prison cell'], [m('gunmetal', '#2a2c30')], [
  cyl(.42, .06, 0, .03, 0), ...ring(14, a => cap([Math.cos(a) * .38, .05, Math.sin(a) * .38], [Math.cos(a) * .38, .82, Math.sin(a) * .38], .012)),
  ...ring(8, a => cap([Math.cos(a) * .38, .82, Math.sin(a) * .38], [0, 1.02, 0], .012)), tor(.38, .015, 0, .82, 0, 0), tor(.38, .012, 0, .44, 0, 0), tor(.06, .012, 0, 1.08, 0, 0, { rot: [PI / 2, 0, 0] })]);
T('bear trap', 'tools', .5, ['bear trap', 'trap', 'traps', 'snare', 'jaw trap', 'spring trap'], [m('rust', '#6a3a22'), m('gunmetal', '#3a3c40')], [
  tor(.32, .03, 0, .03, 0, 0), cyl(.11, .025, 0, .02, 0, 1), ...ring(18, a => cone(.03, .12, Math.cos(a) * .32, .11, Math.sin(a) * .32, 1)),
  cap([-.32, .03, 0], [-.6, .03, 0], .025), cap([.32, .03, 0], [.6, .03, 0], .025), cap([0, .03, 0], [0, .03, .55], .01, 1), tor(.04, .01, 0, .03, .58, 1)]);
T('spikes', 'places', 1, ['spikes', 'spike', 'spike trap', 'floor spikes', 'spiky floor', 'spike pit'], [m('gunmetal', '#3a3c40'), m('brushed', '#c8ced6')], [
  box(1, .06, 1, 0, .03, 0), ...[-.36, -.12, .12, .36].flatMap(x => [-.36, -.12, .12, .36].map(z => cone(.07, .32, x, .22, z, 1)))]);
T('fishing rod', 'sports', 2, ['fishing rod', 'fishing pole', 'rod and reel', 'fishing line'], [m('carbon', '#1a1a1c'), m('brushed', '#c8ced6'), m('wood', '#d8b080'), m('plastic', '#e0282a'), m('fabric', '#f4f4f4')], (() => {
  const d = [.22 / Math.hypot(.22, .98), .98 / Math.hypot(.22, .98)], at = t => [d[0] * t, .02 + d[1] * t, 0], o = { rot: [0, 0, -Math.atan2(d[0], d[1])] };
  return [cylT(.006, .016, .78, ...at(.62), 0, { ...o, seg: 10 }), cylT(.022, .026, .26, ...at(.15), 2, { ...o, seg: 14 }), cylT(.02, .024, .05, ...at(.04), 2, { ...o, seg: 14 }), cyl(.026, .03, ...at(.3), 1, { ...o, seg: 14 }),
    ...[.4, .55, .7, .84, .96].map((t, i) => { const p = at(t); return tor(.018 - i * .002, .003, p[0] + d[1] * .03, p[1] - d[0] * .03, 0, 1, { ...o, rot: [PI / 2, 0, o.rot[2]], seg: 4, tubSeg: 12 }); }),
    cyl(.012, .05, ...at(.24).map((v, i) => i === 0 ? v + .03 : v), 1, { rot: [0, 0, PI / 2], seg: 8 }), cyl(.055, .04, ...at(.24).map((v, i) => i === 0 ? v + .075 : v), 1, { rot: [0, 0, PI / 2], seg: 24 }),
    cyl(.045, .042, ...at(.24).map((v, i) => i === 0 ? v + .08 : v), 0, { rot: [0, 0, PI / 2], seg: 24 }), cap(at(.24).map((v, i) => i === 0 ? v + .1 : i === 2 ? .03 : v), at(.24).map((v, i) => i === 0 ? v + .1 : i === 1 ? v - .05 : i === 2 ? .05 : v), .006, 1),
    cap([.22, 1, 0], [.42, .33, 0], .002, 4), lathe(smooth([[0, 0], [.03, .015], [.035, .035], [0, .036]], 2), 4, { seg: 16, at: [.42, .26, 0] }), lathe(smooth([[0, .036], [.035, .037], [.028, .06], [0, .072]], 2), 3, { seg: 16, at: [.42, .26, 0] })];
})());
T('submarine', 'places', 30, ['submarine', 'submarines', 'sub', 'u boat', 'u-boat'], [m('hull', '#3a4048'), m('gunmetal', '#2a2c30'), GLASS('#9ad0e0', .6), m('brushed', '#c8a040'), m('paint', '#c8342a')], [
  lathe(smooth([[0, -.55], [.03, -.52], [.07, -.44], [.12, -.32], [.16, -.16], [.17, 0], [.17, .25], [.15, .38], [.11, .46], [.05, .5], [0, .51]], 3), 0, { seg: 36, rot: [0, 0, -PI / 2], at: [0, .22, 0] }),
  box(.5, .02, .08, .05, .39, 0, 1, { round: .005 }), box(.24, .18, .08, .12, .47, 0, 0, { round: .04 }), box(.24, .025, .085, .12, .555, 0, 1, { round: .01 }),
  ...[-1, 1].map(s => ext([[0, 0], [.08, 0], [.06, .1], [0, .1]], .008, .14, .5, s * .045, 0, { rot: [s * PI / 2, 0, 0], bevel: .002 })),
  cap([.06, .56, 0], [.06, .68, 0], .01, 1), cap([.06, .68, 0], [.11, .68, 0], .01, 1), cap([.16, .56, 0], [.16, .63, 0], .008, 1), cyl(.035, .015, -.2, .395, 0, 1, { seg: 16 }),
  ...ring(4, a => ext([[0, 0], [.14, 0], [.12, .1], [.04, .1]], .012, -.5, .22, 0, 0, { rot: [a + PI / 4, 0, 0], bevel: .003 })), cyl(.025, .05, -.58, .22, 0, 1, { rot: [0, 0, PI / 2], seg: 12 }),
  ...ring(5, a => ext([[0, 0], [.09, -.02], [.1, .02], [.01, .03]], .006, -.61, .22, 0, 3, { rot: [a, 0, 0], bevel: .002 })), ball(.02, -.62, .22, 0, 3, { seg: 10 }),
  ...[-.25, -.1, .05, .2, .33].flatMap(x => [1, -1].flatMap(s => [ball(.028, x, .25, s * .168, 2, { scale: [1, 1, .4], seg: 12 }), tor(.03, .006, x, .25, s * .168, 3, { rot: [PI / 2, 0, 0], tubSeg: 16, seg: 4 })])), box(.012, .03, .3, .42, .25, 0, 4, { round: 0 })]);
T('first aid kit', 'home', .4, ['first aid kit', 'first aid', 'medkit', 'med kit', 'medikit', 'health pack', 'health kit', 'medical kit', 'medpack'], [m('plastic', '#f4f2ee'), m('plastic', '#d8282a')], [
  box(.8, .55, .32, 0, .3, 0, 0, { round: .06 }), box(.3, .09, .02, 0, .32, .165, 1), box(.09, .3, .02, 0, .32, .165, 1), tor(.13, .028, 0, .58, 0, 1, { arc: PI, rot: [-PI / 2, 0, 0] }), box(.82, .03, .34, 0, .44, 0, 1, { round: .01 })]);
T('syringe', 'home', .15, ['syringe', 'injection', 'vaccine', 'hypodermic'], [GLASS('#e8f0f4', .4), m('plastic', '#3ac8e8', { transparent: true, opacity: .8 }), m('brushed', '#c8ced6'), m('plastic', '#f4f4f4')], [
  cyl(.08, .55, 0, .48, 0), cyl(.065, .32, 0, .37, 0, 1), cylT(.02, .06, .05, 0, .19, 0, 3), cap([0, .19, 0], [0, 0, 0], .006, 2), cap([0, .75, 0], [0, .95, 0], .015, 3), cyl(.07, .02, 0, .95, 0, 3), box(.24, .02, .03, 0, .76, 0, 3)]);
T('ammo box', 'tools', .4, ['ammo box', 'ammo crate', 'ammo', 'ammunition', 'ammo pack', 'bullets', 'bullet box'], [m('paint', '#4a5a32'), m('gunmetal', '#2a2c30'), m('paint', '#e8c020'), m('brushed', '#d4a537')], [
  box(.9, .5, .4, 0, .25, 0, 0, { round: .03 }), box(.92, .06, .42, 0, .5, 0, 1), cap([-.15, .58, 0], [.15, .58, 0], .02, 1), box(.5, .07, .02, 0, .3, .2, 2), ...[-.3, .3].map(x => box(.06, .1, .04, x, .44, .21, 1))]);
T('jetpack', 'space', .6, ['jetpack', 'jet pack', 'rocket pack', 'rocket backpack'], [m('brushed', '#c8ced6'), m('leather', '#3a2a1a'), m('gunmetal', '#2a2c30'), m('crystal', '#f8a030', { glow: 2.5 }), m('paint', '#c8242a'), m('crystal', '#ffe080', { glow: 3 })], [
  ...[-1, 1].flatMap(s => [cap([s * .15, .5, 0], [s * .15, .95, 0], .13), lathe(smooth([[0, 0], [.09, 0], [.07, .04], [.06, .1], [0, .1]], 2), 2, { seg: 20, at: [s * .15, .27, 0] }), ...[.62, .82].map(y => tor(.131, .01, s * .15, y, 0, 2, { tubSeg: 28, seg: 6 })),
    S(cone(.07, .26, s * .15, .3, 0, 3, { rot: [PI, 0, 0] })), S(cone(.035, .16, s * .15, .29, 0, 5, { rot: [PI, 0, 0] })), ext([[0, 0], [.12, 0], [.04, .16], [0, .16]].map(([x, y]) => [s * x, y]), .015, s * .27, .42, 0, 4, { bevel: .004 }), ball(.05, s * .15, 1.06, 0, 4, { scale: [1, .5, 1], seg: 14 })]),
  box(.5, .55, .08, 0, .72, .16, 1, { round: .03 }), box(.12, .3, .1, 0, .72, 0, 2), ...[-1, 1].map(s => sweep([[s * .18, .98, .18], [s * .2, 1.06, .3], [s * .22, .7, .36], [s * .22, .45, .25]], .025, 1, { flat: [1, .3], sides: 8, smooth: 3, normal: [0, 0, 1] })),
  ...[-1, 1].flatMap(s => [cap([s * .28, .6, 0], [s * .34, .55, .2], .015, 2), box(.06, .05, .08, s * .34, .55, .24, 4, { round: .01 })]), box(.1, .06, .02, 0, .6, .205, 2, { round: .005 })], { blend: .02 });
T('hoverboard', 'toys', 1, ['hoverboard', 'hover board', 'flying skateboard', 'hover skateboard'], [m('paint', '#e8478a', { gloss: .7 }), m('gunmetal', '#2a2c30'), m('crystal', '#4ad8ff', { glow: 2 }), m('rubber', '#1a1a1c')], [
  sweep([[-.5, .34, 0], [-.44, .31, 0], [-.3, .3, 0], [.3, .3, 0], [.44, .31, 0], [.5, .34, 0]], [.08, .13, .15, .15, .13, .08], 0, { flat: [1, .16], sides: 28, smooth: 4, normal: [0, 1, 0] }),
  ...[-1, 1].flatMap(s => [cyl(.11, .05, s * .3, .255, 0, 1, { seg: 32 }), cyl(.085, .012, s * .3, .226, 0, 2, { seg: 32 }), tor(.1, .008, s * .3, .232, 0, 2, { seg: 4, tubSeg: 32 }), box(.2, .006, .2, s * .26, .326, 0, 3, { round: .02 })]),
  box(.7, .01, .015, 0, .3, .15, 2, { round: 0 }), box(.7, .01, .015, 0, .3, -.15, 2, { round: 0 })]);
T('laser sword', 'treasure', 1.1, ['laser sword', 'energy sword', 'plasma sword', 'light sword', 'beam sword', 'lightsaber', 'light saber', 'laser blade'], [m('brushed', '#c8ced6'), m('crystal', '#4ad8ff', { glow: 3 }), m('gunmetal', '#2a2c30'), m('paint', '#c82a1e', { glow: .6 })], [
  lathe([[0, 0], [.04, 0], [.046, .015], [.04, .03], [.04, .22], [.046, .24], [.05, .27], [.056, .31], [.044, .32], [.03, .32], [0, .32]], 0, { seg: 24 }),
  ...[.06, .085, .11, .135, .16, .185].map(y => tor(.041, .007, 0, y, 0, 2, { tubSeg: 24, seg: 6 })), box(.02, .03, .015, 0, .205, .045, 3, { round: 0 }), box(.03, .012, .012, 0, .27, .052, 2, { round: 0 }),
  cap([0, .32, 0], [0, 1.1, 0], .028, 1, { seg: 16 })]);
T('power up', 'toys', .5, ['power up', 'power-up', 'powerup', 'power ups', 'bonus box', 'boost', 'mystery box', 'lucky box'], [m('crystal', '#f8c83a', { glow: .8 }), m('plastic', '#ffffff', { glow: 1.5 })], [
  box(.6, .6, .6, 0, .55, 0, 0, { round: .1 }), { puff: star(5, .2, .09), depth: .04, slot: 1, at: [0, .55, .31] }, { puff: star(5, .2, .09), depth: .04, slot: 1, at: [0, .55, -.31], rot: [0, PI, 0] }]);
T('spring', 'tools', .3, ['spring', 'springs', 'coil', 'coil spring', 'bounce spring', 'metal spring'], [m('brushed', '#c8ced6')], [...coil(.3, .04, .96, 6, .035)]);
T('jump pad', 'places', 1.2, ['jump pad', 'launch pad', 'bounce pad', 'boost pad', 'speed pad', 'booster pad', 'jump platform'], [m('gunmetal', '#3a3c40'), m('crystal', '#3ae87a', { glow: 2 }), m('plastic', '#f4f4f4', { glow: 1 })], [
  cyl(.5, .08, 0, .04, 0, 0, { seg: 40 }), cyl(.4, .02, 0, .09, 0, 1, { seg: 40 }), tor(.46, .02, 0, .085, 0, 1),
  ext([[-.18, -.08], [0, .1], [.18, -.08], [.18, .02], [0, .2], [-.18, .02]], .02, 0, .11, 0, 2, { rot: [-PI / 2, 0, 0], bevel: 0 })]);
T('trampoline', 'sports', 3, ['trampoline', 'trampolines', 'bouncy bed'], [m('paint', '#2a6ab8'), m('rubber', '#1a1a1c'), m('gunmetal', '#5a6068')], [
  tor(.46, .035, 0, .35, 0, 0, { tubSeg: 48 }), cyl(.43, .01, 0, .35, 0, 1, { seg: 40 }), ...ring(6, a => cap([Math.cos(a) * .44, .33, Math.sin(a) * .44], [Math.cos(a) * .48, 0, Math.sin(a) * .48], .018, 2))]);
T('checkpoint flag', 'places', 2, ['checkpoint', 'checkpoint flag', 'save point', 'respawn point', 'goal flag', 'checkpoints'], [m('brushed', '#c8ced6'), m('fabric', '#2ac84a'), m('crystal', '#8af8a0', { glow: 2 })], [
  cyl(.15, .05, 0, .025, 0), cyl(.015, 1, 0, .5, 0), ball(.035, 0, 1.02, 0, 2), { puff: [[0, 0], [.4, .1], [0, .24]], depth: .02, slot: 1, at: [.01, .72, 0] }, tor(.16, .012, 0, .055, 0, 2)]);
T('finish line', 'places', 6, ['finish line', 'finishing line', 'start line', 'starting line', 'finish banner', 'finish arch', 'race finish', 'start gate'], [m('paint', '#e8ecf0'), m('fabric', '#18181c'), m('fabric', '#f4f4f4'), m('fabric', '#e8343a'), m('fabric', '#2a6ab8'), m('fabric', '#f0c020')], [
  ...[-1, 1].flatMap(s => [cyl(.02, .9, s * .5, .45, 0, 0, { seg: 12 }), cylT(.04, .06, .05, s * .5, .025, 0, 1, { seg: 12 }), ball(.03, s * .5, .91, 0, 0, { seg: 10 })]), box(1.04, .2, .015, 0, .84, 0, 1, { round: .003 }),
  ...Array.from({ length: 20 }, (_, i) => box(.1, .1, .02, -.45 + (i % 10) * .1, .89 - Math.floor(i / 10) * .1, 0, (i + Math.floor(i / 10)) % 2 ? 1 : 2, { round: 0 })), ...[-.48, .48].flatMap(x => [.93, .75].map(y => tor(.008, .003, x, y, .012, 0, { rot: [PI / 2, 0, 0], tubSeg: 8, seg: 4 }))),
  ...Array.from({ length: 40 }, (_, i) => box(.05, .004, .05, -.475 + (i % 20) * .05, .002, -.025 + Math.floor(i / 20) * .05, (i + Math.floor(i / 20)) % 2 ? 1 : 2, { round: 0 })),
  sweep([[-.5, .91, 0], [-.25, .95, 0], [0, .965, 0], [.25, .95, 0], [.5, .91, 0]].map(([x, y, z]) => [x, y + .03, z]), .003, 1, { sides: 4, smooth: 3 }),
  ...Array.from({ length: 11 }, (_, i) => { const x = -.45 + i * .09, y = .94 + .03 * (1 - (x / .5) ** 2) + .03; return ext([[-.03, 0], [.03, 0], [0, -.07]], .004, x, y, 0, 3 + (i % 3), { bevel: 0 }); })]);
T('goal', 'sports', 4, ['goal', 'goals', 'football goal', 'soccer goal', 'goal posts', 'goalposts', 'hockey goal', 'goal net'], [m('paint', '#f4f4f4'), m('fabric', '#f4f4f4', { transparent: true, opacity: .45 })], [
  cap([-.5, 0, 0], [-.5, .5, 0], .02), cap([.5, 0, 0], [.5, .5, 0], .02), cap([-.5, .5, 0], [.5, .5, 0], .02), cap([-.5, .5, -.25], [.5, .5, -.25], .012), cap([-.5, 0, -.35], [.5, 0, -.35], .012),
  box(1, .004, .25, 0, .5, -.125, 1), box(1, .52, .004, 0, .25, -.3, 1, { rot: [-.2, 0, 0] }), ...[-1, 1].map(s => box(.004, .5, .3, s * .5, .25, -.15, 1))]);
T('target', 'sports', 1, ['target', 'targets', 'archery target', 'bullseye', 'bulls eye', 'dartboard', 'dart board', 'practice target', 'shooting target'], [m('fabric', '#f4f2ee'), m('fabric', '#d8282a'), m('wood', '#7a4e2a')], [
  ...[[.42, .05, 0], [.32, .055, 1], [.22, .06, 0], [.11, .065, 1]].map(([r, d, s]) => cyl(r, d, 0, .55, 0, s, { rot: [PI / 2, 0, 0], seg: 40 })),
  cap([0, .7, -.04], [0, 0, -.35], .025, 2), cap([-.2, .4, -.04], [-.35, 0, .05], .025, 2), cap([.2, .4, -.04], [.35, 0, .05], .025, 2)]);
T('pearl', 'treasure', .2, ['pearl', 'pearls', 'pearl in a clam', 'clam with a pearl', 'oyster pearl'], [m('plastic', '#c8a8b8'), m('plastic', '#f6f2ee', { rough: .15, clear: 1 }), m('plastic', '#ecdce4', { rough: .2, clear: 1 })], [
  lathe(smooth([[0, 0], [.25, .02], [.4, .07], [.46, .12], [.44, .13], [.38, .09], [.22, .05], [0, .04]], 2), 0, { seg: 48, ribs: 16, rib: .07, ribSharp: 1, scale: [1, 1, .9] }),
  lathe(smooth([[0, .036], [.22, .046], [.38, .085], [.43, .12], [0, .12]], 2), 2, { seg: 40, scale: [1, .5, .9], at: [0, .018, 0] }),
  lathe(smooth([[0, 0], [.25, .02], [.4, .07], [.46, .12], [.44, .13], [.38, .09], [.22, .05], [0, .04]], 2), 0, { seg: 48, ribs: 16, rib: .07, ribSharp: 1, scale: [1, 1, .9], at: [0, .46, -.55], rot: [1.2, 0, 0] }),
  ball(.12, 0, .17, .04, 1, { seg: 28 })]);
T('scorpion', 'animals', .2, ['scorpion', 'scorpions'], [m('skin', '#3a2418'), m('plastic', '#1a1a1c')], [
  sball(.2, 0, .18, .1, 0, { scale: [1, .5, 1.4] }), ...[0, 1, 2, 3, 4].map(i => { const p = j => [0, .18 + Math.sin(j * .55) * .42, -.12 - Math.sin(j * .55 + .6) * .3 + j * .02]; return scap(p(i), p(i + 1), .065 - i * .007); }),
  S(cone(.035, .12, 0, .58, .12, 0, { rot: [2.4, 0, 0] })), ...[-1, 1].flatMap(s => [scap([s * .12, .17, .32], [s * .25, .17, .5], .04), sball(.08, s * .27, .17, .58, 0, { scale: [1, .6, 1.5] }), ...[0, 1, 2, 3].flatMap(i => { const a = -.5 + i * .4, dx = s * Math.cos(a), dz = Math.sin(a), b = [s * .14, .15, .2 - i * .09], k = [b[0] + dx * .14, .26, b[2] - dz * .14], f = [b[0] + dx * .3, 0, b[2] - dz * .3]; return [cap(b, k, .02), cap(k, f, .014)]; }), ...[-1, 1].map(k => S(cone(.025, .12, s * .27 + k * .03, .17, .72, 0, { rot: [PI / 2, 0, -k * s * .3], seg: 8 })))]),
  ball(.02, -.05, .26, .38, 1), ball(.02, .05, .26, .38, 1)], { blend: .04 });
T('t rex', 'animals', 6, ['t rex', 'trex', 't-rex', 'tyrannosaurus', 'tyrannosaurus rex', 'dinosaur', 'dinosaurs', 'dino', 'raptor', 'velociraptor'], [m('skin', '#4a7a3a'), m('skin', '#c8c08a'), m('plastic', '#f4f0e0'), m('plastic', '#1a1a1c')], [
  sball(.24, 0, .58, 0, 0, { scale: [1.5, 1, .9] }), scap([.25, .66, 0], [.42, .86, 0], .13), sbox(.34, .17, .2, .56, .92, 0, 0, { round: .07 }), sbox(.26, .06, .16, .55, .81, 0, 0, { round: .03 }),
  scap([-.3, .62, 0], [-.75, .5, 0], .14), scap([-.75, .5, 0], [-1.05, .42, 0], .06), ...[-1, 1].flatMap(z => [scap([-.05, .52, z * .14], [.02, .28, z * .16], .11), scap([.02, .28, z * .16], [-.04, .04, z * .16], .06), sbox(.16, .04, .1, .03, .02, z * .16, 0, { round: .02 }), scap([.28, .6, z * .1], [.38, .52, z * .14], .025)]),
  sball(.18, .1, .5, 0, 1, { scale: [1.3, .9, .7] }), ...[.45, .52, .59, .66].map(x => S(cone(.012, .04, x, .85, .075, 2, { rot: [PI, 0, 0] }))), ...[.45, .52, .59, .66].map(x => S(cone(.012, .04, x, .85, -.075, 2, { rot: [PI, 0, 0] }))), ball(.025, .58, 1.0, .09, 3), ball(.025, .58, 1.0, -.09, 3), ...[-1, 1].flatMap(z => [sball(.04, .56, 1.04, z * .08, 0, { scale: [1.6, .6, 1] }), ball(.014, .72, .98, z * .05, 3, { seg: 6 }), ...[-1, 0, 1].map(k => S(cone(.018, .07, .1, .03, z * .16 + k * .04, 2, { rot: [0, 0, -PI / 2], seg: 6 })))])], { blend: .05 });
T('long neck dinosaur', 'animals', 15, ['brontosaurus', 'diplodocus', 'brachiosaurus', 'apatosaurus', 'sauropod', 'long neck dinosaur', 'long necked dinosaur'], [m('skin', '#6a7a5a'), m('skin', '#b8b098'), m('plastic', '#1a1a1c')], [
  sball(.3, 0, .55, 0, 0, { scale: [1.5, 1, 1] }), scap([.3, .65, 0], [.55, 1.0, 0], .12), scap([.55, 1.0, 0], [.62, 1.25, 0], .08), sball(.07, .68, 1.27, 0, 0, { scale: [1.5, .9, .9] }),
  scap([-.35, .6, 0], [-.8, .45, 0], .11), scap([-.8, .45, 0], [-1.1, .3, 0], .04), ...[[.25, .18], [.25, -.18], [-.25, .18], [-.25, -.18]].map(([x, z]) => scap([x, .45, z], [x, .03, z], .09)), sball(.22, 0, .42, 0, 1, { scale: [1.4, .6, .8] }), ball(.018, .72, 1.3, .05, 2), ball(.018, .72, 1.3, -.05, 2), ...[[.25, .18], [.25, -.18], [-.25, .18], [-.25, -.18]].flatMap(([x, z]) => [-1, 0, 1].map(k => ball(0.0288, x + 0.0828, .035, z + k * .045, 1, { seg: 8, scale: [.8, .7, 1] })))], { blend: .06 });
T('griffin', 'animals', 2.5, ['griffin', 'griffins', 'gryphon', 'griffon', 'hippogriff'], [m('fabric', '#c89a5a'), m('fabric', '#f2ede2'), m('plastic', '#e8b030'), m('fabric', '#7a5a3a'), m('plastic', '#1a1a1c')], [
  sball(.26, -.05, .55, 0, 0, { scale: [1.6, .85, .85] }), ...[[.3, .12], [.3, -.12], [-.38, .12], [-.38, -.12]].map(([x, z]) => scap([x, .48, z], [x, .04, z], .06)), ...[.12, -.12].map(z => sball(.05, .33, .03, z, 2, { scale: [1.4, .6, 1] })),
  scap([.3, .62, 0], [.48, .86, 0], .12, 1), sball(.13, .52, .92, 0, 1), S(cone(.05, .14, .68, .88, 0, 2, { rot: [0, 0, -2.1] })), scap([-.45, .58, 0], [-.8, .42, 0], .025), sball(.05, -.82, .4, 0, 3),
  ...[-1, 1].map(s => S(ext(loop([[0, 0], [.15, .3], [-.05, .7], [-.3, .62], [-.45, .38], [-.25, .12]], 2), .035, .05, .66, s * .16, 3, { rot: [s * .55, 0, 0] }))), ball(.022, .6, .97, .07, 4), ball(.022, .6, .97, -.07, 4)], { blend: .05 });
T('hydra', 'animals', 5, ['hydra', 'hydras', 'three headed dragon', 'many headed dragon', 'three headed snake', 'multi headed dragon'], [m('scales', '#3a7a4a'), m('skin', '#c8c08a'), m('plastic', '#f8d030')], [
  sball(.32, 0, .45, 0, 0, { scale: [1.3, .9, 1] }), scap([-.35, .4, 0], [-.85, .2, 0], .1), scap([-.85, .2, 0], [-1.05, .15, .1], .04), ...[[-.5, 0], [0, 0], [.5, 0]].map(([z]) => z).flatMap((z, i) => {
    const tip = [.55, 1.05 + (i === 1 ? .15 : 0), z * .9]; return [scap([.2, .6, z * .4], [.4, .85, z * .7], .09), scap([.4, .85, z * .7], tip, .07), sbox(.22, .1, .12, tip[0] + .08, tip[1] + .02, tip[2], 0, { round: .04 }), ball(.022, tip[0] + .1, tip[1] + .08, tip[2] + .05, 2), ball(.022, tip[0] + .1, tip[1] + .08, tip[2] - .05, 2)];
  }), ...[[.2, .2], [.2, -.2], [-.25, .2], [-.25, -.2]].map(([x, z]) => scap([x, .35, z], [x, .03, z], .08)), sball(.24, .05, .35, 0, 1, { scale: [1.2, .6, .8] })], { blend: .05 });
T('katana', 'treasure', 1, ['katana', 'katanas', 'samurai sword', 'japanese sword', 'ninja sword', 'tachi'], [m('brushed', '#d8dde2'), m('gunmetal', '#2a2c30'), m('fabric', '#1a1a24'), m('brushed', '#c8a040'), m('brushed', '#f4f6f8', { gloss: .9 }), m('plastic', '#ece6d8')], [
  ext([...Array.from({ length: 9 }, (_, i) => { const t = i / 8; return [-.016 + .05 * t * t, .3 + .68 * t]; }), [.04, 1.0], ...Array.from({ length: 9 }, (_, i) => { const t = 1 - i / 8; return [.02 + .05 * t * t - .004 * t, .3 + .66 * t]; })], .008, 0, 0, 0, 0, { bevel: .003 }),
  ext([...Array.from({ length: 9 }, (_, i) => { const t = i / 8; return [.008 + .05 * t * t + .004 * Math.sin(i * 2.1), .31 + .65 * t]; }), ...Array.from({ length: 9 }, (_, i) => { const t = 1 - i / 8; return [.019 + .05 * t * t - .004 * t, .31 + .65 * t]; })], .0095, 0, 0, 0, 4, { bevel: .001 }),
  box(.05, .03, .016, .002, .315, 0, 3, { round: .004 }), ext(around(8, (a, i) => i % 2 ? .056 : .068), .012, 0, 0, 0, 1, { rot: [-PI / 2, 0, 0], at: [0, .298, 0], bevel: .003 }), tor(.062, .004, 0, .298, 0, 3, { tubSeg: 32, seg: 4 }),
  cylT(.023, .026, .25, 0, .165, 0, 5, { seg: 12, scale: [1, 1, .75] }),
  sweep(helix(30, 3, .026, .024, .045, .285), .007, 2, { sides: 5, smooth: 2 }), sweep(helix(30, -3, .026, .024, .045, .285, PI), .007, 2, { sides: 5, smooth: 2 }),
  ball(.012, .022, .16, .012, 3, { seg: 8, scale: [1, 1.8, .6] }), lathe([[0, 0], [.028, 0], [.03, .02], [.028, .04], [0, .04]], 1, { seg: 16, at: [0, .01, 0], scale: [1, 1, .75] }), cyl(.028, .012, 0, .292, 0, 1, { seg: 16, scale: [1, 1, .75] })]);
T('scythe', 'tools', 1.8, ['scythe', 'scythes', 'sickle', 'reaper scythe', 'grim reaper scythe'], [m('wood', '#5a3a22'), m('gunmetal', '#4a4e54')], [
  cap([0, 0, 0], [.06, 1, 0], .02), cap([.03, .5, 0], [.12, .52, 0], .015), ext(loop([[.07, .99], [-.15, 1.01], [-.38, .93], [-.54, .74], [-.36, .85], [-.14, .9], [.07, .93]]), .012, 0, 0, 0, 1, { bevel: .004 })]);
T('crossbow', 'treasure', .8, ['crossbow', 'crossbows', 'cross bow', 'arbalest'], [m('wood', '#6a4426', { gloss: .5 }), m('gunmetal', '#3a3c40'), m('fabric', '#e8e0d0'), m('brushed', '#c8ced6'), m('fabric', '#c8343a')], [
  ext([[-.48, .36], [-.48, .5], [-.3, .52], [.44, .53], [.44, .48], [-.06, .47], [-.1, .4], [-.14, .33], [-.2, .33], [-.22, .42], [-.3, .44], [-.44, .36]], .06, 0, 0, 0, 0, { bevel: .012 }),
  box(.52, .012, .016, .17, .536, 0, 1, { round: 0 }), box(.08, .05, .07, .4, .5, 0, 1, { round: .01 }), box(.05, .04, .07, .02, .54, 0, 1, { round: .01 }),
  sweep([[.33, .52, -.42], [.38, .52, -.26], [.41, .52, 0], [.38, .52, .26], [.33, .52, .42]], [.012, .02, .026, .02, .012], 1, { flat: [1, .5], sides: 12, smooth: 4, normal: [0, 1, 0] }),
  ...[-1, 1].map(s => cap([.33, .52, s * .42], [.04, .545, 0], .004, 2)), tor(.07, .009, .5, .5, 0, 1, { rot: [0, 0, PI / 2], tubSeg: 24, seg: 6, scale: [1, 1, 1] }),
  sweep([[-.08, .44, 0], [-.07, .4, 0], [-.04, .38, 0]], .01, 1, { sides: 6, smooth: 2 }),
  cap([.04, .555, 0], [.5, .555, 0], .008, 3), cone(.016, .05, .5, .555, 0, 3, { rot: [0, 0, -PI / 2], seg: 8 }), ...[0, 2.1, 4.2].map(a => ext([[0, 0], [.07, 0], [.07, .022], [.02, .03]], .004, .05, .555, 0, 4, { rot: [a, 0, 0], bevel: 0 }))]);
T('armour', 'clothes', 1.8, ['armour', 'armor', 'suit of armour', 'suit of armor', 'knight armour', 'knight armor', 'plate armour', 'plate armor', 'breastplate', 'chestplate', 'chest plate', 'body armour'], [m('brushed', '#c8ced6'), m('gunmetal', '#1e2024'), m('fabric', '#9a1a2a')], [
  box(.36, .4, .24, 0, 1.24, 0, 0, { round: .11 }), box(.32, .2, .2, 0, .96, 0, 0, { round: .06 }), cap([0, 1.56, 0], [0, 1.66, 0], .11), box(.16, .02, .02, 0, 1.62, .11, 1), S(cone(.03, .2, 0, 1.82, -.04, 2, { rot: [-.4, 0, 0] })),
  ...[-1, 1].flatMap(s => [ball(.1, s * .24, 1.42, 0), cap([s * .26, 1.38, 0], [s * .3, 1.02, 0], .06), cap([s * .3, 1.02, 0], [s * .3, .78, .06], .05), ball(.055, s * .3, .74, .08), cap([s * .1, .9, 0], [s * .1, .5, 0], .075), cap([s * .1, .5, 0], [s * .1, .1, 0], .06), box(.11, .07, .22, s * .1, .035, .04, 0, { round: .03 }), ball(.06, s * .1, .5, .03)]),
  box(.6, .04, .3, 0, .02, -.02, 1)]);
T('cloak', 'clothes', 1.4, ['cloak', 'cloaks', 'cape', 'capes', 'robe', 'hooded cloak', 'wizard robe', 'mantle', 'poncho'], [m('fabric', '#4a2a6a'), m('brushed', '#e2b84b'), m('fabric', '#8a1a2a')], [
  lathe(smooth([[0, .98], [.13, .97], [.17, .88], [.2, .72], [.3, .3], [.38, .02], [.35, 0], [.27, .3], [.17, .72], [.14, .86], [.1, .92], [0, .92]], 3), 0, { seg: 48, ribs: 14, rib: .06 }),
  lathe(smooth([[0, .02], [.36, .02], [.37, 0], [0, 0]], 2), 2, { seg: 48, ribs: 14, rib: .06 }), ball(.13, 0, .98, -.06, 0, { scale: [1, 1.1, 1] }), sball(.15, 0, 1.0, -.1, 0, { scale: [1.05, 1.15, 1], cut: false }),
  tor(.2, .02, 0, .9, .0, 0, { tubSeg: 32, seg: 6, scale: [1, 1, .8] }), ...[-1, 1].map(s => ext(around(12, () => .035), .015, s * .06, .84, .17, 1, { bevel: .004 })), sweep([[-.06, .84, .18], [0, .8, .2], [.06, .84, .18]], .004, 1, { sides: 4, smooth: 2 })]);
T('boomerang', 'toys', .4, ['boomerang', 'boomerangs'], [m('wood', '#c88a4a', { gloss: .5 }), m('paint', '#c8343a'), m('paint', '#f4f0e4')], [
  sweep([[-.52, .26, 0], [-.36, .4, 0], [-.16, .54, 0], [0, .6, 0], [.16, .54, 0], [.36, .4, 0], [.52, .26, 0]], [.05, .07, .075, .075, .075, .07, .05], 0, { flat: [1, .3], sides: 20, smooth: 4, normal: [0, 0, 1] }),
  ...[-1, 1].flatMap(s => [.14, .3].map(t => box(.04, .15, .05, s * (.2 + t * .6), .58 - t * .8 + (t < .2 ? .02 : 0), 0, 1, { rot: [0, 0, s * (.6 + t)], round: .005 }))),
  ...Array.from({ length: 7 }, (_, i) => { const x = -.3 + i * .1; return cyl(.012, .05, x, .6 - .5 * x * x - .03, 0, 2, { rot: [PI / 2, 0, 0], seg: 10 }); })]);
T('slingshot', 'toys', .3, ['slingshot', 'sling shot', 'slingshots', 'sling'], [m('wood', '#7a4e2a'), m('rubber', '#c8343a'), m('leather', '#5a3a22')], [
  cap([0, 0, 0], [0, .45, 0], .045), cap([0, .45, 0], [-.18, .85, 0], .04), cap([0, .45, 0], [.18, .85, 0], .04), cap([-.18, .82, 0], [0, .72, .14], .012, 1), cap([.18, .82, 0], [0, .72, .14], .012, 1), box(.08, .05, .03, 0, .72, .15, 2, { round: .015 })]);
T('button', 'home', .3, ['button', 'buttons', 'big red button', 'red button', 'push button', 'arcade button', 'switch button'], [m('gunmetal', '#3a3c40'), m('plastic', '#e0282a', { clear: 1, rough: .2 }), m('paint', '#e8c020')], [
  box(.8, .25, .8, 0, .125, 0, 0, { round: .05 }), cyl(.3, .14, 0, .31, 0, 1, { seg: 36 }), tor(.33, .03, 0, .26, 0, 2)]);
T('shuriken', 'treasure', .12, ['shuriken', 'throwing star', 'ninja star', 'throwing stars'], [m('gunmetal', '#5a5e64'), m('brushed', '#c8ced6')], [{ extrude: star(4, .48, .14, 0, .5), depth: .04, slot: 0, bevel: .012, at: [0, 0, 0] }, cyl(.08, .05, 0, .5, 0, 1, { rot: [PI / 2, 0, 0] })]);
T('mine cart', 'places', 1.4, ['mine cart', 'minecart', 'mining cart', 'mine trolley', 'ore cart', 'mine wagon'], [m('rust', '#6a3a22'), m('gunmetal', '#2a2c30'), m('stone', '#26262a'), m('wood', '#5a3a22')], [
  ext([[-.36, .14], [.36, .14], [.48, .62], [-.48, .62]], .5, 0, 0, 0, 0, { bevel: .02 }), ...[-.26, .26].flatMap(x => [-.27, .27].flatMap(z => part('wheel', [cyl(.11, .05, x, .12, z, 1, { rot: [PI / 2, 0, 0] })]))),
  ...[0, 1, 2, 3, 4].map(i => sball(.12, -.3 + i * .15, .6, (i % 2 - .5) * .15, 2)), ...[-.22, .22].map(z => box(1.3, .04, .04, 0, .02, z, 1, { round: 0 })), ...[-.5, -.17, .17, .5].map(x => box(.1, .03, .6, x, .015, 0, 3, { round: 0 }))]);
// (a cut gem: a brilliant's eight-sided pavilion and crown, each face flat; 'a ruby' is a red one, the word map's)
T('cut gem', 'treasure', .12, ['gem', 'gems', 'gemstone', 'gemstones', 'jewel', 'jewels', 'cut gem', 'precious stone'],
  [m('plastic', '#bfe4f8', { rough: .04, clear: 1, glow: .25 })], [lathe([[0, 0], [.28, .24], [.5, .42], [.5, .47], [.4, .57], [.28, .64], [0, .64]], 0, { seg: 8, facets: true })]);
// (an iron block: a cube of metal with a raised panel on each side)
T('metal block', 'tools', .6, ['iron block', 'metal block', 'steel block', 'block of iron', 'block of metal', 'iron cube', 'metal cube'], [m('gunmetal', '#4a4e54'), m('metal', '#5c6168')], [
  box(1, 1, 1, 0, .5, 0, 0, { round: .05 }), ...[[0, .5, .5, 0], [0, .5, -.5, 0], [.5, .5, 0, PI / 2], [-.5, .5, 0, PI / 2]].map(([x, y, z, r]) => box(.7, .7, .04, x, y, z, 1, { rot: [0, r, 0], round: .015 })), box(.7, .04, .7, 0, 1, 0, 1, { round: .015 })]);
T('gold bar', 'treasure', .25, ['gold bar', 'gold bars', 'gold ingot', 'ingot', 'ingots', 'bar of gold', 'bullion', 'gold bullion'], [m('brushed', '#e2b84b'), m('brushed', '#c8962e')], [
  ext([[-.5, 0], [.5, 0], [.4, .28], [-.4, .28]], .42, 0, 0, 0, 0, { bevel: .03 }), box(.4, .008, .2, 0, .282, 0, 1, { round: 0 }),
  ...[-.12, -.06, 0, .06, .12].map((x, i) => box(.035, .008, .05, x, .289, .04, 0, { round: 0 })), box(.28, .008, .02, 0, .289, -.04, 0, { round: 0 }), ext(star(5, .03, .012, 0, 0), .006, -.16, .29, -.04, 0, { rot: [-PI / 2, 0, 0], bevel: 0 })]);
T('treasure map', 'treasure', .6, ['map', 'maps', 'treasure map', 'pirate map', 'old map', 'world map'], [m('fabric', '#e2cc98'), m('plastic', '#c8242a'), m('plastic', '#6a4426'), m('paint', '#8a9a5a'), m('paint', '#5a8ab0')], [
  box(.9, .006, .6, 0, .02, 0, 0, { round: 0 }), box(.92, .004, .62, 0, .018, 0, 2, { round: 0 }), cyl(.035, .64, -.46, .035, 0, 2, { rot: [PI / 2, 0, 0], seg: 16 }), cyl(.035, .64, .46, .035, 0, 2, { rot: [PI / 2, 0, 0], seg: 16 }),
  ext(loop([[-.3, -.1], [-.05, -.2], [.25, -.16], [.32, .04], [.2, .2], [-.05, .17], [-.25, .14], [-.34, .04]], 3), .004, 0, .024, 0, 3, { rot: [-PI / 2, 0, 0], bevel: 0 }),
  ext(loop([[-.38, -.24], [-.3, -.26], [-.26, -.2], [-.32, -.16]], 3), .004, 0, .024, 0, 3, { rot: [-PI / 2, 0, 0], bevel: 0 }),
  ...[[-.12, -.05], [-.04, -.09], [.04, -.06]].map(([x, z]) => cone(.035, .05, x, .026, z, 2, { seg: 6 })), ...[[-.25, .05], [.25, -.02]].map(([x, z]) => cone(.025, .04, x, .026, z, 3, { seg: 6 })),
  box(.1, .01, .02, .2, .03, .08, 1, { rot: [0, .78, 0], round: 0 }), box(.1, .01, .02, .2, .03, .08, 1, { rot: [0, -.78, 0], round: 0 }),
  ...Array.from({ length: 9 }, (_, i) => { const t = i / 8; return ball(.009, -.28 + t * .44, .027, -.02 + Math.sin(t * 5) * .06 + t * .08, 1, { seg: 6 }); }),
  ext(star(4, .06, .015, 0, 0), .004, .33, .024, .21, 2, { rot: [-PI / 2, 0, 0], bevel: 0 }), ext(star(4, .04, .012, 0, 0), .005, .33, .025, .21, 1, { rot: [-PI / 2, 0, .78], bevel: 0 }),
  ...[-.25, -.18, .1].map((x, i) => box(.08, .003, .006, x + .02 * i, .024, -.2 + i * .02, 4, { round: 0 }))]);

// ================================================================ taught by name (the review's missing foods, tools, home things and vehicles)
// a smooth path through 3D points (Catmull-Rom, k points a span), and a tube along one as capsules (r a number, or of how far along it is, 0 to 1)
const curve = (p, k = 4) => {
  const out = [];
  for (let i = 0; i < p.length - 1; i++) {
    const a = p[Math.max(0, i - 1)], b = p[i], c = p[i + 1], d = p[Math.min(p.length - 1, i + 2)];
    for (let j = 0; j < k; j++) { const t = j / k, t2 = t * t, t3 = t2 * t; out.push([0, 1, 2].map(q => +(.5 * (2 * b[q] + (c[q] - a[q]) * t + (2 * a[q] - 5 * b[q] + 4 * c[q] - d[q]) * t2 + (3 * b[q] - a[q] - 3 * c[q] + d[q]) * t3)).toFixed(4))); }
  }
  out.push(p[p.length - 1]);
  return out;
};
// a spoked wheel facing the front (the xy plane): a tyre, n spokes, a hub along z
const wheel = (r, x, y, z, slot = 0, spoke = slot, n = 10, w = .025) => part('wheel', [tor(r, w, x, y, z, slot, { rot: [PI / 2, 0, 0], tubSeg: 36 }), ...ring(n, a => cap([x, y, z], [x + Math.cos(a) * r, y + Math.sin(a) * r, z], w * .35, spoke)), cyl(w * 2.2, w * 3, x, y, z, spoke, { rot: [PI / 2, 0, 0] })]);
// a solid wheel facing the front: the tyre, w wide, round a hub
const tyre = (r, w, x, y, z, slot = 0, hub = slot) => part('wheel', [cyl(r, w, x, y, z, slot, { rot: [PI / 2, 0, 0], seg: 28 }), cyl(r * .55, w * 1.06, x, y, z, hub, { rot: [PI / 2, 0, 0], seg: 20 })]);
// a point turned back by t round a line across at height y0 (a thing leaning back on its foot)
const lean = (t, y0 = 0) => (x, y, z) => { const [a, b, c] = tiltX([x, y - y0, z], t); return [a, b + y0, c]; };

// foods
T('taco', 'food', .18, ['taco', 'tacos', 'tortilla', 'tortillas'], [CRUST('#e8b85a', '#b8802a'), m('peel', '#5aa83a', { second: '#8acc5a', streaks: .6, specks: 0, gloss: .3 }), CRUST('#6e3420', '#3a1a0c'), m('plastic', '#f4c83a'), m('peel', '#d8342a', { second: '#e85a3a', streaks: .3, specks: .1, gloss: .7 })], [
  ...[[.012, .32], [-.042, -.32]].map(([z, t]) => ext(around(24, () => .5, 0, .5).filter(([, y]) => y <= .5001), .03, 0, 0, z, 0, { rot: [t, 0, 0], bevel: .008 })),
  ...[-.36, -.24, -.12, 0, .12, .24, .36].map((x, i) => sball(.09, x, .45 + (i % 2) * .03, (i % 3 - 1) * .03, 1, { scale: [1, .8, 1.4] })),
  ...[-.26, -.09, .09, .26].map(x => sball(.08, x, .34, 0, 2, { scale: [1.2, .8, 1.2] })),
  ...[-.3, -.1, .14, .3].map((x, i) => cap([x, .53, -.06 + i * .03], [x + .1, .52, .05 - i * .02], .015, 3)), ...[-.2, .2].map(x => cyl(.06, .02, x, .54, .03, 4, { rot: [.5, 0, 0] }))], { blend: .03 });
T('sushi', 'food', .1, ['sushi', 'nigiri', 'maki', 'sushi roll', 'sushi rolls', 'sashimi', 'california roll'], [m('seeded', '#f4f2ea', { seed: '#ffffff', gloss: .3 }), m('peel', '#f08a5a', { second: '#f8b090', streaks: .9, specks: 0, gloss: .7 }), m('plastic', '#fbe0d0'), m('fabric', '#1e2a1e')], [
  box(.5, .22, .26, -.2, .11, 0, 0, { round: .1 }), box(.6, .07, .32, -.2, .25, 0, 1, { round: .035 }), ...[-.36, -.2, -.04].map(x => box(.025, .012, .34, x, .287, 0, 2, { rot: [0, .5, 0], round: .004 })),
  cyl(.17, .24, .3, .12, .06, 3, { seg: 28 }), cyl(.145, .012, .3, .245, .06, 0, { seg: 28 }), cyl(.06, .014, .3, .25, .06, 1, { seg: 16 })]);
T('pretzel', 'food', .15, ['pretzel', 'pretzels'], [CRUST('#9a5220', '#5a2a10'), m('plastic', '#f8f6f0')], [
  ...tube(curve([[-.3, .22, 0], [-.12, .48, .01], [0, .62, .05], [.15, .75, .01], [.3, .86, 0], [.46, .72, 0], [.48, .48, 0], [.38, .22, 0], [.18, .08, 0], [0, .05, 0], [-.18, .08, 0], [-.38, .22, 0], [-.48, .48, 0], [-.46, .72, 0], [-.3, .86, 0], [-.15, .75, -.01], [0, .62, -.05], [.12, .48, -.01], [.3, .22, 0]], 3), .066, 0, true),
  ...[[-.4, .5], [.4, .5], [-.3, .82], [.3, .82], [0, .1], [.2, .12], [-.22, .14], [-.12, .45], [.12, .45]].map(([x, y], i) => box(.025, .025, .02, x, y, .065, 1, { rot: [0, 0, i], round: .005 }))], { blend: .03 });
T('pancakes', 'food', .2, ['pancake', 'pancakes', 'stack of pancakes', 'pancake stack', 'crepe', 'crepes', 'hotcakes'], [CRUST('#d89a4a', '#9a5a20'), m('plastic', '#7a3a10', { gloss: 1 }), m('plastic', '#f8e08a'), m('plastic', '#f4f4f4')], [
  cyl(.5, .03, 0, .015, 0, 3, { seg: 40 }), ...[0, 1, 2, 3, 4].map(i => R(lathe([[0, 0], [.36, 0], [.39, .035], [.36, .07], [0, .07]], 0, { seg: 32, at: [(i % 2 - .5) * .02, .03 + i * .072, 0] }))),
  cyl(.3, .02, 0, .4, 0, 1, { seg: 32 }), ...[[.28, .1], [-.2, .2], [.05, -.3], [-.12, .27]].map(([x, z]) => cap([x, .4, z], [x * 1.28, .25, z * 1.28], .025, 1)), box(.14, .09, .12, .03, .45, 0, 2, { round: .02, rot: [0, .4, 0] })]);
T('waffle', 'food', .15, ['waffle', 'waffles', 'belgian waffle'], [CRUST('#d8a050', '#9a6020'), m('plastic', '#f8e08a'), m('plastic', '#7a3a10', { gloss: 1 })], [
  box(.9, .1, .9, 0, .05, 0, 0, { round: .04 }), ...[-.42, -.25, -.085, .085, .25, .42].flatMap(v => [box(.06, .08, .9, v, .13, 0, 0, { round: .02 }), box(.9, .08, .06, 0, .13, v, 0, { round: .02 })]),
  box(.16, .08, .14, .04, .2, -.02, 1, { round: .025, rot: [0, .3, 0] }), cyl(.22, .012, .02, .175, .02, 2, { seg: 24, scale: [1, 1, .8] }), cap([.2, .17, .12], [.3, .1, .46], .02, 2)]);
T('noodles', 'food', .2, ['noodles', 'noodle', 'ramen', 'bowl of noodles', 'noodle soup', 'spaghetti', 'pasta'], [m('plastic', '#e8e4dc'), m('plastic', '#c8883a'), m('fabric', '#f0d890'), m('plastic', '#c8242a'), m('plastic', '#f8f4ec'), m('plastic', '#f0a020'), m('fabric', '#5aa83a'), m('wood', '#8a5a32')], [
  lathe([[0, 0], [.22, 0], [.24, .03], [.42, .25], [.48, .42], [.45, .42], [.38, .26], [.2, .06], [0, .06]], 0, { seg: 40 }), tor(.465, .012, 0, .4, 0, 3, { tubSeg: 48 }), cyl(.43, .02, 0, .36, 0, 1, { seg: 40 }),
  ...Array.from({ length: 8 }, (_, j) => { const z = -.27 + j * .077, L = Math.sqrt(.16 - z * z) * .9; return tube(Array.from({ length: 7 }, (_, k) => [-L + 2 * L * k / 6, .385 + .015 * Math.sin(k * 2 + j), z + .03 * Math.sin(k * 1.7 + j * 2)]), .018, 2); }).flat(),
  sball(.1, -.18, .4, .12, 4, { scale: [1, .5, .8] }), ball(.05, -.18, .44, .13, 5, { scale: [1, .4, 1] }), ...[[.1, .2], [.2, .05], [.05, -.15], [-.1, -.1]].map(([x, z]) => cyl(.025, .02, x, .42, z, 6)),
  cap([-.55, .46, .08], [.58, .5, .02], .014, 7), cap([-.55, .47, .14], [.58, .51, .1], .014, 7)]);
T('popcorn', 'food', .25, ['popcorn', 'pop corn', 'popcorn bucket', 'bucket of popcorn', 'popcorn box'], [m('stripes', '#d8242a', { stripe: '#f4f2ee', angle: 0, count: 1 }), m('fabric', '#f8f0d0'), m('fabric', '#f0d070')], [
  lathe([[0, 0], [.26, 0], [.36, .72], [0, .72]], 0, { seg: 32, uv: [8, 1] }),
  ...Array.from({ length: 46 }, (_, i) => { const a = i * 2.4, rr = .34 * Math.sqrt(i / 45), y = .72 + .2 * (1 - (rr / .38) ** 2) + .03 * Math.sin(i * 7); return sball(.075 + .02 * Math.sin(i * 3.1), Math.cos(a) * rr, y, Math.sin(a) * rr, i % 4 ? 1 : 2); }),
  sball(.07, .3, .04, .3, 1), sball(.065, -.2, .035, .38, 2)], { blend: .02 });
T('pickle', 'food', .1, ['pickle', 'pickles', 'gherkin', 'gherkins', 'cucumber', 'cucumbers'], [m('peel', '#6a8a2a', { second: '#4a6a1a', speck: '#a8c868', streaks: .8, specks: .3, gloss: .6 }), m('plastic', '#8aa84a')], [
  ...tube(curve([[-.45, .17, 0], [-.15, .2, .02], [.15, .2, 0], [.45, .16, 0]], 3), t => .13 + .05 * Math.sin(PI * t), 0, true),
  ...Array.from({ length: 18 }, (_, i) => { const x = -.4 + .8 * i / 17, a = i * 2.1, r = .14 + .05 * Math.sin(PI * (i / 17)); return sball(.03, x, .19 + Math.cos(a) * r, Math.sin(a) * r, 1); })], { blend: .02 });
T('onion', 'food', .08, ['onion', 'onions', 'red onion', 'shallot'], [m('peel', '#c88a42', { second: '#a8622a', speck: '#e8c088', streaks: .9, specks: .1, gloss: .45 }), m('plastic', '#8a5a28'), m('fabric', '#e8dcc0')], [
  R(lathe(smooth([[0, .02], [.12, .03], [.3, .12], [.42, .3], [.38, .52], [.22, .7], [.08, .84], [.03, .95], [0, .98]]), 0, { seg: 32 })),
  ...ring(10, a => tube([[.12, .04], [.3, .13], [.42, .3], [.38, .52], [.22, .7], [.08, .84]].map(([r, y]) => [Math.cos(a) * r * 1.01, y, Math.sin(a) * r * 1.01]), .007, 1)).flat(),
  ...ring(7, a => cap([0, .04, 0], [Math.cos(a) * .09, 0, Math.sin(a) * .09], .008, 2)), cap([0, .95, 0], [.03, 1.04, 0], .012, 1)]);
T('garlic', 'food', .06, ['garlic', 'garlics', 'garlic bulb', 'clove of garlic', 'bulb of garlic'], [m('peel', '#f2ece0', { second: '#d8c8d0', streaks: .8, specks: 0, gloss: .3 }), m('peel', '#c8a0b0', { second: '#f0e0e8', streaks: .8, specks: 0, gloss: .3 }), m('fabric', '#d8c8a8')], [
  ...ring(7, (a, i) => sball(.19, Math.cos(a) * .17, .3, Math.sin(a) * .17, i % 3 ? 0 : 1, { scale: [.75, 1.15, .75] })), sball(.2, 0, .32, 0), S(cylT(.025, .09, .3, 0, .66, 0, 0)), cyl(.12, .03, 0, .03, 0, 2)], { blend: .03 });
T('pepper', 'food', .1, ['pepper', 'peppers', 'bell pepper', 'bell peppers', 'capsicum', 'red pepper', 'green pepper', 'yellow pepper'], [m('peel', '#d8242a', { second: '#b81818', streaks: .3, specks: 0, gloss: .95 }), m('plastic', '#3a7a2a')], [
  ...ring(4, a => sball(.2, Math.cos(a + .3) * .17, .42, Math.sin(a + .3) * .17, 0, { scale: [1, 1.7, 1] })), ...ring(4, a => sball(.13, Math.cos(a + .3) * .17, .14, Math.sin(a + .3) * .17, 0)), sball(.2, 0, .5, 0, 0, { scale: [1, 1.4, 1] }),
  cyl(.09, .04, 0, .8, 0, 1, { seg: 12 }), cylT(.028, .038, .16, .03, .88, 0, 1, { rot: [0, 0, -.35] })], { blend: .035 });
T('lettuce', 'food', .2, ['lettuce', 'lettuces', 'cabbage', 'cabbages', 'head of lettuce', 'salad'], [m('peel', '#4a9a2a', { second: '#a8d85a', speck: '#d8f0a0', streaks: .8, specks: .1, gloss: .3 }), m('peel', '#a8d85a', { second: '#e0f0b0', streaks: .8, specks: 0, gloss: .3 })], [
  sball(.3, 0, .38, 0, 1), ...ring(7, a => sball(.3, Math.cos(a) * .2, .32, Math.sin(a) * .2, 1, { scale: [.32, 1, 1], rot: [0, -a, -.25] })),
  ...ring(8, a => sball(.34, Math.cos(a + .4) * .3, .3, Math.sin(a + .4) * .3, 0, { scale: [.28, 1, 1.1], rot: [0, -(a + .4), -.45] }))], { blend: .04 });
T('mango', 'food', .13, ['mango', 'mangoes', 'mangos', 'papaya'], [m('peel', '#e8a02a', { second: '#d8402a', speck: '#f0d070', streaks: .85, specks: .3, gloss: .5 }), STALK(), LEAF()], [
  sball(.36, 0, .34, 0, 0, { scale: [1.3, .95, .85], rot: [0, 0, .3] }), sball(.2, .18, .44, 0, 0, { scale: [1.1, .85, .85] }), cylT(.02, .03, .1, .4, .66, 0, 1, { rot: [0, 0, -.7] }), blade([[.42, .7, 0], [.5, .82, .06], [.56, .98, .08]], .09, 2, { normal: [1, 0, 0] })], { blend: .08 });
T('kiwi', 'food', .07, ['kiwi', 'kiwis', 'kiwi fruit', 'kiwifruit'], [m('fabric', '#8a6a3a'), m('plastic', '#7ac83a'), m('plastic', '#f4f0d8'), m('plastic', '#1a1a14')], [
  sball(.3, -.18, .3, -.14, 0, { scale: [1.35, 1, 1] }),
  cyl(.3, .05, .25, .3, .14, 0, { rot: [PI / 2 - .25, 0, 0], seg: 32 }), cyl(.28, .056, .25, .3, .14, 1, { rot: [PI / 2 - .25, 0, 0], seg: 32 }), cyl(.08, .06, .25, .3, .14, 2, { rot: [PI / 2 - .25, 0, 0], seg: 16 }),
  ...ring(14, a => ball(.016, .25 + Math.cos(a) * .14, .307 + Math.sin(a) * .14 * .969, .169 - Math.sin(a) * .14 * .247, 3))]);
T('lime', 'food', .06, ['lime', 'limes'], [m('peel', '#5aa82a', { second: '#78b83a', speck: '#3a7a1a', streaks: .3, pores: .85, specks: .05, gloss: .5 }), m('plastic', '#c8e88a'), m('plastic', '#f4f8e8')], [
  ball(.34, -.12, .34, -.1, 0, { scale: [1.15, 1, 1], seg: 24 }), S(cone(.05, .08, .29, .34, -.1, 0, { rot: [0, 0, -PI / 2] })),
  cyl(.27, .05, .3, .27, .2, 0, { rot: [PI / 2 - .25, 0, 0], seg: 32 }), cyl(.25, .056, .3, .27, .2, 1, { rot: [PI / 2 - .25, 0, 0], seg: 32 }),
  ...ring(8, a => cap([.3, .277, .229], [.3 + Math.cos(a) * .22, .277 + Math.sin(a) * .22 * .969, .229 - Math.sin(a) * .22 * .247], .008, 2))]);
T('fish fillet', 'food', .3, ['fish fillet', 'fillet', 'salmon fillet', 'fish steak', 'fillet of fish', 'raw fish'], [m('peel', '#f08a5a', { second: '#f8b090', streaks: .9, specks: 0, gloss: .6 }), m('plastic', '#fde0d0')], [
  { puff: loop([[-.5, 0], [-.35, -.17], [0, -.2], [.3, -.13], [.5, -.05], [.52, .02], [.3, .12], [0, .2], [-.35, .18]], 3), depth: .14, slot: 0, rot: [-PI / 2, 0, 0], at: [0, .07, 0] },
  ...[0, 1, 2, 3, 4, 5].map(i => -.36 + i * .14).flatMap(x => tube(curve([[x, .125, -.16], [x + .06, .14, 0], [x, .125, .16]], 3), .011, 1))]);
T('jack o lantern', 'food', .4, ['jack o lantern', 'jack-o-lantern', 'jack o lanterns', 'carved pumpkin', 'halloween pumpkin', 'pumpkin lantern'], [m('peel', '#e8761c', { second: '#f0a040', speck: '#c86010', streaks: .5, specks: .15, gloss: .25 }), m('bark', '#4f5a26'), m('crystal', '#ffb030', { glow: 2.5 })], [
  ...ring(8, a => sball(.3, Math.cos(a) * .2, .32, Math.sin(a) * .2, 0, { scale: [.8, .95, .8] })), cylT(.05, .08, .2, .02, .7, 0, 1, { rot: [0, 0, .25] }),
  ...[-1, 1].map(s => ext([[-.07, 0], [.07, 0], [0, .1]], .1, s * .14, .4, .34, 2, { bevel: 0 })), ext([[-.04, 0], [.04, 0], [0, .06]], .1, 0, .31, .38, 2, { bevel: 0 }),
  ext([[-.2, .02], [-.1, -.02], [-.06, .03], [0, -.02], [.06, .03], [.1, -.02], [.2, .02], [.12, -.08], [0, -.11], [-.12, -.08]], .1, 0, .24, .36, 2, { bevel: 0 })], { blend: .05 });
T('energy drink', 'food', .17, ['energy drink', 'energy drinks', 'energy can', 'power drink', 'sports drink', 'can of energy drink'], [m('brushed', '#2a2c34'), m('crystal', '#7af83a', { glow: .4 }), m('brushed', '#c8ced6')], [
  R(lathe([[0, 0], [.2, 0], [.22, .03], [.22, .95], [.18, 1], [.17, 1.02], [0, 1.02]], 0, { seg: 32 })), ...[.12, .88].map(y => cyl(.224, .05, 0, y, 0, 1, { seg: 32 })),
  ext([[-.04, .22], [.08, .22], [.02, .04], [.1, .04], [-.06, -.24], [-.01, -.04], [-.09, -.04]], .03, 0, .5, .21, 1, { bevel: .004 }), box(.08, .01, .05, 0, 1.025, .05, 2, { round: .004 })]);

// kitchen and tools
T('whisk', 'kitchen', .28, ['whisk', 'whisks', 'egg whisk', 'balloon whisk', 'egg beater'], [m('brushed', '#c8ced6'), m('plastic', '#d8342a')], [
  cap([0, 0, 0], [0, .34, 0], .04, 1), cylT(.03, .042, .06, 0, .37, 0, 0),
  ...[0, 1, 2, 3].flatMap(k => { const a = k * PI / 4; return tube(Array.from({ length: 21 }, (_, i) => { const t = -PI + i * PI / 10, w = .2 * Math.sin(t) * ((1 - Math.cos(t)) / 2) ** .35; return [w * Math.cos(a), .38 + .6 * (1 - Math.cos(t)) / 2, w * Math.sin(a)]; }), .008, 0); })]);
T('spatula', 'kitchen', .32, ['spatula', 'spatulas', 'turner', 'fish slice', 'flipper', 'pancake flipper'], [m('brushed', '#c8ced6'), m('plastic', '#1a1a1c'), m('brushed', '#8a9098')], [
  ext([[-.16, 0], [.16, 0], [.15, .3], [.05, .36], [-.05, .36], [-.15, .3]], .014, 0, .01, 0, 0, { bevel: .004, holes: [-.08, 0, .08].map(x => [[x - .018, .06], [x + .018, .06], [x + .018, .26], [x - .018, .26]]) }),
  cap([0, .36, .007], [0, .55, .007], .012, 0), cap([0, .55, .007], [0, .98, .007], .03, 1), ...[.65, .82].map(y => cyl(.012, .07, 0, y, .007, 2, { rot: [PI / 2, 0, 0] }))]);
T('chopsticks', 'kitchen', .24, ['chopsticks', 'chopstick', 'pair of chopsticks'], [m('paint', '#8a2a1a', { gloss: .8 }), m('brushed', '#e2b84b'), m('plastic', '#f4f0e8')], [
  box(.1, .07, .22, -.34, .035, 0, 2, { round: .025 }),
  ...[-.035, .035].flatMap(z => [R({ cylinder: [.011, .024, .95], at: [0, .045, z], rot: [0, 0, -(PI / 2 + .1)], slot: 0, seg: 8 }), R({ cylinder: [.026, .026, .08], at: [-.38, .083, z], rot: [0, 0, -(PI / 2 + .1)], slot: 1, seg: 8 })])]);
T('blender', 'kitchen', .4, ['blender', 'blenders', 'smoothie maker', 'food processor', 'liquidiser', 'mixer'], [m('plastic', '#2a2c30'), GLASS('#d8eef4', .3), m('plastic', '#f07890'), m('brushed', '#c8ced6'), m('plastic', '#d8342a')], [
  box(.5, .32, .5, 0, .16, 0, 0, { round: .07 }), cyl(.2, .04, 0, .34, 0, 3, { seg: 24 }),
  lathe([[0, .34], [.17, .34], [.25, .86], [.26, .88], [.24, .88], [.15, .36], [0, .36]], 1, { seg: 32 }), lathe([[0, .36], [.155, .36], [.205, .66], [0, .66]], 2, { seg: 32 }), cyl(.27, .05, 0, .9, 0, 0, { seg: 32 }), cyl(.06, .05, 0, .95, 0, 0),
  ...tube([[.2, .42, 0], [.36, .48, 0], [.37, .74, 0], [.25, .82, 0]], .026, 0), ...[-.12, 0, .12].map((x, i) => box(.07, .05, .03, x, .16, .25, i === 1 ? 4 : 3, { round: .015 }))]);
T('pliers', 'tools', .2, ['pliers', 'plier', 'pincers', 'pinchers', 'wire cutters', 'needle nose pliers'], [m('gunmetal', '#5a6068'), m('plastic', '#d8342a')], [
  ...[-1, 1].flatMap(s => [...tube(curve([[s * .2, .02, s * .012], [s * .14, .3, s * .012], [s * .05, .56, s * .012], [-s * .02, .66, s * .012]], 3), .022, 0),
    ...tube(curve([[s * .2, .02, s * .012], [s * .15, .26, s * .012], [s * .1, .46, s * .012]], 3), .038, 1),
    ext([[0, .6], [-s * .055, .66], [-s * .03, .9], [0, .97]], .022, 0, 0, s * .012 - .011, 0, { bevel: .004 })]), cyl(.04, .05, 0, .63, 0, 0, { rot: [PI / 2, 0, 0], seg: 16 })]);
T('chisel', 'tools', .25, ['chisel', 'chisels', 'wood chisel', 'stone chisel'], [m('wood', '#b0703a'), m('brushed', '#c8ced6'), m('gunmetal', '#6a7078')], [
  cylT(.06, .07, .4, -.3, .07, 0, 0, { rot: [0, 0, PI / 2], seg: 12 }), cyl(.075, .05, -.08, .07, 0, 2, { rot: [0, 0, PI / 2] }), cyl(.02, .12, 0, .07, 0, 1, { rot: [0, 0, PI / 2] }),
  ext([[.03, -.018], [.42, -.018], [.5, -.004], [.5, .004], [.03, .018]], .14, 0, .07, -.07, 1, { bevel: .003 })]);
T('crowbar', 'tools', .6, ['crowbar', 'crowbars', 'crow bar', 'pry bar', 'prybar', 'wrecking bar'], [m('paint', '#c8242a'), m('gunmetal', '#3a3c40')], [
  ...tube(curve([[-.4, .04, 0], [-.1, .035, 0], [.2, .035, 0], [.34, .05, 0], [.42, .12, 0], [.44, .22, 0], [.38, .3, 0], [.3, .3, 0], [.26, .25, 0]], 3), .03, 0),
  cap([-.4, .04, 0], [-.52, .09, 0], .028, 1, { scale: [1, .6, 1.2] }), box(.06, .02, .07, -.55, .1, 0, 1, { rot: [0, 0, .4], round: .008 })]);
T('drill', 'tools', .3, ['drill', 'drills', 'power drill', 'electric drill', 'cordless drill', 'screw gun', 'drill driver'], [m('paint', '#f0b020'), m('rubber', '#1e1e20'), m('gunmetal', '#3a3c40'), m('brushed', '#c8ced6')], [
  scap([-.32, .74, 0], [.12, .74, 0], .13), sball(.15, -.3, .74, 0), cylT(.11, .13, .1, .2, .74, 0, 1, { rot: [0, 0, -PI / 2] }), cylT(.05, .08, .14, .31, .74, 0, 2, { rot: [0, 0, -PI / 2] }), cyl(.014, .3, .52, .74, 0, 3, { rot: [0, 0, PI / 2] }),
  scap([-.12, .62, 0], [-.2, .22, 0], .085, 1), box(.05, .1, .05, -.02, .52, 0, 2, { round: .015 }), box(.44, .2, .3, -.14, .1, 0, 0, { round: .04 }), box(.46, .06, .32, -.14, .2, 0, 1, { round: .02 })], { blend: .04 });
T('chainsaw', 'tools', .8, ['chainsaw', 'chain saw', 'chainsaws'], [m('paint', '#e86a1a'), m('gunmetal', '#2a2c30'), m('brushed', '#c8ced6'), m('rubber', '#1a1a1c')], [
  box(.42, .3, .24, -.2, .2, 0, 0, { round: .06 }), box(.3, .1, .2, -.22, .4, 0, 3, { round: .04 }), ...tube([[-.4, .3, 0], [-.52, .32, 0], [-.56, .22, 0], [-.42, .14, 0]], .025, 3),
  ...tube(Array.from({ length: 9 }, (_, i) => { const a = i * PI / 8; return [-.02, .25 + .24 * Math.sin(a), .2 * Math.cos(a)]; }), .02, 3),
  box(.66, .15, .022, .32, .2, 0, 1, { round: .07 }), box(.6, .1, .036, .3, .2, 0, 2, { round: .05 }), cyl(.035, .03, -.3, .2, .13, 2, { rot: [PI / 2, 0, 0] })]);

// home
T('hammock', 'home', 3, ['hammock', 'hammocks'], [m('stripes', '#e84a3a', { stripe: '#f4e0a0' }), m('wood', '#8a5a32'), m('fabric', '#e8dcc0')], [
  box(1, .04, .06, 0, .03, 0, 1, { round: .01 }), ...[-1, 1].flatMap(s => [box(.05, .04, .36, s * .5, .03, 0, 1, { round: .01 }), ...tube(curve([[s * .5, .04, 0], [s * .55, .3, 0], [s * .5, .56, 0]], 3), .025, 1),
    box(.03, .03, .32, s * .36, .4, 0, 1, { round: .01 }), cap([s * .5, .55, 0], [s * .36, .41, .15], .006, 2), cap([s * .5, .55, 0], [s * .36, .41, -.15], .006, 2)]),
  ...Array.from({ length: 12 }, (_, i) => { const x0 = -.36 + i * .06, x1 = x0 + .06, y = x => .2 + .2 * (x / .36) ** 2, xm = (x0 + x1) / 2; return box(.065, .015, .3, xm, y(xm), 0, 0, { rot: [0, 0, Math.atan((y(x1) - y(x0)) / .06)], round: 0 }); })]);
T('crib', 'home', 1.2, ['crib', 'cribs', 'cot', 'cots', 'baby cot', 'baby crib', 'playpen'], [m('paint', '#f4f2ee'), m('fabric', '#a8c8e8'), m('fabric', '#f4f4f4')], [
  ...[[-.5, -.28], [.5, -.28], [-.5, .28], [.5, .28]].map(([x, z]) => box(.06, .9, .06, x, .45, z, 0, { round: .02 })),
  ...[.2, .78].flatMap(y => [box(1, .05, .04, 0, y, .28), box(1, .05, .04, 0, y, -.28), box(.04, .05, .56, -.5, y, 0), box(.04, .05, .56, .5, y, 0)]),
  ...Array.from({ length: 11 }, (_, i) => -.42 + i * .084).flatMap(x => [cyl(.012, .58, x, .49, .28), cyl(.012, .58, x, .49, -.28)]), ...[-.15, 0, .15].flatMap(z => [cyl(.012, .58, -.5, .49, z), cyl(.012, .58, .5, .49, z)]),
  box(.96, .1, .52, 0, .27, 0, 1, { round: .04 }), sbox(.26, .06, .18, -.32, .35, 0, 2, { round: .03 })]);
T('chandelier', 'home', .8, ['chandelier', 'chandeliers', 'candelabra', 'ceiling light', 'hanging lamp'], [m('brushed', '#e2b84b'), m('paint', '#f4f0e4'), m('crystal', '#ffd070', { glow: 3 }), m('crystal', '#e8f4ff')], [
  R(lathe(smooth([[0, .02], [.05, .04], [.1, .16], [.05, .28], [.07, .4], [.03, .5], [.05, .6], [0, .64]]), 0, { seg: 24 })), ball(.03, 0, .02, 0, 3, { scale: [1, 1.6, 1], seg: 6 }),
  ...ring(6, a => { const c = Math.cos(a), s = Math.sin(a); return [...tube(curve([[c * .06, .3, s * .06], [c * .3, .25, s * .3], [c * .44, .36, s * .44], [c * .44, .44, s * .44]], 3), .015, 0), cylT(.05, .03, .04, c * .44, .46, s * .44, 0), cyl(.022, .12, c * .44, .54, s * .44, 1), S(cone(.016, .05, c * .44, .63, s * .44, 2)), ball(.025, c * .3, .19, s * .3, 3, { scale: [1, 1.6, 1], seg: 6 })]; }).flat(),
  ...Array.from({ length: 5 }, (_, i) => tor(.03, .008, 0, .68 + i * .06, 0, 0, { rot: [i % 2 ? PI / 2 : 0, 0, 0] }))]);
T('typewriter', 'home', .45, ['typewriter', 'typewriters', 'type writer'], [m('paint', '#1e2024', { gloss: .8 }), m('plastic', '#f4f0e4'), m('brushed', '#c8ced6'), m('paint', '#f8f6f0'), m('rubber', '#1a1a1c')], [
  box(.8, .12, .62, 0, .06, 0, 0, { round: .03 }), box(.8, .22, .28, 0, .22, -.16, 0, { round: .05 }), box(.74, .04, .34, 0, .16, .12, 0, { rot: [.35, 0, 0], round: .01 }),
  ...[0, 1, 2, 3].flatMap(r => Array.from({ length: 10 - (r % 2) }, (_, c) => { const z = .25 - r * .07, y = .16 - .365 * (z - .12) + .035; return [cyl(.024, .02, -.3 + c * .066 + (r % 2) * .033, y, z, 1, { seg: 12 }), cyl(.008, .03, -.3 + c * .066 + (r % 2) * .033, y - .025, z, 2)]; }).flat()),
  cyl(.06, .9, 0, .4, -.14, 4, { rot: [0, 0, PI / 2], seg: 20 }), ...[-1, 1].map(s => cyl(.05, .04, s * .47, .4, -.14, 2, { rot: [0, 0, PI / 2] })), box(.5, .34, .006, 0, .58, -.17, 3, { rot: [-.15, 0, 0], round: 0 }),
  ...tube([[-.45, .44, -.1], [-.55, .48, -.02], [-.58, .48, .06]], .01, 2)]);
T('calculator', 'home', .15, ['calculator', 'calculators', 'pocket calculator', 'adding machine'], [m('plastic', '#3a3e44'), SCREEN('#9ab89a'), m('plastic', '#d8dce0'), m('plastic', '#f0802a')], (() => {
  const p = lean(-.5); return [box(.6, 1, .08, ...p(0, .5, 0), 0, { round: .05, rot: [-.5, 0, 0] }), box(.5, .18, .01, ...p(0, .82, .042), 1, { rot: [-.5, 0, 0] }),
    ...Array.from({ length: 20 }, (_, i) => { const c = i % 4, r = Math.floor(i / 4); return box(.11, .09, .03, ...p(-.21 + c * .14, .12 + r * .13, .045), c === 3 ? 3 : 2, { rot: [-.5, 0, 0], round: .015 }); })];
})());
T('gamepad', 'home', .16, ['gamepad', 'gamepads', 'game controller', 'controller', 'joypad', 'game pad', 'console controller'], [m('plastic', '#3a3c44'), m('plastic', '#1a1a1e'), m('plastic', '#e8343a'), m('plastic', '#3ac84a'), m('plastic', '#3a8ae8'), m('plastic', '#f0c020')], (() => {
  const p = lean(-.35, .35), r = { rot: [-.35, 0, 0] }, z = .085;
  return [{ puff: loop([[-.5, -.25], [-.42, -.32], [-.3, -.28], [-.18, -.12], [.18, -.12], [.3, -.28], [.42, -.32], [.5, -.25], [.52, .05], [.42, .18], [.2, .2], [-.2, .2], [-.42, .18], [-.52, .05]], 3), depth: .2, slot: 0, at: [0, .35, 0], ...r },
    box(.16, .05, .04, ...p(-.32, .38, z), 1, { ...r, round: .01 }), box(.05, .16, .04, ...p(-.32, .38, z), 1, { ...r, round: .01 }),
    ...[[0, .06], [.06, 0], [0, -.06], [-.06, 0]].map(([dx, dy], i) => cyl(.028, .04, ...p(.32 + dx, .38 + dy, z), 2 + i, { rot: [PI / 2 - .35, 0, 0] })),
    ...[-1, 1].flatMap(s => [cyl(.05, .05, ...p(s * .13, .26, z), 1, { rot: [PI / 2 - .35, 0, 0] }), cyl(.06, .02, ...p(s * .13, .26, z + .03), 1, { rot: [PI / 2 - .35, 0, 0] })])];
})());
T('computer keyboard', 'home', .45, ['keyboard', 'keyboards', 'computer keyboard', 'typing keyboard', 'pc keyboard'], [m('plastic', '#2a2c30'), m('plastic', '#e8e8ec')], [
  box(1, .05, .38, 0, .03, 0, 0, { round: .02 }), ...[0, 1, 2, 3].flatMap(r => Array.from({ length: 13 - (r > 1 ? 1 : 0) }, (_, c) => box(.062, .03, .055, -.43 + c * .071 + (r % 2) * .03, .07, -.14 + r * .066, 1, { round: .012 }))),
  box(.42, .03, .055, -.02, .07, .125, 1, { round: .012 }), ...[-.35, -.27, .3, .38].map(x => box(.062, .03, .055, x, .07, .125, 1, { round: .012 }))]);
T('washing machine', 'home', .85, ['washing machine', 'washing machines', 'washer', 'tumble dryer', 'dryer', 'laundry machine'], [m('paint', '#f4f4f2'), GLASS('#b8d0dc', .45), m('brushed', '#c8ced6'), m('plastic', '#2a2e36'), m('plastic', '#3a8ad8')], [
  box(.6, .85, .6, 0, .425, 0, 0, { round: .04 }), box(.56, .14, .02, 0, .76, .3, 0, { round: .01 }), box(.18, .07, .01, -.16, .76, .31, 2, { round: .01 }),
  ...part('door@left', [tor(.2, .035, 0, .38, .31, 2, { rot: [PI / 2, 0, 0], tubSeg: 40 }), cyl(.19, .02, 0, .38, .3, 1, { rot: [PI / 2, 0, 0], seg: 36 })]), cyl(.17, .01, 0, .38, .285, 3, { rot: [PI / 2, 0, 0], seg: 36 }),
  cyl(.045, .03, .19, .76, .31, 2, { rot: [PI / 2, 0, 0] }), ...[.04, .1].map(x => box(.04, .025, .02, x, .76, .315, 4, { round: .006 })), box(.04, .12, .03, .22, .38, .32, 2, { round: .01 })]);

// music
T('harmonica', 'music', .1, ['harmonica', 'harmonicas', 'mouth organ', 'blues harp'], [m('brushed', '#c8ced6'), m('wood', '#6a4426'), m('plastic', '#141416')], [
  box(1, .1, .24, 0, .1, 0, 1, { round: .01 }), box(1.02, .07, .26, 0, .19, 0, 0, { round: .03 }), box(1.02, .06, .26, 0, .03, 0, 0, { round: .025 }),
  ...Array.from({ length: 10 }, (_, i) => box(.06, .06, .02, -.42 + i * .094, .1, .12, 2, { round: .005 }))]);
T('saxophone', 'music', .7, ['saxophone', 'saxophones', 'sax', 'alto sax', 'tenor sax'], [m('brushed', '#e2b84b'), m('plastic', '#1a1a1c'), m('brushed', '#f0d88a')], [
  ...tube(curve([[-.18, 1.04, 0], [-.07, 1.01, 0], [0, .92, 0], [.02, .7, 0], [.02, .4, 0], [.04, .18, 0], [.14, .08, 0], [.26, .14, 0], [.3, .32, 0], [.31, .44, 0]], 4), t => .02 + .085 * t ** 1.3, 0, true),
  cap([-.18, 1.04, 0], [-.27, 1.05, 0], .016, 1), R(lathe([[.09, 0], [.12, .07], [.19, .15], [.21, .17], [.18, .17], [.1, .08], [.07, 0]], 0, { seg: 32, at: [.31, .42, 0] })), cyl(.17, .01, .31, .57, 0, 1, { seg: 28 }),
  ...[.38, .48, .58, .68, .78].map(y => cyl(.028, .02, .03, y, .075, 2, { rot: [PI / 2, 0, 0] })), cap([.07, .36, .06], [.07, .8, .06], .006, 2)], { blend: .03 });
T('accordion', 'music', .5, ['accordion', 'accordions', 'squeezebox', 'concertina'], [m('paint', '#b8242a', { gloss: .8 }), m('fabric', '#1e1e22'), m('plastic', '#f4f2ee'), m('plastic', '#141416'), m('brushed', '#d8dce0')], [
  box(.26, .7, .36, -.38, .4, 0, 0, { round: .03 }), box(.26, .7, .36, .38, .4, 0, 0, { round: .03 }),
  ...Array.from({ length: 9 }, (_, i) => box(.052, i % 2 ? .62 : .68, i % 2 ? .3 : .36, -.2 + i * .05, .4, 0, i % 2 ? 1 : 2, { round: .01 })),
  ...Array.from({ length: 12 }, (_, i) => box(.16, .044, .02, .42, .12 + i * .05, .185, 2, { round: .005 })), ...[1, 2, 4, 5, 6, 8, 9].map(i => box(.09, .03, .03, .38, .095 + i * .05, .195, 3, { round: .004 })),
  ...Array.from({ length: 18 }, (_, i) => ball(.018, -.44 + (i % 3) * .06, .2 + Math.floor(i / 3) * .08, .185, 4))]);
T('gong', 'music', 1.5, ['gong', 'gongs', 'temple gong'], [m('brushed', '#d8a840'), m('wood', '#6a2a1a'), m('paint', '#c8242a'), m('fabric', '#f4f0e4')], [
  cyl(.36, .025, 0, .5, 0, 0, { rot: [PI / 2, 0, 0], seg: 48 }), tor(.36, .02, 0, .5, 0, 0, { rot: [PI / 2, 0, 0], tubSeg: 48 }), ball(.09, 0, .5, 0, 0, { scale: [1, 1, .4] }),
  ...[-1, 1].flatMap(s => [box(.07, 1, .07, s * .48, .5, 0, 1, { round: .015 }), box(.1, .06, .4, s * .48, .03, 0, 1, { round: .015 }), cap([s * .12, .97, 0], [s * .08, .85, 0], .008, 3)]), box(1.16, .08, .09, 0, 1, 0, 2, { round: .02 }),
  cap([.4, .03, .25], [.24, .32, .32], .012, 1), ball(.05, .24, .32, .32, 3)]);

// vehicles and things that carry you
T('sled', 'sports', 1.2, ['sled', 'sleds', 'sledge', 'sledges', 'toboggan', 'sleigh'], [m('wood', '#a85a2a'), m('paint', '#c8242a'), m('fabric', '#e8dcc0')], [
  ...[-.2, .2].flatMap(z => [...tube(curve([[-.5, .03, z], [0, .03, z], [.36, .03, z], [.5, .08, z], [.54, .18, z], [.48, .25, z], [.42, .22, z]], 3), .02, 1), ...[-.35, -.05, .25].map(x => box(.03, .14, .03, x, .1, z, 1, { round: .008 }))]),
  ...Array.from({ length: 7 }, (_, i) => box(.1, .025, .5, -.42 + i * .13, .18, 0, 0, { round: .008 })), ...[-.2, .2].map(z => box(.86, .03, .04, -.03, .155, z, 0, { round: .008 })),
  ...tube(curve([[.44, .2, -.2], [.62, .1, -.1], [.66, .06, .05], [.6, .1, .2], [.44, .2, .2]], 3), .008, 2)]);
T('snowboard', 'sports', 1.55, ['snowboard', 'snowboards', 'snow board'], [m('paint', '#2a6ab8'), m('plastic', '#1a1a1c'), m('paint', '#f0c020')], [
  ext([[-.5, .07], [-.43, .0], [.43, 0], [.5, .07], [.49, .088], [.42, .022], [-.42, .022], [-.49, .088]], .27, 0, 0, -.135, 0, { bevel: .008 }), box(.2, .004, .27, 0, .024, 0, 2, { round: 0 }),
  ...[-1, 1].flatMap(s => [box(.12, .02, .2, s * .2, .035, 0, 1, { rot: [0, s * .25, 0], round: .006 }), box(.025, .05, .2, s * .2 + .02, .065, 0, 1, { rot: [0, s * .25, 0], round: .008 }), box(.02, .14, .18, s * .2 - .055, .1, 0, 1, { rot: [0, s * .25, .2], round: .008 })])]);
T('raft', 'places', 2.5, ['raft', 'rafts', 'log raft', 'wooden raft'], [m('bark', '#6a4a2a'), m('fabric', '#c8b088'), m('fabric', '#f2ead8'), m('wood', '#8a5a32')], [
  ...Array.from({ length: 7 }, (_, i) => cyl(.065, 1 + (i % 2) * .06, 0, .065, -.39 + i * .13, 0, { rot: [0, 0, PI / 2], seg: 12 })), ...[-.36, .36].map(x => box(.05, .145, .94, x, .07, 0, 1, { round: .03 })),
  cyl(.022, .9, .05, .55, 0, 3), cap([.05, .95, 0], [.48, .95, 0], .012, 3), { puff: [[0, 0], [.4, .03], [.42, .62], [0, .62]], depth: .05, slot: 2, at: [.07, .32, 0] },
  cap([-.45, .14, .2], [.1, .14, .32], .015, 3), box(.14, .015, .08, .16, .14, .33, 3, { rot: [0, -.2, 0], round: .006 })]);
T('tram', 'places', 12, ['tram', 'trams', 'streetcar', 'streetcars', 'trolley car', 'trolley bus', 'cable car', 'light rail'], [m('paint', '#c8242a', { gloss: .8 }), m('paint', '#f2ead8'), SCREEN('#1a2430'), m('gunmetal', '#2a2c30'), m('brushed', '#c8ced6')], [
  box(1, .13, .2, 0, .11, 0, 0, { round: .03 }), box(1, .12, .2, 0, .24, 0, 1, { round: .02 }), box(.98, .05, .19, 0, .32, 0, 0, { round: .05 }),
  ...Array.from({ length: 7 }, (_, i) => -.39 + i * .13).flatMap(x => [box(.11, .085, .005, x, .245, .101, 2), box(.11, .085, .005, x, .245, -.101, 2)]), ...[-1, 1].map(s => box(.005, .09, .16, s * .5, .245, 0, 2)),
  box(.1, .2, .006, .38, .17, .102, 2), ...[-.3, .3].flatMap(x => [box(.18, .05, .16, x, .035, 0, 3, { round: .01 }), ...[-.05, .05].flatMap(dx => [-1, 1].map(s => cyl(.03, .01, x + dx, .03, s * .085, 3, { rot: [PI / 2, 0, 0] })))]),
  ...tube([[-.1, .345, 0], [0, .44, 0], [.1, .345, 0]], .006, 3), cap([-.05, .44, 0], [.05, .44, 0], .008, 4), ...[-1, 1].map(s => ball(.022, s * .5, .14, 0, 4))]);
T('tractor', 'places', 3.5, ['tractor', 'tractors', 'farm tractor'], [m('paint', '#2a8a3a', { gloss: .7 }), m('rubber', '#1e1e20'), m('paint', '#f0c020'), GLASS('#a8c8d8', .4), m('gunmetal', '#2a2c30')], [
  ...[-1, 1].flatMap(s => [...tyre(.3, .14, -.26, .3, s * .25, 1, 2), ...tyre(.17, .1, .36, .17, s * .2, 1, 2)]),
  box(.56, .22, .26, .2, .38, 0, 0, { round: .04 }), box(.04, .18, .22, .49, .37, 0, 4, { round: .01 }), box(.4, .06, .34, -.22, .45, 0, 0, { round: .02 }),
  ...[[-.04, .15], [-.04, -.15], [-.39, .15], [-.39, -.15]].map(([x, z]) => box(.03, .48, .03, x, .72, z, 4, { round: 0 })), box(.44, .04, .36, -.22, .96, 0, 0, { round: .015 }), box(.33, .44, .28, -.22, .71, 0, 3, { round: 0 }),
  cyl(.022, .32, .3, .62, .07, 4)]);
T('bulldozer', 'places', 5, ['bulldozer', 'bulldozers', 'dozer', 'bull dozer'], [m('paint', '#f0b020', { gloss: .6 }), m('rubber', '#1e1e20'), m('gunmetal', '#3a3c40'), GLASS('#a8c8d8', .4), m('brushed', '#8a9098')], [
  ...[-1, 1].flatMap(s => [box(.72, .2, .14, -.05, .12, s * .22, 1, { round: .09 }), ...[-.3, -.12, .06, .22].map(x => cyl(.06, .02, x, .1, s * .295, 2, { rot: [PI / 2, 0, 0] })), cap([.2, .14, s * .22], [.42, .12, s * .22], .025, 0)]),
  box(.6, .2, .3, -.06, .3, 0, 0, { round: .03 }), box(.3, .14, .26, .1, .46, 0, 0, { round: .03 }), cyl(.02, .2, .14, .6, .06, 2),
  ...[[-.08, .13], [-.08, -.13], [-.34, .13], [-.34, -.13]].map(([x, z]) => box(.025, .32, .025, x, .55, z, 2, { round: 0 })), box(.32, .03, .32, -.21, .72, 0, 0, { round: .01 }), box(.24, .28, .24, -.21, .54, 0, 3, { round: 0 }),
  ext([[.38, .02], [.44, .02], [.49, .1], [.48, .25], [.43, .35], [.39, .35], [.43, .25], [.44, .1]], .64, 0, 0, -.32, 4, { bevel: .01 }), ...[-1, 1].map(s => cap([.18, .44, s * .1], [.42, .28, s * .1], .02, 4))]);
T('forklift', 'places', 2.5, ['forklift', 'forklifts', 'fork lift', 'fork lift truck', 'forklift truck'], [m('paint', '#f08a1a', { gloss: .6 }), m('rubber', '#1e1e20'), m('gunmetal', '#2a2c30'), m('wood', '#b8875a'), m('plastic', '#1a1a1c'), m('fabric', '#c8a070')], [
  ...[-1, 1].flatMap(s => [...tyre(.13, .1, .2, .13, s * .2, 1, 2), ...tyre(.11, .09, -.25, .11, s * .19, 1, 2)]),
  box(.6, .2, .36, -.03, .24, 0, 0, { round: .04 }), box(.16, .34, .38, -.3, .3, 0, 0, { round: .05 }), box(.12, .08, .18, -.1, .38, 0, 4, { round: .03 }), box(.04, .16, .18, -.15, .46, 0, 4, { round: .02 }),
  ...[[.2, .16], [.2, -.16], [-.22, .16], [-.22, -.16]].map(([x, z]) => box(.03, .5, .03, x, .58, z, 2, { round: 0 })), box(.48, .03, .36, -.01, .84, 0, 2, { round: 0 }),
  ...[-.1, .1].map(z => box(.04, 1, .04, .38, .5, z, 2, { round: 0 })), box(.04, .04, .26, .38, .98, 0, 2), box(.03, .2, .34, .41, .2, 0, 2),
  ...[-.09, .09].flatMap(z => [box(.42, .03, .06, .62, .06, z, 2, { round: 0 }), box(.03, .22, .06, .42, .16, z, 2, { round: 0 })]),
  box(.42, .02, .42, .64, .115, 0, 3, { round: 0 }), ...[-.19, 0, .19].map(z => box(.42, .06, .04, .64, .075, z, 3, { round: 0 })), box(.34, .26, .34, .64, .26, 0, 5, { round: .01 })]);
T('unicycle', 'sports', 1.1, ['unicycle', 'unicycles', 'monocycle'], [m('rubber', '#1e1e20'), m('brushed', '#c8ced6'), m('paint', '#c8242a'), m('plastic', '#1a1a1c')], [
  ...wheel(.26, 0, .26, 0, 0, 1, 18, .03), ...[-1, 1].map(s => cap([0, .26, s * .05], [0, .58, s * .04], .015, 2)), box(.06, .04, .12, 0, .6, 0, 2, { round: .01 }), cyl(.016, .28, 0, .74, 0, 1),
  sbox(.24, .06, .1, 0, .9, 0, 3, { round: .03 }), cap([0, .26, .07], [.1, .18, .07], .012, 1), cap([0, .26, -.07], [-.1, .34, -.07], .012, 1), box(.04, .015, .08, .1, .18, .11, 3), box(.04, .015, .08, -.1, .34, -.11, 3)]);
T('wagon', 'places', 2.2, ['wagon', 'wagons', 'farm cart', 'wooden cart', 'horse cart', 'hay cart', 'ox cart'], [m('wood', '#9a6a3a'), m('wood', '#5a3a22'), m('gunmetal', '#2a2c30')], [
  box(.9, .04, .44, 0, .34, 0, 0, { round: .01 }), ...[-1, 1].flatMap(s => [box(.9, .14, .03, 0, .43, s * .21, 0, { round: .008 }), box(.03, .14, .42, s * .44, .43, 0, 0, { round: .008 })]),
  ...[[-.3, .26], [.3, .26], [-.3, -.26], [.3, -.26]].flatMap(([x, z]) => wheel(.2, x, .2, z, 1, 1, 10, .022)), ...[-.3, .3].map(x => cyl(.02, .56, x, .2, 0, 2, { rot: [PI / 2, 0, 0] })),
  cap([.44, .3, .1], [.82, .22, .02], .018, 1), cap([.44, .3, -.1], [.82, .22, -.02], .018, 1), cap([.82, .22, -.08], [.82, .22, .08], .018, 1)]);
T('chariot', 'places', 2, ['chariot', 'chariots', 'war chariot', 'roman chariot'], [m('brushed', '#d8a840'), m('wood', '#6a3a1a'), m('paint', '#9a1a2a'), m('gunmetal', '#2a2c30')], [
  ...[-.3, .3].flatMap(z => wheel(.3, -.05, .3, z, 1, 0, 8, .03)), cyl(.025, .66, -.05, .3, 0, 3, { rot: [PI / 2, 0, 0] }), box(.36, .04, .5, 0, .34, 0, 1, { round: .01 }),
  ...Array.from({ length: 9 }, (_, i) => { const a = -PI / 2 + i * PI / 8, h = .2 + .2 * Math.cos(a); return box(.025, h, .1, .02 + Math.cos(a) * .2, .36 + h / 2, Math.sin(a) * .25, 2, { rot: [0, -a, 0], round: .005 }); }),
  ...tube(Array.from({ length: 9 }, (_, i) => { const a = -PI / 2 + i * PI / 8; return [.02 + Math.cos(a) * .205, .36 + .2 + .2 * Math.cos(a), Math.sin(a) * .255]; }), .014, 0),
  cap([.2, .34, 0], [.9, .5, 0], .02, 1), cap([.9, .5, -.2], [.9, .5, .2], .018, 1)]);
T('zeppelin', 'places', 40, ['zeppelin', 'zeppelins', 'airship', 'airships', 'blimp', 'blimps', 'dirigible'], [m('fabric', '#c8ccd0'), m('paint', '#2a2c30'), GLASS('#a8c8d8', .5), m('paint', '#c8242a'), m('brushed', '#8a9098')], [
  R(lathe(smooth([[0, -.5], [.08, -.46], [.14, -.36], [.17, -.2], [.17, .1], [.15, .3], [.1, .44], [.04, .5], [0, .5]]), 0, { seg: 40, rot: [0, 0, -PI / 2], at: [0, .32, 0] })),
  box(.2, .06, .07, .05, .13, 0, 1, { round: .03 }), box(.16, .02, .072, .05, .135, 0, 2, { round: .005 }), cap([.0, .15, 0], [.0, .17, 0], .02, 1),
  ext([[-.4, .06], [-.25, .12], [-.45, .28], [-.52, .26]], .014, 0, .32, -.007, 3, { bevel: .003 }), ext([[-.4, -.06], [-.52, -.26], [-.45, -.28], [-.25, -.12]], .014, 0, .32, -.007, 3, { bevel: .003 }),
  ext([[-.4, .06], [-.25, .12], [-.45, .28], [-.52, .26]], .014, 0, .32 + .007, 0, 3, { rot: [PI / 2, 0, 0], bevel: .003 }), ext([[-.4, .06], [-.25, .12], [-.45, .28], [-.52, .26]], .014, 0, .32 - .007, 0, 3, { rot: [-PI / 2, 0, 0], bevel: .003 }),
  ...[-1, 1].flatMap(s => [cap([.06, .2, s * .19], [.16, .2, s * .19], .025, 4), cyl(.06, .004, .03, .2, s * .19, 1, { rot: [0, 0, PI / 2], seg: 16 })]),
  ...[[-.2, .168], [0, .172], [.2, .162]].map(([x, r]) => tor(r, .004, x, .32, 0, 1, { rot: [0, 0, PI / 2], tubSeg: 40 }))]);
T('hot air balloon', 'places', 15, ['hot air balloon', 'hot air balloons', 'hot-air balloon', 'air balloon'], [m('stripes', '#e8343a', { stripe: '#f8c83a', angle: 0, count: 1 }), m('wood', '#8a6a3a'), m('fabric', '#e8dcc0'), m('gunmetal', '#3a3c40'), m('crystal', '#ff9030', { glow: 2.5 }), m('leather', '#5a3a22')], [
  R(lathe(smooth([[0, .34], [.08, .36], [.2, .44], [.38, .64], [.45, .82], [.42, 1], [.3, 1.12], [.12, 1.18], [0, 1.19]]), 0, { seg: 48, uv: [12, 1], ribs: 12, rib: .035, ribSharp: 1 })),
  lathe([[.07, .27], [.085, .27], [.085, .36], [.07, .36]], 2, { seg: 20 }), ball(.04, 0, 1.19, 0, 2, { scale: [1, .3, 1], seg: 12 }),
  lathe([[0, 0], [.075, 0], [.08, .1], [.07, .1], [.068, .012], [0, .012]], 1, { seg: 4, rot: [0, PI / 4, 0], ribs: 0 }), ...[[1, 1], [1, -1], [-1, 1], [-1, -1]].map(([a, b]) => cap([a * .056, .1, b * .056], [a * .056, .03, b * .056], .006, 1)),
  ...[0, 1, 2, 3].map(i => box(i % 2 ? .016 : .12, .012, i % 2 ? .12 : .016, (i === 1 ? 1 : i === 3 ? -1 : 0) * .056, .105, (i === 0 ? 1 : i === 2 ? -1 : 0) * .056, 5, { round: .004, seg: 1 })),
  ...[0, 1, 2, 3, 4, 5, 6].map(k => box(.118, .004, .118, 0, .02 + k * .012, 0, 1, { round: 0, rot: [0, PI / 4 * 0, 0] })).filter((_, k) => k % 2),
  ...[[1, 1], [1, -1], [-1, 1], [-1, -1]].flatMap(([a, b]) => [cap([a * .055, .11, b * .055], [a * .045, .2, b * .045], .004, 3), cap([a * .045, .2, b * .045], [a * .075, .28, b * .075], .003, 3)]),
  ...[-1, 1].map(s => cyl(.018, .05, s * .022, .2, 0, 3, { seg: 10 })), box(.09, .008, .09, 0, .2, 0, 3, { round: 0 }), S(cone(.025, .07, 0, .23, 0, 4))]);
T('parachute', 'places', 6, ['parachute', 'parachutes', 'supply drop', 'air drop', 'chute'], [m('stripes', '#e8343a', { stripe: '#f4f2ee', angle: 0, count: 1 }), m('fabric', '#e8dcc0'), m('wood', '#8a6a3a'), m('fabric', '#4a5a32')], [
  R(lathe([...smooth([[.5, .6], [.47, .72], [.38, .85], [.22, .95], [0, 1]]), ...smooth([[0, .98], [.21, .93], [.37, .83], [.455, .71], [.48, .6]])], 0, { seg: 40, uv: [10, 1] })),
  ...ring(10, a => cap([Math.cos(a) * .49, .6, Math.sin(a) * .49], [Math.cos(a) * .07, .19, Math.sin(a) * .07], .004, 1)),
  box(.2, .18, .2, 0, .09, 0, 2, { round: .01 }), box(.21, .03, .21, 0, .12, 0, 3, { round: .004 }), box(.03, .19, .21, 0, .09, 0, 3, { round: .004 })]);
T('moon rover', 'space', 3, ['moon rover', 'mars rover', 'lunar rover', 'rover', 'moon buggy', 'space rover', 'planet rover'], [m('brushed', '#c8ced6'), m('brushed', '#d8a840'), m('rubber', '#3a3c40'), SCREEN('#1a2a5a'), m('gunmetal', '#2a2c30'), SCREEN()], [
  box(.7, .1, .4, 0, .36, 0, 0, { round: .02 }), box(.4, .14, .3, -.05, .48, 0, 1, { round: .02 }), box(.5, .012, .46, -.05, .56, 0, 3, { round: .004 }),
  ...[-.32, 0, .32].flatMap(x => [-1, 1].flatMap(s => [...part('wheel', [cyl(.1, .08, x, .1, s * .3, 2, { rot: [PI / 2, 0, 0], seg: 20 }), cyl(.05, .086, x, .1, s * .3, 4, { rot: [PI / 2, 0, 0] })]), cap([x, .1, s * .26], [x * .8, .34, s * .19], .015, 4)])),
  cyl(.015, .26, .28, .69, 0, 4), box(.1, .07, .14, .28, .84, 0, 0, { round: .01 }), ...[-1, 1].map(s => cyl(.022, .02, .335, .84, s * .035, 5, { rot: [0, 0, PI / 2] })),
  R(lathe([[0, 0], [.1, .03], [.12, .05], [.1, .05], [0, .02]], 0, { at: [-.22, .64, 0], rot: [0, 0, .5], seg: 24 })), cyl(.008, .08, -.2, .6, 0, 4)]);
T('drone', 'toys', .4, ['drone', 'drones', 'quadcopter', 'quadcopters', 'quad copter', 'camera drone'], [m('plastic', '#e8e8ec'), m('plastic', '#2a2c30'), m('plastic', '#3a3c42', { transparent: true, opacity: .5 }), m('crystal', '#3ae87a', { glow: 1.5 }), SCREEN()], [
  sbox(.3, .1, .3, 0, .22, 0, 0, { round: .05 }),
  ...ring(4, a => { const b = a + PI / 4, c = Math.cos(b), s = Math.sin(b), x = c * .36, z = s * .36; return [cap([c * .1, .22, s * .1], [x, .24, z], .025, 0), cyl(.04, .06, x, .27, z, 1), ...part('rotor', [cyl(.17, .006, x, .31, z, 2, { seg: 28 }), box(.22, .006, .03, x, .31, z, 1, { rot: [0, b, 0], round: .003 })]), ball(.012, c * .4, .24, s * .4, 3)]; }).flat(),
  ...[-1, 1].flatMap(s => [cap([-.08, .17, s * .1], [-.08, .02, s * .14], .01, 1), cap([.08, .17, s * .1], [.08, .02, s * .14], .01, 1), cap([-.14, .02, s * .14], [.14, .02, s * .14], .012, 1)]),
  ball(.05, .12, .14, 0, 1), cyl(.025, .02, .17, .14, 0, 4, { rot: [0, 0, PI / 2] })]);

// other things
T('tyre', 'places', .65, ['tyre', 'tyres', 'tire', 'tires', 'car tyre', 'car tire', 'spare tyre', 'spare tire', 'rubber tyre', 'old tyre'], [m('rubber', '#1e1e20'), m('brushed', '#c8ced6'), m('gunmetal', '#3a3c40')], [
  tor(.34, .14, 0, .48, 0, 0, { rot: [PI / 2, 0, 0], tubSeg: 48, scale: [1, 1.4, 1] }), ...ring(30, a => box(.06, .04, .36, Math.cos(a) * .47, .48 + Math.sin(a) * .47, 0, 0, { rot: [0, 0, a - PI / 2], round: .01 })),
  cyl(.22, .22, 0, .48, 0, 1, { rot: [PI / 2, 0, 0], seg: 28 }), cyl(.07, .24, 0, .48, 0, 2, { rot: [PI / 2, 0, 0], seg: 16 }), ...ring(5, a => cyl(.018, .25, Math.cos(a) * .12, .48 + Math.sin(a) * .12, 0, 2, { rot: [PI / 2, 0, 0], seg: 6 }))]);
T('beehive', 'nature', .5, ['beehive', 'beehives', 'bee hive', 'hive', 'skep', 'bee skep'], [m('fabric', '#d8a840'), m('plastic', '#1a1410'), m('plastic', '#f0c020'), m('plastic', '#f4f8ff', { transparent: true, opacity: .5 })], [
  R(lathe(smooth([[0, 0], [.4, 0], [.44, .15], [.42, .35], [.34, .55], [.2, .7], [0, .76]]), 0, { seg: 36 })), ...[[.06, .41], [.18, .44], [.3, .43], [.42, .395], [.53, .34], [.63, .26]].map(([y, r]) => tor(r, .03, 0, y, 0, 0, { tubSeg: 40 })),
  sball(.08, 0, .07, .41, 1, { scale: [1.4, 1, .4] }),
  ...[[.42, .55, .3], [-.38, .42, .36], [.18, .82, .2]].flatMap(([x, y, z]) => [ball(.025, x - .03, y, z, 2), ball(.027, x, y, z, 1), ball(.025, x + .03, y, z, 2), ball(.03, x, y + .035, z + .02, 3, { scale: [1, .2, .6] }), ball(.03, x, y + .035, z - .02, 3, { scale: [1, .2, .6] })])]);
T('coin block', 'toys', .5, ['coin block', 'coin blocks', 'coin box', 'bonus block', 'gold block', 'treasure block'], [m('brushed', '#e2b84b'), m('brushed', '#f4d870'), m('gunmetal', '#5a4a20')], [
  box(1, 1, 1, 0, .5, 0, 0, { round: .06 }), ...[[0, .5, .51, PI / 2, 0], [0, .5, -.51, PI / 2, 0], [.51, .5, 0, 0, PI / 2], [-.51, .5, 0, 0, PI / 2], [0, 1.01, 0, 0, 0]].flatMap(([x, y, z, rx, rz]) => [cyl(.27, .04, x, y, z, 1, { rot: [rx, 0, rz], seg: 32 }), cyl(.2, .06, x, y, z, 0, { rot: [rx, 0, rz], seg: 32 })]),
  ...[-1, 1].flatMap(a => [-1, 1].flatMap(b => [ball(.035, a * .4, .5 + b * .4, .5, 2), ball(.035, .5, .5 + b * .4, a * .4, 2)]))]);
T('dress', 'clothes', 1.2, ['dress', 'dresses', 'gown', 'gowns', 'ball gown', 'frock', 'party dress', 'wedding dress', 'sundress'], [m('fabric', '#c8306a'), m('fabric', '#f4e8ee'), m('brushed', '#e2b84b')], [
  R(lathe(smooth([[0, 0], [.42, 0], [.44, .02], [.36, .2], [.22, .45], [.13, .6], [.12, .64], [0, .64]]), 0, { seg: 48, ribs: 16, rib: .07, ribSharp: .8 })), lathe(smooth([[0, .62], [.13, .62], [.11, .7], [.135, .82], [.14, .9], [0, .9]]), 0, { seg: 32, scale: [1, 1, .7] }),
  tor(.125, .018, 0, .63, 0, 1, { scale: [1, 1, .72], tubSeg: 32 }), ...[-1, 1].flatMap(s => [cap([s * .09, .89, .05], [s * .1, .98, 0], .012, 0), cap([s * .1, .98, 0], [s * .09, .89, -.05], .012, 0)]),
  ...[-1, 1].map(s => sball(.04, s * .045, .63, .09, 1, { scale: [1.3, .9, .5] })), ball(.022, 0, .63, .1, 1, { seg: 10 }), ...[-1, 1].map(s => cap([s * .01, .62, .1], [s * .05, .5, .14], .012, 1)),
  ...ring(32, a => ball(.022, Math.cos(a) * .435, .03, Math.sin(a) * .435, 1, { seg: 6 }))]);
T('jacket', 'clothes', .7, ['jacket', 'jackets', 'coat', 'coats', 'hoodie', 'hoodies', 'blazer', 'anorak', 'raincoat', 'parka', 'leather jacket'], [m('fabric', '#3a5a3a'), m('brushed', '#c8ced6'), m('fabric', '#2a3a2a')], [
  { puff: [[-.3, 0], [.3, 0], [.3, .55], [.4, .12], [.56, .15], [.46, .75], [.36, .9], [.12, .95], [0, .86], [-.12, .95], [-.36, .9], [-.46, .75], [-.56, .15], [-.4, .12], [-.3, .55]], depth: .14, slot: 0 },
  box(.015, .82, .02, 0, .43, .068, 1, { round: .004 }), ...[-1, 1].flatMap(s => [box(.14, .1, .02, s * .16, .22, .06, 2, { round: .01 }), box(.17, .05, .1, s * .48, .14, 0, 2, { rot: [0, 0, s * .2], round: .02 }), { puff: [[0, 0], [s * .14, .02], [s * .12, .14]], depth: .03, slot: 2, at: [0, .78, .06] }]), box(.6, .06, .15, 0, .03, 0, 2, { round: .02 })]);

// ---- things games ask for (Rob 11-23: popular, everyday and each game type's own): combat, loot, platforms, puzzles
T('whip', 'treasure', .8, ['whip', 'whips', 'bullwhip', 'leather whip', 'lash'], [m('leather', '#6a4228'), m('leather', '#3a2416'), m('brushed', '#c8a040')], [
  cyl(.045, .34, -.36, .05, .2, 1, { rot: [0, 0, PI / 2 - .12], seg: 12 }), ball(.06, -.54, .03, .2, 2), cyl(.05, .03, -.18, .07, .2, 2, { rot: [0, 0, PI / 2 - .12] }),
  ...tube([[-.17, .07, .2], [0, .05, .25], ...Array.from({ length: 40 }, (_, i) => { const a = i / 40 * PI * 3.4, r = .32 - i * .006; return [.12 + Math.cos(a + PI) * r * -1, .03, Math.sin(a) * r * .9]; })], t => .028 - t * .02, 0)]);
T('nunchucks', 'treasure', .6, ['nunchucks', 'nunchuck', 'nunchaku', 'nunchakus', 'chucks'], [m('wood', '#3a2418', { gloss: .6 }), m('brushed', '#c8ced6')], [
  lathe([[0, 0], [.05, 0], [.056, .02], [.056, .53], [.05, .55], [0, .55]], 0, { seg: 8, facets: true, at: [-.62, .056, .12], rot: [0, .2, -PI / 2] }),
  lathe([[0, 0], [.05, 0], [.056, .02], [.056, .53], [.05, .55], [0, .55]], 0, { seg: 8, facets: true, at: [.62, .056, -.05], rot: [0, PI - .3, -PI / 2] }),
  cyl(.03, .02, -.08, .056, .011, 1, { rot: [0, .2, -PI / 2], seg: 12 }), cyl(.03, .02, .095, .056, -.213, 1, { rot: [0, PI - .3, -PI / 2], seg: 12 }),
  ...Array.from({ length: 6 }, (_, i) => { const t = (i + .5) / 6, x = -.08 + t * .175, z = .011 - t * .224 + Math.sin(t * PI) * .05; return tor(.02, .006, x, .03 + (i % 2) * .01, z, 1, { rot: i % 2 ? [PI / 2, .9, 0] : [0, .9, 0], scale: [1.5, 1, 1], tubSeg: 12, seg: 6 }); })]);
T('tnt crate', 'treasure', .6, ['tnt', 'tnt crate', 'tnt box', 'box of tnt', 'crate of tnt', 'explosives crate', 'box of dynamite'], [m('wood', '#b8823c'), m('paint', '#c82a1e'), m('paint', '#f2ead8'), m('gunmetal', '#3a3c40')], [
  box(1, .8, .8, 0, .4, 0, 0, { round: .02 }), ...[-1, 1].flatMap(a => [-1, 1].flatMap(b => [box(.07, .82, .07, a * .48, .4, b * .38, 3, { round: .01 }), box(1.02, .07, .07, 0, b > 0 ? .78 : .02, a * .38, 3, { round: .01 }), box(.07, .07, .82, a * .48, b > 0 ? .78 : .02, 0, 3, { round: .01 })])),
  box(.7, .34, .02, 0, .4, .405, 1, { round: .01 }), ...[-.2, 0, .2].map(x => box(.12, .2, .012, x, .4, .42, 2, { round: 0 }))]);
T('landmine', 'treasure', .3, ['landmine', 'land mine', 'landmines', 'mine', 'mines', 'proximity mine', 'pressure plate mine'], [m('paint', '#4a5a32'), m('gunmetal', '#2a2c30'), m('paint', '#c82a1e', { glow: .8 })], [
  cylT(.42, .5, .16, 0, .08, 0, 0, { seg: 36 }), cylT(.3, .4, .06, 0, .19, 0, 0, { seg: 36 }), cyl(.12, .05, 0, .24, 0, 1, { seg: 20 }), ball(.035, 0, .27, 0, 2), ...ring(8, a => box(.06, .05, .04, Math.cos(a) * .46, .08, Math.sin(a) * .46, 1, { rot: [0, -a, 0] }))]);
T('catapult', 'treasure', 3, ['catapult', 'catapults', 'trebuchet', 'siege engine', 'mangonel', 'ballista', 'onager'], [m('wood', '#8a5a32'), m('wood', '#6a4226'), m('gunmetal', '#3a3c40'), m('leather', '#5a3a20'), m('stone', '#8a8680')], [
  ...[-1, 1].flatMap(s => [box(1, .08, .08, 0, .14, s * .3, 0), cap([-.1, .14, s * .3], [.08, .62, s * .3], .04, 0), cap([.25, .14, s * .3], [.08, .62, s * .3], .04, 0)]),
  ...[-.4, .4].map(x => box(.08, .08, .68, x, .14, 0, 0)), cyl(.03, .7, .08, .6, 0, 2, { rot: [PI / 2, 0, 0] }), ...[-.38, .38].flatMap(x => [-1, 1].map(s => cyl(.13, .05, x, .13, s * .36, 1, { rot: [PI / 2, 0, 0], seg: 16 }))),
  cap([.3, .4, 0], [-.4, .92, 0], .035, 1), R({ ball: .1, at: [-.43, .95, 0], slot: 3, scale: [1, .45, 1] }), ball(.075, -.43, 1.02, 0, 4)]);
T('missile', 'space', 3, ['missile', 'missiles', 'guided missile', 'cruise missile', 'torpedo', 'warhead', 'homing missile'], [m('paint', '#e8e8e4', { gloss: .7 }), m('paint', '#c82a1e'), m('gunmetal', '#3a3c40'), m('paint', '#e8c020'), m('crystal', '#f8a030', { glow: 2 })], [
  cyl(.1, .9, 0, .5, 0, 0, { rot: [0, 0, PI / 2], seg: 32 }), R(lathe(smooth([[0, 0], [.1, 0], [.095, .08], [.08, .16], [.05, .23], [0, .28]], 2), 1, { seg: 32, rot: [0, 0, -PI / 2], at: [.45, .5, 0] })),
  cylT(.08, .1, .08, -.47, .5, 0, 2, { rot: [0, 0, PI / 2], seg: 24 }), cyl(.06, .01, -.515, .5, 0, 4, { rot: [0, 0, PI / 2], seg: 20 }),
  ...ring(4, a => ext([[0, 0], [.22, 0], [.12, .14], [0, .14]], .012, -.42, .5, 0, 1, { rot: [a, 0, 0], bevel: .003 })), ...ring(4, a => ext([[0, 0], [.12, 0], [.06, .07], [0, .07]], .01, .3, .5, 0, 0, { rot: [a, 0, 0], bevel: .002 })),
  ...[-.2, .1, .35].map(x => tor(.101, .006, x, .5, 0, 2, { rot: [0, 0, PI / 2], tubSeg: 32, seg: 4 })), ...[0, 1, 2, 3, 4].map(i => box(.03, .015, .006, -.1 + i * .06, .55, .098, i % 2 ? 2 : 3, { round: 0, rot: [-.3, 0, 0] })),
  ...ring(8, a => box(.06, .006, .006, .05, .5 + Math.sin(a) * .1, Math.cos(a) * .1, 2, { round: 0 }))]);
T('bullet', 'treasure', .06, ['bullet', 'cartridge', 'round of ammo', 'shotgun shell', 'bullet casing'], [m('brushed', '#d8a840'), m('brushed', '#b87a40'), m('brushed', '#c8ced6')], [
  lathe([[0, 0], [.21, 0], [.21, .04], [.18, .05], [.18, .07], [.2, .085], [.2, .66], [.19, .7], [0, .7]], 0, { seg: 32 }), cyl(.06, .006, 0, -.002, 0, 2, { seg: 16 }),
  R(lathe(smooth([[0, 0], [.185, 0], [.18, .14], [.15, .26], [.1, .36], [.04, .41], [0, .42]], 2), 1, { seg: 32, at: [0, .69, 0] })), tor(.19, .008, 0, .69, 0, 0, { tubSeg: 32, seg: 6 })]);
T('dart', 'sports', .15, ['dart', 'darts', 'throwing dart'], [m('brushed', '#c8ced6'), m('plastic', '#c82a1e'), m('brushed', '#2a2c30')], [
  cone(.022, .25, .5, .5, 0, 0, { rot: [0, 0, -PI / 2] }), cyl(.05, .34, .33, .5, 0, 2, { rot: [0, 0, PI / 2], seg: 16 }), cyl(.025, .3, .03, .5, 0, 1, { rot: [0, 0, PI / 2] }),
  ...ring(4, a => ext([[0, 0], [.26, 0], [.26, .1], [.08, .14]], .008, -.4, .5, 0, 1, { rot: [a, 0, 0] }))]);
T('amulet', 'treasure', .12, ['amulet', 'amulets', 'magic amulet', 'medallion', 'pendant of power', 'charm of power'], [m('brushed', '#e2b84b'), m('crystal', '#2ab87a', { glow: .7 }), m('brushed', '#a87a2a')], [
  tor(.36, .04, 0, .42, 0, 0, { tubSeg: 40 }), cyl(.3, .06, 0, .42, 0, 2, { rot: [PI / 2, 0, 0], seg: 36 }), R({ ball: .17, at: [0, .42, .03], slot: 1, seg: 8, scale: [1, 1, .55] }),
  ...ring(8, a => ball(.035, Math.cos(a) * .36, .42 + Math.sin(a) * .36, .04, 0)), tor(.06, .02, 0, .84, 0, 0, { rot: [0, PI / 2, 0] }), ...tube([[0, .9, 0], [-.3, 1.1, -.05], [-.5, 1.4, -.1]], .012, 0), ...tube([[0, .9, 0], [.3, 1.1, -.05], [.5, 1.4, -.1]], .012, 0)]);
T('magic orb', 'treasure', .25, ['orbs', 'magic orb', 'power orb', 'energy orb', 'glowing orb'], [m('crystal', '#8a5af0', { glow: 1.2 }), m('brushed', '#e2b84b'), m('stone', '#3a3440')], [
  ball(.36, 0, .56, 0, 0, { seg: 36 }), ...ring(4, a => cap([Math.cos(a) * .2, .2, Math.sin(a) * .2], [Math.cos(a) * .3, .4, Math.sin(a) * .3], .03, 1)), tor(.24, .03, 0, .24, 0, 1, { tubSeg: 36 }), cylT(.2, .26, .14, 0, .07, 0, 2, { seg: 24 })]);
// gems, each its own cut and colour (they were one blue-white cut whatever the name)
T('ruby', 'treasure', .08, ['ruby', 'rubies', 'red gem', 'red jewel', 'garnet'], [m('plastic', '#d0142a', { rough: .04, clear: 1, glow: .25 })], [
  R({ lathe: [[0, 0], [.3, .22], [.48, .38], [.5, .42], [.42, .5], [.34, .56], [0, .56]], slot: 0, seg: 8, facets: true, scale: [1, 1, .8] })]);
T('emerald', 'treasure', .08, ['emerald', 'emeralds', 'green gem', 'green jewel', 'jade'], [m('plastic', '#14a84a', { rough: .04, clear: 1, glow: .25 })], [
  ext([[-.18, 0], [.18, 0], [.3, .12], [.3, .68], [.18, .8], [-.18, .8], [-.3, .68], [-.3, .12]], .3, 0, 0, 0, 0, { bevel: .09 })]);
T('sapphire', 'treasure', .08, ['sapphire', 'sapphires', 'blue gem', 'blue jewel'], [m('plastic', '#1a46d8', { rough: .04, clear: 1, glow: .25 })], [
  R({ lathe: [[0, 0], [.3, .2], [.5, .36], [.5, .4], [.4, .49], [.3, .55], [0, .55]], slot: 0, seg: 12, facets: true, scale: [1.2, 1, .9] })]);
T('diamond', 'treasure', .06, ['diamond', 'diamonds', 'white gem', 'brilliant', 'cut diamond'], [m('plastic', '#eaf6ff', { rough: .04, clear: 1, glow: .25 })], [
  R({ lathe: [[0, 0], [.3, .26], [.5, .46], [.5, .5], [.4, .6], [.28, .67], [0, .67]], slot: 0, seg: 16, facets: true })]);
T('amethyst', 'treasure', .1, ['amethyst', 'amethysts', 'purple gem', 'purple crystal', 'violet gem', 'topaz', 'yellow gem'], [m('crystal', '#9a3ae0', { glow: .5, frost: .15, density: 1 }), m('stone', '#8a8480')], [
  sbox(.7, .16, .5, 0, .08, 0, 1, { round: .08 }), sball(.14, -.28, .12, .14, 1, { scale: [1, .6, 1] }), sball(.12, .3, .1, -.12, 1, { scale: [1, .6, 1] }),
  ...[[0, 0, .55, 0], [-.18, .05, .4, .35], [.2, -.04, .42, -.4], [.05, .15, .32, .15], [-.05, -.15, .3, -.2], [.26, .14, .2, -.6], [-.28, -.1, .22, .7]].map(([x, z, h, r], i) => lathe([[0, 0], [.09 - (i > 4 ? .03 : 0), 0], [.09 - (i > 4 ? .03 : 0), h], [0, h + .13 - (i > 4 ? .04 : 0)]], 0, { seg: 6, facets: true, at: [x, .1, z], rot: [r * .3, i * .7, -r] }))]);
T('pouch', 'treasure', .2, ['pouch', 'pouches', 'coin purse', 'purse of coins', 'money pouch', 'drawstring bag', 'small bag', 'herb pouch'], [m('leather', '#8a5a34'), m('fabric', '#d8c8a0'), m('brushed', '#e2b84b')], [
  R(lathe(smooth([[0, 0], [.3, .03], [.42, .2], [.4, .4], [.24, .58], [.16, .64], [.22, .76], [0, .76]]), 0, { seg: 32 })), tor(.17, .025, 0, .62, 0, 1, { tubSeg: 28 }),
  ...tube([[.16, .62, .08], [.25, .5, .3], [.28, .38, .34]], .015, 1), ...[0, 1, 2].map(i => cyl(.08, .02, -.1 + i * .06, .78 + i * .015, .02 * i, 2, { rot: [.4 + i * .3, 0, .2], seg: 16 }))]);
T('bracelet', 'clothes', .08, ['bracelet', 'bracelets', 'bangle', 'bangles', 'wristband', 'charm bracelet'], [m('brushed', '#e2b84b'), m('crystal', '#e83a6a', { glow: .3 }), m('plastic', '#3a8ae8', { rough: .1, clear: 1 })], [
  ...ring(28, (a, i) => tor(.045, .012, Math.cos(a) * .42, .5, Math.sin(a) * .42 * .3, 0, { rot: i % 2 ? [0, -a + PI / 2, 0] : [PI / 2, 0, a + PI / 2], tubSeg: 10, seg: 4, scale: [1.3, 1, 1] })).map(t => ({ ...t, at: [t.at[0], .5 + Math.sin(Math.atan2(t.at[2] / .3, t.at[0])) * .42, t.at[2]] })),
  ...[[-.25, 1], [0, 2], [.25, 0]].map(([x, s], i) => [cap([x, .08, .13], [x, .02, .13], .006, 0, { seg: 4 }), i === 0 ? { puff: [[0, -.1], [.08, -.02], [.06, .04], [0, .01], [-.06, .04], [-.08, -.02]], depth: .03, slot: s, at: [x, -.02, .13] } : i === 1 ? { puff: star(5, .07, .03), depth: .02, slot: s, at: [x, -.05, .13] } : ball(.04, x, -.03, .13, s, { seg: 12 })]).flat()]);
T('spider web', 'nature', .8, ['spider web', 'spider webs', 'spiderweb', 'cobweb', 'cobwebs', 'web', 'webs'], [m('plastic', '#e8eef0', { transparent: true, opacity: .8 })], [
  ...ring(12, a => cap([0, .5, 0], [Math.cos(a) * .5, .5 + Math.sin(a) * .5, 0], .006)), ...[.08, .15, .22, .29, .36, .43].flatMap(r => ring(12, (a, i) => { const b = a + PI / 6; return cap([Math.cos(a) * r, .5 + Math.sin(a) * r, 0], [Math.cos(b) * r, .5 + Math.sin(b) * r, 0], .005); }))]);
T('key card', 'space', .09, ['key card', 'keycard', 'key cards', 'access card', 'swipe card', 'security card', 'id card', 'credit card', 'bank card'], [m('plastic', '#2a6ad8', { gloss: .8 }), m('brushed', '#e2b84b'), m('plastic', '#f4f4f2'), m('plastic', '#1a1a1c'), m('plastic', '#a8b8d8')], [
  box(.86, .54, .02, 0, .27, 0, 0, { round: .01 }), box(.14, .11, .006, -.26, .3, .012, 1, { round: 0 }), ...[-1, 0, 1].map(j => box(.14, .004, .008, -.26, .3 + j * .028, .013, 3, { round: 0 })), box(.004, .11, .008, -.26, .3, .013, 3, { round: 0 }),
  box(.3, .05, .004, .16, .12, .012, 2, { round: 0 }), ...[0, 1, 2, 3].map(i => box(.07, .03, .004, -.32 + i * .09, .16, .012, 2, { round: 0 })), box(.86, .08, .004, 0, .42, -.012, 3, { round: 0 }), box(.2, .26, .004, .26, .3, .012, 4, { round: 0 }),
  sball(.04, .26, .35, .016, 0, { scale: [1, 1.2, .1] }), cyl(.04, .006, .3, .45, .012, 2, { rot: [PI / 2, 0, 0], seg: 20 }), ...[.05, .08, .11].map(r => tor(r, .004, -.06, .44, .012, 2, { rot: [PI / 2, 0, 0], arc: PI / 2, tubSeg: 10, seg: 3 }))]);
T('saw blade', 'places', .6, ['saw blade', 'saw blades', 'circular saw', 'buzzsaw', 'buzz saw', 'spinning blade', 'sawblade'], [m('brushed', '#c8ced6'), m('gunmetal', '#3a3c40'), m('paint', '#c82a1e')], [
  ext(star(24, .5, .42), .025, 0, .5, 0, 0), cyl(.12, .06, 0, .5, 0, 1, { rot: [PI / 2, 0, 0], seg: 20 }), cyl(.04, .08, 0, .5, 0, 2, { rot: [PI / 2, 0, 0] }),
  ...ring(4, a => cyl(.05, .03, Math.cos(a) * .26, .5 + Math.sin(a) * .26, 0, 1, { rot: [PI / 2, 0, 0], seg: 12 }))]);
T('floating platform', 'places', 2, ['platform', 'platforms', 'floating platform', 'moving platform', 'ledge', 'floating island', 'stepping stone'], [m('stone', '#8a8680'), m('fabric', '#4a9a3a'), m('dirt', '#6a4a30'), m('peel', '#5aaa3a', { second: '#3a7a2a', streaks: .6, specks: 0, gloss: .3 }), m('wood', '#6a4a2a')], [
  sbox(1, .1, .5, 0, .5, 0, 1, { round: .05 }), sbox(1.02, .08, .52, 0, .43, 0, 2, { round: .04 }),
  sball(.32, 0, .3, 0, 2, { scale: [1.4, .7, .7], lumps: .06 }), sball(.18, -.2, .14, .02, 2, { lumps: .05 }), sball(.14, .16, .1, -.02, 0, { lumps: .05 }), sball(.08, .02, .0, .0, 0, { lumps: .04 }),
  ...[[-.32, .2], [.3, .16], [-.05, -.18], [.15, .2], [-.4, -.1]].map(([x, z], i) => sball(.06 + (i % 2) * .02, x, .4, z, 0, { lumps: .04 })),
  ...[[-.3, .12], [.1, .18], [.38, -.06], [-.12, -.15]].map(([x, z], i) => sweep([[x, .4, z], [x * .9 + .02, .28, z * .9], [x * .85 - .02 * i, .16, z * .8], [x * .8, .06, z * .8]], [.012, .009, .006, .002], 4, { sides: 6, smooth: 3 })),
  ...Array.from({ length: 14 }, (_, i) => { const x = -.42 + (i * .37) % .84, z = -.18 + ((i * .23) % .36), h = .05 + (i % 3) * .025, a = i * 1.7; return blade([[x, .55, z], [x + Math.cos(a) * .01, .55 + h * .5, z + Math.sin(a) * .01], [x + Math.cos(a) * .02, .55 + h, z + Math.sin(a) * .02]], .015, 3, { normal: [Math.cos(a), 0, Math.sin(a)], sides: 6 }); }),
  ...[[.62, .3, .05, .06], [-.62, .22, -.08, .05], [.5, .1, .2, .04]].map(([x, y, z, r]) => sball(r, x, y, z, 2, { lumps: .3 }))], { blend: .05 });
T('brick block', 'toys', .5, ['brick block', 'brick blocks', 'breakable block', 'question block', 'mystery block', 'lucky block', 'question mark block', 'item block'], [m('paint', '#c86a2a'), m('paint', '#3a1c10'), m('paint', '#f4d870')], [
  box(1, 1, 1, 0, .5, 0, 1, { round: .03 }), ...[0, 1, 2, 3].flatMap(r => [0, 1, 2].map(c => box(.3, .21, .04, -.33 + c * .33 + (r % 2 ? .165 : 0) - (r % 2 && c === 2 ? .66 : 0), .14 + r * .24, .5, 0, { round: .02 }))),
  ...[0, 1, 2, 3].flatMap(r => [0, 1, 2].map(c => box(.04, .21, .3, .5, .14 + r * .24, -.33 + c * .33 + (r % 2 ? .165 : 0) - (r % 2 && c === 2 ? .66 : 0), 0, { round: .02 }))), box(1, .02, 1, 0, 1, 0, 0, { round: .01 })]);
T('bubble', 'nature', .3, ['bubble', 'bubbles', 'soap bubble', 'air bubble', 'shield bubble'], [m('crystal', '#c8e8ff', { transparent: true, opacity: .35, glow: .2 }), m('plastic', '#ffffff', { gloss: 1 })], [
  ball(.5, 0, .5, 0, 0, { seg: 40 }), R({ ball: .07, at: [-.2, .74, .38], slot: 1, scale: [1, .6, .4] }), R({ ball: .03, at: [-.06, .82, .36], slot: 1 })]);
T('fireball', 'space', .5, ['fireball', 'fireballs', 'fire ball', 'ball of fire', 'flame ball', 'meteor of fire'], [m('plastic', '#ff8a1c', { glow: 2 }), m('plastic', '#ffe060', { glow: 2.5 }), m('plastic', '#d8301c', { glow: 1.4 })], [
  sball(.3, .2, .45, 0, 0), sball(.2, .26, .47, .08, 1), S(cone(.27, .75, .05, .45, 0, 2, { rot: [0, 0, PI / 2] })), S(cone(.14, .5, -.2, .62, .05, 0, { rot: [0, 0, PI / 2 - .3] })), S(cone(.14, .45, -.2, .3, -.05, 0, { rot: [0, 0, PI / 2 + .3] })),
  ...Array.from({ length: 9 }, (_, i) => { const a = (i - 4) * .04, z = (i % 3 - 1) * .07, L = .1 + (i % 4) * .06; return blade([[.15, .45 + a, z], [-.05, .45 + a * 2, z * 1.4], [-.25, .45 + a * 3 + .02 * Math.sin(i * 2), z * 1.8], [-.45 - L, .45 + a * 3.5, z * 2]], .09 - (i % 3) * .015, i % 3 === 0 ? 1 : i % 3 === 1 ? 0 : 2, { normal: [0, Math.cos(i), Math.sin(i)], thin: .4 }); }),
  ...[[-.5, .7, .1], [-.6, .35, -.1], [-.42, .2, .15], [-.65, .55, 0]].map(([x, y, z], i) => ball(.025 + (i % 2) * .01, x, y, z, 1, { seg: 8 }))], { blend: .1 });
T('lightning bolt', 'nature', .8, ['lightning bolt', 'lightning', 'thunderbolt', 'bolt of lightning', 'zap', 'electric bolt'], [m('plastic', '#ffe030', { glow: 1.6 }), m('plastic', '#fff6c0', { glow: 2 })], [
  ext([[.14, 1], [-.22, .44], [.02, .44], [-.2, 0], [.3, .58], [.06, .58], [.3, 1]], .1, 0, 0, 0, 0)]);
T('snowflake', 'nature', .3, ['snowflake', 'snowflakes', 'snow flake'], [m('crystal', '#e4f4ff', { glow: .5 })], [
  ...ring(6, a => [cap([0, .5, 0], [Math.cos(a) * .48, .5 + Math.sin(a) * .48, 0], .03), ...[.2, .32].flatMap(r => [-1, 1].map(s => cap([Math.cos(a) * r, .5 + Math.sin(a) * r, 0], [Math.cos(a) * (r + .1) + Math.cos(a + s * PI / 2) * .1, .5 + Math.sin(a) * (r + .1) + Math.sin(a + s * PI / 2) * .1, 0], .022)))]).flat(), cyl(.08, .05, 0, .5, 0, 0, { rot: [PI / 2, 0, 0], seg: 6 })]);
T('domino', 'toys', .05, ['domino', 'dominoes', 'dominos', 'domino tile', 'mahjong tile', 'mahjong'], [m('plastic', '#f4f0e6', { gloss: .8 }), m('plastic', '#1a1a1c')], [
  box(.5, 1, .14, 0, .5, 0, 0, { round: .05 }), box(.4, .015, .005, 0, .5, .072, 1, { round: 0 }), ...[[0, .75], [-.12, .63], [.12, .87], [-.12, .37], [.12, .13], [.12, .37], [-.12, .13]].map(([x, y]) => cyl(.04, .01, x, y, .07, 1, { rot: [PI / 2, 0, 0], seg: 12 }))]);
T('jigsaw piece', 'toys', .08, ['jigsaw piece', 'jigsaw', 'puzzle piece', 'puzzle pieces', 'jigsaw puzzle'], [m('paint', '#3a8ae8'), m('cardboard', '#e8dcc8')], [
  ext(loop([[-.3, -.3], [-.06, -.3], [-.1, -.42], [0, -.5], [.1, -.42], [.06, -.3], [.3, -.3], [.3, -.06], [.42, -.1], [.5, 0], [.42, .1], [.3, .06], [.3, .3], [.06, .3], [.1, .18], [0, .1], [-.1, .18], [-.06, .3], [-.3, .3], [-.3, .06], [-.18, .1], [-.1, 0], [-.18, -.1], [-.3, -.06]], 2), .06, 0, .55, 0, 0)]);
T('playing card', 'toys', .09, ['playing card', 'playing cards', 'card', 'cards', 'deck of cards', 'card deck', 'ace', 'ace of spades', 'tarot card', 'trading card'], [m('cardboard', '#f6f4ee'), m('paint', '#c8242a'), m('paint', '#1a1a1c')], [
  box(.62, .88, .012, 0, .44, 0, 0, { round: .005 }), ext([[0, -.12], [.13, .04], [.07, .12], [0, .08], [-.07, .12], [-.13, .04]], .006, 0, .44, .008, 1, { scale: [1.4, 1.4, 1] }),
  ...[[-1, 1], [1, -1]].map(([sx, sy]) => ext([[0, -.04], [.04, .01], [.022, .04], [0, .025], [-.022, .04], [-.04, .01]], .004, sx * .22, .44 + sy * .34, .008, 1))]);
T('poker chip', 'toys', .04, ['poker chip', 'poker chips', 'casino chip', 'gaming chip', 'game token'], [m('plastic', '#c8242a', { gloss: .7 }), m('plastic', '#f4f0e6')], [
  cyl(.5, .16, 0, .08, 0, 0, { seg: 40 }), ...ring(8, a => box(.12, .165, .1, Math.cos(a) * .45, .08, Math.sin(a) * .45, 1, { rot: [0, -a, 0], round: 0 })), cyl(.34, .17, 0, .08, 0, 1, { seg: 40 }), cyl(.3, .175, 0, .08, 0, 0, { seg: 40 })], { view: 'top' });
T('draughts piece', 'toys', .04, ['draughts piece', 'draughts', 'checkers', 'checker piece', 'checkers piece', 'draught', 'checker'], [m('plastic', '#1a1a1c', { gloss: .7 }), m('plastic', '#c8242a', { gloss: .7 })], [
  cyl(.5, .14, 0, .07, 0, 0, { seg: 40 }), cyl(.5, .14, 0, .21, 0, 1, { seg: 40 }), ...[.1, .2, .3, .4].map(r => tor(r, .015, 0, .28, 0, 1, { tubSeg: 40 }))]);
T('chessboard', 'toys', .45, ['chessboard', 'chess board', 'chess set', 'checkerboard', 'draughts board', 'checkers board', 'game board', 'board game'], [m('wood', '#e8d2a8'), m('wood', '#5a3420'), m('wood', '#7a4a2a')], [
  box(1, .06, 1, 0, .03, 0, 2, { round: .01 }), ...Array.from({ length: 64 }, (_, i) => box(.11, .02, .11, -.385 + (i % 8) * .11, .07, -.385 + Math.floor(i / 8) * .11, (i + Math.floor(i / 8)) % 2, { round: 0 }))]);
T('puzzle cube', 'toys', .06, ['puzzle cube', 'rubiks cube', "rubik's cube", 'rubik cube', 'magic cube', 'speed cube', 'cube puzzle'], [m('plastic', '#1a1a1c'), m('plastic', '#e8282a'), m('plastic', '#2a9a3a'), m('plastic', '#2a5ad8')], [
  box(1, 1, 1, 0, .5, 0, 0, { round: .06 }), ...Array.from({ length: 9 }, (_, i) => [box(.29, .29, .02, -.32 + (i % 3) * .32, .18 + Math.floor(i / 3) * .32, .5, 1 + (i * 7) % 3, { round: .03 }), box(.02, .29, .29, .5, .18 + Math.floor(i / 3) * .32, -.32 + (i % 3) * .32, 1 + (i * 5 + 1) % 3, { round: .03 }), box(.29, .02, .29, -.32 + (i % 3) * .32, 1, -.32 + Math.floor(i / 3) * .32, 1 + (i * 4 + 2) % 3, { round: .03 })]).flat()]);

// sports
const seam = (r, k = 48) => Array.from({ length: k + 1 }, (_, i) => { const t = i / k * PI * 2, x = Math.cos(t) * .8 + Math.cos(3 * t) * .2, y = Math.sin(t) * .8 - Math.sin(3 * t) * .2, z = Math.sin(2 * t) * .6, l = Math.hypot(x, y, z); return [x / l * r, .5 + z / l * r, y / l * r]; });
T('baseball', 'sports', .075, ['baseball', 'baseballs', 'base ball', 'softball', 'rounders ball'], [m('leather', '#f2eee4'), m('plastic', '#c8242a')], [ball(.5, 0, .5, 0, 0, { seg: 36 }), ...tube(seam(.505), .014, 1)]);
T('golf ball', 'sports', .06, ['golf ball', 'golf balls', 'golf ball on a tee', 'golf tee'], [m('plastic', '#f6f6f2', { gloss: .6 }), m('wood', '#d8b070'), m('plastic', '#e2e2dc', { gloss: .3 })], [
  ball(.3, 0, .62, 0, 0, { seg: 32 }),
  ...Array.from({ length: 70 }, (_, i) => { const y = 1 - 2 * (i + .5) / 70, rr = Math.sqrt(1 - y * y), a = i * 2.39996, nx = Math.cos(a) * rr, nz = Math.sin(a) * rr; return y < -.75 ? null : ball(.045, nx * .296, .62 + y * .296, nz * .296, 2, { scale: [1, 1, .3], rot: [Math.atan2(-y, nz), Math.asin(nx), 0], seg: 6 }); }).filter(Boolean),
  lathe(smooth([[0, 0], [.012, 0], [.025, .04], [.03, .26], [.06, .3], [.11, .33], [.1, .345], [.05, .33], [0, .33]], 2), 1, { seg: 20 })]);
T('cricket ball', 'sports', .075, ['cricket ball', 'cricket balls', 'leather ball', 'red ball'], [m('leather', '#a8181c', { gloss: .7 }), m('fabric', '#f2eee4')], [
  ball(.5, 0, .5, 0, 0, { seg: 36 }), ...[-.04, 0, .04].map(z => tor(.502, .008, 0, .5, z, 1, { tubSeg: 48 }))]);
T('hockey puck', 'sports', .08, ['hockey puck', 'puck', 'ice hockey puck', 'pucks'], [m('rubber', '#1a1a1c'), m('rubber', '#2a2a2c')], [
  cyl(.5, .34, 0, .17, 0, 0, { seg: 40 }), ...ring(36, a => box(.03, .3, .02, Math.cos(a) * .5, .17, Math.sin(a) * .5, 1, { rot: [0, -a, 0], round: 0 }))]);
T('table tennis bat', 'sports', .26, ['table tennis bat', 'ping pong paddle', 'ping pong bat', 'table tennis paddle', 'paddle bat'], [m('rubber', '#c8242a'), m('wood', '#d8a868'), m('rubber', '#1a1a1c')], [
  cyl(.3, .02, 0, .65, .012, 0, { rot: [PI / 2, 0, 0], seg: 40, scale: [1, 1.08, 1] }), cyl(.3, .02, 0, .65, -.012, 2, { rot: [PI / 2, 0, 0], seg: 40, scale: [1, 1.08, 1] }), cyl(.29, .012, 0, .65, 0, 1, { rot: [PI / 2, 0, 0], seg: 40, scale: [1, 1.08, 1] }),
  box(.11, .36, .07, 0, .2, 0, 1, { round: .03 })]);
T('shuttlecock', 'sports', .085, ['shuttlecock', 'shuttlecocks', 'birdie', 'badminton shuttle'], [m('fabric', '#f8f8f4'), m('leather', '#e8e2d4'), m('plastic', '#c8242a')], [
  R({ ball: .2, at: [0, .2, 0], slot: 1, seg: 24, scale: [1, 1, 1] }), cyl(.2, .06, 0, .26, 0, 2, { seg: 24 }), R(lathe([[.2, .3], [.44, 1], [.42, 1], [.18, .3]], 0, { seg: 16 })), ...ring(16, a => cap([Math.cos(a) * .2, .3, Math.sin(a) * .2], [Math.cos(a) * .44, 1, Math.sin(a) * .44], .012, 0)), tor(.3, .01, 0, .62, 0, 0, { tubSeg: 32 })]);
T('roller skate', 'sports', .3, ['roller skate', 'roller skates', 'rollerskate', 'skate', 'skates', 'quad skate', 'rollerblade', 'inline skate'], [m('leather', '#f4f0e8'), m('plastic', '#e83a8a'), m('plastic', '#3ac8d8'), m('brushed', '#c8ced6')], [
  sbox(.9, .2, .34, .02, .28, 0, 0, { round: .1 }), sbox(.36, .6, .32, -.25, .62, 0, 0, { round: .1 }), sbox(.3, .14, .3, .2, .42, 0, 0, { round: .1 }), box(.9, .05, .28, 0, .17, 0, 3, { round: .02 }),
  ...[-.3, .3].flatMap(x => [-1, 1].map(z => cyl(.1, .07, x, .1, z * .14, 1, { rot: [PI / 2, 0, 0], seg: 20 }))), ball(.07, .48, .16, 0, 2), ...[0, 1, 2, 3].map(i => box(.2, .02, .34, -.1 - i * .05, .4 + i * .12, 0, 1, { round: .01 }))], { blend: .03 });
T('ice skate', 'sports', .3, ['ice skate', 'ice skates', 'figure skate', 'hockey skate', 'skating boot'], [m('leather', '#f4f0e8'), m('brushed', '#d8dee6'), m('fabric', '#e8e4dc')], [
  sbox(.9, .2, .34, .02, .3, 0, 0, { round: .1 }), sbox(.36, .6, .32, -.25, .64, 0, 0, { round: .1 }), sbox(.3, .14, .3, .2, .44, 0, 0, { round: .1 }),
  ext([[-.48, .02], [.42, .02], [.5, .07], [.46, .12], [-.44, .12]], .025, 0, 0, -.012, 1), ...[-.3, .2].map(x => box(.06, .14, .04, x, .17, 0, 1, { round: .01 })), ...[0, 1, 2, 3].map(i => box(.18, .02, .34, -.1 - i * .05, .42 + i * .12, 0, 2, { round: .01 }))], { blend: .03 });
T('whistle', 'sports', .06, ['whistle', 'whistles', 'referee whistle', 'pea whistle', 'sports whistle'], [m('brushed', '#d8dee6'), m('plastic', '#1a1a1c'), m('plastic', '#e8282a')], [
  cyl(.3, .4, -.05, .35, 0, 0, { rot: [PI / 2, 0, 0], seg: 28 }), box(.6, .2, .4, .3, .55, 0, 0, { round: .05 }), box(.1, .14, .3, .58, .55, 0, 1, { round: .02 }), box(.12, .06, .3, .08, .66, 0, 1, { round: .01 }),
  tor(.12, .03, -.3, .62, 0, 0, { rot: [0, PI / 2, 0] }), ...tube([[-.38, .7, 0], [-.6, .8, .2], [-.7, .9, .4]], .02, 2)]);
T('stopwatch', 'sports', .08, ['stopwatch', 'stopwatches', 'stop watch', 'race timer'], [m('brushed', '#d8dee6'), m('plastic', '#f8f6f0'), m('plastic', '#1a1a1c'), m('plastic', '#e8282a')], [
  cyl(.42, .16, 0, .45, 0, 0, { rot: [PI / 2, 0, 0], seg: 40 }), cyl(.37, .02, 0, .45, .08, 1, { rot: [PI / 2, 0, 0], seg: 40 }), cyl(.06, .14, 0, .93, 0, 0, { seg: 16 }), cyl(.09, .04, 0, 1.02, 0, 0, { seg: 16 }), tor(.08, .02, 0, 1.12, 0, 0, { rot: [0, PI / 2, 0] }),
  box(.06, .1, .06, .3, .82, 0, 0, { rot: [0, 0, -.6], round: .01 }), box(.02, .3, .01, .05, .56, .095, 3, { rot: [0, 0, -.5], round: 0 }), ...ring(12, a => box(.02, .06, .01, Math.cos(a) * .32, .45 + Math.sin(a) * .32, .092, 2, { rot: [0, 0, a + PI / 2], round: 0 }))]);
T('hurdle', 'sports', 1.2, ['hurdle', 'hurdles', 'track hurdle', 'jump hurdle', 'show jump', 'jump bar'], [m('paint', '#f4f2ee'), m('paint', '#c8242a'), m('gunmetal', '#3a3c40')], [
  ...[-1, 1].flatMap(s => [cyl(.025, .72, s * .45, .36, 0, 2), box(.06, .03, .5, s * .45, .015, -.1, 2, { round: .01 })]), ...[0, 1, 2, 3, 4].map(i => box(.18, .12, .03, -.36 + i * .18, .7, 0, i % 2, { round: .01 }))]);
T('punching bag', 'sports', 1.5, ['punching bag', 'punch bag', 'punchbag', 'boxing bag', 'heavy bag', 'training dummy'], [m('leather', '#c8242a'), m('leather', '#1a1a1c'), m('brushed', '#c8ced6')], [
  R(lathe(smooth([[0, 0], [.3, 0], [.34, .05], [.34, .65], [.3, .7], [0, .7]]), 0, { seg: 32 })), ...[.12, .58].map(y => tor(.342, .02, 0, y, 0, 1, { tubSeg: 40 })), ...ring(4, a => cap([Math.cos(a) * .3, .7, Math.sin(a) * .3], [0, .86, 0], .008, 2)),
  ...[0, 1, 2, 3].map(i => tor(.03, .008, 0, .89 + i * .045, 0, 2, { rot: [0, i % 2 ? PI / 2 : 0, 0] }))]);
T('basketball hoop', 'sports', 3, ['basketball hoop', 'basketball net', 'hoop', 'basket hoop', 'netball hoop', 'backboard'], [m('paint', '#f4f2ee'), m('paint', '#e85a1c'), m('fabric', '#f8f8f4'), m('gunmetal', '#3a3c40'), m('paint', '#c8242a')],
  [cyl(.03, 1, -.25, .5, 0, 3), box(.08, .04, .3, -.25, .02, 0, 3), cap([-.25, .96, 0], [-.12, .96, 0], .02, 3), box(.03, .3, .44, -.1, .96, 0, 0, { round: .01 }), box(.035, .12, .16, -.1, .9, 0, 4, { round: 0 }), box(.033, .1, .12, -.1, .9, 0, 0, { round: 0 }),
    tor(.09, .008, .0, .84, 0, 1, { rot: [PI / 2, 0, 0], tubSeg: 32 }), ...ring(12, a => cap([Math.cos(a) * .09, .84, Math.sin(a) * .09], [Math.cos(a + .4) * .055, .72, Math.sin(a + .4) * .055], .004, 2)), tor(.056, .004, 0, .72, 0, 2, { rot: [PI / 2, 0, 0] })]);
T('canoe', 'sports', 4.5, ['canoe', 'canoes', 'kayak', 'kayaks', 'dugout canoe', 'paddle boat', 'rowing canoe'], [m('paint', '#d8582a', { gloss: .6 }), m('wood', '#8a5a32'), m('paint', '#2a2c30')], [
  R(lathe(smooth([[0, 0], [.07, .1], [.1, .3], [.1, .7], [.07, .9], [0, 1]]), 0, { seg: 24, rot: [0, 0, -PI / 2], at: [-.5, .06, 0], scale: [.7, 1, 1] })), box(.7, .012, .14, 0, .11, 0, 2, { round: .005 }),
  ...[-.2, .2].map(x => box(.04, .02, .18, x, .12, 0, 1, { round: .005 })), cap([-.3, .14, .08], [.25, .17, -.04], .008, 1), ...[-1, 1].map(s => box(.1, .006, .045, s > 0 ? .29 : -.34, s > 0 ? .17 : .14, s > 0 ? -.045 : .085, 1, { rot: [0, -.2, 0], round: .003 }))]);
T('oar', 'sports', 2.2, ['oar', 'oars', 'paddle', 'paddles', 'rowing oar', 'canoe paddle', 'kayak paddle'], [m('wood', '#c8925a'), m('paint', '#e8e4dc')], [
  cyl(.03, .8, 0, .4, 0, 0, { seg: 12 }), ball(.04, 0, .8, 0, 0), ext(loop([[-.06, 0], [.06, 0], [.09, -.08], [.09, -.34], [0, -.4], [-.09, -.34], [-.09, -.08]]), .02, 0, .02, -.01, 1)]);
T('life ring', 'sports', .7, ['life ring', 'life rings', 'lifebuoy', 'life buoy', 'life preserver', 'rubber ring', 'swim ring', 'rubber tube'], [m('plastic', '#f4f2ee'), m('plastic', '#e8282a'), m('fabric', '#d8c8a0')], [
  tor(.36, .13, 0, .13, 0, 0, { tubSeg: 48 }), ...ring(4, a => tor(.36, .132, 0, .13, 0, 1, { tubSeg: 12, arc: PI / 4, rot: [0, a + PI / 8, 0] })), ...ring(4, a => tor(.5, .012, 0, .13, 0, 2, { tubSeg: 8, arc: PI / 5, rot: [0, a - PI / 10, 0] }))]);
// vehicles
T('bicycle', 'places', 1.8, ['bicycle', 'bicycles', 'push bike', 'pushbike', 'cycle', 'mountain bike', 'road bike', 'racing bike', 'bmx', 'tandem'], [m('paint', '#2a7ad8', { gloss: .8 }), m('rubber', '#1a1a1c'), m('brushed', '#c8ced6'), m('leather', '#2a2224')], [
  ...wheel(.18, -.3, .18, 0, 1, 2, 16, .018), ...wheel(.18, .3, .18, 0, 1, 2, 16, .018),
  ...tube([[-.3, .18, 0], [-.06, .2, 0], [-.12, .44, 0], [-.3, .18, 0]], .014, 0), ...tube([[-.06, .2, 0], [.2, .44, 0], [-.12, .44, 0]], .016, 0), cap([.2, .44, 0], [.3, .18, 0], .014, 0), cap([.2, .44, 0], [.18, .52, 0], .014, 0),
  cap([.18, .52, -.12], [.18, .52, .12], .011, 2), ...[-1, 1].map(s => cap([.18, .52, s * .12], [.15, .52, s * .14], .016, 3)), cap([-.12, .44, 0], [-.13, .5, 0], .011, 2), sbox(.12, .03, .06, -.14, .52, 0, 3, { round: .02 }),
  cyl(.04, .01, -.06, .2, .025, 2, { rot: [PI / 2, 0, 0], seg: 16 }), ...[-1, 1].map(s => cap([-.06, .2, s * .03], [-.06 + s * .05, .2 - s * .05, s * .05], .008, 2))]);
T('go kart', 'places', 1.8, ['go kart', 'go karts', 'go-kart', 'gokart', 'kart', 'karts', 'racing kart', 'soapbox car', 'buggy', 'dune buggy'], [m('paint', '#e8282a', { gloss: .8 }), m('rubber', '#1a1a1c'), m('gunmetal', '#3a3c40'), m('plastic', '#2a2c30'), m('brushed', '#c8ced6')], [
  box(.9, .04, .44, 0, .09, 0, 2, { round: .01 }), ...[[-.34, .12, .3, .1], [.34, .1, .28, .08]].flatMap(([x, r, z, w]) => [-1, 1].flatMap(s => tyre(r, w, x, r, s * z, 1, 4))),
  sbox(.5, .08, .5, .3, .14, 0, 0, { round: .04 }), sbox(.2, .1, .5, .48, .14, 0, 0, { round: .04 }), ...[-1, 1].map(s => sbox(.36, .1, .1, -.02, .16, s * .26, 0, { round: .04 })),
  sbox(.22, .06, .28, -.12, .15, 0, 3, { round: .03 }), sbox(.06, .26, .28, -.24, .27, 0, 3, { rot: [0, 0, .25], round: .03 }), cap([.04, .16, 0], [.14, .32, 0], .015, 2), tor(.07, .012, .15, .33, 0, 3, { rot: [0, PI / 2, .5] }), box(.06, .1, .4, -.44, .2, 0, 4, { round: .01 })], { blend: .02 });
T('yacht', 'places', 10, ['yacht', 'yachts', 'sailboat', 'sailboats', 'sailing boat', 'sailing yacht', 'dinghy with a sail', 'catamaran', 'superyacht'], [m('paint', '#f4f2ee', { gloss: .8 }), m('fabric', '#f8f6f0'), m('wood', '#c8925a'), m('paint', '#2a4a8a'), m('brushed', '#c8ced6'), SCREEN('#1a2430'), m('fabric', '#c8242a')], [
  R(lathe(smooth([[0, 0], [.07, .12], [.1, .4], [.09, .75], [.05, .95], [0, 1]]), 0, { seg: 24, rot: [0, 0, -PI / 2], at: [-.5, .08, 0], scale: [.55, 1, 1] })), box(.84, .015, .17, -.02, .12, 0, 2, { round: .005 }), box(.86, .02, .2, -.02, .1, 0, 3, { round: .01 }),
  box(.24, .05, .12, -.1, .15, 0, 0, { round: .02 }), ...[-1, 1].flatMap(s => [-.17, -.1, -.03].map(x => box(.04, .015, .004, x, .155, s * .061, 5, { round: 0 }))), ext([[0, 0], [.08, 0], [0, .1]], .05, -.08, .19, 0, 0, { rot: [0, 0, 0], bevel: .005 }),
  ext([[-.04, -.02], [.04, -.02], [.0, .1]], .012, -.25, .05, 0, 3, { rot: [0, 0, 0], bevel: .003 }), ext([[0, 0], [.04, 0], [.03, .08], [0, .08]], .01, -.42, .04, 0, 3, { bevel: .002 }),
  cyl(.008, .7, .05, .47, 0, 4), cap([.05, .2, 0], [-.32, .2, 0], .006, 4), ext([[0, 0], [0, .62], [-.34, 0]], .006, .045, .22, 0, 1), ext([[0, 0], [0, .55], [.3, 0]], .006, .06, .22, 0, 1),
  ...[.12, .24, .36, .48].map(y => box(.004, .006, .008, .045 - (1 - y / .62) * .34 * .5, .22 + y, 0, 4, { round: 0, scale: [(1 - y / .62) * .34 * 250, 1, 1] })),
  ...[-1, 1].flatMap(s => [cap([.05, .8, 0], [.05, .13, s * .085], .002, 4), ...[-.3, -.15, 0, .15].map(x => cap([x, .125, s * .075], [x, .17, s * .075], .003, 4)), cap([-.33, .17, s * .07], [.25, .17, s * .06], .002, 4)]),
  cap([.05, .82, 0], [.41, .13, 0], .002, 4), cap([.05, .82, 0], [-.44, .14, 0], .002, 4), ext([[0, 0], [.05, -.01], [0, -.03]], .002, .055, .82, 0, 6, { bevel: 0 })]);
T('ferry', 'places', 60, ['ferry', 'ferries', 'car ferry', 'passenger ferry', 'ferry boat', 'ferryboat', 'cruise ship', 'ocean liner', 'liner', 'steamship', 'cargo ship'], [m('paint', '#f4f2ee', { gloss: .7 }), m('paint', '#1a3a6a'), SCREEN('#1a2430'), m('paint', '#c8242a'), m('paint', '#2a2c30')], [
  R(lathe(smooth([[0, 0], [.12, .06], [.16, .25], [.16, .82], [.1, .97], [0, 1]]), 1, { seg: 24, rot: [0, 0, -PI / 2], at: [-.5, .1, 0], scale: [.5, 1, 1] })), box(.9, .03, .26, .02, .16, 0, 4, { round: .01 }),
  box(.62, .08, .24, -.04, .21, 0, 0, { round: .02 }), box(.44, .06, .2, -.06, .28, 0, 0, { round: .02 }), box(.16, .05, .18, .1, .33, 0, 0, { round: .02 }),
  ...Array.from({ length: 13 }, (_, i) => [box(.03, .025, .005, -.33 + i * .048, .22, .121, 2), box(.03, .025, .005, -.33 + i * .048, .22, -.121, 2)]).flat(), ...Array.from({ length: 9 }, (_, i) => [box(.03, .025, .005, -.25 + i * .048, .29, .101, 2), box(.03, .025, .005, -.25 + i * .048, .29, -.101, 2)]).flat(),
  box(.14, .02, .005, .1, .34, .091, 2), cylT(.04, .05, .14, -.2, .38, 0, 3, { scale: [1.4, 1, 1] }), cyl(.042, .02, -.2, .46, 0, 4, { scale: [1.4, 1, 1] })]);
T('limousine', 'places', 6.5, ['limousine', 'limousines', 'limo', 'limos', 'stretch limo', 'stretch limousine', 'hearse'], [m('paint', '#16161a', { gloss: 1 }), m('rubber', '#1a1a1c'), SCREEN('#1a2430'), m('brushed', '#c8ced6'), m('plastic', '#f8f0c0', { glow: .6 }), m('plastic', '#c81a1a', { glow: .5 })], [
  box(1, .09, .24, 0, .085, 0, 0, { round: .035 }), box(.2, .03, .225, .39, .14, 0, 0, { round: .015 }), box(.12, .03, .225, -.44, .14, 0, 0, { round: .015 }), box(.985, .008, .243, 0, .128, 0, 3, { round: .002 }),
  box(.64, .075, .215, -.07, .17, 0, 0, { round: .025 }), box(.6, .048, .218, -.07, .176, 0, 2, { round: .01 }), ...[-.3, -.15, 0, .15].map(x => box(.012, .052, .222, x, .176, 0, 0, { round: 0 })),
  box(.07, .05, .2, .265, .165, 0, 2, { rot: [0, 0, .75], round: .01 }), box(.06, .05, .2, -.4, .163, 0, 2, { rot: [0, 0, -.75], round: .01 }),
  ...[-.22, -.07, .08, .2].flatMap(x => [-1, 1].map(s => box(.004, .07, .004, x, .09, s * .121, 2, { round: 0 }))), ...[-1, 1].map(s => box(.02, .015, .012, .24, .16, s * .118, 0, { round: .003 })),
  box(.012, .05, .14, .5, .08, 0, 3, { round: .005 }), ...[-.05, -.03, -.01, .01, .03, .05].map(z => box(.004, .045, .004, .506, .08, z, 2, { round: 0 })), ...[-1, 1].flatMap(s => [box(.01, .025, .045, .5, .1, s * .085, 4, { round: .005 }), box(.01, .03, .04, -.5, .1, s * .09, 5, { round: .005 })]),
  box(.02, .025, .22, .5, .045, 0, 3, { round: .008 }), box(.02, .025, .22, -.5, .045, 0, 3, { round: .008 }),
  ...[-.36, .32].flatMap(x => [-1, 1].flatMap(s => [...tyre(.055, .04, x, .055, s * .1, 1, 3), cyl(.032, .006, x, .055, s * .122, 3, { rot: [PI / 2, 0, 0], seg: 16 })]))]);
T('glider', 'places', 15, ['glider', 'gliders', 'sailplane', 'hang glider', 'paper plane', 'paper aeroplane'], [m('paint', '#f4f2ee', { gloss: .8 }), GLASS('#a8c8d8', .5), m('paint', '#c8242a'), m('rubber', '#1a1a1c')], [
  R(lathe(smooth([[0, 0], [.035, .05], [.04, .2], [.025, .5], [.012, .9], [0, 1]]), 0, { seg: 20, rot: [0, 0, PI / 2], at: [.45, .2, 0] })), R({ ball: .034, at: [.3, .228, 0], slot: 1, scale: [2.4, 1, .9], seg: 18 }),
  ...[-1, 1].flatMap(s => [ext([[.26, 0], [.14, 0], [.165, s * .52], [.205, s * .52]], .008, 0, .232, 0, 0, { rot: [-PI / 2 + s * .04, 0, 0], bevel: .002 }), ext([[.165, s * .52], [.205, s * .52], [.2, s * .58], [.175, s * .58]], .008, 0, .232, 0, 2, { rot: [-PI / 2 + s * .04, 0, 0], bevel: .002 }),
    ext([[0, 0], [.025, 0], [.02, .03], [.005, .03]], .004, .18, .232 + .58 * .04, s * .58, 0, { bevel: .001 })]),
  ext([[0, 0], [.09, 0], [.05, .13], [0, .13]], .006, -.53, .2, 0, 0, { bevel: .002 }), ext([[0, 0], [.03, 0], [.03, .05], [0, .03]], .007, -.535, .25, 0, 2, { bevel: .002 }),
  ext([[-.03, -.13], [.03, -.13], [.05, 0], [.03, .13], [-.03, .13]], .005, -.5, .333, 0, 0, { rot: [-PI / 2, 0, 0], bevel: .002 }), cyl(.018, .012, .25, .16, 0, 3, { rot: [PI / 2, 0, 0], seg: 14 })]);
T('hovercraft', 'places', 12, ['hovercraft', 'hovercrafts', 'air cushion vehicle', 'hover craft', 'swamp boat', 'airboat'], [m('rubber', '#2a2c30'), m('paint', '#e8b020', { gloss: .7 }), SCREEN('#1a2430'), m('gunmetal', '#3a3c40'), m('paint', '#c8242a')], [
  sbox(1, .12, .56, 0, .06, 0, 0, { round: .06 }), box(.9, .06, .5, 0, .15, 0, 1, { round: .03 }), box(.36, .14, .36, .14, .25, 0, 1, { round: .05 }), box(.18, .08, .37, .24, .27, 0, 2, { round: .02 }),
  ...[-1, 1].flatMap(s => [tor(.11, .02, -.36, .32, s * .14, 3, { rot: [0, PI / 2, 0] }), cyl(.012, .02, -.36, .32, s * .14, 3, { rot: [0, 0, PI / 2] }), ...ring(3, a => box(.012, .2, .03, -.36, .32 + Math.sin(a) * .05, s * .14 + Math.cos(a) * .05, 4, { rot: [a, 0, 0], round: .005 }))]), box(.05, .12, .2, -.42, .24, 0, 1, { round: .01 })]);
T('snowmobile', 'places', 3, ['snowmobile', 'snowmobiles', 'snow mobile', 'skidoo', 'ski doo', 'snow scooter', 'motor sledge'], [m('paint', '#e8282a', { gloss: .8 }), m('rubber', '#1a1a1c'), m('brushed', '#c8ced6'), GLASS('#a8c8d8', .5), m('leather', '#1a1a1c')], [
  sbox(.5, .2, .3, .18, .28, 0, 0, { round: .1 }), sbox(.3, .12, .26, -.15, .26, 0, 0, { round: .05 }), sbox(.36, .08, .2, -.15, .36, 0, 4, { round: .04 }), ext([[0, 0], [.1, .14], [.02, .16]], .2, .32, .37, -.1, 3),
  box(.62, .14, .22, -.15, .12, 0, 1, { round: .06 }), ...[-1, 1].flatMap(s => [ext([[-.2, 0], [.25, 0], [.32, .05], [.28, .07], [-.2, .03]], .05, .3, .0, s * .2 - .025, 2), cap([.32, .2, s * .15], [.32, .05, s * .2], .02, 2)]),
  cap([.12, .42, -.17], [.12, .42, .17], .012, 2)], { blend: .03 });
T('excavator', 'places', 9, ['excavator', 'excavators', 'digger', 'diggers', 'mechanical digger', 'backhoe', 'jcb', 'power shovel'], [m('paint', '#f0b020', { gloss: .7 }), m('rubber', '#1e1e20'), GLASS('#a8c8d8', .45), m('gunmetal', '#3a3c40')], [
  ...[-1, 1].flatMap(s => [box(.6, .14, .14, -.1, .08, s * .17, 1, { round: .06 }), ...[-.34, .14].map(x => cyl(.06, .15, x, .08, s * .17, 3, { rot: [PI / 2, 0, 0] }))]), cyl(.12, .06, -.1, .18, 0, 3, { seg: 20 }),
  box(.5, .14, .4, -.18, .28, 0, 0, { round: .03 }), box(.2, .22, .2, .0, .46, .08, 0, { round: .02 }), box(.16, .16, .205, .0, .48, .08, 2, { round: .02 }), box(.2, .16, .3, -.36, .41, 0, 0, { round: .03 }),
  cap([.08, .32, -.06], [.36, .72, -.06], .04, 0), cap([.36, .72, -.06], [.6, .38, -.06], .032, 0), cap([.2, .46, -.06], [.36, .66, -.06], .012, 3), ext([[0, 0], [.12, .02], [.1, -.12], [.02, -.14], [-.02, -.06]], .14, .56, .36, -.13, 0)]);
T('cement mixer', 'places', 8, ['cement mixer', 'cement mixers', 'concrete mixer', 'cement truck', 'mixer truck', 'concrete truck'], [m('paint', '#f4f2ee', { gloss: .6 }), m('rubber', '#1e1e20'), m('paint', '#e8582a'), GLASS('#a8c8d8', .45), m('gunmetal', '#3a3c40'), m('brushed', '#c8ced6')], [
  box(1, .05, .24, 0, .1, 0, 4, { round: .02 }), ...[-.34, -.2, .32].flatMap(x => [-1, 1].flatMap(s => [...tyre(.07, .05, x, .07, s * .11, 1, 4), cyl(.04, .006, x, .07, s * .137, 5, { rot: [PI / 2, 0, 0], seg: 14 })])),
  box(.22, .2, .24, .36, .22, 0, 2, { round: .04 }), box(.1, .09, .245, .4, .27, 0, 3, { round: .02 }), box(.006, .09, .2, .471, .27, 0, 3, { round: .01 }), box(.02, .05, .2, .475, .15, 0, 5, { round: .01 }), ...[-1, 1].map(s => box(.012, .02, .03, .474, .18, s * .09, 3, { round: .004 })),
  R(lathe(smooth([[0, 0], [.08, .02], [.14, .25], [.13, .5], [.06, .72], [.04, .78], [0, .78]]), 0, { seg: 32, rot: [0, 0, PI / 2 - .25], at: [.24, .2, 0] })),
  sweep(Array.from({ length: 41 }, (_, i) => { const t = .08 + i / 40 * .55, a = i / 40 * PI2 * 2.5, r = .147 - Math.abs(t - .37) * .17, c = Math.cos(PI / 2 - .25), s = Math.sin(PI / 2 - .25), lx = r * Math.cos(a), ly = t * .78 / .78 * .78; return [.24 + lx * c - ly * s, .2 + lx * s + ly * c, r * Math.sin(a)]; }), .008, 2, { sides: 5, smooth: 1 }),
  ...[-1, 1].map(s => cap([.12, .14, s * .1], [.06, .3, s * .08], .015, 4)), cap([-.3, .14, 0], [-.36, .34, 0], .018, 4),
  sweep([[-.42, .36, 0], [-.5, .3, 0], [-.56, .2, .02]], .03, 4, { flat: [1, .5], sides: 10, smooth: 3, normal: [0, 1, 0] }), box(.06, .14, .26, -.14, .2, 0, 4, { round: .01 })]);
T('caravan', 'places', 6, ['caravan', 'caravans', 'trailer', 'camper', 'camper van', 'campervan', 'motorhome', 'rv', 'mobile home'], [m('paint', '#f4f0e6', { gloss: .6 }), m('paint', '#4a8ac8'), SCREEN('#2a3440'), m('rubber', '#1e1e20'), m('gunmetal', '#3a3c40'), m('fabric', '#e8c870'), m('plastic', '#c81a1a', { glow: .3 }), m('brushed', '#c8ced6')], [
  box(.84, .36, .34, 0, .3, 0, 0, { round: .07 }), box(.85, .05, .345, 0, .22, 0, 1, { round: .02 }), box(.85, .012, .345, 0, .4, 0, 1, { round: .005 }),
  ...[[.18, .2], [-.22, .16]].flatMap(([x, w]) => [box(w + .02, .12, .006, x, .34, .171, 7, { round: .01 }), box(w, .1, .008, x, .34, .172, 2, { round: .01 }), box(w * .3, .1, .01, x - w * .35, .34, .173, 5, { round: 0 }), box(w * .3, .1, .01, x + w * .35, .34, .173, 5, { round: 0 })]),
  box(.008, .12, .22, .424, .36, 0, 7, { round: .01 }), box(.008, .1, .2, .426, .36, 0, 2, { round: .01 }),
  box(.12, .25, .008, -.02, .255, .172, 0, { round: .01 }), box(.07, .07, .01, -.02, .32, .176, 2, { round: .005 }), box(.02, .008, .01, .02, .26, .178, 7, { round: 0 }), box(.14, .02, .06, -.02, .1, .2, 4, { round: .005 }),
  ...[[.2, .24], [-.2, .2]].map(([x, w]) => box(w, .025, .12, x, .485, 0, 7, { round: .01 })), box(.86, .008, .01, 0, .46, .17, 7, { round: 0 }),
  ...[-1, 1].flatMap(s => [...tyre(.07, .04, -.02, .07, s * .17, 3, 7), box(.2, .06, .01, -.02, .15, s * .175, 1, { round: .01 }), cap([.36, .12, s * .14], [.36, .0, s * .14], .008, 4), cap([-.36, .12, s * .14], [-.36, .0, s * .14], .008, 4), box(.01, .04, .03, -.422, .2, s * .14, 6, { round: .003 })]),
  cap([.42, .12, .1], [.62, .1, 0], .012, 4), cap([.42, .12, -.1], [.62, .1, 0], .012, 4), ball(.02, .63, .1, 0, 4, { seg: 10 }), cyl(.012, .1, .58, .05, 0, 4), cyl(.015, .015, .58, .0, 0, 3, { rot: [PI / 2, 0, 0] }),
  ...[-.04, .04].map(z => cap([.5, .12, z], [.5, .22, z], .025, 1))]);
T('carriage', 'places', 4, ['carriage', 'carriages', 'horse carriage', 'stagecoach', 'stage coach', 'horse and cart', 'pumpkin carriage', 'royal carriage'], [m('paint', '#2a1a3a', { gloss: .8 }), m('wood', '#6a4226'), m('brushed', '#e2b84b'), SCREEN('#2a3440'), m('leather', '#5a3a22')], [
  sbox(.5, .36, .34, 0, .5, 0, 0, { round: .1 }), box(.12, .14, .345, -.02, .54, 0, 3, { round: .02 }), box(.52, .03, .36, 0, .7, 0, 2, { round: .02 }), ...[-1, 1].flatMap(s => [-1, 1].map(t => ball(.025, s * .25, .72, t * .17, 2))),
  ...[[-.28, .2], [.28, .16]].flatMap(([x, r]) => [-1, 1].flatMap(s => wheel(r, x, r, s * .22, 1, 1, 12, .02))), cap([-.28, .2, -.22], [-.28, .2, .22], .015, 1), cap([.28, .16, -.22], [.28, .16, .22], .015, 1),
  box(.16, .03, .32, .34, .44, 0, 1, { round: .01 }), box(.04, .14, .32, .4, .5, 0, 4, { round: .02 }), ...[-1, 1].map(s => cap([.3, .3, s * .12], [.75, .3, s * .12], .012, 1))]);
T('wheelchair', 'home', 1, ['wheelchair', 'wheelchairs', 'wheel chair', 'mobility chair'], [m('gunmetal', '#3a3c40'), m('rubber', '#1e1e20'), m('fabric', '#2a4a8a'), m('brushed', '#c8ced6')], [
  ...[-1, 1].flatMap(s => [...wheel(.3, -.05, .3, s * .3, 1, 3, 12, .02), tor(.27, .008, -.05, .3, s * .33, 3, { rot: [0, 0, 0], tubSeg: 36 }), cyl(.06, .03, .36, .06, s * .25, 1, { rot: [PI / 2, 0, 0], seg: 16 }),
    cap([.36, .06, s * .25], [.32, .5, s * .25], .014, 0), cap([-.1, .3, s * .25], [-.14, .95, s * .25], .014, 0), cap([-.14, .95, s * .25], [-.24, .97, s * .25], .016, 1), cap([.32, .2, s * .2], [.42, .1, s * .18], .012, 0), box(.1, .015, .1, .44, .1, s * .12, 0, { round: .005 })]),
  box(.42, .04, .5, .1, .5, 0, 2, { round: .02 }), box(.04, .38, .5, -.12, .72, 0, 2, { rot: [0, 0, .1], round: .02 })]);
T('pram', 'home', 1, ['pram', 'prams', 'pushchair', 'stroller', 'buggy for a baby', 'baby carriage', 'baby buggy', 'perambulator'], [m('fabric', '#2a4a6a'), m('rubber', '#1e1e20'), m('brushed', '#c8ced6'), m('fabric', '#e8e4dc')], [
  sbox(.62, .3, .4, 0, .58, 0, 0, { round: .14 }), R({ ball: .3, at: [-.18, .64, 0], slot: 0, scale: [1, 1, .7], seg: 24 }), box(.5, .02, .36, .06, .74, 0, 3, { round: .01 }),
  ...[-.24, .24].flatMap(x => [-1, 1].map(s => cyl(.1, .03, x, .1, s * .2, 1, { rot: [PI / 2, 0, 0], seg: 20 }))), ...[-1, 1].flatMap(s => [cap([-.24, .1, s * .2], [.0, .44, s * .18], .012, 2), cap([.24, .1, s * .2], [.0, .44, s * .18], .012, 2), cap([.25, .55, s * .18], [.5, .95, s * .18], .012, 2)]),
  cap([.5, .95, -.18], [.5, .95, .18], .02, 1)], { blend: .03 });
T('shopping trolley', 'places', 1, ['shopping trolley', 'shopping trolleys', 'shopping cart', 'trolley', 'supermarket trolley', 'grocery cart'], [m('brushed', '#c8ced6'), m('rubber', '#1e1e20'), m('plastic', '#e8282a')], [
  ...[0, 1, 2, 3, 4, 5].flatMap(i => [cap([-.3 + i * .12, .4, -.22], [-.3 + i * .12, .78, -.22], .006), cap([-.3 + i * .12, .4, .22], [-.3 + i * .12, .78, .22], .006)]), ...[.4, .52, .65, .78].flatMap(y => [cap([-.3, y, -.22], [.32, y, -.22], .006), cap([-.3, y, .22], [.32, y, .22], .006), cap([.32, y, -.22], [.32, y, .22], .006), cap([-.3, y - .02, -.18], [-.3, y - .02, .18], .006)]),
  ...[-.15, 0, .15].map(z => cap([-.3, .4, z], [.32, .4, z], .006)), ...[-1, 1].flatMap(s => [cap([-.28, .4, s * .2], [-.24, .06, s * .18], .012), cap([.3, .4, s * .2], [.3, .06, s * .18], .012), cap([-.24, .06, s * .18], [.3, .06, s * .18], .012)]),
  ...[[-.24, -.18], [-.24, .18], [.3, -.18], [.3, .18]].map(([x, z]) => cyl(.04, .025, x, .04, z, 1, { rot: [PI / 2, 0, 0], seg: 14 })), cap([.36, .84, -.24], [.36, .84, .24], .02, 2), ...[-1, 1].map(s => cap([.32, .78, s * .22], [.36, .84, s * .24], .008))]);

// space and sci-fi
T('server rack', 'space', 2, ['server rack', 'server', 'servers', 'server cabinet', 'computer server', 'mainframe', 'supercomputer', 'data centre'], [m('gunmetal', '#2a2c30'), m('plastic', '#1a1a1c'), m('plastic', '#3ae87a', { glow: 1.4 }), m('plastic', '#3a9ae8', { glow: 1.4 }), m('brushed', '#8a9098'), m('plastic', '#e8a020', { glow: 1.2 })], [
  box(.5, 1, .5, 0, .5, 0, 0, { round: .02 }), box(.46, .03, .46, 0, 1.0, 0, 4, { round: .005 }), ...[-1, 1].map(s => box(.02, .96, .02, s * .22, .5, .25, 4, { round: 0 })),
  ...Array.from({ length: 10 }, (_, i) => [box(.42, .07, .02, 0, .1 + i * .085, .25, 1, { round: .005 }), ...[0, 1, 2].map(j => box(.018, .012, .01, -.16 + j * .03, .1 + i * .085, .262, i % 4 === 3 && j === 2 ? 5 : (i + j) % 3 ? 2 : 3, { round: 0 })),
    ...[0, 1, 2, 3, 4, 5].map(j => box(.022, .04, .008, .0 + j * .028, .1 + i * .085, .262, 0, { round: 0 })), ...[-1, 1].map(s => box(.012, .05, .02, s * .195, .1 + i * .085, .27, 4, { round: .003 }))]).flat(),
  ...[-1, 1].flatMap(a => [-1, 1].map(b => cyl(.025, .03, a * .2, .015, b * .2, 1, { seg: 10 }))), ...Array.from({ length: 8 }, (_, i) => box(.004, .2, .4, .251, .3 + i * .06, 0, 1, { round: 0 }))]);
T('satellite dish', 'space', 1.5, ['satellite dish', 'satellite dishes', 'radar dish', 'radar', 'radio telescope', 'antenna dish', 'antenna', 'aerial'], [m('paint', '#e8e8e4'), m('gunmetal', '#3a3c40'), m('paint', '#c8242a'), m('brushed', '#c8ced6')], [
  R(lathe([[0, 0], [.2, .02], [.36, .08], [.46, .16], [.44, .17], [.34, .1], [.2, .05], [0, .03]], 0, { seg: 48, rot: [-.9, 0, 0], at: [0, .55, 0], ribs: 12, rib: .015, ribSharp: 2 })),
  ...[[.4, 0], [-.4, 0], [0, .4]].map(([x, y]) => { const yy = .55 + y * Math.cos(.9) + .13 * Math.sin(.9), zz = -y * Math.sin(.9) + .13 * Math.cos(.9) - .03; return cap([x * .98, yy, zz], [0, .78, .28], .008, 3); }), lathe([[0, 0], [.04, 0], [.035, .06], [.02, .08], [0, .08]], 2, { seg: 16, rot: [-.9 + PI, 0, 0], at: [0, .82, .31] }),
  cyl(.05, .5, 0, .25, -.05, 1, { seg: 16 }), cylT(.12, .16, .06, 0, .03, -.05, 1, { seg: 24 }), box(.12, .12, .12, 0, .5, -.06, 1, { round: .02 }), cyl(.03, .16, 0, .5, -.06, 3, { rot: [0, 0, PI / 2], seg: 12 }),
  ...ring(4, a => cap([Math.cos(a) * .14, .01, -.05 + Math.sin(a) * .14], [Math.cos(a) * .04, .35, -.05 + Math.sin(a) * .04], .01, 1)), box(.06, .1, .04, .07, .18, .0, 1, { round: .01 })]);
T('solar panel', 'space', 1.6, ['solar panel', 'solar panels', 'solar cell', 'solar array', 'photovoltaic panel'], [m('paint', '#16285a'), m('brushed', '#c8ced6'), m('gunmetal', '#3a3c40')], (() => {
  const at = z => [0, .5 - z * Math.sin(.5), z * Math.cos(.5)], r = { rot: [.5, 0, 0], round: 0 };
  return [box(1, .03, .6, ...at(0), 0, r), box(1.04, .02, .64, 0, .5 - .02 * Math.cos(.5), -.02 * Math.sin(.5), 1, r), ...[-.4, -.2, 0, .2, .4].map(x => box(.008, .034, .6, x, ...at(0).slice(1), 1, r)), ...[-.1, .1].map(z => box(1, .034, .008, ...at(z), 1, r)),
    ...[-.4, .4].flatMap(x => [.24, -.24].map(z => { const [, y, w] = at(z); return cap([x, 0, w * 1.08], [x, y - .03, w], .02, 2); })), box(.84, .02, .02, 0, .2, at(.24)[2] * 1.04, 2)];
})());
// farm
T('barn', 'places', 12, ['barn', 'barns', 'farm barn', 'red barn', 'stable', 'stables', 'cowshed', 'farmhouse barn'], [m('planks', '#a82a22'), m('paint', '#f4f0e6'), m('corrugated', '#5a5c60'), m('wood', '#6a4226')], [
  ext([[-.5, 0], [.5, 0], [.5, .5], [.32, .78], [0, .9], [-.32, .78], [-.5, .5]], .9, 0, 0, 0, 0, { bevel: .005 }), ...[-1, 1].flatMap(s => [box(.38, .03, .96, s * .26, .87 - (s > 0 ? 0 : 0), 0, 2, { rot: [0, 0, -s * .42], round: .01 }), box(.22, .03, .96, s * .43, .66, 0, 2, { rot: [0, 0, -s * 1.0], round: .01 })]),
  box(.4, .44, .02, 0, .22, .46, 3, { round: .01 }), ...[[-1, 1], [1, 1], [-1, -1], [1, -1]].map(([a, b]) => box(.03, .58, .022, 0, .22, .465, 1, { rot: [0, 0, a * b * .74], round: 0, scale: [1, 1, 1] })), box(.44, .03, .025, 0, .44, .467, 1, { round: 0 }), box(.16, .14, .02, 0, .66, .46, 1, { round: .01 })]);
T('silo', 'places', 12, ['silo', 'silos', 'grain silo', 'grain tower', 'farm silo', 'water tower'], [m('corrugated', '#c8ced6'), m('paint', '#c8242a'), m('gunmetal', '#3a3c40'), m('concrete', '#a8a49a')], [
  lathe([[0, .04], [.2, .04], [.2, .82], [0, .82]], 0, { seg: 48, ribs: 48, rib: .015, ribSharp: 1 }), cylT(.23, .24, .04, 0, .02, 0, 3, { seg: 32 }),
  R(lathe(smooth([[0, 0], [.215, 0], [.2, .04], [.15, .1], [.08, .14], [0, .15]], 2), 1, { seg: 40, at: [0, .82, 0] })), cyl(.03, .04, 0, .985, 0, 2, { seg: 12 }), cone(.04, .03, 0, 1.005, 0, 2, { seg: 12 }),
  ...[.2, .4, .6].map(y => tor(.204, .006, 0, y, 0, 2, { tubSeg: 48, seg: 4 })), cyl(.235, .01, 0, .83, 0, 2, { seg: 40 }), ...ring(20, a => cap([Math.cos(a) * .23, .83, Math.sin(a) * .23], [Math.cos(a) * .23, .88, Math.sin(a) * .23], .003, 2, { seg: 4 })), tor(.23, .004, 0, .88, 0, 2, { tubSeg: 40, seg: 4 }),
  ...Array.from({ length: 14 }, (_, i) => cap([.215, .05 + i * .055, -.03], [.215, .05 + i * .055, .03], .004, 2, { seg: 4 })), cap([.215, 0, -.03], [.215, .88, -.03], .005, 2), cap([.215, 0, .03], [.215, .88, .03], .005, 2),
  ...[.3, .42, .54, .66, .78].map(y => tor(.05, .003, .23, y, 0, 2, { tubSeg: 16, seg: 4, arc: PI, rot: [0, 0, 0], scale: [1, 1, 1.2] }))]);
T('scarecrow', 'places', 1.8, ['scarecrow', 'scarecrows', 'scare crow', 'straw man'], [m('fabric', '#4a6a9a'), m('thatch', '#d8b860'), m('fabric', '#d8c8a0'), m('wood', '#6a4226'), m('fabric', '#5a3a22'), m('fabric', '#c8343a'), m('plastic', '#1a1a1c')], [
  cyl(.025, 1, 0, .5, 0, 3), cap([-.4, .72, 0], [.4, .72, 0], .02, 3), sbox(.3, .32, .16, 0, .66, 0, 0, { round: .06 }), ...[-1, 1].flatMap(s => [S(cap([s * .12, .76, 0], [s * .38, .72, 0], .06, 0)), S(cone(.06, .1, s * .44, .72, 0, 1, { rot: [0, 0, s * PI / 2] }))]),
  S(cone(.12, .12, 0, .5, 0, 1)), sball(.1, 0, .92, 0, 2), cylT(.11, .13, .1, 0, 1.04, 0, 4, { seg: 20 }), cyl(.2, .015, 0, 1.0, 0, 4, { seg: 24 }), cyl(.13, .025, 0, 1.0, 0, 5, { seg: 20 }), ball(.012, -.035, .94, .09, 4), ball(.012, .035, .94, .09, 4), ...tube([[-.04, .88, .095], [0, .87, .1], [.04, .88, .095]], .006, 4),
  ...[-1, 1].flatMap(s => ring(6, (a, i) => blade([[s * .43, .72, 0], [s * .5, .72 + Math.sin(a) * .03, Math.cos(a) * .03], [s * .56, .72 + Math.sin(a) * .06, Math.cos(a) * .06]], .012, 1, { normal: [0, Math.cos(a), -Math.sin(a)], sides: 6 }))),
  ...ring(8, a => blade([[Math.cos(a) * .05, .52, Math.sin(a) * .05], [Math.cos(a) * .09, .45, Math.sin(a) * .09], [Math.cos(a) * .1, .38, Math.sin(a) * .1]], .02, 1, { normal: [Math.cos(a), 0, Math.sin(a)], sides: 6 })),
  ...ring(7, a => blade([[Math.cos(a) * .04, .83, Math.sin(a) * .04], [Math.cos(a) * .08, .81, Math.sin(a) * .08], [Math.cos(a) * .11, .78, Math.sin(a) * .11]], .015, 1, { normal: [0, 1, 0], sides: 6 })),
  box(.1, .1, .01, .07, .62, .085, 5, { round: .01, rot: [0, 0, .2] }), ...[.72, .64, .56].map(y => ball(.012, 0, y, .085, 4, { seg: 8 })), tor(.15, .012, 0, .52, 0, 4, { tubSeg: 24, seg: 6, scale: [1, 1, .6] }),
  sball(.05, .32, .8, 0, 6, { scale: [1.4, .9, .9] }), sball(.03, .37, .84, 0, 6), cone(.012, .03, .41, .84, 0, 1, { rot: [0, 0, -PI / 2], seg: 6 }), S(cone(.03, .06, .26, .81, 0, 6, { rot: [0, 0, PI / 2 + .3], scale: [1, 1, .4] }))], { blend: .03 });
T('milk churn', 'kitchen', .7, ['milk churn', 'milk churns', 'churn', 'milk can', 'butter churn'], [m('galvanised', '#c8ced6'), m('gunmetal', '#5a5c60')], [
  R(lathe(smooth([[0, 0], [.28, 0], [.3, .04], [.3, .58], [.2, .74], [.15, .8], [.15, .9], [.17, .92], [.17, .96], [0, .96]]), 0, { seg: 32 })), ...[.04, .58].map(y => tor(.3, .015, 0, y, 0, 1, { tubSeg: 40 })), ...[-1, 1].map(s => tor(.07, .015, s * .24, .7, 0, 1, { rot: [0, 0, 0] }))]);
T('chicken coop', 'places', 2, ['chicken coop', 'chicken coops', 'hen house', 'henhouse', 'coop', 'rabbit hutch', 'chicken run'], [m('planks', '#b8823c'), m('paint', '#8a2a22'), m('paint', '#f4f0e6'), m('brushed', '#c8ced6'), m('fabric', '#f4f2ee'), m('plastic', '#d82a1a'), m('plastic', '#e8a020')], [
  ...[[-.45, -.25], [.05, -.25], [-.45, .25], [.05, .25]].map(([x, z]) => box(.05, .3, .05, x, .15, z, 0, { round: 0 })), box(.55, .4, .56, -.2, .5, 0, 0, { round: .01 }),
  ext([[-.33, 0], [.33, 0], [0, .26]], .62, -.2, .7, 0, 0, { rot: [0, PI / 2, 0], bevel: 0 }), ...[-1, 1].flatMap(s => [0, 1, 2].map(k => { const t = (k + .35) / 3; return box(.62, .015, .14, -.2, .7 + t * .26 + .012, s * (.34 - t * .34), 1, { round: .003, seg: 1, rot: [s * .67, 0, 0] }); })),
  box(.14, .18, .02, -.05, .44, .285, 2, { round: .01 }), ...[-1, 1].map(s => box(.12, .02, .02, -.2 + s * .1, .7, .29, 2, { round: 0 })), box(.18, .14, .2, -.53, .48, .08, 0, { round: .01 }), box(.2, .02, .22, -.53, .56, .08, 1, { round: .005, rot: [0, 0, .2] }),
  box(.08, .02, .34, -.05, .2, .44, 0, { rot: [.65, 0, 0], round: .004 }), ...[0, 1, 2, 3].map(i => box(.08, .012, .012, -.05, .3 - i * .055, .33 + i * .07, 0, { round: 0 })),
  ...[[.08, -.28], [.08, .28], [.56, -.28], [.56, .28], [.32, .28], [.32, -.28]].map(([x, z]) => box(.03, .4, .03, x, .2, z, 0, { round: 0 })), ...[-1, 1].flatMap(s => [.1, .38].map(y => box(.5, .02, .02, .32, y, s * .28, 0, { round: 0 }))),
  ...[.1, .38].map(y => box(.02, .02, .58, .56, y, 0, 0, { round: 0 })), ...Array.from({ length: 9 }, (_, i) => cap([.1 + i * .055, .02, .28], [.1 + i * .055, .38, .28], .002, 3, { seg: 3 })), ...Array.from({ length: 6 }, (_, i) => cap([.08, .05 + i * .06, .28], [.56, .05 + i * .06, .28], .002, 3, { seg: 3 })),
  sball(.06, .3, .07, .1, 4, { scale: [1.3, 1, .9] }), sball(.035, .36, .14, .1, 4), ...[0, 1, 2].map(i => sball(.01, .355 + i * .01, .18 + (i % 2) * .005, .1, 5)), S(cone(.012, .025, .4, .14, .1, 6, { rot: [0, 0, -PI / 2] })), sball(.03, .24, .1, .1, 4, { scale: [1, 1.4, .6] })], { blend: .02 });
T('trough', 'places', 1.5, ['trough', 'troughs', 'water trough', 'feeding trough', 'feed trough', 'drinking trough', 'manger'], [m('wood', '#8a5a32'), m('crystal', '#4a8ac8', { transparent: true, opacity: .7 }), m('gunmetal', '#3a3c40')], [
  box(1, .04, .4, 0, .2, 0, 0, { round: .01 }), ...[-1, 1].flatMap(s => [box(1, .22, .04, 0, .3, s * .19, 0, { rot: [s * .2, 0, 0], round: .01 }), box(.04, .22, .4, s * .49, .3, 0, 0, { round: .01 }), box(.06, .2, .5, s * .4, .1, 0, 0, { round: .01 })]), box(.94, .02, .36, 0, .35, 0, 1, { round: 0 }), ...[-.3, 0, .3].map(x => box(.02, .02, .5, x, .42, 0, 2, { round: 0 }))]);
T('garden fork', 'tools', 1.5, ['garden fork', 'garden forks', 'hayfork', 'hay fork', 'fork for hay', 'digging fork', 'hoe', 'hoes', 'garden hoe'], [m('wood', '#c8925a'), m('gunmetal', '#4a4e54')], [
  cyl(.02, 1, 0, .5, 0, 0, { seg: 12 }), cyl(.03, .08, 0, .04, 0, 1), ...[-.09, -.03, .03, .09].map(x => cap([x, .04, 0], [x, -.24, 0], .012, 1)), box(.22, .04, .04, 0, .04, 0, 1, { round: .01 })]);
T('wheat', 'nature', 1, ['wheat', 'wheat sheaf', 'sheaf', 'sheaf of wheat', 'corn stalks', 'barley', 'grain', 'crop', 'crops', 'oats', 'rice plant'], [m('thatch', '#e0b850'), m('fabric', '#d8a840'), m('fabric', '#a87a30')], [
  ...Array.from({ length: 17 }, (_, i) => { const a = i * 2.4, r = .02 + (i % 4) * .025, lean = (i % 4) * .06, x = Math.cos(a) * r, z = Math.sin(a) * r, tx = x + Math.cos(a) * lean, tz = z + Math.sin(a) * lean;
    return [cap([x * .6, 0, z * .6], [tx, .72, tz], .008, 0), S(ball(.022, tx + Math.cos(a) * .03, .84, tz + Math.sin(a) * .03, 1, { scale: [1, 4.2, 1] }))]; }).flat(), tor(.07, .02, 0, .3, 0, 2, { tubSeg: 24 })]);
T('greenhouse', 'places', 5, ['greenhouse', 'greenhouses', 'glasshouse', 'glass house', 'hothouse', 'conservatory', 'polytunnel'], [GLASS('#d4ecf0', .3), m('paint', '#f4f2ee'), m('brick', '#a8502a'), m('fabric', '#3a8a3a')], [
  box(1, .08, .6, 0, .04, 0, 2, { round: .01 }), box(.98, .36, .58, 0, .26, 0, 0, { round: 0 }), ...[-1, 1].map(s => box(.98, .02, .34, 0, .54, s * .15, 0, { rot: [s * .58, 0, 0], round: 0 })), ext([[-.29, 0], [.29, 0], [0, .2]], .98, 0, .44, 0, 0, { rot: [0, PI / 2, 0], bevel: 0 }),
  ...[-.49, -.245, 0, .245, .49].flatMap(x => [box(.02, .44, .02, x, .26, .29, 1, { round: 0 }), box(.02, .44, .02, x, .26, -.29, 1, { round: 0 })]), box(1, .02, .02, 0, .64, 0, 1, { round: 0 }), ...[-1, 1].map(s => box(1, .02, .02, 0, .44, s * .29, 1, { round: 0 })),
  ...[-.3, 0, .3].map(x => sball(.08, x, .14, 0, 3))]);
T('shed', 'places', 3, ['shed', 'sheds', 'garden shed', 'tool shed', 'wooden hut', 'outhouse', 'cabin shed'], [m('planks', '#8a6a4a'), m('tarp', '#3a3c40'), m('paint', '#f4f0e6'), SCREEN('#2a3440')], [
  box(.8, .6, .6, 0, .3, 0, 0, { round: .01 }), ext([[-.3, 0], [.3, 0], [0, .2]], .8, 0, .6, 0, 0, { rot: [0, PI / 2, 0], bevel: 0 }), ...[-1, 1].map(s => box(.88, .02, .38, 0, .7, s * .17, 1, { rot: [s * .58, 0, 0], round: .005 })),
  box(.24, .46, .02, -.15, .23, .3, 0, { round: .005 }), box(.026, .5, .025, -.15, .23, .305, 2, { rot: [0, 0, .45], round: 0 }), ball(.015, -.06, .24, .32, 2), box(.18, .16, .02, .2, .36, .3, 3, { round: 0 }), box(.2, .02, .03, .2, .27, .31, 2, { round: 0 })]);
// food
T('hot dog', 'food', .2, ['hot dog', 'hot dogs', 'hotdog', 'hotdogs', 'frankfurter', 'corn dog'], [CRUST('#e8b878', '#b07a3a'), m('peel', '#b84a30', { second: '#8a3020', streaks: .4, specks: .1, gloss: .6 }), m('plastic', '#f0c020', { gloss: .7 }), m('plastic', '#c8241a', { gloss: .7 })], [
  ...[-1, 1].map(s => sbox(1, .16, .16, 0, .14, s * .09, 0, { round: .08, scale: [1, 1, 1] })), S(cap([-.56, .2, 0], [.56, .2, 0], .085, 1)), ...tube(Array.from({ length: 11 }, (_, i) => [-.42 + i * .084, .29, Math.sin(i * 1.4) * .04]), .022, 2)], { blend: .03 });
T('fries', 'food', .15, ['fries', 'french fries', 'chips', 'potato chips', 'carton of fries', 'box of chips', 'portion of chips'], [m('paint', '#d8282a'), CRUST('#f0c860', '#c89a3a'), m('paint', '#f4d020')], [
  R(lathe([[0, 0], [.26, 0], [.36, .62], [0, .62]], 0, { seg: 4, rot: [0, PI / 4, 0], scale: [1, 1, .6] })), ...Array.from({ length: 18 }, (_, i) => { const x = -.22 + (i % 6) * .088, z = -.06 + Math.floor(i / 6) * .06, h = .3 + ((i * 7) % 5) * .05; return box(.05, .5, .05, x, .5 + h * .5, z, 1, { rot: [((i * 3) % 5 - 2) * .06, 0, ((i * 5) % 5 - 2) * .08], round: .012 }); }),
  ext([[-.1, 0], [.1, 0], [.14, .1], [0, .18], [-.14, .1]], .006, 0, .25, .16, 2)]);
T('ice lolly', 'food', .18, ['ice lolly', 'ice lollies', 'popsicle', 'popsicles', 'ice pop', 'freezer pop', 'choc ice'], [m('plastic', '#e83a6a', { gloss: .6 }), m('plastic', '#f4a030', { gloss: .6 }), m('wood', '#e8c890')], [
  sbox(.4, .36, .16, 0, .5, 0, 0, { round: .07 }), sbox(.4, .32, .16, 0, .82, 0, 1, { round: .07 }), box(.07, .4, .02, 0, .18, 0, 2, { round: .03 })], { blend: .02 });
T('chocolate bar', 'food', .18, ['chocolate bar', 'chocolate bars', 'chocolate', 'bar of chocolate', 'candy bar', 'chocolate block'], [m('plastic', '#4a2614', { gloss: .5 }), m('paint', '#c8242a'), m('brushed', '#d8dee6')], [
  box(1, .08, .46, 0, .04, 0, 0, { round: .02 }), ...Array.from({ length: 8 }, (_, i) => box(.2, .05, .19, -.37 + (i % 4) * .24, .1, -.11 + Math.floor(i / 4) * .22, 0, { round: .025 })), box(.5, .1, .48, .28, .05, 0, 1, { round: .02 }), box(.04, .101, .481, .02, .05, 0, 2, { round: .005 })]);
T('milkshake', 'food', .25, ['milkshake', 'milkshakes', 'milk shake', 'smoothie', 'shake', 'frappe', 'slushie'], [GLASS('#f8e8ee', .5), m('plastic', '#f4a8c0'), m('plastic', '#fdf8f4'), m('plastic', '#e8282a', { gloss: .7 }), m('plastic', '#3ac8d8')], [
  R(lathe([[0, 0], [.18, 0], [.2, .05], [.26, .7], [.24, .7], [.18, .05], [0, .05]], 0, { seg: 32 })), R(lathe([[0, .05], [.18, .05], [.24, .66], [0, .66]], 1, { seg: 32 })), sball(.2, 0, .74, 0, 2, { scale: [1, .7, 1] }), sball(.12, .06, .86, .04, 2),
  ball(.05, .02, .97, .02, 3), cap([-.02, .5, 0], [.16, 1.05, -.06], .02, 4)]);
T('juice box', 'food', .12, ['juice box', 'juice boxes', 'carton of juice', 'juice carton', 'milk carton', 'carton', 'drink carton'], [m('cardboard', '#f4a030'), m('cardboard', '#f4f0e6'), m('plastic', '#f8f8f4'), m('plastic', '#3a9a3a')], [
  box(.55, .9, .35, 0, .45, 0, 0, { round: .02 }), box(.4, .4, .006, 0, .45, .176, 1, { round: .02 }), sball(.1, 0, .46, .18, 3, { scale: [1, 1, .2] }), cap([.15, .9, .08], [.2, 1.18, .05], .018, 2), cap([.2, 1.18, .05], [.24, 1.24, .05], .018, 2)]);
T('cereal box', 'food', .3, ['cereal box', 'cereal boxes', 'box of cereal', 'cereal', 'cornflakes', 'breakfast cereal', 'box of cornflakes'], [m('cardboard', '#e8c030'), m('cardboard', '#c8242a'), m('cardboard', '#f4f0e6'), m('skin', '#e8b060')], [
  box(.7, 1, .25, 0, .5, 0, 0, { round: .01 }), box(.7, .2, .006, 0, .86, .126, 1, { round: 0 }), cyl(.18, .006, 0, .4, .126, 2, { rot: [PI / 2, 0, 0], seg: 28 }), ...[[-.06, .44], [.05, .38], [.0, .33], [.08, .45], [-.08, .36]].map(([x, y]) => R({ ball: .045, at: [x, y, .14], slot: 3, scale: [1, .7, .4] }))]);
T('bacon', 'food', .2, ['bacon', 'rasher', 'rashers', 'bacon rasher', 'strip of bacon', 'bacon strips'], [m('peel', '#b8402e', { second: '#8a2a1e', streaks: .7, specks: 0, gloss: .5 }), m('peel', '#f0d0b0', { second: '#e8b8a0', streaks: .5, specks: 0, gloss: .4 })], [
  ...[-.13, .13].flatMap(z => [...tube(Array.from({ length: 9 }, (_, i) => [-.5 + i * .125, .05 + Math.sin(i * 1.3 + z * 9) * .03, z]), .03, 0, true).map(c => ({ ...c, scale: undefined })), ...[-.04, .04].flatMap(dz => tube(Array.from({ length: 9 }, (_, i) => [-.5 + i * .125, .05 + Math.sin(i * 1.3 + z * 9) * .03, z + dz]), .022, 1, true))])], { blend: .02 });
T('bowl of soup', 'food', .2, ['bowl of soup', 'soup', 'soups', 'stew', 'bowl of stew', 'broth', 'porridge', 'bowl of porridge', 'cereal bowl'], [m('plastic', '#f4f0e6', { gloss: .7 }), m('plastic', '#e8782a', { gloss: .8 }), m('fabric', '#3a8a3a'), m('brushed', '#c8ced6')], [
  R(lathe([[0, 0], [.22, 0], [.25, .03], [.45, .32], [.43, .33], [.23, .06], [0, .06]], 0, { seg: 40 })), cyl(.42, .02, 0, .28, 0, 1, { seg: 40 }), ...[[.1, .05], [-.12, .1], [.05, -.15], [-.05, -.02]].map(([x, z]) => R({ ball: .03, at: [x, .295, z], slot: 2, scale: [1, .4, 1] })),
  cap([.18, .3, .05], [.6, .5, .2], .018, 3), R({ ball: .07, at: [.16, .29, .04], slot: 3, scale: [1.3, .35, 1] })]);
T('kettle', 'kitchen', .28, ['kettle', 'kettles', 'electric kettle', 'tea kettle', 'whistling kettle'], [m('brushed', '#d8dee6'), m('plastic', '#1a1a1c'), m('plastic', '#e8282a')], [
  lathe(smooth([[0, 0], [.34, 0], [.36, .05], [.36, .4], [.3, .56], [.16, .62], [0, .63]]), 0, { seg: 56 }), lathe([[0, 0], [.37, 0], [.38, .02], [.37, .06], [0, .06]], 1, { seg: 56 }),
  sweep([[-.2, .55, 0], [-.18, .72, 0], [-.06, .8, 0], [.08, .8, 0], [.18, .72, 0], [.2, .55, 0]], .04, 1, { flat: [1, .7] }), lathe(smooth([[0, .62], [.06, .62], [.07, .65], [.04, .69], [0, .7]]), 1),
  sweep([[.3, .2, 0], [.42, .3, 0], [.5, .42, 0], [.56, .5, 0], [.6, .53, 0]], [.075, .055, .045, .038, .036], 0), box(.05, .05, .02, -.1, .79, .04, 2, { round: .01 })]);
T('kitchen knife', 'kitchen', .3, ['kitchen knife', 'kitchen knives', 'chef knife', 'cooking knife', 'bread knife', 'carving knife', 'butcher knife', 'meat cleaver'], [m('brushed', '#d8dee6'), m('plastic', '#1a1a1c'), m('brushed', '#a8aeb6')], [
  ext([[0, 0], [.56, 0], [.6, .03], [.52, .1], [0, .14]], .012, .02, .5, 0, 0, { bevel: .002 }), box(.36, .1, .05, -.2, .57, 0, 1, { round: .02 }), ...[-.3, -.2, -.1].map(x => cyl(.012, .055, x, .57, 0, 2, { rot: [PI / 2, 0, 0] }))]);
T('chopping board', 'kitchen', .4, ['chopping board', 'chopping boards', 'cutting board', 'cutting boards', 'bread board', 'cheese board', 'serving board'], [m('wood', '#d8a868'), m('wood', '#b8844a')], [
  box(1, .06, .62, 0, .03, 0, 0, { round: .025 }), box(.18, .06, .14, .58, .03, 0, 0, { round: .025 }), cyl(.04, .07, .6, .03, 0, 1, { seg: 16 })]);
T('rice ball', 'food', .1, ['rice ball', 'rice balls', 'onigiri', 'riceball', 'sushi rice ball'], [m('seeded', '#f4f2ea', { seed: '#ffffff', gloss: .3 }), m('plastic', '#1a2a1a'), m('plastic', '#e8604a')], [
  S(R({ lathe: [[0, 0], [.4, 0], [.46, .1], [.3, .6], [.12, .82], [0, .85]], slot: 0, seg: 3, scale: [1, 1, .62], rot: [0, PI / 2, 0] })), box(.5, .32, .7, 0, .16, 0, 1, { round: .03 }), R({ ball: .05, at: [0, .55, .16], slot: 2, scale: [1, 1, .4] })], { blend: .03 });
T('dumpling', 'food', .07, ['dumpling', 'dumplings', 'gyoza', 'dim sum', 'bao', 'bao bun', 'steamed bun', 'pierogi', 'potsticker', 'wonton'], [m('peel', '#f4ecd8', { second: '#efe2c8', streaks: .3, specks: 0, gloss: .35 }), CRUST('#e8c890', '#b8803a')], [
  S(R({ ball: .45, at: [0, .32, 0], slot: 0, scale: [1, .7, .6] })), ...Array.from({ length: 9 }, (_, i) => S(R({ ball: .07, at: [-.32 + i * .08, .62 - Math.abs(i - 4) * .025, 0], slot: 0, scale: [.6, 1, .5], rot: [0, 0, (i - 4) * .18] }))), S(R({ ball: .4, at: [0, .12, 0], slot: 1, scale: [1.05, .25, .65] }))], { blend: .04 });
const CROISSANT = Array.from({ length: 19 }, (_, i) => { const t = i / 18, a = -1.45 + 2.9 * t, r = (.04 + .2 * Math.sin(PI * t) ** .9) * (1 - .2 * Math.sin(PI * t * 5) ** 2); return [[Math.sin(a) * .5, r * .82, Math.cos(a) * .5 - .3], r]; });
T('croissant', 'food', .15, ['croissant', 'croissants', 'pastry', 'pastries', 'danish pastry'], [CRUST('#d8963a', '#8a4a14')], [sweep(CROISSANT.map(([p]) => p), CROISSANT.map(([, r]) => r), 0, { flat: [1, .82], sides: 32, smooth: 4 })]);
T('salt shaker', 'kitchen', .1, ['salt shaker', 'salt shakers', 'pepper shaker', 'salt', 'pepper pot', 'salt cellar', 'cruet'], [GLASS('#e8f0f4', .5), m('brushed', '#d8dee6'), m('fabric', '#f8f8f4')], [
  R(lathe([[0, 0], [.22, 0], [.26, .1], [.22, .6], [0, .6]], 0, { seg: 8 })), R(lathe([[0, .02], [.2, .02], [.22, .4], [0, .4]], 2, { seg: 8 })), R(lathe(smooth([[0, .58], [.24, .58], [.22, .74], [.1, .82], [0, .83]]), 1, { seg: 24 }))]);
T('ketchup bottle', 'kitchen', .2, ['ketchup bottle', 'ketchup', 'tomato sauce', 'sauce bottle', 'mustard', 'mustard bottle', 'mayo', 'mayonnaise', 'hot sauce'], [m('plastic', '#c8141a', { gloss: .8 }), m('plastic', '#f4f0e6'), m('plastic', '#3a8a3a')], [
  lathe(smooth([[0, 0], [.24, 0], [.27, .03], [.28, .1], [.28, .6], [.2, .74], [.12, .8], [0, .8]]), 0, { seg: 48 }), lathe([[0, .78], [.1, .78], [.14, .8], [.14, .9], [.11, .92], [0, .92]], 1, { seg: 40, ribs: 24, rib: .03 }),
  cylT(.03, .06, .1, 0, .97, 0, 1, { seg: 20 }), cyl(.284, .3, 0, .38, 0, 1, { seg: 48 }), R({ ball: .07, at: [0, .4, .29], slot: 0, scale: [1, 1, .3] }), ...[-1, 1].map(s => blade([[0, .47, .29], [s * .04, .5, .29], [s * .08, .49, .285]], .025, 2, { normal: [0, 0, 1], thin: .3 }))]);
T('cheese wheel', 'food', .4, ['cheese wheel', 'wheel of cheese', 'cheese wheels', 'round of cheese', 'brie', 'camembert', 'whole cheese'], [m('plastic', '#f0c840'), m('peel', '#e8a830', { second: '#d89020', speck: '#f0c870', streaks: .4, specks: .3, gloss: .1 }), m('plastic', '#f4d860')], [
  R(lathe(smooth([[0, 0], [.46, 0], [.5, .05], [.5, .25], [.46, .3], [0, .3]]), 1, { seg: 40 })), ext([[0, 0], [.47, -.18], [.47, .18]], .27, .4, .15, 0, 2, { rot: [PI / 2, 0, 0], bevel: .005 })]);
T('roast chicken', 'food', .3, ['roast chicken', 'roast chickens', 'roast turkey', 'cooked chicken', 'christmas turkey', 'roast', 'sunday roast', 'turkey dinner'], [CRUST('#c8782a', '#7a3a10'), CRUST('#a85a20', '#6a2a0c'), m('plastic', '#f4f0e6'), m('plastic', '#f8f6f0', { gloss: .8 })], [
  R(lathe([[0, 0], [.54, 0], [.56, .03], [0, .04]], 3, { seg: 40 })), sball(.32, 0, .3, 0, 0, { scale: [1.25, .8, 1] }), ...[-1, 1].flatMap(s => [S(cap([.15, .3, s * .2], [.42, .42, s * .18], .1, 1)), S(cap([.42, .42, s * .18], [.5, .46, s * .17], .04, 2)), sball(.06, .52, .47, s * .17, 2)]), ...[-1, 1].map(s => sball(.12, -.06, .3, s * .3, 1, { scale: [1, .6, .7] }))], { blend: .04 });
T('burrito', 'food', .2, ['burrito', 'burritos', 'wrap', 'wraps', 'tortilla wrap', 'kebab', 'doner kebab', 'enchilada', 'fajita'], [CRUST('#f0d8a0', '#c8a060', .3), m('plastic', '#3a8a3a'), m('peel', '#c84a2a', { second: '#8a2a1a', streaks: .6, specks: .2, gloss: .5 }), CRUST('#d8b060', '#a8802a')], [
  S(cap([-.42, .2, 0], [.38, .2, 0], .18, 0)), ...[-1, 1].map(s => S(R({ ball: .19, at: [.42, .22 + s * .03, s * .06], slot: 1, scale: [.3, .8, .8] }))), sball(.12, .44, .2, 0, 2, { scale: [.4, 1, 1] }), ...[-.2, 0, .2].map(x => tor(.18, .01, x, .2, 0, 3, { rot: [0, PI / 2, 0], tubSeg: 28 }))], { blend: .03 });
T('candy cane', 'food', .2, ['candy cane', 'candy canes', 'candycane', 'peppermint stick', 'christmas candy', 'rock candy', 'stick of rock'], [m('plastic', '#f8f6f0', { gloss: .8 }), m('plastic', '#d8141a', { gloss: .8 })], [
  ...(() => { const p = [...Array.from({ length: 9 }, (_, i) => [0, i * .08, 0]), ...Array.from({ length: 9 }, (_, i) => { const a = (i + 1) / 9 * PI; return [.16 - Math.cos(a) * .16, .64 + Math.sin(a) * .16, 0]; })]; return p.slice(0, -1).map((a, i) => cap(a, p[i + 1], .055, i % 2)); })()]);
T('gingerbread man', 'food', .15, ['gingerbread man', 'gingerbread men', 'gingerbread', 'gingerbread person', 'gingerbread biscuit', 'cookie man'], [CRUST('#b8722e', '#7a4418'), m('plastic', '#f8f6f0'), m('plastic', '#e8282a'), m('plastic', '#3a9a3a')], [
  { puff: loop([[-.08, 0], [-.2, 0], [-.14, .3], [-.36, .46], [-.34, .56], [-.12, .56], [-.16, .66], [-.16, .8], [0, .9], [.16, .8], [.16, .66], [.12, .56], [.34, .56], [.36, .46], [.14, .3], [.2, 0], [.08, 0], [0, .2]], 2), depth: .1, slot: 0 },
  ball(.025, -.06, .78, .055, 1), ball(.025, .06, .78, .055, 1), ...tube([[-.06, .7, .055], [0, .68, .056], [.06, .7, .055]], .01, 1), ...[.5, .4, .3].map((y, i) => ball(.03, 0, y, .055, 2 + i % 2)), ...[-1, 1].flatMap(s => [cap([s * .2, .54, .052], [s * .26, .48, .052], .01, 1), cap([s * .08, .08, .052], [s * .12, .14, .052], .01, 1)])]);
T('macaron', 'food', .05, ['macaron', 'macarons', 'macaroon', 'macaroons', 'whoopie pie'], [m('plastic', '#f4a0c0'), m('plastic', '#f8f0e8')], [
  sball(.45, 0, .2, 0, 0, { scale: [1, .38, 1] }), sball(.45, 0, .64, 0, 0, { scale: [1, .38, 1] }), cyl(.42, .16, 0, .42, 0, 1, { seg: 32 }), ...ring(20, a => S(ball(.05, Math.cos(a) * .43, .32, Math.sin(a) * .43, 0))), ...ring(20, a => S(ball(.05, Math.cos(a) * .43, .52, Math.sin(a) * .43, 0)))], { blend: .02 });
T('toast', 'food', .12, ['toast', 'slice of toast', 'slice of bread', 'bread slice', 'toasted bread', 'piece of toast', 'french toast'], [CRUST('#d89848', '#9a5a20'), CRUST('#8a4a1c', '#5a2a10'), m('plastic', '#f4d060')], [
  ext(loop([[-.42, 0], [.42, 0], [.42, .6], [.5, .74], [.36, .9], [.12, .92], [0, .86], [-.12, .92], [-.36, .9], [-.5, .74], [-.42, .6]], 2), .12, 0, 0, 0, 1), ext(loop([[-.37, .05], [.37, .05], [.37, .6], [.44, .72], [.33, .85], [.12, .87], [0, .81], [-.12, .87], [-.33, .85], [-.44, .72], [-.37, .6]], 2), .125, 0, 0, 0, 0), box(.26, .2, .13, .05, .45, 0, 2, { rot: [0, 0, .2], round: .05 })]);
T('jelly', 'food', .15, ['jelly', 'jellies', 'jello', 'gelatin', 'jelly mould', 'wobbly jelly', 'pudding', 'panna cotta', 'blancmange'], [m('crystal', '#e8282a', { transparent: true, opacity: .85, glow: .2 }), m('plastic', '#f4f0e6', { gloss: .8 })], [
  R(lathe(smooth([[0, 0], [.42, 0], [.42, .08], [.36, .12], [.38, .3], [.3, .36], [.32, .52], [.22, .58], [0, .6]]), 0, { seg: 12 })), R(lathe([[0, 0], [.56, 0], [.58, .02], [0, .03]], 1, { seg: 36 }))]);
T('watermelon slice', 'food', .25, ['watermelon slice', 'slice of watermelon', 'melon slice', 'slice of melon', 'wedge of watermelon'], [m('plastic', '#e8384a'), m('plastic', '#3a8a3a'), m('plastic', '#f4f0d0'), m('plastic', '#1a1a1c')], [
  ext([[-.5, 0], ...Array.from({ length: 21 }, (_, i) => [-Math.cos(i / 20 * PI) * .5, Math.sin(i / 20 * PI) * .5]).slice(1, -1), [.5, 0]], .14, 0, .5, 0, 0, { bevel: .005 }), ...[[.0, .82], [-.2, .72], [.2, .72], [-.1, .62], [.1, .62], [-.3, .58], [.3, .58]].map(([x, y]) => R({ ball: .025, at: [x, y, .072], slot: 3, scale: [1, 1.5, .4] })), tor(.48, .04, 0, .5, 0, 2, { arc: PI, tubSeg: 40 }), tor(.52, .03, 0, .5, 0, 1, { arc: PI, tubSeg: 40 })]);
T('peanut', 'food', .04, ['peanut', 'peanuts', 'monkey nut', 'groundnut', 'nut', 'nuts', 'walnut', 'hazelnut', 'almond', 'cashew', 'pistachio'], [m('peel', '#d8b078', { second: '#c89a5a', speck: '#8a6a3a', streaks: .5, specks: .6, gloss: 0 }), m('peel', '#b8905a', { second: '#a87a4a', streaks: .5, specks: .2, gloss: 0 })], [
  S(R({ ball: .28, at: [-.24, .3, 0], slot: 0, scale: [1.05, 1, 1] })), S(R({ ball: .26, at: [.24, .3, 0], slot: 0 })), S(R({ ball: .16, at: [0, .3, 0], slot: 0 }))], { blend: .1 });
T('acorn', 'nature', .03, ['acorn', 'acorns', 'oak nut', 'chestnut', 'conker', 'conkers', 'seed', 'seeds'], [m('skin', '#b8823c', { gloss: .6 }), m('bark', '#6a4a2a')], [
  R(lathe(smooth([[0, 0], [.14, .06], [.26, .24], [.3, .46], [0, .5]]), 0, { seg: 28 })), R(lathe(smooth([[0, .42], [.31, .42], [.34, .5], [.3, .62], [.14, .7], [0, .71]]), 1, { seg: 28 })), cap([0, .7, 0], [.04, .84, 0], .025, 1)]);
T('milk bottle', 'kitchen', .25, ['milk bottle', 'milk bottles', 'bottle of milk', 'milk', 'glass of milk', 'pint of milk'], [GLASS('#f4f6f8', .4), m('plastic', '#fbfaf6'), m('brushed', '#c8ced6')], [
  R(lathe(smooth([[0, 0], [.26, 0], [.28, .05], [.28, .5], [.16, .72], [.13, .9], [.15, .94], [0, .94]]), 0, { seg: 32 })), R(lathe(smooth([[0, .02], [.25, .02], [.25, .5], [.14, .7], [0, .7]]), 1, { seg: 32 })), cyl(.15, .04, 0, .95, 0, 2, { seg: 24 })]);

// home
T('window', 'home', 1.2, ['window', 'windows', 'window frame', 'sash window', 'glass window', 'skylight', 'porthole'], [m('paint', '#f4f2ee'), GLASS('#bfe0f0', .35), m('brushed', '#c8ced6')], [
  box(1, .06, .12, 0, .03, .02, 0, { round: .01 }), box(1, .06, .1, 0, 1.07, 0, 0, { round: .01 }), ...[-1, 1].map(s => box(.06, 1.1, .1, s * .47, .55, 0, 0, { round: .01 })), box(.88, .04, .08, 0, .55, 0, 0, { round: .005 }), box(.04, 1, .08, 0, .55, 0, 0, { round: .005 }),
  box(.9, 1, .01, 0, .55, 0, 1, { round: 0 }), box(.06, .02, .02, .1, .52, .05, 2, { round: .005 })]);
T('curtains', 'home', 1.8, ['curtains', 'curtain', 'drapes', 'drape', 'stage curtain', 'theatre curtain', 'blinds'], [m('fabric', '#a8242a'), m('brushed', '#e2b84b'), m('fabric', '#e2b84b')], [
  cyl(.02, 1.18, 0, 1.0, 0, 1, { rot: [0, 0, PI / 2], seg: 12 }), ...[-1, 1].flatMap(s => [ball(.04, s * .6, 1.0, 0, 1, { seg: 14 }), cone(.025, .05, s * .64, 1.0, 0, 1, { rot: [0, 0, -s * PI / 2], seg: 12 })]),
  ...[-1, 1].flatMap(s => [lathe(smooth([[0, .985], [.2, .985], [.19, .8], [.1, .56], [.065, .47], [.1, .38], [.2, .15], [.24, .02], [.22, 0], [0, 0]], 2), 0, { seg: 72, ribs: 9, rib: .3, scale: [1, 1, .35], at: [s * .36, 0, 0] }),
    tor(.08, .016, s * .36, .47, 0, 2, { scale: [1, 1, .5], seg: 6, tubSeg: 24 }), ...Array.from({ length: 5 }, (_, i) => tor(.028, .006, s * (.2 + i * .08), 1.0, 0, 1, { rot: [0, 0, PI / 2], seg: 4, tubSeg: 12 }))])]);
T('shower', 'home', 2, ['shower', 'showers', 'shower head', 'shower cubicle', 'shower stall', 'shower cabin'], [m('tiles', '#e8eef0'), m('brushed', '#d8dee6'), GLASS('#d4ecf0', .3), m('plastic', '#f8f8f4')], [
  box(.6, .06, .6, 0, .03, 0, 3, { round: .02 }), box(.6, 1, .03, 0, .5, -.3, 0, { round: 0 }), box(.03, 1, .6, -.3, .5, 0, 0, { round: 0 }), box(.6, .9, .01, 0, .5, .3, 2, { round: 0 }), box(.01, .9, .6, .3, .5, 0, 2, { round: 0 }),
  cap([0, .3, -.28], [0, .9, -.28], .012, 1), cap([0, .9, -.28], [0, .92, -.18], .012, 1), cylT(.06, .03, .04, 0, .9, -.16, 1, { rot: [-1.2, 0, 0], seg: 20 }), cyl(.025, .03, .08, .45, -.27, 1, { rot: [PI / 2, 0, 0] })]);
T('vacuum cleaner', 'home', .5, ['vacuum cleaner', 'vacuum cleaners', 'vacuum', 'hoover', 'hoovers', 'robot vacuum', 'dust buster'], [m('plastic', '#e8282a', { gloss: .7 }), m('plastic', '#2a2c30'), m('brushed', '#c8ced6'), m('rubber', '#1a1a1c')], [
  sball(.3, -.1, .3, 0, 0, { scale: [1.2, 1, .9] }), cyl(.14, .05, -.2, .14, .26, 3, { rot: [PI / 2, 0, 0], seg: 20 }), cyl(.14, .05, -.2, .14, -.26, 3, { rot: [PI / 2, 0, 0], seg: 20 }), cyl(.1, .04, .1, .52, 0, 1, { seg: 20 }),
  ...tube([[.18, .4, 0], [.4, .56, 0], [.56, .4, 0], [.6, .2, 0]], .045, 1, true), cap([.6, .2, 0], [.75, .6, 0], .025, 2), cap([.75, .6, 0], [.68, .75, 0], .03, 1), box(.34, .06, .12, .6, .03, 0, 1, { round: .02 })], { blend: .03 });
T('clothes iron', 'home', .28, ['clothes iron', 'irons', 'steam iron', 'flat iron', 'iron for clothes', 'ironing'], [m('plastic', '#3a8ae8', { gloss: .7 }), m('brushed', '#d8dee6'), m('plastic', '#f8f8f4')], [
  ext([[-.5, 0], [.4, 0], [.5, .1], [.3, .22], [-.5, .22]], .4, 0, .04, 0, 0, { rot: [PI / 2, 0, 0], at: [0, .1, .2], bevel: .03 }), ext([[-.5, 0], [.4, 0], [.5, .1], [.3, .22], [-.5, .22]], .4, 0, 0, 0, 1, { rot: [PI / 2, 0, 0], at: [0, .04, .2], scale: [1.02, 1.02, .2], bevel: 0 }),
  ...tube([[-.38, .2, 0], [-.3, .5, 0], [.15, .5, 0], [.28, .22, 0]], .05, 0), box(.16, .04, .08, .0, .24, 0, 2, { round: .015 })]);
T('fireplace', 'home', 2, ['fireplace', 'fireplaces', 'fire place', 'chimney breast', 'log fire', 'mantelpiece', 'stove fire', 'wood burner'], [m('brick', '#a8502a'), m('stone', '#8a8680'), m('plastic', '#ff8a1c', { glow: 2 }), m('wood', '#5a3a22'), m('plastic', '#1a1414')], [
  box(1, .8, .3, 0, .4, -.05, 0, { round: .01 }), box(1.1, .06, .38, 0, .82, 0, 1, { round: .01 }), box(.5, .44, .2, 0, .22, .02, 4, { round: 0 }), box(1, .04, .5, 0, .02, .1, 1, { round: .01 }),
  ...[-1, 1].map(s => cap([s * .15, .06, .08], [-s * .12, .08, .02], .035, 3)), S(cone(.12, .26, 0, .08, .06, 2)), S(cone(.07, .18, -.1, .08, .08, 2)), S(cone(.07, .2, .1, .08, .06, 2)), box(.16, .2, .03, .3, .95, 0, 3, { round: .01 })]);
T('staircase', 'home', 2.5, ['staircase', 'staircases', 'stairs', 'stairway', 'steps', 'flight of stairs', 'stair'], [m('wood', '#a87a4a'), m('paint', '#f4f2ee'), m('wood', '#6a4226')], [
  ...Array.from({ length: 8 }, (_, i) => [box(.5, .125 * (i + 1), .125, 0, .0625 * (i + 1), -.44 + i * .125, 1, { round: 0 }), box(.52, .02, .14, 0, .125 * (i + 1) + .01, -.44 + i * .125, 0, { round: .005 })]).flat(),
  ...Array.from({ length: 8 }, (_, i) => cap([.24, .125 * (i + 1), -.44 + i * .125], [.24, .125 * (i + 1) + .4, -.44 + i * .125], .01, 1)), cap([.24, .5, -.44], [.24, 1.4, .44], .022, 2), cap([.24, .1, -.56], [.24, .52, -.44], .03, 2)]);
T('games console', 'home', .35, ['games console', 'game console', 'video game console', 'console', 'gaming console', 'handheld console', 'game boy', 'handheld game'], [m('plastic', '#f4f4f2', { gloss: .6 }), m('plastic', '#1a1a1c'), m('plastic', '#3a8ae8', { glow: .8 }), m('plastic', '#2a2c30')], [
  box(.9, .2, .7, 0, .1, 0, 0, { round: .04 }), box(.9, .04, .7, 0, .22, 0, 1, { round: .02 }), box(.2, .02, .02, .2, .12, .35, 2, { round: 0 }), box(.3, .02, .01, -.2, .14, .352, 1, { round: 0 }),
  { puff: [[-.3, -.1], [-.2, -.16], [-.08, -.08], [.08, -.08], [.2, -.16], [.3, -.1], [.28, .08], [-.28, .08]], depth: .1, slot: 3, at: [.2, .05, .55], rot: [-PI / 2, 0, 0], scale: [.6, .6, .6] }]);
T('light switch', 'home', .1, ['light switch', 'light switches', 'switch', 'switches', 'wall switch', 'power switch', 'plug socket', 'socket', 'power socket', 'plug'], [m('plastic', '#f8f8f4', { gloss: .7 }), m('plastic', '#e8e8e2'), m('plastic', '#1a1a1c')], [
  box(.8, .8, .1, 0, .4, 0, 0, { round: .04 }), box(.3, .4, .08, 0, .4, .06, 1, { rot: [.18, 0, 0], round: .03 }), ...[-1, 1].map(s => cyl(.025, .02, 0, .4 + s * .32, .055, 2, { rot: [PI / 2, 0, 0], seg: 12 }))]);
T('radiator', 'home', 1, ['radiator', 'radiators', 'heater', 'heaters', 'space heater', 'central heating'], [m('paint', '#f4f2ee', { gloss: .6 }), m('brushed', '#c8ced6')], [
  ...Array.from({ length: 12 }, (_, i) => box(.07, .56, .1, -.44 + i * .08, .38, 0, 0, { round: .03 })), box(.98, .04, .06, 0, .64, 0, 0, { round: .02 }), box(.98, .04, .06, 0, .12, 0, 0, { round: .02 }), ...[-1, 1].map(s => box(.04, .1, .04, s * .4, .05, 0, 0, { round: .01 })), cyl(.03, .06, .52, .2, 0, 1, { rot: [0, 0, PI / 2] })]);
T('coat rack', 'home', 1.8, ['coat rack', 'coat racks', 'coat stand', 'hat stand', 'hat rack', 'clothes rack', 'hatstand'], [m('wood', '#6a4226'), m('brushed', '#c8a040')], [
  cyl(.025, 1, 0, .5, 0, 0, { seg: 12 }), ...ring(3, a => cap([0, .02, 0], [Math.cos(a) * .22, .0, Math.sin(a) * .22], .02, 0)), ball(.04, 0, 1.0, 0, 0), ...ring(6, (a, i) => cap([0, .88 + (i % 2) * .05, 0], [Math.cos(a) * .12, .98 + (i % 2) * .05, Math.sin(a) * .12], .01, 1)), ...ring(6, (a, i) => ball(.018, Math.cos(a) * .12, .98 + (i % 2) * .05, Math.sin(a) * .12, 1))]);
T('towel', 'home', .5, ['towel', 'towels', 'bath towel', 'beach towel', 'hand towel', 'flannel', 'tea towel', 'stack of towels'], [m('fabric', '#4ab8c8'), m('fabric', '#f8f8f4'), m('fabric', '#e8708a')], [
  box(.9, .16, .56, 0, .08, 0, 0, { round: .07 }), box(.88, .16, .54, 0, .24, 0, 2, { round: .07 }), box(.86, .16, .52, 0, .4, 0, 1, { round: .07 }), ...[[.08, 1], [.24, 1], [.4, 0]].flatMap(([y, c]) => [-.3, .3].map(x => box(.05, .165, .565, x, y, 0, c, { round: .03 })))]);
T('mop', 'home', 1.4, ['mop', 'mops', 'mop and bucket', 'floor mop', 'squeegee', 'feather duster', 'duster'], [m('wood', '#c8925a'), m('fabric', '#e8e4d8'), m('plastic', '#3a8ae8'), m('brushed', '#c8ced6')], [
  cyl(.018, .88, 0, .56, 0, 0, { seg: 12 }), cyl(.04, .05, 0, .13, 0, 2, { seg: 16 }), ...ring(20, (a, i) => S(cap([Math.cos(a) * .03, .12, Math.sin(a) * .03], [Math.cos(a) * (.1 + (i % 3) * .02), .0, Math.sin(a) * (.1 + (i % 3) * .02)], .018, 1))),
  lathe([[0, 0], [.17, 0], [.21, .3], [.2, .3], [.16, .015], [0, .015]], 2, { seg: 40, at: [.38, 0, 0] }), tor(.205, .012, .38, .3, 0, 2, { seg: 6, tubSeg: 40 }),
  tor(.2, .006, .38, .3, 0, 3, { rot: [PI / 2, 0, 0], arc: PI, seg: 4, tubSeg: 24 })], { blend: .02 });
T('sponge', 'home', .12, ['sponge', 'sponges', 'washing sponge', 'scrubbing sponge', 'scourer', 'bath sponge'], [m('fabric', '#f0d040'), m('fabric', '#3a9a3a')], [
  box(1, .36, .6, 0, .18, 0, 0, { round: .08, lumps: .02 }), box(1, .12, .6, 0, .42, 0, 1, { round: .03 })]);
T('coat hanger', 'home', .4, ['coat hanger', 'coat hangers', 'clothes hanger', 'hanger', 'hangers'], [m('wood', '#c8925a'), m('brushed', '#c8ced6')], [
  ...tube([[-.5, .1, 0], [0, .36, 0], [.5, .1, 0]], .03, 0), cap([-.5, .1, 0], [.5, .1, 0], .012, 0), ...tube([[0, .36, 0], [0, .48, 0], [.06, .56, 0], [.02, .62, 0], [-.04, .58, 0]], .008, 1)]);
T('remote control', 'home', .18, ['remote control', 'remote controls', 'remote', 'tv remote', 'clicker', 'controller remote'], [m('plastic', '#2a2c30'), m('plastic', '#e8282a'), m('plastic', '#8a8e94'), m('plastic', '#3a9a3a')], [
  box(.24, .06, 1, 0, .03, 0, 0, { round: .025 }), cyl(.03, .02, 0, .065, -.4, 1, { seg: 12 }), ...Array.from({ length: 12 }, (_, i) => box(.04, .02, .04, -.06 + (i % 3) * .06, .065, -.18 + Math.floor(i / 3) * .08, 2, { round: .01 })), tor(.07, .012, 0, .065, .24, 3, { rot: [PI / 2, 0, 0] })], { view: 'top' });
T('printer', 'home', .45, ['printer', 'printers', 'photocopier', 'copier', 'fax machine', 'scanner', '3d printer'], [m('plastic', '#e8e8e4'), m('plastic', '#2a2c30'), m('cardboard', '#f8f8f4'), m('plastic', '#3ae87a', { glow: .8 })], [
  box(.9, .4, .6, 0, .2, 0, 0, { round: .04 }), box(.5, .03, .3, 0, .43, -.1, 2, { rot: [-.6, 0, 0], round: 0 }), box(.6, .04, .02, 0, .14, .3, 1, { round: .005 }), box(.5, .02, .2, 0, .14, .38, 2, { round: 0 }),
  box(.2, .04, .1, .3, .4, .2, 1, { round: .01 }), cyl(.012, .01, .36, .42, .25, 3, { seg: 8 })]);
// city
T('bus stop', 'places', 3, ['bus stop', 'bus stops', 'bus shelter', 'tram stop', 'shelter'], [m('brushed', '#c8ced6'), GLASS('#d4ecf0', .3), m('paint', '#2a6ad8'), m('wood', '#8a5a32'), m('paint', '#f4f2ee', { glow: .4 }), m('concrete', '#a8a49a'), m('paint', '#e8582a')], [
  box(1.1, .03, .5, 0, .015, 0, 5, { round: .005 }), sweep([[-.52, .74, -.2], [-.52, .76, 0], [-.52, .74, .22]].map(([x, y, z]) => [0, y, z]), .55, 0, { flat: [1, .03], sides: 12, smooth: 3, normal: [0, 1, 0] }),
  ...[-1, 1].flatMap(s => [cyl(.02, .74, s * .48, .37, -.18, 0), cyl(.02, .74, s * .48, .37, .18, 0), box(.01, .6, .36, s * .48, .4, 0, 1, { round: 0 }), box(.014, .014, .36, s * .48, .1, 0, 0, { round: 0 })]),
  box(.96, .6, .01, 0, .4, -.18, 1, { round: 0 }), ...[-.24, .24].map(x => cyl(.012, .62, x, .4, -.18, 0, { seg: 8 })), box(.96, .014, .014, 0, .1, -.18, 0, { round: 0 }), box(.96, .014, .014, 0, .7, -.18, 0, { round: 0 }),
  box(.008, .4, .3, .474, .45, 0, 4, { round: 0 }), box(.004, .3, .2, .47, .45, 0, 6, { round: 0 }),
  ...[0, 1, 2].map(i => box(.6, .012, .035, 0, .24, -.13 + i * .04, 3, { round: .004 })), ...[-.25, .25].map(x => box(.02, .23, .1, x, .12, -.09, 0, { round: 0 })), box(.24, .1, .01, -.3, .55, -.17, 4, { round: 0 }),
  cyl(.015, .9, .62, .45, .22, 0), cyl(.08, .015, .62, .86, .22, 2, { rot: [PI / 2, 0, 0], seg: 24 }), tor(.08, .006, .62, .86, .22, 4, { rot: [PI / 2, 0, 0], tubSeg: 24, seg: 4 }), box(.1, .04, .01, .62, .86, .232, 4, { round: 0 }), box(.12, .18, .03, .62, .6, .22, 4, { round: .005 }),
  lathe([[0, 0], [.06, 0], [.06, .2], [.065, .22], [0, .22]], 0, { seg: 16, at: [-.6, 0, .15] })]);
T('parking meter', 'places', 1.4, ['parking meter', 'parking meters', 'pay and display', 'ticket machine', 'meter'], [m('paint', '#4a4e54'), SCREEN('#2a3440'), m('brushed', '#c8ced6'), m('paint', '#e8c020'), m('paint', '#2a5ab8'), m('paint', '#f4f2ee'), m('plastic', '#1a1a2a', { gloss: .9 })], [
  box(.3, .06, .22, 0, .03, 0, 0, { round: .01 }), box(.26, .66, .18, 0, .39, 0, 0, { round: .03 }), box(.28, .06, .2, 0, .73, -.01, 0, { round: .01, rot: [-.35, 0, 0] }), box(.24, .005, .16, 0, .76, -.01, 6, { round: 0, rot: [-.35, 0, 0] }),
  box(.16, .1, .01, 0, .6, .092, 1, { round: .005 }), ...Array.from({ length: 12 }, (_, i) => box(.03, .022, .008, -.04 + (i % 3) * .04, .5 - Math.floor(i / 3) * .03, .093, 2, { round: .003 })), box(.04, .008, .01, .09, .55, .093, 2, { round: 0 }),
  box(.12, .012, .01, 0, .3, .093, 6, { round: 0 }), box(.08, .1, .01, .0, .2, .092, 3, { round: .005 }),
  cyl(.06, .01, 0, .86, -.01, 4, { rot: [PI / 2, 0, 0], seg: 24 }), cyl(.012, .1, 0, .79, -.01, 2, { seg: 8 }), ext([[-.025, -.03], [-.025, .035], [.01, .035], [.025, .02], [.025, .005], [.01, -.005], [-.012, -.005], [-.012, -.03]], .006, 0, .86, -.002, 5, { bevel: 0, holes: [[[-.012, .008], [.006, .008], [.012, .015], [.006, .022], [-.012, .022]]] })]);
T('vending machine', 'places', 1.9, ['vending machine', 'vending machines', 'drinks machine', 'soda machine', 'snack machine', 'arcade machine', 'arcade cabinet', 'claw machine', 'gumball machine'], [m('paint', '#c8242a', { gloss: .7 }), GLASS('#bfe0f0', .4), m('plastic', '#f4f2ee', { glow: .5 }), m('plastic', '#1a1a1c'), m('plastic', '#3a8ae8')], [
  box(.6, 1, .5, 0, .5, 0, 0, { round: .03 }), box(.38, .62, .02, -.08, .6, .25, 1, { round: 0 }), ...Array.from({ length: 12 }, (_, i) => cyl(.025, .08, -.2 + (i % 4) * .08, .38 + Math.floor(i / 4) * .2, .2, [2, 4, 0][Math.floor(i / 4)], { seg: 12 })),
  box(.1, .3, .02, .21, .6, .25, 3, { round: .01 }), ...Array.from({ length: 6 }, (_, i) => box(.025, .025, .01, .19 + (i % 2) * .04, .56 + Math.floor(i / 2) * .05, .262, 2, { round: 0 })), box(.4, .08, .02, -.06, .14, .25, 3, { round: .01 })]);
T('cash machine', 'places', 1.8, ['cash machine', 'cash machines', 'atm', 'cashpoint', 'cash point', 'bank machine', 'ticket kiosk'], [m('brushed', '#c8ced6'), SCREEN('#1a3a5a'), m('plastic', '#2a2c30'), m('plastic', '#3ae87a', { glow: .8 })], [
  box(.7, 1, .4, 0, .5, 0, 0, { round: .02 }), box(.7, .4, .1, 0, .8, .2, 2, { round: .02, rot: [.3, 0, 0] }), box(.36, .24, .02, 0, .82, .26, 1, { rot: [.3, 0, 0], round: 0 }), box(.4, .02, .2, 0, .56, .3, 2, { round: .01 }),
  ...Array.from({ length: 12 }, (_, i) => box(.05, .015, .04, -.08 + (i % 3) * .07, .575, .23 + Math.floor(i / 3) * .045, 0, { round: .005 })), box(.12, .015, .02, .2, .5, .2, 3, { round: 0 }), box(.24, .03, .02, 0, .4, .2, 2, { round: 0 })]);
T('billboard', 'places', 8, ['billboard', 'billboards', 'advert board', 'advertising board', 'hoarding', 'big screen', 'jumbotron', 'scoreboard'], [m('paint', '#f4f2ee'), m('paint', '#e8582a'), m('gunmetal', '#4a4e54'), m('paint', '#2a6ad8'), m('paint', '#f0c020'), m('plastic', '#fff4d0', { glow: 1.2 })], [
  box(1, .5, .04, 0, .7, 0, 2, { round: .01 }), box(.94, .44, .01, 0, .7, .022, 0, { round: 0 }), box(.4, .44, .012, -.25, .7, .024, 3, { round: 0 }), cyl(.12, .3, -.25, .74, .03, 4, { rot: [PI / 2, 0, 0], seg: 28, scale: [1, 1, .05] }),
  box(.4, .12, .01, .2, .8, .03, 3, { round: 0 }), box(.4, .05, .01, .2, .62, .03, 1, { round: 0 }), box(.2, .04, .01, .3, .52, .03, 4, { round: 0 }),
  ...[-.3, .3].flatMap(x => [box(.05, .5, .05, x, .25, -.03, 2, { round: 0 }), ...[0, 1, 2].map(k => cap([x - .02, .02 + k * .15, -.06], [x + .02, .17 + k * .15, -.06], .006, 2, { seg: 4 })), cap([x, .45, -.03], [x, .45, -.25], .01, 2), cap([x, .45, -.25], [x, 0, -.2], .015, 2)]),
  box(.96, .015, .14, 0, .44, .06, 2, { round: 0 }), ...Array.from({ length: 13 }, (_, i) => cap([-.48 + i * .08, .44, .13], [-.48 + i * .08, .52, .13], .003, 2, { seg: 3 })), cap([-.48, .52, .13], [.48, .52, .13], .004, 2, { seg: 4 }),
  ...[-.33, 0, .33].flatMap(x => [cap([x, .96, -.01], [x, 1.0, .1], .008, 2), box(.06, .02, .04, x, 1.0, .11, 5, { round: .005 })])]);
T('petrol pump', 'places', 1.8, ['petrol pump', 'petrol pumps', 'gas pump', 'fuel pump', 'petrol station', 'gas station', 'filling station', 'charging point', 'ev charger'], [m('paint', '#e8282a', { gloss: .7 }), m('paint', '#f4f2ee'), SCREEN('#1a2430'), m('rubber', '#1a1a1c'), m('plastic', '#f0c020'), m('concrete', '#a8a49a'), m('plastic', '#3ae87a', { glow: 1 }), m('brushed', '#c8ced6')], [
  box(.8, .08, .5, 0, .04, 0, 5, { round: .02 }), box(.5, .86, .3, 0, .51, 0, 1, { round: .03 }), box(.52, .2, .32, 0, .86, 0, 0, { round: .03 }), box(.52, .08, .32, 0, .2, 0, 0, { round: .02 }),
  box(.3, .14, .02, 0, .7, .15, 2, { round: .01 }), ...[.74, .69, .64].map((y, i) => box(.12, .02, .006, -.05, y, .162, 6, { round: 0, scale: [1 - i * .2, 1, 1] })), ...[0, 1, 2, 3].map(i => box(.05, .03, .01, -.09 + i * .06, .56, .155, i === 0 ? 4 : 3, { round: .005 })),
  box(.22, .06, .01, 0, .88, .162, 1, { round: .005 }), ball(.05, 0, .88, .165, 4, { scale: [1, .6, .2], seg: 14 }),
  ...[-1, 1].flatMap(s => [box(.06, .14, .1, s * .28, .5, 0, 3, { round: .02 }), cap([s * .3, .56, 0], [s * .3, .62, .05], .015, 7), cap([s * .3, .62, .05], [s * .3, .6, .09], .01, 7),
    sweep([[s * .3, .44, 0], [s * .38, .3, .05], [s * .36, .12, .12], [s * .26, .14, .2], [s * .27, .45, .17]], .016, 3, { sides: 8, smooth: 4 })]), ball(.06, 0, 1.0, 0, 4, { scale: [1, .5, 1] })]);
T('telegraph pole', 'places', 9, ['telegraph pole', 'telegraph poles', 'telephone pole', 'telephone poles', 'power line', 'power lines', 'electricity pole', 'utility pole', 'pylon'], [m('wood', '#6a4a30'), m('wood', '#5a3e28'), GLASS('#7ab8a8', .7), m('rubber', '#1a1a1c'), m('gunmetal', '#6a6e74')], [
  cylT(.02, .03, 1, 0, .5, 0, 0, { seg: 14 }), box(.4, .03, .03, 0, .9, 0, 1, { round: 0 }), box(.3, .03, .03, 0, .82, 0, 1, { round: 0 }), ...[-1, 1].map(s => cap([s * .12, .9, 0], [0, .8, 0], .005, 4)), cap([.12, .82, 0], [0, .74, 0], .005, 4),
  ...[[-.17, .93], [-.06, .93], [.06, .93], [.17, .93], [-.12, .85], [.12, .85]].map(([x, y]) => lathe(smooth([[0, 0], [.012, 0], [.014, .01], [.008, .015], [.012, .022], [.006, .03], [0, .032]], 2), 2, { seg: 10, at: [x, y - .015, 0] })),
  ...[[-.17, .96], [-.06, .96], [.06, .96], [.17, .96], [-.12, .88], [.12, .88]].map(([x, y]) => sweep([[x, y - .04, -.5], [x, y - .012, -.25], [x, y, 0], [x, y - .012, .25], [x, y - .04, .5]], .003, 3, { sides: 4, smooth: 3 })),
  cyl(.035, .1, .05, .65, 0, 4, { seg: 16 }), cyl(.037, .01, .05, .705, 0, 4, { seg: 16 }), cap([.05, .7, 0], [.05, .82, 0], .004, 3),
  ...Array.from({ length: 10 }, (_, i) => cap([0, .2 + i * .05, 0], [(i % 2 ? .05 : -.05), .2 + i * .05, 0], .004, 4, { seg: 4 }))]);
// nature
T('grass', 'nature', .3, ['grass', 'tuft of grass', 'grass tuft', 'clump of grass', 'tall grass', 'weeds', 'weed', 'lawn'], [m('peel', '#4a9a3a', { second: '#3a7a2a', streaks: .6, specks: 0, gloss: .3 }), m('peel', '#6ab84a', { second: '#4a9a3a', streaks: .6, specks: 0, gloss: .3 }), m('dirt', '#5a4030')], [
  lathe(smooth([[0, 0], [.22, 0], [.18, .03], [0, .05]], 2), 2, { seg: 24 }),
  ...Array.from({ length: 26 }, (_, i) => { const a = i * 2.4, r = .02 + (i % 5) * .03, c = Math.cos(a), s = Math.sin(a), x = c * r, z = s * r, h = .55 + ((i * 7) % 5) * .1, lean = .15 + (i % 4) * .08;
    return sweep([[x, 0, z], [x + c * lean * .2, h * .4, z + s * lean * .2], [x + c * lean * .6, h * .8, z + s * lean * .6], [x + c * lean, h, z + s * lean]], [.03, .025, .015, .002], i % 2, { flat: [1, .15], sides: 8, smooth: 3, normal: [c, 0, s] }); })]);
T('coral', 'nature', .5, ['coral', 'corals', 'coral reef', 'reef', 'sea coral', 'brain coral', 'sea anemone', 'anemone'], [m('skin', '#f0705a'), m('skin', '#e85a8a'), m('stone', '#d8c8a8')], [
  sball(.2, 0, .08, 0, 2, { scale: [1.6, .5, 1.2] }), ...Array.from({ length: 9 }, (_, i) => { const a = i * 2.2, r = .08 + (i % 3) * .05, x = Math.cos(a) * r, z = Math.sin(a) * r, h = .4 + (i % 4) * .12; return [scap([x * .5, .1, z * .5], [x * 2.2, h, z * 2.2], .05, i % 2), sball(.06, x * 2.2, h, z * 2.2, i % 2), scap([x * 1.6, h * .6, z * 1.6], [x * 3, h * .8, z * 3], .035, i % 2)]; }).flat()], { blend: .05 });
T('seaweed', 'nature', .8, ['seaweed', 'seaweeds', 'kelp', 'sea grass', 'algae', 'water weed', 'pond weed'], [m('skin', '#3a7a3a'), m('skin', '#6a8a2a')], [
  ...[[0, 0, 1], [.15, .08, .85], [-.12, .1, .75], [.06, -.12, .9]].flatMap(([x, z, h], j) => tube(Array.from({ length: 10 }, (_, i) => [x + Math.sin(i * .9 + j) * .06, i * h / 9, z + Math.cos(i * .7 + j) * .03]), t => .045 - t * .03, j % 2, true)), ...[[.0, .4], [.08, .6], [-.05, .7]].map(([x, y]) => sball(.05, x, y, .03, 1, { scale: [1.6, .6, .4] }))], { blend: .03 });
T('cave', 'nature', 6, ['cave', 'caves', 'cave entrance', 'cavern', 'grotto', 'mine entrance', 'tunnel', 'tunnels', 'den', 'lair'], [m('stone', '#7a746c'), m('plastic', '#0e0c0c'), m('dirt', '#6a5040')], [
  sball(.5, 0, .1, -.1, 0, { scale: [1.2, 1, 1], lumps: .04 }), sball(.3, -.42, .1, .1, 0, { lumps: .04 }), sball(.28, .44, .06, .1, 0, { lumps: .04 }), S(R({ ball: .26, at: [0, .12, .32], slot: 1, scale: [1, 1.3, .3] })), sbox(1.4, .06, 1.1, 0, .0, 0, 2, { round: .03 })], { blend: .1 });
T('puddle', 'nature', 1, ['puddle', 'puddles', 'pool of water', 'pond', 'ponds', 'water', 'mud', 'mud puddle', 'oil slick'], [m('crystal', '#5a8ab8', { transparent: true, opacity: .75, gloss: 1 }), m('dirt', '#6a5040')], [
  { puff: loop([[-.5, 0], [-.3, -.3], [.1, -.36], [.45, -.2], [.5, .1], [.3, .3], [-.1, .34], [-.42, .22]], 4), depth: .02, slot: 0, rot: [PI / 2, 0, 0], at: [0, .01, 0] }, { puff: loop([[-.55, 0], [-.33, -.34], [.1, -.4], [.5, -.23], [.56, .1], [.33, .34], [-.1, .38], [-.47, .25]], 4), depth: .012, slot: 1, rot: [PI / 2, 0, 0], at: [0, .004, 0] }], { view: 'top' });
T('clover', 'nature', .1, ['clover', 'clovers', 'four leaf clover', 'four-leaf clover', 'shamrock', 'shamrocks', 'lucky clover'], [m('fabric', '#3a9a3a'), m('fabric', '#2a7a2a'), m('fabric', '#a8d890')], [
  ...ring(4, a => ({ puff: loop([[0, .02], [.14, .12], [.18, .28], [.09, .36], [0, .28], [-.09, .36], [-.18, .28], [-.14, .12]], 3), depth: .025, slot: 0, at: [0, .6, 0], rot: [0, 0, a] })),
  ...ring(4, a => box(.006, .26, .01, -Math.sin(a) * .15, .6 + Math.cos(a) * .15, .014, 1, { rot: [0, 0, a], round: 0 })),
  ...ring(4, a => [-1, 1].map(s => box(.006, .08, .008, -Math.sin(a) * .15 + Math.cos(a) * s * .03, .6 + Math.cos(a) * .15 + Math.sin(a) * s * .03, .016, 2, { rot: [0, 0, a + s * .9], round: 0 }))).flat(),
  sweep([[0, .6, 0], [.03, .4, -.01], [.06, .2, 0], [.12, 0, 0]], .02, 1, { sides: 8, smooth: 3 })]);
T('bamboo', 'nature', 3, ['bamboo', 'bamboo stalk', 'bamboo shoot', 'bamboo stick', 'sugar cane', 'cane'], [m('wood', '#8ab84a', { gloss: .6 }), m('wood', '#6a9a3a'), m('fabric', '#4a9a3a')], [
  ...[[0, 0, 1], [.1, .06, .85], [-.08, .1, .7]].flatMap(([x, z, h]) => [cyl(.03, h, x, h / 2, z, 0, { seg: 14 }), ...Array.from({ length: Math.floor(h / .16) }, (_, i) => tor(.031, .006, x, .16 * (i + 1), z, 1, { tubSeg: 16 })), ...[-1, 1].map(s => S(R({ ball: .05, at: [x + s * .06, h - .1, z], slot: 2, scale: [2.2, .3, .7], rot: [0, 0, s * .4] })))])]);
T('log pile', 'nature', 1.5, ['log pile', 'log piles', 'pile of logs', 'woodpile', 'wood pile', 'stack of logs', 'lumber'], [m('bark', '#5a3e28'), m('wood', '#d8a868')], [
  ...[[-.3, .1], [0, .1], [.3, .1], [-.15, .3], [.15, .3], [0, .5]].flatMap(([x, y]) => [cyl(.1, .9, x * 1.3, y * 1.3, 0, 0, { rot: [PI / 2, 0, 0], seg: 16 }), cyl(.095, .905, x * 1.3, y * 1.3, 0, 1, { rot: [PI / 2, 0, 0], seg: 16 })])]);
// holidays
T('bauble', 'home', .1, ['bauble', 'baubles', 'christmas bauble', 'christmas ornament', 'ornament', 'ornaments', 'christmas ball', 'tree decoration'], [m('plastic', '#c8141a', { gloss: 1 }), m('brushed', '#e2b84b'), m('plastic', '#f8f6f0', { glow: .4 })], [
  ball(.4, 0, .42, 0, 0, { seg: 36 }), cyl(.08, .08, 0, .84, 0, 1, { seg: 16 }), tor(.04, .012, 0, .92, 0, 1, { rot: [0, PI / 2, 0] }), tor(.4, .02, 0, .42, 0, 1, { tubSeg: 48 }), ...ring(8, a => ball(.02, Math.cos(a) * .4, .52, Math.sin(a) * .4, 2))]);
T('wreath', 'home', .5, ['wreath', 'wreaths', 'christmas wreath', 'holly wreath', 'door wreath', 'garland', 'holly', 'mistletoe'], [m('fabric', '#2a6a2a'), m('plastic', '#c8141a', { gloss: .8 }), m('fabric', '#c8242a'), m('fabric', '#3a8a3a')], [
  ...ring(24, (a, i) => S(R({ ball: .1, at: [Math.cos(a) * .36, .5 + Math.sin(a) * .36, 0], slot: i % 2 ? 0 : 3, scale: [1.4, .7, .6], rot: [0, 0, a + PI / 2 + (i % 2 ? .4 : -.4)] }))), ...[[.1, .16], [.16, .1], [.05, .1]].map(([x, y]) => ball(.035, .3 + x, .2 + y, .08, 1)),
  ...[-1, 1].map(s => R({ ball: .07, at: [s * .08, .14, .07], slot: 2, scale: [1.4, .9, .4], rot: [0, 0, s * .5] })), cap([0, .14, .08], [.06, .0, .08], .02, 2), cap([0, .14, .08], [-.06, .0, .08], .02, 2)], { blend: .04 });
T('pinata', 'toys', 1, ['pinata', 'pinatas', 'piñata', 'party donkey', 'candy donkey'], [m('fabric', '#f040a0'), m('fabric', '#40c8f0'), m('fabric', '#f0d020'), m('fabric', '#40d860'), m('plastic', '#1a1a1c')], [
  ...[0, 1, 2, 3, 4, 5].map(i => cyl(.16, .1, -.25 + i * .1, .5, 0, i % 4, { rot: [0, 0, PI / 2], seg: 20 })), ...[[-.22, -.1], [-.22, .1], [.22, -.1], [.22, .1]].map(([x, z], i) => cyl(.05, .34, x, .2, z, (i + 1) % 4, { seg: 12 })),
  cyl(.08, .3, .34, .72, 0, 2, { rot: [0, 0, -.4], seg: 16 }), box(.22, .14, .14, .46, .9, 0, 1, { round: .05 }), ...[-1, 1].map(s => cone(.04, .14, .4, .96, s * .05, 3, { rot: [0, 0, .2] })), ball(.018, .52, .94, .07, 4), ...[0, 1, 2].map(i => cap([-.32, .55, 0], [-.42 - i * .03, .38 + i * .04, (i - 1) * .04], .015, i))]);
T('christmas cracker', 'home', .3, ['christmas cracker', 'christmas crackers', 'cracker', 'crackers', 'party cracker', 'bon bon', 'wrapped sweet', 'sweet wrapper'], [m('fabric', '#c8141a', { gloss: .6 }), m('brushed', '#e2b84b'), m('fabric', '#2a7a2a')], [
  cyl(.12, .46, 0, .14, 0, 0, { rot: [0, 0, PI / 2], seg: 32 }),
  ...[-1, 1].flatMap(s => [lathe(smooth([[.11, 0], [.075, .05], [.06, .09], [.09, .15], [.13, .28], [.125, .3], [0, .3]], 2), 0, { seg: 48, ribs: 12, rib: .2, rot: [0, 0, -s * PI / 2], at: [s * .22, .14, 0] }),
    tor(.064, .012, s * .3, .14, 0, 1, { rot: [0, 0, PI / 2], seg: 6, tubSeg: 24 })]),
  tor(.122, .015, 0, .14, 0, 1, { rot: [0, 0, PI / 2], seg: 6, tubSeg: 32 }), ...[-.13, .13].map(x => tor(.122, .01, x, .14, 0, 2, { rot: [0, 0, PI / 2], seg: 6, tubSeg: 32 })),
  ext(star(5, .07, .03), .01, 0, .14, .12, 1, { bevel: .003 })]);
// music
T('record player', 'music', .45, ['record player', 'record players', 'turntable', 'turntables', 'gramophone', 'vinyl record', 'record', 'records', 'dj decks', 'phonograph'], [m('wood', '#6a4226', { gloss: .6 }), m('plastic', '#1a1a1c', { gloss: .9 }), m('brushed', '#c8ced6'), m('paint', '#c8242a')], [
  box(1, .14, .8, 0, .07, 0, 0, { round: .03 }), cyl(.34, .02, -.1, .155, 0, 1, { seg: 48 }), ...[.12, .2, .28].map(r => tor(r, .003, -.1, .166, 0, 2, { tubSeg: 48 })), cyl(.1, .022, -.1, .157, 0, 3, { seg: 24 }), cyl(.012, .05, -.1, .17, 0, 2),
  cyl(.04, .05, .36, .16, -.26, 2, { seg: 16 }), cap([.36, .19, -.26], [.3, .19, .12], .01, 2), cap([.3, .19, .12], [.18, .18, .16], .01, 2), box(.04, .02, .06, .17, .18, .17, 1, { round: .005 }), ...[-.3, -.2].map(z => cyl(.03, .02, .36, .15, -z * 0 + .3 + (z + .3), 2, { seg: 12 }))]);
T('triangle', 'music', .2, ['triangle', 'triangles', 'triangle instrument', 'music triangle', 'dinner gong'], [m('brushed', '#d8dee6'), m('brushed', '#a8aeb6'), m('plastic', '#e8282a')], [
  cap([-.42, .05, 0], [.42, .05, 0], .025), cap([.42, .05, 0], [.04, .74, 0], .025), cap([-.42, .05, 0], [-.02, .7, 0], .025), cap([.6, .3, .05], [.3, .7, .05], .015, 1), ...tube([[.02, .76, 0], [0, .92, 0], [.02, 1, 0]], .01, 2)]);
T('jukebox', 'music', 1.6, ['jukebox', 'jukeboxes', 'juke box', 'music box'], [m('wood', '#8a3a20', { gloss: .8 }), m('plastic', '#f8c040', { glow: 1 }), m('plastic', '#e840a0', { glow: 1 }), m('brushed', '#d8dee6'), GLASS('#f0e0c0', .4)], [
  box(.8, .6, .4, 0, .3, 0, 0, { round: .04 }), R({ cylinder: [.4, .4], at: [0, .6, 0], slot: 0, rot: [PI / 2, 0, 0], seg: 48 }), R({ cylinder: [.34, .42], at: [0, .6, 0], slot: 4, rot: [PI / 2, 0, 0], seg: 48 }),
  tor(.37, .025, 0, .6, .2, 1, { rot: [-PI / 2, 0, 0], arc: PI, seg: 8, tubSeg: 40 }), tor(.31, .018, 0, .6, .21, 2, { rot: [-PI / 2, 0, 0], arc: PI, seg: 8, tubSeg: 36 }),
  ...[-1, 1].map(s => box(.05, .58, .42, s * .37, .3, 0, 2, { round: .02 })), box(.5, .2, .02, 0, .2, .2, 3, { round: .01 }), ...Array.from({ length: 6 }, (_, i) => box(.012, .16, .01, -.2 + i * .08, .2, .212, 0, { round: 0 })),
  box(.4, .06, .02, 0, .44, .2, 2, { round: .01 }), ...Array.from({ length: 5 }, (_, i) => cyl(.12, .006, 0, .48 + i * .05, 0, 3, { seg: 24 }))]);

// tools
T('tape measure', 'tools', .08, ['tape measure', 'tape measures', 'measuring tape', 'tape rule', 'retractable tape'], [m('plastic', '#f0c020', { gloss: .5 }), m('rubber', '#1a1a1c'), m('brushed', '#e8e0a0'), m('brushed', '#c8ced6')], [
  box(.8, .8, .4, 0, .42, 0, 0, { round: .14 }), ...[-1, 1].map(s => cyl(.3, .03, -.02, .44, s * .205, 1, { rot: [PI / 2, 0, 0], seg: 36 })), cyl(.05, .02, -.02, .44, .225, 3, { rot: [PI / 2, 0, 0], seg: 16 }),
  box(.5, .012, .28, .62, .026, 0, 2, { round: 0 }), ...Array.from({ length: 10 }, (_, i) => box(.006, .003, i % 2 ? .05 : .1, .42 + i * .045, .033, -.09 + (i % 2 ? -.025 : 0), 1, { round: 0 })),
  box(.02, .1, .3, .875, .07, 0, 3, { round: 0 }), box(.12, .06, .16, .25, .84, 0, 1, { round: .02 }), box(.5, .5, .02, -.02, .5, -.215, 3, { round: .01 })]);
T('paint roller', 'tools', .4, ['paint roller', 'paint rollers', 'roller', 'paint brush roller', 'decorating roller'], [m('fabric', '#f4f2ee'), m('brushed', '#c8ced6'), m('plastic', '#e8282a'), m('paint', '#3a8ae8')], [
  cyl(.12, .6, .2, .8, 0, 3, { rot: [0, 0, PI / 2], seg: 24 }), cyl(.121, .36, .3, .8, 0, 0, { rot: [0, 0, PI / 2], seg: 24 }), ...tube([[-.12, .8, 0], [-.18, .8, 0], [-.18, .6, 0], [0, .5, 0], [0, .35, 0]], .014, 1), cyl(.05, .34, 0, .18, 0, 2, { seg: 16 })]);
T('scissors', 'tools', .2, ['scissors', 'pair of scissors', 'shears', 'garden shears', 'clippers', 'snips'], [m('brushed', '#d8dee6'), m('plastic', '#e8282a'), m('brushed', '#a8aeb6')], [
  ...[-1, 1].flatMap(s => [ext([[0, -.03], [.55, -.008], [.6, 0], [0, .03]], .02, 0, .5, s * .012, 0, { rot: [0, 0, s * .22], bevel: .003 }), tor(.085, .026, -.22, .5 - s * .125, s * .012, 1, { rot: [PI / 2, 0, 0], scale: [1.3, 1, 1], tubSeg: 24 }), cap([-.02, .5 - s * .02, s * .012], [-.13, .5 - s * .1, s * .012], .02, 1)]), cyl(.025, .06, 0, .5, 0, 2, { rot: [PI / 2, 0, 0], seg: 12 })]);
T('roll of tape', 'tools', .1, ['roll of tape', 'tape', 'sticky tape', 'duct tape', 'gaffer tape', 'masking tape', 'sellotape', 'scotch tape', 'tape dispenser'], [m('tarp', '#8a8e94'), m('cardboard', '#c8a878')], [
  R(lathe([[.3, 0], [.5, 0], [.5, .26], [.3, .26]], 0, { seg: 36 })), R(lathe([[.26, 0], [.3, 0], [.3, .26], [.26, .26]], 1, { seg: 36 })), box(.3, .012, .26, .62, .005, .0, 0, { round: 0, rot: [0, 0, 0] })], { view: 'top' });
T('glue', 'tools', .12, ['glue', 'glue bottle', 'pot of glue', 'glue stick', 'super glue', 'paste', 'pva glue'], [m('plastic', '#f8f8f4', { gloss: .6 }), m('plastic', '#e8282a'), m('plastic', '#3a8ae8')], [
  R(lathe(smooth([[0, 0], [.26, 0], [.28, .05], [.28, .55], [.22, .62], [0, .62]]), 0, { seg: 28 })), cylT(.08, .16, .14, 0, .69, 0, 1, { seg: 20 }), cone(.035, .14, 0, .76, 0, 1, { seg: 12 }), box(.4, .26, .02, 0, .3, .27, 2, { round: .02 })]);
T('ruler', 'tools', .3, ['ruler', 'rulers', 'measuring stick', 'yardstick', 'metre stick', 'set square', 'protractor'], [m('wood', '#e8c890'), m('plastic', '#1a1a1c')], [
  box(1, .02, .12, 0, .01, 0, 0, { round: .005 }), ...Array.from({ length: 31 }, (_, i) => box(.004, .004, i % 5 ? .025 : .045, -.48 + i * .032, .022, .06 - (i % 5 ? .0125 : .0225), 1, { round: 0 }))], { view: 'top' });
T('lawnmower', 'tools', 1.4, ['lawnmower', 'lawnmowers', 'lawn mower', 'mower', 'grass cutter', 'ride on mower', 'strimmer'], [m('paint', '#2a9a3a', { gloss: .7 }), m('rubber', '#1e1e20'), m('brushed', '#c8ced6'), m('plastic', '#2a2c30'), m('paint', '#f0c020')], [
  box(.5, .14, .44, 0, .16, 0, 0, { round: .05 }), cylT(.12, .14, .14, 0, .28, 0, 3, { seg: 20 }), cyl(.06, .04, 0, .37, 0, 4, { seg: 16 }), box(.3, .2, .3, -.32, .22, 0, 3, { rot: [0, 0, -.3], round: .04 }),
  ...[-.18, .18].flatMap(x => [-1, 1].map(s => cyl(.09, .05, x, .09, s * .24, 1, { rot: [PI / 2, 0, 0], seg: 20 }))), ...[-1, 1].map(s => cap([-.2, .22, s * .18], [-.6, .8, s * .18], .016, 2)), cap([-.6, .8, -.2], [-.6, .8, .2], .022, 3)]);
T('stapler', 'tools', .18, ['stapler', 'staplers', 'staple gun', 'hole punch', 'paper punch'], [m('plastic', '#1a1a1c', { gloss: .6 }), m('brushed', '#c8ced6'), m('plastic', '#e8282a')], [
  box(1, .1, .28, 0, .05, 0, 0, { round: .04 }), box(.92, .14, .24, .02, .22, 0, 2, { rot: [0, 0, .06], round: .06 }), box(.8, .04, .2, .04, .12, 0, 1, { round: .01 }), cyl(.04, .3, -.44, .14, 0, 1, { rot: [PI / 2, 0, 0], seg: 12 })]);
T('garden hose', 'tools', .6, ['garden hose', 'hose', 'hosepipe', 'hose pipe', 'hose reel', 'fire hose'], [m('rubber', '#3a9a3a'), m('plastic', '#f0c020'), m('brushed', '#c8ced6')], [
  ...coil(.36, .05, .35, 5, .04, 0), cap([.36, .35, 0], [.6, .2, .3], .04, 0), cap([.6, .2, .3], [.7, .05, .5], .04, 0), cylT(.05, .06, .2, .74, .03, .56, 1, { rot: [PI / 2 - .2, 0, -.3], seg: 16 })]);
// school and office
T('eraser', 'tools', .05, ['eraser', 'erasers', 'rubber eraser', 'pencil eraser', 'india rubber'], [m('rubber', '#f4a0b0'), m('cardboard', '#3a8ae8'), m('rubber', '#f8f8f4')], [
  box(1, .3, .5, 0, .15, 0, 0, { round: .08 }), box(.5, .32, .52, .2, .15, 0, 1, { round: .03 })]);
T('chalkboard', 'tools', 1.5, ['chalkboard', 'chalkboards', 'blackboard', 'blackboards', 'whiteboard', 'whiteboards', 'menu board', 'notice board', 'pin board', 'cork board'], [m('paint', '#2a3a32'), m('wood', '#8a5a32'), m('plastic', '#f8f8f4'), m('paint', '#f4f2ee')], [
  box(1, .66, .03, 0, .7, 0, 0, { round: .005 }), ...[-1, 1].flatMap(s => [box(1.06, .05, .05, 0, .7 + s * .35, 0, 1, { round: .01 }), box(.05, .76, .05, s * .52, .7, 0, 1, { round: .01 })]), box(1, .02, .08, 0, .36, .04, 1, { round: .005 }), cyl(.01, .1, -.2, .38, .05, 2, { rot: [0, 0, PI / 2] }),
  ...tube([[-.3, .8, .02], [-.22, .86, .02], [-.12, .8, .02], [-.04, .86, .02]], .008, 3), ...tube([[.05, .7, .02], [.35, .7, .02]], .008, 3), ...tube([[.05, .6, .02], [.28, .6, .02]], .008, 3), ...[-1, 1].map(s => cap([s * .45, .36, 0], [s * .5, 0, s * .0 + .2], .02, 1)), ...[-1, 1].map(s => cap([s * .45, .36, 0], [s * .5, 0, -.2], .02, 1))]);
T('folder', 'tools', .3, ['folder', 'folders', 'file', 'files', 'ring binder', 'binder', 'document folder', 'dossier', 'file folder', 'portfolio'], [m('cardboard', '#e8b830'), m('cardboard', '#f8f8f4'), m('cardboard', '#d8a020')], [
  box(1, .02, .76, 0, .01, 0, 0, { round: .005 }), ...[0, 1, 2, 3].map(i => box(.94 - i * .01, .006, .72, .01, .025 + i * .007, 0, 1, { round: 0, rot: [0, (i - 1.5) * .015, 0] })), box(1, .02, .76, 0, .06, 0, 2, { round: .005, rot: [0, 0, -.02] }), box(.28, .02, .06, -.3, .07, -.4, 2, { round: .005 })], { view: 'top' });
T('paint palette', 'tools', .3, ['paint palette', 'palette', 'artist palette', 'paint set', 'paints', 'watercolours', 'paint box'], [m('wood', '#d8a868'), m('paint', '#e8282a'), m('paint', '#2a6ad8'), m('paint', '#f0d020'), m('paint', '#2a9a3a')], [
  ext(loop([[-.5, -.1], [-.4, -.36], [0, -.42], [.42, -.3], [.5, 0], [.4, .3], [0, .38], [-.2, .32], [-.16, .16], [-.32, .1], [-.46, .14]], 3), .03, 0, .015, 0, 0, { rot: [-PI / 2, 0, 0], holes: [around(14, () => .07, -.34, .02)] }),
  ...[[-.05, -.25, 1], [.2, -.2, 2], [.36, 0, 3], [.24, .2, 4], [0, .24, 1]].map(([x, z, c]) => R({ ball: .07, at: [x, .035, z], slot: c, scale: [1, .35, 1] }))], { view: 'top' });
T('easel', 'tools', 1.8, ['easel', 'easels', 'artist easel', 'painting easel', 'canvas', 'canvases', 'blank canvas'], [m('wood', '#c8925a'), m('fabric', '#f8f6f0'), m('paint', '#3a8ae8'), m('paint', '#f0c020')], [
  cap([-.3, 0, .1], [0, 1, 0], .02, 0), cap([.3, 0, .1], [0, 1, 0], .02, 0), cap([0, 0, -.4], [0, .9, -.02], .02, 0), box(.6, .03, .06, 0, .34, .1, 0, { round: .005 }),
  box(.56, .44, .03, 0, .58, .12, 1, { rot: [-.1, 0, 0], round: .005 }), R({ ball: .1, at: [-.1, .62, .14], slot: 2, scale: [1.4, 1, .1] }), R({ ball: .07, at: [.12, .52, .14], slot: 3, scale: [1, 1, .1] })]);
T('microscope', 'tools', .4, ['microscope', 'microscopes', 'magnifier lab', 'lab microscope'], [m('paint', '#f4f2ee', { gloss: .6 }), m('plastic', '#1a1a1c'), m('brushed', '#c8ced6')], [
  box(.46, .06, .36, 0, .03, 0, 0, { round: .02 }), ...tube([[-.16, .06, 0], [-.19, .4, 0], [-.04, .64, 0]], .045, 0), box(.32, .03, .28, .04, .3, 0, 1, { round: .01 }), cyl(.04, .03, .04, .12, 0, 2, { seg: 16 }),
  cap([.04, .42, 0], [-.07, .84, 0], .055, 0), cap([-.07, .84, 0], [-.09, .95, 0], .034, 1), cap([.04, .42, 0], [.05, .36, 0], .028, 2), cyl(.05, .1, -.19, .44, 0, 2, { rot: [PI / 2, 0, 0], seg: 16 })]);
T('test tube', 'tools', .15, ['test tube', 'test tubes', 'beaker', 'beakers', 'conical flask', 'lab flask', 'chemistry set', 'vial', 'vials'], [GLASS('#e0f0f4', .4), m('plastic', '#3ae87a', { glow: .8 }), m('wood', '#c8925a'), m('plastic', '#e840a0', { glow: .8 })], [
  box(.9, .1, .3, 0, .3, 0, 2, { round: .02 }), ...[-1, 1].map(s => box(.06, .3, .28, s * .42, .15, 0, 2, { round: .01 })), box(.9, .04, .3, 0, .03, 0, 2, { round: .01 }),
  ...[-.27, 0, .27].flatMap((x, i) => [R(lathe([[0, 0], [.07, .04], [.08, .1], [.08, .9], [.09, .92], [0, .92]], 0, { seg: 16, at: [x, .06, 0] })), R(lathe([[0, 0], [.065, .04], [.07, .1], [.07, .2 + i * .16], [0, .2 + i * .16]], i === 1 ? 3 : 1, { seg: 16, at: [x, .07, 0] }))])]);
T('pencil case', 'tools', .22, ['pencil case', 'pencil cases', 'pencil tin', 'pencil pouch', 'stationery set', 'make up bag', 'wash bag'], [m('fabric', '#2a6ad8'), m('brushed', '#c8ced6'), m('paint', '#f0c020'), m('paint', '#e8282a')], [
  sbox(1, .3, .32, 0, .15, 0, 0, { round: .14 }), box(.9, .02, .02, 0, .3, 0, 1, { round: .005 }), box(.06, .1, .02, .44, .27, .02, 1, { round: .01 }), ...[[.0, 2], [.1, 3]].map(([z, c]) => cap([-.3, .32, z - .05], [.4, .4, z - .05], .025, c))], { blend: .03 });
T('newspaper', 'tools', .4, ['newspaper', 'newspapers', 'paper', 'news paper', 'magazine', 'magazines', 'comic', 'comics', 'comic book', 'leaflet', 'flyer', 'brochure'], [m('cardboard', '#ece8de'), m('paint', '#2a2c30'), m('paint', '#8a8e94')], [
  box(.7, .03, 1, 0, .015, 0, 0, { round: .005 }), box(.6, .006, .1, 0, .034, -.4, 1, { round: 0 }), box(.3, .005, .24, -.14, .033, -.18, 2, { round: 0 }), ...Array.from({ length: 10 }, (_, i) => box(.26, .004, .012, .16, .032, -.28 + i * .04, 2, { round: 0 })), ...Array.from({ length: 8 }, (_, i) => box(.6, .004, .012, 0, .032, .06 + i * .045, 2, { round: 0 }))], { view: 'top' });
T('clipboard', 'tools', .3, ['clipboard', 'clipboards', 'clip board', 'checklist', 'to do list', 'form'], [m('wood', '#a8723a'), m('cardboard', '#f8f8f4'), m('brushed', '#c8ced6'), m('paint', '#2a2c30')], [
  box(.72, 1, .02, 0, .5, 0, 0, { round: .02 }), box(.62, .82, .006, 0, .45, .013, 1, { round: 0 }), box(.3, .1, .05, 0, .92, .02, 2, { round: .02 }), ...Array.from({ length: 7 }, (_, i) => [box(.04, .04, .004, -.22, .74 - i * .1, .017, 3, { round: 0 }), box(.34, .012, .004, .06, .74 - i * .1, .017, 3, { round: 0 })]).flat()]);
T('briefcase', 'tools', .45, ['briefcase', 'briefcases', 'attache case', 'suitcase', 'suitcases', 'luggage', 'case', 'travel case', 'laptop bag'], [m('leather', '#5a3a22'), m('brushed', '#e2b84b'), m('leather', '#3a2416')], [
  box(1, .72, .24, 0, .36, 0, 0, { round: .05 }), box(1.01, .02, .245, 0, .62, 0, 2, { round: .005 }), ...[-1, 1].map(s => box(1, .006, .006, 0, .36 + s * .33, s * 0 + .121, 2, { round: 0 })),
  ...[-1, 1].flatMap(s => [box(.08, .07, .03, s * .3, .64, .125, 1, { round: .01 }), cyl(.014, .01, s * .3, .64, .142, 2, { rot: [PI / 2, 0, 0], seg: 10 })]),
  sweep([[-.17, .72, 0], [-.16, .82, 0], [-.1, .86, 0], [.1, .86, 0], [.16, .82, 0], [.17, .72, 0]], .028, 2, { sides: 12, smooth: 3, flat: [1, .7] }), ...[-1, 1].map(s => box(.05, .04, .06, s * .17, .73, 0, 1, { round: .01 })),
  ...[[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([sx, sy]) => box(.07, .07, .25, sx * .47, .36 + sy * .32, 0, 1, { round: .02 }))]);
// clothes
T('belt', 'clothes', .3, ['belt', 'belts', 'leather belt', 'waist belt', 'utility belt', 'champion belt', 'title belt'], [m('leather', '#5a3a22'), m('brushed', '#e2b84b')], [
  ...(() => { const p = Array.from({ length: 30 }, (_, i) => { const a = i / 29 * PI * 1.6 + .5; return [Math.cos(a) * .4, .06, Math.sin(a) * .4]; }); return p.slice(0, -1).map((a, i) => box(.09, .12, .02, (a[0] + p[i + 1][0]) / 2, .06, (a[2] + p[i + 1][2]) / 2, 0, { rot: [0, -Math.atan2(p[i + 1][2] - a[2], p[i + 1][0] - a[0]), 0], round: .005 })); })(),
  tor(.07, .015, Math.cos(.5) * .4, .06, Math.sin(.5) * .4, 1, { rot: [PI / 2, 0, -.5], scale: [1, 1.3, 1] }), cap([.5, .06, .1], [.8, .06, .25], .03, 0)], { view: 'top' });
T('bow tie', 'clothes', .12, ['bow tie', 'bow ties', 'bowtie', 'dickie bow', 'hair bow', 'ribbon bow', 'bow ribbon'], [m('fabric', '#c8141a'), m('fabric', '#a8101a')], [
  ...[-1, 1].map(s => ({ puff: [[0, -.08], [.3, -.2], [.4, -.16], [.44, 0], [.4, .16], [.3, .2], [0, .08]].map(([x, y]) => [s * x, y]), depth: .16, slot: 0, at: [0, .5, 0] })),
  ...[-1, 1].flatMap(s => [-.1, 0, .1].map(d => sweep([[s * .1, .5 + d * .3, .07], [s * .25, .5 + d * .9, .065], [s * .38, .5 + d * 1.3, .05]], .008, 1, { sides: 5, smooth: 2 }))), sball(.09, 0, .5, .02, 1, { scale: [1, 1.25, .9] })], { blend: .02 });
T('tie', 'clothes', .5, ['tie', 'ties', 'necktie', 'neck tie', 'cravat', 'school tie'], [m('stripes', '#2a4a9a', { stripe: '#e8b830', angle: .8 }), m('fabric', '#2a4a9a')], [
  ext([[.05, .86], [.12, .2], [0, 0], [-.12, .2], [-.05, .86]], .04, 0, 0, 0, 0, { bevel: .012 }), ext([[-.07, .86], [.07, .86], [.09, 1], [-.09, 1]], .06, 0, 0, .005, 1, { bevel: .015 })]);
T('handbag', 'clothes', .35, ['handbag', 'handbags', 'hand bag', 'purse', 'purses', 'clutch bag', 'tote bag', 'shoulder bag', 'shopping bag'], [m('leather', '#c8242a', { gloss: .6 }), m('brushed', '#e2b84b'), m('leather', '#8a1a1e'), m('fabric', '#f4e8d8')], [
  R(lathe([[0, 0], [.5, 0], [.46, .55], [0, .55]], 0, { seg: 4, rot: [0, PI / 4, 0], scale: [1, 1, .45] })), ...[-.03, .03].flatMap(z => tube([[-.24, .54, z], [-.2, .76, z], [-.1, .84, z], [.1, .84, z], [.2, .76, z], [.24, .54, z]], .025, 2)),
  ...[-1, 1].flatMap(s => [-.03, .03].map(z => box(.06, .06, .02, s * .24, .53, z * 6, 1, { round: .01 }))), box(.6, .22, .02, 0, .45, .16, 2, { rot: [-.15, 0, 0], round: .02 }), box(.58, .01, .005, 0, .35, .17, 3, { round: 0 }),
  cyl(.04, .02, 0, .36, .18, 1, { rot: [PI / 2, 0, 0], seg: 16 }), box(.05, .015, .01, 0, .36, .192, 1, { round: .003 }), ...[-1, 1].flatMap(a => [-1, 1].map(b => ball(.02, a * .3, .005, b * .1, 1, { seg: 8 })))]);
T('wallet', 'clothes', .11, ['wallet', 'wallets', 'billfold', 'card holder', 'money', 'cash', 'banknote', 'banknotes', 'dollar bill', 'pound note'], [m('leather', '#5a3a22'), m('cardboard', '#8ab870'), m('leather', '#3a2416'), m('paint', '#2a6ad8'), m('paint', '#e8b830'), m('fabric', '#c8a070')], [
  box(.5, .06, .76, -.26, .03, 0, 0, { round: .02 }), box(.5, .06, .76, .26, .06, 0, 0, { round: .02, rot: [0, 0, -.12] }), box(.04, .07, .76, 0, .04, 0, 2, { round: .02 }),
  ...[0, 1, 2].flatMap(i => [box(.42, .012, .2, -.26, .068 + i * .002, -.24 + i * .2, 2, { round: .004 }), box(.38, .006, .04, -.27, .072 + i * .002, -.33 + i * .2 + .1, [3, 4, 1][i], { round: 0 })]),
  box(.44, .006, .66, .27, .1, 0, 1, { round: 0, rot: [0, 0, -.12] }), box(.44, .006, .2, .32, .12, .1, 1, { round: 0, rot: [0, .3, -.12] }), box(.06, .01, .08, .3, .125, .1, 4, { round: 0, rot: [0, .3, -.12] }),
  ...[-1, 1].flatMap(s => [box(.005, .005, .72, s * .48 - (s > 0 ? 0.0 : 0), s > 0 ? .124 : .062, 0, 5, { round: 0, rot: [0, 0, s > 0 ? -.12 : 0] })])], { view: 'top' });
T('apron', 'clothes', .8, ['apron', 'aprons', 'chef apron', 'pinafore', 'smock', 'overalls', 'dungarees'], [m('fabric', '#f4f2ee'), m('fabric', '#c8242a'), m('fabric', '#3a8ae8')], [
  { puff: loop([[-.3, 0], [.3, 0], [.32, .5], [.18, .56], [.16, .9], [-.16, .9], [-.18, .56], [-.32, .5]], 3), depth: .04, slot: 0 }, box(.24, .14, .02, 0, .3, .03, 1, { round: .02 }), ...[-1, 1].flatMap(s => [cap([s * .15, .9, 0], [s * .06, 1.06, -.04], .012, 1), cap([s * .32, .52, 0], [s * .44, .48, -.05], .015, 1)]), cap([-.06, 1.06, -.04], [.06, 1.06, -.04], .012, 1)]);
T('skirt', 'clothes', .7, ['skirt', 'skirts', 'tutu', 'kilt', 'mini skirt', 'ballet skirt', 'grass skirt'], [m('fabric', '#e8708a'), m('fabric', '#2a2c30')], [
  R(lathe([[.2, .58], [.22, .3], [.38, .05], [.46, 0], [.36, 0], [.18, .3], [.16, .58]], 0, { seg: 24 })), tor(.19, .03, 0, .58, 0, 1, { tubSeg: 32 }), ...ring(24, a => cap([Math.cos(a) * .2, .5, Math.sin(a) * .2], [Math.cos(a) * .42, .03, Math.sin(a) * .42], .016, 0))]);
T('shorts', 'clothes', .5, ['shorts', 'pair of shorts', 'swim shorts', 'swimming trunks', 'trunks', 'boxer shorts', 'board shorts', 'swimsuit', 'swimming costume'], [m('fabric', '#3a8ae8'), m('fabric', '#f4f2ee'), m('fabric', '#f0c020')], [
  { puff: loop([[-.42, 0], [-.04, 0], [0, .2], [.04, 0], [.42, 0], [.4, .52], [-.4, .52]], 3), depth: .24, slot: 0 }, box(.82, .06, .25, 0, .52, 0, 1, { round: .03 }), ...[-1, 1].map(s => box(.36, .04, .25, s * .23, .02, 0, 1, { round: .02 })),
  ...[-1, 1].flatMap(s => [sweep([[s * .02, .5, .13], [s * .05, .42, .14], [s * .06, .32, .135]], .008, 2, { sides: 6, smooth: 2 }), ball(.016, s * .06, .31, .135, 2, { seg: 8 }), box(.04, .46, .245, s * .41, .27, 0, 1, { round: .01, rot: [0, 0, s * .03] })]),
  { puff: [[-.08, -.08], [.08, -.08], [.08, .08], [-.08, .08]], depth: .01, slot: 2, at: [.24, .3, .12] }]);
T('eyepatch', 'clothes', .2, ['eyepatch', 'eye patch', 'eyepatches', 'pirate eyepatch', 'pirate patch'], [m('leather', '#1a1a1c'), m('leather', '#2a2a2c')], [
  ext(loop([[-.2, .12], [.2, .12], [.22, -.02], [.1, -.16], [-.1, -.16], [-.22, -.02]], 2), .04, 0, .5, 0, 0), ...tube([[-.2, .58, 0], [-.48, .66, -.12], [-.6, .7, -.4]], .012, 1), ...tube([[.2, .58, 0], [.48, .66, -.12], [.6, .7, -.4]], .012, 1)]);
// dinosaurs
T('triceratops', 'animals', 8, ['triceratops', 'horned dinosaur', 'ceratops'], [m('skin', '#7a8a4a'), m('skin', '#c89a5a'), m('plastic', '#f4f0e0'), m('plastic', '#1a1a1c')], [
  sball(.3, 0, .5, 0, 0, { scale: [1.5, 1, 1] }), scap([-.35, .52, 0], [-.85, .35, 0], .12), scap([-.85, .35, 0], [-1.05, .28, 0], .04), ...[[.28, .2], [.28, -.2], [-.28, .2], [-.28, -.2]].map(([x, z]) => scap([x, .45, z], [x, .04, z], .1)),
  sball(.18, .55, .52, 0, 0, { scale: [1.2, .9, .9] }), S(cone(.1, .14, .78, .46, 0, 0, { rot: [0, 0, -PI / 2 - .3] })), R({ cylinder: [.34, .04], at: [.42, .72, 0], slot: 1, rot: [0, 0, .5], seg: 24, scale: [1, 1, 1] }),
  ...[-1, 1].map(s => S(cone(.04, .34, .6, .68, s * .1, 2, { rot: [0, 0, -1.1] }))), S(cone(.035, .12, .8, .54, 0, 2, { rot: [0, 0, -.9] })), ball(.025, .66, .58, .12, 3), ball(.025, .66, .58, -.12, 3), ...[[.28, .2], [.28, -.2], [-.28, .2], [-.28, -.2]].flatMap(([x, z]) => [-1, 0, 1].map(k => ball(0.032, x + .092, .035, z + k * .05, 2, { seg: 8, scale: [.8, .7, 1] }))), ...Array.from({ length: 16 }, (_, i) => { const a = i / 16 * PI * 2, c = Math.cos(a) * .34, z = Math.sin(a) * .34; return ball(.03, .42 + c * Math.cos(.5), .72 + c * Math.sin(.5), z, 1, { seg: 8 }); })], { blend: .06 });
T('stegosaurus', 'animals', 8, ['stegosaurus', 'stegosaur', 'plated dinosaur', 'ankylosaurus', 'armoured dinosaur'], [m('skin', '#6a8a5a'), m('skin', '#c86a3a'), m('plastic', '#f4f0e0'), m('plastic', '#1a1a1c')], [
  sball(.32, 0, .55, 0, 0, { scale: [1.5, 1, .85] }), scap([.4, .5, 0], [.7, .38, 0], .08), sball(.09, .75, .36, 0, 0, { scale: [1.5, .8, .8] }), scap([-.4, .55, 0], [-.95, .35, 0], .1), scap([-.95, .35, 0], [-1.15, .3, 0], .04),
  ...[[.25, .16], [.25, -.16], [-.25, .16], [-.25, -.16]].map(([x, z]) => scap([x, .45, z], [x, .04, z], .09)),
  ...[-.75, -.5, -.25, 0, .25, .45].flatMap((x, i) => [-1, 1].map(s => ext([[-.12, 0], [.12, 0], [0, .22 - Math.abs(x + .15) * .1]], .025, x + s * .05, .55 + .32 * Math.cos(x * 1.3) * .9 - .03, s * .03, 1, { rot: [s * .12, 0, 0] }))),
  ...[-1, 1].flatMap(s => [S(cone(.03, .2, -1.05, .34, s * .05, 2, { rot: [s * .9, 0, .3] }))]), ball(.018, .8, .4, .05, 3), ball(.018, .8, .4, -.05, 3)], { blend: .05 });
T('pterodactyl', 'animals', 5, ['pterodactyl', 'pterodactyls', 'pteranodon', 'flying dinosaur', 'pterosaur'], [m('skin', '#a86a4a'), m('skin', '#d89a6a'), m('plastic', '#f0c040'), m('plastic', '#1a1a1c')], [
  sball(.1, 0, .5, 0, 0, { scale: [1.8, 1, 1] }), scap([.15, .54, 0], [.3, .62, 0], .05), sball(.07, .34, .64, 0, 0, { scale: [1.3, .9, .8] }), S(cone(.045, .4, .38, .62, 0, 2, { rot: [0, 0, -PI / 2 + .1] })), S(cone(.04, .3, .3, .68, 0, 0, { rot: [0, 0, PI / 2 + .6] })),
  ...[-1, 1].flatMap(s => [{ puff: [[.12, 0], [.16, .5], [.04, .98], [-.06, .7], [-.2, .3], [-.22, 0]], depth: .035, slot: 1, at: [0, .52, 0], rot: [s * -PI / 2, 0, 0] }, scap([.1, .54, s * .06], [.15, .58, s * .5], .028, 0), scap([.15, .58, s * .5], [.04, .54, s * .98], .018, 0), scap([-.12, .48, s * .04], [-.22, .32, s * .1], .022, 0)]),
  ball(.016, .4, .67, .05, 3), ball(.016, .4, .67, -.05, 3)], { blend: .03, res: 96 });

// sea and odd animals (Rob's 11-23 list): ones the creature builder has no body for
T('seahorse', 'animals', .15, ['seahorse', 'seahorses', 'sea horse', 'sea horses', 'sea dragon'], [m('skin', '#f0a83a'), m('skin', '#f8cc6a'), m('plastic', '#1a1a1c')], [
  sball(.09, 0, .86, 0, 0, { scale: [1.1, 1, .9] }), scap([.05, .85, 0], [.24, .82, 0], .03), ...tube([[0, .8, 0], [-.07, .66, 0], [-.02, .48, 0], [-.05, .34, 0]], t => .1 - t * .03, 0, true),
  sball(.09, -.02, .58, .02, 1, { scale: [.9, 1.4, .8] }), ...tube([[-.05, .34, 0], [-.02, .2, 0], [.06, .1, 0], [.14, .08, 0], [.17, .14, 0], [.13, .19, 0], [.09, .15, 0]], t => .055 - t * .04, 0, true),
  S({ puff: [[0, 0], [.08, .06], [.1, .18], [0, .2]], depth: .02, slot: 1, at: [-.12, .52, 0], rot: [0, 0, .2] }), ...[0, 1, 2].map(i => S(cone(.022, .06, -.02 + i * .03, .95 - i * .01, 0, 0))),
  ball(.022, .07, .89, .065, 2), ball(.022, .07, .89, -.065, 2)], { blend: .04, res: 96 });
T('narwhal', 'animals', 5, ['narwhal', 'narwhals', 'unicorn whale', 'sea unicorn'], [m('skin', '#8a949e'), m('skin', '#e8eaec'), m('plastic', '#f0e8d4'), m('plastic', '#1a1a1c')], [
  sball(.32, 0, .4, 0, 0, { scale: [1.4, .78, .78] }), scap([.3, .4, 0], [-.55, .43, 0], .18), sball(.22, .05, .3, 0, 1, { scale: [1.8, .5, .7] }),
  S(ext([[0, 0], [.22, .18], [.1, 0], [.22, -.18]], .04, -.72, .45, 0, 0, { rot: [Math.PI / 2, 0, 0] })), ...[-1, 1].map(s => S(ext([[0, 0], [.16, -.04], [.06, .04]], .03, .18, .28, s * .22, 0, { rot: [0, s * .4, -.4] }))),
  cylT(.006, .03, .7, .82, .48, 0, 2, { rot: [0, 0, -PI / 2 + .06], seg: 10 }), ball(.025, .38, .44, .19, 3), ball(.025, .38, .44, -.19, 3)], { blend: .08 });
T('hammerhead', 'animals', 3, ['hammerhead', 'hammerheads', 'hammerhead shark', 'hammer shark'], [m('skin', '#7a8a96'), m('skin', '#e4e8ea'), m('plastic', '#1a1a1c')], [
  sball(.2, 0, .35, 0, 0, { scale: [2.2, .8, .75] }), scap([.3, .37, 0], [.46, .39, 0], .09), sbox(.14, .06, .5, .5, .4, 0, 0, { round: .03 }), sball(.18, .05, .27, 0, 1, { scale: [2, .45, .7] }),
  S(ext([[0, 0], [.08, .28], [.2, 0]], .035, -.08, .5, 0, 0)), S(ext([[0, 0], [.16, .3], [.1, 0], [.2, -.16]], .03, -.6, .37, 0, 0, { rot: [0, 0, 0] })), scap([-.3, .36, 0], [-.6, .38, 0], .06),
  ...[-1, 1].flatMap(s => [S(ext([[0, 0], [.18, -.1], [.08, .02]], .025, .1, .26, s * .12, 0, { rot: [PI / 2 * s, 0, 0] })), ball(.022, .52, .42, s * .24, 2)])], { blend: .05 });
T('armadillo', 'animals', .6, ['armadillo', 'armadillos', 'pangolin', 'pangolins'], [m('leather', '#9a8068'), m('skin', '#d8b8a0'), m('plastic', '#1a1a1c'), m('leather', '#7a6050')], [
  ...Array.from({ length: 9 }, (_, i) => sball(.3 - Math.abs(i - 4) * .022, -.28 + i * .07, .3, 0, i % 2 ? 3 : 0, { scale: [.27, 1, 1] })), sball(.1, .36, .25, 0, 1, { scale: [1.2, 1, 1] }), S(cone(.05, .13, .47, .22, 0, 1, { rot: [0, 0, -PI / 2 - .2] })),
  ...[-1, 1].flatMap(s => [S(cone(.04, .08, .38, .36, s * .06, 1)), ...[-.2, .2].map(x => scap([x, .1, s * .16], [x, 0, s * .17], .05, 1))]), S(cone(.06, .35, -.48, .2, 0, 0, { rot: [0, 0, PI / 2 + .3] })),
  ...[0, 1, 2, 3].map(i => tor(.05 - i * .009, .008, -.42 - i * .07, .22 - i * .04, 0, 3, { rot: [0, 0, PI / 2 + .3], tubSeg: 20, seg: 4 })),
  ball(.016, .44, .28, .06, 2), ball(.016, .44, .28, -.06, 2)], { blend: .04 });
T('platypus', 'animals', .5, ['platypus', 'platypuses', 'duck billed platypus', 'duck-billed platypus'], [m('skin', '#6a4a2c'), m('skin', '#3a3836'), m('plastic', '#1a1a1c')], [
  sball(.2, 0, .18, 0, 0, { scale: [1.5, .7, .9] }), sball(.13, .3, .17, 0, 0), sbox(.26, .04, .16, .5, .14, 0, 1, { round: .03 }), sbox(.36, .05, .26, -.42, .1, 0, 1, { round: .05 }),
  ...[-1, 1].flatMap(s => [-.12, .15].map(x => S({ puff: [[-.05, 0], [.06, 0], [.08, .08], [-.06, .08]], depth: .02, slot: 1, at: [x, .01, s * .2], rot: [-PI / 2, 0, 0] }))), ...[-1, 1].flatMap(s => [scap([.15, .1, s * .14], [.15, .02, s * .19], .035, 0), scap([-.15, .1, s * .14], [-.15, .02, s * .19], .035, 0)]),
  ball(.018, .38, .23, .08, 2), ball(.018, .38, .23, -.08, 2)], { blend: .04 });

// ================================================================ cousins
// Names that were taught on the thing beside them and so made it exactly: a bagel was an iced donut, a cello a violin, a
// stop sign a wooden signpost, a lobster a crab. Each is its own thing now, drawn here (often from its cousin's shapes).
// take() moves the names off the cousin; C() makes one from the cousin's shapes and materials, changed by o.shapes and
// o.materials. (New things go at the end: the item head numbers the things in order, and one taught before they were here
// makes them by name until the next training.)
const thingAt = key => THINGS.find(t => t.key === key);
const take = (key, names) => { const t = thingAt(key); if (!names.some(n => t.names.includes(n))) throw new Error(`gen-things: ${key} has none of ${names}`); t.names = t.names.filter(n => !names.includes(n)); return t; };
const C = (key, base, size, names, o = {}) => { const b = take(base, names); T(key, o.family || b.family, size, names, o.materials ? o.materials(b.materials) : b.materials, o.shapes ? o.shapes(b.shapes) : b.shapes, { view: b.view, blend: b.blend, res: b.res, tile: b.tile, ...o.t }); };
const swap = (list, at) => list.map((x, i) => at[i] || x);
// a shape moved by d (capsules and sweeps by their points)
const moved = (s, d) => { const add = p => p.map((v, i) => v + d[i]); return s.capsule ? { ...s, capsule: s.capsule.map(add) } : s.sweep ? { ...s, sweep: s.sweep.map(add) } : { ...s, at: add(s.at || [0, 0, 0]) }; };

// ---- food
take('donut', ['bagel']);
T('bagel', 'food', .11, ['bagel', 'bagels', 'sesame bagel'], [CRUST('#c8864a', '#8a4e22'), m('crust', '#f0dcae', { dark: '#c8a870', flour: 0 })], [
  tor(.27, .17, 0, .15, 0, 0, { scale: [1, .82, 1], seg: 48, tubSeg: 24 }),
  ...Array.from({ length: 46 }, (_, i) => { const a = i * 2.39996, b = -1.15 + 2.3 * ((i * .7549 + .3) % 1), r = .27 + .17 * Math.sin(b), y = .15 + .17 * .82 * Math.cos(b);
    return ball(.016, Math.cos(a) * r, y + .004, Math.sin(a) * r, 1, { scale: [1.7, .55, 1], rot: [0, -a, 0], seg: 6 }); })]);
take('ketchup bottle', ['mustard', 'mustard bottle']);
T('mustard bottle', 'food', .2, ['mustard', 'mustard bottle', 'mustard bottles', 'yellow mustard'], [m('plastic', '#e8b818', { gloss: .8 }), m('plastic', '#f4f0e6'), m('plastic', '#c8241a', { gloss: .7 })], (() => {
  const k = thingAt('ketchup bottle').shapes;
  return [k[0], { ...k[1], slot: 2 }, { ...k[2], slot: 2 }, k[3], ...tube(Array.from({ length: 9 }, (_, i) => [-.16 + i * .04, .42 + (i % 2 ? .05 : -.05), .29]), .016, 0)];
})());
take('hot dog', ['corn dog']);
T('corn dog', 'food', .24, ['corn dog', 'corn dogs', 'corndog', 'battered sausage'], [CRUST('#d89a40', '#9a5a1e'), m('wood', '#e8c890'), m('plastic', '#f0c020', { gloss: .7 })], [
  S(cap([0, .42, 0], [0, .9, 0], .12, 0)), S(ball(.12, 0, .86, 0, 0, { scale: [1, .9, 1] })), cyl(.018, .5, 0, .25, 0, 1, { seg: 10 }),
  ...tube(Array.from({ length: 9 }, (_, i) => { const a = i * .9; return [Math.sin(a) * .12, .48 + i * .05, Math.cos(a) * .12]; }), .016, 2, true)], { blend: .02 });
take('mango', ['papaya']);
T('papaya', 'food', .2, ['papaya', 'papayas', 'pawpaw', 'paw paw'], [m('peel', '#f0b23a', { second: '#7a9a3a', speck: '#f4d070', streaks: .8, specks: .2, gloss: .45 }), STALK('#6a5a2a')], [
  lathe(smooth([[0, 0], [.12, .02], [.24, .1], [.3, .26], [.3, .46], [.26, .64], [.18, .8], [.1, .9], [.04, .94], [0, .94]]), 0, { seg: 48, ribs: 5, rib: .02 }), cylT(.03, .04, .06, 0, .96, 0, 1, { seg: 10 })]);
for (const [key, names, size, peel, shape] of [
  ['plum', ['plum', 'plums', 'damson', 'greengage'], .055, m('peel', '#4a1c46', { second: '#7a3a6a', speck: '#b8a0c8', streaks: .45, specks: .15, gloss: .3 }), [.92, 1.06, .9]],
  ['apricot', ['apricot', 'apricots'], .05, m('peel', '#f0a03a', { second: '#e06a2a', speck: '#f4c880', streaks: .5, specks: .15, gloss: .15 }), [1, .96, .94]],
  ['nectarine', ['nectarine', 'nectarines'], .07, m('peel', '#d03a2a', { second: '#f0b03a', speck: '#f4d080', streaks: .7, specks: .1, gloss: .65 }), [1, 1, 1]]])
  C(key, 'peach', size, names, { materials: ms => swap(ms, { 0: peel }), shapes: s => s.map((x, i) => i === 0 ? { ...x, scale: shape } : x) });
take('peanut', ['pistachio']);
T('pistachio', 'food', .025, ['pistachio', 'pistachios', 'pistachio nut'], [m('peel', '#e2cca2', { second: '#c8a878', speck: '#a8885a', streaks: .5, specks: .4, gloss: .1 }), m('peel', '#8aa840', { second: '#7a3a5a', speck: '#c8d070', streaks: .6, specks: .1, gloss: .2 })], [
  sball(.3, 0, .3, 0, 0, { scale: [1.45, 1, 1] }), S(box(.7, .2, .11, 0, .6, 0, 0, { cut: true, round: .03 })), S(box(.3, .3, .1, .3, .5, 0, 0, { cut: true, round: .03, rot: [0, 0, -.6] })),
  sball(.27, 0, .31, 0, 1, { scale: [1.38, 1, .9] }), sball(.12, -.1, .52, 0, 1, { scale: [2, .6, .8] })], { blend: .015 });

// ---- kitchen and home
take('fork', ['knife and fork']);
T('knife and fork', 'kitchen', .22, ['knife and fork', 'knife fork', 'cutlery set', 'knives and forks'], [m('brushed', '#c8ced6'), m('brushed', '#b0b6be')], [
  ...thingAt('fork').shapes.map(s => moved(s, [0, 0, -.13])),
  cap([-.47, .1, .13], [-.06, .065, .13], .032, 1, { scale: [1, .7, 1] }), ext([[-.08, -.028], [.36, -.03], [.44, -.006], [.42, .014], [.3, .03], [-.08, .028]], .012, 0, .062, .13, 0, { rot: [-PI / 2, 0, 0], bevel: .003 })]);
take('milk churn', ['butter churn']);
T('butter churn', 'kitchen', .9, ['butter churn', 'butter churns', 'wooden churn'], [m('wood', '#a87a4a'), m('gunmetal', '#4a4c50'), m('wood', '#d8b888')], [
  lathe(smooth([[0, 0], [.2, 0], [.21, .02], [.19, .4], [.15, .74], [.155, .76], [0, .76]], 2), 0, { seg: 32, ribs: 14, rib: .006 }), ...[.06, .38, .68].map((y, i) => tor([.205, .19, .157][i], .012, 0, y, 0, 1, { tubSeg: 36, seg: 6 })),
  lathe([[0, .76], [.17, .76], [.17, .79], [.06, .81], [0, .81]], 0, { seg: 28 }), cyl(.018, .42, 0, 1, 0, 2, { seg: 12 }), ball(.035, 0, 1.22, 0, 2, { scale: [1, .8, 1] }), ...[-1, 1].map(s => box(.03, .06, .02, s * .22, .5, 0, 1, { round: .005 }))]);
take('window', ['porthole']);
T('porthole', 'places', .5, ['porthole', 'portholes', 'ship window', 'round ship window'], [m('brushed', '#c8a040'), GLASS('#8ab8d0', .45), m('brushed', '#a8803a'), m('paint', '#2a3a4a')], [
  cyl(.5, .02, 0, .5, -.02, 3, { rot: [PI / 2, 0, 0], seg: 48 }), tor(.4, .07, 0, .5, .03, 0, { rot: [PI / 2, 0, 0], seg: 12, tubSeg: 56 }), tor(.33, .025, 0, .5, .075, 2, { rot: [PI / 2, 0, 0], seg: 8, tubSeg: 48 }),
  cyl(.34, .012, 0, .5, .06, 1, { rot: [PI / 2, 0, 0], seg: 48 }), ...ring(10, a => ball(.03, Math.cos(a) * .4, .5 + Math.sin(a) * .4, .1, 2, { seg: 10, scale: [1, 1, .6] })),
  box(.1, .12, .06, -.46, .5, .05, 2, { round: .02 }), cyl(.025, .14, -.5, .5, .05, 2, { seg: 12 }), box(.08, .06, .06, .47, .5, .07, 2, { round: .015 }), cap([.5, .5, .1], [.6, .5, .1], .022, 2)]);
take('chalkboard', ['cork board', 'notice board', 'pin board']);
T('cork board', 'tools', 1.2, ['cork board', 'cork boards', 'corkboard', 'notice board', 'noticeboard', 'pin board', 'pinboard', 'bulletin board'], [m('cardboard', '#b8875a'), m('wood', '#8a5a32'), m('plastic', '#f8f8f4'), m('plastic', '#d82a2a', { gloss: .8 }), m('paint', '#f4e070'), m('plastic', '#2a7ad8', { gloss: .8 })], [
  ...thingAt('chalkboard').shapes.slice(0, 5),
  ...[[-.3, .78, .22, .26, .06, 2, 3], [.02, .84, .2, .14, -.08, 4, 5], [.3, .76, .24, .3, .04, 2, 3], [-.12, .5, .26, .18, -.03, 4, 3], [.22, .48, .18, .16, .1, 2, 5]].flatMap(([x, y, w, h, r, s, pin]) => [
    box(w, h, .004, x, y, .018, s, { round: 0, rot: [0, 0, r] }), cyl(.012, .012, x - Math.sin(r) * h * .4, y + Math.cos(r) * h * .4, .026, pin, { rot: [PI / 2, 0, 0], seg: 10 }),
    ...[0, 1, 2].map(i => box(w * .7, .006, .002, x + Math.sin(r) * (i * .04 - .02), y - Math.cos(r) * (i * .04 - .02), .021, 1, { round: 0, rot: [0, 0, r] }))])]);
take('compass', ['pocket watch']);
T('pocket watch', 'treasure', .06, ['pocket watch', 'pocket watches', 'fob watch'], [m('brushed', '#d8b050'), m('plastic', '#f8f6f0'), m('plastic', '#1a1a1c'), m('brushed', '#c8a040')], (() => {
  const w = thingAt('stopwatch').shapes;
  return [...w.filter((_, i) => i !== 5).map(s => s.slot === 3 ? { ...s, slot: 2 } : s), box(.016, .2, .008, -.06, .5, .094, 2, { rot: [0, 0, 1], round: 0 }),
    ...Array.from({ length: 19 }, (_, i) => { const t = i / 18, x = .06 + t * .5, y = 1.12 - Math.sin(t * PI * .62) * 1.02; return tor(.026, .007, x, y, -.02, 3, { rot: [PI / 2, i % 2 ? PI / 2 : 0, 0], seg: 6, tubSeg: 12 }); })];
})());
take('record player', ['vinyl record', 'record', 'records']);
T('vinyl record', 'music', .3, ['vinyl record', 'vinyl records', 'record', 'records', 'lp', 'gramophone record'], [m('plastic', '#141416', { gloss: .95 }), m('plastic', '#2a2a2e', { gloss: .6 }), m('paint', '#c8242a'), m('paint', '#f4f2ea')], [
  cyl(.5, .014, 0, .5, 0, 0, { rot: [PI / 2, 0, 0], seg: 72 }), ...[.2, .26, .32, .38, .44].map(r => tor(r, .002, 0, .5, .008, 1, { rot: [PI / 2, 0, 0], seg: 4, tubSeg: 64 })),
  cyl(.15, .018, 0, .5, 0, 2, { rot: [PI / 2, 0, 0], seg: 40 }), box(.12, .015, .004, 0, .56, .01, 3, { round: 0 }), box(.08, .01, .004, 0, .44, .01, 3, { round: 0 }), cyl(.012, .022, 0, .5, 0, 1, { rot: [PI / 2, 0, 0], seg: 12 })]);

// ---- music
C('cello', 'violin', 1.25, ['cello', 'cellos', 'violoncello'], { shapes: s => [...s.filter((_, i) => i !== 17), cap([0, .02, .02], [0, -.16, .02], .008, 3), ball(.012, 0, -.165, .02, 3)] });
C('double bass', 'violin', 1.85, ['double bass', 'double basses', 'upright bass', 'contrabass', 'string bass'], { materials: ms => swap(ms, { 0: m('wood', '#6a3214', { gloss: .6 }) }),
  shapes: s => [...s.filter((_, i) => i !== 17).map(x => x.slot === 0 && x.extrude ? { ...x, scale: [1.08, 1, 1.25] } : x), cap([0, .02, .02], [0, -.12, .02], .01, 3), ball(.014, 0, -.125, .02, 3)] });
take('flute', ['clarinet', 'oboe']);
T('clarinet', 'music', .66, ['clarinet', 'clarinets', 'oboe', 'oboes', 'bass clarinet', 'cor anglais'], [m('wood', '#1c1816', { gloss: .7 }), m('brushed', '#d8dce0'), m('wood', '#d8c088')], [
  lathe([[0, 0], [.085, 0], [.08, .015], [.06, .06], [.045, .12], [.034, .2], [.032, .24], [.03, .86], [.026, .9], [.02, .96], [.014, .98], [0, .98]], 0, { seg: 28 }),
  ...[.24, .45, .62, .86].map(y => tor(.034, .006, 0, y, 0, 1, { tubSeg: 24, seg: 6 })), tor(.084, .006, 0, .005, 0, 1, { tubSeg: 36, seg: 6 }),
  ...[.3, .36, .42, .52, .58, .7, .76].map(y => tor(.01, .003, 0, y, .03, 1, { rot: [PI / 2, 0, 0], seg: 4, tubSeg: 12 })), ...[[.28, .44], [.5, .6], [.68, .8]].map(([a, b]) => cap([.016, a, .028], [.016, b, .028], .003, 1)),
  ...[.33, .55].map(y => box(.016, .03, .01, -.02, y, .025, 1, { round: .003 })), box(.022, .07, .006, 0, .96, .016, 2, { round: .002, rot: [.12, 0, 0] }), cyl(.02, .02, 0, .93, 0, 1, { seg: 16 })]);
take('guitar', ['banjo']);
T('banjo', 'music', .95, ['banjo', 'banjos'], [m('wood', '#7a4a26', { gloss: .6 }), m('wood', '#a87040'), m('plastic', '#f4eee0'), m('brushed', '#d8dce0'), m('wood', '#2a1a10')], [
  cyl(.21, .07, 0, .21, 0, 1, { rot: [PI / 2, 0, 0], seg: 48 }), cyl(.195, .006, 0, .21, .037, 2, { rot: [PI / 2, 0, 0], seg: 48 }), tor(.2, .008, 0, .21, .04, 3, { rot: [PI / 2, 0, 0], seg: 6, tubSeg: 48 }),
  ...ring(18, a => box(.012, .05, .012, Math.cos(a) * .215, .21 + Math.sin(a) * .215, .01, 3, { round: .003, rot: [0, 0, a + PI / 2] })),
  box(.05, .74, .03, 0, .62, .02, 0, { round: .01 }), box(.054, .62, .008, 0, .68, .038, 4, { round: 0 }), ...Array.from({ length: 14 }, (_, i) => box(.054, .003, .004, 0, .98 - .55 * (1 - Math.pow(.93, i + 1)) / (1 - Math.pow(.93, 14)), .043, 3, { round: 0 })),
  box(.08, .13, .024, 0, 1.04, .02, 0, { rot: [-.2, 0, 0], round: .012 }), ...[-1, 1].flatMap(s => [0, 1].map(i => cyl(.008, .04, s * .055, 1.0 + i * .06, .02, 3, { rot: [0, 0, PI / 2], seg: 8 }))), cyl(.008, .04, .045, .7, .02, 3, { rot: [0, 0, PI / 2], seg: 8 }),
  box(.07, .012, .012, 0, .14, .045, 1, { round: .002 }), ext([[-.03, 0], [.03, 0], [.015, .1], [-.015, .1]], .008, 0, -.01, .042, 3, { bevel: .002 }),
  ...Array.from({ length: 5 }, (_, i) => box(.0022, i === 4 ? .66 : .9, .0022, -.016 + i * .008, i === 4 ? .38 : .5, .048, 3, { round: 0 }))]);

// ---- places and odds and ends
take('signpost', ['stop sign']);
T('stop sign', 'places', 2.2, ['stop sign', 'stop signs', 'stop sign post'], [m('galvanised', '#b8bec6'), m('paint', '#c8141e', { gloss: .6 }), m('paint', '#f8f6f0'), m('concrete', '#9a9890')], (() => {
  const oct = r => Array.from({ length: 8 }, (_, i) => { const a = PI / 8 + i * PI / 4; return [Math.cos(a) * r, Math.sin(a) * r]; });
  const L = [[[0, 1, 1, .2], [0, .4, .2, .6], [0, .4, 1, .2], [.8, 0, .2, .6], [0, -.2, 1, .2]], [[0, 1, 1, .2], [.4, -.2, .2, 1.4]], [[0, 1, 1, .2], [0, -.2, 1, .2], [0, -.2, .2, 1.4], [.8, -.2, .2, 1.4]], [[0, -.2, .2, 1.4], [0, 1, 1, .2], [0, .4, 1, .2], [.8, .4, .2, .8]]];
  return [cyl(.022, .76, 0, .38, -.03, 0, { seg: 14 }), cylT(.06, .07, .05, 0, .025, -.03, 3, { seg: 16 }), ext(oct(.27), .012, 0, .92, -.01, 2, { bevel: .002 }), ext(oct(.245), .02, 0, .92, 0, 1, { bevel: .004 }),
    ...[-1, 1].map(s => cyl(.012, .02, 0, .92 + s * .2, .012, 0, { rot: [PI / 2, 0, 0], seg: 8 })), box(.06, .05, .03, 0, .92, -.035, 0, { round: .005 }),
    ...L.flatMap((strokes, k) => strokes.map(([x, y, w, h]) => box(w * .07, h * .07, .006, -.165 + k * .105 + (x + w / 2) * .07, .9 + (y + h / 2) * .07, .012, 2, { round: 0 })))];
})());
take('tent', ['teepee', 'tipi', 'wigwam']);
T('teepee', 'places', 3, ['teepee', 'teepees', 'tipi', 'tipis', 'wigwam', 'wigwams', 'tepee'], [m('leather', '#dcc092'), m('wood', '#8a5a32'), m('paint', '#b83a2a'), m('fabric', '#3a2a1e'), m('paint', '#2a5a8a')], [
  lathe([[0, 0], [.5, 0], [.075, .82], [0, .82]], 0, { seg: 28 }), ...ring(9, a => cap([Math.cos(a) * .46, 0, Math.sin(a) * .46], [-Math.cos(a) * .12, 1.06, -Math.sin(a) * .12], .012, 1)),
  ext([[-.13, 0], [.13, 0], [.07, .3], [-.07, .3]], .012, 0, .005, .5, 3, { rot: [-.49, 0, 0], bevel: 0 }), ...[[.1, .435, 2], [.16, .405, 4], [.52, .23, 2]].map(([y, r, s]) => tor(r + .006, .014, 0, y, 0, s, { scale: [1, .7, 1], seg: 6, tubSeg: 48 })),
  ...[-1, 1].map(s => blade([[s * .03, .7, .05], [s * .09, .84, .06], [s * .12, .98, .04]], .07, 0, { normal: [0, 0, 1], thin: .1 }))]);
take('flag', ['pennant']);
T('pennant', 'places', 2.2, ['pennant', 'pennants', 'triangle flag', 'triangular flag', 'pennon'], [m('fabric', '#c8243a'), m('brushed', '#c8ced6'), m('brushed', '#e2b84b'), m('fabric', '#f4f2ea')], (() => {
  const f = thingAt('flag').shapes, pts = Array.from({ length: 9 }, (_, i) => { const t = i / 8; return [.012 + t * .6, .83, Math.sin(t * 5) * .03 * t]; });
  return [f[0], f[1], sweep(pts, pts.map((_, i) => .15 * (1 - i / 8.6)), 0, { flat: [1, .04], sides: 12, smooth: 3, normal: [0, 0, 1] }), box(.035, .3, .014, .03, .83, 0, 3, { round: .003 }), f[3], f[4]];
})());
take('glider', ['hang glider']);
T('hang glider', 'places', 10, ['hang glider', 'hang gliders', 'hang-glider', 'hang gliding'], [m('fabric', '#d8283a'), m('fabric', '#f2c43a'), m('brushed', '#c8ced6'), m('fabric', '#2a4a8a'), m('plastic', '#f4f2ee', { gloss: .7 })], [
  ext([[.52, 0], [-.36, -.75], [-.44, -.7], [-.4, 0], [-.44, .7], [-.36, .75]], .008, 0, .72, 0, 0, { rot: [-PI / 2, 0, 0], bevel: .002 }), ext([[.3, 0], [-.2, -.4], [-.24, -.36], [-.22, 0], [-.24, .36], [-.2, .4]], .004, 0, .727, 0, 1, { rot: [-PI / 2, 0, 0], bevel: 0 }),
  cap([.52, .725, 0], [-.42, .725, 0], .01, 2), ...[-1, 1].flatMap(s => [cap([.52, .725, 0], [-.36, .725, s * .75], .009, 2), cap([.08, .725, 0], [-.1, .725, s * .45], .007, 2)]),
  ...[-1, 1].map(s => cap([.02, .72, 0], [.14, .28, s * .26], .008, 2)), cap([.14, .28, -.26], [.14, .28, .26], .009, 2), cap([0, .73, 0], [0, .9, 0], .007, 2), ...[-1, 1].map(s => cap([0, .9, 0], [-.36, .725, s * .75], .002, 2)),
  cap([-.02, .72, 0], [-.08, .44, 0], .005, 3), S(cap([-.36, .42, 0], [-.02, .4, 0], .055, 3)), S(ball(.045, .04, .43, 0, 4)), ...[-1, 1].map(s => cap([.02, .41, s * .04], [.13, .3, s * .1], .012, 3))], { blend: .01 });
C('motorhome', 'caravan', 7, ['motorhome', 'motorhomes', 'motor home', 'rv', 'camper van', 'campervan', 'camper'], { shapes: s => [
  ...s.filter((_, i) => ![11, 12, 23, 24, 29, 30, 32, 33, 34, 35, 36, 37, 38].includes(i)).map((x, i) => [20, 21, 22, 26, 27, 28].includes(s.indexOf(x)) ? moved(x, [-.18, 0, 0]) : x),
  ...[20, 21, 22, 26, 27, 28].map(i => ({ ...moved(s[i], [.48, 0, 0]), ...(s[i].part ? { part: s[i].part + 'f' } : {}) })),
  ext([[.42, .12], [.6, .12], [.62, .14], [.63, .24], [.56, .27], [.5, .37], [.44, .4], [.42, .4]], .34, 0, 0, 0, 0, { bevel: .01 }), ext([[.585, .265], [.53, .345], [.51, .345], [.51, .26]], .3, 0, 0, 0, 2, { bevel: 0 }),
  ...[-1, 1].flatMap(s => [ext([[.44, .25], [.53, .25], [.48, .34], [.44, .34]], .006, 0, 0, s * .171, 2, { bevel: 0 }), box(.03, .025, .01, .62, .2, s * .12, 6, { round: .005 })]), box(.012, .05, .26, .632, .17, 0, 7, { round: .005 })] });
C('hearse', 'limousine', 5.8, ['hearse', 'hearses'], { materials: ms => [...ms, m('fabric', '#9a9aa2')], shapes: s => [
  ...s.filter((_, i) => ![4, 5, 6, 7, 8, 9, 11].includes(i)), box(.3, .075, .215, .12, .17, 0, 0, { round: .02 }), box(.26, .048, .218, .12, .176, 0, 2, { round: .01 }),
  box(.5, .125, .215, -.24, .19, 0, 0, { round: .015 }), box(.36, .072, .218, -.2, .2, 0, 6, { round: .005 }), box(.01, .085, .18, -.493, .2, 0, 6, { round: 0 }),
  ...[-1, 1].map(s => sweep([[-.4, .25, s * .109], [-.44, .23, s * .109], [-.42, .19, s * .109], [-.46, .16, s * .109]], .006, 3, { sides: 6, smooth: 3 }))] });
take('carriage', ['pumpkin carriage']);
T('pumpkin carriage', 'places', 4, ['pumpkin carriage', 'pumpkin carriages', 'fairy tale carriage', 'fairytale carriage', 'cinderella carriage'], [m('peel', '#e8761c', { second: '#f0a040', speck: '#c86010', streaks: .5, specks: .15, gloss: .4 }), m('brushed', '#e2b84b'), m('peel', '#4a7a2a', { second: '#2a5a1a', speck: '#8ab858', streaks: .5, specks: .05, gloss: .3 }), m('plastic', '#2a3440', { gloss: 1 }), m('leather', '#5a3a22')], (() => {
  const c = thingAt('carriage').shapes, wheels = c.filter((x, i) => x.part || i === 63 || i === 64 || i >= 65);
  return [lathe(smooth([[0, .12], [.2, .02], [.38, .04], [.48, .16], [.52, .34], [.48, .52], [.36, .64], [.18, .68], [.08, .62], [0, .6]]), 0, { seg: 64, ribs: 10, rib: .1, scale: [.58, .78, .4], at: [0, .25, 0] }),
    ...wheels, sweep([[0, .7, 0], [.01, .8, 0], [.06, .86, .02], [.1, .84, .04]], [.035, .03, .025, .02], 2, { faces: 6, face: .4 }),
    blade([[0, .76, 0], [-.08, .8, .03], [-.17, .78, .04]], .06, 2, { normal: [0, 1, .3] }), ext(around(24, () => .085, 0, 0).map(([x, y]) => [x, y * 1.3]), .02, 0, .53, .2, 3, { bevel: .004 }), tor(.088, .01, 0, .53, .205, 1, { scale: [1, 1, 1.3], rot: [PI / 2, 0, 0], seg: 6, tubSeg: 32 }),
    ...[-1, 1].map(s => sweep([[s * .1, .29, .19], [s * .2, .3, .18], [s * .27, .36, .1], [s * .3, .44, 0]], .012, 1, { sides: 6, smooth: 3 }))];
})());
take('doghouse', ['birdhouse', 'bird house']);
take('doghouse', ['hutch']); thingAt('chicken coop').names.push('hutch', 'hutches');
T('birdhouse', 'places', .5, ['birdhouse', 'birdhouses', 'bird house', 'bird houses', 'nesting box', 'nest box', 'bird box'], [m('planks', '#c8945a'), m('wood', '#6a4a2a'), m('paint', '#3a7a4a'), m('paint', '#1a1a1c'), m('wood', '#e8d8b8')], [
  box(.06, .62, .06, 0, .31, -.05, 1, { round: .005 }), box(.34, .34, .3, 0, .78, 0, 0, { round: .008 }), ext([[-.17, 0], [.17, 0], [0, .15]], .3, 0, .95, 0, 0, { bevel: 0 }),
  ...[-1, 1].map(s => box(.26, .018, .38, s * .095, 1.035, 0, 2, { round: .004, rot: [0, 0, -s * .72] })), box(.03, .03, .4, 0, 1.11, 0, 2, { round: .008 }),
  cyl(.05, .02, 0, .86, .145, 3, { rot: [PI / 2, 0, 0], seg: 20 }), cyl(.008, .07, 0, .77, .17, 4, { rot: [PI / 2, 0, 0], seg: 8 }), box(.2, .04, .2, 0, .61, -.02, 1, { round: .006 })]);

// ---- tools, clothes, toys, nature, animals
C('charging point', 'petrol pump', 1.6, ['charging point', 'charging points', 'ev charger', 'charging station', 'car charger', 'electric car charger'], { materials: ms => swap(ms, { 0: m('paint', '#2a9a5a', { gloss: .7 }) }),
  shapes: s => [...s.filter((_, i) => ![5, 6, 7, 18, 19, 20, 21].includes(i)), ext([[.02, .05], [-.03, -.005], [0, -.005], [-.02, -.05], [.03, .005], [0, .005]], .006, 0, .88, .168, 0, { bevel: .001 }),
    box(.2, .1, .006, 0, .72, .161, 2, { round: 0 }), box(.12, .015, .004, 0, .74, .165, 1, { round: 0 })] });
take('grass', ['lawn']);
T('lawn', 'nature', 2, ['lawn', 'lawns', 'turf', 'patch of grass', 'grass patch', 'patch of lawn'], [m('peel', '#4a9a3a', { second: '#3a7a2a', streaks: .6, specks: 0, gloss: .3 }), m('peel', '#6ab84a', { second: '#4a9a3a', streaks: .6, specks: 0, gloss: .3 }), m('dirt', '#5a4030')], [
  box(1, .05, 1, 0, .025, 0, 2, { round: .01 }), box(1, .025, 1, 0, .06, 0, 0, { round: .008 }),
  ...Array.from({ length: 260 }, (_, i) => { const x = ((i * .618034) % 1 - .5) * .96, z = ((i * .7549 + .13) % 1 - .5) * .96, h = .07 + ((i * 7) % 5) * .012; return cone(.012, h, x, .07, z, i % 3 ? 0 : 1, { seg: 3, rot: [Math.sin(i) * .25, i, Math.cos(i * 1.3) * .25] }); })], { view: 'top' });
take('garden fork', ['hoe', 'hoes', 'garden hoe']);
T('hoe', 'tools', 1.5, ['hoe', 'hoes', 'garden hoe', 'dutch hoe', 'draw hoe'], [m('wood', '#c8925a'), m('gunmetal', '#4a4e54')], [
  cyl(.02, 1, 0, .55, 0, 0, { seg: 12 }), cyl(.028, .07, 0, .08, 0, 1, { seg: 12 }), cap([0, .05, 0], [0, .0, .05], .012, 1), cap([0, 0, .05], [0, .01, .1], .012, 1), box(.24, .09, .012, 0, .02, .1, 1, { round: .004, rot: [-.25, 0, 0] })]);
C('kilt', 'skirt', .7, ['kilt', 'kilts', 'tartan skirt'], { materials: () => [m('stripes', '#1e5a3a', { stripe: '#22285a', under: '#1e5a3a', count: 5, angle: 2, ratio: .35, wear: 0 }), m('leather', '#3a2618'), m('fabric', '#a8242a'), m('brushed', '#c8ced6'), m('leather', '#6a4a2a')],
  shapes: s => [...s.map((x, i) => i >= 2 && i % 3 === 0 ? { ...x, slot: 2 } : x), box(.05, .04, .02, 0, .58, .2, 3, { round: .005 }), cap([.14, .26, .27], [.2, .14, .32], .008, 3), ball(.014, .2, .14, .32, 3),
    S(box(.16, .18, .06, 0, .42, .24, 4, { round: .05 })), ...[-.04, 0, .04].map(x => cap([x, .36, .27], [x, .26, .27], .012, 3))] });
take('playing card', ['deck of cards', 'card deck']);
T('deck of cards', 'toys', .09, ['deck of cards', 'card deck', 'pack of cards', 'deck of playing cards'], [m('cardboard', '#f6f4ee'), m('paint', '#c8242a'), m('paint', '#1a1a1c'), m('paint', '#2a4a9a')], [
  ...Array.from({ length: 9 }, (_, i) => box(.62, .018, .88, Math.sin(i * 2.1) * .006, .009 + i * .018, Math.cos(i * 1.7) * .006, i === 8 ? 0 : i % 3 === 1 ? 3 : 0, { round: .004, rot: [0, Math.sin(i * 1.3) * .015, 0] })),
  ext([[0, -.12], [.13, .04], [.07, .12], [0, .08], [-.07, .12], [-.13, .04]], .004, 0, .165, 0, 1, { rot: [-PI / 2, 0, 0], bevel: .001 }),
  ...[[-.22, -.34], [.22, .34]].map(([x, z]) => ext([[0, -.04], [.04, .01], [.022, .04], [0, .025], [-.022, .04], [-.04, .01]], .004, x, .165, z, 1, { rot: [-PI / 2, 0, 0], bevel: .001 })),
  box(.62, .004, .88, .16, .14, -.1, 3, { round: .002, rot: [0, .5, 0] })], { view: 'top' });
take('crystal ball', ['marble']);
T('marble', 'toys', .016, ['marble', 'marbles', 'glass marble', 'cats eye marble'], [GLASS('#c8e8ff', .3), m('crystal', '#2a7ad8', { glow: .2 }), m('crystal', '#f2a020', { glow: .2 })], (() => {
  const b = thingAt('crystal ball').shapes;
  return [{ ...b[0], seg: 32 }, { ...b[1], slot: 1 }, { ...b[2], slot: 2 }];
})());
take('rose', ['tulip']);
T('tulip', 'nature', .35, ['tulip', 'tulips'], [m('fabric', '#e8303a'), LEAF('#4a7a3a'), m('fabric', '#c8202a'), m('fabric', '#f2c43a')], [
  sweep([[0, 0, 0], [.01, .35, 0], [0, .6, .01], [0, .78, 0]], .012, 1, { sides: 8, smooth: 3 }), ball(.045, 0, .85, 0, 3, { scale: [1, 1.2, 1], seg: 16 }),
  ...calyx(3, .022, .77, .03, .085, .17, 0, { thin: .28 }), ...calyx(3, .014, .78, .028, .08, .16, 2, { thin: .28, turn: PI / 3 }),
  blade([[0, .02, 0], [.05, .2, .02], [.09, .44, .03]], .075, 1, { normal: [1, 0, .4] }), blade([[0, .02, 0], [-.05, .16, -.01], [-.08, .36, -.02]], .065, 1, { normal: [-1, 0, .4] })]);
take('totem pole', ['tiki']);
T('tiki', 'places', 1.4, ['tiki', 'tikis', 'tiki statue', 'tiki head', 'tiki totem'], [m('wood', '#8a5a32'), m('paint', '#c8243a'), m('paint', '#2a6ab8'), m('paint', '#f2c43a'), m('paint', '#1a1a1c'), m('paint', '#f4f2ee'), m('thatch', '#d8b860')], (() => {
  const t = thingAt('totem pole').shapes;
  return [cyl(.13, .3, 0, .15, 0, 0, { seg: 28 }), t[1], t[2], ...t.slice(4, 17), cylT(.11, .135, .05, 0, .325, 0, 0, { seg: 28 }),
    ...ring(11, (a, i) => blade([[Math.cos(a) * .08, .34, Math.sin(a) * .08], [Math.cos(a) * .12, .42, Math.sin(a) * .12], [Math.cos(a) * .16, .5 + (i % 2) * .03, Math.sin(a) * .16]], .05, 6, { normal: [Math.cos(a), 0, Math.sin(a)], thin: .2 }))];
})());
take('crab', ['lobster', 'crayfish', 'shrimp', 'prawn']);
T('lobster', 'animals', .45, ['lobster', 'lobsters', 'crayfish', 'crawfish', 'langoustine'], [m('plastic', '#c0301e', { gloss: .6 }), m('plastic', '#1a1a1c', { gloss: .9 }), m('plastic', '#e8a080')], [
  sball(.15, .16, .2, 0, 0, { scale: [1.7, .85, .95] }), sball(.12, .16, .15, 0, 2, { scale: [1.6, .5, .85] }), S(cone(.05, .15, .44, .22, 0, 0, { rot: [0, 0, -PI / 2] })),
  ...Array.from({ length: 6 }, (_, i) => sball(.12 - i * .013, -.12 - i * .075, .19 - i * .012, 0, 0, { scale: [.75, .72, 1] })),
  ...[-1, 0, 1].map(k => sball(.07, -.6, .13, k * .065, 0, { scale: [1.2, .22, .55], rot: [0, k * .5, 0] })),
  ...[-1, 1].flatMap(s => [scap([.34, .18, s * .08], [.46, .18, s * .2], .035), scap([.46, .18, s * .2], [.6, .2, s * .22], .03), sball(.07, .72, .21, s * .22, 0, { scale: [1.7, .7, .9] }),
    S(cone(.035, .15, .84, .24, s * .23, 0, { rot: [0, 0, -PI / 2 - .1] })), S(cone(.028, .12, .84, .18, s * .2, 0, { rot: [0, 0, -PI / 2 + .15] })),
    ...[0, 1, 2, 3].flatMap(i => { const x = .26 - i * .085, b = [x, .14, s * .07], k = [x + .02, .1, s * .17], f = [x + .05, 0, s * .23]; return [cap(b, k, .013), cap(k, f, .01)]; }),
    sweep([[.44, .26, s * .03], [.62, .34, s * .1], [.86, .36, s * .18], [1.06, .3, s * .26]], .006, 0, { sides: 5, smooth: 3 }), cap([.42, .26, s * .05], [.5, .29, s * .07], .012), ball(.022, .43, .3, s * .055, 1, { seg: 10 })])], { blend: .03 });
T('shrimp', 'animals', .1, ['shrimp', 'shrimps', 'prawn', 'prawns', 'king prawn'], [m('plastic', '#f08a6a', { gloss: .7 }), m('plastic', '#1a1a1c', { gloss: .9 }), m('plastic', '#f8c8b0')], [
  ...[[.34, .3, .12], [.22, .4, .13], [.08, .45, .125], [-.06, .43, .115], [-.18, .37, .1], [-.27, .27, .085], [-.3, .16, .07], [-.26, .07, .055]].map(([x, y, r]) => sball(r, x, y, 0, 0, { scale: [1, 1, .85] })),
  ...[-1, 0, 1].map(k => sball(.06, -.18, .03, k * .05, 0, { scale: [1.3, .25, .6], rot: [0, k * .5, 0] })), S(cone(.03, .16, .5, .33, 0, 0, { rot: [0, 0, -PI / 2 - .3] })),
  ...[-1, 1].flatMap(s => [ball(.025, .42, .36, s * .06, 1, { seg: 10 }), sweep([[.44, .34, s * .03], [.66, .46, s * .08], [.86, .42, s * .14], [.98, .3, s * .18]], .005, 0, { sides: 5, smooth: 3 }),
    ...[.3, .18, .06, -.06, -.16].map((x, i) => cap([x, .4 - .12 - i * .01 - (i > 2 ? .04 : 0), s * .04], [x + .05, .14 - i * .02, s * .08], .01, 2))])], { blend: .02 });
C('puffin', 'penguin', .3, ['puffin', 'puffins', 'sea parrot'], { materials: ms => [...swap(ms, { 4: m('skin', '#f0f0ec') }), m('plastic', '#4a5a6a')],
  shapes: s => [...s.filter((_, i) => i !== 6).map((x, i) => [9, 10, 13, 14].includes(s.indexOf(x)) ? moved(x, [0, 0, .05]) : x), ball(.15, 0, .83, .135, 4, { scale: [1.1, .85, .5], seg: 24 }), ext([[0, -.08], [.2, -.035], [.17, .0], [0, .1]], .085, 0, .79, .2, 2, { rot: [0, -PI / 2, 0], bevel: .014 }), ext([[0, -.08], [.035, -.072], [.035, .088], [0, .1]], .092, 0, .79, .202, 5, { rot: [0, -PI / 2, 0], bevel: .012 }),
    ...[-1, 1].map(s2 => tor(.03, .007, s2 * .08, .865, .215, 2, { rot: [PI / 2, 0, 0], seg: 6, tubSeg: 16 }))] });
C('cannonball', 'bowling ball', .2, ['cannonball', 'cannon ball', 'cannonballs', 'cannon balls', 'shot put', 'iron ball'], { family: 'treasure', materials: () => [m('gunmetal', '#2a2c30')], shapes: s => [{ ...s[0], seg: 40 }, tor(.5, .006, 0, .5, 0, 0, { seg: 4, tubSeg: 48 })] });

// ---- pebbles: one rock made a handful of them
take('rock', ['pebble', 'pebbles']);
T('pebble', 'nature', .05, ['pebble', 'smooth stone', 'skimming stone'], [m('stone', '#9a958c')], [sball(.5, 0, .22, 0, 0, { scale: [1.3, .44, 1] })], { blend: .05 });
T('pebbles', 'nature', .4, ['pebbles', 'pile of pebbles', 'handful of pebbles', 'gravel'], [m('stone', '#9a958c'), m('stone', '#7a756c'), m('stone', '#b8b0a2')],
  Array.from({ length: 26 }, (_, i) => { const a = i * 2.39996, r = .46 * Math.sqrt((i + .5) / 26), k = .05 + ((i * 7) % 5) * .012; return ball(k, Math.cos(a) * r, k * .5 + (i < 5 ? .03 : 0), Math.sin(a) * r, i % 3, { scale: [1.3, .55, 1 + (i % 4) * .08], rot: [0, a, 0], seg: 14 }); }), { view: 'top' });
// ---- binoculars
take('telescope', ['binoculars']);
T('binoculars', 'home', .18, ['binoculars', 'pair of binoculars', 'field glasses', 'opera glasses'], [m('rubber', '#2a2c30'), m('gunmetal', '#3a3c40'), GLASS('#6a8aa8', .6), m('plastic', '#1a1a1c')], [
  ...[-1, 1].flatMap(s => [cyl(.15, .5, s * .19, .3, .04, 0, { rot: [PI / 2, 0, 0], seg: 32 }), tor(.15, .022, s * .19, .3, .29, 1, { rot: [PI / 2, 0, 0], seg: 6, tubSeg: 32 }), cyl(.13, .01, s * .19, .3, .285, 2, { rot: [PI / 2, 0, 0], seg: 32 }),
    ...[-.06, .14].map(z => tor(.152, .01, s * .19, .3, z, 1, { rot: [PI / 2, 0, 0], seg: 4, tubSeg: 32 })), cylT(.09, .12, .16, s * .17, .32, -.29, 1, { rot: [PI / 2, 0, 0], seg: 24 }), cyl(.095, .07, s * .17, .32, -.4, 3, { rot: [PI / 2, 0, 0], seg: 24 })]),
  box(.2, .09, .32, 0, .38, -.06, 1, { round: .025 }), cyl(.05, .13, 0, .47, -.1, 3, { rot: [0, 0, PI / 2], seg: 20 }), box(.06, .035, .1, 0, .43, -.3, 1, { round: .01 }), ...[-1, 1].map(s => tor(.025, .007, s * .32, .38, -.16, 1, { seg: 6, tubSeg: 12, rot: [0, 0, PI / 2] }))]);

// ---- parts to build with (a roof, a chimney, a propeller): things that go on other things, put together a part at a
// time (Reverie's Build together). A roof is a gable: two sloped boards of roof tiles meeting at a ridge along x, the
// slopes facing the front and the back, white gable ends, eaves a little over the walls under it
const PITCH = .62, HALF = .36, RISE = HALF * Math.tan(PITCH), SLOPE = HALF / Math.cos(PITCH) + .07;
T('roof', 'places', 1.2, ['roof', 'roofs', 'rooftop', 'gable roof', 'pitched roof', 'house roof', 'tiled roof', 'roof tiles'], [m('tiles', '#b5462e', { grout: '#7a2e1e' }), m('paint', '#f2ece0'), m('tiles', '#8a3424', { grout: '#5a2216' })], [
  ...[-1, 1].map(s => box(1.06, .035, SLOPE, 0, RISE / 2 + .02, s * (HALF / 2 + .02), 0, { round: .006, rot: [s * PITCH, 0, 0] })),
  ...[-1, 1].map(s => ext([[-HALF, 0], [HALF, 0], [0, RISE]], .03, s * .49, .01, 0, 1, { rot: [0, PI / 2, 0] })),
  cyl(.03, 1.08, 0, RISE + .03, 0, 2, { rot: [0, 0, PI / 2], seg: 14 })]);
T('chimney', 'places', .9, ['chimney', 'chimneys', 'brick chimney', 'chimney pot', 'chimney pots', 'chimney stack'], [m('brick', '#a8502a'), m('stone', '#b8b2a6'), m('paint', '#b8643a'), m('plastic', '#1a1414')], [
  box(.34, .78, .3, 0, .39, 0, 0, { round: .008 }), box(.4, .06, .36, 0, .81, 0, 1, { round: .01 }), box(.36, .04, .32, 0, .62, 0, 1, { round: .006 }),
  ...[-1, 1].flatMap(s => [cylT(.055, .065, .16, s * .08, .92, 0, 2, { seg: 18 }), cyl(.04, .01, s * .08, 1.0, 0, 3, { seg: 14 })])]);
T('propeller', 'tools', .8, ['propeller', 'propellers', 'plane propeller', 'boat propeller'], [m('paint', '#d8dde2'), m('paint', '#c8243a'), m('brushed', '#9aa0a8')], [
  cyl(.06, .1, 0, .5, -.05, 2, { rot: [PI / 2, 0, 0], seg: 20 }),
  ...part('blades', [...ring(3, a => ext([[0, .02], [.07, .1], [.06, .44], [0, .48], [-.05, .42], [-.06, .1]], .014, 0, .5, .02, 0, { rot: [0, 0, a] })), ball(.08, 0, .5, .05, 1, { scale: [1, 1, 1.4], seg: 18 })])]);

export { THINGS };
/** The things' keys, in the order the item head numbers them after the sculpts and builders. */
export const THING_KINDS = Object.freeze(THINGS.map(t => t.key));
const BY_KEY = new Map(THINGS.map(t => [t.key, t]));
export const thingOf = key => BY_KEY.get(key) || null;

/**
 * The spec for one of these things as gs.models.assemble builds it: a sculpt of its shapes, its materials (a colour or a
 * recipe named in o, on its first material), made `size` metres across (o.scale times that), standing on y = 0.
 */
export function thingSpec(key, o = {}) {
  const t = BY_KEY.get(key); if (!t) return null;
  const materials = materialsOf(key, t.family, t.materials.map(([r, p], i) => [i === 0 && o.recipe ? o.recipe : r, { ...p, ...(i === 0 && o.colour ? { colour: o.colour } : {}) }]), !!o.recipe);   // (fur, skin, wet eyes: gen-detail.js)
  return {
    domain: 'sculpt', kind: key, thing: key, family: t.family, anchor: 'bottom', targetSize: +(t.size * (o.scale || 1)).toFixed(4),
    materials, shapes: t.shapes, uvTile: t.tile ?? .25, simplify: .001, res: t.res || 64, ...(t.blend !== undefined ? { blend: t.blend } : { blend: .05 }),
    ...(o.wear ? { wear: o.wear } : {}), ...(o.seed !== undefined ? { seed: o.seed } : {}),
  };
}

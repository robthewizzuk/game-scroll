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

const THINGS = [];
/** One thing: key, family, metres across its longest side, the words for it, its materials (up to 4), its shapes. */
// (o.tile: the frame units a texture repeats in, .25 unless the thing's own pattern is finer: a coconut's fibres, a guitar's grain)
const T = (key, family, size, names, materials, shapes, o = {}) => THINGS.push({ key, family, size, names, materials, shapes, view: o.view || 'xy', blend: o.blend, res: o.res, tile: o.tile });

// ================================================================ fruit and vegetables
T('apple', 'food', .09, ['apple', 'apples', 'red apple', 'green apple'], [m('plastic', '#c3262d'), m('bark', '#4a3220'), m('fabric', '#3f8a35')], [
  sball(.42, 0, .42, 0, 0, { scale: [1, .92, 1] }), sball(.12, 0, .82, 0, 0, { cut: true }), cylT(.025, .035, .22, .02, .86, 0, 1, { rot: [0, 0, .25] }),
  ext([[0, 0], [.12, .06], [.2, 0], [.12, -.04]], .01, .06, .95, 0, 2)], { blend: .06 });
T('pear', 'food', .11, ['pear', 'pears'], [m('plastic', '#a9c14a'), m('bark', '#4a3220')], [
  lathe(smooth([[0, 0], [.3, .03], [.42, .2], [.38, .42], [.22, .62], [.17, .8], [.1, .9], [0, .92]])), cyl(.025, .16, .01, .98, 0, 1, { rot: [0, 0, .2] })]);
T('orange', 'food', .08, ['orange', 'oranges', 'tangerine', 'clementine', 'mandarin'], [m('plastic', '#f08a1c'), m('fabric', '#3f8a35')], [ball(.48, 0, .48, 0, 0, { seg: 28 }), cyl(.04, .06, 0, .97, 0, 1)]);
T('lemon', 'food', .09, ['lemon', 'lemons'], [m('plastic', '#f2d93a')], [ball(.32, 0, .32, 0, 0, { scale: [1.45, 1, 1], seg: 24 }), cone(.08, .12, .44, .32, 0, 0, { rot: [0, 0, -Math.PI / 2] }), cone(.08, .12, -.44, .32, 0, 0, { rot: [0, 0, Math.PI / 2] })]);
T('banana', 'food', .2, ['banana', 'bananas'], [m('plastic', '#f1d14a'), m('bark', '#5a5228')], [
  ...arcXY(6, .62, .78, -1.1, 1.05).slice(0, -1).map((p, i, A) => { const q = arcXY(6, .62, .78, -1.1, 1.05)[i + 1]; return scap(p, q, .045 + .075 * Math.sin(Math.PI * (i + .5) / 6)); }),
  cylT(.022, .03, .14, .62 * Math.sin(1.05) + .05, .78 - .62 * Math.cos(1.05) + .07, 0, 1, { rot: [0, 0, -.75] }), ball(.035, .62 * Math.sin(-1.1) - .01, .78 - .62 * Math.cos(-1.1) + .02, 0, 1)], { blend: .05 });
T('cherry', 'food', .05, ['cherry', 'cherries'], [m('plastic', '#a3101c'), m('fabric', '#3f6a25')], [
  ball(.2, -.18, .2, 0), ball(.2, .2, .22, 0), cap([-.18, .38, 0], [0, .95, 0], .02, 1), cap([.2, .4, 0], [0, .95, 0], .02, 1)]);
T('grapes', 'food', .14, ['grapes', 'grape', 'bunch of grapes', 'vine'], [m('plastic', '#6d2a7a'), m('bark', '#4a3220')], [
  ...[[0, .15], [-.12, .3], [.12, .3], [-.22, .48], [0, .46], [.22, .48], [-.28, .66], [-.1, .64], [.1, .64], [.28, .66], [-.16, .82], [.16, .82], [0, .8]].map(([x, y], i) => ball(.12, x, y, (i % 3 - 1) * .08)),
  cyl(.03, .16, 0, .96, 0, 1)]);
T('strawberry', 'food', .05, ['strawberry', 'strawberries'], [m('plastic', '#d8232f'), m('fabric', '#3f8a35')], [
  lathe(smooth([[0, 0], [.12, .06], [.32, .38], [.4, .62], [.34, .78], [0, .8]])), ...ring(6, a => ext([[0, 0], [.22, .05], [0, .08]], .02, Math.cos(a) * .05, .8, Math.sin(a) * .05, 1, { rot: [0, -a, .2] }))]);
T('watermelon', 'food', .35, ['watermelon', 'melon', 'watermelons'], [m('stripes', '#2f7a2f', { stripe: '#9ccf5a', angle: 0, count: 1 })], [ball(.36, 0, .36, 0, 0, { scale: [1, 1.35, 1], rot: [0, 0, Math.PI / 2], seg: 28, uv: [8, 2] })]);
T('pumpkin', 'food', .4, ['pumpkin', 'pumpkins', 'squash', 'gourd'], [m('plastic', '#e8761c'), m('bark', '#4f5a26')], [
  ...ring(8, a => sball(.3, Math.cos(a) * .2, .32, Math.sin(a) * .2, 0, { scale: [.8, .95, .8] })), cylT(.05, .08, .2, .02, .7, 0, 1, { rot: [0, 0, .25] })], { blend: .05 });
T('tomato', 'food', .08, ['tomato', 'tomatoes'], [m('plastic', '#d82a1f'), m('fabric', '#3f8a35')], [ball(.42, 0, .38, 0, 0, { scale: [1.1, .85, 1.1], seg: 26 }), ...ring(5, a => ext([[0, 0], [.18, .03], [0, .06]], .02, 0, .72, 0, 1, { rot: [Math.PI / 2, 0, a] }))]);
T('carrot', 'food', .2, ['carrot', 'carrots'], [m('plastic', '#ec7a1e'), m('fabric', '#3f8a35')], [
  cone(.12, .7, 0, .25, 0, 0, { rot: [Math.PI, 0, 0], seg: 14 }), ...[-.05, 0, .05].map((x, i) => cap([0, .26, 0], [x * 3, .5 + i * .08, 0], .025, 1))]);
T('potato', 'food', .1, ['potato', 'potatoes', 'spud'], [m('dirt', '#b08a55')], [sball(.3, -.12, .28, 0), sball(.28, .14, .26, .02), sball(.22, 0, .3, -.06)], { blend: .12 });
T('corn', 'food', .25, ['corn', 'corn on the cob', 'sweetcorn', 'maize'], [m('tiles', '#f2c84a', { grout: '#c8962a' }), m('fabric', '#8fae4a')], [
  cap([0, .12, 0], [0, .85, 0], .13), ext([[0, 0], [.1, .3], [.04, .75], [-.04, .3]], .02, -.08, .05, .05, 1, { rot: [0, 0, .15] }), ext([[0, 0], [.1, .3], [.04, .7], [-.04, .3]], .02, .08, .05, -.05, 1, { rot: [0, 0, -.2] })]);
T('pineapple', 'food', .3, ['pineapple', 'pineapples'], [m('cobbles', '#c99a2e', { dark: '#7a5418', gap: '#4a3010' }), m('fabric', '#3f8a35')], [
  lathe([[0, 0], [.2, .02], [.26, .2], [.24, .45], [.14, .6], [0, .62]]), ...ring(7, a => ext([[0, 0], [.04, .2], [0, .42], [-.04, .2]], .02, Math.cos(a) * .04, .56, Math.sin(a) * .04, 1, { rot: [0, -a, .35] }))]);
T('coconut', 'food', .12, ['coconut', 'coconuts'], [m('bark', '#6b4a2a')], [sball(.45, 0, .45, 0, 0, { scale: [1, 1.08, 1] })], { tile: .08 });
T('peach', 'food', .08, ['peach', 'peaches', 'plum', 'apricot', 'nectarine'], [m('plastic', '#f0a070'), m('fabric', '#3f8a35')], [sball(.44, 0, .44, 0), sball(.3, .05, .44, .3, 0, { cut: true, scale: [.1, 1, .1] }), ext([[0, 0], [.14, .05], [.2, 0], [.14, -.04]], .01, .04, .9, 0, 1)]);
T('avocado', 'food', .11, ['avocado', 'avocados'], [m('skin', '#2f4a1e')], [lathe(smooth([[0, 0], [.32, .06], [.4, .3], [.3, .58], [.2, .78], [0, .86]]))]);
T('aubergine', 'food', .2, ['aubergine', 'eggplant'], [m('plastic', '#3f1d4a'), m('fabric', '#3f6a25')], [scap([-.3, .25, 0], [.25, .32, 0], .22), cylT(.05, .08, .2, .52, .38, 0, 1, { rot: [0, 0, -1.3] })], { blend: .1 });
T('broccoli', 'food', .15, ['broccoli', 'cauliflower'], [m('dirt', '#3f7a2a', { dark: '#1e4a14' }), m('plastic', '#8fb456')], [cylT(.1, .14, .45, 0, .22, 0, 1), ...[[0, .62, 0], [-.22, .55, 0], [.22, .55, 0], [0, .55, .2], [0, .55, -.2], [-.12, .7, .1], [.12, .7, -.1]].map(([x, y, z]) => sball(.18, x, y, z))], { blend: .05 });
T('mushroom cap', 'food', .08, ['button mushroom', 'toadstool cap'], [m('plastic', '#e8dcc8')], [lathe(smooth([[0, 0], [.18, 0], [.15, .35], [.45, .4], [.42, .6], [.2, .72], [0, .74]]))]);

// ================================================================ food
T('bread', 'food', .3, ['bread', 'loaf', 'loaf of bread'], [m('fabric', '#c88a42')], [sbox(.9, .3, .5, 0, .15, 0, 0, { round: .12 }), sball(.45, 0, .3, 0, 0, { scale: [1.05, .45, .58] }),
  ...[-.25, 0, .25].map(x => S(cap([x - .06, .5, -.18], [x + .06, .5, .18], .028, 0, { cut: true })))], { blend: .08 });
T('baguette', 'food', .6, ['baguette', 'french stick'], [m('fabric', '#cf9248')], [cap([-.45, .08, 0], [.45, .08, 0], .08)]);
T('cake', 'food', .3, ['cake', 'birthday cake', 'gateau'], [m('fabric', '#f4e1d0'), m('plastic', '#e04a7a'), m('plastic', '#f8f2c0'), m('plastic', '#f6c430')], [
  cyl(.45, .3, 0, .15, 0, 0, { seg: 40 }), cyl(.46, .05, 0, .32, 0, 1, { seg: 40 }), cyl(.3, .22, 0, .45, 0, 0, { seg: 36 }), tor(.3, .03, 0, .57, 0, 1),
  ...ring(5, a => cyl(.02, .14, Math.cos(a) * .18, .63, Math.sin(a) * .18, 2)), ...ring(5, a => ball(.025, Math.cos(a) * .18, .72, Math.sin(a) * .18, 3))]);
T('cupcake', 'food', .08, ['cupcake', 'muffin', 'fairy cake'], [m('fabric', '#c8a070'), m('fabric', '#f6c0d4'), m('plastic', '#c3262d')], [
  lathe([[0, 0], [.28, 0], [.36, .4], [0, .4]], 0, { seg: 16 }), sball(.34, 0, .52, 0, 1, { scale: [1.1, .7, 1.1] }), sball(.2, 0, .7, 0, 1), ball(.07, 0, .9, 0, 2)], { blend: .06 });
T('donut', 'food', .1, ['donut', 'doughnut', 'donuts', 'bagel'], [m('fabric', '#d8a060'), m('plastic', '#f08ab8'), m('plastic', '#f4e04a'), m('plastic', '#4ab8e8')], [
  tor(.3, .16, 0, .16, 0, 0, { seg: 12, tubSeg: 28, scale: [1, .8, 1] }), tor(.3, .165, 0, .19, 0, 1, { seg: 12, tubSeg: 28, scale: [1, .7, 1] }),
  ...ring(18, (a, i) => { const r = .22 + .14 * (i % 3) / 2; return box(.06, .022, .022, Math.cos(a + .12) * r, .31, Math.sin(a + .12) * r, 2 + (i % 2), { rot: [0, -a - Math.PI / 2 - .4 * (i % 3 - 1), 0], round: 0 }); })]);   // (sprinkles: plain boxes, a few triangles each)
T('pizza', 'food', .35, ['pizza', 'pizzas'], [m('fabric', '#e0a85a'), m('plastic', '#d84a2a'), m('plastic', '#a01818')], [
  cyl(.5, .04, 0, .02, 0, 0, { seg: 40 }), tor(.48, .03, 0, .04, 0, 0, { tubSeg: 40 }), cyl(.46, .02, 0, .05, 0, 1, { seg: 40 }), ...[[.2, .1], [-.15, .2], [.05, -.25], [-.25, -.12], [.22, -.18]].map(([x, z]) => cyl(.07, .02, x, .07, z, 2))]);
T('burger', 'food', .12, ['burger', 'hamburger', 'cheeseburger', 'sandwich bun'], [m('fabric', '#d39a52'), m('leather', '#5a3020'), m('plastic', '#f2c43a'), m('fabric', '#4a9a3a')], [
  lathe([[0, .5], [.42, .5], [.45, .62], [.36, .8], [0, .86]]), cyl(.43, .1, 0, .1, 0), cyl(.46, .12, 0, .26, 0, 1), box(.9, .03, .9, 0, .34, 0, 2, { rot: [0, .7, 0], round: .005 }), cyl(.48, .04, 0, .4, 0, 3, { seg: 14 }), cyl(.43, .08, 0, .46, 0)]);
T('sandwich', 'food', .15, ['sandwich', 'toast', 'slice of bread'], [m('fabric', '#e9cf9a'), m('fabric', '#4a9a3a'), m('plastic', '#d84a2a')], [
  ext([[-.5, 0], [.5, 0], [0, .8]], .12, 0, 0, .3), ext([[-.5, 0], [.5, 0], [0, .8]], .05, 0, 0, .2, 1), ext([[-.48, 0], [.48, 0], [0, .76]], .05, 0, 0, .15, 2), ext([[-.5, 0], [.5, 0], [0, .8]], .12, 0, 0, .05)], { view: 'xy' });
T('cheese', 'food', .15, ['cheese', 'wedge of cheese', 'cheese wedge'], [m('plastic', '#f2c84a')], [ext([[0, 0], [1, 0], [1, .45]], .55, -.5, 0, 0, 0, { bevel: .01, holes: [around(10, () => .06, .78, .14)] }), S(ball(.07, .1, .05, .28, 0, { cut: true })), S(ball(.05, -.1, .03, .28, 0, { cut: true }))]);
T('egg', 'food', .06, ['egg', 'eggs', 'easter egg', 'dragon egg'], [m('plastic', '#f2e6d0')], [R(lathe(smooth([[0, 0], [.2, .02], [.31, .14], [.33, .3], [.29, .5], [.2, .66], [.1, .74], [0, .76]]), 0, { seg: 40 }))]);
T('ice cream', 'food', .18, ['ice cream', 'ice-cream', 'ice cream cone', 'cone of ice cream', 'gelato'], [m('fabric', '#d9a35e'), m('fabric', '#f7d0de'), m('fabric', '#f4ecd8')], [
  cone(.2, .6, 0, .6, 0, 0, { rot: [Math.PI, 0, 0] }), sball(.22, 0, .7, 0, 1), sball(.18, 0, .9, 0, 2)], { blend: .03 });
T('lollipop', 'food', .2, ['lollipop', 'lolly', 'sucker'], [m('stripes', '#f04a8a', { stripe: '#ffffff' }), m('plastic', '#f4f0e4')], [cyl(.35, .1, 0, .62, 0, 0, { rot: [Math.PI / 2, 0, 0], seg: 36 }), cyl(.025, .6, 0, .3, 0, 1)]);
T('candy', 'food', .06, ['candy', 'sweet', 'sweets', 'bonbon', 'toffee'], [m('stripes', '#e8343a', { stripe: '#ffffff', angle: 1, count: 1 })], [ball(.22, 0, .25, 0, 0, { scale: [1, 1.3, 1], rot: [0, 0, Math.PI / 2], uv: [3, 2] }), cone(.16, .24, .25, .25, 0, 0, { rot: [0, 0, Math.PI / 2] }), cone(.16, .24, -.25, .25, 0, 0, { rot: [0, 0, -Math.PI / 2] })]);
T('cookie', 'food', .08, ['cookie', 'biscuit', 'cookies'], [m('fabric', '#c88a4a'), m('leather', '#3a2416')], [cyl(.5, .1, 0, .05, 0, 0, { seg: 30 }), ...[[.2, .1], [-.2, .2], [.05, -.25], [-.2, -.15], [.25, -.2], [0, .05]].map(([x, z]) => ball(.05, x, .1, z, 1))]);
T('pie', 'food', .25, ['pie', 'tart', 'apple pie'], [m('fabric', '#d8a258'), m('brushed', '#a8b0bc')], [lathe([[0, 0], [.42, 0], [.5, .18], [.52, .2], [0, .2]], 1), lathe([[.5, .18], [.46, .26], [.2, .3], [0, .31], [0, .19]], 0)]);
T('sausage', 'food', .15, ['sausage', 'hot dog', 'hotdog', 'frankfurter'], [m('leather', '#9a4a2a')], [cap([-.4, .1, 0], [.4, .1, 0], .1)]);
T('drumstick', 'food', .15, ['drumstick', 'chicken leg', 'leg of meat', 'meat'], [m('leather', '#a8642a'), m('plastic', '#f2ead8')], [sball(.25, .2, .25, 0, 0, { scale: [1.4, 1, 1] }), cyl(.05, .4, -.25, .2, 0, 1, { rot: [0, 0, Math.PI / 2] }), ball(.07, -.47, .24, .05, 1), ball(.07, -.47, .16, -.05, 1)]);
T('steak', 'food', .2, ['steak', 'bacon', 'ham'], [m('leather', '#6e3420'), m('plastic', '#2a1610')], [
  { puff: around(18, a => .42 + .07 * Math.sin(a * 2 + .5) + .04 * Math.sin(a * 5)), depth: .13, slot: 0, rot: [-Math.PI / 2, 0, 0], at: [0, .07, 0] },
  ...[-.24, -.08, .08, .24].map(x => box(.04, .012, .6, x, .135, 0, 1, { rot: [0, .6, 0], round: .004 }))]);
T('bone', 'food', .25, ['bone', 'dog bone', 'bones'], [m('plastic', '#efe6d0')], [cyl(.07, .7, 0, .15, 0, 0, { rot: [0, 0, Math.PI / 2] }), ...[[-.38, .08], [-.38, -.08], [.38, .08], [.38, -.08]].map(([x, z]) => ball(.11, x, .15, z))]);
T('cup of coffee', 'kitchen', .1, ['coffee', 'cup of coffee', 'cup of tea', 'tea', 'latte', 'espresso'], [m('plastic', '#f4f0e8'), m('leather', '#4a2a14')], [
  lathe([[0, 0], [.3, 0], [.34, .02], [.38, .7], [.35, .7], [.31, .05], [0, .05]], 0, { seg: 36 }), cyl(.34, .02, 0, .6, 0, 1, { seg: 36 }), tor(.15, .04, .4, .38, 0, 0, { rot: [Math.PI / 2, 0, 0] }), cyl(.6, .04, 0, .02, 0, 0, { seg: 36 })]);

// ================================================================ kitchen
T('mug', 'kitchen', .11, ['mug', 'mugs', 'beaker', 'tankard'], [m('plastic', '#3a72c8')], [lathe([[0, 0], [.33, 0], [.35, .02], [.35, .8], [.31, .8], [.31, .05], [0, .05]], 0, { seg: 36 }), tor(.2, .05, .38, .42, 0, 0, { rot: [Math.PI / 2, 0, 0] })]);
T('cup', 'kitchen', .09, ['cup', 'teacup', 'cups'], [m('plastic', '#f4f0e8'), m('plastic', '#3a72c8')], [lathe([[0, 0], [.22, 0], [.24, .03], [.4, .55], [.37, .55], [.21, .06], [0, .06]], 0, { seg: 36 }), tor(.12, .03, .4, .32, 0, 0, { rot: [Math.PI / 2, 0, 0] }), lathe([[0, 0], [.5, 0], [.55, .04], [0, .04]], 1, { seg: 36 })]);
T('teapot', 'kitchen', .25, ['teapot', 'tea pot', 'kettle'], [m('plastic', '#f2ead8'), m('plastic', '#3a72c8')], [
  lathe([[0, 0], [.3, 0], [.42, .12], [.45, .32], [.36, .52], [.15, .58], [0, .58]], 0, { seg: 36 }), lathe([[0, .56], [.16, .56], [.12, .64], [0, .68]], 1), ball(.05, 0, .7, 0, 1),
  cap([.35, .2, 0], [.72, .5, 0], .06), tor(.17, .045, -.48, .32, 0, 0, { rot: [Math.PI / 2, 0, 0] })]);
T('bowl', 'kitchen', .18, ['bowl', 'bowls', 'dish'], [m('plastic', '#d8e0e8')], [lathe([[0, 0], [.28, 0], [.32, .03], [.5, .28], [.48, .3], [.29, .06], [0, .06]], 0, { seg: 40 })]);
T('plate', 'kitchen', .25, ['plate', 'plates', 'saucer'], [m('plastic', '#f4f2ee')], [lathe([[0, 0], [.32, 0], [.35, .02], [.5, .07], [.49, .08], [.33, .035], [0, .035]], 0, { seg: 48 })]);
T('frying pan', 'kitchen', .45, ['frying pan', 'pan', 'skillet', 'wok'], [m('gunmetal', '#2a2c30'), m('wood', '#6a4426')], [lathe([[0, 0], [.3, 0], [.34, .02], [.38, .12], [.36, .12], [.31, .03], [0, .03]], 0, { seg: 40 }), box(.45, .05, .07, .58, .1, 0, 1, { rot: [0, 0, .12] })]);
T('saucepan', 'kitchen', .35, ['saucepan', 'cooking pot', 'stockpot'], [m('brushed', '#c0c6cc'), m('plastic', '#1e1e22')], [lathe([[0, 0], [.32, 0], [.34, .02], [.34, .45], [.31, .45], [.31, .04], [0, .04]], 0, { seg: 40 }), box(.4, .05, .07, .55, .4, 0, 1, { rot: [0, 0, .1] })]);
T('jar', 'kitchen', .15, ['jar', 'jars', 'jam jar', 'honey jar', 'pickle jar'], [GLASS(), m('brushed', '#c8a040'), m('plastic', '#e08a1a')], [
  lathe([[0, 0], [.32, 0], [.36, .05], [.36, .7], [.3, .78], [.26, .8], [0, .8]], 0, { seg: 36 }), cyl(.29, .12, 0, .86, 0, 1, { seg: 36 }), cyl(.33, .55, 0, .33, 0, 2, { seg: 36 })]);
T('bottle', 'kitchen', .3, ['bottle', 'bottles', 'wine bottle', 'beer bottle'], [GLASS('#2a6a3a', .75), m('paint', '#e8e0c8')], [lathe([[0, 0], [.16, 0], [.17, .02], [.17, .55], [.12, .68], [.06, .78], [.06, .95], [.07, .97], [0, .97]], 0, { seg: 32 }), cyl(.172, .22, 0, .3, 0, 1, { seg: 32 })]);
T('wine glass', 'kitchen', .2, ['wine glass', 'glass', 'champagne glass', 'chalice glass'], [GLASS(), m('plastic', '#7a1020', { transparent: true, opacity: .85 })], [
  lathe([[0, 0], [.24, 0], [.24, .015], [.04, .03], [.025, .1], [.025, .42], [.06, .48], [.17, .55], [.23, .7], [.21, .95], [.2, .95], [.215, .7], [.16, .565], [.05, .51], [0, .5]], 0, { seg: 40 }),
  lathe([[0, .515], [.06, .52], [.15, .57], [.2, .66], [0, .66]], 1, { seg: 40 })]);
T('glass of water', 'kitchen', .12, ['glass of water', 'tumbler', 'drinking glass', 'water glass', 'glass of milk', 'milk'], [GLASS(), GLASS('#8ac8e8', .6)], [lathe([[0, 0], [.28, 0], [.32, .9], [.3, .9], [.26, .05], [0, .05]], 0, { seg: 36 }), cylT(.29, .265, .6, 0, .35, 0, 1, { seg: 36 })]);
T('can', 'kitchen', .12, ['can', 'tin', 'tin can', 'soda can', 'can of soda', 'can of beans'], [m('paint', '#d82a2a'), m('brushed', '#c8ced6')], [cyl(.3, .82, 0, .45, 0, 0, { seg: 32 }), cylT(.27, .3, .04, 0, .88, 0, 1, { seg: 32 }), cylT(.3, .27, .04, 0, .02, 0, 1, { seg: 32 })]);
T('jug', 'kitchen', .25, ['jug', 'pitcher', 'milk jug', 'water jug'], [m('plastic', '#e8ecf0')], [lathe([[0, 0], [.3, 0], [.38, .3], [.34, .6], [.3, .85], [.34, .92], [.31, .92], [.27, .85], [0, .85]], 0, { seg: 36 }), tor(.22, .05, -.38, .5, 0, 0, { rot: [Math.PI / 2, -Math.PI / 2, 0], arc: Math.PI, scale: [1, 1.3, 1] }), cone(.1, .16, .3, .86, 0, 0, { rot: [0, 0, -1.2] })]);
T('vase', 'kitchen', .35, ['vase', 'vases', 'urn', 'amphora'], [m('plastic', '#3a6ab8'), m('paint', '#f2e8cf')], [lathe([[0, 0], [.22, 0], [.24, .03], [.4, .3], [.36, .55], [.16, .78], [.18, .95], [.22, 1], [.19, 1], [.14, .82], [0, .82]], 0, { seg: 40 }), tor(.385, .02, 0, .35, 0, 1, { tubSeg: 40 })]);
T('candle', 'kitchen', .2, ['candle', 'candles', 'candlestick'], [m('plastic', '#f2ead0'), m('crystal', '#ffb030', { glow: 2 }), m('brushed', '#c8a040')], [cyl(.12, .62, 0, .41, 0), cyl(.006, .06, 0, .74, 0, 0), sball(.05, 0, .82, 0, 1, { scale: [1, 2, 1] }), lathe([[0, 0], [.35, 0], [.3, .05], [.13, .08], [.15, .12], [0, .12]], 2)]);
T('basket', 'kitchen', .35, ['basket', 'baskets', 'hamper', 'picnic basket', 'wicker basket'], [m('thatch', '#c49a5a')], [lathe([[0, 0], [.32, 0], [.42, .4], [.39, .42], [.29, .04], [0, .04]], 0, { seg: 30 }), tor(.36, .03, 0, .42, 0, 0, { rot: [-Math.PI / 2, 0, 0], arc: Math.PI })]);
T('toaster', 'kitchen', .25, ['toaster'], [m('brushed', '#c8ced6'), m('plastic', '#1e1e22')], [box(.8, .55, .45, 0, .28, 0, 0, { round: .1 }), box(.5, .04, .08, 0, .56, .1, 1), box(.5, .04, .08, 0, .56, -.1, 1), box(.06, .2, .06, .43, .35, 0, 1)]);
T('fridge', 'kitchen', 1.8, ['fridge', 'refrigerator', 'freezer'], [m('paint', '#eef0f2'), m('brushed', '#b8c0c8')], [box(.5, 1, .42, 0, .5, -.015, 0, { round: .03 }), ...part('door@right', [box(.5, 1, .03, 0, .5, .21, 0, { round: .012 }), box(.02, .2, .03, .2, .7, .24, 1), box(.02, .15, .03, .2, .38, .24, 1), box(.5, .006, .01, 0, .55, .226, 1)])]);
T('oven', 'kitchen', .9, ['oven', 'cooker', 'stove'], [m('paint', '#eef0f2'), SCREEN('#202428'), m('plastic', '#1e1e22')], [box(.9, .95, .8, 0, .475, 0, 0, { round: .02 }), box(.7, .45, .02, 0, .4, .4, 1), ...ring(4, (a, i) => cyl(.04, .04, -.3 + i * .2, .85, .41, 2, { rot: [Math.PI / 2, 0, 0] }))]);
T('microwave', 'kitchen', .5, ['microwave', 'microwave oven'], [m('paint', '#e8eaec'), SCREEN('#202428'), m('plastic', '#1e1e22')], [box(1, .58, .7, 0, .29, 0, 0, { round: .03 }), box(.65, .45, .02, -.12, .29, .35, 1), box(.18, .45, .02, .38, .29, .35, 2)]);
T('rolling pin', 'kitchen', .45, ['rolling pin'], [m('wood', '#c89a62')], [cyl(.12, .66, 0, .14, 0, 0, { rot: [0, 0, Math.PI / 2] }), cyl(.05, .2, .42, .14, 0, 0, { rot: [0, 0, Math.PI / 2] }), cyl(.05, .2, -.42, .14, 0, 0, { rot: [0, 0, Math.PI / 2] })]);
T('spoon', 'kitchen', .18, ['spoon', 'ladle', 'wooden spoon'], [m('brushed', '#c8ced6')], [
  S(ball(.13, .3, .07, 0, 0, { scale: [1.45, .4, 1] })), S(ball(.12, .31, .11, 0, 0, { scale: [1.4, .35, .9], cut: true })),
  S(cap([.12, .06, 0], [-.2, .08, 0], .022)), S(cap([-.2, .08, 0], [-.45, .12, 0], .032, 0, { scale: [1, .5, 1] }))], { blend: .03 });
T('fork', 'kitchen', .18, ['fork', 'forks', 'cutlery', 'knife and fork'], [m('brushed', '#c8ced6')], [
  S(cap([-.45, .12, 0], [-.15, .07, 0], .03, 0, { scale: [1, .45, 1] })), S(cap([-.15, .07, 0], [.1, .06, 0], .02)), sbox(.12, .025, .15, .15, .06, 0, 0, { round: .01 }),
  ...[-.054, -.018, .018, .054].map(z => cap([.2, .06, z], [.42, .075, z], .012))], { blend: .015 });

// ================================================================ furniture and the home
T('sofa', 'home', 2, ['sofa', 'couch', 'settee', 'loveseat'], [m('fabric', '#6a7ea8'), m('wood', '#4a3020')], [
  box(1, .2, .42, 0, .2, 0, 0, { round: .05 }), box(1, .3, .12, 0, .42, -.16, 0, { round: .05 }), box(.1, .22, .44, -.48, .32, 0, 0, { round: .04 }), box(.1, .22, .44, .48, .32, 0, 0, { round: .04 }),
  box(.46, .08, .34, -.23, .33, .03, 0, { round: .035 }), box(.46, .08, .34, .23, .33, .03, 0, { round: .035 }), ...[[-.45, .18], [.45, .18], [-.45, -.18], [.45, -.18]].map(([x, z]) => cyl(.025, .1, x, .05, z, 1))]);
T('armchair', 'home', 1, ['armchair', 'arm chair', 'easy chair', 'recliner'], [m('fabric', '#a8503a'), m('wood', '#4a3020')], [
  box(.8, .3, .8, 0, .3, 0, 0, { round: .08 }), box(.8, .55, .2, 0, .7, -.32, 0, { round: .08 }), box(.16, .3, .8, -.4, .55, 0, 0, { round: .07 }), box(.16, .3, .8, .4, .55, 0, 0, { round: .07 }), ...[[-.35, .32], [.35, .32], [-.35, -.32], [.35, -.32]].map(([x, z]) => cyl(.04, .15, x, .07, z, 1))]);
T('stool', 'home', .6, ['stool', 'bar stool', 'footstool'], [m('wood', '#9a6a3a')], [cyl(.4, .08, 0, .96, 0, 0, { seg: 28 }), ...ring(3, a => cap([Math.cos(a) * .1, .92, Math.sin(a) * .1], [Math.cos(a) * .32, 0, Math.sin(a) * .32], .04)), tor(.22, .025, 0, .4, 0)], { tile: .1 });
T('desk', 'home', 1.3, ['desk', 'writing desk', 'office desk', 'workbench'], [m('wood', '#8a5a32'), m('brushed', '#b0b6bc')], [
  box(1, .05, .5, 0, .58, 0), box(.3, .55, .48, -.33, .28, 0), box(.04, .55, .45, .47, .28, 0), box(.26, .12, .02, -.33, .45, .25, 0, { round: .01 }), box(.26, .12, .02, -.33, .28, .25, 0, { round: .01 }), box(.08, .02, .02, -.33, .45, .265, 1), box(.08, .02, .02, -.33, .28, .265, 1)]);
T('wardrobe', 'home', 2, ['wardrobe', 'closet', 'cupboard', 'cabinet', 'dresser', 'chest of drawers'], [m('wood', '#7a4e2a'), m('brushed', '#c8a040')], [box(.55, 1, .28, 0, .5, -.01, 0, { round: .01 }), ...part('door@left', [box(.272, .94, .02, -.138, .52, .14, 0, { round: .006 }), cyl(.012, .08, -.03, .55, .16, 1)]), ...part('door@right', [box(.272, .94, .02, .138, .52, .14, 0, { round: .006 }), cyl(.012, .08, .03, .55, .16, 1)])]);
T('bookshelf', 'home', 1.8, ['bookshelf', 'bookcase', 'book shelf', 'shelves of books', 'library'], [m('wood', '#7a4e2a'), m('fabric', '#a83a2a'), m('fabric', '#2a5a9a'), m('fabric', '#3a8a4a')], [
  box(.6, 1, .04, 0, .5, -.13), box(.04, 1, .3, -.3, .5, 0), box(.04, 1, .3, .3, .5, 0), ...[0, .25, .5, .75, .98].map(y => box(.6, .03, .3, 0, y + .015, 0)),
  ...[0, 1, 2, 3].flatMap(r => Array.from({ length: 9 }, (_, i) => box(.05, .17 + ((i * 7 + r * 3) % 4) * .015, .2, -.24 + i * .058, .03 + r * .25 + .09, 0, 1 + (i + r) % 3, { round: .005 })))]);
T('rug', 'home', 2, ['rug', 'carpet', 'mat', 'doormat'], [m('fabric', '#a8402a')], [box(1, .02, .65, 0, .01, 0, 0, { round: .005 })]);
T('cushion', 'home', .45, ['cushion', 'pillow', 'pillows', 'beanbag', 'bean bag'], [m('fabric', '#d8a83a'), m('fabric', '#a87a1a')], [
  { puff: around(40, a => .56 - .07 * Math.cos(4 * a)), depth: .34, slot: 0, at: [0, .55, 0] }, ball(.035, 0, .55, .17, 1, { scale: [1, 1, .5] })]);
T('bathtub', 'home', 1.7, ['bathtub', 'bath', 'tub', 'bath tub'], [m('plastic', '#f4f6f8'), m('brushed', '#c8ced6')], [
  S(box(1, .35, .45, 0, .2, 0, 0, { round: .12 })), S(box(.92, .35, .37, 0, .3, 0, 0, { cut: true, round: .1 })), cyl(.015, .12, .42, .44, -.15, 1), ...[[-.42, .18], [.42, .18], [-.42, -.18], [.42, -.18]].map(([x, z]) => ball(.04, x, .03, z, 1))], { blend: .02 });
T('toilet', 'home', .75, ['toilet', 'loo', 'lavatory'], [m('plastic', '#f4f6f8')], [lathe([[0, 0], [.18, 0], [.2, .3], [.3, .45], [.32, .5], [0, .5]], 0, { seg: 30, scale: [1, 1, 1.3] }), box(.55, .5, .2, 0, .7, -.3, 0, { round: .04 }), tor(.25, .04, 0, .52, .02, 0, { scale: [1, 1, 1.3] })]);
T('sink', 'home', .7, ['sink', 'basin', 'washbasin'], [m('plastic', '#f4f6f8'), m('brushed', '#c8ced6')], [cylT(.1, .14, .75, 0, .37, 0), lathe([[0, .72], [.42, .72], [.45, .9], [.41, .9], [.38, .76], [0, .76]], 0, { scale: [1, 1, .75] }), cap([0, .92, -.28], [0, 1.02, -.18], .03, 1)]);
T('television', 'home', 1.1, ['television', 'tv', 'telly', 'screen', 'monitor', 'computer screen'], [m('plastic', '#1a1c20'), SCREEN()], [box(1, .58, .05, 0, .5, 0, 0, { round: .02 }), box(.94, .52, .01, 0, .5, .026, 1), box(.06, .2, .05, 0, .12, 0), box(.4, .02, .2, 0, .01, 0)]);
T('laptop', 'home', .35, ['laptop', 'computer', 'notebook computer', 'pc'], [m('brushed', '#b8bec6'), SCREEN(), m('plastic', '#2a2c30')], [box(1, .04, .7, 0, .02, 0, 0, { round: .02 }), box(.85, .01, .4, 0, .045, .05, 2), ...part('lid', [box(1, .65, .03, 0, .34, -.36, 0, { rot: [-.25, 0, 0], round: .02 }), box(.9, .55, .01, 0, .34, -.34, 1, { rot: [-.25, 0, 0] })])]);
T('phone', 'home', .15, ['phone', 'mobile', 'smartphone', 'mobile phone', 'cellphone', 'cell phone', 'tablet'], [m('plastic', '#1a1c20'), SCREEN()], [box(.48, 1, .05, 0, .5, 0, 0, { round: .06 }), box(.44, .92, .01, 0, .5, .026, 1)]);
T('book', 'home', .25, ['book', 'books', 'novel', 'spellbook', 'spell book', 'diary', 'journal', 'notebook'], [m('leather', '#7a1e1e'), m('paint', '#f2ead8'), m('brushed', '#c8a040')], [
  box(.7, .16, 1, 0, .08, 0, 0, { round: .02 }), box(.66, .12, .96, .03, .08, 0, 1, { round: .005 }), box(.3, .005, .4, 0, .162, 0, 2)]);
T('stack of books', 'home', .3, ['stack of books', 'pile of books', 'books pile'], [m('leather', '#7a1e1e'), m('leather', '#1e4a7a'), m('leather', '#2a6a3a'), m('paint', '#f2ead8')], [
  box(.8, .14, 1, 0, .07, 0, 0), box(.7, .12, .9, .03, .2, 0, 1, { rot: [0, .2, 0] }), box(.75, .16, .95, -.02, .34, 0, 2, { rot: [0, -.15, 0] }), box(.6, .1, .8, 0, .47, 0, 0, { rot: [0, .4, 0] })]);
T('picture frame', 'home', .5, ['picture', 'picture frame', 'painting', 'frame', 'portrait', 'photo'], [m('wood', '#a87a3a'), m('paint', '#4a7ab8')], [ext([[-.5, -.4], [.5, -.4], [.5, .4], [-.5, .4]], .06, 0, .4, 0, 0, { holes: [[[-.4, -.3], [-.4, .3], [.4, .3], [.4, -.3]]] }), box(.82, .62, .02, 0, .4, -.01, 1)]);
T('mirror', 'home', .8, ['mirror', 'looking glass', 'hand mirror'], [m('brushed', '#c8a040'), m('brushed', '#e8eef2')], [S(cyl(.4, .06, 0, .55, 0, 0, { rot: [Math.PI / 2, 0, 0], scale: [1, 1.3, 1] })), cyl(.34, .02, 0, .55, .03, 1, { rot: [Math.PI / 2, 0, 0], scale: [1, 1.3, 1], seg: 36 }), cyl(.04, .2, 0, .08, 0)], { blend: .02 });
T('clock', 'home', .3, ['clock', 'wall clock', 'alarm clock', 'watch face'], [m('paint', '#c8343a'), m('paint', '#f4f2ea'), m('plastic', '#1a1c20')], [
  cyl(.48, .16, 0, .5, 0, 0, { rot: [Math.PI / 2, 0, 0], seg: 40 }), cyl(.42, .02, 0, .5, .08, 1, { rot: [Math.PI / 2, 0, 0], seg: 40 }), box(.03, .3, .01, 0, .62, .09, 2, { rot: [0, 0, .5] }), box(.03, .2, .01, .06, .5, .1, 2, { rot: [0, 0, -1.2] }),
  ball(.1, -.3, .98, 0), ball(.1, .3, .98, 0), cyl(.03, .14, -.3, .06, 0, 2), cyl(.03, .14, .3, .06, 0, 2)]);
T('grandfather clock', 'home', 2, ['grandfather clock', 'longcase clock', 'tall clock'], [m('wood', '#5a3418'), m('paint', '#f4f2ea'), m('brushed', '#c8a040')], [box(.3, .7, .2, 0, .35, 0), box(.36, .3, .24, 0, .85, 0), cyl(.12, .02, 0, .85, .12, 1, { rot: [Math.PI / 2, 0, 0], seg: 30 }), cyl(.06, .02, 0, .35, .1, 2, { rot: [Math.PI / 2, 0, 0] }), ext([[-.2, 0], [.2, 0], [0, .1]], .24, 0, 1, 0)]);
T('lamp shade', 'home', .5, ['table lamp', 'bedside lamp', 'desk lamp', 'lampshade'], [m('fabric', '#f0dca0', { glow: .6 }), m('brushed', '#c8a040')], [lathe([[0, 0], [.25, 0], [.2, .05], [.08, .1], [.06, .5], [0, .55]], 1), lathe([[.18, .5], [.35, .95], [.33, .95], [.16, .52]], 0, { seg: 32 })]);
T('floor lamp', 'home', 1.7, ['floor lamp', 'standard lamp', 'standing lamp'], [m('fabric', '#f0dca0', { glow: .6 }), m('gunmetal', '#2a2c30')], [cyl(.12, .015, 0, .01, 0, 1), cyl(.012, .82, 0, .42, 0, 1), lathe([[.07, .8], [.16, 1], [.15, 1], [.065, .81]], 0, { seg: 30 })]);
T('light bulb', 'home', .12, ['light bulb', 'bulb', 'lightbulb', 'idea'], [m('crystal', '#fff4c0', { glow: 1.6 }), m('brushed', '#b8bec6')], [lathe(smooth([[0, 1], [.3, .95], [.4, .75], [.3, .5], [.18, .38], [0, .38]]), 0, { seg: 32 }), lathe([[.18, .38], [.18, .15], [.12, .08], [0, .05]], 1), ...[.32, .26, .2].map(y => tor(.185, .015, 0, y, 0, 1))]);
T('fan', 'home', .5, ['fan', 'electric fan', 'desk fan', 'ceiling fan'], [m('plastic', '#e8ecf0'), m('plastic', '#3a72c8')], [cylT(.15, .2, .05, 0, .025, 0), cyl(.03, .5, 0, .27, 0), ball(.08, 0, .58, .02), ...part('blades', ring(3, a => ext([[0, 0], [.08, .1], [.06, .3], [-.04, .28], [-.06, .1]], .01, 0, .58, .06, 1, { rot: [0, 0, a] }))), tor(.38, .01, 0, .58, .05, 0, { rot: [Math.PI / 2, 0, 0] })]);
T('radio', 'home', .3, ['radio', 'boombox', 'stereo', 'speaker', 'loudspeaker'], [m('plastic', '#3a3c42'), m('fabric', '#1a1a1c'), m('brushed', '#b8bec6')], [box(1, .55, .3, 0, .28, 0, 0, { round: .04 }), cyl(.16, .02, -.25, .26, .15, 1, { rot: [Math.PI / 2, 0, 0] }), cyl(.16, .02, .25, .26, .15, 1, { rot: [Math.PI / 2, 0, 0] }), cap([-.35, .6, 0], [.35, .6, 0], .025, 2), box(.03, .1, .03, -.35, .55, 0, 2), box(.03, .1, .03, .35, .55, 0, 2)]);
T('camera', 'home', .15, ['camera', 'photo camera', 'video camera'], [m('plastic', '#1e2024'), SCREEN('#1a2838'), m('brushed', '#b8bec6')], [box(1, .62, .4, 0, .31, 0, 0, { round: .06 }), cyl(.24, .26, 0, .3, .3, 0, { rot: [Math.PI / 2, 0, 0] }), cyl(.18, .02, 0, .3, .43, 1, { rot: [Math.PI / 2, 0, 0] }), box(.3, .12, .2, -.2, .68, 0), cyl(.06, .06, .35, .66, 0, 2)]);
T('headphones', 'home', .2, ['headphones', 'headset', 'earphones'], [m('plastic', '#1e2024'), m('leather', '#2a2a2e')], [tor(.38, .04, 0, .5, 0, 0, { rot: [-Math.PI / 2, 0, 0], arc: Math.PI }), cyl(.17, .14, -.4, .45, 0, 1, { rot: [0, 0, Math.PI / 2] }), cyl(.17, .14, .4, .45, 0, 1, { rot: [0, 0, Math.PI / 2] })]);
T('gift', 'home', .3, ['gift', 'present', 'parcel', 'package', 'gift box', 'christmas present', 'birthday present'], [m('paint', '#c8243a'), m('fabric', '#f2c43a')], [
  box(.9, .7, .9, 0, .35, 0, 0, { round: .01 }), box(.92, .72, .14, 0, .35, 0, 1, { round: .005 }), box(.14, .72, .92, 0, .35, 0, 1, { round: .005 }), tor(.12, .04, -.1, .76, 0, 1, { rot: [0, 0, Math.PI / 2 + .5] }), tor(.12, .04, .1, .76, 0, 1, { rot: [0, 0, Math.PI / 2 - .5] })]);
T('envelope', 'home', .22, ['envelope', 'letter', 'mail', 'postcard'], [m('paint', '#f2ead8'), m('plastic', '#c8243a'), m('paint', '#d8ccb0')], [
  box(1, .62, .02, 0, .32, 0, 0, { round: .005, rot: [-.25, 0, 0] }), ext([[-.5, 0], [.5, 0], [0, -.34]], .004, 0, .32 + .31 * Math.cos(.25), .012 + .31 * Math.sin(.25) * 1.06, 2, { rot: [-.25, 0, 0], bevel: 0 }),
  cyl(.06, .02, 0, .32 + .02 * Math.cos(.25), .02 + .02 * Math.sin(.25) * 3, 1, { rot: [Math.PI / 2 - .25, 0, 0] })]);
T('pencil', 'home', .18, ['pencil', 'pencils', 'crayon', 'pen', 'colouring pencil'], [m('paint', '#f2c43a'), m('wood', '#e6c28a'), m('plastic', '#2a2a2e'), m('plastic', '#f08aa0')], [
  cyl(.06, .8, 0, .06, 0, 0, { rot: [0, 0, Math.PI / 2], seg: 6 }), cone(.06, .14, .4, .06, 0, 1, { rot: [0, 0, -Math.PI / 2], seg: 6 }), cone(.022, .05, .49, .06, 0, 2, { rot: [0, 0, -Math.PI / 2] }), cyl(.062, .1, -.45, .06, 0, 3, { rot: [0, 0, Math.PI / 2] })]);
T('paintbrush', 'home', .25, ['paintbrush', 'paint brush', 'brush'], [m('wood', '#c8343a'), m('brushed', '#b8bec6'), m('fabric', '#3a2a1a')], [cylT(.03, .045, .6, -.15, .05, 0, 0, { rot: [0, 0, Math.PI / 2] }), cyl(.05, .12, .2, .05, 0, 1, { rot: [0, 0, Math.PI / 2] }), S(ball(.06, .33, .05, 0, 2, { scale: [2.2, 1, .7] }))]);
T('globe', 'home', .4, ['globe', 'world globe', 'earth globe', 'world', 'earth', 'planet earth'], [m('paint', '#2a6ab8'), m('brushed', '#c8a040'), m('wood', '#5a3418')], [ball(.34, 0, .55, 0, 0, { seg: 32 }), tor(.38, .015, 0, .55, 0, 1, { rot: [0, 0, Math.PI / 2 - .4] }), cyl(.02, .2, 0, .12, 0, 1), cyl(.2, .04, 0, .02, 0, 2)]);
T('telescope', 'home', 1, ['telescope', 'spyglass', 'binoculars'], [m('brushed', '#c8a040'), m('gunmetal', '#2a2c30')], [cylT(.07, .05, .7, 0, .62, 0, 0, { rot: [0, 0, 1.1] }), ...ring(3, a => cap([0, .5, 0], [Math.cos(a) * .3, 0, Math.sin(a) * .3], .015, 1))]);
T('magnifying glass', 'home', .2, ['magnifying glass', 'magnifier', 'lens'], [m('brushed', '#c8a040'), GLASS(), m('wood', '#5a3418')], [tor(.25, .03, 0, .7, 0, 0, { rot: [Math.PI / 2, 0, 0] }), cyl(.24, .015, 0, .7, 0, 1, { rot: [Math.PI / 2, 0, 0], seg: 36 }), cylT(.04, .05, .4, 0, .27, 0, 2)]);
T('trophy', 'home', .35, ['trophy', 'cup trophy', 'award', 'prize', 'champion cup'], [m('brushed', '#e2b84b'), m('marble', '#2a2a2e')], [
  lathe([[0, .38], [.04, .38], [.05, .45], [.3, .6], [.36, 1], [.33, 1], [.28, .62], [0, .5]], 0, { seg: 36 }), tor(.12, .025, .37, .78, 0, 0, { rot: [Math.PI / 2, 0, 0] }), tor(.12, .025, -.37, .78, 0, 0, { rot: [Math.PI / 2, 0, 0] }), cylT(.05, .08, .1, 0, .33, 0), box(.36, .28, .36, 0, .14, 0, 1)]);
T('medal', 'home', .1, ['medal', 'gold medal', 'badge', 'coin medal'], [m('brushed', '#e2b84b'), m('fabric', '#2a5ab8')], [cyl(.25, .04, 0, .28, 0, 0, { rot: [Math.PI / 2, 0, 0], seg: 32 }), ext([[-.12, .5], [.12, .5], [.05, 1], [-.05, 1]], .01, 0, 0, 0, 1)]);
T('umbrella', 'home', 1, ['umbrella', 'parasol', 'brolly'], [m('fabric', '#c8243a'), m('wood', '#3a2414')], [lathe([[0, 1], [.25, .95], [.45, .82], [.5, .76], [0, .8]], 0, { seg: 8 }), cyl(.012, .8, 0, .42, 0, 1), tor(.06, .015, -.06, .03, 0, 1, { rot: [Math.PI / 2, 0, 0], arc: Math.PI })]);
T('soap', 'home', .09, ['soap', 'bar of soap'], [m('plastic', '#f0c8d8')], [box(1, .4, .6, 0, .2, 0, 0, { round: .18 })]);
T('toilet roll', 'home', .11, ['toilet roll', 'toilet paper', 'loo roll', 'paper roll'], [m('fabric', '#f8f6f2')], [lathe([[.12, 0], [.45, 0], [.45, 1], [.12, 1]], 0, { seg: 32 })]);
T('toothbrush', 'home', .18, ['toothbrush', 'tooth brush'], [m('plastic', '#3a9ae8'), m('fabric', '#f4f4f4')], [box(1, .07, .1, 0, .04, 0, 0, { round: .03 }), box(.2, .1, .08, .38, .12, 0, 1, { round: .01 })]);
T('pillow', 'home', .6, ['bed pillow'], [m('fabric', '#f4f2ee')], [{ puff: [[-.5, -.35], [.5, -.35], [.5, .35], [-.5, .35]], depth: .25, slot: 0, rot: [-Math.PI / 2, 0, 0], at: [0, .12, 0] }]);
T('hourglass timer', 'home', .2, ['egg timer', 'sand timer'], [m('wood', '#7a4e2a'), GLASS(), m('sand', '#e2c88a')], [cyl(.4, .06, 0, .03, 0), cyl(.4, .06, 0, .97, 0), lathe([[.3, .06], [.3, .3], [.04, .5], [.3, .7], [.3, .94]], 1), cone(.25, .2, 0, .06, 0, 2), ...ring(3, a => cyl(.025, .88, Math.cos(a) * .36, .5, Math.sin(a) * .36))]);

// ================================================================ tools
T('screwdriver', 'tools', .2, ['screwdriver', 'screw driver'], [m('plastic', '#d8342a'), m('brushed', '#c8ced6')], [cylT(.06, .08, .38, -.3, .08, 0, 0, { rot: [0, 0, Math.PI / 2], seg: 8 }), cyl(.02, .5, .14, .08, 0, 1, { rot: [0, 0, Math.PI / 2] }), box(.06, .04, .01, .42, .08, 0, 1)]);
T('saw', 'tools', .6, ['saw', 'handsaw', 'hand saw'], [m('brushed', '#c8ced6'), m('wood', '#b0703a')], [ext([[-.2, -.1], [.6, -.05], [.62, .05], [-.2, .14]], .01, 0, .3, 0), ext([[-.45, -.1], [-.2, -.12], [-.18, .18], [-.45, .2]], .06, 0, .3, 0, 1, { holes: [[[-.38, -.02], [-.25, -.03], [-.25, .1], [-.38, .1]]] })]);
T('shovel', 'tools', 1.2, ['shovel', 'spade', 'trowel'], [m('brushed', '#9aa2aa'), m('wood', '#b0703a')], [ext([[-.12, 0], [.12, 0], [.13, .2], [0, .3], [-.13, .2]], .02, 0, 0, 0, 0, { rot: [0, 0, Math.PI] , at: [0, .3, 0] }), cyl(.02, .7, 0, .62, 0, 1), cap([-.08, 1, 0], [.08, 1, 0], .025, 1)]);
T('pickaxe', 'tools', 1, ['pickaxe', 'pick axe', 'pick', 'mattock'], [m('gunmetal', '#5a6068'), m('wood', '#8a5a32')], [
  cylT(.03, .036, 1, 0, .5, 0, 1), box(.11, .13, .11, 0, .9, 0, 0, { round: .02 }),
  ext([[-.54, -.16], [-.32, .0], [0, .07], [.32, .0], [.54, -.16], [.5, -.17], [.3, -.05], [0, -.0], [-.3, -.05], [-.5, -.17]], .07, 0, .9, -.035)]);
T('rake', 'tools', 1.5, ['rake', 'garden rake'], [m('gunmetal', '#5a6068'), m('wood', '#b0703a')], [cyl(.015, .9, 0, .5, 0, 1), box(.3, .03, .03, 0, .05, 0), ...Array.from({ length: 8 }, (_, i) => box(.012, .08, .012, -.13 + i * .037, 0, 0))]);
T('broom', 'tools', 1.3, ['broom', 'broomstick', 'witch broom', 'sweeping brush'], [m('wood', '#8a5a32'), m('thatch', '#d8b05a'), m('fabric', '#8a2a2a')], [cyl(.02, .78, 0, .61, 0), cone(.14, .3, 0, .15, 0, 1), tor(.042, .014, 0, .22, 0, 2)]);   // (its bristles wide on the floor: turned over, it stood on its head)
T('toolbox', 'tools', .5, ['toolbox', 'tool box', 'tool kit'], [m('paint', '#c8243a'), m('gunmetal', '#3a3c42')], [box(1, .45, .45, 0, .23, 0, 0, { round: .03 }), box(1.01, .03, .46, 0, .38, 0, 1), tor(.18, .03, 0, .48, 0, 1, { rot: [-Math.PI / 2, 0, 0], arc: Math.PI }), box(.12, .05, .02, 0, .32, .23, 1)]);
T('ladder', 'tools', 2, ['ladder', 'step ladder', 'stepladder'], [m('wood', '#c8a06a')], [box(.04, 1, .04, -.18, .5, 0), box(.04, 1, .04, .18, .5, 0), ...Array.from({ length: 7 }, (_, i) => cyl(.015, .36, 0, .08 + i * .14, 0, 0, { rot: [0, 0, Math.PI / 2] }))]);
T('wheelbarrow', 'tools', 1.3, ['wheelbarrow', 'wheel barrow', 'barrow', 'cart', 'handcart'], [m('paint', '#2a6a3a'), m('rubber', '#1e1e20'), m('gunmetal', '#3a3c42')], [
  lathe([[0, .3], [.3, .3], [.42, .62], [.4, .62], [.28, .33], [0, .33]], 0, { scale: [1.2, 1, .8], seg: 24 }), tor(.15, .05, .55, .18, 0, 1, { rot: [Math.PI / 2, 0, 0] }), cap([.55, .18, 0], [-.7, .55, .2], .02, 2), cap([.55, .18, 0], [-.7, .55, -.2], .02, 2), cap([-.1, .3, .2], [-.1, 0, .2], .02, 2), cap([-.1, .3, -.2], [-.1, 0, -.2], .02, 2)]);
T('watering can', 'tools', .4, ['watering can', 'watering pot'], [m('galvanised', '#9aa8b4')], [cyl(.28, .55, 0, .28, 0, 0, { seg: 30 }), cap([.22, .15, 0], [.75, .62, 0], .04), cone(.08, .1, .75, .62, 0, 0, { rot: [0, 0, -.8] }), tor(.2, .03, -.05, .62, 0, 0, { rot: [-Math.PI / 2, 0, 0], arc: Math.PI })]);
T('paint can', 'tools', .2, ['paint can', 'paint tin', 'tin of paint', 'paint pot', 'bucket of paint'], [m('brushed', '#c8ced6'), m('paint', '#3a72c8')], [cyl(.42, .8, 0, .4, 0, 0, { seg: 32 }), cyl(.4, .4, 0, .42, 0, 1, { seg: 32 }), tor(.42, .015, 0, .7, 0, 0, { rot: [-Math.PI / 2, 0, 0], arc: Math.PI })]);
T('flashlight', 'tools', .22, ['flashlight', 'torch light', 'electric torch'], [m('gunmetal', '#2a2c30'), m('crystal', '#fff4c0', { glow: 1.5 })], [cyl(.1, .7, -.1, .12, 0, 0, { rot: [0, 0, Math.PI / 2] }), cylT(.16, .1, .2, .33, .12, 0, 0, { rot: [0, 0, -Math.PI / 2] }), cyl(.15, .02, .44, .12, 0, 1, { rot: [0, 0, Math.PI / 2] })]);
T('battery', 'tools', .06, ['battery', 'batteries', 'cell'], [m('paint', '#e8a02a'), m('plastic', '#1e1e20'), m('brushed', '#c8ced6')], [cyl(.18, .4, 0, .2, 0, 1), cyl(.181, .45, 0, .62, 0, 0), cyl(.06, .05, 0, .87, 0, 2)]);
T('magnet', 'tools', .12, ['magnet', 'horseshoe magnet'], [m('paint', '#c8243a'), m('brushed', '#c8ced6')], [tor(.3, .1, 0, .55, 0, 0, { rot: [Math.PI / 2, 0, 0], arc: Math.PI }), box(.2, .3, .2, -.3, .4, 0), box(.2, .3, .2, .3, .4, 0), box(.2, .12, .2, -.3, .2, 0, 1), box(.2, .12, .2, .3, .2, 0, 1)]);
T('padlock', 'tools', .08, ['padlock', 'lock', 'lock and key'], [m('brushed', '#c8a040'), m('brushed', '#c8ced6')], [box(.6, .5, .25, 0, .25, 0, 0, { round: .06 }), tor(.2, .05, 0, .65, 0, 1, { rot: [-Math.PI / 2, 0, 0], arc: Math.PI }), cyl(.05, .2, -.2, .55, 0, 1), cyl(.05, .2, .2, .55, 0, 1)]);
T('chain', 'tools', .5, ['chain', 'chains', 'shackle'], [m('gunmetal', '#5a6068')], Array.from({ length: 6 }, (_, i) => tor(.08, .025, -.4 + i * .16, .1, 0, 0, { rot: [i % 2 ? 0 : Math.PI / 2, 0, 0], scale: [1.4, 1, 1] })));
T('rope', 'tools', .4, ['rope', 'coil of rope', 'lasso', 'lariat', 'string', 'cable coil'], [m('fabric', '#c8a06a')], [...[0, .06, .12, .18].map(y => tor(.4, .045, 0, .05 + y, 0, 0, { tubSeg: 32 }))]);
T('bolt', 'tools', .08, ['bolt', 'screw', 'nail', 'nut and bolt'], [m('brushed', '#9aa2aa')], [cyl(.3, .15, 0, .9, 0, 0, { seg: 6 }), cyl(.12, .8, 0, .42, 0), ...Array.from({ length: 8 }, (_, i) => tor(.12, .02, 0, .1 + i * .085, 0))]);
T('gear', 'tools', .3, ['gear', 'cog', 'gear wheel', 'cogwheel'], [m('brushed', '#9aa2aa')], [ext(around(32, (a, i) => (i % 4 < 2 ? .5 : .4)), .15, 0, .5, 0, 0, { holes: [around(16, () => .12)] })]);
T('anvil block', 'tools', .4, ['kettlebell', 'kettlebells', 'kettle bell', 'weight'], [m('gunmetal', '#2a2c30')], [sball(.4, 0, .4, 0, 0, { scale: [1, .95, 1] }), S(tor(.2, .06, 0, .85, 0, 0, { rot: [Math.PI / 2, 0, 0] }))], { blend: .06 });
T('dumbbell', 'sports', .35, ['dumbbell', 'dumbbells', 'barbell', 'weights'], [m('gunmetal', '#2a2c30'), m('brushed', '#9aa2aa')], [cyl(.05, .6, 0, .2, 0, 1, { rot: [0, 0, Math.PI / 2] }), cyl(.2, .16, -.35, .2, 0, 0, { rot: [0, 0, Math.PI / 2], seg: 8 }), cyl(.2, .16, .35, .2, 0, 0, { rot: [0, 0, Math.PI / 2], seg: 8 })]);

// ================================================================ instruments
T('guitar', 'music', 1, ['guitar', 'acoustic guitar', 'electric guitar', 'ukulele', 'banjo', 'lute'], [m('wood', '#c8803a'), m('wood', '#4a2a14'), m('plastic', '#1a1a1c')], [
  ext(around(40, a => .2 + .02 * Math.cos(2 * a), 0, 0), .1, 0, .22, 0, 0, { rot: [0, 0, 0], scale: [1, 1.1, 1] }), ext(around(40, () => .16), .1, 0, .5, 0), cyl(.07, .02, 0, .3, .05, 2, { rot: [Math.PI / 2, 0, 0] }), box(.06, .45, .04, 0, .85, .01, 1), box(.09, .12, .04, 0, 1.12, 0, 1)], { tile: .12 });
T('violin', 'music', .6, ['violin', 'fiddle', 'cello', 'viola', 'double bass'], [m('wood', '#a8501a'), m('plastic', '#1a1a1c')], [ext(around(40, a => .17 - .04 * Math.cos(2 * a) ** 8, 0, 0), .07, 0, .2, 0), ext(around(40, () => .14), .07, 0, .42, 0), box(.05, .4, .03, 0, .75, .02, 1), tor(.04, .015, 0, .97, 0, 1, { rot: [0, Math.PI / 2, 0] })]);
T('drum', 'music', .5, ['drums', 'drum kit', 'snare drum', 'bass drum', 'tom tom', 'bongo'], [m('paint', '#c8243a'), m('fabric', '#f4f0e8'), m('brushed', '#c8ced6'), m('wood', '#c8a06a')], [
  cyl(.48, .55, 0, .3, 0, 0, { seg: 36 }), cyl(.47, .01, 0, .58, 0, 1, { seg: 36 }), tor(.49, .025, 0, .57, 0, 2), tor(.49, .025, 0, .03, 0, 2), cap([.1, .62, .1], [.5, .9, .3], .015, 3), cap([-.1, .62, .1], [-.45, .95, .35], .015, 3)]);
T('trumpet', 'music', .5, ['trumpet', 'horn', 'trombone', 'tuba', 'bugle', 'cornet'], [m('brushed', '#e2b84b')], [lathe([[.02, 0], [.03, .5], [.08, .75], [.2, .9], [.21, .92], [.09, .78], [.04, .5], [.03, 0]], 0, { rot: [0, 0, -Math.PI / 2], at: [-.45, .2, 0] }), tor(.12, .02, 0, .2, 0, 0, { rot: [Math.PI / 2, 0, 0], scale: [1.6, 1, 1] }), ...[-.08, 0, .08].map(x => cyl(.025, .12, x, .3, 0))]);
T('flute', 'music', .6, ['flute', 'recorder', 'whistle', 'clarinet', 'oboe'], [m('brushed', '#c8ced6')], [cyl(.05, 1, 0, .06, 0, 0, { rot: [0, 0, Math.PI / 2] }), ...Array.from({ length: 6 }, (_, i) => cyl(.02, .02, -.2 + i * .08, .11, 0))]);
T('piano', 'music', 1.5, ['piano', 'piano keyboard', 'organ', 'grand piano', 'upright piano'], [m('paint', '#141418'), m('plastic', '#f8f6f2'), m('plastic', '#141418')], [
  box(1, .55, .4, 0, .62, -.08), box(1, .05, .2, 0, .5, .2, 0), box(.94, .03, .16, 0, .54, .2, 1, { round: .002 }), ...Array.from({ length: 14 }, (_, i) => box(.025, .03, .1, -.42 + i * .065 + (i % 7 === 2 || i % 7 === 6 ? 99 : 0), .565, .17, 2)).filter(s => s.at[0] < 1),
  box(.05, .45, .3, -.47, .23, .05), box(.05, .45, .3, .47, .23, .05)]);
T('xylophone', 'music', .6, ['xylophone', 'glockenspiel', 'marimba'], [m('wood', '#c8a06a'), m('paint', '#c8243a'), m('paint', '#f2c43a'), m('paint', '#2a6ab8')], [box(1, .04, .04, 0, .02, .3), box(1, .04, .04, 0, .02, -.3), ...Array.from({ length: 8 }, (_, i) => box(.1, .05, .7 - i * .05, -.43 + i * .123, .07, 0, 1 + i % 3))]);
T('harp', 'music', 1.2, ['harp', 'lyre'], [m('wood', '#c8903a'), m('brushed', '#f4f0d8')], [cap([-.3, 0, 0], [-.3, 1, 0], .04), cap([-.3, 1, 0], [0, .86, 0], .045), cap([0, .86, 0], [.3, .78, 0], .045), cap([-.24, .05, 0], [.3, .78, 0], .07),
  ...Array.from({ length: 7 }, (_, i) => { const x = -.2 + i * .075, yb = .05 + (x + .24) / .54 * .73, yt = x < 0 ? 1 - (x + .3) / .3 * .14 : .86 - x / .3 * .08; return cyl(.006, yt - yb, x, (yt + yb) / 2, 0, 1); })]);
T('microphone', 'music', .25, ['microphone', 'mic', 'mike'], [m('brushed', '#9aa2aa'), m('plastic', '#1e1e20')], [ball(.2, 0, .82, 0, 0, { seg: 24 }), cylT(.1, .06, .55, 0, .45, 0, 1), tor(.12, .02, 0, .7, 0, 1)]);
T('tambourine', 'music', .3, ['tambourine', 'cymbal'], [m('wood', '#c8a06a'), m('fabric', '#f4f0e8'), m('brushed', '#e2b84b')], [lathe([[.42, 0], [.5, 0], [.5, .15], [.42, .15]], 0, { seg: 40 }), cyl(.42, .01, 0, .14, 0, 1, { seg: 40 }), ...ring(5, a => cyl(.08, .02, Math.cos(a) * .46, .075, Math.sin(a) * .46, 2, { rot: [0, -a, Math.PI / 2] }))]);
T('maracas', 'music', .25, ['maracas', 'maraca', 'rattle', 'shaker'], [m('paint', '#e8a02a'), m('wood', '#8a5a32'), m('paint', '#c8243a'), m('paint', '#2a8a5a')], [
  ...[-1, 1].flatMap(sd => {
    const t = -sd * .3, at = (x, y) => [x * Math.cos(t) - y * Math.sin(t) + sd * .22, x * Math.sin(t) + y * Math.cos(t), 0];
    return [cap(at(0, 0), at(0, .45), .035, 1), S(ball(.2, ...at(0, .66), 0, { scale: [1, 1.25, 1] })), tor(.19, .022, ...at(0, .64), sd > 0 ? 2 : 3, { rot: [0, 0, t] }), tor(.14, .018, ...at(0, .8), sd > 0 ? 3 : 2, { rot: [0, 0, t] })];
  })], { blend: .02 });

// ================================================================ toys, games and sport
T('ball', 'toys', .22, ['ball', 'balls', 'football', 'soccer ball', 'rubber ball', 'bouncy ball'], [m('paint', '#f4f4f4'), m('paint', '#1a1a1c')], [ball(.5, 0, .5, 0, 0, { seg: 32 }), ...[[0, 1, 0], [.95, .5, 0], [-.95, .5, 0], [0, .5, .95], [0, .5, -.95], [.55, .9, .55], [-.55, .1, -.55]].map(([x, y, z]) => ball(.16, x * .41, y * .82 + (1 - y) * .09, z * .41, 1, { scale: [1, .5, 1] }))]);
T('basketball', 'sports', .24, ['basketball', 'netball'], [m('rubber', '#d8682a'), m('plastic', '#1a1a1c')], [ball(.5, 0, .5, 0, 0, { seg: 32 }), tor(.5, .01, 0, .5, 0, 1, { tubSeg: 40 }), tor(.5, .01, 0, .5, 0, 1, { rot: [0, 0, Math.PI / 2], tubSeg: 40 }), tor(.5, .01, 0, .5, 0, 1, { rot: [Math.PI / 2, 0, 0], tubSeg: 40 })]);
T('tennis ball', 'sports', .07, ['tennis ball', 'cricket ball', 'baseball', 'golf ball', 'ping pong ball'], [m('fabric', '#c8e83a'), m('plastic', '#f4f4f4')], [ball(.5, 0, .5, 0, 0, { seg: 28 }), tor(.5, .02, 0, .5, 0, 1, { scale: [1, .5, 1], tubSeg: 40, rot: [.5, 0, .3] })]);
T('rugby ball', 'sports', .3, ['rugby ball', 'american football'], [m('leather', '#8a4a2a'), m('plastic', '#f4f4f4')], [ball(.28, 0, .3, 0, 0, { scale: [1.75, 1, 1], seg: 28 }), box(.2, .02, .04, 0, .58, 0, 1), ...[-.06, -.02, .02, .06].map(x => box(.012, .02, .1, x, .59, 0, 1))]);
T('beach ball', 'toys', .4, ['beach ball', 'balloon ball'], [m('stripes', '#e8343a', { stripe: '#f4f4f4', angle: 0, count: 1 })], [ball(.5, 0, .5, 0, 0, { seg: 32, uv: [3, 1] })]);
T('teddy bear', 'toys', .35, ['teddy bear', 'teddy', 'toy bear', 'stuffed animal', 'plush', 'soft toy', 'cuddly toy'], [m('fabric', '#a8703a'), m('plastic', '#1a1a1c'), m('fabric', '#d8b08a')], [
  sball(.28, 0, .3, 0, 0, { scale: [1, 1.1, .9] }), sball(.22, 0, .7, .02), sball(.08, -.17, .9, 0), sball(.08, .17, .9, 0), sball(.1, -.25, .1, .12), sball(.1, .25, .1, .12), sball(.09, -.3, .42, .05), sball(.09, .3, .42, .05),
  sball(.08, 0, .66, .2, 2), ball(.03, -.08, .76, .19, 1), ball(.03, .08, .76, .19, 1), ball(.03, 0, .69, .28, 1)], { blend: .05 });
T('rubber duck', 'toys', .1, ['rubber duck', 'rubber ducky', 'duck toy', 'bath duck'], [m('plastic', '#f2d43a'), m('plastic', '#e87a1a'), m('plastic', '#1a1a1c')], [sball(.38, 0, .32, 0, 0, { scale: [1.3, .85, 1] }), sball(.22, .2, .72, 0), S(cone(.1, .16, .4, .7, 0, 1, { rot: [0, 0, -Math.PI / 2], scale: [1, 1, .5] })), ball(.035, .34, .8, .12, 2), ball(.035, .34, .8, -.12, 2), sball(.1, -.42, .45, 0, 0, { scale: [1, .6, 1] })], { blend: .08 });
T('dice', 'toys', .05, ['dice', 'die', 'cube'], [m('plastic', '#f4f4f4'), m('plastic', '#1a1a1c')], [box(1, 1, 1, 0, .5, 0, 0, { round: .15 }), ball(.09, 0, .5, .48, 1), ...[[-.25, .25], [.25, -.25]].map(([x, z]) => ball(.09, x, 1, z, 1)), ...[[-.25, .75], [0, .5], [.25, .25]].map(([z, y]) => ball(.09, .48, y, z, 1))]);
T('kite', 'toys', .8, ['kite', 'kites'], [m('fabric', '#e8343a'), m('wood', '#c8a06a'), m('fabric', '#2a6ab8')], [ext([[0, 1], [.35, .62], [0, 0], [-.35, .62]], .01, 0, 0, 0), box(.01, 1, .01, 0, .5, .01, 1), box(.7, .01, .01, 0, .62, .01, 1), ...[.1, .25, .4].map((y, i) => ext([[0, 0], [.05, .04], [0, .08], [-.05, .04]], .01, (i % 2 ? .04 : -.04), -y, 0, 2))]);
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
T('robot toy', 'toys', .3, ['toy robot', 'android', 'droid', 'cyborg'], [m('brushed', '#b8c0c8'), m('crystal', '#38d8f0', { glow: 1.2 }), m('paint', '#c8243a')], [
  box(.5, .42, .32, 0, .52, 0, 0, { round: .04 }), box(.36, .28, .3, 0, .9, 0, 0, { round: .05 }), ball(.05, -.08, .92, .15, 1), ball(.05, .08, .92, .15, 1), cyl(.012, .14, 0, 1.1, 0, 0), ball(.035, 0, 1.18, 0, 2),
  box(.14, .3, .14, -.13, .15, 0, 0, { round: .03 }), box(.14, .3, .14, .13, .15, 0, 0, { round: .03 }), cap([-.3, .66, 0], [-.36, .36, 0], .055), cap([.3, .66, 0], [.36, .36, 0], .055), box(.2, .1, .02, 0, .55, .17, 2)]);
T('toy blocks', 'toys', .15, ['toy blocks', 'building blocks', 'blocks', 'bricks toy', 'lego'], [m('paint', '#e8343a'), m('paint', '#2a6ab8'), m('paint', '#f2c43a'), m('paint', '#2a8a3a')], [box(.4, .4, .4, -.22, .2, 0, 0, { round: .03 }), box(.4, .4, .4, .22, .2, .05, 1, { rot: [0, .3, 0], round: .03 }), box(.4, .4, .4, 0, .6, 0, 2, { rot: [0, .7, 0], round: .03 }), cone(.22, .35, 0, .8, 0, 3, { seg: 4 })]);
T('rocking horse', 'toys', .8, ['rocking horse', 'hobby horse', 'toy horse'], [m('wood', '#c8803a'), m('paint', '#c8243a'), m('fabric', '#3a2414')], [
  sbox(.6, .22, .2, 0, .5, 0, 0, { round: .08 }), scap([.25, .55, 0], [.38, .85, 0], .09), sbox(.25, .14, .14, .45, .86, 0, 0, { round: .06 }), ...[[-.22, .1], [.22, .1], [-.22, -.1], [.22, -.1]].map(([x, z]) => cap([x, .45, z], [x * 1.2, .14, z], .035)),
  ...[.12, -.12].flatMap(z => [-.55, -.27, 0, .27].map(x => cap([x, .05 + .35 * x * x, z], [x + .27, .05 + .35 * (x + .27) ** 2, z], .025, 1))), sbox(.1, .3, .05, .32, .8, 0, 2)], { blend: .03 });
T('skateboard', 'sports', .8, ['skateboard', 'skate board', 'longboard'], [m('paint', '#2a6ab8'), m('rubber', '#f2ead8'), m('brushed', '#c8ced6')], [box(1, .03, .26, 0, .12, 0, 0, { round: .012 }), ...[[-.35, .09], [-.35, -.09], [.35, .09], [.35, -.09]].flatMap(([x, z]) => part('wheel', [cyl(.04, .04, x, .045, z, 1, { rot: [Math.PI / 2, 0, 0] })])), box(.04, .04, .22, -.35, .08, 0, 2), box(.04, .04, .22, .35, .08, 0, 2)]);
T('surfboard', 'sports', 2, ['surfboard', 'surf board', 'bodyboard', 'paddleboard'], [m('paint', '#f2ead8'), m('paint', '#e8743a')], [{ puff: around(40, a => .5 / Math.sqrt(Math.cos(a) ** 2 + (Math.sin(a) * 4.2) ** 2) * (1 + .15 * Math.cos(a))), depth: .04, slot: 0, rot: [-Math.PI / 2, 0, 0], at: [0, .02, 0] }, box(.9, .002, .02, 0, .042, 0, 1)]);
T('tennis racket', 'sports', .7, ['tennis racket', 'racket', 'racquet', 'badminton racket', 'squash racket'], [m('carbon', '#2a2c30'), m('fabric', '#f4f4f4'), m('leather', '#3a2414')], [tor(.22, .025, 0, .7, 0, 0, { rot: [Math.PI / 2, 0, 0], scale: [1, 1.3, 1] }), cyl(.21, .005, 0, .7, 0, 1, { rot: [Math.PI / 2, 0, 0], scale: [1, 1.3, 1], seg: 30 }), cyl(.025, .45, 0, .22, 0, 2)]);
T('golf club', 'sports', 1, ['golf club', 'putter', 'golf'], [m('brushed', '#c8ced6'), m('leather', '#1a1a1c')], [cyl(.012, .95, 0, .5, 0), cyl(.02, .25, 0, .85, 0, 1), box(.12, .05, .04, .05, .03, 0, 0, { round: .015 })]);
T('hockey stick', 'sports', 1.5, ['hockey stick', 'ice hockey stick', 'lacrosse stick'], [m('wood', '#c8a06a'), m('fabric', '#1a1a1c')], [box(.04, .85, .025, 0, .5, 0), ext([[0, 0], [.25, 0], [.26, .06], [.03, .1]], .025, 0, .02, 0), box(.045, .2, .03, 0, .88, 0, 1)]);
T('bowling pin', 'sports', .38, ['bowling pin', 'skittle', 'skittles', 'ninepin'], [m('plastic', '#f8f6f2'), m('paint', '#c8243a')], [lathe([[0, 0], [.16, 0], [.24, .2], [.24, .35], [.14, .55], [.08, .64], [.12, .82], [.08, .95], [0, .97]], 0, { seg: 32 }), tor(.085, .012, 0, .63, 0, 1), tor(.09, .012, 0, .67, 0, 1)]);
T('bowling ball', 'sports', .22, ['bowling ball', 'cannonball', 'cannon ball', 'shot put'], [m('plastic', '#1e2a6a')], [ball(.5, 0, .5, 0, 0, { seg: 32 }), cyl(.05, .1, -.08, .92, .2, 0, { cut: true }), cyl(.05, .1, .08, .92, .2, 0, { cut: true })]);
T('boxing glove', 'sports', .3, ['boxing glove', 'glove', 'mitt', 'gloves', 'baseball glove'], [m('leather', '#c8243a'), m('fabric', '#f4f4f4')], [
  S(cap([0, .42, -.02], [0, .72, .06], .3, 0, { scale: [.95, 1, 1.05] })), sball(.28, 0, .75, .14, 0, { scale: [.95, .9, 1] }), S(cap([.27, .42, .1], [.27, .66, .24], .1)),
  S(cylT(.26, .25, .32, 0, .16, 0, 1)), S(tor(.255, .03, 0, .3, 0, 1))], { blend: .07 });
T('frisbee', 'sports', .25, ['frisbee', 'flying disc', 'disc'], [m('plastic', '#f2843a')], [lathe([[0, .14], [.3, .13], [.48, .08], [.5, 0], [.46, 0], [.45, .06], [0, .1]], 0, { seg: 40 })]);
T('skis', 'sports', 1.7, ['skis', 'ski', 'pair of skis'], [m('paint', '#c8243a'), m('gunmetal', '#2a2c30')], [box(1, .02, .08, 0, .02, .08, 0, { round: .006 }), box(1, .02, .08, 0, .02, -.08, 0, { round: .006 }), cap([.5, .02, .08], [.54, .06, .08], .01), cap([.5, .02, -.08], [.54, .06, -.08], .01), box(.12, .05, .07, 0, .05, .08, 1), box(.12, .05, .07, 0, .05, -.08, 1)]);
T('helmet', 'sports', .3, ['crash helmet', 'bike helmet', 'hard hat', 'motorcycle helmet', 'space helmet'], [m('paint', '#e8343a', { gloss: 1 }), SCREEN('#1a2430'), m('plastic', '#1a1a1c')], [
  sball(.46, 0, .52, 0, 0, { scale: [.9, 1, 1.05] }), S(box(.6, .7, .5, 0, .06, 0, 0, { cut: true })), S(box(.5, .22, .3, 0, .5, .45, 0, { cut: true, round: .08 })),
  R(ball(.45, 0, .53, .03, 1, { scale: [.86, .58, 1.06], cut: false })), S(box(.66, .7, .6, 0, .32, -.2, 0, { cut: true }))], { blend: .03 });
T('trophy shield', 'sports', .4, ['plaque', 'award plaque'], [m('wood', '#5a3418'), m('brushed', '#e2b84b'), m('paint', '#1a1a1c')], [
  ext(around(48, a => .5 / Math.pow(Math.pow(Math.abs(Math.cos(a)) / .8, 5) + Math.pow(Math.abs(Math.sin(a)), 5), 1 / 5), 0, .5), .07, 0, 0, 0),
  ext([[-.27, .16], [.27, .16], [.27, .44], [-.27, .44]], .015, 0, 0, .085, 1, { bevel: .005 }), ...[.34, .28, .22].map((y, i) => box(.4 - i * .1, .018, .01, 0, y, .102, 2)),
  ext(star(5, .14, .06, 0, .7), .02, 0, 0, .085, 1, { bevel: .006 })]);

// ================================================================ plants and nature
T('flower', 'nature', .3, ['flower', 'daisy', 'blossom', 'bloom'], [m('fabric', '#f4f0e8'), m('plastic', '#f2c43a'), m('fabric', '#3f8a35')], [
  cap([0, 0, 0], [0, .45, .02], .016, 2), cap([0, .45, .02], [0, .76, .1], .016, 2),
  ...ring(12, a => { const p = tiltX([Math.cos(a) * .13, 0, Math.sin(a) * .13], .93); return S(ball(.065, p[0], .8 + p[1], .1 + p[2], 0, { scale: [2.1, .3, .85], rot: [.93, -a, 0] })); }),
  ball(.06, 0, .8, .1, 1, { scale: [1, .5, 1], rot: [.93, 0, 0] }),
  ext([[0, 0], [.16, .06], [.24, .02], [.12, -.03]], .01, .01, .28, 0, 2, { rot: [0, -.4, .3] }), ext([[0, 0], [-.16, .06], [-.22, .02], [-.12, -.03]], .01, -.01, .38, .01, 2, { rot: [0, .5, -.3] })], { blend: .015 });
T('rose', 'nature', .35, ['rose', 'roses', 'tulip', 'poppy'], [m('fabric', '#c8102a'), m('fabric', '#3f6a25')], [
  cap([0, 0, 0], [0, .76, 0], .015, 1), lathe([[0, .72], [.05, .73], [.07, .78], [0, .79]], 1, { seg: 16 }),
  ...ring(5, a => ext([[0, 0], [.03, .04], [0, .1], [-.03, .04]], .01, Math.cos(a) * .05, .74, Math.sin(a) * .05, 1, { rot: [.9, -a + Math.PI / 2, 0], bevel: .002 })),
  ...[0, 1, 2].flatMap(k => ring(5, a => { const b = a + k * .6, r = .02 + .028 * k; return S(ball(.06 + .012 * k, Math.cos(b) * r, .86 + .006 * k, Math.sin(b) * r, 0, { scale: [.3, 1, 1], rot: [0, -b, -(.12 + .3 * k)] })); })),
  ext([[0, 0], [.12, .04], [.15, 0], [.08, -.03]], .01, 0, .4, 0, 1)], { blend: .012 });
T('sunflower', 'nature', 1.5, ['sunflower', 'sunflowers'], [m('fabric', '#f2c43a'), m('leather', '#4a2a14'), m('fabric', '#3f8a35')], [cap([0, 0, 0], [0, .85, 0], .02, 2), cyl(.1, .04, 0, .88, .02, 1, { rot: [Math.PI / 2 - .3, 0, 0], seg: 28 }), ...ring(14, a => ext([[0, 0], [.04, .1], [0, .16], [-.04, .1]], .005, Math.cos(a) * .09, .88 + Math.sin(a) * .09 * .96, .0, 0, { rot: [0, 0, a - Math.PI / 2] })), ...[.3, .55].map((y, i) => ext([[0, 0], [.14, .06], [.2, 0], [.14, -.05]], .01, 0, y, 0, 2, { rot: [0, i * Math.PI, 0] }))]);
T('cactus', 'nature', .8, ['cactus', 'cacti', 'succulent'], [m('skin', '#3f8a45'), m('dirt', '#b07a4a')], [scap([0, .1, 0], [0, .85, 0], .16), scap([0, .45, 0], [.3, .45, 0], .09), scap([.3, .45, 0], [.3, .72, 0], .09), scap([0, .35, 0], [-.27, .35, 0], .08), scap([-.27, .35, 0], [-.27, .58, 0], .08), lathe([[0, 0], [.22, 0], [.26, .18], [0, .18]], 1)], { blend: .04 });
T('potted plant', 'nature', .5, ['potted plant', 'plant', 'houseplant', 'house plant', 'flowerpot', 'flower pot', 'plant pot', 'bonsai'], [m('brick', '#b8643a'), m('fabric', '#3f8a35'), m('dirt', '#4a3020')], [lathe([[0, 0], [.2, 0], [.26, .4], [.28, .42], [.28, .46], [0, .46]]), cyl(.25, .02, 0, .44, 0, 2), ...[[0, .72, 0], [-.15, .62, .05], [.16, .65, -.05], [.05, .6, .15], [-.05, .63, -.15], [0, .85, 0]].map(([x, y, z]) => sball(.14, x, y, z, 1))], { blend: .04 });
T('rock', 'nature', .6, ['rock', 'rocks', 'boulder', 'pebble', 'pebbles'], [m('stone', '#8a8680')], [sball(.42, 0, .35, 0, 0, { scale: [1.2, .8, 1] }), sball(.3, .25, .3, .15), sball(.28, -.22, .28, -.1), S(box(.6, .5, .5, .1, .6, 0, 0, { cut: true, rot: [.4, .3, .5] }))], { blend: .12 });
T('log', 'nature', 1, ['log', 'logs', 'firewood', 'trunk', 'branch', 'stick', 'twig'], [m('bark', '#6a4a2a'), m('wood', '#c8a06a')], [cyl(.16, .9, 0, .16, 0, 0, { rot: [0, 0, Math.PI / 2], seg: 16 }), cyl(.15, .91, 0, .16, 0, 1, { rot: [0, 0, Math.PI / 2], seg: 16, scale: [1, 1, 1] }), cap([.1, .25, 0], [.25, .45, .05], .04)], { tile: .1 });
T('stump', 'nature', .6, ['stump', 'tree stump', 'tree trunk'], [m('bark', '#5a3a22'), m('wood', '#c8a06a')], [cylT(.35, .42, .5, 0, .25, 0, 0, { seg: 18 }), cyl(.34, .02, 0, .5, 0, 1, { seg: 18 }), ...ring(5, a => scap([Math.cos(a) * .3, .12, Math.sin(a) * .3], [Math.cos(a) * .55, 0, Math.sin(a) * .55], .07))]);
T('leaf', 'nature', .15, ['leaf', 'leaves', 'maple leaf', 'oak leaf'], [m('fabric', '#4a9a2a'), m('bark', '#5a3a22')], [ext([[0, 0], [.18, .2], [.22, .5], [.1, .8], [0, 1], [-.1, .8], [-.22, .5], [-.18, .2]], .01, 0, .05, 0), cap([0, -.1, 0], [0, .5, .006], .01, 1)]);
T('seashell', 'nature', .1, ['seashell', 'shell', 'sea shell', 'conch', 'clam', 'scallop', 'oyster'], [m('plastic', '#f0d0b8')], [
  { puff: [[.1, 0], ...Array.from({ length: 33 }, (_, i) => { const a = .2 + i / 32 * (Math.PI - .4), r = .5 + .025 * Math.cos(a * 30); return [Math.cos(a) * r, .12 + Math.sin(a) * r * .9]; }), [-.1, 0]], depth: .2, slot: 0, at: [0, 0, 0] },
  box(.26, .1, .06, 0, .05, 0)]);
T('starfish', 'nature', .2, ['starfish', 'sea star'], [m('dirt', '#e8743a', { dark: '#a8441a' })], [{ puff: star(5, .5, .2), depth: .1, slot: 0, rot: [-Math.PI / 2, 0, 0], at: [0, .05, 0] }]);
T('pinecone', 'nature', .1, ['pinecone', 'pine cone', 'fir cone', 'acorn', 'conker', 'chestnut', 'nut'], [m('scales', '#8a5a2a', { dark: '#4a2a12', tip: '#c89a62', sheen: .2 })], [lathe([[0, 0], [.15, .05], [.3, .3], [.3, .55], [.2, .8], [0, .95]], 0, { seg: 12 }), ...Array.from({ length: 5 }, (_, i) => tor(.28 - Math.abs(i - 1.5) * .05, .04, 0, .2 + i * .14, 0, 0, { seg: 6 }))], { tile: .5 });
T('feather', 'nature', .25, ['feather', 'feathers', 'quill', 'plume'], [m('fabric', '#f4f0e8'), m('plastic', '#d8c8b0')], [ext([[0, .1], [.1, .3], [.12, .7], [.02, 1], [-.08, .7], [-.1, .3]], .006, 0, 0, 0), cap([0, 0, 0], [.01, .95, .004], .008, 1)]);
T('nest', 'nature', .25, ['nest', 'birds nest', 'bird nest'], [m('thatch', '#9a7a4a'), m('plastic', '#a8d0e0')], [tor(.32, .12, 0, .14, 0), cyl(.3, .06, 0, .05, 0), ...[[-.08, 0], [.08, .04], [0, -.08]].map(([x, z]) => ball(.08, x, .14, z, 1, { scale: [1, 1.3, 1] }))]);
T('cloud', 'nature', 1.5, ['cloud', 'clouds', 'raincloud', 'fog'], [m('fabric', '#f4f6f8')], [...[[0, .5, 0, .35], [-.35, .38, 0, .25], [.35, .4, 0, .28], [-.15, .7, 0, .22], [.18, .7, .02, .25]].map(([x, y, z, r]) => sball(r, x, y, z, 0, { scale: [1, 1, .7] }))], { blend: .1 });
T('sun', 'nature', 1, ['sun', 'sunshine', 'star sun'], [m('crystal', '#f8d03a', { glow: 2 })], [ball(.3, 0, .5, 0, 0, { seg: 32 }), ...ring(10, a => cone(.06, .15, Math.cos(a) * .32, .5 + Math.sin(a) * .32, 0, 0, { rot: [0, 0, a - Math.PI / 2] }))]);
T('moon', 'nature', 1, ['moon', 'crescent', 'crescent moon', 'half moon'], [m('stone', '#e8e0c0', { glow: .6 })], [ext(crescent(.48, .42, .3), .22, 0, .5, 0, 0, { rot: [0, 0, .35], bevel: .06 })]);
T('heart', 'toys', .3, ['heart', 'hearts', 'love heart', 'valentine'], [m('plastic', '#e0283c')], [{ puff: Array.from({ length: 48 }, (_, i) => { const t = i / 48 * Math.PI * 2; return [+(Math.sin(t) ** 3 * .5).toFixed(4), +((13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t)) / 32 + .05).toFixed(4)]; }), depth: .3, slot: 0, at: [0, .5, 0] }]);
T('skull', 'treasure', .22, ['skull', 'skulls', 'skull and crossbones', 'cranium'], [m('plastic', '#ece4cc'), m('plastic', '#241e1a')], [
  sball(.4, 0, .6, 0, 0, { scale: [.92, .95, 1.08] }), sbox(.44, .26, .36, 0, .26, .12, 0, { round: .1 }), sball(.13, -.15, .5, .38, 0, { cut: true }), sball(.13, .15, .5, .38, 0, { cut: true }),
  sball(.06, 0, .34, .46, 0, { cut: true, scale: [1, 1.4, 1] }), ball(.1, -.15, .5, .3, 1), ball(.1, .15, .5, .3, 1), ball(.045, 0, .34, .38, 1),
  ...[-.12, -.04, .04, .12].map(x => box(.06, .09, .04, x, .16, .3, 0, { round: .012 }))], { blend: .05 });
T('ghost', 'toys', .8, ['ghost', 'ghosts', 'spook', 'spectre', 'specter', 'phantom', 'spirit'], [m('plastic', '#f2f4f8', { transparent: true, opacity: .85 }), m('plastic', '#1a1a1c')], [
  sball(.34, 0, .64, 0, 0, { scale: [1, 1.05, 1] }), scap([0, .62, 0], [0, .26, 0], .35), ...ring(7, a => sball(.11, Math.cos(a) * .3, .16, Math.sin(a) * .3, 0, { scale: [1, 1.3, 1] })),
  sball(.08, -.36, .55, .12, 0, { scale: [1.6, .7, .8] }), sball(.08, .36, .55, .12, 0, { scale: [1.6, .7, .8] }),
  ball(.065, -.12, .74, .33, 1, { scale: [1, 1.4, .6] }), ball(.065, .12, .74, .33, 1, { scale: [1, 1.4, .6] }), ball(.075, 0, .54, .345, 1, { scale: [1, 1.3, .6] })], { blend: .1 });
T('sandcastle', 'places', .6, ['sandcastle', 'sand castle', 'sandcastles'], [m('sand', '#e0c48a'), m('fabric', '#e0283c'), m('brushed', '#c8ced6')], [
  sbox(.9, .3, .7, 0, .15, 0, 0, { round: .04 }), ...[[-.3, -.2], [.3, -.2], [-.3, .2], [.3, .2]].flatMap(([x, z]) => [cylT(.12, .15, .35, x, .47, z), ...ring(5, a => box(.06, .07, .06, x + Math.cos(a) * .1, .67, z + Math.sin(a) * .1))]),
  cylT(.17, .22, .5, 0, .55, 0), ...ring(6, a => box(.08, .08, .08, Math.cos(a) * .15, .84, Math.sin(a) * .15)), cyl(.008, .3, 0, .95, 0, 2), ext([[0, 0], [.16, -.05], [0, -.1]], .01, .005, 1.08, 0, 1)], { blend: .02 });
T('star', 'nature', .3, ['star', 'stars', 'shooting star', 'starfruit'], [m('crystal', '#f8d03a', { glow: 1.4 })], [{ puff: star(5, .5, .22), depth: .18, slot: 0, at: [0, .5, 0] }]);
T('rainbow', 'nature', 2, ['rainbow', 'rainbows'], [m('paint', '#e8343a'), m('paint', '#f2c43a'), m('paint', '#2a8a3a'), m('paint', '#2a6ab8')], [0, 1, 2, 3].map(i => tor(.48 - i * .06, .03, 0, 0, 0, i, { rot: [-Math.PI / 2, 0, 0], arc: Math.PI, tubSeg: 32 })));
T('snowman', 'nature', 1.4, ['snowman', 'snow man', 'snowmen', 'snowball'], [m('snow', '#f4f6f8'), m('plastic', '#e87a1a'), m('plastic', '#1a1a1c'), m('fabric', '#c8243a')], [
  sball(.3, 0, .3, 0), sball(.22, 0, .68, 0), sball(.16, 0, .98, 0), cone(.04, .18, 0, 1, .14, 1, { rot: [Math.PI / 2, 0, 0] }), ball(.02, -.06, 1.04, .14, 2), ball(.02, .06, 1.04, .14, 2), cyl(.12, .18, 0, 1.18, 0, 2), cyl(.18, .02, 0, 1.1, 0, 2),
  tor(.17, .045, 0, .84, 0, 3), ...[.72, .62, .52].map(y => ball(.025, 0, y, .21, 2))], { blend: .04 });
T('volcano', 'nature', 3, ['volcano', 'volcanoes', 'mountain', 'mountains', 'hill', 'peak'], [m('stone', '#5a4a40'), m('crystal', '#f04a1a', { glow: 2.2 }), m('snow', '#f4f6f8')], [lathe([[0, 0], [.5, 0], [.4, .2], [.22, .55], [.12, .62], [.08, .58], [0, .58]], 0, { seg: 24 }), cyl(.08, .04, 0, .6, 0, 1), sball(.06, .1, .52, .08, 1)]);
T('iceberg', 'nature', 2, ['iceberg', 'glacier', 'ice', 'ice block', 'ice cube'], [m('crystal', '#c8e8f4')], [
  cone(.48, .75, 0, .37, 0, 0, { seg: 6, rot: [0, .3, .05] }), cone(.34, .5, .3, .25, .12, 0, { seg: 5, rot: [.1, .9, -.12] }), cone(.3, .42, -.32, .21, -.05, 0, { seg: 5, rot: [-.08, 1.7, .1] }),
  cyl(.62, .1, 0, .05, 0, 0, { seg: 7, rot: [0, .2, 0] }), cone(.18, .34, .12, .55, -.2, 0, { seg: 4, rot: [.2, .4, .3] })]);
T('crystal ball', 'nature', .25, ['crystal ball', 'magic orb', 'snow globe', 'marble'], [m('crystal', '#a8d8f8', { glow: .8 }), m('brushed', '#c8a040')], [ball(.38, 0, .58, 0, 0, { seg: 32 }), lathe([[0, 0], [.35, 0], [.32, .1], [.2, .25], [0, .25]], 1)]);
T('island', 'nature', 4, ['island', 'desert island', 'beach'], [m('sand', '#e2c88a'), m('bark', '#7a5a3a'), m('fabric', '#3f8a35')], [S(ball(.5, 0, 0, 0, 0, { scale: [1, .3, .8] })), cap([0, .1, 0], [.12, .75, 0], .03, 1), ...ring(5, a => ext([[0, 0], [.3, .05], [.35, -.02]], .01, .12, .75, 0, 2, { rot: [0, -a, -.35] }))]);
T('tree house', 'nature', 3, ['treehouse', 'tree house'], [m('bark', '#5a3a22'), m('planks', '#a87a4a'), m('fabric', '#3a7a2a'), m('paint', '#8a2a1a')], [
  cylT(.07, .11, .95, 0, .47, 0), cap([0, .5, 0], [-.25, .85, .05], .035), cap([0, .6, 0], [.22, .95, -.08], .03),
  box(.56, .03, .46, 0, .6, 0, 1), box(.36, .26, .3, 0, .76, 0, 1), box(.1, .16, .01, .05, .7, .155, 0), ext([[-.24, 0], [.24, 0], [0, .17]], .38, 0, .89, -.19, 3, { bevel: .01 }),
  ...[-.08, .08].map(x => box(.022, .6, .022, x + .2, .3, .26, 1, { rot: [-.15, 0, 0] })), ...[.1, .2, .3, .4, .5].map(y => box(.18, .018, .018, .2, y, .27 - y * .15, 1)),
  sball(.32, -.08, 1.25, -.05, 2), sball(.26, .24, 1.18, .02, 2), sball(.24, -.3, 1.1, .08, 2), sball(.22, .05, 1.42, .05, 2)], { blend: .04 });

// ================================================================ clothes and things worn
T('top hat', 'clothes', .3, ['top hat', 'hat', 'magician hat', 'stovepipe hat', 'bowler hat'], [m('fabric', '#1a1a1e'), m('fabric', '#c8243a')], [cyl(.3, .7, 0, .4, 0, 0, { seg: 32 }), cyl(.5, .04, 0, .02, 0, 0, { seg: 32 }), cyl(.305, .1, 0, .12, 0, 1, { seg: 32 })]);
T('cap', 'clothes', .25, ['cap', 'baseball cap', 'beanie', 'woolly hat'], [m('fabric', '#2a5ab8'), m('fabric', '#f4f4f4')], [
  R(lathe(smooth([[0, .56], [.2, .54], [.35, .44], [.43, .26], [.45, .08], [.44, .06], [0, .06]]), 0, { seg: 36 })), ball(.035, 0, .565, 0, 0, { scale: [1, .5, 1] }),
  { puff: [...Array.from({ length: 13 }, (_, i) => { const a = Math.PI * i / 12; return [-.4 * Math.cos(a), -(.32 + .32 * Math.sin(a))]; })], depth: .04, slot: 0, rot: [-Math.PI / 2 + .12, 0, 0], at: [0, .1, 0] }]);
T('cowboy hat', 'clothes', .45, ['cowboy hat', 'stetson', 'sun hat', 'straw hat', 'sombrero'], [m('leather', '#a8703a'), m('leather', '#3a2414')], [lathe([[0, 0], [.5, 0], [.55, .08], [.5, .05], [.25, .06], [.22, .35], [.12, .4], [0, .34]], 0, { seg: 36 }), tor(.235, .02, 0, .1, 0, 1)]);
T('wizard hat', 'clothes', .5, ['wizard hat', 'witch hat', 'witches hat', 'party hat', 'pointy hat'], [m('fabric', '#2a2a6a'), m('fabric', '#f2c43a')], [cone(.32, .95, 0, .05, 0, 0, { seg: 24, rot: [0, 0, .08] }), cyl(.55, .03, 0, .03, 0, 0, { seg: 32 }), cyl(.33, .08, 0, .08, 0, 1, { seg: 32 }), ...[[.12, .4], [-.1, .55], [.05, .7]].map(([x, y]) => ball(.03, x, y, .2, 1))]);
T('boot', 'clothes', .3, ['boot', 'boots', 'wellington', 'wellies', 'cowboy boot'], [m('leather', '#4a2a14'), m('rubber', '#1a1a1c')], [box(.3, .6, .32, -.1, .45, 0, 0, { round: .08 }), box(.62, .25, .3, .06, .15, 0, 0, { round: .1 }), box(.64, .06, .32, .06, .03, 0, 1, { round: .02 })]);
T('shoe', 'clothes', .3, ['shoe', 'shoes', 'trainer', 'trainers', 'sneaker', 'sneakers', 'slipper', 'sandal'], [m('fabric', '#e8ecf0'), m('rubber', '#f4f4f4'), m('fabric', '#2a5ab8')], [S(box(1, .3, .36, 0, .2, 0, 0, { round: .14 })), S(box(.4, .3, .32, -.25, .38, 0, 0, { round: .12 })), box(1.02, .08, .38, 0, .04, 0, 1, { round: .03 }), box(.3, .02, .2, .05, .36, 0, 2, { rot: [0, 0, .2] })], { blend: .06 });
T('sock', 'clothes', .3, ['sock', 'socks', 'stocking', 'christmas stocking'], [m('stripes', '#c8243a', { stripe: '#f4f4f4', angle: 2, count: 2 })], [{ puff: [[-.18, 1], [.18, 1], [.18, .3], [.45, .1], [.4, -.05], [0, -.05], [-.18, .1]], depth: .14, slot: 0, at: [0, .05, 0] }]);
T('glove', 'clothes', .25, ['wool glove', 'mitten', 'mittens', 'gauntlet'], [m('fabric', '#c8243a')], [{ puff: [[-.25, 0], [.25, 0], [.3, .55], [.45, .6], [.42, .72], [.25, .7], [.2, .95], [-.2, .95], [-.28, .5]], depth: .15, slot: 0 }]);
T('t-shirt', 'clothes', .6, ['t-shirt', 'tshirt', 'shirt', 'jumper', 'sweater', 'clothes'], [m('fabric', '#2a5ab8')], [{ puff: [[-.3, 0], [.3, 0], [.3, .6], [.5, .5], [.6, .65], [.38, .9], [.12, .92], [0, .85], [-.12, .92], [-.38, .9], [-.6, .65], [-.5, .5], [-.3, .6]], depth: .08, slot: 0 }]);
T('trousers', 'clothes', .9, ['trousers', 'jeans', 'pants', 'shorts', 'skirt'], [m('fabric', '#2a4a7a')], [{ puff: [[-.3, 0], [-.05, 0], [0, .6], [.05, 0], [.3, 0], [.25, 1], [-.25, 1]], depth: .1, slot: 0 }]);
T('backpack', 'clothes', .45, ['backpack', 'rucksack', 'school bag', 'satchel', 'handbag', 'purse', 'suitcase', 'luggage', 'briefcase'], [m('fabric', '#c8643a'), m('fabric', '#3a3a3e'), m('brushed', '#c8ced6')], [S(box(.62, .85, .3, 0, .45, 0, 0, { round: .14 })), S(box(.5, .35, .12, 0, .3, .17, 0, { round: .06 })), tor(.12, .03, 0, .92, 0, 1, { rot: [0, 0, 0], arc: Math.PI, scale: [1, 1, 1] }), box(.06, .7, .04, -.18, .5, -.18, 1), box(.06, .7, .04, .18, .5, -.18, 1)], { blend: .03 });
T('glasses', 'clothes', .14, ['glasses', 'spectacles', 'sunglasses', 'goggles', 'shades'], [m('plastic', '#1a1a1c'), GLASS('#2a3440', .6)], [tor(.2, .025, -.24, .5, 0, 0, { rot: [Math.PI / 2, 0, 0] }), tor(.2, .025, .24, .5, 0, 0, { rot: [Math.PI / 2, 0, 0] }), cyl(.19, .01, -.24, .5, 0, 1, { rot: [Math.PI / 2, 0, 0] }), cyl(.19, .01, .24, .5, 0, 1, { rot: [Math.PI / 2, 0, 0] }), box(.1, .025, .02, 0, .55, 0), box(.02, .02, .8, -.44, .52, -.4), box(.02, .02, .8, .44, .52, -.4)], { view: 'xy' });
T('watch', 'clothes', .05, ['watch', 'wristwatch', 'wrist watch', 'smartwatch'], [m('brushed', '#c8ced6'), m('paint', '#f4f2ea'), m('leather', '#3a2414')], [cyl(.25, .1, 0, .5, .1, 0, { rot: [Math.PI / 2, 0, 0], seg: 32 }), cyl(.21, .02, 0, .5, .16, 1, { rot: [Math.PI / 2, 0, 0], seg: 32 }), tor(.42, .05, 0, .5, -.3, 2, { rot: [0, Math.PI / 2, 0], scale: [1, 1, 1] })]);
T('ring', 'clothes', .03, ['ring', 'rings', 'wedding ring', 'diamond ring', 'engagement ring'], [m('brushed', '#e2b84b'), m('crystal', '#e8f4ff', { glow: .4 })], [tor(.35, .07, 0, .42, 0, 0, { rot: [Math.PI / 2, 0, 0], tubSeg: 32 }), R({ ball: .14, at: [0, .86, 0], slot: 1, seg: 6 })]);
T('necklace', 'clothes', .25, ['necklace', 'pendant', 'locket', 'talisman', 'charm'], [m('brushed', '#e2b84b'), m('crystal', '#38a8f0', { glow: .6 })], [tor(.4, .02, 0, .6, 0, 0, { rot: [Math.PI / 2, 0, 0], tubSeg: 40, scale: [1, 1.2, 1] }), R({ ball: .12, at: [0, .12, 0], slot: 1, seg: 6, scale: [1, 1.3, .6] }), cyl(.15, .04, 0, .12, -.01, 0, { rot: [Math.PI / 2, 0, 0] })]);
T('mask', 'clothes', .25, ['mask', 'masks', 'masquerade mask', 'face mask', 'carnival mask'], [m('paint', '#c8243a'), m('brushed', '#e2b84b')], [ext([[-.5, .1], [-.3, .3], [0, .2], [.3, .3], [.5, .1], [.3, -.15], [.05, -.05], [-.05, -.05], [-.3, -.15]], .06, 0, .5, 0, 0, { holes: [around(16, () => .1, -.22, .08), around(16, () => .1, .22, .08)] }), ext([[0, 0], [.1, .3], [.02, .5]], .01, .45, .58, 0, 1)]);
T('crown jewel', 'clothes', .3, ['tiara', 'diadem'], [m('brushed', '#e2b84b'), m('crystal', '#e83a6a', { glow: .4 }), m('crystal', '#e8f0f8')], [
  tor(.4, .03, 0, .06, 0, 0, { tubSeg: 40, arc: Math.PI }),
  ...Array.from({ length: 9 }, (_, i) => { const a = -1.25 + 2.5 * i / 8, h = .55 + .45 * Math.cos(a * 1.25); return ext([[0, 0], [.07, .13 * h], [0, .3 * h], [-.07, .13 * h]], .018, .4 * Math.sin(a), .06, .4 * Math.cos(a), 0, { rot: [-.25, a, 0], bevel: .005 }); }),
  ...Array.from({ length: 9 }, (_, i) => { const a = -1.25 + 2.5 * i / 8, h = .55 + .45 * Math.cos(a * 1.25); return R({ ball: i === 4 ? .065 : .035, at: [.43 * Math.sin(a), .06 + .13 * h * .97, .43 * Math.cos(a)], slot: i === 4 ? 1 : 2, seg: 8 }); })]);
T('scarf', 'clothes', .8, ['scarf', 'tie', 'necktie', 'bow tie', 'ribbon'], [m('stripes', '#c8243a', { stripe: '#2a5ab8' })], [tor(.25, .08, 0, .85, 0, 0, { scale: [1, 1, .6] }), box(.16, .7, .04, .1, .45, .14, 0, { rot: [0, 0, .08], round: .015 }), box(.16, .5, .04, -.08, .55, .16, 0, { rot: [0, 0, -.12], round: .015 })]);

// ================================================================ small buildings and the street
T('tent', 'places', 2.5, ['tent', 'tents', 'camping tent', 'teepee', 'tipi', 'wigwam'], [m('tarp', '#3a7a4a'), m('fabric', '#2a2a2e')], [ext([[-.5, 0], [.5, 0], [0, .6]], 1, 0, 0, 0, 0, { bevel: 0, rot: [0, Math.PI / 2, 0] }), ext([[-.15, 0], [.15, 0], [0, .35]], .02, 0, 0, .505, 1, { rot: [0, Math.PI / 2, 0], at: [.505, 0, 0] })], { tile: .12 });
T('igloo', 'places', 3, ['igloo', 'igloos', 'snow house', 'dome'], [m('snow', '#eef4f8')], [S(ball(.5, 0, 0, 0, 0, { seg: 28 })), S(box(1.2, .6, 1.2, 0, -.3, 0, 0, { cut: true })), S(cyl(.18, .35, .5, .12, 0, 0, { rot: [0, 0, Math.PI / 2] })), S(cyl(.13, .5, .55, .1, 0, 0, { rot: [0, 0, Math.PI / 2], cut: true }))], { blend: .02 });
T('lighthouse', 'places', 15, ['lighthouse', 'light house', 'beacon'], [m('stripes', '#f4f4f4', { stripe: '#c8243a', angle: 2, count: 1 }), m('crystal', '#fff4c0', { glow: 2 }), m('paint', '#2a2c30'), m('stone', '#7a7670')], [lathe([[0, .06], [.17, .06], [.11, .78], [0, .78]], 0, { seg: 28 }), cyl(.08, .1, 0, .84, 0, 1, { seg: 16 }), cone(.11, .1, 0, .89, 0, 2), cyl(.14, .02, 0, .785, 0, 2), cylT(.2, .24, .06, 0, .03, 0, 3)]);
T('windmill', 'places', 12, ['windmill', 'wind mill', 'wind turbine', 'mill'], [m('brick', '#c8b8a0'), m('wood', '#8a5a32'), m('fabric', '#f2ead8'), m('thatch', '#9a7a4a')], [lathe([[0, 0], [.22, 0], [.15, .7], [0, .7]], 0, { seg: 8 }), cone(.18, .2, 0, .7, 0, 3, { seg: 8 }), ...part('blades', [...ring(4, a => ext([[-.04, .05], [.04, .05], [.06, .42], [-.06, .42]], .01, 0, .72, .17, 2, { rot: [0, 0, a + .3] })), cyl(.03, .05, 0, .72, .15, 1, { rot: [Math.PI / 2, 0, 0] })])]);
T('pyramid', 'places', 30, ['pyramid', 'pyramids', 'ziggurat'], [m('sand', '#d8b878')], [cone(.7, .6, 0, 0, 0, 0, { seg: 4, rot: [0, Math.PI / 4, 0] })]);
T('bridge', 'places', 10, ['bridge', 'footbridge', 'arch bridge', 'viaduct'], [m('stone', '#9a948a'), m('wood', '#8a5a32')], [ext([[-.5, 0], [-.35, 0], [-.2, .15], [0, .2], [.2, .15], [.35, 0], [.5, 0], [.5, .26], [-.5, .26]], .25, 0, 0, 0, 0, { holes: [[[-.3, 0], [.3, 0], [.15, .13], [0, .16], [-.15, .13]].map(([x, y]) => [x, y + .002])] }), ...[-.11, .11].map(z => box(1, .05, .02, 0, .32, z, 1)), ...Array.from({ length: 6 }, (_, i) => box(.02, .08, .02, -.45 + i * .18, .29, .11, 1))]);
T('fountain', 'places', 3, ['fountain', 'water fountain', 'birdbath', 'bird bath'], [m('stone', '#b8b4aa'), m('crystal', '#7ac8f0', { glow: .3 })], [lathe([[0, 0], [.5, 0], [.5, .15], [.45, .15], [.45, .05], [0, .05]], 0, { seg: 40 }), cyl(.44, .08, 0, .08, 0, 1, { seg: 40 }), cylT(.06, .1, .45, 0, .28, 0), lathe([[0, .5], [.25, .5], [.27, .58], [0, .55]], 0, { seg: 32 }), cylT(.02, .06, .25, 0, .65, 0, 1)]);
T('statue', 'places', 2.5, ['statue', 'sculpture', 'monument', 'bust'], [m('marble', '#e8e4dc')], [box(.5, .3, .5, 0, .15, 0), sball(.18, 0, .58, 0, 0, { scale: [1, 1.4, .8] }), sball(.11, 0, .88, 0), scap([-.16, .7, 0], [-.3, .9, .05], .045), scap([.16, .7, 0], [.22, .48, .03], .045), scap([-.07, .4, 0], [-.07, .3, 0], .06), scap([.07, .4, 0], [.07, .3, 0], .06)], { blend: .04 });
T('mailbox', 'places', 1.2, ['mailbox', 'postbox', 'post box', 'letterbox', 'pillar box'], [m('paint', '#c8243a'), m('plastic', '#1a1a1c')], [cyl(.18, .7, 0, .35, 0, 0, { seg: 28 }), lathe([[0, .82], [.2, .72], [.18, .7], [0, .7]], 0, { seg: 28 }), box(.18, .03, .02, 0, .6, .18, 1), cyl(.2, .05, 0, .025, 0, 1, { seg: 28 })]);
T('phone box', 'places', 2.5, ['phone box', 'telephone box', 'phone booth', 'telephone booth', 'police box'], [m('paint', '#c8243a'), GLASS('#d8e8f0', .5)], [box(.38, .92, .38, 0, .46, 0, 0, { round: .01 }), ext([[-.2, 0], [.2, 0], [.2, .04], [0, .08], [-.2, .04]], .4, 0, .92, 0), ...[-.08, .08].flatMap(x => [.3, .5, .7].map(y => box(.12, .16, .02, x, y, .19, 1)))]);
T('traffic light', 'places', 3, ['traffic light', 'traffic lights', 'stop light', 'signal'], [m('paint', '#1e2024'), m('crystal', '#f0242a', { glow: 1.6 }), m('crystal', '#f2c43a', { glow: .3 }), m('crystal', '#2ad84a', { glow: .3 })], [cyl(.025, .7, 0, .35, 0), box(.14, .34, .12, 0, .85, 0, 0, { round: .02 }), ball(.04, 0, .95, .06, 1), ball(.04, 0, .85, .06, 2), ball(.04, 0, .75, .06, 3)]);
T('fire hydrant', 'places', .8, ['fire hydrant', 'hydrant', 'fireplug'], [m('paint', '#c8243a'), m('brushed', '#c8ced6')], [cyl(.2, .7, 0, .4, 0, 0, { seg: 24 }), lathe([[0, .95], [.2, .8], [.24, .75], [0, .75]], 0, { seg: 24 }), cyl(.08, .14, .25, .55, 0, 0, { rot: [0, 0, Math.PI / 2] }), cyl(.08, .14, -.25, .55, 0, 0, { rot: [0, 0, Math.PI / 2] }), cyl(.27, .06, 0, .04, 0, 1, { seg: 24 }), cyl(.05, .06, 0, .98, 0, 1, { seg: 5 })]);
T('swing', 'places', 2.5, ['swing', 'swings', 'swing set', 'playground'], [m('paint', '#2a6ab8'), m('gunmetal', '#5a6068'), m('rubber', '#1a1a1c')], [cyl(.025, 1.1, 0, .95, 0, 0, { rot: [0, 0, Math.PI / 2] }), ...[-.5, .5].flatMap(x => [cap([x, .95, 0], [x, 0, .3], .025), cap([x, .95, 0], [x, 0, -.3], .025)]), ...[-.18, .18].flatMap(x => [cap([x - .07, .95, 0], [x - .07, .3, 0], .006, 1), cap([x + .07, .95, 0], [x + .07, .3, 0], .006, 1), box(.18, .02, .1, x, .3, 0, 2)])]);
T('slide', 'places', 2.5, ['slide', 'playground slide', 'water slide'], [m('plastic', '#e8743a'), m('paint', '#2a6ab8')], [box(.25, .03, .2, .1, .4, 0, 0, { rot: [0, 0, -.65], scale: [3.2, 1, 1] }), ...[-.08, .08].map(z => cap([-.4, .7, z], [-.4, 0, z], .02, 1)), ...[.1, .25, .4, .55].map(y => cyl(.012, .16, -.4, y, 0, 1, { rot: [Math.PI / 2, 0, 0] })), box(.12, .02, .18, -.4, .7, 0)]);
T('doghouse', 'places', 1.2, ['doghouse', 'dog house', 'kennel', 'hutch', 'birdhouse', 'bird house', 'shed'], [m('planks', '#c8945a'), m('paint', '#c8243a'), m('paint', '#1a1a1c')], [box(.7, .5, .7, 0, .25, 0), ext([[-.42, 0], [.42, 0], [0, .35]], .76, 0, .5, 0, 1, { bevel: 0 }), ext([[-.14, 0], [.14, 0], [.14, .22], [0, .3], [-.14, .22]], .02, 0, 0, .355, 2)]);
T('arch', 'places', 4, ['archway', 'gateway', 'torii'], [m('stone', '#a8a49a')], [ext([[-.5, 0], [-.3, 0], [-.3, .5], [-.2, .65], [0, .7], [.2, .65], [.3, .5], [.3, 0], [.5, 0], [.5, 1], [-.5, 1]], .3, 0, 0, 0)]);
T('flag', 'places', 3, ['flag', 'flags', 'banner', 'pennant', 'flagpole'], [m('fabric', '#c8243a'), m('brushed', '#c8ced6')], [cyl(.012, 1, 0, .5, 0, 1), ball(.025, 0, 1.01, 0, 1), { puff: [[0, 0], [.45, .02], [.5, .15], [.45, .3], [0, .3]], depth: .02, slot: 0, at: [.01, .68, 0] }]);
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
T('signpost', 'places', 2, ['signpost', 'sign post', 'direction sign', 'finger post', 'stop sign'], [m('wood', '#8a5a32'), m('paint', '#f2ead8')], [box(.06, 1, .06, 0, .5, 0), ext([[-.05, 0], [.35, 0], [.42, .06], [.35, .12], [-.05, .12]], .03, 0, .78, .04, 1), ext([[.05, 0], [-.35, 0], [-.42, .06], [-.35, .12], [.05, .12]], .03, 0, .6, .04, 1, { rot: [0, .3, 0] })]);
// (a picnic table: the top and both benches on two A-frames, all of wood; each board's edge planed in one cut, not
// rounded in two: 108 triangles a board, not 300)
T('bench seat', 'places', 1.8, ['picnic table', 'picnic tables', 'picnic bench', 'garden table'], [m('planks', '#b08050'), m('planks', '#7a5230')], [
  ...[-.24, -.08, .08, .24].map(z => box(1, .04, .15, 0, .72, z, 0, { seg: 1 })), ...[-1, 1].flatMap(s => [.5, .62].map(z => box(1, .04, .11, 0, .44, s * z, 0, { seg: 1 }))),
  ...[-.38, .38].flatMap(x => [box(.05, .82, .08, x, .36, .3, 1, { rot: [-.51, 0, 0], seg: 1 }), box(.05, .82, .08, x, .36, -.3, 1, { rot: [.51, 0, 0], seg: 1 }), box(.05, .06, 1.34, x, .39, 0, 1, { seg: 1 })])]);
T('well bucket', 'places', 2, ['wishing well', 'water well'], [m('stone', '#8a8680'), m('wood', '#7a4e2a'), m('thatch', '#9a7a4a')], [lathe([[.3, 0], [.45, 0], [.45, .4], [.3, .4]], 0, { seg: 20 }), box(.05, .6, .05, -.4, .7, 0, 1), box(.05, .6, .05, .4, .7, 0, 1), cyl(.03, .9, 0, .85, 0, 1, { rot: [0, 0, Math.PI / 2] }), ext([[-.55, 0], [.55, 0], [0, .3]], .6, 0, .98, 0, 2, { bevel: 0 })]);

// ================================================================ space and science fiction
T('ufo', 'space', 4, ['ufo', 'flying saucer', 'space ship', 'alien ship'], [m('brushed', '#b8c0c8'), m('crystal', '#7ad8f0', { glow: .6 }), m('crystal', '#f2f03a', { glow: 1.6 })], [lathe([[0, .3], [.3, .32], [.5, .42], [.3, .55], [0, .56]], 0, { seg: 36 }), S(ball(.18, 0, .58, 0, 1, { scale: [1, .8, 1] })), ...ring(8, a => ball(.035, Math.cos(a) * .44, .42, Math.sin(a) * .44, 2)), ...ring(3, a => cap([Math.cos(a) * .2, .35, Math.sin(a) * .2], [Math.cos(a) * .32, .2, Math.sin(a) * .32], .02))]);
T('planet', 'space', 3, ['planet', 'saturn', 'jupiter', 'mars', 'world planet'], [m('stripes', '#d8a870', { stripe: '#e8d0a8' }), m('crystal', '#c8b890')], [ball(.3, 0, .5, 0, 0, { seg: 36 }), tor(.45, .07, 0, .5, 0, 1, { scale: [1, .12, 1], rot: [.35, 0, .2], tubSeg: 48 })]);
T('satellite', 'space', 3, ['satellite', 'space station', 'probe', 'sputnik'], [m('brushed', '#c8a040'), SCREEN('#2a3a6a'), m('brushed', '#c8ced6')], [box(.25, .25, .25, 0, .5, 0, 0, { round: .02 }), box(.4, .02, .2, -.36, .5, 0, 1), box(.4, .02, .2, .36, .5, 0, 1), lathe([[0, 0], [.12, .06], [.13, .07], [0, .02]], 2, { at: [0, .63, 0] }), cyl(.008, .2, .05, .72, .05, 2)]);
T('astronaut helmet', 'space', .4, ['astronaut helmet', 'space suit', 'spacesuit', 'astronaut'], [m('paint', '#f4f4f4'), m('brushed', '#e2b84b'), m('brushed', '#c8ced6'), m('plastic', '#3a3c42')], [
  S(ball(.42, 0, .56, 0, 0, { seg: 32 })), R(ball(.34, 0, .6, .2, 1, { scale: [1, .78, .75], seg: 32 })), tor(.33, .07, 0, .17, 0, 2), cyl(.33, .12, 0, .07, 0, 2),
  ...[-1, 1].map(sd => cyl(.06, .1, sd * .4, .62, -.02, 3, { rot: [0, 0, Math.PI / 2] }))], { blend: .02 });
T('ray gun', 'space', .3, ['ray gun', 'raygun', 'laser gun', 'laser', 'phaser', 'space gun'], [m('paint', '#c8243a'), m('brushed', '#c8ced6'), m('crystal', '#7af0a0', { glow: 1.6 })], [sball(.2, -.1, .6, 0, 0, { scale: [1.4, 1, 1] }), cyl(.06, .4, .25, .6, 0, 1, { rot: [0, 0, Math.PI / 2] }), ...[.15, .25, .35].map(x => tor(.09, .02, x, .6, 0, 1, { rot: [0, 0, Math.PI / 2] })), ball(.06, .47, .6, 0, 2), box(.12, .35, .1, -.15, .35, 0, 0, { rot: [0, 0, .3], round: .03 })]);
T('asteroid', 'space', 5, ['asteroid', 'meteor', 'meteorite', 'comet'], [m('stone', '#5a5450')], [sball(.45, 0, .45, 0, 0, { scale: [1.2, .9, 1] }), ...[[.3, .7, .2], [-.3, .5, .3], [.1, .3, -.4], [-.2, .8, -.1]].map(([x, y, z]) => sball(.12, x, y, z, 0, { cut: true }))], { blend: .08 });
T('alien', 'space', 1.2, ['alien', 'aliens', 'martian', 'extraterrestrial'], [m('skin', '#7ad84a'), m('plastic', '#1a1a1c')], [sball(.28, 0, .78, 0, 0, { scale: [1, 1.2, 1] }), scap([0, .25, 0], [0, .55, 0], .13), ball(.08, -.1, .82, .22, 1, { scale: [1, 1.5, .6] }), ball(.08, .1, .82, .22, 1, { scale: [1, 1.5, .6] }), scap([-.08, .25, 0], [-.1, 0, 0], .05), scap([.08, .25, 0], [.1, 0, 0], .05), scap([-.14, .5, 0], [-.3, .3, .05], .04), scap([.14, .5, 0], [.3, .3, .05], .04), cap([-.12, 1.08, 0], [-.18, 1.25, 0], .012), cap([.12, 1.08, 0], [.18, 1.25, 0], .012), ball(.03, -.18, 1.26, 0), ball(.03, .18, 1.26, 0)], { blend: .05 });

// ================================================================ treasure, magic and old things
T('coin', 'treasure', .03, ['coin', 'coins', 'gold coin', 'penny', 'token', 'doubloon'], [m('brushed', '#e2b84b')], [
  cyl(.48, .1, 0, .5, 0, 0, { seg: 40, rot: [Math.PI / 2, 0, 0] }), tor(.45, .035, 0, .5, .05, 0, { tubSeg: 40, rot: [Math.PI / 2, 0, 0] }), tor(.45, .035, 0, .5, -.05, 0, { tubSeg: 40, rot: [Math.PI / 2, 0, 0] }),
  ext(star(5, .24, .1, 0, .5), .03, 0, 0, .05, 0, { bevel: .008 }), ext(star(5, .24, .1, 0, .5), .03, 0, 0, -.08, 0, { bevel: .008 })]);
T('pile of coins', 'treasure', .3, ['pile of coins', 'treasure', 'gold', 'hoard', 'loot', 'riches', 'pile of gold', 'treasure pile'], [m('brushed', '#e2b84b'), m('crystal', '#e83a4a', { glow: .3 }), m('crystal', '#3a8ae8', { glow: .3 }), m('brushed', '#a88428')], [
  sball(.44, 0, -.2, 0, 3, { scale: [1, .62, .9] }),
  ...Array.from({ length: 46 }, (_, i) => { const r = .43 * Math.sqrt((i + .5) / 46), a = i * 2.4, x = Math.cos(a) * r, z = Math.sin(a) * r * .9, y = -.2 + .27 * Math.sqrt(Math.max(0, 1 - (r / .44) ** 2)); return cyl(.075, .018, x, Math.max(.009, y + .012), z, 0, { rot: [.45 * Math.sin(i * 1.3), 0, .45 * Math.cos(i * 1.7)], seg: 16 }); }),
  ...[[.42, .2], [-.4, .22]].flatMap(([x, z], k) => Array.from({ length: 5 - k }, (_, i) => cyl(.075, .018, x + .005 * Math.sin(i * 2), .009 + i * .02, z, 0, { seg: 16 }))),
  R({ ball: .07, at: [.06, .1, .1], slot: 1, seg: 6 }), R({ ball: .06, at: [-.18, .07, .2], slot: 2, seg: 6 }), R({ ball: .05, at: [.25, .05, -.12], slot: 1, seg: 6 })], { blend: .02 });
T('magic wand', 'treasure', .35, ['magic wand', 'wand', 'fairy wand', 'rod'], [m('wood', '#3a2414'), m('crystal', '#f8e05a', { glow: 1.6 })], [cylT(.025, .035, .8, 0, .4, 0), { puff: star(5, .14, .06), depth: .04, slot: 1, at: [0, .92, 0] }]);
T('scroll', 'treasure', .35, ['scroll', 'scrolls', 'parchment', 'rolled map'], [m('paint', '#e8d8b0'), m('wood', '#5a3418'), m('fabric', '#a8243a')], [cyl(.12, .8, 0, .12, 0, 0, { rot: [0, 0, Math.PI / 2] }), ...[-.45, .45].map(x => cyl(.04, .1, x, .12, 0, 1, { rot: [0, 0, Math.PI / 2] })), tor(.125, .015, 0, .12, 0, 2, { rot: [0, 0, Math.PI / 2] })]);
T('compass', 'treasure', .08, ['compass', 'pocket watch', 'sundial'], [m('brushed', '#c8a040'), m('paint', '#f4f2ea'), m('paint', '#c8243a'), m('paint', '#2a2c32')], [
  cyl(.45, .12, 0, .06, 0, 0, { seg: 40 }), cyl(.4, .01, 0, .125, 0, 1, { seg: 40 }),
  ext([[0, .32], [.06, 0], [0, -.32], [-.06, 0]], .012, 0, .135, 0, 3, { rot: [-Math.PI / 2, 0, 0], bevel: 0 }), ext([[0, .32], [.06, 0], [0, 0], [-.06, 0]], .014, 0, .137, 0, 2, { rot: [-Math.PI / 2, 0, 0], bevel: 0 }),
  ...ring(4, a => box(.02, .005, .07, Math.cos(a) * .33, .132, Math.sin(a) * .33, 3, { rot: [0, -a, 0] })),
  cyl(.45, .05, 0, .5, -.47, 0, { seg: 40, rot: [Math.PI / 2 - .25, 0, 0] }), cyl(.4, .01, 0, .5, -.44, 1, { seg: 40, rot: [Math.PI / 2 - .25, 0, 0] }), tor(.07, .02, -.5, .1, 0, 0, { rot: [0, 0, Math.PI / 2] })]);
T('horn', 'treasure', .4, ['drinking horn', 'hunting horn', 'war horn', 'tusk', 'antler', 'antlers'], [m('plastic', '#e8dcc0'), m('brushed', '#c8a040')], [tor(.4, .08, 0, .1, 0, 0, { arc: Math.PI * .7, rot: [Math.PI / 2, 0, 0], scale: [1, 1, 1] }), cylT(.11, .1, .08, .4, .1, 0, 1)]);
T('sack of gold', 'treasure', .4, ['sack of gold', 'money bag', 'bag of gold', 'pouch', 'coin purse', 'loot bag'], [m('fabric', '#a8844a'), m('fabric', '#5a3418'), m('brushed', '#e2b84b')], [sball(.35, 0, .35, 0, 0, { scale: [1, .95, 1] }), S(cylT(.08, .16, .2, 0, .72, 0)), S(tor(.1, .03, 0, .66, 0, 1)), S(cone(.16, .14, 0, .8, 0)), ...[[.15, .6], [-.1, .62]].map(([x, z]) => cyl(.06, .015, x, .7, z * .2, 2))], { blend: .06 });
T('bomb', 'treasure', .3, ['bomb', 'cartoon bomb', 'cannon ball bomb', 'firework', 'dynamite'], [m('gunmetal', '#1e2024'), m('fabric', '#c8a06a'), m('crystal', '#f8b030', { glow: 2 })], [ball(.4, 0, .4, 0, 0, { seg: 28 }), cyl(.1, .1, 0, .82, 0), cap([0, .86, 0], [.12, 1, 0], .02, 1), ball(.04, .13, 1.02, 0, 2)]);
T('cannon', 'treasure', 1.5, ['cannon', 'cannons', 'artillery'], [m('gunmetal', '#2a2c30'), m('wood', '#7a4e2a')], [cylT(.1, .14, .8, .05, .45, 0, 0, { rot: [0, 0, Math.PI / 2 + .2] }), ball(.14, -.33, .37, 0), tor(.1, .025, .45, .52, 0, 0, { rot: [0, 0, Math.PI / 2 + .2] }), box(.6, .2, .3, 0, .18, 0, 1), ...[-.25, .25].flatMap(x => [-.18, .18].map(z => cyl(.13, .05, x, .13, z, 1, { rot: [Math.PI / 2, 0, 0] })))]);
T('ship wheel', 'treasure', .9, ['ship wheel', 'helm wheel', 'steering wheel', 'wheel', 'wagon wheel'], [m('wood', '#8a5a32'), m('brushed', '#c8a040')], [tor(.38, .04, 0, .5, 0, 0, { rot: [Math.PI / 2, 0, 0], tubSeg: 40 }), cyl(.08, .08, 0, .5, 0, 1, { rot: [Math.PI / 2, 0, 0] }), ...ring(8, a => cap([0, .5, 0], [Math.cos(a) * .48, .5 + Math.sin(a) * .48, 0], .02))]);
T('totem pole', 'treasure', 5, ['totem pole', 'totem', 'tiki'], [m('wood', '#8a5a32'), m('paint', '#c8243a'), m('paint', '#2a6ab8'), m('paint', '#f2c43a')], [
  cylT(.1, .12, .86, 0, .43, 0, 0, { seg: 16 }),
  ...[.12, .4, .66].flatMap((y, i) => [box(.25, .2, .2, 0, y, 0, 0, { round: .04 }), box(.2, .04, .02, 0, y + .06, .1, 1 + (i % 3)), ...[-1, 1].map(sd => ball(.032, sd * .055, y + .02, .1, 3 - (i % 2))),
    i === 1 ? cone(.035, .14, 0, y - .04, .14, 3, { rot: [Math.PI / 2 + .6, 0, 0] }) : box(.06, .05, .05, 0, y - .03, .11, 2 - (i % 2)), box(.14, .025, .02, 0, y - .08, .1, 1)]),
  ext([[0, 0], [.42, .08], [.38, .14], [.12, .12], [0, .08], [-.12, .12], [-.38, .14], [-.42, .08]], .05, 0, .78, -.02, 1, { bevel: .01 }), cone(.06, .12, 0, .92, .07, 3, { rot: [Math.PI / 2 + .9, 0, 0] })]);
T('lantern light', 'treasure', .35, ['paper lantern', 'chinese lantern', 'oil lamp', 'genie lamp', 'magic lamp'], [m('fabric', '#e8343a', { glow: 1 }), m('paint', '#1e1e22'), m('fabric', '#f2c43a')], [ball(.38, 0, .5, 0, 0, { scale: [1, .85, 1], seg: 24 }), cyl(.2, .06, 0, .86, 0, 1), cyl(.2, .06, 0, .14, 0, 1), cap([0, .1, 0], [0, -.15, 0], .02, 2)]);

// ================================================================ more animals (not the creature kit's)
T('snail', 'animals', .1, ['snail', 'snails', 'slug'], [m('plastic', '#b88a5a'), m('skin', '#a8b07a'), m('plastic', '#1a1a1c')], [S(tor(.18, .14, -.05, .42, 0, 0, { rot: [Math.PI / 2, 0, 0] })), sball(.12, -.05, .42, 0), scap([-.35, .06, 0], [.35, .1, 0], .07, 1), scap([.35, .1, 0], [.4, .3, 0], .07, 1), cap([.38, .3, .03], [.45, .45, .06], .01, 1), cap([.42, .3, -.03], [.5, .45, -.06], .01, 1), ball(.02, .45, .46, .06, 2), ball(.02, .5, .46, -.06, 2)], { blend: .04 });
T('octopus', 'animals', .5, ['octopus', 'squid', 'kraken', 'cuttlefish'], [m('skin', '#d85a8a'), m('plastic', '#1a1a1c')], [sball(.3, 0, .62, 0, 0, { scale: [1, 1.2, 1] }), ...ring(8, a => scap([Math.cos(a) * .12, .38, Math.sin(a) * .12], [Math.cos(a) * .48, .05, Math.sin(a) * .48], .06)), ball(.05, -.1, .64, .26, 1), ball(.05, .1, .64, .26, 1)], { blend: .06 });
T('jellyfish', 'animals', .3, ['jellyfish', 'jelly fish', 'medusa'], [m('plastic', '#e88ad8', { transparent: true, opacity: .65, glow: .4 })], [lathe([[0, 1], [.3, .95], [.45, .75], [.42, .6], [0, .65]], 0, { seg: 28 }), ...ring(7, a => cap([Math.cos(a) * .3, .62, Math.sin(a) * .3], [Math.cos(a) * .35, .05, Math.sin(a) * .35], .02))]);
T('crab', 'animals', .2, ['crab', 'crabs', 'lobster', 'crayfish', 'shrimp', 'prawn'], [m('plastic', '#d8402a'), m('plastic', '#1a1a1c')], [sball(.3, 0, .25, 0, 0, { scale: [1.2, .6, 1] }), ...[-1, 1].flatMap(s => [cap([s * .25, .22, .15], [s * .45, .3, .35], .05), sball(.1, s * .48, .32, .42, 0, { scale: [1, .8, 1.4] }), ...[0, 1, 2].map(i => cap([s * .25, .2, -.05 - i * .08], [s * .55, 0, -.1 - i * .12], .025))]), cap([-.08, .35, .25], [-.1, .45, .3], .015), cap([.08, .35, .25], [.1, .45, .3], .015), ball(.03, -.1, .46, .3, 1), ball(.03, .1, .46, .3, 1)], { blend: .03 });
T('whale', 'animals', 15, ['whale', 'whales', 'dolphin', 'dolphins', 'orca', 'porpoise'], [m('skin', '#3a5a7a'), m('skin', '#d8dce0')], [sball(.35, 0, .4, 0, 0, { scale: [1.5, .8, .8] }), scap([.4, .4, 0], [-.6, .45, 0], .2), S(ext([[0, 0], [.25, .2], [.1, 0], [.25, -.2]], .05, -.75, .48, 0, 0, { rot: [Math.PI / 2, 0, 0] })), S(ext([[0, 0], [.15, .25], [.25, 0]], .04, -.05, .65, 0)), sball(.25, .1, .25, 0, 1, { scale: [1.8, .5, .7] })], { blend: .08 });
T('turtle', 'animals', .4, ['turtle', 'tortoise', 'terrapin'], [m('scales', '#5a7a3a'), m('skin', '#8aa05a'), m('plastic', '#1a1a1c'), m('skin', '#c8b87a')], [
  R(lathe(smooth([[0, .44], [.2, .42], [.36, .32], [.44, .18], [.46, .12], [0, .12]]), 0, { seg: 36, scale: [1.1, 1, .9] })), cylT(.5, .48, .04, 0, .12, 0, 3, { seg: 36, scale: [1.1, 1, .9] }),
  S(cap([.4, .16, 0], [.6, .24, 0], .08, 1)), sball(.1, .62, .25, 0, 1, { scale: [1.2, .9, .9] }), ...[-1, 1].map(sd => ball(.022, .68, .29, sd * .055, 2)),
  ...[[.28, .3], [.28, -.3], [-.3, .28], [-.3, -.28]].map(([x, z]) => S(cap([x * .9, .12, z * .8], [x * 1.05, .04, z * 1.25], .07, 1))), S(cone(.04, .12, -.5, .12, 0, 1, { rot: [0, 0, Math.PI / 2] }))], { blend: .03 });
T('penguin', 'animals', .7, ['penguin', 'penguins', 'puffin'], [m('skin', '#1e2024'), m('skin', '#f4f4f4'), m('plastic', '#f29a2a')], [sball(.3, 0, .38, 0, 0, { scale: [1, 1.3, .9] }), sball(.2, 0, .82, 0), sball(.26, 0, .36, .07, 1, { scale: [.8, 1.2, .8] }), S(cone(.05, .12, 0, .8, .18, 2, { rot: [Math.PI / 2, 0, 0] })), sball(.08, -.12, .02, .1, 2, { scale: [1, .4, 1.5] }), sball(.08, .12, .02, .1, 2, { scale: [1, .4, 1.5] }), sball(.06, -.3, .45, 0, 0, { scale: [.6, 2.5, 1] }), sball(.06, .3, .45, 0, 0, { scale: [.6, 2.5, 1] }), ball(.025, -.07, .86, .17, 0), ball(.025, .07, .86, .17, 0)], { blend: .05 });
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
  ball(.03, .6, .86, .16, 2), ball(.03, .6, .86, -.16, 2), scap([-.55, .7, 0], [-.66, .42, 0], .025)], { blend: .06 });
T('hippo', 'animals', 3.5, ['hippo', 'hippos', 'hippopotamus', 'hippopotamuses'], [m('skin', '#7a6878'), m('skin', '#d89aa0'), m('plastic', '#1a1a1c')], [
  sball(.4, -.08, .45, 0, 0, { scale: [1.55, .95, 1.05] }), sball(.26, .5, .52, 0, 0, { scale: [1, .9, 1] }), sbox(.34, .26, .44, .78, .4, 0, 0, { round: .12 }),
  ...[[.3, .22], [.3, -.22], [-.4, .22], [-.4, -.22]].map(([x, z]) => scap([x, .3, z], [x, .03, z], .13)), sball(.05, .52, .76, .14), sball(.05, .52, .76, -.14),
  ball(.035, .66, .66, .13, 2), ball(.035, .66, .66, -.13, 2), ball(.03, .95, .5, .07, 2), ball(.03, .95, .5, -.07, 2), sbox(.06, .03, .36, .95, .3, 0, 1, { round: .015 }), scap([-.6, .5, 0], [-.7, .38, 0], .03)], { blend: .07 });
T('rhino', 'animals', 3.5, ['rhino', 'rhinos', 'rhinoceros', 'rhinoceroses'], [m('skin', '#8c8a86'), m('plastic', '#d8d0bc'), m('plastic', '#1a1a1c')], [
  sball(.38, -.08, .55, 0, 0, { scale: [1.55, .95, .95] }), sball(.2, .5, .6, 0, 0, { scale: [1.5, .85, .85] }), sbox(.2, .2, .26, .78, .5, 0, 0, { round: .08 }),
  ...[[.3, .2], [.3, -.2], [-.4, .2], [-.4, -.2]].map(([x, z]) => scap([x, .4, z], [x, .03, z], .1)), cone(.06, .3, .88, .6, 0, 1, { rot: [0, 0, -.35] }), cone(.04, .14, .72, .68, 0, 1, { rot: [0, 0, -.25] }),
  sbox(.03, .1, .06, .45, .86, .1, 0, { round: .015 }), sbox(.03, .1, .06, .45, .86, -.1, 0, { round: .015 }), ball(.025, .62, .66, .12, 2), ball(.025, .62, .66, -.12, 2), scap([-.6, .62, 0], [-.68, .4, 0], .025)], { blend: .06 });
T('lion', 'animals', 2, ['lion', 'lions', 'lioness', 'lionesses'], [m('fabric', '#d6a14a'), m('fabric', '#8a4a1a'), m('plastic', '#1a1a1c')], [
  sball(.28, -.05, .58, 0, 0, { scale: [1.6, .85, .85] }), ...[[.3, .13], [.3, -.13], [-.38, .13], [-.38, -.13]].map(([x, z]) => scap([x, .5, z], [x, .04, z], .065)),
  sball(.25, .46, .78, 0, 1, { scale: [.7, 1, 1] }), sball(.17, .56, .78, 0), sball(.09, .7, .71, 0, 0, { scale: [1, .8, 1] }), sball(.05, .56, .94, .11), sball(.05, .56, .94, -.11),
  ball(.025, .69, .82, .07, 2), ball(.025, .69, .82, -.07, 2), ball(.03, .79, .73, 0, 2), scap([-.48, .62, 0], [-.78, .4, 0], .025), sball(.05, -.8, .38, 0, 1)], { blend: .05 });
T('tiger', 'animals', 2.5, ['tiger', 'tigers', 'tigress', 'leopard', 'cheetah', 'jaguar', 'panther'], [m('stripes', '#e07a1a', { stripe: '#1a1410' }), m('fabric', '#f2ead8'), m('plastic', '#1a1a1c')], [
  sball(.27, -.05, .55, 0, 0, { scale: [1.7, .8, .8] }), ...[[.3, .12], [.3, -.12], [-.4, .12], [-.4, -.12]].map(([x, z]) => scap([x, .48, z], [x, .04, z], .06)),
  sball(.16, .55, .72, 0), sball(.08, .69, .66, 0, 1, { scale: [1, .8, 1.1] }), sball(.045, .52, .87, .1), sball(.045, .52, .87, -.1),
  ball(.022, .68, .76, .065, 2), ball(.022, .68, .76, -.065, 2), ball(.025, .76, .68, 0, 2), scap([-.5, .58, 0], [-.85, .5, 0], .03), scap([-.85, .5, 0], [-.95, .65, 0], .028)], { blend: .05 });
T('monkey', 'animals', .6, ['monkey', 'monkeys', 'chimp', 'chimpanzee', 'ape', 'gorilla', 'baboon', 'orangutan'], [m('fabric', '#6a4426'), m('fabric', '#e0b48a'), m('plastic', '#1a1a1c')], [
  sball(.22, 0, .38, 0, 0, { scale: [.9, 1.15, .8] }), sball(.17, 0, .76, .02), sball(.135, 0, .75, .12, 1, { scale: [1.15, 1, .6] }), sball(.06, -.18, .8, 0, 1), sball(.06, .18, .8, 0, 1),
  scap([-.17, .55, 0], [-.24, .26, .13], .05), scap([.17, .55, 0], [.24, .26, .13], .05), scap([-.1, .22, .04], [-.16, .05, .2], .06), scap([.1, .22, .04], [.16, .05, .2], .06),
  scap([0, .2, -.15], [.18, .12, -.35], .03), scap([.18, .12, -.35], [.3, .3, -.4], .028), ball(.024, -.05, .79, .2, 2), ball(.024, .05, .79, .2, 2), ball(.018, 0, .69, .2, 2, { scale: [1.6, .6, 1] })], { blend: .05 });
T('sheep', 'animals', 1.2, ['sheep', 'lamb', 'ram', 'goat', 'llama', 'alpaca'], [m('fabric', '#f0ece0'), m('skin', '#2a2624')], [...[[0, .55, 0], [-.25, .55, .1], [.25, .55, -.1], [0, .7, .05], [-.15, .7, -.12], [.15, .72, .12]].map(([x, y, z]) => sball(.26, x, y, z)), sball(.14, .48, .72, 0, 1, { scale: [1.3, 1, 1] }), ...[[.25, .14], [.25, -.14], [-.25, .14], [-.25, -.14]].map(([x, z]) => cap([x, .4, z], [x, 0, z], .035, 1))], { blend: .06 });
T('horse figure', 'animals', 2, ['donkey', 'zebra', 'unicorn', 'giraffe', 'camel'], [m('fabric', '#a8703a'), m('fabric', '#3a2414')], [sbox(.8, .32, .3, 0, .78, 0, 0, { round: .14 }), scap([.38, .85, 0], [.55, 1.2, 0], .1), sbox(.32, .14, .14, .66, 1.24, 0, 0, { round: .06, rot: [0, 0, -.5] }), ...[[.3, .1], [.3, -.1], [-.3, .1], [-.3, -.1]].map(([x, z]) => cap([x, .7, z], [x, 0, z], .045)), sbox(.06, .35, .04, .45, 1.1, 0, 1, { rot: [0, 0, -.5] }), cap([-.42, .85, 0], [-.55, .5, 0], .03, 1)], { blend: .05 });

// ================================================================ what players ask for in games: traps, pickups, goals, gear, beasts
const PI = Math.PI;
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
T('fishing rod', 'sports', 2, ['fishing rod', 'fishing pole', 'rod and reel', 'fishing line'], [m('carbon', '#1a1a1c'), m('brushed', '#c8ced6'), m('wood', '#c8a06a'), m('plastic', '#e0282a'), m('fabric', '#f4f4f4')], [
  cap([0, .02, 0], [.22, 1, 0], .012), cap([0, .02, 0], [.045, .22, 0], .022, 2), cyl(.06, .05, .07, .26, .05, 1, { rot: [PI / 2, 0, 0] }), cap([.22, 1, 0], [.42, .3, 0], .002, 4), ball(.035, .42, .28, 0, 3)]);
T('submarine', 'places', 30, ['submarine', 'submarines', 'sub', 'u boat', 'u-boat'], [m('hull', '#3a4048'), m('gunmetal', '#2a2c30'), GLASS('#9ad0e0', .6)], [
  cap([-.42, .22, 0], [.42, .22, 0], .18), box(.24, .2, .1, .08, .44, 0, 0, { round: .04 }), cap([.12, .52, 0], [.12, .64, 0], .012, 1), cap([.12, .64, 0], [.18, .64, 0], .012, 1),
  ...ring(3, a => box(.02, .14, .05, -.64, .22 + Math.cos(a) * .07, Math.sin(a) * .07, 1, { rot: [a, 0, 0] })), S(ext([[0, 0], [.14, 0], [.06, .1]], .3, -.5, .22, 0, 1, { rot: [PI / 2, 0, 0], bevel: 0 })),
  ...[-.2, 0, .2].flatMap(x => [ball(.035, x, .26, .17, 2), ball(.035, x, .26, -.17, 2)])]);
T('first aid kit', 'home', .4, ['first aid kit', 'first aid', 'medkit', 'med kit', 'medikit', 'health pack', 'health kit', 'medical kit', 'medpack'], [m('plastic', '#f4f2ee'), m('plastic', '#d8282a')], [
  box(.8, .55, .32, 0, .3, 0, 0, { round: .06 }), box(.3, .09, .02, 0, .32, .165, 1), box(.09, .3, .02, 0, .32, .165, 1), tor(.13, .028, 0, .58, 0, 1, { arc: PI, rot: [-PI / 2, 0, 0] }), box(.82, .03, .34, 0, .44, 0, 1, { round: .01 })]);
T('syringe', 'home', .15, ['syringe', 'injection', 'vaccine', 'hypodermic'], [GLASS('#e8f0f4', .4), m('plastic', '#3ac8e8', { transparent: true, opacity: .8 }), m('brushed', '#c8ced6'), m('plastic', '#f4f4f4')], [
  cyl(.08, .55, 0, .48, 0), cyl(.065, .32, 0, .37, 0, 1), cylT(.02, .06, .05, 0, .19, 0, 3), cap([0, .19, 0], [0, 0, 0], .006, 2), cap([0, .75, 0], [0, .95, 0], .015, 3), cyl(.07, .02, 0, .95, 0, 3), box(.24, .02, .03, 0, .76, 0, 3)]);
T('ammo box', 'tools', .4, ['ammo box', 'ammo crate', 'ammo', 'ammunition', 'ammo pack', 'bullets', 'bullet box'], [m('paint', '#4a5a32'), m('gunmetal', '#2a2c30'), m('paint', '#e8c020'), m('brushed', '#d4a537')], [
  box(.9, .5, .4, 0, .25, 0, 0, { round: .03 }), box(.92, .06, .42, 0, .5, 0, 1), cap([-.15, .58, 0], [.15, .58, 0], .02, 1), box(.5, .07, .02, 0, .3, .2, 2), ...[-.3, .3].map(x => box(.06, .1, .04, x, .44, .21, 1))]);
T('jetpack', 'space', .6, ['jetpack', 'jet pack', 'rocket pack', 'rocket backpack'], [m('brushed', '#c8ced6'), m('leather', '#3a2a1a'), m('gunmetal', '#2a2c30'), m('crystal', '#f8a030', { glow: 2.5 })], [
  ...[-1, 1].flatMap(s => [cap([s * .15, .5, 0], [s * .15, .95, 0], .13), cylT(.06, .09, .1, s * .15, .32, 0, 2), S(cone(.07, .26, s * .15, .3, 0, 3, { rot: [PI, 0, 0] }))]), box(.5, .55, .08, 0, .72, .16, 1, { round: .03 }), box(.12, .3, .1, 0, .72, 0, 2)]);
T('hoverboard', 'toys', 1, ['hoverboard', 'hover board', 'flying skateboard', 'hover skateboard'], [m('paint', '#e8478a'), m('gunmetal', '#2a2c30'), m('crystal', '#4ad8ff', { glow: 2 })], [
  box(1, .05, .3, 0, .3, 0, 0, { round: .02 }), ...[-.32, .32].flatMap(x => [cyl(.1, .05, x, .255, 0, 1), cyl(.08, .012, x, .225, 0, 2)]), box(.7, .012, .04, 0, .33, 0, 2)]);
T('laser sword', 'treasure', 1.1, ['laser sword', 'energy sword', 'plasma sword', 'light sword', 'beam sword', 'lightsaber', 'light saber', 'laser blade'], [m('brushed', '#c8ced6'), m('crystal', '#4ad8ff', { glow: 3 }), m('gunmetal', '#2a2c30')], [
  cyl(.04, .28, 0, .14, 0), ...[.06, .12, .18].map(y => cyl(.043, .02, 0, y, 0, 2)), cylT(.05, .042, .05, 0, .3, 0), cap([0, .32, 0], [0, 1.1, 0], .028, 1)]);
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
T('finish line', 'places', 6, ['finish line', 'finishing line', 'start line', 'starting line', 'finish banner', 'finish arch', 'race finish', 'start gate'], [m('paint', '#e8ecf0'), m('fabric', '#18181c'), m('fabric', '#f4f4f4')], [
  ...[-1, 1].map(s => cyl(.02, .9, s * .5, .45, 0)), box(1.04, .2, .015, 0, .84, 0, 1, { round: .003 }),
  ...Array.from({ length: 20 }, (_, i) => box(.1, .1, .02, -.45 + (i % 10) * .1, .89 - Math.floor(i / 10) * .1, 0, (i + Math.floor(i / 10)) % 2 ? 1 : 2, { round: 0 })), box(1, .004, .06, 0, .002, 0, 2)]);
T('goal', 'sports', 4, ['goal', 'goals', 'football goal', 'soccer goal', 'goal posts', 'goalposts', 'hockey goal', 'goal net'], [m('paint', '#f4f4f4'), m('fabric', '#f4f4f4', { transparent: true, opacity: .45 })], [
  cap([-.5, 0, 0], [-.5, .5, 0], .02), cap([.5, 0, 0], [.5, .5, 0], .02), cap([-.5, .5, 0], [.5, .5, 0], .02), cap([-.5, .5, -.25], [.5, .5, -.25], .012), cap([-.5, 0, -.35], [.5, 0, -.35], .012),
  box(1, .004, .25, 0, .5, -.125, 1), box(1, .52, .004, 0, .25, -.3, 1, { rot: [-.2, 0, 0] }), ...[-1, 1].map(s => box(.004, .5, .3, s * .5, .25, -.15, 1))]);
T('target', 'sports', 1, ['target', 'targets', 'archery target', 'bullseye', 'bulls eye', 'dartboard', 'dart board', 'practice target', 'shooting target'], [m('fabric', '#f4f2ee'), m('fabric', '#d8282a'), m('wood', '#7a4e2a')], [
  ...[[.42, .05, 0], [.32, .055, 1], [.22, .06, 0], [.11, .065, 1]].map(([r, d, s]) => cyl(r, d, 0, .55, 0, s, { rot: [PI / 2, 0, 0], seg: 40 })),
  cap([0, .7, -.04], [0, 0, -.35], .025, 2), cap([-.2, .4, -.04], [-.35, 0, .05], .025, 2), cap([.2, .4, -.04], [.35, 0, .05], .025, 2)]);
T('pearl', 'treasure', .2, ['pearl', 'pearls', 'pearl in a clam', 'clam with a pearl', 'oyster pearl'], [m('plastic', '#c8a8b8'), m('plastic', '#f6f2ee', { rough: .15, clear: 1 })], [
  ball(.42, 0, .14, 0, 0, { scale: [1, .32, .9] }), ball(.42, 0, .2, -.32, 0, { scale: [1, .32, .9], rot: [-1, 0, 0] }), ball(.12, 0, .3, .04, 1, { seg: 28 })]);
T('scorpion', 'animals', .2, ['scorpion', 'scorpions'], [m('skin', '#3a2418'), m('plastic', '#1a1a1c')], [
  sball(.2, 0, .18, .1, 0, { scale: [1, .5, 1.4] }), ...[0, 1, 2, 3, 4].map(i => { const p = j => [0, .18 + Math.sin(j * .55) * .42, -.12 - Math.sin(j * .55 + .6) * .3 + j * .02]; return scap(p(i), p(i + 1), .065 - i * .007); }),
  S(cone(.035, .12, 0, .58, .12, 0, { rot: [2.4, 0, 0] })), ...[-1, 1].flatMap(s => [scap([s * .12, .17, .32], [s * .25, .17, .5], .04), sball(.08, s * .27, .17, .58, 0, { scale: [1, .6, 1.5] }), ...[0, 1, 2, 3].map(i => cap([s * .15, .15, .2 - i * .1], [s * .38, 0, .25 - i * .14], .018))]),
  ball(.02, -.05, .26, .38, 1), ball(.02, .05, .26, .38, 1)], { blend: .04 });
T('t rex', 'animals', 6, ['t rex', 'trex', 't-rex', 'tyrannosaurus', 'tyrannosaurus rex', 'dinosaur', 'dinosaurs', 'dino', 'raptor', 'velociraptor'], [m('skin', '#4a7a3a'), m('skin', '#c8c08a'), m('plastic', '#f4f0e0'), m('plastic', '#1a1a1c')], [
  sball(.24, 0, .58, 0, 0, { scale: [1.5, 1, .9] }), scap([.25, .66, 0], [.42, .86, 0], .13), sbox(.34, .17, .2, .56, .92, 0, 0, { round: .07 }), sbox(.26, .06, .16, .55, .81, 0, 0, { round: .03 }),
  scap([-.3, .62, 0], [-.75, .5, 0], .14), scap([-.75, .5, 0], [-1.05, .42, 0], .06), ...[-1, 1].flatMap(z => [scap([-.05, .52, z * .14], [.02, .28, z * .16], .11), scap([.02, .28, z * .16], [-.04, .04, z * .16], .06), sbox(.16, .04, .1, .03, .02, z * .16, 0, { round: .02 }), scap([.28, .6, z * .1], [.38, .52, z * .14], .025)]),
  sball(.18, .1, .5, 0, 1, { scale: [1.3, .9, .7] }), ...[.45, .52, .59, .66].map(x => S(cone(.012, .04, x, .85, .075, 2, { rot: [PI, 0, 0] }))), ...[.45, .52, .59, .66].map(x => S(cone(.012, .04, x, .85, -.075, 2, { rot: [PI, 0, 0] }))), ball(.025, .58, 1.0, .09, 3), ball(.025, .58, 1.0, -.09, 3)], { blend: .05 });
T('long neck dinosaur', 'animals', 15, ['brontosaurus', 'diplodocus', 'brachiosaurus', 'apatosaurus', 'sauropod', 'long neck dinosaur', 'long necked dinosaur'], [m('skin', '#6a7a5a'), m('skin', '#b8b098'), m('plastic', '#1a1a1c')], [
  sball(.3, 0, .55, 0, 0, { scale: [1.5, 1, 1] }), scap([.3, .65, 0], [.55, 1.0, 0], .12), scap([.55, 1.0, 0], [.62, 1.25, 0], .08), sball(.07, .68, 1.27, 0, 0, { scale: [1.5, .9, .9] }),
  scap([-.35, .6, 0], [-.8, .45, 0], .11), scap([-.8, .45, 0], [-1.1, .3, 0], .04), ...[[.25, .18], [.25, -.18], [-.25, .18], [-.25, -.18]].map(([x, z]) => scap([x, .45, z], [x, .03, z], .09)), sball(.22, 0, .42, 0, 1, { scale: [1.4, .6, .8] }), ball(.018, .72, 1.3, .05, 2), ball(.018, .72, 1.3, -.05, 2)], { blend: .06 });
T('griffin', 'animals', 2.5, ['griffin', 'griffins', 'gryphon', 'griffon', 'hippogriff'], [m('fabric', '#c89a5a'), m('fabric', '#f2ede2'), m('plastic', '#e8b030'), m('fabric', '#7a5a3a'), m('plastic', '#1a1a1c')], [
  sball(.26, -.05, .55, 0, 0, { scale: [1.6, .85, .85] }), ...[[.3, .12], [.3, -.12], [-.38, .12], [-.38, -.12]].map(([x, z]) => scap([x, .48, z], [x, .04, z], .06)), ...[.12, -.12].map(z => sball(.05, .33, .03, z, 2, { scale: [1.4, .6, 1] })),
  scap([.3, .62, 0], [.48, .86, 0], .12, 1), sball(.13, .52, .92, 0, 1), S(cone(.05, .14, .68, .88, 0, 2, { rot: [0, 0, -2.1] })), scap([-.45, .58, 0], [-.8, .42, 0], .025), sball(.05, -.82, .4, 0, 3),
  ...[-1, 1].map(s => S(ext(loop([[0, 0], [.15, .3], [-.05, .7], [-.3, .62], [-.45, .38], [-.25, .12]], 2), .035, .05, .66, s * .16, 3, { rot: [s * .55, 0, 0] }))), ball(.022, .6, .97, .07, 4), ball(.022, .6, .97, -.07, 4)], { blend: .05 });
T('hydra', 'animals', 5, ['hydra', 'hydras', 'three headed dragon', 'many headed dragon', 'three headed snake', 'multi headed dragon'], [m('scales', '#3a7a4a'), m('skin', '#c8c08a'), m('plastic', '#f8d030')], [
  sball(.32, 0, .45, 0, 0, { scale: [1.3, .9, 1] }), scap([-.35, .4, 0], [-.85, .2, 0], .1), scap([-.85, .2, 0], [-1.05, .15, .1], .04), ...[[-.5, 0], [0, 0], [.5, 0]].map(([z]) => z).flatMap((z, i) => {
    const tip = [.55, 1.05 + (i === 1 ? .15 : 0), z * .9]; return [scap([.2, .6, z * .4], [.4, .85, z * .7], .09), scap([.4, .85, z * .7], tip, .07), sbox(.22, .1, .12, tip[0] + .08, tip[1] + .02, tip[2], 0, { round: .04 }), ball(.022, tip[0] + .1, tip[1] + .08, tip[2] + .05, 2), ball(.022, tip[0] + .1, tip[1] + .08, tip[2] - .05, 2)];
  }), ...[[.2, .2], [.2, -.2], [-.25, .2], [-.25, -.2]].map(([x, z]) => scap([x, .35, z], [x, .03, z], .08)), sball(.24, .05, .35, 0, 1, { scale: [1.2, .6, .8] })], { blend: .05 });
T('katana', 'treasure', 1, ['katana', 'katanas', 'samurai sword', 'japanese sword', 'ninja sword', 'tachi'], [m('brushed', '#d8dde2'), m('gunmetal', '#2a2c30'), m('fabric', '#1a1a24'), m('brushed', '#c8a040')], [
  ext([...Array.from({ length: 9 }, (_, i) => { const t = i / 8; return [-.016 + .05 * t * t, .3 + .68 * t]; }), [.04, 1.0], ...Array.from({ length: 9 }, (_, i) => { const t = 1 - i / 8; return [.02 + .05 * t * t - .004 * t, .3 + .66 * t]; })], .008, 0, 0, 0, 0, { bevel: .003 }),
  cyl(.06, .015, 0, .29, 0, 1, { scale: [1, 1, .8] }), cylT(.022, .026, .26, 0, .15, 0, 2), cyl(.026, .02, 0, .02, 0, 3), cyl(.027, .02, 0, .27, 0, 3)]);
T('scythe', 'tools', 1.8, ['scythe', 'scythes', 'sickle', 'reaper scythe', 'grim reaper scythe'], [m('wood', '#5a3a22'), m('gunmetal', '#4a4e54')], [
  cap([0, 0, 0], [.06, 1, 0], .02), cap([.03, .5, 0], [.12, .52, 0], .015), ext(loop([[.07, .99], [-.15, 1.01], [-.38, .93], [-.54, .74], [-.36, .85], [-.14, .9], [.07, .93]]), .012, 0, 0, 0, 1, { bevel: .004 })]);
T('crossbow', 'treasure', .8, ['crossbow', 'crossbows', 'cross bow', 'arbalest'], [m('wood', '#6a4426'), m('gunmetal', '#3a3c40'), m('fabric', '#e8e0d0'), m('brushed', '#c8ced6')], [
  box(.8, .07, .06, 0, .5, 0, 0, { round: .02 }), box(.07, .18, .05, -.18, .4, 0, 0, { round: .02, rot: [0, 0, .25] }), cap([.35, .5, 0], [.25, .5, .38], .02, 1), cap([.35, .5, 0], [.25, .5, -.38], .02, 1),
  cap([.25, .5, .38], [.04, .52, 0], .004, 2), cap([.25, .5, -.38], [.04, .52, 0], .004, 2), cap([.04, .55, 0], [.48, .55, 0], .009, 3), S(cone(.018, .06, .5, .55, 0, 3, { rot: [0, 0, -PI / 2] }))]);
T('armour', 'clothes', 1.8, ['armour', 'armor', 'suit of armour', 'suit of armor', 'knight armour', 'knight armor', 'plate armour', 'plate armor', 'breastplate', 'chestplate', 'chest plate', 'body armour'], [m('brushed', '#c8ced6'), m('gunmetal', '#1e2024'), m('fabric', '#9a1a2a')], [
  box(.36, .4, .24, 0, 1.24, 0, 0, { round: .11 }), box(.32, .2, .2, 0, .96, 0, 0, { round: .06 }), cap([0, 1.56, 0], [0, 1.66, 0], .11), box(.16, .02, .02, 0, 1.62, .11, 1), S(cone(.03, .2, 0, 1.82, -.04, 2, { rot: [-.4, 0, 0] })),
  ...[-1, 1].flatMap(s => [ball(.1, s * .24, 1.42, 0), cap([s * .26, 1.38, 0], [s * .3, 1.02, 0], .06), cap([s * .3, 1.02, 0], [s * .3, .78, .06], .05), ball(.055, s * .3, .74, .08), cap([s * .1, .9, 0], [s * .1, .5, 0], .075), cap([s * .1, .5, 0], [s * .1, .1, 0], .06), box(.11, .07, .22, s * .1, .035, .04, 0, { round: .03 }), ball(.06, s * .1, .5, .03)]),
  box(.6, .04, .3, 0, .02, -.02, 1)]);
T('cloak', 'clothes', 1.4, ['cloak', 'cloaks', 'cape', 'capes', 'robe', 'hooded cloak', 'wizard robe', 'mantle', 'poncho'], [m('fabric', '#4a2a6a'), m('brushed', '#e2b84b')], [
  lathe(smooth([[0, .98], [.13, .97], [.17, .88], [.2, .72], [.3, .3], [.38, .02], [.35, 0], [.27, .3], [.17, .72], [.14, .86], [.1, .92], [0, .92]], 3), 0, { seg: 36 }), ball(.13, 0, .98, -.03, 0, { scale: [1, 1.1, 1] }), ball(.03, 0, .82, .2, 1)]);
T('boomerang', 'toys', .4, ['boomerang', 'boomerangs'], [m('wood', '#c88a4a'), m('paint', '#c8343a')], [
  ext([[-.52, .3], [-.44, .22], [0, .5], [.44, .22], [.52, .3], [0, .64]], .05, 0, 0, 0, 0, { bevel: .015 }), box(.05, .14, .056, -.3, .41, 0, 1, { rot: [0, 0, -1.0], round: .005 }), box(.05, .14, .056, .3, .41, 0, 1, { rot: [0, 0, 1.0], round: .005 })]);
T('slingshot', 'toys', .3, ['slingshot', 'sling shot', 'slingshots', 'sling'], [m('wood', '#7a4e2a'), m('rubber', '#c8343a'), m('leather', '#5a3a22')], [
  cap([0, 0, 0], [0, .45, 0], .045), cap([0, .45, 0], [-.18, .85, 0], .04), cap([0, .45, 0], [.18, .85, 0], .04), cap([-.18, .82, 0], [0, .72, .14], .012, 1), cap([.18, .82, 0], [0, .72, .14], .012, 1), box(.08, .05, .03, 0, .72, .15, 2, { round: .015 })]);
T('button', 'home', .3, ['button', 'buttons', 'big red button', 'red button', 'push button', 'arcade button', 'switch button'], [m('gunmetal', '#3a3c40'), m('plastic', '#e0282a', { clear: 1, rough: .2 }), m('paint', '#e8c020')], [
  box(.8, .25, .8, 0, .125, 0, 0, { round: .05 }), cyl(.3, .14, 0, .31, 0, 1, { seg: 36 }), tor(.33, .03, 0, .26, 0, 2)]);
T('shuriken', 'treasure', .12, ['shuriken', 'throwing star', 'ninja star', 'throwing stars'], [m('gunmetal', '#5a5e64'), m('brushed', '#c8ced6')], [{ extrude: star(4, .48, .14, 0, .5), depth: .04, slot: 0, bevel: .012, at: [0, 0, 0] }, cyl(.08, .05, 0, .5, 0, 1, { rot: [PI / 2, 0, 0] })]);
T('mine cart', 'places', 1.4, ['mine cart', 'minecart', 'mining cart', 'mine trolley', 'ore cart', 'mine wagon'], [m('rust', '#6a3a22'), m('gunmetal', '#2a2c30'), m('stone', '#26262a'), m('wood', '#5a3a22')], [
  ext([[-.36, .14], [.36, .14], [.48, .62], [-.48, .62]], .5, 0, 0, 0, 0, { bevel: .02 }), ...[-.26, .26].flatMap(x => [-.27, .27].flatMap(z => part('wheel', [cyl(.11, .05, x, .12, z, 1, { rot: [PI / 2, 0, 0] })]))),
  ...[0, 1, 2, 3, 4].map(i => sball(.12, -.3 + i * .15, .6, (i % 2 - .5) * .15, 2)), ...[-.22, .22].map(z => box(1.3, .04, .04, 0, .02, z, 1, { round: 0 })), ...[-.5, -.17, .17, .5].map(x => box(.1, .03, .6, x, .015, 0, 3, { round: 0 }))]);
// (a cut gem: a brilliant's eight-sided pavilion and crown; 'a ruby' is a red one, the word map's)
T('cut gem', 'treasure', .12, ['gem', 'gems', 'gemstone', 'gemstones', 'jewel', 'jewels', 'diamond', 'diamonds', 'ruby', 'rubies', 'emerald', 'emeralds', 'sapphire', 'sapphires', 'amethyst', 'topaz', 'cut gem', 'precious stone'],
  [m('crystal', '#bfe4f8')], [lathe([[0, 0], [.5, .42], [.5, .47], [.3, .64], [0, .64]], 0, { seg: 8 })]);
// (an iron block: a cube of metal with a raised panel on each side)
T('metal block', 'tools', .6, ['iron block', 'metal block', 'steel block', 'block of iron', 'block of metal', 'iron cube', 'metal cube'], [m('gunmetal', '#4a4e54'), m('metal', '#5c6168')], [
  box(1, 1, 1, 0, .5, 0, 0, { round: .05 }), ...[[0, .5, .5, 0], [0, .5, -.5, 0], [.5, .5, 0, PI / 2], [-.5, .5, 0, PI / 2]].map(([x, y, z, r]) => box(.7, .7, .04, x, y, z, 1, { rot: [0, r, 0], round: .015 })), box(.7, .04, .7, 0, 1, 0, 1, { round: .015 })]);
T('gold bar', 'treasure', .25, ['gold bar', 'gold bars', 'gold ingot', 'ingot', 'ingots', 'bar of gold', 'bullion', 'gold bullion'], [m('brushed', '#e2b84b')], [ext([[-.5, 0], [.5, 0], [.4, .28], [-.4, .28]], .42, 0, 0, 0, 0, { bevel: .03 })]);
T('treasure map', 'treasure', .6, ['map', 'maps', 'treasure map', 'pirate map', 'old map', 'world map'], [m('fabric', '#e2cc98'), m('plastic', '#c8242a'), m('plastic', '#6a4426')], [
  box(.9, .006, .6, 0, .02, 0, 0, { round: 0 }), cyl(.035, .6, -.46, .035, 0, 0, { rot: [PI / 2, 0, 0] }), cyl(.035, .6, .46, .035, 0, 0, { rot: [PI / 2, 0, 0] }),
  box(.16, .01, .025, .2, .027, -.08, 1, { rot: [0, .78, 0], round: 0 }), box(.16, .01, .025, .2, .027, -.08, 1, { rot: [0, -.78, 0], round: 0 }), ...[0, 1, 2, 3, 4, 5].map(i => ball(.012, -.3 + i * .08, .025, .12 - Math.sin(i) * .1, 2))]);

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
const tube = (p, r, slot = 0, soft = false) => p.slice(0, -1).map((a, i) => { const c = cap(a, p[i + 1], typeof r === 'function' ? r((i + .5) / (p.length - 1)) : r, slot); return soft ? S(c) : c; });
// a spoked wheel facing the front (the xy plane): a tyre, n spokes, a hub along z
const wheel = (r, x, y, z, slot = 0, spoke = slot, n = 10, w = .025) => part('wheel', [tor(r, w, x, y, z, slot, { rot: [PI / 2, 0, 0], tubSeg: 36 }), ...ring(n, a => cap([x, y, z], [x + Math.cos(a) * r, y + Math.sin(a) * r, z], w * .35, spoke)), cyl(w * 2.2, w * 3, x, y, z, spoke, { rot: [PI / 2, 0, 0] })]);
// a solid wheel facing the front: the tyre, w wide, round a hub
const tyre = (r, w, x, y, z, slot = 0, hub = slot) => part('wheel', [cyl(r, w, x, y, z, slot, { rot: [PI / 2, 0, 0], seg: 28 }), cyl(r * .55, w * 1.06, x, y, z, hub, { rot: [PI / 2, 0, 0], seg: 20 })]);
// a point turned back by t round a line across at height y0 (a thing leaning back on its foot)
const lean = (t, y0 = 0) => (x, y, z) => { const [a, b, c] = tiltX([x, y - y0, z], t); return [a, b + y0, c]; };

// foods
T('taco', 'food', .18, ['taco', 'tacos', 'tortilla', 'tortillas'], [m('fabric', '#e8b85a'), m('fabric', '#5aa83a'), m('leather', '#6e3420'), m('plastic', '#f4c83a'), m('plastic', '#d8342a')], [
  ...[[.012, .32], [-.042, -.32]].map(([z, t]) => ext(around(24, () => .5, 0, .5).filter(([, y]) => y <= .5001), .03, 0, 0, z, 0, { rot: [t, 0, 0], bevel: .008 })),
  ...[-.36, -.24, -.12, 0, .12, .24, .36].map((x, i) => sball(.09, x, .45 + (i % 2) * .03, (i % 3 - 1) * .03, 1, { scale: [1, .8, 1.4] })),
  ...[-.26, -.09, .09, .26].map(x => sball(.08, x, .34, 0, 2, { scale: [1.2, .8, 1.2] })),
  ...[-.3, -.1, .14, .3].map((x, i) => cap([x, .53, -.06 + i * .03], [x + .1, .52, .05 - i * .02], .015, 3)), ...[-.2, .2].map(x => cyl(.06, .02, x, .54, .03, 4, { rot: [.5, 0, 0] }))], { blend: .03 });
T('sushi', 'food', .1, ['sushi', 'nigiri', 'maki', 'sushi roll', 'sushi rolls', 'sashimi', 'california roll'], [m('fabric', '#f4f2ea'), m('plastic', '#f08a5a', { gloss: .6 }), m('plastic', '#fbe0d0'), m('fabric', '#1e2a1e')], [
  box(.5, .22, .26, -.2, .11, 0, 0, { round: .1 }), box(.6, .07, .32, -.2, .25, 0, 1, { round: .035 }), ...[-.36, -.2, -.04].map(x => box(.025, .012, .34, x, .287, 0, 2, { rot: [0, .5, 0], round: .004 })),
  cyl(.17, .24, .3, .12, .06, 3, { seg: 28 }), cyl(.145, .012, .3, .245, .06, 0, { seg: 28 }), cyl(.06, .014, .3, .25, .06, 1, { seg: 16 })]);
T('pretzel', 'food', .15, ['pretzel', 'pretzels'], [m('fabric', '#9a5220'), m('plastic', '#f8f6f0')], [
  ...tube(curve([[-.3, .22, 0], [-.12, .48, .01], [0, .62, .05], [.15, .75, .01], [.3, .86, 0], [.46, .72, 0], [.48, .48, 0], [.38, .22, 0], [.18, .08, 0], [0, .05, 0], [-.18, .08, 0], [-.38, .22, 0], [-.48, .48, 0], [-.46, .72, 0], [-.3, .86, 0], [-.15, .75, -.01], [0, .62, -.05], [.12, .48, -.01], [.3, .22, 0]], 3), .066, 0, true),
  ...[[-.4, .5], [.4, .5], [-.3, .82], [.3, .82], [0, .1], [.2, .12], [-.22, .14], [-.12, .45], [.12, .45]].map(([x, y], i) => box(.025, .025, .02, x, y, .065, 1, { rot: [0, 0, i], round: .005 }))], { blend: .03 });
T('pancakes', 'food', .2, ['pancake', 'pancakes', 'stack of pancakes', 'pancake stack', 'crepe', 'crepes', 'hotcakes'], [m('fabric', '#d89a4a'), m('plastic', '#7a3a10', { gloss: 1 }), m('plastic', '#f8e08a'), m('plastic', '#f4f4f4')], [
  cyl(.5, .03, 0, .015, 0, 3, { seg: 40 }), ...[0, 1, 2, 3, 4].map(i => R(lathe([[0, 0], [.36, 0], [.39, .035], [.36, .07], [0, .07]], 0, { seg: 32, at: [(i % 2 - .5) * .02, .03 + i * .072, 0] }))),
  cyl(.3, .02, 0, .4, 0, 1, { seg: 32 }), ...[[.28, .1], [-.2, .2], [.05, -.3], [-.12, .27]].map(([x, z]) => cap([x, .4, z], [x * 1.28, .25, z * 1.28], .025, 1)), box(.14, .09, .12, .03, .45, 0, 2, { round: .02, rot: [0, .4, 0] })]);
T('waffle', 'food', .15, ['waffle', 'waffles', 'belgian waffle'], [m('fabric', '#d8a050'), m('plastic', '#f8e08a'), m('plastic', '#7a3a10', { gloss: 1 })], [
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
T('pickle', 'food', .1, ['pickle', 'pickles', 'gherkin', 'gherkins', 'cucumber', 'cucumbers'], [m('plastic', '#6a8a2a', { gloss: .5 }), m('plastic', '#8aa84a')], [
  ...tube(curve([[-.45, .17, 0], [-.15, .2, .02], [.15, .2, 0], [.45, .16, 0]], 3), t => .13 + .05 * Math.sin(PI * t), 0, true),
  ...Array.from({ length: 18 }, (_, i) => { const x = -.4 + .8 * i / 17, a = i * 2.1, r = .14 + .05 * Math.sin(PI * (i / 17)); return sball(.03, x, .19 + Math.cos(a) * r, Math.sin(a) * r, 1); })], { blend: .02 });
T('onion', 'food', .08, ['onion', 'onions', 'red onion', 'shallot'], [m('plastic', '#c88a42'), m('plastic', '#8a5a28'), m('fabric', '#e8dcc0')], [
  R(lathe(smooth([[0, .02], [.12, .03], [.3, .12], [.42, .3], [.38, .52], [.22, .7], [.08, .84], [.03, .95], [0, .98]]), 0, { seg: 32 })),
  ...ring(10, a => tube([[.12, .04], [.3, .13], [.42, .3], [.38, .52], [.22, .7], [.08, .84]].map(([r, y]) => [Math.cos(a) * r * 1.01, y, Math.sin(a) * r * 1.01]), .007, 1)).flat(),
  ...ring(7, a => cap([0, .04, 0], [Math.cos(a) * .09, 0, Math.sin(a) * .09], .008, 2)), cap([0, .95, 0], [.03, 1.04, 0], .012, 1)]);
T('garlic', 'food', .06, ['garlic', 'garlics', 'garlic bulb', 'clove of garlic', 'bulb of garlic'], [m('plastic', '#f2ece0'), m('plastic', '#c8a0b0'), m('fabric', '#d8c8a8')], [
  ...ring(7, (a, i) => sball(.19, Math.cos(a) * .17, .3, Math.sin(a) * .17, i % 3 ? 0 : 1, { scale: [.75, 1.15, .75] })), sball(.2, 0, .32, 0), S(cylT(.025, .09, .3, 0, .66, 0, 0)), cyl(.12, .03, 0, .03, 0, 2)], { blend: .03 });
T('pepper', 'food', .1, ['pepper', 'peppers', 'bell pepper', 'bell peppers', 'capsicum', 'red pepper', 'green pepper', 'yellow pepper'], [m('plastic', '#d8242a', { gloss: 1 }), m('plastic', '#3a7a2a')], [
  ...ring(4, a => sball(.2, Math.cos(a + .3) * .17, .42, Math.sin(a + .3) * .17, 0, { scale: [1, 1.7, 1] })), ...ring(4, a => sball(.13, Math.cos(a + .3) * .17, .14, Math.sin(a + .3) * .17, 0)), sball(.2, 0, .5, 0, 0, { scale: [1, 1.4, 1] }),
  cyl(.09, .04, 0, .8, 0, 1, { seg: 12 }), cylT(.028, .038, .16, .03, .88, 0, 1, { rot: [0, 0, -.35] })], { blend: .035 });
T('lettuce', 'food', .2, ['lettuce', 'lettuces', 'cabbage', 'cabbages', 'head of lettuce', 'salad'], [m('fabric', '#4a9a2a'), m('fabric', '#a8d85a')], [
  sball(.3, 0, .38, 0, 1), ...ring(7, a => sball(.3, Math.cos(a) * .2, .32, Math.sin(a) * .2, 1, { scale: [.32, 1, 1], rot: [0, -a, -.25] })),
  ...ring(8, a => sball(.34, Math.cos(a + .4) * .3, .3, Math.sin(a + .4) * .3, 0, { scale: [.28, 1, 1.1], rot: [0, -(a + .4), -.45] }))], { blend: .04 });
T('mango', 'food', .13, ['mango', 'mangoes', 'mangos', 'papaya'], [m('plastic', '#e8922a'), m('bark', '#4a3220')], [
  sball(.36, 0, .34, 0, 0, { scale: [1.3, .95, .85], rot: [0, 0, .3] }), sball(.2, .18, .44, 0, 0, { scale: [1.1, .85, .85] }), cylT(.02, .03, .1, .4, .66, 0, 1, { rot: [0, 0, -.7] })], { blend: .08 });
T('kiwi', 'food', .07, ['kiwi', 'kiwis', 'kiwi fruit', 'kiwifruit'], [m('fabric', '#8a6a3a'), m('plastic', '#7ac83a'), m('plastic', '#f4f0d8'), m('plastic', '#1a1a14')], [
  sball(.3, -.18, .3, -.14, 0, { scale: [1.35, 1, 1] }),
  cyl(.3, .05, .25, .3, .14, 0, { rot: [PI / 2 - .25, 0, 0], seg: 32 }), cyl(.28, .056, .25, .3, .14, 1, { rot: [PI / 2 - .25, 0, 0], seg: 32 }), cyl(.08, .06, .25, .3, .14, 2, { rot: [PI / 2 - .25, 0, 0], seg: 16 }),
  ...ring(14, a => ball(.016, .25 + Math.cos(a) * .14, .307 + Math.sin(a) * .14 * .969, .169 - Math.sin(a) * .14 * .247, 3))]);
T('lime', 'food', .06, ['lime', 'limes'], [m('plastic', '#5aa82a', { gloss: .5 }), m('plastic', '#c8e88a'), m('plastic', '#f4f8e8')], [
  ball(.34, -.12, .34, -.1, 0, { scale: [1.15, 1, 1], seg: 24 }), S(cone(.05, .08, .29, .34, -.1, 0, { rot: [0, 0, -PI / 2] })),
  cyl(.27, .05, .3, .27, .2, 0, { rot: [PI / 2 - .25, 0, 0], seg: 32 }), cyl(.25, .056, .3, .27, .2, 1, { rot: [PI / 2 - .25, 0, 0], seg: 32 }),
  ...ring(8, a => cap([.3, .277, .229], [.3 + Math.cos(a) * .22, .277 + Math.sin(a) * .22 * .969, .229 - Math.sin(a) * .22 * .247], .008, 2))]);
T('fish fillet', 'food', .3, ['fish fillet', 'fillet', 'salmon fillet', 'fish steak', 'fillet of fish', 'raw fish'], [m('plastic', '#f08a5a', { gloss: .5 }), m('plastic', '#fde0d0')], [
  { puff: loop([[-.5, 0], [-.35, -.17], [0, -.2], [.3, -.13], [.5, -.05], [.52, .02], [.3, .12], [0, .2], [-.35, .18]], 3), depth: .14, slot: 0, rot: [-PI / 2, 0, 0], at: [0, .07, 0] },
  ...[0, 1, 2, 3, 4, 5].map(i => -.36 + i * .14).flatMap(x => tube(curve([[x, .125, -.16], [x + .06, .14, 0], [x, .125, .16]], 3), .011, 1))]);
T('jack o lantern', 'food', .4, ['jack o lantern', 'jack-o-lantern', 'jack o lanterns', 'carved pumpkin', 'halloween pumpkin', 'pumpkin lantern'], [m('plastic', '#e8761c'), m('bark', '#4f5a26'), m('crystal', '#ffb030', { glow: 2.5 })], [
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
T('hot air balloon', 'places', 15, ['hot air balloon', 'hot air balloons', 'hot-air balloon', 'air balloon'], [m('stripes', '#e8343a', { stripe: '#f8c83a', angle: 0, count: 1 }), m('wood', '#8a6a3a'), m('fabric', '#e8dcc0'), m('gunmetal', '#3a3c40'), m('crystal', '#ff9030', { glow: 2.5 })], [
  R(lathe(smooth([[0, .3], [.08, .32], [.2, .4], [.38, .62], [.45, .8], [.42, .98], [.3, 1.1], [.12, 1.16], [0, 1.17]]), 0, { seg: 40, uv: [12, 1] })),
  box(.14, .1, .14, 0, .05, 0, 1, { round: .015 }), ...[[1, 1], [1, -1], [-1, 1], [-1, -1]].map(([a, b]) => cap([a * .06, .1, b * .06], [a * .065, .32, b * .065], .004, 2)),
  cyl(.035, .04, 0, .16, 0, 3), S(cone(.025, .07, 0, .22, 0, 4))]);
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
  R(lathe(smooth([[0, 0], [.42, 0], [.44, .02], [.36, .2], [.22, .45], [.13, .6], [.12, .64], [0, .64]]), 0, { seg: 40 })), lathe(smooth([[0, .62], [.13, .62], [.11, .7], [.135, .82], [.14, .9], [0, .9]]), 0, { seg: 32, scale: [1, 1, .7] }),
  tor(.125, .018, 0, .63, 0, 1, { scale: [1, 1, .72], tubSeg: 32 }), ...[-1, 1].flatMap(s => [cap([s * .09, .89, .05], [s * .1, .98, 0], .012, 0), cap([s * .1, .98, 0], [s * .09, .89, -.05], .012, 0)]), ball(.03, 0, .63, .1, 1)]);
T('jacket', 'clothes', .7, ['jacket', 'jackets', 'coat', 'coats', 'hoodie', 'hoodies', 'blazer', 'anorak', 'raincoat', 'parka', 'leather jacket'], [m('fabric', '#3a5a3a'), m('brushed', '#c8ced6'), m('fabric', '#2a3a2a')], [
  { puff: [[-.3, 0], [.3, 0], [.3, .55], [.4, .12], [.56, .15], [.46, .75], [.36, .9], [.12, .95], [0, .86], [-.12, .95], [-.36, .9], [-.46, .75], [-.56, .15], [-.4, .12], [-.3, .55]], depth: .14, slot: 0 },
  box(.015, .82, .02, 0, .43, .068, 1, { round: .004 }), ...[-1, 1].flatMap(s => [box(.14, .1, .02, s * .16, .22, .06, 2, { round: .01 }), box(.17, .05, .1, s * .48, .14, 0, 2, { rot: [0, 0, s * .2], round: .02 }), { puff: [[0, 0], [s * .14, .02], [s * .12, .14]], depth: .03, slot: 2, at: [0, .78, .06] }]), box(.6, .06, .15, 0, .03, 0, 2, { round: .02 })]);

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

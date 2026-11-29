// Crests for emblems (gs.models.generate's 'a shield with a lion on it'): about thirty common ones drawn in code, and the
// outline of any other thing from its best side. A crest is a mask on a grid, made of simple shapes added and cut
// (circles, ellipses, polygons, thick lines, stars), traced to outlines with d3-contour: the outer edges and their holes,
// as three Shapes to extrude. Drawn on a square from -1 to 1, y up, about filling it.
import { contours } from 'd3-contour';
import { pause, built, need, loading } from '../slices.js';
import { canRun, run } from '../jobs.js';
import { wireOf, geosOf } from '../geo-wire.js';

const N = 128;   // (the grid: a crest a few centimetres across shows nothing finer)

// ---- the shapes: each a test (x, y) => inside, in the crest's square
const rot = (x, y, a) => [x * Math.cos(a) + y * Math.sin(a), -x * Math.sin(a) + y * Math.cos(a)];
const inPoly = (pts, x, y) => {
  let inside = false;
  for (let i = 0, j = pts.length - 2; i < pts.length; j = i, i += 2) {
    const xi = pts[i], yi = pts[i + 1], xj = pts[j], yj = pts[j + 1];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
};
const segDist = (x, y, x1, y1, x2, y2) => {
  const dx = x2 - x1, dy = y2 - y1, t = Math.max(0, Math.min(1, ((x - x1) * dx + (y - y1) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(x - x1 - t * dx, y - y1 - t * dy);
};
const SHAPES = {
  c: (cx, cy, r) => (x, y) => (x - cx) ** 2 + (y - cy) ** 2 <= r * r,
  e: (cx, cy, rx, ry, a = 0) => (x, y) => { const [u, v] = rot(x - cx, y - cy, a); return (u / rx) ** 2 + (v / ry) ** 2 <= 1; },
  b: (cx, cy, w, h, a = 0) => (x, y) => { const [u, v] = rot(x - cx, y - cy, a); return Math.abs(u) <= w / 2 && Math.abs(v) <= h / 2; },
  p: (...pts) => { const b = boxOf(pts, 0); return (x, y) => x >= b[0] && x <= b[2] && y >= b[1] && y <= b[3] && inPoly(pts, x, y); },
  l: (r, ...pts) => { const b = boxOf(pts, r); return (x, y) => { if (x < b[0] || x > b[2] || y < b[1] || y > b[3]) return false; for (let i = 0; i + 3 < pts.length; i += 2) if (segDist(x, y, pts[i], pts[i + 1], pts[i + 2], pts[i + 3]) <= r) return true; return false; }; },   // (a thick line through the points)
  s: (cx, cy, n, ro, ri, a = 0) => { const pts = []; for (let i = 0; i < 2 * n; i++) { const t = a + Math.PI / 2 + (i * Math.PI) / n, r = i % 2 ? ri : ro; pts.push(cx + r * Math.cos(t), cy + r * Math.sin(t)); } return SHAPES.p(...pts); },
};
// (a shape's box, r wider and a little more: a point outside it is outside the shape, without testing every edge)
function boxOf(pts, r) {
  const b = [Infinity, Infinity, -Infinity, -Infinity], m = r * 1.001 + 1e-9;
  for (let i = 0; i + 1 < pts.length; i += 2) { b[0] = Math.min(b[0], pts[i] - m); b[1] = Math.min(b[1], pts[i + 1] - m); b[2] = Math.max(b[2], pts[i] + m); b[3] = Math.max(b[3], pts[i + 1] + m); }
  return b;
}
// a list of steps: ['c', ...] adds, ['-c', ...] cuts; ['g', [steps], dx, dy, scale, angle, flip] draws steps moved
function testOf(steps) {
  const parts = steps.map(([k, ...a]) => {
    if (k === 'g' || k === '-g') { const [inner, dx = 0, dy = 0, s = 1, ang = 0, flip = false] = a, f = testOf(inner); return [k === 'g', (x, y) => { let [u, v] = rot(x - dx, y - dy, ang); if (flip) u = -u; return f(u / s, v / s); }]; }
    const cut = k[0] === '-', t = SHAPES[cut ? k.slice(1) : k](...a);
    return [!cut, t];
  });
  return (x, y) => { let v = false; for (const [add, t] of parts) if (add ? !v : v) v = add ? t(x, y) : !t(x, y); return v; };
}

// ---- the crests (thirty or so common ones, by the words for them)
const sword = [['p', -.09, -.3, -.09, .72, 0, .95, .09, .72, .09, -.3], ['b', 0, -.34, .62, .09], ['b', 0, -.58, .09, .4], ['c', 0, -.82, .1]];
const bone = [['l', .09, -.62, -.62, .62, .62], ['c', -.7, -.55, .11], ['c', -.55, -.7, .11], ['c', .7, .55, .11], ['c', .55, .7, .11],
  ['l', .09, -.62, .62, .62, -.62], ['c', -.7, .55, .11], ['c', -.55, .7, .11], ['c', .7, -.55, .11], ['c', .55, -.7, .11]];
const skull = [['c', 0, .18, .72], ['b', 0, -.42, .78, .5], ['c', -.27, -.62, .12], ['c', 0, -.62, .12], ['c', .27, -.62, .12],
  ['-e', -.3, .08, .2, .23], ['-e', .3, .08, .2, .23], ['-p', 0, -.08, -.11, -.3, .11, -.3], ['-b', -.13, -.62, .05, .22], ['-b', .13, -.62, .05, .22]];
const feather = (x, y, len, a) => ['e', x + Math.cos(a) * len / 2, y + Math.sin(a) * len / 2, len / 2, .1, a];   // (from x, y out along a)
export const CRESTS = {
  star: [['s', 0, -.04, 5, 1, .42]],
  heart: [['c', -.43, .28, .5], ['c', .43, .28, .5], ['p', -.9, .12, .9, .12, 0, -.95]],
  skull,
  crossbones: [['g', bone, 0, -.08, 1.1], ['-g', skull, 0, .1, .7], ['g', skull, 0, .1, .62]],
  crown: [['b', 0, -.55, 1.6, .34], ['p', -.8, -.42, -.88, .5, -.42, .02, 0, .66, .42, .02, .88, .5, .8, -.42], ['c', -.88, .58, .11], ['c', 0, .76, .12], ['c', .88, .58, .11],
    ['-c', -.45, -.55, .08], ['-c', 0, -.55, .08], ['-c', .45, -.55, .08]],
  sword,
  swords: [['g', sword, 0, 0, 1.12, -.7], ['g', sword, 0, 0, 1.12, .7]],
  cross: [['b', 0, -.05, .32, 1.85], ['b', 0, .32, 1.3, .32]],
  moon: [['c', -.08, 0, .9], ['-c', .32, .18, .76]],
  sun: [['c', 0, 0, .48], ['s', 0, 0, 12, .98, .55], ['-c', 0, 0, .36], ['c', 0, 0, .3]],
  lightning: [['p', .28, .97, -.5, -.08, -.04, -.08, -.3, -.97, .52, .16, .06, .16, .44, .97]],
  flame: [['c', 0, -.38, .55], ['p', -.55, -.38, -.05, .98, .55, -.38], ['p', -.52, -.25, -.68, .42, -.18, .05], ['p', .5, -.2, .66, .52, .2, .1], ['-c', 0, -.52, .2], ['-p', -.2, -.52, 0, -.05, .2, -.52]],
  tree: [['b', 0, -.62, .24, .66], ['c', 0, .32, .48], ['c', -.42, .08, .36], ['c', .42, .08, .36], ['c', 0, .66, .3], ['c', -.3, .5, .3], ['c', .3, .5, .3]],
  pine: [['b', 0, -.8, .2, .34], ['p', -.85, -.62, 0, .05, .85, -.62], ['p', -.66, -.18, 0, .5, .66, -.18], ['p', -.46, .26, 0, .95, .46, .26]],
  anchor: [['c', 0, -.22, .72], ['-c', 0, -.22, .56], ['-b', 0, .3, 2, 1.04], ['p', -.86, -.3, -.58, -.12, -.62, -.52], ['p', .86, -.3, .58, -.12, .62, -.52],
    ['b', 0, .02, .15, 1.36], ['c', 0, .8, .18], ['-c', 0, .8, .08], ['b', 0, .5, .64, .12]],
  key: [['c', -.55, 0, .38], ['-c', -.55, 0, .18], ['b', .2, 0, 1.15, .14], ['b', .58, -.15, .09, .22], ['b', .74, -.18, .09, .3]],
  tower: [['b', 0, -.25, .92, 1.4], ['b', -.36, .55, .2, .24], ['b', 0, .55, .2, .24], ['b', .36, .55, .2, .24], ['b', 0, -.94, 1.12, .1],
    ['-c', 0, -.6, .19], ['-b', 0, -.78, .38, .36], ['-b', 0, .14, .12, .24], ['-c', 0, .26, .06]],
  lily: [['p', 0, .96, -.22, .42, -.13, -.1, .13, -.1, .22, .42], ...[-1, 1].map(k => ['l', .12, k * .1, .02, k * .42, .36, k * .72, .3, k * .78, .04, k * .6, -.1]),
    ['b', 0, -.16, .84, .15], ['p', -.13, -.22, -.44, -.74, -.2, -.64, 0, -.42, .2, -.64, .44, -.74, .13, -.22]],
  rose: [...[0, 1, 2, 3, 4].map(i => ['c', .5 * Math.cos(Math.PI / 2 + i * 1.2566), .5 * Math.sin(Math.PI / 2 + i * 1.2566), .44]), ['-c', 0, 0, .3], ['c', 0, 0, .2]],
  paw: [['e', 0, -.32, .48, .4], ['e', -.6, .18, .17, .22, .4], ['e', -.22, .52, .18, .24, .12], ['e', .22, .52, .18, .24, -.12], ['e', .6, .18, .17, .22, -.4]],
  wings: [...[-1, 1].flatMap(k => [1.15, .85, .55, .25, -.05].map((a, i) => feather(k * .06, .02 - i * .05, [.8, .92, .95, .86, .68][i], k > 0 ? a : Math.PI - a)))],
  eye: [['p', ...Array.from({ length: 48 }, (_, i) => { const t = (i / 48) * 2 * Math.PI; return [.96 * Math.cos(t), .56 * Math.sin(t) * (1 - .5 * Math.cos(t) ** 2)]; }).flat()],
    ['-c', 0, 0, .4], ['c', 0, 0, .24], ['-c', .08, .08, .07]],
  diamond: [['p', -.78, .34, -.44, .7, .44, .7, .78, .34, 0, -.84], ['-l', .035, -.78, .34, .78, .34], ['-l', .035, -.44, .7, -.2, .34, 0, -.84], ['-l', .035, .44, .7, .2, .34, 0, -.84], ['-l', .035, -.2, .34, 0, .7, .2, .34]],
  axe: [['l', .07, 0, -.94, 0, .9], ...[-1, 1].map(k => ['p', k * .04, .72, k * .3, .8, k * .55, .96, k * .72, .72, k * .8, .44, k * .72, .16, k * .55, -.08, k * .3, .08, k * .04, .16])],
  hammer: [['b', 0, -.24, .15, 1.36], ['b', 0, .58, .96, .36], ['b', -.52, .58, .08, .44], ['b', .52, .58, .08, .44]],
  arrow: [['l', .055, -.78, -.78, .5, .5], ['p', .86, .86, .3, .6, .6, .3], ['p', -.78, -.78, -.92, -.4, -.66, -.66, -.4, -.92], ['p', -.6, -.6, -.74, -.22, -.48, -.48, -.22, -.74]],
  leaf: [['e', .06, .06, .92, .44, .785], ['-l', .03, -.5, -.5, .62, .62], ['l', .05, -.5, -.5, -.9, -.9]],
  snowflake: [...[0, 1, 2, 3, 4, 5].flatMap(i => { const a = i * Math.PI / 3, c = Math.cos(a), s = Math.sin(a), at = (r, d) => [r * c - d * s, r * s + d * c];
    return [['l', .07, 0, 0, ...at(.95, 0)], ['l', .055, ...at(.5, 0), ...at(.72, .2)], ['l', .055, ...at(.5, 0), ...at(.72, -.2)]]; }), ['c', 0, 0, .16]],
  note: [['e', -.3, -.58, .3, .22, .35], ['b', -.04, .12, .11, 1.4], ['p', -.04, .82, .5, .45, .5, .1, -.04, .5]],
  fish: [['e', -.12, 0, .66, .4], ['p', .42, 0, .96, .46, .82, 0, .96, -.46], ['p', -.25, .32, .05, .62, .2, .3], ['-c', -.5, .1, .07], ['-l', .03, -.3, .3, -.22, 0, -.3, -.3]],
  mountain: [['p', -1, -.62, -.36, .56, -.08, .08, .34, .78, 1, -.62], ['-p', -.48, .34, -.36, .56, -.24, .34, -.3, .28, -.36, .36, -.42, .28], ['-p', .2, .52, .34, .78, .48, .52, .4, .44, .34, .56, .28, .44]],
  lion: [['s', 0, 0, 16, .98, .74], ['-c', 0, -.04, .6], ['c', 0, -.04, .54], ['c', -.38, .44, .14], ['c', .38, .44, .14],
    ['-e', -.2, .08, .1, .07, -.3], ['-e', .2, .08, .1, .07, .3], ['-p', 0, -.12, -.14, .0, .14, .0], ['-l', .035, 0, -.12, 0, -.28, -.18, -.38], ['-l', .035, 0, -.28, .18, -.38]],
  wolf: [['p', -.62, .9, -.5, .3, -.58, .05, -.36, -.42, -.12, -.88, .12, -.88, .36, -.42, .58, .05, .5, .3, .62, .9, .22, .44, -.22, .44],
    ['-p', -.5, .72, -.42, .36, -.28, .46], ['-p', .5, .72, .42, .36, .28, .46], ['-e', -.22, .02, .11, .06, -.4], ['-e', .22, .02, .11, .06, .4], ['-e', 0, -.66, .1, .07]],
  // (displayed: wings raised, their long feathers hanging, the head turned and kept apart from the wing, a fanned tail)
  eagle: [['g', [...[1, -1].map(k => ['g', [['p', .1, .16, .18, .46, .48, .74, .9, .97, .98, .82, .9, .62, .3, .22],
      ...[0, 1, 2, 3, 4, 5].map(t => feather(.24 + .13 * t, .28 + .095 * t, [.36, .44, .5, .54, .52, .44][t], -Math.PI / 2 + .22 + .1 * t))], 0, 0, 1, 0, k < 0]),
    ['e', 0, -.12, .2, .42], ['b', 0, .28, .22, .3],
    ['p', -.18, -.42, -.4, -.9, -.13, -.78, 0, -.94, .13, -.78, .4, -.9, .18, -.42], ['-l', .018, 0, -.5, 0, -.86], ['-l', .018, -.1, -.5, -.22, -.8], ['-l', .018, .1, -.5, .22, -.8],
    ['l', .05, -.12, -.38, -.3, -.58, -.4, -.56], ['l', .05, .12, -.38, .3, -.58, .4, -.56],
    ['-c', .06, .52, .23], ['-p', .14, .66, .5, .53, .42, .3, .14, .36],
    ['c', .06, .52, .17], ['p', .16, .6, .44, .5, .37, .38, .2, .42], ['b', .03, .36, .16, .12], ['-c', .1, .56, .035]], 0, .02, .9]],
  horse: [['p', .05, .96, .14, .74, .34, .68, .62, .44, .74, 0, .72, -.92, -.04, -.92, 0, -.28, -.34, -.12, -.7, -.36, -.86, -.16, -.8, .06, -.34, .52, -.04, .72],
    ['p', .14, .74, .26, .96, .34, .68], ['-e', -.24, .36, .07, .05, -.4], ['-e', -.72, -.14, .05, .035]],
  stag: [['e', 0, -.3, .3, .55], ['e', -.38, .08, .2, .09, .5], ['e', .38, .08, .2, .09, -.5],
    ...[-1, 1].map(s => ['l', .055, s * .14, .14, s * .3, .5, s * .26, .95]), ...[-1, 1].map(s => ['l', .05, s * .3, .5, s * .6, .7, s * .72, .96]), ...[-1, 1].map(s => ['l', .045, s * .29, .32, s * .62, .38]),
    ['-c', -.14, -.18, .05], ['-c', .14, -.18, .05], ['-e', 0, -.74, .1, .07]],
  bird: [['e', -.05, -.08, .5, .3, .2], ['c', .45, .26, .22], ['p', .62, .32, .92, .22, .62, .16], ['p', -.5, -.1, -.95, -.02, -.86, -.32], ['-c', .5, .32, .045], ['l', .035, -.05, -.36, -.1, -.66, .08, -.66]],
  cat: [['c', 0, -.1, .62], ['p', -.58, .12, -.52, .92, -.14, .46], ['p', .58, .12, .52, .92, .14, .46], ['-e', -.24, -.02, .1, .14], ['-e', .24, -.02, .1, .14], ['-p', 0, -.26, -.08, -.18, .08, -.18],
    ...[-1, 1].flatMap(s => [['-l', .022, s * .16, -.32, s * .7, -.26], ['-l', .022, s * .16, -.36, s * .7, -.44]])],
  snake: [['l', .12, .62, .62, .1, .46, -.45, .18, -.4, -.12, .15, -.2, .42, -.48, .05, -.8, -.6, -.72], ['e', .72, .66, .2, .14, -.3], ['-c', .76, .72, .035]],
  shield: [['p', -.8, .85, .8, .85, .8, .1, .5, -.52, 0, -.95, -.5, -.52, -.8, .1], ['-p', -.62, .68, .62, .68, .62, .14, .38, -.4, 0, -.74, -.38, -.4, -.62, .14], ['b', 0, -.02, .16, 1.2], ['b', 0, .28, .98, .16]],
};
// the words for them (each crest's own name too)
export const CREST_WORDS = {
  stars: 'star', hearts: 'heart', skulls: 'skull', 'skull and crossbones': 'crossbones', 'jolly roger': 'crossbones', crowns: 'crown', tiara: 'crown',
  blade: 'sword', 'crossed swords': 'swords', 'two swords': 'swords', crucifix: 'cross', crescent: 'moon', 'crescent moon': 'moon', sunburst: 'sun',
  'lightning bolt': 'lightning', bolt: 'lightning', thunderbolt: 'lightning', thunder: 'lightning', fire: 'flame', flames: 'flame', oak: 'tree', 'oak tree': 'tree', 'pine tree': 'pine',
  fir: 'pine', 'christmas tree': 'pine', castle: 'tower', keys: 'key', 'fleur de lis': 'lily', 'fleur-de-lis': 'lily', flower: 'rose', flowers: 'rose', roses: 'rose',
  'paw print': 'paw', paws: 'paw', wing: 'wings', 'angel wings': 'wings', eyes: 'eye', gem: 'diamond', jewel: 'diamond', axes: 'axe', 'battle axe': 'axe',
  arrows: 'arrow', leaves: 'leaf', snow: 'snowflake', 'music note': 'note', 'musical note': 'note', fishes: 'fish', mountains: 'mountain', lions: 'lion',
  wolves: 'wolf', eagles: 'eagle', hawk: 'eagle', falcon: 'eagle', phoenix: 'eagle', horses: 'horse', pony: 'horse', unicorn: 'horse', deer: 'stag', antlers: 'stag',
  birds: 'bird', dove: 'bird', raven: 'bird', crow: 'bird', cats: 'cat', kitten: 'cat', snakes: 'snake', serpent: 'snake', shields: 'shield',
};
// the crests that are animals (on a front or a side as a crest; one asked for on a top stands there, a table with a cat on it)
const ANIMALS = new Set(['lion', 'wolf', 'eagle', 'horse', 'stag', 'bird', 'cat', 'fish', 'snake']);
export const isSymbol = name => !!CRESTS[name] && !ANIMALS.has(name);
// the crest for some words ('a lion', 'two crossed swords'), or null: the longest run of words that names one
export function crestFor(text) {
  const t = String(text || '').toLowerCase().replace(/[^a-z\s-]+/g, ' ').split(/\s+/).filter(w => w && !/^(a|an|the|two|some)$/.test(w));
  for (let n = Math.min(3, t.length); n >= 1; n--) for (let i = t.length - n; i >= 0; i--) {
    const p = t.slice(i, i + n).join(' '), k = CREST_WORDS[p] || (CRESTS[p] ? p : null);
    if (k) return k;
  }
  return null;
}

// ---- masks and outlines
/** A crest's mask: an N x N grid (row 0 at the top), 1 inside. */
export function crestMask(name, n = N) {
  const key = name + '|' + n; let m = MASKS.get(key);
  // (while a thing is being made, worked out in a worker: job-worker.js 'crestMask')
  if (!m && loading() && CRESTS[name]) { const got = need('Models', 'crest|' + key, () => canRun() && run('crestMask', { name, n })); if (got) m = keep(MASKS, key, got); }
  if (!m) { pause('Models'); try { m = maskOf(name, n); keep(MASKS, key, m); } finally { built(); } }   // (kept: while a thing loads, a frame may go by before it: slices.js)
  return m.slice();
}
// (worked out once a crest and size: a shield with a lion on it made again draws the same lion; at most a few dozen kept)
const MASKS = new Map(), OUTLINES = new Map(), KEEP = 48;
function keep(map, key, v) { map.set(key, v); if (map.size > KEEP) map.delete(map.keys().next().value); return v; }
// a mask's outlines, and those of it grown by r cells, kept by what is in the mask (the same crest or the same animal
// seen from its side: the same outlines, bit for bit)
const hashOf = (a, h = 2166136261) => { const u = new Uint32Array(a.buffer, a.byteOffset, a.byteLength >> 2); for (let i = 0; i < u.length; i++) h = Math.imul(h ^ u[i], 16777619); return (h >>> 0) + ':' + u.length; };
function outlinesKept(m, n, r) {
  const key = hashOf(m, 2166136261 ^ n) + '|' + r; let out = OUTLINES.get(key);
  if (!out) out = keep(OUTLINES, key, outlinesOf(r ? grow(m, n, r) : m, n));
  return out;
}
export function maskOf(name, n) {
  const steps = CRESTS[name], f = testOf(steps), m = new Float32Array(n * n);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    let k = 0;   // (four samples a cell: edges a little soft, so the outline is smooth)
    for (const [a, b] of [[.25, .25], [.75, .25], [.25, .75], [.75, .75]]) if (f(-1.04 + 2.08 * (i + a) / n, 1.04 - 2.08 * (j + b) / n)) k++;
    m[j * n + i] = k / 4;
  }
  return m;
}
/** A mask grown or shrunk by r cells (a dark edge round it, a cleared field under it). */
// (the most, or least, of the mask over a disc round each cell, outside the grid counting as 0: the disc taken as rows,
// each row's most over a run of cells found for every cell at once (van Herk), so a wide edge costs little more)
export function grow(m, n, r) {
  const out = new Float32Array(n * n), rr = Math.ceil(Math.abs(r)), up = Math.sign(r) > 0, rows = new Map(), half = [];
  for (let dj = -rr; dj <= rr; dj++) { let w = -1; for (let di = 0; di <= rr; di++) if (di * di + dj * dj <= r * r) w = di; half.push(w); if (w >= 0 && !rows.has(w)) rows.set(w, runs(m, n, w, up)); }
  out.fill(up ? 0 : 1);
  for (let k = 0; k < half.length; k++) {
    const w = half[k]; if (w < 0) continue;
    const R = rows.get(w), dj = k - rr;
    for (let j = 0; j < n; j++) {
      const y = j + dj, o = j * n;
      if (y < 0 || y >= n) { for (let i = 0; i < n; i++) out[o + i] = up ? Math.max(out[o + i], 0) : Math.min(out[o + i], 0); continue; }
      const q = y * n;
      if (up) for (let i = 0; i < n; i++) { const v = R[q + i]; if (v > out[o + i]) out[o + i] = v; }
      else for (let i = 0; i < n; i++) { const v = R[q + i]; if (v < out[o + i]) out[o + i] = v; }
    }
  }
  return out;
}
// each row's most (or least) over the 2w + 1 cells round each cell, outside the grid 0
function runs(m, n, w, up) {
  const out = new Float32Array(n * n), L = n + 2 * w, B = 2 * w + 1, a = new Float32Array(L), g = new Float32Array(L), h = new Float32Array(L);
  for (let j = 0; j < n; j++) {
    for (let k = 0; k < L; k++) { const i = k - w; a[k] = i >= 0 && i < n ? m[j * n + i] : 0; }
    for (let k = 0; k < L; k++) g[k] = k % B === 0 ? a[k] : up ? Math.max(g[k - 1], a[k]) : Math.min(g[k - 1], a[k]);
    for (let k = L - 1; k >= 0; k--) h[k] = k % B === B - 1 || k === L - 1 ? a[k] : up ? Math.max(h[k + 1], a[k]) : Math.min(h[k + 1], a[k]);
    for (let i = 0; i < n; i++) out[j * n + i] = up ? Math.max(h[i], g[i + 2 * w]) : Math.min(h[i], g[i + 2 * w]);
  }
  return out;
}
/** Where a mask's weight is (its middle by area, not by its box: a crest leans) and how wide and tall it is, in cells. */
export function weightOf(m, n) {
  let s = 0, sx = 0, sy = 0, x0 = n, x1 = 0, y0 = n, y1 = 0;
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const v = m[j * n + i]; if (v > .5) { s += v; sx += v * i; sy += v * j; x0 = Math.min(x0, i); x1 = Math.max(x1, i); y0 = Math.min(y0, j); y1 = Math.max(y1, j); } }
  return s ? { x: sx / s, y: sy / s, w: x1 - x0 + 1, h: y1 - y0 + 1, x0, y0, x1, y1 } : null;
}
/** A mask's outlines as polygons, each { outer: [[x, y]...], holes: [[[x, y]...]] }, in cells (y down), thinned. */
export function outlinesOf(m, n, level = .5) {
  // (padded by one empty cell all round, so a crest at the edge still closes)
  const P = n + 2, padded = new Float64Array(P * P);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) padded[(j + 1) * P + i + 1] = m[j * n + i];
  const [multi] = contours().size([P, P]).smooth(true).thresholds([level])(padded);
  return multi.coordinates.map(poly => ({ outer: thin(poly[0].map(([x, y]) => [x - 1, y - 1])), holes: poly.slice(1).map(h => thin(h.map(([x, y]) => [x - 1, y - 1]))) }))
    .filter(p => p.outer.length >= 3);
}
// an outline without points on top of each other, or rings too small to see (a tenth of a cell across)
function ring(pts) {
  const out = [];
  for (const p of pts) { const q = out.at(-1); if (!q || Math.abs(p[0] - q[0]) + Math.abs(p[1] - q[1]) > 1e-6) out.push(p); }
  while (out.length > 1 && Math.abs(out[0][0] - out.at(-1)[0]) + Math.abs(out[0][1] - out.at(-1)[1]) <= 1e-6) out.pop();
  let a = 0; for (let i = 0; i < out.length; i++) { const p = out[i], q = out[(i + 1) % out.length]; a += p[0] * q[1] - q[0] * p[1]; }
  return out.length >= 3 && Math.abs(a / 2) > .01 ? out : [];
}
// fewer points where the outline is straight (Douglas-Peucker, a third of a cell: a crest's triangles are a phone's)
function thin(pts, tol = .3) {
  if (pts.length < 8) return pts;
  const keep = new Uint8Array(pts.length); keep[0] = keep[pts.length - 1] = 1;
  const stack = [[0, pts.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop(); let best = -1, bd = tol;
    for (let i = a + 1; i < b; i++) { const d = segDist(pts[i][0], pts[i][1], pts[a][0], pts[a][1], pts[b][0], pts[b][1]); if (d > bd) { bd = d; best = i; } }
    if (best >= 0) { keep[best] = 1; stack.push([a, best], [best, b]); }
  }
  const out = pts.filter((_, i) => keep[i]);
  if (out.length > 1 && out[0][0] === out.at(-1)[0] && out[0][1] === out.at(-1)[1]) out.pop();
  return out;
}

/**
 * The outline of a made thing from its best side (the side it shows most of: a horse from the side, a tree from the
 * front): its triangles laid flat on that side's plane and filled into a mask, as crestMask's. { mask, side }.
 */
export function silhouetteMask(object, n = N) {
  object.updateMatrixWorld(true);
  const tris = trianglesOf(object);
  if (!tris.length) return { mask: new Float32Array(n * n), side: 'front' };
  const key = hashOf(tris, 2166136261 ^ n), kept = SILHOUETTES.get(key);   // (the same thing again: the same outline)
  if (kept) return { mask: kept.mask.slice(), side: kept.side };
  // (while a thing is being made, filled in a worker: job-worker.js 'silhouette')
  const sent = loading() && need('Models', 'outline|' + key, () => canRun() && run('silhouette', { tris: tris.slice(), n }));
  if (sent) { keep(SILHOUETTES, key, { mask: sent.mask.slice(), side: sent.side }); return { mask: sent.mask.slice(), side: sent.side }; }
  let best = null;
  pause('Models');
  try { best = bestSide(tris, n); keep(SILHOUETTES, key, { mask: best.mask.slice(), side: best.side }); } finally { built(); }
  return { mask: best.mask, side: best.side };
}
/** silhouetteMask's work on the triangles (trianglesOf): { mask, side } (also what job-worker.js 'silhouette' answers). */
export function bestSide(tris, n) {
  let best = null;
  for (const [side, u, v, flip] of [['front', 0, 1, 1], ['side', 2, 1, -1]]) {   // (x up y from the front; z up y from the side, its front to the right)
    const mask = fill(tris, n, u, v, flip), area = mask.reduce((s, q) => s + q, 0);
    if (!best || area > best.area * 1.15) best = { mask, side, area };
  }
  return { mask: best.mask, side: best.side };
}
const SILHOUETTES = new Map();
/**
 * How much of each side a made thing covers, in square metres: { front, side, top } (rays-free: its triangles laid flat on
 * each plane, on a coarse grid). A table covers little of its front (legs) and all of its top.
 */
export function coverOf(object, n = 32) {
  object.updateMatrixWorld(true);
  const tris = trianglesOf(object), out = {};
  if (!tris.length) return { front: 0, side: 0, top: 0 };
  for (const [side, u, v] of [['front', 0, 1], ['side', 2, 1], ['top', 0, 2]]) {
    let a0 = Infinity, a1 = -Infinity, b0 = Infinity, b1 = -Infinity;
    for (let q = 0; q < tris.length; q += 3) { a0 = Math.min(a0, tris[q + u]); a1 = Math.max(a1, tris[q + u]); b0 = Math.min(b0, tris[q + v]); b1 = Math.max(b1, tris[q + v]); }
    const m = fill(tris, n, u, v, 1), span = Math.max(a1 - a0, b1 - b0, 1e-6), cell = span / (n * .92);
    out[side] = m.reduce((s, q) => s + q, 0) * cell * cell;
  }
  return out;
}
// (every triangle's corners in the thing's space, three numbers a corner, nine a triangle)
function trianglesOf(object) {
  let n = 0; const meshes = [];
  object.traverseVisible(m => {
    if (!m.isMesh || !m.geometry?.attributes?.position || m.userData.fur !== undefined) return;
    const idx = m.geometry.index, cnt = idx ? idx.count : m.geometry.attributes.position.count; meshes.push(m); n += Math.floor(cnt / 3) * 3;
  });
  const T = new Float64Array(n * 3); let o = 0;
  for (const m of meshes) {
    const pos = m.geometry.attributes.position, idx = m.geometry.index, e = m.matrixWorld.elements, cnt = idx ? idx.count : pos.count;
    for (let t = 0; t + 2 < cnt; t += 3) for (let k = t; k < t + 3; k++) {
      const i = idx ? idx.getX(k) : k, x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
      T[o++] = e[0] * x + e[4] * y + e[8] * z + e[12]; T[o++] = e[1] * x + e[5] * y + e[9] * z + e[13]; T[o++] = e[2] * x + e[6] * y + e[10] * z + e[14];
    }
  }
  return T;
}
function fill(T, n, u, v, flip) {
  const cnt = T.length / 3;
  let a0 = Infinity, a1 = -Infinity, b0 = Infinity, b1 = -Infinity;
  for (let q = 0; q < cnt; q++) { a0 = Math.min(a0, T[q * 3 + u] * flip); a1 = Math.max(a1, T[q * 3 + u] * flip); b0 = Math.min(b0, T[q * 3 + v]); b1 = Math.max(b1, T[q * 3 + v]); }
  const span = Math.max(a1 - a0, b1 - b0, 1e-6), k = (n * .92) / span, ox = (n - (a1 - a0) * k) / 2, oy = (n - (b1 - b0) * k) / 2;
  const S = 2, W = n * S, hi = new Uint8Array(W * W);   // (twice as fine, then down: a soft edge)
  const X = q => (ox + (T[q * 3 + u] * flip - a0) * k) * S, Y = q => (n - oy - (T[q * 3 + v] - b0) * k) * S;
  for (let t = 0; t + 2 < cnt; t += 3) {
    const x1 = X(t), y1 = Y(t), x2 = X(t + 1), y2 = Y(t + 1), x3 = X(t + 2), y3 = Y(t + 2);
    const d = (x2 - x1) * (y3 - y1) - (x3 - x1) * (y2 - y1); if (Math.abs(d) < 1e-9) continue;
    const i0 = Math.max(0, Math.floor(Math.min(x1, x2, x3))), i1 = Math.min(W - 1, Math.ceil(Math.max(x1, x2, x3))), j0 = Math.max(0, Math.floor(Math.min(y1, y2, y3))), j1 = Math.min(W - 1, Math.ceil(Math.max(y1, y2, y3)));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      if (hi[j * W + i]) continue;   // (already in: most of a fine mesh's small triangles fall on cells others have filled)
      const px = i + .5, py = j + .5, w1 = ((x2 - px) * (y3 - py) - (x3 - px) * (y2 - py)) / d, w2 = ((x3 - px) * (y1 - py) - (x1 - px) * (y3 - py)) / d;
      if (w1 >= -1e-6 && w2 >= -1e-6 && w1 + w2 <= 1 + 1e-6) hi[j * W + i] = 1;
    }
  }
  const m = new Float32Array(n * n);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) m[j * n + i] = (hi[2 * j * W + 2 * i] + hi[2 * j * W + 2 * i + 1] + hi[(2 * j + 1) * W + 2 * i] + hi[(2 * j + 1) * W + 2 * i + 1]) / 4;
  return m;
}
export { N as CREST_GRID };

/**
 * A crest's three layers as geometry in the xy plane, its weight at the middle (0, 0), `size` across its larger side,
 * facing +z: the crest (`depth` deep, a bevel round it, no back: it lies on a face), a dark edge round it (flat), and the field
 * cleared under it (flat, wider still). Each is null when the mask is empty. Needs three's Shape and ExtrudeGeometry
 * (passed in: kept out of this file's imports so it loads in the dataset builder).
 */
// an extrusion without its back (the triangles all at its lowest z): it lies on a face, a third fewer triangles
function noBack(geo) {
  const g = geo.index ? geo.toNonIndexed() : geo, P = g.attributes.position, U = g.attributes.uv, N = g.attributes.normal, keep = [];
  let lo = Infinity; for (let v = 0; v < P.count; v++) lo = Math.min(lo, P.getZ(v));
  for (let t = 0; t + 2 < P.count; t += 3) if (!(P.getZ(t) < lo + 1e-7 && P.getZ(t + 1) < lo + 1e-7 && P.getZ(t + 2) < lo + 1e-7)) keep.push(t, t + 1, t + 2);
  for (const [name, A] of [['position', P], ['uv', U], ['normal', N]]) if (A) { const arr = new Float32Array(keep.length * A.itemSize); keep.forEach((v, i) => { for (let c = 0; c < A.itemSize; c++) arr[i * A.itemSize + c] = A.array[v * A.itemSize + c]; }); g.setAttribute(name, new A.constructor(arr, A.itemSize)); }
  g.clearGroups(); if (g !== geo) geo.dispose();
  return g;
}
export function crestLayers(mask, n, size, depth, three, o = {}) {
  // (kept by everything they are made from, and handed out as copies: the one asking moves and bends them)
  const key = hashOf(mask, 2166136261 ^ n) + '|' + size + '|' + depth + '|' + o.edge + '|' + o.field, copy = L => L && { crest: L.crest?.clone() ?? null, edge: L.edge?.clone() ?? null, field: L.field?.clone() ?? null, size: { ...L.size } };
  if (LAYERS.has(key)) return copy(LAYERS.get(key));
  // (while a thing is being made, made in a worker: job-worker.js 'crestLayers')
  if (loading()) {
    const sent = need('Models', 'layers|' + key, () => canRun() && run('crestLayers', { mask: mask.slice(), n, size, depth, o: { edge: o.edge, field: o.field } }).then(r => r && (([crest, edge, field]) => ({ crest, edge, field, size: r.size }))(geosOf(r.w))));
    if (sent !== undefined) { keep(LAYERS, key, sent); return copy(sent); }
  }
  pause('Models');
  let L; try { L = layersOf(mask, n, size, depth, three, o); keep(LAYERS, key, L); } finally { built(); }
  return copy(L);
}
const LAYERS = new Map();
function layersOf(mask, n, size, depth, { Shape, Path, ExtrudeGeometry, ShapeGeometry }, o) {
  const w = weightOf(mask, n); if (!w) return null;
  const k = size / Math.max(w.w, w.h), cx = w.x + .5, cy = w.y + .5;
  // (each outline tried on its own: one that does not triangulate, a ring that touches itself, loses its holes, then
  // goes, and the rest still stand)
  const at = ([x, y]) => ({ x: (x - cx) * k, y: (cy - y) * k }), ok = s => { try { const g = new ShapeGeometry(s); const fine = g.attributes.position.count > 0; g.dispose(); return fine; } catch (e) { return false; } };
  const toShapes = r => outlinesKept(mask, n, r).map(p => {
    const s = new Shape(ring(p.outer).map(at));
    s.holes = p.holes.map(ring).filter(h => h.length >= 3).map(h => new Path(h.map(at)));
    if (ok(s)) return s;
    s.holes = []; return ok(s) ? s : null;
  }).filter(Boolean);
  const bevel = Math.min(depth * .45, size * .012), solid = (shapes, d, b) => shapes.length ? noBack(new ExtrudeGeometry(shapes, { depth: Math.max(1e-4, d - 2 * b), bevelEnabled: b > 0, bevelThickness: b, bevelSize: b, bevelSegments: 1, curveSegments: 4 }).translate(0, 0, b)) : null;
  const plain = shapes => (shapes.length ? new ShapeGeometry(shapes, 4) : null);
  const edgeR = Math.max(1.5, n * (o.edge ?? .022)), fieldR = Math.max(edgeR + 2, n * (o.field ?? .07));
  const crest = solid(toShapes(0), depth, bevel);
  const edge = o.edge === 0 ? null : plain(toShapes(edgeR));
  const field = o.field === 0 ? null : plain(toShapes(fieldR));
  return { crest, edge, field, size: { w: w.w * k, h: w.h * k } };
}

/** crestLayers' work for a worker (job-worker.js 'crestLayers'): the layers as wire (geo-wire.js), or null. */
export function crestLayersArrays({ mask, n, size, depth, o }, three) {
  const L = layersOf(mask, n, size, depth, three, o); if (!L) return null;
  const w = wireOf([L.crest, L.edge, L.field]);
  return { w: { lists: w.lists, attrs: w.attrs, geos: w.geos }, size: L.size };
}

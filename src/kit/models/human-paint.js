// The paint of a head of gs.models.human: what is too fine for the head's own points to carry. Brows made of hairs, the dark
// line of the lashes along each lid, lips with an edge to them. It is worked out here, in code, into one small picture for each
// look (no image files): the left half of the face from in front (the right half is its mirror), about a third of a millimetre
// a dot. The picture multiplies the skin's own colour, which stays in the points (so the same skin, the same shading in the
// creases, the same people far off), and each point of the head says where it is on the picture (faceUV: a second set of UVs).
// The shapes it paints are the ones the sculpting carves (human-head.js: eyeRim, browOf, mouthAt), so the colour lies where the
// shape is, and it rides the skin as the face moves. No three.js: plain numbers in, bytes out. Kit use only.
import { lumps } from './field.js';
import { HC, EYE, eyeOf, noseOf, esOf, rimOf, browOf, mouthAt, mouthHalf, mouthY, lipLine, beardArea, ss, bump } from './human-head.js';
import { skinAt } from './human-fit.js';

const abs = Math.abs, mx = Math.max, mn = Math.min;
/**
 * The picture: w by h dots for the part of the face from its middle out to x1 and from y0 to y1 (metres, y from the line of the
 * eyes); z0: only what stands this far in front of the middle of the head is on it (the back of the head would land on the face);
 * plain: the value that leaves the skin as it is (under 1, so paint can lighten as well as darken: the material's colour is 1 / plain).
 */
export const FACE = { w: 256, h: 512, x1: .08, y0: -.125, y1: .045, z0: .048, plain: .8 };
/** A real face's picture (f.real) reaches higher, to take in the lines across the forehead (its rows a little taller: .4 mm). */
export const FACE_REAL = { ...FACE, y1: .085 };
/** Where a point of the head (the person's space) is on the picture (L: FACE, or FACE_REAL for a real face): out = [u, v]. Whatever is not the front of the face lands on the picture's edge, which is plain. */
export function faceUV(x, y, z, out, L = FACE) {
  const u = (abs(x) + 6 * mx(0, L.z0 - (z - HC[2]))) / L.x1, v = (y - HC[1] - L.y0) / (L.y1 - L.y0);
  out[0] = u < 0 ? 0 : u > 1 ? 1 : u; out[1] = v < 0 ? 0 : v > 1 ? 1 : v; return out;
}
// sRGB bytes from light (the picture is read as sRGB). Looked up: a power for every dot was most of the time a picture took. ENC is
// the byte at each of 4096 steps of light (never more than one byte apart), STEP the light at which each byte begins, so the answer is exact
const ENC = new Uint8Array(4097), STEP = new Float64Array(257);
for (let i = 0; i <= 4096; i++) { const v = i / 4096; ENC[i] = Math.round(255 * (v <= .0031308 ? 12.92 * v : 1.055 * Math.pow(v, 1 / 2.4) - .055)); }
for (let b = 0; b <= 256; b++) { const s = (b - .5) / 255; STEP[b] = b === 0 ? -1 : b === 256 ? 2 : s <= .04045 ? s / 12.92 : Math.pow((s + .055) / 1.055, 2.4); }
const enc = v => { if (v <= 0) return 0; if (v >= 1) return 255; const b = ENC[(v * 4096) | 0]; return v >= STEP[b + 1] ? b + 1 : b; };

/**
 * How much of a brow is at a point (x from the middle of the face, hy from the eyes): 0..1. B: browOf()'s three points; fem: a woman's (finer,
 * with more of an arch to its edge). A band along the round through the three points, blunt at its inner end and running to a point at its
 * tail, made of hairs: they stand up at the inner end and lie along the brow towards the tail, and the band's edges are their ends.
 */
export function browAt(x, hy, B, fem, real = false) {
  const [b0, b1, b2] = B, x0 = b0[0], x1 = b1[0], x2 = b2[0]; if (x < x0 - .004 || x > x2 + .003) return 0;
  // the middle line: the round through the three points
  const yc = b0[1] * (x - x1) * (x - x2) / ((x0 - x1) * (x0 - x2)) + b1[1] * (x - x0) * (x - x2) / ((x1 - x0) * (x1 - x2)) + b2[1] * (x - x0) * (x - x1) / ((x2 - x0) * (x2 - x1)), dy = hy - yc;
  const t = (x - x0) / (x2 - x0), full = real ? (fem ? .0032 : .0046) : fem ? .0019 : .0027, half = full * (1 - .72 * ss(.45, 1.02, t)) * ss(-.14, .04, t);
  if (abs(dy) > half * 1.6 + .0006) return 0;
  // the hairs: lines that lean out along the brow, more upright by the nose; each a little longer or shorter, darker or lighter than the next
  const lean = 1.5 - 1.25 * ss(0, .8, t), q = (x - dy / lean) * 3100, hair = lumps(q, 3.7, fem ? 9.1 : 2.3), fine = lumps(q * 2.3 + 11, 1.9, 5.5);
  // (a real face's: a soft shadow of the brow, with no hairs of its own: its strands are laid over it, human-head.js eyeParts. Painted hairs
  // with sharp ends under them had made each brow a band of dark scratches)
  const edge = half * (1 + (real ? .06 : .32) * hair + .12 * fine), soft = real ? .0011 : .00035, k = ss(edge + soft, edge - soft, abs(dy) + (dy > 0 ? 0 : .12 * half));
  // The upright hairs start sparsely beside the nose. Let skin show
  // through there and along the thin tail even after the strands fade.
  const density = real ? (.53 + .47 * ss(-.04, .24, t)) * (1 - .29 * ss(.64, 1, t)) : 1;
  return density * k * (.95 + .05 * fine) * ss(1.06, .97, t);
}

// a hash of whole numbers, 0..1 (the same on every phone)
const M4 = [0, 0, 0, 0];
const hash = (a, b, c) => { let q = (a * 374761393 + b * 668265263 + c * 2147483647) | 0; q = (q ^ (q >>> 13)) * 1274126177 | 0; return ((q ^ (q >>> 16)) >>> 0) / 4294967296; };
// how far a point is from a line from (x0, y0) to (x1, y1), and how far along it (0..1): out
const seg = (x, y, x0, y0, x1, y1, out) => {
  const ex = x1 - x0, ey = y1 - y0, t = mx(0, mn(1, ((x - x0) * ex + (y - y0) * ey) / (ex * ex + ey * ey)));
  out[0] = Math.hypot(x - x0 - ex * t, y - y0 - ey * t); out[1] = t; return out;
};
const S2 = [0, 0];
/**
 * The fine lines of a real face f ({ age, soft, lips, aseed }) at a point (x from the middle, hy from the eyes; rim: rimOf(f)): how deep a
 * line is there, 0..1 (a full one about a fifth of a millimetre). They come with age, each kind in its own time: across the forehead from
 * the late twenties, between the brows from the late thirties (less on a woman), crow's feet fanning from the outer corner of each eye
 * from the mid thirties, under the lower lids from forty, and the fine upright lines over the upper lip from fifty. Each wavers and
 * breaks off here and there, and no two faces have them the same (aseed).
 */
export function linesAt(x, hy, f, rim) {
  const age = f.age ?? 30, fem = (f.soft || 0) > .5, ph = (f.aseed || 0) * 3.7; let d = 0;
  // across the forehead: four rows over the brows, the middle two deepest
  const af = ss(27, 62, age);
  if (af > 0 && hy > .03 && hy < .08 && x < .05) for (let k = 0; k < 4; k++) {
    const yk = .036 + .0095 * k + .0013 * Math.sin(x * 95 + k * 1.7 + ph) + .0005 * lumps(x * 300 + k * 5.3, k * 3.1, ph), w = .0006 + .00025 * af;
    const v = bump(hy - yk, 0, w); if (v < .01) continue;
    d = mx(d, v * af * (k === 1 || k === 2 ? 1 : .7) * ss(-.25, .35, lumps(x * 80 + k * 7.1 + ph, k * 2.3, 1.7)) * ss(.046 + .002 * k, .03, x));
  }
  // between the brows: one upright line each side, leaning out towards the top
  const ag = ss(37, 72, age) * (fem ? .5 : 1);
  if (ag > 0 && hy > .008 && hy < .034 && x < .016) { const x0 = .0062 + .0012 * Math.sin(ph), xl = x0 + (hy - .008) * .14; d = mx(d, ag * .8 * bump(x - xl, 0, .0006) * ss(.008, .013, hy) * ss(.034, .026, hy)); }
  // crow's feet: four lines fanning out from the outer corner of the eye, the lowest running down over the cheekbone
  const ac = ss(33, 66, age), ox = rim.cx + rim.w + .0015, oy = -.0008;
  if (ac > 0 && x > ox - .002 && x < ox + .02 && abs(hy - oy) < .016) for (const [a, l] of [[-.6, .011], [-.22, .013], [.14, .012], [.5, .009]]) {
    const ang = a + .08 * Math.sin(ph + a * 5), L = l * (.8 + .4 * ac), x0 = ox + .0035 * Math.cos(ang), y0 = oy + .0035 * Math.sin(ang);
    seg(x, hy, x0, y0, ox + (.0035 + L) * Math.cos(ang), oy + (.0035 + L) * Math.sin(ang), S2);
    d = mx(d, ac * .75 * bump(S2[0], 0, .00055 + .00025 * ac) * ss(0, .15, S2[1]) * ss(1, .5, S2[1]) * ss(-.3, .3, lumps(S2[1] * 6 + a * 9, ph, 1.3)));
  }
  // under the lower lids: two fine arcs, lower and longer the older
  const au = ss(40, 76, age);
  if (au > 0 && hy < -.008 && hy > -.026 && x > .018 && x < .054) for (let k = 0; k < 2; k++) {
    const yk = -.0118 - .0032 * k - .0015 * au + .0048 * ((x - .034) / .016) ** 2; d = mx(d, au * (.6 - .2 * k) * bump(hy - yk, 0, .0005) * bump(x, .034, .011 + .003 * k));
  }
  // across the lips: their own fine creases (lipLines), at any age
  if (x < .034 && hy < -.045 && hy > -.092) { const lp = mouthAt(x, hy, f, M4)[1]; if (lp > 0) d = mx(d, .5 * lp * lipLines(x, hy, f)); }
  // over the upper lip: fine upright lines from its edge towards the nose
  const al = ss(50, 82, age) * (fem ? 1 : .55);
  if (al > 0 && x < .02 && hy > -.064 && hy < -.045) {
    const top = lipLine(x, f) + .0078 * (f.lips || 1) * (1 - .6 * ss(.008, .02, x)), i = Math.floor(x / .0034), xi = (i + .5 + .5 * (hash(i, 7, ph | 0) - .5)) * .0034, len = .004 + .004 * hash(i, 9, ph | 0);
    d = mx(d, al * .5 * hash(i, 5, ph | 0) * bump(x - xi, 0, .0004) * ss(top, top + .001, hy) * ss(top + len, top + len * .5, hy));
  }
  return mn(1, d);
}
/**
 * The fine lines across a real face's lips at a point (0..1): upright creases from the line between the lips out to each lip's border, a
 * millimetre or so apart, leaning out towards the corners as the lips curve, each its own depth and broken here and there; none right at
 * the line between the lips. They are what a lip is seen by close up: without them a lip read as smooth pink plastic.
 */
export function lipLines(x, hy, f) {
  const ph = (f.aseed || 0) * 3.7 | 0, v = hy - lipLine(x, f), xs = x - v * .35 * ss(.004, .024, x), s = .0012, i = Math.floor(xs / s), xi = (i + .5 + .7 * (hash(i, 11, ph) - .5)) * s;
  return bump(xs - xi, 0, .00026) * (.45 + .55 * hash(i, 13, ph)) * ss(.0003, .0016, Math.abs(v)) * ss(-.35, .25, lumps(xs * 900, hy * 380, ph + 1.3));
}
/** How oily a real face's skin is at a point (0..1): the middle of the forehead, down the nose, the chin, and the lips. */
export function oilAt(x, hy, lip) {
  return mx(.85 * ss(.034, .014, x) * ss(.015, .032, hy), .88 * ss(.017, .008, x) * ss(-.052, -.042, hy) * ss(.03, .016, hy), .6 * ss(.016, .006, x) * ss(-.098, -.108, hy), lip);   // (the lips, 1, the only part above nine tenths: moist, hd3d-gpu.js)
}
/**
 * The fine detail of a real face (o as for paintFace) as a picture of two numbers a dot, laid on as the paint is (FACE_REAL): how high the skin
 * is there (1 its own surface, lower in a line: linesAt), and how oily (oilAt). WebGPU bends the light by the first and makes the skin
 * shinier by the second (hd3d-gpu.js sss twin); WebGL shows the lines in the paint alone. Returns its bytes (RG, w * h * 2, the bottom row first).
 */
export function paintDetail(o) {
  const { w, h, x1, y0, y1 } = FACE_REAL, f = o.face, rim = rimOf(f), px = new Uint8Array(w * h * 2), m3 = [0, 0, 0, 0], EF = eyeOf(f), ex0 = rim.cx - rim.w, ex1 = rim.cx + rim.w;
  for (let j = 0; j < h; j++) {
    const hy = y0 + (j + .5) / h * (y1 - y0);
    for (let i = 0; i < w; i++) {
      const x = (i + .5) / w * x1, lip = hy < -.045 && hy > -.092 && x < .034 ? mouthAt(x, hy, f, m3)[1] : 0, at = (j * w + i) * 2;
      // (the lower lid's waterline wet as the lips are: the thin bright line of tears along it that real eyes have and a doll's lacks)
      let wet = 0; if (abs(hy - EF[1]) < .02 && x > ex0 - .002 && x < ex1 + .002) { const q = rim(x, hy); if (!q[1]) wet = .97 * ss(.0009, .0001, q[0]) * ss(-.15, .1, (x - ex0) / (ex1 - ex0)) * ss(1.1, .9, (x - ex0) / (ex1 - ex0)); }
      px[at] = Math.round(255 * (1 - linesAt(x, hy, f, rim))); px[at + 1] = Math.round(255 * mx(oilAt(x, hy, lip), wet));
    }
  }
  for (let i = 0; i < w; i++) { px[i * 2] = px[((h - 1) * w + i) * 2] = 255; px[i * 2 + 1] = px[((h - 1) * w + i) * 2 + 1] = 0; }   // (the edges, where everything off the face lands: plain)
  for (let j = 0; j < h; j++) { px[(j * w + w - 1) * 2] = 255; px[(j * w + w - 1) * 2 + 1] = 0; }
  return px;
}

/**
 * The lines that come and go with a real face's expressions, at a point (as linesAt): how deep each kind is there (0..1), into out:
 * [0] the rows across the forehead (brows raised), [1] the upright lines between the brows and the one across the root of the nose (a frown),
 * with the little slanting lines down the sides of the nose (a nose screwed up), [2] crow's feet and the bunching under the lower lid (a smile,
 * a squint), [3] the fold from the nose to the mouth, deepened (a smile, a sneer). Young skin folds too, only less deep; each wavers and
 * breaks off, and no two faces have them the same (aseed). The rest of the time the skin is smooth there, but for the fine lines of age.
 */
export function wrinklesAt(x, hy, f, rim, out) {
  const age = f.age ?? 30, deep = .55 + .45 * ss(18, 62, age), ph = (f.aseed || 0) * 3.7, NS = f.nose || 1, NW = f.noseW || 1, a = ss(24, 78, age);
  out[0] = out[1] = out[2] = out[3] = 0;
  // across the forehead: five rows from temple to temple, each arching a little over its brow, the middle three deepest
  if (hy > .028 && hy < .084 && x < .06) for (let k = 0; k < 5; k++) {
    const yk = .033 + .0098 * k + .0022 * bump(x, .031, .016) + .0014 * Math.sin(x * 70 + k * 1.9 + ph) + .0005 * lumps(x * 260 + k * 4.1, k * 2.7, ph), w = .0008 + .0004 * deep;
    const v = bump(hy - yk, 0, w); if (v < .01) continue;
    out[0] = mx(out[0], v * deep * (k > 0 && k < 4 ? 1 : .6) * ss(-.4, .25, lumps(x * 70 + k * 6.3 + ph, k * 1.9, 2.9)) * ss(.058 - .003 * k, .042 - .003 * k, x));
  }
  // between the brows: two upright lines each side, leaning out towards the top, the outer one shorter; one across the root of the nose
  if (hy > -.004 && hy < .036 && x < .02) {
    for (let k = 0; k < 2; k++) {
      const xl = .0052 + .0035 * k + .0008 * Math.sin(ph + k) + (hy - .004) * (.16 + .08 * k), lo = .004 + .003 * k, hi = .03 - .006 * k;
      out[1] = mx(out[1], deep * (1 - .35 * k) * bump(x - xl, 0, .0007 + .0002 * deep) * ss(lo, lo + .005, hy) * ss(hi, hi - .006, hy));
    }
    out[1] = mx(out[1], .75 * deep * bump(hy, .0005 + .0008 * Math.sin(x * 400 + ph), .0008) * ss(.011, .005, x));
  }
  // down the sides of the nose, below the inner corners of the eyes: two or three short slanting lines (a nose screwed up)
  if (hy < .002 && hy > -.026 && x > .004 && x < .022) for (let k = 0; k < 3; k++) {
    const x0 = .0062 + .0012 * k, y0 = -.003 - .0045 * k; seg(x, hy, x0, y0, x0 + .0075, y0 - .0085, S2);
    out[1] = mx(out[1], .8 * deep * (1 - .25 * k) * bump(S2[0], 0, .0006 + .0002 * deep) * ss(0, .2, S2[1]) * ss(1, .6, S2[1]));
  }
  // crow's feet: five lines fanning out from the outer corner of each eye, longer than the fine ones of age; and two arcs under the lower lid
  const ox = rim.cx + rim.w + .0012, oy = -.001;
  if (x > ox - .003 && x < ox + .026 && abs(hy - oy) < .022) for (const [an, l] of [[-.78, .014], [-.42, .018], [-.1, .02], [.22, .017], [.55, .012]]) {
    const ang = an + .1 * Math.sin(ph + an * 5), L = l * (.85 + .3 * deep), x0 = ox + .003 * Math.cos(ang), y0 = oy + .003 * Math.sin(ang);
    seg(x, hy, x0, y0, ox + (.003 + L) * Math.cos(ang), oy + (.003 + L) * Math.sin(ang), S2);
    out[2] = mx(out[2], deep * bump(S2[0], 0, .0006 + .0003 * deep) * ss(0, .12, S2[1]) * ss(1, .55, S2[1]) * ss(-.35, .25, lumps(S2[1] * 5 + an * 9, ph, 2.1)));
  }
  if (hy < -.006 && hy > -.026 && x > .016 && x < .056) for (let k = 0; k < 2; k++) {
    const yk = -.0108 - .0034 * k + .005 * ((x - .035) / .016) ** 2; out[2] = mx(out[2], deep * (.75 - .25 * k) * bump(hy - yk, 0, .0007) * bump(x, .036, .012 + .003 * k));
  }
  // from the wing of the nose to beside the corner of the mouth: along the fold the face always has (human-head.js reliefOf), its crease
  // deepened and run on a little further down
  const wx = f.gnm ? noseOf(f)[0] : .0108 * NS * NW, wy = f.gnm ? noseOf(f)[1] : -.039;
  if (hy < -.025 && hy > -.095 && x > .01 && x < .05) {
    seg(x, hy, wx + .0068 * NS * NW, wy + .006, .0315 + .002 * a, -.08 - .004 * a, S2);
    out[3] = deep * bump(S2[0], 0, .0012 + .0004 * deep) * ss(0, .1, S2[1]) * ss(1, .8, S2[1]);
  }
  return out;
}
/** A real face's picture of its lines that come with expressions (laid on as the paint is, FACE_WR: half as fine as the paint, as these are broader). */
export const FACE_WR = { ...FACE_REAL, w: 128, h: 256 };
/**
 * The lines that come with a real face's expressions (o as for paintFace), a picture of four numbers a dot (wrinklesAt: forehead, frown, smiling
 * eyes, nose to mouth), each how deep that kind of line is there. WebGPU sinks them into the skin by how far each expression shows
 * (hd3d-gpu.js sss, from the live face's own four numbers: human-face.js). Returns its bytes (RGBA, w * h * 4, the bottom row first).
 */
export function paintWrinkles(o) {
  const { w, h, x1, y0, y1 } = FACE_WR, f = o.face, rim = rimOf(f), px = new Uint8Array(w * h * 4), q = [0, 0, 0, 0];
  for (let j = 1; j < h - 1; j++) {
    const hy = y0 + (j + .5) / h * (y1 - y0);
    for (let i = 0; i < w - 1; i++) { wrinklesAt((i + .5) / w * x1, hy, f, rim, q); const at = (j * w + i) * 4; for (let c = 0; c < 4; c++) px[at + c] = Math.round(255 * mn(1, q[c])); }
  }
  return px;   // (the edges, where everything off the face lands, stay smooth)
}

/**
 * Where the kinds of line part in a real face's one picture of its lines (paintLines), as heights up the picture (v): the rows across the
 * forehead lie above `brow` and the crow's feet and the arcs under the lids below it; the frown's lines and those down the sides of the nose
 * lie above `nose` and the fold from the nose to the mouth below it. (Each pair has clear skin between it, a few millimetres: kit-test
 * checks that no line of either crosses.)
 */
export const LINES = { brow: (.023 - FACE_REAL.y0) / (FACE_REAL.y1 - FACE_REAL.y0), nose: (-.0235 - FACE_REAL.y0) / (FACE_REAL.y1 - FACE_REAL.y0) };
/**
 * A real face's lines in one picture (o as for paintFace), laid on as the paint is (FACE_REAL): [0] how high the skin is between its fine
 * lines and [1] how oily it is (paintDetail), [2] the forehead's rows and the smiling eyes' lines, [3] the frown's and the fold from the nose
 * to the mouth (paintWrinkles: two kinds to a number, told apart by where they are, LINES; half as fine as the rest, as they are broader).
 * One picture where there were two, because a shader may only read so many: on WebGPU 16, and the lights and the air take most of them.
 * Returns its bytes (RGBA, w * h * 4, the bottom row first).
 */
export function paintLines(o) {
  const { w, h } = FACE_REAL, W = FACE_WR.w, H = FACE_WR.h, d = paintDetail(o), q = paintWrinkles(o), px = new Uint8Array(w * h * 4);
  // (a wrinkle dot's two numbers: whichever of its pair lies on its side of the line between them)
  const A = new Uint8Array(W * H), B = new Uint8Array(W * H), jb = LINES.brow * H, jn = LINES.nose * H;
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) { const at = j * W + i; A[at] = q[at * 4 + (j + .5 > jb ? 0 : 2)]; B[at] = q[at * 4 + (j + .5 > jn ? 1 : 3)]; }
  for (let j = 0; j < h; j++) {
    // (twice as fine: each dot between the four wrinkle dots round it, as the chip would have read them)
    const fy = (j + .5) * H / h - .5, j0 = mx(0, mn(H - 1, Math.floor(fy))), j1 = mn(H - 1, j0 + 1), ty = mx(0, mn(1, fy - j0));
    for (let i = 0; i < w; i++) {
      const fx = (i + .5) * W / w - .5, i0 = mx(0, mn(W - 1, Math.floor(fx))), i1 = mn(W - 1, i0 + 1), tx = mx(0, mn(1, fx - i0)), at = (j * w + i) * 4, s = (j * w + i) * 2;
      const a00 = j0 * W + i0, a10 = j0 * W + i1, a01 = j1 * W + i0, a11 = j1 * W + i1, k00 = (1 - tx) * (1 - ty), k10 = tx * (1 - ty), k01 = (1 - tx) * ty, k11 = tx * ty;
      px[at] = d[s]; px[at + 1] = d[s + 1];
      px[at + 2] = Math.round(A[a00] * k00 + A[a10] * k10 + A[a01] * k01 + A[a11] * k11); px[at + 3] = Math.round(B[a00] * k00 + B[a10] * k10 + B[a01] * k01 + B[a11] * k11);
    }
  }
  return px;
}

/**
 * A look's pictures in one go: its paint (paintFace), and a real face's lines (paintLines). A job for the people workers (human-worker.js),
 * kept on the phone as a sculpted piece is (human.js): half a megabyte of pixels each, a seventh of a second of painting, and a level's
 * dozen faces were painted one after the other on the main thread on every start. o: as for paintFace. Returns { face, lines (or null) }.
 */
export function paintLook(o) { return { face: paintFace(o), lines: o.face.real ? paintLines({ face: o.face }) : null }; }

/**
 * Paints the picture for a look: { face (the spec's: eyes, lips, soft), fem, stubble (0..1), skin, brow, lips, lash, mouth (each [r, g, b]
 * as light, not sRGB) }. Returns its bytes (RGBA, w * h * 4, the bottom row first), to be read as sRGB.
 */
export function paintFace(o) {
  const { w, h, x1, y0, y1, plain } = o.face.real ? FACE_REAL : FACE, f = o.face, fem = !!o.fem, px = new Uint8Array(w * h * 4), S = o.skin;
  // each colour as a share of the skin's (what the skin's colour has to be multiplied by to become it), no lighter than the picture can say
  const of = c => [0, 1, 2].map(i => mn(1 / plain, c[i] / mx(1e-4, S[i]))), BR = of(o.brow), LP = of(o.lips), LA = of(o.lash), MO = of(o.mouth);
  const B = browOf(f.soft, f), rim = rimOf(f), ES = esOf(f), EF = eyeOf(f), ex0 = rim.cx - rim.w, exw = 2 * rim.w, m3 = [0, 0, 0, 0];
  const stub = o.stubble || 0, P = enc(plain), R = !!f.real, G = R && !!f.gnm; let r, g, b;
  const [wing, base] = G ? noseOf(f) : [.0108 * (f.nose || 1) * (f.noseW || 1), -.039];
  const mouth = mouthY(f), half = mouthHalf(f), mature = ss(24, 72, f.age ?? 30);
  const inner = rim.edge(-1, true, []), outer = rim.edge(1, true, []);
  const tilt = (outer[1] - inner[1]) / (outer[0] - inner[0]);
  // (a real beard or moustache, o.beard { beard, moustache, colour }: the skin under its single hairs (human-head.js eyeParts) the colour of the
  // hairs lying close over it and their roots, in fine strokes down the face, so what shows between the hairs is more beard, not bare skin)
  const BD = R && o.beard ? { face: f, beard: o.beard.beard || 0, moustache: !!o.beard.moustache } : null, BC = BD ? of(o.beard.colour) : null, B2 = [0, 0];
  // (a real face's skin is never one colour: faint blotches of warmer and cooler, freckles on fair skin that has them (f.freckles), a few
  // moles, brown spots with age, a little shadow of colour under the eyes, and its fine lines (linesAt) a shade darker in their depths)
  const ph = (f.aseed || 0) * 3.7, seed = Math.floor((f.aseed || 0) * 100), lum = .3 * S[0] + .59 * S[1] + .11 * S[2], fair = ss(.18, .5, lum), dark = 1 - ss(.04, .16, lum);
  const frk = R ? (f.freckles || 0) * fair : 0, spots = R ? ss(55, 82, f.age ?? 30) * (1 - .6 * dark) : 0;
  const SK = [0, 0, 0], sk0 = .8 + .4 * hash(seed, 5, 21);   // (the scan's colouring: skinAt; how strongly on this face)
  const moles = R ? Array.from({ length: Math.floor(hash(seed, 3, 1) * 3.6) }, (_, k) => [.012 + .055 * hash(seed, k, 11), -.1 + .12 * hash(seed, k, 12), .0006 + .0006 * hash(seed, k, 13)]) : [];
  // (a real face's paint: brows as tall and nearly as dark as the hairs over them (their strands, human-head.js eyeParts, are drawn only close
  // up: further off the paint IS the brow, as games paint it under their brow cards; faint, the brows had read as pencil lines), a thin even
  // line along the lashes (their roots: the lashes are strands), lips nearer the skin's own colour)
  const put = (C, k) => { r += (C[0] - r) * k; g += (C[1] - g) * k; b += (C[2] - b) * k; };
  for (let j = 0; j < h; j++) {
    const hy = y0 + (j + .5) / h * (y1 - y0);
    for (let i = 0; i < w; i++) {
      const x = (i + .5) / w * x1; let lip = 0; r = g = b = 1;
      // ---- brows
      if (hy > .008 && hy < .04) { const k = browAt(x, hy, B, fem, R); if (k > 0) put(BR, k * (R ? (fem ? .7 : .8) * (.8 + .2 * lumps(x * 2600, hy * 700, 1.3)) : fem ? .95 : .98)); }
      // ---- the lids: the lashes' line along the upper one (thicker towards its outer end, its edge the lashes' own ends), a fainter one under
      // the eye, a soft shade over the upper lid; inside the opening the upper lid's edge is dark, the lower one's pale, the corner by the nose pink
      if (abs(hy - EF[1]) < .02 && x > ex0 - .004 && x < ex0 + exw + .006) {
        const q = rim(x, hy), d = q[0], up = q[1], a = (x - ex0) / exw, pink = d < .0004 ? ss(.0098 * ES, .0118 * ES, EF[0] - x) : 0;
        if (up) {
          const wl = (fem ? .0021 : .0016) * (R ? (fem ? .55 : .42) : 1) * (.55 + (R ? .55 : .95) * ss(0, 1, a)) * (1 + (fem ? .3 : .2) * (R ? .3 : 1) * lumps(a * 46, 4.1, 7.7)) * ss(-.04, .1, a);
          // (a real face's: inside the opening the upper lid's edge is its margin, skin going pink and wet towards the eye, under the lashes'
          // roots; painted lash-black right back, it read as a thick band of eyeliner and a black wedge at the outer corner)
          const line = d <= 0 ? (R ? ss(-.0008, -.0002, d) : 1) : ss(wl + .0003, wl - .0001, d), shade = ss(.0062, .001, d) * ss(-.1, .25, a) * ss(1.25, .9, a) * (fem ? .2 : .14) * (R ? .6 : 1);
          put(LA, mx(line * (fem ? (R ? .9 : .96) : R ? .78 : .92), shade) * (1 - pink));   // (a real man's lash line lighter: as dark as a woman's, it read as eyeliner; a real woman's thinner at its outer end too, where it had swept out past the corner in a wing of eyeliner)
          if (R && d < -.0002) { const wk = ss(-.0002, -.0012, d) * (1 - pink); r *= 1 - .1 * wk; g *= 1 - .3 * wk; b *= 1 - .26 * wk; }
          // (a GNM face's crease across the upper lid, where the skin above folds in over it when the eye is open: a shadow five or six
          // millimetres over the lashes, sharp along its top and fading down the lid, lower and deeper with age as the skin over it
          // slackens; GNM's own is too fine for the sculpting's grid)
          if (G && d > .003) { const ag = ss(24, 78, f.age ?? 30), c = (fem ? .006 : .0054) - .001 * ag, k = (.4 + .15 * ag) * (d < c ? bump(d, c, .0024) : bump(d, c, .0011)) * ss(-.02, .2, a) * ss(1.12, .85, a); if (k > 0) put(LA, k); }
        } else {
          const line = d <= 0 ? ss(-.0009, -.0001, d) * .2 : ss(.0007, .0001, d) * ss(.15, .5, a) * (fem ? .45 : .28);
          // (the wet edge of the lower lid, its waterline: a band of pink, wet skin a millimetre or two deep between the lashes and the eye. Painted
          // near the skin's own colour, the eye had seemed set straight into the cheek, a doll's glass eye in its socket)
          // (on a real face out over the lid's rounded edge too, the first millimetre in front of the eye, as a lid is seen from a little above)
          const wd = R ? ss(.0009, .0001, d) : d <= 0 ? 1 : 0;
          if (wd > 0) { const wk = (R ? 1 : .35) * (1 - pink) * wd; r *= 1 + .05 * wk; g *= 1 - .24 * wk; b *= 1 - .18 * wk; }
          put(LA, line * (1 - pink));
        }
        if (pink > 0) { r *= 1 + .06 * pink; g *= 1 - .22 * pink; b *= 1 - .2 * pink; }
      }
      // ---- lips: their colour where the sculpting stands them out (the upper one a shade darker: it faces down; a little light along the
      // round of the lower one), and the dark line between them
      if (hy < -.045 && hy > -.092 && x < .034) {
        const m = mouthAt(x, hy, f, m3), line = m[2]; lip = m[1];
        if (lip > 0) {
          const v = hy - lipLine(x, f), k = ss(0, .55, lip) * (R ? (fem ? .92 : .88) : fem ? .92 : .86), sh = v > 0 ? .9 : 1 + .1 * bump(v, -.0042 * f.lips, .0022) * bump(x, 0, .012);
          const sk = R ? sh * (1 - .1 * lipLines(x, hy, f)) * (1 - .1 * bump(v, 0, .0016)) : sh;   // (a real lip darker in its creases and where it turns in to meet the other)
          // (a GNM face's lips at their reddest in the middle of each, paler out towards their borders, and less so on a man: one even
          // colour out to a sharp edge read as lipstick)
          put([LP[0] * sk, LP[1] * sk, LP[2] * sk], G ? k * (fem ? .92 : .8) * (1 - .3 * ss(.35, 1, abs(m[3]))) : k);
        }
        else if (R && hy > lipLine(x, f) && mouthAt(x, hy - .0009, f, M4)[1] > .3) { r *= 1.05; g *= 1.05; b *= 1.04; }   // (the pale line along the border of a real upper lip, just outside it)
        if (line > .02) put(MO, mn(1, line * (fem ? .62 : .58) * (R ? f.gnm ? 1.1 : .8 : 1)));
      }
      // ---- stubble: fine dots of shadow over the jaw, the chin and the upper lip (the points carry its even shade)
      // (over the same ground as the points' shadow: up the cheek towards the sideburn; each dot the end of a hair, darker than the shade)
      const btop = -.042 + .045 * ss(.035, .07, x);
      if (stub > 0 && hy < btop) {
        const k = ss(btop, btop - .014, hy) * (1 - lip) * mn(1, stub * 1.4) * mx(0, lumps(x * 3300, hy * 3300, 3.3)) * .55; if (k > 0) { r *= 1 - k; g *= 1 - k * .92; b *= 1 - k * .8; }
      }
      if (R) {
        // ---- the colour of a real skin, part by part, as the head scan a real face is fitted to has it (human-fit.js skinAt, measured off its
        // colour picture: how much redder and bluer each part is against its green, so the photo's own light and shade stay out): the nose
        // and beside it, the cheeks, the inner corners and the edges of the lids, round the mouth; the forehead plainer. The same measure of
        // light, less of it the darker the skin, and a little more or less on each face
        skinAt(x, hy, SK); if (SK[0] || SK[1]) { const kc = (1 - .55 * dark) * sk0; r *= 2 ** (SK[0] * kc * .75); g *= 2 ** (-(SK[0] * .25 + SK[1] * .1) * kc); b *= 2 ** (SK[1] * kc * .9); }
        // (and speckled as much as the scan is there, over half a millimetre or so: pores, small vessels; its darker specks a little redder.
        // A face as smooth as the paint had left it read as plastic close up)
        if (SK[2] > 0) { const k = SK[2] * 2.6 * (1 - .4 * dark) * (lumps(x * 1700 + ph, hy * 1700, 4.7) * .75 + lumps(x * 3100, hy * 3100 + ph, 6.1) * .45); r *= 2 ** (k * .9); g *= 2 ** k; b *= 2 ** (k * 1.12); }
        // (and on a grown man the shadow of a shaven beard over the jaw, the chin and the upper lip: a little greyer and bluer, as on the scan)
        const sh = fem ? 0 : ss(15, 24, f.age ?? 30) * ss(btop, btop - .012, hy) * (1 - lip) * .07 * (1 - .7 * dark); if (sh > 0) { r *= 1 - sh * 1.3; g *= 1 - sh; b *= 1 - sh * .4; }
        if (BD) { beardArea(BD, x, hy, .095 - 6 * x * x, B2); const kb = B2[0], km = B2[1]; if (kb + km > .01) put(BC, mn(.8, mx(kb ** 1.4 * mn(1, .4 + BD.beard) * .72, km ** 1.4 * .62) * (.6 + .4 * lumps(x * 2600, hy * 420, 3.3)) * ss(x1, x1 - .012, x))); }   // (fading out before the picture's edge: the skin's own colouring carries it on)
        const ln = linesAt(x, hy, f, rim); if (ln > 0) { const k = (G ? .2 : .1) * ln; r *= 1 - k * .9; g *= 1 - k; b *= 1 - k * .95; }
        const bl = lumps(x * 55 + ph, hy * 55, 1.1) * .022, bl2 = lumps(x * 140 + 4, hy * 140 + ph, 2.3) * .012; r *= 1 + bl + bl2; g *= 1 + bl * .6 + bl2; b *= 1 + bl * .3 + bl2 * .8;
        // (mottled: small vessels show through the skin in patches a few millimetres across, reddest on the cheeks, the nose and the chin,
        // faint on the forehead, as the scan and every photograph has it; a face one even pink read as made up. Less on darker skin. The
        // picture is one half of the face for both: the larger patches, which would show the two halves alike, are in the points' colours, human.js)
        const zr = .3 + mx(bump(hy, -.03, .03) * ss(.075, .045, x) * ss(.008, .028, x), bump(x, 0, .016) * bump(hy, -.035, .022), .8 * bump(hy, -.1, .022) * ss(.032, .005, x)), mo = lumps(x * 120 + ph, hy * 120, 7.3) * .65 + lumps(x * 330, hy * 330 + ph, 8.1) * .35;
        const km = .085 * zr * ss(.05, .6, mo) * (1 - .6 * dark); if (km > 0) { r *= 1 + km * .45; g *= 1 - km * .6; b *= 1 - km * .5; }
        // The thin skin between lid and cheek is cooler along the tear
        // trough. Follow this head's actual socket, including its tilt.
        if (abs(hy - EF[1]) < .03) {
          const u = (x - rim.cx) / rim.w, v = (hy - inner[1] - tilt * (x - inner[0])) / ES;
          const trough = bump(v, -.012 + .003 * u * u, .006) * bump(u, -.21, 1.16);
          const socket = bump(v, .011 + .003 * u, .014) * bump(u, -.33, 1.62);
          const ue = trough * (.07 + .055 * mature) + socket * .11;
          r *= 1 - ue * .85; g *= 1 - ue; b *= 1 - ue * .72;
        }
        // Soft contact tones around the wings of the nose, philtrum
        // and lower lip. Match the landmarks used by the face sculpt.
        if (x < .036 && hy < base + .014 && hy > mouth - .025) {
          const dy = hy - base, dx = x - wing;
          const fold = bump(dx, .007 - .9 * abs(dy), .0034) * bump(dy, .001, .008);
          const under = bump(dy, -.004, .005) * bump(x, wing * .72, wing);
          const groove = bump(x, 0, .004) * bump(hy, (base + mouth) * .5, .008);
          const chin = bump(hy, mouth - .0168 + .009 * (x / .022) ** 2, .004) * ss(.023, .011, x);
          const corner = bump(x, half, .005) * bump(hy, mouth - .001, .004);
          const shade = (.12 * fold + .14 * under + .075 * groove + .13 * chin + .18 * corner) * (1 - lip);
          r *= 1 - shade * .8; g *= 1 - shade; b *= 1 - shade * .96;
        }
        if (frk > 0) {   // freckles: on the cheeks and over the nose most, a few on the forehead
          const zone = mx(bump(hy, -.022, .016) * ss(.07, .05, x), .5 * ss(.05, .025, hy) * ss(.035, .055, hy) * ss(.05, .03, x)), C = .0021, ci = Math.floor(x / C), cj = Math.floor(hy / C) + 400, h1 = hash(ci, cj, seed);
          if (h1 < frk * zone * .8) { const fx = (ci + .2 + .6 * hash(ci, cj, seed + 1)) * C, fy = (cj - 400 + .2 + .6 * hash(ci, cj, seed + 2)) * C, rr = .00028 + .00038 * hash(ci, cj, seed + 3), k = ss(rr, rr * .45, Math.hypot(x - fx, hy - fy)) * (.1 + .1 * hash(ci, cj, seed + 4));
            if (k > 0) { r *= 1 - k * .7; g *= 1 - k; b *= 1 - k * 1.25; } }
        }
        if (spots > 0) {   // brown spots with age: soft, a few millimetres across, on the forehead, the temples and the cheeks
          const C = .011, ci = Math.floor(x / C), cj = Math.floor(hy / C) + 40, h1 = hash(ci, cj, seed + 7);
          if (h1 < .4 * spots && (hy > .015 || x > .035)) { const fx = (ci + .25 + .5 * hash(ci, cj, seed + 8)) * C, fy = (cj - 40 + .25 + .5 * hash(ci, cj, seed + 9)) * C, rr = .0018 + .0024 * hash(ci, cj, seed + 10), k = ss(rr, rr * .3, Math.hypot(x - fx, hy - fy)) * .07 * spots;
            if (k > 0) { r *= 1 - k * .6; g *= 1 - k; b *= 1 - k * 1.4; } }
        }
        for (const [mx0, my0, mr] of moles) { const d = Math.hypot(x - mx0, hy - my0); if (d < mr * 1.5) { const k = ss(mr, mr * .5, d) * .42; r *= 1 - k * .8; g *= 1 - k; b *= 1 - k * 1.1; } }
      }
      // (all of it fading out to the skin's own colour over the last centimetre and a half before the picture's outer edge, and at its top and
      // bottom: what lies past the edge, the side of the head and the neck, is plain, and a face painted to its edge, a few shades redder and
      // darker, had ended in a line down the cheek in front of the ear)
      const e = ss(x1, x1 - .016, x) * ss(y0, y0 + .012, hy) * ss(y1, y1 - .01, hy); if (e < 1) { r = 1 + (r - 1) * e; g = 1 + (g - 1) * e; b = 1 + (b - 1) * e; }
      const at = (j * w + i) * 4; px[at + 3] = 255;
      if (r === 1 && g === 1 && b === 1) px[at] = px[at + 1] = px[at + 2] = P;   // (most of a face is its skin's own colour)
      else { px[at] = enc(r * plain); px[at + 1] = enc(g * plain); px[at + 2] = enc(b * plain); }
    }
  }
  // the edges that points off the face land on (the outer side, the top and the bottom) are plain
  const flat = (i, j) => { const at = (j * w + i) * 4; px[at] = px[at + 1] = px[at + 2] = P; };
  for (let i = 0; i < w; i++) { flat(i, 0); flat(i, h - 1); } for (let j = 0; j < h; j++) flat(w - 1, j);
  return px;
}

/** The picture of combed hair: w by h dots; round: how many times it is laid round a head; plain: the value that leaves the hair's own colour as it is. */
export const HAIR = { w: 256, h: 4, round: 8, plain: .82 };

/**
 * The fine work of a real face's eyes (one picture for everybody: each eye is turned its own way on it, human.js): w by w dots. In the middle the
 * iris seen from in front, its edge (the limbus) at `edge` of the picture's half width: fine fibres running out from the pupil, a darker ruff
 * round it, the collarette (a wavy ring a little way out, warmer and lighter, as most eyes have), crypts (dark pits) between it and the edge,
 * rings of furrows near the edge, and the edge itself darker. Round it, from `white` out to the picture's edge, the white of the eye laid out
 * by how far round the ball each point is (human.js: the limbus at `white`, the back of what can show at the edge): its blood vessels, thin
 * red lines that come in from the back and branch, fading out before the iris, and a little warmer and pinker the further round. Shares of
 * the eye's own colours, as light (plain: the value that leaves them be; the pupil's edge at `pupil` of the iris's radius). Returns RGBA bytes.
 */
export const IRIS = { w: 384, plain: .7, edge: .68, pupil: .36, white: .71 };
export function paintIris() {
  const { w, plain, edge, pupil, white } = IRIS, px = new Uint8Array(w * w * 4), P = Math.round(255 * plain), byte = v => mn(255, mx(0, Math.round(255 * plain * v)));
  for (let j = 0; j < w; j++) for (let i = 0; i < w; i++) {
    const x = (i + .5) / w * 2 - 1, y = (j + .5) / w * 2 - 1, R = Math.hypot(x, y), rho = R / edge, at = (j * w + i) * 4; px[at + 3] = 255;
    const th = Math.atan2(y, x), c = Math.cos(th), sn = Math.sin(th);
    if (rho >= 1) {
      if (R < white || R >= 1) { px[at] = px[at + 1] = px[at + 2] = P; continue; }
      // the white: t 0 at the limbus .. 1 far round. Vessels are where a slow pattern, mostly by the way round, crosses nought (thin lines that
      // wander as they run in), the bigger ones further back, the finer net between them, all fading out over the last few millimetres before the iris
      const t = (R - white) / (1 - white), wob = .5 * lumps(5 * c, 5 * sn, t * 2 + 3.3);
      const big = abs(lumps(9 * c + wob, 9 * sn - wob, t * 1.4 + 1.1)), fine = abs(lumps(26 * c + 2 * wob, 26 * sn, t * 3.5 + 7.7)), tiny = abs(lumps(60 * c, 60 * sn + 1.3, t * 6 + 2.2));
      const vb = ss(.06 + .05 * t, .01, big) * ss(.04, .45, t), vf = ss(.045, .008, fine) * ss(.12, .6, t) * ss(-.3, .3, lumps(14 * c, 14 * sn, t * 2.5 + 5)), vt = ss(.04, .01, tiny) * ss(.3, .8, t) * .5;
      const vs = mn(1, vb * .7 + vf * .4 + vt * .25), warm = .06 * ss(.2, 1, t) + .025 * lumps(20 * c, 20 * sn, t * 4);
      px[at] = byte((1 + warm) * (1 - .12 * vs)); px[at + 1] = byte((1 - warm * .4) * (1 - .55 * vs)); px[at + 2] = byte((1 - warm * .9) * (1 - .5 * vs));
      continue;
    }
    const q = (rho - pupil) / (1 - pupil);   // (q: 0 at the pupil's edge .. 1 at the limbus)
    let v = 1 + .3 * lumps(30 * c, 30 * sn, rho * 2.5) + .18 * lumps(70 * c + 3, 70 * sn, rho * 5) + .1 * lumps(140 * c, 140 * sn + 7, rho * 9);   // fibres
    // (the stroma's pale fibres: fine bright strands running out from the pupil and wandering a little, over the darker layer under them.
    // Seen close, a real iris is a tangle of light threads with dark gaps; at a third of this contrast it had read as a smooth painted disc)
    const fib = mx(0, lumps(110 * c + 1.7, 110 * sn, rho * 1.6 + .4 * lumps(9 * c, 9 * sn, 3.1))), fib2 = mx(0, lumps(220 * c, 220 * sn + 2.9, rho * 2.4));
    v *= 1 + .55 * fib * fib + .3 * fib2 * fib2 * ss(.1, .4, q);
    v *= 1 - .3 * bump(q, .05, .06);   // the ruff round the pupil
    const cq = .3 + .045 * Math.sin(th * 7 + 1.3) + .03 * lumps(6 * c, 6 * sn, 4.4), col = bump(q, cq, .045);
    v *= 1 + .3 * col;
    const crypt = ss(.25, .6, lumps(11 * c + 2, 11 * sn, q * 5 + 9)) * bump(q, .55, .24); v *= 1 - .55 * crypt;   // crypts
    v *= (1 - .14 * bump(q, .78, .014) * ss(-.2, .4, lumps(5 * c, 5 * sn, 2))) * (1 - .12 * bump(q, .88, .012));   // furrows
    v *= 1 - .42 * ss(.8, 1, q);   // the edge: the dark ring round the iris (the limbus), which every real eye has and a doll's lacks
    const warm = ss(.55, .2, q) * .7 + .3 * col;   // (warmer about the pupil and along the collarette)
    px[at] = byte(v * (1 + .1 * warm)); px[at + 1] = byte(v * (1 + .01 * warm)); px[at + 2] = byte(v * (1 - .14 * warm));
  }
  return px;
}
/**
 * Paints combed hair: strands side by side in locks (they run up the picture, so it is laid on with its width across them: round the head,
 * so the strands run out from the crown and down its sides and its back). It tiles. Returns { colour (RGBA bytes, to be read as sRGB: it multiplies the hair's
 * own colour), normal (RGBA bytes: the round of the locks and the strands, a normal map) }.
 */
export function paintHair() {
  const { w, h, plain } = HAIR, H = new Float32Array(w), colour = new Uint8Array(w * h * 4), normal = new Uint8Array(w * h * 4);
  // (how high the hair stands across the picture: locks, strands in them, single hairs; measured round a circle, so the two edges meet)
  for (let i = 0; i < w; i++) { const a = i / w * Math.PI * 2, c = Math.cos(a), q = Math.sin(a); H[i] = .5 * lumps(c * 1.4, q * 1.4, 3.3) + .32 * lumps(c * 4.6, q * 4.6, 7.1) + .18 * lumps(c * 13, q * 13, 1.7); }
  for (let i = 0; i < w; i++) {
    const d = (H[(i + 1) % w] - H[(i + w - 1) % w]) * .5, nx = mx(-.85, mn(.85, -d * 9)), nz = Math.sqrt(1 - nx * nx), k = enc(plain * (1 + .26 * H[i]));
    for (let j = 0; j < h; j++) { const at = (j * w + i) * 4; colour[at] = colour[at + 1] = colour[at + 2] = k; colour[at + 3] = 255; normal[at] = Math.round(127.5 + 127.5 * nx); normal[at + 1] = 128; normal[at + 2] = Math.round(127.5 + 127.5 * nz); normal[at + 3] = 255; }
  }
  return { colour, normal };
}

/**
 * Paints coily hair seen from a little way off: small springs packed together every way, each a ring of hair round a dark middle, rings over
 * rings, no way the strands run (the combed picture's streaks had made an Afro a bowl cut). It tiles. Returns { colour, normal } as paintHair's.
 */
export const COIL = { w: 128, n: 70 };
export function paintCoil() {
  const { w, n } = COIL, H = new Float32Array(w * w), colour = new Uint8Array(w * w * 4), normal = new Uint8Array(w * w * 4);
  for (let c = 0; c < n; c++) {
    const cx = hash(c, 1, 7) * w, cy = hash(c, 2, 7) * w, r = 3.2 + 3 * hash(c, 3, 7), th = .9 + .5 * hash(c, 4, 7), up = .6 + .4 * hash(c, 5, 7), R = Math.ceil(r + 2.5 * th);
    for (let dy = -R; dy <= R; dy++) for (let dx = -R; dx <= R; dx++) {
      const e = (Math.hypot(dx, dy) - r) / th; if (abs(e) > 2.5) continue;
      const i = ((Math.floor(cx + dx) % w) + w) % w, j = ((Math.floor(cy + dy) % w) + w) % w, at = j * w + i;
      H[at] = mx(H[at], up * Math.exp(-e * e));   // (the nearest ring on top)
    }
  }
  for (let j = 0; j < w; j++) for (let i = 0; i < w; i++) {
    const at = j * w + i, h = H[at], gx = H[j * w + (i + 1) % w] - H[j * w + (i + w - 1) % w], gy = H[((j + 1) % w) * w + i] - H[((j + w - 1) % w) * w + i];
    let nx = -gx * 1.6, ny = -gy * 1.6; const l = Math.hypot(nx, ny, 1); nx /= l; ny /= l; const k = enc(HAIR.plain * (.55 + .6 * h)), o = at * 4;
    colour[o] = colour[o + 1] = colour[o + 2] = k; colour[o + 3] = 255;
    normal[o] = Math.round(127.5 + 127.5 * nx); normal[o + 1] = Math.round(127.5 + 127.5 * ny); normal[o + 2] = Math.round(127.5 + 127.5 / l); normal[o + 3] = 255;
  }
  return { colour, normal };
}

/**
 * The picture laid along the strips of a real head of hair (human-hair.js): n kinds side by side, each w / n dots across a strip, h along it from
 * its root (v 0) to its tips (v 1). plain: as HAIR's.
 */
export const CARD = { w: 512, h: 256, n: 4, plain: .82 };
/**
 * The hairs on a strip of real hair: some sixty across each kind, most of them near its middle and fewer towards its two edges (so a strip
 * shows no edge of its own), each its own lightness, wandering a little side to side, starting near the root (a few further along, so the
 * root end thickens gradually) and ending where it ends (soonest at the edges), thinning to its tip and drawn in at it, as the tips of a lock gather. What lies between them is see-through: the alpha is
 * how much of each dot the hairs cover, the colour (sRGB) their mean lightness, darker in at the root and where they pile up. Returns
 * { px, mips }: the picture and its smaller copies, made here so that each covers as much as the whole picture does (a copy averaged
 * by the graphics chip covers less and less, and a head of strips seen from a few paces went thin and see-through).
 */
export function paintCards() {
  const { w, h, n, plain } = CARD, cw = w / n, cover = new Float32Array(w * h), lit = new Float32Array(w * h), sum = new Float32Array(w * h);
  for (let q = 0; q < n; q++) {
    let seed = 7 + q * 7919; const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    for (let k = 0; k < 64; k++) {
      const u0 = .5 + (rnd() - .5) * (rnd() < .6 ? .6 : .94), mid = 1 - abs(u0 - .5) * 2;   // (mid: 1 in the middle, 0 at the edges)
      const v0 = .3 * rnd() ** 1.8, v1 = mn(1, .45 + .26 * mid + .32 * rnd()), wid = .45 + .55 * rnd(), l = .78 + .42 * rnd(), wav = (rnd() - .5) * 2.6, ph = rnd() * 6.3, fr = 5 + 6 * rnd();
      for (let j = Math.floor(v0 * h); j < mn(h, Math.ceil(v1 * h)); j++) {
        const v = j / h, t = (v - v0) / (v1 - v0), x = q * cw + cw * (u0 + (.5 - u0) * .28 * t * t) + wav * Math.sin(v * fr + ph), r = wid * (1 - .6 * t);
        const a = ss(1, .78, t) * ss(0, .04, t);   // (fine where it comes out of the root, fading at its tip)
        for (let i = mx(q * cw, Math.floor(x - r - 1)); i <= mn((q + 1) * cw - 1, Math.ceil(x + r + 1)); i++) {
          const c = mx(0, mn(1, r + .5 - abs(i + .5 - x))) * a; if (c <= 0) continue;
          const at = j * w + i; cover[at] = 1 - (1 - cover[at]) * (1 - c); lit[at] += c * l; sum[at] += c;
        }
      }
    }
  }
  const px = new Uint8Array(w * h * 4), A = new Float32Array(w * h), K = new Float32Array(w * h);
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const at = j * w + i, c = cover[at], s = sum[at] > 0 ? lit[at] / sum[at] : 1;
    K[at] = mn(1.2, s * (.86 + .14 * ss(0, .3, j / h)) * (1 - .08 * c)); A[at] = mn(1, c * 1.1);   // (darker in at the root, and where they pile up)
    px[at * 4] = px[at * 4 + 1] = px[at * 4 + 2] = enc(plain * K[at]); px[at * 4 + 3] = Math.round(255 * A[at]);
  }
  const over = (a, k = 1) => { let m = 0; for (let i = 0; i < a.length; i++) if (a[i] * k > .5) m++; return m / a.length; }, want = over(A), mips = [{ data: px, width: w, height: h }];
  let pa = A, pk = K, pw = w, ph = h;
  while (pw > 1 || ph > 1) {
    const W2 = mx(1, pw >> 1), H2 = mx(1, ph >> 1), a2 = new Float32Array(W2 * H2), k2 = new Float32Array(W2 * H2), sx = pw / W2, sy = ph / H2;
    for (let j = 0; j < H2; j++) for (let i = 0; i < W2; i++) {
      let a = 0, k = 0; for (let y = 0; y < sy; y++) for (let x = 0; x < sx; x++) { const at = (j * sy + y) * pw + i * sx + x; a += pa[at]; k += pa[at] * pk[at]; }
      a2[j * W2 + i] = a / (sx * sy); k2[j * W2 + i] = a > 0 ? k / a : 1;   // (the colour of the hairs alone, not of what is between them)
    }
    // (as much of it over the alpha test as of the whole picture: the alpha scaled up until it is, though not past two and a half times,
    // or the smallest copies, read where a strip is seen edge on, came out as solid blocks)
    let lo = 1, hi = 2.5; for (let it = 0; it < 14; it++) { const s = (lo + hi) / 2; if (over(a2, s) < want) lo = s; else hi = s; }
    const q = new Uint8Array(W2 * H2 * 4);
    for (let at = 0; at < W2 * H2; at++) { q[at * 4] = q[at * 4 + 1] = q[at * 4 + 2] = enc(plain * k2[at]); q[at * 4 + 3] = Math.round(255 * mn(1, a2[at] * hi)); }
    mips.push({ data: q, width: W2, height: H2 }); pa = a2; pk = k2; pw = W2; ph = H2;
  }
  return { px, mips };
}

/**
 * Seams and rows of stitching on clothes and leather: one small picture for all of them, laid on by each point's second set of UVs
 * from the lines the sculpting lays on the surface (field.js mesh() `lines`; human-shapes.js says where they run). Across the picture
 * (u) is how far a point is from its line: a seam's from the left edge (u 0 on the line, .5 a distance D off, plain), a row of stitching's
 * from the right (u 1 on the line). Between the two, far from every line, it is plain, so a triangle running from near the one kind to
 * near the other crosses nothing on the way. Down it (v) is one stitch, repeating along the line every L metres. A seam is a fine
 * groove with a row of stitches either side of it; stitching is a row either side of an edge (a pocket's, a belt's: the outer row
 * runs down the edge's own side). The thread is the cloth's own colour, lighter (on leather: much lighter, a pale thread).
 * plain: the value that leaves the cloth as it is (the material's colour is 1 / plain, so thread can be lighter than the cloth).
 */
export const SEAM = { w: 64, h: 16, D: .008, L: .0035 };
/** Where a point is on the seam picture: out = [u, v]. d: metres from its line (8 mm or more: plain; 1e3: no line near), along: metres, kind: 0 a seam, 1 stitching. */
export function seamUV(d, along, kind, out) {
  if (!(d < 100)) { out[0] = .5; out[1] = 0; return out; }   // (none near: d is 1e3)
  const f = mn(1, d / SEAM.D) * .5; out[0] = kind ? 1 - f : f; out[1] = along / SEAM.L; return out;
}
/**
 * The picture (sRGB bytes), its smaller copies, and its plain value. leather: a pale thread, pulled deep into it.
 * The smaller copies are made here, not by the graphics chip: each is the stitches evened out along the line, but read across
 * it at the middle of each dot, never averaged across. Averaged, a far seam's dots took in the plain cloth and the other kind of
 * line, and the cloth either side of every seam turned grey; read like this, plain stays plain at any size.
 */
export function paintSeams(leather = false) {
  const { w, h, D } = SEAM, plain = leather ? .45 : .65, px = new Uint8Array(w * h * 4), mm = 1000 * D * 2, K = new Float32Array(w * h);
  const thread = leather ? 1.75 : 1.16, deep = leather ? .5 : .3;
  // a row of stitches r millimetres off the line: d (mm) across, s (0..1) along one stitch. Each stitch is a short length of thread lying on
  // the surface, round on top, between two holes it is pulled into
  const row = (d, s, r) => {
    const a = 1 - ss(.16, .36, abs(d - r)), on = ss(.04, .14, s) * ss(.94, .84, s), top = Math.sin(Math.PI * mn(1, mx(0, (s - .04) / .9)));
    const hole = (1 - ss(.1, .32, abs(d - r))) * (bump(s, 0, .07) + bump(s, 1, .07));
    return [a * on, (.86 + .2 * top), hole];
  };
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const u = (i + .5) / w, seam = u < .5, d = (seam ? u : 1 - u) * mm, s = (j + .5) / h; let k = 1;
    if (seam) {
      // (wide enough to be seen a few paces off, where a dot of the screen is a few millimetres of cloth: a seam drawn only as fine as it
      // really is went with the first smaller copy of the picture)
      k *= 1 - (leather ? .55 : .5) * (1 - ss(.25, 1.1, d));   // the groove where the two pieces meet
      k *= 1 - .1 * (1 - ss(1, 3, d));                          // its shade on the cloth either side
      k *= 1 + .07 * bump(d, 3.2, 1.1);                         // the cloth folded under it, a little raised either side
      k *= 1 + .025 * Math.sin(s * Math.PI * 2) * (1 - ss(1, 3.6, d));   // puckered a little at every stitch
    } else k *= 1 - .16 * (1 - ss(.15, .7, d));                // the edge itself
    const r = seam ? 4.2 : 2.4, [a, lit, hole] = row(d, s, r);
    k = k * (1 - a) + a * thread * lit; k *= 1 - deep * hole; K[j * w + i] = k;
    const at = (j * w + i) * 4, b = enc(plain * k); px[at] = px[at + 1] = px[at + 2] = b; px[at + 3] = 255;
  }
  const mips = [{ data: px, width: w, height: h }];
  for (let lw = w >> 1, lh = h >> 1; lw >= 1 || lh >= 1; lw >>= 1, lh >>= 1) {
    const W2 = mx(1, lw), H2 = mx(1, lh), q = new Uint8Array(W2 * H2 * 4), rows = h / H2;
    for (let j = 0; j < H2; j++) for (let i = 0; i < W2; i++) {
      // (the four smallest are plain: they are read only where a triangle's corners count stitches from far apart places, and plain cloth
      // there came out a shade lighter or darker in a saw's teeth)
      const c = mn(w - 1, Math.floor((i + .5) / W2 * w)); let k = 0; for (let y = j * rows; y < (j + 1) * rows; y++) k += K[y * w + c];
      const at = (j * W2 + i) * 4, b = enc(plain * (W2 > 4 ? k / rows : 1)); q[at] = q[at + 1] = q[at + 2] = b; q[at + 3] = 255;
    }
    mips.push({ data: q, width: W2, height: H2 });
    if (W2 === 1 && H2 === 1) break;
  }
  return { px, mips, plain };
}

/**
 * Everyone's shared pictures in one go (human.js mats()): the iris, combed and coily hair, the hair strips, and the seams of cloth and of
 * leather. They are the same for everyone and every start, so they are painted in a worker while the app says "Loading…" and kept on the
 * phone with the sculpted pieces: painted here, on the main thread, they held it for a quarter of a second each start.
 */
export function paintShared() {
  return { iris: paintIris(), hair: paintHair(), coil: paintCoil(), cards: paintCards(), seams: [paintSeams(false), paintSeams(true)] };
}
/** The buffers of paintShared()'s pictures (to hand them over from a worker without a copy). */
export function sharedBuffers(p) {
  const out = new Set([p.iris.buffer, p.hair.colour.buffer, p.hair.normal.buffer, p.coil.colour.buffer, p.coil.normal.buffer, p.cards.px.buffer]);
  for (const m of p.cards.mips) out.add(m.data.buffer);
  for (const s of p.seams) { out.add(s.px.buffer); for (const m of s.mips) out.add(m.data.buffer); }
  return [...out];
}

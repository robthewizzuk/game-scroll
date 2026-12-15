// The body of gs.models.human under its clothes: the trunk, the seat, a leg, a foot and an arm in slices, at a
// grown person's measures (1.8 m tall, feet at y = 0, facing +z, the left side at +x; the bones are in
// human-shapes.js and none of them moves for this). The measures are the ones a figure sculptor works to:
// seen from the side a body is an S (the chest forward of the hollow of the back, the seat behind it, the calf
// behind the knee), seen from the front the shoulders slope from the neck, the trunk narrows from the armpits
// to the waist and widens again to the hips, and every limb tapers to its joints. Cloth hangs from the widest
// places and bridges the hollows. Like the rest of the sculpting it needs no three.js and runs in background
// workers. Kit use only.
import { Loft, smax, ss, bump } from './field.js';
import { sculptHypot3 } from './sculpt-math.js';

const abs = Math.abs;
// a slice: height, half width, its front and its back (z), where it is widest (z), how square in front and behind (2 round .. 4 boxy), its middle (x)
export const row = (y, w, zf, zb, zc, pf = 2.2, pb = pf, xc = 0) => [y, w, zf - zc, zc, xc, pf, zc - zb, pb];
// a loft's own slice at a height, grown a little, as a row for another loft (a waistband over a shirt)
export const over = (L, y, out, at = y) => { const s = L.sec(y); return [at, s[0] + out, s[1] + out, s[2], s[3], 2 + 2 * s[4], s[6] + out, 2 + 2 * s[7]]; };

// how thick and loose each kind of top is over a shirt, and how far it bridges the hollow of the back
// (a T-shirt and a hoodie are worn loose, as street clothes are: they hang from the shoulders and the chest and fall past the waist untucked,
// LOOSE; the plain shirt is the kit's old close-fitting one, which games already made keep)
export const LOOSE = { tee: 1, hoodie: 1 };
export const easeOf = kind => kind === 'gambeson' ? .02 : kind === 'smock' ? .016 : kind === 'hoodie' ? .019 : kind === 'tee' ? .009 : kind === 'shirt' ? 0 : .007;
const hangOf = kind => kind === 'gambeson' ? .018 : kind === 'smock' ? .016 : kind === 'hoodie' ? .022 : kind === 'tee' ? .014 : kind === 'shirt' ? .003 : .009;
/**
 * A loose top's trunk slices (LOOSE): below the chest the cloth no longer follows the body in to the waist and the hollow of the back. It
 * falls from the chest (or the belly, or the bust, whichever stands out further) nearly straight down, a little in towards the hips, and
 * bridges the back from the shoulder blades; its slices are squarer, as cloth hanging from two shoulders is. rows: torsoOf's.
 */
function hangFrom(rows, kind) {
  const ci = rows.findIndex(r => r[0] >= 1.299), c = rows[ci], cw = c[1], cf = c[3] + c[2], cb = c[3] - c[6], k = kind === 'hoodie' ? 1.25 : 1;
  return rows.map((r, i) => {
    if (i >= ci) return r;
    const y = r[0], dn = 1.3 - y, zf = r[3] + r[2], zb = r[3] - r[6], w = Math.max(r[1], cw - .004 * k - .025 * dn), f = Math.max(zf, cf - .006 - .03 * dn), b = Math.min(zb, cb + .004 + .015 * dn);
    const zc = r[3]; return [y, w, f - zc, zc, r[4], Math.max(r[5], 2.5), zc - b, Math.max(r[7], 2.6)];
  });
}
// a padded coat's quilting (a fold function: the cloth puffed between rows of stitching that run down it and round the arms)
export const quilt = (x, y, z, cx = 0, cz = 0, n = 9) => .0032 * (1 - Math.abs(Math.sin(Math.atan2(x - cx, z - cz) * n)) ** 10) - .0012;

/**
 * The trunk in its top, from below the belt to the neck. b: the build ({ shoulders, chest, waist, hips, bust, neck }: 1 a man's; belly: 0 none .. 1 a big one,
 * forward and low, where a heavy man carries his weight, a little over the belt at the sides too).
 * The widest place is the shoulders, at the joints; the chest is deepest at the nipples and the back at the
 * shoulder blades, a little higher; the waist is the narrowest place and the back is hollow there; the top of
 * the shoulders slopes from the side of the neck down to the joint, and the arm's cap carries the line on.
 */
export function torsoOf(b, kind, o = null) {
  // (o: a jacket's own, worn over the top: { e, h }: how far out it stands and bridges the back; it hangs from the chest as a loose top does,
  // but its shoulders are built up: they stand out with it)
  const W = b.waist, C = b.chest, SH = b.shoulders, HP = b.hips, bu = b.bust, nk = b.neck ?? 1, e = o ? o.e : easeOf(kind), h = o ? o.h : hangOf(kind), M = (W + C) / 2, bl = b.belly ?? 0;
  const rows = [
    row(.985, .162 * HP + e, .098 * W + e + .016 * bl, -.120 * HP - e, -.008, 2.3, 2.5),
    row(1.03, .150 * W + e + .008 * bl, .101 * W + e + .042 * bl, -.102 * W - e - h * .5, 0, 2.3, 2.4 - .25 * bl),
    row(1.075, .1425 * W + e + .009 * bl, .103 * W + e + .056 * bl, -.088 * W - e - h, .004, 2.25, 2.3 - .3 * bl),                       // the waist
    row(1.12, .142 * M + e + .005 * bl, .104 * M + e + .046 * bl, -.085 * M - e - h, .006, 2.25, 2.3 - .2 * bl),
    row(1.17, .146 * C + e, .106 * C + e + .02 * bl, -.090 * C - e - h * .6, .006, 2.3, 2.4),
    row(1.23, .153 * C + e, .111 * C + e + bu * .005, -.100 * C - e - h * .2, .004, 2.4, 2.5),
    row(1.30, .159 * C + e, .118 * C + e + bu * .016, -.109 * C - e, .002, 2.45, 2.6),              // the chest
    row(1.36, .163 * (C + SH) / 2 + e * .7, .113 * C + e + bu * .008, -.115 * C - e, -.004, 2.4, 2.6),   // under the arms; the shoulder blades behind
    row(1.41, .173 * SH + e * .3, .098 * C + e * .6, -.113 - e * .6, -.009, 2.3, 2.5),
    ...shoulderRows(SH, nk, LOOSE[kind] || kind === 'blouse' ? 0 : e * .45),   // (a loose top lies on the shoulders and round the neck as a shirt does: stood off them, its round neck came out ragged at the nape)
  ];
  return new Loft(LOOSE[kind] || o ? hangFrom(rows, kind) : rows);
}
/**
 * The top of the trunk: one even slope from the side of the neck down and out over the shoulder joint, where it
 * ends just above the arm's cap, so the line of the shoulder carries over into the arm with no notch between them
 * (the end itself is round and lies inside the cap). Narrow or broad shoulders bring the end in or out with the
 * joints. out: grown by this much (cloth's ease).
 */
export function shoulderRows(SH, nk, out = 0) {
  const s = .176 * (SH - 1);
  return [
    row(1.44, .188 + s + out, .083 + out, -.105 - out, -.012, 2.2, 2.4), row(1.452, .1925 + s + out, .076 + out, -.102 - out, -.013, 2.15, 2.3), row(1.4605, .193 + s + out, .071 + out, -.0995 - out, -.0135, 2.1, 2.2),
    row(1.4665, .189 + s + out, .067 + out, -.097 - out, -.014, 2.1, 2.2), row(1.4707, .18 + s * .95 + out, .064 + out, -.095 - out, -.0145, 2.1, 2.2), row(1.4752, .17 + s * .9 + out, .061 + out, -.093 - out, -.015, 2.1, 2.2),
    row(1.4832, .152 + s * .75 + out, .056 + out, -.089 - out, -.016, 2.1, 2.2), row(1.4959, .124 + s * .5 + out, .05 + out, -.084 - out, -.017, 2.1, 2.1), row(1.508, .097 + s * .25 + out, .046 + out, -.08 - out, -.017, 2, 2),
    row(1.525, .016 + .06 * nk + out, .044 + out, -.076 - out, -.017, 2, 2), row(1.56, .046 * nk + out, .026 + out, -.066 - out, -.02, 2, 2),   // (a thinner neck stands as far clear of the slope; its top ends inside the neck)
  ];
}
/** The neck in slices, from inside the shoulders to inside the skull (the head sculpts it; a trunk's collar is cut round it). nk: how thick (1 a man's). */
export const neckRows = nk => [[1.44, .067 * nk, .063, -.018], [1.5, .0605 * nk, .0595, -.018], [1.555, .0565 * nk, .056, -.02], [1.6, .0535 * nk, .052, -.022], [1.64, .051 * nk, .051, -.03], [1.69, .043, .046, -.03]];
// the opening of a round neck: an egg-shaped space round the foot of the neck (not a straight-sided hole: at the back of the neck a straight wall ran
// nearly along the cloth, and the line where the two met wandered), with a floor that slopes up to the nape (there the egg's own wall runs nearly
// along the back too: the floor crosses it squarely, so the edge lies straight across the nape; in front and at the sides the floor is below the body)
export const EGG = [.0885, .09, .09];
/** How far outside the opening of a round-necked top a point is (metres; negative inside it). The top's edge is where this is 0 on the body. */
export const neckOpening = (x, y, z) => { const u = x / EGG[0], v = (y - 1.545) / EGG[1], w = (z - .004) / EGG[2], k = sculptHypot3(u, v, w) || 1e-9; return smax((k - 1) * k / sculptHypot3(u / EGG[0], v / EGG[1], w / EGG[2]), (1.513 - .4 * (z + .08) - y) * .93, .008); };
/**
 * What a trunk's cloth shows of the body under it, as a height to add (metres; a fold function): the furrow of
 * the spine between the muscles of the back, the shoulder blades, the two sides of a chest and the dip between them.
 */
export function torsoForms(b) {
  const m = 1 - .8 * Math.min(1, b.bust);
  return (x, y, z) => {
    const ax = abs(x);
    if (z < 0) return -.0034 * bump(x, 0, .017) * ss(1.06, 1.14, y) * ss(1.47, 1.39, y) + .0036 * bump(ax, .088, .05) * bump(y, 1.39, .055) * ss(0, .03, -z);
    return m * (.003 * bump(ax, .078, .05) * bump(y, 1.318, .04) * ss(0, .03, z) - .0022 * bump(x, 0, .016) * bump(y, 1.325, .05)) - .0016 * bump(x, 0, .014) * ss(1.24, 1.2, y) * ss(1.09, 1.13, y);
  };
}

/**
 * A sleeve's slices, cuff to shoulder (the left arm, hanging straight down). LM: how thick the limbs are (1 a man's); e: the cloth over a shirt's.
 * An arm is deeper than it is wide above the elbow (the muscles lie in front and behind), the point of the elbow
 * stands out behind, the forearm is fullest a hand's width below the elbow and tapers to the wrist.
 */
export function sleeveRows(LM, e = 0, MU = .45) {
  // MU: how muscular (.45 as made): the biceps fuller in front above the elbow, the triceps behind, the forearm at its fullest, and less of a taper to the wrist
  const k = LM, c = e * .8, d = MU - .45, bi = 1 + .26 * d, tri = 1 + .13 * d, w = 1 + .09 * d, fa = 1 + .12 * d;   // (a jacket's sleeve tapers less than the arm in it)
  return [
    row(.892, .0345 * k + c, .04 * k + c, -.032 * k - c, .004, 2.1, 2.1, .2), row(.93, .0355 * k + c, .0405 * k + c, -.0325 * k - c, .004, 2.1, 2.1, .2),
    row(.99, .0375 * k * (1 + .5 * (fa - 1)) + e, .042 * k + e, -.037 * k - e, .002, 2.1, 2.1, .2), row(1.06, .042 * k * fa + e, .042 * k * fa + e, -.047 * k - e, -.004, 2.1, 2.1, .2),
    row(1.115, .044 * k * fa + e, .0405 * k * fa + e, -.0525 * k * fa - e, -.007, 2.1, 2.1, .2),                    // the fullest of the forearm
    row(1.165, .0425 * k + e, .033 * k + e, -.059 * k - e, -.01, 2.1, 2.1, .1985),                     // the elbow
    row(1.21, .0445 * k * w + e, .0355 * k * (1 + .5 * (bi - 1)) + e, -.0605 * k * tri - e, -.012, 2.15, 2.15, .1975), row(1.27, .0475 * k * w + e, .0405 * k * bi + e, -.0625 * k * tri - e, -.012, 2.2, 2.2, .194),
    row(1.34, .0505 * k * w + e * .85, .0415 * k * bi + e * .85, -.0665 * k * tri - e * .85, -.012, 2.2, 2.2, .19), row(1.385, .0495 * k * w + e * .6, .0395 * k * w + e * .6, -.0655 * k * w - e * .6, -.012, 2.05, 2.05, .1875),   // into the shoulder's muscle (the cap rounds it over: capOf)
  ];
}
// the cap of the shoulder, round the joint: the sleeve's own top slice rounded over, its top at the end of the trunk's slope, so the line of the shoulder runs over it and down the arm
// (MU: a muscled shoulder's cap rounder and broader)
export const capOf = (LM, e = 0, MU = .45) => { const d = 1 + .12 * (MU - .45); return { ball: [.056 * LM * d + e * .7, .06 * (1 + .04 * (MU - .45)) + e * .45, .0595 * LM * d + e * .7], at: [.187, 1.403, -.013] }; };

/**
 * The seat in its trousers, from where the legs part up to the waistband, which lies on the top. The hips are
 * widest at the top of the thighs; the seat stands out behind, in two rounds (seatRounds); the front is nearly flat.
 * under: worn under a tunic's skirt.
 */
export function seatOf(b, torso, under = false) {
  const HP = b.hips, up = under ? -.004 : .003;   // (under a tunic's skirt the trousers' top stays inside the cloth, or it showed as a dark line below the belt)
  return new Loft([
    row(.79, .06, .04, -.062, -.01, 2.2, 2.2), row(.812, .125 * HP, .07, -.097 * HP, -.01, 2.3, 2.3),   // (rounded underneath, between the legs)
    row(.835, .166 * HP, .086, -.114 * HP, -.01, 2.4, 2.4), row(.88, .1765 * HP, .092, -.126 * HP, -.012, 2.4, 2.5), row(.92, .178 * HP, .096, -.129 * HP, -.012, 2.4, 2.6),
    row(.96, .172 * HP, .099, -.124 * HP, -.01, 2.35, 2.6), over(torso, 1.0, under ? -.002 : .007), over(torso, 1.03, up), over(torso, 1.046, up),
  ]);
}
export const seatRounds = b => ({ ball: [.08 * b.hips, .088, .07 * b.hips], at: [.086 * b.hips, .912, -.07 * b.hips] });

/**
 * A trouser leg's slices from the knee up (the left leg), then `low`: the slices below the knee for what is
 * worn on the feet (lowRows). Trousers hang from the seat and the front of the thigh, break at the knee and
 * fall to the shoe; pressed flat, a leg is deeper seen from the side than it is wide. fl: breeches' flare.
 */
export function legRows(b, fl, low) {
  const LM = b.limbs, TH = (LM + b.hips) / 2;
  return [...low,
    row(.53, .0735 * LM, .079 * LM, -.086 * LM, -.002, 2.2, 2.2, .097),                                  // the knee
    row(.62, .08 * TH * fl, .087 * TH, -.098 * TH, -.004, 2.25, 2.25, .0965), row(.74, .088 * TH * fl, .097 * TH, -.112 * TH, -.006, 2.3, 2.3, .0955),
    row(.84, .0935 * TH * fl, .1 * TH, -.124 * TH, -.01, 2.3, 2.3, .094), row(.93, .085, .088, -.118, -.012, 2.3, 2.4, .088), row(1.0, .07, .08, -.1, -.008, 2.2, 2.2, .086)];
}
// hose: a leg in close-fitting cloth (as worn under armour): the trouser leg's slices taken in from the calf to the thigh, the
// foot and the top of the thigh as they were (so it still meets the boot and the seat)
const HOSE = [[0, .7], [.22, .74], [.36, .87], [.47, .94], [.53, .96], [.62, .9], [.84, .91], [.93, 1]];
export const hoseRows = rows => rows.map(r => {
  const y = r[0]; let i = 0; while (i < HOSE.length - 2 && y > HOSE[i + 1][0]) i++;
  const [y0, k0] = HOSE[i], [y1, k1] = HOSE[i + 1], k = k0 + (k1 - k0) * ss(y0, y1, y); if (k > .999) return r;
  r = r.slice(); r[1] *= k; r[2] *= k; r[6] *= k; return r;
});
/**
 * Jeans and loose trousers below the knee (lowRows' place, over shoes or trainers): they fall nearly straight from the knee, as wide as the
 * knee most of the way down and a little narrower at the hem, which rests on the shoe; the calf is inside them, not shaped by them.
 */
export function fallRows(b, kind) {
  const LM = b.limbs, k = 1.07;
  // (jeans are cut slim: they narrow from the knee to a hem round the top of the shoe; cut as wide as trousers they read as a sack)
  if (kind === 'jeans') return [row(.058, .054 * LM, .059 * LM, -.068 * LM, -.004, 2.3, 2.3, .098), row(.13, .056 * LM, .059 * LM, -.071 * LM, -.007, 2.3, 2.25, .098),
    row(.27, .062 * LM, .064 * LM, -.079 * LM, -.011, 2.25, 2.2, .0978), row(.4, .0685 * LM, .071 * LM, -.086 * LM, -.011, 2.2, 2.2, .0975), row(.47, .0725 * LM, .0755 * LM, -.087 * LM, -.008, 2.2, 2.2, .097)];
  return [row(.058, .064 * LM * k, .072 * LM * k, -.079 * LM * k, -.004, 2.35, 2.3, .098), row(.13, .066 * LM * k, .071 * LM * k, -.082 * LM * k, -.007, 2.3, 2.25, .098),
    row(.27, .068 * LM * k, .071 * LM * k, -.085 * LM * k, -.011, 2.25, 2.2, .0978), row(.4, .0705 * LM * k, .073 * LM * k, -.087 * LM * k, -.011, 2.2, 2.2, .0975), row(.47, .0725 * LM, .0755 * LM, -.087 * LM, -.008, 2.2, 2.2, .097)];
}
export function lowRows(b, kind) {
  const LM = b.limbs;
  if (kind === 'tall') return [row(.4, .046 * LM, .038 * LM, -.064 * LM, -.012, 2.1, 2.1, .0975), row(.452, .049 * LM, .044 * LM, -.067 * LM, -.01, 2.1, 2.1, .0975), row(.478, .0615 * LM, .063 * LM, -.08 * LM, -.007, 2.2, 2.2, .097)];   // (inside the boot below its rim)   // into a tall boot
  if (kind === 'gaiters') return [row(.29, .052 * LM, .046 * LM, -.078 * LM, -.016, 2.1, 2.1, .0975), row(.38, .0585 * LM, .052 * LM, -.086 * LM, -.014, 2.1, 2.1, .0975), row(.47, .065 * LM, .066 * LM, -.085 * LM, -.008, 2.2, 2.2, .097)];
  return [row(.075, .063 * LM, .067 * LM, -.077 * LM, -.005, 2.2, 2.2, .098), row(.2, .0635 * LM, .061 * LM, -.081 * LM, -.01, 2.2, 2.2, .098),
    row(.36, .0665 * LM, .062 * LM, -.087 * LM, -.013, 2.2, 2.2, .0975), row(.47, .0705 * LM, .071 * LM, -.086 * LM, -.008, 2.2, 2.2, .097)];
}
/** A boot's shaft, or a shoe's top, round the ankle and up the calf (which stands out behind, a third of the way down from the knee). */
export function shaftRows(kind, topY) {
  const foot = [row(.045, .041, .048, -.05, 0, 2.1, 2.1, .098), row(.09, .0385, .038, -.052, -.006, 2.1, 2.1, .098)];
  if (kind === 'tall') return [...foot, row(.16, .042, .039, -.063, -.011, 2.1, 2.1, .098), row(.3, .0535, .0445, -.081, -.017, 2.1, 2.1, .098), row(.37, .056, .047, -.082, -.017, 2.1, 2.1, .098), row(topY, .058, .054, -.073, -.01, 2.1, 2.1, .098)];
  const top = Math.max(topY, .14);
  return [...foot, row(top - .04, .04, .038, -.057, -.009, 2.1, 2.1, .098), row(top, .0445, .04, -.064, -.012, 2.1, 2.1, .098)];
}
/** A gaiter round the calf, over the boot's top. */
export const gaiterRows = LM => [row(.105, .0475, .047, -.062, -.008, 2.1, 2.1, .098), row(.2, .05, .0445, -.071, -.013, 2.1, 2.1, .098), row(.3, .0585 * LM, .05 * LM, -.086 * LM, -.017, 2.1, 2.1, .0975), row(.335, .0605 * LM, .054 * LM, -.087 * LM, -.016, 2.1, 2.1, .0975)];
/** The left foot in its boot: narrow at the heel, widest at the ball, a rounded cap over the toes, lower there than at the instep. */
export const FOOT = [
  { ball: [.037, .046, .05], at: [.098, .05, -.034] },
  { taper: [[.098, .062, -.01], [.1005, .044, .075]], r: [.036, .033] },
  { ball: [.0455, .031, .058], at: [.1015, .036, .1], rot: [0, .06, 0] },
  { ball: [.039, .028, .045], at: [.103, .033, .152], rot: [0, .06, 0] },
];
// everything above as it stands, for the number that names saved pieces
export const BODY_STAMP = [row, over, easeOf, hangOf, hangFrom, fallRows, quilt, torsoOf, shoulderRows, neckRows, neckOpening, EGG, torsoForms, sleeveRows, capOf, seatOf, seatRounds, legRows, hoseRows, lowRows, shaftRows, gaiterRows].map(String).join('') + JSON.stringify([FOOT, HOSE, LOOSE]);

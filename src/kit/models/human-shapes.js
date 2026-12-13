// The shapes gs.models.human is sculpted from, and the sculpting itself: a person is a few pieces (the
// trunk in its clothes, a hand, the head, a hat, a pack, a maker's own kit), each a list of soft shapes
// (field.js) melted into one surface, meshed, given its bones and thinned to three levels of detail.
// Nothing in here needs three.js or the page: it runs in background workers (human-worker.js), so a
// game never stops while its people are made, and what it makes is plain numbers that can be saved.
// Kit use only: games reach it as gs.models.human.
import { Loft, mesh as meshOf, thin, thickness, ready, smin, smax, lumps, stamp, thinReady } from './field.js';
export { thinReady };
import { head as headOf, eyeOf, mouthY, noseOf, mouthAt, eyeRim, browOf, faceBones, faceShare, partLips, mouthInside, lidPlan, eyeParts, lipLine, mouthHalf, beardArea, ss, bump, HC, Hd, EYE, ES, esOf, CORNER, MOUTH, JAW, HEAD_STAMP, outside, LINE_F, LINE_M } from './human-head.js';
import { SEAM, seamUV } from './human-paint.js';
import { bakeNear, BAKE_STAMP } from './bake-normals.js';
import { hairStrips, hairGuides } from './human-hair.js';
import { hairStrands, stubbleStrands } from './human-strands.js';
import { groomKept, groomKeep } from './human-groom.js';
import { armourPieces, armourShapes, ARMOUR_STAMP } from './human-armour.js';
import { row, easeOf, LOOSE, torsoOf, torsoForms, sleeveRows, capOf, seatOf, seatRounds, legRows, hoseRows, quilt, lowRows, fallRows, shaftRows, gaiterRows, neckRows, neckOpening, over, FOOT, BODY_STAMP } from './human-body.js';
export { outside, LINE_F, LINE_M };
export { ss, bump, HC, EYE, eyeOf, mouthY, noseOf, ES, esOf, CORNER, MOUTH, JAW, mouthAt, eyeRim, browOf, faceBones, lipLine, mouthHalf, beardArea };

const PI = Math.PI, sin = Math.sin, cos = Math.cos, abs = Math.abs;
// how far the point of an elbow (behind the arm) and a kneecap (in front of the leg) stand out of a limb folded right over (metres)
// (in the joint in between's own terms, half turned: so out of the bend; folded only part way, a part of it. With none, a folded elbow was a thin
// pinched corner and a kneeling knee a crease, as linear skinning makes them: real ones keep their bone and their bulk)
const OUT = { elbow: [0, -.004, -.011], knee: [0, -.005, .014] };

// ---- the skeleton: the bones gs.poses' Rig moves, at a grown person's proportions (1.8 m, feet at y = 0,
// facing +z, the left side at +x), arms and legs hanging straight down.
// Fifteen of them are the ones poses name (hips, spine, head, arms, forearms, hands, legs, shins, feet): each
// keeps its place and its meaning (a pose's `spine` is the whole turn of the rib cage on the hips, `head` the
// head's on the chest), and things ride them as they always did. Between them are joints the rig works out by
// itself (Rig.fill): the waist under the rib cage (which turns about PIVOT.spine, a hand's width higher, so a
// back bends as a curve and not at a hinge), the neck under the head (which turns where the skull sits on it),
// a collar bone to each shoulder, the turn along each forearm. Then the toes, and the fingers (fingerBones()).
// And at each shoulder, elbow, hip and knee a joint in between (BETWEEN): a bone at the joint's own place that takes half
// of its turn by itself (gs.poses' Between), for the skin round the joint to go with, so a bent limb keeps its girth.
export const BONES = ['hips', 'waist', 'spine', 'neck', 'head', 'collarL', 'shoulderL', 'armL', 'elbowL', 'foreL', 'twistL', 'handL', 'collarR', 'shoulderR', 'armR', 'elbowR', 'foreR', 'twistR', 'handR',
  'hipL', 'legL', 'kneeL', 'shinL', 'footL', 'toeL', 'hipR', 'legR', 'kneeR', 'shinR', 'footR', 'toeR', 'chest', 'belly', 'bicepL', 'bicepR'];
export const PARENT = { waist: 'hips', spine: 'waist', neck: 'spine', head: 'neck', collarL: 'spine', shoulderL: 'collarL', armL: 'collarL', elbowL: 'armL', foreL: 'armL', twistL: 'foreL', handL: 'foreL',
  collarR: 'spine', shoulderR: 'collarR', armR: 'collarR', elbowR: 'armR', foreR: 'armR', twistR: 'foreR', handR: 'foreR',
  hipL: 'hips', legL: 'hips', kneeL: 'legL', shinL: 'legL', footL: 'shinL', toeL: 'footL', hipR: 'hips', legR: 'hips', kneeR: 'legR', shinR: 'legR', footR: 'shinR', toeR: 'footR',
  chest: 'spine', belly: 'waist', bicepL: 'armL', bicepR: 'armR' };
export const AT = {
  hips: [0, 1.0, 0], waist: [0, 1.1, 0], spine: [0, 1.1, 0], neck: [0, 1.525, -.012], head: [0, 1.525, -.012],
  collarL: [.022, 1.462, .03], armL: [.188, 1.44, -.012], foreL: [.2, 1.165, -.01], twistL: [.2, 1.03, -.003], handL: [.2, .895, .004],
  legL: [.094, .955, 0], shinL: [.097, .52, 0], footL: [.097, .085, -.006], toeL: [.1, .028, .12],
  chest: [0, 1.3, .08], belly: [0, 1.08, .09], bicepL: [.2, 1.29, .02],   // (the front of the rib cage and the belly, which breathe (human-life.js); the biceps, which bulge as the elbow bends)
};
// the muscles that bulge: [the joint whose bend they follow, how far they stand out with it folded right over (metres, in the upper arm's terms: forward and a little up)]
export const BULGE = { bicepL: ['foreL', [0, .003, .0085]], bicepR: ['foreR', [0, .003, .0085]] };
// the joints in between: [the joint each takes half the turn of, where the outside of its bend is (metres; null: it stays where it is)]
export const BETWEEN = { shoulderL: ['armL', null], elbowL: ['foreL', OUT.elbow], hipL: ['legL', null], kneeL: ['shinL', OUT.knee] };
for (const k of Object.keys(BETWEEN)) { AT[k] = AT[BETWEEN[k][0]]; BETWEEN[k.slice(0, -1) + 'R'] = [BETWEEN[k][0].slice(0, -1) + 'R', BETWEEN[k][1]]; }
for (const k of Object.keys(AT)) if (k.endsWith('L')) AT[k.slice(0, -1) + 'R'] = [-AT[k][0], AT[k][1], AT[k][2]];
// where the rib cage and the head turn about, from their bones' own places (the bones stay where they were: a game's hit areas, a slung rifle and a hat hang on them)
export const PIVOT = { spine: [0, .17, 0], head: [0, .13, .004] };
export const other = b => b.endsWith('L') ? b.slice(0, -1) + 'R' : b.endsWith('R') ? b.slice(0, -1) + 'L' : b;
// The arms are sculpted and bound held a little out from the body (so a sleeve never melts into a hip);
// the rig's own poses bring them down. armSpace: that space, for the left arm's shapes (drawn hanging straight down;
// dx: how far out a build's shoulder joints are: narrow shoulders bring them in, broad ones out).
export const ARM = .27, CA = cos(ARM), SA = sin(ARM);
const armSpace = dx => ({ at: [AT.armL[0] + dx, AT.armL[1], AT.armL[2]], rot: [0, 0, ARM] });
// a point on the left side (x >= 0) back in the arm's own space (hanging straight down), into out: [x, y]
const armLocal = (x, y, dx, out) => { const ex = x - AT.armL[0] - dx, ey = y - AT.armL[1]; out[0] = AT.armL[0] + dx + CA * ex + SA * ey; out[1] = AT.armL[1] - SA * ex + CA * ey; return out; };
// small hard things that sit on a surface (buttons, studs): low domes made as they are, crisp at any cell size.
// out: { P, N, K, I, src }; c: where; n: which way it faces; r, h: radius and height; src: what it rides (for its bones)
function stud(out, c, n, r, h, slot, src) {
  const [nx, ny, nz] = n, ax = abs(ny) > .9 ? [1, 0, 0] : [0, 1, 0], base = out.P.length / 3, M = 8;
  let ux = ax[1] * nz - ax[2] * ny, uy = ax[2] * nx - ax[0] * nz, uz = ax[0] * ny - ax[1] * nx; const ul = Math.hypot(ux, uy, uz); ux /= ul; uy /= ul; uz /= ul;
  const vx = ny * uz - nz * uy, vy = nz * ux - nx * uz, vz = nx * uy - ny * ux;
  for (const [rr, hh, nt] of [[1, -1, 1], [1, .35, .8], [.7, .85, .4]]) for (let i = 0; i < M; i++) {
    const a = i / M * PI * 2, dx = ux * cos(a) + vx * sin(a), dy = uy * cos(a) + vy * sin(a), dz = uz * cos(a) + vz * sin(a);
    out.P.push(c[0] + dx * r * rr + nx * h * hh, c[1] + dy * r * rr + ny * h * hh, c[2] + dz * r * rr + nz * h * hh);
    const ex = dx * nt + nx * (1 - nt), ey = dy * nt + ny * (1 - nt), ez = dz * nt + nz * (1 - nt), el = Math.hypot(ex, ey, ez); out.N.push(ex / el, ey / el, ez / el); out.K.push(slot); out.src.push(src);
  }
  out.P.push(c[0] + nx * h, c[1] + ny * h, c[2] + nz * h); out.N.push(nx, ny, nz); out.K.push(slot); out.src.push(src);
  for (let q = 0; q < 2; q++) for (let i = 0; i < M; i++) { const a = base + q * M + i, b = base + q * M + (i + 1) % M, d = a + M, e = b + M; out.I.push(a, b, e, a, e, d); }
  for (let i = 0; i < M; i++) out.I.push(base + 2 * M + i, base + 2 * M + (i + 1) % M, base + 3 * M);
}
// a thin round bar between two points (a lace, a drawstring), made as it is, crisp at any cell size: eight sides, its ends closed
function bar(out, a, b, r, slot, src) {
  const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2], L = Math.hypot(dx, dy, dz) || 1e-9, ux = dx / L, uy = dy / L, uz = dz / L, ax = abs(uy) > .9 ? [1, 0, 0] : [0, 1, 0];
  let px = ax[1] * uz - ax[2] * uy, py = ax[2] * ux - ax[0] * uz, pz = ax[0] * uy - ax[1] * ux; const pl = Math.hypot(px, py, pz); px /= pl; py /= pl; pz /= pl;
  const qx = uy * pz - uz * py, qy = uz * px - ux * pz, qz = ux * py - uy * px, base = out.P.length / 3, M = 8;
  for (const e of [a, b]) for (let i = 0; i < M; i++) {
    const t = i / M * PI * 2, nx = px * cos(t) + qx * sin(t), ny = py * cos(t) + qy * sin(t), nz = pz * cos(t) + qz * sin(t);
    out.P.push(e[0] + nx * r, e[1] + ny * r, e[2] + nz * r); out.N.push(nx, ny, nz); out.K.push(slot); out.src.push(src);
  }
  for (const [e, s] of [[a, -1], [b, 1]]) { out.P.push(...e); out.N.push(ux * s, uy * s, uz * s); out.K.push(slot); out.src.push(src); }
  for (let i = 0; i < M; i++) { const i0 = base + i, i1 = base + (i + 1) % M, j0 = i0 + M, j1 = i1 + M; out.I.push(i0, j0, j1, i0, j1, i1, base + 2 * M, i1, i0, base + 2 * M + 1, j0, j1); }
}
const studs = () => ({ P: [], N: [], K: [], I: [], src: [], ao: .92 });

// ================================================================= the shapes
// Every list below is one piece: melted into one surface, meshed and thinned on its own, so pieces can
// be shared between people (two soldiers in the same cut of tunic share it, whatever its colours).

// the greater of two measures, rounded where they meet (a strip of cloth: as thick as it stands, as wide as its outline)
const soft = (a, b, k) => Math.max(a, b) + .5 * Math.max(0, k - abs(a - b)) ** 2 / k;
// a pocket, a strap or a belt laid on a body part wears that part's own lumps and folds, so it lies on the cloth and not through it
const on = (base, s) => ({ lumpy: base.lumpy, folds: base.folds, foldMax: base.foldMax, blend: .004, ...s });

// Creases across the inside of a joint: the crook of an elbow, the back of a knee, the lap. Each gives, at a place, where a crease's
// ridges (up to 1) and bottoms (down to -1) lie, and none of either on the outside of the bend or away from the joint. The cloth is
// sculpted with them faintly in (the folds below), and its bones are shared out along the same lines (trunkBones): the bottom of a
// crease goes a little further round with the joint than the ridge beside it, so every crease deepens as its joint closes and is
// gone again when the limb is straight. x: |x|; for the crook, in the arm's own space (cx: the arm's middle).
const crook = (x, y, z, cx) => { const q = bump(y, 1.17, .06); if (q < .01) return 0; const th = Math.atan2(x - cx, z + .01); return q * (.5 + .5 * cos(th)) * sin(y * 190 + th * 2.4 + 3.6 * lumps(x * 11, y * 15, z * 11)); };
const ham = (x, y, z) => { const q = bump(y, .535, .07); if (q < .01) return 0; const th = Math.atan2(x - .097, z); return q * (.5 - .5 * cos(th)) * sin(y * 170 + th * 2.2 + 3.6 * lumps(x * 9, y * 13, z * 9)); };
const lap = (x, y, z) => { const q = bump(y, .895, .05) * ss(0, .05, z); if (q < .01) return 0; const th = Math.atan2(x - .094, z); return q * sin(y * 150 + th * 1.8 + 3.6 * lumps(x * 9, y * 13, z * 9)); };
const RIPPLE = .07;   // how much of a joint's turn lies between the bottom of a crease and its ridge

/**
 * Jackets, worn open over the top (outfit.jacket { kind, colour }): how far each stands off what is under it (e: metres over the body, on top
 * of most of the top's own), how far it bridges the hollow of the back (h), where its hem is (len), how wide its open front is at the neck
 * and at the hem (open), and what it has: a band at the hem (band: its height; rib: knitted, gathered in), buttons down the front, pockets
 * on the chest, a zip, its collar ('point': a shirt's collar laid on the shoulders, 'band': a band lying round the foot of the neck, 'rib': a knitted one, 'lapel').
 * A jacket is stiffer than a T-shirt: its folds are fewer and broader (stiff), and a leather one creases sharply where it bends.
 */
export const JACKETS = {
  denim: { e: .02, h: .02, len: .945, open: [.05, .095], band: .045, buttons: 1, pockets: 1, collar: 'point', stiff: 1 },
  leather: { e: .013, h: .012, len: .93, open: [.05, .1], band: .04, zip: 1, collar: 'band', stiff: .8, sleek: 1 },
  bomber: { e: .03, h: .026, len: .94, open: [.055, .085], band: .055, rib: 1, zip: 1, collar: 'rib', stiff: .5 },
  blazer: { e: .017, h: .016, len: .79, open: [.035, .12], buttons: 1, collar: 'lapel', stiff: 1 },
};
/** How far a jacket stands off the body, with what it is worn over (a: a trunk's job: { top, jacket }). */
export const jacketEase = a => JACKETS[a.jacket.kind].e + .7 * easeOf(a.top.kind) + (a.top.kind === 'hoodie' ? .005 : 0);   // (a hoodie's thick folds want a little more)
/**
 * The arms in their sleeves, shoulder to cuff, for the trunk to be sculpted with: one skin from the chest over the
 * shoulder and down the arm, with no line where an arm is set into the body (they were pieces of their own once, turning
 * in the shoulder the way a doll's do). What keeps one skin from pinching or turning inside out there as an arm
 * is raised is how its bones are shared out (trunkBones): the shoulder has a joint in between. dx: see armSpace.
 */
function sleeves(a, dx) {
  // (a jacket's sleeves are worn over the top's: a.jacket, sleeves of its own cut, its slot and its ease)
  const jk = a.jacket ? JACKETS[a.jacket.kind] : null, top = jk ? { kind: 'jacket', sleeves: 'long' } : a.top, TS = jk ? 'jacket' : 'top';
  const { build: b } = a, LM = b.limbs, S = [], short = top.sleeves === 'short', e = jk ? jacketEase(a) * (jk.sleek ? .8 : 1) : easeOf(top.kind), sp = armSpace(dx), cx = .2 + dx;
  const shift = r => { r = r.slice(); r[4] += dx; return r; }, kind = top.kind, hood = kind === 'hoodie' || !!jk?.rib, stiff = jk ? jk.stiff : 0;
  // (a hoodie's sleeve is gathered into a close ribbed cuff, and the loose cloth above it bunches over it: the cuff's slices taken in to the
  // wrist's, and one more slice a little fuller than the forearm's just over it)
  const gathered = r => { if (r[0] > .95) return r; r = r.slice(); const d = e * .8 - .0045; r[1] -= d; r[2] -= d; r[6] -= d; return r; };
  let rows = sleeveRows(LM, e, b.muscle).map(shift); if (hood) { rows = rows.map(gathered); const f = rows.find(r => r[0] > .98); rows.splice(rows.indexOf(f), 0, [.962, f[1] + .003, f[2] + .003, f[3], f[4], f[5], f[6] + .003, f[7]]); }
  const hem = rows.find(r => r[0] > 1.25), flare = kind === 'tee' ? .009 : .003;   // (a T-shirt's sleeve stands off the arm at its hem)
  const sleeve = new Loft(short ? rows.filter(r => r[0] > 1.25).concat([[1.215, hem[1] + flare, hem[2] + flare, hem[3], .198 + dx, hem[5], hem[6] + flare, hem[7]]]) : rows);   // (a short one ends above the elbow, a little wider than the arm in it)
  // (folds where the elbow bends: deepest in its crook, in front, and only a ripple over its point; the crook's lie where its bones' shares ripple, crook() above)
  const elbow = (x, y, z) => { const th = Math.atan2(x - cx, z + .01), w = lumps(x * 11, y * 15, z * 11); return bump(y, 1.17, .06) * sin(y * 190 + th * 2.4 + 3.6 * w) * (.0007 + .0023 * ss(-.3, .8, cos(th))) + .002 * bump(y, 1.39, .05) * sin(th * 6 + y * 30 + 3 * w); };
  const pad = top.kind === 'gambeson' ? (x, y, z) => .0028 * (1 - Math.abs(sin(y * 62)) ** 10) - .001 : null;   // (a padded sleeve quilted in rings)
  // loose sleeves fold as cloth does: a hoodie's bunches in rings that wander round the forearm over its cuff, and folds deeper at the elbow;
  // a T-shirt's drags in a few slanting folds from the armpit, under the arm, and hangs in a soft wave at its hem
  const drape = jk && !jk.rib ? (x, y, z) => { const th = Math.atan2(x - cx, z + .01), w = lumps(x * 7, y * 9, z * 7); return (.0034 * ss(.9, .93, y) * ss(1.04, .96, y) * sin(y * 110 + th * 1.4 + 3 * w) + (.003 + .002 * (1 - stiff)) * bump(y, 1.17, .07) * ss(-.4, .7, cos(th)) * sin(y * 95 + th * 1.8 + 3 * w)) * (jk.sleek ? .6 : 1) + .0018 * (jk.sleek ? .4 : 1) * ss(1.0, 1.3, y) * sin(th * 3 + y * 18 + 4 * w); }
    : hood ? (x, y, z) => { const th = Math.atan2(x - cx, z + .01), w = lumps(x * 9, y * 13, z * 9); return .0046 * ss(.945, .975, y) * ss(1.11, 1.0, y) * sin(y * 150 + th * 1.7 + 3.4 * w) + .0022 * bump(y, 1.17, .06) * sin(y * 120 + th * 2 + 3 * w) + .0016 * ss(1.0, 1.3, y) * sin(th * 4 + y * 25 + 4 * w); }
    : kind === 'tee' ? (x, y, z) => { const th = Math.atan2(x - cx, z + .01), w = lumps(x * 9, y * 11, z * 9); return .0026 * bump(y, 1.31, .05) * ss(.3, -.7, cos(th - 1.2)) * sin(y * 75 + th * 3.2 + 3 * w) + .0022 * ss(1.26, 1.22, y) * sin(th * 5 + 3 * w); }
    : null;
  const SL = { loft: sleeve, slot: TS, part: 'arm', mirror: true, space: sp, lumpy: jk?.sleek ? [.06, .0007] : [.06, .0018], folds: pad ? (x, y, z) => elbow(x, y, z) + pad(x, y, z) : drape ? (x, y, z) => elbow(x, y, z) + drape(x, y, z) : elbow, foldMax: pad || drape ? .008 : .004, blend: .014 }, onA = s => on(SL, { space: sp, part: 'arm', mirror: true, ...s }); S.push(SL);
  const cap = { ...capOf(LM, e, b.muscle), at: [.187 + dx, 1.403, -.013] }; S.push(onA({ ...cap, slot: TS, blend: .014 }));
  if (short) S.push({ loft: sleeveRows(LM, -.0035, b.muscle).filter(r => r[0] < 1.3).map(shift), slot: 'skin', part: 'arm', mirror: true, space: sp, blend: .006 });
  else S.push(onA({ band: sleeve, y: hood ? [.892, .952] : [.892, .945], out: hood ? .002 : .003, slot: top.cuffs ? 'trim' : TS, edge: .002, stitch: true }), { ball: .0305, at: [.2 + dx, .884, .004], space: sp, mirror: true, cut: true, blend: .004 });   // a cuff, open at the wrist
  if (top.band) S.push(onA({ band: sleeve, y: [1.29, 1.355], out: .0036, slot: 'band', mirror: false, edge: .002, stitch: true }));   // an armband (the left arm's)
  // its seams (see trunk()), in the arm's own space: round the top where the sleeve is sewn in, low under the arm and high over the shoulder,
  // and down the inside of the arm to the cuff; a short sleeve's hem is stitched. The arm is of one skin with the body, so each keeps to
  // the sleeve and its cap (near: how far a place is from them; the cloth where they are sewn in lies up to a few centimetres off both) and
  // does not run on over the chest
  const [rx, ry, rz] = cap.ball, near = (x, y, z) => Math.min(sleeve.d(x, y, z), (Math.hypot((x - cap.at[0]) / rx, (y - cap.at[1]) / ry, (z - cap.at[2]) / rz) - 1) * Math.min(rx, ry, rz));
  const ring = (y0, tilt) => (x, y, z) => near(x, y, z) > .03 ? 1e3 : y - y0 - tilt * (x - cx), round = (x, y, z) => (Math.atan2(x - cx, z + .01) + PI) / (2 * PI);
  S.lines = [{ m: ring(1.385, .9), along: (x, y, z) => round(x, y, z) * .34, loop: .34, kind: 0, slots: [TS], space: sp, mirror: true, lo: [.1 + dx, 1.28, -.12], hi: [.3 + dx, 1.5, .1] },
    { m: (x, y, z) => { if (sleeve.d(x, y, z) > .012) return 1e3; const c = sleeve.sec(y); return x > c[3] - .01 ? 1e3 : z - c[2]; }, along: (x, y, z) => y, kind: 0, slots: [TS], space: sp, mirror: true, lo: [.1 + dx, .89, -.12], hi: [.2 + dx, 1.36, .1] }];
  if (short) S.lines.push({ m: ring(1.232, 0), along: (x, y, z) => round(x, y, z) * .3, loop: .3, kind: 1, slots: ['top'], space: sp, mirror: true, lo: [.1 + dx, 1.21, -.12], hi: [.3 + dx, 1.26, .1] });
  // (whether a place on the left side, in the body's own space, is on the arm's side of where its sleeve is sewn in: the trunk's seams stop there)
  S.onArm = (x, y, z) => { const l = armLocal(x, y, dx, [0, 0]); return near(l[0], l[1], z) < .03 && l[1] - 1.385 - .9 * (l[0] - cx) < 0; };
  return S;
}

// Shape the layers together after binding so seams, buttons, and each level
// of detail follow the same side seam. Leave the collar and wrists fixed.
function tailor(p, a) {
  const rib = a.top.kind === 'hoodie' && !a.jacket;
  const structured = (a.jacket?.kind === 'denim' && a.top.kind === 'shirt') || (a.jacket?.kind === 'bomber' && a.top.kind === 'tee');
  if (!rib && !structured && a.jacket?.kind !== 'leather') return;
  const dx = .176 * (a.build.shoulders - 1), local = [0, 0], P = p.P;
  for (let i = 0; i < P.length; i += 3) {
    const x = P[i], y = P[i + 1], ax = abs(x);
    if (y < 1 || y > 1.54) continue;
    const side = Math.sign(x), rise = structured ? ss(1.12, 1.28, y) : ss(1, 1.09, y);
    // A shallow curve through the side seams, releasing over the hip.
    const waist = rise * ss(.065, .15, ax) * ss(.218, .176, ax) * bump(y, 1.125, .119);
    P[i] -= side * .013 * waist * (1 - (a.build.belly || 0));
    // Roll the outer cap down into the sleeve. Ease the sleeve in on both
    // sides of its own centre line, keeping the elbow room to bend.
    const [u, v] = armLocal(ax, y, dx, local);
    const outer = ss(.145, .238, u - dx) * ss(.13, .19, ax - dx);
    const slope = structured ? .018 * ss(.09, .24, ax - dx) : .012 * outer;
    P[i + 1] -= slope * ss(1.34, 1.44, y);
    const sleeve = rise * ss(1, 1.07, v) * ss(1.43, 1.36, v) * ss(.17, .218, ax - dx);
    P[i] -= side * .12 * sleeve * (u - dx - .196);
    P[i + 2] -= .09 * sleeve * (P[i + 2] + .008);
  }
}

/** The trunk: torso, arms, hips, legs and feet, in what they wear (the hands are pieces of their own). */
function trunk(a) {
  const { build: b, top, legs, feet, belt, web } = a, S = [], kind = top.kind, HP = b.hips, LM = b.limbs, nk = b.neck ?? 1;
  // (a loose top, LOOSE: a T-shirt or a hoodie worn untucked, hangs past the waistband to the hips like a short skirt)
  const loose = !!LOOSE[kind], skirted = kind === 'tunic' || kind === 'smock' || kind === 'gambeson' || loose, padded = kind === 'gambeson', hood = kind === 'hoodie';
  const torso = torsoOf(b, kind), X = studs(), forms = torsoForms(b);
  // gathers where the belt pulls the cloth in, a little slack under the chest
  const gather = (x, y, z) => { const th = Math.atan2(x, z); return .003 * ss(1.22, 1.1, y) * ss(1.0, 1.06, y) * sin(th * 13 + 4 * lumps(x * 11, y * 4, z * 11)) + .0025 * bump(y, 1.21, .03) * lumps(x * 22, y * 30, z * 22); };
  // a loose top's drape: folds that hang from the chest and the shoulder blades and widen as they fall, folds dragged slanting in from the
  // sides where the waist is narrower than the cloth, and (a hoodie, gathered into its ribbed hem) the cloth bunched in waves over the hem
  const hangs = loose ? (x, y, z) => {
    const th = Math.atan2(x, z), ax = abs(x), w = lumps(x * 8, y * 5, z * 8);
    return .0034 * ss(1.3, 1.08, y) * sin(th * 6.5 + 2.6 * w + 1.3) * (hood ? 1.3 : 1) + .0022 * ss(.08, .15, ax) * bump(y, 1.12, .09) * sin((y + .7 * ax) * 70 + 3 * w)
      + (hood ? .005 * ss(1.06, .98, y) * sin(th * 9 + 3.5 * lumps(x * 10, y * 3, z * 10)) : 0);
  } : null;
  // (the cloth's own unevenness fades out at the neck, where skin lies close over it: lower down under a round neck, whose edge lies on the skin)
  const even = top.collar === false ? 1.47 : 1.5, wear = (x, y, z) => forms(x, y, z) * (loose ? .5 : 1) + .002 * lumps(x / .07, y / .07 + 7.3, z / .07) * ss(even, even - .05, y) + (belt ? gather(x, y, z) : 0) + (padded ? quilt(x, y, z, 0, torso.sec(y)[2], 11) * ss(1.5, 1.44, y) : 0) + (hangs ? hangs(x, y, z) : 0);
  const T = { loft: torso, slot: 'top', part: 'torso', folds: wear, foldMax: .011, blend: 0 }; S.push(T);
  const arms = sleeves(a, .176 * (b.shoulders - 1)); S.push(...arms);   // the arms, of one skin with it (in the jacket's sleeves, if one is worn)
  // (a loose top's skirt and the seat of the trousers are laid out first, so that a jacket over them knows what its hem must clear)
  const seat = seatOf(b, torso, skirted);
  const skirt0 = skirted ? (() => {
    const len = loose ? (hood ? .9 : .893) : kind === 'smock' ? .74 : padded ? .72 : .8, fl = kind === 'smock' ? 1.04 : padded ? 1.08 : 1;
    // (it hangs from the belt out over the seat and then straight down; a loose top's from the chest over the hips, to a hem round the top of
    // the thighs: a hoodie's gathered a little into its ribbed band, which the cloth above blouses over)
    // (a loose top's skirt stands off the seat as well as the hips: hung as close as a tee's ease, the seat of the jeans came through it at the
    // back, where the two halves of it stand out to each side of the middle further than the skirt's rounded back did)
    // (only over the seat, up to about the top of the jeans' back pockets: above it, it hangs as it did, under a jacket's own)
    const e = easeOf(kind), seatRoom = y => loose ? ss(.985, .955, y) : 0, f0 = .1 + e;
    const R = (y, d = 0) => { const k = seatRoom(y), es = e + (Math.max(e, .016) - e) * k; return row(y, .181 * HP + es + d, f0 + d, -.138 * HP - es * 1.2 - .006 * k - Math.max(d, 0), -.014, 2.5, 2.6 + .4 * k); };   // (the band is not taken in behind: the seat stands out there)
    return { len, fl, skirt: new Loft(loose ? (hood ? [R(len, -.007), R(len + .048, -.007), R(len + .085, .003), over(torso, 1.03, .0015), over(torso, 1.075, .0005)] : [R(len), R(len + .03), R(.96, -.002), over(torso, 1.03, .0015), over(torso, 1.075, .0005)]) : [row(len, .204 * HP * fl, .122 * fl, -.16 * HP * fl, -.014, 2.3, 2.5), row(len + .03, .204 * HP * fl, .122 * fl, -.16 * HP * fl, -.014, 2.3, 2.5), row(.92, .198 * HP, .114, -.157 * HP, -.014, 2.3, 2.5), row(.97, .19 * HP, .112, -.147 * HP, -.012, 2.3, 2.5), over(torso, 1.03, .0015), over(torso, 1.075, .0005)]) };
  })() : null;
  // ---- a jacket, worn open over the top: its own trunk, standing off the top, hanging from the chest and the shoulder blades to a hem round
  // the hips, and cut open down the front in a V from the sides of the neck, so the top shows between its two fronts. Near that edge each front
  // lies close on the top (as a jacket's front, weighed down by its facing, does), so the edge is the cloth's own thickness and not the gap
  // between the two. Its folds are broader and fewer than a T-shirt's, a leather one's creased sharply at the waist
  const jk = a.jacket ? JACKETS[a.jacket.kind] : null; let jacketT = null;
  if (jk) {
    const ej = jacketEase(a), Jt = torsoOf(b, 'jacket', { e: ej, h: jk.h + .5 * easeOf(kind) }), [o0, o1] = jk.open, len = jk.len, top0 = 1.47;
    const xo = y => o0 + (o1 - o0) * ss(top0, len, y) + .025 * ss(1.43, 1.49, y), lth = .0045;   // (and wider at the foot of the neck, where it turns back round it: there it had stood up off the top's neckline in a sliver)
    // (how far a point is from the opening, out into the cloth: positive where the jacket is; its fronts lie down near it)
    const keep = (x, y, z) => Math.max(abs(x) - xo(y), .015 - z), near = (x, y, z) => Math.max(0, ej - easeOf(kind) - .004 * (1 + +(kind === 'hoodie')) - lth) * ss(.05, 0, abs(x) - xo(y)) * ss(-.01, .05, z);   // (down to the top's own cloth and its folds, not into them)
    // (below the waist it hangs straight down, as a jacket does from the shoulder blades: its own cut at the waist, carried down, and only as
    // much wider or further back as the hips and the seat need it to clear them. Cut round the hips and the seat with an ease of its own on
    // top, its back had stood out 2 to 4 cm behind the jacket above it, a ledge over the seat with a dark groove along it; and a bomber's
    // band, its rows out of order, rolled out round the waist in a ring)
    // (and never inside what is under it: a loose top's skirt, which hangs to the hips like the jacket, or the trousers' seat. Taken in round a
    // bomber's band by its own measure, the hem had sunk into the seat and into a hoodie's hem, which showed through in ragged patches)
    const jc = .009 + .3 * ej, US = skirt0?.skirt, clear = (r, y, d, sm = .016) => { const us = Math.max(d, 0) + lth + (loose ? .012 : .007);   // (us: over the skirt's own folds, a loose top's deeper)
      const out = (L, m, front = true) => { const u = L.sec(Math.min(Math.max(y, L.y0), L.y1)); r[1] = Math.max(r[1], u[0] + m); if (front) r[2] = Math.max(r[2], u[2] + u[1] - r[3] + m); r[6] = Math.max(r[6], r[3] - u[2] + u[6] + m); };
      if (US && y <= US.y1 + .01) out(US, us);
      // (and the seat, with the rounds blended into it and the top over it: where the hem came back in to the jacket's body just above the
      // seat, a finger's breadth over its loft, a tucked blouse showed through all round the back in a band)
      if (y <= seat.y1) out(seat, Math.max(d, 0) + lth + sm, false);   // (a bomber's snug band closer: sm. Not in front, where the seat is only the waistband and the fronts lie on the top)
      return r; };
    const JR = (y, d = 0, sm) => { const r = over(Jt, Math.min(y, 1.0), d, y), up = Math.max(d, 0) + jc; r[2] = Math.min(Jt.sec(Math.min(y, 1.0))[1], .086 + ej - r[3]) + Math.max(d, 0);
      // (in front it hangs as far out as the hips want, not as the belly: carried down from the waist, a fuller figure's fronts stood 5 or 6 cm off
      // the thighs below. And a snug band is taken in at the sides and back, not in front, where near() lays the fronts down on the top by the
      // jacket's own ease: taken in there as well, they went in under the top and the trousers showed beside the zip)
      r[1] = Math.max(r[1], .181 * HP + up); r[6] = Math.max(r[6], r[3] + .138 * HP + up);
      return clear(r, y, d, sm); }, JU = (y, d = 0) => clear(over(Jt, y, d), y, d);
    // (a bomber's cloth blouses out over its snug band, never in under it)
    let band = null; const blouse = r => { for (const k of [1, 2, 6]) r[k] = Math.max(r[k], band[k] + .01); return r; };
    const lift = Math.max(len + .06, .96) + .04, hemL = new Loft(jk.rib ? [JR(len, -.012, .008), band = JR(len + jk.band - .005, -.012, .008), blouse(JR(len + jk.band + .03, .003)), JU(len + jk.band + .07), JU(len + jk.band + .1)]
      : [JR(len), JR(len + .03), JR(Math.max(len + .06, .96)), JU(lift), JU(lift + .04), JU(lift + .08)]), hemTop = (jk.rib ? len + jk.band + .1 : lift + .08) + .01;
    const sharp = jk.sleek ? .55 : 1, st = jk.stiff, lump = jk.sleek ? .0006 : .0015;   // (leather lies smooth over the body, in a few creases)
    const jfold = (x, y, z) => { const th = Math.atan2(x, z), ax = abs(x), w = lumps(x * 6, y * 5, z * 6);
      return .0035 * ss(1.32, 1.1, y) * sin(th * 5 + 2.4 * w + .7) * (1.4 - .5 * st) * sharp + .0028 * sharp * ss(.08, .15, ax) * bump(y, 1.1, .1) * sin((y + .6 * ax) * 60 + 3 * w)
        + (jk.rib ? .0055 * ss(len + jk.band + .07, len + jk.band, y) * ss(len + jk.band - .01, len + jk.band + .01, y) * sin(th * 8 + 3.5 * lumps(x * 9, y * 3, z * 9)) : 0); };
    // (the open front is the jacket's outline, m, as a band's is: the mesher lays points along it, so its edges come out straight; cut through
    // the grid they came out in teeth)
    // (and round the neck it ends under its collar: at the sides a round hole, a finger out from the neck, cuts the shoulders' cloth square; at
    // the back a level line cuts the cloth rising to the nape square. Cut by the neck's egg-shaped opening, which runs nearly along the back
    // there, the edge was a sliver thinner than the grid and came out in teeth)
    // (the level line only within the collar's reach: cut right across, it took the cloth off the tops of the shoulders beside the collar,
    // where a sloping-shouldered person's rise over it, and the top under it showed there in ragged patches. Over a hoodie, to the outside of its
    // hood's roll, which lies round the neck there: hoodOf)
    const Rc = .062 * nk + .014, Rl = .062 * nk + (kind === 'hoodie' ? .04 + ej * .55 : .03), hole = (x, y, z) => { const r = Math.hypot(x, (z + .018) * .95); return Math.min(Math.max(r - Rc, 1.43 - y), Math.max(r - Rl, 1.497 - y)); };
    const opening = (x, y, z) => Math.max(-keep(x, y, z), -hole(x, y, z)), field = L => (x, y, z) => smax(L.d(x, y, z) + near(x, y, z), opening(x, y, z), .002);
    jacketT = { field: field(Jt), m: opening, out: lth, lo: [-.32, .97, -.3], hi: [.32, 1.62, .3], slot: 'jacket', part: 'torso', folds: jfold, foldMax: .011, lumpy: [.09, lump], blend: .004 };
    // (the hem's own blend kept small: at .02 it melted into the sleeves hanging beside it, and the skin webbed from hem to sleeve showed as
    // black shards at the hips once an arm moved)
    const JK = { field: field(hemL), m: opening, out: lth, lo: [-.32, len - .02, -.3], hi: [.32, hemTop, .3], slot: 'jacket', part: 'torso', folds: jfold, foldMax: .011, lumpy: [.09, lump], blend: .006 };
    // (and the jacket's body starts only where the hem has come back to it: cut off at .97 as it was, the body stood out over a bomber's
    // snug band and ended there in an edge)
    jacketT.lo = [-.32, (jk.rib ? len + jk.band + .07 : lift + .04) - .005, -.3];
    S.push(jacketT, JK);
    // its hem: a band (stitched along its top), or a turned edge; what is under its line is in its shade
    if (jk.band) S.push({ ...JK, field: (x, y, z) => JK.field(x, y, z) - .0016, m: (x, y, z) => Math.max(abs(y - (len + jk.band / 2)) - jk.band / 2, opening(x, y, z)), out: .0016, stitch: true, along: (x, y, z) => (Math.atan2(x, z) + PI) / (2 * PI) * 1.1, loop: 1.1, blend: .002 });
    // a blazer's lapels: the fronts turned back along the opening from the collar to the top button, lying on the chest, widest a hand under the
    // collar (an outline of their own, stitched round)
    if (jk.collar === 'lapel') { const lw = y => .058 * ss(1.12, 1.3, y) * ss(1.5, 1.4, y) + .012, lm = (x, y, z) => Math.max(abs(x) - xo(y) - lw(y), 1.12 - y, y - 1.49, .01 - z);
      S.push(on(jacketT, { field: (x, y, z) => jacketT.field(x, y, z) - .004, m: (x, y, z) => Math.max(lm(x, y, z), opening(x, y, z)), out: .004, lo: [-.2, 1.1, 0], hi: [.2, 1.52, .25], slot: 'jacket', part: 'torso', stitch: true, blend: .0015 })); }
    // the cloth's two front edges, stitched a finger in from the edge
    S.jacketLine = { m: (x, y, z) => z < 0 ? 1e3 : abs(x) - xo(y) - .012, along: (x, y, z) => y, kind: 1, slots: ['jacket'], lo: [-.2, len - .01, -.02], hi: [.2, top0 + .03, .2] };
    // buttons down the left front (a man's, and a denim jacket's whoever wears it), pockets with flaps on the chest, a zip's teeth down both edges
    if (jk.buttons) for (let i = 0; i < (len < .85 ? 2 : 5); i++) { const y = len < .85 ? 1.02 + i * .1 : 1.0 + i * .085, xb = xo(y) + .017, p = Jt.at(xb / .13, y, ej * .1); stud(X, [xb, p[1], p[2] + .004], [sin(xb / .13), 0, cos(xb / .13)], .0075, .0035, 'button', { part: 'torso' }); }
    // Anchor both pocket and flap inside the front panel. The old rectangles
    // crossed the opening and put a strip of facing on the shirt below.
    if (jk.pockets) for (const s of [1, -1]) S.push(on(jacketT, { field: (x, y, z) => jacketT.field(x, y, z) - .0036, m: (x, y, z) => Math.max(abs(abs(x) - .1) - .055, kind === 'shirt' ? xo(y) + .017 - s * x : -1, abs(y - 1.3) - .052), out: .0036, lo: [s > 0 ? .03 : -.17, 1.24, 0], hi: [s > 0 ? .17 : -.03, 1.36, .25], slot: 'jacket', part: 'torso', stitch: true, blend: .002 }),
      on(jacketT, { field: (x, y, z) => jacketT.field(x, y, z) - .0068, m: (x, y, z) => Math.max(abs(abs(x) - .1) - .058, kind === 'shirt' ? xo(y) + .014 - s * x : -1, abs(y - 1.338) - .02), out: .0068, lo: [s > 0 ? .03 : -.17, 1.31, 0], hi: [s > 0 ? .17 : -.03, 1.37, .25], slot: 'jacket', part: 'torso', stitch: true, blend: .0015 }));
  }
  let K = T, skirtL = null;   // what hangs at the hips lies on: the tunic's skirt, or the trunk itself
  if (skirted) {
    const { len, fl, skirt } = skirt0;
    const flute = padded ? (x, y, z) => quilt(x, y, z, 0, -.014, 13) : loose ? (x, y, z) => hangs(x, y, z) + .0026 * ss(.99, .92, y) * sin(Math.atan2(x, z) * 7 + 3 * lumps(x * 6, 1, z * 6)) : (x, y, z) => { const th = Math.atan2(x, z); return .0035 * ss(1.04, .9, y) * sin(th * 9 + 3 * lumps(x * 7, 1, z * 7)); };
    K = { loft: skirt, slot: 'top', part: 'skirt', lumpy: [.08, .003], folds: flute, foldMax: loose ? .01 : .006, blend: .012 }; S.push(K);
    // the hem: a narrow turned edge, so the skirt ends in one straight line; what is under that line is in its shade, and takes the colour of the legs
    // (not hollowed out underneath: cloth this close to the thighs leaves a gap thinner than the mesh can show, and it came out ragged)
    const under = [len - .06, .24 * HP * fl, .16 * fl, -.2 * HP * fl, -.014, 2.3, 2.5];
    S.push(on(K, { band: skirt, y: hood ? [len + .002, len + .05] : [len + .003, len + .02], out: hood ? .0016 : .0012, slot: 'top', part: 'skirt', edge: .001, stitch: true }), { loft: [row(...under), row(len + .0035, ...under.slice(1))], paint: true, over: 'top', slot: 'legs', part: 'skirt' });
    skirtL = skirt;
    if (top.pockets >= 4) for (const s of [1, -1]) {
      S.push(on(K, { patch: skirt, at: [s * .66, .915], size: [.128, .14], round: .016, out: .0042, slot: 'top', part: 'skirt', stitch: true }), on(K, { patch: skirt, at: [s * .66, .978], size: [.134, .046], round: .012, out: .0078, slot: 'top', part: 'skirt', stitch: true }));
      if (top.buttons) stud(X, skirt.at(s * .66, .972, .0078), [sin(s * .66), 0, cos(s * .66)], .0075, .0035, 'button', { part: 'skirt' });
    }
    // a hoodie's pocket across the front of the belly, open at both sides (its top edge stitched, its sides cut on the slant)
    if (hood) S.push(on(T, { patch: torso, at: [0, 1.085], size: [.27, .15], round: .03, out: .0035, slot: 'top', part: 'torso', stitch: true }));
  } else if (kind === 'blouse') S.push(on(T, { band: torso, y: [1.0, 1.07], out: .0075, slot: 'top', part: 'torso', edge: .006, stitch: true }));   // the waistband the blouse gathers into
  // the seat and legs
  S.push({ loft: seat, slot: 'legs', part: 'hips', blend: .005 }, { ...seatRounds(b), mirror: true, slot: 'legs', part: 'hips', blend: .03 });
  if (!skirted && kind !== 'blouse') S.push({ band: torso, y: [1.0, 1.056], out: .0042, slot: 'legs', part: 'hips', edge: .0025, stitch: true });   // the waistband, over a shirt tucked in
  const fl = legs.kind === 'breeches' ? 1.16 : 1, tall = feet.kind === 'tall', gait = feet.kind === 'gaiters', tuck = tall || gait;
  // (jeans and loose trousers fall straight from the knee to the shoe, fallRows, and stack in a few rings over it)
  const falls = (legs.kind === 'jeans' || legs.kind === 'slacks') && !tuck, jeans = legs.kind === 'jeans';
  const legR = legRows(b, fl, falls ? fallRows(b, legs.kind) : lowRows(b, feet.kind)), leg = new Loft(legs.kind === 'hose' ? hoseRows(legR) : legR);
  // (folds behind the knee, where it bends, and hardly any over the kneecap)
  // (falling to the shoe: the hem rests on it and the cloth above stacks in rings that wander round the leg; a little slack bags at the knee and
  // in front of it, and jeans crease in a fan from the crotch over the top of each thigh)
  const stack = (x, y, z, th, w) => .0042 * ss(.26, .1, y) * ss(.05, .075, y) * sin(y * 125 + th * 1.6 + 4 * w) + .0016 * bump(y, .53, .05) * ss(-.2, .6, cos(th)) * sin(y * 90 + th * 1.4 + 3 * w)
    + (jeans ? .0014 * ss(.025, .05, abs(x)) * ss(.16, .1, abs(x)) * ss(.75, .82, y) * ss(.94, .88, y) * ss(0, .04, z) * sin((y - .86 + .55 * (abs(x) - .03)) * 95 + 2 * w) : 0);
  const knee = (x, y, z) => { const th = Math.atan2(abs(x) - .097, z), w = lumps(x * 9, y * 13, z * 9); return bump(y, .535, .06) * sin(y * 170 + th * 2.2 + 3.6 * w) * (.0003 + .0022 * ss(.3, -.8, cos(th))) + (tuck ? .004 * bump(y, .49, .035) * sin(th * 7 + 3 * w) : falls ? stack(x, y, z, th, w) : .0028 * bump(y, .112, .024) * ss(-.3, .7, cos(th)) + .0012 * bump(y, .17, .05) * sin(y * 150 + th * 2.6 + 3.6 * w)); };
  const LG = { loft: leg, slot: 'legs', part: 'leg', mirror: true, lumpy: [.07, .0022], folds: knee, foldMax: falls ? .008 : .006, blend: .018 }; S.push(LG);
  // jeans' back pockets, patched on the seat and stitched round
  if (jeans) for (const s of [1, -1]) S.push({ patch: seat, at: [s * (PI - .5), .895], size: [.122, .135], round: .014, out: .0026, slot: 'legs', part: 'hips', stitch: true, blend: .002 });
  if (tuck) S.push({ ball: [.071 * LM, .038, .075 * LM], at: [.097, tall ? .491 : .374, -.012], slot: 'legs', part: 'leg', mirror: true, lumpy: [.03, .004], blend: .028 });   // the trouser leg bloused over the boot top (down to its rim, not over it)
  // boots or shoes
  const trainer = feet.kind === 'trainers', topY = tall ? .452 : gait ? .2 : feet.kind === 'boots' ? .19 : trainer ? .11 : .1;
  const crease = (x, y, z) => .002 * bump(y, .135, .04) * sin(y * 240 + z * 40 + 3 * lumps(x * 20, y * 9, z * 20));
  const shaft = new Loft(shaftRows(feet.kind, topY)), above = (y0, y1) => [row(y0, .1, .1, -.12, -.012, 2.1, 2.1, .098), row(y1, .1, .1, -.12, -.012, 2.1, 2.1, .098)];
  S.push({ loft: shaft, slot: 'boots', part: 'boot', mirror: true, folds: tall || feet.kind === 'boots' ? crease : null, foldMax: .002, blend: .01 });
  // a trouser leg worn over the boot ends in a hem with a straight edge (what is under that line is in its shade, and takes the boot's colour)
  if (!tuck) { const h0 = falls ? .059 : .0785; S.push(on(LG, { band: leg, y: [h0, h0 + .0175], out: .0012, slot: 'legs', part: 'leg', mirror: true, edge: .001, stitch: true }), { loft: above(.02, h0 + .0005), paint: true, over: 'legs', slot: 'boots', part: 'leg', mirror: true }); }
  // (a tall boot's top is a rim with a straight edge; the cloth bloused over it starts at that line)
  if (tall) S.push({ band: shaft, y: [topY - .017, topY - .003], out: .0012, slot: 'boots', part: 'boot', mirror: true, edge: .001, stitch: true }, { loft: above(topY - .0025, topY + .06), paint: true, over: 'boots', slot: 'legs', part: 'leg', mirror: true });
  const grown = (f, by) => f.ball ? { ...f, ball: f.ball.map(r => r + by) } : { ...f, r: f.r.map(r => r + by) };
  // (trainers: a fuller upper on a deep, rounded rubber sole that wraps up round the toe, and laces across the instep)
  for (const f of FOOT) S.push({ ...(trainer ? grown(f, .0035) : f), slot: 'boots', part: 'foot', mirror: true, blend: .014 }, { ...grown(f, trainer ? .0085 : .0045), clip: [[0, -1, 0], trainer ? -.033 : -.02, .002], slot: trainer ? 'rubber' : 'sole', part: 'foot', mirror: true, blend: .004 });
  S.push({ box: trainer ? [.084, .034, .09] : [.076, .03, .08], round: .01, at: [.098, trainer ? .016 : .012, -.042], slot: trainer ? 'rubber' : 'sole', part: 'foot', mirror: true, blend: .004 });   // the heel
  if (trainer) for (const s of [1, -1]) for (let i = 0; i < 5; i++) {
    const t = i / 4, z = .006 + .062 * t, y = .1035 - .0215 * t + .0035 * t * t;   // (along the top of the instep, FOOT's taper, a little over it)
    bar(X, [s * (.098 - .015), y - .0015, z], [s * (.1 + .015), y - .0015, z + .004], .0024, 'lace', { part: 'foot' });
  }
  if (gait) {
    // gaiters: canvas laced round the ankle, two straps, and a straight edge top and bottom (the cloth above and the boot below start at those lines)
    const g = new Loft(gaiterRows(LM)), G = { loft: g, slot: 'kit', part: 'boot', mirror: true, lumpy: [.03, .002], blend: .006 }, edge = (y0, y1) => on(G, { band: g, y: [y0, y1], out: .0012, slot: 'kit', part: 'boot', mirror: true, edge: .001, stitch: true });
    S.push(G, on(G, { band: g, y: [.14, .158], out: .004, slot: 'strap', part: 'boot', mirror: true, stitch: true }), on(G, { band: g, y: [.27, .288], out: .004, slot: 'strap', part: 'boot', mirror: true, stitch: true }));
    S.push(edge(.318, .332), { loft: above(.3325, .4), paint: true, over: 'kit', slot: 'legs', part: 'leg', mirror: true }, edge(.108, .122), { loft: above(.06, .1075), paint: true, over: 'kit', slot: 'boots', part: 'boot', mirror: true });
  }
  S.push({ box: [1.2, .3, 1.2], at: [0, -.15, 0], cut: true, blend: 0 });   // soles flat on the ground
  // ---- the top's details
  if (top.collar !== false) {
    // the collar itself is a piece of its own (collar(), below): here, only its shade on the shoulders it stands on
    S.push({ loft: collarRows(nk), clip: RIM, ghost: true });
  } else {
    // a round neck, open to the pit of the throat. The skin in the opening is the head's own (human-head.js, `foot`): the foot of the neck, the
    // collar bones, the pit between them, all one skin with the face. Here the cloth lies on the same forms (the sweep up from each shoulder to the
    // neck, the collar bones under it) and ends in an edge with an outline of its own, as a belt has, so it comes out as one clean line. Inside
    // that line the trunk dips away under the head's skin, within a few millimetres. The dip keeps the cloth's colour: what little shows of it
    // is its side, which reads as the thickness of the hem (painted as skin it was a pale rim along the neckline). The head's skin lies a little
    // lower just there, or it would cover the points slid onto the line from inside it, which lie in the dip, and the edge had notches.
    // It dips: it is not cut away. The opening is an egg-shaped space, and a hollow that shape left a sliver of cloth at the nape, where the
    // egg's wall runs nearly along the back, and a knife's edge everywhere else: both thinner than the sculpting's grid, and they came out as
    // teeth. (The skin of the opening was the trunk's once, all of it: where the head's neck stood in it the two met in a line that ran in
    // scallops round the neck's cords, with the light falling differently on either side.)
    const foot = new Loft(neckRows(nk).slice(0, 3)), bone = { taper: [[.017, 1.4795, .0445], [.064, 1.487, .037]], r: [.0075, .006], mirror: true, slot: 'top', part: 'torso', blend: .014 }, boneD = ready([bone])[0].d;
    const body = (x, y, z) => smin(smin(torso.d(x, y, z), foot.d(x, y, z), .028), boneD(x, y, z), .014), m = (x, y, z) => abs(neckOpening(x, y, z) - .0065) - .0065;
    S.push({ loft: foot, slot: 'top', part: 'torso', blend: .028 }, bone);
    S.push({ field: (x, y, z) => { const e = neckOpening(x, y, z); return e >= 0 ? 1 : -body(x, y, z) - .012 * ss(0, .01, -e); }, lo: [-.1, 1.45, -.105], hi: [.1, 1.64, .1], cut: true, blend: 0 });   // (deeper than the pit of the throat)
    S.push(on(T, { field: (x, y, z) => soft(body(x, y, z) - .0012, m(x, y, z), .002), m, out: .0012, lo: [-.11, 1.45, -.11], hi: [.11, 1.56, .09], slot: 'top', part: 'torso', blend: .002,
      stitch: true, along: (x, y, z) => (Math.atan2(x, z + .02) + PI) / (2 * PI) * .44, loop: .44 }));   // (a row of stitching round the hem)
  }
  if (top.buttons && kind !== 'smock') {
    S.push(on(T, { patch: torso, at: [0, 1.285], size: [.038, .4], round: .004, out: .003, slot: 'top', part: 'torso', stitch: true }));
    for (const y of [1.125, 1.205, 1.285, 1.365, 1.445]) stud(X, torso.at(0, y, .003), [0, 0, 1], .0085, .004, 'button', { part: 'torso' });
  }
  if (top.pockets >= 2) for (const s of [1, -1]) {
    S.push(on(T, { patch: torso, at: [s * .46, 1.3], size: [.094, .104], round: .014, out: .0038, slot: 'top', part: 'torso', stitch: true }), on(T, { patch: torso, at: [s * .46, 1.3], size: [.02, .1], round: .003, out: .0065, slot: 'top', part: 'torso' }),
      on(T, { patch: torso, at: [s * .46, 1.35], size: [.1, .042], round: .012, out: .0072, slot: 'top', part: 'torso', stitch: true }));
    if (top.buttons) stud(X, torso.at(s * .46, 1.343, .0072), [sin(s * .46), 0, cos(s * .46)], .007, .0035, 'button', { part: 'torso' });
  }
  if (top.straps) for (const s of [1, -1]) S.push({ box: [.085, .007, .044], round: .003, at: [s * .127, 1.495, -.012], rot: [0, 0, -s * .52], slot: top.strapColour ? 'trim' : 'top', part: 'torso', blend: .002 }); if (top.straps && top.buttons) for (const s of [1, -1]) stud(X, [s * .098, 1.5135, -.012], [s * .5, .87, 0], .0065, .003, 'button', { part: 'torso' });
  // ---- belt, straps and pouches
  if (belt) {
    S.push(on(T, { band: torso, y: [1.03, 1.084], out: .0068, slot: 'belt', part: 'torso', edge: .003, stitch: true }));
    S.push({ box: [.054, .046, .012], round: .004, at: torso.at(0, 1.057, .009), slot: 'buckle', part: 'torso', blend: .001 });
  }
  if (web) {
    // a strap over a shoulder: the cloth grown a little and cut to a strip between two planes, so it lies on the body all the way over (a straight bar stood off it at both ends)
    // (with an outline of its own, as a belt has, so its edges come out straight and its colour stops dead at them)
    const strip = (n, off, more, both = true) => {
      const planes = [[n, off - .015], [n.map(v => -v), -off - .015], ...more], m = (x, y, z) => { let v = -1; for (const [[a, b, c], o] of planes) v = Math.max(v, o - (a * x + b * y + c * z)); return v; };
      return on(T, { field: (x, y, z) => soft(torso.d(x, y, z) - .0084, m(x, y, z) + .0015, .005), m, out: .0084, stitch: true, along: (x, y, z) => z >= -.012 ? y : 3 - y, lo: [both ? 0 : -.2, 1.04, -.17], hi: [both ? .17 : .2, 1.57, .16], slot: 'strap', part: 'torso', mirror: both, blend: .003 });
    };
    if (web.y) {
      S.push(strip([-.9921, .1252, 0], .08885, [[[0, 0, 1], -.012], [[0, 1, 0], 1.06]]));   // up the front from the belt and onto the shoulder
      S.push(strip([-.8962, .4437, 0], .5768, [[[0, 0, -1], .012], [[1, 0, 0], 0]]));       // down the back to the middle
      S.push(on(T, { patch: torso, at: [PI, 1.18], size: [.03, .2], round: .004, out: .0088, slot: 'strap', part: 'torso' }), { torus: [.014, .0045], at: torso.at(PI, 1.275, .006), rot: [PI / 2, 0, 0], slot: 'buckle', part: 'torso', blend: .001 });
    }
    // a cross strap: from the belt at the left hip up over the right shoulder and down the back to the belt again, all in one plane
    // (two patches turned on the slant had edges like a saw's: their outline ran across the grid, and down a wall too steep to slide points along)
    if (web.cross) S.push(strip([.878, .479, 0], .6307, [[[0, 1, 0], 1.058]], false));
    const big = web.kind === 'big';
    for (let i = 0; i < (web.pouches || 0); i++) for (const s of [1, -1]) {
      const th = s * (big ? .5 : .3 + i * .31), w = big ? .09 : .041, h = big ? .15 : .085, dp = big ? .06 : .03, p = torso.at(th, big ? 1.0 : 1.035, dp / 2 + .004);
      S.push({ box: [w, h, dp], round: .009, at: p, rot: [.06, th, 0], slot: 'pouch', part: 'gear', bone: 'hips', blend: .003 }, { box: [w * 1.04, h * .36, dp * 1.06], round: .008, at: [p[0], p[1] + h * .32, p[2]], rot: [.06, th, 0], slot: 'pouch', part: 'gear', bone: 'hips', blend: .002 });
      if (big) break;
    }
  }
  const ex = a.extras, sk = skirtL || seat;
  // what hangs from the belt goes with a bone of its own, so it can swing (S.hang: where each hangs from, which way is out from the body there, and how loosely: see follow.js)
  const hang = S.hang = {}, hung = (name, th, at, o) => { hang[name] = { at, away: [sin(th), 0, cos(th)], ...o }; return name; };
  // (a tunic's skirt: what of it does not follow the thighs hangs from the belt and swings on a moment as the body starts, stops and turns, round it)
  if (skirtL && !coatOf(a)) hang.hem = { at: [0, 1.0, 0], swing: .014, bounce: .0004, stiff: 70, damp: 7, most: .1 };
  // (a jacket's hem and a loose top's, below the waist: its two fronts and its back each hang from a bone of their own (COAT), swinging out as
  // the body starts, stops and turns, lifting and dropping a little with each step, and the back flaring out in a quick turn. Not into the body)
  if (coatOf(a)) {
    // A ribbed sweatshirt holds against the hips, unlike an open jacket.
    const spring = hood && !a.jacket ? { swing: .016, bounce: .0007, stiff: 85, damp: 10, most: .09 }
      : { swing: .055, bounce: .0022, stiff: 52, damp: 5.2, most: .32 };
    for (const [name, at, th] of COAT) hang[name] = { at, away: [sin(th), 0, cos(th)], ...spring, down: .45, arm: [0, -.1, 0] };
  }
  if (ex.bag) { const th = -(PI - .8), p = sk.at(th, .93, .036), b = hung('bag', th, [p[0] * .9, p[1] + .1, p[2] * .9], { swing: .03, bounce: .0008, stiff: 110, damp: 9, most: .14 }); S.push({ box: [.2, .2, .075], round: .028, at: p, rot: [0, th, 0], slot: 'kit', part: 'gear', bone: b, lumpy: [.04, .004], blend: .006 }, { box: [.205, .085, .08], round: .025, at: [p[0], p[1] + .062, p[2]], rot: [0, th, 0], slot: 'kit', part: 'gear', bone: b, blend: .003 }); }
  if (ex.canteen) { const th = PI - .75, p = sk.at(th, .95, .032), b = hung('flask', th, [p[0] * .92, p[1] + .1, p[2] * .92], { swing: .036, bounce: .0006, stiff: 120, damp: 9, most: .16 }); S.push({ ball: [.056, .078, .037], at: p, rot: [0, th, 0], slot: 'flask', part: 'gear', bone: b, blend: .004 }, { rod: [[p[0], p[1] + .07, p[2]], [p[0], p[1] + .098, p[2]]], r: .017, round: .004, slot: 'steel', part: 'gear', bone: b, blend: .002 }); }
  if (ex.holster) { const th = ex.holster === 'left' ? .95 : -.95, p = sk.at(th, .985, .022), b = hung('holster', th, [p[0] * .94, p[1] + .07, p[2] * .94], { swing: .012, stiff: 160, damp: 12, most: .06 }); S.push({ box: [.075, .14, .04], round: .014, at: p, rot: [.1, th, .1], slot: 'holster', part: 'gear', bone: b, blend: .004 }, { box: [.078, .05, .044], round: .012, at: [p[0], p[1] + .05, p[2]], rot: [.1, th, .1], slot: 'holster', part: 'gear', bone: b, blend: .002 }); }
  // what stands over the trunk and shades it: the neck and head
  S.push({ loft: [[1.5, .0605 * nk, .0595, -.018], [1.555, .0565 * nk, .056, -.02], [1.6, .0535 * nk, .052, -.022], [1.64, .051 * nk, .051, -.03]], ghost: true }, { ball: [.0755, .09, .1], at: Hd(0, .026, -.006), ghost: true });
  // ---- seams and stitching: lines for field.js mesh(), drawn by a picture made in human-paint.js (the outlines of the pockets, bands and
  // straps marked `stitch` above have rows of their own). Where the front of the top is sewn to its back: down each side, and over the top
  // of each shoulder to the collar, where it meets the seam round the top of the sleeve (the arms' own seams are in sleeves())
  const L = S.lines = [{ m: (x, y, z) => arms.onArm(x, y, z) ? 1e3 : z - torso.sec(y)[2] + .012, along: (x, y, z) => y - x, kind: 0, slots: ['top'], lo: [.03, .6, -.25], hi: [.36, 1.62, .25], mirror: true }];
  if (!skirted || loose) {
    // trousers: down the outside of each leg and the inside, and between the legs from the waistband in front round to the one behind;
    // the fly, a row of stitching down from the waistband that curves in to that seam
    const mid = y => leg.sec(Math.min(y, .84))[2];
    L.push({ m: (x, y, z) => z - mid(y), along: (x, y, z) => y, kind: 0, slots: ['legs'], lo: [.015, .08, -.2], hi: [.3, 1.0, .2], mirror: true },
      { m: (x, y, z) => x, along: (x, y, z) => z >= 0 ? y : 1.6 - y, kind: 0, slots: ['legs'], lo: [-.02, .7, -.2], hi: [.02, 1.0, .2] },
      { m: (x, y, z) => x < -.001 ? 1e3 : (y >= .9 ? x : Math.hypot(x, y - .9)) - .032, along: (x, y, z) => y >= .9 ? y : .9 - .032 * Math.atan2(.9 - y, x), kind: 1, slots: ['legs'], lo: [0, .85, 0], hi: [.05, 1.0, .25] });
  }
  // boots: stitched round the foot a finger's width over the sole, and a seam up the back of a tall one
  L.push({ m: (x, y, z) => y - (trainer ? .039 : .027), along: (x, y, z) => (Math.atan2(x - .099, z - .056) + PI) / (2 * PI) * .64, loop: .64, kind: 1, slots: ['boots'], lo: [.04, 0, -.1], hi: [.16, trainer ? .057 : .045, .21], mirror: true });
  if (tall) L.push({ m: (x, y, z) => x - .098, along: (x, y, z) => y, kind: 0, slots: ['boots'], lo: [.05, .12, -.2], hi: [.15, topY - .02, -.03], mirror: true });
  L.push(...arms.lines); if (S.jacketLine) { L.push(S.jacketLine); delete S.jacketLine; }
  S.extra = X.I.length ? X : null;
  return S;
}
// The trunk's bones (for one build). The back bends at the waist and again under the ribs, the top of each shoulder rides its collar
// bone, a tunic's skirt half follows the thighs (and the rest of it swings from the belt: S.hang.hem), ankles and toes bend. Round each shoulder, elbow, hip and knee the skin goes with
// the joint in between (BETWEEN, which takes half the joint's turn), and from there hands over to the bones either side, so no
// place has more than half a joint's bend to bridge: a bent limb keeps its girth where skin shared between two bones pinched in.
//   - a shoulder: the top of its round stays with the trunk, the arm is the arm's from the armpit down, and the round between them
//     goes with the joint in between; the chest and the back beside the shoulder and the side under the armpit go with it too, the
//     less the further off they are: they are drawn after a raised arm, as they are on a body, and no line shows where trunk ends and arm begins;
//   - elbows, knees and the lap have creases (crook, ham, lap above): the shares ripple along them.
const cl01 = v => v < 0 ? 0 : v > 1 ? 1 : v, _al = [0, 0];
// What hangs loose below the waist and swings (a jacket's hem, a loose top's): a bone for each front and one for the back, under the
// hips, where the cloth starts to hang free (name, where, which way is out from the body there). coatOf(a): does this trunk have them
export const COAT = [['coatL', [.09, 1.08, .07], .55], ['coatR', [-.09, 1.08, .07], -.55], ['coatB', [0, 1.08, -.1], PI]];
const coatOf = a => !!(a.jacket || LOOSE[a.top.kind]);
// (how much of a point below the waist goes with them: none at the waist, most of it at a jacket's hem; on which of the three: each front
// by its side, blended across the middle so a loose top's front does not tear there, and the back)
const COAT_W = [0, 0, 0];
const coatW = (x, y, z) => {
  const c = .9 * ss(1.07, .91, y); if (!(c > 0)) return 0;
  const front = ss(-.07, .03, z), left = ss(-.03, .03, x);
  COAT_W[0] = c * front * left; COAT_W[1] = c * front * (1 - left); COAT_W[2] = c * (1 - front); return c;
};
const trunkBones = a => {
  const b = a.build, dx = .176 * (b.shoulders - 1), jx = AT.armL[0] + dx, jy = AT.armL[1], jz = AT.armL[2], cx = .2 + dx, sp = armSpace(dx), e = a.jacket ? jacketEase(a) : easeOf(a.top.kind);
  // the shoulder itself, to measure from: its cap, and the sleeve down to the armpit
  const M = ready([{ loft: sleeveRows(b.limbs, e, b.muscle).map(r => { r = r.slice(); r[4] += dx; return r; }), space: sp }, { ...capOf(b.limbs, e, b.muscle), at: [.187 + dx, 1.403, -.013], space: sp }]);
  // how much of the arm a place round the shoulder is: 0 the trunk's .. .5 the shoulder's own .. 1 the arm's (ax: |x|; own: on the arm itself)
  const armness = (ax, y, z, own) => {
    // (it goes by which way a place lies from the joint, not by how far down the arm: round the joint itself a turn of the arm only slides the
    // skin over the ball of the shoulder, whichever bone it goes with; a hand's width further out the same share would stretch it a hand's width)
    const [lx, ly] = armLocal(ax, y, dx, _al), t = jy - ly, u = ss(-.3, .6, t / (Math.hypot(lx - jx, t, z - jz) || 1e-9));
    if (own || u <= 0) return u;
    return u * ss(.06, 0, Math.max(0, Math.min(Math.max(M[0].d0(ax, y, z), 1.345 - ly), M[1].d0(ax, y, z))));
  };
  // (the front of the rib cage and of the belly have bones of their own, which breathe: human-life.js)
  const torso = (ax, y, z, sd, k, out) => {
    const w = ss(1.04, 1.17, y), u = ss(1.19, 1.35, y), c = ss(.05, .17, ax) * ss(1.33, 1.45, y);
    const ch = .8 * ss(1.17, 1.25, y) * ss(1.44, 1.34, y) * ss(-.02, .07, z) * ss(.17, .08, ax), be = .8 * ss(.96, 1.03, y) * ss(1.21, 1.13, y) * ss(-.01, .08, z) * ss(.16, .06, ax), r = Math.max(0, 1 - ch - be);
    out.push(['hips', (1 - w) * k * r], ['waist', w * (1 - u) * k * r], ['spine', u * (1 - c) * k * r], ['collar' + sd, u * c * k * r], ['chest', ch * k], ['belly', be * k]);
  };
  return (x, y, z, s) => {
    if (s.bone) return [[s.bone, 1]];
    const sd = x >= 0 ? 'L' : 'R', part = s.part, ax = abs(x), out = [];
    if (part === 'torso' || part === 'arm') {
      let up = 1;   // (the share that is not the forearm's or the elbow's)
      if (part === 'arm') {
        // down the forearm the cloth and skin turn with the hand a little more at every step (twist), as a forearm does
        const [lx, ly] = armLocal(ax, y, dx, _al), ue = cl01(.5 + (ly - 1.165) / .15 + RIPPLE * crook(lx, ly, z, cx) * Math.max(-1, Math.min(1, (ly - 1.165) / .02))), lo = 1 - ss(0, .5, ue), tw = ss(1.09, .93, ly);
        up = ss(.5, 1, ue); out.push(['fore' + sd, lo * (1 - tw)], ['twist' + sd, lo * tw], ['elbow' + sd, 1 - lo - up]);
        if (up <= 0) return out;
      }
      const u = armness(ax, y, z, part === 'arm'), tr = 1 - ss(0, .5, u), ar = ss(.5, 1, u);
      // (below the waist, under or in a jacket: the cloth hangs, on the coat's bones as far as it is from the waist)
      const cw = part === 'torso' && a.jacket && y < 1.07 ? coatW(x, y, z) : 0;
      if (tr > 0) torso(ax, y, z, sd, tr * up * (1 - cw), out);
      if (cw > 0) out.push(['coatL', COAT_W[0] * tr], ['coatR', COAT_W[1] * tr], ['coatB', COAT_W[2] * tr]);
      // (the front of the upper arm, between the shoulder's cap and the crook of the elbow: the biceps, which bulge as the elbow bends)
      let bi = 0; if (part === 'arm' && ar > 0) { const [, ly] = armLocal(ax, y, dx, _al); bi = .85 * ss(1.19, 1.25, ly) * ss(1.38, 1.31, ly) * ss(-.008, .022, z); }
      out.push(['shoulder' + sd, (1 - tr - ar) * up], ['arm' + sd, ar * up * (1 - bi)], ['bicep' + sd, ar * up * bi]);
      return out;
    }
    if (part === 'skirt') {
      const k = ss(1.03, .82, y) * .62, l = ss(-.05, .05, x);
      // (a loose top's: what does not follow the thighs hangs on the coat's bones, as a jacket over it does, so the two swing together)
      if (coatOf(a)) { const c = coatW(x, y, z); return [['hips', (1 - k) * (1 - c)], ['coatL', (1 - k) * COAT_W[0]], ['coatR', (1 - k) * COAT_W[1]], ['coatB', (1 - k) * COAT_W[2]], ['legL', k * l], ['legR', k * (1 - l)]]; }
      const m = ss(1.0, .8, y) * .8; return [['hips', (1 - k) * (1 - m)], ['hem', (1 - k) * m], ['legL', k * l], ['legR', k * (1 - l)]];
    }
    // (a hoodie's hood, lying down the back: its lower part lifts off the back and drops with each step, on a bone of its own: hoodOf)
    if (part === 'hood') { const h = .9 * ss(1.46, 1.32, y), o2 = []; torso(ax, y, z, sd, 1 - h, o2); o2.push(['hood', h]); return o2; }
    if (part === 'leg' || part === 'hips' || part === 'boot') {
      const f = part === 'boot' ? 1 - ss(.07, .15, y) : 0, uk = cl01(.5 + (y - .52) / .19 + RIPPLE * ham(ax, y, z) * Math.max(-1, Math.min(1, (y - .52) / .02))), sh = 1 - ss(0, .5, uk), th = ss(.5, 1, uk);
      out.push(['foot' + sd, f], ['shin' + sd, (1 - f) * sh], ['knee' + sd, (1 - f) * (1 - sh - th)]);
      if (th > 0) {
        // (the seat and the top of a thigh go with the leg by the same measure, whichever shape a place is on; between the legs in front it
        // all stays with the hips. Behind, down the middle of the seat, it goes with both legs, half and half at the seam: left with the
        // hips there, it stayed put as the legs came up to sit, the seat of the trousers a tongue under the hem of a top that went with them)
        const bk = ss(-.02, -.07, z) * ss(.76, .84, y), in0 = ss(.015, .07, ax), in1 = in0 + (1 - in0) * bk;
        const uh = cl01((.99 - y) / .2 + RIPPLE * lap(ax, y, z) * Math.max(-1, Math.min(1, (.955 - y) / .02))) * (in1 + (1 - in1) * ss(.82, .76, y)), hp = 1 - ss(0, .5, uh), lg = ss(.5, 1, uh), o = bk * .5 * (1 - ss(0, .05, ax));
        out.push(['hips', th * hp], ['hip' + sd, th * (1 - hp - lg)], ['leg' + sd, th * lg * (1 - o)], ['leg' + (sd === 'L' ? 'R' : 'L'), th * lg * o]);
      }
      return out;
    }
    if (part === 'foot') { const t = ss(.105, .135, z); return [['foot' + sd, 1 - t], ['toe' + sd, t]]; }
    return [['hips', 1]];
  };
};
// where a trunk's creases lie (for the sculptor to keep enough points along them: see finish())
const trunkCreases = a => { const dx = .176 * (a.build.shoulders - 1), cx = .2 + dx; return (x, y, z, s) => {
  const part = s.part, ax = abs(x);
  if (part === 'arm') { const [lx, ly] = armLocal(ax, y, dx, _al); return crook(lx, ly, z, cx); }
  return part === 'leg' || part === 'hips' ? ham(ax, y, z) + lap(ax, y, z) : 0;
}; };

// ---- what is worn round the neck
// a collar's slices, from inside the shoulders to its rim: round the neck's own (human-body.js; nk: how thick the neck is). Its foot turns in to the
// neck, as a collar does along the seam it hangs from: one that stood straight down into the shoulders came out of the back again a hand lower
const collarRows = nk => [[1.47, .0637 * nk - .004, .0573, -.018], [1.498, .0607 * nk + .003, .0627, -.018], [1.52, .0595 * nk + .012, .071, -.018], [1.556, .0565 * nk + .0102, .0662, -.02], [1.592, .054 * nk + .01, .063, -.0215]];
const RIM = [[0, -1, -.2326], -1.5686, .003];   // a collar stands higher at the back of the neck than at the throat
// a turn of a scarf: a band of cloth in a ring round the neck (n: which way the ring faces; t, h: half as thick and half as tall as it lies; as wide
// as the neck, which is narrower than it is deep in a slight person), with creases that run along it
const turnOf = (c, n, R, t, h, nk, seed) => {
  const l = Math.hypot(...n), nx = n[0] / l, ny = n[1] / l, nz = n[2] / l, sx = (.0565 * nk + .006) / .0635;
  return (x, y, z) => {
    const px = x - c[0], py = y - c[1], pz = z - c[2], u = px * nx + py * ny + pz * nz, q = Math.hypot((px - u * nx) / sx, py - u * ny, pz - u * nz) - R;
    return (Math.hypot(q / t, u / h) - 1 - .11 * sin(3 * Math.atan2(u / h, q / t) + seed + 5 * lumps(x * 14, y * 14 + seed, z * 14))) * t;
  };
};
/**
 * What is worn round the neck: a collar, the tabs on it, a scarf wound inside it. A piece of its own, sculpted twice as finely as the trunk
 * it stands on: a collar's rim, the notch at its throat and a scarf's turns are smaller than the trunk's grid, and came out ragged in it.
 * It goes down into the shoulders and moves with them (the trunk's bones), so the line where the two meet stays closed however the back bends.
 */
// A hoodie's hood, down: a roll of cloth round the back and sides of the neck where it is sewn on, the hood itself lying folded flat on the
// upper back, a crease down its middle, and two drawstrings hanging from the neckline down the chest (their ends knotted). S: the collar's
// shapes; X: its hard parts; e: how far the hoodie stands off the body; over: what it lies on (a jacket's trunk, which it lies over)
function hoodOf(S, X, nk, e, over = 0, torso = null) {
  const rimY = 1.5, R = .062 * nk + .016 + over, roll0 = (x, y, z) => { const th = Math.atan2(x, z + .02), lift = .022 * ss(-.2, -.9, cos(th)) - .006 * ss(.3, .9, cos(th)); return Math.hypot(Math.hypot(x / (R + .002), (z + .02) / (R + .006)) * R - R, (y - rimY - lift) * 1.15) - .0125; };
  const roll = (x, y, z) => smax(roll0(x, y, z), z > .015 ? .032 - abs(x) : -1, .004);   // (open at the throat, where the hood's two sides meet the neckline)
  S.push({ field: roll, lo: [-.13, 1.44, -.14], hi: [.13, 1.57, .1], slot: 'top', part: 'torso', lumpy: [.02, .0012], blend: .006 });
  // the hood: a flap a little proud of the back, its outline (m) round from one side of the neck to the other, down to the shoulder blades;
  // thicker where its folded cloth bunches by the neck, a crease down the middle where it was folded flat
  const m = (x, y, z) => Math.max((Math.hypot(x / .125, (y - 1.43) / .11) - 1) * .1, z + .03), thick = y => .006 + .01 * ss(1.33, 1.47, y);
  const back = (x, y, z) => smax(torso.d(x, y, z) - thick(y), m(x, y, z), .003);
  S.push({ field: back, m, out: .01, lo: [-.15, 1.29, -.22], hi: [.15, 1.56, -.02], slot: 'top', part: 'hood', lumpy: [.05, .002], folds: (x, y, z) => -.004 * bump(x, 0, .012) * ss(1.33, 1.38, y) + .0025 * sin(x * 40 + 2 * lumps(x * 9, y * 9, z * 9)) * ss(1.5, 1.44, y), foldMax: .007, blend: .006, stitch: true, along: (x, y, z) => (Math.atan2(x, y - 1.43) + PI) / (2 * PI) * .75, loop: .75 });
  // the drawstrings: from either side of the throat, down over the chest (each a little apart from the other, one a little longer)
  for (const s of [1, -1]) {
    const x0 = s * .032, ch = .136 + e * .5 + over, pts = [[x0, 1.488, .066 + over], [x0 * 1.06, 1.44, .104 + over], [x0 * 1.1, 1.39, ch - .008], [x0 * 1.12, s > 0 ? 1.33 : 1.345, ch - .002]];
    // (each on a bone of its own from where it comes out of the neckline, so it swings as the body moves: S.hang)
    const cb = { part: 'torso', bone: s > 0 ? 'cordL' : 'cordR' };
    for (let i = 0; i + 1 < pts.length; i++) bar(X, pts[i], pts[i + 1], .0034, 'cord', cb);
    const end = pts[pts.length - 1]; bar(X, [end[0], end[1] + .002, end[2]], [end[0], end[1] - .02, end[2] + .001], .0042, 'cord', cb);
    S.hang[cb.bone] = { at: pts[0], parent: 'spine', away: [0, 0, 1], swing: .09, bounce: 0, stiff: 26, damp: 2.6, most: .55, down: .8, arm: [0, -.08, .03] };
  }
  S.hang.hood = { at: [0, 1.47, -.1], parent: 'spine', away: [0, 0, -1], swing: .03, bounce: .0025, stiff: 70, damp: 5.5, most: .18, down: .35, arm: [0, -.07, -.02] };
}
// A jacket's collar (JACKETS collar): 'point' a shirt's collar, bigger, standing at the back of the neck and folded down over the jacket's
// shoulders, its points on the chest either side of the open front; 'band' a band lying round the foot of the neck; 'rib' a knitted one; 'lapel' a collar that turns into
// the lapels down the open front (the lapels are the trunk's). ej: how far the jacket stands off the body
function jacketCollar(S, kind, nk, ej, Jt, hooded = false) {
  const g = ej * .55, R0 = .062 * nk + .006;
  if (kind === 'point' || kind === 'lapel') {
    // a fold-down collar: a band lying on the jacket's shoulders round the foot of the neck, a little proud of them, standing up a little behind
    // the neck where it turns over, and coming down in two points onto the chest either side of the open front. Its outline is its own (m):
    // within a band round the neck, wider in front where the points are, open in front from the throat
    const r = (x, z) => Math.hypot(x, (z + .018) * .95), W = (x, z) => { const c = (z + .018) / (r(x, z) || 1e-9); return .036 + .03 * ss(.3, .9, c); };
    const m = (x, y, z) => Math.max(abs(r(x, z) - R0 - W(x, z) / 2) - W(x, z) / 2, (z > .02 ? .026 + .5 * Math.max(0, 1.5 - y) - abs(x) : -1), y - 1.545 - .03 * ss(0, -.1, z));
    const out = .0055, d = (x, y, z) => smax(Jt.d(x, y, z) - out - .012 * ss(R0 + .012, R0, r(x, z)), m(x, y, z), .002);
    S.push({ field: d, m, out, lo: [-.17, 1.36, -.15], hi: [.17, 1.6, .16], slot: 'jacket', part: 'torso', lumpy: [.03, .001], blend: 0, stitch: true, along: (x, y, z) => (Math.atan2(x, z + .018) + PI) / (2 * PI) * .5, loop: .5 });
    return;
  }
  // a low band: a leather jacket's, a bomber's knitted ring. A ring lying on the jacket round the foot of the neck, standing a little up it
  // behind, open in front between the two fronts (its outline is its own, m). Stood off the neck as a wall of its own, it had been a thin
  // sliver from in front and a dish from behind
  const r = (x, z) => Math.hypot(x, (z + .018) * .95), W = kind === 'rib' ? .03 : .026;
  // (over a hoodie only its front half: behind, the hood's roll lies over it, and what stood out between the roll and the neck was a ragged edge)
  const m = (x, y, z) => Math.max(abs(r(x, z) - R0 - W / 2) - W / 2, z > .0 ? .05 + .4 * Math.max(0, 1.5 - y) - abs(x) : -1, y - 1.53 - .02 * ss(0, -.1, z), hooded ? .015 - z : -1);
  const out = kind === 'rib' ? .006 : .0045, d = (x, y, z) => smax(Jt.d(x, y, z) - out - .008 * ss(R0 + .01, R0, r(x, z)), m(x, y, z), .002);
  S.push({ field: d, m, out, lo: [-.16, 1.36, -.15], hi: [.16, 1.6, .16], slot: 'jacket', part: 'torso', lumpy: kind === 'rib' ? null : [.03, .0008], blend: 0, stitch: kind !== 'rib', along: (x, y, z) => (Math.atan2(x, z + .018) + PI) / (2 * PI) * .5, loop: .5 });
}
function collar(a) {
  const { build: b, top } = a, nk = b.neck ?? 1, S = [], X = studs(), hoodie = top.kind === 'hoodie', jk = a.jacket ? JACKETS[a.jacket.kind] : null, ej = jk ? jacketEase(a) : 0;
  const torso = jk ? torsoOf(b, 'jacket', { e: ej, h: jk.h + .5 * easeOf(top.kind) }) : torsoOf(b, top.kind), neck = neckRows(nk), low = top.collar === false;
  S.hang = {};
  if (hoodie) hoodOf(S, X, nk, easeOf('hoodie'), jk ? ej * .55 : 0, torso);
  if (jk) jacketCollar(S, jk.collar, nk, ej, torso, hoodie);
  if (hoodie || jk) S.push({ loft: neck.map(([y, w, d, c]) => [y, w + .0035, d + .0035, c]), cut: true, blend: .002 });   // (room for the neck)
  // a scarf: wound twice round the neck, the turns crossing at the throat. Inside a collar it stands a finger over the rim, sloping as the rim
  // does, and comes out of it within the rim's own thickness (lapped over the collar's outside, the line between the two wandered); without
  // one it lies on the shoulders
  const y = low ? 1.54 : 1.5685, R = low ? .066 : .056, t = low ? .0125 : .0075, h = low ? .017 : .018, tip = low ? .1 : .2326;
  const turns = a.scarf ? [turnOf([0, y, -.018], [.1, 1, tip], R, t, h, nk, 1.3), turnOf([0, y + .005, -.018], [-.09, 1, tip - .05], R - .002, t, h * .9, nk, 4.1)] : [];
  if (!low) {
    const col = new Loft(collarRows(nk)), C = { loft: col, clip: RIM, slot: top.collar ? 'trim' : 'top', part: 'torso', blend: 0 }, gap = .0035;
    // (the line between the collar and a scarf is an outline of the collar's: where the surface stops being the one and becomes the other)
    if (a.scarf) { const cd = ready([C])[0].d; S.push({ field: cd, m: (x, y, z) => cd(x, y, z) - Math.min(turns[0](x, y, z), turns[1](x, y, z)), out: .001, lo: col.lo, hi: col.hi, slot: C.slot, part: 'torso', blend: 0 }); }
    else S.push(C);
    if (top.tabs) for (const s of [1, -1]) S.push({ patch: col, at: [s * .5, 1.532], size: [.038, .02], round: .004, out: .002, slot: 'tab', part: 'torso', stitch: true });
    // a row of stitching round it, a little under its rim
    S.lines = [{ m: (x, y, z) => (y + .2326 * z - 1.5686) / 1.027 + .005, along: (x, y, z) => (Math.atan2(x, z + .018) + PI) / (2 * PI) * .41, loop: .41, kind: 1, slots: [C.slot], lo: [-.12, 1.5, -.12], hi: [.12, 1.62, .12] }];
    S.push({ loft: neck.map(([y, w, d, c]) => [y, w + gap, d + gap, c]), cut: true, blend: .002 });   // room for the neck
    // open at the throat: a notch in the rim where its two ends meet, and the line of the join below it (closed up to the rim over a scarf)
    const vy = a.scarf ? 1.6 : 1.541;
    S.push({ field: (x, y, z) => Math.max(y < vy ? abs(x) - .0022 - col.d(x, y, z) : abs(x) - .0012 - .42 * (y - vy), .03 - z), lo: [-.02, 1.47, .03], hi: [.02, 1.6, .1], cut: true, blend: .0015 });
  }
  for (const f of turns) S.push({ field: f, lo: [-.1, 1.5, -.12], hi: [.1, 1.63, .08], slot: 'scarf', part: 'torso', lumpy: [.011, .001], blend: .003 });
  S.push({ field: (x, y, z) => torso.d(x, y, z) + .008, lo: [-.13, 1.43, -.14], hi: [.13, 1.57, .12], cut: true, blend: .002 });   // (no deeper into the shoulders than it needs to be)
  // what stands by it and shades it: the shoulders, the neck, the head
  S.push({ loft: torso, ghost: true }, { loft: neck, ghost: true }, { ball: [.0755, .09, .1], at: Hd(0, .026, -.006), ghost: true });
  S.extra = X.I.length ? X : null;
  return S;
}

// ---- hands: every finger in three joints, the thumb in two
export const FINGERS = ['index', 'middle', 'ring', 'little'];
/**
 * Where a left hand's joints are, hanging straight down: { index, middle, ring, little: [knuckle, joint, joint, tip],
 * thumb: [root, joint, tip] } (each [x, y, z]), bend: how far each finger joint is sculpted bent already
 * (radians: knuckle, then the two joints), and the way the thumb closes (turn: an axis). a: { limbs, grip }.
 */
export function handPlan(a) {
  const [wx, wy, wz] = AT.handL, k = a.limbs * .97 + .03, grip = a.grip ? 1 : 0, P = { k, grip, bend: [.18 + grip * .75, .32 + grip * .75, .42 + grip * .55] };
  const fz = [.03, .0105, -.009, -.0275], fl = [.95, 1.02, .95, .77], fy = [-.1, -.104, -.101, -.094], L = [.04, .026, .021];
  FINGERS.forEach((name, i) => {
    let px = wx - .003, py = wy + fy[i] * k, an = P.bend[0]; const pz = wz + .003 + fz[i] * k, J = [[px, py, pz]];
    for (let j = 0; j < 3; j++) { const l = L[j] * fl[i] * k; px -= sin(an) * l; py -= cos(an) * l; J.push([px, py, pz]); if (j < 2) an += P.bend[j + 1]; }
    P[name] = J;
  });
  // the thumb: out from the heel of the hand, forward and across the palm. Closed (grip), it lies clear of the index finger by more than the
  // mesh's cell and blend (about 7 mm): touching, the two would be sculpted as one skin, which draws out into a thread once they move apart
  const t0 = [wx - .008, wy - .036 * k, wz + (.034 + grip * .006) * k], dx = -.3 - grip * .5, dy = -.72, dz = .62 - grip * .3, l = Math.hypot(dx, dy, dz), m = [t0[0] + dx / l * .036 * k, t0[1] + dy / l * .036 * k, t0[2] + dz / l * .036 * k], e = [m[0] + (dx - .25) / l * .03 * k, m[1] + (dy - .1) / l * .03 * k, m[2] + (dz - .3) / l * .03 * k];
  P.thumb = [t0, m, e];
  // it closes over the fingers: turned from the way it points towards a line across the palm
  const c = [-.78, -.6, -.18], ax = [dy * c[2] - dz * c[1], dz * c[0] - dx * c[2], dx * c[1] - dy * c[0]], al = Math.hypot(...ax); P.turn = ax.map(v => v / al);
  return P;
}
/** The finger bones of a left hand: [[name, parent, [x, y, z]]...], hanging straight down as AT is (index1L at the knuckle .. index3L, thumb1L, thumb2L). */
export function fingerBones(a) { const P = handPlan(a), out = []; for (const f of [...FINGERS, 'thumb']) for (let j = 0; j < P[f].length - 1; j++) out.push([f + (j + 1) + 'L', j ? f + j + 'L' : 'handL', P[f][j]]); return out; }
/** The left hand, fingers a little curled (grip: closed round a rifle's stock). */
function hand(a) {
  const S = [], [wx, wy, wz] = AT.handL, P = handPlan(a), k = P.k, sl = a.gloves ? 'glove' : 'skin';
  S.push({ taper: [[wx, wy + .03, wz], [wx, wy - .012, wz]], r: [.027 * k, .029 * k], slot: sl, blend: 0 });
  S.push({ box: [.027 * k, .092 * k, .08 * k], round: .0115, at: [wx - .002, wy - .058 * k, wz + .003], rot: [0, 0, -.06], slot: sl, blend: .012 });
  S.push({ ball: [.013, .03, .022], at: [wx - .012, wy - .045 * k, wz + .03], slot: sl, blend: .012 });   // the ball of the thumb
  const R = [.0092, .0082, .0074, .0066];
  for (const f of FINGERS) {
    const J = P[f];
    S.push({ ball: .0102 * k, at: [J[0][0] + .0035, J[0][1] + .004, J[0][2]], slot: sl, blend: .008 });   // knuckle
    for (let j = 0; j < 3; j++) S.push({ taper: [J[j], J[j + 1]], r: [R[j] * k, R[j + 1] * k], slot: sl, blend: .0035, fin: f, seg: j });
  }
  S.push({ taper: [P.thumb[0], P.thumb[1]], r: [.0118 * k, .0098 * k], slot: sl, blend: .008, fin: 'thumb', seg: 0 }, { taper: [P.thumb[1], P.thumb[2]], r: [.0098 * k, .0082 * k], slot: sl, blend: .004, fin: 'thumb', seg: 1 });
  S.push({ taper: [[wx, wy + .2, wz], [wx, wy + .012, wz]], r: [.045, .037], ghost: true });   // the cuff over the wrist
  return S;
}
// a hand's bones: each length of a finger on its own bone, shared half and half with the next one at the joint between them
function handBones(a) {
  const P = handPlan(a), H = .0065;
  return (x, y, z, s) => {
    const J = s && s.fin ? P[s.fin] : null; if (!J) return [['handL', 1]];
    const j = s.seg, A = J[j], B = J[j + 1], dx = B[0] - A[0], dy = B[1] - A[1], dz = B[2] - A[2], len = Math.hypot(dx, dy, dz), t = ((x - A[0]) * dx + (y - A[1]) * dy + (z - A[2]) * dz) / len;
    const last = j === J.length - 2, prev = 1 - ss(-H, H, t), next = last ? 0 : ss(len - H, len + H, t), name = q => q < 0 ? 'handL' : s.fin + (q + 1) + 'L';
    return [[name(j - 1), prev], [name(j), Math.max(0, 1 - prev - next)], [name(j + 1), next]];
  };
}

// the head's bones: the foot of the neck stays in the collar, the neck bends, and the head (the jaw and all above a line
// from under the chin up to the nape) sits on top of it. The skin round the foot of the neck (under a round-necked top) goes
// with the trunk, as the cloth beside it does (trunkBones): less with the neck the further out from it, and a little with each collar bone.
// Of what is the head's, the face gives shares to its own bones (human-head.js, faceShare: the lids, the brows, the jaw, the corners of the mouth).
// s: what a point rides ({ bone }: all of it with that one, as an eyeball with its eye; { like: [x, y, z, side] }: as that point of the skin does,
// as the inside of the mouth goes with the lips' edges); side: which lip's edge a point on the line between the lips is; lids(): how far each lid
// has to turn to close, measured on the mesh (lidPlan).
const headBonesOf = (f, lids) => function headBones(x, y, z, s, side = 0) {
  if (s.bone) return [[s.bone, 1]];
  if (s.like) [x, y, z, side] = s.like;
  const low = ss(1.56, 1.53, y), n = ss(1.5, 1.565, y) * (1 - low * ss(.066, .088, Math.hypot(x, z + .018))), top = 1.625 - .7 * Math.max(0, z + .01), h = ss(top - .055, top, y), c = low * ss(.05, .17, abs(x));
  const out = [['spine', (1 - n) * (1 - c)], [x >= 0 ? 'collarL' : 'collarR', (1 - n) * c], ['neck', n * (1 - h)]], hd = n * h; let rest = 1;
  if (hd > .002) for (const [b, w] of faceShare(x, y, z, f, side, lids())) { out.push([b, hd * w]); rest -= w; }
  out.push(['head', hd * Math.max(0, rest)]);
  return out;
};
// An eye (looking along +z): rings from the middle of the pupil out and round the back (the white goes well round: the eye turns), each
// [degrees from the way it looks, band]. The bands are its colours (human.js: 0 the pupil, 1 to 3 the iris from the pupil out, 4 the dark
// ring round it, 5 the white beside it, 6 the white, 7 the white far round), and they run into one another from ring to ring: no hard lines.
// The cornea: over the iris the ball stands a quarter of a millimetre proud (no more: the lids' edges pass a fifth of a millimetre over the
// ball), but its normals are a real cornea's, a cap a millimetre high and more sharply curved than the ball: the wet highlight on it is
// small and slides as the eye turns.
function eyeball(c, r, n = 24, iris = 1) {
  // (iris: the iris's size against the clean face's, which is a little bigger than life: a real eye's is about .86 of it, 12 mm across)
  const rings = [[0, 0], [11, 0], [14, 1], [20, 2], [27, 3], [32, 4], [35, 5], [40, 6], [62, 6], [98, 7], [128, 7]].map(([d, k]) => [d < 40 ? d * iris : d, k]), P = [], N = [], K = [], I = [], LIMB = 34 * iris * PI / 180;
  for (const [deg, k] of rings) for (let i = 0; i < n; i++) {
    const a = deg * PI / 180, t = i / n * PI * 2, u = Math.min(1, a / LIMB), up = (1 - u * u) ** 2, slope = -4 * u * (1 - u * u) / LIMB;   // the cap's height (0..1) and how fast it falls
    const ex = sin(a) * cos(t), ey = sin(a) * sin(t), ez = cos(a), tx = cos(a) * cos(t), ty = cos(a) * sin(t), tz = -sin(a), rr = r + .00025 * up, q = .0011 * slope / r;
    P.push(c[0] + ex * rr, c[1] + ey * rr, c[2] + ez * rr); const nx = ex - q * tx, ny = ey - q * ty, nz = ez - q * tz, nl = Math.hypot(nx, ny, nz); N.push(nx / nl, ny / nl, nz / nl); K.push(k);
  }
  for (let q = 0; q < rings.length - 1; q++) for (let i = 0; i < n; i++) { const a = q * n + i, b = q * n + (i + 1) % n, d = a + n, e = b + n; I.push(a, e, b, a, d, e); }
  return { P, N, K, I };
}
// A real face's eye. Its iris is a flat disc (a little domed, as the lens behind it pushes it) at the foot of the cornea, a millimetre and a
// half behind where the ball's round would be: seen from one side it lies back in the eye, under the clear cap that stands over it (that cap,
// the wet film over the white and the line of tears along the lower lid are another mesh: human.js, wetOf). The white is the ball's own round
// with no shine of its own (the film has it), and it is shaded where the lids shade it, its top most: the upper lid follows the eye as it looks
// up and down (human-face.js), so the shade goes with the eye; and the white a little greyer than the clean eye's. More rings and slices
// than eyeball(): it is seen this close.
function realEyeball(c, r, n = 36) {
  const LIMB = 27.5 * PI / 180, zp = r * cos(LIMB), dome = .00025, rho = r * sin(LIMB), P = [], N = [], K = [], I = [], ao = [];
  const rings = [[0, 0], [9.5, 0], [12, 1], [17, 2], [23, 3], [26, 3], [27.5, 4], [29.5, 5], [33, 6], [40, 6], [50, 6], [62, 6], [76, 7], [98, 7], [128, 7]];
  for (const [deg, k] of rings) for (let i = 0; i < n; i++) {
    const a = deg * PI / 180, t = i / n * PI * 2, ex = sin(a) * cos(t), ey = sin(a) * sin(t), ez = cos(a);
    if (a <= LIMB + 1e-6) {   // the iris: on its plane, domed; its normal leans out from the middle as the dome falls
      const q = r * sin(a) / rho, h = dome * (1 - q * q), sl = 2 * dome * q / rho, nl = Math.hypot(sl, 1);
      P.push(c[0] + ex * r, c[1] + ey * r, c[2] + zp + h); N.push(cos(t) * sl / nl, sin(t) * sl / nl, 1 / nl);
    } else { P.push(c[0] + ex * r, c[1] + ey * r, c[2] + ez * r); N.push(ex, ey, ez); }
    K.push(k);
    // (the shade of the lids: the upper one's deep along the top of what shows, the lower one's lighter, and a little towards each corner)
    ao.push(.8 * (k >= 5 ? .84 : 1) * (1 - .5 * ss(.1, .4, ey)) * (1 - .16 * ss(-.18, -.42, ey)) * (1 - .14 * ss(.55, .85, abs(ex))));
  }
  for (let q = 0; q < rings.length - 1; q++) for (let i = 0; i < n; i++) { const a = q * n + i, b = q * n + (i + 1) % n, d = a + n, e = b + n; I.push(a, e, b, a, d, e); }
  return { P, N, K, I, ao };
}

// ---- hats (their own bone, so one can fly off): shapes in the head's space, and what they shade
// (hats and packs are lists looked up by kind, never an object's own names: a kind comes from a game, and reaches the sculptor as text)
// the room in a hat for the head: the skull's own round (human-head.js) and a little more, for hair cropped close
const HOLLOW = { ball: [.079, .0935, .1035], at: Hd(0, .026, -.006), cut: true, blend: .003 };
const HATS = new Map(Object.entries({
  // a steel helmet: a deep shell, lower at the back than the brow, flared round the sides and nape, a short peak, a low comb on top
  helmet(o) {
    const n = [0, .964, -.265], off = HC[1] * .964 - HC[2] * .265 + .004, dome = { ball: [.099, .127, .123], at: Hd(0, .012, -.011), clip: [n, off, .003] };
    const S = [{ ...dome, slot: 'helm', blend: 0 },
      { ball: [.109, .1, .135], at: Hd(0, -.006, -.016), clip: [[n, off, .003], [[0, -.964, .265], -(off + .026), .01], [[0, 0, -1], -(HC[2] + .05), .014]], slot: 'helm', blend: .014 },
      { ball: [.076, .008, .04], at: Hd(0, .0385, .094), rot: [.22, 0, 0], clip: [[0, 0, 1], HC[2] + .07, .004], slot: 'helm', blend: .008 }];
    if (o.ridge) S.push({ ball: [.0048, .1312, .098], at: Hd(0, .012, -.016), clip: [[0, 1, 0], HC[1] + .09, .004], slot: 'helm', blend: .008 });   // the comb
    S.push({ ball: [.0905, .118, .1145], at: Hd(0, .008, -.011), cut: true, blend: .003 });   // hollow
    if (o.strap) S.push({ taper: [Hd(.092, .004, -.012), Hd(.0545, -.074, .018)], r: .0032, mirror: true, slot: 'strap', blend: .002 }, { taper: [Hd(.0545, -.074, .018), Hd(0, -.1105, .058)], r: .0032, mirror: true, slot: 'strap', blend: .002 });
    return { S, ghost: [dome] };
  },
  // a peaked cap: a band, a crown that stands up and out, a stiff peak
  cap(o) {
    const y = HC[1], z = HC[2], crown = new Loft([[y + .042, .083, .1065, z - .0065], [y + .08, .084, .1075, z - .0065], [y + .1, .095, .119, z - .0045], [y + .122, .106, .131, z + .0015, 0, 2.5], [y + .136, .104, .129, z + .0015, 0, 2.5], [y + .142, .09, .113, z + .0015]]);
    const S = [{ loft: crown, slot: 'hat', lumpy: [.05, .002], blend: 0 }, { band: crown, y: [y + .043, y + .08], out: .0025, slot: 'hatband', edge: .002 }, { band: crown, y: [y + .046, y + .052], out: .0052, th: [-.95, .95], slot: 'badge', edge: .001 },
      { ball: [.078, .0055, .05], at: Hd(0, .047, .106), rot: [.5, 0, 0], clip: [[0, 0, 1], z + .08, .003], slot: 'visor', blend: .003 }, { ball: [.01, .013, .0045], at: Hd(0, .096, .114), slot: 'badge', blend: .001 }];
    S.push(HOLLOW);
    return { S, ghost: [{ ball: [.078, .0055, .05], at: Hd(0, .047, .106), rot: [.5, 0, 0] }, { loft: crown }] };
  },
  // a beret: pulled down to one side over a leather band
  beret(o) {
    const nb = [0, .995, .0998], ob = nb[1] * (HC[1] + .058) + nb[2] * (HC[2] - .006);   // the band: a ring round the skull, a little higher at the back
    const S = [{ ball: [.108, .034, .112], at: Hd(.016, .094, -.004), rot: [.06, 0, -.2], slot: 'hat', lumpy: [.05, .003], blend: 0 }, { ball: [.085, .05, .105], at: Hd(0, .072, -.006), slot: 'hat', blend: .03 },
      { ball: [.0865, .1005, .1105], at: Hd(0, .026, -.006), clip: [[nb, ob - .008, .002], [[0, -nb[1], -nb[2]], -(ob + .008), .002]], slot: 'strap', blend: .003 }, { ball: [.009, .011, .004], at: Hd(.03, .083, .095), slot: 'badge', blend: .001 }];
    S.push(HOLLOW);
    return { S, ghost: [{ ball: [.108, .034, .112], at: Hd(.016, .094, -.004), rot: [.06, 0, -.2] }] };
  },
  // a knitted cap
  wool(o) {
    // (pulled down over the skull, lower behind than on the brow, its edge turned up in a cuff)
    const n = [0, .98, -.2], off = (HC[1] + .03) * .98 + .014 * .2, cap = { ball: [.0845, .1035, .109], at: Hd(0, .029, -.006), clip: [n, off, .004] };
    const S = [{ ...cap, slot: 'hat', lumpy: [.012, .002], blend: 0 }, { ball: [.088, .107, .1125], at: Hd(0, .029, -.006), clip: [[n, off, .003], [[0, -.98, .2], -(off + .026), .003]], slot: 'hat', lumpy: [.012, .0015], blend: .002 }];
    S.push(HOLLOW);
    return { S, ghost: [cap] };
  },
  // ---- helms (fantasy and the old world's; steel: the armour's colour, slot 'plate')
  // a nasal helm: a tall cone of a skull with a band round its rim and a bar down over the nose
  nasal(o) {
    const n = [0, .985, -.17], off = HC[1] * .985 - HC[2] * .17 + .012, dome = { ball: [.1, .128, .122], at: Hd(0, .014, -.01), clip: [n, off, .003] };
    const S = [{ ...dome, slot: 'plate', blend: 0 }, { taper: [Hd(0, .06, -.01), Hd(0, .158, -.022)], r: [.068, .004], slot: 'plate', blend: .05 },
      { ball: [.105, .133, .127], at: Hd(0, .014, -.01), clip: [[n, off, .002], [[0, -.985, .17], -(off + .022), .002]], slot: 'plate', blend: .004 },
      { box: [.02, .07, .007], round: .003, at: Hd(0, -.004, .112), rot: [-.12, 0, 0], slot: 'plate', blend: .006 }];
    S.push({ ball: [.091, .118, .113], at: Hd(0, .008, -.01), cut: true, blend: .003 });
    return { S, ghost: [dome] };
  },
  // a kettle hat: a round skull and a wide brim that slopes down all round
  kettle(o) {
    const n = [0, .99, -.12], off = HC[1] * .99 - HC[2] * .12 + .02, dome = { ball: [.1, .124, .12], at: Hd(0, .016, -.01), clip: [n, off, .003] };
    const brim = new Loft([[HC[1] - .012, .175, .185, HC[2] - .012], [HC[1] + .025, .135, .145, HC[2] - .012], [HC[1] + .062, .098, .108, HC[2] - .012]]);
    const S = [{ ...dome, slot: 'plate', blend: 0 }, { ball: [.0055, .12, .1], at: Hd(0, .02, -.012), clip: [[0, 1, 0], HC[1] + .06, .004], slot: 'plate', blend: .01 },
      { loft: brim, shell: .006, clip: [[[0, -1, 0], -(HC[1] + .056), .002], [[0, 1, 0], HC[1] - .006, .002]], slot: 'plate', blend: .006 }];
    S.push({ ball: [.091, .115, .111], at: Hd(0, .01, -.01), cut: true, blend: .003 });
    return { S, ghost: [dome, { loft: brim }] };
  },
  // a sallet: a rounded skull swept back into a tail over the nape, a visor over the eyes with a slit to see through, a low ridge
  sallet(o) {
    const S = [{ ball: [.104, .13, .13], at: Hd(0, .012, -.016), clip: [[[0, 1, 0], HC[1] - .03, .004]], slot: 'plate', blend: 0 },
      { ball: [.118, .022, .13], at: Hd(0, -.07, -.062), rot: [-.42, 0, 0], clip: [[[0, 0, -1], -(HC[2] - .03), .012]], slot: 'plate', blend: .03 },
      { ball: [.103, .1, .118], at: Hd(0, -.012, -.006), clip: [[[0, 0, 1], HC[2] + .03, .004], [[0, 1, 0], HC[1] - .052, .003]], slot: 'plate', blend: .012 },
      { ball: [.0048, .132, .11], at: Hd(0, .016, -.02), clip: [[0, 1, 0], HC[1] + .07, .004], slot: 'plate', blend: .008 }];
    S.push({ box: [.13, .011, .06], round: .004, at: Hd(0, .002, .1), cut: true, blend: .002 });   // the slit
    S.push({ ball: [.093, .121, .121], at: Hd(0, .008, -.012), cut: true, blend: .003 });
    return { S, ghost: [{ ball: [.104, .13, .13], at: Hd(0, .012, -.016) }] };
  },
  // a great helm: a flat-topped drum over the whole head, slits for the eyes, a cross of strips over the face and holes to breathe
  great(o) {
    const top = HC[1] + .13, low = HC[1] - .17, z = HC[2] - .006, drum = (y0, y1, g) => new Loft([[y0, .116 + g, .128 + g, z, 0, 2.6, .122 + g, 2.6], [y1 - .02, .118 + g, .13 + g, z, 0, 2.6, .124 + g, 2.6], [y1, .108 + g, .12 + g, z, 0, 2.6, .114 + g, 2.6]]);
    const S = [{ loft: drum(low, top, 0), slot: 'plate', blend: 0 },
      { box: [.016, .27, .01], round: .003, at: Hd(0, -.02, .128), slot: 'plate', blend: .006 }, { box: [.2, .018, .02], round: .004, at: Hd(0, .03, .118), slot: 'plate', blend: .008 }];
    for (const s of [1, -1]) S.push({ box: [.07, .012, .1], round: .004, at: Hd(s * .046, .012, .11), cut: true, blend: .002 });   // the eyes' slits
    for (let i = 0; i < 5; i++) for (let j = 0; j < 2; j++) S.push({ ball: .0045, at: Hd((.03 + j * .02) * (i % 2 ? 1 : -1) * (1 + (i >> 1) * .3), -.06 - (i >> 1) * .022, .125), cut: true, blend: .001 });   // breaths
    S.push({ loft: drum(low - .02, top - .01, -.008), cut: true, blend: .003 });
    return { S, ghost: [] };
  },
  // a circlet: a thin band of metal round the brow with a stone set in front
  circlet(o) {
    const S = [{ band: new Loft([[HC[1] + .02, .083, .099, HC[2] - .006], [HC[1] + .07, .083, .099, HC[2] - .006]]), y: [HC[1] + .04, HC[1] + .049], out: .004, edge: .002, slot: 'plate', blend: 0 }, { ball: [.0095, .012, .006], at: Hd(0, .052, .104), rot: [.15, 0, 0], slot: 'badge', blend: .002 }];
    return { S, ghost: [] };
  },
  // a hood of loose cloth, open at the face, gathered at the neck
  hood(o) {
    const S = [{ ball: [.094, .112, .118], at: Hd(0, .016, -.013), slot: 'hat', lumpy: [.04, .005], blend: 0 }, { ball: [.085, .06, .08], at: Hd(0, -.1, -.03), slot: 'hat', lumpy: [.03, .005], blend: .04 },
      { torus: [.07, .02], at: Hd(0, -.118, -.01), rot: [-.12, 0, 0], slot: 'hat', lumpy: [.02, .004], blend: .02 }];
    S.push({ ball: [.068, .094, .075], at: Hd(0, -.012, .062), cut: true, blend: .014 }, { ball: [.081, .1, .105], at: Hd(0, .02, -.006), cut: true, blend: .004 }, { taper: [Hd(0, -.07, -.02), Hd(0, -.2, -.03)], r: .063, cut: true, blend: .004 });
    return { S, ghost: [{ ball: [.094, .112, .118], at: Hd(0, .016, -.013), shell: .012, clip: [[0, .3, -1], -(HC[2] + .03) + HC[1] * .3, .01] }] };
  },
}));

// ---- things carried on the back (each on its own bone under the spine, so a game can hide it)
const PACKS = new Map(Object.entries({
  pack: () => [{ box: [.29, .33, .13], round: .04, at: [0, 1.3, -.19], rot: [.05, 0, 0], slot: 'kit', lumpy: [.05, .005], blend: 0 }, { box: [.3, .12, .14], round: .04, at: [0, 1.41, -.19], rot: [.05, 0, 0], slot: 'kit', blend: .004 },
    { rod: [[-.16, 1.49, -.19], [.16, 1.49, -.19]], r: .05, round: .03, slot: 'roll', lumpy: [.03, .004], blend: .004 }, ...[1, -1].map(s => ({ box: [.03, .26, .012], round: .004, at: [s * .08, 1.33, -.122], slot: 'strap', blend: .002 }))],
  radio: () => [{ box: [.3, .36, .14], round: .012, at: [0, 1.3, -.2], rot: [.04, 0, 0], slot: 'case', blend: 0 }, { box: [.26, .06, .1], round: .01, at: [0, 1.49, -.2], slot: 'case', blend: .002 },
    { rod: [[.1, 1.47, -.24], [.1, 2.35, -.27]], r: .0045, slot: 'steel', blend: 0 }, { rod: [[-.06, 1.5, -.16], [-.06, 1.53, -.16]], r: .02, round: .004, slot: 'steel', blend: .001 }, { rod: [[.02, 1.5, -.16], [.02, 1.525, -.16]], r: .014, round: .004, slot: 'steel', blend: .001 },
    ...[1, -1].map(s => ({ box: [.034, .3, .012], round: .004, at: [s * .1, 1.31, -.125], slot: 'strap', blend: .002 }))],
  roll: () => [{ rod: [[-.17, 1.4, -.15], [.17, 1.4, -.15]], r: .06, round: .035, slot: 'roll', lumpy: [.03, .005], blend: 0 }, ...[1, -1].map(s => ({ torus: [.062, .006], at: [s * .09, 1.4, -.15], rot: [0, 0, PI / 2], slot: 'strap', blend: .002 }))],
}));

// ================================================================= pieces: meshed, weighted, thinned
// a pretend colour per slot (so thinning keeps the edges between a belt and a tunic where they are)
// A point's four biggest bone shares over .002, biggest first (equal ones in the order given): into B (bones) and V (shares), how many.
// (What filter, a stable sort and slice gave, without making three arrays a point)
const TB = [0, 0, 0, 0], TV = [0, 0, 0, 0];
function top4(w, B, V) {
  let n = 0;
  for (let j = 0; j < w.length; j++) {
    const v = w[j][1]; if (!(v > .002)) continue;
    let k; if (n < 4) k = n++; else { if (!(v > V[3])) continue; k = 3; }
    while (k > 0 && v > V[k - 1]) { B[k] = B[k - 1]; V[k] = V[k - 1]; k--; }
    B[k] = w[j][0]; V[k] = v;
  }
  return n;
}
const fake = i => [((i * 53) % 7) / 6, ((i * 29) % 5) / 4, ((i * 17) % 3) / 2];
/**
 * Shapes into a finished piece: points (P) with normals (N, 16-bit), crease shading (ao, 8-bit), the slot
 * and bones of each (SI, SW 8-bit), and three sets of triangles (I: close, middle, far), all plain arrays.
 * bones(x, y, z, shape, side) => [[bone, weight]...].
 * after(mesh): work on the mesh before its bones are given out (a head's lips are parted: partLips()); it returns the mesh, with `side` (a
 * number for each point, handed to bones()) and `extra` (one more extra part) if it likes.
 * extra: hard-edged parts joined on as they are (eyes, buttons, teeth), one or a list: { P, N, K (slot for each point, by name), I, ao (one
 * shade, or one for each point), src (what each point rides, for its bones), close (true: its triangles are in the close set only) }. A number
 * under 0 in I names a point of the mesh itself (-1 - its number), for a part that hangs on the mesh's own points.
 * flesh: [thin, thick] (metres): the piece also says how thin it is at each point of the shapes marked `flesh: true`, for the light that comes
 * through an ear (field.js thickness()): `thin`, two 8-bit numbers a point: how thin (all of it where the solid behind the point is `thin`
 * through or less, none where it is `thick` or more), and how open it is straight behind (none with something within 2 cm behind it, as the
 * skull is behind an ear; all of it with 7 cm clear).
 * creases(x, y, z, shape) => -1..1: where the bones' shares ripple (a trunk's creases): thinning keeps the points that lie along them.
 */
export function finish(shapes, { cell, bones, keep = [.3, .07, .012], err = [.0012, .006, .03], reach = .09, blend = .008, extra = null, after = null, flesh = null, creases = null, grid = null, near = null }) {
  let m = meshOf(shapes, { cell, blend, reach, keep: keep[0], error: err[0], lines: shapes.lines || null, period: SEAM.L, detail: creases, grid }); const X = [].concat(extra || []), solid = m.at;
  if (after) { m = after(m); if (m.extra) X.push(...[].concat(m.extra)); }
  let { P, N, I } = m; const n0 = m.n, slots = [], names = [], side = m.side;
  let slot = new Uint8Array(n0), ao = m.ao, SI = new Uint8Array(n0 * 4), SW = new Float32Array(n0 * 4);
  const idOf = (list, v) => { let i = list.indexOf(v); if (i < 0) { i = list.length; list.push(v); } return i; };
  for (let i = 0; i < n0; i++) {
    const s = m.shapes[m.own[i]] || m.shapes[0], r = m.shapes[m.ride[i]] || s, x = P[i * 3], y = P[i * 3 + 1], z = P[i * 3 + 2];
    slot[i] = idOf(slots, s.slot || 'skin');   // (its colour is its own shape's; its bones are those of the shape it goes with: the other side of a seam, for a point split along one)
    const c = top4(bones(x, y, z, r.src, side ? side[i] : 0), TB, TV); let sum = 0; for (let k = 0; k < c; k++) sum += TV[k]; sum = sum || 1;
    for (let k = 0; k < c; k++) { const b = TB[k]; SI[i * 4 + k] = idOf(names, r.mirror && x < 0 && r.src.bone ? other(b) : b); SW[i * 4 + k] = TV[k] / sum; }
  }
  // extra hard-edged parts joined on
  let Ifar = I;   // (the triangles the further sets are thinned from: without what only shows close up)
  if (X.length) {
    const add = X.reduce((a, e) => a + e.P.length / 3, 0), nn = n0 + add, grow = (A, per) => { const B = new A.constructor(nn * per); B.set(A.subarray(0, n0 * per)); return B; };
    P = grow(P, 3); N = grow(N, 3); slot = grow(slot, 1); ao = grow(ao, 1); SI = grow(SI, 4); SW = grow(SW, 4);
    const J = new Uint32Array(I.length + X.reduce((a, e) => a + e.I.length, 0)); J.set(I); let base = n0, at = I.length, far = I.length;
    for (const e of X.slice().sort((a, b) => (a.close ? 1 : 0) - (b.close ? 1 : 0))) {
      const cnt = e.P.length / 3;
      for (let i = 0; i < cnt; i++) { const j = base + i; for (let c = 0; c < 3; c++) { P[j * 3 + c] = e.P[i * 3 + c]; N[j * 3 + c] = e.N[i * 3 + c]; } slot[j] = idOf(slots, e.K[i]); ao[j] = typeof e.ao === 'number' ? e.ao : e.ao ? e.ao[i] : 1; const x = P[j * 3], y = P[j * 3 + 1], z = P[j * 3 + 2], c = top4(bones(x, y, z, e.src ? e.src[i] : {}, 0), TB, TV); let sum = 0; for (let k = 0; k < c; k++) sum += TV[k]; sum = sum || 1; for (let k = 0; k < c; k++) { SI[j * 4 + k] = idOf(names, TB[k]); SW[j * 4 + k] = TV[k] / sum; } }
      for (let i = 0; i < e.I.length; i++) J[at + i] = e.I[i] < 0 ? -1 - e.I[i] : e.I[i] + base;
      base += cnt; at += e.I.length; if (!e.close) far = at;
    }
    I = J; Ifar = far < J.length ? J.subarray(0, far) : J;
  }
  // the middle and far sets of triangles, thinned from the close one (the points are shared)
  const n = P.length / 3, C = new Float32Array(n * 3); for (let i = 0; i < n; i++) { const c = fake(slot[i]); C[i * 3] = c[0] * .6 + ao[i] * .4; C[i * 3 + 1] = c[1] * .6 + ao[i] * .4; C[i * 3 + 2] = c[2]; }
  const I1 = thin(Ifar, P, N, C, keep[1] / keep[0], err[1]), I2 = thin(I1, P, N, C, keep[2] / keep[1], err[2]);
  // packed small: it is kept in memory, sent between threads and saved
  const Nq = new Int16Array(n * 3), aq = new Uint8Array(n), Wq = new Uint8Array(n * 4), tri = J => n <= 65535 ? Uint16Array.from(J) : Uint32Array.from(J);
  for (let i = 0; i < n * 3; i++) Nq[i] = Math.round(N[i] * 32767);
  for (let i = 0; i < n; i++) aq[i] = Math.round(Math.max(0, Math.min(1, ao[i])) * 255);
  for (let i = 0; i < n * 4; i++) Wq[i] = Math.round(SW[i] * 255);
  const out = { n, P: P.byteOffset || P.buffer.byteLength !== P.byteLength ? P.slice() : P, N: Nq, slot, ao: aq, SI, SW: Wq, I: [tri(I), tri(I1), tri(I2)], slots, names };
  if (flesh && solid) {   // (the mesh's own points; what was joined on, an eye or a tooth, lets no light through)
    const th = out.thin = new Uint8Array(n * 2), V = new Float32Array(n * 2), on = new Uint8Array(n), r = [0, 0];
    for (let i = 0; i < n0; i++) if (m.shapes[m.own[i]]?.src.flesh) {
      on[i] = 1; thickness(solid, P[i * 3], P[i * 3 + 1], P[i * 3 + 2], N[i * 3], N[i * 3 + 1], N[i * 3 + 2], cell * .75, flesh[1] + cell, .004, .08, r);
      V[i * 2] = 1 - ss(flesh[0], flesh[1], r[0]); V[i * 2 + 1] = ss(.02, .07, r[1]);
    }
    // evened out over each point's neighbours, twice (read a cell apart, the measure comes in steps: they showed as rings on an ear)
    const sum = new Float32Array(n * 2), cnt = new Uint16Array(n);
    for (let pass = 0; pass < 2; pass++) {
      sum.fill(0); cnt.fill(0);
      for (let t = 0; t < I.length; t += 3) for (let e = 0; e < 3; e++) { const a = I[t + e], b = I[t + (e + 1) % 3]; if (!on[a] || !on[b]) continue; sum[a * 2] += V[b * 2]; sum[a * 2 + 1] += V[b * 2 + 1]; cnt[a]++; sum[b * 2] += V[a * 2]; sum[b * 2 + 1] += V[a * 2 + 1]; cnt[b]++; }
      for (let i = 0; i < n0; i++) if (cnt[i]) { V[i * 2] = (V[i * 2] + sum[i * 2] / cnt[i]) / 2; V[i * 2 + 1] = (V[i * 2 + 1] + sum[i * 2 + 1] / cnt[i]) / 2; }
    }
    for (let i = 0; i < n0 * 2; i++) th[i] = Math.round(255 * V[i]);
  }
  // where each point is on the picture of seams and stitching (human-paint.js): how far from its line, how far along it
  if (m.line) {
    const L = m.line, sv = out.seam = new Float32Array(n * 2), q = [0, 0];
    for (let i = 0; i < n; i++) { if (i < n0) seamUV(L[i * 3], L[i * 3 + 1], L[i * 3 + 2], q); else { q[0] = .5; q[1] = 0; } sv[i * 2] = q[0]; sv[i * 2 + 1] = q[1]; }
    evenStitches(out);
  }
  if (near) out.near = nearOf(out, n0, n, near);
  return out;
}
/**
 * The piece's near level, its fine surface baked into a picture (bake-normals.js): about a quarter of the close triangles, where the near
 * level used to draw all of them. o: { lock(x, y, z, slot name): true to keep a point with all its triangles (a face), texel, error, keep }.
 * What was joined on whole (an eye, a button) keeps every point. Kept with the piece; null where it saves too little.
 */
function nearOf(p, n0, nx, o) {
  const n = p.n, Nf = new Float32Array(n * 3), C = new Float32Array(n * 3), lock = new Uint8Array(n), shade = new Float32Array(n), head = p.names.indexOf('head'), neck = p.names.indexOf('neck');
  for (let i = 0; i < n * 3; i++) Nf[i] = p.N[i] / 32767;
  for (let i = 0; i < n; i++) {
    const c = fake(p.slot[i]), ao = p.ao[i] / 255; C[i * 3] = c[0] * .6 + ao * .4; C[i * 3 + 1] = c[1] * .6 + ao * .4; C[i * 3 + 2] = c[2];
    shade[i] = .28 + .72 * ao;   // (as human.js darkens a point's colour by it, k0: the face's skin is not baked)
    // (rigid: on one bone alone, so it moves with its neighbours whatever the face does: what a smile, a blink or the jaw bends is kept)
    let w = 0, b = -1; for (let k = 0; k < 4; k++) if (p.SW[i * 4 + k] > w) { w = p.SW[i * 4 + k]; b = p.SI[i * 4 + k]; }
    const rigid = w >= 250 && (b === head || b === neck);
    lock[i] = (i >= n0 && i < nx) || (o.lock && o.lock(p.P[i * 3], p.P[i * 3 + 1], p.P[i * 3 + 2], p.slots[p.slot[i]], rigid)) ? 1 : 0;
  }
  // a face's own hairs (a brow's, a beard's: rings of three points along each, human-head.js eyeParts): only a share of them (`hairs`, by
  // slot), each found whole, by its own number; human.js draws each kept one as much wider (rod), so the brow is as dark and as full. They are a third of a
  // real head's triangles, each far under a pixel across where the near level is drawn (its shader widens it to a pixel, as see-through as
  // it is thinner: hd3d-gpu.js hairs). Fewer and wider, as the strands are further off (human-strands.js)
  let I = p.I[0], thick = null;
  if (o.hairs) {
    const up = new Int32Array(n).map((_, i) => i), root = i => { while (up[i] !== i) i = up[i] = up[up[i]]; return i; }, share = new Float32Array(n).fill(1);
    for (let i = 0; i < n; i++) share[i] = o.hairs[p.slots[p.slot[i]]] ?? 1;
    for (let t = 0; t < I.length; t += 3) if (share[I[t]] < 1) { const a = root(I[t]); up[root(I[t + 1])] = a; up[root(I[t + 2])] = a; }
    const kept = i => ((Math.imul(root(i) + 1, 2654435761) >>> 0) / 4294967296) < share[i], J = [];
    for (let t = 0; t < I.length; t += 3) if (share[I[t]] >= 1 || kept(I[t])) J.push(I[t], I[t + 1], I[t + 2]);
    I = n <= 65535 ? Uint16Array.from(J) : Uint32Array.from(J); thick = Uint8Array.from(share, v => v < 1 ? Math.round(1 / v) : 0);
  }
  // (worth it against the piece's whole close level, its hairs and all)
  const r = bakeNear(I, p.P, Nf, C, { lock, shade, keep: o.keep ?? .25, error: o.error ?? .004, texel: o.texel ?? .003, coarse: o.coarse, most: o.most ?? 512, least: .7 * p.I[0].length / I.length });
  if (r && thick) r.rod = Uint8Array.from(r.src, v => thick[v]);
  return r;
}
// Where a line's count of stitches starts again (the end of a loop round a cuff, or where two lines meet), or where a long triangle runs from
// a line out to cloth too far off to count stitches, its corners could be hundreds of stitches apart, and it would be
// drawn with them all squeezed in: those corners are brought to within a stitch of the others by whole stitches (the picture repeats, so
// it is the same place on it), each with a twin of its own. In all three sets of triangles: the twins are shared
function evenStitches(p) {
  const V = p.seam, P = p.P, n0 = p.n, add = [], twins = new Map(), sets = p.I.map(I => ({ I, J: null }));
  const far = (a, b) => Math.hypot(P[a * 3] - P[b * 3], P[a * 3 + 1] - P[b * 3 + 1], P[a * 3 + 2] - P[b * 3 + 2]);
  for (const st of sets) {
    const I = st.I;
    for (let t = 0; t < I.length; t += 3) {
      const a = I[t], b = I[t + 1], c = I[t + 2], va = V[a * 2 + 1], vb = V[b * 2 + 1], vc = V[c * 2 + 1], spread = Math.max(va, vb, vc) - Math.min(va, vb, vc);
      // (a long triangle laid along a line spans many stitches, as it should: only more than its length can hold is a jump)
      if (spread < 3 || spread < 1.6 * Math.max(far(a, b), far(b, c), far(c, a)) / SEAM.L + 2) continue;
      // (they go by the corners that are near a line, not by plain cloth's: the middle of those. A triangle of plain cloth is left as it is:
      // it is drawn from the picture's smallest copies, which are plain)
      const on = [a, b, c].filter(v => V[v * 2] !== .5).map(v => V[v * 2 + 1]).sort((x, y) => x - y); if (!on.length) continue; const ref = on[(on.length - 1) >> 1];
      for (let e = 0; e < 3; e++) {
        const v = I[t + e], sh = Math.round(ref - V[v * 2 + 1]); if (!sh || abs(ref - V[v * 2 + 1]) < 1.5) continue;
        const key = v + ',' + sh; let w = twins.get(key); if (w === undefined) { w = n0 + add.length / 2; add.push(v, sh); twins.set(key, w); }
        (st.J ||= Uint32Array.from(I))[t + e] = w;
      }
    }
  }
  if (!add.length) return;
  const n = n0 + add.length / 2, grow = (A, per) => { if (!A) return A; const B = new A.constructor(n * per); B.set(A.subarray(0, n0 * per)); for (let k = 0; k < add.length; k += 2) { const j = n0 + k / 2, v = add[k]; for (let c = 0; c < per; c++) B[j * per + c] = A[v * per + c]; } return B; };
  p.P = grow(p.P, 3); p.N = grow(p.N, 3); p.slot = grow(p.slot, 1); p.ao = grow(p.ao, 1); p.SI = grow(p.SI, 4); p.SW = grow(p.SW, 4); p.thin = grow(p.thin, 2); p.seam = grow(p.seam, 2);
  for (let k = 0; k < add.length; k += 2) p.seam[(n0 + k / 2) * 2 + 1] += add[k + 1];
  p.n = n; p.I = sets.map(({ I, J }) => { const T = J || I; return n <= 65535 ? Uint16Array.from(T) : T instanceof Uint32Array ? T : Uint32Array.from(T); });
}
/** The same piece on the other side: x turned over, triangles turned round, left bones for right. */
export function mirrored(p) {
  const P = p.P.slice(), N = p.N.slice(); for (let i = 0; i < p.n; i++) { P[i * 3] = -P[i * 3]; N[i * 3] = -N[i * 3]; }
  const flip = J => { const o = J.slice(); for (let i = 0; i < o.length; i += 3) { const t = o[i + 1]; o[i + 1] = o[i + 2]; o[i + 2] = t; } return o; };
  return { ...p, P, N, I: p.I.map(flip), names: p.names.map(other) };
}
/** A piece sculpted hanging straight down (a hand, a thing held) turned out with the arm, as the skeleton is bound (sgn: 1 left, -1 right). */
export function turned(p, sgn) {
  const P = p.P.slice(), N = p.N.slice(), px = sgn * AT.armL[0], py = AT.armL[1], c = CA, sn = sgn * SA;
  for (let i = 0; i < p.n; i++) { const dx = P[i * 3] - px, dy = P[i * 3 + 1] - py, nx = N[i * 3], ny = N[i * 3 + 1]; P[i * 3] = px + c * dx - sn * dy; P[i * 3 + 1] = py + sn * dx + c * dy; N[i * 3] = Math.round(c * nx - sn * ny); N[i * 3 + 1] = Math.round(sn * nx + c * ny); }
  return { ...p, P, N };
}

// ================================================================= what to sculpt for a person
const bit = v => v ? 1 : 0;
const plain = v => v == null || (typeof v !== 'object' && typeof v !== 'function') || (Array.isArray(v) ? v.every(plain) : typeof v === 'object' && Object.getPrototypeOf(v) === Object.prototype && Object.values(v).every(plain));
/**
 * The pieces a person (a spec from human.js) is made of: [{ kind, a, key }]. `a` holds only what shapes the
 * piece (never a colour), so people in the same cut of clothes share it; key names it (memory, saved copies).
 * local: it can't be sent to a worker (a maker's own shapes with functions in them).
 */
// how many of a real beard's hairs are white (a twentieth at a time: it names the saved head): a pale, colourless hair colour asked for is
// mostly white hairs among darker ones, and hair greys hair by hair with age (human.js colours the head's strands the same way)
export function greyOf(sp) {
  const h = /^#?([0-9a-f]{6})$/i.exec(sp.hair || ''); let pale = 0;
  if (h) { const v = parseInt(h[1], 16), r = (v >> 16) / 255, g = (v >> 8 & 255) / 255, b = (v & 255) / 255, M = Math.max(r, g, b), m = Math.min(r, g, b), l = (M + m) / 2, sat = M === m ? 0 : (M - m) / (1 - Math.abs(2 * l - 1)); pale = sat < .2 ? ss(.32, .62, l) : 0; }
  return Math.round(Math.min(.8, pale * .78 + ss(40, 78, sp.face.age || 30) * .3 * (1 - pale)) * 20) / 20;
}
export function jobsFor(sp) {
  const { top, web, extras: ex, hat } = sp, J = [];
  const add = (kind, a, more) => J.push({ kind, a, key: kind + JSON.stringify(a, (k, v) => typeof v === 'function' ? String(v) : v), ...more });
  // (the arms are the trunk's own: an armband is on the left one)
  add('trunk', { build: sp.build, top: { kind: top.kind, pockets: top.pockets | 0, buttons: bit(top.buttons), collar: top.collar !== false, straps: bit(top.straps), strapColour: bit(top.strapColour), sleeves: top.sleeves === 'short' ? 'short' : 'long', cuffs: bit(top.cuffs), band: bit(top.band) },
    legs: { kind: sp.legs.kind }, feet: { kind: sp.feet.kind }, belt: bit(sp.belt), web: web ? { y: bit(web.y), cross: bit(web.cross), pouches: web.pouches | 0, kind: web.kind || '' } : 0,
    extras: { bag: bit(ex.bag), canteen: bit(ex.canteen), holster: ex.holster === 'left' ? 'left' : bit(ex.holster) }, ...(sp.jacket ? { jacket: { kind: sp.jacket.kind } } : {}) });
  add('hand', { limbs: sp.build.limbs, grip: bit(sp.hands === 'grip'), gloves: bit(sp.gloves) });
  const hatA = hat && HATS.has(hat.kind) ? { kind: hat.kind, ridge: bit(hat.ridge !== false), strap: bit(hat.strap !== false) } : null;
  add('head', { face: sp.face, neck: sp.build.neck, hair: sp.hair ? sp.hairStyle : 'bald', ...(sp.face.real && sp.curl ? { curl: sp.curl } : {}), moustache: bit(sp.moustache), ...(sp.face.real && sp.beard ? { beard: sp.beard } : {}), ...(sp.face.real && sp.stubble ? { stubble: Math.round(sp.stubble * 20) / 20 } : {}), ...(sp.face.real && (sp.beard || sp.moustache) && greyOf(sp) ? { grey: greyOf(sp) } : {}), hat: hatA, foot: top.collar === false ? sp.build.shoulders : 0 });
  // The groom is keyed by the exact head parameters. Keep those unchanged,
  // but distinguish the cached worker output when single hairs are unused.
  if (sp.hairStrands === false && sp.face.real && sp.hair && sp.hairStyle !== 'bald' && !hatA) {
    const head = J[J.length - 1];
    head.skipStrands = true;
    head.key += ':no-strands';
  }
  if (hatA) add('hat', hatA);
  if (sp.pack && PACKS.has(sp.pack.kind)) add('pack', { kind: sp.pack.kind });
  // armour: each piece a job of its own, shared by everyone of the same build in it (human-armour.js)
  for (const q of armourPieces(sp.armour)) add('armour', { piece: q.piece, kind: q.kind, side: q.side, build: sp.build, ...(q.bone === 'spine' || q.bone === 'hips' ? { top: top.kind } : {}), ...(/^(leg|knee|shin)/.test(q.bone) ? { feet: sp.feet.kind, legs: sp.legs.kind } : {}) }, { q });
  for (const g of sp.gear) add('gear', { shapes: g.shapes, cell: g.cell || .004, keep: g.keep || [.3, .06, .012], err: g.err || null, blend: g.blend ?? .004 }, { g, local: !plain(g.shapes) });
  // what is worn round the neck: a collar (every top but a round-necked one has one), a scarf
  if (top.collar !== false || ex.scarf || top.kind === 'hoodie' || sp.jacket) add('collar', { build: sp.build, top: { kind: top.kind, collar: top.collar === false ? false : bit(top.collar), tabs: bit(top.tabs) }, scarf: bit(ex.scarf), ...(sp.jacket ? { jacket: { kind: sp.jacket.kind } } : {}) });
  return J;
}
const whole = () => [['$', 1]];
// the maker of a hat or pack by its kind: one from the list (and a function, checked before anything calls it), or null
function listed(list, kind) { const f = list.get(kind); if (typeof f === 'function') return f; return null; }
/** Sculpts one piece (a job from jobsFor). The slow part: a tenth of a second for a hand, a second or two for a trunk on a phone. */
const CLOTH = [.12, .05, .0085];
// each piece's near level (nearOf): what it keeps whole, how fine its picture. A head keeps its face, ears and all but its hair and its neck
// (the face is judged against real ones close up, and its outline is its points); hands keep every point (bakeNear is not asked)
const NEAR = {
  trunk: { texel: .0035, coarse: .006, error: .004 }, collar: { texel: .002, coarse: .003, error: .003 },
  head: { texel: .0014, coarse: .0032, error: .0012, hairs: { browhair: .5, beardhair: .25, beardgrey: .25 }, lock: (x, y, z, s, rigid) => !(s === 'hair' || (s === 'skin' && (rigid || y < HC[1] - .135))) },
};
export function sculpt({ kind, a, skipStrands }) {
  // (clothes are thinned close up as far as a millimetre and a bit of error lets them: what is finer than that, seams and stitching, the
  // weave and the grain, is in pictures, so flat cloth is a few big triangles, but for the creases at the joints. Each level after it is about a quarter of the one before)
  if (kind === 'trunk') { const S = trunk(a), p = finish(S, { cell: .006, bones: trunkBones(a), extra: S.extra, creases: trunkCreases(a), keep: CLOTH, near: NEAR.trunk }); p.hang = S.hang; tailor(p, a); return p; }
  if (kind === 'collar') { const S = collar(a), p = finish(S, { cell: .003, bones: trunkBones(a), keep: [.15, .04, .01], err: [.001, .004, .02], blend: .004, extra: S.extra, near: NEAR.collar }); if (Object.keys(S.hang).length) p.hang = S.hang; return p; }
  if (kind === 'hand') return finish(hand(a), { cell: .0032, bones: handBones(a), keep: [.2, .035, .006], err: [.0006, .004, .02], blend: .004 });
  if (kind === 'head') {
    // the eyes: each a ball of its own that turns on its own bone; the lips parted along the line between them, with teeth and the inside of the mouth behind
    const eye = { P: [], N: [], K: [], I: [], src: [], ao: a.face.real ? [] : .78 }, f = a.face;
    for (const [s, sd] of [[1, 'L'], [-1, 'R']]) { const EF = eyeOf(f), e = f.real ? realEyeball(Hd(s * EF[0], EF[1], EF[2]), .0122 * esOf(f)) : eyeball(Hd(s * EYE[0], EYE[1], EYE[2]), .0122 * esOf(f), 24, 1), base = eye.P.length / 3, on = { bone: 'eye' + sd }; eye.P.push(...e.P); eye.N.push(...e.N); eye.K.push(...e.K.map(k => 'eye' + k)); eye.I.push(...e.I.map(i => i + base)); if (e.ao) eye.ao.push(...e.ao); for (let i = 0; i < e.K.length; i++) eye.src.push(on); }
    const hat = a.hat && listed(HATS, a.hat.kind);   // the hat stands over the face: a brim's shadow on the brow
    let lids = null;
    const p = finish(headOf(a, (hat && hat(a.hat).ghost) || []), { cell: .002, bones: headBonesOf(f, () => lids), keep: [.16, .023, .0036], err: [.0004, .004, .02], reach: .07, blend: .01, extra: eye, flesh: [.004, .013], near: NEAR.head,
      after: m => { const r = partLips(m, f), inside = mouthInside(r, f); lids = lidPlan(r, f); r.extra = [inside, ...(f.real ? eyeParts(r, f, { moustache: a.moustache, beard: a.beard, grey: a.grey || 0 }) : [])].filter(Boolean); return r; } });
    // Ease the lower neck under the collar edge. The head and shirt have
    // different grids and skin weights, so leave a few millimetres of room
    // as the shoulders rise or the head turns. Keep the throat in place.
    if (a.foot && f.real && a.neck > .9) for (let i = 0; i < p.n; i++) {
      const j = 3 * i, x = p.P[j], y = p.P[j + 1], z = p.P[j + 2];
      if (y > 1.555 || p.slots[p.slot[i]] !== 'skin') continue;
      const edge = neckOpening(x, y, z);
      const t = ss(-.016, .002, edge) * ss(1.555, 1.527, y);
      p.P[j] -= .05 * x * t;
      p.P[j + 1] -= .005 * t;
      p.P[j + 2] -= .066 * (z + .018) * t;
    }
    p.lid = lids.turn;   // (how far the upper lids turn to close, for human-face.js)
    // (a real face's hair: the strips laid over it close up, worked out here with the head, human-hair.js)
    // (and its strands, for WebGPU close up: human-strands.js. Curly and Afro hair take the short hair's strips on WebGL)
    if (f.real && a.hair && a.hair !== 'bald' && !a.hat) {
      // (a grown head of hair, human-groom.js: made with the head's shapes, human-head.js head(), and kept for these)
      const fem = f.soft > .5, groom = groomKept(JSON.stringify(a)), st = groom?.style === 'afro' ? null : hairStrips(p, { style: a.hair === 'afro' || a.hair === 'curly' ? 'short' : a.hair, fem, groom }); if (st) p.strips = st;   // (a grown Afro: none, its round is its body; its locks laid as strips stood out of it as spikes)
      if (groom?.hem) p.hem = groom.hem;   // (where its body ends and dissolves into its strands: human.js. Left at the end of a comment, it had never been set,
      // so long hair's body ended in one hard line, with its strands hanging under it in a lighter band)
      if (!skipStrands) {
        const more = a.stubble || a.beard || a.moustache ? stubbleStrands(p, { face: f, amount: a.stubble || 0, beard: a.beard || 0, moustache: !!a.moustache }) : null;
        const sd = hairStrands(p, { style: a.hair, fem, curl: a.curl || 0, groom, more }); if (sd) p.strands = sd;
      }
      if (groom) p.grown = groom.style;   // (its hair is grown: human.js colours its hairline and scalp for that)
      groomKeep(null, null);
    }
    return p;
  }
  if (kind === 'hat' || kind === 'pack') {
    const make = listed(kind === 'hat' ? HATS : PACKS, a.kind); if (!make) throw new Error(`gs.models.human: no ${kind} called '${a.kind}'`);
    return kind === 'hat' ? finish(make(a).S, { cell: .004, bones: whole, keep: [.3, .06, .012], blend: .006 }) : finish(make(), { cell: .006, bones: whole, keep: [.25, .06, .012], blend: .006 });
  }
  if (kind === 'armour') { const S = armourShapes(a); return finish(S, { cell: .004, bones: whole, keep: [.05, .015, .005], err: [.002, .008, .03], blend: .004, extra: S.extra || null }); }
  return finish(a.shapes, { cell: a.cell, bones: whole, keep: a.keep, err: a.err || undefined, blend: a.blend });
}
// a number for all of the above as it stands: saved pieces made by other workings are not used. A built app is given it
// (vite.config.js sculptVersions: a hash of this file and all it imports, as written): the functions' own text is the
// minifier's there, and changes with any other code in the chunk, so every app update had every person sculpted again.
const cyrb = s => { let a = 0xdeadbeef, b = 0x41c6ce57; for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); a = Math.imul(a ^ c, 2654435761); b = Math.imul(b ^ c, 1597334677); } a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909); b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909); return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36); };
export const hashOf = cyrb;
export const VERSION = typeof __GS_SCULPT_HUMAN__ === 'string' ? __GS_SCULPT_HUMAN__ : cyrb(stamp() + [trunk, trunkBones, trunkCreases, crook, ham, lap, RIPPLE, BONES, BETWEEN, BULGE, AT, OUT, collar, collarRows, turnOf, RIM, BODY_STAMP, sleeves, bar, JACKETS, jacketEase, hoodOf, handPlan, hand, handBones, HEAD_STAMP, headBonesOf, hairStrips, hairGuides, hairStrands, stubbleStrands, eyeball, realEyeball, stud, finish, evenStitches, nearOf, BAKE_STAMP, JSON.stringify(NEAR, (k, v) => typeof v === 'function' ? String(v) : v), seamUV, SEAM, sculpt, CLOTH, HOLLOW, ARMOUR_STAMP, ...HATS.values(), ...PACKS.values()].map(v => typeof v === 'function' ? String(v) : JSON.stringify(v)).join(''));
export { trunk as trunkShapes };   // (the trunk's shapes before they are sculpted: for checks)

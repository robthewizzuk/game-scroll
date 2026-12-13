// A real face's head of hair, grown: a groom, as film and the big game engines make hair (Unreal's grooms, the hair meshes of Yuksel
// and of Meta's strand renderers, the guide hairs of TressFX). Hair is not a shape with strands combed over it: every hair has a root in
// the scalp, leaves it the way it is combed, and from there gravity and what is under it decide where it goes. So here a few hundred
// GUIDE hairs are grown from roots spread over the scalp inside the hairline; each sets off the way its style combs it (away from a
// parting, out from the crown, back to a bun) and is walked a few millimetres at a time, turning toward the ground as fast as its
// stiffness lets it, sliding over the head, the neck, the shoulders and over the hair already under it (hair that has come further lies
// further out: the hair from the crown lies over the hair from the nape). Each guide is the middle of a LOCK: the hair round it gathers
// to it toward its tip. From the guides come all the forms the hair is drawn in, so they agree with each other at every distance:
//   - its body (groomBody): the locks as tapering tubes melted together, sculpted with the head (the far hair, and the dark middle of the
//     near hair, as a game's hair has a cap under its cards),
//   - its strips for WebGL and its single strands for WebGPU (human-hair.js, human-strands.js), grown round each lock.
// What it gives that a sculpted hair shape cannot: hair that hangs, an outline that is locks and not a cut edge, ends at different
// lengths, a hairline that starts with a few fine hairs lying back from it, a parting.
// Worked out in the sculpting job (human-head.js head(), human-shapes.js sculpt: off the main thread, saved with the head). Plain numbers.
// Kit use only.
import { ss, smin, lumps } from './field.js';

const abs = Math.abs, mn = Math.min, mx = Math.max, PI = Math.PI, hyp = Math.hypot, sqrt = Math.sqrt;

/** The styles a groom knows (a head of another style keeps its sculpted hair: human-head.js). */
export const GROOMS = new Set(['short', 'long', 'bun', 'ponytail', 'curly', 'afro']);

// how each style lies. part: has a parting (else combed out from the crown); len: [least, most] (metres) at the top of the head, side: times
// that at the sides and the nape (a man's short back and sides); to: the height (from the middle of the head) its ends reach, or null (as long as
// it is); bend: how far a hair goes before it has turned toward the ground (metres: limp hair a little, stiff short hair a lot);
// lift: how steeply it leaves the scalp (radians); thick: how far the outermost hair lies off the head, reached after `over` metres;
// lock: a lock's radius; space: how far apart the guides' roots are
const STYLES = {
  long: { part: true, len: [.3, .42], side: 1, to: -.19, toZ: .04, ends: .03, bend: .028, lift: .3, lay: 0, thick: .0105, over: .09, feather: .03, bare: .006, thin: .0115, rag: 3, fade: .05, lock: .0078, space: .0098, rest: .012, clear: [.066, .134, .08, -.03] },
  // Let the outer layers fall past the jaw. Smaller locks turn in sooner
  // and feather away at different heights, leaving the face clear.
  bob: { part: true, len: [.2, .3], side: 1, to: -.096, toZ: .24, ends: .013, bend: .029, lift: .32, lay: 0, thick: .009, over: .07, melt: .004, feather: .021, bare: .004, thin: .008, rag: 2.4, under: .65, crown: .32, uneven: .38, stray: .06, lock: .0072, space: .0098, rest: 0, clear: [.062, .1, .078, -.04] },
  short: { part: false, len: [.04, .058], side: .34, to: null, ends: 0, bend: .09, lift: .24, lay: .45, thick: .004, over: .03, lock: .0056, space: .0082, rest: 0, clear: null },
  bun: { part: false, len: [.2, .2], side: 1, to: null, ends: 0, bend: 1e9, lift: .06, lay: .6, thick: .003, over: .05, lock: .005, space: .0098, rest: 0, clear: null },
  // (a ponytail: drawn back over the head to a tie at the back of it, as a bun is, and from the tie a tail that hangs; tie: where, from the
  // middle of the head; tail: how long [least, most])
  ponytail: { part: false, len: [.2, .2], side: 1, to: null, ends: 0, bend: .03, lift: .06, lay: .6, thick: .003, over: .05, lock: .0055, space: .0098, rest: .01, clear: null, tie: [0, .035, -.103], tail: [.17, .26] },
  // (curly hair to the shoulders: big, standing off the head, its locks ringlets; an Afro: straight out from the scalp in every way to a
  // round, coils packed in it, afro: the round from the middle of the head and its radii)
  curly: { part: true, len: [.16, .24], side: 1, to: -.13, toZ: .08, ends: .03, bend: .05, lift: .7, lay: 0, thick: .02, over: .05, melt: .0045, feather: .02, bare: .008, lock: .0068, space: .0098, rest: .01, clear: [.07, .12, .085, -.035], uneven: .35 },
  afro: { part: false, len: [.2, .2], side: 1, to: null, ends: 0, bend: 1e9, lift: 1.25, lay: 0, thick: 0, over: .05, melt: .013, lock: .0125, space: .0105, rest: 0, clear: [.068, .105, .082, -.035], afro: [0, .03, -.015, .113, .121, .125], uneven: .3 },
};

/**
 * A groom. d: (x, y, z) => how far outside the head's skin a point is (metres; the head with no hair); line: (x, y, z) => how far outside the
 * hairline (human-head.js outside(): negative inside); HC: the middle of the head; style: 'short' | 'long' | 'bun'; fem; seed; neck (how
 * thick: 1 a man's).
 * Returns { guides, style, S (the style's numbers) }: each guide { p: [[x, y, z]...], n: [[x, y, z]...] (the way out from the hair at each
 * point), s: [how far along], len, r: [the lock's radius at each point], edge (0 well inside the hairline .. 1 on it), layer (0..1: how
 * far out among the hair it lies), side (-1 | 1: which side of the parting), root: [x, y, z] }, the hairline's fine ones last.
 */
export function groomOf({ d, line, HC, style = 'short', fem = false, seed: s0 = 5, neck = 1, curl = 0 }) {
  const key = fem && style === 'short' ? 'bob' : style, S = STYLES[key]; if (!S) return null;
  let seed = (s0 * 2654435 + 12345) % 2147483647 || 7; const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const E = .0015, G = [0, 0, 0], d0 = d;
  // (over the ears the hair lies as over a pad: each hair walked round the ear's own shape, the hair had parted over it in an arch)
  if (S.to != null) d = (x, y, z) => { const qx = (abs(x) - .07) / .017, qy = (y - HC[1] + .012) / .042, qz = (z - HC[2] + .012) / .032, q = sqrt(qx * qx + qy * qy + qz * qz), v = d0(x, y, z); return q > 1.6 ? v : mn(v, (q - 1) * .017); };
  // the way out of the head at a point (the slope of d), and d there
  const grad = (x, y, z) => { const gx = d(x + E, y, z) - d(x - E, y, z), gy = d(x, y + E, z) - d(x, y - E, z), gz = d(x, y, z + E) - d(x, y, z - E), l = hyp(gx, gy, gz) || 1; G[0] = gx / l; G[1] = gy / l; G[2] = gz / l; return G; };

  // ---- what the hair rests on besides the head: the shoulders and the top of the back and chest (round shapes, as a game's hair collides
  // with capsules: the trunk is another piece, sculpted by itself, and a little bigger or smaller than this for a heavy or a slight person)
  const sw = fem ? .9 : 1, SH = [.172 * sw, HC[1] - .252, HC[2] - .022, .05], TR = [.04, HC[1] - .19, HC[2] - .03, .15 * sw, HC[1] - .24, HC[2] - .025, .034], CH = [0, HC[1] - .36, HC[2] + .002, .175 * sw, .17, .118];
  const capsule = (x, y, z, ax, ay, az, bx, by, bz, r) => { const ex = bx - ax, ey = by - ay, ez = bz - az, t = mx(0, mn(1, ((x - ax) * ex + (y - ay) * ey + (z - az) * ez) / (ex * ex + ey * ey + ez * ez))); return hyp(x - ax - ex * t, y - ay - ey * t, z - az - ez * t) - r; };
  const body = (x, y, z) => {
    if (y > HC[1] - .13) return 1;
    const ax = abs(x); let v = capsule(ax, y, z, 0, SH[1], SH[2], SH[0], SH[1], SH[2], SH[3]);
    v = mn(v, capsule(ax, y, z, TR[0], TR[1], TR[2], TR[3], TR[4], TR[5], TR[6]));
    const qx = x / CH[3], qy = (y - CH[1]) / CH[4], qz = (z - CH[2]) / CH[5], q = sqrt(qx * qx + qy * qy + qz * qz); v = mn(v, (q - 1) * CH[5]);
    return v;
  };
  const bgrad = (x, y, z) => { const gx = body(x + E, y, z) - body(x - E, y, z), gy = body(x, y + E, z) - body(x, y - E, z), gz = body(x, y, z + E) - body(x, y, z - E), l = hyp(gx, gy, gz) || 1; G[0] = gx / l; G[1] = gy / l; G[2] = gz / l; return G; };
  // the face kept clear: a round in front of it that long hair falls round and not across (as hair tucked or brushed off the face lies)
  const CL = S.clear, clear = CL ? (x, y, z) => { const qx = x / CL[0], qy = (y - HC[1] - CL[3]) / CL[1], qz = (z - HC[2] - .092) / CL[2]; return (sqrt(qx * qx + qy * qy + qz * qz) - 1) * CL[0]; } : null;

  // ---- the scalp: points spread evenly round the head (a spiral of them over a ball), each moved out from the middle to the skin
  const C = [HC[0], HC[1] + .02, HC[2] - .012];
  const scalp = (ux, uy, uz) => {
    let r0 = .045, r1 = 0; for (let r = .055; r < .17; r += .004) { if (d(C[0] + ux * r, C[1] + uy * r, C[2] + uz * r) > 0) { r1 = r; break; } r0 = r; }
    if (!r1) return null;
    for (let k = 0; k < 12; k++) { const r = (r0 + r1) / 2; if (d(C[0] + ux * r, C[1] + uy * r, C[2] + uz * r) > 0) r1 = r; else r0 = r; }
    const r = (r0 + r1) / 2; return [C[0] + ux * r, C[1] + uy * r, C[2] + uz * r];
  };
  const spread = (space, keep) => { const n = Math.round(4 * PI * .092 * .092 / (space * space)), out = [], ga = PI * (3 - sqrt(5)), ph = rnd() * 6.28;
    // (each a little off its place in the spiral: roots in the spiral's own rows showed as rows of locks, like scales)
    for (let i = 0; i < n; i++) { const uy = mx(-1, mn(1, 1 - 2 * (i + .5 + (rnd() - .5) * .9) / n)); if (uy < -.8) break; const rr = sqrt(1 - uy * uy), a = i * ga + ph + (rnd() - .5) * .9 * space / (.092 * mx(.2, rr)), p = scalp(rr * Math.sin(a), uy, rr * Math.cos(a)); if (!p) continue; const e = line(p[0], p[1], p[2]); if (keep(e, p)) out.push({ p, e }); }
    return out; };

  // ---- the way the hair is combed at a root (along the scalp). A parting: a line over the top of the head from the hairline back to the
  // crown, a little to one side; the hair lies away from it on each side, and round the back out from the crown. Else out from the crown
  // all round, swept a little to one side on top (a man's short hair). A bun: back toward it from all round
  const partX = S.part ? (rnd() < .5 ? -1 : 1) * (key === 'bob' ? .014 + .012 * rnd() : .004 * rnd()) : 0, sweep = rnd() < .5 ? -1 : 1;
  const CROWN = [partX, HC[1] + .1, HC[2] - .05], FRONT = [partX, HC[1] + .085, HC[2] + .06], BUN = [0, HC[1] + .03, HC[2] - .1], TIE = S.tie ? [HC[0] + S.tie[0], HC[1] + S.tie[1], HC[2] + S.tie[2]] : null;
  // (a ponytail's tie stands off the back of this head by the hair gathered under it: set where the style says, on a head with a flatter
  // back it had been in the skull, and the hairs held off the head never reached it)
  if (TIE) for (let k = 0; k < 40 && d(TIE[0], TIE[1], TIE[2]) < .011; k++) TIE[2] -= .002;
  const AF = S.afro, outAfro = AF ? (x, y, z) => hyp((x - HC[0] - AF[0]) / AF[3], (y - HC[1] - AF[1]) / AF[4], (z - HC[2] - AF[2]) / AF[5]) - 1 : null;
  const F = [0, 0, 0];
  const comb = (p, n) => {
    let vx, vy, vz;
    if (key === 'bun') { vx = BUN[0] - p[0]; vy = BUN[1] - p[1]; vz = BUN[2] - p[2]; }
    else if (TIE) { vx = TIE[0] - p[0]; vy = TIE[1] - p[1]; vz = TIE[2] - p[2]; }
    else if (S.part) {
      // away from the nearest point of the parting; at the front, back as well (hair off the face), and a little down everywhere
      // (the parting's line runs on forward past the hairline, so the hairs at the front lie to the side too, not forward onto the face)
      const t = mn(1, (FRONT[2] - p[2]) / (FRONT[2] - CROWN[2])), qy = FRONT[1] + (CROWN[1] - FRONT[1]) * mx(0, t), qz = FRONT[2] + (CROWN[2] - FRONT[2]) * t;
      vx = p[0] - partX; vy = p[1] - qy; vz = p[2] - qz; const l = hyp(vx, vy, vz) || 1; vx /= l; vy /= l; vz /= l;
      // (a root on the parting itself: to its own side, whichever way the nearest point of the line happens to lie)
      if (t < 1) { const w = ss(.008, .002, abs(p[0] - partX)), sd = p[0] >= partX ? 1 : -1; vx += (sd - vx) * w; vy += (-.2 - vy) * w; vz += (0 - vz) * w; }
      vz -= .5 * ss(.0, .07, p[2] - HC[2]); vy -= .25;
    } else {
      vx = p[0] - CROWN[0]; vy = p[1] - CROWN[1]; vz = p[2] - CROWN[2]; const l = hyp(vx, vy, vz) || 1; vx /= l; vy /= l; vz /= l;
      // (on top swept to one side and a little forward, the fringe to the side and not down the brow; down the sides and the back)
      const top = ss(.045, .095, p[1] - HC[1]), fr = top * ss(-.01, .06, p[2] - HC[2]); vx = vx * (1 - .75 * fr) + sweep * (.5 * top + .7 * fr); vz = vz * (1 - .95 * fr) + .22 * top * (1 - fr) - .3 * fr; vy -= .35 * (1 - top);
    }
    const dn = vx * n[0] + vy * n[1] + vz * n[2]; vx -= dn * n[0]; vy -= dn * n[1]; vz -= dn * n[2]; const l = hyp(vx, vy, vz); if (l < 1e-5) return false;
    F[0] = vx / l; F[1] = vy / l; F[2] = vz / l; return true;
  };

  // ---- one hair, walked from its root
  const STEP = key === 'short' ? .004 : .006;
  const grow = (root, e, opts = {}) => {
    const n0 = grad(root[0], root[1], root[2]).slice(); if (!comb(root, n0)) return null;
    const edge = ss(-.012, -.001, e), layer = opts.layer ?? rnd(), hy = root[1] - HC[1];
    // how long: a man's short back and sides (shorter down the sides and at the nape, shortest at its edge), every hair a little its own
    const sideK = S.side < 1 ? S.side + (1 - S.side) * ss(.045, .1, hy) : 1;
    let len = (S.len[0] + (S.len[1] - S.len[0]) * rnd()) * sideK * (opts.len ?? 1); if (S.side < 1) len *= 1 - .45 * edge * (1 - ss(.03, .085, hy));
    const lift = (S.lift * (.7 + .6 * rnd()) + (opts.lift || 0)) * (1 - .6 * edge), cl = Math.cos(lift), sl = Math.sin(lift);
    let dx = F[0] * cl + n0[0] * sl, dy = F[1] * cl + n0[1] * sl, dz = F[2] * cl + n0[2] * sl;
    // where its end is cut: a height (lower at the back than beside the face), each lock's a little its own
    // (and how far out it lies: a bob stands up off the crown a little more, and its outer hair is longer, its inner shorter, so it is cut in layers)
    const crown = 1 + (S.crown || 0) * ss(.05, .1, hy), endY = S.to == null ? -1e9 : HC[1] + S.to + (rnd() - .5) * 2 * S.ends * (opts.ends ?? 1) + (S.under ? .012 * (1 - layer) : 0), thick = S.thick * (.35 + .65 * layer) * crown * (opts.thick ?? 1);
    const p = [root.slice()], nn = [n0], ss_ = [0]; let x = root[0], y = root[1], z = root[2], s = 0, free = 0, hem = 1e9;
    // (the hair's body ends at an even line a little above where most of its ends are; below it there are only strands)
    const hemY = S.to == null ? -1e9 : HC[1] + S.to + .5 * S.ends;
    const side = root[0] >= partX ? 1 : -1;
    let tied = false, tieS = 0; const tail = S.tail ? S.tail[0] + (S.tail[1] - S.tail[0]) * rnd() : 0, ta = rnd() * PI * 2, tr = .0085 * sqrt(rnd()), tieAt = [Math.cos(ta) * tr, Math.sin(ta) * tr * .8, 0];
    if (TIE) len = 1;   // (to the tie however far: then the tail's length on from there)
    if (outAfro) len = .25;
    for (let k = 0; k < 90 && s < len; k++) {
      // toward the ground as fast as its stiffness lets it; near its root it still goes the way it was combed
      if (S.bend < 1e8 && (!TIE || tied)) { const w = STEP / S.bend, t = dy; dx += w * t * dx; dy += w * (t * t - 1); dz += w * t * dz; const l = hyp(dx, dy, dz) || 1; dx /= l; dy /= l; dz /= l; }
      if (key === 'bun') { const bx = BUN[0] - x, by = BUN[1] - y, bz = BUN[2] - z, bl = hyp(bx, by, bz); if (bl < .034) break; dx = dx * .5 + bx / bl * .5; dy = dy * .5 + by / bl * .5; dz = dz * .5 + bz / bl * .5; const l = hyp(dx, dy, dz) || 1; dx /= l; dy /= l; dz /= l; }
      // (a ponytail: to the tie over the head, then through it, each hair at its own place in the tie, and on down as the tail, back and then
      // hanging, as long as the tail is)
      if (TIE && !tied) { const bx = TIE[0] + tieAt[0] - x, by = TIE[1] + tieAt[1] - y, bz = TIE[2] + tieAt[2] - z, bl = hyp(bx, by, bz);
        if (bl < .008) { tied = true; len = s + tail; x = TIE[0] + tieAt[0]; y = TIE[1] + tieAt[1]; z = TIE[2] + tieAt[2]; dx = tieAt[0] * 8; dy = -.35; dz = -1; const l = hyp(dx, dy, dz) || 1; dx /= l; dy /= l; dz /= l; tieS = s; }
        else { dx = dx * .45 + bx / bl * .55; dy = dy * .45 + by / bl * .55; dz = dz * .45 + bz / bl * .55; const l = hyp(dx, dy, dz) || 1; dx /= l; dy /= l; dz /= l; } }
      // (an Afro: on out until it reaches its round)
      if (outAfro && s > .01 && outAfro(x, y, z) > 0) break;
      let qx = x + dx * STEP, qy = y + dy * STEP, qz = z + dz * STEP; s += STEP;
      // over the head and the hair under it: held off the skin by how much hair lies under a hair that has come this far
      const off = .0006 + thick * ss(0, S.over, s) * (1 - .5 * edge); let nx = 0, ny = 0, nz = 0, held = false;
      for (let it = 0; it < 2; it++) {
        const dd = d(qx, qy, qz) - off; if (dd >= 0 && it) break;
        if (dd < .03) { const g = grad(qx, qy, qz); nx = g[0]; ny = g[1]; nz = g[2]; }
        if (dd < 0) { qx -= dd * nx; qy -= dd * ny; qz -= dd * nz; const dn = dx * nx + dy * ny + dz * nz; if (dn < 0) { dx -= dn * nx; dy -= dn * ny; dz -= dn * nz; } held = true; }
        else { if (S.lay && dd < .012) { const dn = dx * nx + dy * ny + dz * nz; if (dn > 0) { const w = S.lay * dn; dx -= w * nx; dy -= w * ny; dz -= w * nz; } } break; }   // (brushed down: short hair lies along the head)
      }
      const bd = body(qx, qy, qz) - off * .6 - .002; if (bd < 0) { const g = bgrad(qx, qy, qz); qx -= bd * g[0]; qy -= bd * g[1]; qz -= bd * g[2]; const dn = dx * g[0] + dy * g[1] + dz * g[2]; if (dn < 0) { dx -= dn * g[0]; dy -= dn * g[1]; dz -= dn * g[2]; } nx = g[0]; ny = g[1]; nz = g[2]; held = true;
        // (on the shoulders it ends soon: it rests there, it does not run on out along them)
        if (S.rest) len = mn(len, s + S.rest * (.4 + rnd())); }
      if (clear && s > .012) { const cd = clear(qx, qy, qz) - .004 * layer; if (cd < 0) { const gx = clear(qx + E, qy, qz) - clear(qx - E, qy, qz), gy = clear(qx, qy + E, qz) - clear(qx, qy - E, qz), gz = clear(qx, qy, qz + E) - clear(qx, qy, qz - E), gl = hyp(gx, gy, gz) || 1, w = -cd * ss(.012, .03, s);
        qx += gx / gl * w; qy += gy / gl * w; qz += gz / gl * w; const dn = (dx * gx + dy * gy + dz * gz) / gl; if (dn < 0) { dx -= dn * gx / gl; dy -= dn * gy / gl; dz -= dn * gz / gl; } } }
      // (a bob's ends turned under: over its last few centimetres each hair curves in toward the neck, as a bob is blow-dried round a brush;
      // hanging straight to a cut, its edge had been the rim of a helmet)
      if (S.under) { const left = qy - (endY - (S.toZ || 0) * (qz - HC[2])), w = S.under * ss(.04, .005, left) * STEP / .012; let ix = -qx, iz = HC[2] - .02 - qz; const il = hyp(ix, iz) || 1; dx += ix / il * w; dz += iz / il * w; dy -= .3 * w; }
      { const l = hyp(dx, dy, dz) || 1; dx /= l; dy /= l; dz /= l; }
      // (the way out from the hair there: off the head where it lies on it, else away from the neck's middle line)
      if (!nx && !ny && !nz) { nx = qx; nz = qz - (HC[2] - .02); const l = hyp(nx, nz) || 1; nx /= l; nz /= l; ny = 0; }
      free = held ? 0 : free + STEP;
      if (qy < endY - (S.toZ || 0) * (qz - HC[2]) && s > .02) break;
      x = qx; y = qy; z = qz; p.push([x, y, z]); nn.push([nx, ny, nz]); ss_.push(s);
      if (hem > 1e8 && y < hemY - (S.toZ || 0) * (z - HC[2])) hem = s;
    }
    if (p.length < 3) return null;
    if (TIE && !tied) return null;   // (a hair that never reached the tie: none)
    // (curls: each lock a ringlet round the way it was walked, a turn every few centimetres, wider the curlier (an Afro's locks stay straight:
    // its body is one round, its strands coil on their own, human-strands.js). Coily hair in
    // tight small coils. From a centimetre or so out from the root, so the roots stay on the scalp; pushed back off the head where a turn
    // took it in. Hair that only waves, a long slow wave)
    if (curl > .25 && !outAfro) {
      const cu = curl, A = (.002 + .009 * ss(.25, .8, cu)) * (.75 + .5 * rnd()), P = (cu > .8 ? .016 : .055 - .03 * ss(.4, .8, cu)) * (.8 + .4 * rnd()), ph = rnd() * PI * 2;
      for (let i = 1; i < p.length; i++) {
        const a0 = p[i - 1], b0 = p[i], tx = b0[0] - a0[0], ty = b0[1] - a0[1], tz = b0[2] - a0[2], n = nn[i];
        let bx = ty * n[2] - tz * n[1], by = tz * n[0] - tx * n[2], bz = tx * n[1] - ty * n[0]; const bl = hyp(bx, by, bz) || 1; bx /= bl; by /= bl; bz /= bl;
        const w = A * ss(.008, .03, ss_[i]), f = ss_[i] / P * PI * 2 + ph, c = Math.cos(f) * w, sn = Math.sin(f) * w;
        b0[0] += bx * c + n[0] * sn; b0[1] += by * c + n[1] * sn; b0[2] += bz * c + n[2] * sn;
        const dd = d(b0[0], b0[1], b0[2]) - .0008; if (dd < 0) { const g = grad(b0[0], b0[1], b0[2]); b0[0] -= dd * g[0]; b0[1] -= dd * g[1]; b0[2] -= dd * g[2]; }
      }
    }
    const L = ss_[ss_.length - 1], lock = S.lock * (1 - (S.uneven || .2) + 2 * (S.uneven || .2) * rnd()) * (opts.lock ?? 1);   // (each lock its own thickness: a bob's more so, or its body is one smooth shell)
    // the lock's radius: thin where it leaves the scalp (no step at the root), full along it, tapering to its tip
    // (its body ends a little before its hairs do, still thick: the last of it is strands alone. Tapered to a point, the ends of long
    // hair had hung like drips of wax)
    const cutAt = S.to != null ? (curl > .55 ? L - .008 : mn(hem, L)) : TIE ? L * .9 : outAfro ? L : L * (.55 + .2 * rnd()), short = .35 + .65 * ss(.012, .045, L);   // (a short hair's lock is a thin one: clipped sides are a thin coat)
    // (and it starts a centimetre or two from its root: nearer, the coat of hair over the scalp is the hair's body (human-head.js). A lock
    // a couple of millimetres thick is finer than the grid its shape is measured on, and came out in blocks)
    const r = ss_.map(v => lock * short * ss(.008, .03, v) * (1 - (S.to != null ? (curl > .55 ? .85 : .45) : outAfro ? .25 : TIE ? .5 : .8) * ss(S.to != null ? cutAt - .03 : TIE ? cutAt - .06 : cutAt * .45, cutAt, v)) * (1 - .8 * edge));
    if (TIE) for (let i = 0; i < r.length; i++) if (ss_[i] > tieS) r[i] *= .75 + .5 * ss(tieS, tieS + .02, ss_[i]) - .6 * ss(L * .7, L, ss_[i]);   // (gathered tight at the tie, then the tail's locks, thinning to its end)
    return { p, n: nn, s: ss_, len: L, r, body: cutAt, edge, layer, side, root: root.slice() };
  };

  // ---- the guides: one a root; where the walk came to nothing, none
  const guides = [];
  for (const q of spread(S.space, e => e < -.0015 && (e < -.012 || rnd() < .25 + .75 * ss(-.0015, -.012, e)))) { const g = grow(q.p, q.e); if (g) guides.push(g); }
  if (guides.length < 30) return null;
  // the hairline's own fine hairs: many more roots in the last centimetre inside it, each a short thin hair lying the way the hair goes,
  // so the hair starts as a few hairs on the skin and thickens (a bun's and long hair's are drawn back with the rest: longer)
  const fine = [];
  for (const q of spread(.0025, e => e < .0005 && e > -.012 && rnd() < .15 + .85 * ss(-.012, -.001, e))) {
    const g = grow(q.p, q.e, { len: key === 'short' ? .5 + .3 * rnd() : .05 + .07 * rnd(), lock: .35, thick: .5, layer: rnd() * .5 }); if (g) { g.fine = true; fine.push(g); }
  }
  return { guides: guides.concat(fine), style: key, S, partX, body, HC: HC.slice(), curl, tie: TIE };
}

/**
 * The hair's body: a groom's locks as tubes melted together (not its fine hairs), a shape to sculpt with the head. Returns { field, lo, hi }
 * (field: (x, y, z) => metres outside it), measured once on a grid of 4 mm and read between its points.
 */
export function groomBody(g, { cell = .004, melt = g.S.melt || .0045 } = {}) {
  const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9], PAD = .008;
  const body = g.guides.filter(q => !q.fine);
  for (const q of body) for (let k = 0; k < q.p.length; k++) for (let a = 0; a < 3; a++) { lo[a] = mn(lo[a], q.p[k][a] - q.r[k] - PAD); hi[a] = mx(hi[a], q.p[k][a] + q.r[k] + PAD); }
  const nx = Math.ceil((hi[0] - lo[0]) / cell) + 1, ny = Math.ceil((hi[1] - lo[1]) / cell) + 1, nz = Math.ceil((hi[2] - lo[2]) / cell) + 1, FAR = Math.fround(PAD), V = new Float32Array(nx * ny * nz).fill(FAR);
  // (each lock by itself first, the nearest of its own pieces; then melted into the rest. Its pieces melted into each other one by one
  // had swollen it at every joint: a lock like a string of beads)
  const T = new Float32Array(nx * ny * nz).fill(FAR), touched = [];
  for (const q of body) { for (let k = 0, e; k < q.p.length - 1; k = e) {
    e = mn(q.p.length - 1, k + 2);   // (two steps of the walk at a time: a lock bends little in a centimetre)
    if (q.s[k] >= q.body) break; if (q.r[e] < .0016) continue;
    const a = q.p[k], b = q.p[e], ra = q.r[k], rb = q.r[e], R = mx(ra, rb) + FAR, ex = b[0] - a[0], ey = b[1] - a[1], ez = b[2] - a[2], e2 = ex * ex + ey * ey + ez * ez || 1e-12;
    const i0 = mx(0, Math.floor((mn(a[0], b[0]) - R - lo[0]) / cell)), i1 = mn(nx - 1, Math.ceil((mx(a[0], b[0]) + R - lo[0]) / cell)), j0 = mx(0, Math.floor((mn(a[1], b[1]) - R - lo[1]) / cell)), j1 = mn(ny - 1, Math.ceil((mx(a[1], b[1]) + R - lo[1]) / cell)), k0 = mx(0, Math.floor((mn(a[2], b[2]) - R - lo[2]) / cell)), k1 = mn(nz - 1, Math.ceil((mx(a[2], b[2]) + R - lo[2]) / cell));
    for (let kk = k0; kk <= k1; kk++) for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const x = lo[0] + i * cell - a[0], y = lo[1] + j * cell - a[1], z = lo[2] + kk * cell - a[2]; let t = (x * ex + y * ey + z * ez) / e2; t = t < 0 ? 0 : t > 1 ? 1 : t;
      const qx = x - ex * t, qy = y - ey * t, qz = z - ez * t, q2 = qx * qx + qy * qy + qz * qz; if (q2 >= R * R) continue;
      const v = sqrt(q2) - (ra + (rb - ra) * t), at = (kk * ny + j) * nx + i; if (v < T[at]) { if (T[at] === FAR) touched.push(at); T[at] = v; }
    }
  }
    for (const at of touched) { const v = T[at], o = V[at], h = melt - abs(o - v); V[at] = h > 0 ? (o < v ? o : v) - h * h / melt * .25 : o < v ? o : v; T[at] = FAR; }
    touched.length = 0;
  }
  const field = (x, y, z) => {
    const fx = (x - lo[0]) / cell, fy = (y - lo[1]) / cell, fz = (z - lo[2]) / cell; if (fx < 0 || fy < 0 || fz < 0 || fx >= nx - 1 || fy >= ny - 1 || fz >= nz - 1) return FAR;
    const i = Math.floor(fx), j = Math.floor(fy), k = Math.floor(fz), u = fx - i, v = fy - j, w = fz - k, at = (k * ny + j) * nx + i, a2 = at + nx * ny;
    const c00 = V[at] + (V[at + 1] - V[at]) * u, c10 = V[at + nx] + (V[at + nx + 1] - V[at + nx]) * u, c01 = V[a2] + (V[a2 + 1] - V[a2]) * u, c11 = V[a2 + nx] + (V[a2 + nx + 1] - V[a2 + nx]) * u;
    const c0 = c00 + (c10 - c00) * v, c1 = c01 + (c11 - c01) * v, f = c0 + (c1 - c0) * w;
    // (toward the line where the hair's body ends it thins away to nothing, the thick of each lock lasting longest: the hair ends in the
    // points of its locks, each at its own height, and below them the locks are strands alone. Cut off at the line, however unevenly, its
    // end was the edge of a slab: a hem with a lip that caught the light)
    // (an Afro: its outside the round it was combed out to, a little inside where its locks end, so its strands' coils stand out of it, and
    // softly lumpy as a real one's outline is (smooth, on WebGL with no strands it was a bowl): the locks' own rounded ends had made it a pile of beads)
    if (AF) return mx(f, (hyp((x - g.HC[0] - AF[0]) / AF[3], (y - g.HC[1] - AF[1]) / AF[4], (z - g.HC[2] - AF[2]) / AF[5]) - 1) * AF[3] + .006 - .0035 * lumps(x * 55, y * 55, z * 55));
    if (hemY < -1e8) return f;
    const e = y - (hemY - toZ * (z - g.HC[2]) + rag * (.0015 * Math.sin(x * 61 + z * 37) + .001 * Math.sin(x * 173 - z * 131 + 1.3))), t = e > feather ? 0 : e < 0 ? 1 : 1 - e / feather;
    return mx(f + thin * t * t * (3 - 2 * t), -e);
  };
  // (the body ends a few centimetres above where the hair does, so its last part is strands alone (not curls: their ringlets go on to their
  // ends; a fringe of strands under them read as frizz): ended at the strands' own ends, its thinning
  // locks showed as dark teeth between them)
  const AF = g.S.afro, hemY = g.S.to == null || g.curl > .55 ? -1e9 : g.HC[1] + g.S.to + .5 * g.S.ends + (g.S.bare ?? .03), toZ = g.S.toZ || 0, feather = g.S.feather || .04, thin = g.S.thin || .0065, rag = g.S.rag || 1;
  g.field = field;   // (kept with the groom: the strips and strands are laid on this surface)
  if (hemY > -1e8 && g.S.fade) g.hem = [hemY, toZ, g.S.fade, feather];   // (and where its body ends, and over how much of it the body dissolves into its strands, fade: human.js. Only where the strands hang
  // well past the body, long hair: a bob's strands end just under it, and there the holes showed)
  return { field, lo, hi };
}

// the groom of the head being sculpted, kept from the making of its body to the growing of its strips and strands (the same job, one after
// the other: human-shapes.js sculpt)
let LAST = null;
export const groomKeep = (key, g) => { LAST = g ? { key, g } : null; return g; };
export const groomKept = key => LAST && LAST.key === key ? LAST.g : null;
/** The text of all of this, for the sculpting's version stamp. */
export const GROOM_STAMP = [groomOf, groomBody].map(String).join('') + JSON.stringify(STYLES);

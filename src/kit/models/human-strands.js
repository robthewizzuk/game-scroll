// A real face's head of hair as strands, the way films and the newest games draw it (a groom): thousands of single strands, each a
// thin ribbon that always turns to face the camera (hd3d-gpu.js gpuMaterials.strands, WebGPU), grown in clumps along the ways the hair
// is combed (human-hair.js hairGuides) and standing off the sculpted hair under them, which stays as the dense middle of the hair.
// What makes hair read as hair and not as a helmet is all here: the outline breaks up into strands, the hair has depth (the strands
// deep in it are in the shade of those over them, worked out from how many lie between each point and the open air), locks gather
// toward their tips, a few strays stand out of the line, and every strand is its own length and a little its own colour (grey hair is
// white strands among dark ones, as real grey hair is, not one grey). How a hair curls is its own: straight, wavy, curly or coily
// (tight coils standing off the scalp, as Afro-textured hair grows). Worked out with the head in the sculpting job (human-shapes.js:
// off the main thread, saved with it), in plain numbers; human.js colours it (strandsOn) and puts it on the head's bones.
// Kit use only.
import { HC, AFRO, beardArea, mouthAt, lipLine } from './human-head.js';
import { ss } from './field.js';
import { hairGuides } from './human-hair.js';

const abs = Math.abs, mn = Math.min, mx = Math.max, PI = Math.PI, hyp = Math.hypot, f0 = r => mn(1, r / .05);
/** How a hair curls: 0 straight .. 1 coily. The names a game can give (human({ hairTexture })). */
export const CURLS = { straight: 0, wavy: .35, curly: .7, coily: 1 };

/**
 * A head of hair's strands (or null: too little hair). head: the head's piece; style: 'short' (a woman's: a bob), 'long', 'bun', 'curly' or
 * 'afro'; fem; curl: 0 (straight) .. 1 (coily); budget: about how many points (two corners each) all the strands have between them.
 * Returns { P (each point's place on the strand's middle line, twice: the two corners of the ribbon), N (16 bits: the way the hair there faces,
 * square to the strand), T (the way along the strand, and how far out the corner stands from the middle line: + or -), U (u: the strand's own number for dropping it further off,
 * v: 0 at the root .. 1 at the tip), at (the head's point whose colour and bones it takes), dim (8 bits, 200 = as that colour: shade, the
 * hair's own shade inside it and at the roots), pig (8 bits: each strand's own number, which human.js turns to a white strand of a grey head
 * or not), I (triangles), strands (how many) }.
 */
export function hairStrands(head, { style = 'short', fem = false, curl = 0, groom = null, more = null, budget = style === 'afro' ? 150000 : groom ? 240000 : 90000, seed: s0 = 11 } = {}) {
  const afro = style === 'afro', curly = style === 'curly', long = style === 'long', coils = curl > .8, grown = !!groom;
  const g = hairGuides(head, { style: afro || curly ? 'short' : style, fem, space: long ? .0062 : .0058, edgeSpace: coils ? .0045 : .0032, seed: s0, groom });
  if (!g) return null;
  const { cards, rnd } = g, bodyF = g.field || null;
  // each guide's middle line, measured: its points, the ways they face and lie, and how far along each is
  const lines = cards.map(c => {
    const sp = c.spine, L = sp.length, p = [], n = [], cum = [0];
    // (a grown lock, human-groom.js: its middle line and its radius along it, which the strands are grown round)
    for (let k = 0; k < L; k++) { const q = grown ? sp[k].c : sp[k].p; p.push(q); n.push(sp[k].n); if (k) cum.push(cum[k - 1] + hyp(q[0] - p[k - 1][0], q[1] - p[k - 1][1], q[2] - p[k - 1][2])); }
    // (a grown lock's strands go round its middle line by the way the hair faces there, so that way is carried along the lock, turning only
    // slowly toward the surface's own: point by point it tipped this way and that, and a strand out at the lock's side went with it in kinks)
    if (grown) for (let k = 1; k < L; k++) {
      const a = p[k - 1], b = p[k], o = n[k - 1], w = n[k]; let tx = b[0] - a[0], ty = b[1] - a[1], tz = b[2] - a[2]; const tl = hyp(tx, ty, tz) || 1; tx /= tl; ty /= tl; tz /= tl;
      let mx_ = o[0] + (w[0] - o[0]) * .15, my = o[1] + (w[1] - o[1]) * .15, mz = o[2] + (w[2] - o[2]) * .15; const dn = mx_ * tx + my * ty + mz * tz; mx_ -= dn * tx; my -= dn * ty; mz -= dn * tz;
      const ml = hyp(mx_, my, mz); n[k] = ml > 1e-6 ? [mx_ / ml, my / ml, mz / ml] : o;
    }
    return { c, p, n, cum, rr: grown ? sp.map(q => q.r) : null, len: cum[L - 1], at: sp.map(q => q.at), skin: sp.map(q => !!q.skin), lies: !!sp[L - 1].lies, wave: rnd() * PI * 2, lean: rnd() - .5, puff: rnd(), tone: .8 + .34 * rnd() };
  });
  // a point d along a line (on past its end the way it was going): its place, the way the hair faces, along and across
  const Q = { p: [0, 0, 0], n: [0, 0, 0], t: [0, 0, 0], s: [0, 0, 0], at: 0, skin: false, r: 0 };
  const along = (l, d) => {
    const { p, n, cum } = l, L = p.length; let k = 0; while (k < L - 2 && cum[k + 1] < d) k++;
    const span = (cum[k + 1] - cum[k]) || 1e-6, f = (d - cum[k]) / span, a = p[k], b = p[k + 1], na = n[k], nb = n[k + 1];
    let tx = b[0] - a[0], ty = b[1] - a[1], tz = b[2] - a[2]; const tl = hyp(tx, ty, tz) || 1; tx /= tl; ty /= tl; tz /= tl;
    for (let q = 0; q < 3; q++) { Q.p[q] = a[q] + (b[q] - a[q]) * f; Q.n[q] = na[q] + (nb[q] - na[q]) * mn(1, mx(0, f)); }
    let nx = Q.n[0], ny = Q.n[1], nz = Q.n[2]; const dn = nx * tx + ny * ty + nz * tz; nx -= dn * tx; ny -= dn * ty; nz -= dn * tz; const nl = hyp(nx, ny, nz) || 1;
    Q.n[0] = nx / nl; Q.n[1] = ny / nl; Q.n[2] = nz / nl; Q.t[0] = tx; Q.t[1] = ty; Q.t[2] = tz;
    Q.s[0] = ty * Q.n[2] - tz * Q.n[1]; Q.s[1] = tz * Q.n[0] - tx * Q.n[2]; Q.s[2] = tx * Q.n[1] - ty * Q.n[0];
    Q.at = l.at[f < .5 ? k : k + 1]; Q.skin = l.skin[f < .5 ? k : k + 1]; if (l.rr) Q.r = l.rr[k] + (l.rr[k + 1] - l.rr[k]) * mn(1, mx(0, f)); return Q;
  };

  // ---- how the hair is: how far it stands off the sculpted hair, how its locks gather, how it curls and waves
  const volume = afro ? .004 : curly ? .009 : long ? .0075 : fem ? .007 : .0065;   // (how far the outermost strands stand off it, metres)
  const clump = .55 + .25 * (1 - curl), CR = .0004 + .0016 * curl * curl, CP = .022 - .017 * curl;   // (curl: a coil's radius and its length a turn)
  const waveA = curl > .2 && curl < .8 ? .0035 * ss(.2, .45, curl) : 0, waveL = .045;
  const SEG = curl > .55 ? mn(.0045, CP / 5) : .0065;   // (a point every few millimetres, more round a coil)
  const total = lines.reduce((a, l) => a + (l.c.edge ? 0 : l.len), 0) || 1, per = mx(5, mn(64, Math.round(budget * (afro ? .15 : .85) * SEG / (total * (coils ? .5 : 1)))));
  const strands = [];
  for (const l of lines) {
    // (a grown lock's end: more strands over its last part alone, all round it and through it, so where its body stops the lock goes on as
    // a brush of hairs, each ending at its own length)
    const c = l.c, edge = !!c.edge; if (grown && !edge) continue;   // (a grown head's strands are grown below, each from its own root)
    const K = edge ? (coils ? 2 : 3) : per, KT = 0;
    for (let j = 0; j < K + KT; j++) {
      const tipS = j >= K, d0 = tipS ? mx(0, mn(c.body ?? l.len, l.len) - .025 - .05 * rnd()) : 0;
      const a = (rnd() * 2 - 1), u = edge ? .2 * rnd() : rnd() ** .8, stray = !edge && rnd() < (grown ? .03 : .045), ph = rnd() * PI * 2, cr = CR * (.6 + .8 * rnd()), cp = CP * (.75 + .5 * rnd());
      // (round a grown lock: which way out from its middle a strand lies, most of them on the side that shows, and how far out, a few beyond
      // its surface; and no hair is a ruled line: each wanders a millimetre or so either way along its length, its own way)
      const th = grown ? (rnd() * 2 - 1) * (tipS ? PI : 1.9) : 0, rho = grown ? (tipS ? .3 + .8 * rnd() : 1.02 + .35 * u * u) : 0, ws = Math.sin(th), wc = Math.cos(th);
      const wa = grown ? (.0005 + .0011 * rnd()) * (1 + curl) : 0, wl = .03 + .05 * rnd(), wp = rnd() * 6.28, wq = rnd() * 6.28, hOver = .0023 + .003 * u * u * u + (stray ? .003 : 0);
      // (each strand its own length: a lock's strands end at different places, so its end is a soft brush, not a cut)
      // (coily hair's first hairs at the hairline short and tight, as it grows: long ones had lain on the forehead as loose squiggles)
      let L = mx(.004, (edge ? l.len * (.5 + .5 * rnd()) : l.len * (.72 + .36 * rnd())) * (stray ? 1.25 : 1) * (coils ? .55 + .45 * rnd() : 1));
      if (coils && edge) L = mn(L, .0045 + .002 * rnd());
      // (a lock whose ends lie on the forehead ends where it does: on past it, the longer strands and the strays had hung over the brow)
      if (l.lies) L = mn(L, l.len);
      if (tipS) L = l.len * (.9 + .24 * rnd());
      const n = mx(3, mn(28, Math.ceil((L - d0) / SEG) + 1)), W = c.wide * (edge ? .6 : .75), pts = [];
      let fx = 0, fy = 0, fz = 0;   // (the wander of a frizzy or stray strand, built up along it)
      const ups = [];
      for (let k = 0; k < n; k++) {
        const d = d0 + (L - d0) * k / (n - 1), f = d / L, q = along(l, d), root = tipS ? 1 : ss(0, edge ? .003 : .009, d);
        let across = a * W * (1 - clump * f ** 1.4) + waveA * Math.sin(d / waveL * PI * 2 + l.wave) * root;
        // (deep in the hair or near its top; a root sinks into the sculpted hair, so where a strand starts never shows. Coily hair stands up off it)
        let lift = edge ? (q.skin ? .00015 : .0004 + .0012 * u) : -.0012 + (.0012 + volume * u * (.35 + 1.3 * l.puff)) * root;
        if (grown && !edge) { const R = mx(q.r, .0012) * rho + .0009, wv = wa * root; across = R * ws + wv * Math.sin(d / wl * 6.28 + wp) + waveA * Math.sin(d / waveL * PI * 2 + l.wave) * root; lift = -.0008 + (.0008 + R * wc) * root + wv * Math.sin(d / wl * 5.1 + wq); }
        else if (grown) { across = a * .0022 * (1 - .5 * f); lift = .0002 + .0009 * u * root; }
        if (coils && !edge) lift += volume * .6 * root * (1 - f * .3);
        const cu = cr * root * (coils && edge ? .55 : 1), ca = ph + d / cp * PI * 2;
        if (stray && grown) lift += .006 * f * f;   // (a stray hair of grown hair stands off it and goes its lock's way: wandering by chance at each point it was a crack down the hair)
        else if (stray) { lift += .01 * f * f; fx += (rnd() - .5) * .0016 * f; fy += (rnd() - .5) * .0016 * f; fz += (rnd() - .5) * .0016 * f; }
        else if (curl > .3) { const z = .0005 * curl * f; fx += (rnd() - .5) * z; fy += (rnd() - .5) * z; fz += (rnd() - .5) * z; }
        let x = q.p[0] + q.n[0] * lift + q.s[0] * across + (q.s[0] * Math.cos(ca) + q.n[0] * Math.sin(ca)) * cu + fx;
        let y = q.p[1] + q.n[1] * lift + q.s[1] * across + (q.s[1] * Math.cos(ca) + q.n[1] * Math.sin(ca)) * cu + fy;
        let z = q.p[2] + q.n[2] * lift + q.s[2] * across + (q.s[2] * Math.cos(ca) + q.n[2] * Math.sin(ca)) * cu + fz;
        // (a grown head of hair: its strands lie on the surface of its body, each at its own height over it; where they leave the scalp, and
        // past the body's ends, they are where they grew)
        let up = 0;
        if (bodyF && !edge && !tipS && root > 0) { const want = (-.0004 + hOver) * root; for (let it = 0; it < 4; it++) { const fv = bodyF(x + q.n[0] * up, y + q.n[1] * up, z + q.n[2] * up); if (fv >= want || fv > .0075) break; up += (want - fv) * root; } }
        ups.push(up);
        pts.push([x, y, z, q.n[0], q.n[1], q.n[2], q.at, f]);
      }
      // (how far each point was moved out, evened along the strand: each moved by itself, the strand went up and down from point to point
      // over a body that is not smooth, and every other piece of it caught the light: rows of bright dashes over dark hair)
      if (bodyF && !edge && !tipS) {
        for (let pass = 0; pass < 3; pass++) { let prev = ups[0]; for (let k = 1; k < n - 1; k++) { const v = ups[k]; ups[k] = mx(v * .6, (prev + 2 * v + ups[k + 1]) / 4); prev = v; } }
        for (let k = 0; k < n; k++) { const P = pts[k], m = ups[k]; P[0] += P[3] * m; P[1] += P[4] * m; P[2] += P[5] * m; }
      }
      strands.push({ pts, u, edge, r: (edge ? .000035 : .00006) * (.8 + .4 * rnd()), shade: (.9 + .2 * rnd()) * (edge ? 1 : l.tone), pig: Math.floor(rnd() * 256) });
    }
  }
  // ---- a grown head of hair (human-groom.js), as game engines draw a groom (Unreal's, TressFX's follow hairs, and the open three.js and
  // WebGPU hair systems): every strand has a root of its own in the scalp, near a guide's, and goes the way the three guides nearest it go,
  // each weighted by how near it is (not across a parting: a strand blending both sides would hang down the parting line). Toward its tip it
  // gathers to the nearest guide (clumping, 1 - e^-a·u), so the hair falls in locks; a little frizz grows along it. Then it is laid at its own
  // height over the hair's body. Before, a few strands went round each guide in a tube, and the hair read as a shell of strings
  if (grown) {
    const G = lines.filter(l => !l.c.edge && l.len > .004);
    if (G.length) {
      const GC = .012, gm = new Map(), gk = (x, y, z) => ((Math.floor(x / GC) + 512) * 1024 + Math.floor(y / GC) + 512) * 1024 + Math.floor(z / GC) + 512;
      for (const l of G) { const k = gk(l.p[0][0], l.p[0][1], l.p[0][2]); let c = gm.get(k); if (!c) gm.set(k, c = []); c.push(l); }
      const near = (x, y, z, side, out) => {
        out.length = 0; const i = Math.floor(x / GC), j = Math.floor(y / GC), k = Math.floor(z / GC);
        for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (let c = -1; c <= 1; c++) {
          const cell = gm.get(((i + a + 512) * 1024 + j + b + 512) * 1024 + k + c + 512); if (!cell) continue;
          for (const l of cell) { if (side && l.c.side && l.c.side !== side) continue; const r = l.p[0], d = hyp(r[0] - x, r[1] - y, r[2] - z); if (out.length < 3 || d < out[2].d) { out.push({ l, d }); out.sort((p, q) => p.d - q.d); if (out.length > 3) out.pop(); } }
        }
        return out;
      };
      const meanLen = G.reduce((a, l) => a + l.len, 0) / G.length, NMAX = afro ? 28 : coils ? 22 : long ? 18 : 14, SEGG = mx(SEG, meanLen / (NMAX - 1));
      const ptsPer = mn(NMAX, mx(4, Math.ceil(meanLen * .92 / SEGG) + 1)), count = Math.round(budget * .9 / ptsPer), nb = [], sp = [[0, 0, 0]];
      // (and as many again over the last part of hair that hangs past its body: there the strands are all the hair there is, so it needs them
      // thicker than near the scalp, where the body under them is the hair's dense middle, and less gathered into their locks. Real hair is about a
      // hundred thousand hairs: a few thousand drawn there, thin and bunched, had read as a fringe hung under a helmet)
      // (an Afro's: its whole outside. Its body is one smooth round (human-groom.js); the coils that make it an Afro are these, its last few
      // centimetres of every lock standing out of it in tight springs, a soft fuzz round it as a real one has)
      const hangs = afro ? G : G.filter(l => (l.c.body ?? l.len) < l.len - .02), TN = afro ? 16 : 12, tips = hangs.length ? Math.round(budget * (afro ? .8 : .7) / TN) : 0;
      for (let i = 0; i < count + tips; i++) {
        const tip = i >= count, l0 = tip ? hangs[Math.floor(rnd() * hangs.length)] : G[Math.floor(rnd() * G.length)], q0 = along(l0, 0), rr = Math.sqrt(rnd()) * GC * .62, ra = rnd() * PI * 2;
        const ox = q0.s[0] * Math.cos(ra) * rr + q0.t[0] * Math.sin(ra) * rr, oy = q0.s[1] * Math.cos(ra) * rr + q0.t[1] * Math.sin(ra) * rr, oz = q0.s[2] * Math.cos(ra) * rr + q0.t[2] * Math.sin(ra) * rr;
        const root = [l0.p[0][0] + ox, l0.p[0][1] + oy, l0.p[0][2] + oz];
        near(root[0], root[1], root[2], l0.c.side, nb); if (!nb.length) continue;
        let wsum = 0; for (const e of nb) { e.w = 1 / (e.d * e.d + 2e-5); wsum += e.w; } for (const e of nb) e.w /= wsum;
        // (curls: a strand goes round with its own lock's ringlet alone; between three locks each turning its own way the turns cancelled,
        // and the hair under curls hung straight as frizz)
        if (curl > .55 && !afro) { for (const e of nb) e.w = 0; nb[0].w = 1; }
        const lens = nb.reduce((a, e) => a + e.w * e.l.len, 0), L = mx(.006, lens * (tip ? .9 + .16 * rnd() : .8 + .26 * rnd())), own = nb[0].l;
        const d0 = tip ? mx(0, afro ? L - .022 - .012 * rnd() : (own.c.body ?? lens) - .15 - .04 * rnd()) : 0; if (d0 > L - .015) continue;
        const n = tip ? TN : mn(NMAX, mx(4, Math.ceil(L / SEGG) + 1)), u = rnd(), stray = rnd() < (groom?.S?.stray ?? .025), cl = (.45 + .4 * rnd()) * (1 - .5 * curl) * (tip ? afro ? .3 : .55 : 1), ca = 2.5 + 2.5 * rnd();
        // (curly and coily hair: each strand its own small coil round the way its lock goes, where it has the points for one: a turn needs four)
        const fuzz = afro && tip, coil = fuzz ? .0022 * (.7 + .6 * rnd()) : (curl > .55 || afro) && SEGG < CP / 3.5 ? CR * (.7 + .6 * rnd()) * (afro ? 1.3 : 1) : 0, cpS = (fuzz ? .008 : CP) * (.75 + .5 * rnd()), cph = rnd() * 6.28;
        const hOver = -.0006 + .0042 * u * u + (stray ? .003 : 0), fa = (.0006 + .0012 * rnd()) * (1 + curl), fl = .03 + .05 * rnd(), fp = rnd() * 6.28, fq = rnd() * 6.28, pts = [], ups = [];
        for (let k = 0; k < n; k++) {
          const d = d0 + (L - d0) * k / (n - 1), f = d / L, root1 = tip ? ss(d0, d0 + .02, d) : ss(0, .009, d);
          let x = root[0], y = root[1], z = root[2], nx = 0, ny = 0, nz = 0;
          for (let e = 0; e < nb.length; e++) { const l = nb[e].l, q = along(l, d * l.len / lens), w = nb[e].w, r = l.p[0];
            x += (q.p[0] - r[0]) * w; y += (q.p[1] - r[1]) * w; z += (q.p[2] - r[2]) * w; nx += q.n[0] * w; ny += q.n[1] * w; nz += q.n[2] * w; if (e === 0) { sp[0][0] = q.p[0]; sp[0][1] = q.p[1]; sp[0][2] = q.p[2]; } }
          // (clumped toward the nearest guide's middle line, more toward the tip; a lock keeps a little width of its own)
          const c = cl * (1 - Math.exp(-ca * f)) * root1; x += (sp[0][0] - x) * c; y += (sp[0][1] - y) * c; z += (sp[0][2] - z) * c;
          const nl = hyp(nx, ny, nz) || 1; nx /= nl; ny /= nl; nz /= nl;
          const q = along(own, d * own.len / lens), wv = fa * f * f, wave = waveA * Math.sin(d / waveL * PI * 2 + own.wave) * root1;
          const cu = coil * ss(0, .004, d) * root1, cA = cph + d / cpS * 6.28;
          const sx = q.s[0], sy = q.s[1], sz = q.s[2], fs = wv * Math.sin(d / fl * 6.28 + fp) + wave + cu * Math.cos(cA), fn = wv * Math.sin(d / fl * 5.1 + fq) + (stray ? .006 * f * f : 0) + cu * Math.sin(cA);
          x += sx * fs + nx * fn; y += sy * fs + ny * fn; z += sz * fs + nz * fn;
          let up = 0;
          if (bodyF && root1 > 0) { const want = hOver * root1 - .0008 * (1 - root1); for (let it = 0; it < 4; it++) { const fv = bodyF(x + nx * up, y + ny * up, z + nz * up); if (fv >= want || fv > .0075) break; up += (want - fv); } }
          ups.push(up); pts.push([x, y, z, nx, ny, nz, q.at, f]);
        }
        if (bodyF) {
          for (let pass = 0; pass < 3; pass++) { let prev = ups[0]; for (let k = 1; k < n - 1; k++) { const v = ups[k]; ups[k] = mx(v * .6, (prev + 2 * v + ups[k + 1]) / 4); prev = v; } }
          for (let k = 0; k < n; k++) { const P = pts[k], m = ups[k]; P[0] += P[3] * m; P[1] += P[4] * m; P[2] += P[5] * m; }
        }
        strands.push({ pts, u, edge: false, r: .00006 * (.75 + .5 * rnd()) * (tip ? 2.1 : 1), shade: (.88 + .24 * rnd()) * own.tone, pig: Math.floor(rnd() * 256), open: tip });
      }
    }
  }
  // coily or curly hair: short coils standing out all over the top of the hair, as such hair looks from outside (the combed strands under them
  // are its body). From points along the guides, out from the hair and leaning the way it is combed, each a tight coil
  if (curl > .55 && !long && !afro) {
    const nc = Math.round(budget * .45 / mx(3, (.006 + .006 * curl) / (SEG * .8)));
    for (let i = 0; i < nc; i++) {
      const l = lines[Math.floor(rnd() * lines.length)]; if (l.c.edge) continue;
      const q = along(l, rnd() * l.len), base = [q.p[0], q.p[1], q.p[2]], N0 = q.n.slice(), T0 = q.t.slice(), S0 = q.s.slice(), at = q.at;
      const L = (afro ? .012 : curly ? .01 : .0055) * (.6 + .8 * rnd()), cr = CR * (.7 + .6 * rnd()) * 1.15, cp = CP * (.7 + .5 * rnd()), ph = rnd() * PI * 2, out = .35 + .5 * rnd(), side = rnd() - .5;
      const lift0 = (afro || curly ? volume * (.55 + .45 * rnd()) : volume * .8 * rnd()) - .0008;
      const n = mx(4, mn(24, Math.ceil(L / (SEG * .8)) + 1)), pts = [];
      let dx = N0[0] * out + T0[0] * (1 - out) + S0[0] * side, dy = N0[1] * out + T0[1] * (1 - out) + S0[1] * side, dz = N0[2] * out + T0[2] * (1 - out) + S0[2] * side; const dl = hyp(dx, dy, dz) || 1; dx /= dl; dy /= dl; dz /= dl;
      // (across the coil: two ways square to the way it goes)
      let ax = dy * N0[2] - dz * N0[1], ay = dz * N0[0] - dx * N0[2], az = dx * N0[1] - dy * N0[0]; const al = hyp(ax, ay, az) || 1; ax /= al; ay /= al; az /= al;
      const bx = dy * az - dz * ay, by = dz * ax - dx * az, bz = dx * ay - dy * ax;
      for (let k = 0; k < n; k++) {
        const d = L * k / (n - 1), f = d / L, ca = ph + d / cp * PI * 2, cu = cr * ss(0, .002, d);
        pts.push([base[0] + N0[0] * lift0 + dx * d + (ax * Math.cos(ca) + bx * Math.sin(ca)) * cu, base[1] + N0[1] * lift0 + dy * d + (ay * Math.cos(ca) + by * Math.sin(ca)) * cu,
          base[2] + N0[2] * lift0 + dz * d + (az * Math.cos(ca) + bz * Math.sin(ca)) * cu, N0[0], N0[1], N0[2], at, f]);
      }
      strands.push({ pts, u: .6 + .4 * rnd(), edge: false, r: .00007 * (.8 + .4 * rnd()), shade: .9 + .2 * rnd(), pig: Math.floor(rnd() * 256) });
    }
  }
  // an Afro: hair that stands out from the whole head, every coil out toward a round outline a few centimetres off it, as Afro-textured hair
  // grows when it is left to (the sculpted hair under them is its dark middle). Each strand a tight coil round the way out, a little frizzed
  const ax3 = [0, 0, 0], bx3 = [0, 0, 0];
  const basis = (dx, dy, dz) => { const rx = abs(dy) < .9 ? 0 : 1, ry = abs(dy) < .9 ? 1 : 0; let a0 = dy * 0 - dz * ry, a1 = dz * rx - dx * 0, a2 = dx * ry - dy * rx; const al = hyp(a0, a1, a2) || 1; ax3[0] = a0 / al; ax3[1] = a1 / al; ax3[2] = a2 / al;
    bx3[0] = dy * ax3[2] - dz * ax3[1]; bx3[1] = dz * ax3[0] - dx * ax3[2]; bx3[2] = dx * ax3[1] - dy * ax3[0]; };
  if (afro) {
    const C = AFRO.c, R = AFRO.r, body = lines.filter(l => !l.c.edge && l.len > 0); let made = 0;
    for (let i = 0; made < budget * 1.1 && i < 20000 && body.length; i++) {
      const l = body[Math.floor(rnd() * body.length)], q = along(l, rnd() * l.len), p = q.p.slice(), at = q.at;
      let rx = p[0] - C[0], ry = p[1] - C[1], rz = p[2] - C[2]; const rl = hyp(rx, ry, rz) || 1; rx /= rl; ry /= rl; rz /= rl;
      let dx = rx * .72 + q.n[0] * .28, dy = ry * .72 + q.n[1] * .28, dz = rz * .72 + q.n[2] * .28; const dl = hyp(dx, dy, dz) || 1; dx /= dl; dy /= dl; dz /= dl;
      // (how far out the outline is that way: where the line from the root leaves the round)
      const px = (p[0] - C[0]) / R[0], py = (p[1] - C[1]) / R[1], pz = (p[2] - C[2]) / R[2], ex = dx / R[0], ey = dy / R[1], ez = dz / R[2];
      const qa = ex * ex + ey * ey + ez * ez, qb = 2 * (px * ex + py * ey + pz * ez), qc = px * px + py * py + pz * pz - 1, disc = qb * qb - 4 * qa * qc;
      const reach = qc >= 0 || disc < 0 ? .004 : (-qb + Math.sqrt(disc)) / (2 * qa), L = mx(.004, reach * (.78 + .26 * rnd()));
      basis(dx, dy, dz);
      const cr = .0014 + .0012 * rnd(), cp = .005 + .003 * rnd(), ph = rnd() * PI * 2, n = mx(6, mn(36, Math.ceil(L / (cp / 4)) + 1)), pts = [];
      let fx = 0, fy = 0, fz = 0;
      for (let k = 0; k < n; k++) {
        const d = L * k / (n - 1) - .0012, f = k / (n - 1), ca = ph + d / cp * PI * 2, cu = cr * ss(0, .003, d + .0012);
        fx += (rnd() - .5) * .0007 * f; fy += (rnd() - .5) * .0007 * f; fz += (rnd() - .5) * .0007 * f;
        pts.push([p[0] + dx * d + (ax3[0] * Math.cos(ca) + bx3[0] * Math.sin(ca)) * cu + fx, p[1] + dy * d + (ax3[1] * Math.cos(ca) + bx3[1] * Math.sin(ca)) * cu + fy,
          p[2] + dz * d + (ax3[2] * Math.cos(ca) + bx3[2] * Math.sin(ca)) * cu + fz, rx, ry, rz, at, f]);
      }
      // (each a lock of coils, not one hair: a millimetre across, as Afro-textured hair gathers; single hairs this far out would be too few to read)
      made += n; strands.push({ pts, u: .3 + .7 * f0(reach), edge: false, r: .00042 * (.7 + .6 * rnd()), shade: .9 + .2 * rnd(), pig: Math.floor(rnd() * 256) });
    }
  }
  // hair tied in a bun: strands wound round it, each part of a circle round its middle a different way (the sculpted ball under them)
  if (style === 'bun') {
    const B = [HC[0], HC[1] + .034, HC[2] - .108], rb = .034; let at = -1, bd = 1e9;
    for (const l of lines) for (let k = 0; k < l.p.length; k++) { const d = hyp(l.p[k][0] - B[0], l.p[k][1] - B[1], l.p[k][2] - B[2]); if (d < bd && !l.skin[k]) { bd = d; at = l.at[k]; } }
    const nb = at < 0 ? 0 : Math.round(budget * .2 / 24);
    for (let i = 0; i < nb; i++) {
      let ux = rnd() - .5, uy = rnd() - .5, uz = rnd() - .5; const ul = hyp(ux, uy, uz) || 1; ux /= ul; uy /= ul; uz /= ul; basis(ux, uy, uz);
      const a0 = rnd() * PI * 2, span = (.7 + 1.1 * rnd()) * PI, rad = rb * (1 + .07 * rnd()) - .0008, n = 24, pts = [];
      for (let k = 0; k < n; k++) { const a = a0 + span * k / (n - 1), cx = ax3[0] * Math.cos(a) + bx3[0] * Math.sin(a), cy = ax3[1] * Math.cos(a) + bx3[1] * Math.sin(a), cz = ax3[2] * Math.cos(a) + bx3[2] * Math.sin(a);
        pts.push([B[0] + cx * rad, B[1] + cy * rad, B[2] + cz * rad, cx, cy, cz, at, k / (n - 1)]); }
      strands.push({ pts, u: .5 + .5 * rnd(), edge: false, r: .00006 * (.8 + .4 * rnd()), shade: .9 + .2 * rnd(), pig: Math.floor(rnd() * 256) });
    }
  }
  if (more) for (const m of more) strands.push(m);   // (stubble, stubbleStrands: drawn with the hair)
  if (!strands.length) return null;

  // ---- the shade inside the hair: how many strands' points lie between each point and the open air (counted in cubes of 3 mm, out from the
  // middle of the head), as a film's hair is shaded by the hair over it (deep opacity maps; here once, from all round, not from each light)
  const D = .003, cnt = new Map(), key = (i, j, k) => ((i + 128) * 256 + j + 128) * 256 + k + 128, O = [HC[0], HC[1] - .02, HC[2] - .01];
  for (const s of strands) for (const p of s.pts) { const kk = key(Math.floor((p[0] - O[0]) / D), Math.floor((p[1] - O[1]) / D), Math.floor((p[2] - O[2]) / D)); cnt.set(kk, (cnt.get(kk) || 0) + 1); }
  const shadeAt = p => {
    let ox = p[0] - O[0], oy = p[1] - O[1], oz = p[2] - O[2]; const ol = hyp(ox, oy, oz) || 1; ox /= ol; oy /= ol; oz /= ol;
    // (out from the middle, and a little toward the way the hair faces there: the open air is that way)
    ox = ox * .5 + p[3] * .5; oy = oy * .5 + p[4] * .5; oz = oz * .5 + p[5] * .5; const l2 = hyp(ox, oy, oz) || 1; ox /= l2; oy /= l2; oz /= l2;
    let sum = 0; for (let k = 1; k <= 6; k++) sum += cnt.get(key(Math.floor((p[0] + ox * D * k - O[0]) / D), Math.floor((p[1] + oy * D * k - O[1]) / D), Math.floor((p[2] + oz * D * k - O[2]) / D))) || 0;
    return sum;
  };
  // (how dense the hair is, so the shade is the same for a thin head of hair as a thick: the median of the cubes' counts)
  const counts = [...cnt.values()].sort((a, b) => a - b), med = counts[Math.floor(counts.length * .6)] || 1;
  // ---- and the way out of the hair to the light, from each place in it: how much hair lies between it and the open air each way (fourteen
  // ways, four centimetres out, through the strands, the hair's body and the head under it), kept as the way most of the light comes from.
  // The strands' lighting (hd3d-gpu.js HairModel) shades a strand as far as the light is from that way, so the hair is in its own shadow on
  // the side away from the light, and deep in it, as the light turns: the self-shadow that id Tech's Indiana Jones bakes per strand point
  // (as spherical harmonics). Worked out on cubes of 6 mm, and each strand point takes its cube's. Before, a strand was shaded by the way the
  // surface under it faced alone, and the hair under other hair, or hanging in front of the shoulders, was lit as if in the open
  const OPEN = new Map(), D6 = .006, key6 = (x, y, z) => key(Math.floor((x - O[0]) / D6), Math.floor((y - O[1]) / D6), Math.floor((z - O[2]) / D6));
  { const WAYS = []; for (let i = 0; i < 14; i++) { const y = 1 - (i + .5) / 7, r = Math.sqrt(mx(0, 1 - y * y)), a = i * 2.39996; WAYS.push([Math.cos(a) * r, y, Math.sin(a) * r]); }
    const dens = (x, y, z) => (cnt.get(key(Math.floor((x - O[0]) / D), Math.floor((y - O[1]) / D), Math.floor((z - O[2]) / D))) || 0) / med * .35 + (bodyF && bodyF(x, y, z) < 0 ? .9 : 0);
    for (const s of strands) { if (s.face) continue; for (const p of s.pts) {
      const kk = key6(p[0], p[1], p[2]); if (OPEN.has(kk)) continue;
      const cx = (Math.floor((p[0] - O[0]) / D6) + .5) * D6 + O[0], cy = (Math.floor((p[1] - O[1]) / D6) + .5) * D6 + O[1], cz = (Math.floor((p[2] - O[2]) / D6) + .5) * D6 + O[2];
      let vx = 0, vy = 0, vz = 0;
      for (const w of WAYS) { let sum = 0; for (let k = 1; k <= 10; k++) sum += dens(cx + w[0] * .004 * k, cy + w[1] * .004 * k, cz + w[2] * .004 * k); const tr = Math.exp(-sum); vx += w[0] * tr; vy += w[1] * tr; vz += w[2] * tr; }
      const vl = hyp(vx, vy, vz); OPEN.set(kk, vl > 1e-4 ? [vx / vl, vy / vl, vz / vl] : null);
    } }
  }
  // drawn from the innermost out, the hairline's fine hairs first: each strand is laid over what is under it, see-through as far as it is thinner
  // than a pixel. Each has a number of its own, 0..1 (U's u): further off only those under a share are drawn, each as much thicker, so the hair
  // stays as full (Indiana Jones and the Great Circle drops strands so; there the list is shuffled, here the number does it, and the order stays)
  strands.sort((a, b) => (a.edge ? -1 : 0) - (b.edge ? -1 : 0) || a.u - b.u);
  for (const st of strands) st.lod = st.edge ? 0 : rnd();

  // ---- the ribbons: two corners at each point
  const m = strands.reduce((a, s) => a + s.pts.length * 2, 0), tris = strands.reduce((a, s) => a + (s.pts.length - 1) * 2, 0);
  const P = new Float32Array(m * 3), N = new Int16Array(m * 3), T = new Float32Array(m * 4), U = new Float32Array(m * 2), At = new Uint32Array(m), Dm = new Uint8Array(m), Pg = new Uint8Array(m); const Fc = new Uint8Array(m);
  const I = m > 65535 ? new Uint32Array(tris * 3) : new Uint16Array(tris * 3);
  let v = 0, t = 0;
  for (const s of strands) {
    const L = s.pts.length;
    for (let k = 0; k < L; k++) {
      const p = s.pts[k], a = s.pts[mx(0, k - 1)], b = s.pts[mn(L - 1, k + 1)], f = p[7];
      let tx = b[0] - a[0], ty = b[1] - a[1], tz = b[2] - a[2]; const tl = hyp(tx, ty, tz) || 1; tx /= tl; ty /= tl; tz /= tl;
      const op = s.face ? null : OPEN.get(key6(p[0], p[1], p[2])), m3 = op ? .8 : 0;   // (the way out of the hair, with a little of the surface's own)
      let nx = p[3] * (1 - m3) + (op ? op[0] * m3 : 0), ny = p[4] * (1 - m3) + (op ? op[1] * m3 : 0), nz = p[5] * (1 - m3) + (op ? op[2] * m3 : 0); const dn = nx * tx + ny * ty + nz * tz; nx -= dn * tx; ny -= dn * ty; nz -= dn * tz; const nl = hyp(nx, ny, nz) || 1;
      // (the strands hanging past the body are in the open: counted as the ones over the body are, the bundle they hang in shaded them darker
      // than the hair just above, and a line showed where the body ends; as light as the hair at the top of the head, .6, they had read as a
      // paler, greyer band under the body, lit as that is: .4)
      const deep = mx(Math.exp(-1.1 * shadeAt(p) / med), s.open ? .4 : 0), sh = s.shade * (.3 + .7 * deep) * (.78 + .22 * ss(0, .5, f)), r = s.r * (1 - .7 * f * f);
      for (let e = 0; e < 2; e++) {
        const j = v + e;
        P[j * 3] = p[0]; P[j * 3 + 1] = p[1]; P[j * 3 + 2] = p[2];
        N[j * 3] = Math.round(nx / nl * 32767); N[j * 3 + 1] = Math.round(ny / nl * 32767); N[j * 3 + 2] = Math.round(nz / nl * 32767);
        T[j * 4] = tx; T[j * 4 + 1] = ty; T[j * 4 + 2] = tz; T[j * 4 + 3] = e ? r : -r;
        U[j * 2] = s.lod; U[j * 2 + 1] = f; At[j] = p[6]; Dm[j] = Math.round(mn(255, 200 * sh)); Pg[j] = s.pig; Fc[j] = s.face ? 1 : 0;
      }
      if (k < L - 1) { I[t++] = v; I[t++] = v + 1; I[t++] = v + 2; I[t++] = v + 1; I[t++] = v + 3; I[t++] = v + 2; }
      v += 2;
    }
  }
  return { P, N, T, U, at: At, dim: Dm, pig: Pg, face: Fc, I, strands: strands.length, beard: strands.some(s => s.face && s.pts.length > 3) };
}

/**
 * A man's stubble as hairs (or null): the hairs of a shaven beard grown back a day or a few, each a millimetre or two long, standing out of
 * the skin and leaning the way a beard grows (down the face and the jaw, forward off the chin, back under it), about fifty to the square
 * centimetre over where a beard grows (human-head.js beardArea), as many over the upper lip. Drawn as the hair's strands are (WebGPU, close
 * up), so each catches the light and stands off the skin; the skin's paint keeps the shadow of the hair under it. head: the head's piece;
 * face; amount (0..1: .35 a day or two); beard (a beard's own hairs are longer: under one, these fill in at its edges). Returns strands for
 * hairStrands({ more }). It had been dots of shadow painted on the skin, and too fine to show.
 */
export function stubbleStrands(head, { face, amount = .35, beard = 0, moustache = false, seed: s0 = 23 } = {}) {
  if (!(amount > 0 || beard > 0 || moustache) || !head?.P) return null;
  let seed = s0 * 7919 + 1; const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const P = head.P, Nn = head.N, sc = Nn instanceof Int16Array ? 1 / 32767 : 1, slotOf = head.slots && head.slot ? i => head.slots[head.slot[i]] : () => 'skin';
  const sp = { face, beard: 1, moustache: true }, own = { face, beard, moustache }, B2 = [0, 0], roots = [], kb = new Map();
  for (let i = 0; i < head.n; i++) {
    const x = P[i * 3], hy = P[i * 3 + 1] - HC[1], hz = P[i * 3 + 2] - HC[2];
    if (hy > -.01 || hy < -.17 || slotOf(i) !== 'skin') continue;
    beardArea(sp, abs(x), hy, hz, B2); const k = amount > 0 ? mx(B2[0], B2[1]) : 0; let b = 0, m = 0;
    if (beard > 0 || moustache) { beardArea(own, abs(x), hy, hz, B2); b = B2[0]; m = B2[1]; }
    if (mx(k, b, m) > .05) { roots.push(i, mx(k, b, m)); kb.set(i, [k, b, m]); }
  }
  if (!roots.length) return null;
  // (roots spread evenly over the skin: on the finest level's triangles whose corners all grow it, each picked as often as it is big. Real
  // stubble is fifty to a hundred hairs to the square centimetre; one to a point of the mesh had been a few to the square centimetre)
  const kOf = new Map(); for (let r = 0; r < roots.length; r += 2) kOf.set(roots[r], roots[r + 1]);
  const I = head.I?.[0] || [], tri = [], acc = []; let area = 0;
  for (let t = 0; t < I.length; t += 3) {
    const a = I[t], b = I[t + 1], c = I[t + 2]; if (!kOf.has(a) || !kOf.has(b) || !kOf.has(c)) continue;
    const ux = P[b * 3] - P[a * 3], uy = P[b * 3 + 1] - P[a * 3 + 1], uz = P[b * 3 + 2] - P[a * 3 + 2], vx = P[c * 3] - P[a * 3], vy = P[c * 3 + 1] - P[a * 3 + 1], vz = P[c * 3 + 2] - P[a * 3 + 2];
    area += hyp(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx) / 2; tri.push(t); acc.push(area);
  }
  if (!tri.length) return null;
  const L0 = .0004 + .0034 * mn(1, amount), count = Math.round(area * 1e4 * 70 * (beard > 0 || moustache ? 1.3 : .6 + .4 * mn(1, amount * 2))), out = [], M4 = [0, 0, 0, 0];
  for (let i = 0, tries = 0; i < count && tries < count * 3; tries++) {
    const pick = rnd() * area; let lo = 0, hi = acc.length - 1; while (lo < hi) { const m = (lo + hi) >> 1; if (acc[m] < pick) lo = m + 1; else hi = m; }
    const t = tri[lo], a = I[t], b = I[t + 1], c = I[t + 2]; let u = rnd(), v = rnd(); if (u + v > 1) { u = 1 - u; v = 1 - v; } const w = 1 - u - v;
    const k = kOf.get(a) * w + kOf.get(b) * u + kOf.get(c) * v; if (rnd() > k) continue;
    const ka = kb.get(a), kbb = kb.get(b), kc = kb.get(c), st = ka[0] * w + kbb[0] * u + kc[0] * v, bd = ka[1] * w + kbb[1] * u + kc[1] * v, ms = ka[2] * w + kbb[2] * u + kc[2] * v;
    // (which hair grows here: a beard's or a moustache's where they grow, as thick as they are there; stubble round them and where there is none)
    const kind = rnd() * k < ms ? 2 : rnd() * k < bd ? 1 : 0; if (kind === 0 && !(rnd() * k < st)) continue;
    const rx0 = P[a * 3] * w + P[b * 3] * u + P[c * 3] * v, ry0 = P[a * 3 + 1] * w + P[b * 3 + 1] * u + P[c * 3 + 1] * v, rz0 = P[a * 3 + 2] * w + P[b * 3 + 2] * u + P[c * 3 + 2] * v;
    // (none on the lips, nor leaning onto them from just outside)
    if (mouthAt(abs(rx0), ry0 - HC[1] - .001, face, M4)[1] > .01) continue;
    i++;
    const j = w > u && w > v ? a : u > v ? b : c;
    let nx = (Nn[a * 3] * w + Nn[b * 3] * u + Nn[c * 3] * v) * sc, ny = (Nn[a * 3 + 1] * w + Nn[b * 3 + 1] * u + Nn[c * 3 + 1] * v) * sc, nz = (Nn[a * 3 + 2] * w + Nn[b * 3 + 2] * u + Nn[c * 3 + 2] * v) * sc;
    const nl = hyp(nx, ny, nz) || 1; nx /= nl; ny /= nl; nz /= nl;
    const rx = rx0 - nx * .0001, ry = ry0 - ny * .0001, rz = rz0 - nz * .0001;
    const ax = abs(rx0), sx = rx0 < 0 ? -1 : 1, hy = ry0 - HC[1], hz = rz0 - HC[2], under = ss(-.25, -.65, ny);
    // (a moustache grows down and out from the middle; a beard down the face and the jaw, forward off the chin, back under it)
    const wx = kind === 2 ? sx * (.1 + .95 * ss(.002, .027, ax) + (rnd() - .5) * .3) : nx * (kind ? .2 : 0) + (rnd() - .5) * (kind ? .35 : .4), wy = kind === 2 ? -1 : -1 + .7 * under, wz = kind === 2 ? 0 : -.9 * under + .15 * (1 - under), wa = wx * nx + wy * ny + wz * nz;
    // (under the jaw, stubble thins out down the neck and lies flatter: seen from below and to the side, standing up there it had massed into a dark
    // band along the jaw with a hard lower edge)
    const neckT = ss(-.01, .03, ((hz + .04) * .045 + (hy + .085) * .075) / .0875);
    if (kind === 0 && rnd() > .25 + .75 * neckT) continue;
    const out1 = kind ? .22 + .06 * rnd() : (.55 + .3 * rnd()) * (1 - .45 * under);   // (stubble stands up out of the skin more than a beard lies along it)
    let dx = wx - wa * nx + out1 * nx, dy = wy - wa * ny + out1 * ny, dz = wz - wa * nz + out1 * nz; const dl = hyp(dx, dy, dz) || 1; dx /= dl; dy /= dl; dz /= dl;
    let L, n = 3, bend = .25 + .25 * rnd();
    if (kind === 2) {   // (as long as reaches down to a couple of millimetres above where the lips meet)
      const full = moustache ? 1 : mn(1, beard * 1.4), fall = mx(.3, -(dy - .45 * (.6 + .8 * ny))), drop = hy - lipLine(ax, face) - .0022;
      L = mn((.0095 + .003 * ss(0, .02, ax)) * (.7 + .3 * full) * (.75 + .5 * rnd()), drop / fall); n = 6; bend = .45;
    } else if (kind === 1) {
      const neck = .35 + .65 * ss(-.004, .03, ((hz + .04) * .045 + (hy + .085) * .075) / .0875);
      L = (.004 + .011 * beard) * (.4 + .6 * bd) * neck * (.7 + .6 * rnd()); n = 6; bend = .4;
    } else L = L0 * (.45 + .9 * rnd()) * (.6 + .4 * k) * (beard ? .7 : 1);
    if (!(L > .0003)) continue;
    // (curling over toward the skin at its tip, and a beard's hair kinked as real ones are)
    const wvA = kind ? (.06 + .08 * rnd()) * L : 0, wvN = .7 + 1.1 * rnd(), wvP = rnd() * 6.28, cx = dy * nz - dz * ny, cy = dz * nx - dx * nz, cz = dx * ny - dy * nx, pts = [];
    for (let q = 0; q < n; q++) {
      const f = q / (n - 1), d = L * f, bb = bend * L * f * f, wv = wvA * Math.sin(f * wvN * 6.28 + wvP) * f;
      pts.push([rx + dx * d - nx * bb + cx * wv, ry + dy * d - ny * bb + cy * wv, rz + dz * d - nz * bb + cz * wv, nx, ny, nz, j, f]);
    }
    out.push({ pts, u: rnd(), edge: false, r: (kind ? .00005 : .000042) * (.8 + .4 * rnd()), shade: .8 + .25 * rnd(), pig: Math.floor(rnd() * 256), face: 1 });
  }
  return out;
}

/**
 * The strands' (hairStrands) colours and bones for one person: off, where the head's points start in the person's lists; C, SI, SW, the
 * person's colours and bones (each strand's point takes the bones of the head's point it grew from); hair (linear [r, g, b]: the hair's colour); grey (0..1: how many of
 * the strands are white) and white (linear [r, g, b]: a white strand's colour) and dark (the colour of the rest, or null: the head's own).
 * Returns { C, SI, SW }.
 */
export function strandsOn(st, { off, C, SI, SW, hair, grey = 0, white = [.78, .76, .72], dark = null, beard = null, beardGrey = grey }) {
  const m = st.at.length, Cp = new Float32Array(m * 3), Jp = new Uint16Array(m * 4), Wp = new Float32Array(m * 4), cut = grey * 255, base = dark || hair;
  for (let j = 0; j < m; j++) {
    // (a strand is the hair's colour, a little lighter or darker strand by strand: not the head's point it grows from, which at the hairline is skin)
    const fc = st.face?.[j] && beard, a = off + st.at[j], pg = st.pig[j], w = pg < (fc ? beardGrey * 255 : cut), d = st.dim[j] / 200 * (w ? 1 : .8 + .4 * ((pg * 37) % 256) / 255);
    // (along each hair: its last half lighter and warmer, as the ends are that have seen the sun longest, and each strand's own warmth a little
    // more or less, as no two hairs of a head are quite one colour. One colour from root to tip had read as a painted wig. A quarter lighter
    // at the tip had read as a pale band where the strands hang past the hair's body, which has no such change: a tenth)
    const f = st.U ? st.U[j * 2 + 1] : 0, tip = w || fc ? 0 : .1 * ss(.4, 1, f), hue = w ? 0 : .09 * (((pg * 73) % 256) / 255 - .5);
    // (a face's hair, stubble, a beard, a moustache: the beard's own colour, which is the hair's lighter and warmer)
    const colour = w ? white : fc ? beard : base;
    const c = j * 3;
    Cp[c] = (colour ? colour[0] : C[a * 3]) * d * (1 + 1.25 * tip + hue);
    Cp[c + 1] = (colour ? colour[1] : C[a * 3 + 1]) * d * (1 + tip);
    Cp[c + 2] = (colour ? colour[2] : C[a * 3 + 2]) * d * (1 + .55 * tip - hue);
    for (let q = 0; q < 4; q++) { Jp[j * 4 + q] = SI[a * 4 + q]; Wp[j * 4 + q] = SW[a * 4 + q]; }
    // The two corners of a ribbon come from one sample, with the same
    // tint and root. Keep the single-point path for unpaired inputs.
    const b = j + 1;
    if (b < m && st.at[b] === st.at[j] && st.pig[b] === pg && st.dim[b] === st.dim[j] && st.face?.[b] === st.face?.[j] && (!st.U || st.U[b * 2 + 1] === f)) {
      Cp[c + 3] = Cp[c]; Cp[c + 4] = Cp[c + 1]; Cp[c + 5] = Cp[c + 2];
      for (let q = j * 4; q < j * 4 + 4; q++) { Jp[q + 4] = Jp[q]; Wp[q + 4] = Wp[q]; }
      j++;
    }
  }
  return { C: Cp, SI: Jp, SW: Wp };
}

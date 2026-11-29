// A creature's points dressed for drawing (creature.js): each point's colour from its coat's pattern, its bones, its three
// levels of triangles grouped by what they are drawn with, and the shell its coat of fur grows on (fur-shell.js). Plain
// number work with nothing from the page, so it is done in the creature's worker (creature-worker.js) and handed back as
// arrays (geo-wire.js): the main thread only puts the creature on its bones. The same function on the main thread where
// there is no worker, or for options a worker can't be sent (a fur flow that is a function). Kit use only.
import { BufferAttribute, BufferGeometry, Color, Sphere, Vector3 } from 'three';
import { lumps } from './field.js';
import { ss } from './human-shapes.js';
import { shell } from './fur-shell.js';
import { slimShared } from '../slim.js';

const abs = Math.abs, mx = Math.max, STATUE_TILE = .4;
/** How many groups of triangles each level has (creature.js draws the first two with its four materials, the far one with one). */
export const GROUPS = [4, 4, 1];
// what each kind of surface is drawn with: the coat (by its feel), eyes, hard things (horn, claw, beak, shell), clear wings
const CLASS = { hide: 0, mane: 0, wing: 0, fin: 0, nose: 0, mouth: 0, lure: 0, comb: 0, paddle: 0, hard: 2, quill: 2, quilltip: 2, hoof: 2, claw: 2, beak: 2, shank: 2, shell: 2, veil: 3 }, classOf = s => s.startsWith('eye') ? 1 : CLASS[s] ?? 0;

// ================================================================= the coat: a colour for each point from where it is
const LIMB = /^(leg|shin|foot|arm|fore|hand)/, TIP = /^(wingtip|foot|hand|ear)/, HEADS = /^(head|jaw)$/;
// cells: the nearest and next-nearest of points scattered one to each unit cube, for a leopard's rosettes and a giraffe's net
const F12 = [0, 0];
function cells(x, y, z) {
  const ix = Math.floor(x), iy = Math.floor(y), iz = Math.floor(z); let f1 = 9, f2 = 9;
  for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (let c = -1; c <= 1; c++) {
    let h = Math.imul(ix + a, 73856093) ^ Math.imul(iy + b, 19349663) ^ Math.imul(iz + c, 83492791); h = Math.imul(h ^ (h >>> 15), 2246822519); h ^= h >>> 13;
    const dx = ix + a + (h & 1023) / 1023 * .8 + .1 - x, dy = iy + b + (h >>> 10 & 1023) / 1023 * .8 + .1 - y, dz = iz + c + (h >>> 20 & 1023) / 1023 * .8 + .1 - z, d = Math.sqrt(dx * dx + dy * dy + dz * dz);
    if (d < f1) { f2 = f1; f1 = d; } else if (d < f2) f2 = d;
  }
  F12[0] = f1; F12[1] = f2; return F12;
}
function painter(look, meta) {
  const main = new Color(look.colour), belly = new Color(look.belly), acc = new Color(look.accent), ps = look.ps || 0, ox = ps * .37, oy = ps * .61, oz = ps * .83, pat = look.pattern, H = meta.H || .3, lastTail = meta.tail?.[meta.tail.length - 1];
  const tails = new Set(meta.tail || []), eye = meta.eye, hd = meta.hd || .1, ear = meta.ear, deep = main.clone().multiplyScalar(.72);
  /** col: set to the colour of a point of the coat at (x, y, z) facing (nx, ny, nz), mostly on `bone`. */
  return (col, x, y, z, ny, bone, nz = 0) => {
    col.copy(main);
    const limb = LIMB.test(bone), face = HEADS.test(bone);
    let k = 0, pale = 0;
    if (pat === 'spots') k = ss(.26, .4, lumps(x * 9 + ox, y * 9 + oy, z * 9 + oz) + .25 * lumps(x * 23 + oz, y * 23, z * 23 + ox));
    // a zebra's: crisp, close and even: upright on the body, round the legs and the neck, across the face
    else if (pat === 'zebra') { const w = .7 * lumps(x * 3.5 + ox, y * 3.5 + oy, z * 3.5 + oz), s = limb ? y * 66 : face ? (z * .58 - y * .81) * 74 : bone === 'neck' ? (z * .7 + y * .72) * 62 : z * 56 + abs(x) * 5 - ss(-.15, -.45, z) * y * 30; k = ss(-.16, .16, Math.sin(s + w)); }
    // a leopard's: rosettes (broken rings round a deeper middle) on the body, solid spots on the legs, head and tail
    else if (pat === 'rosettes') {
      const small = limb || face || tails.has(bone), f = cells(x * (small ? 20 : 13) + ox, y * (small ? 20 : 13) + oy, z * (small ? 20 : 13) + oz)[0];
      if (small) k = ss(.3, .22, f);
      else { k = ss(.2, .27, f) * ss(.44, .36, f) * ss(-.35, .05, lumps(x * 26 + oz, y * 26 + ox, z * 26 + oy) + .2); if (f < .26) col.lerp(deep, ss(.26, .12, f) * .55); }
      k *= 1 - ss(-.2, -.7, ny) * .7;
    }
    // a cheetah's, a lynx's: small solid spots all over but the belly
    else if (pat === 'dots') k = ss(.3, .2, cells(x * 22 + ox, y * 22 + oy, z * 22 + oz)[0]) * (1 - ss(-.2, -.7, ny) * .8);
    // a giraffe's: big patches with pale lines between them, smaller up the neck and none low on the legs
    else if (pat === 'net') { const c = cells(x * 7.5 + ox, y * 7.5 + oy, z * 7.5 + oz); k = ss(.025, .055, c[1] - c[0]) * (limb ? ss(H * .3, H * .55, y) : 1) * (face ? .75 : 1); }
    else if (pat === 'stripes') k = ss(.2, .55, Math.sin((limb ? y * 1.6 : z) * 27 + 2.4 * lumps(x * 3 + ox, y * 3 + oy, z * 3 + oz) + (limb ? 0 : abs(x) * 5))) * ss(-.55, .05, ny);
    else if (pat === 'stripes') k = ss(.2, .55, Math.sin((limb ? y * 1.6 : z) * 27 + 2.4 * lumps(x * 3 + ox, y * 3 + oy, z * 3 + oz) + (limb ? 0 : abs(x) * 5))) * ss(-.55, .05, ny);
    else if (pat === 'patches') k = ss(-.02, .12, lumps(x * 3.6 + ox, y * 3.6 + oy, z * 3.6 + oz) + .2 * lumps(x * 9 + oz, y * 9 + ox, z * 9 + oy));
    else if (pat === 'bands') k = ss(-.1, .2, Math.sin(z * 30 + ps));
    else if (pat === 'socks') k = limb ? ss(H * .34, H * .2, y) : bone === lastTail ? .9 : 0;
    else if (pat === 'back') k = ss(.25, .8, ny) * .8;
    else if (pat === 'tips') k = TIP.test(bone) || bone === lastTail ? .9 : 0;
    else if (pat === 'hood') k = bone === 'head' || bone === 'neck' ? 1 : 0;
    else if (pat === 'panda') {   // (black legs and a band over the shoulders, black ears and patches round the eyes, drooping down and out)
      k = limb ? 1 : bone === 'neck' ? .95 : 0;
      if (eye && face) k = mx(k, ss(1.1, .9, Math.hypot(abs(x) - eye[0] - hd * .04, (y - eye[1] + hd * .1) / 1.3, z - eye[2]) / (hd * .4)));
      if (ear && bone === 'head') k = mx(k, ss(1.3, 1.05, Math.hypot(abs(x) - ear.at[0], y - ear.at[1], z - ear.at[2]) / ear.r));
    }
    else if (pat === 'mask') {   // (a raccoon's: a dark band across the eyes on a pale face, rings round its tail)
      if (eye && face) { k = ss(hd * .3, hd * .17, abs(y - eye[1] + hd * .04)) * ss(eye[2] - hd * .7, eye[2] - hd * .35, z); pale = (1 - k) * ss(.1, .5, nz); }
      else if (tails.has(bone)) k = ss(-.25, .25, Math.sin(z * 48 + 1));
    }
    else if (pat === 'orca') {   // (a killer whale's: black, a crisp white chin and belly, a white patch behind each eye, a grey saddle behind the fin)
      pale = ss(-.12, -.3, ny) * ss(-.34, -.18, z);
      if (eye) pale = mx(pale, ss(1, .78, Math.hypot((z - eye[2] + .1) / .07, (y - eye[1] - .014) / .026)));
      k = ss(.5, .75, ny) * ss(-.14, -.06, z) * ss(.1, .04, z);
    }
    else if (pat === 'face') { if (face) pale = ss(.05, .45, nz) * (eye ? ss(eye[1] + hd * .45, eye[1] + hd * .2, y) : 1); }   // (a monkey's: a pale face under the brow)
    // a paler belly: what faces the ground, and the insides of the legs a little
    const under = mx(ss(.1, -.65, ny) * (limb ? .45 : 1), pale);
    if (under > 0) col.lerp(belly, under);
    if (k > 0) col.lerp(acc, k * (1 - under * (pat === 'bands' ? 0 : .8)));
  };
}

// ================================================================= fur: strands in layers over a coat of fur (fur.js)
// how long each animal's fur is, as a part of its length (a seed makes one a little shaggier or sleeker), and how
// much of that grows where: short on the face and feet, long in a mane and a bushy tail, none on noses and claws
const FUR = { dog: .03, cat: .036, bear: .042, rabbit: .06, mouse: .04, deer: .016, beast: .045, lion: .022, tiger: .02, leopard: .018, wolf: .045, fox: .05, panda: .045, sheep: .06, monkey: .035 }, MANE = 2.6, TAILS = { bushy: 1.8, thin: .5, stub: 1.1, curl: .4, thick: .8 };
function furOf(sl, bone, furry, tail, tailK) {
  if (sl === 'mane') return MANE;
  if (sl !== 'hide' || !furry) return 0;
  return bone === 'head' ? .55 : bone === 'jaw' ? .45 : /^(foot|hand)/.test(bone) ? .35 : /^(shin|fore)/.test(bone) ? .6 : tail.has(bone) ? tailK : 1;
}


/**
 * A sculpt (p: creature-shapes.js sculpt()) dressed as this creature: plan ({ look, size, seed, like, p }), meta and the bone
 * names (build()), o: { statue, fur } as creature() was given them, layers: fur.layers() where it is drawn. Returns
 * { geos (its three levels), shell (the geometry its coat of fur grows on, or null), lo, hi (its box) }.
 */
export function dress(p, meta, names, plan, o, layers) {
  const look = plan.look;
  // ---- the points, coloured for this creature
  const n = p.n, P = p.P, N = new Float32Array(n * 3), C = new Float32Array(n * 3), SI = new Uint16Array(n * 4), SW = new Float32Array(n * 4), cls = new Uint8Array(n);
  const paint = painter(look, meta), col = new Color(), iris = new Color(look.eyes), flat = {
    mane: look.mane ?? look.accent, wing: look.wing ?? look.accent, fin: look.fin ?? look.accent, nose: look.nose ?? '#1e1715', mouth: '#3c1519', lure: look.lure ?? '#e8f4c8', paddle: look.paddle ?? '#34302c', quill: look.quill ?? look.accent, quilltip: look.quilltip ?? '#e8dcc4', hard: look.horn ?? '#cfc4ac', hoof: look.hoof ?? '#2b2622', claw: look.claw ?? '#3a332c', beak: look.beak ?? '#d99a2e', shank: look.legs ?? look.beak ?? '#3a332c', comb: look.comb ?? '#c8281e', shell: look.shell ?? look.accent, veil: '#e6eef6',
    eye0: '#0b0a0a', eye1: look.eyes, eye2: '#' + iris.clone().multiplyScalar(.35).getHexString(), eye3: look.white ?? '#1a1412',
  };
  const slotC = p.slots.map(s => s === 'hide' ? null : new Color(flat[s] ?? '#888888')), slotK = p.slots.map(classOf), bi = p.names.map(nm => Math.max(0, names.indexOf(nm))), grain = plan.p.coat ?? meta.coat ?? 'fur';
  let lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9], wide = 1e-6; for (let i = 0; i < n; i++) wide = Math.max(wide, abs(P[i * 3]));
  const dark = new Color(look.colour), mo = (look.ps || 0) * .21 + 3.3;
  // a statue (statue: true): one surface all over, the creases still in soft shadow, no fur, and a picture's place at each
  // point (uv, boxed: a metre is 1/TILE across) for the stuff a game puts on it (gs.models.generate's 'a stone duck')
  const statue = !!o.statue, UV = statue ? new Float32Array(n * 2) : null, m0 = plan.size / (meta.span || 1) / STATUE_TILE;
  const fo = o.fur === false || statue ? null : typeof o.fur === 'object' && o.fur ? o.fur : {}, furry = grain === 'fur', grow = fo && (fo.layers ?? layers) > 0 ? new Float32Array(n) : null, tailSet = new Set(meta.tail || []), tailK = TAILS[plan.p.tail] ?? 1; let anyFur = false;
  for (let i = 0; i < n; i++) {
    const x = P[i * 3], y = P[i * 3 + 1], z = P[i * 3 + 2], s = p.slot[i], k = slotK[s], ao = p.ao[i] / 255, nx = p.N[i * 3] / 32767, ny = p.N[i * 3 + 1] / 32767, nz = p.N[i * 3 + 2] / 32767;
    N[i * 3] = nx; N[i * 3 + 1] = ny; N[i * 3 + 2] = nz; cls[i] = k;
    if (x < lo[0]) lo[0] = x; if (y < lo[1]) lo[1] = y; if (z < lo[2]) lo[2] = z; if (x > hi[0]) hi[0] = x; if (y > hi[1]) hi[1] = y; if (z > hi[2]) hi[2] = z;
    let top = 0; for (let q = 1; q < 4; q++) if (p.SW[i * 4 + q] > p.SW[i * 4 + top]) top = q;
    if (slotC[s]) {
      col.copy(slotC[s]);
      // marks on a shell or a broad wing: spots, or dark edges with a few spots (a ladybird, a butterfly)
      if (look.marks && (p.slots[s] === 'shell' || p.slots[s] === 'wing')) { const k2 = (look.marks === 'edge' ? ss(.6, .9, abs(x) / wide) : 0) + ss(.3, .4, lumps(abs(x) * 7 + mo, y * 7 + mo * .6, z * 7 + mo * .3)) * (look.marks === 'edge' ? .8 : 1); if (k2 > 0) col.lerp(dark, Math.min(1, k2)); }
    } else paint(col, x, y, z, ny, p.names[p.SI[i * 4 + top]], nz);
    if (grow && (grow[i] = furOf(p.slots[s], p.names[p.SI[i * 4 + top]], furry, tailSet, tailK))) anyFur = true;
    if (k === 0) col.multiplyScalar(grain === 'scales' ? .88 + .2 * abs(lumps(x * 60, y * 60, z * 60)) : grain === 'fur' || grain === 'feathers' ? .93 + .1 * lumps(x * 44, y * 44, z * 44) + .04 * lumps(x * 150, y * 150, z * 150) : .97 + .05 * lumps(x * 30, y * 30, z * 30));
    // creases in soft shadow; and no coat brighter than white fur is (a pure white would glow in sunlight)
    let sh = k === 1 ? .55 + .45 * ao : .3 + .7 * ao; const top2 = Math.max(col.r, col.g, col.b); if (k !== 1 && top2 > .6) sh *= (.6 + (top2 - .6) * .35) / top2;
    C[i * 3] = col.r * sh; C[i * 3 + 1] = col.g * sh; C[i * 3 + 2] = col.b * sh;
    if (statue) { C[i * 3] = C[i * 3 + 1] = C[i * 3 + 2] = .4 + .6 * ao; const ax = abs(nx), ay = abs(ny), az = abs(nz); UV[i * 2] = (ax > ay && ax > az ? z : x) * m0; UV[i * 2 + 1] = (ay > ax && ay > az ? z : y) * m0; }
    const ws = p.SW[i * 4] + p.SW[i * 4 + 1] + p.SW[i * 4 + 2] + p.SW[i * 4 + 3] || 1;
    for (let q = 0; q < 4; q++) { SI[i * 4 + q] = bi[p.SI[i * 4 + q]]; SW[i * 4 + q] = p.SW[i * 4 + q] / ws; }
  }
  const attrs = { position: new BufferAttribute(P, 3), normal: new BufferAttribute(N, 3), color: new BufferAttribute(C, 3), skinIndex: new BufferAttribute(SI, 4), skinWeight: new BufferAttribute(SW, 4), ...(UV ? { uv: new BufferAttribute(UV, 2) } : {}) };
  // each level: its triangles in groups by material (the far one: a single plain material)
  const mid = new Vector3((lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2), rad = Math.hypot(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]) / 2;
  const groupOf = [k => k, k => k, () => 0];
  const geos = [0, 1, 2].map(L => {
    const by = Array.from({ length: GROUPS[L] }, () => []), I = p.I[L];
    for (let t = 0; t < I.length; t += 3) { const a = I[t], b2 = I[t + 1], c = I[t + 2], k = cls[b2] === cls[c] ? cls[b2] : cls[a]; by[groupOf[L](k)].push(a, b2, c); }
    const g = new BufferGeometry(); for (const k in attrs) g.setAttribute(k, attrs[k]);
    const all = new Uint32Array(by.reduce((a, l) => a + l.length, 0)); let s = 0; by.forEach((l, i) => { all.set(l, s); if (l.length) g.addGroup(s, l.length, i); s += l.length; });
    g.setIndex(new BufferAttribute(n > 65535 ? all : new Uint16Array(all), 1));
    g.boundingSphere = new Sphere(mid.clone(), rad * 1.15); return g;
  });
  slimShared(geos);   // (normals, colours and bone weights in fewer bytes: slim.js)

  const scale = plan.size / (meta.span || 1);

  // ---- its fur: layers of strands over the coat (fur.js), kept clear of the eyes; the layers are made in stand()
  let shellGeo = null;
  if (anyFur) {
    const sides = [[], [], []]; for (let i = 0; i < n; i++) if (cls[i] === 1) sides[P[i * 3] < -1e-4 ? 0 : P[i * 3] > 1e-4 ? 2 : 1].push(i);
    for (const l of sides) {
      if (!l.length) continue;
      let cx = 0, cy = 0, cz = 0, r = 0; for (const i of l) { cx += P[i * 3]; cy += P[i * 3 + 1]; cz += P[i * 3 + 2]; } cx /= l.length; cy /= l.length; cz /= l.length;
      for (const i of l) r = Math.max(r, Math.hypot(P[i * 3] - cx, P[i * 3 + 1] - cy, P[i * 3 + 2] - cz));
      for (let i = 0; i < n; i++) if (grow[i]) grow[i] *= ss(r * 1.0, r * 1.6, Math.hypot(P[i * 3] - cx, P[i * 3 + 1] - cy, P[i * 3 + 2] - cz));
    }
    const shag = plan.seed == null ? 1 : .8 + .45 * ((Math.imul(plan.seed | 0, 2246822519) >>> 8) / 16777216), span = meta.span || 1;
    // on the middle level's triangles (strands hide what a finer surface under them would add), but the head on the
    // finest: its fur is short and its shapes small, and a coarser coat would lie under the skin round the eyes
    const headB = new Set(['head', 'jaw'].map(b => p.names.indexOf(b)).filter(b => b >= 0)), onHead = new Uint8Array(n), idx = [];
    for (let i = 0; i < n; i++) { let top = 0; for (let q = 1; q < 4; q++) if (p.SW[i * 4 + q] > p.SW[i * 4 + top]) top = q; onHead[i] = headB.has(p.SI[i * 4 + top]) ? 1 : 0; }
    if (fo.from != null) idx.push(...p.I[fo.from]);
    else for (const [I, face] of [[p.I[1], 0], [p.I[0], 1]]) for (let t = 0; t < I.length; t += 3) if ((onHead[I[t]] & onHead[I[t + 1]] & onHead[I[t + 2]]) === face) idx.push(I[t], I[t + 1], I[t + 2]);
    shellGeo = shell(geos[0], {
      index: idx, where: grow, flow: fo.flow, ease: fo.ease, vary: fo.vary ?? .7,   // (longer and shorter in patches, as a real coat is)
      length: fo.length > 0 ? fo.length / scale : (FUR[plan.like] ?? .036) * shag * span,
      tile: (fo.tile > 0 ? fo.tile : Math.max(.015, Math.min(.12, plan.size * .07))) / scale,
    });
    if (!shellGeo.userData.fur.tris) shellGeo = null;
  }
  return { geos, shell: shellGeo, lo, hi };
}

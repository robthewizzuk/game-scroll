// Fit checks for people (studio tool "fit"): poses a city's street people the ways games pose them and measures, on the drawn
// mesh, the flaws that pictures had to catch by eye: clothes poking through the clothes over them, a carried thing floating off
// the hand or pushed through the thigh, a hand "in a pocket" lying on top of the jeans, a hem standing out from the body like a
// ledge. It runs in node (no browser, no graphics chip): about 6 s to build a plain-faced person, then a second or two a pose.
//
//   node scripts/studio.mjs fit                          the cast (8 street people) in every scene, a table of what is wrong where
//   node scripts/studio.mjs fit street=31,40 scenes=sit,pocketL      some people, some scenes
//   node scripts/studio.mjs fit --json                the numbers as JSON (for tools and the budget)
//   node scripts/studio.mjs fit --budget              fails if anything is worse than scripts/studio/fit-budget.json (the ratchet)
//   node scripts/studio.mjs fit --budget --update     writes today's numbers into the budget (after a fix made them better)
//   node scripts/studio.mjs fit --real                real faces (slower: about 20 s a person; the clothes are the same)
//
// How: the person's close mesh is posed on the CPU (three's SkinnedMesh.applyBoneTransform, as the chip does it), its normals
// worked out again, and each point told which garment it is (human({ slotsOut: true })). "Covered" means: in the standing pose,
// the garment over it is within 1.5 cm in front of it along its own normal, away from that garment's edges (and a sleeve covers only the arm). A poke is a covered
// point that has come out through the garment over it by more than 1.5 mm. What it cannot see: anything the graphics chip adds
// after posing (WebGPU cloth creases and the hair's strands are drawn there), and colour or light: that is the people sheet's job.
import './lib/no-canvas.mjs';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url)), BUDGET = join(HERE, 'fit-budget.json');
const T = await import('three'), { human } = await import('../../src/kit/models/human.js');

// ---- the cast and the scenes -------------------------------------------------------------------------------------------
/** The studio's cast: street people whose seeds between them wear every jacket, top and hair the street draws. */
export const CAST = [31, 32, 33, 34, 35, 36, 37, 38];
// what is under what (outer first): a point of the inner one covered by the outer at rest must stay under it
const LAYERS = ['jacket', 'top', 'legs', 'skin'];
const FINGERS = ['thumb', 'index', 'middle', 'ring', 'little'];
// each scene: a pose (rig.play), a gesture held (Idle.gesture), things in the hands, and how long to run it (s)
export const SCENES = {
  stand: { pose: 'idle' },
  walk1: { pose: 'walk', secs: 1.15, speed: 1.3 }, walk2: { pose: 'walk', secs: 1.45, speed: 1.3 },
  sit: { pose: 'sit' }, crouch: { pose: 'crouch' },
  pocketL: { pose: 'idle', gesture: ['pocket', 'L'], carry: { R: 'tote' } },
  pockets: { pose: 'idle', gesture: ['pockets'] },
  phone: { pose: 'idle', gesture: ['phone', 'R'], carry: { R: 'phone' } },
  cup: { pose: 'idle', gesture: ['cup', 'R'], carry: { R: 'cup' } },
  tote: { pose: 'idle', carry: { R: 'tote' } },
  toteWalk: { pose: 'walk', secs: 1.3, speed: 1.3, carry: { R: 'tote' } },
  shopping: { pose: 'idle', carry: { L: 'shopping' } },
  cross: { pose: 'idle', gesture: ['cross'] },
};
// how much is a flaw (and the table's marks): a poke deeper than 3 mm over more than 30 points, a thing 1.5 cm off the hand,
// 8 mm into the body over 20 points, a patch of one garment through another over half a centimetre across (standing), a pocket hand less than 40% under the cloth, a hem 4 cm off what is under it
export const LIMITS = { pokeMM: 3, pokePts: 30, gapCM: 1.5, throughMM: 8, throughPts: 20, pocketIn: .4, hemCM: 4, islandCM: .5 };

// ---- posing and measuring ------------------------------------------------------------------------------------------------
const v3 = new T.Vector3();
/** The posed close mesh: world positions and normals of every point (welded seam twins share a normal). */
function posed(p, m) {
  p.updateMatrixWorld(true); m.skeleton.update();
  const pos = m.geometry.attributes.position, n = pos.count, P = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { v3.fromBufferAttribute(pos, i); m.applyBoneTransform(i, v3); v3.applyMatrix4(m.matrixWorld); P[i * 3] = v3.x; P[i * 3 + 1] = v3.y; P[i * 3 + 2] = v3.z; }
  return { P, N: normalsOf(P, m.geometry.index.array, weldOf(m)) };
}
// the seam twins (and any other points at one place) as one, so a normal is the same on both sides of a seam
const welds = new WeakMap();
function weldOf(m) {
  let w = welds.get(m); if (w) return w;
  const pos = m.geometry.attributes.position, n = pos.count, at = new Map(); w = new Int32Array(n);
  for (let i = 0; i < n; i++) { const k = Math.round(pos.getX(i) * 1e5) + ',' + Math.round(pos.getY(i) * 1e5) + ',' + Math.round(pos.getZ(i) * 1e5); let r = at.get(k); if (r === undefined) at.set(k, r = i); w[i] = r; }
  welds.set(m, w); return w;
}
function normalsOf(P, I, W) {
  const N = new Float32Array(P.length);
  for (let t = 0; t < I.length; t += 3) {
    const a = W[I[t]], b = W[I[t + 1]], c = W[I[t + 2]];
    const ux = P[b * 3] - P[a * 3], uy = P[b * 3 + 1] - P[a * 3 + 1], uz = P[b * 3 + 2] - P[a * 3 + 2], vx = P[c * 3] - P[a * 3], vy = P[c * 3 + 1] - P[a * 3 + 1], vz = P[c * 3 + 2] - P[a * 3 + 2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    for (const q of [a, b, c]) { N[q * 3] += nx; N[q * 3 + 1] += ny; N[q * 3 + 2] += nz; }
  }
  for (let i = 0; i < W.length; i++) { const r = W[i]; const x = N[r * 3], y = N[r * 3 + 1], z = N[r * 3 + 2], l = Math.hypot(x, y, z) || 1; N[i * 3] = x / l; N[i * 3 + 1] = y / l; N[i * 3 + 2] = z / l; }
  return N;
}
/** A grid of points (2 cm cells) to find the nearest of a set quickly. */
function grid(P, ids, cell = .02) {
  const g = new Map(), key = (x, y, z) => ((Math.floor(x / cell) + 512) * 1024 + Math.floor(y / cell) + 512) * 1024 + Math.floor(z / cell) + 512;
  for (const i of ids) { const k = key(P[i * 3], P[i * 3 + 1], P[i * 3 + 2]); let l = g.get(k); if (!l) g.set(k, l = []); l.push(i); }
  /** the nearest point of the set to (x, y, z) within r (r up to 2 cells), or -1 */
  g.near = (x, y, z, r = .04, Q = P, ok = null) => {
    let best = -1, bd = r * r; const cx = Math.floor(x / cell), cy = Math.floor(y / cell), cz = Math.floor(z / cell), s = Math.ceil(r / cell);
    for (let a = -s; a <= s; a++) for (let b = -s; b <= s; b++) for (let c = -s; c <= s; c++) {
      const l = g.get(((cx + a + 512) * 1024 + cy + b + 512) * 1024 + cz + c + 512); if (!l) continue;
      for (const i of l) { const d = (Q[i * 3] - x) ** 2 + (Q[i * 3 + 1] - y) ** 2 + (Q[i * 3 + 2] - z) ** 2; if (d < bd && (!ok || ok(i))) { bd = d; best = i; } }
    }
    return best;
  };
  /** every point of the set within r of (x, y, z) */
  g.each = (x, y, z, r, fn) => {
    const cx = Math.floor(x / cell), cy = Math.floor(y / cell), cz = Math.floor(z / cell), s = Math.ceil(r / cell), r2 = r * r;
    for (let a = -s; a <= s; a++) for (let b = -s; b <= s; b++) for (let c = -s; c <= s; c++) {
      const l = g.get(((cx + a + 512) * 1024 + cy + b + 512) * 1024 + cz + c + 512); if (l) for (const i of l) if ((P[i * 3] - x) ** 2 + (P[i * 3 + 1] - y) ** 2 + (P[i * 3 + 2] - z) ** 2 < r2) fn(i);
    }
  };
  return g;
}
const facing = (N, i, j) => N[i * 3] * N[j * 3] + N[i * 3 + 1] * N[j * 3 + 1] + N[i * 3 + 2] * N[j * 3 + 2];
const dot3 = (A, i, B, j, N, k) => (A[i * 3] - B[j * 3]) * N[k * 3] + (A[i * 3 + 1] - B[j * 3 + 1]) * N[k * 3 + 1] + (A[i * 3 + 2] - B[j * 3 + 2]) * N[k * 3 + 2];

/** Which garment each point is, which bone moves it most, and each garment's edge (points within two rings of where it meets another). */
function anatomy(p, m) {
  const { of, names } = p.userData.slots, n = of.length, W = weldOf(m), I = m.geometry.index.array, SI = m.geometry.attributes.skinIndex, SW = m.geometry.attributes.skinWeight;
  const bones = m.skeleton.bones.map(b => b.name), top = new Int16Array(n);
  for (let i = 0; i < n; i++) { let bw = -1; for (let q = 0; q < 4; q++) { const w = SW.getComponent(i, q); if (w > bw) { bw = w; top[i] = SI.getComponent(i, q); } } }
  const slotOf = i => names[of[i]] ?? '?', by = {};
  for (let i = 0; i < n; i++) if (W[i] === i) (by[slotOf(i)] ||= []).push(i);
  // a garment's edge: points of a triangle that has another garment in it (at the welded points), then one ring more
  const edge = new Uint8Array(n), touch = new Map(), par = Int32Array.from({ length: n }, (_, i) => i), root = x => { while (par[x] !== x) x = par[x] = par[par[x]]; return x; };
  for (let t = 0; t < I.length; t += 3) {
    const v = [W[I[t]], W[I[t + 1]], W[I[t + 2]]], s = v.map(q => of[q]); if (s[0] !== s[1] || s[1] !== s[2]) for (const q of v) edge[q] = 1;
    for (let e = 0; e < 3; e++) { const a = v[e], b = v[(e + 1) % 3]; if (of[a] === of[b]) par[root(a)] = root(b); else { (touch.get(a) || touch.set(a, new Set()).get(a)).add(names[of[b]]); (touch.get(b) || touch.set(b, new Set()).get(b)).add(names[of[a]]); } }
  }
  // islands: a small patch of one garment wholly inside another (jeans showing through a T-shirt at the seat): pieces of a garment cut off
  // from the rest of it, bordered all round (80% or more) by one other garment
  const comp = new Map();
  for (let i = 0; i < n; i++) if (W[i] === i && LAYERS.includes(names[of[i]]) && names[of[i]] !== 'skin') { const r = root(i); let c = comp.get(r); if (!c) comp.set(r, c = { slot: names[of[i]], pts: [], by: {} }); c.pts.push(i); for (const k of touch.get(i) || []) c.by[k] = (c.by[k] || 0) + 1; }
  const islands = [];
  for (const c of comp.values()) {
    const all = (by[c.slot] || []).length, rim = Object.values(c.by).reduce((a, b) => a + b, 0), [inside, k] = Object.entries(c.by).sort((a, b) => b[1] - a[1])[0] || [];
    if (c.pts.length >= 3 && c.pts.length < Math.min(300, all * .05) && rim && k / rim >= .8) islands.push({ slot: c.slot, inside, pts: c.pts });
  }
  for (let t = 0; t < I.length; t += 3) { const v = [W[I[t]], W[I[t + 1]], W[I[t + 2]]]; if (v.some(q => edge[q] === 1) && of[v[0]] === of[v[1]] && of[v[1]] === of[v[2]]) for (const q of v) if (!edge[q]) edge[q] = 2; }
  const hand = sd => (by.skin || []).filter(i => { const b = bones[top[i]]; return b === 'hand' + sd || FINGERS.some(f => b.startsWith(f) && b.endsWith(sd)); });
  return { by, edge, touch, islands, top, bones, slotOf, hand: { L: hand('L'), R: hand('R') } };
}

/** Whether a point rides the arm (the sleeve, the hand): moved most by a bone from the upper arm out. */
const onArm = (A, i) => /^(arm|bicep|elbow|fore|twist|hand)/.test(A.bones[A.top[i]]);

/** At rest: for each inner garment's points, the garment over them (when one is), as [inner, outer, the outer's point]. */
function covered(rest, A) {
  const out = [];
  for (let a = 0; a < LAYERS.length; a++) for (let b = a + 1; b < LAYERS.length; b++) {
    const O = A.by[LAYERS[a]], In = A.by[LAYERS[b]]; if (!O?.length || !In?.length) continue;
    const g = grid(rest.P, O.filter(i => !A.edge[i]));
    for (const i of In) {
      if (A.edge[i]) continue;
      // (the outer garment's outer face: its normal the way the inner point's is; a collar's or a hem's inside faces the body)
      // (and not a sleeve over what is not the arm: one hanging by the thigh lies close over the jeans but does not cover them, and an arm held out lifts it off)
      const j = g.near(rest.P[i * 3], rest.P[i * 3 + 1], rest.P[i * 3 + 2], .02, rest.P, q => facing(rest.N, i, q) > .5 && (onArm(A, i) || !onArm(A, q))); if (j < 0) continue;
      const along = -dot3(rest.P, i, rest.P, j, rest.N, i), dx = rest.P[j * 3] - rest.P[i * 3], dy = rest.P[j * 3 + 1] - rest.P[i * 3 + 1], dz = rest.P[j * 3 + 2] - rest.P[i * 3 + 2];
      const side = Math.sqrt(Math.max(0, dx * dx + dy * dy + dz * dz - along * along));
      if (along > .0005 && along < .015 && side < .012) out.push([i, a, b]);
    }
  }
  return out;
}

/** Everything measured for one person in one scene. */
function measure(p, m, A, cover, sc, rest) {
  const now = posed(p, m), R = { pokes: [], held: [], pocket: null, hem: [] };
  // ---- clothes through clothes: covered points now out through what was over them (the nearest point of that garment, away from its edges)
  const grids = {};
  const by = new Map();
  for (const [i, a, b] of cover) {
    const g = grids[a] ||= grid(now.P, A.by[LAYERS[a]].filter(q => !A.edge[q]));
    const j = g.near(now.P[i * 3], now.P[i * 3 + 1], now.P[i * 3 + 2], .03, now.P, q => facing(now.N, i, q) > .5 && (onArm(A, i) || !onArm(A, q))); if (j < 0) continue;
    const d = dot3(now.P, i, now.P, j, now.N, j); if (d <= .0015) continue;
    const k = LAYERS[b] + ' through ' + LAYERS[a] + ' at ' + region(A.bones[A.top[i]]); let e = by.get(k); if (!e) by.set(k, e = { what: k, pts: 0, mm: 0, at: null });
    e.pts++; if (d * 1000 > e.mm) { e.mm = d * 1000; e.at = [now.P[i * 3], now.P[i * 3 + 1], now.P[i * 3 + 2]].map(v => +v.toFixed(3)); }
  }
  for (const isl of A.islands) {
    const lo = [9, 9, 9], hi = [-9, -9, -9]; for (const i of isl.pts) for (let q = 0; q < 3; q++) { lo[q] = Math.min(lo[q], now.P[i * 3 + q]); hi[q] = Math.max(hi[q], now.P[i * 3 + q]); }
    const c = lo.map((v, q) => +((v + hi[q]) / 2).toFixed(3)), cm = +(Math.hypot(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]) * 100).toFixed(1), count = new Map();
    for (const i of isl.pts) { const r = region(A.bones[A.top[i]]); count.set(r, (count.get(r) || 0) + 1); }
    R.islands ||= []; R.islands.push({ what: `${isl.slot} showing through ${isl.inside} at ${[...count].sort((a, b) => b[1] - a[1])[0][0]}`, pts: isl.pts.length, cm, at: c });
  }
  R.pokes = [...by.values()].map(e => ({ ...e, mm: +e.mm.toFixed(1) })).sort((x, y) => y.mm * y.pts - x.mm * x.pts);
  // ---- things in the hands: how far the thing is from its hand, and how far into the body it goes (or the body into it)
  const body = [...(A.by.skin || []), ...(A.by.legs || []), ...(A.by.top || []), ...(A.by.jacket || [])];
  for (const sd of ['L', 'R']) {
    const thing = p.carrying?.[sd]; if (!thing) continue;
    const Q = [], QN = []; thing.updateMatrixWorld(true);
    thing.traverse(o => { if (!o.isMesh) return; const pa = o.geometry.attributes.position, na = o.geometry.attributes.normal, nm = new T.Matrix3().getNormalMatrix(o.matrixWorld);
      for (let i = 0; i < pa.count; i++) { v3.fromBufferAttribute(pa, i).applyMatrix4(o.matrixWorld); Q.push(v3.x, v3.y, v3.z); if (na) { v3.fromBufferAttribute(na, i).applyMatrix3(nm).normalize(); QN.push(v3.x, v3.y, v3.z); } else QN.push(0, 0, 0); } });
    const q = Float32Array.from(Q), qn = Float32Array.from(QN), nq = q.length / 3, handPts = A.hand[sd], hs = new Set(handPts);
    let gap = Infinity; const hg = grid(now.P, handPts, .03);
    for (let i = 0; i < nq; i++) { const j = hg.near(q[i * 3], q[i * 3 + 1], q[i * 3 + 2], .06, now.P); if (j >= 0) gap = Math.min(gap, Math.hypot(q[i * 3] - now.P[j * 3], q[i * 3 + 1] - now.P[j * 3 + 1], q[i * 3 + 2] - now.P[j * 3 + 2])); }
    // (the thing's points inside the body: under the nearest body point along its normal; the arm that holds it left out)
    const holding = new Set(['hand', 'fore', 'twist', 'elbow', ...FINGERS].map(b => b + sd).concat(FINGERS.flatMap(f => [1, 2, 3].map(k => f + k + sd))));
    const bg = grid(now.P, body.filter(i => !hs.has(i) && !holding.has(A.bones[A.top[i]])));
    let inPts = 0, deep = 0, where = null;
    for (let i = 0; i < nq; i++) { const j = bg.near(q[i * 3], q[i * 3 + 1], q[i * 3 + 2], .04, now.P); if (j < 0) continue;
      const d = -((q[i * 3] - now.P[j * 3]) * now.N[j * 3] + (q[i * 3 + 1] - now.P[j * 3 + 1]) * now.N[j * 3 + 1] + (q[i * 3 + 2] - now.P[j * 3 + 2]) * now.N[j * 3 + 2]);
      if (d > .002) { inPts++; if (d > deep) { deep = d; where = region(A.bones[A.top[j]]); } } }
    // (and the body's points inside the thing, by the thing's own normals: a thigh through a bag)
    const tg = grid(q, Array.from({ length: nq }, (_, i) => i));
    for (const i of body) { if (hs.has(i)) continue; const j = tg.near(now.P[i * 3], now.P[i * 3 + 1], now.P[i * 3 + 2], .03, q); if (j < 0 || !qn[j * 3 + 1] && !qn[j * 3] && !qn[j * 3 + 2]) continue;
      const d = -dot3(now.P, i, q, j, qn, j); if (d > .002) { inPts++; if (d > deep) { deep = d; where = region(A.bones[A.top[i]]); } } }
    R.held.push({ hand: sd, thing: thing.userData.carried || thing.name || 'thing', gapCM: +(gap * 100).toFixed(1), throughPts: inPts, throughMM: +(deep * 1000).toFixed(1), at: where });
  }
  // ---- a hand in a pocket: how much of it is under the cloth of the legs
  if (sc.gesture && /^pockets?$/.test(sc.gesture[0])) {
    const lg = grid(now.P, (A.by.legs || []).filter(i => !A.edge[i]));
    for (const sd of sc.gesture[0] === 'pockets' ? ['L', 'R'] : [sc.gesture[1]]) {
      let under = 0, on = 0, n = 0;
      for (const i of A.hand[sd]) { const j = lg.near(now.P[i * 3], now.P[i * 3 + 1], now.P[i * 3 + 2], .05); if (j < 0) continue; n++; const d = dot3(now.P, i, now.P, j, now.N, j); if (d < -.001) under++; else if (d < .015) on++; }
      const all = A.hand[sd].length || 1; (R.pocket ||= []).push({ hand: sd, under: +(under / all).toFixed(2), lyingOn: +(on / all).toFixed(2), near: +(n / all).toFixed(2) });
    }
  }
  // ---- hems: where a jacket or a loose top ends over what is under it, how far its edge stands out past the surface just below it (a ledge
  // over the seat): the inner points along the edge, and the most any of the garment's points within 5 cm above them stand out along
  // their normal (front and back, in the person's own frame)
  const hips = new T.Vector3(); p.bones.hips.getWorldPosition(hips);
  for (const [o, under] of [['jacket', ['top', 'legs']], ['top', ['legs']]]) {
    const O = A.by[o]; if (!O?.length) continue;
    const og = grid(now.P, O.filter(j => !/^(arm|bicep|elbow|fore|twist|hand|shoulder|collar)/.test(A.bones[A.top[j]])), .03), worst = { front: 0, back: 0 };   // (the sleeves hang there too)
    for (const u of under) for (const i of A.by[u] || []) {
      if (A.edge[i] !== 1 || !A.touch.get(i)?.has(o)) continue; const y = now.P[i * 3 + 1]; if (y > hips.y + .15 || y < hips.y - .35) continue;
      let out = 0; og.each(now.P[i * 3], y, now.P[i * 3 + 2], .06, j => {   // (only what is right above: its sideways offset, beside the normal, under 1.5 cm)
        const dy = now.P[j * 3 + 1] - y; if (dy < .003 || dy > .05) return; const o = -dot3(now.P, i, now.P, j, now.N, i);
        const w2 = (now.P[j * 3] - now.P[i * 3]) ** 2 + (now.P[j * 3 + 2] - now.P[i * 3 + 2]) ** 2; if (w2 - o * o < .015 ** 2) out = Math.max(out, o); });
      const k = now.P[i * 3 + 2] - hips.z < 0 ? 'back' : 'front'; worst[k] = Math.max(worst[k], -out < 0 ? out : 0);
    }
    R.hem.push({ garment: o, frontCM: +(worst.front * 100).toFixed(1), backCM: +(worst.back * 100).toFixed(1) });
  }
  return R;
}
// a bone's name as a place on the body
function region(b = '') {
  const s = b.endsWith('L') ? ' (left)' : b.endsWith('R') ? ' (right)' : '', r = b.replace(/[LR]$/, '').replace(/\d$/, '');
  return ({ hips: 'the seat and hips', waist: 'the waist', belly: 'the belly', spine: 'the back', chest: 'the chest', neck: 'the neck', collar: 'the shoulders', shoulder: 'the shoulders', arm: 'the upper arm', bicep: 'the upper arm', elbow: 'the elbow', fore: 'the forearm', twist: 'the forearm', hand: 'the hand',
    hip: 'the hip', leg: 'the thigh', knee: 'the knee', shin: 'the shin', foot: 'the foot', toe: 'the toes', coat: 'the hem' }[r] || 'the ' + r) + s;
}

const RANDOM = Math.random, dice = s => { let a = s * 2654435761 >>> 0; return () => { a = a + 0x6D2B79F5 >>> 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; };
// (the dice for what a person draws by itself: a breath's phase, a blink. three draws four numbers for each thing's id as it is made, so
// those come from elsewhere: on one stream, a person made of one more mesh breathed at another point and measured a hem 5 mm off)
const seeded = s => { const d = dice(s); return () => { const k = Error.stackTraceLimit; Error.stackTraceLimit = 2; const st = new Error().stack; Error.stackTraceLimit = k; return st.includes('generateUUID') ? RANDOM() : d(); }; };
// ---- running it --------------------------------------------------------------------------------------------------------
/** Runs the scenes for each person: [{ who, outfit, scenes: { name: measure() } }]. */
export async function fit({ street = CAST, looks, scenes = Object.keys(SCENES), real = false, log = () => {} } = {}) {
  const { Idle } = await import('../../src/kit/models/human-idle.js'), out = [];
  for (const seed of street) {
    const o = { ...(looks?.[seed] ?? human.street(seed, real ? {} : { look: 'clean' })), slotsOut: true, strands: false };
    const t0 = Date.now(); await human.ready([o]);
    // each scene from a fresh person (the pieces are kept, so it is quick) and the same dice: a scene measured alone or after others reads the same
    const fresh = () => { Math.random = seeded(seed); const p = human(o); let m; p.traverse(c => { if (!m && c.isSkinnedMesh && c.name === 'human0') m = c; });
      if (!m || !p.userData.slots) throw new Error('no close mesh with garments for street ' + seed);
      p.rig.steps = false; if (p.idle) p.idle.on = false; return { p, m }; };
    const settle = (p, secs, speed = 0) => { for (let i = 0, n = Math.round(secs * 30); i < n; i++) p.rig.update(1 / 30, speed ? { speed } : undefined); };
    let { p, m } = fresh(); p.rig.play('idle', { fade: 0 }); settle(p, 1);
    const A = anatomy(p, m), rest = posed(p, m), cover = covered(rest, A), wear = o.outfit, who = { seed, sex: o.sex, age: o.age, hair: o.hairStyle, wear: [wear.jacket?.kind, wear.top?.kind, wear.legs?.kind].filter(Boolean).join(' + ') };
    const res = { who, covered: cover.length, scenes: {} };
    for (const name of scenes) {
      const sc = SCENES[name]; if (!sc) throw new Error(`no scene '${name}' (${Object.keys(SCENES).join(', ')})`);
      ({ p, m } = fresh());
      for (const [sd, what] of Object.entries(sc.carry || {})) p.carry(what, { hand: sd });
      p.rig.play(sc.pose, { fade: 0 }); settle(p, .5, sc.speed);
      if (sc.gesture) { const idle = p.idle || (p.rig.idle = new Idle(p, p.rig)); idle.gesture(sc.gesture[0], { hold: true, side: sc.gesture[1] }); }
      settle(p, sc.secs ?? 2.5, sc.speed);
      res.scenes[name] = measure(p, m, A, cover, sc, rest);
    }
    Math.random = RANDOM;
    log(`street ${seed} (${who.sex}, ${who.age}, ${who.wear}, ${who.hair} hair): ${((Date.now() - t0) / 1000).toFixed(1)} s`);
    out.push(res);
  }
  return out;
}

/** The flaws in a run, worst first, as lines (and the numbers the budget keeps, keyed by person, scene and kind). */
export function flaws(runs, L = LIMITS) {
  const lines = [], nums = {};
  for (const r of runs) for (const [sc, R] of Object.entries(r.scenes)) {
    const at = `street ${r.who.seed} ${sc}`, put = (k, v) => { nums[`${r.who.seed}/${sc}/${k}`] = v; };
    for (const e of R.islands || []) { put('island ' + e.what, e.cm); if (sc === 'stand' && e.cm > L.islandCM) lines.push([e.cm * 1e4, `street ${r.who.seed}: ${e.what}, a patch ${e.cm} cm across standing (${e.pts} points, at ${e.at.join(', ')})`]); }
    for (const e of R.pokes) { put('poke ' + e.what, e.mm); if (e.mm > L.pokeMM && e.pts > L.pokePts) lines.push([e.mm * e.pts, `${at}: ${e.what}, ${e.pts} points, up to ${e.mm} mm (at ${e.at.join(', ')})`]); }
    for (const h of R.held) { put(`gap ${h.thing} ${h.hand}`, h.gapCM); put(`through ${h.thing} ${h.hand}`, h.throughMM);
      if (h.gapCM > L.gapCM) lines.push([h.gapCM * 1000, `${at}: the ${h.thing} is ${h.gapCM} cm off the ${h.hand === 'L' ? 'left' : 'right'} hand`]);
      if (h.throughMM > L.throughMM && h.throughPts > L.throughPts) lines.push([h.throughMM * h.throughPts, `${at}: the ${h.thing} and the body go ${h.throughMM} mm into each other at ${h.at} (${h.throughPts} points)`]); }
    for (const k of R.pocket || []) { put('pocket ' + k.hand, k.under);
      if (k.under < L.pocketIn) lines.push([(1 - k.under) * 5000, `${at}: the ${k.hand === 'L' ? 'left' : 'right'} hand is only ${Math.round(k.under * 100)}% in its pocket (${Math.round(k.lyingOn * 100)}% lying on the cloth)`]); }
    for (const h of R.hem) { put(`hem ${h.garment} back`, h.backCM); put(`hem ${h.garment} front`, h.frontCM);
      for (const s of ['back', 'front']) if (h[s + 'CM'] > L.hemCM) lines.push([h[s + 'CM'] * 1000, `${at}: the ${h.garment}'s hem stands ${h[s + 'CM']} cm off the body at the ${s}`]); }
  }
  return { lines: lines.sort((a, b) => b[0] - a[0]).map(l => l[1]), nums };
}

// the budget: the worst number each kind may reach (bigger is worse, but for a pocket, where less is worse)
const worse = (k, now, was) => k.includes('/island ') ? now > was + .5 : k.includes('/pocket ') ? now < was - .05 : k.includes('/gap ') || k.includes('/hem ') ? now > was + .3 : now > was + 1;
export function overBudget(nums, budget) {
  const out = [];
  for (const [k, v] of Object.entries(nums)) if (k in budget ? worse(k, v, budget[k]) : (k.includes('/poke ') && v > LIMITS.pokeMM) || k.includes('/island ') || (k.includes('/pocket ') && v < LIMITS.pocketIn)) out.push(`${k}: ${v} (budget ${budget[k] ?? 'none, a new flaw'})`);
  return out;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const argv = process.argv.slice(2), kv = Object.fromEntries(argv.filter(a => a.includes('=')).map(a => a.split('=')));
  const street = kv.street ? kv.street.split(',').map(Number) : CAST, scenes = kv.scenes ? kv.scenes.split(',') : Object.keys(SCENES), json = argv.includes('--json');
  const runs = await fit({ street, scenes, real: argv.includes('--real'), log: json ? () => {} : s => console.log(s) }), { lines, nums } = flaws(runs);
  if (json) { console.log(JSON.stringify({ runs, flaws: lines, nums }, null, 1)); process.exit(0); }
  console.log(lines.length ? `\n${lines.length} flaws, worst first:\n  ` + lines.join('\n  ') : '\nno flaws past the limits');
  if (argv.includes('--budget')) {
    const budget = existsSync(BUDGET) ? JSON.parse(readFileSync(BUDGET, 'utf8')) : {};
    if (argv.includes('--update')) { writeFileSync(BUDGET, JSON.stringify(Object.fromEntries(Object.entries({ ...budget, ...nums }).sort()), null, 0).replace(/,"/g, ',\n"') + '\n'); console.log('budget written:', BUDGET); }
    else { const over = overBudget(nums, budget); if (over.length) { console.log(`\nworse than the budget (${BUDGET}):\n  ` + over.join('\n  ')); process.exit(1); } console.log('\nwithin the budget'); }
  }
  process.exit(0);
}

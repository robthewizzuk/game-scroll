// gs.poses MotionMatch: starts, stops and turns that look captured, from moves made in code.
//
// A person's walk is usually a blend: walk, jog and run mixed by the speed, the body turned to where it is going. It never
// knows what comes next, so it leans into a stop only once it is stopping and banks into a turn only once it is turning.
// Motion matching plays the moves from a library instead, picking the frame that fits best a few times a second: where the
// person is going over the next 0.7 s (a spring on the stick, as a game's controller has it), how fast they are going now,
// and where their feet are. The library is made here, once, in code (no capture): the same person's walks, jogs and runs
// played along a set of courses (starts and stops at each speed, turns of 45 to 180 degrees either way, circles, speeding
// up and slowing down), each frame posed knowing the course ahead (leaning back before a stop and forward into a start,
// banking before a turn), so the frames picked carry that knowledge into play. A jump from one frame to another is never
// seen: the difference is carried and dies away in about a tenth of a second (inertialization).
//
//   const mm = new gs.poses.MotionMatch(person.rig);           // the library is made the first time (about 0.3 s: in make())
//   update(dt) {
//     const m = mm.step(dt, { x: stickX * 3, z: stickY * 3 });  // the velocity wanted (m/s); face: a heading to look along
//     person.position.set(m.x, 0, m.z); person.rotation.y = m.yaw;
//     person.rig.update(dt, { speed: m.speed });                // the rig plays the matched pose ('matched'), with its face, breath...
//   }
//
// The search is a sweep over the library's frames in runs of 16, each run skipped when even its nearest corner is further
// than the best found (a few thousand frames, about 0.05 ms a search). Kit use: gs.poses.MotionMatch; city.js full people.
import { Matrix4, Quaternion, Vector3 } from 'three';
import { person } from './skin.js';
import { Rig, LIFELIKE } from './poses.js';

const FPS = 30, DT = 1 / FPS, FUT = [.2, .4, .7];
const J = ['hips', 'spine', 'head', 'armL', 'foreL', 'handL', 'armR', 'foreR', 'handR', 'legL', 'shinL', 'footL', 'legR', 'shinR', 'footR'];
const C = J.length * 3 + 4;        // numbers a frame's pose: three a joint, the hips' x, y, z, and the lean added (for the tests)
const F = FUT.length * 4 + 2 + 8 + 2;  // numbers a frame's features: future points and headings, the velocity, the feet and their velocities, where in its stride
const RUN = 16;                    // frames a run in the search
const PHASE = 2.5;   // (how much it counts to keep in step: a jump to the other half of a stride is a step out of time)
const WEIGHT = [...FUT.flatMap(() => [1, 1, 1.4, 1.4]), 1.2, 1.2, 1.4, 1.4, 1.4, 1.4, .9, .9, .9, .9, PHASE, PHASE];
const BLEND_WALK = { idle: 0, walk: 1.4, jog: 3.2, run: 5.4 };
const hl = h => 4 * Math.LN2 / Math.max(1e-5, h) / 2;   // a spring's half-life as its damping, halved (critically damped)
const wrap = a => Math.atan2(Math.sin(a), Math.cos(a));

/** A critically damped spring on a velocity (towards gx, gz, half-life h): moves s { x, z, vx, vz, ax, az } on by dt. */
export function spring(s, gx, gz, h, dt) {
  const y = hl(h), e = Math.exp(-y * dt);
  for (const [p, v, a, g] of [['x', 'vx', 'ax', gx], ['z', 'vz', 'az', gz]]) {
    const j0 = s[v] - g, j1 = s[a] + j0 * y;
    s[p] = e * ((-j1) / (y * y) + (-j0 - j1 * dt) / y) + j1 / (y * y) + j0 / y + g * dt + s[p];
    s[v] = e * (j0 + j1 * dt) + g; s[a] = e * (s[a] - j1 * y * dt);
  }
  return s;
}
/** The same for a heading (towards goal, half-life h): moves s { yaw, w } on by dt, the short way round. */
export function turnSpring(s, goal, h, dt) {
  const y = hl(h), e = Math.exp(-y * dt), j0 = wrap(s.yaw - goal), j1 = s.w + j0 * y;
  s.yaw = wrap(e * (j0 + j1 * dt) + goal); s.w = e * (s.w - j1 * y * dt);
  return s;
}

/** The controller's two springs, for a game moving someone else the same way: velocity(s, gx, gz, half, dt), heading(s, goal, half, dt). */
export const springs = { velocity: spring, heading: turnSpring };

// The courses the library is played along: what a player's stick asks for over a few seconds (a velocity wanted, world x, z),
// from a start facing +z. Each at a walk, a jog and a run.
function courses() {
  const out = [], at = (list) => t => { let g = list[0]; for (const k of list) if (t >= k[0]) g = k; return [g[1], g[2]]; };
  for (const s of [1.4, 3.2, 5.4]) {
    out.push({ name: `start and stop at ${s}`, v0: 0, len: 5.2, goal: at([[0, 0, 0], [.5, 0, s], [3.2, 0, 0]]) });
    out.push({ name: `stop short at ${s}`, v0: s, len: 2.6, goal: at([[0, 0, s], [.6, 0, 0]]) });
    for (const d of [45, 90, 135, 180, -45, -90, -135]) {
      const a = d * Math.PI / 180;
      out.push({ name: `turn ${d} at ${s}`, v0: s, len: 3.6, goal: at([[0, 0, s], [1, s * Math.sin(a), s * Math.cos(a)]]) });
    }
    for (const r of [4, 9]) for (const side of [1, -1]) out.push({ name: `circle r ${r} at ${s}`, v0: s, len: 4.5, goal: t => { const a = side * s / r * t; return [s * Math.sin(a), s * Math.cos(a)]; } });
  }
  out.push({ name: 'walk to run', v0: 1.4, len: 4, goal: at([[0, 0, 1.4], [1.2, 0, 5.4]]) });
  out.push({ name: 'run to walk', v0: 5.4, len: 4, goal: at([[0, 0, 5.4], [1.2, 0, 1.4]]) });
  out.push({ name: 'jog to walk', v0: 3.2, len: 3.5, goal: at([[0, 0, 3.2], [1, 0, 1.4]]) });
  out.push({ name: 'stood', v0: 0, len: 3, goal: () => [0, 0] });
  return out;
}

const LIBS = new Map();
/**
 * The library: every course simulated (the controller's own springs) and posed by a person's rig frame by frame, knowing the
 * course ahead, the body really moved along it so its steps are really taken (stride.js: feet that stay put, braking steps,
 * a turn opened with the near foot). { poses (C a frame: the joints' turns from their rest, as the rig left them after its
 * steps, and the hips), feats (F a frame, scaled), take (the course each frame is in), last (its last frame), frames, mean,
 * scale, runs (each run's least and most feature), ms (how long it took to make) }. Made once for each key.
 * o: half, faceHalf (the controller's springs), make (a figure to pose it with: () => gs.models.human(...) for people of
 * that build; by default a gs.poses person on the lifelike moves), key (what it is kept under: one for each make).
 */
export function library({ half = .22, faceHalf = .14, make = null, key = make ? 'own' : 'person' } = {}) {
  const id = `${key} ${half} ${faceHalf}`; if (LIBS.has(id)) return LIBS.get(id);
  const t0 = performance.now(), fig = make ? make() : person({ hair: null });
  const rig = make ? fig.rig : new Rig(fig.rig.parts, { height: 1.8, poses: LIFELIKE, weight: 1, body: fig, momentum: true });
  rig.manner = null; rig.idle = null; rig.lead = null; rig.follow = null; rig.face = null; rig.breath = null; rig.hands = null; rig.grime = null;   // (the bare moves: each person's own goes on top in play)
  const R = Object.fromEntries(J.map(k => [k, rig.parts[k]])), base = J.map(k => rig.base.get(k) || [0, 0, 0]);
  const poses = [], drawn = [], pre = [], feats = [], take = [], last = [], down = [], gait = [], fl = new Vector3(), fr = new Vector3(), inv = new Matrix4();
  const WARM = Math.round(.8 * FPS);   // (frames played before a course is kept: the steps settle into it)
  courses().forEach((c, ci) => {
    // the course: the controller's springs at 30 a second, from a moment before it (at its first speed) to a second past its end
    const n = Math.round(c.len * FPS), more = Math.round(1 * FPS), T = [], s = { x: 0, z: -c.v0 * WARM * DT, vx: 0, vz: c.v0, ax: 0, az: 0 }, f = { yaw: 0, w: 0 };
    for (let i = -WARM; i < n + more; i++) {
      const [gx, gz] = i < 0 ? [0, c.v0] : c.goal(i * DT), sp = Math.hypot(gx, gz);
      T.push({ x: s.x, z: s.z, vx: s.vx, vz: s.vz, yaw: f.yaw, w: f.w, speed: Math.hypot(s.vx, s.vz) });
      spring(s, gx, gz, half, DT); if (sp > .2) turnSpring(f, Math.atan2(gx, gz), faceHalf, DT); else f.w *= .8;
    }
    // posed along it: the rig blends its walks by the speed as any person's would, its body moved and turned as the course
    // goes, then leaned with what is coming (back before a stop, forward into a start)
    rig.layers = [{ name: 'idle', w: 1, phase: 0 }]; rig.blendOn = false; rig.blendK = 0; rig.bw = null; rig.mom = null; rig.sw = null; rig.blendPhase = rig.blendClock = null;
    rig.stride?.off(); rig.steps = true;
    if (rig.stride && !rig.stride.seen) { const real = rig.stride, ap = real.apply.bind(real);   // (the pose as drawn, the moment before the steps are taken over it)
      rig.stride = Object.assign(Object.create(real), { seen: true, apply: (...a) => { J.forEach((k, j) => { const r = R[k]?.rotation; pre[j] = r ? { x: r.x, y: r.y, z: r.z } : null; }); pre.hips = R.hips.position.clone(); return ap(...a); }, off: () => real.off() }); }
    let prev = null;
    const first = poses.length / C;
    for (let i = 0; i < T.length - more; i++) {
      const p = T[i], ahead = T[Math.min(T.length - 1, i + 10)];
      fig.position.set(p.x, 0, p.z); fig.rotation.set(0, p.yaw, 0); fig.updateMatrixWorld(true);
      rig.blend(BLEND_WALK, p.speed); rig.update(DT, { speed: p.speed, turn: p.w });
      if (i < WARM) continue;
      const acc = (ahead.speed - p.speed) / (10 * DT);   // (the change of speed over the next third of a second)
      const lean = Math.max(-.22, Math.min(.18, acc * .045)) * Math.min(1, (p.speed + ahead.speed) / 1.5 + .25);
      // the pose twice: as the steps left it (played as it is where no steps are taken), and as drawn before them (where the
      // person's own steps are taken again over it)
      for (const [list, snap] of [[poses, null], [drawn, pre]]) {
        const row = new Float32Array(C);
        J.forEach((k, j) => { const r = snap ? snap[j] : R[k]?.rotation; if (r) { row[j * 3] = wrap(r.x - base[j][0]); row[j * 3 + 1] = wrap(r.y - base[j][1]); row[j * 3 + 2] = wrap(r.z - base[j][2]); } });
        row[3] += lean * .65; row[0] += lean * .35; row[6] -= lean * .5;   // (spine and hips into it, the head kept level)
        const hp = snap ? snap.hips : R.hips.position; row[J.length * 3] = hp.x; row[J.length * 3 + 1] = hp.y; row[J.length * 3 + 2] = hp.z; row[J.length * 3 + 3] = lean;
        list.push(...row);
      }
      // where the feet are, in the person's own frame (x to the left, z ahead), and how fast they go there
      fig.updateMatrixWorld(true); inv.copy(fig.matrixWorld).invert();
      R.footL.getWorldPosition(fl); R.footR.getWorldPosition(fr); const wy = [fl.y, fr.y];
      const feet = [fl.x, fl.z, fr.x, fr.z], cy = Math.cos(p.yaw), sy = Math.sin(p.yaw), local = (dx, dz) => [dx * cy - dz * sy, dx * sy + dz * cy];
      fl.applyMatrix4(inv); fr.applyMatrix4(inv);
      const fv = prev ? [...local((feet[0] - prev[0]) / DT, (feet[1] - prev[1]) / DT), ...local((feet[2] - prev[2]) / DT, (feet[3] - prev[3]) / DT)] : [0, 0, 0, 0];
      prev = feet;
      { let g = 0, gw = 0, st = 0, len = 0; const k2 = rig.blendK > 0 && rig.bw ? rig.blendK : 0;   // (how much of the pose stands, and walks: what the steps are told in play)
        if (k2) for (const nm in rig.bw) { const d = rig.poses[nm], w = rig.bw[nm] * k2; if (!d?.ground || w <= 0) continue; g += w; if (d.rate) { gw += w; st += w * (d.stance ?? .6); len += w / d.rate; } }
        for (const l of rig.layers) { const d = rig.poses[l.name], w = l.w * (1 - k2); if (!d?.ground || w <= 0 || l.pin) continue; g += w; if (d.rate) { gw += w; st += w * (d.stance ?? .6); len += w / d.rate; } }
        gait.push(g, gw, gw ? st / gw : 1, rig.blendPhase ?? rig.layers[rig.layers.length - 1].phase ?? 0, len); }
      const ph = gait[gait.length - 2] * Math.PI * 2, gw = gait[gait.length - 4];
      feats.push(...features(T, i, p, cy, sy, [fl.x, fl.z, fr.x, fr.z], fv), Math.sin(ph) * gw, Math.cos(ph) * gw);
      take.push(ci); down.push(Math.hypot(fv[0], fv[1]), wy[0], Math.hypot(fv[2], fv[3]), wy[1]);
    }
    const end = poses.length / C - 1; for (let i = first; i <= end; i++) last.push(end);
  });
  const frames = take.length, mean = new Float32Array(F), scale = new Float32Array(F), raw = Float32Array.from(feats);
  // each kind of feature brought to the same spread (the four of a point together, so a direction keeps its shape), then weighted
  const groups = [...FUT.flatMap((_, k) => [[k * 4, k * 4 + 1], [k * 4 + 2, k * 4 + 3]]), [FUT.length * 4, FUT.length * 4 + 1], [FUT.length * 4 + 2, FUT.length * 4 + 5], [FUT.length * 4 + 6, FUT.length * 4 + 9], [FUT.length * 4 + 10, FUT.length * 4 + 11]];
  for (let d = 0; d < F; d++) { let m = 0; for (let i = 0; i < frames; i++) m += raw[i * F + d]; mean[d] = m / frames; }
  for (const [a, b] of groups) { let v = 0; for (let d = a; d <= b; d++) for (let i = 0; i < frames; i++) v += (raw[i * F + d] - mean[d]) ** 2; const sd = Math.sqrt(v / (frames * (b - a + 1))) || 1; for (let d = a; d <= b; d++) scale[d] = WEIGHT[d] / sd; }
  for (let i = 0; i < frames; i++) for (let d = 0; d < F; d++) raw[i * F + d] = (raw[i * F + d] - mean[d]) * scale[d];
  const runs = [];
  for (let a = 0; a < frames; a += RUN) { const lo = new Float32Array(F).fill(Infinity), hi = new Float32Array(F).fill(-Infinity); for (let i = a; i < Math.min(frames, a + RUN); i++) for (let d = 0; d < F; d++) { const v = raw[i * F + d]; if (v < lo[d]) lo[d] = v; if (v > hi[d]) hi[d] = v; } runs.push({ a, b: Math.min(frames, a + RUN), lo, hi }); }
  if (!make) fig.traverse(o => { o.geometry?.dispose?.(); o.skeleton?.dispose?.(); });   // (a made figure's shapes may be shared: left to its kit)
  // which feet are down in each frame (still on the ground, as the steps put them): the feet locked there in play
  let low = Infinity; for (let i = 1; i < down.length; i += 2) low = Math.min(low, down[i]);
  const feet = new Uint8Array(frames); for (let i = 0; i < frames; i++) feet[i] = (down[i * 4] < 1.0 && down[i * 4 + 1] < low + .035 ? 1 : 0) | (down[i * 4 + 2] < 1.0 && down[i * 4 + 3] < low + .035 ? 2 : 0);
  const lib = { feet, gait: Float32Array.from(gait), drawn: Float32Array.from(drawn), poses: Float32Array.from(poses), feats: raw, take: Int32Array.from(take), last: Int32Array.from(last), frames, mean, scale, runs, joints: J, courses: courses().map(c => c.name), ms: performance.now() - t0 };
  LIBS.set(id, lib); return lib;
}
// a frame's features in the person's own frame: the course 0.2, 0.4 and 0.7 s ahead (where, and which way they face), the
// velocity now, the feet and their velocities
function features(T, i, p, cy, sy, feet, fv) {
  const out = [], local = (dx, dz) => [dx * cy - dz * sy, dx * sy + dz * cy];
  for (const t of FUT) { const q = T[Math.min(T.length - 1, i + Math.round(t * FPS))], [lx, lz] = local(q.x - p.x, q.z - p.z), a = q.yaw - p.yaw; out.push(lx, lz, Math.sin(a), Math.cos(a)); }
  out.push(...local(p.vx, p.vz), ...feet, ...fv);
  return out;
}

// With a rig that takes real steps (stride.js: made with the body it moves, as gs.models.human is), its own steps go on over the
// frame playing, told how much of that frame stands and walks and where in its stride it is, as the library's rig had it
class Steps {
  constructor(stride, mm) { this.stride = stride; this.mm = mm; }
  get feet() { return this.stride.feet; } get plan() { return this.stride.plan; } set plan(v) { this.stride.plan = v; }   // (as the rig's own: footsteps for a game's sounds)
  off() { this.stride.off(); }
  apply(dt, speed) {
    const L = this.mm.lib, i = Math.min(L.frames - 1, Math.floor(this.mm.frame)) * 5, G = L.gait, size = this.mm.rig.size || 1;
    this.stride.apply(dt, speed, G[i], G[i + 1], G[i + 2], G[i + 3], G[i + 4] > 0 ? Math.min(2.6, Math.abs(speed) / (G[i + 4] * size)) : 0);
  }
}
// Feet kept where they were put down: after the rig has posed the frame playing, a foot that frame has down stays where it
// touched the ground, its leg bent again to reach it (two bones, the knee kept in the plane it was posed in, the foot as
// posed), until it lifts (then it goes back to the pose in a few hundredths of a second) or the body has gone too far from it.
const _a = new Vector3(), _k = new Vector3(), _f = new Vector3(), _t = new Vector3(), _u = new Vector3(), _v = new Vector3(), _n = new Vector3();
const _d1 = new Vector3(), _d2 = new Vector3(), _q = new Quaternion(), _q2 = new Quaternion(), _qp = new Quaternion(), _qf = new Quaternion();
class FootLock {
  constructor(rig, mm) {
    this.rig = rig; this.mm = mm; this.on = true;
    this.legs = [['legL', 'shinL', 'footL', 1], ['legR', 'shinR', 'footR', 2]].map(([u, l, e, bit]) => ({ up: rig.parts[u], lo: rig.parts[l], end: rig.parts[e], bit, at: null, w: 0 }));
    this.reach = .3 * (rig.height || 1.8) / 1.8; this.plan = false;
    this.feet = this.legs.map(() => ({ down: false, landed: false }));   // (as a rig's own steps have them: footsteps for a game's sounds)
  }
  off() { for (const g of this.legs) { g.at = null; g.w = 0; } }
  apply(dt) {
    const L = this.mm.lib, f = L.feet[Math.min(L.frames - 1, Math.round(this.mm.frame))], k = 1 - Math.exp(-dt / .03);
    for (const g of this.legs) {
      if (!g.up || !g.lo || !g.end) continue;
      g.up.parent.updateWorldMatrix(true, false); g.up.updateWorldMatrix(false, true);
      g.end.getWorldPosition(_f);
      if (f & g.bit) { if (!g.at) { g.at = _f.clone(); g.w = 1; } }
      else if (g.at && g.w < .01) g.at = null;
      if (g.at && _f.distanceTo(g.at) > this.reach) g.at = null;   // (too far: let it go to step again)
      if (!(g.at && f & g.bit)) g.w *= 1 - k;   // (lifted: back to the pose)
      const ft = this.feet[g.bit - 1], down = !!(g.at && f & g.bit); ft.landed = down && !ft.down; ft.down = down;
      if (!g.at || g.w < .001) continue;
      _t.copy(_f).lerp(g.at, g.w);
      this.bend(g, _t);
    }
  }
  // the leg bent to put the ankle at t, the foot kept as it lay in the world
  bend(g, t) {
    g.up.getWorldPosition(_a); g.lo.getWorldPosition(_k); g.end.getWorldPosition(_f);
    const l1 = _a.distanceTo(_k), l2 = _k.distanceTo(_f); if (l1 < 1e-5 || l2 < 1e-5) return;
    g.end.getWorldQuaternion(_qf);
    _u.subVectors(t, _a); const d = Math.max(Math.abs(l1 - l2) + 1e-4, Math.min(l1 + l2 - 1e-4, _u.length())); _u.normalize();
    // the knee's side: where it was, off the line from hip to the ankle
    _n.subVectors(_k, _a); _v.subVectors(_f, _a).normalize(); _n.addScaledVector(_v, -_n.dot(_v));
    _q.setFromUnitVectors(_v, _u); _n.applyQuaternion(_q); _n.addScaledVector(_u, -_n.dot(_u)); if (_n.lengthSq() < 1e-10) return; _n.normalize();
    const a1 = (l1 * l1 - l2 * l2 + d * d) / (2 * d), h = Math.sqrt(Math.max(0, l1 * l1 - a1 * a1));
    const kn = _v.copy(_a).addScaledVector(_u, a1).addScaledVector(_n, h);   // (the knee's new place)
    // the thigh turned from its old line to the new, then the shin
    const turn = (bone, from, to) => { bone.getWorldQuaternion(_q2); _q.setFromUnitVectors(from, to).multiply(_q2); bone.parent.getWorldQuaternion(_qp); bone.quaternion.copy(_qp.invert().multiply(_q)); bone.updateWorldMatrix(false, true); };
    turn(g.up, _d1.subVectors(_k, _a).normalize(), _d2.subVectors(kn, _a).normalize());
    g.lo.getWorldPosition(_k); g.end.getWorldPosition(_f);
    turn(g.lo, _d1.subVectors(_f, _k).normalize(), _d2.subVectors(t, _k).normalize());
    g.end.parent.getWorldQuaternion(_qp); g.end.quaternion.copy(_qp.invert().multiply(_qf)); g.end.updateWorldMatrix(false, true);
  }
}

/**
 * A person moved by motion matching. rig: a gs.poses / gs.models human rig (its joints by the usual names). step(dt, want, face)
 * moves the person's root by the controller's springs towards the velocity wanted and picks the frame to play; the rig plays
 * it as the pose 'matched' (played here once) when the game calls rig.update(). o: half (the velocity spring's half-life,
 * .22 s), faceHalf (.14), every (seconds between searches, .1), blend (half-life of a jump's difference dying away, .1), at
 * { x, z, yaw } (where they stand to begin with).
 */
export class MotionMatch {
  constructor(rig, { half = .22, faceHalf = .14, every = .1, blend = .1, at = null, library: lib = null, make = null, key, keep = .9, keepBy = 0 } = {}) {
    this.rig = rig; this.lib = lib || library({ half, faceHalf, make, key }); this.half = half; this.faceHalf = faceHalf; this.every = every; this.blend = blend; this.keep = keep; this.keepBy = keepBy;
    this.s = { x: at?.x || 0, z: at?.z || 0, vx: 0, vz: 0, ax: 0, az: 0 }; this.f = { yaw: at?.yaw || 0, w: 0 };
    this.frame = this.lib.frames - 1; while (this.frame > 0 && this.lib.courses[this.lib.take[this.frame]] !== 'stood') this.frame--;   // (standing, to begin with)
    this.frame = Math.max(0, this.frame - 20); this.wait = 0; this.searches = 0; this.jumps = 0; this.ms = 0;
    this.off = new Float32Array(C); this.cur = new Float32Array(C); this.q = new Float32Array(F); this._p = new Float32Array(C); this._f = { x: 0, z: 0, vx: 0, vz: 0, ax: 0, az: 0 }; this._t = { yaw: 0, w: 0 };
    const j = {}; for (const k of J) j[k] = [0, 0, 0];
    this.out = { j, drop: 0, shift: [0, 0, 0] }; this.hip0 = rig.hip0; this.hipX = rig.hipX; this.hipZ = rig.hipZ;
    // the library has its sway and its steps in it already: the rig's own sway is stood down; a rig that takes real steps (made
    // with the body it moves, as gs.models.human is) takes them again over the frames as drawn, told how much of each stands and
    // where in its stride it is; any other has the feet the frame playing has down locked where they were put down. Either way
    // what a jump from frame to frame carries over never slides a foot.
    this.was = { weight: rig.weight, steps: rig.steps, stride: rig.stride }; rig.weight = 0; rig.steps = true;
    this.lock = rig.stride ? new Steps(rig.stride, this) : new FootLock(rig, this); rig.stride = this.lock;
    rig.add('matched', () => this.out, { time: 1e9 }); this.pose(0); rig.play('matched', { fade: .2 });
  }
  /** One frame: want { x, z } the velocity wanted (m/s, world); face: a heading to face (default: the way they go). Returns { x, z, yaw, speed, vx, vz }. */
  step(dt, want = { x: 0, z: 0 }, face = null) {
    const s = this.s, gx = want.x || 0, gz = want.z ?? want.y ?? 0, sp = Math.hypot(gx, gz);
    spring(s, gx, gz, this.half, dt);
    const goalYaw = face ?? (sp > .2 ? Math.atan2(gx, gz) : null); if (goalYaw != null) turnSpring(this.f, goalYaw, this.faceHalf, dt); else this.f.w *= Math.exp(-dt * 8);
    // play on; a search every so often, or at the end of a course
    const L = this.lib; this.frame += dt * FPS;
    if (this.frame >= L.last[Math.min(L.frames - 1, this.frame | 0)] - 1) this.wait = 0;
    if ((this.wait -= dt) <= 1e-6) { this.wait = Math.max(0, this.wait) + this.every; this.search(gx, gz, goalYaw); }
    this.pose(dt);
    return { x: s.x, z: s.z, yaw: this.f.yaw, speed: Math.hypot(s.vx, s.vz), vx: s.vx, vz: s.vz };
  }
  // the query, as the library's features: the springs run on ahead, the feet of the frame playing now
  search(gx, gz, goalYaw) {
    const t0 = performance.now(), L = this.lib, q = this.q, cy = Math.cos(this.f.yaw), sy = Math.sin(this.f.yaw), local = (dx, dz) => [dx * cy - dz * sy, dx * sy + dz * cy];
    const a = Object.assign(this._f, this.s), b = Object.assign(this._t, this.f); let t = 0, k = 0;
    for (const ft of FUT) {
      while (t < ft - 1e-6) { spring(a, gx, gz, this.half, DT); if (goalYaw != null) turnSpring(b, goalYaw, this.faceHalf, DT); t += DT; }
      const [lx, lz] = local(a.x - this.s.x, a.z - this.s.z), d = b.yaw - this.f.yaw; q[k++] = lx; q[k++] = lz; q[k++] = Math.sin(d); q[k++] = Math.cos(d);
    }
    const [vx, vz] = local(this.s.vx, this.s.vz); q[k++] = vx; q[k++] = vz;
    const i0 = Math.min(L.frames - 1, Math.floor(this.frame)), raw = L.feats;
    for (let d = k; d < F; d++) q[d] = raw[i0 * F + d] / L.scale[d] + L.mean[d];   // (the feet and the stride as the frame playing has them)
    for (let d = 0; d < F; d++) q[d] = (q[d] - L.mean[d]) * L.scale[d];
    // what playing on costs: a jump is taken only when it is clearly better (each one is a little of the pose carried over)
    let stay = Infinity; if (i0 <= L.last[i0] - 8) { stay = 0; const o = i0 * F; for (let d = 0; d < F; d++) { const v = q[d] - raw[o + d]; stay += v * v; } }
    let best = -1, bd = stay * this.keep - this.keepBy;
    for (const r of L.runs) {
      let lb = 0; for (let d = 0; d < F; d++) { const v = q[d], e = v < r.lo[d] ? r.lo[d] - v : v > r.hi[d] ? v - r.hi[d] : 0; lb += e * e; if (lb >= bd) break; }
      if (lb >= bd) continue;
      for (let i = r.a; i < r.b; i++) {
        if (i > L.last[i] - 8) continue;   // (not the last frames of a course: nothing to play on into)
        let e = 0; const o = i * F; for (let d = 0; d < F; d++) { const v = q[d] - raw[o + d]; e += v * v; if (e >= bd) break; }
        if (e < bd) { bd = e; best = i; }
      }
    }
    this.searches++; this.ms += performance.now() - t0;
    if (best < 0) return;
    const now = this.frame, sameTake = L.take[best] === L.take[Math.min(L.frames - 1, now | 0)];
    if (sameTake && Math.abs(best - now) < 3) return;   // (already playing it)
    // a jump: the difference between the pose now and the new one is carried, and dies away
    this.sample(now, this._p); const nw = this.cur; this.sample(best, nw);
    for (let c = 0; c < C; c++) this.off[c] += this._p[c] - nw[c];
    this.frame = best; this.jumps++;
  }
  // the pose at a (fractional) frame, between it and the next of the same course
  sample(f, out) {
    const L = this.lib, i = Math.min(L.frames - 1, Math.floor(f)), n = Math.min(L.last[i], i + 1), t = Math.min(1, f - i), P = this.lock instanceof Steps ? L.drawn : L.poses;
    for (let c = 0; c < C; c++) out[c] = P[i * C + c] + (P[n * C + c] - P[i * C + c]) * t;
    return out;
  }
  pose(dt) {
    const p = this.sample(this.frame, this.cur), k = dt > 0 ? Math.exp(-Math.LN2 * dt / this.blend) : 1, o = this.out;
    for (let c = 0; c < C; c++) { this.off[c] *= k; p[c] += this.off[c]; }
    J.forEach((name, j) => { const a = o.j[name]; a[0] = p[j * 3]; a[1] = p[j * 3 + 1]; a[2] = p[j * 3 + 2]; });
    const h = this.rig.height || 1.8, K = h / 1.8, n = J.length * 3;
    o.drop = (this.hip0 - p[n + 1]) / h; o.shift[0] = (p[n] - this.hipX) / K; o.shift[1] = 0; o.shift[2] = (p[n + 2] - this.hipZ) / K;
    return o;
  }
  /** Where the person is and how they face, as step() last left them. */
  get state() { return { x: this.s.x, z: this.s.z, yaw: this.f.yaw, speed: Math.hypot(this.s.vx, this.s.vz) }; }
  /** Puts them somewhere at once (standing still, facing yaw). */
  place(x, z, yaw = this.f.yaw) { Object.assign(this.s, { x, z, vx: 0, vz: 0, ax: 0, az: 0 }); this.f.yaw = yaw; this.f.w = 0; return this; }
  /** Hands the rig back to its own moves (its sway and steps as they were); play() another move after. */
  stop() { Object.assign(this.rig, this.was); this.lock.off(); return this; }
  /** The course the frame playing now is from (for a test or a look). */
  get course() { return this.lib.courses[this.lib.take[Math.min(this.lib.frames - 1, this.frame | 0)]]; }
}

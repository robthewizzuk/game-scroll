// gs.city's street life: what the people of a city do besides walking round the blocks, and how they react.
//
// Now and then someone stops: looks in a shop window, takes a call, stops to chat with someone passing, sits on a park
// bench, or goes in at a door. Round a crash people run from it, then some come to look and some phone it in; they
// jump out of the way of a car coming at them (a chase, a crash, or the player: city.avoid with a speed); they cower at
// a bang. witness(at) asks who saw something (people with a clear line to it), and they phone the police (a 'call'
// event the Wanted kit reads). A driver gets out of a wrecked car and stands looking at it, then calls it in.
// On a Next Gen view the nearest few people are promoted from the crowd to full people (gs.models.human twins of
// the crowd's own, with gs.characters Reactions): faces that look at you, and real stumbles and falls (a ragdoll
// in the World3D after city.solid(world)) when they are hit; anyone knocked over near the camera is promoted first.
// Kit use only: city.js's People calls these.

import { ActorBudget } from './actor-budget.js';
import { currentLifetime } from './cleanup.js';
import { POSES } from './poses.js';
import { Reactions } from './reactions.js';
import { temperOf } from './manner.js';
import { phoneClass, speed } from './speed.js';
import { ConeGeometry, CylinderGeometry, DoubleSide, DynamicDrawUsage, InstancedBufferAttribute, InstancedMesh, Matrix4, MeshStandardMaterial, Quaternion, SphereGeometry, Vector3 } from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

const TAU = Math.PI * 2, S = Math.sin, clamp = (v, a, b) => Math.max(a, Math.min(b, v)), wrap = a => Math.atan2(Math.sin(a), Math.cos(a));
const KERB = .15;

/** The moves the city's people make besides walking (on gs.poses' joints), added to a person's rig. */
export function addMoves(rig) {
  if (rig.poses.phone) return rig;
  // a phone at the right ear, the head tipped to it, weight on one leg
  rig.add('phone', p => ({ j: { spine: [.03, 0, .02], head: [.08 + S(p * TAU) * .03, .12, -.12], armR: [-.45, .55, .55], foreR: [-2.45, 0, 0], handR: [0, 0, -.4], armL: [.05, 0, -.1], foreL: [-.35, 0, 0], legL: [-.04, 0, -.05], legR: [.04, 0, .06], shinR: [.12, 0, 0] }, drop: .005 }), { time: 3 });
  // talking with someone: hands that move as the words come, a nod
  rig.add('talk', p => {
    const a = S(p * TAU), b = S(p * TAU * 2 + 1), c = S(p * TAU * 3 + 2);
    return { j: { spine: [.04, .05 * a, 0], head: [.05 + .05 * b, .1 * a, 0], armR: [-.55 - .3 * Math.max(0, b), .15, .12], foreR: [-1.25 - .35 * c, .2 * a, 0], handR: [.2 * b, 0, 0], armL: [-.25 - .2 * Math.max(0, -a), -.1, -.12], foreL: [-1.0 - .25 * b, 0, 0] }, drop: 0 };
  }, { time: 2.6 });
  // ducking at a bang: down low, arms over the head
  const crouch = POSES.crouch.cycle(0);
  rig.add('cower', { j: { ...crouch.j, spine: [.62, 0, 0], head: [.35, 0, 0], armL: [-2.5, .2, -.45], armR: [-2.5, -.2, .45], foreL: [-1.75, 0, 0], foreR: [-1.75, 0, 0] }, drop: crouch.drop + .04 });
  rig.poses.cower.per = 0;   // (one pose: a single row in a crowd's texture)
  // filming something with a phone held up in both hands in front of the face
  rig.add('film', { j: { spine: [-.04, 0, 0], head: [.06, 0, 0], armR: [-1.12, -.32, .22], foreR: [-1.35, 0, 0], handR: [.2, 0, 0], armL: [-1.12, .32, -.22], foreL: [-1.35, 0, 0], handL: [.2, 0, 0] }, drop: 0 });
  rig.poses.film.per = 0;
  // cheering a fight on: a fist pumped in the air, the other arm swinging
  rig.add('cheer', p => { const a = S(p * TAU), b = Math.max(0, a); return { j: { spine: [-.05 + .04 * b, .06 * a, 0], head: [-.08, .05 * a, 0], armR: [-2.5 - .35 * b, 0, .25], foreR: [-.35 - .5 * b, 0, 0], armL: [-.5 + .25 * a, 0, -.2], foreL: [-1.1, 0, 0] }, drop: .01 * b }; }, { time: .9 });
  // calling out from behind a stall: a hand beckoning, the head turning along the street
  rig.add('hawk', p => { const a = S(p * TAU), b = S(p * TAU * 2); return { j: { spine: [.06, .12 * a, 0], head: [.02, .35 * a, 0], armR: [-1.25 + .12 * b, .25, .35], foreR: [-.75 - .45 * Math.max(0, b), 0, 0], handR: [.4 * Math.max(0, b), 0, 0], armL: [-.35, 0, -.12], foreL: [-1.3, 0, 0] }, drop: 0 }; }, { time: 2.4 });
  // an umbrella held up: walking, and stood still (the umbrella itself is drawn by the city: Brollies)
  const walk = rig.poses.walk, UP = { armR: [-.3, .1, .22], foreR: [-2.05, 0, 0], handR: [0, 0, -.2] };
  if (walk) rig.add('brolly', p => { const o = walk.cycle(p); return { ...o, j: { ...o.j, ...UP } }; }, { rate: walk.rate, ground: walk.ground, stance: walk.stance });
  rig.add('brollyStand', p => { const o = POSES.idle.cycle(p); return { ...o, j: { ...o.j, ...UP } }; }, { time: 4 });
  return rig;
}

/** The nearest point of a block's pavement ring to x, z, as the s People.at() takes. */
export function project(L, b, x, z) {
  const r = L.ring(b), w = r[1][0] - r[0][0], d = r[2][1] - r[1][1], base = [0, w, w + d, 2 * w + d];
  let best = 0, bd = Infinity;
  for (let i = 0; i < 4; i++) {
    const a = r[i], c = r[(i + 1) % 4], vx = c[0] - a[0], vz = c[1] - a[1], len = Math.hypot(vx, vz) || 1, t = clamp(((x - a[0]) * vx + (z - a[1]) * vz) / (len * len), 0, 1);
    const px = a[0] + vx * t, pz = a[1] + vz * t, dd = (px - x) ** 2 + (pz - z) ** 2; if (dd < bd) { bd = dd; best = base[i] + t * len; }
  }
  return { s: best, d: Math.sqrt(bd) };
}
/** Back to walking round the nearest block's pavement from wherever someone is (walking there first when it is far). */
export function toRing(L, p) {
  let bb = null, best = null;
  for (const b of L.plan.blocks) { const q = project(L, b, p.x, p.z); if (!best || q.d < best.d) { best = q; bb = b; } }
  p.act = null; p.cross = null; p.wait = 0; p.waitFor = null;
  if (best.d > .8) { const at = L.at(bb, best.s); p.free = { x: at.x, z: at.z, run: p.panic > 0 ? 2.8 : 1, then: { ring: bb, s: best.s } }; return; }
  p.free = null; p.block = bb; p.s = best.s;
}
// someone starts doing something where they stand: { move, t (seconds), face (heading), then }
const act = (p, move, t, face = p.heading, then = null) => { p.act = { move, t, face, then }; p.free = null; p.wait = 0; p.waitFor = null; return p; };
const faceTo = (p, x, z) => Math.atan2(x - p.x, z - p.z);

/**
 * One person for one frame, when they are doing something other than walking round the block. Returns true when
 * it moved them (so the usual pavement walk is skipped).
 */
export function lifeStep(L, p, dt) {
  const city = L.city;
  if (p.act) {
    const A = p.act; A.t -= dt;
    p.heading = p.heading + wrap(A.face - p.heading) * Math.min(1, dt * 5);
    if (p.calling && A.move === 'phone' && A.t <= 0) { city.event({ kind: 'call', at: p.calling.at, about: p.calling.about, by: p }); p.calling = null; }
    if (A.with && A.with.act?.with !== p) A.t = Math.min(A.t, .3);   // (the one they were talking to has gone)
    if (A.t <= 0) {
      p.act = null; const then = A.then;
      if (typeof then === 'function') then(p);
      else if (then === 'gone') L.vanish(p);
      else toRing(L, p);
    }
    return true;
  }
  if (p.free) {
    const F = p.free, dx = F.x - p.x, dz = F.z - p.z, d = Math.hypot(dx, dz), v = p.speed * (F.run || 1) * (p.panic > 0 ? 2.6 : 1);
    if (d < .35 + v * dt) {
      p.x = F.x; p.z = F.z; p.free = null;
      if (F.then?.ring) { p.block = F.then.ring; p.s = F.then.s; }
      else if (typeof F.then === 'function') F.then(p);
      else toRing(L, p);
      return true;
    }
    const q = L._q ||= { x: 0, z: 0 }; q.x = p.x + dx / d * v * dt; q.z = p.z + dz / d * v * dt;
    city.collide(q, .3, (city.ground(p.x, p.z) || 0) + .2);
    const moved = Math.hypot(q.x - p.x, q.z - p.z); F.slow = moved < v * dt * .3 ? (F.slow || 0) + dt : 0;
    p.heading = Math.atan2(q.x - p.x, q.z - p.z) || p.heading; p.x = q.x; p.z = q.z;
    if (F.slow > 1.2) { p.free = null; toRing(L, p); }   // (walked into a corner: off another way)
    return true;
  }
  return false;
}

/** Now and then, someone walking round a block stops to do something. */
export function ambient(L, p, dt, q) {
  if ((p.think -= dt) > 0 || p.panic > 0 || p.cross || p.wait > 0) return false;
  const R = L.R, city = L.city, b = p.block; p.think = 3 + R() * 6;
  const r = R();
  if (b.kind === 'park' && r < .14) {   // a bench in this park
    const bench = L.plan.benches.find(s => s.x > b.x0 && s.x < b.x1 && s.z > b.z0 && s.z < b.z1 && Math.hypot(s.x - p.x, s.z - p.z) < 30 && !L.list.some(o => o.seat === s));
    if (bench) {
      const fx = Math.sin(bench.rot), fz = Math.cos(bench.rot);
      p.seat = bench; p.free = { x: bench.x + fx * .62, z: bench.z + fz * .62, run: 1, then: o => { act(o, 'sit', 10 + R() * 18, bench.rot, o2 => { o2.seat = null; toRing(L, o2); }); o.x = bench.x + fx * .1; o.z = bench.z + fz * .1; } };
      return true;
    }
  }
  if (r < .1) { act(p, 'phone', 5 + R() * 8); return true; }
  if (r < .2) {   // someone passing: stop and chat
    for (const o of L.list) {
      if (o === p || o.act || o.free || o.cross || o.wait > 0 || o.down > 0 || o.panic > 0) continue;
      const dx = o.x - p.x, dz = o.z - p.z; if (dx * dx + dz * dz > 6) continue;
      const t = 6 + R() * 10; act(p, 'talk', t, faceTo(p, o.x, o.z)); act(o, 'talk', t, faceTo(o, p.x, p.z)); p.act.with = o; o.act.with = p;
      return true;
    }
  }
  if (r < .3 && b.kind === 'build') {   // a look in a shop window: facing away from the road
    const side = [Math.PI, -Math.PI / 2, 0, Math.PI / 2][q.seg];
    act(p, 'idle', 3 + R() * 5, side); return true;
  }
  if (r < .34) {   // in at a door
    const door = L.plan.spots.door.find(s => Math.hypot(s.x - p.x, s.z - p.z) < 10);
    if (door) { p.free = { x: door.x - (door.nx || 0) * .2, z: door.z - (door.nz || 0) * .2, run: 1, then: o => L.vanish(o) }; return true; }
  }
  return false;
}

/**
 * The frame's dangers: whatever is moving fast that isn't keeping to a lane (a chase, a car sliding, the player
 * given to city.avoid with a speed), as { x, z, vx, vz, r }.
 */
export function dangers(L) {
  const out = L._danger ||= []; out.length = 0;
  for (const c of L.city.cars.list) if (c.mode !== 'lane' && c.mode !== 'wreck' && Math.abs(c.v) > 3) out.push({ x: c.x, z: c.z, vx: c.vx ?? Math.sin(c.heading) * c.v, vz: c.vz ?? Math.cos(c.heading) * c.v, r: c.wid / 2 + .3, car: c });
  for (const o of L.city.cars.seen || []) if (Math.hypot(o.vx || 0, o.vz || 0) > 3) out.push(o);
  return out;
}
/** Out of the way of something coming at them: a jump to the side they are on, then away (and a full person braces). */
export function dodge(L, p, D) {
  for (const o of D) {
    const rx = p.x - o.x, rz = p.z - o.z, v2 = o.vx * o.vx + o.vz * o.vz; if (rx * rx + rz * rz > 900) continue;
    const tc = clamp((rx * o.vx + rz * o.vz) / v2, 0, 1.4), cx = rx - o.vx * tc, cz = rz - o.vz * tc;
    if (tc <= 0 || tc >= 1.35 || cx * cx + cz * cz > (1.7 + (o.r || 1)) ** 2) continue;
    const v = Math.sqrt(v2), px = -o.vz / v, pz = o.vx / v, side = px * rx + pz * rz >= 0 ? 1 : -1;
    p.act = null; p.cross = null; p.wait = 0; p.waitFor = null; p.panic = 2.5;
    p.free = { x: p.x + px * side * 3.2 - o.vx / v * .5, z: p.z + pz * side * 3.2 - o.vz / v * .5, run: 1.8 };
    if (p.full && !p.full.react.busy) p.full.react.brace({ x: o.x, y: 1, z: o.z }, .6);
    L.city.cars.stat?.('dodges');
    return true;
  }
  return false;
}

/** Who sees a point: people within r with nothing in between (and not lying down). */
export function witness(L, at, r = 30) {
  const city = L.city, az = at.z ?? at.y, out = [];
  for (const p of L.list) {
    if (p.down > 0) continue;
    const dx = at.x - p.x, dz = az - p.z, d = Math.hypot(dx, dz); if (d > r) continue;
    if (d > 3 && city.ray({ x: p.x, y: 1.6, z: p.z }, { x: dx, y: (at.y ?? 1) - 1.6, z: dz }, d)) continue;
    out.push(p);
  }
  return out.sort((a, b) => Math.hypot(a.x - at.x, a.z - az) - Math.hypot(b.x - at.x, b.z - az));
}
/** Someone looks at it, then phones it in (a 'call' event in city.events when they finish, unless they are knocked over). */
export function report(L, p, at, about) {
  const R = L.R, az = at.z ?? at.y;
  act(p, 'idle', .8 + R() * 1.2, faceTo(p, at.x, az), o => { o.calling = { at: { x: at.x, z: az }, about }; act(o, 'phone', 4 + R() * 3, faceTo(o, at.x, az)); });
  return p;
}

/** What people do about the city's events this frame (crashes, wrecks, someone knocked over, the game's 'bang'). */
export function react(L, events) {
  const R = L.R;
  for (const e of events || []) {
    const at = e.at; if (!at) continue;
    const az = at.z ?? at.y;
    if (e.kind === 'bang' || e.kind === 'shots') { cower(L, at, e.r ?? 30); continue; }
    if (e.kind === 'fight') { gather(L, at, e); continue; }
    if (!((e.kind === 'crash' && (e.power || 0) > 5) || e.kind === 'wreck' || e.kind === 'knock')) continue;
    if (e.kind !== 'knock') L.scare({ x: at.x, z: az }, 10, 2.5);
    let lookers = 0;
    for (const p of L.list) {
      if (p.down > 0 || p.free || p.panic > 0 || p.cop || lookers > 5) continue;
      const d = Math.hypot(p.x - at.x, p.z - az); if (d < 8 || d > 34 || R() > .4) continue;
      // come over and look (from a few metres off, on their side), and some phone it in
      const k = (5 + R() * 3) / d, tx = at.x + (p.x - at.x) * k, tz = az + (p.z - az) * k, call = R() < .3;
      p.act = null; p.wait = 0; p.waitFor = null; p.cross = null; lookers++;
      p.free = { x: tx, z: tz, run: d > 18 ? 1.6 : 1, then: o => act(o, call ? 'phone' : 'idle', 7 + R() * 9, faceTo(o, at.x, az)) };
    }
  }
}
/**
 * A ring gathers round something to watch (a fight: city.event({ kind: 'fight', at }) or People.gather): up to n people from
 * within `from` metres walk over to a ring r metres round it, two deep if need be, face it and watch for t seconds, some
 * filming it on their phones (film: the share), some cheering (cheer), the rest stood watching. Called again on the same
 * spot (within 3 m) while they watch, it keeps them there and tops the ring up. Returns who is in it.
 */
export function gather(L, at, { r = 4.5, n = 14, t = 12, film = .35, cheer = .3, from = 45 } = {}) {
  const ax = at.x, az = at.z ?? at.y, R = L.R;
  let G = L.gathering && Math.hypot(L.gathering.x - ax, L.gathering.z - az) < 3 ? L.gathering : null;
  if (G) { G.x = ax; G.z = az; G.list = G.list.filter(p => p.watching === G && p.down <= 0 && p.panic <= 0); for (const p of G.list) if (p.act) p.act.t = Math.max(p.act.t, t); }
  else { if (L.gathering) for (const p of L.gathering.list) if (p.watching === L.gathering) p.watching = null; G = L.gathering = { x: ax, z: az, list: [], slot: 0 }; }
  const free = L.list.filter(p => !p.watching && p.down <= 0 && p.panic <= 0 && !p.cop && !p.seat && Math.abs(p.x - ax) < from && Math.abs(p.z - az) < from)
    .sort((a, b) => Math.hypot(a.x - ax, a.z - az) - Math.hypot(b.x - ax, b.z - az));
  const per = Math.max(6, Math.round(Math.PI * 2 * r / 1.1));   // (people a row: about a metre and a bit apart)
  for (const p of free) {
    if (G.list.length >= n) break;
    const k = G.slot++, row = Math.floor(k / per), a = (k % per) / per * Math.PI * 2 + row * .37 + R() * .15, rr = r + row * .95 + R() * .3;
    const tx = ax + Math.sin(a) * rr, tz = az + Math.cos(a) * rr, d = Math.hypot(p.x - tx, p.z - tz), w = R(), move = w < film ? 'film' : w < film + cheer ? 'cheer' : 'idle';
    p.act = null; p.wait = 0; p.waitFor = null; p.cross = null; p.watching = G; G.list.push(p);
    p.free = { x: tx, z: tz, run: d > 14 ? 1.7 : 1.15, then: o => act(o, move, t + R() * 4, faceTo(o, G.x, G.z), o2 => { o2.watching = null; toRing(L, o2); }) };
  }
  return G.list;
}
/** The hawkers at a plan's market stalls (b.stalls): one behind each table, facing the street, as { x, z, turn, kind, size }. */
export function hawkersOf(plan, kinds = 6) {
  const out = [];
  for (const b of plan.buildings) for (const s of b.stalls || []) {
    const n = s.n, z = n > 0 ? s.z0 - .45 : s.z1 + .45, k = (b.id * 7 + out.length * 3) % kinds;
    out.push({ x: (s.x0 + s.x1) / 2, z, y: s.y, turn: n > 0 ? 0 : Math.PI, kind: k, size: .96 + ((b.id * 13 + out.length * 5) % 9) / 100 });
  }
  return out;
}
/**
 * The umbrellas over a city's people in the rain (on a Next Gen view): one instanced mesh, a canopy of eight panels on a
 * shaft, held up over whoever walks or stands with the 'brolly' moves, its colour their own. A little over half the people
 * carry one (by who they are, so the same people every time, with no draw from the city's random numbers).
 */
const BROLLY_COL = ['#1b1c20', '#1d2a4a', '#8a1f22', '#2d4a34', '#d8d4c8', '#c88a1e', '#4a2a5a', '#1b1c20', '#2a5a8a', '#b8324a'];
export const carries = p => ((p.id * 2654435761) >>> 0) % 100 < 55;
export class Brollies {
  constructor(group, max) {
    const canopy = new ConeGeometry(.56, .26, 8, 1, true); canopy.translate(0, .13, 0);
    const shaft = new CylinderGeometry(.012, .012, .95, 4, 1, true); shaft.translate(0, -.34, 0);
    const tip = new SphereGeometry(.025, 4, 3); tip.translate(0, .28, 0);
    for (const g of [canopy, shaft, tip]) g.deleteAttribute('uv');
    this.mesh = new InstancedMesh(mergeGeometries([canopy, shaft, tip]), new MeshStandardMaterial({ roughness: .45, side: DoubleSide }), Math.max(1, max));
    this.mesh.name = 'city umbrellas'; this.mesh.castShadow = true; this.mesh.frustumCulled = false; this.mesh.count = 0;
    this.mesh.instanceMatrix.setUsage(DynamicDrawUsage); this.mesh.instanceColor = new InstancedBufferAttribute(new Float32Array(Math.max(1, max) * 3), 3);
    group.add(this.mesh); this.n = 0; this.M = new Matrix4(); this.Q = new Quaternion(); this.Q2 = new Quaternion(); this.P = new Vector3(); this.S = new Vector3(1, 1, 1); this.Y = new Vector3(0, 1, 0); this.T = new Vector3(1, 0, 0);
  }
  begin() { this.n = 0; }
  /** One umbrella over someone at x, y (their feet), z, facing turn, size their height against an ordinary person's (1). */
  add(x, y, z, turn, size, id, still) {
    if (this.n >= this.mesh.instanceMatrix.count) return;
    // (its handle in the right hand, in front of the chest, 1.22 m up an ordinary person: the shaft's foot there, tipped a little into the walk)
    const fx = Math.sin(turn), fz = Math.cos(turn), tip = still ? 0 : .08, k = (.29 + .815 * Math.sin(tip)) * size, h = (1.22 + .815 * Math.cos(tip)) * size;
    this.P.set(x + fx * k - fz * .16 * size, y + h, z + fz * k + fx * .16 * size);
    this.Q.setFromAxisAngle(this.T.set(fz, 0, -fx), tip).multiply(this.Q2.setFromAxisAngle(this.Y, turn + id));   // (tipped forward into the walk, each turned its own way)
    this.M.compose(this.P, this.Q, this.S.setScalar(size)); this.mesh.setMatrixAt(this.n, this.M);
    const c = BROLLY_COL[id % BROLLY_COL.length], col = this._c ||= this.mesh.instanceColor.array;
    const v = parseInt(c.slice(1), 16); col[this.n * 3] = ((v >> 16) & 255) / 255 * .8; col[this.n * 3 + 1] = ((v >> 8) & 255) / 255 * .8; col[this.n * 3 + 2] = (v & 255) / 255 * .8;
    this.n++;
  }
  end() { const m = this.mesh; m.count = this.n; m.visible = this.n > 0; if (this.n) { m.instanceMatrix.clearUpdateRanges(); m.instanceMatrix.addUpdateRange(0, this.n * 16); m.instanceMatrix.needsUpdate = true; m.instanceColor.clearUpdateRanges(); m.instanceColor.addUpdateRange(0, this.n * 3); m.instanceColor.needsUpdate = true; } }
  dispose() { this.mesh.removeFromParent(); this.mesh.geometry.dispose(); this.mesh.material.dispose(); this.mesh.dispose?.(); }
}
/** Everyone within r of a bang ducks for a moment, then runs. */
export function cower(L, at, r = 30) {
  const R = L.R, az = at.z ?? at.y;
  for (const p of L.list) {
    if (p.down > 0 || Math.hypot(p.x - at.x, p.z - az) > r) continue;
    act(p, 'cower', 1 + R() * 1.6, p.heading, o => { o.panic = 4; toRing(L, o); });
    if (p.full && !p.full.react.busy) p.full.react.brace({ x: at.x, y: 1.2, z: az }, .8);
  }
}
/** The driver of a car that won't drive on gets out, looks at it, and phones it in. */
export function fromCar(L, car) {
  const sk = L.plan.side === 'left' ? -1 : 1, h = car.heading, lx = Math.cos(h) * sk, lz = -Math.sin(h) * sk, w = car.wid / 2 + .5;
  const x = car.x + lx * w - Math.sin(h) * .3, z = car.z + lz * w - Math.cos(h) * .3;
  car.empty = true;   // (the driver is out: nobody at the wheel of the car drawn close)
  const p = L.join(x, z); if (!p) return null;
  p.heading = Math.atan2(car.x - x, car.z - z);
  act(p, 'idle', 3 + L.R() * 3, p.heading, o => report(L, o, { x: car.x, z: car.z }, 'crash'));
  return p;
}

/* ---------- full people: the nearest few, out of the crowd ---------- */

/** How many full people at once, by the phone's speed. */
export const FULL = { top: 3, mid: 2, low: 1, big: 20 };   // (big: a PC or a handheld of the top class, where the open city runs: the nearest twenty)
const PROMOTE = 6.5, DEMOTE = 11;   // metres from the camera
/**
 * A full person who costs less (City option lean, for a game short of frame time): kept at the middle level of detail
 * with no fade between levels, and without planted steps, breathing, idle shifts and the body's follow-through.
 */
export function leanBody(body) {
  body.lod = 1; body.userData.noFade = true;
  if (body.rig) body.rig.steps = false;
  if (body.breath) body.breath.on = false;
  if (body.idle) body.idle.on = false;
  if (body.rig?.follow) body.rig.follow.amount = 0;
  return body;
}
// What each person has in hand and how they stand about, by who they are (so the same person is the same every time they come
// close, with no draw from the city's random numbers): a phone, a coffee, a tote or a shopping bag in about half of them; standing,
// a hand or both in their pockets, arms folded, hands on hips, looking at the phone or holding the cup up; walking, some with their
// hands in their pockets or reading their phone. (Promoted out of the crowd standing square, arms down and hands empty, every one
// of them had read as a shop dummy beside photographs of a real street.)
const own = (p, k) => { let a = (p.id * 2654435761 + k * 40503) >>> 0; a = Math.imul(a ^ (a >>> 15), a | 1); a ^= a + Math.imul(a ^ (a >>> 7), a | 61); return ((a ^ (a >>> 14)) >>> 0) / 4294967296; };
export function habitsOf(p) {
  const r = own(p, 1), thing = r < .2 ? 'phone' : r < .3 ? 'cup' : r < .42 ? 'tote' : r < .47 ? 'shopping' : null;
  const hand = carries(p) || own(p, 2) < .35 ? 'L' : 'R', free = hand === 'L' ? 'R' : 'L', T = temperOf('city' + p.id);
  const o = T.outgoing - .5, n = T.nervy - .5, d = T.tidy - .5, w = T.warm - .5;
  // (by their temper: a nervy or shy person keeps the hands in pockets or the arms folded, an outgoing one stands hands on hips, a
  // tidy one stands with the arms down; a shy one reads the phone)
  const pick = (u, opts) => { let sum = 0; for (const [, v] of opts) sum += Math.max(0, v); let x = u * sum; for (const [g, v] of opts) if ((x -= Math.max(0, v)) < 0) return g; return null; };
  const stand = pick(own(p, 3), [
    [thing === 'phone' ? { name: 'phone', side: hand } : thing === 'cup' ? { name: 'cup', side: hand } : null, thing === 'phone' ? 1.5 - 1.2 * o : thing === 'cup' ? 2.3 : 0],
    [thing ? null : { name: 'pockets' }, thing ? 0 : .2 + .3 * n - .2 * o],
    [{ name: 'pocket', side: free }, .18 + .15 * n - .1 * d],
    [thing ? null : { name: 'cross' }, thing ? 0 : .14 + .25 * n - .2 * w],
    [thing ? null : { name: 'hips' }, thing ? 0 : .06 + .2 * o],
    [null, .42 + .4 * d]]);
  const walk = pick(own(p, 4), [
    [thing === 'phone' ? { name: 'phone', side: hand } : null, thing === 'phone' ? .45 - .3 * o : 0],
    [thing ? null : { name: 'pockets' }, thing ? 0 : .12 + .2 * n - .1 * o],
    [{ name: 'pocket', side: free }, .12 + .1 * n],
    [null, .76 + .3 * d + .2 * o]]);
  return { thing, hand, stand, walk, temper: T };
}
const THING_COL = { phone: ['#1c1d22', '#d8d8dc', '#2a3a5a', '#8a2a3a'], cup: ['#f1eee6', '#f1eee6', '#2a2a2a'], tote: ['#d9d2c0', '#2a3040', '#7a2a2a', '#c8b48a'], shopping: ['#b48a5c', '#f0efe8'] };
/** A full person given what they carry (habitsOf): kept on the person's full record for the stances in fullStep. */
export function kitOut(body, p) {
  const h = habitsOf(p);
  if (body.rig?.manner) body.rig.manner.temper = h.temper;   // (the same temper as their habits: it sets how they walk, fidget and breathe)
  if (h.thing && body.carry) { const cols = THING_COL[h.thing]; body.carry(h.thing, { hand: h.hand, colour: cols[Math.floor(own(p, 5) * cols.length)] }); }
  return h;
}
/** One of the crowd as a full person in the same place: a twin of the crowd's figure with Reactions. */
export function promote(L, p) {
  if (p.full || !L.crowd || !L.folk) return p.full || null;
  const src = L.folk[p.kind], m = L.members[L.list.indexOf(p)]; if (!src || !m) return null;
  const body = src.twin(); addMoves(body.rig); body.dress?.(m.wear);   // (in the colours they wore in the crowd)
  if (L.city.opts?.lean) leanBody(body);
  body.scale.setScalar(L.sizes[p.kind] * p.h); body.position.set(p.x, L.yOf(p), p.z); body.rotation.y = p.heading;
  L.city.group.add(body);
  const react = new Reactions(body, { rest: 1.1 + L.R() * .8 });
  p.full = { body, react, move: null, speed: 0, look: 0, rigTick: 0, rigDt: 0, poseDt: 0, habits: kitOut(body, p), stance: null }; m.hide = true;
  L.city.weather?.()?.watch(body);   // (the rain splashes off them: gs.sky Weather)
  L.fulls.add(p);
  return p.full;
}
/** Back into the crowd. */
export function demote(L, p) {
  const f = p.full; if (!f) return;
  L.city.weather?.()?.unwatch(f.body);
  f.body.removeFromParent(); f.body.traverse?.(o => { if (o.isSkinnedMesh) o.skeleton?.dispose?.(); });
  const m = L.members[L.list.indexOf(p)]; if (m) { m.hide = false; m.x = p.x; m.z = p.z; m.turn = p.heading; }
  p.full = null; L.fulls.delete(p);
}
const WALK_BLEND = { idle: 0, walk: 1.4, run: 4 };
/** How tall a calm full person must stand on the screen (a share of the picture's height) to be posed every frame, and every other frame. */
export const POSE_EVERY = [1 / 8, 1 / 20];
const _rigOpts = { speed: 0, toward: null }, _toward = { x: 0, z: 0 };
function pose(p, rdt, walk = false) {
  const f = p.full, B = f.body, move = !walk && p.act ? p.act.move : null;
  if (move) { if (f.move !== move) { B.rig.play(move); f.move = move; } }
  else { f.move = null; B.rig.blend(WALK_BLEND, f.speed); }
  // (how they hold themselves: standing about or walking, each their own way; nothing over a pose of its own, a phone call, filming)
  if (B.idle) {
    const H = f.habits, want = move && move !== 'idle' ? null : f.speed < .35 ? H.stand : f.speed < 2.2 ? H.walk : null;
    if (want !== f.stance) { B.idle.gesture(want ? want.name : null, want ? { side: want.side } : undefined); f.stance = want; }
  }
  if (!walk && p.free) { _toward.x = p.free.x; _toward.z = p.free.z; _rigOpts.toward = _toward; } else _rigOpts.toward = null;
  _rigOpts.speed = f.speed;
  B.rig.update(rdt, _rigOpts);
}

function fullLimit(L) {
  const k = phoneClass(), big = k === 'top' && (speed.desktop || speed.handheld);
  return Math.round((L.fullMax ?? (big ? FULL.big : FULL[k] ?? 2)) * (L.fullK ?? 1));
}

// Keep a margin on both sides, including room for a walker to step
// into view before the next pick. Off-centre projections stay unculled.
function beyondPicture(C, dx, dy, dz, margin) {
  if (!C?.isPerspectiveCamera || C.view?.enabled || C.filmOffset) return false;
  const e = C.matrixWorld.elements;
  const back = dx * e[8] + dy * e[9] + dz * e[10];
  const side = Math.abs(dx * e[0] + dy * e[1] + dz * e[2]);
  return back > margin || (side - margin) * C.projectionMatrix.elements[0] > margin - back;
}

// Leave a four metre margin beyond the picture on both sides. Use the
// camera at the last draw to choose work, then check again before rendering
// with the final camera, including cuts and changes of aspect ratio.
function outside(L, C, p) {
  const focus = L.city.focus;
  if (!focus || !C?.isPerspectiveCamera) return false;
  const e = C.matrixWorld.elements, dx = p.x - e[12], dz = p.z - e[14];
  if (dx * dx + dz * dz <= DEMOTE * DEMOTE || (p.x - focus.x) ** 2 + (p.z - focus.z) ** 2 <= DEMOTE * DEMOTE) return false;
  return beyondPicture(C, dx, p.full.body.position.y + 1 - e[13], dz, 4);
}

function finishWalk(p) {
  pose(p, p.full.poseDt, true);
  p.full.poseDt = 0;
}
const poseJobs = {
  near: () => false,   // the queue contains only distant, off-camera people
  show(p) {
    const f = p.full, dt = f.poseDt;
    finishWalk(p); f.react.update(dt);
    return f.speed < .35 ? 'stand' : 'walk';
  },
};
export function resetPoses(L) {
  if (L._poses) { L._poses.budget.clear(); L._poses.queue.length = 0; return; }
  if (!L.crowd || !L.city.opts.farPoses || fullLimit(L) <= 3) return;
  // The city may be disposed before its card, or kept for the next round.
  // Give this round's inspector entry and pre-draw check the same lifetime.
  const scope = currentLifetime()?.child();
  const make = () => new ActorBudget({ name: 'Street poses', distant: 1, every: 1 });
  const budget = scope ? scope.run(make) : make();
  function reveal(cam) {
    let pending = false;
    for (const p of L.fulls) {
      const f = p.full;
      if (!f.poseDt || f.react.busy) continue;
      if (outside(L, cam, p)) pending = true;
      else {
        // The reaction and the game clock already advanced in fullStep.
        finishWalk(p);
      }
    }
    if (!pending) L.city.view._cityPoses.delete(reveal);
  }
  function detach() {
    L.city.view._cityPoses?.delete(reveal); L._poses = null;
  }
  L._poses = { budget, reveal, queue: [], close: scope ? () => scope.release() : detach };
  scope?.onRelease(detach);
}

/** Each frame: who is promoted (the nearest few to the camera), and the full people posed from what they are doing. */
export function fullStep(L, dt) {
  if (!L.crowd || !L.folk) return;
  const C = L.city.view.cam, cam = C?.position, cx = cam?.x ?? 0, cz = cam?.z ?? 0;
  L.fullPx = C?.fov ? (C.zoom || 1) / (2 * Math.tan(C.fov * Math.PI / 360)) : 1;   // (the share of the picture's height one metre takes, one metre off)
  if ((L.pickT -= dt) <= 0 && cam) {
    L.pickT = .3;
    const max = fullLimit(L), reach = PROMOTE * Math.max(1, Math.sqrt(max / 3)), drop = reach + DEMOTE - PROMOTE;
    for (const p of L.fulls) if (!p.full.react.busy && p.down <= 0 && (Math.hypot(p.x - cx, p.z - cz) > drop || L.fulls.size > max)) demote(L, p);
    if (L.fulls.size < max) {
      const near = L._nearFull ||= [];
      for (const p of L.list) {
        if (p.full || p.down > 0) continue;
        const dx = p.x - cx, dz = p.z - cz;
        if (dx * dx + dz * dz > reach * reach) continue;
        // A lean city may only have one full walker. Keep the crowd's
        // animated copy off camera. Reactions still promote directly.
        if (L.city.opts?.lean && beyondPicture(C, dx, L.yOf(p) + 1 - cam.y, dz, 1.5)) continue;
        near.push(p);
      }
      const distance2 = p => (p.x - cx) ** 2 + (p.z - cz) ** 2;
      if (near.length > 1) near.sort((a, b) => distance2(a) - distance2(b));
      for (const p of near) { if (L.fulls.size >= max) break; promote(L, p); }
      near.length = 0;
    }
  }
  const jobs = L._poses, batch = jobs && dt > 0 && L.fulls.size > 3 ? jobs.queue : null;
  if (batch) batch.length = 0;
  for (const p of L.fulls) {
    const f = p.full, B = f.body, R = f.react;
    if (R.busy) {   // stumbling or down: the body says where they are
      p.x = B.position.x; p.z = B.position.z; p.down = Math.max(p.down, .3); p.cross = null; p.act = null; p.free = null;
      f.poseDt = 0; R.update(dt); f.wasBusy = true; continue;
    }
    if (f.wasBusy) { f.wasBusy = false; p.down = 0; p.fall = 0; p.panic = 3; p.heading = B.rotation.y; toRing(L, p); }
    // Settle the old walk before a new action can inherit its elapsed time.
    // Still use the previous position and speed for that old sample.
    if (f.poseDt && (!batch || p.act || p.free || p.panic > 0 || R.own || R.guardT > 0 || R.ik > 0 || !outside(L, C, p))) finishWalk(p);
    const ox = B.position.x, oz = B.position.z, y = L.yOf(p);
    B.position.set(p.x, y, p.z);
    const sp = dt > 0 ? Math.hypot(p.x - ox, p.z - oz) / dt : 0; f.speed += (Math.min(sp, 7) - f.speed) * Math.min(1, dt * 8);
    B.rotation.y += wrap(p.heading - B.rotation.y) * Math.min(1, dt * 9);
    const move = p.act ? p.act.move : null;
    // (calm people are posed less often the smaller they are on the screen, with the frames' time between: every frame while they stand
    // over an eighth of the picture's height, every other frame down to a twentieth, every third below that; a lean city's calm people every
    // other frame at most. Where they are and which way they face still follow every frame, and anyone stumbling, fighting or reaching is
    // posed every frame. On a PC, where the nearest twenty are full people, most of them are a long way down the street)
    const calm = R.state === 'steady' && !R.own && !(R.guardT > 0) && !(R.ik > 0), lean = !!L.city.opts?.lean;
    const tall = 1.8 * (B.scale.y || 1) * L.fullPx / Math.max(.5, Math.hypot(p.x - cx, p.z - cz));
    const every = !calm ? 1 : tall >= POSE_EVERY[0] ? (lean ? 2 : 1) : tall >= POSE_EVERY[1] ? 2 : 3;
    f.rigDt = (f.rigDt || 0) + dt;
    if (every === 1 || (f.rigTick = ((f.rigTick || 0) + 1) % every) === 0) {
      const rdt = f.rigDt; f.rigDt = 0;
      // Only defer a calm, distant walk. The next scheduled sample always pays
      // for any missed time, regardless of the queue, tier or camera.
      if (batch && !f.poseDt && rdt <= .05 && calm && R.t > 0 && !R.guard && !R.wall &&
          !p.act && !p.free && !f.move && p.panic <= 0 && outside(L, C, p)) {
        f.poseDt = rdt; batch.push(p);
      } else {
        pose(p, rdt + (f.poseDt || 0)); f.poseDt = 0;
        R.update(rdt);
      }
    }
    // eyes on the camera when it is close (not while on the phone)
    if (B.face && (f.look -= dt) <= 0) { f.look = .5; const d = Math.hypot(p.x - cx, p.z - cz); B.face.look(d < 4 && move !== 'phone' && cam ? cam : null); }
  }
  if (jobs && dt > 0) {
    const { queue, budget, reveal } = jobs;
    try {
      budget.update(dt, queue, poseJobs);
      // Reactions still run on the original schedule for everyone skipped.
      for (const p of queue) if (p.full.poseDt) p.full.react.update(p.full.poseDt);
      if (budget.counts.distantQueue) (L.city.view._cityPoses ||= new Set()).add(reveal);
    } finally { queue.length = 0; }
  }
}

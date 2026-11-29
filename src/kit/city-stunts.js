// Stunts between cars in a gs.city's traffic: Hijack, a leap from the car you drive onto one alongside, a moment on its
// roof holding on while it swerves to throw you, and in through its window, the car yours (city.cars.take); and Ram, a
// shove sideways (or a shunt from behind) that knocks a car off its line into a crash (city.cars.crash).
// The kits say when it can be done, where the person is through it and what was hit; the game drives its own car,
// shows the prompt, plays the poses (gs.poses carLeap, roofHold, swingIn) and decides what it costs (gs.city Wanted).
//
//   const hijack = new gs.city.Hijack(city), ram = new gs.city.Ram(city);
//   update(dt) {
//     const me = { x, z, heading, speed, wid: 1.9, len: 4.4 };          // the car you drive (heading as the city's: 0 is +z)
//     hijack.update(dt, me); ram.update(dt, me);
//     if (hijack.ready && jumpTapped) hijack.jump(me);                    // hijack.target: the car alongside, hijack.side
//     if (hijack.busy) { hero.position.set(hijack.pos.x, hijack.pos.y, hijack.pos.z); hero.rotation.y = hijack.yaw; rig.play(hijack.pose, { at: hijack.at }); }
//     if (holdTapped) hijack.hold();                                       // on the roof: each tap grips (it tries to throw you)
//     for (const e of hijack.events) if (e.kind === 'hijacked') myCar = e.vehicle;   // the car is yours (its driver in it)
//     if (ramLeft) ram.hit(-1);  myCar.x += ram.shift.x * dt ...;          // the shove's own sideways move, for your car
//   }
const hyp = Math.hypot, clamp = (v, a, b) => v < a ? a : v > b ? b : v, lerp = (a, b, t) => a + (b - a) * t;
// a car's own frame: x across (to its right as the city's heading has it), z along
const local = (c, x, z) => { const s = Math.sin(c.heading), k = Math.cos(c.heading), dx = x - c.x, dz = z - c.z; return { x: dx * k - dz * s, z: dx * s + dz * k }; };
const world = (c, lx, lz) => { const s = Math.sin(c.heading), k = Math.cos(c.heading); return { x: c.x + lx * k + lz * s, z: c.z - lx * s + lz * k }; };
const speedOf = c => c.mode === 'loose' ? hyp(c.vx || 0, c.vz || 0) : c.v || 0;

/**
 * Hijack: a car alongside the one you drive (within `reach` metres across, `ahead` along, going your way at within
 * `match` of your speed, for `steady` seconds) is `ready`; jump(me) leaps onto its roof (`leap` s), holds on there
 * (`roof` s, while it swerves: hold() on each tap keeps the grip, `grip` lost a second), and swings in through the
 * window (`in` s): the car is taken (city.cars.take, its driver pulled out by the game from the vehicle) and said in
 * events as { kind: 'hijacked', car, vehicle }. A grip that runs out, or a target that gets away mid-leap, throws you
 * off: { kind: 'fell', at, vel } (hand it to the person's Reactions).
 */
export class Hijack {
  constructor(city, { reach = 4.6, ahead = 2.6, match = .35, steady = .25, leap = .55, roof = 1.4, into = .7, grip = .9, by = 'player' } = {}) {
    Object.assign(this, { city, reach, ahead, match, steady, leapT: leap, roofT: roof, intoT: into, gripLoss: grip, by });
    this.target = null; this.side = 0; this.ready = false; this.state = 'drive'; this.t = 0; this.at = 0; this.pose = null;
    this.pos = { x: 0, y: 0, z: 0 }; this.yaw = 0; this.grip = 1; this.events = []; this.seen = 0; this.stats = { jumps: 0, hijacked: 0, fell: 0 };
  }
  get cars() { return this.city.cars; }
  get busy() { return this.state !== 'drive'; }
  /** The best car alongside me now (or null): beside, going my way, at about my speed. */
  alongside(me) {
    const cars = this.cars?.near?.({ x: me.x, z: me.z }, this.reach + 6) || [], v = Math.max(.1, me.speed || 0);
    let best = null, bs = Infinity;
    for (const c of cars) {
      if (c.mode === 'loose' || c.mode === 'wreck' || c.parked) continue;
      const L = local({ x: me.x, z: me.z, heading: me.heading }, c.x, c.z), same = Math.cos(c.heading - me.heading);
      const gap = Math.abs(L.x) - ((me.wid || 1.9) + (c.wid || 1.9)) / 2;
      if (same < .85 || gap < -.2 || gap > this.reach - 1.9 || Math.abs(L.z) > this.ahead) continue;
      if (Math.abs(speedOf(c) - v) > v * this.match + 1) continue;
      const s = Math.abs(L.z) + gap * .5; if (s < bs) { bs = s; best = c; this.side = Math.sign(L.x) || 1; }
    }
    return best;
  }
  update(dt, me) {
    this.events.length = 0;
    if (this.state === 'drive') {
      const c = this.alongside(me);
      if (c && c === this.target) this.seen += dt; else { this.target = c; this.seen = 0; }
      this.ready = !!c && this.seen >= this.steady;
      return this;
    }
    this.ready = false; this.t += dt; const c = this.target;
    if (!c || !this.cars.has(c)) return this.fall(me, 'gone');
    const roof = (dx = 0) => { const p = world(c, dx, -.2); return { x: p.x, y: (c.y || 0) + 1.5, z: p.z }; };
    if (this.state === 'leap') {
      // from my door, over the gap, onto its roof (followed as both move)
      const u = clamp(this.t / this.leapT, 0, 1), to = roof(-this.side * .25), from = this.from(me);
      this.pos = { x: lerp(from.x, to.x, u), y: lerp(from.y, to.y, u) + Math.sin(u * Math.PI) * 1.1, z: lerp(from.z, to.z, u) };
      this.yaw = c.heading + Math.PI / 2 * -this.side; this.pose = 'carLeap'; this.at = u;
      // it pulled away (or dropped back) mid-leap: missed
      const L = local(c, this.pos.x, this.pos.z); if (u > .6 && Math.abs(L.z) > 3.2) return this.fall(me, 'missed');
      if (u >= 1) { this.state = 'roof'; this.t = 0; this.grip = 1; this.swerve = 0; this.events.push({ kind: 'roof', car: c }); }
    } else if (this.state === 'roof') {
      // it swerves to throw you off: the grip goes unless held
      this.grip -= dt * this.gripLoss; this.swerve = Math.sin(this.t * 6.5) * .9;
      if (c.mode === 'lane') c.lat = clamp((c.lat ?? 0) + this.swerve * dt * .6, -1.2, (c.edge?.lanes ?? 2) - .6);
      this.pos = roof(this.swerve * .25); this.yaw = c.heading + Math.PI; this.pose = 'roofHold'; this.at = (this.t * 1.5) % 1;
      if (this.grip <= 0) return this.fall(me, 'thrown');
      if (this.t >= this.roofT) { this.state = 'in'; this.t = 0; this.events.push({ kind: 'in', car: c }); }
    } else if (this.state === 'in') {
      const u = clamp(this.t / this.intoT, 0, 1), from = roof(0), seat = world(c, -.4, .1);
      this.pos = { x: lerp(from.x, seat.x, u), y: lerp(from.y, (c.y || 0) + .55, u), z: lerp(from.z, seat.z, u) }; this.yaw = c.heading + Math.PI; this.pose = 'swingIn'; this.at = u;
      if (u >= 1) {
        const vehicle = this.cars.take(c, { driver: true, by: this.by });
        this.events.push({ kind: 'hijacked', car: c, vehicle, speed: speedOf(c) }); this.stats.hijacked++;
        this.state = 'drive'; this.target = null; this.pose = null; this.seen = 0;
      }
    }
    return this;
  }
  // where a leap starts: out of my door on the side of the car alongside
  from(me) { const p = world({ x: me.x, z: me.z, heading: me.heading }, this.side * (me.wid || 1.9) * .45, .2); return { x: p.x, y: 1.1, z: p.z }; }
  /** Leap now (when ready). me: the car you drive. False if there is nothing alongside. */
  jump(me) { if (!this.ready || this.busy) return false; this.state = 'leap'; this.t = 0; this.pos = this.from(me); this.stats.jumps++; this.events.push({ kind: 'leap', car: this.target }); return true; }
  /** On the roof: a tap that grips (each one puts back a share of the grip). */
  hold(k = .22) { if (this.state === 'roof') this.grip = Math.min(1, this.grip + k); return this; }
  fall(me, why) {
    const c = this.target, v = c ? speedOf(c) : me?.speed || 0, h = c ? c.heading : me?.heading || 0;
    this.events.push({ kind: 'fell', why, at: { ...this.pos }, vel: { x: Math.sin(h) * v * .7 + Math.cos(h) * this.side * 2, y: 1.5, z: Math.cos(h) * v * .7 - Math.sin(h) * this.side * 2 } });
    this.stats.fell++; this.state = 'drive'; this.target = null; this.pose = null; this.seen = 0; return this;
  }
}

/**
 * Ram: hit(side) shoves the car you drive across (-1 left, 1 right as the city's heading has it, 0 a shunt from behind)
 * for `time` seconds at `push` m/s: ram.shift is that move, for your own car to add. A car of the traffic it meets on
 * that side is knocked off its line (city.cars.crash, by power and where it was hit) and said in events as
 * { kind: 'rammed', car, power, side }. `cool` seconds between shoves.
 */
export class Ram {
  constructor(city, { push = 7, time = .3, cool = .7, reach = 1.6, power = 1, by = 'player' } = {}) {
    Object.assign(this, { city, push, time, cool, reach, power, by });
    this.t = 0; this.left = 0; this.side = 0; this.shift = { x: 0, z: 0 }; this.events = []; this.hitThis = new Set(); this.stats = { shoves: 0, rammed: 0 };
  }
  get busy() { return this.t > 0; }
  /** The car a shove that way would meet now (or null): beside, within reach, alongside along its length. */
  aim(me, side) {
    const cars = this.city.cars?.near?.({ x: me.x, z: me.z }, 8) || [];
    let best = null, bd = Infinity;
    for (const c of cars) {
      if (this.hitThis.has(c) || c.parked) continue;
      const L = local({ x: me.x, z: me.z, heading: me.heading }, c.x, c.z), halfW = ((me.wid || 1.9) + (c.wid || 1.9)) / 2, halfL = ((me.len || 4.4) + (c.len || 4.4)) / 2;
      let d;
      if (side) { if (Math.sign(L.x) !== side || Math.abs(L.z) > halfL * .85) continue; d = Math.abs(L.x) - halfW; }
      else { if (L.z <= 0 || Math.abs(L.x) > halfW * .8) continue; d = L.z - halfL; }
      if (d < -.3 || d > this.reach) continue;
      if (d < bd) { bd = d; best = c; }
    }
    return best;
  }
  /** Starts a shove (when it isn't cooling down): true if it started. */
  hit(side = 1) { if (this.left > 0 || this.t > 0) return false; this.side = Math.sign(side); this.t = this.time; this.hitThis.clear(); this.stats.shoves++; return true; }
  update(dt, me) {
    this.events.length = 0; if (this.left > 0) this.left -= dt;
    if (this.t <= 0) { this.shift = { x: 0, z: 0 }; return this; }
    this.t -= dt; const h = me.heading, ax = Math.cos(h), az = -Math.sin(h), fx = Math.sin(h), fz = Math.cos(h), k = Math.sin(Math.PI * clamp(1 - this.t / this.time, 0, 1));
    this.shift = this.side ? { x: ax * this.side * this.push * k, z: az * this.side * this.push * k } : { x: fx * this.push * k * .5, z: fz * this.push * k * .5 };
    const c = this.aim(me, this.side);
    if (c && hyp(this.shift.x, this.shift.z) > this.push * .35) {
      const v = Math.max(0, me.speed || 0), power = (this.push * 1.6 + v * .35) * this.power;
      const dir = this.side ? { x: ax * this.side, z: az * this.side } : { x: fx, z: fz }, at = { x: (me.x + c.x) / 2, z: (me.z + c.z) / 2 };
      this.city.cars.crash(c, { x: dir.x * power, z: dir.z * power }, { at, by: this.by });
      this.hitThis.add(c); this.stats.rammed++; this.events.push({ kind: 'rammed', car: c, power, side: this.side });
      this.t = Math.min(this.t, this.time * .25);   // (a car met: the shove ends, it bounced off)
    }
    if (this.t <= 0) { this.left = this.cool; this.shift = { x: 0, z: 0 }; }
    return this;
  }
}

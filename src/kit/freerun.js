// Free running and foot chases for 3D action games: a Runner that goes over, across, up and under what is in its way
// at a run, as a person does (a low wall or a bin vaulted on one hand, a car's bonnet slid across, a wall climbed and
// dropped over, a barrier slid under, a drop rolled out of), and Flee, someone running away from the player through
// streets, choosing the open way and the way over things, tiring, and caught or lost.
// The kit says what to do and where the body is; the game moves it with its own walker on flat ground, plays the poses
// (gs.poses vault, hoodSlide, mantle, slideUnder, roll, climb) and decides what a catch means.
//
//   const { Runner, Flee } = gs.climb;
//   const things = (x, z, r) => city.runThings(x, z, r);   // or your own boxes: { x, z, w, d, h, y0?, turn?, kind? }
//   const me = new Runner({ things }), them = new Flee({ things });
//   update(dt) {
//     me.update(dt, { x: hero.x, z: hero.z, yaw: hero.yaw, speed: hero.speed, free: runHeld });   // free: take what is ahead
//     if (me.busy) { hero.x = me.pos.x; hero.z = me.pos.z; heroY = me.pos.y; rig.play(me.pose, { at: me.at }); }   // over it
//     else { heroY = me.pos.y; ... walk as usual; me.steer (-1..1) says which way round a thing too high to cross }
//     const o = them.think(dt, runaway, hero);   // { yaw, speed, free } for the runaway's own Runner; them.state 'run' | 'tired' | 'caught' | 'lost'
//   }
//
// A thing's box: x, z its middle, w its width (local x) and d its depth (local z) when turned by `turn` (radians, as
// three's rotation.y), h its top above the ground, y0 its bottom (0: it stands on the ground; a barrier or a table's top
// is up off it, and can be slid under). Units are metres.

const hyp = Math.hypot, clamp = (v, a, b) => v < a ? a : v > b ? b : v, lerp = (a, b, t) => a + (b - a) * t;
const smooth = x => x * x * (3 - 2 * x);

/** What each move is, by the thing's top and how far across it is (along the run). */
export const MOVES = {
  step: { most: .5 },                                  // a kerb, a low step: the walker's own stride takes it
  vault: { most: 1.35, across: 1.5, time: .5, pose: 'vault' },       // a bin, a bench, a low wall, a railing: over on one hand
  hoodSlide: { most: 1.6, across: 2.6, time: .62, pose: 'hoodSlide' },   // a car across the way: across its bonnet on a hip
  mantle: { most: 2.4, across: 1.2, time: .95, pose: 'mantle' },     // a wall up to head height and a bit: up it and over
  climbUp: { most: 2.4, time: .8, pose: 'mantle' },    // a wall too deep to drop over (a kiosk, a container): up onto it
  slideUnder: { low: .65, high: 1.35, time: .65, pose: 'slideUnder' },   // a barrier, a table: under it feet first
  drop: { roll: 2.2, time: .55, pose: 'roll' },         // off the top of something: a roll from higher than `roll`
};

export class Runner {
  /**
   * things: the boxes nearby, (x, z, r) => list, or a list. height: of the person. look: metres ahead it reads at a run (by
   * speed: a quarter of a second of it, at least .6). min: the speed under which it takes nothing by itself (it walks into
   * things instead). moves: MOVES to change.
   */
  constructor({ things = [], height = 1.8, look = .26, min = 2.5, moves = null } = {}) {
    Object.assign(this, { things, height, look, min });
    this.moves = { ...MOVES, ...(moves || {}) };
    this.state = 'run'; this.pos = { x: 0, y: 0, z: 0 }; this.at = 0; this.pose = null; this.on = null; this.ahead = null; this.steer = 0; this.events = []; this.taken = 0;
    this.move = null;
  }
  // events this frame: the move's name as it starts ('vault', 'hoodSlide', 'mantle', 'climbUp', 'slideUnder', 'drop'), 'over' and 'landed' as it ends
  emit(name) { this.events.push(name); }
  /** Busy with a move: the Runner places the body (pos, facing) until it ends. */
  get busy() { return !!this.move; }
  list(x, z, r) { const t = this.things; return typeof t === 'function' ? t(x, z, r) || [] : t; }
  /**
   * Where a ray from x, z the way yaw first meets a thing, within `far`: { thing, d (to its near face), out (to its far
   * face), y } or null. y: the height the runner is at (a thing lower than its feet is not in the way).
   */
  cast(x, z, yaw, far, y = 0, skip = null) {
    const dx = Math.sin(yaw), dz = Math.cos(yaw); let best = null;
    for (const t of this.list(x + dx * far / 2, z + dz * far / 2, far / 2 + 3)) {
      if (t === skip || t.h <= y + .05) continue;
      const c = Math.cos(t.turn || 0), s = Math.sin(t.turn || 0);
      // into the box's own axes (three's rotation.y: its local x is (cos, -sin), its local z (sin, cos))
      const px = (x - t.x) * c - (z - t.z) * s, pz = (x - t.x) * s + (z - t.z) * c, vx = dx * c - dz * s, vz = dx * s + dz * c;
      let t0 = -Infinity, t1 = Infinity;
      for (const [p, v, half] of [[px, vx, t.w / 2], [pz, vz, t.d / 2]]) {
        if (Math.abs(v) < 1e-9) { if (Math.abs(p) > half) { t0 = Infinity; break; } continue; }
        let a = (-half - p) / v, b = (half - p) / v; if (a > b) [a, b] = [b, a];
        t0 = Math.max(t0, a); t1 = Math.min(t1, b);
      }
      if (t0 > t1 || t1 < 0 || t0 > far) continue;
      if (!best || t0 < best.d) best = { thing: t, d: Math.max(0, t0), out: t1 };
    }
    return best;
  }
  /** The move a thing met this way would take: a MOVES name, or 'blocked' (too high), or 'step'. */
  moveFor(hit, y = 0) {
    const t = hit.thing, M = this.moves, top = t.h - y, low = (t.y0 || 0) - y, across = hit.out - hit.d;
    if (low >= M.slideUnder.low && low <= M.slideUnder.high) return 'slideUnder';
    if (low > M.slideUnder.high) return null;   // high over the head: not in the way
    if (top <= M.step.most) return 'step';
    if (top <= M.vault.most && across <= M.vault.across) return 'vault';
    if (top <= M.hoodSlide.most && across <= M.hoodSlide.across) return 'hoodSlide';
    if (top <= M.mantle.most) return across <= M.mantle.across ? 'mantle' : 'climbUp';
    return 'blocked';
  }
  /**
   * Each frame. me: where the body is ({ x, z, yaw, speed }, speed forward in m/s); free: take what is ahead by itself
   * (a run button held; false: it is a wall to the walker). Sets pos (feet), pose and at while a move runs, ahead
   * ({ kind, thing, d }) of the next thing in the way, steer (-1, 0 or 1: the way to turn round a thing too high to cross, + towards a bigger yaw), and events.
   */
  update(dt, me, free = me.free ?? true) {
    this.events.length = 0; this.steer = 0;
    if (this.move) return this.stepMove(dt);
    const speed = Math.max(0, me.speed || 0), yaw = me.yaw || 0, y = this.on ? this.on.h : 0;
    this.pos = { x: me.x, y, z: me.z };
    // off the top of the thing stood on: drop (a roll from high enough)
    if (this.on && !this.over(this.on, me.x, me.z)) {
      const h = this.on.h; this.on = null;
      this.begin('drop', { from: { x: me.x, y: h, z: me.z }, to: { x: me.x + Math.sin(yaw) * speed * .3, y: 0, z: me.z + Math.cos(yaw) * speed * .3 }, time: this.moves.drop.time * (h > this.moves.drop.roll ? 1 : .6), pose: h > this.moves.drop.roll ? 'roll' : 'land', yaw });
      return this.stepMove(0);
    }
    const look = Math.max(.6, speed * this.look) + .4, hit = this.cast(me.x, me.z, yaw, look + 1.5, y);
    this.ahead = null;
    if (!hit) return this;
    const kind = this.moveFor(hit, y); if (!kind || kind === 'step') return this;
    this.ahead = { kind, thing: hit.thing, d: hit.d };
    if (kind === 'blocked') {
      if (hit.d < look) { const t = hit.thing, side = Math.sin(yaw) * (t.z - me.z) - Math.cos(yaw) * (t.x - me.x); this.steer = side > 0 ? 1 : -1; }   // round it, the nearer way (+: turn to a bigger yaw)
      return this;
    }
    if (!free || speed < this.min || hit.d > look) return this;
    return this.take(kind, hit, me);
  }
  /** Starts the move for what is ahead now (a button press when free is off). False if there is nothing to take. */
  go(me) {
    const y = this.on ? this.on.h : 0, hit = this.cast(me.x, me.z, me.yaw || 0, 2.5, y); if (!hit || this.move) return false;
    const kind = this.moveFor(hit, y); if (!kind || kind === 'step' || kind === 'blocked') return false;
    this.take(kind, hit, me); return true;
  }
  take(kind, hit, me) {
    const M = this.moves[kind], yaw = me.yaw || 0, dx = Math.sin(yaw), dz = Math.cos(yaw), y = this.on ? this.on.h : 0, t = hit.thing;
    const speed = Math.max(this.min, me.speed || 0), at = d => ({ x: me.x + dx * d, z: me.z + dz * d });
    let to, time = M.time;
    if (kind === 'climbUp') { const p = at(hit.d + .45); to = { ...p, y: t.h }; }
    else if (kind === 'slideUnder') { const p = at(hit.out + .5); to = { ...p, y }; time = Math.max(time, (hit.out + .5) / speed); }
    else { const p = at(hit.out + .55); to = { ...p, y }; time = Math.max(time * .8, Math.min(time * 1.3, (hit.out + .55) / speed)); }
    this.begin(kind, { from: { x: me.x, y, z: me.z }, to, time, pose: M.pose, thing: t, top: t.h, near: hit.d, yaw, speed });
    this.taken++;
    return this.stepMove(0);
  }
  begin(kind, o) { this.move = { kind, t: 0, ...o }; this.state = kind; this.pose = o.pose; this.at = 0; this.emit(kind); }
  // the move by the clock: along from where it started to where it ends, its height over the thing on the way
  stepMove(dt) {
    const m = this.move; m.t += dt; const u = clamp(m.t / m.time, 0, 1); this.at = u;
    const f = m.from, to = m.to; let x = lerp(f.x, to.x, u), z = lerp(f.z, to.z, u), y;
    if (m.kind === 'vault' || m.kind === 'hoodSlide' || m.kind === 'mantle') {
      // up to the thing's top as it is reached, over it, and down past it (the mantle first climbs, then goes along)
      const total = hyp(to.x - f.x, to.z - f.z) || 1, a = clamp((m.near - .1) / total, .05, .6);
      if (m.kind === 'mantle') { const k = u < .45 ? 0 : (u - .45) / .55; x = lerp(f.x, to.x, k * k); z = lerp(f.z, to.z, k * k); }
      const lift = (m.top - f.y) + (m.kind === 'vault' ? .05 : m.kind === 'mantle' ? .1 : -.25), climb = m.kind === 'mantle' ? smooth(clamp(u / .45, 0, 1)) : smooth(clamp(u / a, 0, 1));
      const down = smooth(clamp((u - (m.kind === 'mantle' ? .75 : .7)) / .3, 0, 1));
      y = f.y + Math.max(0, lift) * climb * (1 - down) + (to.y - f.y) * down;
    } else if (m.kind === 'climbUp') y = f.y + (to.y - f.y) * smooth(clamp(u / .7, 0, 1));
    else if (m.kind === 'drop') { y = f.y + (to.y - f.y) * Math.min(1, u * 2.2) * Math.min(1, u * 2.2); }
    else y = lerp(f.y, to.y, u);
    this.pos = { x, y, z };
    if (u >= 1) {
      const k = m.kind; this.move = null; this.state = 'run'; this.pose = null;
      if (k === 'climbUp') this.on = m.thing;
      this.emit(k === 'drop' ? 'landed' : 'over');
    }
    return this;
  }
  /** Whether x, z is on top of the thing t (within its box). */
  over(t, x, z) { const c = Math.cos(t.turn || 0), s = Math.sin(t.turn || 0), px = (x - t.x) * c - (z - t.z) * s, pz = (x - t.x) * s + (z - t.z) * c; return Math.abs(px) <= t.w / 2 + .05 && Math.abs(pz) <= t.d / 2 + .05; }
  /** Back on its feet on the ground, nothing under way. */
  reset() { this.move = null; this.on = null; this.state = 'run'; this.pose = null; this.at = 0; this.ahead = null; this.steer = 0; }
}

/**
 * Someone running away (a foot chase): each frame think() says which way and how fast, choosing from a fan of ways the one
 * most open and most away from who chases (things it can vault or slide count as open, a bit dearer: it likes them, they
 * slow a chaser), keeping on its way rather than zigzagging, towards `goal` if given. It sprints while it has breath,
 * tires (state 'tired': slower for a moment, looking back) and gets it back; caught within `catch` metres, lost past `lose`
 * metres for `gone` seconds. Kit-wide rule: it says, the game decides (a tackle, a cutscene, a score).
 */
export class Flee {
  constructor({ things = [], speed = 6.2, sprint = 8.4, breath = 5, back = 2.2, tired = 1.4, catch: reach = 1.1, lose = 40, gone = 3, goal = null, rng = Math.random, ways = 11, far = 14, bold = .45 } = {}) {
    Object.assign(this, { speed, sprint, breath, back, tiredFor: tired, reach, lose, gone, goal, rng, ways, far, bold });
    this.eye = new Runner({ things }); this.left = breath; this.state = 'run'; this.t = 0; this.yaw = null; this.away = 0; this.events = [];
  }
  /** me, chaser: { x, z } (and me.yaw, me.speed). Returns { yaw, speed, free, look } (look: true while it looks back). */
  think(dt, me, chaser) {
    this.events.length = 0;
    const d = hyp(me.x - chaser.x, me.z - chaser.z);
    if (this.state === 'caught' || this.state === 'lost') return { yaw: this.yaw ?? 0, speed: 0, free: false, look: false };
    if (d <= this.reach) { this.state = 'caught'; this.events.push('caught'); return { yaw: this.yaw ?? 0, speed: 0, free: false, look: false }; }
    if (d > this.lose) { if ((this.away += dt) > this.gone) { this.state = 'lost'; this.events.push('lost'); } } else this.away = 0;
    // breath: sprinting uses it; tired, it runs slow for a moment and looks back, then gets it back
    if (this.state === 'tired') { if ((this.t -= dt) <= 0) { this.state = 'run'; this.events.push('second wind'); } }
    else { const hard = d < 12; this.left = clamp(this.left + (hard ? -dt : dt * .6), 0, this.breath); if (this.left <= 0) { this.state = 'tired'; this.t = this.tiredFor; this.left = this.back; this.events.push('tired'); } }
    const away = Math.atan2(me.x - chaser.x, me.z - chaser.z), now = this.yaw ?? away;
    let best = now, bs = -Infinity;
    for (let i = 0; i < this.ways; i++) {
      const yaw = now + (i / (this.ways - 1) - .5) * Math.PI * 1.4;
      // open: metres until a thing it can't cross, things it can cross a little dearer
      let open = this.far, at = 0, x = me.x, z = me.z, skip = null, over = 0;
      for (let n = 0; n < 3; n++) {
        const hit = this.eye.cast(x, z, yaw, this.far - at, 0, skip); if (!hit) break;
        const kind = this.eye.moveFor(hit);
        if (kind === 'blocked') { open = at + hit.d; break; }
        at += hit.out + .1; x = me.x + Math.sin(yaw) * at; z = me.z + Math.cos(yaw) * at; skip = hit.thing; open -= kind === 'step' ? 0 : .8; if (kind !== 'step') over++;
        if (at >= this.far) break;
      }
      const turn = Math.abs(Math.atan2(Math.sin(yaw - now), Math.cos(yaw - now))), off = Math.cos(yaw - away);
      // (bold: a runner with the chaser close puts what it can go over between them: a bench, a bin, a parked car's bonnet)
      let score = open / this.far * 2 + off * 1.4 - turn * .5 + (this.rng() - .5) * .1 + Math.min(over, 2) * this.bold * (d < 10 ? 1 : .3);
      if (this.goal) score += Math.cos(yaw - Math.atan2(this.goal.x - me.x, this.goal.z - me.z)) * .8;
      if (score > bs) { bs = score; best = yaw; }
    }
    // turn towards it at a person's rate
    const dy = Math.atan2(Math.sin(best - now), Math.cos(best - now)); this.yaw = now + clamp(dy, -dt * 5, dt * 5);
    const fast = this.state === 'tired' ? this.speed * .7 : d < 12 && this.left > 0 ? this.sprint : this.speed;
    return { yaw: this.yaw, speed: fast, free: true, look: this.state === 'tired' };
  }
  /** Starts again: running, full breath. */
  reset() { this.state = 'run'; this.left = this.breath; this.t = 0; this.yaw = null; this.away = 0; }
}

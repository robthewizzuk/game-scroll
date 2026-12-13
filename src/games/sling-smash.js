import gs from '../gamescroll.js';
const { sounds } = gs.sound;
const { Feel } = gs.effects;
const { Ready } = gs.rounds;
const { Physics } = gs.physics;
const { material, sticker, shade, ball, slab } = gs.gfx;
const { ease } = gs.juice;
const { clamp, rnd } = gs.util;
const { tweak } = gs;

// Sling Smash: pull back the slingshot and fling stones at the grumpy blobs hiding in forts of wood,
// glass and stone. Everything is real Rapier physics (gs.physics): towers topple, planks snap where
// they were hit, stone cracks into chunks, glass bursts into shards and powder kegs throw the lot.
// Five kinds of shot, each with a trick on a tap in flight (the boulder slams down, the bouncer hops,
// the popper bursts, the puffball blows a gust), and four kinds of blob (grumps, helmeted chiefs,
// floaters on balloons, shellbacks that shrug off knocks but not a weight on top). Clear every blob
// to reach the next fort; unused shots are bonus points.
//
// How things get hurt (knock() and crush()): a hit hurts by how much it jolts a thing, the speed
// they met at times the other's share of the two masses (the whole speed against the fixed ground),
// so a stone block landing on a blob hurts it and a glass sliver doesn't; a heavy thing lying on a
// blob crushes it bit by bit, by how far its weight goes over what that blob can bear.

const W = 360, H = 640, GY = 560;                    // GY: the top of the ground
const GW = 480, GH = 150;                            // the ground picture, wide and deep enough for the view zoomed out
const mound = x => { const k = 1 - Math.min(1, Math.abs(x - SX) / 80); return GY - 24 * k * k * (3 - 2 * k); };   // the slingshot's mound
const SX = 64, SY = GY - 104;                         // where the stone rests in the sling's pouch
const PW = 10, SH = 50, PT = 10, SPAN = 66, GAP = 14;   // fort parts: pillar thickness, storey height, plank thickness, tower width
const GALLOWS = 40;                                  // how far ahead of the fort a gallows stands
// What each part is made of. hp: how much hurt it takes; min: the jolt (speed change, units a second) under which a
// knock does nothing; hp null: never breaks (it still hurts what it lands on).
const MAT = {
  wood: { hp: 60, density: 1, friction: .7, bounce: .05, min: 90 },
  glass: { hp: 24, density: .7, friction: .3, bounce: .1, min: 70 },
  stone: { hp: 140, density: 2.2, friction: .85, bounce: .02, min: 110 },
  keg: { hp: 12, density: .9, friction: .6, bounce: .05, min: 70 },
  boulder: { hp: null, density: 2.5, friction: .8, bounce: .05 },
  iron: { hp: null, density: 4, friction: .8, bounce: .02 },
  balloon: { hp: 1, density: .2, friction: .3, bounce: .4, min: 25 },
};
// The blobs. r: size; hp; min: as above; bear: the weight on top it can hold, counted in grumps (more crushes it);
// pts: points for popping one.
const BLOB = {
  grump: { r: 13, hp: 16, density: .8, bounce: .25, min: 60, bear: .9, pts: 1, body: ['#c4f58f', '#6cc644', '#357a24', '#2b5f1d'] },
  chief: { r: 16, hp: 40, density: 1, bounce: .2, min: 70, bear: 1.6, pts: 2, body: ['#c4f58f', '#6cc644', '#357a24', '#2b5f1d'] },
  floater: { r: 12, hp: 12, density: .7, bounce: .3, min: 55, bear: .9, pts: 1, body: ['#f3d2ff', '#b67be0', '#6b3c99', '#4a2470'] },
  shell: { r: 15, hp: 36, density: 2.4, bounce: .05, min: 170, bear: 1.8, pts: 2, body: ['#d9f2a6', '#8fbf5a', '#4e7a2c', '#34521d'] },
};
const GRUMP = Math.PI * (BLOB.grump.r / 30) ** 2 * BLOB.grump.density;   // a grump's mass (the world's scale is 30 units a metre)
// The shots. power: launch speed against the pebble's; trick: what a tap in flight does.
const SHOT = {
  pebble: { r: 9, density: 1, bounce: .3, friction: .7, power: 1, name: 'Pebble' },
  boulder: { r: 13, density: 1.6, bounce: .1, friction: .9, power: .88, name: 'Boulder', trick: 'slam', how: 'tap in flight to slam down' },
  bouncer: { r: 9, density: .6, bounce: .82, friction: .25, power: 1.06, name: 'Bouncer', trick: 'hop', how: 'tap in flight to hop' },
  popper: { r: 10, density: .8, bounce: .2, friction: .6, power: 1, name: 'Popper', trick: 'pop', how: 'tap to burst (or it bursts after a knock)' },
  puff: { r: 10, density: .6, bounce: .3, friction: .5, power: 1.02, name: 'Puffball', trick: 'gust', how: 'tap in flight for a gust of wind' },
};
const ORDER = ['pebble', 'boulder', 'bouncer', 'popper', 'puff'];   // a new kind of shot joins at each of the first forts
const SHOT_R = Math.max(...ORDER.map(k => SHOT[k].r));   // the biggest shot's radius

function make(api) {
  let SW = W;                                          // the screen's width: a wider screen shows the same fort in the middle, sky and ground to the edges
  const OFF = () => (SW - W) / 2;
  const feel = new Feel({ sound: false }), ready = new Ready({ eat: false, text: 'Drag back anywhere, then let go' });
  // Knobs: the numbers that set how it feels (node scripts/knobs.mjs sling-smash lists them).
  const K = tweak('Feel', {
    gravity: [900, 400, 1600, 'how hard everything falls'],
    pull: [92, 50, 140, 'how far back the band stretches'],
    power: [6.6, 4, 12, 'launch speed for each unit of pull'],
    heavy: [4, 1, 10, 'how heavy the shots are'],
    hurt: [.1, .03, .25, .005, 'hurt for each unit of jolt (the speed a knock changes a thing by)'],
    stoneHit: [1.8, .5, 3, 'extra hurt when a shot itself hits'],
    crush: [10, 2, 30, 'hurt a second for each grump of weight over what a blob can bear'],
    slam: [950, 400, 1600, 'how fast the boulder plunges when tapped'],
    hop: [520, 250, 900, 'how high the bouncer hops when tapped'],
    gust: [560, 200, 1200, 'how hard the puffball\'s gust blows'],
    gustR: [150, 80, 240, 'how far the gust reaches'],
    preview: [.5, 0, 1.2, 'seconds of flight the aiming dots show'],
    blast: [900, 200, 2000, 'how hard a powder keg throws things'],
    blastR: [110, 50, 200, 'how far a powder keg reaches'],
    grace: [.8, 0, 2, 'seconds a new fort settles before knocks count'],
  });
  const wood = material('wood', { color: '#c48a4c', scale: .55 });
  const stone = material('stone', { color: '#a3a6ae', scale: .5 });
  const rock = material('stone', { color: '#7d7468', scale: .7, seed: 4 });
  const dirt = material('stone', { color: '#8a5d3b', scale: .8, seed: 9, contrast: .7 });
  let best = api.load({ best: 1 }).best;
  let Z = 1, VW = W;   // the view's zoom (small forts are seen closer) and how wide the world it shows is
  let phys, level, score, queue, T, grace, drag, flying, spent, trail, breaking, clearing, msg, budget, look, settle, over, hangers, seen, puffs, paths;

  /* ---------- the fort ---------- */
  function part(x, y, w, h, mat, o = {}) {   // a block: w is always its long side, angle Math.PI / 2 stands it up
    const m = MAT[mat], t = phys.box(x, y, w, h, { density: m.density, friction: m.friction, bounce: m.bounce, angle: o.angle || 0, vx: o.vx || 0, vy: o.vy || 0, spin: o.spin || 0, tag: 'part' });
    t.mat = mat; t.max = t.hp = m.hp * (o.share ?? 1); t.gen = o.gen || 0; t.cut = o.cut || 0; t.seed = o.seed ?? rnd(0, 997) | 0; t.wob = 0; t.safe = o.safe || 0;
    return t;
  }
  function blob(x, y, kind = 'grump') {   // y: the floor it sits on
    const m = BLOB[kind], r = m.r;
    const t = phys.circle(x, y - r, r, { density: m.density, friction: .7, bounce: m.bounce, spinDrag: 2, tag: 'blob' });
    t.mat = kind; t.max = t.hp = m.hp; t.seed = rnd(0, 997) | 0; t.wob = 0; t.safe = 0; t.gen = 0; t.press = 0;
    return t;
  }
  function floater(x, y) {   // a blob held up by a balloon, tied by a string to a stake in the ground at x
    const t = blob(x, y + BLOB.floater.r, 'floater'), m = MAT.balloon, br = 12;
    const b = phys.circle(x, y - BLOB.floater.r - 14 - br, br, { density: m.density, friction: m.friction, bounce: m.bounce, gravity: -7, drag: .8, spinDrag: 3, tag: 'balloon' });
    b.mat = 'balloon'; b.max = b.hp = m.hp; b.safe = 0; b.seed = rnd(0, 997) | 0; b.wob = 0; b.owner = t;
    t.balloon = b; t.tie = [x, GY];
    t.string = phys.leash(t, b, x, y - BLOB.floater.r, x, y - BLOB.floater.r - 14);
    t.tether = phys.leash(null, t, x, GY, x, y + BLOB.floater.r, GY - y - BLOB.floater.r);
    return t;
  }
  function boulder(x, y) {   // a round stone resting on a ledge, ready to roll
    const r = 15, m = MAT.boulder;
    const t = phys.circle(x, y - r, r, { density: m.density, friction: m.friction, bounce: m.bounce, spinDrag: .3, tag: 'part' });
    t.mat = 'boulder'; t.hp = t.max = null; t.seed = rnd(0, 997) | 0; t.wob = 0; t.safe = 0; t.gen = 0;
    return t;
  }
  function hanger(x, top, post, drop, under) {   // an iron weight on a rope from a timber gallows (its post at post), drop over top at x
    const wy = top - drop, armY = wy - 60, m = MAT.iron;
    const p = phys.box(post, (GY + armY) / 2, 9, GY - armY, { fixed: true, friction: .8, tag: 'rock' }); p.gallows = true;
    const arm = phys.box((x + post) / 2 - 4, armY, post - x + 18, 8, { fixed: true, friction: .8, tag: 'rock' }); arm.gallows = true;
    const w = phys.box(x, wy, 26, 22, { density: m.density, friction: m.friction, bounce: m.bounce, tag: 'part' });
    w.mat = 'iron'; w.hp = w.max = null; w.seed = 0; w.wob = 0; w.safe = 0; w.gen = 0; w.cut = 0;
    const joint = phys.leash(null, w, x, armY + 4, x, wy - 11, wy - 11 - armY - 4);
    hangers.push({ x, y: armY + 4, w, joint, frame: [p, arm], under });
  }
  function tower(left, base, storeys, mats, o) {
    let b = base;
    for (let s = 0; s < storeys; s++) {
      const mat = mats[rnd(0, mats.length) | 0], top = s === storeys - 1;
      part(left + PW / 2, b - SH / 2, SH, PW, mat, { angle: Math.PI / 2 });
      part(left + SPAN - PW / 2, b - SH / 2, SH, PW, mat, { angle: Math.PI / 2 });
      if (o.keg && s === 0) { blob(left + PW + 14, b); part(left + SPAN - PW - 9, b - 9, 18, 16, 'keg', { angle: Math.PI / 2 }); }
      else blob(left + SPAN / 2, b, o.chief && top ? 'chief' : o.shell && s === 0 ? 'shell' : 'grump');
      part(left + SPAN / 2, b - SH - PT / 2, SPAN + 10, PT, mats[rnd(0, mats.length) | 0]);
      b -= SH + PT;
    }
    return b;   // the top of the tower
  }
  function build() {
    phys.clear(); hangers = [];
    const L = level, mats = L < 2 ? ['wood'] : L < 3 ? ['wood', 'wood', 'glass'] : ['wood', 'glass', 'stone'];
    // what this fort has besides towers: a weight on a gallows (fort 4, then often), balloon floaters (fort 3, then
    // sometimes), boulders on top (fort 2 on)
    // (the gallows stands in front of the fort, over a blob on the ground: up on a tower its rope would be higher
    // than a shot can climb that far out)
    const hang = L === 4 || (L > 4 && Math.random() < .45), floats = L === 3 ? 1 : L > 4 && Math.random() < .5 ? 1 + (Math.random() < .3) : 0;
    const n = L < 2 ? 1 : L < 4 || floats || hang ? 2 : 3;   // (a fort with floaters or a gallows keeps to two towers, leaving them in reach)
    const front = floats && !hang && Math.random() < .5;   // the floater's stake in front of the fort or behind it (room is kept behind either way)
    const total = n * SPAN + (n - 1) * GAP, spread = 22 * Math.max(0, floats - 1), extra = floats ? 34 + spread : 0, lead = (floats && front ? 40 + spread : 0) + (hang ? GALLOWS + 14 : 0);
    Z = clamp(W / (SX + 120 + lead + total + extra + 16), .85, 1.35); VW = W / Z; paths = null;   // a small fort is seen closer up
    const x0 = VW - 16 - extra - total;
    phys.box(VW / 2 - 40, GY + 40, VW + 120 + 2400, 80, { fixed: true, friction: .9, tag: 'ground' });
    const hill = []; for (let x = SX - 84; x <= SX + 84; x += 8) hill.push([x, mound(x) + 1]);
    phys.line(hill, { friction: .9, tag: 'ground' });   // the mound under the slingshot is solid too
    const tops = [];
    for (let i = 0; i < n; i++) {
      const left = x0 + i * (SPAN + GAP);
      let base = GY;
      if (L >= 3 && Math.random() < .35) {   // a rock plinth lifts this tower
        const ph = 26 + (rnd(0, 2) | 0) * 12, p = phys.box(left + SPAN / 2, GY - ph / 2, SPAN + 18, ph, { fixed: true, friction: .9, tag: 'rock' });
        p.rock = true; base = GY - ph;
      }
      const most = Math.min(4, 1 + Math.floor(L / 2)), storeys = L < 2 ? 1 + (Math.random() < .5) : Math.max(hang && i === 0 ? 2 : 1, 1 + (rnd(0, most) | 0));   // (behind a gallows, tall enough to show over its post)
      const top = tower(left, base, storeys, mats, { keg: L >= 3 && Math.random() < .45, chief: L >= 4 && Math.random() < .5, shell: L >= 5 && Math.random() < .4 });
      tops.push({ left, top, storeys, base });
    }
    if (hang && x0 - GALLOWS > SX + 60) {   // a grump on the ground in front, the weight high over it (sure to squash it), the post just behind it
      const g = blob(x0 - GALLOWS, GY);   // (close in, and the first tower at least two storeys: a shot over the post still reaches it)
      hanger(g.x, GY - 2 * g.r, g.x + 30, 40, g);
    }
    for (let i = 0; i < n; i++) {   // on top: a bridge to the next tower, a roof, a boulder, or one more blob
      const a = tops[i], b = tops[i + 1];
      if (a.done) continue;
      if (b && Math.abs(a.top - b.top) < 1 && Math.random() < .55) {
        part(a.left + SPAN + GAP / 2, a.top - PT / 2, SPAN + GAP + 2, PT, mats[rnd(0, mats.length) | 0]);
        blob(a.left + SPAN + GAP / 2, a.top - PT);
        a.done = b.done = true; continue;
      }
      const r = Math.random();
      if (L >= 2 && r < .3 && a.storeys > 1 - (L === 2)) boulder(a.left + SPAN / 2, a.top);
      else if (r < .65) blob(a.left + SPAN / 2, a.top, L >= 5 && Math.random() < .4 ? 'chief' : 'grump');
      else roof(a.left + SPAN / 2, a.top, L >= 3 && Math.random() < .5 ? 'stone' : 'wood');
    }
    const first = phys.things.filter(t => (t.tag === 'part' || t.tag === 'blob') && t.x > x0 - 2 && t.x < x0 + SPAN + 2);
    for (const h of hangers.splice(0)) {   // keep a gallows only where some shot can cut its rope, and still hit the tower behind it
      const top = h.y + 8, bot = h.w.y - h.w.h / 2 - 6, along = [.3, .5, .7].map(k => ({ x: h.x, y: top + (bot - top) * k, r: 8 / .6 }));
      if (reachable(along) && reachable([], [h.w, h.under], [], first)) { h.along = along; hangers.push(h); }
      else for (const t of [...h.frame, h.w]) phys.remove(t);   // (the blob under it stays, on its own)
    }
    const placed = [];
    for (let i = 0; i < floats; i++) {   // floaters bob on balloons, tied to stakes in front of the fort or behind it
      const hi = Math.min(...tops.map(t => t.top)), want = clamp(hi - 30 - rnd(0, 40) - i * 34, 150, GY - 120);
      const ahead = x0 - 24 - i * 22, behind = x0 + total + 20 + i * 22;   // its stake in front of the fort or behind it,
      const xs = (front ? [ahead, behind] : [behind, ahead]).filter(x => x > SX + 56 && x < VW - 12);   // never over the sling or off the side
      let at = null;
      // the highest place it can float where some shot can still hit it or its balloon, without hiding the floaters
      // placed before it
      const ok = (x, y) => reachable(floaterCircles(x, y)) && placed.every(f => reachable(floaterCircles(f.x, f.y), [f, f.balloon], floaterCircles(x, y)))
        && hangers.every(h => reachable(h.along, [], floaterCircles(x, y)));
      for (const x of xs) {   // (from no higher than the highest a shot gets there)
        for (let y = Math.max(want, flights().ceil[Math.floor(x / 8)] - 6); y <= GY - 90 && !at; y += 14) if (ok(x, y)) at = [x, y];
        if (at) break;
      }
      if (at) placed.push(floater(...at));   // (nowhere a shot could reach it: this fort does without it)
    }
    const blobs = grumps();
    queue = shotsFor(clamp(Math.ceil(blobs * .7) + 2, 3, 7));
    grace = K.grace; flying = null; spent = []; trail = []; breaking = []; clearing = null; settle = 0;
  }
  // The blob and the balloon of a floater at (x, y), as circles.
  const floaterCircles = (x, y) => [{ x, y, r: BLOB.floater.r }, { x, y: y - BLOB.floater.r - 14 - 12, r: 12 }];
  // Every flight a pebble can take from the sling (pulls and angles in steps, launched the way fire() does), worked out
  // once a fort, each a list of points a 60th of a second apart, ending where it would scrape the mound under the
  // sling or leave the view. A pebble because every fort has shots at least that fast (shotsFor: two boulders at most).
  function flights() {
    if (paths) return paths;
    const g = K.gravity, p = K.power * SHOT.pebble.power, dt = 1 / 60;
    paths = []; const ceil = new Float32Array(Math.ceil(VW / 8) + 8).fill(GY);
    for (let pull = 1; pull > .4; pull -= .12) {
      for (let a = -1.5; a < .6; a += .03) {   // from nearly straight up to a little downward
        const dx = Math.cos(a) * K.pull * pull, dy = Math.sin(a) * K.pull * pull, pts = [];
        let x = SX - dx, y = SY - dy, vx = dx * p, vy = dy * p;
        pts.push(x, y);
        for (let i = 0; i < 200 && y <= mound(x) - SHOT_R - 2 && x <= VW + 40; i++) { vy += g * dt; x += vx * dt; y += vy * dt; pts.push(x, y); }
        paths.push({ dx, dy, pts: Float32Array.from(pts) });
        for (let i = 0; i < pts.length; i += 2) { const c = Math.floor(pts[i] / 8); if (c >= 0 && c < ceil.length) ceil[c] = Math.min(ceil[c], pts[i + 1]); }
      }
    }
    paths.ceil = ceil;   // the highest any shot gets over each 8 units across, ignoring what's in the way
    return paths;
  }
  // Can some shot hit one of targets (circles { x, y, r }) near its middle, or touch one of hits (things, such as a
  // tower's pieces), before anything else stops it? Everything in the fort is in the way except skip (the target's
  // own), and also (circles still to be placed) is in the way too; things are grown by the biggest shot's radius.
  // Gives the aim that does it ({ dx, dy }, as aim() gives it) or null. It keeps floaters and gallows within reach.
  function reachable(targets, skip = [], also = [], hits = null) {
    const rs = SHOT_R, box = [], own = [], C = 24, grid = new Map();
    for (const t of phys.things) {
      if (t.kind === 'line' || t.tag === 'ground' || t.tag === 'balloon' || skip.includes(t)) continue;
      const [l, tp, r, b] = t.bounds; box.push(l - rs, tp - rs, r + rs, b + rs); own.push(t);
    }
    for (const c of also) { box.push(c.x - c.r - rs, c.y - c.r - rs, c.x + c.r + rs, c.y + c.r + rs); own.push(null); }   // (circles that will be in the way too)
    for (let j = 0; j < box.length; j += 4) {   // each box listed in the squares of a grid it covers, so a point checks only a few
      for (let cx = Math.floor(box[j] / C); cx <= Math.floor(box[j + 2] / C); cx++) for (let cy = Math.floor(box[j + 1] / C); cy <= Math.floor(box[j + 3] / C); cy++) {
        const key = cx * 4096 + cy, list = grid.get(key); if (list) list.push(j); else grid.set(key, [j]);
      }
    }
    for (const { dx, dy, pts } of flights()) {
      fly: for (let i = 2; i < pts.length; i += 2) {
        const px = pts[i - 2], py = pts[i - 1], x = pts[i], y = pts[i + 1];
        for (const c of targets) {   // passing near its middle in this step (room for a sway or a slightly different throw)
          const sx = x - px, sy = y - py, k = clamp(((c.x - px) * sx + (c.y - py) * sy) / (sx * sx + sy * sy || 1), 0, 1);
          if (Math.hypot(px + sx * k - c.x, py + sy * k - c.y) < c.r * .6) return { dx, dy };
        }
        const list = grid.get(Math.floor(x / C) * 4096 + Math.floor(y / C));
        if (list) for (const j of list) if (x > box[j] && x < box[j + 2] && y > box[j + 1] && y < box[j + 3]) { if (hits?.includes(own[j / 4])) return { dx, dy }; break fly; }
      }
    }
    return null;
  }
  function shotsFor(n) {   // the shots for this fort: a new kind leads at each of the first forts, then a mix
    const kinds = ORDER.slice(0, Math.min(ORDER.length, level)), fresh = level <= ORDER.length ? ORDER[level - 1] : null, out = [];
    for (let i = 0; i < n; i++) {
      if (i === 0 && fresh) { out.push(fresh); continue; }
      let k = Math.random() < .3 ? 'pebble' : kinds[rnd(0, kinds.length) | 0];
      if (k === 'boulder' && out.filter(o => o === 'boulder').length >= 2) k = 'pebble';   // the boulder is the slowest: never more than two, so far blobs stay in reach
      out.push(k);
    }
    return out;
  }
  function roof(x, y, mat) {
    const w = SPAN + 8, h = 26, m = MAT[mat];
    const t = phys.poly(x, y - h / 3, [[-w / 2, h / 3], [w / 2, h / 3], [0, -h * 2 / 3]], { density: m.density, friction: m.friction, bounce: m.bounce, tag: 'part' });
    t.mat = mat; t.max = t.hp = m.hp * .8; t.gen = 2; t.seed = rnd(0, 997) | 0; t.wob = 0; t.safe = 0; t.cut = 0; t.roof = true;
  }
  const isBlob = t => t.tag === 'blob';
  const grumps = () => { let n = 0; for (const t of phys.things) if (isBlob(t) && !t.gone) n++; return n; };

  /* ---------- knocks and breaking ---------- */
  const kindOf = t => BLOB[t.mat] || MAT[t.mat];
  // How much a knock jolts t: the speed they met at times the other's share of the two masses (all of it against
  // the fixed ground or a gallows). A falling iron weight jolts a blob by nearly its whole speed; a glass sliver
  // or a balloon hardly at all.
  const jolt = (t, other, speed) => other.fixed ? speed : speed * other.mass / (t.mass + other.mass);
  function knock(t, other, speed, x, y) {
    if (t.hp == null || t.gone || grace > 0 || t.safe > 0) return;
    const m = kindOf(t), over = jolt(t, other, speed) - m.min;
    if (over <= 0) return;
    const k = other.tag === 'stone' ? K.stoneHit * (other.slammed ? 1.4 : 1) : 1;
    hurt(t, over * K.hurt * k, x, y);
    if (budget > 0 && over > m.min * .3 && t.hp > 0) {   // a knock you can hear (a few a frame at most)
      budget--;
      if (isBlob(t)) sounds.squish(1 + rnd(-.1, .2)); else if (t.mat === 'balloon') { /* it pops */ } else if (t.mat === 'glass') sounds.clang(1.8 + rnd(0, .4)); else sounds.thud(t.mat === 'stone' ? .7 : 1 + rnd(-.1, .1));
    }
  }
  function hurt(t, dmg, x, y) {
    if (t.gone || !(dmg > 0)) return;
    t.hp -= dmg; t.wob = 1;
    if (t.hp <= 0 && !t.queued) { t.queued = true; breaking.push([t, x ?? t.x, y ?? t.y]); }
  }
  // A heavy thing lying on a blob crushes it: phys.squeeze is how hard it is pressed between what touches it, here
  // counted in grumps' weights; over what this blob can bear it is hurt every moment, faster the more it carries.
  function crush(dt) {
    const g = K.gravity * GRUMP;
    for (const t of phys.things) {
      if (!isBlob(t) || t.gone) continue;
      const load = phys.squeeze(t) / g, m = BLOB[t.mat];
      t.press += (load - t.press) * Math.min(1, dt * 12);   // (smoothed, for the squashed face)
      if (grace <= 0 && t.safe <= 0 && load > m.bear) { hurt(t, (load - m.bear) * K.crush * dt); if (t.wob < .4) t.wob = .4; }
    }
  }
  function local(t, x, y) { const dx = x - t.x, dy = y - t.y, co = Math.cos(t.angle), si = Math.sin(t.angle); return [dx * co + dy * si, -dx * si + dy * co]; }
  function toWorld(t, lx, ly) { const co = Math.cos(t.angle), si = Math.sin(t.angle); return [t.x + lx * co - ly * si, t.y + lx * si + ly * co]; }
  function smash(t, hx, hy) {
    if (t.gone) return;
    t.gone = true;
    const { x, y, vx, vy, spin, angle } = t, was = { x, y, vx, vy, spin, angle };   // read before it leaves the world
    phys.remove(t);
    if (isBlob(t)) return pop(t, x, y);
    if (t.mat === 'keg') return explode(x, y);
    if (t.mat === 'balloon') return burst(t, x, y);
    const big = t.mat === 'stone' ? 1 : t.mat === 'glass' ? .6 : .8;
    if (t.mat === 'glass') { sounds.shatter(1 + rnd(-.1, .2)); feel.juice.burst(...on(x, y), { n: 14, speed: 170, life: .6, size: 2.5, gravity: K.gravity * .6, shape: 'spark', color: ['#e6f8ff', '#a8dcf5', '#ffffff'], glow: true }); }
    else if (t.mat === 'stone') { sounds.crumble(1 + rnd(-.1, .1)); feel.juice.burst(...on(x, y), { n: 10, speed: 110, life: .7, size: 3, gravity: K.gravity * .7, shape: 'square', color: ['#b9bcc4', '#8a8d95', '#d8dade'] }); dust(x, y, 1); }
    else { sounds.crack(1 + rnd(-.15, .15)); feel.juice.burst(...on(x, y), { n: 10, speed: 150, life: .55, size: 2.2, gravity: K.gravity * .7, shape: 'spark', color: ['#e7b878', '#a8703c', '#f6d7a4'] }); }
    feel.hit(...on(x, y), { power: .25 * big, color: t.mat === 'glass' ? '#cdeeff' : '#ffffff' });
    if (t.mat === 'glass' || t.roof || t.gen >= 2) return shards(t, hx, hy, was);
    // wood snaps across where it was hit; stone cracks into two or four chunks
    const w = t.w, h = t.h, [lx] = local(was, hx, hy), out = [];
    if (t.mat === 'stone' && w >= 18 && h >= 18) for (const sx of [-1, 1]) for (const sy of [-1, 1]) out.push([sx * w / 4, sy * h / 4, w / 2, h / 2, 0]);
    else {
      const u = clamp(lx / w + .5 + rnd(-.08, .08), .3, .7), a = w * u, b = w - a;
      out.push([-w / 2 + a / 2, 0, a, h, (t.cut & 1) | 2], [w / 2 - b / 2, 0, b, h, (t.cut & 2) | 1]);
    }
    for (const [px, py, pw, ph, cut] of out) {
      const [wx, wy] = toWorld(was, px, py), lw = Math.max(pw, ph), lh = Math.min(pw, ph), turn = ph > pw ? Math.PI / 2 : 0;
      const ox = wx - hx, oy = wy - hy, d = Math.hypot(ox, oy) || 1;
      if (lw < 9 || lw * lh < 70) { bit(wx, wy, lw, lh, t.mat, angle + turn, vx + ox / d * 40, vy + oy / d * 40, spin); continue; }
      part(wx, wy, lw, lh, t.mat, { angle: angle + turn, vx: vx + ox / d * 50, vy: vy + oy / d * 50 - 20, spin: spin + rnd(-2, 2), gen: t.gen + 1, share: .55, cut: turn ? 0 : cut, safe: .15 });
    }
  }
  function bit(x, y, w, h, mat, angle, vx, vy, spin) {   // a small piece that tumbles for a moment and fades
    const t = phys.box(x, y, Math.max(3, w), Math.max(3, h), { density: MAT[mat].density, friction: .6, bounce: .1, angle, vx, vy, spin, tag: 'bit' });
    t.mat = mat; t.life = rnd(1.6, 2.6); t.seed = rnd(0, 997) | 0;
  }
  function shards(t, hx, hy, was) {   // glass (and roofs, and pieces already broken twice) burst into triangles
    const pts = t.kind === 'box' ? [[-t.w / 2, -t.h / 2], [rnd(-.2, .2) * t.w, -t.h / 2], [t.w / 2, -t.h / 2], [t.w / 2, t.h / 2], [rnd(-.2, .2) * t.w, t.h / 2], [-t.w / 2, t.h / 2]] : t.points;
    let [qx, qy] = local({ x: was.x, y: was.y, angle: was.angle }, hx, hy);
    const bx = t.kind === 'box' ? t.w * .3 : 6, by = t.kind === 'box' ? t.h * .3 : 6;
    qx = clamp(qx, -bx, bx); qy = clamp(qy, -by, by);
    const co = Math.cos(was.angle), si = Math.sin(was.angle), Wd = (lx, ly) => [was.x + lx * co - ly * si, was.y + lx * si + ly * co];
    for (let i = 0; i < pts.length; i++) {
      const a = Wd(qx, qy), b = Wd(...pts[i]), c = Wd(...pts[(i + 1) % pts.length]);
      const cx = (a[0] + b[0] + c[0]) / 3, cy = (a[1] + b[1] + c[1]) / 3, area = Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1])) / 2;
      if (area < 6) continue;
      const ox = cx - hx, oy = cy - hy, d = Math.hypot(ox, oy) || 1;
      try {
        const s = phys.poly(cx, cy, [a, b, c].map(p => [p[0] - cx, p[1] - cy]), { density: MAT[t.mat].density, friction: .5, bounce: .15, vx: was.vx * .6 + ox / d * 90, vy: was.vy * .6 + oy / d * 90 - 40, spin: rnd(-6, 6), tag: 'bit' });
        s.mat = t.mat; s.life = rnd(1.2, 2.2); s.seed = rnd(0, 997) | 0;
      } catch (_) { /* a sliver too thin to be a shape */ }
    }
  }
  function dust(x, y, size) { feel.juice.burst(...on(x, y), { n: 6, speed: 30 * size, life: .9, size: 9 * size, gravity: -30, drag: 2, color: ['#e9e2d4b0', '#cfc6b6a0'] }); }
  function burst(b, x, y) {   // a floater's balloon pops: the string goes slack and down it comes
    sounds.pop(1.5 + rnd(0, .2));
    feel.juice.burst(...on(x, y), { n: 10, speed: 140, life: .4, size: 2.4, shape: 'spark', color: ['#ff5f6d', '#ffd1d6', '#ffffff'] });
    const o = b.owner; if (o && !o.gone) { o.balloon = null; o.string = null; o.tether?.remove(); o.tether = null; }
  }
  function pop(t, x, y) {
    const m = BLOB[t.mat], pts = m.pts;
    score += pts; api.score(score);
    sounds.pop(1 + rnd(0, .2)); sounds.squish(.8);
    if (t.balloon && !t.balloon.gone) { t.balloon.owner = null; t.balloon.life = 3; }   // its balloon drifts away
    t.tether?.remove();
    feel.boom(...on(x, y), { size: m.r > 14 ? .7 : .5, color: [m.body[1], m.body[0], m.body[2], '#ffffff'] });
    feel.juice.pop(...on(x, y - t.r - 4), '+' + pts, { color: '#ffe066', size: 20, font: 'Rubik, sans-serif' });
  }
  function explode(x, y, R = K.blastR, power = K.blast) {
    sounds.blast(1 + rnd(-.1, .1));
    feel.boom(...on(x, y), { size: 1.3 * R / K.blastR, color: ['#ffd23f', '#ff8a3d', '#ff4d2e', '#fff4c0'] }); dust(x, y, 2 * R / K.blastR);
    phys.blast(x, y, R, power);
    for (const t of phys.things) {
      if (t.hp == null || t.gone) continue;
      const d = Math.hypot(t.x - x, t.y - y);
      if (d < R) { const keep = t.safe; t.safe = 0; hurt(t, (1 - d / R) * 120, x, y); t.safe = keep; }
    }
    for (const h of hangers) if (h.joint && Math.hypot(h.x - x, (h.y + h.w.y) / 2 - y) < R) snap(h);   // a blast burns through a rope near it
  }
  function snap(h) {   // a gallows rope is cut: the weight drops
    if (!h.joint) return;
    h.joint.remove(); h.joint = null; h.cut = [h.x, h.y];
    sounds.crack(1.5); sounds.whoosh(.7); feel.juice.shake(1);
  }
  function ropeHit(h, x, y, r) {   // does a ball at (x, y) touch the rope from the arm down to the weight?
    const [bx, by] = toWorld(h.w, 0, -h.w.h / 2), dx = bx - h.x, dy = by - h.y, l2 = dx * dx + dy * dy || 1;
    const k = clamp(((x - h.x) * dx + (y - h.y) * dy) / l2, 0, 1);
    return Math.hypot(h.x + dx * k - x, h.y + dy * k - y) < r + 4;
  }

  /* ---------- shooting ---------- */
  const view = (x, y) => [(x - OFF()) / Z, GY + (y - GY) / Z];   // a touch on the screen to a place in the zoomed world
  const on = (x, y) => [x * Z, GY + (y - GY) * Z];     // and back: effects are drawn on the screen, not in the zoom
  function aim() {
    if (!drag) return null;
    let dx = drag.x - drag.cx, dy = drag.y - drag.cy; const l = Math.hypot(dx, dy);
    if (l > K.pull) { dx *= K.pull / l; dy *= K.pull / l; }
    return { dx, dy, l: Math.min(l, K.pull) };
  }
  const loaded = () => !flying && !clearing && queue.length > 0 && !over;
  function fire(a) {
    const kind = queue.shift(), S = SHOT[kind], x = SX - a.dx, y = SY - a.dy, p = K.power * S.power;
    flying = phys.circle(x, y, S.r, { density: K.heavy * S.density, bounce: S.bounce, friction: S.friction, bullet: true, vx: a.dx * p, vy: a.dy * p, spin: a.dx * .1, tag: 'stone' });
    flying.shot = kind; flying.age = 0; flying.rest = 0; flying.used = !S.trick; flying.fuse = -1; trail = [];
    sounds.swoosh(1.1); sounds.pluck(.6); feel.juice.shake(1.5);
  }
  function trick() {   // a tap while a shot flies: its own trick, once
    const f = flying; if (!f || f.used) return;
    f.used = true; const S = SHOT[f.shot], x = f.x, y = f.y;
    if (S.trick === 'slam') {   // stops going forward and plunges straight down
      f.vx *= .15; f.vy = Math.max(f.vy, 0) + K.slam; f.slammed = true; f.spin = 0;
      sounds.whoosh(.6); feel.juice.burst(...on(x, y), { n: 8, speed: 60, life: .35, size: 3, color: ['#ffffffc0', '#d9d4ccb0'] });
    } else if (S.trick === 'hop') {   // bounces off thin air
      f.vy = -K.hop; f.vx *= 1.05; f.hit = false;
      sounds.boing(1.2); feel.juice.burst(...on(x, y + S.r), { n: 7, speed: 80, life: .3, size: 2.2, shape: 'spark', color: ['#ff6b5e', '#ffffff'] });
    } else if (S.trick === 'pop') {   // bursts where it is
      f.boom = true;
    } else if (S.trick === 'gust') {   // a cone of wind the way it is flying: pushes light things most
      const sp = Math.hypot(f.vx, f.vy) || 1, ux = f.vx / sp, uy = f.vy / sp, R = K.gustR;
      for (const t of phys.inBox(x - R, y - R, R * 2, R * 2)) {
        if (t.fixed || t === f || t.dead) continue;
        const dx = t.x - x, dy = t.y - y, d = Math.hypot(dx, dy) || 1, ahead = (dx * ux + dy * uy) / d;
        if (d > R || ahead < .35) continue;
        const k = K.gust * (1 - d / R) * (.4 + .6 * ahead) * clamp(.8 / (t.mass + .2), .2, 2);
        t.push(ux * k, uy * k - k * .15); if (t.wob != null) t.wob = 1;
      }
      f.vx *= .3; f.vy *= .3;
      puffs.push({ x, y, ux, uy, t: 0 });
      sounds.gust(1); feel.juice.shake(1);
    }
  }
  function burstShot(f) {   // the popper goes off
    const x = f.x, y = f.y;
    if (flying === f) flying = null;
    phys.remove(f); settle = 0;
    explode(x, y, K.blastR * .8, K.blast * .9);
  }
  function retire() {
    if (!flying) return;
    flying.fade = .5; spent.push(flying); flying = null; settle = 0;
  }

  /* ---------- the pictures made once ---------- */
  const sky = sticker(W, GY, g => {
    const s = g.createLinearGradient(0, 0, 0, GY); s.addColorStop(0, '#5fb6ea'); s.addColorStop(.6, '#a8dcf3'); s.addColorStop(1, '#ffe8c2');
    g.fillStyle = s; g.fillRect(0, 0, W, GY);
    const hills = (base, amp, f, ph, col, top) => {
      g.beginPath(); g.moveTo(0, GY);
      for (let x = 0; x <= W; x += 6) g.lineTo(x, base - amp * (.6 * Math.sin(x * f + ph) + .4 * Math.sin(x * f * 2.3 + ph * 1.7)));
      g.lineTo(W, GY); g.closePath();
      const hg = g.createLinearGradient(0, base - amp, 0, GY); hg.addColorStop(0, top); hg.addColorStop(1, col); g.fillStyle = hg; g.fill();
    };
    hills(430, 50, .011, 1, '#b9d6e2', '#9ec3d6');
    hills(476, 34, .017, 4, '#8fbf92', '#a7d2a3');
    g.fillStyle = '#6fa874';   // little round trees on the near hills
    for (let i = 0; i < 9; i++) {
      const x = 14 + i * 41 + Math.sin(i * 7.1) * 12, y = 486 - 22 * (.6 * Math.sin(x * .017 + 4) + .4 * Math.sin(x * .039 + 6.8)) + 6, r = 8 + (i * 5 % 4) * 2;
      g.fillStyle = '#5b4632'; g.fillRect(x - 1.5, y, 3, 10);
      g.fillStyle = '#6fa874'; g.beginPath(); g.arc(x, y - r * .4, r, 0, 7); g.fill();
      g.fillStyle = '#8cc48a'; g.beginPath(); g.arc(x - r * .3, y - r * .7, r * .5, 0, 7); g.fill();
    }
    hills(522, 18, .023, 2, '#79b45e', '#8cc46c');
  });
  const sunGlow = sticker(240, 240, g => {   // its own picture, so a wide screen's sky (mirrored copies) has one sun, glow uncut
    const sun = g.createRadialGradient(120, 120, 4, 120, 120, 120); sun.addColorStop(0, '#fffbe8'); sun.addColorStop(.18, '#fff1b8'); sun.addColorStop(.4, '#ffe9a855'); sun.addColorStop(1, '#ffe9a800');
    g.fillStyle = sun; g.fillRect(0, 0, 240, 240);
  });
  const ground = sticker(GW, GH, g => {
    const top = 30, deep = GH - top;   // the sticker starts 30 units above the ground, for the mound and the grass
    g.fillStyle = dirt.at(0, 0); g.fillRect(0, top, GW, deep);
    const shadeDown = g.createLinearGradient(0, top, 0, top + 100); shadeDown.addColorStop(0, '#00000000'); shadeDown.addColorStop(1, '#00000060');
    g.fillStyle = shadeDown; g.fillRect(0, top, GW, deep);
    g.fillStyle = '#6e4a2e'; for (let i = 0; i < 34; i++) { const x = (i * 53.7) % GW, y = top + 18 + (i * 37) % (deep - 26); g.beginPath(); g.ellipse(x, y, 3 + i % 3, 2 + i % 2, 0, 0, 7); g.fill(); }
    // the mound the slingshot stands on
    g.beginPath(); g.moveTo(-10, top + 2);
    for (let x = -10; x <= 150; x += 4) g.lineTo(x, mound(x) - GY + top + 2);
    g.lineTo(150, top + 12); g.lineTo(-10, top + 12); g.closePath();
    g.fillStyle = dirt.at(0, 0); g.fill();
    // grass: a band along the top, then blades
    const grassTop = x => mound(x) - GY + top + Math.sin(x * .3) * .8;
    g.beginPath(); g.moveTo(0, grassTop(0));
    for (let x = 0; x <= GW; x += 3) g.lineTo(x, grassTop(x));
    for (let x = GW; x >= 0; x -= 3) g.lineTo(x, grassTop(x) + 8 + Math.sin(x * .7) * 1.5);
    g.closePath(); const gg = g.createLinearGradient(0, 0, 0, top + 10); gg.addColorStop(0, '#8fd45a'); gg.addColorStop(1, '#4f9a33'); g.fillStyle = gg; g.fill();
    g.strokeStyle = '#6cbf45'; g.lineWidth = 1.4; g.lineCap = 'round';
    for (let x = 1; x < GW; x += 3.3) { const y = grassTop(x) + 1, l = 3 + (Math.sin(x * 12.9) * .5 + .5) * 5; g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.sin(x * 3.1) * 1.6, y - l); g.stroke(); }
    g.fillStyle = '#ffe36e'; for (let i = 0; i < 9; i++) { const x = 20 + i * 51 + Math.sin(i * 3) * 9; g.beginPath(); g.arc(x, grassTop(x) - 3, 1.6, 0, 7); g.fill(); }
  });
  const cloud = sticker(90, 40, g => {
    g.fillStyle = '#ffffff';
    for (const [x, y, r] of [[22, 26, 13], [40, 18, 17], [60, 22, 14], [74, 28, 10], [44, 30, 12]]) { g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); }
    g.fillStyle = '#dcecf6'; g.fillRect(10, 32, 72, 6);
  }, { shadow: '#5a8ab033', shadowBlur: 4, shadowY: 2 });

  /* ---------- drawing ---------- */
  function edge(c, w, h, cut, seed) {   // a block's outline; a snapped end is jagged
    const l = -w / 2, r = w / 2, t = -h / 2, b = h / 2, n = 4;
    c.beginPath(); c.moveTo(l + 1.5, t);
    c.lineTo(r - 1.5, t);
    if (cut & 2) for (let i = 1; i < n; i++) c.lineTo(r - ((i + seed) % 2 ? 3.5 : .5), t + h * i / n); else c.quadraticCurveTo(r, t, r, t + 1.5), c.lineTo(r, b - 1.5), c.quadraticCurveTo(r, b, r - 1.5, b);
    c.lineTo(l + 1.5, b);
    if (cut & 1) for (let i = n - 1; i > 0; i--) c.lineTo(l + ((i + seed) % 2 ? 3.5 : .5), t + h * i / n); else c.quadraticCurveTo(l, b, l, b - 1.5), c.lineTo(l, t + 1.5), c.quadraticCurveTo(l, t, l + 1.5, t);
    c.closePath();
  }
  function cracks(c, t, w, h) {   // grows as it is hurt
    const k = t.hp / t.max; if (k > .72) return;
    let s = t.seed * 9301 + 49297; const r = () => (s = (s * 9301 + 49297) % 233280) / 233280;
    const lines = k > .45 ? 1 : 3;
    c.lineWidth = 1; c.strokeStyle = t.mat === 'glass' ? '#ffffffd0' : '#2b1a0c90';
    for (let i = 0; i < lines; i++) {
      let x = (r() - .5) * w * .7, y = r() < .5 ? -h / 2 : h / 2; const dir = y < 0 ? 1 : -1;
      c.beginPath(); c.moveTo(x, y);
      for (let j = 0; j < 3; j++) { x += (r() - .5) * h * .8; y += dir * h * (.2 + r() * .25); c.lineTo(x, y); }
      c.stroke();
    }
  }
  const lits = new Map();   // the light-to-dark wash across a block, one for each thickness (made once, not every frame)
  function lit(c, h) {
    let g = lits.get(h);
    if (!g) { g = c.createLinearGradient(0, -h / 2, 0, h / 2); g.addColorStop(0, '#ffffff38'); g.addColorStop(.4, '#ffffff00'); g.addColorStop(1, '#00000038'); lits.set(h, g); }
    return g;
  }
  const bodies = {};   // a blob's shaded body as a picture, one for each kind
  function blobBody(kind) {
    return bodies[kind] ||= sticker(BLOB[kind].r * 2 + 4, BLOB[kind].r * 2 + 4, g => {
      const r = BLOB[kind].r, [hi, mid, lo, line] = BLOB[kind].body, x = r + 2, y = r + 2, b = g.createRadialGradient(x - r * .35, y - r * .45, r * .1, x, y, r * 1.1);
      b.addColorStop(0, hi); b.addColorStop(.55, mid); b.addColorStop(1, lo);
      g.fillStyle = b; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); g.lineWidth = 1.3; g.strokeStyle = line; g.stroke();
      g.fillStyle = shade(mid, -.2); for (let i = 0; i < 3; i++) { const a = 1 + i * 2.1; g.beginPath(); g.arc(x + Math.cos(a) * r * .55, y + Math.sin(a) * r * .3 + r * .35, r * .09, 0, 7); g.fill(); }
    });
  }
  const shellCap = sticker(36, 22, g => {   // a shellback's lumpy stone shell, worn like a dome
    g.beginPath(); g.moveTo(1, 20);
    for (let i = 0; i <= 10; i++) { const a = Math.PI + i / 10 * Math.PI, rr = 17 + ((i * 7) % 3 - 1) * 1.2; g.lineTo(18 + Math.cos(a) * rr, 20 + Math.sin(a) * rr * 1.05); }
    g.closePath(); g.fillStyle = rock.at(0, 0); g.fill();
    const lg = g.createLinearGradient(0, 2, 0, 22); lg.addColorStop(0, '#ffffff40'); lg.addColorStop(1, '#00000040'); g.fillStyle = lg; g.fill();
    g.lineWidth = 1.4; g.strokeStyle = '#3e3832'; g.stroke();
    g.strokeStyle = '#3e383280'; g.lineWidth = 1; g.beginPath(); g.moveTo(9, 18); g.lineTo(13, 9); g.lineTo(19, 6); g.moveTo(24, 19); g.lineTo(26, 11); g.stroke();
  });
  const plinths = {};
  function plinth(w, h) { return plinths[w + 'x' + h] ||= sticker(w, h, g => slab(g, 0, 0, w, h, rock, { r: 5, shadow: false })); }
  function drawPart(c, t) {
    const w = t.w, h = t.h, wob = t.wob > 0 ? Math.sin(T * 50) * t.wob * .03 : 0;
    c.save(); c.translate(t.sx, t.sy); c.rotate(t.sangle + wob);
    if (t.mat === 'boulder') {   // a round stone that rolls
      boulderPic.draw(c, 0, 0); c.restore(); return;
    }
    if (t.mat === 'iron') {   // the gallows' weight: a squat iron block with a ring on top
      c.beginPath(); c.moveTo(-w / 2 + 3, -h / 2); c.lineTo(w / 2 - 3, -h / 2); c.lineTo(w / 2, h / 2); c.lineTo(-w / 2, h / 2); c.closePath();
      const g = c.createLinearGradient(-w / 2, 0, w / 2, 0); g.addColorStop(0, '#3a3f48'); g.addColorStop(.35, '#7c8591'); g.addColorStop(1, '#2a2e35');
      c.fillStyle = g; c.fill(); c.lineWidth = 1.4; c.strokeStyle = '#16191e'; c.stroke();
      c.fillStyle = '#ffffff30'; c.fillRect(-w / 2 + 4, -h / 2 + 2, w - 8, 2);
      c.strokeStyle = '#2a2e35'; c.lineWidth = 2.4; c.beginPath(); c.arc(0, -h / 2 - 3, 3.5, Math.PI, 0); c.stroke();
      c.restore(); return;
    }
    if (t.kind === 'poly') {   // a roof
      c.beginPath(); for (const [px, py] of t.points) c.lineTo(px, py); c.closePath();
      c.fillStyle = (t.mat === 'stone' ? stone : wood).at(-40 + t.seed % 50, -20); c.fill();
      c.fillStyle = '#ffffff22'; c.fill(); c.lineWidth = 1.6; c.strokeStyle = t.mat === 'stone' ? '#4b4e57' : '#5a3418'; c.stroke();
      c.strokeStyle = '#ffffff55'; c.lineWidth = 1; c.beginPath(); const [a, , p] = t.points; c.moveTo(a[0] + 4, a[1] - 2); c.lineTo(p[0], p[1] + 4); c.stroke();
      c.restore(); return;
    }
    if (t.mat === 'keg') {
      edge(c, w, h, 0, 0);
      const g = c.createLinearGradient(0, -h / 2, 0, h / 2); g.addColorStop(0, '#8a2d1f'); g.addColorStop(.45, '#d8573c'); g.addColorStop(1, '#6e2116');
      c.fillStyle = g; c.fill(); c.lineWidth = 1.4; c.strokeStyle = '#3d140c'; c.stroke();
      c.fillStyle = '#4a4f5a'; for (const x of [-w * .32, w * .32]) c.fillRect(x - 1.5, -h / 2, 3, h);
      c.rotate(-Math.PI / 2); c.fillStyle = '#ffd23f'; c.beginPath();   // a little flash sign, upright
      for (let i = 0; i < 10; i++) { const a = i / 10 * Math.PI * 2, r = i % 2 ? 2.4 : 5.5; c.lineTo(Math.cos(a) * r, Math.sin(a) * r); }
      c.fill(); c.restore(); return;
    }
    edge(c, w, h, t.cut, t.seed);
    if (t.mat === 'glass') {
      c.fillStyle = '#bfe9fba8'; c.fill();
      c.save(); c.clip(); c.strokeStyle = '#ffffffa0'; c.lineWidth = 3;
      c.beginPath(); c.moveTo(-w / 2 + w * .2, h / 2); c.lineTo(-w / 2 + w * .2 + h, -h / 2); c.moveTo(-w / 2 + w * .32, h / 2); c.lineTo(-w / 2 + w * .32 + h * .7, -h / 2); c.stroke(); c.restore();
      c.lineWidth = 1.6; c.strokeStyle = '#3f8fbf'; c.stroke();
    } else {
      c.fillStyle = (t.mat === 'stone' ? stone : wood).at(-w / 2 + (t.seed % 61), -h / 2 + (t.seed % 37)); c.fill();
      c.fillStyle = lit(c, h); c.fill();
      c.lineWidth = 1.5; c.strokeStyle = t.mat === 'stone' ? '#4b4e57' : '#5a3418'; c.stroke();
      if (t.mat === 'wood' && t.cut) { c.strokeStyle = '#f4d29a'; c.lineWidth = 1.2; c.beginPath(); for (const end of [1, 2]) if (t.cut & end) { const x = end === 2 ? w / 2 - 2 : -w / 2 + 2; c.moveTo(x, -h / 2 + 1); c.lineTo(x, h / 2 - 1); } c.stroke(); }
      if (t.mat === 'wood' && w > 30) { c.fillStyle = '#3d2410'; c.beginPath(); c.arc(-w / 2 + 5, 0, 1.2, 0, 7); c.arc(w / 2 - 5, 0, 1.2, 0, 7); c.fill(); }   // nails
    }
    cracks(c, t, w, h);
    c.restore();
  }
  function drawBit(c, t) {
    c.save(); c.globalAlpha = clamp(t.life / .5, 0, 1);
    phys.path(c, t);
    c.fillStyle = t.mat === 'glass' ? '#cdeefcb0' : t.mat === 'stone' ? '#9a9da5' : '#c08a4e'; c.fill();
    c.lineWidth = 1; c.strokeStyle = t.mat === 'glass' ? '#6fb6dc' : t.mat === 'stone' ? '#4b4e57' : '#5a3418'; c.stroke();
    c.restore();
  }
  function drawBlob(c, t) {
    const r = t.r, x0 = t.sx, y0 = t.sy, squash = 1 + Math.min(.32, t.press * .07);   // flattened by what lies on it
    const q = (1 + Math.sin(T * 26 + t.seed) * .14 * t.wob + Math.sin(T * 2.2 + t.seed) * .02) * squash;
    const rx = r * q, ry = r / q, hurtK = t.hp < t.max, x = x0, y = y0 + (r - ry) * .5;
    if (t.tether) { c.strokeStyle = '#f3ead8'; c.lineWidth = 1; c.beginPath(); c.moveTo(t.tie[0], t.tie[1]); c.lineTo(x0, y0 + r); c.stroke(); c.fillStyle = '#6a4a2c'; c.fillRect(t.tie[0] - 2, t.tie[1] - 6, 4, 7); }
    if (t.balloon && !t.balloon.dead) { const b = t.balloon; c.strokeStyle = '#f3ead8'; c.lineWidth = 1; c.beginPath(); c.moveTo(x0, y0 - r); c.quadraticCurveTo(x0 + 3, (y0 - r + b.sy + b.r) / 2, b.sx, b.sy + b.r); c.stroke(); }
    c.fillStyle = '#00000026'; c.beginPath(); c.ellipse(x0, y0 + r * .92, rx * .8, 2.5, 0, 0, 7); c.fill();
    c.save(); c.translate(x, y); c.scale(q, 1 / q); blobBody(t.mat).draw(c, 0, 0); c.restore();
    if (t.mat === 'shell') shellCap.draw(c, x, y - ry * .38, { scale: rx / 15 * .98 });
    if (t.press > 1.2) { c.fillStyle = '#bfe6ff'; c.beginPath(); const sx = x - rx * .8, sy = y - ry * .2 + Math.sin(T * 9) * 1.2; c.moveTo(sx, sy - 3.5); c.quadraticCurveTo(sx + 2.4, sy, sx, sy + 2); c.quadraticCurveTo(sx - 2.4, sy, sx, sy - 3.5); c.fill(); }   // a bead of sweat
    // eyes follow the stone (or the slingshot)
    const tx = flying ? flying.sx : look.x, ty = flying ? flying.sy : look.y, la = Math.atan2(ty - y, tx - x);
    const blink = ((T + t.seed * .37) % 3.6) < .1, er = r * .27, ey = y - r * .16;
    for (const s of [-1, 1]) {
      const ex = x + s * r * .36;
      if (blink) { c.strokeStyle = '#1d2a14'; c.lineWidth = 1.6; c.beginPath(); c.moveTo(ex - er, ey); c.lineTo(ex + er, ey); c.stroke(); continue; }
      c.fillStyle = '#ffffff'; c.beginPath(); c.ellipse(ex, ey, er, er * (hurtK ? .7 : 1), 0, 0, 7); c.fill();
      c.fillStyle = '#18200f'; c.beginPath(); c.arc(ex + Math.cos(la) * er * .45, ey + Math.sin(la) * er * .4, er * .48, 0, 7); c.fill();
    }
    c.strokeStyle = '#1d2a14'; c.lineWidth = r * .14; c.lineCap = 'round';   // grumpy brows and a frown
    c.beginPath(); c.moveTo(x - r * .66, ey - er * 1.5); c.lineTo(x - r * .12, ey - er * .8); c.moveTo(x + r * .66, ey - er * 1.5); c.lineTo(x + r * .12, ey - er * .8); c.stroke();
    c.lineWidth = r * .1; c.beginPath();
    if (hurtK) { c.moveTo(x - r * .3, y + r * .45); for (let i = 1; i <= 4; i++) c.lineTo(x - r * .3 + i * r * .15, y + r * .45 + (i % 2 ? -1.5 : 1.5)); }
    else c.arc(x, y + r * .62, r * .26, Math.PI * 1.15, Math.PI * 1.85);
    c.stroke(); c.lineCap = 'butt';
    if (hurtK) { c.fillStyle = '#f2e3c0'; c.save(); c.translate(x + r * .5, y - r * .62); c.rotate(.6); c.fillRect(-r * .3, -r * .09, r * .6, r * .18); c.restore(); }
    if (t.mat === 'floater') {   // little flapping arms, holding on
      c.strokeStyle = BLOB.floater.body[3]; c.lineWidth = 2.2; c.lineCap = 'round'; const fl = Math.sin(T * 12 + t.seed) * 2;
      c.beginPath(); c.moveTo(x - rx * .9, y); c.lineTo(x - rx * 1.25, y - 5 + fl); c.moveTo(x + rx * .9, y); c.lineTo(x + rx * 1.25, y - 5 - fl); c.stroke(); c.lineCap = 'butt';
    }
    if (t.mat === 'chief') {   // a battered metal helmet
      const hg = c.createLinearGradient(x - r, y - r, x + r, y); hg.addColorStop(0, '#e6ebf2'); hg.addColorStop(.5, '#9aa4b0'); hg.addColorStop(1, '#5d6670');
      c.fillStyle = hg; c.beginPath(); c.ellipse(x, y - ry * .5, rx * 1.02, ry * .62, 0, Math.PI, 0); c.closePath(); c.fill();
      c.lineWidth = 1.2; c.strokeStyle = '#3b4148'; c.stroke();
      c.fillStyle = '#3b4148'; c.fillRect(x - rx, y - ry * .52, rx * 2, 2.4);
      c.fillStyle = '#ffd23f'; c.beginPath(); c.moveTo(x, y - ry * 1.32); c.lineTo(x - 3, y - ry * 1.08); c.lineTo(x + 3, y - ry * 1.08); c.fill();
      if (t.hp < t.max * .6) { c.strokeStyle = '#3b4148'; c.lineWidth = 1; c.beginPath(); c.moveTo(x - r * .4, y - ry * .95); c.lineTo(x - r * .2, y - ry * .7); c.lineTo(x - r * .35, y - ry * .55); c.stroke(); }
    }
  }
  const pebble = sticker(20, 20, g => {   // the stone: a shaded ball with a few dark flecks that turn with it
    ball(g, 10, 10, 9, '#8e919b', { gloss: .5 });
    g.fillStyle = '#6a6d77'; for (let i = 0; i < 3; i++) { const k = i * 2.1; g.beginPath(); g.arc(10 + Math.cos(k) * 4.5, 10 + Math.sin(k) * 4.5, 1.4, 0, 7); g.fill(); }
  });
  const shotPics = {
    pebble,
    boulder: sticker(30, 30, g => {   // dark granite with pale flecks and a band of moss
      ball(g, 15, 15, 13, '#625c57', { gloss: .35 });
      g.fillStyle = '#9c958c'; for (let i = 0; i < 6; i++) { const k = i * 1.7; g.beginPath(); g.arc(15 + Math.cos(k) * (4 + i % 3 * 2.5), 15 + Math.sin(k) * (4 + i % 3 * 2.5), 1.1, 0, 7); g.fill(); }
      g.save(); g.beginPath(); g.arc(15, 15, 13, 0, 7); g.clip(); g.fillStyle = '#5f8f3ab0'; g.beginPath(); g.ellipse(15, 26, 15, 6, 0, 0, 7); g.fill(); g.restore();
    }),
    bouncer: sticker(20, 20, g => {   // red rubber with a white stripe round it
      ball(g, 10, 10, 9, '#e2483d', { gloss: .7 });
      g.save(); g.beginPath(); g.arc(10, 10, 9, 0, 7); g.clip(); g.strokeStyle = '#fff4ec'; g.lineWidth = 3; g.beginPath(); g.ellipse(10, 10, 4, 10, .5, 0, 7); g.stroke(); g.restore();
    }),
    popper: sticker(24, 24, g => {   // a navy shell with a red band and a stubby fuse
      ball(g, 12, 13, 10, '#33395a', { gloss: .6 });
      g.fillStyle = '#d8423a'; g.save(); g.beginPath(); g.arc(12, 13, 10, 0, 7); g.clip(); g.fillRect(0, 12, 24, 4); g.restore();
      g.fillStyle = '#8a8f9e'; g.fillRect(10, 1, 4, 4);
    }),
    puff: sticker(26, 26, g => {   // a fluffy seed ball: tufts round a soft middle
      g.strokeStyle = '#f4f0e4'; g.lineWidth = 1.2;
      for (let i = 0; i < 18; i++) { const a = i / 18 * Math.PI * 2; g.beginPath(); g.moveTo(13 + Math.cos(a) * 5, 13 + Math.sin(a) * 5); g.lineTo(13 + Math.cos(a) * 11.5, 13 + Math.sin(a) * 11.5); g.stroke(); g.fillStyle = '#ffffff'; g.beginPath(); g.arc(13 + Math.cos(a) * 11.5, 13 + Math.sin(a) * 11.5, 1.6, 0, 7); g.fill(); }
      ball(g, 13, 13, 6, '#9fd8c8', { gloss: .5 });
    }),
  };
  const boulderPic = sticker(34, 34, g => {   // a fort's boulder (the same stone as the plinths)
    g.fillStyle = rock.at(0, 0); g.beginPath(); g.arc(17, 17, 15, 0, 7); g.fill();
    const rg = g.createRadialGradient(12, 11, 2, 17, 17, 16); rg.addColorStop(0, '#ffffff40'); rg.addColorStop(.6, '#ffffff00'); rg.addColorStop(1, '#00000060');
    g.fillStyle = rg; g.fill(); g.lineWidth = 1.4; g.strokeStyle = '#3e3832'; g.stroke();
    g.strokeStyle = '#3e383280'; g.lineWidth = 1; g.beginPath(); g.moveTo(9, 22); g.lineTo(14, 17); g.lineTo(13, 11); g.moveTo(21, 26); g.lineTo(24, 20); g.stroke();
  });
  function drawShot(c, kind, x, y, a, alpha = 1, f = null) {
    shotPics[kind].draw(c, x, y - (kind === 'popper' ? 1 : 0), { angle: a, alpha });
    if (kind === 'popper' && (f ? f.fuse >= 0 || !f.used : true)) {   // its fuse sparks (faster once it is lit)
      const fast = f && f.fuse >= 0, k = Math.sin(T * (fast ? 40 : 14)) * .5 + .5, co = Math.cos(a), si = Math.sin(a), tx = x + 11 * si, ty = y - 11 * co;
      c.fillStyle = fast ? '#fff3a0' : '#ffb03a'; c.globalAlpha = alpha; c.beginPath(); c.arc(tx, ty, 1.6 + k * (fast ? 2.4 : 1.2), 0, 7); c.fill(); c.globalAlpha = 1;
    }
  }
  function drawStone(c, x, y, a, alpha = 1) { pebble.draw(c, x, y, { angle: a, alpha }); }
  function drawBalloon(c, b) {
    const x = b.sx, y = b.sy, r = b.r, g = c.createRadialGradient(x - r * .4, y - r * .45, 1, x, y, r * 1.1);
    g.addColorStop(0, '#ffd1d6'); g.addColorStop(.5, '#ff5f6d'); g.addColorStop(1, '#b8283a');
    c.fillStyle = g; c.beginPath(); c.ellipse(x, y, r * .92, r * 1.08, 0, 0, 7); c.fill(); c.lineWidth = 1; c.strokeStyle = '#8c1f2d'; c.stroke();
    c.fillStyle = '#b8283a'; c.beginPath(); c.moveTo(x, y + r * 1.02); c.lineTo(x - 2.5, y + r * 1.25); c.lineTo(x + 2.5, y + r * 1.25); c.fill();
    c.fillStyle = '#ffffffa0'; c.beginPath(); c.ellipse(x - r * .35, y - r * .45, r * .22, r * .32, -.5, 0, 7); c.fill();
    if (!b.owner) { /* an empty balloon drifting off */ }
  }
  function drawGallows(c, t) {   // dark timber, a beam across the top
    c.save(); c.translate(t.x, t.y);
    c.fillStyle = '#00000030'; c.fillRect(-t.w / 2 + 2, -t.h / 2 + 2, t.w, t.h);
    c.fillStyle = wood.at(t.x % 50, 0); c.fillRect(-t.w / 2, -t.h / 2, t.w, t.h);
    c.fillStyle = '#3a220e70'; c.fillRect(-t.w / 2, -t.h / 2, t.w, t.h);
    c.lineWidth = 1.4; c.strokeStyle = '#3a220e'; c.strokeRect(-t.w / 2, -t.h / 2, t.w, t.h);
    c.restore();
  }
  function drawSling(c, front, px, py, pull) {
    const base = GY - 22, tipL = [SX - 13, SY - 6], tipR = [SX + 12, SY - 7];
    const band = (tip) => { c.strokeStyle = '#6a2a1c'; c.lineWidth = 4.5 - pull * 2; c.lineCap = 'round'; c.beginPath(); c.moveTo(tip[0], tip[1]); c.lineTo(px, py); c.stroke(); c.lineCap = 'butt'; };
    const prong = (tip, light) => {
      c.strokeStyle = '#4a2a12'; c.lineWidth = 8; c.lineCap = 'round'; c.beginPath(); c.moveTo(SX, SY + 26); c.quadraticCurveTo(tip[0], SY + 18, tip[0], tip[1]); c.stroke();
      c.strokeStyle = light; c.lineWidth = 5; c.stroke(); c.lineCap = 'butt';
    };
    if (!front) {
      c.strokeStyle = '#4a2a12'; c.lineWidth = 10; c.lineCap = 'round'; c.beginPath(); c.moveTo(SX, base); c.lineTo(SX, SY + 24); c.stroke();
      c.strokeStyle = '#9a6234'; c.lineWidth = 6; c.stroke(); c.lineCap = 'butt';
      prong(tipL, '#8a5428'); band(tipL);
    } else {
      band(tipR); prong(tipR, '#a86c3a');
      c.fillStyle = '#5a3418'; c.fillRect(SX - 6, SY + 20, 12, 5);   // the leather wrap
    }
  }

  return {
    reset() {
      phys?.free?.();
      phys = new Physics({ gravity: K.gravity, scale: 30 });
      phys.onHit((a, b, speed, x, y) => {
        if (flying && (a === flying || b === flying)) { flying.hit = true; if (flying.shot === 'popper' && flying.fuse < 0) flying.fuse = 0; }   // the trail stops at the first thing it meets; a popper's fuse is lit
        knock(a, b, speed, x, y); knock(b, a, speed, x, y);
      });
      level = 1; score = 0; T = 0; drag = null; msg = null; over = false; budget = 3; look = { x: SX, y: SY }; seen = new Set(['pebble']); puffs = [];
      feel.clear(); ready.reset(); build();
    },
    update(dt) {
      T += dt;
      feel.update(dt); if (feel.frozen) return;
      for (const t of phys.things) if (t.wob > 0) t.wob = Math.max(0, t.wob - dt * 3);
      if (!ready.update(dt)) return;
      budget = 3; grace -= dt;
      phys.step(dt);
      crush(dt);
      for (const h of hangers) if (h.joint) for (const f of [flying, ...spent]) if (f && !f.dead && f.speed > 60 && ropeHit(h, f.x, f.y, f.r)) { snap(h); break; }
      if (flying && (flying.boom || (flying.fuse >= 0 && (flying.fuse += dt) > .9))) burstShot(flying);
      for (let guard = 0; breaking.length && guard < 6; guard++) for (const [t, x, y] of breaking.splice(0)) smash(t, x, y);
      for (const b of phys.things) if (b.tag === 'balloon' && !b.dead) b.force(Math.sin(T * 1.3 + b.seed) * 40, 0);   // a breeze sways the balloons
      for (let i = puffs.length - 1; i >= 0; i--) if ((puffs[i].t += dt) > .6) puffs.splice(i, 1);
      for (let i = phys.things.length - 1; i >= 0; i--) {   // (backwards: things leave the list as we go)
        const t = phys.things[i]; if (!t) continue;
        if (t.fixed) continue;
        if (t.safe > 0) t.safe -= dt;
        if (t.life != null && (t.life -= dt) <= 0) { phys.remove(t); continue; }
        if (t.y > H + 40 || t.x > VW + 60 + OFF() / Z || t.x < -80 - OFF() / Z || t.y < -300) {   // fell (or floated) off the world
          if (isBlob(t) && !t.gone) { t.gone = true; pop(t, clamp(t.x, 20, W - 20), H - 30); }
          if (t === flying) flying = null;
          phys.remove(t);
        }
      }
      for (let i = spent.length - 1; i >= 0; i--) if ((spent[i].fade -= dt) <= 0) { phys.remove(spent[i]); spent.splice(i, 1); }
      if (flying) {
        flying.age += dt;
        if (!flying.hit && trail.length < 80 && (flying.age * 25 | 0) >= trail.length) trail.push([flying.x, flying.y]);
        flying.rest = flying.speed < 25 ? flying.rest + dt : 0;
        if ((flying.rest > .5 && flying.fuse < 0) || flying.age > 7) { if (flying.shot === 'popper' && !flying.boom) burstShot(flying); else retire(); }
      } else settle += dt;
      if (msg) msg.t += dt;
      const left = grumps();
      if (!clearing && !left && grace <= 0) {
        clearing = { t: 0, given: 0, stones: queue.length };
        sounds.fanfare(); feel.juice.flash('#ffffff', .25, .2);
        msg = { text: 'Fort cleared!', t: 0 };
      }
      if (clearing) {
        clearing.t += dt;
        if (clearing.given < clearing.stones && clearing.t > .7 + clearing.given * .28) {   // each stone left over is a point
          clearing.given++; score++; api.score(score); queue.pop();
          const x = 24 + queue.length * 15;
          sounds.coin(1 + clearing.given * .08); feel.juice.pop(...on(x, GY - 20), '+1', { color: '#ffe066', size: 18, font: 'Rubik, sans-serif' });
        }
        if (clearing.t > 1.1 + clearing.stones * .28 + .6) {
          level++; if (level > best) { best = level; api.save({ best }); }
          build();
          const fresh = queue.find(k => !seen.has(k));
          if (fresh) seen.add(fresh);
          msg = { text: 'Fort ' + level, sub: fresh ? 'New: ' + SHOT[fresh].name + ', ' + SHOT[fresh].how : level === 3 ? 'Pop the balloons to drop the floaters' : level === 4 ? 'Hit the rope to drop the weight' : null, t: 0 };
        }
        return;
      }
      // out of stones with blobs still standing: once the dust settles, it's over
      if (!flying && !queue.length && left && !over) {
        const busy = phys.things.some(t => !t.fixed && t.tag !== 'balloon' && (t.hp != null || t.mat === 'boulder' || t.mat === 'iron') && !t.sleeping && t.speed > 12);
        if ((!busy && settle > .6) || settle > 3.5) { over = true; sounds.sad(); feel.lose(); api.over(); }
      }
    },
    fx(dt) { T += dt; feel.update(dt); },
    draw(c) {
      c.save(); c.translate(OFF(), 0);   // the sky, mirrored copy by copy out to the screen's edges so its hills join up
      for (let k = -Math.ceil(OFF() / W); k <= Math.ceil(OFF() / W); k++) { c.save(); c.translate(k * W + (k % 2 ? W : 0), 0); if (k % 2) c.scale(-1, 1); sky.draw(c, 0, 0, { anchor: [0, 0] }); c.restore(); }
      sunGlow.draw(c, 166, -2, { anchor: [0, 0] });
      c.restore();
      for (let i = 0; i < 4 + Math.ceil((SW - W) / 113); i++) { const x = ((i * 113 + T * (5 + i * 2)) % (SW + 140)) - 90, y = 46 + (i * 57) % 150; cloud.draw(c, x, y, { anchor: [0, 0], scale: .7 + (i % 3) * .2 }); }
      feel.begin(c); c.translate(OFF(), 0);   // feel.end undoes both, so its flash covers the screen
      c.save(); c.translate(0, GY); c.scale(Z, Z); c.translate(0, -GY);   // the zoom, about the ground at the left edge
      for (let k = -Math.ceil(OFF() / Z / GW); k * GW < (W + OFF()) / Z; k++) { c.save(); c.translate(k * GW + (k % 2 ? GW : 0), 0); if (k % 2) c.scale(-1, 1); ground.draw(c, 0, GY - 30, { anchor: [0, 0] }); c.restore(); }   // mirrored copies join up
      // soft shadows on the ground under everything near it
      c.fillStyle = '#00000022';
      for (const t of phys.things) {
        if (t.fixed || t.life != null) continue;
        const co = Math.abs(Math.cos(t.sangle)), si = Math.abs(Math.sin(t.sangle));
        const hw = t.r || ((t.w || 40) * co + (t.h || 20) * si) / 2, hh = t.r || ((t.w || 40) * si + (t.h || 20) * co) / 2, gap = GY - (t.sy + hh);
        if (gap < 40 && gap > -6) { const k = 1 - Math.max(0, gap) / 40; c.beginPath(); c.ellipse(t.sx, GY + 1, hw * k + 2, 2.5 * k, 0, 0, 7); c.fill(); }
      }
      for (const t of phys.things) if (t.rock) { c.fillStyle = '#00000030'; c.fillRect(t.x - t.w / 2 + 2, t.y - t.h / 2 + 3, t.w, t.h); plinth(t.w, t.h).draw(c, t.x, t.y); } else if (t.gallows) drawGallows(c, t);
      c.strokeStyle = '#d9c39a'; c.lineWidth = 2;   // the gallows' ropes (a cut one hangs from the beam)
      for (const h of hangers) {
        c.beginPath(); c.moveTo(h.x, h.y);
        if (h.joint) { const [bx, by] = toWorld({ x: h.w.sx, y: h.w.sy, angle: h.w.sangle }, 0, -h.w.h / 2 - 3); c.lineTo(bx, by); } else c.lineTo(h.x + Math.sin(T * 3) * 2, h.y + 16);
        c.stroke();
      }
      const a = aim(), pull = a ? a.l / K.pull : 0, ready2 = loaded();
      const px = ready2 ? SX - (a ? a.dx : 0) : SX, py = ready2 ? SY - (a ? a.dy : 0) : SY + 4;
      drawSling(c, false, px, py, pull);
      for (const t of phys.things) {
        if (t.fixed || t.tag === 'stone' || t.dead) continue;
        if (t.tag === 'balloon') drawBalloon(c, t); else if (t.life != null) drawBit(c, t); else if (isBlob(t)) drawBlob(c, t); else drawPart(c, t);
      }
      c.fillStyle = '#ffffffb0';
      for (let i = 0; i < trail.length; i++) { c.beginPath(); c.arc(trail[i][0], trail[i][1], i % 3 ? 1.6 : 2.6, 0, 7); c.fill(); }
      for (const s of spent) drawShot(c, s.shot, s.sx, s.sy, s.sangle, clamp(s.fade / .5, 0, 1), s);
      if (flying) drawShot(c, flying.shot, flying.sx, flying.sy, flying.sangle, 1, flying);
      if (ready2) drawShot(c, queue[0], px, py, 0);
      for (const p of puffs) {   // the gust: curls of wind rushing the way it blew
        const k = p.t / .6, d = 20 + k * K.gustR * .8;
        c.strokeStyle = `rgba(255,255,255,${(1 - k) * .8})`; c.lineWidth = 2;
        for (let i = -1; i <= 1; i++) {
          const nx = -p.uy, ny = p.ux, cx = p.x + p.ux * d + nx * i * 18 * (1 + k), cy = p.y + p.uy * d + ny * i * 18 * (1 + k);
          c.beginPath(); c.arc(cx, cy, 6 + k * 6, Math.atan2(p.uy, p.ux) - 2.2, Math.atan2(p.uy, p.ux) + 1.2); c.stroke();
        }
      }
      drawSling(c, true, px, py, pull);
      if (ready2 && a && a.l > 6 && K.preview > 0) {   // where it's heading, for the first moment of flight
        const p = K.power * SHOT[queue[0]].power, vx = a.dx * p, vy = a.dy * p;
        for (let i = 1; i <= 9; i++) { const tt = i / 9 * K.preview, x = px + vx * tt, y = py + vy * tt + .5 * K.gravity * tt * tt; c.fillStyle = `rgba(255,255,255,${.9 - i * .08})`; c.beginPath(); c.arc(x, y, 3 - i * .2, 0, 7); c.fill(); }
      }
      // the shots still to come wait on the mound
      for (let i = ready2 ? 1 : 0, j = 0; i < queue.length; i++, j++) { const x = 22 + j * 15, k = queue[i]; drawShot(c, k, x, mound(x) - SHOT[k].r + 2, j); }
      c.restore();
      feel.end(c, SW, H);
      // HUD, clear of the app's score badge
      const sa = api.scoreArea(), hy = sa.y + sa.h / 2;
      c.textBaseline = 'middle'; c.font = '800 17px Rubik, sans-serif'; c.lineWidth = 4; c.strokeStyle = '#1d3b52a0';
      c.textAlign = 'left'; c.strokeText('Fort ' + level, 16, hy); c.fillStyle = '#ffffff'; c.fillText('Fort ' + level, 16, hy);
      const n = grumps(), tx = SW - 16;
      c.textAlign = 'right'; c.strokeText('' + n, tx, hy); c.fillText('' + n, tx, hy);
      const bx = tx - c.measureText('' + n).width - 14;
      c.fillStyle = '#6cc644'; c.beginPath(); c.arc(bx, hy, 8, 0, 7); c.fill(); c.strokeStyle = '#2b5f1d'; c.lineWidth = 1.2; c.stroke();
      c.fillStyle = '#fff'; c.beginPath(); c.arc(bx - 3, hy - 1, 2.2, 0, 7); c.arc(bx + 3, hy - 1, 2.2, 0, 7); c.fill();
      if (best > 1) { c.font = '600 12px Rubik, sans-serif'; c.textAlign = 'left'; c.fillStyle = '#ffffffc0'; c.fillText('Best: fort ' + best, 16, hy + 20); }
      const now = flying && !flying.used ? flying.shot : ready2 ? queue[0] : null;   // what the shot in hand does
      if (now && SHOT[now].trick) {
        const tap = flying && !flying.used;
        c.font = '800 13px Rubik, sans-serif'; c.textAlign = 'left'; c.lineWidth = 3.5; c.strokeStyle = '#3a2412b0';
        const text = tap ? 'Tap! ' + { slam: 'Slam', hop: 'Hop', pop: 'Burst', gust: 'Gust' }[SHOT[now].trick] : SHOT[now].name + ': ' + SHOT[now].how;
        c.globalAlpha = tap ? .7 + .3 * Math.sin(T * 10) : .9; c.strokeText(text, 14, H - 26); c.fillStyle = tap ? '#ffe066' : '#ffffff'; c.fillText(text, 14, H - 26); c.globalAlpha = 1;
      }
      const long = msg?.sub ? 3.2 : 1.8;
      if (msg && msg.t < long) {
        const k = ease.outBack(clamp(msg.t / .35, 0, 1)), fade = clamp((long - msg.t) / .4, 0, 1);
        c.save(); c.globalAlpha = fade; c.translate(SW / 2, 200); c.scale(k, k);
        c.font = '900 34px Rubik, sans-serif'; c.textAlign = 'center'; c.lineWidth = 7; c.strokeStyle = '#7a3b12'; c.strokeText(msg.text, 0, 0);
        c.fillStyle = '#ffd23f'; c.fillText(msg.text, 0, 0);
        if (msg.sub) { c.font = '800 14px Rubik, sans-serif'; c.lineWidth = 4; c.strokeText(msg.sub, 0, 30); c.fillStyle = '#ffffff'; c.fillText(msg.sub, 0, 30); }
        c.restore();
      }
      c.textBaseline = 'alphabetic';
      ready.draw(c, SW, H, { y: 300 });
    },
    resize(w) { SW = w; },
    down(x, y) {
      ready.go(); [x, y] = view(x, y);
      look = { x, y };
      if (flying && !flying.used) { trick(); return; }
      if (!loaded()) return;
      drag = { x, y, cx: x, cy: y };
      sounds.pluck(.8);
    },
    // The finger may leave the game's area (or the screen) while aiming: the app keeps sending its moves and the pull
    // is only ever as long as the band, so the aim holds; a finger still down when the next shot loads starts aiming.
    move(x, y, pressed) {
      if (!pressed) return;
      [x, y] = view(x, y);
      if (drag) { drag.cx = x; drag.cy = y; } else if (loaded() && !ready.waiting) { drag = { x, y, cx: x, cy: y }; sounds.pluck(.8); }
    },
    up() {
      const a = aim(); drag = null;
      if (!a || a.l < 8 || !loaded()) return;
      fire(a);
    },
    key(k, down) {
      if (!down || over) return;
      if (k === ' ') {
        if (flying && !flying.used) trick();
        else if (loaded() && drag?.keyboard) {
          const a = aim();
          if (a && a.l >= 8) { drag = null; fire(a); }
        }
        return;
      }
      if (!loaded() || (drag && !drag.keyboard)) return;
      const dx = k === 'ArrowRight' ? 5 : k === 'ArrowLeft' ? -5 : 0;
      const dy = k === 'ArrowDown' ? 5 : k === 'ArrowUp' ? -5 : 0;
      if (!dx && !dy) return;
      ready.go();
      drag ??= { x: SX, y: SY, cx: SX, cy: SY, keyboard: true };
      drag.cx = clamp(drag.cx - dx, SX - K.pull, SX + K.pull);
      drag.cy = clamp(drag.cy - dy, SY - K.pull, SY + K.pull);
    },
    debug(c) { phys.debugDraw(c); },
  };
}

/** @type {import('../gamescroll.js').GameDef} */
export default {
  id: 'sling-smash', title: 'Sling Smash', tag: 'Casual · Physics', retro: false, w: W, h: H, maxW: 1400,
  tick: 60, music: 'silly', goal: 12,
  hint: 'Pull back and release to knock down the fort, then tap mid-flight to trigger a trick.',
  make,
};

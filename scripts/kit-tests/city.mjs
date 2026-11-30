// Kit test part "city": node scripts/kit-test.mjs city   (every part: npm run kit-test)
import assert from 'node:assert/strict';

// gs.city layout: the same seed gives the same city; buildings stay inside their blocks and never overlap; the roads join up
{
  const { layout, STYLES } = await import('../../src/kit/city.js');
  for (const style of Object.keys(STYLES)) {
    const p = layout({ seed: 42, blocks: [5, 4], style });
    assert.equal(JSON.stringify(p.buildings), JSON.stringify(layout({ seed: 42, blocks: [5, 4], style }).buildings), style + ': same seed, same city');
    assert.equal(p.blocks.length, 20); assert.equal(p.nodes.length, 30); assert.ok(p.buildings.length > 40, style + ': buildings ' + p.buildings.length);
    for (const b of p.buildings) {
      const k = p.blocks[b.block];
      assert.ok(b.x0 >= k.x0 + k.sw - .01 && b.x1 <= k.x1 - k.sw + .01 && b.z0 >= k.z0 + k.sw - .01 && b.z1 <= k.z1 - k.sw + .01, style + ': building inside its block, off the pavement');
      assert.ok(b.h > 2 && b.parts.every(q => q.y1 > q.y0), style + ': building heights');
    }
    for (let i = 0; i < p.buildings.length; i++) for (let j = i + 1; j < p.buildings.length; j++) {
      const A = p.buildings[i], B = p.buildings[j];
      assert.ok(!(A.x0 < B.x1 - .01 && A.x1 > B.x0 + .01 && A.z0 < B.z1 - .01 && A.z1 > B.z0 + .01), style + ': buildings overlap');
    }
    // every junction can reach every other one
    const seen = new Set([0]), todo = [0];
    while (todo.length) for (const id of p.nodes[todo.pop()].out) { const n = p.edges[id].b; if (!seen.has(n)) { seen.add(n); todo.push(n); } }
    assert.equal(seen.size, p.nodes.length, style + ': roads join up');
    assert.ok(p.spots.door.length === p.buildings.length && p.spots.corner.length === 80, style + ': spots');
  }
  assert.notEqual(JSON.stringify(layout({ seed: 1 }).buildings), JSON.stringify(layout({ seed: 2 }).buildings), 'another seed, another city');
  console.log('city: layouts for all styles are repeatable, tidy and joined up');
  // the street dressing (city-dress.js): its own random numbers, cars parked clear of the lanes, the junctions, the doors and each other
  const { dressPlan } = await import('../../src/kit/city-dress.js');
  for (const style of Object.keys(STYLES)) {
    const p = layout({ seed: 42, blocks: [5, 4], style }), before = JSON.stringify(p), kits = [{ length: 4.5, width: 1.8 }, { length: 4.9, width: 1.95 }, { length: 4.1, width: 1.75 }];
    const at = (x, z) => p.buildings.find(b => x >= b.x0 && x <= b.x1 && z >= b.z0 && z <= b.z1) || null;
    const D = dressPlan(p, 42, { kits, buildingAt: at, style });
    assert.equal(JSON.stringify(p), before, style + ': dressing leaves the plan as it was');
    assert.equal(JSON.stringify(D), JSON.stringify(dressPlan(p, 42, { kits, buildingAt: at, style })), style + ': same seed, same dressing');
    assert.ok(D.posts.length === p.blocks.length && D.blades.length === p.blocks.length, style + ': a name sign at every block');
    if (style !== 'suburb') assert.ok(D.parked.length > 10, style + ': cars parked (' + D.parked.length + ')');
    for (const c of D.parked) {
      const ax = Math.abs(Math.sin(c.heading)) > .5, hx = (ax ? c.len : c.wid) / 2, hz = (ax ? c.wid : c.len) / 2;
      assert.ok(!p.buildings.some(b => c.x + hx > b.x0 && c.x - hx < b.x1 && c.z + hz > b.z0 && c.z - hz < b.z1), style + ': a parked car in a building');
      for (const d of p.spots.door) assert.ok(Math.hypot(d.x - c.x, d.z - c.z) >= 5.6 || style === 'suburb', style + ': a car parked across a door');
      if (c.y) continue;   // (on a drive)
      // in the road: clear of the moving lanes (each lane's car is 1.9 wide) and of the junctions
      const e = p.edges.find(e => (e.axis === 'x') === ax && Math.abs((ax ? p.nodes[e.a].z : p.nodes[e.a].x) - (ax ? c.z : c.x)) < e.width / 2);
      assert.ok(e, style + ': a parked car beside no road');
      const off = Math.abs((ax ? c.z - p.nodes[e.a].z : c.x - p.nodes[e.a].x)), outer = (e.lanes - .5) * 3.2 + .2 + .95;
      assert.ok(off - c.wid / 2 > outer + .3 && off + c.wid / 2 < e.width / 2, style + ': a parked car in a lane or on the kerb');
      assert.ok(!p.nodes.some(n => Math.abs(n.x - c.x) < n.hx + 6 && Math.abs(n.z - c.z) < n.hz + 6), style + ': a car parked at a junction');
    }
    for (let i = 0; i < D.parked.length; i++) for (let j = i + 1; j < D.parked.length; j++) assert.ok(Math.hypot(D.parked[i].x - D.parked[j].x, D.parked[i].z - D.parked[j].z) > 4, style + ': parked cars on top of each other');
    if (style === 'oldtown' || style === 'suburb') assert.ok(D.wires.length > 0, style + ': wires');
  }
  console.log('city dressing: its own random numbers, cars parked clear of the lanes, the junctions, the doors and each other ok');
}

// what the street walls wear (city-walls.js): the same for the same seed, flat on the walls that face the street, posters, tags and grime
{
  const { layout, FACADES } = await import('../../src/kit/city.js'), { wallMarks, wallGeometry } = await import('../../src/kit/city-walls.js');
  const WIN = { punched: [.24, .22, .76, .8], curtain: [.04, .22, .96, .96], house: [.3, .25, .7, .75], shed: [.1, .68, .9, .9] };
  for (const style of ['oldtown', 'harbour']) {
    const p = layout({ seed: 5, blocks: [4, 4], style }), inside = (x, z) => p.buildings.some(b => x > b.x0 && x < b.x1 && z > b.z0 && z < b.z1);
    const run = () => { const out = []; for (const b of p.buildings) { const F = FACADES[b.facade]; wallMarks(b, F, WIN[F.kind], .15 + (b.shops ? 4.6 : 0), .15, 5, (x, z) => !inside(x, z), 1, out); } return out; };
    const M = run(), kinds = new Set(M.map(m => m.q.w === 2 && m.q.h === .5 ? 'grime' : m.q.h === .72 ? 'tag' : m.q.w === 2 ? 'piece' : m.q.y >= 3 ? 'streak' : 'poster'));
    assert.equal(JSON.stringify(M), JSON.stringify(run()), style + ': the same seed, the same walls');
    for (const m of M) assert.ok(!inside(m.x + m.nx * .5, m.z + m.nz * .5) && inside(m.x - m.nx * .5, m.z - m.nz * .5), style + ': a mark off a street wall');
    assert.ok(kinds.has('grime') && kinds.has('tag') && kinds.has(style === 'harbour' ? 'piece' : 'poster'), style + ': grime, tags and ' + (style === 'harbour' ? 'pieces' : 'posters') + ' (' + [...kinds] + ')');
    const g = wallGeometry(M); assert.ok(g.index.count === M.length * 6 && g.attributes.color.count === M.length * 4, style + ': one quad a mark');
  }
  console.log('city walls: the same for a seed, only on street walls, posters, tags, pieces and grime ok');
}

// gs.city's traffic off its lanes and its police (city-drive.js, city-police.js), on the plan alone: cars change lanes and
// never sit in each other, a crashed car gets back into the traffic, a car sent across the city gets most of the way with
// the traffic pulling over for its siren and goes back to its lanes when let go; the police come at 3 stars, never ram
// below 3 or block below 4, and a player out of sight long enough gets away, one stopped beside them is caught
{
  const { layout, Traffic, City, Wanted } = await import('../../src/kit/city.js'), { Group } = await import('three');
  const plan = layout({ seed: 7, blocks: 6 });
  const fake = { plan, seed: 7, opts: {}, group: new Group(), view: {}, t: 0, next: [], events: [], night: 0, signal: City.prototype.signal, signalLeft: City.prototype.signalLeft, honk() {},
    event(e) { this.next.push(e); }, collide: () => null, ray: () => null, road: City.prototype.road, route: City.prototype.route, spot: City.prototype.spot, ground: () => 0,
    people: { witness: () => [], report() {}, fromCar() {}, list: [] } };
  const T = new Traffic(fake, 50); fake.cars = T; T.reset({ x: 0, z: 0 });
  let t = 0; const step = (n, focus = { x: 0, z: 0 }) => { for (let i = 0; i < n; i++) { t += 1 / 60; fake.t = t; fake.events = fake.next; fake.next = []; T.update(1 / 60, focus, t); } };
  step(60 * 30);
  assert.ok(T.stats.laneChanges > 0, 'traffic: cars change lanes (' + T.stats.laneChanges + ')');
  let overlap = 0; for (const a of T.list) for (const b of T.list) if (a !== b && a.mode === 'lane' && b.mode === 'lane' && !a.turn && !b.turn && Math.hypot(a.x - b.x, a.z - b.z) < 1.2) overlap++;
  assert.equal(overlap, 0, 'traffic: no two cars in one place');
  const hit = T.list.find(c => c.mode === 'lane' && c.v > 4); T.crash(hit, { x: 7, z: 3 }, { spin: 2 });
  assert.equal(hit.mode, 'loose', 'traffic: a crashed car leaves its lane'); step(60 * 12);
  assert.ok(hit.mode === 'lane' || hit.mode === 'wreck', 'traffic: a crashed car drives on or stays a wreck (' + hit.mode + ')');
  const cop = T.add({ x: plan.bounds.x0 + 10, z: plan.bounds.z0 + 10, police: true, keep: true }), goal = { x: plan.bounds.x1 - 20, z: plan.bounds.z1 - 20 }, far = Math.hypot(cop.x - goal.x, cop.z - goal.z), y0 = T.stats.yields;
  assert.ok(cop && cop.police, 'traffic: a police car of the game\'s own');
  T.chase(cop, goal, { how: 'go', siren: true }); step(60 * 50, cop);
  const left = Math.hypot(cop.x - goal.x, cop.z - goal.z);
  assert.ok(left < far * .4, 'traffic: a chasing car crosses the city along the roads (' + far.toFixed(0) + ' m to ' + left.toFixed(0) + ' m)');
  assert.ok(T.stats.yields > y0, 'traffic: cars pull over for a siren');
  T.release(cop); step(60 * 5); assert.equal(cop.mode, 'lane', 'traffic: a released car is back in its lanes');
  const law = new Wanted(fake, null, { officers: false }), s0 = fake.spot('street', { near: { x: 0, z: 0 } }), me = { x: s0.x, z: s0.z, heading: s0.heading, v: 0, car: true };
  const lawStep = n => { for (let i = 0; i < n; i++) { step(1, me); law.update(1 / 60, me); } };
  assert.equal(law.crime('theft', me), 'unseen', 'police: a crime nobody sees'); assert.equal(law.stars, 0, 'police: no stars for it');
  // (the player's speed kept above a walk here, so a car that gets there fast doesn't make the arrest before the count)
  me.v = 3; law.set(3); law.seenNow(me); lawStep(60 * 8);
  // (one may already have crashed into the traffic on the way: loose, then back on the chase)
  const chasing = law.units.filter(u => u.car.police && u.car.siren && u.car.mode === 'chase').length;
  assert.ok(law.units.length >= 2 && chasing >= 2 && law.units.every(u => u.car.police && ['chase', 'loose', 'wreck'].includes(u.car.mode)), 'police: cars come with sirens at 3 stars (' + law.units.map(u => u.car.mode + (u.car.siren ? '+siren' : '')) + ')');
  assert.equal(law.allow([.1, 0, .5, 2 / 5, 0, 0, 1], 'ram'), 'chase', 'police: no ramming below 3 stars');
  assert.notEqual(law.allow([.5, .9, .5, 3 / 5, .25, 0, 1], 'block'), 'block', 'police: no roadblocks below 4 stars');
  let esc = 0, bust = 0; law.on('escaped', () => esc++); law.on('busted', () => bust++);
  fake.ray = () => ({ dist: 1 }); me.x = plan.bounds.x1 + 300; me.z = plan.bounds.z1 + 300; lawStep(60 * 60);
  assert.ok(esc === 1 && law.stars === 0 && !law.units.length, 'police: out of sight long enough, the player gets away');
  fake.ray = () => null; Object.assign(me, { x: s0.x, z: s0.z, v: 0 }); law.set(2); law.seenNow(me);
  for (let i = 0; i < 60 * 60 && !bust; i++) lawStep(1);
  assert.equal(bust, 1, 'police: stopped beside a police car, the player is caught');
  console.log('city traffic and police: lane changes, crashes, chases across the city, sirens, the rules, escaping and being caught ok');
}

// the budget governor's thinning (Traffic.thin): fewer of the city's own cars, only ever parked well away from the
// player (and brought back out of sight), the game's own cars kept; all of them back at 1
{
  const { layout, Traffic, City } = await import('../../src/kit/city.js'), { Group } = await import('three');
  const plan = layout({ seed: 11, blocks: 6 });
  const fake = { plan, seed: 11, opts: {}, group: new Group(), view: {}, t: 0, next: [], events: [], night: 0, signal: City.prototype.signal, signalLeft: City.prototype.signalLeft, honk() {},
    event(e) { this.next.push(e); }, collide: () => null, ray: () => null, road: City.prototype.road, route: City.prototype.route, spot: City.prototype.spot, ground: () => 0,
    people: { witness: () => [], report() {}, fromCar() {}, list: [] } };
  const T = new Traffic(fake, 40), focus = { x: 0, z: 0 }; fake.cars = T; T.reset(focus);
  const mine = T.add({ x: plan.bounds.x1 - 5, z: plan.bounds.z1 - 5, keep: true });
  let t = 0, near = 0; const own = () => T.list.filter(c => !c.keep).length;
  const step = n => { for (let i = 0; i < n; i++) { t += 1 / 60; fake.t = t; fake.events = fake.next; fake.next = []; const before = new Set(T.list); T.update(1 / 60, focus, t); for (const c of before) if (!T.list.includes(c) && Math.hypot(c.x - focus.x, c.z - focus.z) < 60) near++; } };
  const all = own(); T.thin(.35); step(60 * 40);
  assert.ok(own() <= Math.round(40 * .35) + 2 && own() >= Math.round(40 * .35), 'thinned: about a third of the city\'s own cars drive (' + own() + ' of ' + all + ')');
  assert.equal(near, 0, 'none parked within 60 m of the player');
  assert.ok(T.list.includes(mine), 'the game\'s own car is never parked');
  T.thin(1); step(60 * 10);
  assert.equal(own(), all, 'back at 1: every car again (' + own() + ')');
  console.log('city traffic thinned for the budget governor, far from the player, and back ok');
}

// the police when it gets serious (city-force.js): armed officers hurt and going down, the player's shots, the shots fired
// at the player (hits by chance, none through walls), a helicopter that comes at three stars and keeps the player seen,
// police launches on the water that close in and fire at three stars, a boat blown up sinks, and the support brain's rules
{
  const { layout, Traffic, City, Wanted } = await import('../../src/kit/city.js'), { Group, Scene } = await import('three'), { vehicle } = await import('../../src/kit/models/vehicles.js'), { SUPPORT } = await import('../../src/kit/city-force.js');
  const plan = layout({ seed: 7, blocks: 6 });
  const fake = { plan, seed: 7, opts: {}, group: new Group(), view: { scene: new Scene() }, t: 0, next: [], events: [], night: 0, signal: City.prototype.signal, signalLeft: City.prototype.signalLeft, honk() {},
    event(e) { this.next.push(e); }, collide: () => null, ray: () => null, road: City.prototype.road, route: City.prototype.route, spot: City.prototype.spot, ground: () => 0,
    people: { witness: () => [], report() {}, fromCar() {}, list: [] } };
  const T = new Traffic(fake, 30); fake.cars = T; T.reset({ x: 0, z: 0 });
  const law = new Wanted(fake, null, { officers: false }), F = law.force, s0 = fake.spot('street', { near: { x: 0, z: 0 } }), me = { x: s0.x, z: s0.z, heading: 0, v: 3, car: false };
  const step = n => { for (let i = 0; i < n; i++) { fake.events = fake.next; fake.next = []; T.update(1 / 60, me, fake.t += 1 / 60); law.update(1 / 60, me); } };
  assert.ok(F && law.brains.support && law.brains.squad && law.brains.cars, 'force: the support brain, the squad coach and the cars\' brain are the law\'s');
  assert.equal(F.allow([.1, 0, .5, 1, 1, 1, 0], 'ram'), 'close', 'force: a helicopter never rams'); assert.equal(F.allow([.1, 0, .5, 2 / 5, -1, 1, 0], 'ram'), 'close', 'force: a boat rams only from three stars');
  assert.ok(SUPPORT.includes(F.teach([.2, .5, .6, .6, 1, 1, .5])) && F.teach([.2, .5, .6, .6, 1, 1, .5]) === 'ahead', 'force: the helicopter goes ahead of a fast player');
  // an armed officer (a stand-in body): health, a pistol at two stars, hurt by the player's shot, a head shot twice as hard, down at the end
  const stub = () => { const body = new Group(); body.rig = { play() {}, blend() {}, update() {} }; return { body, react: { busy: false, hits: 0, fell: 0, hit() { this.hits++; }, fall() { this.fell++; this.busy = true; }, update() {}, brace() {} }, x: me.x + 6, z: me.z, heading: 0, speed: 0, unit: { id: 1, x: me.x + 8, z: me.z, v: 0 }, gone: false }; };
  step(1); law.set(2); const o = F.arm(stub()); o.body.position.set(o.x, 0, o.z); law.officers.push(o);
  assert.ok(o.armed && o.kind === 'pistol' && o.health.hp === 100 && o.alive, 'force: at two stars an officer carries a pistol and has health');
  const h1 = law.shoot({ x: me.x, y: 1.2, z: me.z }, { x: 1, y: 0, z: 0 }, { damage: 20 });
  assert.ok(h1?.kind === 'officer' && h1.target === o && !h1.head && o.health.hp === 80 && o.react.hits === 1, 'force: the player\'s shot hits the officer in its way and hurts them (' + o.health.hp + ')');
  law.shoot({ x: me.x, y: 1.7, z: me.z }, { x: 1, y: 0, z: 0 }, { damage: 20 }); assert.equal(o.health.hp, 40, 'force: a head shot hurts twice');
  assert.equal(law.shoot({ x: me.x, y: 1.2, z: me.z }, { x: -1, y: 0, z: 0 }), null, 'force: a shot the other way hits nothing');
  fake.ray = () => ({ dist: 2 }); assert.equal(law.shoot({ x: me.x, y: 1.2, z: me.z }, { x: 1, y: 0, z: 0 }), null, 'force: not through a wall'); fake.ray = () => null;
  law.shoot({ x: me.x, y: 1.2, z: me.z }, { x: 1, y: 0, z: 0 }, { damage: 60 }); assert.ok(!o.alive && o.react.fell === 1, 'force: hurt enough, the officer goes down');
  law.officers.length = 0;
  // shots at the player: some hit up close, none through a wall
  let hits = 0, shots = 0; law.on('shot', s => { shots++; if (s.hit) hits++; });
  for (let i = 0; i < 200; i++) F.shotAt(o, { x: me.x + 8, y: 1.5, z: me.z }, { x: me.x, y: 1.2, z: me.z }, 8, 20, 'pistol');
  assert.ok(shots === 200 && hits > 30 && hits < 170, 'force: shots at the player hit by chance up close (' + hits + ' of 200)');
  fake.ray = () => ({ dist: 3 }); hits = 0; for (let i = 0; i < 100; i++) F.shotAt(o, { x: me.x + 8, y: 1.5, z: me.z }, { x: me.x, y: 1.2, z: me.z }, 8, 20, 'pistol'); fake.ray = () => null;
  assert.equal(hits, 0, 'force: none hit through a wall');
  // the helicopter at three stars: it comes, closes in, keeps the player seen with no police car near; it goes when the stars do
  F.heliModel = vehicle('helicopter', { style: 'police' }); fake.view.scene.add(F.heliModel); F.heliModel.visible = false;
  law.set(3); law.seenNow(me); let heli = 0; law.on('heli', () => heli++);
  step(60 * 2); for (const u of law.units.splice(0)) law.dismiss(u, true);   // (no police cars: only the helicopter can see)
  law.dispatch = () => {}; step(60 * 16);
  const H = law.heli; assert.ok(heli === 1 && H && Math.hypot(H.craft.pos.x - me.x, H.craft.pos.z - me.z) < 70 && H.craft.pos.y > 20, 'force: a police helicopter comes at three stars and stays over the player (' + (H && Math.hypot(H.craft.pos.x - me.x, H.craft.pos.z - me.z).toFixed(0)) + ' m off, ' + (H && H.craft.pos.y.toFixed(0)) + ' m up)');
  assert.ok(law.policeSee(me) && SUPPORT.includes(H.tactic) && H.model.visible, 'force: the helicopter sees the player (tactic ' + H.tactic + ')');
  // shot down: hurt enough it goes down, falls and crashes
  let down = 0; law.on('heli down', () => down++);
  for (let i = 0; i < 60 && !H.down; i++) law.shoot({ x: H.craft.pos.x, y: H.craft.pos.y - 8, z: H.craft.pos.z }, { x: 0, y: 1, z: 0 }, { damage: 40 }) || H.model.harm(.05);
  step(60 * 12); assert.ok(down === 1 && H.craft.crashed && H.model.wrecked, 'force: shot down, the helicopter falls and crashes (' + [down, H.craft.crashed, H.model.wrecked] + ')');
  law.set(0); step(60); law.force.reset();
  // the water: police launches come out to a player on it and close in, and fire from three stars
  F.waterOf.water = -.4; F.boatModels = [vehicle('boat', { style: 'police' })]; for (const m of F.boatModels) { fake.view.scene.add(m); m.visible = false; }
  law.set(3); law.seenNow(me); shots = 0; me.v = 0; step(60 * 30);
  const B = law.boats[0], bd = B && Math.hypot(B.craft.x - me.x, B.craft.z - me.z);
  assert.ok(B && bd < 30 && B.model.sirenOn, 'force: a police launch comes out to a player on the water, lights going (' + (bd ?? 0).toFixed(0) + ' m off)');
  assert.ok(shots > 0, 'force: its crew fire at three stars (' + shots + ' shots)');
  let sunk = 0; law.on('boat down', () => sunk++); B.model.blow(); step(60 * 18);
  assert.ok(sunk === 1 && !law.boats.includes(B), 'force: a launch blown up goes down and is gone');
  console.log('city police force: armed officers, shots both ways, the helicopter, launches on the water, the support brain\'s rules ok');
}

// the city to the horizon (city-far.js): the same for a seed, never on the city's own ground or the harbour's water, blocks coarser
// further out, land from where the city's ground ends, the camera made to see it, lit windows at night
{
  const THREE = await import('three'), { layout } = await import('../../src/kit/city.js'), { Skyline } = await import('../../src/kit/city-far.js');
  for (const style of ['downtown', 'harbour']) {
    const p = layout({ seed: 3, blocks: [4, 4], style }), B = p.bounds, cx = (B.x0 + B.x1) / 2, cz = (B.z0 + B.z1) / 2;
    const make = () => { const cam = new THREE.PerspectiveCamera(60, 1, .2, 900), v = { scene: new THREE.Scene(), cam }; return [v, new Skyline(v, p, { seed: 3, colours: ['#a45a45', '#d8cdb8'], water: !!p.water })]; };
    const [v, s] = make(), [, s2] = make(), pos = m => Array.from(m.geometry.attributes.position.array);
    assert.equal(JSON.stringify(s.meshes.map(pos)), JSON.stringify(s2.meshes.map(pos)), style + ': the same seed, the same skyline');
    assert.ok(s.count > 200 && s.meshes.length >= 6 && s.meshes.length <= 8, style + ': stand-ins in slices round the city (' + s.count + ' in ' + s.meshes.length + ')');
    let wet = 0, inner = 0, coarse = 0;
    for (const m of s.meshes) { const P = m.geometry.attributes.position.array;
      for (let i = 0; i < P.length; i += 60) {   // (a box: 20 corners, its first wall's first corner at x0, z1 and the second wall's at x1)
        const x0 = P[i], z1 = P[i + 2], x1 = P[i + 3], d = Math.hypot(x0 - cx, z1 - cz);
        if (x0 > B.x0 - 60 && x0 < B.x1 + 60 && z1 > B.z0 - 60 && z1 < B.z1 + 60) inner++;
        if (p.water && x0 > B.x0 - 40 && x1 < B.x1 + 40 && z1 > B.z1 && z1 < B.z1 + 3010) wet++;
        if (d < 1200 && x1 - x0 > 90) coarse++;
      } }
    assert.ok(!inner && !wet && !coarse, style + ': none on the city\'s own ground, the water, or wider than its block near by (' + [inner, wet, coarse] + ')');
    const L = s.land.geometry.attributes.position.array; let near = Infinity; for (let i = 0; i < L.length; i += 3) near = Math.min(near, Math.max(Math.abs(L[i] - cx) - (B.x1 - B.x0) / 2, Math.abs(L[i + 2] - cz) - (B.z1 - B.z0) / 2));
    assert.ok(near > (p.water ? 2900 : 3030) && near < 3050, style + ': the land starts where the city\'s ground ends (' + near.toFixed(0) + ' m out)');
    assert.ok(v.cam.far >= 10000 && s.triangles === s.count * 10 + s.pads.geometry.index.count / 3 + s.land.geometry.index.count / 3 + (s.towers?.geometry.index.count || 0) / 3 + (s.glow?.geometry.index.count || 0) / 3, style + ': the camera sees it, ten triangles a stand-in');
    s.update(1); assert.ok(s.mat.emissiveIntensity > 1, 'its windows light at night'); s.update(0); assert.equal(s.mat.emissiveIntensity, 0, 'and not by day');
    s.dispose(); s2.dispose(); assert.ok(!v.scene.children.includes(s.group), 'disposed: gone from the scene');
  }
  {   // its street lights at night, fainter through the haze: as bright after the haze has drifted as made at that haze, and the same dots each frame (no garbage)
    const p = layout({ seed: 3, blocks: [4, 4], style: 'downtown' }), mk = () => { const v = { scene: new THREE.Scene(), cam: new THREE.PerspectiveCamera(60, 1, .2, 900), parts: [], _air: { haze: .0002 } }; return [v, new Skyline(v, p, { seed: 3, colours: ['#a45a45', '#d8cdb8'] })]; };
    const [v, s] = mk(), [w, t] = mk(), tint = x => Array.from(x.lights.pts.geometry.attributes.tint.array.slice(0, x.lights.n * 4));
    s.update(1); const n0 = s.lights.n, first = s.lights.list[0];
    assert.ok(n0 > 50, 'street lights at night (' + n0 + ')');
    for (const h of [.0003, .0009, .00025]) { v._air.haze = h; s.update(1); }
    w._air.haze = .00025; t.update(1);
    assert.equal(JSON.stringify(tint(s)), JSON.stringify(tint(t)), 'after the haze drifts, the lights are as they would be made at that haze');
    assert.ok(s.lights.list[0] === first, 'the same dots, only their brightness set again');
    s.update(0); assert.equal(s.lights.n, 0, 'none by day'); s.dispose(); t.dispose();
  }
  {   // its skyline (Rob's 11-30 pick): a business district off the city and the water, landmark towers in it, the blocks round
    // them taller, boards lit on the roofs, red lights on the tallest tops, the masts' blinking; none of it with landmarks: 0
    for (const style of ['downtown', 'harbour']) {
      const p = layout({ seed: 5, blocks: [4, 4], style }), B = p.bounds, cx = (B.x0 + B.x1) / 2, cz = (B.z0 + B.z1) / 2, water = p.water?.side || false;
      const mk = o => { const v = { scene: new THREE.Scene(), cam: new THREE.PerspectiveCamera(60, 1, .2, 900), parts: [], _air: { haze: .0002 } }; return [v, new Skyline(v, p, { seed: 5, colours: ['#a45a45', '#d8cdb8'], water, ...o })]; };
      const [, s] = mk({ landmarks: 5 }), [, s2] = mk({ landmarks: 5 }), [, none] = mk({ landmarks: 0, signs: false, beacons: false }), L = s.landmarks;
      assert.equal(JSON.stringify(L), JSON.stringify(s2.landmarks), style + ': the same seed, the same landmarks');
      assert.ok(L.length >= 4 && new Set(L.map(l => l.kind)).size >= 3 && L.every(l => l.h >= 140), style + ': landmark towers of different kinds (' + L.map(l => l.kind + ' ' + l.h.toFixed(0)) + ')');
      for (const l of L) {
        assert.ok(Math.abs(l.x - cx) > (B.x1 - B.x0) / 2 + 60 || Math.abs(l.z - cz) > (B.z1 - B.z0) / 2 + 60, style + ': a landmark off the city\'s own ground');
        if (water === 'south') assert.ok(!(l.z > B.z1 && Math.abs(l.x - cx) < (B.x1 - B.x0) / 2 + 40), style + ': and off the water');
        for (const m of L) if (m !== l) assert.ok(Math.hypot(m.x - l.x, m.z - l.z) >= 150, style + ': landmarks apart');
      }
      const hx = L.reduce((a, l) => a + l.x, 0) / L.length, hz = L.reduce((a, l) => a + l.z, 0) / L.length, tall = (S, near) => { let n = 0, h = 0; for (const m of S.meshes) { const P = m.geometry.attributes.position.array; for (let i = 0; i < P.length; i += 60) { const d = Math.hypot(P[i] - hx, P[i + 2] - hz); if (near ? d < 300 : d > 700 && d < 1000) { n++; h += P[i + 7]; } } } return h / Math.max(1, n); };
      assert.ok(tall(s, true) > 1.6 * tall(s, false), style + ': the blocks round the landmarks taller (' + tall(s, true).toFixed(0) + ' m against ' + tall(s, false).toFixed(0) + ' m)');
      assert.ok(s.boards > 40 && s.beacons > 10 && s.glow && s.towers, style + ': boards and red lights (' + s.boards + ', ' + s.beacons + ')');
      assert.ok(!none.landmarks.length && !none.towers && !none.glow && !none.reds && none.draws < s.draws, style + ': none of it asked for none');
      s.update(0, .1); assert.ok(!s.reds.n, 'no red lights by day');
      const c0 = s.glowMat.emissiveIntensity; s.update(1, .1); assert.ok(s.glowMat.emissiveIntensity > c0 * 10, 'the boards lit at night');
      const a = s.reds.list.map(d => d.a), first = s.reds.list[0]; s.update(1, .75); const b = s.reds.list.map(d => d.a);
      assert.ok(a.length === b.length && a.length === s.beacons && a.some((x, i) => x !== b[i]) && a.filter((x, i) => x === b[i]).length > a.length / 3, 'the masts\' lights blink, the others steady (' + a.length + ')');
      assert.ok(s.reds.list[0] === first, 'the same dots each frame');
      s.dispose(); s2.dispose(); none.dispose();
    }
  }
  console.log('city to the horizon: the same for a seed, never on the city or the water, finer near, land from the city\'s edge, lit at night, its landmarks and their lights ok');
}

// districts side by side (layout centre) and the stand-ins for chunks not built (city-far.js Standins): a city moved is the
// same city, every building as boxes of its own footprint and height in its chunk's one mesh, lit at night
{
  const THREE = await import('three'), { layout } = await import('../../src/kit/city.js'), { Standins } = await import('../../src/kit/city-far.js');
  const a = layout({ seed: 8, blocks: [4, 3], style: 'oldtown' }), b = layout({ seed: 8, blocks: [4, 3], style: 'oldtown', centre: [1200, -800] });
  assert.ok(a.buildings.length === b.buildings.length && a.buildings.every((q, i) => Math.abs(b.buildings[i].x0 - q.x0 - 1200) < 1e-6 && Math.abs(b.buildings[i].z1 - q.z1 + 800) < 1e-6 && b.buildings[i].h === q.h), 'a city moved by centre is the same city, moved');
  assert.ok(Math.abs(b.bounds.x0 - a.bounds.x0 - 1200) < 1e-6 && b.nodes.every((n, i) => n.out.join() === a.nodes[i].out.join()) && b.centre.join() === '1200,-800', 'its bounds, junctions and roads moved with it');
  const chunks = new Map(); for (const k of b.blocks) { const key = (k.i >> 1) + ',' + (k.j >> 1); if (!chunks.has(key)) chunks.set(key, { key, blocks: [] }); chunks.get(key).blocks.push(k); }
  const g = new THREE.Group(), S = new Standins(g, b, chunks, { colourOf: () => '#a45a45' });
  const parts = b.buildings.reduce((n, q) => n + q.parts.length, 0), meshes = [...chunks.values()].filter(c => c.stand).map(c => c.stand);
  assert.ok(S.count === b.buildings.length && meshes.length === g.children[0].children.length && meshes.reduce((n, m) => n + m.geometry.index.count / 3, 0) === parts * 10, 'every building stands in, ten triangles a part, one mesh a chunk');
  for (const c of chunks.values()) if (c.stand) {
    const P = c.stand.geometry.attributes.position.array, x0 = Math.min(...c.blocks.map(k => k.x0)) - .01, x1 = Math.max(...c.blocks.map(k => k.x1)) + .01, z0 = Math.min(...c.blocks.map(k => k.z0)) - .01, z1 = Math.max(...c.blocks.map(k => k.z1)) + .01;
    for (let i = 0; i < P.length; i += 3) assert.ok(P[i] >= x0 && P[i] <= x1 && P[i + 2] >= z0 && P[i + 2] <= z1, 'a chunk\'s stand-ins stay on its own blocks');
  }
  S.night = 1; assert.ok(S.mat.emissiveIntensity > 1, 'their windows light at night'); S.dispose(); assert.equal(g.children.length, 0, 'disposed: gone');
  console.log('city districts side by side and stand-ins for chunks not built ok');
}

// coasts, climates and water (city-coast.js): a beach of sand down into the sea, a marina's berths, ponds, the trees of each
// climate, the water as one thing swimmers and boats find, and a Metro on a bay with an island reached by causeways
{
  const { layout } = await import('../../src/kit/city.js'), C = await import('../../src/kit/city-coast.js');
  const { together } = await import('../../src/kit/links.js'), { Swimmer } = await import('../../src/kit/swim.js');
  const B = layout({ seed: 7, blocks: 5, style: 'beach' }), W = B.water, F = C.shoreFrame(B.bounds, W.side), mid = (F.a0 + F.a1) / 2;
  assert.ok(W.side === 'south' && W.kind === 'beach' && W.from > 30 && B.beach.parasols.length > 5 && B.beach.towers.length >= 1 && B.spots.beach.length > 5, `a beach on the south side with parasols (${B.beach.parasols.length}) and lifeguard huts`);
  const kinds = B.trees.reduce((m, t) => (m[t.kind] = (m[t.kind] || 0) + 1, m), {});
  assert.ok(kinds.palm > B.trees.length * .5 && B.trees.some(t => t.kind === 'palm' && t.y != null && C.shoreFrame(B.bounds, 'south').u(t.x, t.z) > 0), `palms in a tropical town and along the promenade (${JSON.stringify(kinds)})`);
  const pw = C.planWater(B), at = u => { const [x, z] = F.at(u, mid); return { h: pw.height(x, z), b: pw.bed(x, z) }; };
  assert.ok(at(5).h === -Infinity && at(20).h === -Infinity && at(20).b >= 0 && at(60).h === C.WATER_Y && at(60).b < C.WATER_Y - .5 && at(400).b === C.SEA_BED, 'dry on the promenade and the sand, then the sea over a bed that slopes down to the sea floor');
  let down = true; for (let u = 10; u < 120; u += 5) down &&= at(u + 5).b <= at(u).b + 1e-9; assert.ok(down, 'the beach only goes down towards the sea');
  for (const t of B.beach.parasols.concat(B.beach.loungers)) assert.ok(Math.abs(t.y - pw.bed(t.x, t.z)) < .05 && pw.height(t.x, t.z) === -Infinity, 'parasols and loungers stand on the dry sand');
  const Q = layout({ seed: 7, blocks: 5, style: 'marina' }), qw = C.planWater(Q);
  assert.ok(Q.spots.slip.length > 10 && Q.spots.dock.length === Q.spots.slip.length && Q.spots.slip.every(s => qw.height(s.x, s.z) === C.WATER_Y && qw.bed(s.x, s.z) < -2), `a marina's berths (${Q.spots.slip.length}) are on deep water`);
  for (const d of Q.spots.dock.slice(0, 20)) { const s = Q.spots.slip[d.slip]; assert.ok(Math.hypot(d.x - s.x, d.z - s.z) < s.width + 2 && d.y > 0, 'each dock is on the pier beside its berth'); }
  const G = layout({ seed: 7, blocks: 5, style: 'glades' }), ponds = G.blocks.filter(b => b.pond), gw = C.planWater(G);
  assert.ok(ponds.length >= 1 && G.reeds.length > 20 && !G.water && G.trees.some(t => t.kind === 'cypress'), `a wetland town: ponds (${ponds.length}) with reeds (${G.reeds.length}), bald cypresses`);
  const p = ponds[0].pond, pc = [(p.x0 + p.x1) / 2, (p.z0 + p.z1) / 2];
  assert.ok(gw.height(...pc) === C.POND_Y && gw.bed(...pc) === C.POND_BED && gw.height(ponds[0].x0 + 1, ponds[0].z0 + 1) == null, 'a pond is shallow water; its banks are the city\'s');
  assert.ok(layout({ seed: 7, blocks: 5, style: 'downtown' }).trees.every(t => t.kind === 'round' || t.kind === 'pine') && layout({ seed: 7, blocks: 5, style: 'downtown', climate: 'tropical' }).trees.some(t => t.kind === 'palm'), 'temperate towns keep their trees; a climate given changes them');
  assert.ok(layout({ seed: 7, blocks: 5, style: 'harbour', water: 'east' }).water.side === 'east', 'the water can be on any side');
  // the water is found: a Swimmer made after it wades on the sand's slope and swims past it, and is on dry land on the promenade
  together(() => {
    const water = new C.CityWater([pw]), sw = new Swimmer();
    const [x5, z5] = F.at(5, mid), [x50, z50] = F.at(50, mid), [x200, z200] = F.at(200, mid);
    assert.ok(sw.waterAt(x5, z5).y === -Infinity && sw.waterAt(x50, z50).y === C.WATER_Y && sw.waterAt(x200, z200).y === C.WATER_Y && water.wet(x200, z200), 'a swimmer finds the city\'s water with nothing passed');
    water.dispose(); assert.ok(sw.waterAt(x200, z200).y === -Infinity, 'and not once it is gone');
  });
  // a Metro on a bay: the waterfront facing it, the beach on an island across it, causeways over it high enough for boats
  const { metroPlan, Metro } = await import('../../src/kit/city-metro.js'), { Ways } = await import('../../src/kit/city-ways.js');
  const M = metroPlan({ seed: 3, districts: ['downtown', 'oldtown', 'glades', 'marina', 'beach'], coast: 'bay', climate: 'tropical', river: false }), D = M.districts;
  const dm = D.find(d => d.style === 'marina'), db = D.find(d => d.style === 'beach'), dg = D.find(d => d.style === 'glades'), bay = M.waters.find(w => w.name === 'bay');
  assert.ok(dm.plan.water.side === 'east' && db.plan.water.side === 'east' && bay.x0 >= dm.rect.x1 && bay.x1 <= db.rect.x0 && db.rect.x0 - dm.rect.x1 > 300 && D.filter(d => !d.harbour).every(d => d.rect.x1 < dm.rect.x0), 'the marina faces the bay, the beach is on the island across it facing the sea');
  assert.ok(dg.extra.climate === 'wetland' && D[0].extra.climate === 'tropical', 'each district keeps its style\'s climate, else the city\'s');
  const m = Object.assign(Object.create(Metro.prototype), { districts: D, bounds: M.bounds, side: 'right', seed: 3, waters: M.waters, make: {}, _night: 0 }); m.connectors = m.connect();
  for (const d of D) { const P = layout(m.cityOptions(d, null)); assert.ok(P.buildings.length === d.plan.buildings.length && P.water?.side === d.plan.water?.side, `${d.name} is made as it was planned`); }
  const w = new Ways(m, { seed: 3, hills: .1, river: null, highway: true, meshes: false, waters: M.waters });
  const cause = m.connectors.find(r => r.a === db || r.b === db); assert.ok(cause, 'a road reaches the island');
  for (let i = 0; i < cause.points.length; i++) { const [x, z] = cause.points[i]; if (x > bay.x0 + 80 && x < bay.x1 - 80) assert.ok(cause.kind[i] === 1 && cause.y[i] > 4, `the causeway crosses the bay on piers ${cause.y[i].toFixed(1)} m up`); }
  assert.ok(w.ring.points.every(([x]) => x < bay.x0), 'the highway rings the mainland, not the water');
  const mw = new C.CityWater([...D.map(d => C.planWater(d.plan, { reach: C.shoreReach(d.plan.water?.kind) + 30 })), { height: (x, z) => w.waterAt(x, z), bed: (x, z) => w.waterAt(x, z) == null ? null : w.bedAt(x, z) }]);
  const bz = (db.rect.z0 + db.rect.z1) / 2, bayMid = [(bay.x0 + bay.x1) / 2, (dm.rect.z0 + dm.rect.z1) / 2];
  assert.ok(mw.height(db.rect.x1 + 20, bz) === -Infinity && mw.bed(db.rect.x1 + 20, bz) >= 0 && mw.height(db.rect.x1 + 60, bz) === C.WATER_Y && mw.height(...bayMid) === C.WATER_Y && mw.bed(...bayMid) === C.SEA_BED && mw.height(0, 0) === -Infinity, 'the metro\'s water: the island\'s beach is sand, then sea; the bay is deep; downtown is dry');
  mw.dispose();
  // made solid (Rapier): the promenade, the sand down under the sea and the sea floor; no plane at 0 over the water
  { const { World3D, loadPhysics3D } = await import('../../src/kit/physics3d.js'), { Mesh } = await import('three'), { Quads } = await import('../../src/kit/city.js'); await loadPhysics3D();
    const wd = new World3D(), hard = new Quads(), soft = new Quads(); C.shoreSolid(B, hard, soft, { bed: 600 }); wd.ground(new Mesh(hard.geometry())); wd.ground(new Mesh(soft.geometry())); wd.step?.(1 / 60);
    const hit = u => { const [x, z] = F.at(u, mid); return wd.ray({ x, y: 20, z }, { x: 0, y: -1, z: 0 }, 60)?.point.y ?? null; };
    assert.ok(Math.abs(hit(5) - .15) < .05 && Math.abs(hit(20) - at(20).b) < .05 && Math.abs(hit(70) - at(70).b) < .08 && Math.abs(hit(300) - C.SEA_BED) < .05, `solid: the promenade, the sand, the slope under the sea, the sea floor (${[5, 20, 70, 300].map(u => hit(u)?.toFixed(2))})`);
    const marinaHard = new Quads(), ms = new Quads(); C.shoreSolid(Q, marinaHard, ms, { bed: 600 }); const wq = new World3D(); wq.ground(new Mesh(marinaHard.geometry())); wq.step?.(1 / 60);
    const d0 = Q.spots.dock[0], s0 = Q.spots.slip[d0.slip], down = (x, z) => wq.ray({ x, y: 20, z }, { x: 0, y: -1, z: 0 }, 60)?.point.y ?? null;
    assert.ok(Math.abs(down(d0.x, d0.z) - d0.y) < .1 && down(s0.x, s0.z) < -2, `a dock is solid to stand on (${down(d0.x, d0.z)?.toFixed(2)}), its berth is deep water over the sea floor (${down(s0.x, s0.z)?.toFixed(2)})`);
    wd.dispose?.(); wq.dispose?.(); }
  console.log('coasts, climates and water: a beach into the sea, a marina\'s berths, ponds, palms and cypresses, the water found, a bay with an island and causeways ok');
}

// the rooms behind the doors (city-inside.js): every building's door in a bay of its street wall, and the room behind it in
// plain numbers: inside its building, the same every time, and the keeper, the counter and every seat reachable from the door
{
  const t0 = performance.now();
  const { layout, STYLES, doorwayOf, FACADES } = await import('../../src/kit/city.js'), { roomPlan, roomFree, roomKind, INSIDE_KINDS } = await import('../../src/kit/city-inside.js');
  const counts = {}, fails = {}; let rooms = 0;
  const err = m => { fails[m] = (fails[m] || 0) + 1; };
  for (const style of Object.keys(STYLES)) for (const b of layout({ seed: 2, blocks: [4, 3], style }).buildings) {
    const h = b.doorway, P = b.parts[0];
    if (!h) { err('no door'); continue; }
    const again = doorwayOf(b); if (again.x !== h.x || again.z !== h.z) err('door moved');
    // on its street wall, inside the wall's length, and its shape by the building
    const along = h.s % 2 === 0 ? P.x1 - P.x0 : P.z1 - P.z0;
    if (h.t0 < 0 || h.t1 > along || h.h <= 1.8 || h.h > h.storey) err('door off its wall');
    if (FACADES[b.facade].kind === 'shed' ? !h.shed : h.shed) err('shed door');
    if (Math.abs(h.x - (h.s === 1 ? P.x1 : h.s === 3 ? P.x0 : h.x)) > 1e-6 || Math.abs(h.z - (h.s === 0 ? P.z0 : h.s === 2 ? P.z1 : h.z)) > 1e-6) err('door not on the face');
    for (const kind of [null, 'store', 'diner', 'bar', 'home', 'lobby', 'warehouse']) {
      const r = roomPlan(b, { kind }); rooms++; counts[r.kind] = (counts[r.kind] || 0) + 1;
      if (kind === null && r.kind !== roomKind(b) && !(roomKind(b) === 'store' && r.kind === 'diner')) err('kind');   // (a shop too narrow for aisles is a diner)
      if (!(r.x0 >= P.x0 - 1e-6 && r.x1 <= P.x1 + 1e-6 && r.z0 >= P.z0 - 1e-6 && r.z1 <= P.z1 + 1e-6)) err('floor outside its building');
      if (r.boxes.some(q => q.x0 < P.x0 - .21 || q.x1 > P.x1 + .21 || q.z0 < P.z0 - .21 || q.z1 > P.z1 + .21)) err('a wall outside its building');
      if (!r.lamps.length || r.top <= r.y + 2) err('no lamps or a low ceiling');
      // the floor flooded from the door: the keeper, the counter and the seats reachable, the places to stand free
      const c = .2, nx = Math.ceil((r.x1 - r.x0) / c), nz = Math.ceil((r.z1 - r.z0) / c), seen = new Uint8Array(nx * nz), free = (i, j) => roomFree(r, r.x0 + (i + .5) * c, r.z0 + (j + .5) * c, .28);
      const cell = q => [Math.floor((q.x - r.x0) / c), Math.floor((q.z - r.z0) / c)], [di, dj] = cell(r.spots.door);
      if (!free(di, dj)) { err('the way in blocked'); continue; }
      const st = [[di, dj]]; seen[dj * nx + di] = 1;
      while (st.length) { const [i, j] = st.pop(); for (const [a, e] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const I = i + a, J = j + e; if (I < 0 || J < 0 || I >= nx || J >= nz || seen[J * nx + I] || !free(I, J)) continue; seen[J * nx + I] = 1; st.push([I, J]); } }
      const reach = (q, name) => { const [i, j] = cell(q); for (let a = -5; a <= 5; a++) for (let e = -5; e <= 5; e++) { const I = i + a, J = j + e; if (I >= 0 && J >= 0 && I < nx && J < nz && seen[J * nx + I]) return; } err(name + ' out of reach'); };
      if (r.spots.keeper) reach(r.spots.keeper, 'keeper'); if (r.spots.counter) reach(r.spots.counter, 'counter'); for (const q of r.spots.seats) reach(q, 'seat');
      if (r.spots.stand.some(q => !roomFree(r, q.x, q.z, .28))) err('a place to stand blocked');
      const twice = roomPlan(b, { kind }); if (twice.boxes.length !== r.boxes.length || twice.x0 !== r.x0) err('not the same twice');
    }
  }
  assert.deepEqual(fails, {}, 'rooms: ' + JSON.stringify(fails));
  assert.ok(Object.keys(INSIDE_KINDS).every(k => counts[k] > 0), 'every kind of room made');
  console.log(`rooms behind the doors: a door on every street wall, ${rooms} rooms inside their buildings, the same every time, keeper, counter and seats reachable from the door ok (${(performance.now() - t0).toFixed(0)} ms)`);
}

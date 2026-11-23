// Kit test part "models-vehicles": node scripts/kit-test.mjs models-vehicles   (every part: npm run kit-test)
import assert from 'node:assert/strict';

// vehicles made in code (src/kit/models/vehicle-*.js, vehicles.js: gs.models.vehicle)
{
  const THREE = await import('three'), P = await import('../../src/kit/models/vehicle-parts.js'), S = await import('../../src/kit/models/vehicle-shapes.js'), R = await import('../../src/kit/models/vehicle-rail.js'), C = await import('../../src/kit/models/vehicle-craft.js'), B = await import('../../src/kit/models/vehicle-bike.js');
  const { vehicle } = await import('../../src/kit/models/vehicles.js');
  // what a shape's triangles say: its volume (triangles facing out make it positive), its box, edges that are not shared by two triangles, corners that are not numbers
  const facts = geos => {
    let vol = 0, tris = 0, bad = 0; const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9], edges = new Map(), key = (a, i) => `${Math.round(a[i] * 1e4)},${Math.round(a[i + 1] * 1e4)},${Math.round(a[i + 2] * 1e4)}`; let outward = 0, n = 0;
    for (const g of geos) {
      const a = g.attributes.position.array, nn = g.attributes.normal.array;
      for (let i = 0; i < a.length; i += 9) {
        const [x0, y0, z0, x1, y1, z1, x2, y2, z2] = a.subarray(i, i + 9); tris++;
        vol += (x0 * (y1 * z2 - z1 * y2) - y0 * (x1 * z2 - z1 * x2) + z0 * (x1 * y2 - y1 * x2)) / 6;
        const fx = (y1 - y0) * (z2 - z0) - (z1 - z0) * (y2 - y0), fy = (z1 - z0) * (x2 - x0) - (x1 - x0) * (z2 - z0), fz = (x1 - x0) * (y2 - y0) - (y1 - y0) * (x2 - x0);
        for (let c = 0; c < 9; c += 3) { if (!Number.isFinite(a[i + c] + a[i + c + 1] + a[i + c + 2] + nn[i + c] + nn[i + c + 1] + nn[i + c + 2])) bad++; n++; if (fx * nn[i + c] + fy * nn[i + c + 1] + fz * nn[i + c + 2] > 0) outward++; lo[0] = Math.min(lo[0], a[i + c]); lo[1] = Math.min(lo[1], a[i + c + 1]); lo[2] = Math.min(lo[2], a[i + c + 2]); hi[0] = Math.max(hi[0], a[i + c]); hi[1] = Math.max(hi[1], a[i + c + 1]); hi[2] = Math.max(hi[2], a[i + c + 2]); }
        for (const [p, q] of [[0, 3], [3, 6], [6, 0]]) { const A = key(a, i + p), B = key(a, i + q); edges.set(A + '>' + B, (edges.get(A + '>' + B) || 0) + 1); }
      }
    }
    let open = 0; for (const [e, c] of edges) { const [A, B] = e.split('>'); if ((edges.get(B + '>' + A) || 0) !== c) open++; }
    return { vol, tris, bad, lo, hi, open, facing: outward / n };
  };
  const all = shape => [...shape.slots.values()].flat(), near = (a, b, tol) => Math.abs(a - b) <= tol;
  // the tools: lines through knots, places to cut, a skin over cross-sections, a belt round wheels, wheels
  {
    const f = P.line([[0, 1], [2, 3], [4, 3]]), g = P.line([[0, 1], [2, 3], [4, 3]], .5);
    assert.ok(f(-1) === 1 && f(1) === 2 && f(3) === 3 && f(9) === 3 && g(2) < 3 && g(2) > 2.7 && near(g(1), 2, 1e-9), 'a line through knots, and with its corner rounded');
    const st = P.stations(0, 1, .25, [.5, .52, .9]); assert.deepEqual(st, [0, .25, .5, .52, .75, .9, 1], 'places to cut: every step, and exactly where asked');
    // a box 2 x 1 x 3 as a skin: closed, facing out, the volume it should have; with rounded corners a little less, still closed
    const ring = z => [[-1, 0, z], [1, 0, z], [1, 1, z], [-1, 1, z]], box = new P.Shape().skin([0, 1, 2, 3].map(ring), { capA: 'paint', capB: 'paint' }), bf = facts(all(box));
    assert.ok(near(bf.vol, 6, 1e-6) && bf.open === 0 && bf.facing === 1 && bf.tris === 3 * 4 * 2 + 8 && box.tris === bf.tris, 'a skinned box is closed and faces out');
    const soft = new P.Shape().skin([0, 1, 2, 3].map(ring), { capA: 'paint', capB: 'paint', round: .2 }), sf = facts(all(soft));
    assert.ok(sf.vol < 6 && sf.vol > 5.8 && sf.open === 0 && sf.tris > bf.tris && sf.facing === 1, 'rounded corners: ' + sf.vol.toFixed(3));
    // the same box with its rings given the other way round still faces out; sides sharper than the crease keep their own normals, a gentle bend shades smooth
    const back = facts(all(new P.Shape().skin([0, 1, 2, 3].map(z => ring(z).reverse()), { capA: 'paint', capB: 'paint' }))); assert.ok(near(back.vol, 6, 1e-6) && back.facing === 1, 'a skin faces out whichever way its rings run');
    const nrm = box.slots.get('paint')[0].attributes.normal.array; let axis = 0; for (let i = 0; i < nrm.length; i += 3) if (Math.max(Math.abs(nrm[i]), Math.abs(nrm[i + 1]), Math.abs(nrm[i + 2])) > .999) axis++; assert.equal(axis, nrm.length / 3, 'a box keeps its edges sharp');
    const tube = new P.Shape().skin([0, 1].map(z => Array.from({ length: 24 }, (_, i) => [Math.cos(i / 24 * 6.2832), Math.sin(i / 24 * 6.2832), z]))), tn = tube.slots.get('paint')[0].attributes, off = []; for (let i = 0; i < tn.position.count; i++) off.push(Math.hypot(tn.normal.getX(i) - tn.position.getX(i), tn.normal.getY(i) - tn.position.getY(i)));
    assert.ok(Math.max(...off) < .01, 'a round tube shades smooth: its normals point straight out');
    // slots: a function picks each piece's, null leaves a hole
    const two = new P.Shape().skin([0, 1, 2].map(ring), { slot: (i, j) => j === 2 ? (i ? null : 'glass') : 'paint' });
    assert.ok(two.slots.get('glass')[0].attributes.position.count === 6 && two.slots.get('paint')[0].attributes.position.count === 6 * 6, 'a slot for each piece, and a hole');
    // a mirrored part keeps facing out
    const pair = new P.Shape().box('a', 1, 1, 1, [2, 0, 0]).add('a', new THREE.BoxGeometry(1, 1, 1), [-2, 0, 0], [0, 0, 0], [-1, 1, 1]), pf = facts(all(pair)); assert.ok(near(pf.vol, 2, 1e-6) && pf.lo[0] === -2.5 && pf.facing === 1, 'a mirrored copy still faces out: ' + pf.vol + ' ' + pf.lo[0] + ' ' + pf.facing);
    const bar = facts(all(new P.Shape().bar('a', [0, 0, 0], [3, 4, 0], .1, 16))); assert.ok(near(bar.vol, Math.PI * .01 * 5, .01) && near(bar.hi[0], 3.08, .01), 'a bar between two points');
    // a belt round two wheels: twice the gap and one turn; round four, its points keep the wheels' distance
    const b2 = P.belt([[2, 1, .5], [-2, 1, .5]]); assert.ok(near(b2.length, 8 + Math.PI, .01), 'a belt round two wheels: ' + b2.length.toFixed(3));
    const top = b2.at(1), bot = b2.at(b2.length / 2 + 1); assert.ok(near(top.y, 1.5, 1e-3) && near(top.dz, -1, 1e-3) && near(bot.y, .5, 1e-3) && near(bot.dz, 1, 1e-3) && near(b2.at(1 + b2.length * 3).z, top.z, 1e-6), 'forward along the top, back along the ground, and round again');
    const b4 = P.belt([[3, 1, .3], [-3, 1.1, .35], [-2.4, .4, .4], [2.4, .4, .4]]); let far = 0; for (let s = 0; s < b4.length; s += .05) { const p = b4.at(s); far = Math.max(far, Math.abs(Math.hypot(p.dz, p.dy) - 1)); assert.ok(p.y >= -1e-6 && Math.abs(p.z) <= 3.36); } assert.ok(far < 1e-6 && b4.length > 13 && b4.length < 15);
    // wheels: round, as wide as asked, their axle along x, coloured; a railway pair spans the gauge
    const wf = facts([P.wheelGeo({ r: .4, w: .25, lugs: 0 })]), lug = facts([P.wheelGeo({ r: .4, w: .25, lugs: 18 })]), wg = P.wheelGeo({ r: .4, w: .25, dual: true });
    assert.ok(near(wf.hi[1], .4, .002) && near(wf.hi[2], .4, .002) && near(wf.hi[0] - wf.lo[0], .25, .03) && lug.hi[1] > .4 && lug.tris > wf.tris && wg.attributes.color && wf.bad === 0, 'a road wheel');
    const ws = facts([P.wheelsetGeo({ r: .46, gauge: 1.435 })]), sp = P.wheelsetGeo({ r: .66, spokes: 14, weight: 1.1 });
    assert.ok(near(ws.hi[0], 1.435 / 2 + .13, .03) && near(ws.lo[0], -ws.hi[0], 1e-6) && near(ws.hi[1], .49, .01) && sp.attributes.position.count > P.wheelsetGeo({ r: .66 }).attributes.position.count && ws.bad === 0, 'a railway wheelset');
  }
  // every vehicle's plan: real numbers, the size it says, its nose along -z, its wheels on the ground
  {
    const plans = [], t0 = performance.now();
    for (const st of S.KINDS.car) plans.push(S.car({ style: st })); for (const st of S.KINDS.truck) plans.push(S.truck({ style: st })); plans.push(S.truck({ style: 'flat', axles: 3 }));
    for (const st of S.KINDS.tank) plans.push(S.tank({ style: st })); for (const st of R.RAIL) plans.push(R.railcar(st)); for (const st of C.CRAFT.boat) plans.push(C.boat({ style: st })); for (const st of C.CRAFT.plane) plans.push(C.plane({ style: st }));
    for (const st of S.KINDS.bus) plans.push(S.bus({ style: st })); for (const st of B.BIKE_KINDS) plans.push(B.bike({ style: st })); for (const st of C.CRAFT.helicopter) plans.push(C.helicopter({ style: st }));
    const ms = performance.now() - t0; let tris = 0;
    for (const p of plans) {
      const name = p.kind + ' ' + p.style, f = facts(all(p.body)); tris += f.tris;
      assert.ok(f.bad === 0 && f.tris > 800, name + ': ' + f.tris + ' triangles, all real numbers'); assert.ok(f.facing > .97, name + ': faces out (' + f.facing.toFixed(3) + ')');
      assert.ok((p.kind === 'bike' ? f.hi[2] - f.lo[2] < p.size.length && f.hi[2] - f.lo[2] > p.wheelbase * .8 : near(f.hi[2] - f.lo[2], p.size.length, p.size.length * .12 + .4)) && f.hi[0] - f.lo[0] <= p.size.width + .05 && near(f.lo[0], -f.hi[0], .25), name + ': the size it says, the same both sides');   // (a bike's size is over its wheels)
      for (const q of Object.values(p.parts || {})) assert.equal(facts(all(q.shape)).bad, 0);
      for (const w of p.wheels) {   // (a bike's front wheel is on its forks: where the forks put it)
        const at = w.on ? new THREE.Vector3(...w.at).applyEuler(new THREE.Euler(...(p.parts[w.on].rot || [0, 0, 0]))).add(new THREE.Vector3(...p.parts[w.on].at)).toArray() : w.at;
        assert.ok(w.geo.r > .1 && (p.kind === 'plane' ? near(at[1] - w.geo.r, -p.gear, .01) || at[2] > 3 : near(at[1], w.geo.r, 1e-6)), name + ': wheels on the ground');
      }
      for (const pt of Object.values(p.points)) assert.ok((Array.isArray(pt) ? pt : pt.at).every(Number.isFinite));
    }
    const car = plans[0], jeep = plans.find(p => p.style === 'jeep'), lorry = plans.find(p => p.kind === 'truck'), six = plans.find(p => p.kind === 'truck' && p.wheels.length === 6);
    assert.ok(car.wheels.length === 4 && car.wheels[0].steer && !car.wheels[2].steer && car.wheels[0].at[0] < 0 && car.wheels[1].at[0] > 0 && car.wheels[0].at[2] < car.wheels[2].at[2] && near(car.wheels[2].at[2] - car.wheels[0].at[2], car.wheelbase, 1e-9) && near(car.wheels[1].at[0] * 2, car.track, 1e-9), 'a car: front left, front right, back left, back right; the front pair steers');
    assert.ok(car.points.lampL[2] < -2 && car.points.exhaust[2] > 2 && car.body.slots.has('glass') && car.body.slots.has('lamp') && car.body.slots.has('tail') && jeep.body.slots.has('screen') && !jeep.body.slots.has('glass') && jeep.spares.length === 1, 'lamps at the nose, an exhaust at the tail, glass; a jeep is open');
    assert.ok(lorry.wheels.length === 4 && lorry.wheels[2].geo.dual && six && six.size.length > lorry.size.length && lorry.body.slots.has('wood') && plans.find(p => p.style === 'canvas').body.slots.has('canvas'), 'a lorry: twin tyres at the back, a third axle when asked');
    for (const t of plans.filter(p => p.kind === 'tank')) { const k = t.tracks; assert.ok(k.run.length > t.size.length * 1.9 && k.wheels.length >= 6 && t.parts.gun.on === 'turret' && t.points.muzzle.on === 'gun' && near(-t.points.muzzle.at[2], t.gun, .2) && k.wheels.every(w => w.y >= w.r), 'a tank: tracks, a gun on a turret'); let low = 9; for (let s = 0; s < k.run.length; s += .1) low = Math.min(low, k.run.at(s).y); assert.ok(near(low, .025, .01), 'its tracks lie on the ground'); }
    for (const c of plans.filter(p => p.kind === 'train')) assert.ok(c.length >= 7 && c.sets.every(s => s.at.every(a => a[0] === s.geo.r)) && c.reach >= 1.7 && near(c.points.front[2], -c.length / 2, 1e-9), 'a railway car stands on the rails: ' + c.style);
    const steam = plans.find(p => p.style === 'steam'); assert.ok(steam.rods && steam.parts.rods && steam.parts.mainRods && steam.sets[0].geo.spokes && steam.points.smoke[1] > 3 && steam.radius === steam.rods.r, 'a steam engine: spoked wheels, rods, a chimney to smoke from; its radius is its driving wheels\'');
    const van = plans.find(p => p.kind === 'train' && p.style === 'van'); assert.ok(near(van.points.roof[1], van.size.height, .01) && van.points.roof[0] === 0 && van.points.roof[2] === 0, 'a van\'s roof point is the top of its roof');
    // the goods train: wagons on leaf springs with spoked wheels; a guard's van (look-outs, an open end, two tail lamps); loads; a tank wagon's filler; smoke deflectors
    const cut = (p, n) => [p.body, ...Object.values(p.parts || {}).map(q => q.shape)].reduce((t, b) => t + (b.slots.get(n) || []).reduce((u, g) => u + g.attributes.position.count / 3, 0), 0), rail = n => plans.find(p => p.kind === 'train' && p.style === n);
    const guard = rail('guard'), open = rail('open'), flat = rail('flat'), tank = rail('tanker');
    assert.ok(R.RAIL.includes('guard') && guard.points.veranda[2] > 2.5 && guard.points.tail[2] > guard.points.veranda[2] && near(guard.points.roof[1], van.points.roof[1], 1e-9) && guard.size.height > guard.points.roof[1] + .4 && guard.size.width > van.size.width + .25 && cut(guard, 'tail') > 0 && cut(guard, 'glass') > 0 && cut(guard, 'boards') > cut(van, 'boards'), 'a guard\'s van: look-outs wider than a van, a stove pipe above its roof, an open end, tail lamps');
    for (const w of [van, guard, open, flat, tank]) assert.ok(w.sets.length === 1 && w.sets[0].geo.spokes === 9 && w.sets[0].at.length === 2 && cut(w, 'iron') > 2000, w.style + ': two spoked wheelsets under their springs and guards');
    const tarp = R.railcar('open', { load: 'tarp' }), coal = R.railcar('open', { load: 'coal' }), crates = R.railcar('flat', { load: 'crates' });
    assert.ok(!open.body.slots.has('canvas') && !open.body.slots.has('coal') && cut(tarp, 'canvas') > 200 && tarp.size.height > open.size.height + .4 && cut(coal, 'coal') > 500 && coal.size.height > open.size.height && !flat.body.slots.has('drum') && cut(crates, 'drum') > 300 && cut(crates, 'timber') > cut(flat, 'timber') && cut(flat, 'timber') > 0 && !crates.body.slots.has('wood') && crates.size.height > flat.size.height + .5, 'loads: canvas or coal in an open wagon, crates and drums on a flat one');
    for (const p of [tarp, coal, crates]) { const f = facts(all(p.body)); assert.ok(f.bad === 0 && near(f.lo[0], -f.hi[0], .25) && f.hi[0] - f.lo[0] <= p.size.width + .05, 'a loaded wagon: real numbers, its load inside its sides'); }
    assert.ok(near(tank.points.filler[1], tank.size.height, .05) && cut(tank, 'paint2') > 800 && tank.size.width < 2.7, 'a tank wagon: a round tank, its filler on top');
    const plain = rail('steam'), defl = R.railcar('steam', { deflectors: true }), tender = rail('tender');
    assert.ok(cut(defl, 'plates') > cut(plain, 'plates') && cut(plain, 'plates') > 0 && cut(plain, 'copper') > 0 && cut(plain, 'fire') > 0 && cut(plain, 'lamp') > 100 && defl.size.width <= plain.size.width + .01 && tender.body.slots.has('plates') && cut(tender, 'coal') > 300 && tender.sets[0].geo.spokes === 9, 'a steam engine: riveted plates, copper pipes, lamps, a fire; smoke deflectors when asked, no wider; a tender of coal');
    // a working engine (polished: false): bands and dome painted over, no bright rims, and not a triangle more; a tender runs on a wagon's wheels
    const worked = R.railcar('steam', { polished: false }), mean = g => { const a = g.attributes.color.array; let t = 0; for (const q of a) t += q; return t / a.length; }, bright = P.wheelsetGeo({ r: .46, spokes: 9 }), dim = P.wheelsetGeo({ r: .46, spokes: 9, dull: true });
    assert.ok(cut(worked, 'brass') < cut(plain, 'brass') - 100 && cut(worked, 'brass') > 0 && cut(worked, 'steel') < cut(plain, 'steel') && cut(worked, 'iron') > cut(plain, 'iron') && cut(worked, 'paint') > cut(plain, 'paint') && worked.sets.every(q => q.geo.dull) && plain.sets.every(q => !q.geo.dull) && R.railcar('van', { polished: false }).sets[0].geo.dull, 'polished: false paints a steam engine\'s dome and bands over and dulls every wheel');
    assert.ok(dim.attributes.position.count === bright.attributes.position.count && mean(dim) < mean(bright) * .75, 'dull wheels: the same triangles, darker (' + mean(dim).toFixed(3) + ' against ' + mean(bright).toFixed(3) + ')');
    assert.equal(JSON.stringify(tender.sets[0].geo), JSON.stringify(van.sets[0].geo), 'a tender on the wagons\' wheels (one shape, so one draw in a fused train)');
    for (const bt of plans.filter(p => p.kind === 'boat')) { const f = facts(all(bt.body)); assert.ok(near(f.lo[1], -bt.draft, .02) && f.hi[1] > .3, bt.style + ' floats: ' + f.lo[1].toFixed(2) + ' m below the water'); const bow = facts(all(bt.body).map(g => { const a = g.attributes.position.array, keep = []; for (let i = 0; i < a.length; i += 9) if (Math.max(a[i + 2], a[i + 5], a[i + 8]) < f.lo[2] + .25) keep.push(...a.subarray(i, i + 9)); const o = new THREE.BufferGeometry(); o.setAttribute('position', new THREE.BufferAttribute(new Float32Array(keep), 3)); o.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(keep.length), 3)); return o; }).filter(g => g.attributes.position.count)); assert.ok(bow.hi[0] - bow.lo[0] < bt.size.width * .45, bt.style + ': a bow at -z'); }
    for (const pl of plans.filter(p => p.kind === 'plane')) { const f = facts(all(pl.body)); assert.ok(near(f.hi[0] - f.lo[0], pl.size.width, pl.size.width * .1) && pl.props.every(n => pl.parts[n].shape.slots.has('blur')) && pl.gear > 1 && pl.points.pilot, pl.style + ': wings as wide as it says'); }
    // the working vehicles: liveries and flashing lamps, a fire engine's ladder; buses; bikes on their forks; helicopters' rotors
    const pol = plans.find(p => p.style === 'police'), amb = plans.find(p => p.style === 'ambulance'), taxi = plans.find(p => p.style === 'taxi'), fire = plans.find(p => p.style === 'fire');
    for (const w of [pol, amb, fire]) assert.ok(w.beacons.length >= 2 && w.beacons.every((q, i) => q.slot && w.points['beacon' + i] === q.at) && w.body.slots.has('beaconA') && w.body.slots.has('beaconB') && cut(w, 'paint2') > 50, w.style + ': a livery and lamps that flash');
    assert.ok(cut(taxi, 'sign') > 0 && !taxi.beacons.length && amb.size.height > 2.4 && pol.size.length < 5.3, 'a taxi\'s sign; an ambulance stands tall');
    assert.ok(fire.parts.turntable && fire.parts.ladder.on === 'turntable' && fire.points.tip.on === 'ladder' && fire.aim.turn === 'turntable' && fire.wheels.length === 6 && fire.points.crewL, 'a fire engine: a ladder on a turntable, crew seats, three axles');
    for (const bu of plans.filter(p => p.kind === 'bus')) assert.ok(bu.size.length > 10 && bu.wheels.length === 4 && bu.wheels[2].geo.dual && cut(bu, 'glass') > 400 && bu.points.door0 && bu.points.door0[0] > 1, bu.style + ': a bus, its doors on the kerb side');
    assert.ok(plans.find(p => p.style === 'double').size.height > 4.2 && S.bus({ side: 'left' }).points.door0[0] < -1, 'a double decker is tall; side: left puts the doors on the left');
    for (const bk of plans.filter(p => p.kind === 'bike')) assert.ok(bk.wheels.length === 2 && bk.wheels[0].on === 'fork' && bk.steer === 'fork' && bk.lean && bk.rake > .2 && bk.rake < .5 && bk.points.rider[1] > .7 && bk.points.barL.on === 'fork' && bk.size.width < 1, bk.style + ': a bike, its front wheel on raked forks');
    for (const h of plans.filter(p => p.kind === 'helicopter')) assert.ok(h.props.every(n => h.parts[n].shape.slots.has('blur')) && h.parts.rotor.rot[0] === -Math.PI / 2 && h.rotor > 3.5 && h.points.pilot[1] > .5 && h.gear === 0, h.style + ': a helicopter, its rotor level over it');
    assert.ok(ms < 4000, 'every plan in ' + ms.toFixed(0) + ' ms');
    // the made vehicle: its parts move as asked; a copy shares its shapes
    const v = vehicle('car', { style: 'saloon', seed: 3 }), w = v.twin();
    assert.ok(v.isGroup && v.kind === 'car' && v.style === 'saloon' && v.wheels.length === 4 && v.tris > 5000 && v.points.driver.isObject3D && v.size.length > 4 && w !== v && w.shell.children[0].geometry === v.shell.children[0].geometry && w.wheels[0] !== v.wheels[0] && vehicle('car', { style: 'saloon', seed: 3 }).shell.children[0].material === v.shell.children[0].material, 'a car, and its twin sharing its shapes');
    v.roll(1); assert.ok(near(v.wheels[0].rotation.x, -1 / v.radius, 1e-9) && w.wheels[0].rotation.x === 0, 'a metre forward turns its wheels (not its twin\'s)');
    v.steer(.3); assert.ok(v.wheels[0].rotation.y === -.3 && v.wheels[1].rotation.y === -.3 && v.wheels[2].rotation.y === 0, 'the front wheels steer');
    assert.ok(v.wheels.every(q => q.width > .12 && q.width < .35 && q.radius > .25) && v.belts === undefined && w.wheels[0].width === v.wheels[0].width, 'each wheel says how wide it is (for the track it leaves: gs.outdoors.Marks)');
    for (let i = 0; i < 60; i++) v.move(1 / 60, 12, { steer: 1 }); assert.ok(near(v.wheels[2].rotation.x, -(1 + 12) / v.radius, 1e-6) && near(v.wheels[0].rotation.y, -.55, .01) && v.shell.rotation.z > .02, 'move(): rolls, steers, and the body rolls outwards in the turn');
    const ch = v.chassis({ power: 9 }); assert.ok(ch.wheels.length === 4 && ch.wheels[0] === v.wheels[0] && near(ch.l, v.wheelbase + v.radius * 1.8, 1e-9) && near(ch.w, v.track + .1, 1e-9) && ch.radius === v.radius && ch.power === 9 && v.shell.position.y < -.5, 'chassis(): what World3D.vehicle wants');
    // on gs.physics3d springs: its own wheels stand on the road and turn; a sensor in the way (a pickup, a goal) does not lift it; the world can be freed after
    {
      const { World3D, loadPhysics3D } = await import('../../src/kit/physics3d.js'); await loadPhysics3D();
      const pw = new World3D({ gravity: -9.81 }); pw.floor(0); pw.box(null, 8, 1, 8, { at: { x: 0, y: .6, z: 0 }, fixed: true, sensor: true });
      const pc = vehicle('car', { style: 'hatch' }), hold = new THREE.Scene(); hold.add(pc); const drv = pw.vehicle(pc, pc.chassis({ at: { x: 0, y: 1.2, z: 0 } })), wy = () => { pc.updateMatrixWorld(true); return pc.wheels.map(q => q.getWorldPosition(new THREE.Vector3()).y); };
      for (let i = 0; i < 90; i++) pw.step(1 / 60); const stood = wy(), low = new THREE.Box3().setFromObject(pc.shell).min.y;
      assert.ok(drv.grounded && stood.every(y => near(y, pc.radius, .05)) && low > .08 && low < .3, 'a car on springs stands on the road, through a sensor: wheels at ' + stood.map(y => y.toFixed(2)) + ', its floor ' + low.toFixed(2) + ' m up');
      for (let i = 0; i < 150; i++) { drv.drive(1, .4); pw.step(1 / 60); } const ran = wy();
      assert.ok(drv.speed > 3 && !drv.upsideDown && pc.position.z < -2 && Math.abs(pc.position.x) > .2 && ran.every(y => near(y, pc.radius, .08)) && Math.abs(pc.wheels[0].rotation.x) > 1 && Math.abs(pc.wheels[0].rotation.y) > .05 && pc.wheels[2].rotation.y === 0, 'and drives and steers on them: ' + drv.speed.toFixed(1) + ' m/s');
      assert.doesNotThrow(() => pw.free(), 'a world with a car in it can be freed');
    }
    let bad = null; try { vehicle('car', { style: 'hovercraft' }); } catch (e) { bad = e; } assert.ok(/no car called 'hovercraft'/.test(bad?.message)); bad = null; try { vehicle('sled'); } catch (e) { bad = e; } assert.ok(/no vehicle 'sled'/.test(bad?.message), 'what it does not know is an error that names what it does');
    assert.deepEqual(Object.keys(vehicle.kinds), ['car', 'truck', 'tank', 'bus', 'bike', 'train', 'boat', 'plane', 'helicopter']);
    // a bike: its forks steer, it leans into a turn with the speed, and on gs.physics3d springs it stays upright and leans as it turns
    {
      const bk = vehicle('bike', { style: 'road' }); bk.steer(.2); assert.ok(bk.parts.fork.rotation.y === -.2 && bk.wheels[0].parent === bk.parts.fork && bk.wheels[1].parent === bk.shell, 'a bike: the front wheel turns with the forks');
      for (let i = 0; i < 90; i++) bk.move(1 / 60, 12, { steer: .3 }); assert.ok(bk.lean > .3 && bk.shell.rotation.z < -.3 && near(bk.shell.rotation.z, -bk.lean, 1e-9), 'and leans into a right turn: ' + bk.lean.toFixed(2));
      for (let i = 0; i < 90; i++) bk.move(1 / 60, 2, { steer: .3 }); assert.ok(bk.lean < .2, 'less, slowly: ' + bk.lean.toFixed(2));
      const { World3D, loadPhysics3D } = await import('../../src/kit/physics3d.js'); await loadPhysics3D();
      const pw = new World3D({ gravity: -9.81 }); pw.floor(0); const mb = vehicle('bike', { style: 'sport' }), hold = new THREE.Scene(); hold.add(mb);
      const ride = pw.vehicle(mb, mb.chassis({ at: { x: 0, y: 1, z: 0 }, power: 8 })); for (let i = 0; i < 60; i++) pw.step(1 / 60);
      assert.ok(ride.bike && ride.grounded && !ride.fallen, 'a bike on springs stands');
      for (let i = 0; i < 180; i++) { ride.drive(1, i > 90 ? .5 : 0); pw.step(1 / 60); }
      const up = new THREE.Vector3(0, 1, 0).applyQuaternion(mb.quaternion);
      assert.ok(ride.speed > 6 && !ride.fallen && up.y > .95 && mb.lean > .15 && Math.abs(mb.position.x) > .5, 'and rides, turns and leans into the turn: ' + ride.speed.toFixed(1) + ' m/s, leaning ' + mb.lean.toFixed(2) + ', upright ' + up.y.toFixed(3));
      pw.box(null, 4, 3, 1, { at: { x: mb.position.x - Math.sin(mb.rotation.y) * 4, y: 1.5, z: mb.position.z - Math.cos(mb.rotation.y) * 4 }, fixed: true });
      ride.fallAt = 2; for (let i = 0; i < 120; i++) { ride.drive(1, 0); pw.step(1 / 60); } assert.ok(ride.fallen, 'into a wall: it goes over');
      ride.rightUp(); assert.ok(!ride.fallen, 'rightUp() stands it up again'); pw.free();
      // a police car's lamps flash in turn, its own; a fire engine's ladder lifts within its stops
      const pc = vehicle('car', { style: 'police' }), twin = pc.twin(), lens = (v, n) => v.shell.children.find(m => m.name === n).material;
      assert.ok(pc.beacons.length === 2 && !pc.sirenOn && lens(pc, 'beaconA') !== lens(twin, 'beaconA') && lens(pc, 'beaconA').emissiveIntensity < .1, 'a police car: its own lamps, dark');
      pc.siren(true); const seen = { A: 0, B: 0, both: 0 }; for (let i = 0; i < 96; i++) { pc.update(1 / 60); const a = pc.beacons[0].on, b = pc.beacons[1].on; if (a) seen.A++; if (b) seen.B++; if (a && b) seen.both++; }
      assert.ok(seen.A > 10 && seen.B > 10 && seen.both === 0 && lens(twin, 'beaconA').emissiveIntensity < .1, 'siren(): blue, then red, never both: ' + JSON.stringify(seen));
      pc.siren(false); assert.ok(!pc.beacons.some(q => q.on) && lens(pc, 'beaconB').emissiveIntensity < .1, 'and off');
      const fe = vehicle('truck', { style: 'fire' }); fe.aim(.6, 3); assert.ok(fe.parts.turntable.rotation.y === .6 && fe.parts.ladder.rotation.x === 1.25 && fe.beacons.length === 4, 'a fire engine\'s ladder turns and lifts, to its stop');
      const hc = vehicle('helicopter', { style: 'medic' }); for (let i = 0; i < 120; i++) hc.move(1 / 60, 0, { power: 1 }); assert.ok(hc.parts.rotor.rotation.z > 20 && hc.parts.tail.rotation.z > 20 && hc.parts.rotor.children.find(m => m.name === 'blur').visible, 'a helicopter\'s rotors spin up into a blur');
    }
    // a car's doors hang on their hinges and open; its steering wheel turns with its wheels; people get in, sit at the wheel, get out and are pulled out
    {
      const { skeleton } = await import('../../src/kit/models/human.js'), { Reactions } = await import('../../src/kit/reactions.js'), wp = o => o.getWorldPosition(new THREE.Vector3());
      const sal = vehicle('car', { style: 'saloon' }), sp = vehicle('car', { style: 'sports' }), van = vehicle('car', { style: 'van' }), jp = vehicle('car', { style: 'jeep' }), shut = vehicle('car', { style: 'saloon', doors: false });
      assert.deepEqual(sal.doors.map(d => d.name), ['doorL', 'doorR', 'backL', 'backR'], 'a saloon: four doors');
      assert.ok(sp.doors.length === 2 && van.doors.filter(d => d.slide).length === 2 && !jp.doors && !shut.doors && Object.keys(shut.parts).join() === 'steering', 'a sports car two; a van\'s back doors slide; a jeep none; doors: false keeps them in the body');
      assert.ok(sal.seats.driver.door === 'doorL' && sal.seats.passenger.door === 'doorR' && sal.seats.backL.door === 'backL' && sal.seats.driver.steer && !sal.seats.passenger.steer, 'each seat its door');
      // (shut, a door is just where the body was: its meshes, hung on the hinge, put back by the hinge)
      sal.updateMatrixWorld(true); const dl = sal.parts.doorL, paint = dl.children.find(m => m.name === 'paint'), bb = paint.geometry.boundingBox || (paint.geometry.computeBoundingBox(), paint.geometry.boundingBox);
      assert.ok(paint && dl.children.some(m => m.name === 'glass') && dl.children.some(m => m.name === 'lining') && dl.children.some(m => m.name === 'trim') && bb.min.x < -.8 && bb.max.z - bb.min.z > 1, 'a door: its paint, glass, card and handle (in its paint, the hollow behind it black trim), on the car\'s left');
      const corner = new THREE.Vector3(bb.min.x, bb.max.y, bb.max.z).applyMatrix4(paint.matrixWorld), c0 = corner.clone();
      sal.open('driver'); for (let i = 0; i < 40; i++) sal.update(1 / 60); sal.updateMatrixWorld(true); corner.set(bb.min.x, bb.max.y, bb.max.z).applyMatrix4(paint.matrixWorld);
      assert.ok(sal.door('doorL').open === 1 && dl.rotation.y < -1 && corner.x < c0.x - .6 && sal.door('doorR').open === 0, 'open(\'driver\'): the driver\'s door swings out on its front edge: ' + corner.x.toFixed(2));
      let slam = 0; sal.shut('all'); for (let i = 0; i < 40; i++) { sal.update(1 / 60); if (sal.door('doorL').slammed) slam++; } assert.ok(slam === 1 && dl.rotation.y === 0, 'shut: slammed once');
      van.open('backR'); for (let i = 0; i < 90; i++) van.update(1 / 60); assert.ok(van.parts.backR.position.z - van.door('backR').at.z > .9 && van.parts.backR.position.x > van.door('backR').at.x, 'a van\'s side door comes out and slides back');
      sal.steer(.3); assert.ok(sal.parts.steering.rotation.z < -1, 'the wheel turns with the steering');
      // the damage reaches the doors: a dent there bends the door's own paint
      const pv = paint.geometry.attributes.position.array.slice(); const dent = new THREE.Vector3(-.9, .65, -.2); sal.updateMatrixWorld(true); sal.dent(sal.localToWorld(dent.clone()), { power: 1 });
      const pa = paint.geometry.attributes.position.array; let bent = 0; for (let i = 0; i < pa.length; i++) bent = Math.max(bent, Math.abs(pa[i] - pv[i])); assert.ok(bent > .03 && sal.damage.dents === 1, 'a dent in a door: ' + bent.toFixed(3));
      // in, sat, out
      const scene = new THREE.Group(), car = vehicle('car', { style: 'saloon' }); scene.add(car); car.position.set(10, 0, 5); car.rotation.y = .7;
      const me = skeleton({ seed: 1 }); scene.add(me); me.position.set(7, 0, 9);
      const go = car.enter(me); let steps = [], opened = false;
      for (let i = 0; i < 900 && !go.done; i++) { car.update(1 / 60); if (steps.at(-1) !== go.step) steps.push(go.step); if (car.door('doorL').open > .9) opened = true; }
      assert.deepEqual(steps.slice(0, 4), ['walk', 'open', 'in', 'close'], 'enter: walk, open, in, close: ' + steps);
      car.updateMatrixWorld(true);
      const hips = wp(me.rig.parts.hips), seat = wp(car.points.driver);
      assert.ok(go.done && opened && me.vehicle === car && me.seat === 'driver' && car.who('driver') === me && me.parent === car.shell && car.door('doorL').open === 0 && hips.distanceTo(seat) < .16 && me.rig.state === 'drive', 'sat at the wheel, hips on the cushion, the door shut: ' + hips.distanceTo(seat).toFixed(2));
      const hand = wp(me.bones.handL), rimL = wp(car.parts.steering); assert.ok(hand.distanceTo(rimL) < .3, 'a hand on the wheel: ' + hand.distanceTo(rimL).toFixed(2));
      const out = car.exit(); for (let i = 0; i < 600 && !out.done; i++) car.update(1 / 60);
      assert.ok(out.done && me.parent === scene && !me.vehicle && car.who('driver') === null && Math.abs(me.rotation.x) < 1e-6 && wp(me).distanceTo(wp(car)) > 1.2 && wp(me).distanceTo(wp(car)) < 3 && car.door('doorL').open === 0, 'exit: out, beside it, the door shut, theirs again');
      // pulled out: the one at the wheel goes down (by their Reactions), the one who pulled sits there
      const them = skeleton({ seed: 2 }); scene.add(them); car.putIn(them); const react = new Reactions(them, { world: false, link: false }); them.react = react;
      const pull = car.pull('driver', me); let downAt = -1;
      for (let i = 0; i < 900 && !pull.done; i++) { car.update(1 / 60); if (them.parent === scene) { them.rig.update(1 / 60); react.update(1 / 60); if (downAt < 0 && react.busy) downAt = i; } }
      assert.ok(pull.done && pull.thrown === them && downAt > 0 && them.parent === scene && !them.vehicle && car.who('driver') === me && wp(them).distanceTo(wp(car)) > 1.2, 'pull: thrown out and down, and the puller at the wheel');
      // astride a motorbike, from its left: hands on the bars
      const bk = vehicle('bike', { style: 'road' }), rider = skeleton({ seed: 3 }); scene.add(bk, rider); rider.position.set(-2, 0, 1);
      const mount = bk.enter(rider); for (let i = 0; i < 600 && !mount.done; i++) bk.update(1 / 60); bk.updateMatrixWorld(true);
      assert.ok(mount.done && bk.who('rider') === rider && rider.rig.state === 'ride' && wp(rider.rig.parts.hips).distanceTo(wp(bk.points.rider)) < .16, 'on a bike: astride it, on the saddle');   // (hands go on the bars where the person has touch(): a sculpted one)
      assert.throws(() => car.enter(skeleton(), { seat: 'boot' }), /no seat 'boot'/);
    }
    // a crash: health that runs down hit by hit, smoke, then fire, then a blast; tyres that burst; doors and bumpers loose, then off
    {
      const { World3D, loadPhysics3D } = await import('../../src/kit/physics3d.js'); await loadPhysics3D();
      const scene = new THREE.Scene(), car = vehicle('car', { style: 'saloon' }), wp = o => o.getWorldPosition(new THREE.Vector3()); scene.add(car); car.updateMatrixWorld(true);
      const seen = []; for (const ev of ['smoke', 'fire', 'blow', 'burst', 'off']) car.on(ev, () => seen.push(ev));
      assert.ok(car.health === 1 && car.engine === 1 && !car.wrecked && car.tyres.length === 4 && car.parts.bumperF && car.parts.bumperR, 'a car starts whole: health, its engine, four tyres, bumpers of its own');
      car.hit(new THREE.Vector3(.95, .6, .3), { power: .8 }); assert.ok(car.health < .9 && car.health > .8 && car.door('doorR').part.rotation.y === 0, 'a knock takes some health: ' + car.health.toFixed(2));
      // a tyre right where a sharp hit lands bursts; the wheel sits lower and smaller
      const w0 = wp(car.wheels[1]); car.hit(w0.clone().add(new THREE.Vector3(.1, 0, 0)), { power: .6 });
      assert.ok(car.tyres[1].flat && !car.tyres[0].flat && car.wheels[1].children[0].scale.y < .9 && seen.includes('burst'), 'a shot at its tyre: flat');
      // a door hit hard hangs loose and swings; hit again it comes off and falls to the road
      const door = car.parts.doorR, dc = new THREE.Vector3(); door.children[0].geometry.computeBoundingSphere(); door.children[0].localToWorld(dc.copy(door.children[0].geometry.boundingSphere.center));
      car.hit(dc, { power: 1 }); let swung = 0; for (let i = 0; i < 60; i++) { car.update(1 / 60); swung = Math.max(swung, Math.abs(door.rotation.y)); }
      assert.ok(swung > .1 && door.parent !== scene && car.door('doorR').gone !== true, 'hit hard: the door hangs loose and swings open: ' + swung.toFixed(2));
      car.hit(dc, { power: 1 }); for (let i = 0; i < 120; i++) car.update(1 / 60);
      assert.ok(door.parent === scene && car.door('doorR').gone && seen.includes('off') && wp(door).y < .4, 'hit again: off, lying in the road at ' + wp(door).y.toFixed(2));
      car.open('all'); for (let i = 0; i < 30; i++) car.update(1 / 60); assert.ok(door.parent === scene, 'a door that came off is not opened');
      // more hits: smoke, black smoke, then fire, which blows it up when its fuse runs out
      assert.ok(car.health > .4 && car.health < .55 && seen.includes('smoke') && !car.burning, 'four hard knocks: smoking, ' + car.health.toFixed(2)); car.harm(.1); assert.ok(car.health <= .55 && seen.includes('smoke') && car.engine < 1 && !car.burning, 'smoking: ' + car.health.toFixed(2) + ', its engine ' + car.engine.toFixed(2));
      car.harm(.4); assert.ok(car.burning && seen.includes('fire'), 'on fire');
      car.putOut(); assert.ok(!car.burning && car.health > .12, 'putOut(): it smokes on');
      car.harm(.2); let t = 0; while (!car.wrecked && t < 12) { car.update(1 / 30); t += 1 / 30; }
      assert.ok(car.wrecked && seen.includes('blow') && t > 4 && car.engine === 0 && car.health === 0, 'and blows up when the fire has burnt ' + t.toFixed(1) + ' s');
      const glass = []; car.traverse(m => { if (m.isMesh && m.name === 'glass') glass.push(m); }); const paint = car.shell.children.find(m => m.name === 'paint');
      assert.ok(glass.every(m => !m.visible) && paint.material.color.getHex() < 0x303030 && car.tyres.every(q => q.flat), 'a burnt-out shell: its glass gone, its paint black, its tyres flat');
      car.mend(); assert.ok(car.health === 1 && !car.wrecked && door.parent !== scene && !car.door('doorR').gone && glass.every(m => m.visible) && car.tyres.every(q => !q.flat) && paint.material.color.getHex() > 0x303030, 'mend(): as new, its door back on');
      // on gs.physics3d: a flat tyre sits low and grips less; a wreck has no pull; a part that comes off is a body that lands
      const pw = new World3D({ gravity: -9.81 }); pw.floor(0); const pc = vehicle('car', { style: 'hatch' }), hold = new THREE.Scene(); hold.add(pc);
      const drv = pw.vehicle(pc, pc.chassis({ at: { x: 0, y: 1.2, z: 0 } })); for (let i = 0; i < 60; i++) pw.step(1 / 60);
      assert.ok(drv.top > 30 && drv.top < 60 && drv.steerFade > 0, 'chassis(): a car\'s top speed and how its steering fades: ' + drv.top);
      const tilt = () => { pc.updateMatrixWorld(true); return new THREE.Vector3(1, 0, 0).applyQuaternion(pc.quaternion).y; }, before = tilt();
      pc.burst(1); for (let i = 0; i < 60; i++) pw.step(1 / 60); assert.ok(tilt() < before - .01, 'a flat front right tyre: it sits lower on that side: ' + tilt().toFixed(3));
      pc.mend(); for (let i = 0; i < 60; i++) pw.step(1 / 60); pc.blow(); for (let i = 0; i < 120; i++) { drv.drive(1, 0); pw.step(1 / 60); pc.update(1 / 60); }
      assert.ok(Math.abs(drv.speed) < 2, 'a wreck does not drive: ' + drv.speed.toFixed(2));
      pw.free();
      // the handbrake: the back steps out in a turn
      const hw = new World3D({ gravity: -9.81 }); hw.floor(0); const hc = vehicle('car', { style: 'saloon' }), h2 = new THREE.Scene(); h2.add(hc); const hd = hw.vehicle(hc, hc.chassis({ at: { x: 0, y: 1.2, z: 0 } }));
      for (let i = 0; i < 150; i++) { hd.drive(1, 0); hw.step(1 / 60); } let spinWith = 0; for (let i = 0; i < 40; i++) { hd.drive(0, 1, false, true); hw.step(1 / 60); spinWith = Math.max(spinWith, Math.abs(hd.chassis.body.angvel().y)); }
      assert.ok(spinWith > 1, 'handbrake in a turn: it slides round, ' + spinWith.toFixed(2) + ' rad/s'); hw.free();
    }
    // street props a car knocks over: a lamp post leaves the still body and falls; the car carries on; mend() stands it up again
    {
      const { World3D, loadPhysics3D } = await import('../../src/kit/physics3d.js'); await loadPhysics3D(); const { Props } = await import('../../src/kit/props.js');
      const pw = new World3D({ gravity: -9.81 }); pw.floor(0); const scene = new THREE.Scene(), pr = new Props(scene);
      pr.kind('lamp', new THREE.CylinderGeometry(.08, .1, 5, 8).translate(0, 2.5, 0), new THREE.MeshStandardMaterial()); pr.add('lamp', 0, 0, -10); pr.add('lamp', 3, 0, -10);
      pr.solid(pw, 'lamp', { shape: 'trunk', r: .1, knock: 6, density: .8 });
      const pc = vehicle('car', { style: 'saloon' }); scene.add(pc); const drv = pw.vehicle(pc, pc.chassis({ at: { x: 0, y: 1, z: 0 } }));
      let top = 0; for (let i = 0; i < 240; i++) { drv.drive(1, 0); pw.step(1 / 60); top = Math.max(top, drv.speed); if (pc.position.z < -13) break; }
      const m = new THREE.Matrix4(); pr.kinds.get('lamp').mesh.getMatrixAt(0, m); const up = new THREE.Vector3(0, 1, 0).transformDirection(m);
      assert.ok(pr.kinds.get('lamp').solid.knocked.has(0) && !pr.kinds.get('lamp').solid.knocked.has(1) && pc.position.z < -11 && drv.speed > top * .5, 'a car through a lamp post at ' + top.toFixed(1) + ' m/s knocks it over and carries on at ' + drv.speed.toFixed(1));
      for (let i = 0; i < 90; i++) pw.step(1 / 60); pr.kinds.get('lamp').mesh.getMatrixAt(0, m); up.set(0, 1, 0).transformDirection(m);
      assert.ok(up.y < .8, 'the post goes over: ' + up.y.toFixed(2));
      pr.mend(); pr.kinds.get('lamp').mesh.getMatrixAt(0, m); up.set(0, 1, 0).transformDirection(m); assert.ok(up.y > .99 && !pr.kinds.get('lamp').solid.knocked.size && pr.kinds.get('lamp').solid.body.colliders.has(0), 'mend(): stood up and solid again');
      pw.free();
    }
    // a tank: tracks run with the distance (each side its own), the turret turns, the gun lifts within its stops
    const tk = vehicle('tank'), links = tk.shell.children.find(m => m.name === 'tracks'), m0 = new THREE.Matrix4(), m1 = new THREE.Matrix4(); links.getMatrixAt(0, m0);
    tk.roll(.07, 0); links.getMatrixAt(0, m1); const moved = Math.hypot(m1.elements[13] - m0.elements[13], m1.elements[14] - m0.elements[14]); links.getMatrixAt(links.count / 2, m1); links.getMatrixAt(links.count / 2, m0);
    assert.ok(links.isInstancedMesh && near(moved, .07, .002) && m0.equals(m1) && !tk.chassis, 'a tank\'s left track runs 7 cm; its right stays');
    assert.ok(tk.wheels.length === 0 && tk.belts.x > .8 && tk.belts.x < tk.size.width / 2 && tk.belts.width > .3 && tk.belts.width < .8, 'and it says where its two belts run, and how wide');
    tk.aim(.5, 2); assert.ok(tk.parts.turret.rotation.y === .5 && tk.parts.gun.rotation.x === .45 && tk.parts.gun.parent === tk.parts.turret && tk.points.muzzle.parent === tk.parts.gun);
    tk.updateMatrixWorld(true); const mz = tk.points.muzzle.getWorldPosition(new THREE.Vector3()); assert.ok(mz.x < -.5 && mz.y > 2.4 && mz.z < -1, 'the muzzle is where the gun points: ' + mz.toArray().map(q => q.toFixed(2)));
    // a train: cars coupled nose to tail, laid along a track so each sits between its own wheels
    const tr = vehicle('train', { style: 'diesel', cars: ['coach', 'coach'] }), len = tr.cars.reduce((t, c) => t + c.length, 0);
    assert.ok(tr.cars.length === 3 && near(tr.length, len, 1e-9) && near(tr.cars[0].position.z, -len / 2 + tr.cars[0].length / 2, 1e-9) && near(tr.cars[1].position.z - tr.cars[0].position.z, (tr.cars[0].length + tr.cars[1].length) / 2, 1e-9) && tr.cars[1].shell.children[0].geometry === tr.cars[2].shell.children[0].geometry, 'a train: three cars coupled');
    const Rr = 60, track = s => ({ x: Rr * (1 - Math.cos(s / Rr)), y: s * .02, z: -Rr * Math.sin(s / Rr) }); tr.along(track, 100);
    for (const c of tr.cars) { const mid = track(100 - c.back); assert.ok(Math.hypot(c.position.x - mid.x, c.position.z - mid.z) < c.reach * c.reach / (2 * Rr) + .02 && near(c.rotation.x, .02, .003) && near(c.rotation.y, -(100 - c.back) / Rr, .01), 'each car on the curve, turned along it, tipped with the slope'); }
    tr.roll(2); const wm = new THREE.Matrix4(); tr.cars[0].children.find(m => m.name === 'wheels').getMatrixAt(0, wm); assert.ok(near(Math.atan2(wm.elements[6], wm.elements[5]), -2 / .5 + 2 * Math.PI, 1e-4) || near(Math.atan2(wm.elements[6], wm.elements[5]), -2 / .5, 1e-4), 'its wheels turn with the distance');
    // wagons given as { style, colour, load }: each its own boards in its own colour; a wagon by itself takes the train's; one it does not know is an error
    const gt = vehicle('train', { style: 'diesel', cars: [{ style: 'van', colour: '#6b3024' }, 'van', { style: 'van', colour: '#6b3024' }] }), boards = c => c.shell.children.find(m => m.name === 'boards').material;
    assert.ok(gt.cars.length === 4 && boards(gt.cars[1]).color.getHexString() === '6b3024' && boards(gt.cars[2]).color.getHexString() === '8a6a44' && boards(gt.cars[3]) === boards(gt.cars[1]) && gt.cars[1].points.roof.isObject3D && near(gt.length, gt.cars[0].length + 3 * 9.1, 1e-9), 'a train: a wagon in a colour of its own, bare boards on the one beside it');
    const lone = vehicle('train', { style: 'van', colour: '#20405a' }); assert.ok(lone.cars.length === 1 && boards(lone.cars[0]).color.getHexString() === '20405a' && lone.twin().cars[0].shell.children[0].geometry === lone.cars[0].shell.children[0].geometry, 'a wagon by itself takes the colour given to the train');
    bad = null; try { vehicle('train', { style: 'diesel', cars: [{ style: 'sled' }] }); } catch (e) { bad = e; } assert.ok(/no train called 'sled'/.test(bad?.message), 'a wagon it does not know, given as an object');
    // a train that keeps to a straight line (fuse: true): one mesh a kind of surface, every wheelset of one shape in one draw; the cars stay for their points and rods
    {
      const GOODS = { style: 'steam', colour: '#1d1e20', deflectors: true, lit: true, cars: [{ style: 'van', colour: '#6b3024' }, { style: 'open', load: 'tarp', colour: '#565c50' }, { style: 'tanker', colour: '#2e3235' }, { style: 'flat', load: 'crates' }, { style: 'guard', colour: '#565b5e' }] };
      const loose = vehicle('train', GOODS), fz = vehicle('train', { ...GOODS, fuse: true }), own = ['lamp', 'tail', 'fire'];
      const draws = t => { let n = 0; t.traverse(m => { if (m.isMesh) n++; }); return n; }, count = t => { let n = 0; t.traverse(m => { if (m.isMesh) n += (m.geometry.index ? m.geometry.index.count : m.geometry.attributes.position.count) / 3 * (m.isInstancedMesh ? m.count : 1); }); return n; };
      const box = t => { t.updateMatrixWorld(true); const b = new THREE.Box3(); t.traverse(m => { if (m.isMesh && !m.isInstancedMesh) { m.geometry.computeBoundingBox(); b.union(m.geometry.boundingBox.clone().applyMatrix4(m.matrixWorld)); } }); return [...b.min.toArray(), ...b.max.toArray()]; };
      assert.ok(fz.fused && !loose.fused && draws(loose) >= 50 && draws(fz) <= 18 && count(fz) === count(loose) && fz.tris === loose.tris, 'a fused train: ' + draws(loose) + ' draws down to ' + draws(fz) + ', the same ' + count(fz) + ' triangles');
      assert.ok(box(fz).every((q, i) => near(q, box(loose)[i], 1e-4)), 'and the same shape in the same place');
      assert.ok(fz.cars.length === 7 && fz.cars.every((c, i) => c.position.z === loose.cars[i].position.z && !c.children.some(m => m.name === 'wheels') && !c.shell.children.some(m => m.isMesh)) && fz.points === fz.cars[0].points && fz.cars[2].points.roof.getWorldPosition(new THREE.Vector3()).distanceTo(loose.cars[2].points.roof.getWorldPosition(new THREE.Vector3())) < 1e-9 && fz.cars[6].points.tail.isObject3D, 'its cars keep their places and points, without meshes of their own');
      const plainOnes = fz.shell.children.filter(m => !own.includes(m.name));
      assert.ok(plainOnes.length >= 4 && plainOnes.every(m => m.material.vertexColors && m.material.color.getHex() === 0xffffff && m.geometry.attributes.color && m.castShadow) && own.every(n => fz.shell.children.filter(m => m.name === n).length === 1), 'colours in the corners of white materials; one mesh each for lamps, tail lamps and the fire');
      const wheelsOf = t => t.children.filter(m => m.name === 'wheels'), ws = wheelsOf(fz), each = n => { let k = 0; n.traverse(m => { if (m.isInstancedMesh) k += m.count; }); return k; };
      assert.ok(ws.length === 3 && each(fz) === each(loose) && ws.some(m => m.count === 13), 'three shapes of wheelset (drivers, carrying, wagons with the tender): ' + ws.map(m => m.count));
      fz.roll(2); loose.roll(2); const wm2 = new THREE.Matrix4(), turned = ws.map((m, i) => { m.getMatrixAt(0, wm2); return Math.atan2(wm2.elements[6], wm2.elements[5]); });
      assert.ok(new Set(turned.map(a => a.toFixed(3))).size >= 2 && turned.every(a => Math.abs(a) > .01) && fz.cars[0].parts.rods.position.distanceTo(loose.cars[0].parts.rods.position) < 1e-12 && fz.cars[0].parts.rods.position.y !== vehicle('train', GOODS).cars[0].parts.rods.position.y, 'roll(): every wheel turns for its own size, the rods go round');
      fz.move(.5, 4); assert.ok(near(fz.cars[0].parts.rods.position.y, loose.roll(4).cars[0].parts.rods.position.y, 1e-12), 'move() carries on from there');
      bad = null; try { fz.along(s => ({ x: 0, y: 0, z: -s }), 10); } catch (e) { bad = e; } assert.ok(/straight line/.test(bad?.message), 'along() says a fused train keeps to a straight line');
      const tw = fz.twin(), lampOf = t => t.shell.children.find(m => m.name === 'lamp');
      assert.ok(tw !== fz && tw.fused && tw.shell.children.every((m, i) => m.geometry === fz.shell.children[i].geometry && m.material === fz.shell.children[i].material) && wheelsOf(tw)[0] !== ws[0] && wheelsOf(tw)[0].geometry === ws[0].geometry, 'a twin shares its shapes and has wheels of its own');
      const litM = lampOf(fz).material; fz.lights(false); assert.ok(lampOf(fz).material !== litM && !(lampOf(fz).material.emissiveIntensity > 0 && lampOf(fz).material.emissive.getHex()) && lampOf(tw).material === litM, 'lights(false) puts its lamps out, not its twin\'s'); fz.lights(true); assert.equal(lampOf(fz).material, litM);
      const red = new THREE.Color('#6b3024'), rv = vehicle('train', { style: 'van', colour: '#6b3024', wear: false, fuse: true }), has = rv.shell.children.some(m => { const a = m.geometry.attributes.color?.array; if (!a) return false; for (let i = 0; i < a.length; i += 3) if (near(a[i], red.r, 1e-4) && near(a[i + 1], red.g, 1e-4) && near(a[i + 2], red.b, 1e-4)) return true; return false; });
      assert.ok(has && rv.cars.length === 1 && draws(rv) < draws(vehicle('train', { style: 'van', colour: '#6b3024', wear: false })), 'a fused wagon carries its paint in its corners');
      const dark = vehicle('train', { ...GOODS, polished: false, fuse: true }); assert.ok(draws(dark) <= draws(fz) && wheelsOf(dark).every(m => !ws.some(q => q.geometry === m.geometry)), 'a working engine, fused: dull wheels of its own');
    }
    // a plane: its propeller turns, then blurs; a patrol boat's radar goes round
    const pl = vehicle('plane'), blades = pl.parts.prop.children.find(m => m.name !== 'blur'), blur = pl.parts.prop.children.find(m => m.name === 'blur');
    assert.ok(blades.visible && !blur.visible && pl.gear > 1.5 && pl.sit > 0); for (let i = 0; i < 120; i++) pl.move(1 / 60, 50); assert.ok(!blades.visible && blur.visible && pl.parts.prop.rotation.z > 20 && pl.wheels[0].rotation.x === 0, 'a propeller spins up into a blur; wheels in the air keep still');
    const pb = vehicle('boat', { style: 'patrol' }); pb.move(.5, 6, { steer: 1 }); assert.ok(pb.parts.radar.rotation.y > 1 && pb.draft > 1 && pb.parts.gun && pb.aim(.2, .1).parts.turret.rotation.y === .2);
    // cars up close: a closed car's inside behind see-through glass (none asked for: dark glass), the paint and glass looks
    const { lookOf } = await import('../../src/kit/models/vehicle-looks.js');
    const slot = (car, n) => car.shell.children.find(m => m.name === n), IN = ['lining', 'liner', 'carpet', 'dash', 'dials', 'seat'];
    const sal = vehicle('car', { style: 'saloon', seed: 3 }), shut = vehicle('car', { style: 'saloon', seed: 3, inside: false });
    assert.ok(IN.every(n => slot(sal, n)) && slot(sal, 'glass').material.transparent && lookOf(slot(sal, 'glass').material).gsCgA.value.z > 0 && lookOf(slot(sal, 'paint').material)
      && !IN.some(n => slot(shut, n)) && !slot(shut, 'glass').material.transparent && shut.tris < sal.tris && !slot(vehicle('car', { style: 'jeep' }), 'lining'),
      'a closed car has seats, a dashboard and door cards behind see-through glass; inside: false, or an open car, has none');
    // dirt and wet on the car's own materials (its twins keep theirs)
    const dc = vehicle('car', { style: 'saloon', seed: 3 }), dPaint = slot(dc, 'paint'), dGlass = slot(dc, 'glass');
    dc.dirt(.5).wet(1);
    assert.ok(lookOf(dPaint.material).gsCpA.value.y === .5 && near(lookOf(dGlass.material).gsCgA.value.x, .375, 1e-9) && lookOf(dPaint.material).gsCpA.value.z === 1 && dPaint.material !== slot(dc.twin(), 'paint').material && lookOf(slot(sal, 'paint').material).gsCpA.value.y === 0,
      'dirt and wet change this car only');
    // a dent moves only what is near where it was hit, on a shape of its own, and scrapes the paint there
    const hc = vehicle('car', { style: 'saloon', seed: 3 }), hold2 = new THREE.Scene(); hold2.add(hc);
    const hp = hc.parts.doorR.children.find(m => m.name === 'paint'), shared0 = hp.geometry, before = shared0.attributes.position.array.slice(), at = new THREE.Vector3(hc.size.width / 2, hc.size.height * .38, 0);
    const what = hc.hit(at, { power: 1, dir: new THREE.Vector3(-1, 0, 0) }), after = hp.geometry.attributes.position.array;
    let dMoved = 0, dFar = 0; for (let i = 0; i < after.length; i += 3) { const d = Math.hypot(after[i] - before[i], after[i + 1] - before[i + 1], after[i + 2] - before[i + 2]); if (d > 1e-6) { dMoved++; if (Math.hypot(before[i] - at.x, before[i + 1] - at.y, before[i + 2] - at.z) > .5 + 1e-6) dFar++; } }
    assert.ok(hp.geometry !== shared0 && dMoved > 20 && dFar === 0 && hc.damage.dents === 1 && lookOf(hp.material).gsCpX.value[0].w > 0 && shared0.attributes.position.array.every((q, i) => q === before[i]),
      'a dent: ' + dMoved + ' corners moved, all within its reach, on the car\'s own shape, a scrape in the paint');
    // glass: a side window breaks (its bits fall and lie on the ground), the windscreen crazes, a lamp breaks and goes dark
    const bits = () => hold2.children.find(o => o.name === 'glass bits');
    assert.ok(what === 'window' && hc.damage.glass === 1 && bits()?.count > 10, 'a hard hit by a side window breaks it: ' + what);
    for (let i = 0; i < 240; i++) hc.update(1 / 60);
    const bm = new THREE.Matrix4(), bp = new THREE.Vector3(); let low = 0; for (let i = 0; i < bits().count; i++) { bits().getMatrixAt(i, bm); bp.setFromMatrixPosition(bm); if (bp.y < .05) low++; }
    assert.ok(low === bits().count, 'the broken glass falls and lies on the road: ' + low + ' of ' + bits().count);
    assert.equal(hc.smash(new THREE.Vector3(.2, hc.size.height * .82, -hc.size.length * .2), { power: .8 }), 'screen', 'the windscreen crazes');
    const lampL = hc.points.lampL; lampL.updateMatrixWorld(true); const lw = lampL.getWorldPosition(new THREE.Vector3());
    assert.ok(hc.hit(lw, { power: .6 }) === 'lamp' && hc.damage.lamps === 1, 'a knock on a head lamp breaks it');
    hc.mend();
    assert.ok(hp.geometry === shared0 && hc.damage.dents === 0 && hc.damage.glass === 0 && hc.damage.lamps === 0 && !bits() && slot(hc, 'glass').material === slot(sal, 'glass').material, 'mend(): the shared shapes and materials back, the bits gone');
    console.log(`vehicles made in code: the shape tools (skins closed and facing out, rounded, slots, belts, wheels), ${plans.length} plans (${tris} triangles in ${ms.toFixed(0)} ms), cars roll, steer and lean, a tank's tracks and turret, a train along a curve, a goods train's wagons, loads and colours, a fused train in a third of the draws, propellers and radar, and cars up close: seats behind see-through glass, dirt and wet, dents, glass that breaks and falls, lamps that break, mend() ok`);
  }
}

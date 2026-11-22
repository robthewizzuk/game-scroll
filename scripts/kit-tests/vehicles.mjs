// Kit test part "vehicles": node scripts/kit-test.mjs vehicles   (every part: npm run kit-test)
import assert from 'node:assert/strict';

{
  const { Car, Kart, Laps } = await import('../../src/kit/vehicles.js');
  const car = new Car({ top: 200 }); for (let i = 0; i < 120; i++) car.update(1 / 60, { throttle: 1 });
  assert.ok(car.speed > 150 && car.x > 100 && Math.abs(car.y) < 1, 'car drives straight ahead');
  const a0 = car.angle; for (let i = 0; i < 30; i++) car.update(1 / 60, { throttle: 1, steer: 1 }); assert.ok(car.angle > a0, 'steers right');
  for (let i = 0; i < 30; i++) car.update(1 / 60, { throttle: 1, steer: 1, drift: true }); assert.ok(car.drifting && car.slide > 10, 'drifts and slides');
  for (let i = 0; i < 20; i++) car.update(1 / 60, { throttle: 1, steer: 1, drift: true }); car.update(1 / 60, { throttle: 1 }); assert.ok(car.boostLeft > 0, 'a long drift boosts on release');
  const kart = new Kart(); kart.hop(); let landed = false; for (let i = 0; i < 60; i++) { kart.update(1 / 60, { throttle: 1 }); landed ||= kart.landed; }
  assert.ok(landed && kart.onGround && kart.z < -1, 'kart hops, lands and drives along -z');
  const race = new Laps([[0, 0], [100, 0], [100, 100]], { radius: 20, laps: 1 }), r = { x: 0, y: 0 }; race.join(r);
  for (const [x, y] of [[100, 0], [100, 100], [0, 0]]) { r.x = x; r.y = y; race.update(r); } assert.ok(r.done && r.lap === 1, 'a lap counts');
  console.log('vehicles: car, drift boost, kart hop, laps ok');
}

{
  // a ready-made driver: laps by the course's bends alone, a Kart as well as a Car, and a player's quicker lap taken and driven
  const { Car, Kart, Laps, Driver } = await import('../../src/kit/vehicles.js'); const { Dial } = await import('../../src/kit/brains.js');
  let seed = 11; const rng = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  const OVAL = [[200, 100], [600, 100], [760, 250], [600, 400], [200, 400], [40, 250]], RAD = 45, DT = 1 / 60;
  const unit = (x, y) => { const l = Math.hypot(x, y) || 1; return [x / l, y / l]; };
  // a made-up player: `cut` of the radius inside each checkpoint, braking just in time (late > 1: later than is safe), at `pace` of full throttle
  const player = ({ cut, late, pace = 1 }) => (car, race) => {
    const P = race.points, n = P.length, i = car.next, a = P[(i - 1 + n) % n], b = P[i], c = P[(i + 1) % n];
    const [ux, uy] = unit(a[0] - b[0], a[1] - b[1]), [wx, wy] = unit(c[0] - b[0], c[1] - b[1]), [nx, ny] = unit(ux + wx, uy + wy);
    const tx = b[0] + nx * RAD * cut, ty = b[1] + ny * RAD * cut, dist = Math.hypot(tx - car.x, ty - car.y);
    let d = Math.atan2(ty - car.y, tx - car.x) - car.angle; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI;
    const bend = Math.acos(Math.max(-1, Math.min(1, -(ux * wx + uy * wy)))), vc = Math.min(car.top, RAD * 1.2 / Math.max(.02, 1 / Math.cos(bend / 2) - 1) * car.turn * .8) * pace;
    let lim = Math.sqrt(vc * vc + 2 * car.brakes * Math.max(0, dist - RAD * .5) * late);
    if (Math.abs(d) > .3) { const rt = dist / (2 * Math.max(.05, Math.abs(Math.sin(d)))) * car.turn * .8; lim = Math.max(car.top * .15, Math.min(lim, rt / (1 + .25 * rt / car.top))); }
    return { throttle: car.speed < lim ? pace : 0, brake: car.speed > lim * 1.05, steer: Math.max(-1, Math.min(1, d * 3)) };
  };
  const racer = player({ cut: .8, late: 1.3 }), careful = player({ cut: .2, late: .7, pace: .85 });
  // a race: each entry is a Driver or a made-up player; a `pupil` watches the first car. Gives each car's lap times and how many frames it drove a learned line.
  const go = (who, { points = OVAL, laps = 3, pupil = null, seconds = 90, angle } = {}) => {
    const race = new Laps(points, { radius: RAD, laps }), a0 = angle ?? Math.atan2(points[1][1] - points[0][1], points[1][0] - points[0][0]);
    const cars = who.map((w, k) => ({ w, car: race.join(new Car({ x: points[0][0] - Math.cos(a0) * 30 * k, y: points[0][1] - Math.sin(a0) * 30 * k, angle: a0 })), times: [], t0: 0, led: 0 }));
    for (let f = 0; f < seconds * 60 && !cars.every(c => c.car.done); f++) for (const c of cars) {
      if (c.car.done) continue;
      c.car.update(DT, c.w instanceof Driver ? c.w.drive(DT, c.car, race) : c.w(c.car, race)); const was = c.car.lap; race.update(c.car);
      if (c.w instanceof Driver && c.w.using) c.led++;
      if (c === cars[0] && pupil) pupil.watch(DT, c.car, race);
      if (c.car.lap > was) { c.times.push(f * DT - c.t0); c.t0 = f * DT; }
    }
    return cars.map(c => ({ times: c.times, best: Math.min(Infinity, ...c.times), led: c.led }));
  };
  // by the bends alone: laps at every skill, quicker at a higher one, braking for a hairpin, turning round when it starts facing the wrong way
  const plain = k => new Driver({ skill: k, learn: false, rng });
  const top = go([plain(1)])[0], low = go([plain(0)])[0];
  assert.ok(top.times.length === 3 && low.times.length === 3 && top.best < 8.6 && low.best > top.best + .5, `it drives its laps, quicker at a higher skill (${top.best.toFixed(2)}s at 1, ${low.best.toFixed(2)}s at 0)`);
  const PINS = [[100, 80], [700, 80], [760, 160], [700, 240], [160, 240], [100, 320], [160, 400], [700, 400], [780, 480], [700, 560], [100, 560], [30, 320]];
  const pins = go([plain(1), plain(.3)], { points: PINS }); assert.ok(pins[0].times.length === 3 && pins[1].times.length === 3 && pins[0].best < 18, 'hairpins: it brakes for each and misses none');
  assert.equal(go([plain(.7)], { angle: Math.PI }).at(0).times.length, 3, 'started facing the wrong way, it turns round and drives its laps');
  { // a Kart (metres, -z ahead, steering the other way round)
    const P = OVAL.map(p => [p[0] / 10, p[1] / 10]), race = new Laps(P, { radius: 4.5, laps: 2 }), kart = race.join(new Kart({ x: P[0][0], z: P[0][1], heading: Math.atan2(-(P[1][0] - P[0][0]), -(P[1][1] - P[0][1])) })), d = plain(1);
    let f = 0; for (; f < 60 * 60 && !kart.done; f++) { kart.update(DT, d.drive(DT, kart, race)); race.update(kart); }
    assert.ok(kart.done && f * DT < 20, 'it drives a Kart round as well');
  }
  // learning: it watches a quicker player for a race, then drives their line: quicker than its own way, about as quick as they were
  const saved = new Map(), api = { brains: { load: n => saved.get(n) ?? null, save: (n, t) => saved.set(n, t) } };
  const pupil = new Driver(api, { name: 'oval', skill: 1, rng });
  assert.ok(pupil.best.theirs === Infinity && pupil.best.own === Infinity, 'it starts with no lap of theirs and none of its own');
  const first = go([racer, pupil], { pupil }), theirs = first[0].best;
  assert.ok(Math.abs(pupil.best.theirs - theirs) < .02 && pupil.best.own < Infinity && theirs < pupil.best.own - .2, `it keeps the player's best lap (${theirs.toFixed(2)}s; its own ${pupil.best.own.toFixed(2)}s)`);
  const own = pupil.best.own, second = go([racer, pupil], { pupil });
  assert.ok(second[1].led > 60 * 15 && second[1].best < own - .2 && second[1].best < theirs * 1.03, `on their line it laps quicker than by itself (${second[1].best.toFixed(2)}s), about as quick as they did`);
  assert.ok(saved.get('oval').length < 700, 'the line is a short save');
  const again = new Driver(api, { name: 'oval', skill: 1, rng });
  assert.ok(Math.abs(again.best.theirs - pupil.best.theirs) < .01 && Math.abs(again.best.own - own) < .01, 'a new one of the same name has the line and its own lap time');
  const third = go([again]); assert.ok(third[0].led > 60 * 15 && third[0].best < own - .2, 'and drives it from the first lap');
  const half = new Driver(api, { name: 'oval', skill: .5, rng }), slow = go([half])[0];
  assert.ok(slow.times.length === 3 && slow.best > third[0].best + .1, 'a lower skill is slower on the same line');
  // a line is only driven on the course it was driven on
  const moved = go([new Driver(api, { name: 'oval', skill: 1, rng })], { points: OVAL.map(p => [p[0] * 1.5 + 300, p[1] * 1.5]) });
  assert.ok(moved[0].led === 0 && moved[0].times.length === 3, 'a line from another course is left alone');
  // a slower player teaches it nothing: their lap is kept but never driven
  const dull = new Driver({ name: 'dull', skill: 1, rng }); go([careful, dull], { pupil: dull }); const after = go([careful, dull], { pupil: dull });
  assert.ok(dull.best.theirs > dull.best.own && after[1].led === 0, 'a slower lap than its own is not driven');
  const deaf = new Driver({ name: 'deaf', skill: 1, learn: false, rng }); go([racer, deaf], { pupil: deaf }); assert.equal(deaf.best.theirs, Infinity, 'learn: false never takes a line');
  // a line that turns out no quicker is dropped after a lap on it
  const fooled = new Driver({ name: 'fooled', skill: 1, rng }); go([careful, fooled], { pupil: fooled }); fooled.line.time = 1; const tried = go([fooled], { laps: 5 });
  assert.ok(fooled.line.poor && tried[0].led > 0 && tried[0].times.length === 5, 'a line that is no quicker in its hands is dropped');
  pupil.forget(); assert.ok(pupil.best.theirs === Infinity && saved.get('oval') === '' && new Driver(api, { name: 'oval' }).best.theirs === Infinity, 'forget() drops the line and the save');
  // a Dial as its skill; held up, it backs off (but not on the grid before the start)
  const dial = new Dial({ name: 'drv', start: .5, profile: false }), dd = new Driver({ skill: dial, learn: false, rng }), s0 = dial.skill; dd.result(true); dd.result(true); dd.result(true);
  assert.ok(dial.skill > s0 && go([dd])[0].times.length === 3, 'a Dial as its skill hears the result (the player won: harder) and sets its pace');
  { const race = new Laps(OVAL, { radius: RAD }), car = race.join(new Car({ x: 200, y: 100 })), d = plain(1); let back = 0;
    for (let f = 0; f < 120; f++) back += d.drive(DT, car, race).throttle < 0; assert.equal(back, 0, 'waiting on the grid it does not back off');
    for (let f = 0; f < 60; f++) { car.update(DT, d.drive(DT, car, race)); race.update(car); }
    const x = car.x, y = car.y; for (let f = 0; f < 110; f++) { const inp = d.drive(DT, car, race); back += inp.throttle < 0; car.update(DT, inp); car.x = x; car.y = y; car.speed = 0; car.vx = car.vy = 0; }
    assert.ok(back > 20 && back < 50, 'held up for a second it backs off for a moment'); }
  console.log(`vehicles driver: laps by the bends (${top.best.toFixed(2)}s at skill 1, ${low.best.toFixed(2)}s at 0), hairpins, a kart; it takes a quicker player's lap (${theirs.toFixed(2)}s; its own ${own.toFixed(2)}s) and drives it in ${second[1].best.toFixed(2)}s, saved, not on another course, a slower lap left alone, a dial, backs off when held ok`);
}

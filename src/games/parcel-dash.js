// Parcel Dash: rush parcels across a made-up city at dusk before the clock runs out. Made with
// gs.city (streets, traffic at the lights, people, the GPS: route, minimap, next turn and arrows on the road), gs.vehicles (the van's handling), gs.sky
// (the evening light) and gs.hd (Next Gen 3D).
import gs from '../gamescroll.js';
const { sounds, bed, Radio } = gs.sound;
const { haptic } = gs.device;
const { Juice } = gs.juice;
const { twoThumb, Keys } = gs.controls;
const { HDView, pbr, rbox, sun, THREE } = gs.hd;
const { City, Gps } = gs.city;
const { Sky } = gs.sky;
const { Car } = gs.vehicles;
const { rng } = gs.math;
const { icon } = gs.icons;
const { PhoneAI } = gs.phoneai;
const { Ready } = gs.rounds;

let v, light, city, sky, chassis, van, wheels, brakeGlass, hazards, beacon, ring, arrow, gps, drop;

function setup() {
  // City needs this cast. Let model preparation yield before allocating a view,
  // sky and lighting so a retry cannot leave a half-built scene behind.
  if (City.prepareOpening) City.prepareOpening(City.folk, ['downtown']);
  else gs.models.human.need(City.folk);
  v = new HDView({ bg: '#8a98b0', fog: .0035, env: .5, amb: .5, fov: 62 });
  v.warmVisibleFirst = true;
  v.cam.near = .3; v.cam.far = 175; v.cam.updateProjectionMatrix();
  light = sun('#ffc890', 2.4, 60, [-.6, .45, .3]); v.scene.add(light, light.target); v.onTier(T => light.setTier(T));
  v.air({ haze: .0016, colour: '#9aa6bc', wet: .55 });   // (just after a shower: the roads hold the evening light and the traffic's lamps)
  v.bloom = .16;
  v.grade = { contrast: 1.06, saturation: 1.04, shadows: '#e0ebff', highlights: '#fff2df' };
  v.film = { halation: .18, grain: .4, fringe: .002 }; v.flare = { strength: .18, threshold: .65, dirt: .25, tint: [1, .86, .7] };
  sky = new Sky(v, { time: 17.35, speed: 0, stars: 200, sun: light, physical: true, fog: true, groundBounce: { colour: '#b4a398', strength: .45 } });
  city = new City(v, { seed: 7, at: { x: 0, z: 0 }, blocks: 5, style: 'downtown', sky, traffic: .65, people: .65, farPoses: true, detail: 46 });
  // The five-block map fits in memory. Finish its remaining street chunks
  // here so a delivery never pays for building them on a driving frame.
  city.warm();
  // the GPS: the way to the drop, worked out again when you leave it, on the minimap, as the next turn and as arrows on the road
  gps = new Gps(city, { icon }); gps.show(v, { reach: 160, width: 1.6, opacity: .8 });
  drop = { at: { x: 0, z: 0 }, kind: 'job', icon: 'cardboard-box', pinned: true };
  // the delivery van: rounded body, a parcel on the roof rack, four wheels
  chassis = new THREE.Group(); van = new THREE.Group(); chassis.add(van); wheels = [];
  const body = new THREE.Mesh(rbox(1.9, 1.3, 4, .25), pbr('#e8701c', { rough: .29, metal: .23 })); body.position.y = 1.05; body.receiveShadow = body.castShadow = true; van.add(body);
  const glass = new THREE.Mesh(rbox(1.74, .49, .16, .07), pbr('#304561', { rough: .08, metal: .6 })); glass.position.set(0, 1.33, 1.96); glass.rotation.x = -.2; van.add(glass);
  const box = new THREE.Mesh(rbox(1.2, .7, 1.4, .08), pbr('#a87c4c', { rough: .85 })); box.position.set(0, 2.05, -.6); box.castShadow = true; van.add(box);
  const tape = new THREE.Mesh(new THREE.BoxGeometry(1.22, .72, .18), pbr('#cfc4a8', { rough: .7 })); tape.position.copy(box.position); van.add(tape);
  // Shared primitives for the rack, split cargo doors and recessed rear windows.
  const panel = new THREE.BoxGeometry(1, 1, 1), tyre = new THREE.CylinderGeometry(.42, .42, .32, 14);
  const rubber = pbr('#151515', { rough: .7 }), trim = pbr('#29323e', { rough: .45, metal: .45 });
  const silver = pbr('#ece8ce', { rough: .38, metal: .25 }), lamps = pbr('#fff2d0', { glow: 3 });
  brakeGlass = pbr('#d0100d', { glow: .55 });
  hazards = pbr('#ff9818', { glow: .1 });
  // Keep the bodywork to a single draw per finish, even for the little fittings.
  const finishes = new Map(), part = new THREE.Object3D();
  function detail(mat, x, y, z, w, h, d, tilt = 0) {
    if (!finishes.has(mat)) finishes.set(mat, []);
    part.position.set(x, y, z); part.scale.set(w, h, d); part.rotation.z = tilt;
    part.updateMatrix(); finishes.get(mat).push(part.matrix.clone());
  }
  detail(rubber, 0, .8, 2, .94, .31, .07);
  for (const y of [.7, .8, .9]) detail(trim, 0, y, 2.04, .89, .028, .02);
  detail(trim, 0, .5, 1.98, 1.9, .19, .17);
  detail(trim, 0, .63, -2, .59, .21, .05);
  for (const x of [-.15, -.08, .02, .08, .15]) detail(rubber, x, .63, -2.055, .04, .08, .012);
  detail(trim, 0, .45, -1.98, 1.94, .16, .18);
  detail(trim, 0, 1.02, -2, .025, 1.08, .025);
  detail(silver, 0, .63, -2.03, .48, .14, .04);
  detail(brakeGlass, 0, 1.62, -1.97, .56, .05, .06);
  detail(tape.material, 0, 2.05, -.6, .15, .72, 1.42);
  // A strapped shipping carton with a folded lid, routing slip and barcode.
  detail(silver, .24, 2.405, -.96, .27, .012, .4);
  for (const x of [.14, .17, .22, .25, .27, .31, .34]) detail(rubber, x, 2.414, -1.04, .016, .008, .13);
  detail(trim, .22, 2.414, -.83, .17, .008, .035);
  detail(trim, 0, 1.74, -1.45, 1.48, .09, .09);
  detail(trim, 0, .405, -2.09, 1.18, .08, .13);
  detail(silver, 0, .455, -2.096, 1.1, .02, .11);
  for (const side of [-1, 1]) {
    // Roof runners, edge guards and the two raised ridges on the cab roof.
    detail(trim, side * .68, 1.82, -.6, .08, .03, 1.86);
    detail(trim, side * .41, 1.706, .93, .055, .025, 1.28);
    detail(silver, side * .68, 1.75, -1.52, .11, .11, .04);
    detail(rubber, side * .805, .87, -1.966, .19, .56, .1);
    detail(hazards, side * .79, 1.065, -1.99, .15, .095, .09);
    detail(hazards, side * .82, .9, 1.995, .08, .14, .06);
    detail(brakeGlass, side * .75, .45, -2.08, .22, .05, .025);
    // Sliding door rails, side mirrors and recessed handles.
    detail(trim, side * .955, 1.34, -.61, .026, .05, 1.98);
    detail(trim, side * .959, 1.095, .63, .025, .73, .018);
    detail(rubber, side * .966, 1.08, .38, .03, .06, .2);
    detail(glass.material, side * 1.06, 1.36, 1.626, .18, .135, .025);
    // Cargo straps over the carton, their buckles and a pair of delivery chevrons.
    detail(trim, side * .41, 2.06, -.6, .057, .738, 1.44);
    detail(silver, side * .41, 1.93, -1.33, .092, .11, .03);
    detail(rubber, side * .36, 1.29, -1.99, .68, .49, .04);
    for (const y of [1.11, 1.45]) detail(silver, side * .714, y, -1.992, .07, .1, .06);
    for (const x of [.34, .49]) detail(silver, side * x, .863, -2.014, .085, .23, .018, side * .5);
    detail(silver, side * .36, 1.06, -2.027, .51, .024, .015);
    detail(trim, side * .95, .565, 0, .045, .12, 1.68);
    detail(glass.material, side * .36, 1.29, -2, .61, .42, .034);
    detail(trim, side * .1, .98, -2, .13, .05, .06);
    detail(brakeGlass, side * .79, .83, -1.98, .15, .36, .09);
    detail(silver, side * .79, .75, -2.03, .14, .055, .02);
    detail(silver, side * .68, 1.755, -.6, .08, .1, 1.86);
    detail(glass.material, side * .95, 1.35, 1.28, .03, .42, .86);
    detail(trim, side * 1.05, 1.36, 1.68, .23, .17, .09);
    detail(silver, side * .954, .91, 0, .015, .14, 3.55);
  }
  const rim = new THREE.CylinderGeometry(.245, .245, .035, 14);
  for (const [x, z] of [[-.9, 1.3], [.9, 1.3], [-.9, -1.3], [.9, -1.3]]) {
    const w = new THREE.Mesh(tyre, rubber); w.rotation.order = 'YXZ'; w.rotation.z = Math.PI / 2; w.position.set(x, .42, z); w.castShadow = true; chassis.add(w); wheels.push(w);
    const hub = new THREE.Mesh(rim, silver); hub.position.y = -Math.sign(x) * .16; w.add(hub);
  }
  for (const x of [-.6, .6]) detail(lamps, x, .9, 2.02, .36, .18, .06);
  for (const [mat, parts] of finishes) {
    const batch = new THREE.InstancedMesh(panel, mat, parts.length);
    parts.forEach((matrix, i) => batch.setMatrixAt(i, matrix));
    van.add(batch);
  }
  v.scene.add(chassis);
  // where the parcel goes: a glowing ring on the pavement and a beam you can see over the roofs
  ring = new THREE.Mesh(new THREE.TorusGeometry(2.2, .14, 8, 40), pbr('#40ffb0', { glow: 2.0 })); ring.rotation.x = Math.PI / 2; v.scene.add(ring);
  beacon = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1.1, 160, 16, 1, true), new THREE.MeshBasicMaterial({ color: '#40ffb0', transparent: true, opacity: .22, depthWrite: false, toneMapped: false, side: THREE.DoubleSide }));
  v.scene.add(beacon);
  arrow = new THREE.Mesh(new THREE.ConeGeometry(.5, 1.3, 4), pbr('#40ffb0', { glow: 1.2 })); arrow.rotation.x = Math.PI / 2; v.scene.add(arrow);
}

function make(api) {
  let W = 300, H = 300;
  const K = gs.tweak('Feel', {
    startTime: [50, 20, 120, 1, 'seconds on the clock at the start'],
    topSpeed: [21, 10, 35, .5, 'the van top speed'],
    cleanBonus: [2, 0, 6, 1, 'extra seconds for a collision-free run'],
    softBonus: [2, 0, 5, 1, 'extra seconds for a clean handoff at walking speed'],
    streakCap: [2, 0, 5, 1, 'maximum extra seconds for consecutive clean deliveries'],
    steering: [13, 6, 24, 1, 'steering response'],
    bonusBase: [10, 0, 30, 1, 'seconds paid per delivery before the distance part'],
    bonusMax: [14, 0, 30, 1, 'most extra seconds for a long trip'],
  });
  const fx = new Juice(), keys = new Keys(), pad = twoThumb(W, H, { right: ['BRAKE'] });
  const ready = new Ready({ eat: false });
  let streetReady = false;
  // the van's radio: five made-up stations, DJs between the songs (the phone's AI freshens their lines
  // where it can), and the news picks up how your evening is going
  const radio = new Radio({ seed: 'parcel-dash', ai: new PhoneAI({ words: 40 }) });
  let dial = null, newsT = 0;
  const _dial = { x: 10, y: 54, w: 176, h: 30 };
  const dialAt = () => {
    const w = Math.min(176, W * .58), h = 30, a = api.scoreArea(); let y = 54;
    if (a && 10 < a.x + a.w && a.x < 10 + w && y < a.bottom) y = Math.ceil(a.bottom) + 4;
    _dial.y = y; _dial.w = w; return dial = _dial;
  };
  const onDial = (x, y) => { const d = dial || dialAt(); return x >= d.x - 4 && x <= d.x + d.w + 4 && y >= d.y - 4 && y <= d.y + d.h + 4; };
  // a tap on the dial: on, through the stations, then off
  const turnDial = () => {
    radioStarted = true;
    const n = radio.now;
    if (!n.on) radio.tune(0); else if (n.index === radio.stations.length - 1) radio.off(); else radio.next();
    sounds.click(); haptic('tick');
  };
  const tellRadio = text => { if (newsT <= 0) { radio.news(text); newsT = 25; } };
  const want = new THREE.Vector3(), look = new THREE.Vector3(), ahead = { x: 0, z: 0 }, _p = { x: 0, z: 0, vx: 0, vz: 0 }, _cp = { x: 0, z: 0 }, _gpsPose = { x: 0, z: 0, heading: 0 }, _radioLoc = { inside: true };
  const _sunOpt = { far: 60, tall: 35 }, _miniOpt = { range: 140 }, _ctrl = { throttle: 0, steer: 0, brake: false }, _engOpt = { from: 110, vol: .012 };
  const _icoBox = { color: '#e8f0ff' }, _icoOn = { color: '#ffb24a' }, _icoOff = { color: '#9aa4b8' };
  let _lastSec = -1, _secStr = '50s', _lastDeliv = -1, _lastDist = -1, _distStr = '0   0 m', _lastTurnM = -1, _turnStr = '0 m';
  let _dialW = -1, _dialSt = '', _dialSub = '', _dialT1 = '', _dialT2 = '';
  let clean, streak, speed, car, score, time, t, target, trip, hitT, delivered, engine, msg, msgT, R, camPos, camLook, radioStarted = false;
  const dropRadius = 4.5, dropSpeed = 7, softLimit = 7; // km/h as displayed
  let brakeNow = false, easeOff = false, cueT = 0;
  const softPace = () => Math.round(speed * 3.6) <= softLimit;
  const room = limit => speed * .48 + (speed * speed - limit * limit) / (2 * car.brakes);
  function guide(reset = false) {
    const dx = target.x - car.x, dz = target.z - car.y, d = Math.hypot(dx, dz);
    const closing = dx * car.vx + dz * car.vy > 0;
    // Leave time for a thumb to react and the tyres to bite. A turn needs
    // room to steer, while a delivery only needs to meet the handoff speed.
    const turn = gps.next;
    const warn = speed >= dropSpeed && (d < dropRadius || closing && d < dropRadius + room(dropSpeed));
    const corner = !warn && !!turn && turn.turn !== 'arrive' && speed > 11 && turn.in < 6 + room(11) &&
      (turn.at.x - car.x) * car.vx + (turn.at.z - car.y) * car.vy > 0;
    if (warn && !brakeNow && cueT <= 0 && !_ctrl.brake) { haptic('tick'); cueT = 1.2; }
    if (reset || warn !== brakeNow || corner !== easeOff) {
      const colour = warn ? 0xff5828 : corner ? 0xffb136 : 0x40ffb0;
      arrow.material.color.setHex(colour); arrow.material.emissive.setHex(colour);
    }
    brakeNow = warn; easeOff = corner;
    beacon.material.opacity = d < 22 ? .34 : .22;
  }
  const pickTarget = () => {
    target = city.spot('door', { near: { x: car.x, z: car.y }, min: 110, max: 300, rnd: R }) || city.spot('door', { rnd: R }) || city.road(0, 0) || { x: car.x, z: car.y };
    ring.position.set(target.x, .2, target.z); beacon.position.set(target.x, 80, target.z);
    // Use the GPS's first route for the bonus, even if the player takes a detour.
    drop.at = target; gps.to(target); trip = null;
  };
  const say = (s, col = '#fff') => { msg = [s, col]; msgT = 1.6; };
  // the radio's dial on the HUD: the station, then the song (or what the DJ is saying)
  // (what fits is kept: the dial's lines change every few seconds, not every frame)
  const fitLine = (c, s, w) => {
    if (c.measureText(s).width <= w) return s;
    let f = s;
    while (f.length > 1 && c.measureText(f + '…').width > w) f = f.slice(0, -1);
    return f + '…';
  };
  const drawDial = c => {
    const d = dialAt(), n = radio.now;
    c.save(); c.globalAlpha = .82; c.fillStyle = '#0b1020'; c.beginPath(); c.roundRect(d.x, d.y, d.w, d.h, 8); c.fill(); c.globalAlpha = 1;
    c.strokeStyle = n.on ? '#ffb24a66' : '#ffffff33'; c.lineWidth = 1; c.stroke();
    icon(c, n.on ? 'musical-notes' : 'speaker-off', d.x + 14, d.y + d.h / 2, 16, n.on ? _icoOn : _icoOff);
    c.textAlign = 'left'; const tx = d.x + 27, tw = d.w - 32;
    if (!n.on) { c.font = '600 11px Rubik, sans-serif'; c.fillStyle = '#c8d0e0'; c.fillText('Radio off · tap for music', tx, d.y + 19); c.restore(); return; }
    const stRaw = `${n.station}  ${n.freq}`;
    const subRaw = n.kind === 'talk' ? (n.line ? `${n.dj}: “${n.line}”` : n.dj) : n.song ? `${n.song.title} · ${n.song.artist}` : '';
    const reW = tw !== _dialW;
    if (reW || stRaw !== _dialSt) { _dialSt = stRaw; c.font = '700 11px Rubik, sans-serif'; _dialT1 = fitLine(c, stRaw, tw); }
    if (reW || subRaw !== _dialSub) { _dialSub = subRaw; c.font = '500 10px Rubik, sans-serif'; _dialT2 = fitLine(c, subRaw, tw); }
    _dialW = tw;
    c.font = '700 11px Rubik, sans-serif'; c.fillStyle = '#fff'; c.fillText(_dialT1, tx, d.y + 13);
    c.font = '500 10px Rubik, sans-serif'; c.fillStyle = n.kind === 'talk' ? '#ffd9a0' : '#b8c4dc';
    c.fillText(_dialT2, tx, d.y + 25);
    c.restore();
  };
  return {
    reset() {
      if (!arrow) setup();
      R = rng(11);
      const st = city.spot('street', { near: city.start, max: 60, rnd: R }) || city.road(0, 0);
      city.reset(st); clean = true; streak = 0; speed = 0; _ctrl.steer = 0;
      van.rotation.set(0, 0, 0);
      for (const wheel of wheels) wheel.rotation.set(0, 0, Math.PI / 2);
      car = new Car({ x: st.x, y: st.z, angle: Math.PI / 2 - st.heading, top: K.topSpeed, accel: 13, brakes: 32, turn: 2.3, roll: .35, grip: 7, reverse: .35 });
      score = 0; time = K.startTime; t = 0; hitT = 0; delivered = 0; msg = null; msgT = 0; engine = null; newsT = 0;   // radioStarted keeps its value: a radio the player turned off stays off next round
      const dx = Math.cos(car.angle), dz = Math.sin(car.angle);
      camPos = new THREE.Vector3(car.x - dx * 8.4, 4.15, car.y - dz * 8.4);
      camLook = new THREE.Vector3(car.x + dx * 6, 1.2, car.y + dz * 6);
      brakeGlass.emissiveIntensity = .55; hazards.emissiveIntensity = .1;
      gps.clear(); gps.add(drop); pickTarget(); gps.update(0, { x: car.x, z: car.y, heading: Math.PI / 2 - car.angle });
      trip = gps.route?.length || 0; cueT = 0; guide(true);
      fx.clear(); pad.release(); keys.clear(); ready.reset(); streetReady = false;
    },
    inspect() {
      return {
        x: car.x, z: car.y, angle: car.angle, speed: car.speed, time, waiting: ready.waiting, delivered,
        route: gps.route?.length || 0, remaining: gps.left, points: gps.route?.points.map(([x, z]) => [x, z]),
        drop: { x: target.x, z: target.z }, stick: pad.left.r,
      };
    },
    resize(w, h) { W = w; H = h; pad.layout(w, h); },
    update(dt) {
      fx.update(dt);
      if (!ready.update(dt)) {
        // Prime lights, crowd poses and the traffic mix on the covered frame.
        // Leave the clock, radio and van stopped until the first steering input.
        if (!streetReady) {
          sky.update(0);
          city.update(0, { x: car.x, z: car.y });
          streetReady = true;
        }
        return;
      }
      t += dt; time -= dt; hitT -= dt; msgT -= dt; newsT -= dt;
      engine ||= bed({ vol: .015, from: 120, filter: 'lowpass', q: 4 });
      if (!radioStarted) { radioStarted = true; radio.on(); }   // the radio comes on with the engine
      radio.listen(_radioLoc).update(dt);
      const k = keys.axis(), sx = pad.left.active ? pad.left.x : k.x, sy = pad.left.active ? pad.left.y : k.y;
      const braking = pad.buttons.BRAKE.isDown || keys.held(' '), before = car.speed;
      _ctrl.throttle = pad.left.active || k.x || k.y ? Math.max(-1, Math.min(1, -sy * 1.4 + (pad.left.active ? .35 : 0))) : 0;
      // A held brake overrides the driving thumb, including while reversing.
      if (braking) _ctrl.throttle = before < 0 ? 1 : 0;
      _ctrl.brake = braking;
      _ctrl.steer += (sx * (1 - .16 * car.pace) - _ctrl.steer) * (1 - Math.exp(-K.steering * dt));
      car.update(dt, _ctrl);
      const spring = 1 - Math.exp(-9 * dt);
      van.rotation.z += (-.067 * _ctrl.steer * car.pace - van.rotation.z) * spring;
      van.rotation.x += ((before - car.speed) * .0014 / Math.max(dt, .001) - van.rotation.x) * spring;
      wheels[0].rotation.y = wheels[1].rotation.y = -.45 * _ctrl.steer;
      brakeGlass.emissiveIntensity = braking || before > 0 && _ctrl.throttle < 0 ? 4.5 : .55;
      _engOpt.from = 110 + Math.abs(car.speed) * 18; _engOpt.vol = .012 + car.pace * .02;
      engine.set(_engOpt, .1);
      // buildings push you back; cars and people make you lose time
      _p.x = car.x; _p.z = car.y; const wall = city.collide(_p, 1.15, .5);
      if (wall) { const nx = _p.x - car.x, nz = _p.z - car.y, l = Math.hypot(nx, nz) || 1; car.x = _p.x; car.y = _p.z; if (Math.abs(car.speed) > 6) { clean = false; sounds.hit(); haptic('medium'); fx.shake(3); } car.bump(nx / l, nz / l, { keep: .4 }); }
      const other = hitT <= 0 && city.cars.hit(_p, 1.1);
      if (other) { clean = false; hitT = 1; city.cars.bump(other); car.bump(); time -= 3; say('Crash! -3s', '#ff7060'); sounds.boom(); haptic('heavy'); fx.shake(6); city.people.scare(_p, 12); tellRadio('an orange parcel van has just bumped into a car downtown, so expect some delays'); }
      const person = city.people.hit(_p, 1);
      if (person && hitT <= 0 && Math.abs(car.speed) > 2) { clean = false; hitT = 1; car.speed *= .2; time -= 2; say('Watch out! -2s', '#ffb040'); sounds.hurt(); haptic('warning'); city.people.scare(_p, 10, 3); }
      // Supply actual travel velocity, including drift and reverse. The city can
      // then predict a crossing conflict instead of treating the van as parked.
      _p.x = car.x; _p.z = car.y; _p.vx = car.vx; _p.vz = car.vy;
      city.avoid(_p, 1.35);
      city.update(dt, _p); sky.update(dt);
      // arrived? slow down at the ring
      const d = Math.hypot(target.x - car.x, target.z - car.y);
      speed = Math.hypot(car.vx, car.vy);
      hazards.emissiveIntensity = d < 18 && t % .8 < .36 ? 4 : .1;
      if (d < dropRadius) {
        if (speed < dropSpeed) {
          delivered++; score = delivered; api.score(score);
          streak = clean ? streak + 1 : 0;
          const soft = clean && softPace() && K.softBonus > 0;
          const extra = clean ? K.cleanBonus + Math.min(K.streakCap, streak - 1) + (soft ? K.softBonus : 0) : 0;
          const bonus = Math.round(K.bonusBase + extra + Math.min(K.bonusMax, trip / 30)); time += bonus;
          say(`${soft ? 'Soft landing!' : streak > 1 ? 'Clean streak ×' + streak : clean ? 'Clean delivery!' : 'Delivered!'} +${bonus}s`, '#60ffb8'); clean = true; sounds.coin(1.2); sounds.powerup(); haptic('success');
          if (delivered % 3 === 0) tellRadio(`the orange parcel van has dropped off ${delivered} parcels already this evening`);
          const [x, y] = v.toScreen(target.x, 2, target.z); fx.pop(x, y, '+1', { color: '#fff' });
          pickTarget();
        }
      }
      _gpsPose.x = car.x; _gpsPose.z = car.y; _gpsPose.heading = Math.PI / 2 - car.angle;
      gps.update(dt, _gpsPose);   // (heading as atan2(dx, dz); the car's angle is atan2(dz, dx))
      trip ??= gps.route?.length || 0; cueT -= dt; guide();
      // wheel spin, ring spin and chase-camera easing live here so they run at dt speed on every screen
      for (let i = 0; i < wheels.length; i++) wheels[i].rotation.x += car.speed * dt / .42;
      ring.rotation.z += 1.2 * dt; ring.position.y = .25 + Math.sin(t * 3) * .08;
      const fx3 = Math.cos(car.angle), fz3 = Math.sin(car.angle);
      const back = 8.4 + 1.35 * car.pace, lead = _ctrl.steer * car.pace * 2.4;
      want.set(car.x - fx3 * back, 4.15 + car.pace * 1.6, car.y - fz3 * back);
      look.set(car.x + fx3 * 6 - fz3 * lead, 1.2, car.y + fz3 * 6 + fx3 * lead);
      camPos.lerp(want, 1 - Math.exp(-8 * dt)); camLook.lerp(look, 1 - Math.exp(-13 * dt));
      if (time <= 0) { sounds.lose(); api.over(); }
    },
    draw(c) {
      const ang = car.angle;
      chassis.position.set(car.x, 0, car.y); chassis.rotation.y = Math.PI / 2 - ang;
      // the arrow over the van points along the route
      const nxt = gps.arrived ? target : gps.ahead(7 + speed * .48, ahead) || target;
      arrow.position.set(car.x, 3.4 + Math.sin(t * 4) * .1, car.y); arrow.rotation.set(Math.PI / 2, 0, 0); arrow.lookAt(nxt.x, 3.4, nxt.z); arrow.rotateX(Math.PI / 2);
      _cp.x = camPos.x; _cp.z = camPos.z; city.collide(_cp, .6, camPos.y - 1); camPos.x = _cp.x; camPos.z = _cp.z;
      v.cam.position.copy(camPos); v.cam.lookAt(camLook);
      light.fit(v, _sunOpt);
      v.fit(W, H);
      fx.begin(c); v.render(c, W, H); fx.end(c, W, H);
      pad.draw(c);
      // the HUD: time, parcels, how far, a little map with the way
      const sec = Math.ceil(Math.max(0, time)); if (sec !== _lastSec) { _lastSec = sec; _secStr = sec + 's'; }
      const dm = Math.round(Math.hypot(target.x - car.x, target.z - car.y)); if (dm !== _lastDist || delivered !== _lastDeliv) { _lastDist = dm; _lastDeliv = delivered; _distStr = delivered + '   ' + dm + ' m'; }
      c.font = '700 18px Rubik, sans-serif'; c.textAlign = 'left'; c.fillStyle = time < 10 && (t * 4 | 0) % 2 ? '#ff6070' : '#fff';
      c.fillText(_secStr, 12, 26);
      c.font = '600 13px Rubik, sans-serif'; c.fillStyle = '#e8f0ff'; icon(c, 'cardboard-box', 20, 41, 16, _icoBox); c.fillText(_distStr, 32, 46);
      const ms = Math.min(86, W * .28), mx = W - ms - 10, my = 10;
      c.globalAlpha = .92; gps.mini(c, mx, my, ms, ms, _miniOpt); c.globalAlpha = 1;
      // the next turn, under the map
      const nx = gps.next;
      if (nx && nx.turn !== 'arrive' && nx.in < 120) {
        const ix = mx + ms / 2, iy = my + ms + 14;
        const sg = nx.turn === 'left' ? -1 : 1, ax = ix - 18;   // a bent arrow: up, then round to the side of the turn
        c.fillStyle = easeOff ? '#843609ef' : '#080d18cc'; c.beginPath(); c.roundRect(mx, iy - 11, ms, 22, 7); c.fill();
        c.strokeStyle = c.fillStyle = easeOff ? '#ffcf65' : '#40ffb0'; c.lineWidth = 2.5; c.lineCap = 'round'; c.beginPath(); c.moveTo(ax - sg * 3, iy + 7); c.lineTo(ax - sg * 3, iy - 2); c.lineTo(ax + sg * 3, iy - 2); c.stroke();
        c.beginPath(); c.moveTo(ax + sg * 8, iy - 2); c.lineTo(ax + sg * 3, iy - 7); c.lineTo(ax + sg * 3, iy + 3); c.fill();
        const tm = Math.round(nx.in / 5) * 5; if (tm !== _lastTurnM) { _lastTurnM = tm; _turnStr = tm + ' m'; }
        c.font = '700 12px Rubik, sans-serif'; c.textAlign = 'left'; c.fillStyle = '#e8fff4'; c.fillText(_turnStr, ix - 6, iy + 4);
      }
      drawDial(c);
      if (msgT > 0 && msg) {
        c.globalAlpha = Math.min(1, msgT * 2); c.font = '700 15px Rubik, sans-serif'; c.textAlign = 'center';
        const width = Math.min(W - 20, c.measureText(msg[0]).width + 22), y = Math.max(_dial.y + 76, H * .31);
        c.fillStyle = '#080d18df'; c.beginPath(); c.roundRect((W - width) / 2, y - 18, width, 26, 8); c.fill();
        c.fillStyle = msg[1]; c.fillText(msg[0], W / 2, y, width - 14); c.globalAlpha = 1;
      }
      const near = dm <= 22 && speed < dropSpeed, chain = clean && streak > 0;
      c.fillStyle = brakeNow || easeOff ? '#903413eb' : '#080d18cc'; c.beginPath(); c.roundRect(10, _dial.y + 34, 76, 21, 7); c.fill();
      c.textAlign = 'center'; c.font = '700 11px Rubik, sans-serif'; c.fillStyle = near ? '#60ffb8' : '#fff';
      c.fillText(brakeNow ? 'BRAKE' : easeOff ? 'EASE OFF' : (car.speed < 0 ? 'R · ' : '') + Math.round(speed * 3.6) + ' km/h', 48, _dial.y + 48);
      if (clean && dm <= 22 && K.softBonus > 0) {
        c.fillStyle = '#092721e8'; c.beginPath(); c.roundRect(90, _dial.y + 34, 93, 21, 7); c.fill();
        c.fillStyle = softPace() ? '#60ffb8' : '#fff';
        c.fillText('≤ ' + softLimit + ' km/h  +' + K.softBonus + 's', 136, _dial.y + 48);
      } else if (chain) {
        c.fillStyle = '#092721e8'; c.beginPath(); c.roundRect(90, _dial.y + 34, 76, 21, 7); c.fill();
        c.fillStyle = '#60ffb8'; c.fillText('Clean ×' + streak, 128, _dial.y + 48);
      }
      if (t < 4 && msgT <= 0) {
        const l1 = ready.waiting ? 'Touch the left stick to start' : 'Left thumb to drive · Brake at the beam', l2 = 'Chain clean drops for extra time';
        c.font = '600 11px Rubik, sans-serif';
        const pw = Math.min(W - 20, Math.max(c.measureText(l1).width, c.measureText(l2).width) + 22), py = Math.min(125, H * .32);
        c.fillStyle = '#080d18cc'; c.beginPath(); c.roundRect(W / 2 - pw / 2, py, pw, 38, 10); c.fill();
        c.strokeStyle = '#ffffff28'; c.lineWidth = 1; c.stroke();
        c.textAlign = 'center'; c.fillStyle = '#f2f5fb';
        c.fillText(l1, W / 2, py + 15, pw - 14);
        c.fillText(l2, W / 2, py + 30, pw - 14);
      }
    },
    down: (x, y, id) => {
      if (onDial(x, y)) { turnDial(); return; }
      pad.down(x, y, id);
      if (pad.left.active) ready.go();
    },
    move: (x, y, pr, id) => pad.move(x, y, pr, id),
    up: (x, y, id) => pad.up(x, y, id),
    key: (k, d) => {
      keys.key(k, d);
      if (d && (k === 'r' || k === 'R')) turnDial();
      if (d && (keys.axis().x || keys.axis().y)) ready.go();
    },
  };
}

/** @type {import('../gamescroll.js').GameDef} */
export default {
  id: 'parcel-dash',
  progressiveStart: true,
  openingStyle: 'downtown',
  openingCast: () => City.folk,
  title: 'Parcel Dash',
  tag: 'Next Gen · Driving',
  retro: true, era: 'nextgen', pal: 'grape',
  w: 300, h: 300, maxW: 600, maxH: 420,
  goal: 5,
  hint: 'Drive the van through the evening traffic and stop at the green beam to drop each parcel off. Every drop buys more time.',
  creator: 'Game Scroll',
  make,
};

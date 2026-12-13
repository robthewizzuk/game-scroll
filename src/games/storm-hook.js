import gs from '../gamescroll.js';
const { Timers } = gs.math;
const { sounds, noise, tone } = gs.sound;
const { haptic } = gs.device;
const { clamp, rnd } = gs.util;
const { Ready } = gs.rounds;
const { HDView, Particles, pbr, rbox, surface, speckle, sun, THREE } = gs.hd;
const { Group, Mesh, InstancedMesh, Object3D, Vector3, CylinderGeometry, SphereGeometry, CapsuleGeometry, BoxGeometry, PlaneGeometry, OctahedronGeometry, ConeGeometry, Color } = THREE;

// Storm Hook: swing across a stormy harbour city on a grapple line. Hold to fire the hook at the
// next glowing anchor and swing; let go to fly. Time your release at the bottom-to-forward part of
// the swing to carry speed, grab spark crystals in mid-air, and never drop to the street. Lightning
// lights up the skyline (and rumbles the phone).
// One thumb: hold to hook, slide sideways while swinging to steer. Two thumbs: left steers, right holds the hook.
const G = 24, LOW = 5;

let MT = null;
function looks() {
  if (MT) return MT;
  const conc = surface(256, ({ col, h, size: S }) => {
    col.fillStyle = '#3a4048'; col.fillRect(0, 0, S, S); speckle(col, S, 1200, '#1a1e24', 2, .4); speckle(col, S, 400, '#6a7078', 1.5, .3);
    for (let y = 0; y < S; y += 32) for (let x = 0; x < S; x += 32) { col.fillStyle = Math.random() < .35 ? '#ffd890' : '#0c1018'; col.globalAlpha = .9; col.fillRect(x + 8, y + 8, 16, 18); h.fillStyle = '#404040'; h.fillRect(x + 6, y + 6, 20, 22); }
    col.globalAlpha = 1;
  }, { strength: 2 });
  const lit = conc.repeat(2, 4); const tower = pbr('#ffffff', { tex: lit, rough: .55, metal: .3 }); tower.emissiveMap = lit.map; tower.emissive = new Color('#ff9a40'); tower.emissiveIntensity = .35;
  MT = {
    tower, roof: pbr('#262a30', { rough: .8 }), water: pbr('#0c1a24', { rough: .05, metal: .7 }),
    mast: pbr('#9aa4b0', { rough: .25, metal: 1 }), anchor: pbr('#ffd23a', { glow: 3 }), next: pbr('#4ad8ff', { glow: 4 }),
    suit: pbr('#1c3f8a', { rough: .45, sheen: 1 }), cape: pbr('#e8323a', { rough: .6, side: THREE.DoubleSide }), skin: pbr('#f0c8a0', { rough: .6 }), visor: pbr('#20e0ff', { glow: 1.5, rough: .1 }),
    rope: pbr('#c8f4ff', { glow: 2.5 }), gem: pbr('#b070ff', { glow: 3, rough: .1 }), beacon: pbr('#ff3030', { glow: 4 }),
  };
  return MT;
}
function makeHero() {
  const m = looks(), g = new Group();
  const body = new Mesh(new CapsuleGeometry(.32, .7, 6, 12), m.suit); body.position.y = 0; g.add(body);
  const head = new Mesh(new SphereGeometry(.26, 18, 14), m.skin); head.position.y = .72; g.add(head);
  const visor = new Mesh(rbox(.36, .1, .1, .04), m.visor); visor.position.set(0, .76, .2); g.add(visor);
  // Shoulder and hip pivots let the runner tuck and reach as the line tightens.
  const cloth = new PlaneGeometry(.84, 1.25, 3, 6); cloth.translate(0, -.625, 0);
  const cape = new Mesh(cloth, m.cape); cape.position.set(0, .42, -.25); g.add(cape);
  const sleeve = new CapsuleGeometry(.105, .5, 3, 8), shin = new CapsuleGeometry(.125, .49, 3, 8);
  const arms = [], legs = [];
  for (const side of [-1, 1]) {
    const shoulder = new Group(), hip = new Group(); g.add(shoulder, hip);
    shoulder.position.set(.32 * side, .38, 0); hip.position.set(side * .145, -.43, 0);
    const arm = new Mesh(sleeve, m.suit), leg = new Mesh(shin, m.suit);
    arm.position.y = -.25; leg.position.y = -.25; shoulder.add(arm); hip.add(leg);
    const glove = new Mesh(shin, m.mast), boot = new Mesh(shin, m.roof);
    glove.scale.set(1, .32, 1); glove.position.y = -.59; shoulder.add(glove);
    boot.scale.set(1, .43, 1.3); boot.position.set(0, -.56, .04); hip.add(boot);
    arms.push(shoulder); legs.push(hip);
  }
  const helmet = new Mesh(new SphereGeometry(.27, 12, 8), m.suit); helmet.position.set(0, .77, -.035); g.add(helmet);
  const band = new Mesh(new CylinderGeometry(.278, .278, .06, 14), m.visor); band.position.y = .76; g.add(band);
  g.traverse(o => { if (o.isMesh) o.castShadow = true; });
  g.userData = { cape, arms, legs };
  return g;
}

function make(api) {
  const K = gs.tweak('Feel', { crystal: [8, 1, 20, 1, 'bonus points'], chance: [.9, .5, 1, 'crystal chance per anchor'] });
  let W = 300, H = 300;
  const timers = new Timers(), later = (fn, ms) => timers.after(ms / 1000, fn);   // game-time delays: they pause with the game
  let v, hero, water, rope, ropeMesh, anchors, towers, gems, gemMesh, sunL, rain, spark, built, mx = new Object3D();
  let press = false, p, vel, hook, steer, holding, fingers, keys, t, dist, bonus, msg, flashT, nextBolt, best, farZ, gemN, swingT;
  const ready = new Ready({ eat: false, text: 'Hold to hook on' });     // the hero hangs in the air until the first touch
  let fdt = 1 / 60;
  const tmp = new Vector3(), tmp2 = new Vector3(), camPos = new Vector3();

  function setup() {
    v = new HDView({ bg: '#0d121c', fog: .022, env: .35, sky: '#5a6a8a', ground: '#141820', amb: .55, fov: 68 }).lampLights(30);
    v.exposure = 1; v.bloom = .7;
    sunL = sun('#a8b8e0', 1.2, 24, [.3, 1, -.4]); v.scene.add(sunL, sunL.target); v.onTier(T => sunL.setTier(T));
    // a storm at night: everything soaked and shining, haze glowing round the lamps, lens flare and grain (the game's own moon and colours kept)
    v.look('night rain', { sun: false, bg: '#0d121c', sky: '#5a6a8a', ground: '#141820', amb: .55, env: .35, exposure: 1, bloom: .7, glare: .3, air: { haze: .01, colour: '#0e121c', sunColour: '#1c2436', mist: 0, clouds: 0, wet: .45 }, eye: { amount: .3, min: .85, max: 1.2, speed: .7 }, flare: { strength: .3, threshold: .55, dirt: .45, tint: [1, .85, .7] }, film: { halation: .3, grain: 1.6, fringe: .02 } });
    water = new Mesh(new PlaneGeometry(800, 1200), looks().water); water.rotation.x = -Math.PI / 2; water.position.set(0, -14, 300); v.scene.add(water);
    hero = makeHero(); hero.scale.setScalar(1.3); v.scene.add(hero);
    ropeMesh = new Mesh(new CylinderGeometry(.035, .035, 1, 6), looks().rope); ropeMesh.scale.setScalar(0); v.scene.add(ropeMesh);
    // pools reused as the city scrolls by
    towers = new InstancedMesh(new BoxGeometry(1, 1, 1), looks().tower, 120); towers.castShadow = towers.receiveShadow = true; towers.frustumCulled = false; v.scene.add(towers);
    const mastGeo = new CylinderGeometry(.12, .18, 1, 8), armGeo = new BoxGeometry(.2, .2, 3);
    const targetGeo = new OctahedronGeometry(.45), lightGeo = new SphereGeometry(.12, 8, 6);
    anchors = []; for (let i = 0; i < 14; i++) {
      const g = new Group(), m = looks();
      const mast = new Mesh(mastGeo, m.mast); mast.castShadow = true; g.add(mast);
      const arm = new Mesh(armGeo, m.mast); arm.position.set(0, .5, 1.3); g.add(arm);
      const ring = new Mesh(targetGeo, m.anchor); ring.position.set(0, .5, 2.8); g.add(ring);
      const bea = new Mesh(lightGeo, m.beacon); g.add(bea);
      const brace = new Mesh(armGeo, m.mast); brace.rotation.x = -.68; brace.scale.set(.55, .55, 1.05); g.add(brace);
      const roof = new Mesh(armGeo, m.roof); g.add(roof);
      g.userData = { mast, arm, ring, bea, brace, roof }; v.scene.add(g); anchors.push({ g, p: new Vector3(), used: false });
    }
    gemMesh = new InstancedMesh(new OctahedronGeometry(.4), looks().gem, 30); gemMesh.frustumCulled = false; v.scene.add(gemMesh);
    rain = new Particles(v, { max: 500, additive: true }); spark = new Particles(v, { max: 300, additive: true });
  }
  // lay out anchors + towers ahead of the player
  let tI = 0, aI = 0;
  function spawnAnchor(z) {
    const a = anchors[aI++ % anchors.length], x = rnd(-7, 7), y = rnd(18, 27) + Math.min(6, z / 600);
    a.g.visible = true; a.p.set(x, y, z); a.used = false;
    // a tower under it; the anchor is the tip of a crane arm on its roof
    const roof = rnd(-4, 3.5), base = -14, w = rnd(9, 15), d = rnd(9, 15);
    a.g.position.set(x, roof, z - 2.8); const mh = y - .5 - roof; a.g.userData.mast.scale.y = mh; a.g.userData.mast.position.y = mh / 2;
    a.g.userData.ring.position.set(0, mh + .5, 2.8); a.g.userData.arm.position.set(0, mh + .5, 1.3); a.g.userData.bea.position.y = mh + .7;
    a.g.userData.brace.position.set(0, mh - .5, 1.25);
    a.g.userData.roof.scale.set(w * 5.1, 1.4, d / 3 + .12);
    mx.position.set(x, (roof + base) / 2, z - 2.8); mx.rotation.set(0, 0, 0); mx.scale.set(w, roof - base, d); mx.updateMatrix(); towers.setMatrixAt(tI++ % 120, mx.matrix);
    // side towers for the skyline
    for (const s of [-1, 1]) { const tw = rnd(10, 20), th = rnd(20, 60); mx.position.set(s * rnd(24, 40), base + th / 2, z + rnd(-6, 6)); mx.scale.set(tw, th, rnd(10, 18)); mx.updateMatrix(); towers.setMatrixAt(tI++ % 120, mx.matrix); }
    towers.instanceMatrix.needsUpdate = true;
    // a crystal or two in the arc before it
    if (Math.random() < K.chance) { const k = gemN++ % 30; gems[k] = { p: new Vector3(x + rnd(-3, 3), y - rnd(6, 11), z - rnd(6, 9)), on: true }; }
    farZ = z;
  }
  function bestAnchor() {
    let best = null, bs = -1e9;
    for (const a of anchors) {
      if (!a.g.visible) continue;
      const dz = a.p.z - p.z, dd = a.p.distanceTo(p);
      if (dz < 1 || dd > 34 || a.p.y < p.y - 2) continue;
      const s = -Math.abs(dz - 13) - Math.abs(a.p.x - p.x) * .6;
      if (s > bs) { bs = s; best = a; }
    }
    return best;
  }
  function attach() {
    const a = bestAnchor(); if (!a) { msg = { txt: 'NOTHING IN RANGE', l: .7, col: '#ff8a8a' }; return; }
    hook = a; hook.L = a.p.distanceTo(p) * .9; swingT = 0; a.used = true;
    haptic('medium'); tone(900, { len: .08, wave: 'square', vol: .04, slide: -500 }); noise(.08, { vol: .05, from: 5000, to: 2000, filter: 'highpass' });
  }
  function release() { if (!hook) return; hook = null; tone(500, { len: .1, wave: 'triangle', vol: .04, slide: 300 }); haptic('light'); }
  function bolt() {
    flashT = .25; nextBolt = rnd(3, 7); haptic('heavy');
    later(() => { noise(1.2, { vol: .16, from: 900, to: 40 }); haptic('medium'); }, 250);
    const x = rnd(-60, 60), z = p.z + rnd(40, 120); let y = 70;
    for (let i = 0; i < 40; i++) { const nx = x + rnd(-4, 4); spark.emit({ x: nx, y, z, life: .25, size: .9, col: [3, 3.5, 6] }); y -= 2; }
  }
  function update(dt) { timers.update(dt);
    fdt = dt; if (!ready.update(dt)) return fx(dt);
    t += dt; flashT = Math.max(0, flashT - dt); nextBolt -= dt; if (nextBolt <= 0) bolt();
    if (msg) { msg.l -= dt; if (msg.l <= 0) msg = null; }
    const k = keys; let s = steer;
    if (k.has('ArrowLeft') || k.has('a')) s = -1; else if (k.has('ArrowRight') || k.has('d')) s = 1;
    const want = holding || k.has(' ');
    if (press && !hook) attach(); press = false; if (!want && hook) release();   // a new press fires the hook; letting go releases
    vel.y -= G * dt; vel.x += -s * 12 * dt; vel.x *= Math.exp(-.8 * dt);
    if (hook) {
      swingT += dt;
      // a little pull and a forward pump on the downswing keep the swing lively
      tmp.copy(hook.p).sub(p); const below = tmp.y > 0;
      if (below && vel.z < 30) vel.z += 9 * dt;
      hook.L = Math.max(6, hook.L - dt * 1.5);
    }
    p.addScaledVector(vel, dt);
    if (hook) {
      tmp.copy(p).sub(hook.p); const d = tmp.length();
      if (d > hook.L) { tmp.multiplyScalar(1 / d); p.copy(hook.p).addScaledVector(tmp, hook.L); const out = vel.dot(tmp); if (out > 0) vel.addScaledVector(tmp, -out); }
      // swung past the anchor: it lets go on its own
      if (p.z > hook.p.z + 4 && p.y > hook.p.y - 2) release();
    }
    if (vel.length() > 42) vel.setLength(42);
    // distance + crystals
    const dz = Math.floor(p.z / 10); if (dz > dist) { dist = dz; api.score(dist + bonus); }
    for (const g of gems) if (g?.on && g.p.distanceTo(p) < 1.6) {
      g.on = false; bonus += K.crystal; api.score(dist + bonus); sounds.coin(1.2); haptic('success'); msg = { txt: '+' + K.crystal, l: .8, col: '#d0a0ff' };
      for (let i = 0; i < 30; i++) spark.emit({ x: g.p.x, y: g.p.y, z: g.p.z, vx: rnd(-5, 5), vy: rnd(-5, 5), vz: rnd(-5, 5), life: .5, size: .12, col: [2.5, 1.2, 4], drag: 2 });
    }
    while (farZ < p.z + 140) spawnAnchor(farZ + rnd(16, 23));
    if (p.y < LOW) { haptic('error'); sounds.lose(); return api.over(); }
    fx(dt);
  }
  const rainCol = [.5, .6, .8], rainOpt = { x: 0, y: 0, z: 0, vx: 3, vy: -30, vz: 0, life: .5, size: .04, col: rainCol, a: .55 };
  const lampList = Array.from({ length: 14 }, () => ({ x: 0, y: 0, z: 0, col: '#ffcc66', i: 45 }));
  function fx(dt) {
    rainOpt.vz = -vel.z * .5;
    for (let i = 0; i < 8; i++) { rainOpt.x = p.x + rnd(-16, 16); rainOpt.y = p.y + rnd(0, 14); rainOpt.z = p.z + rnd(-6, 26); rain.emit(rainOpt); }
    rain.update(dt); spark.update(dt);
  }
  function draw(c) {
    if (!v) return;
    hero.position.copy(p); water.position.set(p.x, -14, p.z + 250);
    const sp = vel.length();
    hero.rotation.set(clamp(-vel.y * .02, -.6, .6), Math.atan2(vel.x, Math.max(1, vel.z)) * .5, 0);
    const { cape, arms, legs } = hero.userData;
    cape.rotation.x = .35 + clamp(sp * .035, 0, 1.1) + Math.sin(t * 15) * .08;
    const cloth = cape.geometry.attributes.position;
    for (let i = 0; i < cloth.count; i++) {
      const drop = -cloth.getY(i);
      cloth.setZ(i, drop * .09 * Math.sin(t * 12 - drop * 5 + cloth.getX(i) * 3));
    }
    cloth.needsUpdate = true;
    for (let i = 0; i < 2; i++) {
      legs[i].rotation.x = .35 + (i ? 1 : -1) * (.24 + .19 * Math.sin(t * 6));
      arms[i].rotation.z = (i ? 1 : -1) * (hook ? .22 : .95);
    }
    arms[0].rotation.x = hook ? .75 : .24;
    if (hook) {
      tmp.copy(hook.p).sub(p); const L = tmp.length();
      ropeMesh.position.copy(p).addScaledVector(tmp, .5); ropeMesh.scale.set(1, L, 1);
      ropeMesh.quaternion.setFromUnitVectors(tmp2.set(0, 1, 0), tmp.normalize());
      arms[1].rotation.x = -2.6;
    } else { ropeMesh.scale.setScalar(0); arms[1].rotation.x = -.4; }
    // anchors: the one you'd grab now glows blue
    const nxt = !hook && bestAnchor();
    for (const a of anchors) a.g.userData.ring.material = a === nxt || a === hook ? looks().next : looks().anchor;
    gems.forEach((g, i) => { if (g?.on) { mx.position.copy(g.p); mx.rotation.set(0, t * 2 + i, 0); mx.scale.setScalar(1); } else mx.scale.setScalar(0); mx.updateMatrix(); gemMesh.setMatrixAt(i, mx.matrix); });
    gemMesh.count = gems.length; gemMesh.instanceMatrix.needsUpdate = true;
    // camera behind, a bit above and to the side
    tmp.set(p.x * .6 + 2, p.y + 4, p.z - 12);
    if (!camPos.lengthSq() || camPos.distanceTo(tmp) > 30) camPos.copy(tmp); camPos.lerp(tmp, 1 - Math.pow(.9, fdt * 60));
    v.cam.position.copy(camPos); v.cam.lookAt(p.x * .8, p.y + 1, p.z + 10);
    const fov = 66 + clamp((sp - 15) * .5, 0, 14); if (Math.abs(v.cam.fov - fov) > .2) { v.cam.fov += (fov - v.cam.fov) * (1 - Math.pow(.9, fdt * 60)); v.cam.updateProjectionMatrix(); }
    sunL.follow(p.x, 0, p.z + 10);
    for (let i = 0; i < anchors.length; i++) { const a = anchors[i].p, l = lampList[i]; l.x = a.x; l.y = a.y + 1; l.z = a.z; l.i = anchors[i].g.visible ? 45 : 0; }
    v.placeLamps(lampList, p.x, p.y, p.z, t);
    v.exposure = 1 + flashT * 6; v.hemi.intensity = .55 + flashT * 6;
    v.hurt = p.y < LOW + 4 ? (LOW + 4 - p.y) / 4 * .6 : 0;
    v.render(c, W, H); hud(c, sp, nxt);
  }
  let _hudU = -1, _hudFontScore = '', _hudFontSub = '', _hudFontWarn = '', _hudFontMsg = '', _hudFontHint = '', _lastScore = -1, _scoreStr = '0', _lastDistM = -1, _lastKmh = -1, _subStr = '0 M · 0 KM/H';
  function hud(c, sp, nxt) {
    const u = Math.min(W, H) / 300;
    if (u !== _hudU) {
      _hudU = u; _hudFontScore = `800 ${16 * u}px Rubik, sans-serif`; _hudFontSub = `700 ${7 * u}px Rubik, sans-serif`;
      _hudFontWarn = `800 ${12 * u}px Rubik, sans-serif`; _hudFontMsg = `800 ${16 * u}px Rubik, sans-serif`; _hudFontHint = `600 ${8.5 * u}px Rubik, sans-serif`;
    }
    const sc = dist + bonus, dm = dist * 10, kmh = Math.round(sp * 3.6);
    if (sc !== _lastScore) { _lastScore = sc; _scoreStr = String(sc); }
    if (dm !== _lastDistM || kmh !== _lastKmh) { _lastDistM = dm; _lastKmh = kmh; _subStr = dm + ' M · ' + kmh + ' KM/H'; }
    c.save(); c.textBaseline = 'middle';
    c.fillStyle = '#05070cb0'; c.beginPath(); c.roundRect(8 * u, 8 * u, 92 * u, 34 * u, 10 * u); c.fill();
    c.fillStyle = '#fff'; c.textAlign = 'left'; c.font = _hudFontScore; c.fillText(_scoreStr, 16 * u, 22 * u);
    c.font = _hudFontSub; c.fillStyle = '#9fd8ff'; c.fillText(_subStr, 16 * u, 35 * u);
    // height warning
    if (p.y < LOW + 5) { c.textAlign = 'center'; c.fillStyle = '#ff6070'; c.font = _hudFontWarn; c.fillText('TOO LOW! HOOK ON', W / 2, H * .2); }
    // where the next anchor is, when it's off to the side
    if (nxt) { const [sx, sy, sz] = v.toScreen(nxt.p.x, nxt.p.y, nxt.p.z); if (sz < 1 && sx > 0 && sx < W && sy > 0 && sy < H) { c.strokeStyle = '#4ad8ff'; c.lineWidth = 2 * u; c.beginPath(); c.arc(sx, sy, 12 * u + Math.sin(t * 8) * 2 * u, 0, 7); c.stroke(); } }
    if (msg) { c.textAlign = 'center'; c.globalAlpha = clamp(msg.l * 2, 0, 1); c.fillStyle = msg.col; c.font = _hudFontMsg; c.fillText(msg.txt, W / 2, H * .3); c.globalAlpha = 1; }
    if (ready.playing && t < 4) {
      const hint = 'Hold to hook · release to fly · slide to steer';
      c.font = _hudFontHint;
      const pw = Math.min(W - 24, c.measureText(hint).width + 20 * u), ph = 20 * u, py = H * .82 - ph / 2;
      c.fillStyle = '#05070ccc'; c.beginPath(); c.roundRect(W / 2 - pw / 2, py, pw, ph, ph / 2); c.fill();
      c.strokeStyle = '#ffffff26'; c.lineWidth = 1; c.stroke();
      c.textAlign = 'center'; c.fillStyle = '#f2f5fb'; c.fillText(hint, W / 2, H * .82, pw - 12 * u);
    }
    c.restore();
    ready.draw(c, W, H, { size: 13 * u, y: H * .8 });
  }
  const self = {
    reset() { timers.clear();
      if (!v) setup();
      p = new Vector3(0, 16, 0); vel = new Vector3(0, 4, 16); hook = null; steer = 0; holding = false; fingers = {}; keys = new Set();
      t = 0; dist = 0; bonus = 0; msg = null; flashT = 0; nextBolt = 2.5; farZ = 0; gemN = 0; gems = []; tI = 0; aI = 0; swingT = 0;
      for (let i = 0; i < 120; i++) { mx.scale.setScalar(0); mx.updateMatrix(); towers.setMatrixAt(i, mx.matrix); }
      press = false; for (const a of anchors) a.g.visible = false;
      spawnAnchor(8); while (farZ < 140) spawnAnchor(farZ + rnd(16, 23));
      camPos.set(0, 0, 0); rain.clear(); spark.clear(); spark.emit({ x: 0, y: -999, z: 0, life: .2, size: 0, col: [0, 0, 0] }); v.warmed = false; ready.reset();
    },
    resize(w, h) { W = w; H = h; },
    update, draw,
    fx(dt) { if (v) { rain.update(dt); spark.update(dt); } },
    // a finger on the left half steers (when another finger holds the hook); otherwise any finger holds the hook and steers by sliding
    down(x, y, id = 0) {
      ready.go();
      const f = { id, ax: x, x };
      if (!fingers.hook && (x >= W / 2 || fingers.steer)) { fingers.hook = f; holding = true; press = true; }
      else if (!fingers.steer) { fingers.steer = f; if (!fingers.hook) { fingers.hook = f; holding = true; press = true; } }
    },
    move(x, y, pr, id = 0) { if (!pr) return; if (fingers.steer?.id === id) steer = clamp((x - fingers.steer.ax) / (W * .15), -1, 1); else if (fingers.hook?.id === id && !fingers.steer) steer = clamp((x - fingers.hook.ax) / (W * .15), -1, 1); },
    up(x, y, id = 0) {
      if (fingers.hook?.id === id) { fingers.hook = null; holding = false; if (fingers.steer?.id === id) fingers.steer = null; steer = fingers.steer ? steer : 0; }
      else if (fingers.steer?.id === id) { fingers.steer = null; steer = 0; }
    },
    key(k, d) { if (d) ready.go(); if (d && k === ' ' && !keys.has(' ')) press = true; if (d) keys.add(k); else keys.delete(k); },
  };
  return self;
}

export default {
  id: 'storm-hook',
  title: 'Storm Hook',
  tag: 'Next Gen · Action',
  retro: true, era: 'nextgen', pal: 'grape',
  w: 300, h: 300, maxW: 600, maxH: 420,
  goal: 60, reward: 25,
  music: 'epic',
  hint: 'Hold to grapple a glowing anchor, slide to steer through crystals and release to fly.',
  traits: ['theme:city'],
  make,
};

import gs from '../gamescroll.js';
const { sounds, tone, noise } = gs.sound;
const { haptic, want, heading: compass } = gs.device;
const { clamp, rnd, hash } = gs.util;
const { Particles, pbr, rbox, surface, speckle, THREE } = gs.hd;
const { ARView, arNote, FLOOR } = gs.ar;
const { distance, bearing, offset } = gs.geo;
const { Group, Mesh, Vector3, CylinderGeometry, TorusGeometry, BoxGeometry, ConeGeometry, MeshBasicMaterial, AdditiveBlending, Color } = THREE;

// Treasure Drop: once a day a treasure chest lands somewhere 100 to 300 m from where you are. No map:
// follow the beam of light through the camera and the WARMER / COLDER buzzes in your hand. Get within
// about 20 m and the chest drops onto the ground in front of you; tap it to smash the lock and grab
// the loot. Already opened today's? Crack a practice chest instead. Location off? Practice chest too.
const NEAR = 20, LOCK = 6;

let MT = null;
function looks() {
  if (MT) return MT;
  const planks = surface(128, ({ col, h, size: S }) => { for (let y = 0; y < S; y += 32) { const v = 90 + Math.random() * 30 | 0; col.fillStyle = `rgb(${v + 40},${v},${v - 40})`; col.fillRect(0, y, S, 32); h.fillStyle = '#000'; h.fillRect(0, y, S, 3); for (let i = 0; i < 6; i++) { col.fillStyle = '#0002'; col.fillRect(0, y + rnd(4, 28), S, 1); } } speckle(col, S, 600, '#2a1608', 1.5, .3); }, { strength: 2.5 });
  MT = { wood: pbr('#ffffff', { tex: planks, rough: .75 }), lidWood: pbr('#ffffff', { tex: planks, rough: .75, side: THREE.DoubleSide }), gold: pbr('#ffc838', { rough: .2, metal: 1 }), lock: pbr('#c8ccd4', { rough: .25, metal: 1 }), dark: pbr('#1a0e06', { rough: .9 }),
    coin: pbr('#ffd040', { rough: .15, metal: 1, glow: .3 }), gem: ['#ff3a6a', '#3ad0ff', '#7aff6a'].map(c => pbr(c, { rough: .05, glow: 1.2, clear: 1 })),
    beam: new MeshBasicMaterial({ color: new Color(2.2, 1.8, .6), transparent: true, opacity: .55, depthWrite: false, blending: AdditiveBlending }) };
  return MT;
}
function makeChest() {
  const m = looks(), g = new Group();
  const box = new Mesh(rbox(.5, .3, .34, .02), m.wood); box.position.y = .15; g.add(box);
  const inside = new Mesh(new BoxGeometry(.46, .02, .3), m.dark); inside.position.y = .29; g.add(inside);
  const straps = rbox(.04, .31, .35, .008);
  const studs = new THREE.InstancedMesh(new THREE.SphereGeometry(.012, 8, 5), m.lock, 8);
  let index = 0;
  for (const x of [-.2, .2]) for (const y of [.064, .22]) for (const z of [-.176, .176]) {
    studs.setMatrixAt(index++, new THREE.Matrix4().makeTranslation(x, y, z));
  }
  const rail = new Mesh(rbox(.515, .025, .358, .006), m.gold);
  rail.position.y = .023; g.add(studs, rail);
  for (const x of [-.2, .2]) { const band = new Mesh(straps, m.gold); band.position.set(x, .155, 0); g.add(band); }
  const lid = new Group(); lid.position.set(0, .3, -.17); g.add(lid);
  const top = new Mesh(new CylinderGeometry(.17, .17, .5, 20, 1, false, 0, Math.PI), m.lidWood); top.rotation.z = Math.PI / 2; top.position.set(0, 0, .17); lid.add(top);
  const bands = new CylinderGeometry(.175, .175, .04, 20, 1, false, 0, Math.PI);
  for (const x of [-.2, .2]) { const band = new Mesh(bands, m.gold); band.rotation.z = Math.PI / 2; band.position.set(x, 0, .17); lid.add(band); }
  const lock = new Group(); lock.position.set(0, .26, .185); g.add(lock);
  const jewel = new Mesh(new THREE.OctahedronGeometry(.026), m.gem[1]);
  jewel.position.z = .018; jewel.scale.set(.8, 1.12, .55); lock.add(jewel);
  const body = new Mesh(rbox(.08, .09, .03, .01), m.lock); lock.add(body); const shack = new Mesh(new TorusGeometry(.028, .007, 8, 16, Math.PI), m.lock); shack.position.y = .045; lock.add(shack);
  g.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  g.userData = { lid, lock };
  return g;
}
const day = (offsetDays = 0) => { const d = new Date(); d.setDate(d.getDate() + offsetDays); return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`; };

function make(api) {
  const K = gs.tweak('Feel', { seek: [1.1, .5, 2, 'seconds to lock onto each beacon'] });
  let W = 300, H = 460;
  want('motion');
  let v, chest, beam, loot, sparks, dust;
  let generation = 0, drag, seekYaw, delta, held, beacons, huntTime;
  let state, save, me, chestAt, dist, lastDist, accuracy, practice, taps, score, t, msg, stopWatch, pingT, dropT, chestPos, startDist;
  const tmp = new Vector3();

  function setup() {
    v = new ARView();
    chest = makeChest(); chest.visible = false; v.scene.add(chest);
    beam = new Mesh(new CylinderGeometry(.35, .35, 40, 16, 1, true), looks().beam); beam.visible = false; v.scene.add(beam);
    // A hovering jewel and orbiting rings mark the centre of the search column.
    const relic = new Mesh(new THREE.OctahedronGeometry(.14), looks().gem[1]);
    const ringGeo = new TorusGeometry(.22, .012, 6, 24);
    const orbit = new Mesh(ringGeo, looks().gold);
    const cross = new Mesh(ringGeo, looks().gold);
    cross.rotation.y = Math.PI / 2;
    relic.add(orbit, cross); beam.userData.relic = relic;
    v.scene.add(relic); relic.visible = false;
    loot = []; sparks = new Particles(v, { max: 400, additive: true }); dust = new Particles(v, { max: 120, additive: false });
  }
  function say(txt, col = '#fff', l = 1.6, sub) { msg = { txt, col, l, sub }; }
  async function locate() {
    state = 'locating';
    const round = generation;
    let loc;
    try { loc = await api.location(); } catch { loc = null; }
    if (generation !== round || state !== 'locating') return;
    if (!loc || !loc.real) return roomHunt();
    me = loc; save = api.load({ day: '', lat: 0, lon: 0, opened: false, streak: 0, lastDay: '' });
    if (save.day !== day()) {
      // today's chest: a direction and distance picked from the date, from where you are now
      const h = hash(day() + ':' + Math.round(loc.lat * 100) + ':' + Math.round(loc.lon * 100)), ang = (h % 3600) / 10 * Math.PI / 180, d = 100 + (h >>> 12) % 200;
      const c = offset(loc, Math.sin(ang) * d, Math.cos(ang) * d); save = { ...save, day: day(), lat: c.lat, lon: c.lon, opened: false }; api.save(save);
    }
    if (save.opened) { state = 'done-today'; return; }
    chestAt = { lat: save.lat, lon: save.lon }; dist = distance(me, chestAt); lastDist = dist; startDist = dist; accuracy = loc.accuracy || 15;
    state = 'hunt'; say('TODAY\'S CHEST HAS LANDED', '#ffd040', 2.4, `${Math.round(dist)} m away · follow the light`);
    stopWatch = api.watchLocation(p => {
      if (round !== generation || !p.real || state !== 'hunt') return; me = p; accuracy = p.accuracy || accuracy; const d = distance(me, chestAt);
      if (d < lastDist - 6) { say('WARMER', '#ff9a40', 1); haptic('success'); lastDist = d; } else if (d > lastDist + 6) { say('COLDER', '#6ac8ff', 1); haptic('warning'); lastDist = d; }
      dist = d; if (dist < Math.max(NEAR, accuracy * 1.2)) drop("You're here!");
    });
  }
  function roomHunt() {
    if (stopWatch) { stopWatch(); stopWatch = null; }
    practice = true; state = 'seek'; beacons = 0; huntTime = 0; msg = null;
    nextBeacon();
  }
  function nextBeacon() {
    delta = rnd(.75, 1.65) * (Math.random() < .5 ? -1 : 1);
    seekYaw = v.heading() + delta; held = 0; pingT = 0;
    beam.visible = true; beam.scale.x = beam.scale.z = .42;
  }
  function seek(dt) {
    huntTime += dt;
    const e = v.eyePos, turn = seekYaw - v.heading();
    beam.position.set(e.x - 4 * Math.sin(seekYaw), FLOOR + 20, e.z - 4 * Math.cos(seekYaw));
    delta = Math.atan2(Math.sin(turn), Math.cos(turn));
    const relic = beam.userData.relic;
    relic.visible = true;
    relic.position.set(beam.position.x, e.y - .65 + Math.sin(t * 2) * .09, beam.position.z);
    relic.rotation.set(.5, t * 1.5, .45);
    relic.scale.setScalar(1 + held / K.seek * .5);
    const error = Math.abs(delta);
    pingT -= dt;
    if (pingT <= 0) {
      pingT = .18 + Math.min(1, error);
      tone(920 - Math.min(1, error) * 420, { len: .06, wave: 'sine', vol: .03 });
    }
    held = error < .13 ? held + dt : Math.max(0, held - dt * 2);
    if (held >= K.seek) {
      haptic('success');
      if (++beacons === 3) drop('All three beacons found!');
      else nextBeacon();
    }
  }
  function drop(sub) {
    if (stopWatch) { stopWatch(); stopWatch = null; }
    beam.userData.relic.visible = false;
    state = 'drop'; dropT = 0; taps = 0; beam.visible = false;
    const yaw = v.heading(), e = v.eyePos; chestPos = new Vector3(e.x - Math.sin(yaw) * 2.2, FLOOR, e.z - Math.cos(yaw) * 2.2);
    chest.position.set(chestPos.x, FLOOR + 6, chestPos.z); chest.rotation.set(0, yaw + rnd(-.4, .4), 0); chest.visible = true; chest.userData.lid.rotation.x = 0; chest.userData.lock.visible = true;
    say(practice ? 'PRACTICE CHEST' : 'TREASURE!', '#ffd040', 2, sub); tone(200, { len: .8, wave: 'sine', vol: .06, slide: -150 });
  }
  function hitLock() {
    if (state !== 'locked') return;
    taps++; haptic(taps >= LOCK ? 'heavy' : 'medium'); tone(1200 + taps * 80, { len: .05, wave: 'square', vol: .05 }); noise(.06, { vol: .06, from: 6000, to: 2000, filter: 'highpass' });
    chest.userData.shake = .25; const lp = chest.userData.lock.getWorldPosition(tmp);
    for (let i = 0; i < 10; i++) sparks.emit({ x: lp.x, y: lp.y, z: lp.z, vx: rnd(-1, 1), vy: rnd(.3, 1.5), vz: rnd(-1, 1), life: .3, size: .02, col: [4, 3, 1.2], drag: 2, grav: 4 });
    if (taps >= LOCK) open();
  }
  function open() {
    state = 'open'; dropT = 0; chest.userData.lock.visible = false; sounds.win(); haptic('success');
    const base = practice ? 500 + Math.max(0, 100 - Math.floor(huntTime * 2)) : 500, streak = practice ? 0 : (save.lastDay === day(-1) ? save.streak + 1 : 1);
    const walkBonus = practice ? 0 : Math.round(Math.min(300, startDist || 0));
    score = base + walkBonus + streak * 50; api.score(score);
    if (!practice) { save = { ...save, opened: true, streak, lastDay: day() }; api.save(save); }
    say(practice ? 'PRACTICE LOOT' : 'TODAY\'S TREASURE!', '#ffd040', 3, practice ? `+${score}` : `+${score}${streak > 1 ? ` · ${streak}-day streak!` : ''}`);
    const m = looks();
    const _gemG = m.gemGeo ||= new ConeGeometry(.025, .05, 6), _coinG = m.coinGeo ||= new CylinderGeometry(.025, .025, .006, 14);
    for (let i = 0; i < 26; i++) { const gem = i % 5 === 0; const o = new Mesh(gem ? _gemG : _coinG, gem ? m.gem[i % 3] : m.coin); o.castShadow = true; o.position.set(chestPos.x, FLOOR + .3, chestPos.z); v.scene.add(o); loot.push({ o, v: new Vector3(rnd(-1.2, 1.2), rnd(2, 4), rnd(-1.2, 1.2)), r: new Vector3(rnd(-12, 12), rnd(-12, 12), rnd(-12, 12)) }); }
  }
  function update(dt) {
    if (!v) return; v.live(); v.look(dt); if (v.calibrating) return;
    t += dt; if (msg) { msg.l -= dt; if (msg.l <= 0) msg = null; }
    if (state === 'start') { locate(); return; }
    if (state === 'locating' && t >= 9) roomHunt();
    if (state === 'seek') seek(dt);
    if (state === 'hunt') {
      // a sonar pulse that gets faster the closer you are
      pingT -= dt; if (pingT <= 0) { pingT = clamp(dist / 60, .5, 4); haptic(dist < 50 ? 'medium' : 'light'); tone(dist < 50 ? 880 : 660, { len: .06, wave: 'sine', vol: .03 }); }
      // the beam of light stands in the chest's direction, if the phone has a compass
      const cd = compass(); beam.visible = cd != null;
      if (cd != null) { const rel = ((bearing(me, chestAt) - cd + 540) % 360 - 180) * Math.PI / 180, yaw = v.heading() - rel, e = v.eyePos, far = clamp(dist * .2, 8, 25); beam.position.set(e.x - Math.sin(yaw) * far, FLOOR + 20, e.z - Math.cos(yaw) * far); }
    }
    if (state === 'drop') {
      dropT += dt; const y = Math.max(FLOOR, FLOOR + 6 - dropT * dropT * 9); chest.position.y = y;
      if (y <= FLOOR) { state = 'locked'; haptic('heavy'); noise(.4, { vol: .12, from: 800, to: 80 }); for (let i = 0; i < 30; i++) dust.emit({ x: chestPos.x + rnd(-.3, .3), y: FLOOR + .03, z: chestPos.z + rnd(-.3, .3), vx: rnd(-1, 1), vy: rnd(.2, .8), vz: rnd(-1, 1), life: 1.2, size: rnd(.08, .18), grow: 2, col: [.6, .55, .5], a: .5, drag: 2 }); }
    }
    if (chest.userData.shake > 0) { chest.userData.shake -= dt; chest.rotation.z = Math.sin(t * 60) * chest.userData.shake * .2; } else chest.rotation.z = 0;
    if (state === 'open') {
      dropT += dt; chest.userData.lid.rotation.x = -Math.min(1.9, dropT * 5);
      if (Math.random() < .5) sparks.emit({ x: chestPos.x + rnd(-.15, .15), y: FLOOR + .32, z: chestPos.z + rnd(-.1, .1), vx: rnd(-.2, .2), vy: rnd(.5, 1.4), vz: rnd(-.2, .2), life: .8, size: .02, col: [4, 3, 1], drag: 1, grav: 1 });
      if (dropT > 4.5) { state = 'done'; v.off(); return api.over(); }
    }
    for (const l of loot) { l.v.y -= 9.8 * dt; l.o.position.addScaledVector(l.v, dt); l.o.rotation.x += l.r.x * dt; l.o.rotation.y += l.r.y * dt; if (l.o.position.y < FLOOR + .01) { l.o.position.y = FLOOR + .01; l.v.y *= -.35; l.v.x *= .6; l.v.z *= .6; l.r.multiplyScalar(.7); } }
    sparks.update(dt); dust.update(dt);
  }
  function draw(c) {
    if (!v) return;
    v.draw(c, W, H);
    if (state === 'locked' || state === 'drop') v.pointers(c, W, H, [{ p: chestPos, col: '#ffd040' }]);
    c.save(); c.textBaseline = 'middle'; c.textAlign = 'center';
    if (state === 'seek') {
      const x = W / 2, y = H * .5, aligned = Math.abs(delta) < .13;
      c.fillStyle = '#10152de6'; c.beginPath(); c.roundRect(x - 124, H - 121, 248, 66, 14); c.fill();
      c.fillStyle = '#ffd040'; c.font = '800 13px Rubik, sans-serif';
      c.fillText('BEACON ' + (beacons + 1) + ' / 3', x, H - 101);
      c.fillStyle = '#fff'; c.font = '600 13px Rubik, sans-serif';
      c.fillText(aligned ? 'Hold steady' : v.sensor ? (delta > 0 ? 'Turn left' : 'Turn right') : (delta > 0 ? 'Drag right to find the light' : 'Drag left to find the light'), x, H - 78);
      c.lineWidth = 6; c.strokeStyle = '#10152dbb'; c.beginPath(); c.arc(x, y, 21, 0, Math.PI * 2); c.stroke();
      c.lineWidth = 3; c.strokeStyle = '#fff'; c.stroke();
      c.strokeStyle = '#ffd040'; c.beginPath(); c.arc(x, y, 21, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * held / K.seek); c.stroke();
    }
    if (state === 'hunt' || state === 'locating') {
      c.fillStyle = '#10152de6'; c.beginPath(); c.roundRect(W / 2 - 78, H * .68, 156, 36, 18); c.fill();
      c.fillStyle = '#ffd040'; c.font = '700 13px Rubik, sans-serif'; c.fillText('Play a room hunt', W / 2, H * .68 + 18);
    }
    if (state === 'hunt') {
      c.fillStyle = '#04110ecc'; c.beginPath(); c.roundRect(W / 2 - 90, 14, 180, 66, 14); c.fill();
      c.fillStyle = '#ffd040'; c.font = '800 30px Rubik, sans-serif'; c.fillText(`${Math.round(dist)} m`, W / 2, 40); c.fillStyle = '#fff'; c.font = '600 10px Rubik, sans-serif'; c.fillText(`to today's chest · GPS ±${Math.round(accuracy)} m`, W / 2, 64);
      const cd = compass();
      if (cd != null) { const rel = ((bearing(me, chestAt) - cd + 540) % 360 - 180) * Math.PI / 180; c.save(); c.translate(W / 2, H - 120); c.rotate(rel); c.fillStyle = '#ffd040'; c.beginPath(); c.moveTo(0, -34); c.lineTo(22, 16); c.lineTo(0, 6); c.lineTo(-22, 16); c.closePath(); c.fill(); c.restore(); c.fillStyle = '#fff'; c.font = '600 11px Rubik, sans-serif'; c.fillText('Walk this way, follow the light', W / 2, H - 70); }
      else { c.fillStyle = '#fff'; c.font = '600 12px Rubik, sans-serif'; c.fillText('No compass: walk and feel WARMER / COLDER', W / 2, H - 80); }
    }
    if (state === 'locating' || state === 'start') { c.fillStyle = '#04110ecc'; c.beginPath(); c.roundRect(W / 2 - 120, H / 2 - 30, 240, 60, 14); c.fill(); c.fillStyle = '#fff'; c.font = '700 13px Rubik, sans-serif'; c.fillText('Finding where today\'s chest landed...', W / 2, H / 2); }
    if (state === 'done-today') {
      c.fillStyle = '#04110ee0'; c.beginPath(); c.roundRect(W / 2 - 130, H / 2 - 70, 260, 140, 16); c.fill();
      c.fillStyle = '#ffd040'; c.font = '800 16px Rubik, sans-serif'; c.fillText("You've opened today's chest", W / 2, H / 2 - 40);
      const now = new Date(), s = Math.max(0, Math.round((new Date(now.getTime()).setHours(24, 0, 0, 0) - now.getTime()) / 1000)); c.fillStyle = '#fff'; c.font = '600 11px Rubik, sans-serif'; c.fillText(`Next one lands in ${Math.floor(s / 3600)}h ${Math.floor(s / 60) % 60}m`, W / 2, H / 2 - 16);
      c.fillStyle = '#ffd040'; c.beginPath(); c.roundRect(W / 2 - 90, H / 2 + 10, 180, 40, 20); c.fill(); c.fillStyle = '#04110e'; c.font = '800 13px Rubik, sans-serif'; c.fillText('CRACK A PRACTICE CHEST', W / 2, H / 2 + 31);
    }
    if (state === 'locked') { c.fillStyle = '#fff'; c.font = '700 13px Rubik, sans-serif'; c.fillText(`Tap the chest to smash the lock (${LOCK - taps})`, W / 2, H - 70); }
    if (msg) { c.globalAlpha = Math.min(1, msg.l * 2); c.lineWidth = 4; c.strokeStyle = '#000a'; c.font = '800 24px Rubik, sans-serif'; c.strokeText(msg.txt, W / 2, H * .28); c.fillStyle = msg.col; c.fillText(msg.txt, W / 2, H * .28); if (msg.sub) { c.font = '600 11px Rubik, sans-serif'; c.fillStyle = '#fff'; c.fillText(msg.sub, W / 2, H * .28 + 22); } c.globalAlpha = 1; }
    c.restore();
    arNote(c, v, W, H);
  }
  const self = {
    reset() {
      if (!v) {
        setup();
        const m = looks();
        m.gemGeo ||= new ConeGeometry(.025, .05, 6); m.coinGeo ||= new CylinderGeometry(.025, .025, .006, 14);
        for (const mt of [m.coin, m.gem[0], m.gem[1], m.gem[2]]) { const w = new Mesh(mt === m.coin ? m.coinGeo : m.gemGeo, mt); w.scale.setScalar(0); w.frustumCulled = false; v.scene.add(w); }
      }
      v?.off(); v?.recenter(); if (stopWatch) { stopWatch(); stopWatch = null; }
      generation++; drag = null; beam.userData.relic.visible = false; chest.userData.shake = 0; beam.scale.set(1, 1, 1);
      state = 'start'; practice = false; taps = 0; score = 0; t = 0; msg = null; pingT = 0; dist = 0; accuracy = 15; me = null; chestAt = null;
      if (v) { chest.visible = false; beam.visible = false; for (const l of loot) v.scene.remove(l.o); loot = []; sparks.clear(); dust.clear(); if (!v.sensor) v.pitch = -.35; }
    },
    resize(w, h) { W = w; H = h; },
    update, draw,
    fx(dt) { if (v) { sparks.update(dt); dust.update(dt); } },
    down(x, y, id) { if (!v || v.input?.('down', x, y, id)) return;
      drag = { id, x, y, moved: false };
    },
    move(x, y, p, id) { if (!v || v.input?.('move', x, y, id, p) || !p || !drag || id !== drag.id) return;
      if (Math.hypot(x - drag.x, y - drag.y) > 6) drag.moved = true;
      if (drag.moved) {
        v.drag(x - drag.x, y - drag.y);
        drag.x = x; drag.y = y;
      }
    },
    up(x, y, id) {
      if (!v || v.input?.('up', x, y, id)) return;
      const moved = drag?.moved; drag = null;
      if (moved) return;
      if ((state === 'hunt' || state === 'locating') && Math.abs(x - W / 2) < 78 && Math.abs(y - H * .68 - 18) < 18) return roomHunt();
      if (state === 'done-today' && Math.abs(x - W / 2) < 90 && Math.abs(y - (H / 2 + 30)) < 22) { return roomHunt(); }
      if (state === 'locked') { const lp = chest.userData.lock.getWorldPosition(tmp), [sx, sy, sz] = v.toScreen(lp.x, lp.y, lp.z); if (sz < 1 && Math.hypot(sx - x, sy - y) < Math.max(60, W * .2)) hitLock(); }
    },
  };
  return self;
}

export default {
  id: 'treasure-drop',
  title: 'Treasure Drop',
  tag: 'AR · Explore · Local',
  retro: true, era: 'ar', pal: 'grape',
  w: 300, h: 460, maxW: 600, maxH: 680,
  goal: 500, reward: 30,
  location: 'precise',
  music: 'mystery',
  hint: 'Follow the daily beam or centre three room beacons by turning or dragging, then tap the chest to crack its lock.',
  traits: ['theme:pirate'],
  make,
};

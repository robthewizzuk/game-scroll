// Ghost Torch: little ghosts are drifting about your room, and you only have a torch. Turn the phone to
// sweep its circle of light across them: a ghost caught in the light shivers, then pops into sparkles.
// They creep closer while you're not looking. Let one reach you and it blows out a candle. Three candles.
import gs from '../gamescroll.js';
const { sounds, sfx, notes } = gs.sound;
const { haptic, want } = gs.device;
const { Juice } = gs.juice;
const { Gestures } = gs.controls;
const { Ready } = gs.rounds;
const { Particles, pbr, THREE } = gs.hd;
const { ARView, arNote } = gs.ar;
const { rnd } = gs.util;

let W = 300, H = 460;

function make(api) {
  want('motion');
  const KN = gs.tweak('Feel', {
    spawnStart: [3.6, 1, 8, 0.2, 'seconds between ghosts at the start'],
    spawnMin: [1.6, 0.5, 5, 0.2, 'fastest ghost spawn gap (s)'],
    litNeed: [1, 0.3, 3, 0.1, 'seconds in the light to pop a ghost'],
    driftMax: [0.45, 0, 1.5, 0.05, 'how fast a lit ghost slides out of the beam (rad/s)'],
  });
  const fx = new Juice();
  const ready = new Ready({ eat: false, text: 'Tap to switch on your torch' });
  let v, geo, ghostPool, ptrPool, ptrBuf, ghosts, sparks, score, candles, t, playT, spawnT, tickT, ended, grdOn, grdOff;
  const g = new Gestures({
    tap: () => { if (ready.go()) { sounds.click(); haptic('light'); } },
    drag: (x, y, dx, dy) => { ready.go(); v?.drag(-dx, -dy); },
  });
  const R = () => Math.min(W, H) * .26;   // the torch circle on screen

  function setup() {
    v = new ARView();
    sparks = new Particles(v, { max: 400, additive: true });
    geo = { head: new THREE.SphereGeometry(.2, 20, 14), eye: new THREE.SphereGeometry(.035, 8, 6) };
    ghostPool = []; ptrPool = []; ptrBuf = [];
    // Wavy cloth hem. All ghosts share a single silhouette and only vary in opacity.
    const cloth = new THREE.CylinderGeometry(.197, .25, .33, 24, 3, true);
    const pos = cloth.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const fall = (.165 - pos.getY(i)) / .33;
      const phase = 6 * Math.atan2(pos.getX(i), pos.getZ(i));
      pos.setY(i, pos.getY(i) + .052 * fall * fall * Math.cos(phase));
      pos.setX(i, pos.getX(i) + .045 * fall * fall);
    }
    cloth.computeVertexNormals(); geo.skirt = cloth;
    for (let i = 0; i < 7; i++) {
      const m = makeGhost(); m.userData.free = true; m.visible = false; ghostPool.push(m);
    }
  }
  function makeGhost() {
    const m = new THREE.Group();
    const mat = pbr('#e8f0ff', { glow: .8, rough: .4, transparent: true, opacity: .1, depthWrite: false });
    const head = new THREE.Mesh(geo.head, mat); head.position.y = .1;
    const skirt = new THREE.Mesh(geo.skirt, mat); skirt.position.y = -.065;
    const eyeMat = new THREE.MeshBasicMaterial({ color: '#101020', transparent: true, opacity: .1 });
    const e1 = new THREE.Mesh(geo.eye, eyeMat), e2 = e1.clone(); e1.position.set(-.07, .14, .18); e2.position.set(.07, .14, .18);
    const mouth = e1.clone(); mouth.position.set(0, .027, .20); mouth.scale.set(.62, .8, .47);
    const arms = [-1, 1].map(side => {
      const arm = new THREE.Mesh(geo.eye, mat);
      arm.scale.set(2.6, 1.1, 1.3); arm.position.set(.226 * side, -.04, .02); return arm;
    });
    m.add(head, skirt, e1, e2, mouth, ...arms);
    m.userData = { mat, eyeMat, arms, mouth, free: false };
    v.scene.add(m); return m;
  }
  function drop(gh) { gh.m.visible = false; gh.m.userData.free = true; }
  function ghostMesh() {
    for (let i = 0; i < ghostPool.length; i++) if (ghostPool[i].userData.free) { const m = ghostPool[i]; m.userData.free = false; m.visible = true; m.scale.setScalar(1); return m; }
    const m = makeGhost(); ghostPool.push(m); return m;
  }
  function addGhost(first = false) {
    // anywhere round you; with no gyro, mostly in front so dragging finds them quickly
    const spread = v.sensor ? Math.PI : Math.PI * .5, a = first ? 0 : rnd(-spread, spread), d = first ? 2.6 : rnd(3, 4.5);
    const m = ghostMesh();
    ghosts.push({ m, a, d, y: first ? 0 : rnd(-.4, .6), lit: 0, bob: Math.random() * 6, speed: rnd(.12, .2) + Math.min(.2, playT / 400), drift: rnd(.2, KN.driftMax) * (Math.random() < .5 ? -1 : 1) });
  }
  function place(gh) { gh.m.position.set(-Math.sin(gh.a) * gh.d, gh.y + Math.sin(t * 2 + gh.bob) * .08, -Math.cos(gh.a) * gh.d); gh.m.lookAt(0, gh.m.position.y, 0); }

  return {
    reset() {
      if (!v) setup();
      v.off(); v.recenter();
      for (const gh of ghosts || []) drop(gh);
      ghosts = []; score = 0; candles = 3; t = 0; playT = 0; spawnT = 0; tickT = 0; ended = false; sparks.clear(); fx.clear(); g.release(); ready.reset();
      addGhost(true); spawnT = KN.spawnStart;
      ghosts[0].m.userData.mat.opacity = .78; ghosts[0].m.userData.eyeMat.opacity = 1;
      place(ghosts[0]);
    },
    resize(w, h) { W = w; H = h; grdOn = grdOff = null; },
    update(dt) {
      if (ended) return;
      v.live(); if (v.calibrating) return;   // finding or lining up the floor: the round waits
      fx.update(dt); sparks.update(dt);
      t += dt;   // candle flames flicker on the attract screen too
      if (!ready.update(dt)) { place(ghosts[0]); return; }
      playT += dt; spawnT -= dt; tickT -= dt;
      if (spawnT <= 0 && ghosts.length < 7) { spawnT = Math.max(KN.spawnMin, KN.spawnStart - playT / 40); addGhost(); }
      for (let i = ghosts.length - 1; i >= 0; i--) {
        const gh = ghosts[i];
        place(gh);
        const [sx, sy, z] = v.toScreen(gh.m.position.x, gh.m.position.y, gh.m.position.z);
        const inLight = z < 1 && Math.hypot(sx - W / 2, sy - H / 2) < R();
        if (inLight) { if (!gh.lit && playT > 2) gh.drift = Math.abs(gh.drift) * (sx < W / 2 ? 1 : -1);
          gh.lit += dt; gh.a += gh.drift * dt; if (tickT <= 0) { tickT = .15; haptic('tick'); } }   // lit ghosts slide out of the beam: track them
        else { gh.lit = Math.max(0, gh.lit - dt * .5); gh.d -= gh.speed * dt; }
        const show = inLight ? .58 + Math.min(.36, gh.lit) : .2;
        const u = gh.m.userData;
        u.arms[0].rotation.z = -(u.arms[1].rotation.z = inLight ? .88 : .24 * Math.sin(t * 4 + gh.bob));
        u.mouth.scale.y = inLight ? 1.4 : .55;
        gh.m.userData.mat.opacity = show; gh.m.userData.eyeMat.opacity = show;
        gh.m.position.x += inLight ? Math.sin(t * 60) * .02 * gh.lit : 0;
        if (gh.lit >= KN.litNeed) {
          score++; api.score(score); notes('E6 G6', { len: .05, vol: .04 }); haptic('success');
          const p = gh.m.position;
          for (let j = 0; j < 24; j++) sparks.emit({ x: p.x, y: p.y, z: p.z, vx: rnd(-1.5, 1.5), vy: rnd(-.5, 2), vz: rnd(-1.5, 1.5), life: 1, size: .04, col: [2, 2.4, 3], drag: 1.5, grav: -.5 });
          fx.pop(sx, sy - 20, '+1', { size: 20, color: '#cfe8ff' });
          drop(gh); ghosts.splice(i, 1);
        } else if (gh.d < .7) {
          candles--; sfx(220, .5, 'sine', .06, -120); haptic('error'); fx.flash('#203060', .5).shake(5);
          drop(gh); ghosts.splice(i, 1);
          if (candles <= 0) { ended = true; v.off(); sounds.lose(); return api.over(); }
        }
      }
    },
    draw(c) {
      if (!v) return;
      v.look();
      v.draw(c, W, H);
      // darkness everywhere but the torch circle
      const r = R();
      if (!grdOn) { grdOn = c.createRadialGradient(W / 2, H / 2, r * .7, W / 2, H / 2, r * 1.15); grdOn.addColorStop(0, '#00000000'); grdOn.addColorStop(1, '#000010d8'); grdOff = c.createRadialGradient(W / 2, H / 2, r * .7, W / 2, H / 2, r * 1.15); grdOff.addColorStop(0, '#00000000'); grdOff.addColorStop(1, '#000010a0'); }
      c.fillStyle = ready.playing ? grdOn : grdOff; c.fillRect(0, 0, W, H);
      c.strokeStyle = '#fff4c040'; c.lineWidth = 2; c.beginPath(); c.arc(W / 2, H / 2, r, 0, 7); c.stroke();
      ptrBuf.length = 0;
      for (let i = 0; i < ghosts.length; i++) {
        const gh = ghosts[i]; if (gh.d >= 2.2) continue;
        const item = ptrPool[ptrBuf.length] ||= { p: null, col: '#9fc4ff' };
        item.p = gh.m.position; ptrBuf.push(item);
      }
      v.pointers(c, W, H, ptrBuf);
      fx.begin(c); fx.end(c, W, H);
      // candles
      for (let i = 0; i < 3; i++) { const x = 18 + i * 18; c.fillStyle = i < candles ? '#f4ecd8' : '#ffffff30'; c.fillRect(x - 3, 18, 6, 14); if (i < candles) { c.fillStyle = '#ffb040'; c.beginPath(); c.ellipse(x, 13 + Math.sin(t * 9 + i) * .6, 2.5, 4, 0, 0, 7); c.fill(); } }
      c.textAlign = 'center';
      if (ready.waiting) { c.font = '500 12px Rubik, sans-serif'; c.fillStyle = '#cfe0ff'; c.fillText('Turn the phone (or drag) to catch ghosts in the light', W / 2, H * .78 + 22); }
      ready.draw(c, W, H, { y: H * .78, color: '#ffffff' });
      arNote(c, v, W, H);
    },
    // the AR kit gets touches first: its floor panels (Skip, Done, the Floor chip) use them
    down: (x, y, id) => { if (v && !v.input?.('down', x, y, id)) g.down(x, y, id); },
    move: (x, y, p, id) => { if (v && !v.input?.('move', x, y, id, p)) g.move(x, y, p, id); },
    up: (x, y, id) => { if (v && !v.input?.('up', x, y, id)) g.up(x, y, id); },
  };
}

/** @type {import('../gamescroll.js').GameDef} */
export default {
  id: 'ghost-torch',
  title: 'Ghost Torch',
  tag: 'AR · Spooky',
  retro: true, era: 'ar', pal: 'grape',
  w: 300, h: 460, maxW: 600, maxH: 680,
  goal: 20, music: 'spooky',
  hint: 'Turn the phone (or drag) to track drifting ghosts in your torch light until they pop, before one reaches you and blows out a candle.',
  make,
};

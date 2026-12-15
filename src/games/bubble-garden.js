// Bubble Garden: sleepy flower buds are dotted round your floor. Point the phone and blow on the mic (or
// hold the BLOW button) to send a stream of soap bubbles drifting out. A bubble that lands softly on a bud
// makes it bloom, and a new bud pops up somewhere else. The breeze changes, and the soap runs low.
import gs from '../gamescroll.js';
const { Ready } = gs.rounds;
const { sounds, sfx, notes } = gs.sound;
const { haptic, want, startMic, stopMic } = gs.device;
const { Juice } = gs.juice;
const { Gestures } = gs.controls;
const { Particles, pbr, THREE } = gs.hd;
const { ARView, arNote, FLOOR } = gs.ar;
const { rnd } = gs.util;

const PETAL = ['#ff6fa8', '#ffd23f', '#b388ff', '#ff8a4d', '#6fd3ff'];

function make(api) {
  let W = 300, H = 460;
  const ready = new Ready();   // the first touch starts the round and does nothing else
  want('motion');
  const fx = new Juice();
  const K = gs.tweak('Feel', {
    roundTime: [90, 30, 180, 1, 'seconds in a round'],
    puffEvery: [.12, .05, .3, 'seconds between bubbles while blowing'],
    soapDrain: [.16, .05, .4, 'how fast blowing uses up the soap'],
    catchR: [.2, .1, .4, 'how close (metres) a bubble must drift to a bud to bloom it'],
  });
  let v, bubbleGeo, bubbleMat, pool, buds, sparks, _f;
  let bubbles, score, time, t, soap, wind, windT, holding, mic, asked, denied, ended, puffT, micGen = 0;
  const BTN = () => ({ x: W - 136, y: H - 84, w: 124, h: 50 });
  const inBtn = (x, y) => { const b = BTN(); return x > b.x && x < b.x + b.w && y > b.y && y < b.y + b.h; };
  const g = new Gestures({ drag: (x, y, dx, dy) => { if (holding == null) v?.drag(-dx, -dy); } });

  const pointers = [];
  function setup() {
    v = new ARView({ light: 'real' }); _f = new THREE.Vector3();
    bubbleGeo = new THREE.SphereGeometry(.06, 16, 12);
    bubbleMat = pbr('#e8f6ff', { rough: .05, clear: 1, transparent: true, opacity: .4, depthWrite: false, iridescence: 1 });
    pool = []; for (let i = 0; i < 40; i++) { const m = new THREE.Mesh(bubbleGeo, bubbleMat); m.visible = false; v.scene.add(m); pool.push(m); }
    buds = [];
    const stemMat = pbr('#3c9a3c', { rough: .7 }), leafGeo = new THREE.SphereGeometry(.08, 10, 6), headGeo = new THREE.SphereGeometry(.07, 14, 10), petalGeo = new THREE.SphereGeometry(.06, 10, 6);
    const stemGeo = new THREE.CylinderGeometry(.012, .016, .3, 6);
    const clay = pbr('#ad5033', { rough: .8 }), lip = pbr('#f09660', { rough: .65 }), soil = pbr('#422b26', { rough: .98 });
    const potGeo = new THREE.CylinderGeometry(.102, .068, .125, 14);
    const rimGeo = new THREE.CylinderGeometry(.113, .111, .027, 14);
    const dirtGeo = new THREE.CircleGeometry(.094, 14);
    for (let i = 0; i < 4; i++) {
      const grp = new THREE.Group();
      const pot = new THREE.Mesh(potGeo, clay), rim = new THREE.Mesh(rimGeo, lip), dirt = new THREE.Mesh(dirtGeo, soil);
      pot.position.y = .063; rim.position.y = .12; dirt.position.y = .134; dirt.rotation.x = -Math.PI / 2;
      const stem = new THREE.Mesh(stemGeo, stemMat); stem.position.y = .15;
      const leaf = new THREE.Mesh(leafGeo, stemMat); leaf.scale.set(1, .25, .5); leaf.position.set(.063, .195, .01); leaf.rotation.z = .52;
      const left = leaf.clone(); left.position.set(-.063, .22, -.01); left.rotation.z = -.47;
      const head = new THREE.Mesh(headGeo, pbr(PETAL[i], { rough: .35, glow: .24 })); head.position.y = .32;
      const petals = new THREE.Group(); petals.position.y = .32;
      const pm = pbr(PETAL[i % PETAL.length], { rough: .45, sheen: 1 });
      for (let k = 0; k < 6; k++) { const p = new THREE.Mesh(petalGeo, pm); const a = k / 6 * Math.PI * 2; p.position.set(Math.cos(a) * .09, 0, Math.sin(a) * .09); p.scale.set(1.24, .45, .8); p.rotation.set(0, -a, .42, "YXZ"); petals.add(p); }
      petals.scale.setScalar(.62);
      grp.add(pot, rim, dirt, stem, leaf, left, head, petals); grp.traverse(o => { o.castShadow = true; });
      v.scene.add(grp); buds.push({ grp, head, petals, pointer: { p: grp.position, col: PETAL[i] }, bloom: 0, a: 0, d: 0 });
    }
    sparks = new Particles(v, { max: 300, additive: true });
  }
  function placeBud(b, slot) {
    const spread = v.sensor ? Math.PI : .5;
    b.a = slot != null && !v.sensor ? (1.5 - slot) * .15 : rnd(-spread, spread); b.d = v.sensor ? rnd(1.6, 3.2) : rnd(2.2, 3.4); b.bloom = 0; b.petals.scale.setScalar(.62); b.head.material.color.set(PETAL[buds.indexOf(b)]);
    b.grp.position.set(-Math.sin(b.a) * b.d, FLOOR, -Math.cos(b.a) * b.d); b.grp.scale.setScalar(.01); b.grow = 0;
  }
  function puff(power) {
    const m = pool.find(p => !p.visible); if (!m) return;
    const f = v.forward(_f), e = v.eyePos;
    const sp = .9 + power * 1.4;
    m.visible = true; m.position.set(e.x + f.x * .25, e.y + f.y * .25 - .05, e.z + f.z * .25);
    const s = rnd(.7, 1.5); m.scale.setScalar(s);
    bubbles.push({ m, vx: f.x * sp + rnd(-.12, .12), vy: f.y * sp + rnd(.05, .25), vz: f.z * sp + rnd(-.12, .12), s, wob: Math.random() * 6 });
  }
  function popAt(b, good) {
    const p = b.m.position;
    for (let i = 0; i < (good ? 30 : 8); i++) sparks.emit({ x: p.x, y: p.y, z: p.z, vx: rnd(-.6, .6), vy: rnd(0, .8), vz: rnd(-.6, .6), life: .5, size: .025, col: good ? [3, 2.6, 1.4] : [1.2, 1.5, 1.8], drag: 2, grav: 1 });
    b.m.visible = false; bubbles.splice(bubbles.indexOf(b), 1);
  }

  return {
    reset() {
      if (!v) setup();
      v.off(); v.recenter(); stopMic(); mic = null; asked = denied = false; micGen++;
      for (const b of bubbles || []) b.m.visible = false;
      bubbles = []; score = 0; time = K.roundTime; t = 0; soap = 1; wind = 0; windT = 4; holding = null; ready.reset(); ended = false; puffT = 0;
      if (!v.sensor) v.pitch = -.38;
      buds.forEach(placeBud);
      sparks.clear(); fx.clear(); g.release();
    },
    resize(w, h) { W = w; H = h; },
    update(dt) {
      if (ended) return;
      v.live(); v.look(dt); if (v.calibrating) return;   // finding or lining up the floor: the round waits
      fx.update(dt); sparks.update(dt); t += dt;
      for (const b of buds) { b.grow = Math.min(1, (b.grow || 0) + dt * 2); b.grp.scale.setScalar(b.grow); b.head.position.x = b.petals.position.x = Math.sin(t * 2 + b.a * 10) * .009; if (b.bloom > 0) { b.bloom += dt; b.petals.scale.setScalar(.62 + Math.min(.53, b.bloom)); if (b.bloom > 1.4) placeBud(b); } }
      if (!ready.playing || ended) return;
      time -= dt;
      windT -= dt; if (windT <= 0) { windT = rnd(4, 8); wind = rnd(-.25, .25); }
      // blowing: the mic (how hard), or the button
      const mb = mic ? mic.blow() : 0, blow = holding != null ? .7 : mb > .25 ? mb : 0;
      if (blow > 0 && soap > 0) { puffT -= dt; soap = Math.max(0, soap - dt * K.soapDrain); if (puffT <= 0) { puffT = K.puffEvery; puff(blow); if (Math.random() < .4) sfx(1400 + Math.random() * 600, .03, 'sine', .015); } }
      else soap = Math.min(1, soap + dt * .12);
      const f = v.forward(_f), side = { x: -f.z, z: f.x };
      // the breeze made visible: faint streaks drifting the way your bubbles will
      if (wind && Math.random() < dt * 5) { const e = v.eyePos; sparks.emit({ x: e.x + f.x * 1.4 + rnd(-.5, .5), y: e.y + rnd(-.3, .3), z: e.z + f.z * 1.4 + rnd(-.5, .5), vx: wind * side.x * 3, vy: 0, vz: wind * side.z * 3, life: .9, size: .02, col: [.9, 1.1, 1.3], drag: .5, grav: 0 }); }
      for (let bi = bubbles.length - 1; bi >= 0; bi--) { const b = bubbles[bi];
        b.vy -= .32 * dt; b.vx += (wind * side.x) * dt; b.vz += (wind * side.z) * dt;
        const dr = Math.exp(-.4 * dt); b.vx *= dr; b.vz *= dr; b.vy = Math.max(-.45, b.vy * dr);
        const p = b.m.position; p.x += b.vx * dt + Math.sin(t * 3 + b.wob) * .12 * dt; p.y += b.vy * dt; p.z += b.vz * dt;
        // a bud catches it
        const bud = buds.find(k => !k.bloom && Math.hypot(k.grp.position.x - p.x, k.grp.position.z - p.z) < K.catchR && p.y < FLOOR + .42 && p.y > FLOOR + .2);
        if (bud) {
          bud.bloom = .01; bud.head.material.color.set('#ffe680'); score++; api.score(score); time = Math.min(K.roundTime, time + 2);
          notes(['C6', 'E6', 'G6', 'A6'][score % 4], { len: .08, vol: .04 }); haptic('success');
          const [sx, sy] = v.toScreen(p.x, p.y + .3, p.z); fx.pop(sx, sy, '+1', { size: 20, color: '#ffe680' });
          popAt(b, true); continue;
        }
        if (p.y < FLOOR + .03 || Math.hypot(p.x, p.z) > 8) { if (Math.random() < .5) sfx(2200, .02, 'sine', .01); popAt(b, false); }
      }
      if (time <= 0 && !ended) { ended = true; v.off(); stopMic(); micGen++; if (score >= 15) sounds.win?.(); else sounds.lose?.(); api.over(); }
    },
    pause() { stopMic(); mic = null; asked = denied; micGen++; },
    draw(c) {
      v.draw(c, W, H);
      pointers.length = 0;
      for (const b of buds) if (!b.bloom) pointers.push(b.pointer);
      v.pointers(c, W, H, pointers);
      fx.begin(c); fx.end(c, W, H);
      c.fillStyle = '#0d2945cc'; c.beginPath(); c.roundRect(6, 7, 128, 44, 11); c.fill();
      // soap and time
      c.fillStyle = '#00000060'; c.fillRect(14, 36, 78, 8); c.fillStyle = soap < .2 ? '#ff8080' : '#9fe0ff'; c.fillRect(14, 36, 78 * soap, 8);
      c.textAlign = 'left'; c.font = '700 16px Rubik, sans-serif'; c.fillStyle = '#fff'; c.fillText(Math.ceil(Math.max(0, time)) + 's', 14, 28);
      c.font = '600 10px Rubik, sans-serif'; c.fillText('SOAP', 98, 44);
      if (ready.playing) { const ar = wind > .03 ? '→' : wind < -.03 ? '←' : '·', n = Math.max(1, Math.round(Math.abs(wind) / .25 * 3)); c.textAlign = 'center'; c.font = '700 13px Rubik, sans-serif'; c.fillStyle = '#ffffffd0'; c.fillText('BREEZE ' + ar.repeat(n), W / 2, 70); c.textAlign = 'left'; }
      // the blow button
      const b = BTN(); c.fillStyle = holding != null ? '#9fe0ffd0' : '#ffffffb0'; c.beginPath(); c.roundRect(b.x, b.y, b.w, b.h, 25); c.fill();
      c.fillStyle = '#163050'; c.textAlign = 'center'; c.font = '800 15px Rubik, sans-serif'; c.fillText(asked ? 'HOLD TO BLOW' : 'TAP FOR MIC', b.x + b.w / 2, b.y + 30);
      if (!ready.playing || t < 3) {
        c.fillStyle = '#0d2945d9'; c.beginPath(); c.roundRect(10, b.y - 51, W - 20, 26, 13); c.fill();
        c.fillStyle = '#fff'; c.font = '600 12px Rubik, sans-serif'; c.fillText(mic ? 'Blow on the mic or hold the button' : 'Point at a bud and blow bubbles onto it', W / 2, b.y - 34, W - 36);
      }
      arNote(c, v, W, H);
    },
    down(x, y, id) {
      if (!v || v.input?.('down', x, y, id)) return;   // the AR kit's floor panels get touches first
      if (inBtn(x, y)) {
        const first = ready.go();
        // A pause closes the mic. Reconnect only on an explicit tap, and leave a refusal alone.
        if (!asked) {
          asked = true;
          const gen = micGen;
          startMic().catch(() => null).then(m => {
            if (gen === micGen) { mic = m; denied = !m; }
          });
        }
        if (!first) holding = id;
        return;
      }
      g.down(x, y, id);
    },
    move: (x, y, p, id) => { if (!v || v.input?.('move', x, y, id, p)) return; if (id !== holding) g.move(x, y, p, id); },
    up: (x, y, id) => { if (!v || v.input?.('up', x, y, id)) return; if (id === holding) { holding = null; return; } g.up(x, y, id); },
    key(k, d) { if (k !== ' ') return; if (d) { if (ready.go()) return; holding = 'key'; } else if (holding === 'key') holding = null; },
  };
}

/** @type {import('../gamescroll.js').GameDef} */
export default {
  id: 'bubble-garden',
  title: 'Bubble Garden',
  tag: 'AR · Gentle',
  retro: true, era: 'ar', pal: 'grape',
  w: 300, h: 460, maxW: 600, maxH: 680,
  goal: 15,
  hint: 'Point at a floor bud and blow on the mic (or hold the button) to drift bubbles onto it, leading them against the breeze — drag to look if you have no camera.',
  make,
};

// Echo Drums: five drums stand in a ring around you, one in every direction. They play a little rhythm,
// lighting up as they sound; turn to each one and tap it to play the rhythm back in the same order. Each
// round adds a beat. Get one wrong and you lose a drumstick, and the rhythm plays again. Three sticks.
import gs from '../gamescroll.js';
const { Ready } = gs.rounds;
const { sounds, sfx } = gs.sound;
const { haptic, want } = gs.device;
const { Juice } = gs.juice;
const { Gestures } = gs.controls;
const { Particles, pbr, THREE } = gs.hd;
const { ARView, arNote, FLOOR } = gs.ar;

const DRUMS = [
  { col: '#ff4d6d', f: 196, name: 'RED' }, { col: '#ffd23f', f: 247, name: 'YELLOW' }, { col: '#3ddc97', f: 294, name: 'GREEN' },
  { col: '#4fc3ff', f: 349, name: 'BLUE' }, { col: '#b388ff', f: 392, name: 'PURPLE' },
];

function make(api) {
  let W = 300, H = 460;
  const K = gs.tweak('Feel', {
    beatStart: [.7, .3, 1.2, .05, 'seconds between shown beats in round 1'],
    beatMin: [.35, .15, .8, .05, 'fastest gap between shown beats'],
    beatRamp: [.025, 0, .1, .005, 'seconds shaved off the beat gap each round'],
    sticks: [3, 1, 9, 1, 'wrong taps allowed before the round ends'],
  });
  const ready = new Ready();   // the first touch starts the round and does nothing else
  want('motion');
  const fx = new Juice();
  let v, drums, sparks, wide, pointers;
  let seq, step, mode, wait, sticks, score, t, ended, round, msg, ml;
  const g = new Gestures({ tap: (x, y) => tapAt(x, y), drag: (x, y, dx, dy) => v?.drag(-dx, -dy) });

  function setup() {
    v = new ARView({ light: 'real' });
    const shellGeo = new THREE.CylinderGeometry(.22, .2, .5, 24);
    const hoopGeo = new THREE.TorusGeometry(.22, .017, 6, 24);
    const skinGeo = new THREE.CylinderGeometry(.21, .21, .02, 24);
    const legGeo = new THREE.CylinderGeometry(.027, .039, .5, 12);
    const footGeo = new THREE.CylinderGeometry(.06, .18, .06, 16);
    const steel = pbr('#acbdcf', { rough: .24, metal: .9 }), graphite = pbr('#253140', { metal: .6, rough: .4 });
    const lugGeo = new THREE.CylinderGeometry(.009, .009, .43, 6);
    const pose = new THREE.Object3D();
    drums = DRUMS.map((d, i) => {
      const grp = new THREE.Group();
      const body = new THREE.Mesh(shellGeo, pbr(d.col, { rough: .35, clear: 1 }));
      body.position.y = .25;
      const rim = new THREE.Mesh(hoopGeo, steel); rim.rotation.x = Math.PI / 2; rim.position.y = .5;
      const skinMat = pbr('#f4ecd8', { rough: .7, glow: 0, glowCol: d.col });
      const skin = new THREE.Mesh(skinGeo, skinMat); skin.position.y = .5;
      const legs = new THREE.Mesh(legGeo, graphite); legs.position.y = -.25;
      const base = rim.clone(); base.position.y = .035; base.scale.setScalar(.94);
      const foot = new THREE.Mesh(footGeo, legs.material);
      foot.position.y = -.47;
      // Eight tension rods follow the taper, in a single draw for each drum.
      const rods = new THREE.InstancedMesh(lugGeo, steel, 8);
      for (let k = 0; k < 8; k++) {
        const a = (k + .5) * Math.PI / 4;
        pose.position.set(Math.sin(a) * .215, .267, Math.cos(a) * .215);
        pose.rotation.set(.04, a, 0, 'YXZ'); pose.updateMatrix(); rods.setMatrixAt(k, pose.matrix);
      }
      grp.add(body, rim, skin, legs, base, foot, rods); grp.traverse(o => { o.castShadow = true; });
      v.scene.add(grp);
      const cc = new THREE.Color(d.col);
      return { ...d, grp, skin, skinMat, flash: 0, i, rgb: [cc.r * 2, cc.g * 2, cc.b * 2] };
    });
    pointers = drums.map(d => {
      const ptr = { p: d.grp.position, col: d.col };
      d.pointer = [ptr]; return ptr;
    });
    // A round stage carpet belongs to the simulated room only.
    const rug = new THREE.Mesh(new THREE.CircleGeometry(2, 48), pbr('#271c3b', { rough: .98 }));
    rug.rotation.x = -Math.PI / 2; rug.position.set(0, FLOOR + .005, -3.8);
    rug.scale.y = .58; rug.receiveShadow = true; v.room.add(rug);
    const fringe = new THREE.Mesh(new THREE.RingGeometry(1.87, 1.92, 48), pbr('#d99565', { rough: .86 }));
    fringe.position.z = .002; rug.add(fringe);
    sparks = new Particles(v, { max: 300, additive: true });
  }
  function layout() {
    // all the way round you with a gyro; a gentle fan in front without one
    wide = !!v.sensor; const spread = wide ? Math.PI * 2 / 5 : .135;
    drums.forEach((d, i) => { const a = (2 - i) * spread, r = wide ? 2.2 : 3.85; d.a = a; d.grp.position.set(-Math.sin(a) * r, FLOOR + .5, -Math.cos(a) * r); d.grp.lookAt(0, FLOOR + .5, 0); });
  }
  function hit(d, mine) {
    d.flash = .35; sfx(d.f, .35, 'triangle', .07, -d.f * .3); sfx(d.f * 2, .08, 'sine', .03);
    if (mine) haptic('medium');
    const p = d.grp.position;
    for (let i = 0; i < 14; i++) sparks.emit({ x: p.x, y: p.y + .55, z: p.z, vx: (Math.random() - .5) * 1.2, vy: Math.random() * 1.6, vz: (Math.random() - .5) * 1.2, life: .5, size: .03, col: d.rgb, drag: 2, grav: 3 });
  }
  function nextRound() { round++; seq.push(Math.random() * 5 | 0); play(.9); }
  function play(delay) { mode = 'show'; step = 0; wait = delay; msg = 'LISTEN'; ml = 99; }

  function tapAt(x, y) {
    if (!v || ended) return;
    if (ready.go()) { nextRound(); return; }
    if (mode !== 'you') return;
    let best = null, bd = 60;
    for (const d of drums) { const p = d.grp.position, [sx, sy, z] = v.toScreen(p.x, p.y + .25, p.z); const dist = Math.hypot(sx - x, sy - y); if (z < 1 && dist < bd) { bd = dist; best = d; } }
    if (best) playDrum(best);
  }
  function playDrum(best) {
    hit(best, true);
    if (best.i === seq[step]) {
      step++;
      // score only finished sequences: a wrong tap replays the sequence, and its prefix must not pay out twice
      if (step === seq.length) { score += seq.length; api.score(score); mode = 'wait'; wait = .9; msg = 'NICE!'; ml = .8; fx.pop(W / 2, H * .3, `${seq.length} BEATS`, { size: 22, color: '#ffe680' }); sounds.coin(1.2); }
    } else {
      sticks--; haptic('error'); fx.flash('#ff4060', .3).shake(4); sfx(110, .4, 'sawtooth', .05);
      if (sticks <= 0) { ended = true; v.off(); sounds.lose(); msg = 'OUT OF STICKS'; ml = 2; api.over(); return; }
      play(1.4); msg = 'TRY AGAIN'; ml = 1.2;
    }
  }

  return {
    reset() {
      if (!v) setup();
      v.off(); v.recenter(); if (!v.sensor) v.pitch = -.16; layout();
      seq = []; step = 0; mode = 'idle'; wait = 0; sticks = K.sticks; score = 0; t = 0; ready.reset(); ended = false; round = 0; msg = ''; ml = 0;
      sparks.clear(); fx.clear(); g.release();
    },
    resize(w, h) { W = w; H = h; },
    update(dt) {
      if (!ended) v.live(); v.look(dt); if (v.calibrating) return;   // finding or lining up the floor: the round waits (live() would restart the camera off() just stopped)
      fx.update(dt); sparks.update(dt); t += dt; if (ml > 0 && ml < 90) ml -= dt;
      if (!!v.sensor !== wide) layout();   // the gyro woke up: spread the drums all round
      for (const d of drums) { d.flash = Math.max(0, d.flash - dt); d.skinMat.emissiveIntensity = d.flash * 8; d.skin.scale.y = 1 - d.flash * 1.5; }
      if (!ready.playing || ended) return;
      if (mode === 'show') {
        wait -= dt;
        if (wait <= 0) {
          if (step < seq.length) { hit(drums[seq[step]], false); step++; wait = Math.max(K.beatMin, K.beatStart - round * K.beatRamp); }
          else { mode = 'you'; step = 0; msg = 'YOUR TURN'; ml = 1.2; }
        }
      } else if (mode === 'wait') { wait -= dt; if (wait <= 0) nextRound(); }
    },
    draw(c) {
      v.draw(c, W, H);
      // while the rhythm plays, point at the drum that is sounding; otherwise point at every drum so off-screen ones stay findable
      const showing = mode === 'show' && drums.find(d => d.flash > .2);
      v.pointers(c, W, H, showing ? showing.pointer : pointers);
      c.save(); c.textAlign = 'center'; c.textBaseline = 'middle'; c.font = '800 13px Rubik, sans-serif';
      for (const d of drums) {
        const p = d.grp.position, [x, y, z] = v.toScreen(p.x, p.y + .25, p.z);
        if (z >= 1) continue;
        const pulse = d.flash / .35;
        c.beginPath(); c.arc(x, y, 11 + pulse * 4, 0, Math.PI * 2);
        c.fillStyle = pulse > .3 ? '#fff' : '#12172f'; c.fill();
        c.strokeStyle = d.col; c.lineWidth = 2; c.stroke();
        c.fillStyle = pulse > .3 ? '#12172f' : '#fff'; c.fillText(String(d.i + 1), x, y);
      }
      c.restore();
      fx.begin(c); fx.end(c, W, H);
      if (!ready.playing || mode === 'you' || ml > 0) {
        c.fillStyle = '#10162de6'; c.beginPath(); c.roundRect(14, H * .78 - 23, W - 28, 62, 18); c.fill();
      }
      for (let i = 0; i < K.sticks; i++) { c.save(); c.translate(18 + i * 14, 24); c.rotate(-.5); c.fillStyle = i < sticks ? '#e0b070' : '#ffffff30'; c.fillRect(-2, -10, 4, 20); c.beginPath(); c.arc(0, -10, 3.5, 0, 7); c.fill(); c.restore(); }
      c.textAlign = 'center';
      if (ml > 0 && ready.playing) { c.fillStyle = '#fff'; c.font = '800 18px Rubik, sans-serif'; c.fillText(msg, W / 2, H * .8); if (mode === 'show') { c.font = '600 12px Rubik, sans-serif'; c.fillText(`${step} of ${seq.length}`, W / 2, H * .8 + 18); } }
      if (mode === 'you') { c.font = '600 12px Rubik, sans-serif'; c.fillStyle = '#fff'; c.fillText(`Beat ${step + 1} of ${seq.length}`, W / 2, H * .8 + 20); }
      if (!ready.playing) { c.fillStyle = '#fff'; c.font = '700 16px Rubik, sans-serif'; c.fillText('Tap to hear the sequence', W / 2, H * .78); c.font = '500 12px Rubik, sans-serif'; c.fillStyle = '#e0e0ff'; c.fillText('Turn or drag, then play it back', W / 2, H * .78 + 20); }
      arNote(c, v, W, H);
    },
    // the AR kit gets touches first: its floor panels (Skip, Done, the Floor chip) use them
    down: (x, y, id) => { if (!v?.input?.('down', x, y, id)) g.down(x, y, id); },
    move: (x, y, p, id) => { if (!v?.input?.('move', x, y, id, p)) g.move(x, y, p, id); },
    up: (x, y, id) => { if (!v?.input?.('up', x, y, id)) g.up(x, y, id); },
    key(k, d) {
      if (!d || !v || ended) return;
      if (ready.go()) { nextRound(); return; }
      const n = '12345'.indexOf(k);   // keys 1-5 play the drums left to right, so a desktop can play back
      if (n >= 0 && mode === 'you') playDrum(drums[n]);
    },
  };
}

/** @type {import('../gamescroll.js').GameDef} */
export default {
  id: 'echo-drums',
  title: 'Echo Drums',
  tag: 'AR · Memory',
  retro: true, era: 'ar', pal: 'grape',
  w: 300, h: 460, maxW: 600, maxH: 680,
  goal: 15,
  hint: 'Listen to the five drums around you, then turn (or drag) and tap them back in the same order as each round adds a beat.',
  make,
};

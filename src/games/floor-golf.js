import gs from '../gamescroll.js';
const { Timers } = gs.math;
const { sounds, tone, noise } = gs.sound;
const { haptic, want } = gs.device;
const { clamp, rnd } = gs.util;
const { Particles, pbr, rbox, surface, speckle, THREE } = gs.hd;
const { ARView, arNote, FLOOR } = gs.ar;
const { Group, Mesh, Vector3, Vector2, Raycaster, Plane, CylinderGeometry, SphereGeometry, CircleGeometry, PlaneGeometry, BoxGeometry, DoubleSide } = THREE;

// Floor Golf: a mini golf course rolls out across your real floor, one hole at a time. Put your
// finger on the ball and pull back, like a slingshot: the further you pull, the harder the putt.
// Walk round to read the line (or drag to look). Bumpers, doglegs and a sliding gate get in the way.
// Six holes; the fewer strokes, the more points, and a hole in one is worth a lot.
const BR = .021, CUP = .054, MAXS = 6;
// holes in metres: green rectangles [x0, z0, x1, z1] (the tee is near z = 0, the course runs away from you)
// slope: constant downhill acceleration [x, z] in m/s^2 — the break you read by walking round the green
const HOLES = [
  { par: 2, green: [[-.3, 0, .3, 2.2]], tee: [0, .2], cup: [0, 1.95], block: [], slope: [0, 0] },
  { par: 2, green: [[-.3, 0, .3, 2.3]], tee: [0, .2], cup: [.1, 2.05], block: [[-.3, .85, -.04, .95], [.04, 1.4, .3, 1.5]], slope: [.18, 0] },
  { par: 3, green: [[-.3, 0, .3, 1.6], [-.3, 1.0, 1.3, 1.6]], tee: [0, .2], cup: [1.1, 1.3], block: [[.25, 1.0, .45, 1.15]], slope: [-.15, .1] },
  { par: 2, green: [[-.35, 0, .35, 2.2]], tee: [0, .2], cup: [0, 1.95], block: [], mover: { r: [-.12, 1.1, .12, 1.2], amp: .23, sp: 1.6 }, slope: [.22, -.08] },
  { par: 3, green: [[-.3, 0, .3, 1.0], [-.3, .7, .9, 1.0], [.6, .7, .9, 2.0]], tee: [0, .2], cup: [.75, 1.8], block: [], slope: [-.2, .12] },
  { par: 3, green: [[-.5, 0, .5, 2.4]], tee: [0, .2], cup: [0, 2.15], block: [[-.25, 1.75, -.05, 1.85], [.05, 1.75, .25, 1.85], [-.5, 1.0, -.15, 1.1], [.15, 1.3, .5, 1.4]], mover: { r: [-.1, .6, .1, .7], amp: .35, sp: 2.2 }, slope: [.28, .15] },
];

let MT = null;
function looks() {
  if (MT) return MT;
  const felt = surface(128, ({ col, h, size: S }) => {
    col.fillStyle = '#0f693f'; col.fillRect(0, 0, S, S);
    // Alternating mower passes, with a darker cross-cut along the fringe.
    col.fillStyle = '#1c8650'; col.fillRect(0, 0, S, S / 2);
    col.fillStyle = '#033c253d'; col.fillRect(0, 0, 10, S); col.fillRect(S - 10, 0, 10, S);
    speckle(col, S, 1500, '#073e25', 1, .4); speckle(h, S, 1400, '#fff', 1, .4);
  }, { strength: 1.2 });
  const checks = surface(32, ({ col }) => {
    col.fillStyle = '#e51a36'; col.fillRect(0, 0, 32, 32);
    col.fillStyle = '#fff3d5'; col.fillRect(0, 0, 16, 16); col.fillRect(16, 16, 16, 16);
  });
  const dimple = surface(128, ({ col, h, size: S }) => { col.fillStyle = '#fafafa'; col.fillRect(0, 0, S, S); for (let y = 4; y < S; y += 9) for (let x = (y % 18 ? 4 : 8); x < S; x += 9) { h.fillStyle = '#404040'; h.beginPath(); h.arc(x, y, 3, 0, 7); h.fill(); } }, { strength: 2 });
  MT = { felt: pbr('#ffffff', { tex: felt.repeat(1, 4), rough: .95, sheen: .5 }), rail: pbr('#d19454', { rough: .3, clear: .8 }), block: pbr('#ff6a3a', { rough: .3, clear: 1 }), mover: pbr('#3a8aff', { rough: .3, clear: 1 }),
    ball: pbr('#ffffff', { tex: dimple, rough: .25, clear: 1 }), cup: pbr('#0a0a0a', { rough: .9 }), pole: pbr('#f0f0f0', { rough: .2, metal: .5 }), flag: pbr('#ffffff', { tex: checks.repeat(2, 1), rough: .5, side: DoubleSide }), aim: pbr('#ffffff', { glow: 1.5, transparent: true, opacity: .8 }) };
  return MT;
}

function make(api) {
  let W = 300, H = 460;
  const timers = new Timers(), later = (fn, ms) => timers.after(ms / 1000, fn);   // game-time delays: they pause with the game
  want('motion');
  let v, course, ball, mover, flag, sparkle, built;
  const K = gs.tweak('Feel', {
    friction: [1.25, .3, 3, 'rolling friction (speed lost per second)'],
    bounce: [.72, .1, .95, 'bounce kept off rails and blocks'],
    puttPower: [3.4, 1, 7, 'hardest putt speed'],
    slopeScale: [1, 0, 2.5, 'how strong the green break is'],
  });
  let state, hi, hole, base, yaw, bp, bv, strokes, total, score, t, msg, aim, tap, moverT, sunk, lastHit, cards, frameDt = 1 / 60, placing = false;
  const tmp = new Vector3(), ray = new Raycaster(), v2 = new Vector2(), plane = new Plane(new Vector3(0, 1, 0), 0);

  function setup() {
    v = new ARView(); course = new Group(); v.scene.add(course); course.visible = false;
    ball = new Mesh(new SphereGeometry(BR, 20, 14), looks().ball); ball.castShadow = true; course.add(ball);
    sparkle = new Particles(v, { max: 200, additive: true });
  }
  const inRect = (r, x, z, pad = 0) => x > r[0] - pad && x < r[2] + pad && z > r[1] - pad && z < r[3] + pad;
  const onGreen = (x, z) => hole.green.some(r => inRect(r, x, z, -BR));
  const blocked = (x, z) => hole.block.some(r => inRect(r, x, z, BR)) || (hole.mover && inRect(moverRect(), x, z, BR));
  const _mr = [0, 0, 0, 0];
  function moverRect() { const m = hole.mover, o = Math.sin(moverT * m.sp) * m.amp; _mr[0] = m.r[0] + o; _mr[1] = m.r[1]; _mr[2] = m.r[2] + o; _mr[3] = m.r[3]; return _mr; }
  const slopeH = (x, z) => hole?.slope ? -(hole.slope[0] * x + hole.slope[1] * z) * K.slopeScale / 9.8 : 0;   // felt height: falls downhill along the slope
  function buildHole() {
    const m = looks();
    for (const o of [...course.children]) if (o !== ball) { course.remove(o); o.traverse?.(q => q.geometry?.dispose?.()); }
    hole = HOLES[hi]; moverT = 0;
    // Raise the lowest edge to the floor instead of burying downhill holes in it.
    let low = 0;
    for (const [x0, z0, x1, z1] of hole.green) low = Math.min(low, slopeH(x0, z0), slopeH(x0, z1), slopeH(x1, z0), slopeH(x1, z1));
    course.position.y = base.y - low;
    const tilt = obj => {
      obj.rotation.set(hole.slope[1] * K.slopeScale / 9.8, 0, -hole.slope[0] * K.slopeScale / 9.8);
      obj.position.y += slopeH(obj.position.x, obj.position.z);
    };
    for (const r of hole.green) { const w = r[2] - r[0], d = r[3] - r[1], g = new Mesh(new BoxGeometry(w, .012, d), m.felt), cx = (r[0] + r[2]) / 2, cz = (r[1] + r[3]) / 2; g.position.set(cx, .006 + slopeH(cx, cz), cz); g.rotation.set(hole.slope[1] * K.slopeScale / 9.8, 0, -hole.slope[0] * K.slopeScale / 9.8); g.receiveShadow = true; course.add(g); }
    // rails: along every green edge, except where it opens into another green
    const step = .05;
    for (const r of hole.green) {
      for (const [ax, az, bx, bz, nx, nz] of [[r[0], r[1], r[2], r[1], 0, -1], [r[0], r[3], r[2], r[3], 0, 1], [r[0], r[1], r[0], r[3], -1, 0], [r[2], r[1], r[2], r[3], 1, 0]]) {
        const len = Math.hypot(bx - ax, bz - az), n = Math.max(1, Math.round(len / step)); let run = null;
        const flush = () => { if (!run) return; const [s, e] = run, sx = ax + (bx - ax) * s, sz = az + (bz - az) * s, ex = ax + (bx - ax) * e, ez = az + (bz - az) * e, L = Math.hypot(ex - sx, ez - sz) + .03; const rl = new Mesh(rbox(nx ? .03 : L, .045, nx ? L : .03, .008), m.rail); rl.position.set((sx + ex) / 2 + nx * .015, .022, (sz + ez) / 2 + nz * .015); tilt(rl); rl.castShadow = rl.receiveShadow = true; course.add(rl); run = null; };
        for (let i = 0; i < n; i++) { const k0 = i / n, k1 = (i + 1) / n, mx = ax + (bx - ax) * (k0 + k1) / 2 + nx * .03, mz = az + (bz - az) * (k0 + k1) / 2 + nz * .03; const open = hole.green.some(q => q !== r && inRect(q, mx, mz)); if (open) flush(); else run = run ? [run[0], k1] : [k0, k1]; }
        flush();
      }
    }
    for (const r of hole.block) { const b = new Mesh(rbox(r[2] - r[0], .05, r[3] - r[1], .01), m.block); b.position.set((r[0] + r[2]) / 2, .025, (r[1] + r[3]) / 2); tilt(b); b.castShadow = b.receiveShadow = true; course.add(b); }
    mover = null; if (hole.mover) { const r = hole.mover.r; mover = new Mesh(rbox(r[2] - r[0], .05, r[3] - r[1], .01), m.mover); mover.position.set(0, .025, (r[1] + r[3]) / 2); tilt(mover); mover.castShadow = true; course.add(mover); }
    const ch = slopeH(hole.cup[0], hole.cup[1]);
    const cup = new Mesh(new CircleGeometry(CUP, 24), m.cup); cup.position.set(hole.cup[0], .013, hole.cup[1]); tilt(cup); cup.rotateX(-Math.PI / 2); course.add(cup);
    const lip = new Mesh(new THREE.RingGeometry(CUP, CUP + .009, 24), m.pole);
    lip.position.copy(cup.position); lip.quaternion.copy(cup.quaternion); course.add(lip);
    const pole = new Mesh(new CylinderGeometry(.005, .005, .4, 6), m.pole); pole.position.set(hole.cup[0], .2 + ch, hole.cup[1]); pole.castShadow = true; course.add(pole);
    const cloth = new PlaneGeometry(.155, .1, 8, 1).translate(.0775, 0, 0);
    const points = cloth.attributes.position;
    for (let i = 0; i < points.count; i++) points.setZ(i, .011 * Math.sin(points.getX(i) * 50));
    cloth.computeVertexNormals();
    flag = new Mesh(cloth, m.flag); flag.position.set(hole.cup[0], .34 + ch, hole.cup[1]); flag.castShadow = true; course.add(flag);
    bp = new Vector3(hole.tee[0], 0, hole.tee[1]); bv = new Vector3(); strokes = 0; sunk = 0; ball.visible = true; lastHit = 0;
    v.warmed = false; v.shadowsDirty();
  }
  const _pPlace = new Vector3(), _hit = new Vector3(), _pull = new Vector3(), _cupW = new Vector3(), _aimA = new Vector3(), _aimB = new Vector3(), _aimEnd = new Vector3();
  let _lastSc = -1, _scStr = '0', _lastHi = -2, _lastSt = -1, _holeStr = 'FLOOR GOLF';
  function say(txt, col = '#fff', l = 1.3, sub) { msg = { txt, col, l, sub }; }
  let generation = 0;
  async function placeAt(x, y) {
    const round = generation;
    if (placing || state !== 'place') return; placing = true;
    let p = null;
    if (v.mode === 'world' && v.hit) {
      try { p = (await v.hit(x, y))?.p; }
      catch { if (round === generation) placing = false; return; }
      if (round !== generation) return;
    }
    yaw = v.heading(); const e = v.eyePos;
    if (!p) p = _pPlace.set(e.x - Math.sin(yaw) * .9, FLOOR, e.z - Math.cos(yaw) * .9);
    base = p.clone(); course.position.copy(base); course.rotation.y = yaw + Math.PI; course.visible = true;
    state = 'play'; buildHole(); say(`HOLE 1 · PAR ${hole.par}`, '#fff', 1.6, 'Pull back from the ball to putt'); haptic('success'); placing = false;
  }
  // screen point -> course-local point on the green's plane
  function local(x, y) {
    ray.setFromCamera(v2.set(x / W * 2 - 1, 1 - y / H * 2), v.cam); // Intersect the same sloped plane the player sees.
    plane.normal.set(hole.slope[0] * K.slopeScale / 9.8, 1, hole.slope[1] * K.slopeScale / 9.8).normalize().applyQuaternion(course.quaternion);
    plane.constant = -plane.normal.dot(course.position) - .012 * plane.normal.y;
    const p = ray.ray.intersectPlane(plane, _hit); return p ? course.worldToLocal(p) : null;
  }
  function putt() {
    const pull = _pull.copy(aim.from).sub(aim.to); pull.y = 0; const k = power(); if (k < .05 || pull.lengthSq() < 1e-6) return;
    bv.copy(pull.normalize().multiplyScalar(k * K.puttPower)); strokes++; total++;
    tone(500 + k * 350, { len: .05, wave: 'square', vol: .05 }); noise(.04, { vol: .05, from: 5000, to: 2500, filter: 'highpass' }); haptic('medium');
  }
  // putt strength comes from how far the finger is pulled on screen (the same feel near or far)
  const power = () => aim?.sx == null ? 0 : clamp(Math.hypot(aim.cx - aim.sx, aim.cy - aim.sy) / (Math.min(W, H) * .45), 0, 1);
  function holeDone(inCup) {
    const p = hole.par, s = strokes, ace = inCup && s === 1;
    const pts = inCup ? Math.max(0, (p + 3 - s)) * 40 + (ace ? 200 : 0) : 0; score += pts; api.score(score);
    const name = !inCup ? 'PICKED UP' : ace ? 'HOLE IN ONE!' : s <= p - 2 ? 'EAGLE!' : s === p - 1 ? 'BIRDIE!' : s === p ? 'PAR' : s === p + 1 ? 'BOGEY' : `+${s - p}`;
    say(name, ace ? '#ffd040' : inCup && s <= p ? '#8affdc' : '#fff', 2, `+${pts}`);
    cards.push(s);
    if (inCup) { haptic('success'); sounds.win(); const c = course.localToWorld(_cupW.set(hole.cup[0], .05, hole.cup[1])); for (let i = 0; i < 50; i++) sparkle.emit({ x: c.x, y: c.y, z: c.z, vx: rnd(-.6, .6), vy: rnd(.6, 1.6), vz: rnd(-.6, .6), life: rnd(.6, 1.2), size: .015, col: [rnd(1, 3), rnd(1, 3), rnd(.5, 2)], drag: 1, grav: 2 }); }
    sunk = 2.2;
  }
  function update(dt) { timers.update(dt); frameDt = dt > 0 ? dt : 1 / 60;
    if (!v) return; v.live(); if (v.calibrating) return;
    t += dt; moverT += dt; lastHit -= dt; if (msg) { msg.l -= dt; if (msg.l <= 0) msg = null; }
    if (state === 'place') { if (v.mode !== 'world' && (v.camState === 'denied' || t > 1)) placeAt(W / 2, H / 2); return; }
    if (sunk > 0) { sunk -= dt; if (sunk <= 0) { if (hi + 1 >= HOLES.length) { v.off(); return api.over(); } hi++; buildHole(); say(`HOLE ${hi + 1} · PAR ${hole.par}`, '#fff', 1.6); } sparkle.update(dt); return; }
    // ball physics in small steps: rolling friction, rails, blocks, the cup
    const n = 6, h = dt / n;
    for (let k = 0; k < n; k++) {
      const sp = bv.length(); if (sp < .001) { bv.set(0, 0, 0); break; }
      bv.x += hole.slope[0] * K.slopeScale * h; bv.z += hole.slope[1] * K.slopeScale * h;   // the break (a resting ball is held by the sp check above)
      const sp2 = bv.length() || 1;
      bv.multiplyScalar(Math.max(0, sp2 - K.friction * h) / sp2);
      const nx = bp.x + bv.x * h, nz = bp.z + bv.z * h;
      let hit = false;
      if (!onGreen(nx, bp.z) || blocked(nx, bp.z)) { bv.x *= -K.bounce; hit = true; } else bp.x = nx;
      if (!onGreen(bp.x, nz) || blocked(bp.x, nz)) { bv.z *= -K.bounce; hit = true; } else bp.z = nz;
      if (hit && lastHit <= 0 && sp > .2) { lastHit = .08; tone(900, { len: .03, wave: 'triangle', vol: Math.min(.06, sp * .02) }); haptic('tick'); }
      // the cup: slow enough and close enough drops in; too fast lips out
      const dc = Math.hypot(bp.x - hole.cup[0], bp.z - hole.cup[1]);
      if (dc < CUP - BR * .4) { if (sp < 1.4) { ball.visible = false; bv.set(0, 0, 0); tone(300, { len: .08, wave: 'sine', vol: .07 }); later(() => tone(200, { len: .1, wave: 'sine', vol: .06 }), 80); return holeDone(true); } bv.x += (bp.x - hole.cup[0]) * 6 * h; bv.z += (bp.z - hole.cup[1]) * 6 * h; }
      else if (dc < CUP) { const pull = (CUP - dc) * 8 * h; bv.x -= (bp.x - hole.cup[0]) / dc * pull; bv.z -= (bp.z - hole.cup[1]) / dc * pull; }
    }
    if (bv.lengthSq() === 0 && strokes >= MAXS) holeDone(false);
    sparkle.update(dt);
  }
  function draw(c) {
    if (!v) return;
    v.look(frameDt);
    if (state === 'place') course.visible = false;
    if (hole) { ball.position.set(bp.x, .012 + BR + slopeH(bp.x, bp.z), bp.z); const rs = frameDt * 36; ball.rotation.x += bv.z * rs; ball.rotation.z -= bv.x * rs; if (mover) { const r = moverRect(); mover.position.x = (r[0] + r[2]) / 2; mover.position.y = .025 + slopeH(mover.position.x, mover.position.z); } flag.rotation.y = Math.sin(t * 3) * .3; }
    v.draw(c, W, H);
    c.save(); c.textBaseline = 'middle';
    // aim line: from the ball, the way it will go, longer for a harder putt
    if (aim && aim.to) {
      const pull = _pull.copy(aim.from).sub(aim.to); pull.y = 0; const k = power();
      if (k > .05 && pull.lengthSq() > 1e-6) {
        const end = _aimEnd.copy(bp).addScaledVector(pull.normalize(), .15 + k * .7); const a = course.localToWorld(_aimA.set(bp.x, .03 + slopeH(bp.x, bp.z), bp.z)), b = course.localToWorld(_aimB.set(end.x, .03 + slopeH(end.x, end.z), end.z));
        const [ax, ay] = v.toScreen(a.x, a.y, a.z), [bx, by] = v.toScreen(b.x, b.y, b.z);
        c.setLineDash([6, 6]); c.strokeStyle = `hsl(${120 - k * 120}, 90%, 60%)`; c.lineWidth = 3; c.beginPath(); c.moveTo(ax, ay); c.lineTo(bx, by); c.stroke(); c.setLineDash([]);
        c.fillStyle = '#00000080'; c.beginPath(); c.roundRect(W / 2 - 60, H - 110, 120, 12, 6); c.fill(); c.fillStyle = `hsl(${120 - k * 120}, 90%, 55%)`; c.beginPath(); c.roundRect(W / 2 - 60, H - 110, Math.max(12, 120 * k), 12, 6); c.fill();
      }
    }
    const sa = api.scoreArea(), hy = Math.max(10, sa && sa.x < 165 ? Math.ceil(sa.bottom) + 4 : 10);
    if (score !== _lastSc) { _lastSc = score; _scStr = String(score); }
    const hKey = hole ? hi : -1;
    if (hKey !== _lastHi || strokes !== _lastSt) { _lastHi = hKey; _lastSt = strokes; _holeStr = hole ? `HOLE ${hi + 1}/${HOLES.length} · PAR ${hole.par} · STROKE ${strokes}` : 'FLOOR GOLF'; }
    c.fillStyle = '#04110ecc'; c.beginPath(); c.roundRect(10, hy, 150, 36, 10); c.fill();
    c.fillStyle = '#fff'; c.textAlign = 'left'; c.font = '800 16px Rubik, sans-serif'; c.fillText(_scStr, 20, hy + 14);
    c.font = '600 9px Rubik, sans-serif'; c.fillStyle = '#8affdc'; c.fillText(_holeStr, 20, hy + 28);
    c.textAlign = 'center';
    if (state === 'place') { c.fillStyle = '#04110ecc'; c.beginPath(); c.roundRect(W / 2 - 130, H - 120, 260, 44, 12); c.fill(); c.fillStyle = '#fff'; c.font = '700 13px Rubik, sans-serif'; c.fillText(v.mode === 'world' ? 'Tap the floor where you want the tee' : 'Laying out the course...', W / 2, H - 98); }
    if (msg) { c.globalAlpha = Math.min(1, msg.l * 2); c.lineWidth = 4; c.strokeStyle = '#000a'; c.font = '800 24px Rubik, sans-serif'; c.strokeText(msg.txt, W / 2, H * .22); c.fillStyle = msg.col; c.fillText(msg.txt, W / 2, H * .22); if (msg.sub) { c.font = '600 11px Rubik, sans-serif'; c.fillStyle = '#fff'; c.fillText(msg.sub, W / 2, H * .22 + 20); } c.globalAlpha = 1; }
    if (state === 'play' && hole && strokes === 0 && !aim && hi === 0 && bv.lengthSq() === 0) { const b = course.localToWorld(_aimA.set(bp.x, .03 + slopeH(bp.x, bp.z), bp.z)), [sx, sy] = v.toScreen(b.x, b.y, b.z); c.strokeStyle = '#ffffffc0'; c.lineWidth = 2; c.beginPath(); c.arc(sx, sy, 18 + Math.sin(t * 5) * 3, 0, 7); c.stroke(); c.fillStyle = '#fff'; c.font = '600 11px Rubik, sans-serif'; c.fillText('Touch the ball, pull back, let go', W / 2, H - 62); }
    c.restore();
    arNote(c, v, W, H);
  }
  const self = {
    reset() { generation++; timers.clear();
      if (!v) setup();
      v?.off(); v?.recenter();
      state = 'place'; hi = 0; hole = null; total = 0; score = 0; t = 0; msg = null; aim = null; tap = null; sunk = 0; placing = false; cards = []; bp = new Vector3(); bv = new Vector3(); base = new Vector3(0, FLOOR, -.9);
      if (v) { course.visible = false; sparkle.clear(); if (!v.sensor) v.pitch = -.75; }
    },
    resize(w, h) { W = w; H = h; },
    update, draw,
    fx(dt) { if (v) sparkle.update(dt); },
    down(x, y, id) {
      if (!v || v.input?.('down', x, y, id)) return; tap = { x0: x, y0: y, x, y, id, moved: 0 };
      if (state !== 'play' || !hole || sunk > 0 || bv.lengthSq() > 0) return;
      const b = course.localToWorld(_cupW.set(bp.x, .03 + slopeH(bp.x, bp.z), bp.z)), [sx, sy, sz] = v.toScreen(b.x, b.y, b.z);
      if (sz < 1 && Math.hypot(sx - x, sy - y) < 60) { const p = local(x, y); if (p) aim = { from: p.clone(), to: p.clone(), id, sx: x, sy: y, cx: x, cy: y }; }
    },
    move(x, y, pressed, id) {
      if (!v || v.input?.('move', x, y, id, pressed)) return; if (!tap || tap.id !== id || !pressed) return;
      const dx = x - tap.x, dy = y - tap.y; tap.moved = Math.max(tap.moved, Math.hypot(x - tap.x0, y - tap.y0)); tap.x = x; tap.y = y;
      if (aim && aim.id === id) { aim.cx = x; aim.cy = y; const p = local(x, y); if (p) aim.to.copy(p); } else if (!v.sensor && tap.moved > 8) v.drag(dx, dy);
    },
    up(x, y, id) {
      if (!v || v.input?.('up', x, y, id)) return; const tp = tap; tap = null;
      if (aim && aim.id === id) { putt(); aim = null; return; }
      if (state === 'place' && tp && tp.moved < 12) placeAt(x, y);
    },
    get dbg() { const b = hole && course.localToWorld(new Vector3(bp.x, .03 + slopeH(bp.x, bp.z), bp.z)); return { state, hole: hi, strokes, score, ball: b && v.toScreen(b.x, b.y, b.z), moving: bv.length() }; },
  };
  return self;
}

export default {
  id: 'floor-golf',
  title: 'Floor Golf',
  tag: 'AR · Sports',
  retro: true, era: 'ar', pal: 'grape',
  w: 300, h: 460, maxW: 600, maxH: 680,
  goal: 400, reward: 20,
  music: 'calm',
  hint: 'Mini golf on your real floor: touch the ball, pull back and let go to putt — walk round each green to read its slope (or drag to look).',
  traits: ['theme:sport'],
  make,
};

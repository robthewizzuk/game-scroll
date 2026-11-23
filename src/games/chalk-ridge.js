// Chalk Ridge: Next Gen 3D dusk hillside defense — draw strokes that turn into solid 3D physics objects
// to block, bounce, and steer rolling boulders, logs, barrels, and snowballs into the Quarry Pit.
import gs from '../gamescroll.js';

const { sounds } = gs.sound;
const { haptic } = gs.device;
const { clamp, rnd } = gs.util;
const { Timers } = gs.math;
const { Feel } = gs.effects;
const { Ready } = gs.rounds;
const { Ink } = gs.sketch;
const { World3D } = gs.physics3d;
const { shatter, Rubble } = gs.destruction;
const { Particles3D } = gs.fx3d;
const { Sky } = gs.sky;
const { generate, fits, material } = gs.models;
const { HDView, Particles, pbr, rbox, sun, surface, speckle, THREE } = gs.hd;

let W = 300, H = 420;

// Playfield geometry constants (world metres, z = 0 rolling lane)
const LANE_HALF_Z = 1.08;
const MAX_PIECES = 6;
const MAX_PIECE_HITS = 7;
const COTTAGE_POS = { x: 5.35, y: 1.35, z: 0 };
const PIT_BOUNDS = { xMin: 3.65, xMax: 6.85, yMin: 4.35, yMax: 7.2 };
const SPAWN_POS = { x: -6.35, y: 8.85, z: 0 };

// Slope profile (left to right, x -> y) for smooth 2.5D rolling hillside
const SLOPE_PTS = [
  [-8.0, 9.6],
  [-7.2, 8.45],
  [-5.7, 7.9],
  [-2.6, 5.45],
  [0.5, 3.35],
  [3.2, 1.35],
  [8.2, 1.35],
];

// Reusable math temporaries (zero per-frame allocations)
const _ndc = new THREE.Vector3();
const _rayDir = new THREE.Vector3();
const _box = new THREE.Box3();
const _sz = new THREE.Vector3();
const _ctr = new THREE.Vector3();
const _v1 = new THREE.Vector3();

// Persistent scene & pre-built shared assets (created once in setup())
let v, sky, light, fx, sparks, rubble;
let hillGroup, hillColliderMesh, pitGroup, cottageGroup, pitRingMat, beaconMat;
let matChalkStone, matChalkGold, matChalkTeal, matChalkWood, matSnow, matBarrelRed;
let templates = null;
const lamps = [
  { x: 4.55, y: 2.35, z: 0.9, col: '#ffaa48', i: 7.5, reach: 9, flick: 0.35 },
  { x: 5.15, y: 5.25, z: 0.65, col: '#3ef0d4', i: 7.0, reach: 8.5, flick: 0.15 },
  { x: -6.15, y: 8.75, z: 0.55, col: '#ff6e38', i: 5.5, reach: 7, flick: 0.55 },
];
const smokePos = { x: 5.85, y: 3.35, z: -0.25 };

function slopeYAt(x) {
  for (let i = 0; i < SLOPE_PTS.length - 1; i++) {
    const [x0, y0] = SLOPE_PTS[i];
    const [x1, y1] = SLOPE_PTS[i + 1];
    if (x <= x1 || i === SLOPE_PTS.length - 2) {
      const u = clamp((x - x0) / (x1 - x0), 0, 1);
      return y0 + (y1 - y0) * u;
    }
  }
  return 1.35;
}

function fitCamera() {
  if (!v) return;
  const aspect = Math.max(0.28, W / Math.max(1, H));
  const halfFov = (v.cam.fov * Math.PI) / 360;
  const tanV = Math.tan(halfFov);
  const tanH = tanV * aspect;
  // Frame x in [-7.4, +7.2] (width 14.6) and y in [0.4, 9.6] (height 9.2)
  const distH = 7.75 / Math.max(0.18, tanH);
  const distV = 5.05 / Math.max(0.18, tanV);
  const dist = clamp(Math.max(distH, distV), 14.0, 40);
  v.cam.position.set(-0.05, 4.8, dist);
  v.cam.lookAt(-0.05, 4.35, 0);
}

function makeHillGeometry() {
  const shape = new THREE.Shape();
  shape.moveTo(SLOPE_PTS[0][0], -12.0);
  for (let i = 0; i < SLOPE_PTS.length; i++) {
    shape.lineTo(SLOPE_PTS[i][0], SLOPE_PTS[i][1]);
  }
  shape.lineTo(SLOPE_PTS[SLOPE_PTS.length - 1][0], -12.0);
  shape.closePath();
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 3.4,
    bevelEnabled: true,
    bevelThickness: 0.1,
    bevelSize: 0.08,
    bevelSegments: 1,
    curveSegments: 1,
  });
  geo.translate(0, 0, -1.7);
  return geo;
}

function makeRidgeGeometry() {
  const pts = [
    [-16, -12], [-16, 7.5], [-11.5, 11.4], [-7.5, 8.8], [-3.4, 12.6],
    [0.8, 9.2], [4.8, 11.8], [9.2, 8.4], [14.0, 10.6], [16, 7.0], [16, -12],
  ];
  const s = new THREE.Shape();
  s.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) s.lineTo(pts[i][0], pts[i][1]);
  s.closePath();
  const g = new THREE.ExtrudeGeometry(s, { depth: 1.8, bevelEnabled: false, curveSegments: 1 });
  g.translate(0, 0, -6.8);
  return g;
}

function buildEnvironment() {
  // Shared pre-compiled materials so drawn pieces & hazards never compile shaders mid-play
  const chalkTex = surface(256, ({ col, h, size: S }) => {
    col.fillStyle = '#d4cfc2';
    col.fillRect(0, 0, S, S);
    speckle(col, S, 900, '#9c9689', 2.0, 0.35);
    speckle(col, S, 450, '#eeeae0', 1.4, 0.35);
    h.fillStyle = '#707070';
    h.fillRect(0, 0, S, S);
    speckle(h, S, 800, '#a0a0a0', 2.0, 0.45);
  });
  matChalkStone = pbr('#dcd6c8', { tex: chalkTex, rep: [2, 2], rough: 0.86, metal: 0.04 });
  matChalkGold = pbr('#f0be58', { tex: chalkTex, rep: [2, 2], rough: 0.42, metal: 0.48, glow: 0.25 });
  matChalkTeal = pbr('#4ae0c8', { tex: chalkTex, rep: [2, 2], rough: 0.48, metal: 0.22, glow: 0.22 });
  matChalkWood = pbr('#a87446', { tex: chalkTex, rep: [2, 2], rough: 0.78, metal: 0.06 });
  matSnow = material('snow', { colour: '#eef4ff' });
  matBarrelRed = pbr('#c83828', { rough: 0.55, metal: 0.25, glow: 0.2 });

  // Hidden 1-unit swatches placed inside the solid hill (within camera frustum) so all shaders compile during loading
  const swatchGeo = new THREE.BoxGeometry(0.1, 0.1, 0.1);
  for (const m of [matChalkStone, matChalkGold, matChalkTeal, matChalkWood, matSnow, matBarrelRed]) {
    const sw = new THREE.Mesh(swatchGeo, m);
    sw.position.set(0, 3.0, -0.5);
    sw.frustumCulled = false;
    sw.castShadow = true;
    sw.receiveShadow = true;
    v.scene.add(sw);
  }

  // Steep dusk hillside mesh + rocky backdrop cliff
  hillGroup = new THREE.Group();
  const hillTex = surface(256, ({ col, h, size: S }) => {
    col.fillStyle = '#272d3e';
    col.fillRect(0, 0, S, S);
    speckle(col, S, 1000, '#181c28', 2.2, 0.45);
    speckle(col, S, 400, '#3a4459', 1.8, 0.3);
    h.fillStyle = '#555555';
    h.fillRect(0, 0, S, S);
    speckle(h, S, 900, '#888888', 2.2, 0.45);
  });
  const hillMat = pbr('#ffffff', { tex: hillTex, rep: [0.22, 0.22], rough: 0.9, metal: 0.04 });
  hillColliderMesh = new THREE.Mesh(makeHillGeometry(), hillMat);
  hillColliderMesh.castShadow = true;
  hillColliderMesh.receiveShadow = true;
  hillGroup.add(hillColliderMesh);

  // Mossy turf strip along the rolling ridge top for clear dusk silhouette
  const turfMat = pbr('#3d5e48', { rough: 0.88, metal: 0.02 });
  for (let i = 1; i < SLOPE_PTS.length - 1; i++) {
    const [x0, y0] = SLOPE_PTS[i];
    const [x1, y1] = SLOPE_PTS[i + 1];
    const dx = x1 - x0, dy = y1 - y0;
    const len = Math.hypot(dx, dy);
    const turf = new THREE.Mesh(rbox(len + 0.12, 0.16, 3.3, 0.04), turfMat);
    turf.position.set((x0 + x1) * 0.5, (y0 + y1) * 0.5 - 0.02, 0);
    turf.rotation.z = Math.atan2(dy, dx);
    turf.receiveShadow = true;
    hillGroup.add(turf);
  }

  // Distant jagged mountain range silhouette
  const ridgeMat = pbr('#1a2036', { rough: 0.96 });
  const ridgeMesh = new THREE.Mesh(makeRidgeGeometry(), ridgeMat);
  hillGroup.add(ridgeMesh);
  v.scene.add(hillGroup);

  // Quarry Catch Pit (upper-right hopper above the cottage terrace)
  pitGroup = new THREE.Group();
  const timberMat = pbr('#66462e', { rough: 0.8, metal: 0.05 });
  const stoneWallMat = pbr('#4b5568', { rough: 0.85, metal: 0.1 });
  pitRingMat = pbr('#3ef0d4', { glow: 2.2, rough: 0.25 });
  beaconMat = pbr('#ffaa44', { glow: 2.4, rough: 0.2 });

  // Pit base floor (angled slightly into backstop)
  const pitFloor = new THREE.Mesh(rbox(3.15, 0.34, 2.7, 0.06), stoneWallMat);
  pitFloor.position.set(5.2, 4.45, 0);
  pitFloor.rotation.z = -0.06;
  pitFloor.castShadow = pitFloor.receiveShadow = true;
  pitGroup.add(pitFloor);

  // Pit back wall (right side) & low entry lip (left side) + back wall (-Z)
  const pitBack = new THREE.Mesh(rbox(0.4, 2.5, 2.7, 0.06), stoneWallMat);
  pitBack.position.set(6.65, 5.58, 0);
  pitBack.castShadow = pitBack.receiveShadow = true;
  pitGroup.add(pitBack);

  const pitLip = new THREE.Mesh(rbox(0.28, 0.56, 2.6, 0.05), timberMat);
  pitLip.position.set(3.7, 4.78, 0);
  pitLip.castShadow = pitLip.receiveShadow = true;
  pitGroup.add(pitLip);

  const pitRearWall = new THREE.Mesh(rbox(3.1, 2.1, 0.32, 0.05), stoneWallMat);
  pitRearWall.position.set(5.2, 5.35, -1.28);
  pitRearWall.receiveShadow = true;
  pitGroup.add(pitRearWall);

  // Support beams anchoring the quarry hopper into the rear cliff
  for (const sx of [4.0, 6.25]) {
    const beam = new THREE.Mesh(rbox(0.24, 2.2, 0.24, 0.04), timberMat);
    beam.position.set(sx, 3.75, -0.95);
    beam.rotation.x = 0.42;
    beam.castShadow = true;
    pitGroup.add(beam);
  }

  // Glowing Quarry Pit Rim & Signifier Bar
  const glowBar = new THREE.Mesh(rbox(2.7, 0.1, 0.14, 0.03), pitRingMat);
  glowBar.position.set(5.18, 4.66, 1.24);
  pitGroup.add(glowBar);

  const glowLip = new THREE.Mesh(rbox(0.12, 0.44, 2.45, 0.03), pitRingMat);
  glowLip.position.set(3.58, 4.8, 0);
  pitGroup.add(glowLip);

  // Spawn chute frame & ember brazier (top-left)
  const chuteBase = new THREE.Mesh(rbox(1.5, 0.22, 2.4, 0.04), timberMat);
  chuteBase.position.set(-6.45, 8.35, 0);
  chuteBase.rotation.z = -0.34;
  pitGroup.add(chuteBase);
  const brazier = new THREE.Mesh(rbox(0.48, 0.28, 0.48, 0.05), stoneWallMat);
  brazier.position.set(-6.15, 8.3, 0.9);
  pitGroup.add(brazier);
  const ember = new THREE.Mesh(new THREE.OctahedronGeometry(0.19, 0), beaconMat);
  ember.position.set(-6.15, 8.58, 0.9);
  pitGroup.add(ember);

  v.scene.add(pitGroup);

  // Prepare all game 3D assets via gs.models.generate.prepare() inside setup() (runs during loading)
  templates = generate.prepare([
    'a granite rock',
    'a wooden log',
    'a wooden barrel',
    'a wooden cottage',
    'a mossy rock',
    'a pine tree',
    'a paper lantern',
    'a stone boulder',
  ], { seed: 19 });

  // Place Cottage from generated template[3] on bottom-right terrace
  cottageGroup = templates[3].clone();
  _box.setFromObject(cottageGroup);
  _box.getSize(_sz);
  const cotScale = 2.2 / Math.max(0.1, _sz.y);
  cottageGroup.scale.setScalar(cotScale);
  cottageGroup.updateMatrixWorld(true);
  _box.setFromObject(cottageGroup);
  cottageGroup.position.set(COTTAGE_POS.x, COTTAGE_POS.y - _box.min.y, COTTAGE_POS.z);
  cottageGroup.rotation.y = -0.28;
  cottageGroup.traverse((o) => {
    if (o.isMesh) {
      o.castShadow = true;
      o.receiveShadow = true;
      o.userData.noBatch = true;
    }
  });
  // Warm cottage window & porch glow
  const porchGlow = new THREE.Mesh(new THREE.SphereGeometry(0.18, 10, 8), beaconMat);
  porchGlow.position.set(-0.95, 0.95, 0.85);
  porchGlow.userData.noBatch = true;
  cottageGroup.add(porchGlow);
  v.scene.add(cottageGroup);

  // Hidden miniature log sample inside the solid hill so bark/wood shaders compile during loading
  const logSwatch = templates[1].clone();
  logSwatch.scale.setScalar(0.05);
  logSwatch.position.set(0, 3.0, -0.5);
  logSwatch.traverse((o) => {
    if (o.isMesh) { o.frustumCulled = false; o.castShadow = true; o.receiveShadow = true; }
  });
  v.scene.add(logSwatch);

  // Set-dressing pines (3 trees keeps draw calls & triangles well under low-phone 150k budget), rocks & lanterns
  const treeTpl = templates[5];
  const treeSpots = [
    [-4.8, 7.4, -2.5, 2.4],
    [-1.1, 4.3, -2.7, 2.6],
    [6.6, 1.35, -2.3, 2.4],
  ];
  for (const [tx, ty, tz, th] of treeSpots) {
    const tr = treeTpl.clone();
    _box.setFromObject(tr);
    _box.getSize(_sz);
    const sc = th / Math.max(0.1, _sz.y);
    tr.scale.setScalar(sc);
    tr.updateMatrixWorld(true);
    _box.setFromObject(tr);
    tr.position.set(tx, ty - _box.min.y - 0.15, tz);
    tr.rotation.y = tx * 0.7;
    tr.traverse((o) => { if (o.isMesh) o.castShadow = false; });
    v.scene.add(tr);
  }

  const rockTpl = templates[4];
  for (const [rx, ry, rz, rs] of [[-4.2, 6.65, -1.5, 0.9], [-1.5, 4.5, -1.55, 1.1], [2.4, 1.85, -1.5, 0.85]]) {
    const rk = rockTpl.clone();
    rk.scale.setScalar(rs);
    rk.position.set(rx, ry, rz);
    rk.rotation.set(0.1, rx, 0.15);
    v.scene.add(rk);
  }

  const lanternTpl = templates[6];
  for (const [lx, ly, lz] of [[4.55, 2.45, 0.9], [3.85, 5.25, 1.15]]) {
    const ln = lanternTpl.clone();
    ln.scale.setScalar(0.65);
    ln.position.set(lx, ly, lz);
    v.scene.add(ln);
  }
}

function setup() {
  v = new HDView({ bg: '#161b33', fog: 0.014, env: 0.55, sky: '#ff8e58', ground: '#24223a', amb: 0.38, fov: 42 });
  v.lampLights(14);
  light = sun('#ff9d56', 3.4, 24, [-0.65, 0.55, 0.52]);
  light.softShadows(2.2);
  v.scene.add(light, light.target);
  v.onTier((T) => light.setTier(T));

  sky = new Sky(v, { time: 18.6, speed: 0, clouds: 0.3, stars: 260, light: false, sun: light });
  sky.update(0);

  buildEnvironment();

  fx = new Particles3D(v.scene);
  sparks = new Particles(v, { max: 180, additive: true });
  rubble = new Rubble(v.scene, { max: 20, life: 2.2, shrink: 0.65 });

  // Chimney smoke + warm pre-compilation of particle effects so 0 shaders build mid-play
  fx.smoke(smokePos, { size: 0.55, color: '#9ca8bd' });
  fx.boom({ x: 0, y: -4, z: -2 }, { size: 0.4 });
  sparks.emit({ x: 0, y: -4, z: -2, vx: 0, vy: 1, vz: 0, life: 0.1, size: 0.08, col: [2, 1.5, 0.6] });
  fitCamera();
}

function make(api) {
  const feel = new Feel();
  const ready = new Ready({ eat: false });
  const timers = new Timers();

  const K = gs.tweak('Feel', {
    gravity: [18, 10, 28, 'downhill gravity (metres a second squared)'],
    boulderSpeed: [3.6, 1.5, 7, 'starting downhill push on each hazard'],
    inkMax: [100, 60, 180, 'full chalk ink meter'],
    inkPerWave: [52, 20, 100, 'chalk ink refilled each new wave'],
    inkPerMetre: [11, 5, 22, 'chalk ink spent per metre drawn'],
    waveSeconds: [13, 8, 24, 'seconds between escalating waves'],
    spawnGap: [3.7, 1.6, 5.5, 'base seconds between rolling hazards'],
    pieceBounce: [0.68, 0.2, 1.1, 'how lively drawn pieces bounce boulders'],
  });

  let world = null;
  let roundGen = 0;
  let score = 0;
  let hearts = 3;
  let wave = 1;
  let waveTimer = 0;
  let spawnTimer = 0;
  let ink = 100;
  let t = 0;
  let slowMo = 0;
  let cottageHurt = 0;
  let inkFlash = 0;
  let pieceSeq = 0;
  let inFlight = 0;
  let pendingPair = 0;

  let activePointerId = null;
  let liveInk = null;
  let worldStroke = [];
  let strokeLen = 0;
  let lastWorldPt = null;

  const pieces = [];
  const hazards = [];
  const pendingStrokes = [];
  const popups = [];

  function addPopup(wx, wy, text, color = '#ffe588', scale = 1) {
    const [sx, sy] = v.toScreen(wx, wy, 0.4);
    popups.push({ x: sx, y: sy, text, color, scale, life: 1.05, maxLife: 1.05 });
  }

  function screenToPlane(sx, sy, out) {
    _ndc.set((sx / W) * 2 - 1, -(sy / H) * 2 + 1, 0.5);
    _ndc.unproject(v.cam);
    _rayDir.copy(_ndc).sub(v.cam.position).normalize();
    const denom = Math.abs(_rayDir.z) > 1e-5 ? _rayDir.z : -1e-5;
    const dist = -v.cam.position.z / denom;
    out.set(
      clamp(v.cam.position.x + _rayDir.x * dist, -6.9, 6.8),
      clamp(v.cam.position.y + _rayDir.y * dist, 1.1, 9.2),
      0,
    );
    return out;
  }

  function inForbiddenZone(wx, wy) {
    // Prevent drawing directly inside the cottage or inside the quarry pit back wall
    if (wx > 3.9 && wy < 3.45) return true;
    if (wx > 3.85 && wy > 4.25 && wy < 6.45) return true;
    return false;
  }

  function emitDust(x, y, z, col = '#e6dec8', count = 14) {
    fx.make({ x, y, z }, {
      burst: count,
      life: [0.25, 0.55],
      speed: [1.2, 4.2],
      size: [0.12, 0.28],
      colors: [col, '#888078'],
      gravity: -4,
      glow: false,
      grow: true,
    });
  }

  function emitSparks(x, y, z, r = 2.4, g = 1.8, b = 0.6, count = 18) {
    for (let i = 0; i < count; i++) {
      sparks.emit({
        x, y, z,
        vx: (Math.random() - 0.5) * 7,
        vy: Math.random() * 5.5 + 1.0,
        vz: (Math.random() - 0.5) * 4,
        life: 0.45 + Math.random() * 0.25,
        size: 0.09,
        col: [r, g, b],
        drag: 1.8,
        grav: 10,
      });
    }
  }

  function removeHazard(h) {
    if (h.dead) return;
    h.dead = true;
    if (h.body) world.remove(h.body);
    if (h.mesh) v.scene.remove(h.mesh);
  }

  function crumblePiece(p, showShatter = true) {
    if (p.dead) return;
    p.dead = true;
    if (p.body) world.remove(p.body);
    if (showShatter) {
      let brokenCount = 0;
      const children = [...p.group.children];
      for (const ch of children) {
        if (ch.isMesh && brokenCount < 2) {
          ch.updateMatrixWorld(true);
          const frags = shatter(ch, {
            pieces: 4,
            at: p.pos,
            flat: true,
            inside: ch.material,
            world,
            push: 2.6,
          });
          rubble.add(frags);
          brokenCount++;
        }
      }
      emitDust(p.pos.x, p.pos.y, 0, '#d8d0c0', 12);
      sounds.crumble(0.95);
    }
    v.scene.remove(p.group);
    const idx = pieces.indexOf(p);
    if (idx >= 0) pieces.splice(idx, 1);
  }

  function buildWorld() {
    if (world) world.free();
    world = new World3D({ gravity: -K.gravity, smooth: true });

    // Fixed hillside terrain
    world.ground(hillColliderMesh, { friction: 0.35, bounce: 0.22, tag: 'hill', sound: 'stone' });
    // Fixed quarry pit meshes
    world.ground(pitGroup, { friction: 0.4, bounce: 0.25, tag: 'pit', sound: 'stone' });

    // Invisible 2.5D lane guide walls (keep hazards rolling cleanly along z = 0)
    const wallGeo = new THREE.BoxGeometry(19, 14, 0.4);
    for (const wz of [-LANE_HALF_Z - 0.25, LANE_HALF_Z + 0.25]) {
      const m = new THREE.Mesh(wallGeo);
      m.position.set(0, 6.2, wz);
      world.box(m, 19, 14, 0.4, { fixed: true, friction: 0, bounce: 0.05, tag: 'lane' });
    }

    world.onHit(handleHit);
  }

  function scoreHazardPit(h, label) {
    if (h.dead) return;
    const mult = clamp(h.distinctPieces.size, 1, 4);
    const pts = (h.kind === 'barrel' ? 16 : 12) * mult;
    score += pts;
    api.score(score);
    ink = Math.min(K.inkMax, ink + 8);
    const pos = h.body.pos;
    emitSparks(pos.x, pos.y, pos.z, 0.6, 2.8, 2.4, 26);
    fx.boom(pos, { size: 0.75 });
    v.flash(pos.x, pos.y, 0.4, { col: '#3ef0d4', i: 10, reach: 7, life: 0.25 });
    const [sx, sy] = v.toScreen(pos.x, pos.y + 0.4, 0);
    feel.coin(sx, sy, { color: '#68ffe8', text: '', pitch: 1 + Math.min(0.6, mult * 0.12) });
    addPopup(pos.x, pos.y + 0.8, mult > 1 ? `${label} +${pts} (${mult}×!)` : `${label} +${pts}`, '#68ffe8', 1.15);
    haptic('medium');
    removeHazard(h);
  }

  function explodeBarrel(h, pos) {
    if (h.dead) return;
    h.dead = true;
    const p = pos || h.body.pos;
    world.blast(p, 3.8, 9.5);
    fx.boom(p, { size: 1.15 });
    v.flash(p.x, p.y, 0.4, { col: '#ff7030', i: 16, reach: 9, life: 0.3 });
    emitSparks(p.x, p.y, p.z, 3.2, 1.4, 0.4, 30);
    const [sx, sy] = v.toScreen(p.x, p.y, 0);
    feel.boom(sx, sy, { size: 1.4, color: '#ff9040' });
    sounds.blast(1.0);
    haptic('heavy');
    score += 10;
    api.score(score);
    addPopup(p.x, p.y + 0.7, 'BARREL BLAST +10', '#ff9850', 1.15);
    // Shatter barrel body
    const mainMesh = h.mesh.children[0];
    if (mainMesh && mainMesh.isMesh) {
      mainMesh.updateMatrixWorld(true);
      const frags = shatter(mainMesh, { pieces: 6, at: p, inside: matBarrelRed, world, push: 5.0 });
      rubble.add(frags);
    }
    world.remove(h.body);
    v.scene.remove(h.mesh);
  }

  function handleHit(a, b, speed, contact) {
    if (!a || !b || speed < 1.8) return;
    let haz = null, other = null;
    if (a.tag === 'hazard') { haz = a; other = b; }
    else if (b.tag === 'hazard') { haz = b; other = a; }
    if (!haz || !haz.owner || haz.owner.dead) return;

    const h = haz.owner;
    const cp = contact?.at || haz.pos;

    if (other.tag === 'drawn' && other.owner && !other.owner.dead) {
      const piece = other.owner;
      piece.hits++;
      const isNewPiece = !h.distinctPieces.has(piece.id);
      h.distinctPieces.add(piece.id);

      // Apply special bonus effect for recognised shapes
      if (piece.bonus === 'bouncy' && speed > 2.2) {
        h.body.push(0.4, 4.8, 0);
        sounds.boing(1.1);
      } else if (piece.bonus === 'heavy' && speed > 4.2 && h.kind !== 'giant') {
        if (h.kind === 'barrel') { explodeBarrel(h, cp); return; }
        h.body.push(-2.4, 3.2, 0);
      }

      if (speed > 3.2) {
        emitDust(cp.x, cp.y, cp.z, '#e8e0cc', 8);
        emitSparks(cp.x, cp.y, cp.z, 2.8, 2.1, 0.8, 8);
        v.flash(cp.x, cp.y, 0.35, { col: '#ffe29a', i: 5, reach: 4, life: 0.14 });
        const [sx, sy] = v.toScreen(cp.x, cp.y, 0);
        feel.hit(sx, sy, { power: clamp(speed / 14, 0.15, 0.65) });
        sounds.hit(clamp(0.75 + speed * 0.04, 0.75, 1.35));
      }

      // Near-miss slow-mo when deflecting a hazard right in front of the cottage
      if (cp.x > 1.9 && cp.y < 3.6 && h.nearMissReady && speed > 3.2) {
        h.nearMissReady = false;
        slowMo = 0.36;
        score += 8;
        api.score(score);
        addPopup(cp.x, cp.y + 0.75, 'CLOSE SAVE +8', '#ffd858', 1.2);
        sounds.star(1.1);
      }

      // Small score reward on strong upward/reverse deflection (max 2 per hazard)
      if (isNewPiece && h.bounceScores < 2 && speed > 3.4) {
        const vel = h.body.vel;
        if (vel.y > 0.9 || vel.x < -0.6) {
          h.bounceScores++;
          score += 3;
          api.score(score);
          addPopup(cp.x, cp.y + 0.5, '+3', '#ffe598', 0.95);
        }
      }

      if (h.kind === 'barrel' && speed > 5.6) {
        explodeBarrel(h, cp);
        return;
      }
      if (piece.hits >= MAX_PIECE_HITS) {
        crumblePiece(piece, true);
      }
    } else if (other.tag === 'hazard' && h.kind === 'barrel' && speed > 4.8) {
      explodeBarrel(h, cp);
    } else if (other.tag === 'hill' && speed > 4.2) {
      emitDust(cp.x, cp.y, cp.z, h.kind === 'snowball' ? '#f0f6ff' : '#7a756c', 6);
      sounds.thud(clamp(0.8 + speed * 0.03, 0.75, 1.3));
    }
  }

  function spawnHazard(kindOverride = null) {
    if (hazards.length >= 9) return;
    let kind = kindOverride;
    if (!kind) {
      const r = Math.random();
      if (wave === 1) kind = 'boulder';
      else if (wave === 2) kind = r < 0.6 ? 'boulder' : 'log';
      else if (wave === 3) kind = r < 0.45 ? 'boulder' : r < 0.75 ? 'log' : 'barrel';
      else if (wave === 4) kind = r < 0.32 ? 'boulder' : r < 0.58 ? 'log' : r < 0.8 ? 'barrel' : 'snowball';
      else kind = r < 0.25 ? 'giant' : r < 0.48 ? 'boulder' : r < 0.7 ? 'log' : r < 0.86 ? 'barrel' : 'snowball';
    }

    let mesh, body, baseR = 0.52;
    const sx = SPAWN_POS.x + rnd(-0.25, 0.25);
    const sy = SPAWN_POS.y + rnd(0, 0.35);

    if (kind === 'log') {
      mesh = new THREE.Group();
      const tpl = templates[1].clone();
      tpl.rotation.y = Math.PI / 2; // Align log axis with Z so it rolls down the X-Y slope
      tpl.scale.setScalar(1.1);
      tpl.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
      mesh.add(tpl);
      mesh.position.set(sx, sy, 0);
      v.scene.add(mesh);
      body = world.capsule(mesh, 0.36, 1.15, {
        density: 1.5,
        friction: 0.45,
        bounce: 0.58,
        vel: { x: K.boulderSpeed * 1.15, y: -0.4, z: 0 },
        tag: 'hazard',
        sound: 'wood',
      });
      body.setSpin(0, 0, -4.5);
    } else if (kind === 'barrel') {
      mesh = new THREE.Group();
      const tpl = templates[2].clone();
      tpl.scale.setScalar(0.95);
      tpl.traverse((o) => {
        if (o.isMesh) {
          o.castShadow = true;
          o.receiveShadow = true;
          o.material = matBarrelRed;
        }
      });
      mesh.add(tpl);
      mesh.position.set(sx, sy, 0);
      v.scene.add(mesh);
      body = world.hull(mesh, {
        density: 1.7,
        friction: 0.38,
        bounce: 0.4,
        vel: { x: K.boulderSpeed * 1.05, y: -0.5, z: 0 },
        tag: 'hazard',
        sound: 'wood',
      });
      body.setSpin(0, 0, -3.5);
    } else if (kind === 'snowball') {
      baseR = 0.38;
      mesh = templates[7].clone();
      _box.setFromObject(mesh);
      _box.getSize(_sz);
      const sc = (baseR * 2) / Math.max(0.1, Math.max(_sz.x, _sz.y, _sz.z));
      mesh.scale.setScalar(sc);
      mesh.traverse((o) => {
        if (o.isMesh) {
          o.castShadow = true;
          o.receiveShadow = true;
          o.material = matSnow;
        }
      });
      mesh.position.set(sx, sy, 0);
      v.scene.add(mesh);
      body = world.ball(mesh, baseR, {
        density: 1.2,
        friction: 0.35,
        bounce: 0.3,
        vel: { x: K.boulderSpeed * 0.9, y: -0.2, z: 0 },
        tag: 'hazard',
        sound: 'snow',
      });
    } else {
      const isGiant = kind === 'giant';
      baseR = isGiant ? 0.76 : 0.56;
      mesh = templates[0].clone();
      _box.setFromObject(mesh);
      _box.getSize(_sz);
      const sc = (baseR * 2) / Math.max(0.1, Math.max(_sz.x, _sz.y, _sz.z));
      mesh.scale.setScalar(sc);
      mesh.traverse((o) => {
        if (o.isMesh) {
          o.castShadow = true;
          o.receiveShadow = true;
          o.material = matChalkStone;
        }
      });
      mesh.position.set(sx, sy, 0);
      v.scene.add(mesh);
      body = world.ball(mesh, baseR, {
        density: isGiant ? 3.0 : 2.1,
        friction: 0.36,
        bounce: isGiant ? 0.24 : 0.32,
        vel: { x: K.boulderSpeed * (isGiant ? 0.92 : 1.0), y: -0.3, z: 0 },
        tag: 'hazard',
        sound: 'stone',
      });
    }

    const haz = {
      kind,
      mesh,
      body,
      baseR,
      radius: baseR,
      baseScale: mesh.scale.x,
      age: 0,
      stall: 0,
      nearMissReady: true,
      bounceScores: 0,
      distinctPieces: new Set(),
      dead: false,
    };
    body.owner = haz;
    hazards.push(haz);

    v.flash(sx, sy, 0.4, { col: '#ff7038', i: 6, reach: 5, life: 0.18 });
    emitDust(sx, sy, 0, '#9aa2b0', 7);
    sounds.tock(0.75);
  }

  function classifyChoice(label, thing) {
    const f = fits(thing);
    const l = String(label || '').toLowerCase();
    if (/(bowl|cup|bucket|boat|hat|pan|basket|pot|mug)/.test(l)) return 'catcher';
    if (/(shield|wheel|drum|umbrella|donut|ring|tire)/.test(l) || (f.body?.bounce || 0) > 0.5) return 'bouncy';
    if (/(anvil|hammer|ladder|crate|sword|axe|bench|table|bed|fence)/.test(l) || f.sound === 'metal') return 'heavy';
    return 'solid';
  }

  function finalizePiece(gen, rawStrokes, pendingItem, cx, cy, bw, bh) {
    if (gen !== roundGen) return;
    inFlight++;
    const seed = ++pieceSeq * 37 + 11;
    const span = clamp(Math.max(bw, bh), 0.85, 3.6);

    let chosenLabel = null;
    let recognised = false;
    try {
      const picks = generate.choices(rawStrokes, { n: 2 });
      const top = picks && picks[0];
      if (top && !top.freeform && (top.confidence ?? 0) >= 0.46) {
        chosenLabel = top.label;
        recognised = true;
      }
    } catch (_) {
      recognised = false;
    }

    const promise = recognised
      ? generate.make(chosenLabel, { seed, targetSize: clamp(span, 1.1, 2.3), anchor: 'center', stuff: 'stone' })
      : generate.make(rawStrokes, { mode: 'freeform', shape: 'flat', seed, targetSize: span, depth: 0.34, anchor: 'center', stuff: 'stone' });

    promise.then((piece) => {
      inFlight = Math.max(0, inFlight - 1);
      // Remove pending glowing ink stroke
      const pIdx = pendingStrokes.indexOf(pendingItem);
      if (pIdx >= 0) pendingStrokes.splice(pIdx, 1);

      if (gen !== roundGen || !world || !world.world) return;

      const bonus = recognised ? classifyChoice(chosenLabel, piece) : 'none';
      const sharedMat = bonus === 'catcher' ? matChalkTeal : bonus === 'bouncy' ? matChalkGold : bonus === 'heavy' ? matChalkWood : matChalkStone;

      // Apply pre-compiled shared PBR material so 0 new shaders compile mid-play
      piece.traverse((o) => {
        if (o.isMesh) {
          o.material = sharedMat;
          o.castShadow = true;
          o.receiveShadow = true;
        }
      });

      piece.updateMatrixWorld(true);
      _box.setFromObject(piece);
      _box.getSize(_sz);

      const gx = Math.max(0.12, _sz.x);
      const gy = Math.max(0.12, _sz.y);
      const gz = Math.max(0.08, _sz.z);

      // Keep exact stroke proportions on X/Y, enforce sturdy thickness, and span the 2.5D rolling lane on Z
      const kXY = recognised ? clamp(span, 1.0, 2.2) / Math.max(gx, gy) : Math.max(bw, bh, 0.75) / Math.max(gx, gy);
      const sx = clamp(kXY, 0.45, 2.6);
      const sy = clamp(kXY, 0.45, 2.6);
      const sz = clamp(2.12 / gz, 1.0, 12.0);
      piece.scale.set(sx, sy, sz);
      piece.position.set(cx, cy, 0);
      piece.updateMatrixWorld(true);

      // Re-center exact bounding box onto (cx, cy, 0)
      _box.setFromObject(piece);
      _box.getCenter(_ctr);
      piece.position.x += cx - _ctr.x;
      piece.position.y += cy - _ctr.y;
      piece.position.z += 0 - _ctr.z;
      piece.updateMatrixWorld(true);

      const bounce = bonus === 'bouncy' ? Math.min(1.15, K.pieceBounce * 1.45) : K.pieceBounce;
      const friction = bonus === 'catcher' ? 0.85 : 0.45;
      const body = world.ground(piece, {
        friction,
        bounce,
        tag: 'drawn',
        sound: bonus === 'heavy' ? 'metal' : 'stone',
      });
      if (!body) return;

      v.scene.add(piece);

      while (pieces.length >= MAX_PIECES) {
        crumblePiece(pieces[0], true);
      }

      const entry = {
        id: seed,
        group: piece,
        body,
        pos: { x: cx, y: cy, z: 0 },
        targetScale: { x: sx, y: sy, z: sz },
        popT: 0,
        hits: 0,
        bonus,
        dead: false,
      };
      body.owner = entry;
      pieces.push(entry);

      // Pop-in animation starts from small visual scale (collider is already solid!)
      piece.scale.set(sx * 0.25, sy * 0.25, sz * 0.25);

      emitDust(cx, cy, 0.2, bonus === 'none' ? '#ece5d4' : '#ffe696', 14);
      emitSparks(cx, cy, 0.3, bonus === 'catcher' ? 0.6 : 2.6, 2.1, bonus === 'catcher' ? 2.4 : 0.7, 12);
      v.flash(cx, cy, 0.45, { col: bonus === 'catcher' ? '#4ae0c8' : '#ffdca0', i: 7, reach: 5.5, life: 0.2 });
      const [sx2d, sy2d] = v.toScreen(cx, cy, 0);
      feel.land(sx2d, sy2d, recognised ? 0.85 : 0.45);
      haptic(recognised ? 'medium' : 'light');

      if (recognised) {
        ink = Math.min(K.inkMax, ink + 12);
        const tag = bonus === 'catcher' ? 'CATCHER' : bonus === 'bouncy' ? 'BOUNCER' : bonus === 'heavy' ? 'FORTIFIED' : 'BONUS';
        addPopup(cx, cy + 0.65, `${chosenLabel.toUpperCase()}! ${tag} +12 INK`, '#ffe878', 1.1);
        feel.powerup(sx2d, sy2d, { color: '#ffe878', text: '' });
      }
    }).catch(() => {
      inFlight = Math.max(0, inFlight - 1);
      const pIdx = pendingStrokes.indexOf(pendingItem);
      if (pIdx >= 0) pendingStrokes.splice(pIdx, 1);
    });
  }

  return {
    reset() {
      if (!v) setup();
      v.hurt = 0;
      roundGen++;
      timers.clear();
      feel.clear();
      ready.reset();

      for (const h of hazards) { if (h.mesh) v.scene.remove(h.mesh); }
      hazards.length = 0;
      for (const p of pieces) { if (p.group) v.scene.remove(p.group); }
      pieces.length = 0;
      pendingStrokes.length = 0;
      popups.length = 0;
      rubble.clear();
      sparks.clear();
      fx.clear();
      // Chimney smoke + brief warm flash during loading gate so flash shaders compile before play
      fx.smoke(smokePos, { size: 0.55, color: '#9ca8bd' });
      v.flash(0, 3.0, -0.5, { col: '#ffe0a0', i: 0.05, reach: 0.5, life: 0.2 });

      buildWorld();

      score = 0;
      hearts = 3;
      wave = 1;
      waveTimer = 0;
      spawnTimer = 0.85;
      ink = K.inkMax;
      t = 0;
      slowMo = 0;
      cottageHurt = 0;
      inkFlash = 0;
      pieceSeq = 0;
      inFlight = 0;
      pendingPair = 0;
      activePointerId = null;
      liveInk = null;
      worldStroke = [];
      strokeLen = 0;
      lastWorldPt = null;

      api.score(0);
      fitCamera();
      v.cut();
    },

    resize(w, h) {
      W = w;
      H = h;
      fitCamera();
    },

    update(dt) {
      feel.update(dt);
      if (feel.frozen) return;

      t += dt;
      if (v.hurt > 0) v.hurt = Math.max(0, v.hurt - dt * 1.9);
      if (inkFlash > 0) inkFlash = Math.max(0, inkFlash - dt);
      if (cottageHurt > 0) {
        cottageHurt = Math.max(0, cottageHurt - dt);
        if (cottageGroup) {
          cottageGroup.position.x = COTTAGE_POS.x + (cottageHurt > 0 ? Math.sin(t * 55) * cottageHurt * 0.14 : 0);
        }
      }

      if (!ready.update(dt)) {
        fx.update(dt);
        sparks.update(dt);
        return;
      }

      // Near-miss slow motion easing
      let stepDt = dt;
      if (slowMo > 0) {
        slowMo = Math.max(0, slowMo - dt);
        const k = 0.35 + 0.65 * (1 - slowMo / 0.36);
        stepDt = dt * k;
      }

      timers.update(stepDt);
      world.step(stepDt);
      rubble.update(stepDt);
      fx.update(stepDt);
      sparks.update(stepDt);

      // Animate piece pop-in scales
      for (let i = 0; i < pieces.length; i++) {
        const p = pieces[i];
        if (p.popT < 1) {
          p.popT = Math.min(1, p.popT + dt * 6.5);
          const e = 1 + Math.sin(p.popT * Math.PI) * 0.14 * (1 - p.popT);
          const s = (0.25 + 0.75 * p.popT) * e;
          p.group.scale.set(p.targetScale.x * s, p.targetScale.y * s, p.targetScale.z * s);
        }
      }

      // Escalating wave timer
      waveTimer += stepDt;
      if (waveTimer >= K.waveSeconds) {
        waveTimer -= K.waveSeconds;
        wave++;
        ink = Math.min(K.inkMax, ink + K.inkPerWave);
        addPopup(0, 6.2, `WAVE ${wave} · +INK`, '#9cf8ff', 1.25);
        sounds.levelup();
      }

      // Spawner cadence scales smoothly with wave
      spawnTimer -= stepDt;
      if (spawnTimer <= 0) {
        spawnHazard();
        if (wave >= 5 && Math.random() < 0.42) pendingPair = 0.7;
        const waveFactor = Math.max(0.55, 1 - (wave - 1) * 0.085);
        spawnTimer = K.spawnGap * waveFactor;
      }
      if (pendingPair > 0) {
        pendingPair -= stepDt;
        if (pendingPair <= 0) spawnHazard();
      }

      // Update hazards: lane confinement, snowball growth, pit catch, stop, cottage damage
      for (let i = hazards.length - 1; i >= 0; i--) {
        const h = hazards[i];
        if (h.dead) { hazards.splice(i, 1); continue; }

        h.age += stepDt;
        const pos = h.body.pos;
        const vel = h.body.vel;
        const spd = h.body.speed;

        // Keep 2.5D motion centered on z = 0
        if (Math.abs(pos.z) > 0.18 || Math.abs(vel.z) > 0.5) {
          h.body.push(0, 0, -pos.z * 0.35 - vel.z * 0.25);
        }

        // Growing snowball mechanic
        if (h.kind === 'snowball' && h.radius < 0.86 && spd > 0.8) {
          const newR = Math.min(0.86, h.radius + spd * stepDt * 0.042);
          if (newR - h.radius > 0.008) {
            h.radius = newR;
            h.mesh.scale.setScalar(h.baseScale * (newR / h.baseR));
            if (typeof h.body.collider.setRadius === 'function') h.body.collider.setRadius(newR);
          }
          if ((h.age * 12 | 0) % 4 === 0 && Math.random() < 0.3) {
            emitDust(pos.x, pos.y - newR * 0.7, 0, '#eef5ff', 2);
          }
        }

        // 1) Quarry Pit catch (top-right hopper)
        if (pos.x >= PIT_BOUNDS.xMin && pos.x <= PIT_BOUNDS.xMax && pos.y >= PIT_BOUNDS.yMin && pos.y <= PIT_BOUNDS.yMax) {
          scoreHazardPit(h, 'QUARRY CATCH');
          hazards.splice(i, 1);
          continue;
        }

        // 2) West Gorge drop (bounced back off left edge)
        if (pos.x < -7.15 && pos.y < 7.2) {
          scoreHazardPit(h, 'CLIFF DEFLECT');
          hazards.splice(i, 1);
          continue;
        }

        // 3) Cottage impact (bottom-right terrace)
        if (pos.x > 4.05 && pos.y < 3.2) {
          if (h.kind === 'barrel') {
            explodeBarrel(h, pos);
          } else {
            fx.boom(pos, { size: 0.9 });
            emitDust(pos.x, pos.y, 0, '#ffaa88', 14);
            removeHazard(h);
          }
          hazards.splice(i, 1);
          hearts--;
          cottageHurt = 0.65;
          v.hurt = 0.75;
          const [sx, sy] = v.toScreen(COTTAGE_POS.x, COTTAGE_POS.y + 0.8, 0);
          feel.hurt(sx, sy);
          haptic('heavy');
          addPopup(COTTAGE_POS.x - 0.3, COTTAGE_POS.y + 1.8, 'COTTAGE HIT!', '#ff6868', 1.2);
          if (hearts <= 0) {
            feel.lose();
            api.over();
            return;
          }
          continue;
        }

        // 4) Trapped / stopped hazard anywhere else on slope
        if (spd < 0.55 && pos.x < 4.0) {
          h.stall += stepDt;
          if (h.stall >= 2.1) {
            const caughtByCatcher = pieces.some((p) => p.bonus === 'catcher' && Math.hypot(p.pos.x - pos.x, p.pos.y - pos.y) < 1.8);
            const pts = caughtByCatcher ? 14 : 7;
            score += pts;
            api.score(score);
            emitDust(pos.x, pos.y, 0, '#d8d2c4', 12);
            emitSparks(pos.x, pos.y, 0, 2.5, 2.0, 0.7, 14);
            addPopup(pos.x, pos.y + 0.6, caughtByCatcher ? `CAUGHT! +${pts}` : `STOPPED +${pts}`, '#ffe57a', 1.05);
            sounds.coin(1.0);
            removeHazard(h);
            hazards.splice(i, 1);
            continue;
          }
        } else {
          h.stall = Math.max(0, h.stall - stepDt * 2);
        }

        // 5) Out-of-bounds safety cleanup
        if (pos.y < -3.5 || pos.x > 9.5 || pos.x < -10.0) {
          removeHazard(h);
          hazards.splice(i, 1);
        }
      }

      // Update floating popups
      for (let i = popups.length - 1; i >= 0; i--) {
        const p = popups[i];
        p.life -= dt;
        p.y -= 28 * dt;
        if (p.life <= 0) popups.splice(i, 1);
      }

      // Pulse spawn brazier before next spawn
      lamps[2].i = spawnTimer < 0.75 ? 10.5 : 5.5;
      lamps[0].i = cottageHurt > 0 ? 12.0 : 7.5;
    },

    draw(c) {
      v.placeLamps(lamps, 0, 4.0, 0, t);
      feel.begin(c);
      v.render(c, W, H);
      feel.end(c, W, H);

      // Draw pending (generating) ink strokes with pulsing golden aura
      for (let i = 0; i < pendingStrokes.length; i++) {
        const ps = pendingStrokes[i];
        const pulse = 0.55 + 0.45 * Math.sin(t * 18);
        c.save();
        c.globalAlpha = pulse;
        ps.ink.draw(c, { color: '#ffe88a' });
        c.restore();
      }

      // Draw active finger ink line
      if (liveInk) {
        c.save();
        c.shadowColor = '#ffcf66';
        c.shadowBlur = 10;
        liveInk.draw(c, { color: '#fff7d6' });
        c.restore();
      }

      // Quarry Catch Pit floating label
      const [pitX, pitY] = v.toScreen(5.15, 6.3, 0.2);
      c.save();
      c.font = '700 10px Rubik, sans-serif';
      c.textAlign = 'center';
      c.fillStyle = '#68ffe8dd';
      c.fillText('QUARRY PIT', clamp(pitX, 44, W - 44), clamp(pitY, 54, H - 64));
      c.restore();

      // Floating 2D popups
      for (let i = 0; i < popups.length; i++) {
        const p = popups[i];
        const a = clamp(p.life / p.maxLife, 0, 1);
        c.save();
        c.globalAlpha = a;
        c.font = `800 ${Math.round(13 * p.scale)}px Rubik, sans-serif`;
        c.textAlign = 'center';
        c.strokeStyle = '#121528cc';
        c.lineWidth = 3;
        c.strokeText(p.text, p.x, p.y);
        c.fillStyle = p.color;
        c.fillText(p.text, p.x, p.y);
        c.restore();
      }

      // HUD — kept strictly clear of api.scoreArea()
      const sa = api.scoreArea();
      const topY = 24;

      // Top-left: Hearts & Wave pill
      c.save();
      c.textAlign = 'left';
      for (let i = 0; i < 3; i++) {
        const hx = 16 + i * 18;
        c.fillStyle = i < hearts ? '#ff5c72' : '#ffffff2c';
        c.beginPath();
        c.arc(hx - 3, topY - 4, 4.2, 0, Math.PI * 2);
        c.arc(hx + 3, topY - 4, 4.2, 0, Math.PI * 2);
        c.moveTo(hx - 7.1, topY - 2.5);
        c.lineTo(hx, topY + 5.5);
        c.lineTo(hx + 7.1, topY - 2.5);
        c.fill();
      }
      c.font = '700 12px Rubik, sans-serif';
      c.fillStyle = '#ffe59acc';
      c.fillText(`WAVE ${wave}`, 12, topY + 21);

      // Top-right: Piece slots (max 6)
      c.textAlign = 'right';
      c.font = '700 10px Rubik, sans-serif';
      c.fillStyle = '#ffffff99';
      c.fillText('PIECES', W - 12, topY - 5);
      for (let i = 0; i < MAX_PIECES; i++) {
        const px = W - 16 - (MAX_PIECES - 1 - i) * 11;
        c.fillStyle = i < pieces.length ? '#ffd26a' : '#ffffff2e';
        c.beginPath();
        c.arc(px, topY + 6, 3.6, 0, Math.PI * 2);
        c.fill();
      }

      // Bottom-center: Glowing Chalk Ink bar
      const barW = Math.min(188, W - 44);
      const barH = 12;
      const barX = (W - barW) * 0.5;
      const barY = H - 28;
      const ratio = clamp(ink / K.inkMax, 0, 1);

      c.fillStyle = '#0e1326bb';
      c.beginPath();
      c.roundRect(barX - 4, barY - 4, barW + 8, barH + 8, 9);
      c.fill();

      c.fillStyle = inkFlash > 0 ? '#ff6464' : ratio > 0.25 ? '#ffe38a' : '#ff9852';
      if (ratio > 0.01) {
        c.beginPath();
        c.roundRect(barX, barY, barW * ratio, barH, 6);
        c.fill();
      }

      c.font = '700 10px Rubik, sans-serif';
      c.textAlign = 'center';
      c.fillStyle = '#ffffffdd';
      c.fillText(`CHALK INK  ${Math.round(ink)}%`, W * 0.5, barY - 8);
      c.restore();

      ready.draw(c, W, H, {
        text: 'Draw on the hill to block & steer boulders',
        size: 13,
        y: sa.bottom + 24,
      });
    },

    down(x, y, id) {
      ready.go();
      if (activePointerId !== null || inFlight >= 2) return;
      if (ink < 9) {
        inkFlash = 0.35;
        sounds.deny(1.0);
        haptic('light');
        return;
      }
      screenToPlane(x, y, _v1);
      if (inForbiddenZone(_v1.x, _v1.y)) {
        sounds.tock(0.6);
        return;
      }

      activePointerId = id;
      liveInk = new Ink({ size: 8, thinning: 0.4, smoothing: 0.5, streamline: 0.5, taper: 10, color: '#fff7d6' });
      liveInk.add(x, y);
      worldStroke = [{ x: _v1.x, y: -_v1.y }];
      strokeLen = 0;
      lastWorldPt = { x: _v1.x, y: _v1.y };
      sounds.tick(0.9);
    },

    move(x, y, pressed, id) {
      if (!pressed || id !== activePointerId || !liveInk) return;
      screenToPlane(x, y, _v1);
      if (inForbiddenZone(_v1.x, _v1.y)) return;

      const ds = Math.hypot(_v1.x - lastWorldPt.x, _v1.y - lastWorldPt.y);
      if (ds < 0.14) return;

      const cost = ds * K.inkPerMetre;
      if (ink < cost) {
        inkFlash = 0.25;
        return;
      }

      ink -= cost;
      strokeLen += ds;
      liveInk.add(x, y);
      worldStroke.push({ x: _v1.x, y: -_v1.y });
      lastWorldPt.x = _v1.x;
      lastWorldPt.y = _v1.y;
    },

    up(x, y, id) {
      if (id !== activePointerId || !liveInk) return;
      activePointerId = null;
      liveInk.end();

      const finishedInk = liveInk;
      const pts = worldStroke;
      const totalLen = strokeLen;
      liveInk = null;
      worldStroke = [];
      lastWorldPt = null;
      strokeLen = 0;

      // Discard tiny accidental taps & refund ink
      if (pts.length < 3 || totalLen < 0.72) {
        ink = Math.min(K.inkMax, ink + totalLen * K.inkPerMetre);
        return;
      }

      let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
      for (let i = 0; i < pts.length; i++) {
        const px = pts[i].x;
        const py = -pts[i].y;
        if (px < x0) x0 = px;
        if (px > x1) x1 = px;
        if (py < y0) y0 = py;
        if (py > y1) y1 = py;
      }
      const cx = (x0 + x1) * 0.5;
      const cy = (y0 + y1) * 0.5;
      const bw = x1 - x0;
      const bh = y1 - y0;

      // Keep piece slightly above ground if drawn overlapping the slope surface
      const minSurfaceY = slopeYAt(cx) + 0.16;
      const safeCy = Math.max(cy, minSurfaceY);

      const pendingItem = { ink: finishedInk };
      pendingStrokes.push(pendingItem);
      finalizePiece(roundGen, [pts], pendingItem, cx, safeCy, bw, bh);
    },
  };
}

/** @type {import('../gamescroll.js').GameDef} */
export default {
  id: 'chalk-ridge',
  title: 'Chalk Ridge',
  tag: 'Next Gen · Physics',
  retro: true,
  era: 'nextgen',
  pal: 'grape',
  w: 300,
  h: 420,
  maxW: 640,
  maxH: 540,
  tick: 60,
  touch: 'fine',
  music: 'heroic',
  goal: 120,
  hint: 'Draw on the hillside to turn your strokes solid and steer rolling boulders into the quarry pit.',
  creator: 'Rob',
  make,
};

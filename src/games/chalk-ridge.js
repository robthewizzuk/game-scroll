// Chalk Ridge: Next Gen 3D dusk hillside defense — draw strokes that turn into solid 3D physics objects
// to block, bounce, and steer rolling boulders, logs, barrels, and snowballs into the Quarry Pit.
import gs from '../gamescroll.js';

const { sounds } = gs.sound;
const { haptic } = gs.device;
const { clamp, rnd } = gs.util;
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
const MAX_PIECE_HITS = 6;
const COTTAGE_POS = { x: 2.65, y: 1.45, z: 0 };
// The Quarry Pit: a stone bin on the rock shelf beside the cottage. Boulders reach it only when a drawn
// kicker throws them up and over its front lip; a catch counts once the boulder is inside its walls.
const PIT = { x0: 3.97, x1: 5.75, floor: 2.9, lip: 3.38 };
const PIT_LABEL = { x: 4.86, y: 4.55 };
const SPAWN_POS = { x: -5.0, y: 8.1, z: 0 };

// Slope profile (left to right, x -> y) ending in the cottage terrace and the rock shelf that holds the Quarry Pit
const SLOPE_PTS = [
  [-11.5, 11.8],
  [-6.2, 8.75],
  [-5.3, 8.0],
  [-3.9, 7.05],
  [-1.5, 5.2],
  [0.4, 3.45],
  [1.7, 1.45],
  [3.75, 1.45],
  [3.75, 3.38],
  [3.97, 3.38],
  [3.97, 2.9],
  [5.75, 2.9],
  [5.85, 5.4],
  [11.5, 5.4],
];

// Short hillside-appropriate whitelist for optional bonus recognition (never swaps the player's shape)
const BONUS_LABELS = new Set([
  'bowl', 'cup', 'mug', 'bucket', 'boat', 'hat', 'pan', 'basket', 'pot',
  'shield', 'magic shield', 'wheel', 'drum', 'umbrella', 'ring',
  'ladder', 'anvil', 'crate', 'bridge', 'bench', 'table', 'fence',
]);

// Cached HUD font strings (avoid per-frame allocations/parsing)
const FONT_SM = '700 10px Rubik, sans-serif';
const FONT_MD = '700 12px Rubik, sans-serif';
const FONT_POP = '800 13px Rubik, sans-serif';

// Reusable math temporaries (zero per-frame allocations); made in setup() so the lazy 3D stack
// is not touched at import time while scrolling the feed.
let _ndc, _rayDir, _box, _sz, _ctr, _v1;
let fuseGeo;   // one shared barrel-fuse geometry (was a fresh OctahedronGeometry per barrel)

// Persistent scene & pre-built shared assets (created once in setup())
let v, sky, light, fx, sparks, rubble;
let hillGroup, hillColliderMesh, pitGroup, cottageGroup, pitRingMat, beaconMat;
let matChalkPlain, matChalkCrack1, matChalkCrack2, matChalkTeal, matChalkGold, matChalkAmber;
let matSnow, matBarrelFuse;
let templates = null;
const lamps = [
  { x: 2.1, y: 2.25, z: 0.95, col: '#ffae4c', i: 9.5, reach: 10, flick: 0.35 },
  { x: 4.86, y: 3.75, z: 0.95, col: '#3ef0d4', i: 9.2, reach: 9.5, flick: 0.15 },
  { x: -4.95, y: 7.95, z: 0.6, col: '#ff6e38', i: 6.0, reach: 7.5, flick: 0.5 },
];
const smokePos = { x: 2.98, y: 3.05, z: -0.2 };

function slopeYAt(x) {
  for (let i = 0; i < SLOPE_PTS.length - 1; i++) {
    const [x0, y0] = SLOPE_PTS[i];
    const [x1, y1] = SLOPE_PTS[i + 1];
    if (x <= x1 || i === SLOPE_PTS.length - 2) {
      const u = clamp((x - x0) / (x1 - x0), 0, 1);
      return y0 + (y1 - y0) * u;
    }
  }
  return 1.45;
}

function fitCamera() {
  if (!v) return;
  const aspect = Math.max(0.28, W / Math.max(1, H));
  const halfFov = (v.cam.fov * Math.PI) / 360;
  const tanV = Math.tan(halfFov);
  const tanH = tanV * aspect;
  // Tight framing across phone (350x476), Fold (600x520) and wide (640x540) with <= ~15% bare hill
  const distH = 6.05 / Math.max(0.18, tanH);
  const distV = 5.05 / Math.max(0.18, tanV);
  const dist = clamp(Math.max(distH, distV), 11.4, 36);
  const visHalfH = dist * tanV;
  const yBottom = aspect < 0.95 ? -0.78 : -0.58;
  const lookY = yBottom + visHalfH;
  v.cam.position.set(0.42, lookY + 0.15, dist);
  v.cam.lookAt(0.42, lookY, 0);
}

function makeHillGeometry() {
  const shape = new THREE.Shape();
  shape.moveTo(SLOPE_PTS[0][0], -2.2);
  for (let i = 0; i < SLOPE_PTS.length; i++) {
    shape.lineTo(SLOPE_PTS[i][0], SLOPE_PTS[i][1]);
  }
  shape.lineTo(SLOPE_PTS[SLOPE_PTS.length - 1][0], -2.2);
  shape.closePath();
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 2.8,
    bevelEnabled: true,
    bevelThickness: 0.05,
    bevelSize: 0.04,
    bevelSegments: 1,
    curveSegments: 1,
  });
  geo.translate(0, 0, -1.4);
  return geo;
}

function makeMountainLayer(pts, depth, zPos) {
  const s = new THREE.Shape();
  s.moveTo(pts[0][0], -2.2);
  // Break the straight sawtooth skyline into deterministic exposed ridgelines.
  s.lineTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) {
    const [x, y] = pts[i - 1], [x1, y1] = pts[i];
    for (let j = 1; j <= 10; j++) {
      const k = j / 10;
      const jag = Math.sin(Math.PI * k) * (.25 * Math.sin(i * 5 + j * 1.43) + .11 * Math.cos(j * 4 + zPos));
      s.lineTo(x + (x1 - x) * k, y + (y1 - y) * k + jag);
    }
  }
  s.lineTo(pts[pts.length - 1][0], -2.2);
  s.closePath();
  // Only the camera-facing side is visible.
  const g = new THREE.ShapeGeometry(s);
  g.translate(0, 0, zPos + depth);
  return g;
}

function paintChalkSurface(base, speck1, speck2, crackCount) {
  return surface(256, ({ col, h, size: S }) => {
    col.fillStyle = base;
    col.fillRect(0, 0, S, S);
    speckle(col, S, 850, speck1, 2.0, 0.35);
    speckle(col, S, 420, speck2, 1.4, 0.35);
    h.fillStyle = '#7a7a7a';
    h.fillRect(0, 0, S, S);
    speckle(h, S, 700, '#a6a6a6', 1.8, 0.4);
    if (crackCount > 0) {
      col.strokeStyle = '#241e1a';
      h.strokeStyle = '#181818';
      let s = crackCount * 73 + 17;
      const next = () => (s = (s * 16807) % 2147483647) / 2147483647;
      for (let i = 0; i < crackCount; i++) {
        let cx = next() * S;
        let cy = next() * S;
        col.lineWidth = 2.0 + next() * 2.2;
        h.lineWidth = col.lineWidth + 1.5;
        col.beginPath();
        h.beginPath();
        col.moveTo(cx, cy);
        h.moveTo(cx, cy);
        for (let k = 0; k < 4; k++) {
          cx += (next() - 0.5) * 78;
          cy += (next() - 0.5) * 78;
          col.lineTo(cx, cy);
          h.lineTo(cx, cy);
        }
        col.stroke();
        h.stroke();
      }
    }
  });
}

function buildEnvironment() {
  // Player chalk materials (bright glowing chalk & damaged crack states, clearly distinct from dark hazards)
  const chalkTex = paintChalkSurface('#f7edd6', '#d9ceb4', '#ffffff', 0);
  const crackTex1 = paintChalkSurface('#d0c3ac', '#9f9482', '#ebe2ce', 6);
  const crackTex2 = paintChalkSurface('#9a8978', '#5e5046', '#cbbba6', 14);

  matChalkPlain = pbr('#fff4dc', { tex: chalkTex, rep: [2, 2], rough: 0.78, metal: 0.04, glow: 0.42 });
  matChalkCrack1 = pbr('#dcd0bc', { tex: crackTex1, rep: [2, 2], rough: 0.85, metal: 0.04, glow: 0.2 });
  matChalkCrack2 = pbr('#b39a88', { tex: crackTex2, rep: [2, 2], rough: 0.9, metal: 0.06, glow: 0.28 });
  matChalkTeal = pbr('#7cf8e2', { tex: chalkTex, rep: [2, 2], rough: 0.48, metal: 0.18, glow: 0.55 });
  matChalkGold = pbr('#ffdc78', { tex: chalkTex, rep: [2, 2], rough: 0.42, metal: 0.35, glow: 0.58 });
  matChalkAmber = pbr('#ffb872', { tex: chalkTex, rep: [2, 2], rough: 0.55, metal: 0.25, glow: 0.5 });

  matSnow = material('snow', { colour: '#cfe6ff' });
  matBarrelFuse = pbr('#ff6a28', { glow: 2.6, rough: 0.3 });

  // Hidden swatches placed inside the opaque hill within camera frustum so all shaders compile at load
  const swatchGeo = new THREE.BoxGeometry(0.1, 0.1, 0.1);
  for (const m of [
    matChalkPlain, matChalkCrack1, matChalkCrack2,
    matChalkTeal, matChalkGold, matChalkAmber,
    matSnow, matBarrelFuse,
  ]) {
    const sw = new THREE.Mesh(swatchGeo, m);
    sw.position.set(0, 1.4, -0.4);
    sw.frustumCulled = false;
    sw.castShadow = true;
    sw.receiveShadow = true;
    v.scene.add(sw);
  }

  // Steep dusk hillside mesh + rocky stratified face
  hillGroup = new THREE.Group();
  const hillTex = surface(256, ({ col, h, size: S }) => {
    col.fillStyle = '#232838';
    col.fillRect(0, 0, S, S);
    speckle(col, S, 950, '#161a26', 2.4, 0.48);
    speckle(col, S, 420, '#364156', 1.8, 0.3);
    h.fillStyle = '#555555';
    h.fillRect(0, 0, S, S);
    speckle(h, S, 900, '#8a8a8a', 2.2, 0.48);
  });
  const hillMat = pbr('#ffffff', { tex: hillTex, rep: [0.22, 0.22], rough: 0.9, metal: 0.04 });
  hillColliderMesh = new THREE.Mesh(makeHillGeometry(), hillMat);
  hillColliderMesh.castShadow = true;
  hillColliderMesh.receiveShadow = true;
  hillGroup.add(hillColliderMesh);

  // Mossy turf + dusk grass edge strip along the hillside ridge crest & cliff ledge (not on the shelf and pit walls)
  const turfMat = pbr('#3e6248', { rough: 0.88, metal: 0.02 });
  const grassTuftMat = pbr('#4d7856', { rough: 0.85 });
  for (let i = 1; i < SLOPE_PTS.length - 1; i++) {
    if (i >= 7 && i <= 11) continue;
    const [x0, y0] = SLOPE_PTS[i];
    const [x1, y1] = SLOPE_PTS[i + 1];
    const dx = x1 - x0, dy = y1 - y0;
    const len = Math.hypot(dx, dy);
    const turf = new THREE.Mesh(rbox(len + 0.1, 0.16, 2.75, 0.04), turfMat);
    turf.position.set((x0 + x1) * 0.5, (y0 + y1) * 0.5 - 0.02, 0);
    turf.rotation.z = Math.atan2(dy, dx);
    turf.receiveShadow = true;
    hillGroup.add(turf);

    // Grass tufts along rear edge of slope
    const tufts = Math.max(1, Math.floor(len * 0.65));
    for (let k = 0; k < tufts; k++) {
      const u = (k + 0.5) / tufts;
      const gx = x0 + dx * u;
      const gy = y0 + dy * u;
      const tuft = new THREE.Mesh(rbox(0.24, 0.22, 0.18, 0.04), grassTuftMat);
      tuft.position.set(gx, gy + 0.07, -1.16 + (k % 2) * 0.16);
      tuft.rotation.z = Math.atan2(dy, dx) + ((k % 3) - 1) * 0.14;
      hillGroup.add(tuft);
    }
  }

  // Two layered dusk mountain silhouettes for rich horizon depth
  const midRidgeMat = pbr('#252c51', { rough: 0.96 });
  const farRidgeMat = pbr('#755779', { rough: 0.98 });
  const midPeaks = [
    [-22, 8.2], [-16, 7.6], [-13.2, 9.5], [-10.6, 8.2], [-8.0, 10.7], [-5.6, 8.6],
    [-3.1, 11.2], [-0.8, 8.9], [1.6, 10.4], [4.2, 8.5], [6.8, 10.9],
    [9.4, 8.3], [12.5, 9.8], [16, 7.4], [22, 7.8],
  ];
  const farPeaks = [
    [-24, 8.8], [-19, 8.4], [-14.8, 12.2], [-10.5, 10.1], [-6.4, 13.4], [-2.0, 10.8],
    [2.4, 13.1], [6.6, 10.4], [11.0, 12.6], [15.5, 9.9], [19, 8.2], [24, 8.5],
  ];
  hillGroup.add(new THREE.Mesh(makeMountainLayer(midPeaks, 1.4, -7.2), midRidgeMat));
  hillGroup.add(new THREE.Mesh(makeMountainLayer(farPeaks, 1.8, -13.5), farRidgeMat));
  // One instanced stand of silhouetted conifers between the house and ridge.
  const forest = new THREE.InstancedMesh(new THREE.ConeGeometry(1, 1, 6), pbr('#142739', { rough: 1 }), 180);
  const pine = new THREE.Object3D();
  for (let i = 0; i < 60; i++) {
    const x = i * .34 - 10, h = 1.7 + Math.sin(i * 7.36) * .58;
    const y = 3.6 + Math.cos(x * .55) * .8 - .16 * x;
    for (let j = 0; j < 3; j++) {
      const width = h * (.26 - j * .054);
      pine.position.set(x, y + j * h * .22, -4.6 + Math.sin(i * 5) * .28);
      pine.scale.set(width, h * .76, width); pine.updateMatrix();
      forest.setMatrixAt(i * 3 + j, pine.matrix);
    }
  }
  const foothills = [];
  for (let i = 0; i <= 30; i++) {
    const x = i * .68 - 10;
    foothills.push([x, 3.55 + Math.cos(x * .55) * .8 - .16 * x]);
  }
  v.scene.add(forest, new THREE.Mesh(makeMountainLayer(foothills, .2, -4.95), forest.material));
  v.scene.add(hillGroup);

  // Quarry Pit: a stone bin on the rock shelf beside the cottage, its back against the cliff
  pitGroup = new THREE.Group();
  const timberMat = pbr('#6b482e', { rough: 0.8, metal: 0.05 });
  const stoneWallMat = pbr('#485164', { rough: 0.86, metal: 0.08 });
  const cliffButtressMat = pbr('#262c3d', { rough: 0.94 });
  pitRingMat = pbr('#3ef0d4', { glow: 2.3, rough: 0.25 });
  beaconMat = pbr('#ffae48', { glow: 2.5, rough: 0.2 });

  // Back wall of the bin, against the cliff, so it reads as a basin and not a ledge
  const pitBack = new THREE.Mesh(rbox(2.0, 1.05, 0.3, 0.05), stoneWallMat);
  pitBack.position.set(4.86, 3.32, -1.2);
  pitBack.castShadow = pitBack.receiveShadow = true;
  pitGroup.add(pitBack);

  // Glowing floor inside the bin
  const pitGlowFloor = new THREE.Mesh(rbox(1.74, 0.08, 2.3, 0.02), pitRingMat);
  pitGlowFloor.position.set(4.86, PIT.floor + 0.04, 0);
  pitGroup.add(pitGlowFloor);

  // Low front wall (towards the camera) with a glowing rim, low enough to see a caught boulder
  const pitFront = new THREE.Mesh(rbox(1.9, 0.42, 0.2, 0.04), stoneWallMat);
  pitFront.position.set(4.86, PIT.floor + 0.21, 1.22);
  pitFront.castShadow = pitFront.receiveShadow = true;
  pitGroup.add(pitFront);
  const glowBar = new THREE.Mesh(rbox(1.9, 0.07, 0.12, 0.02), pitRingMat);
  glowBar.position.set(4.86, PIT.floor + 0.45, 1.26);
  pitGroup.add(glowBar);

  // Glowing front lip of the bin: what a thrown boulder has to clear
  const glowLip = new THREE.Mesh(rbox(0.26, 0.08, 2.5, 0.02), pitRingMat);
  glowLip.position.set(3.86, PIT.lip + 0.04, 0);
  pitGroup.add(glowLip);
  const rimPost = new THREE.Mesh(rbox(0.22, 0.5, 0.22, 0.03), timberMat);
  rimPost.position.set(3.86, PIT.lip + 0.25, -1.16);
  pitGroup.add(rimPost);

  // Stripes on the cliff behind the bin: the backboard a long throw bounces down from
  for (const cy of [3.75, 4.3, 4.85]) {
    const stripe = new THREE.Mesh(rbox(0.08, 0.14, 1.05, 0.02), pitRingMat);
    stripe.position.set(5.74 + (cy - 2.9) * 0.04, cy, 0.05);
    pitGroup.add(stripe);
  }

  // Spawn chute frame & ember brazier (top-left)
  const chuteBase = new THREE.Mesh(rbox(1.5, 0.22, 2.35, 0.04), timberMat);
  chuteBase.position.set(-5.05, 7.58, 0);
  chuteBase.rotation.z = -0.34;
  pitGroup.add(chuteBase);
  const brazier = new THREE.Mesh(rbox(0.46, 0.26, 0.46, 0.05), stoneWallMat);
  brazier.position.set(-4.88, 7.58, 0.88);
  pitGroup.add(brazier);
  const ember = new THREE.Mesh(new THREE.OctahedronGeometry(0.18, 0), beaconMat);
  ember.position.set(-4.88, 7.84, 0.88);
  pitGroup.add(ember);

  v.scene.add(pitGroup);

  // Prepare all game 3D assets via gs.models.generate.prepare() inside setup() (runs during loading)
  templates = generate.prepare([
    'a black boulder',
    'a wooden log',
    'a wooden barrel',
    'a wooden cottage',
    'a mossy rock',
    'a pine tree',
    'a paper lantern',
    'a stone boulder',
  ], { seed: 19 });

  // Place Cottage from generated template[3] on bottom-right valley terrace
  cottageGroup = templates[3].clone();
  _box.setFromObject(cottageGroup);
  _box.getSize(_sz);
  const cotScale = 1.52 / Math.max(0.1, _sz.y);
  cottageGroup.scale.setScalar(cotScale);
  cottageGroup.updateMatrixWorld(true);
  _box.setFromObject(cottageGroup);
  cottageGroup.position.set(COTTAGE_POS.x, COTTAGE_POS.y - _box.min.y, COTTAGE_POS.z);
  cottageGroup.rotation.y = -0.26;
  cottageGroup.traverse((o) => {
    if (o.isMesh) {
      o.castShadow = true;
      o.receiveShadow = true;
      o.userData.noBatch = true;
    }
  });
  // Warm cottage porch & window glow
  const porchGlow = new THREE.Mesh(new THREE.SphereGeometry(0.16, 10, 8), beaconMat);
  porchGlow.position.set(-0.85, 0.85, 0.82);
  porchGlow.userData.noBatch = true;
  cottageGroup.add(porchGlow);
  const winGlow = new THREE.Mesh(rbox(0.55, 0.34, 0.1, 0.02), beaconMat);
  winGlow.position.set(0.05, 0.7, 0.94);
  winGlow.userData.noBatch = true;
  cottageGroup.add(winGlow);
  v.scene.add(cottageGroup);

  // Hidden miniature hazard swatches inside the solid hill so all generated hazard shaders compile at load
  for (const [idx, sc] of [[0, 0.06], [1, 0.05], [2, 0.05], [7, 0.05]]) {
    const sw = templates[idx].clone();
    sw.scale.setScalar(sc);
    sw.position.set(0, 1.4, -0.4);
    sw.traverse((o) => {
      if (o.isMesh) { o.frustumCulled = false; o.castShadow = true; o.receiveShadow = true; }
    });
    v.scene.add(sw);
  }

  // Set-dressing pines (2 trees keep triangles under low-phone 150k budget), mossy rocks & lanterns
  const treeTpl = templates[5];
  const treeSpots = [
    [-3.7, 6.8, -2.0, 2.05],
    [6.35, 5.1, -1.9, 1.95],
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
  for (const [rx, ry, rz, rs] of [[-3.4, 6.4, -1.35, 0.85], [-1.0, 4.4, -1.35, 0.95], [1.4, 2.0, -1.35, 0.75]]) {
    const rk = rockTpl.clone();
    rk.scale.setScalar(rs);
    rk.position.set(rx, ry, rz);
    rk.rotation.set(0.1, rx, 0.15);
    v.scene.add(rk);
  }

  const lanternTpl = templates[6];
  for (const [lx, ly, lz] of [[2.05, 2.25, 0.92], [3.86, PIT.lip + 0.62, -1.16]]) {
    const ln = lanternTpl.clone();
    ln.scale.setScalar(0.54);
    ln.position.set(lx, ly, lz);
    v.scene.add(ln);
  }
}

function setup() {
  _ndc = new THREE.Vector3(); _rayDir = new THREE.Vector3(); _box = new THREE.Box3();
  _sz = new THREE.Vector3(); _ctr = new THREE.Vector3(); _v1 = new THREE.Vector3();
  fuseGeo = new THREE.OctahedronGeometry(0.14, 0);
  v = new HDView({ bg: '#181d38', fog: 0.012, env: 0.58, sky: '#ff8e58', ground: '#24223a', amb: 0.4, fov: 42 });
  v.lampLights(14);
  light = sun('#ff9f58', 3.4, 22, [-0.65, 0.55, 0.52]);
  light.softShadows(2.2);
  v.scene.add(light, light.target);
  v.onTier((T) => light.setTier(T));

  sky = new Sky(v, { time: 18.55, speed: 0, clouds: 0.3, stars: 260, light: false, sun: light });
  sky.update(0);

  buildEnvironment();

  fx = new Particles3D(v.scene);
  sparks = new Particles(v, { max: 180, additive: true });
  rubble = new Rubble(v.scene, { max: 20, life: 2.2, shrink: 0.65 });

  fx.smoke(smokePos, { size: 0.48, color: '#9ca8bd' });
  fx.boom({ x: 0, y: -4, z: -2 }, { size: 0.4 });
  sparks.emit({ x: 0, y: -4, z: -2, vx: 0, vy: 1, vz: 0, life: 0.1, size: 0.08, col: [2, 1.5, 0.6] });
  fitCamera();
}

function make(api) {
  const feel = new Feel();
  const ready = new Ready({ eat: false });

  const K = gs.tweak('Feel', {
    gravity: [15.5, 10, 26, 'downhill gravity (metres a second squared)'],
    boulderSpeed: [3.3, 1.5, 7, 'starting downhill push on each hazard'],
    inkMax: [120, 60, 180, 'full chalk ink meter'],
    inkPerWave: [55, 20, 100, 'chalk ink refilled each new wave'],
    inkPerMetre: [6.5, 4, 16, 'chalk ink spent per metre drawn'],
    waveSeconds: [16, 8, 24, 'seconds between escalating waves'],
    spawnGap: [4.4, 1.5, 6.0, 'base seconds between rolling hazards'],
    pieceBounce: [0.74, 0.2, 1.1, 'how lively drawn chalk pieces bounce hazards'],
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
  let busyFlash = 0;
  let pieceSeq = 0;
  let inFlight = 0;
  let pendingPair = 0;

  let cachedWave = -1;
  let waveLabel = 'WAVE 1';
  let cachedInkPct = -1;
  let inkLabel = 'CHALK INK  100%';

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
    const sa = api.scoreArea();
    let [sx, sy] = v.toScreen(wx, wy, 0.4);
    sx = clamp(sx, 78, W - 78);
    sy = clamp(sy, sa.bottom + 26, H - 72);

    // Keep popups clear of the QUARRY PIT label
    const [pitX, pitY] = v.toScreen(PIT_LABEL.x, PIT_LABEL.y, 0.2);
    const labelX = clamp(pitX, 46, W - 46);
    const labelY = clamp(pitY, sa.bottom + 24, H - 64);
    if (Math.abs(sx - labelX) < 62 && Math.abs(sy - labelY) < 22) {
      sy = labelY - 26;
      if (sy < sa.bottom + 24) {
        sy = labelY + 24;
        sx = clamp(labelX - 66, 54, W - 54);
      }
    }

    // Separate vertically from existing popups until clear
    for (let pass = 0; pass < 4; pass++) {
      let moved = false;
      for (let i = 0; i < popups.length; i++) {
        if (Math.abs(popups[i].x - sx) < 88 && Math.abs(popups[i].y - sy) < 20) {
          sy = Math.max(sa.bottom + 24, sy - 22);
          moved = true;
        }
      }
      if (!moved) break;
    }

    popups.push({ x: sx, y: sy, text, color, scale, life: 1.05, maxLife: 1.05 });
  }

  function screenToPlane(sx, sy, out) {
    _ndc.set((sx / W) * 2 - 1, -(sy / H) * 2 + 1, 0.5);
    _ndc.unproject(v.cam);
    _rayDir.copy(_ndc).sub(v.cam.position).normalize();
    const denom = Math.abs(_rayDir.z) > 1e-5 ? _rayDir.z : -1e-5;
    const dist = -v.cam.position.z / denom;
    out.set(
      clamp(v.cam.position.x + _rayDir.x * dist, -5.85, 5.75),
      clamp(v.cam.position.y + _rayDir.y * dist, 0.6, 8.6),
      0,
    );
    return out;
  }

  function inForbiddenZone(wx, wy) {
    // Prevent drawing inside the cottage body, inside the rock shelf under the pit, or inside the right cliff
    if (wx > 1.95 && wx < 3.45 && wy < 3.0) return true;
    if (wx > 3.75 && wy < PIT.floor - 0.05) return true;
    if (wx > 5.75 && wy < 5.35) return true;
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

  // Generated piece geometry is unique per drawing: free it on removal (materials are shared, keep them).
  // Hazard meshes are template clones sharing geometry, so they are only removed from the scene.
  function disposePiece(p) { p.group?.traverse((o) => { if (o.isMesh) o.geometry?.dispose(); }); }

  function removeHazard(h) {
    if (h.dead) return;
    h.dead = true;
    if (h.body) world.remove(h.body);
    if (h.mesh) v.scene.remove(h.mesh);
  }

  function setPieceMaterial(piece, mat) {
    piece.group.traverse((o) => {
      if (o.isMesh) o.material = mat;
    });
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
    disposePiece(p);   // shatter fragments have their own geometry (Rubble disposes those)
    const idx = pieces.indexOf(p);
    if (idx >= 0) pieces.splice(idx, 1);
  }

  function buildWorld() {
    if (world) world.free();
    world = new World3D({ gravity: -K.gravity, smooth: true });

    world.ground(hillColliderMesh, { friction: 0.28, bounce: 0.22, tag: 'hill', sound: 'stone' });
    world.ground(pitGroup, { friction: 0.45, bounce: 0.2, tag: 'pit', sound: 'stone' });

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
    const mult = clamp(h.distinctPieces.size, 1, 3);
    const pts = (h.kind === 'barrel' ? 10 : 7) * mult;
    score += pts;
    api.score(score);
    ink = Math.min(K.inkMax, ink + 6);
    const pos = h.body.pos;
    emitSparks(pos.x, pos.y, pos.z, 0.6, 2.8, 2.4, 26);
    fx.boom(pos, { size: 0.75 });
    v.flash(pos.x, pos.y, 0.4, { col: '#3ef0d4', i: 10, reach: 7, life: 0.25 });
    const [sx, sy] = v.toScreen(pos.x, pos.y + 0.4, 0);
    feel.coin(sx, sy, { color: '#68ffe8', text: '', pitch: 1 + Math.min(0.6, mult * 0.12) });
    addPopup(pos.x, pos.y + 0.85, mult > 1 ? `${label} +${pts} (${mult}×!)` : `${label} +${pts}`, '#68ffe8', 1.15);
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
    const mult = clamp(h.distinctPieces.size, 1, 3);
    const pts = 8 * mult;
    score += pts;
    api.score(score);
    addPopup(p.x, p.y + 0.75, `BARREL BLAST +${pts}`, '#ff9850', 1.15);
    const mainMesh = h.mesh.children[0]?.children?.[0] || h.mesh.children[0];
    if (mainMesh && mainMesh.isMesh) {
      mainMesh.updateMatrixWorld(true);
      const frags = shatter(mainMesh, { pieces: 6, at: p, inside: mainMesh.material, world, push: 5.0 });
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
      const lastT = h.hitTimes.get(piece.id) ?? -9;
      const countHit = (t - lastT) >= 0.35;
      if (countHit) {
        h.hitTimes.set(piece.id, t);
        piece.hits++;
      }
      piece.wobble = 0.28;
      const isNewPiece = !h.distinctPieces.has(piece.id);
      h.distinctPieces.add(piece.id);

      // Update damage visual telegraphing (pieces last 6 hits)
      if (countHit && piece.hits === 3) {
        setPieceMaterial(piece, matChalkCrack1);
        emitDust(cp.x, cp.y, cp.z, '#cfc5b0', 10);
        sounds.crack(1.05);
      } else if (countHit && piece.hits === 5) {
        setPieceMaterial(piece, matChalkCrack2);
        emitDust(cp.x, cp.y, cp.z, '#9e8d7c', 12);
        sounds.crack(0.78);
      }

      // Apply optional recognised bonus physics
      if (piece.bonus === 'bouncy' && speed > 2.2) {
        h.body.push(0.5, 4.6, 0);
        sounds.boing(1.1);
      } else if (piece.bonus === 'heavy' && speed > 4.2 && h.kind !== 'giant') {
        if (h.kind === 'barrel') { explodeBarrel(h, cp); return; }
        h.body.push(-2.2, 3.0, 0);
      }

      if (speed > 3.0) {
        emitDust(cp.x, cp.y, cp.z, '#f0e8d6', 8);
        emitSparks(cp.x, cp.y, cp.z, 2.8, 2.1, 0.8, 8);
        v.flash(cp.x, cp.y, 0.35, { col: '#ffe29a', i: 5, reach: 4, life: 0.14 });
        const [sx, sy] = v.toScreen(cp.x, cp.y, 0);
        feel.hit(sx, sy, { power: clamp(speed / 14, 0.15, 0.65) });
        sounds.hit(clamp(0.75 + speed * 0.04, 0.75, 1.35));
      }

      // Ricochet chain feedback when hitting a 2nd-3rd distinct piece
      if (isNewPiece && h.distinctPieces.size >= 2 && h.distinctPieces.size <= 3 && speed > 2.4) {
        score += 2;
        api.score(score);
        addPopup(cp.x, cp.y + 0.65, `${h.distinctPieces.size}× CHAIN +2`, '#ffe878', 1.0);
        sounds.combo(1 + h.distinctPieces.size * 0.1);
      }

      // Near-miss slow-mo when deflecting a hazard right in front of the cottage
      if (cp.x > 1.35 && cp.x < 2.6 && cp.y < 2.6 && h.nearMissReady && speed > 2.8) {
        h.nearMissReady = false;
        slowMo = 0.36;
        score += 3;
        api.score(score);
        addPopup(cp.x, cp.y + 0.75, 'CLOSE SAVE +3', '#ffd858', 1.2);
        sounds.star(1.1);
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
      emitDust(cp.x, cp.y, cp.z, h.kind === 'snowball' ? '#e8f4ff' : '#7a756c', 6);
      sounds.thud(clamp(0.8 + speed * 0.03, 0.75, 1.3));
    }
  }

  function spawnHazard(kindOverride = null) {
    if (hazards.length >= 9) return;
    let kind = kindOverride;
    if (!kind) {
      const r = Math.random();
      if (wave <= 2) kind = 'boulder';
      else if (wave === 3) kind = r < 0.55 ? 'boulder' : 'log';
      else if (wave === 4) kind = r < 0.36 ? 'boulder' : r < 0.7 ? 'log' : 'barrel';
      else kind = r < 0.22 ? 'giant' : r < 0.48 ? 'boulder' : r < 0.7 ? 'log' : r < 0.86 ? 'barrel' : 'snowball';
    }

    let mesh, body, baseR = 0.58;
    const sx = SPAWN_POS.x + rnd(-0.2, 0.2);
    const sy = SPAWN_POS.y + rnd(0, 0.3);

    if (kind === 'log') {
      mesh = new THREE.Group();
      const tpl = templates[1].clone();
      tpl.rotation.y = Math.PI / 2;
      tpl.scale.setScalar(1.22);
      tpl.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
      mesh.add(tpl);
      mesh.position.set(sx, sy, 0);
      v.scene.add(mesh);
      body = world.capsule(mesh, 0.38, 1.22, {
        density: 1.5,
        friction: 0.42,
        bounce: 0.58,
        vel: { x: K.boulderSpeed * 1.15, y: -0.4, z: 0 },
        tag: 'hazard',
        sound: 'wood',
      });
      body.setSpin(0, 0, -4.5);
    } else if (kind === 'barrel') {
      mesh = new THREE.Group();
      const tpl = templates[2].clone();
      tpl.scale.setScalar(1.0);
      tpl.traverse((o) => {
        if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; }
      });
      mesh.add(tpl);
      // Small glowing fuse spark on barrel top while keeping full generated wood/iron hoops look
      const fuse = new THREE.Mesh(fuseGeo, matBarrelFuse);
      fuse.position.set(0, 0.52, 0);
      mesh.add(fuse);
      mesh.position.set(sx, sy, 0);
      v.scene.add(mesh);
      body = world.hull(mesh, {
        density: 1.7,
        friction: 0.35,
        bounce: 0.4,
        vel: { x: K.boulderSpeed * 1.05, y: -0.5, z: 0 },
        tag: 'hazard',
        sound: 'wood',
      });
      body.setSpin(0, 0, -3.5);
    } else if (kind === 'snowball') {
      baseR = 0.42;
      mesh = templates[7].clone();
      _box.setFromObject(mesh);
      _box.getSize(_sz);
      const sc = (baseR * 2) / Math.max(0.1, Math.max(_sz.x, _sz.y, _sz.z));
      mesh.scale.setScalar(sc);
      mesh.traverse((o) => {
        if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; o.material = matSnow; }
      });
      mesh.position.set(sx, sy, 0);
      v.scene.add(mesh);
      body = world.ball(mesh, baseR, {
        density: 1.25,
        friction: 0.32,
        bounce: 0.3,
        vel: { x: K.boulderSpeed * 0.92, y: -0.2, z: 0 },
        tag: 'hazard',
        sound: 'snow',
      });
    } else {
      const isGiant = kind === 'giant';
      baseR = isGiant ? 0.8 : 0.58;
      mesh = templates[0].clone();
      _box.setFromObject(mesh);
      _box.getSize(_sz);
      const sc = (baseR * 2) / Math.max(0.1, Math.max(_sz.x, _sz.y, _sz.z));
      mesh.scale.setScalar(sc);
      mesh.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
      mesh.position.set(sx, sy, 0);
      v.scene.add(mesh);
      body = world.ball(mesh, baseR, {
        density: isGiant ? 3.0 : 2.1,
        friction: 0.32,
        bounce: isGiant ? 0.25 : 0.34,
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
      distinctPieces: new Set(),
      hitTimes: new Map(),
      dead: false,
    };
    body.owner = haz;
    hazards.push(haz);

    v.flash(sx, sy, 0.4, { col: '#ff7038', i: 6, reach: 5, life: 0.18 });
    emitDust(sx, sy, 0, '#9aa2b0', 7);
    sounds.tock(0.75);
  }

  function classifyBonus(label, thing) {
    const f = fits(thing);
    const l = String(label || '').toLowerCase();
    if (/(bowl|cup|bucket|boat|hat|pan|basket|pot|mug)/.test(l)) return 'catcher';
    if (/(shield|wheel|drum|umbrella|ring)/.test(l) || (f.body?.bounce || 0) > 0.5) return 'bouncy';
    if (/(anvil|hammer|ladder|crate|bridge|bench|table|fence)/.test(l) || f.sound === 'metal') return 'heavy';
    return 'solid';
  }

  function finalizePiece(gen, rawStrokes, pendingItem, cx, cy, bw, bh) {
    if (gen !== roundGen) return;
    inFlight++;
    const seed = ++pieceSeq * 37 + 11;
    const span = clamp(Math.max(bw, bh), 0.72, 4.2);

    // Optional recognition bonus only when very confident (>= 0.85) and on hillside whitelist;
    // NEVER replaces the player's own drawn shape!
    let bonusLabel = null;
    try {
      const picks = generate.choices(rawStrokes, { n: 2 });
      const top = picks && picks[0];
      if (top && !top.freeform && (top.confidence ?? 0) >= 0.85) {
        const clean = String(top.label || '').toLowerCase().trim();
        if (BONUS_LABELS.has(clean)) bonusLabel = clean;
      }
    } catch (_) {
      bonusLabel = null;
    }

    // ALWAYS generate the player's exact freeform stroke shape
    generate.make(rawStrokes, {
      mode: 'freeform',
      shape: 'flat',
      seed,
      targetSize: span,
      depth: 0.34,
      anchor: 'center',
      stuff: 'stone',
    }).then((piece) => {
      inFlight = Math.max(0, inFlight - 1);
      const pIdx = pendingStrokes.indexOf(pendingItem);
      if (pIdx >= 0) pendingStrokes.splice(pIdx, 1);

      if (gen !== roundGen || !world || !world.world) return;

      const bonus = bonusLabel ? classifyBonus(bonusLabel, piece) : 'none';
      const baseMat = bonus === 'catcher'
        ? matChalkTeal
        : bonus === 'bouncy'
          ? matChalkGold
          : bonus === 'heavy'
            ? matChalkAmber
            : matChalkPlain;

      // Apply glowing chalk material so player shapes stand out sharply from dark hazards
      piece.traverse((o) => {
        if (o.isMesh) {
          o.material = baseMat;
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

      // Keep exact stroke shape, size, and orientation while spanning the 2.5D rolling lane
      const kXY = clamp(Math.max(bw, bh, 0.55) / Math.max(gx, gy), 0.5, 2.5);
      const sz = clamp(2.12 / gz, 1.0, 12.0);
      piece.scale.set(kXY, kXY, sz);
      piece.position.set(cx, cy, 0);
      piece.updateMatrixWorld(true);

      _box.setFromObject(piece);
      _box.getCenter(_ctr);
      piece.position.x += cx - _ctr.x;
      piece.position.y += cy - _ctr.y;
      piece.position.z += 0 - _ctr.z;
      piece.updateMatrixWorld(true);

      const bounce = bonus === 'bouncy' ? Math.min(1.15, K.pieceBounce * 1.45) : K.pieceBounce;
      const friction = bonus === 'catcher' ? 0.85 : 0.35;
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
        pos: { x: piece.position.x, y: piece.position.y, z: 0 },
        targetScale: { x: kXY, y: kXY, z: sz },
        popT: 0,
        hits: 0,
        wobble: 0,
        bonus,
        dead: false,
      };
      body.owner = entry;
      pieces.push(entry);

      piece.scale.set(kXY * 0.25, kXY * 0.25, sz * 0.25);

      emitDust(cx, cy, 0.2, bonus === 'none' ? '#fff4d4' : '#ffe696', 14);
      emitSparks(cx, cy, 0.3, bonus === 'catcher' ? 0.6 : 2.6, 2.1, bonus === 'catcher' ? 2.4 : 0.7, 12);
      v.flash(cx, cy, 0.45, { col: bonus === 'catcher' ? '#4ae0c8' : '#ffdca0', i: 7, reach: 5.5, life: 0.2 });
      const [sx2d, sy2d] = v.toScreen(cx, cy, 0);
      feel.land(sx2d, sy2d, bonus !== 'none' ? 0.85 : 0.45);
      haptic(bonus !== 'none' ? 'medium' : 'light');

      if (bonus !== 'none') {
        ink = Math.min(K.inkMax, ink + 12);
        const tag = bonus === 'catcher' ? 'CATCHER' : bonus === 'bouncy' ? 'BOUNCER' : bonus === 'heavy' ? 'FORTIFIED' : 'BONUS';
        addPopup(cx, cy + 0.65, `${bonusLabel.toUpperCase()}! ${tag} +12 INK`, '#ffe878', 1.05);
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
      feel.clear();
      ready.reset();

      for (const h of hazards) { if (h.mesh) v.scene.remove(h.mesh); }
      hazards.length = 0;
      for (const p of pieces) { if (p.group) { v.scene.remove(p.group); disposePiece(p); } }
      pieces.length = 0;
      pendingStrokes.length = 0;
      popups.length = 0;
      rubble.clear();
      sparks.clear();
      fx.clear();
      fx.smoke(smokePos, { size: 0.48, color: '#9ca8bd' });
      v.flash(0, 1.4, -0.4, { col: '#ffe0a0', i: 0.05, reach: 0.5, life: 0.2 });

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
      busyFlash = 0;
      pieceSeq = 0;
      inFlight = 0;
      pendingPair = 0;
      cachedWave = -1;
      cachedInkPct = -1;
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
      if (busyFlash > 0) busyFlash = Math.max(0, busyFlash - dt);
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

      let stepDt = dt;
      if (slowMo > 0) {
        slowMo = Math.max(0, slowMo - dt);
        const k = 0.35 + 0.65 * (1 - slowMo / 0.36);
        stepDt = dt * k;
      }

      world.step(stepDt);
      rubble.update(stepDt);
      fx.update(stepDt);
      sparks.update(stepDt);

      // Animate piece pop-in scales & impact/critical damage wobble
      for (let i = 0; i < pieces.length; i++) {
        const p = pieces[i];
        if (p.popT < 1) {
          p.popT = Math.min(1, p.popT + dt * 6.5);
          const e = 1 + Math.sin(p.popT * Math.PI) * 0.14 * (1 - p.popT);
          const s = (0.25 + 0.75 * p.popT) * e;
          p.group.scale.set(p.targetScale.x * s, p.targetScale.y * s, p.targetScale.z * s);
        }
        if (p.wobble > 0 || p.hits >= 4) {
          if (p.wobble > 0) p.wobble = Math.max(0, p.wobble - dt);
          const amp = p.wobble > 0 ? Math.sin(t * 62) * p.wobble * 0.22 : Math.sin(t * 40 + p.id) * 0.025;
          p.group.position.x = p.pos.x + amp;
          p.group.position.y = p.pos.y + Math.abs(amp) * 0.4;
        } else {
          p.group.position.x = p.pos.x;
          p.group.position.y = p.pos.y;
        }
      }

      // Escalating wave timer
      waveTimer += stepDt;
      if (waveTimer >= K.waveSeconds) {
        waveTimer -= K.waveSeconds;
        wave++;
        ink = Math.min(K.inkMax, ink + K.inkPerWave);
        addPopup(-0.8, 5.8, `WAVE ${wave} · +INK`, '#9cf8ff', 1.2);
        sounds.levelup();
      }

      // Spawner cadence eases waves 1-2, then ramps steadily from wave 3 onward
      spawnTimer -= stepDt;
      if (spawnTimer <= 0) {
        spawnHazard();
        if (wave >= 5 && Math.random() < 0.38) pendingPair = 0.85;
        const waveFactor = wave === 1 ? 1.18 : wave === 2 ? 1.05 : wave === 3 ? 0.92 : Math.max(0.6, 1 - (wave - 1) * 0.08);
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

        if (Math.abs(pos.z) > 0.18 || Math.abs(vel.z) > 0.5) {
          h.body.push(0, 0, -pos.z * 0.35 - vel.z * 0.25);
        }

        if (h.kind === 'snowball' && h.radius < 0.88 && spd > 0.8) {
          const newR = Math.min(0.88, h.radius + spd * stepDt * 0.044);
          if (newR - h.radius > 0.008) {
            h.radius = newR;
            h.mesh.scale.setScalar(h.baseScale * (newR / h.baseR));
            if (typeof h.body.collider.setRadius === 'function') h.body.collider.setRadius(newR);
          }
          if ((h.age * 12 | 0) % 4 === 0 && Math.random() < 0.3) {
            emitDust(pos.x, pos.y - newR * 0.7, 0, '#eef5ff', 2);
          }
        }

        // 1) Quarry Pit catch: inside the bin's walls, no higher than just over its lip
        if (pos.x > PIT.x0 && pos.x < PIT.x1 && pos.y > PIT.floor - 0.3 && pos.y < PIT.lip + h.radius * 0.6) {
          scoreHazardPit(h, 'QUARRY CATCH');
          hazards.splice(i, 1);
          continue;
        }

        // 2) West Gorge drop (bounced back off left edge)
        if (pos.x < -6.3 && pos.y < 7.2) {
          scoreHazardPit(h, 'CLIFF DEFLECT');
          hazards.splice(i, 1);
          continue;
        }

        // 3) Cottage impact (lower valley terrace in front of pit)
        if (pos.x >= 1.98 && pos.x <= 3.45 && pos.y < 2.98) {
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
          const [sx, sy] = v.toScreen(COTTAGE_POS.x, COTTAGE_POS.y + 0.7, 0);
          feel.hurt(sx, sy);
          haptic('heavy');
          addPopup(COTTAGE_POS.x - 0.5, COTTAGE_POS.y + 1.5, 'COTTAGE HIT!', '#ff6868', 1.15);
          if (hearts <= 0) {
            feel.lose();
            api.over();
            return;
          }
          continue;
        }

        // 4) Trapped / stopped hazard anywhere else on slope (scores less than steering to Quarry Pit)
        if (spd < 0.55 && pos.x < 1.98) {
          h.stall += stepDt;
          if (h.stall >= 2.1) {
            const caughtByCatcher = pieces.some((p) => p.bonus === 'catcher' && Math.hypot(p.pos.x - pos.x, p.pos.y - pos.y) < 1.8);
            const pts = caughtByCatcher ? 5 : 2;
            score += pts;
            api.score(score);
            emitDust(pos.x, pos.y, 0, '#d8d2c4', 10);
            emitSparks(pos.x, pos.y, 0, 2.5, 2.0, 0.7, 12);
            addPopup(pos.x, pos.y + 0.6, caughtByCatcher ? `CAUGHT! +${pts}` : `STOPPED +${pts}`, '#ffe57a', 1.0);
            sounds.coin(0.92);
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
        p.y -= 26 * dt;
        if (p.life <= 0) popups.splice(i, 1);
      }

      lamps[2].i = spawnTimer < 0.75 ? 11.0 : 6.0;
      lamps[0].i = cottageHurt > 0 ? 13.0 : 9.5;
    },

    draw(c) {
      v.placeLamps(lamps, 0, 3.8, 0, t);
      feel.begin(c);
      v.render(c, W, H);
      feel.end(c, W, H);

      const sa = api.scoreArea();
      const waveNow = wave;
      if (waveNow !== cachedWave) { cachedWave = waveNow; waveLabel = 'WAVE ' + waveNow; }
      const inkPct = Math.round((ink / K.inkMax) * 100);
      if (inkPct !== cachedInkPct) { cachedInkPct = inkPct; inkLabel = 'CHALK INK  ' + inkPct + '%'; }

      // Draw pending (generating) ink strokes with pulsing alpha (no save/restore per item)
      if (pendingStrokes.length > 0) {
        c.globalAlpha = 0.55 + 0.45 * Math.sin(t * 18);
        for (let i = 0; i < pendingStrokes.length; i++) {
          pendingStrokes[i].ink.draw(c, { color: '#ffe88a' });
        }
        c.globalAlpha = 1;
      }

      // Draw active finger ink line without expensive shadowBlur
      if (liveInk) {
        liveInk.draw(c, { color: '#fff7d6' });
      }

      c.save();

      // Small-font labels batched together (FONT_SM set once)
      c.font = FONT_SM;
      c.textAlign = 'center';
      const [pitX, pitY] = v.toScreen(PIT_LABEL.x, PIT_LABEL.y, 0.2);
      c.fillStyle = '#68ffe8ee';
      c.fillText('QUARRY PIT', clamp(pitX, 46, W - 46), clamp(pitY, sa.bottom + 24, H - 64));

      const barW = Math.min(188, W - 44);
      const barH = 12;
      const barX = (W - barW) * 0.5;
      const barY = H - 28;
      c.fillStyle = busyFlash > 0 ? '#ffd060' : '#ffffffdd';
      c.fillText(busyFlash > 0 ? 'SHAPING CHALK...' : inkLabel, W * 0.5, barY - 8);

      const topY = 24;
      c.textAlign = 'right';
      c.fillStyle = '#ffffff99';
      c.fillText('PIECES', W - 12, topY - 5);

      // Popups batched (FONT_POP set once)
      if (popups.length > 0) {
        c.font = FONT_POP;
        c.textAlign = 'center';
        c.strokeStyle = '#121528cc';
        c.lineWidth = 3;
        for (let i = 0; i < popups.length; i++) {
          const p = popups[i];
          c.globalAlpha = clamp(p.life / p.maxLife, 0, 1);
          c.strokeText(p.text, p.x, p.y);
          c.fillStyle = p.color;
          c.fillText(p.text, p.x, p.y);
        }
        c.globalAlpha = 1;
      }

      // Top-left Hearts & Wave label (FONT_MD set once)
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
      c.font = FONT_MD;
      c.fillStyle = '#ffe59acc';
      c.fillText(waveLabel, 12, topY + 21);

      // Top-right Piece slots (max 6)
      for (let i = 0; i < MAX_PIECES; i++) {
        const px = W - 16 - (MAX_PIECES - 1 - i) * 11;
        c.fillStyle = i < pieces.length ? '#ffd26a' : '#ffffff2e';
        c.beginPath();
        c.arc(px, topY + 6, 3.6, 0, Math.PI * 2);
        c.fill();
      }

      // Bottom-center Chalk Ink meter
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

      c.restore();

      ready.draw(c, W, H, {
        text: 'Draw ramps & walls to steer boulders into the pit',
        size: 12,
        y: sa.bottom + 24,
      });
    },

    down(x, y, id) {
      ready.go();
      if (activePointerId !== null) return;
      if (inFlight >= MAX_PIECES) {
        busyFlash = 0.4;
        sounds.click();
        return;
      }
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
      const span = Math.max(bw, bh, 1e-4);

      // Snap nearly-closed loops so strokesToFreeformShapes reliably extrudes them into filled solid blocks
      const endDist = Math.hypot(pts[0].x - pts[pts.length - 1].x, pts[0].y - pts[pts.length - 1].y);
      if (pts.length >= 6 && endDist / span < 0.28 && endDist / span > 0.04) {
        pts.push({ x: pts[0].x, y: pts[0].y });
      }

      // Keep piece at the exact drawn location (even overlapping the hill)
      const pendingItem = { ink: finishedInk };
      pendingStrokes.push(pendingItem);
      finalizePiece(roundGen, [pts], pendingItem, cx, cy, bw, bh);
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
  goal: 90,
  hint: 'Draw on the hillside to turn your strokes solid and steer rolling boulders into the quarry pit.',
  creator: 'Rob',
  make,
};

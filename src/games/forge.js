// Forge: animals bring jobs to a little magic forge, the player types (or says, or draws) anything, and
// gs.models.generate makes that very thing. Whether it does the job is read from what the kits know about
// it (gs.models.fits: does it float, give light, weigh enough, burn, have a seat or wheels), never from its
// name, and a few jobs are played out with real physics (gs.physics3d). Anything that did a job goes on the shop's shelf,
// kept as its words and seed (a few bytes) and made again exactly as it was.
import gs from '../gamescroll.js';
const { Feel } = gs.effects;
const { Ready } = gs.rounds;
const { sounds } = gs.sound;
const { clamp, rnd } = gs.util;
const { HDView, pbr, rbox, sun, surface, speckle, THREE } = gs.hd;
const { Particles3D } = gs.fx3d;
const { World3D } = gs.physics3d;
const { generate, fits, bring, material, materials, prop, tree: plant } = gs.models;
const { Keyboard } = gs.ui;
const { Voice } = gs.hear;
const { Sky } = gs.sky;
const { Land, Wind } = gs.outdoors;
const { icon } = gs.icons;

let W = 300, H = 520;
const ROUND = 300;                      // seconds a round
const GOAL = 10;                        // jobs done in a round to win
const ANVIL = new THREE.Vector3(-0.95, 0, 1.35);
const WAIT = new THREE.Vector3(0.75, 0, 1.55);
const JOB = new THREE.Vector3(0, 0, -5);
const FONT = 'Rubik, sans-serif';
const SUN_TIME = 7.9, SUN_TILT = .75;  // the hour of the low sun (from the right, onto the shop's front), and how far it comes round towards the camera
// thick grass round the camera, by quality (none on low)
const MEADOW = {
  medium: { reach: 7, gap: .42, blades: 6, bends: 2, width: .045, spread: .24 },
  high: { reach: 9, gap: .32, blades: 8, width: .03, spread: .2 },
  ultra: { reach: 11, gap: .26, blades: 9, width: .026, spread: .19, stalks: 1 },
};
const smooth = (a, b, x) => { const k = clamp((x - a) / (b - a), 0, 1); return k * k * (3 - 2 * k); };

// The animals who come to the shop. Each is made once while the card loads (and kept on the phone after).
const CUSTOMERS = ['fox', 'rabbit', 'sheep', 'pig', 'duck', 'dog', 'bear', 'deer'];
// What a customer may also ask for (a bonus): the word has to be in what the player forged.
const LOOKS = [['red', 'something red'], ['blue', 'a blue one'], ['gold', 'something golden', 'golden'], ['pink', 'a pink one'],
  ['glowing', 'something glowing'], ['tiny', 'a tiny one'], ['giant', 'a giant one', 'huge', 'big'], ['camo', 'in camo'], ['stone', 'made of stone']];

// The jobs. pass(f, h): f is gs.models.fits(thing), h the thing's height in metres. Nothing here reads its name: what it
// does comes from what the kits know about it (floats, flies, gives light or heat, weighs, has a seat or wheels, its size).
const JOBS = [
  { id: 'river', ask: 'I need to cross the river!', pass: f => !!(f.body?.floats || f.drive?.with === 'Boat' || f.drive?.with === 'Hover' || f.drive?.with === 'Plane' || f.ride?.fly || f.words.flying || spans(f) || wades(f)),
    yes: 'Across!', no: 'It sank...', eg: 'a raft' },
  { id: 'cave', ask: "It's too dark in my cave!", pass: f => !!(f.light || f.fire || f.warm === 'fire'), yes: 'Light!', no: 'Still dark...', eg: 'a lantern' },
  { id: 'tent', ask: 'The wind keeps blowing my tent away!', pass: f => massOf(f) >= 15, yes: 'Heavy enough!', no: 'Too light!', eg: 'an anvil' },
  { id: 'tower', ask: 'Knock that crate tower over!', pass: null, yes: 'Down it goes!', no: 'It held...', eg: 'a cannonball' },
  { id: 'cold', ask: "Brrr! I'm so cold!", pass: f => !!(f.warm || f.fire || f.light?.flicker), yes: 'Toasty!', no: 'Still freezing...', eg: 'a campfire' },
  { id: 'apple', ask: 'I want that apple up in the tree!', pass: (f, h) => h >= 1.25 || (f.ride?.seat ?? 0) >= 1.25 || !!(f.ride?.fly || f.words.flying || f.words.bouncy || f.drive?.with === 'Hover') || standOn(f, h),
    yes: 'Got it!', no: "Can't reach...", eg: 'a ladder' },
  { id: 'sit', ask: 'My feet hurt. Somewhere to sit?', pass: f => !!f.sit, yes: 'Aaah, comfy.', no: 'Not a seat...', eg: 'a chair' },
  { id: 'wall', ask: 'Get me through this wall!', pass: f => !!(f.explodes || f.hold?.how === 'melee' || f.hold?.how === 'gun' || f.breaks?.power >= 2 && massOf(f) >= 60 || massOf(f) >= 75 && !f.body?.floats),
    yes: 'Smashed through!', no: 'Bonk.', eg: 'a hammer' },
  { id: 'market', ask: 'Can you get me to the market?', pass: f => !!(f.ride || f.drive || f.words.flying || f.parts?.some(p => p.part === 'wheels' || p.part === 'wheel')),
    yes: 'Off to market!', no: "It won't go...", eg: 'a bicycle' },
];
const RIVER = 3;                        // metres across the river: a thing at least this long lies across it as a bridge
const spans = f => Math.max(f.size.x, f.size.z) >= RIVER && f.size.y < Math.max(f.size.x, f.size.z);
const wades = f => !!f.ride && f.size.y >= 1.8;   // (a horse or an elephant walks across)
// something to climb on and jump from: a seat, or a thing wide and firm enough to stand on
const standOn = (f, h) => (f.sit?.height ?? 0) >= .4 || h >= .6 && Math.min(f.size.x, f.size.z) >= .45 && massOf(f) >= 3;
const massOf = f => f.body?.mass ?? f.drive?.mass ?? 0;

// Scene parts, made once (setup runs again on each loading pass; what it makes is kept by the kits)
let v, light, sky, land, wind, fx, world, molten, ember, furnaceGlow, sets, made, crates, bricks, apple, waterMat, rings, hammer, smokeAt, fireAt, torchAt, sparkle;

function setup() {
  // early morning: a low warm sun from the right, soft blue shade, a real sky with clouds, the forge's fire glowing in it
  v = new HDView({ bg: '#e3c39e', fog: .02, env: .6, sky: '#9fb6d3', ground: '#4a3a2a', amb: .4, fov: 46 });
  v.lampLights(8);
  v.look('golden hour', { sun: false });
  const ang = (SUN_TIME - 6) / 12 * Math.PI, sunDir = new THREE.Vector3(Math.cos(ang), Math.sin(ang), SUN_TILT).normalize();
  light = sun('#ffcf9a', 3, 16, sunDir.toArray()); light.softShadows(2); v.scene.add(light, light.target); v.onTier(T => light.setTier(T));
  sky = new Sky(v, { time: SUN_TIME, tilt: SUN_TILT, speed: 0, stars: 0, physical: true, clouds: .35, gap: .55, env: true, fog: false, light: false, sun: light });
  sky.update(0);
  const grass = surface(256, ({ col, h, size: S }) => {
    col.fillStyle = '#5d8a3c'; col.fillRect(0, 0, S, S); speckle(col, S, 1800, '#47712c', 1.6, .5); speckle(col, S, 900, '#7aa64e', 1.2, .45);
    h.fillStyle = '#808080'; h.fillRect(0, 0, S, S); speckle(h, S, 1400, '#a0a0a0', 1.2, .5);
  });
  wind = new Wind({ x: 1.4, z: .5, gust: .3, gustSize: 30, sway: .08, grass: .5 });
  const hills = (x, z) => { const k = smooth(13, 30, Math.hypot(x, z)); return k * (3 + 1.8 * Math.sin(x * .11 + 1) + 1.4 * Math.sin(z * .14 + 2)); };
  land = new Land({ kind: hills, size: 110, segments: 88, bumps: false, material: pbr('#ffffff', { tex: grass, rep: [44, 44], rough: .95 }) });
  land.wind = wind; land.object.position.y = -.03; v.scene.add(land.object);   // (its grass has a little real relief: kept under the lane, the river and the snow, which lie just over y = 0)
  const grassy = (x, z) => {   // (none on the lane, the market road, the river or under the shop)
    const lane = Math.abs(x) < 1.35 && z > -11.5 && z < 4.6, river = Math.abs(z - JOB.z) < 1.5 && Math.abs(x) < 6.2, shop = x < -.1 && x > -3.4 && z > -.4 && z < 1.3, job = Math.hypot(x - JOB.x, z - JOB.z) < 2.5;
    return lane || river || shop || job ? 0 : 1;
  };
  v.onTier(T => { land.meadow(false); const r = MEADOW[T?.name]; if (r) land.meadow({ ...r, height: .2, colours: ['#4f7a2c', '#6f9a3a', '#9aa648'], where: grassy }); });
  const dirt = material('dirt', { colour: '#8a6a48', repeat: [2, 2] }), lane = material('cobbles', { colour: '#b4a898', repeat: [3, 12] });
  const path = new THREE.Mesh(new THREE.PlaneGeometry(2.2, 9), lane); path.rotation.x = -Math.PI / 2; path.position.set(0, .006, -.6); path.receiveShadow = true; v.scene.add(path);
  // the forge: a stone furnace with a glowing mouth, a chimney, and the anvil
  const stone = material('stone', { colour: '#8a8580', repeat: [1, 1] }), brick = material('brick', { colour: '#9a5440', repeat: [1, 3] });
  const furnace = new THREE.Mesh(rbox(1.2, 1.1, 1, .08), stone); furnace.position.set(-1.95, .55, .55); furnace.castShadow = furnace.receiveShadow = true; v.scene.add(furnace);
  const chimney = new THREE.Mesh(rbox(.5, 3.1, .5, .05), brick); chimney.position.set(-2.1, 1.55, .35); chimney.castShadow = true; v.scene.add(chimney);
  furnaceGlow = pbr('#ff7a1e', { glow: 2.2, rough: .4 });
  const mouth = new THREE.Mesh(rbox(.6, .45, .06, .05), furnaceGlow); mouth.position.set(-1.95, .48, 1.06); v.scene.add(mouth);
  // what the forge pours: a glowing ingot while it works, and a molten skin over a new thing as it cools
  ember = new THREE.Mesh(rbox(.34, .1, .18, .03), pbr('#ffb040', { glow: 3, rough: .3 })); ember.visible = false; v.scene.add(ember);
  molten = pbr('#ff8a2a', { glow: 3.2, rough: .3, transparent: true, opacity: .9, depthWrite: false });
  const warm = new THREE.Mesh(new THREE.SphereGeometry(.02, 6, 4), molten); warm.position.set(-1.95, .3, .5); warm.frustumCulled = false; v.scene.add(warm);   // (its shader built under the loading screen)
  // the shop: four posts, a thatched roof, a plank wall behind the furnace, a lit sign, and what a smith keeps about
  const timber = material('wood', { colour: '#6a4a2c', repeat: [1, 2] }), planks = material('planks', { colour: '#7a5634', repeat: [3, 1] }), thatch = material('thatch', { colour: '#b8964e', repeat: [3, 2] });
  // (a lean-to against the plank wall: its front posts stand back, out of the way of the camera's look at the anvil)
  for (const [x, z, h] of [[-3.05, -.15, 2.6], [-.3, -.15, 2.6], [-3.05, .95, 2.2], [-.3, .95, 2.2]]) { const p = new THREE.Mesh(rbox(.14, h, .14, .03), timber); p.position.set(x, h / 2, z); shade(p); v.scene.add(p); }
  const beam = new THREE.Mesh(rbox(2.95, .14, .14, .03), timber); beam.position.set(-1.68, 2.2, .95); shade(beam); v.scene.add(beam);
  const roof = new THREE.Mesh(new THREE.BoxGeometry(3.4, .14, 1.75), thatch); roof.position.set(-1.68, 2.45, .45); roof.rotation.x = .3; shade(roof); v.scene.add(roof);
  const back = new THREE.Mesh(rbox(2.8, 2.2, .1, .02), planks); back.position.set(-1.68, 1.1, -.2); shade(back); v.scene.add(back);
  const board = gs.hd.sign(1.1, .3, (c, w, h) => {
    c.fillStyle = '#5a3a20'; c.fillRect(0, 0, w, h); c.strokeStyle = '#2e1c0e'; c.lineWidth = h * .08; c.strokeRect(h * .04, h * .04, w - h * .08, h - h * .08);
    c.fillStyle = '#ffd27a'; c.font = `800 ${h * .62}px ${FONT}`; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('FORGE', w / 2, h * .54);
  }, { colour: '#ffb060', glow: .5, i: .4, reach: 1.5 });
  board.position.set(-1.68, 1.95, 1.04); v.scene.add(board);
  const keep = (o, x, z, size, ry = 0) => { fitTo(o, size); standAt(o, x, 0, z); o.rotation.y = ry; shade(o); v.scene.add(o); return o; };
  keep(prop('barrel', { seed: 3 }), -1.05, .2, .7, .4);          // (the quench)
  keep(prop('crate', { seed: 5 }), -2.75, 1.7, .55, .3);
  keep(prop('hay', { seed: 2 }), 1.9, -.9, 1.1, .9);
  keep(prop('bucket', { seed: 4 }), -1.55, 1.6, .3);
  const lamp = keep(prop('torch', { seed: 1 }), -3.05, 1.08, .6);
  lamp.position.y += 1.1;
  { const b = boxOf(lamp); torchAt = { x: (b.min.x + b.max.x) / 2, y: b.max.y + .02, z: (b.min.z + b.max.z) / 2 }; }
  // a magic hammer that strikes the anvil by itself while the forge works
  hammer = new THREE.Group();
  const head = new THREE.Mesh(rbox(.26, .12, .12, .02), material('gunmetal', { colour: '#5a5e66' })), handle = new THREE.Mesh(new THREE.CylinderGeometry(.022, .026, .5, 8), timber);
  head.position.set(0, .5, 0); handle.position.set(0, .25, 0); hammer.add(head, handle); shade(hammer); v.scene.add(hammer);
  // the country: trees and bushes, flowers by the lane, a fence, hills far off
  const trees = /** @type {['oak' | 'pine' | 'bush', number, number, number][]} */ ([['oak', 3.4, -.6, 4.2], ['pine', -4.4, -2.6, 5.5], ['oak', 4.6, -6.5, 5], ['pine', -3.8, -8, 6], ['pine', 4.2, 3, 4.6], ['bush', 2.3, -2.6, 1.1], ['bush', -3.6, 2.4, 1], ['bush', 2.6, -7.8, 1.2]]);
  for (const [k, x, z, h] of trees) { const t = plant(k, { seed: (x * 7 + z * 3) | 0, height: h }); t.position.set(x, 0, z); shade(t); v.scene.add(t); }
  for (const [x, z] of [[1.4, 2.6], [-1.3, -2.8], [1.35, -3.4], [-1.4, 3.1]]) { const fl = plant('flowers', { seed: (x * 11 + z) | 0, height: .35 }); fl.position.set(x, 0, z); v.scene.add(fl); }
  for (let i = 0; i < 4; i++) { const fe = prop('fence', { seed: i }); fitTo(fe, 1.6); standAt(fe, 1.45, 0, 2.4 - i * 1.65); fe.rotation.y = Math.PI / 2; shade(fe); v.scene.add(fe); }
  smokeAt = { x: -2.1, y: 3.15, z: .35 }; fireAt = { x: -1.95, y: .4, z: 1.12 };
  fx = new Particles3D(v.scene);
  world = new World3D({ gravity: -9.81 });
  world.floor(0, { friction: .8, tag: 'ground' });

  made = generate.prepare([
    'an anvil', 'a crate', 'an oak tree', 'a market stall', 'an apple', 'a mossy rock', 'a wooden sign',
    ...CUSTOMERS.map(k => 'a ' + k),
  ], { seed: 7, place: false });
  const [anvil, crate, tree, stall, appleT, rock, sign] = made;
  const anv = anvil.clone(); fitTo(anv, .62); anv.position.copy(ANVIL); shade(anv); v.scene.add(anv);
  ANVIL.y = boxOf(anv).max.y;
  // the customers wait in the scene, hidden, so their shaders are built under the loading screen
  for (const c of made.slice(7)) { fitTo(c, .85); shade(c); c.visible = false; v.scene.add(c); }
  // and a hidden chip of every stuff the forge can pour, so what the player asks for draws without a hitch
  const chip = new THREE.BoxGeometry(.01, .01, .01);
  for (const n of materials) { const m = new THREE.Mesh(chip, material(n)); m.visible = false; m.castShadow = true; v.scene.add(m); }

  sets = {};
  const set = id => { const g = new THREE.Group(); g.position.copy(JOB); g.visible = false; v.scene.add(g); sets[id] = g; return g; };
  // the river: blue water across the path, rocks on its banks
  { const g = set('river');
    // (flowing: its little waves slide downstream; rings spread where things go in)
    const waves = surface(256, ({ col, h, size: S }) => {
      col.fillStyle = '#2f7fb4'; col.fillRect(0, 0, S, S); speckle(col, S, 260, '#3f93c6', 9, .35); speckle(col, S, 160, '#25689a', 7, .3);
      h.fillStyle = '#808080'; h.fillRect(0, 0, S, S); for (let i = 0; i < 70; i++) { h.fillStyle = i % 2 ? '#b0b0b0' : '#505050'; h.beginPath(); h.ellipse(rnd(0, S), rnd(0, S), rnd(10, 26), rnd(3, 7), 0, 0, Math.PI * 2); h.fill(); }
    });
    waterMat = pbr('#ffffff', { rough: .08, metal: .1, clear: 1, tex: waves, rep: [5, 1] }); waterMat.normalScale.set(.35, .35);
    rings = [];
    for (let i = 0; i < 5; i++) { const r = new THREE.Mesh(new THREE.RingGeometry(.8, 1, 32), new THREE.MeshBasicMaterial({ color: '#e8f6ff', transparent: true, opacity: 0, depthWrite: false })); r.rotation.x = -Math.PI / 2; r.position.y = .045; r.visible = false; r.frustumCulled = false; r.userData.t = 1; g.add(r); rings.push(r); }
    const water = new THREE.Mesh(new THREE.PlaneGeometry(12, 2.4), waterMat); water.rotation.x = -Math.PI / 2; water.position.set(0, .03, 0); water.receiveShadow = true; g.add(water);
    for (const [x, z, s] of [[-2.2, 1.35, .5], [1.9, 1.4, .4], [-1.4, -1.45, .45], [2.6, -1.35, .55]]) { const r = rock.clone(); fitTo(r, s); r.position.set(x, 0, z); r.rotation.y = x; shade(r); g.add(r); }
    // reeds along its banks and lilies on it
    for (const [x, z] of [[-3, 1.25], [2.9, 1.3], [-2.6, -1.3], [3.4, -1.25], [1.3, -1.35]]) { const r = plant('reeds', { seed: (x * 5) | 0, height: .8 }); r.position.set(x, 0, z); g.add(r); }
    for (const [x, z] of [[-1.9, .5], [2.2, -.4], [-3.4, -.6]]) { const l = plant('lily', { seed: (x * 3) | 0, height: .1 }); l.position.set(x, .035, z); g.add(l); } }
  // the cave: a mound of rock with a dark mouth
  { const g = set('cave');
    const hill = new THREE.Mesh(new THREE.SphereGeometry(2.2, 28, 16, 0, Math.PI * 2, 0, Math.PI / 2), material('stone', { colour: '#7a7068', repeat: [4, 2] })); hill.scale.set(1.2, .9, .8); hill.position.set(0, 0, -1.2); hill.castShadow = hill.receiveShadow = true; g.add(hill);
    for (const [x, z, sz] of [[-2.4, .4, .6], [2.3, .3, .5], [1.6, .9, .3]]) { const r = rock.clone(); fitTo(r, sz); r.position.set(x, 0, z); r.rotation.y = z * 4; shade(r); g.add(r); }
    const mouthC = new THREE.Mesh(new THREE.CircleGeometry(.75, 24, 0, Math.PI), pbr('#08070a', { rough: 1 })); mouthC.position.set(0, .02, .6); g.add(mouthC);
    g.userData.gems = [];
    for (const [x, y, c] of [[-.35, .35, '#7ee0ff'], [.3, .5, '#ff7ad8'], [.05, .2, '#ffe27a']]) {
      const gem = new THREE.Mesh(new THREE.OctahedronGeometry(.09, 0), pbr(c, { glow: 0, rough: .2, metal: .2 })); gem.position.set(x, y, .63); g.add(gem); g.userData.gems.push(gem);
    } }
  // the tent in the wind
  { const g = set('tent'), t = new THREE.Group(), sh = new THREE.Shape([new THREE.Vector2(-.75, 0), new THREE.Vector2(.75, 0), new THREE.Vector2(0, 1.1)]);
    const cloth = new THREE.Mesh(new THREE.ExtrudeGeometry(sh, { depth: 1.7, bevelEnabled: false }), pbr('#e0782c', { rough: .8, sheen: .4 })); cloth.position.z = -.85;
    const door = new THREE.Mesh(new THREE.ShapeGeometry(new THREE.Shape([new THREE.Vector2(-.3, 0), new THREE.Vector2(.3, 0), new THREE.Vector2(0, .75)])), pbr('#4a2a14', { rough: 1 })); door.position.z = .86;
    t.add(cloth, door);
    for (const z of [-.9, .9]) { const pole = new THREE.Mesh(new THREE.CylinderGeometry(.025, .025, 1.2, 6), pbr('#6b4a2a', { rough: .8 })); pole.position.set(0, .6, z); t.add(pole); }
    shade(t); g.add(t); g.userData.tent = t; }
  // the crate tower on a stone step (bodies made for each trial)
  { const g = set('tower');
    const step = new THREE.Mesh(rbox(2.2, .3, 1.2, .05), stone); step.position.set(0, .15, -.4); step.castShadow = step.receiveShadow = true; g.add(step);
    g.userData.crate = crate; }
  // the cold: a patch of snow
  { const g = set('cold'), snowy = material('snow', { colour: '#dfe6ee', repeat: [3, 3] });
    const snow = new THREE.Mesh(new THREE.CircleGeometry(2.2, 40), snowy); snow.rotation.x = -Math.PI / 2; snow.position.y = .012; snow.receiveShadow = true; g.add(snow);
    for (const [x, z, r] of [[-1.5, -.6, .45], [1.6, -.9, .55], [1.2, .9, .3], [-1.9, .8, .3]]) { const m = new THREE.Mesh(new THREE.SphereGeometry(r, 18, 10, 0, Math.PI * 2, 0, Math.PI / 2), snowy); m.scale.y = .55; m.position.set(x, 0, z); shade(m); g.add(m); }
    for (const [x, z, h] of [[-2.1, -1.4, 2.2], [2.3, -1.6, 2.6]]) { const t = plant('pine', { seed: (x * 9) | 0, height: h, leaves: '#d8e4ea' }); t.position.set(x, 0, z); shade(t); g.add(t); } }
  // the apple tree
  { const g = set('apple'); const t = tree.clone(); fitTo(t, 3.4, 'y'); t.position.set(-.5, 0, -.9); shade(t); g.add(t);
    apple = appleT.clone(); fitTo(apple, .22); apple.position.set(.15, 2.35, -.25); shade(apple); g.add(apple); g.userData.apple = apple; }
  // a rest stop: a sign by the path
  { const g = set('sit'); const s = sign.clone(); fitTo(s, 1.1, 'y'); s.position.set(1.3, 0, -.6); shade(s); g.add(s); }
  // the wall: stone blocks across the path (bodies made for each trial)
  { set('wall').userData.stone = stone; }
  // the road to market, the stall far off
  { const g = set('market'); const road = new THREE.Mesh(new THREE.PlaneGeometry(1.8, 12), dirt); road.rotation.x = -Math.PI / 2; road.position.set(0, .008, -5); road.receiveShadow = true; g.add(road);
    const st = stall.clone(); fitTo(st, 2.6); st.position.set(.6, 0, -9.5); shade(st); g.add(st);
    for (const [n, x, z, sz] of /** @type {['barrel' | 'crate' | 'sack', number, number, number][]} */ ([['barrel', -.9, -9.2, .7], ['crate', 2.2, -9.3, .6], ['sack', -.4, -8.8, .5], ['crate', 2.5, -8.7, .45]])) { const p = prop(n, { seed: (x * 7) | 0 }); fitTo(p, sz); standAt(p, x, 0, z); shade(p); g.add(p); } }
}

const _b = new THREE.Box3(), _v = new THREE.Vector3(), _q = new THREE.Vector3();
function boxOf(o) { o.updateMatrixWorld(true); return _b.setFromObject(o); }
// scales a thing so its longest side (or its height) is `size` metres, its foot on y = 0
function fitTo(o, size, by) {
  o.scale.setScalar(1); const s = boxOf(o).getSize(_v), long = by === 'y' ? s.y : Math.max(s.x, s.y, s.z);
  o.scale.setScalar(size / Math.max(.01, long)); return o;
}
function shade(o) { o.traverse(m => { if (m.isMesh) { m.castShadow = true; m.receiveShadow = true; } }); return o; }
// moves a thing so its foot is at y and it is centred on x, z
function standAt(o, x, y, z) { o.position.set(x, y, z); const b = boxOf(o); o.position.y += y - b.min.y; b.getCenter(_v); o.position.x += x - _v.x; o.position.z += z - _v.z; }

function make(api) {
  const feel = new Feel();
  const ready = new Ready({ eat: true, text: 'Tap to open the forge' });
  const K = gs.tweak('Feel', {
    round: [ROUND, 120, 480, 'seconds a round lasts'],
    trial: [3, 1.5, 5, 'seconds a trial takes'],
    carry: [.7, .3, 1.5, 'seconds the forged thing flies to the job'],
    throwSpeed: [8, 4, 14, 'how fast a thing is thrown at the crate tower (metres a second)'],
    fails: [2, 1, 4, 'wrong answers before a customer gives up'],
  });
  const saved = api.load({ shelf: [], best: 0 });
  let shelf = (saved.shelf || []).slice(0, 24), best = saved.best || 0;
  const kb = new Keyboard({ enter: 'Forge', max: 60, suggest: text => suggest(text) });
  const voice = new Voice({ free: true });
  let forged = 0, queued, jobs, coins, time, t, state, st, cust, custN, job, look, fails, thing, info, brought, picks, said, used, msg, msgT, draw, strokes, showShelf, cam, camTo, seed, timer, trial, bar, lastJob;
  const layout = { kb: null, bar: null, land: false };
  function place() {
    const land = W > H * .9;
    const kw = land ? Math.min(W * .5, 420) : W, kh = Math.min(Keyboard.height(kw, true), H * (land ? .62 : .4));
    layout.land = land; kb.layout(W - kw, H - kh, kw, kh);
    layout.bar = { x: W - kw + 6, y: H - kh - 34, w: kw - 12, h: 30 };
  }
  place();

  function suggest(text) {
    if (!generate.ready || forged) return [];   // (no help once the first thing is forged: the answers are the player's)
    const last = (text.toLowerCase().match(/[a-z]+$/) || [''])[0];
    if (last.length < 2) return [];
    try { return [...new Set(generate.choices(text, { n: 4 }).map(c => c.label).filter(l => l.startsWith(last) && l !== last))].slice(0, 3); }
    catch { return []; }
  }

  // ---- customers and jobs
  function nextCustomer() {
    if (cust) cust.visible = false;
    custN = (custN + 1) % CUSTOMERS.length;
    cust = made[7 + ((custN * 5 + 3) % CUSTOMERS.length)];
    standAt(cust, WAIT.x + 3.5, 0, WAIT.z); cust.rotation.y = -Math.PI / 2; cust.visible = true;
    let j; do j = JOBS[(Math.random() * JOBS.length) | 0]; while (JOBS.length > 1 && j === lastJob);
    job = lastJob = j; fails = 0;
    look = jobs >= 2 && Math.random() < .4 ? LOOKS[(Math.random() * LOOKS.length) | 0] : null;
    for (const id in sets) sets[id].visible = id === job.id;
    go('arrive');
  }
  const creature = o => (typeof o?.move === 'function' && o.rig ? o : o?.getObjectByName?.('creature'));
  function walk(dt, speed) { const c = creature(cust); if (c) c.move(dt, speed); }

  function go(s) { state = s; st = 0; }
  const barText = () => (voice.listening ? voice.text : kb.text).trim();
  function say(text, s = 2.4) { msg = text; msgT = s; }

  // ---- forging
  function enter(text) {
    text = (text || '').trim();
    if (!text || !['wait', 'pick'].includes(state)) return;
    let dym = null;
    try { dym = generate.ready ? generate.didYouMean(text) : null; } catch { dym = null; }
    if (dym && dym.choices.length > 1 && state === 'wait') { picks = { text, bar: barText(), list: dym.choices.slice(0, 3) }; go('pick'); sounds.select(); return; }
    forge(text);
  }
  function forge(text, from) {
    forged++; said = text; seed = (seed + 1) % 100000;
    const s = from ? from.s : seed, mine = timer;
    info = { words: text, seed: s, shelf: !!from, drawn: false };
    thing = null; go('forge'); ember.visible = true; ember.position.set(ANVIL.x, ANVIL.y + .05, ANVIL.z);
    generate.make(text, { seed: s }).then(th => { if (mine === timer && state === 'forge') thing = th; })
      .catch(() => { if (mine === timer && state === 'forge') { ember.visible = false; say('The forge fizzled. Try other words!'); sounds.deny(); go('wait'); } });
    kb.clear();
  }
  function forgeDrawing() {
    const list = strokes.filter(s => s.length > 1);
    draw = false; strokes = [];
    if (!list.length || state !== 'wait') return;
    forged++; said = 'your drawing'; seed = (seed + 1) % 100000; const mine = timer;
    info = { words: null, seed, shelf: false, drawn: true };
    thing = null; go('forge'); ember.visible = true; ember.position.set(ANVIL.x, ANVIL.y + .05, ANVIL.z);
    generate.make(list, { seed }).then(th => {
      if (mine !== timer || state !== 'forge') return;
      const d = th.userData?.drawn; if (d?.name) { info.words = 'a ' + d.name; said = 'a ' + d.name; }
      thing = th;
    }).catch(() => { if (mine === timer) { ember.visible = false; say("The forge couldn't read that drawing."); go('wait'); } });
  }
  let shell = [], T0 = null, hammerHit = 0, bounce = 0, coinsFly = [], coinPulse = 0;
  // small movements every frame: the magic hammer, the chimney's smoke, a happy hop or a sad shake, coins flying to the purse
  // a ring spreading on the river at world x, z
  function ring(x, z, size) { const r = rings.find(q => q.userData.t >= 1) || rings[0]; r.userData.t = 0; r.userData.size = size; r.position.x = x - JOB.x; r.position.z = z - JOB.z; r.visible = true; }
  function animate(dt) {
    waterMat.map.offset.x -= dt * .05; waterMat.normalMap.offset.x = waterMat.map.offset.x;
    for (const r of rings) if (r.visible) { const u = r.userData; u.t = Math.min(1, u.t + dt / 1.2); r.scale.setScalar(.15 + u.size * u.t); r.material.opacity = .55 * (1 - u.t); if (u.t >= 1) r.visible = false; }
    if (!smoke) {   // (the forge's fire, the torch's flame, embers rising and smoke from the chimney: made on the round's first frame)
      smoke = fx.smoke(smokeAt, { size: .5, color: '#b8b2ac' });
      fx.fire(fireAt, { size: .5, color: '#ffb347', end: '#ff3d10' });
      fx.fire(torchAt, { size: .14, color: '#ffd27a', end: '#ff5a18' });
      fx.make({ x: fireAt.x, y: fireAt.y + .2, z: fireAt.z }, { life: [1.2, 2.4], speed: [.25, .6], size: [.012, .026], colors: ['#ffd070', '#ff4a10'], rate: 7, loop: true, shape: 'sphere', radius: .2, up: true, gravity: -.25, glow: true, shrink: true });
    }
    hammerHit = Math.max(0, hammerHit - dt);
    // (held by the end of its handle beside the anvil: lying flat its head is on the anvil's face; raised, swung back over)
    const working = state === 'forge', p = 1 - hammerHit / .32, up = p < .8 ? Math.sin(p / .8 * Math.PI / 2) : 1 - (p - .8) / .2;
    if (working) { hammer.position.set(ANVIL.x + .55, ANVIL.y + .07, ANVIL.z); hammer.rotation.set(0, 0, Math.PI / 2 - 1.1 * up); }
    else { hammer.position.set(ANVIL.x + .48, 0, ANVIL.z + .18); hammer.rotation.set(0, 0, .2); }   // (resting, leant on the anvil's block)
    if (working && hammerHit > .3) fx.sparks({ x: ANVIL.x + .05, y: ANVIL.y + .1, z: ANVIL.z }, { color: '#ffd070', count: 6, power: .4, light: false });
    if (cust && state === 'verdict' && trial) {
      if (trial.pass) { const hop = Math.max(0, Math.sin(st * 8)) * .18 * (st < 1.3 ? 1 : 0); cust.position.y = (trial.restY ??= cust.position.y) + hop; }
      else cust.rotation.y = (trial.restR ??= cust.rotation.y) + Math.sin(st * 14) * .35 * Math.max(0, 1 - st / 1.1);
    }
    for (const c of coinsFly) c.t += dt;
    if (coinsFly.length && coinsFly[0].t > coinsFly[0].d) { coinsFly.shift(); coinPulse = .25; sounds.click?.(); }
    coinPulse = Math.max(0, coinPulse - dt);
  }
  let smoke = null;
  function cool(th) {   // a molten copy of its meshes over it, fading as it cools
    shell = [];
    th.traverse(m => { if (m.isMesh && !m.isSkinnedMesh && !m.isInstancedMesh && m.geometry) { const c = new THREE.Mesh(m.geometry, molten); c.matrixAutoUpdate = false; c.matrix.copy(m.matrixWorld); shell.push({ c, m }); } });
    for (const s of shell) v.scene.add(s.c);
  }
  function uncool() { for (const s of shell) s.c.removeFromParent(); shell = []; }

  // ---- trials
  const anchor = new THREE.Vector3();
  function startTrial() {
    const f = info.fits, h = info.height;
    trial = { pass: job.pass ? job.pass(f, h) : null, t: 0, bodies: [], done: false };
    thing.rotation.set(0, 0, 0);
    brought = bring(thing, v, false, { body: false, fx, idle: true });
    const T = trial;
    if (job.id === 'river') {
      // how it gets them over: it floats or sails, it flies, it is long enough to lie across, or it wades
      T.how = !T.pass ? 'sink' : f.body?.floats || f.drive?.with === 'Boat' ? 'float' : f.ride?.fly || f.words.flying || f.drive?.with === 'Hover' || f.drive?.with === 'Plane' ? 'fly' : spans(f) ? 'span' : 'wade';
      fitShown(T.how === 'span' ? 3.4 : 2.2); if (T.how === 'span') { boxOf(thing).getSize(_v); if (_v.x > _v.z) thing.rotation.y = Math.PI / 2; }
      standAt(thing, JOB.x, 0, JOB.z + 1.45); T.from = thing.position.clone(); standAt(cust, JOB.x + 1.2, 0, JOB.z + 1.9); cust.rotation.y = -Math.PI * .75; }
    else if (job.id === 'cave') { fitShown(1); standAt(thing, JOB.x + .1, 0, JOB.z + .7); standAt(cust, JOB.x + 1.3, 0, JOB.z + 1.4); cust.rotation.y = -Math.PI * .8; }
    else if (job.id === 'tent') { fitShown(1.4); standAt(thing, JOB.x + .9, 0, JOB.z + .9); standAt(cust, JOB.x - 1.4, 0, JOB.z + 1.4); cust.rotation.y = Math.PI * .7; sounds.gust(); }
    else if (job.id === 'tower') { if (!crates) towerUp(); fitShown(1.1); standAt(thing, JOB.x - .2, 1.1, JOB.z + 3); T.from = thing.position.clone(); standAt(cust, JOB.x + 1.6, 0, JOB.z + 2); cust.rotation.y = -Math.PI * .8; }
    else if (job.id === 'cold') { fitShown(.9); standAt(thing, JOB.x - .7, 0, JOB.z + .5); standAt(cust, JOB.x + .3, 0, JOB.z + .6); cust.rotation.y = -Math.PI / 2; T.snow = fx.snow({ x: JOB.x, y: 3, z: JOB.z + .5 }, { area: 3, rate: 50 }); }
    else if (job.id === 'apple') { T.fly = !!(f.ride?.fly || f.words.flying || f.drive?.with === 'Hover'); T.bounce = !!f.words.bouncy; fitShown(T.fly ? 1.2 : 2.6); standAt(thing, JOB.x + .15, 0, JOB.z - .1); standAt(cust, JOB.x + 1.1, 0, JOB.z + .9); cust.rotation.y = -Math.PI * .8; sets.apple.userData.apple.position.set(.15, 2.35, -.25); }
    else if (job.id === 'sit') { fitShown(1.3); standAt(thing, JOB.x, 0, JOB.z); standAt(cust, JOB.x + 1.1, 0, JOB.z + .9); cust.rotation.y = -Math.PI * .75; }
    else if (job.id === 'wall') { if (!bricks) wallUp(); fitShown(1.1); standAt(thing, JOB.x, .6, JOB.z + 2.6); T.from = thing.position.clone(); standAt(cust, JOB.x + 1.3, 0, JOB.z + 2.2); cust.rotation.y = Math.PI; }
    else if (job.id === 'market') { fitShown(2.2); standAt(thing, JOB.x, 0, JOB.z + .5); T.from = thing.position.clone(); standAt(cust, JOB.x + 1.2, 0, JOB.z + 1.1); cust.rotation.y = -Math.PI * .75; }
    boxOf(thing); T.top = _b.max.y; T.spot = _b.getCenter(new THREE.Vector3()); T.off = T.spot.clone().sub(thing.position); T.cust = cust.position.clone();
    if (brought.light?.at) { thing.updateMatrixWorld(true); }
    for (const g of sets.cave.userData.gems) g.material.emissiveIntensity = 0;
  }
  // its size at the job: real, kept between a size the camera sees and one that fits the set
  function fitShown(cap) {
    thing.scale.setScalar(info.scale);
    const s = boxOf(thing).getSize(_v), long = Math.max(s.x, s.y, s.z);
    const k = clamp(1, .45 / long, cap / long); thing.scale.multiplyScalar(k); info.shown = k;
  }
  function towerUp() {
    const tpl = sets.tower.userData.crate; crates = [];
    const S = .46, base = JOB.z - .4;
    let i = 0;
    for (const [row, n] of [[0, 3], [1, 2], [2, 1]]) for (let k = 0; k < n; k++) {
      const c = tpl.clone(); fitTo(c, S); shade(c); v.scene.add(c);
      const x = JOB.x + (k - (n - 1) / 2) * (S + .02), y = .3 + S / 2 + row * (S + .005);
      c.position.set(x, y, base); boxOf(c); c.position.y += y - (_b.min.y + _b.max.y) / 2;
      const b = world.box(c, S, S, S, { density: 60, friction: .6, bounce: .05, sound: 'wood' }); b.home = c.position.clone(); crates.push({ c, b }); i++;
    }
    crates.step = world.box(new THREE.Object3D(), 2.2, .3, 1.2, { fixed: true }); crates.step.place(JOB.x, .15, base);
  }
  function wallUp() {
    bricks = []; const m = sets.wall.userData.stone;
    for (let row = 0; row < 3; row++) for (let k = 0; k < 5; k++) {
      const w = .6, x = JOB.x + (k - 2) * .62 + (row % 2 ? .3 : 0), y = .2 + row * .41;
      const b = new THREE.Mesh(rbox(w, .4, .4, .04), m); b.castShadow = b.receiveShadow = true; b.position.set(x, y, JOB.z + .3); v.scene.add(b);
      bricks.push({ m: b, b: world.box(b, w, .4, .4, { density: 900, friction: .7, sound: 'stone', fixed: true }) });
    }
  }
  function clearTrial() {
    if (trial?.snow) trial.snow.stop?.();
    for (const c of crates || []) { c.b.remove(); c.c.removeFromParent(); } crates?.step?.remove(); crates = null;
    for (const b of bricks || []) { b.b.remove(); b.m.removeFromParent(); } bricks = null;
    if (trial?.body) trial.body.remove();
    if (brought) brought.remove(); brought = null;
    if (thing) thing.removeFromParent(); thing = null;
    trial = null;
  }
  const P = new THREE.Vector3();
  function runTrial(dt) {
    const T = trial, k = clamp(T.t / K.trial, 0, 1), f = info.fits; T.t += dt;
    const c = creature(cust), id = job.id;
    if (id === 'river') {
      const into = clamp(T.t / .6, 0, 1);
      if (T.how === 'span') {   // laid across the river, and walked over
        const lay = clamp(T.t / .7, 0, 1), e = lay * lay * (3 - 2 * lay), over = clamp((T.t - .9) / (K.trial - 1.3), 0, 1);
        thing.position.set(T.from.x, T.from.y + Math.sin(lay * Math.PI) * .5, T.from.z - 1.45 * e);
        if (lay >= 1 && !T.thud) { T.thud = 1; sounds.thud(); feel.hit(W / 2, H * .35, { power: .2 }); }
        if (T.t > .9) { boxOf(thing); cust.position.set(thing.position.x + T.off.x * 0, _b.max.y + Math.abs(Math.sin(over * 18)) * .04, JOB.z + 1.5 - 3.1 * over); cust.rotation.y = Math.PI; if (c) c.move(dt, 1.2); }
      } else if (T.how === 'fly') {   // up and over
        const up = clamp((T.t - .3) / .6, 0, 1), over = clamp((T.t - .9) / (K.trial - 1.3), 0, 1);
        thing.position.set(T.from.x, T.from.y + up * 1.1 + Math.sin(T.t * 4) * .05, T.from.z - 3.2 * over * over * (3 - 2 * over));
        if (T.t > .3) cust.position.set(thing.position.x + T.off.x, T.top + up * 1.1 + Math.sin(T.t * 4) * .05, thing.position.z + T.off.z);
        if (T.t > .3 && !T.hop) { T.hop = 1; sounds.whoosh(); }
      } else if (T.pass) {
        const wade = T.how === 'wade', across = clamp((T.t - 1) / (K.trial - 1.4), 0, 1), bob = wade ? Math.abs(Math.sin(T.t * 6)) * .03 : Math.sin(T.t * 3) * .04;
        if (wade) { const tc = creature(thing); if (tc && across > 0 && across < 1) tc.move(dt, 1.4); }
        thing.position.set(T.from.x, T.from.y - (wade ? .25 : .12) * into + bob, T.from.z - 1.4 * into - 2.6 * across);
        if (T.t > .8 && (T.t * 3 | 0) !== T.ripple) { T.ripple = T.t * 3 | 0; ring(thing.position.x, thing.position.z, .5); fx.make({ x: thing.position.x, y: .06, z: thing.position.z + .4 }, { burst: 8, life: [.3, .6], speed: [.4, 1], size: [.03, .06], colors: ['#e8f6ff', '#9fd4f2'], glow: false, loop: false, duration: .1 }); }
        if (T.t > .8) { cust.position.set(thing.position.x + T.off.x, T.top - .12 * into + bob, thing.position.z + T.off.z); cust.rotation.y = Math.PI; }
        if (T.t > .8 && !T.hop) { T.hop = 1; sounds.jump(); }
      } else {
        thing.position.set(T.from.x, T.from.y - Math.max(0, T.t - .5) * .9, T.from.z - 1.4 * into);
        thing.rotation.z = Math.min(.5, Math.max(0, T.t - .5) * .3);
        if (T.t > .7 && !T.splash) { T.splash = 1; sounds.splash(); ring(thing.position.x, thing.position.z, 1); ring(thing.position.x, thing.position.z, .6); fx.make({ x: thing.position.x, y: .1, z: thing.position.z }, { burst: 30, life: [.4, .8], speed: [1, 3], size: [.04, .09], colors: ['#d8f0ff', '#7fc0e8'], glow: false, loop: false, duration: .2 }); }
        if (T.t > 1.4 && !T.glug) { T.glug = 1; sounds.gulp(); }
      }
    } else if (id === 'cave') {
      for (const g of sets.cave.userData.gems) g.material.emissiveIntensity = T.pass ? 2.5 * clamp(T.t - .6, 0, 1) : 0;
    } else if (id === 'tent') {
      const tent = sets.tent.userData.tent, gust = Math.sin(T.t * 9) * .04 * (T.t > .4 ? 1 : 0);
      if (T.pass) { tent.rotation.z = gust * .5; }
      else {
        const fly = clamp((T.t - .9) / 1.6, 0, 1);
        tent.rotation.z = gust + fly * 1.8; tent.position.set(-fly * 4, fly * 2.5, 0);
        thing.position.set(T.spot.x - fly * 5, T.spot.y + fly * 3, T.spot.z); thing.rotation.z = fly * 4;
      }
      if (T.t > .4 && T.t % .8 < dt) fx.make({ x: JOB.x + 2.5, y: .8, z: JOB.z + .6 }, { burst: 12, life: [.5, .9], speed: [4, 6], size: [.02, .04], colors: ['#ffffff', '#e8f4ff'], glow: false, loop: false, duration: .1, dir: [-1, .1, 0] });
    } else if (id === 'tower') {
      if (!T.body && T.t > .35) {
        sounds.whoosh();
        // a box round it as it is shown, as heavy as the thing would be at that size (its real weight, by the cube of the scale)
        const s = boxOf(thing).getSize(new THREE.Vector3()), k = thing.scale.x / info.scale, kg = clamp(massOf(f) * k * k * k, .05, 5000);
        T.body = world.shape(thing, { box: [s.x, s.y, s.z], off: { x: T.off.x, y: T.off.y, z: T.off.z } }, { density: kg / Math.max(1e-4, s.x * s.y * s.z), friction: .5, sound: f.sound });
        // aimed at the middle of the tower: the speed along is the knob's, the speed up what reaches it there
        const mid = boxOf(thing).getCenter(_q), dz = mid.z - (JOB.z - .4), fly = dz / K.throwSpeed;
        T.vy = (1 - mid.y) / fly + 4.905 * fly; T.thrown = 0;
      }
      if (T.body && T.thrown < 3) { T.thrown++; T.body.setVel(0, T.vy - 9.81 * dt * (T.thrown - 1), -K.throwSpeed); T.body.setSpin(-4, 0, 0); }   // (until the body is in the world)
    } else if (id === 'cold') {
      if (c) c.rig && (c.rig.weight = 0);
      const shiver = T.pass && T.t > 1 ? 0 : Math.sin(T.t * 50) * .02;
      cust.position.x = T.cust.x + shiver;
      if (T.pass && T.t > 1 && !T.warm) { T.warm = 1; trial.snow?.stop?.(); fx.magic({ x: cust.position.x, y: .6, z: cust.position.z }, { color: '#ffb060' }).stop?.(); }
    } else if (id === 'apple') {
      const up = clamp((T.t - .5) / .8, 0, 1), a = sets.apple.userData.apple;
      if (T.pass && T.fly) {
        const lift = clamp((T.t - .6) / .9, 0, 1), e = lift * lift * (3 - 2 * lift);
        thing.position.y = T.from0 ?? (T.from0 = thing.position.y); thing.position.y = T.from0 + e * (2.1 - T.top * .5) + Math.sin(T.t * 5) * .04;
        boxOf(thing); cust.position.set(thing.position.x + .05, _b.max.y, thing.position.z + .05);
        if (T.t > 1.5) { const d = clamp((T.t - 1.5) / .5, 0, 1); a.position.y = 2.35 - d * .25; if (!T.got) { T.got = 1; sounds.munch(); } }
      } else if (T.pass) {
        const jump = T.top < 1.25 ? Math.max(0, Math.sin(clamp((T.t - 1.2) / .5, 0, 1) * Math.PI)) * (T.bounce ? 1.4 : .9) : 0;
        if (T.bounce && T.t > .9 && T.t < 1.9) { thing.scale.y = thing.scale.x * (1 - .25 * Math.max(0, Math.sin((T.t - .9) * 9))); }
        if (jump > .05 && !T.jumped) { T.jumped = 1; sounds[T.bounce ? 'boing' : 'jump']?.(); }
        cust.position.set(T.cust.x + (T.spot.x - T.cust.x) * up, T.cust.y + (T.top - T.cust.y) * Math.sin(up * Math.PI / 2) + jump, T.cust.z + (T.spot.z - T.cust.z) * up);
        if (T.t > 1.5) { const d = clamp((T.t - 1.5) / .5, 0, 1); a.position.y = 2.35 - d * (2.35 - T.top - .3); if (!T.got) { T.got = 1; sounds.munch(); } }
      } else {
        const hop = Math.max(0, Math.sin((T.t - .5) * 7)) * .35 * (T.t > .5 ? 1 : 0);
        cust.position.set(T.spot.x + .5, T.top * .0 + hop, T.spot.z + .3);
      }
    } else if (id === 'sit') {
      const on = clamp((T.t - .4) / .6, 0, 1), seat = f.sit ? f.sit.height * thing.scale.x / info.scale : T.top;
      if (T.pass) cust.position.set(T.cust.x + (T.spot.x - T.cust.x) * on, (f.sit?.height ? Math.min(T.top, seat) : T.top) * Math.sin(on * Math.PI / 2), T.cust.z + (T.spot.z - T.cust.z) * on);
      else { const slide = clamp((T.t - 1.2) / .6, 0, 1); cust.position.set(T.spot.x + slide * .9, T.top * Math.sin(on * Math.PI / 2) * (1 - slide), T.spot.z + .2); }
    } else if (id === 'wall') {
      const fly = clamp((T.t - .3) / .5, 0, 1);
      thing.position.set(T.from.x, T.from.y + Math.sin(fly * Math.PI) * .6, T.from.z - (T.from.z - JOB.z - .7) * fly); thing.rotation.x = -fly * 6;
      if (fly >= 1 && !T.hit) {
        T.hit = 1;
        if (T.pass) {
          for (const b of bricks) { b.b.remove(); b.b = world.box(b.m, .6, .4, .4, { density: 900, friction: .7, sound: 'stone' }); }
          world.blast({ x: JOB.x, y: .5, z: JOB.z + .7 }, 3, f.explodes ? 9 : 5);
          if (f.explodes) { fx.boom({ x: JOB.x, y: .6, z: JOB.z + .6 }, { size: 1 }); sounds.blast(); thing.visible = false; } else sounds.crumble();
          feel.hit(W / 2, H * .3, { power: .6 });
        } else { sounds.thud(); T.back = 1; }
      }
      if (T.back) { const b = clamp((T.t - .8) / .5, 0, 1); thing.position.z = JOB.z + .7 + b * .9; thing.position.y = T.from.y * (1 - b) + .1; }
    } else if (id === 'market') {
      const on = clamp((T.t - .3) / .5, 0, 1), ride = clamp((T.t - 1) / (K.trial - 1), 0, 1);
      const seat = (f.ride?.seat ? Math.min(T.top, f.ride.seat * thing.scale.x / info.scale) : T.top * .8);
      if (T.pass) {
        thing.position.z = T.from.z - ride * ride * 6;
        cust.position.set(T.cust.x + (thing.position.x + T.off.x - T.cust.x) * on, seat * Math.sin(on * Math.PI / 2), T.cust.z + (thing.position.z + T.off.z - T.cust.z) * on);
        cust.rotation.y = Math.PI;
        const tc = creature(thing); if (tc && ride > 0) tc.move(dt, 2);
        if (ride > 0 && !T.rev) { T.rev = 1; sounds[f.drive && !f.ride ? 'rev' : 'step'](); }
      } else cust.position.set(T.cust.x + (T.spot.x - T.cust.x) * on, seat * Math.sin(on * Math.PI / 2), T.cust.z + (T.spot.z - T.cust.z) * on);
    }
    if (id !== 'cold' && c && state === 'trial') walk(dt, 0);
    if (T.t >= K.trial) {
      if (job.id === 'tower' && crates) T.pass = crates.filter(c => c.b.pos.y < c.b.home.y - .2 || Math.hypot(c.b.pos.x - c.b.home.x, c.b.pos.z - c.b.home.z) > .35).length >= 3;
      return true;
    }
    return false;
  }

  function verdict() {
    const T = trial, at = toScreen(cust, 1.2);
    if (T.pass) {
      const name = info.fits.name || said;
      let got = info.shelf ? 5 : 10, why = [];
      if (!info.shelf && !used.has(name)) { got += 5; why.push('new idea'); }
      if (look && said && look.some((w, i) => i !== 1 && new RegExp('\\b' + w).test(said.toLowerCase()))) { got += 5; why.push(look[1]); }
      used.add(name); coins += got; jobs++; api.score(jobs);
      for (let i = 0; i < Math.min(8, Math.round(got / 3)); i++) coinsFly.push({ x: at[0], y: at[1], t: -i * .07, d: .55 + i * .07, r: rnd(-30, 30) });
      feel.coin(at[0], at[1], { color: '#ffd84a', text: '+' + got + (why.length ? ' ' + why.join(', ') : ''), pitch: 1 + jobs * .04 });
      fx.magic({ x: cust.position.x, y: cust.position.y + .5, z: cust.position.z }, { color: '#ffe27a' }).stop?.();
      say(job.yes, 1.8);
      if (info.words && !info.shelf) keep(info.words, info.seed, job.id);
      sounds.tada();
    } else {
      fails++; sounds.sad(); feel.hit(at[0], at[1], { color: '#ff8080', power: .25 });
      say(job.no + (fails >= K.fails ? ' Never mind!' : ' Try something else?'), 2.2);
    }
  }
  function keep(words, s, jobId) {
    if (shelf.some(x => x.w === words)) return;
    shelf.unshift({ w: words, s, j: jobId }); shelf = shelf.slice(0, 24);
    api.save({ shelf, best: Math.max(best, coins) });
  }

  // ---- camera and screen
  const CAM = {
    forge: { pos: new THREE.Vector3(.85, 1.5, 3.95), at: new THREE.Vector3(-.78, .72, 1) },   // (the furnace, the anvil and the customer, with sky over the roof)
    job: { pos: new THREE.Vector3(.35, 2.2, JOB.z + 4.3), at: new THREE.Vector3(0, .45, JOB.z + .2) },
  };
  const camAt = new THREE.Vector3(), WAY = new THREE.Vector3(1.5, 2.6, 1.9);
  function aim(dt) {
    const want = ['carry', 'trial', 'verdict'].includes(state) || (state === 'leave' && trial) ? CAM.job : CAM.forge;
    camTo = want; const k = 1 - Math.exp(-dt * 3);
    const by = v.cam.position.distanceTo(want.pos) > WAY.distanceTo(want.pos) + .3 ? WAY : want.pos;   // (over the lane, clear of the shop)
    v.cam.position.lerp(by, k); camAt.lerp(want.at, 1 - Math.exp(-dt * 7));   // (it turns to look first, then goes)
    v.cam.lookAt(camAt);
  }
  // the camera's middle on the part of the screen the keyboard leaves free (the rest of the picture is under it)
  function frame() {
    const land = layout.land, rw = land ? W - kb.w : W, rh = land ? H : layout.bar.y - 4, rx = 0, ry = 0;
    v.cam.aspect = W / H;
    // a tall free part (the keyboard at the side) keeps the width a wide one would see
    const a = rw / rh; v.cam.fov = a < 1.25 ? 2 * Math.atan(Math.tan(23 * Math.PI / 180) * 1.25 / a) * 180 / Math.PI : 46;
    const fullH = rh, fullW = W * rh / H;
    v.cam.setViewOffset(fullW, fullH, fullW / 2 - rx - rw / 2, -ry, W, H);
  }
  function toScreen(o, up = 1) { boxOf(o); return v.toScreen((_b.min.x + _b.max.x) / 2, _b.max.y + up * .15, (_b.min.z + _b.max.z) / 2); }

  return {
    reset() {
      if (!v) setup();
      clearTrial(); uncool();
      coinsFly = []; coinPulse = 0; hammerHit = 0; smoke = null;
      jobs = 0; coins = 0; forged = 0; time = K.round; t = 0; custN = -1; if (cust) cust.visible = false; cust = null; job = null; look = null;
      fails = 0; thing = null; info = null; picks = null; queued = null; said = ''; used = new Set(); msg = ''; msgT = 0; draw = false; strokes = [];
      showShelf = false; seed = 0; timer = (timer || 0) + 1; ember.visible = false; lastJob = null;
      v.cam.position.copy(CAM.forge.pos); camAt.copy(CAM.forge.at); v.cam.lookAt(camAt);
      for (const id in sets) sets[id].visible = false;
      if (sets.tent.userData.tent) { sets.tent.userData.tent.position.set(0, 0, 0); sets.tent.userData.tent.rotation.set(0, 0, 0); }
      kb.clear(); feel.clear(); ready.reset(); fx.clear();
      go('idle');
    },
    resize(w, h) { W = w; H = h; place(); },
    update(dt) {
      feel.update(dt); kb.update(dt);
      land.update(dt, v.cam); sky.update(dt);
      if (!ready.update(dt)) { aim(dt); fx.update(dt); return; }
      if (state === 'idle') { nextCustomer(); generate.load({ drawings: true }).catch(() => {}); }
      t += dt; st += dt; time -= dt; msgT -= dt;
      const typed = kb.next(); if (typed) queued = typed;   // (entered while the forge is busy: made when it is free)
      const spoken = voice.listening || voice.available ? voice.next() : null; if (spoken) queued = spoken;
      if (state === 'pick') {   // (the player's own words win over "did you mean": the same words again are made as they are, new words are read afresh)
        if (queued) { const q = queued, same = q === picks.text; queued = null; picks = null; go('wait'); if (same) forge(q); else enter(q); }
        else if (barText() !== picks.bar) { picks = null; go('wait'); }   // (typing other words: the buttons go)
      }
      if (queued && state === 'wait') { const q = queued; queued = null; enter(q); }
      animate(dt);
      // the furnace breathes; it roars while it works
      furnaceGlow.emissiveIntensity = (state === 'forge' ? 3.4 : 2) + Math.sin(t * 7) * .25 + Math.sin(t * 13) * .15;
      if (state === 'arrive') {
        const k = clamp(st / 1.6, 0, 1); cust.position.x = WAIT.x + 3.5 * (1 - k) * (1 - k * .5 - .5 * k) ; walk(dt, k < 1 ? 1.2 : 0);
        if (st > 1.6) { cust.rotation.y = -Math.PI * .4; say(job.ask + (look ? ' ' + cap(look[1]) + ', please!' : ''), 3.5); sounds.chirp(); go('wait'); }
      } else if (state === 'wait' || state === 'pick') walk(dt, 0);
      else if (state === 'forge') {
        walk(dt, 0);
        if (st % .32 < dt) { hammerHit = .32; sounds.clang(.9 + Math.random() * .3); fx.sparks({ x: ANVIL.x, y: ANVIL.y + .08, z: ANVIL.z }, { color: '#ffb040', count: 14, power: .6, light: false }); }
        ember.material.emissiveIntensity = 2.5 + Math.sin(t * 20) * .6;
        if (thing && st > 1) {
          ember.visible = false;
          info.fits = fits(thing); info.scale = thing.scale.x;   // (its own scale: its real size)
          const s = boxOf(thing).getSize(_v); info.height = s.y; info.long = Math.max(s.x, s.y, s.z);
          const show = info.scale * clamp(.7 / info.long, .05, 6); thing.scale.setScalar(show); shade(thing);
          standAt(thing, ANVIL.x, ANVIL.y, ANVIL.z); v.scene.add(thing); cool(thing);
          info.show = show; sounds.powerup(); feel.hit(W / 2, H * .3, { power: .2 });
          go('show');
        }
      } else if (state === 'show') {
        walk(dt, 0);
        const k = clamp(st / .9, 0, 1);
        thing.rotation.y += dt * 2.2; thing.scale.setScalar(info.show * (.35 + .65 * Math.min(1, st / .35)));
        standAt(thing, ANVIL.x, ANVIL.y, ANVIL.z);
        molten.opacity = .9 * (1 - k);
        for (const s of shell) { s.m.updateMatrixWorld(true); s.c.matrix.copy(s.m.matrixWorld); }
        if (st > 1.4) { uncool(); molten.opacity = .9; info.from = thing.position.clone(); info.fromS = thing.scale.x; go('carry'); sounds.whoosh(); if (job.id === 'tower' && !crates) towerUp(); if (job.id === 'wall' && !bricks) wallUp(); }
      } else if (state === 'carry') {
        walk(dt, 0);
        const k = clamp(st / K.carry, 0, 1), e = k * k * (3 - 2 * k);
        thing.position.set(info.from.x + (JOB.x - info.from.x) * e, info.from.y + Math.sin(k * Math.PI) * 2, info.from.z + (JOB.z + 1 - info.from.z) * e);
        thing.rotation.y += dt * 6;
        if (k >= 1) { startTrial(); go('trial'); }
      } else if (state === 'trial') {
        world.step(dt); brought?.update(dt);
        if (runTrial(dt)) { verdict(); go('verdict'); }
      } else if (state === 'verdict') {
        world.step(dt); brought?.update(dt); walk(dt, 0);
        if (st > 1.6) {
          if (trial.pass || fails >= K.fails) go('leave');
          else { clearTrial(); for (const id in sets) sets[id].visible = id === job.id; standAt(cust, WAIT.x, 0, WAIT.z); cust.rotation.y = -Math.PI * .4; go('wait'); }
        }
      } else if (state === 'leave') {
        // off down the lane with what they were given, or empty handed
        if (trial && st < .05) { T0 = cust.position.clone(); cust.rotation.y = 0; }
        if (trial && st < 1.4) { cust.position.x = T0.x + st * 2.4; cust.position.y = Math.max(0, T0.y - st * 3) + (trial.pass ? Math.abs(Math.sin(st * 9)) * .12 : 0); cust.rotation.y = Math.PI / 2; walk(dt, 1.6); if (thing && trial.pass) { thing.position.x += dt * 2.4; } }
        if (st > 1.4 || !trial) { clearTrial(); nextCustomer(); }
      }
      fx.update(dt); aim(dt);
      if (time <= 0) { time = 0; best = Math.max(best, coins); api.save({ shelf, best }); if (jobs >= GOAL) feel.win(); else feel.lose(); api.over(); }
    },
    draw(c) {
      frame();
      feel.begin(c); v.render(c, W, H); feel.end(c, W, H);
      const top = api.scoreArea().bottom;
      // the customer's words
      if (cust && msgT > 0 && msg) bubble(c, msg, ...toScreen(cust, 1.8));
      // time and coins (the app draws the jobs done, top centre)
      c.textBaseline = 'middle'; c.font = `700 15px ${FONT}`; c.textAlign = 'left';
      c.fillStyle = '#00000066'; round(c, 6, 6, 74, 26, 9); c.fill();
      icon(c, 'hourglass', 20, 19, 15, { color: time < 15 && (t * 4 | 0) % 2 ? '#ff7070' : '#fff' });
      c.fillStyle = '#fff'; c.fillText(Math.ceil(Math.max(0, time ?? 0)) + 's', 32, 20);
      c.textAlign = 'right'; c.fillStyle = '#00000066'; round(c, W - 82, 6, 76, 26, 9); c.fill();
      const pz = 1 + coinPulse * 1.2;
      c.save(); c.translate(W - 68, 19); c.scale(pz, pz); icon(c, 'two-coins', 0, 0, 16, { color: '#ffd84a' }); c.restore(); c.fillStyle = '#ffe9a0'; c.fillText(String(coins ?? 0), W - 14, 20);
      for (const k of coinsFly) {   // (each coin arcs up and over to the purse)
        if (k.t < 0) continue; const e = Math.min(1, k.t / k.d), x = k.x + (W - 68 - k.x) * e + Math.sin(e * Math.PI) * k.r, y = k.y + (19 - k.y) * e - Math.sin(e * Math.PI) * 60;
        icon(c, 'coin', x, y, 12 + 4 * Math.sin(e * Math.PI), { color: '#ffd84a' });
      }
      c.textAlign = 'center'; c.font = `600 11px ${FONT}`; c.fillStyle = '#ffffffcc';
      c.fillText(`${jobs ?? 0} of ${GOAL} jobs`, W / 2, top + 10);
      if (state === 'pick') drawPicks(c);
      if (draw) drawPad(c);
      if (showShelf) drawShelf(c);
      drawBar(c);
      kb.draw(c, { back: '#1d1712ee', key: '#4a3a2c', mod: '#352a20', text: '#fff3dc', down: '#ff9a3c', accent: '#e8702a', font: FONT, round: .18 });
      ready.draw(c, W, H, { text: 'Tap to open the forge', size: 14, y: H * .32 });
    },
    down(x, y, id) {
      if (ready.go()) return;
      if (state === 'pick' && pickAt(x, y)) return;
      if (showShelf) { shelfTap(x, y); return; }
      if (barTap(x, y)) return;
      if (kb.down(x, y, id)) return;
      if (draw && y < layout.bar.y) { strokes.push([{ x, y }]); return; }
    },
    move(x, y, pr, id) { if (kb.move(x, y, id)) return; if (draw && pr && strokes.length && y < layout.bar.y) strokes[strokes.length - 1].push({ x, y }); },
    up(x, y, id) { kb.up(x, y, id); },
    key(k, d) { if (d) ready.go(); kb.key(k, d); },
  };

  function cap(s) { return s[0].toUpperCase() + s.slice(1); }
  function round(c, x, y, w, h, r) { c.beginPath(); c.roundRect(x, y, w, h, r); }
  function bubble(c, text, x, y) {
    c.font = `600 12px ${FONT}`;
    const lines = wrapText(c, text, 150), w = Math.max(...lines.map(l => c.measureText(l).width)) + 16, h = lines.length * 15 + 10;
    const bx = clamp(x - w / 2, 6, W - w - 6), by = clamp(y - h - 10, api.scoreArea().bottom + 18, H);
    c.fillStyle = '#fffaf0'; round(c, bx, by, w, h, 9); c.fill();
    c.beginPath(); c.moveTo(clamp(x, bx + 10, bx + w - 10) - 6, by + h - 1); c.lineTo(clamp(x, bx + 10, bx + w - 10), by + h + 8); c.lineTo(clamp(x, bx + 10, bx + w - 10) + 6, by + h - 1); c.fill();
    c.fillStyle = '#3a2a1c'; c.textAlign = 'center'; c.textBaseline = 'middle';
    lines.forEach((l, i) => c.fillText(l, bx + w / 2, by + 12 + i * 15));
  }
  function wrapText(c, text, width) {
    const out = []; let line = '';
    for (const w of text.split(' ')) { const t2 = line ? line + ' ' + w : w; if (c.measureText(t2).width > width && line) { out.push(line); line = w; } else line = t2; }
    if (line) out.push(line); return out;
  }
  // the bar over the keyboard: what is typed (or heard), the microphone, the pencil and the shelf
  function buttons() {
    const b = layout.bar, s = b.h, out = [];
    let x = b.x + b.w - s;
    out.push({ id: 'shelf', x, y: b.y, s }); x -= s + 4;
    out.push({ id: 'draw', x, y: b.y, s }); x -= s + 4;
    if (voice.available !== false) { out.push({ id: 'mic', x, y: b.y, s }); x -= s + 4; }
    return { list: out, textW: x - b.x + s };
  }
  function drawBar(c) {
    const b = layout.bar, { list, textW } = buttons();
    c.fillStyle = '#1d1712dd'; round(c, b.x - 4, b.y - 3, b.w + 8, b.h + 6, 10); c.fill();
    c.fillStyle = '#fff3dc'; round(c, b.x, b.y, textW - 6, b.h, 8); c.fill();
    c.save(); c.beginPath(); c.rect(b.x + 6, b.y, textW - 18, b.h); c.clip();
    const heard = voice.listening ? voice.text : '', text = heard || kb.text;
    c.font = `600 13px ${FONT}`; c.textAlign = 'left'; c.textBaseline = 'middle';
    if (text) { c.fillStyle = '#2a1e14'; c.fillText(text + (heard || (t * 2 | 0) % 2 ? '' : '|'), b.x + 8, b.y + b.h / 2 + 1); }
    else { c.fillStyle = '#9a8670'; c.fillText(state === 'forge' ? 'Forging ' + said + '...' : job && !forged ? 'Type anything, e.g. ' + job.eg : 'Type anything', b.x + 8, b.y + b.h / 2 + 1); }
    c.restore();
    for (const k of list) {
      const on = (k.id === 'mic' && voice.listening) || (k.id === 'draw' && draw) || (k.id === 'shelf' && showShelf);
      c.fillStyle = on ? '#e8702a' : '#4a3a2c'; round(c, k.x, k.y, k.s, k.s, 8); c.fill();
      icon(c, k.id === 'mic' ? 'microphone' : k.id === 'draw' ? 'pencil' : 'anvil', k.x + k.s / 2, k.y + k.s / 2, k.s * .62, { color: '#fff3dc' });
    }
  }
  function barTap(x, y) {
    for (const k of buttons().list) if (x >= k.x && x <= k.x + k.s && y >= k.y && y <= k.y + k.s) {
      sounds.click();
      if (state === 'pick' && k.id !== 'shelf') { picks = null; go('wait'); }   // (speaking or drawing instead of picking)
      if (k.id === 'mic') { if (voice.listening) voice.stop(); else voice.start(); }
      else if (k.id === 'draw') { if (draw && strokes.length) forgeDrawing(); else { draw = !draw; strokes = []; } }
      else if (k.id === 'shelf') showShelf = !showShelf;
      return true;
    }
    return false;
  }
  function drawPad(c) {
    const b = layout.bar;
    c.fillStyle = '#f6ecd8e8'; round(c, 10, api.scoreArea().bottom + 22, W - 20, b.y - api.scoreArea().bottom - 30, 12); c.fill();
    c.strokeStyle = '#2a1e14'; c.lineWidth = 3.5; c.lineCap = c.lineJoin = 'round';
    for (const s of strokes) { c.beginPath(); s.forEach((p, i) => i ? c.lineTo(p.x, p.y) : c.moveTo(p.x, p.y)); c.stroke(); }
    c.fillStyle = '#7a6650'; c.font = `600 12px ${FONT}`; c.textAlign = 'center';
    c.fillText(strokes.length ? 'Tap the pencil again to forge it' : 'Draw anything here', W / 2, api.scoreArea().bottom + 40);
  }
  function pickRects() {
    const n = picks.list.length, w = Math.min(92, (W - 24) / n - 8), h = 54, y = layout.bar.y - h - 14;
    return picks.list.map((p, i) => ({ p, x: W / 2 + (i - (n - 1) / 2) * (w + 8) - w / 2, y, w, h }));
  }
  function drawPicks(c) {
    const r0 = pickRects()[0];
    c.fillStyle = '#fff3dc'; c.font = `700 12px ${FONT}`; c.textAlign = 'center'; c.textBaseline = 'middle';
    c.fillText(`Did you mean... or press Forge`, W / 2, r0.y - 12);
    for (const r of pickRects()) {
      const g = c.createLinearGradient(0, r.y, 0, r.y + r.h); g.addColorStop(0, '#ffd27a'); g.addColorStop(1, '#d9822b');
      c.fillStyle = g; round(c, r.x, r.y, r.w, r.h, 10); c.fill();
      c.fillStyle = '#3a2410'; c.font = `700 12px ${FONT}`;
      const lines = wrapText(c, r.p.label, r.w - 10).slice(0, 2); lines.forEach((l, i) => c.fillText(l, r.x + r.w / 2, r.y + r.h / 2 + (i - (lines.length - 1) / 2) * 14));
    }
  }
  function pickAt(x, y) {
    for (const r of pickRects()) if (x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h) {
      try { generate.learn(picks.text, r.p); } catch { /* a pick it can't learn is still made */ }
      const text = picks.text; picks = null; go('wait'); sounds.confirm(); forge(text);
      return true;
    }
    return false;
  }
  function shelfRects() {
    const cols = 3, w = (W - 36) / cols, h = 30, y0 = api.scoreArea().bottom + 46;
    return shelf.map((it, i) => ({ it, x: 12 + (i % cols) * (w + 6), y: y0 + ((i / cols) | 0) * (h + 6), w, h })).filter(r => r.y + r.h < layout.bar.y - 8);
  }
  function drawShelf(c) {
    const top = api.scoreArea().bottom + 18;
    c.fillStyle = '#2b2018ee'; round(c, 6, top, W - 12, layout.bar.y - top - 8, 12); c.fill();
    c.fillStyle = '#ffd27a'; c.font = `700 13px ${FONT}`; c.textAlign = 'center'; c.textBaseline = 'middle';
    c.fillText(shelf.length ? 'Your shelf: tap one to use it again (half coins)' : 'Things that did a job go on your shelf', W / 2, top + 14);
    c.font = `600 11px ${FONT}`;
    for (const r of shelfRects()) {
      c.fillStyle = '#4a3a2c'; round(c, r.x, r.y, r.w, r.h, 8); c.fill();
      c.fillStyle = '#fff3dc'; c.fillText(wrapText(c, r.it.w.replace(/^(a|an) /, ''), r.w - 8)[0], r.x + r.w / 2, r.y + r.h / 2 + 1);
    }
  }
  function shelfTap(x, y) {
    for (const r of shelfRects()) if (x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h) {
      showShelf = false; if (state === 'wait') { sounds.select(); forge(r.it.w, r.it); } return;
    }
    if (barTap(x, y)) return;
    showShelf = false;
  }
}

/** @type {import('../gamescroll.js').GameDef} */
export default {
  id: 'forge',
  title: 'Forge',
  tag: 'Next Gen · Puzzle',
  retro: true, era: 'nextgen', pal: 'grape',
  w: 300, h: 520, maxW: 760, maxH: 640,
  tick: 60,
  music: { mood: 'happy', style: 'jig' },
  goal: GOAL,
  hint: 'Type, say or draw anything and the forge makes it. Will it do the job? Ten jobs in five minutes.',
  creator: 'Rob',
  make,
};

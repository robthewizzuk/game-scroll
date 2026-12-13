// Engine test scenes: heavy scenes made in code, each flown through with one of the Next Gen engine's
// detail systems off and then on, so a phone can say what the system is worth on its own graphics chip.
// src/detail-tour.js runs them (QA panel › Phone test tour › Engine test scenes). The automatic checks
// (scripts/detail-test.cjs) draw scenes like these on a build machine's software renderer, which can
// count triangles and compare pictures but can't time a phone.
//   valley   cluster detail (src/kit/detail.js): a hillside, rocks and brick houses of dense triangles
//   forest   detail for copies (hd3d.js autoCopies): thousands of firs and rocks placed with gs.props
//   village  real surface detail (gs.models.relief): a street of houses whose bricks and tiles are real triangles, made as games get it by itself
//   town     hiding what is behind other things (src/kit/occlude.js): an old town's lanes, with statues, urns, rocks and crates round every house
//            and shadows in tiles (src/kit/shadow-tiles.js): the same walk once more with the sun's shadow map drawn whole, as it used to be
//   square   crowds (src/kit/crowd.js, gs.props.Crowd): a square full of people and dogs, each with a skeleton of its own and then as one crowd
//            (on WebGPU first with each skeleton posed in every pass's vertex shader, then once a frame on the chip: src/kit/skin-gpu.js)
//   field    ground that takes marks (src/kit/marks.js, gs.outdoors.Marks): people, a dog, a jeep and a tank going round a field of sand, grass
//            and bare earth as snow lies, melts to wet earth and dries: once leaving no trace, then with their prints, tracks and parted grass
//   yard     smoke and fire that flow (src/kit/gas.js, gs.gas): a camp fire under a beam, a smoking chimney, a burning drum and an explosion every
//            seven seconds, in a wind that swings round: with no gas, as the smaller version (soft puffs), and on WebGPU as the gas on the graphics chip
//   cliff    land with cliffs, caves and overhangs (src/kit/land-rock.js, gs.outdoors land.rocks()): a walk along the foot of a cliff, through a
//            cave under a spur, out and under an arch: once on the height map alone (over the spur), then with the rock
//   lane     real bumps on the ground near the camera (src/kit/ground-relief.js, gs.outdoors Land with looks.ground): a walk down a rutted lane
//            between fields, a wood and a rocky knoll in a low sun: once with the ground flat (its bumps painted), then with real bumps
//   hall     ray traced reflections (src/kit/hd3d-gpu-trace.js, v.reflect() on WebGPU): a polished hall with no reflections, with reflections
//            found on the screen, and with rays sent through a copy of the hall (banners and lanterns over the camera's head show only in those),
//            first laid over the picture as they were and then with Ray Regeneration (HD.regen)
//   parade   smaller meshes (src/kit/slim.js): people, a dog, a horse and a goods train close up, their points as plain floats and then kept small
//   lineup   people that move (src/kit/stride.js, follow.js, human-face.js, human.js hands): eight people posed as drawn, then stepping, live faced and holding
//   faces    people close up (gs.models.human look: 'real'): four faces in turn filling the screen, in the clean look and then the real one
//   street   a city that holds up close (src/kit/city.js, city-rooms.js, city-cars.js, city-dress.js): a walk along a made-up downtown street
//            at golden hour and then at night, once as the city was (windows painted on, cars and people of boxes), then with rooms behind
//            every window, real cars and cars parked along the kerbs, sculpted people on the pavements and the street dressed
//   night    lamps with shadows (src/kit/lamps.js, lamps-gpu.js): a wet street at night with lamps on posts, cars with their headlights
//            and people under the lamps, neon and a lit sign: once with every lamp a plain round light, then with the nearest lamps' shadows
//            from one shared atlas, headlights in a dipped beam's shape, and neon tubes and the sign lighting the wet road from their length
//   cars     cars up close (src/kit/models/vehicle-looks.js, vehicle-damage.js, the cabin in vehicle-shapes.js): a kerb of parked cars walked
//            past at arm's length in a low sun, once as cars were (dark glass, nothing inside, plain paint), then with seats and dashboards
//            behind see-through glass, flaked paint with road grime and rain beading, and one car hit: a dent, a side window that breaks
//            and drops its glass on the road, a crazed windscreen and a broken lamp
//   shade    finer sun shadows (src/kit/sunmask.js, sunmask-gpu.js): a café table, a square of people and towers far off under a low sun:
//            once with the sun's shadow maps alone, then with the sun mask (WebGPU): short rays for the cups, shadows past the map's box
//            for the towers, and the crowd's far members as capsules, out of the sun's map
//   coast    the open sea (src/kit/sea.js, sea-gpu.js, gs.outdoors.Sea) and rain that runs (lens-drops.js, gs.sky.Weather watch()): a beach in the
//            rain followed behind a jeep: with the plain water, with the sea and its shore, then with drops on the lens and spray off the tyres
//   embers   light from effects (hd3d.js flash, lamps.js lampLightAt, sunmask-gpu.js gasSunAt): a works yard at dusk with a burning drum,
//            sparks, a turret firing, blasts and smoke: once lighting nothing, then lighting the yard, the smoke lit by the lamps, the
//            drum's smoke shading the ground from the low sun (WebGPU)
//   grove    leaves as solid shapes (src/kit/models/solid-cards.js, HD.solidLeaves): a walk under a mixed wood of broadleaf trees, palms,
//            ferns and flowers, ivy over a cottage: once with the leaves as cut-out cards (alphaTest), then cut to their pictures' outlines
//   opencity everything an open-city game asks for at once (gs.city, gs.sky Weather, gs.physics3d): a drive across a city of ten blocks
//            a side behind a car: at midday, at night in the rain, then chased by three cars with the city solid in physics; each
//            system's time a frame and the city's memory are told, for the budgets in docs/open-city.md
//   stick    motion matching (src/kit/motion-match.js, gs.poses.MotionMatch): two people on one stick (off at a jog, a run, a hard
//            turn, a walk, a turn back, a stop) over a ground of metre squares: blended by speed with their steps taken, then matched, then one of each
// A scene: { v (its view), holds (what is in it, in words), modes: [{ key, name, enter(draw), proof (flown by name only, not in the tour) }], path(t, cam),
// tell() (a few words about the run just flown), dispose() }, and where it has more than one pair of runs to set
// side by side, pairs: [[off key, on key, the comparison's own words (or the two names)]]. enter() sets the mode up and, where something has to be built
// first, draws frames with draw() until it is: it gives { build (ms), note } or nothing. uncounted() says
// the engine can't count the last run's triangles (the chip picked what to draw).
// size: 1 is the full scene; the app's own check (scripts/app-test.cjs tour) runs small ones.

const HELD = 1 << 29;   // the layer a twin waits on while its shader builds (hd3d.js HOLD_LAYER)
const LIMIT = 240000;   // the longest a mode waits for its builds
const num = n => Math.round(n).toLocaleString('en-GB');
async function until(draw, test, limit = LIMIT) {
  const t0 = performance.now();
  while (!test() && performance.now() - t0 < limit) await draw();
  return performance.now() - t0;
}
const trisOf = g => (g.index ? g.index.count : g.attributes.position.count) / 3;

// a bumpy hillside, n x n squares
function land(T, n, size) {
  const g = new T.PlaneGeometry(size, size, n, n).rotateX(-Math.PI / 2), p = g.attributes.position;
  const h = (x, z) => 5 * Math.sin(x * .05) * Math.cos(z * .07) + 1.2 * Math.sin(x * .31 + z * .17) + .25 * Math.sin(x * 1.7) * Math.sin(z * 2.3) + .04 * Math.sin(x * 6.1 + 1) * Math.sin(z * 5.7);
  for (let i = 0; i < p.count; i++) p.setY(i, h(p.getX(i), p.getZ(i)));
  g.computeVertexNormals(); return g;
}
// a knobbly rock: a ball pushed in and out
function boulder(T, n, r, seed) {
  const g = new T.SphereGeometry(r, n * 2, n), p = g.attributes.position, v = new T.Vector3();
  for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i); const k = 1 + .18 * Math.sin(v.x * 3 / r + seed) * Math.sin(v.y * 4 / r + seed * 2) + .06 * Math.sin(v.z * 11 / r + seed) * Math.sin(v.x * 13 / r) + .015 * Math.sin(v.y * 37 / r + seed) * Math.sin(v.z * 41 / r); p.setXYZ(i, v.x * k, v.y * k, v.z * k); }
  g.computeVertexNormals(); return g;
}
// a box with brick courses pressed into its walls (all hard edges: cluster detail leaves it alone, as it should)
function block(T, w, h, d, q, seed) {
  const g = new T.BoxGeometry(w, h, d, Math.max(2, Math.round(60 * q)), Math.max(2, Math.round(48 * q)), Math.max(2, Math.round(60 * q))), p = g.attributes.position, nrm = g.attributes.normal;
  for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i), z = p.getZ(i), b = .035 * Math.sign(Math.sin(y * 9 + seed)) * (Math.sin((x + z) * 5 + Math.floor(y * 9 / Math.PI) * 1.3) > -.9 ? 1 : -1.5); p.setXYZ(i, x + nrm.getX(i) * b, y + nrm.getY(i) * b, z + nrm.getZ(i) * b); }
  g.computeVertexNormals(); return g;
}
function view(gs, far, fog = .0015) {
  const v = new gs.hd.HDView({ bg: '#9ab4d0', fog, amb: .4 });
  v.cam.far = far; v.cam.updateProjectionMatrix();
  const sun = gs.hd.sun('#fff2d8', 3, 80, [-.45, 1, .35]); v.scene.add(sun, sun.target); v.sun = sun; sun.follow(0, 0, 0);
  return { v, sun };
}
function clear(v, extra = []) {
  const seen = new Set();
  v.scene.traverse(o => { if (o.geometry && !seen.has(o.geometry)) { seen.add(o.geometry); o.geometry.dispose(); } });
  for (const g of extra) g.dispose();
  v.release(); v.scene.clear();
}

/* ---------- valley: cluster detail ---------- */
function valley({ gs, HD, size }) {
  const T = gs.THREE, q = .75 * Math.sqrt(size), { v, sun } = view(gs, 320), was = { detail: HD.detail, lod: HD.autoLod };
  const parts = [], add = (g, m, at) => { const mesh = new T.Mesh(g, m); mesh.position.set(...at); mesh.castShadow = mesh.receiveShadow = true; v.scene.add(mesh); parts.push(mesh); };
  add(land(T, Math.round(700 * q), 420), gs.hd.pbr('#6f8a52', { rough: .9 }), [0, 0, 0]);
  const stone = gs.hd.pbr('#9a948a', { rough: .7 }), wall = gs.hd.pbr('#b9a78c', { rough: .8 });
  const rocks = [0, 1, 2, 3, 4, 5].map(i => boulder(T, Math.max(4, Math.round(110 * q)), 2 + (i % 3), i * 1.7));   // six kinds, placed 36 times
  for (let i = 0; i < 36; i++) add(rocks[i % 6], stone, [Math.sin(i * 2.4) * (30 + i * 4.5), 2 + (i % 3), Math.cos(i * 2.4) * (30 + i * 4.5)]);
  const houses = [0, 1, 2].map(i => block(T, 8 + i * 2, 6 + i, 7 + i, q, i));
  for (let i = 0; i < 18; i++) add(houses[i % 3], wall, [Math.cos(i * 1.9) * (45 + i * 7), 4, Math.sin(i * 1.9) * (45 + i * 7)]);
  let full = 0; for (const m of parts) full += trisOf(m.geometry);
  const taken = () => [...(v.details?.map.values() || [])].filter(e => e.twin && !(e.twin.layers.mask & HELD)).length;
  return {
    v, holds: `${num(full)} triangles in ${parts.length} meshes`,
    modes: [
      { key: 'off', name: 'every triangle', enter() { HD.detail = false; HD.autoLod = false; } },   // (nor the older whole-mesh levels: they arrive part-way through a run)
      { key: 'on', name: 'cluster detail', async enter(draw) {
        const t0 = performance.now(); HD.detail = true; HD.autoLod = was.lod; await draw(); await draw();
        await until(draw, () => !v.detailPending()); const build = performance.now() - t0;
        return { build, note: `${taken()} mesh${taken() === 1 ? '' : 'es'} drawn in clusters` + (v.detailPending() ? ', the rest still being built' : '') };
      } },
    ],
    // a walk down the valley, turning as it goes (24 s from end to end, then again)
    path(t, cam) { const a = (t / 24) % 1; cam.position.set(Math.sin(a * 3) * 40, 7 + 3 * Math.sin(a * 9), 150 - a * 260); cam.lookAt(Math.sin(a * 3 + .6) * 30, 4, 100 - a * 260); sun.follow(cam.position.x, 0, cam.position.z); },
    tell() {
      const d = HD.info.detail; if (!HD.detail || !d) return null;
      let bytes = 0; const seen = new Set(); for (const e of v.details?.map.values() || []) if (e.cl && !seen.has(e.cl)) { seen.add(e.cl); bytes += e.cl.bytes || 0; }
      return `cluster tables ${(bytes / 1048576).toFixed(1)} MB`;
    },
    dispose() { HD.detail = was.detail; HD.autoLod = was.lod; clear(v); },
  };
}

/* ---------- forest: detail for copies ---------- */
function forest({ gs, HD, size, gpu }) {
  const T = gs.THREE, { Props } = gs.props, N = Math.max(200, Math.round(20000 * size)), span = 900 * Math.sqrt(N / 20000), { v, sun } = view(gs, span * 1.5);
  const was = { copies: HD.copies, cull: HD.gpuCull };
  const merge = list => { const P = [], Nn = [], U = [], I = []; for (const g of list) { const b = P.length / 3; P.push(...g.attributes.position.array); Nn.push(...g.attributes.normal.array); U.push(...g.attributes.uv.array); for (const i of g.index.array) I.push(b + i); g.dispose(); } const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new T.Float32BufferAttribute(Nn, 3)); g.setAttribute('uv', new T.Float32BufferAttribute(U, 2)); g.setIndex(I); return g; };
  const fir = merge([new T.ConeGeometry(1.7, 3, 16, 4).translate(0, 2.6, 0), new T.ConeGeometry(1.3, 2.6, 16, 4).translate(0, 4.4, 0), new T.ConeGeometry(.9, 2.2, 16, 4).translate(0, 6, 0), new T.CylinderGeometry(.18, .24, 1.4, 8, 1).translate(0, .7, 0)]);
  const rock = (() => { const g = gs.props.simplify(new T.IcosahedronGeometry(1.4, 12), 1), p = g.attributes.position, w = new T.Vector3(); for (let i = 0; i < p.count; i++) { w.fromBufferAttribute(p, i); const k = 1 + .16 * Math.sin(w.x * 2.6) * Math.sin(w.y * 3.1 + 1) + .05 * Math.sin(w.z * 7 + 2) * Math.sin(w.x * 8); p.setXYZ(i, w.x * k, w.y * k * .8, w.z * k); } g.computeVertexNormals(); return g; })();
  const ground = new T.Mesh(new T.PlaneGeometry(span * 1.4, span * 1.4).rotateX(-Math.PI / 2), gs.hd.pbr('#6f8a52', { rough: .9 })); ground.receiveShadow = true; v.scene.add(ground);
  const props = new Props(v.scene), area = { x0: -span / 2, z0: -span / 2, x1: span / 2, z1: span / 2 };
  const kf = props.kind('fir', fir, gs.hd.pbr('#3f6b3a', { rough: .9 }), { capacity: N }), kr = props.kind('rock', rock, gs.hd.pbr('#9a948a', { rough: .7 }), { capacity: Math.max(20, N / 10 | 0) });
  props.scatter('fir', N, area, { seed: 7, gap: 2.5, scale: [.8, 1.4] }); props.scatter('rock', Math.max(20, N / 10 | 0), area, { seed: 3, gap: 6, scale: [.5, 1.3] }); props.done();
  const levels = m => m.userData.gsLevels?.levels || 0, firs = props.count('fir'), rocks = props.count('rock');
  const withLevels = async draw => {
    const t0 = performance.now(); HD.copies = true; await draw(); await draw();
    await until(draw, () => levels(kf) && levels(kr));
    return { build: performance.now() - t0, note: levels(kf) && levels(kr) ? `${levels(kf)} simpler levels of a fir, ${levels(kr)} of a rock` : 'the levels did not arrive in time' };
  };
  // WebGPU picks big sets of copies on the chip; with HD.gpuCull off the CPU picks them. Both ways are flown there
  const modes = gpu ? [
    { key: 'off', name: 'every copy whole', enter() { HD.copies = false; HD.gpuCull = was.cull; } },
    { key: 'on', name: 'detail levels', enter(draw) { HD.gpuCull = was.cull; return withLevels(draw); } },
    { key: 'cpu-off', name: 'whole, picked on the CPU', enter() { HD.copies = false; HD.gpuCull = false; } },
    { key: 'cpu-on', name: 'levels, picked on the CPU', enter(draw) { HD.gpuCull = false; return withLevels(draw); } },
  ] : [
    { key: 'off', name: 'every copy whole', enter() { HD.copies = false; } },
    { key: 'on', name: 'detail levels', enter: withLevels },
  ];
  return {
    v, holds: `${num(firs)} firs of ${num(trisOf(fir))} triangles and ${num(rocks)} rocks of ${num(trisOf(rock))}`,
    modes,
    // a walk round a circle through the trees, 6 metres a second
    path(t, cam) { const R = span * .28, a = t * 6 / R; cam.position.set(Math.cos(a) * R, 6, Math.sin(a) * R); cam.lookAt(Math.cos(a + .5) * R * 1.4, 4, Math.sin(a + .5) * R * 1.4); sun.follow(cam.position.x, 0, cam.position.z); },
    pairs: gpu ? [['off', 'on'], ['cpu-off', 'cpu-on']] : null,
    tell() { return null; },
    uncounted() { return [kf, kr].some(m => !!m.userData.gpuTwin?.isGpu?.()); },
    dispose() { HD.copies = was.copies; HD.gpuCull = was.cull; props.clear(); clear(v, [fir, rock]); },
  };
}

/* ---------- village: real surface detail ---------- */
function village({ gs, HD, size }) {
  const T = gs.THREE, n = Math.max(3, Math.round(12 * size)), { v, sun } = view(gs, 200, .003), step = 13, len = Math.ceil(n / 2) * step;
  const ground = new T.Mesh(new T.PlaneGeometry(len + 120, 160).rotateX(-Math.PI / 2), gs.hd.pbr('#7b7468', { rough: .95 })); ground.receiveShadow = true; v.scene.add(ground);
  const STYLES = ['brick', 'stone', 'timber'], houses = [];
  for (let i = 0; i < n; i++) {
    const side = i % 2 ? 1 : -1, h = gs.models.building({ style: STYLES[i % 3], w: 9, d: 7, floors: 1 + (i % 3 === 1), roof: 'gable', seed: i % 3 });
    h.position.set(-len / 2 + step / 2 + Math.floor(i / 2) * step, 0, side * 10); h.rotation.y = side > 0 ? Math.PI : 0; v.scene.add(h); houses.push(h);
  }
  const meshes = []; for (const h of houses) h.traverse(o => { if (o.isMesh) meshes.push(o); });
  let flat = 0; for (const m of meshes) flat += trisOf(m.geometry);
  const got = () => meshes.filter(m => m.userData.relief === 'ready'), shown = () => [...(v.details?.map.values() || [])].filter(e => e.relief && e.twin && !(e.twin.layers.mask & HELD));
  let on = false;
  const autoWas = HD.autoRelief; HD.autoRelief = false;   // (flat until the run that turns it on: then made as a game gets it by itself, the cheaper way)
  const sum = { n: 0, tris: 0, px: 0, t: 0 };   // what the surfaces drew a frame and how finely, for tell(): counted from the start of the timed run
  return {
    v, holds: `${n} houses, ${num(flat)} triangles before their surfaces are built`,
    modes: [
      { key: 'off', name: 'flat walls and roofs', enter() { if (on) { for (const h of houses) gs.models.relief(h, false); on = false; } } },
      { key: 'on', name: 'real surface detail', async enter(draw) {
        on = true; for (const h of houses) gs.models.relief(h, { auto: true });
        let done = false; Promise.all(houses.map(h => gs.models.relief.ready(h))).then(() => { done = true; }, () => { done = true; });
        const made = await until(draw, () => done), build = made + await until(draw, () => shown().length >= got().length, 20000);
        let tris = 0; for (const e of shown()) tris += e.relief.info?.tris || 0;
        return { build, made, note: done ? `${got().length} surfaces made of ${num(tris)} triangles` : 'the surfaces did not arrive in time' };
      } },
    ],
    // a walk along the pavement and back, 2.5 metres a second and two from the house fronts (where a wall's
    // bricks are big enough in the picture to be worth their triangles), looking along the street and up at the roofs
    path(t, cam) {
      if (t < sum.t) sum.n = sum.tris = sum.px = 0; else if (on) { sum.n++; sum.tris += HD.info.reliefTris || 0; sum.px += HD.info.reliefPx || 0; }
      sum.t = t;
      const L = len + 20, u = (t * 2.5) % (2 * L), x = (u < L ? u : 2 * L - u) - L / 2, dir = u < L ? 1 : -1; cam.position.set(x, 1.7, -4.4); cam.lookAt(x + dir * 9, 2.4 + .8 * Math.sin(t * .7), -5.6 + 3 * Math.sin(t * .5)); sun.follow(x, 0, 0);
    },
    tell() { return on && sum.n ? `the surfaces ${num(sum.tris / sum.n)} triangles a frame, within ${(sum.px / sum.n).toFixed(1)} pixels` : null; },
    dispose() { if (on) for (const h of houses) gs.models.relief(h, false); HD.autoRelief = autoWas; clear(v); },
  };
}

/* ---------- town: hiding what is behind other things, and shadows in tiles ---------- */
function town({ gs, HD, size }) {
  const T = gs.THREE, G = Math.max(3, Math.round(5 * Math.sqrt(size))), P = 26, B = 18, span = G * P, { v, sun } = view(gs, 260, .002), was = { on: HD.occlude, sleep: HD.occludeSleep, tiles: HD.shadowTiles };
  const add = (g, m, x, y, z, cast = true) => { const o = new T.Mesh(g, m); o.position.set(x, y, z); o.castShadow = cast; o.receiveShadow = true; v.scene.add(o); return o; };
  add(new T.PlaneGeometry(span + 120, span + 120).rotateX(-Math.PI / 2), gs.hd.pbr('#77726a', { rough: .95 }), 0, 0, 0, false);
  // An old town: rows of houses with a street between the rows, and every other row half a house along, so
  // that the lanes between the houses of a row end at a house of the next. sz(j): where street j runs between
  // the rows (0..G); X(i, j): where lane i of row j runs (0..G).
  const sz = j => (j - G / 2) * P, X = (i, j) => (i - G / 2) * P + (j % 2) * P / 2;
  const box = new T.BoxGeometry(1, 1, 1), walls = ['#b9a78c', '#a8846c', '#c9c2b4'].map(c => gs.hd.pbr(c, { rough: .85 }));
  // round every house, things of a few thousand triangles each: from anywhere, most of the town is behind a house
  const pts = []; for (let k = 0; k <= 40; k++) { const u = k / 40; pts.push(new T.Vector2(.18 + .34 * Math.sin(u * 2.6) ** 2 * (1 - u * .35), u * 1.3)); }
  const kinds = [
    [new T.TorusKnotGeometry(.5, .18, 160, 16), gs.hd.pbr('#8a6a3a', { rough: .4, metal: .8 }), 1.2],
    [new T.LatheGeometry(pts, 48), gs.hd.pbr('#b0623f', { rough: .8 }), 0],
    [boulder(T, 24, .7, 2), gs.hd.pbr('#9a948a', { rough: .7 }), .55],
    [new T.BoxGeometry(1.1, 1.1, 1.1, 12, 12, 12), gs.hd.pbr('#8a7150', { rough: .9 }), .55],
  ];
  let things = 0, tris = 0;
  for (let j = 0; j < G; j++) for (let i = 0; i < G; i++) {
    const bx = X(i, j) + P / 2, bz = sz(j) + P / 2, h = 9 + ((i * 7 + j * 3) % 4) * 2.5;
    add(box, walls[(i + j * 2) % 3], bx, h / 2, bz).scale.set(B, h, B);
    for (let side = 0; side < 4; side++) for (let k = 0; k < 4; k++) {
      const [g, m, y] = kinds[(i + j * 3 + k + side) % 4], a = -6.75 + k * 4.5, b = (side & 1 ? 1 : -1) * (B / 2 + 1.2), o = add(g, m, bx + (side < 2 ? a : b), y, bz + (side < 2 ? b : a));
      o.rotation.y = (i * 5 + j * 3 + k + side) * .7; things++; tris += trisOf(g);
    }
  }
  // a few carts drive up and down the streets, so that things move in front of and behind the houses
  const carts = []; for (let c = 0; c < Math.max(2, G - 1); c++) carts.push(add(new T.BoxGeometry(3.4, 1.6, 2), gs.hd.pbr('#5d6f8a', { rough: .6 }), 0, .9, sz(1 + c % (G - 1)) + 1.6));
  // the walk: up through the town by the lanes (each ends at a house: round it by the street), along the top,
  // back down by the next lanes and along the bottom; 5 metres a second, looking where it is going
  const way = [], c0 = (G >> 1) - 1;
  for (let j = 0; j < G; j++) way.push([X(c0, j), sz(j)], [X(c0, j), sz(j + 1)]);
  for (let j = G - 1; j >= 0; j--) way.push([X(c0 + 1, j), sz(j + 1)], [X(c0 + 1, j), sz(j)]);
  const legs = way.map((p, i) => { const q = way[(i + 1) % way.length]; return Math.hypot(q[0] - p[0], q[1] - p[1]); }), per = legs.reduce((a, b) => a + b, 0), look = new T.Vector3();
  const at = (u, p) => { u = ((u % per) + per) % per; let i = 0; while (u > legs[i]) u -= legs[i++]; const a = way[i], b = way[(i + 1) % way.length], k = legs[i] ? u / legs[i] : 0; return p.set(a[0] + (b[0] - a[0]) * k, 1.7, a[1] + (b[1] - a[1]) * k); };
  const sum = { n: 0, hid: 0, tris: 0, ms: 0, t: 0, sh: 0, shd: 0, shn: 0, sh0: 0, shd0: 0, first: true };
  return {
    v, holds: `${G * G} houses with ${num(things)} statues, urns, rocks and crates of ${num(tris)} triangles round them`,
    modes: [
      { key: 'off', name: 'all that is in view', enter() { HD.occlude = false; HD.shadowTiles = true; } },
      // (kept at work all through: in a game it rests for a while wherever it saves next to nothing, which would hide what it costs here)
      { key: 'on', name: 'hidden things left out', async enter(draw) { HD.occlude = true; HD.occludeSleep = false; HD.shadowTiles = true; for (let i = 0; i < 12; i++) await draw(); } },
      // the run above once more with the sun's shadow map as it used to be: the sun a texel at a time, and the map drawn whole whenever it or anything under it moves
      { key: 'whole', name: 'shadows drawn whole', async enter(draw) { HD.occlude = true; HD.occludeSleep = false; HD.shadowTiles = false; for (let i = 0; i < 12; i++) await draw(); } },
    ],
    pairs: [['off', 'on'], ['whole', 'on', 'shadows in tiles against shadows drawn whole']],
    path(t, cam) {
      // (what the last frame left out and what its shadow maps took, for tell(): counted from the start of the timed run)
      const I = HD.info, sh = I.shTris || 0, shd = I.shCalls || 0;
      if (t < sum.t) { sum.n = sum.hid = sum.tris = sum.ms = sum.sh = sum.shd = sum.shn = 0; sum.first = true; }
      else {
        sum.n++; if (HD.occlude !== false) { sum.hid += I.occluded || 0; sum.tris += I.occTris || 0; sum.ms += I.occMs || 0; }
        // (the shadow counts run on from frame to frame: a frame's share is what they rose by since the frame before, and the run's first frame has none before it)
        if (!sum.first) { sum.shn++; sum.sh += sh - sum.sh0; sum.shd += shd - sum.shd0; } sum.first = false;
      }
      sum.t = t; sum.sh0 = sh; sum.shd0 = shd;
      at(t * 5, cam.position); at(t * 5 + 7, look); cam.lookAt(look.x, 2.4 + .6 * Math.sin(t * .6), look.z);
      for (let c = 0; c < carts.length; c++) carts[c].position.x = ((t * 3 + c * 17) % span) - span / 2;
      sun.follow(cam.position.x, 0, cam.position.z);
    },
    tell() {
      if (!sum.n) return null;
      const shadows = `shadow maps ${num(sum.sh / Math.max(1, sum.shn))} triangles in ${num(sum.shd / Math.max(1, sum.shn))} draws a frame`;
      // (what a game's view would do here by itself: it rests wherever what it leaves out is worth less than finding it costs)
      const pays = HD.info.occPays, verdict = pays == null ? '' : pays ? ' (worth it here: a game keeps it on)' : ' (not worth it here: a game rests it)';
      return HD.occlude === false ? shadows : `${num(sum.hid / sum.n)} things of ${num(sum.tris / sum.n)} triangles left out a frame, found in ${(sum.ms / sum.n).toFixed(2)} ms${verdict} · ${shadows}`;
    },
    dispose() { HD.occlude = was.on; HD.occludeSleep = was.sleep; HD.shadowTiles = was.tiles; clear(v); },
  };
}

/* ---------- square: crowds ---------- */
function square({ gs, HD, size, gpu }) {
  const T = gs.THREE, skinWas = HD.gpuSkin, { human, creature } = gs.models, N = Math.max(24, Math.round(300 * size)), span = 26 + 44 * Math.sqrt(N / 300), { v, sun } = view(gs, 220, .002);
  const ground = new T.Mesh(new T.PlaneGeometry(span + 160, span + 160).rotateX(-Math.PI / 2), gs.hd.pbr('#8a8478', { rough: .95 })); ground.receiveShadow = true; v.scene.add(ground);
  // houses round it, so the place has edges and the low sun something to throw across it
  const box = new T.BoxGeometry(1, 1, 1), walls = ['#b9a78c', '#a8846c', '#c9c2b4'].map(c => gs.hd.pbr(c, { rough: .85 })), R0 = span / 2 + 9;
  for (let i = 0; i < 16; i++) { const a = i / 16 * 6.283, h = 8 + (i * 5 % 4) * 2, o = new T.Mesh(box, walls[i % 3]); o.position.set(Math.sin(a) * R0 * 1.25, h / 2, Math.cos(a) * R0 * 1.25); o.rotation.y = a; o.scale.set(R0 * .42, h, 9); o.castShadow = o.receiveShadow = true; v.scene.add(o); }
  // (no hair in strands and no fur: a crowd has neither, and the two runs should draw the same people)
  const SPECS = [{ seed: 11, strands: false }, { seed: 12, sex: 'f', hairStyle: 'bun', body: '#8a3a3a', legs: '#30364a', strands: false }], DOG = { like: 'dog', fur: false };
  // who is where: each walks, runs or stands on a circle of its own, so that a run by the clock sees the same square whatever its frame rate
  const R = gs.math.rng(5), who = [];
  for (let i = 0; i < N; i++) {
    const kind = i % 6 === 5 ? 2 : i % 2, k = R(), move = k < .14 ? 'idle' : k < .28 ? 'run' : 'walk', sp = move === 'idle' ? 0 : move === 'run' ? 3.2 + R() * .6 : 1.2 + R() * .3;
    who.push({ kind, move, sp, cx: (R() - .5) * span * .8, cz: (R() - .5) * span * .8, r: 3 + R() * 9, a0: R() * 6.283, dir: R() < .5 ? 1 : -1, size: .95 + R() * .1, x: 0, z: 0, turn: 0 });
  }
  const place = (w, t) => { const a = w.a0 + w.dir * w.sp * t / w.r; w.x = w.cx + w.r * Math.sin(a); w.z = w.cz + w.r * Math.cos(a); w.turn = Math.atan2(w.dir * Math.cos(a), -w.dir * Math.sin(a)); };
  const folk = new T.Group(); v.scene.add(folk);
  let crowd = null, made = null, mode = '', twins = [], members = [];
  // the people are sculpted the first time a phone meets them (kept on it afterwards), then stood in the square both ways
  const make = draw => made ||= (async () => {
    const t0 = performance.now(); let done = false, err = null;
    Promise.all([human.ready(SPECS), creature.ready([DOG])]).then(() => { done = true; }, e => { err = e; done = true; });
    await until(draw, () => done); if (err) throw err; if (!done) throw new Error('the people were not sculpted in time');
    const src = [human(SPECS[0]), human(SPECS[1]), creature(DOG)];
    crowd = new gs.props.Crowd(v, { of: src, moves: ['idle', 'walk', 'run'] });
    for (const w of who) {
      place(w, 0);
      const f = src[w.kind].twin(); f.scale.multiplyScalar(w.size); f.rig.play(w.move); folk.add(f); twins.push(f);
      v.detail(f, false);   // (each at its own levels, as the crowd's members are at theirs: this weighs the crowd against skeletons, and cluster detail, which takes people on bones too, is weighed in the valley)
      members.push(crowd.add({ x: w.x, z: w.z, turn: w.turn, kind: w.kind, move: w.move, size: w.size }));
    }
    return performance.now() - t0;
  })();
  // (the first run waits for the sculpting and says how long it took)
  // (the crowd's run has the skeleton people out of the scene, not just switched off: a game with a crowd has none, and
  // the view walks everything in its scene each frame, hidden or not. Left in, 19,000 hidden parts cost the crowd's
  // run most of its code time on the first phone to try it)
  // (on WebGPU the skeleton people are posed once a frame on the chip, for every pass; 'each' poses them in each pass's
  // vertex shader as three does, as WebGL still does)
  const enter = key => async draw => { HD.gpuSkin = key === 'each' ? false : skinWas; if (key === 'each') key = 'off'; const first = !made, build = await make(draw); mode = key; folk.visible = key === 'off'; if (key === 'off') { if (!folk.parent) v.scene.add(folk); } else folk.removeFromParent(); crowd.visible = key === 'on'; crowd.update(0); for (let i = 0; i < 4; i++) await draw(); return first ? { build, note: 'two people and a dog sculpted' } : null; };
  const sum = { n: 0, ms: 0, sent: 0, draws: 0, t: 0 }, ahead = new T.Vector3();
  return {
    v, holds: `${num(N)} people and dogs walking, running and standing in a square`,
    modes: [
      ...gpu ? [{ key: 'each', name: 'a skeleton each, posed in each pass', enter: enter('each') }] : [],
      { key: 'off', name: gpu ? 'a skeleton each, posed once' : 'a skeleton each', enter: enter('off') },
      { key: 'on', name: 'one crowd', enter: enter('on') },
    ],
    pairs: gpu ? [['each', 'off', 'posed once a frame on the chip against posed in each pass'], ['off', 'on']] : null,
    // a walk in a figure of eight through the middle of them, 1.5 metres a second, looking where it is going
    path(t, cam) {
      const P = (u, p) => { const a = u * 1.5 / (span * .22); return p.set(Math.sin(a) * span * .3, 1.7, Math.sin(a * 2) * span * .16); };
      P(t, cam.position); P(t + 3, ahead); cam.lookAt(ahead.x, 1.4, ahead.z); sun.follow(cam.position.x, 0, cam.position.z);
      if (!crowd) return;
      const dt = t > sum.t ? Math.min(1, t - sum.t) : 0, t0 = performance.now();
      if (t < sum.t) sum.n = sum.ms = sum.sent = sum.draws = 0;
      sum.t = t; cam.updateMatrixWorld();
      for (let i = 0; i < who.length; i++) {
        const w = who[i]; place(w, t);
        if (mode === 'off') { const f = twins[i]; f.position.set(w.x, 0, w.z); f.rotation.y = w.turn; f.rig.update(dt, { speed: w.sp }); f.see(cam, 800); }
        else { const m = members[i]; m.x = w.x; m.z = w.z; m.turn = w.turn; }
      }
      if (mode === 'on') { crowd.update(dt); sum.sent += crowd.info.drawn; sum.draws += crowd.info.draws; }
      sum.ms += performance.now() - t0; sum.n++;
    },
    tell() {
      if (!sum.n) return null;
      const posed = `posed in ${(sum.ms / sum.n).toFixed(2)} ms a frame`;
      return mode === 'on' ? `${posed} · ${num(sum.sent / sum.n)} of ${num(N)} sent to be drawn a frame, in ${num(sum.draws / sum.n)} draws` : posed;
    },
    dispose() { HD.gpuSkin = skinWas; crowd?.dispose(); folk.removeFromParent(); folk.clear(); twins = []; members = []; clear(v); },   // (the people's shapes are the kit's own: not freed here)
  };
}

/* ---------- field: ground that takes marks ---------- */
function field({ gs, size }) {
  const T = gs.THREE, { human, creature, vehicle } = gs.models, { Land, Marks, Wind } = gs.outdoors, N = Math.max(2, Math.round(8 * size)), { v, sun } = view(gs, 260, .002);
  // gentle ground: sand to the west, bare earth to the east, grass between them
  const sm = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  const lie = (x, z) => .25 * Math.sin(x * .21 + 1) * Math.sin(z * .17) + .06 * Math.sin(x * .8) * Math.cos(z * .7);
  const sand = (x, z) => 1 - sm(-5, -3.6, x + .8 * Math.sin(z * .5)), mud = (x, z) => sm(3.6, 5, x + .8 * Math.sin(z * .45 + 2)), grass = (x, z) => (1 - sand(x, z)) * (1 - mud(x, z));
  const land = new Land({ kind: lie, size: 120, segments: Math.max(24, Math.round(120 * Math.sqrt(size))), material: new T.MeshStandardMaterial({ color: '#ffffff', roughness: .95, vertexColors: true }) }); v.scene.add(land.object);
  { const g = land.mesh.geometry, n = g.attributes.position.count, w = land.segments + 1, s = land.size / land.segments, col = new Float32Array(n * 3), cs = new T.Color('#cdb684'), cm = new T.Color('#4a3d2e'), cg = new T.Color('#55662f'), c = new T.Color();
    for (let i = 0; i < n; i++) { const x = -land.size / 2 + (i % w) * s, z = -land.size / 2 + Math.floor(i / w) * s; c.copy(cg).lerp(cs, sand(x, z)).lerp(cm, mud(x, z)); col.set([c.r, c.g, c.b], i * 3); }
    g.setAttribute('color', new T.BufferAttribute(col, 3)); }
  const wind = new Wind({ x: 2.2, z: .8 }); land.wind = wind;
  // (no roofs here: the weather lies on everything, and keeps no map of what the sky can see)
  const weather = new gs.sky.Weather(v, { kind: 'clear', level: true, wind });
  const marks = new Marks(v, { land, weather, sand, mud, grass, wind });
  land.meadow({ reach: 14, gap: .32, height: .4, blades: 8, where: grass });
  // who goes round it, each on a ring of its own, so that a run by the clock sees the same field whatever its frame rate
  const SPECS = [{ seed: 11, strands: false }, { seed: 12, sex: 'f', hairStyle: 'bun', body: '#8a3a3a', legs: '#30364a', strands: false }], DOG = { like: 'dog', fur: false };
  const who = [], ring = (thing, r, sp, a0, dir, o = {}) => { who.push({ thing, r, sp, a0, dir, ...o }); v.scene.add(thing); marks.watch(thing, o.watch || {}); return thing; };
  ring(vehicle('car', { style: 'jeep', seed: 4 }), 12.5, 4, 3.6, 1, { car: true });
  if (size >= .5) ring(vehicle('tank', { seed: 2 }), 15.5, 2.4, 1, -1, { car: true });
  const place = (w, t, dt) => {
    const a = w.a0 + w.dir * w.sp * t / w.r, x = w.r * Math.cos(a), z = w.r * Math.sin(a), vx = -Math.sin(a) * w.dir, vz = Math.cos(a) * w.dir, th = w.thing;
    th.position.set(x, land.height(x, z), z); th.rotation.y = Math.atan2(vx, vz) + (w.car ? Math.PI : 0);
    if (w.human) { th.rig.blend({ idle: 0, walk: 1.4, jog: 3.4, run: 5.6 }, w.sp); th.rig.update(dt, { speed: w.sp }); th.see(v.cam, 800); }
    else if (w.dog) th.move(dt, w.sp, {});
    else th.move(dt, w.sp, { steer: -w.dir * .3 });
    th.updateMatrixWorld(true);
  };
  // the people are sculpted the first time a phone meets them (kept on it afterwards)
  let made = null, on = false;
  const make = draw => made ||= (async () => {
    const t0 = performance.now(); let done = false, err = null;
    Promise.all([human.ready(SPECS), creature.ready([DOG])]).then(() => { done = true; }, e => { err = e; done = true; });
    await until(draw, () => done); if (err) throw err; if (!done) throw new Error('the people were not sculpted in time');
    const src = [human(SPECS[0]), human(SPECS[1])];
    for (let i = 0; i < N; i++) ring(i < 2 ? src[i] : src[i % 2].twin(), 9.5 - i * .9, 1.3 + (i % 3) * .12, i * 2.4, i % 2 ? -1 : 1, { human: true });
    ring(creature(DOG), 5.2, 2.4, .5, 1, { dog: true, watch: { feet: 4, size: .075, shape: 'paw', gap: .16, long: .5, pace: .42, press: .6, radius: .25 } });
    return performance.now() - t0;
  })();
  const enter = key => async draw => { const first = !made, build = await make(draw); on = key === 'on'; marks.clear(); sum.t = 1e9; for (let i = 0; i < 4; i++) await draw(); return first ? { build, note: 'two people and a dog sculpted' } : null; };
  const sum = { n: 0, ms: 0, t: 1e9 }, lead = new T.Vector3(), ahead = new T.Vector3();
  return {
    v, holds: `${num(N)} people, a dog${size >= .5 ? ', a jeep and a tank' : ' and a jeep'} going round a field of sand, grass and bare earth, in snow, then on wet earth, then dry`,
    modes: [
      { key: 'off', name: 'ground that takes no marks', enter: enter('off') },
      { key: 'on', name: 'prints, tracks, parted grass', enter: enter('on') },
    ],
    // The weather goes round every 18 seconds: snow lying, a thaw to wet earth, drying out, snow again. The
    // camera walks behind the first of the people, looking down at the ground ahead of them.
    path(t, cam) {
      const back = t < sum.t, dt = back ? 0 : Math.min(1, t - sum.t), c = t % 18;
      if (back) { sum.n = sum.ms = 0; marks.clear(); }
      sum.t = t;
      weather.snow = 1 - sm(5, 6.5, c) + sm(16.5, 18, c); weather.wet = sm(5, 6.5, c) - sm(11, 12.5, c); weather.pools = .5 * weather.wet;
      for (const w of who) place(w, t, dt);
      const w0 = who.find(w => w.human) || who[0], a = w0.a0 + w0.dir * w0.sp * t / w0.r, hx = -Math.sin(a) * w0.dir, hz = Math.cos(a) * w0.dir;
      lead.copy(w0.thing.position); cam.position.set(lead.x - hx * 3.2 - hz * 1.1, lead.y + 1.7, lead.z - hz * 3.2 + hx * 1.1); ahead.set(lead.x + hx * 1.6, lead.y + .3, lead.z + hz * 1.6); cam.lookAt(ahead);
      cam.updateMatrixWorld(); sun.follow(cam.position.x, 0, cam.position.z);
      wind.update(dt); weather.update(dt);
      if (on) { const t0 = performance.now(); marks.update(dt, cam.position); sum.ms += performance.now() - t0; sum.n++; }
      land.update(dt, cam);
    },
    tell() { return on && sum.n ? `${num(marks.count)} marks kept, ${num(marks.drawn)} tiles of them drawn, made in ${(sum.ms / sum.n).toFixed(2)} ms a frame` : null; },
    dispose() { marks.dispose(); weather.dispose(); land.meadow(false); for (const w of who) w.thing.removeFromParent(); clear(v); },   // (the people's and vehicles' shapes are the kit's own: not freed here)
  };
}

/* ---------- yard: smoke and fire that flow ---------- */
function yard({ gs, size, gpu }) {
  const T = gs.THREE, { Gas } = gs.gas, { v, sun } = view(gs, 140, .004);
  const stone = gs.hd.pbr('#8d8a84', { rough: .9 }), wood = gs.hd.pbr('#5a3a22', { rough: .85 }), iron = gs.hd.pbr('#3a3d42', { rough: .55, metal: .6 }), brick = gs.hd.pbr('#8a4a3a', { rough: .9 });
  const add = (geo, mat, x, y, z) => { const m = new T.Mesh(geo, mat); m.position.set(x, y, z); m.castShadow = m.receiveShadow = true; v.scene.add(m); return m; };
  const ground = add(new T.PlaneGeometry(90, 90).rotateX(-Math.PI / 2), gs.hd.pbr('#6f6a5e', { rough: .95 }), 0, 0, 0); ground.castShadow = false;
  // a yard with walls on two sides: a camp fire under a beam on two posts, a chimney, a burning drum
  add(new T.BoxGeometry(12, 3.4, .4), stone, 0, 1.7, -4.4); add(new T.BoxGeometry(.4, 3.4, 9), stone, -5.4, 1.7, 0);
  add(new T.CylinderGeometry(.09, .09, 1.3, 8).rotateZ(1.2), wood, -1.6, .15, .4); add(new T.CylinderGeometry(.09, .09, 1.3, 8).rotateZ(-1.2).rotateY(1), wood, -1.6, .15, .4);
  add(new T.BoxGeometry(2.4, .4, .6), wood, -1.6, 2.5, .4); add(new T.BoxGeometry(.16, 2.4, .16), wood, -2.7, 1.2, .4); add(new T.BoxGeometry(.16, 2.4, .16), wood, -.5, 1.2, .4);
  add(new T.BoxGeometry(.7, 2.4, .7), brick, 2.4, 1.2, -1.8); add(new T.CylinderGeometry(.32, .32, .9, 16), iron, 1.6, .45, 1.6);
  // the gas of the run that is on: none, the smaller version (soft puffs, in JavaScript), or the gas on the graphics chip
  const BOX = [-4.2, 0, -3.4, 4.2, 6.2, 3.2], k = Math.min(1, Math.max(.12, size));
  let gas = null;
  const set = key => {
    gas?.dispose(); gas = null; if (key === 'none') return;
    gas = new Gas(v, { box: BOX, kind: 'fire', lamp: true, gpu: key === 'chip', cells: size >= 1 ? undefined : Math.round((key === 'chip' ? Gas.max() : 12000 * 2.5) * k) });
    gas.fire({ x: -1.6, y: .25, z: .4, size: 1.1 }); gas.box({ x: -1.6, y: 2.5, z: .4, w: 2.4, h: .4, d: .6 });   // (its flames and smoke go round the beam)
    gas.smoke({ x: 2.4, y: 2.6, z: -1.8, size: .9, rate: 1.6, heat: .8, tint: .5 });
    gas.fire({ x: 1.6, y: 1, z: 1.6, size: .6, power: .8 }); gas.tube({ x: 1.6, y: .45, z: 1.6, r: .32, h: .9 });
  };
  const sum = { n: 0, ms: 0, t: 1e9, next: 3 };
  const enter = key => async draw => { set(key); sum.t = 1e9; for (let i = 0; i < 6; i++) await draw(); };
  return {
    v, holds: 'a camp fire under a beam, a chimney smoking in a wind that swings round, a burning drum and an explosion every seven seconds',
    modes: [
      { key: 'none', name: 'no smoke or fire', enter: enter('none') },
      { key: 'puffs', name: 'the smaller version', enter: enter('puffs') },
      ...(gpu ? [{ key: 'chip', name: 'on the graphics chip', enter: enter('chip') }] : []),
    ],
    pairs: gpu ? [['none', 'puffs', 'the smaller version (soft puffs) against no smoke or fire'], ['none', 'chip', 'the gas on the graphics chip against no smoke or fire'], ['puffs', 'chip', 'on the graphics chip against the smaller version']]
      : [['none', 'puffs', 'the smaller version (soft puffs) against no smoke or fire']],
    // the camera swings round the open side of the yard; the gas takes its steps by the clock, so every run sees the same fire
    path(t, cam) {
      const back = t < sum.t, dt = back ? 0 : Math.min(.1, t - sum.t), a = .9 + .7 * Math.sin(t * .25);
      if (back) { sum.n = sum.ms = 0; sum.next = 3; gas?.clear(); }
      sum.t = t;
      cam.position.set(Math.sin(a) * 8, 2.1 + .4 * Math.sin(t * .3), Math.cos(a) * 8); cam.lookAt(-.2, 2, -.2); cam.updateMatrixWorld(); sun.follow(0, 0, 0);
      if (!gas) return;
      gas.wind.x = .9 * Math.sin(t * .35); gas.wind.z = .3 * Math.cos(t * .23);
      if (t >= sum.next) { sum.next += 7; gas.burst(.3, .8, -1.2, { size: 1.8 }); }
      const t0 = performance.now(); gas.update(dt); sum.ms += performance.now() - t0; sum.n++;
    },
    tell() {
      if (!gas || !sum.n) return null;
      const cells = `${num(gas.cells)} cells of ${Math.round(gas.cell * 100)} cm`, ms = `${(sum.ms / sum.n).toFixed(2)} ms of the kit's code a frame`;
      return gas.backend === 'gpu' ? `${cells} on the graphics chip, ${ms}` : `${cells} in JavaScript, ${num(gas.puffs.shown || 0)} puffs drawn, ${ms}`;
    },
    dispose() { gas?.dispose(); gas = null; clear(v); },
  };
}

/* ---------- cliff: land with cliffs, caves and overhangs ---------- */
function cliff({ gs, size }) {
  const T = gs.THREE, { human } = gs.models, { Land, looks } = gs.outdoors, { v, sun } = view(gs, 320, .0015), amb = v.hemi.intensity;
  const sm = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  // a valley in the west, a plateau in the east, a cliff between them that wanders, and a spur that stands out of it
  const lie = (x, z) => 16 * sm(-5, 5, x + 6 * Math.sin(z * .05) + 3 * Math.sin(z * .13 + 1) + 14 * Math.exp(-(((z - 10) / 9) ** 2)) - 4) + .8 * Math.sin(x * .07) * Math.cos(z * .06) + .3 * Math.sin(x * .19 + 2) * Math.sin(z * .23);
  const land = new Land({ kind: lie, size: 160, segments: Math.max(32, Math.round(96 * Math.sqrt(size))), colours: [[-2, '#6f7d43'], [3, '#63783a'], [9, '#857f66'], [15, '#5f7436'], [19, '#6f7d43']] }); v.scene.add(land.object);
  // the rock: beds and ledges where the land is steep, a cave under the spur from the valley on one side of it to
  // the valley on the other, an arch on the valley floor and a shelf that stands out of the cliff
  const ROCK = { seed: 3, cell: size >= .5 ? .4 : .8,
    caves: [{ path: [[-3, lie(-3, -6) + 2.1, -5], [-4.5, lie(-3, -6) + 2.3, 10], [-3, lie(-3, 32) + 2.1, 31]], radius: 2.6 }],
    shapes: [{ arch: [9, 5.5, 2.2, 3], at: [-22, lie(-22, 28) - .5, 28], turn: .5 }, { box: [8, 1.8, 6], at: [8.5, 10, -25], turn: .1 }] };
  // the walk: a ring through the cave and under the arch, a point every quarter of a metre. How high each point
  // is comes from the land as it is in this run (land.floor(): without the rock the walk goes over the spur).
  const ring = new T.CatmullRomCurve3([[-12, -24], [-5, -14], [-3, -5], [-4.5, 10], [-3, 31], [-8, 38.5], [-18.2, 35], [-22, 28], [-25.8, 21], [-28, 8], [-23, -10]].map(([x, z]) => new T.Vector3(x, 0, z)), true, 'centripetal');
  const LEN = ring.getLength(), NP = Math.round(LEN / .25), pts = ring.getSpacedPoints(NP).slice(0, NP), ys = new Float32Array(NP), sk = new Float32Array(NP), tmp = new Float32Array(NP), SPEED = 4;
  const soften = (a, n) => { for (let pass = 0; pass < 2; pass++) { for (let i = 0; i < NP; i++) { let t = 0; for (let k = -n; k <= n; k++) t += a[(i + k + NP) % NP]; tmp[i] = t / (2 * n + 1); } a.set(tmp); } };
  const lay = () => {
    let y = land.height(pts[0].x, pts[0].z);
    for (let i = 0; i < NP; i++) { ys[i] = y = land.floor(pts[i].x, y, pts[i].z); sk[i] = land.sky(pts[i].x, y + 1.7, pts[i].z); }
    soften(ys, 3); soften(sk, 8);
  };
  // people standing about, for the size of things: at the cave's mouth, in it, under the arch, on the cliff top
  const SPECS = [{ seed: 11, strands: false }, { seed: 12, sex: 'f', hairStyle: 'bun', body: '#8a3a3a', legs: '#30364a', strands: false }], SPOTS = [[-5.5, -9, 2, 2.4], [-3.6, 14, 2, 3], [-21, 26.5, 2, .4], [1.5, 6, 40, -1.9]];
  const folk = []; let made = null, on = false, rockMs = 0;
  const make = draw => made ||= (async () => {
    const t0 = performance.now(); let done = false, err = null;
    human.ready(SPECS).then(() => { done = true; }, e => { err = e; done = true; });
    await until(draw, () => done); if (err) throw err; if (!done) throw new Error('the people were not sculpted in time');
    const src = SPECS.map(o => human(o));
    SPOTS.forEach(([x, z, , turn], i) => { const p = i < 2 ? src[i] : src[i % 2].twin(); p.position.set(x, 0, z); p.rotation.y = turn; v.scene.add(p); folk.push(p); });
    return performance.now() - t0;
  })();
  const enter = key => async draw => {
    const first = !made, build = await make(draw); on = key === 'on'; let ms = null;
    land.meadow(false);
    if (on) { const t0 = performance.now(), fresh = !rockMs; land.rocks(ROCK); looks.rock(land.rock.material, { mossy: 0 }); if (fresh) ms = rockMs = Math.max(1, performance.now() - t0); }
    else land.rocks(false);
    land.meadow({ reach: 14, gap: .34, height: .4, blades: 8 });   // (planted again: grass keeps off the rock)
    lay(); SPOTS.forEach(([x, z, y], i) => { folk[i].position.y = land.floor(x, lie(x, z) < 6 ? lie(x, z) + y : y, z); folk[i].updateMatrixWorld(true); });
    for (let i = 0; i < 4; i++) await draw();
    return ms != null ? { build: ms + (first ? build : 0), note: `rock of ${num(land.rock.tris)} triangles made` + (first ? ', two people sculpted' : '') } : first ? { build, note: 'two people sculpted' } : null;
  };
  const at = (d, out) => { const f = ((d / LEN) % 1 + 1) % 1 * NP, i = Math.floor(f) % NP, j = (i + 1) % NP, u = f - Math.floor(f); out.set(pts[i].x + (pts[j].x - pts[i].x) * u, ys[i] + (ys[j] - ys[i]) * u, pts[i].z + (pts[j].z - pts[i].z) * u); return sk[i] + (sk[j] - sk[i]) * u; };
  const eye = new T.Vector3(), ahead = new T.Vector3(); let last = 1e9;
  return {
    v, holds: 'a walk along the foot of a cliff, through a cave under a spur and under an arch, four people standing about',
    modes: [
      { key: 'off', name: 'the height map alone', enter: enter('off') },
      { key: 'on', name: 'cliffs, a cave, an arch', enter: enter('on') },
    ],
    path(t, cam) {
      const dt = t < last ? 0 : Math.min(1, t - last); last = t;
      const light = at(t * SPEED, eye); at(t * SPEED + 5, ahead);
      cam.position.set(eye.x, eye.y + 1.7, eye.z); cam.lookAt(ahead.x, ahead.y + 1.5, ahead.z); cam.updateMatrixWorld(); sun.follow(eye.x, eye.y, eye.z);
      v.hemi.intensity = amb * (.3 + .7 * light);   // (a game dims its own fill light in a cave: land.sky() says by how much)
      for (const p of folk) { p.rig.blend({ idle: 0, walk: 1.4 }, 0); p.rig.update(dt, { speed: 0 }); p.see(v.cam, 800); }
      land.update(dt, cam);
    },
    tell() { return on && land.rock ? `rock of ${num(land.rock.tris)} triangles in ${num(land.rock.pieces)} pieces, its numbers worked out in ${num(land.rock.ms)} ms` : null; },
    dispose() { land.meadow(false); land.rocks(false); for (const p of folk) p.removeFromParent(); v.hemi.intensity = amb; clear(v); },   // (the people's shapes are the kit's own: not freed here)
  };
}

/* ---------- lane: real bumps on the ground near the camera ---------- */
function lane({ gs, HD, size }) {
  const T = gs.THREE, { Land, looks, groundDetail } = gs.outdoors, { v, sun } = view(gs, 300, .0018), was = HD.groundRelief;
  sun.position.set(-.85, .42, .32).normalize().multiplyScalar(80);   // (a low sun, so the bumps show by their shading)
  const sm = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  // a lane that wanders over low hills, ploughed fields and pasture to one side, a wood and a rocky knoll to the other
  const lie = (x, z) => 2.2 * Math.sin(x * .021 + 1) * Math.cos(z * .017) + .9 * Math.sin(x * .061 + 2) * Math.sin(z * .053) + 3.2 * Math.exp(-(((x + 24) / 14) ** 2 + ((z - 30) / 12) ** 2));
  const road = [], LEN = 220; for (let z = -LEN / 2; z <= LEN / 2; z += 10) road.push([6 * Math.sin(z * .025) + 2 * Math.sin(z * .07), z]);
  const segs = road.slice(0, -1).map((p, i) => [p[0], p[1], road[i + 1][0], road[i + 1][1]]);
  const tex = groundDetail(), normal = tex.normal.clone(); normal.repeat.set(240 / 3.85, 240 / 3.85); normal.needsUpdate = true;
  const mat = new T.MeshStandardMaterial({ color: '#ffffff', roughness: .95, normalMap: normal, normalScale: new T.Vector2(.5, .5) });
  looks.ground(mat, { detail: tex.detail, roads: segs, fields: { size: [40, 26] } });
  const land = new Land({ kind: lie, size: 240, segments: Math.max(24, Math.round(96 * Math.sqrt(size))), material: mat }); v.scene.add(land.object);
  const laneX = z => 6 * Math.sin(z * .025) + 2 * Math.sin(z * .07);
  land.masks((x, z, y, sl) => {
    const off = x - laneX(z), knoll = Math.hypot(x + 24, z - 30);
    return [sm(8, 14, off), sm(-10, -18, off) * sm(18, 24, knoll), Math.max(sm(14, 6, knoll), sm(.2, .35, sl)), sm(4.5, 2.5, Math.abs(off))];
  });
  const SPEED = 1.4, eye = new T.Vector3(), ahead = new T.Vector3();
  const at = (d, out) => { const z = ((d + LEN * .4) % (LEN * .8)) - LEN * .4; out.set(laneX(z) + 1.1, 0, z); out.y = land.height(out.x, out.z); return out; };
  const enter = key => async draw => { HD.groundRelief = key === 'on' ? was : false; for (let i = 0; i < 4; i++) await draw(); return null; };
  return {
    v, land, holds: 'a walk down a rutted lane between ploughed fields and pasture, a wood and a rocky knoll, in a low sun',
    modes: [
      { key: 'off', name: 'the ground flat, its bumps painted', enter: enter('off') },
      { key: 'on', name: 'real bumps near the camera', enter: enter('on') },
    ],
    path(t, cam) {
      at(t * SPEED, eye); at(t * SPEED + 7, ahead);
      cam.position.set(eye.x, eye.y + 1.65, eye.z); cam.lookAt(ahead.x - .6, ahead.y, ahead.z); cam.updateMatrixWorld(); sun.follow(eye.x, eye.y, eye.z);
      land.update(1 / 60, cam);
    },
    tell() { const r = land.relief; return r && r.group.visible ? `${r.plan.levels} rings of ${r.plan.n} squares (${num(r.plan.tris)} triangles), bumps out to ${r.plan.fadeOut} m` : null; },
    dispose() { HD.groundRelief = was; land.dispose(); clear(v); },
  };
}

/* ---------- hall: ray traced reflections ---------- */
function hall({ gs, HD, size, gpu, top = true, held = false }) {
  const T = gs.THREE, pbr = gs.hd.pbr, n = Math.max(3, Math.round(12 * size)), L = n * 7, { v, sun } = view(gs, 260, .001), was = { traced: HD.traced, regen: HD.regen };
  const add = (g, m, x, y, z, shadow = true) => { const o = new T.Mesh(g, m); o.position.set(x, y, z); o.castShadow = shadow; o.receiveShadow = true; v.scene.add(o); return o; };
  add(new T.PlaneGeometry(500, 500).rotateX(-Math.PI / 2), pbr('#8a8478', { rough: .95 }), 0, -.3, 0, false);
  // a polished floor, with a polished panel standing at each end (they show what is behind the camera). (The floor
  // a little rougher than a mirror, the panels mirrors: at 0.07, the line between the two for ray traced
  // reflections, a phone's chip had the floor on one side of it and a build machine on the other)
  const floor = add(new T.BoxGeometry(22, .3, L + 18), pbr('#7c858f', { rough: .08, metal: .9 }), 0, -.15, 0, false);
  const chrome = pbr('#e6e8ea', { rough: .04, metal: 1 }), panelG = new T.BoxGeometry(7, 5, .25), panels = [-1, 1].map(s => add(panelG, chrome, 0, 2.9, s * (L / 2 + 5)));
  // two rows of pillars with a beam across each pair, and a figure on a plinth by each pillar
  const stone = pbr('#b9b0a2', { rough: .8 }), dark = pbr('#4a443c', { rough: .7 }), pillarG = new T.CylinderGeometry(.5, .58, 8, 40, 10), beamG = new T.BoxGeometry(17.2, .7, .9), plinthG = new T.BoxGeometry(1.7, .9, 1.7);
  const q = Math.max(10, Math.round(70 * size)), figures = [0, 1, 2].map(i => boulder(T, q, .95 + i * .12, 3 + i * 1.7)), made = [pbr('#8a6a3c', { rough: .45, metal: .6 }), pbr('#5f7f72', { rough: .6 }), pbr('#a8a29a', { rough: .55 })];
  // over the camera's head as it walks: banners, and lanterns that glow (three of them real lamps)
  const bannerG = new T.BoxGeometry(.12, 2.6, 1.9), flags = ['#d03a30', '#2f6fd0', '#e0b020', '#2fa860'].map(c => pbr(c, { rough: .7 })), lanternG = new T.SphereGeometry(.3, 16, 12);
  const lit = pbr('#ffe6b0', { rough: .6 }); lit.emissive = new T.Color('#ffb850'); lit.emissiveIntensity = 3;
  for (let i = 0; i < n; i++) {
    const z = (i + .5) * 7 - L / 2;
    for (const s of [-1, 1]) {
      const k = i * 2 + (s > 0 ? 1 : 0);
      add(pillarG, stone, s * 8, 4, z); add(plinthG, stone, s * 5.4, .45, z + 3.5); add(figures[k % 3], made[(k + i) % 3], s * 5.4, 1.75 + (k % 3) * .1, z + 3.5);
      add(bannerG, flags[k % 4], s * 3.2, 6.6, z, false);
    }
    add(beamG, dark, 0, 8.35, z); add(lanternG, lit, 0, 7.4, z, false);
  }
  for (const i of new Set([Math.floor(n / 6), Math.floor(n / 2), Math.floor(n * 5 / 6)])) { const lamp = new T.PointLight('#ffd9a0', 8, 24); lamp.position.set(0, 7, (i + .5) * 7 - L / 2); v.scene.add(lamp); }
  // copies (a set of posts down each side): the traced level leaves copies out, and rays find them on the screen
  const posts = new T.InstancedMesh(new T.CylinderGeometry(.09, .11, 1, 10), pbr('#c8a040', { rough: .35, metal: .8 }), n * 4), M = new T.Matrix4();
  for (let i = 0; i < n * 4; i++) posts.setMatrixAt(i, M.makeTranslation((i % 2 ? 1 : -1) * 6.7, .5, (Math.floor(i / 2) + .5) * 3.5 - L / 2));
  posts.instanceMatrix.needsUpdate = true; posts.castShadow = posts.receiveShadow = true; v.scene.add(posts);
  // things that move, each a block of its own in the traced level: glowing orbs drifting down the hall and chrome balls rolling about
  const orbG = new T.SphereGeometry(.32, 20, 14), ballG = new T.SphereGeometry(.6, 40, 28);
  const glows = ['#40e0ff', '#ff5a90', '#80ff60', '#ffd040'].map(c => { const m = pbr(c, { rough: .5 }); m.emissive = new T.Color(c); m.emissiveIntensity = 2.5; return m; });
  const orbs = Array.from({ length: Math.max(2, Math.round(10 * size)) }, (_, i) => add(orbG, glows[i % 4], 0, 3, 0, false)), balls = Array.from({ length: Math.max(1, Math.round(5 * size)) }, () => add(ballG, chrome, 0, .6, 0));
  for (const o of [...orbs, ...balls]) o.userData.moves = true;
  // (by the clock, so every run sees them in the same places)
  const place = t => {
    orbs.forEach((o, i) => { const u = t * (.5 + i * .07) + i * 2.1; o.position.set(Math.sin(u * .7 + i) * 4.2, 2.4 + 1.3 * Math.sin(u * .9 + i * 1.3) + (i % 3) * 1.2, ((u * 2.5 + i * L / orbs.length) % L) - L / 2); });
    balls.forEach((o, i) => { const u = t * .6 + i * 1.9, R = 2.2 + (i % 3) * .5; o.position.set(Math.sin(u) * R, .6, Math.cos(u * 1.3) * R + (i - (balls.length - 1) / 2) * L / (balls.length + 1)); });
  };
  place(0);
  let tris = 0; v.scene.traverse(o => { if (o.isMesh) tris += trisOf(o.geometry) * (o.isInstancedMesh ? o.count : 1); });
  const shiny = [floor, ...panels, ...balls], ahead = new T.Vector3();
  let mode = '';
  const set = (key, traced, on, regen = null, opt = {}) => { mode = key; HD.traced = traced; HD.regen = regen; HD.traceScreen = !!opt.screen; HD.regenLite = opt.lite || 0; if (on) v.reflect(shiny); else { v.reflectors.length = 0; for (const o of shiny) o.userData.gsReflect = false; } };
  const modes = [
    { key: 'none', name: 'no reflections', enter() { set('none', false, false); } },
    { key: 'screen', name: 'from the screen', enter() { set('screen', false, true); } },
  ];
  // (WebGPU only: on WebGL the hall is walked without reflections and with the ones WebGL has)
  // (ray traced first as it was before Ray Regeneration, HD.regen = false, then with it: what the regenerating costs or
  // saves on this chip, and the scene's last mode is the one games get)
  const traced = (key, name, regen, opt) => ({ key, name, async enter(draw) {
    set(key, true, true, regen, opt);
    const t0 = performance.now(); await draw(); await draw();
    if (!HD.info.refl || HD.info.traceOff === 'lost') return null;   // (a quality with no reflections at all, or ray tracing off after it lost the graphics chip, trace-guard.js: nothing to wait for)
    await until(draw, () => HD.info.refl === 'traced', 12000);   // (the ray tracing part is loaded the first time it is wanted)
    await until(draw, () => { const t = HD.info.trace; return !t || (t.builds > 0 && t.tris > 0 && !t.busy); }, 90000);
    for (let i = 0; i < 8; i++) await draw();   // (a chip that won't take the tracing says so in its first frames)
    const t = HD.info.trace;
    return t ? { build: performance.now() - t0, note: t.builds ? `the hall's traced copy made in ${num(t.ms)} ms` : 'the traced copy did not arrive in time' } : null;
  } });
  if (gpu) modes.push(traced('traced-was', 'ray traced, not regenerated', false), traced('traced', 'ray traced', null));
  // (held, the tour's "Ray tracing only": from the screen and ray traced again, drawn on a 60 a second beat as a 3D game
  // is on a phone, so its freezes are the ones a game would have: a chip asked for frames faster than it can make them
  // falls behind with frames waiting, and the run uncapped shows that more than a game would)
  // (and two ways of tracing that the build machine can't judge, against the one games get: screen first, HD.traceScreen,
  // and Ray Regeneration without its catch-up taps, HD.regenLite 2)
  if (gpu && held) modes.push({ ...modes[1], key: 'screen-60', name: 'from the screen, at 60', rate: 60 }, { ...traced('traced-60', 'ray traced, at 60', null), rate: 60 },
    { ...traced('screen-first-60', 'ray traced, screen first, at 60', null, { screen: true }), rate: 60 }, { ...traced('lite-60', 'ray traced, lighter Regeneration, at 60', null, { lite: 2 }), rate: 60 });
  return {
    v, holds: `a polished hall of ${n * 2} pillars and figures, ${num(tris)} triangles, with ${orbs.length + balls.length} things moving`,
    modes,
    pairs: gpu ? [['none', 'screen', 'reflections from the screen against none'], ['screen', 'traced', 'ray traced against from the screen'], ['traced-was', 'traced', 'Ray Regeneration against ray traced without it'], ...held ? [['screen-60', 'traced-60', 'ray traced against from the screen, both at 60 as games are'], ['traced-60', 'screen-first-60', 'screen first against ray traced, both at 60'], ['traced-60', 'lite-60', 'lighter Ray Regeneration against ray traced, both at 60']] : []] : null,
    // a walk down one side of the hall and back up the other, about 3 metres a second, looking a little down at the floor ahead
    path(t, cam) {
      const P = (u, p) => p.set(Math.sin(u) * 2.6, 1.7, Math.cos(u) * (L / 2 - 7)), a = t * 2.2 / (L * .3);
      P(a + .02, ahead); P(a, cam.position); ahead.sub(cam.position).setY(0).normalize().multiplyScalar(11).add(cam.position);
      cam.lookAt(ahead.x, .7, ahead.z); sun.follow(cam.position.x, 0, cam.position.z);
      place(t);
    },
    tell() {
      const t = HD.info.trace;
      if (mode === 'none') return null;
      // (WebGL draws reflections on ultra only: a run that began on WebGPU and lost its graphics chip for good ends there)
      if (!HD.info.refl) return gpu && HD.info.backend === 'webgl' ? 'drawn with WebGL by the end, which draws no reflections at this quality' : 'this quality draws no reflections here';
      if (mode === 'screen') return null;
      if (!t) return HD.info.traceOff === 'lost' ? 'NOT ray traced by the end: ray tracing lost this phone\'s graphics chip, so it was switched off and reflections came from the screen' : 'NOT ray traced: this phone would not take it, and drew reflections from the screen';
      if (mode === 'traced-was') return 'the rays laid over the picture as they were before Ray Regeneration';
      return `traced copy ${num(t.tris)} triangles (${num(t.was)} before simplifying) of ${num(t.things)} things, ${t.movers} of them moving, ${num(t.other + t.left)} left to the screen · ${t.mb} MB on the chip${top && !HD.info.traceOff ? '' : ' · on for this test only: by itself this phone keeps to reflections from the screen'}`;
    },
    dispose() { HD.traced = was.traced; HD.regen = was.regen; clear(v); },
  };
}

/* ---------- parade: smaller meshes ---------- */
function parade({ gs, HD, size }) {
  const T = gs.THREE, { human, creature, vehicle } = gs.models, N = Math.max(2, Math.round(8 * size)), { v, sun } = view(gs, 200, .002);
  const ground = new T.Mesh(new T.PlaneGeometry(240, 240).rotateX(-Math.PI / 2), gs.hd.pbr('#8a8478', { rough: .95 })); ground.receiveShadow = true; v.scene.add(ground);
  // each a person of their own (a face, a build and colours of their own), as a squad's are: so each keeps points of its own
  const TOPS = ['#5a6648', '#6a5a48', '#4a5a6a', '#7a4a3a'];
  const SPECS = Array.from({ length: N }, (_, i) => ({ seed: 31 + i, body: TOPS[i % 4], ...(i % 3 === 1 ? { sex: 'f', hairStyle: 'bun' } : {}) })), BEASTS = [{ like: 'dog', seed: 3 }, { like: 'horse', seed: 5 }];
  const line = new T.Group(); v.scene.add(line);
  let ready = false, mode = '', figures = [], bytes = null, last = 0;
  const stand = () => {
    const out = [], half = (N - 1) / 2 * 1.1;
    SPECS.forEach((s, i) => { const f = human(s); f.position.set(i * 1.1 - half, 0, i % 2 ? -.5 : 0); f.rotation.y = (i % 3 - 1) * .3; f.rig.play('idle'); line.add(f); out.push(f); });
    BEASTS.forEach((s, i) => { const f = creature(s); f.position.set((i ? 1 : -1) * (half + 1.9), 0, .3); f.rotation.y = i ? -.9 : .9; line.add(f); out.push(f); });
    const train = vehicle('train', { style: 'steam', seed: 2, fuse: true, cars: ['van', { style: 'open', load: 'coal' }, 'guard'] }); train.position.set(-6, 0, -9); train.rotation.y = Math.PI / 2; line.add(train);
    return out;
  };
  const drop = () => { const seen = new Set(); line.traverse(o => { if (o.geometry && !seen.has(o.geometry)) { seen.add(o.geometry); o.geometry.dispose(); } }); line.clear(); figures = []; };
  // each run makes them again its own way: the people are sculpted the first time a phone meets them (kept on it afterwards)
  const enter = key => async draw => {
    let build = null;
    if (!ready) {
      const t0 = performance.now(); let done = false, err = null;
      Promise.all([human.ready(SPECS), creature.ready(BEASTS)]).then(() => { done = true; }, e => { err = e; done = true; });
      await until(draw, () => done); if (err) throw err; if (!done) throw new Error('the people were not sculpted in time');
      ready = true; build = performance.now() - t0;
    }
    drop();
    const was = HD.slim; HD.slim = key === 'on';
    try { figures = stand(); } finally { HD.slim = was; }
    mode = key; last = 0;
    for (let i = 0; i < 4; i++) await draw();
    bytes = HD.meshBytes(line);   // (after they have drawn: on WebGPU three.js widens a plain list of bone numbers when it first sends it)
    return build != null ? { build, note: `${num(N)} people, a dog and a horse sculpted` } : null;
  };
  const mb = n => (n / 1048576).toFixed(1);
  return {
    v, holds: `${num(N)} people, each their own, a dog, a horse and a goods train, close up`,
    modes: [
      { key: 'off', name: 'plain floats', enter: enter('off') },
      { key: 'on', name: 'kept small', enter: enter('on') },
    ],
    // a slow walk along the line and back, an arm's length from their faces, stepping back now and then to take in the train
    path(t, cam) {
      const span = N * 1.1 + 5, u = (t * .5) % (span * 2), x = (u < span ? u : span * 2 - u) - span / 2, far = .5 - .5 * Math.cos(t * .21);
      cam.position.set(x, 1.55 + far * 1.2, 2.1 + far * 6); cam.lookAt(x * (1 - far * .6), 1.35, -far * 4); sun.follow(cam.position.x, 0, 0);
      const dt = t > last ? Math.min(.1, t - last) : 0; last = t; cam.updateMatrixWorld();
      for (const f of figures) { if (f.move) f.move(dt, 0); else f.rig.update(dt); f.see?.(cam, 800); }
    },
    tell() { return bytes ? `${num(bytes.points)} points: ${mb(bytes.js)} MB in memory, ${mb(bytes.chip)} MB on the graphics chip` : null; },
    dispose() { drop(); clear(v); },
  };
}

/* ---------- line-up: people that move ---------- */
// What makes a person move and look alive, all of it worked out each frame in code: steps that are really taken
// (src/kit/stride.js), momentum between moves and follow-through (follow.js), a live face (human-face.js) and hands
// that hold (human.js). Off, each person is posed as drawn and nothing more, as people were before.
const S = Math.sin, TAU = Math.PI * 2;
const KNEEL = p => ({ j: { hips: [.04, -.25, 0], spine: [.14 + S(p * TAU) * .006, .2, 0], head: [-.05, .05, 0], legL: [-1.71, 0, .1], shinL: [1.53, 0, 0], footL: [.12, 0, 0], legR: [.38, 0, -.06], shinR: [1.17, 0, 0], footR: [.92, 0, 0], armL: [-.5, 0, .1], foreL: [-1, 0, 0], armR: [-.3, 0, -.1], foreR: [-1.2, 0, 0] }, drop: .27 });
const DUCK = p => ({ j: { hips: [.25, 0, 0], spine: [.62 + S(p * TAU) * .005, 0, 0], head: [.05, 0, 0], legL: [-2.05, 0, .16], shinL: [2.45, 0, 0], footL: [-.17, 0, 0], legR: [-1.9, 0, -.14], shinR: [2.5, 0, 0], footR: [-.38, 0, 0], armL: [-.75, 0, .12], foreL: [-1.3, 0, 0], armR: [-.6, 0, -.1], foreR: [-1.4, 0, 0] }, drop: .311 });
function lineup({ gs, size }) {
  const T = gs.THREE, { human } = gs.models, N = Math.max(3, Math.round(8 * size)), GAP = 2.4, { v, sun } = view(gs, 200, .002);
  const ground = new T.Mesh(new T.PlaneGeometry(240, 240).rotateX(-Math.PI / 2), gs.hd.pbr('#8a8478', { rough: .95 })); ground.receiveShadow = true; v.scene.add(ground);
  const STR = { idle: 0, walk: 1.3, jog: 3.3 };
  // what each does, along the line: a ring walked, quick turns on the spot, a kneel turned this way and that, down to a crouch and
  // up, a rifle held, talking, walking to and fro with stops, and standing easy with a pack on
  const ACTS = ['ring', 'turn', 'kneel', 'stance', 'rifle', 'talk', 'pace', 'pack'];
  const KIT = { pack: { kind: 'pack', colour: '#565a44' }, belt: { colour: '#2b2723', buckle: '#8d8c80' }, webbing: { colour: '#2b2723', y: true, pouches: 2 } };
  const SPECS = Array.from({ length: N }, (_, i) => ({ seed: 51 + i, body: ['#5a6648', '#4a5a6a', '#6a5a48', '#5c636b'][i % 4], ...(ACTS[i % 8] === 'rifle' ? { hands: 'grip' } : {}), ...(ACTS[i % 8] === 'pack' ? { outfit: KIT } : {}), ...(i % 3 === 2 ? { sex: 'f', hairStyle: 'bun' } : {}) }));
  const line = new T.Group(); v.scene.add(line);
  let ready = false, mode = '', who = [], gun = null;
  const rifle = () => {   // a plain stand-in for a rifle, its barrel along -z
    const g = new T.Group(), wood = gs.hd.pbr('#8a5f3c', { rough: .6 }), steel = gs.hd.pbr('#30343a', { rough: .4, metal: .8 });
    const st = new T.Mesh(new T.BoxGeometry(.03, .05, .82), wood), ba = new T.Mesh(new T.CylinderGeometry(.01, .01, .62, 8).rotateX(Math.PI / 2), steel), bu = new T.Mesh(new T.BoxGeometry(.034, .12, .1), wood);
    st.position.set(0, -.005, -.05); ba.position.set(0, .03, -.43); bu.position.set(0, -.05, .32); g.add(st, ba, bu); g.traverse(o => { o.castShadow = true; }); return g;
  };
  const stand = on => {
    who = SPECS.map((s, i) => {
      const f = human(s), r = f.rig, act = ACTS[i % 8], x = (i - (N - 1) / 2) * GAP;
      r.add('kneel', KNEEL, { time: 4, ground: true }); r.add('duck', DUCK, { time: 3.5, ground: true });
      f.position.set(x, 0, 0); r.play(act === 'kneel' ? 'kneel' : 'idle', { fade: 0 }); line.add(f);
      if (act === 'rifle') { gun = gun || rifle(); gun.rotation.set(-.35, Math.PI, 0, 'YXZ'); gun.position.set(-.05, 1.0, .3); f.add(gun); }
      if (!on) { r.steps = false; r.stride?.off(); r.momentum = false; r.follow = null; f.fingers?.({ L: .35, R: .35 }); if (r.face) { r.face.still?.(); r.face = null; } }
      return { f, act, x, yaw: 0, z: 0, sp: 0, pose: '' };
    });
  };
  const drop = () => { gun?.removeFromParent(); line.clear(); who = []; };   // (the people's shapes are the kit's own: not freed here)
  const enter = key => async draw => {
    let build = null;
    if (!ready) {
      const t0 = performance.now(); let done = false, err = null;
      human.ready(SPECS).then(() => { done = true; }, e => { err = e; done = true; });
      await until(draw, () => done); if (err) throw err; if (!done) throw new Error('the people were not sculpted in time');
      ready = true; build = performance.now() - t0;
    }
    drop(); stand(key === 'on'); mode = key; sum.n = sum.ms = sum.steps = 0; sum.t = 0;
    for (let i = 0; i < 4; i++) await draw();
    return build != null ? { build, note: `${num(N)} people sculpted` } : null;
  };
  const toward = (w, want, rate, dt) => { w.yaw += Math.max(-rate * dt, Math.min(rate * dt, want - w.yaw)); };
  const play = (w, pose) => { if (w.pose !== pose) { w.pose = pose; w.f.rig.play(pose, { fade: .2 }); } };
  // each act by the clock, so a slow run and a fast one see the same thing
  const act = (w, t, dt, cam) => {
    const r = w.f.rig; let sp = 0;
    if (w.act === 'ring') { const a = t * 1.3 / .9; w.f.position.set(w.x + .9 * Math.sin(a), 0, .9 * Math.cos(a)); w.yaw = Math.atan2(Math.cos(a), -Math.sin(a)); sp = 1.3; }
    else if (w.act === 'turn') { play(w, 'idle'); toward(w, Math.floor(t / 2.5) % 2 ? 1.1 : -1.1, 4, dt); }
    else if (w.act === 'kneel') { play(w, 'kneel'); toward(w, Math.floor(t / 3) % 2 ? .8 : -.8, 4, dt); }
    else if (w.act === 'stance') play(w, Math.floor(t / 2) % 2 ? 'duck' : 'idle');
    else if (w.act === 'rifle') { play(w, 'idle'); w.yaw = .5 * Math.sin(t * .6); }
    else if (w.act === 'talk') { play(w, 'idle'); const face = r.face; if (face) { face.look(cam.position); face.mouth(t % 4 < 2.6 ? Math.max(0, S(t * 13) * (.6 + .4 * S(t * 3.1))) : null); } }   // (a line spoken without a sound: the lips only)
    else if (w.act === 'pace') {   // 2.4 m there, a second's stop, 2.4 m back: it speeds up and slows down as a person does
      const u = t % 5.4, go = u < 1.85 ? 1 : u < 2.7 ? 0 : u < 4.55 ? -1 : 0, want = go ? 1.3 : 0;
      w.sp += Math.max(-4 * dt, Math.min(3 * dt, want - w.sp)); if (go) w.dir = go; toward(w, (w.dir || 1) > 0 ? 0 : Math.PI, 6, dt);
      w.z = Math.max(-1.2, Math.min(1.2, w.z + (w.dir || 1) * w.sp * dt)); w.f.position.set(w.x, 0, w.z); sp = w.sp;
    }
    else if (w.act === 'pack') { play(w, 'idle'); toward(w, Math.floor(t / 4) % 2 ? 1 : -1, 3, dt); }
    if (sp > .15) { w.pose = ''; r.blend(STR, sp); } else if (w.act === 'ring' || w.act === 'pace') play(w, 'idle');
    w.f.rotation.y = w.yaw; r.update(dt, { speed: sp }); w.f.see?.(cam, 800);
    if (w.act === 'rifle' && gun) w.f.hold(gun, [0, -.03, .18], [0, -.01, -.22]);
    if (mode === 'on') for (const ft of r.stride?.feet || []) if (ft.landed) sum.steps++;
  };
  const sum = { n: 0, ms: 0, steps: 0, t: 0 };
  return {
    v, holds: `${num(N)} people walking a ring, turning quickly, kneeling, crouching, holding a rifle, talking, pacing and standing with a pack on`,
    modes: [
      { key: 'off', name: 'posed as drawn', enter: enter('off') },
      { key: 'on', name: 'steps, weight, a live face and hands', enter: enter('on') },
    ],
    // a slow walk along the line and back at a few paces, at eye height
    path(t, cam) {
      const span = N * GAP + 2, u = (t * .6) % (span * 2), x = (u < span ? u : span * 2 - u) - span / 2;
      cam.position.set(x, 1.5, 3.4); cam.lookAt(x * .9, 1.0, 0); sun.follow(cam.position.x, 0, 0); cam.updateMatrixWorld();
      const dt = t > sum.t ? Math.min(.1, t - sum.t) : 0; sum.t = t; if (!(dt > 0)) return;
      const t0 = performance.now();
      for (const w of who) act(w, t, dt, cam);
      sum.ms += performance.now() - t0; sum.n++;
    },
    tell() {
      if (!sum.n) return null;
      const posed = `posed in ${(sum.ms / sum.n).toFixed(2)} ms a frame`;
      return mode === 'on' ? `${posed} · ${num(sum.steps)} steps taken` : posed;
    },
    dispose() { drop(); line.removeFromParent(); gun?.traverse(o => { o.geometry?.dispose(); o.material?.dispose(); }); clear(v); },
  };
}

/* ---------- faces: people close up ---------- */
// Where people cost most and are looked at hardest: a face filling the screen. Four people (a young woman, an older heavy man, a
// young man with dark skin, a woman of fifty), each in turn close up as the camera drifts round them in a low sun, their eyes
// on it; once in the clean look and then in the real one (gs.models.human look: 'real').
function faces({ gs, size }) {
  const T = gs.THREE, { human } = gs.models, v = new gs.hd.HDView({ bg: '#9ab4d0', fog: 0, amb: .35, fov: 30 });
  // (a sun for close faces: its shadow map a few metres across, so a nose's shadow is a nose's; a game's sun for a whole level is far coarser)
  const sun = gs.hd.sun('#fff2d8', 2.4, 3, [.55, .8, .7]); sun.softShadows(1); v.scene.add(sun, sun.target); v.sun = sun;
  const ground = new T.Mesh(new T.PlaneGeometry(60, 60).rotateX(-Math.PI / 2), gs.hd.pbr('#6f7466', { rough: .9 })); ground.receiveShadow = true; v.scene.add(ground);
  const WHO = [{ seed: 61, sex: 'f', age: 26, weight: .4, hairStyle: 'long' }, { seed: 62, age: 66, weight: .75 }, { seed: 63, age: 31, skin: '#5c3a26', hair: '#141210' }, { seed: 64, sex: 'f', age: 52, hairStyle: 'bun' }];
  const N = Math.max(2, Math.round(WHO.length * Math.min(1, size))), GAP = 1.4, specs = look => WHO.slice(0, N).map(w => ({ ...w, look }));
  const line = new T.Group(); v.scene.add(line);
  const made = new Set(); let who = [], mode = '';
  const sum = { n: 0, ms: 0, t: 0 };
  const enter = look => async draw => {
    let build = null;
    if (!made.has(look)) {
      const t0 = performance.now(); let done = false, err = null;
      human.ready(specs(look)).then(() => { done = true; }, e => { err = e; done = true; });
      await until(draw, () => done); if (err) throw err; if (!done) throw new Error('the faces were not sculpted in time');
      made.add(look); build = performance.now() - t0;
    }
    line.clear(); mode = look; sum.n = sum.ms = 0; sum.t = 0;
    who = specs(look).map((s, i) => { const f = human(s); f.position.set((i - (N - 1) / 2) * GAP, 0, 0); f.rig.play('idle', { fade: 0 }); line.add(f); return f; });
    for (let i = 0; i < 4; i++) await draw();
    return build != null ? { build, note: `${num(N)} faces sculpted` } : null;
  };
  const at = new T.Vector3();
  return {
    v, holds: `${num(N)} people (young and old, a man and a woman, fair and dark), each close up in turn, a face filling the screen`,
    modes: [
      { key: 'clean', name: 'the clean look', enter: enter('clean') },
      { key: 'real', name: 'the real look', enter: enter('real') },
    ],
    // six seconds a face: the camera half a metre off, drifting from one side of it round to the other and a little up and down
    path(t, cam) {
      const dt = t > sum.t ? Math.min(.1, t - sum.t) : 0; sum.t = t;
      const i = Math.floor(t / 6) % N, f = who[i]; if (!f) return;
      const t0 = performance.now();
      for (const g of who) { g.rig.update(dt); g.see?.(cam, 800); }
      sum.ms += performance.now() - t0; sum.n++;
      f.bones.head.getWorldPosition(at); at.y += .1;
      const u = (t % 6) / 6, a = -.9 + 1.8 * u, d = .55;
      cam.position.set(at.x + Math.sin(a) * d, at.y + .05 + .04 * Math.sin(t * .7), at.z + Math.cos(a) * d); cam.lookAt(at); cam.updateMatrixWorld();
      if (u < .02) v.cut?.();
      f.face?.look(cam.position); sun.follow(at.x, at.y, at.z);
    },
    tell() { return sum.n ? `posed in ${(sum.ms / sum.n).toFixed(2)} ms a frame` : null; },
    dispose() { line.removeFromParent(); clear(v); },
  };
}

/* ---------- hair: grown hair close up, its strands at each share a phone tier draws ---------- */
// (the tour's "Hair only": four people with grown hair (long, a bob, a man's short hair and beard, a bun) close up in the sun, flown with no
// strands (the hair's sculpted body alone), then a quarter, half and all of each head's strands, gs.hd's HD.strandShare, the most a head
// draws: human.js STRANDS gives each quality tier its share, and these runs say what each costs the phone's graphics chip)
function hair({ gs, HD, size }) {
  const T = gs.THREE, { human } = gs.models, v = new gs.hd.HDView({ bg: '#9ab4d0', fog: 0, amb: .35, fov: 30 });
  const sun = gs.hd.sun('#fff2d8', 2.4, 3, [.55, .8, .7]); sun.softShadows(1); v.scene.add(sun, sun.target); v.sun = sun;
  const ground = new T.Mesh(new T.PlaneGeometry(60, 60).rotateX(-Math.PI / 2), gs.hd.pbr('#6f7466', { rough: .9 })); ground.receiveShadow = true; v.scene.add(ground);
  const WHO = [{ seed: 71, sex: 'f', age: 29, hairStyle: 'long', hair: '#4a2e1c' }, { seed: 72, sex: 'f', age: 34, hairStyle: 'short', hair: '#151210' }, { seed: 73, age: 44, hairStyle: 'short', hair: '#2e2116', beard: .45 }, { seed: 74, sex: 'f', age: 55, hairStyle: 'bun', hair: '#6b5a48' }];
  const N = Math.max(2, Math.round(WHO.length * Math.min(1, size))), GAP = 1.4, specs = on => WHO.slice(0, N).map(w => ({ ...w, look: 'real', ...(on ? {} : { hairStrands: false }) }));
  const line = new T.Group(); v.scene.add(line);
  const made = new Set(), share0 = HD.strandShare; let who = [], strands = 0;
  const sum = { n: 0, ms: 0, t: 0 };
  const enter = share => async draw => {
    const on = share > 0, kind = on ? 'strands' : 'none'; let build = null;
    if (!made.has(kind)) {
      const t0 = performance.now(); let done = false, err = null;
      human.ready(specs(on)).then(() => { done = true; }, e => { err = e; done = true; });
      await until(draw, () => done); if (err) throw err; if (!done) throw new Error('the people were not sculpted in time');
      made.add(kind); build = performance.now() - t0;
      line.clear(); strands = 0;
      who = specs(on).map((s, i) => { const f = human(s); f.position.set((i - (N - 1) / 2) * GAP, 0, 0); f.rig.play('idle', { fade: 0 }); line.add(f); strands += f.strands?.geometry.index.count / 6 || 0; return f; });
    }
    HD.strandShare = on ? share : share0;
    sum.n = sum.ms = 0; sum.t = 0;
    for (let i = 0; i < 4; i++) await draw();
    return build != null ? { build, note: `${num(N)} people sculpted` } : null;
  };
  const at = new T.Vector3();
  return {
    v, holds: `${num(N)} people with grown hair (long, a bob, a man's short hair and beard, a bun), each close up in turn, the head filling the screen`,
    modes: [
      { key: 'none', name: 'no strands', enter: enter(0) },
      { key: 'quarter', name: 'a quarter of the strands', enter: enter(.25) },
      { key: 'half', name: 'half the strands', enter: enter(.5) },
      { key: 'all', name: 'all the strands', enter: enter(1) },
    ],
    pairs: [['none', 'quarter', 'a quarter of the strands against none'], ['none', 'half', 'half the strands against none'], ['none', 'all', 'all the strands against none']],
    // six seconds a head: the camera 60 cm off, going round it from the side to the back, the sun on it
    path(t, cam) {
      const dt = t > sum.t ? Math.min(.1, t - sum.t) : 0; sum.t = t;
      const i = Math.floor(t / 6) % N, f = who[i]; if (!f) return;
      const t0 = performance.now();
      for (const g of who) { g.rig.update(dt); g.see?.(cam, 800); }
      sum.ms += performance.now() - t0; sum.n++;
      f.bones.head.getWorldPosition(at); at.y += .02;
      const u = (t % 6) / 6, a = .4 + 2.4 * u, d = .6;
      cam.position.set(at.x + Math.sin(a) * d, at.y + .06, at.z + Math.cos(a) * d); cam.lookAt(at); cam.updateMatrixWorld();
      if (u < .02) v.cut?.();
      sun.follow(at.x, at.y, at.z);
    },
    tell() { return `${num(strands)} strand segments over ${num(who.length)} heads${HD.strandShare != null ? `, ${Math.round(HD.strandShare * 100)}% drawn at most` : ''}${sum.n ? `, posed in ${(sum.ms / sum.n).toFixed(2)} ms a frame` : ''}`; },
    dispose() { HD.strandShare = share0; line.removeFromParent(); clear(v); },
  };
}

/* ---------- street: a city that holds up close ---------- */
function street({ gs, size }) {
  const { City } = gs.city, v = new gs.hd.HDView({ bg: '#8a98b0', fog: .0022, env: .5, amb: .5, fov: 60 });
  v.cam.near = .2; v.cam.far = 900; v.cam.updateProjectionMatrix();
  const sun = gs.hd.sun('#ffc890', 2.4, 60, [-.6, .45, .3]); v.scene.add(sun, sun.target); v.sun = sun; v.onTier(t => sun.setTier(t));
  v.air({ haze: .0012, colour: '#9aa6bc' });
  const sky = new gs.sky.Sky(v, { time: 17.2, speed: 0, stars: 200, sun, physical: true, fog: true, env: true });
  const blocks = size < .3 ? 2 : Math.max(3, Math.round(6 * Math.sqrt(Math.min(1, size)))), busy = Math.max(.25, Math.min(1, size));   // (a test's small size: a city of 2 x 2 blocks)
  const OLD = { rooms: false, fleet: false, crowd: false, dress: false, parked: false };
  let city = null, mode = '', ready = false;
  const sum = { n: 0, ms: 0, t: 0, hour: -1 };
  const enter = key => async draw => {
    const t0 = performance.now(), opts = { seed: 7, blocks, style: 'downtown', sky, traffic: busy, people: busy, sound: false, ...(key === 'old' ? OLD : {}) };
    if (key !== 'old' && !ready) {   // (the people are sculpted the first time a phone meets them, and kept)
      let done = false, err = null; City.ready(opts).then(() => { done = true; }, e => { err = e; done = true; });
      await until(draw, () => done); if (err) throw err; if (!done) throw new Error('the city\'s people were not sculpted in time'); ready = true;
    }
    city?.dispose(); city = new City(v, opts); city.warm(); mode = key; sum.n = sum.ms = 0; sum.t = 0; sum.hour = -1;
    const build = performance.now() - t0;
    for (let i = 0; i < 4; i++) await draw();
    // Count actual room-enabled facades once outside the measured frames.
    // Triangle totals vary with the camera, culling and the device's detail level.
    let facades = 0;
    city.group.traverse(o => {
      const rooms = o.geometry?.attributes.gsRoom;
      if (!rooms) return;
      for (let i = 0; i < rooms.count; i++) {
        if (rooms.getW(i) > 0) { facades++; break; }
      }
    });
    return { build, note: `${num(city.plan.buildings.length)} buildings, ${num(city.cars.list.length)} cars, ${num(city.parked.length)} parked, ${num(city.people.list.length)} people, ${facades} meshes with rooms` };
  };
  const ahead = new gs.THREE.Vector3();
  return {
    v, holds: `a walk along a made-up downtown street of ${blocks} blocks a side, at golden hour and then (after ten seconds) at night`,
    modes: [
      { key: 'old', name: 'windows painted on, boxes for cars and people', enter: enter('old') },
      { key: 'new', name: 'rooms behind the windows, real and parked cars, sculpted people, the street dressed', enter: enter('new') },
    ],
    // along the pavement past the shops of the middle block, 1.4 metres a second, looking down the street and across at the shop fronts
    path(t, cam) {
      if (!city) return;
      const dt = t > sum.t ? Math.min(.1, t - sum.t) : 0; sum.t = t;
      const hour = t < 10 ? 17.2 : 21.5; if (hour !== sum.hour) { sum.hour = hour; sky.time = hour; sky.update(0); v.cut?.(); }
      const P = city.plan, b = P.blocks.find(k => k.kind === 'build' && k.i === Math.floor(P.nx / 2) && k.j === Math.floor(P.nz / 2)) || P.blocks[0];
      const x = b.x0 + 3 + (t % 40) * 1.4, z = b.z0 + b.sw * .3;
      cam.position.set(x, 1.65 + .025 * Math.sin(t * 7.5), z); ahead.set(x + 6, 1.5, z + 2.2 + 1.6 * Math.sin(t * .4)); cam.lookAt(ahead); cam.updateMatrixWorld();
      sun.follow(x, 0, z); sky.update(dt);
      const t0 = performance.now(); city.update(dt, cam.position); sum.ms += performance.now() - t0; sum.n++;
    },
    tell() {
      if (!city || !sum.n) return null;
      const ms = `the city's code ${(sum.ms / sum.n).toFixed(2)} ms a frame`, C = city.cars.fleet, crowd = city.people.crowd;
      return mode === 'old' ? ms : `${ms} · ${num(C ? C.close.size : 0)} cars drawn whole · ${num(city.parked.length)} parked · ${num(crowd ? crowd.info.drawn : 0)} people drawn in ${num(crowd ? crowd.info.draws : 0)} draws`;
    },
    dispose() { city?.dispose(); city = null; sky.dispose(); clear(v); },
  };
}

/* ---------- night: lamps with shadows ---------- */
// A wet street at night, the kind of place a city game spends its nights in (src/kit/lamps.js, lamps-gpu.js): lamps on posts down both
// pavements, cars driving through with their headlights on, people walking under the lamps, two neon tubes and a lit sign over a shop.
// Off, every lamp is a plain round light, as lamps were (a car's headlights two round lights at its nose); on, the nearest lamps and
// headlights cast shadows from one shared atlas (a slot drawn again only when something it sees moved, a few a frame), the headlights
// have a dipped beam's shape, and the neon and the sign light the wet road from their whole length and face.
function night({ gs, size }) {
  const T = gs.THREE, hd = gs.hd, { vehicle } = gs.models;
  const v = new hd.HDView({ bg: '#04060b', fog: .012, env: .05, sky: '#141b2c', ground: '#08080a', amb: .05 }).lampLights(14);
  v.cam.far = 160; v.cam.updateProjectionMatrix(); v.bloom = .5;
  const LEN = 120, posts = Math.max(4, Math.round(14 * size)), nCars = Math.max(1, Math.round(3 * size)), nPeople = Math.max(2, Math.round(6 * size));
  const mk = (geo, mat, x, y, z) => { const m = new T.Mesh(geo, mat); m.position.set(x, y, z); m.castShadow = m.receiveShadow = true; v.scene.add(m); return m; };
  mk(new T.PlaneGeometry(12, LEN + 40).rotateX(-Math.PI / 2), hd.pbr('#26272a', { rough: .34, wet: .8 }), 0, 0, 0);
  const kerb = hd.pbr('#5f5c56', { rough: .8, wet: .4 });
  for (const sx of [-1, 1]) mk(new T.BoxGeometry(4, .15, LEN + 40), kerb, sx * 8, .075, 0);
  // the buildings: a row each side, a shop window lit at the foot of some
  const rnd = (() => { let a = 7; return () => ((a = (a * 16807) % 2147483647) / 2147483647); })();
  const walls = ['#5a3f34', '#6b645a', '#4a4440', '#704a38'].map(c => hd.pbr(c, { rough: .85 })), glass = new T.MeshStandardMaterial({ color: '#111', emissive: '#ffcf99', emissiveIntensity: 1.2, roughness: .3 });
  for (const sx of [-1, 1]) for (let z = -LEN / 2; z < LEN / 2; z += 12) {
    const h = 8 + rnd() * 10; mk(new T.BoxGeometry(6, h, 11.6), walls[(rnd() * 4) | 0], sx * 13, h / 2, z + 6);
    if (rnd() < .5) { const w = new T.Mesh(new T.PlaneGeometry(5, 2.2), glass); w.position.set(sx * 9.98, 1.6, z + 6); w.rotation.y = -sx * Math.PI / 2; v.scene.add(w); }
  }
  // lamps on posts, staggered down both pavements
  const postMat = hd.pbr('#30343a', { rough: .5, metal: .6 }), lampPosts = [];
  for (let i = 0; i < posts; i++) {
    const sx = i % 2 ? 1 : -1, z = -LEN / 2 + (i + .5) * LEN / posts;
    mk(new T.CylinderGeometry(.07, .1, 5.8, 8), postMat, sx * 6.6, 2.9, z); mk(new T.BoxGeometry(1.4, .08, .08), postMat, sx * 5.95, 5.8, z);
    lampPosts.push({ x: sx * 5.3, y: 5.65, z, col: '#ffcf8a', i: 22, reach: 14 });
  }
  // neon over a shop, and its sign
  const n1 = hd.neon([[-9.9, 3.6, 8], [-9.9, 3.6, 11], [-9.9, 2.8, 11]], { colour: '#ff2f7a', i: 5, reach: 8 }), n2 = hd.neon([[9.9, 3.2, -14], [9.9, 4.2, -10]], { colour: '#2fd3ff', i: 5, reach: 8 });
  const sign = hd.sign(2.4, .8, (c, w, h) => { c.fillStyle = '#ffb347'; c.font = `bold ${h * .6}px sans-serif`; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('OPEN', w / 2, h / 2); }, { colour: '#ffb347', i: 4, reach: 8 });
  sign.position.set(-9.95, 2.6, 2); sign.rotation.y = Math.PI / 2; v.scene.add(n1, n2, sign);
  // cars, both ways down the road, and people on the pavements (plain figures: the lights are what is tried here)
  const cars = Array.from({ length: nCars }, (_, i) => { const c = vehicle('car', { seed: 3 + i, lit: true }); v.scene.add(c); return { c, lane: i % 2 ? 1.8 : -1.8, way: i % 2 ? -1 : 1, z0: i * 37, speed: 7 + i * 1.5 }; });
  const body = hd.pbr('#7a7570', { rough: .7 }), people = Array.from({ length: nPeople }, (_, i) => {
    const g = new T.Group(), b = new T.Mesh(new T.CapsuleGeometry(.22, 1.2, 4, 10), body), hd2 = new T.Mesh(new T.SphereGeometry(.13, 12, 8), body);
    b.position.y = .85; hd2.position.y = 1.72; b.castShadow = hd2.castShadow = b.receiveShadow = true; g.add(b, hd2); v.scene.add(g);
    return { g, x: (i % 2 ? 1 : -1) * (7 + (i % 3) * .5), z0: i * 19, speed: 1.1 + (i % 3) * .3, way: i % 2 ? -1 : 1 };
  });
  const wrap = z => ((z + LEN / 2) % LEN + LEN) % LEN - LEN / 2;
  let on = false, last = 0;
  const sum = { n: 0, drawn: 0, slots: 0, lit: 0 }, H = new T.Vector3(), D = new T.Vector3();
  const enter = key => async draw => { on = key === 'on'; sum.n = sum.drawn = sum.slots = sum.lit = 0; last = 0; for (let i = 0; i < 4; i++) await draw(); };
  return {
    v, holds: `a wet street at night: ${num(posts)} lamps, ${num(nCars)} car${nCars > 1 ? 's' : ''} with headlights, ${num(nPeople)} people, neon and a lit sign`,
    modes: [
      { key: 'off', name: 'plain round lamps', enter: enter('off') },
      { key: 'on', name: 'lamps with shadows, shaped headlights, neon', enter: enter('on') },
    ],
    // a walk down the pavement under the lamps, the cars going by
    path(t, cam) {
      const dt = t > last ? Math.min(.1, t - last) : 0; last = t;
      const z = wrap(-LEN / 2 + 4 + t * 1.6);
      cam.position.set(-6.2, 1.7, z); cam.lookAt(-1.5, 1.2, z + 12); cam.updateMatrixWorld();
      const spots = lampPosts.map(l => on ? { ...l, shadow: true } : l);
      for (const k of cars) {
        const c = k.c, zc = wrap(k.z0 + k.way * k.speed * t); c.position.set(k.lane, 0, zc); c.rotation.y = k.way > 0 ? Math.PI : 0; c.move?.(dt, k.speed);
        c.updateMatrixWorld(); D.set(0, -.05, -1).transformDirection(c.matrixWorld);
        for (const sx of [-1, 1]) {
          H.set(sx * c.size.width * .36, .62, -c.size.length / 2 - .05).applyMatrix4(c.matrixWorld);
          spots.push(on ? { x: H.x, y: H.y, z: H.z, dir: [D.x, D.y, D.z], angle: .5, soft: .35, shape: 'headlamp', shadow: true, col: '#fff3dc', i: 45, reach: 26 } : { x: H.x, y: H.y, z: H.z, col: '#fff3dc', i: 8, reach: 12 });
        }
      }
      for (const s of [...n1.spots(), ...n2.spots(), ...sign.spots()]) spots.push(on ? s : { x: s.x, y: s.y, z: s.z, col: s.col, i: s.i, reach: s.reach });
      for (const p of people) p.g.position.set(p.x, 0, wrap(p.z0 + p.way * p.speed * t));
      v.placeLamps(spots, cam.position.x, cam.position.y, cam.position.z, t);
      const st = v.lampShadows; sum.n++; sum.lit += v.lamps.filter(l => l.visible && l.intensity > 0).length;
      if (st) { sum.drawn += st.drawn; sum.slots += st.slots; }
    },
    tell() {
      if (!sum.n) return null;
      const lit = `${(sum.lit / sum.n).toFixed(1)} lights lit`;
      return on && sum.slots ? `${lit} · ${(sum.slots / sum.n).toFixed(1)} with a shadow, ${(sum.drawn / sum.n).toFixed(2)} shadow slots drawn a frame` : lit;
    },
    dispose() { clear(v); },
  };
}

/* ---------- shade: finer sun shadows ---------- */
// A café table at the edge of a square late in the day, people crossing the square, and towers and hills far off over the open land
// past it (src/kit/sunmask.js, sunmask-gpu.js): sat at the table looking at the cups, then up and out across the square toward the
// towers. Off, the sun's shadow maps alone: a cup throws next to nothing in a map tens of metres across, the far towers none past the
// map's box, and every person is drawn into the map. On, the sun mask (WebGPU): short rays in the depth picture for what is small and
// close, shadows past the map's box from a map of heights round the camera, and the crowd's far members as capsules, left out of the
// sun's map. WebGL has no sun mask: both runs draw the same there, and the second says so.
function shade({ gs, HD, size, gpu }) {
  const T = gs.THREE, hd = gs.hd, { human } = gs.models, N = Math.max(12, Math.round(160 * size));
  const v = new hd.HDView({ bg: '#a9bcd2', fog: .0006, amb: .35 }); v.cam.far = 1500; v.cam.updateProjectionMatrix();
  const sun = hd.sun('#ffe6c4', 3, 70, [-.75, .38, -.5]); v.scene.add(sun, sun.target); v.sun = sun;
  const mk = (geo, mat, x, y, z, cast = true) => { const m = new T.Mesh(geo, mat); m.position.set(x, y, z); m.castShadow = cast; m.receiveShadow = true; v.scene.add(m); return m; };
  const grass = hd.pbr('#7c8a5a', { rough: .95 }), paving = hd.pbr('#a59c8c', { rough: .9 }), stone = hd.pbr('#a49a88', { rough: .85 });
  mk(new T.PlaneGeometry(3000, 3000).rotateX(-Math.PI / 2), grass, 0, -.08, 0, false);   // (a little under the square's paving: a long view's depth can't part two planes 2 cm apart)
  mk(new T.PlaneGeometry(70, 66).rotateX(-Math.PI / 2), paving, 0, 0, -20, false);
  mk(new T.BoxGeometry(70, 1.1, .5), stone, 0, .55, -53);
  // the table: cups on saucers, a bottle, a book with a pen on it, two chairs
  const wood = hd.pbr('#8a6440', { rough: .6 }), pot = hd.pbr('#e8e2d6', { rough: .3 }), glass = hd.pbr('#3f5a3a', { rough: .15 }), cover = hd.pbr('#7a2e2a', { rough: .7 }), dark = hd.pbr('#30343a', { rough: .5, metal: .6 });
  mk(new T.BoxGeometry(1.2, .05, .8), wood, 0, .75, 10); mk(new T.CylinderGeometry(.04, .05, .72, 10), dark, 0, .36, 10);
  for (const sx of [-1, 1]) { mk(new T.BoxGeometry(.45, .04, .45), wood, sx * .85, .46, 10); mk(new T.BoxGeometry(.45, .5, .04), wood, sx * .85, .7, 10 + sx * .22); }
  for (const [x, z] of [[-.25, 10.05], [.12, 9.85], [.3, 10.2]]) {
    mk(new T.CylinderGeometry(.075, .07, .012, 20), pot, x, .781, z); mk(new T.CylinderGeometry(.04, .035, .085, 20), pot, x, .83, z);
    const h = mk(new T.TorusGeometry(.025, .007, 6, 14), pot, x + .045, .83, z); h.rotation.y = .3;
  }
  mk(new T.CylinderGeometry(.035, .035, .26, 14), glass, -.42, .905, 9.8);
  const book = mk(new T.BoxGeometry(.2, .03, .27), cover, .1, .79, 10.22); book.rotation.y = .4;
  const pen = mk(new T.CylinderGeometry(.005, .005, .14, 8).rotateZ(Math.PI / 2), dark, .12, .811, 10.2); pen.rotation.y = -.3;
  // far off, past the sun's shadow box: towers and hills
  const R = gs.math.rng(4);
  for (let i = 0; i < 24; i++) { const x = (R() - .5) * 600, z = -110 - R() * 450, h = 15 + R() * 45, w = 8 + R() * 14; mk(new T.BoxGeometry(w, h, w), stone, x, h / 2, z); }
  for (let i = 0; i < 6; i++) { const x = (R() - .5) * 800, z = -320 - R() * 300, h = 40 + R() * 60; mk(new T.ConeGeometry(h * 2, h, 24), grass, x, h / 2, z); }
  // people crossing the square, each on a circle of its own (the square scene's two people, so a phone that ran it has them already)
  const SPECS = [{ seed: 11, strands: false }, { seed: 12, sex: 'f', hairStyle: 'bun', body: '#8a3a3a', legs: '#30364a', strands: false }], who = [];
  for (let i = 0; i < N; i++) { const idle = R() < .2, sp = idle ? 0 : 1.1 + R() * .4; who.push({ kind: i % 2, move: idle ? 'idle' : 'walk', sp, cx: (R() - .5) * 52, cz: -24 + (R() - .5) * 42, r: 3 + R() * 8, a0: R() * 6.283, dir: R() < .5 ? 1 : -1, size: .95 + R() * .1, m: null }); }
  const place = (w, t) => { const a = w.a0 + w.dir * w.sp * t / w.r; w.m.x = w.cx + w.r * Math.sin(a); w.m.z = w.cz + w.r * Math.cos(a); w.m.turn = Math.atan2(w.dir * Math.cos(a), -w.dir * Math.sin(a)); };
  let crowd = null, made = null, on = false;
  const was = HD.capsules;
  const make = draw => made ||= (async () => {
    const t0 = performance.now(); let done = false, err = null;
    human.ready(SPECS).then(() => { done = true; }, e => { err = e; done = true; });
    await until(draw, () => done); if (err) throw err; if (!done) throw new Error('the people were not sculpted in time');
    crowd = new gs.props.Crowd(v, { of: SPECS.map(s => human(s)), moves: ['idle', 'walk'] });
    for (const w of who) { w.m = crowd.add({ x: 0, z: 0, turn: 0, kind: w.kind, move: w.move, size: w.size }); place(w, 0); }
    return performance.now() - t0;
  })();
  const sum = { n: 0, tris: 0, draws: 0, caps: 0, mask: 0, t: 0, prev: null, prevD: 0 };
  const enter = key => async draw => {
    const first = !made, build = await make(draw); on = key === 'on';
    v.contactShadows = on; v.farShadows = on ? { size: 768 } : false; HD.capsules = on ? was : false;
    sum.n = sum.tris = sum.draws = sum.caps = sum.mask = sum.t = 0; sum.prev = null; crowd.update(0);
    for (let i = 0; i < 4; i++) await draw();
    return first ? { build, note: 'two people sculpted' } : null;
  };
  const A = new T.Vector3(), B = new T.Vector3(), LA = new T.Vector3(), LB = new T.Vector3(), ease = x => x * x * (3 - 2 * x);
  return {
    v, holds: `a table of cups, ${num(N)} people crossing a square and 30 towers and hills up to 600 m off, under a low sun`,
    modes: [
      { key: 'off', name: 'the sun\'s shadow maps alone', enter: enter('off') },
      { key: 'on', name: 'short rays close up, far shadows, crowd capsules', enter: enter('on') },
    ],
    // twenty seconds round: six sat at the table looking at the cups, three getting up, six walking out across the square toward the
    // towers, and five rising over it to look out across the land (the far towers' shadows on the hills, the crowd's from above)
    path(t, cam) {
      const dt = t > sum.t ? Math.min(.1, t - sum.t) : 0, I = HD.info, sh = I.shTris || 0, shd = I.shCalls || 0;
      // (what the last frame's shadow maps took, and what its sun mask held: the counts run on from frame to frame, so a frame's share is what they rose by)
      if (t < sum.t) { sum.n = sum.tris = sum.draws = sum.caps = sum.mask = 0; sum.prev = null; }
      if (sum.prev != null) { sum.n++; sum.tris += sh - sum.prev; sum.draws += shd - sum.prevD; sum.caps += I.sunMask?.caps || 0; sum.mask += I.sunMask ? 1 : 0; }
      sum.t = t; sum.prev = sh; sum.prevD = shd;
      const u = t % 20;
      if (u < dt + 1e-6 && t > 0) v.cut?.();
      A.set(.38 + .05 * Math.sin(t * .4), 1.18, 10.62); LA.set(.02, .79, 10.02);
      const w = Math.min(1, Math.max(0, (u - 9) / 6)), up = ease(Math.min(1, Math.max(0, (u - 15) / 5)));
      B.set(.6, 1.7 + up * 30, 8 - w * 14 - up * 6); LB.set(-20 + w * 10, 6 - up * 20, B.z - 220);
      const k = ease(Math.min(1, Math.max(0, (u - 6) / 3)));
      cam.position.lerpVectors(A, B, k); cam.lookAt(LA.lerp(LB, k)); cam.updateMatrixWorld();
      sun.follow(cam.position.x, 0, cam.position.z);
      if (crowd) { for (const x of who) place(x, t); crowd.update(dt); }
    },
    tell() {
      if (!sum.n) return null;
      const maps = `shadow maps ${num(sum.tris / sum.n)} triangles in ${num(sum.draws / sum.n)} draws a frame`;
      if (!on) return maps;
      if (!gpu) return `${maps} · no sun mask on WebGL`;
      return `${maps} · sun mask in ${Math.round(sum.mask / sum.n * 100)}% of frames, ${num(sum.caps / sum.n)} capsules a frame`;
    },
    dispose() { HD.capsules = was; crowd?.dispose(); clear(v); },
  };
}

/* ---------- coast: the open sea and rain that runs ---------- */
function coast({ gs, size }) {
  const T = gs.THREE, { Land, Water, Sea } = gs.outdoors, { vehicle } = gs.models, { v, sun } = view(gs, 1500, .0008), k = Math.min(1, Math.max(.25, size));
  const sky = new gs.sky.Sky(v, { time: 15, env: true, clouds: .85 });   // (an overcast afternoon: the water mirrors it)
  // a beach along x: the sea to the north (+z), the sand rising from a shore that wanders to a coast road, a hut by the road
  const shore = x => 3 * Math.sin(x * .03) + 1.5 * Math.sin(x * .071 + 1), ROAD = -27;
  const bed = (x, z) => { const d = z - shore(x); return d > 0 ? -d * .045 - Math.max(0, d - 30) * .05 : Math.min(2, -d * .1); };
  const land = new Land({ kind: bed, size: 320, segments: Math.max(48, Math.round(200 * Math.sqrt(k))), low: -40, high: 6, material: gs.models.material('sand', { repeat: [80, 80] }) }); v.scene.add(land.object);
  land.mesh.userData.detail = false;   // (drawn whole in every run, so the runs differ only by their water and rain)
  const add = (geo, mat, x, y, z) => { const m = new T.Mesh(geo, mat); m.position.set(x, y, z); m.castShadow = m.receiveShadow = true; v.scene.add(m); return m; };
  add(new T.BoxGeometry(320, .2, 6), gs.hd.pbr('#3a3b3d', { rough: .6 }), 0, 2, ROAD).castShadow = false;
  // the hut: brick walls for the rain to run down, a window facing the sea for it to bead on
  const glass = gs.hd.pbr('#7f939c', { rough: .04, metal: .1 }), white = gs.hd.pbr('#e8e4dc', { rough: .5 });
  add(new T.BoxGeometry(7, 3.2, 5), gs.hd.pbr('#9a5a44', { rough: .85 }), 14, 3.6, ROAD - 9); add(new T.BoxGeometry(7.6, .3, 5.6), gs.hd.pbr('#4a4f57', { rough: .7 }), 14, 5.35, ROAD - 9);
  add(new T.BoxGeometry(2.4, 1.4, .04), glass, 14, 3.9, ROAD - 6.48);
  for (const [w, h, x, y] of [[2.6, .1, 14, 3.15], [2.6, .1, 14, 4.65], [.1, 1.4, 12.75, 3.9], [.1, 1.4, 15.25, 3.9], [.06, 1.4, 14, 3.9]]) add(new T.BoxGeometry(w, h, .08), white, x, y, ROAD - 6.44);
  // a jeep going round: east along the road, down to the beach, back west along the sand above the surf, up again
  const loop = new T.CatmullRomCurve3([[-45, ROAD], [0, ROAD], [45, ROAD], [55, -21], [45, -15], [0, -15], [-45, -15], [-55, -21]].map(([x, z]) => new T.Vector3(x, 0, z)), true, 'centripetal');
  const LEN = loop.getLength(), SPEED = 12, jeep = vehicle('car', { style: 'jeep', seed: 4 }), boat = vehicle('boat', { style: 'rowboat', seed: 3 });
  v.scene.add(jeep, boat);
  // the water of the run that is on: the plain water (gs.outdoors Water) in the rain, the sea in the rain, and the sea
  // with the rain that runs onto the lens and is thrown off the jeep's tyres. Rain falls in all three, so the wet look is the same.
  let water = null, weather = null, mode = null;
  const set = key => {
    weather?.dispose(); water?.dispose(); weather = water = null; mode = key;
    const seg = Math.round(96 * Math.sqrt(k));
    water = key === 'water' ? new Water({ size: 400, segments: seg, bed, colour: '#2f6f8a' }) : new Sea({ wind: 8, dir: -1.35, bed, view: v, segments: seg });
    v.scene.add(water.mesh);
    weather = new gs.sky.Weather(v, { kind: 'rain', amount: .5, level: true, water, area: 26, max: Math.round(900 * k), lens: key === 'runs' });
    weather.wet = 1; weather.pools = .5;
    if (key === 'runs') weather.watch(jeep); else if (v.drops) v.drops.on = false;
  };
  const sum = { n: 0, ms: 0, t: 1e9 }, P = new T.Vector3(), D = new T.Vector3(), ahead = new T.Vector3(), UP = new T.Vector3(0, 1, 0), N = new T.Vector3(), YAW = new T.Quaternion().setFromAxisAngle(UP, .7);
  const enter = key => async draw => { set(key); sum.t = 1e9; for (let i = 0; i < 6; i++) await draw(); };
  return {
    v, holds: 'a beach in the rain: the surf, a jeep going round the coast road and the sand, a hut with a window, a rowing boat offshore',
    modes: [
      { key: 'water', name: 'plain water', enter: enter('water') },
      { key: 'sea', name: 'the sea and its shore', enter: enter('sea') },
      { key: 'runs', name: 'the sea, rain on the lens and spray', enter: enter('runs') },
    ],
    pairs: [['water', 'sea', 'the sea and its shore against plain water'], ['sea', 'runs', 'rain on the lens and spray off the tyres against none']],
    // the camera follows the jeep from behind and a little inland, looking ahead and out to sea; the water and the rain
    // take their steps by the clock, so every run sees the same waves
    path(t, cam) {
      const back = t < sum.t, dt = back ? 0 : Math.min(.1, t - sum.t);
      if (back) { sum.n = sum.ms = 0; water.t = 0; water.calm(); weather.lens?.clear(); }
      sum.t = t;
      const u = (t * SPEED / LEN) % 1; loop.getPointAt(u, P); loop.getTangentAt(u, D);
      P.y = Math.abs(P.z - ROAD) < 3 ? 2.1 : land.height(P.x, P.z); jeep.position.copy(P); jeep.rotation.y = Math.atan2(D.x, D.z) + Math.PI; jeep.move(dt, SPEED, { steer: 0 }); jeep.updateMatrixWorld(true);
      cam.position.set(P.x - D.x * 9, 0, P.z - D.z * 9 - 4); cam.position.y = Math.max(P.y + 3.4, land.height(cam.position.x, cam.position.z) + 1.6);
      ahead.set(P.x + D.x * 9, P.y + .3, P.z + D.z * 9 + 8); cam.lookAt(ahead); cam.updateMatrixWorld(); sun.follow(P.x, 0, P.z);
      const t0 = performance.now(); water.update(dt, cam.position); weather.update(dt); sum.ms += performance.now() - t0; sum.n++;
      // the boat floats where height() says, leaning with normal()
      const bx = -6, bz = 34, n = water.normal(bx, bz); boat.position.set(bx, water.height(bx, bz) - .12, bz); boat.quaternion.setFromUnitVectors(UP, N.set(n.x, n.y, n.z)).multiply(YAW); boat.updateMatrixWorld(true);
    },
    tell() { return sum.n ? `${mode === 'water' ? 'the plain water' : 'the sea'} and the rain worked out in ${(sum.ms / sum.n).toFixed(2)} ms a frame` : null; },
    dispose() { weather?.dispose(); water?.dispose(); weather = water = null; if (v.drops) v.drops.on = false; sky.dispose(); jeep.removeFromParent(); boat.removeFromParent(); clear(v); },   // (the jeep's and boat's shapes are the kit's own: not freed here)
  };
}

/* ---------- embers: light from fire, sparks and explosions ---------- */
// A works yard at dusk (hd3d.js flash, lamps.js lampLightAt, sunmask-gpu.js gasSunAt): a burning drum, a grinder
// throwing sparks, a turret firing bursts, a blast every six seconds, a vent breathing smoke under a lamp, and the drum's
// smoke and the cloud each blast leaves (gs.gas) drifting across the evening sun. Off (__hd.effectLights = false) the effects light nothing: fire and sparks
// glow on their own, the smoke is the colour it was made, and the drum's smoke throws no shadow. On, each hands a
// short-lived light to the lamps (the clustered lights, on WebGPU), the smoke and dust take the light of the lamps and
// flashes round them, and on WebGPU the gas's smoke shades the sunlit ground past it (the yard's front, by the crate).
function embers({ gs, HD, size, gpu }) {
  const T = gs.THREE, hd = gs.hd, { Gas } = gs.gas;
  const v = new hd.HDView({ bg: '#2a3350', fog: .012, env: .12, amb: .06, sky: '#3a4566', ground: '#141210' }).lampLights(12);
  v.cam.far = 140; v.cam.updateProjectionMatrix(); v.bloom = .55;
  const sun = hd.sun('#ff9e66', 1.4, 40, [-.8, .62, -.45]); v.scene.add(sun, sun.target); v.sun = sun;
  const add = (geo, mat, x, y, z) => { const m = new T.Mesh(geo, mat); m.position.set(x, y, z); m.castShadow = m.receiveShadow = true; v.scene.add(m); return m; };
  const stone = hd.pbr('#8d8a84', { rough: .9 }), iron = hd.pbr('#3a3d42', { rough: .5, metal: .7 }), brick = hd.pbr('#8a4a3a', { rough: .9 }), wood = hd.pbr('#6a4a2c', { rough: .85 });
  add(new T.PlaneGeometry(90, 90).rotateX(-Math.PI / 2), hd.pbr('#7a756b', { rough: .85, wet: .15 }), 0, 0, 0).castShadow = false;
  add(new T.BoxGeometry(16, 4, .5), brick, 0, 2, -7); add(new T.BoxGeometry(.5, 4, 14), brick, -8, 2, 0);
  for (const [x, z, h] of [[-5.5, -4.5, 1], [-4.3, -4.8, .7], [-5.2, -3.2, .8], [3, 3.5, .9]]) add(new T.BoxGeometry(h, h, h), wood, x, h / 2, z);
  add(new T.CylinderGeometry(.35, .35, 1, 16), iron, -1.6, .5, .4);   // the burning drum
  add(new T.BoxGeometry(.8, .9, .6), iron, 2.6, .45, -3);   // the grinder
  const turret = add(new T.BoxGeometry(.7, .5, 1.6), iron, -6, 1.2, 3); add(new T.CylinderGeometry(.05, .05, 1.4, 8).rotateX(Math.PI / 2), iron, -6, 1.3, 4.3);
  add(new T.CylinderGeometry(.08, .1, 4.2, 8), iron, 1.2, 2.1, 1.8); add(new T.BoxGeometry(.9, .2, .2), iron, .8, 4.2, 1.8);   // a lamp post by the vent
  const lamps = [{ x: .5, y: 4.05, z: 1.8, col: '#ffcf8a', i: 16, reach: 11 }, { x: -7.4, y: 3.4, z: -6.5, col: '#ffd9a8', i: 10, reach: 9 }];
  const fx = new gs.fx3d.Particles3D(v.scene, { seed: 9 }), V3 = (x, y, z) => ({ x, y, z });
  let drum = null, vent = null, gas = null;
  const sum = { n: 0, flashes: 0, smoke: 0, t: 1e9, spark: 0, shot: 0, boom: 4 };
  const start = () => {
    fx.clear(); gas?.dispose(); gas = null;
    drum = fx.fire(V3(-1.6, 1, .4), { size: 1 });
    vent = fx.make(V3(.6, .3, 2.6), { loop: true, rate: 14, life: [2, 3.2], speed: [.25, .6], size: [.5, 1.1], colors: ['#8a8a8a', '#6a6a6a'], shape: 'cone', angle: .35, up: true, glow: false, grow: true });
    // (the drum's smoke and the blasts' clouds: the evening sun is behind the yard's far corner, so smoke one to five
    // metres up throws its shadow onto the ground between the camera and the drum)
    gas = new Gas(v, { box: [-3.4, 0, -1.4, 1.6, 6.5, 4.2], kind: 'fire', cells: size >= 1 ? undefined : Math.round(Gas.max() * Math.max(.15, size)) });
    gas.fire({ x: -1.6, y: 1, z: .4, size: .6, power: .8 }); gas.tube({ x: -1.6, y: .5, z: .4, r: .36, h: 1 });
  };
  const enter = key => async draw => { HD.effectLights = key === 'on'; start(); sum.n = sum.flashes = sum.smoke = 0; sum.t = 1e9; for (let i = 0; i < 6; i++) await draw(); };
  return {
    v, holds: 'a works yard at dusk: a burning drum, a grinder throwing sparks, a turret firing, a blast every six seconds, a smoking vent under a lamp, and the drum\'s and the blasts\' smoke across the evening sun',
    modes: [
      { key: 'off', name: 'effects that light nothing', enter: enter('off') },
      { key: 'on', name: 'fire, sparks and blasts that light the yard', enter: enter('on') },
    ],
    // a slow swing round the yard's open side, the effects by the clock so every run sees the same ones
    path(t, cam) {
      const back = t < sum.t, dt = back ? 0 : Math.min(.1, t - sum.t), a = .55 + .5 * Math.sin(t * .2);
      if (back) { sum.spark = 0; sum.shot = 0; sum.boom = 4; gas?.clear(); }
      sum.t = t;
      cam.position.set(Math.sin(a) * 11, 2.4 + .5 * Math.sin(t * .27), Math.cos(a) * 11); cam.lookAt(-1, 1.6, -1.5); cam.updateMatrixWorld(); sun.follow(0, 0, 0);
      // the grinder's sparks, four a second; the turret, a burst of eight shots every three seconds; a blast every six
      while (t >= sum.spark) { sum.spark += .25; fx.sparks(V3(2.6, 1, -2.65), { count: 18, power: .8 }); }
      while (t >= sum.shot) { const k = Math.round(sum.shot * 8) % 24; sum.shot += 1 / 8; if (k < 8) v.flash(-6, 1.3, 5.1, { col: '#ffd27a', i: 40, reach: 7, life: .06 }); }
      if (t >= sum.boom) { sum.boom += 6; fx.boom(V3(-1, .6, 2.5), { size: 1.4 }); gas?.puff(-1, 1, 2.5, { size: 1.6, amount: 1.5, heat: .3 }); }
      fx.update(dt); gas?.update(dt);
      v.placeLamps(lamps, cam.position.x, cam.position.y, cam.position.z, t);
      sum.n++; sum.flashes += v.flashSpots?.length || 0; sum.smoke += HD.info.sunMask?.smoke ? 1 : 0;
    },
    tell() {
      if (!sum.n) return null;
      if (HD.effectLights === false) return 'no effect lights';
      return `${(sum.flashes / sum.n).toFixed(1)} flashes lit a frame${gpu ? ` · the smoke's shadow in ${Math.round(sum.smoke / sum.n * 100)}% of frames` : ''}`;
    },
    dispose() { HD.effectLights = undefined; fx.dispose(); gas?.dispose(); gas = null; clear(v); },
  };
}

/** The scenes, in the order they run: [key, name, what it tries, make({ gs, HD, size, gpu, top })] (gpu: drawn with WebGPU; top: one of the best phones). */
/* ---------- cars: cars up close ---------- */
// A kerb of parked cars of the closed styles, walked past on the pavement at arm's length in a low sun. Off, the cars as cars were (dark
// glass with nothing behind it, the paint plain: their looks taken off); on, a closed car's seats, dashboard and door cards behind
// see-through glass, paint with flakes, road grime and rain beading on some, and in the first half second one car hit: its door dented
// with the paint scraped, a side window broken (its glass falls and lies on the road), the windscreen crazed and a head lamp broken.
function cars({ gs, size }) {
  const T = gs.THREE, hd = gs.hd, { vehicle } = gs.models;
  const v = new hd.HDView({ bg: '#93a2bb', fog: .006, env: .6, amb: .45, fov: 60 });
  v.cam.near = .1; v.cam.far = 200; v.cam.updateProjectionMatrix();
  const sun = hd.sun('#ffd2a0', 2.6, 24, [-.55, .42, .35]); v.scene.add(sun, sun.target); v.sun = sun; v.onTier(t => sun.setTier(t));
  const STY = ['saloon', 'hatch', 'estate', 'van', 'sports', 'pickup'], n = Math.max(3, Math.round(8 * Math.min(1, size))), GAP = 6.2, LEN = n * GAP;
  const mk = (geo, mat, x, y, z) => { const m = new T.Mesh(geo, mat); m.position.set(x, y, z); m.castShadow = m.receiveShadow = true; v.scene.add(m); return m; };
  mk(new T.PlaneGeometry(14, LEN + 60).rotateX(-Math.PI / 2), hd.pbr('#3a3b3d', { rough: .82 }), 4, 0, LEN / 2);
  mk(new T.BoxGeometry(4, .15, LEN + 60), hd.pbr('#8a857c', { rough: .85 }), -3.3, .075, LEN / 2);
  mk(new T.BoxGeometry(1, 6, LEN + 60), hd.pbr('#7a5444', { rough: .9 }), -5.8, 3, LEN / 2);
  // each car twice: as cars were (no inside, dark glass, its looks taken off) and as they are now
  const bare = new Map(), plainOf = m => { let p = bare.get(m); if (!p) { const ud = m.userData; m.userData = {}; try { p = m.clone(); } finally { m.userData = ud; } bare.set(m, p); } return p; };
  const row = Array.from({ length: n }, (_, i) => {
    const style = STY[i % STY.length], seed = 11 + i * 7;
    const old = vehicle('car', { style, seed, inside: false }), now = vehicle('car', { style, seed });
    old.traverse(o => { if (o.isMesh && !o.isInstancedMesh) o.material = plainOf(o.material); });
    for (const c of [old, now]) { c.position.set(0, 0, i * GAP + GAP / 2); v.scene.add(c); }
    now.dirt(.08 + .5 * ((i * .37) % 1)); if (i % 3 === 1) now.wet(.8);
    return { old, now };
  });
  const hit = row[Math.min(1, n - 1)].now;
  let on = false, last = 0, struck = false;
  const enter = key => async draw => {
    on = key === 'new'; last = 0; struck = false;
    for (const r of row) { r.old.visible = !on; r.now.visible = on; r.now.mend(); }
    for (let i = 0; i < 4; i++) await draw();
  };
  const tris = c => { let t = 0; c.traverse(o => { if (o.isMesh && o.visible) { const g = o.geometry; t += ((g.index ? g.index.count : g.attributes.position.count) / 3) * (o.isInstancedMesh ? o.count : 1); } }); return t; };
  const at = (x, y, z) => new T.Vector3(x, y, z).add(hit.position);
  return {
    v, holds: `${num(n)} parked cars (${STY.slice(0, Math.min(n, STY.length)).join(', ')}) at arm's length in a low sun`,
    modes: [
      { key: 'old', name: 'dark glass, plain paint', enter: enter('old') },
      { key: 'new', name: 'seats behind the glass, flaked and dirty paint, dents and broken glass', enter: enter('new') },
    ],
    // along the pavement past the cars, looking in at them; the second car hit early on
    path(t, cam) {
      const dt = t > last ? Math.min(.1, t - last) : 0; last = t;
      const z = (t * 1.3) % LEN;
      cam.position.set(-2.5, 1.62 + .02 * Math.sin(t * 7.4), z); cam.lookAt(.2, .8, z + 3.2); cam.updateMatrixWorld();
      sun.follow?.(0, 0, z);
      if (on && !struck && t > .4) {
        struck = true; const w = hit.size.width / 2, h = hit.size.height, L = hit.size.length;
        hit.dent(at(-w, h * .4, 0), { power: 1.1, dir: new T.Vector3(1, 0, .15) });
        hit.smash(at(-w + .05, h * .78, L * .08), { power: 1 });
        hit.smash(at(-.25, h * .82, -L * .2), { power: .7 });
        hit.updateMatrixWorld(true); hit.hit(hit.points.lampL.getWorldPosition(new T.Vector3()), { power: .6, dir: new T.Vector3(0, 0, 1) });
      }
      if (on) for (const r of row) r.now.update(dt);
    },
    tell() {
      const list = row.map(r => on ? r.now : r.old), each = list.reduce((s, c) => s + tris(c), 0) / list.length, base = `${num(n)} cars of ${num(each)} triangles`;
      if (!on) return base;
      const d = hit.damage, s = (k, w) => `${k} ${w}${k === 1 ? '' : 's'}`;
      return `${base} · ${s(d.dents, 'dent')}, ${s(d.glass, 'pane')} broken, ${s(d.lamps, 'lamp')} broken`;
    },
    dispose() { for (const r of row) r.now.mend(); clear(v); },
  };
}

/* ---------- ground: no repeats ---------- */
// A drive down a made-up old town's streets (src/kit/ground-paint.js, ground-paint-gpu.js, city-walls.js). Off, the roads, pavements and
// parks are tiled pictures that repeat every few metres and the walls are bare; on, the ground round the camera is painted from what
// each piece of it is (patches, cracks and tar lines in the asphalt, slabs laid in a bond with a cracked one here and there, gum and
// stains, oil under parked cars, skid marks before stop lines) into two pictures that follow the camera, a strip at a time, and the
// ground reads them in place of its tiles; and the street walls wear posters, made-up tags, damp streaks and grime.
function ground({ gs, size }) {
  const { City } = gs.city, v = new gs.hd.HDView({ bg: '#8a98b0', fog: .0022, env: .5, amb: .5, fov: 60 });
  v.cam.near = .2; v.cam.far = 700; v.cam.updateProjectionMatrix();
  const sun = gs.hd.sun('#fff1dc', 2.6, 60, [-.4, .8, .3]); v.scene.add(sun, sun.target); v.sun = sun; v.onTier(t => sun.setTier(t));
  v.air({ haze: .0012, colour: '#9aa6bc' });
  const sky = new gs.sky.Sky(v, { time: 11.5, speed: 0, stars: 0, sun, physical: true, fog: true, env: true });
  const blocks = size < .3 ? 2 : Math.max(3, Math.round(5 * Math.sqrt(Math.min(1, size)))), busy = Math.max(.2, Math.min(.6, size));
  let city = null, mode = '';
  const sum = { n: 0, ms: 0, t: 0, s0: null, x0: null };
  const enter = key => async draw => {
    const t0 = performance.now(), opts = { seed: 11, blocks, style: 'oldtown', sky, traffic: busy, people: busy, crowd: false, sound: false, paint: key === 'on', walls: key === 'on' };
    let done = false, err = null; City.ready(opts).then(() => { done = true; }, e => { err = e; done = true; });
    await until(draw, () => done); if (err) throw err;
    city?.dispose(); city = new City(v, opts); city.warm(); mode = key; Object.assign(sum, { n: 0, ms: 0, t: 0, s0: null, x0: null });
    const build = performance.now() - t0;
    for (let i = 0; i < 4; i++) await draw();
    return { build, note: `${num(city.plan.buildings.length)} buildings, ${num(city.parked.length)} parked cars${city.groundPaint ? `, ${num(city.groundPaint.stamps.length)} marks on the ground` : ''}` };
  };
  const ahead = new gs.THREE.Vector3();
  return {
    v, holds: `a drive at 9 metres a second down the streets of a made-up old town of ${blocks} blocks a side, at midday`,
    modes: [
      { key: 'off', name: 'tiled ground, bare walls', enter: enter('off') },
      { key: 'on', name: 'the ground painted round the camera with no repeats, posters and stains on the walls', enter: enter('on') },
    ],
    // down the road beside the middle row of blocks, at a car's height, looking ahead and a little down
    path(t, cam) {
      if (!city) return;
      const dt = t > sum.t ? Math.min(.1, t - sum.t) : 0; sum.t = t;
      const P = city.plan, B = P.bounds, row = P.blocks.filter(k => k.j === Math.floor(P.nz / 2)), z = Math.min(...row.map(k => k.z0)) - 3.2;
      const span = B.x1 - B.x0 - 30, x = B.x0 + 15 + (t * 9) % span;
      cam.position.set(x, 1.3, z); ahead.set(x + 14, .2, z + .6 * Math.sin(t * .3)); cam.lookAt(ahead); cam.updateMatrixWorld();
      sun.follow(x, 0, z); sky.update(dt);
      const i0 = city.groundPaint?.info;
      if (i0 && sum.s0 == null) { sum.s0 = i0.strips; sum.x0 = i0.texels; }
      const t0 = performance.now(); city.update(dt, cam.position); sum.ms += performance.now() - t0; sum.n++;
    },
    tell() {
      if (!city || !sum.n) return null;
      const ms = `the city's code ${(sum.ms / sum.n).toFixed(2)} ms a frame`;
      const i0 = city.groundPaint?.info;
      const strips = i0 && sum.s0 != null ? i0.strips - sum.s0 : 0;
      const texels = i0 && sum.x0 != null ? i0.texels - sum.x0 : 0;
      return mode === 'off' ? ms : `${ms} · ${num(strips)} strips painted, ${num(texels / sum.n)} texels a frame · ${num(city.groundPaint.stamps.length)} marks · ${num(city.wallMarks || 0)} things on the walls`;
    },
    dispose() { city?.dispose(); city = null; sky.dispose(); clear(v); },
  };
}

/* ---------- skyline: the city to the horizon ---------- */
// The view from the tallest roof of a made-up downtown (src/kit/city-far.js), turning slowly round as dusk turns to night. Off, the
// city stops at its last street and grass runs to the sky; on, a made-up city goes on past it as stand-ins in its own colours (blocks
// of 90 m, then 180 m, then 360 m, thinning out into the country by 6 km), their windows lit at night, their street lights one batch
// of dots, and land with hills round it all out to 10 km.
function skyline({ gs, size }) {
  const { City } = gs.city, v = new gs.hd.HDView({ bg: '#8a98b0', fog: .00012, env: .5, amb: .5, fov: 60 });
  v.cam.near = .2; v.cam.far = 10800; v.cam.updateProjectionMatrix();
  const sun = gs.hd.sun('#ffc890', 2.4, 60, [-.6, .45, .3]); v.scene.add(sun, sun.target); v.sun = sun; v.onTier(t => sun.setTier(t));
  v.air({ haze: .00025, colour: '#9aa6bc' });
  const sky = new gs.sky.Sky(v, { time: 19.4, speed: 0, stars: 200, sun, physical: true, fog: true, env: true });
  const blocks = size < .3 ? 2 : Math.max(3, Math.round(5 * Math.sqrt(Math.min(1, size)))), busy = Math.max(.2, Math.min(.6, size));
  let city = null, mode = '', roof = null;
  const sum = { n: 0, ms: 0, t: 0 };
  const enter = key => async draw => {
    const t0 = performance.now(), opts = { seed: 5, blocks, style: 'downtown', sky, traffic: busy, people: busy, crowd: false, sound: false, far: key === 'on' };
    let done = false, err = null; City.ready(opts).then(() => { done = true; }, e => { err = e; done = true; });
    await until(draw, () => done); if (err) throw err;
    city?.dispose(); city = new City(v, opts); city.warm(); mode = key; Object.assign(sum, { n: 0, ms: 0, t: 0 });
    const o = city.plan.buildings.slice().sort((p, q) => q.h - p.h)[0]; roof = { x: (o.x0 + o.x1) / 2, z: (o.z0 + o.z1) / 2, y: o.h + 2.5 };
    const build = performance.now() - t0;
    for (let i = 0; i < 4; i++) await draw();
    const F = city.far;
    return { build, note: `${num(city.plan.buildings.length)} buildings${F ? `, ${num(F.count)} stand-ins past them, ${num(F.lampCount)} far lamps` : ''}` };
  };
  return {
    v, holds: `the view from the tallest roof of a made-up downtown of ${blocks} blocks a side, turning slowly round as dusk turns to night`,
    modes: [
      { key: 'off', name: 'the city alone', enter: enter('off') },
      { key: 'on', name: 'the city to the horizon: stand-ins, far lights and hills', enter: enter('on') },
    ],
    path(t, cam) {
      if (!city) return;
      const dt = t > sum.t ? Math.min(.1, t - sum.t) : 0; sum.t = t;
      const a = t * .16;
      cam.position.set(roof.x, roof.y, roof.z); cam.lookAt(roof.x + Math.cos(a) * 100, roof.y - 9, roof.z + Math.sin(a) * 100); cam.updateMatrixWorld();
      sun.follow(roof.x, 0, roof.z); sky.time = 19.4 + Math.min(2, t * .1); sky.update(dt);
      const t0 = performance.now(); city.update(dt, cam.position); sum.ms += performance.now() - t0; sum.n++;
    },
    tell() {
      if (!city || !sum.n) return null;
      const ms = `the city's code ${(sum.ms / sum.n).toFixed(2)} ms a frame`, F = city.far;
      return mode === 'off' || !F ? ms : `${ms} · ${num(F.count)} stand-ins, ${num(F.lampCount)} far lamps, ${num(F.triangles)} triangles in ${F.draws} draws`;
    },
    dispose() { city?.dispose(); city = null; sky.dispose(); clear(v); },
  };
}

/* ---------- open city: everything an open-city game asks for at once ---------- */
// What an open-city game asks of a phone all at once (Rob's open-city pick 1, 2026-11-15): a drive at 16 metres a second
// across a made-up city of ten blocks a side, corner to corner and back, behind a car, with the camera in a chase. Three
// runs, each with more on: 'day' the city to the horizon with its traffic, people on the pavements and cars parked at the
// kerbs, at midday and dry; 'night' the same drive at night in the rain, street lamps and headlights casting shadows, the
// streets wet and drops on the lens; 'chase' the night drive with three cars chasing, the city made solid in physics
// (gs.physics3d: buildings, kerbs, street furniture, parked cars, the nearest traffic and people), the car a body that
// shoves the crates left in the road, people running from it and traffic braking for it. The city is not built ahead: it builds as the
// drive comes to it, as a game's would. 'brawl' (Rob's plan to take the engine past Sleeping Dogs, step 1, 2026-11-29) stops at
// a crossing in the middle of the city at night in the rain: four street fights at once (gs.fight Melee and Brawler, the blows
// passed to gs.characters Reactions), a ring of people watching them and the traffic braking round them, the camera walking
// round. tell() gives each system's own time a frame and what the city holds in memory, so a phone, the Ally or a computer
// says what a city game can spend where (the budgets in docs/open-city.md).
function opencity({ gs, HD, size }) {
  const T = gs.THREE, { City, Metro } = gs.city, { vehicle, human } = gs.models, k = Math.min(1, Math.max(.2, size));
  const v = new gs.hd.HDView({ bg: '#8a98b0', fog: .0009, env: .5, amb: .5, fov: 62 });
  v.cam.near = .2; v.cam.far = 10800; v.cam.updateProjectionMatrix();
  const sun = gs.hd.sun('#fff0d8', 2.6, 70, [-.5, .8, .35]); v.scene.add(sun, sun.target); v.sun = sun; v.onTier(t => sun.setTier(t));
  v.air({ haze: .0006, colour: '#9aa6bc' });
  const sky = new gs.sky.Sky(v, { time: 13, speed: 0, stars: 200, sun, physical: true, fog: true, env: true });
  // (what v.look('city night') changes, as the scene sets it by day: put back for the runs by day after a night run)
  const DAY_LOOK = Object.fromEntries(['exposure', 'bloom', 'glare', 'shafts', 'envI', 'grade', 'lut', 'lutAmount', 'flare', 'star', 'film', 'autoExposure', 'beams'].map(n => [n, v[n]]));
  const { world: _w, sun: _s, ...AIR0 } = v._air, DAY_AIR = { ...AIR0, colour: v._air.colour && '#' + v._air.colour.getHexString(), sunColour: v._air.sunColour && '#' + v._air.sunColour.getHexString() };
  const blocks = size < .15 ? 2 : size < .3 ? 3 : Math.max(4, Math.round(10 * Math.sqrt(k))), busy = 1.3 * k, SPEED = 16, BACK = [12, 21, 30];
  const car = vehicle('car', { style: 'sports', seed: 11, colour: '#c8321e' }), chasers = BACK.map((_, i) => vehicle('car', { style: 'saloon', seed: 40 + i, colour: '#e8e8ea' }));
  v.scene.add(car); for (const c of chasers) { c.visible = false; v.scene.add(c); }
  let city = null, weather = null, world = null, body = null, path = null, mode = '', ready = false, crates = [], gps = null;
  const crateGeo = new T.BoxGeometry(.8, .8, .8), crateMat = gs.hd.pbr('#8a6a44', { rough: .8 });
  const sum = { n: 0, t: 1e9, city: 0, weather: 0, physics: 0, sky: 0, heading: 0, scare: 0, hits: 0, making: 0, made: 0, most: 0, fight: 0, people: 0, blows: 0, blocked: 0, falls: 0 }, P = {}, Q = {}, ahead = new T.Vector3();
  // the brawl: four pairs who fight, and a ring of people who watch them (sculpted once, as the city's people are)
  // (the city's own people, City.folk: sculpted already for its pavements, so the brawl costs no more sculpting)
  const PAIRS = Math.max(2, Math.round(4 * Math.sqrt(k))), WATCH = Math.max(4, Math.round(12 * k)), FOLK = City.folk;
  // the gang: one fighter (played by a simple script, as a player would) against a gang that takes turns (steps 4 to 7)
  const GANG = Math.max(3, Math.round(5 * Math.sqrt(k)));
  const BRAWL = Array.from({ length: Math.max(PAIRS * 2, GANG + 1) + WATCH }, (_, i) => FOLK[(i * 5 + (i >> 2)) % FOLK.length]);
  let crowd = [], pairs = [], spot = null, rng = null, gang = null, hero = null, weapons = null, arms = new Map(), chase = null, stunt = null;
  const armGeo = new T.BoxGeometry(1, 1, 1), armMat = gs.hd.pbr('#6a5a48', { rough: .7 }), ARM_SIZE = { plank: [.1, .03, 1.1], pipe: [.05, .05, .9], lid: [.55, .05, .55], broom: [.04, .04, 1.3], bat: [.07, .07, .85], bottle: [.07, .07, .28] };
  // the whole city: four districts side by side with land and roads between, each made as the drive comes near it (gs.city Metro)
  const DISTRICTS = [['downtown', 6], ['oldtown', 5], ['suburb', 5], ['harbour', [5, 3]]].map(([style, b]) => ({ style, blocks: size < .15 ? 2 : Array.isArray(b) ? b.map(n => Math.max(2, Math.round(n * Math.sqrt(k)))) : Math.max(2, Math.round(b * Math.sqrt(k))) }));
  let keyLit = null;
  const drop = () => { keyLit?.stop(); keyLit = null; for (const w of crowd) w.f.removeFromParent(); crowd = []; pairs = []; spot = null; gang = hero = weapons = chase = null; if (stunt) { stunt.who.removeFromParent(); for (const m of stunt.taken) m.removeFromParent(); } stunt = null; for (const m of arms.values()) m.removeFromParent(); arms.clear(); gps?.dispose(); gps = null; for (const m of crates) m.removeFromParent(); crates = []; weather?.dispose(); weather = null; world?.dispose?.(); world = body = null; city?.dispose(); city = null; if (v.drops) v.drops.on = false; };
  const enter = key => async draw => {
    const t0 = performance.now(), night = key === 'night' || key === 'chase' || key === 'brawl' || key === 'gang' || key === 'run' || key === 'hijack' || key === 'hill';
    const opts = { seed: 23, blocks, style: key === 'hill' ? 'hillside' : 'downtown', sky, traffic: busy, people: busy, sound: false, far: true };
    if (!ready) {   // (the people are sculpted the first time a phone meets them, and kept)
      let done = false, err = null; City.ready(opts).then(() => { done = true; }, e => { err = e; done = true; });
      await until(draw, () => done); if (err) throw err; if (!done) throw new Error('the city\'s people were not sculpted in time'); ready = true;
    }
    drop(); mode = key;
    if (key === 'chase') { let done = false; gs.physics3d.loadPhysics3D().then(() => { done = true; }, () => { done = true; }); await until(draw, () => done); }
    // corner to corner across the city and back, on the driving side of the roads (gs.city route), smoothed at the corners;
    // the whole city: from the south of downtown down to the harbour's quay and back
    let lo, hi;
    if (key === 'metro') {
      city = new Metro(v, { seed: 23, districts: DISTRICTS, sky, traffic: busy, people: busy, sound: false, far: true });
      const a = city.districts[0].rect, h = city.districts.find(d => d.harbour).rect;
      lo = { x: (a.x0 + a.x1) / 2, z: (a.z0 + a.z1) / 2 }; hi = { x: (h.x0 + h.x1) / 2, z: h.z1 - 20 };
      gps = new gs.city.Gps(city); gps.to(hi); gps.show(v);   // the way to the harbour, on the road ahead
      city.prepare(lo);   // (what a game's loading screen makes: the districts near the start; the harbour is made on the way, a step at a time, in a full-size city)
    } else {
      const plan = gs.city.layout(opts), xs = plan.nodes.map(n => n.x), zs = plan.nodes.map(n => n.z);
      lo = { x: Math.min(...xs) + 20, z: Math.min(...zs) + 20 }; hi = { x: Math.max(...xs) - 20, z: Math.max(...zs) - 20 };
      if (key === 'hill') { const mx = xs.slice().sort((a, b) => a - b)[xs.length >> 1]; lo = { x: mx, z: Math.max(...zs) - 4 }; hi = { x: mx, z: Math.min(...zs) + 4 }; }   // (up the hill from the water and back)
      // the brawl's crossing: the one nearest the middle of the city, built first
      if (key === 'brawl' || key === 'gang' || key === 'run' || key === 'hijack') { const mx = (lo.x + hi.x) / 2, mz = (lo.z + hi.z) / 2; spot = plan.nodes.reduce((b, n) => Math.hypot(n.x - mx, n.z - mz) < Math.hypot(b.x - mx, b.z - mz) ? n : b, plan.nodes[0]); spot = { x: spot.x, z: spot.z }; }
      city = new City(v, { ...opts, at: spot || lo });
    }
    // (the whole city: up downtown's slip road, along the highway and down to the harbour, over the river and back by the road between)
    const up = key === 'metro' && city.ramps.find(r => r.a === city.districts[0]), via = up && city.along(city.ring, up.ringS + up.join * 80);
    const go = via ? { points: city.route(lo, via).points.concat(city.route(via, hi).points.slice(1)) } : city.route(lo, hi), back = city.route(hi, lo), pts = go.points.concat(back.points.slice(1));
    path = new gs.paths.Path(pts.filter((p, i) => !i || Math.hypot(p[0] - pts[i - 1][0], p[1] - pts[i - 1][1]) > 2).map(([x, z]) => ({ x, y: 0, z })), { loop: true, kind: 'smooth', tension: .3 });
    sky.time = night ? 22.5 : 13; sky.update(0);
    if (night) { weather = new gs.sky.Weather(v, { kind: 'rain', amount: .6, level: city, area: 28, max: Math.round(900 * k), lens: true }); weather.wet = 1; weather.pools = .4; weather.watch(car); }
    // the city at night as a game would show it: v.look('city night') (the eye opened up, the grade, the bloom, soaked
    // streets; the sky's city glow gives the fill); by day the view's own settings, as the scene made them
    if (night) v.look('city night', { sun: false }); else if (v._look) { v.look(null); Object.assign(v, DAY_LOOK, { grade: DAY_LOOK.grade && { ...DAY_LOOK.grade } }); v.air(DAY_AIR); }
    if (key === 'chase') {
      world = new gs.physics3d.World3D(); city.solid(world);
      body = world.box(null, 1.9, 1.3, 4.4, { moving: true, at: { x: lo.x, y: .7, z: lo.z }, tag: 'car', sound: 'metal' });
      world.onHit(() => { sum.hits++; });
      // crates and bins left in the road along the drive, for the car to shove aside (the city's own things are fixed or move by its code)
      for (let i = 0; i < Math.round(36 * k); i++) {
        const p = path.offset((i + .5) * path.length / Math.round(36 * k), (i % 3 - 1) * 1.4, {}), m = new T.Mesh(crateGeo, crateMat);
        m.castShadow = m.receiveShadow = true; v.scene.add(m); crates.push(m);
        world.box(m, .8, .8, .8, { at: { x: p.x, y: .45 + (i % 2) * .85, z: p.z }, tag: 'crate', sound: 'wood' });
      }
    }
    for (const c of chasers) c.visible = key === 'chase';
    car.visible = key !== 'brawl' && key !== 'gang' && key !== 'run';
    if (key === 'brawl') {
      let seed = 7; rng = () => (seed = (seed * 16807) % 2147483647) / 2147483647;   // (the same fights in every run)
      const { Melee, Brawler } = gs.fight, { Reactions } = gs.characters, person = (i, x, z, yaw) => { const f = human(BRAWL[i]); f.position.set(spot.x + x, 0, spot.z + z); f.rotation.y = yaw; v.scene.add(f); return f; };
      for (let i = 0; i < PAIRS; i++) {
        const a = i / PAIRS * Math.PI * 2 + .4, cx = Math.cos(a) * 2.2, cz = Math.sin(a) * 2.2, side = [cx - .7, cz, cx + .7, cz];
        const fa = person(i * 2, side[0], side[1], Math.PI / 2), fb = person(i * 2 + 1, side[2], side[3], -Math.PI / 2);
        const me = f => { const r = new Reactions(f, { world: false, link: false }); return { f, react: r, m: new Melee(f, { react: r }), ai: new Brawler({ skill: .35 + .15 * (i % 4), rng, mean: .3 + .1 * i }), pose: '' }; };
        pairs.push([me(fa), me(fb)]); crowd.push(pairs[i][0], pairs[i][1]);
      }
      for (let i = 0; i < WATCH; i++) {   // the ring: stood five metres or so round the fights, facing them
        const a = (i + .5) / WATCH * Math.PI * 2, r = 5 + (i % 3) * .6, x = Math.cos(a) * r, z = Math.sin(a) * r;
        const f = person(PAIRS * 2 + i, x, z, Math.atan2(-x, -z)); f.rig.play('idle', { fade: 0 }); crowd.push({ f, watch: true });
      }
    }
    if (key === 'hijack') {
      // the car behind one of the traffic, then beside it: every other one leapt onto and taken (gs.city Hijack), the rest
      // shoved off the road (Ram); the one who leaps is one of the city's people
      const who = human(BRAWL[0]); who.visible = false; v.scene.add(who);
      stunt = { hj: new gs.city.Hijack(city), ram: new gs.city.Ram(city), who, me: { x: spot.x, z: spot.z, heading: 0, speed: 0, wid: 1.9, len: 4.4 }, target: null, n: 0, t: 0, pose: '', taken: [], tap: 0, done: { hijacked: 0, fell: 0, rammed: 0, leaps: 0 } };
    }
    if (key === 'run') {
      // a foot chase from the middle crossing: one runs (gs.climb Flee), one chases; both go over what is in the way (Runner)
      let seed = 13; rng = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
      const { Runner, Flee } = gs.climb, things = (x, z, r) => city.runThings(x, z, r);
      const body = (i, x, z) => { const f = human(BRAWL[i]); f.position.set(x, 0, z); v.scene.add(f); f.rig.play('run', { fade: 0 }); return f; };
      // (on the pavement past the crossing's corner, the way the street's bins, benches, lamp posts and parked cars line it, and
      // making for the far end of the street: as a game's runner makes for somewhere)
      const a = { f: body(0, spot.x + 7, spot.z + 12), legs: new Runner({ things }), yaw: 0, speed: 0, pose: '' }, b = { f: body(1, spot.x + 7, spot.z + 5), legs: new Runner({ things }), yaw: 0, speed: 0, pose: '' };
      chase = { a, b, flee: new Flee({ things, rng, lose: 60, goal: { x: spot.x + 7, z: spot.z + 160 } }), moves: {}, steps: 0, gap: 0, most: 0, least: 1e9 }; crowd.push(a, b);
      for (const r of [a, b]) r.legs.who = r === a ? 'runs' : 'chases';
    }
    if (key === 'gang') {
      // on the pavement at a corner of the crossing, so the street's things are in reach: its bins, lamp posts, benches and walls
      let seed = 11; rng = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
      const { Melee, Gang, Finishes, Weapons } = gs.fight, { Reactions } = gs.characters;
      const c = { x: spot.x + 7, z: spot.z + 7 }; spot = c;
      const person = (i, x, z, yaw) => { const f = human(BRAWL[i]); f.position.set(c.x + x, 0, c.z + z); f.rotation.y = yaw; v.scene.add(f); return f; };
      const finishes = new Finishes((x, z, r) => city.finishSpots(x, z, r));
      const hf = person(0, 0, 0, 0), hr = new Reactions(hf, { world: false, link: false });
      hero = { f: hf, react: hr, m: new Melee(hf, { react: hr, finishes }), pose: '', cool: 0, n: 0, grabs: 0, hero: true }; crowd.push(hero);
      gang = new Gang({ tokens: 2, rng, skill: .55 });
      for (let i = 0; i < GANG; i++) {
        const a = i / GANG * Math.PI * 2, x = Math.sin(a) * 3.2, z = Math.cos(a) * 3.2, f = person(1 + i, x, z, a + Math.PI), r = new Reactions(f, { world: false, link: false });
        const w = { f, react: r, m: new Melee(f, { react: r, ...(i === 0 ? { weapon: 'bat' } : {}) }), pose: '', down: 0, home: { x, z } }; gang.add(w.m); crowd.push(w); pairs.push(w);   // (one of them with a bat)
      }
      const ev = (m, names) => { for (const e of names) m.on(e, () => { sum[e] = (sum[e] || 0) + 1; }); };
      ev(hero.m, ['counter', 'grab', 'throw', 'finish', 'armed', 'broke', 'disarm']); for (const w of pairs) ev(w.m, ['countered']);
      // what lies about to fight with: the street's own by its bins, and a pipe and a plank where this fight is
      weapons = new Weapons();
      for (const w of city.streetWeapons({ seed: 5 })) if (Math.hypot(w.x - c.x, w.z - c.z) < 14) weapons.add(w.kind, w.x, w.z, w);
      weapons.add('plank', c.x - 1.8, c.z + 1.2, { turn: .6 }); weapons.add('pipe', c.x + 2.2, c.z - .8, { turn: 2.1 });
      hero.m.on('disarm', e => { if (!e.taken) weapons.drop(e.weapon, e.who.pos.x, e.who.pos.z, { turn: rng() * 6 }); });   // (a bat countered off them falls where they stood)
      for (const it of weapons.items) { const [sx, sy, sz] = ARM_SIZE[it.kind] || [.06, .06, .9], m = new T.Mesh(armGeo, armMat); m.scale.set(sx, sy, sz); m.position.set(it.x, (it.y || 0) + sy / 2, it.z); m.rotation.y = it.turn || 0; m.castShadow = true; v.scene.add(m); arms.set(it, m); }
      for (let i = 0; i < WATCH; i++) {   // a ring further out, watching
        const a = (i + .5) / WATCH * Math.PI * 2, r = 7 + (i % 3) * .6, x = Math.cos(a) * r, z = Math.sin(a) * r;
        const f = person(GANG + 1 + i, x, z, Math.atan2(-x, -z)); f.rig.play('idle', { fade: 0 }); crowd.push({ f, watch: true });
      }
    }
    Object.assign(sum, { n: 0, t: 1e9, city: 0, weather: 0, physics: 0, sky: 0, scare: 0, hits: 0, making: 0, made: 0, most: 0, fight: 0, people: 0, blows: 0, blocked: 0, falls: 0, counter: 0, countered: 0, grab: 0, throw: 0, finish: 0, armed: 0, broke: 0, disarm: 0, taken: 0, clock: 0 });
    // the fighters lit as a film lights its actors at night (v.keyLight: a soft key from the camera's side, a cool rim behind)
    if (night && (key === 'brawl' || key === 'gang')) keyLit = v.keyLight?.(crowd.filter(w => !w.watch).map(w => w.f)) || null;
    const build = performance.now() - t0;
    for (let i = 0; i < 4; i++) await draw();
    if (key === 'hijack') return { build, note: `car to car in the traffic of a crossing of ${num(city.plan.buildings.length)} buildings, ${num(city.cars.list.length)} cars` };
    if (key === 'run') return { build, note: `a foot chase from a crossing of ${num(city.plan.buildings.length)} buildings, ${num(city.parked.length)} parked cars, ${num(city.cars.list.length)} cars, ${num(city.people.list.length)} people` };
    if (key === 'gang') return { build, note: `one against a gang of ${GANG} who take turns, ${weapons.items.length} things to fight with lying about and ${WATCH} people watching, by a crossing of ${num(city.plan.buildings.length)} buildings, ${num(city.cars.list.length)} cars, ${num(city.people.list.length)} people` };
    if (key === 'brawl') return { build, note: `${PAIRS} fights and ${WATCH} people watching at a crossing of ${num(city.plan.buildings.length)} buildings, ${num(city.cars.list.length)} cars, ${num(city.people.list.length)} people` };
    if (key === 'metro') return { build, note: `${city.districts.length} districts of ${num(city.districts.reduce((n, d) => n + d.plan.buildings.length, 0))} buildings, ${city.connectors.length} roads between them, a drive of ${num(path.length)} m` };
    return { build, note: `${num(city.plan.buildings.length)} buildings, ${num(city.cars.list.length)} cars, ${num(city.parked.length)} parked, ${num(city.people.list.length)} people, a drive of ${num(path.length)} m` };
  };
  const place = (m, d, dt) => {
    path.at(d, P); path.at(d + 3, Q);
    // (on the whole city's slip roads, bridges and highway: at the road's height, nose up a climb)
    const y = mode === 'metro' ? city.ground(P.x, P.z, (m.userData.y ?? 0) + 2) : city.hy(P.x, P.z), yq = mode === 'metro' ? city.ground(Q.x, Q.z, y + 2) : city.hy(Q.x, Q.z); m.userData.y = y; P.y = y;
    m.position.set(P.x, y, P.z); m.rotation.order = 'YXZ'; m.rotation.set(Math.atan2(yq - y, 3), Math.atan2(Q.x - P.x, Q.z - P.z) + Math.PI, 0); m.move(dt, SPEED, { steer: 0 }); m.updateMatrixWorld(true);
    return Math.atan2(Q.x - P.x, Q.z - P.z);
  };
  // the brawl, by the clock: the camera walks round the crossing at 7 m; each pair fights on (a fighter put down gets up and
  // goes again at full health), the watchers turn their heads to the nearest fight, and the traffic brakes for them all
  const near = (x, z) => { let b = null, d = 1e9; for (const [a] of pairs) { const p = a.f.position, e = Math.hypot(p.x - x, p.z - z); if (e < d) { d = e; b = a.f; } } return b; };
  const brawl = (t, cam) => {
    const back = t < sum.t, dt = back ? 1 / 60 : Math.min(.1, t - sum.t); sum.t = t;
    const a = t * .22, cy = 1.7 + .4 * Math.sin(t * .3); cam.position.set(spot.x + Math.cos(a) * 7, cy, spot.z + Math.sin(a) * 7); ahead.set(spot.x, 1.1, spot.z); cam.lookAt(ahead); cam.updateMatrixWorld();
    sun.follow(spot.x, 0, spot.z);
    let t0 = performance.now(); sky.update(dt); sum.sky += performance.now() - t0;
    t0 = performance.now();
    for (const pair of pairs) for (let i = 0; i < 2; i++) {
      const me = pair[i], foe = pair[1 - i], o = me.ai.think(dt, me.m, foe.m);
      me.m.attack(o.attack); me.m.block(o.block); if (o.dodge) me.m.dodge(o.dodge);
      for (const hit of me.m.update(dt, [foe.m])) { if (hit.blocked) sum.blocked++; else { sum.blows++; hit.who.hp -= hit.damage; if (hit.knock) sum.falls++; } }
      if (me.m.hp <= 0 && me.react.state === 'steady') me.m.hp = me.m.maxHp;   // (up again and back in)
      const p = me.f.position, w = o.walk || { x: 0, z: 0 }, sx = (me.m.walk.x + w.x) * dt, sz = (me.m.walk.z + w.z) * dt;
      if (!me.react.busy) { p.x = Math.max(spot.x - 4, Math.min(spot.x + 4, p.x + sx)); p.z = Math.max(spot.z - 4, Math.min(spot.z + 4, p.z + sz)); }
      me.f.rotation.y = me.m.facing ?? o.face ?? me.f.rotation.y;
      city.avoid(p, 1.2);
    }
    sum.fight += performance.now() - t0;
    t0 = performance.now();
    for (const w of crowd) {
      if (w.m) { const pose = w.m.pose || w.m.guardPose; if (w.m.pose) { w.f.rig.play(pose, { at: w.m.at, fade: .06 }); w.pose = ''; } else if (w.pose !== pose) { w.pose = pose; w.f.rig.play(pose, { fade: .15 }); } w.react.update(dt); }
      else if (w.watch && w.f.rig.face) w.f.rig.face.look(near(w.f.position.x, w.f.position.z)?.position || ahead);
      w.f.rig.update(dt); w.f.see?.(cam, 800);
    }
    sum.people += performance.now() - t0;
    t0 = performance.now(); city.update(dt, spot); const took = performance.now() - t0; sum.city += took; sum.most = Math.max(sum.most, took);
    if (weather) { t0 = performance.now(); weather.update(dt); sum.weather += performance.now() - t0; }
    sum.n++;
  };
  // one against a gang, by the clock: the one is played by a short script as a player would play (counter what is coming,
  // pick up what lies about, grab and take them to the nearest bin, post, bench or wall, else hit), the gang takes turns
  // (gs.fight Gang), a foe put out gets up again after a while; the camera walks round at 7 m
  const nearFoe = p => { let b = null, d = 1e9; for (const w of pairs) { if (w.m.out || w.react.busy || w.m.hp <= 0) continue; const q = w.f.position, e = Math.hypot(q.x - p.x, q.z - p.z); if (e < d) { d = e; b = w; } } return [b, d]; };
  const heroThink = (dt, h) => {
    const m = h.m, p = h.f.position, t = sum.clock; h.cool -= dt;
    if (m.react?.busy || m.finishing) return;
    if (m.holding) {
      // every other hold: walked to the nearest bin, post, bench, car or wall and finished on it; the rest: two knees and a throw
      if (m.finishNear && h.grabs % 2) { m.attack('heavy'); return; }
      const q = m.holding.pos; let best = null, bd = 7;
      for (const s of city.finishSpots(p.x, p.z, 7)) { if (s.taken) continue; const d = Math.hypot(s.x - q.x, s.z - q.z); if (d < bd) { bd = d; best = s; } }
      if (best && m.holdT < 3.2 && h.grabs % 2) { const yaw = Math.atan2(best.x - p.x, best.z - p.z); h.f.rotation.y = yaw; h.walk = { x: Math.sin(yaw) * 2.2, z: Math.cos(yaw) * 2.2 }; return; }
      if (m.knees < 2) m.attack('light'); else { m.throwDir = { x: Math.sin(h.f.rotation.y), z: Math.cos(h.f.rotation.y) }; m.attack('heavy'); }
      return;
    }
    // a blow coming: countered (the button a player presses on the tell)
    if (!m.move || m.phase === 'recover') for (const w of pairs) if (w.m.move && w.m.tell > .25 && Math.hypot(w.f.position.x - p.x, w.f.position.z - p.z) < 2.6) { if (m.counter()) return; }
    // after a while, what lies about is picked up and used till it breaks
    if (!m.weapon && t > 12) { const it = weapons.near(m, 1.3); if (it && weapons.take(m, it)) { sum.taken++; return; } }
    const [foe, d] = nearFoe(p); if (!foe) return;
    let yaw = Math.atan2(foe.f.position.x - p.x, foe.f.position.z - p.z);
    if (!m.weapon && !m.move && t > 12) { const it = weapons.near(m, 5); if (it) { yaw = Math.atan2(it.x - p.x, it.z - p.z); h.f.rotation.y = yaw; h.walk = { x: Math.sin(yaw) * 2.4, z: Math.cos(yaw) * 2.4 }; return; } }
    h.f.rotation.y = m.facing ?? yaw;
    if (d > (m.weapon ? 1.6 : 1.35)) { if (!m.move) h.walk = { x: Math.sin(yaw) * 3, z: Math.cos(yaw) * 3 }; return; }
    if (h.cool <= 0 && !m.move) {
      // a grab when there is something to finish them on close by them (or every fourth go), else jabs and a heavy
      const q = foe.f.position, byThing = !m.weapon && city.finishSpots(q.x, q.z, 2.6).some(s => !s.taken && Math.hypot(s.x - q.x, s.z - q.z) < 2.6);
      h.n++; const b = m.weapon ? (h.n % 3 ? 'light' : 'heavy') : byThing || h.n % 4 === 0 ? 'grab' : h.n % 2 ? 'light' : 'heavy';
      if (b === 'grab') h.grabs = (h.grabs || 0) + 1; m.attack(b); h.cool = .55;
    }
  };
  // the foot chase, by the clock: the one who runs is told the way by Flee, the one who chases runs at them, both by their
  // own Runner over bins, benches and parked cars and round the posts and walls; the camera follows behind the chaser
  const runner = (r, dt, want, free) => {
    const p = r.f.position, L = r.legs; r.speed += (want.speed - r.speed) * Math.min(1, dt * 3);
    if (!L.busy) { const d = Math.atan2(Math.sin(want.yaw - r.yaw), Math.cos(want.yaw - r.yaw)); r.yaw += Math.max(-dt * 6, Math.min(dt * 6, d)); }
    L.update(dt, { x: p.x, z: p.z, yaw: r.yaw, speed: r.speed }, free);
    for (const e of L.events) if (e !== 'over' && e !== 'landed') chase.moves[e] = (chase.moves[e] || 0) + 1;
    if (L.busy) { p.set(L.pos.x, L.pos.y, L.pos.z); if (r.pose !== L.pose) { r.pose = L.pose; r.f.rig.play(L.pose, { fade: .08, at: 0 }); } r.f.rig.play(L.pose, { at: L.at }); }
    else {
      if (L.steer) r.yaw += L.steer * dt * 4;
      if (r.pose !== 'run') { r.pose = 'run'; r.f.rig.play('run', { fade: .12 }); }
      p.x += Math.sin(r.yaw) * r.speed * dt; p.z += Math.cos(r.yaw) * r.speed * dt; p.y = L.pos.y;
      // (the walker's own collision with what is too high to cross: slid along it, as a game's mover does)
      for (const t of city.runThings(p.x, p.z, 2)) if (t.h > p.y + 2.4 || t.kind === 'post') { const c = Math.cos(t.turn || 0), s = Math.sin(t.turn || 0), lx = (p.x - t.x) * c - (p.z - t.z) * s, lz = (p.x - t.x) * s + (p.z - t.z) * c, hx = t.w / 2 + .3, hz = t.d / 2 + .3;
        if (Math.abs(lx) < hx && Math.abs(lz) < hz) { const px = hx - Math.abs(lx), pz = hz - Math.abs(lz); const nx = px < pz ? Math.sign(lx) * px : 0, nz = px < pz ? 0 : Math.sign(lz) * pz; p.x += nx * c + nz * s; p.z += -nx * s + nz * c; } }
    }
    r.f.rotation.y = r.yaw;
  };
  // car to car, by the clock: the car is put behind a car of the traffic, comes up beside it one lane over, and either
  // the leap (holding on with a tap every quarter second) or a shove off the road; then the next car
  const stuntFrame = (t, cam) => {
    const back = t < sum.t, dt = back ? 1 / 60 : Math.min(.1, t - sum.t); sum.t = t;
    const S = stunt, me = S.me, cars = city.cars;
    let t0 = performance.now(); sky.update(dt); sum.sky += performance.now() - t0;
    t0 = performance.now();
    if (!S.target || !cars.has(S.target) || S.target.mode === 'loose' || S.target.mode === 'wreck' || (S.t += dt) > 12) {
      // the next: one of the traffic going along a road, near the middle (a car of our own put on the road when none is)
      S.target = cars.list.filter(c => c.mode === 'lane' && !c.police).sort((a, b) => Math.hypot(a.x - spot.x, a.z - spot.z) - Math.hypot(b.x - spot.x, b.z - spot.z))[0] || cars.add({ x: spot.x + 30, z: spot.z });
      S.n++; S.t = 0; S.side = S.n % 2 ? -1 : 1;
    }
    const c = S.target;
    if (c && !S.hj.busy) {
      // coming up from 12 m behind to beside it over three seconds, one lane over on side
      const k = Math.min(1, S.t / 3), along = -12 * (1 - k), vC = c.v || 0;
      const sx = Math.sin(c.heading), sz = Math.cos(c.heading), ax = Math.cos(c.heading), az = -Math.sin(c.heading), lat = S.side * 3.4;
      me.x = c.x + sx * along + ax * lat; me.z = c.z + sz * along + az * lat; me.heading = c.heading; me.speed = vC + (k < 1 ? 4 : 0);
      me.x += S.ram.shift.x * .14; me.z += S.ram.shift.z * .14;   // (the shove's swerve towards the car, as a game's car would steer it)
    }
    S.hj.update(dt, me); S.ram.update(dt, me);
    if (S.n % 2) { if (S.hj.ready && !S.hj.busy) S.hj.jump(me); if (S.hj.state === 'roof' && (S.tap += dt) > .25) { S.tap = 0; S.hj.hold(); } }
    else if (!S.ram.busy && S.ram.aim(me, -S.side)) S.ram.hit(-S.side);   // (the car is on the other side of us from side: towards it)
    for (const e of S.hj.events) { if (e.kind === 'hijacked') { S.done.hijacked++; if (e.vehicle) S.taken.push(e.vehicle); S.target = null; } else if (e.kind === 'fell') { S.done.fell++; S.target = null; } else if (e.kind === 'leap') S.done.leaps++; }
    for (const e of S.ram.events) if (e.kind === 'rammed') { S.done.rammed++; S.target = null; }
    // what was taken is left where it stopped, after a while gone (a run, not a game: the car it came from drives on)
    while (S.taken.length > 3) S.taken.shift().removeFromParent();
    S.who.visible = S.hj.busy;
    if (S.hj.busy) { S.who.position.set(S.hj.pos.x, S.hj.pos.y, S.hj.pos.z); S.who.rotation.y = S.hj.yaw; if (S.pose !== S.hj.pose) { S.pose = S.hj.pose; S.who.rig.play(S.pose, { fade: .08, at: 0 }); } S.who.rig.play(S.pose, { at: S.hj.at }); S.who.rig.update(dt); }
    car.position.set(me.x, 0, me.z); car.rotation.y = me.heading + Math.PI; car.move?.(dt, me.speed, { steer: 0 }); car.updateMatrixWorld(true);
    sum.fight += performance.now() - t0;
    const fx = Math.sin(me.heading), fz = Math.cos(me.heading); cam.position.set(me.x - fx * 9 - Math.cos(me.heading) * S.side * 2, 3.4, me.z - fz * 9 + Math.sin(me.heading) * S.side * 2); ahead.set(me.x + fx * 6, 1.2, me.z + fz * 6); cam.lookAt(ahead); cam.updateMatrixWorld();
    sun.follow(me.x, 0, me.z);
    t0 = performance.now(); city.update(dt, { x: me.x, z: me.z }); const took = performance.now() - t0; sum.city += took; sum.most = Math.max(sum.most, took);
    if (weather) { t0 = performance.now(); weather.update(dt); sum.weather += performance.now() - t0; }
    sum.n++;
  };
  const runFrame = (t, cam) => {
    const back = t < sum.t, dt = back ? 1 / 60 : Math.min(.1, t - sum.t); sum.t = t;
    const { a, b } = chase, pa = a.f.position, pb = b.f.position;
    let t0 = performance.now(); sky.update(dt); sum.sky += performance.now() - t0;
    t0 = performance.now();
    const o = chase.flee.think(dt, { x: pa.x, z: pa.z, yaw: a.yaw, speed: a.speed }, { x: pb.x, z: pb.z });
    if (chase.flee.state === 'caught' || chase.flee.state === 'lost') { chase.ended = chase.flee.state; chase.flee.reset(); pa.set(pa.x + Math.sin(a.yaw) * 8, 0, pa.z + Math.cos(a.yaw) * 8); a.legs.reset(); }   // (it goes on: off again ahead)
    runner(a, dt, o, o.free);
    runner(b, dt, { yaw: Math.atan2(pa.x - pb.x, pa.z - pb.z), speed: 7.6 }, true);
    for (const r of [a, b]) { r.f.rig.update(dt, { speed: r.legs.busy ? 0 : r.speed }); r.f.see?.(cam, 800); }
    city.people.scare(pa, 6, 2);   // (people get out of the way of someone running at them)
    const gap = Math.hypot(pa.x - pb.x, pa.z - pb.z); chase.gap += gap; chase.most = Math.max(chase.most, gap); chase.least = Math.min(chase.least, gap); chase.steps++;
    sum.fight += performance.now() - t0;
    const fx = Math.sin(b.yaw), fz = Math.cos(b.yaw); cam.position.set(pb.x - fx * 5, 2.6 + pb.y, pb.z - fz * 5); ahead.set((pa.x + pb.x) / 2, 1.2, (pa.z + pb.z) / 2); cam.lookAt(ahead); cam.updateMatrixWorld();
    sun.follow(pb.x, 0, pb.z);
    t0 = performance.now(); city.update(dt, pb); const took = performance.now() - t0; sum.city += took; sum.most = Math.max(sum.most, took);
    if (weather) { t0 = performance.now(); weather.update(dt); sum.weather += performance.now() - t0; }
    sum.n++;
  };
  const gangFrame = (t, cam) => {
    const back = t < sum.t, dt = back ? 1 / 60 : Math.min(.1, t - sum.t); sum.t = t; sum.clock = (sum.clock || 0) + dt;
    const hp = hero.f.position, a = t * .22, cy = 1.8 + .4 * Math.sin(t * .3);
    cam.position.set(spot.x + Math.cos(a) * 7, cy, spot.z + Math.sin(a) * 7); ahead.set((spot.x + hp.x) / 2, 1.1, (spot.z + hp.z) / 2); cam.lookAt(ahead); cam.updateMatrixWorld();
    sun.follow(spot.x, 0, spot.z);
    let t0 = performance.now(); sky.update(dt); sum.sky += performance.now() - t0;
    t0 = performance.now();
    const foes = pairs.map(w => w.m), all = [hero, ...pairs];
    // (the fight steps at 60 a second whatever the frame took, as it would in a game held at 60: on a slow build machine a frame
    // is a tenth of a second, and a blow's start-up, the window a counter is pressed in, would pass between two looks)
    const steps = Math.max(1, Math.ceil(dt * 60 - .01)), sdt = dt / steps;
    for (let st = 0; st < steps; st++) fightStep(sdt, foes, all);
    sum.fight += performance.now() - t0;
    t0 = performance.now();
    gangLook(dt, cam);
  };
  const fightStep = (dt, foes, all) => {
    hero.walk = null; heroThink(dt, hero);
    if ((hero.ringT = (hero.ringT ?? 0) - dt) <= 0) { hero.ringT = 4; city.people.gather({ x: spot.x, z: spot.z }, { r: 6.5, n: 16 }); }   // (the street's own people come to watch: step 13)
    const plan = gang.think(dt, hero.m);
    for (const w of pairs) { const o = plan.get(w.m); w.walk = o?.walk || null; if (o) { w.m.attack(o.attack); w.m.block(o.block); if (o.dodge) w.m.dodge(o.dodge); if (!w.m.facing && o.face != null) w.f.rotation.y = o.face; } }
    const hits = [...hero.m.update(dt, foes)]; for (const w of pairs) hits.push(...w.m.update(dt, [hero.m]));
    for (const hit of hits) { if (hit.blocked) sum.blocked++; else { sum.blows++; if (!hit.paired) hit.who.hp -= hit.damage; if (hit.knock) sum.falls++; } }   // (a knee, a throw or a finish took its own off: hit.paired)
    if (hero.m.hp < 30) hero.m.hp = hero.m.maxHp;   // (the one never goes down: this is a run to time, not a game)
    for (const w of all) {
      const p = w.f.position, m = w.m, o = w.walk || { x: 0, z: 0 };
      if (!w.react.busy) { p.x += (m.walk.x + o.x) * dt; p.z += (m.walk.z + o.z) * dt; p.x = Math.max(spot.x - 6, Math.min(spot.x + 6, p.x)); p.z = Math.max(spot.z - 6, Math.min(spot.z + 6, p.z)); }
      if (m.facing != null) w.f.rotation.y = m.facing;
      // a foe who was put out, or down to nothing, gets up a few seconds later at the edge of the fight and comes back in
      if (!w.hero && (m.out || m.hp <= 0) && w.react.state === 'steady' && (w.down += dt) > 3) { m.reset(); m.hp = m.maxHp; w.down = 0; p.set(spot.x + w.home.x * 1.6, 0, spot.z + w.home.z * 1.6); }
      city.avoid(p, 1.2);
    }
  };
  const gangLook = (dt, cam) => {
    let t0;
    // what lies about: shown where it lies, gone while someone holds it (the game's own look: here a plain board, pipe or lid)
    for (const [it, mesh] of arms) mesh.visible = weapons.items.includes(it);
    for (const it of weapons.items) if (!arms.has(it)) { const [sx, sy, sz] = ARM_SIZE[it.kind] || [.06, .06, .9], mm = new T.Mesh(armGeo, armMat); mm.scale.set(sx, sy, sz); mm.position.set(it.x, sy / 2 + (it.y || 0), it.z); v.scene.add(mm); arms.set(it, mm); }
    t0 = performance.now();
    for (const w of crowd) {
      if (w.m) { const pose = w.m.pose || w.m.guardPose; if (w.m.pose) { w.f.rig.play(pose, { at: w.m.at, fade: .06 }); w.pose = ''; } else if (w.pose !== pose) { w.pose = pose; w.f.rig.play(pose, { fade: .15 }); } w.react.update(dt); }
      else if (w.watch && w.f.rig.face) w.f.rig.face.look(hero.f.position);
      w.f.rig.update(dt); w.f.see?.(cam, 800);
    }
    sum.people += performance.now() - t0;
    t0 = performance.now(); city.update(dt, spot); const took = performance.now() - t0; sum.city += took; sum.most = Math.max(sum.most, took);
    if (weather) { t0 = performance.now(); weather.update(dt); sum.weather += performance.now() - t0; }
    sum.n++;
  };
  return {
    v, holds: `a drive at ${SPEED} m/s across a made-up downtown of ${blocks} blocks a side and back, behind a car, the city to the horizon, its traffic and people round it; then down from downtown to the harbour of a city of four districts`,
    modes: [
      { key: 'day', name: 'the city at midday, dry', enter: enter('day') },
      { key: 'night', name: 'at night in the rain: lamps, headlights, wet streets, drops on the lens', enter: enter('night') },
      { key: 'chase', name: 'a chase at night in the rain: three cars behind, the city solid in physics, people running', enter: enter('chase') },
      { key: 'metro', name: 'the whole city at midday: four districts with roads between, each made as the drive comes near', enter: enter('metro') },
      { key: 'brawl', name: 'a street brawl at night in the rain: four fights, a ring of people watching, the traffic braking round them', enter: enter('brawl') },
      { key: 'hijack', proof: true, name: 'car to car at night in the rain: up beside a car of the traffic, a leap onto its roof and in, or a shove off the road', enter: enter('hijack') },
      { key: 'run', proof: true, name: 'a foot chase at night in the rain: over bins, benches and parked cars, round the posts and corners, people getting out of the way', enter: enter('run') },
      { key: 'hill', proof: true, name: 'a hillside harbour district at night in the rain: terraced streets of tall narrow towers, a night market, alleys and roofs to cross', enter: enter('hill') },
      { key: 'gang', proof: true, name: 'one against a gang at night in the rain: they take turns, counters, grabs and throws, finishes on the street\'s things, weapons that break', enter: enter('gang') },
    ],
    pairs: [['night', 'brawl', 'a street brawl against the drive alone'], ['day', 'night', 'night in the rain against a dry midday'], ['night', 'chase', 'a chase in physics against the drive alone'], ['day', 'metro', 'the whole city against downtown alone']],
    path(t, cam) {
      if (!city) return;
      if (mode === 'brawl') return brawl(t, cam);
      if (mode === 'gang') return gangFrame(t, cam);
      if (mode === 'run') return runFrame(t, cam);
      if (mode === 'hijack') return stuntFrame(t, cam);
      const back = t < sum.t, dt = back ? 1 / 60 : Math.min(.1, t - sum.t); sum.t = t;
      const d = (t * SPEED) % path.length, h = place(car, d, dt);
      if (back) sum.heading = h; else sum.heading += Math.atan2(Math.sin(h - sum.heading), Math.cos(h - sum.heading)) * Math.min(1, dt * 3);
      chasers.forEach((c, i) => { if (c.visible) place(c, (d - BACK[i] + path.length) % path.length, dt); });
      const fx = Math.sin(sum.heading), fz = Math.cos(sum.heading);
      const cy = P.y || 0, far = mode === 'hill' ? 2 : 1;   // (on the hill further back and up, to see the street climb ahead)
      cam.position.set(P.x - fx * 9 * far, cy + 3.2 * far, P.z - fz * 9 * far); ahead.set(P.x + fx * 8, cy + 1.4, P.z + fz * 8); cam.lookAt(ahead); cam.updateMatrixWorld();
      sun.follow(P.x, cy, P.z);
      let t0 = performance.now(); sky.update(dt); sum.sky += performance.now() - t0;
      if (mode === 'chase') {
        city.avoid(car.position, 1.2); for (const c of chasers) city.avoid(c.position, 1.2);
        if ((sum.scare -= dt) <= 0) { city.people.scare(car.position, 14, 3); sum.scare = 1; }
      }
      gps?.update(dt, { x: P.x, z: P.z, heading: sum.heading });
      const making = !!city.making; t0 = performance.now(); city.update(dt, car.position); const took = performance.now() - t0; sum.city += took; sum.most = Math.max(sum.most, took);
      if (making) sum.making = Math.max(sum.making, took);
      if (weather) { t0 = performance.now(); weather.update(dt); sum.weather += performance.now() - t0; }
      if (world) {
        t0 = performance.now();
        body.body.setNextKinematicTranslation(world.inner({ x: P.x, y: .7, z: P.z })); body.body.setNextKinematicRotation({ x: 0, y: Math.sin(car.rotation.y / 2), z: 0, w: Math.cos(car.rotation.y / 2) });
        world.step(dt); sum.physics += performance.now() - t0;
      }
      sum.n++;
    },
    tell() {
      if (!city || !sum.n) return null;
      const n = sum.n, ms = x => (x / n).toFixed(2), B = HD.meshBytes(v.scene), heap = performance.memory?.usedJSHeapSize, all = city.districts ? city.cities : [city];
      const built = all.reduce((m, c) => m + [...c.chunks.values()].filter(c => c.group).length, 0), chunks = all.reduce((m, c) => m + c.chunks.size, 0), freed = all.reduce((m, c) => m + c.freed, 0);
      const parts = [`the city's code ${ms(sum.city)} ms, at most ${sum.most.toFixed(1)} in a frame`, `sky ${ms(sum.sky)} ms`];
      if (weather) parts.push(`rain and wet ${ms(sum.weather)} ms`);
      if (world) parts.push(`physics ${ms(sum.physics)} ms (${num(sum.hits)} hits)`);
      if (mode === 'hijack') { const D = stunt.done; parts.push(`the stunts ${ms(sum.fight)} ms (${D.leaps} leaps, ${D.hijacked} cars taken, ${D.fell} thrown off, ${D.rammed} shoved off the road, ${stunt.n} cars come up beside)`); }
      if (mode === 'run') { const M = chase.moves; parts.push(`the chase ${ms(sum.fight)} ms (${Object.entries(M).map(([k, n]) => `${n} ${k}`).join(', ') || 'nothing in the way'}; ${chase.a.legs.taken + chase.b.legs.taken} things gone over, the gap ${(chase.gap / chase.steps).toFixed(1)} m on average, ${chase.least.toFixed(1)} to ${chase.most.toFixed(1)}${chase.ended ? ', ' + chase.ended : ''})`); }
      if (mode === 'gang') parts.push(`the fight ${ms(sum.fight)} ms (${num(sum.blows)} blows landed, ${num(sum.blocked)} blocked, ${num(sum.falls)} falls; ${sum.counter} counters, ${sum.grab} grabs, ${sum.throw} throws, ${sum.finish} finishes on the street's things, ${sum.taken} weapons picked up, ${sum.broke} broken, ${sum.disarm} taken off them; at most ${gang.stats.most} of the gang attacking at once in ${gang.stats.turns} turns)`, `${crowd.length} people posed in ${ms(sum.people)} ms`);
      if (mode === 'brawl') parts.push(`the fights ${ms(sum.fight)} ms (${num(sum.blows)} blows landed, ${num(sum.blocked)} blocked, ${num(sum.falls)} falls)`, `${crowd.length} people posed in ${ms(sum.people)} ms`);
      if (gps) parts.push(`the way ${num(gps.left)} m to go, worked out ${gps.routes} times`);
      if (city.districts) parts.push(`${all.length} of ${city.districts.length} districts made` + (sum.making ? `, the city's code at most ${sum.making.toFixed(1)} ms a frame while making one` : ''));
      parts.push(`${built} of ${chunks} city chunks built, ${num(freed)} let go`, `meshes ${(B.js / 1048576).toFixed(1)} MB in JavaScript, ${(B.chip / 1048576).toFixed(1)} MB on the chip`);
      const folk = city.people, each = city.cities ? city.cities.map(c => c.people) : [folk], tot = f => each.reduce((m, q) => m + (q ? f(q) || 0 : 0), 0);   // (after the chunks: the tour's checks read what comes before; a whole city's people: each district's own)
      if (folk?.crowd) parts.push(`the street's people: ${num(folk.list.length)} about, ${tot(q => q.fulls?.size)} full people, ${tot(q => q.brollies?.n)} umbrellas up, ${tot(q => q.hawks?.length)} hawkers${folk.gathering ? `, ${folk.gathering.list.filter(p => p.act && p.watching).length} of ${folk.gathering.list.length} come to watch` : ''}`);
      // (thinned by the budget governor: what is left out, scripts/detail-test/probe.html ?thin)
      if (city.sheds?.some(h => h.at) || weather?.shedding?.at) parts.push(`thinned: ${city.cars.list.length} cars and ${city.people.list.length} people left, lamps lit within ${city.lampReach} m, rain at ${Math.round((weather?.thinK ?? 1) * 100)}%`);
      if (heap) parts.push(`heap ${(heap / 1048576).toFixed(0)} MB`);
      return parts.join(' · ');
    },
    dispose() { drop(); crateGeo.dispose(); sky.dispose(); car.removeFromParent(); for (const c of chasers) c.removeFromParent(); clear(v); },   // (the cars' shapes are the kit's own: not freed here)
  };
}

/* ---------- stick: starts, stops and turns, blended against motion matching ---------- */
function stick({ gs, size }) {
  const T = gs.THREE, { human } = gs.models, { MotionMatch, motionLibrary } = gs.poses, { v, sun } = view(gs, 300, .0015);
  // a ground of metre squares, two greys, so a foot that slides shows
  { const P = [], C = [], c = new T.Color(), R = 70;
    for (let i = -R; i < R; i++) for (let j = -R; j < R; j++) { c.set((i + j) & 1 ? '#8f897c' : '#7a7468'); P.push(i, 0, j, i, 0, j + 1, i + 1, 0, j, i + 1, 0, j, i, 0, j + 1, i + 1, 0, j + 1); for (let k = 0; k < 6; k++) C.push(c.r, c.g, c.b); }
    const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(P, 3)); g.setAttribute('color', new T.Float32BufferAttribute(C, 3)); g.computeVertexNormals();
    const ground = new T.Mesh(g, new T.MeshStandardMaterial({ color: '#ffffff', roughness: .95, vertexColors: true })); ground.receiveShadow = true; v.scene.add(ground); }
  // one stick for everyone: stand, jog off, run, turn hard right, slow to a walk, turn back, stop, and again
  const STICK = t => { t %= 12; return t < .5 ? [0, 0] : t < 2.5 ? [0, 3.2] : t < 4.5 ? [0, 5.4] : t < 6.5 ? [5.4, 0] : t < 8 ? [1.4, 0] : t < 9.5 ? [-1, -1] : [0, 0]; };
  const BW = { idle: 0, walk: 1.4, jog: 3.2, run: 5.4 }, SPECS = [{ seed: 31, body: '#4a5a6a', strands: false }, { seed: 32, body: '#8a3a3a', legs: '#30364a', strands: false }];
  let ready = false, mode = '', who = [], lib = null;
  const spring = gs.poses.motionSpring;
  const enter = key => async draw => {
    let build = null;
    if (!ready) {
      const t0 = performance.now(); let done = false, err = null;
      human.ready(SPECS).then(() => { done = true; }, e => { err = e; done = true; });
      await until(draw, () => done); if (err) throw err; if (!done) throw new Error('the people were not sculpted in time');
      lib = motionLibrary({ make: () => human(SPECS[0]), key: 'stick' }); ready = true; build = performance.now() - t0;
    }
    for (const w of who) { w.mm?.stop(); w.f.removeFromParent(); }
    // today: the walks blended by the speed, steps really taken; matched: motion matching over them. side: one of each, 3 m apart
    // (one alone is filmed from the same place each time: two films side by side show the two)
    const kinds = key === 'side' ? ['today', 'matched'] : [key];
    who = kinds.map((k, i) => { const f = human(SPECS[i]); v.scene.add(f); return { f, k, dx: kinds.length > 1 ? (i - .5) * 3 : 0, mm: k === 'matched' ? new MotionMatch(f.rig, { library: lib }) : null, s: { x: 0, z: 0, vx: 0, vz: 0, ax: 0, az: 0 }, h: { yaw: 0, w: 0 } }; });
    mode = key; sum.n = sum.ms = sum.search = 0; sum.t = 0; sum.cy = null;
    for (let i = 0; i < 4; i++) await draw();
    return build != null ? { build, note: `two people sculpted, a library of ${lib.frames} frames made in ${lib.ms.toFixed(0)} ms` } : null;
  };
  const sum = { n: 0, ms: 0, search: 0, t: 0, cy: null }, mid = new T.Vector3();
  return {
    v, holds: 'two people on one stick: off at a jog, a run, a hard turn, a walk, a turn back and a stop',
    modes: [
      { key: 'today', name: 'blended by speed, steps taken', enter: enter('today') },
      { key: 'matched', name: 'motion matching', enter: enter('matched') },
      { key: 'side', name: 'one of each, side by side', enter: enter('side') },
    ],
    path(t, cam) {
      const dt = t > sum.t ? Math.min(.05, t - sum.t) : 0; sum.t = t;
      if (dt > 0) {
        const t0 = performance.now(), [gx, gz] = STICK(t);
        for (const w of who) {
          let st;
          if (w.mm) { const s0 = w.mm.ms; st = w.mm.step(dt, { x: gx, z: gz }); sum.search += w.mm.ms - s0; }
          else { spring.velocity(w.s, gx, gz, .22, dt); if (gx || gz) spring.heading(w.h, Math.atan2(gx, gz), .14, dt); else w.h.w *= Math.exp(-dt * 8); st = { x: w.s.x, z: w.s.z, yaw: w.h.yaw, speed: Math.hypot(w.s.vx, w.s.vz) }; }
          w.f.position.set(st.x + w.dx, 0, st.z); w.f.rotation.y = st.yaw; w.f.updateMatrixWorld(true);
          if (w.mm) w.f.rig.update(dt, { speed: st.speed }); else { w.f.rig.blend(BW, st.speed); w.f.rig.update(dt, { speed: st.speed, turn: w.h.w }); }
          w.f.see?.(cam, 800);
        }
        sum.ms += performance.now() - t0; sum.n++;
      }
      // the camera keeps ahead of them and to their left, turning slowly as they turn, a little over head height
      mid.set(0, 0, 0); for (const w of who) mid.add(w.f.position); if (who.length) mid.multiplyScalar(1 / who.length);
      const yaw = who[0] ? who[0].f.rotation.y : 0; sum.cy = sum.cy == null || !(dt > 0) && t === 0 ? yaw : sum.cy + Math.atan2(Math.sin(yaw - sum.cy), Math.cos(yaw - sum.cy)) * Math.min(1, dt * 1.5);
      const ox = 3.4 * Math.cos(sum.cy) + 3.4 * Math.sin(sum.cy), oz = -3.4 * Math.sin(sum.cy) + 3.4 * Math.cos(sum.cy);   // (3.4 m to the left, 3.4 m ahead)
      cam.position.set(mid.x + ox, 1.7, mid.z + oz); cam.lookAt(mid.x, .85, mid.z); sun.follow(mid.x, 0, mid.z); cam.updateMatrixWorld();
    },
    tell() { return sum.n ? `${who.length > 1 ? 'two people' : 'one person'} moved and posed in ${(sum.ms / sum.n).toFixed(3)} ms a frame${mode === 'today' ? '' : `, of it searching ${(sum.search / sum.n).toFixed(3)} ms`}` : null; },
    dispose() { for (const w of who) { w.mm?.stop(); w.f.removeFromParent(); } who = []; clear(v); },
  };
}

/* ---------- grove: leaves as solid shapes ---------- */
function grove({ gs, HD, size }) {
  const T = gs.THREE, n = Math.max(3, Math.round(8 * Math.sqrt(size))), GAP = 6, span = n * GAP, { v, sun } = view(gs, 260, .004), was = HD.solidLeaves;
  sun.position.set(-.6, .8, .35).normalize().multiplyScalar(80);
  const ground = new T.Mesh(new T.PlaneGeometry(span + 80, span + 80).rotateX(-Math.PI / 2), gs.hd.pbr('#6f7a4a', { rough: .95 })); ground.receiveShadow = true; v.scene.add(ground);
  // a mixed wood: broadleaf trees, palms and the plants under them, and a cottage with ivy over its walls; two of each kind (two seeds), placed
  // the same each time, so the two sets are the same wood: once with the leaves as cut-out cards, once as solid shapes
  const KINDS = ['oak', 'ash', 'aspen', 'bush', 'palm', 'fan', 'fern', 'banana', 'taro', 'fern', 'bush', 'flowers'];
  const rnd = (i, k) => { const x = Math.sin(i * 127.1 + k * 311.7) * 43758.5453; return x - Math.floor(x); };
  const house = new T.Mesh(new T.BoxGeometry(6, 4.5, 5).translate(0, 2.25, 0), gs.models.material('brick', { repeat: [3, 2] })); house.castShadow = house.receiveShadow = true; v.scene.add(house); house.updateMatrixWorld();
  const sets = {}, tris = {};
  for (const key of ['cut', 'solid']) {
    HD.solidLeaves = key === 'solid';
    const g = new T.Group(); g.visible = false; v.scene.add(g); sets[key] = g;
    for (let i = 0; i < n * n; i++) {
      const x = (i % n + .5) * GAP - span / 2 + (rnd(i, 1) - .5) * GAP * .6, z = (Math.floor(i / n) + .5) * GAP - span / 2 + (rnd(i, 2) - .5) * GAP * .6;
      if (Math.abs(x) < 6 && Math.abs(z) < 6) continue;   // (the cottage's clearing)
      const p = gs.models.tree(KINDS[i % KINDS.length], { seed: i % 2 }); p.position.set(x, 0, z); p.rotation.y = rnd(i, 3) * 6.28; g.add(p);
    }
    g.add(gs.models.ivy(house, { seed: 1, length: 6, roots: 12 }));
    let t = 0, leaf = 0; g.traverse(o => { if (!o.isMesh) return; const k = trisOf(o.geometry) * (o.isInstancedMesh ? o.count : 1); t += k; if (/leaves|flowers|moss/.test(o.name)) leaf += k; });
    tris[key] = { all: t, leaf };
  }
  HD.solidLeaves = was;
  let shown = null;
  const show = key => async draw => { shown = key; for (const k in sets) sets[k].visible = k === key; v.shadowsDirty?.(); for (let i = 0; i < 4; i++) await draw(); return null; };
  const ahead = new T.Vector3();
  return {
    v, holds: `${n * n} trees and plants of ${KINDS.length - 2} kinds and ivy over a cottage: leaves of ${num(tris.cut.leaf)} triangles as cards, ${num(tris.solid.leaf)} as solid shapes`,
    modes: [
      { key: 'cut', name: 'leaves as cut-out cards', enter: show('cut') },
      { key: 'solid', name: 'leaves as solid shapes', enter: show('solid') },
    ],
    // a walk round the wood at 1.5 metres a second, under the trees, looking a little ahead and up into the leaves
    path(t, cam) {
      const R = span * .32, a = t * 1.5 / R;
      cam.position.set(Math.cos(a) * R, 1.7, Math.sin(a) * R); ahead.set(Math.cos(a + .6) * R * .7, 2.2 + 1.2 * Math.sin(t * .4), Math.sin(a + .6) * R * .7);
      cam.lookAt(ahead); cam.updateMatrixWorld(); sun.follow(cam.position.x, 0, cam.position.z);
    },
    tell() { return shown ? `${num(tris[shown].all)} triangles in the wood, ${num(tris[shown].leaf)} of them leaves` : null; },
    dispose() { HD.solidLeaves = was; clear(v); },
  };
}

export const SCENES = [
  ['valley', 'Valley', 'cluster detail', valley],
  ['forest', 'Forest', 'detail for copies', forest],
  ['village', 'Village', 'real surface detail', village],
  ['town', 'Town', 'hiding what is behind other things, and shadows in tiles', town],
  ['square', 'Square', 'crowds', square],
  ['field', 'Field', 'ground that takes marks', field],
  ['yard', 'Yard', 'smoke and fire that flow', yard],
  ['cliff', 'Cliff', 'land with cliffs, caves and overhangs', cliff],
  ['lane', 'Lane', 'real bumps on the ground near the camera', lane],
  ['hall', 'Hall', 'ray traced reflections', hall],
  ['parade', 'Parade', 'smaller meshes', parade],
  ['lineup', 'Line-up', 'people that move: steps, weight, a live face and hands', lineup],
  ['faces', 'Faces', 'people close up: the clean look against the real one', faces],
  ['hair', 'Hair', 'grown hair close up: its strands drawn in full, half, a quarter and none', hair],
  ['street', 'Street', 'a city that holds up close: rooms behind the windows, real and parked cars, sculpted people, the street dressed', street],
  ['night', 'Night', 'lamps with shadows, shaped headlights, neon', night],
  ['cars', 'Cars', 'cars up close: seats behind the glass, paint, dirt and rain, dents and broken glass', cars],
  ['ground', 'Ground', 'ground and walls with no repeats: the ground painted round the camera, posters and stains on the walls', ground],
  ['shade', 'Shade', 'finer sun shadows: short ones close up, far ones, a crowd\'s', shade],
  ['skyline', 'Skyline', 'the city to the horizon: stand-ins past the streets, far lights, hills', skyline],
  ['coast', 'Coast', 'the open sea and rain that runs', coast],
  ['embers', 'Embers', 'light from fire, sparks and explosions, lamp-lit smoke, smoke\'s shadow', embers],
  ['stick', 'Stick', 'starts, stops and turns: the walk blended by speed against motion matching', stick],
  ['opencity', 'Open city', 'everything an open-city game asks for at once: the city to the horizon, traffic, people, night, rain, a chase in physics', opencity],
  ['grove', 'Grove', 'leaves as solid shapes against cut-out cards (a phone chip\'s early depth test kept on)', grove],
];

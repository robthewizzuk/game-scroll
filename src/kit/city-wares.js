// gs.city wares: what each district sells, made by gs.models.generate and set out on its market stalls and on stands in
// front of its shops, and its shops' names made to go with them (Rob's plan, step 17: a city the generator fills, so no two
// districts' streets look or read the same).
//
//   new City(view, { wares: true })     (gs.city Metro hands it to each district it makes)
//   city.wares.plan                     what the district sells: { trades: [{ key, words }], names: [16 shop names], shops }
//   city.wares.done / .info             all made and set out; { made, copies, kinds, steps, most } (most: the longest step, ms)
//
// A district picks six trades by its style and seed (a harbour sells fish, street food and lanterns; downtown phones, books
// and shoes...), three things for each trade, and sixteen shop names (a made-up family name and the trade's own word), which
// its shop signs are cut from (city-dress.js signAtlas). Each thing is made in the background (generate.make: the mesh and
// the textures in workers, the rest a few milliseconds a frame), then baked into one mesh in the city's plain material
// (colours on its points: on WebGPU the merged draw of props-merge.js draws them with the street's other things), with simpler
// copies further off and none past 60 m. Copies go on each market stall's trays and on a stand in front of each shop whose
// trade sets one out. One piece of work a frame, never more than WARES.share ms of the frame: nothing is made all at once.
import { BufferAttribute, BufferGeometry, Color, SRGBColorSpace } from 'three';
import { rng } from './math.js';
import { bakeArrays } from './city-wares-bake.js';
import { run as runJob, canRun } from './jobs.js';

/** Tuning: share (ms of a frame the wares may use), near (triangles a thing keeps close up), the distances of its simpler copies. */
export const WARES = { share: 3, near: 600, levels: [[10, 120], [24, 30]], gone: 60 };

/**
 * The trades: the things each sells (each a name gs.models.generate makes by name: models-wares kit test), its words for a
 * shop's sign, and whether its shops set a stand out on the pavement (stand) or keep their goods inside.
 */
export const TRADES = {
  fruit: { words: ['apple', 'orange', 'banana', 'pineapple', 'watermelon', 'lemon', 'mango', 'peach', 'pear', 'kiwi'], sign: ['Fruit', 'Greengrocer', 'Fresh Fruit'], stand: true },
  veg: { words: ['carrot', 'potato', 'tomato', 'corn', 'broccoli', 'onion', 'aubergine', 'pepper', 'lettuce', 'garlic'], sign: ['Grocer', 'Greens', 'Market'], stand: true },
  bakery: { words: ['bread', 'baguette', 'croissant', 'cake', 'donut', 'bagel', 'pie', 'cupcake', 'pretzel'], sign: ['Bakery', 'Bakehouse', 'Patisserie'], stand: false },
  sweets: { words: ['lollipop', 'candy', 'macaron', 'cookie', 'chocolate bar', 'candy cane'], sign: ['Sweets', 'Confectioner', 'Candy'], stand: true },
  kitchen: { words: ['teapot', 'bowl', 'mug', 'frying pan', 'saucepan', 'jug', 'kettle', 'vase', 'plate'], sign: ['Homewares', 'Kitchenware', 'Pots & Pans'], stand: true },
  flowers: { words: ['flower', 'rose', 'sunflower', 'tulip', 'potted plant', 'cactus'], sign: ['Flowers', 'Florist', 'Blooms'], stand: true },
  toys: { words: ['teddy bear', 'rubber duck', 'beach ball', 'kite', 'spinning top', 'robot toy', 'puzzle cube', 'yo-yo'], sign: ['Toys', 'Toy Shop', 'Games'], stand: true },
  lanterns: { words: ['paper lantern', 'candle', 'oil lamp', 'clock', 'picture frame', 'gift'], sign: ['Lanterns', 'Lamps', 'Gifts'], stand: true },
  music: { words: ['guitar', 'vinyl record', 'violin', 'banjo', 'trumpet'], sign: ['Records', 'Music', 'Guitars'], stand: false },
  hardware: { words: ['toolbox', 'paint can', 'watering can', 'broom', 'saw', 'screwdriver', 'flashlight'], sign: ['Hardware', 'Tools', 'Ironmonger'], stand: true },
  books: { words: ['stack of books', 'book', 'newspaper', 'globe'], sign: ['Books', 'Bookshop', 'News'], stand: true },
  clothes: { words: ['boot', 'shoe', 'cap', 'top hat', 'handbag', 'backpack', 'scarf'], sign: ['Shoes', 'Outfitters', 'Hats'], stand: false },
  food: { words: ['dumpling', 'noodles', 'rice ball', 'sushi', 'bowl of soup', 'hot dog', 'taco'], sign: ['Noodles', 'Dumplings', 'Diner', 'Kitchen'], stand: true },
  tech: { words: ['radio', 'television', 'headphones', 'camera', 'phone', 'laptop'], sign: ['Electronics', 'Radio', 'Phones'], stand: false },
  sea: { words: ['fish fillet', 'seashell', 'starfish', 'coral', 'pearl'], sign: ['Seafood', 'Fish', 'Fishmonger'], stand: true },
};
/** Each city style's trades and how likely each is (a style not listed: any trade). */
export const STYLE_TRADES = {
  downtown: { tech: 3, books: 2, clothes: 3, bakery: 2, flowers: 2, food: 2, music: 1, sweets: 1, kitchen: 1 },
  oldtown: { bakery: 3, books: 2, flowers: 2, music: 2, kitchen: 2, sweets: 2, lanterns: 1, hardware: 1, fruit: 1 },
  suburb: { hardware: 3, veg: 2, fruit: 2, bakery: 2, flowers: 2, toys: 2, kitchen: 1 },
  harbour: { sea: 3, food: 3, lanterns: 2, fruit: 2, kitchen: 1, toys: 1, hardware: 1 },
  hillside: { food: 3, fruit: 3, lanterns: 3, veg: 2, kitchen: 2, toys: 2, sea: 2, tech: 1, sweets: 1 },
};
// made-up family names, from two halves (no real business: the halves are not names on their own)
const FRONT = ['Bel', 'Cor', 'Dun', 'Fal', 'Gar', 'Hal', 'Ivo', 'Jas', 'Kel', 'Lor', 'Mar', 'Nor', 'Ost', 'Pell', 'Quin', 'Ros', 'Sel', 'Tam', 'Ul', 'Ven', 'Wil', 'Yar', 'Zen', 'Bram', 'Crist', 'Eld', 'Fen', 'Hask', 'Lun', 'Tor'];
const BACK = ['ani', 'ber', 'by', 'den', 'ett', 'ford', 'ia', 'ingo', 'ley', 'low', 'mont', 'ner', 'oro', 'rick', 'son', 'ton', 'vale', 'wick', 'ash', 'eth'];
const SHOPS = 16;   // (the signs' picture has room for sixteen shop names: city-dress.js shopUV)

/**
 * What a district sells, as plain data from its seed and style: six trades, three things each, and its sixteen shops (a
 * name and a trade each; the sign picture cell k is shop k). The same seed and style give the same, a different seed others.
 */
export function districtWares(seed = 1, style = 'downtown') {
  const R = rng((seed | 0) * 7919 + 17 + [...String(style)].reduce((a, c) => a * 31 + c.charCodeAt(0), 7) % 9973);
  const w = STYLE_TRADES[style] || Object.fromEntries(Object.keys(TRADES).map(k => [k, 1])), pool = Object.entries(w), trades = [];
  while (trades.length < Math.min(6, pool.length)) {   // (by weight, each once)
    const left = pool.filter(([k]) => !trades.some(t => t.key === k)), sum = left.reduce((a, [, n]) => a + n, 0);
    let x = R() * sum, key = left[left.length - 1][0]; for (const [k, n] of left) { if ((x -= n) < 0) { key = k; break; } }
    trades.push({ key, words: R.shuffle(TRADES[key].words).slice(0, 3), stand: TRADES[key].stand });
  }
  const used = new Set(), names = [], shops = [];
  for (let i = 0; i < SHOPS; i++) {
    const t = trades[i % trades.length], word = R.pick(TRADES[t.key].sign);
    let fam, tries = 0; do { fam = R.pick(FRONT) + R.pick(BACK); } while (used.has(fam) && ++tries < 20); used.add(fam);
    const form = R(), name = form < .45 ? `${fam} ${word}` : form < .8 ? `${fam}'s ${word}` : `${fam} & ${R.pick(FRONT)}${R.pick(BACK)}`;
    names.push(name); shops.push({ name, trade: t.key });
  }
  return { seed, style, trades, names, shops };
}

// a texture's pixels as linear colours, read small (TEX x TEX: a material's picture is a pattern, its colours are what count):
// from its own pixels where they are in memory, else from a copy drawn on a canvas; null when it cannot be read
const TEX = 32, PIX = new WeakMap(), _c = new Color();
function texturePixels(t, small = null) {
  const im = t?.image; if (!im?.width) return null;
  if (PIX.has(t)) return PIX.get(t);
  let d = null, w = im.width, h = im.height, ch = 4, s = 1 / 255;
  if (small) { d = small; w = h = TEX; }
  else if (im.data) { d = im.data; ch = Math.round(d.length / (w * h)); s = d instanceof Float32Array ? 1 : d instanceof Uint16Array ? 1 / 65535 : 1 / 255; }
  else if (typeof document !== 'undefined') {
    try { const cv = document.createElement('canvas'); cv.width = cv.height = TEX; const g = cv.getContext('2d', { willReadFrequently: true }); g.drawImage(im, 0, 0, TEX, TEX); d = g.getImageData(0, 0, TEX, TEX).data; w = h = TEX; } catch (_) { d = null; }
  }
  let out = null;
  if (d && ch >= 3) {
    const sx = Math.max(1, Math.floor(w / TEX)), sy = Math.max(1, Math.floor(h / TEX)), nx = Math.ceil(w / sx), ny = Math.ceil(h / sy), srgb = t.colorSpace === SRGBColorSpace;
    out = { w: nx, h: ny, c: new Float32Array(nx * ny * 3), flipY: t.flipY !== false, rep: [t.repeat?.x ?? 1, t.repeat?.y ?? 1], off: [t.offset?.x ?? 0, t.offset?.y ?? 0] };
    for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) { const i = ((y * sy) * w + x * sx) * ch, o = (y * nx + x) * 3; _c.setRGB(d[i] * s, d[i + 1] * s, d[i + 2] * s, srgb ? SRGBColorSpace : undefined); out.c[o] = _c.r; out.c[o + 1] = _c.g; out.c[o + 2] = _c.b; }
  }
  PIX.set(t, out); return out;
}
// a thing's pictures read small before it is baked, a copy made by the browser away from the frame (createImageBitmap) and
// only its 32 x 32 pixels read here: reading a 256 x 256 canvas the chip draws took 12 ms of a frame
function readPictures(thing) {
  if (typeof createImageBitmap !== 'function' || typeof document === 'undefined') return Promise.resolve();
  const maps = new Set(); thing.traverse(o => { const m = o.isMesh && (Array.isArray(o.material) ? o.material[0] : o.material); if (m?.map?.image?.width && !m.map.image.data && !PIX.has(m.map)) maps.add(m.map); });
  return Promise.all([...maps].map(t => createImageBitmap(t.image, { resizeWidth: TEX, resizeHeight: TEX, resizeQuality: 'low' }).then(b => {
    const cv = (readPictures.cv ||= Object.assign(document.createElement('canvas'), { width: TEX, height: TEX })), g = (readPictures.g ||= cv.getContext('2d', { willReadFrequently: true }));
    g.clearRect(0, 0, TEX, TEX); g.drawImage(b, 0, 0); b.close?.(); texturePixels(t, g.getImageData(0, 0, TEX, TEX).data);
  }, () => {})));
}

/**
 * What bakeArrays (city-wares-bake.js) takes for a made thing: each of its meshes that shows, as plain arrays, where it
 * stands, its material's colour and glow and its picture read small. Halos, flames and see-through parts are left out.
 */
export function bakeParts(thing) {
  thing.updateMatrixWorld(true);
  const parts = [], c = new Color(), e = new Color();
  thing.traverse(o => {
    if (!o.isMesh || o.isSkinnedMesh || o.isInstancedMesh || !o.geometry?.attributes?.position) return;
    for (let p = o; p; p = p.parent) if (p.visible === false) return;
    const m = Array.isArray(o.material) ? o.material[0] : o.material;
    if (!m || (m.transparent && (m.opacity ?? 1) < .6) || m.blending > 1 || /halo|flame|fire|glow|spark/i.test(o.name)) return;
    const A = o.geometry.attributes, own = m.vertexColors && A.color ? A.color : null;
    c.copy(m.color || c.setRGB(1, 1, 1));
    if (m.emissive && (m.emissiveIntensity ?? 1) > 0) e.copy(m.emissive).multiplyScalar(Math.min(1, (m.emissiveIntensity ?? 1)) * .35); else e.setRGB(0, 0, 0);
    const idx = o.geometry.index ? o.geometry.index.array : null;
    parts.push({ pos: flat(A.position, 3), idx: idx ? (idx instanceof Uint32Array ? idx : Uint32Array.from(idx)) : null, nrm: A.normal ? flat(A.normal, 3) : null, uv: A.uv ? flat(A.uv, 2) : null, col: own ? flat(own, 3) : null,
      m: o.matrixWorld.elements.slice(), c: [c.r, c.g, c.b], e: [e.r, e.g, e.b], tex: A.uv ? texturePixels(m.map) : null });
  });
  return parts;
}
// an attribute's values as plain floats, k a point (its own array where it already is that)
const GET = ['getX', 'getY', 'getZ', 'getW'];
function flat(a, k) {
  if (!a.isInterleavedBufferAttribute && a.array instanceof Float32Array && a.itemSize === k && !a.normalized) return a.array;
  const o = new Float32Array(a.count * k), n = Math.min(k, a.itemSize); for (let i = 0; i < a.count; i++) for (let j = 0; j < n; j++) o[i * k + j] = a[GET[j]](i);
  return o;
}
// a level of bakeArrays' as a geometry
export function bakedGeometry(L) {
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(L.pos, 3)); g.setAttribute('normal', new BufferAttribute(L.nrm, 3)); g.setAttribute('color', new BufferAttribute(L.col, 3));
  g.setIndex(new BufferAttribute(L.pos.length / 3 > 65535 ? L.idx : Uint16Array.from(L.idx), 1));
  g.computeBoundingBox(); g.computeBoundingSphere(); return g;
}

/**
 * A made thing as one mesh of coloured points: each of its meshes where it stands, each point coloured by its material's
 * colour times its picture's colour there (read small) and its own point colour, a little of its glow added. Sits on y = 0,
 * centred on x and z. Halos, flames and see-through parts are left out. Returns null when nothing in it can be baked.
 * (On the main thread, all at once: the city's wares bake theirs in a worker.)
 */
export function bake(thing) {
  const r = bakeArrays({ parts: bakeParts(thing) });
  return r ? bakedGeometry(r.levels[0]) : null;
}

/**
 * Where a district's wares go, as plain data: on each market stall's four trays (a stall sells one of the district's trades
 * that set stalls out, its trays the trade's things in turn), and on a stand in front of each shop whose trade sets one out
 * (shops: city-dress.js shopLayout's, with the ground's height y). spots: [{ word, x, y, z, w, d, rot }], one a tray or stand
 * top (w along it, d across it); stands: [{ x, y, z, rot }].
 */
export function waresSpots(plan, wares, shops = [], seed = 1) {
  const R = rng((seed | 0) * 131 + 5), out = [], stands = [], open = wares.trades.filter(t => t.stand), sell = open.length ? open : wares.trades;
  let si = 0;
  for (const b of plan.buildings) for (const st of b.stalls || []) {
    const t = sell[(si++ + (R() * 2 | 0)) % sell.length], z0 = Math.min(st.z0, st.z1) + .3, z1 = Math.max(st.z0, st.z1) - .3;
    for (let g = 0; g < 4; g++) { const gx = st.x0 + .3 + g * .5; out.push({ word: t.words[(g + si) % t.words.length], x: gx + .19, y: st.y + WARE_TRAY, z: (z0 + z1) / 2, w: .38, d: z1 - z0, rot: 0 }); }
  }
  for (const s of shops) {
    const t = wares.trades.find(q => q.key === wares.shops[s.k]?.trade); if (!t?.stand || R() < .25) continue;
    const w = s.w, along = s.c, o = .62, x = w.ax + w.dx * along + w.nx * o, z = w.az + w.dz * along + w.nz * o, rot = Math.atan2(-w.dz, w.dx);   // (the stand's length along the wall)
    stands.push({ x, y: s.y, z, rot, n: [w.nx, w.nz], k: s.k });
    for (let r = 0; r < 2; r++) { const off = (r - .5) * .6, word = t.words[(r + s.k) % t.words.length]; out.push({ word, x: x + w.dx * off, y: s.y + STAND_H, z: z + w.dz * off, w: .56, d: .5, rot }); }
  }
  return { spots: out, stands };
}
export const WARE_TRAY = .97, STAND_H = .72;   // (a stall's tray top over its ground: a low crate on the table; a shop's stand's top)

// copies of a thing over a tray of w x d (rot: which way w runs): a grid of as many as fit, at most 3 x 6, each a little
// turned; a thing too big for the tray made smaller to fit it (a sunflower in a bucket, a guitar)
function layOut(spot, size, R) {
  const s = Math.min(1, spot.w * .9 / Math.max(.02, size.x), spot.d * .9 / Math.max(.02, size.z), .6 / Math.max(.02, size.y)), sx = size.x * s * 1.08 + .01, sz = size.z * s * 1.08 + .01;
  const nx = Math.max(1, Math.min(3, Math.floor(spot.w / sx))), nz = Math.max(1, Math.min(6, Math.floor(spot.d / sz))), out = [];
  const ca = Math.cos(spot.rot), sa = Math.sin(spot.rot);
  for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) {
    const a = (i - (nx - 1) / 2) * sx, b = (j - (nz - 1) / 2) * sz;   // (a along w, b across)
    out.push({ x: spot.x + a * ca + b * sa, y: spot.y, z: spot.z - a * sa + b * ca, rot: spot.rot + (R() - .5) * .8, scale: s * (.92 + R() * .16) });
  }
  return out;
}

/**
 * A district's wares, made a step at a time once a frame (City.update calls step()): the stands first, then each thing in
 * turn: asked of the generator, baked when it comes, its kind made, its copies set out.
 */
export class Wares {
  constructor(city, plan, spots, { generate = null, material } = {}) {
    this.city = city; this.plan = plan; this.spots = spots; this.gen = generate; this.material = material; this.done = false; this.failed = null;
    this.info = { made: 0, copies: 0, kinds: 0, steps: 0, most: 0, ms: 0, words: 0, parts: {} };
    this.R = rng((city.seed | 0) * 977 + 3);
    this.todo = null; this.it = null; this.kinds = [];
  }
  /** One piece of the work (a frame's). Returns true while there is more to do. */
  step() {
    if (this.done || this.failed) return false;
    const t0 = performance.now();
    try {
      if (!this.it) this.it = this.work();
      while (performance.now() - t0 < WARES.share) {
        const a = performance.now(), r = this.it.next(), d = performance.now() - a, P = this.info.parts, k = r.done ? 'end' : r.value === WAIT ? 'wait' : r.value || 'step';
        P[k] = Math.max(P[k] || 0, +d.toFixed(1));   // (the longest piece of each kind: the stands, a thing baked, its simpler copies...)
        if (r.done) { this.done = true; break; } if (r.value === WAIT) break;
      }
    } catch (e) { this.failed = e; console.warn('gs.city wares:', e?.message || e); }
    const ms = performance.now() - t0; this.info.steps++; this.info.ms += ms; this.info.most = Math.max(this.info.most, ms);
    return !this.done && !this.failed;
  }
  *work() {
    const C = this.city, props = C.props, pm = this.material;
    const { spots, stands } = this.spots;
    // the shops' stands: a low table of plain wood, a kind of its own
    if (stands.length) {
      props.kind('ware-stand', standGeo(), pm, { capacity: stands.length + 4, lod: [[40, standGeo(true)], [WARES.gone, NOTHING_GEO()]] });
      for (const s of stands) props.add('ware-stand', s.x, s.y, s.z, { rot: s.rot });
      props.mesh('ware-stand').computeBVH();
      yield 'stands';
    }
    // each thing: asked for, then baked and set out (one word at a time: its copies are all its spots')
    const words = [...new Set(spots.map(s => s.word))]; this.info.words = words.length;
    for (const word of words) {
      if (C.disposed) return;
      const G = this.gen || (yield* waitFor(import('./models/generate.js').then(m => (this.gen = m.generate))));
      const thing = yield* waitFor(G.make(word, { seed: 1 + (C.seed | 0) % 97 }));
      if (!thing || C.disposed) continue;
      yield 'made';
      yield* waitFor(readPictures(thing));
      // baked in a worker (all of it: the points coloured, welded and made simpler), else here
      const job = { parts: bakeParts(thing), near: WARES.near, levels: WARES.levels.map(l => l[1]) };
      yield 'parts';
      const r = canRun() ? yield* waitFor(runJob('wares', job).catch(() => bakeArrays(job))) : bakeArrays(job);
      thing.traverse?.(o => { if (o.isMesh) o.geometry?.dispose?.(); });   // (the thing itself is not shown: only its baked copies)
      if (!r || C.disposed) continue;
      yield 'baked';
      const geo = bakedGeometry(r.levels[0]), lod = WARES.levels.map(([d], i) => [d, bakedGeometry(r.levels[i + 1])]); lod.push([WARES.gone, NOTHING_GEO()]);
      yield 'levels';
      const size = { x: r.size[0], y: r.size[1], z: r.size[2] }, mine = spots.filter(s => s.word === word), at = [];
      for (const s of mine) at.push(...layOut(s, size, this.R));
      const name = 'ware:' + word;
      props.kind(name, geo, pm, { capacity: at.length + 4, lod, shadows: true });
      yield 'kind';
      for (let i = 0; i < at.length; i++) { const p = at[i]; props.add(name, p.x, p.y, p.z, { rot: p.rot, scale: p.scale }); if (i % 150 === 149) yield 'set out'; }
      yield 'set out';
      props.mesh(name).computeBVH();   // (the copies' boxes, for culling on the CPU: WebGL)
      this.kinds.push(name); this.info.made++; this.info.kinds++; this.info.copies += at.length;
      yield 'boxes';
    }
  }
}
export const WAIT = Symbol('wait');
// a promise waited on a frame at a time from inside work()
function* waitFor(p) {
  let v, err = null, settled = false; p.then(x => { v = x; settled = true; }, e => { err = e; settled = true; });
  while (!settled) yield WAIT;
  if (err) throw err; return v;
}
// a shop's stand: a table top on two trestles (plain wood), its far copy a box
function standGeo(far = false) {
  const q = [], col = [.36, .26, .17], leg = [.22, .22, .24];
  const box = (x0, y0, z0, x1, y1, z1, c) => q.push({ x0, y0, z0, x1, y1, z1, c });
  if (far) box(-.6, 0, -.27, .6, STAND_H, .27, col);
  else { box(-.62, STAND_H - .05, -.28, .62, STAND_H, .28, col); for (const x of [-.5, .5]) box(x - .04, 0, -.24, x + .04, STAND_H - .05, .24, leg); }
  const pos = [], nrm = [], cl = [];
  for (const b of q) {
    const F = [[[b.x0, b.y1, b.z0], [b.x0, b.y1, b.z1], [b.x1, b.y1, b.z1], [b.x1, b.y1, b.z0], [0, 1, 0]], [[b.x0, b.y0, b.z1], [b.x1, b.y0, b.z1], [b.x1, b.y1, b.z1], [b.x0, b.y1, b.z1], [0, 0, 1]],
      [[b.x1, b.y0, b.z0], [b.x0, b.y0, b.z0], [b.x0, b.y1, b.z0], [b.x1, b.y1, b.z0], [0, 0, -1]], [[b.x1, b.y0, b.z1], [b.x1, b.y0, b.z0], [b.x1, b.y1, b.z0], [b.x1, b.y1, b.z1], [1, 0, 0]],
      [[b.x0, b.y0, b.z0], [b.x0, b.y0, b.z1], [b.x0, b.y1, b.z1], [b.x0, b.y1, b.z0], [-1, 0, 0]]];
    for (const [a, b2, c2, d, n] of F) for (const p of [a, b2, c2, a, c2, d]) { pos.push(...p); nrm.push(...n); cl.push(...b.c); }
  }
  const g = new BufferGeometry(); g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3)); g.setAttribute('normal', new BufferAttribute(new Float32Array(nrm), 3)); g.setAttribute('color', new BufferAttribute(new Float32Array(cl), 3));
  g.computeBoundingSphere(); return g;
}
// nothing to draw (the last level: gone past WARES.gone)
function NOTHING_GEO() { const g = new BufferGeometry(); g.setAttribute('position', new BufferAttribute(new Float32Array(9), 3)); g.setAttribute('normal', new BufferAttribute(new Float32Array([0, 1, 0, 0, 1, 0, 0, 1, 0]), 3)); g.setAttribute('color', new BufferAttribute(new Float32Array(9), 3)); return g; }

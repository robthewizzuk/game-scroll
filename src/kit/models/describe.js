// What the 3D generator really made, in accurate, vivid words (gs.models.describe): for a character who talks about what
// it just made, a narrator, a caption, or a screen reader. Pure: it only reads the thing's meshes and spec.
//
//   const thing = gs.models.generate('a red dragon'), d = gs.models.describe(thing, 'a red dragon', { read: gs.models.generate.understood('a red dragon') });
//   d.short   // 'a red dragon'
//   d.text    // 'a red dragon. Colours & materials: mostly red scales; gold on top. Visible parts: wings, tail... Shape: ...'
//
// It says:
//   - What it actually is (preferring spec.thing over generic spec.kind, plus counts, lists, places, crests, styles)
//   - Its real colours, materials, and surface finishes (combining generatedSpec with actual Three.js mesh materials,
//     weighted by mesh size so tiny details don't drown out the main body)
//   - Its visible parts (from both object names and userData.part)
//   - Its actual 3D proportions (tall, wide, flat, compact) and size in cm
//   - Only genuinely missing / unknown words from the request (avoiding false alarms)

// The names, each at its typical colour. Matched in OKLab (a colour space where equal steps look equal to people), so a
// dull or dim colour is not pulled to whichever name sits nearest in raw RGB (that sent most blue-greys and many
// greyed-out colours to "steel blue").
const COLOURS = [
  ['black', '#141414'], ['charcoal', '#36383c'], ['dark grey', '#5a5d62'], ['grey', '#8a8d91'], ['light grey', '#b4b7ba'], ['silver', '#cdd1d6'],
  ['white', '#ebebe7'], ['ivory', '#f2ead8'], ['cream', '#ecdcb8'], ['beige', '#d4be98'],
  ['maroon', '#6e1620'], ['brick red', '#9c4a32'], ['dark red', '#8c1a1c'], ['red', '#cc242b'], ['crimson', '#dc143c'], ['coral', '#f06e5a'],
  ['pink', '#ec82b2'], ['light pink', '#f6bcd2'], ['hot pink', '#ff3b96'], ['rose', '#d85c7f'],
  ['orange', '#e87424'], ['amber', '#e89d24'], ['peach', '#f4b68c'],
  ['yellow', '#f2d238'], ['gold', '#d6a634'], ['bronze', '#a8703c'], ['copper', '#c86d44'],
  ['dark brown', '#4a301e'], ['brown', '#7a5030'], ['light brown', '#a0703f'], ['tan', '#b48c60'], ['honey', '#d6a462'], ['taupe', '#857565'], ['mustard', '#c8a032'],
  ['olive', '#6e7a34'], ['khaki', '#a8a070'], ['dark green', '#1e5a2a'], ['green', '#3a9a48'], ['emerald', '#249c68'], ['lime', '#98d23c'], ['mint', '#8ee2be'], ['sage', '#94a88a'], ['grey-green', '#5e6e58'],
  ['teal', '#249694'], ['turquoise', '#38c4c0'], ['cyan', '#38d8f0'],
  ['light blue', '#9cc8ec'], ['sky blue', '#5aaae6'], ['steel blue', '#4682b4'], ['blue-grey', '#6a7d90'], ['denim blue', '#4e6084'], ['dusty blue', '#6c80aa'], ['cornflower blue', '#6a8ad0'], ['blue', '#2860b8'], ['dark blue', '#1e4488'], ['navy', '#1a2c64'],
  ['indigo', '#4238a8'], ['periwinkle', '#8c96e0'], ['purple', '#7a3ab8'], ['violet', '#9452d6'], ['lilac', '#bc9ee2'], ['magenta', '#d438a8'], ['plum', '#6a3a5a'],
];
const rgb = h => { const n = parseInt(String(h).replace('#', '').slice(0, 6), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
const lin = v => (v /= 255) <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4;
/** sRGB 0..255 to OKLab [L, a, b]. */
export function oklab([r, g, b]) {
  r = lin(r); g = lin(g); b = lin(b);
  const l = Math.cbrt(.4122214708 * r + .5363325363 * g + .0514459929 * b);
  const m = Math.cbrt(.2119034982 * r + .6806995451 * g + .1073969566 * b);
  const s = Math.cbrt(.0883024619 * r + .2817188376 * g + .6299787005 * b);
  return [.2104542553 * l + .793617785 * m - .0040720468 * s, 1.9779984951 * l - 2.428592205 * m + .4505937099 * s, .0259040371 * l + .7827717662 * m - .808675766 * s];
}
const COL = COLOURS.map(([name, hex]) => [name, oklab(rgb(hex))]);
const METAL_NAME = /^(gold|silver|bronze|copper)$/;
const NEUTRAL = COL.filter(([n]) => /^(black|charcoal|dark grey|grey|light grey|silver|white)$/.test(n));
const NOT_METAL = COL.filter(([n]) => !METAL_NAME.test(n)), NEUTRAL_NOT_METAL = NEUTRAL.filter(([n]) => !METAL_NAME.test(n));
const METAL_OR_GREY = COL.filter(([n]) => METAL_NAME.test(n) || NEUTRAL.some(([m]) => m === n));

/**
 * The nearest plain colour name for a hex colour (or a Three.js Color, or { r, g, b } 0..1 in sRGB). metal: false leaves
 * out gold, silver, bronze and copper (a light wooden chair is brown, not "bronze"; a fabric bear is not "copper");
 * metal: true is bare metal, a metal's name or a grey unless it is strongly coloured; left out, any name.
 */
export function colourName(hex, { metal = null } = {}) {
  if (hex && typeof hex === 'object' && typeof hex.getHexString === 'function') hex = '#' + hex.getHexString();   // (a Three.js Color: back to sRGB)
  else if (hex && typeof hex === 'object' && typeof hex.r === 'number') {
    const toHex = x => Math.max(0, Math.min(255, Math.round(x * 255))).toString(16).padStart(2, '0');
    hex = '#' + toHex(hex.r) + toHex(hex.g) + toHex(hex.b);
  }
  if (!hex || typeof hex !== 'string' || !/^#?[0-9a-f]{6}/i.test(hex)) return null;
  const [L, A, B] = oklab(rgb(hex)), C = Math.hypot(A, B);
  // hardly any colour in it: a grey of its lightness (a white wall in cool light is not "blue")
  // (bare metal that is not strongly coloured is a metal or a grey: brass is gold, not mustard)
  const pool = C < .025 ? (metal === false ? NEUTRAL_NOT_METAL : NEUTRAL) : metal === false ? NOT_METAL : metal && C < .12 ? METAL_OR_GREY : COL;
  let best = null, bd = Infinity;
  for (const [name, [l, a, b]] of pool) {
    // lightness counts for less than hue and how colourful it is: a deep blue is a blue, not an indigo of its darkness
    const c = Math.hypot(a, b), dH2 = Math.max(0, (A - a) ** 2 + (B - b) ** 2 - (C - c) ** 2);
    const d = (.6 * (L - l)) ** 2 + (C - c) ** 2 + dH2;
    if (d < bd) { bd = d; best = name; }
  }
  return best;
}

const MATERIAL = {
  brushed: 'brushed metal', metal: 'metal', chrome: 'chrome', plastic: 'plastic', paint: 'painted',
  wood: 'wood', planks: 'wooden planks', fabric: 'fabric', cloth: 'cloth', felt: 'felt',
  stone: 'stone', brick: 'brick', glass: 'glass', crystal: 'crystal', ice: 'ice',
  fur: 'fur', scales: 'scales', leather: 'leather', rubber: 'rubber', ceramic: 'ceramic',
  gold: 'gold', silver: 'silver', copper: 'copper', bronze: 'bronze', candy: 'candy',
  paper: 'paper', cardboard: 'cardboard', clay: 'clay', porcelain: 'porcelain',
  // the maker's own recipe names, in plain words ('' : just its colour; a pizza's cheese is no "peel")
  peel: '', seeded: '', crust: '', skin: '', stripes: 'striped', polymer: 'plastic', hull: 'painted metal', gunmetal: 'metal',
  galvanised: 'metal', corrugated: 'corrugated metal', diamond: 'metal plate', rust: 'rusty metal', epoxy: 'painted',
  carbon: 'carbon fibre', runes: 'carved stone', emblem: 'emblem', pattern: 'patterned',
};

// the recipes (gs.models.material) that are bare metal: the only ones whose colour may be called gold, silver, bronze or copper
const METAL_RECIPES = new Set(['metal', 'brushed', 'gunmetal', 'galvanised', 'corrugated', 'diamond', 'rust', 'chrome', 'gold', 'silver', 'copper', 'bronze']);
const GLASSY_RECIPES = new Set(['glass', 'crystal', 'ice']);

/** One of a spec's materials (['plastic', { colour }]) as { colour, stuff, text }: "red plastic", "glowing light blue crystal". */
const look = x => {
  const [name, o = {}] = Array.isArray(x) ? x : typeof x === 'string' ? [x] : x && typeof x === 'object' ? [x.name ?? x.recipe ?? '', x] : [''];
  const key = String(name || '').toLowerCase();
  const c = colourName(o.colour || o.color, { metal: METAL_RECIPES.has(key) });
  const m = MATERIAL[key] ?? (typeof name === 'string' && name.length < 24 ? name : '');
  const text = [o.glow ? 'glowing' : '', c, m && m !== c ? m : ''].filter(Boolean).join(' ');
  return text ? { colour: c, stuff: m, text } : null;
};

// Broad part recognition from both mesh/group names and userData.part
const PARTS = [
  [/^head$/i, 'a head'], [/^jaw$|^mouth$/i, 'a mouth'], [/^beak$/i, 'a beak'], [/^eye[LR\d]?$/i, 'eyes'],
  [/^[lL]eg([A-Z\d]|$)/, n => `${n} legs`], [/^wing[LR\d]?$/i, n => n > 1 ? `${n} wings` : 'wings'],
  [/^fin[LR\d]?$/i, 'fins'], [/^tail/i, 'a tail'], [/^horn/i, 'horns'], [/^ear[LR\d]?$/i, 'ears'], [/^fur\d*$/i, 'fur'],
  [/^door[LR\d]?$/i, n => n > 1 ? `${n} doors` : 'a door'], [/^window/i, 'windows'], [/^roof$/i, 'a roof'], [/^chimney$/i, 'a chimney'],
  [/^lamp[LR]?$|^headlight/i, 'headlamps'], [/^bumper/i, 'bumpers'], [/^steering$/i, 'a steering wheel'],
  [/^(driver|passenger|seat)/i, 'seats'], [/^exhaust$/i, 'an exhaust pipe'], [/^wheel/i, n => n > 1 ? `${n} wheels` : 'wheels'],
  [/^sail/i, 'sails'], [/^mast/i, 'a mast'], [/^rotor|^blade|^propeller/i, 'spinning blades'],
  [/^spout$/i, 'a spout'], [/^handle/i, 'a handle'], [/^lid$|^hatch$/i, 'an opening lid'],
  [/^cannon/i, 'cannons'], [/^turret/i, 'a turret'], [/^petal/i, 'petals'], [/^leaf|^leaves/i, 'leaves'],
  [/^trunk$/i, 'a trunk'], [/^glow$/i, 'a glowing core'], [/^flame|^fire/i, 'flames'],
];

function partsOf(thing) {
  const seen = new Map();
  thing?.traverse?.(o => {
    const names = [o.name, o.userData?.part].filter(Boolean);
    for (const nm of names) {
      for (const [re, say] of PARTS) {
        if (re.test(nm)) { seen.set(say, (seen.get(say) || 0) + 1); break; }
      }
    }
  });
  return [...seen].map(([say, n]) => typeof say === 'function' ? say(n) : say).filter((v, i, a) => a.indexOf(v) === i).slice(0, 8);
}

// The average colour of a material's colour picture (sRGB hex), or null: what is painted is what shows. A recipe's
// pictures can be paler, darker or bluer than its base colour (a fabric's weave, a wood's grain).
const painted = new WeakMap();
function pictureColour(tex) {
  const img = tex?.image;
  if (!img || typeof img.getContext !== 'function' || !img.width) return null;
  if (painted.has(img)) return painted.get(img);
  let out = null;
  try {
    const d = img.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, img.width, img.height).data;
    // the middle of its lightness: the dark cracks and grain and the bright flecks of a picture are not its colour
    const px = [];
    for (let i = 0; i < d.length; i += 4 * 7) if (d[i + 3] > 200) px.push([d[i], d[i + 1], d[i + 2], d[i] * .3 + d[i + 1] * .59 + d[i + 2] * .11]);
    px.sort((p, q) => p[3] - q[3]);
    let r = 0, g = 0, b = 0, n = 0;
    for (const [pr, pg, pb] of px.slice(Math.floor(px.length * .35), Math.ceil(px.length * .9))) { r += pr; g += pg; b += pb; n++; }
    // (all black or empty: not painted yet, a worker still has it; not kept, so a later look reads it)
    if (n > 16 && r + g + b > n * 6) out = '#' + [r, g, b].map(v => Math.round(v / n).toString(16).padStart(2, '0')).join('');
    if (out) painted.set(img, out);
  } catch { /* a picture we may not read */ }
  return out;
}

const linToSrgb = x => x <= .0031308 ? x * 12.92 : 1.055 * Math.pow(Math.max(0, x), 1 / 2.4) - .055;
const GLASS = '(glass)';      // see-through: hides what is behind it, but is no colour of its own (a bus is not black for its windows)
const VIEW_CELLS = 40;          // each of the six views around it is this many cells across
const MAX_TRIS = 24000;         // triangles looked at, at most (one in every few of a big model)

/**
 * The colours that show from outside, each with its share (0..1): the thing is looked at from its four sides and from
 * above (and a little from below), and each cell of each view takes the colour of the nearest surface in it. So the
 * paint of a car is its colour, not the seats, dashboard and underside hidden inside it, which are most of its triangles.
 * tris: [ax, ay, az, bx, by, bz, cx, cy, cz, colourName] in world space.
 */
function seenColours(tris, min, max) {
  const share = new Map(), high = new Map(), size = [max[0] - min[0], max[1] - min[1], max[2] - min[2]].map(v => Math.max(v, 1e-6));
  const N = VIEW_CELLS, depth = new Float32Array(N * N), name = new Array(N * N);
  // [looking along axis k, from its + side (1) or - side (-1), how much this view counts]
  const VIEWS = [[0, 1, 1], [0, -1, 1], [2, 1, 1], [2, -1, 1], [1, 1, .5], [1, -1, .2]];
  for (const [k, sgn, w] of VIEWS) {
    const u = k === 0 ? 2 : 0, v = k === 1 ? 2 : 1;
    depth.fill(-Infinity); name.fill(null);
    for (const t of tris) {
      const P = [[t[0], t[1], t[2]], [t[3], t[4], t[5]], [t[6], t[7], t[8]]];
      const U = P.map(p => (p[u] - min[u]) / size[u] * N), V = P.map(p => (p[v] - min[v]) / size[v] * N), D = P.map(p => sgn * p[k]);
      const put = (cx, cy, d) => {
        cx = Math.min(N - 1, Math.max(0, cx)); cy = Math.min(N - 1, Math.max(0, cy));
        const c = cy * N + cx;
        if (d > depth[c]) { depth[c] = d; name[c] = t[9]; }
      };
      // every cell whose middle is inside the triangle, and its middle cell (so a tiny one still counts)
      put(Math.floor((U[0] + U[1] + U[2]) / 3), Math.floor((V[0] + V[1] + V[2]) / 3), (D[0] + D[1] + D[2]) / 3);
      const den = (V[1] - V[2]) * (U[0] - U[2]) + (U[2] - U[1]) * (V[0] - V[2]);
      if (Math.abs(den) < 1e-9) continue;   // (seen edge on)
      const x0 = Math.max(0, Math.floor(Math.min(...U))), x1 = Math.min(N - 1, Math.ceil(Math.max(...U)));
      const y0 = Math.max(0, Math.floor(Math.min(...V))), y1 = Math.min(N - 1, Math.ceil(Math.max(...V)));
      for (let cy = y0; cy <= y1; cy++) for (let cx = x0; cx <= x1; cx++) {
        const px = cx + .5, py = cy + .5;
        const a0 = ((V[1] - V[2]) * (px - U[2]) + (U[2] - U[1]) * (py - V[2])) / den, a1 = ((V[2] - V[0]) * (px - U[2]) + (U[0] - U[2]) * (py - V[2])) / den, a2 = 1 - a0 - a1;
        if (a0 >= 0 && a1 >= 0 && a2 >= 0) put(cx, cy, D[0] * a0 + D[1] * a1 + D[2] * a2);
      }
    }
    // each cell counts its size in the world: a bus's long sides are more of how it looks than its ends
    const cell = size[u] * size[v] / (N * N);
    name.forEach((nm, c) => {
      if (!nm || nm === GLASS) return;
      share.set(nm, (share.get(nm) || 0) + w * cell);
      // how high up it is seen from the sides (0 its foot, 1 its top): "dark brown legs at the bottom"
      if (k !== 1) { const h = high.get(nm) || [0, 0]; h[0] += (Math.floor(c / N) + .5) / N * cell; h[1] += cell; high.set(nm, h); }
    });
  }
  const total = [...share.values()].reduce((x, y) => x + y, 0) || 1;
  return [...share].map(([c, x]) => { const h = high.get(c); return [c, x / total, h ? h[0] / h[1] : .5]; }).sort((a, b) => b[1] - a[1]);
}

/** Inspects actual Three.js meshes in `thing` for the colours that show (including instanceColor & vertexColors), finishes, and proportions. */
function inspectMeshes(thing, mainHex = null) {
  let glowing = false, glossy = false, metallic = false, transparent = false, hasBricks = false, meshCount = 0;
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  const parts = [];
  let mainKey = null;
  const keyOfHex = new Map();   // (a recipe's colour as the spec gives it → the name it gets from its painted picture)   // (the key of the spec's first material, its main one: a guitar's face, not its dark back)   // { m, e (world matrix elements), start, count, colour: (vertex index) => name }

  thing?.updateMatrixWorld?.(true);
  thing?.traverse?.(m => {
    if (!m.isMesh && !m.isInstancedMesh) return;
    // (a creature's far copy is the same body again, drawn when it is far off)
    if ([].concat(m.material).some(mt => /:far$/.test(mt?.name || ''))) return;
    for (let o = m; o && o !== thing; o = o.parent) if (o.visible === false) return;   // (hidden: another level of detail)
    const g = m.geometry, pos = g?.attributes?.position;
    if (!pos) return;
    meshCount++;
    if (/brick|stud|lego/i.test(m.name || '') || m.userData?.bricks) hasBricks = true;
    const mats = Array.isArray(m.material) ? m.material : m.material ? [m.material] : [];
    const total = g.index ? g.index.count : pos.count;
    const groups = Array.isArray(m.material) && g.groups?.length ? g.groups : [{ start: 0, count: total, materialIndex: 0 }];
    const vcol = g.attributes.color;
    // the world matrices it is drawn with: its own, or each copy's (an instanced mesh: up to 64 of its copies)
    const mw = m.matrixWorld.elements, worlds = [];
    const instances = m.isInstancedMesh ? Math.min(m.count ?? 0, 64) : 1;
    for (let i = 0; i < instances; i++) {
      if (!m.isInstancedMesh) { worlds.push([mw, null]); break; }
      const ie = m.instanceMatrix.array.subarray(i * 16, i * 16 + 16), e = new Array(16);
      for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) { let x = 0; for (let j = 0; j < 4; j++) x += mw[j * 4 + r] * ie[c * 4 + j]; e[c * 4 + r] = x; }
      worlds.push([e, i]);
    }
    for (const gr of groups) {
      const mat = mats[Array.isArray(m.material) ? gr.materialIndex : 0];
      if (!mat || mat.visible === false) continue;
      const rec = mat.userData?.recipe, rname = String(rec?.name || ''), eye = /eye/i.test(mat.name || ''), veil = /veil/.test(mat.name || '');
      // Only treat as glowing if emissive colour is actually non-black (Three.js defaults emissiveIntensity to 1 with black emissive!)
      const em = mat.emissive, emLum = em ? (em.r + em.g + em.b) : 0;
      if (emLum > .08 && (mat.emissiveIntensity ?? 1) * emLum > .18) glowing = true;
      // a recipe material (gs.models.material) is white, fully metal and fully rough, with its real colour, metal and
      // roughness painted in its pictures: read what it is from the recipe (a painted cake is not metal, nor white)
      const isMetal = rec ? METAL_RECIPES.has(rname) : mat.metalness > .55;
      if (isMetal) metallic = true;
      if (!eye && !isMetal && (rec ? (rec.look?.gloss ?? 0) > .55 || GLASSY_RECIPES.has(rname) : mat.roughness != null && mat.roughness < .28)) glossy = true;
      if (!eye && !veil && (rec ? GLASSY_RECIPES.has(rname) : mat.transparent && mat.opacity != null && mat.opacity < .85)) transparent = true;
      const named = new Map(), nameOf = (r, g2, b) => {   // (sRGB 0..1; a few hundred colours named once each)
        const key = (Math.round(r * 63) << 12) | (Math.round(g2 * 63) << 6) | Math.round(b * 63);
        if (!named.has(key)) named.set(key, colourName({ r, g: g2, b }, { metal: isMetal }));
        return named.get(key);
      };
      // what it is made of, in a word (a recipe's: 'fabric', 'wood'; a creature's coat: 'fur', 'scales', 'feathers')
      const coat = /coat:(\w+)/.exec(mat.name || '')?.[1] || '';
      const stuff = rec ? MATERIAL[rname] ?? rname : coat;
      const keyOf = c => c && c !== GLASS && stuff ? `${c}|${stuff}` : c;
      const base = rec ? pictureColour(mat.map) || rec.look?.colour || rec.look?.color : null;
      const clear = (!rec && (/glass|window|windscreen/i.test((mat.name || '') + ' ' + (m.name || '')) || (mat.transparent && (mat.opacity ?? 1) < .85) || (mat.transmission ?? 0) > .3));
      const plain = clear ? GLASS : base ? colourName(base, { metal: isMetal }) : mat.color ? colourName(mat.color, { metal: isMetal }) : null;
      const tint = !rec && mat.color ? [mat.color.r, mat.color.g, mat.color.b] : [1, 1, 1];   // (linear: the vertex colours are multiplied by it)
      const useV = !!(vcol && mat.vertexColors), useI = !!(m.isInstancedMesh && m.instanceColor);
      for (const [e, inst] of worlds) {
        const plainKey = keyOf(plain);
        if (mainHex && rec && String(rec.look?.colour || '').toLowerCase() === mainHex) mainKey ??= plainKey;
        if (rec && plainKey && plainKey !== GLASS && rec.look?.colour) keyOfHex.set(`${String(rec.look.colour).toLowerCase()}|${stuff}`, plainKey);
        let colour = () => plainKey;
        if (!clear && (useI || useV)) colour = vi => {
          let r = tint[0], g2 = tint[1], b = tint[2];
          if (useV) { r *= vcol.getX(vi); g2 *= vcol.getY(vi); b *= vcol.getZ(vi); }
          if (useI) { const ic = m.instanceColor; r *= ic.getX(inst); g2 *= ic.getY(inst); b *= ic.getZ(inst); }
          return keyOf(nameOf(linToSrgb(r), linToSrgb(g2), linToSrgb(b)));
        };
        parts.push({ g, e, start: gr.start, count: Math.min(gr.count, total - gr.start), colour });
      }
    }
  });

  // the triangles, in the world, a share of each part's (so a model of 200,000 triangles is still quick)
  let all = 0;
  for (const p of parts) all += Math.floor(p.count / 3);
  const step = Math.max(1, Math.ceil(all / MAX_TRIS)), tris = [];
  for (const { g, e, start, count, colour } of parts) {
    const pos = g.attributes.position, idx = g.index;
    for (let t = 0; t * 3 + 2 < count; t += step) {
      const k = start + t * 3, vi = [0, 1, 2].map(j => idx ? idx.getX(k + j) : k + j), tri = new Array(10);
      for (let j = 0; j < 3; j++) {
        const x = pos.getX(vi[j]), y = pos.getY(vi[j]), z = pos.getZ(vi[j]);
        const w = [e[0] * x + e[4] * y + e[8] * z + e[12], e[1] * x + e[5] * y + e[9] * z + e[13], e[2] * x + e[6] * y + e[10] * z + e[14]];
        for (let a = 0; a < 3; a++) { tri[j * 3 + a] = w[a]; if (w[a] < min[a]) min[a] = w[a]; if (w[a] > max[a]) max[a] = w[a]; }
      }
      tri[9] = colour(vi[0]);
      if (tri[9]) tris.push(tri);
    }
  }

  const seen = tris.length ? seenColours(tris, min, max) : [];
  // the colours that are a real part of how it looks (a twentieth of it or more), biggest first
  // (the same colour in two stuffs is one colour to the eye when naming it: shares are added for the lead)
  const top = seen.filter(([, x], i) => i === 0 || x >= .04).map(([key, share, height]) => { const [colour, stuff = ''] = key.split('|'); return { colour, stuff, share, height }; });
  // people name a thing by its colour, not by its black or grey parts: a red fire engine with black lockers is red
  const plainName = c => NEUTRAL.some(([n]) => n === c);
  const lead = top.findIndex(l => !plainName(l.colour) && l.share >= .2);
  if (lead > 0 && plainName(top[0].colour)) top.unshift(...top.splice(lead, 1));
  // the maker's main material leads when a fair part of it shows (a guitar is the colour of its face)
  const main = mainKey ? top.findIndex(l => `${l.colour}|${l.stuff}` === mainKey || l.colour === mainKey) : -1;
  if (main > 0 && top[main].share >= .15) top.unshift(...top.splice(main, 1));
  const topColours = top.slice(0, 4);
  let shape = '';
  if (Number.isFinite(min[0]) && max[0] > min[0]) {
    const dx = max[0] - min[0], dy = max[1] - min[1], dz = max[2] - min[2];
    const horiz = Math.max(dx, dz, 1e-4);
    if (dy > horiz * 1.45) shape = 'tall and upright';
    else if (dy < horiz * .45) shape = 'low and wide';
    else if (Math.max(dx, dz) > Math.min(dx, dz) * 1.6) shape = 'long';
    else shape = 'compact';
  }
  const finishes = [];
  if (glowing) finishes.push('glowing');
  if (transparent) finishes.push('translucent/glassy');
  if (metallic) finishes.push('metallic');
  else if (glossy) finishes.push('glossy');
  return { topColours, keyOfHex, seen, finishes, shape, hasBricks, meshCount };
}

// What it is made of and its colours, as { colour, stuff, text }, biggest first, from what was really built and shows
// from outside. Not from spec.suggested: a builder's thing (a car, a house, a creature) keeps there the network's guess
// at its materials, which is not what it is made of (for a plain car a dull "#6090b0" blue: everything came out as
// steel blue). A spec's own materials are used only when there are no meshes to look at.
const where = (l, i) => {
  const at = l.height < .3 ? ' at the bottom' : l.height > .72 ? ' on top' : '';
  if (i === 0) return (l.share > .55 ? 'mostly ' : '') + l.text + (l.share > .55 ? '' : at);
  return l.text + (l.share < .1 ? at ? at + ' (small parts)' : ' (small parts)' : at);
};
function looksOf(spec, meshInfo) {
  const seen = new Set(), dedupe = ls => ls.filter(l => !seen.has(l.text) && seen.add(l.text)).slice(0, 4);
  const fromMeshes = (meshInfo?.topColours || []).map(l => ({ ...l, text: [l.colour, l.stuff && l.stuff !== l.colour ? l.stuff : ''].filter(Boolean).join(' ') }));
  if (fromMeshes.length) {
    const ls = dedupe(fromMeshes.filter((l, i, all) => l.stuff || !all.some((o, j) => j !== i && o.colour === l.colour && o.stuff)));
    const out = ls.map((l, i) => ({ ...l, said: where(l, i) }));
    // the maker's own small touches that are too small to count from outside (a teddy's red bow, its black eyes)
    const m = spec.materials;
    for (const x of Array.isArray(m) ? m : m && typeof m === 'object' ? Object.values(m) : []) {
      const l = look(x);
      if (out.length >= 5 || !l?.colour) continue;
      // named as it shows (its painted picture), when the meshes have it
      const hex = String((Array.isArray(x) ? x[1] : x)?.colour || '').toLowerCase();
      const key = meshInfo.keyOfHex?.get(`${hex}|${l.stuff}`);
      const [colour, stuff = l.stuff] = key ? key.split('|') : [l.colour, l.stuff];
      const text = [colour, stuff && stuff !== colour ? stuff : ''].filter(Boolean).join(' ');
      if (!out.some(o => o.text === text || (o.colour === colour && !o.stuff))) out.push({ colour, stuff, text, said: `${text} (small details)` });
    }
    return out;
  }
  const m = spec.materials;
  let looks = (Array.isArray(m) ? m : m && typeof m === 'object' ? Object.values(m) : []).map(look).filter(Boolean);
  const said = spec.colour || spec.color ? colourName(spec.colour || spec.color) : null;
  if (!looks.length && said) looks = [{ colour: said, stuff: '', text: said }];
  return dedupe(looks).map(l => ({ ...l, said: l.text }));
}

const GENERIC_KINDS = new Set(['thing', 'prop', 'object', 'item', 'mesh', 'group', 'model', 'asset']);
const MATERIAL_KINDS = new Set(['brick', 'stone', 'wood', 'timber', 'metal', 'plastic', 'glass', 'punched', 'block', 'voxel']);
const NOUN_SKIP = new Set(['a', 'an', 'the', 'my', 'some', 'lego', 'toy', 'wooden', 'brick', 'stone', 'metal', 'gold', 'golden', 'silver', 'red', 'blue', 'green', 'yellow', 'brown', 'black', 'white', 'grey', 'gray', 'dark', 'light', 'big', 'small', 'tiny', 'little', 'huge', 'giant', 'glowing', 'shiny', 'cute', 'cool', 'old', 'new', 'of', 'with', 'in', 'on', 'made', 'from', 'out']);

const askedNoun = asked => {
  const ws = String(asked || '').toLowerCase().replace(/[^a-z ]+/g, ' ').trim().split(/\s+/).filter(w => w.length > 2 && !NOUN_SKIP.has(w));
  return ws.at(-1) || '';
};

// a vehicle's style and kind as people say it (the 3D maker's own labels): a fire truck is a fire engine, not "a truck"
const VEHICLE_LABEL = {
  'car:taxi': 'taxi', 'car:jeep': 'jeep', 'car:van': 'van', 'car:pickup': 'pickup truck', 'car:ambulance': 'ambulance', 'car:sports': 'sports car',
  'car:hatch': 'hatchback', 'car:estate': 'estate car', 'car:saloon': 'saloon car', 'truck:fire': 'fire engine', 'truck:flat': 'flatbed truck',
  'truck:tanker': 'tanker truck', 'bus:double': 'double-decker bus', 'bike:scooter': 'scooter', 'bike:dirt': 'dirt bike', 'bike:road': 'motorbike',
  'bike:sport': 'sports bike', 'boat:rowboat': 'rowing boat', 'boat:motor': 'motorboat', 'plane:biplane': 'biplane', 'plane:jet': 'jet',
  'plane:prop': 'propeller plane', 'helicopter:medic': 'air ambulance',
};
const kindOf = (spec, asked = '') => {
  const style = spec.domain === 'vehicle' && typeof spec.options?.style === 'string' ? spec.options.style : '';
  if (style && typeof spec.kind === 'string') return VEHICLE_LABEL[`${spec.kind}:${style}`] || `${style} ${spec.kind}`;
  const raw = [spec.thing, spec.name, spec.kind, spec.as, spec.look]
    .map(v => typeof v === 'string' ? v.replace(/^\w+:/, '').trim() : '')
    .filter(Boolean);
  const picked = raw.find(v => !GENERIC_KINDS.has(v.toLowerCase())) || raw[0] || '';
  if (!picked || MATERIAL_KINDS.has(picked.toLowerCase())) {
    const noun = askedNoun(asked);
    if (noun && noun !== picked.toLowerCase()) return picked && picked !== 'punched' ? `${picked} ${noun}` : noun;
  }
  return picked || 'thing';
};

const styleOf = (spec, meshInfo = null, asked = '') => {
  const s = spec.style || spec.drawn
    || (spec.brick || spec.lego || meshInfo?.hasBricks || /\blego\b/i.test(asked) ? 'lego' : '')
    || (spec.voxel || spec.pixel ? 'pixel/voxel' : '');
  return typeof s === 'string' && s && s !== 'normal' && s !== 'default' ? s : '';
};

/**
 * A short name for the thing ("a gold dragon") and an accurate description of it: { short, text }. words: what it was
 * made from; size: its box size (THREE.Vector3, metres) for its size in cm; read: generate.understood(words), to say what
 * the maker could not make; asked: what the player asked for, if not words.
 */
export function describe(thing, words, { size = null, read = null, asked = words } = {}) {
  const spec = thing?.userData?.generatedSpec || thing?.userData?.assetSpec || {};
  const m0 = Array.isArray(spec.materials) ? spec.materials[0] : spec.materials?.main;
  const meshInfo = inspectMeshes(thing, Array.isArray(m0) && typeof m0[1]?.colour === 'string' ? m0[1].colour.toLowerCase() : null);
  const kind = kindOf(spec, asked);
  const looks = looksOf(spec, meshInfo);
  const style = styleOf(spec, meshInfo, asked);
  const first = looks[0]?.colour || '';

  let short;
  if (spec.count?.n > 1) {
    const noun = kind.endsWith('s') ? kind : `${kind}s`;
    short = `${spec.count.n} ${[style, first, noun].filter(Boolean).join(' ')}`;
  } else if (Array.isArray(spec.list) && spec.list.length > 1) {
    short = spec.list.slice(0, 3).map(s => `a ${kindOf(s)}`).join(' and ');
  } else {
    short = `a ${[style, first, kind].filter(Boolean).join(' ')}`.replace(/^a ([aeiou])/i, 'an $1');
  }

  const w = spec.with;
  const underParts = [];
  if (w?.spec) underParts.push(`${w.how || 'with'} a ${[looksOf(w.spec, null)[0]?.colour, kindOf(w.spec)].filter(Boolean).join(' ')}`);
  if (w?.crest) underParts.push(`decorated with a ${typeof w.crest === 'string' ? w.crest : w.crest.name || 'crest'} emblem`);
  if (spec.place?.name) underParts.push(`set in a ${spec.place.name} scene`);
  const under = underParts.length ? ' ' + underParts.join(', ') : '';

  let text = `${short}${under}.`;
  if (looks.length > 1 || (looks[0] && looks[0].text !== first)) text += ` Colours & materials: ${looks.map(l => l.said).join('; ')}.`;
  if (meshInfo.finishes.length) text += ` Finish: ${meshInfo.finishes.join(', ')}.`;
  const parts = partsOf(thing);
  if (parts.length) text += ` Visible parts: ${parts.join(', ')}.`;
  if (meshInfo.shape) text += ` Shape: ${meshInfo.shape}.`;

  // What did not come through, from the 3D maker's own reading of the words (read: generate.understood) when there is
  // one: a word it did not know, or made something else for. And the thing itself, when what was made is not what was
  // asked for ('a robot' made as a stone golem, 'a unicorn' as a horse). A word that is only another name for what was
  // made is not missing: a fire truck is a fire engine, a treasure chest a chest, a sailing ship a pirate ship.
  const said = String(asked || '').toLowerCase();
  const an = x => (/^[aeiou]/i.test(x) && !/^(uni|use|eu|one)/i.test(x) ? 'an ' : 'a ') + x;
  if (read) {
    const swapped = (read.swaps || []).filter(x => (x.guess || x.standIn || x.later) && said.includes(String(x.word).toLowerCase()) && x.as && x.as !== x.word);
    const unknown = (read.unknown || []).filter(x => said.includes(String(x).toLowerCase()));
    if (swapped.length) text += ` The 3D maker could not make ${swapped.map(x => `"${x.word}" and made ${an(x.as)} instead`).join('; ')}.`;
    if (unknown.length) text += ` The 3D maker did not know the word${unknown.length > 1 ? 's' : ''}: ${unknown.join(', ')}.`;
  }
  const wanted = String(read?.thing || askedNoun(asked) || '').toLowerCase().trim();
  if (wanted && !(read?.unknown || []).some(x => wanted.includes(String(x).toLowerCase()))) {
    const made = [kind, spec.kind, spec.thing, spec.as, spec.look, spec.name].filter(x => typeof x === 'string').join(' ').toLowerCase();
    const stems = x => [x, x.replace(/e?s$/, ''), x.replace(/ies$/, 'y')].filter(y => y.length > 2);
    const words = wanted.split(/[^a-z]+/).filter(w => w.length > 2);
    const madeWords = made.split(/[^a-z]+/).filter(w => w.length > 2);
    const overlap = words.some(w => stems(w).some(y => made.includes(y))) || madeWords.some(w => wanted.includes(w.replace(/e?s$/, '')));
    if (words.length && !overlap) text += ` It was asked for ${an(wanted)}; the 3D model is ${an(kind)}, the nearest thing the maker can build.`;
  }
  return { short, text };
}

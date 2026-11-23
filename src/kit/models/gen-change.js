// The words in a prompt that change a thing rather than say what it is (gs.models.generate): its size ('giant', 'tiny',
// 'tall', 'flat'), spikes, a glow, a shine, its age ('old', 'brand new'), what it is made of ('made of ice'), and two things
// in one prompt ('a sword with a dragon on it', 'a cat on a table', 'a dog and a cat'). generate.js reads a prompt with
// planOf(), builds what it names, and puts the changes on with change(). Kit use only.
import { Box3, BufferAttribute, BufferGeometry, Color, ConeGeometry, Group, LatheGeometry, Matrix4, Mesh, MeshStandardMaterial, Quaternion, Raycaster, Vector2, Vector3 } from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { MeshSurfaceSampler } from 'three/examples/jsm/math/MeshSurfaceSampler.js';
import { material } from './materials.js';

// how much bigger each word makes a thing (all ways), and the words that stretch it one way
const SIZE = { big: 1.5, bigger: 1.5, large: 1.5, larger: 1.5, huge: 2.5, giant: 4, enormous: 4, massive: 3, gigantic: 4, colossal: 5, mega: 3,
  small: .6, smaller: .6, little: .6, tiny: .3, mini: .4, miniature: .3, baby: .5, teeny: .25 };
const STRETCH = { tall: [1, 1.5, 1], taller: [1, 1.5, 1], short: [1, .65, 1], shorter: [1, .65, 1], wide: [1.5, 1, 1.5], wider: [1.5, 1, 1.5],
  fat: [1.4, 1, 1.4], fatter: [1.4, 1, 1.4], chunky: [1.3, 1, 1.3], thin: [.7, 1, .7], thinner: [.7, 1, .7], skinny: [.6, 1, .6], slim: [.75, 1, .75],
  flat: [1, .4, 1], flatter: [1, .4, 1], longer: ['long', 1.5] };   // ('long' is in names: a long sword, a longbow)
const SPIKES = /\b(spiky|spikey|spiked|spikes|spike|thorny|thorns|prickly|studded)\b/;
const GLOW = /\b(glowing|glows|glow|luminous|radiant|neon|shining|lit up|light up|lights up)\b/;
const SHINY = /\b(shiny|glossy|polished|gleaming|sparkly|sparkling)\b/, MATTE = /\b(matte|matt|dull)\b/;
const OLD = /\b(old|ancient|worn|battered|broken|dirty|weathered|grimy|beat up|scruffy)\b/, NEW = /\b(new|clean|brand new|shiny new|pristine|spotless)\b/;
const NOT = /\b(no|without|not|less)\s+(spiky|spikes|spike|spikey|thorns|glow|glowing|shine|shiny)\b/g;
// words that only change a thing: kept from the network (it never learnt 'giant' as a size: it is an ogre's name)
const KEPT = new Set(['big', 'small', 'little', 'long', 'short']);   // (in names the network knows: 'long sword', 'little bird', 'big tree')
const ONLY_CHANGE = new RegExp(`\\b(${[...Object.keys(SIZE), ...Object.keys(STRETCH)].filter(w => !KEPT.has(w)).concat(['spiky', 'spikey', 'spiked', 'spikes', 'spike', 'thorny', 'thorns', 'prickly', 'studded',
  'shiny', 'glossy', 'polished', 'gleaming', 'sparkly', 'sparkling', 'matte', 'matt', 'dull', 'make it', 'make', 'it', 'very', 'really', 'super', 'extra',
  'please', 'covered in', 'covered with']).join('|')})\\b`, 'g');

/**
 * The changes a prompt asks for: { scale: [x, y, z], long (stretched along its length), spikes, glow, shine (-1 matte, 1
 * shiny), wear (true old, false new), prompt (what is left for the network: 'a giant spiky red apple' is 'red apple') }.
 * A later word wins over an earlier one ('a red car ... make it blue' is blue, 'no spikes' takes them off).
 */
export function changesOf(text) {
  const t = ' ' + String(text || '').toLowerCase().replace(/[^a-z ]+/g, ' ') + ' ';
  const out = { scale: [1, 1, 1], long: 1, spikes: null, glow: null, shine: 0, wear: null };
  for (const w of t.split(' ')) {
    if (SIZE[w]) out.scale = out.scale.map(v => v * SIZE[w]);
    const s = STRETCH[w];
    if (s && s[0] === 'long') out.long *= s[1]; else if (s) out.scale = out.scale.map((v, i) => v * s[i]);
  }
  if (SPIKES.test(t)) out.spikes = true;
  if (GLOW.test(t)) out.glow = true;
  if (SHINY.test(t)) out.shine = 1; else if (MATTE.test(t)) out.shine = -1;
  const o = t.search(OLD), n = t.search(NEW);
  if (o >= 0 || n >= 0) out.wear = o > n;
  for (const m of t.matchAll(NOT)) { if (/spik|thorn/.test(m[2])) out.spikes = false; else if (/glow/.test(m[2])) out.glow = false; else out.shine = 0; }
  out.prompt = t.replace(NOT, ' ').replace(ONLY_CHANGE, ' ').replace(/\s+/g, ' ').trim().replace(/^(?:and|with|but|also)\s+|\s+(?:and|with|but|also)$/g, '');
  return out;
}

// how two things in one prompt go together: [pattern, how]. 'on': the first stands on the second; 'under': the second on
// the first; 'with': the second on the first (on its face when it is flat, a shield or a blade; on top when not); 'and':
// side by side; 'made': the first made of what the second is made of ('a car made of ice', 'a house made of cheese')
const JOINS = [
  [/^(.+?)\s+(?:made|built|carved)\s+(?:out\s+)?(?:of|from)\s+(.+)$/, 'made'],
  [/^(.+?)\s+(?:with|holding|carrying|wearing|that has|which has)\s+(.+?)(?:\s+on\s+(?:it|top|its \w+|the \w+))?$/, 'with'],
  [/^(.+?)\s+(?:on top of|sitting on|standing on|stood on|riding|on)\s+(.+)$/, 'on'],
  [/^(.+?)\s+(?:under|underneath|beneath|below)\s+(.+)$/, 'under'],
  [/^(.+?)\s+(?:and|next to|beside|plus|by)\s+(.+)$/, 'and'],
];
const ARTICLE = /^(?:an?|the|some|two|its|his|her|my)\s+/;
/**
 * A prompt as one thing or two: { prompt } or { prompt, other, how } (JOINS). `keep`: names with a joining word in them
 * that are one thing ('lock and key', 'corn on the cob', 'cup of coffee').
 */
export function planOf(text, keep = []) {
  let t = String(text || '').toLowerCase().trim();
  const held = [];
  for (const k of keep) if (t.includes(k)) { held.push(k); t = t.split(k).join(k.replace(/ /g, '_')); }
  const back = s => s.replace(/_/g, ' ').replace(ARTICLE, '').trim();
  for (const [re, how] of JOINS) {
    const m = t.match(re);
    if (m && m[1].trim() && m[2].trim()) return { prompt: back(m[1]), other: back(m[2]), how };
  }
  return { prompt: String(text || '') };
}

const box = new Box3(), size = new Vector3(), mid = new Vector3();
const boundsOf = o => { o.updateMatrixWorld(true); box.makeEmpty(); o.traverseVisible(m => { if (m.isMesh) box.expandByObject(m, true); }); return box.clone(); };

/** Two things put together as a prompt said (planOf's `how`): a Group holding both, standing on y = 0. */
export function together(a, b, how) {
  const g = new Group(); g.name = 'models:together';
  const A = boundsOf(a), B = boundsOf(b), sa = A.getSize(new Vector3()), sb = B.getSize(new Vector3());
  const big = v => Math.max(v.x, v.y, v.z);
  if (how === 'with' && sa.z < .3 * Math.min(sa.x, sa.y)) {   // on a flat thing's face (a sword's blade, a shield): an emblem
    const face = faceOf(a, A), e = new Group(); e.name = 'emblem'; e.add(b);
    const lengthways = /^(creature|vehicle)$/.test(b.userData.generatedSpec?.domain || '');   // (a builder's animal or vehicle runs along z; a sculpt faces the front)
    if (lengthways && sb.z > sb.x) b.rotation.y -= Math.PI / 2;   // (seen side on: its length across the face)
    let eb = boundsOf(e).getSize(new Vector3());
    const long = face.h > 2.5 * face.w;   // (a blade, not a door)
    if (long && eb.x > eb.y) { e.rotation.z = Math.PI / 2; eb = boundsOf(e).getSize(new Vector3()); }   // (up a long face: a dragon climbing a blade)
    const how2 = setting(a, face, long), k = Math.min((long ? 1.6 : how2.plate ? .6 : .75) * face.w / Math.max(1e-4, eb.x), (how2.plate ? .5 : .6) * face.h / Math.max(1e-4, eb.y));
    // (raised from it like a badge on a wide face, enough to keep a skull's eyes; nearly flush on a blade or a cloth)
    const deep = how2.kind === 'raised' ? .12 : .035;
    e.scale.set(k, k, k * Math.min(1, deep * Math.max(eb.x, eb.y) / Math.max(1e-4, eb.z)));
    const Ek = boundsOf(e), c = Ek.getCenter(new Vector3());
    e.position.add(new Vector3(face.at.x - c.x, face.at.y - c.y, 0));
    b = emblem(a, A, e, face, how2);
  } else if (how === 'with') {   // on top of a thing that is not flat, no bigger than half of it
    const k = Math.min(1, .5 * big(sa) / Math.max(1e-4, big(sb)));
    b.scale.multiplyScalar(k); const Bk = boundsOf(b), c = Bk.getCenter(new Vector3());
    b.position.add(new Vector3(A.getCenter(mid).x - c.x, A.max.y - Bk.min.y, A.getCenter(mid).z - c.z));
  } else if (how === 'on' || how === 'under') {   // one stands on the other (no wider than one and a half of it)
    const [top, base, T, Bs] = how === 'on' ? [a, b, sa, B] : [b, a, sb, A], bs = Bs.getSize(new Vector3());
    const k = Math.min(1, 1.5 * Math.max(bs.x, bs.z) / Math.max(1e-4, Math.max(T.x, T.z)), 1.5 * bs.y / Math.max(1e-4, T.y));   // (and no taller: a street lamp on a table is a table lamp)
    top.scale.multiplyScalar(k); const Tk = boundsOf(top), c = Tk.getCenter(new Vector3()), seat = seatOf(base, Bs);
    top.position.add(new Vector3(seat.x - c.x, seat.y - Tk.min.y, seat.z - c.z));
  } else {   // side by side, a little apart
    const gap = .15 * Math.max(big(sa), big(sb));
    b.position.x += A.max.x + gap - B.min.x;
  }
  g.add(a, b);
  const all = boundsOf(g); a.position.x -= all.getCenter(mid).x; b.position.x -= mid.x;   // (the pair centred, on the ground)
  return g;
}

const ray = new Raycaster(), hitAt = (o, from, dir) => { ray.set(from, dir); return ray.intersectObject(o, true).find(h => h.object.visible !== false); }, hitOf = (o, from, dir) => hitAt(o, from, dir)?.point;
const pct = (v, q) => v.slice().sort((x, y) => x - y)[Math.min(v.length - 1, Math.floor(q * v.length))];
// a flat thing's front face: rays from the front over its bounds; the middle of the part most of them hit, how wide and
// tall it is, and what colour
function faceOf(a, A) {
  const s = A.getSize(new Vector3()), back = new Vector3(0, 0, -1), n = 15, at = (x, y) => hitAt(a, new Vector3(x, y, A.max.z + 1), back);
  let hits = [];
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) { const h = at(A.min.x + s.x * (i + .5) / n, A.min.y + s.y * (j + .5) / n); if (h) hits.push(h); }
  if (!hits.length) return { at: new Vector3(A.getCenter(new Vector3()).x, A.getCenter(new Vector3()).y, A.max.z), w: s.x, h: s.y };
  // (the part most of them hit is the face: a sign's board, not its post; a sword's blade, not its guard)
  const count = new Map(); for (const h of hits) count.set(h.object, (count.get(h.object) || 0) + 1);
  const most = [...count].sort((p, q) => q[1] - p[1])[0][0]; hits = hits.filter(h => h.object === most);
  const xs = hits.map(h => h.point.x), ys = hits.map(h => h.point.y), w = pct(xs, .95) - pct(xs, .05) + s.x / n, h = pct(ys, .95) - pct(ys, .05) + s.y / n;
  const c = new Vector3((pct(xs, .95) + pct(xs, .05)) / 2, (pct(ys, .95) + pct(ys, .05)) / 2, 0), centre = at(c.x, c.y);
  c.z = (centre?.point || hits.reduce((m, q) => (q.point.z > m.z ? q.point : m), hits[0].point)).z;   // (how far forward it is just there: a shield's boss)
  const index = Array.isArray(most.material) ? (count2(hits) ?? 0) : 0, mat = Array.isArray(most.material) ? most.material[index] : most.material, r = mat?.userData?.recipe;
  const first = r?.graph?.heightBlend?.[0] || r?.graph?.blend?.[0];
  return { at: c, w, h, mesh: most, index, recipe: r?.name || first?.name || first?.recipe || '', look: r?.look || first || {}, metal: metalOf(mat),
    colour: r?.look?.colour || first?.colour || (mat?.map ? null : '#' + mat?.color?.getHexString?.()) };
}

// the material most of a face's hits land on (a mesh of several materials: its groups)
function count2(hits) {
  const n = new Map(); for (const h of hits) { const i = h.face?.materialIndex ?? 0; n.set(i, (n.get(i) || 0) + 1); }
  return [...n].sort((p, q) => q[1] - p[1])[0]?.[0];
}
// where a thing put on another sits: rays down over its middle; the height most of them stop at (a chair's seat, not its
// back; a table's top), at its middle
function seatOf(base, B) {
  const s = B.getSize(new Vector3()), c = B.getCenter(new Vector3()), down = new Vector3(0, -1, 0), ys = [];
  for (let i = -2; i <= 2; i++) for (let j = -2; j <= 2; j++) { const p = hitOf(base, new Vector3(c.x + s.x * .1 * i, B.max.y + 1, c.z + s.z * .1 * j), down); if (p) ys.push(p.y); }
  return new Vector3(c.x, ys.length ? pct(ys, .5) : B.max.y, c.z);
}
// how an emblem goes on a face, from what the face is: a shield's own field and crest colours where its face is the
// 'emblem' recipe (the pattern gives way to a plain field, the crest in its own gold); a cloth (a flag, a banner, a
// shirt) painted on; a metal blade inlaid nearly flush; any other face (wood, stone, paint) raised in the thing's own
// trim metal (its boss, rim, guard or hinges) on a round plate of it when the face is wide
const CLOTH = /^(fabric|tarp|leather)$/, METAL = /^(metal|rust|corrugated|galvanised|diamond|brushed|gunmetal)$/;
const metalOf = mt => { const r = mt?.userData?.recipe; if (!r) return (mt?.metalness ?? 0) > .5; const n = r.name || (r.graph?.heightBlend || r.graph?.blend)?.[0]?.recipe || ''; return METAL.test(n); };
function setting(a, face, long) {
  const r = face.recipe || '', look = face.look || {};
  if (r === 'emblem') {   // (heraldry's rule: a metal on a colour, a colour on a metal)
    const field = look.colour || '#25334a', l = new Color(field).getHSL({}).l;
    return { kind: 'raised', field, crest: l > .55 ? '#8e1b1b' : (look.emblem && Math.abs(new Color(look.emblem).getHSL({}).l - l) > .3 ? look.emblem : '#d4a537'), enamel: l > .55 };
  }
  if (CLOTH.test(r) || /^(flag|pirate flag|banner)$/.test(a.userData?.generatedSpec?.thing || '')) return { kind: 'painted' };
  if (face.metal || long) return { kind: 'inlaid' };
  return { kind: 'raised', plate: face.w > .25 * Math.max(face.w, face.h) && !long, trim: trimOf(a, face.mesh) };
}
// the thing's own metal that is not its face: the most used metallic material among its other parts
function trimOf(a, faceMesh) {
  const count = new Map();
  a.traverseVisible(m => {
    if (!m.isMesh || m === faceMesh || m.userData.fur !== undefined) return;
    for (const mt of [].concat(m.material)) if (mt && metalOf(mt)) count.set(mt, (count.get(mt) || 0) + (m.geometry.index ? m.geometry.index.count : m.geometry.attributes.position.count));
  });
  return [...count].sort((p, q) => q[1] - p[1])[0]?.[0] || null;
}
const MATS = {};
const flat = (col, metal, rough) => MATS[col + metal + rough] ||= typeof document === 'undefined' || !metal ? new MeshStandardMaterial({ color: col, metalness: metal, roughness: rough }) : material('brushed', { colour: col });
const contrast = col => { const c = new Color(col || '#888888'), hsl = c.getHSL({}); return hsl.h > .07 && hsl.h < .18 && hsl.s > .3 && hsl.l > .3 ? '#2b2d33' : '#d4a537'; };
const isGoldish = mt => { if (!mt?.color) return false; const hsl = mt.color.getHSL({}); return hsl.h > .07 && hsl.h < .18 && hsl.s > .3; };
// The emblem baked into one mesh per material, bent to lie on the face (a grid of rays from the front gives the face's
// height under each point), in the setting's material; a shield's field made plain; a round plate under it on a wide face
// the level of detail a crest is cut from (a three LOD's objects, or a creature's `lods` meshes): the coarsest with enough
// triangles to read (a relief a few centimetres deep shows no more: a creature's finest level doubled a shield's triangles)
function reliefLevel(levels) {
  const tris = l => { let n = 0; l.traverse(m => { if (m.isMesh && m.userData.fur === undefined) { const g = m.geometry; n += (g.index ? g.index.count : g.attributes.position?.count || 0) / 3; } }); return n; };
  for (let i = levels.length - 1; i > 0; i--) if (tris(levels[i]) >= 2500) return levels[i];
  return levels[0];
}
function emblem(a, A, e, face, how) {
  const parts = [];
  const walk = o => { if (o.isLOD) { const l = reliefLevel(o.levels.map(v => v.object)); if (l) walk(l); return; } if (Array.isArray(o.lods) && o.lods.length > 1) { const l = reliefLevel(o.lods); parts.push(...[l].filter(m => m.isMesh)); for (const k of o.children) if (!o.lods.includes(k)) walk(k); return; } if (o.visible === false || o.userData.fur !== undefined) return; if (o.isMesh) parts.push(o); for (const k of o.children) walk(k); };
  walk(e); e.updateMatrixWorld(true);
  const Ek = boundsOf(e), d = Ek.max.z - Ek.min.z, pad = .08 * Math.max(Ek.max.x - Ek.min.x, Ek.max.y - Ek.min.y);
  const x0 = Ek.min.x - pad, y0 = Ek.min.y - pad, sx = Ek.max.x - Ek.min.x + 2 * pad, sy = Ek.max.y - Ek.min.y + 2 * pad;
  const height = heights(a, A, x0, y0, sx, sy, face.at.z, how.plate ? 2 : 0);   // (a plate goes over a boss or a stud under it)
  const sink = how.kind === 'raised' ? .2 : .55;   // (how much of its depth is under the face: a painted or inlaid one barely stands out)
  const bent = (geo, lift = 0) => {
    const P = geo.attributes.position;
    for (let i = 0; i < P.count; i++) { const z = P.getZ(i); P.setZ(i, height(P.getX(i), P.getY(i)) + lift + (z - Ek.min.z) - sink * d); }
    P.needsUpdate = true; geo.computeBoundingBox(); geo.computeBoundingSphere(); return geo;
  };
  // what it is made of
  let mat;
  if (how.kind === 'painted') mat = flat(new Color(face.colour || '#222222').getHSL({}).l > .45 ? '#1c1c1f' : '#f2efe6', 0, .85);
  else if (how.kind === 'inlaid') mat = flat(contrast(face.colour), 1, .3);
  else if (how.crest) mat = flat(how.crest, how.enamel ? 0 : 1, how.enamel ? .35 : .3);
  else if (how.plate) mat = how.trim && !isGoldish(how.trim) ? flat('#d4a537', 1, .3) : flat('#2b2d33', 1, .4);   // (on a plate of the trim's metal: the other one)
  else mat = how.trim || flat(contrast(face.colour), 1, .3);
  const out = new Group(); out.name = 'emblem';
  const geos = [];
  for (const m of parts) {
    let g = m.geometry.clone(); for (const k of Object.keys(g.attributes)) if (!/^(position|normal|uv)$/.test(k)) g.deleteAttribute(k);
    g.morphAttributes = {}; if (g.index) g = g.toNonIndexed(); g.applyMatrix4(m.matrixWorld); geos.push(g);
  }
  const merged = geos.length ? (geos.length > 1 ? mergeGeometries(geos.map(g => (g.attributes.uv ? g : (g.setAttribute('uv', new BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2)), g))), false) : geos[0]) : null;
  if (merged) { const mesh = new Mesh(bent(merged), mat); mesh.name = 'emblem'; mesh.castShadow = true; out.add(mesh); }
  // a shield's field made plain: its own field colour, so the crest is not lost in the pattern
  if (how.field && face.mesh) {
    const plain = flat(how.field, .2, .55), fm = face.mesh;
    fm.material = Array.isArray(fm.material) ? fm.material.map((mt, i) => (i === face.index ? plain : mt)) : plain;
  }
  // a round plate of the trim's metal under it, with a rim, bent like it
  if (how.plate && merged) {
    const r = .5 * Math.max(Ek.max.x - Ek.min.x, Ek.max.y - Ek.min.y) * 1.12, t = Math.max(.015 * r, .25 * d);
    const pts = [[r, 0], [r * .97, t * 1.9], [r * .9, t * 1.9], [r * .86, t], [0, t]].map(([x, y]) => new Vector2(x, y));   // (edge to middle: its faces look out the front)
    const disc = new LatheGeometry(pts, 48); disc.rotateX(Math.PI / 2);
    disc.translate((Ek.min.x + Ek.max.x) / 2, (Ek.min.y + Ek.max.y) / 2, 0);
    const P = disc.attributes.position; for (let i = 0; i < P.count; i++) P.setZ(i, height(P.getX(i), P.getY(i)) + P.getZ(i) - .3 * t);
    disc.computeVertexNormals();
    const plate = new Mesh(disc, how.trim || flat('#9aa4b2', 1, .35)); plate.name = 'emblem plate'; plate.castShadow = true; out.add(plate);
    mesh0(out).position.z += .7 * t + .2 * d;   // (the emblem stands on the plate, all of it out of it)
  }
  return out;
}
const mesh0 = g => g.children[0];
// the face's height (z) under any point of a grid over the emblem, by rays from the front; points the rays miss (past a
// blade's edge) take their nearest hit's
function heights(a, A, x0, y0, sx, sy, z0, over = 0) {
  const G = 20, back = new Vector3(0, 0, -1), H = new Float32Array((G + 1) * (G + 1)).fill(NaN);
  for (let j = 0; j <= G; j++) for (let i = 0; i <= G; i++) { const p = hitOf(a, new Vector3(x0 + sx * i / G, y0 + sy * j / G, A.max.z + 1), back); if (p) H[j * (G + 1) + i] = p.z; }
  for (let pass = 0; pass < G && H.some(Number.isNaN); pass++) {
    const F = H.slice();
    for (let j = 0; j <= G; j++) for (let i = 0; i <= G; i++) {
      if (!Number.isNaN(H[j * (G + 1) + i])) continue;
      let s = 0, n = 0; for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const ii = i + di, jj = j + dj; if (ii < 0 || jj < 0 || ii > G || jj > G) continue; const v = H[jj * (G + 1) + ii]; if (!Number.isNaN(v)) { s += v; n++; } }
      if (n) F[j * (G + 1) + i] = s / n;
    }
    H.set(F);
  }
  for (let i = 0; i < H.length; i++) if (Number.isNaN(H[i])) H[i] = z0;
  if (over) {   // each point the highest of those round it
    const F = H.slice();
    for (let j = 0; j <= G; j++) for (let i = 0; i <= G; i++) { let m = -Infinity; for (let dj = -over; dj <= over; dj++) for (let di = -over; di <= over; di++) { const ii = i + di, jj = j + dj; if (ii >= 0 && jj >= 0 && ii <= G && jj <= G) m = Math.max(m, F[jj * (G + 1) + ii]); } H[j * (G + 1) + i] = m; }
  }
  return (x, y) => {
    const u = Math.max(0, Math.min(G - 1e-6, (x - x0) / sx * G)), v = Math.max(0, Math.min(G - 1e-6, (y - y0) / sy * G)), i = Math.floor(u), j = Math.floor(v), fu = u - i, fv = v - j;
    const h = (ii, jj) => H[jj * (G + 1) + ii];
    return (h(i, j) * (1 - fu) + h(i + 1, j) * fu) * (1 - fv) + (h(i, j + 1) * (1 - fu) + h(i + 1, j + 1) * fu) * fv;
  };
}

/** Puts a prompt's changes (changesOf) on a built thing: its size, spikes, glow and shine. Returns the thing. */
export function change(obj, c) {
  if (!c) return obj;
  const [x, y, z] = c.scale;
  let sx = x, sz = z;
  if (c.long !== 1) { const s = boundsOf(obj).getSize(size); if (s.x >= s.z) sx *= c.long; else sz *= c.long; }
  if (sx !== 1 || y !== 1 || sz !== 1) obj.scale.set(obj.scale.x * sx, obj.scale.y * y, obj.scale.z * sz);
  if (c.spikes) spikes(obj);
  if (c.glow || c.shine) obj.traverse(m => {
    if (!m.isMesh || m.userData.spikes) return;
    const list = Array.isArray(m.material) ? m.material : [m.material];
    const next = list.map(mat => {
      if (!mat || !mat.isMaterial) return mat;
      const n = mat.clone();
      if (c.glow) { n.emissive?.copy(n.color || n.emissive); if (n.map && 'emissiveMap' in n) n.emissiveMap = n.map; n.emissiveIntensity = n.map ? .9 : .6; }
      if (c.shine > 0) { n.roughness = Math.min(n.roughness ?? .5, .5) * .35; }
      if (c.shine < 0) { n.roughness = 1; n.metalness = Math.min(n.metalness ?? 0, .1); }
      return n;
    });
    m.material = Array.isArray(m.material) ? next : next[0];
  });
  return obj;
}

// spikes all over it: cones on its surface where it faces out and up or sideways (none on its underside), sized by it
const UP = new Vector3(0, 1, 0), Q = new Quaternion(), P = new Vector3(), N = new Vector3(), S = new Vector3(), M4 = new Matrix4();
function spikes(obj, count = 28) {
  obj.updateMatrixWorld(true);
  const inv = obj.matrixWorld.clone().invert(), meshes = [];
  obj.traverseVisible(m => { if (m.isMesh && m.geometry?.attributes?.position && !m.isSkinnedMesh && !m.userData.spikes) meshes.push(m); });
  if (!meshes.length) return;
  const bb = boundsOf(obj), big = Math.max(...bb.getSize(size).toArray()) / Math.max(1e-4, Math.max(obj.scale.x, obj.scale.y, obj.scale.z));
  // the biggest part carries them (a sword's blade, a car's body), by its surface
  const area = m => { const g = m.geometry, p = g.attributes.position, idx = g.index, n = idx ? idx.count : p.count; let a = 0; const A = new Vector3(), B = new Vector3(), C = new Vector3();
    for (let i = 0; i + 2 < n; i += 3) { A.fromBufferAttribute(p, idx ? idx.getX(i) : i); B.fromBufferAttribute(p, idx ? idx.getX(i + 1) : i + 1); C.fromBufferAttribute(p, idx ? idx.getX(i + 2) : i + 2); a += B.sub(A).cross(C.sub(A)).length(); } return a; };
  const host = meshes.map(m => [m, area(m) * Math.abs(m.matrixWorld.determinant()) ** (2 / 3)]).sort((p, q) => q[1] - p[1])[0][0];
  const sampler = new MeshSurfaceSampler(host).build(), toRoot = new Matrix4().multiplyMatrices(inv, host.matrixWorld), nm = new Matrix4().copy(toRoot).invert().transpose();
  const cones = [], h = big * .1, r = big * .028;
  let rnd = 0x9e3779b9;
  sampler.setRandomGenerator(() => ((rnd = Math.imul(rnd ^ (rnd >>> 15), 0x2c1b3c6d) >>> 0) / 4294967296));
  for (let i = 0, tries = 0; cones.length < count && tries < count * 8; tries++, i++) {
    sampler.sample(P, N);
    P.applyMatrix4(toRoot); N.transformDirection(nm);
    if (N.y < -.3) continue;   // (not on its underside: it stands on the ground)
    const g = new ConeGeometry(r, h, 7, 1); g.translate(0, h / 2 - r * .3, 0);
    Q.setFromUnitVectors(UP, N); M4.compose(P, Q, S.set(1, 1, 1)); g.applyMatrix4(M4);
    cones.push(g.index ? g.toNonIndexed() : g);
  }
  if (!cones.length) return;
  const geo = mergeGeometries(cones); cones.forEach(c => c.dispose());
  const mesh = new Mesh(geo, typeof document === 'undefined' ? new MeshStandardMaterial({ color: '#c8ccd2', metalness: 1, roughness: .35 }) : material('brushed', { colour: '#c8ccd2' }));   // (no textures painted without a page: kit tests)
  mesh.name = 'spikes'; mesh.userData.spikes = true; mesh.castShadow = true; mesh.receiveShadow = true;
  obj.add(mesh);
}

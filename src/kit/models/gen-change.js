// The words in a prompt that change a thing rather than say what it is (gs.models.generate): its size ('giant', 'tiny',
// 'tall', 'flat'), spikes, a glow, a shine, its age ('old', 'brand new'), what it is made of ('made of ice'), and two things
// in one prompt ('a sword with a dragon on it', 'a cat on a table', 'a dog and a cat'). generate.js reads a prompt with
// planOf(), builds what it names, and puts the changes on with change(). Kit use only.
import { AdditiveBlending, Box3, BufferGeometry, CanvasTexture, Color, ConeGeometry, ExtrudeGeometry, Float32BufferAttribute, Group, LatheGeometry, Matrix4, Mesh, MeshBasicMaterial, MeshPhysicalMaterial, MeshStandardMaterial, OctahedronGeometry, Path, Quaternion, Raycaster, SRGBColorSpace, Shape, ShapeGeometry, Sprite, SpriteMaterial, Vector2, Vector3 } from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { MeshBVH, acceleratedRaycast } from 'three-mesh-bvh';
import { MeshSurfaceSampler } from 'three/examples/jsm/math/MeshSurfaceSampler.js';
import { material } from './materials.js';
import { lookCopy } from '../looks.js';
import { CREST_GRID, coverOf, crestFor, crestLayers, crestMask, isSymbol, silhouetteMask, weightOf } from './gen-crests.js';
import { BROKEN, STYLE_HALO, STYLE_SPARKLE, STYLE_WORD, blocks, lowPoly, outline, restyle, retint, snap, styleOf } from './gen-styles.js';
import { PATTERN_PHRASE, PATTERN_WORD } from './gen-patterns.js';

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
// a thing is new unless its words say it has been used or left out (new by default): these and OLD keep its wear (its
// worn edges, dirt, chipped paint, moss); SNOWY keeps the snow on a new one
export const AGED = /\b(old|ancient|worn|battered|broken|dirty|weathered|grimy|beat up|scruffy|rusty|rusted|rusting|corroded|mossy|moss|overgrown|abandoned|ruined|ruins|derelict|wrecked|crumbling|haunted|dusty|muddy|used|scratched|chipped|dented|tatty|shabby|antique|war torn|battle worn|forgotten|decaying|rotten|rotting|cursed|pirate|pirates|snapped|shattered|smashed|busted)\b/;
// words that put something on a thing or set it alight: kept from the network (it painted 'a mossy tower' teal and 'a
// flaming sword' in stripes) and put on as each builder takes them (generate.js wordsShow, and change() here)
const MOSSY = /\b(mossy|overgrown)\b/, SNOW_ON = /\b(snowy|snowed|snowcapped|frosty|frosted|wintry)\b/;
const FIRE = /\b(flaming|fiery|burning|blazing|aflame)\b/, BOOM = /\b(exploding|explosive|volatile|gunpowder|powder(?=\s+kegs?\b))\b/, HAUNTED = /\b(haunted|spooky|creepy|ghostly|eerie)\b/;
/** Whether a word only changes a thing after it is made (a size, a stretch, spikes, a glow, a shine, its age, moss, snow, fire, a pattern). */
export const changeWord = w => SIZE[w] !== undefined || STRETCH[w] !== undefined || [SPIKES, GLOW, SHINY, MATTE, OLD, NEW, MOSSY, SNOW_ON, FIRE, BOOM, HAUNTED, STYLE_WORD, BROKEN, PATTERN_WORD].some(r => r.test(w));
export const NEWLY = NEW, SNOWY = /\b(snowy|snow|snowed|snowcapped|frosty|frosted|frozen|wintry|winter)\b/;
const NOT = /\b(no|without|not|less)\s+(spiky|spikes|spike|spikey|thorns|glow|glowing|shine|shiny)\b/g;
// words that only change a thing: kept from the network (it never learnt 'giant' as a size: it is an ogre's name)
const KEPT = new Set(['big', 'small', 'little', 'long', 'short']);   // (in names the network knows: 'long sword', 'little bird', 'big tree')
const ONLY_CHANGE = new RegExp(`\\b(${[...Object.keys(SIZE), ...Object.keys(STRETCH)].filter(w => !KEPT.has(w)).concat(['spiky', 'spikey', 'spiked', 'spikes', 'spike', 'thorny', 'thorns', 'prickly', 'studded',
  'shiny', 'glossy', 'polished', 'gleaming', 'sparkly', 'sparkling', 'matte', 'matt', 'dull', 'make it', 'make', 'it', 'very', 'really', 'super', 'extra',
  'please', 'covered in', 'covered with', 'mossy', 'overgrown', 'snowy', 'snowed', 'snowcapped', 'frosty', 'frosted', 'wintry', 'flaming', 'fiery',
  'burning', 'blazing', 'aflame', 'exploding', 'explosive', 'volatile', 'gunpowder', 'powder(?=\\s+kegs?\\b)', 'haunted', 'spooky', 'creepy', 'ghostly', 'eerie', STYLE_WORD.source.slice(3, -3)]).join('|')})\\b`, 'g');

/**
 * The changes a prompt asks for: { scale: [x, y, z], long (stretched along its length), spikes, glow, shine (-1 matte, 1
 * shiny), wear (true old, false new), pattern (a pattern named: gen-patterns.js), prompt (what is left for the network: 'a giant spiky red apple' is 'red apple') }.
 * A later word wins over an earlier one ('a red car ... make it blue' is blue, 'no spikes' takes them off).
 */
export function changesOf(text) {
  const t = ' ' + String(text || '').toLowerCase().replace(/[^a-z ]+/g, ' ') + ' ';
  const out = { scale: [1, 1, 1], long: 1, spikes: null, glow: null, shine: 0, wear: null, moss: false, snow: false, fire: false, boom: false, haunted: false, style: null, broken: false, ancient: false };
  for (const w of t.split(' ')) {
    if (SIZE[w]) out.scale = out.scale.map(v => v * SIZE[w]);
    const s = STRETCH[w];
    if (s && s[0] === 'long') out.long *= s[1]; else if (s) out.scale = out.scale.map((v, i) => v * s[i]);
  }
  if (SPIKES.test(t)) out.spikes = true;
  if (GLOW.test(t)) out.glow = true;
  if (SHINY.test(t)) out.shine = 1; else if (MATTE.test(t)) out.shine = -1;
  out.moss = MOSSY.test(t); out.snow = SNOW_ON.test(t); out.fire = FIRE.test(t); out.boom = BOOM.test(t); out.haunted = HAUNTED.test(t);
  out.style = styleOf(t); out.broken = BROKEN.test(t); out.ancient = /\b(ancient|antique)\b/.test(t);
  if (!out.shine && (out.style === 'frozen' || out.style === 'legendary')) out.shine = 1;   // (glazed with ice; polished)
  const o = t.search(OLD), n = t.search(NEW);
  if (o >= 0 || n >= 0) out.wear = o > n;
  for (const m of t.matchAll(NOT)) { if (/spik|thorn/.test(m[2])) out.spikes = false; else if (/glow/.test(m[2])) out.glow = false; else out.shine = 0; }
  out.pattern = t.search(PATTERN_PHRASE) >= 0;   // (put on by generate.js wordsSpec: gen-patterns.js)
  out.prompt = t.replace(NOT, ' ').replace(PATTERN_PHRASE, ' ').replace(ONLY_CHANGE, ' ').replace(/\s+/g, ' ').trim().replace(/^(?:and|with|but|also)\s+|\s+(?:and|with|but|also)$/g, '');
  return out;
}

// how two things in one prompt go together: [pattern, how]. 'on': the first stands on the second; 'under': the second on
// the first; 'with': the second on the first (on its face when it is flat, a shield or a blade; on top when not); 'and':
// side by side; 'made': the first made of what the second is made of ('a car made of ice', 'a house made of cheese');
// 'full': the first a container and the second what is in it ('a barrel of gunpowder', 'a bottle of water': the barrel, the bottle)
const JOINS = [
  [/^(.+?)\s+(?:made|built|carved)\s+(?:out\s+)?(?:of|from)\s+(.+)$/, 'made'],
  [/^(.+?\b(?:barrels?|kegs?|crates?|box|boxes|bags?|sacks?|bottles?|jars?|buckets?|pails?|cups?|mugs?|bowls?|baskets?|pots?|cans?|tins?|chests?|carts?|wheelbarrows?|jugs?|tubs?|cartons?|vases?|trays?|plates?|pans?|cauldrons?|bins?|trunks?|flasks?|pouch|pouches|backpacks?|suitcases?|wagons?|teapots?|kettles?|glass|glasses))\s+(?:(?:full|filled)\s+(?:of|with)|of)\s+(.+)$/, 'full'],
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

// how many of a thing a prompt asks for ('three apples', '12 barrels', 'a pair of boots', 'a dozen eggs', 'a pile of apples',
// 'a stack of crates', 'a row of trees', 'a herd of cows') and how they lie: { n, how: 'group' | 'pile' | 'stack' | 'row',
// rest } or null. A number before a word that makes it one thing is not a count ('a two headed dragon', 'a three storey
// house'); a thing's own name is not one either (generate.js: 'a pile of coins', 'a bunch of grapes', 'a stack of books').
// MANY is the most it makes (a hundred apples are twelve): userData.count says what was asked and made.
export const MANY = 12;
const NUMBER = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, twenty: 20, fifty: 50, hundred: 100 };
const GATHER = [
  [/^(?:a\s+)?(?:pair|couple)\s+of\s+/, 2, 'group'], [/^(?:a\s+)?dozen\s+/, 12, 'group'], [/^(?:a\s+)?few\s+/, 3, 'group'], [/^several\s+/, 4, 'group'],
  [/^(?:a\s+)?(?:pile|heap|mound)\s+of\s+/, 7, 'pile'], [/^(?:a\s+)?(?:stack|tower)\s+of\s+/, 5, 'stack'], [/^(?:a\s+)?(?:row|line)\s+of\s+/, 5, 'row'],
  [/^(?:a\s+)?(?:herd|flock|pack|group|bunch|family|crowd|swarm|school|bunch|set|collection)\s+of\s+/, 5, 'group'],
];
const ONE_THING = /^(?:headed|legged|eyed|wheeled|storey|story|storeyed|tiered|tier|handed|seater|door|doored|masted|faced|tailed|winged|horned|bladed|barrelled|barreled|layer|layered|scoop|piece|pronged|sided|stringed|wheel)\b/;
export function countOf(text) {
  let t = String(text || '').toLowerCase().trim().replace(/^the\s+/, '');
  for (const [re, n, how] of GATHER) { const m = t.match(re); if (m) { const rest = t.slice(m[0].length).trim(); if (rest) return { n: Math.min(n, MANY), asked: n, how, rest }; } }
  const m = t.match(/^(\d+|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|twenty|fifty|a hundred|hundred)(?:\s+of(?:\s+the)?)?\s+(.+)$/);
  if (!m || ONE_THING.test(m[2]) || /^-/.test(m[2])) return null;
  const asked = /\d/.test(m[1]) ? parseInt(m[1], 10) : NUMBER[m[1].replace(/^a /, '')];
  return asked >= 1 ? { n: Math.min(asked, MANY), asked, how: 'group', rest: m[2].trim() } : null;
}
// a list of three or more things ('a cat, a dog and a mouse', 'a sword and a shield and a helmet', 'apples, pears,
// plums'): their words, or null. Only a list with no other join in it (a table with a teapot and two cups on it is the
// table and what is on it: planOf); names with a comma or 'and' in them stay whole (keep).
export function listOf(text, keep = []) {
  let t = String(text || '').toLowerCase().trim();
  for (const k of keep) if (t.includes(k)) t = t.split(k).join(k.replace(/ /g, '_'));
  if (JOINS.slice(0, 4).some(([re]) => re.test(t))) return null;
  const parts = t.split(/\s*,\s*(?:and\s+|&\s+)?|\s+(?:and|&|plus)\s+/).map(x => x.replace(/_/g, ' ').trim()).filter(Boolean);
  return parts.length >= 3 ? parts : null;
}

/**
 * Several things laid out as a prompt asked (gs.models.generate: counts and lists), as one Group standing on y = 0, its
 * middle at x = z = 0: 'row' side by side a little apart, each turned to show its broad side, the small at least a third of
 * the biggest (a list: a mouse beside a horse is seen); 'group' a loose bunch, each turned a little its own way (two cats,
 * a dozen eggs: rows of them); 'pile' a heap, each layer a smaller ring on the one below; 'stack' one on another. seed:
 * where each lies, the same every time.
 */
export function arrange(things, how = 'row', o = {}) {
  const g = new Group(); g.name = 'models:' + (how === 'row' && o.list ? 'list' : how);
  let a = ((o.seed ?? 1) * 2654435761) >>> 0; const r = () => { a = (a + 0x6D2B79F5) >>> 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  // (an animal by its own body: a creature's bounds run wider than it, so a mouse beside a dog was left a speck)
  const sizeOf = t => { const c = t.getObjectByName('creature'); if (c?.size) { const k = (t === c ? 1 : t.scale.x) * c.scale.x / (c.userData.scale0 ??= c.scale.x); const turned = Math.abs(Math.sin(t.rotation.y)) > .7; return new Vector3((turned ? c.size.length : c.size.width) * k, c.size.height * k, (turned ? c.size.width : c.size.length) * k); } return boundsOf(t).getSize(new Vector3()); };
  const big = v => Math.max(v.x, v.y, v.z);
  if (how === 'row' && o.list) {   // (each its own thing: turned broadside, none lost beside the biggest)
    for (const t of things) { const s = sizeOf(t); if (s.x < .6 * s.z) t.rotation.y += Math.PI / 2; }
    const most = Math.max(...things.map(t => big(sizeOf(t))));
    for (const t of things) { const b = big(sizeOf(t)); if (b < most / 3) t.scale.multiplyScalar(most / 3 / b); }
  }
  const S = things.map(sizeOf), w = Math.max(...S.map(s => Math.max(s.x, s.z))), h = Math.max(...S.map(s => s.y));
  const at = (t, x, y, z) => { const B = boundsOf(t), c = B.getCenter(new Vector3()); t.position.x += x - c.x; t.position.y += y - B.min.y; t.position.z += z - c.z; };
  const n = things.length;
  if (how === 'stack') {   // (one on another, each turned a little: a stack of crates, of plates)
    let y = 0; for (const t of things) { t.rotation.y += (r() - .5) * .5; at(t, (r() - .5) * .06 * w, y, (r() - .5) * .06 * w); y = boundsOf(t).max.y; }
  } else if (how === 'pile') {   // (a heap: the most on a ring at the bottom, fewer on each ring above, one on top)
    let i = 0, layer = 0;
    while (i < n) {
      const left = n - i, k = layer === 0 ? Math.max(1, Math.ceil(left * .55)) : Math.max(1, Math.ceil(left * .6)), R = k === 1 ? 0 : w * .55 / Math.sin(Math.PI / k) * .9;
      for (let j = 0; j < k && i < n; j++, i++) { const t = things[i], ang = j / k * Math.PI * 2 + layer * .6; t.rotation.set(r() * 6.28, r() * 6.28, r() * 6.28); at(t, Math.cos(ang) * R, layer * h * .62, Math.sin(ang) * R); }
      layer++;
    }
  } else if (how === 'group' && n > 1) {   // (a loose bunch: rows of up to four, a little apart, each turned its own way)
    const per = n <= 4 ? n : Math.ceil(Math.sqrt(n * 1.6)), gap = w * .25;
    things.forEach((t, i) => { t.rotation.y += (r() - .5) * .7; const col = i % per, row = Math.floor(i / per); at(t, (col - (Math.min(per, n - row * per) - 1) / 2) * (w + gap) + (r() - .5) * gap, 0, row * (w + gap) * .9 + (r() - .5) * gap); });
  } else {   // ('row' and a list: side by side along x, a gap a sixth of the biggest)
    let x = 0; const gap = .15 * w;
    for (const t of things) { const s = boundsOf(t).getSize(new Vector3()); at(t, x + s.x / 2, 0, 0); x += s.x + gap; }
  }
  for (const t of things) g.add(t);
  const all = boundsOf(g), c = all.getCenter(new Vector3());
  for (const t of things) { t.position.x -= c.x; t.position.z -= c.z; t.position.y -= all.min.y; }
  return g;
}

const box = new Box3(), size = new Vector3(), mid = new Vector3();
const boundsOf = o => { o.updateMatrixWorld(true); box.makeEmpty(); o.traverseVisible(m => { if (m.isMesh && !m.userData.sparkles) box.expandByObject(m, true); }); return box.clone(); };   // (sparkles float round it: not its size)

/**
 * Two things put together as a prompt said (planOf's `how`): a Group holding both, standing on y = 0. o.words: the
 * second thing's words, for a crest drawn in code ('a lion', 'two crossed swords'); b may then be null, or a function
 * that makes it, called only if it is needed (a lion on a shield is a crest, a cat on a table is a cat).
 */
// things whose top is a face a picture goes on: 'a book with a dragon on it' has one on its cover, where 'a table with a
// cat on it' has a cat sat on it
const FACE_UP = /^(book|books|plate|drum|snare drum|coin|frisbee|tambourine|pizza|cake|tray|board|chessboard|lid|record|notebook|map|envelope|letter|postcard|photo|painting|tablet|phone)$/;
// things whose top is no place for one (a drum's sticks lie over its skin, a cake's candles stand on it, a tent's roof
// slopes away: a heart there was a white triangle, a lion stood on the roof): it goes on the front
const TOP_BUSY = /^(drum|snare drum|bass drum|drum kit|cake|birthday cake|wedding cake|tent|tents)$/;
export function together(a, b, how, o = {}) {
  const g = new Group(); g.name = 'models:together';
  const A = boundsOf(a), sa = A.getSize(new Vector3()), crest = how === 'with' ? crestFor(o.words) : null;
  const get = () => (typeof b === 'function' ? (b = b()) : b);
  const big = v => Math.max(v.x, v.y, v.z);
  // 'with' as an emblem: on a flat thing's face (a shield, a blade, a flag); a symbol on whichever face it shows most
  // (a mug's front, a car's side, a cake's top); an animal on a front or a side (a mug with a cat on it), but one
  // that would be on top stands there (a table with a cat on it), as does any other thing (a cake with a candle)
  const flat = sa.z < .3 * Math.min(sa.x, sa.y), side = how === 'with' && !flat ? (TOP_BUSY.test(nameOf(a)) ? 'front' : sideOf(a)) : 'front';
  const alive = () => { if (crest) return !isSymbol(crest); const spec = get()?.userData.generatedSpec || {}; return spec.domain === 'creature' || spec.family === 'animals'; };
  const shows = side !== 'top' || FACE_UP.test(a.userData?.generatedSpec?.thing || '');   // (a book's cover, a plate, a drum's skin: printed on, not stood on)
  if (how === 'with' && (flat || (crest && isSymbol(crest)) || (shows && (crest || get()) && alive()))) {
    b = crestOn(a, side, crest ? crestMask(crest) : silhouetteMask(get()).mask, !flat);   // (b only lends its outline)
    g.add(a, b);
    const all = boundsOf(g); a.position.x -= all.getCenter(mid).x; b.position.x -= mid.x;
    return g;
  }
  if (!get()) { g.add(a); return g; }
  const B = boundsOf(b);
  const [keepA, keepB] = o.sized || [];   // (a size asked for: 'a tiny frog on a table' is kept tiny)
  if (how === 'with' || how === 'on' || how === 'under') {
    // one stands on the other: on its seat (the flat it has most of: a chair's or a sofa's seat, not its back), resting
    // on the highest of what is under it there (a frog on a rock sat in it), turned along the seat if it fits better
    // so; no wider than the seat (a dog on a rock had its legs hanging off: a rock, a stump or a crate grows to hold
    // it instead), nor taller than a little more than the base is tall or its seat is long (a street lamp on a table is a table lamp; an apple on a
    // plate as tall as the plate was 3 cm), and at least
    // a third of the seat across, to be seen (a frog on a table, a candle on a car were a few pixels); on top of a
    // thing it is 'with', no bigger than half of it (a cake with a candle)
    const [top, base, keep, topB0, baseB] = how === 'on' ? [a, b, keepA, A, B] : [b, a, keepB, B, A];   // ('with' and 'under': the second on the first)
    const T0 = topB0.getSize(new Vector3());
    let Bs = baseB, bs = Bs.getSize(new Vector3()), seat = seatOf(base, Bs);
    const across = v => Math.max(v.x / seat.span.x, v.z / seat.span.z), turned = new Vector3(T0.z, T0.y, T0.x);
    let T = T0;
    if (!keep && across(T0) > 1 && across(turned) < across(T0)) { top.rotation.y += Math.PI / 2; T = turned; }
    let k = 1;
    if (!keep) {
      const over = across(T), grows = how !== 'with' && GROWS.test(nameOf(base));
      if (over > 1.1 && grows) {   // (the base grows to hold it, three times at most)
        base.scale.multiplyScalar(Math.min(3, over / 1.05)); Bs = boundsOf(base); bs = Bs.getSize(new Vector3()); seat = seatOf(base, Bs);
      }
      const fit = Math.min(1.1 / Math.max(1e-4, across(T)), 1.2 * Math.max(bs.y, seat.span.x, seat.span.z) / Math.max(1e-4, T.y), how === 'with' ? .5 * big(bs) / Math.max(1e-4, big(T)) : Infinity);
      const seen = how === 'with' ? 1 : .34 * Math.max(seat.span.x, seat.span.z) / Math.max(1e-4, big(T));
      k = Math.min(fit, Math.max(1, seen));
    }
    top.scale.multiplyScalar(k); const Tk = boundsOf(top), c = Tk.getCenter(new Vector3()), sk = Tk.getSize(new Vector3());
    const y = restOf(base, seat, sk);
    top.position.add(new Vector3(seat.at.x - c.x, y - Tk.min.y, seat.at.z - c.z));
  } else {   // side by side, a little apart, each turned to show its broad side (a bow edge on was a line, an arrow end
    // on a dot), and the smaller at least a third of the bigger, to be seen (a crown beside a throne, a fire beside a tent)
    for (const [t, keep] of [[a, keepA], [b, keepB]]) {
      const s = boundsOf(t).getSize(new Vector3());
      if (!keep && s.x < .6 * s.z) t.rotation.y += Math.PI / 2;
    }
    let A2 = boundsOf(a), B2 = boundsOf(b);
    const bigA = big(A2.getSize(new Vector3())), bigB = big(B2.getSize(new Vector3())), [small, keepS, ratio] = bigA < bigB ? [a, keepA, bigA / bigB] : [b, keepB, bigB / bigA];
    if (!keepS && ratio < .34) { small.scale.multiplyScalar(.34 / ratio); A2 = boundsOf(a); B2 = boundsOf(b); }
    const gap = .15 * Math.max(big(A2.getSize(new Vector3())), big(B2.getSize(new Vector3())));
    b.position.x += A2.max.x + gap - B2.min.x;
    b.position.z += A2.getCenter(new Vector3()).z - B2.getCenter(new Vector3()).z;
  }
  g.add(a, b);
  const all = boundsOf(g); a.position.x -= all.getCenter(mid).x; b.position.x -= mid.x;   // (the pair centred, on the ground)
  return g;
}

// rays onto a thing (where a crest sits, how flat a face is) go through a tree of each mesh's triangles (three-mesh-bvh,
// made once a geometry, kept while it lives, its triangles left in their order): the same hits as three's own test of
// every triangle, from a few dozen tests instead of thousands. A skinned or morphing mesh is tested as three does.
const TREES = new WeakMap(), treeOf = g => { let t = TREES.get(g); if (t === undefined) TREES.set(g, t = g.attributes?.position && !g.morphAttributes?.position?.length ? new MeshBVH(g, { indirect: true }) : null); return t; };
const ray = new Raycaster(), hitAt = (o, from, dir) => {
  ray.set(from, dir); const hits = [];
  o.traverse(m => {
    if (!m.layers.test(ray.layers)) return;
    const t = m.isMesh && !m.isSkinnedMesh && !m.isInstancedMesh && !m.isBatchedMesh && m.raycast === Mesh.prototype.raycast && m.geometry ? treeOf(m.geometry) : null;
    if (!t) { m.raycast(ray, hits); return; }
    const g = m.geometry, was = g.boundsTree; g.boundsTree = t; try { acceleratedRaycast.call(m, ray, hits); } finally { g.boundsTree = was; }
  });
  hits.sort((a, b) => a.distance - b.distance);   // (as three's intersectObject: nearest first)
  return hits.find(h => h.object.visible !== false);
}, hitOf = (o, from, dir) => hitAt(o, from, dir)?.point;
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
  // (and the parts like it beside it, as far forward: a wardrobe's two doors, not one)
  const most = [...count].sort((p, q) => q[1] - p[1])[0][0], mz = pct(hits.filter(h => h.object === most).map(h => h.point.z), .5);
  const like = m => m === most.material || (m?.name === most.material?.name && m?.userData?.recipe?.look?.colour === most.material?.userData?.recipe?.look?.colour);
  hits = hits.filter(h => h.object === most || (like(h.object.material) && Math.abs(h.point.z - mz) < .03 * s.z + .004));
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
// where a thing put on another sits: rays down over its top (a 9 x 9 grid), those that stop above a quarter of its
// height (not the floor between a table's legs) grouped by height (a twentieth of it apart); the group with most is its
// seat (a chair's or a sofa's seat, not its back; a table's top; a car's roof). at: its middle; span: how far it goes
// each way (x, z)
function seatOf(base, B) {
  const s = B.getSize(new Vector3()), down = new Vector3(0, -1, 0), n = 9, hits = [];
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
    const p = hitOf(base, new Vector3(B.min.x + s.x * (i + .5) / n, B.max.y + 1, B.min.z + s.z * (j + .5) / n), down);
    if (p && p.y > B.min.y + .25 * s.y) hits.push(p);
  }
  if (!hits.length) return { at: new Vector3(B.getCenter(mid).x, B.max.y, mid.z), span: new Vector3(s.x, 0, s.z) };
  const tol = .05 * s.y; let best = null;
  for (const h of hits) { const c = hits.filter(q => Math.abs(q.y - h.y) <= tol).length; if (!best || c > best.c || (c === best.c && h.y > best.y)) best = { c, y: h.y }; }
  const on = hits.filter(q => Math.abs(q.y - best.y) <= tol), xs = on.map(q => q.x), zs = on.map(q => q.z);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), z0 = Math.min(...zs), z1 = Math.max(...zs);
  return { at: new Vector3((x0 + x1) / 2, pct(on.map(q => q.y), .5), (z0 + z1) / 2), span: new Vector3(x1 - x0 + s.x / n, 0, z1 - z0 + s.z / n) };
}
// how high a thing of size s rests on a seat: on the highest of what is under its middle, and of nearly all of what is under
// the rest of it (rays down over where it goes), so it sits on a rock's top, not in it, and a cat on a sofa's seat
// that reaches the back a little is not lifted onto it
function restOf(base, seat, s) {
  const down = new Vector3(0, -1, 0), top = boundsOf(base).max.y + 1, ys = [], inner = [];
  for (let i = 0; i < 5; i++) for (let j = 0; j < 5; j++) {
    const p = hitOf(base, new Vector3(seat.at.x + s.x * (i / 4 - .5) * .9, top, seat.at.z + s.z * (j / 4 - .5) * .9), down);
    if (p) { ys.push(p.y); if (i > 0 && i < 4 && j > 0 && j < 4) inner.push(p.y); }
  }
  return Math.max(seat.at.y, ys.length ? pct(ys, .92) : -Infinity, inner.length ? Math.max(...inner) : -Infinity);
}
// a base that can be any size, so it grows to hold what is put on it (a dog on a rock); a table or a car does not
const GROWS = /\b(rock|rocks|boulder|stone|stump|log|crate|box|barrel|hay|haystack|hay bale|pedestal|plinth|block|cube|cushion|pillow|hill|mound|platform|tree stump|pile)\b/;
const nameOf = o => { const sp = o.userData?.generatedSpec || {}; return String(sp.thing || sp.kind || sp.name || ''); };
// the face a thing shows most, for an emblem: its front (+z), its side (+x) or its top (+y), by how much of each it
// covers; a front or a side wins over a top a little bigger (a mug's front), not over a cake's or a table's; a front
// over a side about as big (a crate's); a vehicle's side always (a car's door, not its roof)
function sideOf(a) {
  const c = coverOf(a);
  if (a.userData?.generatedSpec?.domain === 'vehicle') return c.side >= c.front ? 'side' : 'front';
  return c.top > 1.3 * Math.max(c.front, c.side) ? 'top' : c.side > 1.15 * c.front ? 'side' : 'front';
}
// how a crest goes on a face, from what the face is (the stuff under the middle of it):
//   - a shield's 'emblem' field: the field goes plain in its own colour and the crest raised in a heraldic tincture
//     (heraldry's rule: a metal on a colour, a colour on a metal)
//   - cloth (a flag, a banner, a shirt): printed, flat, dark on light or light on dark
//   - a blade (a long face of a flat thing): inlaid in gold, nearly flush, across all of its width, in a dark line (gold
//     alone on bright steel was too faint to see)
//   - wood (a crate, a barrel, a wardrobe): painted on a painted ground of its outline, as a crate's marks are, pale on
//     dark wood, over its braces too (raised gold on planks read as a dark smudge, half of it behind the braces; printed
//     straight on the planks it was torn by their gaps); not a wooden shield's, raised in gold as heraldry's
//   - metal: low relief in the other metal (gold on steel, dark on gold)
//   - anything else (wood, stone, paint, plastic): raised in gold, or dark iron on a gold face
// All but etched have a dark edge; relief and raised clear the face under them (its own colour, plain).
const CLOTH = /^(fabric|tarp|leather)$/, WOOD = /^(wood|planks|bark|plywood|cardboard)$/, METAL = /^(metal|rust|corrugated|galvanised|diamond|brushed|gunmetal)$/;
const metalOf = mt => { const r = mt?.userData?.recipe; if (!r) return (mt?.metalness ?? 0) > .5; const n = r.name || (r.graph?.heightBlend || r.graph?.blend)?.[0]?.recipe || ''; return METAL.test(n); };
function setting(a, face, blade) {
  const r = face.recipe || '', look = face.look || {}, l = face.colour ? new Color(face.colour).getHSL({}).l : .5, spec = a.userData?.generatedSpec || {};
  if (r === 'emblem') {
    const field = look.colour || '#25334a', fl = new Color(field).getHSL({}).l;
    return { kind: 'raised', field, crest: fl > .55 ? '#8e1b1b' : (look.emblem && Math.abs(new Color(look.emblem).getHSL({}).l - fl) > .3 ? look.emblem : '#d4a537'), enamel: fl > .55 };
  }
  if (CLOTH.test(r) || /^(flag|pirate flag|banner|t-shirt|trousers|cloak)$/.test(a.userData?.generatedSpec?.thing || '')) return { kind: 'printed', crest: l > .45 ? '#1c1c1f' : '#f2efe6' };
  if (blade) return { kind: 'etched', crest: '#c9a23e' };
  if (/cake/.test(spec.thing || '')) return { kind: 'printed', crest: l > .5 ? '#c8306a' : '#f8f2e8', fit: .42 };   // (piped on in icing between its rows of beads: raised gold on a cake was a black fish standing off it)
  if (WOOD.test(r) && !/shield/.test(spec.as || spec.thing || '')) return { kind: 'printed', crest: l > .45 ? '#1c1c1f' : '#ece3cc', over: true, clear: true, plate: l > .45 ? '#efe4c8' : '#2c2622' };
  if (face.metal) return { kind: 'relief', crest: contrast(face.colour), clear: true };
  return { kind: 'raised', crest: contrast(face.colour), clear: true };
}
const MATS = {};
// (no real surface detail on a crest's own stuff: the brushed metal's bumps, made for a sword or a car, stood out of a
// coin's crest as a jumble of dark shards: HD.reliefAuto, relief.js)
const flat = (col, metal, rough) => MATS[col + metal + rough] ||= (m => { m.userData.noRelief = true; return m; })(typeof document === 'undefined' || !metal ? new MeshStandardMaterial({ color: col, metalness: metal, roughness: rough }) : material('brushed', { colour: col }));
const contrast = col => { const c = new Color(col || '#888888'), hsl = c.getHSL({}); return hsl.h > .07 && hsl.h < .18 && hsl.s > .3 && hsl.l > .3 ? '#2b2d33' : '#d4a537'; };
const DEEP = { raised: .05, relief: .035, etched: .006, printed: .003 };   // (how deep each is, of its size)
const TURN = { top: [new Vector3(1, 0, 0), Math.PI / 2], side: [new Vector3(0, 1, 0), -Math.PI / 2] };
/**
 * A crest (a mask of gen-crests.js) on a thing's face: two thirds of it (.6 on a round thing: at half a helmet's cross was a small gold piece), its weight on the face's
 * middle, along a long face, bent to lie on it (a grid of rays from the front gives the face's height under each point),
 * as the face's setting says. side: 'front', 'side' or 'top' (the thing turned so that face looks out the front, then
 * the crest turned back with it). A Group named 'emblem'.
 */
function crestOn(a, side, mask, round) {
  const out = new Group(); out.name = 'emblem';
  const w = mask && weightOf(mask, CREST_GRID); if (!w) return out;
  const q0 = a.quaternion.clone(), p0 = a.position.clone(), turn = TURN[side] && new Quaternion().setFromAxisAngle(...TURN[side]);
  a.position.set(0, 0, 0); if (turn) a.quaternion.premultiply(turn); a.updateMatrixWorld(true);   // (worked out about its own middle, then put back)
  try {
    const A = boundsOf(a), face = faceOf(a, A), long = face.h > 2.5 * face.w || face.w > 2.5 * face.h, how = setting(a, face, long && !round);
    const along = how.kind === 'etched' && (face.h > face.w) !== (w.h > w.w), cw = along ? w.h : w.w, ch = along ? w.w : w.h, fit = how.fit ?? (how.kind === 'etched' ? .9 : !round ? .66 : .6);
    const k = Math.min(fit * face.w / cw, fit * face.h / ch), size = k * Math.max(w.w, w.h), depth = DEEP[how.kind] * size;
    // (the face's middle, or a little below or above it where the face is much flatter: on a backpack's pocket, not
    // bent over the pocket's top edge, where half a key went out of sight and left a '?')
    const bump = dy => { const zs = []; for (let i = 0; i < 5; i++) for (let j = 0; j < 5; j++) { const p = hitOf(a, new Vector3(face.at.x + k * cw * (i / 4 - .5), face.at.y + dy + k * ch * (j / 4 - .5), A.max.z + 1), new Vector3(0, 0, -1)); zs.push(p ? p.z : A.min.z); } return pct(zs, .9) - pct(zs, .1); };
    if (round && !along) { const r0 = bump(0), best = [-.18, .18].map(f => [f * face.h, bump(f * face.h)]).sort((p, q) => p[1] - q[1])[0]; if (best[1] < .5 * r0 && r0 > .15 * size) face.at.y += best[0]; }
    const L = crestLayers(mask, CREST_GRID, size, depth, { Shape, Path, ExtrudeGeometry, ShapeGeometry }, { field: how.clear && (how.plate || face.colour) ? undefined : 0 });
    const layers = [[L.field, 'emblem field', () => flat(how.plate || face.colour, face.metal && !how.plate ? .6 : 0, .6)], [L.edge, 'emblem edge', () => flat('#1d1b1a', 0, .7)],
      [L.crest, 'emblem', () => (how.kind === 'printed' ? flat(how.crest, 0, .85) : how.kind === 'etched' ? flat(how.crest, .6, .55) : how.enamel ? flat(how.crest, 0, .35) : flat(how.crest, 1, .3))]].filter(([geo]) => geo);
    const box = new Box3(), inner = new Box3();
    for (const [geo, name] of layers) { if (along) geo.rotateZ(Math.PI / 2); geo.translate(face.at.x, face.at.y, 0); geo.computeBoundingBox(); box.union(geo.boundingBox); if (name === 'emblem') inner.copy(geo.boundingBox); }
    // the face cleared: a small part standing out of it in the crest's way, wholly inside its ground and its middle under
    // the crest (a shield's boss, a stud, a handle in the middle of a lid) goes; a bigger one (a car's door) stays
    // (the face's height under the crest: the middle one of rays over it, not the one at its middle, a boss's top)
    const zs = [], back = new Vector3(0, 0, -1);
    for (let i = 0; i < 9; i++) for (let j = 0; j < 9; j++) { const p = hitOf(a, new Vector3(inner.min.x + (inner.max.x - inner.min.x) * (i + .5) / 9, inner.min.y + (inner.max.y - inner.min.y) * (j + .5) / 9, A.max.z + 1), back); if (p) zs.push(p.z); }
    const under = zs.length ? pct(zs, .5) : face.at.z, sA = A.getSize(new Vector3());
    const ground = (box.max.x - box.min.x) * (box.max.y - box.min.y), gone = [];
    a.traverseVisible(m => {
      if (!m.isMesh || m === face.mesh) return;
      const b = new Box3().setFromObject(m), s = b.getSize(new Vector3()), c = b.getCenter(new Vector3());
      if (b.min.x >= box.min.x && b.max.x <= box.max.x && b.min.y >= box.min.y && b.max.y <= box.max.y && inner.containsPoint(c.setZ(inner.min.z)) &&
        b.max.z > under + .5 * depth && s.x * s.y < Math.max(.25 * ground, .1 * face.w * face.h) && s.x * s.y * s.z < .03 * sA.x * sA.y * sA.z) gone.push(m);
    });
    for (const m of gone) m.removeFromParent();
    if (gone.length) a.updateMatrixWorld(true);
    // (it lies over what is left a little proud of the face, a band, a hoop; through what stands tall on it, a cake's candles)
    const height = heights(a, A, box.min.x, box.min.y, box.max.x - box.min.x, box.max.y - box.min.y, face.at.z, 1, how.over ? Infinity : under + Math.max(2 * depth, .02 * size)), lift = Math.max(.0005, .002 * size);
    layers.forEach(([geo, name, mat], i) => {
      if (height.range > .2 * depth) geo = layers[i][0] = fine(geo, height, Math.max(.25 * depth, .002 * size), size / 40, size / 10);   // (a face that is not flat: fine enough to lie on it, where it bends)
      const P = geo.attributes.position;   // (each layer a little over the one under it: the field on the face, the edge on it, the crest on top)
      for (let v = 0; v < P.count; v++) P.setZ(v, height(P.getX(v), P.getY(v)) + lift * (i + 1) + P.getZ(v));
      P.needsUpdate = true; geo.computeVertexNormals(); geo.computeBoundingSphere();
      const m = new Mesh(geo, mat()); m.name = name; m.castShadow = how.kind === 'raised' || how.kind === 'relief'; m.receiveShadow = true;
      out.add(m);
    });
    out.userData.crest = { side, setting: how.kind, size: +size.toFixed(3), face: [+face.w.toFixed(2), +face.h.toFixed(2)], recipe: face.recipe, ...(gone.length ? { cleared: gone.length } : {}) };
    // a shield's field made plain: its own field colour, so the crest is not lost in the pattern
    if (how.field && face.mesh) { const plain = flat(how.field, .2, .55), fm = face.mesh; fm.material = Array.isArray(fm.material) ? fm.material.map((mt, i) => (i === face.index ? plain : mt)) : plain; }
  } finally {
    a.quaternion.copy(q0); a.position.copy(p0); a.updateMatrixWorld(true);
    if (turn) out.quaternion.copy(turn).invert();
    out.position.copy(p0);
  }
  return out;
}
// the face's height (z) under any point of a grid over the emblem, by rays from the front; points the rays miss (past a
// blade's edge) take their nearest hit's; over: each point the highest of those that many round it (nothing pokes up
// between them); cap: no higher than that. The result's range: how far from flat the face is
function heights(a, A, x0, y0, sx, sy, z0, over = 0, cap = Infinity) {
  const G = 32, back = new Vector3(0, 0, -1), H = new Float32Array((G + 1) * (G + 1)).fill(NaN);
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
  let lo = Infinity, hi = -Infinity; for (let i = 0; i < H.length; i++) { const h = H[i] = Math.min(H[i], cap); lo = Math.min(lo, h); hi = Math.max(hi, h); }
  return Object.assign((x, y) => {
    const u = Math.max(0, Math.min(G - 1e-6, (x - x0) / sx * G)), v = Math.max(0, Math.min(G - 1e-6, (y - y0) / sy * G)), i = Math.floor(u), j = Math.floor(v), fu = u - i, fv = v - j;
    const h = (ii, jj) => H[jj * (G + 1) + ii];
    return (h(i, j) * (1 - fu) + h(i + 1, j) * fu) * (1 - fv) + (h(i, j + 1) * (1 - fu) + h(i + 1, j + 1) * fu) * fv;
  }, { range: hi - lo });
}
// a flat layer's triangles split where the face under it bends (an edge whose middle is off the face by more than tol, or
// longer than long), so it can lie on it: a cap of a few long triangles cut through a band, and splitting all of it
// made a crest of 17,000 triangles. The test is the edge's alone, so the two triangles on an edge split it alike (no cracks)
function fine(geo, height, tol, short, long) {
  const g = geo.index ? geo.toNonIndexed() : geo, P = g.attributes.position, U = g.attributes.uv, pos = [], uv = [], todo = [];
  for (let t = 0; t + 2 < P.count; t += 3) todo.push([0, 1, 2].map(k => [P.getX(t + k), P.getY(t + k), P.getZ(t + k), U ? U.getX(t + k) : 0, U ? U.getY(t + k) : 0]));
  const need = (p, q) => {
    const d = (p[0] - q[0]) ** 2 + (p[1] - q[1]) ** 2; if (d <= short * short) return 0; if (d > long * long) return d;
    const hp = height(p[0], p[1]), hq = height(q[0], q[1]);
    for (const t of [.25, .5, .75]) if (Math.abs(height(p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t) - hp - (hq - hp) * t) > tol) return d;
    return 0;
  };
  while (todo.length) {
    const tri = todo.pop(); let e = -1, m = 0;
    for (let k = 0; k < 3; k++) { const d = need(tri[k], tri[(k + 1) % 3]); if (d > m) { m = d; e = k; } }
    // (a triangle flat in x and y, a side wall's, splits its longest edge: split on a shorter one it can come back as itself)
    const [A, B, C] = tri;
    if (e >= 0 && Math.abs((B[0] - A[0]) * (C[1] - A[1]) - (C[0] - A[0]) * (B[1] - A[1])) < 1e-12) { e = 0; m = -1; for (let k = 0; k < 3; k++) { const p = tri[k], q = tri[(k + 1) % 3], d = (p[0] - q[0]) ** 2 + (p[1] - q[1]) ** 2; if (d > m) { m = d; e = k; } } }
    if (e < 0 || pos.length > 9e5) { for (const v of tri) { pos.push(v[0], v[1], v[2]); uv.push(v[3], v[4]); } continue; }
    const p = tri[e], q = tri[(e + 1) % 3], r = tri[(e + 2) % 3], mid = p.map((x, i) => (x + q[i]) / 2);
    todo.push([p, mid, r], [mid, q, r]);
  }
  const out = new BufferGeometry();
  out.setAttribute('position', new Float32BufferAttribute(pos, 3)); out.setAttribute('uv', new Float32BufferAttribute(uv, 2));
  if (g !== geo) g.dispose(); geo.dispose();
  return out;
}

/**
 * Puts a prompt's changes (changesOf) on a built thing: its size, spikes, a glow (its own colours lit, and a halo in
 * c.colour round it), a shine (smooth, clear-coated), fire (flames on what faces up, an orange halo) and a haunted pall
 * (drained and cold, a faint ghostly halo). Returns the thing. Its userData says what a game may light or set off: glow
 * ({ colour }), fire (true).
 */
export function change(obj, c) {
  if (!c) return obj;
  const [x, y, z] = c.scale;
  let sx = x, sz = z;
  if (c.long !== 1) { const s = boundsOf(obj).getSize(size); if (s.x >= s.z) sx *= c.long; else sz *= c.long; }
  if (sx !== 1 || y !== 1 || sz !== 1) obj.scale.set(obj.scale.x * sx, obj.scale.y * y, obj.scale.z * sz);
  // a look that builds it again first (blocks, a few flat faces), then a break, so what follows lands on the new shape
  if (c.style === 'voxel' || c.style === 'pixel' || c.style === 'bricks') blocks(obj, c.style);
  else if (c.style === 'lowpoly' || c.style === 'paper') lowPoly(obj);
  if (c.broken && obj.userData.generatedSpec?.domain !== 'tree') snap(obj);
  if (c.spikes) spikes(obj);
  const small = c.style === 'robot' ? smallestOf(obj) : null;   // (a robot's smallest part is lit: its eye, its lamp)
  if (c.glow || c.shine || c.haunted || c.style || c.wear === true) obj.traverse(m => {
    if (!m.isMesh || m.userData.spikes || m.userData.flames) return;
    const list = Array.isArray(m.material) ? m.material : [m.material];
    const next = list.map(mat => {
      if (!mat || !mat.isMaterial) return mat;
      const n = c.shine > 0 && mat.isMeshStandardMaterial && !mat.isMeshPhysicalMaterial ? physicalOf(mat) : copyOf(mat);
      if (c.glow) {   // (lit by its own colours, strongly enough to read without bloom; bloom takes it further)
        if (n.map && 'emissiveMap' in n) { n.emissiveMap = n.map; n.emissive?.set('#ffffff'); n.emissiveIntensity = 1.25; }
        else { n.emissive?.copy(n.color || n.emissive); n.emissiveIntensity = 1; }
      }   // (fire leaves its colours alone: an orange tint turned a dark green car tan; its flames and their halo show it)
      if (c.shine > 0) {   // (one smooth roughness all over, its pattern's rough patches gone, under a clear coat)
        n.roughnessMap = null; n.roughness = .06; n.envMapIntensity = 2.2;
        if ('clearcoat' in n) { n.clearcoat = 1; n.clearcoatRoughness = .03; n.ior = 2.2; if (!(n.metalness > .5)) n.color.multiplyScalar(.85); }   // (a dielectric reflects more, its colour a little deeper under it)
        if (n.userData?.gsGpu === 'recipe') delete n.userData.gsGpu;   // (WebGPU: no close-up recipe putting its roughness back)
      }
      if (c.shine < 0) { n.roughness = 1; n.metalness = Math.min(n.metalness ?? 0, .1); }
      if (c.haunted && n.color) retint(n, col => greyer(col, .4, .9).multiply(PALL));
      else if (c.wear === true && n.color && !(n.emissiveIntensity > .5 && n.emissive?.getHex())) aged(n, c.ancient);   // (old shows on any stuff, not only on paint that chips)
      if (c.style && !c.styleNamed) restyle(n, c.style, small === mat);   // (a style in the thing's own name keeps its colours: styleNamed)
      return n;
    });
    m.material = Array.isArray(m.material) ? next : next[0];
  });
  const dom = obj.userData.generatedSpec?.domain;
  if (c.snow && dom !== 'tree') snowCap(obj);   // (a tree's: frosted leaves)
  if (c.fire) { flames(obj); halo(obj, HOT, 1.05, .45); obj.userData.fire = true; }
  if (c.glow) { halo(obj, vivid(c.colour || '#ffe2a0'), 1, .55); obj.userData.glow = { colour: '#' + new Color(c.colour || '#ffe2a0').getHexString() }; }
  else if (c.haunted) halo(obj, GHOST, 1.15, .3);
  if (!c.glow && !c.styleNamed && STYLE_HALO[c.style]) halo(obj, ...STYLE_HALO[c.style]);   // (no halo for a style in its name: a magic staff is not made bigger)
  if (c.style === 'cartoon') outline(obj);
  if (c.style === 'frozen') { if (!c.snow && dom !== 'tree') snowCap(obj); icicles(obj); }   // (frost on what faces up, icicles hanging under)
  if (STYLE_SPARKLE[c.style]) sparkles(obj, STYLE_SPARKLE[c.style]);
  return obj;
}
// a glow's colour at its most vivid (a pale crust glows gold, not grey-white)
const vivid = col => { const h = { h: 0, s: 0, l: 0 }; new Color(col).getHSL(h); return new Color().setHSL(h.h, Math.max(h.s, .85), Math.min(Math.max(h.l, .55), .65)); };
const DUST = new Color('#8a8070'), HOT = '#ff6a1c', FLAME_CORE = '#ffd65a', GHOST = '#a8f0d0', PALL = new Color(.6, .62, .68), RUST = new Color('#7a4a2a'), VERDIGRIS = new Color('#5aa088'), MOSS = new Color('#5e6a44');
// a colour with less of its colour and light (s, l: how much of each is kept)
const _hsl = { h: 0, s: 0, l: 0 }, greyer = (col, s, l) => { col.getHSL(_hsl); return col.setHSL(_hsl.h, _hsl.s * s, _hsl.l * l); };
// old: faded and duller, its metal browned with rust; ancient: older still, its metal green with verdigris, the rest mossy
function aged(n, ancient) {
  if (!n.color) return;
  const metal = n.metalness > .5;
  retint(n, col => { greyer(col, ancient ? .5 : .5, ancient ? .8 : .74); if (!metal && !ancient) col.lerp(DUST, .2); return metal ? col.lerp(ancient ? VERDIGRIS : RUST, ancient ? .42 : .35) : ancient ? col.lerp(MOSS, .22) : col; });
  if (metal) n.metalness = ancient ? .35 : .6;
  n.roughness = Math.min(1, Math.max(n.roughness ?? .5, metal ? .6 : .5) + .15);
}
// the material on the fewest triangles, when there are a few and it is a small share of the thing (else null)
function smallestOf(obj) {
  const n = new Map(); let all = 0;
  obj.traverse(m => {
    if (!m.isMesh || !m.geometry?.attributes?.position || m.userData.spikes || m.userData.flames) return;
    const g = m.geometry, total = g.index ? g.index.count : g.attributes.position.count, groups = g.groups.length ? g.groups : [{ count: total, materialIndex: 0 }];
    for (const gr of groups) { const mat = Array.isArray(m.material) ? m.material[gr.materialIndex] : m.material; if (mat) { n.set(mat, (n.get(mat) || 0) + gr.count); all += gr.count; } }
  });
  if (n.size < 2) return null;
  const [mat, k] = [...n].sort((a, b) => a[1] - b[1])[0];
  return k < all * .25 ? mat : null;
}
// a material's copy; three's clone() copies userData through JSON, which a WebGPU near twin's link to its material (circular) breaks
function copyOf(mat) {
  const ud = mat.userData; mat.userData = {};
  let n; try { n = mat.clone(); } finally { mat.userData = ud; }
  n.userData = { ...ud }; delete n.userData.gsNear; delete n.userData.gsNearDist;
  return lookCopy(mat, n);   // (a leaf's sway and its WebGPU settings too)
}
// a standard material as a physical one (it can take a clear coat), its maps and numbers kept
const STANDARD = ['name', 'color', 'map', 'lightMap', 'lightMapIntensity', 'aoMap', 'aoMapIntensity', 'emissive', 'emissiveIntensity', 'emissiveMap', 'bumpMap',
  'bumpScale', 'normalMap', 'normalMapType', 'normalScale', 'displacementMap', 'displacementScale', 'displacementBias', 'roughness', 'roughnessMap', 'metalness',
  'metalnessMap', 'alphaMap', 'envMap', 'envMapIntensity', 'flatShading', 'fog', 'vertexColors', 'transparent', 'opacity', 'side', 'alphaTest', 'depthWrite', 'depthTest'];
function physicalOf(mat) {
  const p = new MeshPhysicalMaterial();
  for (const k of STANDARD) { const v = mat[k]; if (v === undefined || v === null && p[k] === undefined) continue; if (v && (v.isColor || v.isVector2)) p[k].copy(v); else p[k] = v; }
  p.userData = { ...mat.userData }; delete p.userData.gsNear; delete p.userData.gsNearDist;
  return lookCopy(mat, p);
}
// a soft round light round a thing, as a picture always facing the camera (drawn in code): what reads as a glow in any
// scene, bloom or not. Behind the thing where it covers it, so only the light round its edges shows
let HALO = null; const _eye = new Vector3(), _at = new Vector3(), _dir = new Vector3();
function haloMap() {
  if (HALO || typeof document === 'undefined') return HALO;   // (no page, no picture: kit tests)
  const cv = document.createElement('canvas'); cv.width = cv.height = 64;
  const x = cv.getContext('2d', { willReadFrequently: true }), g = x.createRadialGradient(32, 32, 0, 32, 32, 32);
  for (const [at, a] of [[0, 1], [.25, .4], [.5, .07], [.75, .015], [1, 0]]) g.addColorStop(at, `rgba(255,255,255,${a})`);
  x.fillStyle = g; x.fillRect(0, 0, 64, 64);
  HALO = new CanvasTexture(cv); HALO.colorSpace = SRGBColorSpace;
  return HALO;
}
function halo(obj, colour, k = 1, opacity = .5) {
  const map = haloMap(), bb = boundsOf(obj); if (!map || bb.isEmpty()) return;
  const inv = obj.matrixWorld.clone().invert(), s = bb.getSize(new Vector3()), across = Math.max(s.x, s.z);
  const sp = new Sprite(new SpriteMaterial({ map, color: new Color(colour), transparent: true, opacity, blending: AdditiveBlending, depthWrite: false }));
  const mid0 = bb.getCenter(new Vector3()).applyMatrix4(inv), back = s.length() * .5;
  sp.position.copy(mid0);
  sp.scale.set((across * 1.25 + s.y * .1) * k / obj.scale.x, (s.y * 1.12 + across * .2) * k / obj.scale.y, 1);   // (round a sword long and thin, round a ball round: close round it, a little past its edges)
  sp.name = 'glow'; sp.userData.glow = true; sp.renderOrder = 2; sp.raycast = () => {};   // (never what a game's ray hits)
  // (each time it is drawn, stood behind the thing as the camera sees it, level, not down into the ground: a flat sign's
  // halo never cuts through its face)
  sp.onBeforeRender = (r, scene, cam) => {
    cam.getWorldPosition(_eye); obj.localToWorld(_at.copy(mid0)); _dir.subVectors(_at, _eye).setY(0);
    if (_dir.lengthSq() > 1e-8) _at.addScaledVector(_dir.normalize(), back);
    sp.position.copy(obj.worldToLocal(_at)); sp.updateMatrixWorld();
  };
  obj.add(sp);
}
// flames standing up from what faces out or up on its biggest part, above its lower third (a sword's blade, a barrel's
// top, a car's roof): each a flame spun round, orange round a yellow core, drawn added to what is behind (unlit)
const FLAME = [[0, 0], [.3, .1], [.4, .3], [.34, .52], [.2, .75], [.07, .92], [0, 1]];
function flames(obj, count = 12) {
  obj.updateMatrixWorld(true);
  const meshes = []; obj.traverseVisible(m => { if (m.isMesh && m.geometry?.attributes?.position && !m.isSkinnedMesh && !m.userData.spikes && !m.userData.flames) meshes.push(m); });
  if (!meshes.length) return;
  const inv = obj.matrixWorld.clone().invert(), bb = boundsOf(obj), s = bb.getSize(new Vector3()), big = Math.max(s.x, s.y, s.z), lo = bb.min.y + s.y * .3;
  const host = hostOf(meshes), sampler = new MeshSurfaceSampler(host).build(), nm = new Matrix4().copy(host.matrixWorld).invert().transpose();
  let rnd = 0x51ed270b; sampler.setRandomGenerator(() => ((rnd = Math.imul(rnd ^ (rnd >>> 15), 0x2c1b3c6d) >>> 0) / 4294967296));
  const outer = [], core = [], sc = new Vector3(1 / obj.scale.x, 1 / obj.scale.y, 1 / obj.scale.z);
  for (let tries = 0; outer.length < count && tries < count * 10; tries++) {
    sampler.sample(P, N); P.applyMatrix4(host.matrixWorld); N.transformDirection(nm);
    if (N.y < -.2 || P.y < lo) continue;
    const h = big * (.12 + .08 * ((outer.length * 7) % 5) / 4), r = h * .42;
    const lean = new Vector3(N.x * .35, 1, N.z * .35).normalize(); Q.setFromUnitVectors(UP, lean);
    const at = P.clone().applyMatrix4(inv);
    for (const [list, k, lift] of [[outer, 1, 0], [core, .55, .05]]) {
      const g = new LatheGeometry(FLAME.map(([fr, fy]) => new Vector2(fr * r * k, fy * h * k)), 7);
      g.translate(0, -h * (.15 - lift), 0); M4.compose(at, Q, S.copy(sc)); g.applyMatrix4(M4);
      list.push(g.index ? g.toNonIndexed() : g);
    }
  }
  for (const [list, colour, opacity, name] of [[outer, HOT, .8, 'flames'], [core, FLAME_CORE, .9, 'flame core']]) {
    if (!list.length) continue;
    const geo = mergeGeometries(list); list.forEach(g => g.dispose());
    const mesh = new Mesh(geo, new MeshBasicMaterial({ color: colour, transparent: true, opacity, blending: AdditiveBlending, depthWrite: false }));
    mesh.name = name; mesh.userData.flames = true; mesh.castShadow = false; mesh.receiveShadow = false; mesh.renderOrder = 1;
    obj.add(mesh);
  }
}
// snow lying on a thing: a layer over every face that looks up (a car's roof and bonnet, a slide, a pan's rim), a little
// above it, made of snow; whatever the thing is made of (metal under vertex colours only looked brighter, not snowy)
function snowCap(obj) {
  obj.updateMatrixWorld(true);
  const meshes = []; obj.traverseVisible(m => { if (m.isMesh && m.geometry?.attributes?.position && !m.isSkinnedMesh && !m.userData.flames && !m.userData.spikes && !m.userData.snow) meshes.push(m); });
  const bb = boundsOf(obj), lift = bb.getSize(new Vector3()).length() * .006, inv = obj.matrixWorld.clone().invert(), pos = [], A = new Vector3(), B = new Vector3(), C = new Vector3(), F = new Vector3();
  for (const m of meshes) {
    const g = m.geometry, p = g.attributes.position, idx = g.index, n = idx ? idx.count : p.count;
    for (let i = 0; i + 2 < n; i += 3) {
      A.fromBufferAttribute(p, idx ? idx.getX(i) : i).applyMatrix4(m.matrixWorld); B.fromBufferAttribute(p, idx ? idx.getX(i + 1) : i + 1).applyMatrix4(m.matrixWorld); C.fromBufferAttribute(p, idx ? idx.getX(i + 2) : i + 2).applyMatrix4(m.matrixWorld);
      F.subVectors(B, A).cross(_dir.subVectors(C, A)); const l = F.length(); if (l < 1e-12 || F.y / l < .55) continue;
      if (m.matrixWorld.determinant() < 0) { const t = B.clone(); B.copy(C); C.copy(t); }
      for (const V of [A, B, C]) { V.y += lift; V.applyMatrix4(inv); pos.push(V.x, V.y, V.z); }
    }
  }
  if (!pos.length) return;
  const geo = new BufferGeometry(); geo.setAttribute('position', new Float32BufferAttribute(pos, 3)); geo.computeVertexNormals();
  const uv = []; for (let i = 0; i < pos.length; i += 3) uv.push(pos[i] * 4, pos[i + 2] * 4); geo.setAttribute('uv', new Float32BufferAttribute(uv, 2));   // (laid on from above, four times a metre)
  const mesh = new Mesh(geo, typeof document === 'undefined' ? new MeshStandardMaterial({ color: '#f2f5f8', roughness: .85 }) : material('snow'));
  mesh.name = 'snow'; mesh.userData.snow = true; mesh.castShadow = false; mesh.receiveShadow = true;
  obj.add(mesh);
}
// icicles hanging from what faces down or out on a thing's upper three quarters (an apple's lower slopes, a sword's guard, a
// roof's eaves): thin cones of clear ice, longer and shorter
function icicles(obj, count = 16) {
  obj.updateMatrixWorld(true);
  const meshes = []; obj.traverseVisible(m => { if (m.isMesh && m.geometry?.attributes?.position && !m.isSkinnedMesh && !m.userData.flames && !m.userData.spikes && !m.userData.snow && !m.userData.ice) meshes.push(m); });
  if (!meshes.length) return;
  const inv = obj.matrixWorld.clone().invert(), bb = boundsOf(obj), s = bb.getSize(new Vector3()), big = Math.max(s.x, s.y, s.z), lo = bb.min.y + s.y * .25;
  const host = hostOf(meshes), sampler = new MeshSurfaceSampler(host).build(), nm = new Matrix4().copy(host.matrixWorld).invert().transpose();
  let rnd = 0x1ce1c1e5; sampler.setRandomGenerator(() => ((rnd = Math.imul(rnd ^ (rnd >>> 15), 0x2c1b3c6d) >>> 0) / 4294967296));
  const cones = [], sc = new Vector3(1 / obj.scale.x, 1 / obj.scale.y, 1 / obj.scale.z), DOWN = new Vector3(0, -1, 0);
  for (let tries = 0; cones.length < count && tries < count * 12; tries++) {
    sampler.sample(P, N); P.applyMatrix4(host.matrixWorld); N.transformDirection(nm);
    if (N.y > .1 || P.y < lo) continue;
    const h = big * (.08 + .09 * ((cones.length * 5) % 7) / 6), r = h * .17;
    const g = new ConeGeometry(r, h, 6, 1); g.translate(0, h / 2 - r, 0); Q.setFromUnitVectors(UP, DOWN);
    M4.compose(P.clone().applyMatrix4(inv), Q, S.copy(sc)); g.applyMatrix4(M4); cones.push(g.index ? g.toNonIndexed() : g);
  }
  if (!cones.length) return;
  const geo = mergeGeometries(cones); cones.forEach(c => c.dispose());
  const mesh = new Mesh(geo, new MeshStandardMaterial({ color: '#d8eefa', roughness: .06, metalness: 0, transparent: true, opacity: .9, emissive: '#8ac8e8', emissiveIntensity: .18 }));
  mesh.name = 'icicles'; mesh.userData.ice = true; mesh.castShadow = false; mesh.receiveShadow = false;
  obj.add(mesh);
}
// sparkles floating round a thing (a magic, an enchanted, a legendary one): little four-pointed stars on a shell a little
// way out from it, unlit and added to what is behind; kept out of every later change, as flames are (userData.flames)
function sparkles(obj, colour, count = 18) {
  const bb = boundsOf(obj); if (bb.isEmpty()) return;
  const inv = obj.matrixWorld.clone().invert(), s = bb.getSize(new Vector3()), c = bb.getCenter(new Vector3()), big = Math.max(s.x, s.y, s.z), stars = [];
  for (let i = 0; i < count; i++) {
    const y = 1 - (i + .5) / count * 2, r = Math.sqrt(Math.max(0, 1 - y * y)), a = i * 2.39996, k = .62 + .18 * ((i * 7) % 5) / 4, z = big * (.018 + .014 * ((i * 3) % 4) / 3);
    const at = new Vector3(c.x + Math.cos(a) * r * (s.x * .5 + big * .12) * k * 1.3, c.y + y * (s.y * .5 + big * .1) * k * 1.15, c.z + Math.sin(a) * r * (s.z * .5 + big * .12) * k * 1.3);
    if (at.y < bb.min.y + z) continue;   // (none in the ground)
    for (const [sx, sy] of [[.28, 1], [1, .28]]) { const g = new OctahedronGeometry(z, 0); g.scale(sx, sy, .28); M4.compose(at.clone().applyMatrix4(inv), Q.identity(), S.set(1 / obj.scale.x, 1 / obj.scale.y, 1 / obj.scale.z)); g.applyMatrix4(M4); stars.push(g); }
  }
  if (!stars.length) return;
  const geo = mergeGeometries(stars); stars.forEach(g => g.dispose());
  const mesh = new Mesh(geo, new MeshBasicMaterial({ color: colour, transparent: true, opacity: .95, blending: AdditiveBlending, depthWrite: false }));
  mesh.name = 'sparkles'; mesh.userData.flames = true; mesh.userData.sparkles = true; mesh.castShadow = false; mesh.receiveShadow = false; mesh.renderOrder = 1; mesh.raycast = () => {};
  obj.add(mesh);
}
// the biggest part of a thing by its surface (a sword's blade, a car's body)
function hostOf(meshes) {
  const area = m => { const g = m.geometry, p = g.attributes.position, idx = g.index, n = idx ? idx.count : p.count; let a = 0; const A = new Vector3(), B = new Vector3(), C = new Vector3();
    for (let i = 0; i + 2 < n; i += 3) { A.fromBufferAttribute(p, idx ? idx.getX(i) : i); B.fromBufferAttribute(p, idx ? idx.getX(i + 1) : i + 1); C.fromBufferAttribute(p, idx ? idx.getX(i + 2) : i + 2); a += B.sub(A).cross(C.sub(A)).length(); } return a; };
  return meshes.map(m => [m, area(m) * Math.abs(m.matrixWorld.determinant()) ** (2 / 3)]).sort((p, q) => q[1] - p[1])[0][0];
}

// spikes all over it: cones on its surface where it faces out and up or sideways (none on its underside), sized by it
const UP = new Vector3(0, 1, 0), Q = new Quaternion(), P = new Vector3(), N = new Vector3(), S = new Vector3(), M4 = new Matrix4();
function spikes(obj, count = 28) {
  obj.updateMatrixWorld(true);
  const inv = obj.matrixWorld.clone().invert(), meshes = [];
  obj.traverseVisible(m => { if (m.isMesh && m.geometry?.attributes?.position && !m.isSkinnedMesh && !m.userData.spikes) meshes.push(m); });
  if (!meshes.length) return;
  const bb = boundsOf(obj), big = Math.max(...bb.getSize(size).toArray()) / Math.max(1e-4, Math.max(obj.scale.x, obj.scale.y, obj.scale.z));
  const host = hostOf(meshes);   // (the biggest part carries them: a sword's blade, a car's body)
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

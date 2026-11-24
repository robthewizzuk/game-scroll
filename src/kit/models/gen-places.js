// Small places made of several things (gs.models.generate): 'a campsite' is a tent, a campfire, logs to sit on round it,
// a lantern and a backpack; 'a market stall' a stall with crates of fruit, sacks and a barrel; 'a haunted house' the
// house with a dead tree, pumpkins, a coffin and a ghost. Each part is made by generate() from its own words, so every
// builder, crest and word works in it, and the words before the place go on its parts ('a snowy campsite': snow on each;
// a colour or a pattern on the first only: 'a red market stall'). A seed moves them a little and leaves out some of the
// optional ones; same: true keeps them where the table has them. Kit use only.
import { Box3, Group, Vector3 } from 'three';

// part: [words, where]. where: { ang (degrees round what it is near, 0 in front, 90 to the right), near (the part it is
// by: 0 the first), gap (metres more), face ('in': turned to what it is near, 'out', or degrees), opt (left out by some
// seeds), on (stands on that part instead: a pile of apples on a crate), size (metres across: a palm on a beach 4.5, not
// its own 11; a pumpkin by a haunted house .7, or it is lost beside a house) }
export const PLACES = {
  campsite: { names: ['campsite', 'camp site', 'campground', 'camping spot', 'camp'], parts: [
    ['a tent', {}],
    ['a campfire', { ang: 0, gap: .6 }],
    ['a log', { near: 1, ang: -80, face: 'in', gap: .2 }],
    ['a log', { near: 1, ang: 80, face: 'in', gap: .2 }],
    ['a stump', { near: 1, ang: 160, gap: .2, opt: true }],
    ['a lantern', { ang: 70, gap: .1, size: .45 }],
    ['a backpack', { ang: -60, gap: .1 }],
    ['a canoe', { ang: 120, gap: .4, opt: true }],
    ['a fishing rod', { near: 7, ang: 0, gap: .1, opt: true }],
  ] },
  market: { names: ['market stall', 'market', 'marketplace', 'market place', 'fruit stall', 'fruit and veg stall'], parts: [
    ['a market stall', {}],
    ['a crate', { ang: 35, gap: .15 }],
    ['a pile of apples', { on: 1 }],
    ['a crate', { ang: -35, gap: .15 }],
    ['a pile of oranges', { on: 3 }],
    ['a barrel', { ang: 80, gap: .2 }],
    ['a sack', { ang: -80, gap: .15 }],
    ['a basket', { near: 5, ang: 40, gap: .1, opt: true }],
    ['a sack', { near: 6, ang: -40, gap: .05, opt: true }],
  ] },
  haunted: { names: ['haunted house', 'haunted mansion', 'spooky house', 'haunted manor'], parts: [
    ['a haunted house', {}],
    ['a haunted oak', { ang: 55, gap: .6, size: 7 }],
    ['a jack o lantern', { ang: -20, gap: .6, size: .7 }],
    ['a jack o lantern', { near: 2, ang: -70, gap: .1, size: .55, opt: true }],
    ['a coffin', { ang: -60, gap: .8, face: 30 }],
    ['a ghost', { ang: 15, gap: 1, size: 1.8 }],
    ['a skull', { near: 4, ang: 20, gap: .1, size: .4, opt: true }],
    ['an old fence', { ang: 95, gap: .3, opt: true }],
  ] },
  picnic: { names: ['picnic', 'picnic blanket', 'picnic spot'], parts: [
    ['a red gingham rug', {}],
    ['a basket', { at: [-.45, -.3] }],
    ['a sandwich', { at: [.1, .05] }],
    ['an apple', { at: [.35, -.25] }],
    ['a bottle', { at: [-.1, -.35] }],
    ['a cup', { at: [.4, .3], opt: true }],
    ['a cake', { at: [-.35, .3], opt: true }],
  ] },
  farm: { names: ['farmyard', 'farm yard', 'farm', 'farmstead'], parts: [
    ['a barn', {}],
    ['a tractor', { ang: 50, gap: 1.5 }],
    ['a hay bale', { ang: -30, gap: .8 }],
    ['a hay bale', { near: 2, ang: -90, gap: .1, opt: true }],
    ['a trough', { ang: 5, gap: 2 }],
    ['a cow', { near: 4, ang: -60, gap: .4, face: 'in' }],
    ['a sheep', { near: 4, ang: 70, gap: .3, face: 'in', opt: true }],
    ['a chicken coop', { ang: -75, gap: 1 }],
    ['a scarecrow', { ang: 95, gap: 2.5, opt: true }],
  ] },
  playground: { names: ['playground', 'play park', 'play area', 'park'], parts: [
    ['a slide', {}],
    ['a swing', { ang: 75, gap: 1.2 }],
    ['a bench', { ang: -10, gap: 2.2, face: 180 }],
    ['a ball', { ang: 25, gap: .8, size: .4 }],
    ['a bin', { near: 2, ang: 90, gap: .2, opt: true }],
    ['a trampoline', { ang: -75, gap: 1.2, opt: true }],
  ] },
  beach: { names: ['beach', 'beach scene', 'seaside', 'beach spot'], parts: [
    ['a beach umbrella', { size: 2.2 }],
    ['a beach ball', { ang: 40, gap: .4, size: .6 }],
    ['a sandcastle', { ang: -30, gap: .5 }],
    ['a surfboard', { ang: 110, gap: .4 }],
    ['a starfish', { near: 2, ang: 60, gap: .1 }],
    ['a seashell', { near: 2, ang: -70, gap: .1, opt: true }],
    ['a life ring', { ang: -100, gap: .3, opt: true }],
    ['a palm tree', { ang: 170, gap: .6, size: 4.5, opt: true }],
  ] },
  pirate: { names: ['pirate camp', 'pirate cove', 'treasure island', 'pirate hideout', 'treasure hoard'], parts: [
    ['a chest', {}],
    ['a sack of gold', { ang: 40, gap: .15 }],
    ['a pile of coins', { ang: -35, gap: .15 }],
    ['a skull', { near: 2, ang: -60, gap: .05 }],
    ['a pirate flag', { ang: 160, gap: .5 }],
    ['a cannon', { ang: 85, gap: .8 }],
    ['a barrel', { ang: -90, gap: .4 }],
    ['a treasure map', { ang: 5, gap: .4, opt: true }],
    ['a palm tree', { ang: -150, gap: .6, size: 4.5, opt: true }],
  ] },
  forge: { names: ['blacksmith', 'blacksmiths', 'blacksmith forge', 'smithy', 'forge', 'workshop'], parts: [
    ['an anvil', {}],
    ['a campfire', { ang: 150, gap: .5 }],
    ['a war hammer', { near: 0, ang: 60, gap: .1 }],
    ['a bucket', { ang: -50, gap: .3 }],
    ['a barrel', { ang: -110, gap: .4 }],
    ['a sword', { ang: 95, gap: .5 }],
    ['a torch', { ang: 200, gap: .6, opt: true }],
    ['a crate', { ang: -150, gap: .4, opt: true }],
  ] },
  graveyard: { names: ['graveyard', 'cemetery', 'churchyard', 'graves'], parts: [
    ['a haunted oak', { size: 5 }],
    ['a gravestone', { ang: -30, gap: .5, size: 1 }],
    ['a gravestone', { ang: 20, gap: .7, size: 1 }],
    ['a gravestone', { ang: 60, gap: 1, size: .9, opt: true }],
    ['a coffin', { ang: -70, gap: 1, face: 20 }],
    ['a skull', { near: 1, ang: 40, gap: .1, size: .35 }],
    ['an old fence', { ang: 180, gap: .2 }],
    ['a lantern', { near: 2, ang: 70, gap: .1, size: .5, opt: true }],
  ] },
  winter: { names: ['winter camp', 'snow camp', 'snowy camp', 'arctic camp', 'igloo camp'], parts: [
    ['an igloo', {}],
    ['a snowman', { ang: 40, gap: .8 }],
    ['a sled', { ang: -40, gap: .6 }],
    ['a penguin', { ang: 10, gap: .8 }],
    ['skis', { near: 2, ang: -80, gap: .15, opt: true }],
    ['a snowy pine', { ang: 110, gap: .5, size: 4.5 }],
    ['a snowy pine', { ang: -120, gap: .5, size: 3.8, opt: true }],
  ] },
  garden: { names: ['garden', 'back garden', 'vegetable garden', 'allotment'], parts: [
    ['a shed', {}],
    ['a wheelbarrow', { ang: 45, gap: .6 }],
    ['a watering can', { ang: -25, gap: .5 }],
    ['a sunflower', { ang: 85, gap: .3 }],
    ['a sunflower', { near: 3, ang: 0, gap: .05, opt: true }],
    ['a potted plant', { near: 2, ang: -70, gap: .1 }],
    ['a birdhouse', { ang: -85, gap: .5, opt: true }],
    ['a garden fork', { near: 1, ang: 60, gap: .1, opt: true }],
  ] },
};
const PLACE_NAMES = Object.entries(PLACES).flatMap(([key, p]) => p.names.map(n => [n, key])).sort((a, b) => b[0].length - a[0].length);
const COLOUR_LEAD = /^(?:the|an?|some|my|your|our)\s+/;

/**
 * The place a prompt names, by its last words ('a snowy campsite'): { key, name, mods (the words before it: 'snowy'),
 * parts }, or null. A place said with something else ('a campsite made of lego', 'a tent and a campsite') is not one here.
 */
export function placeOf(text) {
  const t = String(text || '').toLowerCase().replace(/[^a-z ]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (!t || /\b(made|built|carved|with|and|on|under|beside|next)\b/.test(t)) return null;
  for (const [n, key] of PLACE_NAMES) {
    if (t === n || t.endsWith(' ' + n)) {
      const mods = t.slice(0, t.length - n.length).trim().replace(COLOUR_LEAD, '').replace(/^(?:an?|the)$/, '');
      return { key, name: n, mods, parts: PLACES[key].parts };
    }
  }
  return null;
}

// a seeded 0..1
function rnd(seed) { let a = (seed * 2654435761) >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
/** Which parts a seed keeps (an optional one about two times in three; none left out with same: true). */
export function partsKept(place, o = {}) {
  const r = rnd((Number(o.seed ?? 1) | 0) + 77);
  const kept = place.parts.map(([, w]) => !w.opt || o.same || r() < .67);
  place.parts.forEach(([, w], i) => { const by = w.on ?? w.near; if (by !== undefined && !kept[by]) kept[i] = false; });   // (a fishing rod by a canoe left out goes too)
  return kept;
}

const _b = new Box3(), _s = new Vector3(), _c = new Vector3();
const footOf = obj => { obj.updateMatrixWorld(true); _b.setFromObject(obj); _b.getSize(_s); return { r: Math.max(_s.x, _s.z) / 2, h: _s.y }; };
const put = (obj, x, z) => { obj.updateMatrixWorld(true); _b.setFromObject(obj); _b.getCenter(_c); obj.position.x += x - _c.x; obj.position.z += z - _c.z; obj.position.y -= _b.min.y; };

/**
 * The made parts laid out as the table says: a Group on y = 0 with its first part in the middle. made[i] is the part's
 * object, or null when left out; `together(base, thing, 'on')` (gen-change.js) stands a part on another.
 */
export function layPlace(place, made, together, o = {}) {
  const r = rnd((Number(o.seed ?? 1) | 0) + 131), jig = o.same ? () => 0 : () => r() - .5;
  const parts = place.parts, at = [], foot = [], g = new Group();
  g.name = 'models:place';
  // (one on another first: the base becomes the two together)
  const objs = made.slice();
  parts.forEach(([, w], i) => { if (w.on !== undefined && objs[i] && objs[w.on]) { objs[w.on] = together(objs[w.on], objs[i], 'on'); objs[i] = null; } });
  parts.forEach(([, w], i) => {
    const obj = objs[i]; if (!obj) return;
    if (w.face !== undefined && typeof w.face === 'number') obj.rotation.y += w.face * Math.PI / 180;
    obj.rotation.y += jig() * (i ? .5 : 0);
    const f = footOf(obj);
    if (!i) { put(obj, 0, 0); at[0] = [0, 0]; foot[0] = f; g.add(obj); return; }
    let x, z;
    if (w.at) { const R = foot[0].r * 2; x = w.at[0] * R + jig() * .05 * R; z = w.at[1] * R + jig() * .05 * R; }
    else {
      const near = at[w.near ?? 0] ? (w.near ?? 0) : 0, [nx, nz] = at[near], fr = foot[near];
      const ang = ((w.ang ?? 0) + jig() * 24) * Math.PI / 180;
      let d = fr.r + f.r + (w.gap ?? .2) * (1 + jig() * .3);
      // (pushed out until it stands clear of what is already there)
      for (let k = 0; k < 24; k++) {
        x = nx + Math.sin(ang) * d; z = nz + Math.cos(ang) * d;
        if (at.every((p, j) => !p || j === i || Math.hypot(p[0] - x, p[1] - z) >= (foot[j].r + f.r) * .92)) break;
        d += Math.max(.1, f.r * .4);
      }
      if (w.face === 'in' || w.face === 'out') obj.rotation.y += Math.atan2(nx - x, nz - z) + (w.face === 'out' ? Math.PI : 0);
    }
    put(obj, x, z); at[i] = [x, z]; foot[i] = footOf(obj); g.add(obj);
  });
  return g;
}

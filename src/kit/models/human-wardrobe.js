// What people in a town wear today, drawn from a seed: gs.models.human.street(seed, o) gives the options for one
// person (gs.models.human(options)), dressed as people on a city's pavements are: a T-shirt or a hoodie worn loose,
// a shirt, a blouse; jeans or trousers; trainers or shoes; and often a jacket open over it (denim, leather, a bomber,
// a blazer), in the colours such clothes come in. Their faces, builds and hair are the real look's, from the same
// seed. gs.city dresses its pavements with these. Kit use: the game's own options (o) win over anything drawn here.
import { Color } from 'three';

const rngOf = seed => { let a = (Math.imul(String(seed).split('').reduce((h, c) => Math.imul(h ^ c.charCodeAt(0), 16777619), 2166136261) >>> 0, 1) ^ 0x9e3779b9) >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };
// (each list weighted by how often it is seen: [what, how often])
const pick = (R, list) => { let t = 0; for (const [, w] of list) t += w; let x = R() * t; for (const [v, w] of list) if ((x -= w) <= 0) return v; return list[list.length - 1][0]; };
const COLOURS = {
  tee: [['#ecebe6', 4], ['#1c1c1e', 4], ['#8a8c8e', 2], ['#23324e', 2], ['#7a2a26', 1], ['#c8a24a', 1], ['#4e5a3a', 1], ['#b8b2a6', 1], ['#d9c9b0', 1], ['#3f6a8a', 1]],
  hoodie: [['#6a6e72', 3], ['#1e1f22', 3], ['#232c44', 2], ['#5a2026', 1], ['#2f3f30', 1], ['#a8a49c', 1], ['#c86a2a', .5]],
  shirt: [['#f2f1ec', 3], ['#a8bed6', 2], ['#3a4a66', 1], ['#d8d0c0', 1], ['#5e2a2a', .5]],
  blouse: [['#f2efe8', 2], ['#c9b8d8', 1], ['#2a2a30', 1], ['#d06a5a', 1], ['#5a7a6a', 1]],
  jeans: [['#2c3e5c', 4], ['#1e2a40', 3], ['#4a6488', 2], ['#1e2024', 2], ['#6a84a8', 1], ['#3a3c40', 1]],
  slacks: [['#2e3036', 3], ['#8a7a5a', 2], ['#232a3a', 2], ['#4a4a3c', 1], ['#5a4634', 1], ['#9a9890', 1]],
  denim: [['#5a7aa4', 2], ['#2f4a6e', 2], ['#8aa2c2', 1], ['#262a30', 1]],
  leather: [['#17140f', 4], ['#3e2618', 2], ['#5a3a22', 1]],
  bomber: [['#3c4a34', 2], ['#18191c', 2], ['#1e2838', 2], ['#6a4a2c', 1], ['#7a1e22', .5]],
  blazer: [['#2a2c32', 2], ['#232c40', 2], ['#8a7058', 1], ['#4a4038', 1], ['#5a5e62', 1]],
  trainers: [['#efeee9', 4], ['#1a1a1c', 3], ['#8a8c90', 1], ['#c43a2a', .5], ['#2a3a5a', .5]],
  shoes: [['#18120e', 3], ['#3a2414', 2], ['#5a3a22', 1]],
};
/**
 * The options for one person on a town's pavements, from a seed (the same seed, the same person on every phone).
 * o: { sex: 'm' | 'f' (else from the seed), age, look (default 'real'), strands (default false: crowds draw none),
 * jacket (0..1: how likely a jacket is, .4), smart (0..1: how likely shirt, blazer and shoes are, .2), ... any of human()'s
 * options, which win }.
 */
export function streetFolk(seed, o = {}) {
  const R = rngOf('street:' + seed), sex = o.sex ?? (R() < .5 ? 'm' : 'f'), fem = sex === 'f';
  const smart = R() < (o.smart ?? .2), age = o.age ?? Math.round(18 + 52 * R() ** 1.4);
  // the top, worn loose; a smart one is tucked into trousers
  const topKind = smart ? (fem && R() < .5 ? 'blouse' : 'shirt') : pick(R, [['tee', 5], ['hoodie', 3], ...(fem ? [['blouse', 1]] : [['shirt', .7]])]);
  const top = { kind: topKind, colour: pick(R, COLOURS[topKind]) };
  if (topKind === 'shirt') { top.collar = top.colour; top.buttons = '#d8d4c8'; }
  if (topKind === 'blouse') top.collar = false;   // (round-necked: its own collar stood up the neck as a high band)
  if (topKind === 'tee' && R() < .25 && age > 30) top.sleeves = 'long';
  // a jacket open over it (a blazer with smart clothes)
  let jacket = null;
  if (R() < (o.jacket ?? .4) || (smart && R() < .6)) { const kind = smart ? 'blazer' : pick(R, [['denim', 3], ['leather', 2], ['bomber', 2], ['blazer', .5]]); jacket = { kind, colour: pick(R, COLOURS[kind]) }; }
  const legsKind = smart || jacket?.kind === 'blazer' ? 'slacks' : pick(R, [['jeans', 3], ['slacks', 1]]), legs = { kind: legsKind, colour: pick(R, COLOURS[legsKind]) };
  const feetKind = smart || legsKind === 'slacks' && R() < .5 ? 'shoes' : 'trainers', feet = { kind: feetKind, colour: pick(R, COLOURS[feetKind]) };
  if (feetKind === 'trainers' && R() < .4) feet.sole = '#ecebe6';
  // hair as people wear it (the real look gives its colour, how it curls and its greying from the same seed)
  const hairStyle = fem ? pick(R, [['long', 4], ['ponytail', 2], ['bun', 2], ['short', 2], ['curly', 1]]) : pick(R, [['short', 7], ['curly', 1], ['bald', age > 40 ? 2 : .3]]);
  const beard = !fem && R() < .3 ? .25 + .6 * R() : 0, moustache = !fem && !beard && R() < .08;
  return { seed, sex, age, look: 'real', strands: false, hairStyle, ...(hairStyle === 'bald' ? { hair: null } : {}), ...(beard ? { beard } : {}), ...(moustache ? { moustache } : {}), outfit: { top, legs, feet, ...(jacket ? { jacket } : {}) }, ...o };
}
/**
 * Another set of colours for the same clothes, from a seed: [top, legs, jacket, feet, hair] as hex (null: the person's own).
 * A crowd member or a person in a car wears it over one of the few sculpted street people (gs.props.Crowd wear, human().dress),
 * so a dozen cuts read as a whole town (perception studies of crowds: what tells two people apart first is the colour of their
 * clothes and their head, not their shape or how they walk). Each garment's colour comes from its own kind's list (a leather
 * jacket stays a leather colour, jeans stay denim), and the hair stays near its own (a little lighter or darker, greying with
 * age), as the face and brows under it are the person's. The same folk and seed always give the same colours.
 */
export function streetWear(folk, seed) {
  const R = rngOf('wear:' + seed), of = folk?.outfit || {}, col = part => part && COLOURS[part.kind] ? pick(R, COLOURS[part.kind]) : null;
  const top = col(of.top), legs = col(of.legs), jacket = col(of.jacket), feet = col(of.feet);
  let hair = null;
  if (folk?.hairStyle !== 'bald') {
    const age = folk?.age ?? 30, r = R(), grey = age > 38 && R() < (age - 38) / 45;
    hair = grey ? 'grey' : r < .3 ? 'darker' : r < .6 ? 'lighter' : null;   // (named here: human().dress and the crowd make it from the person's own hair)
  }
  return [top, legs, jacket, feet, hair];
}
/** The garments a person's colours can be changed on (human().dress, gs.props.Crowd wear), in this order. */
export const WEAR_PARTS = ['top', 'legs', 'jacket', 'feet', 'hair'];
const _wc = new Color(), GREY = new Color('#9a9894');
/**
 * What each garment's colour becomes, as linear [r, g, b] (null: as it is): wear as streetWear gives it (hex or a Color a part,
 * or for the hair 'darker', 'lighter', 'grey'), own the person's own colours, linear [r, g, b] a part (null for a part they have none of).
 */
export function wearTargets(wear, own, out = []) {
  for (let i = 0; i < WEAR_PARTS.length; i++) {
    const w = wear?.[i], o = own?.[i]; out[i] = null;
    if (w == null || !o) continue;
    if (i === 4 && typeof w === 'string' && !w.startsWith('#')) {
      _wc.setRGB(o[0], o[1], o[2]);
      if (w === 'darker') _wc.multiplyScalar(.6);
      else if (w === 'lighter') { _wc.multiplyScalar(1.55); _wc.r = Math.min(_wc.r, .75); _wc.g = Math.min(_wc.g, .62); _wc.b = Math.min(_wc.b, .5); }
      else if (w === 'grey') _wc.lerp(GREY, .6);
      else continue;
    } else _wc.set(w);
    out[i] = [_wc.r, _wc.g, _wc.b];
  }
  return out;
}

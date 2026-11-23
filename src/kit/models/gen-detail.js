// The close-up finish of gs.models.generate's everyday things (gen-things.js), with what the kits already do for people
// and creatures: a coat of fur (fur.js shells, as creature.js grows) on the furry animals, longer locks on a mane; skin
// that light goes into (hd3d.js pbr `sss`: on WebGPU the light through it, on WebGL its sheen) on the bare-skinned
// animals, fruit, leaves, petals and wax; and eyes with a wet shine. thingSpec() asks materialsOf() for its materials,
// generate.js gives what it made to coat() for the fur. A thing made of something else ('a lion made of gold') keeps
// only what its own words leave: no coat on gold. Kit use only.
import { Box3, Color, Vector3 } from 'three';
import { fur } from './fur.js';

// fur by thing and material slot: len (a share of the thing's size), kind ('hair': long strands lying together, a mane),
// lean (how far they lie over); things left out are smooth or plush (a teddy bear is a toy: plush)
const FUR = {
  lion: { 0: { len: .012 }, 1: { len: .05, kind: 'hair', lean: 1.1 } },
  tiger: { 0: { len: .006 }, 1: { len: .008 } },   // (short: its stripes show through)
  monkey: { 0: { len: .03, lean: .8 } },
  sheep: { 0: { len: .035, lean: .3, tile: .05 } },   // (wool: thick and short, standing up)
  'horse figure': { 0: { len: .006 }, 1: { len: .03, kind: 'hair', lean: 1.2 } },
};
// light into the skin: thick hides a little, thin ones (a frog, a jellyfish) more
const SKIN_SSS = { colour: '#c4574a', scale: .3 }, THIN_SSS = { colour: '#d8c878', scale: .7, thin: true };
const THIN_SKIN = new Set(['frog', 'octopus', 'jellyfish', 'snail']);
// fruit and veg whose skin glows a little where the light is behind it, and the waxy and the see-into (soap, a candle)
const FRUIT = new Set(['apple', 'pear', 'orange', 'lemon', 'banana', 'cherry', 'grapes', 'strawberry', 'pumpkin', 'tomato', 'carrot', 'peach', 'aubergine', 'mushroom cap', 'cheese']);
const WAX = { candle: 0, soap: 0, jellyfish: 0, 'gummy bear': 0, jelly: 0 };
const hsl = c => new Color(c || '#888888').getHSL({});
const green = c => { const h = hsl(c); return h.h > .17 && h.h < .45 && h.s > .25; };
const glow = c => { const col = new Color(c || '#888888'), h = col.getHSL({}); return '#' + new Color().setHSL(h.h, Math.min(1, h.s * 1.1 + .1), Math.min(.75, h.l * 1.15 + .12)).getHexString(); };

/**
 * A thing's materials with their finish: [recipe, look] each as gen-things.js gives them, `made` true when the first is
 * not its own (a stuff from the prompt: then it is left as asked).
 */
export function materialsOf(key, family, materials, made = false) {
  return materials.map(([r, look], i) => {
    if (i === 0 && made) return [r, look];
    const c = look?.colour, extra = {};
    if (r === 'plastic' && /^#1a1a1c$/i.test(c || '')) Object.assign(extra, { rough: .12, clear: 1 });   // (eyes, a nose: wet)
    else if (r === 'skin' && family === 'animals') extra.sss = THIN_SKIN.has(key) ? { ...THIN_SSS, colour: glow(c) } : SKIN_SSS;
    else if (WAX[key] === i || (FRUIT.has(key) && r === 'plastic' && i === 0)) extra.sss = { colour: glow(c), scale: .55 };
    else if ((r === 'fabric' && green(c) && (family === 'food' || family === 'nature')) || (family === 'nature' && /^(rose|flower)$/.test(key) && i === 0)) extra.sss = { colour: glow(c), scale: .8, thin: true };   // (leaves and petals: light comes through)
    return Object.keys(extra).length ? [r, { ...look, ...extra }] : [r, look];
  });
}

/** The fur a thing would grow ({ slot: { len, kind, lean } }), or null. */
export const furOf = key => FUR[key] || null;

const box = new Box3(), size = new Vector3();
/**
 * Grows a thing's coat (fur.js) on the meshes of its furry materials, when its spec says it is that thing and those
 * materials are still its own. Returns the coats (empty where a phone draws no fur).
 */
export function coat(obj, spec) {
  const plan = spec?.thing && FUR[spec.thing], coats = [];
  if (!plan || typeof document === 'undefined') return coats;
  const mats = spec.materials || [], own = (i) => {
    const r = mats[i]?.[0]; return r === 'fabric' || r === 'stripes';   // (still fur's own stuff: not 'made of gold')
  };
  obj.updateMatrixWorld(true); box.makeEmpty();
  obj.traverse(m => { if (m.isMesh && m.userData.fur === undefined && m.geometry?.attributes?.position) { m.geometry.computeBoundingBox(); box.union(m.geometry.boundingBox); } });
  const big = box.getSize(size).length() / Math.sqrt(3) || 1;   // (the thing's size in its meshes' own units)
  const meshes = []; obj.traverse(m => { if (m.isMesh && m.userData.fur === undefined) meshes.push(m); });
  for (const m of meshes) {
    const slot = slotOf(m, mats);
    if (slot < 0 || !plan[slot] || !own(slot)) continue;
    const p = plan[slot], colour = mats[slot]?.[1]?.colour || '#ffffff';
    if (!m.geometry.attributes.normal) m.geometry.computeVertexNormals();
    coats.push(fur(m, { length: p.len * big, kind: p.kind || 'fur', lean: p.lean ?? .6, tile: (p.tile || (p.kind === 'hair' ? .12 : .06)) * big, colour, seed: 3 + slot, rough: .8, root: .55, tip: 1.35, size: big }));
  }
  return coats;
}
// which material slot a mesh is: its name (sculpt names a part by its slot) or its material's place in the spec's list
function slotOf(m, mats) {
  const byName = /(?:^|:)(\d+)$/.exec(m.name || ''); if (byName) return +byName[1];
  const r = m.material?.userData?.recipe; if (!r) return -1;
  return mats.findIndex(([n, l]) => n === r.name && (l?.colour || '').toLowerCase() === String(r.look?.colour || '').toLowerCase());
}

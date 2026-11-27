// gs.models.fits(thing): which kits a thing made by gs.models fits, and how, as answers a game reads (it makes the body,
// the light, the pickup itself, or hands the whole set to gs.models.bring). A sword says it is held in a hand as a sword,
// breaks nowhere and sounds of metal; a wooden crate floats, splinters and burns; an exploding barrel goes up; a car is
// driven on gs.physics3d with its own chassis(); a horse can be ridden. Kits give answers, games decide.
// Kit use only: games reach it as gs.models.fits.
import { Box3, Vector3, PointLight } from 'three';
import { solid } from './solid.js';
import { Particles3D } from '../particles3d.js';
import { shatter } from '../destruction.js';
import { linked, linksOf } from '../links.js';

// how a stuff breaks (gs.destruction.shatter): into how many pieces, and how hard a hit must be (gs.destruction's scale:
// .1 a window, 1 a timber wall, 2 stone); metal, cloth, rubber and plastic bend or bounce, and do not
const BREAKS = {
  crystal: { pieces: 14, power: .2 }, wood: { pieces: 6, power: 1 }, planks: { pieces: 6, power: 1 }, bark: { pieces: 5, power: 1 },
  palm: { pieces: 5, power: 1 }, cardboard: { pieces: 5, power: .4 }, brick: { pieces: 10, power: 1.5 }, stone: { pieces: 10, power: 2 },
  cobbles: { pieces: 10, power: 2 }, tiles: { pieces: 12, power: 1 }, concrete: { pieces: 10, power: 2.5 }, marble: { pieces: 10, power: 2 },
  runes: { pieces: 10, power: 2 }, snow: { pieces: 8, power: .3 }, thatch: { pieces: 6, power: .5 },
};
const GLASSY = /\b(glass|bottle|wine glass|glass of water|vase|light bulb|mirror|crystal ball|jar|hourglass timer|lantern light)\b/;   // (things of glass, whatever their recipe)
const BURNS = new Set(['wood', 'planks', 'bark', 'palm', 'cardboard', 'thatch', 'fabric', 'tarp', 'leather']);
// held in a hand: gs.combat's arsenal kind for a thing that is not a weapon builder's
const HELD = {
  sword: 'sword', dagger: 'dagger', axe: 'axe', shield: 'shield', hammer: 'mace', staff: 'staff', trident: 'spear', key: null,
  katana: 'sword', 'laser sword': 'sword', 'magic wand': 'staff', crossbow: 'bow', bomb: 'grenade', 'ray gun': 'pistol', 'trophy shield': 'shield',
  shovel: 'pipe', pickaxe: 'axe', crowbar: 'pipe', 'rolling pin': 'bat', 'golf club': 'bat', 'hockey stick': 'bat', 'tennis racket': 'bat',
  broom: 'staff', rake: 'staff', scythe: 'axe', 'frying pan': 'bat', 'magnet': null, chainsaw: null, 'baseball bat': 'bat',
};
const THROWN = new Set(['shuriken', 'boomerang', 'bomb', 'grenade', 'ball', 'basketball', 'tennis ball', 'rugby ball', 'frisbee', 'snowball', 'rock', 'dice', 'bowling ball']);
const HOW = { pistol: 'gun', revolver: 'gun', smg: 'gun', shotgun: 'gun', rifle: 'gun', sniper: 'gun', launcher: 'gun', grenade: 'thrown', bow: 'bow', shield: 'shield' };
const TWO = new Set(['rifle', 'sniper', 'shotgun', 'launcher', 'smg', 'longsword', 'spear', 'staff', 'bow', 'axe']);
// what a pickup is to a game, by what it is (gs.combat's Pickups kind for a weapon, else one of these)
const PICK = { food: 'food', treasure: 'treasure', kitchen: 'item', tools: 'tool', toys: 'toy', sports: 'item', music: 'item', clothes: 'wear', space: 'item', home: 'item', nature: 'item', animals: 'item' };
const PICK_OF = { coin: 'coin', 'pile of coins': 'coin', 'sack of gold': 'coin', 'gold bar': 'coin', 'cut gem': 'gem', gemstone: 'gem', crystal: 'gem', pearl: 'gem', key: 'key', potion: 'potion', 'first aid kit': 'health', 'power up': 'power', heart: 'health', battery: 'power', 'ammo box': 'ammo', 'energy drink': 'power', chalice: 'treasure', crown: 'treasure', 'crown jewel': 'treasure', 'treasure map': 'map', scroll: 'map' };
// lights: things that give light of their own (their colour) whether or not the words say glowing
const LAMP = { candle: '#ffb860', 'light bulb': '#fff0c8', 'floor lamp': '#ffe0a8', 'lamp shade': '#ffe0a8', chandelier: '#ffd890', flashlight: '#f4f0e0', lantern: '#ffc070', 'lantern light': '#ffc070', torch: '#ff9a40', campfire: '#ff8a30', fireplace: '#ff8a30', firefly: '#d8ff70', moon: '#cfdcff', star: '#fff2a8', 'jack o lantern': '#ff9a30', sun: '#fff0c0', 'traffic light': '#ff3020', lighthouse: '#fff4d0', lamp: '#ffe0a8' };
// driven: the gs.craft kind for a thing that floats or flies, gs.physics3d's vehicle for one on wheels
const CRAFT = { boat: 'Boat', raft: 'Boat', 'pirate ship': 'Boat', submarine: 'Boat', surfboard: 'Boat', plane: 'Plane', helicopter: 'Hover', drone: 'Hover', zeppelin: 'Hover', 'hot air balloon': 'Hover', ufo: 'Hover', hoverboard: 'Hover', jetpack: 'Hover', parachute: 'Hover' };
const WHEELED = new Set(['tractor', 'bulldozer', 'forklift', 'wagon', 'chariot', 'tram', 'moon rover', 'mine cart', 'unicycle', 'wheelbarrow', 'roller skate', 'roller skates', 'go kart', 'pram', 'shopping trolley']);
const SLIDES = new Set(['sled', 'snowboard', 'skis', 'skateboard']);   // (stood or sat on, pushed along: gs.physics3d's rider)
// ridden (gs.mounts): creatures big enough to sit on; fly: ones with wings
const RIDE = new Set(['horse', 'camel', 'elephant', 'deer', 'cow', 'bear', 'dragon', 'griffin', 'beast', 'rhino', 'hippo', 'lion', 'tiger', 'wolf', 'ostrich']);
const FLIES = new Set(['dragon', 'griffin', 'hawk', 'phoenix']);
// sat on: where a person sits (the seat found by rays, gs.poses 'sit')
const SEAT = new Set(['chair', 'bench', 'sofa', 'armchair', 'stool', 'throne', 'bench seat', 'swing', 'hammock', 'bed', 'toilet', 'stump', 'log', 'rock', 'cushion', 'pillow', 'beanbag', 'pouffe', 'deckchair', 'rocking chair']);
// keeps you warm (fits().warm): 'fire' alight, 'heat' warm by itself, 'wrap' worn or wrapped round you; by what it is, or by the words ('a hot cup of tea')
const HEAT = new Set(['sun', 'radiator', 'heater', 'oven', 'stove', 'kettle', 'teapot', 'toaster', 'hot water bottle', 'hairdryer', 'volcano', 'dragon', 'phoenix', 'cup of coffee', 'cup of tea', 'mug', 'bowl of soup', 'soup', 'hot chocolate']);
const WRAP = new Set(['jacket', 'coat', 'scarf', 'glove', 'gloves', 'mitten', 'mittens', 'boxing glove', 'cloak', 'beanie', 'woolly hat', 'bed', 'blanket', 'duvet', 'quilt', 'sleeping bag', 'boot', 'onesie', 'dressing gown']);
const WARM_WORDS = /\b(?:hot|warm|heated|toasty|woolly|wool|woollen|fleece|fluffy|furry|thermal)\b/, WRAP_WORDS = /\b(?:coat|jacket|scarf|gloves?|mittens?|jumper|sweater|hoodie|cardigan|fleece|blanket|duvet|quilt|sleeping bag|cloak|poncho|onesie|earmuffs|dressing gown|parka|anorak)\b/;
const ALIGHT = new Set(['campfire', 'fireplace', 'bonfire', 'torch', 'candle', 'lantern', 'jack o lantern', 'fire']);

const scaled = (shape, sc) => sc.x === 1 && sc.y === 1 && sc.z === 1 ? shape
  : shape.box ? { box: [shape.box[0] * sc.x, shape.box[1] * sc.y, shape.box[2] * sc.z], off: { x: shape.off.x * sc.x, y: shape.off.y * sc.y, z: shape.off.z * sc.z } }
    : { hull: shape.hull.map(p => ({ x: p.x * sc.x, y: p.y * sc.y, z: p.z * sc.z })) };
// words that change what a thing does, not how it looks: an element for what is held ('an ice staff' casts frost, 'a
// flaming sword' burns: gs.magic's elements), flying ('a flying car' is driven as a hover craft, 'a flying rock' floats),
// bouncy (a bouncy crate bounces)
const ELEMENTS = [
  [/\b(?:flaming|fire|fiery|burning|blazing|lava|inferno|dragonfire)\b/, 'fire'], [/\b(?:ice|icy|frost|frosty|frozen|snow|snowy|cold|freezing)\b/, 'frost'],
  [/\b(?:lightning|storm|thunder|electric|shock|shocking|zap)\b/, 'storm'], [/\b(?:water|ocean|sea|tide|wave)\b/, 'water'],
  [/\b(?:poison|poisoned|toxic|venom|venomous|acid)\b/, 'nature'], [/\b(?:holy|sacred|divine|blessed)\b/, 'holy'],
  [/\b(?:shadow|cursed|haunted|evil|dark magic)\b/, 'shadow'], [/\b(?:earth|quake)\b/, 'earth'], [/\b(?:magic|magical|arcane|enchanted|rune|runic|mystic)\b/, 'arcane'],
];
const FLYING = /\b(?:flying|winged|hover|hovering|floating|levitating|sky|magic carpet)\b/, BOUNCY = /\b(?:bouncy|bouncing|springy|rubbery)\b/;
const BOUNCES = new Set(['trampoline', 'bouncy castle', 'pogo stick', 'spring', 'space hopper', 'bouncy ball']);   // (bouncy by what it is)
const saidOf = t => { const i = t.userData?.generatedInput; return ((t.userData?.said || '') + ' ' + String(typeof i === 'string' ? i : i?.prompt || '')).trim().toLowerCase(); };   // (as asked, and as read)
// how far lids and doors swing open (radians): a lid back past upright, a door most of the way round
const OPENS = { lid: -1.9, hatch: -1.9, door: -1.6 };
const wheelRadius = m => { if (m.userData.r) return m.userData.r; const b = new Box3(); for (const c of m.children) if (c.geometry) { c.geometry.boundingBox || c.geometry.computeBoundingBox(); b.union(c.geometry.boundingBox); } const z = b.getSize(new Vector3()); return (m.userData.r = Math.max(z.x, z.y, z.z) / 2 * Math.max(m.scale.x, m.scale.y)); };   // (in the thing's own units: the part's group is scaled with it)
const sizeOf = t => new Box3().setFromObject(t).getSize(new Vector3());

/**
 * Which kits a thing made by gs.models fits, with the settings for each (null where one does not fit). Worked out once a
 * thing (userData.fits). o.metal: what its metal parts are, as solid().
 */
export function fits(thing, o = {}) {
  if (thing.userData?.fits && !o.metal) return thing.userData.fits;
  const spec = thing.userData?.generatedSpec || {}, ud = thing.userData || {};
  const domain = spec.domain || ud.domain || null, kind = spec.kind ?? ud.kind ?? spec.as ?? spec.look ?? null, name = String(spec.thing || spec.animal || kind || '').toLowerCase();   // (spec.animal: 'a goat' is built as a deer, and is a goat)
  const family = spec.thing ? spec.family || null : null;
  // (solid() is in the thing's own frame: its scale, 'a giant sword' four times over, is put back here)
  const s = solid(thing, o), sc = thing.scale || { x: 1, y: 1, z: 1 }, own = s.size || sizeOf(thing);
  const size = { x: own.x * sc.x, y: own.y * sc.y, z: own.z * sc.z }, long = Math.max(size.x, size.y, size.z), mass = s.mass * sc.x * sc.y * sc.z;
  const said = saidOf(thing), element = ELEMENTS.find(([re]) => re.test(said))?.[1] || null, flying = FLYING.test(said), bouncy = BOUNCY.test(said) || BOUNCES.has(name);
  const out = { name: name || null, domain, kind, family, kits: [], size: { x: size.x, y: size.y, z: size.z }, words: { element, flying, bouncy } };
  // (worked out once, at the scale it had then: bring() puts its points back in its own frame and sizes its light, fire and bob for its scale now)
  Object.defineProperty(out, 'scaled', { value: Math.max(Math.abs(sc.x), Math.abs(sc.y), Math.abs(sc.z)) || 1 });

  // gs.physics3d: a body (world.shape(thing, body.shape, { density, sound })), and whether it floats on gs.outdoors' water
  out.body = domain === 'vehicle' ? null : { kit: 'physics3d', shape: scaled(s.shape, sc), density: s.density, mass, sound: s.sound, floats: s.floats, bounce: bouncy ? .85 : null, gravity: flying ? 0 : null };
  out.sound = domain === 'vehicle' ? 'metal' : s.sound;
  // gs.destruction: what it breaks into and how hard a hit must be (shatter(thing, { pieces }) when a hit is over power)
  const glassy = GLASSY.test(name), br = glassy ? { pieces: 14, power: .15 } : BREAKS[s.material];
  out.breaks = br && !['vehicle', 'creature', 'building', 'fort', 'tree'].includes(domain) ? { kit: 'destruction', how: 'shatter', pieces: br.pieces, power: br.power, flat: /plate|sign|door|frame|mirror|board/.test(name) } : null;
  // gs.fx3d: fire. burns: it catches (wood, cloth, straw); fire: it is alight now (a flaming sword), at its top
  out.burns = BURNS.has(s.material) && domain !== 'vehicle';
  out.fire = ud.fire ? { kit: 'fx3d', at: { x: 0, y: size.y, z: 0 }, size: Math.max(.15, Math.min(1.5, long * .35)) } : null;
  // gs.combat Explosives: an exploding thing (the bigger, the wider its blast)
  const boom = ud.explosive || ['bomb', 'oildrum', 'tnt crate', 'landmine'].includes(name);
  out.explodes = boom ? { kit: 'combat', radius: Math.round(Math.min(8, 2 + Math.cbrt(Math.max(1, mass)) * .6) * 10) / 10, damage: Math.round(Math.min(150, 40 + mass * .5)), fuse: name === 'bomb' ? 3 : 0 } : null;
  // a light of its own: a glowing thing (its glow's colour) or one that gives light (a candle, a lamp, a torch)
  const lampColour = ud.glow?.colour || ud.glow?.color || LAMP[name] || (ud.fire ? '#ff8a30' : null);
  out.light = lampColour ? { colour: lampColour, intensity: ud.fire || name === 'campfire' || name === 'torch' ? 2 : 1, distance: Math.round(Math.max(2, Math.min(25, long * 6)) * 10) / 10, at: { x: 0, y: size.y * .7, z: 0 }, flicker: !!(ud.fire || /candle|torch|campfire|fireplace|bonfire|lantern|jack o lantern/.test(name)) } : null;
  // keeps you warm: alight (its fire, a flickering flame), warm by itself (the sun, a heater, a hot drink), or wrapped round you
  // (a coat, a scarf, a blanket); the warmest says (a fireplace is 'fire', not 'heat')
  out.warm = out.fire || out.light?.flicker || ALIGHT.has(name) || element === 'fire' && !flying ? 'fire'
    : HEAT.has(name) || /\b(?:hot|heated|toasty)\b/.test(said) && domain !== 'vehicle' ? 'heat'
      : WRAP.has(name) || WRAP_WORDS.test(said) || WARM_WORDS.test(said) && family === 'clothes' ? 'wrap' : null;
  // held in a hand (gs.combat's arsenal): a weapon builder's thing by its kind, else what it is like to swing or throw
  const arms = domain === 'weapon' ? kind : HELD[name] ?? (domain === 'sculpt' && !spec.thing ? HELD[kind] ?? null : null) ?? null;
  const light = mass <= 25 && long <= 2.4;
  out.hold = arms && light ? { kit: 'combat', arsenal: arms, how: HOW[arms] || 'melee', hands: TWO.has(arms) ? 2 : 1, element: element || (ud.fire ? 'fire' : null) } : THROWN.has(name) && mass <= 8 ? { kit: 'combat', arsenal: null, how: 'thrown', hands: 1 } : null;
  // picked up (gs.combat Pickups: kind, bob, spin): weapons by their kind, small everyday things by what they are to a game
  const small = long <= 1.2 && mass <= 20 && !['vehicle', 'creature', 'building', 'fort', 'tree'].includes(domain);
  const pk = domain === 'weapon' ? kind : PICK_OF[name] || PICK_OF[kind] || (family && PICK[family]) || (arms && HELD[name] !== undefined ? arms : null);   // (a sword lying about is a sword to pick up)
  out.pickup = small && pk && domain !== 'prop' ? { kit: 'combat', kind: pk, bob: .12, spin: 1.6, float: Math.max(.12, Math.min(.35, size.y * .3)) } : null;
  // driven: a vehicle builder's on gs.physics3d with its chassis() (or gs.craft for a boat, plane or helicopter); a thing
  // drawn in code by what it is (a raft on the water, a drone in the air, a tractor on its wheels)
  const craft = CRAFT[domain === 'vehicle' ? kind : name];
  const wheeled = domain === 'vehicle' && !craft || WHEELED.has(name);
  out.drive = flying && (wheeled || SLIDES.has(name)) ? { kit: 'craft', with: 'Hover', size: [size.x, size.y, size.z], flying: true }   // ('a flying car', 'a flying carpet' rides on gs.craft's Hover)
    : domain === 'vehicle' || craft || WHEELED.has(name) || SLIDES.has(name)
    ? craft ? { kit: 'craft', with: craft, size: [size.x, size.y, size.z] }
      : SLIDES.has(name) ? { kit: 'physics3d', with: 'rider', size: [size.x, size.y, size.z], slides: name !== 'skateboard' }
        : { kit: 'physics3d', with: 'vehicle', chassis: typeof thing.chassis === 'function', bike: kind === 'bike' || name === 'unicycle', mass, size: [size.x, size.y, size.z] }
    : null;
  if (out.drive && domain === 'vehicle') out.drive.mass = mass;
  // ridden (gs.mounts Mount(beast, { fly })): a creature big enough to sit on
  const beast = domain === 'creature' ? String(ud.creature?.kind || kind || name) : null;
  out.ride = beast && (RIDE.has(beast) || RIDE.has(name)) && long >= 1.4 ? { kit: 'mounts', fly: FLIES.has(beast) || FLIES.has(name) || flying, seat: Math.round(size.y * .62 * 100) / 100 } : null;
  // sat on: a chair's, a bench's or a sofa's seat height (gs.poses 'sit' there)
  out.sit = SEAT.has(name) || (domain === 'prop' && ['chair', 'bench', 'bed', 'hay', 'crate', 'barrel', 'chest'].includes(kind)) ? { kit: 'poses', height: seatHeight(thing, size) } : null;
  // the parts that move by themselves (a vehicle's wheels and doors, a propeller, a turret): what drives them
  out.parts = partsOf(thing);
  // small movements of its own while it stands about (bring() puts them on): an animal breathes and looks about, a flag
  // flies in the wind, a ghost or a balloon bobs where it floats
  out.idle = idleOf(thing, name, domain, size, flying);
  for (const k of ['body', 'breaks', 'fire', 'explodes', 'hold', 'pickup', 'drive', 'ride', 'sit']) if (out[k]?.kit && !out.kits.includes(out[k].kit)) out.kits.push(out[k].kit);
  if (out.light && !out.kits.includes('light')) out.kits.push('light');
  if (!o.metal) thing.userData.fits = out;
  return out;
}

// how high a seat is: the highest flat place under its middle third that is under two thirds of its height (a chair's seat,
// not its back; a bench's planks; a sofa's cushions)
function seatHeight(thing, size) {
  const B = new Box3().setFromObject(thing); let best = null;
  thing.traverse(m => {
    if (!m.isMesh || !m.geometry?.attributes?.position) return;
    const p = m.geometry.attributes.position, n = m.geometry.attributes.normal, v = new Vector3();
    if (!n) return;
    m.updateMatrixWorld?.(true);
    for (let i = 0; i < p.count; i += 3) {
      if (n.getY(i) < .85) continue;
      v.fromBufferAttribute(p, i).applyMatrix4(m.matrixWorld);
      if (Math.abs(v.x - (B.min.x + B.max.x) / 2) > size.x / 3 || Math.abs(v.z - (B.min.z + B.max.z) / 2) > size.z / 3) continue;
      const h = v.y - B.min.y; if (h > .1 * size.y && h < .67 * size.y && (best === null || h > best)) best = h;
    }
  });
  return Math.round((best ?? size.y * .45) * 100) / 100;
}

// the parts a thing moves by itself, and what moves them: a vehicle's wheels (thing.move/roll), its doors (thing.doors:
// open/shut), its propellers (move's power), a tank's turret (aim)
function partsOf(thing) {
  const out = [];
  if (typeof thing.roll === 'function' && (thing.wheels?.length || thing.getObjectByName?.('wheels'))) out.push({ part: 'wheels', by: 'move(dt, speed, { steer })' });
  if (thing.doors?.length) out.push({ part: 'doors', names: thing.doors.map(d => d.name), by: 'doors: open(which), shut(which)' });
  if (thing.getObjectByName?.('prop') || thing.getObjectByName?.('rotor')) out.push({ part: 'propellers', by: 'move(dt, speed, { power })' });
  if (thing.getObjectByName?.('turret')) out.push({ part: 'turret', by: 'aim(bearing, lift)' });
  // a sculpted thing's own (gen-things.js part()): wheels, rotors and blades, lids and doors, each its own group, turned by bring()
  const own = {}; thing.traverse(o => { const k = o.userData?.part; if (k && o.isGroup) (own[k] ||= []).push(o.name); });
  if (own.wheel && !out.some(p => p.part === 'wheels')) out.push({ part: 'wheels', names: own.wheel, by: 'bring: they roll as it moves' });
  for (const k of ['rotor', 'blades']) if (own[k]) out.push({ part: k === 'rotor' ? 'rotors' : 'blades', names: own[k], spin: SPIN[thing.userData?.generatedSpec?.thing] ?? (k === 'rotor' ? 30 : 2), by: 'bring: spin (radians a second)' });
  for (const k of ['lid', 'hatch', 'door']) if (own[k]) out.push({ part: k === 'door' ? 'doors' : k, names: own[k], by: 'bring: open(name, 0..1)' });
  return out;
}
// things that float and bob where they are, and flags that fly as cloth in the wind (their sheet's colours, pinned to their pole)
const FLOATS = new Set(['ghost', 'balloon', 'hot air balloon', 'ufo', 'cloud', 'bubble', 'magic orb', 'zeppelin', 'jellyfish', 'drone', 'power up', 'fireball', 'planet', 'asteroid', 'satellite']);
const FLAGS = new Set(['flag', 'pennant', 'checkpoint flag']);
const creatureOf = t => (typeof t.move === 'function' && t.rig ? t : t.getObjectByName?.('creature'));
function idleOf(thing, name, domain, size, flying) {
  const c = domain === 'creature' ? creatureOf(thing) : null;
  if (c && typeof c.move === 'function') return { how: 'breathe', by: 'its idle cycle (move(dt, 0)) whenever the game has not moved it that frame' };
  if (FLAGS.has(name)) return { how: 'wave', kit: 'outdoors', by: 'gs.outdoors Cloth: the sheet flies from its pole in the wind (the game\'s Wind, else a breeze)' };
  if (FLOATS.has(name) || flying) return { how: 'bob', height: Math.round(Math.max(.01, Math.min(.4, size.y * .06)) * 1000) / 1000, rate: name === 'hot air balloon' || name === 'zeppelin' ? .35 : .9, by: 'up and down a little, turning a little' };
  return null;
}
// how fast a thing's own blades turn by themselves (radians a second): a desk fan's whirr, a windmill's sails
const SPIN = { fan: 14, windmill: 1.2, drone: 40 };

/**
 * gs.models.bring(thing, view, world, o): puts a thing made by gs.models into a game with the kits fits() says it fits, wired:
 * its body in the World3D (a vehicle's on its chassis), its light, its fire, breaking when hit hard enough, going up in a
 * gs.combat Explosives, lying about as a pickup that bobs and spins. Each part can be off (o.body, o.light, o.fire, o.breaks,
 * o.explodes, o.pickup: false). o.as: 'pickup' to lie about as one (no body), else a body. o.fx: a gs.fx3d Particles3D to
 * share (else one of its own); o.explosives: a gs.combat Explosives; o.pickups: a gs.combat Pickups (it bobs and spins by
 * that, and hides when taken); o.at: where ({ x, y, z }); o.idle: false, none of its small movements of its own (fits().idle:
 * an animal breathing, a flag flying as cloth, a ghost bobbing). Call update(dt) each frame; remove() takes it all away.
 */
export function bring(thing, view = null, world = null, o = {}) {
  const f = fits(thing), on = k => o[k] !== false, scene = view?.scene || (view?.isScene ? view : null);
  if (o.at) thing.position.set(o.at.x || 0, o.at.y || 0, o.at.z || 0);
  if (scene && !thing.parent) scene.add(thing);
  world = linked(world, linksOf(thing), 'world');   // (links.js: with none given, the World3D the game made; false: none)
  const out = { thing, fits: f, body: null, vehicle: null, light: null, fire: null, blast: null, pickup: null, broken: null, fx: null, cloth: null };
  // fits() is in the units of the scale the thing had when it was first asked (a thing made, fitted to a hand and scaled
  // after keeps the first answer): `back` turns its points into the thing's own frame, `now` its sizes into metres as it is now
  thing.updateMatrixWorld(true);
  const was = f.scaled || 1, back = 1 / was, now = thing.getWorldScale(new Vector3()), now1 = Math.max(Math.abs(now.x), Math.abs(now.y), Math.abs(now.z)) / was;
  const asPickup = o.as === 'pickup' && f.pickup && on('pickup'), P = new Vector3(), base = thing.position.y;
  const fx = () => out.fx || (out.fx = o.fx || (scene ? new Particles3D(scene) : null));
  const own = !o.fx;
  // a body, or a vehicle on its own chassis
  if (world && !asPickup) {
    if (f.drive?.chassis && on('drive')) out.vehicle = world.vehicle(thing, thing.chassis(o.chassis || {}));
    else if (f.body && on('body')) out.body = world.shape(thing, f.body.shape, { density: f.body.density, sound: f.body.sound, ...(f.body.bounce != null ? { bounce: f.body.bounce } : {}), ...(f.body.gravity != null ? { gravity: f.body.gravity } : {}), ...(o.bodyOptions || {}) });
  }
  // its fire: a flame that goes where it goes (and lights what is round it in a Next Gen view)
  const at = (a, v) => v.set(a.x * back, a.y * back, a.z * back).applyMatrix4(thing.matrixWorld);
  if (f.fire && on('fire') && fx()) { thing.updateMatrixWorld(true); out.fire = out.fx.fire(at(f.fire.at, P), { size: f.fire.size * now1 }); }
  // its light: a Next Gen view's lamp, else a point light on it
  if (f.light && !out.fire && on('light')) {
    const L = f.light, gv = scene?.gsView;
    if (gv?.flash) { thing.updateMatrixWorld(true); at(L.at, P); out.light = gv.flash(P.x, P.y, P.z, { col: L.colour, i: 6 * L.intensity, reach: Math.max(.5, L.distance * now1), keep: true, flicker: L.flicker ? .5 : 0 }); }
    else { const pl = new PointLight(L.colour, L.intensity * 10, Math.max(.5, L.distance * now1), 2); pl.position.set(L.at.x * back, L.at.y * back, L.at.z * back); pl.name = 'models:light'; thing.add(pl); out.light = pl; }
  }
  // going up: one of a gs.combat Explosives, set off by a knock (its body) or a blast near it
  if (f.explodes && on('explodes') && o.explosives) {
    thing.getWorldPosition(P);
    out.blast = o.explosives.add({ x: P.x, y: P.y, z: P.z, radius: f.explodes.radius, damage: f.explodes.damage, fuse: f.explodes.fuse, body: out.body, thing });
    o.explosives.on?.('boom', (e, b) => { if (b !== out.blast) return; out.blast = null; fx()?.boom(e.at, { size: Math.max(.6, f.explodes.radius / 4) }); out.remove(); });   // (on('boom') hands over the blast and the barrel it came from)
  }
  // breaking: a hit harder than its stuff takes (gs.destruction's scale: a pane .1, timber 1, stone 2) breaks it into pieces
  if (f.breaks && on('breaks') && world && out.body && world.onHit) {
    const hard = 3 + f.breaks.power * 4;
    world.onHit((a, b, speed, c) => { if (out.broken || (a !== out.body && b !== out.body) || speed < hard) return; out.shatter(c?.at || null); });
  }
  /** Breaks it now (at: where it was hit): its pieces, each a body in the world. */
  out.shatter = (hit = null) => {
    if (out.broken) return out.broken;
    thing.updateMatrixWorld(true); out.body?.remove?.(); out.body = null;
    const meshes = []; thing.traverse(m => { if (m.isMesh && !m.isInstancedMesh && !m.userData.flames && !m.userData.glow) meshes.push(m); });
    const n = Math.max(1, meshes.length);
    out.broken = meshes.flatMap(m => shatter(m, { pieces: Math.max(2, Math.round((f.breaks?.pieces || 6) / Math.sqrt(n))), at: hit, flat: !!f.breaks?.flat, world: world || false, density: f.body?.density || 1 }));
    out.fire?.stop?.(); out.light?.stop?.(); thing.visible = false;
    return out.broken;
  };
  // lying about to pick up: it floats a little above where it lies, bobs and turns
  if (asPickup) {
    thing.getWorldPosition(P);
    out.pickup = o.pickups ? o.pickups.add({ x: P.x, y: P.y, z: P.z, kind: f.pickup.kind, thing }) : { spin: 0, bob: 0, here: true };
  }
  // its own moving parts: wheels that roll as it goes, rotors and blades that spin, lids and doors to open
  const moving = []; thing.traverse(m => { if (m.isGroup && m.userData.part) moving.push(m); });
  out.parts = moving;
  const spinOf = f.parts.find(q => q.spin != null)?.spin ?? 0;
  out.spin = on('parts') ? o.spin ?? spinOf : 0;   // (radians a second: set it, 0 stops them)
  const shut = new Map(moving.map(m => [m, m.rotation[m.userData.axis]])), opened = new Map();
  /** Opens a lid or a door (by its name, or its kind: 'lid', 'door', 'doors'), 0 shut to 1 wide open; it swings there (a laptop's screen is drawn open: 0 shuts it). */
  out.open = (name = 'lid', amount = 1) => { for (const m of moving) if ((m.name === name || m.userData.part === name || (name === 'doors' && m.userData.part === 'door')) && OPENS[m.userData.part]) opened.set(m, Math.max(0, Math.min(1, amount))); return out; };
  const last = thing.position.clone(), D = new Vector3(), Q = thing.quaternion.clone();
  let t = 0;
  // small movements of its own (fits().idle; o.idle: false, none): breathing, a flag in the wind, a bob
  const idle = on('idle') && !asPickup ? f.idle : null, beast = idle?.how === 'breathe' ? creatureOf(thing) : null;
  let moved = false; const ownMove = beast?.move;
  if (beast) { beast.move = function (...a) { moved = true; return ownMove.apply(this, a); }; out.idleStop = () => { beast.move = ownMove; }; }   // (the game moving it this frame: no idle as well)
  const floatY = thing.position.y, floatSpin = thing.rotation.y, bobBy = (idle?.height || 0) * Math.abs(thing.scale.y) * back;   // (in its parent's units)
  if (idle?.how === 'wave' && scene) flagCloth(thing, view, out);
  /** Each frame: the pickup's bob and spin, its fire and light where it is now, its wheels, rotors and doors, its own particles. */
  out.update = dt => {
    t += dt;
    if (moving.length && on('parts')) {
      D.subVectors(thing.position, last).applyQuaternion(Q.copy(thing.quaternion).invert()).divide(thing.scale); last.copy(thing.position);
      for (const m of moving) {
        const k = m.userData.part, ax = m.userData.axis;
        if (k === 'wheel') { const r = Math.max(.01, wheelRadius(m)); if (ax === 'z') m.rotation.z -= D.x / r; else if (ax === 'x') m.rotation.x += D.z / r; }
        else if (k === 'rotor' || k === 'blades') m.rotation[ax] += out.spin * dt;
        else if (OPENS[k] && opened.has(m)) { const want = m.userData.upright ? shut.get(m) + (1 - opened.get(m)) * 1.8 : shut.get(m) + opened.get(m) * OPENS[k] * (m.name.includes('right') ? -1 : 1);   // (a lid drawn open, a laptop's: 0 shuts it)
           m.rotation[ax] += (want - m.rotation[ax]) * Math.min(1, dt * 6); }
      }
    }
    if (beast) { if (!moved) ownMove.call(beast, dt, 0); moved = false; }
    if (idle?.how === 'bob' && !out.body && !out.vehicle) { thing.position.y = floatY + Math.sin(t * idle.rate * Math.PI * 2 / 3) * bobBy; thing.rotation.y = floatSpin + Math.sin(t * idle.rate * .7) * .12; }
    if (out.cloth) out.cloth.update(dt);
    if (out.pickup) {
      const p = out.pickup;
      if (!o.pickups) { p.spin += dt * f.pickup.spin; p.bob = Math.sin(t * 2.4) * f.pickup.bob; }
      thing.visible = p.here !== false; thing.rotation.y = p.spin; thing.position.y = base + f.pickup.float + p.bob;
    }
    if (out.fire || out.light?.at) {
      thing.updateMatrixWorld(true);
      if (out.fire) out.fire.at(at(f.fire.at, P));
      if (out.light?.at) { at(f.light.at, P); out.light.at(P.x, P.y, P.z); }
    }
    if (own && out.fx) out.fx.update(dt);
    return out;
  };
  /** Takes it out of the game: its body, fire, light, pickup and the thing itself. */
  out.remove = () => {
    out.body?.remove?.(); out.vehicle?.remove?.(); out.body = out.vehicle = null;
    out.fire?.remove?.(); out.light?.stop?.(); if (out.light?.isLight) out.light.removeFromParent();
    out.cloth?.dispose?.(); out.cloth = null; out.idleStop?.();
    if (out.pickup && o.pickups) o.pickups.remove(out.pickup);
    if (out.blast && o.explosives) out.blast.gone = true;
    thing.removeFromParent(); out.gone = true;
    return out;
  };
  return out;
}

// a flag's sheet flown as gs.outdoors Cloth (loaded the first time one is brought): the sheet's meshes hidden, a cloth
// flag of their colours pinned where the sheet meets the pole, in world metres; until it has loaded, the sculpted sheet
function flagCloth(thing, view, out) {
  thing.updateMatrixWorld(true);
  const sheet = [], pole = new Box3(), S = new Box3(), V = new Vector3(), B = new Box3();
  thing.traverse(m => {
    if (!m.isMesh) return;
    const r = m.material?.userData?.recipe?.name || m.material?.userData?.recipe || '';
    B.setFromObject(m); B.getSize(V);
    // (cloth that hangs straight down, a rope or a cord on the pole, is the pole's)
    if ((/fabric|tarp|stripes|plastic/.test(String(r)) || m.material?.side === 2) && Math.hypot(V.x, V.z) > V.y * .25) { sheet.push(m); S.union(B); }
    else pole.union(B);
  });
  if (!sheet.length || pole.isEmpty()) return;
  const sc = S.getCenter(new Vector3()), pc = pole.getCenter(new Vector3()), sz = S.getSize(new Vector3());
  const along = new Vector3(sc.x - pc.x, 0, sc.z - pc.z); if (along.lengthSq() < 1e-8) return;
  const w = Math.max(.05, Math.hypot(sz.x, sz.z)), h = Math.max(.05, sz.y), dir = Math.atan2(-along.z, along.x);
  along.normalize();
  // its colours, the big pieces' only (a hem or the strip at the pole is not a stripe; a recipe's colour is in its look, its material white
  // under its pictures), from the pole out; and how much its far end narrows (a pennant's to a point), from the sheet's points out there
  const big = sheet.map(m => { B.setFromObject(m); const s = B.getSize(V); return { m, size: s.x * s.y + s.y * s.z + s.z * s.x, out: B.getCenter(V).sub(pc).dot(along) }; });
  const most = Math.max(...big.map(b => b.size)), cols = [];
  for (const { m } of big.filter(b => b.size >= most * .3).sort((a, b) => a.out - b.out)) {
    const lc = m.material?.userData?.recipe?.look?.colour, c = m.material?.color;
    cols.push(typeof lc === 'string' ? lc : '#' + (c ? c.getHexString() : 'ffffff'));
  }
  let far = -Infinity, lo = Infinity, hi = -Infinity;
  const each = f => { for (const m of sheet) { const p = m.geometry?.attributes?.position; if (p) for (let i = 0; i < p.count; i++) f(V.fromBufferAttribute(p, i).applyMatrix4(m.matrixWorld)); } };
  each(v => { far = Math.max(far, v.clone().sub(pc).dot(along)); });
  each(v => { if (v.clone().sub(pc).dot(along) > far - w * .12) { lo = Math.min(lo, v.y); hi = Math.max(hi, v.y); } });
  const taper = hi > lo ? Math.min(.92, Math.max(0, 1 - (hi - lo) / h)) : 0;
  const at = [sc.x - along.x * w / 2, S.max.y, sc.z - along.z * w / 2];
  import('../cloth.js').then(({ Cloth }) => {
    if (out.gone) return;
    out.cloth = new Cloth(view);
    out.cloth.flag({ at, size: [w, h], dir, taper: taper > .25 ? taper : 0, colours: [...new Set(cols)].slice(0, 3) });
    for (const m of sheet) m.visible = false;
  }).catch(() => {});
}

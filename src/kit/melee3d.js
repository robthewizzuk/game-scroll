// Melee in 3D: punches, kicks, shoves and swings of a bat between people standing in a world, for street fights and
// brawls in 3D games. Each move is frames, as in gs.fight's Fighter (start-up, active, recovery; hit stun, block stun,
// cancels), but where a 2D move has boxes a 3D one has a reach, an arc in front and a height. Buttons chain into
// combos (jab, cross, hook, uppercut), a blow buffered a moment early still counts, the guard blocks what comes from in
// front, a dodge steps out of the way and can't be hit for a moment, and an attack turns and steps in onto the foe it
// locks on to. It says what landed, where and how hard, in the terms gs.characters.Reactions takes, so a person who is
// hit staggers, stumbles and falls for real. Your game moves the bodies, plays the poses and keeps the score.
//
//   const { Melee, Brawler } = gs.fight;
//   reset() {
//     me = new Melee(hero, { react: heroReact });                 // hero: an Object3D (position, rotation.y), or { x, y, z, yaw }
//     them = new Melee(thug, { react: thugReact });
//     ai = new Brawler({ skill: .5 });                             // a ready-made foe
//   }
//   update(dt) {
//     if (punchTapped) me.attack('light'); if (kickTapped) me.attack('heavy'); me.block(guardHeld); if (swiped) me.dodge(swipeDir);
//     const t = ai.think(dt, them, me); them.attack(t.attack); them.block(t.block); if (t.dodge) them.dodge(t.dodge);
//     for (const hit of [...me.update(dt, [them]), ...them.update(dt, [me])]) { hit.who.hp -= hit.damage; feel.hit(...) }
//     hero.position.x += (me.walk.x + stick.x * 3) * dt ...; hero.rotation.y = me.facing ?? hero.rotation.y;
//     heroRig.play(me.pose || 'idle', me.pose ? { at: me.at } : {});
//   }
//
// A counter (me.counter(), on a button of its own) catches a blow while it is still coming: the one who swung is
// thrown off and left open, and the counter strikes back at once and can't be blocked. Each Melee says how close its
// blow is to landing (me.tell, 0..1 through its start-up, 0 when there's nothing to counter), for your game to show. A
// Gang runs a group of foes against one: they take turns (tokens: two attack at once by default, the rest circle at a
// ring round the player, spread out, guard up), and learn what works against this player, as the fight goes on.
//
// A grab (attack('grab'), fists only) takes hold: the two are paired, the one held placed in front of the holder and
// facing them, and while holding, 'light' is a knee, 'heavy' throws them the way the holder faces (or throwDir), 'push'
// shoves them off. The one held struggles free by pressing (any button), and a blow on the holder from anyone else breaks
// it. me.pair says who is with whom and in which paired move, for the poses of both. Given finishes (a Finishes: the
// world's walls, bins, lamp posts, parked cars and benches, gs.city's city.finishSpots), 'heavy' near one is a finish
// instead of a throw: the one held is walked to it and slammed into it, out of the fight (a knockout, cartoon style).
//
// With react (a Reactions on that body) a hit is passed on to it (react.hit, trip, fall); without, read hit.push and hit.at
// and do it yourself. Positions are metres with y up; yaw 0 faces +z (as rotation.y and gs.poses figures).

const FRAME = 1 / 60;
const hyp = (x, z) => Math.sqrt(x * x + z * z);
const wrap = a => Math.atan2(Math.sin(a), Math.cos(a));
const HEIGHT = { high: 1.55, mid: 1.15, low: .35 };

/**
 * Fists and feet. Each move: button ('light' | 'heavy' | your own), start, active, recover (frames), reach (metres from
 * the body's middle to the end of the blow), arc (radians in front it sweeps), height ('high' | 'mid' | 'low'), damage,
 * push (metres a second it shoves the one hit), stun (frames they can't act), lunge (metres it steps in while starting),
 * then ({ button: next move }: a combo), knock (the blow puts them down), trip (low: takes their feet), pose, armed (a
 * weapon swings it).
 */
export const FISTS = {
  jab: { button: 'light', start: 5, active: 3, recover: 9, reach: .95, arc: .7, height: 'high', damage: 5, push: .9, stun: 14, lunge: .25, then: { light: 'cross', heavy: 'knee' }, pose: 'jab' },
  cross: { button: 'light', start: 6, active: 3, recover: 11, reach: 1.0, arc: .7, height: 'high', damage: 7, push: 1.3, stun: 16, lunge: .3, then: { light: 'hook', heavy: 'kick' }, pose: 'cross' },
  hook: { button: 'light', start: 8, active: 4, recover: 14, reach: .9, arc: 1.4, height: 'high', damage: 9, push: 2.0, stun: 20, lunge: .2, then: { light: 'uppercut' }, pose: 'hook' },
  uppercut: { button: 'light', start: 10, active: 4, recover: 20, reach: .8, arc: .8, height: 'high', damage: 14, push: 3.2, up: 1.2, stun: 30, lunge: .25, knock: true, pose: 'uppercut' },
  kick: { button: 'heavy', start: 11, active: 4, recover: 18, reach: 1.3, arc: .8, height: 'mid', damage: 11, push: 2.6, stun: 24, lunge: .3, then: { light: 'jab' }, pose: 'kick' },
  knee: { button: 'heavy', start: 7, active: 3, recover: 14, reach: .75, arc: .8, height: 'mid', damage: 9, push: 1.6, stun: 22, lunge: .35, then: { light: 'hook' }, pose: 'knee' },
  sweep: { button: 'low', start: 9, active: 4, recover: 20, reach: 1.25, arc: 1.2, height: 'low', damage: 6, push: 1.2, stun: 30, trip: true, pose: 'sweep' },
  shove: { button: 'push', start: 6, active: 4, recover: 14, reach: .9, arc: 1.0, height: 'mid', damage: 2, push: 3.0, stun: 18, lunge: .3, unblockable: true, pose: 'shove' },
  // (a grab: takes hold, nothing more, and no guard stops it: Melee.grab)
  grab: { button: 'grab', start: 6, active: 3, recover: 16, reach: .8, arc: .9, height: 'mid', damage: 0, push: 0, stun: 0, lunge: .4, unblockable: true, grab: true, pose: 'grab' },
  // (counter(): the blow struck back with once a blow coming in is caught. Never pressed as a button of its own)
  counter: { button: 'counter', start: 3, active: 3, recover: 12, reach: 1.05, arc: 1.4, height: 'high', damage: 12, push: 2.6, stun: 30, lunge: .4, unblockable: true, then: { light: 'cross', heavy: 'kick' }, pose: 'hook', counter: false },
};
/** Swinging something held (a bat, a pipe, a stick): wider and longer, slower to start. */
export const SWINGS = {
  swing: { button: 'light', start: 12, active: 5, recover: 16, reach: 1.55, arc: 1.9, height: 'high', damage: 16, push: 2.6, stun: 24, lunge: .25, then: { light: 'backhand', heavy: 'overhead' }, pose: 'swing', armed: true },
  backhand: { button: 'light', start: 10, active: 5, recover: 18, reach: 1.5, arc: 1.9, height: 'high', damage: 16, push: 2.8, stun: 24, lunge: .2, then: { heavy: 'overhead' }, pose: 'backhand', armed: true },
  overhead: { button: 'heavy', start: 18, active: 4, recover: 24, reach: 1.45, arc: .7, height: 'high', damage: 28, push: 3.4, stun: 34, lunge: .35, knock: true, pose: 'overhead', armed: true },
  jabWith: { button: 'push', start: 6, active: 3, recover: 12, reach: 1.25, arc: .6, height: 'mid', damage: 7, push: 2.6, stun: 18, lunge: .3, unblockable: true, pose: 'shove', armed: true },
  sweep: FISTS.sweep,
  counter: { button: 'counter', start: 4, active: 4, recover: 14, reach: 1.5, arc: 1.9, height: 'high', damage: 18, push: 2.8, stun: 30, lunge: .35, unblockable: true, pose: 'backhand', armed: true, counter: false },
};
// a shield's bash (with a shield, on 'push'): it knocks the guard aside and can't be blocked
const BASH = { button: 'push', start: 6, active: 4, recover: 14, reach: .95, arc: 1.3, height: 'mid', damage: 4, push: 3.4, stun: 30, lunge: .4, unblockable: true, guardBreak: true, pose: 'bash', shield: true, edge: 'blunt' };
const KICK = { ...FISTS.shove, pose: 'shove', armed: false };
/** A one-handed sword (a dagger with weapon.quick): a cut from the right, one back from the left, a chop down, a thrust, a cut at the legs; a shield's bash. */
export const BLADES = {
  slash: { button: 'light', start: 8, active: 4, recover: 12, reach: 1.3, arc: 1.6, height: 'high', damage: 14, push: 1.6, stun: 20, lunge: .3, then: { light: 'cutBack', heavy: 'thrust' }, pose: 'slash', armed: true },
  cutBack: { button: 'light', start: 7, active: 4, recover: 14, reach: 1.3, arc: 1.6, height: 'high', damage: 13, push: 1.6, stun: 20, lunge: .2, then: { light: 'chop', heavy: 'thrust' }, pose: 'cutBack', armed: true },
  chop: { button: 'light', start: 13, active: 4, recover: 20, reach: 1.25, arc: .6, height: 'high', damage: 22, push: 2.4, stun: 30, lunge: .3, pose: 'chop', armed: true },
  thrust: { button: 'heavy', start: 10, active: 3, recover: 16, reach: 1.6, arc: .35, height: 'mid', damage: 18, push: 1.4, stun: 22, lunge: .45, edge: 'point', then: { light: 'slash' }, pose: 'thrust', armed: true },
  lowCut: { button: 'low', start: 9, active: 4, recover: 16, reach: 1.2, arc: 1.4, height: 'low', damage: 10, push: .8, stun: 22, lunge: .2, pose: 'lowCut', armed: true },
  bash: BASH, shove: KICK,
};
/** An axe or a mace in one hand: wide hacks, a blow from overhead that puts them down, a hook that pulls the guard aside. */
export const AXES = {
  hack: { button: 'light', start: 11, active: 4, recover: 15, reach: 1.25, arc: 1.7, height: 'high', damage: 18, push: 2.2, stun: 24, lunge: .3, then: { light: 'hackBack', heavy: 'cleave' }, pose: 'slash', armed: true },
  hackBack: { button: 'light', start: 10, active: 4, recover: 17, reach: 1.25, arc: 1.7, height: 'high', damage: 17, push: 2.2, stun: 24, lunge: .2, then: { heavy: 'cleave' }, pose: 'cutBack', armed: true },
  cleave: { button: 'heavy', start: 17, active: 4, recover: 24, reach: 1.25, arc: .6, height: 'high', damage: 30, push: 3.2, stun: 34, lunge: .35, knock: true, pose: 'chop', armed: true },
  hook: { button: 'low', start: 9, active: 4, recover: 16, reach: 1.15, arc: 1.0, height: 'mid', damage: 6, push: -1.2, stun: 26, lunge: .2, guardBreak: true, pose: 'hook', armed: true },
  bash: BASH, shove: KICK,
};
/** A spear in both hands: quick thrusts that keep a foe out, a hard one high, a sweep of the legs, a shove with the shaft. */
export const SPEARS = {
  thrust: { button: 'light', start: 7, active: 3, recover: 12, reach: 2.1, arc: .3, height: 'mid', damage: 13, push: 1.8, stun: 18, lunge: .25, edge: 'point', then: { light: 'thrust2', heavy: 'lunge' }, pose: 'spearThrust', armed: true },
  thrust2: { button: 'light', start: 6, active: 3, recover: 14, reach: 2.1, arc: .3, height: 'mid', damage: 13, push: 1.8, stun: 18, lunge: .2, edge: 'point', then: { heavy: 'lunge' }, pose: 'spearThrust', armed: true },
  lunge: { button: 'heavy', start: 13, active: 4, recover: 20, reach: 2.4, arc: .3, height: 'high', damage: 22, push: 2.8, stun: 28, lunge: .7, edge: 'point', pose: 'spearLunge', armed: true },
  sweep: { button: 'low', start: 10, active: 4, recover: 20, reach: 1.9, arc: 1.4, height: 'low', damage: 7, push: 1.2, stun: 30, trip: true, pose: 'spearSweep', armed: true, edge: 'blunt' },
  shaft: { button: 'push', start: 6, active: 4, recover: 14, reach: 1.0, arc: 1.0, height: 'mid', damage: 3, push: 3.2, stun: 22, lunge: .3, unblockable: true, pose: 'shove', armed: true, edge: 'blunt' },
};
/** A staff in both hands: swings from either side, a jab with its end, a blow from overhead, a sweep. */
export const STAVES = {
  swing: { ...SWINGS.swing, damage: 13, reach: 1.6, then: { light: 'backhand', heavy: 'jab' }, edge: 'blunt' },
  backhand: { ...SWINGS.backhand, damage: 13, reach: 1.6, then: { light: 'overhead', heavy: 'jab' }, edge: 'blunt' },
  overhead: { ...SWINGS.overhead, damage: 22, reach: 1.55, edge: 'blunt' },
  jab: { button: 'heavy', start: 7, active: 3, recover: 13, reach: 1.7, arc: .4, height: 'mid', damage: 9, push: 2.6, stun: 20, lunge: .3, then: { light: 'swing' }, pose: 'spearThrust', armed: true, edge: 'blunt' },
  sweep: { button: 'low', start: 10, active: 4, recover: 18, reach: 1.7, arc: 1.6, height: 'low', damage: 6, push: 1.2, stun: 30, trip: true, pose: 'spearSweep', armed: true, edge: 'blunt' },
  shaft: SPEARS.shaft,
};
/**
 * Each weapon's numbers for Melee (gs.combat's ARSENAL[kind].melee is the same): reach, damage, arc over its move set's,
 * moves (the set's name), edge ('cut' | 'point' | 'blunt': how armour takes it), quick (a dagger: its moves start and end
 * sooner), hands, wear (blows that land before it breaks; none: it doesn't). shield: how a shield guards (arc it covers, chip of a blow that gets through, parry frames).
 */
export const ARMS = {
  bat: { reach: 0, damage: 1, arc: 0, edge: 'blunt', wear: 14 }, pipe: { reach: -.08, damage: 1.1, arc: -.1, edge: 'blunt', wear: 24 },
  wrench: { reach: -.45, damage: .9, arc: -.3, edge: 'blunt', wear: 30 }, baton: { reach: -.25, damage: .7, arc: 0, edge: 'blunt', wear: 40 },
  // (what lies about a street: a plank off a skip, a broom, a shop's umbrella, a bin's lid; they break after `wear` blows that land)
  plank: { reach: .05, damage: .85, arc: .1, edge: 'blunt', wear: 6 }, broom: { moves: 'STAVES', reach: -.1, damage: .55, arc: 0, edge: 'blunt', hands: 2, wear: 5 },
  umbrella: { reach: -.1, damage: .45, arc: -.2, edge: 'blunt', wear: 4 }, lid: { reach: -.5, damage: .6, arc: .2, edge: 'blunt', wear: 8 },
  sword: { moves: 'BLADES', reach: 0, damage: 1, arc: 0, edge: 'cut', hands: 1 },
  longsword: { moves: 'BLADES', reach: .2, damage: 1.3, arc: 0, edge: 'cut', hands: 2 },
  dagger: { moves: 'BLADES', reach: -.45, damage: .6, arc: -.3, edge: 'point', quick: .7, hands: 1 },
  axe: { moves: 'AXES', reach: 0, damage: 1, arc: 0, edge: 'cut', hands: 1 },
  mace: { moves: 'AXES', reach: -.1, damage: 1, arc: 0, edge: 'blunt', hands: 1 },
  spear: { moves: 'SPEARS', reach: 0, damage: 1, arc: 0, edge: 'point', hands: 2 },
  staff: { moves: 'STAVES', reach: 0, damage: 1, arc: 0, edge: 'blunt', hands: 2 },
};
export const SHIELD = { arc: 2.6, chip: 0, parry: 10 };
// a move set without a counter of its own strikes back with its first light move, quicker and unblockable
const counterOf = moves => moves.counter || (() => { const k = Object.keys(moves).find(k => moves[k].button === 'light') || Object.keys(moves)[0]; const m = moves[k]; return { ...m, button: 'counter', start: Math.min(4, m.start), lunge: Math.max(.3, m.lunge || 0), unblockable: true, then: null, counter: false }; })();
/** A counter press is kept this long (s), and one that caught nothing can't be pressed again for COUNTER_LOCK (s): no counters by mashing. */
export const COUNTER_KEEP = .2, COUNTER_LOCK = .45;
/**
 * Holding someone (Melee grab): how far in front the one held is kept (m), the most seconds a hold lasts, a knee's damage
 * and the most of them a hold gives, a throw's speed (m/s, and up), how much of the grip each press of the one held takes
 * (1 is all of it; it comes back slowly), the paired moves' lengths (s).
 */
/**
 * Finishes on things in the world, by kind: how far out from the thing the one held ends up (off, m), how long the paired
 * move takes (len, s), when it lands (at, 0..1 of it), its damage, the push into the thing (m/s), and the holder's pose.
 * A spot is { x, z, kind, face (the yaw its open side faces, for walls and cars), y }.
 */
export const FINISHES = {
  wall: { off: .42, len: .85, at: .58, damage: 45, push: 1.6, pose: 'slam' },
  post: { off: .45, len: .9, at: .6, damage: 45, push: 1.4, pose: 'slam' },
  bin: { off: .3, len: 1.0, at: .62, damage: 40, push: .6, pose: 'slam', stays: true },
  car: { off: .85, len: .9, at: .58, damage: 45, push: 1.2, pose: 'slam' },
  bench: { off: .55, len: .9, at: .6, damage: 40, push: 2.4, pose: 'slam' },
};
/**
 * The things in the world a hold can finish on: spots ([{ x, z, kind, face, y }]) or a function (x, z, r) => spots near
 * there (gs.city: (x, z, r) => city.finishSpots(x, z, r)); reach (m, 2.4) from the one held. near(m) is the one a holder
 * would use now (for a prompt), or null.
 */
export class Finishes {
  constructor(spots = [], { reach = 2.4 } = {}) { this.find = typeof spots === 'function' ? spots : null; this.spots = this.find ? [] : spots.slice(); this.reach = reach; }
  add(spot) { this.spots.push(spot); return this; }
  near(m) {
    const f = m.holding; if (!f) return null;
    const q = f.pos, p = m.pos, list = this.find ? this.find(q.x, q.z, this.reach + 1) || [] : this.spots; let best = null, bd = this.reach;
    for (const s of list) {
      if (!FINISHES[s.kind] || s.taken) continue;
      const d = hyp(s.x - q.x, s.z - q.z); if (d > bd) continue;
      // (a wall or a car only from its open side; and not one behind the holder)
      if (s.face != null && Math.sin(s.face) * (q.x - s.x) + Math.cos(s.face) * (q.z - s.z) < -.1) continue;
      if ((s.x - p.x) * (q.x - p.x) + (s.z - p.z) * (q.z - p.z) < -.2) continue;
      best = s; bd = d;
    }
    return best;
  }
}
/**
 * Weapons lying about (a street's, ones dropped or taken off someone): add(kind, x, z) or drop(weapon, x, z) (one let go
 * keeps its blows left); near(m, r) the nearest within r (1.1 m) of a Melee, for a prompt; take(m, item) arms m with it
 * and takes it off the ground. items: [{ kind, x, z, weapon }] for the game to draw.
 */
export class Weapons {
  constructor() { this.items = []; }
  add(kind, x, z, o = {}) { const A = ARMS[kind]; if (!A) throw new Error(`gs.fight.Weapons: '${kind}' is not a weapon (try ${Object.keys(ARMS).join(', ')})`); const it = { kind, x, z, y: o.y ?? 0, turn: o.turn ?? 0, weapon: { kind, ...A, left: A.wear ?? Infinity } }; this.items.push(it); return it; }
  drop(w, x, z, o = {}) { if (!w || w.broken) return null; const it = { kind: w.kind, x, z, y: o.y ?? 0, turn: o.turn ?? 0, weapon: w }; this.items.push(it); return it; }
  near(m, r = 1.1) { const p = m.pos; let best = null, bd = r; for (const it of this.items) { const d = hyp(it.x - p.x, it.z - p.z); if (d < bd) { bd = d; best = it; } } return best; }
  take(m, it = this.near(m)) { const i = this.items.indexOf(it); if (i < 0 || m.holding || m.heldBy) return null; this.items.splice(i, 1); const was = m.disarm(); if (was) this.drop(was, m.pos.x, m.pos.z); m.arm(it.weapon); return it.weapon; }
}
export const HOLD = { gap: .62, most: 4, knee: 8, knees: 3, throwV: 5.5, throwUp: 1.4, press: .14, regrip: .12, kneeT: .45, throwT: .5 };
/** The move sets by name (an ARMS entry's moves). */
export const MOVESETS = { FISTS, SWINGS, BLADES, AXES, SPEARS, STAVES };
// how much of a blow armour takes, by what it is (plate, brigandine, leather, a helm), by how the blow lands (its edge)
const PROTECT = { plate: .6, brigandine: .45, leather: .25, helmet: .5, nasal: .45, kettle: .5, sallet: .55, great: .6, circlet: 0 };
const EDGE = { cut: 1, point: .7, blunt: .45 };
const AT = { high: ['head', 'chest', 'shoulders'], mid: ['chest', 'arms', 'hands', 'thighs'], low: ['thighs', 'shins', 'feet'] };

/**
 * One person's melee. body: an Object3D (position, rotation.y) or { x, y, z, yaw }. moves (FISTS); radius (.35) and
 * height (1.8) of the body to hit; lock: metres it looks for a foe to lock on to (3.5); turn: radians a second it turns
 * onto them while attacking (10); react: a gs.characters.Reactions on this body (hits on it are passed on); buffer:
 * seconds a press is kept (.25); weapon: { reach, damage, arc } added to the moves (a bat: reach .5, damage 1.6 times), or a
 * kind of ARMS ('sword', 'axe', 'spear'...): its numbers and its move set (BLADES, AXES, SPEARS, STAVES) when
 * moves isn't given. shield: true (or { arc, chip, parry }): the guard covers a wider arc and low blows, nothing gets through it,
 * the parry window is longer and 'push' bashes. parry: frames before a blow lands that a guard raised then parries it (6):
 * nothing gets through and the one who swung is left open. armour: 0..1 of a blow it takes, { high, mid, low }, or 'auto' (what
 * a gs.models.human body wears: plate takes more than leather, and a blunt blow gets through armour better than a cut).
 */
export class Melee {
  constructor(body, { moves = null, radius = .35, height = 1.8, lock = 3.5, turn = 10, react = null, buffer = .25, weapon = null, hp = 100, shield = null, parry = 6, armour = 0, finishes = null } = {}) {
    if (typeof weapon === 'string') { const A = ARMS[weapon]; if (!A) throw new Error(`gs.fight.Melee: '${weapon}' is not a weapon to fight with (try ${Object.keys(ARMS).join(', ')})`); weapon = { kind: weapon, ...A }; }
    const hand = moves && !weapon ? moves : FISTS;   // (what it fights with once it has nothing in its hands)
    moves ||= MOVESETS[weapon?.moves] || (weapon ? SWINGS : FISTS);
    if (weapon) weapon = { ...weapon, left: weapon.left ?? weapon.wear ?? Infinity };
    if (shield === true || typeof shield === 'string') shield = { ...SHIELD }; else if (shield) shield = { ...SHIELD, ...shield };
    Object.assign(this, { body, moves, hand, radius, height, lockRange: lock, turnRate: turn, react, buffer, weapon, hp, maxHp: hp, shield, parryWindow: shield?.parry ?? parry, armour, finishes, takes: false });
    // (the pose for the guard: fists up, a shield up, a blade or a spear held out)
    this.guardPose = shield ? 'shieldUp' : weapon?.moves === 'SPEARS' || weapon?.moves === 'STAVES' ? 'spearGuard' : weapon?.moves ? 'armed' : 'guard';
    this.handlers = {}; this.reset();
  }
  /** Takes up a weapon (a kind of ARMS, or { kind, reach, damage, arc, moves, wear, left }): its move set and guard, its blows left. Returns it. */
  arm(weapon) {
    if (typeof weapon === 'string') { const A = ARMS[weapon]; if (!A) throw new Error(`gs.fight.Melee: '${weapon}' is not a weapon to fight with (try ${Object.keys(ARMS).join(', ')})`); weapon = { kind: weapon, ...A }; }
    this.weapon = { ...weapon, left: weapon.left ?? weapon.wear ?? Infinity }; this.moves = MOVESETS[weapon.moves] || SWINGS; this._counter = null;
    this.guardPose = this.shield ? 'shieldUp' : weapon.moves === 'SPEARS' || weapon.moves === 'STAVES' ? 'spearGuard' : weapon.moves ? 'armed' : 'guard';
    if (this.move) { this.move = null; this.name = null; this.combo = 0; }
    this.emit('armed', this.weapon); return this.weapon;
  }
  /** Lets go of its weapon (dropped, taken off it, or broken): back to its hands. Returns the weapon ({ kind, left, ... }), or null. */
  disarm() {
    const w = this.weapon; if (!w) return null;
    this.weapon = null; this.moves = this.hand; this._counter = null; this.guardPose = this.shield ? 'shieldUp' : 'guard';
    if (this.move?.armed) { this.move = null; this.name = null; this.combo = 0; }
    this.emit('unarmed', w); return w;
  }
  reset() {
    this.move = null; this.name = null; this.frame = 0; this.acc = 0; this.stun = 0; this.stop = 0; this.hitThis = new Set();
    this.guard = false; this.dodgeT = 0; this.dodgeDir = null; this.pressed = null; this.pressT = 0; this.target = null; this.hurtT = 0; this.combo = 0;
    this.walk = { x: 0, z: 0 }; this.facing = null; this.pose = null; this.at = 0; this.hits = []; this.down = false; this.guardT = 0; this.guardDown = 0; this.open = 0;
    this.counterT = 0; this.counterLock = 0; this.caught = null; this.counters = 0;
    this.holding = null; this.heldBy = null; this.pair = null; this.pull = null; this.grip = 1; this.holdT = 0; this.knees = 0; this.throwDir = null; this.finishNear = null; this.finishing = null; this.out = false;
    return this;
  }
  on(ev, fn) { (this.handlers[ev] ||= []).push(fn); return this; }
  emit(ev, ...a) { for (const f of this.handlers[ev] || []) f(...a); }
  // where it is and which way it faces
  get pos() { const b = this.body, p = b.position || b; return { x: p.x, y: p.y ?? 0, z: p.z }; }
  get yaw() { const b = this.body; return b.rotation ? b.rotation.y : b.yaw ?? 0; }
  /** 'start' | 'active' | 'recover' | 'stun' | 'dodge' | 'block' | 'idle' */
  get phase() {
    if (this.stun > 0) return 'stun'; if (this.dodgeT > 0) return 'dodge';
    const m = this.move; if (!m) return this.guard ? 'block' : 'idle';
    return this.frame < m.start ? 'start' : this.frame < m.start + m.active ? 'active' : 'recover';
  }
  /** Doing something it can't just stop (a move, stunned, dodging). */
  get busy() { return this.stun > 0 || this.dodgeT > 0 || !!this.move || !!this.holding || !!this.heldBy; }
  /** Can't be hit now (the middle of a dodge, or down). */
  get untouchable() { return this.dodgeT > .1 || this.react?.state === 'down' || this.react?.state === 'falling'; }
  /** Presses a button ('light', 'heavy', 'low', 'push' or your own); kept for `buffer` seconds, so a press a moment early in a combo counts. */
  attack(button) { if (button) { this.pressed = button; this.pressT = this.buffer; } return this; }
  /** Holds the guard up (or not): blocks what comes from in front, except unblockable moves. Raised just before a blow lands (parry frames), it parries it. */
  block(on = true) { on = !!on && this.guardDown <= 0; if (on && !this.guard) this.guardT = 0; this.guard = on; return this; }
  /**
   * Counters (a button of its own): a blow coming at this one, still in its start-up (or its first frame out), is caught
   * on the next update: the one who swung is thrown off and left open, and this one strikes back at once with its set's
   * counter (FISTS.counter; unblockable). Kept COUNTER_KEEP s, so a press a moment early counts; one that caught nothing
   * locks it for COUNTER_LOCK s. Events: 'counter' on this one, 'countered' on the one caught. False while it can't.
   */
  counter() { if (this.counterLock > 0 || this.stun > 0 || this.react?.busy) return false; this.counterT = COUNTER_KEEP; return true; }
  /** How close this one's blow is to landing, 0..1 through its start-up (1: it lands now), for a game to show; 0 with nothing coming that can be countered. */
  get tell() { const m = this.move; if (!m || m.counter === false || this.hitThis.size || this.phase === 'recover') return 0; return Math.min(1, (this.frame + this.acc / FRAME) / Math.max(1, m.start)); }
  /** The guard was raised in time to parry what lands now. */
  get parrying() { return this.guard && this.guardT <= this.parryWindow / 60; }
  /** How much of a blow at a height ('high' | 'mid' | 'low') with an edge ('cut' | 'point' | 'blunt') the armour takes, 0..1. */
  protect(height = 'mid', edge = 'cut') {
    let a = this.armour; if (!a) return 0;
    if (a === 'auto') { const worn = this.body?.armour?.worn; if (!worn) return 0; const at = AT[height] || AT.mid; a = at.reduce((t, sl) => t + (PROTECT[worn[sl]] || 0), 0) / at.length; }
    else if (typeof a === 'object') a = a[height] ?? 0;
    return Math.max(0, Math.min(.9, a * (EDGE[edge] ?? 1)));
  }
  /** Steps quickly out of the way ({ x, z }: which way, in the world); for most of it nothing can hit it. */
  dodge(dir) {
    if (this.holding || this.heldBy || this.stun > 0 || this.dodgeT > 0 || (this.move && this.phase !== 'recover')) return false;
    const l = hyp(dir.x, dir.z) || 1; this.dodgeDir = { x: dir.x / l, z: dir.z / l }; this.dodgeT = .4; this.move = null; this.name = null; this.combo = 0; this.emit('dodge'); return true;
  }
  // a move's numbers with the weapon's added
  stats(m) {
    const w = m.armed !== false && this.weapon; if (!w) return m;
    const q = w.quick || 1, f = n => Math.max(1, Math.round(n * q));
    return { ...m, reach: m.reach + (w.reach || 0), damage: m.damage * (w.damage || 1), arc: m.arc + (w.arc || 0), edge: m.edge || w.edge || 'cut', ...(q !== 1 ? { start: f(m.start), recover: f(m.recover) } : {}) };
  }
  /** The nearest foe in front within reach to lock on to, of a list (each a Melee, or { x, z } / an Object3D). */
  pick(foes) {
    const p = this.pos, y = this.yaw; let best = null, bs = Infinity;
    for (const f of foes) {
      if (f === this || f.hp <= 0) continue; const q = f.pos || f.position || f, dx = q.x - p.x, dz = q.z - p.z, d = hyp(dx, dz); if (d > this.lockRange) continue;
      const off = Math.abs(wrap(Math.atan2(dx, dz) - y)), score = d + off * 1.2; if (off > 1.9) continue;
      if (score < bs) { bs = score; best = f; }
    }
    return best;
  }
  start(name) {
    const m = this.moves[name] || (name === 'counter' ? (this._counter ||= counterOf(this.moves)) : null); if (!m) return false;
    this.move = this.stats(m); this.name = name; this.frame = 0; this.acc = 0; this.lunged = 0; this.hitThis.clear(); this.combo = this.combo + 1;
    this.emit('start', name); return true;
  }
  /**
   * Each frame: steps the frames, takes a buffered press (a combo's next move, or a new one), turns and steps in onto the
   * foe locked on to, and tests the blow against foes (Melee, or bodies with position: anything with hp <= 0 is skipped).
   * Returns the hits it landed this frame: [{ who, move, name, blocked, parried, damage, soaked (what armour took), at, push,
   * knock, trip, shield (a shield took it), guardBroken }]; events 'hit' / 'blocked' / 'parried' on the one who struck, 'hurt' /
   * 'block' / 'parry' on the one struck. After: walk ({ x, z }
   * metres a second to move the body by), facing (yaw to turn to, or null), pose and at (the move's pose and how far
   * through it, 0..1), phase.
   */
  update(dt, foes = []) {
    this.hits = []; this.walk = { x: 0, z: 0 }; this.facing = null;
    if (this.guard) this.guardT += dt; if (this.guardDown > 0) { this.guardDown -= dt; this.guard = false; } if (this.open > 0) this.open -= dt;
    if (this.pressT > 0) { this.pressT -= dt; if (this.pressT <= 0) this.pressed = null; }
    this.caught = null; if (this.counterLock > 0) this.counterLock -= dt;
    if (this.counterT > 0) { if (this.catchBlow(foes)) this.counterT = 0; else if ((this.counterT -= dt) <= 0) this.counterLock = COUNTER_LOCK; }
    if (this.react?.busy) { if (this.holding || this.heldBy) this.release(); this.move = null; this.name = null; this.pose = null; this.combo = 0; return this.hits; }   // (off balance: the body is the Reactions' now)
    if (this.holding) { this.holdStep(dt); return this.hits; }
    if (this.heldBy) { this.heldStep(dt); return this.hits; }
    if (this.stop > 0) { this.stop -= dt; this.posed(); return this.hits; }
    if (this.shoved) { const s = this.shoved; this.walk = { x: s.x, z: s.z }; if ((s.t -= dt) <= 0) this.shoved = null; }
    if (this.dodgeT > 0) {
      this.dodgeT -= dt; const v = this.dodgeT > .12 ? 5.5 : 1.5; this.walk = { x: this.dodgeDir.x * v, z: this.dodgeDir.z * v };
      this.posed(); return this.hits;
    }
    // a press: a combo's next move once this one has come out, or a fresh move when free
    if (this.pressed && this.stun <= 0) {
      const m = this.move, next = m ? m.then?.[this.pressed] : null;
      const can = !m ? true : next && this.phase !== 'start' && (this.hitThis.size > 0 || this.phase === 'recover');
      const ok = k => this.moves[k].button === this.pressed && (this.weapon || !this.moves[k].armed) && (!this.moves[k].shield || this.shield);
      const name = m ? next : Object.keys(this.moves).find(ok);
      if (can && name && this.start(name)) { this.pressed = null; this.target = this.pick(foes); }
    }
    if (!this.move) this.combo = this.combo && this.stun <= 0 ? this.combo : 0;
    this.acc += dt;
    while (this.acc >= FRAME) {
      this.acc -= FRAME;
      if (this.stun > 0) { this.stun--; continue; }
      const m = this.move; if (!m) continue;
      const was = this.phase; this.frame++;
      if (was === 'start' && this.phase === 'active') this.emit('active', this.name, m);
      if (this.frame >= m.start + m.active + m.recover) { this.emit('end', this.name); this.move = null; this.name = null; this.combo = 0; }
    }
    const m = this.move;
    if (m) {
      // turn onto the foe locked on to, and step in during the start-up to bring the blow into reach
      const t = this.target, p = this.pos;
      if (t && (t.hp ?? 1) > 0) {
        const q = t.pos || t.position || t, dx = q.x - p.x, dz = q.z - p.z, d = hyp(dx, dz), want = Math.atan2(dx, dz), y = this.yaw;
        this.facing = y + Math.max(-this.turnRate * dt, Math.min(this.turnRate * dt, wrap(want - y)));
        const gap = d - ((t.radius ?? .35) + m.reach * .85);
        if (this.phase === 'start' && gap > 0 && m.lunge) {   // (up to twice its lunge, spread over the start-up frames left)
          const left = Math.max(FRAME, (m.start - this.frame) * FRAME - this.acc), go = Math.min(gap, m.lunge * 2 - (this.lunged || 0)), v = Math.max(0, go / left);
          this.walk = { x: dx / d * v, z: dz / d * v }; this.lunged = (this.lunged || 0) + v * dt;
        }
      } else if (this.phase === 'start' && m.lunge) { const y = this.yaw, v = m.lunge / (m.start * FRAME) * .6; this.walk = { x: Math.sin(y) * v, z: Math.cos(y) * v }; }
      if (this.phase === 'active') for (const f of foes) { if (f !== this) this.test(f, m); }
    }
    this.posed();
    return this.hits;
  }
  // a grab landed: the two paired, this one holding
  take(f) {
    this.move = null; this.name = null; this.combo = 0; this.holding = f; this.holdT = 0; this.knees = 0; this.pressed = null; this.pairT = 0; this.pairMove = 'clinch';
    f.move = null; f.name = null; f.combo = 0; f.stun = 0; f.guard = false; f.dodgeT = 0; f.heldBy = this; f.grip = 1; f.pressed = null; f.counterT = 0;
    this.pair = { with: f, as: 'holding', move: 'clinch', at: 0 }; f.pair = { with: this, as: 'held', move: 'clinch', at: 0 };
    this.emit('grab', { who: f, by: this }); f.emit('grabbed', { who: f, by: this });
  }
  /** Lets go of whoever this one holds, or is held by (push: { x, z } m/s the one held goes off with; stun: their frames). */
  release(push = null, stun = 0) {
    const h = this.holding ? this : this.heldBy, f = this.holding || (this.heldBy ? this : null); if (!h || !f) return this;
    h.holding = null; h.pair = null; f.heldBy = null; f.pair = null; f.pull = null; h.pairMove = null; if (h.finishing) { h.finishing.spot.taken = false; h.finishing = null; } h.finishNear = null;
    if (push) { f.shoved = { x: push.x, z: push.z, t: .3 }; } if (stun) f.stun = Math.max(f.stun, stun);
    h.emit('let go', { who: f, by: h }); f.emit('free', { who: f, by: h });
    return this;
  }
  // holding: the one held kept in front, facing this one; a knee, a throw or a shove off, by the press
  holdStep(dt) {
    const f = this.holding, p = this.pos, y = this.facing ?? this.yaw, q = f.pos;
    if (this.pairMove === 'finish') { this.finishStep(dt); return; }
    if ((f.hp ?? 1) <= 0 || hyp(q.x - p.x, q.z - p.z) > 1.8 || (this.holdT += dt) > HOLD.most) { this.release(); this.posed(); return; }
    this.finishNear = this.finishes ? this.finishes.near(this) : null;
    const sx = p.x + Math.sin(y) * HOLD.gap, sz = p.z + Math.cos(y) * HOLD.gap, k = Math.min(1, dt * 14) / Math.max(dt, 1e-3), cap = 6;
    let vx = (sx - q.x) * k, vz = (sz - q.z) * k; const v = hyp(vx, vz); if (v > cap) { vx *= cap / v; vz *= cap / v; }
    f.pull = { x: vx, z: vz, face: y + Math.PI };
    const H = this.pair, F = f.pair;
    if (this.pairMove === 'clinch' && this.pressed) {
      const b = this.pressed; this.pressed = null;
      if (b === 'light' && this.knees < HOLD.knees) { this.pairMove = 'knee'; this.pairT = 0; this.struck = false; }
      else if (b === 'heavy' && this.finishNear) { this.finish(this.finishNear); return; }
      else if (b === 'heavy' || b === 'light') { this.pairMove = 'throw'; this.pairT = 0; this.struck = false; }
      else if (b === 'push') { const d = { x: Math.sin(y) * 3, z: Math.cos(y) * 3 }; this.release(d, 20); this.posed(); return; }
    }
    if (this.pairMove !== 'clinch') {
      const len = this.pairMove === 'knee' ? HOLD.kneeT : HOLD.throwT; this.pairT += dt; const at = this.pairT / len;
      if (this.pairMove === 'knee' && !this.struck && at > .4) {
        this.struck = true; this.knees++; const dmg = Math.round(HOLD.knee * (1 - (f.protect?.('mid', 'blunt') ?? 0)));
        if (f.hp != null) f.hp = Math.max(0, f.hp - dmg); f.grip = Math.min(1, f.grip + .25);
        const hit = { who: f, by: this, move: { height: 'mid', damage: HOLD.knee }, name: 'knee', blocked: false, parried: false, damage: dmg, soaked: HOLD.knee - dmg, at: { x: q.x, y: (q.y ?? 0) + 1.0, z: q.z }, push: { x: 0, y: 0, z: 0 }, knock: false, trip: false, combo: this.knees, shield: false, guardBroken: false, paired: true, left: f.hp };
        this.hits.push(hit); this.emit('hit', hit); f.emit('hurt', hit); f.stop = this.stop = 4 * FRAME;
      }
      if (this.pairMove === 'throw' && !this.struck && at > .6) {
        this.struck = true; const d = this.throwDir || { x: Math.sin(y + .5), z: Math.cos(y + .5) }, l = hyp(d.x, d.z) || 1, dir = { x: d.x / l, z: d.z / l };
        const push = { x: dir.x * HOLD.throwV, y: HOLD.throwUp, z: dir.z * HOLD.throwV };
        const hit = { who: f, by: this, move: { height: 'mid', damage: 6 }, name: 'throw', blocked: false, parried: false, damage: 6, soaked: 0, at: { x: q.x, y: (q.y ?? 0) + 1.0, z: q.z }, push, knock: true, trip: false, combo: this.knees, shield: false, guardBroken: false, paired: true, thrown: true };
        if (f.hp != null) { f.hp = Math.max(0, f.hp - 6); hit.left = f.hp; }
        this.release(null, 40); f.react?.fall?.([push.x, push.y, push.z]); if (!f.react) f.shoved = { x: push.x, z: push.z, t: .5 };
        this.hits.push(hit); this.emit('hit', hit); f.emit('hurt', hit); this.emit('throw', hit); f.emit('thrown', hit);
        this.pose = 'throw'; this.at = at; this.move = null; this.stun = 10; return;
      }
      if (at >= 1) this.pairMove = 'clinch';
      H.move = F.move = this.pairMove; H.at = F.at = Math.min(1, at);
    } else { H.move = F.move = 'clinch'; H.at = F.at = 0; }
    this.pose = this.pairMove === 'knee' ? 'clinchKnee' : this.pairMove === 'throw' ? 'throw' : 'clinch'; this.at = H.at;
  }
  /** Finishes the one held on a spot ({ x, z, kind, face }) now, wherever it is (a game's own button for it, or a cutscene). */
  finish(spot) {
    const f = this.holding, F = FINISHES[spot?.kind]; if (!f || !F) return false;
    const q = f.pos, nx = spot.face != null ? Math.sin(spot.face) : q.x - spot.x, nz = spot.face != null ? Math.cos(spot.face) : q.z - spot.z, l = hyp(nx, nz) || 1;
    const n = { x: nx / l, z: nz / l }, held = { x: spot.x + n.x * F.off, z: spot.z + n.z * F.off };
    this.finishing = { spot, F, n, held, me: { x: held.x + n.x * HOLD.gap, z: held.z + n.z * HOLD.gap } };
    this.pairMove = 'finish'; this.pairT = 0; this.struck = false; spot.taken = true;
    this.pair.move = f.pair.move = 'finish'; this.pair.at = f.pair.at = 0; this.pair.kind = f.pair.kind = spot.kind;
    this.emit('finishing', { who: f, by: this, spot }); return true;
  }
  // the finish: both walked to the thing (the one held between it and the holder), then slammed into it
  finishStep(dt) {
    const f = this.holding, X = this.finishing, F = X.F, p = this.pos, q = f.pos; this.pairT += dt; const at = Math.min(1, this.pairT / F.len);
    const go = (from, to, cap) => { const k = 1 / Math.max(.05, F.len * F.at - this.pairT); let vx = (to.x - from.x) * Math.min(k, 14), vz = (to.z - from.z) * Math.min(k, 14); const v = hyp(vx, vz); if (v > cap) { vx *= cap / v; vz *= cap / v; } return { x: vx, z: vz }; };
    if (!this.struck) { this.walk = go(p, X.me, 4.5); this.facing = Math.atan2(-X.n.x, -X.n.z); const w = go(q, X.held, 6); f.pull = { x: w.x, z: w.z, face: Math.atan2(X.n.x, X.n.z) }; }
    else f.pull = { x: 0, z: 0, face: f.yaw };
    this.pair.at = f.pair.at = at; this.pose = F.pose; this.at = at;
    if (!this.struck && at >= F.at) {
      this.struck = true; const dmg = Math.round(F.damage * (1 - (f.protect?.('high', 'blunt') ?? 0))), push = { x: -X.n.x * F.push, y: .3, z: -X.n.z * F.push };
      if (f.hp != null) f.hp = Math.max(0, f.hp - dmg); f.out = true;
      const hit = { who: f, by: this, move: { height: 'high', damage: F.damage }, name: 'finish', blocked: false, parried: false, damage: dmg, soaked: F.damage - dmg, at: { x: X.spot.x, y: (X.spot.y ?? 0) + 1, z: X.spot.z }, push, knock: true, trip: false, combo: 0, shield: false, guardBroken: false, paired: true, finish: X.spot.kind, spot: X.spot, left: f.hp };
      this.hits.push(hit); this.emit('hit', hit); f.emit('hurt', hit); this.emit('finish', hit); f.emit('finished', hit); f.stop = this.stop = 6 * FRAME;
      if (!F.stays) f.react?.fall?.([push.x, push.y, push.z]);
    }
    if (at >= 1) { const X2 = this.finishing; this.finishing = null; this.pairMove = null; this.release(null, F.stays ? 0 : 90); if (F.stays) X2.spot.holds = f; else X2.spot.taken = false; this.posed(); }
  }
  // held: pulled where the holder keeps them; each press takes some of the grip, and at none they are free
  heldStep(dt) {
    const h = this.heldBy, P = this.pull;
    if (P) { this.walk = { x: P.x, z: P.z }; this.facing = P.face; }
    if (this.pressed && h.pairMove !== 'finish') { this.pressed = null; this.pressT = 0; this.grip -= HOLD.press; } else { this.pressed = null; this.grip = Math.min(1, this.grip + HOLD.regrip * dt); }
    if (this.grip <= 0) { const p = this.pos, q = h.pos, dx = q.x - p.x, dz = q.z - p.z, d = hyp(dx, dz) || 1; this.release(); h.stun = Math.max(h.stun, 18); h.shoved = { x: dx / d * 2.5, z: dz / d * 2.5, t: .25 }; this.emit('broke free', { who: this, by: h }); this.posed(); return; }
    this.pose = this.pair?.move === 'knee' ? 'heldHit' : this.pair?.move === 'finish' ? 'heldFinish' : 'held'; this.at = this.pair?.at ?? 0;
  }
  // a counter pressed: the blow nearest to landing on this one, of those still coming, caught and struck back at
  catchBlow(foes) {
    if (this.stun > 0 || this.react?.busy || this.dodgeT > 0 || this.holding || this.heldBy || (this.move && this.phase !== 'recover')) return false;
    const p = this.pos; let best = null, bt = -1;
    for (const f of foes) {
      if (!(f instanceof Melee) || f === this || !f.move || f.move.counter === false || f.hitThis.size || (f.hp ?? 1) <= 0) continue;
      const ph = f.phase; if (!(ph === 'start' || (ph === 'active' && f.frame - f.move.start < 1))) continue;
      if (f.target && f.target !== this) continue;
      const q = f.pos, dx = p.x - q.x, dz = p.z - q.z, d = hyp(dx, dz); if (d > f.move.reach + this.radius + .6) continue;
      if (Math.abs(wrap(Math.atan2(dx, dz) - (f.facing ?? f.yaw))) > f.move.arc / 2 + .6) continue;
      const t = f.tell || 1; if (t > bt) { bt = t; best = f; }
    }
    if (!best) return false;
    const f = best, name = f.name, m = f.move;
    f.move = null; f.name = null; f.combo = 0; f.stun = (m.recover ?? 14) + 14; f.open = .6; f.stop = this.stop = 3 * FRAME;
    // (a blow with a weapon caught: the weapon is taken off them, and this one keeps it if its hands are free and it takes: Melee.takes)
    let disarmed = null; if (m.armed && f.weapon) { disarmed = f.disarm(); const took = this.takes && !this.weapon; if (took) this.arm(disarmed); this.emit('disarm', { who: f, by: this, weapon: disarmed, taken: took }); }
    this.move = null; this.start('counter'); this.target = f; this.caught = f; this.counters++;
    const c = { who: f, by: this, name, move: m, disarmed };
    this.emit('counter', c); f.emit('countered', c);
    return true;
  }
  posed() {
    const m = this.move;
    if (this.stun > 0 && !m) { this.pose = this.down ? null : 'stagger'; this.at = 0; }
    else if (this.dodgeT > 0) { const y = this.yaw, side = this.dodgeDir.x * Math.cos(y) - this.dodgeDir.z * Math.sin(y), back = -(this.dodgeDir.x * Math.sin(y) + this.dodgeDir.z * Math.cos(y)); this.pose = back > .6 ? 'dodgeBack' : side > 0 ? 'dodgeL' : 'dodgeR'; this.at = 1 - this.dodgeT / .4; }
    else if (m) { this.pose = m.pose || this.name; this.at = Math.min(1, (this.frame + this.acc / FRAME) / (m.start + m.active + m.recover)); }
    else if (this.guard) { this.pose = this.guardPose; this.at = 0; }
    else { this.pose = null; this.at = 0; }
  }
  // does the blow land on f
  test(f, m) {
    if (this.hitThis.has(f) || (f.hp ?? 1) <= 0) return;
    const p = this.pos, q = f.pos || f.position || f, dx = q.x - p.x, dz = q.z - p.z, d = hyp(dx, dz), r = f.radius ?? .35;
    if (d > m.reach + r) return;
    const y = this.facing ?? this.yaw, off = Math.abs(wrap(Math.atan2(dx, dz) - y)); if (off > m.arc / 2 + Math.atan2(r, Math.max(d, .1))) return;
    if (f.untouchable && !(m.height === 'low' && f.react?.state === 'down')) return;
    this.hitThis.add(f);
    const fy = f.yaw ?? (f.rotation ? f.rotation.y : 0), sh = f.shield, side = Math.abs(wrap(Math.atan2(-dx, -dz) - fy)), facing = side < (sh ? sh.arc / 2 + .45 : 1.75);   // (is f facing the blow: a shield covers more)
    const guarded = !!f.guard && !f.busy && facing && (m.height !== 'low' || !!sh);
    const parried = guarded && !m.unblockable && !!f.parrying && !m.shield;
    const blocked = guarded && !m.unblockable;
    const k = d > 1e-3 ? 1 / d : 0, dir = { x: dx * k, z: dz * k };
    const at = { x: p.x + dir.x * Math.min(d, m.reach), y: (q.y ?? 0) + HEIGHT[m.height] * ((f.height ?? 1.8) / 1.8), z: p.z + dir.z * Math.min(d, m.reach) };
    const push = parried ? { x: 0, y: 0, z: 0 } : blocked ? { x: dir.x * m.push * .3, y: 0, z: dir.z * m.push * .3 } : { x: dir.x * m.push, y: m.up || 0, z: dir.z * m.push };
    const soak = blocked ? 0 : f.protect ? f.protect(m.height, m.edge || 'blunt') : 0;
    const damage = parried ? 0 : blocked ? Math.round(m.damage * (sh ? sh.chip ?? 0 : .15)) : Math.round(m.damage * (1 - soak));
    if (m.grab) {   // (a grab: no guard stops it; one already in a hold, or down, can't be taken)
      if (!(f instanceof Melee) || f.holding || f.heldBy || f.react?.busy) return;
      const hit = { who: f, by: this, move: m, name: this.name, blocked: false, parried: false, damage: 0, soaked: 0, at, push: { x: 0, y: 0, z: 0 }, knock: false, trip: false, combo: this.combo, shield: false, guardBroken: false, grabbed: true };
      this.take(f); this.hits.push(hit); this.emit('hit', hit); f.emit('hurt', hit); return;
    }
    const hit = { who: f, by: this, move: m, name: this.name, blocked, parried, damage, soaked: Math.round(m.damage * soak), at, push, knock: !blocked && !!m.knock, trip: !blocked && !!m.trip, combo: this.combo, shield: blocked && !!sh, guardBroken: false };
    // its frames: hit stun or block stun, and hit stop for both
    if (f instanceof Melee) {
      if (parried) {   // (turned aside: the one who swung is thrown off and left open a moment)
        this.stun = (m.recover ?? 14) + 16; this.move = null; this.name = null; this.combo = 0; this.open = .5;
        f.stun = 0; f.stop = this.stop = 6 * FRAME;
      } else {
        f.stun = blocked ? Math.round((m.stun ?? 14) * (m.guardBreak ? .9 : sh ? .3 : .45)) : (m.stun ?? 14);
        if (guarded && m.guardBreak) { f.guardDown = .55; f.guard = false; hit.guardBroken = true; }   // (a hook or a bash: the guard knocked aside)
        if (!blocked) { f.move = null; f.name = null; f.combo = 0; f.hurtT = .4; if (f.holding) f.release(); }   // (a blow on the one holding: the hold breaks)
        f.stop = this.stop = (blocked ? 3 : m.knock ? 8 : 5) * FRAME;
        if (!blocked && f.hp != null) { f.hp = Math.max(0, f.hp - damage); hit.left = f.hp; }
      }
    }
    // the body: a Reactions takes the blow for real
    const R = f.react;
    if (R && !blocked) {
      if (m.trip) R.trip?.(); else if (m.knock || (f.hp != null && f.hp <= 0)) R.fall?.([push.x * 1.2, push.y, push.z * 1.2]); else R.hit?.([push.x, push.y, push.z], at);
    } else if (R && blocked && !parried) R.brace?.(p, m.guardBreak ? 1 : .6);
    // (a street weapon wears with each blow that lands or is blocked, and breaks at the last)
    const w = this.weapon; if (m.armed && w && w.left !== Infinity && !parried && --w.left <= 0) { this.disarm(); w.broken = true; hit.broke = w.kind; this.emit('broke', w); }
    this.hits.push(hit);
    if (parried) { this.emit('parried', hit); f.emit?.('parry', hit); } else { this.emit(blocked ? 'blocked' : 'hit', hit); f.emit?.(blocked ? 'block' : 'hurt', hit); }
  }
}

/**
 * A ready-made foe for a 3D brawl: think(dt, me, foe) says what it wants to do this frame, for your game to do: walk
 * ({ x, z } metres a second), face (yaw), attack (a button or null), block (bool), dodge ({ x, z } or null). It closes to
 * striking range, circles while waiting, throws combos when the foe is open (more often after it was hit), blocks or
 * steps out of what it sees coming (no faster than a person reacts), and backs off when hurt. skill 0..1 (or a
 * gs.brains Dial); speed: walking (2.2 m/s); rng.
 */
export class Brawler {
  constructor({ skill = .5, speed = 2.2, rng = Math.random, mean = .5, counters = false } = {}) {
    Object.assign(this, { skill, speed, rng, mean, counters }); this.choose = null; this.t = 0; this.saw = -1; this.plan = null; this.circle = rng() < .5 ? -1 : 1; this.wait = 0; this.seen = null;
  }
  get level() { const s = +this.skill; return isFinite(s) ? Math.max(0, Math.min(1, s)) : .5; }
  think(dt, me, foe) {
    this.t += dt; const out = { walk: { x: 0, z: 0 }, face: null, attack: null, block: false, dodge: null, counter: false };
    if (me?.heldBy) { if (this.rng() < dt * (3 + this.level * 7)) out.attack = 'light'; return out; }   // (held: struggles, faster the more skilled)
    if (me?.holding) { this.held = (this.held || 0) + dt; if (this.rng() < dt * 2.5) out.attack = me.finishNear ? 'heavy' : me.knees < 2 && this.held < 2 ? 'light' : 'heavy'; return out; }   // (a finish where there's a thing to finish on; else two knees, then the throw)
    this.held = 0;
    if (!me || !foe || (foe.hp ?? 1) <= 0 || me.busy && me.phase !== 'recover') return out;
    const p = me.pos, q = foe.pos, dx = q.x - p.x, dz = q.z - p.z, d = hyp(dx, dz) || 1, ux = dx / d, uz = dz / d, sk = this.level;
    out.face = Math.atan2(dx, dz);
    const reach = Math.max(...Object.values(me.moves).filter(m => !m.armed || me.weapon).map(m => me.stats(m).reach)) + (foe.radius ?? .35);
    // what it sees coming: a blow seen after a person's reaction time (quicker the more skilled)
    if (foe.move && foe.phase !== 'recover') {
      if (this.seen !== foe.name + foe.combo) {
        this.seen = foe.name + foe.combo; this.saw = this.t; this.answer = this.rng() < .25 + sk * .6 ? (this.rng() < .3 + sk * .3 ? 'dodge' : 'block') : null;
        // (one that counters may strike back through it instead, where the blow can be)
        if (this.answer && this.counters && foe.move.counter !== false && this.rng() < sk * .55) this.answer = 'counter';
        // (a skilled one with a guard that can parry waits for the blow and meets it)
        if (this.answer === 'block' && me.parryWindow && this.rng() < (sk - .35) * 1.2) this.answer = 'parry';
      }
      const late = this.t - this.saw > .32 - sk * .18;
      if (late && this.answer && d < foe.stats(foe.move).reach + .8) {
        const low = foe.move.height === 'low' && !me.shield;
        if (this.answer === 'counter') { out.counter = true; return out; }
        if (this.answer === 'dodge' || foe.move.unblockable || low) out.dodge = { x: -ux * .3 + -uz * this.circle, z: -uz * .3 + ux * this.circle };
        else if (this.answer === 'parry') { const left = foe.phase === 'start' ? (foe.move.start - foe.frame) : 0; out.block = left <= Math.max(1, me.parryWindow - 2); }
        else out.block = true;
        return out;
      }
    } else this.seen = null;
    const hurt = me.hp != null && me.maxHp ? me.hp / me.maxHp : 1;
    if (hurt < .25 && d < reach + 1.5 && this.rng() < .5) { out.walk = { x: -ux * this.speed, z: -uz * this.speed }; out.block = true; return out; }
    if (d > reach * .9) { out.walk = { x: ux * this.speed, z: uz * this.speed }; return out; }
    // in range: wait a moment (circling, guard up), then go in with a combo; quicker against a foe who is open
    this.wait -= dt;
    const open = foe.phase === 'recover' || foe.phase === 'stun' || foe.open > 0 || (!foe.guard && this.rng() < .5);
    if (me.move && me.hitThis.size) { out.attack = this.rng() < .5 + sk * .4 ? 'light' : 'heavy'; return out; }   // (follow up what landed)
    if (this.wait <= 0 && (open || this.rng() < this.mean * dt * 6)) {
      this.wait = .5 + (1 - sk) * .8 + this.rng() * .6;
      const r = this.rng(); out.attack = this.choose?.(foe, me) || (r < .55 ? 'light' : r < .85 ? 'heavy' : foe.guard ? 'push' : 'low'); return out;
    }
    out.block = this.rng() < .3 + sk * .5; out.walk = { x: -uz * this.circle * this.speed * .45 + (d < reach * .6 ? -ux : 0), z: ux * this.circle * this.speed * .45 + (d < reach * .6 ? -uz : 0) };
    if (this.rng() < dt * .4) this.circle = -this.circle;
    return out;
  }
  /** At the end of a fight: did the player win (a Dial given as its skill follows it). */
  result(playerWon) { this.skill?.result?.(playerWon); return this; }
}

/**
 * A group of foes against one (the player), as street fights in open-city games go: they take turns. tokens (2): how
 * many may attack at once; the rest circle at ring metres (2.6) round the one they fight, kept apart from each other,
 * guard up, and step in when a token comes free. A token goes to the one best placed (in front of the player and near,
 * now and then one from behind: a counter is how the player answers that), and comes back when its attack ends (or
 * after hold seconds, 2.5); that one then waits rest seconds (.6) before another. It learns what works against this
 * player as the fight goes on: each button's share of blows that landed (one blocked, parried, dodged or countered
 * counts against it), and its members throw more of what lands (learn: how fast, .15; 0 turns it off). gang.works holds
 * it ({ light, heavy, low, push }, 0..1): keep it for the next fight with the same player. skill, speed, rng, mean,
 * counters: each member's Brawler's.
 *
 *   gang = new Gang({ tokens: 2 }); for (const t of thugs) gang.add(t.melee);
 *   each frame: for (const [m, o] of gang.think(dt, hero)) { m.attack(o.attack); m.block(o.block); if (o.dodge) m.dodge(o.dodge);
 *     move m's body by o.walk (and m.walk), turn it to o.face }   (o: as Brawler.think gives)
 */
export class Gang {
  constructor({ tokens = 2, ring = 2.6, hold = 2.5, rest = .6, learn = .15, skill = .5, speed = 2.2, rng = Math.random, mean = .5, counters = false, grace = 1.4 } = {}) {
    Object.assign(this, { tokens, ring, hold, rest, learn, skill, speed, rng, mean, counters, grace });
    this.members = []; this.out = new Map();
    this.works = { light: .5, heavy: .5, low: .5, push: .5, grab: .5 };
    /** turns: tokens given; most: the most attacking at once; landed / stopped: blows that landed and that didn't (blocked, parried, dodged); countered: blows the player struck back through. */
    this.stats = { turns: 0, most: 0, landed: 0, stopped: 0, countered: 0 };
  }
  /** A member (a Melee); o: skill, speed, counters for this one. Returns its entry ({ melee, ai, token }). */
  add(melee, o = {}) {
    const ai = new Brawler({ skill: o.skill ?? this.skill, speed: o.speed ?? this.speed, rng: this.rng, mean: this.mean, counters: o.counters ?? this.counters });
    const g = { melee, ai, token: false, held: 0, rest: this.rng() * this.rest, button: null, landed: false, side: this.rng() < .5 ? -1 : 1, off: [] };
    ai.choose = foe => this.pick(foe);
    const on = (ev, fn) => { melee.on(ev, fn); g.off.push([ev, fn]); };
    on('start', name => { const b = melee.moves[name]?.button; if (!g.button && b in this.works) { g.button = b; g.landed = false; } });
    on('hit', () => { g.landed = true; });
    on('countered', () => { this.stats.countered++; this.done(g, false); });
    on('end', () => this.done(g, g.landed));
    this.members.push(g); return g;
  }
  /** Takes a member out (it went down for good, or ran). */
  remove(melee) {
    const i = this.members.findIndex(g => g.melee === melee); if (i < 0) return this;
    const g = this.members[i]; for (const [ev, fn] of g.off) { const L = melee.handlers[ev]; if (L) L.splice(L.indexOf(fn), 1); }
    this.members.splice(i, 1); this.out.delete(melee); return this;
  }
  // an attack over: what it says about this player, and the token back
  done(g, landed) {
    if (g.button) {
      if (landed) this.stats.landed++; else this.stats.stopped++;
      if (this.learn > 0) this.works[g.button] += ((landed ? 1 : 0) - this.works[g.button]) * this.learn;
    }
    g.button = null; g.landed = false;
    if (g.token) { g.token = false; g.held = 0; g.rest = this.rest * (.6 + this.rng() * .8); g.melee.pressed = null; }   // (and no press kept from its turn: a follow-up buffered as it ended would start a new blow)
  }
  /** The button a member with a turn throws: more of what has landed on this player (and, at a raised guard, the shove and the low blow, which get past it). */
  pick(foe) {
    const sk = Math.max(0, Math.min(1, +this.skill || .5)), k = 2 + sk * 4, W = this.works;
    let sum = 0; const w = {};
    for (const b in W) { w[b] = Math.exp((W[b] - .5) * k) * (b === 'light' ? 1.6 : b === 'heavy' ? 1.1 : b === 'grab' ? .4 : .55) * (foe?.guard && (b === 'push' || b === 'low') ? 1.8 : 1); sum += w[b]; }
    let r = this.rng() * sum; for (const b in w) if ((r -= w[b]) <= 0) return b;
    return 'light';
  }
  /** Each frame: what each member does, a Map of Melee to { walk, face, attack, block, dodge, counter } (Brawler.think's). */
  think(dt, foe) {
    const out = this.out; out.clear();
    const live = this.members.filter(g => (g.melee.hp ?? 1) > 0), q = foe.pos, fy = foe.yaw;
    for (const g of live) {
      if (g.button && !g.melee.move && g.melee.phase !== 'recover') this.done(g, g.landed);   // (cut short: hit while it swung)
      if (g.token) { g.held += dt; if (g.held > this.hold && !g.melee.move) this.done(g, false); } else g.rest -= dt;
    }
    for (const g of this.members) if (g.token && (g.melee.hp ?? 1) <= 0) { g.token = false; g.button = null; }
    // tokens to those best placed: in front of the one they fight and near; now and then one from behind
    let n = live.filter(g => g.token).length;
    while (n < this.tokens) {
      const sneak = this.rng() < .12 + (+this.skill || .5) * .15; let best = null, bs = Infinity;
      for (const g of live) {
        if (g.token || g.rest > 0 || g.melee.react?.busy || g.melee.stun > 0) continue;
        const p = g.melee.pos, dx = p.x - q.x, dz = p.z - q.z, d = hyp(dx, dz), off = Math.abs(wrap(Math.atan2(dx, dz) - fy));
        const s = d + (sneak ? (Math.PI - off) : off) * 1.5; if (s < bs) { bs = s; best = g; }
      }
      if (!best) break;
      best.token = true; best.held = 0; n++; this.stats.turns++;
    }
    let busy = 0;
    for (const g of live) {
      const m = g.melee, o = g.ai.think(dt, m, foe), p = m.pos, dx = p.x - q.x, dz = p.z - q.z, d = hyp(dx, dz) || 1;
      if (m.holding || m.heldBy) { o.walk = { x: 0, z: 0 }; out.set(m, o); continue; }   // (in a hold: where the hold puts them, m.walk)
      if (m.move && m.name !== 'counter') busy++;
      // (the player has just taken hold of one of them: the rest hold off for a moment, grace, so a grab can be followed
      // through to a throw or a finish; after that a blow on the one holding breaks it, as it always does)
      if (g.token && !m.move && foe.holding && (foe.holdT ?? 0) < this.grace) o.attack = null;
      if (!g.token) {
        o.attack = null;
        if (!o.dodge && !o.counter) {   // round the ring, out of each other's way, guard up now and then
          const out1 = Math.max(-this.speed, Math.min(this.speed, (this.ring - d) * 2)), ux = dx / d, uz = dz / d;
          o.walk = { x: ux * out1 - uz * g.side * this.speed * .25, z: uz * out1 + ux * g.side * this.speed * .25 };
          if (this.rng() < dt * .25) g.side = -g.side;
        }
      }
      // (kept apart: a push from each member nearer than 1.1 m)
      for (const h of live) {
        if (h === g) continue; const r = h.melee.pos, ex = p.x - r.x, ez = p.z - r.z, e = hyp(ex, ez);
        if (e < 1.1 && e > 1e-4) { const k = (1.1 - e) * 3 / e; o.walk.x += ex * k; o.walk.z += ez * k; }
      }
      out.set(m, o);
    }
    if (busy > this.stats.most) this.stats.most = busy;
    return out;
  }
}

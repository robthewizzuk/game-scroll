# gs.fight

Fighting games: motion inputs, frame data, hit boxes, cancels, 3D melee, a ready-made opponent.

`gs.fight` (`Reader` motion inputs + buffer, `Fighter` frame data, hit/hurt boxes, cancels, `clash`; `Opponent(api, { skill })` a ready-made enemy: `join(p2, p1)` each round, `think(dt)` gives `{ walk, block, move }` for your game to do; it reads its moves' frames, reacts no faster than a person and learns how this player attacks and guards; 3D street fights: `Melee(body, { react })` jab-cross-hook combos, kicks, sweeps, guard, dodge, lock-on and stepping in, hits passed to Reactions; swords and shields: `Melee(body, { weapon: 'sword' | 'axe' | 'spear'..., shield: true, armour: 'auto' })` with `BLADES`, `AXES`, `SPEARS`, `STAVES`, a shield bash, parries (a guard raised just in time), armour that soaks by where the blow lands and its edge; `Brawler({ skill })` a ready-made foe; `FISTS`, `SWINGS` for a bat)

**Street fights in 3D are fought against a group, by turns.** A `Gang` of `Melee`s against the player lets `tokens` (2)
attack at once and keeps the rest circling at `ring` metres, apart and guarding, so a fight of six reads as one at a time
and never as a pile. Each member is a `Brawler`, whose fresh attack's button the gang picks (`choose`) from what has
landed on this player (`works`): a player who guards gets shoves and low blows, one who dodges the jabs gets more kicks.
Keep `gang.works` to carry what it learned to the next fight with the same player. A token freed as its attack ends drops
any press kept from that turn, or a buffered follow-up starts a blow out of turn.

**Counters are a button of their own.** `m.counter()` catches the blow coming at that one while it is still starting (or
in its first frame out): the one who swung is stunned and left open, and the counter strikes back at once, unblockable
(`FISTS.counter`, `SWINGS.counter`; other sets strike back with their first light move). Show `m.tell` (0..1 through the
start-up) on each foe so the player knows when to press. A press that catches nothing locks counters for `COUNTER_LOCK`
(.45 s), so mashing it does nothing but leave the player open. A `Brawler({ counters: true })` counters too, by its skill.

**Grabs pair two bodies, and the kit keeps them together.** `attack('grab')` (fists) goes through a guard; once it lands
the two are in a hold until a throw, a shove, the one held breaking free (pressing takes `grip`), a blow on the holder
from anyone else, or `HOLD.most` seconds. Each update the holder puts the one held `HOLD.gap` in front, facing it, by
their `walk`: move both bodies by their `walk` every frame, or they drift apart and the hold lets go at 1.8 m. Play both
poses from `m.pair` (`clinch` / `held`, `clinchKnee` / `heldHit`, `throw`); a throw hands the one thrown to their
Reactions (`fall`) with the push, and says `thrown` with it, so the game (or gs.fight's finishes) can see what they hit. A paired move's
hit (`hit.paired`: a knee in a hold, a throw, a finish) is already taken off `hp` by the kit: take off only the others.
While the player holds one of a `Gang`, the rest hold off their next blow for `grace` (1.4 s) so a grab can be followed
through; after that a blow on the one holding breaks the hold.

**Finishes come from the world, not the game.** Give a `Melee` `finishes` (a `Finishes` of spots, or
`new Finishes((x, z, r) => city.finishSpots(x, z, r))` for a gs.city street's bins, lamp posts, benches, parked cars and
walls), and its `heavy` while holding becomes a finish wherever one is in reach of the one held (`m.finishNear`, for a
prompt); with none near it is still a throw. Both bodies are walked there (the one held between the holder and the
thing), it lands at `FINISHES[kind].at`, the one finished is `out`, and a bin keeps them (`spot.holds`). A wall or a car
counts only from its open side (`face`). They are knockouts, cartoon style: no gore (the feed's rule), so a game shows
the thing shaken, dented or rattling, never a wound.

**Street weapons wear out, and a counter takes them.** `Weapons` holds what lies about (`city.streetWeapons()` gives a
street's planks, pipes, lids, brooms and bats by its bins); `take(m)` arms a Melee with the nearest, and it swings with
that weapon's set until its `wear` runs out (`left`, each blow that lands or is blocked), then breaks (`broke`) and it is
fists again. A counter on an armed blow takes the weapon off them (`disarm` with it): `m.takes = true` keeps it in the
counter's hands, else drop it with `weapons.drop(w, x, z)` where they stood, and it keeps the blows it had left.

<!-- made below: node scripts/kit-guides.mjs remakes everything under this line from src/gamescroll.d.ts, docs/maker-kit.md and src/games; edit those, or the part above -->

## What's in it

From `src/gamescroll.d.ts` (`FightPart`), where every option and field is described.

- `Melee: new (body: Loose, o?: { moves?: Record<string, MeleeMove>; radius?: number; height?: number; lock?: number; turn?: number; react?: Loose; buffer?: number; weapo…` Melee between people in a 3D world: body an Object3D (position, rotation.y) or { x, y, z, yaw }.
  - `body: Loose`
  - `moves: Record<string, MeleeMove>`
  - `radius: number`
  - `height: number`
  - `hp: number`
  - `maxHp: number`
  - `react: Loose`
  - `weapon: MeleeArm | null`
  - `shield: MeleeShield | null`
  - `parryWindow: number`
  - `armour: number | 'auto' | { high?: number; mid?: number; low?: number }`
  - `guardPose: string` The pose for its guard ('guard', 'armed', 'shieldUp', 'spearGuard'); the guard knocked aside (seconds left); left open after a parry (seconds left).
  - `guardDown: number`
  - `open: number`
  - `readonly parrying: boolean` The guard was raised in time to parry what lands now.
  - `protect(height?: 'high' | 'mid' | 'low', edge?: 'cut' | 'point' | 'blunt'): number` How much of a blow at a height with an edge its armour takes, 0..1.
  - `move: MeleeMove | null`
  - `name: string | null`
  - `frame: number`
  - `stun: number`
  - `guard: boolean`
  - `target: Loose`
  - `combo: number`
  - `hits: MeleeHit[]`
  - `walk: { x: number; z: number }` After update: metres a second to move the body by (stepping in, a dodge), the yaw to turn to (or null), the pose for gs.poses and how far through it (rig.play(m.pose, { at: m.at, fade: .06 })).
  - `facing: number | null`
  - `pose: string | null`
  - `at: number`
  - `readonly pos: P3`
  - `readonly yaw: number`
  - `readonly phase: 'start' | 'active' | 'recover' | 'stun' | 'dodge' | 'block' | 'idle'`
  - `readonly busy: boolean`
  - `readonly untouchable: boolean`
  - `attack(button: string | null | undefined): MeleeT` Presses a button ('light', 'heavy', 'low', 'push'): kept a moment, so a press early in a combo counts.
  - `block(on?: boolean): MeleeT`
  - `dodge(dir: { x: number; z: number }): boolean`
  - `counter(): boolean` Counters (a button of its own): a blow coming at this one, still starting (or just out), is caught on the next update; the one who swung is thrown off and left open, and this one strikes back at once ('counter':…
  - `readonly tell: number` How close this one's blow is to landing, 0..1 through its start-up, for the game to show (a red flash that grows); 0 with nothing coming that can be countered.
  - `caught: MeleeT | null` The one caught by a counter this frame (or null), and how many it has made.
  - `counters: number`
  - `holding: MeleeT | null` A hold (attack('grab'), fists): the one this one holds, or is held by; pair says who is with whom and in which paired move ('clinch' | 'knee' | 'throw') how far through, for both their poses ('clinch', 'clinchKnee',…
  - `heldBy: MeleeT | null`
  - `pair: { with: MeleeT; as: 'holding' | 'held'; move: 'clinch' | 'knee' | 'throw'; at: number } | null`
  - `grip: number`
  - `knees: number`
  - …17 more in `MeleeT`
- `Brawler: new (o?: { skill?: Skill | number; speed?: number; rng?: () => number; mean?: number; counters?: boolean }) => { skill: Loose; /** Your own pick of the button…` A ready-made 3D brawler: think(dt, me, foe) gives { walk, face, attack, block, dodge } for your game to do.
- `Gang: new (o?: { tokens?: number; ring?: number; hold?: number; rest?: number; learn?: number; skill?: Skill | number; speed?: number; rng?: () => number; mean?: numbe…` A group of foes against one, taking turns: tokens (2) may attack at once, the rest circle at ring metres (2.6), kept apart, guard up; a token goes to the one best placed (in front and near, now and then one from…
- `COUNTER_KEEP: number` A counter press is kept this long (s); one that caught nothing locks counters for COUNTER_LOCK s.
- `COUNTER_LOCK: number`
- `Weapons: new () => { items: { kind: string; x: number; z: number; y: number; turn: number; weapon: MeleeArm }[]; add(kind: string, x: number, z: number, o?: { y?: numb…` Weapons lying about: add(kind, x, z), drop(weapon, x, z) (keeps its blows left), near(m, r) for a prompt, take(m, item) arms m (what it held is dropped).
- `FINISHES: Record<string, { off: number; len: number; at: number; damage: number; push: number; pose: string; stays?: boolean }>` The finishes by kind: off (m out from the thing), len (s), at (0..1, when it lands), damage, push (m/s into it), pose (the holder's), stays (the one held is kept there: a bin).
- `Finishes: new (spots?: FinishSpot[] | ((x: number, z: number, r: number) => FinishSpot[]), o?: { reach?: number }) => FinishesT` The things a hold can be finished on: spots, or (x, z, r) => spots near there (gs.city: city.finishSpots); reach (2.4 m).
  - `reach: number`
  - `spots: FinishSpot[]`
  - `add(spot: FinishSpot): FinishesT`
  - `near(m: MeleeT): FinishSpot | null`
- `HOLD: { gap: number; most: number; knee: number; knees: number; throwV: number; throwUp: number; press: number; regrip: number; kneeT: number; throwT: number }` Holds: gap (m in front), most (s), knee (damage), knees (a hold's most), throwV and throwUp (m/s), press (grip a press takes), regrip (a second), kneeT and throwT (s).
- `FISTS: Record<string, MeleeMove>` Fists and feet: jab, cross, hook, uppercut (light chain), kick, knee (heavy), sweep (low: trips), shove (push: unblockable).
- `SWINGS: Record<string, MeleeMove>` Swinging something held: swing, backhand, overhead, jabWith, sweep.
- `BLADES: Record<string, MeleeMove>` A one-handed sword (or a dagger): slash, cutBack, chop (light chain), thrust (heavy), lowCut (low), bash (push, with a shield), shove.
- `AXES: Record<string, MeleeMove>` An axe or a mace: hack, hackBack, cleave (puts them down), hook (low: pulls the guard aside), bash, shove.
- `SPEARS: Record<string, MeleeMove>` A spear: thrust, thrust2, lunge (heavy), sweep (low: trips), shaft (push).
- `STAVES: Record<string, MeleeMove>` A staff: swing, backhand, overhead, jab (heavy), sweep, shaft.
- `MOVESETS: Record<'FISTS' | 'SWINGS' | 'BLADES' | 'AXES' | 'SPEARS' | 'STAVES', Record<string, MeleeMove>>` The move sets by name.
- `ARMS: Record<'bat' | 'pipe' | 'wrench' | 'baton' | 'sword' | 'longsword' | 'dagger' | 'axe' | 'mace' | 'spear' | 'staff', MeleeArm>` Each weapon's numbers for Melee (gs.combat's ARSENAL melee entries are these).
- `SHIELD: MeleeShield` How a shield guards by default.
  - `arc: number`
  - `chip: number`
  - `parry: number`
- `Reader: new (o?: { window?: number; buffer?: number; dead?: number }) => FightReader`
  - `window: number`
  - `buffer: number`
  - `dead: number`
  - `readonly dir: number`
  - `feed(x: number, y: number, buttons?: Record<string, boolean>, dt?: number, facing?: number): FightReader`
  - `take(b: string): boolean`
  - `holding(b: string): boolean`
  - `did(cmd: string): boolean`
  - `special(moves: Record<string, FightMove>): string | null`
  - `clear(): void`
- `Fighter: new (moves: Record<string, FightMove>, o?: { x?: number; y?: number; facing?: number; hurt?: FBox[]; hp?: number }) => Fighter`
  - `moves: Record<string, FightMove>`
  - `x: number`
  - `y: number`
  - `facing: number`
  - `hp: number`
  - `maxHp: number`
  - `move: string | null`
  - `frame: number`
- …more: `FightPart` in src/gamescroll.d.ts

## From the maker kit

From [Game kits](../maker-kit.md#game-kits):

**Fighting games** (`gs.fight`): `Reader({ window, buffer })` gets `feed(stickX, stickY, { P, K }, dt,
facing)` each frame (a `gs.controls.Stick` on touch) and keeps the last moments: `did('236P')` for
motions in numpad notation (forward follows `facing`), `special(moves)` for the first move whose
`input` was done, `take('P')` for a press up to `buffer` seconds old. `Fighter(moves, { x, facing, hurt
})`: moves are `{ start, active, recover }` in 60ths of a second with `hit` boxes `[x, y, w, h]` from the
feet (facing right), `stun`, `blockStun`, `stop`, `low`/`high`, `cancel: [names]` (once it has hit);
`start(name)`, `update(dt)`, `phase`. `clash(a, b)` checks a's hit boxes against b's hurt boxes once per
move, sets stun, block stun (b.blocking, b.blockLow) and hit stop, and returns `{ move, blocked, x, y }`.

A ready-made opponent for a fighting game (Tiny Brains): it reads its moves' frames (how far each
reaches, how fast it comes out, whether it is safe when blocked) and learns how this player fights.

```js
const { Fighter, Opponent, clash } = gs.fight;
cpu = new Opponent(api, { skill: .6 });                 // make(): what it learns is kept on the phone
reset() { p1 = new Fighter(MOVES, { x: 100 }); p2 = new Fighter(MOVES, { x: 260, facing: -1 }); cpu.join(p2, p1); }
update(dt) {
  const want = cpu.think(dt);                           // { walk: -1 | 0 | 1, block: false | 'high' | 'low', move: 'jab' | null }
  p2.blocking = !!want.block; p2.blockLow = want.block === 'low';
  if (!p2.busy) p2.x += want.walk * p2.facing * WALK * dt;       // 1 is towards the player
  if (want.move) p2.start(want.move);
  // ...the player's side, p1.update(dt), p2.update(dt), clash() both ways, as before
}
// at the end of a round:
cpu.result(playerWon);
```

From [Action and adventure kits](../maker-kit.md#action-and-adventure-kits):

**The old world's** (`gs.combat` and `gs.fight`): `ARSENAL` has `sword`, `longsword`, `dagger`, `axe`, `mace`, `spear`,
`staff` (their `melee` is `gs.fight.ARMS[kind]`), `shield` (slot `'off'`: a `Loadout` wears it beside what is out, as
`arms.off`) and `bow` (`arms.bow` is its `Bow`, its arrows out of the pouch). `new Bow({ pouch })`: each frame
`bow.update(dt, { pull: held, from: eye, dir: aim, targets: foes })` draws while held (`bow.k` 0..1 over `draw` seconds:
the longer, the faster and harder it flies; held at full past `tire` seconds the aim shakes), looses on letting go (barely
drawn, it is let down), nocks the next; arrows drop as they fly, stop in the game's `World3D` (or your `hits` test) or in a
target (anything with a position, `radius` and `height`; the top tenth is a head shot), stay stuck there and go along with
who they are in (`stuck`; `gather(at)` picks them up). It returns `{ who, thing, at, dir, damage, head }` for each hit;
`bow.show(view.scene, () => gs.models.weapon('arrow'))` keeps an arrow model on each. `weaponSound('bow', 'nock' | 'draw' |
'fire' | 'thunk' | 'flesh')`, and `'clang'`, `'parry'` and `'bash'` for blades and shields.

**Melee in 3D** (`gs.fight`): `Melee(body, { react })` is one person's fists and feet in a 3D world, in frames like the
2D `Fighter` but with a reach, an arc in front and a height where 2D has boxes. `attack('light')` (jab, cross, hook,
uppercut: pressed again in time they chain into a combo, and a press a moment early still counts), `attack('heavy')`
(a kick, a knee), `attack('low')` (a sweep that trips), `attack('push')` (a shove the guard can't stop), `block(held)`
(stops what comes from in front, not from behind), `dodge({ x, z })` (a quick step nothing can hit for most of).
`update(dt, foes)` locks on to the foe in front, turns and steps in to bring the blow into reach (`walk`, `facing`),
and returns what landed: `{ who, damage, blocked, at, push, knock, trip }`. A foe that is a `Melee` gets hit stun and
loses `hp`; one with `react` (a `gs.characters.Reactions` on its body) staggers, trips or falls for real. `pose` and `at`
go to `rig.play(m.pose, { at: m.at, fade: .06 })` (gs.poses has `guard`, `jab`, `cross`, `hook`, `uppercut`, `kick`,
`knee`, `sweep`, `shove`, `stagger`, `dodgeL`, `dodgeR`, `dodgeBack`, and with a bat `swing`, `backhand`, `overhead`).
`moves: SWINGS` with `weapon: { reach, damage }` for a bat, a pipe or a stick. `Brawler({ skill })` is a ready-made
foe: `think(dt, me, foe)` gives `{ walk, face, attack, block, dodge }`: it closes in, circles, throws combos when you
are open, blocks or steps out of what it sees coming no faster than a person, and backs off when hurt.
`counter()` is a button of its own: it catches a blow coming at you while it is still starting and strikes back at once
(unblockable; `m.tell`, 0..1, says how close each foe's blow is, to show a flash), and a press that catches nothing locks
it for a moment, so mashing doesn't work. For a fight against several, `new Gang({ tokens: 2 })`, `gang.add(melee)` each
foe and `gang.think(dt, me)` each frame (a Map of each foe's `{ walk, face, attack, block, dodge, counter }`): two attack
at once, the rest circle round you at a distance, apart, and step in by turns, and they throw more of what lands on you
(`gang.works`). `attack('grab')` takes hold through a guard: while holding, `light` knees, `heavy` throws
(`throwDir`, or the way you face), `push` shoves them off; held, press anything to struggle free (`grip`). Both bodies'
poses come from `m.pair`, and the kit keeps the one held in front of the holder by their `walk`. With `finishes` (a `Finishes`:
your spots, or `city.finishSpots` for a street), `heavy` near a wall, a bin, a post, a parked car or a bench finishes the
hold on it instead of throwing (`m.finishNear` says which, for a prompt): a knockout, cartoon style. `new Weapons()` holds what lies
about (`city.streetWeapons()`): `take(m)` picks one up, it breaks after its `wear`, and a counter on an armed blow takes it
off them (`m.takes = true` keeps it).

Swords, axes, spears and shields: `new Melee(body, { weapon: 'sword', shield: true, armour: 'auto' })`. The weapon
(`gs.fight.ARMS`: `sword`, `longsword`, `dagger`, `axe`, `mace`, `spear`, `staff`, and the bat and friends) brings its
move set: `BLADES` (`slash`, `cutBack`, `chop` on light, `thrust` heavy, `lowCut` low), `AXES` (`hack`, `hackBack`,
`cleave` that puts them down, a `hook` on low that pulls the guard aside), `SPEARS` (quick `thrust`s that keep a foe
out, a `lunge`, a `sweep` that trips, a shove with the `shaft`), `STAVES`; a dagger's are quicker and shorter. A
shield's guard covers a wider arc, takes low blows too and lets nothing through, and `'push'` bashes with it, which
can't be blocked and knocks a guard aside. A guard raised just before a blow lands (`parry` frames, 6; 10 with a
shield) parries it: no damage, `hit.parried`, events `'parried'` / `'parry'`, and the one who swung is thrown off
(`stun`) and left `open` a moment. `armour`: 0..1, `{ high, mid, low }`, or `'auto'`, which reads what a `gs.models.human`
body wears (`body.armour.worn`) where the blow lands: plate takes most of a cut, less of a thrust (`edge: 'point'`) and
much less of a mace (`'blunt'`); `hit.soaked` says how much. The guard's pose is `m.guardPose` (`armed`, `shieldUp`,
`spearGuard`); gs.poses also has `slash`, `cutBack`, `chop`, `thrust`, `lowCut`, `bash`, `axeHook`, `spearThrust`,
`spearLunge`, `spearSweep`, and `bowReady` and `bowDraw` (`{ at: bow.k }`: side on, the bow arm out along the body's
forward, the string to the jaw). The things in the hands: `gs.models.weapon('sword')` and the rest (below) with a
`gs.characters.Carry`, whose hand holds them through the poses; a bow model's `pull(bow.k)` draws its string, `load(arrow)`
puts an arrow on it. A `Brawler` with a shield and skill parries some of what comes.

## In real games

No game uses `gs.fight` yet: the examples above are what there is.

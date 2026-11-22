# gs.combat

Guns, shots, lobs, health, markers, explosives, weapons made in code, drive-bys.

`gs.combat` (`Gun`, `Shots`, `arc`/`lob`, `Health`, `Markers`, `Explosives`, `DriveBy`: shooting from a car's seat out of its windows, or nearly all the way round from an open seat (a boat's helm, seat or deck, a motorbike's rider or pillion; `open: true` for any); a ready-made arsenal: `ARSENAL` (numbers for pistol, revolver, smg, shotgun, rifle, sniper, launcher, grenade, bat, pipe, wrench, baton, and the old world's sword, longsword, dagger, axe, mace, spear, staff, shield, bow), `arm(kind)`, `Pouch` (ammo the guns share), `Loadout` (`give`, `next`, `fire` with its sound, `reload`; a shield worn beside, `off`), `Bow` (`update(dt, { pull, from, dir, targets })`: drawn over time, loosed on letting go, arrows that drop, stick in the world or in who they hit and go along with them), `Pickups` (`collect(dt, hero, arms)`), `weaponSound`)

<!-- made below: node scripts/kit-guides.mjs remakes everything under this line from src/gamescroll.d.ts, docs/maker-kit.md and src/games; edit those, or the part above -->

## What's in it

From `src/gamescroll.d.ts` (`CombatPart`), where every option and field is described.

- `Gun: new (o?: { damage?: number; rate?: number; mag?: number; reserve?: number; reload?: number; spread?: number; bloom?: number; maxSpread?: number; settle?: number; …`
  - `damage: number`
  - `rate: number`
  - `mag: number`
  - `reserve: number`
  - `reload: number`
  - `ammo: number`
  - `kick: { pitch: number; yaw: number }`
  - `kind?: WeaponKind` The kind it is (arm(kind)), the ammo it takes, the Pouch it reloads out of (else its own reserve).
  - `ammoType: string | null`
  - `pouch: Pouch | null`
  - `readonly spare: number` Spare rounds to reload from: in its pouch, else its reserve.
  - `justFired: boolean`
  - `empty: boolean`
  - `readonly reloading: number`
  - `readonly spreadNow: number`
  - `pull(from: P3, dir: P3, pressed?: boolean): Shot[]`
  - `wobble(dir: P3, cone: number, is3?: boolean): P3`
  - `update(dt: number): Gun`
  - `startReload(): boolean`
  - `damageAt(distance?: number, head?: boolean): number`
  - `save(): Loose`
  - `load(d: Loose): Gun`
- `ARSENAL: Readonly<Record<ArsenalKind, ArsenalEntry>>` Each weapon's numbers (the ones gs.models.weapon makes): its Gun options, ammo, case, slot, a grenade's throw, a rocket's blast, a melee weapon.
- `arm(kind: ArsenalKind, o?: Loose): Gun` A Gun with a weapon's numbers (o over them: a pouch...).
- `Bow: new (o?: { draw?: number; speed?: number; damage?: number; gravity?: number; spread?: number; shake?: number; tire?: number; nock?: number; pouch?: Pouch | null; …` A bow: drawn over draw seconds while pull is held (speed and damage grow with it; held at full past tire seconds it shakes), loosed on letting go (barely drawn: let down), the next arrow nocked from the pouch.
  - `k: number` The draw now, 0..1 (bowModel.pull(bow.k)); seconds held at full; an arrow on the string.
  - `full: number`
  - `loaded: boolean`
  - `flying: Loose[]` Arrows in flight ({ x, y, z, v, damage }) and stuck where they landed ({ x, y, z, dir, on }).
  - `stuck: Loose[]`
  - `readonly ready: boolean` Nocked and not drawn.
  - `readonly left: number` Arrows left (the pouch's and the one on the string).
  - `readonly wobble: number` How far off the aim an arrow loosed now may go (radians).
  - `update(dt: number, o?: { pull?: boolean; from?: P3 | null; dir?: P3 | null; targets?: Loose[]; hits?: (from: P3, to: P3, arrow: Loose) => Loose }): BowHit[]` Each frame: pull (held), from and dir (where it leaves, the aim), targets, hits (your own ray test, else the game's World3D).
  - `loose(from: P3, dir: P3): Loose | null` Lets the arrow go now.
  - `gather(at: P3, reach?: number): number` Picks up stuck arrows near a point: how many went back in the pouch.
  - `show(scene: Loose, make: () => Loose): BowT` Keeps a model on each arrow (make: () => gs.models.weapon('arrow')).
  - `hide(): BowT`
  - `on(ev: 'nock' | 'draw' | 'loose' | 'hit', fn: (e: Loose) => void): BowT`
  - `reset(): BowT`
- `Pouch: new (start?: Record<string, number>, o?: { max?: Record<string, number> }) => Pouch` Ammo carried by kind ('pistol', 'magnum', 'shells', 'rifle', 'rockets', 'grenades' or your own); max: the most of each.
  - `n: Record<string, number>`
  - `max: Record<string, number>`
  - `count(kind: string): number`
  - `add(kind: string, n: number): number`
  - `take(kind: string, n?: number): number`
  - `full(kind: string): boolean`
  - `save(): Record<string, number>`
  - `load(d: Loose): Pouch`
- `Loadout: new (o?: { pouch?: Pouch; sounds?: boolean; health?: Health | null; /** false: it keeps to itself (else a gs.camera GunRig the card made is kicked, drawn and …` The weapons one person carries (a slot each), the one out, and a pouch the guns share; sounds: false to play your own.
  - `pouch: Pouch`
  - `carried: Record<string, { gun: Gun | null; bow: BowT | null }>`
  - `kind: ArsenalKind | null`
  - `switching: number`
  - `health: Health | null`
  - `off: ArsenalKind | null` The shield worn beside the one out (slot 'off'), or null.
  - `readonly heldRig: GunRigT | null` The gun held in first person that its shots kick (a gs.camera GunRig the card made), or null.
  - `readonly bow: BowT | null` The bow out (its arrows come from the pouch; update it yourself: arms.bow.update(dt, { pull, from, dir, targets })), or null.
  - `readonly gun: Gun | null` The gun out (null for a thing swung or thrown, or nothing).
  - `readonly info: ArsenalEntry | null` ARSENAL's entry for the one out.
  - `readonly list: ArsenalKind[]` The kinds carried, in slot order.
  - `has(kind: string): boolean`
  - `give(kind: ArsenalKind, o?: { rounds?: number; use?: boolean }): ArsenalKind | null` Picks one up (with its rounds): drops what was in its slot (returned).
  - `take(p: Pickup): number` What a Pickups handed over: how much it took (0: leave it lying).
  - `use(kind: ArsenalKind): Loadout`
  - `next(step?: number): Loadout`
  - `prev(): Loadout`
  - `update(dt: number): Loadout`
  - `fire(from: P3, dir: P3, pressed?: boolean, o?: { at?: P3 }): Shot[]` Gun.pull with its sound (at: where), nothing while switching.
  - `reload(o?: { at?: P3 | null }): Loadout`
  - `save(): Loose`
  - `load(d: Loose): Loadout`
- `Pickups: new (o?: { reach?: number; bob?: number }) => { list: Pickup[]; add(o: Partial<Pickup> & { kind: string }): Pickup; remove(p: Pickup): Loose; taken(p: Pickup)…` Things lying in the world to pick up (weapons, kind 'ammo' with of and amount, kind 'health'); update(dt, who) gives those in reach; collect(dt, who, loadout) takes them.
- `weaponSound(kind: WeaponKind | string, what?: 'fire' | 'empty' | 'reload' | 'pump' | 'swing' | 'pin' | 'draw' | 'clang' | 'parry' | 'bash' | 'nock' | 'thunk' | 'flesh'…` A weapon's sound: 'fire', 'empty', 'reload' (over time), 'pump', 'swing', 'pin', 'draw'; at: through the game's gs.sound.Ears when there is one.
- `Shots: new (o?: { gravity?: number; push?: number; link?: boolean }) => { list: Loose[]; push: number; add(s: Shot, extra?: Loose): Loose; /** hits: your own test (fro…` push: how hard a hit shoves a loose body (kg metres a second) when update is given a physics world.
- `arc(from: P3, vel: P3, gravity?: number, o?: { steps?: number; dt?: number; ground?: ((p: P3) => boolean) | Loose; not?: Loose }): (P3 & { hit?: Loose })[]` ground: (p) => true under the floor, or a physics world (World3D or 2D Physics): the arc stops where it first meets anything there (the last point has .hit); not: a body it passes.
- `lob(from: P3, to: P3, time?: number, gravity?: number): P3`
- `Health: new (o?: { max?: number; regen?: number; delay?: number; armour?: number; maxArmour?: number; absorb?: number; downed?: boolean; bleed?: number }) => Health`
  - `hp: number`
  - `max: number`
  - `armour: number`
  - `down: boolean`
  - `dead: boolean`
  - `hits: { angle: number; amount: number; life: number }[]`
  - `readonly frac: number`
  - `readonly hurting: boolean`
  - `hurt(amount: number, o?: { from?: P3; at?: P3; facing?: number }): number`
  - `heal(n: number): number`
  - `addArmour(n: number): Health`
- …more: `CombatPart` in src/gamescroll.d.ts

## From the maker kit

From [Action and adventure kits](../maker-kit.md#action-and-adventure-kits):

**Weapons and damage** (`gs.combat`): `Gun({ rate, mag, reload, spread, recoil, pellets, falloff })`:
`gun.pull(from, dir, held)` gives the shots fired this frame (spread that blooms and settles,
shotgun pellets, full auto or one per tap), `gun.kick` is the recoil to add to your camera, and
`damageAt(distance, head)` covers range falloff and headshots. `Shots` flies slower shots (rockets,
arrows) and asks your `hits()` what each one met; `arc` and `lob` give grenade throw lines.
`Health({ regen, delay, armour, downed })` heals after a quiet spell, soaks hits with armour, can go
down before dying, and keeps the direction of each hit (`hits[].angle`) for damage arrows.
`Markers` times hit markers. `Explosives` are barrels and mines that set each other off.

**A ready-made arsenal** (`gs.combat`): `ARSENAL` holds the numbers for every weapon `gs.models.weapon` makes
(`pistol`, `revolver`, `smg`, `shotgun`, `rifle`, `sniper`, `launcher`, `grenade`, and `bat`, `pipe`, `wrench`, `baton`
to swing): its `Gun` options, the ammo it takes, the case it throws, a grenade's throw and fuse, a rocket's blast and
a melee weapon's `{ reach, damage, arc }` for `Melee`. `arm('rifle')` is a `Gun` with those numbers. `Pouch({ pistol: 36 })`
is ammo by kind with a most of each, and a gun given one (`arm(kind, { pouch })`) reloads out of it, so guns that take
the same rounds share them. `Loadout({ pouch, health })` is what one person carries, a weapon to each slot (melee, hand,
long, heavy, throw): `give(kind)` picks one up loaded (another of the same kind gives its rounds; a second long gun
takes the first's place, which `give` returns to drop), `next()`, `use(kind)` (drawing takes a moment),
`fire(from, dir, held, { at })` pulls the trigger with the weapon's sound, `reload()`, `save()` / `load()`.
`Pickups()` lies about the world: `add({ x, y, z, kind: 'shotgun' })`, `{ kind: 'ammo', of: 'shells', amount }`,
`{ kind: 'health', amount }`, with `respawn` seconds; `drops.collect(dt, hero.feet, arms)` takes what the hero walks
over and the loadout has room for (each has `spin` and `bob` to draw it turning). `weaponSound(kind, what, at)` is each
weapon's own report, click when empty, reload, pump or bolt, swing, pin and draw, heard from `at` through the game's
`gs.sound.Ears` when it made one (muffled behind walls, echoing in the place). A rocket is a flying `Shots` shot that
lights an `Explosives` charge where it lands; a grenade is a `World3D` ball added to `Explosives` with `body` and lit
(`ARSENAL.grenade.throw` has its speed and fuse; `arc` draws the throw line).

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

**Shooting from a car** (`gs.combat`): `DriveBy(car, { seat: 'driver' })` (a `gs.models` vehicle, any Object3D, or a
`gs.vehicles` Car) keeps the aim where it can go from that seat: out of the side window on its side (the gun leans
out further the further round it points), through the windscreen, out of the back window with `rear: true`; the
driver can't shoot across his own passenger. `drive.update(dt)` after the car moves, `drive.aim(wantDir)`, then
`drive.fire(gun, held)` pulls the trigger from where the gun is: the ride throws the aim about (speed and bumps:
`drive.spread`) and flying shots carry the car's speed. `drive.glass` is where a shot crosses the glass
(`car.hit(drive.glass)` breaks it), `drive.pose` the upper-body pose (`carAimL`, `carAimR`, `carAimF`) and
`drive.turn`, `drive.pitch` go to `rig.update(dt, { aimYaw: drive.turn, aim: drive.pitch })`. Police leaning out of
their car use the same.

From [Vehicles made in code](../maker-kit.md#vehicles-made-in-code):

- **People in it.** `car.seats` are its seats by name (`driver`, `passenger`, `backL`, `backR`; a
  motorbike's `rider`, `pillion`; a helicopter's `pilot`, `copilot`), each with its `point`, its `door` and
  `who` sits there.
  ```js
  trip = car.enter(player);                 // walks to the driver's door, opens it, gets in, sits, pulls it shut
  trip.then(() => { driving = true; });     // trip.step: 'walk', 'open', 'in', 'close', then 'done'
  car.exit();                               // opens the door, steps out, shuts it: the player is the game's again
  car.pull('driver', player);               // wrenches the door open, throws the driver out, gets in in their place
  car.putIn(driver, 'driver');              // a car that comes with someone at the wheel (takeOut(person) the other way)
  ```
  A person in a car, or on the way in or out, is the car's: its `update(dt)` runs their rig, sits them on
  the cushion, and puts their hands on the wheel as it turns (a motorbike's: on the bars), so leave anyone
  with `person.vehicle` set alone. A person who is pulled out is thrown down by their
  `gs.characters.Reactions` if they have one (`trip.thrown` says who it was; they are the game's again).
  `seats.driver.hold = false` frees the hands (shooting out of the window: `gs.combat.DriveBy`). The poses
  are `drive` and `ride` (any `gs.poses` rig has them). Enter and exit take about four seconds with the walk,
  `pull` about three and a half.

## In real games

2 games use it (`node scripts/examples.mjs gs.combat` lists them). The shortest:

`src/games/long-shadow.js` (Long Shadow, village, 4148 lines):

```js
const { Sky, Weather } = gs.sky;
const { Gun, Health, Explosives } = gs.combat;
// …
    // (seen along its length the stock is all grazing angles, where any surface mirrors the sky: its wood is given less of that, and a little of its 
    for (const m of near) m.side = THREE.DoubleSide; near[1].roughness = .46; near[1].metalness = .75; gun.add(new Mesh(P.wood, near[0]), new Mesh(P.s
  gun.scale.setScalar(1.5); gun.position.set(.27, -.3, -.56); gun.rotation.set(.05, .13, -.1); gun.traverse(m => { m.castShadow = false; m.userData.no
// …
  const camp = new Campaign(CHAPTERS).attach(api);
  const gun = new Gun({ damage: 100, rate: .95, mag: 5, reload: 2.6, spread: 0, bloom: 0, recoil: .03, sideways: .3, recover: 3, auto: false, range: 6
  const me = new Health({ max: 100, regen: 14, delay: 4 });
// …
    const d = dirOf(look.yaw + sy, look.pitch + sp + BORE, tmpB).clone();
    const s = gun.pull({ x: eye.x, y: eye.y, z: eye.z }, d, true); gun.pull(eye, d, false);
// …
  function hurtMe(n, from) {
    me.hurt(n); const e = WD.v.cam.position, rel = angDiff(Math.atan2(-(from.x - e.x), -(from.z - e.z)), look.yaw);
// …
  }
  function drumHit(b) { if (b.gone) return; boom.light(b, true); }
```

`src/games/solis-bay.js` (Solis Bay, mover, 4739 lines):

```js
const { Swimmer } = gs.climb;
const { arm, Pouch, Pickups, Health, DriveBy, Markers, Explosives, Shots, ARSENAL, weaponSound } = gs.combat;
// …
    swim = new Swimmer({ height: 1.8, water: metro.water, world });
    pickups = new Pickups({ reach: 1.9 });
// …
    impacts = new Impacts(v, { particles: fx3d, marks: true, holes: 36, cases: 40, link: false });
    markers = new Markers();
    explosives = new Explosives({ fuse: 0.14, radius: 7.5, damage: 95, world: false, link: false });
    shots = new Shots({ gravity: 0, push: 12, link: false });
// …
    awardRep(8, `+8 ${crewName} ${labelTag} · +$${pay}`, '#ff9f43');
    markers.add(head, true);
// …
      if (Math.hypot(b.x - ax, b.z - az) < radius * 0.85 && Math.hypot(b.x - ax, b.z - az) > 0.25) {
        explosives.light(b, true);
// …
    });
    driveBy = new DriveBy(activeCarMesh, { seat: seatName, open: !!activeCarProfile.bike });
```

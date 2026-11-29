# gs.characters

Living 3D characters: look at, reach, planted feet, wobble, faces, people who react.

`gs.characters`: `lookAt`, `reach` (two-bone IK), `Carry` (things at the hip or on the back, `draw`n to the hand and `sheathe`d), `Steps` (feet that plant), `Wobble`, `Face` (blend shapes, blinking, lip sync with `say(text)`), `shapes(geo, {...})`, `Reactions(character, { world, mover })` (people who react physically: `hit(push, at)`, `blast`, `trip`, `fall`, `brace`; they flinch, take steps to keep their balance, fall as a ragdoll and get up; steer only while `!react.busy`); ragdolls are `World3D.ragdoll()`.

<!-- made below: node scripts/kit-guides.mjs remakes everything under this line from src/gamescroll.d.ts, docs/maker-kit.md and src/games; edit those, or the part above -->

## What's in it

From `src/gamescroll.d.ts` (`CharactersPart`), where every option and field is described.

- `lookAt(obj: Loose, target: Loose | null, dt?: number, o?: { max?: number; up?: number; speed?: number }): Loose`
- `reach(upper: Loose, lower: Loose, target: Loose, o?: { pole?: Loose; length?: number; end?: Loose }): boolean`
- `Steps: new (o?: { feet?: [number, number][]; stride?: number; lift?: number; time?: number; lead?: number; ground?: ((x: number, z: number) => number) | null }) => { f…`
- `Wobble: new (o?: { stiffness?: number; damping?: number }) => { value: number; hit(amount?: number): Loose; update(dt: number): Loose }`
- `Face: new (mesh: Loose, o?: { blinkEvery?: number; speed?: number }) => FaceT` Blend shapes on a mesh eased together, blinking by itself, lip sync to gs.sound.say.
  - `blinkEvery: number`
  - `readonly talking: boolean`
  - `set(name: string, amount?: number): FaceT`
  - `say(text: string, o?: SayOptions & { onStart?: () => void }): SaidLine` Says it with the mouth following the sound (shut until it is heard).
  - `hush(): FaceT`
  - `mouth(level: number | null): FaceT`
  - `blink(): FaceT`
  - `update(dt: number): FaceT`
- `shapes(geo: Loose, fns: Record<string, (p: Loose, out: Loose) => void>): Loose` Adds blend shapes to a geometry: fn sets out to how far each rest point p moves.
- `visemes(text: string, o?: { rate?: number }): { t: number; ch: string; open: number; wide: number; round: number }[] & { end: number }` Mouth shapes over time for a line of speech.
- `FACE_SHAPES: string[]`
- `readLine(text: string): LineReading` How a line of dialogue is meant, read from its words on the device: feeling, stress, question, doubt, no, yes, hesitation (cheap; the last 64 kept).
- `Reactions: new (body: Loose, o?: ReactionsOptions) => ReactionsT` People who react physically: one for each character on a gs.poses rig (figure(), person(), gs.models.human()).
  - `readonly busy: boolean` true while the character is not the game's to steer (staggering, falling, down or getting up).
  - `readonly down: boolean` true while it lies on the ground.
  - `state: 'steady' | 'stagger' | 'falling' | 'down' | 'rising'`
  - `stepped: boolean` true for one frame: a recovery step landed; it hit the ground (impact: metres a second); it is back on its feet.
  - `landed: boolean`
  - `rose: boolean`
  - `impact: number`
  - `limp: boolean`
  - `steady: number`
  - `rest: number`
  - `doll: Loose | null` The ragdoll while there is one (parts, part(name), push, hit, drive, relax).
  - `hit(push: number[] | XYZ, at?: number[] | XYZ | null): ReactionsT` A blow: push is the change of speed it would give the body (metres a second, world), at a world point (default the chest).
  - `blast(point: number[] | XYZ, strength?: number, radius?: number): ReactionsT` Thrown by an explosion at point: strength is metres a second at the centre, nothing at radius.
  - `trip(dir?: number[] | XYZ | null): ReactionsT` The legs caught on something: a stumble, or a fall at a run.
  - `fall(push?: number[] | XYZ | null, o?: { limp?: boolean }): ReactionsT` Goes down now. limp: nobody in it (knocked out, shot): it stays down until getUp({ revive: true }).
  - `brace(from?: number[] | XYZ | null, seconds?: number): ReactionsT` Arms up against something coming from a world point, for some seconds.
  - `getUp(o?: { revive?: boolean }): ReactionsT`
  - `reset(): ReactionsT` Stands it up at once, steady (a new round).
  - `update(dt: number): ReactionsT` Each frame, after rig.update(dt).
- `Carry: new (person: Loose, o?: { spots?: Record<string, CarrySpot>; time?: number }) => CarryT` Things carried on the body and drawn to the hand: a sword at the hip, a greatsword or a shield on the back, a quiver, a dagger at the belt.
  - `person: Loose`
  - `things: Record<string, Loose>`
  - `readonly busy: boolean`
  - `add(name: string, thing: Loose, spot: string | CarrySpot, o?: { grip?: P3; along?: P3; face?: P3; hand?: 'L' | 'R'; held?: { at: P3; dir: P3; face: P3 }; /** a scabbar…`
  - `draw(name: string, o?: { time?: number }): boolean` The hand goes to it, takes it ('grab') and brings it round ('drawn').
  - `sheathe(name: string, o?: { time?: number }): boolean`
  - `set(name: string, where: 'hand' | 'spot'): boolean` Straight to the hand or the spot, no reach (a round's start).
  - `held(hand?: 'L' | 'R'): string | null` The name of what is in a hand, or null.
  - `on(ev: 'grab' | 'drawn' | 'stowed', fn: (e: { name: string; to?: string }) => void): CarryT`
  - `update(dt: number): void`
  - `clear(): void`
- `SPOTS: Record<string, CarrySpot>` Where things are carried: hipL, hipR, back, backL, shield, quiver, bow, belt.
- `Solid: new (person: Loose, o?: { world?: Loose | false; pad?: number; head?: boolean; link?: boolean }) => SolidT` A person's body as solid rods (trunk, seat, thighs, shins, arms, head; the ones the cloth goes round), to keep what is posed by hand out of what is solid: acted falls and key poses out of walls (keepOut), the way…
  - `person: Loose`
  - `readonly rods: SolidRod[]`
  - `readonly world: Loose | null`
  - `update(): SolidT` The rods where the bones are now.
  - `keepOut(o?: { world?: Loose; up?: boolean; most?: number; ground?: boolean; tries?: number }): { x: number; y: number; z: number } | null` Puts the person back out of the world's still things after rig.update() (moves person.position): how far, or null if clear.
  - `room(dir: XYZ | { x: number; z: number; y?: number } | number[], length?: number, o?: { world?: Loose; r?: number; heights?: number[] }): number` Metres clear that way ({ x, z } or [x, z]; with y too) from the hips, up to length: for picking which way to go down.
  - `keepOff(thing: Loose, o?: { pivot?: XYZ | number[] | null; local?: boolean; from?: XYZ | number[]; to?: XYZ | number[]; r?: number; skip?: string[]; ahead?: boolean; w…` Turns a held thing about pivot as little as it takes to get it out of this body (but the parts in skip) and out of walls: the turn made (radians).
  - `bounds(pad?: number): { lo: XYZ; hi: XYZ }` The box round every rod.

## From the maker kit

From [Living characters and ragdolls](../maker-kit.md#living-characters-and-ragdolls):

`const { lookAt, reach, Steps, Wobble } = gs.characters;` Motion for characters you build from parts
(groups with their origins at the joints, limbs hanging down their own -y, facing +z).

```js
lookAt(guard.head, hero.position, dt, { max: 1.1 });          // null looks ahead again
reach(thigh, shin, steps.feet[0].pos);                        // two-bone IK: bends the knee
steps = new Steps({ feet: [[-.15, 0], [.15, 0]], stride: .45, ground: (x, z) => 0 });
steps.update(dt, hero);                                       // feet[i].pos, .lifting, .landed (footstep sound)
wobble.hit(1); wobble.update(dt); body.rotation.x = wobble.value * .4;   // springy hit reaction
```

In 3D, ragdolls are part of 3D physics (2D games use `gs.physics` `phys.ragdoll(x, y)`, above). On a
character with a `gs.poses` rig (`figure()`, `person()`, `gs.models.human()`), `rag = phys.ragdoll(guard, { push: [0, 2, -5] })`
is a jointed ragdoll: eleven bodies (hips, chest, head, upper and lower arms and legs) joined where the
joints are, each turning only as far as a real one does (a knee bends one way; a head can't spin round),
and the character stays one skinned mesh whose bones follow them. `rag.push(x, y, z)`, `rag.hit('head', x, y, z, point)`,
`rag.part('armL')`, `rag.still()`, `rag.remove()` (it stays as it lies). It has muscles: `rag.drive({ armL: [-1.2, 0, .3], foreL: [-.6, 0, 0] }, .6)`
turns its joints towards a pose (the rig's angles from rest; strength 0 limp to 1 firm), so a falling body can
throw its arms out; `rag.relax()` lets go. A character you built from loose parts with no rig:
`phys.ragdoll(guard, { limbs: [head, armL, armR, legL, legR], push })` (each limb swings at its origin).

From [Carried and drawn](../maker-kit.md#carried-and-drawn):

`const { Carry } = gs.characters;` Things worn on the body until they are wanted: a sword at the hip, a
greatsword or a bow across the back, a shield slung behind, a quiver, a dagger at the belt (or a torch, a
tool). One for each person with a rig (`gs.models.human()` best: its hand closes round the grip).

```js
const kit = new Carry(hero);
kit.add('sword', swordMesh, 'hipL', { sheath: true });       // its grip at its origin, its blade up its +y
kit.add('shield', shieldMesh, 'shield');                      // flat on the back, face out
kit.on('grab', e => sounds.slash());
kit.draw('sword');                                            // the right hand goes to the hilt and brings it round
hero.rig.update(dt); kit.update(dt);                          // after the rig, each frame
kit.held('R');                                                // 'sword' once it is in hand; kit.sheathe('sword') puts it back
```

Spots: `hipL`, `hipR`, `back`, `backL`, `shield`, `quiver`, `bow`, `belt`, or your own `{ bone, at, dir,
face, hand }` (in the person's own space as they stand). `grip`, `along`, `face` say how a thing of your own
is made; `held` how the hand holds it if the usual grip doesn't suit it; `set(name, 'hand')` with no reach.
A `gs.models.weapon` brings all that with it: `kit.add('shield', gs.models.weapon('shield', { style: 'heater' }), 'shield')`
goes to the left hand held by its grip, a bow too, and a spear, a staff or a longsword has the other hand on it once drawn
(`both: false` for one hand).

From [A body that stays out of walls](../maker-kit.md#a-body-that-stays-out-of-walls):

`const { Solid } = gs.characters;` The body of a posed person (a `gs.models.human`, a `gs.poses` person or a figure)
as rods on the trunk, thighs, seat, shins and arms and a ball for the head, that follow the bones, for a body your
game poses or plays clips on (a fall acted from a clip, a man leaning on a wall) rather than one a ragdoll moves:

```js
body = new Solid(man);                                   // finds the game's World3D, or { world }
body.room({ x: 0, z: -1 }, 1.8);                         // how far he can go down that way before a wall, a kerb, a cart (0..1.8)
update(dt) { man.rig.update(dt); const k = body.keepOut({ up: false, most: .12 }); if (k) { x += k.x; z += k.z; } }   // moved out of the walls
body.keepOff(rifle, { pivot: grip, local: true });       // a thing he holds turned about its grip until it is out of his body
```

`keepOut()` looks at each rod against the world's still things and moves the whole body out of them by the
smallest move (it never pushes down; `up: false` keeps it on the ground; `most` is the most it moves in one go) and
gives back the move it made, or null. `room(dir, length)` sweeps a ball at shin and hip height from the hips that
way. `keepOff(thing, { pivot, local, ahead })` turns something held about the pivot until it is clear of the
body's rods and of the world's walls (`walls: false`: the body alone; `ahead: true`: only the longer side of the
pivot, so a stock in the shoulder may touch); `weapon.wield()` does this by itself.

From [People who react](../maker-kit.md#people-who-react):

`const { Reactions } = gs.characters;` One for each character with a rig. It decides nothing about your
game: you tell it what happened to the body, and it moves the body the way a body moves.

```js
react = new Reactions(hero, { world: phys, mover });   // world: falls are a real ragdoll; without one they are acted
update(dt) {
  if (!react.busy) { /* steer hero as usual */ }
  hero.rig.update(dt, { speed }); react.update(dt);    // every frame, after the rig
  if (react.stepped) sounds.step(); if (react.landed) feel.land(x, y);   // true for one frame each
}
react.hit([0, 0, -2.5], bullet.point);    // a change of speed (metres a second, world) at a world point
react.blast(bomb.position, 9, 6);         // strength at the centre, radius
react.trip();                             // legs caught: a stumble, or a fall at a run
react.fall(null, { limp: true });         // knocked out or shot: stays down until react.getUp({ revive: true })
react.brace(grenade.position, .8);        // arms up against something coming
```

- **How hard decides what happens.** A light blow only makes the part it landed on give (a head snaps back, a
  shoulder turns, a knee buckles). A harder one sets the body **staggering**: it takes real steps to get its
  feet back under its weight, as many as it needs, and you have it back when it is steady. Harder still, a
  blow to the legs, too many steps, or no ground where the next step must go (a ledge), and it **falls**:
  a ragdoll that throws its arms towards the ground, lands (`react.landed`, `react.impact` in metres a
  second), lies a moment (`rest`, default 1.4 s), and **gets up** from its front or its back, facing the way
  a person getting up from there would.
- `react.state` is `'steady'`, `'stagger'`, `'falling'`, `'down'` or `'rising'`; `react.busy` is true for all
  but the first; `react.down` while it lies. `react.reset()` in `reset()` stands it up at once.
- `steady: 2` is a brute who shrugs off what fells a person; `.5` someone already hurt. Change `react.steady`
  as health drops.
- With `world` it also puts its hands out against a wall it is about to run into, and is knocked back off it
  at a run (`walls: false` turns that off; `level` is what counts as a wall, as for `gs.sound.Ears`).
  `ground: (x, z) => height` for uneven floors and edges (the height of whatever is down there; `-Infinity` for a pit).
- With `mover` (the `phys.mover()` that walks the character) a stagger stops at walls, the mover stands aside
  while the body is down so nothing bumps into an empty capsule, and it is put back where the body gets up.
- Without `world`, falls are acted (forwards onto the hands or back onto the seat) and the body gets up the
  same way. On a desktop a falling body measured about a tenth of a millisecond a frame, physics and all, and
  one standing a few hundredths (not yet measured on a phone).

More in docs/maker-kit.md: "Skinned people, faces and lip sync", "Action and adventure kits", "Vehicles made in code".

## In real games

2 games use it (`node scripts/examples.mjs gs.characters` lists them). The shortest:

`src/games/long-shadow.js` (Long Shadow, village, 4148 lines):

```js
const { World3D } = gs.physics3d;
const { Solid } = gs.characters;
// …
  }
  const solidOf = m => m.userData.solid ||= new Solid(m, { world: phys });
```

`src/games/solis-bay.js` (Solis Bay, mover, 4748 lines):

```js
const { World3D, loadPhysics3D, physics3DReady } = gs.physics3d;
const { Reactions } = gs.characters;
// …
      gw.update(0, { how: 'ready', hands: true, keep: false });
      const react = new Reactions(gb, { world: false, ground: (x, z) => metro.ground(x, z), steady: 0.9, rest: 3.0 });
// …
      if (!prevDriver.react) {
        prevDriver.react = new Reactions(prevDriver, { world: false, ground: (x, z) => metro.ground(x, z), rest: 2.2 });
```

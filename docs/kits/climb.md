# gs.climb

Ledges, climbing, ropes and swimming.

`gs.climb` (`Ledges`, `Climber`, `Rope`; `Swimmer`: wade, swim, dive with a breath, climb out onto the bank, in the game's Water or Sea; `Runner`: free running over, across, up and under what is in the way; `Flee`: someone running from the player)

**Free running reads boxes, not the level.** A `Runner` is given `things`: boxes `{ x, z, w, d, h, y0, turn }` near a
point (`(x, z, r) => city.runThings(x, z, r)` gives a gs.city street's bins, benches, parked cars, posts and buildings).
Each frame `update(dt, { x, z, yaw, speed }, free)` looks a quarter of a second ahead at the run's speed and, with
`free` (a run button held, as in a street game), takes what it meets: by the thing's top and how far across it is, a
`vault` (a bin, a bench, a low wall), a `hoodSlide` (a car across the way), a `mantle` (a wall to head height and a bit),
`climbUp` onto something too deep to drop over (a car run along, then off it with a `drop`, a `roll` from higher than
2.2 m), or a `slideUnder` (a barrier, a table: its `y0` up off the ground). While `busy` it places the body itself
(`pos`, with `pose` and `at` for gs.poses' `vault`, `hoodSlide`, `mantle`, `slideUnder`, `roll`): the game moves it with
its own walker the rest of the time. A thing too high is `blocked`, and `steer` says which way round is nearer; `ahead`
says what is coming either way, for a prompt. `go(me)` takes it on a press instead (from a stand too).

**A foot chase is the one running away deciding.** `Flee.think(dt, me, chaser)` gives `{ yaw, speed, free }` for the
runaway's own Runner: the way most open and most away from the chaser out of a fan of ways (things it can go over count
as open, a bit dearer: it takes them, and they slow a chaser; with the chaser within 10 m, `bold` (.45) makes it pick
the way over one or two of them, putting them between the two), keeping on its way rather than zigzagging, towards `goal`
if given. It sprints while it has `breath` and the chaser is close, then is `tired` for a moment (slower, looking back:
the chaser's chance), caught within `catch` metres, `lost` past `lose` metres for `gone` seconds. Have the city's people
get out of its way (`city.people.scare`).

<!-- made below: node scripts/kit-guides.mjs remakes everything under this line from src/gamescroll.d.ts, docs/maker-kit.md and src/games; edit those, or the part above -->

## What's in it

From `src/gamescroll.d.ts` (`ClimbPart`), where every option and field is described.

- `Ledges: { new (): { list: Loose[]; add(a: P3, b: P3, normal: { x: number; z: number }, o?: Loose): Loose; closest(p: P3, filter?: (l: Loose) => boolean): Loose }; from…`
- `Climber: new (ledges: Loose, o?: { height?: number; reach?: number; shimmy?: number; leap?: number; upTime?: number; leapTime?: number; out?: number }) => { state: 'fr…`
- `Runner: new (o?: { things?: RunThing[] | ((x: number, z: number, r: number) => RunThing[]); height?: number; look?: number; min?: number; moves?: Loose }) => RunnerT` Free running: goes over, across, up and under what is in the way at a run (a bin vaulted, a car's bonnet slid across, a wall climbed over, a barrier slid under, a drop rolled out of).
  - `state: string` 'run' on its feet, or the move under way: 'vault' | 'hoodSlide' | 'mantle' | 'climbUp' | 'slideUnder' | 'drop'.
  - `readonly busy: boolean`
  - `pos: P3` Where the feet are (y: over a thing during a move, or on top of one it climbed onto).
  - `pose: string | null`
  - `at: number`
  - `ahead: { kind: string; thing: RunThing; d: number } | null` The next thing in the way and the move it would take ('blocked' when too high to cross).
  - `steer: number` -1, 0 or 1: the way to turn round a thing too high to cross (+ towards a bigger yaw).
  - `on: RunThing | null` The thing stood on, after climbUp (null on the ground).
  - `events: string[]` This frame: a move's name as it starts, 'over' and 'landed' as it ends.
  - `taken: number`
  - `update(dt: number, me: { x: number; z: number; yaw?: number; speed?: number; free?: boolean }, free?: boolean): this` me: the body's x, z, yaw and forward speed; free: take what is ahead by itself (a run button held).
  - `go(me: { x: number; z: number; yaw?: number; speed?: number }): boolean` The move for what is ahead, on a press (from a stand too).
  - `cast(x: number, z: number, yaw: number, far: number, y?: number, skip?: RunThing | null): { thing: RunThing; d: number; out: number } | null`
  - `moveFor(hit: { thing: RunThing; d: number; out: number }, y?: number): string | null`
  - `reset(): void`
- `Flee: new (o?: { things?: RunThing[] | ((x: number, z: number, r: number) => RunThing[]); speed?: number; sprint?: number; breath?: number; back?: number; tired?: numb…` A foot chase: someone running from the player through the streets, choosing the open way and the way over things, away from who chases (and towards goal), sprinting while it has breath, tiring, caught within catch…
  - `state: 'run' | 'tired' | 'caught' | 'lost'`
  - `left: number` Breath left (seconds of sprinting).
  - `events: string[]` This frame: 'tired', 'second wind', 'caught', 'lost'.
  - `think(dt: number, me: { x: number; z: number; yaw?: number; speed?: number }, chaser: { x: number; z: number }): { yaw: number; speed: number; free: boolean; look: boo…`
  - `reset(): void`
- `RUN_MOVES: Loose` What each free-running move takes: the highest top (most), the furthest across, how long it lasts, its pose.
- `Rope: new (anchor: P3, length?: number, o?: { gravity?: number; pump?: number; damping?: number }) => { anchor: P3; length: number; catch(feet: P3, vel: P3, height?: n…`
- `Swimmer: new (o?: { height?: number; breath?: number; speed?: number; fast?: number; dive?: number; wade?: number; deep?: number | null; hurt?: number; climb?: number;…` Swimming: wading in the shallows (slower the deeper), swimming at the surface, treading water, diving under with a breath that runs out, coming up for air, and climbing out onto an edge up to `climb` metres over the…

## From the maker kit

From [Action and adventure kits](../maker-kit.md#action-and-adventure-kits):

**Climbing** (`gs.climb`): `Ledges.fromLevel(level3d)` finds every edge you can hang from (or `add()`
your own). `Climber` grabs a ledge in reach, shimmies, turns corners, climbs up, leaps to the next
handhold the way you push, drops or kicks off. `Rope` is a swing you pump higher. `climber.pos` and
`climber.state` drive your character and its poses.

**Swimming** (`gs.climb`): `Swimmer()` takes the hero into the water the game made (every `gs.outdoors` `Water` and
`Sea` is found by itself; or `water:` a level, a function of x and z, or a `gs.flow` `Streams` whose current carries
them). Call `swim.update(dt, { move, up, down, fast }, hero)` after your own `hero.walk()`: ankle deep nothing changes;
deeper it wades (`swim.slow`: the walk slows to about half by the waist); out of its depth it swims at the surface
(`pose` `'swim'`, the front crawl, or `'tread'` when the stick is let go, shoulders at the surface) with the mover's
gravity off; `down` dives under (`'diveDown'`, `'dive'`, `'diveUp'`) and the breath runs out (`swim.air`, events
`'low'`, `'empty'`; `swim.hurt` is the damage from then on until they come up, gasping); pushing into a bank, a jetty or a
pool's edge up to `climb` metres (.9) over the water pulls them out onto it (`'climbOut'` with `swim.at`). A Water made
with ripples splashes and leaves a wake by itself. Then `rig.play(swim.pose, { at: swim.at })` when there is one and
face `swim.facing`. With no mover, move `{ x, y, z }` feet by `swim.vel`.

**Free running and foot chases** (`gs.climb`): `new Runner({ things })` goes over, across, up and under what is in the
way at a run. `things` are boxes `{ x, z, w, d, h, y0, turn }` (`(x, z, r) => city.runThings(x, z, r)` for a gs.city
street). Each frame `run.update(dt, { x, z, yaw, speed }, runHeld)`: with the run held it takes what it meets, by the
thing's top and how far across it is (`vault`, `hoodSlide` over a car's bonnet, `mantle` over a wall, `climbUp` onto
something deep and a `drop` or `roll` off it, `slideUnder` a barrier); while `run.busy` it places the body (`run.pos`)
and names the pose (`run.pose`, `run.at` for gs.poses), else your walker moves it and `run.steer` turns it round what is
too high. `new Flee({ things })` is someone running from the player: `flee.think(dt, runaway, player)` gives
`{ yaw, speed, free }` for the runaway's own Runner, the open way away from the player and over what is in it, sprinting
while it has breath, then `tired` for a moment, `caught` within reach or `lost` far off.

From [Cliffs, caves and overhangs](../maker-kit.md#cliffs-caves-and-overhangs):

- Not there: the rock cannot be dug or broken while playing (it is made once: `gs.voxels` is for ground
  that changes, `gs.destruction` for things that come apart); it has no uvs, so a texture of your own
  has to be mapped by position, as `looks.rock` does (which in a Next Gen view also makes its joints and grit
  real shape up close by itself: `HD.rockRelief`); it is drawn as finely far away as close to; and
  nobody climbs it by themselves (`gs.climb` is yours to place).

## In real games

1 game uses it (`node scripts/examples.mjs gs.climb` lists them). The shortest:

`src/games/solis-bay.js` (Solis Bay, mover, 5498 lines):

```js
const { Boat, Hover } = gs.craft;
const { Swimmer } = gs.climb;
// …
    hide = new TakeCover(cover);
    swim = new Swimmer({ height: 1.8, water: metro.water, world });
// …
    if (!alreadySeated) activeCarMesh.putIn?.(activeLead.body, seatName);
    swim.reset();
// …
    if (!alreadySeated) boatMesh.putIn?.(activeLead.body, 'helm', { from: swim.state !== 'out' ? 'water' : undefined });
    swim.reset();
// …
    if (!alreadySeated) heliMesh.putIn?.(activeLead.body, 'pilot');
    swim.reset();
// …
    leadIdx = 1 - leadIdx;
    swim.reset();
// …
      hide.reset();
      swim.reset();
// …
          swimInput.fast = sprinting;
          swim.update(sdt, swimInput, mover);
```

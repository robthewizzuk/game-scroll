# gs.ai

Crowds that chase, flee, flock and hunt; grid paths; state machines, behaviour trees, utility AI; swarms.

[Actor budgets](../maker-kit.md#actor-budgets) limit perception and path requests per tick.
Keep movement and rules at full rate. A separate display limit controls distant actors.

`gs.ai`: `Crowd` (`add(x, y).chase(t) / flee / wander / follow(route) / flock / hunt(t, nav)`), `NavGrid` (`path`, `sees`), `Brain` (state machine), `Tree` (behaviour trees: mistreevous text, actions by name), `Choose` (utility AI: the highest-scoring want), `YUKA`, `Swarm({ count, w, h, speed })` (thousands of flockers on the graphics chip where the phone can: `pull(x, y, { strength, radius })`, `obstacle`, `near`, `kill`, `x`/`y` arrays; `Swarm.max()`).

<!-- made below: node scripts/kit-guides.mjs remakes everything under this line from src/gamescroll.d.ts, docs/maker-kit.md and src/games; edit those, or the part above -->

## What's in it

From `src/gamescroll.d.ts` (`AiPart`), where every option and field is described.

- `ActorBudget: typeof ActorBudget`
  - `constructor(o?: { name?: string; paths?: number; perception?: number; distant?: number; every?: number })` Maximum queries per tick (2 paths, 8 perception) and distant displays (16 every 4 ticks per actor).
  - `update<A extends { id: number | string }>(dt: number, actors: Iterable<A>, jobs: ActorJobs<A>): this` One update per simulation tick.
  - `detail(distant: number, every?: number): this` Change only how often distant actors are drawn.
  - `clear(): this` Forget all outstanding requests and start at tick zero.
- `Crowd: new (o?: { link?: boolean; budget?: ActorBudget; near?: (agent: Loose) => boolean; wantsPerception?: (agent: Loose) => boolean; perceive?: (agent: Loose, dt: nu…`
- `NavGrid: new (...a: Loose[]) => Loose`
- `Brain: new (...a: Loose[]) => Loose`
- `YUKA: Loose`
- `Swarm: typeof Swarm`
  - `constructor(o?: { count?: number; w?: number; h?: number; speed?: number; sight?: number; separate?: number; align?: number; cohere?: number; wander?: number; edges?: …`
  - `readonly count: number`
  - `living: number`
  - `gpu: boolean`
  - `x: Float32Array`
  - `y: Float32Array`
  - `vx: Float32Array`
  - `vy: Float32Array`
  - `alive: Uint8Array`
  - `speed: number`
  - `sight: number`
  - `separate: number`
  - `align: number`
  - `cohere: number`
  - `wander: number`
  - `edges: 'wrap' | 'bounce'`
  - `ready: Promise<boolean>` Resolves true once it's moving on the GPU (false if it stays on the CPU).
  - `pull(x: number, y: number, o?: { strength?: number; radius?: number }): this` Towards (x, y) this frame; strength < 0 pushes away.
  - `obstacle(x: number, y: number, r: number): this`
  - `clearObstacles(): this`
  - `kill(i: number): this`
  - `revive(i: number, x: number, y: number): this`
  - `place(i: number, x: number, y: number): this`
  - `angle(i: number): number`
  - `near(x: number, y: number, r: number): number[]` Living ones within r of (x, y), as indices.
  - `order(): number` 0 (all over) to 1 (all heading one way).
  - `update(dt: number): this`
  - `sync(): Promise<void>`
  - `dispose(): void`
  - `static max(): number` About how many this phone moves smoothly (8192 with the GPU, 2000 without).
- `Tree: typeof Tree`
  - `constructor(definition: string | object, agent: Record<string, (...a: Loose[]) => Loose>, o?: { seed?: number; /** Corrections (with see): true, or a gs.brains.Coach t…`
  - `static ok: string`
  - `static fail: string`
  - `static run: string`
  - `update(dt: number): this`
  - `reset(): this`
  - `readonly state: 'running' | 'ok' | 'failed'`
  - `path(): string[]`
  - `readonly coach: Coach | null` The coach, when it was given one and a see.
  - `correct(name: string): this` "In a moment like this, do this": makes the built-in condition [Told, "Name"] true in moments like it, so give the tree a branch for it first: sequence { condition [Told, "Flee"] action [Flee] }.
  - `avoid(name?: string): this` "Not that, in a moment like this": the action named (default: the one it last ran) fails at once in moments like it, and the tree goes on to its next branch.
  - `readonly told: { action: string; not: boolean } | null` After update(): what the coach's examples changed this step, or null.
- `Choose: typeof Choose`
  - `constructor(options: Record<string, Consideration | Consideration[] | { score: Consideration | Consideration[]; weight?: number }>, o?: { stick?: number; noise?: numbe…`
  - `pick(...a: Loose[]): string`
  - `scores: Record<string, number>`
  - `current: string | null`
  - `readonly coach: Coach | null` With coach: want.coach.correct('sleep') ("there, it should have wanted sleep"), want.coach.avoid(), want.coach.recalled.
  - `static linear: Consideration`
  - `static quad: Consideration`
  - `static root: Consideration`
  - `static invert: Consideration`
  - `static logistic(mid?: number, k?: number): Consideration`
  - `static step(at?: number): Consideration`

## From the maker kit

From [AI](../maker-kit.md#ai):

`const { Crowd, NavGrid, Brain } = gs.ai;` Steering and path finding from [Yuka](https://mugen87.github.io/yuka/),
in your game's 2D units.

```js
reset() {
  crowd = new Crowd();
  bat = crowd.add(50, 50, { speed: 120 }).chase(player);    // anything with x, y
  sheep = crowd.add(200, 300, { speed: 60 }).wander().flock();
  nav = new NavGrid(20, 30, 16, (cx, cy) => level[cy][cx] === '#');
  guard = crowd.add(40, 40).hunt(player, nav);                // goes round the walls, re-plans as you move
}
update(dt) { crowd.update(dt); }                             // read bat.x, bat.y, bat.angle
```

- Steering: `seek`, `arrive`, `flee(target, panic)`, `chase`, `pursue(agent)`, `evade(agent)`,
  `wander()`, `follow(route, loop)`, `separate()`, `flock()`, `stop()`. They combine: `.wander().flee(cat)`.
- `NavGrid`: `path(x1, y1, x2, y2)` → `[{ x, y }, ...]` or null, `sees(x1, y1, x2, y2)` (line of sight),
  `set(cx, cy, wall)` (doors, towers), `blocked(x, y)`.
- `Brain(start, { state: { enter, update(dt), exit } })`: `go(name)`, `is(name)`, `time` in the state.
- All of Yuka is there as `gs.ai.YUKA` (fuzzy logic, goals, vision cones, nav meshes).

From [Actor budgets](../maker-kit.md#actor-budgets):

Use `gs.ai.ActorBudget` to spread optional work across ticks. For a village of couriers, let a few
choose a new route on each tick. Move everyone along their current route every tick. Do the same
for scoring, collisions, clocks and other rules.

```js
const { ActorBudget, Crowd } = gs.ai;
// In reset(), with the player, depot and NavGrid ready
const budget = new ActorBudget({ name: 'Couriers', paths: 2, perception: 6 });
const couriers = new Crowd({
  budget,
  near: a => Math.hypot(a.x - player.x, a.y - player.y) < 160,
  perceive(a) {
    a.tag.waiting = parcels.some(p => Math.hypot(p.x - a.x, p.y - a.y) < 40);
    return a.tag.waiting ? 'parcel nearby' : 'return to depot';
  },
});
for (const q of starts) couriers.add(q.x, q.y, { tag: {} }).hunt(depot, nav);
// In update(dt)
couriers.update(dt);
```

Each crowd owns one budget. A call to `crowd.update(dt)` still moves every agent. The budget limits
`hunt` route refreshes and optional `perceive` callbacks. `wantsPerception(agent)` can skip a request.
Nearby agents have a three-tick head start. Older requests then go first, with ties broken by stable
agent ID. A queued agent follows the last route until its turn, and a fresh query uses the current
goal. A missing route keeps the existing direct approach. To wait for a route instead, use the
standalone form below. Existing crowds without a budget keep their usual update schedule.

```js
// In reset(), each walker has a unique id and a destination.
const work = new gs.ai.ActorBudget({ paths: 2, distant: 8, every: 4 });
const jobs = {
  near: a => Math.hypot(a.x - player.x, a.y - player.y) < 160,
  wantsPath: a => a.needsRoute,
  path(a) {
    a.route = nav.path(a.x, a.y, a.to.x, a.to.y);
    a.needsRoute = !a.route;
    return { route: a.route, decision: a.route ? 'walk' : 'wait', fallback: a.route ? '' : 'wait' };
  },
  show: (a, elapsed) => a.sprite.advance(elapsed),
};
// In update(dt)
work.update(dt, walkers, jobs);
```

Use one `work.update` for that group each simulation tick. Give each actor a unique integer or
short string `id` that stays with it. On the next tick a missing actor or a withdrawn request leaves
the queue. The order is perception, paths and finally display. The default limits are eight perception
calls and two path calls per tick. `show` runs every tick for nearby actors (everyone if `near` is
omitted). Distant actors get at most 16 display updates in total per tick, each actor at most once
every four ticks. Their `elapsed` includes skipped time. `work.detail(4, 8)` lowers distant display
cost without affecting either query queue. `work.clear()` starts a new round.

Keep these callbacks synchronous. A job can return a short decision string, an array of route
points or `{ decision, route, blocked, fallback }` for Studio. The game keeps the actual outcome.
Studio measures time and copies at most 12 points per route. Only tick counts and IDs affect the
queue order. For reproducible runs use a fixed tick and deterministic callbacks.

From [Behaviour trees and wants](../maker-kit.md#behaviour-trees-and-wants):

`gs.ai.Tree` is a behaviour tree (mistreevous): a short text of what to try, in what order, and when
to give up. Your object gives every action and condition by name. A condition returns true or false;
an action returns `Tree.ok` (done), `Tree.fail`, or nothing (still going, ask again next frame).

```js
const { Tree, Choose } = gs.ai;
reset() {
  guard = new Tree(`root {
    selector {
      sequence { condition [Hurt] action [Flee] }
      sequence while(SeesPlayer) until(Hurt) { action [Chase] action [Strike] }
      sequence until(SeesPlayer) { action [Walk] wait [1000, 2500] }
    }
  }`, {
    Hurt: () => me.hp < 3, SeesPlayer: () => sees(me, player),
    Flee: () => (runFrom(player), far(player) ? Tree.ok : undefined),
    Chase: () => moveTo(player) ? Tree.ok : undefined, Strike: () => (hit(player), Tree.ok),
    Walk: () => moveTo(nextPost()) ? Tree.ok : undefined,
  }, { seed: 3 });
}
update(dt) { guard.update(dt); }
```

Nodes: `sequence`, `selector`, `parallel`, `race`, `all`, `lotto [2, 1]` (weighted random), `repeat`,
`retry`, `flip`, `succeed`, `fail`, `wait [ms]` or `wait [min, max]` (game time), `branch [Name]`
(subtrees), and guards on any node: `while(Cond)` / `until(Cond)` cut a running branch short when they
change. A selector doesn't look back up its list while a later branch is running, so put a guard on each
branch for whatever should interrupt it (above: seeing the player stops the walk, getting hurt stops the
chase). `tree.path()` lists what's running (handy as a debug label). A finished tree starts again at the top.

`gs.ai.Choose` is utility AI: each want scores 0 to 1 from one or more things (multiplied, shaped by an
optional curve), and the highest wins, with a little stickiness so it doesn't flicker:

```js
const want = new Choose({
  eat: [() => 1 - me.food, Choose.quad],
  sleep: () => me.tired,
  fight: { score: [() => closeness(player), () => me.hp / 10], weight: 1.5 },
}, { stick: .1 });
const goal = want.pick();   // 'eat', 'sleep' or 'fight'; want.scores has them all
```

Curves: `Choose.linear`, `quad`, `root`, `invert`, `logistic(mid, k)`, `step(at)`. Use a Choose inside a
tree action, or to pick a `Brain` state.

Both can be coached: `new Choose(options, { coach: true })` then `want.coach.correct('sleep')`, and
`new Tree(text, agent, { coach: true, see: () => [me.hp / 10, cornered ? 1 : 0] })` then
`tree.avoid('Bite')` and `tree.correct('Flee')`
([A coach for things that decide by rules](#a-coach-for-things-that-decide-by-rules)).

From [Swarms: thousands of flockers](../maker-kit.md#swarms-thousands-of-flockers):

`gs.ai.Swarm` moves hundreds or thousands of simple creatures that flock: shoals, bats, bees,
starlings, a zombie horde. On top-end phones with WebGPU the moving is done on the graphics chip
(a compute shader); everywhere else it runs on the CPU with a spatial grid. Same rules either way,
so the game never needs to know (`swarm.gpu` says which). If the chip turns out too slow, or goes
away, it carries on on the CPU by itself.

```js
const { Swarm } = gs.ai;
reset() { fish = new Swarm({ count: Math.min(3000, Swarm.max()), w: W, h: H, speed: 70 }); }
update(dt) {
  fish.pull(food.x, food.y);                                   // come here (up to 8 pulls a frame)
  fish.pull(shark.x, shark.y, { strength: -4, radius: 90 });   // keep away from here
  fish.update(dt);
  for (const i of fish.near(shark.x, shark.y, 12)) { fish.kill(i); api.score(++score); }
}
draw(c) { for (let i = 0; i < fish.count; i++) if (fish.alive[i]) drawFish(c, fish.x[i], fish.y[i], fish.angle(i)); }
```

More in docs/maker-kit.md: "Swarms: thousands of flockers", "2D cameras, tile levels and movement", "Towns that live".

## In real games

3 games use it (`node scripts/examples.mjs gs.ai` lists them). The shortest:

`src/games/critter-quest.js` (Critter Quest, Advance · RPG, 1293 lines):

```js
const { Stick } = gs.controls;
const { NavGrid } = gs.ai;
// …
    for (let x = 13; x <= 14; x++) map.set(x, 11, '#');
    nav = new NavGrid(COLS, ROWS, T, (cx, cy) => map.solid(cx, cy));
// …
    for (const i of sv.got || []) if (items[i]) items[i].got = true;
    if (sv.gateOpen) { gateOpen = true; for (let x = 13; x <= 14; x++) { map.set(x, 11, '.'); nav.set(x, 11, false); } }
// …
    if (gateOpen) return;
    gateOpen = true; for (let x = 13; x <= 14; x++) { map.set(x, 11, '.'); nav.set(x, 11, false); }
// …
  function walkTo(wx, wy, then = null) {
    const p = nav.path(hero.x, hero.y, wx, wy);
// …
    if (!p) { sounds.deny(); return false; }
    path = { pts: p.slice(1), then, stuck: 0, lx: hero.x, ly: hero.y }; return true;
// …
      if (Math.hypot(n.x - hero.x, n.y - hero.y) < 26) { interact(n); return; }
      const spots = [[0, 1], [0, -1], [-1, 0], [1, 0]].map(([dx, dy]) => ({ x: (tx + dx) * T + 8, y: (ty + dy) * T + 8 })).filter(p => !nav.blocked(p.
// …
    }
    if (!nav.blocked(w.x, w.y)) { walkTo(w.x, w.y); feel.click(); marker = { x: tx * T + 8, y: ty * T + 8, l: .6 }; }
```

`src/games/door-committee.js` (Door Committee, Next Gen · Puzzle, 1394 lines):

```js
const { Ready } = gs.rounds;
const { NavGrid } = gs.ai;
// …
    walls.computeBoundingSphere(); lows.computeBoundingSphere(); bases.computeBoundingSphere();
    nav = new NavGrid(COLS, ROWS, 1, (x, y) => { const ch = grid[y][x]; return ch === '#'; }, { diagonal: true });
// …
    const px = cxOf(P.x) + .5, pz = cyOf(P.z) + .5;
    const r = nav.path(Math.max(.5, Math.min(COLS - .5, px)), Math.max(.5, Math.min(ROWS - .5, pz)), tx + .5, ty + .5);
// …
    if (!r) return;
    path = r.slice(1).map(p => ({ x: p.x - COLS / 2, z: p.y - ROWS / 2 }));
// …
  function buildDoor(cx) {    // the Creative Director's room: the door goes where you tapped
    grid[0][cx] = 'E'; nav.set(cx, 0, false);
// …
    if (!B.on) return;
    if (!B.path) { B.wait -= dt; if (B.wait <= 0) { B.at = 1 - B.at; const s = B.stops[B.at]; const r = nav.path(B.x + COLS / 2, B.z + ROWS / 2, s.x +
```

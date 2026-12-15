# gs.things

Game objects: add, tag, hit tests between tags, near, nearest, reuse; parent and child Nodes.

`gs.things.Things` (game objects): `add(obj, tag)`, `hit(obj, tag)`, `hits(tagA, tagB, fn)`, `near`, `nearest`, `kill`, `reuse`, `each`, `all`.

`gs.things.Node`: parent and child places (`add`, `update()`, `wx`/`wy`/`wangle`, `toWorld`, `hit`, `pick`, `attach`, `draw`).

## Reuse an object recipe

A recipe is a synchronous function returning a fresh object. Pass it to `things.spawn` for
automatic cleanup. Make the list inside `reset()` so its instances follow this round.

```js
const { Things, Signals, timed } = gs.things;
const events = new Signals();
const flash = timed(.35);
const coin = ({ x, y }, onRelease) => {
  const item = { x, y, r: 6, value: 1 };
  events.on('double', () => { item.value *= 2; });
  return item;
};
let things;
// In reset()
things = new Things();
const a = things.spawn(coin, { x: 40, y: 60 }, 'coin');
const b = things.spawn(coin, { x: 80, y: 60 }, 'coin');
things.kill(a);
events.emit('double'); // only b changes
things.spawn(flash, { x: b.x, y: b.y }, 'spark');
// In update(dt)
things.update(dt);
```

`Signals.on(name, fn)` returns an unsubscribe function. A subscription made in a recipe
or its `update` callback ends on kill, clear or owner release. Use the second factory argument,
`onRelease(cleanup)`, to register other cleanup work. A plain function accepting only
its data works too. Build mutable state inside the function. A shared array supplied in
the data stays shared.

`timed(seconds)` is the same countdown recipe used by Block Fit and Merge Drop. Each
object has its own `life` and retires when `things.update(dt)` counts down to zero.
Supply the fields to draw. A plain `things.add(obj)` still works, and ordinary objects
can use `reuse()`. Instances built with `spawn` stay out of the reuse pool.

For a transform tree, `parent.spawn(make, data)` accepts node options or a fresh
`new Node(...)`. Return the Node itself when handlers need to change its fields.
`parent.remove(child)` releases the attached subtree. Use `other.add(child)` or
`child.attach(other)` to reparent a live child. A [scene recipe](rounds.md) can own
its own list, tree and subscriptions. Adding a node to an ordinary `Things` list for
collision queries leaves its lifetime with the tree.

<!-- made below: node scripts/kit-guides.mjs remakes everything under this line from src/gamescroll.d.ts, docs/maker-kit.md and src/games; edit those, or the part above -->

## What's in it

From `src/gamescroll.d.ts` (`ThingsPart`), where every option and field is described.

- `Node: typeof Node`
  - `constructor(o?: { x?: number; y?: number; angle?: number; scale?: number; r?: number; w?: number; h?: number; [k: string]: Loose })`
  - `x: number`
  - `y: number`
  - `angle: number`
  - `scale: number`
  - `visible: boolean`
  - `r?: number`
  - `w?: number`
  - `h?: number`
  - `readonly wx: number`
  - `readonly wy: number`
  - `readonly wangle: number`
  - `readonly wscale: number`
  - `parent: Node | null`
  - `children: Node[]`
  - `spawn<Data, T extends object>(make: Recipe<Data, T>, data?: Data): Node & T` A factory may return node options or a new Node.
  - `add<T extends Node>(child: T): T`
  - `remove<T extends Node>(child: T): T`
  - `attach(parent: Node | null): this`
  - `update(): this`
  - `toWorld(x: number, y: number): XY`
  - `toLocal(x: number, y: number): XY`
  - `hit(x: number, y: number): boolean`
  - `pick(x: number, y: number): Node | null`
  - `each(fn: (n: Node) => void): this`
  - `draw(c: Ctx, fn: (c: Ctx, n: Node) => void): this`
- `Signals: typeof Signals`
  - `on(name: string, fn: (...args: Loose[]) => void): () => void`
  - `emit(name: string, ...args: Loose[]): void`
  - `clear(name?: string): void`
- `timed(seconds?: number): <T extends object>(data: T) => T & { life: number; update(dt: number, things: Loose): void }` A recipe for a thing whose life counts down and ends on update().
- `Things: new (o?: { plane?: 'xy' | 'xz'; cell?: number }) => { /** All objects, including killed objects until sweep() or update(). */ readonly list: readonly Thing[]; …`

## From the maker kit

From [Game objects](../maker-kit.md#game-objects):

`const { Things } = gs.things;` A light list of your game's objects with tags, so collisions and
"what's nearest" are one line. They stay your own plain objects: you move and draw them.

```js
reset() { things = new Things(); player = things.add({ x: 180, y: 600, r: 14 }, 'player'); }
update(dt) {
  things.each('bullet', b => { b.y -= 400 * dt; });
  things.hits('bullet', 'enemy', (b, e) => { things.kill(b); if (--e.hp <= 0) things.kill(e); });
  const coin = things.hit(player, 'coin'); if (coin) { things.kill(coin); score++; }
  things.cull(0, 0, W, H, 20, 'bullet');      // gone off screen
  things.update(dt);                          // calls each thing's own update(dt) if it has one, drops killed ones
}
draw(c) { for (const e of things.all('enemy')) drawEnemy(c, e); }
```

- Shapes: `r` (circle), `w` + `h` (box centred on x, y) or neither (a point). A thing can have several tags.
- `all(tag)`, `count(tag)`, `first(tag)`, `each(tag, fn)`, `hit(obj, tag)`, `hitsOf(obj, tag)`,
  `hits(tagA, tagB, fn)` (fast with hundreds), `near(x, y, r, tag)`, `nearest(x, y, tag)`, `tag()`, `untag()`, `is()`.
- `reuse(tag, make, init)` recycles killed objects (less garbage in busy games).
- 3D games: `new Things({ plane: 'xz' })` uses x and z.

From [Feel, sound, touch and 2D animation (round 9)](../maker-kit.md#feel-sound-touch-and-2d-animation-round-9):

**Parent and child** (`gs.things.Node`): a turret on a tank, a rider on a horse, a moon round a
planet. Nodes have `x`, `y`, `angle`, `scale` relative to their parent; `root.update()` works out
`wx`, `wy`, `wangle`, `wscale` for all of them. `toWorld`, `toLocal`, `hit` (rotated boxes and circles),
`pick` (the top node under a tap), `attach(newParent)` (keeps it where it is) and `draw(c, fn)`.

## In real games

2 games use it (`node scripts/examples.mjs gs.things` lists them). The shortest:

`src/games/block-fit.js` (Block Fit, Casual · Block puzzle, 82 lines):

```js
const { Feel } = gs.effects;
const { Things, timed = null } = gs.things;
const clearFlash = timed?.(.35);
// …
  function flash(cell) {
    if (clearFlash) clears.spawn(clearFlash, cell);
    else clears.add({ ...cell, life: .35, update(dt, list) { if ((this.life -= dt) <= 0) list.kill(this); } });
// …
  return {
    reset() { grid = Array(N * N).fill(0); score = 0; combo = 0; clears = new Things(); t = 0; drag = null; feel.clear(); deal(); newQuest(); },
// …
    replayFields: ['flashes', 'cells'],
    inspect() { return { flashes: clears.count(), cells: grid.filter(Boolean).length }; },
    update(dt) { feel.update(dt); t += dt; clears.update(dt); },
```

`src/games/merge-drop.js` (Merge Drop, wall, 121 lines):

```js
const { Physics } = gs.physics;
const { Things, timed = null } = gs.things;
const ring = timed?.(.4);
// …
      const pop = { x: mx, y: my, r: SIZES[lv], c: COLS[lv] };
      if (ring) pops.spawn(ring, pop);
      else pops.add({ ...pop, life: .4, update(dt, list) { if ((this.life -= dt) <= 0) list.kill(this); } });
// …
      });
      balls = []; pending = []; cur = pick(); next = pick(); aimX = W / 2; score = 0; cool = 0; over = 0; t = 0; pops = new Things(); dead = 0; feel.c
// …
    replayFields: ['pops', 'balls'],
    inspect() { return { pops: pops.count(), balls: balls.length }; },
// …
      if (pending.length) doMerges();   // every same-tier contact merges this frame, not just one
      pops.update(dt);
```

# gs.drag

Drag and drop: pieces, slots, snapping, reordering lists.

`gs.drag.Drag` (pieces, slots, snap, lists)

<!-- made below: node scripts/kit-guides.mjs remakes everything under this line from src/gamescroll.d.ts, docs/maker-kit.md and src/games; edit those, or the part above -->

## What's in it

From `src/gamescroll.d.ts` (`DragPart`), where every option and field is described.

- `Drag: new (o?: { snap?: number; accept?: (piece: DragThing, slot: DragThing) => boolean; lift?: number; speed?: number; list?: { x: number; y: number; gap?: number; ax…`
  - `pieces: DragThing[]`
  - `slots: DragThing[]`
  - `readonly busy: boolean`
  - `readonly order: DragThing[]`
  - `on(ev: 'pick' | 'over' | 'drop' | 'reject' | 'home' | 'reorder', fn: (...a: Loose[]) => void): Drag`
  - `piece<T extends DragThing>(p: T): T`
  - `slot<T extends DragThing>(s: T): T`
  - `remove(p: DragThing): void`
  - `at(x: number, y: number): DragThing | null`
  - `down(x: number, y: number, id?: number): DragThing | null`
  - `move(x: number, y: number, id?: number): void`
  - `up(x: number, y: number, id?: number): void`
  - `place(p: DragThing, s: DragThing | null): Drag`
  - `update(dt: number): Drag`

## From the maker kit

From [Game kits](../maker-kit.md#game-kits):

**Drag and drop** (`gs.drag.Drag({ snap, accept })`): add pieces and slots, pass down/move/up through,
and pieces lift, snap into slots you `accept`, or slide home. With `list: { x, y, axis }` the pieces
form a row you reorder by dragging.

## In real games

1 game uses it (`node scripts/examples.mjs gs.drag` lists them). The shortest:

`src/games/hand-sort.js` (Hand Sort, Casual · Cards, 110 lines):

```js
const { sfx, notes } = gs.sound;
const { Drag } = gs.drag;
// …
  let drag, rule, hand, drags, round, score, time, tmax, t, banner;
  const ordered = () => { const o = drag.order; return o.every((p, i) => i === 0 || rule.cmp(o[i - 1], p) <= 0); };
// …
    const ch = (H - 210) / n - 6, cw = Math.min(W - 80, 230);
    drag = new Drag({ list: { x: W / 2, y: 150, gap: 6, axis: 'y' } });
// …
    hand = shuffle(hand);
    for (const c of hand) drag.piece({ ...c, x: W / 2, y: 150, w: cw, h: ch });
    for (let tries = 0; ordered() && tries < 20; tries++) { const ps = drag.order, a = Math.random() * ps.length | 0; let b = Math.random() * ps.lengt
// …
    drags = 0; tmax = time = K.baseSecs + n * K.secsPerCard;
    drag.on('drop', () => { drags++; sfx(400 + drags * 20, .04, 'triangle', .03); haptic('tick'); check(); }).on('pick', () => { sfx(700, .02, 'square
// …
        drag.list.x += dx; for (const p of drag.pieces) { p.x += dx; p.home.x += dx; p.h = ch; }
        drag.layout();
// …
      feel.update(dt); if (feel.frozen) return;
      t += dt; drag.update(dt);
```

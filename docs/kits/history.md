# gs.history

Undo and redo for moves.

`gs.history.History` (undo/redo: `push`, `undo`, `redo`, `merge`, `group`)

<!-- made below: node scripts/kit-guides.mjs remakes everything under this line from src/gamescroll.d.ts, docs/maker-kit.md and src/games; edit those, or the part above -->

## What's in it

From `src/gamescroll.d.ts` (`HistoryPart`), where every option and field is described.

- `History: new <S = Loose>(start: S, o?: { max?: number }) => History<S>`

## From the maker kit

From [Game kits](../maker-kit.md#game-kits):

**Undo and redo** (`gs.history.History(start, { max })`): `push(state, label)` after each change keeps a
copy; `undo()` and `redo()` hand back a fresh copy of that step (null when there's none). `canUndo`,
`canRedo`, `undoLabel` for the buttons, `undos` to count them (fewer undos, more stars). Pushes with the
same `merge` key in a row are one step (a dragged slider); `group(state, label, fn)` makes several one.
A change after an undo drops the steps ahead. `pack()` / `unpack()` for `api.save`.

```js
reset() { board = newBoard(); hist = new History(board); }
tap(x, y) { flip(board, x, y); hist.push(board, 'flip'); }
undo() { board = hist.undo() ?? board; }
```

## In real games

2 games use it (`node scripts/examples.mjs gs.history` lists them). The shortest:

`src/games/crate-pusher.js` (Crate Pusher, Pocket · Puzzle, 92 lines):

```js
const { Ready } = gs.rounds;
const { History } = gs.history;
// …
      const off = crates.filter(c => !targets.some(g => g.x === c.x && g.y === c.y)).length;
      if (off >= Math.min(2, crates.length) || attempt >= 49) { p = pl; start = { p: { ...pl }, crates: crates.map(c => ({ ...c })) }; moves = 0; done
// …
    p = { x: nx, y: ny }; moves++;
    hist.push(snap(), pushed ? 'push' : 'walk', pushed ? {} : { merge: 'walk' });   // walks merge, so one undo takes back a whole push
// …
    if (done || !hist?.canUndo) return; let s = null;
    while (hist.canUndo) { const lbl = hist.steps[hist.at].label; s = hist.undo(); if (lbl === 'push') break; }
// …
        if (x > W - 32 && x <= W - 16 && y < 18) { undoPush(); return; }
        if (x > W - 16 && y < 18) { p = { ...start.p }; crates = start.crates.map(c => ({ ...c })); moves = 0; hist.clear(snap()); sfx(300, .1, 'squar
```

`src/games/slide-ten.js` (Slide Ten, Pocket · Merge, 162 lines):

```js
  function undo() {
    const state = history.undo();
// …
    b = new Board(N, N, { speed: 16 });
    state.cells.forEach((p, i) => { if (p) b.put(i % N, Math.floor(i / N), p); });
// …
    if (moves % Math.max(2, K.extra - Math.floor(moves / K.rampAt)) === 0) drop();   // the board fills faster as you go
    history.push(snapshot(), 'slide');
// …
  return {
    reset() { b = new Board(N, N, { speed: 16 }); score = 0; t = 0; dead = 0; moves = 0; streak = 0; g.release(); feel.clear(); for (let i = 0; i < 5;
```

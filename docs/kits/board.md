# gs.board

Grid puzzles: match, fall and refill, 2048 slides, flood fill, hints.

`gs.board.Board` (match, fall, refill, `slide` 2048-style, `flood`, `hint`)

<!-- made below: node scripts/kit-guides.mjs remakes everything under this line from src/gamescroll.d.ts, docs/maker-kit.md and src/games; edit those, or the part above -->

## What's in it

From `src/gamescroll.d.ts` (`BoardPart`), where every option and field is described.

- `Board: new (cols: number, rows: number, o?: { fill?: ((c: number, r: number) => BoardPiece | null) | null; same?: (a: BoardPiece, b: BoardPiece) => boolean; speed?: nu…`
  - `kind?: Loose`
  - `col?: number`
  - `row?: number`
  - `x?: number`
  - `y?: number`

## From the maker kit

From [Game kits](../maker-kit.md#game-kits):

**Boards** (`gs.board.Board(cols, rows, { fill })`): match-3, merge, 2048 and block puzzles. `matches()`
finds lines (L and T shapes come back as one group), `clear()`, `fall()` and `refill()` drop and top
up, `settle()` starts a board with no matches, `hint()` finds a swap that makes one, `shuffle()`.
`slide('left', { merge })` does 2048 moves and `flood(col, row)` finds a connected group. Each piece
gets a drawn `x`, `y` that glides to its cell (`board.update(dt)`, `board.busy`).

## In real games

1 game uses it (`node scripts/examples.mjs gs.board` lists them). The shortest:

`src/games/slide-ten.js` (Slide Ten, Pocket · Merge, 162 lines):

```js
const { sfx, notes } = gs.sound;
const { Board } = gs.board;
// …
    const cells = Array.from({ length: N * N }, (_, i) => {
      const p = b.get(i % N, Math.floor(i / N));
// …
    if (!state) return;
    b = new Board(N, N, { speed: 16 });
    state.cells.forEach((p, i) => { if (p) b.put(i % N, Math.floor(i / N), p); });
// …
  function drop() {
    const free = []; for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) if (!b.get(c, r)) free.push([c, r]);
// …
    const v = k < .35 ? 1 : k < .6 ? 2 : k < .8 ? 3 : k < .93 ? 4 : 5;   // (weights tried against a bot that swipes round and round)
    b.put(c, r, { v, pop: .25 });
// …
    for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) {
      const p = b.get(c, r); if (!p) return false;
      const rt = b.get(c + 1, r), dn = b.get(c, r + 1);
```

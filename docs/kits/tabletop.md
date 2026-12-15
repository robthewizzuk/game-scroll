# gs.tabletop

Board games: a table in a 3D room or on your floor in AR, pieces, dice, turns, opponents.

For a claimed drag such as the striker in Carrom, handle [`cancel(id)`](../action-maps.md).
Discard the in-progress move and call `T.cancel(id)` to drop a touch without tapping a piece or an AR chip.

To label board controls, share [a HUD](../accessible-hud.md) with `new Table(api, { hud })`.
Call `hud.set` in draw order before `T.hud`. The table appends controls for its built-in chips
and scales its player strip and status text. Mancala shows how to project a pit and label its contents.

`gs.tabletop` (Board games; guide `docs/board-games.md`): `Table(api, { span, room, table, pitch, frame })` is the table in a 3D room and, on the AR chip, on the player's floor: `board` (add pieces here, in board units), `update`/`draw`/`hud`, `down`/`move`/`up` (a tap, or `{ chip }`), `claim(id)`, `pick`, `over`, `nearest`, `toScreen`; turns as promises (`run`, `hop`, `slide`, `drop`, `pop`, `tween`, `wait`, `until`, `busy`), `think(search, state)` (a `gs.solve.Search` opponent, a little each frame), `dice(n, { tray })` (real dice: `roll({ keep })`, `park`), `crumble`, `puff`, `shake`, `lookAt`, `strip`, `status`, `say`, `frame`, `tall`, `hidden`. Pieces made in code: `slab({ w, d, paint })`, `decal`, `pawn`, `disc`, `stone`, `die`, `chessman`, `eyes`, `ring`, `dot`, `wood`, `fuse(group)`; `sounds`; `ROOMS`; `Chess` (rules + worker opponent: `moves`, `move`, `think({ level })`, `fen`).

`T.think(search, state, o)` thinks a slice of each frame, by default a share of the frame the phone can
spare (2.5 ms on a low phone at 60 Hz, 3.3 mid, 4 top; half that at 120 Hz): `o.slice` sets your own in
milliseconds. `T.puff()` and `T.particles()` make their particles with the table (or when you call
`particles()`), so their shader is built under the loading screen, not at the first burst.

<!-- made below: node scripts/kit-guides.mjs remakes everything under this line from src/gamescroll.d.ts, docs/maker-kit.md and src/games; edit those, or the part above -->

## What's in it

From `src/gamescroll.d.ts` (`TabletopPart`), where every option and field is described.

- `Table: new (api: GameApi, o?: TableOptions) => TableT` One board, played in a 3D room or in AR: the table, camera, picking, moves, dice.
  - `board: Loose` Add the board and pieces here, in board units: the board's top is y = 0, the player sits at +z.
  - `anchor: Loose`
  - `room: Loose`
  - `lamp: Loose`
  - `span: number`
  - `real: number`
  - `base: number`
  - `t: number` Seconds of game time on the table's clock.
  - `mode: '3d' | 'ar'`
  - `W: number`
  - `H: number`
  - `readonly v: Loose` The view on screen now: a gs.hd HDView (3D) or a gs.ar ARView (AR).
  - `v3: Loose` The 3D room's view (always there) and AR's (null until AR is first tapped).
  - `va: Loose | null`
  - `readonly hidden: boolean` True while AR's own screens are up: hide your HUD.
  - `readonly busy: boolean` True while a run() turn is still playing out.
  - `readonly tall: boolean` True on a tall screen (a phone held upright), false on a wide one (an unfolded phone).
  - `onTier(fn: (tier: Loose) => void): TableT`
  - `reset(): TableT` From the game's reset(): drops moves still playing and puts the camera home.
  - `stop(): TableT` Stops the camera (before api.over() in AR).
  - `update(dt: number): boolean` First in update(dt). False while the game should wait (AR is finding the floor).
  - `tween(dur: number, fn: ((k: number, raw: number) => void) | null, o?: { ease?: TableEase; delay?: number }): Promise<void>`
  - `wait(s: number): Promise<void>`
  - `until<V>(p: Promise<V> | V): Promise<V>` A promise from elsewhere, dropped if the round is reset meanwhile.
  - `run(fn: () => unknown): void` Plays a turn written as an async function; busy is true while it runs.
  - `think<S = Loose, M = Loose>(search: Loose, state: S, o?: { time?: number; depth?: number; skill?: Skill; mode?: 'minimax' | 'mcts'; rng?: number | string | (() => numb…` A gs.solve.Search opponent's move, thought about a little each frame.
  - `hop(obj: Loose, to: BoardPoint, o?: { h?: number; time?: number; sound?: boolean; spin?: number; ease?: TableEase }): Promise<void>`
  - `slide(obj: Loose, to: BoardPoint, o?: { time?: number; ease?: TableEase; sound?: boolean }): Promise<void>`
  - `drop(obj: Loose, o?: { from?: number; time?: number; sound?: boolean }): Promise<void>`
  - `pop(obj: Loose, o?: { by?: number; time?: number }): Promise<void>`
  - `shake(amount?: number): TableT`
  - `crumble(mesh: Loose, o?: { pieces?: number; push?: number; from?: { x: number; z: number } | null; life?: number }): Promise<void>` Breaks a piece into rubble that tumbles and fades.
  - `puff(p: BoardPoint, o?: { col?: string; n?: number; speed?: number; size?: number; life?: number; up?: number; grav?: number; glow?: boolean }): TableT` A burst of dust (or, with glow, sparks) at a board point.
  - `lookAt(p: BoardPoint, o?: { zoom?: number | null; yaw?: number | null; pitch?: number | null }): TableT`
  - `lookHome(h?: { yaw?: number; pitch?: number; zoom?: number; look?: [number, number, number] } | null): TableT`
  - `frame(w: number, d: number): TableT` The area the camera keeps on screen, in board units.
  - `setMode(mode: '3d' | 'ar'): TableT`
  - `onMode(fn: (mode: '3d' | 'ar') => void): TableT`
  - `draw(c: CanvasRenderingContext2D, W: number, H: number): void`
  - `hud(c: CanvasRenderingContext2D, W: number, H: number, extra?: TableChip[]): void` The kit's chips (AR / 3D, View, Move) and messages, last in draw(); extra: your own chips.
  - `say(text: string, secs?: number): TableT`
  - `strip(c: CanvasRenderingContext2D, W: number, list: { name: string; col?: string; score?: number | string | null; note?: string }[], turn?: number, o?: { y?: number | …` The players along the top; returns the y just below.
  - `status(c: CanvasRenderingContext2D, W: number, y: number, text: string, col?: string): number`
  - `down(x: number, y: number, id?: number): boolean` Pass the game's touches through these.
  - `claim(id?: number): TableT` The game is dragging something itself with this touch: the kit won't turn the view with it.
  - …10 more in `TableT`
- `thinkSlice(cls?: 'top' | 'mid' | 'low', hz?: number): number` The milliseconds a frame Table.think() thinks for when no slice is given: a share of the frame by phone class (top .24, mid .2, low .15), 0.8 to 4.
- `ROOMS: Record<RoomName, RoomLook>`
- `sounds: Record<'clack' | 'tick' | 'clink' | 'rattle' | 'slide' | 'thud' | 'flip' | 'chime' | 'gong', (v?: number) => void>` Table sounds, each with a volume 0..1.
- `slab(o?: { w?: number; d?: number; thick?: number; rim?: number; wood?: string; px?: number; paint?: ((g: Loose, size: number) => void) | null; rough?: number; strengt…` A board: a slab with a top painted in code and a wooden rim, its top at y = 0.
- `decal(w: number, d: number, draw: (c: CanvasRenderingContext2D, w: number, h: number) => void, o?: { px?: number; lift?: number; rough?: number; glow?: number }): Loose` A flat picture lying on the board; mesh.userData.redraw(fn) paints it again.
- `wood(colour?: string, o?: { repeat?: [number, number]; clear?: number }): Loose` Polished wood with a straight grain, made in code (a material).
- `die(size?: number, o?: { body?: string; pips?: string; rough?: number }): Loose`
- `pawn(col?: PieceLook, o?: { r?: number; h?: number; [pbr: string]: Loose }): Loose`
- `disc(col?: PieceLook, o?: { r?: number; h?: number; [pbr: string]: Loose }): Loose`
- `stone(col?: PieceLook, o?: { r?: number; [pbr: string]: Loose }): Loose`
- `ring(col?: string, o?: { r?: number; w?: number; glow?: number }): Loose`
- `dot(col?: string, o?: { r?: number; glow?: number }): Loose`
- `eyes(col?: PieceLook, o?: { y?: number; z?: number; gap?: number; r?: number; glow?: number }): Loose` A pair of glowing eyes to add to a piece.
- `chessman(kind: 'p' | 'r' | 'n' | 'b' | 'q' | 'k', col?: PieceLook, o?: Record<string, Loose>): Loose`
- `fuse(group: Loose): Loose` Joins the meshes in a group that share a material into one mesh each.
- `COLOURS: { readonly players: readonly string[]; readonly light: string; readonly dark: string }`
- `shade(col: string, k: number): string`
- `EASE: Record<'linear' | 'in' | 'out' | 'inOut' | 'back' | 'bounce', (k: number) => number>`
- `Chess: (new (fen?: string | null) => ChessT) & { LEVELS: readonly { name: string; depth: number; time: number }[] }` Chess rules (chess.js) and a computer opponent; make it in make() or reset().
- `loadChess(): Promise<Loose>`

## From the maker kit

From [Board games](../maker-kit.md#board-games):

`gs.tabletop` is the kit for Board games (`era: 'board'`): a board on a table in a 3D room that the
AR chip also sets down on the player's floor, with the camera, picking, turns written as `async`
functions, real dice, pieces made in code and chess. The guide, with the options and a starter, is
[board-games.md](board-games.md); `npm run new my-game --style board` makes a working one.

## In real games

11 games use it (`node scripts/examples.mjs gs.tabletop` lists them). The shortest:

`src/games/tavern-dice.js` (Tavern Dice, Board · Dice, 164 lines):

```js
const { haptic, onShake } = gs.device;
const { Table, slab, ring, dot, sounds } = gs.tabletop;
// …
  function setup() {
    T = new Table(api, { span: 8.6, room: 'tavern', pitch: 62, frame: [7.4, 8.2] });
    dice = T.dice(6, { size: .7, tray: { x: 0, z: -.8, w: 6.2, d: 5.5 }, body: '#e9dfc6', pips: '#3a1c12' });
    T.board.add(slab({ w: 6.6, d: 7.6, rim: .32, wood: '#6a3f22', paint(g, S) {      // a worn leather mat, with a strip for the dice you keep
// …
    } }));
    rings = SIX.map(() => { const r = ring('#ffe08a', { r: .56, w: .05, glow: 1.5 }); r.visible = false; T.board.add(r); return r; });
    dots = SIX.map(() => { const d = dot('#ffcf70', { r: .1, glow: 1 }); d.visible = false; T.board.add(d); return d; });
// …
      state = 'busy'; show();
      vals = await dice.roll({ keep: held });
// …
      if (!can.length) {                                          // nothing scores: the turn's points are gone
        note = 'Bust!'; pot = 0; sounds.thud(1.2); haptic('error'); T.shake(.4); await T.wait(1.3); break;
```

`src/games/tile-isles.js` (Tile Isles, Board · Tiles, 172 lines):

```js
const { rng } = gs.math;
const { Table, slab, dot, fuse, sounds } = gs.tabletop;
// …
  function setup() {
    T = new Table(api, { span: 9, room: 'sunroom', pitch: 61, frame: [8.9, 8.1] });
// …
    cells = map.list; home = map.at(0, 0); cells.forEach((c, i) => { c.data.i = i; c.data.near = map.neighbours(c); });
    T.board.add(slab({ w: 8.3, d: 7.5, rim: .25, wood: '#b08a5a', rough: .3, paint(g, Z) {         // the sea chart: water, and a faint space for ever
// …
      if (t === LAKE) { const rim = new Mesh(new CylinderGeometry(R, R, .1, 6), sand); rim.position.y = .05; rim.scale.set(1.001, 1, 1.001); g.add(rim
      const f = fuse(g); f.userData.h = .3; return f;
// …
    });
    marks = cells.map(c => { const d = dot('#ffffff', { r: .13, glow: .7 }); d.position.set(c.x, .02, c.y); d.visible = false; T.board.add(d); return
// …
  const worth = (c, t) => 1 + c.data.near.reduce((n, o) => n + (o.data.t != null ? PAIR[t][o.data.t] : 0), 0);
  function stand(c, t) { const m = protos[t].clone(); m.position.set(c.x, 0, c.y); m.rotation.y = Math.floor(Math.random() * 6) * Math.PI / 3; T.board
// …
    const m = stand(c, t); placed.push(c.data.i, t);
    await T.drop(m, { from: 2.4, time: K.drop });
    T.puff({ x: c.x, y: .1, z: c.y }, { n: 8, speed: 1.3, size: .3, col: '#eaf6ff' });
```

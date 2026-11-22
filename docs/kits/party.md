# gs.party

Pass-and-play turns, and split screens.

`gs.party` (`Turns` with hand-over, `Split` screens)

<!-- made below: node scripts/kit-guides.mjs remakes everything under this line from src/gamescroll.d.ts, docs/maker-kit.md and src/games; edit those, or the part above -->

## What's in it

From `src/gamescroll.d.ts` (`PartyPart`), where every option and field is described.

- `Turns: new (o?: { players?: number; names?: string[] | null; colors?: string[]; handover?: boolean; first?: number }) => Turns`
  - `players: PartyPlayer[]`
  - `i: number`
  - `round: number`
  - `handover: boolean`
  - `waiting: boolean`
  - `readonly player: PartyPlayer`
  - `readonly leader: PartyPlayer`
  - `readonly left: PartyPlayer[]`
  - `readonly winners: PartyPlayer[]`
  - `add(points: number, p?: PartyPlayer): Turns`
  - `out(p?: PartyPlayer): Turns`
  - `next(): Turns`
  - `ready(): Turns`
  - `over(rounds?: number): boolean`
  - `cover(c: Ctx, w: number, h: number, o?: { text?: string; sub?: string }): void`
  - `save(): Loose`
  - `load(d: Loose): Turns`
- `Split: new (w: number, h: number, o?: { players?: number; facing?: boolean; across?: boolean }) => Split`
  - `w: number`
  - `h: number`
  - `n: number`
  - `areas: { x: number; y: number; w: number; h: number; turn: number }[]`
  - `resize(w: number, h: number): Split`
  - `who(x: number, y: number): number`
  - `local(p: number, x: number, y: number): { x: number; y: number; w: number; h: number }`
  - `begin(c: Ctx, p: number): { x: number; y: number; w: number; h: number; turn: number }`
  - `end(c: Ctx): void`

## From the maker kit

From [Game kits](../maker-kit.md#game-kits):

**Pass-and-play** (`gs.party`): `Turns({ players, names })` keeps whose go it is, scores and rounds,
with a hand-over pause (`turns.waiting`, `turns.ready()`, `turns.cover(c, W, H)`). `Split(W, H, { players,
facing })` splits the screen between players at once, turning the far half round for a player
sitting opposite (great on an unfolded phone laid flat).

## In real games

No game uses `gs.party` yet: the examples above are what there is.

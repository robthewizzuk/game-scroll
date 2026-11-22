# gs.idle

Idle game maths: rising prices, big numbers, money earned while away.

`gs.idle` (`cost`, `afford`, `short`, `Earner`; `api.away()` for time away)

<!-- made below: node scripts/kit-guides.mjs remakes everything under this line from src/gamescroll.d.ts, docs/maker-kit.md and src/games; edit those, or the part above -->

## What's in it

From `src/gamescroll.d.ts` (`IdlePart`), where every option and field is described.

- `cost(base: number, growth: number, owned?: number, n?: number): number`
- `afford(base: number, growth: number, owned: number, money: number, max?: number): number`
- `short(n: number, digits?: number): string`
- `curve(level: number, levels: number, from: number, to: number, power?: number): number`
- `Earner: new (defs?: Record<string, Loose>, money?: number) => Earner`
  - `defs: Record<string, { base: number; growth?: number; rate?: number; [k: string]: Loose }>`
  - `owned: Record<string, number>`
  - `money: number`
  - `mult: number`
  - `readonly perSecond: number`
  - `add(id: string, def: { base: number; growth?: number; rate?: number; [k: string]: Loose }): Earner`
  - `price(id: string, n?: number): number`
  - `canBuy(id: string, n?: number): boolean`
  - `buy(id: string, n?: number): boolean`
  - `update(dt: number): Earner`
  - `catchUp(seconds: number, share?: number): number`
  - `save(): Loose`
  - `load(d: Loose): Earner`

## From the maker kit

From [Game kits](../maker-kit.md#game-kits):

**Idle maths** (`gs.idle`): `cost` (prices that climb), `afford`, `short(1234567)` gives '1.23M', and
`Earner` for producers that earn per second. `api.away()` is the seconds since this game last ran
on this phone (at most a week), for money earned while away.

## In real games

No game uses `gs.idle` yet: the examples above are what there is.

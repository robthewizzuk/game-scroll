# gs.adventure

Point-and-click adventures: rooms, hotspots, use X on Y, exits, flags, a map.

`gs.adventure.Adventure` (point-and-click rooms, hotspots, use X on Y, exits, flags, auto-map)

<!-- made below: node scripts/kit-guides.mjs remakes everything under this line from src/gamescroll.d.ts, docs/maker-kit.md and src/games; edit those, or the part above -->

## What's in it

From `src/gamescroll.d.ts` (`AdventurePart`), where every option and field is described.

- `Adventure: new (o?: { start?: string | null; bag?: Loose }) => Adventure`
  - `rooms: Map<string, AdvRoom>`
  - `here: string`
  - `seen: Set<string>`
  - `flags: Record<string, Loose>`
  - `bag: Loose`
  - `lines: { nothing: string; cant: string }`
  - `on(ev: 'say' | 'enter' | 'take' | 'exit' | 'use' | 'look' | 'talk' | 'locked' | 'cant' | 'nothing' | 'flag' | 'combine', fn: (...a: Loose[]) => void): Adventure`
  - `room(id: string, o?: { map?: [number, number]; name?: string; [k: string]: Loose }): AdvRoom`
  - `spot(id: string, room?: string): AdvSpot | null`
  - `spots(room?: string): AdvSpot[]`
  - `at(x: number, y: number, room?: string): AdvSpot | null`
  - `rule(item: string, target: string, fn: (spot: AdvSpot | null, item: string, other?: string) => string | void, o?: { keep?: boolean }): Adventure`
  - `flag(k: string): Loose`
  - `flag(k: string, v: Loose): Adventure`
  - `unlock(room: string, spot: string): Adventure`
  - `isLocked(s: AdvSpot): boolean`
  - `go(room: string): Adventure`
  - `say(text: string, spot?: AdvSpot): string`
  - `tap(x: number, y: number, item?: string | null): AdvResult`
  - `act(s: AdvSpot, item?: string | null, verb?: 'look' | null): AdvResult`
  - `combine(a: string, b: string): string | null`
  - `walkTo(s: AdvSpot, floorY?: number | null): { x: number; y: number }`
  - `map(): { id: string; name: string; col: number; row: number; here: boolean; links: string[] }[]`
  - `drawMap(c: CanvasRenderingContext2D, x: number, y: number, o?: { w?: number; h?: number; gap?: number; room?: string; here?: string; line?: string; text?: string; font…`
  - `save(): Loose`
  - `load(d: Loose): Adventure`

## From the maker kit

From [Game kits](../maker-kit.md#game-kits):

**Point-and-click adventures** (`gs.adventure.Adventure({ start, bag })`): `room(id, { map: [col, row] })`
then `.spot(id, { x, y, w, h } | { x, y, r } | { poly }, look, take, exit, locked, talk, when, walk })`.
`tap(x, y, item)` finds the topmost spot and does it: a use rule when an item is held
(`rule(item, spot, fn)`; fn returns the line to say), else take, exit (unless locked), talk or look; it
returns `{ spot, did, text }` and fires `say`, `enter` and the rest. `act(spot, item, 'look')` after the
hero has walked to `walkTo(spot)`. `combine(a, b)` for items in the bag, `flag(k, v)`, `unlock`,
`map()` / `drawMap(c, x, y)` for the rooms seen, `save` / `load`. Use an `Inventory` as the bag for
slots and limits, and `gs.story` for conversations.

## In real games

No game uses `gs.adventure` yet: the examples above are what there is.

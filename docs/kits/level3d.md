# gs.level3d

3D levels from text maps.

`gs.level3d.Level3D(text)`

<!-- made below: node scripts/kit-guides.mjs remakes everything under this line from src/gamescroll.d.ts, docs/maker-kit.md and src/games; edit those, or the part above -->

## What's in it

From `src/gamescroll.d.ts` (`Level3dPart`), where every option and field is described.

- `Level3D: new (text: string, o?: { size?: number; wall?: number; step?: number; floor?: number; water?: number; look?: Record<string, Loose> | ((ch: string) => Loose); …`
  - `grid: string[]`
  - `rows: number`
  - `cols: number`
  - `size: number`
  - `group: Loose`
  - `marks: Record<string, Level3DCell[]>`
  - `blocks: Loose[]`
  - `ch(col: number, row: number): string`
  - `cell(col: number, row: number): Level3DCell`
  - `at(x: number, z: number): { col: number; row: number; ch: string }`
  - `height(x: number, z: number): number | null`
  - `walkable(col: number, row: number): boolean`
  - `find(ch: string): Level3DCell[]`
  - `solid(world: Loose, o?: Loose): Loose[]`
  - `readonly blocked: (col: number, row: number) => boolean`
  - `dispose(): void`

## From the maker kit

From [Game kits](../maker-kit.md#game-kits):

**3D levels from text** (`gs.level3d.Level3D(text, { size, wall, look })`): the same text maps in 3D.
`#` walls, `.` floor, `1`-`9` raised floors, `~` water, `=` low walls, spaces as holes, letters as
marks (`find('P')`). Rows of the same block merge, so a big map is a few meshes. `level.solid(world)`
makes it solid in `gs.physics3d`; `height(x, z)` gives the floor height for a `Kart`.

## In real games

No game uses `gs.level3d` yet: the examples above are what there is.

# gs.voxels

Voxel worlds: generate, edit, mesh, ray, move through.

`gs.voxels` (3D; lazy): `Voxels({ size })`: `generate({ seed, kind })`, `set`/`get`/`fill`/`sphere`, `update()` meshes changed chunks, `ray`, `move(box, ...)`, `pack`.

<!-- made below: node scripts/kit-guides.mjs remakes everything under this line from src/gamescroll.d.ts, docs/maker-kit.md and src/games; edit those, or the part above -->

## What's in it

From `src/gamescroll.d.ts` (`VoxelsPart`), where every option and field is described.

- `Voxels: new (o?: { size?: [number, number, number]; chunk?: number; scale?: number; shadows?: boolean; worker?: boolean; rough?: number }) => VoxelWorld`
  - `readonly w: number`
  - `readonly h: number`
  - `readonly d: number`
  - `readonly scale: number`
  - `group: Loose`
  - `readonly meshing: number`
  - `block(name: string, color: string, o?: { see?: boolean }): number`
  - `id(b: string | number): number`
  - `get(x: number, y: number, z: number): number`
  - `solid(x: number, y: number, z: number): boolean`
  - `set(x: number, y: number, z: number, b: string | number): boolean`
  - `fill(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, b: string | number): this`
  - `sphere(cx: number, cy: number, cz: number, r: number, b?: string | number): { changed: number; gone: Record<number, number> }`
  - `top(x: number, z: number): number`
  - `generate(o?: { seed?: string | number; kind?: 'hills' | 'flat' | 'island' | 'caves'; ground?: number; hills?: number; water?: number; trees?: number; caves?: boolean }…`
  - `tree(x: number, y: number, z: number, height?: number): this`
  - `update(limit?: number): number`
  - `build(): this`
  - `ray(from: { x: number; y: number; z: number }, dir: { x: number; y: number; z: number }, far?: number, o?: { solidOnly?: boolean }): { x: number; y: number; z: number;…`
  - `move(box: { x: number; y: number; z: number; w?: number; h?: number; d?: number }, dx: number, dy: number, dz: number, o?: { step?: number }): { x: boolean; y: boolean…`
  - `pack(): string`
  - `unpack(text: string): this`
  - `dispose(): void`
  - `physics(world: Loose | null): this` The blocks solid in a gs.physics3d World3D (a chunk's ground made again when it changes; water and glass stay open); null takes them out.
- `BLOCKS: Readonly<Record<'air' | 'grass' | 'dirt' | 'stone' | 'sand' | 'water' | 'wood' | 'leaves' | 'snow' | 'brick' | 'glass' | 'lava' | 'gold' | 'coal' | 'plank' | '…`

## From the maker kit

From [Voxel worlds](../maker-kit.md#voxel-worlds):

`gs.voxels.Voxels` (3D, lazy): an editable world of blocks, drawn with three's standard material so it
looks the same on WebGL and WebGPU and takes your scene's lights and shadows.

```js
world = new Voxels({ size: [64, 32, 64] }).generate({ seed: 'my-game', kind: 'hills' });
view.scene.add(world.group);
update(dt) { world.update(); me.vy -= 25 * dt; if (world.move(me, vx * dt, me.vy * dt, vz * dt, { step: 1 }).ground) me.vy = 0; }
```

- Blocks: `get`, `set(x, y, z, BLOCKS.stone)`, `solid`, `fill(box)`, `sphere(x, y, z, r)` (digs or
  blasts; says which blocks went), `top(x, z)`, `tree(x, y, z)`, and your own types with
  `world.block('crystal', '#a0f', { see: true })`.
- Worlds: `generate({ seed, kind: 'hills' | 'island' | 'caves' | 'flat', ground, hills, water, trees })`.
- Drawing: changed chunks are meshed again in `update()` (greedy meshing with soft corner shading, in a
  background worker), or all at once with `build()`.
- Playing: `ray(eye, dir, far)` gives the block you're looking at and the face (`nx`, `ny`, `nz`: add
  them to place a block on it); `move(box, dx, dy, dz, { step })` walks a box through the blocks
  (`ground`, `inWater`, and which axes were stopped).
- `pack()` / `unpack()`: the world as a short string (runs of the same block).

From [Cliffs, caves and overhangs](../maker-kit.md#cliffs-caves-and-overhangs):

- Not there: the rock cannot be dug or broken while playing (it is made once: `gs.voxels` is for ground
  that changes, `gs.destruction` for things that come apart); it has no uvs, so a texture of your own
  has to be mapped by position, as `looks.rock` does (which in a Next Gen view also makes its joints and grit
  real shape up close by itself: `HD.rockRelief`); it is drawn as finely far away as close to; and
  nobody climbs it by themselves (`gs.climb` is yours to place).

## In real games

No game uses `gs.voxels` yet: the examples above are what there is.

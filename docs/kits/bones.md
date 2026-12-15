# gs.bones

2D bone characters: poses, blends, clips, IK, wobble.

A clip can take a [`gs.anim.Cues`](../animation-cues.md) track. Its markers use the clip's time,
speed and loop. A change of clip cancels any open range.

`gs.bones.Rig`: 2D bone characters (`bone`, `pose`, `blend`, `clip`/`play`, `reach` IK, `look`, `wobble`, `kick`, `draw`).

<!-- made below: node scripts/kit-guides.mjs remakes everything under this line from src/gamescroll.d.ts, docs/maker-kit.md and src/games; edit those, or the part above -->

## What's in it

From `src/gamescroll.d.ts` (`BonesPart`), where every option and field is described.

- `Rig: typeof Rig`
  - `constructor(o?: { x?: number; y?: number; scale?: number; flip?: boolean })`
  - `x: number`
  - `y: number`
  - `scale: number`
  - `flip: boolean`
  - `playing: string | null`
  - `bone(name: string, o?: { parent?: string; at?: number; len?: number; angle?: number; z?: number; wobble?: { stiff?: number; damp?: number }; min?: number; max?: number…`
  - `get(name: string): Bone | undefined`
  - `pose(angles: Record<string, number>, o?: { rest?: boolean }): this`
  - `snapshot(): Record<string, number>`
  - `blend(a: Record<string, number>, b: Record<string, number>, t: number): this`
  - `readonly cues?: Cues | null`
  - `clip(name: string, c: { len: number; loop?: boolean; keys: Record<string, [number, number][]>; ease?: (t: number) => number; events?: [number, string][]; cues?: Cues }…`
  - `play(name: string, o?: { fade?: number; speed?: number; from?: number }): this`
  - `stop(): this`
  - `on(ev: string, fn: (rig: Rig, clip?: string) => void): this`
  - `update(dt: number): this`
  - `solve(dt?: number): this`
  - `world(name: string): Bone['w'] | null`
  - `kick(name: string, amount?: number): this`
  - `reach(upper: string, lower: string, tx: number, ty: number, o?: { bend?: 1 | -1; weight?: number }): boolean`
  - `look(name: string, tx: number, ty: number, weight?: number): this`
  - `draw(c: Ctx, fn: (c: Ctx, bone: Bone, w: Bone['w']) => void): this`

## From the maker kit

From [Feel, sound, touch and 2D animation (round 9)](../maker-kit.md#feel-sound-touch-and-2d-animation-round-9):

**2D bone characters** (`gs.bones.Rig`): cut-out figures of parts that hang off each other. `bone()`
adds parts (with `wobble` for ears, tails and hair that lag and swing), `pose()` and `blend()` set
angles, `clip()` + `play()` run keyframes with events (`on('step')`), `reach(upper, lower, x, y)` is
two-bone IK (a hand on a ledge, a foot on the ground), `look()` turns a head, `kick()` jolts a wobbly
part, and `draw(c, fn)` calls you for each part already moved and turned into place.

## In real games

No game uses `gs.bones` yet: the examples above are what there is.

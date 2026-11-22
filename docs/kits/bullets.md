# gs.bullets

Bullet patterns: thousands of bullets in arrays, grazes, emitters.

`gs.bullets` (`Bullets` thousands in arrays, hit + graze, `Emitter` ring/spread/spiral/burst)

<!-- made below: node scripts/kit-guides.mjs remakes everything under this line from src/gamescroll.d.ts, docs/maker-kit.md and src/games; edit those, or the part above -->

## What's in it

From `src/gamescroll.d.ts` (`BulletsPart`), where every option and field is described.

- `Bullets: new (o?: { max?: number; w?: number; h?: number; margin?: number }) => Bullets`
  - `max: number`
  - `w: number`
  - `h: number`
  - `margin: number`
  - `n: number`
  - `readonly count: number`
  - `target: { x: number; y: number } | null`
  - `x: Float32Array`
  - `y: Float32Array`
  - `sp: Float32Array`
  - `an: Float32Array`
  - `kind: Uint8Array`
  - `fire(x: number, y: number, speed: number, angle: number, o?: BulletOpts): number`
  - `kill(i: number): void`
  - `update(dt: number, target?: { x: number; y: number } | null): void`
  - `each(fn: (x: number, y: number, kind: number, angle: number, i: number) => void): void`
  - `hit(x: number, y: number, r?: number, graze?: number, size?: (kind: number) => number): { hit: number; grazed: number; x: number; y: number }`
  - `clear(fn?: ((x: number, y: number, kind: number) => void) | null, x?: number, y?: number, r?: number): number`
- `Emitter: new (bullets: Bullets, o?: { every?: number; rotate?: number; times?: number; delay?: number; o?: BulletOpts }) => Emitter`
  - `every: number`
  - `rotate: number`
  - `times: number`
  - `fired: number`
  - `on: boolean`
  - `readonly done: boolean`
  - `ring(n: number, speed: number, o?: BulletOpts): Emitter`
  - `spread(n: number, arc: number, speed: number, aim?: Aim, o?: BulletOpts): Emitter`
  - `spiral(arms: number, speed: number, step?: number, o?: BulletOpts): Emitter`
  - `burst(n: number, speed: number, aim: Aim, slow?: number, o?: BulletOpts): Emitter`
  - `custom(fn: (b: Bullets, x: number, y: number, angle: number, volley: number) => void): Emitter`
  - `update(dt: number, x: number, y: number): number`
  - `reset(): Emitter`

## From the maker kit

From [Game kits](../maker-kit.md#game-kits):

**Bullet patterns** (`gs.bullets`): `Bullets({ max, w, h })` keeps thousands of bullets in flat arrays:
`fire(x, y, speed, angle, { accel, turn, wave, home, kind, life })`, `update(dt, target)`, `each(fn)` to
draw, `hit(x, y, r, graze)` (`{ hit, grazed }`: near misses count once) and `clear(fn, x, y, r)` for
bombs and turning bullets into points. `Emitter(bullets, { every, rotate, times, delay })` fires a
volley built from `ring(n, speed)`, `spread(n, arc, speed, aim)`, `spiral(arms, speed, step)`,
`burst(n, speed, aim)` and `custom(fn)` each time; `update(dt, x, y)` from where the boss is.

## In real games

No game uses `gs.bullets` yet: the examples above are what there is.

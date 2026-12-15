# gs.toon

Classic Console 3D: a cel-shaded view, parts, figures.

Guide: [Classic Console 3D guide](../console-3d.md).

`gs.toon` (Console 3D: `View` with real toon shadows and a rim of light, `{ retro: 'chunky'|'soft'|'tube' }` looks, `G`, `part`, `grp`, `blob`, `toon`, `dude`, `figure` (a jointed person with a `gs.poses` rig))

<!-- made below: node scripts/kit-guides.mjs remakes everything under this line from src/gamescroll.d.ts, docs/maker-kit.md and src/games; edit those, or the part above -->

## What's in it

From `src/gamescroll.d.ts` (`ToonPart`), where every option and field is described.

- `View: new (o?: ToonViewOptions) => Loose`
- `G: Loose`
- `part: Loose`
- `grp: Loose`
- `blob: Loose`
- `toon: Loose`
- `flat: Loose`
- `dude: Loose`
- `has3D(): boolean`
- `THREE: Loose`
- `figure(o?: { h?: number; body?: string; skin?: string; legs?: string; shoes?: string; hair?: string | null; eyes?: string | null }): Loose & { rig: RigT }` A jointed cel-shaded person h units tall (best 24 or more) with the gs.poses joints: figure().rig.play('walk'), rig.update(dt, { speed }) each frame.

## In real games

19 games use it (`node scripts/examples.mjs gs.toon` lists them). The shortest:

`src/games/blueprint-stack.js` (Blueprint Stack, Bricks · Puzzle, 132 lines):

```js
const { Feel } = gs.effects;
const { View, G, part, grp, flat } = gs.toon;
// …
    const C = cell(); if (!v3 || C === kindC) return; kindC = C;
    for (const w of [1, 2, 3, 4]) for (const col of BRICK_KEYS) v3.def('b' + w + col, () => brick3d(col, w * C, C, C * .9, C / 2));
// …
    if (!v3) {
      v3 = new View({ bg: '#1c3c68', sun: [-.5, .9, .8], sunI: 2.4, amb: 1, sky: '#c0d8ff', ground: '#203050' });
      v3.add(part(G.box, '#2a5288', { sx: 2000, sy: 2000, sz: 2, z: -60, line: false }));
      for (let i = -10; i <= 10; i++) { v3.add(part(G.box, '#30588c', { sx: .6, sy: 2000, sz: 1, x: i * 16, z: -58.5, line: false })); v3.add(part(G.b
      v3.def('ghost', () => part(G.box, flat('#a8d0ff', .18)));
      v3.def('bad', () => part(G.box, flat('#f84040', .35)));
      v3.def('aim', () => part(G.box, flat('#ffffff', .15)));
```

`src/games/boss-brickfall.js` (Boss Brickfall, Bricks · Boss, 132 lines):

```js
const { brick3d, BRICK_KEYS } = gs.bricks;
const { View, G, part, grp, blob, toon, THREE } = gs.toon;
// …
const { Group } = THREE;
const coreA = toon('#f8e040', { glow: 1 }), coreB = toon('#f8a020', { glow: 1 }), coreOff = toon('#404048');
// …
  function robot(col) {
    const g = new Group(), rail = part(G.box, '#383840', { sx: 4, sy: 1, sz: 4, y: .5 }); const rg = new Group(); rg.add(rail); rg.position.y = 0; g.a
    const body = brick3d(col, 48, 14, 20, 8); body.position.y = -14; g.add(body);
    const jaw = brick3d('grey', 36, 8, 16, 6); jaw.position.y = -22; g.add(jaw);
    const core = part(G.ball, '#404048', { s: 5, y: -7, z: 10 }); g.add(core);
    for (const sx of [-1, 1]) g.add(part(G.box, '#ff5050', { sx: 5, sy: 3, sz: 1, x: sx * 14, y: -5.5, z: 10.2, glow: 1, line: false }));
    const legs = [-1, 1].map(sx => { const l = new Group(); l.position.set(sx * 19, -22, 0); l.add(part(G.box, '#585c64', { sx: 6, sy: 8, sz: 6, y: -4
```

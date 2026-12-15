# gs.ar

AR 3D: the camera and gyro view, the floor, anchors and markers.

Guide: [AR 3D guide](../ar-3d.md).

`gs.ar` (`ARView`, `FLOOR`, `arNote`; with native AR, `new ARView({ occlude: true, walls: true, light: 'real' })` lets real things hide virtual ones, maps walls and follows the room's light, `v.anchor(p, q)` holds a real spot and `v.marker(markerArt(seed))` finds a printed picture: all bonuses, never the only way to play)

With native AR the kit holds steady by itself: it ignores the phone's poses while it isn't tracking and draws no 3D before the first good one, anchors the play area to the room so the phone's map corrections move the whole game with the room, and on Android shows the camera picture each frame was drawn for. Games need nothing for this; `v.status()` shows it (`world`, `fix`, `sync`, `fps`). The guide's "Holding steady" says how.

<!-- made below: node scripts/kit-guides.mjs remakes everything under this line from src/gamescroll.d.ts, docs/maker-kit.md and src/games; edit those, or the part above -->

## What's in it

From `src/gamescroll.d.ts` (`ArPart`), where every option and field is described.

- `ARView: new (...a: Loose[]) => Loose`
- `FLOOR: Loose`
- `arNote: Loose`
- `markerArt: (seed?: number, size?: number) => HTMLCanvasElement`
- `THREE: Loose`

## In real games

16 games use it (`node scripts/examples.mjs gs.ar` lists them). The shortest:

`src/games/ghost-torch.js` (Ghost Torch, AR · Spooky, 169 lines):

```js
const { Particles, pbr, THREE } = gs.hd;
const { ARView, arNote } = gs.ar;
// …
    tap: () => { if (ready.go()) { sounds.click(); haptic('light'); } },
    drag: (x, y, dx, dy) => { ready.go(); v?.drag(-dx, -dy); },
// …
  function setup() {
    v = new ARView();
// …
    m.userData = { mat, eyeMat, arms, mouth, free: false };
    v.scene.add(m); return m;
// …
      if (!v) setup();
      v.off(); v.recenter();
// …
      if (ended) return;
      v.live(); if (v.calibrating) return;   // finding or lining up the floor: the round waits
// …
        place(gh);
        const [sx, sy, z] = v.toScreen(gh.m.position.x, gh.m.position.y, gh.m.position.z);
// …
          drop(gh); ghosts.splice(i, 1);
          if (candles <= 0) { ended = true; v.off(); sounds.lose(); return api.over(); }
```

`src/games/bubble-garden.js` (Bubble Garden, AR · Gentle, 180 lines):

```js
const { Particles, pbr, THREE } = gs.hd;
const { ARView, arNote, FLOOR } = gs.ar;
// …
  const inBtn = (x, y) => { const b = BTN(); return x > b.x && x < b.x + b.w && y > b.y && y < b.y + b.h; };
  const g = new Gestures({ drag: (x, y, dx, dy) => { if (holding == null) v?.drag(-dx, -dy); } });
// …
  function setup() {
    v = new ARView({ light: 'real' }); _f = new THREE.Vector3();
// …
    bubbleMat = pbr('#e8f6ff', { rough: .05, clear: 1, transparent: true, opacity: .4, depthWrite: false, iridescence: 1 });
    pool = []; for (let i = 0; i < 40; i++) { const m = new THREE.Mesh(bubbleGeo, bubbleMat); m.visible = false; v.scene.add(m); pool.push(m); }
// …
      grp.add(pot, rim, dirt, stem, leaf, left, head, petals); grp.traverse(o => { o.castShadow = true; });
      v.scene.add(grp); buds.push({ grp, head, petals, pointer: { p: grp.position, col: PETAL[i] }, bloom: 0, a: 0, d: 0 });
// …
    const m = pool.find(p => !p.visible); if (!m) return;
    const f = v.forward(_f), e = v.eyePos;
// …
      if (!v) setup();
      v.off(); v.recenter(); stopMic(); mic = null; asked = denied = false; micGen++;
// …
      if (ended) return;
      v.live(); v.look(dt); if (v.calibrating) return;   // finding or lining up the floor: the round waits
```

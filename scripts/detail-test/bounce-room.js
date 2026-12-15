// Use the very same geometry, light, lens, materials and pixel probes for
// screen-space, cascaded and traced light. Sample in world coordinates.
export function bounceRoom(gs, W, H, Q, onScene = () => {}) {
  const T = gs.THREE;
  function room(kind) {
    const v = new gs.hd.HDView({ bg: '#a8c0d8', fog: 0, env: .05, amb: .03 }), c = document.createElement('canvas'); c.width = W; c.height = H;
    const x = c.getContext('2d', { willReadFrequently: true }); onScene(v.scene);
    v.cam.fov = 60; v.cam.position.set(0, 1.5, 4.5); v.cam.lookAt(0, 1.2, 0); v.cam.updateProjectionMatrix(); v.cam.updateMatrixWorld();
    const late = Q.has('late');
    const sun = late ? gs.hd.sun('#ffc98e', 2.6, 6, [-.72, .82, 1]) : gs.hd.sun('#fff2d8', 5, 6, [.3, 1, .5]);
    v.scene.add(sun, sun.target); v.sun = sun; sun.follow(0, 0, 0);
    const box = (w, h, d, col, px, py, pz, name) => { const m = new T.Mesh(new T.BoxGeometry(w, h, d), gs.hd.pbr(col, { rough: .9 })); m.material.name = name; m.position.set(px, py, pz); m.castShadow = m.receiveShadow = true; v.scene.add(m); return m; };
    box(4, .1, 4, '#e8e4dc', 0, -.05, 0, 'floor'); box(.1, 3, 4, '#c0392b', -2, 1.5, 0, 'red wall'); box(.1, 3, 4, '#2e9e4f', 2, 1.5, 0, 'green wall'); box(4, 3, .1, '#e8e4dc', 0, 1.5, -2, 'back wall');
    box(4, .1, 2.6, '#e8e4dc', 0, 3, -.7, 'roof');   // (a gap at the front lets the sun in)
    box(.8, .8, .8, '#e8e4dc', late ? -.83 : .5, .4, late ? .3 : -.6, 'crate');
    if (kind === 'surfaces') {
      const faces = { floor:'+y', 'red wall':'+x', 'green wall':'-x', 'back wall':'+z', roof:'-y' };
      const light = v.surfaceBounce({ sun, spacing: +(Q.get('pitch') || .56), strength: +(Q.get('gain') || 1.9),
        bounces: +(Q.get('bounces') || 3), ambient: +(Q.get('ambient') || .2) });
      for (const m of v.scene.children) {
        const name = m.material?.name;
        if (name === 'crate') light.block(m);
        if (faces[name]) light.add(m, { face: faces[name] });
      }
    }
    else if (kind === 'traced') v.liveBounce = { kind: 'traced', strength: 1.5, box: new T.Box3(new T.Vector3(-2, 0, -2), new T.Vector3(2, 3, 2)), spacing: +(Q.get('spacing') || .5), rays: +(Q.get('rays') || 64), batch: +(Q.get('batch') || 96) };
    else if (kind === 'follow') v.liveBounce = { kind: 'traced', strength: 1.5, spacing: .5, res: [12, 8, 20] };
    else if (kind) v.liveBounce = { kind, strength: 1.5 };
    return { v, c, x, sun };
  }
  const draw = S => { S.v.t = 0; S.v.render(S.x, W, H); return S.x.getImageData(0, 0, W, H).data; };
  const at = (S, p) => { const q = new T.Vector3(...p).project(S.v.cam); return [Math.round((q.x * .5 + .5) * W), Math.round((.5 - q.y * .5) * H)]; };
  const px = (d, [x, y], r = 3) => { let a = [0, 0, 0], n = 0; for (let j = -r; j <= r; j++) for (let i = -r; i <= r; i++) { const X = x + i, Y = y + j; if (X < 0 || Y < 0 || X >= W || Y >= H) continue; const o = (Y * W + X) * 4; a[0] += d[o]; a[1] += d[o + 1]; a[2] += d[o + 2]; n++; } return a.map(v => Math.round(v / Math.max(1, n))); };
  const lum = p => .2126 * p[0] + .7152 * p[1] + .0722 * p[2];
  // the places looked at: the shaded ceiling (the roof's underside), the white back wall beside each coloured wall, the shaded floor
  const SPOTS = { ceiling: [0, 2.94, -.9], backLeft: [-1.75, 1.6, -1.94], backRight: [1.75, 1.6, -1.94], floorBack: [0, .01, -1.6] };
  return { room, draw, at, px, lum, SPOTS };
}

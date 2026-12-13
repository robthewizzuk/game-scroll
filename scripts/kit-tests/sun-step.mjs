// Kit test part "sun-step": node scripts/kit-test.mjs sun-step   (every part: npm run kit-test)
import assert from 'node:assert/strict';

// A sun that creeps round the sky turns in small steps (hd3d.js sun().aim, HD.sunStep), so the shadow maps it has kept
// stay good between them: a map in tiles carries over only while its light points the same way (shadow-tiles.js begin),
// and a light put somewhere new, by any amount, has its map drawn again (hd3d.js shadowLights).
{
  const { sun, HD } = await import('../../src/kit/hd3d.js');
  const { Sky } = await import('../../src/kit/sky.js');
  const { ShadowTiles } = await import('../../src/kit/shadow-tiles.js');
  const { Vector3, Scene, PerspectiveCamera, DirectionalLight } = await import('three');
  const DEG = Math.PI / 180, deg = (a, b) => a.angleTo(b) / DEG, round = (a, at) => new Vector3(Math.cos(a * DEG), Math.sin(a * DEG), at).normalize();
  assert.equal(HD.sunStep, .1, 'a tenth of a degree unless a game or a test says otherwise');

  // aim(): the first aim is taken as given; after that the light turns only once it is a step away, and then all the way
  {
    const s = sun('#fff', 3, 40), first = round(40.03, .35);
    s.aim(first); assert.ok(deg(s.dir, first) < 1e-6, 'the first aim is exact, however near the direction the sun was made with');
    let turns = 0, most = 0, held = 0; const was = s.dir.clone();
    for (let i = 1; i <= 600; i++) {
      const w = round(40.03 + i * .004, .35); s.aim(w);   // (2.4 degrees in 600 frames: a 25-minute day at 60 frames a second)
      assert.ok(deg(s.want, w) < 1e-6, 'where the sun is wanted is always the last aim');
      const off = deg(s.dir, w); if (off > most) most = off;
      if (s.dir.equals(was)) held++; else { turns++; assert.ok(off < 1e-6, 'a step goes all the way to where the sun is wanted'); assert.ok(deg(s.dir, was) > .1 - 1e-9 && deg(s.dir, was) < .11, `a step is a little over a tenth of a degree: ${deg(s.dir, was)}`); was.copy(s.dir); }
    }
    assert.ok(turns >= 20 && turns <= 24, `2.4 degrees in steps of a tenth: ${turns} turns in 600 frames`);
    assert.ok(most <= .1 + 1e-9, `the light is never more than a step from where the sun is wanted: ${most}`);
    // a bigger change (a cut to night, another time of day) is taken at once
    const cut = round(140, -.2); s.aim(cut); assert.ok(deg(s.dir, cut) < 1e-6, 'a cut is taken at once');
    s.aim(cut.x, cut.y, cut.z); assert.ok(deg(s.dir, cut) < 1e-6, 'x, y, z as well as a vector');
    // one sun's own step, and none
    s.step = 1; s.aim(round(140.9, -.2)); assert.ok(deg(s.dir, cut) < 1e-6, 'sun.step: this sun waits a whole degree');
    s.aim(round(141.1, -.2)); assert.ok(deg(s.dir, round(141.1, -.2)) < 1e-6);
    s.step = 0; s.aim(round(141.11, -.2)); assert.ok(deg(s.dir, round(141.11, -.2)) < 1e-6, 'sun.step = 0: every change');
    s.step = null; const keep = HD.sunStep; HD.sunStep = 0;
    try { s.aim(round(141.12, -.2)); assert.ok(deg(s.dir, round(141.12, -.2)) < 1e-6, 'HD.sunStep = 0: every change, as it used to be'); } finally { HD.sunStep = keep; }
  }

  // a Sky with a speed over a sun that follows the camera: the tiles carry over on every frame but the steps
  const walk = (step, frames = 600) => {
    const keep = HD.sunStep; HD.sunStep = step;
    try {
      const scene = new Scene(), v = { scene, cam: new PerspectiveCamera() }, s = sun('#fff', 3, 40); scene.add(s, s.target); v.sun = s;
      const sky = new Sky(v, { time: 15, speed: .04, sun: s, stars: 0 }), st = new ShadowTiles(), c = s.shadow.camera, N = 2048;   // (.04 hours a second: a ten-minute day, the sun .6 of a degree a second)
      let fresh = 0, moved = 0; const last = new Vector3(NaN);
      for (let f = 0; f < frames; f++) {
        sky.update(1 / 60); s.follow(3, 0, -7);
        if (!s.position.equals(last)) { moved++; last.copy(s.position); }
        scene.updateMatrixWorld(); s.shadow.updateMatrices(s);
        if (!st.begin(c.matrixWorld.elements, c.left, c.right, c.bottom, c.top, c.near, c.far, N, true)) fresh++;
        st.finish(false); st.commit();
      }
      return { fresh, moved, off: deg(s.dir, sky.lightDir), sky };
    } finally { HD.sunStep = keep; }
  };
  const every = walk(0), steps = walk(.1);
  assert.equal(every.fresh, 600, 'as it used to be: a sun that turns every frame starts its tiles again every frame');
  assert.ok(steps.fresh >= 50 && steps.fresh <= 60 && steps.moved === steps.fresh, `in steps: the tiles start again only when the sun steps, ${steps.fresh} times in 600 frames (the light moved ${steps.moved} times)`);
  assert.ok(steps.off <= .1 + 1e-9, `and the light is never more than a step behind the sky's sun: ${steps.off}`);
  assert.ok(deg(steps.sky.sunDir, every.sky.sunDir) < 1e-9, 'the sky itself (its dome, its colours) moves as smoothly as before');

  // a sun the Sky places itself (no follow() or fit()): it stays exactly where it is between steps, and a sky that stands still never moves it
  {
    const scene = new Scene(), v = { scene, cam: new PerspectiveCamera() }, s = sun('#fff', 3, 40); scene.add(s, s.target); s.position.set(20, 30, 10); s.target.position.set(2, 0, -3);
    const sky = new Sky(v, { time: 9, speed: .04, sun: s, stars: 0 }), reach = s.position.distanceTo(s.target.position), last = s.position.clone(); let moved = 0;
    for (let f = 0; f < 600; f++) { sky.update(1 / 60); if (!s.position.equals(last)) { moved++; last.copy(s.position); } }
    assert.ok(moved >= 50 && moved <= 60, `a sun the sky places moves only at its steps: ${moved} times in 600 frames`);
    assert.ok(Math.abs(s.position.distanceTo(s.target.position) - reach) < 1e-6 && deg(s.position.clone().sub(s.target.position), s.dir) < 1e-6, 'and stands as far from its target as it did, along the way it points');
    sky.speed = 0; sky.update(1 / 60); const stood = s.position.clone(); let drift = 0;
    for (let f = 0; f < 2000; f++) { sky.update(1 / 60); if (!s.position.equals(stood)) drift++; }
    assert.equal(drift, 0, 'a sky that stands still leaves its sun where it is, to the last bit');
  }
  // any other light (no aim()) is turned every frame, as before
  {
    const scene = new Scene(), v = { scene, cam: new PerspectiveCamera() }, l = new DirectionalLight(); scene.add(l, l.target); l.position.set(0, 10, 0);
    const sky = new Sky(v, { time: 9, speed: .04, sun: l, stars: 0 }), last = l.position.clone(); let moved = 0;
    for (let f = 0; f < 200; f++) { sky.update(1 / 60); if (!l.position.equals(last)) { moved++; last.copy(l.position); } assert.ok(deg(l.position.clone().sub(l.target.position), sky.lightDir) < 1e-4); }
    assert.equal(moved, 200, 'a plain light follows the sky every frame');
  }
  console.log(`sun in steps: a sun aimed a little further every frame turns a tenth of a degree at a time; under a ten-minute day its shadow tiles start again ${steps.fresh} times in 600 frames (every frame before); a still sky never moves its sun ok`);
}

// Ground illumination is recomputed from the original tint, even across a
// city night or repeated apply calls while the clock is paused.
{
  const { Sky } = await import('../../src/kit/sky.js');
  const { Scene, HemisphereLight, PerspectiveCamera } = await import('three');
  const hemi = new HemisphereLight('#fff', '#303030'), base = hemi.groundColor.clone();
  const sky = new Sky({ scene: new Scene(), cam: new PerspectiveCamera(), hemi },
    { time: 12, stars: 0, groundBounce: { colour: '#deb27a' } });
  sky.apply();
  const noon = hemi.groundColor.clone();
  assert.ok(noon.r > noon.b && noon.r > base.r);
  sky.apply(); assert.ok(hemi.groundColor.equals(noon));
  sky.clouds = 1; sky.apply(); assert.ok(hemi.groundColor.r < noon.r);
  sky.time = 0; sky.apply(); assert.ok(hemi.groundColor.equals(base));
  sky.cityGlow = {}; sky.apply(); assert.ok(!hemi.groundColor.equals(base));
  sky.time = 12; sky.clouds = 0; sky.apply(); assert.ok(hemi.groundColor.equals(noon));
  sky.dispose();
}

// Kit test part "sgsr2": node scripts/kit-test.mjs sgsr2   (every part: npm run kit-test)
import assert from 'node:assert/strict';
import { Scene, Group, Mesh, BoxGeometry, MeshBasicMaterial, MeshStandardMaterial, ShaderMaterial, PointLight, PerspectiveCamera, DepthTexture, AdditiveBlending, Color } from 'three';

// GSSR's see-through mask on WebGL (sgsr2.js SeePass): which things it draws, how the scene is set for that one draw,
// and that everything is put back, even when the draw throws. (What the mask does to the picture: scripts/upscale-compare.cjs,
// the pane-moves, smoke-drifts and rain-falls runs.)
{
  const { SeePass, SEE_BIT } = await import('../../src/kit/sgsr2.js');
  const box = new BoxGeometry(), scene = new Scene(), cam = new PerspectiveCamera(), bg = new Color('#123456'); scene.background = bg;
  const solid = new Mesh(box, new MeshStandardMaterial());
  const glass = new Mesh(box, new MeshStandardMaterial({ transparent: true, opacity: .5 }));
  const glow = new Mesh(box, new MeshBasicMaterial({ blending: AdditiveBlending }));
  const rain = new Mesh(box, new MeshBasicMaterial({ transparent: true, opacity: .55 })); rain.material.userData.reactive = true;
  const steam = new Mesh(box, new ShaderMaterial({ transparent: true, uniforms: { seeWhole: { value: 0 } } })); steam.material.userData.reactive = true;
  const away = new Group(); away.visible = false; const unseen = new Mesh(box, glass.material); away.add(unseen);
  const elsewhere = new Mesh(box, glass.material); elsewhere.layers.set(3);
  const two = new Mesh(box, [new MeshStandardMaterial(), glass.material]);
  const lamp = new PointLight();
  scene.add(solid, glass, glow, rain, steam, away, elsewhere, two, lamp);
  const all = [solid, glass, glow, rain, steam, unseen, elsewhere, two, lamp], masks = all.map(o => o.layers.mask), camMask = cam.layers.mask;
  let seen = null, fail = false, target = 'screen', clearCol = new Color('#abcdef'), clearA = .25;
  const r = {
    autoClear: true,
    getRenderTarget: () => target, setRenderTarget: t => { target = t; },
    getClearAlpha: () => clearA, getClearColor: c => c.copy(clearCol), setClearColor: (c, a) => { clearCol = new Color(c); clearA = a; },
    clear() {},
    render(s, c) {
      seen = { cam: c.layers.mask, bg: s.background, on: all.filter(o => o.layers.mask & SEE_BIT), rain: rain.material.opacity, steam: steam.material.uniforms.seeWhole.value, target, auto: r.autoClear, clearA };
      if (fail) throw new Error('lost');
    },
  };
  const s = { cu: { SeeMask: { value: null }, seeOn: { value: 0 } } }, pass = new SeePass(s); pass.scene = scene; pass.camera = cam;
  const read = { depthTexture: new DepthTexture(8, 8), width: 8, height: 8, samples: 0 };
  const back = what => {
    assert.deepEqual(all.map(o => o.layers.mask), masks, what + ': every thing is back on its own layers');
    assert.equal(cam.layers.mask, camMask, what + ': the camera sees what it saw'); assert.equal(scene.background, bg, what + ': the background is back');
    assert.equal(rain.material.opacity, .55, what + ': the rain is as faint as it was'); assert.equal(steam.material.uniforms.seeWhole.value, 0, what + ': and the steam');
    assert.equal(target, 'screen', what + ': the render target is back'); assert.equal(r.autoClear, true); assert.equal(clearA, .25); assert.equal(clearCol.getHexString(), 'abcdef');
  };
  pass.render(r, null, read);
  assert.ok(seen, 'the see-through things are drawn');
  assert.deepEqual(seen.on, [glass, glow, rain, steam, lamp], 'see-through and glowing things and the lights, not solid things, hidden ones, another layer\'s or a thing with several materials');
  assert.equal(seen.cam, SEE_BIT, 'the camera sees only the mask\'s layer for that draw');
  assert.equal(seen.bg, null, 'with no background (a coloured one clears the depth the mask shares with the scene)');
  assert.equal(seen.rain, 1, 'a thing marked whole covers its pixels entirely in the mask'); assert.equal(seen.steam, 1, 'our own point shader by its seeWhole');
  assert.equal(seen.target.depthTexture, read.depthTexture, 'into a picture that shares the scene\'s depth'); assert.equal(seen.auto, false); assert.equal(seen.clearA, 0);
  assert.equal(s.cu.seeOn.value, 1); assert.equal(s.cu.SeeMask.value, seen.target.texture); assert.equal(pass.drawn, 4, 'four things drawn');
  back('after the draw');
  // the same depth again: the same picture; another size: a new one
  const first = seen.target; pass.render(r, null, read); assert.equal(seen.target, first, 'one picture a depth, kept');
  pass.render(r, null, { ...read, width: 16 }); assert.notEqual(seen.target, first, 'made again at another size');
  // a draw that throws leaves nothing changed
  fail = true; assert.throws(() => pass.render(r, null, read), /lost/); back('after a draw that threw'); fail = false;
  // nothing see-through in view: nothing drawn, the mask off
  for (const o of [glass, glow, rain, steam]) o.visible = false;
  seen = null; s.cu.seeOn.value = 0; pass.render(r, null, read);
  assert.equal(seen, null, 'nothing see-through in view: no draw'); assert.equal(s.cu.seeOn.value, 0); assert.equal(pass.drawn, 0);
  pass.dispose();
  console.log('gs.hd GSSR\'s see-through mask on WebGL: what it draws, and the scene put back ok');
}

// Kit test part "lod-fade": node scripts/kit-test.mjs lod-fade   (every part: npm run kit-test)
import assert from 'node:assert/strict';

// Detail levels that fade into each other (lod-fade.js): when a thing fades, the shares each level is drawn with,
// the shadow from one level at a time, a fade turned round, one waiting for its shaders, and things that switch at once
{
  const T = await import('three'), { FADE, FADING, fadeable, fadeLevels, fadeStep, fadesDone } = await import('../../src/kit/lod-fade.js');
  const scene = new T.Scene(), root = new T.Group(), mesh = () => new T.Mesh(new T.BoxGeometry(), new T.MeshBasicMaterial()), a = mesh(), b = mesh(), out = [];
  b.visible = false; root.add(a, b); scene.add(root); fadeable(root);
  let done = 0;
  assert.equal(fadeLevels(root, [a], [b], () => done++), false, 'a thing no view has drawn changes level at once');
  assert.ok(!a.visible && b.visible && done === 1 && !FADING.size);
  fadeLevels(root, [b], [a]); fadeStep(scene, () => true, false, out);   // (a frame: it has been seen)
  const s0 = FADE.s; FADE.s = 1e6;
  assert.equal(fadeLevels(root, [a], [b], () => done++), true, 'one on screen fades');
  assert.ok(a.visible && b.visible && done === 1, 'both shown while it fades, and done() not called yet');
  fadeStep(scene, () => true, false, out);
  assert.ok(out.length === 6 && out[0] === a && out[1].y === -1 && out[2] === true && out[3] === b && out[4].y === 1 && out[5] === false && out[4].x === out[1].x, 'the old level going out and casting the shadow, the new coming in with the same share');
  FADING.get(root).t = .6; fadeStep(scene, () => true, false, out);
  assert.ok(out[2] === false && out[5] === true, 'from half way the new level casts the shadow');
  assert.equal(fadeLevels(root, [b], [a], () => done++), true, 'a change back turns the fade round');
  assert.ok(Math.abs(FADING.get(root).t - .4) < 1e-6 && FADING.get(root).to[0] === a);
  FADE.s = .01; await new Promise(r => setTimeout(r, 30)); fadeStep(scene, () => true, false, out);
  assert.ok(!FADING.size && a.visible && !b.visible && done === 2 && !a.userData.gsFadeV, 'and it ends there');
  // its shaders not built: the new level waits, hidden, then the change is made at once
  FADE.s = 1e6; const w0 = FADE.wait; FADE.wait = 1e6;
  fadeLevels(root, [a], [b], () => done++); fadeStep(scene, () => false, false, out);
  assert.ok(out.length === 3 && out[0] === b && out[1] === null && FADING.get(root).t === 0, 'waiting for its shaders the new level is hidden and the old drawn whole');
  assert.equal(fadeLevels(root, [b], [a], () => done++), false, 'turned back before it began, it just ends');
  assert.ok(!FADING.size && a.visible && !b.visible && done === 3);
  FADE.wait = 0; fadeLevels(root, [a], [b], () => done++); fadeStep(scene, () => false, false, out); fadeStep(scene, () => false, false, out);
  assert.ok(!FADING.size && !a.visible && b.visible && done === 4, 'waited too long: the change made at once');
  FADE.wait = w0;
  // fades off, or hidden: at once
  FADE.on = false; assert.equal(fadeLevels(root, [b], [a], () => done++), false); FADE.on = true;
  root.visible = false; assert.equal(fadeLevels(root, [a], [b], () => done++), false); root.visible = true;
  fadeLevels(root, [b], [a]); fadeLevels(root, [a], [b]); fadesDone();
  assert.ok(!FADING.size && b.visible && !a.visible, 'fadesDone() ends every fade');
  const { endSceneFades, fadeSceneParts } = await import('../../src/kit/lod-fade.js');
  const other = new T.Scene(), r = new T.Group(), c = mesh(), d = mesh();
  r.add(c, d); other.add(r);
  fadeable(r, () => [c, d]); fadeable(r);
  fadeStep(scene, () => true, false, out);
  fadeLevels(root, [b], [a]);
  fadeStep(other, () => true, false, out);
  fadeLevels(r, [c], [d]);
  assert.equal(FADING.size, 2);
  endSceneFades(scene);
  assert.ok(!FADING.has(root) && a.visible && !b.visible);
  assert.ok(FADING.has(r), 'releasing one scene leaves other cards alone');
  const parts = [];
  fadeSceneParts(other, o => parts.push(o));
  assert.deepEqual(parts, [c, d], 'one entry even for a reused root');
  endSceneFades(other);
  assert.ok(!FADING.size && d.visible && !c.visible);
  assert.equal(fadeLevels(r, [d], [c]), false, 'a detached view is no longer on screen');
  fadeStep(other, () => true, false, out);
  assert.equal(fadeLevels(r, [c], [d]), true, 'a reused board can fade again');
  fadesDone();
  FADE.s = s0;
  console.log('detail levels that fade: shares, shadows, turning round, waiting for shaders, at once when not seen ok');
}

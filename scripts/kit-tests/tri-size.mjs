// Kit test part "tri-size": node scripts/kit-test.mjs tri-size   (every part: npm run kit-test)
// How big a frame's triangles are on the screen (src/kit/tri-size.js, the frame lab's "Small triangles" line).
import assert from 'node:assert/strict';

{
  const T = await import('three'), { triSizes, triSizesText, SMALL_PX } = await import('../../src/kit/tri-size.js');
  const cam = new T.PerspectiveCamera(60, 1, .1, 1000); cam.position.set(0, 0, 0); cam.lookAt(0, 0, -1); cam.updateMatrixWorld();
  const H = 1000, f = (H / 2) / Math.tan(Math.PI / 6);   // pixels a metre at one metre
  const scene = new T.Scene(), mat = new T.MeshBasicMaterial();
  // a 1 m square seen square on at 10 m: 2 triangles, the one square's pixels shared by... both face the camera (a flat card: all of them)
  const card = new T.Mesh(new T.PlaneGeometry(1, 1), new T.MeshBasicMaterial({ side: T.DoubleSide })); card.position.set(0, 0, -10); scene.add(card); scene.updateMatrixWorld();
  let r = triSizes(scene, cam, H); const want = (f / 10) ** 2 / 2;
  assert.equal(r.tris, 2); assert.equal(r.small, 0, 'a big card has no small triangles');
  card.position.z = -10 * Math.sqrt(want / (SMALL_PX / 2)); scene.updateMatrixWorld();   // (twice as far as where they are SMALL_PX: a quarter of it)
  r = triSizes(scene, cam, H); assert.equal(r.small, 2, 'far off, both are small'); assert.ok(Math.abs(r.things[0].px - SMALL_PX / 2) < .2, 'its pixels a triangle: ' + r.things[0].px);
  assert.ok(Math.abs(r.things[0].from - card.position.distanceTo(cam.position) / Math.SQRT2) < .5, 'small from where they are SMALL_PX pixels: ' + r.things[0].from);
  scene.remove(card);
  // a dense ball close by and far off: half its triangles face the camera; behind the camera it isn't counted
  const ball = new T.Mesh(new T.SphereGeometry(1, 64, 32), mat), tris = 64 * 32 * 2 - 64 * 2;
  ball.position.set(0, 0, -3); scene.add(ball); scene.updateMatrixWorld();
  r = triSizes(scene, cam, H); assert.equal(r.tris, tris); assert.equal(r.front, tris / 2); const near = r.small;
  ball.position.z = -200; scene.updateMatrixWorld(); r = triSizes(scene, cam, H);
  assert.ok(r.small === tris / 2 && r.tiny === tris / 2 && near < r.small, `far off all are tiny (${near} small near, ${r.small} far)`);
  ball.position.z = 5; scene.updateMatrixWorld(); r = triSizes(scene, cam, H); assert.equal(r.tris, 0, 'behind the camera: nothing');
  scene.remove(ball);
  // copies: each counted where it stands; a free slot (drawn as nothing) not at all; the far ones are the small ones
  const im = new T.InstancedMesh(new T.BoxGeometry(1, 1, 1), mat, 3), m4 = new T.Matrix4();
  im.setMatrixAt(0, m4.makeTranslation(0, 0, -5)); im.setMatrixAt(1, m4.makeTranslation(0, 0, -900)); im.setMatrixAt(2, m4.makeScale(0, 0, 0)); scene.add(im); scene.updateMatrixWorld();
  r = triSizes(scene, cam, H); assert.equal(r.things[0].copies, 2); assert.equal(r.tris, 24); assert.equal(r.small, 6, 'the far copy\'s three faces');
  assert.ok(/Small triangles/.test(triSizesText(r)) && /×2/.test(triSizesText(r)), triSizesText(r));
  // a shadow-only copy list (a layer the camera hasn't) isn't the picture's
  im.layers.set(24); r = triSizes(scene, cam, H); assert.equal(r.tris, 0);
  console.log('tri-size: pixels a triangle, small and tiny, copies, layers ok');
}

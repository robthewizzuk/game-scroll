// Kit test part "models-springy": node scripts/kit-test.mjs models-springy   (every part: npm run kit-test)
// gs.models.Springy: props popping in, squashing as they land, wobbling and vanishing, on plain three.js groups.
import assert from 'node:assert/strict';
const THREE = await import('three');
const { Springy, flexFor, squashScale, FEEL } = await import('../../src/kit/models/springy.js');
{
  const q = squashScale(.3), f = squashScale(-.3);
  assert.ok(q.y > 1 && q.xz < 1 && f.y < 1 && f.xz > 1, 'taller is thinner, flatter is wider');
  assert.ok(Math.abs(q.y * q.xz * q.xz - 1) < 1e-9, 'about the same volume');
  const pivot = new THREE.Group(), thing = new THREE.Mesh(new THREE.BoxGeometry(1, 2, 1));
  const flex = flexFor(pivot, thing, { x: 1, y: 2, z: 1 });
  assert.ok(flex.position.y === -1 && thing.position.y === 1 && pivot.userData.flex === flex, 'the flex group sits at its base');
  const pop = Springy({ feel: { pop: .5 } });
  assert.equal(pop.FEEL.pop, .5); assert.equal(FEEL.pop, .32, 'feel changes this one only');
  pop.appear(pivot);
  assert.equal(flex.scale.y, 1e-3, 'it starts from nothing');
  let biggest = 0; for (let i = 0; i < 30; i++) { pop.update(1 / 60); biggest = Math.max(biggest, flex.scale.x); }
  assert.ok(biggest > 1, 'it pops past full size: ' + biggest.toFixed(2));
  for (let i = 0; i < 400 && pop.busy; i++) pop.update(1 / 60);
  assert.equal(pop.busy, 0, 'and comes to rest, costing nothing');
  assert.ok(Math.abs(flex.scale.y - 1) < 1e-3, 'at full size');
  pop.wobble(pivot); pop.update(1 / 30);
  assert.ok(Math.abs(flex.rotation.x) + Math.abs(flex.rotation.z) > 0, 'a wobble rocks it on its base');
  let gone = 0; pop.vanish(pivot, () => gone++);
  assert.ok(pop.going(pivot), 'going');
  for (let i = 0; i < 120; i++) pop.update(1 / 60);
  assert.equal(gone, 1, 'it vanished and said so once');
  const entry = { pivot: new THREE.Group() }; flexFor(entry.pivot, new THREE.Mesh(), { x: 1, y: 1, z: 1 });
  pop.land(entry); assert.ok(entry.flexing, 'an object of the game\'s own with a pivot works too');
}
console.log('models-springy: squash, base, pop, rest, wobble, vanish ok');

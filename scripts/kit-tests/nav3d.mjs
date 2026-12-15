// Kit test part "nav3d": node scripts/kit-test.mjs nav3d   (every part: npm run kit-test)
import assert from 'node:assert/strict';

// ragdoll (3D physics) and 3D path finding
{
  const THREE = await import('three');
  const { World3D, loadPhysics3D } = await import('../../src/kit/physics3d.js');
  await loadPhysics3D();
  const scene = new THREE.Scene(), w = new World3D(); w.floor(0);
  const guy = new THREE.Group(); guy.position.y = 1.2; scene.add(guy);
  guy.add(new THREE.Mesh(new THREE.BoxGeometry(.4, .6, .25)));
  const mk = (x, y) => { const l = new THREE.Group(); l.position.set(x, y, 0); l.add(new THREE.Mesh(new THREE.BoxGeometry(.12, .5, .12).translate(0, -.25, 0))); guy.add(l); return l; };
  const legL = mk(-.12, -.3), legR = mk(.12, -.3), armL = mk(-.28, .25);
  const rag = w.ragdoll(guy, { push: [0, 1, -3] });
  assert.ok(rag.parts.length === 4 && legL.parent === scene, 'parts become bodies in the scene');
  for (let i = 0; i < 180; i++) w.step(1 / 60);
  const hipToLeg = guy.localToWorld(new THREE.Vector3(-.12, -.3, 0)).distanceTo(legL.position);
  assert.ok(guy.position.y < .5 && hipToLeg < .08, 'falls down and stays jointed ' + guy.position.y + ' ' + hipToLeg);
  assert.ok(armL.position.y > -.1 && legR.position.y > -.1, 'rests on the floor');
  rag.remove();
  const { NavMesh3D, loadNav3D } = await import('../../src/kit/nav3d.js');
  let t = null; try { new NavMesh3D([]); } catch (e) { t = e; } assert.ok(t?.kitLoading, 'nav3d lazy');
  await loadNav3D();
  const lvl = new THREE.Group();
  const floor = new THREE.Mesh(new THREE.BoxGeometry(20, .2, 20)); floor.position.y = -.1; lvl.add(floor);
  const block = new THREE.Mesh(new THREE.BoxGeometry(2, 3, 12)); block.position.set(0, 1.5, 0); lvl.add(block);
  const nav = new NavMesh3D([lvl], { radius: .3 });
  const path = nav.path({ x: -5, y: 0, z: 0 }, { x: 5, y: 0, z: 0 });
  assert.ok(path.length >= 3 && path.every(p => Math.abs(p.x) > 1 || Math.abs(p.z) > 5.9), 'path goes round the block ' + path.map(p => p.toArray().map(v => v.toFixed(1))).join(' '));
  const crowd = nav.crowd(), ag = crowd.add({ x: -5, y: 0, z: 0 }, { speed: 4 });
  for (let i = 0; i < 60 * 8; i++) { ag.goto({ x: 5, y: 0, z: 0 }); crowd.update(1 / 60); }
  assert.ok(ag.position.distanceTo(new THREE.Vector3(5, 0, 0)) < .6, 'agent walks there ' + ag.position.toArray());
  assert.ok(nav.random() && nav.closest({ x: 0, y: 5, z: 0 }).y < 3.2, 'random and closest');
  console.log('ragdoll + nav3d ok');
}

// Five held maps stay usable. Dropping one owner cannot invalidate another owner's query.
{
  const { ownedBy, ownedRound, release } = await import('../../src/kit/cleanup.js');
  const { NavMesh3D } = await import('../../src/kit/nav3d.js');
  const THREE = await import('three');
  const floor = new THREE.Mesh(new THREE.BoxGeometry(20, .2, 20));
  const a = {}, b = {}, disposed = [];
  const maps = ownedBy(a, () => Array.from({ length: 5 }, () => new NavMesh3D(floor)));
  const other = ownedBy(b, () => new NavMesh3D(floor));
  assert(maps.every(m => !m.gone && m.path([-2, 0, -2], [2, 0, 2]).length >= 2));
  const first = maps[0], crowd = first.crowd();
  for (const [o, label] of [[crowd.raw, 'crowd'], [first.query, 'query'], [first.mesh, 'mesh']]) {
    const destroy = o.destroy.bind(o);
    o.destroy = () => { disposed.push(label); destroy(); };
  }
  const roundCrowd = ownedRound(a, () => first.crowd());
  ownedRound(a, () => {});
  assert.equal(roundCrowd.raw, null);
  assert.equal(first.crowds.size, 1);
  release(a);
  first.destroy(); crowd.destroy(); release(a);
  assert.deepEqual(disposed, ['crowd', 'query', 'mesh']);
  assert(maps.every(m => m.gone));
  assert(other.path([-2, 0, -2], [2, 0, 2]).length >= 2);
  release(b);
  assert(other.gone);
  console.log('nav3d: five held maps, independent cards, round crowds and native release order ok');
}

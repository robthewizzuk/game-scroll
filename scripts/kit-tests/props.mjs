// Kit test part "props": node scripts/kit-test.mjs props   (every part: npm run kit-test)
import assert from 'node:assert/strict';

// Each WebGL set and level has its own visibility buffer even when districts share a shape.
// Exercise both ways the library obtains a renderer (up front and after the first draw).
{
  const { BoxGeometry, MeshBasicMaterial, Scene, InstancedMesh } = await import('three');
  const { Props, perCopy } = await import('../../src/kit/props.js');
  const buffers = new Set();
  const gl = {
    createBuffer() { const b = {}; buffers.add(b); return b; },
    isBuffer(b) { return buffers.has(b); }, deleteBuffer(b) { assert.ok(buffers.delete(b)); },
    bindBuffer() {}, bufferData() {}, UNSIGNED_INT: 5125,
  };
  const renderer = { getContext: () => gl }, mat = new MeshBasicMaterial();
  const base = new BoxGeometry(), far = new BoxGeometry(), late = new BoxGeometry();
  const district = (n, immediate) => {
    const props = new Props(new Scene(), { renderer: immediate ? renderer : null });
    const set = props.kind('parked', base, mat, { capacity: n, lod: [[90, far]] });
    if (!immediate) {
      assert.equal(set.geometry, base, 'WebGPU needs no extra attribute table');
      for (const o of set.LODinfo.objects) { o._renderer = renderer; o.initIndexAttribute(); }
    }
    set.addLOD(late, mat, 150);
    assert.equal(set.LODinfo.objects.length, 3, 'the shadow level reuses the visual level');
    for (const [i, o] of set.LODinfo.objects.entries()) {
      const shape = [base, far, late][i];
      assert.equal(o.geometry.attributes.position, shape.attributes.position, 'the points are shared');
      assert.equal(o.geometry.index, shape.index);
      o.geometry.addEventListener('dispose', ({ target }) => {
        assert.deepEqual(Object.keys(target.attributes), ['instanceIndex']);
        assert.equal(target.index, null);
      });
    }
    return { props, set };
  };
  const a = district(73, false), b = district(6, true), c = district(3, false);
  const moving = perCopy(new InstancedMesh(base, mat, 12), { renderer });
  const check = (district, n) => {
    for (const o of district.set.LODinfo.objects) {
      assert.equal(o.geometry.attributes.instanceIndex, o.instanceIndex);
      assert.equal(o.instanceIndex.count, n);
      assert.ok(buffers.has(o.instanceIndex.buffer));
    }
  };
  check(a, 73); check(b, 6); check(c, 3);
  for (const g of [base, far, late]) assert.equal(g.attributes.instanceIndex, undefined);
  b.props.clear(); check(a, 73); check(c, 3);
  // Three allows a disposed mesh to draw again. A level first built with a renderer
  // already present must use a fresh list when it is reinitialised.
  for (const o of b.set.LODinfo.objects) o.initIndexAttribute();
  check(b, 6);
  for (const g of [base, far, late]) assert.equal(g.attributes.instanceIndex, undefined);
  b.set.dispose();
  a.props.clear(); c.props.clear();
  assert.equal(moving.geometry.attributes.instanceIndex.count, 12);
  assert.equal(buffers.size, 1);
  moving.dispose(); assert.equal(buffers.size, 0);
}

// gs.props: a kind's detail option, moving one copy (the others used to lose their turn and scale), and the
// count the view's kept shadows go by
{
  const { BoxGeometry, MeshBasicMaterial, Scene, Matrix4, Vector3, Quaternion } = await import('three');
  const { Props } = await import('../../src/kit/props.js');
  const props = new Props(new Scene()), geo = new BoxGeometry(1, 1, 1), mat = new MeshBasicMaterial();
  props.kind('box', geo, mat);
  assert.ok(props.kind('auto', geo, mat, { lod: 'auto' }).userData.detail === true && props.kind('whole', geo, mat, { lod: false }).userData.detail === false && props.mesh('box').userData.detail === undefined,
    'lod: \'auto\' asks the view for levels, lod: false turns them down');
  const a = props.add('box', 1, 0, 2, { rot: 1.2, scale: 3 }), b = props.add('box', 5, 0, 6, { rot: .4, scale: 2 });
  const m = props.mesh('box'), M = new Matrix4(), p = new Vector3(), q = new Quaternion(), s = new Vector3();
  const read = id => { m.getMatrixAt(id, M); M.decompose(p, q, s); return [p.x, p.y, p.z, s.x, 2 * Math.atan2(q.y, q.w)].map(v => +v.toFixed(3)); };
  props.move('box', a, 9, 1, 9);
  assert.deepEqual(read(a), [9, 1, 9, 3, 1.2], 'the moved copy keeps its turn and scale');
  assert.deepEqual(read(b), [5, 0, 6, 2, .4], 'the others stay where they were, turned and sized as they were');
  assert.deepEqual(props.near('box', { x: 9, y: 1, z: 9 }, 1).map(i => i.id), [a], 'and near() finds it where it went');
  // the view keeps still things' shadows from frame to frame: a set says when a copy is moved, hidden or shown
  const said = m.userData.gsChanged; props.hide('box', b);
  const hid = m.userData.gsChanged; props.hide('box', b, false);
  const shown = m.userData.gsChanged; m.setMatrixAt(a, M);
  assert.ok(said > 0 && hid > said && shown > hid && m.userData.gsChanged > shown && !m.getVisibilityAt(a) === false && m.getVisibilityAt(b), 'a set counts up when a copy is moved, hidden or shown');
  console.log('gs.props detail option and move ok');
}

// a thing of several meshes as one kind: merge() keeps each mesh where it stood, one part a material (two meshes in the
// same material share one), and far levels keep those parts
{
  const { BoxGeometry, SphereGeometry, MeshStandardMaterial, Mesh, Group, Scene, Box3 } = await import('three');
  const { Props, merge, simplify, simplifyReady } = await import('../../src/kit/props.js');
  await simplifyReady;
  const wood = new MeshStandardMaterial({ color: '#a76' }), iron = new MeshStandardMaterial({ color: '#555', metalness: 1 });
  const g = new Group(), a = new Mesh(new BoxGeometry(1, 1, 1), wood), b = new Mesh(new SphereGeometry(.3, 24, 16), iron), c = new Mesh(new BoxGeometry(.2, .2, .2), wood);
  a.position.set(0, .5, 0); b.position.set(2, 1, 0); b.scale.setScalar(2); c.position.set(-1, 0, 0); c.scale.set(-1, 1, 1);   // (c mirrored)
  const hidden = new Mesh(new BoxGeometry(9, 9, 9), wood); hidden.visible = false;
  g.add(a, b, c, hidden); g.position.set(50, 0, 50); g.rotation.y = 1;
  const m = merge(g), bb = new Box3().setFromBufferAttribute(m.geometry.attributes.position);
  assert.ok(Array.isArray(m.material) && m.material.length === 2 && m.geometry.groups.length === 2, `one part a material (${m.material.length} materials, ${m.geometry.groups.length} parts)`);
  assert.ok(Math.abs(bb.max.x - 2.6) < .01 && Math.abs(bb.min.x + 1.1) < .01 && Math.abs(bb.max.y - 1.6) < .01, `each mesh where it stood under the thing, the thing's own place left out (${bb.min.toArray()} ${bb.max.toArray()})`);
  assert.ok(bb.max.x < 4, 'the hidden mesh is left out');
  const far = simplify(m.geometry, .3);
  assert.equal(far.groups.length, 2, 'a simpler level keeps a part a material');
  assert.ok(far.index.count < m.geometry.index.count, 'and has fewer triangles');
  const props = new Props(new Scene()), mesh = props.kind('thing', g, { lod: [10], capacity: 8 });
  assert.ok(Array.isArray(mesh.material) && mesh.geometry.groups.length === 2, 'kind() takes the thing as it is');
  props.add('thing', 0, 0, 0); props.add('thing', 5, 0, 0);
  assert.equal(props.count('thing'), 2, 'and its copies');
  console.log('gs.props: several meshes as one kind ok');
}

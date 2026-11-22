// Kit test part "props": node scripts/kit-test.mjs props   (every part: npm run kit-test)
import assert from 'node:assert/strict';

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

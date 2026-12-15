// Kit test part "pose-origin": node scripts/kit-test.mjs pose-origin
import assert from 'node:assert/strict';

// The browser gate must ask what is ready even when frames arrive much faster than shaders.
{
  const { settled, worstPose } = await import('../detail-test/origin-checks.js');
  const r = { gsNoWait: { pending: 103 } }, v = { _drawR: r, shadersLeft: 0, detailPending: () => frame === 152 };
  let frame = 0;
  const draw = () => {
    frame++;
    if (frame === 131) r.gsNoWait.pending = 0;
    v.shadersLeft = frame === 137 ? 1 : 0;
    r.gsBuilding = frame === 143 ? 1 : 0;
    r.gsPacking = frame === 150 ? 1 : 0;
  };
  assert.equal(await settled(v, draw, 'busy'), 160, 'wait for all queues, then eight quiet samples');
  r.gsNoWait.pending = 2;
  await assert.rejects(settled(v, draw, 'stalled', 0), /stalled did not settle .*queued 2/);
  const base = { mean: 0 }, pass = worstPose(null, 5, base, { mean: .6, big: .1 });
  assert.equal(pass.ok, true);
  const fail = worstPose(pass, 15, base, { mean: .12, big: .11 }, 'home', 'shifted');
  assert.equal(fail.ok, false); assert.equal(fail.t, 15); assert.equal(fail.b, 'shifted');
  assert.equal(worstPose(fail, 25, base, { mean: .55, big: 0 }), fail);
  assert.equal(worstPose(null, 5, base, { mean: .61, big: 0 }).ok, false);
}

globalThis.HTMLCanvasElement ??= class {};
globalThis.Image ??= class {};
const T = await import('three');
const { HDView } = await import('../../src/kit/hd3d.js');
const { ORIGIN, ORIGIN_SET } = await import('../../src/kit/origin.js');
const { cutTwin } = await import('../../src/kit/detail.js');
const { poseOrigin } = await import('../../src/kit/pose-origin.js');

const root = new T.Group(), bone = new T.Bone(), scene = new T.Scene(), cam = new T.PerspectiveCamera();
scene.add(root); root.add(bone);
const sk = new T.Skeleton([bone]); sk.gsPoseRoot = root;
const g = new T.BufferGeometry();
g.setAttribute('position', new T.Float32BufferAttribute([.03279, .04, .06661, .03288, .04, .06661, .03279, .041, .06662], 3));
g.setAttribute('skinIndex', new T.Uint16BufferAttribute(new Uint16Array(12), 4));
g.setAttribute('skinWeight', new T.Float32BufferAttribute([1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0], 4));
const m = new T.SkinnedMesh(g, new T.MeshBasicMaterial()); m.bind(sk, new T.Matrix4()); root.add(m);
root.rotation.y = .325; root.scale.set(1.06, .91, 1.2); bone.position.set(.12347, 1.64, .19293);
bone.rotation.x = .4; root.position.set(2.7295, .08, 3.003);
cam.position.set(3, 1.6, 4); scene.updateMatrixWorld(true);
const rest = new T.Vector3().fromBufferAttribute(g.attributes.position, 0), expected = m.getVertexPosition(0, new T.Vector3());
let twin, visits = 0;
const v = Object.assign(Object.create(HDView.prototype), {
  scene, cam, resumeResources() {},
  draw3d() {
    visits++;
    if (!ORIGIN.x) {
      assert.equal(sk.update, T.Skeleton.prototype.update, 'an ordinary scene retains the original shader inputs');
      return;
    }
    assert.equal(ORIGIN.x, 768);
    // A part can join during the frame, after the scene has been shifted.
    twin = cutTwin(m, g, m.material, { fullTris: 1, index: new Uint16Array([0, 1, 2]) });
    root.add(twin); twin.updateMatrixWorld(true);
    const world = bone.matrixWorld.clone();
    for (const out of [sk.boneMatrices, new Float32Array(32).subarray(16)]) {
      const own = sk.boneMatrices;
      try { sk.boneMatrices = out; sk.update(); } finally { sk.boneMatrices = own; }
      assert.ok(bone.matrixWorld.equals(world), 'neither renderer moves the actual bone to pack it');
      assert.ok(Math.abs(out[12]) < 1 && Math.abs(out[14]) < 1, 'small x,z in both the texture and the compute buffer');
      for (const surface of [m, twin]) {
        const inv = new T.Matrix4().fromArray(Float32Array.from(surface.bindMatrixInverse.elements));
        const posed = rest.clone().applyMatrix4(new T.Matrix4().fromArray(out)).applyMatrix4(inv);
        assert.ok(posed.distanceTo(expected) < 1e-6, 'the float pose stays within a micrometre of its CPU position');
        assert.ok(surface.getVertexPosition(0, new T.Vector3()).distanceTo(expected) < 1e-10, 'picking still uses world bones');
      }
    }
    throw new Error('cancel after posing');
  },
});
const was = ORIGIN_SET.at;
try {
  ORIGIN_SET.at = { x: 0, z: 0 }; v.render(null, 200, 300, true);
  ORIGIN_SET.at = { x: 768, z: -512 };
  assert.throws(() => v.render(null, 200, 300, true), /cancel after posing/);
} finally { ORIGIN_SET.at = was; }
assert.equal(visits, 2); assert.equal(ORIGIN.lengthSq(), 0); assert.equal(cam.parent, null);
for (const surface of [m, twin]) {
  assert.ok(surface.bindMatrixInverse.equals(surface.matrixWorld.clone().invert()), 'a failed render also restores the game transform');
  assert.ok(surface.getVertexPosition(0, new T.Vector3()).distanceTo(expected) < 1e-10);
}
sk.update();
assert.ok(Math.abs(sk.boneMatrices[12] - bone.matrixWorld.elements[12]) < 1e-6, 'a normal palette again outside render');

// A detached shape or a skeleton with a custom updater must never get just half of the change.
try {
  ORIGIN.set(512, 0, -256);
  for (const custom of [false, true]) {
    const s = new T.Skeleton([bone]), mesh = new T.SkinnedMesh(g, m.material);
    s.gsPoseRoot = root; mesh.bind(s, new T.Matrix4());
    if (custom) s.update = () => {};
    else mesh.bindMode = 'detached';
    const update = s.update; poseOrigin(mesh);
    assert.equal(s.update, update); assert.equal(mesh.updateMatrixWorld, T.SkinnedMesh.prototype.updateMatrixWorld);
  }
  const paired = sk.update;
  sk.update = T.Skeleton.prototype.update;
  m.updateMatrixWorld(true);
  assert.ok(m.bindMatrixInverse.equals(m.matrixWorld.clone().invert()), 'replacing the palette writer also disables the matching inverse');
  sk.update = paired;
} finally { ORIGIN.set(0, 0, 0); }

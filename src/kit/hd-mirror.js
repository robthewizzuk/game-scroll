// An upright mirror for the Next Gen view (gs.hd.Mirror): a dressing mirror, a bathroom mirror, a shop window's glass.
// (v.mirror() is the other kind: wet ground and puddles.)
// Where the view ray traces its reflections (WebGPU on the best computers: v.reflect(), hd3d-gpu-trace.js), the glass is
// a polished mirror in the traced reflections: drawn in the same pass as the rest, from the same frame, with no second
// drawing of the scene, and its motion read by the upscaler the way the rest of the picture's is. Elsewhere (phones,
// WebGL, lower tiers, or a chip that lost its tracing) it becomes a planar mirror for good: three's TSL reflector() on
// WebGPU (with the oblique clip written for reversed depth, which three's own gets backwards), Reflector on WebGL, the
// scene drawn again from the mirrored camera every frame (every frame: drawn every other one, the reflection trailed
// what moved in it). That second drawing is the cost, the biggest single one on a phone: use one mirror, not several.
//
//   const glass = new THREE.Mesh(shapeGeometry, pbr('#e6eaee', { metal: 1, rough: .02 }));   // a flat shape facing +z
//   frame.add(glass);
//   const mirror = new gs.hd.Mirror(glass, { hide: [frameBack] }); v.reflect(glass);
//   draw(c) { v.draw(c); mirror.update(v); }
//
// opts: hide (things not drawn into the planar reflection: the mirror's own back, which would cover it), fresh (makes
// the glass's material again once the view has drawn: pass it when the game calls v.room()), res (the planar mirror's
// picture size, 512 on phones and 1024 elsewhere), tint and lift (the planar mirror's colour: reflection * tint + lift),
// around(drawing) (called with true just before the planar mirror's picture is drawn and false just after: the scene's
// pass has light the mirror's picture doesn't, its screen-space bounce light (SSGI) and ambient occlusion, so a game can
// stand something in for them there, a light's intensity turned up for the mirror alone).
// state: 'init', 'wait' (seeing whether it is traced), 'traced', 'loading', 'planar'.
import * as THREE from 'three';
import { HD, traceWanted } from './hd3d.js';

const phoneLike = () => typeof navigator !== 'undefined' && /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);

export function Mirror(glass, { hide = [], fresh = null, res = null, tint = .92, lift = [.018, .022, .026], around = null } = {}) {
  const me = { glass, state: 'init', reflector: null, update: null };
  glass.userData.noTrace = true; glass.castShadow = false; glass.receiveShadow = false;
  // Which way the glass reflects, decided once frames are drawing: 'traced' while the engine ray traces it; 'planar'
  // (for good) where it doesn't. HD.info.refl says what the last frame did; traceWanted() is the view's own test for
  // whether it will (traceWanted), so a phone goes planar at once, not after a wait.
  let state = 'init', frames = 0, dry = 0;   // 'init' | 'wait' | 'traced' | 'loading' | 'planar'
  const WAIT = 600, LOST = 90, DRY = 120;   // (frames: for the tracing part to load and build its copy; traced frames missed before giving up; frames with no reflections)
  const MIRROR_RES = res ?? (phoneLike() ? 512 : 1024);   // (the planar mirror's picture: one fixed size)
  function update(v) {
    if (!v?.drew || state === 'loading' || state === 'planar') return;
    if (state === 'init') {
      // a fresh glass, made after the scene's own reflections (v.room()) were handed to every material: with those,
      // the glass counted as having surroundings of its own, and the traced reflection came out as a pale grey veil
      if (fresh) glass.material = fresh();
      // (the planar mirror's picture is drawn with the scene's lights node: its grid of cells is given room for the
      // mirror's picture too from the start, hd3d.js gridRoom, or the first one drawn made the cells' lists anew and
      // every lit shader was written again)
      v.gsGridPx = Math.max(v.gsGridPx || 0, MIRROR_RES * MIRROR_RES);
      state = me.state = 'wait';
      return;
    }
    const traced = HD.info.refl === 'traced';
    if (state === 'wait') {
      if (traced) { state = me.state = 'traced'; frames = 0; }
      // (no tracing here, or a while with no reflections at all on this tier: HD.info.refl ''. The glass keeps
      // gsReflect true until then: the engine runs reflections only while something shiny is marked)
      else if (HD.info.backend !== 'webgpu' || !traceWanted() || (HD.info.refl ? 0 : ++dry) > DRY || ++frames > WAIT) planar(v);
    } else if (state === 'traced') {
      frames = traced ? 0 : frames + 1;
      if (frames > LOST) planar(v);   // (the tier dropped below high, or the chip lost its tracing: a mirror still)
    }
  }
  function planar(v) {
    state = 'loading';
    me.state = 'loading';
    (async () => {
      const backend = HD?.info?.backend;
      if (backend === 'webgpu') {
        try {
          const [{ MeshBasicNodeMaterial }, { reflector, vec3 }] = await Promise.all([
            import('three/webgpu'),
            import('three/tsl'),
          ]);
          const refl = reflector({ resolutionScale: .65, bounces: false, samples: 4 });   // (resolutionScale is overruled: one fixed size, below)
          glass.add(refl.target);

          const base = refl.reflector;
          const _mPos = new THREE.Vector3(), _cPos = new THREE.Vector3(), _norm = new THREE.Vector3();
          const _view = new THREE.Vector3(), _look = new THREE.Vector3(), _targ = new THREE.Vector3();
          const _rotM = new THREE.Matrix4(), _invP = new THREE.Matrix4();
          const _plane = new THREE.Plane(), _C = new THREE.Vector4(), _Q = new THREE.Vector4();
          const _sphere = new THREE.Sphere(), _frustum = new THREE.Frustum(), _vp = new THREE.Matrix4();

          // The mirror's picture is drawn before the scene's pass, as the puddle mirror's is (hd3d.js mirrorStep), not
          // from three's own hook while the pass draws the glass. Drawn from inside the pass, three's clustered lights
          // (hd3d-gpu.js manyLights) gave the mirrored camera either the pass's own lights node, its grid of cells fitted
          // to the screen and read with the mirror picture's pixels (the lamps' light, Reverie's glow too, fell in squares
          // across the reflection, and the pass's camera was swapped under it), or a node of its own, with every lit shader
          // built again for it. Drawn first, it is a render of its own: the scene's node fits its grid to the mirror's
          // picture, then to the screen for the pass, and every shader is the pass's own.
          base.updateBefore = () => false;
          // (hidden while the mirror's picture is drawn: so never in a still area's render bundle (still.js), which a hide
          // made after the frame's still check would not reach, and the glass would read the picture it is drawn into)
          glass.userData.noBundle = true;
          // (not before the pass has drawn the glass once: until its shader is built, the scene's pass leaves it out, nowait.js,
          // and a picture of the whole scene drawn for a glass not on screen yet is a second scene's cost while shaders build)
          let shown = false;
          glass.onBeforeRender = () => { shown = true; };
          for (const o of hide) o.traverse(c => { c.userData.noBundle = true; });
          const draw = (renderer, scene, camera, nw) => {
            if (!renderer?.reversedDepthBuffer) return;
            if (!glass.visible || !refl.target.parent || !shown) return;
            for (let o = glass.parent; o; o = o.parent) if (!o.visible) return;

            camera.updateMatrixWorld();
            // (only while the camera sees the glass: three drew it from the glass's own hook, which ran only then)
            glass.geometry.boundingSphere || glass.geometry.computeBoundingSphere();
            _sphere.copy(glass.geometry.boundingSphere).applyMatrix4(glass.matrixWorld);
            _vp.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
            _frustum.setFromProjectionMatrix(_vp, camera.coordinateSystem, camera.reversedDepth);
            if (!_frustum.intersectsSphere(_sphere)) return;
            const vc = base.getVirtualCamera(camera);
            const rt = base.getRenderTarget(vc);
            // Keep a fixed crisp MSAA RT so adaptive resolution changes never reallocate WebGPU textures/bind-groups
            if (rt.width !== MIRROR_RES || rt.height !== MIRROR_RES) rt.setSize(MIRROR_RES, MIRROR_RES);
            base.textureNode.value = rt.texture;
            if (base.depth) base.textureNode.getDepthNode().value = rt.depthTexture;

            // (every frame, phones too: drawn every other frame, the reflection trailed what moved in it)
            const target = refl.target;
            target.updateWorldMatrix(true, false);
            _mPos.setFromMatrixPosition(target.matrixWorld);
            _cPos.setFromMatrixPosition(camera.matrixWorld);
            _rotM.extractRotation(target.matrixWorld);
            _norm.set(0, 0, 1).applyMatrix4(_rotM).normalize();
            _view.subVectors(_mPos, _cPos);

            const facingAway = _view.dot(_norm) > 0;
            if (facingAway && !base.forceUpdate && !base.hasOutput) return;

            _view.reflect(_norm).negate().add(_mPos);
            _rotM.extractRotation(camera.matrixWorld);
            _look.set(0, 0, -1).applyMatrix4(_rotM).add(_cPos);
            _targ.subVectors(_mPos, _look).reflect(_norm).negate().add(_mPos);

            vc.coordinateSystem = camera.coordinateSystem;
            vc._reversedDepth = camera._reversedDepth;
            vc.layers.mask = camera.layers.mask;
            vc.position.copy(_view);
            vc.up.set(0, 1, 0).applyMatrix4(_rotM).reflect(_norm);
            vc.lookAt(_targ);
            vc.near = camera.near;
            vc.far = camera.far;
            vc.updateMatrixWorld();
            vc.projectionMatrix.copy(camera.projectionMatrix);
            vc.projectionMatrix.elements[8] *= -1;
            vc.projectionMatrix.elements[12] *= -1;

            // Three.js ReflectorBaseNode uses a forward-depth oblique near-plane clip formula, which inverts the clip
            // plane under HDView's WebGPU reversedDepthBuffer (clipping what's in front of the mirror and showing what's
            // behind it): the exact reversed-depth Lengyel oblique clip (near = 1, far = 0): row 3 = row 4 - a * C
            _plane.setFromNormalAndCoplanarPoint(_norm, _mPos);
            _plane.applyMatrix4(vc.matrixWorldInverse);
            _C.set(_plane.normal.x, _plane.normal.y, _plane.normal.z, _plane.constant);
            const p = vc.projectionMatrix.elements;
            _invP.copy(vc.projectionMatrix).invert();
            _Q.set(Math.sign(_C.x), Math.sign(_C.y), 0, 1).applyMatrix4(_invP);
            const wq = p[3] * _Q.x + p[7] * _Q.y + p[11] * _Q.z + p[15] * _Q.w;
            const cq = _C.dot(_Q);
            if (Math.abs(cq) > 1e-6) {
              const a = wq / cq;
              p[2] = -a * _C.x + p[3];
              p[6] = -a * _C.y + p[7];
              p[10] = -a * _C.z + p[11];
              p[14] = -a * _C.w + p[15];
            }
            vc.projectionMatrixInverse.copy(vc.projectionMatrix).invert();

            glass.visible = false;
            const was = hide.map(o => o.visible);
            for (const o of hide) o.visible = false;
            const curRT = renderer.getRenderTarget();
            const curMRT = renderer.getMRT();
            const curClear = renderer.autoClear;
            const curShadowAuto = renderer.shadowMap?.autoUpdate;
            const prevName = scene.name;

            if (around) around(true);
            renderer.setMRT(null);
            renderer.setRenderTarget(rt);
            renderer.autoClear = true;
            if (renderer.shadowMap) renderer.shadowMap.autoUpdate = false;
            scene.name = (scene.name || 'Scene') + ' [ Reflector ]';

            try {
              if (facingAway && !base.forceUpdate) {
                renderer.clear();
                base.hasOutput = false;
              } else {
                // (a thing whose shader isn't built yet sits the mirror out a frame or two, as in the scene's pass: nowait.js)
                if (nw) nw.begin();
                try { renderer.render(scene, vc); } finally { if (nw) nw.end(); }
                base.hasOutput = true;
              }
            } finally {
              scene.name = prevName;
              if (renderer.shadowMap && curShadowAuto !== undefined) renderer.shadowMap.autoUpdate = curShadowAuto;
              renderer.setMRT(curMRT);
              renderer.setRenderTarget(curRT);
              renderer.autoClear = curClear;
              hide.forEach((o, i) => { o.visible = was[i]; });
              glass.visible = true;
              base.forceUpdate = false;
              if (around) around(false);
            }
          };
          v.beforeScene(draw);

          const mat = new MeshBasicNodeMaterial();
          mat.name = 'gs-mirror-reflector';
          mat.colorNode = refl.mul(tint).add(vec3(...lift));
          mat.toneMapped = true;
          glass.userData.gsReflect = false;
          glass.userData.noTrace = true;
          glass.material = mat;
          state = me.state = 'planar';
          return;
        } catch { /* fall through to v.reflect */ }
      } else if (backend === 'webgl') {
        try {
          const { Reflector } = await import('three/examples/jsm/objects/Reflector.js');
          const rMesh = new Reflector(glass.geometry, {
            clipBias: .003,
            textureWidth: 512,
            textureHeight: 512,
            color: 0xe8edf2,
          });
          rMesh.position.copy(glass.position); rMesh.quaternion.copy(glass.quaternion); rMesh.scale.copy(glass.scale);
          rMesh.userData.noTrace = true;
          if (around) { const ob = rMesh.onBeforeRender; rMesh.onBeforeRender = function (...a) { around(true); try { return ob.apply(this, a); } finally { around(false); } }; }
          const parent = glass.parent; parent?.add(rMesh); glass.visible = false; me.reflector = rMesh;
          state = me.state = 'planar';
          return;
        } catch { /* fall through */ }
      }
      v?.reflect?.(glass);
      state = me.state = 'planar';
    })().catch(() => { state = me.state = 'planar'; });
  }

  me.update = update;
  return me;
}

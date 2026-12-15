// Sub-millimetre details on a close face need a smaller working area than the whole drawing.
// The GPU skins a point with inverseBind * boneWorld * restInverse * bind. The first two
// matrices contain opposite translations of hundreds of metres even after a centre move.
// Cancel them in JS doubles, before either matrix is packed into floats. This also works when
// the WebGPU skin pool asks the skeleton to write directly into the pool's own palette.
import { Matrix4, Skeleton, SkinnedMesh } from 'three';
import { ORIGIN } from './origin.js';

const bone = new Matrix4(), hit = new Matrix4();
const centre = sk => (ORIGIN.x || ORIGIN.z) && sk?.update === palette && sk.gsPoseRoot?.matrixWorld.elements;

function palette() {
  const p = centre(this);
  if (!p) return Skeleton.prototype.update.call(this);
  for (let i = 0; i < this.bones.length; i++) {
    bone.multiplyMatrices(this.bones[i].matrixWorld, this.boneInverses[i]);
    bone.elements[12] -= p[12]; bone.elements[14] -= p[14];
    bone.toArray(this.boneMatrices, i * 16);
  }
  if (this.boneTexture) this.boneTexture.needsUpdate = true;
}

function place(force) {
  SkinnedMesh.prototype.updateMatrixWorld.call(this, force);
  const p = centre(this.skeleton);
  if (!p) return;
  // inverseBind * translate(p), including a parent's rotation and scale.
  const m = this.bindMatrixInverse.elements;
  for (let i = 0; i < 3; i++) m[12 + i] += m[i] * p[12] + m[8 + i] * p[14];
}

function vertex(index, point) {
  // CPU picking and bounds use the actual bone objects, never the float palette.
  const inverse = this.bindMatrixInverse;
  if (centre(this.skeleton)) this.bindMatrixInverse = hit.copy(this.matrixWorld).invert();
  try { return SkinnedMesh.prototype.applyBoneTransform.call(this, index, point); }
  finally { this.bindMatrixInverse = inverse; }
}

// Only install on a shifted view's fine human skeleton. All of its surfaces, including later
// cluster twins, need the same convention. Detached/custom bindings retain their own maths.
export function poseOrigin(mesh) {
  const sk = mesh.skeleton;
  if (!sk?.gsPoseRoot || !(ORIGIN.x || ORIGIN.z)) return;
  if (mesh.bindMode !== 'attached' ||
      (sk.update !== palette && sk.update !== Skeleton.prototype.update) ||
      (mesh.updateMatrixWorld !== place && mesh.updateMatrixWorld !== SkinnedMesh.prototype.updateMatrixWorld) ||
      (mesh.applyBoneTransform !== vertex && mesh.applyBoneTransform !== SkinnedMesh.prototype.applyBoneTransform)) {
    sk.gsPoseRoot = null;
    return;
  }
  if (mesh.updateMatrixWorld === place) return;
  sk.update = palette;
  mesh.updateMatrixWorld = place;
  mesh.applyBoneTransform = vertex;
}

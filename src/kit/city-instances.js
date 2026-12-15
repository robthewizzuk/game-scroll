// Doors and cars in a city can be hundreds of metres apart. A single sphere
// around all copies often covers the camera even when every copy is behind
// it. Check these small, rigid batches before asking for a main-view shader.
// Called as mesh.gsVisibleFrom(camera). Shadow cameras still see the batch.
import { Box3, Frustum, Matrix4 } from 'three';

const view = new Matrix4(), clip = new Matrix4(), frustum = new Frustum(), bounds = new Box3();

export function anyStreetCopy(camera) {
  const g = this.geometry;
  if (!this.count) return false;
  // Leave large sets to the kit's ordinary coarse and GPU culling paths.
  if (this.count > 128 || this.morphTexture) return true;
  if (!g.boundingBox) g.computeBoundingBox();
  view.multiplyMatrices(camera.matrixWorldInverse, this.matrixWorld);
  clip.multiplyMatrices(camera.projectionMatrix, view);
  frustum.setFromProjectionMatrix(clip, camera.coordinateSystem, camera.reversedDepth);
  for (let i = 0; i < this.count; i++) {
    this.getMatrixAt(i, view);
    // A little slack at the edge for subpixel jitter and matrix rounding.
    bounds.copy(g.boundingBox).applyMatrix4(view).expandByScalar(.1);
    if (frustum.intersectsBox(bounds)) return true;
  }
  return false;
}

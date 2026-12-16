// A strand has a single lod number in uv.x at every vertex. The WebGPU
// shader collapses its ribbon to zero width above gsKeep. Up to 625
// pixels that hides seven of eight ordinary strands, up to 1250 at
// least three of four. Don't skin those invisible vertices on the chip.
// Keep the zero-rated silhouette strands and the original blending order.
import { BufferAttribute, BufferGeometry, InterleavedBuffer, InterleavedBufferAttribute } from 'three';
import { CLOSE_LIMIT, STRAND_LIMIT, expandRanges, reducedIndices } from './strand-index.js';

// Only allocate the quarter-density index when the camera actually
// comes this close. Distant characters keep just the worker's index.
const rung = limit => ({ limit, indices: new WeakMap(), reduced: new WeakMap() });
const far = rung(STRAND_LIMIT), near = rung(CLOSE_LIMIT), ranges = new WeakMap();

// The four bone IDs are already integers. Use an interleaved view so
// three.js keeps them as uint8x4 (or uint16x4 on a larger skeleton)
// instead of widening both the JS array and the GPU buffer to uint32x4.
export function strandJoints(ids) {
  let data = ids;
  if (ids instanceof Uint16Array) {
    data = new Uint8Array(ids.length);
    for (let i = 0; i < ids.length; i++) {
      if (ids[i] > 255) { data = ids; break; }
      data[i] = ids[i];
    }
  }
  return new InterleavedBufferAttribute(new InterleavedBuffer(data, 4), 4, 0);
}

// Copy the four indices into bytes, then reuse their private 16-bit
// scratch array for weights. Rounding cumulative endpoints preserves
// joint order and the unit sum. Each weight changes by at most 1/65535
// plus the float rounding already present in an assembled skeleton.
function bindPoint(ids, weights, out, i, other) {
  out[i] = out[other] = ids[i]; out[i+1] = out[other+1] = ids[i+1];
  out[i+2] = out[other+2] = ids[i+2]; out[i+3] = out[other+3] = ids[i+3];
  const a = weights[i], b = a + weights[i+1], c = b + weights[i+2];
  const total = c + weights[i+3] > 0 ? 65535 : 0; // preserve an unbound point
  const x = (65535 * a + .5) | 0, y = (65535 * b + .5) | 0, z = (65535 * c + .5) | 0;
  ids[i] = ids[other] = x; ids[i+1] = ids[other+1] = y - x;
  ids[i+2] = ids[other+2] = z - y; ids[i+3] = ids[other+3] = total - z;
}

// Both ribbon corners start at the same point. The vertex shader gives
// them width later. Fit, bind and pack once, in the same pass. SI and SW
// belong to this person. No array in the shared sculpt is changed.
export function fitStrands(sd, { SI, SW }, overWear, hangOn, boneCount, slim) {
  const pack = slim && boneCount <= 256;
  const joints = pack ? new Uint8Array(SI.length) : SI;
  let P = sd.P;
  if (overWear || hangOn || pack) for (let j = 0; j < sd.at.length; j += 2) {
    const a = j * 3, i = j * 4, face = sd.face?.[j];
    if (!face && overWear) {
      const moved = overWear(P, a, sd.P);
      if (moved) { P = moved; P[a+3] = P[a]; P[a+5] = P[a+2]; }
    }
    if (!face && hangOn) {
      hangOn(SI, SW, j, P[a], P[a+1], P[a+2]);
      if (!pack) for (let q = i; q < i + 4; q++) { SI[q+4] = SI[q]; SW[q+4] = SW[q]; }
    }
    if (pack) {
      if (sd.at[j] === sd.at[j+1] || (!face && hangOn)) bindPoint(SI, SW, joints, i, i + 4);
      else { // An unpaired input retains the separate roots used by strandsOn.
        bindPoint(SI, SW, joints, i, i);
        if (j + 1 < sd.at.length) bindPoint(SI, SW, joints, i + 4, i + 4);
      }
    }
  }
  return { P, skinIndex: strandJoints(joints), skinWeight: new BufferAttribute(pack ? SI : SW, 4, pack) };
}

export function strandIndex({ I, reducedI, closeRuns }) {
  const index = new BufferAttribute(I, 1);
  if (reducedI) far.indices.set(index, new BufferAttribute(reducedI, 1));
  if (closeRuns) ranges.set(index, closeRuns);
  return index;
}

function shortIndex({ index, attributes }, { indices, limit }) {
  let result = indices.get(index);
  if (result) return result;
  // Older files, custom heads and devices without workers scan once.
  const runs = limit === CLOSE_LIMIT && ranges.get(index);
  const out = runs ? expandRanges(index.array, runs) : reducedIndices(index.array, attributes.uv.array, limit);
  if (runs) ranges.delete(index);
  result = out === index.array ? index : new BufferAttribute(out, 1);
  indices.set(index, result);
  return result;
}

// A twin can be next to the camera at the same time. Never replace the
// source index. Each colour variant needs its own attributes, but can
// share the reduced index with every outfit and twin of the same person.
export function strandDraw(full, keep) {
  if (!(keep <= near.limit)) return full;
  const level = keep <= far.limit ? far : near;
  const { reduced } = level;
  let g = reduced.get(full);
  if (g) return g;
  const index = shortIndex(full, level);
  if (index === full.index) g = full;
  else {
    g = new BufferGeometry();
    g.name = full.name;
    for (const [key, a] of Object.entries(full.attributes)) g.setAttribute(key, a);
    g.setIndex(index);
    g.boundingSphere = full.boundingSphere;
    g.userData = { ...full.userData, gsKeyAs: full.userData.gsKeyAs || full };
  }
  reduced.set(full, g);
  return g;
}

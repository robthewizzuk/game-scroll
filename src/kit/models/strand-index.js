// Shared by the cast worker and synchronous sculpts. Keep three.js and
// the renderer out of the worker used to read packaged models.
export const STRAND_LIMIT = 1 / 8;

export function reducedIndices(ids, uv) {
  // Each link is two triangles, with the same rating on both sides and
  // ends. Count first to avoid allocating a second full-size index.
  let n = 0;
  for (let i = 0; i < ids.length; i += 6) if (uv[ids[i] * 2] <= STRAND_LIMIT) n += 6;
  if (n === ids.length) return ids;
  const out = new ids.constructor(n);
  for (let i = 0, j = 0; i < ids.length; i += 6) {
    if (uv[ids[i] * 2] <= STRAND_LIMIT) {
      for (let k = 0; k < 6; k++) out[j++] = ids[i + k];
    }
  }
  return out;
}

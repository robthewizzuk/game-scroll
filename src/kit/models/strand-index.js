// Shared by the cast worker and synchronous sculpts. Keep three.js and
// the renderer out of the worker used to read packaged models.
export const STRAND_LIMIT = 1 / 8;
export const CLOSE_LIMIT = 1 / 4;

// Each link has six indices. Whole strands share a rating, so contiguous
// runs are much smaller than a second index on a phone. Send the count
// and [start, end) pairs from the worker. Only expand them on a close-up.
export function strandRanges(ids, uv, limit) {
  const runs = [0];
  let start = -1;
  for (let i = 0; i < ids.length; i += 6) {
    if (uv[ids[i] * 2] <= limit) {
      if (start < 0) start = i;
    } else if (start >= 0) {
      runs[0] += i - start; runs.push(start, i); start = -1;
    }
  }
  if (start >= 0) { runs[0] += ids.length - start; runs.push(start, ids.length); }
  return new Uint32Array(runs);
}

export function expandRanges(ids, runs) {
  if (runs[0] === ids.length) return ids;
  const out = new ids.constructor(runs[0]);
  for (let i = 1, j = 0; i < runs.length; i += 2)
    for (let k = runs[i], end = runs[i + 1]; k < end; k++) out[j++] = ids[k];
  return out;
}

export function reducedIndices(ids, uv, limit = STRAND_LIMIT) {
  return expandRanges(ids, strandRanges(ids, uv, limit));
}

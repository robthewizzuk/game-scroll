// Internal to WebGPU's procedural sky. The 256² weather map is periodic.
// One byte per cell bounds the red channel anywhere in its 3×3 neighbourhood,
// including across the seam. The atlas packs levels 128², 64², ... 1² side
// by side. The 128² scratch picture is reduced in place at each level.
export function weatherMaxima(rgba) {
  if (!(rgba instanceof Uint8Array) || rgba.length !== 256 * 256 * 4) return null;
  const map = new Uint8Array(256 * 128), cells = new Uint8Array(128 * 128);
  for (let n = 128; n; n >>= 1) {
    const src = n === 128 ? rgba : cells, stride = src === rgba ? 4 : 1, row = 2 * n * stride;
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      const i = 2 * (y * row + x * stride);
      cells[y * n + x] = Math.max(src[i], src[i + stride], src[i + row], src[i + row + stride]);
    }
    // Adjacent 3×3 cells overlap in six places. Carry those two column
    // maxima along the row so the next cell only needs three new bytes.
    for (let y = 0; y < n; y++) {
      const mask = n - 1, a = ((y - 1) & mask) * n, b = y * n, c = ((y + 1) & mask) * n;
      const start = 256 * y + 256 - 2 * n;
      let prev = Math.max(cells[a + mask], cells[b + mask], cells[c + mask]);
      let mid = Math.max(cells[a], cells[b], cells[c]);
      for (let x = 0; x < n; x++) {
        const i = (x + 1) & mask, next = Math.max(cells[a + i], cells[b + i], cells[c + i]);
        map[start + x] = Math.max(prev, mid, next);
        prev = mid; mid = next;
      }
    }
  }
  return map;
}

// The full sunlight integral sums five samples. To reuse the eye ray's
// existing value at zero, replace the first three with samples at 0 and
// M2/M1 weighted to reproduce M0, M1 and M2 of that original discrete rule.
// The two long intervals are untouched. This is an optional approximation.
export const SUN_DEPTH = [[20, 40], [75, 70], [175, 130], [370, 260], [750, 500]];
const moment = k => SUN_DEPTH.slice(0, 3).reduce((s, [x, w]) => s + x ** k * w, 0);
const at = moment(2) / moment(1), weight = moment(1) / at;
export const REUSE_DEPTH = [[0, moment(0) - weight], [at, weight], ...SUN_DEPTH.slice(3)];

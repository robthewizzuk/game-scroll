// The number work of a surface texture set (gs.hd.surface): the height layer turned into a normal map,
// and the roughness layer's smaller copies made rougher where the bumps under them disagree.
// Plain arrays in, plain arrays out, nothing from the page or from three.js, so the same code runs on
// the main thread and in a background worker (job-worker.js). It is four fifths of what a surface
// costs to make, which is why a loading card hands it to a worker (slices.js, jobs.js).
// Kit use only.

/**
 * hd, rd: the height and roughness layers as canvas pixels (RGBA bytes, size x size). Returns
 * { out (the normal map's RGBA bytes), nf (the normals as numbers, 3 a pixel), mips (the roughness
 * layer's smaller copies as RGBA bytes, from size / 2 down to 1; none unless size is a power of two),
 * rd (handed back, so a worker can give its buffer back) }. With pixelsOnly, just { out, mips }.
 */
// When just the maps are needed, two rows of normals and roughness
// suffice. Consume the pair while it is still hot, producing one line of
// the first mip. Use the same Float32 rounding as the full detail path.
export function surfaceMath(hd, rd, size, strength, pixelsOnly = false) {
  const n = size * size, out = new Uint8ClampedArray(n * 4);
  const half = size >> 1, even = (size & (size - 1)) === 0;
  const mip = pixelsOnly && half && even ? makeMip(half) : null;
  const nf = new Float32Array((pixelsOnly ? size * 2 : n) * 3), rough = mip && new Float32Array(size * 2);
  let first = new Float32Array(size), middle = new Float32Array(size), last = new Float32Array(size);
  function readRow(to, row) {
    const start = row * size * 4;
    for (let x = 0; x < size; x++) to[x] = hd[start + x * 4] / 255;
  }
  readRow(first, size - 1); readRow(middle, 0);
  for (let y = 0; y < size; y++) {
    readRow(last, y + 1 < size ? y + 1 : 0);
    const row = y * size, dst = pixelsOnly ? (y & 1) * size : row;
    // The Sobel kernel separates into one vertical weighted sum and
    // one vertical difference per column. Reuse them twice as we scan.
    // The input is Float32 in [0, 1], so the sums remain exact doubles.
    let left = first[size - 1] + 2 * middle[size - 1] + last[size - 1];
    let here = first[0] + 2 * middle[0] + last[0];
    let dl = last[size - 1] - first[size - 1], dc = last[0] - first[0];
    for (let x = 0; x < size; x++) {
      const xr = x + 1 < size ? x + 1 : 0;
      const right = first[xr] + 2 * middle[xr] + last[xr], dr = last[xr] - first[xr];
      const dx = right - left, dy = dl + 2 * dc + dr;
      left = here; here = right; dl = dc; dc = dr;
      let nx = -dx * strength, ny = dy * strength;
      const l = Math.sqrt(nx * nx + ny * ny + 1), nz = 1 / l; nx /= l; ny /= l;
      const j = (dst + x) * 3; nf[j] = nx; nf[j + 1] = ny; nf[j + 2] = nz;
      const i = (row + x) * 4;
      out[i] = (nx * .5 + .5) * 255; out[i + 1] = (ny * .5 + .5) * 255; out[i + 2] = (nz * .5 + .5) * 255; out[i + 3] = 255;
    }
    if (rough) for (let x = 0; x < size; x++) rough[dst + x] = rd[(row + x) * 4 + 1] / 255;
    if (mip && (y & 1)) reduceRow(nf, rough, 0, half, mip, (y >> 1) * half);
    const before = first; first = middle; middle = last; last = before;
  }
  if (!pixelsOnly) return { out, nf, mips: roughMipsMath(rd, nf, size), rd };
  return { out, mips: mip ? smaller(mip.n, mip.r, half, [mip.id]) : even ? [] : null };
}

// Specular anti-aliasing for bumpy surfaces (Toksvig; the way Filament's roughness-prefilter and
// Unreal's normal-map roughness do it). Far away, a texture's smaller copies average many tiny bumps
// into one pixel; a shiny surface then sparkles as the bumps' highlights flick on and off. Here
// each smaller copy of the roughness map is made a little rougher by how much the normals under it
// disagree (the shorter their average, the more they disagree), so the highlight spreads into the
// soft sheen the bumps would really make. three.js already does the same for curved shapes
// (geometry roughness); this adds the bumps. Close up (the full-size copy) nothing changes.
/** The roughness layer's smaller copies (RGBA bytes each, size / 2 down to 1), or null when size isn't a power of two. */
export function roughMipsMath(rd, nf, size) {
  if (size & (size - 1)) return null;   // whole halvings only
  const r = new Float32Array(size * size);
  for (let i = 0; i < r.length; i++) r[i] = rd[i * 4 + 1] / 255;
  return smaller(nf, r, size, []);
}

function smaller(n, r, size, mips) {
  for (let s = size >> 1; s >= 1; s >>= 1) {
    const mip = makeMip(s);
    for (let y = 0; y < s; y++) reduceRow(n, r, 4 * y * s, s, mip, y * s);
    mips.push(mip.id); n = mip.n; r = mip.r;
  }
  return mips;
}

function makeMip(s) {
  return { n: new Float32Array(s * s * 3), r: new Float32Array(s * s), id: new Uint8ClampedArray(s * s * 4) };
}

function reduceRow(n, r, start, s, { n: n2, r: r2, id }, dest) {
  const S = s * 2;
  for (let x = 0; x < s; x++) {
    const a = start + x * 2, a3 = a * 3, b3 = a3 + 3, c3 = (a + S) * 3, d3 = c3 + 3, o = dest + x;
    const nx = (n[a3] + n[b3] + n[c3] + n[d3]) / 4, ny = (n[a3 + 1] + n[b3 + 1] + n[c3 + 1] + n[d3 + 1]) / 4, nz = (n[a3 + 2] + n[b3 + 2] + n[c3 + 2] + n[d3 + 2]) / 4, rr = (r[a] + r[a + 1] + r[a + S] + r[a + S + 1]) / 4;
    n2[o * 3] = nx; n2[o * 3 + 1] = ny; n2[o * 3 + 2] = nz; r2[o] = rr;
    // the averaged normal's length -> how spread the bumps are (von Mises-Fisher), added to the roughness (alpha = r^2)
    const len = Math.min(.9999, Math.sqrt(nx * nx + ny * ny + nz * nz)), kappa = (3 * len - len * len * len) / (1 - len * len), r4 = rr * rr * rr * rr;
    const a2 = Math.min(1, r4 + Math.min(2 / kappa, .18)), v = Math.round(Math.sqrt(Math.sqrt(a2)) * 255), i = o * 4;
    id[i] = id[i + 1] = id[i + 2] = v; id[i + 3] = 255;
  }
}

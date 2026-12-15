// Sparse diffuse transport. A source is the RGB offset of one of at
// most 320 patches, which fits in ten bits. The other 22 store its weight.
// Keep rows contiguous so a relight walks one small buffer in order.
export const MAX_PATCHES = 320;
export const WEIGHT_SCALE = 1 << 22;

export function lightLinks(rows, conserve = false) {
  const ends = new Uint32Array(rows.length);
  let count = 0;
  for (let i = 0; i < rows.length; i++) ends[i] = count += rows[i].length / 2;
  const links = new Int32Array(count);
  let at = 0;
  for (const row of rows) {
    let sum = 0;
    if (conserve) for (let i = 1; i < row.length; i += 2) sum += row[i];
    // Limit feedback around concave corners. Even at 320 neighbours,
    // rounding adds less than .00004 to a row's energy.
    const scale = sum > .98 ? WEIGHT_SCALE * .98 / sum : WEIGHT_SCALE;
    for (let i = 0; i < row.length; i += 2) {
      const w = Math.min(WEIGHT_SCALE - 1, Math.round(row[i + 1] * scale));
      links[at++] = row[i] | (w << 10);
    }
  }
  return { links, ends, bytes: links.byteLength + ends.byteLength };
}

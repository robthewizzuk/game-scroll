// The JavaScript twin of sculpt-core.c's fatan2, hyp2 and hyp3. The host Math implementations
// can round differently across WebViews, CPUs and Node releases. Use these only in the sculptor
// where both paths must agree bit for bit. Keep each multiplication and addition separate.
// Bump when the answers change. Release caches also hash this file (vite.config.js sculptVersions).
export const SCULPT_MATH = 'sculpt-math-1';

// The same fdlibm range reductions, split constants and polynomial as sculpt-core.c.
const HI = [.463647609000806093515, .785398163397448279, .982793723247329054082, 1.570796326794896558];
const LO = [2.26987774529616870924e-17, 3.06161699786838301793e-17, 1.39033110312309984516e-17, 6.12323399573676603587e-17];
const A = [3.33333333333329318027e-1, -1.99999999998764832476e-1, 1.42857142725034663711e-1, -1.11111104054623557880e-1,
  9.09088713343650656196e-2, -7.69187620504482999495e-2, 6.66107313738753120669e-2, -5.83357013379057348645e-2,
  4.97687799461593236017e-2, -3.65315727442169155270e-2, 1.62858201153657823623e-2];
const PI_LO = 1.2246467991473531772e-16;
function atanPositive(x) {
  if (x >= 2 ** 66) return HI[3];
  if (x < 2 ** -27) return x;
  let i = -1;
  if (x >= .4375) {
    if (x < .6875) { i = 0; x = (2 * x - 1) / (2 + x); }
    else if (x < 1.1875) { i = 1; x = (x - 1) / (x + 1); }
    else if (x < 2.4375) { i = 2; x = (x - 1.5) / (1 + 1.5 * x); }
    else { i = 3; x = -1 / x; }
  }
  const z = x * x, w = z * z;
  const s1 = z * (A[0] + w * (A[2] + w * (A[4] + w * (A[6] + w * (A[8] + w * A[10])))));
  const s2 = w * (A[1] + w * (A[3] + w * (A[5] + w * (A[7] + w * A[9]))));
  return i < 0 ? x - x * (s1 + s2) : HI[i] - ((x * (s1 + s2) - LO[i]) - x);
}

// The exponent shortcut in C subtracts the high words before shifting. Keep their fraction
// bits for the boundary at 60. Explicit big-endian reads also work on little-endian CPUs.
const bits = new DataView(new ArrayBuffer(8));
function high(v) { bits.setFloat64(0, v); return bits.getUint32(0) & 0x7fffffff; }
export function sculptAtan2(y, x) {
  if (Number.isNaN(x) || Number.isNaN(y)) return NaN;
  const left = x < 0 || Object.is(x, -0);
  let a;
  if (y === 0) a = left ? Math.PI : 0;
  else if (x === 0) a = HI[3];
  else if (!Number.isFinite(x)) {
    if (Number.isFinite(y)) a = left ? Math.PI : 0;
    else a = left ? 3 * HI[1] : HI[1];
  } else if (!Number.isFinite(y)) a = HI[3];
  else {
    const k = (high(y) - high(x)) >> 20;
    if (k > 60) a = HI[3];
    else {
      a = left && k < -60 ? 0 : atanPositive(Math.abs(y / x));
      if (left) a = Math.PI - (a - PI_LO);
    }
  }
  return y < 0 || Object.is(y, -0) ? -a : a;
}

// Divide by the largest magnitude before squaring. With three terms restore the low bits
// dropped by the first addition when adding the third (Kahan summation, as in hyp3).
export function sculptHypot2(a, b) {
  a = Math.abs(a); b = Math.abs(b);
  if (a === Infinity || b === Infinity) return Infinity;
  const m = Math.max(a, b);
  if (m === 0) return 0;
  a /= m; b /= m;
  return Math.sqrt(a * a + b * b) * m;
}

export function sculptHypot3(a, b, c) {
  a = Math.abs(a); b = Math.abs(b); c = Math.abs(c);
  if (a === Infinity || b === Infinity || c === Infinity) return Infinity;
  const m = Math.max(a, b, c);
  if (m === 0) return 0;
  a /= m; b /= m; c /= m;
  const x = a * a, y = b * b, sum = x + y, correction = (sum - x) - y;
  return Math.sqrt(sum + (c * c - correction)) * m;
}

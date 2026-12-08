// The sculptor's measuring in WebAssembly (field.js): the shapes' signed distances, the grid measured near the surface and the
// surface nets over it. The same sums as field.js's JavaScript, step for step in 64-bit numbers, so the meshes are the same to the
// last bit (scripts/kit-tests/sculpt-core.mjs checks it); only quicker. A shape whose measure is a function of the game's own (a
// `field`, folds, grow) is measured by calling back into JavaScript.
//
// Built by `node scripts/build-wasm.mjs` (clang --target=wasm32) into sculpt-core-wasm.js, the module's bytes as text: there is no
// file to ship. Change this, then build: the kit test fails while the bytes are older than this file.
//
// Shapes are records of numbers (field.js `encode()` writes them, R_* below says where each is). Kit use only.

#define EXPORT __attribute__((visibility("default")))
#define IMPORT(n) __attribute__((import_module("e"), import_name(n)))
typedef double f64;

IMPORT("d") f64 js_d(int fn, f64 x, f64 y, f64 z);   // a shape's measure by its JavaScript function `fn`

// Math.max, Math.min (NaN and -0 as JavaScript has them: WebAssembly's own max and min), abs, sqrt, floor
static inline f64 mx(f64 a, f64 b) { return __builtin_wasm_max_f64(a, b); }
static inline f64 mn(f64 a, f64 b) { return __builtin_wasm_min_f64(a, b); }
static inline f64 ab(f64 a) { return __builtin_fabs(a); }
static inline f64 sq(f64 a) { return __builtin_sqrt(a); }
static inline f64 fl(f64 a) { return __builtin_floor(a); }
static inline f64 cl01(f64 v, f64 a, f64 b) { return v < a ? a : v > b ? b : v; }
static inline f64 sgn(f64 v) { return v > 0 ? 1 : v < 0 ? -1 : v; }
// Math.round: to the nearest whole number, halves up
static inline f64 rnd(f64 x) { f64 r = fl(x); return x - r >= .5 ? r + 1 : r; }
static const f64 PI = 3.141592653589793;

// ---- Math.atan2 as V8 works it out (fdlibm's, as V8 has it: src/base/ieee754.cc), so an angle is the same to the last bit
typedef unsigned int u32; typedef int i32; typedef unsigned long long u64;
static inline u32 hiw(f64 x) { union { f64 f; u64 u; } v = { x }; return (u32)(v.u >> 32); }
static inline u32 low(f64 x) { union { f64 f; u64 u; } v = { x }; return (u32)v.u; }
static const f64 atanhi[] = { 4.63647609000806093515e-01, 7.85398163397448278999e-01, 9.82793723247329054082e-01, 1.57079632679489655800e+00 };
static const f64 atanlo[] = { 2.26987774529616870924e-17, 3.06161699786838301793e-17, 1.39033110312309984516e-17, 6.12323399573676603587e-17 };
static const f64 aT[] = { 3.33333333333329318027e-01, -1.99999999998764832476e-01, 1.42857142725034663711e-01, -1.11111104054623557880e-01,
  9.09088713343650656196e-02, -7.69187620504482999495e-02, 6.66107313738753120669e-02, -5.83357013379057348645e-02,
  4.97687799461593236017e-02, -3.65315727442169155270e-02, 1.62858201153657823623e-02 };
static f64 fatan(f64 x) {
  f64 w, s1, s2, z; i32 ix, hx, id;
  hx = (i32)hiw(x); ix = hx & 0x7fffffff;
  if (ix >= 0x44100000) {   // |x| >= 2^66
    if (ix > 0x7ff00000 || (ix == 0x7ff00000 && low(x) != 0)) return x + x;
    if (hx > 0) return atanhi[3] + *(volatile f64 *)&atanlo[3];
    else return -atanhi[3] - *(volatile f64 *)&atanlo[3];
  }
  if (ix < 0x3fdc0000) {   // |x| < 0.4375
    if (ix < 0x3e400000) return x;   // |x| < 2^-27
    id = -1;
  } else {
    x = ab(x);
    if (ix < 0x3ff30000) {
      if (ix < 0x3fe60000) { id = 0; x = (2.0 * x - 1.0) / (2.0 + x); } else { id = 1; x = (x - 1.0) / (x + 1.0); }
    } else {
      if (ix < 0x40038000) { id = 2; x = (x - 1.5) / (1.0 + 1.5 * x); } else { id = 3; x = -1.0 / x; }
    }
  }
  z = x * x; w = z * z;
  s1 = z * (aT[0] + w * (aT[2] + w * (aT[4] + w * (aT[6] + w * (aT[8] + w * aT[10])))));
  s2 = w * (aT[1] + w * (aT[3] + w * (aT[5] + w * (aT[7] + w * aT[9]))));
  if (id < 0) return x - x * (s1 + s2);
  z = atanhi[id] - ((x * (s1 + s2) - atanlo[id]) - x);
  return (hx < 0) ? -z : z;
}
static f64 fatan2(f64 y, f64 x) {
  static const f64 tiny = 1.0e-300, pi_o_4 = 7.8539816339744827900E-01, pi_o_2 = 1.5707963267948965580E+00, pi = 3.1415926535897931160E+00, pi_lo = 1.2246467991473531772E-16;
  f64 z; i32 k, m, hx, hy, ix, iy; u32 lx, ly;
  hx = (i32)hiw(x); ix = hx & 0x7fffffff; lx = low(x);
  hy = (i32)hiw(y); iy = hy & 0x7fffffff; ly = low(y);
  if (((u32)ix | ((lx | -lx) >> 31)) > 0x7ff00000 || ((u32)iy | ((ly | -ly) >> 31)) > 0x7ff00000) return x + y;   // NaN
  if (((hx - 0x3ff00000) | lx) == 0) return fatan(y);   // x = 1
  m = ((hy >> 31) & 1) | ((hx >> 30) & 2);
  if ((iy | ly) == 0) { switch (m) { case 0: case 1: return y; case 2: return pi + tiny; case 3: return -pi - tiny; } }
  if ((ix | lx) == 0) return (hy < 0) ? -pi_o_2 - tiny : pi_o_2 + tiny;
  if (ix == 0x7ff00000) {
    if (iy == 0x7ff00000) { switch (m) { case 0: return pi_o_4 + tiny; case 1: return -pi_o_4 - tiny; case 2: return 3.0 * pi_o_4 + tiny; case 3: return -3.0 * pi_o_4 - tiny; } }
    else { switch (m) { case 0: return 0.0; case 1: return -0.0; case 2: return pi + tiny; case 3: return -pi - tiny; } }
  }
  if (iy == 0x7ff00000) return (hy < 0) ? -pi_o_2 - tiny : pi_o_2 + tiny;
  k = (iy - ix) >> 20;
  if (k > 60) { z = pi_o_2 + 0.5 * pi_lo; m &= 1; }
  else if (hx < 0 && k < -60) z = 0.0;
  else z = fatan(ab(y / x));
  switch (m) {
    case 0: return z;
    case 1: return -z;
    case 2: return pi - (z - pi_lo);
    default: return (z - pi_lo) - pi;
  }
}
EXPORT f64 atan2_(f64 y, f64 x) { return fatan2(y, x); }   // (for the test)

// ---- field.js's little sums
static inline f64 smin(f64 a, f64 b, f64 k) { if (k <= 0) return a < b ? a : b; f64 h = mx(k - ab(a - b), 0) / k; return mn(a, b) - h * h * k * .25; }
static inline f64 smax(f64 a, f64 b, f64 k) { return -smin(-a, -b, k); }
// ToInt32 of a whole number held as a double (|v| < 2^63)
// JavaScript's ToInt32: the whole part, modulo 2^32 (quick within 2^63, where WebAssembly's saturating conversion is exact; beyond, from the bits)
static inline i32 toi32(f64 v) {
  if (ab(v) < 9223372036854775808.0) return (i32)(long long)v;
  if (v != v || ab(v) == __builtin_inf()) return 0;
  union { f64 f; u64 u; } q = { v }; int e = (int)((q.u >> 52) & 0x7ff) - 1075; u64 m = (q.u & ((1ULL << 52) - 1)) | (1ULL << 52);
  u32 r = e >= 32 ? 0 : (u32)(m << e); return (i32)(q.u >> 63 ? 0u - r : r);
}
static inline f64 hash(f64 x, f64 y, f64 z) {
  i32 h = toi32(x * 374761393.0 + y * 668265263.0 + z * 2147483647.0);
  h = toi32((f64)(h ^ (i32)((u32)h >> 13)) * 1274126177.0);
  return (f64)((u32)(h ^ (i32)((u32)h >> 16))) / 4294967296.0;
}
EXPORT f64 lumps(f64 x, f64 y, f64 z) {
  f64 ix = fl(x), iy = fl(y), iz = fl(z), fx = x - ix, fy = y - iy, fz = z - iz;
  f64 u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy), w = fz * fz * (3 - 2 * fz);
  f64 a = hash(ix, iy, iz), b = hash(ix + 1, iy, iz), c = hash(ix, iy + 1, iz), d = hash(ix + 1, iy + 1, iz);
  f64 e = hash(ix, iy, iz + 1), f = hash(ix + 1, iy, iz + 1), g = hash(ix, iy + 1, iz + 1), h = hash(ix + 1, iy + 1, iz + 1);
  f64 lo = a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v, hi = e + (f - e) * u + (g - e) * v + (e - f - g + h) * u * v;
  return (lo + (hi - lo) * w) * 2 - 1;
}

// ---- a loft (field.js Loft): L[0..4] = y0, y1, inv, n, even; L[5] = where its table of slices is (a byte offset: n x 8 floats)
typedef struct { f64 s[8]; f64 u; i32 a; } Sec;
static inline const float *tab(const f64 *L) { return (const float *)(unsigned long)L[5]; }
static inline void sec(const f64 *L, f64 y, Sec *S) {
  const float *T = tab(L); f64 f = cl01((y - L[0]) * L[2], 0, L[3] - 1.0001); i32 i = (i32)f; f64 u = f - i; i32 a = i * 8;
  for (int c = 0; c < 8; c++) S->s[c] = (f64)T[a + c] + ((f64)T[a + 8 + c] - (f64)T[a + c]) * u;
  S->u = u; S->a = a;
}
static inline f64 lq(const float *T, i32 a, f64 x, f64 z) {
  f64 dz = z - (f64)T[a + 2]; int back = dz < 0; f64 vx = (x - (f64)T[a + 3]) / (f64)T[a], vz = dz / (back ? (f64)T[a + 6] : (f64)T[a + 1]), q_ = back ? (f64)T[a + 7] : (f64)T[a + 4], x2 = vx * vx, z2 = vz * vz; f64 q = sq(x2 + z2);
  if (q_ > 0) q += (sq(sq(x2 * x2 + z2 * z2)) - q) * q_;
  return q;
}
static f64 wall(const f64 *L, const Sec *S, f64 x, f64 z) {
  const f64 *s = S->s;
  f64 dz = z - s[2]; int back = dz < 0; f64 bz = back ? s[6] : s[1], vx = (x - s[3]) / s[0], vz = dz / bz, q_ = back ? s[7] : s[4], x2 = vx * vx, z2 = vz * vz; f64 q = sq(x2 + z2);
  if (q_ > 0) q += (sq(sq(x2 * x2 + z2 * z2)) - q) * q_;
  if (L[4] != 0) return (q - 1) * mn(s[0], s[1]) * s[5];
  f64 g = sq(x2 / (s[0] * s[0]) + z2 / (bz * bz)); if (g < 1e-9) return -mn(s[0], bz);
  const float *T = tab(L); i32 a = S->a, n = (i32)L[3]; f64 u = S->u, gq = g / q, q1 = lq(T, a, x, z), q2 = lq(T, a + 8, x, z);
  f64 qy = (u < .5 ? (.5 - u) * (q1 - lq(T, a - 8 > 0 ? a - 8 : 0, x, z)) + (.5 + u) * (q2 - q1) : (1.5 - u) * (q2 - q1) + (u - .5) * (lq(T, a + 16 < n * 8 - 8 ? a + 16 : n * 8 - 8, x, z) - q2)) * L[2];
  return (q - 1) / sq(gq * gq + mn(qy * qy, 6.25 * gq * gq));
}
static inline f64 loftd(const f64 *L, f64 x, f64 y, f64 z) {
  Sec S; sec(L, y, &S); f64 dr = wall(L, &S, x, z), dy = mx(L[0] - y, y - L[1]);
  return dy <= 0 ? mx(dr, dy) : dr > 0 ? sq(dr * dr + dy * dy) : dy;
}

// ---- a shape's record (doubles)
enum { R_TYPE, R_FN, R_K, R_CUT, R_MIR, R_FLIP, R_BL, R_BH = 9, R_SP = 12, R_SPAT, R_SPR = 16, R_SHELL = 25, R_NCLIP, R_CLIPS, R_LH, R_LQ, R_WOB, R_FULL, R_FNF, R_I, R_MK, R_FNM, R_OUT, R_SLOT, R_OVER, R_P = 40 };
enum { T_JS, T_SPHERE, T_ELLIPSOID, T_BOX, T_TAPER, T_ROD, T_TORUS, T_LOFT, T_BAND, T_PATCH, T_HAIR, T_NECK };
static inline const f64 *loftOf(const f64 *r) { return (const f64 *)(unsigned long)r[R_P]; }

// the band's and the patch's outlines (in the kind's own space)
static f64 bandm(const f64 *r, f64 x, f64 y, f64 z) {
  const f64 *P = r + R_P; f64 m = ab(y - P[2]) - P[3];
  if (P[5] != 0) { Sec S; sec(loftOf(r), y, &S); f64 a = fatan2(x - S.s[3], z - S.s[2]); f64 da = a - P[6]; da -= rnd(da / (2 * PI)) * 2 * PI; m = mx(m, (ab(da) - P[7]) * sq(S.s[0] * S.s[1])); }
  return m;
}
static f64 patchm(const f64 *r, f64 x, f64 y, f64 z) {
  const f64 *P = r + R_P; Sec S; sec(loftOf(r), y, &S);
  f64 a = fatan2(x - S.s[3], z - S.s[2]); f64 da = a - P[2]; da -= rnd(da / (2 * PI)) * 2 * PI;
  f64 u0 = da * sq(S.s[0] * S.s[1]), v0 = y - P[3], q0 = u0 * P[9] + v0 * P[10], q1 = -u0 * P[10] + v0 * P[9];
  f64 u = ab(q0) - P[4] + P[7], v = ab(q1) - P[5] + P[7], ux = mx(u, 0), vx = mx(v, 0);
  return sq(ux * ux + vx * vx) + mn(mx(u, v), 0) - P[7];
}
// ---- hair grown out of a head (human-head.js hairShape and outside(), the same sums): its record's numbers are
// [shapes, crown, y0, z0, th top, th sides, soft, where the hairline's table is, the head's shapes' records...]; the table:
// [z0, y0, R, STEP, n, Q (n + 1 pairs), HL (n), HH (n)]
EXPORT f64 dfull(const f64 *r, f64 x, f64 y, f64 z);
static inline f64 ss(f64 a, f64 b, f64 x) { f64 t = mx(0, mn(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); }
// Math.hypot of two as V8 has it (builtins/math.tq): each over the larger, their squares summed with Kahan's correction
static f64 hyp2(f64 a, f64 b) {
  a = ab(a); b = ab(b);
  f64 m = 0; int nan = 0;
  if (a != a) nan = 1; else if (a > m) m = a;
  if (b != b) nan = 1; else if (b > m) m = b;
  if (m == __builtin_inf()) return m;
  if (nan) return __builtin_nan("");
  if (m == 0) return 0;
  f64 sum = 0, c = 0, n, t, p;
  n = a / m; t = n * n - c; p = sum + t; c = (p - sum) - t; sum = p;
  n = b / m; t = n * n - c; p = sum + t; c = (p - sum) - t; sum = p;
  return sq(sum) * m;
}
static f64 hyp3(f64 a, f64 b, f64 c) {
  a = ab(a); b = ab(b); c = ab(c);
  f64 m = 0; int nan = 0;
  if (a != a) nan = 1; else if (a > m) m = a;
  if (b != b) nan = 1; else if (b > m) m = b;
  if (c != c) nan = 1; else if (c > m) m = c;
  if (m == __builtin_inf()) return m;
  if (nan) return __builtin_nan("");
  if (m == 0) return 0;
  f64 sum = 0, k = 0, n, t, p;
  n = a / m; t = n * n - k; p = sum + t; k = (p - sum) - t; sum = p;
  n = b / m; t = n * n - k; p = sum + t; k = (p - sum) - t; sum = p;
  n = c / m; t = n * n - k; p = sum + t; k = (p - sum) - t; sum = p;
  return sq(sum) * m;
}
// ---- the skin where the neck goes down into a top (human-head.js, the field after `const top`, and human-body.js neckOpening(), the
// same sums): [the top's loft, EGG x, y, z]
static f64 neck(const f64 *r, f64 x, f64 y, f64 z) {
  const f64 *P = r + R_P, *G = P + 1;
  f64 u = x / G[0], v = (y - 1.545) / G[1], w = (z - .004) / G[2], k = hyp3(u, v, w); if (k == 0 || k != k) k = 1e-9;
  f64 e = smax((k - 1) * k / hyp3(u / G[0], v / G[1], w / G[2]), (1.513 - .4 * (z + .08) - y) * .93, .008);
  return smax(mx(loftd(loftOf(r), x, y, z) + .0022 * ss(-.006, -.001, e), e - .005), y - 1.546, .012);
}
EXPORT f64 hypot2_(f64 a, f64 b) { return hyp2(a, b); }   // (for the test)
EXPORT f64 hypot3_(f64 a, f64 b, f64 c) { return hyp3(a, b, c); }
static inline const f64 *recAt(f64 v) { return (const f64 *)(unsigned long)v; }
// how far outside the hairline a point is (human-head.js outside())
static f64 hairline(const f64 *T, f64 x, f64 y, f64 z) {
  f64 z0 = T[0], y0 = T[1], R = T[2], STEP = T[3]; int n = (int)T[4]; const f64 *Q = T + 5, *HL = Q + 2 * (n + 1), *HH = HL + n;
  f64 deg = fatan2(ab(x), z - z0) * 180 / PI, h = y - y0, s = deg * R; int j = (int)mn(n - 1, fl(deg / STEP)), i0 = j - 16 > 0 ? j - 16 : 0, i1 = j + 17 < n ? j + 17 : n; f64 best = 9e-4;
  f64 off = mx(h - HH[j], HL[j] - h), lim = 1 + 1e-9;
  const f64 *a = Q + 2 * j, *b = a + 2;
  if (off > 0 && off * off > best * lim) return h > a[1] + (b[1] - a[1]) * (s - a[0]) / (b[0] - a[0]) ? -sq(best) : sq(best);
  #define SEG(i) { const f64 *A = Q + 2 * (i), *B = A + 2; f64 ex = B[0] - A[0], ey = B[1] - A[1], t = mx(0, mn(1, ((s - A[0]) * ex + (h - A[1]) * ey) / (ex * ex + ey * ey))), dx = s - A[0] - ex * t, dy = h - A[1] - ey * t, q = dx * dx + dy * dy; if (q < best) best = q; }
  for (int i = j; i >= i0; i--) { f64 g = s - Q[2 * (i + 1)]; if (g > 0 && g * g > best * lim) break; SEG(i) }
  for (int i = j + 1; i < i1; i++) { f64 g = Q[2 * i] - s; if (g > 0 && g * g > best * lim) break; SEG(i) }
  #undef SEG
  return h > a[1] + (b[1] - a[1]) * (s - a[0]) / (b[0] - a[0]) ? -sq(best) : sq(best);
}
// what the hair grows out of: the head's shapes melted, and over the top of the head the crown's alone
static f64 hairBase(const f64 *P, f64 x, f64 y, f64 z) {
  int nb = (int)P[0]; const f64 *B = P + 8, *crown = recAt(B[(int)P[1]]); f64 w = ss(.035, .06, y - P[2]);
  if (w >= 1) return dfull(crown, x, y, z);
  f64 d = 1e9; for (int i = 0; i < nb; i++) { const f64 *s = recAt(B[i]); d = smin(d, dfull(s, x, y, z), s[R_K]); }
  return w <= 0 ? d : dfull(crown, x, y, z) * w + d * (1 - w);
}
static f64 hair(const f64 *r, f64 x, f64 y, f64 z) {
  const f64 *P = r + R_P; f64 y0 = P[2], z0 = P[3], th0 = P[4], th1 = P[5]; int soft = P[6] != 0;
  f64 d = hairBase(P, x, y, z); if (d > .04 || d < -.02) return d + .004;
  f64 e = hairline(r + (int)P[7], x, y, z); if (e > .012) return mx(e, d + .004);
  f64 hy = y - y0, top = ss(-.01, .1, hy), tk = ss(.05, .09, hy), deg = fatan2(ab(x), z - z0) * 180 / PI, inn = ss(0, soft ? -.025 : -.02, e);
  f64 lock = (tk * (lumps(deg * .4, 3.1, 5.5) * .0019 + lumps(deg * .14, 6.1, 2.2) * .0015) * ss(.012, .045, hyp2(x, z - z0)) + (1 - tk) * lumps(deg * .45, y * 12, 7.5) * .0011);
  f64 T0 = (th1 + (th0 - th1) * top) * (1 - .4 * ss(-.02, -.06, hy)), T = T0 * inn + (soft ? .0006 : mx(.45 * T0, mn(T0, .0032))) * (1 - inn) + lock * (.3 + .7 * inn) * mn(1, th0 / .008);
  return smax(d - T, e, .0035);
}
// the kind's own measure, at a point in its own space
static f64 kind(const f64 *r, f64 x, f64 y, f64 z) {
  const f64 *P = r + R_P;
  switch ((int)r[R_TYPE]) {
    case T_SPHERE: { x -= P[0]; y -= P[1]; z -= P[2]; return sq(x * x + y * y + z * z) - P[3]; }
    case T_ELLIPSOID: {
      x -= P[0]; y -= P[1]; z -= P[2]; const f64 *R = P + 3; f64 ix = P[12], iy = P[13], iz = P[14];
      f64 X = (R[0] * x + R[1] * y + R[2] * z) * ix, Y = (R[3] * x + R[4] * y + R[5] * z) * iy, Z = (R[6] * x + R[7] * y + R[8] * z) * iz;
      f64 k0 = sq(X * X + Y * Y + Z * Z), k1 = sq(X * X * ix * ix + Y * Y * iy * iy + Z * Z * iz * iz);
      return k1 < 1e-6 ? -P[15] : k0 * (k0 - 1) / k1;
    }
    case T_BOX: {
      x -= P[0]; y -= P[1]; z -= P[2]; const f64 *R = P + 3;
      f64 qx = ab(R[0] * x + R[1] * y + R[2] * z) - P[12], qy = ab(R[3] * x + R[4] * y + R[5] * z) - P[13], qz = ab(R[6] * x + R[7] * y + R[8] * z) - P[14];
      f64 ox = mx(qx, 0), oy = mx(qy, 0), oz = mx(qz, 0);
      return sq(ox * ox + oy * oy + oz * oz) + mn(mx(mx(qx, qy), qz), 0) - P[15];
    }
    case T_TAPER: {   // a, b - a, l2, rr, a2, il2, sg, r1, r2
      f64 px = x - P[0], py = y - P[1], pz = z - P[2], bx = P[3], by = P[4], bz = P[5], l2 = P[6], rr = P[7], a2 = P[8], il2 = P[9], sg = P[10], r1 = P[11], r2 = P[12];
      f64 yy = px * bx + py * by + pz * bz, zz = yy - l2;
      f64 qx = px * l2 - bx * yy, qy = py * l2 - by * yy, qz = pz * l2 - bz * yy, x2 = qx * qx + qy * qy + qz * qz, y2 = yy * yy * l2, z2 = zz * zz * l2, k = sg * rr * rr * x2;
      if (sgn(zz) * a2 * z2 > k) return sq(x2 + z2) * il2 - r2;
      if (sgn(yy) * a2 * y2 < k) return sq(x2 + y2) * il2 - r1;
      return (sq(x2 * a2 * il2) + yy * rr) * il2 - r1;
    }
    case T_ROD: {   // a, u, L, r, round
      f64 px = x - P[0], py = y - P[1], pz = z - P[2], ux = P[3], uy = P[4], uz = P[5], L = P[6], rr = P[7], ro = P[8], t = px * ux + py * uy + pz * uz, qx = px - ux * t, qy = py - uy * t, qz = pz - uz * t;
      f64 dr = sq(qx * qx + qy * qy + qz * qz) - rr + ro, dy = ab(t - L / 2) - L / 2 + ro, a = mx(dr, 0), b = mx(dy, 0);
      return mn(mx(dr, dy), 0) + sq(a * a + b * b) - ro;
    }
    case T_TORUS: {
      x -= P[0]; y -= P[1]; z -= P[2]; const f64 *R = P + 3;
      f64 X = R[0] * x + R[1] * y + R[2] * z, Y = R[3] * x + R[4] * y + R[5] * z, Z = R[6] * x + R[7] * y + R[8] * z, q = sq(X * X + Z * Z) - P[12];
      return sq(q * q + Y * Y) - P[13];
    }
    case T_LOFT: { f64 d = loftd(loftOf(r), x, y, z); return P[1] != 0 ? d - P[1] : d; }
    case T_BAND: { Sec S; const f64 *L = loftOf(r); sec(L, y, &S); return smax(wall(L, &S, x, z) - P[1], bandm(r, x, y, z), P[4]); }
    case T_PATCH: { Sec S; const f64 *L = loftOf(r); sec(L, y, &S); return smax(wall(L, &S, x, z) - P[6], patchm(r, x, y, z), P[8]); }
    case T_HAIR: return hair(r, x, y, z);
    case T_NECK: return neck(r, x, y, z);
  }
  return 1e9;
}
// the kind's measure with its lumps (field.js ready(): only near its surface)
static inline f64 kindFull(const f64 *r, f64 x, f64 y, f64 z) {
  f64 v = kind(r, x, y, z), wob = r[R_WOB];
  if (v > -wob * 3 && v < wob * 4) { f64 h = r[R_LH], q = r[R_LQ]; if (h != 0) v -= h * lumps(x * q, y * q + 7.3, z * q); }
  return v;
}
// field.js ready()'s wrap: space, shell, clips, side (mirror or flip); `full` with lumps
static f64 measure(const f64 *r, f64 x, f64 y, f64 z, int full) {
  if (r[R_MIR] != 0) { if (x < 0) x = -x; } else if (r[R_FLIP] != 0) x = -x;
  f64 kx = x, ky = y, kz = z;
  if (r[R_SP] != 0) {
    const f64 *R = r + R_SPR; f64 px = r[R_SPAT], py = r[R_SPAT + 1], pz = r[R_SPAT + 2], dx = x - px, dy = y - py, dz = z - pz;
    kx = px + R[0] * dx + R[1] * dy + R[2] * dz; ky = py + R[3] * dx + R[4] * dy + R[5] * dz; kz = pz + R[6] * dx + R[7] * dy + R[8] * dz;
  }
  f64 d = full ? kindFull(r, kx, ky, kz) : kind(r, kx, ky, kz);
  if (r[R_SHELL] != 0) { f64 t = r[R_SHELL]; d = ab(d + t) - t; }
  int nc = (int)r[R_NCLIP]; const f64 *C = r + (int)r[R_CLIPS];
  for (int i = 0; i < nc; i++, C += 5) d = smax(d, C[3] - (C[0] * x + C[1] * y + C[2] * z), C[4]);
  return d;
}
// a shape's smooth measure (d0), its measure with lumps and folds (d), and its outline (m), as field.js ready() gives them
EXPORT f64 d0(const f64 *r, f64 x, f64 y, f64 z) { return r[R_TYPE] == T_JS ? js_d((int)r[R_FN], x, y, z) : measure(r, x, y, z, 0); }
EXPORT f64 dfull(const f64 *r, f64 x, f64 y, f64 z) { return r[R_FULL] == 0 ? js_d((int)r[R_FNF], x, y, z) : measure(r, x, y, z, 1); }
EXPORT f64 mo(const f64 *r, f64 x, f64 y, f64 z) {
  if (r[R_MIR] != 0) { if (x < 0) x = -x; } else if (r[R_FLIP] != 0) x = -x;
  if (r[R_SP] != 0) {
    const f64 *R = r + R_SPR; f64 px = r[R_SPAT], py = r[R_SPAT + 1], pz = r[R_SPAT + 2], dx = x - px, dy = y - py, dz = z - pz;
    f64 kx = px + R[0] * dx + R[1] * dy + R[2] * dz, ky = py + R[3] * dx + R[4] * dy + R[5] * dz, kz = pz + R[6] * dx + R[7] * dy + R[8] * dz; x = kx; y = ky; z = kz;
  }
  int t = (int)r[R_TYPE]; return t == T_BAND ? bandm(r, x, y, z) : t == T_HAIR ? hairline(r + (int)r[R_P + 7], x, y, z) : patchm(r, x, y, z);
}
static inline f64 boxGap(const f64 *r, f64 x, f64 y, f64 z) {
  if (r[R_MIR] != 0 && x < 0) x = -x;
  f64 a = mx(mx(r[R_BL] - x, x - r[R_BH]), 0), b = mx(mx(r[R_BL + 1] - y, y - r[R_BH + 1]), 0), c = mx(mx(r[R_BL + 2] - z, z - r[R_BH + 2]), 0);
  return ((a != 0 && a == a) || (b != 0 && b == b) || (c != 0 && c == c)) ? sq(a * a + b * b + c * c) : 0;   // (JavaScript's a || b || c: 0 and NaN are no)
}
EXPORT f64 gap(const f64 *r, f64 x, f64 y, f64 z) { return boxGap(r, x, y, z); }

// ---- memory: a heap that only grows, and is let go of all at once back to a mark
extern unsigned char __heap_base;
static unsigned long top = 0;
EXPORT unsigned long mark(void) { if (!top) top = (unsigned long)&__heap_base; return top; }
EXPORT void release(unsigned long m) { top = m; }
EXPORT void *alloc(unsigned long n) {
  mark(); unsigned long p = (top + 15) & ~15UL; top = p + n;
  unsigned long need = (top + 65535) >> 16, have = __builtin_wasm_memory_size(0);
  if (need > have && __builtin_wasm_memory_grow(0, need - have) < 0) return 0;
  return (void *)p;
}

// ---- the grid measured near the surface (field.js mesh(), its first part): S the solid shapes' records (pointers), their count;
// lo the grid's corner (already moved out by the pad), B cells a block, bx by bz blocks, cell, skip, thr. Writes F (nx ny nz
// floats), the near blocks (i j k each) and each block's list of shapes (indices into S: start, count), into memory it allocates;
// out: [F, near, nNear (as triples), lists, listData]
static inline f64 measure0(const f64 *const *S, const int *l, int n, f64 x, f64 y, f64 z) {
  f64 d = 1e9;
  for (int j = 0; j < n; j++) { const f64 *s = S[l[j]]; f64 e = d0(s, x, y, z); d = s[R_CUT] != 0 ? smax(d, -e, s[R_K]) : smin(d, e, s[R_K]); }
  return d;
}
// (k0, k1: only the blocks of these layers are measured, into F from layer k0's first row on: a part of the grid for one of
// several workers, the same numbers as the whole one's; out[5]: how many numbers the lists of shapes take)
EXPORT void grid(const f64 *const *S, int ns, f64 lx, f64 ly, f64 lz, int B, int bx, int by, int bz, f64 cell, f64 skip, f64 thr, int k0, int k1, unsigned long *out) {
  f64 bs = B * cell; int nx = bx * B + 1, ny = by * B + 1, nz = bz * B + 1, gx1 = bx + 1, gy1 = by + 1;
  int zo = k0 * B, zc = (k1 == bz ? nz : k1 * B) - zo;
  float *G = alloc(sizeof(float) * gx1 * gy1 * (bz + 1));   // (32-bit, as field.js keeps it)
  float *F = alloc(sizeof(float) * (unsigned long)nx * ny * (zc > 0 ? zc : 1));
  int nblk = bx * by * bz; int *near = alloc(sizeof(int) * 3 * (nblk ? nblk : 1)), nn = 0; int *lists = alloc(sizeof(int) * 2 * (nblk ? nblk : 1));
  int cap = nblk * 4 + 64, used = 0; int *ld = alloc(sizeof(int) * cap);
  int *all = alloc(sizeof(int) * (ns + 1)); for (int j = 0; j < ns; j++) all[j] = j;
  // the coarse grid: every shape, skipping those too far to matter (only its layers the blocks measured here stand between)
  for (int k = k0, q = k0 * gx1 * gy1; k <= k1 && k <= bz; k++) for (int j = 0; j <= by; j++) for (int i = 0; i <= bx; i++, q++) {
    f64 x = lx + i * bs, y = ly + j * bs, z = lz + k * bs, d = 1e9;
    for (int n = 0; n < ns; n++) {
      const f64 *s = S[n]; f64 g = boxGap(s, x, y, z), sk = s[R_K]; int cut = s[R_CUT] != 0;
      if (cut ? d + g >= sk : g >= d + sk) continue;
      f64 e = d0(s, x, y, z); d = cut ? smax(d, -e, sk) : smin(d, e, sk);
    }
    G[q] = (float)d;
  }
  for (int k = k0, q = k0 * bx * by; k < k1; k++) for (int j = 0; j < by; j++) for (int i = 0; i < bx; i++, q++) {
    f64 x0 = lx + i * bs, y0 = ly + j * bs, z0 = lz + k * bs;
    if (used + ns > cap) { int c2 = cap * 2 + ns; int *l2 = alloc(sizeof(int) * c2); for (int t = 0; t < used; t++) l2[t] = ld[t]; ld = l2; cap = c2; }
    int *l = ld + used, cnt = 0;
    for (int n = 0; n < ns; n++) {
      const f64 *s = S[n]; f64 ax0 = x0, ax1 = x0 + bs;
      if (s[R_MIR] != 0) { if (ax0 < 0 && ax1 > 0) { ax1 = mx(-ax0, ax1); ax0 = 0; } else if (ax1 <= 0) { f64 t = -ax1; ax1 = -ax0; ax0 = t; } }
      f64 a = mx(mx(s[R_BL] - ax1, ax0 - s[R_BH]), 0), b = mx(mx(s[R_BL + 1] - y0 - bs, y0 - s[R_BH + 1]), 0), c = mx(mx(s[R_BL + 2] - z0 - bs, z0 - s[R_BH + 2]), 0), t = thr + s[R_K];
      if (a * a + b * b + c * c < t * t) l[cnt++] = n;
    }
    lists[q * 2] = used; lists[q * 2 + 1] = cnt; used += cnt;
    f64 mid = cnt ? measure0(S, l, cnt, x0 + bs / 2, y0 + bs / 2, z0 + bs / 2) : 1e3; int far = ab(mid) > skip;
    int ie = i == bx - 1 ? B : B - 1, je = j == by - 1 ? B : B - 1, ke = k == bz - 1 ? B : B - 1;
    if (!far) {
      near[nn * 3] = i; near[nn * 3 + 1] = j; near[nn * 3 + 2] = k; nn++;
      for (int c = 0; c <= ke; c++) for (int b = 0; b <= je; b++) { long at = i * B + (long)nx * (j * B + b + (long)ny * (k * B + c - zo)); for (int a = 0; a <= ie; a++, at++) F[at] = (float)measure0(S, l, cnt, x0 + a * cell, y0 + b * cell, z0 + c * cell); }
    } else {
      int g = i + gx1 * (j + gy1 * k), h = g + gx1 * gy1; f64 g0 = G[g], g1 = G[g + 1], g2 = G[g + gx1], g3 = G[g + gx1 + 1], g4 = G[h], g5 = G[h + 1], g6 = G[h + gx1], g7 = G[h + gx1 + 1];
      for (int c = 0; c <= ke; c++) { f64 w = (f64)c / B; for (int b = 0; b <= je; b++) {
        f64 v = (f64)b / B, p0 = g0 + (g2 - g0) * v + (g4 - g0 + (g6 - g4 - g2 + g0) * v) * w, p1 = g1 + (g3 - g1) * v + (g5 - g1 + (g7 - g5 - g3 + g1) * v) * w;
        long at = i * B + (long)nx * (j * B + b + (long)ny * (k * B + c - zo)); for (int a = 0; a <= ie; a++, at++) F[at] = (float)(p0 + (p1 - p0) * a / B);
      } }
    }
  }
  out[0] = (unsigned long)F; out[1] = (unsigned long)near; out[2] = nn; out[3] = (unsigned long)lists; out[4] = (unsigned long)ld; out[5] = used;
}
// ---- the measure at a point with one block's list (field.js mesh()'s measure0 and measure): for the work after the grid
EXPORT f64 listd(const f64 *const *S, const int *l, int n, f64 x, f64 y, f64 z, int full) {
  f64 d = 1e9;
  for (int j = 0; j < n; j++) { const f64 *s = S[l[j]]; f64 e = full ? dfull(s, x, y, z) : d0(s, x, y, z); d = s[R_CUT] != 0 ? smax(d, -e, s[R_K]) : smin(d, e, s[R_K]); }
  return d;
}

// ---- surface nets over the near blocks (field.js nets()): out [P, Q, n, I, ni]
static const int EA[12] = { 0, 2, 4, 6, 0, 1, 4, 5, 0, 1, 2, 3 }, EB[12] = { 1, 3, 5, 7, 2, 3, 6, 7, 4, 5, 6, 7 };
EXPORT void nets(const float *F, int nx, int ny, int nz, const int *nearB, int nNear, int B, f64 lx, f64 ly, f64 lz, f64 cell, unsigned long *out) {
  long nxy = (long)nx * ny; int cnx = nx - 1, cny = ny - 1; long cnxy = (long)cnx * cny;
  int *idx = alloc(sizeof(int) * cnxy * (nz - 1)); for (long i = 0, e = cnxy * (nz - 1); i < e; i++) idx[i] = 0;
  int cap = nNear * B * B * B; if (cap < 16) cap = 16;
  float *P = alloc(sizeof(float) * 3 * cap), *Q = alloc(sizeof(float) * 3 * cap); u32 *cellOf = alloc(sizeof(u32) * cap); unsigned char *maskOf = alloc(cap);
  int n = 0; f64 V[8];
  for (int q = 0; q < nNear; q++) for (int c = 0; c < B; c++) for (int b = 0; b < B; b++) for (int a = 0; a < B; a++) {
    int x = nearB[q * 3] * B + a, y = nearB[q * 3 + 1] * B + b, z = nearB[q * 3 + 2] * B + c; long p = x + nx * (y + (long)ny * z);
    f64 v0 = F[p], v1 = F[p + 1], v2 = F[p + nx], v3 = F[p + nx + 1], v4 = F[p + nxy], v5 = F[p + nxy + 1], v6 = F[p + nxy + nx], v7 = F[p + nxy + nx + 1];
    int mask = (v0 < 0 ? 1 : 0) | (v1 < 0 ? 2 : 0) | (v2 < 0 ? 4 : 0) | (v3 < 0 ? 8 : 0) | (v4 < 0 ? 16 : 0) | (v5 < 0 ? 32 : 0) | (v6 < 0 ? 64 : 0) | (v7 < 0 ? 128 : 0);
    if (mask == 0 || mask == 255) continue;
    V[0] = v0; V[1] = v1; V[2] = v2; V[3] = v3; V[4] = v4; V[5] = v5; V[6] = v6; V[7] = v7;
    f64 sx = 0, sy = 0, sz = 0; int cnt = 0;
    for (int e = 0; e < 12; e++) {
      int i0 = EA[e], i1 = EB[e]; if (((mask >> i0) & 1) == ((mask >> i1) & 1)) continue;
      f64 t = V[i0] / (V[i0] - V[i1]); int ax = i0 & 1, ay = (i0 >> 1) & 1, az = i0 >> 2;
      sx += ax + ((i1 & 1) - ax) * t; sy += ay + (((i1 >> 1) & 1) - ay) * t; sz += az + ((i1 >> 2) - az) * t; cnt++;
    }
    P[n * 3] = (float)(lx + (x + sx / cnt) * cell); P[n * 3 + 1] = (float)(ly + (y + sy / cnt) * cell); P[n * 3 + 2] = (float)(lz + (z + sz / cnt) * cell);
    f64 qx = v1 + v3 + v5 + v7 - v0 - v2 - v4 - v6, qy = v2 + v3 + v6 + v7 - v0 - v1 - v4 - v5, qz = v4 + v5 + v6 + v7 - v0 - v1 - v2 - v3, ql = sq(qx * qx + qy * qy + qz * qz); if (ql == 0 || ql != ql) ql = 1;   // (JavaScript's `|| 1`)
    Q[n * 3] = (float)(qx / ql); Q[n * 3 + 1] = (float)(qy / ql); Q[n * 3 + 2] = (float)(qz / ql);
    long m = x + cnx * (y + (long)cny * z); cellOf[n] = (u32)m; maskOf[n] = (unsigned char)mask; idx[m] = ++n;
  }
  u32 *I = alloc(sizeof(u32) * 9 * (n ? n : 1)); int ni = 0;
  for (int v = 0; v < n; v++) {
    long m = cellOf[v]; int mask = maskOf[v], x = (int)(m % cnx), y = (int)((m / cnx) % cny), z = (int)(m / cnxy), in0 = mask & 1;
    for (int ax = 0; ax < 3; ax++) {
      int b, c, d;
      if (ax == 0) { if (((mask >> 1) & 1) == in0 || y == 0 || z == 0) continue; b = idx[m - cnx] - 1; c = idx[m - cnx - cnxy] - 1; d = idx[m - cnxy] - 1; }
      else if (ax == 1) { if (((mask >> 2) & 1) == in0 || x == 0 || z == 0) continue; b = idx[m - cnxy] - 1; c = idx[m - cnxy - 1] - 1; d = idx[m - 1] - 1; }
      else { if (((mask >> 4) & 1) == in0 || x == 0 || y == 0) continue; b = idx[m - 1] - 1; c = idx[m - 1 - cnx] - 1; d = idx[m - cnx] - 1; }
      if (b < 0 || c < 0 || d < 0) continue; if (!in0) { int t = b; b = d; d = t; }
      int a = v;
      f64 e0 = (f64)P[a * 3] - P[c * 3], e1 = (f64)P[a * 3 + 1] - P[c * 3 + 1], e2 = (f64)P[a * 3 + 2] - P[c * 3 + 2], ac = e0 * e0 + e1 * e1 + e2 * e2;
      f64 f0 = (f64)P[b * 3] - P[d * 3], f1 = (f64)P[b * 3 + 1] - P[d * 3 + 1], f2 = (f64)P[b * 3 + 2] - P[d * 3 + 2], bd = f0 * f0 + f1 * f1 + f2 * f2;
      if (ac <= bd) { I[ni++] = a; I[ni++] = b; I[ni++] = c; I[ni++] = a; I[ni++] = c; I[ni++] = d; } else { I[ni++] = a; I[ni++] = b; I[ni++] = d; I[ni++] = b; I[ni++] = c; I[ni++] = d; }
    }
  }
  out[0] = (unsigned long)P; out[1] = (unsigned long)Q; out[2] = n; out[3] = (unsigned long)I; out[4] = ni;
}

// ---- a closed triangle mesh as a distance field (human-gnm.js meshField(), its grids): the nearest point of a triangle (Ericson), the
// coarse grid with each node's nearest surface point, the sides of the nodes further out, the sweeps, and the fine grid's bricks near
// the surface. V (points), I (triangles), and the face, corner and edge normals (FN, VN, TE) as meshField works them out; g: [lo x y z,
// coarse, cx, cy, cz, cell, fx, fy, fz, bx, by, bz, band]. out: [CG (cx*cy*cz floats), table (bricks: ints), pool (512 floats a brick), used]
static f64 cq[4];
static void closest(f64 px, f64 py, f64 pz, f64 ax, f64 ay, f64 az, f64 bx, f64 by, f64 bz, f64 cx, f64 cy, f64 cz) {
  f64 abx = bx - ax, aby = by - ay, abz = bz - az, acx = cx - ax, acy = cy - ay, acz = cz - az;
  f64 apx = px - ax, apy = py - ay, apz = pz - az;
  f64 d1 = abx * apx + aby * apy + abz * apz, d2 = acx * apx + acy * apy + acz * apz;
  if (d1 <= 0 && d2 <= 0) { cq[0] = ax; cq[1] = ay; cq[2] = az; cq[3] = 4; return; }
  f64 bpx = px - bx, bpy = py - by, bpz = pz - bz, d3 = abx * bpx + aby * bpy + abz * bpz, d4 = acx * bpx + acy * bpy + acz * bpz;
  if (d3 >= 0 && d4 <= d3) { cq[0] = bx; cq[1] = by; cq[2] = bz; cq[3] = 5; return; }
  f64 vc = d1 * d4 - d3 * d2;
  if (vc <= 0 && d1 >= 0 && d3 <= 0) { f64 v = d1 / (d1 - d3); cq[0] = ax + v * abx; cq[1] = ay + v * aby; cq[2] = az + v * abz; cq[3] = 1; return; }
  f64 cpx = px - cx, cpy = py - cy, cpz = pz - cz, d5 = abx * cpx + aby * cpy + abz * cpz, d6 = acx * cpx + acy * cpy + acz * cpz;
  if (d6 >= 0 && d5 <= d6) { cq[0] = cx; cq[1] = cy; cq[2] = cz; cq[3] = 6; return; }
  f64 vb = d5 * d2 - d1 * d6;
  if (vb <= 0 && d2 >= 0 && d6 <= 0) { f64 w = d2 / (d2 - d6); cq[0] = ax + w * acx; cq[1] = ay + w * acy; cq[2] = az + w * acz; cq[3] = 3; return; }
  f64 va = d3 * d6 - d5 * d4;
  if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) { f64 w = (d4 - d3) / ((d4 - d3) + (d5 - d6)); cq[0] = bx + w * (cx - bx); cq[1] = by + w * (cy - by); cq[2] = bz + w * (cz - bz); cq[3] = 2; return; }
  f64 den = 1 / (va + vb + vc), v = vb * den, w = vc * den;
  cq[0] = ax + abx * v + acx * w; cq[1] = ay + aby * v + acy * w; cq[2] = az + abz * v + acz * w; cq[3] = 0;
}
static const f64 *MV, *MFN, *MVN, *MTE; static const int *MI;
static f64 msd(int t, f64 px, f64 py, f64 pz) {
  int a = MI[t * 3], b = MI[t * 3 + 1], c = MI[t * 3 + 2]; const f64 *V = MV;
  closest(px, py, pz, V[a * 3], V[a * 3 + 1], V[a * 3 + 2], V[b * 3], V[b * 3 + 1], V[b * 3 + 2], V[c * 3], V[c * 3 + 1], V[c * 3 + 2]);
  f64 dx = px - cq[0], dy = py - cq[1], dz = pz - cq[2], d = sq(dx * dx + dy * dy + dz * dz); int f = (int)cq[3];
  f64 nx, ny, nz;
  if (f == 0) { nx = MFN[t * 3]; ny = MFN[t * 3 + 1]; nz = MFN[t * 3 + 2]; }
  else if (f <= 3) { int e = t * 9 + (f - 1) * 3; nx = MTE[e]; ny = MTE[e + 1]; nz = MTE[e + 2]; }
  else { int v = f == 4 ? a : f == 5 ? b : c; nx = MVN[v * 3]; ny = MVN[v * 3 + 1]; nz = MVN[v * 3 + 2]; }
  return dx * nx + dy * ny + dz * nz < 0 ? -d : d;
}
static int ib[3], ie[3];
static inline void span(int t, f64 g, const int *n, f64 r, const f64 *lo) {
  for (int a = 0; a < 3; a++) {
    f64 v0 = MV[MI[t * 3] * 3 + a], v1 = MV[MI[t * 3 + 1] * 3 + a], v2 = MV[MI[t * 3 + 2] * 3 + a];
    f64 b0 = __builtin_ceil((mn(mn(v0, v1), v2) - r - lo[a]) / g), e0 = fl((mx(mx(v0, v1), v2) + r - lo[a]) / g);
    ib[a] = (int)mx(0, b0); ie[a] = (int)mn(n[a] - 1, e0);
  }
}
EXPORT void mfield(const f64 *V, const int *I, int nt, const f64 *FN, const f64 *VN, const f64 *TE, const f64 *g, unsigned long *out) {
  MV = V; MI = I; MFN = FN; MVN = VN; MTE = TE;
  const f64 lo[3] = { g[0], g[1], g[2] }; f64 C = g[3]; int cn[3] = { (int)g[4], (int)g[5], (int)g[6] }, cx = cn[0], cy = cn[1], cz = cn[2]; long cxy = (long)cx * cy, NC = cxy * cz;
  f64 h = g[7]; int fn[3] = { (int)g[8], (int)g[9], (int)g[10] }, bn[3] = { (int)g[11], (int)g[12], (int)g[13] }; f64 band = g[14];
  float *CD = alloc(4 * NC), *CP = alloc(12 * NC); signed char *CS = alloc(NC);
  for (long q = 0; q < NC; q++) { CD[q] = 1e9f; CP[q * 3] = CP[q * 3 + 1] = CP[q * 3 + 2] = 0; CS[q] = 0; }
  // the coarse grid
  for (int t = 0; t < nt; t++) {
    span(t, C, cn, 1.5 * C, lo);
    for (int k = ib[2]; k <= ie[2]; k++) for (int j = ib[1]; j <= ie[1]; j++) for (int i = ib[0]; i <= ie[0]; i++) {
      long q = i + cx * j + cxy * k; f64 d = msd(t, lo[0] + i * C, lo[1] + j * C, lo[2] + k * C);
      if (ab(d) < CD[q]) { CD[q] = (float)ab(d); CS[q] = d < 0 ? -1 : 1; CP[q * 3] = (float)cq[0]; CP[q * 3 + 1] = (float)cq[1]; CP[q * 3 + 2] = (float)cq[2]; }
    }
  }
  // the sides of the nodes further out, region by region
  { int *Q = alloc(4 * NC); unsigned char *seen = alloc(NC); for (long q = 0; q < NC; q++) seen[q] = 0;
    for (long q0 = 0; q0 < NC; q0++) {
      if (seen[q0] || CD[q0] < 1e8) continue;
      long head = 0, tail = 0; int edge = 0, vote = 0; Q[tail++] = (int)q0; seen[q0] = 1;
      while (head < tail) {
        long q = Q[head++]; int i = (int)(q % cx), j = (int)(((q - i) / cx) % cy), k = (int)((q - i - (long)cx * j) / cxy);
        if (!i || !j || !k || i == cx - 1 || j == cy - 1 || k == cz - 1) edge = 1;
        for (int o = 0; o < 6; o++) {
          int a = i + (o == 0) - (o == 1), b = j + (o == 2) - (o == 3), c = k + (o == 4) - (o == 5); if (a < 0 || b < 0 || c < 0 || a >= cx || b >= cy || c >= cz) continue;
          long r = a + (long)cx * b + cxy * c; if (CD[r] < 1e8) { vote += CS[r]; continue; }
          if (!seen[r]) { seen[r] = 1; Q[tail++] = (int)r; }
        }
      }
      int s = edge || vote >= 0 ? 1 : -1; for (long n = 0; n < tail; n++) CS[Q[n]] = (signed char)s;
    }
  }
  // the sweeps, forwards then back, from the 13 neighbours already passed
  int OFF[39], no = 0; for (int k = -1; k <= 1; k++) for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) if (k < 0 || (k == 0 && (j < 0 || (j == 0 && i < 0)))) { OFF[no++] = i; OFF[no++] = j; OFF[no++] = k; }
  for (int pass = 0; pass < 2; pass++) {
    int s = pass % 2 ? -1 : 1;
    for (int k0 = 0; k0 < cz; k0++) { int k = s > 0 ? k0 : cz - 1 - k0; f64 pz = lo[2] + k * C;
      for (int j0 = 0; j0 < cy; j0++) { int j = s > 0 ? j0 : cy - 1 - j0; f64 py = lo[1] + j * C;
        for (int i0 = 0; i0 < cx; i0++) {
          int i = s > 0 ? i0 : cx - 1 - i0; long q = i + cx * j + cxy * k; f64 px = lo[0] + i * C, best = CD[q]; long from = -1;
          for (int o = 0; o < 39; o += 3) {
            int a = i + s * OFF[o], b = j + s * OFF[o + 1], c = k + s * OFF[o + 2]; if (a < 0 || b < 0 || c < 0 || a >= cx || b >= cy || c >= cz) continue;
            long r = a + (long)cx * b + cxy * c; if (CD[r] >= 1e8) continue;
            f64 dx = px - CP[r * 3], dy = py - CP[r * 3 + 1], dz = pz - CP[r * 3 + 2], d = dx * dx + dy * dy + dz * dz;
            if (d < best * best - 1e-12) { best = sq(d); from = r; }
          }
          if (from >= 0) { CD[q] = (float)best; CP[q * 3] = CP[from * 3]; CP[q * 3 + 1] = CP[from * 3 + 1]; CP[q * 3 + 2] = CP[from * 3 + 2]; }
        }
      }
    }
  }
  float *CG = alloc(4 * NC); for (long q = 0; q < NC; q++) CG[q] = (float)((f64)CD[q] * CS[q]);
  // the fine grid, in bricks of 8 a side near the surface
  long nb = (long)bn[0] * bn[1] * bn[2]; int *table = alloc(4 * nb); for (long b = 0; b < nb; b++) table[b] = -1;
  long cap = 2048, used = 0; float *pool = alloc(4 * 512 * cap); for (long i = 0; i < 512 * cap; i++) pool[i] = 1e9f;
  for (int t = 0; t < nt; t++) {
    span(t, h, fn, band, lo);
    int a0 = I[t * 3] * 3; f64 nx = FN[t * 3], ny = FN[t * 3 + 1], nz = FN[t * 3 + 2];
    for (int k = ib[2]; k <= ie[2]; k++) for (int j = ib[1]; j <= ie[1]; j++) {
      f64 py = lo[1] + j * h, pz = lo[2] + k * h, rest = (py - V[a0 + 1]) * ny + (pz - V[a0 + 2]) * nz;
      for (int i = ib[0]; i <= ie[0]; i++) {
        f64 px = lo[0] + i * h, pl = (px - V[a0]) * nx + rest; if (pl > band || pl < -band) continue;
        f64 d = msd(t, px, py, pz); if (d > band || d < -band) continue;
        long b = (i >> 3) + bn[0] * ((j >> 3) + (long)bn[1] * (k >> 3)); long s = table[b];
        if (s < 0) {
          if (used + 1 > cap) { long c2 = cap * 2; float *np = alloc(4 * 512 * c2); for (long x = 0; x < 512 * cap; x++) np[x] = pool[x]; for (long x = 512 * cap; x < 512 * c2; x++) np[x] = 1e9f; pool = np; cap = c2; }
          s = table[b] = (int)used++;
        }
        long at = s * 512 + (i & 7) + 8 * (j & 7) + 64 * (k & 7); if (ab(d) < ab((f64)pool[at])) pool[at] = (float)d;
      }
    }
  }
  out[0] = (unsigned long)CG; out[1] = (unsigned long)table; out[2] = (unsigned long)pool; out[3] = (unsigned long)used;
}

// ---- after the grid (field.js mesh()): the list of shapes of the block a point is in, by the same sums as its listAt
static inline int jsint(f64 v) { if (!(v == v)) return 0; f64 t = __builtin_trunc(v); return (t > -2147483648.0 && t < 2147483648.0) ? (int)t : toi32(t); }
static inline int clampi(int v, int a, int b) { return v < a ? a : v > b ? b : v; }
typedef struct { const f64 *const *S; const int *lists, *ld; f64 lx, ly, lz, bs; int bx, by, bz; } Blocks;
static inline const int *listAt(const Blocks *B, f64 x, f64 y, f64 z, int *cnt) {
  int q = clampi(jsint((x - B->lx) / B->bs), 0, B->bx - 1) + B->bx * (clampi(jsint((y - B->ly) / B->bs), 0, B->by - 1) + B->by * clampi(jsint((z - B->lz) / B->bs), 0, B->bz - 1));
  *cnt = B->lists[q * 2 + 1]; return B->ld + B->lists[q * 2];
}
// a shape's outline: its own sums for a band or a patch, else its JavaScript
static inline f64 mval(const f64 *r, f64 x, f64 y, f64 z) { return r[R_MK] == 1 ? mo(r, x, y, z) : js_d((int)r[R_FNM], x, y, z); }
static inline f64 measureFull(const f64 *const *S, const int *l, int n, f64 x, f64 y, f64 z) {
  f64 d = 1e9;
  for (int j = 0; j < n; j++) { const f64 *s = S[l[j]]; f64 e = dfull(s, x, y, z); d = s[R_CUT] != 0 ? smax(d, -e, s[R_K]) : smin(d, e, s[R_K]); }
  return d;
}
static f64 E[64];
// whose surface each point is (field.js mesh(): the band or patch whose outline it is inside, else the shape the surface would move
// furthest without; a paint shape over it), and how far its lumps and folds will move it. g: [lx, ly, lz, bs, bx, by, bz]
EXPORT void own(const f64 *const *S, const int *lists, const int *ld, const f64 *g, const float *P, int n, const f64 *const *paints, int np, short *own, float *press) {
  Blocks B = { S, lists, ld, g[0], g[1], g[2], g[3], (int)g[4], (int)g[5], (int)g[6] };
  for (int i = 0; i < n; i++) {
    f64 x = P[i * 3], y = P[i * 3 + 1], z = P[i * 3 + 2]; int cnt; const int *l = listAt(&B, x, y, z, &cnt), m = cnt < 64 ? cnt : 64;
    f64 d = 1e9, top = -1; int live = 0, last = -1, dec = -1;
    for (int j = 0; j < m; j++) {
      const f64 *s = S[l[j]]; f64 k = s[R_K], e = E[j] = boxGap(s, x, y, z) > k + .012 ? 1e3 : d0(s, x, y, z);
      if (s[R_MK] != 0) { if (ab(e) < k + .004 && s[R_OUT] >= top && mval(s, x, y, z) < 0) { top = s[R_OUT]; dec = j; } continue; }
      int cut = s[R_CUT] != 0; d = cut ? smax(d, -e, k) : smin(d, e, k);
      if (ab(e) < k + .012 && !(cut && s[R_SLOT] < 0)) { live++; last = j; }
    }
    int bj = dec >= 0 ? dec : last;
    if (dec < 0 && live > 1) {
      f64 best = -1;
      for (int c = 0; c < m; c++) {
        const f64 *sc = S[l[c]]; if (sc[R_MK] != 0 || ab(E[c]) >= sc[R_K] + .012 || (sc[R_CUT] != 0 && sc[R_SLOT] < 0)) continue;
        f64 r = 1e9; for (int j = 0; j < m; j++) { const f64 *s = S[l[j]]; f64 e = E[j]; if (j == c || s[R_MK] != 0) continue; r = s[R_CUT] != 0 ? smax(r, -e, s[R_K]) : smin(r, e, s[R_K]); }
        f64 v = ab(r - d); if (v > best) { best = v; bj = c; }
      }
    }
    const f64 *o = bj < 0 ? 0 : S[l[bj]]; int ow = o ? (int)o[R_I] : -1;
    for (int j = 0; j < np; j++) { const f64 *s = paints[j]; if (boxGap(s, x, y, z) == 0 && dfull(s, x, y, z) < 0 && (s[R_OVER] < 0 || (o && o[R_SLOT] == s[R_OVER]))) ow = (int)s[R_I]; }
    own[i] = (short)ow;
    if (press) press[i] = o && o[R_WOB] != 0 ? (float)((E[bj] - dfull(o, x, y, z)) / o[R_WOB]) : 0;   // (the memory is not cleared: every point is written)
  }
}
// ---- each point pressed onto the true surface (lumps, folds and all), its true normal, and how open it is to the sky (field.js
// mesh()'s last part). g: [lx, ly, lz, bs, bx, by, bz, h, reach, ic, nx, ny, nz, ao]
EXPORT void normals(const f64 *const *S, const int *lists, const int *ld, const f64 *g, float *P, const float *Q, int n, float *N, float *AO, const f64 *const *ghosts, int ng, const float *F) {
  Blocks B = { S, lists, ld, g[0], g[1], g[2], g[3], (int)g[4], (int)g[5], (int)g[6] };
  f64 h = g[7], reach = g[8], ic = g[9]; int nx = (int)g[10], ny = (int)g[11], nz = (int)g[12], ao = g[13] != 0; long nxy = (long)nx * ny;
  f64 mxx = nx - 1.001, mxy = ny - 1.001, mxz = nz - 1.001;
  for (int i = 0; i < n; i++) {
    f64 x = P[i * 3], y = P[i * 3 + 1], z = P[i * 3 + 2], q0 = Q[i * 3], q1 = Q[i * 3 + 1], q2 = Q[i * 3 + 2]; int cnt; const int *l = listAt(&B, x, y, z, &cnt);
    { f64 f = cl01(measureFull(S, l, cnt, x, y, z), -.015, .015); x -= f * q0; y -= f * q1; z -= f * q2; }
    f64 a = measureFull(S, l, cnt, x + h, y - h, z - h), b = measureFull(S, l, cnt, x - h, y - h, z + h), c = measureFull(S, l, cnt, x - h, y + h, z - h), e = measureFull(S, l, cnt, x + h, y + h, z + h);
    f64 gx = a - b - c + e, gy = -a - b + c + e, gz = -a + b - c + e, gl = sq(gx * gx + gy * gy + gz * gz); if (gl == 0 || gl != gl) gl = 1; gx /= gl; gy /= gl; gz /= gl;
    if (gx * q0 + gy * q1 + gz * q2 > .2) { f64 f = cl01((a + b + c + e) * .25, -.004, .004); x -= f * gx; y -= f * gy; z -= f * gz; }
    P[i * 3] = (float)x; P[i * 3 + 1] = (float)y; P[i * 3 + 2] = (float)z; N[i * 3] = (float)gx; N[i * 3 + 1] = (float)gy; N[i * 3 + 2] = (float)gz;
    if (ao) {
      f64 occ = 0, w = 1, tot = 0;
      for (int s = 0; s < 5; s++) {
        f64 r = reach * (.06 + .235 * s), px = x + gx * r, py = y + gy * r, pz = z + gz * r, v;
        { f64 fx = (px - B.lx) * ic, fy = (py - B.ly) * ic, fz = (pz - B.lz) * ic;
          if (fx < 0 || fy < 0 || fz < 0 || fx > mxx || fy > mxy || fz > mxz) v = 1e3;
          else { int ii = (int)fx, jj = (int)fy, kk = (int)fz; f64 u = fx - ii, vv = fy - jj; long p = ii + nx * (jj + (long)ny * kk), q = p + nxy;
            f64 A = F[p] + ((f64)F[p + 1] - F[p]) * u, Bb = F[p + nx] + ((f64)F[p + nx + 1] - F[p + nx]) * u, C = F[q] + ((f64)F[q + 1] - F[q]) * u, Ee = F[q + nx] + ((f64)F[q + nx + 1] - F[q + nx]) * u, l0 = A + (Bb - A) * vv;
            v = l0 + (C + (Ee - C) * vv - l0) * (fz - kk); } }
        for (int k = 0; k < ng; k++) { const f64 *G0 = ghosts[k]; if (boxGap(G0, px, py, pz) < v) v = mn(v, dfull(G0, px, py, pz)); }
        occ += mx(0, r - v) / r * w; tot += w; w *= .8;
      }
      AO[i] = (float)(1 - cl01(occ / tot, 0, 1));
    }
  }
}

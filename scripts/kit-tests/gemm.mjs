// Kit test part "gemm": node scripts/kit-test.mjs gemm   (every part: npm run kit-test)
// The voice's sum C = A·Bᵀ + bias, with B as floats and as 8-bit rows with a scale each, on every path a device may take.
import assert from 'node:assert/strict';

{
  const { gemm } = await import('../../src/kit/gemm.js');
  const memory = new WebAssembly.Memory({ initial: 16 }), F = new Float32Array(memory.buffer), Q = new Int8Array(memory.buffer);
  let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) - .5;
  const M = 5, N = 7, K = 64, A = 0, B = 1024, BIAS = 2048, C = 3072, S = 4096, QB = 5000 * 4;   // offsets in floats; QB in bytes
  for (let i = 0; i < M * K; i++) F[A + i] = rnd();
  for (let i = 0; i < N * K; i++) { Q[QB + i] = Math.round(rnd() * 254); }
  for (let n = 0; n < N; n++) { F[S + n] = .01 + n * .003; F[BIAS + n] = rnd(); for (let k = 0; k < K; k++) F[B + n * K + k] = Q[QB + n * K + k] * F[S + n]; }
  const want = [];
  for (let m = 0; m < M; m++) for (let n = 0; n < N; n++) { let s = F[BIAS + n]; for (let k = 0; k < K; k++) s += F[A + m * K + k] * F[B + n * K + k]; want.push(s); }
  const paths = [['plain', { plain: true }], ['simd 2 rows', { fma: false, rows: 2 }], ['simd 4 rows', { fma: false, rows: 4 }], ['fused', { rows: 2 }]];
  for (const [name, opt] of paths) {
    const g = gemm(memory, opt);
    for (const [kind, b, ldb] of [['floats', B, K], ['8-bit', { at: QB, s: S }, K]]) {
      F.fill(0, C, C + M * N);
      g(A, K, b, ldb, C, N, M, N, K, BIAS);
      for (let i = 0; i < M * N; i++) assert.ok(Math.abs(F[C + i] - want[i]) < 1e-4, `${name}, ${kind} B: C[${i}] ${F[C + i]} not ${want[i]}`);
    }
  }
  console.log('gemm: float and 8-bit B, plain, SIMD 2 and 4 rows, fused ok');
}

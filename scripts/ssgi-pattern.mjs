// Rank spirals together with the phone bounce pass. Run with --search=100000
// to get more candidates. This is an offline estimate. Compare the finalists
// in motion, at edges and immediately after a cut in detail-test/ssgi.html.
import { screenPattern } from '../src/kit/hd3d-gpu-screen.js';

const { taps, turns, cutTaps, cutTurns, phase, radius, time } = screenPattern;
// Radius u=(i+jitter)/taps before warping. Angle phase+turns*u in turns.
// Summing a Fourier mode of angular order m and radial order k over i gives
// zero unless turns*m+k = taps*t for an integer t. Those survivors vary with
// m*phase+t*jitter across cells. Give slowly varying light the most weight.
function survivors(taps, turns) {
  const modes = [];
  for (let m = 0; m <= 44; m++) for (let t = -25; t <= 25; t++) {
    const k = taps * t - turns * m;
    if ((!m && t <= 0) || Math.abs(k) > 48) continue;
    modes.push({ m, t, weight: (1 + (.45 * m) ** 2 + (.68 * k) ** 2) ** -1.46 });
  }
  return modes.sort((a, b) => b.weight - a.weight);
}
const steady = survivors(taps, turns), cut = survivors(cutTaps, cutTurns);

// Power responses of the spatial kernel, shorter windows near edges, and
// two temporal histories (settled in 48 frames and a shorter moving blend).
const N = 8192, full = new Float64Array(N), edge = new Float64Array(N), history = new Float64Array(N);
for (let i = 0; i < N; i++) {
  const q = i * Math.PI * 2 / N, c = Math.cos(q), middle = 1 + 2 * c;
  full[i] = ((middle + 2 * Math.cos(2 * q)) / 5) ** 2;
  edge[i] = .14 * (middle / 3) ** 2 + .16 * (1 + c) + .54 * full[i];
  let x = 0, y = 0;
  for (let k = 0; k < 48; k++) {
    const alpha = Math.max(1 / 32, 1 / (1 + k));
    x += alpha * (Math.cos(k * q) - x);
    y += alpha * (Math.sin(k * q) - y);
  }
  history[i] = .75 * (x * x + y * y) + .25 * .09 ** 2 / (1 + .91 ** 2 - 2 * .91 * c);
}

const bin = f => Math.round(f * N) & (N - 1);
function spatial(modes, [a, b, c, d], best = Infinity) {
  let sum = 0;
  for (const { m, t, weight } of modes) {
    const x = bin(a * m + c * t), y = bin(b * m + d * t);
    sum += weight * (full[x] * full[y] + .044 * edge[x] * edge[y]);
    if (sum >= best) break;
  }
  return sum;
}
// Allow some leakage at silhouettes where a full spatial kernel can't fit.
function temporal(pattern) {
  const modes = steady.map(mode => ({ ...mode, weight: spatial([mode], pattern) + .001 * mode.weight }))
    .sort((a, b) => b.weight - a.weight);
  return ([u, v], best = Infinity) => {
    let sum = 0;
    for (const { m, t, weight } of modes) {
      sum += weight * history[bin(u * m + v * t)];
      if (sum >= best) break;
    }
    return sum;
  };
}
const chosen = [...phase, ...radius], hold = temporal(chosen);
function report(label, pattern, shift) {
  console.log(label, 'first', spatial(cut, pattern).toFixed(7), 'moving', spatial(steady, pattern).toFixed(7),
    'filtered', temporal(pattern)(shift).toFixed(8), [...pattern, ...shift].join(' '));
}
report('repeated spiral', [0, 0, 0, 0], [0, 0]);
report('current spiral', chosen, time);
if (chosen.length !== 4 || time.length !== 2 || ![...chosen, ...time].every(Number.isFinite) ||
    !(spatial(cut, chosen) < .009 && spatial(steady, chosen) < .024 && hold(time) < .00012))
  throw Error('Too much residual energy after filtering');

const count = Number(process.argv.find(a => a.startsWith('--search='))?.slice(9) || 0);
if (!Number.isSafeInteger(count) || count < 0) throw Error('Expected --search=<number of trials>');
let seed = 145189;
function random() {
  seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5;
  return Math.round((seed >>> 0) / 4294967296 * 1e8) / 1e8;
}
function search(dim, score) {
  let best = Infinity, result;
  for (let i = 0; i < count; i++) {
    const next = Array.from({ length: dim }, random);
    const value = score(next, best);
    if (value < best) { best = value; result = next; }
  }
  return result;
}
if (count) {
  const next = search(4, (p, best) => spatial(steady, p, best));
  report('candidate', next, search(2, temporal(next)));
}

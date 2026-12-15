import assert from 'node:assert/strict';
import { weatherMaxima, SUN_DEPTH, REUSE_DEPTH } from '../../src/kit/cloud-bounds.js';

// New sun samples give the same optical depth on constant, linear and
// quadratic density ramps. They do not change either of the long intervals.
const moment = (list, k) => list.reduce((sum, [x, w]) => sum + x ** k * w, 0);
assert.deepEqual(SUN_DEPTH, [[20, 40], [75, 70], [175, 130], [370, 260], [750, 500]]);
assert.deepEqual(REUSE_DEPTH.slice(-2), SUN_DEPTH.slice(-2));
assert.equal(REUSE_DEPTH.filter(([x]) => x !== 0).length, 3);
for (const [x, w] of REUSE_DEPTH) assert(x >= 0 && w > 0);
for (let k = 0; k <= 2; k++) assert(Math.abs(moment(REUSE_DEPTH, k) / moment(SUN_DEPTH, k) - 1) < 1e-12);

assert.equal(weatherMaxima(null), null);
assert.equal(weatherMaxima(new Uint8Array(256 * 256)), null);
assert.equal(weatherMaxima(new Float32Array(256 * 256 * 4)), null);
const field = new Uint8Array(256 * 256 * 4);
for (let y = 0; y < 256; y++) for (let x = 0; x < 256; x++) {
  const i = (256 * y + x) * 4;
  field[i] = Math.round(100 + 98 * Math.sin(x / 29) * Math.cos(y / 36));
  field[i + 1] = field[i + 2] = field[i + 3] = 255;
}
// Deliberately sharp and asymmetric features including a wrapped corner.
for (const [x, y, value] of [[0, 255, 255], [40, 30, 209], [252, 128, 236]]) field[(256 * y + x) * 4] = value;
const original = field.slice(), clock = process.threadCpuUsage ? () => process.threadCpuUsage().user / 1000 : () => performance.now();
const start = clock(), map = weatherMaxima(field), cold = clock() - start;
if (process.env.CLOUD_TIMES) {
  const times = [];
  for (let i = 0; i < 32; i++) {
    const then = clock(), trial = weatherMaxima(field);
    times.push(clock() - then);
    assert.deepEqual(trial, map);
  }
  times.sort((a, b) => a - b);
  const round = x => +x.toFixed(3);
  console.log(process.threadCpuUsage ? 'Atlas thread user CPU (ms)' : 'Atlas elapsed time (ms)',
    { cold: round(cold), median: round(times[15]), p95: round(times[30]) });
}
assert.equal(map.byteLength, 32 * 1024);
assert.deepEqual(field, original);
assert.equal(map[0], 255);
assert.equal(map[127 * 256 + 127], 255);
assert.equal(map[254], 255);

// Check every stored byte against the red values in its actual 3×3 neighbourhood.
const red = (x, y) => field[((y & 255) * 256 + (x & 255)) * 4];
for (let n = 128; n >= 1; n /= 2) {
  const side = 256 / n;
  for (let row = 0; row < n; row++) for (let col = 0; col < n; col++) {
    let hi = 0;
    for (let j = (row - 1) * side; j < (row + 2) * side; j++)
      for (let i = (col - 1) * side; i < (col + 2) * side; i++) hi = Math.max(hi, red(i, j));
    assert.equal(map[row * 256 + 256 - 2 * n + col], hi);
  }
}

// Walk rays over texture seams, below, through and above the deck. Even
// the densest billow must be empty wherever stepLimit skips a sample.
let seed = 92373, skipped = 0;
const random = () => (seed = Math.imul(1664525, seed) + 1013904223 >>> 0) / 4294967296;
const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));
const fract = x => x - Math.floor(x);
const smooth = x => { const t = clamp(x, 0, 1); return t * t * (3 - 2 * t); };
for (let k = 0; k < 4096; k++) {
  const x0 = random() * 8 - 4, y0 = random() * 8 - 4, angle = random() * 2 * Math.PI;
  const length = k % 3 ? random() ** 3 * 60000 : 0;
  const dx = Math.cos(angle) * length / 26000, dy = Math.sin(angle) * length / 26000;
  const radius = Math.max(Math.abs(dx), Math.abs(dy)) * 64 + .51;
  const n = 2 ** (8 - clamp(Math.ceil(Math.log2(radius)), 1, 8));
  const a = Math.floor(fract(x0 + dx * .75) * n), b = Math.floor(fract(y0 + dy * .75) * n);
  const upper = map[b * 256 + 256 - n * 2 + a];
  const cover = random(), cMax = clamp(cover + (upper / 255 - .5) * .9 + .0002, 0, 1);
  const u = Math.sqrt(cMax / (3 - 2 * Math.sqrt(cMax)));
  const roof = (.5 + .5 * cMax) * (.6 + .4 * u) + .001;
  const startHeight = k % 4 ? 0 : random(), endHeight = k % 5 ? 1 : random();
  const fraction = clamp(roof / Math.max(endHeight, 1 / 2500), .5, 1);
  const steps = [16, 24, 64][k % 3], jitter = random();
  for (let i = steps / 2; i < steps; i++) {
    const t = (i + jitter) / steps;
    const x = Math.floor(256 * (x0 + dx * t) - .5), y = Math.floor(256 * (y0 + dy * t) - .5);
    const hi = Math.max(red(x, y), red(x + 1, y), red(x, y + 1), red(x + 1, y + 1));
    assert(hi <= upper, 'all bilinear taps covered');
    if (i < steps * fraction) continue;
    const h = startHeight * (1 - t) + endHeight * t + t * (1 - t) * length ** 2 / (2 * 6360000 * 2500);
    const c = clamp(cover + (hi / 255 - .5) * .9, 0, 1), top = .5 + .5 * c;
    const shape = smooth(h / .07) * (1 - smooth((h / top - .6) / .4));
    assert(shape <= 1 - c);
    skipped++;
  }
}
assert(skipped > 1000);
console.log('All cloud atlas cells, 4096 rays and three solar sample moments checked.');

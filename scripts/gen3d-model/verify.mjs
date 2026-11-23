// Verifies trained int8 JS model (src/kit/models/gen-model.js) & ONNX opset-17 graph (gen3d-model.onnx)
// parity via onnxruntime-web, measures inference latency, and runs qualitative prompt + sketch checks.
// Usage: node scripts/gen3d-model/verify.mjs [onnxPath]
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as ort from 'onnxruntime-web';
import { Box3, Vector3 } from 'three';

if (!globalThis.ImageData) {
  globalThis.ImageData = class ImageData { constructor(d, w, h) { this.data = d; this.width = w; this.height = h; } };
}
if (!globalThis.document) {
  const mkCtx = (w, h) => ({
    fillStyle: '',
    createImageData: (cw, ch) => new globalThis.ImageData(new Uint8ClampedArray(cw * ch * 4), cw, ch),
    getImageData: (_x, _y, cw, ch) => new globalThis.ImageData(new Uint8ClampedArray(cw * ch * 4), cw, ch),
    putImageData() {}, fillRect() {}, clearRect() {}, drawImage() {},
    beginPath() {}, arc() {}, fill() {}, stroke() {}, moveTo() {}, lineTo() {}, closePath() {},
    createRadialGradient: () => ({ addColorStop() {} }), createLinearGradient: () => ({ addColorStop() {} }),   // (a glow's halo)
  });
  globalThis.document = {
    createElement: () => {
      const el = { width: 256, height: 256, getContext: () => mkCtx(el.width, el.height) };
      return el;
    },
  };
}

const { generate } = await import('../../src/kit/models/generate.js');

const HERE = dirname(fileURLToPath(import.meta.url));
const ONNX_PATH = resolve(process.argv[2] || join(HERE, 'data', 'gen3d-model.onnx'));

const net = await generate.load();

// 1. Verify ONNX opset-17 protobuf matches JS int8 dequantized forward pass
const onnxBytes = readFileSync(ONNX_PATH);
const session = await ort.InferenceSession.create(onnxBytes);
const testPrompts = [
  'glowing cyan rune crystal sword',
  'mossy stone castle tower',
  'red rusted tank',
  'snowy pine tree',
  'emerald dragon',
  'golden emblem shield',
  'striped wooden barrel',
];

let maxDiff = 0;
for (const p of testPrompts) {
  const x = generate.encodeInput(p, { seed: 7 });
  const { yc, zk, zj } = generate.runForward(net, x);
  const res = await session.run({ input: new ort.Tensor('float32', x, [1, x.length]) });
  const out = res.output.data;
  for (let i = 0; i < yc.length; i++) maxDiff = Math.max(maxDiff, Math.abs(yc[i] - out[i]));
  for (let i = 0; i < zk.length; i++) maxDiff = Math.max(maxDiff, Math.abs(zk[i] - out[yc.length + i]));
  if (!zj || !res.items) throw new Error('the model has no item head (generate.choices needs one): retrain with train.py');
  for (let i = 0; i < zj.length; i++) maxDiff = Math.max(maxDiff, Math.abs(zj[i] - res.items.data[i]));
}
console.log(`ONNX parity (onnxruntime-web vs JS runtime): max_abs_diff = ${maxDiff.toExponential(3)}`);
if (!(maxDiff < 1e-3)) throw new Error(`ONNX parity exceeded threshold: ${maxDiff}`);

// 2. Benchmark CPU inference speed (1000 forward passes + tensor decode)
const warmX = generate.encodeInput('glowing cyan rune crystal sword', { seed: 7 });
for (let i = 0; i < 50; i++) generate.runForward(net, warmX);
const t0 = performance.now();
const N = 1000;
for (let i = 0; i < N; i++) generate.runForward(net, warmX);
const fwdMs = (performance.now() - t0) / N;

const t1 = performance.now();
for (let i = 0; i < 200; i++) generate.spec('glowing cyan rune crystal sword', { seed: i + 1 });
const specMs = (performance.now() - t1) / 200;
console.log(`Latency: forward = ${fwdMs.toFixed(3)} ms/call | encode+forward+decodeSpec = ${specMs.toFixed(3)} ms/call`);

// 3. Qualitative prompt + sketch checks
const box = new Box3(), sz = new Vector3();
console.log('\nQualitative prompt checks:');
for (const p of testPrompts) {
  const spec = generate.spec(p, { seed: 11 });
  const mats = spec.materials ? (Array.isArray(spec.materials) ? spec.materials : Object.values(spec.materials)) : spec.suggested || [];
  const matDesc = mats.map(m => typeof m === 'string' ? m : Array.isArray(m) ? m[0] : m.heightBlend ? `hb(${m.heightBlend[0]?.recipe}+${m.heightBlend[1]?.recipe})` : m.blend ? `b(${m.blend[0]?.recipe}+${m.blend[1]?.recipe})` : 'surf').join(',');
  try {
    const obj = generate(p, { seed: 11, res: 20, options: { now: true, fur: false } });
    box.setFromObject(obj).getSize(sz);
    console.log(`  "${p}" -> domain=${spec.domain}${spec.kind ? ':' + spec.kind : ''}, mats=[${matDesc}], wear=${!!spec.wear}, size=[${sz.x.toFixed(2)},${sz.y.toFixed(2)},${sz.z.toFixed(2)}], meshes=${obj.children.length}`);
  } catch (e) {
    console.log(`  "${p}" -> domain=${spec.domain}${spec.kind ? ':' + spec.kind : ''}, mats=[${matDesc}], wear=${!!spec.wear} (mesh skipped in raw Node: ${e.message.slice(0, 60)})`);
  }
}

// 4. The top three guesses
console.log('\nTop three guesses:');
for (const p of ['police car', 'yellow taxi', 'crystal gemstone', 'golden pistol', 'pumpkin']) {
  console.log(`  "${p}" -> ${generate.choices(p).map(c => `${c.label} ${(c.confidence * 100).toFixed(0)}%`).join(' | ')}`);
}

// 5. Sketch-only & multimodal checks
const swordStroke = [
  [{ x: 180, y: 40 }, { x: 180, y: 240 }],
  [{ x: 150, y: 195 }, { x: 210, y: 195 }],
];
const shieldStroke = [[
  { x: 120, y: 60 }, { x: 240, y: 60 }, { x: 240, y: 150 },
  { x: 180, y: 220 }, { x: 120, y: 150 }, { x: 120, y: 60 },
]];
for (const [label, input] of [
  ['sketch:sword', swordStroke],
  ['sketch:shield', shieldStroke],
  ['sketch+text:runic sword', { prompt: 'glowing purple rune', sketch: swordStroke, seed: 5 }],
]) {
  const spec = generate.spec(input);
  const obj = generate(input, { res: 20, options: { now: true, fur: false } });
  box.setFromObject(obj).getSize(sz);
  console.log(`  [${label}] -> domain=${spec.domain}${spec.kind ? ':' + spec.kind : ''}, shapes=${spec.shapes?.length || 0}, meshes=${obj.children.length}, size=[${sz.x.toFixed(2)},${sz.y.toFixed(2)},${sz.z.toFixed(2)}]`);
}
if (typeof session.release === 'function') await session.release();
process.exit(0);

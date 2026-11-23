// Makes the app's voice file (src/kit/talk-files.js) from Gradium's own Phonon 31M en files and its voices:
//   node scripts/talk-pack.mjs [outDir]          (default ml-cache/: writes <outDir>/<TALK_VERSION>/<TALK_FILE>)
//   node scripts/talk-pack.mjs --from <dir>      reads model.safetensors and tokenizer.json from a folder instead of
//                                                downloading them (Hugging Face, at the pinned revision)
//   --voices <dir>                               the voices' folder (voices/<id>.safetensors) instead of downloading
// Each voice is what Phonon's speaker encoder heard of its speaker (Gradium's phonon-voices: 125 rows of 512 numbers,
// 10 s of the recording), packed through the model's speaker projection, so the app runs it straight in (pocket-tts.js
// prompt()). Only the weights the engine reads are packed (the engine says which), with what is worked out once:
// the head's step time (lsdTime), the one-speaker part of what it is told each frame (oneSpeaker) and the pace table.
// scripts/fetch-ml.mjs runs it too, so the games workflow uploads the file with the face tracking files. The file
// comes out the same every time; its SHA-256 must match TALK_SHA256 (the app checks it too), or this stops.
import { mkdirSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { TALK_VERSION, TALK_FILE, TALK_SHA256, TALK_SOURCE, TALK_VOICES, TALK_ABOUT, TALK_CREDIT } from '../src/kit/talk-files.js';
import { pack } from '../src/kit/talk-pack.js';
import { makeTTS, FLOW_PHONON, MIMI_PHONON, lsdTime, oneSpeaker } from '../src/kit/pocket-tts.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

/** { name: Float32Array with .shape } from a safetensors file (32-bit or bfloat16 floats; whole numbers as plain numbers). */
export function safetensors(buf) {
  const b = Buffer.from(buf), n = Number(b.readBigUInt64LE(0)), head = JSON.parse(b.subarray(8, 8 + n).toString()), base = 8 + n, out = {};
  for (const [k, v] of Object.entries(head)) {
    if (k === '__metadata__') continue;
    const [a, z] = v.data_offsets, raw = b.buffer.slice(b.byteOffset + base + a, b.byteOffset + base + z);
    const t = v.dtype === 'F32' ? new Float32Array(raw) : v.dtype === 'I64' ? Float32Array.from(new BigInt64Array(raw), Number)
      : v.dtype === 'BF16' ? new Float32Array(Uint32Array.from(new Uint16Array(raw), h => h << 16).buffer)
      : v.dtype === 'F16' ? Float32Array.from(new Uint16Array(raw), half) : null;
    if (!t) throw new Error(`talk-pack: ${k} is ${v.dtype}`);
    t.shape = v.shape; out[k] = t;
  }
  return out;
}

/** A 16-bit float as a number. */
function half(h) {
  const e = (h >> 10) & 31, m = h & 1023, s = h & 32768 ? -1 : 1;
  return e === 0 ? s * m * 2 ** -24 : e === 31 ? (m ? NaN : s * Infinity) : s * (1 + m / 1024) * 2 ** (e - 15);
}

const urlOf = (repo, revision, rel) => `https://huggingface.co/${repo}/resolve/${revision}/${rel}`;
async function download(url, range = null) {
  for (let i = 0; ; i++) {
    try {
      const r = await fetch(url, range ? { headers: { Range: `bytes=${range[0]}-${range[1] - 1}` } } : {});
      if (!r.ok) throw new Error(`${url}: ${r.status}`);
      const b = Buffer.from(await r.arrayBuffer());
      if (range && b.length !== range[1] - range[0]) throw new Error(`${url}: ${b.length} bytes, not ${range[1] - range[0]}`);
      return b;
    } catch (e) { if (i >= 3) throw Object.assign(e, { offline: true }); await new Promise(res => setTimeout(res, 2000 * (i + 1))); }   // (offline: the one failure talk-test.mjs may leave out)
  }
}

/** Gradium's files: from folders, or downloaded at the pinned revisions. */
async function source(from, fromVoices) {
  const read = async rel => from ? readFileSync(join(from, rel)) : download(urlOf(TALK_SOURCE.repo, TALK_SOURCE.revision, rel));
  const raw = safetensors(await read('model.safetensors')), weights = {};
  for (const [k, t] of Object.entries(raw)) weights[k.replace('flow_lm.condition_provider.conditioners.transcript_in_segment.', 'flow_lm.conditioner.')] = t;
  const tok = JSON.parse((await read('tokenizer.json')).toString());
  const voices = [];
  for (const v of TALK_VOICES) {
    const rel = `voices/${v.id}.safetensors`;
    voices.push({ ...v, file: safetensors(fromVoices ? readFileSync(join(fromVoices, rel)) : await download(urlOf(TALK_SOURCE.voices.repo, TALK_SOURCE.voices.revision, rel))) });
  }
  return { weights, tok, voices };
}

/** A voice's rows as the model takes them in: its speaker latents (512 x T) through the speaker projection, T x 512. */
function heard(P, a) {
  const C = a.shape[1], T = a.shape[2], d = P.length / C, rows = new Float32Array(T * d);
  for (let t = 0; t < T; t++) for (let o = 0; o < d; o++) { let s = 0; for (let c = 0; c < C; c++) s += P[o * C + c] * a[c * T + t]; rows[t * d + o] = s; }
  rows.shape = [T, d]; return rows;
}

/**
 * Moving voices toward natural, the step a before-and-after pair of models can't give here (Gradium's other models are
 * for non-commercial use only): across Gradium's own voices (not the characters), how natural each sounds (TALK_VOICES
 * mos) against the middle of its speaker latents, a ridge fit (lambda 1000, each of the 512 numbers to unit spread);
 * its direction, taken as far as 0.15 more on that fit, is added to every latent of each voice under SOFT. Measured 11-23
 * on 16 voices the fit hadn't seen (two halves, each fitted on the other): those under 4.3 rose 0.06 (UTMOS, 6 lines x 2
 * takes) and those over it didn't, and each stayed its own speaker (a speaker model: 0.98 the same, a take of its own
 * 0.99). Twice as far moved the speakers (0.97) for little more.
 */
const SOFT = 4.3, LAMBDA = 1000, STEP = .15;
export function natural(voices) {
  const fit = voices.filter(v => v.kind !== 'character'), n = 512;
  const mean = v => { const a = v.file.speaker_wavs, C = a.shape[1], T = a.shape[2], m = new Float64Array(C); for (let c = 0; c < C; c++) { let s = 0; for (let t = 0; t < T; t++) s += a[c * T + t]; m[c] = s / T; } return m; };
  const X = fit.map(mean), y = fit.map(v => v.mos), N = X.length, ym = y.reduce((a, b) => a + b, 0) / N;
  const mu = new Float64Array(n), sd = new Float64Array(n);
  for (let c = 0; c < n; c++) { let s = 0; for (const x of X) s += x[c]; mu[c] = s / N; let q = 0; for (const x of X) q += (x[c] - mu[c]) ** 2; sd[c] = Math.sqrt(q / N) + 1e-6; }
  const Z = X.map(x => Float64Array.from(x, (v, c) => (v - mu[c]) / sd[c]));
  const A = new Float64Array(n * n), r = new Float64Array(n);
  for (let i = 0; i < n; i++) { for (let j = 0; j < n; j++) { let s = 0; for (const z of Z) s += z[i] * z[j]; A[i * n + j] = s + (i === j ? LAMBDA : 0); } let s = 0; Z.forEach((z, k) => { s += z[i] * (y[k] - ym); }); r[i] = s; }
  for (let c = 0; c < n; c++) {   // Gaussian elimination (A is symmetric and positive definite)
    const p = A[c * n + c];
    for (let i = c + 1; i < n; i++) { const f = A[i * n + c] / p; if (!f) continue; for (let j = c; j < n; j++) A[i * n + j] -= f * A[c * n + j]; r[i] -= f * r[c]; }
  }
  const w = new Float64Array(n);
  for (let i = n - 1; i >= 0; i--) { let s = r[i]; for (let j = i + 1; j < n; j++) s -= A[i * n + j] * w[j]; w[i] = s / A[i * n + i]; }
  const d = Float64Array.from(w, (v, c) => v / sd[c]), dd = d.reduce((a, v) => a + v * v, 0), off = Float32Array.from(d, v => v * STEP / dd);
  return voices.map(v => {
    if (v.kind === 'character' || !(v.mos < SOFT)) return v;
    const a = v.file.speaker_wavs, C = a.shape[1], T = a.shape[2], b = new Float32Array(a.length);
    for (let c = 0; c < C; c++) for (let t = 0; t < T; t++) b[c * T + t] = a[c * T + t] + off[c];
    b.shape = a.shape; return { ...v, file: { speaker_wavs: b } };
  });
}

/** The file's bytes, from Gradium's files. */
export async function build(from = null, fromVoices = null) {
  const { weights: w, tok, voices } = await source(from, fromVoices), W = n => w[n];
  w['flow_lm.flow_net.lsd_time'] = Object.assign(lsdTime(W), { shape: [512] });
  w['flow_lm.cond.speakers'] = Object.assign(oneSpeaker(W), { shape: [512] });
  w['flow_lm.cond.pace.weight'] = w['flow_lm.condition_provider.conditioners.duration_delta.output_proj.weight'];
  if (tok.model?.type !== 'Unigram' || !tok.model.byte_fallback) throw new Error('talk-pack: the word pieces are not the kind the engine reads');
  const used = new Set(['flow_lm.flow_net.lsd_time']), pieces = tok.model.vocab.map(x => x[0]), scores = tok.model.vocab.map(x => x[1]);
  makeTTS({ get: n => { used.add(n); return W(n); }, pieces, scores, voices: {}, mimi: MIMI_PHONON, flow: FLOW_PHONON }, { plain: true });
  const tensors = {};
  for (const n of [...used].sort()) { if (!W(n)) throw new Error(`talk-pack: no ${n}`); tensors[n] = W(n); }
  const P = W('flow_lm.condition_provider.conditioners.speaker_wavs.output_proj.weight');
  const cast = natural(voices).map(({ name, kind, hz, lang, file }) => {
    if (!file.speaker_wavs) throw new Error(`talk-pack: ${name} is not a Phonon voice`);
    return { name, kind, hz, lang, credit: TALK_CREDIT, prompts: { calm: heard(P, file.speaker_wavs) } };
  });
  return pack({ tensors, pieces, scores, voices: cast, about: TALK_ABOUT, mimi: MIMI_PHONON, flow: FLOW_PHONON });
}

export const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');

async function made(dir, version, file, want, make, check) {
  const out = join(dir, version), dest = join(out, file);
  if (existsSync(dest) && sha256(readFileSync(dest)) === want) { console.log('have', file); return dest; }
  const bytes = await make(), hash = sha256(bytes);
  if (check && hash !== want) throw new Error(`talk-pack: ${file} came out as ${hash}, not ${want} (src/kit/talk-files.js). Changed on purpose? Bump its version and set the hash.`);
  mkdirSync(out, { recursive: true }); writeFileSync(dest, bytes);
  console.log('made', file, (bytes.length / 1e6).toFixed(1), 'MB', hash);
  return dest;
}
/** Writes <dir>/<TALK_VERSION>/<TALK_FILE> unless it is there already with the right hash. */
export const writeTo = (dir, from = null, { check = true, fromVoices = null } = {}) => made(dir, TALK_VERSION, TALK_FILE, TALK_SHA256, () => build(from, fromVoices), check);

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2), opt = name => { const at = args.indexOf(name); return at >= 0 ? args.splice(at, 2)[1] : null; };
  const from = opt('--from'), fromVoices = opt('--voices'), check = !args.includes('--new');
  const dir = resolve(args.find(a => !a.startsWith('--')) || join(ROOT, 'ml-cache'));
  await writeTo(dir, from, { check, fromVoices });
}

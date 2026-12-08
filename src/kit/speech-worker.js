// The on-device speech recogniser's worker (speech.js runs it): Silero VAD v5 hears when someone is talking, and the
// 20M streaming Zipformer (int8 encoder) writes down what they say as they say it. On the CPU through ONNX Runtime's
// WebAssembly, one thread (so the page needs no cross-origin isolation, and the graphics chip is left to the game).
// The models come from the games host's ml/ folder (vision-files.js ML_FILES), once, then from the browser's cache.
// Nothing the mic hears leaves the device: frames come in from speech.js, words go back out.
import * as ort from 'onnxruntime-web/wasm';
import { OnlineFbank, parseTokens, decodeBpe, buildHotwordBoosts, tidy } from './speech-fbank.js';

const CACHE_NAME = 'gs-speech-1';
const FILES = {
  wasm: 'ort-wasm-simd-threaded.wasm', vad: 'silero-vad-5.onnx', encoder: 'zipformer-20m-encoder.int8.onnx',
  decoder: 'zipformer-20m-decoder.onnx', joiner: 'zipformer-20m-joiner.onnx', tokens: 'zipformer-20m-tokens.txt',
};

// When a frame is speech (16 kHz, 512 samples = 32 ms a frame)
const VAD_FRAME = 512;
const VAD_CTX = 64;
const START_PROB = 0.48;      // speech starts above this in a quiet room
const CONT_PROB = 0.30;       // and goes on above this (keeps soft trailing syllables)
const ONSET_FRAMES = 2;       // 64 ms of speech in a row, so clicks and pops don't count
// Stricter while the game's own voice is playing (talking(true), and 256 ms after), so what is left of it after echo
// cancelling isn't taken for the player, while a real voice close to the mic still gets through
const SPEAK_START_PROB = 0.72;
const SPEAK_CONT_PROB = 0.45;
const SPEAK_ONSET_FRAMES = 4; // 128 ms in a row
const SPEAK_MIN_RMS = 0.025;  // a voice close to the mic is louder than the speaker's bleed
const SPEAK_TAIL_FRAMES = 8;  // 256 ms of the room's echo after it stops (a computer)
const MOBILE_TAIL_FRAMES = 20; // 640 ms on a phone's loudspeaker

const PREROLL_FRAMES = 8;     // 256 ms kept from before speech starts, so the first syllable isn't clipped
const HANGOVER_FRAMES = 15;   // 480 ms of quiet ends a phrase
const MAX_UTT_FRAMES = 500;   // about 16 s at most for one phrase

let vadSess = null, encSess = null, decSess = null, joinSess = null;
let tokens = [], hotBoosts = new Map(), fixes = [];
let vadIsV5 = true, vadExpectsCtx = false;
let vadState = null, vadH = null, vadC = null;
const vadCtxBuf = new Float32Array(VAD_CTX);
const srTensor = new ort.Tensor('int64', BigInt64Array.from([16000n]), []);

let encT = 39, encShift = 32, decContext = 2;
let encCacheMeta = [], encCaches = {};
let decY = [0, 0], decOut = null, hyp = [], lastPartial = '';

const fbank = new OnlineFbank();
const preroll = [];
let inSpeech = false, onsetCount = 0, silenceCount = 0, uttFrames = 0;
let botSpeaking = false, botTail = 0, hardMute = false;
let ready = false, busy = false;
const pendingAudio = [];

async function fetchCached(url, asText = false) {
  let store = null;
  try { store = await caches.open(CACHE_NAME); } catch { /* private mode */ }
  const hit = store && await store.match(url).catch(() => null);
  if (hit) return asText ? hit.text() : hit.arrayBuffer();
  const r = await fetch(url, { mode: 'cors', credentials: 'omit' });
  if (!r.ok) throw new Error(`HTTP ${r.status} for ${url}`);
  const buf = await r.arrayBuffer();
  if (store) {
    await store.put(url, new Response(buf.slice(0), {
      headers: { 'Content-Type': asText ? 'text/plain; charset=utf-8' : 'application/octet-stream' },
    })).catch(() => {});
  }
  return asText ? new TextDecoder().decode(buf) : buf;
}

function makeZeroTensor(meta) {
  const shape = (meta.shape || []).map(d => (typeof d === 'number' && d > 0) ? d : 1);
  const len = shape.reduce((a, b) => a * b, 1);
  if (meta.type === 'int64') return new ort.Tensor('int64', new BigInt64Array(len), shape);
  return new ort.Tensor('float32', new Float32Array(len), shape);
}

function resetVadState() {
  vadCtxBuf.fill(0);
  if (vadIsV5) {
    vadState = new ort.Tensor('float32', new Float32Array(2 * 1 * 128), [2, 1, 128]);
  } else {
    vadH = new ort.Tensor('float32', new Float32Array(2 * 1 * 64), [2, 1, 64]);
    vadC = new ort.Tensor('float32', new Float32Array(2 * 1 * 64), [2, 1, 64]);
  }
}

async function resetZipformer() {
  fbank.reset();
  encCaches = {};
  for (const m of encCacheMeta) encCaches[m.name] = makeZeroTensor(m);
  decY = new Array(decContext).fill(0);
  hyp = [];
  lastPartial = '';
  if (decSess) {
    const yT = new ort.Tensor('int64', BigInt64Array.from(decY.map(BigInt)), [1, decContext]);
    const out = await decSess.run({ [decSess.inputNames[0]]: yT });
    decOut = out[decSess.outputNames[0]];
  }
}

async function init(base, words = []) {
  // (the WebAssembly's glue is bundled in with ort here; only its .wasm comes from the games host)
  ort.env.wasm.wasmPaths = { wasm: new URL(FILES.wasm, base).href };
  ort.env.wasm.numThreads = 1;
  ort.env.wasm.simd = true;

  postMessage({ type: 'status', msg: 'loading Silero VAD and Zipformer 20M' });
  const url = f => new URL(FILES[f], base).href;
  const opts = { executionProviders: ['wasm'], graphOptimizationLevel: 'all' };

  const [vadBuf, encBuf, decBuf, joinBuf, tokTxt] = await Promise.all([
    fetchCached(url('vad')),
    fetchCached(url('encoder')),
    fetchCached(url('decoder')),
    fetchCached(url('joiner')),
    fetchCached(url('tokens'), true),
  ]);

  tokens = parseTokens(tokTxt);
  hotBoosts = buildHotwordBoosts(words, tokens, 1.15);

  [vadSess, encSess, decSess, joinSess] = await Promise.all([
    ort.InferenceSession.create(vadBuf, opts),
    ort.InferenceSession.create(encBuf, opts),
    ort.InferenceSession.create(decBuf, opts),
    ort.InferenceSession.create(joinBuf, opts),
  ]);

  // Auto-detect Silero VAD v5 vs v4 tensor layout (v5 at 16 kHz always expects 64-sample context + 512-sample frame = 576)
  vadIsV5 = vadSess.inputNames.includes('state');
  vadExpectsCtx = vadIsV5;
  resetVadState();

  // Auto-detect Zipformer-1 encoder input chunk size & cache tensors from ONNX metadata
  const xMeta = encSess.inputMetadata?.find(m => m.name === 'x');
  if (typeof xMeta?.shape?.[1] === 'number' && xMeta.shape[1] > 10) {
    encT = xMeta.shape[1];
    encShift = Math.max(8, encT - 7);
  }
  encCacheMeta = (encSess.inputMetadata || []).filter(m => m.name !== 'x');
  const yMeta = decSess.inputMetadata?.[0];
  if (typeof yMeta?.shape?.[1] === 'number' && yMeta.shape[1] > 0) decContext = yMeta.shape[1];

  await resetZipformer();
  ready = true;
  postMessage({ type: 'ready', encT, encShift, vocab: tokens.length, vadV5: vadIsV5 });
}

async function runVad(frame512) {
  let feeds;
  if (vadIsV5) {
    let inputData;
    if (vadExpectsCtx) {
      inputData = new Float32Array(VAD_CTX + VAD_FRAME);
      inputData.set(vadCtxBuf, 0);
      inputData.set(frame512, VAD_CTX);
      vadCtxBuf.set(frame512.subarray(VAD_FRAME - VAD_CTX));
    } else {
      inputData = frame512;
    }
    feeds = {
      input: new ort.Tensor('float32', inputData, [1, inputData.length]),
      state: vadState,
      sr: srTensor,
    };
    const out = await vadSess.run(feeds);
    vadState = out.stateN || out[vadSess.outputNames[1]];
    return out.output?.data?.[0] ?? out[vadSess.outputNames[0]].data[0];
  } else {
    feeds = {
      input: new ort.Tensor('float32', frame512, [1, VAD_FRAME]),
      h: vadH,
      c: vadC,
      sr: srTensor,
    };
    const out = await vadSess.run(feeds);
    vadH = out.hn; vadC = out.cn;
    return out.output.data[0];
  }
}

async function runEncoderChunk() {
  const feat = fbank.popChunk(encT, encShift);
  if (!feat) return false;
  const feeds = { x: new ort.Tensor('float32', feat, [1, encT, 80]), ...encCaches };
  const out = await encSess.run(feeds);

  const encOut = out.encoder_out || out[encSess.outputNames[0]];
  // Update streaming encoder caches for next chunk
  for (const m of encCacheMeta) {
    const newName = 'new_' + m.name;
    if (out[newName]) encCaches[m.name] = out[newName];
  }

  // greedy transducer decoding, with the words the game expects nudged up
  const [, framesOut, dim] = encOut.dims;
  const encData = encOut.data;
  const encInName = joinSess.inputNames[0], decInName = joinSess.inputNames[1];
  const decIn0 = decSess.inputNames[0];
  let changed = false;

  for (let t = 0; t < framesOut; t++) {
    const slice = encData.subarray(t * dim, (t + 1) * dim);
    const jOut = await joinSess.run({
      [encInName]: new ort.Tensor('float32', slice, [1, dim]),
      [decInName]: decOut,
    });
    const logits = jOut[joinSess.outputNames[0]].data;
    let bestId = 0, bestVal = logits[0];
    for (let i = 1; i < logits.length; i++) {
      let v = logits[i];
      if (hotBoosts.size) { const b = hotBoosts.get(i); if (b) v += b; }
      if (v > bestVal) { bestVal = v; bestId = i; }
    }
    if (bestId !== 0) {
      hyp.push(bestId);
      for (let k = 0; k < decContext - 1; k++) decY[k] = decY[k + 1];
      decY[decContext - 1] = bestId;
      const dOut = await decSess.run({
        [decIn0]: new ort.Tensor('int64', BigInt64Array.from(decY.map(BigInt)), [1, decContext]),
      });
      decOut = dOut[decSess.outputNames[0]];
      changed = true;
    }
  }

  if (changed) {
    const text = tidy(decodeBpe(hyp, tokens), fixes);
    if (text && text !== lastPartial) {
      lastPartial = text;
      postMessage({ type: 'partial', text });
    }
  }
  return true;
}

async function flushUtterance() {
  // Feed tail silence so the last syllable clears Zipformer's right-context window
  fbank.acceptSilence(160 * (encT + 4));
  while (fbank.numFrames >= encT) await runEncoderChunk();
  const text = tidy(decodeBpe(hyp, tokens), fixes);
  if (text) postMessage({ type: 'final', text });
  await resetZipformer();
  inSpeech = false;
  onsetCount = 0;
  silenceCount = 0;
  uttFrames = 0;
}

async function processFrame(frame512) {
  if (!botSpeaking && botTail > 0) botTail--;
  const echoGuard = botSpeaking || botTail > 0;
  // a phone's loudspeaker with no echo cancelling (hardMute): nothing is heard while the game's voice plays, and its tail
  if (hardMute && echoGuard) {
    if (inSpeech) {
      inSpeech = false; onsetCount = 0; silenceCount = 0; uttFrames = 0;
      await resetZipformer();
    }
    preroll.length = 0;
    onsetCount = 0;
    postMessage({ type: 'vad', prob: 0, speaking: false, rms: 0 });
    return;
  }

  let sum = 0;
  for (let i = 0; i < frame512.length; i++) sum += frame512[i] * frame512[i];
  const rms = Math.sqrt(sum / frame512.length);

  const startTh = echoGuard ? SPEAK_START_PROB : START_PROB;
  const contTh = echoGuard ? SPEAK_CONT_PROB : CONT_PROB;
  const onsetNeed = echoGuard ? SPEAK_ONSET_FRAMES : ONSET_FRAMES;
  const rmsOk = !echoGuard || rms >= SPEAK_MIN_RMS;

  const prob = await runVad(frame512);
  const voiceNow = inSpeech ? (prob >= contTh && rmsOk) : (prob >= startTh && rmsOk);
  postMessage({ type: 'vad', prob, speaking: voiceNow, rms });

  if (!inSpeech) {
    preroll.push(frame512);
    if (preroll.length > PREROLL_FRAMES) preroll.shift();
    if (prob >= startTh && rmsOk) {
      if (++onsetCount >= onsetNeed) {
        inSpeech = true;
        silenceCount = 0;
        uttFrames = preroll.length;
        for (const pre of preroll) fbank.acceptWaveform(pre);
        preroll.length = 0;
        while (fbank.numFrames >= encT) await runEncoderChunk();
      }
    } else {
      onsetCount = 0;
    }
    return;
  }

  // Active speech: stream into fbank & Zipformer
  uttFrames++;
  fbank.acceptWaveform(frame512);
  while (fbank.numFrames >= encT) await runEncoderChunk();

  if (prob >= contTh && rmsOk) {
    silenceCount = 0;
  } else {
    silenceCount++;
  }

  if (silenceCount >= HANGOVER_FRAMES || uttFrames >= MAX_UTT_FRAMES) {
    await flushUtterance();
  }
}

async function drain() {
  if (busy || !ready) return;
  busy = true;
  try {
    while (pendingAudio.length) {
      const chunk = pendingAudio.shift();
      await processFrame(chunk);
    }
  } catch (e) {
    postMessage({ type: 'error', msg: String(e?.message || e) });
  } finally {
    busy = false;
  }
}

self.onmessage = async e => {
  const m = e.data;
  if (!m) return;
  if (m.type === 'init') {
    // (RegExps as they are: a structured clone carries them, so nothing here builds a pattern from a message)
    fixes = (m.fixes || []).filter(f => Array.isArray(f) && f[0] instanceof RegExp && typeof f[1] === 'string');
    try { await init(m.base, m.words || []); }
    catch (err) { postMessage({ type: 'failed', msg: String(err?.message || err) }); }
  } else if (m.type === 'audio') {
    if (!ready) return;
    // Cap backlog to ~2s if CPU ever stalls so latency never drifts
    if (pendingAudio.length > 64) pendingAudio.splice(0, pendingAudio.length - 16);
    pendingAudio.push(m.pcm);
    drain();
  } else if (m.type === 'speaking') {
    const on = !!m.on;
    if (m.hardMute !== undefined) hardMute = !!m.hardMute;
    if (on && !botSpeaking) {
      if (hardMute || !inSpeech) { preroll.length = 0; onsetCount = 0; }
      if (hardMute) { pendingAudio.length = 0; }
    }
    if (!on && botSpeaking) botTail = hardMute ? MOBILE_TAIL_FRAMES : SPEAK_TAIL_FRAMES;
    botSpeaking = on;
  } else if (m.type === 'hotwords') {
    hotBoosts = buildHotwordBoosts(m.words || [], tokens, 1.15);
  } else if (m.type === 'reset') {
    pendingAudio.length = 0;
    preroll.length = 0;
    inSpeech = false; onsetCount = 0; silenceCount = 0; uttFrames = 0; botTail = 0;
    if (ready) { resetVadState(); await resetZipformer(); }
  }
};

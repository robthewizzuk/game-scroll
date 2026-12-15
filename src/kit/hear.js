// Listening games: real sounds (a dog barking, a whistle, laughing, clapping, a door knock) and spoken
// words ("jump!", "fire!"). Both run on the phone: nothing the mic hears is recorded or leaves it.
//
//   const { Sounds, Voice } = gs.hear;
//   reset() { ears = new Sounds({ want: ['Dog', 'Whistling', 'Laughter', 'Clapping'] }); }   // in make() or reset()
//   tap to start: ears.start();
//   update(dt) { ears.update(dt); if (ears.heard('Dog')) scareCats(); }
//
//   voice = new Voice({ words: ['jump', 'fire', 'left', 'right'] });
//   tap to start: voice.start();                // false if this phone can't listen on the phone itself
//   update(dt) { if (voice.said('jump')) jump(); }
//
// Sounds uses Google's YAMNet (521 everyday sounds): in the phone apps on the phone's AI chip with the
// mic read natively (npu.js), on the web through MediaPipe Audio (Apache-2.0). About 4 to 5 MB of model
// and engine, downloaded from our games server the first time a listening game is played.
// Voice uses the phone's own ON-DEVICE speech recogniser (iPhone, and Android 12+, and Chrome where it can listen on the
// device). Where there is none it uses our own (speech.js: Silero VAD and a 20M Zipformer, about 30 MB downloaded from
// the games server the first time, English only). Where neither can run, voice.available is false, and the game uses
// its touch controls. Always give a touch way to play.
// Conversation (conversation.js) is for talking with a character: whose turn it is, talking over it, "mm-hm"; talkOver()
// (own-voice.js) lets the mic hear the player while the game's own voice plays. Groove hears the beat of music in the room.

import { lazy } from './lazy.js';
import { passLifetime, register } from './cleanup.js';
import { ML_VERSION } from './vision-files.js';
import { phonePlugin, unsubscribe } from './phone-plugins.js';
import { npuInfo, loadModel, npuMic, npuMicDone, npuListen, yamnetLabels } from './npu.js';
import { LocalSpeech, localSpeechHere } from './speech.js';
import { stopTalkOver, echo } from './own-voice.js';
import { sameWords } from './turns.js';

const BASE = String((import.meta.env && import.meta.env.VITE_GAMES_URL) || '').replace(/\/+$/, '');
const ML = BASE ? `${BASE}/ml/${ML_VERSION}/` : `ml/${ML_VERSION}/`;
const mediapipe = async () => {
  const [m, loader] = await Promise.all([import('@mediapipe/tasks-audio'), import('@mediapipe/tasks-audio/audio_wasm_internal.js?url')]);
  return { m, files: { wasmLoaderPath: loader.default, wasmBinaryPath: ML + 'audio_wasm_internal.wasm' } };
};
// with the NPU plugin the web engine isn't needed (it loads later only if the plugin fails)
const lib = lazy('Sound recognition', async () => (await npuInfo()).available ? { native: true } : mediapipe());
export const loadHear = () => lib.load();

const plugin = phonePlugin('PhoneAI');
const live = new Set();
/** Stops every listener (the app calls this when a round ends or the player leaves). */
export function stopHearing() { paused = []; for (const l of [...live]) l.stop(); stopTalkOver(); }
// a paused game lets go of the mic (so the phone's mic light goes off) and picks it up again after
let paused = [];
register('hear', {
  stop: stopHearing,
  pause() { paused = [...live]; for (const l of paused) l.stop(); },
  resume() { const back = paused; paused = []; for (const l of back) l.start(); },
});

// ---------------------------------------------------------------- Sounds

// What is heard as a short list of numbers: each of the surest five sounds adds its own fixed pattern
// of pluses and minuses (made from its name), as strongly as it is heard. Two takes of one sound give
// nearly the same numbers; different sounds give unrelated ones.
const SHAPE_N = 32, patterns = new Map();
function pattern(name) {
  let p = patterns.get(name); if (p) return p;
  let h = 2166136261; for (let i = 0; i < name.length; i++) h = Math.imul(h ^ name.charCodeAt(i), 16777619);
  p = new Float32Array(SHAPE_N);
  for (let i = 0; i < SHAPE_N; i++) { h = Math.imul(h ^ (h >>> 15), 2246822519) + i | 0; h ^= h >>> 13; p[i] = h & 1 ? 1 : -1; }
  patterns.set(name, p); return p;
}
function soundShape(cats) {
  const top = cats.filter(c => (c.categoryName || c.displayName) && c.score >= .05).sort((a, b) => b.score - a.score).slice(0, 5);
  if (!top.length) return null;
  const out = new Array(SHAPE_N).fill(0);
  for (const c of top) { const p = pattern(c.categoryName || c.displayName), w = Math.sqrt(c.score) * 3 / Math.sqrt(SHAPE_N); for (let i = 0; i < SHAPE_N; i++) out[i] += p[i] * w; }
  return out;
}

/**
 * Hears everyday sounds. opts: want (names to listen for, from YAMNet's list: 'Dog', 'Cat', 'Whistling',
 * 'Clapping', 'Laughter', 'Knock', 'Speech', 'Singing', 'Music', 'Bird', 'Cough', 'Snoring', 'Bell'...;
 * leave out to hear everything), sure (how sure before it counts, .3), every (seconds between looks, .25).
 *   heard(name)   true once for each time it's heard (since the last call)
 *   hearing(name) how sure it is that the sound is going on now (0..1)
 *   top           the loudest-and-surest sound right now: { name, sure } or null
 *   shape         what is being heard now as 32 numbers for gs.brains.Examples (a sound of your own:
 *                 mine.add('spoon on a glass', ears.shape), mine.guess(ears.shape)); null in silence.
 *                 It is the mix of everyday sounds this one is made of, so it tells apart sounds
 *                 that the list tells apart, under names of your own.
 */
export class Sounds {
  constructor({ want = null, sure = .3, every = .25 } = {}) {
    this.L = lib.get();
    this.want = want ? new Set(want.map(w => w.toLowerCase())) : null;
    this.sure = sure; this.every = every;
    this.ready = false; this.running = false; this.failed = null;
    this.owner = passLifetime();
    this.owner?.onRelease(() => { this.stop(); this.task?.close?.(); this.task = null; });
    this.now = new Map(); this.fresh = new Map(); this.top = null; this.wait = 0; this.shape = null;
  }
  /** Starts the mic and the model. Call from a tap. Resolves to this (check .ready / .failed). */
  async start() {
    if (this.running || (this.owner && !this.owner.alive)) return this;
    this.running = true; live.add(this);
    if (this.L.native && !this.noNative) {
      try {
        const [, names] = await Promise.all([loadModel('yamnet'), yamnetLabels()]);
        if (!this.running) return this;
        if (await npuMic()) {
          if (!this.running) { npuMicDone(); return this; }
          this.native = { names, busy: false }; this.ready = true; return this;
        }
      } catch (e) { console.warn('NPU sound recognition did not start, using the web one:', e); }
      this.noNative = true;
      if (!this.running) return this;
    }
    try {
      if (this.L.native) this.L = await mediapipe();
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
      if (!this.running) { stream.getTracks().forEach(t => t.stop()); return this; }
      const ctx = new (window.AudioContext || window.webkitAudioContext)(), src = ctx.createMediaStreamSource(stream), an = ctx.createAnalyser();
      an.fftSize = 32768; src.connect(an);   // about 0.7 s of sound at 48 kHz, which is what YAMNet looks at
      this.audio = { stream, ctx, an, buf: new Float32Array(an.fftSize) };
      const { m, files } = this.L;
      this.task ||= await m.AudioClassifier.createFromOptions(files, { baseOptions: { modelAssetPath: ML + 'yamnet.tflite' }, maxResults: 5, scoreThreshold: .05 });
      if (!this.running) {
        this.close();
        if (this.owner && !this.owner.alive) { this.task?.close?.(); this.task = null; }
        return this;
      }
      this.ready = true;
    } catch (e) {
      this.failed = e; this.running = false; live.delete(this); this.close();
    }
    return this;
  }
  close() { const a = this.audio; if (!a) return; this.audio = null; a.stream.getTracks().forEach(t => t.stop()); a.ctx.close().catch(() => {}); }
  stop() {
    if (this.native) { this.native = null; npuMicDone(); }
    if (!this.running && !this.audio) return; this.running = false; this.ready = false; live.delete(this); this.close();
  }
  /** Looks at the newest sound now and then (every `every` seconds). Call each frame with dt. */
  update(dt = 1 / 60) {
    if (!this.ready || (!this.audio && !this.native)) return this;
    this.wait -= dt; if (this.wait > 0) return this; this.wait = this.every;
    const n = this.native;
    if (n) {
      // the AI chip: the result comes back on a later update
      if (!n.busy) {
        n.busy = true;
        npuListen().then(sc => {
          if (this.native !== n) return;
          const top = [...sc].map((s, i) => ({ categoryName: n.names[i], score: s })).filter(c => c.score >= .05).sort((a, b) => b.score - a.score).slice(0, 5);
          this.heardCats(top);
        }).catch(() => {}).finally(() => { n.busy = false; });
      }
      return this;
    }
    const a = this.audio; a.an.getFloatTimeDomainData(a.buf);
    let res; try { res = this.task.classify(a.buf, a.ctx.sampleRate); } catch { return this; }
    return this.heardCats(res?.[0]?.classifications?.[0]?.categories || []);
  }
  heardCats(cats) {
    this.shape = soundShape(cats);
    const seen = new Map();
    for (const c of cats) { const n = c.categoryName || c.displayName; if (!n) continue; if (this.want && !this.want.has(n.toLowerCase())) continue; seen.set(n, c.score); }
    // a sound counts once each time it starts (it has to drop below half `sure` before it counts again)
    for (const [n, s] of seen) if (s >= this.sure && (this.now.get(n) || 0) < this.sure / 2) this.fresh.set(n, (this.fresh.get(n) || 0) + 1);
    this.now = seen;
    let best = null; for (const [n, s] of seen) if (s >= this.sure && (!best || s > best.sure)) best = { name: n, sure: s };
    this.top = best;
    return this;
  }
  /** True once for each time `name` started (since the last call). */
  heard(name) { const k = [...this.fresh.keys()].find(n => n.toLowerCase() === String(name).toLowerCase()); if (!k) return false; const v = this.fresh.get(k) - 1; if (v > 0) this.fresh.set(k, v); else this.fresh.delete(k); return true; }
  /** How sure it is that `name` is going on now, 0..1. */
  hearing(name) { for (const [n, s] of this.now) if (n.toLowerCase() === String(name).toLowerCase()) return s; return 0; }
}

// ---------------------------------------------------------------- Voice

const norm = s => String(s).toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9' ]+/g, ' ').trim();
function close(a, b) {
  if (a === b) return true;
  if (Math.min(a.length, b.length) < 4 || Math.abs(a.length - b.length) > 1) return false;
  // one letter different, missing or extra ("jumped" doesn't count, "jum" doesn't either)
  let i = 0, j = 0, d = 0;
  while (i < a.length && j < b.length) { if (a[i] === b[j]) { i++; j++; continue; } if (++d > 1) return false; if (a.length > b.length) i++; else if (b.length > a.length) j++; else { i++; j++; } }
  return d + (a.length - i) + (b.length - j) <= 1;
}

/**
 * Spoken commands, recognised on the phone itself. opts: words (what to listen for: single words or
 * short phrases), also ({ jump: ['hop', 'up'] }: other words that mean the same), language ('en-GB').
 *   available     true / false once known (null before): can this phone listen on the phone itself?
 *   start()       call from a tap; resolves to true if it's listening
 *   said(word)    true once for each time the word was said (since the last call)
 *   heard         the words it caught lately (the newest last), for showing on screen
 *   stop()
 * It keeps listening until stop() (the recogniser restarts itself after pauses).
 * free: true also keeps whatever is said, not only the words: `text` is what is being said now (as it is heard), and
 * next() gives each thing said once it is finished ("a red dragon with wings"), or null (for gs.models.generate).
 * turn() is the same with more: { text, more, at } (see settle()).
 * local (true): where the phone or browser has no recogniser of its own that works on the device, use ours (speech.js,
 * English only, its models downloaded the first time: `loading` is true until they are in). fixes: [RegExp,
 * replacement] pairs for what ours mishears. by: which recogniser listens ('phone', 'browser', 'model'), once known.
 *   level         how loud a voice is in the mic now, 0..1 (ours: also how sure it is that it's speech)
 *   speakingNow   someone is talking now (ours hears it in 32 ms; the others only once words come)
 *   talking(on)   the game's own voice is playing: ours takes more to count as the player (a phone with no echo
 *                 cancelling, talkOver(), hears nothing until it stops)
 */
export class Voice {
  constructor({ words = [], also = {}, language = 'en-GB', free = false, local = true, fixes = [] } = {}) {
    this.words = words.map(norm); this.language = language; this.free = free; this.text = ''; this.said_ = [];
    this.local = local; this.fixes = fixes; this.by = null; this.loading = false; this.textAt = 0; this.early = ''; this.botTalking = false;
    this.alias = new Map();
    for (const w of this.words) this.alias.set(w, w);
    for (const [w, list] of Object.entries(also)) for (const a of list) this.alias.set(norm(a), norm(w));
    this.available = null; this.listening = false; this.heard = [];
    this.counts = new Map(); this.done = new Map(); this.fresh = new Map(); this.want = false;
    this.owner = passLifetime();
    this.owner?.onRelease(() => this.stop());
    this.check();
  }
  async check() {
    try {
      if (plugin && (await plugin.speechAvailable({ language: this.language })).available) this.by = 'phone';
      else if (!plugin && webRecognition(this.language, true)) this.by = 'browser';
      else this.by = this.local && /^en(-|$)/i.test(this.language) && localSpeechHere() ? 'model' : null;
    } catch { this.by = null; }
    return this.available = !!this.by;
  }
  /** Words to favour from now on (ours only): a name it was just told, the things on screen. */
  hot(words) { this.extra = words.map(norm); this.speech?.setWords([...this.alias.keys(), ...this.extra]); }
  get level() { const m = this.speech; return m?.active && m.ready ? Math.min(1, Math.max(m.rms, m.vadProb * .22)) : this.text ? .1 : 0; }
  get speakingNow() { const m = this.speech; return m?.active && m.ready ? m.speaking : !!this.text; }
  talking(on) {
    this.botTalking = !!on;
    // (a phone's loudspeaker sits by its mic: without the echo canceller knowing the game's sound, it can't listen over it)
    this.speech?.talking(this.botTalking, phoneLike() && !echo.live);
  }
  /** Starts listening (call from a tap). Resolves to true if it is. */
  async start() {
    if (this.listening) return true;
    if (this.owner && !this.owner.alive) return false;
    if (this.want && this.attempt) return this.attempt.started || false;
    const attempt = this.attempt = {};
    this.want = true; live.add(this);
    if (this.available === null) await this.check();
    if (this.attempt !== attempt) return false;
    if (!this.available) { this.stop(); return false; }
    return attempt.started = this.listen();
  }
  async listen() {
    const attempt = this.attempt;
    if (!attempt || !this.want) return false;
    this.done = new Map();
    if (this.by === 'model') return this.listenOurs(attempt);
    const again = () => {
      if (this.attempt !== attempt) return;
      this.listening = false;
      clearTimeout(this.restart);
      this.restart = setTimeout(() => { if (this.attempt === attempt && this.want) this.listen(); }, 150);
    };
    if (plugin) {
      this.subs ||= [
        plugin.addListener('speech', e => { if (this.attempt === attempt) this.hear(e.text, e.final); }),
        plugin.addListener('speechEnd', again),
      ];
      try { await Promise.all(this.subs); }
      catch { if (this.attempt === attempt) this.stop(); return false; }
      if (this.attempt !== attempt) return false;
      const r = await plugin.speechStart({ language: this.language, words: [...this.alias.keys()] }).catch(() => ({ started: false }));
      if (this.attempt !== attempt) return false;
      this.listening = !!r.started; if (!this.listening) this.stop();
      return this.listening;
    }
    const rec = webRecognition(this.language);
    if (!rec) { this.want = false; return false; }
    rec.onresult = e => { if (this.rec === rec) for (let i = e.resultIndex; i < e.results.length; i++) this.hear(e.results[i][0].transcript, e.results[i].isFinal); };
    rec.onend = () => { if (this.rec === rec) { this.rec = null; again(); } };
    rec.onerror = () => {};
    try { rec.start(); this.rec = rec; this.listening = true; } catch { this.listening = false; }
    return this.listening;
  }
  // ours: the microphone (echo cancelled) into the on-device recogniser
  async listenOurs(attempt) {
    try {
      const stream = this.stream || await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
      if (this.attempt !== attempt) { stream.getTracks().forEach(t => t.stop()); return false; }
      this.stream = stream;
    } catch (e) { if (this.attempt === attempt) { this.stop(); this.problem = e?.name === 'NotAllowedError' ? 'denied' : 'no microphone'; } return false; }
    if (!this.want) { this.release(); return false; }
    this.speech ||= new LocalSpeech({
      base: ML, words: [...this.alias.keys(), ...(this.extra || [])], fixes: this.fixes,
      onReady: () => { this.loading = false; },
      onPartial: t => this.want && this.hear(t, false),
      onFinal: t => this.want && this.hear(t, true),
      onFailed: why => { this.loading = false; this.available = false; this.by = null; this.problem = why; this.stop(); },
    });
    this.loading = !this.speech.ready; this.speech.warmup();
    const ok = await this.speech.start(this.stream);
    if (this.attempt !== attempt) return false;
    if (!ok) { this.release(); this.want = false; return this.listening = false; }
    this.speech.talking(this.botTalking, phoneLike() && !echo.live);
    return this.listening = true;
  }
  release() { this.speech?.stop(); this.stream?.getTracks().forEach(t => t.stop()); this.stream = null; }
  /**
   * free: words that have stood still for ms are taken as finished now, before the recogniser is sure the phrase is
   * over (Conversation uses settleDelay for ms). True when it took them. If they then go on, the whole phrase comes
   * again from turn() as { more: true }, to be answered instead of the first part; if the recogniser's final is the
   * same words, it is dropped.
   */
  settle(ms, now = nowMs()) {
    const t = this.text;
    if (!t || t === this.early || now - this.textAt < ms) return false;
    this.put({ text: t, more: !!this.early, at: this.textAt }); this.early = t;
    return true;
  }
  put(x) { this.said_.push(x); if (this.said_.length > 8) this.said_.shift(); }
  // a partial or final transcript of the current utterance: count each command in it, and pass on
  // the ones beyond what this utterance already gave (partials repeat the words so far)
  hear(text, final) {
    if (this.free) {
      const t = norm(text);
      if (t !== this.text) { this.text = t; this.textAt = nowMs(); }
      if (final) {
        const early = this.early; this.early = ''; this.text = '';
        if (t && !(early && sameWords(t, early))) this.put({ text: t, more: !!early, at: this.textAt });
      }
    }
    const seen = new Map(), tokens = norm(text).split(/\s+/).filter(Boolean);
    for (let i = 0; i < tokens.length; i++) {
      for (const n of [3, 2, 1]) {
        if (i + n > tokens.length) continue;
        const phrase = tokens.slice(i, i + n).join(' ');
        let w = this.alias.get(phrase);
        if (!w && n === 1) for (const [a, to] of this.alias) if (!a.includes(' ') && close(phrase, a)) { w = to; break; }
        if (w) { seen.set(w, (seen.get(w) || 0) + 1); i += n - 1; break; }
      }
    }
    for (const [w, n] of seen) {
      const had = this.done.get(w) || 0;
      if (n > had) { this.fresh.set(w, (this.fresh.get(w) || 0) + n - had); this.done.set(w, n); for (let k = had; k < n; k++) { this.heard.push(w); if (this.heard.length > 8) this.heard.shift(); } }
    }
    if (final) this.done = new Map();
  }
  /** free: true: the next thing said, whole, once it is finished (oldest first), or null. */
  next() { return this.said_.length ? this.said_.shift().text : null; }
  /** free: true: the same as next() with more: { text, more (the whole of a phrase whose first part came before:
   * answer this instead), at (about when its last word was heard, in performance.now() ms) }, or null. */
  turn() { return this.said_.length ? this.said_.shift() : null; }
  /** True once for each time `word` was said (since the last call). */
  said(word) {
    const w = this.alias.get(norm(word)) || norm(word), n = this.fresh.get(w) || 0;
    if (!n) return false;
    if (n > 1) this.fresh.set(w, n - 1); else this.fresh.delete(w);
    return true;
  }
  stop() {
    this.attempt = null; clearTimeout(this.restart);
    this.want = false; this.listening = false; live.delete(this); this.text = ''; this.early = '';
    if (this.by === 'model') { this.release(); return; }
    if (this.subs) { unsubscribe(this.subs); this.subs = null; plugin.speechStop().catch(() => {}); }
    if (this.rec) { try { this.rec.abort(); } catch (_) {} this.rec = null; }
  }
}

const nowMs = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());
// a phone or tablet: speaker and mic side by side (Conversation needs to know it can't listen over its own voice there)
const phoneLike = () => typeof navigator !== 'undefined' && (/Android|iPhone|iPad|iPod/i.test(navigator.userAgent) || (navigator.maxTouchPoints > 1 && /Macintosh/.test(navigator.userAgent)));

// The browser's own recogniser (web version and dev only). It must run on the device: Chrome's
// processLocally where it's offered; dev builds may use the cloud one for testing.
function webRecognition(language, justAsk = false) {
  const R = typeof window !== 'undefined' && (window.SpeechRecognition || window.webkitSpeechRecognition);
  if (!R) return null;
  // a browser driven by the checks (playwright) has the class, but its start() kills the whole page there (no speech
  // service in the test browser): it can't listen, so it says so and the game shows its touch way
  if (typeof navigator !== 'undefined' && navigator.webdriver) return null;
  const dev = !!(import.meta.env && import.meta.env.DEV);
  const local = 'processLocally' in R.prototype;
  if (!local && !dev) return null;
  if (justAsk) return true;
  const rec = new R();
  rec.lang = language; rec.continuous = true; rec.interimResults = true; rec.maxAlternatives = 1;
  if (local) rec.processLocally = true;
  return rec;
}

export { talkOver, stopTalkOver } from './own-voice.js';
/** Whether talkOver() is on, and why not: { live, why } (a copy: the kit's own changes as it goes). */
export const talkOverState = () => ({ ...echo });
export { OwnWords, isBargeIn, isBackchannel, isPureHush, settleDelay, sameWords } from './turns.js';
export { Conversation } from './conversation.js';
export { BeatTracker, Groove } from './groove.js';

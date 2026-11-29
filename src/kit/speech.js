// The on-device speech recogniser, for phones and browsers with none of their own that works on the device (gs.hear
// Voice uses it then: hear.js). Silero VAD v5 and the 20M streaming Zipformer run in a worker (speech-worker.js), on the
// CPU; an audio worklet (speech-worklet.js) feeds it 16 kHz frames of the microphone. English only. About 30 MB of
// models, downloaded from the games host the first time, then kept in the browser's cache. Nothing heard leaves the device.
//
//   const ears = new LocalSpeech({ words: ['dragon', 'castle'], onPartial: t => ..., onFinal: t => ... });
//   ears.warmup();                    // starts the download in the background (no microphone yet)
//   await ears.start(stream);         // a microphone stream (echo cancelled, so the game's own voice is taken out)
//   ears.talking(true)                // while the game's own voice plays: it hears less readily, or not at all (hardMute)
//   ears.vadProb, ears.speaking, ears.rms   // is someone talking now (each 32 ms frame)

/** Is there a recogniser of ours here? (a worker, Web Audio, and a microphone: not in a test browser, which has no mic) */
export const localSpeechHere = () => typeof Worker !== 'undefined' && typeof window !== 'undefined' && !!(window.AudioContext || window.webkitAudioContext)
  && typeof navigator !== 'undefined' && !!navigator.mediaDevices?.getUserMedia && !navigator.webdriver;

/**
 * opts: base (the folder of its files: the games host's ml/<ML_VERSION>/), words (to favour: commands, names),
 * fixes ([RegExp, replacement] pairs for what it mishears), and onReady, onPartial(text), onFinal(text), onVad({ prob,
 * speaking, rms }), onFailed(why), onNote(line).
 */
export class LocalSpeech {
  constructor({ base, words = [], fixes = [], onReady = null, onPartial = null, onFinal = null, onVad = null, onFailed = null, onNote = null } = {}) {
    this.base = base; this.fixes = fixes;
    this.onReady = onReady;
    this.onPartial = onPartial;
    this.onFinal = onFinal;
    this.onVad = onVad;
    this.onFailed = onFailed;
    this.onNote = onNote;
    this.ready = false;
    this.failed = false;
    this.active = false;
    this.vadProb = 0;
    this.speaking = false;
    this.rms = 0;
    this._worker = null;
    this._ctx = null;
    this._node = null;
    this._src = null;
    this._sink = null;
    this._hotwords = words.slice();
  }

  /** Starts loading the models in the worker, before the microphone is open. */
  warmup(hotwords = []) {
    if (this._worker || this.failed || typeof Worker === 'undefined') return;
    if (hotwords.length) this._hotwords = hotwords.slice();
    try {
      const w = new Worker(new URL('./speech-worker.js', import.meta.url), { type: 'module' });
      this._worker = w;
      w.onmessage = e => {
        const m = e.data;
        if (!m) return;
        if (m.type === 'ready') {
          this.ready = true;
          this.onNote?.(`on-device recogniser ready (Zipformer chunk ${m.encT}, ${m.vocab} word pieces)`);
          this.onReady?.(m);
        } else if (m.type === 'vad') {
          this.vadProb = m.prob;
          this.speaking = m.speaking;
          this.rms = m.rms;
          this.onVad?.(m);
        } else if (m.type === 'partial') {
          this.onPartial?.(m.text);
        } else if (m.type === 'final') {
          this.onFinal?.(m.text);
        } else if (m.type === 'status') {
          this.onNote?.(m.msg);
        } else if (m.type === 'failed') {
          this.failed = true;
          this.ready = false;
          this.onNote?.(`on-device recogniser unavailable: ${m.msg}`);
          this.stop();
          this.onFailed?.(m.msg);
        } else if (m.type === 'error') {
          this.onNote?.(`on-device recogniser frame error: ${m.msg}`);
        }
      };
      w.onerror = err => {
        this.failed = true;
        this.ready = false;
        const msg = err?.message || 'worker load error';
        this.onNote?.(`on-device recogniser worker failed: ${msg}`);
        this.stop();
        this.onFailed?.(msg);
      };
      w.postMessage({ type: 'init', base: new URL(this.base, location.href).href, words: this._hotwords, fixes: this.fixes.filter(([re]) => re instanceof RegExp).map(([re, rep]) => [re, String(rep)]) });
    } catch (e) {
      this.failed = true;
      this.onNote?.(`on-device recogniser did not start: ${e?.message || e}`);
      this.onFailed?.(String(e?.message || e));
    }
  }

  /** Listens to a microphone stream (echo cancelled), sending its frames to the worker. Resolves to true if it is. */
  async start(stream) {
    if (this.failed || !stream) return false;
    if (!this._worker) this.warmup();
    this.stopAudio();
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return false;
    try {
      const ctx = new AC();
      if (ctx.state === 'suspended') await ctx.resume().catch(() => {});
      const src = ctx.createMediaStreamSource(stream);
      // a silent sink keeps the graph running without playing the microphone back
      const sink = ctx.createGain();
      sink.gain.value = 0;
      sink.connect(ctx.destination);

      let node = null;
      if (ctx.audioWorklet) {
        await ctx.audioWorklet.addModule(new URL('./speech-worklet.js', import.meta.url));
        node = new AudioWorkletNode(ctx, 'gs-pcm16k');
        node.port.onmessage = e => {
          const chunk = e.data;
          if (this._worker && this.active && chunk instanceof Float32Array) this._worker.postMessage({ type: 'audio', pcm: chunk }, [chunk.buffer]);
        };
        src.connect(node);
        node.connect(sink);
      } else if (typeof ctx.createScriptProcessor === 'function') {
        // (older web views with no audio worklet)
        const ratio = ctx.sampleRate / 16000;
        let pos = 0, out = new Float32Array(512), n = 0, prev = 0;
        node = ctx.createScriptProcessor(2048, 1, 1);
        node.onaudioprocess = ev => {
          if (!this._worker || !this.active) return;
          const ch = ev.inputBuffer.getChannelData(0);
          while (pos < ch.length) {
            const idx = Math.floor(pos), frac = pos - idx;
            const s0 = idx === 0 ? prev : ch[idx - 1], s1 = ch[idx];
            out[n++] = s0 + (s1 - s0) * frac;
            if (n === 512) {
              const chunk = out;
              this._worker.postMessage({ type: 'audio', pcm: chunk }, [chunk.buffer]);
              out = new Float32Array(512); n = 0;
            }
            pos += ratio;
          }
          pos -= ch.length;
          prev = ch[ch.length - 1];
        };
        src.connect(node);
        node.connect(sink);
      } else {
        ctx.close?.().catch?.(() => {});
        return false;
      }

      this._ctx = ctx; this._src = src; this._node = node; this._sink = sink;
      this.active = true;
      if (ctx.state === 'suspended' && typeof window !== 'undefined') {
        const unlock = () => {
          if (this._ctx && this._ctx.state === 'suspended') this._ctx.resume().catch(() => {});
          if (!this._ctx || this._ctx.state === 'running') this._clearUnlock();
        };
        this._unlock = unlock;
        window.addEventListener('pointerdown', unlock, { passive: true });
        window.addEventListener('touchstart', unlock, { passive: true });
        window.addEventListener('keydown', unlock, { passive: true });
      }
      return true;
    } catch (e) {
      this.onNote?.(`on-device recogniser could not hear the microphone: ${e?.message || e}`);
      this.stopAudio();
      return false;
    }
  }

  /** The words to favour from now on (a name it was just told, the things in the scene). */
  setWords(words) {
    this._hotwords = Array.isArray(words) ? words.slice() : [];
    if (this._worker && this.ready) this._worker.postMessage({ type: 'hotwords', words: this._hotwords });
  }

  /**
   * Whether the game's own voice is playing: it then takes more to count as someone talking (what is left of the voice
   * after echo cancelling is not the player), and with hardMute (a phone's loudspeaker with no echo cancelling) it hears
   * nothing until the voice and its echo have stopped.
   */
  talking(on, hardMute = false) {
    const b = !!on, hm = !!hardMute;
    if (b === this._botSpeaking && hm === this._hardMute) return;
    this._botSpeaking = b;
    this._hardMute = hm;
    if (b && hm) { this.vadProb = 0; this.speaking = false; this.rms = 0; }
    if (this._worker) this._worker.postMessage({ type: 'speaking', on: b, hardMute: hm });
  }

  /** Forgets the phrase it was hearing (after the player was cut off, or it stops). */
  reset() {
    this.vadProb = 0; this.speaking = false;
    if (this._worker && this.ready) this._worker.postMessage({ type: 'reset' });
  }

  _clearUnlock() {
    if (!this._unlock || typeof window === 'undefined') return;
    window.removeEventListener('pointerdown', this._unlock);
    window.removeEventListener('touchstart', this._unlock);
    window.removeEventListener('keydown', this._unlock);
    this._unlock = null;
  }

  stopAudio() {
    this._clearUnlock();
    this.active = false;
    this.vadProb = 0; this.speaking = false; this.rms = 0;
    try { this._src?.disconnect(); } catch {}
    try { this._node?.disconnect(); } catch {}
    try { this._sink?.disconnect(); } catch {}
    if (this._ctx) { this._ctx.close?.().catch?.(() => {}); this._ctx = null; }
    this._src = this._node = this._sink = null;
  }

  stop() {
    this.stopAudio();
    this.reset();
  }

  dispose() {
    this.stopAudio();
    if (this._worker) { this._worker.terminate(); this._worker = null; }
    this.ready = false;
  }
}

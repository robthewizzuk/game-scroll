// The on-device speech recogniser's ears (speech.js): an audio worklet that turns the microphone's sound into 16 kHz
// mono frames of 512 samples (32 ms) and hands each to the page, which sends it on to speech-worker.js. A file of its
// own, served with the app: an audio worklet is a script, and the app runs only scripts that ship with it.
class Pcm16k extends AudioWorkletProcessor {
  constructor() { super(); this.ratio = sampleRate / 16000; this.pos = 0; this.out = new Float32Array(512); this.n = 0; this.prev = 0; }
  process(inputs) {
    const ch = inputs[0] && inputs[0][0];
    if (!ch || !ch.length) return true;
    const r = this.ratio, len = ch.length;
    while (this.pos < len) {
      const idx = Math.floor(this.pos), frac = this.pos - idx;
      const s0 = idx === 0 ? this.prev : ch[idx - 1], s1 = ch[idx];
      this.out[this.n++] = s0 + (s1 - s0) * frac;
      if (this.n === 512) { const chunk = this.out; this.port.postMessage(chunk, [chunk.buffer]); this.out = new Float32Array(512); this.n = 0; }
      this.pos += r;
    }
    this.pos -= len; this.prev = ch[len - 1];
    return true;
  }
}
registerProcessor('gs-pcm16k', Pcm16k);

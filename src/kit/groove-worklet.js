// The beat's ears (groove.js): an audio worklet that splits what the mic hears into a low band (kick drums, bass) and
// the rest, and every 10 ms hands the page each band's loudness (log energy) and the time. A file of its own, served with
// the app: an audio worklet is a script, and the app runs only scripts that ship with it.
class GsBands extends AudioWorkletProcessor {
  constructor() { super(); this.lp = 0; this.lp2 = 0; this.n = 0; this.lo = 0; this.hi = 0; this.size = Math.round(sampleRate * .01); this.k = 1 - Math.exp(-2 * Math.PI * 160 / sampleRate); }
  process(inputs) {
    const ch = inputs[0] && inputs[0][0]; if (!ch) return true;
    for (let i = 0; i < ch.length; i++) {
      const x = ch[i]; this.lp += (x - this.lp) * this.k; this.lp2 += (this.lp - this.lp2) * this.k;
      const h = x - this.lp; this.lo += this.lp2 * this.lp2; this.hi += h * h;
      if (++this.n >= this.size) {
        this.port.postMessage([Math.log(1e-9 + this.lo / this.n), Math.log(1e-9 + this.hi / this.n), currentTime + i / sampleRate]);
        this.n = 0; this.lo = 0; this.hi = 0;
      }
    }
    return true;
  }
}
registerProcessor('gs-bands', GsBands);

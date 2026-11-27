/**
 * Singing: a spoken line set to a tune. The built-in voice says the words (talk-worker.js, with act.sing), then each
 * syllable is laid on its note: its vowel held for as long as the note lasts and moved to the note's pitch (TD-PSOLA:
 * a grain two periods long cut at each period of the voice and laid down again at the note's period), its consonants
 * kept at the speed they were said. A gentle vibrato comes in on long notes and the pitch slides into each note, as
 * a singer's does. The voice's own sound is kept, so the words stay clear and the mouth (read from the sound) follows.
 *
 *   syllables('Twinkle twinkle little star') -> [{ text: 'Twin', word: 0, at: 0 }, { text: 'kle', word: 0, at: 4 }, ...]
 *   sing(x, rate, text, notes, { vibrato, glide, fit }) -> Float32Array (as long as the tune, plus a short ring)
 *
 * notes: one a syllable, in order: { midi, at, len } (at and len in seconds from the line's start; midi 60 is middle
 * C). More notes than syllables: the last syllables are sung over several (a run); fewer: syllables share a note.
 * fit (true): the tune moved whole octaves to sit where this voice speaks (PSOLA stays clean within about half an
 * octave either way), so a song keeps its key against the band whoever sings it.
 * The syllables are found in the sound itself (its vowels: the loud, voiced peaks), as many as the words have.
 */
import { pitchOf, pace } from './voice-pitch.js';

export const hzOf = m => 440 * 2 ** ((m - 69) / 12);
const midiOf = hz => 69 + 12 * Math.log2(hz / 440);

/** The vowel groups of a word that are said, as [start, end) in it (a silent final e, es or ed left out). */
function nuclei(w) {
  const out = [];
  for (const g of w.matchAll(/[aeiouy]+/g)) {
    if (g.index === 0 && g[0] === 'y' && w.length > 1) continue;   // (a y that starts a word is a consonant: yes)
    const a = g.index, b = a + g[0].length;
    // two vowels said apart: li-on, vi-o-lin, du-et (not ia: dia-mond as it is sung)
    if (b - a === 2 && /^(?:i[ou]|eo|ua|uo|ue(?!$))/.test(w.slice(a, b))) { out.push([a, a + 1], [a + 1, b]); continue; }
    out.push([a, b]);
  }
  // ...ing after a vowel (going, being, doing, playing): the i is its own
  const ing = /([aeiouy])(ing|in')$/.exec(w);
  if (ing && out.length) { const last = out[out.length - 1]; if (last[1] - last[0] >= 2 && last[1] === w.length - (ing[2].length - 1)) { last[1]--; out.push([last[1], last[1] + 1]); } }
  // a silent end: -e (make, smile; not -le after a consonant: lit-tle), -es and -ed after most consonants (cakes, jumped)
  if (out.length > 1) {
    const [a, b] = out[out.length - 1], tail = w.slice(a);
    if (tail === 'e' && !/[^aeiouy]le$/.test(w)) out.pop();
    else if (tail === 'es' && !/(?:[sxz]|ch|sh|ge|ce)es$/.test(w) && !/[^aeiouy]les$/.test(w)) out.pop();
    else if (tail === 'ed' && !/[td]ed$/.test(w)) out.pop();
  }
  return out;
}
/** How many syllables an English word has (letters only; a guess from its vowels, right for most words). */
export function countOf(word) {
  const w = String(word).toLowerCase().replace(/[^a-z']/g, '').replace(/'/g, '');
  if (!w) return /\p{N}/u.test(String(word)) ? 1 : 0;
  return Math.max(1, nuclei(w).length);
}
// consonants that can start a syllable together (the rest of a run of them goes to the syllable before)
const ONSETS = new Set(['bl', 'br', 'cl', 'cr', 'dr', 'fl', 'fr', 'gl', 'gr', 'pl', 'pr', 'sc', 'sk', 'sl', 'sm', 'sn', 'sp', 'st', 'sw', 'tr', 'tw', 'th', 'sh', 'ch', 'wh', 'ph', 'qu', 'thr', 'str', 'spr', 'scr', 'squ', 'shr']);
/**
 * The syllables of a line, in order: { text (its letters, to light up as they are sung), word (which word), at (where
 * in the line it starts), end (where it ends) }. A run of consonants between two vowels is split so the next syllable
 * starts as English words can (twin-kle, no-thing, birth-day, lit-tle, mel-o-dy).
 */
export function syllables(text) {
  const out = [], re = /[\p{L}\p{N}']+/gu; let m, word = 0;
  while ((m = re.exec(String(text)))) {
    const w = m[0], low = w.toLowerCase(), nu = /[a-z]/.test(low) ? nuclei(low) : [];
    if (nu.length <= 1) { out.push({ text: w, word, at: m.index, end: m.index + w.length }); word++; continue; }
    const cuts = [0];
    for (let i = 1; i < nu.length; i++) {
      const from = nu[i - 1][1], to = nu[i][0], run = low.slice(from, to);
      let k = run.length;   // how much of the run starts the next syllable: the longest legal onset (one consonant at least)
      if (!run.length) { cuts.push(to); continue; }
      for (let j = Math.min(3, run.length); j >= 1; j--) { const on = run.slice(run.length - j); if (j === 1 || ONSETS.has(on)) { k = j; break; } }
      // (one consonant between short vowels goes with the next: me-lo-dy, ho-ney; x stays behind: tax-i)
      if (run === 'x') k = 0;
      // (a last syllable of consonant and le takes that consonant too: twin-kle, lit-tle, ta-ble)
      if (i === nu.length - 1 && /[^aeiouy]le$/.test(low) && to === low.length - 1 && run.length >= 2) k = 2;
      cuts.push(to - k);
    }
    cuts.push(w.length);
    for (let i = 0; i + 1 < cuts.length; i++) if (cuts[i + 1] > cuts[i]) out.push({ text: w.slice(cuts[i], cuts[i + 1]), word, at: m.index + cuts[i], end: m.index + cuts[i + 1] });
    word++;
  }
  return out;
}

/** The pieces each syllable is sung over: [[{ midi, at, len }, ...] a syllable] (S syllables, N notes). */
export function share(S, notes) {
  const N = notes.length, out = [];
  if (!S || !N) return out;
  if (N >= S) {
    // one each, the last syllable taking any left over (a run on the line's last word)
    for (let i = 0; i < S; i++) out.push(i < S - 1 ? [notes[i]] : notes.slice(i));
    return out;
  }
  // fewer notes: each note split among the syllables that fall in it
  for (let i = 0; i < S; i++) {
    const j = Math.min(N - 1, Math.floor(i * N / S)), first = Math.ceil(j * S / N), last = Math.ceil((j + 1) * S / N) - 1, n = Math.max(1, last - first + 1), k = i - first;
    const nt = notes[j], len = nt.len / n;
    out.push([{ midi: nt.midi, at: nt.at + k * len, len }]);
  }
  return out;
}

const HOP = .01;
/** Each 10 ms: how loud (rms) the sound is, and how loud its vowel band is (300 Hz to 3 kHz, a simple band pass). */
function levels(x, rate) {
  const hop = Math.round(rate * HOP), F = Math.ceil(x.length / hop), rms = new Float32Array(F), vow = new Float32Array(F);
  const kl = 1 - Math.exp(-2 * Math.PI * 3000 / rate), kh = 1 - Math.exp(-2 * Math.PI * 300 / rate);
  let lo = 0, hi = 0;
  for (let f = 0; f < F; f++) {
    let s = 0, v = 0; const a = f * hop, b = Math.min(x.length, a + hop);
    for (let i = a; i < b; i++) { lo += (x[i] - lo) * kl; hi += (lo - hi) * kh; const bp = lo - hi; s += x[i] * x[i]; v += bp * bp; }
    rms[f] = Math.sqrt(s / Math.max(1, b - a)); vow[f] = Math.sqrt(v / Math.max(1, b - a));
  }
  return { rms, vow, F };
}
const smooth = (a, r) => { const o = new Float32Array(a.length); for (let i = 0; i < a.length; i++) { let s = 0, n = 0; for (let j = Math.max(0, i - r); j <= Math.min(a.length - 1, i + r); j++) { s += a[j]; n++; } o[i] = s / n; } return o; };

/**
 * Where each of S syllables is in the sound: [{ s0, s1, v0, v1 } frames: the syllable, and its voiced middle], from
 * the peaks of its vowel band where the voice is voiced, the S most prominent, split at the dips between them.
 */
export function findSyllables(x, rate, S, f0 = pitchOf(x, rate)) {
  const { rms, vow, F } = levels(x, rate), e = smooth(vow, 3);
  let top = 0; for (const v of rms) top = Math.max(top, v);
  const said = top * .05;
  let a = 0, b = F - 1; while (a < F && rms[a] < said) a++; while (b > a && rms[b] < said) b--;
  if (b - a < 3 || !S) return [];
  const voiced = f => f >= 0 && f < f0.length && f0[f] > 0;
  // candidate nuclei: local peaks of the vowel band in voice, with how far each stands above the dip to the next higher one
  const peaks = [];
  for (let f = a + 1; f < b; f++) if (e[f] >= e[f - 1] && e[f] > e[f + 1] && (voiced(f) || voiced(f - 1) || voiced(f + 1))) {
    let l = f, lm = e[f]; while (l > a && e[l - 1] <= e[f]) { l--; lm = Math.min(lm, e[l]); }
    let r = f, rm = e[f]; while (r < b && e[r + 1] <= e[f]) { r++; rm = Math.min(rm, e[r]); }
    peaks.push({ f, prom: e[f] - Math.max(l > a ? lm : 0, r < b ? rm : 0) });
  }
  let pk = peaks.filter(p => p.prom > top * .01).sort((p, q) => q.prom - p.prom).slice(0, S).sort((p, q) => p.f - q.f).map(p => p.f);
  // too few found (two syllables run together): split the longest stretches between them until there are S
  const bounds = () => { const c = [a]; for (let i = 1; i < pk.length; i++) { let m = pk[i - 1]; for (let f = pk[i - 1]; f <= pk[i]; f++) if (e[f] < e[m]) m = f; c.push(m); } c.push(b + 1); return c; };
  if (!pk.length) pk = [Math.round((a + b) / 2)];
  while (pk.length < S) {
    const c = bounds(); let wi = 0; for (let i = 1; i + 1 < c.length; i++) if (c[i + 1] - c[i] > c[wi + 1] - c[wi]) wi = i;
    const lo = c[wi], hi = c[wi + 1], third = (hi - lo) / 3;
    pk.splice(wi, 1, Math.round(lo + third), Math.round(hi - third)); pk.sort((p, q) => p - q);
  }
  const c = bounds(), out = [];
  for (let i = 0; i < S; i++) {
    const s0 = c[i], s1 = Math.max(s0 + 1, c[i + 1]);
    let v0 = s0; while (v0 < s1 && !voiced(v0)) v0++;
    let v1 = s1 - 1; while (v1 > v0 && !voiced(v1)) v1--;
    out.push({ s0, s1, v0, v1: v1 + 1, voiced: v1 + 1 - v0 >= 4 });
  }
  return out;
}

/** The voice's own periods in [s0, s1) samples: a mark at each, on the peaks of a smoothed copy, each found near where the period before says. */
function periodMarks(x, rate, f0, s0, s1) {
  const sm = new Float32Array(s1 - s0), ka = 1 - Math.exp(-2 * Math.PI * 900 / rate), hop = rate * HOP;
  for (let i = s0, v = 0, u = 0; i < s1; i++) { v += (x[i] - v) * ka; u += (v - u) * ka; sm[i - s0] = u; }
  const hzAt = i => { const f = Math.min(f0.length - 1, Math.max(0, Math.round(i / hop))); let g = f; while (g > 0 && !f0[g]) g--; return f0[g] || f0.find(Boolean) || 150; };
  const out = []; let P = rate / hzAt(s0), best = s0, bv = -Infinity;
  for (let i = s0; i < Math.min(s1, s0 + P); i++) if (sm[i - s0] > bv) { bv = sm[i - s0]; best = i; }
  for (let m = best; m < s1;) {
    out.push(m);
    P = rate / hzAt(m);
    const want = Math.round(m + P), r = Math.round(P * .15); let nb = want; bv = -Infinity;
    for (let i = want - r; i <= want + r && i < s1; i++) if (sm[i - s0] > bv) { bv = sm[i - s0]; nb = i; }
    m = nb > m ? nb : want;
  }
  return out;
}

/** The line sung: see the top of this file. */
export function sing(x, rate, text, notes, { vibrato = .32, vibratoHz = 5.4, glide = .06, fit = true, tail = .3, gap = .03 } = {}) {
  notes = (notes || []).filter(n => n && isFinite(n.midi) && n.len > 0 && n.at >= 0).map(n => ({ midi: +n.midi, at: +n.at, len: +n.len })).sort((p, q) => p.at - q.at);
  if (!x || x.length < rate * .1 || !notes.length) return x;
  const f0 = pitchOf(x, rate), S = Math.max(1, syllables(text).length), syl = findSyllables(x, rate, S, f0);
  if (!syl.length) return x;
  const parts = share(syl.length, notes);
  // the tune moved whole octaves to where this voice speaks
  if (fit) {
    const hz = Array.from(f0).filter(Boolean).sort((p, q) => p - q), ms = notes.map(n => n.midi).sort((p, q) => p - q);
    if (hz.length) {
      const k = 12 * Math.round((midiOf(hz[hz.length >> 1]) + 2 - ms[ms.length >> 1]) / 12);   // (a singer sits a little above their speaking pitch)
      if (k) for (const p of parts) for (let i = 0; i < p.length; i++) p[i] = { ...p[i], midi: p[i].midi + k };
    }
  }
  const end = Math.max(...notes.map(n => n.at + n.len)), L = Math.ceil((end + tail) * rate), hop = rate * HOP;
  const out = new Float32Array(L), ws = new Float32Array(L);
  // copied as said (consonants): faded in and out over 4 ms
  const copy = (a, b, at) => {
    const n = b - a, fd = Math.min(n >> 1, Math.round(rate * .004));
    for (let k = 0; k < n; k++) {
      const i = at + k; if (i < 0 || i >= L) continue;
      const w = Math.min(1, (k + 1) / (fd + 1), (n - k) / (fd + 1));
      out[i] += x[a + k] * w; ws[i] += w;
    }
  };
  let prevMidi = null;
  for (let si = 0; si < syl.length; si++) {
    const s = syl[si], pcs = parts[si]; if (!pcs?.length) continue;
    const T0 = Math.round(pcs[0].at * rate), last = pcs[pcs.length - 1], nextAt = si + 1 < syl.length ? parts[si + 1]?.[0]?.at ?? Infinity : Infinity;
    // (the note held to its end, less a breath before the next where they touch)
    const T1 = Math.round(Math.min(last.at + last.len, nextAt - gap) * rate);
    const a = Math.round(s.s0 * hop), b = Math.min(x.length, Math.round(s.s1 * hop));
    if (T1 - T0 < rate * .03) { prevMidi = last.midi; continue; }
    if (!s.voiced) {   // no voice to tune (a whisper, a hiss): stretched to the note, as it was said
      const seg = x.subarray(a, b), y = pace(seg, rate, Math.max(.25, Math.min(4, seg.length / (T1 - T0))));
      for (let k = 0; k < y.length && T0 + k < L; k++) { out[T0 + k] += y[k]; ws[T0 + k] += 1; }
      prevMidi = last.midi; continue;
    }
    const v0 = Math.round(s.v0 * hop), v1 = Math.min(b, Math.round(s.v1 * hop));
    // the consonant before the vowel at its own speed (at most a third of the note), the one after at the note's end
    let on = v0 - a, off = b - v1; const room = T1 - T0;
    if (on > room * .33) on = Math.round(room * .33);
    if (off > room * .25) off = Math.round(room * .25);
    if (on > 0) copy(v0 - on, v0, T0);
    if (off > 0) copy(v1, v1 + off, T1 - off);
    const O0 = T0 + on, O1 = T1 - off;
    if (O1 - O0 < rate * .02) { prevMidi = last.midi; continue; }
    // the pitch wanted at each output sample: the note, slid into from the one before, with vibrato on long notes
    const want = i => {
      const t = i / rate; let p = pcs[0], pm = prevMidi;
      for (let k = 0; k < pcs.length; k++) if (t >= pcs[k].at) { p = pcs[k]; pm = k ? pcs[k - 1].midi : prevMidi; }
      const into = t - p.at, g = pm == null || glide <= 0 ? 1 : Math.min(1, Math.max(0, into / glide)), ease = g * g * (3 - 2 * g);
      let m = (pm == null ? p.midi : pm + (p.midi - pm) * ease);
      if (p.len > .35 && into > .18) { const d = Math.min(1, (into - .18) / .25); m += vibrato * d * Math.sin(2 * Math.PI * vibratoHz * (into - .18)); }
      return hzOf(m);
    };
    const marks = periodMarks(x, rate, f0, v0, v1);
    if (marks.length < 2) { const seg = x.subarray(v0, v1), y = pace(seg, rate, Math.max(.25, Math.min(4, seg.length / (O1 - O0)))); for (let k = 0; k < y.length && O0 + k < L; k++) { out[O0 + k] += y[k]; ws[O0 + k] += 1; } prevMidi = last.midi; continue; }
    // laid down again at the note's periods: each output period takes the source period nearest where it falls, mapped
    // from the vowel as said onto the note's length
    let mi = 0;
    for (let t = O0; t < O1;) {
      const src = v0 + (t - O0) / Math.max(1, O1 - O0) * (v1 - v0);
      while (mi + 1 < marks.length && Math.abs(marks[mi + 1] - src) <= Math.abs(marks[mi] - src)) mi++;
      const m = marks[mi], P = mi + 1 < marks.length ? marks[mi + 1] - m : m - marks[Math.max(0, mi - 1)] || Math.round(rate / 150);
      const Pout = Math.max(rate / 1000, rate / want(t));
      // the vowel fades in and out over its first and last 15 ms, so the consonants join it without a click
      const fade = Math.min(1, (t - O0 + 1) / (rate * .015), (O1 - t) / (rate * .015));
      for (let k = -P + 1; k < P; k++) {
        const i = t + k, j = m + k; if (i < 0 || i >= L || j < 0 || j >= x.length) continue;
        const w = .5 + .5 * Math.cos(Math.PI * k / P);
        out[i] += x[j] * w * fade; ws[i] += w;
      }
      t += Math.round(Pout);
    }
    prevMidi = last.midi;
  }
  // (divided by how much window landed, but never by less than .6: low notes leave gaps between grains, kept as gaps)
  const y = new Float32Array(L);
  for (let i = 0; i < L; i++) y[i] = ws[i] > 1e-4 ? out[i] / Math.max(ws[i], .6) : 0;
  const fo = Math.min(L, Math.round(rate * .05));
  for (let k = 0; k < fo; k++) y[L - 1 - k] *= k / fo;
  return y;
}

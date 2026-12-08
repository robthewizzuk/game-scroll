// Checks the desktop app's built-in voice (src/kit/talk.js, pocket-tts.js; Gradium's Phonon 31M): npm run talk-test
// Makes the voice file first when ml-cache/ hasn't got it (scripts/talk-pack.mjs: a download from Hugging Face; offline,
// the checks that need it are left out). Then: the file reads back, the word pieces, every voice speaks a line of about
// the right length at the pitch it is listed at, the same seed says it the same way, a speed change keeps the pitch,
// casting, espeak's list on Linux; and with --browser (the PR check runs it), say() in a page speaks through the
// worker and the mixer.
import { readFileSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { TALK_VOICES, TALK_VERSION, TALK_FILE } from '../src/kit/talk-files.js';
import { unpack } from '../src/kit/talk-pack.js';
import { makeTTS, makeFlow, makeMimi, seeded, cutsFor } from '../src/kit/pocket-tts.js';
import { spoken, respell, casual } from '../src/kit/say-words.js';
import { stretch, marksFrom, resample } from '../src/kit/voice-fx.js';
import { humanize, endOf } from '../src/kit/voice-pitch.js';
import { humanOf, moodOf } from '../src/kit/voice-human.js';
import { deliveries } from '../src/kit/voice-memory.js';
import { cast, wantOf, describe } from '../src/kit/voices.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
let fails = 0;
const ok = (c, msg) => { console.log((c ? 'ok   ' : 'FAIL ') + msg); if (!c) fails++; };

// casting from the built-in list (no file needed): what talk.js lists, built the same way
globalThis.__gsOwnVoice = true;
const { ownVoices, castOwn } = await import('../src/kit/talk.js');
{
  const list = ownVoices(), kindOf = at => TALK_VOICES[at].kind, pick = w => castOwn(wantOf(w));
  const women = new Set(), men = new Set(), nW = TALK_VOICES.filter(v => v.kind === 'woman').length, nM = TALK_VOICES.filter(v => v.kind === 'man').length;
  for (let take = 0; take < nW; take++) { const w = pick({ kind: 'woman', take }); women.add(w.at); ok(kindOf(w.at) === 'woman' && w.pitch === 1, `cast: woman take ${take} is ${TALK_VOICES[w.at].name} (${TALK_VOICES[w.at].lang})`); }
  for (let take = 0; take < nM; take++) { const m = pick({ kind: 'man', take }); men.add(m.at); ok(kindOf(m.at) === 'man' && m.pitch === 1, `cast: man take ${take} is ${TALK_VOICES[m.at].name} (${TALK_VOICES[m.at].lang})`); }
  ok(women.size === nW && men.size === nM && nW >= 11 && nM >= 9, 'cast: every voice of a kind is a different one before any repeats');
  ok(TALK_VOICES[pick({ kind: 'woman', take: 0 }).at].lang === 'en-GB' && pick({ kind: 'woman', take: nW + nW * (nW - 1) / 2 }).pitch !== 1, 'cast: a British voice first (the default accent), a nudged pitch once all are used');
  ok(pick({ kind: 'woman', take: nW }).voiceURI === 'gs-voice:pippa+maeve' && pick({ kind: 'man', take: nM }).voiceURI.includes('+') && pick({ kind: 'man', take: nM }).pitch === 1, `cast: then voices between two (${pick({ kind: 'woman', take: nW }).voiceURI}, ${pick({ kind: 'man', take: nM }).voiceURI})`);
  ok(TALK_VOICES[pick({ kind: 'woman', lang: 'en-US' }).at].lang === 'en-US' && TALK_VOICES[pick({ kind: 'man', lang: ['en-US'], take: 1 }).at].lang === 'en-US', 'cast: American voices when asked for en-US');
  const nGB = TALK_VOICES.filter(v => v.kind === 'woman' && v.lang === 'en-GB').length;
  ok(TALK_VOICES[pick({ kind: 'woman', take: nGB - 1 }).at].lang === 'en-GB' && TALK_VOICES[pick({ kind: 'woman', take: nGB }).at].lang !== 'en-GB', `cast: the ${nGB} British women first, then the others`);
  ok(castOwn(wantOf({ kind: 'man', lang: 'fr-FR' })) === null, 'cast: no built-in voice for French (the computer says it)');
  ok(TALK_VOICES[pick({ kind: 'woman', lang: ['en-FR'] }).at].name === 'lilou' && TALK_VOICES[pick({ kind: 'man', lang: ['en-DE'] }).at].name === 'mirko', 'cast: an English line with a French or German accent when asked for');
  ok(list[pick({ like: ['zoey'] }).at].voiceURI === 'gs-voice:zoey' && TALK_VOICES[pick({ like: ['ogre'] }).at].kind === 'character', 'cast: a voice asked for by name, the characters too');
  ok([...Array(nW + nM)].every((_, take) => TALK_VOICES[pick({ take }).at].kind !== 'character'), 'cast: a character only when asked for by name');
  ok(TALK_VOICES[pick('any').at].name === 'pippa', 'cast: a line with no voice given is said by the most natural British woman');
  ok(TALK_VOICES[pick({ kind: 'man', lang: 'en-US' }).at].name === 'russell' && TALK_VOICES[pick({ kind: 'woman' }).at].name === 'pippa', 'cast: the most natural voice of an accent first (measured)');
}
// Linux: espeak-ng's list as Chromium gives it through speech-dispatcher
{
  const v = (name, lang = 'en-US') => describe({ name, voiceURI: name, lang, localService: true });
  ok(v('English (America) espeak-ng').sex === 'm' && !v('English (America) espeak-ng').joke, 'espeak: the plain voice is a man\'s');
  ok(v('English (Great Britain)+female2 espeak-ng', 'en-GB').sex === 'f', 'espeak: +female2 is a woman\'s');
  ok(v('English (America)+male3 espeak-ng').sex === 'm', 'espeak: +male3 is a man\'s');
  ok(v('English (America)+Half-LifeAnnouncementSystem espeak-ng').joke && v('English (America)+Max espeak-ng').joke, 'espeak: novelty variants are not cast');
  const list = ['English (America) espeak-ng', 'English (America)+Demonic espeak-ng', 'English (America)+female1 espeak-ng', 'English (America)+male2 espeak-ng'].map(name => ({ name, voiceURI: name, lang: 'en-US', localService: true }));
  ok(list[cast(list, wantOf({ kind: 'woman', lang: 'en-US' })).at].name.includes('female1'), 'espeak: a woman cast from the list');
}
// text as it is said (say-words.js): each was misread before (checked with a phoneme recogniser)
for (const [text, want, lang] of [
  ["That'll be £5.99, or $12 if you're American.", "That'll be five pounds ninety-nine, or twelve dollars if you're American."],
  ['You scored 2,048 points, 87% of the record.', 'You scored two thousand and forty-eight points, eighty-seven per cent of the record.'],
  ['Zorblax the 3rd lands at 07:45 on 01/02/2026.', 'Zorblax the third lands at seven forty-five on the first of February, twenty twenty-six.'],
  ['On 01/02/2026 at 7pm it cost $250.', 'On January second, twenty twenty-six at seven p m it cost two hundred fifty dollars.', 'en-US'],
  ["It's -5 degrees, and 1.5 km to go.", "It's minus five degrees, and one point five kilometres to go."],
  ['Call 999, or press #1 for the shop.', 'Call nine nine nine, or press number one for the shop.'],
  ['Door 42 opened in 1987, on 14 March.', 'Door forty-two opened in nineteen eighty-seven, on the fourteenth of March.'],
  ['GET OUT OF MY SWAMP, said the ogre. The NPC and the FBI.', 'get out of my swamp, said the ogre. The NPC and the FBI.'],
  ['No. I may go on 2 May. Mr. Brown & Dr. Who.', 'No. I may go on the second of May. Mister Brown and Doctor Who.'],
  ["It's 17:00, not 00:00 or 3:30 pm.", "It's seventeen hundred, not midnight or three thirty p m."],
]) { const got = spoken(text, { lang }); ok(got === want, `words: "${text}" -> "${got}"`); }
{
  { // casual: added words, the same each time, and places in the new text map back to the old
    const t = 'The bridge is out, so we will have to go round by the old mill. Have you seen my keys?';
    let added = 0, same = true, back = true;
    for (let k = 0; k < 60; k++) {
      const a = casual(t, .7, k), b = casual(t, .7, k); same &&= a.text === b.text;
      if (a.text !== t) added++;
      const w = a.text.indexOf('mill'); back &&= t.slice(a.at(w), a.at(w) + 4) === 'mill';
    }
    ok(same && back && added > 20 && added < 60 && casual(t, 0, 3).text === t, `casual: ${added} of 60 lines given a "well," "um," or a word twice; the same each time; words map back`);
  }
  const r = respell("Zorblax's ship. ZORBLAX! notZorblax", { Zorblax: 'zor blacks' });
  ok(r.text === "zor blacks's ship. zor blacks! notZorblax" && r.at(r.text.indexOf('ship')) === 10 && r.at(r.text.indexOf('notZ')) === 25, `respell: "${r.text}", word marks back in place`);
}
{ // a speed change at the same pitch
  const r = 24000, x = new Float32Array(r); for (let i = 0; i < r; i++) x[i] = Math.sin(2 * Math.PI * 180 * i / r) * .5;
  for (const t of [.8, 1.25]) { const y = stretch(x, r, t); ok(Math.abs(y.length - r / t) < 2 && Math.abs(f0(y.subarray(2000, y.length - 2000), r) - 180) < 4, `stretch ${t}: ${y.length} samples at ${f0(y.subarray(2000, y.length - 2000), r).toFixed(0)} Hz`); }
}

{ // the resampler (shape()): 24 kHz to 48 kHz with nothing mirrored above the old top
  const r = 24000, n = r, tone = f => Float32Array.from({ length: n }, (_, i) => Math.sin(2 * Math.PI * f * i / r));
  const up = resample(tone(9000), 2), m = 48000, at = f => { let c = 0, q = 0; for (let i = m / 4; i < m * 3 / 4; i++) { c += up[i] * Math.cos(2 * Math.PI * f * i / m); q += up[i] * Math.sin(2 * Math.PI * f * i / m); } return Math.hypot(c, q) / (m / 4); };
  ok(Math.abs(up.length - m) < 4 && at(9000) > .95 && at(15000) < .001, `resample: 9 kHz kept (${at(9000).toFixed(3)}), its mirror at 15 kHz ${(20 * Math.log10(at(15000) + 1e-9)).toFixed(0)} dB`);
}

let bytes = null;
try {
  const { writeTo } = await import('./talk-pack.mjs');
  bytes = readFileSync(await writeTo(join(ROOT, 'ml-cache')));
} catch (e) {
  // only a download that failed (offline) leaves the speaking checks out; anything else is a fault: a file that came
  // out other than the pinned hash (talk-files.js changed without a new hash), or the pack script failing to make it
  // (11-23: the flow's 8-bit heap was too small for the floats talk-pack.mjs reads, and was taken for offline here)
  if (!e.offline) ok(false, `the voice file could not be made: ${e.message}`);
  else console.log(`no voice file (${e.message}): the checks that speak are left out`);
}

if (bytes) {
  const pack = unpack(bytes), tts = makeTTS(pack, { plain: !!process.env.PLAIN });
  ok(pack.cast.length === TALK_VOICES.length && pack.cast.every((v, i) => v.name === TALK_VOICES[i].name && v.kind === TALK_VOICES[i].kind), `file: ${pack.cast.length} voices, as talk-files.js lists them`);
  ok(/Gradium/.test(pack.about) && pack.cast.every(v => v.credit), 'file: credits for the model and every voice');
  for (const s of ['Hello there.', "I'll have that back, thank you.", 'café ☃ 42']) ok(tts.tokenizer.decode(tts.tokenizer.encode(s)).trim() === s, `pieces: "${s}" reads back`);
  console.log(`speaking with ${tts.simd ? 'WebAssembly SIMD' : 'plain JavaScript'}`);
  const seeded = seed => () => { seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const say = (text, voice, seed = 1) => { const l = tts.line(text, voice, { rnd: seeded(seed) }), parts = []; let c, n = 0; while ((c = l.next())) { parts.push(c); n += c.length; } const a = new Float32Array(n); n = 0; for (const p of parts) { a.set(p, n); n += p.length; } return a; };
  const line = 'Door three is opening. Please stand clear.';   // (about 3 s)
  let secs = 0, t0 = performance.now();
  for (const v of TALK_VOICES) {
    const a = say(line, v.name), s = a.length / tts.rate; secs += s;
    let e = 0, peak = 0; for (const x of a) { e += x * x; peak = Math.max(peak, Math.abs(x)); }
    const hz = f0(a, tts.rate), rms = Math.sqrt(e / a.length);
    // (near its listed pitch, from six lines: one line can sit 4 semitones off it, and a character's wanders further.
    // Some of Gradium's men speak at 150 to 190 Hz, so a kind alone doesn't say it)
    ok(s > 1.4 && s < 5.6 && rms > .01 && peak < 1 && (v.kind === 'character' ? hz > 60 : Math.abs(12 * Math.log2(hz / v.hz)) < 4.5),
      `${v.name} (${v.kind}): ${s.toFixed(2)} s, loudness ${rms.toFixed(3)}, ${hz.toFixed(0)} Hz (listed ${v.hz})`);
  }
  const ms = performance.now() - t0;
  console.log(`spoke ${secs.toFixed(1)} s in ${(ms / 1000).toFixed(1)} s: ${(secs / ms * 1000).toFixed(1)}x real time on one thread`);
  const a1 = say('Same again.', 'maeve', 7), a2 = say('Same again.', 'maeve', 7), a3 = say('Same again.', 'maeve', 8);
  ok(a1.length === a2.length && a1.every((x, i) => x === a2[i]), 'the same seed says a line the same way');
  ok(a1.length !== a3.length || a1.some((x, i) => x !== a3[i]), 'another seed says it a little differently');
  { // moods: Phonon has no acted reading of a voice, so the model says 'maeve~angry' as it says 'maeve', and the mood is
    // made after (talk-worker.js, voice-human.js moodOf): higher and louder for anger, joy and fear; sad about as high and softer
    const plain = say('Same again.', 'maeve', 7), angry = say('Same again.', 'maeve~angry', 7), mix = say('Same again.', 'maeve+zoey~sad', 7);
    ok(plain.length === angry.length && plain.every((x, i) => x === angry[i]) && mix.length > tts.rate * .5, 'moods: the model says a mood as the calm voice; a voice between two takes a mood too');
    const m = Object.fromEntries(['angry', 'happy', 'scared', 'sad'].map(k => [k, moodOf(`maeve~${k}`)]));
    ok(['angry', 'happy', 'scared'].every(k => m[k][0] > 1 && m[k][3] > 1 && m[k][2] > 1) && m.sad[0] < 1 && m.sad[3] < 0 && moodOf('maeve') === null && moodOf('maeve~sleepy') === null,
      `moods: ${Object.entries(m).map(([k, v]) => `${k} +${v[0]} st ${v[3] > 0 ? '+' : ''}${v[3]} dB`).join(', ')}; none for a voice not in one`);
    const ml = say('I told you to wait for me by the gate.', 'maeve', 3), up = humanize(ml, tts.rate, { wide: m.angry[1], shift: 2 ** (m.angry[0] / 12), breath: 0, first: true, seed: 1 });
    ok(f0(up, tts.rate) / f0(ml, tts.rate) > 1.05, `moods: angry said ${(12 * Math.log2(f0(up, tts.rate) / f0(ml, tts.rate))).toFixed(1)} semitones higher`);
  }
  for (const n of [2, 3]) { // cut across 2 or 3 workers (pocket-tts.js cutsFor), it says a line exactly as one does
    const text = n === 2 ? 'Two cores, one voice.' : 'Three workers, one voice.', voice = n === 2 ? 'hugh' : 'lilou', seed = n === 2 ? 9 : 5;
    const flow = makeFlow(pack), cuts = cutsFor(pack.mimi, n), st = cuts.map((lo, i) => makeMimi(pack, { lo, hi: cuts[i + 1], latent: i === 0 })), one = say(text, voice, seed);
    const l = flow.line(text, voice, { rnd: seeded(seed) }), parts = [], ms = cuts.map(() => 0); let lat, S = null;
    while ((lat = l.next())) {
      const first = l.first || !S; if (first) S = st.map(m => m.start());
      let x = lat; st.forEach((m, i) => { const t = performance.now(); x = m.step(S[i], x); ms[i] += performance.now() - t; });
      if (first) for (let i = 0; i < 120; i++) x[i] *= i / 119;
      parts.push(x);
    }
    const all = new Float32Array(parts.length * 1920); parts.forEach((p, i) => all.set(p, i * 1920));
    ok(all.length === one.length && all.every((x, i) => x === one[i]), `${n} stages (cut at ${cuts.join(', ')}): the same sound as one (${ms.map(t => (t / parts.length).toFixed(1)).join(' | ')} ms a frame)`);
  }
  { // the first sentence is a part of its own (quick), so it can be played while the rest is written
    const l = makeFlow(pack).line('Over here. The door at the end of the long hall is open now, so hurry.', 'maeve', { rnd: seeded(2), quick: true });
    ok(l.parts.length >= 2 && l.parts[0].trim() === 'Over here.', `pieces: the first sentence on its own ("${l.parts[0]}" of ${l.parts.length})`);
    l.stop?.();
  }
  { // word marks from the sound: the word after each full stop starts at the end of a pause, not where length alone puts it
    const text = 'Wait. Not that one. The red door, on the left.', a = say(text, 'toby', 3), m = marksFrom(text, a, tts.rate);
    const quietBefore = t => { const i = Math.round(t * tts.rate), w = Math.round(tts.rate * .06); let e = 0; for (let k = Math.max(0, i - w); k < i; k++) e += a[k] * a[k]; return Math.sqrt(e / w); };
    let loud = 0; for (const x of a) loud += x * x; loud = Math.sqrt(loud / a.length);
    const after = [text.indexOf('Not'), text.indexOf('The')].map(i => m[m.indexOf(i) + 1]);
    ok(m.length === 2 * 10 && m.every((v, i) => i % 2 === 0 || i < 3 || v >= m[i - 2]) && after.every(t => quietBefore(t) < loud * .35),
      `marks from the sound: 10 words in order, "Not" and "The" just after a pause (${after.map(t => t.toFixed(2)).join(', ')} s)`);
  }
  { // a voice between two: its pitch between theirs
    const hz = v => f0(say('Pick up the lantern before the light goes.', v, 6), tts.rate), [a, b, m] = ['preston', 'teddy', 'preston+teddy'].map(hz);
    ok(m > Math.min(a, b) - 5 && m < Math.max(a, b) + 5 && m !== a, `blend: preston+teddy speaks at ${m.toFixed(0)} Hz (preston ${a.toFixed(0)}, teddy ${b.toFixed(0)})`);
  }
  { // made more like a person after it is spoken (voice-pitch.js): with no change it gives the sound back; widened,
    // the pitch moves further over the same length of line at the same loudness; a breath before a later sentence
    // (hugh: a steady voice whose pitch reads cleanly; one that wanders moves the spread by itself)
    const plain = say('Oh, you found it! That is wonderful news.', 'hugh', 4), R = tts.rate;
    const spread = a => { const hz = pitches(a, R); const st = hz.map(h => 12 * Math.log2(h / 100)), m = st.reduce((x, y) => x + y, 0) / st.length; return Math.sqrt(st.reduce((x, y) => x + (y - m) ** 2, 0) / st.length); };
    const rms = a => Math.sqrt(a.reduce((x, y) => x + y * y, 0) / a.length);
    const same = humanize(plain, R, { wide: 1, wobble: 0, breath: 0, first: true });
    let err = 0; for (let i = 0; i < plain.length; i++) err += (same[i] - plain[i]) ** 2;
    const snr = 10 * Math.log10(plain.reduce((x, y) => x + y * y, 0) / Math.max(1e-30, err));
    ok(same.length === plain.length && snr > 60, `voice-pitch: no change gives the same sound back (${snr.toFixed(0)} dB)`);
    const wide = humanize(plain, R, { wide: 1.4, breath: 0, seed: 3, first: true }), again = humanize(plain, R, { wide: 1.4, breath: 0, seed: 3, first: true });
    const loud = 20 * Math.log10(rms(wide) / rms(plain));
    ok(wide.length === plain.length && spread(wide) > spread(plain) * 1.12 && Math.abs(loud) < 1 && wide.every((v, i) => v === again[i]),
      `voice-pitch: pitch spread ${spread(plain).toFixed(2)} -> ${spread(wide).toFixed(2)} semitones, ${loud.toFixed(2)} dB, the same each time`);
    // (before some later sentences, more often the longer what follows: over eight seeds, some, each soft)
    // (on a sentence with no pause in it: Phonon pauses after "found it!", and a breath is as deep as what follows it runs on)
    const run = say('That is wonderful news, and we will all be home well before it gets dark tonight.', 'hugh', 4);
    const laters = [1, 2, 3, 4, 5, 6, 7, 8].map(seed => humanize(run, R, { seed })), took = laters.filter(l => l.length > run.length);
    const later = took[0] || laters[0], pre = later.length - run.length, under = 20 * Math.log10(rms(later.subarray(0, Math.max(1, Math.round(pre * .8)))) / rms(run));
    ok(took.length >= 1 && took.length <= 7 && pre > R * .2 && pre < R * .7 && under < -25 && under > -45,
      `voice-pitch: a breath before ${took.length} of 8 later sentences (${(pre / R).toFixed(2)} s, ${under.toFixed(0)} dB under the voice)`);
    // a person's endings: the last syllable drawn out (longer), the end falling further, air in the voice (more noise above 4 kHz)
    const fit = { breath: 0, first: true, seed: 3 }, longer = humanize(plain, R, { ...fit, lengthen: 1.4 });
    ok(longer.length > plain.length + R * .05 && longer.length < plain.length + R * .4, `voice-pitch: the last syllables drawn out (${(plain.length / R).toFixed(2)} -> ${(longer.length / R).toFixed(2)} s)`);
    const tailHz = a => { const hz = pitches(a.subarray(Math.round(a.length * .55)), R); return hz.length ? hz.slice(-8).reduce((x, y) => x + y, 0) / Math.min(8, hz.length) : 0; };
    const fell = humanize(plain, R, { ...fit, fall: 3 });
    ok(tailHz(fell) < tailHz(plain) * .95, `voice-pitch: the end falls further (${tailHz(plain).toFixed(0)} -> ${tailHz(fell).toFixed(0)} Hz)`);
    const air = a => { let h = 0, y = 0, p = 0; for (let i = 0; i < a.length; i++) { y = .6 * (y + a[i] - p); p = a[i]; h += y * y; } return h / a.reduce((x, v) => x + v * v, 0); };
    const breathy = humanize(plain, R, { ...fit, breathy: 1 });
    ok(air(breathy) > air(plain) * 1.15, `voice-pitch: air in the voice (high share ${air(plain).toFixed(3)} -> ${air(breathy).toFixed(3)})`);
    // a sigh or a gasp before it, made through the voice's own mouth; a stressed word higher; effort brighter
    const sighed = humanize(plain, R, { ...fit, pre: 'sigh' }), gasped = humanize(plain, R, { ...fit, pre: 'gasp' }), lead = (y, k) => 20 * Math.log10(rms(y.subarray(0, Math.round((y.length - plain.length) * k))) / rms(plain));
    ok(sighed.length - plain.length > R * .7 && sighed.length - plain.length < R * 1.1 && lead(sighed, .6) < -12 && lead(sighed, .6) > -30 && gasped.length - plain.length > R * .25 && gasped.length - plain.length < R * .5 && lead(gasped, .6) < -12,
      `voice-pitch: a sigh before it (${((sighed.length - plain.length) / R).toFixed(2)} s, ${lead(sighed, .6).toFixed(0)} dB), a gasp (${((gasped.length - plain.length) / R).toFixed(2)} s, ${lead(gasped, .6).toFixed(0)} dB)`);
    const hummed = humanize(plain, R, { ...fit, pre: 'hmm' }), hmmHz = pitches(hummed.subarray(0, Math.round(R * .4)), R), hmmMid = hmmHz.length ? hmmHz[hmmHz.length >> 1] : 0, ownHz = pitches(plain, R).sort((x, y) => x - y)[pitches(plain, R).length >> 1];
    ok(hummed.length - plain.length > R * .65 && hummed.length - plain.length < R * 1 && hmmMid > ownHz * .8 && hmmMid < ownHz * 1.25, `voice-pitch: "hmm" before it, hummed at the voice's own pitch (${hmmMid.toFixed(0)} Hz, the voice ${ownHz.toFixed(0)} Hz)`);
    const midHz = (a, t0, t1) => { const hz = pitches(a.subarray(Math.round(t0 * R), Math.round(t1 * R)), R); return hz.length ? hz.reduce((x, y) => x + y, 0) / hz.length : 0; };
    const stressed = humanize(plain, R, { ...fit, stress: [[.5, .9]] }), up = 12 * Math.log2(midHz(stressed, .6, .8) / midHz(plain, .6, .8));
    ok(up > 1 && up < 3.5 && stressed.length > plain.length, `voice-pitch: a stressed word ${up.toFixed(1)} semitones higher, and longer`);
    const pushed = humanize(plain, R, { ...fit, tilt: 1 });
    ok(air(pushed) > air(plain) * 1.15, `voice-pitch: effort pushes into the upper voice (high share ${air(plain).toFixed(3)} -> ${air(pushed).toFixed(3)})`);
    ok(endOf('Have you seen it?') === '?' && endOf('Where did it go?') === '.' && endOf('Stop.') === '.', 'voice-pitch: a yes-or-no question rises, a "where" question falls');
    { // a character's memory of its deliveries (voice-memory.js): a line said again soon comes out another way
      const bank = deliveries(), halt = 'Halt! Who goes there?', first = bank.pick(halt); bank.said(halt, first);
      const again = bank.pick(halt); bank.said(halt, again);
      const third = bank.pick(halt), other = bank.pick('The bakery opens at nine on Sundays.'), like = bank.pick('Halt! Who is there?');
      ok(first === 0 && again !== 0 && third !== again && third !== 0 && other === 0 && like !== 0, `voice-memory: takes ${first}, ${again}, ${third} for a line said three times; ${other} for another line, ${like} for one much like it`);
    }
    const tuned = humanOf('maeve'), mid = humanOf('maeve+zoey'), sad = humanOf('maeve~sad');
    ok(tuned.wide === 1 && tuned.tempo > .9 && mid.wide === tuned.wide && sad.fall > tuned.fall && humanOf('maeve~happy').fall > tuned.fall, `voice-human: Phonon's settings (wide ${tuned.wide}, pace ${tuned.tempo}), a blend the same, sad and happy falling further at the end`);
    let t = performance.now(); for (let k = 0; k < 3; k++) humanize(plain, R, { seed: k }); t = (performance.now() - t) / 3;
    ok(t < plain.length / R * 1000 * .06, `voice-pitch: ${t.toFixed(0)} ms for ${(plain.length / R).toFixed(1)} s of sound`);
  }
  const long = say('This is a longer line. It goes on for a while, in more than one part, so that it is cut into pieces of text the model reads one after another, and each still comes out.', 'toby');
  ok(long.length / tts.rate > 7, `a long line in parts: ${(long.length / tts.rate).toFixed(1)} s`);
  // the file the PR check makes is the one talk-files.js pins (writeTo checked its SHA-256)
  ok(bytes.length > 44e6 && bytes.length < 52e6, `file: ${(bytes.length / 1e6).toFixed(1)} MB (${TALK_VERSION}/${TALK_FILE})`);
}

if (bytes) { // Phonon's own decoder (erf gelu) and flow head (one step from the noise); no steady whine at 3.6 kHz standing out of the voice
  const pack = unpack(bytes), tts = makeTTS(pack);
  ok(pack.mimi?.gelu === 'erf' && pack.flow?.head === 'lsd' && pack.flow?.d === 512, `model: Phonon's (flow d ${pack.flow?.d}, ${pack.flow?.layers} layers, decoder ${pack.mimi?.layers} layers)`);
  const stand = x => { const r = 24000, lv = f => { let c = 0, q = 0; for (let i = 0; i < x.length; i++) { const w = .5 - .5 * Math.cos(2 * Math.PI * i / x.length); c += w * x[i] * Math.cos(2 * Math.PI * f * i / r); q += w * x[i] * Math.sin(2 * Math.PI * f * i / r); } return c * c + q * q; };
    let side = 0; for (const o of [-60, -45, -30, 30, 45, 60]) side += lv(3600 + o); return 10 * Math.log10(lv(3600) / (side / 6)); };
  let w = 0;
  for (const [v, sd] of [['maeve', 2], ['hugh', 3], ['zoey', 4]]) { const l = tts.line('There is a lantern by the door, if you want it.', v, { rnd: seeded(sd) }), ps = []; let c; while ((c = l.next())) ps.push(c); const a = new Float32Array(ps.length * 1920); ps.forEach((p, i) => a.set(p, i * 1920)); w += stand(a); }
  ok(w / 3 < 9, `decoder: the 3.6 kHz line stands ${(w / 3).toFixed(1)} dB above the sound beside it (the 7M's own decoder: about 17)`);
}

if (bytes && process.argv.includes('--browser')) await inBrowser();

console.log(fails ? `${fails} failed` : 'all passed');
process.exit(fails ? 1 : 0);

/** Middle pitch in Hz of the voiced parts (YIN). */
function f0(a, sr) { const out = pitches(a, sr).sort((x, y) => x - y); return out[out.length >> 1] || 0; }
/** The pitch of each voiced 20 ms, in Hz. */
function pitches(a, sr) {
  const W = 1024, out = [], minL = Math.floor(sr / 400), maxL = Math.floor(sr / 60), d = new Float32Array(maxL + 1);
  let peak = 0; for (const x of a) peak = Math.max(peak, Math.abs(x));
  const quiet = (peak * .02) ** 2;   // (some voices speak more softly: voiced parts are measured from the line's own peak)
  for (let s = 0; s + W + maxL < a.length; s += 480) {
    let e = 0; for (let i = 0; i < W; i++) e += a[s + i] ** 2; if (e / W < quiet) continue;
    let run = 0;
    for (let L = 1; L <= maxL; L++) { let x = 0; for (let i = 0; i < W; i++) { const q = a[s + i] - a[s + i + L]; x += q * q; } run += x; d[L] = x * L / (run || 1); }
    for (let L = minL; L <= maxL; L++) if (d[L] < .15) { while (L < maxL && d[L + 1] < d[L]) L++; out.push(sr / L); break; }
  }
  return out;
}

/** say() in a page with the built-in voice: it loads in the worker, speaks through the mixer, and casts. */
async function inBrowser() {
  const { chromium } = createRequire(import.meta.url)('playwright'), vite = await import('vite');
  const server = await vite.createServer({ root: ROOT, server: { port: 4187 }, mode: 'bundled', logLevel: 'error' }); await server.listen();
  const b = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
  try {
    const p = await b.newPage(), errs = [];
    p.on('pageerror', e => errs.push(e.message)); p.on('console', m => { if (m.type() === 'error') errs.push(m.text()); });
    await p.addInitScript(() => { window.__gsOwnVoice = true; });
    await p.goto('http://localhost:4187/scripts/talk-test.html');
    const r = await p.evaluate(async () => {
      const s = await import('/src/kit/sound.js'), t = await import('/src/kit/talk.js');
      const up = await t.readyNow(), t0 = performance.now();
      const said = await s.say([.1, 'Door three is opening.'], { voice: 'woman' });
      const ms = performance.now() - t0;
      const words = []; const said2 = await s.say("I'll have that back.", { voice: { kind: 'man', take: 1 }, fx: 'radio', size: 1.15, rate: 1.2, onWord: at => words.push(at) });
      const list = await s.voices();
      // a line of numbers and a made-up name, lively, said twice: the second time it is ready at once (the same take, kept)
      const o = { voice: 'man', lively: 1, respell: { Zorblax: 'zor blacks' } }, line3 = 'Zorblax pays £5.99 at 3:30 pm on the 14th.';
      let t1 = performance.now(); const said3 = await s.say(line3, o); const ms3 = performance.now() - t1;
      // (take 0: the same way again; left out, said again this soon it would come out another way, voice-memory.js)
      t1 = performance.now(); const again = await s.say(line3, { ...o, take: 0 }); const ms4 = performance.now() - t1;
      // a long line comes in pieces: the first (its first sentence) well before the last
      const long = 'Right. The bridge is out, the river is high, and the only other way round is the old mine road, which nobody has used in years.';
      t1 = performance.now(); const head = await t.speak({ text: long, voiceURI: 'gs-voice:toby', fresh: true }); const firstMs = performance.now() - t1;
      let n = head ? 1 : 0; for (let pc = head; pc && !pc.last; pc = await pc.more) n++;
      const lastMs = performance.now() - t1;
      // written ahead: prepare() while nothing is said, then say() starts at once
      const ahead = "We'll need a rope. And a lantern.", oa = { voice: { kind: 'woman', lang: ['en-ES'] } };
      const kept = { text: 'Kept for next time. Twice over.', voiceURI: 'gs-voice:mirko' };
      for (let pc = await t.speak(kept); pc && !pc.last; pc = await pc.more);
      const prepared = await s.prepare(ahead, oa); t1 = performance.now();
      const said5 = await s.say(ahead, oa); const ms5 = performance.now() - t1;
      return { up, said, said2, ms, shaped: s.shaped(), words, n: list.length, first: list[0]?.name, cores: t.ownCores(), speed: t.ownSpeed(), threads: navigator.hardwareConcurrency, said3, ms3, again, ms4,
        pieces: n, firstMs, lastMs, prepared, said5, ms5 };
    });
    ok(r.up === true && r.speed >= 1.4, `page: the voice file loads in the worker, timed at ${r.speed.toFixed(1)}x real time at the start`);
    ok(r.said === true && r.shaped === true, `page: say() speaks with the built-in voice through the mixer (${(r.ms / 1000).toFixed(1)} s from the call to the last word)`);
    ok(r.said2 === true && r.words.length === 4, `page: a cast, shaped, faster line speaks with its words timed (${r.words.join(', ')})`);
    ok(r.n === TALK_VOICES.length && /built in/.test(r.first), `page: voices() lists the built-in ones (${r.first})`);
    ok(r.pieces >= 2 && r.firstMs < r.lastMs * .6, `page: a long line in ${r.pieces} pieces, the first in ${(r.firstMs / 1000).toFixed(2)} s, all in ${(r.lastMs / 1000).toFixed(2)} s`);
    ok(r.prepared === true && r.said5 === true, 'page: prepare() writes a line ahead and say() then says it');
    // a new launch: the lines said before come from the kept takes
    await p.reload();
    const k = await p.evaluate(async () => {
      const t = await import('/src/kit/talk.js'); await t.readyNow();
      const t0 = performance.now(), head = await t.speak({ text: 'Kept for next time. Twice over.', voiceURI: 'gs-voice:mirko' });
      return { ms: performance.now() - t0, ok: !!head };
    });
    ok(k.ok && k.ms < 400, `page: after a reload, a line said before comes from the kept take (${k.ms.toFixed(0)} ms)`);
    // the time is kept beside the file, not over it (cache storage ignores a '#': until 11-23 '#speed' replaced the 48 MB
    // file, so every launch fetched it and timed it again)
    const keptFile = await p.evaluate(async () => {
      const f = await import('/src/kit/talk-files.js'), url = new URL(`ml/${f.TALK_VERSION}/${f.TALK_FILE}`, location.href).href, c = await caches.open('gs-talk');
      const file = await c.match(url), time = await c.match(`${url}.speed`);
      return { bytes: file ? (await file.arrayBuffer()).byteLength : 0, time: time ? +(await time.text()) : 0 };
    });
    ok(keptFile.bytes > 40e6 && keptFile.time > 0, `page: the file stays kept (${(keptFile.bytes / 1e6).toFixed(1)} MB) with its time beside it (${keptFile.time.toFixed(1)}x)`);
    // a device timed slow once (a big game running the first time it spoke) still speaks with it, through the mixer: until
    // 11-23 a time under 1.4x turned it off and the device's own voice spoke (the radio's DJs too)
    await p.evaluate(async () => {
      const f = await import('/src/kit/talk-files.js'), url = new URL(`ml/${f.TALK_VERSION}/${f.TALK_FILE}`, location.href).href;
      await (await caches.open('gs-talk')).put(`${url}.speed`, new Response('0.6'));
    });
    await p.reload();
    const slow = await p.evaluate(async () => {
      const s = await import('/src/kit/sound.js'), t = await import('/src/kit/talk.js');
      const up = await t.readyNow(), speed = t.ownSpeed();
      const said = await s.say('Kerbside eighty eight. Hits for the road!', { voice: { kind: 'woman' }, fx: { like: 'bright', low: 140, squeeze: .85 }, effort: 0 });
      return { up, speed, said, shaped: s.shaped() };
    });
    ok(slow.up === true && slow.speed < 1 && slow.said === true && slow.shaped === true, `page: a device timed slow (${slow.speed.toFixed(1)}x, kept from before) still speaks with the built-in voice`);
    // lip sync (say().heard(), skin.js Face): the mouth follows the sound as it is heard, shut before it starts and in
    // the pause between sentences, open with the words
    const lips = await p.evaluate(async () => {
      const s = await import('/src/kit/sound.js'), t0 = performance.now(), seen = [];
      const line = s.say('Wait for it. There we go, right on time.', { voice: { kind: 'man' }, fresh: true });
      let first = null;
      const tick = setInterval(() => { const h = line.heard(); if (!h) return; if (h.heard && first == null) first = performance.now() - t0; seen.push({ ms: performance.now() - t0, lv: h.level, heard: h.heard, at: h.at }); }, 10);
      const said = await line; clearInterval(tick);
      const on = seen.filter(x => x.heard), loud = on.filter(x => x.lv > .3).length, shut = on.filter(x => x.lv < .02).length;
      // the pause after "it.": a run of 120 ms or more shut while the place in the words is near the full stop
      let run = 0, pause = 0; for (const x of on) { if (x.lv < .02 && x.at >= 8 && x.at <= 18) { run += 10; pause = Math.max(pause, run); } else run = 0; }
      return { said, first, before: seen.filter(x => !x.heard).every(x => x.lv === 0), loud: loud / Math.max(1, on.length), shut: shut / Math.max(1, on.length), pause, ats: on.length ? [on[0].at, on[on.length - 1].at] : null };
    });
    ok(lips.said && lips.first > 0 && lips.before, `page: the mouth is shut until the voice is heard (${(lips.first / 1000).toFixed(2)} s in)`);
    ok(lips.loud > .3 && lips.shut > .05 && lips.pause >= 100, `page: then open with the words (${(lips.loud * 100).toFixed(0)}% of the time), shut in the pause after the first sentence (${lips.pause} ms)`);
    ok(lips.ats && lips.ats[0] < 3 && lips.ats[1] > 25, `page: and the place in the words moves through the line (${lips.ats?.map(v => v.toFixed(1)).join(' to ')})`);
    // a browser a test drives keeps its own voices unless the test asks (so the checks don't download the file)
    const plain = await b.newPage();
    await plain.goto('http://localhost:4187/scripts/talk-test.html');
    const own = await plain.evaluate(async () => (await import('/src/kit/talk.js')).ownVoice());
    await plain.close();
    ok(own === false, 'page: a browser driven by a test uses its own voices unless asked');
    ok(r.cores === (r.threads >= 8 ? 3 : r.threads >= 4 ? 2 : 1), `page: ${r.cores} worker${r.cores > 1 ? 's' : ''} write the voice (${r.threads} threads here)`);
    ok(r.said3 === true && r.again === true && r.ms4 < r.ms3, `page: numbers, a respelled name and lively said (${(r.ms3 / 1000).toFixed(1)} s), the same line again from the kept take (${(r.ms4 / 1000).toFixed(1)} s)`);
    ok(!errs.length, 'page: no errors' + (errs.length ? ': ' + errs.join(' | ') : ''));
  } finally { await b.close(); await server.close(); }
}

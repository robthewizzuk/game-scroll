// Hears how a name comes out of the built-in voice (talk.js; Phonon 31M), so a respelling for say()'s `respell` can be
// picked by ear and by numbers rather than guessed: every way of writing it, in a line, in several voices.
//   node scripts/say-as.mjs <out dir> "<line, with {} where the name goes>" <spelling> [<spelling>...] [--voices a,b,c] [--seeds 2]
//   node scripts/say-as.mjs /tmp/names "Hi, I'm {}. Want to play?" Reverie Revvery "rev uh ree"
// Writes <out dir>/<spelling>__<voice>__<seed>.wav (24 kHz mono) and prints, for each spelling, the word pieces the model
// reads it as and how long the name took (from the sound: voice-fx.js marksFrom), as a table and in <out dir>/report.json.
// A name said in pieces ("rev uh ree") is several words to the model: it reads each as one and pauses between them, so
// it comes out slower than the same sounds in one word; the name's seconds show it. Needs the voice file (ml-cache/,
// made by scripts/talk-pack.mjs from Hugging Face the first time).
import { mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { TALK_VOICES } from '../src/kit/talk-files.js';
import { unpack } from '../src/kit/talk-pack.js';
import { makeTTS, seeded } from '../src/kit/pocket-tts.js';
import { spoken } from '../src/kit/say-words.js';
import { marksFrom } from '../src/kit/voice-fx.js';
import { writeTo } from './talk-pack.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2), flag = (n, d) => { const i = args.indexOf(n); if (i < 0) return d; const v = args[i + 1]; args.splice(i, 2); return v; };
const voicesArg = flag('--voices', ''), seeds = Math.max(1, +flag('--seeds', 1) || 1);
const [out, line, ...names] = args;
if (!out || !line || !line.includes('{}') || !names.length) {
  console.log('node scripts/say-as.mjs <out dir> "<line with {}>" <spelling> [<spelling>...] [--voices a,b,c] [--seeds n]');
  process.exit(1);
}
// a spread of voices by default: the first British and American woman and man, a French and a German accent, a character
const pick = (kind, lang) => TALK_VOICES.filter(v => v.kind === kind && (!lang || v.lang === lang)).sort((a, b) => (b.mos ?? 0) - (a.mos ?? 0))[0]?.name;
const voices = voicesArg ? voicesArg.split(',').map(s => s.trim()).filter(Boolean)
  : [pick('woman', 'en-GB'), pick('man', 'en-GB'), pick('woman', 'en-US'), pick('man', 'en-US'), pick('woman', 'en-FR'), pick('man', 'en-DE'), 'fairy_godmother'];
for (const v of voices) if (!TALK_VOICES.some(x => x.name === v)) { console.log(`no voice called ${v}`); process.exit(1); }

const tts = makeTTS(unpack(readFileSync(await writeTo(join(ROOT, 'ml-cache')))));
const say = (text, voice, seed) => { const l = tts.line(text, voice, { rnd: seeded(seed) }), parts = []; let c, n = 0; while ((c = l.next())) { parts.push(c); n += c.length; } const a = new Float32Array(n); n = 0; for (const p of parts) { a.set(p, n); n += p.length; } return a; };
const wav = (x, rate) => {
  const b = Buffer.alloc(44 + x.length * 2);
  b.write('RIFF', 0); b.writeUInt32LE(36 + x.length * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(rate, 24); b.writeUInt32LE(rate * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(x.length * 2, 40);
  for (let i = 0; i < x.length; i++) b.writeInt16LE(Math.round(Math.max(-1, Math.min(1, x[i])) * 32767), 44 + i * 2);
  return b;
};
const file = s => s.replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '') || 'x';

mkdirSync(out, { recursive: true });
const report = [];
for (const name of names) {
  const text = spoken(line.replace('{}', name)), pieces = tts.tokenizer.encode(name).map(id => tts.tokenizer.decode([id]));
  // the name's words, and the word after it: its time is from its first word's start to the next word's start
  const start = text.indexOf(name), nWords = name.split(/\s+/).length, row = { name, pieces, seconds: [], line: [] };
  for (const voice of voices) for (let seed = 1; seed <= seeds; seed++) {
    const x = say(text, voice, seed), secs = x.length / tts.rate, marks = marksFrom(text, x, tts.rate);
    const k = marks.findIndex((at, i) => i % 2 === 0 && at === start);
    const t0 = k >= 0 ? marks[k + 1] : NaN, t1 = k >= 0 ? (marks[k + 1 + nWords * 2] ?? secs) : NaN;
    row.seconds.push(+(t1 - t0).toFixed(2)); row.line.push(+secs.toFixed(2));
    writeFileSync(join(out, `${file(name)}__${voice}__${seed}.wav`), wav(x, tts.rate));
  }
  const mean = a => a.reduce((s, v) => s + v, 0) / a.length;
  row.meanSeconds = +mean(row.seconds.filter(Number.isFinite)).toFixed(2); row.meanLine = +mean(row.line).toFixed(2);
  report.push(row);
  console.log(`${name.padEnd(16)} pieces ${JSON.stringify(pieces).padEnd(34)} name ~${row.meanSeconds.toFixed(2)} s, line ${row.meanLine.toFixed(2)} s`);
}
writeFileSync(join(out, 'report.json'), JSON.stringify({ line, voices, seeds, report }, null, 1));
console.log(`\n${names.length * voices.length * seeds} files in ${out} (voices: ${voices.join(', ')})`);

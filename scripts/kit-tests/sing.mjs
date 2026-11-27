// Kit test part "sing": node scripts/kit-test.mjs sing   (every part: npm run kit-test)
import assert from 'node:assert/strict';

// singing: syllables counted, a made-up spoken line laid on a tune lands on its notes and lasts as long as the tune
{
  const { syllables, countOf, share, sing, findSyllables } = await import('../../src/kit/sing.js'), { pitchOf } = await import('../../src/kit/voice-pitch.js');
  const { singOf } = await import('../../src/kit/talk.js');
  const split = t => syllables(t).map(s => s.text).join('-');
  assert.equal(split('Twinkle twinkle little star'), 'Twin-kle-twin-kle-lit-tle-star');
  assert.equal(split('Reverie sings a melody'), 'Re-ve-rie-sings-a-me-lo-dy');
  assert.equal(split('Shining brighter when you smile, nothing, birthday, going'), 'Shi-ning-brigh-ter-when-you-smile-no-thing-birth-day-go-ing');
  for (const [w, n] of [['cake', 1], ['make', 1], ['wonder', 2], ['beautiful', 3], ['the', 1], ['happy', 2], ['birthday', 2], ['Revurry', 3], ['jumped', 1], ['wanted', 2],
    ['you', 1], ['are', 1], ['smile', 1], ['little', 2], ['lion', 2], ['diamond', 2], ['playing', 2], ['wishes', 2], ['cakes', 1]]) assert.equal(countOf(w), n, w);
  for (const s of syllables("Don't stop, it's only 7!")) assert.ok(s.end > s.at && s.text.length, 'each syllable has letters');
  // sharing notes: one each; a run on the last; syllables sharing a note split it
  const N = [0, 1, 2, 3].map(i => ({ midi: 60 + i, at: i * .5, len: .5 }));
  assert.deepEqual(share(4, N).map(p => p.length), [1, 1, 1, 1]);
  assert.deepEqual(share(2, N).map(p => p.length), [1, 3]);
  const s8 = share(8, N); assert.equal(s8.length, 8); assert.ok(Math.abs(s8[1][0].at - .25) < 1e-9 && s8[1][0].len === .25, 'two syllables on a note share it');
  // the tune as the worker takes it: rounded, kept in range, null when empty
  assert.equal(singOf([]), null); assert.equal(singOf(null), null);
  assert.deepEqual(singOf([[60, 0, .5004], { midi: 200, at: -1, len: 1 }]).notes, [[60, 0, .5], [96, 0, 1]]);
  // a spoken line made up here: six syllables, a hiss then a buzzing vowel each, its pitch wandering about 130 Hz
  const R = 24000, x = new Float32Array(R * 2); let t = 0, ph = 0, seed = 7;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647 - .5; };
  for (let s = 0; s < 6; s++) {
    for (let i = 0; i < .05 * R; i++) x[Math.round(t * R) + i] += rnd() * .1;
    t += .05; const f = 130 + 20 * Math.sin(s), v = .18;
    for (let i = 0; i < v * R; i++) { ph += f / R; const p = ph % 1; x[Math.round(t * R) + i] += Math.sin(Math.PI * i / (v * R)) * .5 * Math.exp(-p * 8) * Math.sin(2 * Math.PI * p * 5); }
    t += v + .04;
  }
  assert.equal(findSyllables(x, R, 6).length, 6);
  const notes = [57, 60, 62, 64, 62, 60].map((m, i) => ({ midi: m, at: i * .5, len: i === 5 ? 1 : .45 }));
  const y = sing(x, R, 'one two three four five six', notes, { fit: false, vibrato: 0 }), f0 = pitchOf(y, R);
  assert.ok(Math.abs(y.length / R - (3.5 + .3)) < .02, `as long as the tune and its ring (${(y.length / R).toFixed(2)} s)`);
  for (const n of notes) {
    const hz = [...f0.slice(Math.round((n.at + .15) * 100), Math.round((n.at + .35) * 100))].filter(Boolean).sort((p, q) => p - q), got = hz[hz.length >> 1];
    const cents = 1200 * Math.log2(got / (440 * 2 ** ((n.midi - 69) / 12)));
    assert.ok(hz.length >= 15 && Math.abs(cents) < 30, `note ${n.midi} sung at ${got?.toFixed(1)} Hz (${cents.toFixed(0)} cents out)`);
  }
  // the long last note holds its vowel (voiced most of its length), and fit moves the tune to the voice by whole octaves
  const held = [...f0.slice(255, 345)].filter(Boolean).length; assert.ok(held > 75, `the last note is held (${held} of 90 frames voiced)`);
  const hi = sing(x, R, 'one two three four five six', notes.map(n => ({ ...n, midi: n.midi + 24 })), { vibrato: 0 }), fh = pitchOf(hi, R);
  const g = [...fh.slice(15, 35)].filter(Boolean).sort((p, q) => p - q)[10];
  assert.ok(Math.abs(1200 * Math.log2(g / 220)) < 30 || Math.abs(1200 * Math.log2(g / 110)) < 30, `fit sings two octaves up within the voice (${g?.toFixed(1)} Hz)`);
  assert.equal(sing(x, R, 'one', []), x, 'no tune: the line as said');
}

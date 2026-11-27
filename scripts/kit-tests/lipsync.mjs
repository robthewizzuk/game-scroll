// Kit test part "lipsync": node scripts/kit-test.mjs lipsync   (every part: npm run kit-test)
// A mouth that follows the sound it says (voice-fx.js mouthTrack, sound.js say().heard(), skin.js Face): shut before the
// voice is heard and in its pauses, open with its syllables, and shaped by the letter being said.
import assert from 'node:assert/strict';

const { mouthTrack } = await import('../../src/kit/voice-fx.js');
const { Face, shapes } = await import('../../src/kit/skin.js');
const { Mesh, SphereGeometry } = await import('three');

{ // the track: open where it is loud, shut in the gaps, a hiss is a hiss
  const rate = 24000, x = new Float32Array(rate * 1.2);
  let s = 0x2545f491; const rnd = () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return (s >>> 0) / 2147483648 - 1; };
  // 0.1-0.4 s a vowel (220 Hz with its harmonics), 0.4-0.6 s nothing, 0.6-0.8 s a hiss, 0.8-1.1 s a quieter vowel
  for (let i = 0; i < x.length; i++) {
    const t = i / rate, v = Math.sin(2 * Math.PI * 220 * t) + .5 * Math.sin(2 * Math.PI * 440 * t) + .25 * Math.sin(2 * Math.PI * 660 * t);
    x[i] = t >= .1 && t < .4 ? .3 * v : t >= .6 && t < .8 ? .08 * rnd() : t >= .8 && t < 1.1 ? .12 * v : 0;
  }
  const m = mouthTrack(x, rate), at = t => m.open[Math.round(t / m.hop)], hs = t => m.hiss[Math.round(t / m.hop)];
  assert.ok(Math.abs(m.hop - .01) < 1e-9 && m.open.length === 120, 'a frame every 10 ms');
  assert.ok(at(.05) === 0 && at(.5) === 0 && at(1.15) === 0, `shut before, between and after (${at(.05)}, ${at(.5)}, ${at(1.15)})`);
  assert.ok(at(.25) > .8 && at(.95) > .3 && at(.95) < at(.25), `open with the vowels, less for the quieter one (${at(.25).toFixed(2)}, ${at(.95).toFixed(2)})`);
  assert.ok(hs(.7) > .8 && hs(.25) < .1, `a hiss is heard as one, a vowel isn't (${hs(.7).toFixed(2)}, ${hs(.25).toFixed(2)})`);
  assert.ok(at(.7) < at(.25), 'a hiss opens the mouth less than a vowel');
  // the level it was written at doesn't matter
  const y = x.map(v => v * .1), n = mouthTrack(y, rate);
  assert.ok(Math.abs(n.open[25] - m.open[25]) < .02, 'the same mouth from a quieter take');
  assert.ok(mouthTrack(new Float32Array(0), rate).open.length === 0 && mouthTrack(new Float32Array(rate), rate).open.every(v => v === 0), 'silence: a shut mouth');
}

{ // the face: shut until the line is heard, then as open as the sound, shaped by its letters
  const geo = shapes(new SphereGeometry(1, 8, 6), { open: (p, o) => o.set(0, p.y * .1, 0), wide: (p, o) => o.set(p.x * .1, 0, 0), round: (p, o) => o.set(0, 0, p.z * .1) });
  const mesh = new Mesh(geo), face = new Face(mesh, { blinkEvery: 0 }), I = mesh.morphTargetDictionary, inf = mesh.morphTargetInfluences;
  let h = { level: 0, hiss: 0, at: 0, heard: false }, starts = 0;
  const text = 'Hello, I am Reverie.';
  // (what Face.say makes, with a line whose heard() the test sets: say() itself needs a browser's sound)
  face.line = { v: [], t: 0, i: 0, text, started: false, p: { heard: () => h }, onStart: () => starts++ };
  const run = (s = .3) => { for (let t = 0; t < s; t += 1 / 60) face.update(1 / 60); };
  run(1.5);
  assert.ok(inf[I.open] < .01 && starts === 0, `shut while the voice is still being written (${inf[I.open].toFixed(3)})`);
  h = { level: .9, hiss: 0, at: 1, heard: true }; run();   // the e of Hello
  assert.ok(inf[I.open] > .5 && inf[I.wide] > .5 && starts === 1, `open and wide on "e" (${inf[I.open].toFixed(2)}, ${inf[I.wide].toFixed(2)}), started once`);
  h = { level: .9, hiss: 0, at: 4, heard: true }; run();   // the o
  assert.ok(inf[I.round] > .6 && inf[I.wide] < .2, `rounded on "o" (${inf[I.round].toFixed(2)})`);
  h = { level: 0, hiss: 0, at: 5, heard: true }; run();    // the pause at the comma
  assert.ok(inf[I.open] < .02 && inf[I.round] < .02, 'shut in a pause');
  h = { level: .8, hiss: 0, at: 10, heard: true }; run();  // the m of "am": lips together
  assert.ok(inf[I.open] < .15, `nearly shut on "m" (${inf[I.open].toFixed(2)})`);
  h = null; run();
  assert.ok(face.line && inf[I.open] < .02, 'between its parts: shut, still its line');
  assert.ok(starts === 1, 'onStart once');
}

{ // a phone voice that says where its words are (no sound for the kit to read): the guessed timing, from its first word
  const geo = shapes(new SphereGeometry(1, 8, 6), { open: (p, o) => o.set(0, p.y * .1, 0), wide: () => {}, round: () => {} });
  const mesh = new Mesh(geo), face = new Face(mesh, { blinkEvery: 0 }), inf = mesh.morphTargetInfluences, I = mesh.morphTargetDictionary;
  const { visemes } = await import('../../src/kit/skin.js');
  face.line = { v: visemes('Ah ah ah ah ah ah'), t: 0, i: 0, text: 'Ah ah ah ah ah ah', started: false, p: { heard: () => null } };
  let peak = 0; for (let k = 0; k < 30; k++) { face.update(1 / 60); peak = Math.max(peak, inf[I.open]); }
  assert.ok(peak < .01, 'waits for the first word');
  face.start(face.line);
  for (let k = 0; k < 30; k++) { face.update(1 / 60); peak = Math.max(peak, inf[I.open]); }
  assert.ok(peak > .5, `then moves (${peak.toFixed(2)})`);
}

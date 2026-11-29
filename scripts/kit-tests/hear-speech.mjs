// Kit test part "hear-speech": node scripts/kit-test.mjs hear-speech   (every part: npm run kit-test)
// The on-device speech recogniser's sums (speech-fbank.js): the Kaldi filterbank, word pieces, the words a game favours,
// tidying. (The models themselves run in a browser worker: their files come from the games host.)
import assert from 'node:assert/strict';

const { OnlineFbank, fft512, parseTokens, decodeBpe, buildHotwordBoosts, tidy, FBANK_CONFIG } = await import('../../src/kit/speech-fbank.js');
{
  // the FFT: a cosine at bin 8 lands in bins 8 and 504
  const re = new Float32Array(512), im = new Float32Array(512);
  for (let i = 0; i < 512; i++) re[i] = Math.cos(2 * Math.PI * 8 * i / 512);
  fft512(re, im);
  assert.ok(Math.abs(re[8] - 256) < 1e-2 && Math.abs(re[504] - 256) < 1e-2 && Math.abs(re[3]) < 1e-3, 'fft512');
  // frames every 10 ms of 25 ms: 1 s of sound is 98 frames
  const fb = new OnlineFbank(), sr = FBANK_CONFIG.SR, s = new Float32Array(sr);
  for (let i = 0; i < sr; i++) s[i] = .3 * Math.sin(2 * Math.PI * 1000 * i / sr);
  fb.acceptWaveform(s.subarray(0, 7000)); fb.acceptWaveform(s.subarray(7000));
  assert.equal(fb.numFrames, Math.floor((sr - 400) / 160) + 1, 'a frame every 10 ms, fed in any pieces');
  const chunk = fb.popChunk(10, 7);
  assert.equal(chunk.length, 800); assert.equal(fb.numFrames, 98 - 7, 'popChunk keeps the overlap');
  // a 1 kHz tone is loudest in the mel band round 1 kHz, and silence sits at the floor
  const f = chunk.subarray(0, 80); let best = 0; for (let b = 1; b < 80; b++) if (f[b] > f[best]) best = b;
  assert.ok(best > 20 && best < 32, 'a 1 kHz tone peaks in its band: ' + best);
  const q = new OnlineFbank(); q.acceptSilence(800);
  assert.ok(Math.abs(q.popChunk(1, 1)[0] - Math.log(1e-10)) < 1e-3, 'silence is the energy floor');
}
{
  const tokens = parseTokens('<blk> 0\n<sos/eos> 1\n<unk> 2\n▁THE 3\n▁DRAG 4\nON 5\n▁PIP 6\nS 7\n');
  assert.equal(tokens[4], '▁DRAG'); assert.equal(decodeBpe([3, 4, 5, 0, 6, 7], tokens), 'THE DRAGON PIPS');
  const b = buildHotwordBoosts(['dragon', 'pip'], tokens, 1.2);
  assert.ok(b.get(4) === 1.2 && b.get(6) === 1.2 && !b.has(3), 'the pieces of words a game expects are favoured');
  assert.equal(tidy('  LEG   GO tower ', [[/\bleg\s+go\b/g, 'lego']]), 'lego tower', 'tidy lower-cases and applies the fixes');
}
console.log('hear-speech: fft, filterbank frames and bands, word pieces, favoured words, tidy ok');

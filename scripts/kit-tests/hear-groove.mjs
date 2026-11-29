// Kit test part "hear-groove": node scripts/kit-test.mjs hear-groove   (every part: npm run kit-test)
// Hearing the beat (groove.js BeatTracker) on made-up music: a kick and hi-hat pattern at known tempos, with noise, a
// tempo change and silence.
import assert from 'node:assert/strict';

const { BeatTracker, Groove } = await import('../../src/kit/groove.js');
let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
function song(tr, { bpm, from = 0, secs, offset = 0, noise = .3, hats = true }) {
  const hop = .01, spb = 60 / bpm;
  for (let t = from; t < from + secs; t += hop) {
    const b = (t - offset) / spb, ph = b - Math.floor(b);
    const kick = Math.exp(-ph * spb / .05), hph = (b + .5) - Math.floor(b + .5), hat = hats ? Math.exp(-hph * spb / .03) * .6 : 0;
    tr.push([Math.log(1e-3 + kick * 2 + rnd() * noise * .2), Math.log(1e-3 + hat + kick * .3 + rnd() * noise * .2)], t);
  }
  return from + secs;
}
for (const bpm of [84, 100, 120, 150, 172]) {
  const tr = new BeatTracker(), offset = rnd() * .5, end = song(tr, { bpm, secs: 10, offset });
  // (twice the tempo is fine for dancing: a slow song with hi-hats between its beats is danced in double time)
  assert.ok((Math.abs(tr.bpm - bpm) < 1.5 || Math.abs(tr.bpm - 2 * bpm) < 3) && tr.confidence > .3, `${bpm} bpm heard as ${tr.bpm.toFixed(1)} (sure ${tr.confidence.toFixed(2)})`);
  const w = tr.where(end), spb = 60 / tr.bpm; let d = ((end - offset) / spb) % 1 - w.phase; d -= Math.round(d);
  assert.ok(Math.abs(d) < .1, `${bpm} bpm: on the beat, ${(Math.abs(d) * 100).toFixed(0)}% of a beat out`);
}
{
  const tr = new BeatTracker(); let t = song(tr, { bpm: 96, secs: 8 }); song(tr, { bpm: 132, from: t, secs: 8, offset: t + .13 });
  assert.ok(Math.abs(tr.bpm - 132) < 1.5, `a new song at 132 after 96: heard ${tr.bpm.toFixed(1)}`);
}
{
  const tr = new BeatTracker(); for (let t = 0; t < 8; t += .01) tr.push([Math.log(1e-3 + rnd() * .3), Math.log(1e-3 + rnd() * .3)], t);
  assert.ok(tr.confidence < .15, 'noise alone is not a beat');
  const q = new BeatTracker(); for (let t = 0; t < 8; t += .01) q.push([-9, -9], t);
  assert.ok(!q.bpm, 'silence has no tempo');
}
{
  // with no microphone: the steady beat of its own, and onBeat on each new one
  const g = new Groove({ steady: 120 }); let beats = 0; g.onBeat(() => beats++);
  for (let i = 0; i < 120; i++) g.now(1 / 60);
  assert.ok(beats >= 4 && beats <= 5 && g.now(0).sure === 0, 'the steady beat: ' + beats);
}
console.log('hear-groove: tempos, on the beat, a new song, noise, silence, the steady beat ok');

// Kit test part "rhythm": node scripts/kit-test.mjs rhythm   (every part: npm run kit-test)
import assert from 'node:assert/strict';

{
  const { Chart } = await import('../../src/kit/rhythm.js');
  const ch = new Chart(`x . x = | = . . x\n. x . . | . . x .`, { bpm: 120, per: 2 });
  assert.equal(ch.notes.length, 5); assert.equal(ch.lanes, 2);
  assert.equal(ch.hit(0, 0.02).result, 'perfect'); assert.equal(ch.hit(1, .25 + .07).result, 'good'); assert.equal(ch.hit(0, 2), null);
  assert.equal(ch.notes.find(n => n.lane === 0 && n.time === .5).hold, .25 * 2, 'holds join on');
  assert.equal(ch.missed(5).length, 3); assert.equal(ch.combo, 0); assert.equal(ch.best, 2);
  console.log('rhythm: chart, perfect/good, holds, misses, combo ok');
}

// timed words for singing along (lrc.js)
{
  const { parseLrc, lineAt } = await import('../../src/kit/lrc.js');
  const song = parseLrc('[ti:Made Up]\n[ar:Someone]\n[offset:+500]\n[00:01.50]First <00:01.50>line <00:02.00>here\n[00:04.00][00:10.00]Chorus\n[00:07:25]Third\nno time');
  assert.equal(song.title, 'Made Up'); assert.equal(song.lines.length, 4, 'a line with two times is copied');
  assert.ok(Math.abs(song.lines[0].at - 1) < 1e-9 && song.lines[0].words[1].at === 1.5, 'the offset brings words sooner');
  assert.ok(Math.abs(song.lines[2].at - 6.75) < 1e-9, 'mm:ss:xx times');
  const n = lineAt(song, 4); assert.equal(n.line.text, 'Chorus'); assert.equal(n.next.text, 'Third'); assert.ok(n.k > 0 && n.k < .3);
  assert.equal(lineAt(song, 0).line, null); assert.equal(parseLrc('just words'), null);
  console.log('rhythm: LRC lines, word times, offset, copies and lineAt ok');
}

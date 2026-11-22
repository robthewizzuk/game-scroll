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

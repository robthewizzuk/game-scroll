// Kit test part "prof": node scripts/kit-test.mjs prof   (every part: npm run kit-test)
import assert from 'node:assert/strict';

// where the phone's time goes (prof.js): each part counts only its own time, and off it counts nothing
{
  const { PROF, timed, span, take, resetProf } = await import('../../src/kit/prof.js');
  const busy = ms => { const t = performance.now(); while (performance.now() - t < ms); };
  class Thing { constructor() { this.n = 0; } step(a, b) { this.n++; busy(4); return a + b; } }
  timed(Thing.prototype, 'step', 'test part'); timed(Thing.prototype, 'step', 'again');   // (a second mark is ignored)
  const t = new Thing();
  resetProf(); PROF.on = false; assert.equal(t.step(1, 2), 3); const off = {}; take(off);
  assert.ok(!Object.keys(off).length && t.n === 1, 'off: the method runs as it was, nothing is counted');
  PROF.on = true; take();
  const out = {}; span('outer', () => { busy(3); t.step(2, 3); }); const inside = take(out);
  assert.ok(out['test part'] >= 3.5 && out.outer >= 2.5 && out.outer < out['test part'] + 3, 'a part inside another counts only for itself: ' + JSON.stringify(out));
  assert.ok(Math.abs(inside - (out.outer + out['test part'])) < .5, 'and the parts add up to the time spent in all of them');
  let threw = false; Thing.prototype.bad = function () { busy(1); throw new Error('x'); }; timed(Thing.prototype, 'bad', 'bad part');
  try { t.bad(); } catch (_) { threw = true; } const b = {}; take(b);
  assert.ok(threw && b['bad part'] > .5 && t.step(1, 1) === 2, 'a method that throws still throws, and its time is counted');
  assert.equal(Thing.prototype.step.name, 'step', 'a timed method keeps its name for stack traces');
  PROF.on = false; resetProf();
  console.log('prof: time by part, nested parts, off costs nothing ok');
}

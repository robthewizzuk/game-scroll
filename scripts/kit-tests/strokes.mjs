// Kit test part "strokes": node scripts/kit-test.mjs strokes   (every part: npm run kit-test)
import assert from 'node:assert/strict';

{
  const { Shapes, Stroke, simplify } = await import('../../src/kit/strokes.js');
  const shapes = new Shapes(); let ok = 0;
  const arc = (k, f) => Array.from({ length: k }, (_, i) => f(i / (k - 1)));
  const tests = { circle: arc(40, u => [200 + Math.cos(u * 6.28) * 80, 300 + Math.sin(u * 6.28) * 70]), line: arc(20, u => [100 + u * 200, 300 + u * 30]), wave: arc(40, u => [100 + u * 200, 300 + Math.sin(u * 12.5) * 25]) };
  for (const [k, pts] of Object.entries(tests)) if (shapes.match(pts).name === k) ok++;
  assert.equal(ok, 3, 'recognises circle, line and wave');
  const st = new Stroke(); for (let i = 0; i < 50; i++) st.add(Math.cos(i / 49 * 6.3) * 60, Math.sin(i / 49 * 6.3) * 60); assert.ok(st.closed && Math.abs(st.turns) > .8, 'a loop is closed with about one turn');
  assert.equal(simplify([[0, 0], [5, .1], [10, 0]], 1).length, 2);
  console.log('strokes: shapes, loops, simplify ok');
}

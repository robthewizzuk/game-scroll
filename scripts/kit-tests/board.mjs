// Kit test part "board": node scripts/kit-test.mjs board   (every part: npm run kit-test)
import assert from 'node:assert/strict';

// ---- round 6 game kits
{
  const { Board } = await import('../../src/kit/board.js');
  let n = 0; const b = new Board(6, 6, { fill: () => ({ kind: n++ % 4 }) });
  b.settle(); assert.equal(b.matches().length, 0, 'settle leaves no matches');
  const g = new Board(5, 1); ['a', 'a', 'a', 'b', 'a'].forEach((k, c) => g.put(c, 0, { kind: k }));
  const m = g.matches(); assert.equal(m.length, 1); assert.equal(m[0].size, 3);
  const s = new Board(4, 1); [2, 2, null, 4].forEach((k, c) => k && s.put(c, 0, { kind: k }));
  const r = s.slide('left', { merge: (a, c) => a.kind === c.kind && { kind: a.kind * 2 } });
  assert.ok(r.moved); assert.equal(s.get(0, 0).kind, 4); assert.equal(s.get(1, 0).kind, 4); assert.equal(s.get(2, 0), null);
  const f = new Board(3, 3); for (let r2 = 0; r2 < 3; r2++) for (let c = 0; c < 3; c++) f.put(c, r2, { kind: c < 2 ? 'x' : 'y' });
  assert.equal(f.flood(0, 0).length, 6, 'flood fill finds the connected group');
  console.log('board: settle, matches, slide and merge, flood ok');
}

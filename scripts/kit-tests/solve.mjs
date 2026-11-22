// Kit test part "solve": node scripts/kit-test.mjs solve   (every part: npm run kit-test)
import assert from 'node:assert/strict';

// gs.solve: a one-answer sudoku made, graded and hinted; a tic-tac-toe opponent that wins and blocks
{
  const { Puzzle, Search } = await import('../../src/kit/solve.js');
  const p = new Puzzle(); for (let i = 0; i < 81; i++) p.cell(i, [1, 2, 3, 4, 5, 6, 7, 8, 9]);
  for (let r = 0; r < 9; r++) { p.allDiff([...Array(9)].map((_, c) => r * 9 + c)); p.allDiff([...Array(9)].map((_, c) => c * 9 + r)); }
  for (let b = 0; b < 9; b++) { const ids = []; for (let i = 0; i < 9; i++) ids.push(((b / 3 | 0) * 3 + (i / 3 | 0)) * 9 + (b % 3) * 3 + i % 3); p.allDiff(ids); }
  const full = p.solve({ rng: 7 }).solution;
  for (let r = 0; r < 9; r++) assert.equal(new Set([...Array(9)].map((_, c) => full[r * 9 + c])).size, 9, 'filled grid rows differ');
  const easy = p.carve(full, { rng: 3, grade: 'easy' });
  assert.ok(p.unique(easy) && p.grade(easy).level === 'easy' && Object.keys(easy).length < 40, 'easy sudoku: one answer, deduction alone');
  assert.ok(!p.unique({}), 'an empty grid has many answers');
  const open = Object.keys(full).map(Number).find(k => !(k in easy)), bad = full[open] % 9 + 1;
  const h = p.hint(easy, { [open]: bad });
  assert.ok(h && h.wrong.includes(open) && h.value === full[h.id], 'hint is right and spots the wrong move');
  const q = new Puzzle(); for (const x of 'abc') q.cell(x, [1, 2, 3, 4, 5, 6, 7, 8, 9]);
  q.allDiff([...'abc']); q.sum([...'abc'], 24); q.rule(['a', 'b'], ([a, b]) => a < b); q.rule(['b', 'c'], ([b, c]) => b < c);
  assert.deepEqual(q.solve({ limit: 5 }), { solution: { a: 7, b: 8, c: 9 }, count: 1 }, 'sums and rules');
  const lines = [[0, 1, 2], [3, 4, 5], [6, 7, 8], [0, 3, 6], [1, 4, 7], [2, 5, 8], [0, 4, 8], [2, 4, 6]];
  const win = b => { for (const [a, c, d] of lines) if (b[a] && b[a] === b[c] && b[a] === b[d]) return b[a]; return null; };
  const g = { moves: s => win(s.b) ? [] : s.b.map((v, i) => v ? null : i).filter(x => x !== null), play: (s, m) => { const b = s.b.slice(); b[m] = s.t; return { b, t: s.t === 'X' ? 'O' : 'X' }; },
    turn: s => s.t, over: s => !!win(s.b) || s.b.every(Boolean), score: (s, who) => { const w = win(s.b); return w ? (w === who ? 100 : -100) : 0; }, winner: s => win(s.b) };
  const S = new Search(g);
  for (const mode of ['minimax', 'mcts']) {
    assert.equal(S.best({ b: ['O', 'O', null, 'X', 'X', null, null, null, null], t: 'X' }, { mode, time: 80, rng: 1 }), 5, mode + ' takes the win');
    assert.equal(S.best({ b: ['O', 'O', null, 'X', null, null, null, null, 'X'], t: 'X' }, { mode, time: 80, rng: 1 }), 2, mode + ' blocks');
  }
  let s = { b: Array(9).fill(null), t: 'X' }; while (!g.over(s)) s = g.play(s, S.best(s, { time: 40 }));
  assert.equal(win(s.b), null, 'perfect play draws');
  // think(): the same answer a few milliseconds at a time (what board games' table.think() runs each frame)
  for (const mode of ['minimax', 'mcts']) {
    const job = S.think({ b: ['O', 'O', null, 'X', 'X', null, null, null, null], t: 'X' }, { mode, time: 80, rng: 1 });
    let steps = 0; while (!job.step(2) && steps < 2000) steps++;
    assert.ok(job.done && job.move === 5 && job.ranked.length === 5, mode + ' think() takes the win in steps');
  }
  {   // a fast phone fills the playout tree (200,000 playouts) before the thinking time is spent: think() has its answer then.
      // (It used to wait for the time to pass, which no longer did once the tree stopped growing, so the opponent never moved.)
    let clock = 0; const job = S.think({ b: ['O', 'O', null, 'X', 'X', null, null, null, null], t: 'X' }, { mode: 'mcts', time: 80, rng: 1, now: () => clock += .0001 });
    let steps = 0; while (!job.step(2) && steps < 2000) steps++;
    assert.ok(job.done && job.move === 5 && job.ranked.length === 5, 'mcts think() has its move once the tree is full, before the time is up (' + steps + ' steps)');
  }
  {   // a step stops wherever its milliseconds run out, even deep inside one move's subtree, and still gets rank()'s answer
    const from = { b: Array(9).fill(null), t: 'X' }, want = S.rank(from, { depth: 9, time: 1e9 });
    let clock = 0; const job = S.think(from, { depth: 9, time: 1e9, now: () => clock += .01 });
    let steps = 0, longest = 0; for (;;) { const c0 = clock; const done = job.step(.2); longest = Math.max(longest, clock - c0); steps++; if (done || steps > 1e6) break; }
    assert.deepEqual(job.ranked, want, 'think() in small steps ranks the moves as rank() does');
    assert.ok(steps > 40, 'think() paused inside the tree (' + steps + ' steps)'); assert.ok(longest < .5, 'no step ran long (' + longest.toFixed(2) + ')');
    const short = S.think(from, { depth: 9, time: 3 }); let n = 0; while (!short.step(1) && n < 1000) n++;
    assert.ok(short.done && short.spent < 30 && g.moves(from).includes(short.move), 'think() stops when its time is up');
  }
  const one = S.think({ b: ['X', 'O', 'X', 'O', 'X', 'O', 'O', 'X', null], t: 'X' }); assert.ok(one.done && one.move === 8 && one.step(), 'think() with one move is done at once');
  console.log('gs.solve ok');
}

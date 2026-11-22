// Kit test part "chess": node scripts/kit-test.mjs chess   (every part: npm run kit-test)
import assert from 'node:assert/strict';

// gs.tabletop.Chess: chess.js rules behind a small API, and the opponent (chess-ai.js) that searches chess.js's inner move list
{
  const { Chess, loadChess } = await import('../../src/kit/chess.js');
  const { bestMove, LEVELS, evaluate } = await import('../../src/kit/chess-ai.js');
  let early = null; try { new Chess(); } catch (e) { early = e; }
  assert.ok(early?.kitLoading, 'Chess before the rules load throws StillLoading');
  await loadChess();
  const { Chess: Rules } = await import('chess.js');
  const raw = new Rules();
  for (const k of ['_moves', '_makeMove', '_undoMove']) assert.equal(typeof raw[k], 'function', 'chess.js still has ' + k + ' (the search needs it: see chess-ai.js before updating chess.js)');
  assert.ok(Array.isArray(raw._board) || raw._board?.length === 128, 'chess.js still has _board'); assert.equal(raw._turn, 'w', 'chess.js still has _turn');
  assert.equal(evaluate(raw), 0, 'the start is level');
  const g = new Chess();
  assert.equal(g.turn, 'w'); assert.equal(g.moves().length, 20, 'twenty first moves'); assert.equal(g.moves('e2').length, 2);
  assert.equal(g.move({ from: 'e2', to: 'e5' }), null, 'an illegal move is refused');
  const m = g.move({ from: 'e2', to: 'e4' }); assert.ok(m && m.san === 'e4' && m.piece === 'p' && !m.captured && g.turn === 'b' && g.count === 1);
  assert.equal(g.at('e4')?.type, 'p'); assert.equal(g.pieces().length, 32);
  assert.equal(g.undo()?.to, 'e4'); assert.equal(g.fen, new Rules().fen(), 'undo puts it back');
  assert.equal(new Chess('not a position').moves().length, 20, 'a damaged save starts a fresh game');
  const castle = new Chess('r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1'); assert.equal(castle.move({ from: 'e1', to: 'g1' })?.castle, 'k', 'castling is flagged');
  const mated = new Chess('7k/5Q2/6K1/8/8/8/8/8 w - - 0 1'); mated.move({ from: 'f7', to: 'g7' }); assert.ok(mated.mate && mated.over && !mated.draw, 'checkmate is seen');
  // the opponent: takes a mate in one, takes a free queen, leaves the position as it found it, and never plays an illegal move
  const mate = new Rules('6k1/5ppp/8/8/8/8/5PPP/R5K1 w - - 0 1'), fen = mate.fen();
  const best = bestMove(mate, { level: 3, rng: () => .5 }); assert.ok(best.from === 'a1' && best.to === 'a8', 'mate in one: ' + JSON.stringify(best)); assert.equal(mate.fen(), fen, 'the search leaves the game as it was');
  const free = bestMove(new Rules('rnb1kbnr/pppp1ppp/8/4p1q1/4P3/3P4/PPP2PPP/RNBQKBNR w KQkq - 0 3'), { level: 3, rng: () => .5 }); assert.ok(free.from === 'c1' && free.to === 'g5', 'takes the free queen: ' + JSON.stringify(free));
  assert.equal(bestMove(new Rules('7k/8/5K2/8/8/8/8/6R1 b - - 0 1'), { level: 2 })?.to, 'h7', 'a side with one move finds it'); assert.equal(bestMove(new Rules('7k/5Q2/6K1/8/8/8/8/8 b - - 0 1'), { level: 2 }), null, 'no move in a stalemate');
  const play = new Chess(); let plies = 0;
  for (; plies < 24 && !play.over; plies++) { const r = await play.think({ level: 1 + plies % 2, time: 30 }); assert.ok(r && play.move(r), 'level ' + (1 + plies % 2) + ' plays a legal move at ply ' + plies); }
  // the game is still going after 24 plies, or it ended by the rules: about one game in fifty a Novice walks into a mate before ply 20
  assert.ok(plies === 24 || (plies >= 4 && (play.mate || play.draw)), 'two levels play each other (' + plies + ' plies)'); assert.equal(Chess.LEVELS.length, 5); assert.equal(LEVELS[4].name, 'Master');
  console.log('gs.tabletop.Chess ok');
}

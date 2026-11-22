// Kit test part "cards": node scripts/kit-test.mjs cards   (every part: npm run kit-test)
import assert from 'node:assert/strict';

{
  const { Deck, total, groups, poker, winners, sort, stacks, card } = await import('../../src/kit/cards.js');
  const d = new Deck({ seed: 7 }).shuffle(); assert.equal(d.size, 52);
  const hands = d.deal(2, 5); assert.equal(hands[0].length, 5); assert.equal(d.size, 42);
  const d2 = new Deck({ seed: 7 }).shuffle(); assert.deepEqual(d2.deal(2, 5)[0].map(c => c.id), hands[0].map(c => c.id), 'same seed, same deal');
  d.discard(hands.flat()); d.draw(42); assert.equal(d.draw(3).length, 3, 'discards shuffle back in when it runs out');
  const back = new Deck().load(d.save()); assert.equal(back.size, d.size, 'save and load');
  assert.deepEqual(total([card('h', 1), card('s', 13)]), { total: 21, soft: true, bust: false });
  assert.equal(total([card('h', 1), card('s', 9), card('d', 5)]).total, 15);
  const g = groups([card('h', 5), card('h', 6), card('h', 7), card('s', 9), card('d', 9), card('c', 9)]); assert.equal(g.runs.length, 1); assert.equal(g.sets.length, 1);
  assert.equal(groups([card('s', 12), card('s', 13), card('s', 1)]).runs.length, 1, 'Q-K-A run');
  const fh = [card('h', 3), card('s', 3), card('d', 3), card('c', 9), card('h', 9)], pair = [card('h', 2), card('s', 2), card('d', 7), card('c', 10), card('h', 12)];
  assert.equal(poker(fh).name, 'Full House'); assert.deepEqual(winners([pair, fh]), [1]);
  assert.equal(sort([card('h', 2), card('s', 1)])[0].suit, 's'); assert.ok(stacks(card('h', 6), card('s', 7)) && !stacks(card('h', 6), card('d', 7)));
  console.log('cards: deck, seeds, reshuffle, save, totals, sets and runs, poker ok');
}

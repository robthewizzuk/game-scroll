// Kit test part "progress": node scripts/kit-test.mjs progress   (every part: npm run kit-test)
import assert from 'node:assert/strict';

// a game's reward and shop prices can't break the wallet
{
  const { rewardOf, fairPrice, MAX_REWARD } = await import('../../src/kit/progress.js');
  assert.equal(rewardOf(undefined), 10); assert.equal(rewardOf(0), 0); assert.equal(rewardOf(25), 25);
  assert.equal(rewardOf(1e9), MAX_REWARD); assert.equal(rewardOf(-50), 0); assert.equal(rewardOf('10'), 10); assert.equal(rewardOf('x'), 0); assert.equal(rewardOf(7.9), 7);
  assert.ok(fairPrice(25) && !fairPrice(0) && !fairPrice(-5) && !fairPrice('25') && !fairPrice(2.5) && !fairPrice(NaN), 'prices are whole numbers 1 and up');
  console.log('wallet limits ok');
}

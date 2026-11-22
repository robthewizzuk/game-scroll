// Kit test part "idle": node scripts/kit-test.mjs idle   (every part: npm run kit-test)
import assert from 'node:assert/strict';

{
  const { cost, afford, short, Earner } = await import('../../src/kit/idle.js');
  assert.ok(Math.abs(cost(15, 1.15, 0, 2) - (15 + 15 * 1.15)) < 1e-9);
  const n = afford(15, 1.15, 3, 500); assert.ok(cost(15, 1.15, 3, n) <= 500 && cost(15, 1.15, 3, n + 1) > 500, 'afford is exact');
  assert.equal(short(999), '999'); assert.equal(short(1234567), '1.23M'); assert.equal(short(1e36), '1.00aa');
  const e = new Earner({ farm: { base: 10, rate: 2 } }, 100); assert.ok(e.buy('farm')); e.update(5); assert.ok(Math.abs(e.money - (90 + 10)) < 1e-9);
  assert.equal(e.catchUp(10, .5), 10);
  console.log('idle: cost, afford, short, Earner ok');
}

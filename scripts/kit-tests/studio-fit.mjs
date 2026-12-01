// Kit test part "studio-fit": node scripts/kit-test.mjs studio-fit   (every part: npm run kit-test)
import assert from 'node:assert/strict';

// people's clothes, hands and things held, measured on the drawn mesh (scripts/studio/fit.mjs, docs/studio.md): three street people
// (a hoodie, a leather jacket over a blouse, a T-shirt) in the scenes where flaws were found by eye. The ratchet: nothing may get
// worse than scripts/studio/fit-budget.json (a fix that makes numbers better: node scripts/studio.mjs fit --budget --update, and commit it)
{
  const { readFileSync } = await import('node:fs'), { fit, flaws, overBudget } = await import('../studio/fit.mjs');
  const runs = await fit({ street: [31, 33, 38], scenes: ['stand', 'sit', 'pocketL', 'tote', 'walk1'] }), { nums } = flaws(runs);
  const budget = JSON.parse(readFileSync(new URL('../studio/fit-budget.json', import.meta.url), 'utf8'));
  assert.ok(Object.keys(nums).length > 60, 'every scene measured: ' + Object.keys(nums).length);
  assert.ok(runs.every(r => r.covered > 500), 'clothes over clothes found on everyone: ' + runs.map(r => r.covered).join(', '));
  const over = overBudget(nums, budget);
  assert.deepEqual(over, [], 'people fit no worse than the budget (node scripts/studio.mjs fit street=31,33,38 to see where)');
  console.log('studio fit: three street people in five scenes, no flaw worse than the budget ok');
}

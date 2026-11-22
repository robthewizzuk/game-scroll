// Kit test part "icons": node scripts/kit-test.mjs icons   (every part: npm run kit-test)
import assert from 'node:assert/strict';

// gs.icons: the names, the plain words, and the data matching scripts/icons/names.json
{
  const { names, words, has, find, data, path, icon, remembered } = await import('../../src/kit/icons.js');
  const { readFileSync } = await import('node:fs');
  const list = JSON.parse(readFileSync(new URL('../icons/names.json', import.meta.url), 'utf8'));
  assert.equal(names.length, 528); assert.deepEqual([...names], [...new Set(list.icons)].sort(), 'src/kit/icon-data.js matches scripts/icons/names.json (run node scripts/icons/build.mjs)');
  assert.ok(Object.isFrozen(names) && Object.isFrozen(words));
  for (const n of names) assert.ok(/^[Mm][-\d. ]/.test(data(n)) && data(n).length > 10, n + ' is a path');
  for (const [w, n] of Object.entries(words)) assert.ok(names.includes(n) && !names.includes(w), `the plain word ${w} is the icon ${n}`);
  for (const w of ['sword', 'heart', 'coin', 'star', 'key', 'bomb', 'skull', 'tree', 'fish', 'shield', 'chest', 'potion', 'play', 'pause', 'settings']) assert.ok(has(w), 'has ' + w);
  assert.equal(data('sword'), data('broadsword')); assert.equal(data('Health Potion'), data('health-potion'), 'any case, spaces for dashes');
  assert.ok(!has('nope') && data('nope') === null && path('nope') === null);
  assert.deepEqual(find('potion'), ['health-potion', 'round-potion', 'standing-potion']);
  assert.equal(icon({}, 'nope', 0, 0, 20), false, 'an unknown name draws nothing and says so'); assert.equal(remembered(), 0);
  const { OPEN_SOURCE } = await import('../../src/licences.js');
  assert.ok(OPEN_SOURCE.some(p => p.name === 'Game Icons' && p.spdx === 'CC-BY-3.0' && p.vendored === 'src/kit/icon-data.js' && /Lorc, Delapouite/.test(p.notice)), 'the icons are in the licence list, with their makers named');
  console.log(`gs.icons: ${names.length} icons, ${Object.keys(words).length} plain words, all paths, names and credit ok`);
}

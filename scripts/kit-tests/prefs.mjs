// Kit test part "prefs": node scripts/kit-test.mjs prefs   (every part: npm run kit-test)
import assert from 'node:assert/strict';

// Reduce motion softens shake and flash
{
  const { setPrefs, prefs } = await import('../../src/kit/prefs.js');
  const { Shake, Juice } = await import('../../src/kit/juice.js');
  const a = new Shake(); a.add(6); const full = a.trauma;
  setPrefs({ reduceMotion: true });
  const b = new Shake(); b.add(6);
  assert.ok(b.trauma < full * .5, 'reduce motion: smaller shake ' + b.trauma + ' vs ' + full);
  const j = new Juice(); j.flash('#fff', .4); assert.ok(j.fl.a < .2, 'reduce motion: softer flash');
  assert.ok(Object.isFrozen(prefs), 'games cannot change prefs');
  setPrefs({ reduceMotion: false });
  console.log('prefs ok');
}

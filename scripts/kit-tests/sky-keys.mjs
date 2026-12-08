// Kit test part "sky-keys": node scripts/kit-test.mjs sky-keys   (every part: npm run kit-test)
// A scene's light following the real sun (sky-keys.js): keys mixed by the sun's height, the part of the day, the
// weather from a forecast's code, how late it is.
import assert from 'node:assert/strict';
const { keysAt, dayPart, wmoWeather, lateness } = await import('../../src/kit/sky-keys.js');
{
  const KEYS = [[-12, { sun: '#000000', i: 0, name: 'night' }], [0, { sun: '#ffffff', i: 1, name: 'dusk' }], [20, { sun: '#ffffff', i: 3, name: 'day' }]];
  const a = keysAt(KEYS, -6);
  assert.ok(Math.abs(a.i - .5) < 1e-9 && a.sun.isColor && a.sun.r > .4 && a.sun.r < .6, 'halfway between two keys');
  assert.equal(keysAt(KEYS, 50).i, 3, 'above the last key: the last'); assert.equal(keysAt(KEYS, -40).i, 0, 'below the first: the first');
  assert.equal(keysAt(KEYS, 2).name, 'dusk', 'words come from the nearer key');
  const into = {}; keysAt(KEYS, 10, into); const c = into.sun; keysAt(KEYS, -3, into); assert.equal(into.sun, c, 'colours are written into the same object');
  assert.equal(dayPart(30).label, 'day'); assert.equal(dayPart(6, false).label, 'golden hour'); assert.equal(dayPart(1, true).label, 'sunrise');
  assert.equal(dayPart(-20).night, 1); assert.equal(dayPart(10).night, 0);
  assert.deepEqual(wmoWeather(95), { cloud: 1, rain: 1, snow: 0, fog: 0, storm: true });
  assert.ok(wmoWeather(73).snow === 1 && wmoWeather(45).fog === 1 && wmoWeather(0, .5).cloud === .45, 'snow, fog, a cloudy dry day');
  assert.equal(lateness(14), 0); assert.equal(lateness(23.5), 1); assert.equal(lateness(22.5), .5); assert.equal(lateness(6), .5); assert.equal(lateness(25), 1);
}
console.log('sky-keys: keys mixed, part of the day, weather codes, lateness ok');

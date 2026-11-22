// Kit test part "city-drive": node scripts/kit-test.mjs city-drive   (every part: npm run kit-test)
import assert from 'node:assert/strict';

// a car in its lane faces along it when it has stopped, whatever slides it sideways (city-drive.js laneMove; a car stood
// beside Parcel Dash's van turned end to end each time its slide back into its lane changed way)
{
  const { laneMove } = await import('../../src/kit/city-drive.js'), T = { LANE: 3.4, sideK: 1 };
  const c = { edge: { dx: 1, dz: 0 }, v: 0, lat: 0, latTo: 1, s: 0, hurry: 0 }, along = Math.atan2(1, 0);
  laneMove(T, c, 0, 1 / 30); const h1 = c.heading; c.latTo = -1; laneMove(T, c, 0, 1 / 30);
  assert.ok(Math.abs(h1 - along) < 1e-6 && Math.abs(c.heading - along) < 1e-6, 'stopped and sliding either way: nose along the lane');
  c.v = 10; c.latTo = 2; laneMove(T, c, 10, 1 / 30); const off = c.heading - along;
  assert.ok(Math.abs(off) > .01 && Math.abs(off) < .41, 'moving and changing lanes: turned a little towards where it goes');
  console.log('lane cars face along their lane when stopped ok');
}

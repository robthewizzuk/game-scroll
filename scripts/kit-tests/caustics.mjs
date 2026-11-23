// Kit test part "caustics": node scripts/kit-test.mjs caustics   (every part: npm run kit-test)
import assert from 'node:assert/strict';

// ---- caustics under glass (src/kit/caustics.js: v.caustics): the thing cut into slices by height, the shape its shadow and gathered light are
// painted from (the pictures themselves need a browser: scripts/photoreal.cjs pick=still, ?top looks from above)
{
  const T = await import('three'), { slicesOf } = await import('../../src/kit/caustics.js');
  // a wine glass: a foot, a thin stem and a round bowl, as a lathe; set down somewhere and turned, which the slices don't see
  const pts = [[0, 0], [.035, 0], [.036, .004], [.004, .01], [.004, .09], [.03, .11], [.042, .15], [.04, .19], [.038, .2], [0, .2]].map(([r, y]) => new T.Vector2(r, y));
  const glass = new T.Mesh(new T.LatheGeometry(pts, 32)); glass.position.set(2, .9, -1); glass.rotation.y = .7;
  const s = slicesOf(glass);
  assert.ok(s.length === 24 && s.every(q => Number.isFinite(q.r) && q.r >= 0), 'a slice for every 24th of its height, none left empty between the lathe\'s rings');
  assert.ok(Math.abs(s[0].y) < .01 && Math.abs(s[23].y - .2) < .01 && s.every(q => Math.abs(q.x) < .002 && Math.abs(q.z) < .002), 'in its own frame, from its foot to its rim, round its middle');
  const stem = s[Math.round(24 * .25)], bowl = s[Math.round(24 * .75)];
  assert.ok(stem.r < .01 && bowl.r > .035, 'the stem thin (' + stem.r.toFixed(3) + ' m), the bowl wide (' + bowl.r.toFixed(3) + ' m)');
  assert.ok(stem.body === 0 && bowl.body > .7, 'the bowl gathers the light, the stem none (' + bowl.body.toFixed(2) + ', ' + stem.body + ')');
  // a bottle: straight sides from foot to shoulder gather light all along them (a line), the neck none
  const bottle = new T.Mesh(new T.LatheGeometry([[0, 0], [.036, 0], [.038, .01], [.038, .2], [.034, .23], [.016, .27], [.014, .31], [0, .32]].map(([r, y]) => new T.Vector2(r, y)), 32));
  const b = slicesOf(bottle), sides = b.filter(q => q.y > .02 && q.y < .19);
  assert.ok(sides.length > 10 && sides.every(q => q.body > .8) && b[22].body === 0, 'a bottle\'s sides all gather it, its neck none');
  assert.equal(slicesOf(new T.Group()), null, 'nothing to cut: no slices');
  console.log('caustics: a glass and a bottle cut into slices by height, the bowl and the sides gathering light, the stem and neck none ok');
}

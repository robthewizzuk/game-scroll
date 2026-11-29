// Kit test part "ambience": node scripts/kit-test.mjs ambience   (every part: npm run kit-test)
// gs.sound.Ambience with no sound to play (Node): the levels, the presets and what it says is playing.
import assert from 'node:assert/strict';
const { Ambience, AMBIENCE_PRESETS, AMBIENCE_LAYERS, BINAURAL_MODES } = await import('../../src/kit/ambience.js');
{
  const a = Ambience();
  assert.equal(a.summary(), 'all layers off'); assert.equal(a.active, false);
  a.mix({ rain: 60.4, wind: 150, nope: 3 });
  assert.deepEqual([a.levels.rain, a.levels.wind, a.levels.fire], [60, 100, 0], 'levels are whole numbers 0..100');
  assert.ok(/rain 60%/.test(a.summary()) && a.active, a.summary());
  for (const [name, p] of Object.entries(AMBIENCE_PRESETS)) {
    assert.ok(Object.keys(p.layers).every(k => AMBIENCE_LAYERS.includes(k)) && (!p.binauralMode || BINAURAL_MODES[p.binauralMode]), name);
    assert.ok(a.preset(name.replace(/_/g, ' ')), 'preset by name: ' + name);
  }
  assert.equal(a.preset('nope'), false);
  a.stop(); assert.equal(a.active, false); assert.equal(a.summary(), 'all layers off');
}
console.log('ambience: levels, presets, summary, stop ok');

// Kit test part "hd3d-gpu-fx": node scripts/kit-test.mjs hd3d-gpu-fx   (every part: npm run kit-test)
import assert from 'node:assert/strict';

// gs.fx3d's screen effects on WebGPU: each pass a game holds takes a slot of its kind in the chain; a pass
// taken away leaves its slot switched off (no rebuild), a new kind or another order builds again
{
  const { fxPlan } = await import('../../src/kit/hd3d-gpu-fx.js');
  const pass = kind => ({ gsFx: { kind } }), ch = {}, out = pass('outline'), gl = pass('glitch'), px = pass('pixelate');
  assert.equal(fxPlan(ch, null), '', 'no effects: no slots');
  assert.equal(fxPlan(ch, [out, gl]), 'outline,glitch', 'two effects, in the order they were added');
  const slots = ch.fxSlots;
  assert.equal(fxPlan(ch, [out]), 'outline,glitch', 'the glitch taken away: the same slots (no rebuild)');
  assert.ok(ch.fxSlots === slots && slots[0].pass === out && slots[1].pass === null, 'and its slot is switched off');
  const gl2 = pass('glitch');
  assert.equal(fxPlan(ch, [out, gl2]), 'outline,glitch', 'another glitch later takes the empty slot');
  assert.ok(ch.fxSlots === slots && slots[1].pass === gl2, 'in place');
  assert.equal(fxPlan(ch, [gl2]), 'outline,glitch', 'the first one taken away instead');
  assert.ok(slots[0].pass === null && slots[1].pass === gl2, 'leaves the first slot off');
  assert.equal(fxPlan(ch, [gl2, out]), 'glitch,outline', 'another order: built again');
  assert.equal(fxPlan(ch, [gl2, out, px]), 'glitch,outline,pixelate', 'a new kind: built again');
  assert.equal(fxPlan(ch, [px]), 'glitch,outline,pixelate', 'then only the last one left');
  assert.deepEqual(ch.fxSlots.map(s => s.pass), [null, null, px], 'the others are off');
  console.log('gs.fx3d on WebGPU: effect slots (a removed effect switches off in place; a new kind or order rebuilds) ok');
}

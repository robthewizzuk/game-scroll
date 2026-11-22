// Kit test part "prompts": node scripts/kit-test.mjs prompts   (every part: npm run kit-test)
import assert from 'node:assert/strict';

{
  const { Prompts } = await import('../../src/kit/prompts.js');
  const p = new Prompts(); let pass = 0, fail = 0, done = 0; p.on('pass', () => pass++).on('fail', () => fail++).on('done', () => done++);
  p.start([{ kind: 'tap', x: 100, y: 100, time: 1 }, { kind: 'swipe', dir: 'left', time: 1 }, { kind: 'tap', x: 50, y: 50, time: .2 }]);
  p.update(1 / 60); p.down(100, 100); p.update(1 / 60); p.down(200, 200); p.move(120, 200); p.up(); p.update(1 / 60);
  for (let i = 0; i < 30; i++) p.update(1 / 60);
  assert.equal(pass, 2, 'tap and swipe pass'); assert.equal(fail, 1, 'a missed prompt fails');
  console.log('prompts: tap, swipe, timeout ok');
}

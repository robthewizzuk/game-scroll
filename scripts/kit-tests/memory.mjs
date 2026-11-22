// Kit test part "memory": node scripts/kit-test.mjs memory   (every part: npm run kit-test)
import assert from 'node:assert/strict';

// the memory guard (memory.js): readings to a level, up at once and down a step after a calm spell
{
  const M = await import('../../src/kit/memory.js'), { memory, judge, read, onMemory, forceMemory } = M;
  const t0 = Date.now(), G = 1024 ** 3, seen = [];
  const stop = onMemory((l, was) => seen.push([was, l]));
  assert.equal(judge({ avail: 3 * G, threshold: G }, t0).level, 0, 'three times the line free: fine');
  assert.equal(judge({ avail: 2 * G, threshold: G }, t0).level, 1, 'twice the line: tight');
  assert.equal(judge({ avail: 1.3 * G, threshold: G }, t0).level, 2, 'near the line: low');
  assert.equal(judge({ avail: 1.3 * G, threshold: G, low: true }, t0).level, 3, 'the phone\'s own low memory flag: critical');
  assert.equal(judge({ trim: 15, trimAt: t0 - 5000 }, t0).level, 3, 'a critical trim warning just now: critical');
  assert.equal(judge({ trim: 15, trimAt: t0 - 25000 }, t0).level, 2, 'less as it ages');
  assert.equal(judge({ trim: 15, trimAt: t0 - 70000 }, t0).level, 0, 'and gone after a minute');
  assert.equal(judge({ trim: 40, trimAt: t0 }, t0).level, 0, 'a trim warning for an app in the background is no warning in front');
  assert.equal(judge({ warnAt: t0 - 1000, warns: 1 }, t0).level, 2, 'an iPhone memory warning: low');
  assert.equal(judge({ warnAt: t0 - 1000, warns: 2 }, t0).level, 3, 'two close together: critical');
  assert.equal(judge({ warnAt: t0 - 60000, warns: 1 }, t0).level, 1, 'a minute after: tight');
  assert.equal(judge({ heap: 950, heapLimit: 1000 }, t0).level, 3, 'the page\'s heap nearly full: critical');
  const mem = avail => ({ mem: { total: 8 * G, avail, threshold: G, low: false, trim: 0, trimAt: 0, warnAt: 0 } });
  assert.equal(read(mem(4 * G), t0), 0, 'plenty free');
  assert.equal(read(mem(1.4 * G), t0 + 1000), 2, 'short: up at once');
  assert.ok(/near the line/.test(memory.why) && memory.known, 'and says why: ' + memory.why);
  assert.equal(read(mem(4 * G), t0 + 20000), 2, 'plenty again: held a while');
  assert.equal(read(mem(4 * G), t0 + 31500), 1, 'then down one step');
  assert.equal(read(mem(4 * G), t0 + 45000), 1, 'and held again');
  assert.equal(read(mem(4 * G), t0 + 62000), 0, 'then down to fine');
  assert.deepEqual(seen, [[0, 2], [2, 1], [1, 0]], 'listeners hear each change once: ' + JSON.stringify(seen));
  assert.equal(read({ mem: { avail: 4 * G, threshold: G, trim: 10, trimAt: t0 + 63000 } }, t0 + 63000), 2, 'a trim warning moves it at once');
  read({ mem: { avail: 4 * G, threshold: G, warnAt: t0 + 64000 } }, t0 + 64000); read({ mem: { avail: 4 * G, threshold: G, warnAt: t0 + 70000 } }, t0 + 70000);
  assert.ok(memory.level === 3 && memory.warns === 2, 'two iPhone warnings close together: critical');
  forceMemory(1); assert.ok(memory.level === 1 && memory.why === 'set by hand', 'the frame lab can set it by hand');
  stop(); forceMemory(0);
  const { memoryNote } = await import('../../src/exits.js');
  assert.ok(memoryNote({ mem: 2 }) === ' (memory was low)' && memoryNote({ mem: 0 }) === '' && memoryNote(null) === '', 'a crash report says how short of memory the phone was');
  console.log('memory guard: levels from the phone\'s readings and warnings, up at once, down after a calm spell ok');
}

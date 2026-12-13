// Kit test part "speed-report": node scripts/kit-test.mjs speed-report   (every part: npm run kit-test)
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

// The 38th of 40 frames is the 95th percentile. The two hitches still count in p99.
{
  const { percentile, minimum, sampleWindow } = createRequire(import.meta.url)('../lib/speed-sample.cjs');
  const frames = [344.6, 18, ...Array(38).fill(4)];
  assert.equal(percentile(frames, .95), 4);
  assert.equal(percentile(frames, .99), 344.6);
  assert.equal(percentile(frames.slice(0, 39), .95), 18);
  assert.equal(percentile([...frames, 10], .95), 10);
  assert.equal(percentile([], .95), 0);
  assert.equal(minimum, 30);
  assert.equal(sampleWindow(false).target, minimum);
  assert.ok(sampleWindow(true).target >= 60);
  assert.ok(sampleWindow(true).seconds > sampleWindow(false).seconds);
}

// the speed report's garbage, split by who made it (scripts/lib/speed-garbage.cjs): the game's own lines, the engine
// inside the game's calls, the rest. A made-up heap profile with one of every kind of stack.
{
  const require = createRequire(import.meta.url);
  const { garbage, describe, fileOf } = require('../lib/speed-garbage.cjs');
  const { ADVICE, GARBAGE_MB_S } = require('../lib/speed-advice.cjs');
  const MB = 1048576, H = 'http://localhost:5173', OWN = 'src/games/pond.js';
  const n = (fn, url, line, self, ...children) => ({ callFrame: { functionName: fn, url, lineNumber: line - 1 }, selfSize: Math.round(self * MB), children });
  const game = (fn, line, self, ...c) => n(fn, `${H}/${OWN}?t=17`, line, self, ...c), kit = (file, fn, line, self, ...c) => n(fn, `${H}/src/kit/${file}`, line, self, ...c);
  const lib = (file, fn, self, ...c) => n(fn, `${H}/node_modules/.vite/deps/${file}?v=abc`, 1, self, ...c), builtin = (fn, self, ...c) => n(fn, '', 0, self, ...c);
  // 10 seconds of play:
  //   the game's own lines 30 MB: update() 10 itself and 12 in a map() it called, a callback the kit calls back 8
  //   the engine inside the game's calls 60 MB: 40 under fluid.update() (through the frame lab's timing wrapper, and a
  //     built-in it called), 15 under v.render() from draw() (three's part of it too), 5 in a library the callback called
  //   the rest 20 MB: the sound library on its own timer 16, the app's loop 3, the browser 1
  const profile = (scale = 1) => ({ head: n('(root)', '', 0, 0,
    n('frame', `${H}/src/main.js`, 1146, 3 * scale,
      builtin('g.<computed>', 0,   // (the speed report's own timing wrapper, a script with no file)
        game('update', 40, 10 * scale,
          builtin('map', 12 * scale),
          kit('prof.js', 'w', 42, 0, kit('fluid.js', 'update', 720, 5, kit('fluid.js', 'step', 350, 25, builtin('slice', 10)))),
          kit('things.js', 'each', 88, 0, game('', 61, 8 * scale, lib('three.core-B54fO3sy.js', 'clone', 5)))),
        game('draw', 90, 0, kit('prof.js', 'w', 42, 0, kit('hd3d.js', 'render', 3876, 4, lib('three.js', 'renderBufferDirect', 9), kit('hd3d.js', 'shadowLights', 3335, 2)))))),
    lib('tone.js', 'tick', 16 * scale),
    builtin('(V8 API)', 1 * scale)) });
  assert.equal(fileOf(`${H}/node_modules/.vite/deps/three.core-B54fO3sy.js?v=1`), 'three.core'); assert.equal(fileOf(`${H}/node_modules/.vite/deps/@three__ez_instanced-mesh.js`), '@three__ez_instanced-mesh');
  assert.equal(fileOf(`${H}/src/kit/fluid.js?t=5`), 'src/kit/fluid.js'); assert.equal(fileOf(''), '');
  assert.equal(garbage(null, OWN, 10), null, 'no profile, no split');

  const g = garbage(profile(), OWN, 10), near = (a, b, what) => assert.ok(Math.abs(a - b) < 1e-3, `${what}: ${a} where ${b} was made`);
  near(g.mbs, 11, 'all of it'); near(g.game, 3, 'the game\'s own lines'); near(g.engine, 6, 'the engine inside the game\'s calls'); near(g.rest, 2, 'the rest');
  near(g.game + g.engine + g.rest, g.mbs, 'every allocation counted once'); near(g.share, 9 / 11, 'the share made inside the game\'s calls');
  // the game's part names its own functions (a built-in counts for the line that called it; a callback is the game again)
  assert.deepEqual(g.top, [{ line: 40, fn: 'update', pct: 73 }, { line: 61, fn: '', pct: 27 }]);
  // the engine's part names the kit call the game made, not the timing wrapper and not the function deep inside, and who called it
  assert.deepEqual(g.engineTop.map(t => [t.fn, t.file, t.from.fn, t.from.line, t.pct]), [['update', 'src/kit/fluid.js', 'update', 40, 67], ['render', 'src/kit/hd3d.js', 'draw', 90, 25]]);
  assert.deepEqual(g.restTop.map(t => t.file), ['tone', 'src/main.js'], 'the rest by file, the biggest first (the browser\'s 5% is too little to name)');

  // the report: one line with the three parts; over the limit, a warning that says whose it is and what its maker can do
  const d = describe(g, OWN, GARBAGE_MB_S, ADVICE);
  assert.match(d.line, /^garbage: 11\.0 MB a second: 3\.0 the game's own lines \(most in update\(\) at :40 73%, a function at :61 27%\); 6\.0 the engine inside the game's calls \(most under update\(\) in src\/kit\/fluid\.js, called by update\(\) at :40, 67%; render\(\) in src\/kit\/hd3d\.js, called by draw\(\) at :90, 25%\); 2\.0 the rest/);
  assert.equal(d.warn.what, 'engine garbage'); assert.equal(d.warn.fix, ADVICE.garbageEngine); assert.equal(d.warn.line, 40, 'the line to start at: where the game calls the kit');
  assert.match(d.warn.fact, /9\.0 MB of garbage a second is made inside the game's calls \(aim under 4\): 6\.0 by the engine doing what the game asked, most under update\(\) in src\/kit\/fluid\.js \(called by update\(\) at src\/games\/pond\.js:40\)/);
  assert.ok(!/pool|reus/i.test(d.warn.fact) && /will not lower it/.test(d.warn.fix), 'a game is not told to reuse arrays for garbage its lines did not make');
  // the game's own lines the bigger part: the game's warning, at the game's line
  const g2 = garbage(profile(3), OWN, 10), d2 = describe(g2, OWN, GARBAGE_MB_S, ADVICE);
  near(g2.game, 9, 'three times the game\'s own'); near(g2.engine, 6, 'the engine\'s as it was');
  assert.equal(d2.warn.what, 'garbage'); assert.equal(d2.warn.fix, ADVICE.garbage); assert.equal(d2.warn.line, 40);
  assert.match(d2.warn.fact, /15\.0 MB .*: 9\.0 by the game's own lines, most in update\(\) at src\/games\/pond\.js:40, .*and 6\.0 by the engine for them/);
  // the limit is on what is made inside the game's calls, as before the split: not on either part alone, and never on the rest
  assert.equal(describe(g, OWN, 9.5, ADVICE).warn, null); assert.ok(describe(g, OWN, 8.5, ADVICE).warn, 'game and engine together over the limit warn, though neither is alone');
  const quiet = garbage({ head: n('(root)', '', 0, 0, lib('tone.js', 'tick', 80), game('update', 40, .2)) }, OWN, 10), dq = describe(quiet, OWN, GARBAGE_MB_S, ADVICE);
  assert.equal(dq.warn, null, 'garbage made outside the game\'s calls is not the game\'s warning');
  assert.match(dq.line, /0\.0 the game's own lines; 0\.0 the engine inside the game's calls; 8\.0 the rest: sound, the app, the browser \(most in tone\)$/, 'a part too small to count names nothing');
  console.log('speed report: garbage split into the game\'s own lines, the engine inside its calls and the rest, each with where; the warning says whose ok');
}

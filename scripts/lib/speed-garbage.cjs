// Whose garbage is it? The speed report's reading of a sampling heap profile (scripts/budget.cjs), kept apart
// from the browser so the kit test can try it on made-up profiles (scripts/kit-tests/speed-report.mjs).
//
// Every sampled allocation has a stack. It is counted once, for one of three makers:
//   game    the innermost function with a file on its stack is in the game's own file: the game's lines made it
//           (a built-in the game called, such as map() or slice(), counts for the game's line that called it);
//   engine  made by the kit, the app or a library, somewhere inside a call the game's file made (v.render(),
//           fluid.update(), a physics step): the game asked for the work, the engine made the garbage doing it;
//   rest    nothing of the game's file on the stack: the app's own loop, sound and timers, the browser.
// A function of the game's file that the kit calls back (a callback given to Things.each) is the game again.
// Before this split everything under the game's draw() was put down to the game, v.render() and all, and a maker
// was told to pool arrays in a function that made none.

const clean = url => (url || '').replace(/\?.*$/, '');
// a short name for a frame's file: 'src/kit/fluid.js', or a library's own name ('three.core', 'tone'); '' for none
function fileOf(url) {
  const u = clean(url), at = u.indexOf('/src/'), nm = u.lastIndexOf('/node_modules/');
  if (at >= 0) return u.slice(at + 1);
  if (nm >= 0) return u.slice(nm + 14).replace(/^\.vite\/deps\//, '').replace(/\.js$/, '').replace(/-(?=[a-z_-]*[A-Z0-9])[A-Za-z0-9_-]{8}$/, '');   // (without the bundler's chunk mark)
  return '';
}
// (the frame lab's timing wrapper stands between a game and every kit call it times: looked through when naming the call)
const SEE_THROUGH = /^src\/kit\/prof\.js$/;
const SMALL = .05;   // MB a second

/**
 * hp: a HeapProfiler sampling profile ({ head }); own: the game's file ('src/games/<id>.js'); secs: how long it sampled.
 * Returns MB a second in all (mbs) and by maker (game, engine, rest), the share made inside the game's calls
 * (share: game + engine, as the report gave before the split), and where:
 *   top        the game's own functions that make most of the game's part: [{ line, fn, pct }]
 *   engineTop  the kit calls the engine's part is made under: [{ fn, file, line, pct, from: { line, fn } }]
 *              (fn in file: the engine function the game called; from: the game's function that called it)
 *   restTop    the files that make most of the rest: [{ file, pct }]
 * (V8 gives the line a function starts on, so these name functions, not single lines.) null without a profile.
 */
function garbage(hp, own, secs) {
  if (!hp?.head) return null;
  const mine = new Map(), eng = new Map(), rest = new Map();
  let game = 0, engine = 0, other = 0;
  const add = (map, k, o, size) => { const m = map.get(k) || { ...o, size: 0 }; m.size += size; map.set(k, m); };
  // me: the innermost frame of the game's file so far; entry: the first engine frame under it (the call the game made);
  // who: whose the innermost frame with a file is; file: that frame's file
  const walk = (n, me, entry, who, file) => {
    const f = n.callFrame || {}, url = clean(f.url), here = fileOf(url);
    if (url.endsWith('/' + own)) { me = { line: f.lineNumber + 1, fn: f.functionName || '' }; entry = null; who = 'game'; file = here; }
    else if (here) { who = 'engine'; file = here; if (me && !entry && !SEE_THROUGH.test(here)) entry = { fn: f.functionName || '', file: here, line: f.lineNumber + 1 }; }
    const size = n.selfSize || 0;
    if (size) {
      if (who === 'game') { game += size; add(mine, me.line + ' ' + me.fn, me, size); }
      else if (me) { engine += size; const e = entry || { fn: '', file: file || '(built in)', line: 0 }; add(eng, e.file + ':' + e.line + ' ' + e.fn + ' < ' + me.line + ' ' + me.fn, { ...e, from: me }, size); }
      else { other += size; add(rest, file || '(the browser)', { file: file || '(the browser)' }, size); }
    }
    for (const c of n.children || []) walk(c, me, entry, who, file);
  };
  walk(hp.head, null, null, null, '');
  const all = game + engine + other, per = 1 / 1048576 / Math.max(1, secs);
  const top = (map, of, pick) => [...map.values()].sort((a, b) => b.size - a.size).slice(0, 3).filter(m => m.size / (of || 1) >= .1).map(m => ({ ...pick(m), pct: Math.round(100 * m.size / of) }));
  return {
    mbs: all * per, game: game * per, engine: engine * per, rest: other * per, share: all ? (game + engine) / all : 0,
    top: top(mine, game, m => ({ line: m.line, fn: m.fn })),
    engineTop: top(eng, engine, m => ({ fn: m.fn, file: m.file, line: m.line, from: m.from })),
    restTop: top(rest, other, m => ({ file: m.file })),
  };
}

/**
 * The report's line and its warning for a split (g from garbage(); own: the game's file; limit: MB a second the
 * game's calls may make; advice: { garbage, garbageEngine }). The warning's limit is on what is made inside the
 * game's calls, as it was before the split; its words and its fix now say whose it is.
 */
function describe(g, own, limit, advice) {
  const mb = x => x.toFixed(1), fn = t => (t.fn ? t.fn + '()' : 'a function');
  // (a part too small to print as more than 0.0 is a sample or two: no names for it)
  const mineAt = g.game < SMALL ? '' : g.top.map(t => `${fn(t)} at :${t.line} ${t.pct}%`).join(', ');
  const engAt = g.engine < SMALL ? '' : g.engineTop.map(t => `${fn(t)} in ${t.file}, called by ${fn(t.from)} at :${t.from.line}, ${t.pct}%`).join('; ');
  const restAt = g.rest < SMALL ? '' : g.restTop.map(t => t.file).join(', ');
  const line = `garbage: ${mb(g.mbs)} MB a second: ${mb(g.game)} the game's own lines${mineAt ? ' (most in ' + mineAt + ')' : ''}; `
    + `${mb(g.engine)} the engine inside the game's calls${engAt ? ' (most under ' + engAt + ')' : ''}; `
    + `${mb(g.rest)} the rest: sound, the app, the browser${restAt ? ' (most in ' + restAt + ')' : ''}`;
  let warn = null;
  const inCalls = g.game + g.engine;
  if (inCalls > limit) {
    const together = `${mb(inCalls)} MB of garbage a second is made inside the game's calls (aim under ${limit})`;
    if (g.game >= g.engine) {
      const at = g.top.map(t => `${t.fn ? t.fn + '() at ' : ''}${own}:${t.line}`).join(', ');
      warn = { what: 'garbage', fact: `${together}: ${mb(g.game)} by the game's own lines${at ? ', most in ' + at : ''}, and ${mb(g.engine)} by the engine for them`, fix: advice.garbage, line: g.top[0]?.line };
    } else {
      const at = g.engineTop.map(t => `${fn(t)} in ${t.file} (called by ${t.from.fn ? t.from.fn + '() at ' : ''}${own}:${t.from.line})`).join(', ');
      warn = { what: 'engine garbage', fact: `${together}: ${mb(g.engine)} by the engine doing what the game asked${at ? ', most under ' + at : ''}, and ${mb(g.game)} by the game's own lines`, fix: advice.garbageEngine, line: g.engineTop[0]?.from.line };
    }
  }
  return { line, warn };
}

module.exports = { garbage, describe, fileOf };

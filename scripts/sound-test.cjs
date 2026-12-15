// Checks the sound kit in a real browser: every ready-made sound and the limiter, the instrument sets,
// the music clock, sound that knows the level, the voice cap, the sounds a world makes by itself, shaped speech (against a pretend phone: lib/fake-speech-audio.js), the car radio, rendered gunshots and the film score.
// Usage: node scripts/sound-test.cjs [sounds|band|clock|level|presets|cap|foley|speech|radio|guns|score] [--webkit] [--list]   (--list prints each measurement)
const path = require('path');
const { isWebKit, launch } = require('./lib/check-browser.cjs');
const { dev } = require('./lib/serve.cjs');
(async () => {
  const argv = process.argv.slice(2), list = argv.includes('--list'), only = argv.filter(a => !a.startsWith('--'));
  const { server, url } = await dev({ mode: 'bundled', server: { hmr: false } });
  let b, failed = 0;
  try {
    b = await launch(['--autoplay-policy=no-user-gesture-required']);
    for (const part of ['sounds', 'band', 'clock', 'level', 'presets', 'cap', 'foley', 'speech', 'radio', 'guns', 'score']) {
      if (only.length && !only.includes(part)) continue;
      const p = await b.newPage(), errs = [];
      p.on('pageerror', e => errs.push(e.message)); p.on('console', m => { if (m.type() === 'error') errs.push(m.text()); });
      if (part === 'speech') await p.addInitScript({ path: path.join(__dirname, 'lib/fake-speech-audio.js') });
      const gesture = isWebKit && ['clock', 'speech', 'radio'].includes(part);
      await p.goto(url + 'scripts/sound-test/?part=' + part + (gesture ? '&gesture' : ''));
      if (gesture) await p.click('#start-audio');
      await p.waitForFunction(() => window.result, null, { timeout: 240000 }).catch(() => {});
      const r = await p.evaluate(() => window.result || ['FAIL no result']);
      console.log(`\n${part}`); console.log(r.filter(l => list || !l.startsWith('     ') || /limiter|loudness/.test(l)).join('\n'));
      if (errs.length) { console.log('page errors:\n  ' + errs.join('\n  ')); failed++; }
      failed += r.filter(l => l.startsWith('FAIL')).length;
      await p.close();
    }
  } finally {
    await b?.close();
    await server.close();
  }
  console.log(failed ? `\n${failed} check(s) failed` : '\nall sound checks passed'); process.exitCode = failed ? 1 : 0;
})().catch(e => { console.error(e); process.exitCode = 1; });

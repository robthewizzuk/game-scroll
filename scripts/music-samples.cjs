// Records game soundtracks to mp3s to listen to: each one played as the app plays it under a round (the score
// climbing to the goal, so the music builds), in real time in a browser, then turned into an mp3 with ffmpeg.
// Usage: node scripts/music-samples.cjs <out dir> <name>=<mood>[:<style>][,set=band][,seed=x][,seconds=40][,retro=1] ...
//   node scripts/music-samples.cjs /tmp/m chase=chase heroic-orchestra=heroic,set=orchestra funk=groovy:funk
const fs = require('fs'), path = require('path'), { execFileSync } = require('child_process');
const { chromium } = require('playwright');
(async () => {
  const [outDir, ...jobs] = process.argv.slice(2);
  if (!outDir || !jobs.length) { console.log('usage: node scripts/music-samples.cjs <out dir> name=mood[:style][,set=band][,seconds=40] ...'); process.exit(1); }
  fs.mkdirSync(outDir, { recursive: true });
  const vite = await import('vite');
  const port = 4190 + Math.floor(Math.random() * 50);
  const server = await vite.createServer({ server: { port }, mode: 'bundled', logLevel: 'error' }); await server.listen();
  const b = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
  let failed = 0;
  const one = async job => {
    const name = job.slice(0, job.indexOf('=')), spec = job.slice(job.indexOf('=') + 1), [ms, ...opts] = spec.split(','), [mood, style] = ms.split(':');
    const q = new URLSearchParams({ mood, seed: 'music-sample' }); if (style) q.set('style', style);
    for (const o of opts) { const [k, v] = o.split('='); q.set(k, v); }
    const p = await b.newPage(), errs = [];
    p.on('pageerror', e => errs.push(e.message)); p.on('console', m => { if (m.type() === 'error' || m.type() === 'warning') errs.push(m.text()); });
    await p.goto(`http://localhost:${port}/scripts/music-samples/?${q}`);
    for (let t = Date.now(); !(await p.evaluate(() => !!window.result)) && Date.now() - t < 600000;) await new Promise(r => setTimeout(r, 1000));
    const r = await p.evaluate(() => window.result); await p.close();
    if (!r.ok) { console.log(`FAIL ${name}: ${r.error}`); failed++; return; }
    const webm = path.join(outDir, name + '.webm'), mp3 = path.join(outDir, name + '.mp3');
    fs.writeFileSync(webm, Buffer.from(r.webm, 'base64'));
    execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', webm, '-ac', '2', '-b:a', '192k', mp3]); fs.unlinkSync(webm);
    console.log(`${mp3}  ${JSON.stringify(r.info || {})}${errs.length ? '\n  page said: ' + errs.slice(0, 3).join(' | ') : ''}`);
  };
  for (const job of jobs) await one(job);   // (one at a time: the music is played in real time, and a busy page skips steps)
  await b.close(); await server.close(); process.exit(failed ? 1 : 0);
})();

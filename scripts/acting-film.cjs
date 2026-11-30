// Films two people talking before and after faces that act (scripts/talk/acting.html, models/human-act.js), side by side with the
// voice: each line said in the built-in voice (ml-cache/ needs its file: npm run talk-test makes it), every frame where its sound is.
//   node scripts/acting-film.cjs <out.mp4> [cell=480x270] [fps=24] [lines=6] [--webgpu] [--keep]   (--keep: the frames stay in <out>-frames/)
// Needs ffmpeg for the film; without it the frames and the sound (.wav) are left.
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path'), { execFileSync } = require('child_process');
(async () => {
  const argv = process.argv.slice(2), gpu = argv.includes('--webgpu'), keep = argv.includes('--keep'), [out, ...q] = argv.filter(a => !a.startsWith('--'));
  if (!out) { console.log('usage: acting-film.cjs <out.mp4> [cell=480x270] [fps=24] [lines=6] [--webgpu] [--keep]'); process.exit(2); }
  const vite = await import('vite'), port = +(process.env.PORT || 4193);
  const server = await vite.createServer({ server: { port, strictPort: true, hmr: false, watch: null }, mode: 'bundled', logLevel: 'error' }); await server.listen();   // (files not watched: an edit while it films would reload the page)
  const icd = path.join(path.dirname(chromium.executablePath()), 'vk_swiftshader_icd.json');
  const b = await chromium.launch(gpu
    ? { args: ['--enable-unsafe-webgpu', '--use-webgpu-adapter=swiftshader', '--use-angle=vulkan', '--enable-features=Vulkan'], env: { ...process.env, VK_ICD_FILENAMES: icd } }
    : { args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
  const dir = out.replace(/\.mp4$/, '') + '-frames'; fs.mkdirSync(dir, { recursive: true });
  const got = {}; let takes = null;   // (the first film's takes of the lines, handed to the second: the voice's takes differ from one making to the next)
  for (const mode of ['today', 'acting']) {
    const p = await b.newPage(), errs = [];
    p.on('pageerror', e => errs.push(e.message)); p.on('console', m => { if (m.type() === 'error') console.log('page:', m.text().slice(0, 300)); });
    await p.addInitScript(t => { window.__gsOwnVoice = true; window.__takes = t; }, takes);
    await p.goto(`http://localhost:${port}/scripts/talk/acting.html?mode=${mode}&${gpu ? 'gpu&' : ''}${q.join('&')}`);
    await p.waitForFunction(() => window.ready, null, { timeout: 900000 });
    const err = await p.evaluate(() => window.error);
    if (err || errs.length) { console.log('FAIL', mode, err || errs.join('\n')); process.exit(1); }
    let n = 0; const t0 = Date.now();
    for (;;) {
      const url = await p.evaluate(() => window.frame()); if (!url) break;
      fs.writeFileSync(path.join(dir, `${mode}-${String(n).padStart(5, '0')}.jpg`), Buffer.from(url.split(',')[1], 'base64')); n++;
      if (n % 100 === 0) console.log(mode, n, 'frames', ((Date.now() - t0) / n).toFixed(0), 'ms each');
    }
    const pcm = Buffer.from(await p.evaluate(() => window.sound()), 'base64'), film = await p.evaluate(() => window.film);
    if (!takes) takes = await p.evaluate(() => window.takes());
    got[mode] = { n, film };
    if (mode === 'acting') {   // the sound (the same takes in both: each line where it starts in the acting film)
      const h = Buffer.alloc(44), rate = film.rate; h.write('RIFF', 0); h.writeUInt32LE(36 + pcm.length, 4); h.write('WAVEfmt ', 8); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22); h.writeUInt32LE(rate, 24); h.writeUInt32LE(rate * 2, 28); h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34); h.write('data', 36); h.writeUInt32LE(pcm.length, 40);
      fs.writeFileSync(path.join(dir, 'sound.wav'), Buffer.concat([h, pcm]));
    }
    console.log(mode, n, 'frames,', film.backend, film.lines.map(l => `${l.who} at ${l.from.toFixed(2)} s for ${l.seconds.toFixed(2)} s`).join('; '));
    await p.close();
  }
  await b.close(); await server.close();
  const fps = got.acting.film.fps;
  const same = got.today.film.lines.every((l, i) => Math.abs(l.seconds - got.acting.film.lines[i].seconds) < .01);
  if (!same) console.log('the two films\' takes of the lines are not the same length: the sound follows the acting film');
  try {
    execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', String(fps), '-i', path.join(dir, 'today-%05d.jpg'), '-framerate', String(fps), '-i', path.join(dir, 'acting-%05d.jpg'), '-i', path.join(dir, 'sound.wav'),
      '-filter_complex', '[0:v][1:v]hstack=inputs=2[v]', '-map', '[v]', '-map', '2:a', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '20', '-c:a', 'aac', '-b:a', '128k', '-shortest', out]);
    console.log('saved', out);
    if (!keep) fs.rmSync(dir, { recursive: true });
  } catch (e) { console.log('no film made (ffmpeg?):', e.message.split('\n')[0], '- the frames and sound are in', dir); }
  process.exit(0);
})();

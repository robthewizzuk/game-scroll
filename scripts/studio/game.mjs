// A game on film (studio tool "game"): plays a game in the app as a phone would show it, with seeded taps (the same each run), and
// films it in real time as a GIF and an MP4, with the numbers that say how it went (score over time, rounds, frame times, errors).
// A strip of stills (npm run watch) shows where a round goes; a film shows how it feels: speed, juice, jank, what moves and how.
// For a 3D game add --webgpu (the Next Gen look); here that is drawn in software, so the film is slower than a phone.
//
//   node scripts/studio.mjs game <id>                     12 s of play, 1.5 taps a second: GIF + MP4 + numbers
//   node scripts/studio.mjs game <id> --seconds 20 --taps 0 --seed 3 --webgpu
//   node scripts/studio.mjs compare game <id>             the same taps on main and here, side by side
//   --out <dir> (default scripts/studio/out/game)   --fps 15 (of the GIF; the MP4 keeps the film's own)
import { existsSync, mkdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { ROOT, openPage } from './lib/page.mjs';
import { OUT, ffmpeg } from './lib/stage.mjs';

const require = createRequire(import.meta.url);

export async function playFilm(id, { seconds = 12, taps = 1.5, seed = 1, gpu = false, dir, fps = 15 }) {
  if (!existsSync(join(ROOT, 'src/games', id + '.js'))) throw new Error(`src/games/${id}.js doesn't exist`);
  const { devices } = require('playwright'), phone = devices['iPhone 13'], vdir = join(dir, 'video-' + process.pid); mkdirSync(vdir, { recursive: true });
  const t00 = Date.now(), { page, ctx, errors, close } = await openPage('', '', { gpu, context: { ...phone, deviceScaleFactor: 1, recordVideo: { dir: vdir, size: phone.viewport } }, wait: () => window.__gs, timeout: 180e3 });
  try {
    await page.addStyleTag({ content: '.lil-gui { display: none !important }' });
    await page.evaluate(id => __gs.only(id), id); await page.waitForTimeout(300);
    for (let i = 0; i < 720 && await page.evaluate(() => !__gs.active || __gs.active.loading); i++) await page.waitForTimeout(250);
    await page.evaluate(seed => { let a = seed >>> 0; Math.random = () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
      const W = window.__film = { ft: [], last: 0 }; const tick = now => { if (W.last) W.ft.push(now - W.last); W.last = now; W.raf = requestAnimationFrame(tick); }; W.raf = requestAnimationFrame(tick); }, seed);
    await page.evaluate(() => __gs.start());
    const startAt = (Date.now() - t00) / 1000, box = await page.evaluate(() => { const c = __gs.active.canvas.getBoundingClientRect(); return [c.x, c.y, c.width, c.height].map(Math.round); });
    let r = seed * 9301 + 49297; const rnd = () => (r = (r * 9301 + 49297) % 233280) / 233280;
    const t0 = Date.now(), scores = [], rounds = []; let nextTap = 0, roundAt = 0, state = 'playing';
    while (Date.now() - t0 < seconds * 1000) {
      const t = Date.now() - t0, s = await page.evaluate(() => ({ score: __gs.active.score || 0, state: __gs.active.state }));
      if (!scores.length || Math.floor(t / 1000) > Math.floor(scores.at(-1)[0])) scores.push([+(t / 1000).toFixed(1), s.score]);
      if (s.state !== 'playing' && state === 'playing') rounds.push({ secs: +((t - roundAt) / 1000).toFixed(1), score: s.score, ended: s.state });
      if (s.state !== 'playing') { await page.evaluate(() => __gs.start()).catch(() => {}); roundAt = Date.now() - t0; }
      state = s.state === 'playing' ? 'playing' : 'restarted';
      if (taps > 0 && t >= nextTap) { const [x, y, w, h] = box, px = x + (.1 + .8 * rnd()) * w, py = y + (.15 + .75 * rnd()) * h;
        await page.mouse.move(px, py); await page.mouse.down(); await page.waitForTimeout(40 + 160 * rnd()); await page.mouse.up(); nextTap = t + 1000 / taps * (.5 + rnd()); }
      await page.waitForTimeout(60);
    }
    if (state === 'playing') rounds.push({ secs: +((Date.now() - t0 - roundAt) / 1000).toFixed(1), score: scores.at(-1)?.[1] ?? 0, ended: 'still playing' });
    const ft = await page.evaluate(() => { cancelAnimationFrame(__film.raf); return __film.ft.slice(5); }), q = f => { const a = [...ft].sort((x, y) => x - y); return a.length ? +a[Math.min(a.length - 1, Math.floor(a.length * f))].toFixed(1) : 0; };
    const video = page.video(); await ctx.close(); const raw = await video.path();
    const res = { id, seed, seconds, taps, gpu, rounds, scores, frameMs: { p50: q(.5), p95: q(.95), worst: +Math.max(0, ...ft).toFixed(1) }, errors: [...new Set(errors)].slice(0, 8), gif: null, mp4: null, raw: null };
    const base = join(dir, `${id}${gpu ? '-webgpu' : ''}`);
    if (ffmpeg()) {
      const [x, y, w, h] = box, cut = ['-y', '-loglevel', 'error', '-ss', String(startAt), '-t', String(seconds), '-i', raw], crop = `crop=${w - w % 2}:${h - h % 2}:${x}:${y}`;
      execFileSync('ffmpeg', [...cut, '-vf', crop, '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '20', base + '.mp4']); res.mp4 = base + '.mp4';
      execFileSync('ffmpeg', [...cut, '-vf', `${crop},fps=${fps},split[a][b];[a]palettegen=stats_mode=diff[p];[b][p]paletteuse=dither=bayer:bayer_scale=3`, '-loop', '0', base + '.gif']); res.gif = base + '.gif';
    } else { renameSync(raw, base + '.webm'); res.raw = base + '.webm'; }
    rmSync(vdir, { recursive: true, force: true });
    return res;
  } finally { await close(); }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const argv = process.argv.slice(2), opt = (k, d) => { const i = argv.indexOf('--' + k); return i >= 0 ? argv[i + 1] : d; };
  const VALUED = new Set(['--seconds', '--taps', '--seed', '--out', '--fps']), id = argv.find((a, i) => !a.startsWith('--') && !VALUED.has(argv[i - 1]))?.replace(/^.*[\\/]/, '').replace(/\.js$/, '');
  if (!id) { console.log('usage: node scripts/studio.mjs game <id> [--seconds 12] [--taps 1.5] [--seed 1] [--webgpu] [--out dir]'); process.exit(2); }
  const dir = resolve(opt('out', join(OUT, 'game'))); mkdirSync(dir, { recursive: true });
  const r = await playFilm(id, { seconds: +opt('seconds', 12), taps: +opt('taps', 1.5), seed: +opt('seed', 1), gpu: argv.includes('--webgpu'), dir, fps: +opt('fps', 15) });
  const done = r.rounds.filter(x => x.ended !== 'still playing');
  console.log(`${id}: best ${Math.max(0, ...r.scores.map(s => s[1]))}, ${r.rounds.length} round(s) (${r.rounds.map(x => `${x.secs} s -> ${x.score}${x.ended === 'over' ? '' : ' ' + x.ended}`).join(', ')}); frames ${r.frameMs.p50} ms (95%: ${r.frameMs.p95}, worst ${r.frameMs.worst})`);
  console.log(`  score over time: ${r.scores.map(([t, s]) => `${t}s:${s}`).join(' ')}`);
  console.log(`  film: ${r.gif || r.raw}${r.mp4 ? ' + ' + r.mp4 : ''}`);
  writeFileSync(join(dir, `${id}${r.gpu ? '-webgpu' : ''}.json`), JSON.stringify(r, null, 1));
  if (r.errors.length) { console.log('errors:\n  ' + r.errors.join('\n  ')); process.exit(1); }
  process.exit(0);
}

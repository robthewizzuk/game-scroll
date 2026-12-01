// Engine test scenes on film (studio tool "scene"): one of the scenes in src/detail-scenes.js (valley, forest, town, square, hall,
// lineup, faces, hair...) flown along its own path and filmed as a GIF and an MP4, or a few stills, in any of its modes, so a
// change to a detail system, a light, a material or the sky is judged moving and against main (studio compare scene ...).
//
//   node scripts/studio.mjs scene square                    the square's run, 'on' mode, 4 s of its path as a clip (WebGPU)
//   node scripts/studio.mjs scene hall modes=none,traced     each mode filmed, side by side in one clip (what a system is worth)
//   node scripts/studio.mjs scene town --stills 2,9,20       stills at those seconds of its path instead of a clip
//   --webgl   --w 480 --h 270   --tier 2 (0..3)   --from 0 --secs 4 (of the path)   --frames 48   --fps 12   --out <dir>
//   --list (the scenes and their modes, from src/detail-scenes.js)
// About 2 s a frame on software WebGPU at 480x270 here; a scene takes 10 s to a minute or two to build first.
import { mkdirSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { ROOT, openPage, bytesOf } from './lib/page.mjs';
import { OUT, stack, ffmpeg } from './lib/stage.mjs';
import { board } from './lib/board.mjs';

/** The scenes and what each shows (read from src/detail-scenes.js's SCENES list). */
export const sceneList = () => [...readFileSync(join(ROOT, 'src/detail-scenes.js'), 'utf8').matchAll(/^\s*\['([a-z-]+)', '([^']+)', '([^']+)'/gm)].map(m => ({ key: m[1], name: m[2], what: m[3] }));

/** Films one scene in one mode: frames along its path. Returns the frames' paths. */
export async function film(key, mode, { gpu = true, w = 480, h = 270, tier = 2, from = 0, secs = 4, frames = 48, stills = null, dir }) {
  const pathSecs = Math.max(from + secs, ...(stills || [0])) + 1;
  const { page, close, errors } = await openPage('scripts/detail-test/probe.html', `scene=${key}&mode=${mode}&w=${w}&h=${h}&tier=${tier}&seconds=${pathSecs}`, { gpu, wait: () => typeof window.prep === 'function' });
  try {
    const prep = await page.evaluate(() => window.prep()); mkdirSync(dir, { recursive: true });
    const times = stills || Array.from({ length: frames }, (_, i) => from + secs * i / frames), out = [];
    for (let i = 0; i < times.length; i++) { const url = await page.evaluate(([t, n]) => window.shot(t, n), [times[i], i === 0 || stills ? 20 : 1]); const f = join(dir, String(i).padStart(4, '0') + '.png'); writeFileSync(f, bytesOf(url)); out.push(f); }
    if (errors.length) console.log('page errors:\n  ' + errors.slice(0, 5).join('\n  '));
    return { prep, files: out, times };
  } finally { await close(); }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const argv = process.argv.slice(2), kv = Object.fromEntries(argv.filter(a => a.includes('=') && !a.startsWith('--')).map(a => a.split('='))), opt = (k, d) => { const i = argv.indexOf('--' + k); return i >= 0 ? argv[i + 1] : d; };
  if (argv.includes('--list')) { for (const s of sceneList()) console.log(s.key.padEnd(10), s.what); process.exit(0); }
  const VALUED = new Set(['--w', '--h', '--tier', '--from', '--secs', '--frames', '--fps', '--out', '--stills']), key = argv.find((a, i) => !a.startsWith('--') && !a.includes('=') && !VALUED.has(argv[i - 1]));
  if (!key || !sceneList().some(s => s.key === key)) { console.log('usage: node scripts/studio.mjs scene <scene> [modes=off,on] [--stills 2,9] [--webgl] ... (--list for the scenes)'); process.exit(2); }
  const modes = (kv.modes || kv.mode || 'on').split(','), out = resolve(opt('out', join(OUT, 'scene'))), stills = opt('stills') ? opt('stills').split(',').map(Number) : null, fps = +opt('fps', 12);
  const o = { gpu: !argv.includes('--webgl'), w: +opt('w', 480), h: +opt('h', 270), tier: +opt('tier', 2), from: +opt('from', 0), secs: +opt('secs', 4), frames: +opt('frames', 48), stills };
  mkdirSync(out, { recursive: true }); const made = [];
  for (const m of modes) {
    const t0 = Date.now(), dir = join(out, `${key}-${m}-frames`); rmSync(dir, { recursive: true, force: true });
    const r = await film(key, m, { ...o, dir }); console.log(`${key} · ${r.prep.mode}: built in ${(r.prep.made / 1000).toFixed(1)} s, ${r.files.length} frames in ${((Date.now() - t0) / 1000).toFixed(0)} s`);
    if (stills) { const b = join(out, `${key}-${m}.png`); await board([r.files.map((f, i) => ({ path: f, label: `${key} · ${r.prep.mode} · ${r.times[i]} s` }))], b); rmSync(dir, { recursive: true, force: true }); made.push(b); continue; }
    if (!ffmpeg()) { console.log('no ffmpeg: frames in', dir); made.push(dir); continue; }
    const base = join(out, `${key}-${m}`), inp = ['-y', '-loglevel', 'error', '-framerate', String(fps), '-i', join(dir, '%04d.png')];
    execFileSync('ffmpeg', [...inp, '-vf', `drawtext=text='${key} ${m}':x=10:y=8:fontcolor=white:fontsize=14:box=1:boxcolor=black@0.5,split[a][b];[a]palettegen=stats_mode=diff[p];[b][p]paletteuse=dither=bayer:bayer_scale=3`, '-loop', '0', base + '.gif']);
    execFileSync('ffmpeg', [...inp, '-vf', `drawtext=text='${key} ${m}':x=10:y=8:fontcolor=white:fontsize=14:box=1:boxcolor=black@0.5,pad=ceil(iw/2)*2:ceil(ih/2)*2`, '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '18', base + '.mp4']);
    rmSync(dir, { recursive: true, force: true }); made.push(base + '.gif', base + '.mp4');
  }
  if (modes.length > 1 && !stills && ffmpeg()) for (const ext of ['.gif', '.mp4']) made.push(stack(modes.map(m => join(out, `${key}-${m}${ext}`)), join(out, `${key}-${modes.join('-vs-')}${ext}`)));
  if (modes.length > 1 && stills) made.push(await board(modes.map(m => [{ path: join(out, `${key}-${m}.png`), label: m }]), join(out, `${key}-${modes.join('-vs-')}.png`)));
  console.log('saved:\n  ' + made.join('\n  '));
  process.exit(0);
}

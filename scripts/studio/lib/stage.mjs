// Runs a plan on the studio's stage (scripts/studio/stage/index.html) and saves what it drew: the sheet as a PNG and each clip as an
// animated GIF and an MP4 (ffmpeg; without it, the clip's frames as PNGs). The plan's format is at the top of the stage page.
import { mkdirSync, writeFileSync, rmSync, existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { execFileSync } from 'node:child_process';
import { ROOT, runPage, bytesOf } from './page.mjs';

export const OUT = join(ROOT, 'scripts/studio/out');   // (plans and frames on their way; never committed)
const has = cmd => { try { execFileSync(cmd, ['-version'], { stdio: 'ignore' }); return true; } catch { return false; } };

/** Draws a plan. Returns { sheet: path|null, clips: [{ label, gif, mp4, frames }], info, backend, ms }. */
export async function stage(plan, { out, gpu = true, name = 'sheet', log = s => console.log(s) } = {}) {
  mkdirSync(OUT, { recursive: true }); const id = `plan-${process.pid}-${Date.now()}.json`; writeFileSync(join(OUT, id), JSON.stringify(plan));
  const t0 = Date.now(), shots = plan.shots.length;
  log(`drawing ${shots} shot${shots > 1 ? 's' : ''} on ${gpu ? 'WebGPU' : 'WebGL'} (software here: about ${gpu ? 4 : 2} s a cell and ${gpu ? 2 : 1} s a clip frame, plus the people's sculpting)`);
  let res; try { res = await runPage('scripts/studio/stage/', 'plan=' + id, { gpu }); } finally { rmSync(join(OUT, id), { force: true }); }
  const dir = resolve(out || OUT); mkdirSync(dir, { recursive: true });
  const done = { sheet: null, clips: [], info: res.info, backend: res.backend, ms: Date.now() - t0 };
  if (res.sheet) { done.sheet = join(dir, name + '.png'); writeFileSync(done.sheet, bytesOf(res.sheet)); }
  res.clips.forEach((c, k) => {
    const base = join(dir, `${name}-clip${res.clips.length > 1 ? k + 1 : ''}`), fdir = base + '-frames'; mkdirSync(fdir, { recursive: true });
    c.frames.forEach((f, i) => writeFileSync(join(fdir, String(i).padStart(4, '0') + '.png'), bytesOf(f)));
    const e = { label: c.label, frames: fdir, gif: null, mp4: null };
    if (has('ffmpeg')) {
      const inp = ['-y', '-loglevel', 'error', '-framerate', String(c.fps), '-i', join(fdir, '%04d.png')];
      execFileSync('ffmpeg', [...inp, '-vf', 'split[a][b];[a]palettegen=stats_mode=diff[p];[b][p]paletteuse=dither=bayer:bayer_scale=3', '-loop', '0', base + '.gif']); e.gif = base + '.gif';
      execFileSync('ffmpeg', [...inp, '-vf', 'pad=ceil(iw/2)*2:ceil(ih/2)*2', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '18', base + '.mp4']); e.mp4 = base + '.mp4';
      rmSync(fdir, { recursive: true, force: true }); e.frames = null;
    }
    done.clips.push(e);
  });
  return done;
}

/** Side by side (or one above the other) of pictures or clips of the same size: before and after. ffmpeg. */
export function stack(inputs, outPath, { vertical = false } = {}) {
  if (!has('ffmpeg')) throw new Error('stacking pictures needs ffmpeg (brew install ffmpeg / apt install ffmpeg)');
  const n = inputs.length, f = `${inputs.map((_, i) => `[${i}:v]`).join('')}${vertical ? 'vstack' : 'hstack'}=inputs=${n}`;
  const gif = outPath.endsWith('.gif');
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', ...inputs.flatMap(i => ['-i', i]), '-filter_complex', gif ? `${f},split[a][b];[a]palettegen[p];[b][p]paletteuse` : f, ...(gif ? ['-loop', '0'] : outPath.endsWith('.mp4') ? ['-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '18'] : []), outPath]);
  return outPath;
}
export const ffmpeg = () => has('ffmpeg');
export { existsSync };

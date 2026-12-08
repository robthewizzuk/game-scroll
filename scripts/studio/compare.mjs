// Before and after (studio tool "compare"): runs a studio tool on the base (main, or any git ref) and on the working tree, with
// the same arguments, and lays the two side by side: sheets one over the other, clips side by side as one GIF and MP4, fit
// numbers as what got better and what got worse. The tools come from here and the engine from each side, so a tool made today
// can show a change against code that never had it.
//
//   node scripts/studio.mjs compare people street=33 cams=seat,hem          the seat and hem of one person, main against here
//   node scripts/studio.mjs compare clip stop street=37 -- --webgl           a clip, main against here
//   node scripts/studio.mjs compare fit street=38                            the fit numbers, main against here
//   node scripts/studio.mjs compare scene hall mode=traced                   an engine test scene filmed on main and here
//   node scripts/studio.mjs compare game sling-smash --webgpu                a game with the same taps on main and here
//   node scripts/studio.mjs compare trace                                    the ray tracer's level kept up to date in a drive, main against here
//   --base <ref> (default origin/main)   --out <dir> (default scripts/studio/out/compare)
// The base is a git worktree in the system's temp folder, made once a commit and kept, with this checkout's node_modules linked in.
import { execFileSync, spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readdirSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ROOT } from './lib/page.mjs';
import { OUT, stack, ffmpeg } from './lib/stage.mjs';
import { board } from './lib/board.mjs';

const git = (...a) => execFileSync('git', a, { cwd: ROOT, encoding: 'utf8' }).trim();

/** A checkout of `ref` beside this one (made once a commit), with the studio's tools of today copied in and node_modules linked. */
export function baseTree(ref) {
  try { git('rev-parse', '--verify', '-q', ref + '^{commit}'); } catch { if (ref.startsWith('origin/')) git('fetch', '-q', 'origin', ref.slice(7)); }
  const sha = git('rev-parse', ref + '^{commit}'), dir = join(tmpdir(), 'gs-studio-base', sha.slice(0, 12));
  if (!existsSync(join(dir, 'package.json'))) { rmSync(dir, { recursive: true, force: true }); git('worktree', 'prune'); git('worktree', 'add', '--detach', '-f', dir, sha); }
  if (!existsSync(join(dir, 'node_modules'))) symlinkSync(join(ROOT, 'node_modules'), join(dir, 'node_modules'), 'dir');
  rmSync(join(dir, 'scripts/studio'), { recursive: true, force: true });
  cpSync(join(ROOT, 'scripts/studio'), join(dir, 'scripts/studio'), { recursive: true, filter: s => !s.includes(join('scripts', 'studio', 'out')) });
  return { dir, sha };
}

const run = (root, tool, args, out) => {
  const json = tool === 'fit' || tool === 'trace';
  const r = spawnSync(process.execPath, [join(root, 'scripts/studio', tool + '.mjs'), ...args, ...(json ? ['--json'] : ['--out', out])], { cwd: root, encoding: 'utf8', maxBuffer: 1 << 28, stdio: json ? ['ignore', 'pipe', 'inherit'] : 'inherit' });
  if (r.status) throw new Error(`${tool} failed in ${root}`);
  return r.stdout;
};

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const argv = process.argv.slice(2), opt = k => { const i = argv.indexOf('--' + k); return i >= 0 ? argv[i + 1] : null; };
  const [tool, ...rest] = argv.filter((a, i) => !['--base', '--out'].includes(a) && !['--base', '--out'].includes(argv[i - 1]));
  if (!['people', 'clip', 'fit', 'scene', 'game', 'trace'].includes(tool)) { console.log('usage: node scripts/studio.mjs compare people|clip|fit|scene|game|trace [their arguments] [--base origin/main] [--out dir]'); process.exit(2); }
  const ref = opt('base') || 'origin/main', out = resolve(opt('out') || join(OUT, 'compare')), { dir, sha } = baseTree(ref), here = git('rev-parse', '--short', 'HEAD') + (git('status', '--porcelain', '--', 'src').length ? '+changes' : '');
  console.log(`base: ${ref} (${sha.slice(0, 9)}) in ${dir}\nhere: ${here}`);
  if (tool === 'fit') {
    const { flaws } = await import('./fit.mjs'), A = JSON.parse(run(dir, 'fit', rest)), B = JSON.parse(run(ROOT, 'fit', rest)), a = flaws(A.runs), b = flaws(B.runs);
    const gone = a.lines.filter(l => !b.lines.includes(l)), came = b.lines.filter(l => !a.lines.includes(l)), moved = [];
    for (const [k, v] of Object.entries(b.nums)) if (k in a.nums && Math.abs(a.nums[k] - v) > (k.includes('/pocket ') ? .05 : .3)) moved.push(`${k}: ${a.nums[k]} -> ${v}`);
    console.log(`\nflaws: ${a.lines.length} on the base, ${b.lines.length} here`);
    if (gone.length) console.log(`\ngone (${gone.length}):\n  ` + gone.join('\n  '));
    if (came.length) console.log(`\nnew (${came.length}):\n  ` + came.join('\n  '));
    if (moved.length) console.log(`\nnumbers that moved (${moved.length}):\n  ` + moved.join('\n  '));
    process.exit(came.length ? 1 : 0);
  }
  if (tool === 'trace') {
    const { table } = await import('./trace.mjs'), a = JSON.parse(run(dir, 'trace', rest)), b = JSON.parse(run(ROOT, 'trace', rest));
    console.log(`\nbefore (${ref}):\n` + table(a) + `\n\nafter (here):\n` + table(b));
    process.exit(0);
  }
  const A = join(out, 'base'), B = join(out, 'here'); rmSync(out, { recursive: true, force: true }); mkdirSync(A, { recursive: true }); mkdirSync(B, { recursive: true });
  run(dir, tool, rest, A); run(ROOT, tool, rest, B);
  for (const f of readdirSync(B)) {
    if (!existsSync(join(A, f))) continue;
    if (f.endsWith('.png')) console.log('before/after:', await board([[{ path: join(A, f), label: `before: ${ref} ${sha.slice(0, 9)}` }], [{ path: join(B, f), label: `after: ${here}` }]], join(out, f.replace('.png', '-before-after.png'))));
    else if ((f.endsWith('.gif') || f.endsWith('.mp4')) && ffmpeg()) console.log('before | after:', stack([join(A, f), join(B, f)], join(out, f.replace(/(\.\w+)$/, '-before-after$1'))));
  }
  process.exit(0);
}

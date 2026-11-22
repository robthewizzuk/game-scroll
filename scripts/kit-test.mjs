// Checks of the game kits in Node. Each part is a file in scripts/kit-tests/ (one kit, or one thing a kit does), run in
// its own Node so no part leans on what another loaded.
//
//   npm run kit-test                   every part, several at once; one line when all pass
//   npm run kit-test fluid city        only these parts (a name, or the start of one: "models" runs every models-* part)
//   npm run kit-test -- --changed      only the parts that reach a file changed since origin/main, or not yet committed
//                                      (--since <ref>: since another commit or branch)
//   npm run kit-test -- --list         the parts, and with --changed the ones it would run
//   -v, --verbose   each part's own lines        --times   how long each part took, slowest first
//   --jobs N        how many at once (default: this machine's processors)
//
// A pass prints little on purpose: a part's lines are shown when it fails (with the line of the failed check in its own
// file), with -v, or when you name it. A new check goes in the part for its kit, or in a new file in scripts/kit-tests/
// (found by itself; start it with `import assert from 'node:assert/strict';` and load what it needs, as the others do).
import { spawn, execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ME = fileURLToPath(import.meta.url), ROOT = resolve(dirname(ME), '..'), DIR = join(ROOT, 'scripts', 'kit-tests');
const argv = process.argv.slice(2);

// ---- one part, in this Node (what the runner starts for each part)
if (argv[0] === '--part') {
  try { await import(pathToFileURL(join(DIR, argv[1] + '.mjs')).href); }
  catch (e) { console.error(e?.stack || e); process.exit(1); }   // the message and where, without Node's own dump of the error
  process.exit(0);   // every check passed; something a kit started (a timer, a worker) would keep Node waiting
}

const flag = name => argv.includes(name), value = name => { const i = argv.indexOf(name); return i >= 0 ? argv[i + 1] : null; };
const VERBOSE = flag('-v') || flag('--verbose'), CHANGED = flag('--changed') || flag('--since'), LIST = flag('--list'), TIMES = flag('--times');
const JOBS = Math.max(1, Number(value('--jobs')) || availableParallelism());
const named = argv.filter((a, i) => !a.startsWith('-') && argv[i - 1] !== '--jobs' && argv[i - 1] !== '--since');
const ALL = readdirSync(DIR).filter(f => f.endsWith('.mjs')).map(f => f.slice(0, -4)).sort();

// ---- which parts
let parts = ALL, why = '';
if (named.length) {
  parts = []; const none = [];
  for (const n of named) {
    const hit = ALL.includes(n) ? [n] : ALL.filter(p => p.startsWith(n + '-') || p.startsWith(n));
    if (hit.length) parts.push(...hit); else none.push(n);
  }
  if (none.length) { console.error(`no kit test part called ${none.join(', ')} (npm run kit-test -- --list)`); process.exit(1); }
  parts = [...new Set(parts)];
}
if (CHANGED) {
  const files = changedFiles();
  if (!files) why = ' (could not tell what changed, so every part)';
  else if (files.some(f => /^(package(-lock)?\.json|scripts\/kit-test\.mjs)$/.test(f))) why = ' (the packages or the runner changed, so every part)';
  else {
    const set = new Set(files), all = parts.length;
    parts = parts.filter(p => reach(join(DIR, p + '.mjs')).some(f => set.has(f)));
    why = ` (${parts.length} of ${all} parts reach the ${files.length} changed file${files.length === 1 ? '' : 's'})`;
  }
}
if (LIST) { console.log(parts.join('\n') || 'none'); process.exit(0); }
if (!parts.length) { console.log(`kit tests: nothing to run${why}`); process.exit(0); }

// ---- run them
const SHOW = VERBOSE || (named.length > 0 && parts.length <= 6), t0 = Date.now(), done = [], queue = [...parts];
const secs = ms => (ms / 1000).toFixed(ms < 10000 ? 1 : 0) + ' s';
function run(part) {
  return new Promise(res => {
    const t = Date.now(), child = spawn(process.execPath, [ME, '--part', part], { cwd: ROOT, env: process.env, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = ''; child.stdout.on('data', d => out += d); child.stderr.on('data', d => out += d);
    const limit = setTimeout(() => { out += '\n(stopped: still running after 10 minutes)'; child.kill('SIGKILL'); }, 600000);
    child.on('close', code => { clearTimeout(limit); res({ part, ok: code === 0, out: out.trimEnd(), ms: Date.now() - t }); });
  });
}
async function worker() {
  for (let part; (part = queue.shift());) {
    const r = await run(part); done.push(r);
    if (SHOW && r.ok) console.log(`${r.out ? r.out + '\n' : ''}ok    ${r.part}  ${secs(r.ms)}`);
  }
}
await Promise.all(Array.from({ length: Math.min(JOBS, parts.length) }, worker));

const bad = done.filter(r => !r.ok);
for (const r of bad) {
  // the failed check's own line: the first frame of the stack that is in the part's file
  const at = r.out.match(new RegExp(`kit-tests/${r.part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\.mjs:(\\d+)`));
  console.log(`\nFAIL  ${r.part}  ${secs(r.ms)}${at ? `  scripts/kit-tests/${r.part}.mjs:${at[1]}` : ''}   (again: node scripts/kit-test.mjs ${r.part})`);
  const lines = r.out.split('\n'); console.log((lines.length > 60 ? ['…', ...lines.slice(-60)] : lines).map(l => '  ' + (l.length > 600 ? l.slice(0, 600) + '…' : l)).join('\n'));
}
if (TIMES) console.log([...done].sort((a, b) => b.ms - a.ms).slice(0, 15).map(r => `${secs(r.ms).padStart(7)}  ${r.part}`).join('\n'));
console.log(`${bad.length ? '\n' : ''}kit tests: ${bad.length ? `${bad.length} of ${parts.length} parts FAILED (${bad.map(r => r.part).join(', ')})` : `${parts.length} part${parts.length === 1 ? '' : 's'} passed`} in ${secs(Date.now() - t0)}${why}`);
process.exit(bad.length ? 1 : 0);

// ---- what changed, and what each part reaches
function changedFiles() {
  const git = (...a) => execFileSync('git', a, { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  try {
    let base = ''; for (const ref of value('--since') ? [value('--since')] : ['origin/main', 'main']) { try { base = git('merge-base', ref, 'HEAD'); break; } catch { /* next */ } }
    if (!base) return null;
    return [...new Set([...git('diff', '--name-only', base).split('\n'), ...git('ls-files', '--others', '--exclude-standard').split('\n')].filter(Boolean))];
  } catch { return null; }
}
// every file a part reads through relative imports (import, import(), new URL(..., import.meta.url), require), followed all the way
function reach(file) {
  const seen = new Set(), todo = [file];
  while (todo.length) {
    const f = todo.pop(); if (seen.has(f)) continue; seen.add(f);
    if (!/\.(m?js|cjs)$/.test(f)) continue;
    let text; try { text = readFileSync(f, 'utf8'); } catch { continue; }
    for (const m of text.matchAll(/(?:\bfrom\s*|\bimport\s*\(?\s*|\bnew URL\(\s*|\brequire\(\s*|\(import\.meta\.url\)\(\s*)['"](\.{1,2}\/[^'"?]+)(?:\?[^'"]*)?['"]/g)) {
      const to = resolve(dirname(f), m[1]); if (existsSync(to)) todo.push(to);
    }
  }
  return [...seen].map(f => relative(ROOT, f).split('\\').join('/'));
}

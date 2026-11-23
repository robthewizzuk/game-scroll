// Builds the engine's own WebAssembly from its C sources into JavaScript files that hold the module's bytes as text (so
// there is no .wasm file to ship, and a worker or Node takes it like any other module).
//   node scripts/build-wasm.mjs           every module below
//   node scripts/build-wasm.mjs --check   only says whether each built file is as new as its source (the kit test does the same)
// Needs clang with the wasm32 target and wasm-ld (Ubuntu: apt install clang lld). Each built file names its source's SHA-256,
// so a change to the C without a build is caught; the bytes themselves may differ between clang versions.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
export const MODULES = [
  // the sculptor's measuring (field.js): exact 64-bit sums, no fast-math, so it matches the JavaScript to the last bit
  // (bulk memory: memory.fill for clearing; non-trapping float to int: a whole number without a range check. Both in every browser
  // since 2021: Safari 15, Chrome 75, Firefox 64)
  { src: 'src/kit/models/sculpt-core.c', out: 'src/kit/models/sculpt-core-wasm.js', flags: ['-O3', '-mbulk-memory', '-mnontrapping-fptoint'] },
];
export const sourceHash = file => createHash('sha256').update(fs.readFileSync(path.join(root, file))).digest('hex');
export const builtHash = file => { try { return /export const source = '([0-9a-f]+)'/.exec(fs.readFileSync(path.join(root, file), 'utf8'))?.[1] || null; } catch { return null; } };

if (import.meta.url === `file://${process.argv[1]}`) {
  const check = process.argv.includes('--check'); let bad = 0;
  for (const m of MODULES) {
    const h = sourceHash(m.src);
    if (check) { const ok = builtHash(m.out) === h; if (!ok) bad++; console.log(`${ok ? 'up to date' : 'OUT OF DATE'}  ${m.out}`); continue; }
    const tmp = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'gs-wasm-')), 'm.wasm');
    execFileSync('clang', ['--target=wasm32', ...m.flags, '-nostdlib', '-Wl,--no-entry', '-Wl,--export-dynamic', '-o', tmp, path.join(root, m.src)], { stdio: 'inherit' });
    const bytes = fs.readFileSync(tmp), ver = execFileSync('clang', ['--version']).toString().split('\n')[0];
    const b64 = bytes.toString('base64').replace(/.{1,120}/g, s => `'${s}'`).replace(/''/g, "' +\n  '");
    fs.writeFileSync(path.join(root, m.out), `// Made by scripts/build-wasm.mjs from ${path.basename(m.src)} (${ver}): do not edit, change the C and build again.\n` +
      `// The module's bytes as text: ${bytes.length} bytes. Kit use only.\n` +
      `export const source = '${h}';\n` +
      `export const base64 =\n  ${b64};\n`);
    console.log(`${m.out}: ${bytes.length} bytes`);
  }
  if (bad) process.exit(1);
}

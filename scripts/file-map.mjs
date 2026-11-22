// A map of a big file: what is in it and on which lines, so you read the part you need and not the file.
//
//   npm run map src/kit/hd3d.js            the file's outline in at most about 150 lines: its classes, functions and
//                                          big constants with their line ranges, sizes and the first words of their
//                                          comments; anything over about 150 lines is opened up (a class's methods, the
//                                          functions inside a function); runs of small things are folded into one line
//   npm run map src/kit/hd3d.js shadow     everything whose name has "shadow" in it, with where it sits and what is
//                                          inside it (several words: any of them)
//   npm run map docs/testing.md            a Markdown file: its headings with their line ranges
//   npm run map -- --big                   the biggest source files in the repo (the ones worth a map)
//   --lines N                              a longer or shorter outline (default 150)
//
// Nothing is saved: a map is made from the file as it is now, so its line numbers are right when you read them.
// Works on .js, .mjs, .cjs, .ts and .d.ts (parsed, not guessed) and .md.
import { execFileSync } from 'node:child_process';
import { readFileSync, statSync } from 'node:fs';
import { dirname, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const argv = process.argv.slice(2), value = n => { const i = argv.indexOf(n); return i >= 0 ? argv[i + 1] : null; };
const words = argv.filter((a, i) => !a.startsWith('--') && argv[i - 1] !== '--lines');
const BUDGET = Math.max(20, Number(value('--lines')) || 150);

if (argv.includes('--big')) {
  const files = execFileSync('git', ['ls-files', 'src', 'scripts', 'docs', 'desktop', 'workers', '*.md'], { cwd: ROOT, encoding: 'utf8' }).split('\n')
    .filter(f => /\.(m?js|cjs|ts|md)$/.test(f) && !/(-data|-model|-bank)\.js$|^docs\/kits\//.test(f));
  const rows = files.map(f => { const t = readFileSync(resolve(ROOT, f), 'utf8'); return { f, lines: t.split('\n').length - (t.endsWith('\n') ? 1 : 0), kb: Math.round(t.length / 1024) }; }).filter(r => r.kb >= 60 && r.kb * 1024 / r.lines < 1500).sort((a, b) => b.kb - a.kb);
  console.log(`${rows.length} files of 60 KB or more (data tables left out); npm run map <file> for an outline\n` + rows.map(r => `${String(r.kb).padStart(5)} KB ${String(r.lines).padStart(6)} lines  ${r.f}`).join('\n'));
  process.exit(0);
}
const file = words.shift();
if (!file) { console.log('Usage: npm run map <file> [name ...] [--lines N]   |   npm run map -- --big'); process.exit(1); }
const path = resolve(process.cwd(), file), src = readFileSync(path, 'utf8'), rel = relative(ROOT, path).split('\\').join('/');
const starts = [0]; for (let i = 0; i < src.length; i++) if (src.charCodeAt(i) === 10) starts.push(i + 1);
const lineOf = pos => { let a = 0, b = starts.length - 1; while (a < b) { const m = (a + b + 1) >> 1; if (starts[m] <= pos) a = m; else b = m - 1; } return a + 1; };
const total = starts.length - (src.endsWith('\n') ? 1 : 0);
const cut = (s, n) => (s = s.replace(/\s+/g, ' ').trim()).length > n ? s.slice(0, n - 1).trimEnd() + '…' : s;

// ---- the tree: { name, label, a, b (lines), doc, kids }
let tree;
if (/\.md$/.test(path)) {
  const lines = src.split('\n'), heads = []; let fence = false;
  lines.forEach((l, i) => { if (/^(```|~~~)/.test(l)) fence = !fence; const m = !fence && l.match(/^(#{1,4})\s+(.*)/); if (m) heads.push({ depth: m[1].length, name: m[2].replace(/[`*]/g, ''), label: m[1] + ' ' + cut(m[2], 90), a: i + 1, b: total, doc: '', kids: [] }); });
  heads.forEach((h, i) => { const next = heads.slice(i + 1).find(x => x.depth <= h.depth); h.b = next ? next.a - 1 : total; });
  tree = []; const stack = [];
  for (const h of heads) { while (stack.length && stack[stack.length - 1].depth >= h.depth) stack.pop(); (stack.length ? stack[stack.length - 1].kids : tree).push(h); stack.push(h); }
} else {
  const { parseAst } = await import('rolldown/parseAst');
  const ast = parseAst(src, { lang: /\.ts$/.test(path) ? 'ts' : 'js', sourceType: /\.cjs$/.test(path) ? 'commonjs' : 'module' });
  const text = n => src.slice(n.start, n.end);
  const docOf = start => {   // the comment that ends just above (a /** */ block, or // lines), its first sentence
    let i = start; while (i > 0 && /[ \t]/.test(src[i - 1])) i--;
    if (src[i - 1] !== '\n') return '';
    let e = i - 1, out = '';
    if (src.slice(Math.max(0, e - 2), e) === '*/') { const s = src.lastIndexOf('/*', e); if (s >= 0) out = src.slice(s, e).replace(/^\/\*+|\*\/$/g, '').replace(/^\s*\*\s?/gm, ''); }
    else { const got = []; for (let ln = lineOf(e) - 1; ln >= 0; ln--) { const l = src.slice(starts[ln], starts[ln + 1] ?? src.length).trim(); if (l.startsWith('//')) got.unshift(l.replace(/^\/\/+\s?/, '')); else break; } out = got.join(' '); }
    out = out.replace(/\s+/g, ' ').replace(/^[-=#\s]+/, '').trim();
    const m = out.match(/^(.{12,}?[.:;!?])(\s|$)/); return cut(m ? m[1].replace(/[:;]$/, '') : out, 76);
  };
  const params = f => f?.params ? '(' + cut(f.params.map(text).join(', '), 44) + ')' : '';
  const isFn = n => n && /^(FunctionExpression|ArrowFunctionExpression|FunctionDeclaration|TSDeclareFunction)$/.test(n.type);
  const keyName = k => k ? (k.name ?? k.value ?? cut(text(k), 30)) + '' : '?';
  const node = (name, label, n, kids, from = n) => ({ name, label, a: lineOf(from.start), b: lineOf(n.end - 1), doc: docOf(from.start), kids: kids || [] });
  function inside(n) {   // what is worth naming inside a function, class, object or block
    if (!n) return [];
    if (isFn(n)) return n.body?.type === 'BlockStatement' ? statements(n.body.body) : n.body ? valueKids(n.body) : [];
    if (n.type === 'ClassDeclaration' || n.type === 'ClassExpression') return n.body.body.map(m => {
      if (m.type === 'MethodDefinition') { const k = keyName(m.key), pre = (m.static ? 'static ' : '') + (m.kind === 'get' || m.kind === 'set' ? m.kind + ' ' : ''); return node(k, pre + k + params(m.value), m, inside(m.value)); }
      if (m.type === 'PropertyDefinition') return node(keyName(m.key), (m.static ? 'static ' : '') + keyName(m.key) + (isFn(m.value) ? params(m.value) : ''), m, valueKids(m.value));
      return node('', cut(text(m), 40), m);
    });
    return valueKids(n);
  }
  function valueKids(v) {
    if (!v) return [];
    if (isFn(v) || v.type === 'ClassExpression') return inside(v);
    if (v.type === 'ObjectExpression') return v.properties.filter(p => p.type === 'Property').map(p => node(keyName(p.key), keyName(p.key) + (isFn(p.value) ? params(p.value) : ''), p, valueKids(p.value)));
    if (v.type === 'CallExpression' || v.type === 'NewExpression') return v.arguments.flatMap(a => isFn(a) || a.type === 'ObjectExpression' ? valueKids(a) : []);   // an IIFE, a wrapper
    if (v.type === 'AwaitExpression' || v.type === 'ParenthesizedExpression') return valueKids(v.argument || v.expression);
    return [];
  }
  function statements(list) {
    const out = [];
    for (const st of list) {
      const n = /^Export(Named|Default)Declaration$/.test(st.type) && st.declaration ? st.declaration : st, ex = n !== st ? (st.type === 'ExportDefaultDeclaration' ? 'export default ' : 'export ') : '';
      if (n.type === 'ImportDeclaration') out.push({ ...node('', 'imports', n), imports: true });
      else if (n.type === 'FunctionDeclaration' || n.type === 'TSDeclareFunction') out.push(node(n.id?.name || 'default', `${ex}function ${n.id?.name || ''}${params(n)}`, n, inside(n), st));
      else if (n.type === 'ClassDeclaration') out.push(node(n.id?.name || 'default', `${ex}class ${n.id?.name || ''}${n.superClass ? ' extends ' + cut(text(n.superClass), 30) : ''}`, n, inside(n), st));
      else if (n.type === 'VariableDeclaration') for (const d of n.declarations) {
        const name = d.id.type === 'Identifier' ? d.id.name : cut(text(d.id), 50), v = d.init, one = n.declarations.length === 1;
        out.push(node(name, `${one ? ex : ''}${n.kind} ${name}${isFn(v) ? ' = ' + params(v) + ' =>' : v?.type === 'ClassExpression' ? ' = class' : ''}`, d, valueKids(v), one ? st : d));
      }
      else if (n.type === 'TSInterfaceDeclaration') out.push(node(n.id.name, `${ex}interface ${n.id.name}`, n, n.body.body.map(m => node(keyName(m.key), keyName(m.key) + (m.type === 'TSMethodSignature' ? '()' : ''), m)), st));
      else if (n.type === 'TSTypeAliasDeclaration') out.push(node(n.id.name, `${ex}type ${n.id.name}`, n, [], st));
      else if (n.type === 'TSModuleDeclaration') out.push(node(keyName(n.id), `${ex}namespace ${keyName(n.id)}`, n, n.body?.body ? statements(n.body.body) : [], st));
      else if (n.type === 'ReturnStatement' && n.argument) out.push(node('return', 'return ' + (n.argument.type === 'ObjectExpression' ? '{…}' : cut(text(n.argument), 30)), n, valueKids(n.argument)));
      else if (n.type === 'ExpressionStatement' && n.expression.type === 'AssignmentExpression') { const l = cut(text(n.expression.left), 50); out.push(node(l.split('.').pop(), l + (isFn(n.expression.right) ? ' = ' + params(n.expression.right) + ' =>' : ' ='), n, valueKids(n.expression.right))); }
      else if (n.type === 'BlockStatement') out.push(node('', '{ block }', n, statements(n.body)));
      else if (n.type === 'ExportDefaultDeclaration') out.push(node('default', 'export default ' + cut(text(n.declaration), 30), n, valueKids(n.declaration)));
      else out.push({ ...node('', cut(text(n), 34), n, n.type === 'ExpressionStatement' ? valueKids(n.expression) : n.type === 'IfStatement' || /^(For|While|Try)/.test(n.type) ? [] : []), code: true });
    }
    return out;
  }
  tree = statements(ast.body);
}

// ---- print
const size = n => n.b - n.a + 1, span = n => n.a === n.b ? `${n.a}` : `${n.a}-${n.b}`;
const head = `${rel}  ${total.toLocaleString('en')} lines, ${Math.round(statSync(path).size / 1024)} KB`;
function render(list, depth, open, small, out) {   // open: lines over which a thing is opened up; small: lines under which things fold together
  let run = [];
  const flush = () => {
    if (!run.length) return;
    if (run.length === 1 && !run[0].imports && !run[0].code) line(run[0], depth, out);
    else { const names = run.filter(n => n.name).map(n => n.name), n = run.length, a = run[0].a, b = run[run.length - 1].b;
      out.push(`${' '.repeat(depth * 2)}${`${a}-${b}`.padEnd(11)} ${run.every(x => x.imports) ? 'imports' : `${n} small${names.length ? ': ' + cut(names.join(', '), 100) : ''}`}`); }
    run = [];
  };
  for (const n of list) {
    if (size(n) < small || n.imports || n.code && size(n) < open) { run.push(n); continue; }
    flush(); line(n, depth, out);
    if (n.kids.length && size(n) >= open) render(n.kids, depth + 1, open, small, out);
  }
  flush();
}
function line(n, depth, out) { out.push(`${' '.repeat(depth * 2)}${span(n).padEnd(11)} ${n.label}${size(n) > 1 ? `  [${size(n)}]` : ''}${n.doc ? '   ' + n.doc : ''}`); }

if (words.length) {   // by name: every match, where it sits, and what is inside it
  const want = words.map(w => w.toLowerCase()), out = []; let hits = 0, under = null;
  (function find(list, trail) {
    for (const n of list) {
      if (n.name && want.some(w => n.name.toLowerCase().includes(w))) {
        hits++; if (out.length > 400) continue;
        const where = trail.length ? `in ${trail.map(t => `${t.label.replace(/\s*=?\s*\(.*$/, '')} (${span(t)})`).join(' > ')}:` : 'at the top of the file:';
        if (where !== under) out.push(under = where);
        line(n, 1, out); if (n.kids.length) render(n.kids, 2, 60, 6, out);
      } else find(n.kids, [...trail, n]);
    }
  })(tree, []);
  console.log(`${head}\n${hits ? `${hits} thing${hits === 1 ? '' : 's'} named like ${words.join(', ')}:\n` + out.join('\n') : `nothing named like ${words.join(', ')} (names only: for text, search the file)`}`);
} else {
  let out = [];
  for (const [open, small] of [[150, 8], [150, 14], [200, 22], [300, 35], [400, 50], [600, 80], [1000, 140], [2000, 300]]) { out = []; render(tree, 0, open, small, out); if (out.length <= BUDGET) break; }
  console.log(`${head}   (lines  name  [size]  what its comment says; "npm run map ${rel} <name>" opens one up)\n${out.join('\n')}`);
}

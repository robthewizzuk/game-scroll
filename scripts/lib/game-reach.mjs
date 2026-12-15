// Which games a change to shared code can reach, for the PR check's sample of games (scripts/pick-games.mjs).
//
// A game reaches gs only through the parts it names (gs.city, const { Feel } = gs.effects ...). Each part is a module
// (or a few) that src/gamescroll.js or one of its chunks (src/gs-3d.js ...) puts on gs; that module and every file it
// imports is what the part "reaches". A changed file then matters to a game when one of its parts reaches the file.
//
// Some changes reach every game, and say why (the sample is then the whole one, as before):
//   - a file outside src/kit and src/kit/models, or gamescroll.js, a chunk file, or a kit a chunk loads every time
//     (src/kit/gpu.js, ...) whatever the game uses
//   - a kit file no part reaches by its imports (it may be found another way: better to play them all)
// Test the union of the default and split builds. The combined build makes models and props ready
// for every 3D game, so a change to those still reaches Light and View games.
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { inspectGame } from './game-source.mjs';
import { PARTS_3D, ALSO_3D } from '../../src/gs-3d-parts.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..'), SRC = join(ROOT, 'src');
const rel = f => relative(ROOT, f).split('\\').join('/');

// a module's text without its comments (an example in a comment, import gs from '../gamescroll.js', is not an import)
const code = t => t.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[\s;{}])\/\/.*$/gm, '$1');

/** Every file a module reads through relative imports (import, import(), new URL(..., import.meta.url), require), followed all the way. */
export function reach(file, stop = new Set(), staticOnly = new Set()) {
  const seen = new Set(), todo = [file];
  while (todo.length) {
    const f = todo.pop(); if (seen.has(f)) continue; seen.add(f);
    if (!/\.(m?js|cjs)$/.test(f) || (f !== file && stop.has(f))) continue;
    let text; try { text = code(readFileSync(f, 'utf8')); } catch { continue; }
    for (const m of text.matchAll(/(\bfrom\s*|\bimport\s*\(?\s*|\bnew URL\(\s*|\brequire\(\s*|\(import\.meta\.url\)\(\s*)['"](\.{1,2}\/[^'"?]+)(?:\?[^'"]*)?['"]/g)) {
      if (staticOnly.has(f) && /^import\s*\(/.test(m[1])) continue;
      const to = resolve(dirname(f), m[2]); if (existsSync(to)) todo.push(to);
    }
  }
  return [...seen].map(rel);
}

// ---- the parts of gs and the modules each is made of, read from src/gamescroll.js and its chunks
function importsOf(file) {   // local name -> file, for a module's own imports
  const text = code(readFileSync(file, 'utf8')), out = {};
  for (const m of text.matchAll(/import\s+(?:\*\s+as\s+(\w+)|\{([^}]*)\}|(\w+))\s+from\s+['"](\.{1,2}\/[^'"]+)['"]/g)) {
    const to = resolve(dirname(file), m[4]);
    if (m[1] || m[3]) out[m[1] || m[3]] = to;
    else for (const n of m[2].split(',')) { const k = n.trim().split(/\s+as\s+/).pop(); if (k) out[k] = to; }
  }
  return out;
}
function chunkExports(file) {   // export name -> files, for a chunk (src/gs-3d.js ...)
  const text = code(readFileSync(file, 'utf8')), out = {}, imp = importsOf(file);
  for (const m of text.matchAll(/export\s+\*\s+as\s+(\w+)\s+from\s+['"](\.{1,2}\/[^'"]+)['"]/g)) out[m[1]] = [resolve(dirname(file), m[2])];
  for (const m of text.matchAll(/export\s+const\s+(\w+)\s*=\s*\{([^}]*)\}/g)) out[m[1]] = [...new Set(m[2].split(',').map(s => imp[s.trim().split(':').pop().trim()]).filter(Boolean))];
  return out;
}
// src/kit/gpu.js is imported by speed.js for the chip's name, so every game has it; the 3D renderers it loads with
// import() are made only for a 3D view, so a part outside the 3D group does not reach them.
const GPU_ONLY = new Set([join(SRC, 'kit', 'gpu.js')]);
let cache = null;
/** { parts: part -> files reached, group: part -> its lazy group (or 'core'), base: files every game reaches, groupBase: group -> files every game of it reaches } */
export function partMap() {
  if (cache) return cache;
  const GS = join(SRC, 'gamescroll.js'), text = readFileSync(GS, 'utf8'), imp = importsOf(GS);
  const roots = {}, group = {}, groupBase = {};
  // the parts every game has: `name: pick('name', modA, modB, { x })`, `prefs: prefsKit.prefs`, `tick,`
  const core = text.slice(text.indexOf('const core = {'), text.indexOf('\n};', text.indexOf('const core = {')));
  for (const line of core.split('\n').slice(1)) {
    const m = line.match(/^\s*(\w+)(?::\s*(.*?))?,?\s*$/); if (!m) continue;
    const ids = m[2] ? [...m[2].matchAll(/\b([A-Za-z_]\w*)\b/g)].map(x => x[1]) : [m[1]];
    roots[m[1]] = [...new Set(ids.map(i => imp[i]).filter(Boolean))]; group[m[1]] = 'core';
  }
  // The build flag changes which of these chunks load together. The single public
  // namespace still comes from the same modules and aliases in either build.
  const three = Object.fromEntries([...new Set(Object.values(PARTS_3D))].map(g => [g, join(SRC, `gs-${g}.js`)]));
  const exports3D = Object.fromEntries(Object.entries(three).map(([g, f]) => [g, chunkExports(f)]));
  const chunks = [...Object.values(three), join(SRC, 'gs-3d.js')];
  groupBase['3d'] = new Set([...chunks.map(rel), ...reach(join(SRC, 'kit', 'gpu.js'))]);
  for (const [part, g] of Object.entries(PARTS_3D)) {
    const ex = exports3D[g];
    roots[part] = [...(ex[part] || []), ...(ex[ALSO_3D[part]] || [])];
    group[part] = '3d';
  }
  // The other parts that load on first use: GROUPS = { name: { parts: [...], load: () => import(...) ... }, ... }
  const groups = text.slice(text.indexOf('const GROUPS = {'), text.indexOf('\nconst groupOf'));
  for (const g of groups.split(/\n  (?='?[\w-]+'?: \{ parts:)/).slice(1)) {
    const name = g.match(/^'?([\w-]+)'?/)[1], parts = [...g.match(/parts:\s*\[([^\]]*)\]/)[1].matchAll(/'(\w+)'/g)].map(m => m[1]);
    const loads = [...g.matchAll(/import\(['"](\.{1,2}\/[^'"]+)['"]\)/g)].map(m => resolve(SRC, m[1]));
    const chunk = loads.find(f => /\/gs-[\w-]+\.js$/.test(f)), ex = chunk ? chunkExports(chunk) : {};
    groupBase[name] = new Set(loads.filter(f => f !== chunk && !Object.values(ex).flat().includes(f)).flatMap(f => reach(f, new Set(), GPU_ONLY)));
    if (chunk) groupBase[name].add(rel(chunk));
    for (const p of parts) {
      group[p] = name;
      const fromChunk = ex[p] || [];
      roots[p] = fromChunk.length ? fromChunk : loads.filter(f => f !== chunk);   // (gs-action ...: each export is a part; ai, sketch, icons: the module it loads)
    }
  }
  // what gamescroll.js reaches whatever the game uses: itself and what it imports that is no part's
  const partRoots = new Set(Object.values(roots).flat()), loaded = new Set([...groups.matchAll(/import\(['"](\.{1,2}\/[^'"]+)['"]\)/g)].map(m => resolve(SRC, m[1])));
  const stop = new Set([...partRoots, ...loaded, ...chunks, ...GPU_ONLY]), base = new Set(reach(GS, stop).filter(f => !stop.has(resolve(ROOT, f))));
  const parts = Object.fromEntries(Object.entries(roots).map(([p, fs]) => [p, new Set(fs.flatMap(f => reach(f, new Set(), group[p] === '3d' ? new Set() : GPU_ONLY)))]));
  return cache = { parts, group, base, groupBase };
}

/** The parts a game names: gs.<part>, gs.<part>.<thing>, const { Feel } = gs.<part>, const { art } = gs. */
export function partsOfGame(src) {
  const { needs } = typeof src === 'string' ? inspectGame(src) : src;
  return new Set((needs['gamescroll.js'] || []).map(path => path.split('.')[0]));
}

/**
 * What changed files reach: { all: why every game is reached (or ''), parts: the parts reached, groups: lazy groups
 * every game of which is reached }. Only src/ files count here; the caller decides about other files.
 */
export function reached(files) {
  const { parts, base, groupBase } = partMap(), hit = new Set(), groups = new Set();
  for (const f of files) {
    if (NEVER_IN_PLAY.test(f)) continue;
    if (base.has(f)) return { all: `${f} is loaded for every game`, parts: hit, groups };
    let any = false;
    for (const [g, set] of Object.entries(groupBase)) if (set.has(f)) { groups.add(g); any = true; }
    for (const [p, set] of Object.entries(parts)) if (set.has(f)) { hit.add(p); any = true; }
    if (!any && !/^src\/kit\//.test(f)) return { all: `${f} is the app's or a check's, not a kit's`, parts: hit, groups };
    if (!any && existsSync(join(ROOT, f))) return { all: `${f} is reached by no part's imports`, parts: hit, groups };
  }
  return { all: '', parts: hit, groups };
}
// Files that never run while a game plays: the types, and the phone test tour, its engine test scenes and the frame lab
// (opened from the QA panel; the "app" and "app-scenes" jobs check them).
const NEVER_IN_PLAY = /^src\/(.*\.d\.ts|detail-tour\.js|detail-scenes\.js|tour\.js|framelab\.js)$/;

/** Does a game (its source) use any of these parts, or any part of these groups? (A 3D game also makes models and props ready.) */
export function gameUses(src, r) {
  const { group } = partMap(), mine = partsOfGame(src);
  const groupsOf = new Set([...mine].map(p => group[p]).filter(Boolean));
  if (groupsOf.has('3d')) { mine.add('models'); mine.add('props'); }
  return [...mine].some(p => r.parts.has(p)) || [...groupsOf].some(g => r.groups.has(g));
}

export const gameFiles = () => readdirSync(join(SRC, 'games')).filter(f => f.endsWith('.js')).sort();

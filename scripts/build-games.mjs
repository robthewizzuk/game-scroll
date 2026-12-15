// Builds every game in src/games/ as its own small, stand-alone file that the app can download
// and run, so games can be added or fixed without shipping a new app.
//
// Each game is bundled with rolldown into CommonJS. Imports of the app's shared code (src/util.js,
// src/sfx.js, src/kit/*.js ...) are left out and become require('gs:<path>'), which the app
// answers with its own copy (src/remote.js). Sound, haptics and the wallet are shared state, so a
// downloaded game must use the app's instances, not its own.
//
// Output (CLI):  node scripts/build-games.mjs [outDir=dist-games]
//   <outDir>/manifest.json            catalogue: id, file, hash, the shared exports each game needs, and its metadata;
//                                     plus "app": what store/app-update.json says about the app itself (the oldest
//                                     Android version that may carry on: src/update.js updates older copies from Play)
//                                     and the phone and driver steering list (src/steer-list.js)
//   <outDir>/games/<id>.<hash>.js     one file per game; the name changes whenever the code does
//
// vite.config.js calls buildGames() too, so the app knows the hash of the copy it ships with and
// only downloads a game when the published one differs.
import { rolldown } from 'rolldown';
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { GAME_MODULES, API_FEATURES, hasAll } from '../src/game-modules.js';
import { validGameId } from '../src/catalogue.js';
import { PAL } from '../src/palettes.js';
import { inspectGame } from './lib/game-source.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SRC = join(ROOT, 'src'), GAMES = join(SRC, 'games');
const posix = p => p.split(sep).join('/');

// Shared app module? Anything under src/ that is not a game file.
function kitKey(abs) {
  if (!abs.startsWith(SRC + sep) || abs.startsWith(GAMES + sep)) return null;
  return posix(relative(SRC, abs));
}

// For changes in behaviour with no new method name. Only list a game once the reader
// implementing that behaviour has shipped and advertises the corresponding API_FEATURES name.
// Old readers already enforce @api. A new metadata field would be ignored by those readers.
const EXTRA_REQUIREMENTS = new Map();  // game id -> [capability names]
export function withRequirements(needs, extra = []) {
  if (!extra.length) return needs;
  for (const name of extra) if (!API_FEATURES.includes(name)) throw new Error('unregistered game capability: ' + name);
  const wanted = new Set([...(needs['@api'] || []), ...extra]);
  return { ...needs, '@api': API_FEATURES.filter(f => wanted.has(f)) };
}

async function buildOne(file) {
  const filename = 'src/games/' + file;
  const source = readFileSync(join(GAMES, file), 'utf8');
  const { needs, uses, location, examples } = inspectGame(source, filename);
  const gs = await loadGs();
  for (const path of needs['gamescroll.js'] || []) if (!hasAll(gs, [path])) {
    const name = 'gs.' + path;
    const hit = examples.find(e => e.part === name || e.part.startsWith(name + '.'));
    throw new Error(filename + (hit ? ':' + hit.line : '') + ' uses ' + name + ', which gamescroll.js does not have');
  }
  const bundle = await rolldown({
    input: join(GAMES, file),
    logLevel: 'silent',
    plugins: [{
      name: 'gs-kit',
      resolveId(src, importer) {
        if (!importer || !src.startsWith('.')) return null;
        const key = kitKey(resolve(dirname(importer), src));
        if (key && !GAME_MODULES.includes(key)) throw new Error(`src/games/${file} imports src/${key}, which games may not use (allowed: ${GAME_MODULES.join(', ')})`);
        return key ? { id: 'gs:' + key, external: true } : null;
      },
    }],
  });
  try {
    const { output } = await bundle.generate({ format: 'cjs', exports: 'named', minify: true });
    const chunk = output.find(o => o.type === 'chunk');
    return { code: chunk.code, needs, uses, location, sourceHash: createHash('sha256').update(source).digest('hex') };
  } finally { await bundle.close(); }
}

// Everything in a game definition except functions (make, etc.) is plain data the feed needs
// before the game's code is downloaded: title, hint, era, sizes, shop, trophies...
function metaOf(def) {
  return JSON.parse(JSON.stringify(def, (k, v) => typeof v === 'function' ? undefined : v));
}

let shimmed = false;
function shim() {
  if (shimmed) return;   // game modules only touch the browser inside make(), but kit modules may peek at window on import
  shimmed = true;
  globalThis.window ??= globalThis; globalThis.addEventListener ??= () => {};
  globalThis.localStorage ??= { getItem: () => null, setItem() {}, removeItem() {} };
  globalThis.matchMedia ??= () => ({ matches: false, addEventListener() {} });
}
// gs itself, to check games only use parts of it that exist. A failure here is loud: every game needs it.
let gsP = null;
export const loadGs = () => gsP ||= (shim(), import(pathToFileURL(join(SRC, 'gamescroll.js')).href).then(async m => { await m.loadParts(); return m.default; }));
async function readMeta(file) {
  shim();
  try { return metaOf((await import(pathToFileURL(join(GAMES, file)).href)).default || {}); }
  catch (cause) { throw new Error('src/games/' + file + ': could not read game metadata', { cause }); }
}

/** Build all games. withMeta reads each game's definition (slower, needs a node-friendly import). */
export async function buildGames({ withMeta = false } = {}) {
  const files = readdirSync(GAMES).filter(f => f.endsWith('.js')).sort();
  const games = [];
  for (const file of files) {
    const id = file.replace(/\.js$/, '');
    if (!validGameId(id)) throw new Error('src/games/' + file + ': invalid or reserved game id');
    const { code, needs: inferred, uses, location, sourceHash } = await buildOne(file);
    const needs = withRequirements(inferred, EXTRA_REQUIREMENTS.get(id));
    const sha256 = createHash('sha256').update(code).digest('hex'), hash = sha256.slice(0, 12);
    // hash (short) names the file; sha256 (full) is what the app checks, via the signed catalogue.
    const g = { id, hash, sha256, sourceHash, file: `games/${id}.${hash}.js`, bytes: Buffer.byteLength(code), needs, code };
    if (withMeta) {
      const meta = await readMeta(file);
      if (!meta || !meta.id) continue;        // helper files that are not games
      if (meta.id !== id) throw new Error(`src/games/${file} has id '${meta.id}'; the file name must match the id`);
      if (meta.location !== location) throw new Error('src/games/' + file + ': location must match the game definition');
      if (meta.retro && meta.pal && (typeof meta.pal !== 'string' || !Object.hasOwn(PAL, meta.pal)))
        throw new Error('src/games/' + file + ': unknown palette ' + meta.pal);
      if (uses.length) meta.uses = uses;   // sensors, worked out from the code (not declared by the game)
      else delete meta.uses;
      g.meta = meta;
    }
    games.push(g);
  }
  return games;
}

/** store/app-update.json: { android: { min } }. min is a version code (Play Console lists them, and each
 *  Google Play workflow run's summary says its own); copies older than it get Play's full-screen update.
 *  Checked here so a typo can't publish a catalogue that stops every phone. */
export function appUpdate() {
  let j;
  try { j = JSON.parse(readFileSync(join(ROOT, 'store', 'app-update.json'), 'utf8')); } catch (e) { if (e.code === 'ENOENT') return {}; throw new Error('store/app-update.json: ' + e.message); }
  const min = j?.android?.min ?? 0;
  if (!Number.isInteger(min) || min < 0 || min > 2100000000) throw new Error(`store/app-update.json: android.min must be a whole version code (0 = none), not ${JSON.stringify(min)}`);
  return min ? { android: { min } } : {};
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const out = resolve(process.argv[2] || join(ROOT, 'dist-games'));
  rmSync(out, { recursive: true, force: true }); mkdirSync(join(out, 'games'), { recursive: true });
  const games = await buildGames({ withMeta: true });
  for (const g of games) writeFileSync(join(out, g.file), g.code);
  // the phone and driver steering list goes out with the catalogue (src/steer.js): a rule reaches phones without a new app
  const steer = (await import(pathToFileURL(join(SRC, 'steer-list.js')).href)).default;
  const manifest = { v: 1, built: Date.now(), app: appUpdate(), games: games.map(({ code, ...g }) => g), steer };
  writeFileSync(join(out, 'manifest.json'), JSON.stringify(manifest));
  const kb = games.reduce((a, g) => a + g.bytes, 0) / 1024;
  console.log(`${games.length} games, ${kb.toFixed(0)} KB total, largest ${Math.max(...games.map(g => g.bytes)) / 1024 | 0} KB -> ${posix(relative(ROOT, out))}`);
}

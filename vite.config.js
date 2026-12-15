import { defineConfig, loadEnv } from 'vite';
import { readdirSync, readFileSync, writeFileSync, unlinkSync, existsSync, createReadStream, cpSync, realpathSync } from 'node:fs';
import { resolve } from 'node:path';
import { execSync, execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { releaseCatalogue } from './scripts/lib/release-catalogue.mjs';
import { inspectGame } from './scripts/lib/game-source.mjs';
import { gameInstance } from './scripts/lib/game-instance.mjs';
import { roomMiddleware } from './scripts/lib/room-server.mjs';

const sourceHash = source => createHash('sha256').update(source).digest('hex');

// virtual:bundled-games = the game modules built into the app.
// The real app streams every game from the game host (VITE_GAMES_URL in .env), so this is empty.
// Local dev and the test scripts run with --mode bundled (.env.bundled leaves VITE_GAMES_URL empty),
// and then every file in src/games/ is built in, so new games can be tried before they're published.
// A sliced game's fresh() recreates its top-level state for each pass.
// Unusual modules retain the original URL-based loader as a fallback.
export function bundledGames(streamed) {
  const ID = 'virtual:bundled-games', RID = '\0' + ID, ONE = ID + '/', RONE = '\0' + ONE, dir = resolve('src/games');
  let serve = false, maker = false;
  return {
    name: 'bundled-games',
    configResolved(c) { serve = c.command === 'serve'; maker = c.mode === 'bundled'; },
    transform(source, id) {
      const path = id.split('?')[0];
      if (streamed || !path.startsWith(dir.replaceAll('\\', '/') + '/') || !path.endsWith('.js')) return;
      const code = gameInstance(source, path, { maker });
      if (code) return { code, map: null };
    },
    resolveId: id => id === ID ? RID : id.startsWith(ONE) ? '\0' + id : null,
    load(id) {
      if (id.startsWith(RONE)) {
        const f = id.slice(RONE.length);
        return `import d, * as m from ${JSON.stringify(resolve(dir, f))};\nexport default d;\nexport const copy = Reflect.get(m, '__gsCopy');\nexport const url = ${serve ? `new URL(${JSON.stringify('/src/games/' + f)}, location.href).href` : 'import.meta.url'};`;
      }
      if (id !== RID) return null;
      if (streamed) return 'export default [];\nexport const fresh = {};';
      const files = readdirSync(dir).filter(f => f.endsWith('.js')).sort();
      // gs's 3D and AI parts load on demand, so load them all before the games run (dev and tests only)
      // and add the sensors each one uses (worked out from its code, as the streamed build does)
      const sources = files.map(f => readFileSync(resolve(dir, f), 'utf8'));
      const uses = files.map((f, i) => inspectGame(sources[i], f).uses);
      return `import { loadParts } from ${JSON.stringify(resolve('src/gamescroll.js'))};\nawait loadParts();\n` +
        `import { versionGame } from ${JSON.stringify(resolve('src/game-version.js'))};\n` +
        `const mods = await Promise.all([${files.map(f => `import(${JSON.stringify(ONE + f)})`).join(',')}]);\n` +
        `const uses = ${JSON.stringify(uses)};\n` +
        `const hashes = ${JSON.stringify(sources.map(sourceHash))};\n` +
        'export default mods.map((m, i) => { const d = versionGame(m.default, hashes[i], null, m.copy); if (d && uses[i].length && !d.uses) { try { d.uses = uses[i]; } catch (_) {} } return d; });\n' +
        'export const fresh = {};\n' +
        'for (const m of mods) if (m.default && m.default.id) fresh[m.default.id] = m.copy || (n => import(/* @vite-ignore */ m.url + (m.url.includes("?") ? "&" : "?") + "copy=" + n).then(x => x.default));';
    },
  };
}

// EZ-Tree (gs.models.tree) from its source, with its bark and leaf picture files swapped for ours drawn
// in code (src/kit/models/tree-textures.js): the app ships no image files, and its built copy carries
// 4 MB of them. 'ez-tree/lib' is its src/lib (the package only exports the built copy).
export function ezTreeInCode() {
  const lib = resolve('node_modules/@dgreenheck/ez-tree/src/lib');
  return {
    name: 'ez-tree-in-code', enforce: 'pre',
    resolveId(id, importer) {
      if (id === 'ez-tree/lib') return resolve(lib, 'index.js');
      if (importer && importer.replace(/\\/g, '/').includes('@dgreenheck/ez-tree/src/lib') && /(^|\/)textures(\.js)?$/.test(id)) return resolve('src/kit/models/tree-textures.js');
      return null;
    },
  };
}

// The physics engine (Rapier) as real .wasm files. Its "-compat" packages carry the engine as text inside
// the JavaScript (base64: a third bigger than the engine itself, all of it read and turned back into
// bytes on the main thread before anything can start). The same packages also ship the engine as a
// .wasm file, byte for byte the same; here the built app is pointed at that file instead, so each of
// the four copies (2D and 3D, with and without SIMD) is a third smaller and the phone compiles it as it
// streams in, off the main thread. Build only: the dev server and the Node tests keep the packaged form.
export function rapierWasmFiles() {
  const PACK = /@dimforge[\\/]rapier(2d|3d)(?:-simd)?-compat[\\/]dist[\\/]rapier\.mjs$/, OPEN = '.toByteArray("AGFzbQ', CLOSE = '").buffer';
  return {
    name: 'rapier-wasm-files', apply: 'build', enforce: 'pre',
    transform(code, id) {
      const m = PACK.exec(id.split('?')[0]); if (!m) return null;
      const at = code.indexOf(OPEN), end = at < 0 ? -1 : code.indexOf(CLOSE, at);
      let from = at; while (from > 0 && /[\w$]/.test(code[from - 1])) from--;   // (the decoder's name, whatever the minifier called it)
      const file = resolve(id.split('?')[0], '..', `rapier_wasm${m[1]}_bg.wasm`);
      // only when the file really is the text's bytes (a package that changes shape keeps working as it was)
      const same = end > 0 && existsSync(file) && Buffer.from(code.slice(at + OPEN.length - 6, end), 'base64').equals(readFileSync(file));
      if (!same) { this.warn(`rapier-wasm-files: ${id} left as it is (no matching .wasm file)`); return null; }
      return { code: code.slice(0, from) + `new URL("./rapier_wasm${m[1]}_bg.wasm", import.meta.url)` + code.slice(end + CLOSE.length), map: null };
    },
  };
}

// Hot reload for game makers (npm run dev): saving a file in src/games/ swaps that game in place, on
// the same card, instead of reloading the whole app (src/main.js hotSwap). Kit and app files still
// reload the page as usual.
function hotGames() {
  const GAME = /[\\/]src[\\/]games[\\/]([a-z0-9-]+)\.js$/;
  return {
    name: 'hot-games',
    apply: 'serve',
    handleHotUpdate({ file, server }) {
      const m = GAME.exec(file);
      if (!m) return;
      if (!existsSync(file)) return;
      const source = readFileSync(file, 'utf8');
      const { uses } = inspectGame(source, file);
      server.ws.send({ type: 'custom', event: 'gs:game', data: { id: m[1], hash: sourceHash(source), uses, url: `/src/games/${m[1]}.js` } });
      return [];
    },
    // The tweak panel's "Save to file" (src/kit/tweak.js): writes slider values into the knobs of a game's
    // gs.tweak block (scripts/lib/knobs.mjs changes only those values). Dev server only.
    configureServer(server) {
      server.middlewares.use('/__gs/room', roomMiddleware(server.config.root));
      server.middlewares.use('/__gs/knobs', (req, res) => {
        const reply = (code, body) => { res.statusCode = code; res.setHeader('content-type', 'application/json'); res.end(JSON.stringify(body)); };
        if (req.method !== 'POST') return reply(405, { error: 'POST { id, changes }' });
        let body = '';
        req.on('data', d => { body += d; if (body.length > 64e3) req.destroy(); });
        req.on('end', async () => {
          try {
            const { id, changes } = JSON.parse(body);
            if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(id) || !changes || typeof changes !== 'object') return reply(400, { error: 'bad request' });
            const file = resolve('src/games', id + '.js');
            if (!existsSync(file)) return reply(404, { error: 'no such game' });
            const { writeKnobs } = await import('./scripts/lib/knobs.mjs');
            const r = writeKnobs(readFileSync(file, 'utf8'), changes);
            if (r.changed.length) writeFileSync(file, r.src);
            reply(200, { changed: r.changed, missing: r.missing });
          } catch (e) { reply(400, { error: String(e.message || e) }); }
        });
      });
    },
  };
}

// What the phone keeps of people and creatures (their sculpted pieces, src/kit/models/human.js and creature.js) is
// thrown away when the code that sculpts them changes. That code used to say so by a hash of its own functions' text
// as it runs, and in a built app that text is the minifier's: adding three lines to any other file of the same
// chunk renamed things inside those functions, the hash changed, and every app update had every person sculpted
// again (half a minute behind "Loading…" on a big game) though nothing about them had changed. So a build is given
// the hash of the source files themselves: the sculptor's file and everything it imports, whatever the minifier
// makes of them. The dev server and the Node tests keep the hash made as the code runs (a file edited under a
// running dev server must count at once).
export function sculptVersions(read = f => readFileSync(f, 'utf8')) {
  const RE = [/(?:import|export)\s[^'";]*?from\s*['"]([^'"]+)['"]/g, /import\s*['"]([^'"]+)['"]/g, /import\(\s*['"]([^'"]+)['"]\s*\)/g];
  const of = entry => {
    const seen = new Map(), packs = new Set(), todo = [resolve(entry)];
    while (todo.length) {
      const f = todo.pop(); if (seen.has(f) || !existsSync(f)) continue;
      const src = read(f); seen.set(f, src);
      for (const re of RE) for (const m of src.matchAll(re)) m[1][0] === '.' ? todo.push(resolve(f, '..', m[1])) : packs.add(m[1].split('/').slice(0, m[1][0] === '@' ? 2 : 1).join('/'));
    }
    const h = createHash('sha256');
    for (const f of [...seen.keys()].sort()) { h.update(f.slice(resolve('src').length)); h.update('\0'); h.update(seen.get(f)); h.update('\0'); }
    // (and the version of each package they use: three's mesh simplifier decides which points of a piece stay)
    for (const n of [...packs].sort()) { const pj = resolve('node_modules', n, 'package.json'); h.update(n + '@' + (existsSync(pj) ? JSON.parse(readFileSync(pj, 'utf8')).version : '?') + '\0'); }
    return h.digest('hex').slice(0, 16);
  };
  return { __GS_SCULPT_HUMAN__: JSON.stringify(of('src/kit/models/human-shapes.js')), __GS_SCULPT_CREATURE__: JSON.stringify(of('src/kit/models/creature-shapes.js')), __GS_SCULPT_MESH__: JSON.stringify(of('src/kit/models/sculpt-arrays.js')), __GS_SOUND__: JSON.stringify(of('src/kit/sound-render.js') + of('src/kit/score-render.js')) };
}

// The shader texts a phone keeps from one start to the next (src/kit/texts.js) are only right for the code that
// wrote them: the kits build each shader's parts, and three.js writes the text. So a build is given a hash of all
// the shared code (everything under src but the games, which make no shader parts themselves) and of the
// packages installed: any change to either and every kept text is left behind. The dev server gives none, and
// the store stays off there (a file edited under it must never be drawn with a text from before the edit).
export function codeVersion(read = f => readFileSync(f, 'utf8')) {
  const files = [], walk = d => { for (const e of readdirSync(d, { withFileTypes: true })) { const f = resolve(d, e.name); if (e.isDirectory()) { if (f !== resolve('src/games')) walk(f); } else if (/\.(js|mjs|json)$/.test(e.name)) files.push(f); } };
  walk(resolve('src'));
  const h = createHash('sha256');
  for (const f of files.sort()) { h.update(f.slice(resolve('src').length)); h.update('\0'); h.update(read(f)); h.update('\0'); }
  for (const f of ['package-lock.json', 'node_modules/three/package.json']) if (existsSync(resolve(f))) h.update(f === 'package-lock.json' ? read(resolve(f)) : JSON.parse(read(resolve(f))).version);
  return { __GS_CODE__: JSON.stringify(h.digest('hex').slice(0, 16)) };
}

// Build label for crash and stutter reports (src/perf.js): CI run number (the Android
// versionName is 1.0.<run>) plus the commit, e.g. "1.0.57 a1b2c3d".
function buildLabel() {
  let sha = '';
  try { sha = execSync('git rev-parse --short HEAD', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim(); } catch (_) {}
  const run = process.env.GITHUB_RUN_NUMBER;
  return [run ? '1.0.' + run : 'local', sha].filter(Boolean).join(' ');
}

// Content Security Policy for the built app: the app, and every game running inside it, can only talk
// to the games host and our API. A game can't send anything to another server, load scripts from
// elsewhere or open frames. 'unsafe-eval' is needed because streamed games run via new Function
// (src/remote.js). Build only: the dev server needs its own websocket for live reload.
function csp(env) {
  const origin = u => { try { return new URL(u).origin; } catch (_) { return ''; } };
  const hosts = [env.VITE_GAMES_URL, env.VITE_HEARTS_URL].map(origin).filter(Boolean);
  // 'self' is the app itself: capacitor://localhost on iOS, https://localhost on Android.
  const self = "'self' capacitor://localhost";
  const policy = [
    `default-src ${self}`,
    `script-src ${self} 'unsafe-eval'`,
    `style-src ${self} 'unsafe-inline'`,
    `img-src ${self} data: blob:`,
    `font-src ${self} data:`,
    `media-src ${self} data: blob: mediastream:`,
    `connect-src ${[self, ...hosts].join(' ')}`,
    `worker-src ${self} blob:`,
    "frame-src 'none'", "object-src 'none'", "base-uri 'none'", "form-action 'none'",
  ].join('; ');
  return {
    name: 'csp',
    apply: 'build',
    transformIndexHtml: () => [{ tag: 'meta', attrs: { 'http-equiv': 'Content-Security-Policy', content: policy }, injectTo: 'head-prepend' }],
  };
}

// Face and hand tracking and sound files (gs.vision, gs.hear). The real app downloads them from the
// games host; dev and test builds without one serve ml-cache/ (filled by npm run ml) and ml-models/
// (the AI chip's models, kept in the repo) at ml/.
function mlFiles(streamed) {
  const dirs = [resolve('ml-cache'), resolve('ml-models')];
  return {
    name: 'ml-files',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const m = /\/ml\/([\w.-]+)\/([\w.-]+)$/.exec((req.url || '').split('?')[0]);
        const f = m && dirs.map(d => resolve(d, m[1], m[2])).find(existsSync);
        if (!f) return next();
        res.setHeader('Content-Type', f.endsWith('.wasm') ? 'application/wasm' : 'application/octet-stream');
        createReadStream(f).pipe(res);
      });
    },
    // Respect --outDir for native variants and isolated test builds. Copy
    // the model files even when the checkout shares its model directory.
    writeBundle({ dir }) {
      if (streamed || !dir) return;
      for (const d of dirs) if (existsSync(d)) cpSync(realpathSync(d), resolve(dir, 'ml'), { recursive: true });
    },
  };
}

/** Vite's assetsInlineLimit: worklets stay files (Reverie and other apps on the engine can use it too). */
export const keepWorklets = file => (/-worklet\.js$/.test(file) ? false : undefined);

// Only the versioned meshes used by this build are shipped. Changes to the
// sculptor invalidate them along with the existing on-device cache.
function openingCast(sculptVersion, revision) {
  const version = createHash('sha256').update(sculptVersion)
    .update(readFileSync('src/kit/models/cast-cache.js'))
    .update(readFileSync('src/kit/models/human-paint.js')).digest('hex').slice(0, 16);
  const dir = resolve('node_modules/.vite/gs-cast'), manifest = resolve(dir, 'pieces-' + process.pid + '.json');
  execFileSync(process.execPath, ['scripts/opening-cast.mjs', dir, version, manifest, revision], { stdio: ['ignore', 'ignore', 'pipe'] });
  const files = JSON.parse(readFileSync(manifest, 'utf8'));
  unlinkSync(manifest);
  return {
    name: 'opening-cast',
    config() { return { define: { __GS_CAST__: JSON.stringify(files) } }; },
    buildStart() {
      for (const file of Object.values(files)) this.emitFile({ type: 'asset', fileName: 'assets/' + file, source: readFileSync(resolve(dir, file)) });
    },
  };
}

// Relative base so the build works inside the Capacitor webview and on any static host.
export default defineConfig(({ mode, command }) => {
  const env = loadEnv(mode, process.cwd(), ['VITE_', 'GS_CATALOGUE_MODE']);
  const release = command === 'build' && process.env.GS_RELEASE === '1' && releaseCatalogue(env);
  const versions = command === 'build' ? sculptVersions() : null;
  const revision = codeVersion();
  // scripts/opening-cast.mjs packs the three Next Gen opening casts. None
  // can be played in the web edition. Board pieces still build on demand.
  const cast = versions && env.VITE_WEB !== '1' && openingCast(JSON.parse(versions.__GS_SCULPT_HUMAN__), JSON.parse(revision.__GS_CODE__));
  return {
    base: './',
    define: { __APP_BUILD__: JSON.stringify(buildLabel()), __GS_ENGINE_REV__: revision.__GS_CODE__, ...(command === 'build' ? { ...versions, ...revision } : {}) },
    plugins: [release, cast, ezTreeInCode(), rapierWasmFiles(), bundledGames(!!env.VITE_GAMES_URL), hotGames(), mlFiles(!!env.VITE_GAMES_URL), csp(env)],
    // an audio worklet (src/kit/*-worklet.js) is a script: kept as its own file, never inlined as a data: URL, which the
    // app's Content Security Policy refuses to run
    build: { assetsInlineLimit: keepWorklets },
  };
});

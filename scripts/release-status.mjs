// Inspect the packaged reader and Android Play Games configuration without
// contacting a store. Run with dist, a native app's public folder, an APK or an AAB.
import { appendFileSync, existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { loadEnv } from 'vite';
import { API_FEATURES, LOCATION_LEVELS, hasAll } from '../src/game-modules.js';
import { APP_ORIGINS, catalogueLabel, checkCatalogue, onPublication, openListing, readPublished, verifyGame } from './lib/release-catalogue.mjs';

const run = (command, args, cwd) => execFileSync(command, args, { cwd, maxBuffer: 64 * 1024 * 1024 });
const member = (file, path) => run('unzip', ['-p', file, path]);
function aapt2() {
  if (process.env.AAPT2) return process.env.AAPT2;
  const sdk = process.env.ANDROID_HOME || process.env.ANDROID_SDK_ROOT;
  if (!sdk) return 'aapt2';
  const tools = join(sdk, 'build-tools');
  const version = readdirSync(tools).filter(s => /^\d+\.\d+\.\d+$/.test(s) && existsSync(join(tools, s, 'aapt2')))
    .sort((a, b) => b.localeCompare(a, 'en', { numeric: true }))[0];
  return version ? join(tools, version, 'aapt2') : 'aapt2';
}

// AAPT2 reads both binary APKs and proto APKs. The bundle stores the same
// compiled protobuf files in base/, with its manifest in a subdirectory.
function inspectAndroid(file) {
  const dir = mkdtempSync(join(tmpdir(), 'gs-package-'));
  try {
    let target = file;
    if (file.endsWith('.aab')) {
      writeFileSync(join(dir, 'AndroidManifest.xml'), member(file, 'base/manifest/AndroidManifest.xml'));
      writeFileSync(join(dir, 'resources.pb'), member(file, 'base/resources.pb'));
      run('zip', ['-q', 'base.apk', 'AndroidManifest.xml', 'resources.pb'], dir);
      target = join(dir, 'base.apk');
    }
    const tool = aapt2();
    return projectStatus(run(tool, ['dump', 'resources', target]).toString(),
      run(tool, ['dump', 'xmltree', '--file', 'AndroidManifest.xml', target]).toString());
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

export function projectStatus(resources, manifest) {
  const key = 'string/game_services_project_id';
  const entry = resources.split(/^\s*resource\s+/m).find(r => r.split(/\s+/)[1] === key);
  if (!entry) return 'missing project ID resource';
  const values = [...entry.matchAll(/^\s*\(([^)]*)\)\s+"([^"]*)"/gm)];
  const id = values.find(v => !v[1] || v[1] === 'default')?.[2];
  // Same condition as GameServicesPlugin.configured. A single zero is the
  // deliberate placeholder until a project has been linked in Play Console.
  if (!/^\d{6,}$/.test(id) || /^0+$/.test(id)) return 'unset or invalid project ID';
  if (values.some(v => v[2] !== id)) return 'inconsistent project IDs';
  const tag = manifest.split(/^\s*E:\s+/m).find(node => node.startsWith('meta-data ') &&
    /:name(?:\(0x[\da-f]+\))?="com\.google\.android\.gms\.games\.APP_ID"/i.test(node));
  const ref = tag?.match(/:value(?:\(0x[\da-f]+\))?=@([^\s]+)/i)?.[1];
  if (ref !== key && ref !== entry.split(/\s+/)[0]) return 'missing or mismatched APP_ID metadata';
  return 'configured';
}

export function playStatus(project, rows) {
  const ids = rows.map(r => r.android).filter(Boolean);
  const count = kind => {
    const list = rows.filter(r => r.kind === kind);
    const mapped = list.filter(r => /^[\w-]+$/.test(r.android) && ids.filter(id => id === r.android).length === 1);
    return { total: list.length, mapped: mapped.length };
  };
  const a = count('achievement'), b = count('leaderboard');
  const ready = project === 'configured' && a.total === a.mapped && b.total === b.mapped;
  const setup = project === 'configured' ? 'Android Play Games project configured' : `Android Play Games setup incomplete (${project})`;
  const message = `${setup}. ${a.mapped}/${a.total} achievements and ${b.mapped}/${b.total} leaderboards mapped.`;
  return { ready, message };
}

export function checkReader(actual, expected) {
  if (actual?.mode !== expected.mode || actual?.host !== expected.host || actual?.fingerprint !== expected.fingerprint ||
      (actual?.web !== undefined && actual.web !== true))
    throw Error('Packaged catalogue mode, host or key differs from the release configuration');
  return 'Game catalogue reader — ' + catalogueLabel(expected);
}

export function readerOrigin(file, reader) {
  if (reader.web) return APP_ORIGINS.web;
  return /\.app[/\\]public$/i.test(file) ? APP_ORIGINS.ios : APP_ORIGINS.native;
}

// A previous signed generation is fine, provided this reader has the APIs
// for at least one normal feed game. Match remote.js after the lazy kits
// load. Exclude the native AR test scene and games requiring a room scan.
export function firstPlayable(games, gs, web) {
  const game = games.find(({ id, meta, needs }) => {
    if (id === 'ar-lab' || meta.ar === 'world' || (web && ['nextgen', 'ar'].includes(meta.era))) return false;
    if (meta.location !== undefined && !LOCATION_LEVELS.includes(meta.location)) return false;
    if (meta.retro && meta.pal && !Object.hasOwn(gs.palettes.PAL, meta.pal)) return false;
    return Object.entries(needs || {}).every(([mod, names]) => {
      if (mod === '@api') return names.every(name => API_FEATURES.includes(name));
      return mod === 'gamescroll.js' && hasAll(gs, names);
    });
  });
  if (!game) throw Error('The signed catalogue has no compatible feed game for this reader');
  return game;
}

const report = (text, warn = false) => {
  console.log((warn ? '::warning::' : '') + text);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, text + '\n\n');
};

if (import.meta.main) {
  if (!process.argv[2]) throw Error('Usage: node scripts/release-status.mjs <dist|app.apk|app.aab> [--require-play-games] [--publishing]');
  const file = resolve(process.argv[2]), android = /\.(apk|aab)$/.test(file);
  const strict = process.argv.includes('--require-play-games');
  if (strict && !android) throw Error('--require-play-games needs an APK or AAB');
  const env = loadEnv('production', resolve(import.meta.dirname, '..'), ['VITE_', 'GS_CATALOGUE_MODE']);
  const expected = checkCatalogue(env);
  const name = 'catalogue-mode.json';
  const raw = android ? member(file, (file.endsWith('.aab') ? 'base/' : '') + 'assets/public/' + name) : readFileSync(join(file, name));
  const actual = JSON.parse(raw);
  report(checkReader(actual, expected), expected.mode === 'legacy');
  if (android) {
    const { rows } = await import('./game-services.mjs');
    let state;
    try { state = inspectAndroid(file); }
    catch (e) { state = 'unverified (check Android SDK build-tools and AAPT2)'; console.error(e.message.split('\n')[0]); }
    const status = playStatus(state, rows);
    report(status.message + (status.ready ? ' Verify sign-in and saves on a test device.' : ' See docs/game-services.md.'), !status.ready);
    if (strict && !status.ready) process.exitCode = 1;
  }
  // The apps and R2 publish independently. A valid earlier signed listing is
  // fine during rollout, but a missing host key must never strand a new app.
  if (process.argv.includes('--publishing') && actual.mode === 'signed') {
    const origin = readerOrigin(file, actual);
    const gs = await (await import('./build-games.mjs')).loadGs();
    await onPublication(async () => {
      const raw = await readPublished(actual, 'catalogue.json', origin);
      const { games } = await openListing(actual, env.VITE_CATALOGUE_KEY, raw);
      await verifyGame(actual, firstPlayable(games, gs, actual.web), origin);
    }, process.argv.includes('--once') ? 1 : 12);
    report('Verified the signed catalogue and a compatible game file for ' + origin + '.');
  }
}

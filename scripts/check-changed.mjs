// What the PR check would run for what you changed, in one command: npm run check-changed
//
// The Game PR check (.github/workflows/game-pr-check.yml) decides from the changed files which of its jobs have
// anything to check. That table lives here, so the workflow and this command give the same answer: the workflow asks
// this file (--github), and you ask it before you push, instead of finding out from a red check ten minutes later.
//
//   npm run check-changed                 run the quick part here (the "check" job's steps, the kit test parts that reach
//                                         your changes, and the whole game check for each game you changed), then list
//                                         the slower jobs the PR check will also run, with their commands
//   npm run check-changed -- --plan       only say what would run, here and on GitHub
//   npm run check-changed -- --slow       run the slower jobs here too (many minutes: they are split over machines there)
//   npm run check-changed -- --only app   run one slower job here (its name from the list; several: --only app,talk)
//   --since <ref>                         compare with another commit or branch (default: origin/main)
//
// A pass prints one line a step; a failure prints the end of that step's output and the command to run it again.
// Changed files are the ones that differ from where your branch left origin/main, committed or not, plus new files.
//
// Adding a slower check to the workflow: give it a row in SLOW (which files it is for, what it runs). `--verify`
// (a step of the "check" job) fails when a command here is no longer in the workflow, or a job there has no row here.
import { spawn, execFileSync } from 'node:child_process';
import { appendFileSync, existsSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..'), WORKFLOW = join(ROOT, '.github', 'workflows', 'game-pr-check.yml');

// ---- the table ----------------------------------------------------------------------------------------------------
// The PR check runs at all only when one of these changed (the workflow's `paths`).
const RUNS_FOR = /^(src\/|scripts\/|plugins\/game-services\/|package(-lock)?\.json$|\.nvmrc$|\.github\/|workers\/|public\/|site\/|index\.html$|vite\.config\.js$|\.env)/;
// Every slower job also runs when the packages, the workflow or the shared browser setup change.
const EVERY = 'package(-lock)?\\.json|\\.github/(workflows/game-pr-check\\.yml|actions/)';
// Which files each slower part is for (regular expressions on the path, from its start).
const PARTS = {
  // Offline storage, cancellation, accessible controls and the maker's replay and edit loop.
  playtools: 'src/(main|saves|save-record|save-local|save-journal|brainstore|compression|daily|daily-ghost|game-version|play-input|play-isolation|debug|inspect[a-z-]*|replay-[a-z-]+|room-[a-z-]+|settings|hud-host|style)\\.(js|css)|' +
    'src/kit/(actions|control-owner|controls|gamepad|cleanup|jobs|regions|slices|sensors|device|ar|ar3d|native-ar|vision|pixel|rhythm|ui|cache-budget|cache-store|sound-store|impostor-store|models/sculpt-store|cloud-sync|progress|save-ui|services|hud[a-z-]*|tick|replay|tweak|things|recipes|ai|actor-[a-z-]+|tabletop)\\.js|' +
    'src/games/(echo-loop|tile-isles|carrom|tower-four|bunker-breakout|word-ladder|colour-word|mancala|block-fit|merge-drop|ant-trail|arrow-maze|bumper-bowl|bubble-garden|tilt-maze|beat-crypt|stack|swing-pump)\\.js|plugins/game-services/|' +
    'scripts/(cloud-saves|board-save|cache-pressure|card-lifetime|kit-browser/(held-job|failed-transfer)|action-maps|action-workflow|touch-fallback|daily-ghost|replay|hot-replay|hud|inspector|room-|studio/inspect|mcp)|' +
    'scripts/lib/(game-instance|game-source|knobs|check-browser|serve|room-|touch-goals)|vite\\.config\\.js',
  lighting: 'src/kit/(hd3d|hd3d-gpu[a-z-]*|scene-release|surface-light|fluid-light|light-links|light-formula|decals-gpu|fixed-bounce|bake-light|trace-guard|fluid|gpu|nowait|lamps(-gpu)?|ground-paint(-gpu)?|texts)\\.js|src/games/(lava-gate|door-committee)\\.js|' +
    'scripts/(detail-test\\.cjs|detail-test/(ssgi|spread|surfaces|lighting|fixed|packing|paint|sunref|lamps|decals|signs|bounce-room)|ssgi-pattern|lighting-games|light-texts|lib/serve)|src/gamescroll\\.js',
  draw3d: 'src/kit/(hd3d|hd3d-gpu[a-z-]*|scene-release|city(-(cars|doors|ways|instances))?|props(-[a-z-]+)?|gpu|nowait|texts|skin-[a-z-]+|(pose-)?origin|ground-relief(-gpu)?|detail|models/(human[a-z-]*|strand-[a-z-]+|cast-[a-z-]+))\\.js|' +
    'scripts/(detail-test\\.cjs|detail-test/(strands|traffic|merge|origin)|lib/serve)|src/(games/solis-bay|gamescroll)\\.js',
  // the Worker and the licence list: the guards' mutation check
  guards: 'workers/hearts/|src/licences\\.js|scripts/(licence-check|mutants)\\.mjs',
  // the 3D kit's WebGPU path, SGSR 2, frame pacing, shaders made ahead and their checks
  gpu3d: 'src/kit/(hd3d|hd3d-gpu|hd3d-gpu-motion|hd3d-gpu-trace|hd3d-gpu-cascades|hd3d-gpu-screen|scene-release|cleanup|trace-guard|sgsr2|speed|particles-gpu|power|gpu|toon3d|toon3d-gpu|bloom|props)\\.js|src/detail-(tour|scenes)\\.js|src/kit/models/(materials|recipes|recipe-paint|ops|trees|plants|cast-retention)\\.js|src/kit/(pipes|texts)\\.js|scripts/(upscale-compare|close-up|look-compare|gpu-loss|console-release|scene-memory|shader-replay|texts-check)',
  // gs.models.generate and what it builds with: the generated things drawn on both renderers (scripts/gen3d-model/look-check.cjs)
  gen3d: 'src/kit/models/(generate|gen-features|gen-model|gen-things|gen-change|gen-detail|gen-words|assemble|sculpt|sculpt-arrays|sculpt-store|solid|icon|graph|materials|recipes|recipe-paint|ops|props|props-yard|weapons|vehicles|buildings|castle|trees|creature|creature-shapes|fur)\\.js|src/kit/(hd3d|hd3d-gpu|job-worker|props)\\.js|scripts/gen3d-model/',
  // the upscalers on WebGPU
  'sgsr-webgpu': 'src/kit/(hd3d|hd3d-gpu|hd3d-gpu-motion|sgsr2|speed|particles-gpu|power|gpu|toon3d)\\.js|src/kit/models/(materials|recipes|recipe-paint|ops)\\.js|scripts/upscale-compare',
  // the upscaler on WebGL (the WebGPU-only files, hd3d-gpu.js, hd3d-gpu-motion.js, particles-gpu.js and power.js, never reach it)
  'sgsr-webgl': 'src/kit/(hd3d|sgsr2|speed|gpu|toon3d)\\.js|src/kit/models/(materials|recipes|recipe-paint|ops)\\.js|scripts/upscale-compare',
  // the app shell, the sound and the 2D looks
  app: 'src/(main|first-play|saves|save-record|save-local|save-journal|soundtrack|sfx|gamescroll|game-modules|util|tour|detail-tour|detail-scenes|qa|perf|playstats|exits|report-batch|hearts|polyfill|update)\\.js|src/kit/(sound|voice-fx|acoustics|instruments|compose|foley|awake|rhythm|lazy|cleanup|tick|progress|fontlib|font-files|pixel|gfx|materials2d|sketch|icons|icon-data)\\.js|scripts/(app-test\\.cjs|save-browser\\.cjs|sound-test|lib/(game-instance|check-browser))|index\\.html|vite\\.config\\.js',
  // the app shell, the tour and the engine test scenes
  'app-scenes': 'src/(main|first-play|saves|save-record|save-local|save-journal|gamescroll|game-modules|util|tour|detail-tour|detail-scenes|qa|perf|playstats|exits|report-batch|hearts|polyfill)\\.js|src/kit/(awake|lazy|cleanup|tick|progress|crowd)\\.js|scripts/(app-test\\.cjs|lib/game-instance\\.mjs)|index\\.html|vite\\.config\\.js',
  // the feed, the link code and the games catalogue; and the web version (src/web.js, the board kit's AR chip, Settings,
  // the QA panel from the logo and My games)
  'share-link': 'src/(main|share|remote|catalogue|game-version|palettes|game-modules|gamescroll|gs-[a-z0-9-]+|first-play|web|settings|style|qa|mygames)\\.(js|css)|' +
    'src/kit/(tabletop|gpu|lazy|scene-release|models/cast-[a-z-]+)\\.js|' +
    'src/games/(ant-trail|arrow-maze|bee-keeper|bumper-bowl|clock-set|hex-merge|stack|till-rush|water-rocket|frost-line|tower-four|carrom|neon-drift)\\.js|' +
    'scripts/(share-link|build-games|opening-cast|lib/game-source|three-groups|lib/cloud-scenes|web-test|lib/release-catalogue|release-status|catalogue-test|sign-catalogue|verify-catalogue)\\.mjs|' +
    'scripts/lib/serve\\.cjs|index\\.html|vite\\.config\\.js|\\.env|\\.nvmrc|\\.github/workflows/games-r2\\.yml',
  // the way the store apps run a game, streamed from the games host (src/remote.js): the streamed test plays the sample
  // of games too (the "play" jobs; the changed games are always played streamed)
  stream: 'src/(remote|catalogue|game-version|palettes|first-play|game-modules|gamescroll|gs-[a-z0-9-]+|main|starts)\\.js|src/kit/lazy\\.js|scripts/(build-games|lib/game-source|stream-smoke)\\.|vite\\.config\\.js|\\.nvmrc',
  // the desktop app's built-in voice (Phonon 31M), its file, casting and the speech path in sound.js
  talk: 'src/kit/(talk|talk-worker|talk-pack|talk-files|pocket-tts|gemm|voices|voice-fx|voice-pitch|voice-human|say-words|sound|cutscene)\\.js|src/desktop\\.js|scripts/(talk-pack\\.|talk-test\\.)|vite\\.config\\.js',
};
// Shared code runs inside every game, so a change there also plays a sample of games (scripts/pick-games.mjs).
const SHARED = /^(src\/|public\/|index\.html|vite\.config\.js|package(-lock)?\.json|\.nvmrc|\.env|scripts\/(smoke|fold|sweep|stream-smoke|build-games|pick-games|ar-floor|lib\/game-(reach|source|instance))\.|\.github\/workflows\/game-pr-check\.yml)/, NOT_SHARED = /^src\/(games\/|licences\.js)/;
// The AR kit, its phone bridge or its test scene changed: also play the pretend-room scenes.
const AR = /^(src\/kit\/(ar3d|ar-floor|ar-room|native-ar)\.js|src\/games\/ar-lab\.js|scripts\/(ar-floor\.cjs|lib\/fake-native-ar\.js))$/;

// The "check" job's steps: always run, quick. (`here`: what this command runs instead, where that is narrower.)
const QUICK = [
  ['games build', 'npm run games'],
  ['app build', 'GS_RELEASE=1 npm run build'],
  ['catalogue reader', 'node scripts/release-status.mjs dist'],
  ['licences', 'npm run licences'],
  ['types cover gs', 'npm run types-check'],
  ['kit guides', 'node scripts/kit-guides.mjs --check'],
  ['steering list', 'node scripts/steer.mjs'],
  ['games use gs', 'npm run game-types -- --self-test && npm run game-types'],
  ['templates', 'node scripts/new-game.mjs "zz-template-$s" --style "$s" --creator CI', templates],
  ['unique self-test', 'npm run unique -- --self-test'],
  ['kit tests', 'npm run kit-test', 'node scripts/kit-test.mjs --changed'],
  ['tiny brains', 'npm run brains'],
  ['ranking', 'npm run recommend'],
  ['website', 'npm run site'],
];
// The slower jobs: the part of the table that turns each on, and what it runs (as the workflow spells it).
// `github`: roughly how long the job takes there, measured 2026-11; this machine is usually quicker.
const SLOW = [
  { job: 'playtools', part: 'playtools', github: 'about 5 min', run: [
    'npm run build:bundled', 'node scripts/cloud-saves.cjs', 'node scripts/board-save.cjs --built', 'node scripts/cache-pressure.mjs', 'node scripts/card-lifetime.cjs',
    'node scripts/action-maps.cjs', 'node scripts/action-workflow.mjs --current-only --pairs=1',
    'node scripts/hud.cjs', 'node scripts/daily-ghost.cjs --built', 'node scripts/room-test.mjs',
    'node scripts/replay.mjs', 'node scripts/hot-replay.cjs', 'node scripts/inspector.cjs', 'node scripts/touch-fallback.cjs',
  ] },
  { job: 'lighting', part: 'lighting', github: 'about 8 min', run: [
    'node scripts/ssgi-pattern.mjs',
    'node scripts/detail-test.cjs --page ssgi', 'node scripts/detail-test.cjs --page ssgi --webgpu',
    'node scripts/detail-test.cjs --page spread --webgpu', 'node scripts/detail-test.cjs --page spread --webgpu --q up',
    'node scripts/detail-test.cjs --page surfaces', 'node scripts/detail-test.cjs --page surfaces --webgpu',
    'node scripts/detail-test.cjs --page packing --webgpu', 'node scripts/detail-test.cjs --page fixed --webgpu',
    'node scripts/detail-test.cjs --page paint --webgpu',
    'node scripts/detail-test.cjs --page lamps --webgpu', 'node scripts/detail-test.cjs --page signs --webgpu',
    'node scripts/detail-test.cjs --page decals --webgpu', 'node scripts/light-texts.cjs',
    'node scripts/detail-test.cjs --page sunref --webgpu',
  ] },
  { job: 'draw3d', part: 'draw3d', github: 'about 12 min', run: [
    'node scripts/detail-test.cjs --page strands --webgpu',
    'node scripts/detail-test.cjs --page traffic', 'node scripts/detail-test.cjs --page traffic --webgpu',
    'node scripts/detail-test.cjs --page merge --webgpu --q rain',
  ] },
  { job: 'guards', part: 'guards', github: 'about 2 min', run: ['(cd workers/hearts && npm ci && npx wrangler d1 migrations apply game-scroll-hearts --local)', 'node scripts/mutants.mjs'] },
  { job: 'looks-3d', part: 'gpu3d', github: 'about 4 min', run: ['node scripts/close-up.cjs', 'PICK=dust node scripts/look-compare.cjs save "$RUNNER_TEMP/look" --webgpu', 'PICK=bloom node scripts/look-compare.cjs save "$RUNNER_TEMP/look" --webgpu && PICK=bloom node scripts/look-compare.cjs save "$RUNNER_TEMP/look-gl"', 'PICK=limits node scripts/look-compare.cjs save "$RUNNER_TEMP/look" --webgpu'] },
  { job: 'generated', part: 'gen3d', github: 'about 8 min', run: ['node scripts/gen3d-model/look-check.cjs --base "origin/${BASE:-main}" --out "$RUNNER_TEMP/gen3d"', 'node scripts/gen3d-model/play.cjs --kept'] },
  { job: 'gpu-recovery', part: 'gpu3d', github: 'about 6 min', run: ['npm run build:bundled', 'node scripts/gpu-loss.cjs gravity-grip bumper-bowl && node scripts/gpu-loss.cjs gravity-grip --when feed && node scripts/gpu-loss.cjs --when traced',
    'node scripts/console-release.cjs', 'node scripts/console-release.cjs --webgpu', 'node scripts/scene-memory.cjs --webgl --short'] },
  { job: 'gpu-cache', part: 'gpu3d', github: 'about 5 min', run: ['npm run build:bundled', 'node scripts/shader-replay.cjs paint-run bunker-breakout --runs 2', 'node scripts/texts-check.cjs bunker-breakout'] },
  { job: 'sgsr', part: 'sgsr-webgpu', github: '5 machines, 2 to 6 min each',
    run: ['still,camera-moves,box-moves', '=anti-aliasing,=anti-aliasing-still,textured-still', '=anti-aliasing-box,textured-camera', 'pane-moves,smoke-drifts,rain-falls', '=still,size-step,cut-,flash'].map(s => `node scripts/upscale-compare.cjs --webgpu --scenes '${s}'`),
    verify: ["node scripts/upscale-compare.cjs --webgpu --scenes '${{ matrix.scenes }}'", "scenes: 'still,camera-moves,box-moves'", "scenes: '=anti-aliasing,=anti-aliasing-still,textured-still'", "scenes: '=anti-aliasing-box,textured-camera'", "scenes: 'pane-moves,smoke-drifts,rain-falls'", "scenes: '=still,size-step,cut-,flash'"] },
  { job: 'sgsr-webgl', part: 'sgsr-webgl', github: 'about 10 min', run: ['node scripts/upscale-compare.cjs --warm 80 --modes plain,sgsr2,sgsr2-plain'] },
  { job: 'talk', part: 'talk', github: 'about 4 min', run: ['npm run talk-test -- --browser'] },
  { job: 'app', part: 'app', github: 'about 9 min', run: ['npm run build:bundled', 'node scripts/app-test.cjs -scenes -scenes-alone', 'node scripts/save-browser.cjs', 'node scripts/sound-test.cjs'] },
  { job: 'app-scenes', part: 'app-scenes', github: '2 machines, 10 to 16 min and about 8 min', run: ['npm run build:bundled', 'node scripts/app-test.cjs scenes', 'node scripts/app-test.cjs scenes-alone'],
    verify: ['npm run build:bundled', 'node scripts/app-test.cjs ${{ matrix.part }}', "part: ['scenes', 'scenes-alone']"] },
  { job: 'share-link', part: 'share-link', github: 'about 6 min', run: ['node scripts/share-link.mjs', 'node scripts/web-test.mjs', 'node scripts/catalogue-test.mjs', 'node scripts/three-groups.mjs'] },
];
// Jobs of the workflow that are not in SLOW, and why (for --verify).
const OTHER_JOBS = { check: 'QUICK', plan: 'this file', play: 'the games, below', ar: 'AR room simulation, below', 'code-flags': 'the game check' };

// ---- what changed -------------------------------------------------------------------------------------------------
const argv = process.argv.slice(2), flag = n => argv.includes(n), value = n => { const i = argv.indexOf(n); return i >= 0 ? argv[i + 1] : null; };
if (flag('--help') || flag('-h')) {
  console.log(`npm run check-changed                  Run quick checks and list slower jobs
npm run check-changed -- --plan        List checks without building or testing
npm run check-changed -- --slow        Include the slower jobs
npm run check-changed -- --only app    Run selected jobs (comma-separated)
Add --since <ref> to compare with a specific branch or commit.`);
  process.exit(0);
}
const git = (...a) => execFileSync('git', a, { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
function changedFiles(githubBase) {
  if (githubBase) return git('diff', '--name-only', `${githubBase}...HEAD`).split('\n').filter(Boolean);   // as the PR check sees it: what is committed
  let base = ''; for (const ref of value('--since') ? [value('--since')] : ['origin/main', 'main']) { try { base = git('merge-base', ref, 'HEAD'); break; } catch { /* next */ } }
  if (!base) { console.error('check-changed: no origin/main to compare with (git fetch origin main, or --since <ref>)'); process.exit(1); }
  return [...new Set([...git('diff', '--name-only', base).split('\n'), ...git('ls-files', '--others', '--exclude-standard').split('\n')].filter(Boolean))];
}
function plan(files) {
  const on = name => files.some(f => new RegExp(`^(${PARTS[name]}|${EVERY})`).test(f));
  const parts = Object.fromEntries(Object.keys(PARTS).map(n => [n, on(n)]));
  const games = files.filter(f => /^src\/games\/[a-z0-9-]+\.js$/.test(f) && existsSync(join(ROOT, f))).map(f => f.slice(10, -3));
  const shared = files.filter(f => SHARED.test(f) && !NOT_SHARED.test(f));
  return { runs: files.some(f => RUNS_FOR.test(f)), parts, games, shared, ar: files.some(f => AR.test(f)) };
}

// ---- for the workflow ---------------------------------------------------------------------------------------------
if (flag('--github')) {   // the plan job: one answer a part, written where the other jobs read it
  const p = plan(changedFiles(value('--github'))), out = process.env.GITHUB_OUTPUT;
  for (const [name, yes] of [...Object.entries(p.parts), ['ar', p.ar]]) { if (yes && out) appendFileSync(out, `${name}=true\n`); console.log(`${yes ? 'yes ' : 'no  '} ${name}`); }
  process.exit(0);
}
if (flag('--shared')) { console.log(plan(changedFiles(value('--shared'))).shared.join('\n')); process.exit(0); }   // the plan job: the shared files changed
if (flag('--verify')) {   // the check job: this table and the workflow still say the same
  const yml = readFileSync(WORKFLOW, 'utf8'), bad = [];
  for (const [name, cmd] of QUICK) if (!yml.includes(cmd)) bad.push(`the "check" job no longer runs: ${cmd}   (QUICK, "${name}")`);
  for (const s of SLOW) for (const cmd of s.verify || s.run) if (!yml.includes(cmd)) bad.push(`the "${s.job}" job no longer runs: ${cmd}`);
  // A new job step should also run when its own browser test is the only
  // file changed. Checking the command alone would miss a stale path filter.
  for (const s of SLOW) for (const [, script] of s.run.join(' ').matchAll(/\bnode (scripts\/[\w./-]+\.[cm]?js)\b/g))
    if (!plan([script]).parts[s.part]) bad.push(`editing ${script} alone skips the "${s.job}" job`);
  for (const s of SLOW) if (!new RegExp(`^  ${s.job}:[\\s\\S]{0,200}?needs\\.plan\\.outputs\\.${s.part} == 'true'`, 'm').test(yml)) bad.push(`the "${s.job}" job is not turned on by the plan's "${s.part}" answer`);
  for (const n of Object.keys(PARTS)) if (!yml.includes(`${n}: \${{ steps.parts.outputs.${n} }}`)) bad.push(`the plan job has no output for the part "${n}"`);
  const jobs = [...yml.slice(yml.indexOf('\njobs:')).matchAll(/^  ([a-z][a-z0-9-]*):\s*$/gm)].map(m => m[1]);
  for (const j of jobs) if (!OTHER_JOBS[j] && !SLOW.some(s => s.job === j)) bad.push(`the workflow's job "${j}" has no row in SLOW (scripts/check-changed.mjs), so npm run check-changed does not know of it`);
  if (bad.length) { console.log('scripts/check-changed.mjs and .github/workflows/game-pr-check.yml are out of step:\n  ' + bad.join('\n  ')); process.exit(1); }
  console.log(`check-changed: its table matches the workflow (${QUICK.length} quick steps, ${SLOW.length} slower jobs)`); process.exit(0);
}

// ---- here -----------------------------------------------------------------------------------------------------------
const files = changedFiles(), P = plan(files), PLAN = flag('--plan'), only = (value('--only') || '').split(',').filter(Boolean);
const unknown = only.filter(n => n !== 'play' && n !== 'ar' && !SLOW.some(s => s.job === n));
if (unknown.length) { console.error(`check-changed: no slower job called ${unknown.join(', ')} (${[...SLOW.map(s => s.job), 'play', 'ar'].join(', ')})`); process.exit(1); }
const secs = ms => (ms / 1000).toFixed(ms < 10000 ? 1 : 0) + ' s';
function sh(cmd) {
  return new Promise(res => {
    const t = Date.now(), child = spawn('bash', ['-c', cmd], { cwd: ROOT, env: { ...process.env, RUNNER_TEMP: process.env.RUNNER_TEMP || tmpdir() }, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = ''; child.stdout.on('data', d => out += d); child.stderr.on('data', d => out += d);
    child.on('close', code => res({ ok: code === 0, out: out.trimEnd(), ms: Date.now() - t }));
  });
}
async function templates() {   // the starter templates make games that pass the lint and the types, and build
  const styles = ['phone', 'pocket', 'color', 'advance', 'console', 'nextgen', 'ar', 'board'], ids = styles.map(s => 'zz-template-' + s);
  try {
    return await sh(styles.map(s => `node scripts/new-game.mjs zz-template-${s} --style ${s} --creator CI > /dev/null`).join(' && ') + ` && node scripts/game-lint.mjs ${ids.join(' ')} && node scripts/game-types.mjs ${ids.join(' ')} && node scripts/build-games.mjs "$RUNNER_TEMP/zz-templates" > /dev/null`);
  } finally { for (const id of ids) rmSync(join(ROOT, 'src', 'games', id + '.js'), { force: true }); }
}
let failed = 0; const t0 = Date.now();
async function step(name, cmd, note = '') {
  const r = typeof cmd === 'function' ? await cmd() : await sh(cmd);
  const last = r.out.split('\n').pop() || '';
  console.log(`${r.ok ? 'pass' : 'FAIL'}  ${name.padEnd(18)} ${secs(r.ms).padStart(6)}${note ? '  ' + note : r.ok && /^kit tests:/.test(last) ? '  ' + last.replace(/^kit tests: /, '') : ''}`);
  if (!r.ok) { failed++; const lines = r.out.split('\n'); console.log((lines.length > 40 ? ['…', ...lines.slice(-40)] : lines).map(l => '      ' + (l.length > 400 ? l.slice(0, 400) + '…' : l)).join('\n')); if (typeof cmd === 'string') console.log(`      again: ${cmd}`); }
  return r;
}
const sweepable = id => { const t = readFileSync(join(ROOT, 'src', 'games', id + '.js'), 'utf8'); return /era: *'console'/.test(t) || (/era: *'(nextgen|board)'/.test(t) && P.games.includes(id)); };

const count = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
console.log(`check-changed: ${count(files.length, 'file')} changed${P.games.length ? ` (${count(P.games.length, 'game')}: ${P.games.join(', ')})` : ''}${files.length && !P.runs ? ': none that the PR check runs for (it skips changes to docs alone)' : ''}`);
if (!files.length) process.exit(0);

// the slower jobs that have something to check
const slow = SLOW.filter(s => P.parts[s.part]).map(s => ({ ...s }));
let sample = [];
if (P.shared.length) {
  const picked = (await sh(`node scripts/pick-games.mjs 3 --changed ${P.shared.join(' ')}`)).out.split(/\s+/).filter(Boolean); sample = [...new Set([...picked, ...P.games])];
  const sweep = sample.filter(sweepable), streamed = P.parts.stream ? sample : P.games;
  if (sample.length) slow.unshift({ job: 'play', github: `${count(Math.min(3, Math.ceil(sample.length / 8)), 'machine')}, 3 to 6 min each`, why: `shared code changed, so ${count(picked.length, 'engine-heavy game')} that use it ${picked.length === 1 ? 'is' : 'are'} played`, run: ['npm run build:bundled', `node scripts/smoke.cjs ${sample.join(' ')}`, ...(streamed.length ? [`node scripts/stream-smoke.mjs ${streamed.join(' ')}`] : []), `node scripts/fold.cjs ${sample.join(' ')}`, ...(sweep.length ? [`node scripts/sweep.cjs ${sweep.join(' ')}`] : [])] });
}
if (P.ar) slow.push({ job: 'ar', github: 'about 4 min', run: ['npm run build:bundled', 'node scripts/ar-floor.cjs'] });

if (PLAN) {
  console.log(P.runs ? `\nhere (npm run check-changed):\n${QUICK.map(([n, cmd, mine]) => `  ${n.padEnd(18)} ${typeof mine === 'string' ? mine : cmd.replace(/"zz-template-\$s".*/, '(each style)')}`).join('\n')}${P.games.map(g => `\n  game ${g.padEnd(13)} node scripts/check.mjs ${g}`).join('')}` : '\nhere: the kit guides check only');
} else {
  const since = value('--since') ? ` --since ${value('--since')}` : '';
  if (P.runs) for (const [name, cmd, mine] of QUICK) await step(name, typeof mine === 'string' ? mine + (name === 'kit tests' ? since : '') : mine || cmd);
  else await step('kit guides', 'node scripts/kit-guides.mjs --check');
  for (const g of P.games) {   // the whole game check: lint, types, unique, build, smoke, streamed, fold, sweep, playtest, lazy tricks, speed
    const r = await step('game ' + g, `node scripts/check.mjs ${g}`); if (r.ok) { const w = r.out.split('\n').filter(l => /^WARN/.test(l)).map(l => l.split(/\s+/)[1]); if (w.length) console.log(`      warnings: ${w.join(', ')} (node scripts/check.mjs ${g})`); }
  }
  if (P.games.length) await step('brains in games', `node scripts/brain-check.mjs --games ${P.games.join(' ')}`);
}
const here = flag('--slow') ? slow : slow.filter(s => only.includes(s.job));
if (!PLAN) for (const s of here) for (const cmd of s.run) await step(s.job, cmd, cmd.length > 90 ? cmd.slice(0, 87) + '…' : cmd);
const later = slow.filter(s => !here.includes(s) || PLAN);
if (later.length) {
  console.log(`\nThe PR check will also run ${count(later.length, 'slower job')} for these changes (here: --slow for all, --only <name> for one):`);
  for (const s of later) console.log(`  ${s.job.padEnd(13)} on GitHub: ${s.github}${s.why ? '; ' + s.why : ''}${PLAN ? '\n' + s.run.map(c => '      ' + (c.length > 200 ? c.slice(0, 197) + '…' : c)).join('\n') : ''}`);
  if (!PLAN) console.log('  (--plan lists what each runs)');
} else if (P.runs && !PLAN) console.log('\nThe PR check runs no slower job for these changes.');
if (!PLAN) console.log(`\ncheck-changed: ${failed ? `${failed} FAILED` : 'all passed'} in ${secs(Date.now() - t0)}`);
process.exit(failed ? 1 : 0);

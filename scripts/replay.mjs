// node scripts/replay.mjs                                      run the checked pilot routes
// node scripts/replay.mjs echo-loop --out /tmp/room.json       record and verify at 30 and 120 Hz
// node scripts/replay.mjs --in /tmp/room.json --hz 60          check an exported maker run
// node scripts/replay.mjs --in /tmp/room.json --set Feel.speed=80      find the first change
// node scripts/replay.mjs tile-isles --plan /tmp/taps.json     turn an input plan into a checked run
import { createHash } from 'node:crypto';
import { readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { inspectGame } from './lib/game-source.mjs';
import { withMakerBrowser } from './lib/maker-browser.mjs';
import { MAX_FILE_BYTES, replayText } from '../src/replay-tape.js';

const root = fileURLToPath(new URL('../', import.meta.url));
const tap = (i, x, y) => [[i, 'down', x, y, 0], [i + 2, 'up', x, y, 0]];
const lay = (i, from, x) => [[i, 'down', from, 560, 0], [i + 1, 'move', x, 210, true, 0], [i + 2, 'up', x, 210, 0]];
const pilots = {
  'echo-loop': { ticks: 390, inputs: [...tap(0, 136, 56), ...tap(130, 151, 167), ...tap(162, 88, 120)] },
  'tile-isles': { ticks: 64, inputs: [...tap(1, 270, 436), ...tap(6, 183, 230), ...tap(34, 117, 230)] },
  'block-fit': { seed: 333, ticks: 45, inputs: [...lay(1, 60, 100), ...lay(8, 180, 260)] },
  'merge-drop': { seed: 2, ticks: 140, inputs: [...tap(1, 180, 210), ...tap(44, 180, 210)] },
};
function read(path) {
  const file = statSync(path);
  if (!file.isFile() || file.size > MAX_FILE_BYTES) throw Error('Expected a replay file up to 5 MiB');
  try { return JSON.parse(readFileSync(path, 'utf8')); }
  catch { throw Error('Expected a JSON replay or input plan'); }
}
function pin(opts, arg) {
  const match = /^([A-Za-z][ A-Za-z0-9_-]{0,47}\.[A-Za-z][A-Za-z0-9_-]{0,47})=(.{1,66})$/.exec(arg);
  if (!match) throw Error('Expected --set Folder.knob=value');
  const [, key, raw] = match;
  let value;
  try { value = JSON.parse(raw); } catch { value = raw; }
  if (!Number.isFinite(value) && !['boolean', 'string'].includes(typeof value)) throw Error('Expected a number, boolean, colour or declared choice');
  (opts.overrides ||= {})[key] = value;
}
function verifyPilot(id, tape) {
  const match = fn => tape.checks.some(([, { simulation, score }]) => fn(simulation, score));
  if (id === 'echo-loop') {
    if (!match(s => s.echoes === 1 && s.plates[0] && s.doors[0]) || !match((s, n) => s.solved && n === 20))
      throw Error('Echo Loop did not open the door with an echo and leave the room');
  } else if (id === 'tile-isles') {
    if (!match(s => s.held != null) || !match((s, n) => s.placed.length >= 4 && !s.busy && n >= 2))
      throw Error('Tile Isles did not hold a tile and finish two legal turns');
  } else if (id === 'block-fit') {
    if (!match((s, n) => s.flashes === 1 && n === 18) || !match((s, n) => s.flashes === 0 && n === 18))
      throw Error('Block Fit did not flash and clear a complete row');
  } else if (id === 'merge-drop') {
    if (!match((s, n) => s.pops === 1 && n > 0) || !match((s, n) => s.pops === 0 && n > 0))
      throw Error('Merge Drop did not create and release a merge ring');
  }
}
function args() {
  const opts = {};
  for (const arg = process.argv.slice(2); arg.length;) {
    const name = arg.shift();
    if (name === '--json') opts.json = true;
    else if (name === '--set' && arg.length) pin(opts, arg.shift());
    else if (['--in', '--out', '--plan', '--seed', '--hz'].includes(name) && arg.length) opts[name.slice(2)] = arg.shift();
    else if (!opts.id && /^[a-z0-9]+(-[a-z0-9]+)*$/.test(name)) opts.id = name;
    else throw Error('Usage: node scripts/replay.mjs [game-id] [--in tape.json | --plan taps.json] [--out tape.json] [--hz 30,120] [--seed 1] [--set Feel.speed=80] [--json]');
  }
  if (opts.in && (opts.plan || opts.seed)) throw Error('An existing tape already contains its plan and seed');
  if (opts.in) { opts.tape = read(opts.in); opts.id ??= opts.tape.game; }
  if (opts.plan) opts.input = read(opts.plan);
  if (!opts.id && (opts.out || opts.plan || opts.in || opts.overrides)) throw Error('Provide a game ID');
  opts.hz = String(opts.hz ?? '30,120').split(',').map(Number);
  if (!opts.hz.length || opts.hz.length > 5 || opts.hz.some(x => !Number.isInteger(x) || x < 1 || x > 240)) throw Error('Expected display rates from 1 to 240');
  return opts;
}

export function replaySource(source, file) {
  const game = inspectGame(source, file);
  if (game.uses.length || game.needsLocation || game.location) throw Error('This runner only accepts games without sensor and location requirements');
  return game;
}

export async function replayInBrowser(browser, url, id, opts) {
  if (typeof id !== 'string' || !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(id)) throw Error('Invalid game ID');
  const file = join(root, 'src/games', id + '.js');
  const source = readFileSync(file, 'utf8'), game = replaySource(source, file);
  const hash = createHash('sha256').update(source).digest('hex');
  const input = opts.input || pilots[id];
  if (!opts.tape && !input) throw Error('This game requires a recorded --in tape or a --plan file');
  if (input?.hash && input.hash !== hash) throw Error('Game source changed since capture. Use a new input plan.');
  const plan = opts.tape ? { tape: opts.tape } : {
    seed: Number(opts.seed ?? input.seed ?? 1), ticks: input.ticks, inputs: input.inputs, rate: input.rate,
    dts: input.dts, width: input.width, height: input.height, checks: input.checks, route: input.route,
    knobs: input.knobs, knobChanges: input.knobChanges,
  };
  const page = await browser.newPage({ viewport: { width: 360, height: 780 } });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  try {
    // Keep the runner separate from the live card, even on the watch server.
    const blank = new URL('/__gs-replay', url).href;
    await page.route(blank, route => route.fulfill({
      contentType: 'text/html', body: '<!doctype html><script type="module" src="/@vite/env"></script>',
    }));
    await page.goto(blank);
    const result = await page.evaluate(async ({ id, needs, hash, plan, rates, overrides }) => {
      const { loadParts } = await import('/src/gamescroll.js');
      await loadParts(needs);
      const { default: def, __gsCopy } = await import('/src/games/' + id + '.js');
      const { versionGame } = await import('/src/game-version.js');
      versionGame(def, hash, null, __gsCopy);
      const { runReplay } = await import('/src/replay-session.js');
      const summaries = [];
      let tape = plan.tape;
      for (const hz of tape ? rates : [60, ...rates]) {
        const result = await runReplay(def, { ...(tape ? { tape, overrides } : plan), hash, hz });
        if (!result.ok) return { ...result, hz, tape: undefined };
        if (result.tape.engine === 'test') throw Error('Missing engine revision in browser');
        summaries.push({ hz, draws: result.draws });
        tape = result.tape;
      }
      return { ok: true, tape, summaries };
    }, { id, hash, needs: game.needs['gamescroll.js'] || [], plan, rates: opts.hz, overrides: opts.overrides });
    if (errors.length) throw Error(errors.join('\n'));
    if (readFileSync(file, 'utf8') !== source) throw Error('Game file changed during replay. Run the check again.');
    if (!result.ok) return { id, ...result };
    if (!opts.tape && !opts.input && opts.seed == null) verifyPilot(id, result.tape);
    const text = replayText(result.tape);
    if (opts.out) writeFileSync(opts.out, text);
    const { engine, ticks, inputs, checks, knobs, knobChanges } = result.tape;
    return { id, ok: true, hash, engine, ticks, inputs: inputs.length, knobs, knobChanges: knobChanges.length,
      bytes: Buffer.byteLength(text), final: checks.at(-1)[1], displays: result.summaries };
  } finally { await page.close(); }
}

async function main() {
  const opts = args();
  await withMakerBrowser(root, async ({ browser, url }) => {
    for (const id of opts.id ? [opts.id] : Object.keys(pilots)) {
      const r = await replayInBrowser(browser, url, id, opts);
      if (opts.json) console.log(JSON.stringify(r));
      else if (r.ok) console.log(id, r.ticks, 'ticks,', r.bytes, 'bytes, score', r.final.score, 'matched at', r.displays.map(d => d.hz).join('/'), 'Hz');
      else console.error(id, 'first divergence at tick', r.tick, 'at', r.hz, 'Hz\nexpected', JSON.stringify(r.expected), '\nactual  ', JSON.stringify(r.actual));
      if (!r.ok) process.exitCode = 1;
    }
  });
}
if (process.argv[1] === fileURLToPath(import.meta.url))
  main().catch(e => { console.error(e.message); process.exitCode = 1; });

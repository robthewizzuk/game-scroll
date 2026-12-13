// Picks the games a PR check plays when shared code changes: from each style (Phone, Pocket, Color,
// Advance, Console, Next Gen, AR, Board) the N games that use the most parts of gs, so engine changes are
// played where they matter without playing every game. Prints the ids, one line.
// Usage: node scripts/pick-games.mjs [N=3] [--changed <file> ...]   with --changed, only from the games those files reach
//        (a kit only the city uses plays city games; a change every game reaches plays the whole sample: scripts/lib/game-reach.mjs)
//        node scripts/pick-games.mjs --deal <shards> <id> ...   deals the games out to that many PR check jobs,
//        one line of ids a job, so each job takes about as long (--why prints each job's rough seconds).
import { readFileSync, existsSync } from 'node:fs';
import { reached, gameUses, gameFiles, partMap } from './lib/game-reach.mjs';
const N = +process.argv[2] || 3, dir = new URL('../src/games/', import.meta.url), WHY = process.argv.includes('--why');
// How long a game takes in the play checks, in rough seconds: smoke, streamed and fold each play it once (a
// 3D style costs more than a flat one, a big file more than a small one, and the kits that build a lot as a round
// loads (cities, sculpted people and animals, big worlds) most), and a Console game is swept as well (about a
// minute each). Measured on 2026-11-15: Long Shadow ~40 s a step, Parcel Dash ~25 s, most games 1 to 5 s, sweep
// ~55 s a Console game.
const ERA = { nextgen: 8, ar: 4, board: 4, console: 4 }, SWEPT = { console: 55 };
// Games that take far longer than that, measured on GitHub's machines (2026-11-30, the last 30 play jobs): their
// seconds for smoke, streamed and fold together. A game over SAMPLE_MAX is played when it changes, not as part of the
// sample for shared code (Forge built its things for 3 to 8 minutes a step in software: 15 to 35 minutes a job alone).
const MEASURED = { forge: 1100 }, SAMPLE_MAX = 600;
const weight = (id, edited = false) => {
  if (MEASURED[id]) return MEASURED[id];
  const f = new URL(id + '.js', dir); if (!existsSync(f)) return 6;
  const src = readFileSync(f, 'utf8'), era = (src.match(/\bera:\s*'(\w+)'/) || [])[1];
  const step = (ERA[era] || 2) + src.length / 10000 + 10 * ['city', 'models', 'regions', 'outdoors'].filter(k => new RegExp(`\\bgs\\.${k}\\b`).test(src)).length;
  // Changed games also get budget, AI and lazy-play tests. Next Gen and
  // Board changes add a long sweep, which shared samples don't run.
  const sweep = edited && (era === 'nextgen' || era === 'board') ? 100 : SWEPT[era] || 0;
  return 3 * step + sweep + (edited ? 27 : 0);
};
if (process.argv[2] === '--deal') {
  // --edited takes a trailing list of ids already in the deal. Never
  // add to or remove from the test selection based on estimated duration.
  const args = process.argv.slice(4), at = args.indexOf('--edited');
  const edited = new Set(at < 0 ? [] : args.splice(at).slice(1));
  const ids = [...new Set(args.filter((a, i) => !a.startsWith('--') && args[i - 1] !== '--min'))];
  const min = args.includes('--min') ? Number(args[args.indexOf('--min') + 1]) || 1 : 1;
  const costs = ids.map(id => [id, weight(id, edited.has(id))]).sort((a, b) => b[1] - a[1]);
  const total = costs.reduce((t, [, cost]) => t + cost, 0);
  const requested = process.argv[3] === 'auto' ? Math.max(min, Math.ceil(total / 330)) : +process.argv[3] || 1;
  const n = Math.min(16, ids.length || 1, Math.max(1, Math.floor(requested)));
  const jobs = Array.from({ length: n }, () => ({ w: 0, ids: [] }));
  for (const [id, w] of costs) {
    const j = jobs.reduce((a, b) => b.w < a.w ? b : a);
    j.ids.push(id); j.w += w;
  }
  for (const j of jobs) console.log(j.ids.join(' '));
  if (WHY) for (const j of jobs) console.error(j.w.toFixed(0).padStart(5), 's', j.ids.join(' '));
  process.exit(0);
}
// --changed: which games the changed files reach (none of them reached, or every game: say why)
const at = process.argv.indexOf('--changed'), changed = at < 0 ? null : process.argv.slice(at + 1).filter(a => !a.startsWith('--'));
const reach = changed && reached(changed);
if (WHY && reach) console.error(reach.all ? `every game: ${reach.all}` : `only the games that use ${[...reach.parts, ...[...reach.groups].map(g => `the ${g} group`)].join(', ') || 'nothing changed in play'}`);
const by = {}, sources = {};
for (const f of gameFiles()) {
  const id = f.slice(0, -3), src = sources[id] = readFileSync(new URL(f, dir), 'utf8');
  if (weight(id) > SAMPLE_MAX) continue;
  const era = (src.match(/\bera:\s*'(\w+)'/) || [])[1] || (/\bretro:\s*true/.test(src) ? 'pocket' : 'phone');
  // Parts used: gs.<part> plus what is pulled out of them (const { Feel } = gs.effects).
  const parts = new Set([...src.matchAll(/\bgs\.(\w+)(?:\.(\w+))?/g)].flatMap(m => m[2] ? [m[1], m[1] + '.' + m[2]] : [m[1]]));
  for (const m of src.matchAll(/\{([^}]*)\}\s*=\s*gs\.(\w+)/g)) for (const k of m[1].split(',')) { const n = k.trim().split(/[:\s]/)[0]; if (n) parts.add(m[2] + '.' + n); }
  (by[era] ||= []).push({ id, n: parts.size, mine: !reach || reach.all || gameUses(src, reach) });
}
const top = only => Object.keys(by).sort().flatMap(e => by[e].filter(g => !only || g.mine).sort((a, b) => b.n - a.n).slice(0, N));
let picked = top(true);
// A kit no game uses yet still loads with the app (or with its group, for every game of that group): the quickest game
// that loads it shows the app still starts with it.
if (reach && !reach.all && !picked.length && (reach.parts.size || reach.groups.size)) {
  const { group } = partMap(), groups = new Set([...reach.groups, ...[...reach.parts].map(p => group[p])]);
  const loads = g => groups.has('core') || gameUses(sources[g.id], { parts: new Set(), groups });
  picked = top(false).filter(loads).sort((a, b) => weight(a.id) - weight(b.id)).slice(0, 1);
}
console.log(picked.map(g => g.id).join(' '));
if (WHY) for (const e of Object.keys(by).sort()) { const l = picked.filter(g => by[e].includes(g)); if (l.length) console.error(e.padEnd(8), l.map(g => `${g.id}(${g.n})`).join(' ')); }

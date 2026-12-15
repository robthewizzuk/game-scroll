// The studio: Game Scroll's own dev tools, in one place and run one way (docs/studio.md).
//   node scripts/studio.mjs                      what is here
//   node scripts/studio.mjs <tool> [args...]     one of them (each prints its own usage at the top of its file)
import { spawnSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = join(dirname(fileURLToPath(import.meta.url)), 'studio');
export const TOOLS = {
  inspect: 'open one game with the maker inspector, time controls and replay export (inspect <id> [--no-open])',
  leads: 'Solis Bay and Long Shadow clothing intersections in five poses, or --sheet for a visual comparison',
  fit: 'people posed in 13 scenes and measured: clothes through clothes, things off the hand, pocket hands, hem ledges (node, ~30 s)',
  people: 'the people torture sheet: a row a person, 13 views incl. seat, back hem, pockets, carried things, hair ends (--flaws: what fit found)',
  clip: 'people moving, as GIF + MP4: walk away, walk by, stop, turn, tote, pocket, sit, alive, eyes',
  scene: 'an engine test scene (src/detail-scenes.js) flown along its path as GIF + MP4 or stills, one mode or several side by side',
  game: 'a game played with seeded taps, filmed as GIF + MP4 with its numbers (score, rounds, frame times); WebGPU for 3D',
  trace: 'the ray tracer\'s level kept up to date in a drive through a streaming city: build time, MB sent to the chip, chunks missing from reflections (node)',
  compare: 'any of people, clip, fit, scene, game or trace on main (or --base <ref>) and here, side by side',
  review: 'the brief for a fresh-eyes reviewer of a sheet or a clip, with what Rob has caught before',
};
const [tool, ...args] = process.argv.slice(2);
if (!tool || !TOOLS[tool]) {
  console.log('node scripts/studio.mjs <tool> [args]   (docs/studio.md)\n');
  for (const [k, v] of Object.entries(TOOLS)) console.log('  ' + k.padEnd(9) + v);
  process.exit(tool ? 2 : 0);
}
process.exit(spawnSync(process.execPath, [join(HERE, tool + '.mjs'), ...args], { stdio: 'inherit' }).status ?? 1);

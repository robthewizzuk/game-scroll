// Measure the game's own cast, using the same geometry and thresholds as studio fit.
// node scripts/studio.mjs leads             test five poses per lead
// node scripts/studio.mjs leads --sheet     draw the same leads in the studio
import { join, resolve } from 'node:path';
import { stage, OUT } from './lib/stage.mjs';

globalThis.window ??= globalThis;
globalThis.addEventListener ??= () => {};
globalThis.matchMedia ??= () => ({ matches: false, addEventListener() {} });
const { loadParts } = await import('../../src/gamescroll.js');
await loadParts();
const bay = (await import('../../src/games/solis-bay.js')).default.openingCast();
const valley = (await import('../../src/games/long-shadow.js')).default.openingCast();
const people = { Mako: bay[0], Nadia: bay[1], Wren: valley.at(-1) };
const argv = process.argv.slice(2);
if (argv.includes('--sheet')) {
  const path = argv.indexOf('--out');
  const out = path < 0 ? join(OUT, 'leads') : resolve(argv[path + 1]);
  const shots = Object.keys(people).flatMap(who => ['body', 'profile', 'face', 'bust'].map(cam =>
    ({ who, cam, label: who + ' · ' + cam, light: cam === 'bust' ? 'sun' : 'overcast' })));
  const result = await stage({ cell: [310, 400], wrap: 4, title: 'Solis Bay   /   Long Shadow', people, shots },
    { out, gpu: argv.includes('--webgpu'), name: 'cast' });
  console.log(result.sheet);
  process.exit(0);
}
const { fit, flaws, LIMITS } = await import('./fit.mjs');
let failed = false;
for (const [name, o] of Object.entries(people)) {
  const scenes = ['stand', 'walk1', 'walk2', 'sit', 'crouch'];
  const runs = await fit({ street: [o.seed], looks: { [o.seed]: o }, scenes });
  const { lines } = flaws(runs);
  // Hem clearance is a separate tailoring measurement. Fail on intersections.
  console.log(name, lines.length ? lines.join('\n') : 'no findings');
  const poses = runs[0].scenes;
  if (poses.stand.islands?.some(e => e.cm > LIMITS.islandCM) ||
      Object.values(poses).some(pose => pose.pokes.some(e => e.mm > LIMITS.pokeMM && e.pts > LIMITS.pokePts))) failed = true;
}
process.exit(failed ? 1 : 0);

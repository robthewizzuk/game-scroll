// Build the same pieces as human-worker.js in a separate process. Keep the
// browser shims and the games' module state out of Vite's own process.
import { mkdirSync, existsSync, writeFileSync, renameSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { packPiece } from '../src/kit/models/cast-cache.js';

const [dir, version, manifest] = process.argv.slice(2);
mkdirSync(dir, { recursive: true });
globalThis.window ??= globalThis;
globalThis.addEventListener ??= () => {};
globalThis.matchMedia ??= () => ({ matches: false, addEventListener() {} });
const { loadParts } = await import('../src/gamescroll.js');
await loadParts();
const { openingPieces } = await import('../src/kit/models/human.js');
const { hashOf, sculpt, thinReady } = await import('../src/kit/models/human-shapes.js');
const { gnmReady } = await import('../src/kit/models/human-gnm.js');
const { paintShared, paintLook } = await import('../src/kit/models/human-paint.js');
const files = {};
// The driving games share their street cast. Only the recurring valley cast
// belongs here. Later mission-specific characters stay on demand.
for (const id of ['solis-bay', 'parcel-dash', 'long-shadow']) {
  const url = new URL('../src/games/' + id + '.js', import.meta.url);
  if (!existsSync(url)) continue;
  const game = (await import(url)).default;
  if (!game.openingCast) continue;
  for (const job of openingPieces(game.openingCast())) {
    if (job.local) continue;
    const hash = hashOf(job.key), file = 'cast-' + version + '-' + hash + '.bin';
    const target = join(dir, file);
    if (!existsSync(target)) {
      await thinReady;
      if (job.kind !== 'paint' && job.a?.face?.gnm) await gnmReady();
      const piece = job.kind === 'paint' ? paintLook(job.a) : job.kind === 'shared' ? paintShared() : sculpt(job);
      const blob = gzipSync(packPiece(job.key, piece), { level: 3 });
      const tmp = target + '.' + process.pid;
      writeFileSync(tmp, blob);
      renameSync(tmp, target);
    }
    files[hash] = file;
  }
}
writeFileSync(manifest, JSON.stringify(files));

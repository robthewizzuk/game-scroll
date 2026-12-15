// Build the same pieces as human-worker.js in a separate process. Keep the
// browser shims and the games' module state out of Vite's own process.
import { mkdirSync, existsSync, readdirSync, readFileSync, writeFileSync, renameSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { gzipSync, gunzipSync } from 'node:zlib';
import { packPiece, unpackPiece, splitHead } from '../src/kit/models/cast-cache.js';

const [dir, version, manifest, revision] = process.argv.slice(2);
mkdirSync(dir, { recursive: true });
globalThis.window ??= globalThis;
globalThis.addEventListener ??= () => {};
globalThis.matchMedia ??= () => ({ matches: false, addEventListener() {} });
const { loadParts } = await import('../src/gamescroll.js');
await loadParts();
const { openingPieces, primeOpeningPieces } = await import('../src/kit/models/human.js');
const { hashOf, sculpt, thinReady } = await import('../src/kit/models/human-shapes.js');
const { gnmReady } = await import('../src/kit/models/human-gnm.js');
const { paintShared, paintLook } = await import('../src/kit/models/human-paint.js');
const files = {};
function write(file, bytes) {
  const target = join(dir, file), tmp = target + '.' + process.pid;
  writeFileSync(tmp, gzipSync(bytes, { level: 3 }));
  renameSync(tmp, target);
}
// The driving games share their street cast. Only the recurring valley cast
// belongs here. Later mission-specific characters stay on demand.
const looks = [];
let street = false;
for (const id of ['solis-bay', 'parcel-dash', 'long-shadow']) {
  const url = new URL('../src/games/' + id + '.js', import.meta.url);
  if (!existsSync(url)) continue;
  const game = (await import(url)).default;
  if (!game.openingCast) continue;
  if (id === 'solis-bay') street = true;
  looks.push(...game.openingCast());
}
for (const job of openingPieces(looks)) {
  if (job.local) continue;
  const hash = hashOf(job.key), name = 'cast-' + version + '-' + hash;
  const file = name + (job.layered ? '-body.bin' : '.bin'), layer = name + '-strands.bin';
  if (!existsSync(join(dir, file)) || (job.layered && !existsSync(join(dir, layer)))) {
    await thinReady;
    if (job.kind !== 'paint' && job.a?.face?.gnm) await gnmReady();
    const piece = job.kind === 'paint' ? paintLook(job.a) : job.kind === 'shared' ? paintShared() : sculpt(job);
    if (job.layered) {
      const { body, detail } = splitHead(piece);
      write(layer, packPiece(job.key + ':strands', detail));
      write(file, packPiece(job.key + ':body', body));
    } else write(file, packPiece(job.key, piece));
  }
  if (job.layered) files[hash + ':strands'] = layer;
  files[hash] = file;
}
// Only the six stock street figures at middle detail use this table.
// Assembly and thinning also depend on the engine outside the sculptor.
// Cache them separately so a kit edit never rebuilds all the sculpts.
async function streetFile() {
  const { cityCrowd, City } = await import('../src/kit/city.js');
  if (City.folk.length !== 6 || openingPieces(City.folk).some(j => !files[hashOf(j.key)])) return;
  const id = createHash('sha256').update(version).update(revision)
    .update(readFileSync(new URL(import.meta.url))).digest('hex').slice(0, 16);
  const key = 'street-' + id, prefix = 'cast-' + key + '-';
  const filename = bytes => prefix + createHash('sha256').update(bytes).digest('hex') + '.bin';
  const read = file => gunzipSync(readFileSync(join(dir, file)));
  for (const file of readdirSync(dir)) if (file.startsWith(prefix) && file.endsWith('.bin')) {
    try { if (file === filename(read(file))) return file; }
    catch { /* A damaged local copy will be rebuilt. */ }
  }
  if (!await thinReady) return;
  await import('./studio/lib/no-canvas.mjs');
  const { crowdIndices } = await import('../src/kit/crowd.js');
  primeOpeningPieces(City.folk, key => {
    const b = read(files[hashOf(key)]);
    return unpackPiece(key, b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength));
  });
  const crowd = cityCrowd(null, true, 1);
  const bytes = packPiece(key, crowdIndices(crowd));
  crowd.dispose();
  const file = filename(bytes);
  write(file, bytes);
  return file;
}
if (street && revision) {
  const file = await streetFile();
  if (file) files[':street'] = file;
}
writeFileSync(manifest, JSON.stringify(files));

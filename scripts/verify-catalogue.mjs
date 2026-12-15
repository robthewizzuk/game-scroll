// Before promotion, check the exact pending catalogue against every uploaded game.
// Afterwards, wait out the 60 s CDN cache and check what a new phone would read.
import { appendFileSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { loadEnv } from 'vite';
import { catalogueBase, catalogueLabel, checkCatalogue, onPublication, openListing, readPublished, verifyGame } from './lib/release-catalogue.mjs';

const [dir, host] = process.argv.slice(2);
const before = process.argv.includes('--before-publish');
const once = process.argv.includes('--once');
const env = loadEnv('production', join(import.meta.dirname, '..'), ['VITE_', 'GS_CATALOGUE_MODE']);
const report = checkCatalogue(env), { mode } = report;
if (!host || catalogueBase(host) !== report.host) throw Error('Public games host must match VITE_GAMES_URL');
const name = mode === 'signed' ? 'catalogue.json' : 'manifest.json';
const expected = readFileSync(join(dir, 'manifest.json'), 'utf8');

// HEAD can succeed for a missing or stale object. Verify every hash before
// touching either public listing, with at most six game files in flight.
async function verifyFiles(games) {
  let index = 0, failure;
  async function worker() {
    while (!failure && index < games.length) {
      const game = games[index++];
      for (let attempt = 0; !failure; attempt++) {
        try { await verifyGame(report, game); break; }
        catch (e) {
          const retry = !e.mismatch && (!e.status || e.status >= 500 || [404, 408, 425, 429].includes(e.status));
          if (once || !retry || attempt >= 2) { failure = e; break; }
          await wait(attempt ? 1500 : 500);
        }
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(games.length, 6) }, worker));
  if (failure) throw failure;
}

const count = await onPublication(async () => {
  const raw = before ? readFileSync(join(dir, name), 'utf8') : await readPublished(report, name);
  const { text, games } = await openListing(report, env.VITE_CATALOGUE_KEY, raw);
  if (text !== expected) throw Error('Unexpected or unverified catalogue');
  // Old readers and the API Worker still consume the unsigned manifest.
  if (!before && mode === 'signed' && await readPublished(report, 'manifest.json') !== expected)
    throw Error('Legacy manifest does not match the signed catalogue');
  if (before) await verifyFiles(games);
  else await verifyGame(report, games[0]);
  return games.length;
}, before || once ? 1 : 8);
const message = before ? 'Verified all ' + count + ' game hashes before publication.'
  : 'Verified public game catalogue — ' + catalogueLabel(report) + '. ' + count + ' games. Checked the first file again.';
console.log(message);
if (process.argv.includes('--summary') && process.env.GITHUB_STEP_SUMMARY)
  appendFileSync(process.env.GITHUB_STEP_SUMMARY, message + '\n\n');

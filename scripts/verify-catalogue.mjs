// Before promotion, check the exact pending catalogue against every uploaded game.
// Afterwards, check what a new phone would read while the CDN refreshes.
import { appendFileSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { loadEnv } from 'vite';
import { catalogueBase, catalogueLabel, checkCatalogue, onPublication, openListing, readPublished, verifyFiles, verifyGame } from './lib/release-catalogue.mjs';

const [dir, host] = process.argv.slice(2);
const before = process.argv.includes('--before-publish');
const once = process.argv.includes('--once');
const env = loadEnv('production', join(import.meta.dirname, '..'), ['VITE_', 'GS_CATALOGUE_MODE']);
const report = checkCatalogue(env), { mode } = report;
if (!host || catalogueBase(host) !== report.host) throw Error('Public games host must match VITE_GAMES_URL');
const name = mode === 'signed' ? 'catalogue.json' : 'manifest.json';
const expected = readFileSync(join(dir, 'manifest.json'), 'utf8');

const count = await onPublication(async () => {
  const raw = before ? readFileSync(join(dir, name), 'utf8') : await readPublished(report, name);
  const { text, games } = await openListing(report, env.VITE_CATALOGUE_KEY, raw);
  if (text !== expected) throw Error('Unexpected or unverified catalogue');
  // Old readers and the API Worker still consume the unsigned manifest.
  if (!before && mode === 'signed' && await readPublished(report, 'manifest.json') !== expected)
    throw Error('Legacy manifest does not match the signed catalogue');
  // HEAD can succeed for stale content. Verify every hash before promotion.
  if (before) await verifyFiles(report, games, { once });
  else await verifyGame(report, games[0]);
  return games.length;
}, before || once ? 1 : 8);
const message = before ? 'Verified all ' + count + ' game hashes before publication.'
  : 'Verified public game catalogue — ' + catalogueLabel(report) + '. ' + count + ' games. Checked the first file again.';
console.log(message);
if (process.argv.includes('--summary') && process.env.GITHUB_STEP_SUMMARY)
  appendFileSync(process.env.GITHUB_STEP_SUMMARY, message + '\n\n');

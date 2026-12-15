// Shared build-time check for the public apps and the games host. An absent
// public key must never silently change the intended release mode.
import { createPublicKey, createHash } from 'node:crypto';
import { setTimeout as wait } from 'node:timers/promises';
import { openCatalogue, sha256, validCatalogue } from '../../src/catalogue.js';

// Vite omits bundled games when the URL is truthy. The reader trims trailing
// slashes, then appends catalogue and game paths. Both must see a usable base.
function gameHost(base) {
  if (typeof base !== 'string' || !/^https?:\/\/[^/]/i.test(base) || /[\s?#\\]/.test(base)) return false;
  let url;
  try { url = new URL(base); } catch { return false; }
  if (url.username || url.password) return false;
  return url.protocol === 'https:' || ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
}
export const catalogueBase = url => new URL(url.replace(/\/+$/, '') + '/').href;

export function checkCatalogue(env) {
  const mode = env.GS_CATALOGUE_MODE, pub = env.VITE_CATALOGUE_KEY?.trim();
  if (!gameHost(env.VITE_GAMES_URL))
    throw Error('VITE_GAMES_URL must be an absolute HTTPS base without credentials, query or fragment. Local tests may use loopback HTTP.');
  const host = catalogueBase(env.VITE_GAMES_URL);
  if (mode !== 'signed' && mode !== 'legacy') throw Error('Set GS_CATALOGUE_MODE to signed or legacy');
  if (mode === 'legacy') {
    if (pub) throw Error('VITE_CATALOGUE_KEY is set. Switch GS_CATALOGUE_MODE to signed');
    console.warn('Release explicitly uses the unsigned legacy catalogue. See docs/catalogue-signing.md');
    return { mode, host };
  }
  if (!pub) throw Error('Signed release requires VITE_CATALOGUE_KEY');
  const bytes = Buffer.from(pub, 'base64');
  const key = createPublicKey({ type: 'spki', format: 'der', key: bytes });
  if (key.asymmetricKeyDetails?.namedCurve !== 'prime256v1' ||
      key.export({ type: 'spki', format: 'der' }).toString('base64') !== pub)
    throw Error('VITE_CATALOGUE_KEY must be a base64 SPKI P-256 public key');
  return { mode, host, fingerprint: createHash('sha256').update(bytes).digest('hex') };
}

export function catalogueLabel(report) {
  return report.mode === 'signed'
    ? 'signed (ECDSA P-256, public key SHA-256 ' + report.fingerprint + ')'
    : 'legacy (unsigned manifest, no catalogue signature check)';
}

// The origins used by desktop/main.cjs, Capacitor and web-pages.yml.
// Node fetch doesn't enforce browser CORS. Send the reader's Origin and
// check the reply on every cross-origin GET, including cached game files.
export const APP_ORIGINS = {
  native: 'https://localhost', ios: 'capacitor://localhost', web: 'https://robthewizzuk.github.io',
};
export async function readPublished(report, file, origin) {
  const url = new URL(file, report.host);
  // R2 serves all readers. An app rollout only checks that app's own origin.
  const cross = (origin ? [origin] : Object.values(APP_ORIGINS)).filter(o => o !== url.origin);
  let text;
  for (const from of cross.length ? cross : [null]) {
    const response = await fetch(url, { signal: AbortSignal.timeout(15000), cache: 'no-store',
      headers: from ? { Origin: from } : undefined });
    if (!response.ok) {
      await response.body?.cancel();
      throw Object.assign(Error(`${response.status} for ${file}`), { status: response.status });
    }
    const allow = response.headers.get('access-control-allow-origin');
    const redirected = response.url && new URL(response.url).origin !== url.origin;
    if ((from || redirected) && allow !== '*' && allow !== (from || url.origin)) {
      await response.body?.cancel();
      throw Error(`CORS blocks ${file} from ${from || url.origin}`);
    }
    const body = await response.text();
    if (text !== undefined && text !== body) throw Error(`Different game content across app origins for ${file}`);
    // The normal R2 wildcard allows every origin in a single request.
    // Once a response varies by reader, check every remaining origin.
    if (text === undefined && allow === '*' && !/\borigin\b|\*/i.test(response.headers.get('vary') || '')) return body;
    text = body;
  }
  return text;
}

export async function openListing(report, publicKey, raw) {
  const signed = report.mode === 'signed';
  const text = signed ? await openCatalogue(JSON.parse(raw), publicKey.trim()) : raw;
  if (!text) throw Error('Unexpected or unverified catalogue');
  const list = JSON.parse(text);
  if (!validCatalogue(list, signed)) throw Error('The app cannot read this catalogue');
  return { text, games: list.games };
}

export async function verifyGame(report, game, origin) {
  const code = await readPublished(report, game.file, origin);
  if (await sha256(code) !== game.sha256)
    throw Object.assign(Error('Game file does not match catalogue: ' + game.file), { mismatch: true });
}

export async function onPublication(check, attempts = 8, interval = 10000) {
  for (let n = 1; ; n++) {
    try { return await check(); }
    catch (e) {
      if (n >= attempts) throw e;
      console.log(e.message, 'Waiting for the public catalogue to refresh…');
      await wait(interval);
    }
  }
}

export function releaseCatalogue(env) {
  const report = checkCatalogue(env);
  if (env.VITE_WEB === '1') report.web = true;
  return {
    name: 'release-catalogue',
    generateBundle(_, bundle) {
      if (report.mode === 'signed' && !Object.values(bundle).some(b => b.type === 'chunk' && b.code.includes(env.VITE_CATALOGUE_KEY.trim())))
        this.error('Signed catalogue key missing in built app');
      this.emitFile({ type: 'asset', fileName: 'catalogue-mode.json', source: JSON.stringify(report) });
    },
  };
}

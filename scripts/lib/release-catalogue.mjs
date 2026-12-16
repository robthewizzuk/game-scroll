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
export async function readPublished(report, file, origin, beforeRequest) {
  const url = new URL(file, report.host);
  // R2 serves all readers. An app rollout only checks that app's own origin.
  const cross = (origin ? [origin] : Object.values(APP_ORIGINS)).filter(o => o !== url.origin);
  let text;
  for (const from of cross.length ? cross : [null]) {
    const remaining = beforeRequest ? await beforeRequest() : Infinity;
    const response = await fetch(url, { signal: AbortSignal.timeout(Math.min(15000, remaining)), cache: 'no-store',
      headers: from ? { Origin: from } : undefined });
    if (!response.ok) {
      await response.body?.cancel();
      throw Object.assign(Error(`${response.status} for ${file}`), {
        status: response.status, retryAfter: response.headers.get('retry-after'),
      });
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

export async function verifyGame(report, game, origin, beforeRequest) {
  const code = await readPublished(report, game.file, origin, beforeRequest);
  if (await sha256(code) !== game.sha256)
    throw Object.assign(Error('Game file does not match catalogue: ' + game.file), { mismatch: true });
}

// Retry-After can be a number of seconds or an HTTP date. Never shorten a
// host's requested wait to fit a job. Leave the old catalogue up instead.
function retryDelay(error, backoff, now) {
  const value = error.retryAfter;
  if (!value) return backoff;
  const ms = /^\d+$/.test(value) ? Number(value) * 1000 : Date.parse(value) - now;
  return Math.max(backoff, ms || 0);
}

// The public host also just handled the uploader's HEAD requests. One queue
// spaces all GETs, including per-origin checks. A 429 pauses the entire queue
// and lowers its pace for the remaining files. Local fixtures run at full speed.
export async function verifyFiles(report, games, { once = false, now = Date.now, sleep = wait } = {}) {
  const deadline = now() + 6 * 60 * 1000; // leave room for upload and postflight in the 15-minute job
  let gap = new URL(report.host).protocol === 'https:' ? 125 : 0, next = 0, recovering = 0;
  async function beforeRequest() {
    let at = now();
    while (at < next && next < deadline) { await sleep(next - at); at = now(); }
    if (at >= deadline || next >= deadline) throw Error('Game file verification timed out before publication');
    next = at + (recovering ? 500 : gap);
    if (recovering) recovering--;
    return deadline - at;
  }
  for (const game of games) {
    for (let attempt = 0; ; attempt++) {
      try { await verifyGame(report, game, undefined, beforeRequest); break; }
      catch (e) {
        const limited = e.status === 429;
        const transient = limited || e.status >= 500 || [404, 408, 425].includes(e.status) ||
          e.name === 'TimeoutError' || e.name === 'AbortError' || e instanceof TypeError;
        if (once || !transient || attempt >= (limited ? 4 : 2)) throw e;
        // Restart at two GETs/s for 16 requests, then four/s. Compounding
        // delays permanently can exhaust the budget on a three-origin host.
        if (limited) { gap = 250; recovering = 16; }
        const backoff = limited ? 5000 * 2 ** attempt : attempt ? 1500 : 500;
        const at = now(), delay = retryDelay(e, backoff, at);
        if (at + delay >= deadline) throw e;
        next = Math.max(next, at + delay);
        console.warn(e.message, 'Retrying in', delay / 1000, 'seconds.');
      }
    }
  }
}

export async function onPublication(check, attempts = 8, interval = 10000) {
  let budget = interval * (attempts - 1);
  for (let n = 1; ; n++) {
    try { return await check(); }
    catch (e) {
      const delay = retryDelay(e, interval, Date.now());
      if (n >= attempts || e.mismatch || delay > budget) throw e;
      budget -= delay;
      console.log(e.message, 'Checking the public catalogue again in', delay / 1000, 'seconds.');
      await wait(delay);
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

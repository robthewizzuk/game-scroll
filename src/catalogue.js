// Same verification for the app, its offline copy and the catalogue promotion check.
export async function sha256(code) {
  if (!globalThis.crypto || !crypto.subtle) return null;
  const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(code));
  return [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');
}

const digest = h => typeof h === 'string' && /^[0-9a-f]{64}$/.test(h);
const record = o => o && typeof o === 'object' && !Array.isArray(o);
const names = a => Array.isArray(a) && a.every(x => typeof x === 'string' && x.length > 0);
// Older phone builds store progress in ordinary dictionaries. A key inherited
// from Object.prototype (notably "constructor") cannot be a game slot.
// Share links and the API accept at most 64 characters.
export const validGameId = id => typeof id === 'string' && id.length <= 64 &&
  /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(id) && !(id in Object.prototype);
// Check the whole document before touching the active list or the rollback floor.
// Unknown capabilities are well formed and skipped per game by the reader.
// Old listings can lack sourceHash. Unsigned ones can also lack full digests.
export function validCatalogue(m, signed) {
  if (m?.v !== 1 || !Array.isArray(m.games) || !m.games.length) return false;
  if ((signed || m.built !== undefined) && !(Number.isSafeInteger(m.built) && m.built > 0)) return false;
  if (m.steer != null && (!Array.isArray(m.steer) || m.steer.some(r => !record(r?.when) || !record(r?.do)))) return false;
  if (m.app != null && (!record(m.app) || (m.app.android != null && !record(m.app.android)))) return false;
  const min = m.app?.android?.min;
  if (min != null && (!Number.isInteger(min) || min < 0 || min > 2100000000)) return false;
  const seen = new Set();
  for (const g of m.games) {
    if (!record(g) || !validGameId(g.id) || seen.has(g.id)) return false;
    seen.add(g.id);
    if (typeof g.hash !== 'string' || !/^[0-9a-f]{12}$/.test(g.hash) || g.file !== 'games/' + g.id + '.' + g.hash + '.js') return false;
    if ((signed || g.sha256 !== undefined) && (!digest(g.sha256) || !g.sha256.startsWith(g.hash))) return false;
    if (g.sourceHash !== undefined && !digest(g.sourceHash)) return false;
    if (!record(g.meta) || g.meta.id !== g.id || typeof g.meta.title !== 'string' || !g.meta.title.trim() ||
        !Number.isFinite(g.meta.w) || g.meta.w <= 0 || !Number.isFinite(g.meta.h) || g.meta.h <= 0) return false;
    // The ranker iterates traits and the card filters sensor names before Play.
    if ((g.meta.uses != null && !names(g.meta.uses)) || (g.meta.traits != null && !names(g.meta.traits)) ||
        (g.meta.pal != null && typeof g.meta.pal !== 'string')) return false;
    if (g.needs !== undefined && (!record(g.needs) || !Object.values(g.needs).every(names))) return false;
  }
  return true;
}

/* ---------- signed catalogue ---------- */
const unb64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
/** The manifest text inside a signed catalogue.json, or null if the signature doesn't check out. */
export async function openCatalogue(env, publicKey) {
  if (!env || env.v !== 2 || typeof env.data !== 'string' || typeof env.sig !== 'string') return null;
  if (!globalThis.crypto || !crypto.subtle) return null;   // can't check it, so don't trust it
  try {
    const pubkey = await crypto.subtle.importKey('spki', unb64(publicKey), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
    const ok = await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, pubkey, unb64(env.sig), new TextEncoder().encode(env.data));
    return ok ? env.data : null;
  } catch (_) { return null; }
}

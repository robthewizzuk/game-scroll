// Streams every game in over the network, like a video feed loads the next clip.
//
// The app ships with no games inside. It reads a catalogue (manifest.json) from the game host
// (Cloudflare R2, VITE_GAMES_URL at build time) with each game's title, hint, era and so on, and
// downloads a game's code (one small file) just before it comes up in the feed. Downloaded games
// are kept in IndexedDB, up to CACHE_MAX of them (the least recently played are dropped first),
// so they open instantly and still play offline. scripts/build-games.mjs makes the files.
//
// Local dev and the test scripts build with VITE_GAMES_URL empty (vite --mode bundled): then the
// games in src/games/ are built in and this module stays out of the way.
//
// Signed catalogue: when the app has a public key (VITE_CATALOGUE_KEY), it reads catalogue.json
// instead, which holds manifest.json's exact text plus a signature made in CI with a key only GitHub
// has (scripts/sign-catalogue.mjs). It rejects a catalogue that isn't signed by that key or is older
// than the one it already has, and checks every game file's full SHA-256 against it. So someone who
// got write access to the games host still couldn't get their own code to run in the app.

import { sha256, openCatalogue, validCatalogue } from './catalogue.js';
import { versionGame } from './game-version.js';
import { API_FEATURES, LOCATION_LEVELS, hasAll } from './game-modules.js';
import gs, { loadParts, offers } from './gamescroll.js';

export const BASE = String(import.meta.env.VITE_GAMES_URL || '').replace(/\/+$/, '');
export const CACHE_MAX = 1000;
// Base64 SPKI public key for ECDSA P-256. Empty = the old unsigned manifest.json (before the key exists).
const PUBKEY = String(import.meta.env.VITE_CATALOGUE_KEY || '').trim();
export const SIGNED = !!PUBKEY;
// A signed build saves its verified catalogue under its own name, so an unsigned copy saved by an
// older build is never used.
const MANIFEST_KEY = SIGNED ? 'gs_catalogue_v2' : 'gs_manifest', INDEX_KEY = 'gs_cache_index';

// The app's shared code, handed to downloaded games: only gs (src/gamescroll.js), which leaves out
// everything app-only (the wallet, saved progress, settings).
// It carries gs's parts at the top level as well as default, so it works however the bundler reads
// the default import (as module.default, or as the whole module).
// The parts that load later are copied as getters, so building this doesn't load them.
const KIT = { 'gamescroll.js': Object.freeze(Object.defineProperties({ __esModule: true, default: gs }, Object.getOwnPropertyDescriptors(gs))) };
// Not a module: the api features this app gives games in make(api) (see API_FEATURES).
KIT['@api'] = Object.fromEntries(API_FEATURES.map(k => [k, true]));

/* ---------- tiny IndexedDB store: file path -> code ---------- */
// An open or a transaction can stall without ever reporting an error (e.g.
// while another WebView holds the database). Bound the wait for cached bytes.
// A phone offline gets more time because there is no network fallback.
let dbp = null, retryDB = 0;
const cacheWait = () => offline() ? 5000 : 1200;
const cacheError = () => new Error('game cache unavailable');
function db() {
  if (dbp) return dbp;
  if (Date.now() < retryDB) return Promise.reject(cacheError());
  const pending = new Promise((ok, no) => {
    if (!globalThis.indexedDB) return no(new Error('no indexedDB'));
    const r = indexedDB.open('gs_games', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('files');
    let abandoned = false;
    const fail = () => { clearTimeout(timer); abandoned = true; no(cacheError()); };
    const timer = setTimeout(fail, cacheWait());
    r.onerror = r.onblocked = fail;
    r.onsuccess = () => {
      clearTimeout(timer);
      const d = r.result;
      if (abandoned) return d.close();
      d.onversionchange = d.onclose = () => { if (dbp === pending) dbp = null; d.close(); };
      ok(d);
    };
  });
  dbp = pending;
  pending.catch(() => {
    if (dbp === pending) { dbp = null; retryDB = Date.now() + 5000; }
  });
  return pending;
}
async function idb(mode, fn) {
  const connection = db(), d = await connection;
  return new Promise((ok, no) => {
    const t = d.transaction('files', mode), q = fn(t.objectStore('files'));
    const timer = setTimeout(() => {
      try { t.abort(); } catch (_) {}
      if (dbp === connection) { dbp = null; retryDB = Date.now() + 5000; d.close(); }
      no(cacheError());
    }, mode === 'readonly' ? cacheWait() : 5000);
    t.oncomplete = () => { clearTimeout(timer); ok(q && q.result); };
    t.onabort = t.onerror = () => { clearTimeout(timer); no(t.error); };
  });
}

/* ---------- cache index: file -> [last used, bytes], kept in localStorage so it's readable at once ---------- */
let index = Object.create(null);
const offline = () => globalThis.navigator?.onLine === false;
let offlineFiles, savedFiles = new Set();
try {
  for (const [file, row] of Object.entries(JSON.parse(localStorage.getItem(INDEX_KEY) || '{}'))) {
    if (/^games\/[a-z0-9-]+\.[0-9a-f]{12}\.js$/.test(file) && Array.isArray(row) &&
        Number.isFinite(row[0]) && Number.isSafeInteger(row[1]) && row[1] >= 0) index[file] = row;
  }
} catch (_) {}
const saveIndex = () => { try { localStorage.setItem(INDEX_KEY, JSON.stringify(index)); } catch (_) {} };

async function cacheGet(f) {
  try {
    const code = await idb('readonly', s => s.get(f));
    if (code === undefined) {
      offlineFiles?.delete(f);
      if (index[f]) { delete index[f]; saveIndex(); }
    }
    return code;
  } catch (_) { return undefined; }   // a failed read doesn't prove a file is missing
}
async function cacheDrop(files) {
  if (!files.length) return;
  for (const f of files) { delete index[f]; offlineFiles?.delete(f); }
  saveIndex();
  try { await idb('readwrite', s => files.forEach(f => s.delete(f))); } catch (_) {}
}
async function cachePut(g, code) {
  const f = g.file;
  const currentIndex = index;
  try { await idb('readwrite', s => s.put(code, f)); } catch (_) { return; }
  if (index !== currentIndex) return;   // Settings cleared it during this write
  if (entries.get(g.id)?.file !== f && !savedFiles.has(f)) return cacheDrop([f]);
  offlineFiles?.add(f);
  index[f] = [Date.now(), code.length]; saveIndex();
  const files = Object.keys(index);
  if (files.length > CACHE_MAX)   // keep the durable listing's files ahead of temporary downloads
    await cacheDrop(files.sort((a, b) => Number(savedFiles.has(a)) - Number(savedFiles.has(b)) ||
      index[a][0] - index[b][0]).slice(0, files.length - CACHE_MAX));
}

/* ---------- state ---------- */
const entries = new Map();   // id -> manifest entry
const loaded = new Map();    // id -> latest { key, hash, def, timing }
// A visible card can outlive a catalogue update. Keep its maker with its
// own save schema, metadata and replay identity until that card goes away.
const copies = new WeakMap(); // exact downloaded definition -> rerun the same verified file
const downloads = new Map(); // content key -> one fetch, owners and optional evaluation
const keyOf = g => g.file + ':' + (g.sha256 || g.hash) + ':' + (g.sourceHash || '');
const current = g => entries.has(g.id) && keyOf(entries.get(g.id)) === keyOf(g);
const failed = new Map();    // id -> time of the last failed download (skipped for a while, e.g. offline)
const missed = new Map();    // failed speculative bytes only. Never blocks a foreground load.
const REQUEST_MS = 20000;
const cooling = (map, id) => map.has(id) && Date.now() - map.get(id) < 20000;
let addGame = null, onChange = null;
let appInfo = null;   // the catalogue's word on the app itself: { android: { min } } (store/app-update.json)
const known = new Map();   // id -> the app's entry for it (metadata, likes)

// Can this app run the game? It must only use shared exports this build actually has.
const paletteOK = meta => !meta?.retro || !meta.pal || Object.hasOwn(gs.palettes.PAL, meta.pal);
function compatible(g) {
  for (const [mod, names] of Object.entries(g.needs || {})) { const m = KIT[mod]; if (!Object.hasOwn(KIT, mod) || !(mod === 'gamescroll.js' ? offers(names) : hasAll(m, names))) return false; }
  // A location level this app doesn't know (a future one) would get no location at all: skip the game.
  if (g.meta && g.meta.location !== undefined && !LOCATION_LEVELS.includes(g.meta.location)) return false;
  return paletteOK(g.meta);
}

// Metadata of a game the app already lists can change too (a new category, title, hint...).
// Update the app's entry in place so the feed filters and captions use the new values at once.
function refreshMeta(e, meta) {
  let diff = false;
  for (const k of Object.keys(e)) if (k !== 'likes' && !(k in meta)) { delete e[k]; diff = true; }
  for (const [k, v] of Object.entries(meta)) if (JSON.stringify(e[k]) !== JSON.stringify(v)) { e[k] = v; diff = true; }
  return diff;
}

// the phone and driver steering list the catalogue carries (src/steer.js): the saved catalogue's is used from the start of
// the app (null: none yet, so the one built into the app), a fresh one's from the next start
let steerList = null, steerAtStart = null;
function apply(m) {
  const added = [], changed = [];
  const available = new Map(m.games.filter(compatible).map(g => [g.id, g]));
  if (Array.isArray(m.steer)) steerList = m.steer;
  appInfo = m.app && typeof m.app === 'object' ? m.app : null;
  for (const id of entries.keys()) if (!available.has(id)) {
    entries.delete(id); loaded.delete(id); changed.push(known.get(id));
  }
  for (const g of available.values()) {
    const previous = entries.get(g.id);
    entries.set(g.id, g);
    const e = known.get(g.id);
    if (!e) { const n = addGame({ ...g.meta }); known.set(g.id, n); added.push(n); }
    else if (refreshMeta(e, g.meta) || !previous || keyOf(previous) !== keyOf(g)) {
      loaded.delete(g.id); changed.push(e);
    }
  }
  for (const job of downloads.values()) if (!current(job.game)) cancel(job);
  return { added, changed };
}

let savedBuilt = 0;   // build time of the catalogue in use; an older one (a replayed old catalogue) is refused
function savedCopy() {
  // null means no listing yet. A failed read may be hiding a newer copy.
  try { return localStorage.getItem(MANIFEST_KEY); } catch (_) { return undefined; }
}
async function readListing(raw) {
  if (!raw) return null;
  try {
    const text = SIGNED ? await openCatalogue(JSON.parse(raw), PUBKEY) : raw;
    if (!text) return null;
    const m = JSON.parse(text);
    return validCatalogue(m, SIGNED) ? m : null;
  } catch (_) { return null; }
}

// Names a game file never needs (games get all of this through gs and api, and scripts/game-lint.mjs
// flags them in review). The game's code runs with each of these set to undefined, so a plain
// reference to one does nothing. It's one more layer, not a sandbox: games share the app's page,
// and what keeps them out of the rest is review, the lint, the signed catalogue and the CSP.
export const SHADOWED = ['window', 'self', 'globalThis', 'top', 'parent', 'frames', 'opener', 'open', 'location', 'navigator',
  'localStorage', 'sessionStorage', 'indexedDB', 'caches', 'cookieStore', 'fetch', 'XMLHttpRequest', 'WebSocket', 'EventSource',
  'WebTransport', 'RTCPeerConnection', 'Worker', 'SharedWorker', 'importScripts', 'postMessage', 'BroadcastChannel', 'Capacitor',
  'Function', '__gs', '__hd'];

// Returns { def, again }: again() runs the file once more and gives a fresh copy of the game, with
// its own top-level memory (the app loads a big 3D game on fresh copies: main.js bootGame).
function evaluate(id, code) {
  const require = spec => { const m = spec.startsWith('gs:') && spec[3] !== '@' && KIT[spec.slice(3)]; if (!m) throw new Error('missing shared module ' + spec); return m; };
  // The game is the inner function, so its own top-level names (a `let top`) never clash with the
  // shadowed ones. Strict, as the module it was written as (and so `this` is never the window).
  // sourceURL names the file in error reports (src/perf.js) instead of an anonymous function.
  const wrap = new Function(...SHADOWED, 'return function (require, module, exports) { \'use strict\';\n' + code + '\n}\n//# sourceURL=games/' + String(id).replace(/[^a-z0-9-]/g, '') + '.js');
  const again = () => {
    const module = { exports: {} };
    wrap()(require, module, module.exports);
    const def = module.exports.default;
    if (!def || def.id !== id || typeof def.make !== 'function') throw new Error('bad game file for ' + id);
    return def;
  };
  return { def: again(), again };
}

async function verified(g, code) {
  if (typeof code !== 'string') return false;
  const digest = await sha256(code);
  if (!digest) return !SIGNED;   // old unsigned readers on non-secure dev origins
  return g.sha256 ? digest === g.sha256 : digest.slice(0, 12) === g.hash;
}

function cancel(job) {
  downloads.delete(job.key);
  job.abort.abort();
}
function trimDownloads() {
  for (const job of downloads.values()) if (!job.wanted && !job.owners.size) cancel(job);
}

function requestLimit(job, stop) {
  // A shared link stops blocking the feed after 10 seconds. Let it continue
  // in the background while another game starts, including slow 3D setups.
  let timer = setTimeout(() => {
    if (job.shared) timer = setTimeout(stop, 120000 - REQUEST_MS);
    else stop();
  }, REQUEST_MS);
  return () => clearTimeout(timer);
}

// A browser can leave an import pending after the game file has arrived.
// Bound this wait per game. Other games still share the original kit import.
function waitForKits(job, need) {
  const { signal } = job.abort;
  let clear, cancel;
  return new Promise((resolve, reject) => {
    cancel = () => reject(new Error('game request ended'));
    if (signal.aborted) return cancel();
    signal.addEventListener('abort', cancel, { once: true });
    clear = requestLimit(job, () => reject(new Error('game kits timed out')));
    loadParts(need).then(resolve, reject);
  }).finally(() => { clear?.(); signal.removeEventListener('abort', cancel); });
}

async function fetchCode(job, priority) {
  const { game: g, timing, abort } = job;
  const check = () => {
    if (abort.signal.aborted || !current(g)) throw new Error('game request ended');
  };
  let code = await cacheGet(g.file);
  check();
  if (code !== undefined) {
    const good = await verified(g, code);
    check();
    if (good) {
      timing.cache = true;
      index[g.file] = [Date.now(), code.length]; saveIndex();
      return code;
    }
    await cacheDrop([g.file]);
    check();
  }
  if (offline()) throw new Error('game unavailable offline');
  const clear = requestLimit(job, () => { job.transportFailed = true; abort.abort(); });
  try {
    const r = await fetch(`${BASE}/${g.file}`, { priority, signal: abort.signal });
    if (!r.ok) throw new Error(`${r.status} for ${g.file}`);
    code = await r.text();
  } catch (e) {
    job.transportFailed = true;
    throw e;
  } finally { clear(); }
  if (!await verified(g, code)) throw new Error('hash mismatch for ' + g.file);
  check();   // a filter or a fresh listing may have withdrawn it during the hash
  cachePut(g, code);
  return code;
}

// A lookahead wants only verified bytes. The first real user also asks for kits
// and evaluation. Promotion shares the in-flight work. A failed lookahead
// leaves no rejected promise behind, so a later Play can try the file itself.
function download(game, priority) {
  const key = keyOf(game);
  if (downloads.has(key)) return downloads.get(key);
  const timing = { requested: performance.now() };
  const job = { key, game, timing, owners: new Set(), wanted: false, abort: new AbortController() };
  downloads.set(key, job);
  job.bytes = fetchCode(job, priority).then(code => { timing.code = performance.now(); return code; });
  job.bytes.catch(() => {
    job.rejected = true;
    if (!job.task && downloads.get(key) === job) {
      missed.set(game.id, Date.now());
      downloads.delete(key);
    }
  });
  return job;
}

function saveListing(raw, prior) {
  if (prior === undefined) return false;
  if (prior === raw) return true;
  try {
    localStorage.setItem(MANIFEST_KEY, raw);
    return savedCopy() === raw;
  } catch (_) { return false; }
}

function install(m, raw, prior) {
  const { added, changed } = apply(m);
  failed.clear(); missed.clear();
  savedBuilt = m.built || 0;
  // Don't prune the previous offline files on an unconfirmed write. A
  // listing adopted directly from another tab is already stored.
  if (!raw || saveListing(raw, prior)) {
    savedFiles = new Set(m.games.map(g => g.file));
    if (raw) cacheDrop(Object.keys(index).filter(f => !savedFiles.has(f)));
  }
  if ((added.length || changed.length) && onChange) onChange(added, changed);
}

// A second tab can finish a newer download while this one is waiting for the
// network. Serialize promotion where possible and authenticate any different
// stored envelope before trusting its timestamp. No lock across network I/O.
async function promote(m, raw, signal) {
  let entered = false;
  const commit = async () => {
    entered = true;
    for (let attempt = 0; attempt < 4 && !signal.aborted; attempt++) {
      const prior = savedCopy();
      if (prior && prior !== raw) {
        const newer = await readListing(prior);
        if (signal.aborted) return false;
        if (savedCopy() !== prior) continue; // a reader without the lock wrote during verification
        if (newer && newer.built > m.built && newer.built > savedBuilt) install(newer);
      }
      if (m.built < savedBuilt) { console.warn('[games] catalogue is older than the saved one'); return false; }
      install(m, raw, prior);
      return true;
    }
    return false;
  };
  try {
    if (globalThis.navigator?.locks?.request)
      return await navigator.locks.request(MANIFEST_KEY, { signal }, commit);
  } catch (e) {
    // A browser may expose the API but disallow it in this storage context.
    if (entered || signal.aborted) throw e;
  }
  return commit();
}

let refreshing;
async function refreshCatalogue() {
  const controller = new AbortController(), timer = setTimeout(() => controller.abort(), REQUEST_MS);
  try {
    const r = await fetch(`${BASE}/${SIGNED ? 'catalogue.json' : 'manifest.json'}`, { cache: 'no-cache', signal: controller.signal });
    if (!r.ok) return false;
    const raw = await r.text();
    const m = await readListing(raw);
    if (!m || controller.signal.aborted) return false;
    if (SIGNED) return await promote(m, raw, controller.signal);
    install(m, raw, savedCopy());
    return true;
  } catch (_) { return false; }
  finally { clearTimeout(timer); }
}

export const remote = {
  enabled: !!BASE,
  /** The catalogue's phone and driver steering list, as it was when the app started (null: none saved). */
  steer: () => steerAtStart,

  /** add(meta): put a game into the app's list and return it.
   *  changed(added, updated): the fresh catalogue brought new games, or new metadata for listed ones. */
  async init(add, changed) {
    addGame = add; onChange = changed;
    // Recheck the signature on each offline boot, including after key rotation.
    // An older reader kept only the manifest text. It cannot authenticate that copy.
    const m = await readListing(savedCopy());
    if (m) { apply(m); savedBuilt = m.built || 0; savedFiles = new Set(m.games.map(g => g.file)); }
    steerAtStart = steerList;
    if (offline() && entries.size) await this.findCached();
  },

  /** Only scan for disconnected or stalled starts. An old or lost localStorage
   * index must not hide a good IDB file, or put a missing one ahead of it. */
  async findCached() {
    if (offlineFiles) return;
    const currentIndex = index;
    try {
      const files = await idb('readonly', s => s.getAllKeys());
      if (currentIndex === index) offlineFiles = new Set(files);
    } catch (_) {}
  },

  // The refreshed listing may arrive before an old request reports a lost
  // connection. Let a foreground file retry once, only on transport failure.
  reconnected() {
    for (const job of downloads.values()) if (job.owners.size && !job.retried) job.recheck = true;
  },

  /** Fetch the latest catalogue. Resolves true if it got one. Runs at start-up and on return to the app. */
  refresh() {
    if (offline()) return Promise.resolve(false);
    return refreshing ||= refreshCatalogue().finally(() => { refreshing = null; });
  },

  /** Includes transiently unavailable games. A game removed or incompatible is no longer listed. */
  listed(id) { return entries.has(id); },

  /** The playable definition of a feed entry, or null while it downloads (the download starts). */
  def(d, owner) {
    const g = entries.get(d.id), l = loaded.get(d.id);
    if (!g) return null;
    if (l && l.key === keyOf(g)) return l.def;
    this.load(d.id, owner); return null;
  },

  /** A fresh copy of this card's verified game, even if a newer version has since downloaded. */
  fresh(def) { return copies.get(def)?.() || null; },

  /** Can this game be shown soon? (In the catalogue and not just failed to download.) */
  has(id) {
    return entries.has(id) && !cooling(failed, id) && (!offline() || this.cached(id));
  },
  /** A candidate for quick startup. fetchCode still checks the actual bytes. */
  cached(id) {
    const g = entries.get(id);
    return !!g && (loaded.has(id) || (offlineFiles ? offlineFiles.has(g.file) : !!index[g.file]));
  },

  /** Download (or read from the cache) one game. Resolves to its definition, or null.
   * Calls without an owner are explicit one-shot requests. A feed releases its own
   * interest on a filter change, leaving other callers on the same job alone. */
  load(id, owner, { shared = false } = {}) {
    const g = entries.get(id);
    if (!g) return Promise.resolve(null);
    const key = keyOf(g), l = loaded.get(id);
    if (l && l.key === key) return Promise.resolve(l.def);
    if (offline() && !this.has(id)) return Promise.resolve(null);
    const job = download(g, 'high');
    if (shared) job.shared = true;
    job.owners.add(owner);
    if (job.task) return job.task;
    const need = g.needs?.['gamescroll.js'] || [], { bytes, timing } = job;
    timing.promoted = performance.now();
    const parts = waitForKits(job, need).then(() => { timing.kits = performance.now(); });
    const wanted = () => downloads.get(key) === job && job.owners.size && current(g);
    job.task = Promise.all([bytes, parts]).then(([code]) => {
      if (!wanted()) return null;
      if (!hasAll(gs, need)) throw new Error('needs a newer app');
      const file = evaluate(id, code), def = { ...known.get(id), ...file.def };
      if (!paletteOK(def)) throw new Error('needs a newer palette');
      versionGame(def, g.sourceHash, g.sha256 || g.hash);
      copies.set(def, file.again);
      timing.evaluated = performance.now();
      loaded.set(id, { key, hash: g.hash, def, timing });
      failed.delete(id); missed.delete(id);
      return def;
    }).catch(e => {
      if (wanted()) {
        if (job.recheck && job.transportFailed && !offline()) {
          cancel(job);
          const next = download(g, 'high');
          next.retried = true;
          next.owners = job.owners;
          next.wanted = job.wanted;
          return this.load(id, next.owners.values().next().value, { shared: job.shared });
        }
        if (!job.rejected && timing.code == null) job.abort.abort(); // kit failed before the file arrived
        console.warn('[games]', id, e.message); failed.set(id, Date.now());
      }
      return null;
    }).finally(() => {
      if (downloads.get(key) !== job) return;
      if (job.owners.size || job.rejected || !job.wanted) downloads.delete(key);
      else job.task = null;   // only a lookahead remains
    });
    return job.task;
  },

  release(owner) {
    if (owner == null) return;
    for (const job of downloads.values()) job.owners.delete(owner);
    trimDownloads();
  },

  /** 'list' is the entire remaining lookahead window, including an in-flight
   * first card when there are no slides yet. Never start kits for this window. */
  prefetch(list) {
    for (const job of downloads.values()) job.wanted = false;
    let extra = globalThis.navigator?.connection?.saveData ? 1 : Infinity;
    for (const { id } of list) {
      if (!this.has(id) || cooling(missed, id)) continue;
      const g = entries.get(id), key = keyOf(g);
      if (loaded.get(id)?.key === key) continue;
      if (!downloads.get(key)?.owners.size) {
        if (!extra) continue;
        extra--;
      }
      download(g, 'low').wanted = true;
    }
    trimDownloads();
  },

  /** The version of the game's file that is loaded and running (its short hash), or '' if it isn't. */
  version(id) { return loaded.get(id)?.hash || ''; },
  /** Only the first card for this copy waited for the file. */
  takeTiming(id) {
    const entry = loaded.get(id);
    if (entry) { const timing = entry.timing; entry.timing = null; return timing; }
  },

  /** Mark a game as just played, so the cache keeps it. */
  touch(id) { const g = entries.get(id); if (g && index[g.file]) { index[g.file][0] = Date.now(); saveIndex(); } },

  /** For the settings screen. */
  cacheInfo() { const v = Object.values(index); return { games: v.length, bytes: v.reduce((a, x) => a + x[1], 0), max: CACHE_MAX }; },
  async clearCache() {
    this.prefetch([]);
    offlineFiles?.clear();
    index = Object.create(null); saveIndex();
    try { await idb('readwrite', s => s.clear()); } catch (_) {}
  },

  /** What the catalogue says about the app itself, e.g. { android: { min: 412 } }: the oldest Android
   *  version code that may carry on (src/update.js gets older copies updated from Google Play). */
  app() { return appInfo; },

  status() { return { host: BASE || null, signed: SIGNED, games: entries.size, loaded: [...loaded.keys()], cache: this.cacheInfo() }; },
};

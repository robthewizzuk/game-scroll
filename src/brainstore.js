// Where Tiny Brains (src/kit/brains.js) keep what they learned: a slot per game, apart from the game's
// own save, on the phone and in the player's cloud save (so a brain follows them to a new phone).
// Newer wins when two phones have one, like saves. Shared learning: a brain that has learned enough
// now and then sends its numbers (nothing about the player) to the API, and a fresh brain starts from
// the average of everyone's (workers/hearts/src/brains.js). Games get this as api.brains through the
// kit; they never call it themselves.
import { progress, entryKey, saveMap, localSection, editTime, rebaseTime } from './kit/progress.js';
import { HEARTS_URL, apiPost } from './hearts.js';

const KEY = 'gs_brains';
/** Most one game's brains may keep, as text. */
export const BRAIN_MAX = 4096;
const NAME_RE = /^[a-z0-9_-]{1,24}$/i, SHAPE_RE = /^\d+(x\d+){1,5}$/;

// gameId -> { t: time saved, b: { name: text } }
const brains = localSection(KEY, {}, rows => Object.values(rows).every(v => saveMap(v) && Object.keys(v).length === 2
  && Number.isSafeInteger(v.t) && v.t > 0 && saveMap(v.b) && JSON.stringify(v.b).length <= BRAIN_MAX
  && Object.entries(v.b).every(([name, text]) => NAME_RE.test(name) && typeof text === 'string')),
  foldBrains, () => revision);
const B = brains.value, edits = new Map();
let revision = 0;
const sharedCache = new Map();

export function brainsFor(id) {
  const fun = new Map();   // this card's brains that listen for fun signals: name -> fn
  // Accept only keys the snapshot reader can reopen. Looking up an inherited
  // name in a plain object would return a function in place of a saved string.
  const valid = name => entryKey(id) && entryKey(name) && NAME_RE.test(name);
  const slot = {
    load(name) { return valid(name) ? B[id]?.b?.[name] ?? null : null; },
    save(name, text) {
      if (!valid(name) || typeof text !== 'string') return false;
      if (brains.refresh() === false) return false;
      const b = { ...(B[id]?.b || {}), [name]: text };
      if (JSON.stringify(b).length > BRAIN_MAX) { console.warn(`[brains] ${id}: brains too big to keep (${BRAIN_MAX} bytes)`); return false; }
      const t = editTime(B[id]?.t);
      if (t === null) return false;
      B[id] = { t, b };
      edits.set(id, ++revision); brains.save(B); progress.dirty(); return true;
    },
    /** Everyone's average brain of this shape, or null (offline, none yet, dev builds). */
    shared(name, shape) {
      if (!HEARTS_URL || !valid(name) || !SHAPE_RE.test(shape)) return Promise.resolve(null);
      const k = `${id}/${name}/${shape}`;
      if (!sharedCache.has(k)) sharedCache.set(k, fetch(`${HEARTS_URL}/brain?game=${encodeURIComponent(id)}&name=${encodeURIComponent(name)}&shape=${shape}`)
        .then(r => (r.ok ? r.json() : null)).then(j => (j && typeof j.w === 'string' ? j.w : null)).catch(() => null));
      return sharedCache.get(k);
    },
    /**
     * Tells this brain how fun the last round looked to the app (about -1..1): played again soon,
     * hearted, or left the game-over screen in a hurry. The newest listener for a name wins, so a
     * game remade after a reload doesn't hear it twice. Each card has its own (two cards of one game
     * don't hear each other's rounds). Returns a function that stops listening.
     */
    onFun(name, fn) {
      if (!valid(name) || typeof fn !== 'function') return () => {};
      fun.set(name, fn);
      return () => { if (fun.get(name) === fn) fun.delete(name); };
    },
    /** The player profile every game's brains share (see playerProfile). */
    player: playerProfile,
    /** Adds this phone's brain to the average (only the numbers). */
    share(name, shape, w, steps) {
      if (!HEARTS_URL || !valid(name) || !SHAPE_RE.test(shape) || typeof w !== 'string' || w.length > 3000) return;
      apiPost('/brain', { game: id, name, shape, w, steps: steps | 0 }).catch(() => {});
    },
  };
  funOf.set(slot, fun);
  return slot;
}

// ---------------------------------------------------------------- fun signals
// The app watches what people do around a round (main.js) and passes it on to the game's brains.
const funOf = new WeakMap();   // a card's brains slot (brainsFor) -> its listeners
/** The app: how fun the round on the card with this brains slot (its api.brains) looked, -1..1. */
export function sendFun(slot, x) {
  const m = funOf.get(slot); if (!m || !isFinite(x)) return;
  x = Math.max(-1, Math.min(1, x));
  for (const fn of [...m.values()]) try { fn(x); } catch (e) { console.warn('[brains] fun', e); }
}

// ---------------------------------------------------------------- the player profile
// One small record of how this player plays, shared by every game's brains: the skill their brains
// settle at, reaction time, aim. It stays on the phone (and the player's own cloud save); it's never
// shared. Kept small: a few numbers per kind.
const PKEY = 'gs_player', PMAX = 1024, KIND_RE = /^[a-z0-9_-]{1,16}$/i;
const profile = localSection(PKEY, { t: 0, k: {} }, p => Object.keys(p).length === 2 && Number.isSafeInteger(p.t) && p.t >= 0
  && saveMap(p.k) && JSON.stringify(p.k).length <= PMAX
  && Object.entries(p.k).every(([kind, e]) => KIND_RE.test(kind) && saveMap(e)
    && Object.keys(e).length === 2 && Number.isFinite(e.v) && Number.isInteger(e.n) && e.n >= 0 && e.n <= 1e6),
  foldProfile, () => profileEdits);
let P = profile.value, profileEdits = 0;
function setProfile(k) {
  const t = editTime(P.t);
  if (t === null) return false;
  P = { t, k };
  profileEdits++; profile.save(P); progress.dirty();
  return true;
}
export const playerProfile = {
  /** { kind: { v: value, n: how many notes } } (a copy). */
  read() { return JSON.parse(JSON.stringify(P.k)); },
  /** Saves one kind's numbers. */
  write(kind, v, n) {
    if (!entryKey(kind) || !KIND_RE.test(kind) || !Number.isFinite(v) || !Number.isFinite(n)) return false;
    if (profile.refresh() === false) return false;
    const k = { ...P.k, [kind]: { v: +(+v).toFixed(4), n: Math.min(1e6, Math.max(0, n | 0)) } };
    if (JSON.stringify(k).length > PMAX) return false;
    return setProfile(k);
  },
  /** Forgets the profile (Settings, or a test). */
  clear() { if (profile.refresh() !== false) setProfile({}); },
};
function foldProfile(other, mark) {
  if (!other || typeof other !== 'object' || typeof other.t !== 'number' || !(other.t > P.t) || !other.k || typeof other.k !== 'object') return P;
  if (JSON.stringify(other.k).length > PMAX) return P;
  const k = {};
  for (const [kind, e] of Object.entries(other.k)) if (KIND_RE.test(kind) && e && isFinite(e.v) && isFinite(e.n)) k[kind] = { v: +e.v, n: e.n | 0 };
  P = profileEdits > mark ? { t: rebaseTime(other.t), k: P.k } : { t: other.t, k };
  return P;
}

function foldBrains(other, mark) {
  if (!other || typeof other !== 'object') return B;
  for (const [id, v] of Object.entries(other)) {
    if (!v || typeof v !== 'object' || typeof v.t !== 'number' || !(v.t > (B[id]?.t || 0)) || !v.b || typeof v.b !== 'object') continue;
    if (JSON.stringify(v.b).length > BRAIN_MAX) continue;
    B[id] = edits.get(id) > mark ? { t: rebaseTime(v.t), b: B[id].b } : { t: v.t, b: v.b };
  }
  return B;
}

progress.section('player', profile);
progress.section('brains', brains);

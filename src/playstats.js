// Anonymous play stats: how often each game comes up in the feed (views), how many rounds
// people start (plays), how often they scroll past within 5 seconds without playing (quick skips),
// and seconds played. Counts are added up on the phone and sent about once a minute to
// api.game-scroll.com, which keeps only daily totals per game. Nothing identifies the player.
//
// The totals come back (GET /stats, last 30 days) to give the feed a gentle nudge towards games people
// actually play (src/feedsignals.js). They are never shown: the QA panel has this player's own numbers only.
// Off switch: Settings → "Share anonymous play stats".
import { store } from './util.js';
import { HEARTS_URL, REAL } from './hearts.js';
import { history } from './history.js';
import { reportBatch, trimCounters, cleanCounters, dictionary, MAX_COUNTERS } from './report-batch.js';

const PENDING_KEY = 'gs_stats_pending', GLOBAL_KEY = 'gs_stats_global', OFF_KEY = 'gs_stats_off';
const SKIP_MS = 5000, MIN_VIEW_MS = 300, FLUSH_MS = 60_000, LOAD_MS = 30 * 60_000;

const saved = store.get(PENDING_KEY, null);
const pending = dictionary(saved) ? saved : {};
const reports = reportBatch('/stats', PENDING_KEY, pending, confirmSharing);
cleanCounters(pending, ['v', 'p', 'k', 's']);
trimCounters(pending);
let global = store.get(GLOBAL_KEY, { games: {} }) || { games: {} };
let cur = null, roundOpen = null;   // a backgrounded round can span two views
let enabled = !!HEARTS_URL && optedOut() === false, lastLoad = 0;
const changes = new Set();
export const onSharingChange = fn => changes.add(fn);

// A suspended tab can miss a storage notification. Check the actual
// preference before writing diagnostics or sending either queue. A read
// failure pauses an upload and leaves its existing retry key untouched.
function optedOut() {
  try {
    const raw = localStorage.getItem(OFF_KEY);
    return raw !== null && raw !== 'false';
  } catch { return null; }
}
export function confirmSharing() {
  if (!enabled) return false;
  const off = optedOut();
  if (off) sharing(false);
  return off === false;
}

function sharing(on) {
  enabled = !!HEARTS_URL && on;
  if (!enabled) {
    if (cur) cur.share = false;
    if (roundOpen) roundOpen.share = false;
    for (const k of Object.keys(pending)) delete pending[k];
    reports.clear();
  }
  for (const fn of changes) fn(enabled);
}
if (!enabled) sharing(false);
if (typeof addEventListener === 'function') addEventListener('storage', e => {
  if (e.key === OFF_KEY) sharing(e.newValue !== 'true' && optedOut() === false);
});

function add(id, f, n = 1) {
  if (!enabled) return;
  if (!Object.hasOwn(pending, id)) {
    trimCounters(pending, MAX_COUNTERS - 1);
    pending[id] = { v: 0, p: 0, k: 0, s: 0 };
  }
  pending[id][f] += n;
  reports.save();
}

function take() {
  const games = {};
  // Keep any offline backlog over the Worker's per-POST limits for later.
  for (const id of Object.keys(pending).slice(0, 60)) {
    const c = pending[id];
    const row = { v: Math.min(c.v, 30), p: Math.min(c.p, 60), k: Math.min(c.k, 30), s: Math.min(c.s, 3600) };
    games[id] = row;
    for (const f of ['v', 'p', 'k', 's']) c[f] -= row[f];
    if (!c.v && !c.p && !c.k && !c.s) delete pending[id];
  }
  return Object.keys(games).length ? { games } : null;
}

export const playstats = {
  get enabled() { return enabled; },
  set enabled(on) {
    store.set(OFF_KEY, !on);
    sharing(!!on && optedOut() === false);
    if (!on && optedOut() !== true) store.set(OFF_KEY, true); // clearing the queues may have freed space
  },

  /** A game came up in the feed. */
  shown(id) { this.left(); cur = { id, at: performance.now(), played: false, secs: 0, share: enabled }; },
  /** The current game scrolled away (or the app went to the background). */
  left() {
    if (!cur) return;
    const ms = performance.now() - cur.at, c = cur; cur = null;
    if (ms < MIN_VIEW_MS) return;
    history.viewed(c.id, ms, c.played, c.secs);   // your own history: kept on the phone even with sharing off
    if (!this.enabled || !c.share) return;
    add(c.id, 'v');
    if (!c.played && ms < SKIP_MS) add(c.id, 'k');
  },
  /** A round started. */
  started(id) {
    roundOpen = { id, share: enabled };
    if (cur && cur.id === id) cur.played = true;
    if (this.enabled) add(id, 'p');
  },
  /** A round ended after ms milliseconds. */
  round(id, ms) {
    if (cur?.id === id && ms > 0) cur.secs += ms / 1000;
    const share = roundOpen?.id !== id || roundOpen.share;
    if (roundOpen?.id === id) roundOpen = null;
    if (this.enabled && share && ms > 0) add(id, 's', Math.round(Math.min(ms, 3600_000) / 1000));
  },

  /** Everyone's totals for a game over the last 30 days: { v, p, k, s } or null. */
  global(id) { return global.games?.[id] || null; },

  /** Fetch everyone's totals (cached on the phone; refreshed at most every 30 minutes). */
  async load(force = false) {
    if (!HEARTS_URL || (!force && Date.now() - lastLoad < LOAD_MS)) return;
    lastLoad = Date.now();
    try {
      const r = await fetch(HEARTS_URL + '/stats');
      if (r.ok) {
        const next = await r.json();
        if (dictionary(next?.games)) { global = next; store.set(GLOBAL_KEY, global); }
      }
    } catch (_) { /* offline: keep the saved totals */ }
  },

  /** Send what's been counted. keepalive lets it finish while the app goes to the background. */
  async flush(keepalive = false) {
    if (this.enabled && REAL) return reports.flush(take, keepalive);   // test builds count but never send
  },
};

if (HEARTS_URL && typeof document !== 'undefined') {
  setInterval(() => { if (document.visibilityState === 'visible') playstats.flush(); }, FLUSH_MS);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') { playstats.left(); playstats.flush(true); }
    else playstats.load();
  });
}
